// The S2 contract (plan "Sagebrush inside a cocalc.ai project", v3.24 section 2), as one in-memory fake: what the
// session (web/cocalc/session.js, S2) gives the page's lanes, so the store (S1), the file browser (S7), Python's file
// access (S10), the entry (S5) and the harness (S6) code against one shape and test against one fake.
//
//   files = {
//     read(path) -> {bytes: Uint8Array, version, sha256}
//     versions(paths[<= 64]) -> [{path, size, mtime_ns, ino} | {path, missing: true}]
//     writeIfUnchanged(path, bytes, baseSha) -> {version, sha256} | throws {code: "CONFLICT", version}
//     create(path, bytes) -> {version, sha256} | throws {code: "EEXIST"}       (no parent folders are made)
//     list(dir) -> [{name, isDir, size, version}]                               ("" is the project's top)
//     rename(from, to); trash(path) -> {trashedAs}
//     mkdir(path)                                                               (recursive; an existing folder is fine)
//     unlink(path)                                                              (only under TRASH; a folder recursively)
//   }
//   session = { projectId, project: {id, title}, account: {account_id, name}, caps: {write}, placementRevision(),
//     on("authLapse" | "reconnected" | "placementChanged", cb) -> off(), cocalcUrl(path), signOut() }
//
// Paths are project-relative, "/"-separated, with no leading "/", no "." or ".." segment and no empty segment. A
// segment starting with "." is refused (NOT_FOUND, as the file-sync service refuses dot-paths), except under ALLOWED_DOT.
// Errors are thrown as {code, message, retryMs?}: OFFLINE, AUTH_LAPSED, PROJECT_MOVING{retryMs}, PROJECT_NOT_RESIDENT,
// ARCHIVED, RATE_LIMITED{retryMs}, DISK_FULL, NOT_FOUND, EEXIST, CONFLICT{version}, TOO_LARGE, BAD_PATH. A version is
// opaque: compare versions for equality only. The real client gives each call one 30 s timeout (OFFLINE past it) and
// never retries writeIfUnchanged itself (the caller re-reads first, annex §1.5).
//
// The fake's own controls (not part of the contract): fake.fail(code, {times, retryMs, verbs}) makes the next calls
// throw; fake.emit(event) fires a session event; fake.calls counts calls by verb; fake.disk is the file map
// (path -> {bytes, mtime_ns, ino}) for a test to change "outside" the page; fake.touch(path, bytes) writes as another
// writer would; fake.setPlacement(rev) moves the project (and emits placementChanged).

export const ALLOWED_DOT = ".local/share/sagebrush/";
export const TRASH = ".local/share/sagebrush/trash/";
export const VERSIONS_MAX = 64;
export const FILE_MAX = 64 * 1024 * 1024; // (the facade's per-file cap: TOO_LARGE above it)

const fault = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });

/** A path's segments, checked as the facade checks them; throws BAD_PATH or NOT_FOUND (a dot-path). */
export function segmentsOf(path, { dir = false, dots = false } = {}) {
  if (typeof path !== "string" || path.length > 4096 || path.includes("\0")) throw fault("BAD_PATH");
  if (dir && path === "") return [];
  if (path.startsWith("/") || path.endsWith("/")) throw fault("BAD_PATH");
  const segs = path.split("/");
  if (segs.some((s) => s === "" || s === "." || s === "..")) throw fault("BAD_PATH");
  // (a dot segment only on the way to, or under, ALLOWED_DOT: ".local", ".local/share" and ".local/share/sagebrush"
  //  themselves lead there)
  if (!dots && segs.some((s) => s.startsWith(".")) && !`${path}/`.startsWith(ALLOWED_DOT) && !ALLOWED_DOT.startsWith(`${path}/`)) throw fault("NOT_FOUND");
  return segs;
}

async function sha256Hex(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * An in-memory project behind the S2 contract. o: { projectId, title, account, write (caps.write, default true),
 * files ({path: string | Uint8Array} to start with), now (ms clock) }. Returns { files, session, ...controls }.
 */
export function fakeSession(o = {}) {
  const enc = new TextEncoder();
  let ino = 1000, clock = o.now ?? (() => Date.now()), placement = "placement-1", signedOut = false;
  const disk = new Map(); // path -> {bytes, mtime_ns, ino}
  const folders = new Set([""]);
  const listeners = { authLapse: new Set(), reconnected: new Set(), placementChanged: new Set() };
  const calls = {};
  let failing = null; // {code, times, retryMs, verbs}
  let tick = 0n;
  const stamp = () => BigInt(clock()) * 1_000_000n + (tick += 1n); // (strictly rising: two writes in one ms differ)
  const versionOf = (f) => `${f.bytes.length}-${f.mtime_ns}-${f.ino}`;
  const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
  const addFolders = (path) => { for (let p = parentOf(path); p !== "" && !folders.has(p); p = parentOf(p)) folders.add(p); };
  const put = (path, bytes, keepIno) => { const f = { bytes, mtime_ns: stamp(), ino: keepIno ?? ++ino }; disk.set(path, f); return f; };
  for (const [p, v] of Object.entries(o.files ?? {})) { segmentsOf(p, { dots: true }); // (the disk itself may hold dot files)
    addFolders(p); put(p, typeof v === "string" ? enc.encode(v) : v); }

  // (every verb: counted, then the injected failure if any, then refused once signed out)
  const gate = (verb) => {
    calls[verb] = (calls[verb] ?? 0) + 1;
    if (signedOut) throw fault("AUTH_LAPSED");
    if (failing && failing.times > 0 && (!failing.verbs || failing.verbs.includes(verb))) {
      failing.times -= 1;
      const { code, retryMs } = failing;
      if (failing.times === 0) failing = null;
      throw fault(code, undefined, retryMs !== undefined ? { retryMs } : {});
    }
  };
  const writable = () => { if (o.write === false) throw fault("PROJECT_NOT_RESIDENT", "read-only"); };
  const parentMustExist = (path) => { if (!folders.has(parentOf(path))) throw fault("NOT_FOUND", "no such folder"); };
  const answer = async (f) => ({ version: versionOf(f), sha256: await sha256Hex(f.bytes) });

  const files = {
    async read(path) {
      gate("read"); segmentsOf(path);
      const f = disk.get(path);
      if (!f) throw fault("NOT_FOUND");
      return { bytes: f.bytes.slice(), ...(await answer(f)) };
    },
    async versions(paths) {
      gate("versions");
      if (!Array.isArray(paths) || paths.length > VERSIONS_MAX) throw fault("BAD_PATH", `at most ${VERSIONS_MAX} paths`);
      return paths.map((path) => {
        segmentsOf(path);
        const f = disk.get(path);
        return f ? { path, size: f.bytes.length, mtime_ns: String(f.mtime_ns), ino: f.ino } : { path, missing: true };
      });
    },
    async writeIfUnchanged(path, bytes, baseSha) {
      gate("writeIfUnchanged"); segmentsOf(path); writable();
      if (bytes.length > FILE_MAX) throw fault("TOO_LARGE");
      // (the bytes hashed are a copy; after the hash, the file's bytes now must still be exactly those, checked and put
      //  with no await between, so of two writes from one base, or a write racing another writer's change (a touch, or
      //  its bytes edited in place), exactly the first lands, and a change back to the same bytes is still that sha)
      const snap = disk.get(path)?.bytes.slice();
      const same = snap !== undefined && (await sha256Hex(snap)) === baseSha;
      const now = disk.get(path);
      if (!same || !now || !sameBytes(now.bytes, snap)) throw fault("CONFLICT", undefined, { version: now ? versionOf(now) : null });
      return answer(put(path, bytes.slice(), now.ino));
    },
    async create(path, bytes) {
      gate("create"); segmentsOf(path); writable();
      if (bytes.length > FILE_MAX) throw fault("TOO_LARGE");
      if (disk.has(path) || folders.has(path)) throw fault("EEXIST");
      parentMustExist(path);
      return answer(put(path, bytes.slice()));
    },
    async list(dir) {
      gate("list"); segmentsOf(dir, { dir: true });
      if (!folders.has(dir)) throw fault("NOT_FOUND");
      const pre = dir === "" ? "" : `${dir}/`, out = new Map();
      for (const p of folders) if (p !== dir && p.startsWith(pre) && !p.slice(pre.length).includes("/")) out.set(p.slice(pre.length), { name: p.slice(pre.length), isDir: true, size: 0, version: "dir" });
      for (const [p, f] of disk) if (p.startsWith(pre) && !p.slice(pre.length).includes("/")) out.set(p.slice(pre.length), { name: p.slice(pre.length), isDir: false, size: f.bytes.length, version: versionOf(f) });
      // (dot entries are not listed, except the way to ALLOWED_DOT)
      return [...out.values()].filter((e) => !e.name.startsWith(".") || ALLOWED_DOT.startsWith(`${pre}${e.name}/`)).sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    async rename(from, to) {
      gate("rename"); segmentsOf(from); segmentsOf(to); writable();
      if (to === from || to.startsWith(`${from}/`)) throw fault("BAD_PATH", "into itself");
      if (disk.has(to) || folders.has(to)) throw fault("EEXIST");
      parentMustExist(to);
      if (disk.has(from)) { const f = disk.get(from); disk.delete(from); disk.set(to, f); return; }
      if (!folders.has(from)) throw fault("NOT_FOUND");
      moveTree(from, to);
    },
    async trash(path) {
      gate("trash"); segmentsOf(path); writable();
      if (!disk.has(path) && !folders.has(path)) throw fault("NOT_FOUND");
      const base = path.split("/").at(-1);
      let name = base;
      for (let i = 1; disk.has(TRASH + name) || folders.has(TRASH + name); i++) name = `${base} (${i})`;
      for (const p of [".local", ".local/share", ".local/share/sagebrush", TRASH.slice(0, -1)]) folders.add(p);
      if (disk.has(path)) { const f = disk.get(path); disk.delete(path); disk.set(TRASH + name, f); } else moveTree(path, TRASH + name);
      return { trashedAs: TRASH + name };
    },
    async mkdir(path) {
      gate("mkdir"); const segs = segmentsOf(path); writable();
      if (disk.has(path)) throw fault("EEXIST");
      // (never a folder beneath a file: a file anywhere above it refuses, as mkdir -p does with ENOTDIR)
      for (let i = 1; i < segs.length; i++) if (disk.has(segs.slice(0, i).join("/"))) throw fault("BAD_PATH", "a file is in the way");
      addFolders(`${path}/x`);
    },
    async unlink(path) {
      gate("unlink"); segmentsOf(path); writable();
      if (!path.startsWith(TRASH) || path.length <= TRASH.length) throw fault("BAD_PATH", "unlink is only under the trash");
      if (disk.delete(path)) return;
      if (!folders.has(path)) throw fault("NOT_FOUND");
      for (const p of [...disk.keys()]) if (p.startsWith(`${path}/`)) disk.delete(p);
      for (const p of [...folders]) if (p === path || p.startsWith(`${path}/`)) folders.delete(p);
    },
  };
  function moveTree(from, to) {
    for (const p of [...folders]) if (p === from || p.startsWith(`${from}/`)) { folders.delete(p); folders.add(to + p.slice(from.length)); }
    for (const [p, f] of [...disk]) if (p.startsWith(`${from}/`)) { disk.delete(p); disk.set(to + p.slice(from.length), f); }
  }

  const session = {
    projectId: o.projectId ?? "00000000-0000-4000-8000-000000000000",
    project: { id: o.projectId ?? "00000000-0000-4000-8000-000000000000", title: o.title ?? "Test project" },
    account: o.account ?? { account_id: "11111111-1111-4111-8111-111111111111", name: "Test Student" },
    caps: { write: o.write !== false },
    placementRevision: () => placement,
    on(event, cb) {
      if (!listeners[event]) throw fault("BAD_PATH", `no event ${event}`);
      listeners[event].add(cb);
      return () => listeners[event].delete(cb);
    },
    cocalcUrl: (path = "") => `https://cocalc.ai/projects/${session.projectId}/files/${path.split("/").map(encodeURIComponent).join("/")}`,
    async signOut() { signedOut = true; },
  };

  return {
    files, session, disk, calls,
    fail(code, { times = 1, retryMs, verbs } = {}) { failing = { code, times, retryMs, verbs }; },
    emit(event, ...args) { for (const cb of [...(listeners[event] ?? [])]) cb(...args); },
    touch(path, bytes) { segmentsOf(path, { dots: true }); addFolders(path); const cur = disk.get(path); return put(path, typeof bytes === "string" ? enc.encode(bytes) : bytes, cur?.ino); },
    setPlacement(rev) { placement = rev; for (const cb of [...listeners.placementChanged]) cb(rev); },
    get signedOut() { return signedOut; },
  };
}
