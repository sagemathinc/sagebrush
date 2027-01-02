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
  // (`updated`: as the workspace has it, of an entry written or moved, into Trash and out of it too)
  let changed = 0;
  const move = (from, to, trashed) => {
    folders(to);
    for (const e of [entries.get(from), ...under(from)]) {
      entries.delete(e.path);
      const n = { ...e, path: to + e.path.slice(from.length) };
      if (e.path === from) { delete n.trashed; if (trashed) n.trashed = trashed; n.updated = ++changed; }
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
      const n = { ...e, bytes: content, sha256: shaOf(content), rev: e.rev + 1, updated: ++changed, olds: [...(e.olds ?? []), e.bytes] }; // (the file's earlier versions, as the workspace keeps them)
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
/** `back`: rounds of little else than files moved, while a sync runs, to a name they had before, and back. */
export async function round(M, seed, count, make = (name, max) => memWorkspace(M, name, max), back = false) {
  const { VolumeSync, CloudError, CoreError, mockCore, myFilesFiles, tokenOf, mergeBoth } = M;
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = back ? ["a", "b", "c", "d/a", "d/b"] : ["a", "b", "c", "d/a", "d/b", "d/e/a", "f/a", "f/g/a", "d", "f"];
  const often = (l) => (back ? 0 : pick(l));
  const busy = pick(back ? [0, 0.02] : [0.02, 0.08, 0.2]), others = pick(back ? [0, 0.03] : [0, 0.03, 0.08]), faults = often([0, 0, 0.02]), closes = often([0, 0, 0.02]), lates = often([0, 0, 0.15]), most = often([0, 0, 1, 2]), losses = often([0, 0, 0, 0.01]);
  // (which browsers only list what they haven't got, and how many entries a folder of the first holds)
  const only = pick(["", "", "b", "ab"]), max = only === "ab" ? often([0, 3, 4, 5]) : 0;
  const log = [], drops = new Map(), told = new Set(), unsure = new Set(), flying = [];
  // (a text that two browsers renamed, neither knowing of the other's: each takes it off where the other has it. It is in
  //  their Trash then)
  const renames = new Map(), crossed = new Set(), emptied = new Set(); let steps = 0;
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
      if (back) for (const x of await ws.all()) if (x.trashed || x.path.startsWith("/Trash/")) if (x.kind === "file") emptied.add(await textOf(x));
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

  /** the names a text had in either browser as a sync of it ended */
  const had = new Map(), note = async (b) => { for (const e of await b.ws.files()) { const t = await textOf(e); had.set(t, (had.get(t) ?? new Set()).add(e.path)); } };
  /** in `b`, as its sync waits: a file is moved to a name its text had once in the volume, which is free here */
  const moveBack = async (b) => {
    const files = await b.ws.files(), at = new Set(files.map((e) => e.path)), can = [];
    for (const e of files) for (const q of had.get(await textOf(e)) ?? []) if (q !== e.path && !at.has(q)) can.push([e, q]);
    if (!can.length) return;
    const [e, q] = pick(can), text = await textOf(e);
    try { await b.ws.rename(e.path, q); } catch (x) { if (!x.code) throw x; return; }
    count["moved back"] = (count["moved back"] ?? 0) + 1; log.push(`${b.name}: ${e.path} is moved back to ${q} (${text})`); unsure.add(text); renamed(b, text); if (await inRecord(b, text, e)) dropped.add(text, b.name);
  };

  const wait = async (b, t, request) => {
    // (letting go that waited for a sync goes on beside what comes next: one step at a time all the same)
    // (…also as it begins, the sync it waited for just over)
    if (quiet) return;
    await null; // (…which it says only once its first request is on its way)
    if (b.beside && (!b.running || t.sync.letting)) return;
    if (left > 0) {
      if (back && chance(0.06)) { left--; await moveBack(b); }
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
    t.sync = new VolumeSync(files, { vid, client, repo, listOnly: only.includes(b.name), device: "dev-" + b.name, merge: M.apart ? undefined : mergeBoth, store: b.store, now: () => ++clock, pause: () => 0 });
    return (b.tab = t);
  };
  const sync = async (b) => {
    if (b.running || (b.letting && !b.beside)) return null; // (the latter waits for this very step)
    b.running = true;
    b.old = await b.ws.save(), b.oldStore = new Map(b.map);
    for (const e of b.old.values()) if (e.trashed && e.kind === "file" && e.remote) b.trashed.set(e.ident, e);
    // (one renamed as this sync runs may be sent only by the next)
    const before = back ? new Set([...renames.values()].flat()) : null;
    const puts = [...b.back], stale = b.stale, lostBefore = b.lost; b.since = new Set();
    const t = await tab(b), s = await Promise.race([t.sync.sync(), t.closed]);
    // (put back and in the volume; not where a commit of ours that deleted it landed meanwhile)
    if (s?.state === "idle") { if (s.generation === (await base.head()).generation) { for (const l of renames.values()) for (const x of l) if (x.b === b && x.sent === Infinity && (before?.has(x) ?? true)) x.sent = ++steps; b.knew = ++steps; } if (s.generation === (await base.head()).generation) for (const x of puts) if (!b.since.has(x)) b.back.delete(x); if (b.stale === stale) b.stale = ""; if (b.lost === lostBefore) b.lost = 0; }
    b.running = false;
    if (s && back) await note(b);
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
    if (s.some((x) => x.state !== "idle" || x.name_taken || x.unread || x.lost || x.trouble)) return fail("at rest, a sync isn't in sync: " + JSON.stringify(s));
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
  // (whether a person can still get a text back: from Trash or a file's earlier versions in one of the browsers, or from the
  //  files deleted in Cloud and their versions there, which the volume keeps)
  const foundAgain = async (t) => {
    for (const b of browsers) for (const e of await b.ws.all()) if (e.kind === "file" && ((e.bytes && dec.decode(e.bytes) === t) || (e.olds ?? []).some((o) => dec.decode(o) === t))) return true;
    const h = new M.DriveHistory(await VolumeSync.open(base, mockCore, vid, PASS), base, vid), has = async (v) => dec.decode(await h.read(v)) === t;
    for await (const d of h.deleted()) if (d) { if (await has(d)) return true; for await (const v of h.versions(d.path)) if (v && (await has(v))) return true; }
    for (const e of await third.files()) for await (const v of h.versions(e.path.slice(1))) if (v && (await has(v))) return true;
    return false;
  };
  const trashed = new Set(); for (const b of browsers) for (const e of await b.ws.all()) if (e.trashed || e.path.startsWith("/Trash/")) if (e.kind === "file") trashed.add(await textOf(e));
  for (const t of told) if (!live.has(t) && !dropped.has(t) && !(crossed.has(t) && (trashed.has(t) || emptied.has(t)))) return fail(`"${t}" is gone, and nobody replaced or deleted it${await foundAgain(t) ? "" : FOR_GOOD}`);
  // (stricter than the sync is, where a file is moved to and fro as it runs: after a sync that started anew, a text that was
  //  replaced may be kept beside the new one, as a copy (100022487, back and forth), and where the list and the record don't
  //  agree, a deleted file is listed once more, to be deleted again (861869074, the same). Nothing is lost by either)
  if (!lost && !faults && !closes && !lates) for (const t of live) if (dropped.has(t) && !unsure.has(t)) return fail(`"${t}" is back, though it was replaced or deleted`);
  return null;
}

/** What some round of a run has come to, or the run says nothing of it. */
/** what is said of a text that no browser has any more in any form, nor the volume's history */
export const FOR_GOOD = ", and it is nowhere to be had back";
export const KINDS = ["made", "written", "refused", "deleted", "deleted, not here", "renamed", "renamed, not here", "folder renamed", "folder deleted", "restored", "emptied", "let go", "fetched", "too late", "moves", "conflicts", "faults", "closed", "late", "lost", "older", "older record", "in Trash again", "not here at rest"];

/** a has the file x of both at w, as the volume has it at x and at w. */
const twoNames = async (a, b, let_, x = "x") => {
  await a.make(x, "one"), await a.sync(), await b.sync(), await b.make("w", "one"), await b.sync();
  const { list } = a.files;
  a.files.list = async (...args) => { a.files.list = list; const l = await list(...args); await a.ws.rename("/" + x, "/w"); return l; };
  await a.sync();
  if (let_) await a.letGo("w");
};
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
  ...Object.fromEntries([false, true].flatMap((let_) => [
    [`a file is moved as the sync has listed what is here, to a name that has the same text there; both names are deleted there${let_ ? ", and it had been let go of" : ""}: it stays deleted`, async ({ a, b, c, state }) => {
      await twoNames(a, b, let_);
      await b.ws.remove("/x"), await b.sync(), await c.sync(), await c.ws.remove("/w"), await c.sync();
      await a.sync(), await b.sync(), await a.sync();
      return state({});
    }],
    [`…another file is put at its old name, and the new one deleted there${let_ ? ", and it had been let go of" : ""}: both stay`, async ({ a, b, state }) => {
      await twoNames(a, b, let_);
      await a.make("x", "two"), await b.ws.remove("/w"), await b.sync();
      await a.sync(), await b.sync(), await a.sync();
      return state({ x: "two", w: "one" });
    }],
    // (whichever of the two names comes first in the list)
    ...["x", "a"].map((x) => [`…the same text is put at its old name, ${x}, here and there, and the new one written there${let_ ? ", and it had been let go of" : ""}: no copy is made`, async ({ a, b, c, state }) => {
      await twoNames(a, b, let_, x);
      await a.make(x, "two"), await b.ws.write("/" + x, enc.encode("two")), await b.ws.write("/w", enc.encode("edited")), await b.sync();
      await a.sync(), await b.sync(), await c.sync(), await a.sync();
      return state({ [x]: "two", w: "edited" });
    }]),
  ])),
  "a file is moved to one name and copied to another in one commit, and the copy deleted: no text of the one that is there is told as deleted": async ({ a, deleted }) => {
    for (const [i, [x, y]] of [["x", "y"], ["y", "x"]].entries()) {
      const d = `${i}/`;
      await a.make(d + "z", "old"), await a.sync(), await a.ws.remove(`/${d}z`), await a.sync(), await a.make(d + "z", "live"), await a.sync();
      await a.ws.rename(`/${d}z`, `/${d}${x}`), await a.make(d + y, "live"), await a.sync(), await a.ws.remove(`/${d}${y}`), await a.sync();
    }
    const l = await deleted();
    return l.join() === "1/x = live,0/y = live" ? null : `deleted, as told: ${l}`;
  },
  "…and where each of the two names had a file that was deleted before, both are told": async ({ a, deleted }) => {
    await a.make("x", "old x"), await a.make("y", "old y"), await a.sync(), await a.ws.remove("/x"), await a.ws.remove("/y"), await a.make("z", "live"), await a.sync();
    await a.ws.rename("/z", "/x"), await a.make("y", "live"), await a.sync();
    const l = (await deleted()).sort();
    return l.join() === "x = old x,y = old y" ? null : `deleted, as told: ${l}`;
  },
  "a page is closed as it had looked for an earlier version: what was read for that goes once another page has synced": async ({ a, browser }) => {
    const kept = new Map(), past = { get: async (id) => kept.get(id) ?? null, put: (id, bytes) => void kept.set(id, bytes), only: (ids) => { for (const id of [...kept.keys()]) if (!ids.includes(id)) kept.delete(id); } };
    const p = await browser("p", { past });
    await p.make("x", "v0"), await a.make("x", "v0"), await a.sync();
    for (let i = 1; i < 8; i++) await a.write("x", `v${i}`), await a.sync();
    await p.cut("write", true);
    const had = kept.size;
    await p.sync();
    return had && !kept.size ? null : `${had} kept as it was closed, ${kept.size} after a sync`;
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
  // (what became of files on b, undone there again after a's sync had taken them off its list and was cut off: each one of
  //  those, `now` with its contents fetched just then, others or all of them not)
  ...Object.fromEntries(Object.entries({
    "is deleted": [(b, d) => b.ws.remove("/" + d), async (b) => { for (const e of [...b.ws.trash()]) await b.ws.restore(e.path); }],
    "is moved": [(b, d) => b.ws.rename("/" + d, "/to"), (b, d) => b.ws.rename("/to", "/" + d)],
  }).flatMap(([how, [away, back]]) => [["x", ["x"]], ["f", ["f/x", "f/y", "f/z"]]].flatMap(([d, l]) => [...l.map((_, i) => i + 1), 0].flatMap((n) => [true, false].map((listOnly) =>
    [`${l.length > 1 ? "a folder" : "a file"} ${how} there, and back once a sync that takes it off here is cut off at ${n || "none"} of ${l.length}, fetched just then${listOnly ? "" : ", what is new being fetched whole"}: it stays`, async ({ b, browser, state }) => {
      const a = await browser("l", { listOnly }), want = Object.fromEntries(l.map((p) => [p, "text of " + p]));
      for (const p of l) await b.make(p, want[p]);
      await b.sync(), await a.sync();
      for (const p of l) if (!a.ws.entries.get("/" + p).remote) await a.letGo(p);
      await away(b, d), await b.sync();
      const taken = await a.cutOff(n, (p) => want[p]);
      if (n === 1 && !taken) return "nothing was taken off";
      await back(b, d), await b.sync();
      await a.sync(), await b.sync(), await a.sync();
      return state(want, [a, b]);
    }]))))),
  "a file deleted after fetching stays deleted across a restart while a neighbouring file changes": async ({ a, b, state }) => {
    await b.make("x", "old"), await b.make("y", "one"), await b.sync(), await a.sync();
    await a.letGo("x"), await a.fetch("x", "old"), await a.ws.remove("/x");
    await b.write("x", "new"), await b.write("y", "two"), await b.sync();
    await a.cut("mark");
    await b.write("x", "old"), await b.sync();
    await a.sync(), await b.sync(), await a.sync();
    return state({ y: "two" });
  },
  // (what the person deletes stays deleted, whatever a sync here was about to do to that file)
  ...Object.fromEntries([true, false].flatMap((listOnly) => ["put back as it was", "written anew"].map((there) =>
    [`a file fetched again and deleted here, changed there and ${there}, this sync cut off before it says so of the one in Trash${listOnly ? "" : ", what is new being fetched whole"}: it stays deleted`, async ({ b, browser, state }) => {
      const a = await browser("l", { listOnly });
      await b.make("x", "old"), await b.sync(), await a.sync();
      if (!a.ws.entries.get("/x").remote) await a.letGo("x");
      await a.fetch("x", "old"), await a.ws.remove("/x");
      await b.write("x", "new"), await b.sync(), await a.cut("mark");
      await b.write("x", there === "written anew" ? "newer" : "old"), await b.sync();
      await a.sync(), await b.sync(), await a.sync();
      return state(there === "written anew" ? { x: "newer" } : {}, [a, b]);
    }]))),
  ...Object.fromEntries([true, false].flatMap((listOnly) => ["", ", which was changed there since"].map((since) =>
    [`a file put back there${since}, fetched and deleted here; and the page that had taken it off before syncs${listOnly ? "" : ", what is new being fetched whole"}: it stays deleted`, async ({ b, browser, state }) => {
      const a = await browser("l", { listOnly }), first = a.vs;
      await b.make("x", "old"), await b.sync(), await a.sync();
      if (!a.ws.entries.get("/x").remote) await a.letGo("x");
      await b.ws.remove("/x"), await b.sync();
      if ((await first.sync()).state !== "idle" || a.ws.entries.has("/x")) return "x isn't taken off";
      const text = since ? "new" : "old";
      for (const e of [...b.ws.trash()]) await b.ws.restore(e.path);
      if (since) await b.write("x", text);
      await b.sync(), a.again(), await a.sync();
      if (!a.ws.entries.get("/x").remote) await a.letGo("x");
      await a.fetch("x", text), await a.ws.remove("/x");
      const pending = await first.pending?.();
      if ((await first.sync()).state !== "idle") return "the first page's sync fails";
      await b.sync(), await first.sync();
      return (await state({}, [a, b])) ?? (pending && !JSON.stringify(pending).includes('"x"') ? `not waiting to be sent: ${JSON.stringify(pending)}` : null);
    }]))),
  ...Object.fromEntries([["x", ["x"]], ["f", ["f/x", "f/y"]]].flatMap(([d, l]) => l.map((_, i) => i + 1).flatMap((n) => [true, false].map((listOnly) =>
    [`${l.length > 1 ? "a folder" : "a file"} deleted there, put back from Trash here once the sync that takes it off is cut off at ${n} of ${l.length}, fetched just then${listOnly ? "" : ", what is new being fetched whole"}: it stays, on both`, async ({ b, browser, state }) => {
      const a = await browser("l", { listOnly }), want = Object.fromEntries(l.map((p) => [p, "text of " + p]));
      for (const p of l) await b.make(p, want[p]);
      await b.sync(), await a.sync();
      for (const p of l) if (!a.ws.entries.get("/" + p).remote) await a.letGo(p);
      await b.ws.remove("/" + d), await b.sync();
      await a.cutOff(n, (p) => want[p]);
      const put = [];
      for (const e of [...a.ws.trash()]) { put.push(e.trashed.from); await a.ws.restore(e.path); }
      if (!put.length) return "nothing was in Trash";
      // (the folder's other file, still at its place, nobody put back)
      const stays = l.map((p) => "/" + p).filter((p) => a.ws.entries.has(p) && !a.ws.entries.get(p).remote && put.some((q) => p === q || p.startsWith(q + "/")));
      await a.sync(), await b.sync(), await a.sync();
      return state(Object.fromEntries(stays.map((p) => [p.slice(1), want[p.slice(1)]])), [a, b]);
    }])))),
  // (the person deletes it themselves just as the sync takes it off, and has it back later)
  ...Object.fromEntries([true, false].flatMap((listOnly) => ["", ", the page closed just then", ", the page closed a moment later"].map((closed) =>
    [`a file deleted there, fetched and deleted here as a sync takes it off${closed}, and then put back from Trash here${listOnly ? "" : ", what is new being fetched whole"}: it waits to be sent, and stays, on both`, async ({ b, browser, state }) => {
      const a = await browser("l", { listOnly });
      await b.make("x", "old"), await b.sync(), await a.sync();
      if (!a.ws.entries.get("/x").remote) await a.letGo("x");
      await b.ws.remove("/x"), await b.sync();
      const { remove, mark } = a.files;
      let n = 0, over;
      const cut = new Promise((r) => { over = r; });
      a.files.remove = async (...args) => {
        if (!n++) await a.fetch("x", "old");
        else if (n === 2) await a.ws.remove("/x");
        const is = await remove.apply(a.files, args);
        const close = () => (over("cut"), new Promise(() => {}));
        if (n < 2 || !closed) return is;
        if (/later/.test(closed)) return (a.files.mark = close), is; // (as it is to say so of the file's mark)
        return close();
      };
      const s = await Promise.race([a.vs.sync(), cut]);
      Object.assign(a.files, { remove, mark });
      if (n !== 2 || (closed ? s !== "cut" : s.state !== "idle")) return `not as meant: ${n} ${JSON.stringify(s)}`;
      if (closed) a.again();
      const [e] = a.ws.trash();
      await a.ws.restore(e.path);
      const { paths } = await a.vs.pending();
      await a.sync(), await b.sync(), await a.sync();
      return (await state({ x: "old" }, [a, b])) ?? (paths.join() === "x" ? null : `not waiting to be sent: ${JSON.stringify(paths)}`);
    }]))),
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
  "a file is deleted here and another with the same text made there; the first is deleted elsewhere: the other stays": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync();
    await a.ws.remove("/x"), await a.make("x", "one"), await b.ws.remove("/x"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "one", y: "two" });
  },
  "…made while a sync, which has listed what is here, is to take the first off": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.make("y", "two"), await a.sync(), await b.sync(), await b.ws.remove("/x"), await b.sync();
    const { list } = a.files;
    a.files.list = async (...args) => { a.files.list = list; const l = await list(...args); await a.ws.remove("/x"), await a.make("x", "one"); return l; };
    await a.sync(), await b.sync(), await a.sync();
    return state({ x: "one", y: "two" });
  },
  "a file is lost from the list, and what was at its name before is put back from Trash there": async ({ a, b }) => {
    await a.make("x", "one"), await a.sync(), await a.ws.remove("/x"), await a.make("x", "two"), await a.sync(), await b.sync();
    await a.letGo("x"), a.ws.lose("/x"), await a.ws.restore(a.ws.trash()[0].path), await a.sync(), await a.sync(), await b.sync();
    const l = b.ws.files().map((e) => dec.decode(e.bytes)).sort().join();
    return l === "one,two" ? null : `b has ${l}`;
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
    a.files.place = async (...args) => { a.files.place = place; await place(...args); throw new DOMException("cut short", "AbortError"); };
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
    a.files.mark = async (l) => { await mark(l); marked++; throw new DOMException("closed", "AbortError"); };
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
    d.files.write = async (...args) => { const is = await write(...args); if (args[0] === "f/x") { n++; throw new DOMException("closed", "AbortError"); } return is; };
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
  "a file comes here in a sync, and is moved to the name it had before, just as another comes there: both stay": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.ws.rename("/x", "/w"), await a.make("x", "two"), await a.sync();
    const { write } = b.files;
    b.files.write = async (p, ...rest) => { if (p === "x" && b.ws.entries.has("/w")) { b.files.write = write; await b.ws.rename("/w", "/x"); } return write(p, ...rest); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    return b.files.write !== write ? "not moved" : state({ x: "two", "x (conflict, dev-b)": "one" });
  },
  "…moved to the name the volume has it under by now, and back, while a sync runs: both stay": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.ws.rename("/x", "/w"), await a.make("x", "two"), await a.sync();
    const { sha } = b.files; let moves = 0;
    b.files.sha = async (p) => { if (moves === 0 && p === "w") { moves++; await b.ws.rename("/x", "/w"); } else if (moves === 1 && p === "x") { moves++; await b.ws.rename("/w", "/x"); } return sha(p); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    return moves < 2 ? "not moved" : state({ x: "two", "x (conflict, dev-b)": "one" });
  },
  "…and where the volume has nothing new at its old name: it stays there, and isn't put in Trash": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync(), await a.ws.rename("/x", "/w"), await a.sync();
    const { sha, remove } = b.files; let moves = 0;
    const back = async (p) => { if (moves === 1 && p === "x") { moves++; await b.ws.rename("/w", "/x"); } };
    b.files.sha = async (p) => { if (moves === 0 && p === "w") { moves++; await b.ws.rename("/x", "/w"); } await back(p); return sha(p); };
    b.files.remove = async (p, is) => { await back(p); return remove(p, is); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    return moves < 2 ? "not moved" : state({ x: "one" });
  },
  "…or its folder is": async ({ a, b, state }) => {
    await a.make("f/x", "one"), await a.sync(), await a.ws.rename("/f", "/e"), await a.make("f/x", "two"), await a.sync();
    const { write } = b.files;
    b.files.write = async (p, ...rest) => { if (p === "f/x" && b.ws.entries.has("/e/x")) { b.files.write = write; await b.ws.rename("/e", "/f"); } return write(p, ...rest); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    return b.files.write !== write ? "not moved" : state({ "f/x": "two", "f/x (conflict, dev-b)": "one" });
  },
  "…moved away and, before a sync, back to its name, which another has there by now": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    await a.ws.rename("/x", "/y"), await a.sync(), await b.sync();
    await a.make("x", "two"), await a.sync();
    await b.ws.rename("/y", "/x"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "two", "x (conflict, dev-b)": "one" });
  },
  "…after a long look at the volume's history, which another waits for": async ({ a, b, state, client }) => {
    await a.make("x", "one"), await a.sync(), await a.ws.rename("/x", "/w"), await a.sync(), await b.sync();
    await a.make("x", "one"), await a.sync(); for (const t of ["two", "new"]) await a.write("x", t), await a.sync();
    await b.ws.rename("/w", "/x"); const { now } = performance; let late = 0;
    performance.now = () => now.call(performance) + (late += 3000);
    try { await b.sync(); } finally { performance.now = now; }
    await b.sync(), await a.sync(), await b.sync();
    return state({ x: "new", "x (conflict, dev-b)": "one" });
  },
  "…fetched only just before": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.ws.rename("/x", "/w"), await a.sync(), await b.sync(), await b.letGo("w");
    await a.make("x", "one"), await a.sync(), await a.write("x", "two"), await a.sync();
    const e = b.ws.entries.get("/w"), { write } = b.files;
    b.files.write = async (p, ...rest) => { if (p === "x") { b.files.write = write; await b.ws.install(e.ident ?? e.fid, e.cloud, enc.encode("one")); await b.ws.rename("/w", "/x"); } return write(p, ...rest); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    return b.files.write !== write ? "not moved" : state({ x: "two", "x (conflict, dev-b)": "one" });
  },
  "…or one only listed till then": async ({ a, state, browser }) => {
    const d = await browser("d", { listOnly: true });
    await a.make("x", "one"), await a.sync(), await a.ws.rename("/x", "/w"), await a.sync(), await d.sync();
    await a.make("x", "one"), await a.sync(), await a.write("x", "two"), await a.sync();
    const e = d.ws.entries.get("/w");
    if (!e.remote) return "not only listed";
    await d.ws.install(e.ident, e.cloud, enc.encode("one")), await d.ws.rename("/w", "/x");
    await d.sync(), await a.sync(), await d.sync(), await a.sync();
    return state({ x: "two", "x (conflict, dev-d)": "one" }, [a, d]);
  },
  "a file moved by the person and synced has its new name from then on: what comes for that is just written": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await b.make("y", "other"), await b.sync();
    await b.ws.rename("/x", "/w"), await b.sync(), await a.sync(), await a.write("w", "two"), await a.sync(), await b.sync(), await a.sync();
    return state({ w: "two", y: "other" });
  },
  "…nor does one put aside by the sync keep the name it had: deleted elsewhere, it goes": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.ws.rename("/x", "/w"), await a.make("x", "two"), await a.sync();
    const { write } = b.files;
    b.files.write = async (p, ...rest) => { if (p === "x" && b.ws.entries.has("/w")) { b.files.write = write; await b.ws.rename("/w", "/x"); } return write(p, ...rest); };
    // (twice: that w is gone has been sent by then. Else the two would go together, and the text with them: "then b deleted w")
    await b.sync(), await b.sync(), await a.sync(), await a.ws.remove("/x (conflict, dev-b)"), await a.sync(), await b.sync(), await a.sync();
    return b.files.write !== write ? "not moved" : state({ x: "two" });
  },
  "…and written since, just as an older one of the volume's was": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.write("x", "draft"), await a.sync(), await a.ws.rename("/x", "/w"), await a.make("x", "two"), await a.sync();
    const { write } = b.files;
    b.files.write = async (p, ...rest) => { if (p === "x" && b.ws.entries.has("/w")) { b.files.write = write; await b.ws.rename("/w", "/x"); await b.write("x", "one"); } return write(p, ...rest); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    return b.files.write !== write ? "not moved" : state({ x: "two", "x (conflict, dev-b)": "one" });
  },
  "one here with the contents that another name's file had till now isn't that one: the volume's later one, and nothing twice": async ({ a, b, state }) => {
    await a.make("w", "one"), await a.sync(), await b.sync();
    await a.make("x", "one"), await a.sync(), await a.write("w", "updated"), await a.write("x", "two"), await a.sync();
    await b.make("x", "one"), await b.sync(), await a.sync(), await b.sync();
    return state({ w: "updated", x: "two" });
  },
  "a notebook moved to a name it had, just as another run of its cells comes there: both stay": async ({ a, b, browser }) => {
    const nb = (o) => JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: 1, source: ["1"], outputs: [{ output_type: "stream", name: "stdout", text: [o] }] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
    await a.make("x.ipynb", nb("old")), await a.sync(), await a.ws.rename("/x.ipynb", "/w.ipynb"), await a.make("x.ipynb", nb("new")), await a.sync();
    const { write } = b.files;
    b.files.write = async (p, ...rest) => { if (p === "x.ipynb" && b.ws.entries.has("/w.ipynb")) { b.files.write = write; await b.ws.rename("/w.ipynb", "/x.ipynb"); } return write(p, ...rest); };
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    const d = await browser("d"); await d.sync();
    const all = d.ws.files().map((e) => dec.decode(e.bytes)).join();
    return b.files.write !== write ? "not moved" : all.includes("old") && all.includes("new") ? null : `the volume has ${d.ws.files().map((e) => e.path)}: ${all}`;
  },
  "a conflict copy is renamed to the file's own name and deleted, and put back as a sync is about to write another file there: both stay": async ({ a, b }) => {
    const copy = "x (conflict, dev-a)", { sha } = a.files;
    await a.make(copy, "one"), await a.sync(), await b.sync(), await a.letGo(copy), await a.make("y", "three"), await a.sync(), await a.fetch(copy, "one"); // (its mark alone says by now which file it is)
    await a.ws.rename("/" + copy, "/x"); const t = await a.ws.remove("/x");
    await b.make("x", "two"), await b.sync();
    a.files.sha = async (p) => { const is = await sha(p); if (p === "x") { a.files.sha = sha; await a.ws.restore(t.path); } return is; };
    await a.sync(), await b.sync(), await a.sync();
    if (a.files.sha !== sha) return "not put back";
    for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)).sort().join(); if (has !== "one,three,two") return `a browser has ${has}`; }
    return null;
  },
  // (`w` before the old name in the list, and after it)
  ...Object.fromEntries(["w", "z"].map((w) => [`a file is renamed from x to ${w} in two browsers, in one of them as a sync has listed what is here, and back while what is at x can't be looked at: both stay`, async ({ a, b }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    await a.ws.rename("/x", "/" + w), await a.make("x", "two"), await a.sync();
    const { list, sha } = b.files;
    b.files.list = async (...args) => { b.files.list = list; const l = await list(...args); await b.ws.rename("/x", "/" + w); return l; };
    b.files.sha = async (p) => { if (p === "x") throw new Error("boom"); return sha(p); };
    await b.sync(), await b.ws.rename("/" + w, "/x"), await b.sync();
    b.files.sha = sha;
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)).sort().join(); if (has !== "one,two") return `a browser has ${has}`; }
    return null;
  }])),
  "a file is renamed from x to w in two browsers, in one of them to and fro as each sync looks, and what is at x can't be looked at for some of them: both stay": async ({ a, b }) => {
    await a.make("x", "one"), await a.sync(), await b.sync();
    await a.ws.rename("/x", "/w"), await a.make("x", "two"), await a.sync();
    const { list, sha } = b.files, listed = (from, to) => { b.files.list = async (...args) => { b.files.list = list; const l = await list(...args); await b.ws.rename("/" + from, "/" + to); return l; }; };
    let n = 0;
    b.files.list = async (...args) => { if (++n === 2) b.files.list = list, await b.ws.rename("/w", "/x"); const l = await list(...args); if (n === 1) await b.ws.rename("/x", "/w"); return l; };
    b.files.sha = async (p) => { if (p === "x") throw new Error("boom"); return sha(p); };
    await b.sync();
    if (n < 2) return "not moved back";
    await b.ws.rename("/x", "/w"), listed("w", "x"), await b.sync();
    b.files.sha = sha;
    await b.ws.rename("/x", "/w"), listed("w", "x"), await b.sync();
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)).sort().join(); if (has !== "one,two") return `a browser has ${has}`; }
    return null;
  },
  "a file is changed elsewhere, and as that is written here it is deleted and another with the same text, synced before, takes its name: that one stays": async ({ a, b }) => {
    await a.make("y", "one"), await a.sync(), await b.sync();
    await a.make("z", "one"), await a.sync(), await b.sync();
    await a.ws.write("/y", enc.encode("two")), await a.sync();
    const { write } = b.files;
    b.files.write = async (...args) => { b.files.write = write; await b.ws.remove("/y"), await b.ws.rename("/z", "/y"); return write(...args); };
    await b.sync();
    if (b.files.write !== write) return "nothing was written";
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)).sort().join(); if (has !== "one,two") return `a browser has ${has}`; }
    return null;
  },
  "a file is changed elsewhere, and as that is written here it is deleted and another with the same text, new here, takes its name: that one stays": async ({ a, b }) => {
    await a.make("y", "one"), await a.sync(), await b.sync();
    await b.make("z", "one");
    await a.ws.write("/y", enc.encode("two")), await a.sync();
    const { write } = b.files;
    b.files.write = async (...args) => { b.files.write = write; await b.ws.remove("/y"), await b.ws.rename("/z", "/y"); return write(...args); };
    await b.sync();
    if (b.files.write !== write) return "nothing was written";
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)).sort().join(); if (has !== "one,two") return `a browser has ${has}`; }
    return null;
  },
  "a file is deleted elsewhere, and as that comes here another with the same text takes its name, and this sync lists what is here once more: it stays": async ({ a, b }) => {
    await a.make("y", "one"), await a.sync(), await b.sync();
    await a.ws.remove("/y"), await a.make("w", "two"), await a.sync(), await b.make("z", "one");
    const { write } = b.files;
    b.files.write = async (...args) => { b.files.write = write; await b.ws.remove("/y"), await b.ws.rename("/z", "/y"), await b.make("w", "three"); return write(...args); };
    await b.sync();
    if (b.files.write !== write) return "nothing was written";
    await b.sync(), await a.sync(), await b.sync(), await a.sync();
    for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)).sort().join(); if (has !== "one,three,two") return `a browser has ${has}`; }
    return null;
  },
  // (the new name before the old one in the list, and after it; the file alone, and with its folder)
  ...Object.fromEntries([["d/x", "a/x"], ["d/x", "z/x"], ["x", "w"], ["x", "z"]].flatMap(([x, w]) => [false, true].filter((f) => !f || x === "d/x").map((folder) => [`a file is renamed from ${x} to ${w} in two browsers${folder ? ", with its folder" : ""}, in one of them back again while it syncs, and the other makes a new ${x}: both stay`, async ({ browser, client }) => {
    const top = (p) => "/" + (folder ? p.split("/")[0] : p);
    let moved = 0;
    // (the one move as the sync has listed what is here for the first time, the other after the list `j`, or once it has
    //  looked at the new name `j` times)
    for (const [how, j] of [["list", 2], ["list", 3], ["list", 4], ["sha", 1], ["sha", 2], ["sha", 3]]) {
      const n = how + j, a = await browser("a" + n), b = await browser("b" + n), { list, sha } = b.files;
      await b.sync(), await b.make(x, "one " + n), await b.sync(), await a.sync();
      await a.ws.rename(top(x), top(w)), await a.make(x, "two " + n), await a.sync();
      // (a name that is taken by then is refused, as the page does)
      const move = (from, to) => b.ws.rename(from, to).then(() => true, (e) => { if (!e.code) throw e; return false; });
      let l = 0, m = 0, away = false;
      const then = async (at, k) => { if (away && at === how && k === j && (await move(top(w), top(x)))) moved++; };
      b.files.list = async (...args) => { const is = await list(...args); if (++l === 1) away = await move(top(x), top(w)); await then("list", l); return is; };
      b.files.sha = async (p) => { const is = await sha(p); if (away && p === w) await then("sha", ++m); return is; };
      for (let k = 0; k < 3; k++) await b.sync();
      b.files.list = list, b.files.sha = sha;
      await a.sync(), await b.sync(), await a.sync();
      for (const y of [a, b]) { const has = y.ws.files().map((e) => dec.decode(e.bytes)); if (!["one ", "two "].every((t) => has.includes(t + n))) return `after ${how} ${j}, a browser has only ${y.ws.files().map((e) => `${e.path} = ${dec.decode(e.bytes)}`)}`; }
      for (const e of await a.ws.files()) await a.ws.remove(e.path);
      await a.sync(), await b.sync();
    }
    return moved ? null : "never moved back";
  }]))),
  "a file here that the volume had there once, and has under another name, which comes here too: the volume's later one, and nothing twice": async ({ a, b, state }) => {
    await a.make("x", "one"), await a.sync(), await a.ws.rename("/x", "/w"), await a.make("x", "two"), await a.sync();
    await b.make("x", "one"), await b.sync(), await a.sync(), await b.sync();
    return state({ x: "two", w: "one" });
  },
};
// ---- a file with an error of its own never stops the others: whatever is wrong with `m`, on the way up, down or gone, what is
// made on both sides beside it comes over by the very next sync, before it (a0) and after it (zz); m is said, and is as it was here, in the
// volume and in the record, also with the page opened again. Once nothing is wrong any more all of it is done
const ONE_BAD = (() => {
  const fail = (e = new Error("boom")) => async () => { throw e; };
  const on = (a, st, names, is, does) => { for (const name of names) { const f = a.files[name]; if (f) a.files[name] = async (...args) => (st.on && is(...args) ? does(f, args) : f.apply(a.files, args)); } };
  const isM = (p) => p === "m", big = (c) => c.repeat(150_000), damaged = (o) => o.map((x) => x ^ 0x55);
  const both = async (a, b, p, text = "old") => { await a.make(p, text), await a.sync(), await b.sync(); };
  const bytes = (how) => async ({ a, b, st, client }) => {
    await both(a, b, "m"), await b.write("m", big("N")), await b.sync();
    const { read } = client;
    client.read = async (...x) => { const o = await read(...x); if (!st.on || o.length < 100_000) return o; if (how === "damaged") return damaged(o); throw new st.CloudError(how, how === 404 ? "missing" : "internal", `HTTP ${how}`); };
    return { m: big("N") };
  };
  const refused = (status, code) => async ({ a, st, client }) => {
    await a.make("m", big("N"));
    const { putObject } = client;
    client.putObject = async (v, p, n, b, ...x) => { if (st.on && b.length > 100_000) throw new st.CloudError(status, code, "refused"); return putObject(v, p, n, b, ...x); };
    return { m: big("N") };
  };
  // (each: what is done, and what is wrong while it is; what both have of it in the end. `L`: this browser only lists what it hasn't got)
  return {
    "a new file can't be read": async ({ a, st }) => { await a.make("m", "new"), on(a, st, ["read"], isM, fail()); return { m: "new" }; },
    "a changed file can't be read": async ({ a, b, st }) => { await both(a, b, "m"), await a.write("m", "new"), on(a, st, ["read"], isM, fail(new DOMException("could not be read", "NotReadableError"))); return { m: "new" }; },
    "a changed file has no SHA-256": async ({ a, b, st }) => { await both(a, b, "m"), await a.write("m", "new"), on(a, st, ["sha"], isM, fail()); return { m: "new" }; },
    "a file moved here can't be read: its old name stays there till then": async ({ a, b, st }) => { await both(a, b, "m0"), await a.ws.rename("/m0", "/m"), on(a, st, ["read"], isM, fail()); st.there = { m0: "old" }; return { m: "old" }; },
    "a file moved and written here can't be read: its old name stays there till then": async ({ a, b, st }) => { await both(a, b, "m0"), await a.ws.rename("/m0", "/m"), await a.write("m", "new"), on(a, st, ["read"], isM, fail()); st.there = { m0: "old" }; return { m: "new" }; },
    "one file of a folder moved here can't be read: that one's old name stays there till then": async ({ a, b, st }) => { await a.make("f/1", "one"), await both(a, b, "f/2", "two"), await a.ws.rename("/f", "/g"), await a.write("g/1", "one, new"), on(a, st, ["read"], (p) => p === "g/1", fail()); st.left = "g/1"; st.there = { "f/1": "one", "g/2": "two" }; return { "g/1": "one, new", "g/2": "two" }; },
    "the server refuses its contents (413)": refused(413, "too_large"),
    "the server refuses its contents (400)": refused(400, "bad_request"),
    "the core refuses its name": async ({ a, st }) => { await a.make("m", "new"); const { repo } = a.vs, { edit } = repo; repo.edit = (from, l, ...x) => (st.on && l.some((c) => c.path === "m") ? Promise.reject(new Error("no such name")) : edit(from, l, ...x)); return { m: "new" }; },
    "the contents of one can't be read as the files are listed": async ({ a, b, st }) => {
      await both(a, b, "m"), await a.write("m", "new");
      const { contents } = a.ws, e = a.ws.entries.get("/m"), { sha256 } = e;
      Object.defineProperty(e, "sha256", { get: () => (st.on ? undefined : sha256), enumerable: true, configurable: true });
      a.ws.contents = async (x) => { if (st.on && x.path === "/m") throw new DOMException("could not be read", "NotReadableError"); return contents.call(a.ws, x); };
      return { m: "new" };
    },
    "whose one deleted here is can't be asked: it stays there till then": async ({ a, b, st }) => { await both(a, b, "m"), await a.ws.remove("/m"), on(a, st, ["foreign"], isM, fail()); st.there = { m: "old" }; return {}; },
    "one moved here whose contents aren't here, and what is at its old name can't be asked: that one stays there till then": async ({ a, b, st }) => { await both(a, b, "m"), await a.letGo("m"), await a.ws.rename("/m", "/m1"), on(a, st, ["sha"], isM, fail()); st.there = { m: "old" }; return { m1: "old" }; },
    "a new file there can't be written here": async ({ a, b, st }) => { await b.make("m", "new"), await b.sync(), on(a, st, ["write", "place"], (p) => isM(p) || p[0]?.path === "m", fail()); return { m: "new" }; },
    "a changed file there can't be written here": async ({ a, b, st }) => { await both(a, b, "m"), await b.write("m", "new"), await b.sync(), on(a, st, ["write"], isM, fail()); return { m: "new" }; },
    "a file moved and written there can't be written here: its old name stays here till then": async ({ a, b, st }) => { await both(a, b, "m0"), await b.ws.rename("/m0", "/m"), await b.write("m", "new"), await b.sync(), on(a, st, ["write", "place"], (p) => isM(p) || p[0]?.path === "m", fail()); st.here = { m0: "old" }; return { m: "new" }; },
    "a file deleted there can't be removed here": async ({ a, b, st }) => { await both(a, b, "m"), await b.ws.remove("/m"), await b.sync(), on(a, st, ["remove"], isM, fail()); return {}; },
    "a folder deleted there can't be removed here": async ({ a, b, st }) => { await a.make("m/1", "one"), await both(a, b, "m/2", "two"), await b.ws.remove("/m"), await b.sync(), on(a, st, ["remove", "removeFolder"], (p) => /^m(\/|$)/.test(p), fail()); st.left = "m/1"; return {}; },
    "a file changed here and there can't be moved aside": async ({ a, b, st }) => { await both(a, b, "m"), await a.write("m", "of a"), await b.write("m", "of b"), await b.sync(), on(a, st, ["rename", "put"], () => true, fail()); return { m: "of b", "m (conflict, dev-l)": "of a" }; },
    "its contents are missing there": bytes(404), "its contents aren't to be had there": bytes(500), "its contents come damaged": bytes("damaged"),
    "the mark of a file moved here can't be changed": async ({ a, b, st }) => { await both(a, b, "m0"), await a.letGo("m0"), await a.ws.rename("/m0", "/m"), on(a, st, ["mark"], () => true, fail()); st.twice = "m (conflict, dev-l)"; return { m: "old" }; },
  };
})();
for (const listOnly of [false, true]) for (const [name, does] of Object.entries(ONE_BAD)) CASES[`${name}${listOnly ? " (this browser lists what it hasn't got)" : ""}: every other file goes up and comes`] = async (x) => {
  const a = await x.browser("l", { listOnly }), { b, CloudError } = x, st = { on: false, left: "m", CloudError };
  await a.make("keep", "kept"), await a.sync(), await b.sync();
  const want = await does({ ...x, a, st }), texts = (w) => Object.fromEntries(w.ws.files().map((e) => [e.path.slice(1), e.bytes ? dec.decode(e.bytes) : "*"])), base = () => { const { files = {}, owed = {} } = a.vs.loadBase() ?? {}; return { ...owed, ...files }; };
  const was = texts(a), had = base();
  for (const n of ["a0", "zz"]) await a.make(n, "of a"), await b.make(n + "b", "of b");
  await b.sync(), st.on = true;
  const is = async (when) => {
    const s = await a.vs.sync(), here = texts(a), there = await x.browser("see" + when);
    st.on = false, await there.sync(), st.on = true;
    const vol = texts(there), all = (o) => ["a0", "zz", "a0b", "zzb", "keep"].filter((p) => !(p in o)), said = Object.keys(s.trouble ?? {});
    if (s.state !== "idle" || all(here).length || all(vol).length) return `${when}, not come: here ${all(here)}, there ${all(vol)}, and it says ${JSON.stringify(s).slice(0, 300)}`;
    // (nothing but its mark is wrong with a file whose mark can't be changed: it is sent)
    if (st.left !== null && !said.includes(st.left) && s.state === "idle" && !/mark|this browser lists/.test(name + (listOnly ? "this browser lists" : ""))) return `${when}, ${st.left} isn't said: ${JSON.stringify(s)}`;
    if (!said.length) return null;
    for (const p of [st.left, ...Object.keys(st.here ?? {})]) if (here[p] !== was[p]) return `${when}, ${p} here was ${was[p]?.slice(0, 20)}, and is ${here[p]?.slice(0, 20)}`;
    for (const [p, t] of Object.entries(st.there ?? {})) if (vol[p] !== t) return `${when}, the volume had ${p}, and has ${Object.keys(vol)}`;
    if (base()[st.left] !== had[st.left]) return `${when}, the record of ${st.left} was moved on`;
    return null;
  };
  let bad = await is("at once");
  if (!bad) a.again(), bad = await is("the page opened again");
  if (bad) return bad;
  st.on = false;
  for (let i = 0; i < 3; i++) await a.sync(), await b.sync();
  if ((await a.vs.sync()).trouble) return "still left out";
  const end = { ...want, keep: "kept", a0: "of a", zz: "of a", a0b: "of b", zzb: "of b" }, d = await x.browser("d");
  await d.sync();
  // (one that was sent under its new name while its mark says the old one may be there twice then: nothing says that they are one)
  for (const w of [a, b, d]) { const t = texts(w); if (["old", "*"].includes(t[st.twice])) delete t[st.twice]; if (Object.keys(t).sort().join() !== Object.keys(end).sort().join() || Object.entries(t).some(([p, y]) => y !== "*" && y !== end[p])) return `${w.ws.name ?? ""} has ${JSON.stringify(Object.entries(t).map(([p, y]) => [p, y.slice(0, 12)]))}`; }
  return null;
};
// (the two changes are one file then, or two: what both had is no more known for sure, once the others went on)
for (const [what, status] of [["is damaged", null], ["isn't to be had", 500]]) CASES[`changed on both sides, and the version both had ${what}: that file waits, every other goes up and comes, and in the end both changes are there`] = async ({ a, b, client, CloudError }) => {
  const { putObject, read } = client, first = new Set(), big = "M".repeat(150_000), text = (x, y) => [x, big, y].join("\n"); let on = true;
  client.putObject = async (v, p, n, bytes, ...x) => { if (bytes.length > 100_000) first.add(n); return putObject(v, p, n, bytes, ...x); };
  await a.make("m", text("1", "2")), await a.sync(), await b.sync(), client.putObject = putObject;
  client.read = async (v, kind, id, ...x) => { const o = await read(v, kind, id, ...x); if (!on || !first.has(id) || o.length < 100_000) return o; if (status) throw new CloudError(status, "internal", `HTTP ${status}`); return o.map((y) => y ^ 0x55); };
  await a.write("m", text("1, of a", "2")), await a.make("up", "of a"), await b.write("m", text("1", "2, of b")), await b.make("down", "of b"), await b.sync();
  const s = await a.vs.sync();
  if (!first.size || s.state !== "idle" || !s.trouble?.m || !a.ws.entries.has("/down") || dec.decode(a.ws.entries.get("/m").bytes) !== text("1, of a", "2")) return `it says ${JSON.stringify(s)}, and has ${a.ws.files().map((e) => e.path)}`;
  await b.sync();
  if (!b.ws.entries.has("/up")) return "nothing went up";
  on = false;
  for (let i = 0; i < 2; i++) await a.sync(), await b.sync();
  for (const w of [a, b]) { const l = w.ws.files().filter((e) => e.path.startsWith("/m")).map((e) => dec.decode(e.bytes)); if (l.length > 2 || !l.some((t) => t.startsWith("1, of a")) || !l.some((t) => t.endsWith("2, of b"))) return `${w === a ? "a" : "b"} has ${l.length} of m`; }
  return null;
};
// ---- a deletion waits for as long as any file is still to come: it may be this one under a new name, and the only one here
const COMES = {
  "the new one there first, and the old name gone only while it still can't come": async ({ a, b }, no) => { await b.make("new.txt", "one"), await b.sync(), no("new.txt"), await a.vs.sync(), await b.ws.remove("/old.txt"), await b.sync(); return { "new.txt": "one" }; },
  "two can't come, and then only one of them": async ({ a, b }, no) => { await b.ws.rename("/old.txt", "/z.txt"), await b.make("a.txt", "another"), await b.sync(), no("a.txt", "z.txt"), await a.vs.sync(), no("z.txt"); return { "z.txt": "one", "a.txt": "another" }; },
  "moved on while it can't come, and there it can't either": async ({ a, b }, no) => { await b.ws.rename("/old.txt", "/a.txt"), await b.sync(), no("a.txt", "z.txt"), await a.vs.sync(), await b.ws.rename("/a.txt", "/z.txt"), await b.sync(); return { "z.txt": "one" }; },
  "another file made at its old name while it can't come": async ({ a, b }, no) => { await b.ws.rename("/old.txt", "/z.txt"), await b.sync(), no("z.txt"), await a.vs.sync(), await b.make("old.txt", "quite another"), await b.sync(); return { "z.txt": "one", "old.txt": "quite another" }; },
  "another file moved to its old name as it was moved": async ({ b }, no) => { await b.ws.rename("/old.txt", "/z.txt"), await b.ws.rename("/over.txt", "/old.txt"), await b.sync(), no("z.txt"); return { "z.txt": "one", "old.txt": "two", "over.txt": null }; },
  "another file made at its old name, all in one go, and it was changed too": async ({ b }, no) => { await b.ws.rename("/old.txt", "/z.txt"), await b.write("z.txt", "one and more"), await b.make("old.txt", "quite another"), await b.sync(), no("z.txt"); return { "z.txt": "one and more", "old.txt": "quite another" }; },
  "moved over another file, and another made at its old name": async ({ b }, no) => { await b.ws.remove("/over.txt"), await b.ws.rename("/old.txt", "/over.txt"), await b.make("old.txt", "quite another"), await b.sync(), no("over.txt"); return { "over.txt": "one", "old.txt": "quite another" }; },
  "moved over another file, whose new contents can't come": async ({ b }, no) => { await b.ws.remove("/over.txt"), await b.ws.rename("/old.txt", "/over.txt"), await b.sync(), no("over.txt"); return { "over.txt": "one" }; },
};
for (const reopened of [false, true]) for (const [what, does] of Object.entries(COMES)) CASES[`${what}${reopened ? " (the page opened again each time)" : ""}: the file stays here under its old name till then, and so does every other that was deleted; new ones come`] = async ({ a, b, CoreError }) => {
  await a.make("old.txt", "one"), await a.make("over.txt", "two"), await a.make("x.md", "three"), await a.sync(), await b.sync();
  const { repo } = a.vs, { read } = repo; let bad = [];
  repo.read = async (snap, p, ...x) => { if (bad.includes(p)) throw new CoreError("CorruptBlob", p); return read.call(repo, snap, p, ...x); };
  const want = await does({ a, b }, (...l) => { bad = l; }), one = () => a.ws.files().some((e) => e.path !== "/z.txt" && dec.decode(e.bytes) === "one");
  await b.ws.remove("/x.md"), await b.make("y.txt", "beside"), await b.sync();
  for (let i = 0; i < 3; i++) {
    if (reopened) a.again();
    const s = await a.vs.sync();
    if (s.state !== "idle" || !s.trouble || !Object.keys(s.trouble).every((p) => bad.includes(p))) return JSON.stringify(s);
    if (!one()) return `at look ${i}, the file is at no name here`;
    if (!a.ws.entries.has("/y.txt")) return "the new ones wait too";
    if (!a.ws.entries.has("/x.md") || !(s.deletions >= 1)) return `x.md went, or nothing is said: ${JSON.stringify(s)}`;
  }
  bad = [];
  for (let i = 0; i < 2; i++) await a.sync(), await b.sync();
  for (const w of [a, b]) { const l = Object.fromEntries(w.ws.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)])), all = Object.fromEntries(Object.entries({ "over.txt": "two", "y.txt": "beside", ...want }).filter(([, t]) => t !== null)); if (JSON.stringify(Object.entries(l).sort()) !== JSON.stringify(Object.entries(all).sort())) return `${w === a ? "a" : "b"} has ${JSON.stringify(l)}`; }
  return null;
};
// ---- …nor is it written over there, by what has its old name now
for (const what of ["entry", "contents"]) for (const how of ["another made at its old name", "another moved to its old name", "another moved to its old name, it over a third"]) for (const reopened of [false, true])
  CASES[`a file moved here whose ${what} can't be read, and ${how}${reopened ? " (the page opened again each time)" : ""}: the old text stays there till then, and an edit goes`] = async ({ a, b, browser }) => {
    const old = "the old text, line one\nand line two";
    await a.make("c.txt", old), await a.make("z.txt", "z z z\nzz"), await a.make("e.txt", "a line\nanother"), how.endsWith("third") && await a.make("old.txt", "a third"), await a.sync(), await b.sync();
    if (how.endsWith("third")) await b.ws.remove("/old.txt");
    await b.ws.rename("/c.txt", "/old.txt");
    if (how.startsWith("another made")) await b.make("c.txt", "new"); else if (how.startsWith("another moved")) await b.ws.rename("/z.txt", "/c.txt");
    await b.write("e.txt", "a line\nanother, longer");
    const no = () => new DOMException("could not be read", "NotReadableError"), { stat, contents } = b.ws, { list } = b.files; let on = true;
    b.ws.stat = async (p, ...x) => { if (on && what === "entry" && p === "/old.txt") throw no(); return stat.call(b.ws, p, ...x); };
    b.ws.contents = async (e, ...x) => { if (on && what === "contents" && e.path === "/old.txt") throw no(); return contents.call(b.ws, e, ...x); };
    b.files.list = async (...x) => { const e = on && what === "contents" ? b.ws.entries.get("/old.txt") : null, sha = e?.sha256; if (e?.bytes) e.sha256 = undefined; try { return await list.apply(b.files, x); } finally { if (e?.bytes) e.sha256 = sha; } };
    const texts = (w) => Object.fromEntries(w.ws.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)]).sort());
    for (let i = 0; i < 3; i++) {
      if (reopened) b.again();
      const s = await b.vs.sync();
      if (!s.trouble?.["old.txt"] || s.replaced?.join() !== "c.txt") return `at look ${i} it says ${JSON.stringify(s)}`;
      await a.vs.sync();
      const see = await browser("see" + i); await see.sync();
      for (const w of [a, see]) if (texts(w)["c.txt"] !== old) return `at look ${i}, ${w.ws.name} has ${JSON.stringify(texts(w))}`;
      if (texts(a)["e.txt"] !== "a line\nanother, longer" || (how.startsWith("another moved") && !texts(a)["z.txt"])) return `at look ${i}: ${JSON.stringify(texts(a))}`;
    }
    on = false;
    for (let i = 0; i < 2; i++) await b.sync(), await a.sync();
    const want = JSON.stringify({ "c.txt": how.startsWith("another moved") ? "z z z\nzz" : "new", "e.txt": "a line\nanother, longer", "old.txt": old, ...(how.startsWith("another moved") ? {} : { "z.txt": "z z z\nzz" }) });
    for (const w of [a, b]) if (JSON.stringify(texts(w)) !== want) return `in the end ${w.ws.name} has ${JSON.stringify(texts(w))}`;
    return null;
  };
for (const reopened of [false, true]) CASES[`one that a sync cut off had brought, moved there since, and that new one can't come${reopened ? " (the page opened again)" : ""}: it stays here till then`] = async ({ a, b, CoreError }) => {
  await a.make("keep", "k"), await a.sync(), await b.sync();
  await b.make("p.txt", "one"), await b.sync();
  await a.cut("write", true);
  if (!a.ws.entries.has("/p.txt")) return "p.txt didn't come";
  await b.ws.rename("/p.txt", "/q.md"), await b.sync();
  const { repo } = a.vs, { read } = repo; let bad = true;
  repo.read = async (snap, p, ...x) => { if (bad && p === "q.md") throw new CoreError("CorruptBlob", p); return read.call(repo, snap, p, ...x); };
  for (let i = 0; i < 3; i++) {
    if (reopened) a.again();
    const s = await a.vs.sync();
    if (!s.trouble?.["q.md"]) return `q.md isn't left out: ${JSON.stringify(s)}`;
    if (!a.ws.files().some((e) => dec.decode(e.bytes) === "one")) return `at look ${i}, it is at no name here`;
    if (s.deletions !== 1) return `nothing is said of it: ${JSON.stringify(s)}`;
  }
  bad = false;
  for (let i = 0; i < 2; i++) await a.sync(), await b.sync();
  for (const w of [a, b]) { const l = w.ws.files().map((e) => e.path).join(); if (l !== "/keep,/q.md") return `${w === a ? "a" : "b"} has ${l}`; }
  return null;
};
CASES["storage that is full, or the same error for many files, stops the sync after a few; and what is left out by then stays so"] = async ({ a, b }) => {
  for (let i = 0; i < 30; i++) await b.make("m" + i, "new " + i);
  await b.sync();
  const { write } = a.files; let n = 0, e = new DOMException("full", "QuotaExceededError");
  a.files.write = async () => { n++; throw e; };
  if ((await a.vs.sync()).quota !== true || n !== 1) return `${n} tries with no storage left`;
  n = 0, e = new Error("boom");
  const s = await a.vs.sync();
  if (s.state !== "error" || n > 12) return `${n} tries, and it says ${JSON.stringify(s)}`;
  a.files.write = write;
  await a.sync();
  return a.ws.files().length === 30 ? null : `${a.ws.files().length} came`;
};
CASES["while a file only listed here can't be moved aside, what is deleted here is deleted: it doesn't come back"] = async ({ b, browser }) => {
  const a = await browser("l", { listOnly: true });
  await b.make("d", "old"), await b.make("x", "gone"), await b.make("y", "gone too"), await b.sync(), await a.sync();
  // (d moved to m here, and gone there; another m there)
  await a.ws.rename("/d", "/m"), await b.ws.remove("/d"), await b.make("m", "of b"), await b.sync();
  a.files.rename = async () => { throw new Error("boom"); };
  for (const p of ["x", "y"]) {
    if (!(await a.vs.sync()).trouble?.m) return "m isn't left out";
    await a.ws.remove("/" + p), await a.vs.sync(), await b.sync();
    if (a.ws.entries.has("/" + p) || b.ws.entries.has("/" + p)) return `${p} is back`;
  }
  return null;
};
for (const listOnly of [false, true]) CASES[`a file made way for one that couldn't be written, and is there again since: here too, and nothing says that it was deleted here${listOnly ? " (this browser lists what it hasn't got)" : ""}`] = async ({ b, browser }) => {
  const a = await browser("l", { listOnly });
  await b.make("d/y", "y"), await b.sync(), await a.sync();
  await b.ws.remove("/d"), await b.make("d", "a file now"), await b.sync();
  const { write, place } = a.files, no = async () => { throw new Error("boom"); };
  a.files.write = no, a.files.place = no;
  if (!(await a.vs.sync()).trouble?.d) return "d isn't left out";
  Object.assign(a.files, { write, place });
  await b.ws.remove("/d"), await b.make("d/y", "y"), await b.sync();
  a.again();
  for (let i = 0; i < 2; i++) await a.sync(), await b.sync();
  for (const w of [a, b]) { const l = w.ws.files().map((e) => e.path).join(); if (l !== "/d/y") return `${w.ws.name}: ${l || "nothing"}`; }
  return null;
};
for (const when of ["before", "after"]) CASES[`one listed only, deleted here ${when} a file that takes its folder's name couldn't be written, and put back: it stays out of Trash`] = async ({ b, browser }) => {
  const a = await browser("l", { listOnly: true });
  await b.make("d/y", "y"), await b.sync(), await a.sync();
  if (when === "before") await a.ws.remove("/d/y"), await a.sync(), await b.sync(), await b.make("d", "a file now"), await b.sync();
  const { write, place } = a.files, no = async () => { throw new Error("boom"); };
  a.files.write = no, a.files.place = no;
  const t = await (when === "before" ? null : a.ws.remove("/d/y"));
  if (t) await b.ws.remove("/d"), await b.make("d", "a file now"), await b.sync();
  await a.vs.sync();
  for (const e of [...a.ws.trash()]) await a.ws.restore(e.path);
  await a.vs.sync();
  Object.assign(a.files, { write, place });
  for (let i = 0; i < 3; i++) await a.vs.sync(), await b.sync();
  const l = [...a.ws.entries.keys()].filter((p) => /y$/.test(p)).join();
  return /Trash/.test(l) || !l ? `y is at ${l || "no place"}` : null;
};
for (const how of ["the same entry", "written anew"]) CASES[`a newer version that a sync cut off had brought is deleted here, and there the older one is put back (${how}): it isn't deleted for that`] = async ({ a, b, browser }) => {
  const l = await browser("l", { listOnly: true });
  await b.make("x", "one"), await b.make("k", "k"), await b.sync(), await a.sync(), await l.sync();
  const t = await l.ws.remove("/x");
  await l.sync(), await b.sync(), await b.make("x", "two"), await b.sync();
  await a.cut("write", true);
  if (dec.decode(a.ws.entries.get("/x").bytes) !== "two") return "two didn't come";
  await a.ws.remove("/x"), a.again();
  if (how === "the same entry") await b.ws.remove("/x"), await b.sync(), await l.sync(), await l.ws.restore(t.path), await l.sync();
  else await b.write("x", "one"), await b.sync();
  for (let i = 0; i < 2; i++) await a.sync(), await b.sync();
  for (const w of [a, b]) { const e = w.ws.entries.get("/x"); if (!e || (e.bytes && dec.decode(e.bytes) !== "one")) return `${w === a ? "a" : "b"} has ${e ? dec.decode(e.bytes) : "no x"}`; }
  return null;
};
CASES["a file left out waits longer after each error in a row"] = async ({ a, browser }) => {
  let n = 0; const waits = [], c = await browser("w", { pause: (k) => (waits.push(k), k < 3 ? 0 : 1e9) });
  await a.make("m", "new"), await a.sync();
  const { write } = c.files;
  c.files.write = async () => { n++; throw new Error("boom"); };
  for (let i = 0; i < 6; i++) if (!(await c.vs.sync()).trouble?.m) return "not said";
  c.files.write = write;
  return n === 3 && waits.join() === "1,2,3" ? null : `${n} tries, ${waits}`;
};
export async function one(M, f) {
  const { VolumeSync, CloudError, CoreError, mockCore, myFilesFiles, mergeBoth } = M;
  const client = memClient(CloudError), vid = await VolumeSync.create(client, mockCore, PASS);
  let clock = 1e12;
  const browser = async (name, o = {}, max = 0, most = 0) => {
    const m = new Map(), store = { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, ws = memWorkspace(M, name, max, most), own = {}, files = myFilesFiles(ws, { scope: vid, store, owned: async (l) => (own.owned ? own.owned(l) : () => true), adopt: (e) => own.adopt?.(e), away: async (at) => own.away?.(at) ?? false });
    files.letGo = async (l) => l.map(({ path, sha, mark }) => ws.letGo("/" + path, sha, { vid, ...mark }));
    // (a notebook as its text: this workspace has no documents)
    for (const m of ["write", "put"]) if (files[m]) { const f = files[m]; files[m] = async (p, bytes, expect, ident) => {
      const at = "/" + p, e = ws.entries.get(at);
      if (!p.endsWith(".ipynb")) return f.call(files, p, bytes, expect, ident);
      if (expect !== undefined && (e?.sha256 ?? null) !== expect) return false;
      await (e ? ws.write(at, bytes) : ws.create(at, { content: bytes, ident }));
      return true;
    }; }
    const repo = await VolumeSync.open(client, mockCore, vid, PASS), edit = repo.edit.bind(repo), b = { ws, files, own, map: m, most: Infinity };
    repo.edit = (from, changes, ...rest) => (changes.length > b.most ? Promise.reject(new CoreError("TooLarge", "split")) : edit(from, changes, ...rest));
    b.again = () => { b.vs = new VolumeSync(files, { ...o, vid, client, repo, device: "dev-" + name, merge: mergeBoth, store, now: () => ++clock, pause: o.pause ?? (() => 0) }); };
    b.again();
    b.write = (p, text) => ws.write("/" + p, enc.encode(text));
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
    // (its contents come in, as when it is opened)
    b.fetch = async (p, text) => { const e = ws.entries.get("/" + p); ws.install(e.ident, e.cloud, enc.encode(text)); if (ws.entries.get("/" + p).remote) throw new Error(p + " isn't fetched"); };
    // (a page closed just before the sync's first `write` or `place`, or just `after` it; and opened again)
    b.cut = async (name, after = false) => {
      const was = files[name];
      const cut = await Promise.race([b.vs.sync(), new Promise((r) => { files[name] = async (...args) => { files[name] = was; if (after) await was.apply(files, args); r("cut"); return new Promise(() => {}); }; })]);
      if (cut !== "cut") throw new Error(`no ${name}: ${JSON.stringify(cut)}`);
      b.again();
    };
    // (…closed as soon as its first sync has taken `n` files off here, or folders, each fetched as that begins, `text` of them;
    //  0: none is fetched, and it is closed after the first. How many were taken off)
    b.cutOff = async (n, text) => {
      const names = ["remove", "removeFolder"].filter((m) => files[m]), was = names.map((m) => files[m]);
      let k = 0;
      await Promise.race([b.vs.sync(), new Promise((r) => { for (const [i, m] of names.entries()) files[m] = async (...args) => {
        if (n) for (const e of [...ws.entries.values()]) if (e.remote && (e.path === "/" + args[0] || e.path.startsWith("/" + args[0] + "/"))) ws.install(e.ident, e.cloud, enc.encode(text(e.path.slice(1))));
        const is = await was[i].apply(files, args);
        if (is && ++k >= n) { r(); return new Promise(() => {}); }
        return is;
      }; })]);
      for (const [i, m] of names.entries()) files[m] = was[i];
      b.again();
      return k;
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
  // (what the volume's history says was deleted, the last first)
  const deleted = async () => { const h = new M.DriveHistory(await VolumeSync.open(client, mockCore, vid, PASS), client, vid), l = []; for await (const d of h.deleted()) if (d) l.push(`${d.path} = ${dec.decode(await h.read(d))}`); return l; };
  return f({ a, b, c, state, browser, client, deleted, CoreError, CloudError });
}
/** Fixed stories in which nobody deletes or overwrites anything: a file moved and moved on (or back) in one sync of a, at
 *  every pair of its moments (before and after each look at the files, and each request; `every`: each so many of them).
 *  Every text has to be in the volume at the end. */
const mv = async (x, p, q) => { try { await x.ws.rename("/" + p, "/" + q); return true; } catch (e) { if (!e.code) throw e; return false; } };
/** whether `b` has two files of the same text at these names */
const same = (b, p, q) => { const [x, y] = [p, q].map((n) => b.ws.entries.get("/" + n)); return !!x?.bytes && !!y?.bytes && dec.decode(x.bytes) === dec.decode(y.bytes); };
const STORIES = {
  "b moved x to w and made another x": { a: ["x"], b: async (b) => { await mv(b, "x", "w"), await b.make("x", "new"); }, made: ["new"] },
  "b moved x to w, and z to x": { a: ["x", "z"], b: async (b) => { await mv(b, "x", "w"), await mv(b, "z", "x"); } },
  "b moved x to w": { a: ["x"], b: (b) => mv(b, "x", "w") },
  "b moved d/x to e/w and made another": { x: "d/x", w: "e/w", a: ["d/x"], b: async (b) => { await mv(b, "d/x", "e/w"), await b.make("d/x", "new"); }, made: ["new"] },
  "b moved d/x to w and made a file d": { x: "d/x", a: ["d/x"], b: async (b) => { await mv(b, "d/x", "w"), await b.ws.remove("/d"), await b.make("d", "new"); }, made: ["new"] },
  "x and w changed places": { a: ["x", "w"], b: async (b) => { await mv(b, "x", "t"), await mv(b, "w", "x"), await mv(b, "t", "w"); } },
  "a had moved it from w before, b moved it back there and made another x": { a: ["w"], first: async (a) => { await mv(a, "w", "x"), await a.sync(); }, b: async (b) => { await mv(b, "x", "w"), await b.make("x", "new"); }, made: ["new"] },
  "b moved x to w, made another x, and let go of w": { a: ["x"], b: async (b) => { await mv(b, "x", "w"), await b.make("x", "new"), await b.sync(), await b.letGo("w"); }, made: ["new"] },
  "b moved x to w, and z to x, and let go of w": { a: ["x", "z"], b: async (b) => { await mv(b, "x", "w"), await mv(b, "z", "x"), await b.sync(), await b.letGo("w"); } },
  "b moved x to w, and let go of it": { a: ["x"], b: async (b) => { await mv(b, "x", "w"), await b.sync(), await b.letGo("w"); } },
  // (b has a copy of x at w. a moves its x there as its sync runs: the volume's w is a's file by now, and the removal of x is
  //  still to be sent. Then b, which sees two of the same, moves w to x, or deletes or replaces it: with each sending no more
  //  than what it did itself, the text was at neither name)
  ...Object.fromEntries([["", false], [", and a had let go of it", true]].flatMap(([more, gone]) => Object.entries({
    "then b moved w to x": async (b) => { await b.ws.remove("/x"), await mv(b, "w", "x"); },
    "then b deleted w": (b) => b.ws.remove("/w"),
    "then b replaced w": async (b) => { await b.ws.remove("/w"), await b.make("w", "another"); },
  }).map(([what, does]) => [what + more, { a: ["x"], b: (b) => b.make("w", "of x"), then: async (a, b) => { if (gone) await a.letGo("w").catch(() => {}); if (same(b, "x", "w")) await does(b); } }]))),
  "a hasn't got its contents": { a: ["x"], first: (a) => a.letGo("x"), b: async (b) => { await mv(b, "x", "w"), await b.make("x", "new"); }, made: ["new"] },
};
/** …and those in which a syncs for the first time, with files of its own (`own`) */
const FIRST = {
  "b moved x to w and made another x": { a: ["x"], b: async (b) => { await mv(b, "x", "w"), await b.make("x", "new"); }, made: ["new"] },
  "b moved w to v, and x to w, and made another x": { a: ["w", "x"], b: async (b) => { await mv(b, "w", "v"), await mv(b, "x", "w"), await b.make("x", "new"); }, made: ["new"] },
  "x and w changed places": { a: ["x", "w"], b: async (b) => { await mv(b, "x", "t"), await mv(b, "w", "x"), await mv(b, "t", "w"); } },
};
const OWN = [[], ["w"], ["x"], ["x", "w"], ["w", "other"], ["w as it is"], ["x as it is"]];
/** a's files have no identities from now on */
const bareFiles = (a) => {
  const { list } = a.files;
  for (const m of ["which", "ident", "adopt", "trashed", "version"]) a.files[m] = undefined;
  a.files.list = (s, o, ap, _, marks, empty) => list.call(a.files, s, o, ap, undefined, marks, empty);
};
/** The round of story `st`: a moves its file from `x` to `w` (or `to`) at its moment `i`, and at `j` moves it back, or its page
 *  is `closed`. `bare`: its files have no identities. */
const tell = (st, i, j, to, { back = false, closed = false, bare = false, own = null } = {}) => async ({ a, b, client, browser }) => {
  const [x, w] = back ? [st.w ?? "w", st.x ?? "x"] : [st.x ?? "x", st.w ?? "w"], texts = [...st.a.map((p) => "of " + p), ...(st.made ?? [])], one = own ? b : a;
  if (bare) bareFiles(a);
  for (const p of st.a) await one.make(p, "of " + p);
  if (!own) await a.sync();
  await b.sync(), await st.first?.(a), await b.sync(), await st.b(b), await b.sync();
  // (what a has of its own: the text that was at that name first, or the one there now, or one more)
  for (const o of own ?? []) {
    const p = o.split(" ")[0], there = o !== p && b.ws.entries.get("/" + p), t = there ? dec.decode(there.bytes) : st.a.includes(p) ? "of " + p : "a's " + p;
    await a.make(p, t); if (!texts.includes(t)) texts.push(t);
  }
  if (st.gone) await b.letGo("w");
  let n = 0, moves = 0, on = true;
  const moment = async () => {
    if (!on) return;
    const k = n++; on = false;
    if (k === i && (await mv(a, x, to ?? w))) moves++;
    if (k === j && moves === 1) {
      if (closed) { moves++; throw new DOMException("closed", "AbortError"); }
      if (await mv(a, to ?? w, x)) moves++;
    }
    on = true;
  };
  for (const [o, names] of [[a.files, Object.keys(a.files).filter((m) => a.files[m]?.constructor.name === "AsyncFunction")], [client, ["head", "read", "push", "commit"]]])
    for (const m of names) { const f = o[m]; o[m] = async function (...args) { await moment(); const is = await f.apply(this, args); await moment(); return is; }; }
  const first = await a.vs.sync().catch((e) => ({ state: e.message }));
  on = false;
  if (closed) a.again();
  // (`then`: what is done once that sync is over and b has it)
  if (st.then) await b.vs.sync(), await st.then(a, b), await b.vs.sync();
  for (let k = 0; k < 4; k++) await a.vs.sync(), await b.vs.sync();
  const d = await browser("d"); await d.sync();
  const have = d.ws.files().map((e) => dec.decode(e.bytes)), gone = texts.filter((t) => !have.includes(t));
  return { n, moves, bad: gone.length ? `"${gone}" is gone; the volume has ${d.ws.files().map((e) => `${e.path} = ${dec.decode(e.bytes)}`)} (first ${first.state})` : null };
};
/** all that `tell` is asked for: what it is, the story, where to, and how */
export const TOLD = (() => {
  const l = [];
  const each = (what, st, how) => { for (const to of [undefined, "other"]) for (const back of how.own ? [false, true] : [false]) for (const closed of [false, true]) l.push([`${what}${how.own ? `, a's first sync, with ${how.own.join(" and ") || "nothing"} of its own` : ""}${how.bare ? ", without identities" : ""}`, st, to, { ...how, back, closed }]); };
  for (const [what, st] of Object.entries(STORIES)) each(what, st, {});
  for (const [what, st] of Object.entries(FIRST)) for (const own of OWN) for (const bare of [false, true]) for (const gone of [false, true]) each(what + (gone ? ", and let go of w" : ""), { ...st, gone }, { own, bare });
  return l;
})();
/** (`every`: each so many of the pairs; of those of a first sync, all in which a file only takes the name that another is about
 *  to come to, and fewer of the others. `only`: the stories so called, ", closed" added where its page is; `near`: the second moment at most so many after the first) */
export const moments = async (M, every = 1, { part = 0, parts = 1, all = null, only = null, seed = 0, near = Infinity } = {}) => {
  let runs = 0, both = 0, at = 0;
  for (const [what, st, to, how] of TOLD) {
    if (at++ % parts !== part || (only && !only.test(how.closed ? what + ", closed" : what))) continue;
    const { n } = await one(M, tell(st, -1, -1, to, how)), few = every === 1 ? 1 : how.own || how.closed ? every * 100 : every;
    for (let i = 0; i < n; i++) for (let j = i; j < Math.min(n + (how.closed ? 0 : 4), i + near) || (st.then && !how.closed && j !== Infinity); j++) {
      if (st.then && !how.closed && j >= Math.min(n + 4, i + near)) j = Infinity; // (never back)
      const taken = how.own && how.back && !how.closed && !to && !st.gone && j === n;
      if (!taken && j !== Infinity && (i * 31 + j + seed) % few) continue;
      const r = await one(M, tell(st, i, j, to, how)).catch((e) => ({ bad: e.stack }));
      runs++, (both += r.moves === 2 ? 1 : 0);
      const said = r.bad && `${what}; a moved ${how.back ? "w" : "x"} to ${to ?? (how.back ? "x" : "w")} at ${i} and ${how.closed ? "its page was closed" : "back"} at ${j === Infinity ? "no moment" : j}: ${r.bad}`;
      if (said && !all) return { what: said, seed: "a story", log: [], rounds: runs };
      if (said) all.push(said);
    }
  }
  if (all) return { runs, both };
  return !only && both * every < 1000 ? { what: `there and back in only ${both} of ${runs}`, seed: "a story", log: [], rounds: runs } : null;
};
/** Stories in which the person does one thing (`act`), tried at every moment of one sync of a. At the end every one of `texts` is
 *  in the volume; `noCopy`: and no conflict copy is made. `bare`: a's files have no identities. */
const copyOf = (x, p) => x.ws.files().map((e) => e.path.slice(1)).find((q) => q.startsWith(p + " (conflict"));
/** a notebook of one cell with these lines */
const cell = (...lines) => JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, source: [lines.join("\n")], outputs: [] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
const SWEEPS = {
  "a file of its own that the sync put aside is moved to a name whose earlier version has the same text": {
    before: async ({ a, b }) => { await b.make("x", "one"), await b.make("w", "b's"), await b.sync(), await b.write("x", "two"), await b.sync(), await a.make("w", "one"); },
    act: async ({ a }) => { const c = copyOf(a, "w"); return !!c && mv(a, c, "x"); }, texts: ["one", "two", "b's"],
  },
  // (one cell changed on two of its lines, one here and one there: put together, and what was here is kept beside it)
  "a copy that the sync wrote is moved to a name whose earlier version has the same text": {
    before: async ({ a, b }) => {
      await a.make("x.ipynb", cell("1", "2", "3")), await a.sync(), await b.sync(), await a.write("x.ipynb", cell("1a", "2", "3"));
      await b.write("x.ipynb", cell("1", "2", "3b")), await b.make("z.ipynb", cell("1a", "2", "3")), await b.sync(), await b.write("z.ipynb", cell("other")), await b.sync();
    },
    act: async ({ a }) => { const c = copyOf(a, "x"); return !!c && mv(a, c, "z.ipynb"); }, texts: [cell("1a", "2", "3"), cell("other")],
  },
  "a file that a sync cut short had brought, and the person wrote since, is moved to a name whose earlier version has the same text": {
    before: async ({ a, b }) => {
      await b.make("w", "b's"), await b.sync();
      // (cut short with the file made, and before it is noted whose it is)
      const owned = new Set();
      a.own.owned = async () => (x) => !!x.cloud || owned.has(x.ident);
      await Promise.race([a.vs.sync(), new Promise((r) => { a.own.adopt = () => { a.own.adopt = async (x) => void owned.add(x.ident); r(); return new Promise(() => {}); }; })]);
      a.again(), await a.write("w", "one");
      // (x comes there only now: what that sync had noted was about to come is left alone anyway)
      await b.make("x", "one"), await b.sync(), await b.write("x", "two"), await b.sync();
    },
    act: ({ a }) => mv(a, "w", "x"), texts: ["one", "two"],
  },
  // (z's deletion makes the pull begin again, with q and x looked at already)
  "one of two files with the same text is deleted elsewhere, and the other replaced, as a syncs for the first time with both": {
    before: async ({ a, b }) => { for (const x of [a, b]) for (const p of ["q", "x", "z"]) await x.make(p, p === "z" ? "z" : "one"); await b.sync(); },
    act: async ({ a, b }) => { await b.ws.remove("/q"), await b.write("x", "two"), await b.sync(), await a.ws.remove("/z"); return true; }, texts: ["two"], noCopy: true, bare: true,
  },
};
const sweep = (st, i) => async ({ a, b, client, browser }) => {
  if (st.bare) bareFiles(a);
  await st.before({ a, b });
  let n = 0, did = false, on = true;
  const moment = async () => { if (!on || n++ !== i) return; on = false; did = await st.act({ a, b }); on = true; };
  for (const [o, names] of [[a.files, Object.keys(a.files).filter((m) => a.files[m]?.constructor.name === "AsyncFunction")], [client, ["head", "read", "push", "commit"]]])
    for (const m of names) { const f = o[m]; o[m] = async function (...args) { await moment(); const is = await f.apply(this, args); await moment(); return is; }; }
  await a.vs.sync(); on = false;
  for (let k = 0; k < 4; k++) await a.vs.sync(), await b.vs.sync();
  const d = await browser("d"); await d.sync();
  const have = d.ws.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)]), gone = st.texts.filter((t) => !have.some((x) => x[1] === t)), more = did && st.noCopy && have.some((x) => x[0].includes("(conflict"));
  return { n, did, bad: did && (gone.length || more) ? `${gone.length ? `"${gone}" is gone` : "a copy too many"}; the volume has ${have.map((x) => x.join(" = "))}` : null };
};
export const sweeps = async (M, all = null) => {
  for (const [what, st] of Object.entries(SWEEPS)) {
    let did = 0;
    for (let i = 0, n = 1; i < n; i++) {
      const r = await one(M, sweep(st, i)).catch((e) => ({ n, bad: e.stack }));
      n = r.n, did += r.did ? 1 : 0;
      const said = r.bad && `${what}, at ${i}: ${r.bad}`;
      if (said && !all) return { what: said, seed: "a sweep", log: [], rounds: i };
      if (said) all.push(said);
    }
    all?.push(`(${what.slice(0, 60)}: done at ${did} moments)`);
    if (!did && !all) return { what: `${what}: never done`, seed: "a sweep", log: [], rounds: 0 };
  }
  return null;
};
export const cases = async (M) => {
  for (const [what, f] of Object.entries(CASES)) {
    const bad = await one(M, f).catch((e) => e.stack);
    if (bad) return { what: `${what}: ${bad}`, seed: "its own", log: [], rounds: 0 };
  }
  return sweeps(M);
};
