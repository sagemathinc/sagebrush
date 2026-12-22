// ci: web-sync.10 order=47
// The browser's sync adapter (web/workspace/cloud-volume.ts) on two devices of one account, against the real
// /api/cloud/v1 route in Miniflare, with the core's stand-in (cloud-core-mock.ts): a volume made and unlocked by its
// passphrase; files written on one device appear on the other; changes on both sides merge; the same file changed on
// both keeps both (the remote's under the name, ours as "name (conflict, <device>).ext"); a remote removal goes to
// Trash; two devices pushing at once both land. And what it never does: a volume that answers 404 is "volume-missing"
// with every local file kept; an unreadable HEAD or a corrupted object never triggers removals.
//
// Then the same two devices at random (races, below): a person's edits, the other device's whole syncs, split pushes and
// failed requests at every wait of a sync, on a volume in memory, so that a seed gives the same run every time.
//
//   node web/cloud/sync/test-cloud-volume.mjs
//   SEED=<n> ROUNDS=1 node web/cloud/sync/test-cloud-volume.mjs    (one random round again; the first seed is printed)
import { buildEntry, startCloud } from "./test-harness.mjs";

const M = await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-volume-entry.ts")));
const { VolumeSync, CloudClient, CloudError, CoreError, mockCore, conflictName, sha256, mountCloud, cloudParam, passphraseProblem, PASSPHRASE_COPY } = M;

const { workspaceFiles } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-volume-ws.ts")));

const A = "c1c1c1c1-0005-4c1c-8c1c-c1c1c1c1c105", B = "c1c1c1c1-0006-4c1c-8c1c-c1c1c1c1c106";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const enc = new TextEncoder(), dec = new TextDecoder();
const refused = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
};

/** A folder in memory, as the workspace's would be: Trash keeps what's removed. `before` holds one edit per operation,
 *  made as that operation starts: after everything the sync read, before the change it decided on. */
function memFiles() {
  const files = new Map(), trash = [];
  let watcher = null;
  const edit = (op, p) => {
    const g = f.before[op];
    delete f.before[op];
    g?.(p);
  };
  // (a path is a file or a folder, never both)
  const blocked = (p) => [...files.keys()].some((q) => q.startsWith(p + "/") || p.startsWith(q + "/"));
  // (whether p is still `expect`, asked with no wait between the answer and the caller's change)
  const still = async (p, expect) => {
    const was = files.get(p), sha = was ? await sha256(was) : null;
    return expect === undefined || (files.get(p) === was && sha === expect);
  };
  const f = {
    files, trash, before: {},
    async list() {
      const out = new Map();
      for (const [p, b] of files) out.set(p, await sha256(b));
      // (a test's edit landing just after the listing, as a person typing during a sync would)
      if (f.afterList) {
        const g = f.afterList;
        f.afterList = null;
        g();
      }
      return out;
    },
    async sha(p) {
      return files.has(p) ? sha256(files.get(p)) : null;
    },
    async read(p) {
      if (!files.has(p)) throw new Error("no " + p);
      return files.get(p);
    },
    async write(p, b, expect) {
      edit("write", p);
      if (!(await still(p, expect))) return false;
      if (blocked(p)) {
        if (expect === undefined) throw new Error(p + " is in the way of a file or folder");
        return false;
      }
      files.set(p, new Uint8Array(b));
      return true;
    },
    async remove(p, expect) {
      edit("remove", p);
      if (!(await still(p, expect))) return false;
      trash.push([p, files.get(p)]);
      files.delete(p);
      return true;
    },
    async rename(a, b, expect) {
      edit("rename", a);
      if (!(await still(a, expect))) return "changed";
      if (files.has(b) || blocked(b)) return "taken";
      files.set(b, files.get(a));
      files.delete(a);
      return "done";
    },
    watch(fn) {
      watcher = fn;
      return () => (watcher = null);
    },
    put(p, text) {
      files.set(p, enc.encode(text));
    },
    del(p) {
      files.delete(p);
    },
    text(p) {
      return files.has(p) ? dec.decode(files.get(p)) : undefined;
    },
    paths() {
      return [...files.keys()].sort();
    },
    names() {
      return f.paths().join(",");
    },
    trashed(p) {
      return trash.filter(([q]) => q === p).map(([, b]) => dec.decode(b));
    },
  };
  return f;
}
// (the workspace adapter's view of a folder, including files whose bytes aren't here yet. Its changes refuse as the
// workspace's do: create a name that's taken, the others an entry that isn't the one, or the revision, they were given)
function memWorkspace() {
  const entries = new Map(), trash = [];
  let fids = 0;
  const refuse = (code, message) => { throw Object.assign(new Error(message), { code }); };
  const edit = (op, p) => {
    const g = ws.before[op];
    delete ws.before[op];
    g?.(p);
  };
  const under = (p) => [...entries.keys()].filter((q) => q.startsWith(p + "/"));
  const parents = (p) => {
    for (let i = p.indexOf("/", 1); i > 0; i = p.indexOf("/", i + 1)) {
      const at = p.slice(0, i), e = entries.get(at);
      if (e && e.kind !== "folder") refuse("exists", at + " is a file, not a folder");
      if (!e) ws.folder(at);
    }
  };
  const same = (p, x, rev) => {
    const e = entries.get(p) ?? refuse("missing", p + " isn't here");
    if (x && (e.kind !== x.kind || e.fid !== x.fid || e.created !== x.created)) refuse("conflict", p + " is another now");
    if (rev !== undefined && (e.kind === "folder" || (e.rev ?? 0) !== rev)) refuse("conflict", p + " was changed");
    return e;
  };
  const set = (path, bytes, sha) => {
    const old = entries.get(path);
    entries.set(path, { path, kind: "file", fid: old?.fid ?? "file-" + ++fids, created: 1, rev: (old?.rev ?? 0) + 1, bytes, sha256: sha });
  };
  const ws = {
    entries, trash, before: {}, identity: { workspace: "one", generation: 1 },
    // (a folder made (again) at path: a new id each time, as the workspace gives)
    folder(path) { const e = { path, kind: "folder", fid: "folder-" + ++fids }; entries.set(path, e); return e; },
    // (a folder moved, its id kept, with everything under it)
    move(from, to) {
      for (const [p, e] of [...entries]) if (p === from || p.startsWith(from + "/")) { entries.delete(p); entries.set(to + p.slice(from.length), { ...e, path: to + p.slice(from.length) }); }
    },
    async stat(path) { return entries.get(path); },
    async list(root) { return [...entries.values()].filter((e) => e.path.startsWith(root + "/")); },
    mkdir: async (path) => { parents(path); return entries.get(path) ?? ws.folder(path); },
    async putFile(path, bytes) {
      const sha = await sha256(bytes);
      edit("write", path);
      parents(path);
      if (entries.get(path)?.kind === "folder") refuse("exists", path + " is a folder, not a file");
      set(path, bytes, sha);
    },
    async create(path, { content }) {
      const sha = await sha256(content);
      edit("write", path);
      if (entries.has(path)) refuse("exists", path + " is there already");
      parents(path);
      set(path, content, sha);
    },
    async write(path, bytes, { base, expect } = {}) {
      const sha = await sha256(bytes);
      edit("write", path);
      same(path, expect, base);
      set(path, bytes, sha);
    },
    async remove(path, expect, _signal, { still } = {}) {
      edit("remove", path);
      same(path, expect, expect?.rev);
      if (still && !(await still())) refuse("conflict", "asked not to");
      for (const p of [path, ...under(path)]) { trash.push([p, entries.get(p).bytes]); entries.delete(p); }
    },
    async rename(from, to, { expect } = {}) {
      edit("rename", from);
      same(from, expect, expect?.rev);
      if (entries.has(to)) refuse("exists", to + " is there already");
      parents(to);
      ws.move(from, to);
    },
    async contents(e) { if (e.remote) throw new Error("not downloaded"); return e.bytes; },
    watch() { return () => {}; },
  };
  return ws;
}
/** A device's folder for the race rows, by name: in memory, or through the workspace adapter; `put` and `del` are a
 *  person's, done at once. */
const FOLDERS = {
  memory: () => { const f = memFiles(); return { ...f, sync: f, before: f.before, set onList(g) { f.afterList = g; } }; },
  workspace: () => {
    const ws = memWorkspace(), root = ws.folder("/drive"), files = workspaceFiles(ws, root), at = (p) => "/drive/" + p;
    const list = files.list;
    let onList = null;
    files.list = async (skipped) => { const out = await list(skipped); const g = onList; onList = null; g?.(); return out; };
    return {
      ws, sync: files, before: ws.before,
      set onList(g) { onList = g; },
      // (a person's edit is one step: its SHA-256 is worked out when someone asks)
      put(p, text) {
        const path = at(p), old = ws.entries.get(path);
        for (let i = path.indexOf("/", 1); i > 0; i = path.indexOf("/", i + 1)) if (!ws.entries.has(path.slice(0, i))) ws.folder(path.slice(0, i));
        ws.entries.set(path, { path, kind: "file", fid: old?.fid ?? "typed-" + text, created: 1, rev: (old?.rev ?? 0) + 1, bytes: enc.encode(text) });
      },
      del(p) { ws.entries.delete(at(p)); },
      text(p) { const e = ws.entries.get(at(p)); return e?.bytes && dec.decode(e.bytes); },
      paths() { return [...ws.entries.values()].filter((e) => e.kind === "file").map((e) => e.path.slice(7)).sort(); },
      names() { return this.paths().join(","); },
      trashed(p) { return ws.trash.filter(([q, b]) => q === at(p) && b).map(([, b]) => dec.decode(b)); },
    };
  },
};
const memStore = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) };
};

/** The volume's client, in memory: HEAD, the commit's check of it, and every object by its name. */
function memClient() {
  const objects = new Map();
  let head = { generation: 0, snapshot: null, index: [] }, pushes = 0, key = null, config = null;
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stale = () => new CloudError(409, "conflict", "HEAD moved", head);
  return {
    async createVolume(o) { config = bytes(o.config); key = bytes(o.key); return { vid: "a".repeat(26) }; },
    async keys() { return ["0".repeat(64)]; },
    async head() { return head; },
    async push(_vid, base) { if (base !== head.generation) throw stale(); return { push_id: "p" + ++pushes, lease_ms: 60000 }; },
    async putObject(_vid, _push, name, b) { objects.set(name, b); },
    async commit(_vid, c) {
      if (c.base_generation !== head.generation) throw stale();
      head = { generation: head.generation + 1, snapshot: c.snapshot, index: c.index };
      return { generation: head.generation };
    },
    async read(_vid, kind, id) {
      if (kind === "config") return config;
      if (kind === "keys") return key;
      if (!objects.has(id)) throw new CloudError(404, "missing", id);
      return objects.get(id);
    },
  };
}

/** One random round: two devices, each over one kind of folder, and what is wrong at its end (null if nothing). Every
 *  text a person writes is different, and `dropped` once a person, on any device, replaces or deletes a file holding it.
 *  At the end, at rest: both devices hold the same files, and so does the volume; every text not dropped is in them; every
 *  conflict copy made was reported; and no text a person dropped is back, unless a conflict copy kept it, or a commit's
 *  reply was lost (the device can't tell its own push from another's then: not yet handled, nothing gone by it). */
async function races(seed, count) {
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = ["x", "x/y", "x/y/deep", "x/z", "k", "d/b"];
  const edits = pick([0.01, 0.04, 0.15]), others = pick([0, 0.02, 0.08]), faults = pick([0, 0, 0.02]), most = pick([0, 1, 2]);
  const written = new Map(), dropped = new Set(), kept = new Set(), log = [];
  // (`left`: events still to come during syncs. Without an end to them, a push of one file at a time never catches up)
  let replyLost = false;
  let quiet = true, texts = 0, clock = 1e12, left = 40;
  const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass);
  const devices = [];

  const names = (d) => d.f.paths();
  const drop = (d, p) => { dropped.add(d.f.text(p)); d.f.del(p); };
  /** a person's edit on `d`, all at once: a file written (what stands in its way gone first) or deleted */
  const person = (d) => {
    const here = names(d);
    count.edits++;
    if (here.length && chance(0.3)) {
      const p = pick(here);
      log.push(`${d.name} deletes ${p} (${d.f.text(p)})`);
      return drop(d, p);
    }
    const p = here.length && chance(0.4) ? pick(here) : pick(PATHS);
    for (const q of here) if (q === p || q.startsWith(p + "/") || p.startsWith(q + "/")) drop(d, q);
    if (d.f.ws) for (const q of [...d.f.ws.entries.keys()]) if (q === "/drive/" + p || q.startsWith("/drive/" + p + "/")) d.f.ws.entries.delete(q);
    const text = `text ${++texts} by ${d.name}`;
    log.push(`${d.name} writes ${p}: ${text}`);
    written.set(text, p);
    d.f.put(p, text);
  };
  /** a file already in sync whose bytes go back to being on their way, or have come (the workspace adapter's only) */
  const download = (d, all) => {
    if (!d.f.ws) return;
    for (const [q, e] of d.f.ws.entries) {
      if (e.kind !== "file") continue;
      if (e.remote && (all || chance(0.5))) { const { remote: _, ...here } = e; d.f.ws.entries.set(q, here); log.push(`${d.name} has ${q} again`); }
      else if (!all && !e.remote && chance(0.1)) { const { sha256: _, ...rest } = e; d.f.ws.entries.set(q, { ...rest, remote: true }); count.pending++; log.push(`${d.name} waits for ${q}`); }
    }
  };
  /** what may happen on `d` at one wait of its sync */
  const wait = async (d, request) => {
    if (quiet || left <= 0) return;
    if (chance(edits)) { left--; person(d); }
    if (chance(edits / 8)) download(d);
    const o = devices.find((x) => x !== d);
    if (chance(others) && !devices.some((x) => x.nested) && !o.running) {
      o.nested = true;
      left--;
      person(o);
      await go(o);
      o.nested = false;
    }
    if (request && chance(faults)) { left--; count.faults++; throw new CloudError(503, "unavailable", "injected"); }
  };
  /** each of `methods` of `at`, with a wait of `d` before it and one after */
  const waits = (d, at, methods, request) => {
    for (const m of methods) {
      const f = at[m];
      at[m] = async (...args) => {
        // (what an operation does while it holds the workspace's lock isn't a wait anyone can use)
        if (d.held) return f(...args);
        await wait(d, request);
        d.held = true;
        let out;
        try { out = await f(...args); } finally { d.held = false; }
        try { await wait(d, request); } catch (e) { if (m === "commit") { replyLost = true; count.replies++; } throw e; }
        return out;
      };
    }
  };
  const go = async (d) => {
    d.running = true;
    const s = await d.sync.sync();
    d.running = false;
    log.push(`${d.name} synced: ${s.state} ${s.message ?? s.generation} ${s.conflicts?.join() ?? ""}: ${d.f.names()}`);
    for (const c of s.conflicts ?? []) d.reported.add(c);
    if (s.state === "error" && /kept changing/.test(s.message)) count.gaveUp++;
    return s;
  };
  for (const [i, name] of ["a", "b"].entries()) {
    const f = FOLDERS[chance(0.5) ? "memory" : "workspace"](), client = { ...base }, d = { name, f, made: new Set(), reported: new Set() };
    const repo = await VolumeSync.open(client, mockCore, vid, pass);
    const edit = repo.edit.bind(repo);
    repo.edit = (from, changes, ...rest) => {
      if (most && changes.filter((c) => c.bytes !== null).length > most) { count.splits++; return Promise.reject(new CoreError("TooLarge", "split")); }
      return edit(from, changes, ...rest);
    };
    const rename = f.sync.rename;
    f.sync.rename = async (from, to, sha) => {
      const r = await rename(from, to, sha);
      if (r === "done" || r === undefined) { d.made.add(to); kept.add(sha); count.copies++; log.push(`${name} keeps ${from} as ${to}`); }
      return r;
    };
    waits(d, client, ["head", "push", "putObject", "commit", "read"], true);
    if (f.ws) waits(d, f.ws, ["stat", "list", "contents", "mkdir", "putFile", "create", "write", "remove", "rename"]);
    else waits(d, f.sync, ["list", "sha", "read", "write", "remove", "rename"]);
    d.sync = new VolumeSync(f.sync, { vid, client, repo, device: "dev-" + name, store: memStore(), now: () => ++clock });
    devices[i] = d;
  }

  quiet = false;
  for (let i = 0; i < 8; i++) {
    const d = pick(devices);
    for (let n = Math.floor(random() * 4); n > 0; n--) person(d);
    await go(d);
  }
  quiet = true;
  for (const d of devices) download(d, true);
  const fail = (what) => ({ what, seed, log, settings: { edits, others, faults, most } });
  let last = -1;
  for (let i = 0; ; i++) {
    const s = [await go(devices[0]), await go(devices[1])];
    if (s.some((x) => x.state !== "idle")) return fail("at rest, a sync isn't in sync: " + JSON.stringify(s));
    if (s[1].generation === last && s[0].generation === last) break;
    if (i > 10) return fail("the devices never come to rest");
    last = s[1].generation;
  }
  const [x, y] = devices.map((d) => names(d).map((p) => p + " = " + d.f.text(p)));
  if (x.join("\n") !== y.join("\n")) return fail("the devices differ:\n  a: " + x.join(", ") + "\n  b: " + y.join(", "));
  const third = memFiles();
  await new VolumeSync(third, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device: "dev-c", store: memStore() }).sync();
  if (names({ f: third }).map((p) => p + " = " + third.text(p)).join("\n") !== x.join("\n")) return fail("the volume differs: " + third.names());
  const live = new Set(names(devices[0]).map((p) => devices[0].f.text(p)));
  for (const t of written.keys()) if (!dropped.has(t) && !live.has(t)) return fail(`"${t}" (${written.get(t)}) is gone, and nobody replaced or deleted it`);
  for (const d of devices) for (const c of d.made) if (!d.reported.has(c)) return fail(`${d.name}'s conflict copy ${c} was never reported`);
  if (!replyLost) for (const t of live) if (dropped.has(t) && !kept.has(await sha256(enc.encode(t)))) return fail(`"${t}" is back, though it was replaced or deleted`);
  return null;
}

const h = await startCloud({ accounts: [A, B], cloud: true });
try {
  const browser = (cookie, o = {}) => (u, init = {}) => {
    const path = u.slice(h.url.length);
    if (o.fail?.(path, init)) return Promise.resolve(new Response(JSON.stringify({ error: { code: "unavailable", message: "injected" } }), { status: 503 }));
    const headers = { ...(init.headers ?? {}), cookie, origin: h.url };
    if (init.body !== undefined) headers["content-length"] = String(Buffer.byteLength(init.body));
    return h.fetchAt(h.url, path, { ...init, headers });
  };
  const cA1 = await h.signIn(A), cA2 = await h.signIn(A), cB = await h.signIn(B);
  const client1 = new CloudClient(h.url, { fetch: browser(cA1) }), client2 = new CloudClient(h.url, { fetch: browser(cA2) });
  const pass = "correct horse battery staple";

  // ---- a volume: made with its key file, unlocked by its passphrase, not by another
  const vid = await VolumeSync.create(client1, mockCore, pass);
  ok(/^[a-z2-7]{26}$/.test(vid), "a volume made: " + vid);
  const repo1 = await VolumeSync.open(client1, mockCore, vid, pass), repo2 = await VolumeSync.open(client2, mockCore, vid, pass);
  ok(repo1 && repo2, "unlocked by its passphrase on both devices");
  const bad = await refused(VolumeSync.open(client2, mockCore, vid, "wrong"));
  ok(bad instanceof CoreError && bad.kind === "BadKey", "a wrong passphrase: BadKey: " + bad);
  const weak = await refused(mockCore.createKey(pass, { N: 1024, r: 8, p: 1 }));
  ok(weak instanceof CoreError && weak.kind === "WeakKey", "a key below the KDF floor is refused: " + weak);

  const f1 = memFiles(), f2 = memFiles();
  let commits = 0;
  const s1 = new VolumeSync(f1, { vid, client: client1, repo: repo1, device: "dev-a", store: memStore(), hooks: { beforeCommit: async () => void commits++ } });
  const s2 = new VolumeSync(f2, { vid, client: client2, repo: repo2, device: "dev-b", store: memStore() });
  const states = [];
  s1.onState((s) => states.push(s.state));

  // ---- one device's files appear on the other
  f1.put("notes.txt", "hello from a");
  f1.put("dir/deep.txt", "deep");
  let r = await s1.start();
  ok(r.state === "idle" && r.generation === 1, "device A's first sync: generation 1: " + JSON.stringify(r));
  ok(states.includes("pulling") && states.includes("pushing") && commits === 1, "…it pulled, then pushed (states seen, beforeCommit called once)");
  r = await s2.sync();
  ok(r.state === "idle" && r.generation === 1 && f2.text("notes.txt") === "hello from a" && f2.text("dir/deep.txt") === "deep", "device B pulls both files: " + f2.names());
  r = await s2.sync();
  ok(r.state === "idle" && r.generation === 1, "nothing changed: no new commit");

  // ---- changes on both sides, different files: both land on both
  f2.put("notes.txt", "edited on b");
  f1.put("b.txt", "new on a");
  await s1.sync();
  r = await s2.sync();
  ok(r.state === "idle" && r.generation === 3 && f2.text("b.txt") === "new on a" && f2.text("notes.txt") === "edited on b", "B merges A's new file and pushes its edit: " + JSON.stringify(r));
  await s1.sync();
  ok(f1.text("notes.txt") === "edited on b" && f1.text("b.txt") === "new on a", "A gets B's edit");

  // ---- the same file changed on both: both kept, the remote's under the name
  f1.put("notes.txt", "a's version");
  f2.put("notes.txt", "b's version");
  await s1.sync();
  r = await s2.sync();
  ok(f2.text("notes.txt") === "a's version" && f2.text("notes (conflict, dev-b).txt") === "b's version", "a conflict on B: A's under the name, B's as a conflict copy: " + f2.names());
  ok(r.state === "idle" && JSON.stringify(r.conflicts) === JSON.stringify(["notes (conflict, dev-b).txt"]), "…reported: " + JSON.stringify(r.conflicts));
  await s1.sync();
  ok(f1.text("notes (conflict, dev-b).txt") === "b's version" && f1.text("notes.txt") === "a's version", "A gets the conflict copy too");

  // ---- a remote removal: to Trash, not gone
  f1.files.delete("b.txt");
  await s1.sync();
  await s2.sync();
  ok(f2.text("b.txt") === undefined && f2.trash.some(([p]) => p === "b.txt"), "a file removed on A goes to B's Trash");

  // ---- removed here, changed there: the change is kept
  f2.files.delete("dir/deep.txt");
  f1.put("dir/deep.txt", "deep, edited on a");
  await s1.sync();
  await s2.sync();
  ok(f2.text("dir/deep.txt") === "deep, edited on a", "removed on B, edited on A: A's edit comes back to B");

  // ---- removed there, changed here: the change is kept and pushed back
  f1.put("keep.txt", "v1");
  await s1.sync();
  await s2.sync();
  f1.files.delete("keep.txt");
  f2.put("keep.txt", "edited on b");
  await s1.sync();
  await s2.sync();
  ok(f2.text("keep.txt") === "edited on b" && !f2.trash.some(([p]) => p === "keep.txt"), "removed on A, edited on B: B keeps its edit, nothing to Trash");
  await s1.sync();
  ok(f1.text("keep.txt") === "edited on b", "…and A gets the edit back");

  // ---- both push at once: one commits, the other pulls, merges and commits after it
  f1.put("race-a.txt", "a");
  f2.put("race-b.txt", "b");
  const [ra, rb] = await Promise.all([s1.sync(), s2.sync()]);
  ok(ra.state === "idle" && rb.state === "idle", "two devices syncing at once both finish: " + ra.state + " " + rb.state);
  await s1.sync();
  await s2.sync();
  ok(f1.names() === f2.names() && f1.text("race-b.txt") === "b" && f2.text("race-a.txt") === "a", "…and both end with both files: " + f1.names());

  // ---- a local edit landing during the sync, on a file the remote changed: both kept, never overwritten
  f1.put("live.txt", "v1");
  await s1.sync();
  await s2.sync();
  f1.put("live.txt", "v2 from a");
  await s1.sync();
  f2.afterList = () => f2.put("live.txt", "typed on b during the sync");
  await s2.sync();
  ok(f2.text("live.txt") === "v2 from a" && f2.text("live (conflict, dev-b).txt") === "typed on b during the sync", "an edit made after the listing isn't overwritten: kept as a conflict copy: " + f2.names());
  await s1.sync();

  // ---- a staged object gone before the commit (410): uploaded again under a new push, then committed
  {
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    let lost = 0;
    const s5 = new VolumeSync(f1, { vid, client: client1, repo: repo1, device: "dev-a", store: memStore(), hooks: { beforeCommit: async () => {
      if (lost++ > 0) return;
      const listed = await bucket.list({ prefix: `up/${vid}/` });
      for (const o of listed.objects) await bucket.delete(o.key);
    } } });
    await s5.sync();
    f1.put("after-410.txt", "survives a lost staging");
    const before = (await client1.head(vid)).generation;
    r = await s5.sync();
    ok(r.state === "idle" && r.generation === before + 1 && lost === 2, "staging lost before the commit: 410, uploaded again once, committed: " + JSON.stringify(r) + " rounds " + lost);
    await s2.sync();
    ok(f2.text("after-410.txt") === "survives a lost staging", "…and the other device gets the file");
  }

  // ---- a push too large for the core (TooLarge past its packs per snapshot): split, every file lands, two commits
  {
    const small = {
      ...repo1,
      loadIndex: (...a) => repo1.loadIndex(...a), snapshot: (...a) => repo1.snapshot(...a), list: (...a) => repo1.list(...a),
      read: (...a) => repo1.read(...a), diff: (...a) => repo1.diff(...a),
      edit: (base, changes, ...rest) => (changes.length > 2 ? Promise.reject(new CoreError("TooLarge", "over the core's packs per snapshot")) : repo1.edit(base, changes, ...rest)),
    };
    const s6 = new VolumeSync(f1, { vid, client: client1, repo: small, device: "dev-a", store: memStore() });
    await s6.sync();
    for (const n of [1, 2, 3, 4, 5]) f1.put(`bulk-${n}.txt`, "bulk " + n);
    const before = (await client1.head(vid)).generation;
    r = await s6.sync();
    ok(r.state === "idle" && r.generation === before + 3, "five files, at most two per push: split into three commits: " + JSON.stringify(r) + " from " + before);
    await s2.sync();
    ok([1, 2, 3, 4, 5].every((n) => f2.text(`bulk-${n}.txt`) === "bulk " + n), "…every file reaches the other device");
  }

  // ---- a volume at the index-file limit: nothing pushed, no file blamed, pulls still fine; a file over the per-file
  // limit is kept here and named, the others pushed
  {
    const fake = Array.from({ length: 1000 }, (_, i) => i.toString(16).padStart(64, "f"));
    const full = Object.create(client1);
    full.head = async (v) => {
      const h = await client1.head(v);
      return { ...h, index: [...h.index, ...fake].slice(0, 1000) };
    };
    const realIds = new Set();
    const loose = {
      loadIndex: (ids, f) => repo1.loadIndex(ids.filter((id) => !id.startsWith("ffff") || realIds.has(id)), f),
      snapshot: (...a) => repo1.snapshot(...a), list: (...a) => repo1.list(...a), read: (...a) => repo1.read(...a),
      diff: (...a) => repo1.diff(...a), edit: (...a) => repo1.edit(...a),
    };
    for (const id of (await client1.head(vid)).index) realIds.add(id);
    const fs = memFiles();
    const s7 = new VolumeSync(fs, { vid, client: full, repo: loose, device: "dev-x", store: memStore() });
    r = await s7.sync();
    ok(r.state === "idle", "at the index limit, nothing of ours to push: a pull is fine: " + JSON.stringify(r).slice(0, 120));
    fs.put("blocked.txt", "can't go yet");
    r = await s7.sync();
    ok(r.state === "needs-compaction" && r.index_files === 1000 && fs.text("blocked.txt") === "can't go yet", "at the index limit with a change: needs-compaction, the file kept, none blamed: " + JSON.stringify(r));

    const huge = new Uint8Array((64 << 20) + 1);
    f1.files.set("huge.bin", huge);
    f1.put("small-beside.txt", "goes");
    r = await s1.sync();
    ok(r.state === "idle" && JSON.stringify(r.too_large) === '["huge.bin"]', "a file over 64 MiB: kept here, named in too_large: " + JSON.stringify(r.too_large));
    await s2.sync();
    ok(f2.text("small-beside.txt") === "goes" && !f2.files.has("huge.bin"), "…the other changes pushed, the large file not");
    f1.files.delete("huge.bin");
  }

  // ---- never empty: a volume that's gone, a HEAD that can't be read, a corrupted object
  {
    const before = f1.names();
    const lost = new VolumeSync(f1, { vid: "aaaaaaaaaaaaaaaaaaaaaaaaaa", client: client1, repo: repo1, device: "dev-a", store: memStore() });
    r = await lost.sync();
    ok(r.state === "volume-missing" && (r.status === 404 || r.status === 403), "a volume that isn't there: volume-missing: " + JSON.stringify(r));
    ok(f1.names() === before && f1.trash.length === 0, "…every local file kept, nothing to Trash");

    const flaky = new CloudClient(h.url, { fetch: browser(cA1, { fail: (p) => p.endsWith("/head") }) });
    const s3 = new VolumeSync(f1, { vid, client: flaky, repo: repo1, device: "dev-a", store: memStore() });
    r = await s3.sync();
    ok(r.state === "error" && f1.names() === before && f1.trash.length === 0, "HEAD unreadable (503): error, nothing applied or removed: " + JSON.stringify(r));

    // (a later snapshot whose bytes no longer match its name: CorruptBlob, nothing applied)
    f2.put("after.txt", "later");
    await s2.sync();
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    const head = await client1.head(vid);
    await bucket.put(`v/${vid}/snapshots/${head.snapshot}`, '{"v":1,"tree":{}}');
    const fresh = memFiles();
    fresh.put("mine.txt", "local only");
    const s4 = new VolumeSync(fresh, { vid, client: client1, repo: await VolumeSync.open(client1, mockCore, vid, pass), device: "dev-c", store: memStore() });
    r = await s4.sync();
    ok(r.state === "error" && /CorruptBlob/.test(r.message) && fresh.names() === "mine.txt" && fresh.trash.length === 0, "a corrupted snapshot: error (CorruptBlob), nothing applied, nothing removed: " + JSON.stringify(r));
  }

  // ---- the page's ?cloud= hook: a new volume needs a strong passphrase; a wrong one asks again; cancel is null
  {
    ok(cloudParam("?cloud=new") === "new" && cloudParam("?cloud=" + vid) === vid && cloudParam("?cloud=../x") === null && cloudParam("") === null, "?cloud= parsed: new, a volume id, nothing else");
    ok(passphraseProblem("short1A!") !== null && passphraseProblem("alllowercaseletters") !== null && passphraseProblem("Tr0ub4dor&3xyz") === null && passphraseProblem("correct horse battery staple") === null && passphraseProblem(" correct horse battery staple") !== null && passphraseProblem("aaaaaaaaaaaaaaaaaaaaaaaa") !== null,
      "passphrase strength: short or one-kind refused; 12+ of three kinds or 20+ varied accepted; edge spaces refused");
    ok(/unlocks this drive/.test(PASSPHRASE_COPY) && /guess/.test(PASSPHRASE_COPY), "the copy says what unlocks the drive and that it can be guessed offline");
    const asked = [];
    const ask = (answers) => async (o) => (asked.push(o), answers.shift() ?? null);
    const mf = memFiles();
    mf.put("first.txt", "mounted");
    let url = null;
    const made = await mountCloud("new", { core: mockCore, client: client1, files: mf, device: "dev-m", askPassphrase: ask(["weak", pass]), setVolumeInUrl: (v) => (url = v) });
    ok(made && /^[a-z2-7]{26}$/.test(made.vid) && url === made.vid && asked.length === 2 && asked[1].creating && /12 characters/.test(asked[1].again ?? ""), "a new volume: a weak passphrase asked again, then made, its id put in the address");
    let st = await made.sync.sync();
    ok(st.state === "idle" && st.generation === 1, "…and the folder synced to it: " + JSON.stringify(st));
    asked.length = 0;
    const mf2 = memFiles();
    const opened = await mountCloud(made.vid, { core: mockCore, client: client2, files: mf2, device: "dev-n", askPassphrase: ask(["not it", pass]) });
    st = await opened.sync.sync();
    ok(asked.length === 2 && /doesn't open/.test(asked[1].again ?? "") && mf2.text("first.txt") === "mounted", "opening it elsewhere: a wrong passphrase asked again, then its files arrive");
    ok((await mountCloud(made.vid, { core: mockCore, client: client2, files: memFiles(), device: "dev-n", askPassphrase: ask([]) })) === null, "cancelled: null, nothing mounted");

    // (a volume opened here for the first time, its folder already holding files: asked how many would go up; no answer
    // or no, and nothing is mounted or sent; yes, and they sync; once synced, never asked again)
    const genOf = async () => (await client1.head(made.vid)).generation;
    const g0 = await genOf();
    const held = memFiles();
    held.put("other-a.txt", "not this drive's");
    held.put("other-b.txt", "nor this");
    const storeP = memStore(), confirms = [];
    const confirmWith = (answer) => async (o) => (confirms.push(o), answer);
    const openP = (confirmFirstSync) => mountCloud(made.vid, { core: mockCore, client: client2, files: held, device: "dev-p", store: storeP, askPassphrase: ask([pass]), ...(confirmFirstSync ? { confirmFirstSync } : {}) });
    ok((await openP(confirmWith(false))) === null && confirms.length === 1 && confirms[0].vid === made.vid && confirms[0].files === 2 && (await genOf()) === g0,
      "first open with 2 files already in its folder: asked (2 files), declined: nothing mounted, nothing sent: " + JSON.stringify(confirms));
    ok((await openP(null)) === null && (await genOf()) === g0, "…no one to ask: refused the same way, nothing sent");
    const yes = await openP(confirmWith(true));
    st = await yes.sync.sync();
    ok(yes && st.state === "idle" && st.generation === g0 + 1 && confirms.length === 2, "…accepted: mounted, the folder's files synced: " + JSON.stringify(st));
    confirms.length = 0;
    const again = await openP(confirmWith(false));
    ok(again && confirms.length === 0, "a volume this device has synced before: opened without asking");

    // (one folder per volume: the host's folder for each volume id, asked for by that id)
    const folders = new Map(), wanted = [];
    const folderFor = async (v) => (wanted.push(v), folders.get(v) ?? (folders.set(v, memFiles()), folders.get(v)));
    const madeB = await mountCloud("new", { core: mockCore, client: client1, files: folderFor, device: "dev-q", store: memStore(), askPassphrase: ask([pass]), setVolumeInUrl() {} });
    folders.get(madeB.vid)?.put("b-only.txt", "volume B");
    await madeB.sync.sync();
    const openA = await mountCloud(made.vid, { core: mockCore, client: client1, files: folderFor, device: "dev-q", store: memStore(), askPassphrase: ask([pass]) });
    await openA.sync.sync();
    ok(JSON.stringify(wanted) === JSON.stringify([madeB.vid, made.vid]) && folders.get(made.vid)?.text("b-only.txt") === undefined && folders.get(made.vid)?.text("first.txt") === "mounted" && (await client1.head(madeB.vid)).generation === 1,
      "each volume its own folder: B's file stays in B's, A's folder gets only A's files: " + JSON.stringify(wanted));
  }

  // ---- without localStorage the base lasts for this sync instance only
  for (const storage of ["missing", "blocked"]) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() {
      if (storage === "blocked") throw new Error("storage denied");
      return undefined;
    } });
    try {
      // (B deletes A's file. Only the device under test goes without a store.)
      for (const side of ["remote", "local"]) {
        const v = await VolumeSync.create(client1, mockCore, pass);
        const a = memFiles(), b = memFiles();
        const opts = { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-a" };
        const sa = new VolumeSync(a, side === "remote" ? opts : { ...opts, store: memStore() });
        const sb = new VolumeSync(b, { vid: v, client: client2, repo: await VolumeSync.open(client2, mockCore, v, pass), device: "dev-b",
          store: side === "local" ? undefined : memStore() });
        a.put("x", "one");
        await sa.sync();
        const first = await sb.sync();
        if (side === "remote")
          ok(sa.hasBase() && !new VolumeSync(memFiles(), opts).hasBase(),
            storage + " localStorage: another instance on the same device starts without the first one's base");
        const removed = b.files.delete("x");
        const pushed = await sb.sync();
        const pulled = await sa.sync();
        ok(first.generation === 1 && removed && pushed.generation === 2 && pulled.generation === 2 && (await client1.head(v)).generation === 2 &&
          !b.files.has("x") && !a.files.has("x") && a.trash[0]?.[0] === "x",
          storage + " localStorage: " + side + " deletion reaches Trash with just one commit: " + JSON.stringify({ pushed, pulled }));
      }
    } finally {
      if (saved) Object.defineProperty(globalThis, "localStorage", saved);
      else delete globalThis.localStorage;
    }
  }

  // ---- localStorage that refuses one save (a full quota) and is later cleared under a running sync: the refused save
  // is an error and the next one lands, so a reopened instance starts from the newest base; and the running instance
  // keeps its own base when storage forgets it
  {
    const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const m = new Map();
    let full = false;
    const ls = {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => { if (full) throw new Error("QuotaExceededError"); m.set(k, v); },
      clear: () => m.clear(),
    };
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => ls });
    try {
      const v = await VolumeSync.create(client1, mockCore, pass);
      const a = memFiles(), b = memFiles();
      const opts = { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-a" };
      const sa = new VolumeSync(a, opts);
      const sb = new VolumeSync(b, { vid: v, client: client2, repo: await VolumeSync.open(client2, mockCore, v, pass), device: "dev-b", store: memStore() });
      a.put("x", "one");
      a.put("y", "one");
      await sa.sync();
      await sb.sync();
      b.put("x", "two");
      await sb.sync();
      full = true;
      const refused = await sa.sync();
      full = false;
      b.files.delete("y");
      await sb.sync();
      const landed = await sa.sync();
      const reopened = new VolumeSync(a, opts);
      a.put("x", "one");
      const after = await reopened.sync();
      const check = memFiles();
      await new VolumeSync(check, { ...opts, client: client2, repo: await VolumeSync.open(client2, mockCore, v, pass), device: "dev-c", store: memStore() }).sync();
      ok(refused.state === "error" && landed.state === "idle" && landed.generation === 3 && after.generation === 4 && check.text("x") === "one" && !check.files.has("y"),
        "a save storage refuses is an error, the next one lands, and a reopened instance pushes its edit: " + JSON.stringify({ refused, landed, after }));

      // (storage cleared under the running instance: a remote deletion is still trashed, never republished)
      await sb.sync();
      b.files.delete("x");
      await sb.sync();
      ls.clear();
      const s = await reopened.sync();
      ok(s.generation === 5 && (await client1.head(v)).generation === 5 && !a.files.has("x"),
        "storage cleared under a running sync: its own base is kept, a remote deletion stays deleted: " + JSON.stringify(s));

      // (the same as first reported: two files through generation 2, one removed there, storage cleared, then this
      // instance, open all along, syncs; the file it still agrees on isn't sent again either)
      const v2 = await VolumeSync.create(client1, mockCore, pass);
      const c = memFiles(), d = memFiles();
      const sc = new VolumeSync(c, { ...opts, vid: v2, repo: await VolumeSync.open(client1, mockCore, v2, pass) });
      const sd = new VolumeSync(d, { vid: v2, client: client2, repo: await VolumeSync.open(client2, mockCore, v2, pass), device: "dev-b", store: memStore() });
      c.put("keep", "k");
      await sc.sync();
      await sd.sync();
      d.put("x", "one");
      await sd.sync();
      await sc.sync();
      d.files.delete("x");
      await sd.sync();
      ls.clear();
      const live = await sc.sync();
      ok(live.state === "idle" && live.generation === 3 && (await client1.head(v2)).generation === 3 && c.names() === "keep" && c.trash[0]?.[0] === "x" && m.size > 0,
        "storage cleared under an open sync, then a remote deletion pulled: to Trash, generation 3 stands, the base stored again: " + JSON.stringify(live) + " " + c.names());
    } finally {
      if (saved) Object.defineProperty(globalThis, "localStorage", saved);
      else delete globalThis.localStorage;
    }
  }

  // ---- the mounted folder: a missing root isn't an empty listing, and a different folder gets a fresh base
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const opts = { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-w", store: memStore() };
    const ws = memWorkspace(), { entries } = ws;
    const drive = ws.folder("/drive");
    await ws.putFile("/drive/keep", enc.encode("here"));
    const files = workspaceFiles(ws, { ...drive, path: "/drive/" });
    const sync = new VolumeSync(files, opts);
    ok((await sync.sync()).generation === 1 && new VolumeSync(workspaceFiles(ws, drive), opts).hasBase(),
      "the same workspace and folder, reopened: its base kept");
    entries.clear();
    for (const kind of ["missing", "file"]) {
      if (kind === "file") await ws.putFile("/drive", enc.encode("in the way"));
      const s = await sync.sync();
      ok(s.state === "error" && /folder/.test(s.message) && (await client1.head(v)).generation === 1,
        "drive root " + kind + ": error, no deletion pushed: " + JSON.stringify(s));
    }

    const other = ws.folder("/other");
    const fresh = new VolumeSync(workspaceFiles(ws, other), opts);
    ok(!fresh.hasBase() && (await fresh.sync()).generation === 1 && dec.decode(entries.get("/other/keep")?.bytes) === "here",
      "an empty folder elsewhere on the same device: first pull, no push");
    for (const identity of [{ workspace: "two", generation: 1 }, { workspace: "one", generation: 2 }]) {
      ws.identity = identity;
      let asked;
      const mounted = await mountCloud(v, { ...opts, core: mockCore, askPassphrase: async () => pass, files: workspaceFiles(ws, other),
        confirmFirstSync: async (o) => (asked = o, false) });
      if (mounted) await mounted.sync.sync();
      ok(!mounted && asked?.files === 1 && (await client1.head(v)).generation === 1,
        "a different workspace or reset at the same path: asked before uploading, declined");
    }
  }

  // ---- the folder made again at its path, between syncs: a fresh base (a pull), never the old one's deletions; and a
  // folder with no id can't be mounted (its base couldn't be told from another's)
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const store = memStore();
    const opts = { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-r", store };
    const ws = memWorkspace();
    const drive = ws.folder("/drive");
    await ws.putFile("/drive/x", enc.encode("keep"));
    const first = await new VolumeSync(workspaceFiles(ws, drive), opts).sync();
    ws.move("/drive", "/renamed");
    const again = new VolumeSync(workspaceFiles(ws, ws.folder("/drive")), opts);
    const s = await again.sync();
    ok(first.generation === 1 && s.generation === 1 && (await client1.head(v)).generation === 1 && dec.decode(ws.entries.get("/drive/x")?.bytes) === "keep",
      "a folder made again where the synced one was: pulls, commits nothing: " + JSON.stringify(s));
    ws.move("/drive", "/renamed2");
    ws.folder("/drive");
    await ws.putFile("/drive/z", enc.encode("unrelated"));
    let asked;
    const mounted = await mountCloud(v, { ...opts, core: mockCore, askPassphrase: async () => pass, files: workspaceFiles(ws, ws.entries.get("/drive")),
      confirmFirstSync: async (o) => (asked = o, false) });
    ok(!mounted && asked?.files === 1 && (await client1.head(v)).generation === 1, "a replacement holding files: asked first, a no sends nothing");
    let threw = null;
    try { workspaceFiles(ws, { path: "/drive" }); } catch (e) { threw = e; }
    ok(/folder id/.test(threw?.message), "a folder without an id: refused");
  }

  // ---- the folder moved or replaced while a pull downloads: the sync stops, nothing written, removed or pushed
  for (const how of ["moved", "replaced"]) {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const repo = await VolumeSync.open(client1, mockCore, v, pass);
    const opts = { vid: v, client: client1, repo, device: "dev-m", store: memStore() };
    const ws = memWorkspace();
    const files = workspaceFiles(ws, ws.folder("/drive"));
    await ws.putFile("/drive/x", enc.encode("agreed"));
    const sync = new VolumeSync(files, opts);
    await sync.sync();
    await ws.putFile("/drive/x", enc.encode("edited here"));
    const b = memFiles();
    const sb = new VolumeSync(b, { vid: v, client: client2, repo: await VolumeSync.open(client2, mockCore, v, pass), device: "dev-b", store: memStore() });
    await sb.sync();
    b.put("y", "incoming");
    await sb.sync();
    // (the move lands while y's bytes are on their way)
    const read = repo.read.bind(repo);
    repo.read = async (...a) => {
      const bytes = await read(...a);
      repo.read = read;
      ws.move("/drive", "/elsewhere");
      if (how === "replaced") { ws.folder("/drive"); await ws.putFile("/drive/x", enc.encode("unrelated")); }
      return bytes;
    };
    const s = await sync.sync();
    const check = memFiles();
    await new VolumeSync(check, { vid: v, client: client2, repo: await VolumeSync.open(client2, mockCore, v, pass), device: "dev-c", store: memStore() }).sync();
    ok(s.state === "error" && /folder/.test(s.message) && (await client1.head(v)).generation === 2 && check.text("x") === "agreed" && check.text("y") === "incoming" &&
      ![...ws.entries.keys()].some((p) => how === "moved" ? p.startsWith("/drive") : p === "/drive/y") && dec.decode(ws.entries.get("/elsewhere/x")?.bytes) === "edited here",
      "the folder " + how + " during a pull: error, generation 2 keeps x and y, nothing written: " + JSON.stringify(s));
  }

  // ---- the folder moved after the listing, before the push rereads a changed file: an error, never its deletion
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const ws = memWorkspace();
    const sync = new VolumeSync(workspaceFiles(ws, ws.folder("/drive")),
      { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-m", store: memStore() });
    await ws.putFile("/drive/x", enc.encode("agreed"));
    await sync.sync();
    await ws.putFile("/drive/x", enc.encode("edited"));
    const stat = ws.stat;
    ws.stat = async (path) => {
      if (path === "/drive/x") { ws.stat = stat; ws.move("/drive", "/elsewhere"); }
      return stat(path);
    };
    const s = await sync.sync();
    ok(s.state === "error" && /folder/.test(s.message) && (await client1.head(v)).generation === 1,
      "the folder moved before a changed file is reread: error, nothing pushed: " + JSON.stringify(s));
  }

  // ---- an upgrade: a base kept before folders were per volume (by volume and device only) never applies to the new
  // folder, so its being empty isn't a deletion of every file
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const store = memStore();
    const opts = { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-u", store };
    const old = memFiles();
    old.put("a", "one");
    old.put("b", "two");
    await new VolumeSync(old, opts).sync();
    ok(store.get(`sagebrush-cloud-volume:${v}:dev-u`), "the old page kept its base by volume and device");
    const ws = memWorkspace();
    const files = workspaceFiles(ws, ws.folder("/Cloud/" + v));
    const sync = new VolumeSync(files, opts);
    const s = await sync.sync();
    ok(s.generation === 1 && (await client1.head(v)).generation === 1 && [...(await files.list()).keys()].sort().join() === "a,b",
      "the new empty folder pulls both files and pushes no deletion: " + JSON.stringify(s));
  }

  // ---- files known to the workspace but still to be fetched: never a local removal
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const opts = { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-w", store: memStore() };
    const ws = memWorkspace();
    const drive = ws.folder("/drive");
    await ws.putFile("/drive/p", enc.encode("pending"));
    await ws.putFile("/drive/q", enc.encode("delete later"));
    const entry = ws.entries.get("/drive/p"), hash = entry.sha256;
    const files = workspaceFiles(ws, drive), sync = new VolumeSync(files, opts);
    await sync.sync();
    entry.remote = true;
    ok((await files.list()).get("p") === hash && (await files.sha("p")) === hash && (await sync.sync()).generation === 1,
      "a pending file: listed and rechecked by its SHA without reading the bytes");
    delete entry.sha256;
    const s = await sync.sync();
    ok(s.state === "idle" && s.generation === 1 && (await client1.head(v)).generation === 1,
      "a pending file without a SHA: skipped, never a deletion: " + JSON.stringify(s));
    ws.entries.delete("/drive/q");
    await sync.sync();
    const other = memFiles();
    const pulled = await new VolumeSync(other, { ...opts, store: memStore() }).sync();
    ok(pulled.generation === 2 && other.names() === "p" && other.text("p") === "pending",
      "only a real deletion beside a pending file is pushed");
  }

  // ---- even a successful HEAD can't lose a snapshot
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const fs = memFiles(), client = Object.create(client1), store = memStore();
    const sync = new VolumeSync(fs, { vid: v, client, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-a", store });
    fs.put("keep", "original");
    await sync.sync();
    const head = await client1.head(v), key = `sagebrush-cloud-volume:${v}:dev-a`, base = store.get(key);
    client.head = async () => { const { snapshot, ...rest } = head; return rest; };
    fs.put("other", "local");
    const s = await sync.sync();
    ok(s.state === "error" && /snapshot/.test(s.message) && base && store.get(key) === base && fs.text("keep") === "original" && fs.text("other") === "local" &&
      (await client1.head(v)).snapshot === head.snapshot, "generation 1 without a snapshot: error, neither side nor base changed: " + JSON.stringify(s));
  }

  // ---- ordinary files even when their names are properties of Object.prototype
  {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const a = memFiles(), b = memFiles();
    const sa = new VolumeSync(a, { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-a", store: memStore() });
    const sb = new VolumeSync(b, { vid: v, client: client2, repo: await VolumeSync.open(client2, mockCore, v, pass), device: "dev-b", store: memStore() });
    a.put("__proto__", "one");
    a.put("constructor", "two");
    await sa.sync();
    await sb.sync();
    ok(b.text("__proto__") === "one" && b.text("constructor") === "two" && (await sa.sync()).generation === 1 && (await sb.sync()).generation === 1,
      "__proto__ and constructor: both arrive, neither device pushes again");
    a.files.clear();
    await sa.sync();
    const s = await sb.sync();
    ok(s.generation === 2 && !b.files.size && b.trash.length === 2, "both deletions reach Trash: " + b.names());
  }

  // ---- a pull that fails partway (one pack corrupted): no removal applied, every local file kept, the base not moved
  {
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    const fa = memFiles(), fb = memFiles();
    const va = await VolumeSync.create(client1, mockCore, pass);
    const sa = new VolumeSync(fa, { vid: va, client: client1, repo: await VolumeSync.open(client1, mockCore, va, pass), device: "dev-a", store: memStore() });
    const storeB = memStore();
    const sb = new VolumeSync(fb, { vid: va, client: client2, repo: await VolumeSync.open(client2, mockCore, va, pass), device: "dev-b", store: storeB });
    fa.put("ab-good.txt", "old");
    fa.put("bad.txt", "old");
    fa.put("aa-gone.txt", "removed on a later");
    await sa.sync();
    await sb.sync();
    ok(fb.text("aa-gone.txt") === "removed on a later", "(b has the file a will remove)");
    const baseBefore = storeB.get(`sagebrush-cloud-volume:${va}:dev-b`);
    const before = new Set((await bucket.list({ prefix: `v/${va}/data/` })).objects.map((o) => o.key));
    fa.put("ab-good.txt", "verified");
    fa.put("bad.txt", "this pack gets corrupted");
    fa.files.delete("aa-gone.txt");
    await sa.sync();
    let bad = null;
    for (const o of (await bucket.list({ prefix: `v/${va}/data/` })).objects) {
      if (before.has(o.key)) continue;
      if ((await (await bucket.get(o.key)).text()).includes("this pack gets corrupted")) bad = o.key;
    }
    ok(bad !== null, "(the new pack found)");
    await bucket.put(bad, "not the bytes its name says");
    for (let i = 1; i <= 2; i++) {
      const rb = await sb.sync();
      ok(fb.text("ab-good.txt") === "verified" && fb.text("bad.txt") === "old", "only the edit whose pack verified was applied");
      ok(rb.state === "error" && /CorruptBlob/.test(rb.message) && fb.text("aa-gone.txt") === "removed on a later" && fb.trash.length === 0 && storeB.get(`sagebrush-cloud-volume:${va}:dev-b`) === baseBefore,
        `pull ${i} fails partway: error, the remote removal NOT applied, nothing to Trash, the base unchanged: ` + JSON.stringify(rb) + " " + fb.names());
    }
  }

  // ---- a local edit landing during a pull, at the exact step named: never written over, never in Trash. `a` is the
  // other device; `b` is the one pulling, over each kind of folder
  const pair = async (folder, o = {}) => {
    const v = await VolumeSync.create(client1, mockCore, pass);
    const a = memFiles(), b = FOLDERS[folder]();
    const sa = new VolumeSync(a, { vid: v, client: client1, repo: await VolumeSync.open(client1, mockCore, v, pass), device: "dev-a", store: memStore() });
    const repo = await VolumeSync.open(client2, mockCore, v, pass);
    const sb = new VolumeSync(b.sync, { vid: v, client: client2, repo, device: "dev-b", store: memStore(), ...o });
    return { v, a, b, sa, sb, repo, gen: async () => (await client1.head(v)).generation };
  };
  const COPY = "x (conflict, dev-b)";
  for (const folder of Object.keys(FOLDERS)) {
    // (x agreed on both, then changed by a; b's own part of the story, then its sync)
    const pulled = async (story) => {
      const d = await pair(folder);
      d.a.put("x", "one");
      await d.sa.sync();
      await d.sb.sync();
      d.a.put("x", "two from a");
      await d.sa.sync();
      story(d.b);
      const s = await d.sb.sync();
      await d.sa.sync();
      return { ...d, s };
    };
    const both = ({ a, b, s }, mine) => s.state === "idle" && b.text("x") === "two from a" && b.text(COPY) === mine && a.text(COPY) === mine && a.text("x") === "two from a";

    let d = await pulled((b) => { b.del("x"); b.onList = () => b.put("x", "made again"); });
    ok(both(d, "made again"), folder + ": deleted here, then made again just after the listing, and changed there: both kept: " + d.b.names() + " " + JSON.stringify(d.s));

    d = await pulled((b) => { b.before.write = () => b.put("x", "typed at the write"); });
    ok(both(d, "typed at the write"), folder + ": an edit after the last check, just before the write: both kept: " + d.b.names() + " " + JSON.stringify(d.s));

    // (another file at its name, which may well be at the same revision)
    d = await pulled((b) => { b.before.write = () => { b.del("x"); b.put("x", "another file"); }; });
    ok(both(d, "another file"), folder + ": deleted and made again just before the write: both kept: " + d.b.names() + " " + JSON.stringify(d.s));

    d = await pulled((b) => { b.put("x", "edited"); b.before.write = () => b.put("x", "made after the copy"); });
    ok(both(d, "edited") && d.b.text("x (conflict, dev-b 2)") === "made after the copy", folder + ": a file made between moving the conflict copy and the write: kept too: " + d.b.names());

    d = await pulled((b) => { b.put("x", "edited"); b.before.rename = () => b.put("x", "edited again"); });
    ok(both(d, "edited again") && d.b.names() === "x," + COPY, folder + ": an edit just before the conflict copy is moved: the copy holds it: " + d.b.names());

    d = await pulled((b) => { b.put("x", "edited"); b.before.rename = () => b.put(COPY, "already here"); });
    // (made after the listing, so the next sync's to push)
    await d.sb.sync();
    await d.sa.sync();
    ok(both(d, "already here") && d.b.text("x (conflict, dev-b 2)") === "edited", folder + ": the conflict copy's own name taken just before the move: the next name, both kept: " + d.b.names());

    d = await pair(folder);
    d.a.put("x", "new from a");
    await d.sa.sync();
    d.b.before.write = () => d.b.put("x", "new here too");
    let s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text("x") === "new from a" && d.b.text(COPY) === "new here too", folder + ": a new file made on both, here just before the write: both kept: " + d.b.names());

    d = await pair(folder);
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del("x");
    await d.sa.sync();
    d.b.before.remove = () => d.b.put("x", "typed at the removal");
    s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text("x") === "typed at the removal" && !d.b.trashed("x").length, folder + ": an edit just before a remote removal: kept, not in Trash: " + JSON.stringify({ s, trash: d.b.trashed("x") }));

    // (…and in the same sync, the edit goes back up, wherever between the listing and the removal it landed)
    for (const when of ["after the listing", "at the removal"]) {
      d = await pair(folder);
      d.a.put("x", "one");
      await d.sa.sync();
      await d.sb.sync();
      d.a.del("x");
      await d.sa.sync();
      const edit = () => d.b.put("x", "typed on b");
      if (when === "at the removal") d.b.before.remove = edit;
      else d.b.onList = edit;
      s = await d.sb.sync();
      const g = await d.gen();
      await d.sa.sync();
      ok(s.state === "idle" && s.generation === 3 && g === 3 && d.b.text("x") === "typed on b" && !d.b.trashed("x").length && d.a.text("x") === "typed on b",
        folder + ": removed there, edited here " + when + ": kept, not in Trash, pushed by the same sync: " + JSON.stringify({ s, g, a: d.a.text("x") }));
    }

    d = await pair(folder);
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del("x");
    await d.sa.sync();
    d.b.before.remove = () => { d.b.del("x"); d.b.put("x", "another file"); };
    s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text("x") === "another file" && !d.b.trashed("x").length, folder + ": deleted and made again just before a remote removal: kept, not in Trash: " + JSON.stringify(s));

    // (a file that never stops changing: an error, the base where it was, never a sync that runs for ever)
    d = await pair(folder);
    d.a.put("x", "one");
    await d.sa.sync();
    let n = 0;
    const again = () => { d.b.put("x", "typed " + n++); d.b.before.rename = again; };
    d.b.put("x", "typed");
    d.b.before.rename = again;
    s = await d.sb.sync();
    delete d.b.before.rename;
    ok(s.state === "error" && /kept changing/.test(s.message) && d.b.text("x") === "typed " + (n - 1) && !d.sb.hasBase(), folder + ": a file changing at every try: an error, the last edit kept: " + JSON.stringify({ s, n }));
    s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text("x") === "one" && d.b.text(COPY) === "typed " + (n - 1), folder + ": …and the next sync finishes: " + d.b.names());
  }

  // ---- removed on the volume while its bytes were still to come here: the removal stands once they arrive
  {
    const removed = async (then) => {
      const d = await pair("workspace"), e = () => d.b.ws.entries.get("/drive/p");
      d.a.put("p", "unchanged");
      d.a.put("q", "beside it");
      await d.sa.sync();
      await d.sb.sync();
      const { sha256: _, ...pending } = e();
      d.b.ws.entries.set("/drive/p", { ...pending, remote: true });
      d.a.del("p");
      await d.sa.sync();
      const first = await d.sb.sync(), kept = !!e(), second = await d.sb.sync();
      await then(d, () => { const { remote: _r, ...here } = e(); d.b.ws.entries.set("/drive/p", here); });
      const s = await d.sb.sync();
      await d.sa.sync();
      return { ...d, s, waited: first.state === "idle" && second.state === "idle" && first.generation === 2 && second.generation === 2 && kept };
    };
    let d = await removed((_, arrive) => arrive());
    ok(d.waited && d.s.state === "idle" && d.s.generation === 2 && (await d.gen()) === 2 && d.b.text("p") === undefined && d.b.trashed("p").join() === "unchanged" && d.a.names() === "q",
      "a file removed there while its download was pending: to Trash once it's here, never published again: " + JSON.stringify(d.s));
    ok((await d.sb.sync()).generation === 2 && d.b.trashed("p").length === 1, "…and that once only");
    d = await removed(({ b }, arrive) => { arrive(); b.put("p", "edited since"); });
    ok(d.waited && d.s.generation === 3 && d.b.text("p") === "edited since" && !d.b.trashed("p").length && d.a.text("p") === "edited since", "…edited here once it came: kept, and pushed: " + JSON.stringify(d.s));
    d = await removed(({ b }, arrive) => { arrive(); b.before.remove = () => b.put("p", "typed at the removal"); });
    ok(d.waited && d.s.generation === 3 && d.b.text("p") === "typed at the removal" && !d.b.trashed("p").length && d.a.text("p") === "typed at the removal", "…edited just before that removal: kept, and pushed: " + JSON.stringify(d.s));
    d = await removed(async ({ a, sa }, arrive) => { arrive(); a.put("p", "back again"); await sa.sync(); });
    ok(d.waited && d.s.state === "idle" && d.b.text("p") === "back again" && d.b.names() === "p,q" && !d.b.trashed("p").length, "…made again there before it came: the new one, no conflict copy: " + d.b.names());
    d = await removed(async ({ a, sa, b }) => { b.del("p"); a.put("p", "unchanged"); await sa.sync(); });
    ok(d.waited && d.s.state === "idle" && d.s.generation === 3 && d.b.text("p") === "unchanged" && d.a.text("p") === "unchanged", "…deleted here before it came, and made again there with the same bytes: the new one arrives: " + JSON.stringify(d.s));
    // (nothing owed any more: the same bytes made here later are a new file)
    d = await removed(({ b }) => b.del("p"));
    d.b.put("p", "unchanged");
    const s = await d.sb.sync();
    ok(d.waited && s.generation === 3 && d.b.text("p") === "unchanged", "…deleted here meanwhile, then made again with the same bytes: a new file, pushed: " + JSON.stringify(s));
  }

  // ---- a pull whose own push loses the race: a file it brought, removed by the other device before our commit, stays
  // removed (never taken for a new one of ours)
  for (const folder of Object.keys(FOLDERS)) {
    let race = null;
    const d = await pair(folder, { hooks: { beforeCommit: async () => { const f = race; race = null; await f?.(); } } });
    d.a.put("z", "from a");
    d.a.put("k", "stays");
    await d.sa.sync();
    d.b.put("mine", "from b");
    let pulled;
    race = async () => { pulled = d.b.text("z"); d.a.del("z"); await d.sa.sync(); };
    const s = await d.sb.sync();
    await d.sa.sync();
    ok(pulled === "from a" && s.state === "idle" && s.generation === 3 && d.b.names() === "k,mine" && d.a.names() === "k,mine" && d.b.trashed("z").join() === "from a",
      folder + ": pulled here, removed there before our commit: removed on both, our own file pushed: " + JSON.stringify({ s, a: d.a.names(), b: d.b.names() }));
  }

  // ---- a pull that fails partway, then goes on: what it already brought isn't taken for this device's own
  for (const folder of Object.keys(FOLDERS)) {
    // (p and q new on a; b's pull writes p, and q's bytes can't be read; then `next`, and both to rest)
    const broken = async (next) => {
      const d = await pair(folder), read = d.repo.read;
      d.a.put("p", "one");
      d.a.put("q", "beside it");
      await d.sa.sync();
      d.repo.read = async (snap, path, ...rest) => { if (path === "q") throw new Error("the connection was lost"); return read.call(d.repo, snap, path, ...rest); };
      const first = await d.sb.sync(), brought = d.b.text("p");
      d.repo.read = read;
      await next(d);
      const s = await d.sb.sync();
      await d.sa.sync();
      return { ...d, s, failed: first.state === "error" && brought === "one" };
    };
    const at = (d, a) => d.failed && d.s.state === "idle" && [d.a, d.b].every((x) => x.names() === [...a.keys()].sort().join(",") && [...a].every(([p, t]) => x.text(p) === t));
    const said = (d) => folder + ": " + JSON.stringify({ s: d.s, a: d.a.names(), b: d.b.names(), failed: d.failed });
    const q = ["q", "beside it"];
    let d = await broken(async ({ a, sa }) => { a.del("p"); await sa.sync(); });
    ok(at(d, new Map([q])) && d.s.generation === 2 && d.b.trashed("p").join() === "one", "a failed pull's file, removed there since: to Trash, never published again: " + said(d));
    d = await broken(async ({ a, sa }) => { a.put("p", "two"); await sa.sync(); });
    ok(at(d, new Map([["p", "two"], q])) && d.s.generation === 2, "…changed there since: the new one, no conflict copy: " + said(d));
    d = await broken(async ({ b }) => b.put("p", "edited here"));
    ok(at(d, new Map([["p", "edited here"], q])) && d.s.generation === 2 && !d.s.conflicts.length, "…edited here since: pushed, no conflict copy: " + said(d));
    d = await broken(async ({ b }) => b.del("p"));
    ok(at(d, new Map([q])) && d.s.generation === 2, "…deleted here since: deleted there: " + said(d));

    // (the folder itself fails partway, after x made way for its conflict copy, or went to Trash; there, x is back as it
    // was: here too, and its going is never pushed as a deletion)
    for (const how of ["conflict", "removal"]) {
      d = await pair(folder);
      d.a.put("x", "one");
      d.a.put("z", "one");
      await d.sa.sync();
      await d.sb.sync();
      const lost = () => { throw new Error("the disk is full"); };
      if (how === "conflict") { d.a.put("x", "two"); d.b.put("x", "edited"); d.b.before.write = lost; }
      else { d.a.del("x"); d.a.del("z"); d.b.before.remove = () => { d.b.before.remove = lost; }; }
      await d.sa.sync();
      const first = await d.sb.sync(), gone = d.b.text("x") === undefined;
      d.a.put("x", "one");
      await d.sa.sync();
      const s = await d.sb.sync();
      await d.sa.sync();
      ok(first.state === "error" && gone && s.state === "idle" && d.b.text("x") === "one" && d.a.text("x") === "one" && (how === "removal" || d.a.text(COPY) === "edited"),
        folder + ": a pull stopped by the folder after a " + how + ", x back there since: back here: " + JSON.stringify({ first, gone, s, a: d.a.names(), b: d.b.names() }));
    }

    // (changed there and back while it was edited here: nothing changed there, so no conflict)
    d = await pair(folder);
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    for (const t of ["two", "one"]) { d.a.put("x", t); await d.sa.sync(); }
    d.b.put("x", "edited");
    let s = await d.sb.sync();
    ok(s.state === "idle" && !s.conflicts.length && d.b.names() === "x" && d.b.text("x") === "edited" && s.generation === 4, folder + ": changed there and back, edited here: the edit, no conflict copy: " + JSON.stringify(s));
    // (edited here and back before the push: nothing to push)
    d.b.put("x", "typed");
    d.b.onList = () => d.b.put("x", "edited");
    s = await d.sb.sync();
    ok(s.state === "idle" && s.generation === 4 && (await d.gen()) === 4, folder + ": edited here and back before the push: nothing pushed: " + JSON.stringify(s));
  }

  // ---- a page closed between its pull and its commit, and opened again: what the pull brought, removed there since, stays
  // removed (the base was kept before the push)
  {
    const store = memStore();
    const d = await pair("memory", { store, hooks: { beforeCommit: async () => { throw new Error("the page is closing"); } } });
    d.a.put("z", "from a");
    d.a.put("k", "stays");
    await d.sa.sync();
    d.b.put("mine", "from b");
    const first = await d.sb.sync(), brought = d.b.text("z");
    d.a.del("z");
    await d.sa.sync();
    const s = await new VolumeSync(d.b.sync, { vid: d.v, client: client2, repo: d.repo, device: "dev-b", store }).sync();
    ok(first.state === "error" && brought === "from a" && s.state === "idle" && d.b.names() === "k,mine" && d.b.trashed("z").join() === "from a",
      "a page closed before its commit, then opened again: a file removed there meanwhile goes to Trash: " + JSON.stringify({ first, s, b: d.b.names() }));
  }

  // ---- a store that refuses the base (full): the edits still go up, and the sync says the error
  {
    const m = memStore();
    let full = false;
    const d = await pair("memory", { store: { get: m.get, set: (k, v) => { if (full) throw new Error("storage is full"); m.set(k, v); } } });
    d.a.put("x", "one");
    await d.sa.sync();
    full = true;
    let s = await d.sb.sync();
    ok(s.state === "error" && /full/.test(s.message) && d.b.text("x") === "one", "a full store, nothing to push: the error said: " + JSON.stringify(s));
    d.b.put("y", "from b");
    s = await d.sb.sync();
    await d.sa.sync();
    ok(s.state === "error" && /full/.test(s.message) && d.a.text("y") === "from b", "…with an edit: pushed all the same, then the error said: " + JSON.stringify({ s, a: d.a.names() }));
    full = false;
    s = await d.sb.sync();
    ok(s.state === "idle" && d.b.names() === "x,y", "…room again: in sync: " + JSON.stringify(s));
  }

  // ---- a file that becomes a folder of its name, or a folder a file: the other device follows, and what was edited there
  // is kept beside it
  for (const folder of Object.keys(FOLDERS)) {
    // (`from` agreed on both; a makes it `to`; b's story, then its sync, and both devices to rest)
    const turned = async (from, to, story = () => {}) => {
      const d = await pair(folder);
      for (const p of from) d.a.put(p, "old " + p);
      await d.sa.sync();
      await d.sb.sync();
      for (const p of from) d.a.del(p);
      for (const p of to) d.a.put(p, "new " + p);
      await d.sa.sync();
      story(d.b, d);
      const s = await d.sb.sync();
      await d.sb.sync();
      await d.sa.sync();
      return { ...d, s };
    };
    const has = (d, want) => {
      const names = Object.keys(want).sort().join(",");
      return d.s.state === "idle" && [d.a, d.b].every((x) => x.names() === names && Object.entries(want).every(([p, t]) => x.text(p) === t));
    };
    const said = (d) => folder + ": " + JSON.stringify({ s: d.s, a: d.a.names(), b: d.b.names() });

    let d = await turned(["x"], ["x/y", "x/z"]);
    ok(has(d, { "x/y": "new x/y", "x/z": "new x/z" }) && d.s.generation === 2 && (await d.gen()) === 2 && d.b.trashed("x").join() === "old x", "x becomes x/y and x/z: they arrive, x to Trash, nothing pushed: " + said(d));
    d = await turned(["x/y", "x/z"], ["x"]);
    ok(has(d, { x: "new x" }) && d.s.generation === 2 && (await d.gen()) === 2 && d.b.trashed("x/y").join() === "old x/y" && d.b.trashed("x/z").join() === "old x/z", "x/y and x/z become x: it arrives, they go to Trash, nothing pushed: " + said(d));
    d = await turned(["x"], ["x/y"], (b) => b.put("x", "edited"));
    ok(has(d, { "x/y": "new x/y", [COPY]: "edited" }) && d.s.conflicts.join() === COPY && !d.b.trashed("x").length, "…x edited here: kept as a conflict copy: " + said(d));
    d = await turned(["x/y", "x/z"], ["x"], (b) => { b.put("x/y", "edited"); b.put("x/n", "new here"); });
    ok(has(d, { x: "new x", [COPY + "/y"]: "edited", [COPY + "/n"]: "new here" }) && d.b.trashed("x/z").join() === "old x/z" && !d.b.trashed("x/y").length, "…files under x edited and made here: kept, together in a conflict copy of the folder: " + said(d));
    d = await turned(["x"], ["x"], (b) => { b.del("x"); b.put("x/w", "ours"); });
    ok(has(d, { x: "new x", [COPY + "/w"]: "ours" }), "x edited there, made a folder here: both kept: " + said(d));
    d = await turned(["x/y"], ["x/y"], (b) => { b.del("x/y"); if (b.ws) b.ws.entries.delete("/drive/x"); b.put("x", "ours"); });
    ok(has(d, { "x/y": "new x/y", [COPY]: "ours" }), "x/y edited there, x made a file here: both kept: " + said(d));
    // (an edit in the way at the last moment)
    d = await turned(["x/y"], ["x"], (b) => { b.before.write = () => b.put("x/late", "typed"); });
    ok(has(d, { x: "new x", [COPY + "/late"]: "typed" }), "a file made under x just before x is written: kept: " + said(d));
    d = await turned(["x"], ["x/y"], (b) => { b.before.remove = () => b.put("x", "typed at the removal"); });
    ok(has(d, { "x/y": "new x/y", [COPY]: "typed at the removal" }) && !d.b.trashed("x").length, "x edited just before it makes way: kept, not in Trash: " + said(d));
    if (folder === "workspace") {
      d = await turned(["x/y"], ["x"], (b) => { const g = (p) => { if (p === "/drive/x") b.put("x/late", "typed"); else b.before.remove = g; }; b.before.remove = g; });
      ok(has(d, { x: "new x", [COPY + "/late"]: "typed" }) && !d.b.trashed("x/late").length, "a file made in the emptied folder just as it goes: kept, not in Trash: " + said(d));
    }
    // (a folder with nothing in it, which no listing shows, has the copy's name)
    if (folder === "workspace") {
      d = await turned(["x/y"], ["x"], (b) => { b.put("x/y", "edited"); b.ws.folder("/drive/" + COPY); b.ws.folder("/drive/" + COPY + "/y"); });
      ok(has(d, { x: "new x", "x (conflict, dev-b 2)/y": "edited" }), "an empty folder at the conflict copy's name: the next name: " + said(d));
    }
    // (listed again partway, for a file made in the way: what the same pull already wrote isn't pushed as ours)
    {
      const e = await pair(folder), pushed = [], edit = e.repo.edit.bind(e.repo);
      e.repo.edit = (from, changes, ...rest) => { pushed.push(...changes.map((c) => c.path)); return edit(from, changes, ...rest); };
      e.a.put("k", "from a");
      e.a.put("x", "from a");
      await e.sa.sync();
      const write = (p) => { if (p.endsWith("k")) e.b.before.write = write; else e.b.put("x/late", "typed"); };
      e.b.before.write = write;
      const s = await e.sb.sync();
      ok(s.state === "idle" && pushed.join() === COPY + "/late" && e.b.text("k") === "from a" && e.b.text("x") === "from a", folder + ": a pull that lists again pushes only what was made here: " + JSON.stringify({ s, pushed }));
    }
    // (a name a failed pull had cleared, gone there since; a file made here at that name while the next pull runs is a
    // person's, never Trash's)
    {
      const e = await pair(folder);
      e.a.put("m", "from a");
      await e.sa.sync();
      e.b.put("m", "ours");
      e.b.before.write = () => { throw new Error("the disk is full"); };
      const s1 = await e.sb.sync();
      e.a.del("m");
      e.a.put("x", "from a");
      await e.sa.sync();
      e.b.before.write = () => { e.b.put("x/late", "typed"); e.b.put("m", "made since"); };
      const s = await e.sb.sync();
      ok(s1.state === "error" && s.state === "idle" && e.b.text("m") === "made since" && !e.b.trashed("m").length && e.b.text("m (conflict, dev-b)") === "ours" && e.b.text("x") === "from a", folder + ": a file made during a pull at a name an earlier one had cleared: kept, not in Trash: " + JSON.stringify({ s1, s, b: e.b.names(), trash: e.b.trashed("m") }));
    }
    // (a failed pull had already moved x out of the way; there, x is back since: here too)
    {
      const e = await pair(folder), read = e.repo.read;
      e.a.put("x", "one");
      await e.sa.sync();
      await e.sb.sync();
      e.a.del("x");
      e.a.put("x/y", "new");
      e.a.put("x/z", "new");
      await e.sa.sync();
      e.repo.read = async (snap, path, ...rest) => { if (path === "x/z") throw new Error("the connection was lost"); return read.call(e.repo, snap, path, ...rest); };
      const s1 = await e.sb.sync(), partly = e.b.names();
      e.repo.read = read;
      e.a.del("x/y");
      e.a.del("x/z");
      e.a.put("x", "one");
      await e.sa.sync();
      const s = await e.sb.sync();
      ok(s1.state === "error" && partly === "x/y" && s.state === "idle" && s.generation === 3 && e.b.names() === "x" && e.b.text("x") === "one", folder + ": x made way in a pull that failed, and is back there since: back here, its deletion never pushed: " + JSON.stringify({ s1, partly, s, b: e.b.names() }));
    }

    // (the volume's own bytes can't be read: x stays where it is, and nothing is agreed)
    d = await turned(["x"], ["x/y"], (_, { repo }) => { const read = repo.read; repo.read = async () => { repo.read = read; throw new Error("unreadable"); }; });
    ok(d.s.state === "error" && d.b.names() === "x/y" && d.b.trashed("x").length === 1, "…the pull after a failed one applies it: " + said(d));
    d = await pair(folder);
    d.a.put("x", "old");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del("x");
    d.a.put("x/y", "new");
    await d.sa.sync();
    d.repo.read = async () => { throw new Error("unreadable"); };
    const s = await d.sb.sync();
    ok(s.state === "error" && d.b.names() === "x" && !d.b.trashed("x").length, folder + ": x/y's bytes unreadable: x stays, nothing in Trash: " + JSON.stringify(s));

    // (the other device adds a file with the very name our conflict copy would take)
    d = await turned(["x"], ["x", COPY], (b) => b.put("x", "edited"));
    ok(has(d, { x: "new x", [COPY]: "new " + COPY, "x (conflict, dev-b 2)": "edited" }) && d.s.conflicts.join() === "x (conflict, dev-b 2)", "a conflict copy never takes a name the volume is sending: " + said(d));
  }

  // ---- a push split where a name turns from file to folder, or back: the removal a write needs goes with it
  {
    const one = (repo) => { const edit = repo.edit.bind(repo); repo.edit = (base, changes, ...rest) => (changes.filter((c) => c.bytes !== null).length > 1 ? Promise.reject(new CoreError("TooLarge", "one file a push")) : edit(base, changes, ...rest)); };
    const split = async (from, to) => {
      const d = await pair("memory");
      one(d.repo);
      for (const p of from) d.b.put(p, "old " + p);
      const first = await d.sb.sync();
      for (const p of from) d.b.del(p);
      for (const p of to) d.b.put(p, "new " + p);
      const s = await d.sb.sync();
      await d.sa.sync();
      return { ...d, s, pushes: s.generation - first.generation };
    };
    let d = await split(["x"], ["x/a", "x/b", "x/c"]);
    ok(d.s.state === "idle" && d.pushes === 3 && d.a.names() === "x/a,x/b,x/c", "x becomes three files, one a push: " + JSON.stringify(d.s) + " " + d.a.names());
    d = await split(["x/a", "x/b"], ["x", "m"]);
    ok(d.s.state === "idle" && d.pushes === 2 && d.a.names() === "m,x", "a folder becomes x, beside another new file: " + JSON.stringify(d.s) + " " + d.a.names());
    d = await split(["a", "x/a"], ["b", "x"]);
    ok(d.s.state === "idle" && d.a.names() === "b,x" && d.a.text("x") === "new x", "…with a removal no write needs: " + JSON.stringify(d.s) + " " + d.a.names());

    // (files renamed: at every commit the volume still has all their bytes, under one name or the other)
    let missing = 0, looks = 0;
    const seen = async (d) => { const c = memFiles(); await new VolumeSync(c, { vid: d.v, client: client1, repo: await VolumeSync.open(client1, mockCore, d.v, pass), device: "dev-c", store: memStore() }).sync(); const texts = [...c.files.keys()].map((p) => c.text(p)); looks++; for (const t of ["1", "2", "3"]) if (!texts.includes(t)) missing++; };
    let look = null;
    d = await pair("memory", { hooks: { beforeCommit: async () => { await look?.(); } } });
    for (const n of ["1", "2", "3"]) d.b.put("old/" + n, n);
    await d.sb.sync();
    one(d.repo);
    for (const n of ["1", "2", "3"]) { d.b.del("old/" + n); d.b.put("moved/" + n, n); }
    look = () => seen(d);
    const s = await d.sb.sync();
    await seen(d);
    ok(s.state === "idle" && looks > 3 && missing === 0, "files renamed in a split push: none missing from the volume between commits: " + JSON.stringify({ s, looks, missing }));
  }

  // ---- a conflict copy is reported by the sync that ends in sync, however many tries it took, and once
  for (const how of ["split", "moved", "watched", "error"]) {
    let once = null;
    const d = await pair("memory", { hooks: { beforeCommit: async () => { const f = once; once = null; await f?.(); } } });
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "two from a");
    await d.sa.sync();
    d.b.put("x", "edited");
    if (how === "split") {
      d.b.put("m", "beside it");
      const edit = d.repo.edit.bind(d.repo);
      d.repo.edit = (base, changes, ...rest) => (changes.length > 1 ? Promise.reject(new CoreError("TooLarge", "one a push")) : edit(base, changes, ...rest));
    }
    if (how === "moved") once = async () => { d.a.put("k", "k"); await d.sa.sync(); };
    let more = null;
    if (how === "watched") once = async () => { more = d.sb.sync(); };
    if (how === "error") once = async () => { throw new Error("the page lost its connection"); };
    const states = [];
    d.sb.onState((s) => states.push(s));
    let s = await d.sb.sync();
    await more;
    const failed = s.state === "error";
    if (how === "error") s = await d.sb.sync();
    ok(s.state === "idle" && s.conflicts.join() === COPY && d.b.text(COPY) === "edited" && failed === (how === "error") && (how !== "watched" || more), "a conflict copy, then " + how + ": still reported: " + JSON.stringify(s));
    s = await d.sb.sync();
    ok(s.state === "idle" && s.conflicts.length === 0, "…and not again: " + JSON.stringify(s));
  }

  // ---- two devices at random (races)
  {
    const first = Number(process.env.SEED ?? 16136), rounds = Number(process.env.ROUNDS ?? 1000), started = Date.now();
    const count = { edits: 0, copies: 0, splits: 0, faults: 0, replies: 0, pending: 0, gaveUp: 0 }, wrong = [];
    for (let i = 0; i < rounds; i++) {
      const w = await races(first + i, count);
      if (w) wrong.push(w);
    }
    console.log(`races: seeds ${first} to ${first + rounds - 1}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${JSON.stringify(count)}`);
    for (const w of wrong.slice(0, 5)) console.log(`races: SEED=${w.seed} ROUNDS=1 ${JSON.stringify(w.settings)}: ${w.what}`);
    if (wrong.length) console.log("  " + wrong[0].log.join("\n  "));
    ok(wrong.length === 0, `${wrong.length} of ${rounds} random rounds went wrong (seeds ${wrong.slice(0, 20).map((w) => w.seed).join(", ")})`);
    ok(rounds < 100 || Object.entries(count).every(([k, n]) => k === "gaveUp" || n > 0), "every kind of event came up: " + JSON.stringify(count));
  }

  // ---- conflict names
  const none = () => false;
  ok(conflictName("a/notes.txt", "dev-a", none) === "a/notes (conflict, dev-a).txt", "conflict name keeps the extension");
  ok(conflictName("Makefile", "dev-a", none) === "Makefile (conflict, dev-a)", "no extension: the suffix at the end");
  ok(conflictName(".env", "dev-a", none) === ".env (conflict, dev-a)", "a dotfile keeps its leading dot in the name");
  ok(conflictName("x.tar.gz", "d", (p) => p === "x.tar (conflict, d).gz") === "x.tar (conflict, d 2).gz", "a taken name: numbered");
  const long = "dir/" + "a".repeat(251) + ".txt";
  ok(conflictName(long, "d", none) === "dir/" + "a".repeat(237) + " (conflict, d).txt", "255 bytes: only the stem shortened");
  const wide = "😀".repeat(62) + ".txt", first = "😀".repeat(59) + " (conflict, d).txt";
  ok(conflictName(wide, "d", (p) => p === first) === "😀".repeat(58) + " (conflict, d 2).txt",
    "a taken name: room for the number too, counted in UTF-8, whole characters only");
  const tooLong = await refused(Promise.resolve().then(() => conflictName("a." + "x".repeat(253), "d", none)));
  ok(/extension/.test(tooLong?.message), "the extension and conflict suffix alone exceed 255 bytes: refused");
} finally {
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
