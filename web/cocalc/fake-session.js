// The S2 contract (plan "Sagebrush inside a cocalc.ai project", v3.24 section 2), as one in-memory fake: what the
// session (web/cocalc/session.js, S2) gives the page's lanes, so the store (S1), the file browser (S7), Python's file
// access (S10), the entry (S5) and the harness (S6) code against one shape and test against one fake.
//
//   files = {
//     read(path) -> {bytes: Uint8Array, version, sha256}
//     versions(paths[<= 64]) -> [{path, size, mtime_ns, ino, version} | {path, missing: true}]
//     writeIfUnchanged(path, bytes, baseSha) -> {version, sha256} | throws {code: "CONFLICT", version}
//     create(path, bytes) -> {version, sha256} | throws {code: "EEXIST"}       (no parent folders are made)
//     list(dir) -> [{name, isDir, isSymlink, size, version}]                    ("" is the project's top)
//     rename(from, to, {ifVersion?}); trash(path, {ifVersion?}) -> {trashedAs}  (ifVersion: CONFLICT {version} unless
//                                                                                the path is still at that version)
//     mkdir(path)                                                               (recursive; an existing folder is fine)
//     unlink(path)                                                              (only under TRASH; a folder recursively)
//   }
//   session = { projectId, project: {id, title}, account: {account_id, name}, caps: {write}, placementRevision(),
//     on("authLapse" ({reason}) | "reconnected" | "placementChanged" | "signedOut" ({elsewhere}), cb) -> off(), cocalcUrl(path), signOut(),
//     reauth() (call it inside a click: it opens a window; resolves once re-authenticated, then "reconnected" fires;
//     rejects AUTH_LAPSED), lapsed, lapseReason (the wire's code: SID_DEAD, NOT_COLLABORATOR, EXAM_MODE, ...) }
//
// Paths are project-relative, "/"-separated, with no leading "/", no "." or ".." segment and no empty segment. A
// segment starting with "." is refused (NOT_FOUND, as the file-sync service refuses dot-paths), except under ALLOWED_DOT.
// Errors are thrown as {code, message, retryMs?}: OFFLINE, AUTH_LAPSED, PROJECT_MOVING{retryMs}, PROJECT_NOT_RESIDENT,
// ARCHIVED, RATE_LIMITED{retryMs}, DISK_FULL, NOT_FOUND, EEXIST, CONFLICT{version}, TOO_LARGE, BAD_PATH, READ_ONLY (a
// write on a read-only session), SYMLINK (the service refuses a symlink: writes anywhere through one, reads outside the
// project), each perhaps with `reason`, the wire's own code (AUTH_LAPSED's SID_DEAD, CODE_INVALID, NOT_COLLABORATOR,
// EXAM_MODE). A version is opaque: compare versions for equality only. The real client also says whether a refusal's
// request left the page (`sent`, a boolean), and an OFFLINE with `unknownOutcome` was sent and may have acted
// (errors.js). The real client gives each call one 30 s timeout (OFFLINE past it) and
// never retries writeIfUnchanged itself (the caller re-reads first, annex §1.5).
//
// The fake's own controls (not part of the contract): fake.fail(code, {times, retryMs, verbs}) makes the next calls
// throw; fake.emit(event) fires a session event; fake.calls counts calls by verb; fake.disk is the file map
// (path -> {bytes, mtime_ns, ino}) for a test to change "outside" the page; fake.touch(path, bytes) writes as another
// writer would; fake.setPlacement(rev) moves the project (and emits placementChanged); fake.symlink(path) marks a path as
// a symlink (listed isSymlink, every verb on it SYMLINK); fake.lapse(reason) lapses the session (authLapse) and
// fake.reauthAnswer(ok) settles the pending reauth() (ok: back, "reconnected"; else AUTH_LAPSED).

export const ALLOWED_DOT = ".local/share/sagebrush/";
export const TRASH = ".local/share/sagebrush/trash/";
export const VERSIONS_MAX = 64;
export const FILE_MAX = 7 * 1024 * 1024; // (the facade's per-file cap, contract v1.5.3: TOO_LARGE above it)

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
  const links = new Set(); // (paths that are symlinks)
  let lapsed = false, lapseReason = null, pendingReauth = null;
  const folders = new Set([""]);
  // (each folder's version: "dir-<n>", made when the folder is, kept when it moves; a folder made again at the same path
  //  is a new version, so a stale ifVersion can't match it)
  const folderIds = new Map([["", 0]]);
  let folderN = 0;
  const addFolder = (p) => { if (!folders.has(p)) { folders.add(p); folderIds.set(p, ++folderN); } };
  const dropFolder = (p) => { folders.delete(p); folderIds.delete(p); };
  const dirVersion = (p) => `dir-${folderIds.get(p)}`;
  const listeners = { authLapse: new Set(), reconnected: new Set(), placementChanged: new Set(), signedOut: new Set() };
  const calls = {};
  let failing = null; // {code, times, retryMs, verbs}
  let tick = 0n;
  const stamp = () => BigInt(clock()) * 1_000_000n + (tick += 1n); // (strictly rising: two writes in one ms differ)
  const versionOf = (f) => `${f.bytes.length}-${f.mtime_ns}-${f.ino}`;
  const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
  const addFolders = (path) => { for (let p = parentOf(path); p !== "" && !folders.has(p); p = parentOf(p)) addFolder(p); };
  const put = (path, bytes, keepIno) => { const f = { bytes, mtime_ns: stamp(), ino: keepIno ?? ++ino }; disk.set(path, f); return f; };
  for (const [p, v] of Object.entries(o.files ?? {})) { segmentsOf(p, { dots: true }); // (the disk itself may hold dot files)
    addFolders(p); put(p, typeof v === "string" ? enc.encode(v) : v); }

  // (every verb: counted, then the injected failure if any, then refused once signed out)
  const gate = (verb) => {
    calls[verb] = (calls[verb] ?? 0) + 1;
    if (signedOut || lapsed) throw fault("AUTH_LAPSED", undefined, lapseReason ? { reason: lapseReason } : {});
    if (failing && failing.times > 0 && (!failing.verbs || failing.verbs.includes(verb))) {
      failing.times -= 1;
      const { code, retryMs } = failing;
      if (failing.times === 0) failing = null;
      throw fault(code, undefined, retryMs !== undefined ? { retryMs } : {});
    }
  };
  const writable = () => { if (o.write === false) throw fault("PROJECT_NOT_RESIDENT", "read-only"); };
  const parentMustExist = (path) => { if (!folders.has(parentOf(path))) throw fault("NOT_FOUND", "no such folder"); };
  // (a symlink, or a path through one (a folder that is a link): SYMLINK, as the service refuses every write there)
  const noLink = (...paths) => { for (const p of paths) for (const l of links) if (p === l || p.startsWith(`${l}/`)) throw fault("SYMLINK"); };
  // (a version the caller saw, checked for rename and trash: a file's version, a folder's "dir-<n>", or null when the
  //  path is gone)
  const unchanged = (path, ifVersion) => {
    if (ifVersion === undefined) return;
    const f = disk.get(path), now = f ? versionOf(f) : folders.has(path) ? dirVersion(path) : null;
    if (now !== ifVersion) throw fault("CONFLICT", undefined, { version: now });
  };
  const answer = async (f) => ({ version: versionOf(f), sha256: await sha256Hex(f.bytes) });

  const files = {
    async read(path) {
      gate("read"); segmentsOf(path); noLink(path);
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
        return f ? { path, size: f.bytes.length, mtime_ns: String(f.mtime_ns), ino: f.ino, version: versionOf(f) } : { path, missing: true };
      });
    },
    async writeIfUnchanged(path, bytes, baseSha) {
      gate("writeIfUnchanged"); segmentsOf(path); writable(); noLink(path);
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
      gate("create"); segmentsOf(path); writable(); noLink(path);
      if (bytes.length > FILE_MAX) throw fault("TOO_LARGE");
      if (disk.has(path) || folders.has(path)) throw fault("EEXIST");
      parentMustExist(path);
      return answer(put(path, bytes.slice()));
    },
    async list(dir) {
      gate("list"); segmentsOf(dir, { dir: true });
      if (!folders.has(dir)) throw fault("NOT_FOUND");
      const pre = dir === "" ? "" : `${dir}/`, out = new Map();
      for (const p of folders) if (p !== dir && p.startsWith(pre) && !p.slice(pre.length).includes("/")) out.set(p.slice(pre.length), { name: p.slice(pre.length), isDir: true, isSymlink: links.has(p), size: 0, version: dirVersion(p) });
      for (const [p, f] of disk) if (p.startsWith(pre) && !p.slice(pre.length).includes("/")) out.set(p.slice(pre.length), { name: p.slice(pre.length), isDir: false, isSymlink: links.has(p), size: f.bytes.length, version: versionOf(f) });
      // (dot entries are not listed, except the way to ALLOWED_DOT)
      return [...out.values()].filter((e) => !e.name.startsWith(".") || ALLOWED_DOT.startsWith(`${pre}${e.name}/`)).sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    async rename(from, to, { ifVersion } = {}) {
      gate("rename"); segmentsOf(from); segmentsOf(to); writable(); noLink(from, to);
      if (to === from || to.startsWith(`${from}/`)) throw fault("BAD_PATH", "into itself");
      unchanged(from, ifVersion); // (a stale version first: the caller's view is out of date, whatever the destination)
      if (disk.has(to) || folders.has(to)) throw fault("EEXIST");
      parentMustExist(to);
      if (!disk.has(from) && !folders.has(from)) throw fault("NOT_FOUND");
      if (disk.has(from)) { const f = disk.get(from); disk.delete(from); disk.set(to, f); return; }
      if (!folders.has(from)) throw fault("NOT_FOUND");
      moveTree(from, to);
    },
    async trash(path, { ifVersion } = {}) {
      gate("trash"); segmentsOf(path); writable(); noLink(path);
      unchanged(path, ifVersion);
      if (!disk.has(path) && !folders.has(path)) throw fault("NOT_FOUND");
      const base = path.split("/").at(-1);
      let name = base;
      for (let i = 1; disk.has(TRASH + name) || folders.has(TRASH + name); i++) name = `${base} (${i})`;
      noLink(TRASH + name); // (a symlinked trash, or a link on the way to it: no move through it)
      for (const p of [".local", ".local/share", ".local/share/sagebrush", TRASH.slice(0, -1)]) addFolder(p);
      if (disk.has(path)) { const f = disk.get(path); disk.delete(path); disk.set(TRASH + name, f); } else moveTree(path, TRASH + name);
      return { trashedAs: TRASH + name };
    },
    async mkdir(path) {
      gate("mkdir"); const segs = segmentsOf(path); writable(); noLink(path);
      if (disk.has(path)) throw fault("EEXIST");
      // (never a folder beneath a file: a file anywhere above it refuses, as mkdir -p does with ENOTDIR)
      for (let i = 1; i < segs.length; i++) if (disk.has(segs.slice(0, i).join("/"))) throw fault("BAD_PATH", "a file is in the way");
      addFolders(`${path}/x`);
    },
    async unlink(path) {
      gate("unlink"); segmentsOf(path); writable(); noLink(path);
      if (!path.startsWith(TRASH) || path.length <= TRASH.length) throw fault("BAD_PATH", "unlink is only under the trash");
      if (disk.delete(path)) return;
      if (!folders.has(path)) throw fault("NOT_FOUND");
      for (const p of [...disk.keys()]) if (p.startsWith(`${path}/`)) disk.delete(p);
      for (const p of [...folders]) if (p === path || p.startsWith(`${path}/`)) dropFolder(p);
      for (const l of [...links]) if (l === path || l.startsWith(`${path}/`)) links.delete(l);
    },
  };
  function moveTree(from, to) {
    for (const p of [...folders]) if (p === from || p.startsWith(`${from}/`)) { const id = folderIds.get(p); dropFolder(p); folders.add(to + p.slice(from.length)); folderIds.set(to + p.slice(from.length), id); }
    for (const l of [...links]) if (l === from || l.startsWith(`${from}/`)) { links.delete(l); links.add(to + l.slice(from.length)); }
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
    async signOut() { signedOut = true; if (pendingReauth) { const p = pendingReauth; pendingReauth = null; p.reject(fault("AUTH_LAPSED", "signed out")); } },
    reauth() {
      if (signedOut) return Promise.reject(fault("AUTH_LAPSED", "signed out"));
      if (!pendingReauth) { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); pendingReauth = { promise, resolve, reject }; }
      return pendingReauth.promise;
    },
    get lapsed() { return lapsed || signedOut; },
    get lapseReason() { return lapseReason; },
  };

  return {
    files, session, disk, calls,
    fail(code, { times = 1, retryMs, verbs } = {}) { failing = { code, times, retryMs, verbs }; },
    emit(event, ...args) { for (const cb of [...(listeners[event] ?? [])]) cb(...args); },
    touch(path, bytes) { segmentsOf(path, { dots: true }); addFolders(path); const cur = disk.get(path); return put(path, typeof bytes === "string" ? enc.encode(bytes) : bytes, cur?.ino); },
    symlink(path) { segmentsOf(path, { dots: true }); if (!disk.has(path) && !folders.has(path)) { addFolders(path); put(path, new Uint8Array()); } links.add(path); },
    lapse(reason = "SID_DEAD") { if (lapsed) return; lapsed = true; lapseReason = reason; for (const cb of [...listeners.authLapse]) cb({ reason }); },
    reauthAnswer(okay) {
      const p = pendingReauth; if (!p) return; pendingReauth = null;
      if (!okay) return p.reject(fault("AUTH_LAPSED", "re-auth refused"));
      lapsed = false; lapseReason = null; p.resolve();
      for (const cb of [...listeners.reconnected]) cb();
    },
    // (signed out by another tab of the project: "signedOut" {elsewhere}, once; every call refused after, #6318)
    signOutElsewhere() { if (signedOut) return; signedOut = true; for (const cb of [...listeners.signedOut]) cb({ elsewhere: true }); },
    setPlacement(rev) { placement = rev; for (const cb of [...listeners.placementChanged]) cb(rev); },
    get signedOut() { return signedOut; },
  };
}
