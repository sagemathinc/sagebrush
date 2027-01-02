// ci: web-sync.15 order=247
// The browser's sync adapter (web/workspace/cloud-volume.ts) on two devices of one account, against the real
// /api/cloud/v1 route in Miniflare, with the core's stand-in (cloud-core-mock.ts): a volume made and unlocked by its
// passphrase; files written on one device appear on the other; changes on both sides merge; the same file changed on
// both keeps both (the remote's under the name, ours as "name (conflict, <device>).ext"); a remote removal goes to
// Trash; two devices pushing at once both land. And what it never does: a volume that answers 404 is "volume-missing"
// with every local file kept; an unreadable HEAD or a corrupted object never triggers removals.
//
// Then the same two devices at random (races, below): a person's edits, the other device's and a second tab's whole syncs,
// split pushes, failed requests and writes, and tabs closed and opened again, at every wait of a sync, on a volume in
// memory, so that a seed gives the same run every time.
//
//   node web/cloud/sync/test-cloud-volume.mjs
//   SEED=<n> ROUNDS=1 node web/cloud/sync/test-cloud-volume.mjs    (one random round again; the first seed is printed)
import { createHash } from "node:crypto";
import { buildEntry, startCloud } from "./test-harness.mjs";
import { fakeIndexedDB, KeyRange } from "../../workspace/fake-idb.mjs";

const source = buildEntry("test-cloud-volume-entry.ts"), M = await import("data:text/javascript," + encodeURIComponent(source));
const { VolumeSync, CloudClient, CloudError, CoreError, mockCore, conflictName, inOrder, sha256, mountCloud, cloudParam, passphraseProblem, PASSPHRASE_COPY, INDEX, small, RecordStore, IndexStore, INDEX_STORE, EARLIER } = M;
globalThis.IDBKeyRange = KeyRange;

const { myFilesFiles, Given, claimFor } = M;
const { workspaceFiles } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-volume-ws.ts")));

const A = "c1c1c1c1-0005-4c1c-8c1c-c1c1c1c1c105", B = "c1c1c1c1-0006-4c1c-8c1c-c1c1c1c1c106";
let count = 0, failures = 0;
function ok(cond, what, got) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what, got === undefined ? "" : JSON.stringify(got));
  }
}
// (an error of the folder: of one file, which the sync goes on without; or of all, which ends it there)
let whole = false;
/** One text, and the same edited: more than half of its lines are the same. (Another text in its place waits for every file
 *  that is left out of a sync, for it may be that one, renamed.) */
function longText(t) { return `one line\nand another\nand a third\n${t}`; }
const oops = (why) => (whole ? new DOMException(why, "AbortError") : new Error(why)), stopped = (s) => s.state === "error" || (!whole && s.state === "idle" && Object.keys(s.trouble ?? {}).length > 0);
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
 *  made as that operation starts: after everything the sync read, before the change it decided on. `known`: each file by an
 *  identity, its own wherever it goes. */
function memFiles(known = false) {
  const files = new Map(), trash = [], ids = new Map();
  let made = 0;
  const idOf = (p) => { if (!ids.has(p)) ids.set(p, `m${++made}`); return ids.get(p); };
  files.delete = (p) => { ids.delete(p); return Map.prototype.delete.call(files, p); };
  files.clear = () => { ids.clear(); Map.prototype.clear.call(files); };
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
    /** folders here with nothing in them, and one whose path would be too long in Trash: neither goes whole */
    empty: new Set(), long: new Set(),
    async list(_skipped, _others, _apart, idents) {
      const out = new Map();
      for (const [p, b] of files) { const id = idOf(p); out.set(p, await sha256(b)); if (known) idents?.set(p, id); }
      // (a test's edit landing just after the listing, as a person typing during a sync would)
      if (f.afterList) {
        const g = f.afterList;
        f.afterList = null;
        g();
      }
      return out;
    },
    ...(known ? { ident: () => `made ${++made}`, which: async (p, idents) => (files.has(p) && (!idents || idents.includes(idOf(p))) ? idOf(p) : null) } : {}),
    async sha(p) {
      return files.has(p) ? sha256(files.get(p)) : null;
    },
    async read(p) {
      if (!files.has(p)) throw new Error("no " + p);
      return files.get(p);
    },
    async write(p, b, expect, ident) {
      edit("write", p);
      if (!(await still(p, expect))) return false;
      if (blocked(p)) {
        if (expect === undefined) throw new Error(p + " is in the way of a file or folder");
        return false;
      }
      if (ident !== undefined && !files.has(p)) ids.set(p, ident);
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
    // (a folder whole: nothing of it, unless what is in it is exactly that as it goes)
    async removeFolder(d, all) {
      const inIt = () => [...files.keys()].filter((p) => p.startsWith(d + "/"));
      for (const p of all.keys()) edit("remove", p);
      for (const [p, sha] of all) if (!(await still(p, sha))) return false;
      const go = inIt();
      if (go.length !== all.size || !go.every((p) => all.has(p)) || f.long.has(d) || [...f.empty].some((e) => e.startsWith(d + "/"))) return false;
      f.whole.push(d);
      for (const p of go) { trash.push([p, files.get(p)]); files.delete(p); }
      return true;
    },
    async rename(a, b, expect) {
      edit("rename", a);
      if (!(await still(a, expect))) return "changed";
      if (files.has(b) || blocked(b)) return "taken";
      ids.set(b, idOf(a));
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
    /** the folders that went to Trash as one */
    whole: [],
    trashed(p) {
      return trash.filter(([q]) => q === p).map(([, b]) => dec.decode(b));
    },
  };
  return f;
}
/** Whether q can't be beside p: one is a folder of the other, or (`like`) only looks the same as it or as a folder of it. */
const inWay = (q, p, like) => {
  const a = q.split("/"), b = p.split("/"), i = a.findIndex((x, n) => x !== b[n]);
  return q === p ? null : i < 0 || i >= b.length ? q : like && a[i].normalize("NFC") === b[i].normalize("NFC") ? q : null;
};
// (the workspace adapter's view of a folder, including files whose bytes aren't here yet. Its changes refuse as the
// workspace's do: create a name that's taken, or looks the same as one that is, the others an entry that isn't the one, or
// the revision, they were given. A name ending in .ipynb is a notebook's, made from its document)
function memWorkspace() {
  const entries = new Map(), trash = [], removed = new Map();
  let fids = 0, times = 0;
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
  // (names that look the same can't be side by side)
  const lookalike = (p) => {
    for (const q of entries.keys()) if (inWay(q.slice(1), p.slice(1), true) !== null && !p.startsWith(q + "/") && !q.startsWith(p + "/")) refuse("exists", q + " looks the same as " + p);
  };
  const same = (p, x, rev) => {
    const e = entries.get(p) ?? refuse("missing", p + " isn't here");
    if (x && (e.kind !== x.kind || e.fid !== x.fid || e.created !== x.created)) refuse("conflict", p + " is another now");
    if (rev !== undefined && (e.kind === "folder" || (e.rev ?? 0) !== rev)) refuse("conflict", p + " was changed");
    return e;
  };
  const set = (path, bytes, sha, ident) => {
    const old = entries.get(path), notebook = path.endsWith(".ipynb");
    entries.set(path, { path, kind: notebook ? "notebook" : "file", fid: old?.fid ?? ident ?? "file-" + ++fids, created: 1, rev: (old?.rev ?? 0) + 1, updated: ++times, bytes, sha256: sha });
  };
  const ws = {
    entries, trash, removed, before: {}, identity: { workspace: "one", generation: 1 },
    // (no file here is one that is only listed)
    cloudFiles: async () => ({ emptied: async () => [] }),
    // (a folder made (again) at path: a new id each time, as the workspace gives)
    folder(path) { const e = { path, kind: "folder", fid: "folder-" + ++fids }; entries.set(path, e); return e; },
    // (a folder moved, its id kept, with everything under it)
    move(from, to) {
      for (const [p, e] of [...entries]) if (p === from || p.startsWith(from + "/")) { entries.delete(p); entries.set(to + p.slice(from.length), { ...e, path: to + p.slice(from.length), ...(p === from ? { updated: ++times } : {}) }); }
    },
    // (the file last removed at path, put back from Trash: the same one, moved)
    //  (a folder: with what was in it, whose entries say nothing of that)
    restore(path, to = path) {
      for (const [p, e] of removed) if ((p === path || (p.startsWith(path + "/") && e.with === path)) && removed.delete(p)) entries.set(to + p.slice(path.length), { ...e, path: to + p.slice(path.length), with: undefined, ...(p === path ? { updated: ++times } : {}) });
    },
    async stat(path) { return entries.get(path); },
    async list(root) { return [...entries.values()].filter((e) => e.path.startsWith(root + "/")); },
    limits: { maxEntries: 100_000, maxFolderEntries: 10_000 },
    async entryCount() { return entries.size; },
    mkdir: async (path) => { lookalike(path); parents(path); return entries.get(path) ?? ws.folder(path); },
    async putFile(path, bytes) {
      const sha = await sha256(bytes);
      edit("write", path);
      parents(path);
      if (entries.get(path)?.kind === "folder") refuse("exists", path + " is a folder, not a file");
      set(path, bytes, sha);
    },
    async create(path, { content, ident }) {
      if (path.endsWith(".ipynb")) {
        if (!Array.isArray(content?.cells)) refuse("invalid", path + " isn't a notebook");
        content = enc.encode(JSON.stringify(content));
      }
      const sha = await sha256(content);
      edit("write", path);
      if (entries.has(path)) refuse("exists", path + " is there already");
      lookalike(path);
      parents(path);
      set(path, content, sha, ident);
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
      for (const p of [path, ...under(path)]) { trash.push([p, entries.get(p).bytes]); removed.set(p, { ...entries.get(p), with: path }); entries.delete(p); }
    },
    async rename(from, to, { expect, still } = {}) {
      edit("rename", from);
      same(from, expect, expect?.rev);
      if (still && !(await still())) return undefined;
      if (entries.has(to)) refuse("exists", to + " is there already");
      lookalike(to);
      parents(to);
      ws.move(from, to);
      return entries.get(to);
    },
    async contents(e) { if (e.remote) throw new Error("not downloaded"); return e.bytes; },
    watch() { return () => {}; },
  };
  return ws;
}
/** My files over `ws`, in its folder /drive. A notebook there is a document with its own count of how often it was saved, which
 *  its entry says nothing of. */
function mineIn(ws, o) {
  const abs = (p) => "/drive" + (p === "/" ? "" : p), out = (e) => e && { ...e, path: e.path.slice(6), ...(e.kind === "notebook" ? { rev: undefined } : {}) }, raw = (e) => ws.entries.get(abs(e.path));
  const contents = async (e) => (e.kind === "notebook" ? { ...JSON.parse(dec.decode(raw(e).bytes)), rev: raw(e).rev } : e.bytes);
  return myFilesFiles({ ...ws, contents, stat: async (p) => out(await ws.stat(abs(p))), list: async (p) => (await ws.list(abs(p))).map(out), create: async (p, ...a) => { await ws.create(abs(p), ...a); return out(ws.entries.get(abs(p))); }, mkdir: (p) => ws.mkdir(abs(p)), rename: (a, b, x) => ws.rename(abs(a), abs(b), x),
    write: async (p, b, x) => { await ws.write(abs(p), p.endsWith(".ipynb") ? enc.encode(JSON.stringify(b)) : b, x); const e = ws.entries.get(abs(p)); return { entry: out(e), rev: e.rev }; },
    read: async (p) => { const e = out(ws.entries.get(abs(p))); return { entry: e, content: await contents(e), rev: raw(e).rev }; },
    remove: async (p, ...a) => { await ws.remove(abs(p), ...a); return { path: p }; }, emptyTrash: async (l) => { for (const p of l) ws.removed.delete(abs(p)); } }, o);
}
/** A notebook with this in it, and what is in a file: of a notebook, that. */
const bookOf = (text) => JSON.stringify({ name: "n", mode: "python", cells: [{ id: "one", type: "markdown", code: text }] });
const ipynbOf = (text) => JSON.stringify({ cells: [{ cell_type: "markdown", id: "one", metadata: {}, source: text }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
const saysIn = (p, b) => { if (!p.endsWith(".ipynb")) return dec.decode(b); const [c] = JSON.parse(dec.decode(b)).cells; return [c.code ?? c.source].flat().join(""); };
/** A device's folder for the race rows, by name: in memory, or through the workspace adapter; `put` and `del` are a
 *  person's, done at once. */
const FOLDERS = {
  memory: (known = false) => { const f = memFiles(known); return { ...f, sync: f, before: f.before, set onList(g) { f.afterList = g; } }; },
  workspace: () => {
    const ws = memWorkspace(), root = ws.folder("/drive"), files = workspaceFiles(ws, root), at = (p) => "/drive/" + p;
    const list = files.list;
    let onList = null;
    files.list = async (...sets) => { const out = await list(...sets); const g = onList; onList = null; g?.(); return out; };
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
      // (a notebook or a board: an entry that isn't synced)
      notebook(p, text = "") { this.put(p, text); ws.entries.get(at(p)).kind = "notebook"; },
      kind(p) { return ws.entries.get(at(p))?.kind; },
      text(p) { const e = ws.entries.get(at(p)); return e?.kind === "file" && e.bytes ? dec.decode(e.bytes) : undefined; },
      paths() { return [...ws.entries.values()].filter((e) => e.kind === "file").map((e) => e.path.slice(7)).sort(); },
      names() { return this.paths().join(","); },
      trashed(p) { return ws.trash.filter(([q, b]) => q === at(p) && b).map(([, b]) => dec.decode(b)); },
    };
  },
};
/** A folder that is an account's copy of its My files (my-files-ws.ts, as the sync sees it): files that aren't the
 *  volume's (`held`), changes another account made to its files (`theirs`, each its own, forgotten once a sync that began
 *  after it is done, and left no file out; `under`: what the account had there; `turns`: the times another account was in, forgotten likewise, and
 *  `trashed`: the turn each file in Trash, by its identity, was put there in), contents it can't read (they begin with `later`) and a name it refuses. A file a sync makes is the volume's only
 *  a moment after it's there (write's `between`). Each file has an identity (`id`), kept when it is edited or renamed; one
 *  that isn't the account's and has the bytes of one that is, is in `twins`, by it. */
FOLDERS.mine = (later) => {
  const f = memFiles(), held = new Set(), theirs = new Map(), under = new Map(), ids = new Map(), twins = new Set(), let_go = new Set(), turns = new Set(), trashed = new Map();
  let made = 0, yes = 0;
  const id = (p) => ids.get(p), fresh = () => "file-" + ++made;
  const sync = { ...f,
    // (how many files it may hold: the person's own aren't stopped here)
    most: Infinity,
    fits() { if (f.files.size + yes >= sync.most) return false; yes++; return true; },
    async list(skipped, others, apart, idents) {
      yes = 0;
      const was = new Map(ids), all = await f.list(), out = new Map();
      for (const [p, sha] of all) if (held.has(p)) apart?.add(p); else { out.set(p, sha); if (was.has(p) && was.get(p) === id(p)) idents?.set(p, id(p)); }
      return out;
    },
    refuses: (p) => p === "refused",
    owned: async (p) => !f.files.has(p) || !held.has(p),
    ident: fresh,
    // (as the real one: known by its identity, but one let go before stays so)
    async adopt(p, idents) { if (!f.files.has(p) || !idents.includes(id(p))) return null; if (!let_go.has(id(p))) held.delete(p); return id(p); },
    async which(p, idents) { return f.files.has(p) && (!idents || idents.includes(id(p))) ? id(p) : null; },
    // (one that's gone: as Trash says of that very file; not there, as with one renamed, it isn't known when it went, and so
    //  whose doing it was, once another account was in)
    async foreign(p, idents = []) {
      if (f.files.has(p)) return theirs.has(p);
      const is = idents.find((x) => trashed.has(x)), other = turns.size > 0 && (is === undefined || turns.has(trashed.get(is)));
      if (other) sync.onBack?.(p);
      return other;
    },
    async disown(p, sha) { const is = f.files.get(p), same = !!is && (await sha256(is)) === sha && f.files.get(p) === is; if (same) { held.add(p); let_go.add(id(p)); } return same; },
    // (as the workspace's: asked in the read itself)
    async read(p) { if (held.has(p)) throw new Error(p + " isn't the account's"); return f.read(p); },
    async write(p, b, expect, ident = fresh(), between) {
      if (dec.decode(b).startsWith(later)) return "unread";
      if (f.files.has(p) && held.has(p)) return false;
      const there = f.files.has(p);
      if (!there && f.files.size >= sync.most) return "full";
      if (!(await f.write(p, b, expect))) return false;
      theirs.delete(p);
      under.delete(p);
      if (there) return true;
      held.add(p);
      ids.set(p, ident);
      await between?.();
      if (id(p) === ident) held.delete(p);
      return true;
    },
    async remove(p, expect) {
      if (held.has(p)) return false;
      const is = id(p), done = await f.remove(p, expect);
      if (done) { theirs.delete(p); ids.delete(p); trashed.set(is, null); }
      return done;
    },
    async removeFolder(d, all) {
      if ([...held].some((p) => p.startsWith(d + "/"))) return false;
      const done = await f.removeFolder(d, all);
      if (done) for (const p of all.keys()) { theirs.delete(p); ids.delete(p); }
      return done;
    },
    async rename(a, b, expect) {
      if (expect === undefined && f.files.has(a) && !held.has(a)) return "changed";
      const out = f.files.has(a) ? await f.rename(a, b, expect) : "changed";
      if (out === "done") { if (held.delete(a)) held.add(b); theirs.delete(a); theirs.delete(b); ids.set(b, id(a)); ids.delete(a); }
      return out;
    } };
  return { ...f, sync, held, theirs, under, twins, turns, id, before: f.before, set onList(g) { f.afterList = g; },
    // (another file there; `edit`: the one that is, changed, and whose it is stays as it was)
    put(p, text, as = fresh()) { f.put(p, text); ids.set(p, as); held.delete(p); theirs.delete(p); },
    edit(p, text) { f.put(p, text); theirs.delete(p); },
    // (one that isn't the account's)
    keep(p, text, as) { this.put(p, text, as); held.add(p); },
    // (`turn`: the other account's, if it was that one's doing)
    del(p, turn = null) { trashed.set(id(p), turn); this.leave(p); },
    // (renamed: not in Trash)
    leave(p) { f.del(p); ids.delete(p); held.delete(p); theirs.delete(p); } };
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
    async renew() { return { lease_ms: 60000 }; },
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

/** One random round: two devices, each over one kind of folder, with a tab or two on it, and what is wrong at its end (null
 *  if nothing). At any wait of a tab's sync: a person's edit there, a whole sync of the other device or of the other tab, a
 *  request or a change to the folder failing before or after it was made, a commit landing after its client gave it up, a
 *  store with no room, or the tab closed for good and opened again on the
 *  same store. Every text a person writes is different, and `dropped` once a person, on any device, replaces or deletes a
 *  file holding it. At the end, at rest: each device holds what the volume does, but for the names it says are taken; every
 *  text not dropped is in one of them; every conflict copy made and still there was reported, by its tab or, that one closed, by a later one;
 *  and no text a person dropped is back, unless a conflict copy kept it, or someone renamed it, or the person dropped it while nobody could say
 *  whether an interrupted change to that folder had been made (`unsure`: a file missing then is brought back).
 *
 *  `mine`: both devices are My files copies (FOLDERS.mine). Then also, at any wait: a file made that isn't the account's, a
 *  file of it written or removed by another account, contents one of the devices can't read, a name both refuse. A file
 *  that isn't the account's may have the very bytes of one that is, and be edited, renamed or deleted after; and the
 *  account's own are edited in place, in the middle of being made too. And no text that isn't the account's is ever in a
 *  push, or lost; what another account wrote over or removed is back; and what is done to a file that isn't the account's
 *  is never done to the one with the same bytes that is. */
async function races(seed, count, mine = false) {
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = ["x", "x/y", "x/y/deep", "x/z", "k", "d/b", ...(mine ? (chance(0.3) ? ["refused"] : []) : chance(0.3) ? ["n.ipynb", "d/n.ipynb", "x/n.ipynb"] : []), ...(chance(0.3) ? ["\u00e9", "e\u0301", "\u00e9/q", "e\u0301/q"] : [])];
  const edits = pick([0.01, 0.04, 0.15]), others = pick([0, 0.02, 0.08]), faults = pick([0, 0, 0.02]), closes = pick([0, 0.01, 0.03]), most = pick([0, 1, 2]), lates = pick([0, 0, 0.15]), fulls = pick([0, 0, 0.03]);
  const written = new Map(), dropped = new Set(), kept = new Set(), unsure = new Set(), notebooks = new Set(), renamed = new Set(), backs = new Set(), log = [];
  // (`left`: events still to come during syncs. Without an end to them, a push of one file at a time never catches up)
  // (`flying`: commits whose client was told they failed, and which land later)
  const flying = [];
  const leaked = [];
  let quiet = true, texts = 0, clock = 1e12, left = 40, depth = 0;
  // (half of the rounds: the index files made fewer as often as can be)
  INDEX.many = seed % 2 ? 2 : 8;
  const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass);
  const devices = [];
  const secret = (text) => /^(held|theirs) /.test(text); // (what isn't the account's)

  const names = (d) => d.f.paths();
  /** p isn't the account's, though its bytes are those of a file that is */
  const twin = (d, p) => !!d.f.twins?.has(d.f.id(p));
  /** no tab has p to report any more; `closed`: the copies of tabs closed since */
  const unsaid = (d, p) => { for (const t of [...d.tabs, d.closed]) t.made.delete(p); };
  const drop = (d, p, edited) => {
    const text = d.f.text(p);
    // (one with another's bytes: that one is as it was)
    if (!twin(d, p)) {
      dropped.add(text);
      backs.delete(shaNow(text));
      if (d.unsure) unsure.add(text); else d.recent.set(text, p);
    }
    over(d, p);
    unsaid(d, p);
    if (edited === undefined) d.f.del(p); else d.f.edit(p, edited);
  };
  /** the person writes or deletes p, where another account had been at the account's own file since it was in sync: which of
   *  the two they meant nobody can say, so that one may come back, and needn't */
  const over = (d, p) => {
    for (const [q, text] of d.f.under ?? []) if (q === p || inWay(q, p, false) !== null) { dropped.add(text); unsure.add(text); d.f.under.delete(q); }
  };
  /** an interrupted change to `d`'s folder: what was dropped there since it was last in sync, and is until it is again */
  const interrupted = (d) => {
    d.unsure = true;
    for (const t of d.recent.keys()) unsure.add(t);
  };
  const shaNow = (text) => createHash("sha256").update(text).digest("hex"), agreed = (d, p) => JSON.parse(d.base || "null")?.files?.[p];
  /** a file that isn't the account's comes to p: what the person had replaced or deleted there since it was in sync, and what
   *  Cloud has there or is being sent, may come back, for whose doing that was can't be told any more */
  const untold = (d, p) => {
    for (const [t, q] of d.recent) if (q === p) unsure.add(t);
    for (const t of dropped) if (shaNow(t) === agreed(d, p) || d.journal.includes(shaNow(t))) unsure.add(t);
  };
  /** what isn't the account's own edit of its file (`mine`) */
  const stranger = (d) => {
    const here = names(d), p = chance(0.7) && here.length ? pick(here) : pick(PATHS), was = d.f.text(p);
    if (names(d).some((q) => q !== p && inWay(q, p, false) !== null)) return;
    // (one a sync is just making is the account's, before it's said to be)
    const own = was !== undefined && !twin(d, p) && (!d.f.held.has(p) || !secret(was));
    untold(d, p);
    const turn = {};
    d.f.turns.add(turn);
    // (its own file changed, the bytes another's or not: still not the account's)
    if (was !== undefined && !own && chance(0.4)) {
      const text = `held ${++texts} by ${d.name}`;
      count.reheld++;
      log.push(`${p} on ${d.name}, not the account's, is edited: ${text} (was ${was})`);
      written.set(text, p);
      drop(d, p, text);
      d.f.twins.delete(d.f.id(p));
      return;
    }
    // (another account's change to the account's own file, or its file in place of it: Cloud's is back, if Cloud has it)
    if (own) {
      // (nor one that came back to its name while a sync ran, which may have sent it as gone: a new file, taken away before
      //  any sync saw it. The browser's Trash has it)
      if (agreed(d, p) !== shaNow(was) || d.tabs.some((x) => x.running && x.began < d.came.get(p))) { dropped.add(was); unsure.add(was); } else d.f.under.set(p, was);
      unsaid(d, p);
    }
    if (own && chance(0.7)) {
      if (chance(0.4)) { count.taken_out++; log.push(`another account removes ${p} on ${d.name} (${was})`); d.f.del(p, turn); return; }
      const text = `theirs ${++texts} by ${d.name}`;
      count.theirs++;
      log.push(`another account writes ${p} on ${d.name}: ${text} (was ${was})`);
      written.set(text, p);
      d.f.put(p, text);
      d.f.theirs.set(p, turn);
      return;
    }
    // (…with the bytes the account's own file has there, on this device or the other)
    const same = own && chance(0.5) ? was : devices.find((x) => x !== d)?.f.text(p);
    if (was !== undefined && !own) drop(d, p);
    if (same !== undefined && !secret(same) && !same.startsWith("later ") && chance(0.5)) {
      count.twins++;
      log.push(`${d.name} has ${p}, not the account's, with the bytes of one that is: ${same}`);
      d.f.keep(p, same);
      d.f.twins.add(d.f.id(p));
      return;
    }
    const text = `held ${++texts} by ${d.name}`;
    count.held++;
    log.push(`${d.name} has ${p}, not the account's: ${text}`);
    written.set(text, p);
    d.f.keep(p, text);
  };
  /** a person's edit on `d`, all at once: a file written (what stands in its way gone first) or deleted */
  const person = (d) => {
    const here = names(d), at = "/drive/";
    count.edits++;
    if (here.length && chance(0.3)) {
      const p = pick(here);
      log.push(`${d.name} deletes ${p} (${d.f.text(p)})`);
      return drop(d, p);
    }
    const p = here.length && chance(0.4) ? pick(here) : pick(PATHS);
    over(d, p);
    // (a file renamed: its text goes on, under a name others may have, or may have had)
    const from = here.length && chance(0.2) && !p.endsWith(".ipynb") ? pick(here) : p, going = d.f.text(from);
    const id = d.f.id?.(from), strange = twin(d, from) || (going !== undefined && secret(going));
    // (written in place, now and then: the same file still. Not where another account has been, whose then it would be)
    const here1 = mine && from === p && here.includes(p) && !strange && !d.f.theirs.has(p) && chance(0.5);
    if (from !== p) { unsaid(d, from); over(d, from); (d.f.leave ?? d.f.del)(from); here.splice(here.indexOf(from), 1); }
    if (!here1) for (const q of here) if (q === p || inWay(q, p, !!d.f.ws) !== null) drop(d, q);
    if (d.f.ws) for (const [q, e] of [...d.f.ws.entries]) if (q.startsWith(at) && (q === at + p || (inWay(q.slice(7), p, true) !== null && !(e.kind === "folder" && (at + p).startsWith(q + "/"))))) d.f.ws.entries.delete(q);
    if (d.f.ws && p.endsWith(".ipynb")) {
      count.notebooks++;
      log.push(`${d.name} makes the notebook ${p}`);
      notebooks.add(p);
      return d.f.notebook(p);
    }
    if (from !== p) {
      count.renames++;
      log.push(`${d.name} renames ${from} to ${p} (${going})`);
      renamed.add(going);
      if (!here.includes(p)) d.came.set(p, ++clock);
      d.f.put(p, going, id);
      // (it stays whose it was. In place of the account's own, that one's back: whoever put it there, as far as can be told)
      if (strange) { d.f.held.add(p); untold(d, p); }
      return;
    }
    const n = `${mine && chance(0.15) ? (count.later++, `later ${d.name === "a" ? "b" : "a"}: `) : ""}text ${++texts} by ${d.name}`, text = p.endsWith(".ipynb") && chance(0.7) ? `{"cells":["${n}"]}` : n;
    log.push(`${d.name} ${here1 ? "edits" : "writes"} ${p}: ${text}`);
    written.set(text, p);
    if (here1) { count.inPlace++; drop(d, p, text); } else d.f.put(p, text);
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
  /** what may happen at one wait of tab `t`'s sync */
  const wait = async (t, kind) => {
    const d = t.d;
    if (quiet || left <= 0) return;
    if (flying.length && chance(0.2)) await flying.shift()();
    if (chance(edits)) { left--; person(d); }
    if (mine && chance(edits / 2)) { left--; stranger(d); }
    if (chance(edits / 8)) download(d);
    if (chance(others) && depth < 2) {
      const o = pick(devices.flatMap((x) => x.tabs).filter((x) => !x.running));
      if (o) {
        depth++;
        left--;
        if (o.d === d) count.tabs++;
        else person(o.d);
        await go(o);
        depth--;
      }
    }
    if (chance(closes)) {
      left--;
      count.closes++;
      log.push(`${d.name}'s tab ${t.n} is closed`);
      interrupted(d);
      // (what it had to report, the next one does; but for a store that may have refused to keep it)
      if (!fulls) for (const c of t.made) if (!d.said.has(c)) d.closed.made.add(c);
      d.tabs[d.tabs.indexOf(t)] = await tab(d);
      t.close();
      await new Promise(() => {});
    }
    if (kind !== "read" && chance(faults)) {
      left--;
      if (kind === "request") { count.faults++; throw new CloudError(503, "unavailable", "injected"); }
      count.disk++;
      interrupted(d);
      throw new Error("the disk failed");
    }
  };
  /** each of `methods` of `at`, with a wait of `t` before it and one after */
  const waits = (t, at, methods, kind) => {
    for (const m of methods) {
      const f = at[m];
      at[m] = async (...args) => {
        // (what an operation does while it holds the workspace's lock isn't a wait anyone can use)
        if (t.held) return f(...args);
        await wait(t, kind);
        t.held = true;
        let out;
        try { out = await f(...args); } finally { t.held = false; }
        try { await wait(t, kind); } catch (e) { if (m === "commit") count.replies++; throw e; }
        return out;
      };
    }
    return at;
  };
  /** a tab opened on `d`: its own sync and its own requests, on the device's folder and store */
  const tab = async (d) => {
    const t = { d, n: ++d.opened, made: new Set(), running: false, held: false };
    let gone = false;
    t.closed = new Promise((r) => (t.close = r));
    const commit = async (...args) => {
      if (quiet || !chance(lates)) return base.commit(...args);
      flying.push(() => base.commit(...args).then(() => { count.late++; log.push(`${d.name}'s late commit landed`); }, () => {}));
      throw new CloudError(503, "unavailable", "timed out");
    };
    const client = waits(t, { ...base, commit }, ["head", "push", "putObject", "commit", "read"], "request");
    const reads = ["stat", "list", "contents", "sha", "read", "version"], changes = ["mkdir", "putFile", "create", "write", "remove", "rename"];
    const own = { ...(d.f.ws ?? d.f.sync) }, has = (l) => l.filter((m) => own[m]);
    if (mine) { const { write } = own; own.write = (p, b, sha, ident) => write(p, b, sha, ident, async () => { count.between++; await wait(t, "change"); }); }
    waits(t, own, has(reads), "read");
    waits(t, own, has(changes), "change");
    const files = d.f.ws ? workspaceFiles(own, d.f.ws.entries.get("/drive")) : own, rename = files.rename;
    files.rename = async (from, to, sha) => {
      kept.add(sha);
      // (another tab may see it, and report it, before this one goes on)
      const told = d.said.delete(to), r = await rename(from, to, sha);
      if (told && r !== "done") d.said.add(to);
      // (a copy still to be reported, moved aside for not being the account's: to be reported by its new name.
      //  Not one another tab has said already)
      if (sha === undefined) { if (r === "done") { if (!d.said.has(from) && [...d.tabs, d.closed].some((x) => x.made.has(from))) { unsaid(d, from); if (!d.said.has(to)) t.made.add(to); } count.apart++; log.push(`${d.name} moves ${from} to ${to}, not the account's`); } return r; }
      // (a copy moved aside again has the new name from here on, whichever tab made it)
      if (r === "done") unsaid(d, from);
      if (r === "done") { if (d.f.text(to) !== undefined && !d.said.has(to)) t.made.add(to); count.copies++; log.push(`${d.name} keeps ${from} as ${to}`); }
      return r;
    };
    // (…and one the sync removed again, for another device had, is none to report)
    const { remove } = files;
    files.remove = async (p, sha) => { const r = await remove(p, sha); if (r) unsaid(d, p); return r; };
    const repo = await VolumeSync.open(base, mockCore, vid, pass), edit = repo.edit.bind(repo);
    repo.edit = (from, changes, ...rest) => {
      for (const c of changes) if (c.bytes && secret(dec.decode(c.bytes))) leaked.push(`${d.name} sends ${c.path}: ${dec.decode(c.bytes)}`);
      if (most && changes.filter((c) => c.bytes !== null).length > most) { count.splits++; return Promise.reject(new CoreError("TooLarge", "split")); }
      return edit(from, changes, ...rest);
    };
    // (My files unlocks its volume once it is there: setRepo)
    // (one with an error of its own is tried again by the next sync, or, in every other four rounds, only once all is at rest)
    t.sync = new VolumeSync(files, { vid, client, ...(mine ? {} : { repo }), pause: () => (seed & 4 ? 1e9 : 0), device: "dev-" + d.name, store: d.store, ...(d.rows ? { record: (key) => new RecordStore(key, null, d.idb.page({ gone: () => gone })) } : {}), now: () => ++clock });
    void t.closed.then(() => { gone = true; });
    if (mine) t.sync.setRepo(repo);
    // (another account's turn is forgotten once a sync that began after it is done, and none that began before it runs on:
    // one tab of My files syncs at a time)
    if (mine) { let before = []; t.sync.onState((s) => { if (s.state === "pulling") before = [...d.f.turns]; else if (s.state === "idle" && !s.trouble && d.tabs.every((x) => x === t || !x.running)) for (const turn of before) { d.f.turns.delete(turn); for (const [p, of] of d.f.theirs) if (of === turn) d.f.theirs.delete(p); } }); }
    return t;
  };
  const go = async (t) => {
    const d = t.d;
    if (d.tabs.some((x) => x.running)) interrupted(d);
    t.running = true;
    t.began = ++clock;
    const s = await Promise.race([t.sync.sync(), t.closed]);
    t.running = false;
    if (!s) return null;
    log.push(`${d.name}'s tab ${t.n} synced: ${s.state} ${s.message ?? s.generation} ${s.conflicts?.join() ?? ""}${s.name_taken ? " taken: " + s.name_taken : ""}: ${d.f.names()}`);
    for (const c of s.conflicts ?? []) { d.said.add(c); for (const x of [t, d.closed]) x.made.delete(c); }
    // (in sync, and nothing left in the journal that may or may not have been done)
    if (s.state === "idle" && !d.tabs.some((x) => x.running) && !/\n\[/.test(d.journal)) { d.unsure = false; d.recent = new Map(); }
    if (s.state === "error" && /kept changing/.test(s.message)) count.gaveUp++;
    return s;
  };
  for (const name of ["a", "b"]) {
    const d = { name, f: mine ? FOLDERS.mine(`later ${name}`) : chance(0.5) ? FOLDERS.memory(true) : FOLDERS.workspace(), base: "", store: memStore(), journal: "", tabs: [], closed: { made: new Set() }, said: new Set(), opened: 0, recent: new Map(), came: new Map(), unsure: false }, set = d.store.set;
    if (mine && chance(0.3)) d.f.sync.most = 1 + Math.floor(random() * 5);
    // (its record a row a file)
    if (mine && seed % 3) {
      d.rows = true;
      d.idb = fakeIndexedDB({ full: () => {
        if (quiet || !chance(fulls)) return false;
        count.full++;
        interrupted(d);
        for (const p of names(d)) unsure.add(d.f.text(p));
        return true;
      } });
      const at = (s) => [...(d.idb.dbs.get("sagebrush-my-files-record")?.get(s)?.values() ?? [])];
      Object.defineProperty(d, "base", { get: () => { const m = at("meta")[0]?.value.base; return m ? JSON.stringify({ ...m, files: Object.fromEntries(at("files").filter((e) => !e.key[0].endsWith(":idents")).map((e) => [e.key[1], e.value])) }) : ""; } });
      Object.defineProperty(d, "journal", { get: () => at("texts").filter((e) => e.key[0].endsWith(":pull")).sort((x, y) => x.key[1] - y.key[1]).map((e) => e.value).join("") });
    }
    d.store.set = (k, v) => {
      if (!quiet && chance(fulls)) {
        count.full++;
        interrupted(d);
        // (no note of a push about to be sent: should its reply be lost too, what it sent looks new here for good, whoever
        //  deletes it since)
        if (k.endsWith(":pull") && /\n\{[^\n]*\n$/.test(v)) for (const p of names(d)) if (v.includes(shaNow(d.f.text(p)))) unsure.add(d.f.text(p));
        throw new Error("storage is full");
      }
      if (k.endsWith(":pull")) d.journal = v;
      else if (!/:(copies|taking)$/.test(k)) d.base = v;
      set(k, v);
    };
    for (let n = chance(0.3) ? 2 : 1; n > 0; n--) d.tabs.push(await tab(d));
    // (what Cloud has of one that went while another account was in is back)
    if (mine) d.f.sync.onBack = (p) => { const was = agreed(d, p); if (was) backs.add(was); };
    devices.push(d);
  }

  quiet = false;
  for (let i = 0; i < 8; i++) {
    const d = pick(devices);
    for (let n = Math.floor(random() * 4); n > 0; n--) person(d);
    if (mine && chance(0.4)) stranger(d);
    await go(pick(d.tabs));
  }
  quiet = true;
  for (const d of devices) for (const t of d.tabs) for (const x of t.sync.trouble.values()) x.at = 0;
  while (flying.length) await flying.shift()();
  for (const d of devices) download(d, true);
  // (some have room again in the end, some don't)
  for (const d of devices) if (mine && chance(0.5)) d.f.sync.most = Infinity;
  const fail = (what) => ({ what, seed, log, settings: { edits, others, faults, closes, most, folders: devices.map((d) => (d.f.ws ? "workspace" : "memory")) } });
  let last = -1, taken, unread;
  for (let i = 0; ; i++) {
    const s = [];
    for (const t of devices.flatMap((d) => d.tabs)) s.push([t.d, await go(t)]);
    if (s.some(([, x]) => x.state !== "idle")) return fail("at rest, a sync isn't in sync: " + JSON.stringify(s.map(([, x]) => x)));
    taken = new Map(s.map(([d, x]) => [d, new Set(x.name_taken)]));
    unread = new Map(s.map(([d, x]) => [d, new Set(x.unread)]));
    if (s.every(([, x]) => x.generation === last)) break;
    if (i > 10) return fail("the devices never come to rest");
    last = s.at(-1)[1].generation;
  }
  const third = memFiles();
  await new VolumeSync(third, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device: "dev-c", store: memStore() }).sync();
  const live = new Set(third.paths().map((p) => third.text(p)));
  for (const d of devices) {
    const names_taken = taken.get(d), moved = new Set(), absent = unread.get(d), but = (f) => f.paths().filter((p) => !names_taken.has(p) && !absent.has(p) && !d.f.held?.has(p)).map((p) => p + " = " + f.text(p)).join(", ");
    // (of one held back, that was moved: its old path is still there)
    for (const p of third.paths()) if (d.f.text(p) === undefined && [...names_taken].some((q) => d.f.text(q) === third.text(p))) names_taken.add(p), moved.add(p);
    if (but(d.f) !== but(third)) return fail(`${d.name} and the volume differ:\n  ${d.name}: ${but(d.f)}\n  the volume: ${but(third)}\n  taken: ${[...names_taken]}`);
    if (mine) count.noRoom += [...absent].filter((p) => d.f.files.size >= d.f.sync?.most).length;
    for (const p of absent) if (p !== "refused" && !(d.f.files.size >= d.f.sync?.most) && !third.text(p)?.startsWith(`later ${d.name}`)) return fail(`${d.name} says it can't read ${p}, which it can: ${third.text(p)}`);
    if (mine) {
      const p = await d.tabs[0].sync.pending();
      if (p.paths.some((x) => !names_taken.has(x))) return fail(`${d.name}, at rest, counts changes waiting: ${p.paths}`);
      for (const [q, b] of d.f.files) if ((twin(d, q) || secret(dec.decode(b))) !== d.f.held.has(q)) return fail(`${d.name}'s ${q} (${dec.decode(b)}) is ${d.f.held.has(q) ? "held back, and is" : "taken for"} the account's`);
    }
    // (a name is said to be taken only when it is: a notebook's, or with something in its way, here or there)
    const all = [...(d.f.ws ? [...d.f.ws.entries.values()].filter((e) => e.kind !== "folder").map((e) => e.path.slice(7)) : []), ...third.paths()];
    for (const p of names_taken) if (!moved.has(p) && ((!d.f.ws && !mine) || (!p.endsWith(".ipynb") && !all.some((q) => inWay(q, p, true) !== null)))) return fail(`${d.name} says ${p} is taken, and nothing takes it`);
    count.taken += names_taken.size;
    // (not an older version of one it can't read. But a file that isn't the account's is as much there at such a path as at any)
    // (nor one with the same bytes that isn't the account's)
    for (const p of names(d)) if ((!absent.has(p) || d.f.held?.has(p)) && !twin(d, p)) live.add(d.f.text(p));
  }
  if (leaked.length) return fail("not the account's, and sent: " + leaked.join("; "));
  for (const t of written.keys()) if (!dropped.has(t) && !live.has(t)) return fail(`"${t}" (${written.get(t)}) is gone, and nobody replaced or deleted it`);
  for (const d of devices) for (const t of [...d.tabs, d.closed]) for (const c of t.made) if (d.f.text(c) !== undefined) return fail(`${d.name}'s conflict copy ${c} was never reported`);
  // (a file whose name a notebook took wasn't deleted, whatever the person meant)
  // (nor was what Cloud had of one that went while another account was in, till the person drops that very version again)
  const beside = (t) => backs.has(shaNow(t));
  const covered = (t) => [...notebooks].some((q) => q === written.get(t) || inWay(q, written.get(t), true) !== null);
  for (const t of live) if (dropped.has(t) && !unsure.has(t) && !renamed.has(t) && !covered(t) && !beside(t) && !kept.has(await sha256(enc.encode(t)))) return fail(`"${t}" is back, though it was replaced or deleted`);
  count.back += [...live].filter((t) => dropped.has(t)).length;
  return null;
}

/** One random round of a person's agents at work in My files: a browser with ten tabs open, an agent writing in each, and a
 *  second browser of the same account with two more. Both are the real copy (my-files-ws.ts, over the workspace as above).
 *  An agent does as its file tools do: it reads a file and, at some later moment, writes it back with a line of its own at
 *  the revision it read, of the file its page gave it under that number (given.ts), which the other agents of that page
 *  have listed, read or written meanwhile, or another in its place; writes one it only saw in a listing, at the revision
 *  listed; makes one, now and then with the bytes another has; writes one whole, whatever is there; renames or deletes one. One tab of a browser syncs
 *  at a time (the Web Lock), the next one once that is gone. At any wait of a sync: an agent's step in any tab of either
 *  browser, a whole sync of the other browser, a tab closed for good (the one that syncs, often), the network gone for a
 *  while, a request failing before or after it was served, a commit landing after its reply was lost.
 *  At the end, with the network back: every line an agent was told is written, and no agent has since deleted or written
 *  over in the file it was in, is in the account's files and in both browsers; both browsers have what the account has,
 *  nothing waiting; a line no longer there is in the Trash of a browser, or was written over by an agent that was told so;
 *  and every conflict copy still there was named to the person, in a tab still open or by the note the next one finds. */
async function agents(seed, count) {
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = ["notes.txt", "todo.txt", "src/a.py", "src/b.py", "src/lib/c.py", "src", "out/log.txt", "out"];
  const busy = pick([0.02, 0.1, 0.3]), others = pick([0, 0.02, 0.06]), kills = pick([0, 0.01, 0.04]), faults = pick([0, 0, 0.02]), outages = pick([0, 0.01]), lates = pick([0, 0, 0.1]), most = pick([0, 0, 1, 3]);
  const log = [], told = new Set(), dropped = new Set(), flying = [];
  let quiet = true, lines = 0, clock = 1e12, left = 60, depth = 0;
  INDEX.many = seed % 2 ? 2 : 8;
  const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass);
  const linesOf = (bytes) => dec.decode(bytes).split("\n").filter(Boolean);
  const fail = (what) => ({ what, seed, log, settings: { busy, others, kills, faults, outages, lates, most } });

  /** a tab: what its agents have read and not written back yet, and what its page gave them */
  const page = (b) => ({ b, n: ++b.opened, reads: [], given: new Given(), gone: false });
  const browser = (name, tabs) => {
    const mem = memWorkspace(), folder = mem.folder, store = memStore();
    // (the workspace's own answers, where the adapter reads more of them than a folder's does)
    const ws = { ...mem,
      list: async (root) => [...mem.entries.values()].filter((e) => root === "/" || e.path.startsWith(root + "/")),
      async write(p, bytes, o) { await mem.write(p, bytes, o); const e = mem.entries.get(p); return { entry: e, rev: e.rev }; },
      async create(p, o) { await mem.create(p, o); return mem.entries.get(p); } };
    void folder;
    const b = { name, mem, ws, store, off: false, tabs: [], opened: 0, said: new Set() };
    for (let i = 0; i < tabs; i++) b.tabs.push(page(b));
    return b;
  };
  const browsers = [browser("a", 10), browser("b", 2)];

  /** the next step of the agent in `t`: what it was told, noted */
  const step = async (t) => {
    const { ws, mem, name } = t.b, who = `${name}${t.n}`;
    const files = [...mem.entries.values()].filter((e) => e.kind === "file");
    const said = async (what, f, then) => {
      try { await f(); } catch (e) { if (!e.code) throw e; count.refused++; log.push(`${who}: ${what}: refused (${e.code})`); return; }
      count[what.split(" ")[0]]++;
      log.push(`${who}: ${what}`);
      then?.();
    };
    const give = (e) => t.given.gave(e, e.rev), drop = (e) => { for (const l of linesOf(e.bytes)) dropped.add(l); };
    if (t.reads.length > 2 || (t.reads.length && chance(0.4))) {
      // (what one of them read or saw a while ago, at the number it was given it by: with its own line, or whole)
      const { path, n, e, text = "" } = t.reads.splice(Math.floor(random() * t.reads.length), 1)[0], line = `line ${++lines} by ${who}`;
      const { rev, ...expect } = t.given.at(path, n);
      return said(`${e ? "rewrites" : "edits"} ${path} (${line})`, async () => give((await ws.write(path, enc.encode(text + line + "\n"), { base: rev, expect })).entry), () => { if (e) drop(e); told.add(line); });
    }
    if (files.length && chance(0.1)) {
      // (all of them listed; one of them, perhaps, to be written)
      count.lists++;
      const seen = files.map((e) => ({ path: e.path, n: give(e), e }));
      if (chance(0.4)) t.reads.push(pick(seen));
      return;
    }
    if (files.length && chance(0.5)) {
      const e = pick(files);
      t.reads.push({ path: e.path, n: give(e), text: dec.decode(e.bytes) });
      return;
    }
    const line = `line ${++lines} by ${who}`, p = "/" + (chance(0.3) ? `own/${who}.txt` : pick(PATHS));
    const what = random();
    if (files.length && chance(0.1)) { const { bytes } = pick(files); return said(`copies into ${p}`, () => ws.create(p, { content: bytes })); }
    if (what < 0.5 || !files.length) return said(`creates ${p} (${line})`, () => ws.create(p, { content: enc.encode(line + "\n") }), () => told.add(line));
    const e = pick(files);
    // (a copy an agent has renamed or deleted is dealt with, whether or not it was named by then)
    const dealt = () => t.b.said.add(e.path.slice(1));
    if (what < 0.7) return said(`renames ${e.path} to ${p}`, () => ws.rename(e.path, p), dealt);
    // (what it replaces or removes is what is there as it does)
    let was = null;
    if (what < 0.85) return said(`writes ${e.path} whole (${line})`, () => { mem.before.write = () => (was = mem.entries.get(e.path)); return ws.write(e.path, enc.encode(line + "\n")).finally(() => delete mem.before.write); }, () => { if (was) drop(was); told.add(line); });
    return said(`deletes ${e.path}`, () => { mem.before.remove = () => (was = mem.entries.get(e.path)); return ws.remove(e.path).finally(() => delete mem.before.remove); }, () => { if (was) drop(was); dealt(); });
  };

  /** what may happen at one wait of a sync of `b`, in its tab `t` */
  const wait = async (t, request) => {
    if (quiet) return;
    const b = t.b;
    if (left > 0) {
      if (flying.length && chance(0.2)) await flying.shift()();
      while (left > 0 && chance(busy)) { left--; await step(pick(browsers.flatMap((x) => x.tabs))); }
      if (chance(outages)) { left--; b.off = !b.off; count.outages++; log.push(`${b.name} is ${b.off ? "offline" : "online again"}`); }
      if (chance(others) && depth < 1) { depth++; left--; await sync(pick(browsers.filter((x) => x !== b))); depth--; }
      if (chance(kills / 2)) { left--; const o = pick(b.tabs); if (o !== t) { count.closes++; log.push(`${b.name}'s tab ${o.n} is closed`); reopen(o); } }
      if (chance(kills)) {
        left--;
        count.kills++;
        log.push(`${b.name}'s tab ${t.n}, which syncs, is killed`);
        reopen(t);
        t.close();
        await new Promise(() => {});
      }
    }
    if (request && b.off) throw new CloudError(0, "offline", "Failed to fetch");
    if (request && left > 0 && chance(faults)) { left--; count.faults++; throw new CloudError(503, "unavailable", "injected"); }
  };
  /** a tab gone, with what its agent had read; another opened in its place */
  const reopen = (t) => { t.gone = true; t.b.tabs[t.b.tabs.indexOf(t)] = page(t.b); };
  const waits = (t, at, methods, request) => {
    for (const m of methods) {
      const f = at[m];
      at[m] = async (...args) => {
        if (t.held) return f(...args);
        await wait(t, request);
        t.held = true;
        let out;
        try { out = await f(...args); } finally { t.held = false; }
        await wait(t, request);
        return out;
      };
    }
    return at;
  };
  /** the tab that has the lock, its sync made as it got it */
  const holder = async (b) => {
    if (b.holder && !b.holder.gone) return b.holder;
    const t = (b.holder = pick(b.tabs));
    t.closed = new Promise((r) => (t.close = r));
    const commit = async (...args) => {
      if (quiet || !chance(lates)) return base.commit(...args);
      flying.push(() => base.commit(...args).then(() => { count.late++; log.push(`${b.name}'s late commit landed`); }, () => {}));
      throw new CloudError(503, "unavailable", "timed out");
    };
    const client = waits(t, { ...base, commit }, ["head", "push", "putObject", "commit", "read"], true);
    const own = waits(t, { ...b.ws }, ["stat", "list", "contents", "mkdir", "write", "create", "remove", "rename"], false);
    const files = myFilesFiles(own, { scope: vid, store: b.store });
    const { rename } = files;
    files.rename = async (from, to, sha) => { const r = await rename(from, to, sha); if (r === "done") { count.conflicts++; log.push(`${b.name} keeps ${from} as ${to}`); } return r; };
    const repo = await VolumeSync.open(base, mockCore, vid, pass), edit = repo.edit.bind(repo);
    repo.edit = (from, changes, ...rest) => (most && changes.filter((c) => c.bytes !== null).length > most ? Promise.reject(new CoreError("TooLarge", "split")) : edit(from, changes, ...rest));
    t.sync = new VolumeSync(files, { vid, client, device: "dev-" + b.name, store: b.store, now: () => ++clock });
    t.sync.setRepo(repo);
    return t;
  };
  const sync = async (b) => {
    if (b.running) return null;
    b.running = true;
    const t = await holder(b), s = await Promise.race([t.sync.sync(), t.closed]);
    b.running = false;
    if (!s) return null;
    log.push(`${b.name}'s tab ${t.n} synced: ${s.state} ${s.message ?? s.generation} ${s.conflicts?.join() ?? ""}`);
    for (const c of s.conflicts ?? []) b.said.add(c);
    return s;
  };

  quiet = false;
  for (let i = 0; i < 14; i++) {
    for (let n = Math.floor(random() * 8); n > 0; n--) await step(pick(browsers.flatMap((b) => b.tabs)));
    const b = chance(0.7) ? browsers[0] : browsers[1];
    if (chance(0.3)) b.off = false;
    await sync(b);
  }
  quiet = true;
  while (flying.length) await flying.shift()();
  for (const b of browsers) b.off = false;
  // (each browser's every line, now that it is to be in Cloud)
  let last = -1;
  for (let i = 0; ; i++) {
    const s = [];
    for (const b of browsers) s.push(await sync(b));
    if (s.some((x) => x.state !== "idle" || x.name_taken || x.unread)) return fail("at rest, a sync isn't in sync: " + JSON.stringify(s));
    if (s.every((x) => x.generation === last)) break;
    if (i > 10) return fail("the browsers never come to rest");
    last = s.at(-1).generation;
  }
  const third = memFiles();
  await new VolumeSync(third, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device: "dev-c", store: memStore() }).sync();
  const account = third.paths().map((p) => p + " = " + third.text(p)).join("");
  const there = new Set(third.paths().flatMap((p) => linesOf(third.files.get(p))));
  const trash = new Set(browsers.flatMap((b) => b.mem.trash.flatMap(([, bytes]) => (bytes ? linesOf(bytes) : []))));
  for (const l of told) if (!there.has(l)) {
    if (!dropped.has(l)) return fail(`"${l}", which its agent was told is saved, is nowhere, and no agent deleted it${trash.has(l) ? " (it is in Trash)" : ""}`);
    count.gone++;
  }
  for (const b of browsers) {
    const files = [...b.mem.entries.values()].filter((e) => e.kind === "file").sort((x, y) => (x.path < y.path ? -1 : 1));
    const here = files.map((e) => e.path.slice(1) + " = " + dec.decode(e.bytes)).join("");
    if (here !== account) return fail(`${b.name} and the account differ:\n${here}\n---\n${account}`);
    const p = await b.holder.sync.pending();
    if (p.count) return fail(`${b.name}, at rest, counts changes waiting: ${p.paths}`);
    // (whose copy it is: the last to have moved it)
    for (const e of files) if ([...e.path.matchAll(/\(conflict, dev-(\w)/g)].at(-1)?.[1] === b.name && !b.said.has(e.path.slice(1))) return fail(`${b.name}'s conflict copy ${e.path} was never named`);
  }
  return null;
}

/** `f`, with a page's own storage in the browser there for it: what VolumeSync keeps its record in when it is given nothing
 *  else. `full()`: nothing more fits. */
async function withStorage(full, f) {
  const kept = new Map(), was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem(k, v) { if (full() && v.length > (kept.get(k) ?? "").length) throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); kept.set(k, v); } } });
  try { return await f(kept); } finally { if (was) Object.defineProperty(globalThis, "localStorage", was); else delete globalThis.localStorage; }
}

/** One random round of files that another device deleted, some of them with something new in their place, and that a person or a
 *  program puts back or writes again here, as they were, while this device's syncs remove them; what is wrong at its end, or
 *  null. A sync is cut off at any of its steps, before or after a removal too, or finds no room to write down what it is about
 *  to do; the next one is the same page's or another's. One put back from Trash, or written, moved or saved once it was written
 *  down as about to go, is there at the end, on both devices; one that nobody touched isn't; of one touched before that, either.
 *  In My files the browser's copies may be deleted in between too, and the other device may write one of the files anew, and
 *  delete that. */
async function putBacks(seed, count, Sync = VolumeSync, Rows = RecordStore) {
  let state = seed >>> 0;
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)], upTo = (n) => 1 + Math.floor(random() * n);
  const mine = chance(0.7), rows = mine && chance(0.5), log = [], idb = rows && fakeIndexedDB(), pass = "correct horse battery staple";
  let none = false, page = null;
  return withStorage(() => none, async (kept) => {
    const ws = memWorkspace(), other = memFiles(), base = memClient(), never = new Promise(() => {});
    /** a step of the page's: what happens at it, before or after */
    const steps = (at, names) => {
      for (const m of names) {
        const f = at[m];
        if (f) at[m] = async (...a) => { const p = page; if (p?.closed) return never; await p?.step(m, "before", a[0]); const r = await f(...a); await p?.step(m, "after", a[0]); return r; };
      }
      return at;
    };
    const client = steps({ ...base }, ["head", "push", "putObject", "commit", "read"]), vid = await Sync.create(base, mockCore, pass), repo = await Sync.open(base, mockCore, vid, pass);
    const root = ws.folder("/drive"), through = { ...ws }, { remove } = ws;
    through.remove = async (...a) => { await page?.step("remove", "lock"); return remove(...a); };
    const files = steps(mine ? mineIn(through, { scope: vid, store: memStore() }) : workspaceFiles(through, root), ["list", "sha", "read", "write", "version", "remove", "removeFolder", "rename", "renameEmpty"]);
    const open = () => { const p = { closed: false, step: async () => {} }; p.sync = new Sync(files, { vid, client, repo, device: "dev-a", ...(rows ? { record: (key) => new Rows(key, null, idb.page({ full: () => none, gone: () => p.closed })) } : {}) }); return p; };
    const there = new Sync(other, { vid, client: base, repo, device: "dev-b", store: memStore() }), key = open().sync.baseKey();
    const paths = ["x", "f/x", "f/y", "g/h/z", ...(mine ? ["n.ipynb", "f/m.ipynb"] : [])], textOf = (p) => "text of " + p;
    for (const p of paths) await ws.putFile("/drive/" + p, enc.encode(p.endsWith(".ipynb") ? bookOf(textOf(p)) : textOf(p)));
    await open().sync.sync(), await there.sync();
    // (what is to go: by its text, whether it is to be there at the end)
    const gone = new Map(paths.filter(() => chance(0.6)).map((p) => [textOf(p), "no"]));
    if (!gone.size) gone.set(textOf("x"), "no");
    // (what the other device wrote anew; and of that, what a sync here that was cut off, or had no room, may have brought: it
    //  can't always tell afterwards that it did, and the file may stay)
    const anew = new Set(), untold = new Set();
    for (const p of paths) if (gone.has(textOf(p))) other.del(p);
    for (const [p, now] of [["x", "x/y"], ["f", "f"], ["g/h/z", "g/h"], ["g/h/z", "g/h/z/w"]]) if (chance(0.5) && !other.paths().some((q) => q === p || q.startsWith(p + "/") || q.startsWith(now + "/") || now.startsWith(q + "/"))) other.put(now, "new " + now);
    log.push(`${mine ? "My files" : "a folder"}${rows ? ", a row a file" : ""}; there now: ${other.names()}`);
    await there.sync();
    // (those written down as about to go, as another page would find it: which file each is, and that it goes)
    const noted = async () => {
      let r = { base: () => JSON.parse(kept.get(key) || "null"), text: (w) => kept.get(key + w) ?? "" };
      if (rows) await (r = new Rows(key, null, idb.page())).fresh();
      const lines = new Map(r.text(":pull").split("\n").slice(1).filter(Boolean).map((l) => JSON.parse(l)).filter(Array.isArray)), owed = r.base()?.owed ?? {};
      return Object.keys(JSON.parse(r.text(":taking") || "{}")).filter((p) => p in owed || lines.get(p)?.includes(null));
    };
    const textIn = (e) => (e.bytes ? saysIn(e.path, e.bytes) : null);
    const touched = (t, sure) => { if (gone.get(t) !== "yes") gone.set(t, sure ? "yes" : "either"); };
    /** a person or a program, at the files that are to go; often at `file`, which the sync is at */
    const act = async (when, file) => {
      const here = [...ws.entries.values()].filter((e) => gone.has(textIn(e))), tops = [...ws.removed].filter(([p, e]) => e.with === p).map(([p]) => p);
      const what = pick([...(here.length ? ["write", "write", "move", "move"] : []), ...(tops.length ? ["restore", "restore", "restore"] : [])]);
      if (!what) return;
      count[what]++;
      if (what === "restore") {
        const p = pick(tops), free = !ws.entries.has(p) && ![...ws.entries.values()].some((e) => e.path.startsWith(p + "/") || (e.kind !== "folder" && p.startsWith(e.path + "/")));
        for (const [q, e] of ws.removed) if ((q === p || (q.startsWith(p + "/") && e.with === p)) && gone.has(textIn(e))) touched(textIn(e), true);
        const to = free ? p : "/drive/back " + ++count.beside + (p.endsWith(".ipynb") ? ".ipynb" : "");
        if (to.lastIndexOf("/") > 6) await ws.mkdir(to.slice(0, to.lastIndexOf("/")));
        ws.restore(p, to);
        return log.push(`${when}: ${p} back from Trash, at ${to}`);
      }
      const e = (chance(0.7) && here.find((x) => x.path === "/drive/" + file)) || pick(here), is = await noted();
      let at = e.path;
      if (what === "write") {
        if (e.kind === "notebook") { count.saved++; ws.entries.set(at, { ...e, rev: e.rev + 1 }); } else await ws.putFile(at, e.bytes);
      } else {
        // (by itself, or a folder it is in: a folder that is synced itself too)
        for (const least = mine ? 6 : 0; chance(0.5) && at.lastIndexOf("/") > least; ) at = at.slice(0, at.lastIndexOf("/"));
        if (at === "/drive") count.whole++;
        ws.move(at, "/away"), ws.move("/away", at);
      }
      for (const q of here) if (q.path === at || q.path.startsWith(at + "/")) touched(textIn(q), is.includes(q.path.slice(7)));
      log.push(`${when}: ${what} ${at}, written down: ${is}`);
    };
    for (let tries = upTo(4); tries > 0; tries--) {
      if (!page || page.closed || chance(0.5)) page = open(); else count.same++;
      none = chance(0.2);
      if (none) { count.full++; for (const t of anew) untold.add(t); }
      const p = page, plan = Array.from({ length: upTo(2) }, () => ({ at: pick(["remove", "remove", "write", ""]), side: pick(["before", "after", "lock"]), n: chance(0.6) ? upTo(3) : upTo(40), does: pick(["act", "cut", "both"]) }));
      let cut = () => {};
      const over = new Promise((r) => { cut = r; });
      p.step = async (m, side, file) => {
        for (const x of plan) {
          if (!m.startsWith(x.at) || (x.at && x.side !== side) || --x.n !== 0) continue;
          if (x.does !== "cut") await act(`${side} ${m}`, file);
          if (x.does === "act") continue;
          count.cut++;
          log.push(`cut off ${side} ${m}`);
          p.closed = true;
          for (const t of anew) untold.add(t);
          cut("cut off");
          return never;
        }
      };
      const s = await Promise.race([p.sync.sync(), over]);
      p.step = async () => {};
      log.push(`a sync${none ? ", with no room" : ""}: ${s.state ?? s}${s.message ? " " + s.message : ""}`);
      if (chance(0.5)) await act("between two");
      if (mine && chance(0.2)) {
        count.cleared++;
        const c = page = open(), wiped = await (async () => { await c.sync.fresh(); const all = new Map(Object.entries(c.sync.agreed()?.files ?? {})); return (await c.sync.forget(all)) ?? all; })().catch(() => null);
        if (wiped) await files.wipe(wiped);
        log.push(`copies deleted: ${wiped && [...wiped.keys()]}`);
        page = null;
      }
      // (…and the other device writes one of them anew, or deletes what it wrote so)
      if (chance(0.5)) {
        await there.sync();
        const goes = (await noted()).filter((p) => paths.includes(p)), p = goes.length && chance(0.7) ? pick(goes) : pick(paths), text = "anew " + p, says = p.endsWith(".ipynb") ? ipynbOf(text) : text;
        if (other.files.has(p) && other.text(p) === says) { count.again++; other.del(p); gone.set(text, untold.has(text) ? "either" : "no"); log.push(p + ", written anew there, deleted there"); }
        else if (!gone.has(text) && !other.paths().some((q) => q === p || q.startsWith(p + "/") || p.startsWith(q + "/"))) { count.anew++; other.put(p, says); anew.add(text); log.push(p + " written anew there"); }
        await there.sync();
      }
    }
    none = false, page = null;
    const says = [], a = open().sync;
    for (const s of [a, there, a, there]) { const { state, message } = await s.sync(); says.push(message ?? state); }
    const here = new Map([...ws.entries.values()].filter((e) => e.kind !== "folder").map((e) => [e.path.slice(7), textIn(e)])), far = new Map([...other.files].map(([p, b]) => [p, saysIn(p, b)]));
    const all = (m) => [...m].map(([p, t]) => `${p}=${t}`).sort().join(), texts = new Set(here.values()), wrong = [];
    if (says.some((x) => x !== "idle")) wrong.push("not at rest: " + says);
    if (all(here) !== all(far)) wrong.push(`the two differ: ${all(here)} / ${all(far)}`);
    for (const p of paths) if (!gone.has(textOf(p)) && here.get(p) !== textOf(p)) wrong.push(p + ", which nobody deleted, isn't there");
    for (const t of anew) if (!gone.has(t) && !texts.has(t)) wrong.push(`"${t}" isn't there`);
    for (const [t, is] of gone) { if (is === "yes" && !texts.has(t)) wrong.push(`"${t}", put back, is gone`); if (is === "no" && texts.has(t)) wrong.push(`"${t}", deleted there and not touched, stays`); if (is === "yes") count.stays++; if (is === "no") count.goes++; }
    return wrong.length ? { seed, what: wrong.join("; "), log } : null;
  });
}

// (an account may have VOLUME.perAccount cloud drives, and there are more here: past MANY, a new one is the next account's)
const MORE = Array.from({ length: 9 }, (_, i) => `c1c1c1c1-0007-4c1c-8c1c-c1c1c1c1c1${10 + i}`), MANY = 90;
const h = await startCloud({ accounts: [A, B, ...MORE], cloud: true });
try {
  const browser = (cookie, o = {}) => (u, init = {}) => {
    const path = u.slice(h.url.length);
    if (o.fail?.(path, init)) return Promise.resolve(new Response(JSON.stringify({ error: { code: "unavailable", message: "injected" } }), { status: 503 }));
    const headers = { ...(init.headers ?? {}), cookie, origin: h.url };
    if (init.body !== undefined) headers["content-length"] = String(Buffer.byteLength(init.body));
    return h.fetchAt(h.url, path, { ...init, headers });
  };
  const cA1 = await h.signIn(A), cA2 = await h.signIn(A), cB = await h.signIn(B);
  // (the two devices, each signed in to all of MORE too: a request goes as the account its volume is of)
  const made = new Map(), signed = [[cA1, cA2]];
  const device = (i) => async (u, init = {}) => {
    const now = Math.floor(made.size / MANY);
    signed[now] ??= [await h.signIn(MORE[now - 1]), await h.signIn(MORE[now - 1])];
    const r = await browser(signed[made.get(/\/volumes\/([a-z2-7]{26})/.exec(u)?.[1]) ?? now][i])(u, init);
    if (r.ok && /\/volumes$/.test(u)) made.set((await r.clone().json()).vid, now);
    return r;
  };
  const client1 = new CloudClient(h.url, { fetch: device(0) }), client2 = new CloudClient(h.url, { fetch: device(1) });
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
      mergeIndex: async () => { throw new CoreError("CorruptBlob", "an index file"); },
    };
    for (const id of (await client1.head(vid)).index) realIds.add(id);
    const fs = memFiles();
    const s7 = new VolumeSync(fs, { vid, client: full, repo: loose, device: "dev-x", store: memStore() });
    r = await s7.sync();
    ok(r.state === "idle", "at the index limit, nothing of ours to push: a pull is fine: " + JSON.stringify(r).slice(0, 120));
    fs.put("blocked.txt", "can't go yet");
    const warn = console.warn, said = [];
    console.warn = (...x) => said.push(String(x[0]));
    try { r = await s7.sync(); } finally { console.warn = warn; }
    ok(said.length === 1 && r.state === "needs-compaction" && r.index_files === 1000 && fs.text("blocked.txt") === "can't go yet", "at the index limit with a change, its index files not to be made fewer: needs-compaction, the file kept, none blamed: " + JSON.stringify(r));

    const huge = new Uint8Array((64 << 20) + 1);
    f1.files.set("huge.bin", huge);
    f1.put("small-beside.txt", "goes");
    r = await s1.sync();
    ok(r.state === "idle" && JSON.stringify(r.too_large) === '["huge.bin"]', "a file over 64 MiB: kept here, named in too_large: " + JSON.stringify(r.too_large));
    await s2.sync();
    ok(f2.text("small-beside.txt") === "goes" && !f2.files.has("huge.bin"), "…the other changes pushed, the large file not");
    f1.files.delete("huge.bin");
  }

  // ---- an index file that the store lost: sent again by a browser that kept it; one that didn't says so
  {
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync"), v = await VolumeSync.create(client1, mockCore, pass), fa = memFiles(), fb = memFiles();
    const keep = () => { const m = new Map(); return { get: async (id) => m.get(id) ?? null, put: (id, b) => void m.set(id, b), only: () => {} }; }, index = keep(), store = memStore();
    const open = async (files, client, device, o = {}) => new VolumeSync(files, { vid: v, client, repo: await VolumeSync.open(client, mockCore, v, pass), device, store: memStore(), ...o });
    const a = await open(fa, client1, "dev-a", { index, store });
    for (const n of ["1", "2", "3"]) { fa.put(n, "text " + n); await a.sync(); }
    const before = await client1.head(v), named = before.index.map((id) => `v/${v}/index/${id}`);
    await bucket.delete(named.slice(0, 2));
    fb.put("mine", "made here");
    const b = await open(fb, client2, "dev-b"), no = await b.sync();
    ok(before.index.length === 3 && no.state === "error" && no.message.includes(v) && /every file in this browser is kept/i.test(no.message) && fb.names() === "mine" && (await client1.head(v)).generation === before.generation, "index files gone from the store: a browser without them says so, keeps its files, sends nothing", no);
    const again = await open(fa, client1, "dev-a", { index, store });
    fa.put("4", "text 4");
    const sent = await again.sync(), back = await Promise.all(named.map((k) => bucket.head(k)));
    ok(sent.state === "idle" && sent.generation === before.generation + 1 && back.every(Boolean), "…one that kept them sends them with its next change", sent);
    const yes = await b.sync();
    ok(yes.state === "idle" && ["1", "2", "3", "4"].every((n) => fb.text(n) === "text " + n) && fb.text("mine") === "made here", "…and all is there for the others", [yes, fb.names()]);
  }

  // ---- the index files made fewer, in a push: HEAD never names many, and whatever it names, or ever named, is there
  {
    const many = INDEX.many;
    try {
      const v = await VolumeSync.create(client1, mockCore, pass), fa = memFiles(), fb = memFiles();
      const open = async (files, client, device, o = {}) => new VolumeSync(files, { vid: v, client, repo: await VolumeSync.open(client, mockCore, v, pass), device, store: memStore(), ...o });
      INDEX.many = 3;
      const a = await open(fa, client1, "dev-a"), b = await open(fb, client2, "dev-b"), counts = [], heads = [];
      const reads = async (h) => { // (what a HEAD names, by a reader of its own: how many files are in it)
        const repo = await VolumeSync.open(client2, mockCore, v, pass), fetch = (k) => { const [kind, ...id] = k.split("/"); return client2.read(v, kind, id.at(-1)); };
        await repo.loadIndex(h.index, fetch);
        const snap = await repo.snapshot(h.snapshot, fetch), list = await repo.list(snap, "", fetch);
        for (const n of list) await repo.read(snap, n.name, fetch);
        return list.length;
      };
      let good = true;
      for (let i = 0; i < 24; i++) {
        const [f, s] = i % 3 === 2 ? [fb, b] : [fa, a];
        await s.sync(); // (the other's)
        f.put(`f${i}.txt`, `text ${i}`);
        good &&= (await s.sync()).state === "idle";
        const h = await client1.head(v);
        counts.push(h.index.length); heads.push(h);
      }
      ok(good && Math.max(...counts) <= 7 && counts.filter((n, i) => n < counts[i - 1]).length > 3, "24 pushes by two devices, their index files made fewer now and then: " + counts.join(" "));
      let all = true;
      for (const [i, h] of heads.entries()) all &&= (await reads(h)) === i + 1;
      ok(all, "…and each version ever is read whole by the HEAD of its time: nothing it names is gone");
      // (two at the same moment, both making them fewer)
      const due = async () => { const h = await client1.head(v); return small(await Promise.all(h.index.map(async (id) => ({ id, size: (await client1.read(v, "index", id)).length })))).length > 0; };
      const until = async () => { while (!(await due())) { fa.put("more.txt", "more " + Math.random()); await a.sync(); } await b.sync(); };
      await a.sync(); await until();
      let go; const wait = new Promise((r) => (go = r)), there = Promise.withResolvers(), merged = { a: 0, b: 0 };
      const count = async (who) => { const repo = await VolumeSync.open(client1, mockCore, v, pass), merge = repo.mergeIndex.bind(repo); repo.mergeIndex = async (...x) => { const got = await merge(...x); merged[who]++; return got; }; return repo; };
      const slow = await open(fa, client1, "dev-a", { store: a.store, repo: await count("a"), hooks: { beforeCommit: async () => { there.resolve(); await wait; } } });
      const quick = await open(fb, client2, "dev-b", { store: b.store, repo: await count("b") });
      const g0 = (await client1.head(v)).generation;
      fa.put("both-a.txt", "a's"); fb.put("both-b.txt", "b's");
      const first = slow.sync(); await there.promise;
      const second = await quick.sync(); go();
      const late = await first, h2 = await client1.head(v);
      await b.sync();
      ok(merged.a >= 1 && merged.b === 1 && second.state === "idle" && late.state === "idle" && h2.generation === g0 + 2 && fa.text("both-b.txt") === "b's" && fb.text("both-a.txt") === "a's" && (await reads(h2)) === fa.files.size, "two devices at the same moment, each with index files made one: one commits, the other looks again, and both changes are there: " + JSON.stringify([merged, second.state, late.state, h2.index.length]));
      // (closed between the upload and the commit)
      await a.sync(); await until();
      const was = await client1.head(v);
      const cut = await open(fa, client1, "dev-a", { store: a.store, hooks: { beforeCommit: async () => { throw new Error("closed (test)"); } } });
      fa.put("cut.txt", "cut");
      const broke = await cut.sync().catch((e) => ({ state: "threw", message: e.message })), still = await client1.head(v);
      const n = await reads(still), after = await (await open(fa, client1, "dev-a", { store: a.store })).sync(), h3 = await client1.head(v);
      ok(broke.state !== "idle" && JSON.stringify(still) === JSON.stringify(was) && n === fa.files.size - 1 && after.state === "idle" && (await reads(h3)) === fa.files.size && h3.index.length < was.index.length, "closed before its commit: HEAD as it was, all of it there; the next one does it: " + JSON.stringify([broke, still.index.length, h3.index.length]));
    } finally { INDEX.many = many; }
  }
  // ---- a file here as the volume had it many versions ago: looked for a while at a time, the others going on meanwhile, and
  //      from where it was once the page is opened again
  {
    const was = { ...EARLIER }, base = memClient(), v = await VolumeSync.create(base, mockCore, pass), fa = memFiles(), fb = memFiles();
    // (which versions are looked into, of which file)
    let looked = [];
    const open = async (files, client, device, o = {}) => {
      const repo = await VolumeSync.open(client, mockCore, v, pass), holds = repo.holds.bind(repo);
      repo.holds = (snap, p, ...x) => { looked.push(`${snap.id} ${p}`); return holds(snap, p, ...x); };
      return new VolumeSync(files, { vid: v, client, repo, device, store: memStore(), merge: () => null, ...o });
    };
    let clock = Date.now();
    try {
      // (each version of a time of its own: of two of one size made in one millisecond only the later is looked at)
      const a = await open(fa, base, "dev-a", { now: () => (clock += 1000) });
      for (let i = 0; i < 40; i++) { fa.put("x.txt", `version ${100 + i}`); await a.sync(); }
      // (each read of a snapshot counted, and none answered past \`stop\`)
      let n = 0, stop = Infinity;
      const counted = new Proxy(base, { get: (t, k) => (k === "read" ? (vid, kind, ...x) => { if (kind === "snapshots" && ++n > stop) throw new Error("closed (test)"); return t.read(vid, kind, ...x); } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
      const kept = new Map(), past = { get: async (id) => kept.get(id) ?? null, put: (id, b) => void kept.set(id, b), only: (ids) => { for (const id of [...kept.keys()]) if (!ids.includes(id)) kept.delete(id); } }, store = memStore(), gone = [];
      store.m = new Map(); store.get = (k) => store.m.get(k) ?? null; store.set = (k, v) => void store.m.set(k, v);
      EARLIER.ms = 0;
      fb.put("x.txt", "version 103"); fb.put("other.txt", "b's");
      stop = 20;
      const s1 = await (await open(fb, counted, "dev-b", { past, store, hooks: { beforeCommit: async () => void gone.push(fb.text("x.txt")) } })).sync(), first = n;
      ok(gone.length === 1 && gone[0] === "version 103" && s1.state === "error" && (await a.sync()).state === "idle" && fa.text("other.txt") === "b's" && fb.text("x.txt") === "version 103" && fb.files.size === 2, "looking for an earlier version, a while at a time: the other files go up meanwhile, and closed in the middle nothing has changed", { gone, s1, first });
      const before = looked, held = kept.size; looked = []; n = 0; stop = Infinity;
      const b2 = await open(fb, counted, "dev-b", { past, store }), s2 = await b2.sync();
      ok(s2.state === "idle" && fb.text("x.txt") === "version 139" && [...fb.files.keys()].sort().join() === "other.txt,x.txt" && !s2.name_taken?.length && n <= 40 - 20 + 6, "…opened again, it goes on from there: the volume's, and no copy", { s2, n, files: [...fb.files.keys()] });
      const twice = looked.filter((x) => before.includes(x));
      ok(before.length >= 15 && looked.length >= 15 && twice.length === 0, "…and looks into no version again that it had looked into before", { before: before.length, since: looked.length, twice });
      ok(![...store.m.keys()].some((k) => k.endsWith(":sought") && store.m.get(k)), "…and nothing is kept of the look back once it is known", [...store.m.keys()]);
      ok(held >= 15 && kept.size === 0, "…nor of the snapshots read for it, which were kept while it went on", { held, now: kept.size });
      // (no such version: both are kept)
      const fc = memFiles(); fc.put("x.txt", "never there"); fc.put("other.txt", "b's");
      const s3 = await (await open(fc, base, "dev-c")).sync(), copy = [...fc.files.keys()].find((p) => p.startsWith("x (conflict"));
      ok(s3.state === "idle" && fc.text("x.txt") === "version 139" && fc.text(copy) === "never there" && fc.files.size === 3, "…and one it never had: both are kept, in the end", { s3, files: [...fc.files.keys()] });
      // (many such files: one pass reads for its time, not each file for as long; and what waits no more is let go of)
      const fd = memFiles(), many = ["m1.txt", "m2.txt", "m3.txt", "m4.txt", "m5.txt"];
      for (let i = 0; i < 12; i++) { for (const p of many) fa.put(p, `version ${String(i).padStart(2, "0")}`); await a.sync(); }
      for (const p of many) fd.put(p, "version 00"); fd.put("mine.txt", "d's");
      const ds = memStore(), dm = new Map(); ds.get = (k) => dm.get(k) ?? null; ds.set = (k, v) => void dm.set(k, v);
      looked = []; let first5 = null, waiting = null;
      const d = await open(fd, counted, "dev-d", { store: ds, hooks: { beforeCommit: async () => { first5 ??= looked.length; if (waiting === null) { waiting = 0; for (const p of many) fd.put(p, "version 11"); } } } }), s4 = await d.sync();
      ok(first5 === 1, "five files looked for: what else there is to send waits for one pass's time, not five", { first5 });
      ok(s4.state === "idle" && fd.files.size === fa.files.size + 1 && ![...dm].some(([k, v]) => k.endsWith(":sought") && v) && d.snaps.size === 0, "…and once they are the volume's by an edit, nothing more is looked for or kept of it", { s4, kept: [...dm.keys()], snaps: d.snaps.size, files: [...fd.files.keys()] });
      // (a path with no room for a conflict copy's name: none is needed where the volume had what is here)
      const deep = ("d".repeat(252) + "/").repeat(4) + "x.txt", fe = memFiles(), ff = memFiles();
      for (const t of ["old", "second", "third", "latest"]) { fa.put(deep, t); await a.sync(); }
      const e1 = Object.assign(fe, { maxPath: 1024 }), es = memStore();
      e1.put(deep, "old");
      const s5 = await (await open(e1, base, "dev-e", { store: es })).sync();
      ok(s5.state === "idle" && e1.text(deep) === "latest" && !s5.too_long && !s5.name_taken?.length, "a long path that waits for the look back: it comes, as any other", { s5, is: e1.text(deep) });
      ff.maxPath = 1024; ff.put(deep, "never there");
      const s6 = await (await open(ff, base, "dev-f")).sync();
      ok(s6.state === "idle" && ff.text(deep) === "never there" && s6.too_long?.length === 1, "…one the volume never had stays, and is said", { s6, is: ff.text(deep) });
    } finally { Object.assign(EARLIER, was); }
  }
  // (a volume that stands at the limit already, from before: out of it at the next change)
  {
    const many = INDEX.many, base = memClient(), v = await VolumeSync.create(base, mockCore, pass), fs = memFiles();
    try {
      INDEX.many = Infinity;
      const s = new VolumeSync(fs, { vid: v, client: base, repo: await VolumeSync.open(base, mockCore, v, pass), device: "dev-a", store: memStore() });
      for (let i = 0; i < 1000; i++) { fs.put(`f${i % 50}.txt`, `text ${i}`); await s.sync(); }
      const full = (await base.head()).index.length;
      INDEX.many = many;
      fs.put("one.txt", "one more");
      const r = await s.sync(), h = await base.head(), other = memFiles();
      await new VolumeSync(other, { vid: v, client: base, repo: await VolumeSync.open(base, mockCore, v, pass), device: "dev-b", store: memStore() }).sync();
      ok(full === 1000 && r.state === "idle" && h.index.length < 10 && other.names() === fs.names() && other.text("f49.txt") === "text 999", `a volume of ${full} index files, then one change: it goes up, ${h.index.length} left, and a new device has everything: ` + JSON.stringify(r).slice(0, 100));
    } finally { INDEX.many = many; }
  }
  // (never in the way of a change: the made one doesn't get up, on a slow line say; or comes out longer than one may be)
  for (const [what, most, long] of [["the made one never gets up", 800, 0], ["no small one either", 1, 0], ["they come out long", Infinity, 9], ["…where HEAD has no more room", Infinity, 200]]) {
    const was = { ...INDEX }, base = memClient(), v = await VolumeSync.create(base, mockCore, pass), fs = memFiles(), tried = [], made = new Set();
    try {
      INDEX.many = Infinity; // (index files that nobody made fewer yet)
      const start = new VolumeSync(fs, { vid: v, client: base, repo: await VolumeSync.open(base, mockCore, v, pass), device: "dev-a", store: memStore() });
      const n = long === 200 ? 1000 : 40;
      for (let i = 0; i < n; i++) { fs.put(`f${i % 20}.txt`, `text ${i}`); await start.sync(); }
      Object.assign(INDEX, { many: 8, max: 100_000, slow: 800 });
      const repo = await VolumeSync.open(base, mockCore, v, pass), merge = repo.mergeIndex.bind(repo);
      repo.mergeIndex = async (ids, f) => { const b = await merge(ids, f), out = ids.length > long && long ? enc.encode(dec.decode(b) + " ".repeat(INDEX.max)) : b; tried.push(ids.length); made.add(await sha256(out)); return out; };
      const client = { ...base, putObject: async (vid, push, name, b) => { if (made.has(name) && b.length > most) throw new CloudError(408, "timeout", "too slow"); return base.putObject(vid, push, name, b); } };
      const s = new VolumeSync(fs, { vid: v, client, repo, device: "dev-a", store: memStore() }), states = [];
      await s.sync();
      for (let i = 0; i < 4; i++) { fs.put("small.txt", "abc" + i); states.push((await s.sync()).state); }
      const h = await base.head(), other = memFiles();
      await new VolumeSync(other, { vid: v, client: base, repo: await VolumeSync.open(base, mockCore, v, pass), device: "dev-b", store: memStore() }).sync();
      ok(states.join() === "idle,idle,idle,idle" && h.generation === n + 4 && tried.length > 1 && other.text("small.txt") === "abc3" && other.names() === fs.names() && (most === 1 ? h.index.length === n + 4 : h.index.length < n), `index files made fewer never keep a change back: ${what}: each of four goes up; made of ${tried.join()}; ${n} index files, now ${h.index.length}`);
    } finally { Object.assign(INDEX, was); }
  }
  // (which ones: never a big one for a few small, nor again and again)
  {
    const pushes = (start, n, each = () => 900) => {
      let l = start.map((size, i) => ({ id: "s" + i, size })), own = 0, sent = 0, most = 0, biggest = 0;
      for (let i = 0; i < n; i++) {
        const ones = new Set(small(l, l.length >= 1000));
        if (ones.size) { const size = l.reduce((s, f) => (ones.has(f.id) ? s + f.size : s), 0); l = [...l.filter((f) => !ones.has(f.id)), { id: "m" + i, size }]; sent += size; biggest = Math.max(biggest, size); }
        const size = each(i); l.push({ id: "p" + i, size }); own += size; most = Math.max(most, l.length);
      }
      return { times: Math.round(sent / own * 10) / 10 + 1, most, biggest };
    };
    let x = 7; const any = () => { x = (x * 48271) % 2147483647; return 300 + Math.floor(2 ** ((x % 1000) / 80)); };
    const sized = (l) => small(l.map((size, i) => ({ id: String(i), size }))).length;
    ok(sized([548, 548, 548, 548, 1226, 1226, 1226, 1226]) === 8 && sized([500, 500, 500, 500, 2100, 2100, 2100, 2100]) === 0 && sized([10, 548, 548, 548, 548, 1226, 1226, 1226, 1226, 9000]) === 9 && sized(Array(7).fill(500)) === 0, "eight index files within a fourfold are made one, with all smaller ones, wherever that fourfold begins");
    const all = [pushes([], 1000), pushes([], 10000), pushes([4e6], 10000), pushes(Array(100).fill(4e6), 10000), pushes([], 10000, any), pushes(Array(60).fill(1e6), 10000)];
    // (the last: 60 MB that are there in 60 files, each sent again once, beside 9 MB of new ones)
    ok(all.every((r, i) => r.times < (i < 5 ? 8 : 20) && r.biggest <= INDEX.max && r.most < 150) && all[1].most < 40, "1,000 and 10,000 pushes: each change's index entries sent a few times in all, in a big volume too, and never many files: " + JSON.stringify(all));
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

  // ---- no room in Cloud (cloud-limits.ts): what only deletes files goes up all the same, what others sent comes, the rest waits
  {
    const base = memClient(), v = await VolumeSync.create(base, mockCore, pass), fa = memFiles(), fb = memFiles(), asked = [];
    let full = null, stored = 0;
    const client = { ...base, async push(vid, on, o = {}) {
      asked.push(o);
      if (full && !o.deletes) throw Object.assign(new CloudError(full.what === "stored" ? 507 : 429, "full", "no room"), { full });
      return { ...(await base.push(vid, on)), stored, stored_max: 1000 };
    } };
    const open = async (files, device, c) => new VolumeSync(files, { vid: v, client: c, repo: await VolumeSync.open(c, mockCore, v, pass), device, store: memStore() });
    const sa = await open(fa, "dev-a", client), sb = await open(fb, "dev-b", base);
    for (const n of ["kept", "gone", "moved"]) fa.put(n, n);
    const first = await sa.sync();
    ok(first.state === "idle" && asked.length === 1 && asked[0].bytes > 0 && !asked[0].deletes && first.stored?.max === 1000 && first.stored.used === asked[0].bytes, "a push says how much it is, and is told what is stored: " + JSON.stringify([asked, first.stored]));
    await sb.sync();
    fb.put("theirs", "from b"); await sb.sync();
    full = { what: "stored", used: 1000, max: 50e9 };
    fa.del("gone"); fa.del("moved"); fa.put("moved-to", "moved"); fa.put("new.md", "new"); fa.put("kept", "changed");
    const r = await sa.sync();
    await sb.sync();
    ok(r.state === "error" && r.full && /50 GB/.test(r.message) && /Nothing was lost/.test(r.message) && fa.text("theirs") === "from b", "no room: said, and what another device sent is here: " + JSON.stringify([r, fa.names()]));
    ok(fb.names() === "kept,moved,theirs" && fb.text("kept") === "kept", "…the file deleted is deleted there; one that has another name now stays until that can go up; nothing else went: " + fb.names());
    ok(asked.at(-1).deletes === true && (await sa.pending()).count === 4, "…the rest waits: " + JSON.stringify(await sa.pending()));
    const again = await sa.sync();
    ok(again.state === "error" && again.full && asked.at(-1).deletes === undefined, "…nothing to delete any more: no push but the one refused");
    full = { what: "day", used: 1, max: 20e9, again_ms: 3 * 3600_000 - 5 };
    ok(/20 GB/.test((await sa.sync()).message) && /in 3 hours/.test((await sa.sync()).message), "a day's limit: said, and when it goes on");
    full = null;
    const then = await sa.sync(); await sb.sync();
    ok(then.state === "idle" && !then.full && fb.names() === "kept,moved-to,new.md,theirs" && fb.text("kept") === "changed", "…and with room again all of it goes up: " + fb.names());
    // (renamed and changed since: which one it was isn't known, so none of its kind goes; and of two alike, one renamed, one stays: the first by name, for nothing here says which it was)
    fa.put("a.txt", "a"); fa.put("b.md", "b"); fa.put("t1", "twin"); fa.put("t2", "twin"); await sa.sync();
    full = { what: "stored", used: 1000, max: 50e9 };
    fa.del("a.txt"); fa.put("a2.txt", "a, and more"); fa.del("b.md"); fa.del("t1"); fa.del("t2"); fa.put("t3", "twin");
    const some = await sa.sync(); await sb.sync();
    ok(some.full && fb.text("a.txt") === "a" && !fb.names().includes("b.md") && fb.text("t1") === "twin" && fb.text("t2") === undefined, "no room, a file renamed and changed: it stays there under its old name, and of two alike the first by name: " + fb.names());
    full = null; await sa.sync(); await sb.sync();
    ok(fb.names() === fa.names() && fb.text("a2.txt") === "a, and more" && fb.text("t3") === "twin", "…until there is room: " + fb.names());
    // (what couldn't be uploaded isn't stored)
    stored = 100; const put = client.putObject;
    fa.put("big", "x".repeat(700)); client.putObject = async () => { throw new Error("the line is cut"); };
    const cut = await sa.sync(); fa.del("big"); client.putObject = put;
    const quiet = await sa.sync();
    ok(cut.state === "error" && quiet.state === "idle" && quiet.stored?.used === 100, "an upload that failed isn't counted as stored: " + JSON.stringify([cut, quiet.stored]));
    // (nor is there room for a deletion)
    const all = { ...client, async push() { throw Object.assign(new CloudError(507, "full", "no room"), { full: { what: "stored", used: 55e9, max: 50e9 } }); } };
    const fc = memFiles(), sc = await open(fc, "dev-c", all); await sc.sync();
    fc.del("kept");
    const none = await sc.sync();
    ok(none.full && /What you delete here isn't deleted in Cloud either/.test(none.message) && !/is deleted in Cloud too/.test(none.message) && /What you delete is deleted in Cloud too/.test(some.message), "no room for a deletion either: said: " + JSON.stringify([none, some.message]));
  }

  // ---- an index file, or a snapshot, that came broken once: that look ends in an error, the next one asks again
  for (const kind of ["index", "snapshots"]) for (const [what, broken] of [["cut short", (b) => b.slice(0, -1)], ["changed", (b) => { const x = b.slice(); x[x.length >> 1] ^= 1; return x; }]]) {
    const base = memClient(), v = await VolumeSync.create(base, mockCore, pass), fa = memFiles(), fb = memFiles();
    const open = async (files, device, client) => new VolumeSync(files, { vid: v, client, repo: await VolumeSync.open(client, mockCore, v, pass), device, store: memStore() });
    fa.put("a", "a");
    await (await open(fa, "dev-a", base)).sync();
    const asked = [], client = { ...base, async read(vid, k, ...x) { const b = await base.read(vid, k, ...x); if (k !== kind) return b; asked.push(k); return asked.length === 1 ? broken(b) : b; } };
    const sb = await open(fb, "dev-b", client), first = await sb.sync(), none = fb.names(), then = await sb.sync(), n = asked.length;
    await sb.sync();
    ok(first.state === "error" && none === "" && then.state === "idle" && fb.text("a") === "a" && n === 2 && asked.length === 2, `${kind}: one that came ${what} is asked for again at the next look, and kept once it is whole: ` + JSON.stringify([first, then, n, asked.length]));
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
    fa.put("ab-good.txt", longText("old"));
    fa.put("bad.txt", "old");
    fa.put("aa-gone.txt", "removed on a later");
    await sa.sync();
    await sb.sync();
    ok(fb.text("aa-gone.txt") === "removed on a later", "(b has the file a will remove)");
    const baseBefore = storeB.get(`sagebrush-cloud-volume:${va}:dev-b`);
    const before = new Set((await bucket.list({ prefix: `v/${va}/data/` })).objects.map((o) => o.key));
    fa.put("ab-good.txt", longText("verified"));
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
      ok(fb.text("ab-good.txt") === longText("verified") && fb.text("bad.txt") === "old", "only the edit whose pack verified was applied");
      ok(rb.state === "idle" && /CorruptBlob/.test(rb.trouble?.["bad.txt"]) && Object.keys(rb.trouble).length === 1 && fb.text("aa-gone.txt") === "removed on a later" && fb.trash.length === 0 && rb.deletions === 1 && JSON.parse(baseBefore).files["bad.txt"] === JSON.parse(storeB.get(`sagebrush-cloud-volume:${va}:dev-b`)).files["bad.txt"],
        `pull ${i}, one file's contents damaged there: said of that one, the rest goes on (but the deletion waits), the record has it as it was: ` + JSON.stringify(rb) + " " + fb.names());
    }
  }

  // ---- …and one whose pack came broken once: asked for again, in the same sync
  for (const [what, broken] of [["cut short", (b) => b.slice(0, -1)], ["changed", (b) => { const x = b.slice(); x[x.length >> 1] ^= 1; return x; }]]) {
    const base = memClient(), v = await VolumeSync.create(base, mockCore, pass), fa = memFiles(), fb = memFiles(), first = new Set();
    const sa = new VolumeSync(fa, { vid: v, client: base, repo: await VolumeSync.open(base, mockCore, v, pass), device: "dev-a", store: memStore() });
    for (const n of ["a", "b", "c"]) { fa.put(n, n); await sa.sync(); }
    const asked = [], client = { ...base, async read(vid, kind, id, range) {
      const b = await base.read(vid, kind, id, range);
      if (kind === "data") asked.push(id);
      if (kind !== "data" || first.size === 2 || first.has(id)) return b;
      first.add(id);
      return first.size === 2 ? broken(b) : b;
    } };
    const r = await new VolumeSync(fb, { vid: v, client, repo: await VolumeSync.open(base, mockCore, v, pass), device: "dev-b", store: memStore() }).sync();
    ok(r.state === "idle" && fb.names() === "a,b,c" && fb.text("b") === "b" && asked.length > new Set(asked).size, `a pack that came ${what} the first time is asked for again: ` + JSON.stringify([r.state, fb.names(), asked.length]));
  }

  // ---- a local edit landing during a pull, at the exact step named: never written over, never in Trash. `a` is the
  // other device; `b` is the one pulling, over each kind of folder
  // (`clients`: other than the server's, as both of one in memory)
  const pair = async (folder, { clients: [c1, c2] = [client1, client2], ...o } = {}) => {
    const v = await VolumeSync.create(c1, mockCore, pass);
    const a = memFiles(), b = FOLDERS[folder]();
    const sa = new VolumeSync(a, { vid: v, client: c1, repo: await VolumeSync.open(c1, mockCore, v, pass), device: "dev-a", store: memStore() });
    const repo = await VolumeSync.open(c2, mockCore, v, pass), store = memStore();
    // (b's page: opened once, and again on the same folder and store: a reload, or a second tab)
    const open = (more = {}) => new VolumeSync(b.sync, { vid: v, client: c2, repo, device: "dev-b", store, ...o, ...more });
    const sb = open();
    return { v, a, b, sa, sb, repo, client: c2, store: o.store ?? store, open, gen: async () => (await c1.head(v)).generation };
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
    ok(s.state === "idle" && /kept changing/.test(s.trouble?.x) && d.b.text("x") === "typed " + (n - 1) && d.a.text("x") !== undefined, folder + ": a file changing at every try: left out, and said, the last edit kept: " + JSON.stringify({ s, n }));
    s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text("x") === "one" && d.b.text(COPY) === "typed " + (n - 1), folder + ": …and the next sync finishes: " + d.b.names());
  }

  // ---- an older snapshot under a newer number, or the same one: nothing here is undone. And a later commit by a device
  // whose clock is behind is a later one
  for (const more of [0, 1, 5]) {
    const mem = memClient(), old = { ...mem }, d = await pair("memory", { clients: [mem, old] }), key = `sagebrush-cloud-volume:${d.v}:dev-b`;
    d.a.put("x", "one");
    await d.sa.sync();
    const first = await mem.head();
    d.a.put("x", "two");
    d.a.put("y", "new");
    await d.sa.sync();
    await d.sb.sync();
    const now = await mem.head(), base = d.store.get(key);
    ok(d.b.text("x") === "two" && d.b.text("y") === "new" && now.generation === 2, "(b has both commits)");
    old.head = async () => ({ ...first, generation: now.generation + more });
    for (const sync of [d.sb, d.open()]) {
      const s = await sync.sync();
      ok(s.state === "error" && /older version/.test(s.message) && d.b.text("x") === "two" && d.b.text("y") === "new" && d.b.names() === "x,y" && d.b.trash.length === 0 && d.store.get(key) === base,
        `the first commit again, as number ${now.generation + more}: an error, and nothing here changed: ` + JSON.stringify(s) + " " + d.b.names());
    }
    old.head = mem.head;
    d.a.put("x", "three");
    await d.sa.sync();
    const s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text("x") === "three", "and with the right one again, in sync: " + JSON.stringify(s));
  }
  // (…nor on a device that let go of its copies since (`forget`), once or twice, whatever it still has here: files, only a
  //  removal to send, or nothing. Nor is a volume with nothing in it taken for what it had)
  for (const [has, wiped, left] of [["files", [], "x,y,z"], ["only a removal to send", ["x", "y", "z"], ""], ["nothing", ["x", "y", "z", "r"], ""]]) for (const times of [1, 2]) {
    const mem = memClient(), old = { ...mem }, d = await pair("memory", { clients: [mem, old] }), key = `sagebrush-cloud-volume:${d.v}:dev-b`;
    d.a.put("x", "one");
    d.a.put("r", "one");
    d.a.put("z", "z");
    await d.sa.sync();
    const first = await mem.head();
    d.a.put("x", "two");
    d.a.put("r", "two");
    d.a.put("y", "new");
    await d.sa.sync();
    await d.sb.sync();
    const all = d.sb.agreed().files, now = await mem.head(), gone = has !== "nothing";
    if (gone) d.b.del("r");
    for (let i = 0; i < times; i++) await d.open().forget(new Map(i ? [] : wiped.map((p) => [p, all[p]])));
    for (const p of wiped) d.b.del(p);
    const base = d.store.get(key), trash = d.b.trash.length;
    for (const [what, head] of [["the first commit again", { ...first, generation: now.generation + 1 }], ["one with nothing in it", { ...first, generation: 0, snapshot: null, index: [] }]]) {
      old.head = async () => head;
      for (const sync of [d.open(), d.open()]) {
        const s = await sync.sync();
        ok(s.state === "error" && /older version/.test(s.message) && d.b.names() === left && (left === "" || (d.b.text("x") === "two" && d.b.text("y") === "new")) && d.b.trash.length === trash && d.store.get(key) === base && (await mem.head()).generation === now.generation,
          `copies let go of (${times}), ${has} left here, and HEAD is ${what}: an error, nothing changed here or there, and the record as it was: ` + JSON.stringify(s) + " " + d.b.names());
      }
    }
    // (the right one again, or a later one)
    old.head = mem.head;
    if (times === 2) { d.a.put("z", "later"); await d.sa.sync(); }
    const s = await d.open().sync();
    await d.sa.sync();
    ok(s.state === "idle" && d.b.names() === (gone ? "x,y,z" : "r,x,y,z") && d.a.names() === d.b.names() && d.b.text("x") === "two" && d.b.text("y") === "new" && d.b.text("z") === (times === 2 ? "later" : "z") && !("seen" in JSON.parse(d.store.get(key))),
      `…and with the right one, in sync, ${gone ? "the removal sent" : "all of it here again"}: ` + JSON.stringify(s) + " " + d.a.names() + " " + d.b.names());
  }
  for (const clock of ["behind", "behind, as an older version commits"]) {
    const mem = memClient(), d = await pair("memory", { clients: [mem, mem] });
    const repo = await VolumeSync.open(mem, mockCore, d.v, pass), edit = repo.edit.bind(repo), times = [];
    repo.edit = async (on, batch, fetch, o) => {
      const time_ms = clock === "behind" ? o.time_ms : 1000;
      times.push([on?.time_ms ?? -1, time_ms]);
      return await edit(on, batch, fetch, { ...o, time_ms });
    };
    const c = memFiles(), sc = new VolumeSync(c, { vid: d.v, client: mem, repo, device: "dev-c", store: memStore(), now: () => 1000 });
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    await sc.sync();
    for (const text of ["two", "three"]) {
      c.put("x", text);
      await sc.sync();
    }
    const s = await d.sb.sync();
    ok(s.state === "idle" && s.generation === 3 && d.b.text("x") === "three", `two commits by a device whose clock is ${clock}: taken: ` + JSON.stringify(s));
    if (clock === "behind") ok(times.length === 2 && times.every(([on, t]) => t > on), "each commit's time is later than that of the one it's made on: " + JSON.stringify(times));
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
    // (an update while the download is pending, then a removal before it arrives)
    {
      const d = await pair("workspace"), at = "/drive/p";
      d.a.put("p", "one");
      await d.sa.sync();
      await d.sb.sync();
      const { sha256: _, ...here } = d.b.ws.entries.get(at);
      d.b.ws.entries.set(at, { ...here, remote: true });
      d.a.put("p", "two");
      await d.sa.sync();
      await d.sb.sync();
      d.a.del("p");
      await d.sa.sync();
      d.b.ws.entries.set(at, here);
      const s = await d.open().sync();
      await d.sa.sync();
      ok(s.state === "idle" && s.generation === 3 && d.a.names() === "" && d.b.names() === "" && d.b.trashed("p").join() === "one",
        "…updated and then removed while downloading: on reopening, the old version goes to Trash", { s, a: d.a.names(), b: d.b.names() });
    }
    // (…its last change here one that failed, so that it may be either of two: to Trash whichever comes)
    for (const made of [false, true]) {
      const d = await pair("workspace"), f = d.b.sync, write = f.write, at = "/drive/p";
      d.a.put("p", "one");
      await d.sa.sync();
      await d.sb.sync();
      d.a.put("p", "two");
      await d.sa.sync();
      f.write = async (...args) => { f.write = write; if (made) await write(...args); throw new DOMException("the disk failed", "AbortError"); };
      const first = await d.sb.sync(), { sha256: _, ...here } = d.b.ws.entries.get(at);
      d.b.ws.entries.set(at, { ...here, remote: true });
      d.a.del("p");
      await d.sa.sync();
      const waited = await d.sb.sync();
      d.b.ws.entries.set(at, here);
      const s = await d.sb.sync();
      ok(first.state === "error" && waited.state === "idle" && s.state === "idle" && s.generation === 3 && d.b.names() === "" && d.b.trashed("p").join() === (made ? "two" : "one"), `…after a write that ${made ? "was" : "wasn't"} made and failed: to Trash: ` + JSON.stringify({ first, waited, s, b: d.b.names() }));
    }
    // (nothing owed any more: the same bytes made here later are a new file)
    d = await removed(({ b }) => b.del("p"));
    d.b.put("p", "unchanged");
    const s = await d.sb.sync();
    ok(d.waited && s.generation === 3 && d.b.text("p") === "unchanged", "…deleted here meanwhile, then made again with the same bytes: a new file, pushed: " + JSON.stringify(s));
  }

  // ---- a removal of the volume's cut off here (the page closed), and the file put back since, with the same bytes: it is the
  // person's, and stays, here and there. One nobody touched goes, on the next sync
  {
    const pass = "correct horse battery staple";
    /** what went wrong with `Sync`, by row */
    const putBack = async (Sync, Rows) => {
      const wrong = [], again = (ws) => ws.putFile("/drive/x", enc.encode("one"));
      for (const [what, { there = (o) => o.del("x"), at = "after", then, late, lateAt, lost, clear, old, here, more, newer, only = /./, want }] of Object.entries({
        "put back from Trash": { then: (ws) => ws.restore("/drive/x"), want: "x=one" },
        "moved here from where it had been moved to": { there: (o) => { o.del("x"); o.put("d/x", "one"); }, then: (ws) => ws.move("/drive/d/x", "/drive/x"), want: "x=one" },
        "in its folder, moved back with it": { there: (o) => { o.del("f/y"); o.put("d/y", "two"); }, here: "f/y", then: (ws) => { ws.entries.delete("/drive/f"); ws.move("/drive/d", "/drive/f"); }, want: "f/y=two,x=one" },
        "in Trash with its folder, put back with it": { there: (o) => o.del("f/y"), here: "f/y", then: (ws) => ws.restore(ws.entries.has("/drive/f") ? "/drive/f/y" : "/drive/f"), want: "f/y=two,x=one" },
        "in its folder, which wasn't touched": { there: (o) => o.del("f/y"), here: "f/y", at: "before", want: "x=one" },
        "made anew by a program": { then: (ws) => ws.putFile("/drive/x", enc.encode("one")), want: "x=one" },
        "not touched, the page closed just before it went": { at: "before", want: "" },
        "written by a program, the page closed just before it went": { at: "before", then: (ws) => ws.putFile("/drive/x", enc.encode("one")), want: "x=one" },
        "not touched, by a version that didn't write down which file it meant": { at: "before", old: true, want: "x=one" },
        "put back from Trash, removed by such a version": { old: true, then: (ws) => ws.restore("/drive/x"), want: "x=one" },
        "written by a program as the sync is about to remove it": { at: "never", late: again, want: "x=one" },
        "…as the next sync is": { at: "before", late: again, want: "x=one" },
        "…with another file of its folder": { there: (o) => { o.del("x"); o.del("f/y"); o.del("f/x"); }, here: "f/x", more: "f/y", at: "before", late: (ws) => ws.putFile("/drive/f/x", enc.encode("two")), want: "f/x=two" },
        "…with another file of its folder, in the way of a file there": { there: (o) => { o.del("x"); o.del("f/y"); o.del("f/x"); o.put("f", "new"); }, here: "f/x", more: "f/y", at: "before", late: (ws) => ws.putFile("/drive/f/x", enc.encode("two")), want: "f (conflict, dev-a)/x=two,f=new" },
        "…in the way of a folder there": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, at: "before", late: again, want: "x (conflict, dev-a)=one,x/y=new" },
        "…in the way of a folder there, and before it is looked at once more": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, at: "before", late: again, lateAt: "sha", want: "x (conflict, dev-a)=one,x/y=new" },
        "…in the way of a folder there, the first time": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, at: "never", late: again, want: "x (conflict, dev-a)=one,x/y=new" },
        "…and that sync doesn't reach Cloud": { at: "before", late: again, lost: "push", want: "x=one" },
        "…with another file of its folder, in the way of a file there, and that sync is cut short": { there: (o) => { o.del("x"); o.del("f/y"); o.del("f/x"); o.put("f", "new"); }, here: "f/x", more: "f/y", only: /My/, at: "never", late: (ws) => ws.putFile("/drive/f/y", enc.encode("two")), lost: "remove", want: "f (conflict, dev-a)/y=two,f=new" },
        "in the way of a folder there, and put back from Trash as the next sync makes that": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, late: (ws) => ws.restore("/drive/x"), lateAt: "write", want: "x (conflict, dev-a)=one,x/y=new" },
        "put back from Trash as the next sync brings a newer one": { there: (o) => { o.del("x"); }, newer: (o) => o.put("x", "newer"), late: (ws) => ws.restore("/drive/x"), lateAt: "sha", want: "x (conflict, dev-a)=one,x=newer" },
        "written by a program as the next sync writes a newer one over it": { newer: (o) => o.put("x", "newer"), at: "before", late: again, lateAt: "write", want: "x (conflict, dev-a)=one,x=newer" },
        "a notebook, saved as it was as the next sync writes a newer one over it": { there: (o) => o.del("n.ipynb"), here: "n.ipynb", only: /My/, newer: (o) => o.put("n.ipynb", ipynbOf("newer")), at: "before", late: (ws) => { ws.entries.get("/drive/n.ipynb").rev++; }, lateAt: "write", want: "n (conflict, dev-a).ipynb=two,n.ipynb=newer,x=one" },
        "not touched, and a newer one there": { newer: (o) => o.put("x", "newer"), at: "before", want: "x=newer" },
        "a notebook, not touched": { there: (o) => o.del("n.ipynb"), here: "n.ipynb", only: /My/, at: "before", want: "x=one" },
        "a notebook, saved as it was": { there: (o) => o.del("n.ipynb"), here: "n.ipynb", only: /My/, at: "before", then: (ws) => { ws.entries.get("/drive/n.ipynb").rev++; }, want: "n.ipynb=two,x=one" },
        "in the folder that is synced, put back with it": { only: /a folder/, at: "before", then: (ws) => { ws.move("/drive", "/away"); ws.move("/away", "/drive"); }, want: "x=one" },
        "put back, and this browser's copies deleted": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, only: /My/, then: (ws) => ws.restore("/drive/x"), clear: true, want: "x (conflict, dev-a)=one,x/y=new" },
        "put back as the sync makes that, which is cut short as it moves it aside, and what this browser knows of its copies let go": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, at: "never", late: (ws) => ws.restore("/drive/x"), lateAt: "write", lost: "rename", clear: "none", want: "x (conflict, dev-a)=one,x/y=new" },
        "put back, and what this browser knows of its copies let go": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, then: (ws) => ws.restore("/drive/x"), clear: "none", want: "x (conflict, dev-a)=one,x/y=new" },
        "not touched, and this browser's copies deleted": { only: /My/, at: "before", clear: true, want: "" },
        "in the way of a folder there, and put back from Trash": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, then: (ws) => ws.restore("/drive/x"), want: "x (conflict, dev-a)=one,x/y=new" },
        "in the way of a folder there, and not touched": { there: (o) => { o.del("x"); o.put("x/y", "new"); }, at: "before", want: "x/y=new" },
      })) for (const kind of ["a folder", "My files", "My files, a row a file"]) {
        if (!only.test(kind)) continue;
        const idb = kind === "My files, a row a file" && fakeIndexedDB(), record = (key) => new Rows(key, null, idb.page());
        const client = memClient(), vid = await Sync.create(client, mockCore, pass), repo = await Sync.open(client, mockCore, vid, pass), store = memStore(), ws = memWorkspace(), root = ws.folder("/drive"), other = memFiles();
        const files = kind === "a folder" ? workspaceFiles(ws, root) : mineIn(ws, { scope: vid, store });
        const open = () => new Sync(files, { vid, client, repo, device: "dev-a", store, ...(idb ? { record } : {}) }), sb = new Sync(other, { vid, client, repo, device: "dev-b", store: memStore() }), gone = here ?? "x";
        const is = (f) => [...f].map(([p, b]) => p + "=" + saysIn(p, b)).sort().join(), mine = () => is([...ws.entries.values()].filter((e) => e.kind !== "folder").map((e) => [e.path.slice(7), e.bytes]));
        await ws.putFile("/drive/x", enc.encode("one"));
        for (const p of [here, more]) if (p) await ws.putFile("/drive/" + p, enc.encode(p.endsWith(".ipynb") ? bookOf("two") : "two"));
        await open().sync(), await sb.sync();
        there(other), await sb.sync();
        const { remove, removeFolder, sha, write, rename } = files, { push } = client;
        let first = null;
        const cutAt = (f, is, then) => f && (async (...a) => (is(...a) ? then(() => f(...a)) : f(...a)));
        const atRemoval = (then) => { files.remove = cutAt(remove, (p) => p === gone, then); files.removeFolder = cutAt(removeFolder, (d, all) => all.has(gone), then); };
        const asIs = () => { files.remove = remove, files.removeFolder = removeFolder, files.sha = sha, files.write = write, files.rename = rename, client.push = push; };
        if (at !== "never") {
          await new Promise((cut) => { atRemoval(async (f) => { if (at === "after") await f(); cut(); return new Promise(() => {}); }); first = open(); void first.sync(); });
          asIs();
        }
        if (old && idb) { const k = record(first.baseKey()); await k.fresh(), k.write(":taking", ""), await k.kept(); } else if (old) store.set(first.baseKey() + ":taking", "");
        await then?.(ws);
        if (newer) newer(other), await sb.sync();
        let over = () => {};
        const cutShort = new Promise((r) => { over = r; }), stop = () => { over(); return new Promise(() => {}); };
        const waiting = await open().pending();
        // (…and just as the sync goes to remove it, having looked at it)
        const now = async (f) => {
          asIs();
          await late(ws);
          if (lost === "remove") files.remove = async (...a) => { const r = await remove(...a); return r ? stop() : r; };
          if (lost === "rename") files.rename = stop;
          if (lost === "push") client.push = async () => { throw new CloudError(503, "unavailable", "not now"); };
          return f();
        };
        if (lateAt) files[lateAt] = cutAt(files[lateAt], (p) => p === gone || p === "x/y", now); else if (late) atRemoval(now);
        if (lost) await Promise.race([open().sync(), cutShort]), asIs();
        if (clear) {
          const s = open(), all = clear === "none" ? new Map() : new Map(Object.entries((await s.fresh(), s.agreed().files)));
          const go = (await s.forget(all)) ?? all;
          if (clear !== "none") await files.wipe(go);
        }
        const s = await open().sync(), t = await sb.sync(), u = await open().sync(), kept = idb && record(open().baseKey()), last = (await (kept && kept.fresh()), kept ? kept.text(":taking") : store.get(open().baseKey() + ":taking"));
        const says = { here: mine(), there: is(other.files), states: [s.state, t.state, u.state].join(), counted: waiting.count > 0, left: last };
        if (JSON.stringify(says) !== JSON.stringify({ here: want, there: want, states: "idle,idle,idle", counted: !late && want.includes(gone === "x" ? "=one" : gone + "=two"), left: "{}" })) wrong.push(`${what} (${kind}): ${JSON.stringify(says)}`);
      }
      return wrong;
    };
    const wrong = await putBack(VolumeSync, RecordStore);
    ok(wrong.length === 0, "a file a sync was removing as it was cut off: " + wrong.join("\n  "));
    // (and each of these faults is found)
    for (const [what, find, put] of [
      ["the same bytes put back are taken for the file it was", "is === noted.get(p)", "true"],
      ["one that can't be told is taken for the file it was", "is === noted.get(p)", "is === (noted.get(p) ?? is)"],
      ["one in a folder's way isn't written down", "await take([p]);", ""],
      ["written as it is about to go, it goes", "meant.get(p) ?? \"\"", "void 0"],
      ["one there by now is written down in place of the one it was", "meant.get(p) ?? (back.has(p)", "(back.has(p)"],
      ["one that stayed is the sync's own", "journal.settle(p, were.get(p), []);", "journal.settle(p, were.get(p));"],
      ["…in a folder that was to go whole", "|| stayed(ps)", ""],
      ["one put back in the middle of a sync is the one it was", "for (const q of (await this.putBack(found, base, journal.did, said)).back)", "for (const q of [])"],
      ["…as a newer one is about to take its place", "if (now !== null && (meant.has(p) || !local.has(p)))", "if (false)"],
      ["…as a newer one is written over it", "now === null ? undefined : meant.get(p)", "undefined"],
      ["one that a sync had begun to move aside is forgotten as this browser's copies go", "known(p).every((x) => x === null)", "back.has(p)"],
      ["what is put back isn't said as this browser's copies go", "local.get(p) === sha && known(p).includes(sha)", "true"],
    ]) {
      ok(source.split(find).length === 2, "one place to plant: " + what);
      const { VolumeSync: Sync, RecordStore: Rows } = await import("data:text/javascript," + encodeURIComponent(source.replace(find, () => put)));
      ok((await putBack(Sync, Rows)).length > wrong.length, "planted, and not found: " + what);
    }
    // (no room to write it down: nothing is removed, and it's said)
    for (const rows of [false, true]) {
      let none = false;
      const client = memClient(), vid = await VolumeSync.create(client, mockCore, pass), repo = await VolumeSync.open(client, mockCore, vid, pass), store = memStore(), { set } = store, idb = fakeIndexedDB({ full: () => none }), ws = memWorkspace(), files = workspaceFiles(ws, ws.folder("/drive")), other = memFiles();
      const sa = new VolumeSync(files, { vid, client, repo, device: "dev-a", store, ...(rows ? { record: (key) => new RecordStore(key, null, idb.page()) } : {}) }), sb = new VolumeSync(other, { vid, client, repo, device: "dev-b", store: memStore() });
      await ws.putFile("/drive/x", enc.encode("one"));
      await sa.sync(), await sb.sync(), other.del("x"), await sb.sync();
      store.set = (k, v) => { if (k.endsWith(":taking") && v) throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); set(k, v); };
      none = true;
      const full = await sa.sync(), kept = ws.entries.has("/drive/x");
      store.set = set, none = false;
      const s = await sa.sync();
      ok(full.state === "error" && kept && s.state === "idle" && !ws.entries.has("/drive/x") && other.names() === "", "no room to write down what is to be removed: it stays until there is: " + JSON.stringify({ full, kept, s }));
    }
    // (…the same page trying again, in a browser where nothing was ever written down of it)
    {
      let none = false;
      const says = await withStorage(() => none, async (kept) => {
        const client = memClient(), vid = await VolumeSync.create(client, mockCore, pass), repo = await VolumeSync.open(client, mockCore, vid, pass), ws = memWorkspace(), files = workspaceFiles(ws, ws.folder("/drive")), other = memFiles();
        const sa = new VolumeSync(files, { vid, client, repo, device: "dev-a" }), sb = new VolumeSync(other, { vid, client, repo, device: "dev-b", store: memStore() }), tries = [], look = async () => tries.push((await sa.sync()).state, ws.entries.has("/drive/x"));
        await ws.putFile("/drive/x", enc.encode("one"));
        await sa.sync(), await sb.sync(), other.del("x"), await sb.sync();
        kept.delete(sa.baseKey() + ":taking");
        none = true;
        await look(), await look();
        none = false;
        await look();
        return tries.join();
      });
      ok(says === "error,true,error,true,idle,false", "no room to write down what is to be removed, tried twice: " + says);
    }
    // (…and five where the record is another tab's too, or stays as it was: x, deleted there, is removed here and put back)
    for (const [what, there, cut] of [
      ["another tab removes it, and is closed, as this one asks which file it is", (o) => o.del("x"), true],
      ["another tab removes it, and is closed, as this one lists the files", (o) => o.del("x"), true],
      ["another tab makes way for a folder there, and is closed, as this one asks which file it is", (o) => { o.del("x"); o.put("x/y", "new"); }, true],
      ["…as this one still goes by the volume of before", (o) => { o.del("x"); o.put("x/y", "new"); }, true],
      ["the store keeps the journal as it was", (o) => o.del("x"), false],
    ]) {
      const client = memClient(), vid = await VolumeSync.create(client, mockCore, pass), repo = await VolumeSync.open(client, mockCore, vid, pass), ws = memWorkspace(), root = ws.folder("/drive"), other = memFiles(), store = memStore(), { set } = store;
      const open = (files = workspaceFiles(ws, root), c = client) => new VolumeSync(files, { vid, client: c, repo, device: "dev-a", store }), sb = new VolumeSync(other, { vid, client, repo, device: "dev-b", store: memStore() });
      const back = () => ws.putFile("/drive/x", enc.encode("one"));
      await back();
      await open().sync(), await sb.sync();
      const before = await client.head(vid);
      there(other), await sb.sync();
      const closes = async () => { const files = workspaceFiles(ws, root), { remove } = files; await new Promise((ok) => { files.remove = async (...a) => { await remove(...a); ok(); return new Promise(() => {}); }; void open(files).sync(); }); await back(); };
      if (!cut) {
        store.set = (k, v) => { if (k.endsWith(":pull") && !ws.entries.has("/drive/x")) throw new Error("full"); set(k, v); };
        await open().sync();
        store.set = set;
        await back();
      } else if (what.startsWith("…")) {
        await closes();
        let asked = 0;
        await open(undefined, { ...client, head: async (v) => (asked++ ? client.head(v) : before) }).sync();
      } else {
        const files = workspaceFiles(ws, root), at = what.endsWith("lists the files") ? "list" : "version", f = files[at];
        let asked = 0;
        files[at] = async (...a) => { if (!asked++) await closes(); return f(...a); };
        await open(files).sync();
      }
      const s = await open().sync(), t = await sb.sync(), u = await open().sync(), here = [...ws.entries.values()].filter((e) => e.kind !== "folder").map((e) => dec.decode(e.bytes)).sort().join(), far = other.paths().map((p) => other.text(p)).sort().join(), want = other.files.has("x/y") ? "new,one" : "one";
      ok(here === want && far === want && [s, t, u].every((r) => r.state === "idle"), `put back, ${what}: ` + JSON.stringify({ here, far, states: [s.state, t.state, u.state] }));
    }
    // (…and one put back that the volume has as it is, by a line of a tab that is closed: the sync comes to rest without another
    //  device, what else is written here goes up, and the file is one like any other from then on)
    for (const line of ['[null,SHA],[null]', '[SHA,null],[null]']) {
      const client = memClient(), vid = await VolumeSync.create(client, mockCore, pass), repo = await VolumeSync.open(client, mockCore, vid, pass), ws = memWorkspace(), files = workspaceFiles(ws, ws.folder("/drive")), other = memFiles(), store = memStore();
      const open = () => new VolumeSync(files, { vid, client, repo, device: "dev-a", store }), sb = new VolumeSync(other, { vid, client, repo, device: "dev-b", store: memStore() }), key = open().baseKey();
      await ws.putFile("/drive/x", enc.encode("one"));
      await open().sync(), await sb.sync();
      store.set(key + ":pull", store.get(key + ":pull").split("\n")[0] + `\n["x",${line.replace("SHA", JSON.stringify(await sha256(enc.encode("one"))))}]\n`);
      store.set(key + ":taking", '{"x":""}');
      await ws.putFile("/drive/y", enc.encode("two"));
      const says = [(await open().sync()).state, (await open().sync()).state, (await sb.sync()).state, other.names()];
      other.del("x"), await sb.sync(), says.push((await open().sync()).state, ws.entries.has("/drive/x"));
      ok(says.join() === "idle,idle,idle,x,y,idle,false", "put back, and in the volume as it is: the sync comes to rest: " + says);
    }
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
      ok(first.state === "idle" && /the disk is full/.test(first.trouble?.[how === "conflict" ? "x" : "z"]) && gone && s.state === "idle" && d.b.text("x") === "one" && d.a.text("x") === "one" && (how === "removal" || d.a.text(COPY) === "edited"),
        folder + ": a pull in which the folder refuses one file after a " + how + ", x back there since: back here: " + JSON.stringify({ first, gone, s, a: d.a.names(), b: d.b.names() }));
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
  for (const folder of Object.keys(FOLDERS)) for (whole of [false, true]) {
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
      e.b.before.write = () => { throw oops("the disk is full"); };
      const s1 = await e.sb.sync();
      e.a.del("m");
      e.a.put("x", "from a");
      await e.sa.sync();
      e.b.before.write = () => { e.b.put("x/late", "typed"); e.b.put("m", "made since"); };
      const s = await e.sb.sync();
      ok(stopped(s1) && s.state === "idle" && e.b.text("m") === "made since" && !e.b.trashed("m").length && e.b.text("m (conflict, dev-b)") === "ours" && e.b.text("x") === "from a", folder + ": a file made during a pull at a name an earlier one had cleared: kept, not in Trash: " + JSON.stringify({ s1, s, b: e.b.names(), trash: e.b.trashed("m") }));
    }
    // (a failed pull had already moved x out of the way; there, x is back since: here too)
    {
      const e = await pair(folder);
      e.a.put("x", "one");
      await e.sa.sync();
      await e.sb.sync();
      e.a.del("x");
      e.a.put("x/y", "new");
      e.a.put("x/z", "new");
      await e.sa.sync();
      e.b.before.write = () => { e.b.before.write = () => { throw oops("the disk is full"); }; };
      const s1 = await e.sb.sync(), partly = e.b.names();
      delete e.b.before.write;
      e.a.del("x/y");
      e.a.del("x/z");
      e.a.put("x", "one");
      await e.sa.sync();
      const s = await e.sb.sync();
      ok(stopped(s1) && partly === "x/y" && s.state === "idle" && s.generation === 3 && e.b.names() === "x" && e.b.text("x") === "one", folder + ": x made way in a pull that failed, and is back there since: back here, its deletion never pushed: " + JSON.stringify({ s1, partly, s, b: e.b.names() }));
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

  // ---- a page closed at any point of a pull, then opened again: what the pull did to the folder is never taken for the
  // person's. a changes everything, b's page closes just before or just after its nth change, a puts everything back
  const rest = async (...syncs) => { let s; for (let i = 0; i < 2; i++) for (const x of syncs) s = await x.sync(); return s; };
  const all = (f) => f.paths().map((p) => p + "=" + f.text(p)).join(" ");
  const never = () => new Promise(() => {});
  for (const folder of Object.keys(FOLDERS)) for (const when of ["before", "after"]) {
    const wrong = [];
    let n = 1, closed = true;
    for (; closed && n < 40; n++) {
      const mem = memClient(), d = await pair(folder, { clients: [mem, mem] }), was = { w: "one", g: "gone later", "d/y": "in a folder", "d/z": "too", f: "a file", x: "one" };
      for (const [p, t] of Object.entries(was)) d.a.put(p, t);
      await d.sa.sync();
      await d.sb.sync();
      const now = { w: "two", d: "a file now", "f/in": "a folder now", x: "two", n: "new" };
      for (const p of d.a.paths()) d.a.del(p);
      for (const [p, t] of Object.entries(now)) d.a.put(p, t);
      await d.sa.sync();
      d.b.put("x", "edited");
      closed = false;
      const kept = {};
      let changes = 0;
      const page = new Promise((close) => {
        for (const m of ["write", "remove", "rename"]) {
          const f = (kept[m] = d.b.sync[m]);
          d.b.sync[m] = async (...args) => {
            const here = ++changes === n;
            if (here && when === "before") { closed = true; close(); return never(); }
            const r = await f(...args);
            if (here) { closed = true; close(); return never(); }
            return r;
          };
        }
      });
      await Promise.race([d.sb.sync(), page]);
      Object.assign(d.b.sync, kept);
      for (const p of d.a.paths()) d.a.del(p);
      for (const [p, t] of Object.entries(was)) d.a.put(p, t);
      await d.sa.sync();
      const s = await rest(d.open(), d.sa);
      // (b's edit under its own name, or as the conflict copy it had become)
      const copy = d.b.text(COPY) !== undefined, want = Object.entries({ ...was, ...(copy ? { [COPY]: "edited" } : { x: "edited" }) }).sort(([p], [q]) => (p < q ? -1 : 1)).map(([p, t]) => p + "=" + t).join(" ");
      if (s.state !== "idle" || all(d.a) !== want || all(d.b) !== want) wrong.push({ n, s, a: all(d.a), b: all(d.b) });
    }
    ok(n > 8 && wrong.length === 0, `${folder}: b's page closed ${when} each of its ${n - 2} changes, a's put back since: as a has it, and b's edit: ` + JSON.stringify(wrong.slice(0, 3)));
  }

  // ---- the same after a change that failed, and through a reload
  for (const folder of Object.keys(FOLDERS)) for (whole of [false, true]) {
    const lost = () => { throw oops("the disk is full"); };
    for (const beside of folder === "workspace" ? ["nothing", "a notebook"] : ["nothing"]) {
      // (a folder made way for a file, and the file couldn't be written)
      const d = await pair(folder);
      d.a.put("d/y", "y");
      await d.sa.sync();
      await d.sb.sync();
      if (beside !== "nothing") d.b.notebook("d/n.ipynb");
      d.a.del("d/y");
      d.a.put("d", "a file now");
      await d.sa.sync();
      d.b.before.write = lost;
      const first = await d.sb.sync();
      delete d.b.before.write;
      d.a.del("d");
      d.a.put("d/y", "y");
      await d.sa.sync();
      const s = await rest(d.open(), d.sa);
      ok(s.state === "idle" && all(d.a) === "d/y=y" && all(d.b) === "d/y=y" && (beside === "nothing" ? stopped(first) : first.name_taken?.join() === "d" && d.b.kind("d/n.ipynb") === "notebook"),
        `${folder}: a folder's file made way for a file that wasn't written, ${beside} beside it, put back there, a reload: back here, never deleted there: ` + JSON.stringify({ first, s, a: all(d.a), b: all(d.b) }));
    }
    // (a folder removed or renamed there: here it goes to Trash whole; not one with anything else in it, and never what was
    //  changed or made in it since. Closed right after it went: nothing of it comes back)
    if (folder !== "workspace") for (const [what, here, want, whole] of [
      ["renamed", null, "e/s/y=y e/x=x k=k", "d"], ["renamed, one file changed here", (b) => b.put("d/x", "mine"), "d/x=mine e/s/y=y e/x=x k=k", "d/s"],
      ["renamed, a file made in it here", (b) => b.put("d/new", "mine"), "d/new=mine e/s/y=y e/x=x k=k", "d/s"], ["renamed, one inside changed here", (b) => b.put("d/s/y", "mine"), "d/s/y=mine e/s/y=y e/x=x k=k", ""],
      ["renamed, one put in it as it goes", "late", "d/new=mine e/s/y=y e/x=x k=k", ""], ["renamed, the page closed as it's gone", "closed", "e/s/y=y e/x=x k=k", "d"] ]) {
      const d = await pair(folder);
      d.a.put("d/x", "x"); d.a.put("d/s/y", "y"); d.a.put("k", "k");
      await d.sa.sync(); await d.sb.sync();
      for (const p of ["d/x", "d/s/y"]) { d.a.put("e" + p.slice(1), d.a.text(p)); d.a.del(p); }
      await d.sa.sync();
      if (typeof here === "function") here(d.b);
      const f = d.b.sync, go = f.removeFolder;
      let first = null;
      if (typeof here === "string") f.removeFolder = async (...x) => { f.removeFolder = go; if (here === "late") { d.b.put("d/new", "mine"); return go(...x); } await go(...x); first.closed(); return never(); };
      const closed = new Promise((r) => (first = { closed: r }));
      await Promise.race([d.sb.sync(), closed]);
      const s = await rest(d.open(), d.sa);
      ok(s.state === "idle" && s.conflicts.length === 0 && all(d.a) === want && all(d.b) === want && d.b.whole.join() === whole, `${folder}: a folder ${what}: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b), whole: d.b.whole }));
    }
    // (…nor one with a file beside them that only the volume has, for it can't be read here)
    if (folder !== "workspace") {
      const d = await pair(folder), f = d.b.sync, write = f.write;
      f.write = async (p, ...x) => (p === "d/n" ? "unread" : write(p, ...x));
      d.a.put("d/x", "x"); d.a.put("d/n", "not here");
      await d.sa.sync();
      const first = await d.sb.sync();
      d.a.del("d/x");
      await d.sa.sync();
      const s = await d.sb.sync();
      ok(first.unread?.join() === "d/n" && s.unread?.join() === "d/n" && all(d.b) === "" && d.b.whole.length === 0 && all(d.a) === "d/n=not here", `${folder}: a folder's file removed there, one beside it only in the volume: that one goes by itself, not the folder: ` + JSON.stringify({ first, s, a: all(d.a), b: all(d.b), whole: d.b.whole }));
    }
    // (a folder removed there and a file made at its name, or above it: whole all the same, but for what was made or changed
    //  here; closed right after it went, nothing of it is back)
    if (folder !== "workspace") for (const [what, at, here, want, there, whole] of [
      ["at its name", "d", null, "d=file", "d=file", "d"], ["at the name of the one around it", "o", null, "o=file", "o=file", "o"],
      ["at its name, one inside changed here", "d", (b) => b.put("d/s/y", "mine"), "d=file", null, ""], ["at its name, one in it made here", "d", (b) => b.put("d/new", "mine"), "d=file", null, "d/s"],
      ["at its name, one moved out of it here", "d", (b) => (b.put("e", b.text("d/x")), b.del("d/x")), "d=file e=x", "d=file e=x", "d"], ["at its name, one deleted here", "d", (b) => b.del("d/x"), "d=file", "d=file", "d"],
      ["at its name, one in it that can't be read here", "d", "unread", "d=file", "d=file", "d"],
      ["at its name, a folder in it emptied here", "d", (b) => (b.del("d/t/z"), b.empty.add("d/t")), "d=file", "d=file", "d/s"],
      ["at its name, which is too long in Trash", "d", (b) => b.long.add("d"), "d=file", "d=file", "d/s,d/t"],
      ["at the name of the one around it, emptied here but for one", "o", (b) => (b.del("o/d/x"), b.del("o/d/t/z"), b.empty.add("o/d/t")), "o=file", "o=file", "o/d/s"],
      ["at its name, the page closed as it's gone", "d", "closed", "d=file", "d=file", "d"] ]) {
      const d = await pair(folder), o = at === "o" ? "o/d" : "d", { write } = d.b.sync;
      if (here === "unread") { d.b.sync.write = async (p, ...x) => (p === "d/n" ? "unread" : write(p, ...x)); d.a.put("d/n", "not here"); }
      const more = /emptied|too long/.test(what);
      d.a.put(o + "/x", "x"); d.a.put(o + "/s/y", "y"); if (more) { d.a.put(o + "/s/w", "w"); d.a.put(o + "/t/z", "z"); }
      await d.sa.sync(); await d.sb.sync();
      d.a.del(o + "/x"); d.a.del(o + "/s/y"); if (more) { d.a.del(o + "/s/w"); d.a.del(o + "/t/z"); } if (here === "unread") d.a.del("d/n"); d.a.put(at, "file");
      await d.sa.sync();
      if (typeof here === "function") here(d.b);
      const f = d.b.sync, go = f.removeFolder;
      let shut = null;
      const closed = new Promise((r) => (shut = r));
      if (here === "closed") f.removeFolder = async (...x) => { f.removeFolder = go; await go(...x); shut(); return never(); };
      await Promise.race([d.sb.sync(), closed]);
      const s = await rest(d.open(), d.sa), b = all(d.b);
      ok(s.state === "idle" && (there === null ? b.split(" ").includes(want) && b.includes("=mine") : b === want) && all(d.a) === b && d.b.whole.join() === whole, `${folder}: a folder removed there, a file ${what}: ` + JSON.stringify({ s, a: all(d.a), b, whole: d.b.whole }));
    }
    // (a file brought, the next one's bytes unreadable; the first removed there, and a reload)
    const d = await pair(folder), read = d.repo.read;
    d.a.put("p", "one");
    d.a.put("q", "beside it");
    await d.sa.sync();
    d.repo.read = async (snap, path, ...more) => { if (path === "q") throw new Error("the connection was lost"); return read.call(d.repo, snap, path, ...more); };
    const first = await d.sb.sync(), brought = d.b.text("p");
    d.repo.read = read;
    d.a.del("p");
    await d.sa.sync();
    const s = await rest(d.open(), d.sa);
    ok(first.state === "error" && brought === "one" && s.state === "idle" && all(d.a) === "q=beside it" && all(d.b) === "q=beside it", folder + ": a failed pull's file, removed there, then a reload: never published again: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));

    // (the same, and the file it had brought deleted here: it was surely brought, so that is the person's)
    {
      const d = await pair(folder), read = d.repo.read;
      d.a.put("p", "one");
      d.a.put("q", "beside it");
      await d.sa.sync();
      d.repo.read = async (snap, path, ...more) => { if (path === "q") throw new Error("the connection was lost"); return read.call(d.repo, snap, path, ...more); };
      const first = await d.sb.sync(), brought = d.b.text("p");
      d.repo.read = read;
      d.b.del("p");
      const s = await rest(d.open(), d.sa);
      ok(first.state === "error" && brought === "one" && s.state === "idle" && all(d.a) === "q=beside it" && all(d.b) === "q=beside it", folder + ": a failed pull's file, deleted here, then a reload: deleted there: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
    }
    // (a pull that failed at a change, which there was undone since: what the person wrote in that file here stands, for the
    // volume has what was agreed. But deleted here was the version it had brought, and there is another: it comes)
    for (const mine of ["edited", null]) {
      const d = await pair(folder);
      d.a.put("x", "one");
      await d.sa.sync();
      await d.sb.sync();
      d.a.put("x", "two");
      await d.sa.sync();
      const write = d.b.sync.write;
      d.b.sync.write = async (...args) => { d.b.sync.write = write; await write(...args); throw oops("the disk failed"); };
      const first = await d.sb.sync();
      if (mine === null) d.b.del("x"); else d.b.put("x", mine);
      d.a.put("x", "one");
      await d.sa.sync();
      const s = await rest(d.open(), d.sa), want = mine === null ? "x=one" : "x=edited";
      ok(stopped(first) && s.state === "idle" && s.conflicts.length === 0 && all(d.a) === want && all(d.b) === want, `${folder}: a change that failed, undone there, x ${mine ?? "deleted"} here since: ${mine === null ? "the one there now comes" : "that stands"}: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
    }
    // (a store that takes none of a pull's lines, for good: the same tab still knows what it wrote)
    {
      const m = memStore();
      let lines = Infinity;
      const d = await pair(folder, { store: { get: m.get, set: (k, v) => { if (k.endsWith(":pull") && --lines < 0) throw new Error("storage is full"); m.set(k, v); } } }), read = d.repo.read;
      for (const p of ["p", "w", "z"]) d.a.put(p, longText("one"));
      await d.sa.sync();
      await d.sb.sync();
      for (const p of ["p", "w", "z"]) d.a.put(p, longText("two"));
      await d.sa.sync();
      lines = 0;
      d.repo.read = async (snap, path, ...more) => { if (path === "z") throw new Error("the connection was lost"); return read.call(d.repo, snap, path, ...more); };
      const first = await d.sb.sync(), brought = all(d.b);
      d.repo.read = read;
      for (const p of ["p", "w", "z"]) d.a.put(p, longText("one"));
      await d.sa.sync();
      const s = await rest(d.sb, d.sa);
      ok(first.state === "error" && brought === ["p=two", "w=two", "z=one"].map((x) => x.replace("=", "=" + longText(""))).join(" ") && s.state === "idle" && s.conflicts.length === 0 && ["p", "w", "z"].every((p) => d.a.text(p) === longText("one") && d.b.text(p) === longText("one")), folder + ": a journal cut short, all put back there: back here: " + JSON.stringify({ first, brought, s, a: all(d.a), b: all(d.b) }));
    }

    // (what the sync can't note down first, it doesn't remove; a write it still makes. A removal is noted in the base it
    // keeps, and one that makes way for a file in the journal)
    for (const refuses of ["the base", "the journal"]) {
      const m = memStore();
      let full = false;
      const e = await pair(folder, { store: { get: m.get, set: (k, v) => { if (full && k.endsWith(":pull") === (refuses === "the journal")) throw new Error("storage is full"); m.set(k, v); } } });
      const from = refuses === "the base" ? "g" : "g/y";
      e.a.put(from, "to be removed");
      e.a.put("a", longText("one"));
      await e.sa.sync();
      await e.sb.sync();
      e.a.del(from);
      if (from !== "g") e.a.put("g", "a file now");
      e.a.put("a", longText("two"));
      await e.sa.sync();
      full = true;
      let t = await e.sb.sync();
      ok(t.state === "error" && /full/.test(t.message) && all(e.b) === `a=${longText("two")} ${from}=to be removed`, `${folder}: no room in ${refuses} to note a removal down: not made, and said: ` + JSON.stringify({ t, b: all(e.b) }));
      full = false;
      t = await e.sb.sync();
      ok(t.state === "idle" && all(e.b) === all(e.a), `${folder}: …room again: made: ` + JSON.stringify({ t, b: all(e.b) }));
    }
    // (a file removed there, made again here with the same bytes: a new one, pushed)
    {
      const e = await pair(folder);
      e.a.put("p", "p");
      e.a.put("k", "k");
      await e.sa.sync();
      await e.sb.sync();
      e.a.del("p");
      await e.sa.sync();
      await e.sb.sync();
      e.b.put("p", "p");
      const t = await rest(e.sb, e.sa);
      ok(t.state === "idle" && all(e.a) === "k=k p=p" && all(e.b) === "k=k p=p", `${folder}: a file removed there, made again here the same: pushed: ` + JSON.stringify({ t, a: all(e.a), b: all(e.b) }));
    }
    // (a removal that failed, made by the next sync, the volume where it was; then the file made again here, and that push's
    // reply lost)
    for (const since of ["deleted here", "deleted there", "changed there"]) {
      const e = await pair(folder), remove = e.b.sync.remove;
      e.a.put("p", "v1");
      e.a.put("k", "k");
      await e.sa.sync();
      await e.sb.sync();
      e.a.del("p");
      await e.sa.sync();
      e.b.sync.remove = async () => { e.b.sync.remove = remove; throw oops("the disk failed"); };
      const first = await e.sb.sync(), second = await e.sb.sync(), went = e.b.text("p") === undefined;
      e.b.put("p", "v2");
      client2.commit = async (...args) => { delete client2.commit; await client2.commit(...args); throw new CloudError(503, "unavailable", "the reply was lost"); };
      await e.sb.sync();
      if (since === "deleted here") e.b.del("p");
      else {
        await e.sa.sync();
        if (since === "deleted there") e.a.del("p"); else e.a.put("p", "v3");
        await e.sa.sync();
      }
      const t = await rest(e.open(), e.sa), want = since === "changed there" ? "k=k p=v3" : "k=k";
      ok(stopped(first) && second.state === "idle" && went && t.state === "idle" && t.conflicts.length === 0 && all(e.a) === want && all(e.b) === want, `${folder}: a removal made at the second try, the file made again and its push's reply lost, ${since}: ` + JSON.stringify({ t, a: all(e.a), b: all(e.b) }));
    }
    // (a pull's second removal failed; the first file put back by the person, the same: theirs)
    {
      const e = await pair(folder), remove = e.b.sync.remove;
      for (const p of ["k", "p", "q"]) e.a.put(p, p);
      await e.sa.sync();
      await e.sb.sync();
      for (const p of ["p", "q"]) e.a.del(p);
      await e.sa.sync();
      let n = 0;
      e.b.sync.remove = async (...args) => { if (++n === 2) { e.b.sync.remove = remove; throw oops("the disk failed"); } return remove(...args); };
      const first = await e.sb.sync(), gone = ["p", "q"].find((p) => e.b.text(p) === undefined);
      e.b.put(gone, gone);
      const t = await rest(e.sb, e.sa), want = `k=k ${gone}=${gone}`;
      ok(stopped(first) && gone && t.state === "idle" && all(e.a) === want && all(e.b) === want, `${folder}: a file removed there, put back here before the rest of that pull: pushed: ` + JSON.stringify({ t, a: all(e.a), b: all(e.b) }));
    }
    // (a pull that failed after it wrote p, p removed there since, and that removal failing once: p is still known for the
    // sync's own)
    {
      const e = await pair(folder), remove = e.b.sync.remove, read = e.repo.read;
      e.a.put("p", longText("v1")), e.a.put("q", "first");
      await e.sa.sync();
      await e.sb.sync();
      e.a.put("p", longText("v2"));
      e.a.put("q", "q");
      await e.sa.sync();
      e.repo.read = async (snap, path, ...more) => { if (path === "q") throw new Error("the connection was lost"); return read.call(e.repo, snap, path, ...more); };
      const first = await e.sb.sync(), brought = e.b.text("p");
      e.repo.read = read;
      e.a.del("p");
      await e.sa.sync();
      e.b.sync.remove = async () => { e.b.sync.remove = remove; throw oops("the disk failed"); };
      const second = await e.sb.sync();
      e.a.put("p", "v3");
      await e.sa.sync();
      const t = await rest(e.sb, e.sa);
      ok(stopped(first) && brought === longText("v2") && stopped(second) && t.state === "idle" && t.conflicts.length === 0 && all(e.a) === "p=v3 q=q" && all(e.b) === "p=v3 q=q", `${folder}: an unfinished pull's file, its removal failing, then there again: no conflict copy: ` + JSON.stringify({ t, a: all(e.a), b: all(e.b) }));
    }
    // (a page closed among a pull's removals: the rest are made when it is back, and none is taken for the person's)
    {
      const e = await pair(folder);
      for (const p of ["k", "p", "q", "r"]) e.a.put(p, p);
      await e.sa.sync();
      await e.sb.sync();
      for (const p of ["p", "q", "r"]) e.a.del(p);
      await e.sa.sync();
      const remove = e.b.sync.remove;
      let n = 0;
      await new Promise((close) => { e.b.sync.remove = async (...args) => { if (++n === 2) { close(); return never(); } return remove(...args); }; void e.sb.sync(); });
      e.b.sync.remove = remove;
      const still = e.b.paths().length;
      e.a.put("p", "p");
      await e.sa.sync();
      const t = await rest(e.open(), e.sa);
      ok(still === 3 && t.state === "idle" && t.conflicts.length === 0 && all(e.a) === "k=k p=p" && all(e.b) === "k=k p=p", `${folder}: a page closed among a pull's removals, one put back there since: ` + JSON.stringify({ t, a: all(e.a), b: all(e.b) }));
    }
  }

  // ---- a base an older version kept (no `owed`, no `away`, no journal) still says what was deleted here and there
  {
    const d = await pair("memory");
    for (const p of ["x", "y", "z"]) d.a.put(p, p);
    await d.sa.sync();
    await d.sb.sync();
    const store = memStore(), key = `sagebrush-cloud-volume:${d.v}:dev-b`, { generation, snapshot, files } = JSON.parse(d.store.get(key));
    store.set(key, JSON.stringify({ generation, snapshot, files }));
    d.a.del("x");
    await d.sa.sync();
    d.b.del("y");
    const s = await rest(d.open({ store }), d.sa);
    ok(s.state === "idle" && all(d.a) === "z=z" && all(d.b) === "z=z", "a base kept by an older version: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }

  // ---- a store with room for the base but not for the journal beside it: the base is what's kept
  {
    const m = new Map(), room = 5000;
    const d = await pair("memory", { store: { get: (k) => m.get(k) ?? null, set: (k, v) => { if ([...m].reduce((n, [q, t]) => n + (q === k ? 0 : t.length), v.length) > room) throw new Error("storage is full"); m.set(k, v); } } });
    for (let i = 0; i < 40; i++) d.b.put("file-" + i, "text " + i);
    const s = await d.sb.sync(), size = Math.max(...[...m.values()].map((t) => t.length));
    ok(s.state === "idle" && size > room / 2 && size < room, "a store with room for the base alone: in sync: " + JSON.stringify({ s, size }));
  }

  // ---- a commit that landed, its reply lost: the next sync knows it for this device's own
  for (const folder of Object.keys(FOLDERS)) for (const since of ["nothing", "a commit there", "a reload", "both"]) {
    const lost = async (first, then) => {
      const d = await pair(folder);
      d.a.put("x", "v1");
      d.a.put("k", "k");
      await d.sa.sync();
      await d.sb.sync();
      first(d.b);
      client2.commit = async (...args) => { delete client2.commit; await client2.commit(...args); throw new CloudError(503, "unavailable", "the reply was lost"); };
      const failed = await d.sb.sync(), landed = (await d.gen()) === 2;
      if (since === "a commit there" || since === "both") { d.a.put("m", "m"); await d.sa.sync(); }
      then(d.b);
      const sb = since === "a reload" || since === "both" ? d.open() : d.sb, s = await sb.sync();
      await d.sa.sync();
      const more = since === "a commit there" || since === "both" ? " m=m" : "";
      return { ...d, s, fine: failed.state === "error" && landed && s.state === "idle" && s.conflicts.length === 0, is: (t) => all(d.a) === "k=k" + more + t && all(d.b) === "k=k" + more + t };
    };
    const said = (d) => JSON.stringify({ s: d.s, a: all(d.a), b: all(d.b) });
    let d = await lost((b) => b.put("x", "v2"), (b) => b.put("x", "v1"));
    ok(d.fine && d.is(" x=v1"), `${folder}: a lost reply, then ${since}: an edit put back: put back there: ` + said(d));
    d = await lost((b) => b.put("x", "v2"), (b) => b.put("x", "v3"));
    ok(d.fine && d.is(" x=v3"), `${folder}: a lost reply, then ${since}: edited again: the last edit, no conflict copy: ` + said(d));
    d = await lost((b) => b.put("new", "n"), (b) => b.del("new"));
    ok(d.fine && d.is(" x=v1"), `${folder}: a lost reply, then ${since}: a new file deleted again: gone there: ` + said(d));
    d = await lost((b) => b.del("x"), (b) => b.put("x", "v1"));
    ok(d.fine && d.is(" x=v1"), `${folder}: a lost reply, then ${since}: a deleted file put back: there too: ` + said(d));
  }
  // (…and on a volume's first commit; and a commit still on its way when the next sync starts, landing during that one)
  {
    let d = await pair("memory");
    d.b.put("x", "one");
    client2.commit = async (...args) => { delete client2.commit; await client2.commit(...args); throw new CloudError(503, "unavailable", "the reply was lost"); };
    await d.sb.sync();
    d.b.del("x");
    d.b.put("y", "y");
    let s = await rest(d.sb, d.sa);
    ok(s.state === "idle" && all(d.a) === "y=y" && all(d.b) === "y=y", "a volume's first commit, its reply lost, the file deleted since: gone there: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
    let late = null;
    d = await pair("memory", { hooks: { beforeCommit: async () => { const f = late; late = null; await f?.(); } } });
    d.a.put("x", "v1");
    await d.sa.sync();
    await d.sb.sync();
    d.b.put("x", "v2");
    let land;
    client2.commit = async (...args) => { delete client2.commit; land = () => client2.commit(...args); throw new CloudError(503, "unavailable", "the connection was lost"); };
    await d.sb.sync();
    d.b.put("x", "v3");
    late = () => land();
    s = await d.sb.sync();
    await d.sa.sync();
    ok(land && s.state === "idle" && s.conflicts.length === 0 && all(d.a) === "x=v3" && all(d.b) === "x=v3", "a commit landing during the next sync: no conflict copy: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }

  // (…and one that never landed, the volume on from there and the snapshots in between no longer kept: a sync as any other)
  {
    const d = await pair("memory");
    d.a.put("x", "v1");
    await d.sa.sync();
    await d.sb.sync();
    d.b.put("y", "from b");
    client2.commit = async () => { delete client2.commit; throw new CloudError(503, "unavailable", "never sent"); };
    const base = (await client1.head(d.v)).snapshot, first = await d.sb.sync();
    for (const t of ["v2", "v3", "v4"]) { d.a.put("x", t); await d.sa.sync(); }
    const head = (await client1.head(d.v)).snapshot, snapshot = d.repo.snapshot;
    d.repo.snapshot = async (id, ...more) => { if (id !== base && id !== head) throw new CoreError("MissingBlob", id); return snapshot.call(d.repo, id, ...more); };
    const s = await d.sb.sync();
    d.repo.snapshot = snapshot;
    await d.sa.sync();
    ok(first.state === "error" && s.state === "idle" && all(d.a) === "x=v4 y=from b" && all(d.b) === "x=v4 y=from b", "a commit that never landed, HEAD's ancestors gone: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }

  // (…and one that landed after the page was closed and opened again, its first sync made meanwhile)
  {
    // (`first`: what b does before the commit; then its page is closed, the commit on its way)
    const flying = async (first, more = {}) => {
      const mem = memClient(), slow = { ...mem }, d = await pair("workspace", { clients: [mem, slow] });
      await more.before?.(d);
      first(d.b);
      let land;
      await new Promise((close) => { slow.commit = (...args) => { land = () => mem.commit(...args); close(); return never(); }; void d.sb.sync(); });
      slow.commit = mem.commit;
      return { ...d, land };
    };
    // (its file deleted, and the name taken by a folder with a notebook before the deletion lands)
    let d = await flying((b) => b.del("d"), { before: async (e) => { e.a.put("d", "one"); e.a.put("k", "k"); await e.sa.sync(); await e.sb.sync(); } });
    d.b.notebook("d/n.ipynb");
    const sb = d.open(), taken = await sb.sync();
    await d.land();
    let s = await sb.sync();
    ok(taken.name_taken?.join() === "d" && s.state === "idle" && s.name_taken === undefined, "a deletion that lands late, its name taken here by then: nothing more to say: " + JSON.stringify({ taken, s }));
    d.b.del("d/n.ipynb");
    d.b.del("d");
    d.b.put("new", "typed");
    s = await rest(sb, d.sa, d.open());
    ok(s.state === "idle" && all(d.a) === "k=k new=typed" && all(d.b) === "k=k new=typed", "…the name free again: still in sync: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));

    // (…and the file brought back here before its deletion lands: that was the sync's doing, so it goes)
    d = await flying((b) => b.del("d"), { before: async (e) => { e.a.put("d", "one"); e.a.put("k", "k"); await e.sa.sync(); await e.sb.sync(); } });
    d.b.notebook("d/n.ipynb");
    await d.open().sync();
    d.b.del("d/n.ipynb");
    d.b.del("d");
    const write = d.b.sync.write;
    await new Promise((close) => { d.b.sync.write = async (...args) => { await write(...args); close(); return never(); }; void d.open().sync(); });
    d.b.sync.write = write;
    const back = d.b.text("d");
    await d.land();
    s = await rest(d.open(), d.sa);
    ok(back === "one" && s.state === "idle" && all(d.a) === "k=k" && all(d.b) === "k=k", "a deletion that lands late, the file brought back here before: gone, on both: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));

    // (what an unfinished pull did to another file is still known once that commit is found landed)
    for (const then of ["deleted", "edited"]) {
      d = await flying((b) => b.put("k", "edited"), { before: async (e) => { e.b.notebook("d/n.ipynb"); e.a.put("d", "one"); e.a.put("k", "k"); await e.sa.sync(); await e.sb.sync(); } });
      d.b.del("d/n.ipynb");
      d.b.del("d");
      const write = d.b.sync.write;
      await new Promise((close) => { d.b.sync.write = async (...args) => { await write(...args); close(); return never(); }; void d.open().sync(); });
      d.b.sync.write = write;
      const brought = d.b.text("d");
      await d.land();
      await d.sa.sync();
      if (then === "deleted") d.a.del("d"); else d.a.put("d", "two");
      await d.sa.sync();
      s = await rest(d.open(), d.sa);
      const want = then === "deleted" ? "k=edited" : "d=two k=edited";
      ok(brought === "one" && s.state === "idle" && s.conflicts.length === 0 && all(d.a) === want && all(d.b) === want, `a commit that lands late, after an unfinished pull of a file ${then} there since: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
    }
  }

  // ---- a store with little room (as a page's, for the whole site): a pull of many files, renamed there, ends in sync; and a
  // push that never gets to its commit leaves nothing behind in it
  {
    const N = 300, small = (room) => { const m = new Map(), st = { m, wrote: 0, get: (k) => m.get(k) ?? null, set(k, v) { if ([...m].reduce((n, [q, t]) => n + (q === k ? 0 : t.length), v.length) > room) throw new Error("storage is full"); st.wrote += v.length; m.set(k, v); } }; return st; };
    const mem = memClient(), store = small(N * 260), d = await pair("memory", { clients: [mem, mem], store });
    const name = (n, i) => `${n}/run-${String(i).padStart(5, "0")}`;
    for (let i = 0; i < N; i++) d.a.put(name("old", i), "text " + i);
    await d.sa.sync();
    await d.sb.sync();
    for (let i = 0; i < N; i++) { d.a.del(name("old", i)); d.a.put(name("new", i), "text " + i); }
    await d.sa.sync();
    store.wrote = 0;
    let s = await d.sb.sync();
    ok(s.state === "idle" && all(d.b) === all(d.a) && d.b.paths().length === N && store.wrote < N * 260 * 10, "a folder of many files renamed there, little room here: " + JSON.stringify({ s, files: d.b.paths().length, wrote: store.wrote }));

    // (…the same with all but one written over, and a folder that makes way for a file after them: noted down in less room)
    {
      const mem = memClient(), tight = small(N * 230), d = await pair("memory", { clients: [mem, mem], store: tight });
      for (let i = 0; i < N; i++) d.a.put(name("f", i), "one " + i);
      for (const n of ["a", "f/run-00150x", "z"]) d.a.put(n + "/y", "makes way");
      await d.sa.sync();
      await d.sb.sync();
      for (let i = 0; i < N; i++) d.a.put(name("f", i), "two " + i);
      for (const n of ["a", "f/run-00150x", "z"]) { d.a.del(n + "/y"); d.a.put(n, "a file now"); }
      await d.sa.sync();
      const s = await d.sb.sync();
      ok(s.state === "idle" && all(d.b) === all(d.a), "many files written over, then a folder's file made way, little room here: " + JSON.stringify({ s, files: d.b.paths().length }));
    }

    const mem2 = memClient(), down = { ...mem2, putObject: async () => { throw new CloudError(503, "unavailable", "uploads are down"); } }, e = await pair("memory", { clients: [mem2, down], store: small(1e9) });
    for (let i = 0; i < N; i++) e.b.put(name("mine", i), "text " + i);
    for (let i = 0; i < 5; i++) s = await e.sb.sync();
    const kept = Math.max(...[...e.store.m.values()].map((t) => t.length));
    // (…and those of commits never answered, as many as have room: a megabyte, the last ones)
    const mem3 = memClient(), deaf = { ...mem3, commit: async () => { throw new CloudError(503, "unavailable", "no answer"); } }, f = await pair("memory", { clients: [mem3, deaf], store: small(1e9) });
    for (let i = 0; i < N; i++) f.b.put(name("mine", i), "text " + i);
    for (let i = 0; i < 60; i++) await f.sb.sync();
    const text = [...f.store.m].find(([k]) => k.endsWith(":pull"))[1], lines = text.split("\n").filter((t) => t.startsWith("{")).length;
    ok(s.state === "error" && kept < 1000 && lines > 8 && lines < 60 && text.length < 2 ** 20 + 1000, "pushes that fail: nothing kept of one never sent, and of the unanswered as much as has room: " + JSON.stringify({ s, kept, lines, length: text.length }));
  }

  // ---- two tabs on one folder and one store: the slower never puts an older base over a newer one, and what either did to
  // the folder is known to the other
  for (const folder of Object.keys(FOLDERS)) for (const at of ["head", "read", "list", "write"]) {
    const m = memStore(), kept = [];
    const d = await pair(folder, { store: { get: m.get, set: (k, v) => { if (!/:(pull|copies|taking)$/.test(k)) kept.push(JSON.parse(v).generation); m.set(k, v); } } });
    d.a.put("x", "one");
    d.a.put("g", "g");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "two");
    d.a.put("m", "soon gone");
    await d.sa.sync();
    const faster = async () => {
      d.a.del("m");
      d.a.put("x", "three");
      d.a.del("g");
      d.a.put("n", "n");
      await d.sa.sync();
      await d.open().sync();
    };
    let once = faster;
    if (at === "head") {
      client2.head = async (...args) => { delete client2.head; const h = await client2.head(...args), f = once; once = null; await f(); return h; };
    } else if (at === "read") {
      const read = d.repo.read;
      d.repo.read = async (...args) => { const f = once; once = null; await f?.(); return read.apply(d.repo, args); };
    } else if (at === "write") {
      const write = d.b.sync.write;
      d.b.sync.write = async (...args) => { const f = once; once = null; await f?.(); return write(...args); };
    } else {
      const list = d.b.sync.list;
      d.b.sync.list = async (...args) => { const out = await list(...args); const f = once; once = null; await f?.(); return out; };
    }
    const s = await d.sb.sync();
    await d.sa.sync();
    ok(once === null && s.state === "idle" && s.generation === 3 && kept.every((g, i) => !i || g >= kept[i - 1]) && s.conflicts.length === 0 && all(d.a) === "n=n x=three" && all(d.b) === "n=n x=three" && d.b.trashed("n").length === 0,
      `${folder}: a tab overtaken at its ${at}: the newer base stands, nothing of it undone here: ` + JSON.stringify({ s, kept, a: all(d.a), b: all(d.b) }));
  }
  // (a tab closed in the middle of a pull, a second one saving the older base meanwhile: listing the folder before what the
  // first brought, or after it, and so taking it away again)
  for (const folder of Object.keys(FOLDERS)) for (const lists of ["before", "after"]) for (const ends of ["closed", "goes on"]) for (const behind of [1, 2]) {
    const d = await pair(folder), f = d.b.sync, list = f.list;
    d.a.put("k", "k");
    await d.sa.sync();
    await d.sb.sync();
    // (`behind`: how far the second tab's volume is from the first's: the one of its base, or one in between)
    if (behind === 2) { d.a.put("g", "g"); await d.sa.sync(); }
    d.a.put("p", "one");
    d.a.put("q", "beside it");
    let there, on, close;
    const closed = new Promise((r) => (close = () => r({ state: "closed" })));
    const waiting = new Promise((r) => (there = r)), brought = new Promise((r) => (on = r));
    f.list = async (...sets) => {
      f.list = list;
      if (lists === "after") { there(); await brought; }
      const out = await list(...sets);
      if (lists === "before") { there(); await brought; }
      return out;
    };
    const second = d.open().sync();
    await waiting;
    await d.sa.sync();
    const write = f.write;
    f.write = async (...args) => {
      const out = await write(...args);
      if (behind === 2 && args[0] !== "q") return out; // (the last of its changes)
      f.write = write;
      on();
      await second;
      if (ends === "closed") { close(); return never(); }
      return out;
    };
    const first = await Promise.race([d.sb.sync(), closed]), sb = d.open();
    if (ends === "closed") { d.a.del("p"); await d.sa.sync(); }
    const s = await rest(sb, d.sa), want = (behind === 2 ? "g=g " : "") + (ends === "closed" ? "k=k q=beside it" : "k=k p=one q=beside it");
    ok(first.state === (ends === "closed" ? "closed" : "idle") && s.state === "idle" && all(d.a) === want && all(d.b) === want,
      `${folder}: a tab's pull (${ends}), a second tab keeping the older base in its middle (${behind} behind), the folder listed ${lists} what it brought: ` + JSON.stringify({ first, s, a: all(d.a), b: all(d.b) }));
  }

  // (a tab with nothing to change here, overtaken just before it keeps its base; what the faster brought, undone there since.
  // The same bytes typed here are the person's, so the faster tab sets them aside)
  // (and a HEAD older than the base, for good: nothing undone here, and an error)
  for (const folder of Object.keys(FOLDERS)) {
    const d = await pair(folder), f = d.b.sync, sha = f.sha;
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    const old = await client1.head(d.v);
    d.a.put("x", "two");
    await d.sa.sync();
    d.b.put("x", "two");
    let once = async () => { d.a.put("x", "three"); await d.sa.sync(); await d.open().sync(); };
    f.sha = async (...args) => { const out = await sha(...args), g = once; once = null; await g?.(); return out; };
    const first = await d.sb.sync(), then = all(d.b);
    f.sha = sha;
    d.a.put("x", "two");
    await d.sa.sync();
    let s = await rest(d.sb, d.sa);
    ok(first.state === "idle" && first.generation === 4 && then === `x=three ${COPY}=two` && s.state === "idle" && all(d.a) === `x=two ${COPY}=two` && all(d.b) === all(d.a), folder + ": a tab overtaken as it keeps its base: " + JSON.stringify({ first, then, s, a: all(d.a), b: all(d.b) }));
    client2.head = async () => old;
    s = await d.sb.sync();
    delete client2.head;
    ok(s.state === "error" && all(d.b) === `x=two ${COPY}=two` && (await d.sb.sync()).state === "idle", folder + ": a HEAD older than the base: nothing undone here: " + JSON.stringify({ s, b: all(d.b) }));
  }

  // ---- a volume's file that isn't synced here, for its name is a notebook's, or taken by one: never deleted there, what is
  // here left alone, the other files still synced, and said
  {
    const nb = (n) => `{"cells":[${n}]}`;
    let d = await pair("workspace");
    d.a.put("n.json", nb(1));
    d.a.put("k", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del("n.json");
    d.a.put("n.ipynb", nb(1));
    await d.sa.sync();
    let s = await d.sb.sync();
    ok(s.state === "idle" && s.name_taken?.join() === "n.ipynb" && d.b.kind("n.ipynb") === "notebook" && dec.decode(d.b.ws.entries.get("/drive/n.ipynb")?.bytes) === nb(1) && d.b.names() === "k", "a notebook made from the volume's file: said: " + JSON.stringify({ s, b: all(d.b) }));
    d.b.put("mine", "from b");
    s = await rest(d.sb, d.sa, d.open());
    ok(s.name_taken?.join() === "n.ipynb" && d.a.text("n.ipynb") === nb(1) && d.a.text("mine") === "from b" && (await d.gen()) === 3, "…never deleted there, and b's own files still go up: " + JSON.stringify({ s, a: all(d.a) }));
    const entry = d.b.ws.entries.get("/drive/n.ipynb");
    d.a.put("n.ipynb", nb(2));
    d.a.put("k", "two");
    await d.sa.sync();
    s = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && s.name_taken?.join() === "n.ipynb" && d.b.ws.entries.get("/drive/n.ipynb") === entry && d.b.text("k") === "two" && d.a.text("n.ipynb") === nb(2), "…changed there: the notebook here left alone, the others synced: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
    // (the person's own deletion of the notebook here isn't the file's)
    d.b.del("n.ipynb");
    s = await rest(d.sb, d.sa, d.sb);
    ok(s.name_taken?.join() === "n.ipynb" && d.a.text("n.ipynb") === nb(2) && d.b.kind("n.ipynb") === undefined, "…the notebook deleted here: not made again, the file still there: " + JSON.stringify({ s, a: all(d.a) }));
    d.a.del("n.ipynb");
    await d.sa.sync();
    s = await d.sb.sync();
    ok(s.state === "idle" && s.name_taken === undefined, "…the file removed there: nothing more to say: " + JSON.stringify(s));

    // (a base from before this was told apart: the file agreed, a notebook in its place)
    d = await pair("workspace");
    d.a.put("n.ipynb", nb(1));
    d.a.put("k", "one");
    await d.sa.sync();
    await d.sb.sync();
    const key = `sagebrush-cloud-folder:${JSON.stringify([d.v, "dev-b", d.b.sync.scope])}`, base = JSON.parse(d.store.get(key));
    d.store.set(key, JSON.stringify({ generation: base.generation, snapshot: base.snapshot, files: { ...base.files, "n.ipynb": await sha256(enc.encode(nb(1))) } }));
    s = await rest(d.open(), d.sa, d.open());
    ok(s.state === "idle" && s.name_taken?.join() === "n.ipynb" && d.a.text("n.ipynb") === nb(1), "a base that has the notebook's file as agreed: not deleted there: " + JSON.stringify({ s, a: all(d.a) }));

    // (…and the notebook gone too: still not deleted there, for what was deleted here was a notebook)
    d.b.del("n.ipynb");
    d.store.set(key, JSON.stringify({ generation: base.generation, snapshot: base.snapshot, files: { ...base.files, "n.ipynb": await sha256(enc.encode(nb(1))) } }));
    s = await rest(d.open(), d.sa, d.open());
    ok(s.state === "idle" && s.name_taken?.join() === "n.ipynb" && d.a.text("n.ipynb") === nb(1), "…and no notebook here any more: not deleted there: " + JSON.stringify({ s, a: all(d.a) }));

    // (a file whose name a folder with a notebook takes here: it stays there, and comes back once the name is free. Also
    // when a pull that failed had just brought it)
    for (const failed of [false, true]) {
      d = await pair("workspace");
      const read = d.repo.read;
      for (const p of ["x", "z"]) d.a.put(p, longText("one"));
      await d.sa.sync();
      await d.sb.sync();
      if (failed) {
        for (const p of ["x", "z"]) d.a.put(p, longText("two"));
        await d.sa.sync();
        d.repo.read = async (snap, path, ...more) => { if (path === "z") throw new Error("the connection was lost"); return read.call(d.repo, snap, path, ...more); };
        await d.sb.sync();
        d.repo.read = read;
      }
      const text = longText(failed ? "two" : "one"), brought = d.b.text("x") === text;
      d.b.del("x");
      d.b.ws.folder("/drive/x");
      d.b.notebook("x/n.ipynb");
      const taken = await d.sb.sync();
      d.b.del("x/n.ipynb");
      d.b.del("x");
      s = await rest(d.sb, d.sa, d.sb);
      ok(brought && taken.state === "idle" && taken.name_taken?.join() === "x" && s.state === "idle" && s.name_taken === undefined && all(d.a) === `x=${text} z=${text}` && all(d.b) === all(d.a), `a file's name taken here by a folder with a notebook${failed ? ", after a pull that failed" : ""}: never deleted there, back once it's free: ` + JSON.stringify({ taken, s, a: all(d.a), b: all(d.b) }));
    }

    // (…and one whose name is taken after the listing: looked at again before a deletion goes up)
    for (const edited of [false, true]) {
      d = await pair("workspace");
      d.a.put("x", "one");
      await d.sa.sync();
      await d.sb.sync();
      if (edited) d.b.put("x", "two"); else d.b.del("x");
      d.b.onList = () => { d.b.del("x"); d.b.notebook("x/n.ipynb"); };
      s = await d.sb.sync();
      const again = await rest(d.sb, d.sa, d.sb);
      ok(s.state === "idle" && s.name_taken?.join() === "x" && again.name_taken?.join() === "x" && all(d.a) === "x=one", `a file ${edited ? "edited" : "deleted"}, and its name taken by a folder with a notebook just after the listing: not deleted there: ` + JSON.stringify({ s, again, a: all(d.a) }));
    }

    // (bytes that aren't a notebook's: nothing made here)
    d = await pair("workspace");
    d.a.put("bad.ipynb", "not one");
    d.a.put("k", "one");
    await d.sa.sync();
    s = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && s.name_taken?.join() === "bad.ipynb" && d.b.names() === "k" && d.a.names() === "bad.ipynb,k" && d.b.kind("bad.ipynb") === undefined, "a name that says notebook, of bytes that aren't: said, the rest synced: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));

    // (a notebook in the folder a file's name needs: nothing goes to Trash for it, and an edit made beside it is kept, and
    // pushed once the name is free)
    for (const edited of [false, true]) {
      d = await pair("workspace");
      d.a.put("d/y", "y");
      d.a.put("d/z", "z");
      await d.sa.sync();
      await d.sb.sync();
      d.b.notebook("d/n.ipynb");
      if (edited) d.b.put("d/y", "edited");
      d.a.del("d/y");
      d.a.del("d/z");
      d.a.put("d", "a file now");
      d.a.put("k", "k");
      await d.sa.sync();
      s = await rest(d.sb, d.sa, d.sb);
      ok(s.state === "idle" && s.name_taken?.join() === (edited ? "d,d/y" : "d") && d.b.text("k") === "k" && d.b.text("d/y") === (edited ? "edited" : undefined) && all(d.a) === "d=a file now k=k",
        `a file where a folder here holds a notebook${edited ? " and an edit" : ""}: said, the rest synced: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
      d.b.del("d/n.ipynb");
      s = await rest(d.sb, d.sa, d.sb);
      const want = "d=a file now" + (edited ? " d (conflict, dev-b)/y=edited" : "") + " k=k", there = all(d.a);
      ok(s.state === "idle" && s.name_taken === undefined && [there, all(d.b)].every((t) => t.split(/ (?=[dk][ =])/).sort().join(" ") === want.split(/ (?=[dk][ =])/).sort().join(" ")), "…the notebook gone: the file comes: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
    }
  }

  // ---- names that look the same (é as one character, or as e and its accent): one makes way for the other, as a file does for
  // a folder of its name
  {
    const one = "caf\u00e9", two = "cafe\u0301";
    for (const [from, to] of [[one, two], [two, one]]) for (const edited of [false, true]) for (const within of ["", "/y"]) {
      const d = await pair("workspace");
      d.a.put(from + within, "one");
      await d.sa.sync();
      await d.sb.sync();
      if (edited) d.b.put(from + within, "edited");
      d.a.del(from + within);
      d.a.put(to + within, "two");
      await d.sa.sync();
      const s = await d.sb.sync();
      await rest(d.sa, d.sb);
      const want = edited ? [to + within, from + " (conflict, dev-b)" + within].sort().join() : to + within;
      ok(s.state === "idle" && s.name_taken === undefined && d.a.names() === want && d.b.names() === want && d.b.text(to + within) === "two" && s.conflicts.length === (edited ? 1 : 0) && (edited || d.b.trashed(from + within).join() === "one"),
        `a name typed again with its accent encoded otherwise${within && ", a folder's"}${edited ? ", the old one edited here" : ""}: ` + JSON.stringify({ s, a: d.a.names(), b: d.b.names() }));
    }
    // (an empty folder of the look makes way too)
    let d = await pair("workspace");
    d.b.ws.folder("/drive/" + two);
    d.a.put(one, "a file");
    d.a.put("k", "k");
    await d.sa.sync();
    let s = await d.sb.sync();
    ok(s.state === "idle" && d.b.text(one) === "a file", "an empty folder whose name looks the same: makes way: " + JSON.stringify({ s, b: d.b.names() }));
    // (both on the volume, from a device that tells them apart: one here, the other said, both still there)
    d = await pair("workspace");
    d.a.put(one, "1");
    d.a.put(two, "2");
    d.a.put("k", "k");
    await d.sa.sync();
    s = await rest(d.sb, d.sa, d.open());
    ok(s.state === "idle" && s.name_taken?.length === 1 && d.b.paths().length === 2 && d.a.paths().length === 3 && d.b.text("k") === "k", "two names that look the same, both on the volume: one here, the other said: " + JSON.stringify({ s, a: d.a.names(), b: d.b.names() }));
    // (…and one of them here already, the same: it stays, whichever comes first)
    for (const mine of [one, two]) {
      const e = await pair("workspace");
      e.a.put(one, "1");
      e.a.put(two, "2");
      await e.sa.sync();
      e.b.put(mine, mine === one ? "1" : "2");
      const t = await rest(e.sb, e.sa, e.sb);
      ok(t.state === "idle" && t.name_taken?.join() === (mine === one ? two : one) && e.b.names() === mine && e.b.trashed(mine).length === 0 && e.a.paths().length === 2, "two names that look the same, one of them here already: it stays: " + JSON.stringify({ t, a: e.a.names(), b: e.b.names() }));
    }
    // (…and the one a failed pull had brought deleted here, the other typed in its place: that deletion stands)
    {
      const e = await pair("workspace"), read = e.repo.read, [first] = [one, two].sort();
      const other = first === one ? two : one;
      e.a.put(first, "1");
      e.a.put(other, "2");
      e.a.put("z", "z");
      await e.sa.sync();
      e.repo.read = async (snap, path, ...more) => { if (path !== first) throw new Error("the connection was lost"); return read.call(e.repo, snap, path, ...more); };
      const failed = await e.sb.sync(), brought = e.b.text(first);
      e.repo.read = read;
      e.b.del(first);
      e.b.put(other, "2");
      const t = await rest(e.sb, e.sa, e.sb);
      ok(failed.state === "error" && brought === "1" && t.state === "idle" && t.name_taken === undefined && all(e.a) === `${other}=2 z=z` && all(e.b) === all(e.a), "two names that look the same, the one brought here deleted for the other: deleted there: " + JSON.stringify({ t, a: e.a.names(), b: e.b.names() }));
    }
    const there = s.name_taken?.[0], gone = there === one ? two : one;
    d.a.del(gone);
    await d.sa.sync();
    s = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && s.name_taken === undefined && d.b.names() === d.a.names() && d.b.text(there) === d.a.text(there), "…one removed there: the other comes: " + JSON.stringify({ s, a: d.a.names(), b: d.b.names() }));
  }

  // ---- a conflict copy the person has dealt with (deleted, or renamed) before the sync ends isn't reported
  for (const folder of Object.keys(FOLDERS)) for (const how of ["deleted", "renamed", "kept"]) {
    const d = await pair(folder, { hooks: { beforeCommit: async () => { if (once) { once = false; throw new Error("the page lost its connection"); } } } });
    let once = false;
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "two");
    await d.sa.sync();
    d.b.put("x", "edited");
    once = true;
    const first = await d.sb.sync(), made = d.b.text(COPY) === "edited";
    if (how !== "kept") d.b.del(COPY);
    if (how === "renamed") d.b.put("mine", "edited");
    const s = await d.sb.sync();
    ok(first.state === "error" && made && s.state === "idle" && s.conflicts.join() === (how === "kept" ? COPY : ""), `${folder}: a conflict copy ${how} since: ` + JSON.stringify(s));
  }

  // ---- a person's deletion in one tab, while another is still at the pull that brings the file: it stands
  for (const folder of Object.keys(FOLDERS)) for (const at of ["read", "sha", "write"]) for (const was of ["new", "changed"]) {
    const d = await pair(folder);
    d.a.put("k", "k");
    if (was === "changed") d.a.put("x", "zero");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "one");
    await d.sa.sync();
    let once = async () => { await d.open().sync(); brought = d.b.text("x"); d.b.del("x"); }, brought = null;
    const from = at === "read" ? d.repo : d.b.sync, was0 = from[at], mine = (args) => args[at === "read" ? 1 : 0] === "x";
    from[at] = async (...args) => { if (mine(args) && once) { const f = once; once = null; await f(); } return was0.apply(from, args); };
    let s = await d.sb.sync();
    from[at] = was0;
    // (at the write itself, checked with nobody's lock: the file may be written after the deletion, which is then undone)
    s = await rest(d.sa, d.sb, d.open());
    const want = at === "write" && was === "new" ? ["k=k", "k=k x=one"] : ["k=k"];
    ok(brought === "one" && s.state === "idle" && s.conflicts.length === 0 && want.includes(all(d.a)) && all(d.b) === all(d.a), `${folder}: a ${was} file brought by a second tab and deleted, the first still at its ${at}: gone on both: ` + JSON.stringify({ brought, s, a: all(d.a), b: all(d.b) }));
  }
  // (…but a file the other tab took away itself, its write then failing, isn't missing for the person)
  for (const folder of Object.keys(FOLDERS)) for (whole of [false, true]) {
    const d = await pair(folder);
    d.a.put("x", "zero");
    d.a.put("k", "k");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "one");
    await d.sa.sync();
    d.b.put("x", "edited");
    d.b.before.write = () => { throw oops("the disk is full"); };
    const first = await d.sb.sync(), aside = d.b.text(COPY) === "edited" && d.b.text("x") === undefined;
    const s = await rest(d.open(), d.sa, d.sb);
    ok(stopped(first) && aside && s.state === "idle" && d.a.text("x") === "one" && d.a.text(COPY) === "edited" && all(d.b) === all(d.a), folder + ": moved aside by one tab, whose write failed: brought by the next: " + JSON.stringify({ first, s, a: all(d.a), b: all(d.b) }));
  }

  // ---- a notebook made while the deletions are gathered takes the name of any of them, not only of the first; and what was
  // said to be taken comes back once it is free, through a reload too
  for (const before of ["x", "z"]) for (const reload of [false, true]) {
    const d = await pair("workspace"), sha = d.b.sync.sha;
    for (const p of ["x", "z"]) d.a.put(p, "one");
    await d.sa.sync();
    await d.sb.sync();
    d.b.del("x");
    d.b.del("z");
    d.b.sync.sha = async (p) => { if (p === before) { d.b.sync.sha = sha; d.b.notebook("z/n.ipynb"); } return sha(p); };
    let s = await d.sb.sync();
    await d.sa.sync();
    ok(s.state === "idle" && s.name_taken?.join() === "z" && all(d.a) === "z=one", `a notebook made just before the look at ${before}: z stays on the volume, and is said: ` + JSON.stringify({ s, a: all(d.a) }));
    d.b.del("z/n.ipynb");
    d.b.del("z");
    s = await rest(reload ? d.open() : d.sb, d.sa);
    ok(s.state === "idle" && all(d.a) === "z=one" && all(d.b) === "z=one", `…and the notebook gone${reload ? ", in a page opened again" : ""}: it comes back: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }
  for (const reload of [false, true]) {
    const d = await pair("workspace");
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.b.del("x");
    d.b.onList = () => d.b.notebook("x/n.ipynb");
    const first = await d.sb.sync();
    d.b.del("x/n.ipynb");
    d.b.del("x");
    const s = await rest(reload ? d.open() : d.sb, d.sa);
    ok(first.state === "idle" && first.name_taken?.join() === "x" && s.state === "idle" && all(d.a) === "x=one" && all(d.b) === "x=one", `the only change here, its name taken after the listing, then free${reload ? ", in a page opened again" : ""}: it comes back: ` + JSON.stringify({ first, s, a: all(d.a), b: all(d.b) }));
  }

  // ---- a volume's notebook file where a file was, or whose name was a folder's: made here once, as any other
  for (const [was, now] of [["x", "x/n.ipynb"], ["x.ipynb/y", "x.ipynb"]]) for (const edited of [false, true]) {
    const d = await pair("workspace");
    d.a.put(was, "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del(was);
    d.a.put(now, '{"cells":[1]}');
    await d.sa.sync();
    if (edited) d.b.put(was, "edited");
    // (an edited one stays where it is, and both names are said)
    const s = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && d.a.text(now) === '{"cells":[1]}' && (edited ? d.b.text(was) === "edited" && d.b.kind(now) !== "notebook" && s.name_taken?.includes(now) && s.name_taken.includes(was) : d.b.kind(now) === "notebook" && s.name_taken?.join() === now && d.b.trashed(was).join() === "one"),
      `${was} there becomes ${now}${edited ? ", edited here" : ""}: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }

  // (…but no file of the person's makes way for a notebook they deleted, when that changes there)
  {
    const d = await pair("workspace");
    d.a.put("x/n.ipynb", '{"cells":[1]}');
    await d.sa.sync();
    await d.sb.sync();
    d.b.del("x/n.ipynb");
    d.b.del("x");
    d.b.put("x", "mine");
    await d.sb.sync();
    d.a.put("x/n.ipynb", '{"cells":[2]}');
    await d.sa.sync();
    const s = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && d.b.names() === "x" && d.b.text("x") === "mine" && s.name_taken?.length === 2, "a file made where a deleted notebook's folder was, the notebook changed there: it stays: " + JSON.stringify({ s, b: all(d.b) }));
  }
  // (a name taken just before the push, with a file of ours that needs it too: held and said, no error)
  {
    const d = await pair("workspace");
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.b.del("x");
    d.b.put("x/y", "mine");
    d.b.onList = () => d.b.notebook("x/n.ipynb");
    const s = await d.sb.sync(), t = await rest(d.sb, d.sa, d.sb);
    ok([s, t].every((x) => x.state === "idle" && x.name_taken?.slice().sort().join() === "x,x/y") && all(d.a) === "x=one" && d.b.text("x/y") === "mine", "a file of ours beside a notebook that took the name: held: " + JSON.stringify({ s, t, a: all(d.a), b: all(d.b) }));
  }
  // (…one moved there, the name taken before the sync or just before the push: its old path stays on the volume until the
  //  file can go up under another name, or is deleted here. Not one whose contents another file there has too)
  for (const late of [false, true]) for (const then of ["moved on", "deleted"]) {
    const d = await pair("workspace"), taken = () => d.b.notebook("x/n.ipynb");
    for (const [p, t] of [["x", "one"], ["w", "two"], ["v", "three"], ["v2", "three"]]) d.a.put(p, t);
    await d.sa.sync();
    await d.sb.sync();
    d.b.del("x");
    d.b.del("w");
    d.b.put("x/y", "two");
    d.b.del("v2");
    d.b.put("x/z", "three");
    if (late) d.b.onList = taken; else taken();
    const s = await rest(d.sb, d.sa, d.sb), a = all(d.a), gen = await d.gen();
    await d.sb.sync();
    const still = (await d.gen()) === gen;
    d.b.del("x/y");
    d.b.del("x/z");
    if (then === "moved on") d.b.put("u", "two");
    const t = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && s.name_taken?.slice().sort().join() === "x,x/y,x/z" && a === "v=three w=two x=one" && still && t.state === "idle" && t.name_taken?.join() === "x" && all(d.a) === (then === "deleted" ? "v=three x=one" : "u=two v=three x=one"),
      `a file moved beside a notebook that took the name${late ? " just before the push" : ""}: its old path stays there, until it is ${then}: ` + JSON.stringify({ s, still, t, was: a, a: all(d.a), b: all(d.b) }));
  }
  // (…but not where that path is a folder's by now, whose files go up)
  for (const late of [false, true]) {
    const d = await pair("workspace"), taken = () => d.b.notebook("x/n.ipynb");
    d.a.put("x", "one");
    d.a.put("w", "two");
    await d.sa.sync();
    await d.sb.sync();
    d.b.del("x");
    d.b.del("w");
    d.b.put("x/y", "two");
    d.b.put("w/in", "three");
    if (late) d.b.onList = taken; else taken();
    const s = await rest(d.sb, d.sa, d.sb);
    ok(s.state === "idle" && s.name_taken?.slice().sort().join() === "x,x/y" && all(d.a) === "w/in=three x=one" && d.b.text("x/y") === "two", `a file moved beside a notebook that took the name${late ? " just before the push" : ""}, a folder where it was: that goes up: ` + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }

  // ---- three timings of two tabs, each at the step named
  const gate = () => { let go; const p = new Promise((r) => (go = r)); return { p, go }; };
  const mems = () => { const m = memClient(); return [m, { ...m }]; };
  for (const folder of Object.keys(FOLDERS)) {
    // (a page closed just after it took x away; x made again there; one tab at its look at x while the other brings it and
    // the person deletes it)
    let d = await pair(folder, { clients: mems() });
    d.a.put("k", "k");
    d.a.put("x", "zero");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del("x");
    await d.sa.sync();
    const over = (o) => { const f = Object.create(d.b.sync, Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]))); return new VolumeSync(f, { vid: d.v, client: d.client, repo: d.repo, device: "dev-b", store: d.store }); };
    const gone = gate();
    over({ remove: async (...args) => { await d.b.sync.remove(...args); gone.go(); await never(); } }).sync();
    await gone.p;
    const two = d.open();
    await two.sync();
    d.a.put("x", "one");
    await d.sa.sync();
    let at = gate(), on = gate(), first = true;
    let one = over({ sha: async (p) => { if (p === "x" && first) { first = false; at.go(); await on.p; } return d.b.sync.sha(p); } }), going = one.sync();
    await at.p;
    await two.sync();
    let brought = d.b.text("x");
    d.b.del("x");
    on.go();
    await going;
    let s = await rest(one, d.sa, two);
    ok(brought === "one" && s.state === "idle" && all(d.a) === "k=k" && all(d.b) === "k=k", folder + ": a removal by a page closed since says nothing of a later file: the person's deletion stands: " + JSON.stringify({ brought, s, a: all(d.a), b: all(d.b) }));

    // (one tab still ends a sync of the older HEAD while the other notes what it is about to bring)
    d = await pair(folder, { clients: mems() });
    d.a.put("k", "k");
    await d.sa.sync();
    await d.sb.sync();
    const listing = gate(), list = gate();
    first = true;
    const slow = over({ list: async (...args) => { const o = await d.b.sync.list(...args); if (first) { first = false; listing.go(); await list.p; } return o; } }), ending = slow.sync();
    await listing.p;
    d.a.put("w", "w");
    d.a.put("x", "one");
    await d.sa.sync();
    const g = { w: [gate(), gate()], x: [gate(), gate()] }, seenAt = new Set();
    one = over({ sha: async (p) => { if (g[p] && !seenAt.has(p)) { seenAt.add(p); g[p][0].go(); await g[p][1].p; } return d.b.sync.sha(p); } });
    going = one.sync();
    await g.w[0].p;
    list.go();
    await ending;
    g.w[1].go();
    await g.x[0].p;
    await slow.sync();
    brought = d.b.text("x");
    d.b.del("x");
    g.x[1].go();
    await going;
    s = await rest(one, d.sa, slow);
    ok(brought === "one" && s.state === "idle" && all(d.a) === "k=k w=w" && all(d.b) === "k=k w=w", folder + ": a base of the older HEAD kept in between: the person's deletion stands: " + JSON.stringify({ brought, s, a: all(d.a), b: all(d.b) }));
  }
  {
    // (one tab at the write of a file gone there since; the other keeps a base twice in one sync, for a name taken)
    const d = await pair("workspace", { clients: mems() }), over = (o) => new VolumeSync({ ...d.b.sync, ...o }, { vid: d.v, client: d.client, repo: d.repo, device: "dev-b", store: d.store });
    d.a.put("k", "k");
    d.a.put("z", "z");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "one");
    await d.sa.sync();
    const listed = gate(), go = gate(), at = gate(), on = gate(), wrote = gate();
    over({ list: async (...args) => { const o = await d.b.sync.list(...args); listed.go(); await go.p; return o; }, write: async (...args) => { at.go(); await on.p; await d.b.sync.write(...args); wrote.go(); await never(); } }).sync();
    await listed.p;
    d.a.del("x");
    await d.sa.sync();
    d.b.del("z");
    let first = true;
    const two = over({ list: async (...args) => { const o = await d.b.sync.list(...args); if (first) { first = false; go.go(); await at.p; d.b.notebook("z/n.ipynb"); } return o; } });
    await two.sync();
    on.go();
    await wrote.p;
    const s = await rest(two, d.sa);
    ok(s.state === "idle" && all(d.a) === "k=k z=z" && d.b.text("x") === undefined && d.b.trashed("x").length === 1, "a file one tab still writes while the other keeps two bases: known for the sync's own: " + JSON.stringify({ s, a: all(d.a), b: all(d.b) }));
  }

  // ---- a pull that fails: nothing agreed has gone to Trash to make way for what it did bring
  for (const folder of Object.keys(FOLDERS)) for (const [was, now, other] of [["x", "x/sub", "z"], ["x", "x/sub", "a"], ["x/sub", "x", "z"], ["x", "x/sub", "x/zzz"]]) {
    const d = await pair(folder), read = d.repo.read;
    d.a.put(was, "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.del(was);
    d.a.put(now, "two");
    d.a.put(other === "x/zzz" && now === "x" ? "z" : other, "new");
    await d.sa.sync();
    d.repo.read = async (snap, path, ...more) => { if (path === other) throw new Error("the connection was lost"); return read.call(d.repo, snap, path, ...more); };
    const first = await d.sb.sync(), then = all(d.b), trashed = d.b.trashed(was).length;
    d.repo.read = read;
    const s = await rest(d.sb, d.sa);
    ok(first.state === "error" && then === was + "=one" && trashed === 0 && s.state === "idle" && all(d.b) === all(d.a) && d.b.text(now) === "two" && d.b.trashed(was).join() === "one",
      `${folder}: ${was} there becomes ${now}, and ${other} can't be read: ${was} stays until it can: ` + JSON.stringify({ first, then, trashed, s, b: all(d.b) }));
  }

  // ---- a split push where names are used again: at every commit the volume still has what they had, under one name or another
  for (const [what, was, now] of [
    ["renamed, a folder of its name made", { x: "1" }, { "x/sub": "2", y: "3", z: "1" }],
    ["renamed, another file in its place", { x: "1" }, { x: "2", z: "1", a: "3" }],
    ["a folder's file renamed, a file of the folder's name made", { "x/a": "1" }, { x: "2", z: "1" }],
    ["each renamed to the next", { f1: "1", f2: "2", f3: "3", f4: "4" }, { f1: "0", f2: "1", f3: "2", f4: "3", f5: "4" }],
    ["two folders that take each other's file", { x: "1", y: "2" }, { "x/s": "2", "y/s": "1" }],
    ["two files that swap names", { x: "1", y: "2" }, { x: "2", y: "1", m: "3" }],
  ]) {
    let look = null;
    const missing = [], d = await pair("memory", { hooks: { beforeCommit: async () => { await look?.(); } } }), edit = d.repo.edit.bind(d.repo);
    for (const [p, t] of Object.entries(was)) d.b.put(p, t);
    await d.sb.sync();
    // (one file a push, or the two that can't be told apart from a loss of one)
    const most = /two/.test(what) ? 2 : 1;
    d.repo.edit = (base, changes, ...more) => (changes.filter((c) => c.bytes !== null).length > most ? Promise.reject(new CoreError("TooLarge", "split")) : edit(base, changes, ...more));
    for (const p of Object.keys(was)) d.b.del(p);
    for (const [p, t] of Object.entries(now)) d.b.put(p, t);
    const texts = Object.values(was).filter((t) => Object.values(now).includes(t));
    let looks = 0;
    look = async () => {
      const c = memFiles();
      await new VolumeSync(c, { vid: d.v, client: client1, repo: await VolumeSync.open(client1, mockCore, d.v, pass), device: "dev-c", store: memStore() }).sync();
      looks++;
      for (const t of texts) if (!c.paths().some((p) => c.text(p) === t)) missing.push([looks, t]);
    };
    const s = await d.sb.sync();
    await look();
    await d.sa.sync();
    ok(s.state === "idle" && looks > (most === 1 ? 2 : 1) && missing.length === 0 && all(d.a) === all(d.b), `a split push, ${what}: nothing missing between commits: ` + JSON.stringify({ s, looks, missing, a: all(d.a) }));
  }
  // (…files that take each other's names in a ring too long for one push: it still goes up)
  {
    const d = await pair("memory"), edit = d.repo.edit.bind(d.repo), N = 5;
    for (let i = 0; i < N; i++) d.b.put("f" + i, "" + i);
    await d.sb.sync();
    d.repo.edit = (base, changes, ...more) => (changes.length > 2 ? Promise.reject(new CoreError("TooLarge", "split")) : edit(base, changes, ...more));
    for (let i = 0; i < N; i++) d.b.put("f" + i, "" + ((i + 1) % N));
    const s = await d.sb.sync();
    await d.sa.sync();
    ok(s.state === "idle" && all(d.a) === all(d.b) && d.a.text("f0") === "1", "five files in a ring, two a push: " + JSON.stringify({ s, a: all(d.a) }));
    // (a chain of renames as long as a push may be)
    const long = 20000, changes = Array.from({ length: long }, (_, i) => ({ path: "p" + i, bytes: enc.encode("t"), mtime_ms: 1 }));
    const units = inOrder(changes, (p) => "sha" + p.slice(1), (p) => "sha" + (Number(p.slice(1)) - 1));
    ok(units.length === long && units[0][0].path === "p" + (long - 1), "a chain of 20,000 renames: the last name first: " + units.length + " " + units[0][0].path);
  }

  // ---- a commit whose reply was lost, 32 commits ago (as many as are looked at), or more
  for (const commits of [31, 32]) {
    const mem = memClient(), d = await pair("memory", { clients: [mem, { ...mem }] });
    d.a.put("x", "one");
    await d.sa.sync();
    let lose = true;
    const client = { ...mem, commit: async (...args) => { const r = await mem.commit(...args); if (lose) { lose = false; throw new CloudError(503, "unavailable", "the reply was lost"); } return r; } };
    const sb = d.open({ client });
    lose = false;
    await sb.sync();
    lose = true;
    d.b.put("x", "two");
    const first = await sb.sync();
    for (let i = 0; i < commits; i++) { d.a.put("m", "m" + i); await d.sa.sync(); }
    d.b.put("x", "three");
    const s = await sb.sync();
    await d.sa.sync();
    ok(first.state === "error" && s.state === "idle" && s.conflicts.length === 0 && d.a.text("x") === "three" && all(d.a) === all(d.b), `a lost reply, then ${commits} commits there: known for our own: ` + JSON.stringify({ first, s, a: all(d.a), b: all(d.b) }));
  }

  // ---- a conflict copy made by a page that is closed before its sync ends: said by the next, once
  for (const folder of Object.keys(FOLDERS)) for (const how of ["kept", "deleted", "put back"]) {
    let fails = false;
    const d = await pair(folder, { hooks: { beforeCommit: async () => { if (fails) { fails = false; throw new Error("the page lost its connection"); } } } });
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "two");
    await d.sa.sync();
    d.b.put("x", "edited");
    fails = true;
    const first = await d.sb.sync();
    if (how !== "kept") d.b.del(COPY);
    const s = await d.open().sync();
    if (how === "put back") d.b.put(COPY, "edited");
    const again = await d.open().sync();
    ok(first.state === "error" && s.state === "idle" && s.conflicts.join() === (how === "kept" ? COPY : "") && again.conflicts.length === 0, `${folder}: a conflict copy ${how}, its page closed: said once by the next: ` + JSON.stringify({ first, s, again }));
  }

  // ---- a My files copy: a file that isn't the account's where the account's own was. Who took that one away can't be told, so
  // it isn't deleted for the account: it is back at its name, and the other is beside it, never sent
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const d = FOLDERS.mine("later"), sync = new VolumeSync(d.sync, { vid, client: base, device: "dev-a", store: memStore() });
    sync.setRepo(repo);
    d.put("x", "the account's");
    await sync.sync();
    d.put("x", "someone else's");
    d.held.add("x");
    const s = await sync.sync(), copy = "x (conflict, dev-a)", other = memFiles();
    await new VolumeSync(other, { vid, client: base, repo, device: "dev-b", store: memStore() }).sync();
    ok(s.state === "idle" && d.text("x") === "the account's" && d.text(copy) === "someone else's" && d.held.has(copy) && other.paths().join() === "x" && other.text("x") === "the account's",
      "My files: another's file where the account's was: the account's is back, the other beside it and never sent: " + JSON.stringify({ s, here: d.paths(), there: other.paths() }));
  }

  // ---- more files in the volume than this browser may hold: the ones there is no room for stay in the volume, and are said;
  // the rest goes on, both ways; and they come once there is room
  for (const [n, room] of [[10_001, 10_000], [30, 7], ...(process.env.ALL_FILES ? [[100_001, 100_000]] : [])]) {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), there = memFiles();
    const open = async (files, device, client = base) => new VolumeSync(files, { vid, client, repo: await VolumeSync.open(client, mockCore, vid, pass), device, store: memStore() });
    for (let i = 0; i < n; i++) there.put(`d/f${String(i).padStart(6, "0")}`, `text ${i}`);
    const o = await open(there, "dev-b");
    await o.sync();
    const d = FOLDERS.mine("later");
    d.sync.most = room;
    let reads = 0;
    const s = await open(d.sync, "dev-a", { ...base, read: (...a) => { reads++; return base.read(...a); } });
    const first = await s.sync(), left = first.no_room ?? [], asked = reads;
    ok(first.state === "idle" && d.files.size === room && left.length === n - room && first.unread.length === left.length && left.every((p) => !d.files.has(p) && there.files.has(p)), `My files: ${n} files in Cloud, room for ${room}: ${d.files.size} here, ${left.length} said to be only in Cloud`);
    // (here: one changed; there: one of those only in Cloud changed. Both arrive; nothing is taken for deleted)
    const [mine] = d.paths();
    d.edit(mine, "changed here");
    there.put(left[0], "changed there");
    await o.sync();
    const both = await s.sync(), p = await s.pending();
    await o.sync();
    ok(both.state === "idle" && both.no_room.length === n - room && p.count === 0 && there.text(mine) === "changed here" && there.files.size === n && there.text(left[0]) === "changed there", "…a change here goes up beside them, and none of them is taken for deleted: " + JSON.stringify({ state: both.state, n: both.no_room?.length, pending: p.count, there: there.files.size }));
    // (again and again: nothing of them is asked for. The first of these reads what it sent itself)
    await s.sync();
    reads = 0;
    const again = await s.sync();
    ok(again.no_room.length === n - room && reads === 0, `…a look that finds nothing new asks for none of them (${reads}; the first asked ${asked} times)`);
    // (room for one, by a deletion here; then for all)
    d.del(d.paths().at(-1));
    const one = await s.sync(), two = one.no_room?.length === (n - room - 1 || undefined) ? one : await s.sync();
    ok(two.state === "idle" && (two.no_room?.length ?? 0) === n - room - 1 && d.files.size === room && d.text(left[0]) === "changed there", "…one deleted here, the next one comes in its place: " + JSON.stringify({ n: two.no_room?.length, here: d.files.size }));
    d.sync.most = Infinity;
    const all = await s.sync();
    await o.sync();
    ok(all.state === "idle" && !all.no_room && !all.unread && d.files.size === n - 1 && there.files.size === n - 1, "…and all of them once there is room: " + JSON.stringify({ here: d.files.size, there: there.files.size }));
  }
  // (one that our own commit deleted, its answer lost: read as there was no room for it before that was known, and never asked for after)
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), d = FOLDERS.mine("later");
    let land = null, fails = false;
    const client = { ...base, commit: (...a) => { if (!fails) return base.commit(...a); land = () => base.commit(...a); throw new CloudError(503, "unavailable", "timed out"); } };
    const s = new VolumeSync(d.sync, { vid, client, repo: await VolumeSync.open(base, mockCore, vid, pass), device: "dev-a", store: memStore() });
    d.put("x", "one"); d.put("y", "two");
    await s.sync();
    d.del("x"); fails = true;
    const lost = await s.sync();
    d.keep("x", "another account's"); d.sync.most = 1;
    const no = await s.sync();
    fails = false;
    await land();
    d.put("z", "three"); d.sync.most = 9;
    const l = [await s.sync(), await s.sync()], there = memFiles();
    await new VolumeSync(there, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device: "dev-c", store: memStore() }).sync();
    ok(lost.state === "error" && no.no_room?.join() === "x" && l.every((x) => x.state === "idle" && !x.unread) && there.names() === "y,z", "one there was no room for, deleted by a commit whose answer was lost: not asked for any more, and the rest goes on: " + JSON.stringify([lost.state, no, l, there.names()]));
  }
  // (…nor is one that commit says nothing of forgotten with it, whatever it is called: the note of what was sent is read back
  //  from the storage by the next page. Without room here, or with something that isn't synced under its name)
  for (const name of ["constructor", "toString", "__proto__"]) for (const how of ["no room", "its name taken"]) {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), there = memFiles(), d = how === "no room" ? FOLDERS.mine("later") : FOLDERS.workspace(), store = memStore();
    let loses = false;
    const client = { ...base, commit: async (...a) => { const r = await base.commit(...a); if (loses) { loses = false; throw new CloudError(503, "unavailable", "timed out"); } return r; } };
    const page = async (f, c, device, s) => new VolumeSync(f, { vid, client: c, repo: await VolumeSync.open(base, mockCore, vid, pass), device, store: s });
    const o = await page(there, base, "dev-b", memStore());
    d.put("y", "one");
    if (how === "no room") d.sync.most = 1; else d.notebook(name);
    await (await page(d.sync, client, "dev-a", store)).sync();
    there.put(name, "theirs");
    await o.sync();
    const first = await (await page(d.sync, client, "dev-a", store)).sync();
    d.put("y", "two"); loses = true;
    const lost = await (await page(d.sync, client, "dev-a", store)).sync(), next = await (await page(d.sync, client, "dev-a", store)).sync();
    const left = (s) => (how === "no room" ? s.no_room : s.name_taken)?.join();
    if (how === "no room") { d.sync.most = 9; d.put(name, "mine"); }
    const then = await (await page(d.sync, client, "dev-a", store)).sync();
    await o.sync();
    ok(left(first) === name && lost.state === "error" && left(next) === name && there.text("y") === "two" && there.text(name) === "theirs" && (how !== "no room" || (then.conflicts.length === 1 && there.text(then.conflicts[0]) === "mine")),
      `a file named ${name} that isn't here (${how}), after a commit of another whose answer was lost: still known, and never written over: ` + JSON.stringify([left(first), lost.state, left(next), then.conflicts, there.names()]));
  }
  // (one of them deleted there, one renamed into a full folder there, one of its names made here)
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), there = memFiles(), d = FOLDERS.mine("later");
    const open = async (files, device) => new VolumeSync(files, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device, store: memStore() });
    const o = await open(there, "dev-b"), s = await open(d.sync, "dev-a");
    for (const x of ["a", "b", "c", "d", "e"]) there.put(x, x);
    await o.sync();
    d.sync.most = 3;
    const first = await s.sync();
    there.del("e"); there.del("a"); there.put("a2", "a");
    await o.sync();
    await s.sync();
    const then = await s.sync(), here = d.paths().join();
    ok(first.no_room.join() === "d,e" && here.split(",").length === 3 && !d.files.has("e") && [...d.paths(), ...(then.no_room ?? [])].sort().join() === "a2,b,c,d" && d.trashed("a").join() === "a", "My files, full: a file renamed there, another deleted there: each is here or said to be only in Cloud: " + JSON.stringify([first.no_room, here, then.no_room]));
    // (the person makes a file under the name of one only in Cloud)
    const [only] = then.no_room;
    d.put(only, "made here");
    const s2 = await s.sync(), s3 = await s.sync();
    await o.sync();
    const texts = there.paths().map((x) => there.text(x));
    ok(s3.state === "idle" && texts.includes("made here") && texts.includes(there.text(only)) && there.text(only) !== "made here", "…a file made here under such a name: both are kept: " + JSON.stringify([s2.conflicts, there.names(), d.names(), s3.no_room]));
  }

  // (room for one more, and the first of two can't be opened here: the other comes, by the same sync)
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), there = memFiles(), d = FOLDERS.mine("later");
    const open = async (files, device) => new VolumeSync(files, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device, store: memStore() });
    const o = await open(there, "dev-b"), s = await open(d.sync, "dev-a");
    d.sync.most = 1;
    there.put("a", "later than this browser"); there.put("b", "b"); await o.sync();
    const r = await s.sync();
    ok(r.state === "idle" && d.paths().join() === "b" && r.unread?.join() === "a" && !r.no_room, "My files, nearly full, and a file it can't open: it takes no other's room: " + JSON.stringify([r, d.paths()]));
  }
  // (one deleted here, another made in its place; the one deleted was changed there, and changed back or not)
  for (const back of [true, false]) {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), there = memFiles(), d = FOLDERS.mine("later");
    const open = async (files, device) => new VolumeSync(files, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device, store: memStore() });
    const o = await open(there, "dev-b"), s = await open(d.sync, "dev-a");
    d.sync.most = 2;
    there.put("a", "a"); there.put("b", "b");
    await o.sync(); await s.sync();
    d.del("a"); d.put("c", "c");
    there.put("a", "changed there"); await o.sync();
    if (back) { there.put("a", "a"); await o.sync(); }
    const s1 = await s.sync(); await s.sync(); await o.sync();
    ok(s1.state === "idle" && d.paths().join() === "b,c" && there.paths().join() === (back ? "b,c" : "a,b,c") && (back || there.text("a") === "changed there"), `My files, full: a file deleted here, changed there${back ? " and changed back: it is deleted there too" : ": what was changed stays in Cloud"}: ` + JSON.stringify([s1.state, d.paths(), there.paths()]));
  }

  // ---- a My files copy whose page storage has no room for the sync's note of a file it is about to make, and the sync cut off
  // just after making it: the file isn't made without its note, so it is the account's once there is room, never held back
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const other = memFiles();
    other.put("x", "from Cloud");
    await new VolumeSync(other, { vid, client: base, repo, device: "dev-b", store: memStore() }).sync();
    const d = FOLDERS.mine("later"), store = memStore(), set = store.set, write = d.sync.write;
    let full = true, cut = true;
    store.set = (k, v) => { if (full && k.endsWith(":pull") && v.includes('["x"')) throw new Error("storage is full"); set(k, v); };
    d.sync.write = (p, b, sha, ident) => write(p, b, sha, ident, async () => { if (cut) throw new Error("the disk failed"); });
    const open = () => { const s = new VolumeSync(d.sync, { vid, client: base, device: "dev-a", store }); s.setRepo(repo); return s; };
    const first = await open().sync(), made = d.text("x");
    full = cut = false;
    const s = await open().sync();
    ok(first.state === "error" && /full/.test(first.message) && made === undefined && s.state === "idle" && d.text("x") === "from Cloud" && !d.held.has("x"),
      "My files: no room to note a file about to be made: not made, said, and the account's once there is room: " + JSON.stringify({ first, made, s, held: [...d.held] }));
  }

  // ---- a file made here by a tab closed before it said whose it is, while another tab's sync kept a later base and found no
  // room for the journal: still known for the account's by its identity, in the journal of the base before
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const d = FOLDERS.mine("later"), store = memStore(), set = store.set, write = d.sync.write;
    let full = false, made;
    store.set = (k, v) => { if (k.endsWith(":pull") && (full || v.includes('"snapshot"'))) throw new Error("storage is full"); set(k, v); };
    const open = (client = base) => { const s = new VolumeSync(d.sync, { vid, client, device: "dev-a", store }); s.setRepo(repo); return s; };
    d.put("x", "one");
    await open().sync();
    d.edit("x", "two");
    // (the first tab's push has landed, and its answer is on its way, as the second one makes x again and is closed)
    d.sync.write = (p, b, sha, ident) => write(p, b, sha, ident, () => { made(); return new Promise(() => {}); });
    const first = await open({ ...base, async commit(...a) {
      const r = await base.commit(...a);
      d.del("x");
      await new Promise((r) => { made = r; void open().sync(); });
      full = true;
      return r;
    } }).sync();
    const cut = d.held.has("x");
    full = false;
    d.sync.write = write;
    const s = await open().sync();
    ok(first.state === "idle" && cut && s.state === "idle" && d.text("x") === "two" && !d.held.has("x") && d.paths().join() === "x",
      "My files: a file made by a tab closed in the middle, the journal of a later base refused: the account's by its identity: " + JSON.stringify({ first, cut, s, held: [...d.held], here: d.paths() }));
  }

  // ---- a file made here, said to be the account's, and the sync stopped before that was written down; then someone else
  // changes it. It is set aside, and nothing remembers it as one the sync made: it is never sent, however many syncs
  // follow, whether or not the folder itself remembers that it was let go
  for (const more of [0, 2]) for (const folder of ["as it is", "one that forgets"]) for (const change of ["edited", "edited and renamed", ...(more ? ["edited and put in another's place"] : [])]) {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const d = FOLDERS.mine("later"), store = memStore(), set = store.set, write = d.sync.write, other = memFiles(), sent = [];
    let line = "";
    store.set = (k, v) => { if (k.endsWith(":pull")) line = v; set(k, v); };
    const edit = repo.edit.bind(repo);
    repo.edit = (from, changes, ...rest) => { for (const c of changes) if (c.bytes) sent.push(dec.decode(c.bytes)); return edit(from, changes, ...rest); };
    const open = () => { const s = new VolumeSync(d.sync, { vid, client: base, device: "dev-a", store }); s.setRepo(repo); return s; };
    if (folder === "one that forgets") d.sync.adopt = async (p, idents) => { if (d.text(p) === undefined || !idents.includes(d.id(p))) return null; d.held.delete(p); return d.id(p); };
    d.put("x", "the account's");
    for (let i = 0; i < more; i++) d.put("y" + i, "more " + i);
    await open().sync();
    const were = sent.length;
    // (taken away by someone else, so the sync writes it back; the page closed once it's there, and the account's)
    const turn = {};
    d.turns.add(turn);
    d.del("x", turn);
    await new Promise((cut) => { d.sync.write = async (...a) => { await write(...a); cut(); await new Promise(() => {}); }; void open().sync(); });
    d.sync.write = write;
    const noted = line.includes(d.id("x")) && !d.held.has("x");
    const made = d.id("x");
    d.edit("x", "someone else's");
    const to = change === "edited" ? "x" : change === "edited and renamed" ? "z" : "y0";
    if (to === "x") d.theirs.set("x", turn);
    else { d.del("x", turn); d.put(to, "someone else's", made); d.theirs.set(to, turn); }
    const one = await open().sync(), after = line, where = d.paths().find((p) => d.text(p) === "someone else's");
    // (the time it was changed at is no longer known, once it was moved)
    d.theirs.clear();
    const two = await open().sync(), three = await open().sync();
    await new VolumeSync(other, { vid, client: base, repo, device: "dev-b", store: memStore() }).sync();
    ok(noted && [one, two, three].every((s) => s.state === "idle") && where !== undefined && d.held.has(where) && d.id(where) === made && !after.includes(made) && !sent.slice(were).includes("someone else's") && d.text("x") === "the account's" && (!more || d.text("y0") === "more 0") && other.paths().length === 1 + more && other.paths().every((p) => other.text(p) !== "someone else's"),
      `My files: a file the sync made, ${change} by someone else, the page closed before (${more} more, the folder ${folder}): set aside, forgotten by the sync, never sent: ` + JSON.stringify({ noted, one, two, three, after, where, here: d.paths(), held: [...d.held], sent: sent.slice(were) }));
  }
  // (…nobody having changed it: no longer looked for either)
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const d = FOLDERS.mine("later"), store = memStore(), set = store.set, write = d.sync.write, other = memFiles();
    let line = "";
    store.set = (k, v) => { if (k.endsWith(":pull")) line = v; set(k, v); };
    const open = () => { const s = new VolumeSync(d.sync, { vid, client: base, device: "dev-a", store }); s.setRepo(repo); return s; };
    other.put("x", "from Cloud");
    other.put("y", "too");
    await new VolumeSync(other, { vid, client: base, repo, device: "dev-b", store: memStore() }).sync();
    // (y can't be written yet, so the base stays where it was)
    await new Promise((cut) => { d.sync.write = async (...a) => { await write(...a); cut(); await new Promise(() => {}); }; void open().sync(); });
    d.sync.write = (p, ...a) => (p === "y" ? Promise.reject(new DOMException("the disk failed", "AbortError")) : write(p, ...a));
    const lastSaid = () => line.trim().split("\n").findLast((l) => l.startsWith('["x"')) ?? ""; // (a later line of x stands for those before it)
    const before = lastSaid().includes(d.id("x")), s = await open().sync(), after = !!JSON.parse(lastSaid())[3]?.includes(d.id("x")); // (the fifth part says only what it was made as)
    d.sync.write = write;
    const last = await open().sync();
    ok(before && s.state === "error" && !after && last.state === "idle" && d.names() === "x,y" && d.held.size === 0, "My files: a file the sync made and said was the account's: its identity isn't kept past the next sync: " + JSON.stringify({ before, s, after, last, line }));
  }
  // (a file held back is given to no account, though a sync made it once: only the person moves it)
  {
    const b = { account: "a", vid: "v", at: 1, held: ["f1"], owners: { b: ["f2"] } };
    ok(claimFor(b, "a", ["f1"]) === undefined && claimFor(b, "a", ["f2"]) === undefined && JSON.stringify(claimFor(b, "a", ["f1", "f2", "f3"]).owners) === '{"b":["f2"],"a":["f3"]}' && JSON.stringify(claimFor({ ...b, held: [] }, "a", ["f1"]).owners.a) === '["f1"]',
      "My files: what is held back, or another account's, isn't given to this one");
  }

  // ---- a conflict copy another tab makes, and is closed, as this tab finds none of that name: still said, by the next one
  for (const when of ["as this tab has looked for it", "after this tab has taken it off the list"]) {
    const kept = new Map(), base = memClient(), d = await pair("memory", { clients: [base, base], store: { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v) } }), { sha, rename } = d.b.sync;
    const list = (l) => { for (const k of kept.keys()) if (k.endsWith(":copies")) kept.set(k, l.length ? JSON.stringify(l) : ""); };
    d.a.put("x", "one");
    await d.sa.sync();
    await d.sb.sync();
    d.a.put("x", "two from a");
    await d.sa.sync();
    d.b.put("x", "edited");
    if (when.startsWith("after")) d.b.sync.rename = async (...a) => { list([]); return rename(...a); };
    const offline = { client: { ...base, push: () => Promise.reject(new CloudError(503, "unavailable", "injected")) } };
    const closed = await d.open(offline).sync();
    d.b.sync.rename = rename;
    if (when.startsWith("as")) {
      // (that copy deleted; this tab looks for it, and the other makes one of its name before it hears that it is gone)
      d.b.del(COPY);
      d.b.sync.sha = async (p) => {
        const r = await sha(p);
        if (p === COPY && r === null) { d.b.sync.sha = sha; list([COPY]); d.b.put(COPY, "edited again"); }
        return r;
      };
      const s = await d.open().sync();
      ok(d.b.sync.sha === sha && s.state === "idle" && !s.conflicts.includes(COPY), "(this tab found none: " + JSON.stringify(s) + ")");
      d.b.sync.sha = sha;
    }
    const s = await d.open().sync(), again = await d.open().sync();
    ok(closed.state === "error" && d.b.text(COPY) !== undefined && s.state === "idle" && s.conflicts.join() === COPY && again.conflicts.length === 0, `a conflict copy made by another tab, closed since, ${when}: said once by the next: ` + JSON.stringify({ closed, s, again }));
  }

  // ---- My files: a file that isn't the account's, with the bytes of one that is. Nothing done to it is done to the account's
  const twoOf = async (before) => {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const d = FOLDERS.mine("later"), store = memStore(), other = memFiles();
    const open = () => { const s = new VolumeSync(d.sync, { vid, client: base, device: "dev-a", store }); s.setRepo(repo); return s; };
    const sb = new VolumeSync(other, { vid, client: base, repo, device: "dev-b", store: memStore() });
    for (const [p, t] of Object.entries(before)) other.put(p, t);
    await sb.sync();
    return { d, other, open, sa: open(), sb };
  };
  for (const text of ["", "the same"]) for (const how of ["there before", "made just after the listing", "put where the account's was"]) {
    const { d, other, sa, sb } = await twoOf({ "todo.txt": text }), mine = () => d.keep("todo.txt", text);
    if (how === "there before") mine();
    else if (how === "put where the account's was") { await sa.sync(); mine(); }
    else d.onList = mine;
    const s = await sa.sync(), p = await sa.pending(), kept = d.held.has("todo.txt");
    d.del("todo.txt");
    const gone = await sa.pending(), t = await sa.sync();
    await sb.sync();
    ok(s.state === "idle" && p.count === 0 && kept && gone.count === 0 && t.state === "idle" && other.text("todo.txt") === text && d.text("todo.txt") === text && !d.held.has("todo.txt"),
      `My files: another's file with the account's bytes (${text || "empty"}, ${how}), deleted: the account's stays, and is written here: ` + JSON.stringify({ s, p, gone, t, there: other.paths(), here: d.paths() }));
    mine();
    await sa.sync();
    d.edit("todo.txt", "local only");
    const u = await sa.sync(), copy = "todo (conflict, dev-a).txt";
    await sb.sync();
    ok(u.state === "idle" && d.text("todo.txt") === text && d.text(copy) === "local only" && d.held.has(copy) && other.paths().join() === "todo.txt" && other.text("todo.txt") === text,
      `…then one like it edited (${text || "empty"}, ${how}): never sent, and beside the account's: ` + JSON.stringify({ u, here: d.paths(), there: other.paths().map((x) => x + "=" + other.text(x)) }));
  }
  {
    // (edited in the same sync's time, made just after the listing)
    const { d, other, sa, sb } = await twoOf({ "todo.txt": "" });
    d.onList = () => d.keep("todo.txt", "");
    await sa.sync();
    d.edit("todo.txt", "local only");
    const s = await sa.sync();
    await sb.sync();
    ok(s.state === "idle" && other.text("todo.txt") === "" && other.paths().length === 1 && [...d.held].map((p) => d.text(p)).join() === "local only", "My files: another's empty file made during a pull of an empty one, then edited: never sent: " + JSON.stringify({ s, there: other.paths().map((x) => x + "=" + other.text(x)), held: [...d.held] }));
  }
  // (…a new file of the person's own in its place: both are kept)
  {
    const { d, other, sa, sb } = await twoOf({ x: "the account's" });
    d.keep("x", "the account's");
    await sa.sync();
    d.put("x", "new here");
    const s = await sa.sync(), copy = "x (conflict, dev-a)";
    await sb.sync();
    ok(s.state === "idle" && s.conflicts.join() === copy && [d, other].every((f) => f.text("x") === "the account's" && f.text(copy) === "new here"), "My files: the person's own new file where another's with the account's bytes was: both kept: " + JSON.stringify({ s, there: other.paths().map((x) => x + "=" + other.text(x)) }));
  }
  // (…deleted after a sync that found it so was cut off, its base not kept)
  {
    const { d, other, open, sb } = await twoOf({ a: "one", b: "two" }), write = d.sync.write;
    d.keep("a", "one");
    d.keep("b", "someone else's"); // (in the way of b, so b is written after a is looked at)
    d.sync.write = (p, ...x) => (p === "b" ? Promise.reject(new DOMException("the disk failed", "AbortError")) : write(p, ...x));
    const first = await open().sync();
    d.sync.write = write;
    d.del("a");
    const s = await open().sync();
    await sb.sync();
    ok(first.state === "error" && s.state === "idle" && [d, other].every((f) => f.text("a") === "one" && f.text("b") === "two"), "My files: another's file with the account's bytes, deleted after a sync cut off: the account's stays: " + JSON.stringify({ first, s, here: d.paths(), there: other.paths() }));
  }

  // (…deleted between a pull's look at its bytes and at whose it is)
  {
    const { d, other, sa, sb } = await twoOf({ x: "one" }), { owned } = d.sync;
    d.onList = () => d.keep("x", "one");
    d.sync.owned = (p) => { d.sync.owned = owned; d.del("x"); return owned(p); };
    await sa.sync();
    const s = await sa.sync();
    await sb.sync();
    ok(s.state === "idle" && d.text("x") === "one" && other.text("x") === "one", "My files: another's file with the account's bytes, deleted just as a pull asks whose it is: the account's stays: " + JSON.stringify({ s, here: d.paths(), there: other.paths() }));
  }
  // (…removed here and noted as the person's (keepRemoved), put back, noted again, and then removed by another account: it
  //  isn't the person's removal any more. Never put back, it still is)
  for (const back of [true, false]) {
    const { d, other, sa, sb } = await twoOf({ x: "one", y: "two" });
    await sa.sync();
    const id = d.id("x");
    d.del("x");
    await sa.keepRemoved();
    if (back) { d.put("x", "one", id); await sa.keepRemoved(); d.turns.add("b"); d.del("x", "b"); } else d.turns.add("b");
    await sa.keepRemoved();
    const s = await sa.sync();
    await sb.sync();
    ok(s.state === "idle" && d.text("x") === (back ? "one" : undefined) && other.text("x") === (back ? "one" : undefined) && other.text("y") === "two", `My files: a removal noted as the person's, ${back ? "the file put back, then removed by another account: it stays in Cloud and comes back" : "another account in since: still theirs"}: ` + JSON.stringify({ s, here: d.paths(), there: other.paths() }));
  }
  // (…a file of the account's, another account's by the time its bytes are read, and set apart again as it is asked about)
  {
    const { d, other, sa, sb } = await twoOf({}), { foreign } = d.sync;
    d.put("x", "someone else's");
    let asked = 0;
    d.sync.foreign = async (p) => { if (++asked === 2) d.held.add("x"); return foreign(p); };
    const s = await sa.sync();
    await sb.sync();
    ok(asked >= 2 && s.state === "idle" && other.paths().length === 0 && d.held.has("x"), "My files: a file held back just after it was read for sending: not sent: " + JSON.stringify({ s, asked, there: other.paths() }));
  }

  // ---- …and a file a sync made here and was cut off before saying whose it is: the account's by its identity, edited or
  // renamed since, and never another put in its place with the same bytes
  for (const [how, then, want] of [
    ["as it was", () => {}, { here: "x=one", held: "", there: "x=one" }],
    ["edited", (d) => d.edit("x", "one, edited"), { here: "x=one, edited", held: "", there: "x=one, edited" }],
    ["renamed", (d) => { const id = d.id("x"); d.del("x"); d.keep("y", "one", id); }, { here: "y=one", held: "", there: "y=one" }],
    ["replaced by another with its bytes", (d) => { d.del("x"); d.keep("x", "one"); }, { here: "x=one", held: "x", there: "x=one" }],
  ]) {
    const { d, other, open, sb } = await twoOf({ x: "one" }), write = d.sync.write;
    d.sync.write = (p, b, sha, ident) => write(p, b, sha, ident, async () => { throw new DOMException("the disk failed", "AbortError"); });
    const first = await open().sync(), made = d.text("x"), held = d.held.has("x");
    d.sync.write = write;
    then(d);
    const s = await open().sync();
    await sb.sync();
    const is = { here: d.paths().map((p) => p + "=" + d.text(p)).join("|"), held: [...d.held].join("|"), there: other.paths().map((p) => p + "=" + other.text(p)).join("|") };
    const sorted = (o) => JSON.stringify(Object.values(o).map((x) => x.split("|").sort()));
    ok(first.state === "error" && made === "one" && held && s.state === "idle" && sorted(is) === sorted(want), `My files: a file made by a sync cut off just then, ${how}: ` + JSON.stringify({ first, s, is }));
  }

  // (…another account's by the time the next sync looks, which sets it aside and is cut off too: never the account's again)
  {
    const { d, other, open, sb } = await twoOf({ x: "one", z: "two" }), write = d.sync.write;
    d.sync.write = (p, b, sha, ident) => write(p, b, sha, ident, async () => { throw new DOMException("the disk failed", "AbortError"); });
    await open().sync();
    d.edit("x", "someone else's");
    d.theirs.set("x", {});
    d.sync.write = (p, ...x) => (p === "z" ? Promise.reject(new DOMException("the disk failed", "AbortError")) : write(p, ...x));
    const first = await open().sync(), copy = "x (conflict, dev-a)", held = d.held.has(copy);
    d.sync.write = write;
    const s = await open().sync();
    await sb.sync();
    ok(first.state === "error" && held && s.state === "idle" && d.held.has(copy) && d.text(copy) === "someone else's" && d.text("x") === "one" && other.paths().join() === "x,z",
      "My files: a file made by a sync cut off, then changed by another account and set aside: never sent: " + JSON.stringify({ first, s, held: [...d.held], there: other.paths() }));
  }
  // (…made by another tab after this one had begun, and that tab closed just then)
  {
    const { d, open } = await twoOf({ x: "one" }), { write, list } = d.sync;
    let making, began = new Promise((r) => (making = r)), once = true;
    d.sync.write = (p, b, sha, ident) => write(p, b, sha, ident, () => { making(); return new Promise(() => {}); });
    const gone = open();
    d.sync.list = async (...sets) => { const l = await list(...sets); if (once) { once = false; d.sync.list = list; void gone.sync(); await began; d.sync.write = write; } return l; };
    const s = await open().sync();
    ok(s.state === "idle" && d.text("x") === "one" && !d.held.has("x") && d.paths().join() === "x", "My files: a file another tab was making as it was closed: the account's: " + JSON.stringify({ s, held: [...d.held], here: d.paths() }));
  }

  // ---- a notebook just pulled, saved by the person through another tab before the sync has read it back: their edit goes up
  {
    const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), repo = await VolumeSync.open(base, mockCore, vid, pass);
    const nb = (code) => JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: [code] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
    const other = memFiles();
    other.put("n.ipynb", nb("1 + 1"));
    const sb = new VolumeSync(other, { vid, client: base, repo, device: "dev-b", store: memStore() });
    await sb.sync();
    const mem = memWorkspace(), store = memStore(), doc = (e) => ({ ...JSON.parse(dec.decode(e.bytes)), rev: e.rev });
    let save = true;
    const ws = { ...mem,
      list: async (root) => [...mem.entries.values()].filter((e) => root === "/" || e.path.startsWith(root + "/")),
      contents: async (e) => (e.kind === "notebook" ? doc(e) : e.bytes),
      read: async (p) => { const e = mem.entries.get(p), { rev, ...content } = doc(e); return { entry: { ...e }, content, rev }; },
      async create(p, o) {
        await mem.create(p, o);
        const e = { ...mem.entries.get(p) };
        // (the page's autosave: the document's next revision, its entry's time as it was)
        if (save) { save = false; const now = doc(e); now.cells[0].code = "2 + 2"; mem.entries.set(p, { ...e, rev: e.rev + 1, bytes: enc.encode(JSON.stringify(now)) }); }
        return e;
      } };
    const sa = new VolumeSync(myFilesFiles(ws, { scope: vid, store }), { vid, client: base, device: "dev-a", store });
    sa.setRepo(repo);
    const s = await sa.sync(), p = await sa.pending(), t = await sa.sync();
    await sb.sync();
    ok(!save && s.state === "idle" && t.state === "idle" && t.conflicts.length === 0 && other.text("n.ipynb").includes("2 + 2") && (p.count === 1 || s.generation === 2),
      "My files: a notebook saved in another tab just after a sync made it: the edit is counted, and sent: " + JSON.stringify({ s, p, t, there: other.text("n.ipynb").slice(0, 200) }));
  }

  // ---- a file renamed, and renamed back, and then edited by another account in this browser (my-files-ws.ts, asked whose
  // doing it was, with when each account was in): what Cloud has of it stays there, under the other name
  for (const lost of [false, true]) {
    const ws = memWorkspace(), store = memStore(), client = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(client, mockCore, pass), other = memFiles(), not = new Set();
    let clock = 1000, turn = null, late = null, lose = false;
    ws.list = async (root) => [...ws.entries.values()].filter((e) => root === "/" || e.path.startsWith(root + "/"));
    const commit = async (...a) => { if (!lose) return client.commit(...a); lose = false; late = () => client.commit(...a); throw new CloudError(503, "unavailable", "timed out"); };
    const files = myFilesFiles(ws, { scope: vid, store, owned: async () => (e) => !not.has(e.fid), disown: async (e) => void not.add(e.fid), away: async (at) => !!turn && (at === null || (at >= turn[0] && at <= turn[1])) });
    const open = async (f, c, device, s) => new VolumeSync(f, { vid, client: c, repo: await VolumeSync.open(client, mockCore, vid, pass), device, store: s, now: () => ++clock });
    const a = await open(files, { ...client, commit }, "dev-a", store), touch = (p) => { ws.entries.get(p).updated = clock; };
    await ws.create("/notes", { content: enc.encode("mine") }); touch("/notes");
    await a.sync();
    await ws.rename("/notes", "/deep");
    lose = lost;
    const sent = await a.sync();
    await ws.rename("/deep", "/notes");
    await late?.();
    turn = [clock + 5, clock + 50]; clock += 20;
    await ws.write("/notes", enc.encode("theirs")); touch("/notes");
    clock += 100;
    const s = await a.sync();
    await a.sync();
    await (await open(other, client, "dev-c", memStore())).sync();
    const here = [...ws.entries.values()].filter((e) => e.kind === "file" && !e.trashed).map((e) => e.path + "=" + dec.decode(e.bytes)).sort().join(" ");
    ok(sent.state === (lost ? "error" : "idle") && s.state === "idle" && other.paths().map((p) => p + "=" + other.text(p)).join() === "deep=mine" && here === "/deep=mine /notes=theirs",
      `My files: renamed and back, then edited by another account${lost ? ", the rename's reply lost" : ""}: Cloud keeps what it had, and the other's isn't sent, and both are here: ` + JSON.stringify([s.state, other.paths(), here]));
  }

  // ---- what counts as deleted here, where another account was in too: Trash says so of the very files in it, and
  // nothing of others that had their names; no clock is asked which came first
  {
    const make = async () => {
      const ws = memWorkspace(), kept = new Map(), store = { get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), all: () => [...kept] }, client = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(client, mockCore, pass), not = new Set();
      const d = { ws, store, client, clock: 1000, turn: null, late: null, lose: false, fail: false, bins: 0 };
      ws.list = async (root, o) => [...ws.entries.values()].filter((e) => (root === "/" ? !e.path.startsWith("/Trash/") : e.path.startsWith(root + "/")) && (o?.recursive || e.path.lastIndexOf("/") === (root === "/" ? 0 : root.length)));
      // (what a sync removes is in Trash too, and one name may be refused)
      const { remove, create, write } = ws, no = (path) => { if (path === d.refuse) { d.refuse = null; throw new DOMException("the disk failed", "AbortError"); } };
      ws.write = async (path, ...a) => { no(path); await write(path, ...a); const entry = { ...ws.entries.get(path) }; return { entry, rev: entry.rev }; };
      ws.remove = async (path, ...a) => { const was = [...ws.entries].filter(([p]) => p === path || p.startsWith(path + "/")); await remove(path, ...a); for (const [p, e] of was) ws.entries.set(p, e); d.bin(path); };
      ws.create = async (path, o) => { if (path === d.cut) { d.cut = null; await create(path, o); not.add(ws.entries.get(path).fid); throw new DOMException("the page closed", "AbortError"); } no(path); return create(path, o); };
      const commit = async (...a) => { if (d.fail) { d.fail = false; throw new CloudError(503, "unavailable", "injected"); } if (!d.lose) return client.commit(...a); d.lose = false; d.late = () => client.commit(...a); throw new CloudError(503, "unavailable", "timed out"); };
      const files = myFilesFiles(ws, { scope: vid, store, owned: async () => (e) => !not.has(e.fid), adopt: async (e) => void (e && not.delete(e.fid)), disown: async (e) => void not.add(e.fid), away: async (at) => !!d.turn && (at === null || (at >= d.turn[0] && at <= d.turn[1])) });
      // (two changes of a file named "both" are put together by its lines, and of one named "both, and a copy" mine is kept too)
      const merge = (path, ...of) => { const [b, m, t] = of.map((x) => dec.decode(x).split("|")); return path.startsWith("both") ? { bytes: enc.encode(b.map((x, i) => (m[i] === x ? t[i] : m[i])).join("|")), ...(path === "both" ? {} : { keepCopy: true }) } : null; };
      const open = async (f, c, device, s) => new VolumeSync(f, { vid, client: c, repo: await VolumeSync.open(client, mockCore, vid, pass), device, store: s, now: () => ++d.clock, merge });
      d.files = files;
      d.sync = await open(files, { ...client, commit }, "dev-a", store);
      d.write = async (path, text) => { const e = ws.entries.get(path); if (e) await ws.write(path, enc.encode(text)); else await ws.create(path, { content: enc.encode(text) }); ws.entries.get(path).updated = d.clock; };
      // (a file, or a folder with what's in it, put in Trash)
      d.bin = (path) => {
        const top = "/Trash/" + ++d.bins;
        if (!ws.entries.has(path)) ws.folder(path);
        ws.move(path, top);
        ws.entries.get(top).trashed = { from: path, at: ++d.clock, id: "bin-" + d.bins };
      };
      // (another account in this browser for a while, which writes `text` over the file)
      d.other = async (path, text) => { d.turn = [d.clock + 5, d.clock + 50]; d.clock += 20; if (path) await d.write(path, text); d.clock += 100; };
      d.here = () => [...ws.entries.values()].filter((e) => e.kind === "file" && !e.path.startsWith("/Trash/")).map((e) => e.path.slice(1) + "=" + dec.decode(e.bytes)).sort().join(" ");
      d.there = memFiles();
      d.elsewhere = await open(d.there, client, "dev-c", memStore());
      d.cloud = async () => { await d.elsewhere.sync(); return d.there.paths().map((p) => p + "=" + d.there.text(p)).join(" "); };
      return d;
    };
    const before = {
      "one of that name before": async (d) => { await d.write("/deep", "old"); await d.sync.sync(); d.bin("/deep"); await d.sync.sync(); },
      "…the clock set back": async (d) => { await d.write("/deep", "old"); await d.sync.sync(); d.clock += 1e6; d.bin("/deep"); await d.sync.sync(); d.clock -= 1e6; },
      "two of that name before": async (d) => { for (const t of ["old", "older"]) { await d.write("/deep", t); await d.sync.sync(); d.bin("/deep"); await d.sync.sync(); } },
      "…neither in sync before": async (d) => { for (const t of ["old", "older"]) { await d.write("/deep", t); d.bin("/deep"); } },
      "one of that name before, from another device": async (d) => { d.there.put("deep", "old"); await d.elsewhere.sync(); await d.sync.sync(); d.there.del("deep"); await d.elsewhere.sync(); d.bin("/deep"); await d.sync.sync(); },
    };
    for (const [what, first] of Object.entries(before)) for (const lost of [false, true]) {
      const d = await make();
      await first(d);
      await d.write("/notes", "mine");
      await d.sync.sync();
      await d.ws.rename("/notes", "/deep");
      d.lose = lost;
      const sent = await d.sync.sync();
      await d.ws.rename("/deep", "/notes");
      await d.late?.();
      await d.other("/notes", "theirs");
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud();
      ok(sent.state === (lost ? "error" : "idle") && s.state === "idle" && cloud === "deep=mine" && d.here() === "deep=mine notes=theirs", `My files: what counts as deleted here, ${what}${lost ? ", a reply lost" : ""}: ` + JSON.stringify([s.state, cloud, d.here()]));
    }
    // (in a folder that was deleted before)
    for (const lost of [false, true]) {
      const d = await make();
      await d.write("/d/x", "old");
      await d.sync.sync();
      d.bin("/d");
      await d.sync.sync();
      await d.write("/d/x", "mine");
      d.lose = lost;
      await d.sync.sync();
      await d.late?.();
      await d.ws.rename("/d/x", "/y");
      await d.other("/y", "theirs");
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud();
      ok(s.state === "idle" && cloud === "d/x=mine" && d.here() === "d/x=mine y=theirs", `My files: what counts as deleted here, in a folder${lost ? ", a reply lost" : ""}: ` + JSON.stringify([s.state, cloud, d.here()]));
    }
    // (one that came from another device under a name deleted here before, renamed before the next sync)
    {
      const d = await make();
      await d.write("/deep", "old");
      await d.sync.sync();
      d.bin("/deep");
      await d.sync.sync();
      await d.elsewhere.sync();
      d.there.put("deep", "mine");
      await d.elsewhere.sync();
      await d.sync.sync();
      await d.ws.rename("/deep", "/notes");
      await d.other("/notes", "theirs");
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud();
      ok(s.state === "idle" && cloud === "deep=mine" && d.here() === "deep=mine notes=theirs", "My files: what counts as deleted here, one from another device: " + JSON.stringify([s.state, cloud, d.here()]));
    }
    // (renamed, and the push that says so fails; edited by another account before the next one)
    {
      const d = await make();
      await d.write("/deep", "old");
      await d.sync.sync();
      d.bin("/deep");
      await d.sync.sync();
      await d.write("/deep", "mine");
      await d.sync.sync();
      await d.ws.rename("/deep", "/notes");
      d.fail = true;
      const first = await d.sync.sync();
      await d.other("/notes", "theirs");
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud();
      ok(first.state === "error" && s.state === "idle" && cloud === "deep=mine" && d.here() === "deep=mine notes=theirs", "My files: what counts as deleted here, a push that failed: " + JSON.stringify([first.state, s.state, cloud, d.here()]));
    }
    // (what was in Trash is there no more: emptied, or put back beside the file, between two syncs)
    for (const how of ["emptied", "one put back"]) for (const goes of [true, false]) {
      const d = await make();
      await d.write("/deep", "old");
      await d.sync.sync();
      d.bin("/deep");
      await d.sync.sync();
      await d.write("/deep", "mine");
      await d.sync.sync();
      if (how === "emptied") d.ws.entries.delete("/Trash/1");
      else { d.ws.move("/Trash/1", "/deep (restored)"); delete d.ws.entries.get("/deep (restored)").trashed; }
      if (goes) await d.ws.rename("/deep", "/notes");
      await d.other(goes ? "/notes" : null, "theirs");
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud(), also = how === "emptied" ? [] : ["deep (restored)=old"];
      ok(s.state === "idle" && cloud === ["deep=mine", ...also].join(" ") && d.here() === [...also, "deep=mine", ...(goes ? ["notes=theirs"] : [])].sort().join(" "), `My files: what counts as deleted here, Trash ${how}${goes ? "" : ", the file still here"}: ` + JSON.stringify([s.state, cloud, d.here()]));
    }
    // (deleted by the person since it was in sync: deleted in Cloud, whatever else Trash has, and whatever the clock says)
    for (const old of [0, 1, 2]) for (const back of [0, 1e6]) for (const lost of [false, true]) {
      const d = await make();
      for (let i = 0; i < old; i++) { await d.write("/deep", "old " + i); await d.sync.sync(); d.bin("/deep"); await d.sync.sync(); }
      await d.write("/deep", "mine");
      await d.write("/keep", "kept");
      await d.sync.sync();
      d.clock += 1e6 - back;
      await d.other(null);
      d.bin("/deep");
      d.lose = lost;
      await d.sync.sync();
      await d.late?.();
      const s = await d.sync.sync(), cloud = await d.cloud();
      ok(s.state === "idle" && cloud === "keep=kept" && d.here() === "keep=kept", `My files: a file deleted here after another account was in (${old} of its name before${back ? ", the clock set back" : ""}${lost ? ", the reply lost" : ""}): deleted in Cloud: ` + JSON.stringify([s.state, cloud, d.here()]));
    }
    // (a folder deleted, one of its files made again, and the push that says so fails: the others stay deleted)
    {
      const d = await make();
      for (const p of ["/d/x", "/d/y", "/keep"]) await d.write(p, "one");
      await d.sync.sync();
      await d.other(null);
      d.bin("/d");
      await d.write("/d/x", "two");
      d.fail = true;
      const first = await d.sync.sync(), s = await d.sync.sync(), cloud = await d.cloud();
      ok(first.state === "error" && s.state === "idle" && cloud === "d/x=two keep=one" && d.here() === "d/x=two keep=one", "My files: a folder deleted, one file of it made again, after another account was in; the push fails once: the others are deleted: " + JSON.stringify([first.state, s.state, cloud, d.here()]));
    }
    // (a record without the files' identities, as an older page writes it: whose doing it was isn't known, and the file is back)
    const record = (d, change) => { let n = 0; for (const [k, v] of d.store.all()) if (v.startsWith("{") && v.includes('"idents":')) { const b = JSON.parse(v); change(b); d.store.set(k, JSON.stringify(b)); n++; } if (n !== 1) throw new Error("records changed: " + n); return d.sync.fresh(); };
    {
      const d = await make();
      await d.write("/deep", "mine");
      await d.sync.sync();
      await record(d, (b) => { delete b.idents; });
      await d.other(null);
      d.bin("/deep");
      const s = await d.sync.sync(), back = d.here();
      d.bin("/deep");
      await d.sync.sync();
      const cloud = await d.cloud();
      ok(s.state === "idle" && back === "deep=mine" && cloud === "" && d.here() === "", "My files: a file deleted here, by a record without identities: back, and deleted the next time: " + JSON.stringify([s.state, back, cloud, d.here()]));
    }
    // (each: what happens, and what Cloud has and what is here in the end)
    const old = async (d, path = "/deep") => { await d.write(path, "old"); await d.sync.sync(); d.bin(path); await d.sync.sync(); };
    const moved = async (d) => { await d.ws.rename("/deep", "/notes"); await d.other("/notes", "theirs"); }, both = ["deep=mine", "deep=mine notes=theirs"];
    const rows = {
      "in a folder deleted before, renamed, the push fails and Trash is emptied": [async (d) => {
        await old(d, "/d/old"); d.bin("/d"); await d.sync.sync();
        await d.write("/d/x", "mine"); await d.sync.sync();
        await d.ws.rename("/d/x", "/notes"); d.fail = true; await d.sync.sync();
        for (const p of [...d.ws.entries.keys()]) if (p.startsWith("/Trash/")) d.ws.entries.delete(p);
        await d.other("/notes", "theirs");
      }, "d/x=mine", "d/x=mine notes=theirs"],
      "a pull put a file of its folder's name in Trash": [async (d) => {
        await d.write("/d", "old"); await d.sync.sync(); await d.elsewhere.sync();
        d.there.del("d"); d.there.put("d/x", "mine"); await d.elsewhere.sync(); await d.sync.sync();
        await d.ws.rename("/d/x", "/notes"); await d.other("/notes", "theirs");
      }, "d/x=mine", "d/x=mine notes=theirs"],
      "one a pull brought before it failed": [async (d) => {
        await old(d); await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync();
        d.there.put("deep", "mine"); d.there.put("z", "last"); await d.elsewhere.sync();
        d.refuse = "/z"; if ((await d.sync.sync()).state !== "error" || !d.here().includes("deep=mine")) throw new Error("the pull didn't fail as it was to");
        await moved(d);
      }, "deep=mine keep=one z=last", "deep=mine keep=one notes=theirs z=last"],
      "one a pull brought before it failed, deleted by the person": [async (d) => {
        await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync();
        d.there.put("deep", "mine"); d.there.put("z", "last"); await d.elsewhere.sync();
        d.refuse = "/z"; await d.sync.sync();
        await d.other(null); d.bin("/deep");
      }, "keep=one z=last", "keep=one z=last"],
      "one a pull brought before it failed, deleted by the person, and the push fails once": [async (d) => {
        await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync();
        d.there.put("deep", "mine"); d.there.put("z", "last"); await d.elsewhere.sync();
        d.refuse = "/z"; await d.sync.sync();
        await d.other(null); d.bin("/deep"); d.fail = true; if ((await d.sync.sync()).state !== "error") throw new Error("the push didn't fail");
      }, "keep=one z=last", "keep=one z=last"],
      "another of its name deleted since, the clock set back, and it by another account": [async (d) => {
        await d.write("/deep", "mine"); await d.sync.sync();
        await d.ws.rename("/deep", "/y"); await d.write("/deep", "temp"); d.clock += 1e6; d.bin("/deep"); d.clock -= 1e6;
        await d.ws.rename("/y", "/deep");
        d.turn = [d.clock, d.clock + 50]; d.bin("/deep"); d.clock += 100;
      }, "deep=mine", "deep=mine"],
      "a folder deleted, and made again in another spelling; the push fails once": [async (d) => {
        await d.write("/e\u0301/x", "mine"); await d.sync.sync(); await d.other(null);
        d.bin("/e\u0301"); await d.write("/\u00e9/y", "two"); d.fail = true; await d.sync.sync();
      }, "\u00e9/y=two", "\u00e9/y=two"],
      "renamed, and another put in its place and deleted": [async (d) => {
        await d.write("/deep", "mine"); await d.sync.sync();
        await d.ws.rename("/deep", "/notes"); await d.write("/deep", "another"); d.bin("/deep"); await d.other("/notes", "theirs");
      }, ...both],
      "…a push failing in between": [async (d) => {
        await d.write("/deep", "mine"); await d.sync.sync();
        await d.ws.rename("/deep", "/notes"); await d.write("/deep", "another"); d.fail = true; await d.sync.sync(); d.bin("/deep"); await d.other("/notes", "theirs");
      }, ...both],
      "its folder renamed and then deleted": [async (d) => {
        await d.write("/d/x", "mine"); await d.write("/keep", "one"); await d.sync.sync(); await d.other(null);
        d.ws.move("/d", "/e"); d.bin("/e");
      }, "keep=one", "keep=one"],
      "a record from before, with another of its name in Trash": [async (d) => {
        await old(d); await d.write("/deep", "mine"); await d.sync.sync(); await record(d, (b) => { delete b.idents; }); await moved(d);
      }, ...both],
      "an older page synced since, and knows of no identities": [async (d) => {
        await d.write("/deep", "first"); await d.sync.sync();
        // (it sent another file's text, and left the first one's identity where it was)
        const is = d.ws.entries.get("/deep").fid; let had;
        d.bin("/deep"); await d.write("/deep", "mine"); await d.sync.sync();
        await record(d, (b) => { had = b.idents.deep; b.idents.deep = [createHash("sha256").update("first").digest("hex"), is]; });
        if (had?.[1] === is) throw new Error("the same file");
        await moved(d);
      }, ...both],
      "an older page synced since, and knows of no identities; changed since, and the push fails after a pull": [async (d) => {
        await d.write("/deep", "first"); await d.sync.sync();
        // (it sent another file's text, and left the first one's identity where it was)
        const is = d.ws.entries.get("/deep").fid; let had;
        d.bin("/deep"); await d.write("/deep", "mine"); await d.sync.sync();
        await record(d, (b) => { had = b.idents.deep; b.idents.deep = [createHash("sha256").update("first").digest("hex"), is]; });
        if (had?.[1] === is) throw new Error("the same file");
        await d.elsewhere.sync(); d.there.put("z", "last"); await d.elsewhere.sync(); await d.write("/deep", "mine 2"); d.fail = true;
        if ((await d.sync.sync()).state !== "error" || d.here() !== "deep=mine 2 z=last") throw new Error("not as it was to be: " + d.here());
        await moved(d);
      }, "deep=mine z=last", "deep=mine notes=theirs z=last"],
      "deleted, and Trash emptied": [async (d) => {
        await d.write("/deep", "mine"); await d.sync.sync(); await d.other(null); d.bin("/deep"); d.ws.entries.delete("/Trash/1");
      }, "deep=mine", "deep=mine"],
      "replaced by another saved over it": [async (d) => {
        await d.write("/deep", "first"); await d.sync.sync();
        d.ws.entries.delete("/deep"); await d.write("/deep", "mine"); await d.sync.sync(); await moved(d);
      }, ...both],
      "replaced by another saved over it, and that one deleted by the person": [async (d) => {
        await d.write("/deep", "first"); await d.sync.sync(); await d.other(null);
        d.ws.entries.delete("/deep"); await d.write("/deep", "mine"); await d.sync.sync(); d.bin("/deep");
      }, "", ""],
      "in a folder deleted and put back": [async (d) => {
        await d.write("/d/x", "mine"); await d.sync.sync(); d.bin("/d");
        d.ws.move("/Trash/1", "/d"); delete d.ws.entries.get("/d").trashed;
        await d.ws.rename("/d/x", "/notes"); await d.other("/notes", "theirs");
      }, "d/x=mine", "d/x=mine notes=theirs"],
      "deleted by another account, and then, back, by the person": [async (d) => {
        await d.write("/deep", "mine"); await d.write("/keep", "one"); await d.sync.sync();
        d.turn = [d.clock, d.clock + 50]; d.bin("/deep"); d.clock += 100; await d.sync.sync();
        if (d.here() !== "deep=mine keep=one") throw new Error("not back: " + d.here());
        d.bin("/deep");
      }, "keep=one", "keep=one"],
      "new here, its push's answer lost, and deleted": [async (d) => {
        await d.write("/keep", "one"); await d.sync.sync(); await d.write("/deep", "mine"); d.lose = true; await d.sync.sync(); await d.late(); await d.other(null); d.bin("/deep");
      }, "keep=one", "keep=one"],
      "a conflict copy, deleted": [async (d) => {
        await d.write("/deep", "first"); await d.sync.sync(); await d.elsewhere.sync(); d.there.put("deep", "there"); await d.elsewhere.sync(); await d.write("/deep", "mine"); await d.sync.sync();
        if (d.here() !== "deep (conflict, dev-a)=mine deep=there") throw new Error("no conflict: " + d.here());
        await d.other(null); d.bin("/deep (conflict, dev-a)");
      }, "deep=there", "deep=there"],
      "one a sync made and was cut off, taken up by the next, and deleted": [async (d) => {
        await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync(); d.there.put("deep", "mine"); await d.elsewhere.sync();
        d.cut = "/deep"; const first = await d.sync.sync(), s = await d.sync.sync();
        if (first.state !== "error" || s.state !== "idle" || d.here() !== "deep=mine keep=one") throw new Error("not taken up: " + JSON.stringify([first, s, d.here()]));
        await d.other(null); d.bin("/deep");
      }, "keep=one", "keep=one"],
      "written back, then replaced by one with the same bytes": [async (d) => {
        await d.write("/deep", "mine"); await d.sync.sync();
        d.turn = [d.clock, d.clock + 50]; d.bin("/deep"); d.clock += 100; await d.sync.sync();
        d.bin("/deep"); await d.write("/deep", "mine"); await d.sync.sync(); await moved(d);
      }, ...both],
      "written back by a sync that was cut off, and deleted": [async (d) => {
        await d.write("/deep", "mine"); await d.write("/z", "last"); await d.sync.sync(); await d.other(null);
        await d.ws.rename("/deep", "/deep 2"); await d.ws.rename("/z", "/z 2"); d.refuse = "/z";
        if ((await d.sync.sync()).state !== "error" || d.here() !== "deep 2=mine deep=mine z 2=last") throw new Error("not cut off: " + d.here());
        d.bin("/deep");
      }, "deep 2=mine z=last z 2=last", "deep 2=mine z 2=last z=last"],
      ...Object.fromEntries(["", ", the push failing once"].map((how) => ["written back by a sync that was cut off at that very file, and deleted" + how, [async (d) => {
        await d.write("/deep", "mine"); await d.write("/z", "one"); await d.sync.sync(); await d.other(null);
        await d.ws.rename("/deep", "/deep 2"); d.cut = "/deep";
        if ((await d.sync.sync()).state !== "error" || d.here() !== "deep 2=mine deep=mine z=one") throw new Error("not cut off: " + d.here());
        d.bin("/deep");
        if (how) { d.fail = true; if ((await d.sync.sync()).state !== "error") throw new Error("the push didn't fail"); }
      }, "deep 2=mine z=one", "deep 2=mine z=one"]])),
      "changed by a pull that then failed, and deleted, the push failing once": [async (d) => {
        await d.write("/deep", longText("before")); await d.write("/keep", "one"); await d.write("/z", "1"); await d.sync.sync(); await d.elsewhere.sync();
        d.there.put("deep", longText("after")); d.there.put("z", "last"); await d.elsewhere.sync();
        d.refuse = "/z"; if ((await d.sync.sync()).state !== "error" || d.here() !== `deep=${longText("after")} keep=one z=1`) throw new Error("not cut off: " + d.here());
        await d.other(null); d.bin("/deep"); d.fail = true; if ((await d.sync.sync()).state !== "error") throw new Error("the push didn't fail");
      }, "keep=one z=last", "keep=one z=last"],
      "changed here, the push failing after a pull, and deleted": [async (d) => {
        await d.write("/deep", "first"); await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync();
        d.there.put("z", "last"); await d.elsewhere.sync(); await d.write("/deep", "mine"); d.fail = true;
        if ((await d.sync.sync()).state !== "error" || d.here() !== "deep=mine keep=one z=last") throw new Error("not as it was to be: " + d.here());
        await d.other(null); d.bin("/deep");
      }, "keep=one z=last", "keep=one z=last"],
      "written back, renamed and deleted, and another of the same bytes in its place, renamed; the push fails": [async (d) => {
        await d.write("/deep", "mine"); await d.sync.sync();
        d.turn = [d.clock, d.clock + 50]; d.bin("/deep"); d.clock += 100; await d.sync.sync();
        d.ws.entries.delete("/Trash/1"); await d.ws.rename("/deep", "/z"); d.bin("/z"); await d.write("/deep", "mine"); await d.sync.sync();
        await d.ws.rename("/deep", "/notes"); d.fail = true; await d.sync.sync(); await d.other("/notes", "theirs");
      }, ...both],
      "saved again as it was sent, and deleted": [async (d) => {
        await d.write("/deep", "first"); await d.write("/keep", "one"); await d.sync.sync(); await d.write("/deep", "mine");
        const { read } = d.files; d.files.read = async (p) => { d.files.read = read; await d.write("/deep", "latest"); return read(p); };
        await d.sync.sync(); if ((await d.cloud()) !== "deep=latest keep=one") throw new Error("not sent as saved: " + (await d.cloud()));
        await d.other(null); d.bin("/deep");
      }, "keep=one", "keep=one"],
      ...Object.fromEntries(["", ", saved again before that", ", the push's answer lost", ", the push failing", ", saved again before that, the push failing"].flatMap((how) => ["both", "both, and a copy"].map((name) => [
        `put together with another device's${name === "both" ? "" : ", mine kept beside it"}${how}, and deleted`, [async (d) => {
          await d.write("/" + name, "a|b|c"); await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync();
          d.there.put(name, "a|b|C"); await d.elsewhere.sync(); await d.write("/" + name, "A|b|c");
          // (listed, and then saved again)
          if (how.includes("saved")) { const { list } = d.files; d.files.list = async (...a) => { d.files.list = list; const l = await list(...a); await d.write("/" + name, "AA|b|c"); return l; }; }
          if (how.includes("lost")) d.lose = true; else if (how.includes("failing")) d.fail = true;
          const s = await d.sync.sync(), mine = how.includes("saved") ? "AA|b|c" : "A|b|c", copy = `${name} (conflict, dev-a)`, all = [...(name === "both" ? [] : [`${copy}=${mine}`]), `${name}=${mine.replace("c", "C")}`, "keep=one"].sort().join(" ");
          await d.late?.();
          if (s.state !== (how.includes("push") ? "error" : "idle") || d.here() !== all) throw new Error("not put together: " + JSON.stringify([s, d.here(), all]));
          await d.other(null); d.bin("/" + name); if (name !== "both") d.bin("/" + copy);
        }, "keep=one", "keep=one"]]))),
      "new from another device, and deleted here": [async (d) => {
        await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync(); d.there.put("deep", "mine"); await d.elsewhere.sync(); await d.sync.sync(); await d.other(null); d.bin("/deep");
      }, "keep=one", "keep=one"],
      "edited on another device, and deleted here": [async (d) => {
        await d.write("/deep", "first"); await d.write("/keep", "one"); await d.sync.sync(); await d.elsewhere.sync(); d.there.put("deep", "mine"); await d.elsewhere.sync(); await d.sync.sync(); await d.other(null); d.bin("/deep");
      }, "keep=one", "keep=one"],
    };
    // (…and of what stays when the copies of the other files here are deleted (`forget`), this one changed and not sent)
    for (const goes of ["deleted", "renamed"]) {
      const d = await make(), sha = (t) => sha256(enc.encode(t));
      await d.write("/deep", "first"); await d.write("/keep", "one"); await d.sync.sync();
      await d.write("/deep", "mine");
      await d.sync.forget(new Map([["keep", await sha("one")]])); d.ws.entries.delete("/keep");
      if (goes === "deleted") { await d.other(null); d.bin("/deep"); } else { await old(d, "/another"); await moved(d); }
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud(), want = goes === "deleted" ? ["keep=one", "keep=one"] : ["deep=mine keep=one", "deep=mine keep=one notes=theirs"];
      ok(s.state === "idle" && cloud === want[0] && d.here() === want[1], `My files: what counts as deleted here, one that stayed when the others' copies were let go of, ${goes}: ` + JSON.stringify([s.state, cloud, d.here()]));
    }
    for (const [what, [does, there, here]] of Object.entries(rows)) {
      const d = await make();
      await does(d);
      const s = await d.sync.sync();
      await d.sync.sync();
      const cloud = await d.cloud();
      ok(s.state === "idle" && cloud === there && d.here() === here, `My files: what counts as deleted here, ${what}: ` + JSON.stringify([s.state, cloud, d.here()]));
    }
  }

  // ---- what agents of one page were given (given.ts): one number, one file
  {
    const g = new Given(5), x = { path: "/a", kind: "file", fid: "x", created: 1, ref: "/a" }, y = { ...x, fid: "y" }, z = { ...x, fid: "z" };
    const n = g.gave(x, 0), m = g.gave(y, 0), k = g.gave(z, 0);
    ok(n === 0 && new Set([n, m, k]).size === 3 && Number.isSafeInteger(m) && g.gave(y, 0) === m && g.at("/a", n).fid === "x" && g.at("/a", m).fid === "y" && g.at("/a", m).rev === 0 && g.at("/a", k).fid === "z" && g.at("/b", n) === undefined,
      "two files at one path and revision: each its own number, the same each time: " + JSON.stringify([n, m, k]));
    ok(g.gave({ ...x, ref: "/was" }, 0) === n && g.gave({ ...y, ref: "/was" }, 0) === m, "…a data file moved and back is the one it was");
    for (let i = 0; i < 6; i++) g.gave({ ...x, path: "/o" + i }, 0);
    ok(g.at("/a", n) === undefined && g.at("/a", m) === undefined && g.at("/o5", 0) !== undefined, "…and only the latest given are remembered");
  }

  // ---- My files' record as rows in IndexedDB (record-store.ts)
  {
    const DB = "sagebrush-my-files-record", allOf = (idb, s) => [...(idb.dbs.get(DB)?.get(s)?.values() ?? [])], isIdent = (e) => e.key[0].endsWith(":idents"), rowsOf = (idb, s) => allOf(idb, s).filter((e) => s !== "files" || !isIdent(e));
    // (what is kept: the record, as it is there)
    const recordIn = (idb) => { const m = rowsOf(idb, "meta")[0]?.value.base; return m && { ...m, files: Object.fromEntries(rowsOf(idb, "files").map((e) => [e.key[1], e.value]).sort()) }; };
    const open2 = async (x) => (await VolumeSync.open(x.base, mockCore, "a".repeat(26), "correct horse battery staple").then((repo) => new VolumeSync(x.d.sync, { vid: "a".repeat(26), client: x.base, repo, device: "dev-a", record: (key) => new RecordStore(key, x.old, x.idb.page()) }))).pending();
    const setUp = async (idb = fakeIndexedDB()) => {
      const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), there = memFiles(), d = FOLDERS.mine("later"), store = memStore(), sets = [];
      const old = { get: store.get, set: (k, v) => { sets.push(v); x.onset?.(k, v); store.set(k, v); } };
      const open = async (files, device, o) => new VolumeSync(files, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, pass), device, ...o });
      const o = await open(there, "dev-b", { store: memStore() });
      const x = { base, there, d, idb, old, sets, other: o, before: () => open(d.sync, "dev-a", { store: old }), page: (more = {}, s = old) => open(d.sync, "dev-a", { record: (key) => new RecordStore(key, s, idb.page(more)) }), key: "", text: () => store.get(x.key) };
      x.key = (await x.before()).baseKey();
      return x;
    };
    /** a record of before with something to lose: a file removed in Cloud, one removed here, one changed here */
    const older = async (idb) => {
      const x = await setUp(idb);
      for (const n of ["a", "b", "c", "e"]) x.there.put(n, n + " one");
      await x.other.sync();
      const was = await (await x.before()).sync();
      x.there.del("b");
      await x.other.sync();
      x.d.del("c"); x.d.edit("e", "e two");
      return { ...x, was, text: x.text };
    };
    // (read: `b`, removed in Cloud meanwhile, goes here too, and `e` is changed here alone. But that `c` isn't here is no word of
    //  the person's: it comes back)
    const all = "a,c,e", anew = "a,b,c,e,e (conflict, dev-a)", noted = (x) => x.old.get(x.key + ":read");
    const right = async (x) => { await x.other.sync(); return [x.d, x.there].every((f) => f.names() === all && f.text("e") === "e two"); };
    /** as in a browser that never synced: of `e` both are kept */
    const begun = async (x) => { await x.other.sync(); return [x.d, x.there].every((f) => f.names() === anew && f.text("e") === "e one" && f.text("e (conflict, dev-a)") === "e two"); };
    {
      const x = await older();
      const s = await x.page(), look = await s.pending();
      ok(look.paths.join() === "e" && !!x.text() && !!noted(x) && Object.keys(recordIn(x.idb).files).join() === "a,b,c,e", "a record of before is read, and stays where it is, with a note beside it: only what was changed here is to be sent: " + look.paths);
      const r = await s.sync();
      ok(r.state === "idle" && r.conflicts.length === 0 && (await right(x)), "…a file changed here alone isn't kept twice, one removed there goes here too, and one that is missing here comes back: " + JSON.stringify([r, x.d.names(), x.there.names()]));
      const gen = (await x.base.head()).generation, r2 = await (await x.page()).sync();
      ok(r2.state === "idle" && r2.conflicts.length === 0 && (await x.base.head()).generation === gen && Object.keys(recordIn(x.idb).files).sort().join() === all, "…once: the next page finds its record there: " + JSON.stringify(recordIn(x.idb)));
      x.there.put("f", "f one"); await x.other.sync(); await (await x.page()).sync();
      x.d.del("c"); x.there.del("f"); await x.other.sync();
      await (await x.page()).sync(); await x.other.sync();
      ok(x.d.names() === "a,e" && x.there.names() === x.d.names(), "…and what is deleted from then on, here or there, is deleted: " + x.d.names());
      const had = recordIn(x.idb).files.a, p = await x.page();
      x.d.edit("a", "a two");
      await p.sync();
      ok(rowsOf(x.idb, "files").length === 2 && recordIn(x.idb).files.a !== had, "…a row a file");
    }
    // nothing that is missing here is taken for deleted by a record of before alone: one file, or all of them
    for (const gone of [["a"], ["a", "c"], ["a", "b", "c", "e"]]) {
      const x = await setUp();
      for (const n of ["a", "b", "c", "e"]) x.there.put(n, n + " one");
      await x.other.sync(); await (await x.before()).sync();
      for (const n of gone) x.d.del(n);
      const p = await (await x.page()).pending(), r = await (await x.page()).sync(); await x.other.sync();
      ok(p.count === 0 && r.state === "idle" && x.there.names() === "a,b,c,e" && x.d.names() === "a,b,c,e", `missing here as a record of before is read (${gone}): it comes back, and stays there: ` + JSON.stringify([p.paths, x.d.names(), x.there.names()]));
    }
    // an older page still open beside this one: what it has synced since is read, for a day
    for (const late of [false, true]) {
      const x = await setUp(), day = 24 * 3600_000;
      for (const n of ["a", "b"]) x.there.put(n, n + " one");
      await x.other.sync();
      const was = await x.before(); await was.sync();
      const s = await x.page(); await s.sync();
      if (late) x.old.set(x.key + ":read", String(Date.now() - day - 1000));
      x.there.put("a", "a two"); await x.other.sync(); await was.sync();
      x.d.edit("a", "a three"); x.d.del("b");
      const r = await s.sync(); await x.other.sync();
      if (!late) ok(r.state === "idle" && r.conflicts.length === 0 && x.d.names() === "a,b" && x.there.names() === "a,b" && x.there.text("a") === "a three", "an older page beside this one has synced further: read again, and nothing is there twice: " + JSON.stringify([r.conflicts, x.d.names(), x.there.names()]));
      else ok(r.state === "idle" && r.conflicts.join() === "a (conflict, dev-a)" && x.d.names() === "a,a (conflict, dev-a)" && x.text() === "", "…and after a day no more: it is dropped, and this page goes by its own: " + JSON.stringify([r.conflicts, x.d.names(), x.text()?.slice(0, 40)]));
    }
    // …and where that one removed a file as it synced, its record stays, and what it was in the middle of is known
    {
      const x = await setUp();
      for (const n of ["a", "b"]) x.there.put(n, n + " one");
      await x.other.sync();
      const was = await x.before(); await was.sync();
      const s = await x.page(); await s.sync();
      x.there.del("b"); await x.other.sync(); await was.sync();
      x.old.set(x.key + ":copies", '["a (conflict, dev-a)"]');
      const t = x.text(), p = await s.pending();
      ok(p.count === 0 && !!t && x.text() === t && Object.keys(recordIn(x.idb).files).join() === "a" && s.record.text(":copies") === '["a (conflict, dev-a)"]', "an older page has removed a file meanwhile: its record is read again whole, and stays: " + JSON.stringify([p.paths, x.text()?.length, recordIn(x.idb)?.files]));
    }
    // two tabs that read it at the same time: one does, and it stays there
    {
      // (the first one's note comes only after the other has looked again)
      let note = () => {};
      const x = await older(), t = x.text(), late = { get: x.old.get, set: (k, v) => { if (k.endsWith(":read")) note = () => x.old.set(k, v); else x.old.set(k, v); } };
      const l = [new RecordStore(x.key, late, x.idb.page()), new RecordStore(x.key, x.old, x.idb.page())];
      await Promise.all(l.map((r) => r.fresh())); note();
      ok(x.text() === t && !!noted(x) && rowsOf(x.idb, "meta")[0].value.rev === 1 && l.every((r) => Object.keys(r.base().files).join() === "a,b,c,e"), "two tabs that read a record of before at the same time: written once, and it stays for an older page: " + JSON.stringify([x.text()?.length, l.map((r) => r.base())]));
    }
    // …and one that hasn't: this page's own record stands
    {
      const x = await older(), s = await x.page(); await s.sync(); await x.other.sync();
      await x.before().then((p) => p.sync()); // (an older page has begun anew there: it says what was so a while ago)
      const t = x.text();
      x.d.edit("a", "a two"); await (await x.page()).sync(); await x.other.sync();
      const stays = x.text() === t && !!t;
      x.d.del("c"); x.d.edit("e", "e three");
      const r = await (await x.page()).sync(); await x.other.sync();
      ok(r.state === "idle" && r.conflicts.length === 0 && stays && x.text() === "" && x.there.names() === "a,e" && x.there.text("e") === "e three", "the record of before, behind this page's own: not read again, so what is deleted here is deleted: " + JSON.stringify([r.conflicts, x.there.names()]));
    }
    // a file deleted, here or there, and put back there with the same bytes: an older page still open doesn't delete it again
    for (const by of ["here", "there"]) for (const first of ["the older page", "this one"]) {
      const x = await setUp();
      for (const n of ["a", "b"]) x.there.put(n, n + " one");
      await x.other.sync();
      const was = await x.before(); await was.sync();
      const s = await x.page(); await s.sync();
      if (by === "here") x.d.del("b"); else { x.there.del("b"); await x.other.sync(); }
      await s.sync(); await x.other.sync();
      const both = x.d.names() + "|" + x.there.names();
      x.there.put("b", "b one"); await x.other.sync();
      for (const p of first === "this one" ? [s, was] : [was, s]) await p.sync();
      await x.other.sync();
      ok(both === "a|a" && x.d.names() === "a,b" && x.there.names() === "a,b", `deleted ${by}, put back there, and ${first} syncs first: it stays: ` + JSON.stringify([both, x.d.names(), x.there.names()]));
    }
    // read once: not where this browser has a record already, nor when that is gone later, nor one that can't be read
    {
      const x = await setUp(), s = await x.page();
      for (const n of ["a", "b"]) x.there.put(n, n + " one");
      await x.other.sync(); await s.sync();
      x.old.set(x.key, JSON.stringify({ generation: 99, snapshot: "x", files: { a: "no", z: "no" } }));
      x.d.del("b");
      const r = await (await x.page()).sync(); await x.other.sync();
      ok(r.state === "idle" && x.there.names() === "a" && x.text() === "" && !noted(x), "a record of before where there is one of this page's already: dropped, and not read: " + JSON.stringify([r, x.there.names()]));
      const y = await older(); await (await y.page()).pending();
      const again = { ...y, idb: fakeIndexedDB() }, p = await open2(again);
      ok(p.paths.join() === "a,b,e" && recordIn(again.idb) === undefined, "a browser that lost its record later: the one of before isn't read a second time: " + p.paths);
      const z = await older(); z.old.set(z.key, "{" + z.text().slice(0, 50));
      const q = await (await z.page()).sync();
      ok(q.state === "idle" && (await begun(z)) && z.text() === "", "a record of before that can't be read: dropped, and begun anew: " + JSON.stringify([q, z.d.names()]));
    }
    // an older page closed in the middle of a sync: what it did itself isn't taken for the person's
    for (const op of ["write", "remove"]) for (const when of ["before", "after"]) {
      const x = await setUp();
      for (const n of ["a", "b", "c", "e"]) x.there.put(n, n + " one");
      await x.other.sync(); await (await x.before()).sync();
      x.there.put("a", "a two"); x.there.del("b"); x.there.put("c", "c two"); x.there.del("e"); await x.other.sync();
      let gone = false;
      const files = { ...x.d.sync, [op]: async (...a) => { if (gone || when === "before") { gone = true; return new Promise(() => {}); } gone = true; await x.d.sync[op](...a); return new Promise(() => {}); } };
      if (op === "remove") delete files.removeFolder;
      await Promise.race([new VolumeSync(files, { vid: "a".repeat(26), client: x.base, repo: await VolumeSync.open(x.base, mockCore, "a".repeat(26), "correct horse battery staple"), device: "dev-a", store: x.old }).sync(), new Promise((r) => setTimeout(r, 60))]);
      x.there.put("a", "a three"); x.there.put("c", "c three"); await x.other.sync();
      // (older pages write none of these)
      for (const w of [":joined", ":sought", ":taking"]) x.old.set(x.key + w, "");
      const r = await (await x.page()).sync(); await x.other.sync();
      const have = x.d.names().split(",");
      ok(gone && r.state === "idle" && r.conflicts.length === 0 && x.there.names() === x.d.names() && ["a", "c"].every((n) => have.includes(n) && x.d.text(n) === n + " three") && have.every((n) => "abce".includes(n)), `an older page closed ${when} a ${op}: this one goes on from there, and nothing is there twice: ` + JSON.stringify([r, x.d.names()]));
    }
    // closed after each step, and opened again
    let cuts = 0;
    for (let at = 1; at < 60; at++) {
      const x = await older();
      let gone = false, n = 0;
      const step = () => { if (++n === at) gone = true; };
      x.onset = step;
      const idb = x.idb.page({ gone: () => gone, full: () => { step(); return false; } });
      const files = { ...x.d.sync };
      for (const m of ["write", "remove", "rename", "sha", "read"]) if (files[m]) files[m] = async (...a) => { step(); if (gone) return new Promise(() => {}); return x.d.sync[m](...a); };
      const s = new VolumeSync(files, { vid: "a".repeat(26), client: { ...x.base, commit: async (...a) => { if (gone) return new Promise(() => {}); return x.base.commit(...a); } }, repo: await VolumeSync.open(x.base, mockCore, "a".repeat(26), "correct horse battery staple"), device: "dev-a", record: (key) => new RecordStore(key, { get: x.old.get, set: (k, v) => { step(); if (gone) throw new Error("closed (test)"); x.old.set(k, v); } }, idb) });
      const done = await Promise.race([s.sync(), new Promise((r) => setTimeout(r, 60))]);
      if (!gone) break;
      cuts++;
      const r = await (await x.page()).sync();
      if (r.state !== "idle" || !(await right(x))) { ok(false, `closed after step ${at} of reading it: ` + JSON.stringify([r, done, x.d.names(), x.there.names(), x.text()?.slice(0, 80)])); break; }
    }
    ok(cuts > 8, `closed after each of ${cuts} steps of reading it and syncing, and opened again: everything is there`);
    // a browser that is full, or has no IndexedDB
    {
      let full = true;
      const x = await older(fakeIndexedDB({ full: () => full })), names = x.d.names(), s = await x.page(), r = await s.sync(), r2 = await s.sync();
      ok(r.state === "error" && r.quota && r2.state === "error" && x.d.names() === names, "a browser that is full: said, and nothing is changed here: " + JSON.stringify([r, x.d.names()]));
      full = false;
      ok((await s.sync()).state === "idle" && (await right(x)) && !!noted(x), "…and once there is room it goes on, in the same page");
      full = true;
      x.d.edit("a", "a three"); x.there.put("more", "more"); await x.other.sync();
      const r3 = await s.sync();
      full = false;
      const r4 = await (await x.page()).sync();
      await x.other.sync();
      ok(r3.state === "error" && r4.state === "idle" && x.d.names() === "a,c,e,more" && x.there.names() === x.d.names() && x.there.text("a") === "a three" && x.d.text("a") === "a three", "…full again later, and then another page: everything is there, once: " + JSON.stringify([r3, x.d.names()]));
    }
    // (…nor does a text that is written once there is room again stand for a record: the next page reads the one of before)
    {
      let full = true;
      const x = await older(fakeIndexedDB({ full: () => full })), r = new RecordStore(x.key, x.old, x.idb.page()), e = await r.fresh().then(() => null, (e) => e);
      full = false;
      r.write(":sought", "1"); await r.kept();
      const p = await (await x.page()).pending();
      ok(e?.name === "QuotaExceededError" && p.paths.join() === "e" && !!noted(x), "a browser that was full as a record of before was read, and has room later: the next page reads it: " + JSON.stringify([e?.name, p.paths]));
    }
    {
      const x = await older(), names = x.d.names(), none = { open: () => { const r = { onerror: null, error: Object.assign(new Error("denied by the user"), { name: "SecurityError" }) }; setTimeout(() => r.onerror?.()); return r; } };
      const s = new VolumeSync(x.d.sync, { vid: "a".repeat(26), client: x.base, repo: await VolumeSync.open(x.base, mockCore, "a".repeat(26), "correct horse battery staple"), device: "dev-a", record: (key) => new RecordStore(key, x.old, none) }), r = await s.sync();
      ok(r.state === "error" && /didn't open its storage for My files \(denied by the user\)/.test(r.message) && x.d.names() === names, "a browser that refuses IndexedDB: said, and nothing is changed: " + JSON.stringify(r));
    }
    // a browser that is full, once it has moved: nothing is done, here or in Cloud, that isn't written first
    for (const what of ["removed here", "changed here", "changed there", "removed there"]) {
      let full = false;
      const x = await setUp(fakeIndexedDB({ full: () => full }));
      x.there.put("a", "one"); x.there.put("b", "b"); await x.other.sync();
      const s = await x.page(); await s.sync();
      if (what === "removed here") x.d.del("a"); else if (what === "changed here") x.d.edit("a", "two"); else { if (what === "removed there") x.there.del("a"); else x.there.put("a", "two"); await x.other.sync(); }
      const was = [x.d.text("a"), (await x.base.head("a".repeat(26))).generation];
      full = true;
      const r = await s.sync(), now = [x.d.text("a"), (await x.base.head("a".repeat(26))).generation];
      full = false;
      ok(r.state === "error" && r.quota && JSON.stringify(now) === JSON.stringify(was), `a file ${what}, this browser full: said, and nothing is done: ` + JSON.stringify([r, was, now]));
      // (…so what the person does then is known for theirs by the next page)
      if (what !== "changed there" && what !== "removed there") x.d.put("a", "one"); else x.d.edit("a", "mine");
      const r2 = await (await x.page()).sync(); await x.other.sync();
      const texts = x.there.paths().map((p) => x.there.text(p));
      ok(r2.state === "idle" && x.d.names() === x.there.names() && (what.endsWith(" here") ? x.d.names() === "a,b" && x.there.text("a") === "one" : texts.includes("mine")), "…and what is done here after that is kept by the next page: " + JSON.stringify([x.d.names(), texts]));
    }
    // two tabs that write their first record at the same time, the later one with an older one
    {
      const idb = fakeIndexedDB(), at = (generation) => ({ generation, snapshot: "s" + generation, files: { a: String(generation) } });
      const a = new RecordStore("k", null, idb.page()), b = new RecordStore("k", null, idb.page());
      await a.fresh(); await b.fresh();
      a.keep(at(3)); b.keep(at(2));
      const done = await Promise.allSettled([a.kept(), b.kept()]), then = recordIn(idb);
      // (…and it hears so whenever it asks, until it has read what is there)
      const later = await b.kept().then(() => "kept", (e) => e.message);
      await b.fresh();
      const seen = b.base();
      b.keep(at(4)); await b.kept();
      await a.fresh();
      ok(done[0].status === "fulfilled" && done[1].status === "rejected" && then.generation === 3 && seen.generation === 3 && a.base().generation === 4 && /another tab/.test(later) && (await b.kept().then(() => true, () => false)), "two tabs write at once: the first one's stands, the other is told, also later, and goes on from it: " + JSON.stringify([later, done.map((d) => d.status), then?.generation, seen?.generation]));
    }
    // which file each was, in rows of its own: read back by the next page, only what is another written, and gone with the record
    {
      const idb = fakeIndexedDB(), is = (n, ident = "f" + n) => ["sha " + n, ident], base = (files, idents) => ({ generation: 1, snapshot: "s", files, idents });
      const a = new RecordStore("k", null, idb.page()), ids = () => allOf(idb, "files").filter(isIdent).map((e) => e.key[1] + "=" + e.value).sort().join(" ");
      await a.fresh();
      a.keep(base({ a: "sha 1", b: "sha 2", ["__proto__"]: "sha 3" }, { a: is(1), b: is(2), ["__proto__"]: is(3) })); await a.kept();
      const b = new RecordStore("k", null, idb.page()); await b.fresh();
      const read = b.base(), one = ids();
      b.keep({ ...read, idents: { a: is(1), b: is(2, "another") } }); await b.kept(); await a.fresh();
      const two = ids(), seen = a.base().idents;
      a.keep(null); await a.kept();
      ok(one === "__proto__=sha 3,f3 a=sha 1,f1 b=sha 2,f2" && read.idents["__proto__"]?.[1] === "f3" && Object.keys(read.files).length === 3 && two === "a=sha 1,f1 b=sha 2,another" && seen.b[1] === "another" && allOf(idb, "files").length === 0,
        "which file each was: kept beside the record, a row a file, and gone with it: " + JSON.stringify([one, two, allOf(idb, "files").length]));
    }
    // …said while a write of the record is under way that then fails: written with the next one
    {
      let full = true, refused = 0;
      const idb = fakeIndexedDB({ full: () => { if (full) refused++; return full; } }), a = new RecordStore("k", null, idb.page()), one = { generation: 1, snapshot: "s", files: { a: "sha 1", b: "sha 2" }, idents: { a: ["sha 1", "f1"] } };
      await a.fresh();
      a.keep(one);
      await Promise.resolve(); await Promise.resolve();
      a.keep({ ...one, idents: { ...one.idents, b: ["sha 2", "f2"] } });
      const e = await a.kept().then(() => null, (e) => e);
      full = false;
      await a.kept();
      const b = new RecordStore("k", null, idb.page()); await b.fresh();
      const got = JSON.stringify(b.base()?.idents);
      ok(e?.name === "QuotaExceededError" && refused === 1 && got === '{"a":["sha 1","f1"],"b":["sha 2","f2"]}', "which file each was, said while a write that then fails is under way: kept by the next one: " + JSON.stringify([e?.name, refused, got]));
    }
    // another tab that counts while the copies here are being deleted from a record of before: a file deleted there stays deleted
    {
      const x = await setUp();
      x.there.put("a", "one"); x.there.put("b", "b"); await x.other.sync(); await (await x.before()).sync();
      const s = await x.page(), t = await x.page(), [e] = await Promise.all([s.forget(new Map([["a", await sha256(enc.encode("one"))]])).then(() => null, (e) => e), t.pending(), t.pending()]);
      if (!e) x.d.del("a");
      x.there.del("a"); await x.other.sync();
      const left = x.text(), r = await (await x.page()).sync(); await x.other.sync();
      ok(!left, "…and the record of before is gone with them: " + left?.slice(0, 80));
      ok(!e && r.state === "idle" && x.d.names() === "b" && x.there.names() === "b", "letting go of the copies while another tab counts, from a record of before: done, and nothing comes back: " + JSON.stringify([e?.message, x.d.names(), x.there.names()]));
    }
    // …nor does an older page that is still open take the copies deleted here for files the person deleted; or those only listed here
    {
      const x = await setUp();
      x.there.put("a", "one"); x.there.put("b", "b"); await x.other.sync();
      const was = await x.before(); await was.sync();
      const s = await x.page(), all = Object.fromEntries(await Promise.all([["a", "one"], ["b", "b"]].map(async ([p, t]) => [p, await sha256(enc.encode(t))])));
      await s.forget(new Map(Object.entries(all))); x.d.del("a"); x.d.del("b");
      const r = await was.sync(); await x.other.sync();
      ok(r.state === "idle" && x.there.names() === "a,b" && x.d.names() === "a,b", "the copies deleted here beside an older page: that one brings them back, and deletes none there: " + JSON.stringify([r, x.d.names(), x.there.names()]));
      const y = new RecordStore("k", x.old, x.idb.page()), listed = { generation: 1, snapshot: "s", files: { a: "1" } };
      x.old.set("k", JSON.stringify(listed)); await y.fresh(); const kept = !!x.old.get("k");
      y.keep({ ...listed, generation: 2, cloud: "a sum" }); await y.kept();
      ok(kept && x.old.get("k") === "", "files listed here without their contents: the record of before is dropped as that is written: " + x.old.get("k"));
    }
    // a conflict copy made by a page that was closed: said by the next one, once
    {
      const x = await setUp();
      x.there.put("a", "one"); await x.other.sync(); await (await x.page()).sync();
      x.there.put("a", "there"); await x.other.sync(); x.d.edit("a", "here");
      let gone = false;
      const s = await x.page({ gone: () => gone });
      s.o.hooks = { beforeCommit: async () => { gone = true; await new Promise(() => {}); } };
      await Promise.race([s.sync(), new Promise((r) => setTimeout(r, 100))]);
      const t = await x.page(), r1 = await t.sync(), r2 = await t.sync();
      ok(gone && r1.conflicts?.join() === "a (conflict, dev-a)" && r2.conflicts?.length === 0, "a conflict copy of a page closed before it was sent: the next one says it, once: " + JSON.stringify([r1.conflicts, r2.conflicts]));
    }
    // this browser's copies about to be deleted, and no room to write that down: all is as it was
    {
      let full = false;
      const x = await setUp(fakeIndexedDB({ full: () => full }));
      x.there.put("a", "one"); x.there.put("b", "b"); await x.other.sync();
      const s = await x.page(); await s.sync();
      full = true;
      const e = await s.forget(new Map([["a", await sha256(enc.encode("one"))]])).then(() => null, (e) => e), still = Object.keys(s.agreed().files).join();
      full = false;
      x.d.del("a");
      const p = await s.pending(), r = await s.sync(); await x.other.sync();
      ok(e?.name === "QuotaExceededError" && still === "a,b" && p.paths.join() === "a" && r.state === "idle" && x.there.names() === "b" && x.d.names() === "b", "letting go of the copies refused for want of room: a file deleted then is deleted, there too: " + JSON.stringify([e?.name, still, p.paths, x.there.names()]));
    }
    // two tabs: one that has read it, and another that syncs meanwhile
    {
      const x = await older(), s = await x.page(), t = await x.page();
      await s.sync();
      await t.sync();
      x.d.edit("a", "a by the first");
      const both = await Promise.all([s.sync(), t.sync()]), last = await s.sync();
      x.d.edit("e", "e by the second");
      const p = [await s.pending(), await t.pending()], r = await t.sync(), q = await s.pending();
      await x.other.sync();
      // (each write of the other's begins a sync anew: one of them may put it off until the next. In My files only one tab syncs)
      ok(both.some((r) => r.state === "idle") && both.every((r) => r.state === "idle" || /will be tried again/.test(r.message)) && last.state === "idle" && p.every((y) => y.paths.join() === "e") && r.state === "idle" && q.count === 0 && x.there.names() === all && x.there.text("a") === "a by the first" && x.there.text("e") === "e by the second", "two tabs that sync at once: each goes by what the other wrote, nothing is there twice: " + JSON.stringify([both.map((r) => r.message ?? r.state), x.there.names(), q]));
    }
  }

  // ---- the index files kept in the browser from page to page (index-store.ts)
  {
    const DB = "sagebrush-my-files-index", rows = (idb, s = "parts") => [...(idb.dbs.get(DB)?.get(s)?.values() ?? [])], warn = console.warn;
    const setUp = async (idb = fakeIndexedDB(), other = "") => {
      const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), of = vid + other, there = memFiles(), d = memFiles(), store = memStore(), asked = [];
      const client = { ...base, read: (v, kind, ...a) => { if (kind === "index") asked.push(a[0]); return base.read(v, kind, ...a); } };
      const open = async (files, device, c, o) => new VolumeSync(files, { vid, client: c, repo: await VolumeSync.open(base, mockCore, vid, pass), device, ...o });
      const x = { base, vid, there, d, idb, asked, other: await open(there, "dev-b", base, { store: memStore() }), head: async () => (await base.head(vid)).index,
        // (a page of this browser: opened, and synced once. What it asked Cloud for, of the index)
        async page(more = {}, room = {}, now) {
          x.index = new IndexStore(of, more.open ? more : idb.page(more), async () => room, now);
          x.sync = await open(d, "dev-a", client, { store, index: x.index });
          return x.look();
        },
        async look() { asked.length = 0; const s = await x.sync.sync(); await x.index.done(); return { state: s.state, asked: asked.length }; },
        kept: () => rows(idb).filter((e) => e.key[0] === of).map((e) => e.key[1]).sort().join(), named: async () => (await x.head()).slice().sort().join() };
      for (const n of ["a", "b", "c"]) { there.put(n, n + " one"); await x.other.sync(); }
      return x;
    };
    const same = (x) => x.d.names() === x.there.names() && x.there.paths().every((p) => x.d.text(p) === x.there.text(p));
    {
      const x = await setUp(), first = await x.page(), again = await x.page();
      ok(first.asked === 3 && again.asked === 0 && again.state === "idle" && x.kept() === (await x.named()), "the index, kept here: a page opened again asks Cloud for none of it: " + JSON.stringify([first, again]));
      x.there.put("d", "d one"); await x.other.sync();
      const one = await x.page();
      ok(one.asked === 1 && same(x) && x.kept() === (await x.named()), "…and for the one that is new, after a change elsewhere: " + JSON.stringify(one));
      x.d.put("e", "e one");
      const sent = await x.look(), after = await x.look(), later = await x.page();
      ok(sent.asked + after.asked + later.asked === 0 && x.kept() === (await x.named()), "…nor for what it sent itself: " + JSON.stringify([sent, after, later]));
      // (many made one: those HEAD doesn't name any more go)
      for (let i = 0; i < 12; i++) { x.d.put("f" + i, "f"); await x.look(); }
      const n = (await x.head()).length;
      ok(n < 12 && x.kept() === (await x.named()) && (await x.page()).asked === 0, `…kept are those HEAD names, no others: ${n}`);
      await x.other.sync();
      ok(same(x), "…and the files are right: " + x.d.names());
    }
    // (one that isn't what its name says: asked of Cloud, and put right)
    {
      const x = await setUp();
      await x.page();
      const [r1, r2] = rows(x.idb), was = r1.value;
      r1.value = was.slice(); r1.value[r1.value.length >> 1] ^= 1; r2.value = "no bytes";
      const s = await x.page(), again = await x.page();
      ok(s.state === "idle" && s.asked === 2 && again.asked === 0 && rows(x.idb).every((e) => e.value instanceof Uint8Array), "the index, broken in this browser: those are asked of Cloud again, and kept right: " + JSON.stringify([s, again]));
    }
    // (a browser that refuses, doesn't answer, is full, or has little room)
    {
      const said = [];
      console.warn = (...a) => said.push(a.map(String).join(" "));
      INDEX_STORE.wait = 50;
      const refuses = { open() { const r = {}; setTimeout(() => { r.error = new Error("denied"); r.onerror(); }); return r; } }, silent = { open: () => ({}) };
      for (const [what, more, room] of [["that refuses IndexedDB", refuses], ["whose IndexedDB doesn't answer", silent], ["that is full", { full: () => true }], ["with little room", {}, { quota: 1000, usage: 990 }]]) {
        said.length = 0;
        const x = await setUp(), t = Date.now(), s = await x.page(more, room), ms = Date.now() - t, again = await x.page(more, room);
        ok(s.state === "idle" && s.asked === 3 && again.asked === 3 && same(x) && rows(x.idb).length === 0 && ms < 2000 && said.length <= 4, `a browser ${what}: every page asks Cloud, as before: ` + JSON.stringify([s, again, ms, said]));
      }
      // (kept, and then little room: they go)
      const x = await setUp();
      await x.page(); x.there.put("d", "d one"); await x.other.sync();
      const had = rows(x.idb).length, s = await x.page({}, { quota: 1000, usage: 990 });
      ok(had === 3 && s.state === "idle" && rows(x.idb).length === 0 && same(x), "the index kept, and then little room: it goes: " + JSON.stringify([had, s]));
      // (…also when nothing is new, and in a page that has been open a while)
      const same3 = await setUp();
      await same3.page();
      const n3 = rows(same3.idb).length, un = await same3.page({}, { quota: 1000, usage: 990 });
      ok(n3 === 3 && un.state === "idle" && rows(same3.idb).length === 0, "…also when the page finds nothing new in Cloud: " + JSON.stringify([n3, un, rows(same3.idb).length]));
      const long = await setUp(), space = { quota: 1e12, usage: 0 }; let clock = 0;
      await long.page({}, space, () => clock);
      space.usage = 1e12 - 1; clock = 61_000; long.d.put("mine", "mine"); await long.look();
      ok(rows(long.idb).length === 0 && long.d.names() === "a,b,c,mine", "…and when the room went while the page was open: " + rows(long.idb).length);
      const idle = await setUp(), room = { quota: 1e12, usage: 0 }; let at = 0;
      await idle.page({}, room, () => at);
      room.usage = 1e12 - 1; at = 59_000; await idle.look();
      const early = rows(idle.idb).length; at = 61_000; const quiet = await idle.look();
      ok(early === 3 && quiet.state === "idle" && quiet.asked === 0 && rows(idle.idb).length === 0, "…also with nothing new since: looked at once a minute: " + JSON.stringify([early, quiet, rows(idle.idb).length]));
      // (opening it failed once: it is tried anew, so what is kept can still be deleted)
      {
        const z = await setUp(); await z.page();
        let bad = true;
        const ok1 = z.idb.page({}), once = { open: (...a) => { if (!bad) return ok1.open(...a); bad = false; return refuses.open(); } };
        await z.page(once);
        await z.index.drop();
        ok(!bad && rows(z.idb).length === 0, "IndexedDB refused once, and this browser's copies deleted after that: the index is gone too: " + rows(z.idb).length);
      }
      // (it doesn't answer any more: deleting it is given up in time)
      for (const [what, hang] of [["the deletion", "tx"], ["the look at the room", "room"]]) {
        const z = await setUp(); await z.page();
        const real = z.idb.page({}), dead = { objectStore: () => new Proxy({}, { get: () => () => ({}) }), abort() {} };
        const stuck = { open: (...a) => { const w = {}, q = real.open(...a); q.onsuccess = () => { w.result = hang === "tx" ? { transaction: () => dead } : q.result; w.onsuccess(); }; return w; } };
        let looks = 0;
        const i = new IndexStore(z.vid, stuck, hang === "room" ? () => { looks++; return new Promise(() => {}); } : async () => ({}));
        i.put("x", new Uint8Array(1));
        await new Promise((r) => setTimeout(r)); // (it is under way)
        const t = Date.now(), e = await i.drop().then(() => null, (e) => e), ms = Date.now() - t;
        ok(ms > 20 && ms < 400 && (hang === "room" ? looks === 1 && !e && rows(z.idb).length === 0 : !!e), `the index's end when ${what} never answers: given up in time: ` + JSON.stringify([ms, e?.message]));
      }
      INDEX_STORE.wait = 3000;
      console.warn = warn;
    }
    // (this browser's copies deleted; and a volume nobody opens any more)
    {
      const idb = fakeIndexedDB(), x = await setUp(idb), y = await setUp(idb, "2"), day = 864e5;
      await x.page({}, {}, () => 0); await y.page({}, {}, () => 29 * day);
      const both = rows(idb).length;
      y.there.put("d", "d"); await y.other.sync(); await y.page({}, {}, () => 31 * day);
      ok(both === 6 && x.kept() === "" && y.kept() === (await y.named()), "the index of a volume not opened for 30 days goes, another's stays");
      await x.page({}, {}, () => 31 * day);
      const n = rows(idb).length;
      y.there.put("e", "e"); await y.other.sync(); await y.page({}, {}, () => 31 * day);
      // (first pushes and pulls that were cut short, by pages that never came back: they go as well)
      const w = new IndexStore("w-first", idb.page({}), async () => ({}), () => 0);
      w.put("one", new Uint8Array(1)); w.only(["one"]); await w.done();
      const w2 = new IndexStore("w-cut", idb.page({}), async () => ({}), () => 0);
      w2.put("two", new Uint8Array(1)); await w2.done();
      const theirs = () => rows(idb).filter((e) => e.key[0].startsWith("w-")).length, before = theirs();
      y.there.put("e2", "e2"); await y.other.sync(); await y.page({}, {}, () => 31 * day);
      ok(before === 2 && theirs() === 0, "…also of one whose first sync was all there was, or was cut short: " + JSON.stringify([before, theirs()]));
      // (a tab that stops writes nothing more, however much it had still to write)
      let n120 = 0, stopped = null;
      const many = new IndexStore("w-many", idb.page({ full: () => { if (++n120 === 5) stopped = many.stop(); return false; } }), async () => ({}), () => 31 * day);
      for (let i = 0; i < 120; i++) many.put("p" + i, new Uint8Array(1));
      await many.done(); await stopped;
      const at = theirs(); await new Promise((r) => setTimeout(r, 50));
      const other = new IndexStore("w-many", idb.page({}), async () => ({})); await other.drop();
      await new Promise((r) => setTimeout(r, 50));
      ok(at > 0 && at < 10 && theirs() === 0, "a tab that stops writes no more of it, so another can delete it: " + JSON.stringify([at, theirs()]));
      const dropped = y.index.drop();
      y.index.put("late", new Uint8Array(1));
      await dropped; await y.index.done();
      ok(n > 3 && y.kept() === "" && x.kept() === (await x.named()) && rows(idb, "used").length === 1, "…and one's own, when this browser's copies are deleted, also what was still to be written");
    }
  }

  // ---- files put back while they are being removed, at random (putBacks)
  {
    const first = Number(process.env.SEED ?? 26219), rounds = Number(process.env.ROUNDS ?? 1000), started = Date.now();
    const count = { write: 0, saved: 0, move: 0, whole: 0, restore: 0, beside: 0, cut: 0, full: 0, same: 0, cleared: 0, anew: 0, again: 0, stays: 0, goes: 0 }, wrong = [];
    for (let i = 0; i < rounds; i++) {
      const w = await putBacks(first + i, count);
      if (w) wrong.push(w);
    }
    console.log(`put back: seeds ${first} to ${first + rounds - 1}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${JSON.stringify(count)}`);
    for (const w of wrong.slice(0, 5)) console.log(`put back: SEED=${w.seed} ROUNDS=1: ${w.what}`);
    if (wrong.length) console.log("  " + wrong[0].log.join("\n  "));
    ok(wrong.length === 0, `files put back: ${wrong.length} of ${rounds} random rounds went wrong (seeds ${wrong.slice(0, 20).map((w) => w.seed).join(", ")})`);
    ok(rounds < 100 || Object.values(count).every((n) => n > 0), "files put back: every kind of event came up: " + JSON.stringify(count));
    // (…and one saved again just before a newer one is written over it is found missing)
    const { VolumeSync: Sync, RecordStore: Rows } = await import("data:text/javascript," + encodeURIComponent(source.replace("now === null ? undefined : meant.get(p)", "undefined")));
    let found = null, tried = 0;
    while (!found && tried < 5000) found = await putBacks(26219 + tried++, count, Sync, Rows);
    ok(found && /put back, is gone/.test(found.what), `files put back: planted, found after ${tried} rounds: ${found?.what}`);
  }

  // ---- two devices at random (races)
  {
    const first = Number(process.env.SEED ?? 16136), rounds = Number(process.env.ROUNDS ?? 1000), started = Date.now();
    const count = { edits: 0, copies: 0, splits: 0, faults: 0, replies: 0, disk: 0, closes: 0, tabs: 0, pending: 0, notebooks: 0, taken: 0, back: 0, gaveUp: 0, late: 0, full: 0, renames: 0 }, wrong = [];
    for (let i = 0; i < rounds; i++) {
      const w = await races(first + i, count);
      if (w) wrong.push(w);
    }
    // (one that went wrong once: a file was back that had been deleted while a sync's own writes weren't answered. Its folders
    //  tell which file is which: where none does, such a file stays)
    if (!process.env.SEED) for (const seed of [1700000179]) { const w = await races(seed, count); if (w) wrong.push(w); }
    console.log(`races: seeds ${first} to ${first + rounds - 1}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${JSON.stringify(count)}`);
    for (const w of wrong.slice(0, 5)) console.log(`races: SEED=${w.seed} ROUNDS=1 ${JSON.stringify(w.settings)}: ${w.what}`);
    if (wrong.length) console.log("  " + wrong[0].log.join("\n  "));
    ok(wrong.length === 0, `${wrong.length} of ${rounds} random rounds went wrong (seeds ${wrong.slice(0, 20).map((w) => w.seed).join(", ")})`);
    ok(rounds < 100 || Object.entries(count).every(([k, n]) => k === "gaveUp" || n > 0), "every kind of event came up: " + JSON.stringify(count));
  }

  // ---- the same, on two My files copies: files that aren't the account's, another account's changes to its files, files a
  // device can't read or won't have
  {
    const first = Number(process.env.SEED ?? 22037), rounds = Number(process.env.ROUNDS ?? 1000), started = Date.now();
    const count = { edits: 0, copies: 0, splits: 0, faults: 0, replies: 0, disk: 0, closes: 0, tabs: 0, pending: 0, notebooks: 0, taken: 0, back: 0, gaveUp: 0, late: 0, full: 0, noRoom: 0, renames: 0, held: 0, twins: 0, reheld: 0, inPlace: 0, theirs: 0, taken_out: 0, later: 0, between: 0, apart: 0 }, wrong = [];
    for (let i = 0; i < rounds; i++) {
      const w = await races(first + i, count, true);
      if (w) wrong.push(w);
    }
    console.log(`races, My files: seeds ${first} to ${first + rounds - 1}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${JSON.stringify(count)}`);
    for (const w of wrong.slice(0, 5)) console.log(`races, My files: SEED=${w.seed} ROUNDS=1 ${JSON.stringify(w.settings)}: ${w.what}`);
    if (wrong.length) console.log("  " + wrong[0].log.join("\n  "));
    ok(wrong.length === 0, `My files: ${wrong.length} of ${rounds} random rounds went wrong (seeds ${wrong.slice(0, 20).map((w) => w.seed).join(", ")})`);
    ok(rounds < 100 || Object.entries(count).every(([k, n]) => ["gaveUp", "pending", "notebooks", "taken"].includes(k) || n > 0), "My files: every kind of event came up: " + JSON.stringify(count));
  }

  // ---- ten tabs of one browser with an agent in each, a second browser, on one My files (agents)
  {
    const first = Number(process.env.SEED ?? 50001), rounds = Number(process.env.ROUNDS ?? 1000), started = Date.now();
    const count = { edits: 0, rewrites: 0, lists: 0, creates: 0, copies: 0, writes: 0, renames: 0, deletes: 0, refused: 0, conflicts: 0, kills: 0, closes: 0, faults: 0, outages: 0, late: 0, gone: 0 }, wrong = [];
    for (let i = 0; i < rounds; i++) {
      const w = await agents(first + i, count);
      if (w) wrong.push(w);
    }
    console.log(`agents in ten tabs: seeds ${first} to ${first + rounds - 1}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${JSON.stringify(count)}`);
    for (const w of wrong.slice(0, 5)) console.log(`agents in ten tabs: SEED=${w.seed} ROUNDS=1 ${JSON.stringify(w.settings)}: ${w.what}`);
    if (wrong.length) console.log("  " + wrong[0].log.join("\n  "));
    ok(wrong.length === 0, `ten tabs: ${wrong.length} of ${rounds} random rounds went wrong (seeds ${wrong.slice(0, 20).map((w) => w.seed).join(", ")})`);
    ok(rounds < 100 || Object.values(count).every((n) => n > 0), "ten tabs: every kind of event came up: " + JSON.stringify(count));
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
  ok(conflictName("dir/a." + "x".repeat(253), "d", none) === "dir/a." + "x".repeat(239) + " (conflict, d)", "an ending too long to keep whole: the name shortened, its ending with it");
  ok(conflictName("dir/notes.txt", "d", none, 25) === "dir/not (conflict, d).txt" && conflictName("dir/notes.text", "d", none, 19) === "dir/n (conflict, d)", "a path with little room: the name shortened to fit it, its ending last to go");
  const tooLong = [await refused(Promise.resolve().then(() => conflictName("dir/notes.txt", "d", none, 18))), await refused(Promise.resolve().then(() => conflictName("a.txt", "d".repeat(255), none)))];
  ok(tooLong.every((e) => /path is too long/.test(e?.message)), "no room for even one letter of the name: refused");
} finally {
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
