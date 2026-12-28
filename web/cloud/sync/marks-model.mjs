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
export function memClient(CloudError) {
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
 *  `max`: what a folder holds at most, `all`: what there is at most (0: any number); one less is listed. */
export function memWorkspace(M, _name, most = 0, all = 0) {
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
      fits(at), grows(at);
      entries.set(at, { path: at, kind: "folder", ident: "d" + ++ids, fid: "d" + ids, created: ++times });
    }
  };
  let max = most;
  const full = (d, spare = 0) => max > 0 && !inTrash(d) && [...entries.values()].filter((e) => up(e.path) === d).length >= max - spare; // (Trash is an entry of the top folder's)
  const fits = (p) => { if (!inTrash(p) && full(up(p))) refuse("limit", up(p) + " is full", { folderFull: up(p) }); };
  const grows = (p) => { if (all && !inTrash(p) && entries.size >= all) refuse("limit", "there is no room for more", { workspaceFull: true }); };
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
    async entryCount() { return entries.size; },
    get limits() { return { maxEntries: all || 1e6, maxFolderEntries: max || 1e6 }; },
    async stat(p) { return entries.get(p); },
    async list(root, { recursive, trash } = {}) { return [...entries.values()].filter((e) => (root === "/" ? trash || !inTrash(e.path) : e.path.startsWith(root + "/")) && (recursive || up(e.path) === root)); },
    async mkdir(p) { folders(p + "/x"); return entries.get(p); },
    async create(p, { content, ident } = {}) {
      if (entries.has(p)) refuse("exists", p + " is there already");
      fits(p), grows(p);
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
    async emptyTrash(paths) { for (const p of paths ?? [TRASH]) for (const e of [entries.get(p), ...under(p)]) if (e) { entries.delete(e.path); if (e.cloud) emptied.set(e.ident, { id: e.ident, path: e.path, trashed: true, mark: e.cloud }); } },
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
    dropHistory: async () => {}, // (this one has none)
    async place(_ws, vid, list) {
      return list.map(({ path: p, mark, now }) => {
        const e = entries.get(p), cloud = { vid, ...mark };
        if (now === null ? e : !e?.remote || token(e) !== now) return false;
        if (e) { entries.set(p, { ...e, cloud }); return true; }
        let more = 1;
        for (let d = up(p); d !== "/" && !entries.has(d); d = up(d)) more++;
        if (all && entries.size + more >= all) return "all";
        if (full(near(up(p)), 1)) return "full"; // (one place is left to the person: contents.ts listMost)
        try { folders(p); } catch { return false; }
        const fid = "f" + ++ids;
        entries.set(p, { path: p, kind: "file", fid, ident: fid, created: ++times, rev: 0, remote: true, cloud });
        return true;
      });
    },
    async isFull(_ws, folder) { return folder === null ? !!all && entries.size >= all - 1 : full(near(folder), 1); },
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
  const { VolumeSync, CloudError, CoreError, mockCore, myFilesFiles, tokenOf, mergeBoth } = M;
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = ["a", "b", "c", "d/a", "d/b", "d/e/a", "f/a", "f/g/a", "d", "f"];
  const busy = pick([0.02, 0.08, 0.2]), others = pick([0, 0.03, 0.08]), faults = pick([0, 0, 0.02]), closes = pick([0, 0, 0.02]), lates = pick([0, 0, 0.15]), most = pick([0, 0, 1, 2]), losses = pick([0, 0, 0, 0.01]);
  // (which browsers only list what they haven't got, and how many entries a folder of the first holds)
  const only = pick(["", "", "b", "ab"]), max = only === "ab" ? pick([0, 3, 4, 5]) : 0;
  const log = [], drops = new Map(), told = new Set(), unsure = new Set(), flying = [];
  // (a text that two browsers renamed, neither knowing of the other's: each takes it off where the other has it. It is in
  //  their Trash then)
  const renames = new Map(), crossed = new Set(); let steps = 0;
  const renamed = (b, t) => { const l = renames.get(t) ?? []; renames.set(t, l); if (l.some((x) => x.b !== b && x.sent > (b.knew ?? 0))) crossed.add(t); l.push({ b, sent: Infinity }); };
  let quiet = true, texts = 0, clock = 1e12, left = 60, depth = 0, lost = false;
  const base = memClient(CloudError), vid = await VolumeSync.create(base, mockCore, PASS);
  // (in which browsers a text was replaced or deleted, and how often, for it may be in several files: one put back in one
  //  browser, it may still be the other's doing, or that of the other file, that it is gone)
  const dropped = { add: (t, b) => drops.set(b + t, (drops.get(b + t) ?? 0) + 1), undo: (t, b) => drops.set(b + t, Math.max(0, (drops.get(b + t) ?? 0) - 1)), has: (t) => !!(drops.get("a" + t) || drops.get("b" + t)) };
  // (whether the record `b` began again with, an older one, has this text. Of one that has a mark it may)
  const inRecord = async (b, text, e) => (e?.cloud && b.stale !== "") || b.stale.includes(await shaOf(text));
  const fail = (what) => ({ what, seed, log, settings: { busy, others, faults, closes, lates, most, losses, only, max } });
  const shaOf = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text))), (x) => x.toString(16).padStart(2, "0")).join("");
  /** the texts there are, by their SHA-256: the real workspace's list has no contents */
  /** what `b`'s record of the volume has at a path, as a text */
  const recorded = (b, path) => { for (const v of b.map.values()) try { const t = texted.get(JSON.parse(v).files?.[path.slice(1)]); if (t) return t; } catch {} };
  const texted = new Map(), tell = async (text) => { told.add(text); texted.set(await shaOf(text), text); };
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
  const textOf = async (e) => { if (!e.bytes && !e.cloud && texted.has(e.sha256)) return texted.get(e.sha256); if (!e.bytes && !e.cloud) throw new Error("no contents and no mark: " + JSON.stringify(e)); return (e.bytes ? dec.decode(e.bytes) : volume(e.cloud.v, e.cloud.at)); };

  const browsers = await Promise.all(["a", "b"].map(async (name) => {
    const m = new Map();
    return { name, ws: await make(name, name === "a" ? max : 0), store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, running: false, fetching: [], restored: new Set(), old: new Map(), oldStore: new Map(), map: m, trashed: new Map(), back: new Set(), since: new Set(), stale: "" };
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
      if (await tried(() => ws.restore(e.path))) { say("restored", `${e.trashed.from} is put back (${texts})`); for (const [i, t] of texts.entries()) { dropped.undo(t, name); unsure.add(t); b.restored.add(t), b.back.add(t), b.since.add(t); if ((back[i].remote && b.lost) || (await inRecord(b, t, back[i]))) dropped.add(t, name); } }
      return;
    }
    if (what < 0.52 && trash.length) {
      say("emptied", "Trash is emptied");
      // (one put back while a sync that took it off was cut short is taken off once more, to Trash: here the person deletes it)
      for (const x of await ws.all()) if (x.trashed && x.kind === "file" && b.restored.has(await textOf(x))) dropped.add(await textOf(x), name);
      await ws.emptyTrash(); return;
    }
    if (what < 0.62 && folders.length) {
      const d = pick(folders), in_ = files.filter((e) => e.path.startsWith(d + "/"));
      if (chance(0.3)) { await drop(in_); await ws.remove(d); return say("folder deleted", `${d} is deleted, with ${await Promise.all(in_.map(async (e) => `${e.path} (${await textOf(e)})`))}`); }
      const to = "/" + pick(PATHS);
      if (await tried(() => ws.rename(d, to))) { say("folder renamed", `${d} is renamed ${to}, with ${await Promise.all(in_.map(async (e) => `${e.path} (${await textOf(e)})`))}`); for (const e of in_) { const t = await textOf(e); unsure.add(t); renamed(b, t); if (await inRecord(b, t, e)) dropped.add(t, name); } }
      return;
    }
    const e = files.length && chance(0.75) ? pick(files) : null;
    if (e && what < 0.72) { await drop([e]); await ws.remove(e.path); return say(e.remote ? "deleted, not here" : "deleted", `${e.path} is deleted (${await textOf(e)})`); }
    if (e && what < 0.85) {
      const to = "/" + pick(PATHS), text = await textOf(e);
      if (await tried(() => ws.rename(e.path, to))) { say(e.remote ? "renamed, not here" : "renamed", `${e.path} is renamed ${to} (${text})`); unsure.add(text); renamed(b, text); if (await inRecord(b, text, e)) dropped.add(text, name); }
      return;
    }
    const text = `text ${++texts} by ${name}`;
    if (e) {
      if (await tried(() => ws.write(e.path, enc.encode(text)))) { say("written", `${e.path} is ${text} (was ${dec.decode(e.bytes)})`); dropped.add(dec.decode(e.bytes), name);
        // (a pull that was cut short may have put that there: by the record it is still the text before, which another may have
        //  put back meanwhile, and which this one replaces then. It is in the volume's history)
        const was = recorded(b, e.path); if (was) dropped.add(was, name);
        await tell(text); } else say("refused", `${e.path} isn't here to write`);
      return;
    }
    const p = "/" + pick(PATHS);
    if (await tried(() => ws.create(p, { content: enc.encode(text) }))) { say("made", `${p} is made: ${text}`); await tell(text); }
  };
  /** the browser's storage lost the entry of a file that isn't here, or has it as it was before */
  const loses = async (b) => {
    // (its record of the volume, an older one again. A file that isn't here and was, by that record, may go with it)
    if (b.oldStore.size && chance(0.3)) {
      lost = true;
      for (const e of b.old.values()) if (e.kind === "file" && !(await b.ws.all()).some((x) => x.ident === e.ident && x.path === e.path)) dropped.add(await textOf(e), b.name);
      for (const e of await b.ws.files()) if (e.remote && b.back.has(await textOf(e))) dropped.add(await textOf(e), b.name);
      // (and one put back, or renamed, that the record has where it is now, though the volume was told since that it went from
      //  there: by that record it is the others who deleted or replaced it. It's in the volume's history, and mostly in Trash)
      b.stale = [...b.oldStore.values()].join();
      // (or a commit still on its way does, which that record says nothing of)
      for (const t of b.back) if (flying.length || (await inRecord(b, t))) dropped.add(t, b.name);
      b.map.clear(); for (const [k, v] of b.oldStore) b.map.set(k, v);
      b.tab = null; // (as the browser starts)
      count["older record"] = (count["older record"] ?? 0) + 1;
      log.push(`${b.name}: its record is an older one again`);
      return;
    }
    const texts = new Map();
    for (const e of await b.ws.files()) if (e.remote) texts.set(e, await textOf(e));
    const now = await b.ws.all(), e = pick([...texts.keys()].filter((x) => now.some((y) => y.path === x.path && y.ident === x.ident && y.cloud?.at === x.cloud.at && y.cloud.v === x.cloud.v && y.remote && y.cloud.out === x.cloud.out))), was = e && b.old.get(e.path), old = was?.remote && was.ident === e.ident && chance(0.5);
    if (!e) return;
    lost = true;
    // (one moved or put back and not sent yet: nothing but its entry says so. What it was is in the volume's history. And with
    //  the entry lost and the record an older one too, from before it was let go of, nothing says that it wasn't deleted here)
    unsure.add(texts.get(e));
    if (e.cloud.out || "/" + e.cloud.at !== e.path || b.back.has(texts.get(e)) || (await inRecord(b, texts.get(e), e))) dropped.add(texts.get(e), b.name);
    // (its marks aren't those of its record from here on: one put back from Trash while the commit that deleted it landed, its
    //  answer lost, looks like one that the others deleted. It is in the volume's history)
    b.lost = (b.lost ?? 0) + 1;
    for (const x of texts.values()) if (b.back.has(x)) dropped.add(x, b.name);
    const what = old ? "older" : "lost";
    count[what] = (count[what] ?? 0) + 1;
    log.push(`${b.name}: the entry ${e.path} is ${old ? "an older one again" : "lost"} (${texts.get(e)})`);
    if (old) await b.ws.older(e.path, was); else await b.ws.lose(e.path);
  };
  /** the entry of a file that isn't here and is as the volume has it, in Trash again, as it was before it was put back */
  const again = async (b) => {
    const now = await b.ws.all(), l = [...b.trashed.values()].filter((t) => !now.some((x) => x.path === t.path) && now.some((x) => x.ident === t.ident && x.remote && !x.trashed && !x.cloud.out && "/" + x.cloud.at === x.path));
    if (!l.length) return false;
    const was = pick(l), e = now.find((x) => x.ident === was.ident), text = await textOf(e);
    if (b.back.has(text)) return false;
    lost = true;
    // (with the very mark it has now, it is as if it were deleted now)
    if (was.cloud.at === e.cloud.at && was.cloud.v === e.cloud.v) dropped.add(text, b.name);
    unsure.add(text);
    count["in Trash again"] = (count["in Trash again"] ?? 0) + 1;
    log.push(`${b.name}: the entry ${e.path} is in Trash again (${text})`);
    await b.ws.lose(e.path), await b.ws.older(was.path, was);
    return true;
  };
  const storage = async (b) => { if (!(chance(0.8) && (await again(b)))) await loses(b); };

  const wait = async (b, t, request) => {
    // (letting go that waited for a sync goes on beside what comes next: one step at a time all the same)
    // (…also as it begins, the sync it waited for just over)
    if (quiet) return;
    await null; // (…which it says only once its first request is on its way)
    if (b.beside && (!b.running || t.sync.letting)) return;
    if (left > 0) {
      if (flying.length && chance(0.2)) await flying.shift()();
      while (left > 0 && chance(busy)) { left--; await step(chance(0.7) ? b : pick(browsers)); }
      // (of a browser that doesn't sync just now)
      if (chance(losses)) { left--; const x = browsers.find((x) => !x.running); if (x) await storage(x); }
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
    t.sync = new VolumeSync(files, { vid, client, repo, listOnly: only.includes(b.name), device: "dev-" + b.name, merge: M.apart ? undefined : mergeBoth, store: b.store, now: () => ++clock });
    return (b.tab = t);
  };
  const sync = async (b) => {
    if (b.running || (b.letting && !b.beside)) return null; // (the latter waits for this very step)
    b.running = true;
    b.old = await b.ws.save(), b.oldStore = new Map(b.map);
    for (const e of b.old.values()) if (e.trashed && e.kind === "file" && e.remote) b.trashed.set(e.ident, e);
    const back = [...b.back], stale = b.stale, lostBefore = b.lost; b.since = new Set();
    const t = await tab(b), s = await Promise.race([t.sync.sync(), t.closed]);
    // (put back and in the volume; not where a commit of ours that deleted it landed meanwhile)
    if (s?.state === "idle") { if (s.generation === (await base.head()).generation) { for (const l of renames.values()) for (const x of l) if (x.b === b && x.sent === Infinity) x.sent = ++steps; b.knew = ++steps; } if (s.generation === (await base.head()).generation) for (const x of back) if (!b.since.has(x)) b.back.delete(x); if (b.stale === stale) b.stale = ""; if (b.lost === lostBefore) b.lost = 0; }
    b.running = false;
    if (s) log.push(`${b.name} synced: ${s.state} ${s.message ?? s.generation}: ${(await b.ws.files()).map((e) => e.path.slice(1) + (e.remote ? "*" : "")).join(" ")}`);
    return s;
  };

  quiet = false;
  for (let i = 0; i < 16; i++) {
    for (let n = Math.floor(random() * 5); n > 0; n--) await step(pick(browsers));
    if (losses && left > 0 && chance(0.3)) { left--; await storage(pick(browsers)); }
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
  const trashed = new Set(); for (const b of browsers) for (const e of await b.ws.all()) if (e.trashed || e.path.startsWith("/Trash/")) if (e.kind === "file") trashed.add(await textOf(e));
  for (const t of told) if (!live.has(t) && !dropped.has(t) && !(crossed.has(t) && trashed.has(t))) return fail(`"${t}" is gone, and nobody replaced or deleted it`);
  if (!lost && !faults && !closes && !lates) for (const t of live) if (dropped.has(t) && !unsure.has(t)) return fail(`"${t}" is back, though it was replaced or deleted`);
  return null;
}

/** What some round of a run has come to, or the run says nothing of it. */
export const KINDS = ["made", "written", "refused", "deleted", "deleted, not here", "renamed", "renamed, not here", "folder renamed", "folder deleted", "restored", "emptied", "let go", "fetched", "too late", "moves", "conflicts", "faults", "closed", "late", "lost", "older", "older record", "in Trash again", "not here at rest"];

/** What a random run comes to too rarely: each on its own. */
const CASES = {
  "a file that isn't here is deleted by the files' own account, another one signed in before": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x");
    a.own.away = (t) => t === null;
    await a.ws.remove("/x"); await a.sync(), await a.sync(), await b.sync(), await a.sync();
    return state({ y: "two" });
  },
  "…or its folder is": async ({ a, b, state }) => {
    await a.make("f/x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("f/x");
    a.own.away = (t) => t === null;
    await a.ws.remove("/f"); await a.sync(), await a.sync(), await b.sync(), await a.sync();
    return state({ y: "two" });
  },
  "…deleted while the other account is in, it stays": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x");
    a.own.away = (t) => true;
    await a.ws.remove("/x"); a.own.away = (t) => t === null || t !== undefined; await a.sync(), await a.sync(), await b.sync(), await a.sync();
    return state({ x: "one", y: "two" });
  },
  "…deleted by nobody knows whom, from Trash too, it stays": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x");
    a.own.away = (t) => t === null;
    await a.ws.remove("/x"); await a.ws.emptyTrash(); await a.sync(), await a.sync(), await b.sync(), await a.sync();
    return state({ x: "one", y: "two" });
  },
  "…or it was fetched again, then deleted": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x");
    const e = a.ws.entries.get("/x"); await a.ws.install(e.ident, e.cloud, enc.encode("one"));
    a.own.away = (t) => t === null;
    await a.ws.remove("/x"); await a.sync(), await a.sync(), await b.sync(), await a.sync();
    return state({ y: "two" });
  },
  "a file deleted here, no answer; a pull is cut short before it writes a later version: what is renamed to it stays": async ({ a, b, state, client }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    await b.ws.remove("/x"), await b.unanswered(client);
    await a.ws.write("/x", enc.encode("two")), await a.sync();
    await b.cut("write"), await a.ws.remove("/x"), await a.sync();
    await b.ws.rename("/y", "/x"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "two" });
  },
  "…or before it is known to have written it, and the person puts another with the same text there": async ({ a, b, state, client }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    await b.ws.remove("/x"), await b.unanswered(client);
    await a.ws.write("/x", enc.encode("two")), await a.sync();
    await b.cut("write", true), await a.ws.remove("/x"), await a.sync();
    await b.ws.remove("/x"), await b.ws.rename("/y", "/x"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "two" });
  },
  "…a pull that wrote it, cut short before its record: deleted there, it goes": async ({ a, b, state, client }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    await b.ws.remove("/x"), await b.unanswered(client);
    await a.ws.write("/x", enc.encode("three")), await a.sync();
    await b.cut("write", true), await a.ws.remove("/x"), await a.sync();
    await b.sync(), await a.sync(), await b.sync();
    return state({ y: "two" });
  },
  "…or that only listed it": async ({ a, browser, state, client }) => {
    const b = await browser("l", { listOnly: true });
    await a.make("x", "one"), await a.sync(), await b.sync();
    await b.ws.remove("/x"), await b.unanswered(client);
    await a.ws.write("/x", enc.encode("two")), await a.sync();
    await b.cut("place", true), await a.ws.remove("/x"), await a.sync();
    await b.sync(), await a.sync(), await b.sync();
    return state({}, [a, b]);
  },
  "…or was about to, and another is renamed to it: once, under that name": async ({ a, browser, state, client }) => {
    const b = await browser("l", { listOnly: true });
    await a.make("x", "one"), await a.make("y", "other"), await a.sync(), await b.sync();
    await b.ws.remove("/x"), await b.unanswered(client);
    await a.ws.write("/x", enc.encode("two")), await a.sync();
    await b.cut("place"), await a.ws.remove("/x"), await a.sync();
    await b.ws.rename("/y", "/x"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "other" }, [a, b]);
  },
  "a file sent, no answer, and deleted here: gone after 100 commits of others too": async ({ a, b, state, client }) => {
    await a.make("y", "0"), await a.sync(), await b.sync();
    await b.make("x", "sent"), await b.unanswered(client, true), await b.ws.remove("/x"), b.again();
    for (let i = 1; i <= 100; i++) await a.ws.write("/y", enc.encode(`${i}`)), await a.sync();
    await b.sync(), await a.sync(), await b.sync();
    return state({ y: "100" });
  },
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
  "a file that isn't here is moved to where the volume has a folder by now, and another deleted, after the sync has listed what is here": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("z", "two"), await a.sync(), await b.sync(), await b.letGo("x");
    await a.make("y/q", "three"), await a.sync();
    const { list } = b.files;
    b.files.list = async (...args) => { b.files.list = list; const l = await list(...args); await b.ws.rename("/x", "/y"), await b.ws.remove("/z"); return l; };
    await b.sync(), await b.sync(), await a.sync();
    return state({ "y/q": "three", "y (conflict, dev-b)": "one" });
  },
  "a folder of a file that isn't here is a file in the volume by now, and is deleted here after the sync has listed what is here; then another is deleted": async ({ a, b, state }) => {
    await a.make("c/x", "one"), await a.make("z", "two"), await a.sync(), await b.sync(), await b.letGo("c/x");
    await a.ws.remove("/c"), await a.make("c", "three"), await a.sync();
    const { list } = b.files;
    b.files.list = async (...args) => { b.files.list = list; const l = await list(...args); await b.ws.remove("/c"); return l; };
    await b.sync(), await b.ws.remove("/z"), await b.sync(), await a.sync();
    return state({ c: "three" });
  },
  "a file is fetched as the sync takes it off the list, for it is gone from the volume; then another is deleted": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("z", "two"), await a.sync(), await b.sync(), await b.letGo("x");
    await a.ws.remove("/x"), await a.sync();
    const { remove } = b.files;
    b.files.remove = async (...args) => { b.files.remove = remove; const e = b.ws.entries.get("/x"); b.ws.install(e.ident, e.cloud, enc.encode("one")); return remove(...args); };
    await b.sync(), await b.ws.remove("/z"), await b.sync(), await a.sync();
    return state({});
  },
  "…and written at once: it is the person's": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("z", "two"), await a.sync(), await b.sync(), await b.letGo("x");
    await a.ws.remove("/x"), await a.sync();
    const { remove } = b.files;
    b.files.remove = async (...args) => { b.files.remove = remove; const e = b.ws.entries.get("/x"); b.ws.install(e.ident, e.cloud, enc.encode("one")), await b.ws.write("/x", enc.encode("three")); return remove(...args); };
    await b.sync(), await b.ws.remove("/z"), await b.sync(), await a.sync();
    return state({ x: "three" });
  },
  "a sync begins again, one file listed anew already, and another is deleted meanwhile": async ({ a, b, state }) => {
    for (const p of ["x", "y", "z"]) await a.make(p, p);
    await a.sync(), await b.sync(), await b.letGo("x"), await b.letGo("y");
    for (const p of ["x", "y"]) await a.ws.write("/" + p, enc.encode(p + "2"), { base: a.ws.entries.get("/" + p).rev });
    await a.sync();
    const { place } = b.files;
    b.files.place = async (...args) => {
      const is = await place(...args), e = b.ws.entries.get("/y");
      b.files.place = place;
      b.ws.install(e.ident, e.cloud, enc.encode("y")), await b.ws.remove("/z");
      return is;
    };
    await b.sync(), await a.sync(), await b.sync();
    return state({ x: "x2", y: "y2" });
  },
  "a sync that has just listed many begins again, and one listed before is deleted meanwhile": async ({ a, b, browser, state }) => {
    const d = await browser("d", { listOnly: true }, 30);
    for (const p of ["w", "z"]) await a.make(p, p);
    await a.sync(), await d.sync();
    for (const p of ["x", "y"]) await a.make(p, p);
    await a.ws.write("/z", enc.encode("z2"), { base: a.ws.entries.get("/z").rev }), await a.sync();
    const { place } = d.files;
    d.files.place = async (...args) => {
      const is = await place(...args), e = d.ws.entries.get("/z");
      d.files.place = place;
      d.ws.install(e.ident, e.cloud, enc.encode("z")), await d.ws.remove("/w");
      return is;
    };
    await d.sync(), await a.sync(), await d.sync(), await b.sync();
    return state({ x: "x", y: "y", z: "z2" });
  },
  "a file is put back from Trash after a sync has listed what is here, and it's gone from the volume; then another is deleted": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("z", "two"), await a.sync(), await b.sync(), await b.letGo("x");
    await a.ws.remove("/x"), await a.make("n", "new"), await a.sync(), await b.ws.remove("/x");
    const { write } = b.files, t = b.ws.trash()[0].path;
    b.files.write = async (...args) => { b.files.write = write; const is = await write(...args); await b.ws.restore(t), await b.ws.remove("/z"); return is; };
    await b.sync(), await b.sync(), await a.sync();
    return state({ x: "one", n: "new" });
  },
  "two files are deleted, one of them not here, and this browser's copy is cleared before that is sent": async ({ a, b, state }) => {
    for (const p of ["w", "x", "y"]) await a.make(p, p);
    await a.sync(), await a.letGo("x"), await a.ws.remove("/x"), await a.ws.remove("/y"), await a.clear([]);
    await a.sync(), await a.sync(), await b.sync();
    return state({ w: "w" });
  },
  "a file that isn't here is renamed, and this browser's copy is cleared before that is sent": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await a.letGo("x"), await a.ws.rename("/x", "/z"), await a.clear([]);
    await a.sync(), await a.sync(), await b.sync();
    return state({ y: "two", z: "one" });
  },
  "two files are deleted, one of them not here, and this browser's copy is cleared before that is sent (all of it)": async ({ a, b, state }) => {
    for (const p of ["v", "w", "x", "y"]) await a.make(p, p);
    await a.sync(), await a.letGo("v"), await a.letGo("x"), await a.ws.remove("/x"), await a.ws.remove("/y"), await a.clear(["w"]);
    await a.sync(), await a.sync(), await b.sync();
    return state({ v: "v", w: "w" });
  },
  "a file that isn't here is renamed, and this browser's copy is cleared before that is sent (all of it)": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await a.letGo("x"), await a.ws.rename("/x", "/z"), await a.clear(["y"]);
    await a.sync(), await a.sync(), await b.sync();
    return state({ y: "two", z: "one" });
  },
  "a file is lost from the list, listed again, let go of and lost again": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    for (let i = 0; i < 2; i++) await a.letGo("x"), a.ws.lose("/x"), await a.sync();
    await b.sync();
    return state({ x: "one" });
  },
  "a file is deleted, put back and sent, and the list is the one from before it was put back": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.letGo("x"), await b.sync(), await a.ws.remove("/x");
    const old = a.ws.save(), t = a.ws.trash()[0].path;
    await a.sync(), await b.sync(), await a.ws.restore(t), await a.sync(), await b.sync();
    for (const p of [...a.ws.entries.keys()]) a.ws.lose(p);
    for (const [p, e] of old) a.ws.older(p, e);
    await a.sync(), await b.sync(), await a.sync();
    return state({ x: "one" });
  },
  "files are let go of, one is lost from the list, and the record is the one from before": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    const old = new Map(a.map);
    await a.letGo("x"), await a.letGo("y"), a.ws.lose("/x");
    a.map.clear(); for (const [k, v] of old) a.map.set(k, v);
    a.again();
    await a.sync(), await b.sync(), await a.sync();
    return state({ x: "one", y: "two" });
  },
  "the record is the one from before a file was deleted, and it is put back; the page, begun again, may let go of nothing yet": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    const old = new Map(a.map), sha = a.ws.entries.get("/x").sha256;
    await a.ws.remove("/x"), await a.sync(), await a.ws.restore([...a.ws.entries.values()].find((e) => e.trashed).path);
    a.map.clear(); for (const [k, v] of old) a.map.set(k, v);
    a.again();
    if ((await a.vs.letGo(new Map([["x", sha]]))).length) return "its only contents go";
    await a.sync(), await b.sync(), await a.sync();
    if (![...a.ws.entries.values()].some((e) => e.bytes && dec.decode(e.bytes) === "one")) return "its contents aren't here";
    await a.letGo("y");
    return state({ y: "two" });
  },
  "a file is deleted, no answer comes for that, and it is put back: its contents stay, for another tab too": async ({ a, b, state, client }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    const sha = a.ws.entries.get("/x").sha256, { commit } = client, other = a.vs;
    await a.ws.remove("/x"), a.again();
    client.commit = async (...args) => { client.commit = commit; await commit(...args); throw new Error("no answer"); };
    if ((await a.vs.sync()).state !== "error") return "the sync went well";
    await a.ws.restore(a.ws.trash()[0].path);
    if ((await other.letGo(new Map([["x", sha]]))).length) return "its only contents go";
    await a.sync(), await b.sync(), await a.sync();
    return state({ x: "one" });
  },
  "contents are to go, and the record that says so can't be kept: they stay": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    const { record } = a.vs, sha = a.ws.entries.get("/x").sha256, other = new Map([["y", a.ws.entries.get("/y").sha256]]);
    record.kept = async () => { throw new Error("no room"); };
    const old = new Map(a.map), said = await a.vs.letGo(new Map([["x", sha]])).then(() => false, () => true);
    delete record.kept;
    a.map.clear(); for (const [k, v] of old) a.map.set(k, v); // (what is in the store is what was there)
    if (!a.ws.entries.get("/x").bytes) return "they went";
    if (!said) return "nothing says so";
    if ((await a.vs.letGo(other)).length) return "others go before a sync has put the record right";
    await a.sync(), await b.sync(), await a.sync();
    if ((await a.vs.letGo(other)).join() !== "y") return "none go after it either";
    return state({ x: "one", y: "two" });
  },
  "two files that aren't here are moved and sent, and the contents of one come in just then": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x"), await a.letGo("y");
    await a.ws.rename("/x", "/v"), await a.ws.rename("/y", "/w");
    const { mark } = a.files, e = a.ws.entries.get("/w");
    a.files.mark = async (...args) => { a.files.mark = mark; await a.ws.install(e.ident, e.cloud, enc.encode("two")); return mark(...args); };
    await a.sync();
    if (a.ws.entries.get("/v").cloud?.out) return "its mark is out";
    await b.sync(), await a.sync();
    return state({ v: "one", w: "two" });
  },
  ...Object.fromEntries([["", async () => {}, async () => {}, 0], [", another file sent between that and their contents let go of", async (a) => { await a.make("z", "three"), await a.sync(); }, async () => {}, 0],
    [", which is fetched", async () => {}, async (a) => { const e = a.ws.entries.get("/x"); await a.ws.install(e.ident, e.cloud, enc.encode("one")); }, 0], [", many others sent since", async () => {}, async () => {}, 40]].map(([what, between, then, many]) =>
    ["two files that aren't here are deleted, no answer comes for that, and one is put back, the other gone from Trash" + what, async ({ a, b, state, client }) => {
      await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x"), await a.letGo("y");
      await between(a);
      const t = await a.ws.remove("/x"), { commit } = client;
      await a.ws.remove("/y");
      client.commit = async (...args) => { client.commit = commit; await commit(...args); throw new Error("no answer"); };
      await a.vs.sync();
      if (client.commit !== commit) return "nothing was sent";
      await a.ws.restore(t.path), await a.ws.emptyTrash();
      await then(a);
      for (let i = 0; i < many; i++) await (i ? b.ws.write("/w", enc.encode("four " + i)) : b.make("w", "four 0")), await b.sync();
      await a.sync(), await b.sync(), await a.sync();
      return state({ x: "one", ...(what.includes("another file") ? { z: "three" } : {}), ...(many ? { w: "four " + (many - 1) } : {}) });
    }])),
  ...Object.fromEntries([["", false], [" though Cloud no longer keeps that commit", true]].map(([what, gone]) => ["a file is deleted, no answer comes for that, it is put back, and many others are sent since: its contents stay" + what, async ({ a, b, state, client, CoreError }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    const t = await a.ws.remove("/x"), { commit } = client;
    client.commit = async (...args) => { client.commit = commit; await commit(...args); throw new Error("no answer"); };
    await a.vs.sync(), await a.ws.restore(t.path);
    const { snapshot } = await client.head(), { repo } = a.vs, read = repo.snapshot.bind(repo);
    if (gone) repo.snapshot = (id, ...rest) => (id === snapshot ? Promise.reject(new CoreError("MissingBlob", id)) : read(id, ...rest));
    for (let i = 0; i < 40; i++) await (i ? b.ws.write("/w", enc.encode("four " + i)) : b.make("w", "four 0")), await b.sync();
    await a.sync(), await b.sync();
    return state({ x: "one", w: "four 39" });
  }])),
  "the record is the one from before an answer that never came, and the list has a later version": async ({ a, b, state, client }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.ws.write("/x", enc.encode("two"));
    const { commit } = client;
    client.commit = async (...args) => { client.commit = commit; await commit(...args); throw new Error("no answer"); };
    if ((await a.vs.sync()).state !== "error") return "the sync went well";
    const old = new Map(a.map);
    await a.sync(), await b.sync(), await b.ws.write("/x", enc.encode("three")), await b.sync(), await a.sync(), await a.letGo("x");
    a.map.clear(); for (const [k, v] of old) a.map.set(k, v);
    a.again();
    await a.sync(), await b.sync(), await a.sync();
    if (a.ws.entries.get("/x").cloud?.out) return "its mark is out";
    return state({ x: "three" });
  },
  "a pull is cut short once a file that isn't here has its later version, another's contents would go, and the first is deleted": async ({ a, b, state }) => {
    await a.make("w", "one"), await a.make("x", "two"), await a.sync(), await b.sync(), await a.letGo("w");
    const sha = a.ws.entries.get("/x").sha256, { place } = a.files;
    await b.ws.write("/w", enc.encode("three")), await b.make("z", "four"), await b.sync();
    a.files.place = async (...args) => { a.files.place = place; await place(...args); throw new Error("cut short"); };
    if ((await a.vs.sync()).state !== "error") return "the sync went well";
    if ((await a.vs.letGo(new Map([["x", sha]]))).length) return "contents went after a sync that was cut short";
    await b.ws.remove("/w"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "two", z: "four" });
  },
  "the store refuses the record of a sync that took a deletion over, then has room: nothing goes before the next sync": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    const sha = a.ws.entries.get("/x").sha256;
    await b.ws.remove("/x"), await b.sync();
    let refused = 0;
    a.map.set = () => { refused++; throw new Error("no room"); };
    const how = await a.vs.sync().then((s) => s.state, () => "threw");
    delete a.map.set;
    if (!refused || how === "idle") return `the store refused ${refused} times, and the sync ended ${how}`;
    if ((await a.vs.letGo(new Map([["x", sha]]))).length) return "contents went though the record is an older one";
    await a.sync();
    if (![...a.ws.entries.values()].some((e) => e.path !== "/x" && e.sha256 === sha && e.bytes)) return "what was deleted isn't in Trash";
    return state({ y: "two" });
  },
  "deleted by another device, let go of here before a sync knows it: off the list, and in that one's Trash": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    const sha = a.ws.entries.get("/x").sha256;
    await b.ws.remove("/x"), await b.sync(), await a.letGo("x"), await a.sync();
    if (![...b.ws.entries.values()].some((e) => e.path !== "/x" && e.sha256 === sha && e.bytes)) return "it is in no Trash";
    return state({ y: "two" });
  },
  "a folder is a file there now, and the contents of what it had come here as a sync takes that off": async ({ a, b, state }) => {
    await a.make("d/a", "one"), await a.sync(), await b.sync(), await a.letGo("d/a");
    await b.ws.remove("/d"), await b.make("d", "two"), await b.sync();
    const f = [...a.ws.entries.values()].find((e) => e.path === "/d/a"), { remove } = a.files;
    a.files.remove = async (...args) => { a.files.remove = remove; await a.ws.install(f.ident, f.cloud, enc.encode("one")); return remove(...args); };
    await a.sync(), await b.sync(), await a.sync();
    return state({ d: "two" });
  },
  "a file that isn't here is renamed, another takes its name as a sync has just listed them, and a third is deleted": async ({ a, b, state }) => {
    await a.make("w", "three"), await a.make("x", "one"), await a.make("z", "two"), await a.sync(), await b.sync(), await a.letGo("w"), await a.letGo("x");
    await a.ws.rename("/x", "/y");
    const { list } = a.files;
    a.files.list = async (...args) => { a.files.list = list; const l = await list(...args); await a.ws.rename("/w", "/x"), await a.ws.remove("/z"); return l; };
    await a.sync(), await a.sync(), await b.sync(), await a.sync();
    return state({ x: "three", y: "one" });
  },
  "a file fetched here is renamed as a sync has just listed it": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.letGo("x");
    const e = a.ws.entries.get("/x"), { list } = a.files, owned = new Set();
    // (the account's by its mark alone, and from the next sync on by what is said of it)
    a.own.owned = async () => (x) => !!x.cloud || owned.has(x.ident), a.own.adopt = async (x) => void owned.add(x.ident);
    a.ws.install(e.ident, e.cloud, enc.encode("one"));
    let n = 0;
    a.files.list = async (...args) => { const l = await list(...args); if (n++ === 0) await a.ws.rename("/x", "/z"); return l; };
    await a.sync();
    a.files.list = list;
    await a.sync(), await b.sync();
    return state({ z: "one" });
  },
  "this browser's copy is let go of, and there is no record": async ({ a, state }) => {
    await a.make("x", "one"), await a.sync(), await a.letGo("x");
    a.map.clear(), a.again();
    await a.vs.forget(new Map());
    await a.sync();
    return (await a.vs.pending()).count ? "something waits" : state({ x: "one" }, [a]);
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
  "a folder made at the name of a file that isn't listed, and one with nothing in it, which the listing doesn't tell of, has the copy's name": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 5);
    for (const p of ["p", "q", "r", "s", "x"]) await a.make(p, p);
    await a.sync(), await d.sync();
    for (const p of ["/p", "/q", "/r", "/s"]) await d.ws.remove(p, d.ws.entries.get(p));
    await d.ws.mkdir("/x (conflict, dev-d)/f"), await d.make("x/f", "mine");
    // (as cloud-volume-ws.ts, which doesn't say which folders are empty)
    const { list } = d.files;
    d.files.list = (skipped, others, apart, idents, marks) => list(skipped, others, apart, idents, marks);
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
  "…or there is no room for more at all: the others go up": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 0, 5);
    for (const p of ["a", "b", "g/f", "x"]) await a.make(p, p);
    await a.sync(), await d.sync(), await d.ws.rename("/g", "/x"), await d.make("y", "mine");
    const s = await d.vs.sync();
    if (s.state !== "idle" || !s.name_taken?.includes("x") || !d.ws.entries.has("/x/f")) return `the sync says ${JSON.stringify(s)}`;
    await a.sync(), await b.sync();
    return state({ a: "a", b: "b", "g/f": "g/f", x: "x", y: "mine" });
  },
  "one left in Cloud for want of room, in a browser that only lists files from then on: its folder is said to have more, not it": async ({ a, b, state, browser }) => {
    const o = { listOnly: false }, d = await browser("d", o, 3);
    for (const p of ["p", "q", "r", "s"]) await a.make(p, p);
    await a.sync();
    const s = await d.vs.sync(), left = s.no_room ?? [];
    if (s.state !== "idle" || !left.length || s.over) return `the sync says ${JSON.stringify(s)}`;
    o.listOnly = true, d.again();
    const t = await d.vs.sync();
    if (t.state !== "idle" || t.over?.join() !== "" || t.over.length !== 1 || t.no_room || t.unread) return `then it says ${JSON.stringify(t)}`;
    d.ws.room();
    const u = await d.vs.sync();
    if (u.state !== "idle" || u.over || u.no_room || u.unread || !left.every((p) => d.ws.entries.has("/" + p))) return `with room it says ${JSON.stringify(u)}`;
    await a.sync(), await b.sync();
    return state({ p: "p", q: "q", r: "r", s: "s" });
  },
  "a pull that writes a file there is no room for before is cut off just after it: the next one lists it": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 6);
    for (const p of ["p", "q", "r", "s", "t", "x"]) await a.make("f/" + p, p);
    await a.sync(), await d.sync();
    if (d.ws.entries.has("/f/x")) return "x is listed";
    for (const p of ["p", "q", "r"]) await d.ws.remove("/f/" + p);
    await d.make("f/x", "mine");
    const { write } = d.files;
    let n = 0;
    d.files.write = async (...args) => { const is = await write(...args); if (args[0] === "f/x") { n++; throw new Error("closed"); } return is; };
    await d.vs.sync();
    d.files.write = write;
    if (n !== 1) return `written ${n} times`;
    d.again(), await d.sync(), await a.sync(), await b.sync();
    if (!d.ws.entries.has("/f/x")) return "x isn't listed";
    return state({ "f/s": "s", "f/t": "t", "f/x": "x", "f/x (conflict, dev-d)": "mine" });
  },
  "a folder of several files made at the name of a file that isn't listed: they stay together": async ({ a, b, state, browser }) => {
    const d = await browser("d", { listOnly: true }, 6);
    for (const p of ["a", "b", "c", "d", "e", "x"]) await a.make(p, p);
    await a.sync(), await d.sync();
    await d.ws.remove("/a", d.ws.entries.get("/a")), await d.make("x/first", "one"), await d.make("x/deep/second", "two");
    for (const p of ["/b", "/c", "/d"]) await d.ws.remove(p, d.ws.entries.get(p));
    await d.sync(), await a.sync(), await b.sync();
    return state({ e: "e", x: "x", "x (conflict, dev-d)/first": "one", "x (conflict, dev-d)/deep/second": "two" });
  },
  "there is no room for more at all: said once, and looked at once a sync": async ({ a, b, state, browser, client }) => {
    const d = await browser("d", { listOnly: true }, 0, 5);
    for (const p of ["a", "b", "c", "d"]) await a.make(p, p);
    await a.sync(), await d.sync(), await a.make("e", "e"), await a.sync(), await d.sync();
    const { head } = client;
    let n = 0;
    client.head = (...args) => { n++; return head.apply(client, args); };
    const s = [await d.vs.sync(), await d.vs.sync()];
    client.head = head;
    if (n !== 2 || s.some((x) => x.state !== "idle" || x.over?.join() !== "*")) return `${n} looks: ${JSON.stringify(s)}`;
    await a.make("f", "f"), await a.sync();
    const t = await d.vs.sync();
    if (t.over?.join() !== "*") return `then ${JSON.stringify(t)}`;
    await b.sync();
    return state({ a: "a", b: "b", c: "c", d: "d", e: "e", f: "f" });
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
  "one let go of is deleted, the commit's answer lost, and it's put back: after it landed, or before, all else listed or not": async ({ a, b, state, client }) => {
    const want = {}, { commit } = client;
    for (const before of [false, true]) for (const renamed of [false, true]) for (const loses of [false, true]) {
      const p = [before, renamed, loses].join(), z = "z" + p;
      await a.make(p, p), await a.make(z, z), await a.sync(), await b.sync(), await a.letGo(p), await a.letGo(z);
      await a.ws.remove("/" + p);
      const put = async () => { await a.ws.restore(a.ws.trash().find((e) => e.trashed.from === "/" + p).path); if (renamed) await a.ws.rename("/" + p, "/r" + p); };
      client.commit = async (...args) => { client.commit = commit; if (before) await put(); await commit(...args); throw new Error("no answer"); };
      await a.vs.sync(); // (idle where the commit had the index files made one: tried again without that at once)
      if (client.commit !== commit) return "nothing was sent";
      if (!before) await put();
      if (loses) a.ws.entries.delete("/" + z);
      want[renamed ? "r" + p : p] = p, want[z] = z;
      await a.sync(), await b.sync(), await a.sync();
      const bad = await state(want);
      if (bad) return `${p}: ${bad}`;
    }
  },
  "one let go of is deleted, that hasn't landed yet as it's put back and synced, and lands then": async ({ a, b, state, client }) => {
    const { commit } = client, want = {};
    for (const loses of [false, true]) {
      const p = "x" + loses, z = "z" + loses;
      await a.make(p, p), await a.make(z, z), await a.sync(), await b.sync(), await a.letGo(p), await a.letGo(z), await a.ws.remove("/" + p);
      let land = null;
      client.commit = async (...args) => { client.commit = commit; land = () => commit(...args); throw new Error("no answer"); };
      await a.vs.sync();
      await a.ws.restore(a.ws.trash().find((e) => e.trashed.from === "/" + p).path), await a.sync();
      await land();
      if (loses) a.ws.entries.delete("/" + z);
      want[p] = p, want[z] = z;
      await a.sync(), await b.sync(), await a.sync();
      const bad = await state(want);
      if (bad) return `${p}: ${bad}`;
    }
  },
  "a file that isn't here is moved to the name of one changed elsewhere, that one deleted here, and another is made": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x");
    await b.ws.write("/y", enc.encode("three")), await b.sync();
    await a.ws.remove("/y"), await a.ws.rename("/x", "/y"), await a.make("notes", "four");
    await a.sync(), await b.sync(), await a.sync();
    return state({ y: "three", "y (conflict, dev-a)": "one", notes: "four" });
  },
  "…or that one moved aside": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await a.letGo("x");
    await b.ws.write("/y", enc.encode("three")), await b.sync();
    await a.ws.rename("/y", "/z"), await a.ws.rename("/x", "/y"), await a.make("notes", "four");
    await a.sync(), await b.sync(), await a.sync();
    return state({ y: "three", "y (conflict, dev-a)": "one", z: "two", notes: "four" });
  },
  "a file that isn't here is moved to a name that something not synced takes just before it is sent: its old path stays, until it is moved on": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("w", "two"), await a.sync(), await b.sync(), await b.letGo("w");
    await b.ws.remove("/x"), await b.ws.rename("/w", "/x/y");
    const { list } = b.files;
    let n = 0;
    b.files.list = async (skipped, others, ...more) => { const l = await list(skipped, others, ...more); if (++n > 1) others?.add("x/n.ipynb"); return l; };
    await b.sync(), await b.sync(), await a.sync();
    const bad = await state({ x: "one", w: "two" }, [a]);
    if (bad || n < 2) return bad ?? "not looked at again before the push";
    b.files.list = list;
    await b.ws.rename("/x/y", "/v"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "one", v: "two" });
  },
  "…and a folder is made where it was: that waits too, and both go up once the file is moved on": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("w", "two"), await a.sync(), await b.sync(), await b.letGo("w");
    await b.ws.remove("/x"), await b.ws.rename("/w", "/x/y"), await b.make("w/in", "three");
    const { list } = b.files;
    b.files.list = async (skipped, others, ...more) => { const l = await list(skipped, others, ...more); others?.add("x/n.ipynb"); return l; };
    await b.sync(), await b.sync(), await a.sync();
    const bad = await state({ x: "one", w: "two" }, [a]);
    if (bad) return bad;
    b.files.list = list;
    await b.ws.rename("/x/y", "/v"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "one", v: "two", "w/in": "three" });
  },
};
async function one(M, f) {
  const { VolumeSync, CloudError, CoreError, mockCore, myFilesFiles, mergeBoth } = M;
  const client = memClient(CloudError), vid = await VolumeSync.create(client, mockCore, PASS);
  let clock = 1e12;
  const browser = async (name, o = {}, max = 0, most = 0) => {
    const m = new Map(), store = { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, ws = memWorkspace(M, name, max, most), own = {}, files = myFilesFiles(ws, { scope: vid, store, owned: async (l) => (own.owned ? own.owned(l) : () => true), adopt: (e) => own.adopt?.(e), away: async (at) => own.away?.(at) ?? false });
    files.letGo = async (l) => l.map(({ path, sha, mark }) => ws.letGo("/" + path, sha, { vid, ...mark }));
    const repo = await VolumeSync.open(client, mockCore, vid, PASS), edit = repo.edit.bind(repo), b = { ws, files, own, map: m, most: Infinity };
    repo.edit = (from, changes, ...rest) => (changes.length > b.most ? Promise.reject(new CoreError("TooLarge", "split")) : edit(from, changes, ...rest));
    b.again = () => { b.vs = new VolumeSync(files, { ...o, vid, client, repo, device: "dev-" + name, merge: mergeBoth, store, now: () => ++clock }); };
    b.again();
    b.make = (p, text) => ws.create("/" + p, { content: enc.encode(text) });
    b.letGo = async (p) => { if ((await b.vs.letGo(new Map([[p, ws.entries.get("/" + p).sha256]])))[0] !== p) throw new Error(p + " stays"); };
    // (as my-files.ts does before a sign-out, `paths` read back from the volume; and then the page is another)
    b.clear = async (paths) => { const l = new Map(paths.map((p) => [p, ws.entries.get("/" + p).sha256])); await b.vs.forget(l), await files.wipe(l), b.again(); };
    b.sync = async () => { const s = await b.vs.sync(); if (s.state !== "idle") throw new Error(JSON.stringify(s)); };
    // (a push without an answer: it never gets there, or it `lands`)
    b.unanswered = async (client, lands = false) => {
      const { commit } = client;
      client.commit = async (...args) => { client.commit = commit; if (lands) await commit(...args); throw new CloudError(503, "unavailable", "no answer"); };
      const s = await b.vs.sync();
      if (s.state === "idle") throw new Error("answered");
    };
    // (a page closed just before the sync's first `write` or `place`, or just `after` it; and opened again)
    b.cut = async (name, after = false) => {
      const was = files[name];
      const cut = await Promise.race([b.vs.sync(), new Promise((r) => { files[name] = async (...args) => { files[name] = was; if (after) await was.apply(files, args); r("cut"); return new Promise(() => {}); }; })]);
      if (cut !== "cut") throw new Error(`no ${name}: ${JSON.stringify(cut)}`);
      b.again();
    };
    return b;
  };
  const a = await browser("a"), b = await browser("b"), c = await browser("c");
  const state = async (want, both = [a, b]) => {
    await c.sync();
    const text = Object.fromEntries(c.ws.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)]).sort()), all = (o) => JSON.stringify(Object.entries(o).sort());
    if (all(text) !== all(want)) return `the volume has ${all(text)}`;
    for (const x of both) { const l = x.ws.files().map((e) => e.path.slice(1)).sort(); if (l.join() !== Object.keys(want).sort().join()) return `a browser lists ${l}`; }
    return null;
  };
  return f({ a, b, state, browser, client, CoreError });
}
export const cases = async (M) => {
  for (const [what, f] of Object.entries(CASES)) {
    const bad = await one(M, f).catch((e) => e.stack);
    if (bad) return { what: `${what}: ${bad}`, seed: "its own", log: [], rounds: 0 };
  }
  return null;
};
