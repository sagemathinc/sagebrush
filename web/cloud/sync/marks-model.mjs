// ci: none (the helper test-cloud-marks.mjs and test-cloud-marks-page.mjs import)
// Files listed in a browser without their contents (web/workspace/cloud-marks.ts), two browsers of one account at random,
// in memory, the same every time for a seed: the real sync (cloud-volume.ts) over the real copy (my-files-ws.ts), with a
// workspace that has Trash and marks as contents.ts changes them. At any wait of a sync: a file written, edited, renamed or
// deleted, a folder renamed or deleted, something put back from Trash, contents let go of or fetched (and the fetch comes
// back later, to a file moved, deleted or listed anew meanwhile), the other browser's whole sync, a request failing before
// or after it was served, a commit landing after its reply was lost, the tab closed for good and opened again; and an entry
// lost, or as it was some time ago, as a browser's storage may be after a crash.
//
// At the end, at rest: every text a person wrote, and nobody since replaced or deleted where it was, is in the volume;
// both browsers list exactly the volume's files, each with its contents or with a mark of just those; nothing waits; and
// where no entry was lost, what was deleted stays deleted.
const enc = new TextEncoder(), dec = new TextDecoder();
const PASS = "correct horse battery staple";

/** The volume's client, in memory. */
function memClient(CloudError) {
  const objects = new Map(), bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
  let head = { generation: 0, snapshot: null, index: [] }, pushes = 0, key = null, config = null;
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

/** A workspace in memory: as api.ts refuses, with Trash, and marks as contents.ts changes them. Each change is one step.
 *  `max`: what a folder holds at most (0: any number); one less is listed in it. */
export function memWorkspace(M, _name, most = 0) {
  const { shaOf } = M;
  let entries = new Map(), ids = 0, times = 0;
  const emptied = new Map(); // (contents.ts EMPTIED)
  const refuse = (code, message, current) => { throw Object.assign(new Error(message), { code, current }); };
  const TRASH = "/Trash", inTrash = (p) => p === TRASH || p.startsWith(TRASH + "/"), up = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
  const under = (p) => [...entries.values()].filter((e) => e.path.startsWith(p + "/"));
  const folders = (p) => {
    for (let i = p.indexOf("/", 1); i > 0; i = p.indexOf("/", i + 1)) {
      const at = p.slice(0, i), e = entries.get(at);
      if (e && e.kind !== "folder") refuse("exists", at + " is a file");
      if (e) continue;
      fits(at);
      entries.set(at, { path: at, kind: "folder", ident: "d" + ++ids, fid: "d" + ids, created: ++times });
    }
  };
  let max = most;
  const full = (d, spare = 0) => max > 0 && !inTrash(d) && [...entries.values()].filter((e) => up(e.path) === d).length >= max - spare; // (Trash is an entry of the top folder's)
  const fits = (p) => { if (!inTrash(p) && full(up(p))) refuse("limit", up(p) + " is full", { folderFull: up(p) }); };
  const room = () => { max = 0; };
  const near = (d) => { while (d !== "/" && !entries.has(d)) d = up(d); return d; }; // (…or the folder it would be made in)
  const same = (p, x) => {
    const e = entries.get(p) ?? refuse("missing", p + " isn't here");
    if (x && (e.kind !== x.kind || e.fid !== x.fid || e.created !== x.created)) refuse("conflict", p + " is another now");
    if (x?.rev !== undefined && (e.kind === "folder" || e.rev !== x.rev)) refuse("conflict", p + " was changed");
    return e;
  };
  const move = (from, to, trashed) => {
    folders(to);
    for (const e of [entries.get(from), ...under(from)]) {
      entries.delete(e.path);
      const n = { ...e, path: to + e.path.slice(from.length) };
      if (e.path === from) { delete n.trashed; if (trashed) n.trashed = trashed; }
      entries.set(n.path, n);
    }
    return entries.get(to);
  };
  const free = (folder, name) => { for (let n = 1; ; n++) { const p = `${folder === "/" ? "" : folder}/${name}${n > 1 ? ` (${n})` : ""}`; if (!entries.has(p)) return p; } };
  const token = (e) => (e?.cloud ? M.tokenOf(e.cloud) : null);
  // (what the sync has of it, whose methods a run may wrap)
  const view = () => { const { entries: _, ...v } = ws; return v; };
  const ws = {
    view,
    identity: { workspace: "one", generation: 1 },
    /** The person makes room: from now on a folder holds any number. */
    room,
    get entries() { return entries; },
    all: () => [...entries.values()],
    files: () => [...entries.values()].filter((e) => e.kind === "file" && !inTrash(e.path)),
    trash: () => [...entries.values()].filter((e) => e.trashed),
    async stat(p) { return entries.get(p); },
    async list(root, { recursive, trash } = {}) { return [...entries.values()].filter((e) => (root === "/" ? trash || !inTrash(e.path) : e.path.startsWith(root + "/")) && (recursive || up(e.path) === root)); },
    async mkdir(p) { folders(p + "/x"); return entries.get(p); },
    async create(p, { content, ident } = {}) {
      if (entries.has(p)) refuse("exists", p + " is there already");
      fits(p);
      folders(p);
      const fid = ident ?? "f" + ++ids;
      const e = { path: p, kind: "file", fid, ident: fid, created: ++times, rev: 0, bytes: content, sha256: shaOf(content) };
      entries.set(p, e);
      return e;
    },
    async write(p, content, { base, expect } = {}) {
      const e = same(p, expect && { ...expect, rev: base });
      if (e.remote) refuse("missing", p + " is in Cloud");
      const n = { ...e, bytes: content, sha256: shaOf(content), rev: e.rev + 1 };
      entries.set(p, n);
      return { entry: n, rev: n.rev };
    },
    async read(p) { const e = same(p); if (!e.bytes) refuse("missing", p + " is in Cloud"); return { entry: e, content: e.bytes, rev: e.rev }; },
    async contents(e) { return e.bytes; },
    async remove(p, expect, _signal, { still } = {}) {
      same(p, expect);
      if (still && !(await still())) refuse("conflict", "asked not to");
      return move(p, free(TRASH, p.slice(p.lastIndexOf("/") + 1)), { from: p, at: ++times });
    },
    async rename(from, to, { expect } = {}) {
      same(from, expect);
      if (entries.has(to) || (to + "/").startsWith(from + "/")) refuse("exists", to + " is there already");
      if (up(to) !== up(from)) fits(to);
      return move(from, to);
    },
    async restore(p) {
      const e = same(p), from = e.trashed.from, folder = up(from);
      fits(from);
      return move(p, free(folder, from.slice(from.lastIndexOf("/") + 1)));
    },
    async emptyTrash(paths) { for (const p of paths ?? [TRASH]) for (const e of [entries.get(p), ...under(p)]) if (e) { entries.delete(e.path); if (e.cloud && !e.cloud.out) emptied.set(e.ident, { id: e.ident, path: e.path, trashed: true, mark: e.cloud }); } },
    async cloudFiles() { return files; },
    /** contents gone from here, if they are still these, the entry left with its mark */
    letGo(p, sha, mark) {
      const e = entries.get(p);
      if (e?.sha256 !== sha || e.cloud) return false;
      const { bytes, sha256, ...rest } = e;
      entries.set(p, { ...rest, remote: true, cloud: { ...mark, size: bytes.length, had: sha } });
      return true;
    },
    /** contents fetched, for the entry with this mark, wherever it is by now */
    install(id, was, bytes) {
      const e = [...entries.values()].find((x) => x.ident === id);
      if (!e?.remote || token(e) !== M.tokenOf(was)) return false;
      const { remote, ...n } = e, { had, ...mark } = e.cloud, sha = shaOf(bytes);
      entries.set(e.path, { ...n, bytes, sha256: sha, rev: e.rev + (had === sha ? 0 : 1), cloud: { ...mark, sha } });
      return true;
    },
    save: () => new Map(entries), lose(p) { entries.delete(p); }, older(p, e) { entries.set(p, e); },
    watch() { return () => {}; },
  };
  const files = {
    async place(_ws, vid, list) {
      return list.map(({ path: p, mark, now }) => {
        const e = entries.get(p), cloud = { vid, ...mark };
        if (now === null ? e : !e?.remote || token(e) !== now) return false;
        if (e) { entries.set(p, { ...e, cloud }); return true; }
        if (full(near(up(p)), 1)) return "full"; // (one place is left to the person: contents.ts listMost)
        try { folders(p); } catch { return false; }
        const fid = "f" + ++ids;
        entries.set(p, { path: p, kind: "file", fid, ident: fid, created: ++times, rev: 0, remote: true, cloud });
        return true;
      });
    },
    async isFull(_ws, folder) { return folder !== null && full(near(folder), 1); },
    async mark(_ws, changes) {
      return changes.map(({ was, mark }) => {
        const e = [...entries.values()].find((x) => x.ident === was.id), left = e ? undefined : emptied.get(was.id);
        if (left) {
          if (token({ cloud: left.mark }) !== M.tokenOf(was.mark) || left.mark.sha !== was.mark.sha || left.mark.out !== was.mark.out) return false;
          if (mark && !mark.out) emptied.set(was.id, { ...left, mark }); else emptied.delete(was.id);
          return true;
        }
        if (!e?.cloud || token(e) !== M.tokenOf(was.mark) || e.cloud.sha !== was.mark.sha || e.cloud.out !== was.mark.out || (!mark && e.remote)) return false;
        const { cloud: _, ...rest } = e;
        entries.set(e.path, mark ? { ...rest, cloud: mark } : rest);
        return true;
      });
    },
    async emptied() { return [...emptied.values()]; },
    async unlist(_ws, _vid, list) {
      return list.map(({ path: p, now }) => { const e = entries.get(p), is = !!e?.remote && token(e) === now; if (is) entries.delete(p); return is; });
    },
  };
  return ws;
}

/** One random run; null, or what went wrong. `make`: a browser's workspace, as memWorkspace has it (an answer may take time). */
export async function round(M, seed, count, make = (name, max) => memWorkspace(M, name, max)) {
  const { VolumeSync, CloudError, CoreError, mockCore, myFilesFiles, tokenOf } = M;
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = ["a", "b", "c", "d/a", "d/b", "d/e/a", "f/a", "f/g/a", "d", "f"];
  const busy = pick([0.02, 0.08, 0.2]), others = pick([0, 0.03, 0.08]), faults = pick([0, 0, 0.02]), closes = pick([0, 0, 0.02]), lates = pick([0, 0, 0.15]), most = pick([0, 0, 1, 2]), losses = pick([0, 0, 0, 0.01]);
  // (which browsers only list what they haven't got, and how many entries a folder of the first holds)
  const only = pick(["", "", "b", "ab"]), max = only === "ab" ? pick([0, 3, 4, 5]) : 0;
  const log = [], drops = new Map(), told = new Set(), unsure = new Set(), flying = [];
  let quiet = true, texts = 0, clock = 1e12, left = 60, depth = 0, lost = false;
  const base = memClient(CloudError), vid = await VolumeSync.create(base, mockCore, PASS);
  // (in which browsers a text was replaced or deleted, and how often, for it may be in several files: one put back in one
  //  browser, it may still be the other's doing, or that of the other file, that it is gone)
  const dropped = { add: (t, b) => drops.set(b + t, (drops.get(b + t) ?? 0) + 1), undo: (t, b) => drops.set(b + t, Math.max(0, (drops.get(b + t) ?? 0) - 1)), has: (t) => !!(drops.get("a" + t) || drops.get("b" + t)) };
  const fail = (what) => ({ what, seed, log, settings: { busy, others, faults, closes, lates, most, losses, only, max } });
  /** the text a mark stands for, read from the volume by its own repository */
  const seen = new Map();
  const volume = async (v, at) => {
    const k = v + ":" + at;
    if (!seen.has(k)) {
      const repo = await VolumeSync.open(base, mockCore, vid, PASS), read = M.volumeFetch(base, vid);
      await repo.loadIndex((await base.head()).index, read);
      seen.set(k, dec.decode(await repo.read(await repo.snapshot(v, read), at, read)));
    }
    return seen.get(k);
  };
  const textOf = async (e) => { if (!e.bytes && !e.cloud) throw new Error("no contents and no mark: " + JSON.stringify(e)); return (e.bytes ? dec.decode(e.bytes) : volume(e.cloud.v, e.cloud.at)); };

  const browsers = await Promise.all(["a", "b"].map(async (name) => {
    const m = new Map();
    return { name, ws: await make(name, name === "a" ? max : 0), store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, running: false, fetching: [], old: new Map(), back: new Set() };
  }));

  /** something a person, or this browser for itself, does in `b` */
  const step = async (b) => {
    const { ws, name } = b, files = await ws.files(), folders = [...new Set(files.map((e) => e.path.split("/").slice(0, -1).join("/")).filter(Boolean))];
    const drop = async (es) => { for (const e of es) dropped.add(await textOf(e), name); };
    const say = (what, line) => { count[what] = (count[what] ?? 0) + 1; log.push(`${name}: ${line}`); };
    const tried = async (f) => { try { await f(); return true; } catch (e) { if (!e.code) throw e; return false; } };
    const what = random();
    // (contents let go of: only those the record has just as they are, as a browser may. And fetched again, the answer later)
    if (what < 0.25 && files.length) {
      const e = pick(files);
      if (e.bytes && !b.letting) {
        // (a sync that runs is waited for, and one that comes waits; the person goes on)
        const t = await tab(b), all = new Map(files.filter((x) => x.bytes && (x === e || chance(0.5))).map((x) => [x.path.slice(1), x.sha256])), during = b.running;
        const l = (b.letting = Promise.race([t.sync.letGo(all).catch((x) => { if (x?.constructor?.name !== "Moved") throw x; }), t.closed]).then((gone) => { for (const p of gone ?? []) say("let go", `${p} is let go of${during ? ", once the sync ended" : ""}`); }).finally(() => { if (b.letting === l) b.letting = b.beside = null; }));
        b.beside = during;
        if (!during) await l; else l.catch((x) => { b.failed = x; });
      } else if (e.remote) b.fetching.push({ id: e.ident, mark: e.cloud, text: await textOf(e) });
      return;
    }
    if (b.fetching.length && what < 0.45) {
      const f = b.fetching.splice(Math.floor(random() * b.fetching.length), 1)[0];
      if (await ws.install(f.id, f.mark, enc.encode(f.text))) say("fetched", `${f.mark.at} is fetched (${f.text})`); else say("too late", `${f.mark.at}, fetched, is another by now`);
      return;
    }
    const trash = await ws.trash();
    if (what < 0.5 && trash.length) {
      const e = pick(trash), back = [e, ...(await ws.all()).filter((x) => x.path.startsWith(e.path + "/"))].filter((x) => x.kind === "file");
      const texts = []; for (const x of back) texts.push(await textOf(x));
      if (await tried(() => ws.restore(e.path))) { say("restored", `${e.trashed.from} is put back (${texts})`); for (const t of texts) { dropped.undo(t, name); unsure.add(t); b.back.add(t); } }
      return;
    }
    if (what < 0.52 && trash.length) { say("emptied", "Trash is emptied"); await ws.emptyTrash(); return; }
    if (what < 0.62 && folders.length) {
      const d = pick(folders), in_ = files.filter((e) => e.path.startsWith(d + "/"));
      if (chance(0.3)) { await drop(in_); await ws.remove(d); return say("folder deleted", `${d} is deleted, with ${await Promise.all(in_.map(async (e) => `${e.path} (${await textOf(e)})`))}`); }
      const to = "/" + pick(PATHS);
      if (await tried(() => ws.rename(d, to))) { say("folder renamed", `${d} is renamed ${to}, with ${await Promise.all(in_.map(async (e) => `${e.path} (${await textOf(e)})`))}`); for (const e of in_) unsure.add(await textOf(e)); }
      return;
    }
    const e = files.length && chance(0.75) ? pick(files) : null;
    if (e && what < 0.72) { await drop([e]); await ws.remove(e.path); return say(e.remote ? "deleted, not here" : "deleted", `${e.path} is deleted (${await textOf(e)})`); }
    if (e && what < 0.85) {
      const to = "/" + pick(PATHS), text = await textOf(e);
      if (await tried(() => ws.rename(e.path, to))) { say(e.remote ? "renamed, not here" : "renamed", `${e.path} is renamed ${to} (${text})`); unsure.add(text); }
      return;
    }
    const text = `text ${++texts} by ${name}`;
    if (e) {
      if (await tried(() => ws.write(e.path, enc.encode(text)))) { say("written", `${e.path} is ${text} (was ${dec.decode(e.bytes)})`); dropped.add(dec.decode(e.bytes), name); told.add(text); } else say("refused", `${e.path} isn't here to write`);
      return;
    }
    const p = "/" + pick(PATHS);
    if (await tried(() => ws.create(p, { content: enc.encode(text) }))) { say("made", `${p} is made: ${text}`); told.add(text); }
  };
  /** the browser's storage lost the entry of a file that isn't here, or has it as it was before */
  const loses = async (b) => {
    const texts = new Map();
    for (const e of await b.ws.files()) if (e.remote) texts.set(e, await textOf(e));
    const now = await b.ws.all(), e = pick([...texts.keys()].filter((x) => now.some((y) => y.path === x.path && y.ident === x.ident && y.cloud?.at === x.cloud.at && y.cloud.v === x.cloud.v && y.remote && y.cloud.out === x.cloud.out))), was = e && b.old.get(e.path), old = was?.remote && was.ident === e.ident && chance(0.5);
    if (!e) return;
    lost = true;
    // (one moved or put back and not sent yet: nothing but its entry says so. What it was is in the volume's history)
    unsure.add(texts.get(e));
    if (e.cloud.out || "/" + e.cloud.at !== e.path || b.back.has(texts.get(e))) dropped.add(texts.get(e), b.name);
    const what = old ? "older" : "lost";
    count[what] = (count[what] ?? 0) + 1;
    log.push(`${b.name}: the entry ${e.path} is ${old ? "an older one again" : "lost"} (${texts.get(e)})`);
    if (old) await b.ws.older(e.path, was); else await b.ws.lose(e.path);
  };

  const wait = async (b, t, request) => {
    // (letting go that waited for a sync goes on beside what comes next: one step at a time all the same)
    if (quiet || (b.beside && !b.running)) return;
    if (left > 0) {
      if (flying.length && chance(0.2)) await flying.shift()();
      while (left > 0 && chance(busy)) { left--; await step(chance(0.7) ? b : pick(browsers)); }
      if (chance(losses)) { left--; await loses(b); }
      if (chance(others) && depth < 1) { depth++; left--; await sync(browsers.find((x) => x !== b)); depth--; }
      if (chance(closes)) { left--; count.closed = (count.closed ?? 0) + 1; log.push(`${b.name}'s tab is closed`); b.tab = null; t.close(); await new Promise(() => {}); }
    }
    if (request && left > 0 && chance(faults)) { left--; count.faults = (count.faults ?? 0) + 1; throw new CloudError(503, "unavailable", "injected"); }
  };
  const waits = (b, t, at, methods, request) => {
    for (const m of methods) {
      const f = at[m];
      at[m] = async (...args) => {
        // (what an operation does while it holds the workspace's lock isn't a wait anyone can use)
        if (t.held) return f(...args);
        await wait(b, t, request);
        t.held = true;
        let out;
        try { out = await f(...args); } finally { t.held = false; }
        await wait(b, t, request);
        return out;
      };
    }
    return at;
  };
  const tab = async (b) => {
    if (b.tab) return b.tab;
    const t = {};
    t.closed = new Promise((r) => (t.close = r));
    const commit = async (...args) => {
      if (quiet || !chance(lates)) return base.commit(...args);
      flying.push(() => base.commit(...args).then(() => { count.late = (count.late ?? 0) + 1; log.push(`${b.name}'s late commit landed`); }, () => {}));
      throw new CloudError(503, "unavailable", "timed out");
    };
    const client = waits(b, t, { ...base, commit }, ["head", "push", "commit", "read"], true);
    const C = await b.ws.cloudFiles(), own = waits(b, t, b.ws.view(), ["stat", "list", "contents", "mkdir", "write", "create", "remove", "rename"], false), inner = waits(b, t, { ...C }, ["place", "mark", "unlist", "isFull", "emptied"], false);
    own.cloudFiles = async () => inner;
    const files = myFilesFiles(own, { scope: vid, store: b.store }), { rename } = files;
    files.rename = async (from, to, sha) => { const r = await rename(from, to, sha); if (r === "done") { count.conflicts = (count.conflicts ?? 0) + 1; log.push(`${b.name} keeps ${from} as ${to}`); } return r; };
    files.letGo = async (l) => { await wait(b, t, false); const out = []; for (const { path, sha, mark } of l) out.push(await b.ws.letGo("/" + path, sha, { vid, ...mark })); await wait(b, t, false); return out; };
    const repo = await VolumeSync.open(base, mockCore, vid, PASS), edit = repo.edit.bind(repo);
    repo.edit = (from, changes, ...rest) => {
      if (most && changes.filter((c) => c.bytes !== null).length > most) return Promise.reject(new CoreError("TooLarge", "split"));
      log.push(`${b.name} sends ${changes.map((c) => `${c.path}${c.from !== undefined ? ` from ${c.from}${c.of ? " of " + c.of.slice(0, 6) : ""}` : c.bytes ? "=" + dec.decode(c.bytes) : " gone"}`).join(", ")}`);
      count.moves = (count.moves ?? 0) + changes.filter((c) => c.from !== undefined).length;
      return edit(from, changes, ...rest);
    };
    t.sync = new VolumeSync(files, { vid, client, repo, listOnly: only.includes(b.name), device: "dev-" + b.name, store: b.store, now: () => ++clock });
    return (b.tab = t);
  };
  const sync = async (b) => {
    if (b.running || (b.letting && !b.beside)) return null; // (the latter waits for this very step)
    b.running = true;
    b.old = await b.ws.save();
    const back = [...b.back], t = await tab(b), s = await Promise.race([t.sync.sync(), t.closed]);
    if (s?.state === "idle") for (const x of back) b.back.delete(x);
    b.running = false;
    if (s) log.push(`${b.name} synced: ${s.state} ${s.message ?? s.generation}: ${(await b.ws.files()).map((e) => e.path.slice(1) + (e.remote ? "*" : "")).join(" ")}`);
    return s;
  };

  quiet = false;
  for (let i = 0; i < 16; i++) {
    for (let n = Math.floor(random() * 5); n > 0; n--) await step(pick(browsers));
    await sync(pick(browsers));
  }
  quiet = true;
  while (flying.length) await flying.shift()();
  for (const b of browsers) { await b.letting; if (b.failed) return fail("letting go: " + (b.failed.stack ?? b.failed)); }
  let last = -1, over = new Map();
  for (let i = 0; ; i++) {
    const s = [];
    for (const b of browsers) { const x = await sync(b); s.push(x); over.set(b, x.over ?? []); }
    // (a full folder has no room for what is in a file's way to be beside it: said, and the person makes room)
    if (max && s[0].state === "idle" && s[0].name_taken && !s[0].too_long) { count["made room"] = (count["made room"] ?? 0) + 1; browsers[0].ws.room(); continue; }
    if (s.some((x) => x.state !== "idle" || x.name_taken || x.unread || x.lost)) return fail("at rest, a sync isn't in sync: " + JSON.stringify(s));
    if (s.every((x) => x.generation === last)) break;
    if (i > 10) return fail("the browsers never come to rest");
    last = s.at(-1).generation;
  }
  const third = await make("c");
  { const m = new Map(), store = { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) };
    const s = await new VolumeSync(myFilesFiles(third.view(), { scope: vid, store }), { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, PASS), device: "dev-c", store }).sync();
    if (s.state !== "idle") return fail("the volume can't be read: " + s.message); }
  const thirds = await third.files(), all = thirds.map((e) => `${e.path} = ${dec.decode(e.bytes)}`).sort(), live = new Set(thirds.map((e) => dec.decode(e.bytes)));
  for (const b of browsers) {
    const here = [];
    for (const e of await b.ws.files()) {
      if (e.cloud && !e.remote) return fail(`${b.name}'s ${e.path}, fetched, still says so`);
      if (e.cloud && (e.cloud.out || "/" + e.cloud.at !== e.path)) return fail(`${b.name}'s ${e.path} has the mark of ${e.cloud.at}${e.cloud.out ? ", out" : ""}`);
      if (e.remote) count["not here at rest"] = (count["not here at rest"] ?? 0) + 1;
      here.push(`${e.path} = ${await textOf(e)}`);
    }
    // (what a full folder has no room for, and only that, isn't listed: said by the sync)
    const beyond = all.filter((x) => !here.includes(x) && over.get(b).includes(x.slice(1, Math.max(1, x.slice(0, x.indexOf(" = ")).lastIndexOf("/")))));
    if (beyond.length) { count["not listed at rest"] = (count["not listed at rest"] ?? 0) + beyond.length; here.push(...beyond); }
    else if (over.get(b).length && !(await Promise.all(over.get(b).map(async (d) => (await b.ws.cloudFiles()).isFull(null, d ? "/" + d : "/")))).every(Boolean)) return fail(`${b.name} says that ${over.get(b)} has more`);
    if (here.sort().join("\n") !== all.join("\n")) return fail(`${b.name} and the volume differ:\n${here.join("\n")}\n---\n${all.join("\n")}`);
    const left = await (await b.ws.cloudFiles()).emptied();
    if (left.length) return fail(`${b.name} still says that ${left.map((m) => m.mark.at)} was deleted from Trash`);
    const p = await b.tab.sync.pending();
    if (p.count) return fail(`${b.name}, at rest, counts changes waiting: ${p.paths}`);
    const g = (await sync(b)).generation;
    if (g !== last) return fail(`${b.name} sends something, though nothing changed`);
  }
  for (const t of told) if (!live.has(t) && !dropped.has(t)) return fail(`"${t}" is gone, and nobody replaced or deleted it`);
  if (!lost && !faults && !closes && !lates) for (const t of live) if (dropped.has(t) && !unsure.has(t)) return fail(`"${t}" is back, though it was replaced or deleted`);
  return null;
}

/** What a random run comes to too rarely: each on its own. */
const CASES = {
  "a file that isn't here is moved, and its old name sent in another push": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.letGo("x");
    await a.ws.rename("/x", "/y"), await a.make("z", "two");
    a.most = 2;
    await a.sync(), await b.sync();
    return state({ y: "one", z: "two" });
  },
  "a file is deleted and put back here while the sync takes it off, for it is gone from the volume": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.letGo("x"), await b.sync();
    await b.ws.remove("/x"), await b.sync();
    const { remove } = a.files;
    a.files.remove = async (...args) => { const t = await a.ws.remove("/x"), r = await remove(...args); await a.ws.restore(t.path); return r; };
    await a.sync();
    a.files.remove = remove;
    await a.sync(), await b.sync();
    return state({ x: "one" });
  },
  "a file is lost from the list, listed again, let go of and lost again": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    for (let i = 0; i < 2; i++) await a.letGo("x"), a.ws.lose("/x"), await a.sync();
    await b.sync();
    return state({ x: "one" });
  },
  "a file put back is sent, and the page closed as soon as its mark says so": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.letGo("x");
    const t = await a.ws.remove("/x");
    await a.sync(), await a.ws.restore(t.path);
    const { mark } = a.files;
    let marked = 0;
    a.files.mark = async (l) => { await mark(l); marked++; throw new Error("closed"); };
    const s = await a.vs.sync();
    a.files.mark = mark;
    if (s.state !== "error" || marked !== 1) return "the page wasn't closed there";
    await a.sync(), await b.sync();
    const { cloud } = a.ws.entries.get("/x");
    return cloud.out ? "its mark says the volume hasn't it" : state({ x: "one" });
  },
  "a file is deleted here while what it is elsewhere is listed, and deleted again as that": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.letGo("x");
    await b.ws.write("/x", enc.encode("two")), await b.sync();
    const { place } = a.files;
    let n = 0;
    a.files.place = async (l) => { if (n++ === 0) await a.ws.remove("/x"); return place(l); };
    await a.sync();
    a.files.place = place;
    if (n !== 2) return `listed ${n} times`;
    await a.ws.remove("/x"), await a.sync(), await b.sync();
    return state({});
  },
  "a page is closed as soon as what a file is elsewhere is listed, and the file deleted as that": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.letGo("x");
    await b.ws.write("/x", enc.encode("two")), await b.sync();
    const { place } = a.files;
    a.files.place = async (l) => { await place(l); throw new Error("closed"); };
    const s = await a.vs.sync();
    a.files.place = place;
    if (s.state !== "error") return "the page wasn't closed there";
    await a.ws.remove("/x"), await b.make("z", "three"), await b.sync(), await a.sync(), await b.sync();
    return state({ z: "three" });
  },
  "a file is made here where a folder is to be listed, as it is listed": async ({ a, b, state }) => {
    await a.make("f/x", "one"), await a.sync(), await b.sync(), await a.letGo("f/x");
    await b.ws.write("/f/x", enc.encode("two")), await b.sync(), await a.ws.remove("/f");
    const { place } = a.files;
    let n = 0;
    a.files.place = async (l) => { if (n++ === 0) await a.make("f", "three"); return place(l); };
    await a.sync();
    a.files.place = place;
    if (n !== 2) return `listed ${n} times`;
    await b.sync();
    return state({ "f/x": "two", "f (conflict, dev-a)": "three" });
  },
  "two files that aren't here take each other's names, and one is changed elsewhere": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x"), await a.letGo("y");
    await a.ws.rename("/x", "/t"), await a.ws.rename("/y", "/x"), await a.ws.rename("/t", "/y");
    await b.ws.write("/x", enc.encode("three")), await b.sync();
    await a.sync(), await b.sync(), await a.sync();
    return state({ y: "one", "x (conflict, dev-a)": "two", x: "three" });
  },
  "a file that isn't here is deleted from Trash too, and one moved before it was": async ({ a, b, state }) => {
    for (const p of ["x", "y", "z"]) await a.make(p, p);
    await a.sync(), await b.sync(), await a.letGo("x"), await a.letGo("y");
    await a.ws.rename("/y", "/w");
    for (const p of ["/x", "/w"]) await a.ws.remove(p);
    await a.ws.emptyTrash(), await a.sync(), await b.sync();
    return state({ z: "z" });
  },
  "…while its move is being sent": async ({ a, b, state }) => {
    for (const p of ["x", "z"]) await a.make(p, p);
    await a.sync(), await b.sync(), await a.letGo("x"), await a.ws.rename("/x", "/y");
    const { mark } = a.files;
    let n = 0;
    a.files.mark = async (l) => { if (n++ === 0) await a.ws.remove("/y"), await a.ws.emptyTrash(); return mark(l); };
    await a.sync();
    a.files.mark = mark;
    await a.sync(), await b.sync();
    return n ? state({ z: "z" }) : "its mark never changed";
  },
  "…or it was changed elsewhere, which stays": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.letGo("x");
    await a.ws.remove("/x"), await a.ws.emptyTrash();
    await b.ws.write("/x", enc.encode("two")), await b.sync(), await a.sync(), await b.sync();
    return (await (await a.ws.cloudFiles()).emptied()).length ? "something is left of the one deleted" : state({ x: "two" });
  },
  "contents are let go of while a sync runs, and a sync asked for meanwhile": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    const { list, letGo } = a.files, during = [];
    let going = false, open = () => {};
    a.files.list = async (...args) => { during.push(going); return list(...args); };
    a.files.letGo = async (l) => { going = true; await new Promise((r) => { open = r; }); const r = await letGo(l); going = false; return r; };
    await b.ws.write("/y", enc.encode("three")), await b.sync();
    const s = a.vs.sync(), g = a.vs.letGo(new Map([["x", a.ws.entries.get("/x").sha256]]));
    if ((await s).state !== "idle") return "the sync failed";
    while (!going) await new Promise((r) => setTimeout(r));
    const n = during.length, t = a.vs.sync();
    if (!a.vs.busy) return "it isn't busy";
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r));
    if (during.length !== n) return "the sync didn't wait";
    open();
    if ((await g).join() !== "x" || (await t).state !== "idle" || during.includes(true)) return `let go of ${await g}; ${JSON.stringify(await t)}`;
    return state({ x: "one", y: "three" });
  },
  // (d holds only so many entries in a folder: of the others it knows that there are more, and asks the volume)
  "a folder made at the name of a file that isn't listed, and one with nothing in it has the copy's name": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 5);
    for (const p of ["p", "q", "r", "s", "x"]) await a.make(p, p);
    await a.sync(), await d.sync();
    for (const p of ["/p", "/q", "/r", "/s"]) await d.ws.remove(p, d.ws.entries.get(p));
    await d.ws.mkdir("/x (conflict, dev-d)/f"), await d.make("x/f", "mine");
    await d.sync(), await a.sync(), await b.sync();
    return state({ x: "x", "x (conflict, dev-d 2)/f": "mine" });
  },
  "…and its folder has no room for a copy: it waits, and is said, until one is renamed": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 3);
    for (const p of ["g/a", "p", "x"]) await a.make(p, p);
    await a.sync(), await d.sync(), await d.ws.rename("/g", "/x");
    const s = await d.vs.sync();
    if (s.state !== "idle" || s.name_taken?.join() !== "x,x/a" || !d.ws.entries.has("/x/a")) return `the sync says ${JSON.stringify(s)}`;
    await a.sync(), await b.sync();
    const bad = await state({ "g/a": "g/a", p: "p", x: "x" });
    if (bad) return bad;
    await d.ws.rename("/x", "/y");
    const t = await d.vs.sync();
    if (t.state !== "idle" || t.name_taken) return `the sync says ${JSON.stringify(t)}`;
    await a.sync(), await b.sync();
    return state({ p: "p", x: "x", "y/a": "g/a" });
  },
  "…or the file comes to where the folder is": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 3);
    await a.make("p", "p"), await a.sync(), await d.sync(), await d.make("x/f", "mine");
    await a.make("x", "x"), await a.sync();
    const s = await d.vs.sync();
    if (s.state !== "idle" || !s.name_taken?.includes("x") || !d.ws.entries.has("/x/f")) return `the sync says ${JSON.stringify(s)}`;
    await d.ws.rename("/x", "/y"), await d.sync(), await a.sync(), await b.sync();
    return state({ p: "p", x: "x", "y/f": "mine" });
  },
  "a move that has to wait, with a folder made at the file's old name": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 3);
    for (const p of ["f/a", "g/c", "x"]) await a.make(p, p);
    await a.sync(), await d.sync();
    await d.ws.rename("/g", "/x"), await d.ws.rename("/f/a", "/x/a"), await d.make("f/a/b", "two");
    const s = await d.vs.sync();
    if (s.state !== "idle" || !["x/a", "x/c", "f/a/b"].every((p) => s.name_taken?.includes(p))) return `the sync says ${JSON.stringify(s)}`;
    await a.sync(), await b.sync();
    const bad = await state({ "f/a": "f/a", "g/c": "g/c", x: "x" });
    if (bad) return bad;
    await d.ws.rename("/x", "/y"), await d.sync(), await a.sync(), await b.sync();
    return state({ "f/a/b": "two", x: "x", "y/a": "f/a", "y/c": "g/c" });
  },
  "a file deleted here, and a folder made at its name, where not everything is listed": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 4);
    for (const p of ["p", "s", "x"]) await a.make(p, p);
    await a.sync(), await d.sync();
    await a.make("q", "q"), await a.sync(), await d.sync();
    for (const p of ["/p", "/x"]) await d.ws.remove(p, d.ws.entries.get(p));
    await d.make("x/f", "new");
    const s = await d.vs.sync();
    if (s.state !== "idle" || s.name_taken) return `the sync says ${JSON.stringify(s)}`;
    await a.sync(), await b.sync();
    return state({ s: "s", q: "q", "x/f": "new" });
  },
};
async function one(M, f) {
  const { VolumeSync, CloudError, CoreError, mockCore, myFilesFiles } = M;
  const client = memClient(CloudError), vid = await VolumeSync.create(client, mockCore, PASS);
  let clock = 1e12;
  const browser = async (name, o = {}, max = 0) => {
    const m = new Map(), store = { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, ws = memWorkspace(M, name, max), files = myFilesFiles(ws, { scope: vid, store });
    files.letGo = async (l) => l.map(({ path, sha, mark }) => ws.letGo("/" + path, sha, { vid, ...mark }));
    const repo = await VolumeSync.open(client, mockCore, vid, PASS), edit = repo.edit.bind(repo), b = { ws, files, most: Infinity };
    repo.edit = (from, changes, ...rest) => (changes.length > b.most ? Promise.reject(new CoreError("TooLarge", "split")) : edit(from, changes, ...rest));
    b.vs = new VolumeSync(files, { ...o, vid, client, repo, device: "dev-" + name, store, now: () => ++clock });
    b.make = (p, text) => ws.create("/" + p, { content: enc.encode(text) });
    b.letGo = async (p) => { if ((await b.vs.letGo(new Map([[p, ws.entries.get("/" + p).sha256]])))[0] !== p) throw new Error(p + " stays"); };
    b.sync = async () => { const s = await b.vs.sync(); if (s.state !== "idle") throw new Error(JSON.stringify(s)); };
    return b;
  };
  const a = await browser("a"), b = await browser("b"), c = await browser("c");
  const state = async (want) => {
    await c.sync();
    const text = Object.fromEntries(c.ws.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)]).sort()), all = (o) => JSON.stringify(Object.entries(o).sort());
    if (all(text) !== all(want)) return `the volume has ${all(text)}`;
    for (const x of [a, b]) { const l = x.ws.files().map((e) => e.path.slice(1)).sort(); if (l.join() !== Object.keys(want).sort().join()) return `a browser lists ${l}`; }
    return null;
  };
  return f({ a, b, state, browser });
}
export const cases = async (M) => {
  for (const [what, f] of Object.entries(CASES)) {
    const bad = await one(M, f).catch((e) => e.stack);
    if (bad) return { what: `${what}: ${bad}`, seed: "its own", log: [], rounds: 0 };
  }
  return null;
};
