// ci: web-sync.10 order=49
// What is deleted in My files stays deleted, and nothing else goes: random runs of two or three browsers of one account, each
// with every file here or some that only list them, in memory, the same every time for a seed: the real sync
// (cloud-volume.ts) over the real copy (my-files-ws.ts) and marks-model.mjs's workspace. At any wait of a sync: files made
// (now and then with contents that another has), edited, renamed (often to a name just deleted), deleted, put back from
// Trash; a push that is lost before it lands, or whose answer is, or that lands later; another browser's whole sync; the tab
// closed for good, and opened again; and, between syncs, up to fifty commits of another browser that change one file.
// Some browsers begin with the record as older pages keep it, in the store, and have pages with the one of this version from
// some moment on, also after a sync cut short; files may be missing then by nobody's doing, and must come back; and now and
// then an older page is open again for a while.
//
// Each file a person makes, edits or renames is a version of its own, whatever is in it: which one the volume and each
// browser have at a path is known here by who put it there, never by its bytes. At the end, at rest: all browsers and the
// volume have the same files; no version a person deleted, replaced or renamed is in the volume; and the text of any other is.
// (One put back from Trash may be either: whether the others knew of its deletion is anybody's guess.)
//
//   node web/cloud/sync/test-cloud-deletes.mjs
//   SEED=<n> ROUNDS=1 LOG=1 node web/cloud/sync/test-cloud-deletes.mjs
import { createHash } from "node:crypto";
import { buildEntry } from "./test-harness.mjs";
import { memClient, memWorkspace } from "./marks-model.mjs";
import { fakeIndexedDB, KeyRange } from "../../workspace/fake-idb.mjs";

const shaOf = (b) => createHash("sha256").update(b).digest("hex");
const M = { ...(await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-volume-entry.ts")))), shaOf };
const { VolumeSync, CloudError, CoreError, RecordStore, mockCore, myFilesFiles, tokenOf } = M;
globalThis.IDBKeyRange = KeyRange;
const enc = new TextEncoder(), dec = new TextDecoder(), PASS = "correct horse battery staple";

export async function round(seed, count) {
  let s = seed >>> 0;
  const random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = chance(0.7) ? ["x", "y", "z"] : ["x", "y", "d/x", "d/y"];
  const busy = pick([0, 0.01, 0.05]), others = pick([0, 0.02, 0.05]), closes = pick([0, 0.02, 0.05]), lost = pick([0.1, 0.3, 0.6]), many = pick([0, 0, 0.1]), most = pick([0, 0, 0, 1]);
  // (random numbers of its own: the others stay those of their seed)
  let mine = (seed ^ 0x5bd1e995) >>> 0;
  const own = () => { mine = (mine + 0x6d2b79f5) >>> 0; let t = Math.imul(mine ^ (mine >>> 15), 1 | mine); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const names = chance(0.3) ? ["a", "b", "c"] : ["a", "b"], only = names.filter(() => chance(0.4)), sure = chance(0.5);
  const log = (round.log = []), flying = [], settings = { busy, others, closes, lost, many, most, only, sure };
  const say = (what, line) => { count[what] = (count[what] ?? 0) + 1; log.push(line); };
  let quiet = true, clock = 1e12, left = 50, depth = 0, texts = 0;
  const base = memClient(CloudError), vid = await VolumeSync.create(base, mockCore, PASS);

  // ---- versions: `text`, and what a person did with it; two that a browser agreed on are one
  const versions = [], root = (v) => { while (v.is) v = v.is; return v; };
  const version = (text, o = {}) => { const v = { n: versions.length, text, gone: false, either: false, back: false, ...o }; versions.push(v); return v; };
  // (two written apart, with the same text. One of them deleted: the other may be that one written again, or be deleted as that)
  const same = (a, b) => { if (!a || !b || (a = root(a)) === (b = root(b))) return; b.either ||= a.either || a.gone !== b.gone, b.back ||= a.back, b.gone &&= a.gone, a.is = b; };
  /** which version each snapshot has at each path */
  const trees = new Map([[null, new Map()]]);
  const keyOf = (e) => (e.remote ? tokenOf(e.cloud) : dec.decode(e.bytes));
  /** the version the entry `e` of `b` is */
  const versionOf = (b, e) => {
    const v = b.has.get(e.ident)?.get(keyOf(e)) ?? (e.remote ? trees.get(e.cloud.v)?.get(e.cloud.at) : undefined);
    if (!v) throw new Error(`the test lost track of ${e.path} on ${b.name}: ${keyOf(e)}`);
    return root(v);
  };
  const is = (b, e, v) => { if (!b.has.has(e.ident)) b.has.set(e.ident, new Map()); b.has.get(e.ident).set(keyOf(e), v); };
  /** the person at `b` sees `e` no more where it is, and means that */
  const drop = (b, e) => {
    const v = versionOf(b, e);
    v.gone = true;
    // (by a page that hasn't synced to its end with the record of before: it can't say so, and the file may come back)
    b.dropped.add(v), b.droppedAt.set(v, e.path.slice(1));
    if (b.unsure) v.back = true;
    // (one of the volume's with that very text, which this browser has read of and the person not: which they meant, who can say)
    for (const t of b.read) { const w = trees.get(t).get(e.path.slice(1)); if (w && root(w) !== v && root(w).text === v.text) root(w).either = true; }
    return v;
  };

  const browser = async (name) => {
    const m = new Map(), b = { name, ws: memWorkspace(M, name), map: m, store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, has: new Map(), names: new Map(), last: null, read: new Set(), tab: null, running: false };
    if (sure) b.idb = fakeIndexedDB({ full: () => false });
    // (half of those begin with the record of before, in the store, and have pages with this one from some moment on, also in the
    //  middle of a sync: record-store.ts reads the other then)
    b.old = b.older = sure && !only.includes(name) && own() < 0.5;
    b.turn = Math.floor(own() * 14), b.due = false, b.dropped = new Set(), b.droppedAt = new Map(), b.missing = new Map(), b.unsure = false;
    return b;
  };
  const browsers = []; for (const n of names) browsers.push(await browser(n));

  // ---- what a person does
  // (another file at a name whose own is missing, `turned`, takes its place, as far as anybody can tell)
  const over = (b, p) => { const v = b.missing.get(p); if (v) root(v).either = true; };
  const put = async (b, p, text) => { over(b, p); const e = await b.ws.create("/" + p, { content: enc.encode(text) }); is(b, e, version(text)); };
  const remove = async (b, e) => { drop(b, e); return b.ws.remove(e.path); };
  // (one that comes back to a name it had: to the volume it may never have been away)
  const rename = async (b, e, to) => {
    const v = drop(b, e), had = b.names.get(e.ident) ?? new Map(), n = await b.ws.rename(e.path, to), back = had.get(to);
    if (back) root(back).either = true;
    over(b, to.slice(1));
    is(b, n, version(v.text, { either: v.either || !!back, from: v }));
    b.names.set(e.ident, had.set(e.path, v));
  };
  /** whether a change of `b`'s sync to what is at `p` may have been made or not, for all that this browser has written down */
  const doubt = (b, p) => { const j = b.last?.journal, was = j?.did.get(p); return !!was && (was.length > 1 || j.late.has(p)); };
  const edit = async (b, e, text) => {
    const was = drop(b, e);
    // (which version it was that they changed, nobody knows then: the volume's is kept beside it)
    if (doubt(b, e.path.slice(1))) was.either = true;
    const { entry } = await b.ws.write(e.path, enc.encode(text));
    is(b, entry, version(text));
  };
  const step = async (b) => {
    const { ws, name } = b, files = ws.files().filter((e) => e.path !== "/w"), what = random(), e = files.length ? pick(files) : null;
    const free = PATHS.filter((p) => !ws.entries.has("/" + p)), text = () => `text ${++texts} by ${name}`;
    const told = (x) => `${x.path.slice(1)}${x.remote ? "*" : ""} (${versionOf(b, x).text}, ${versionOf(b, x).n})`;
    if (what < 0.3 && free.length) {
      // (…with the contents another has, or had)
      const p = pick(free), l = [...new Set(versions.map((v) => v.text))].filter((t) => !t.startsWith("w ")), t = l.length && chance(0.4) ? pick(l) : text();
      await put(b, p, t);
      return say("made", `${name} makes ${p}: ${t}`);
    }
    if (what < 0.45 && e?.bytes) {
      const t = text();
      log.push(`${name} edits ${told(e)}: ${t}`);
      await edit(b, e, t);
      return say("edited", "");
    }
    if (what < 0.65 && e) { say(e.remote ? "deleted, only listed" : "deleted", `${name} deletes ${told(e)}`); await remove(b, e); return; }
    if (what < 0.75 && e && free.length) { const to = pick(free); say("renamed", `${name} renames ${told(e)} to ${to}`); return rename(b, e, "/" + to); }
    if (what < 0.87 && files.length > 1) {
      const over = pick(files.filter((x) => x !== e));
      say("renamed to one deleted", `${name} deletes ${told(over)}, and renames ${told(e)} to that`);
      await remove(b, over);
      return rename(b, e, over.path);
    }
    if (what < 0.9) {
      const t = ws.trash().filter((x) => x.kind === "file");
      if (!t.length) return;
      const x = pick(t), v = versionOf(b, x);
      v.either = true;
      const n = await ws.restore(x.path);
      is(b, n, version(v.text, { either: true }));
      return say("put back", `${name} puts ${n.path.slice(1)} back (${v.text})`);
    }
    if (what < 0.95 && e?.remote) {
      const v = versionOf(b, e);
      if (ws.install(e.ident, e.cloud, enc.encode(v.text))) { is(b, ws.entries.get(e.path), v); say("opened", `${name} opens ${e.path.slice(1)}`); }
      return;
    }
    if (e?.bytes && !b.running && b.tab) {
      b.running = true;
      const t = b.tab, gone = await Promise.race([t.sync.letGo(new Map([[e.path.slice(1), e.sha256]])), t.closed]);
      b.running = false;
      if (gone?.length) say("let go", `${name} lets go of ${gone}`);
    }
  };

  // ---- its syncs
  /** `b`'s tab is closed in the middle of a pull that was to write a file where the person had deleted one with just that text,
   *  which isn't sent yet: the next tab can't tell whether that was written and deleted then. Only there, and only then */
  const cut = (b, t) => {
    for (const v of b.dropped) {
      const p = b.droppedAt.get(v), w = t.got.get("/" + p);
      if (w && root(w) !== root(v) && w.text === v.text && !b.ws.entries.has("/" + p) && t.sync.journal.did.get(p)?.includes(M.shaOf(enc.encode(v.text)))) root(w).either = true;
    }
  };
  const wait = async (b, t) => {
    if (quiet || left <= 0) return;
    if (flying.length && chance(0.1)) await flying.shift()();
    if (chance(busy)) { left--; await step(chance(0.7) ? b : pick(browsers)); }
    if (chance(others) && depth < 1) { depth++; left--; const x = pick(browsers.filter((x) => x !== b)); if (chance(0.5)) await step(x); await sync(x); depth--; }
    if (b.due && own() < 0.1) { say("closed, and a newer page", `${b.name}'s older tab is closed`); b.tab = null; cut(b, t); t.close(); await new Promise(() => {}); }
    if (chance(closes)) { left--; say("closed", `${b.name}'s tab is closed`); b.tab = null; cut(b, t); t.close(); await new Promise(() => {}); }
  };
  const waits = (b, t, at, methods) => {
    for (const m of methods) {
      const f = at[m];
      at[m] = async (...args) => {
        if (t.held) return f(...args);
        await wait(b, t);
        t.held = true;
        let out;
        try { out = await f(...args); } finally { t.held = false; }
        await wait(b, t);
        return out;
      };
    }
    return at;
  };
  /** what `b` has deleted and not sent may come back, until a sync of a page with this record has come to its end */
  const doubted = (b) => { b.unsure = true; for (const v of b.dropped) root(v).back = true; };
  /** the record of before, as `b` has it now */
  const recordOf = (b) => { const text = [...b.map].find(([k]) => k.startsWith("sagebrush-cloud-folder:") && k.endsWith("]"))?.[1]; return text ? JSON.parse(text) : null; };
  /** from here on `b` has pages with the record of this version. Files that are missing then, by nobody's doing, aren't deleted */
  const turned = (b) => {
    b.due = b.older = false, b.unsure = true;
    const x = recordOf(b);
    if (!x || own() < 0.4) return;
    for (const [p, sha] of Object.entries(x.files)) {
      const e = b.ws.entries.get("/" + p), v = e?.bytes && e.sha256 === sha && trees.get(x.snapshot)?.get(p);
      if (v && root(v) === versionOf(b, e) && own() < 0.5) { b.ws.entries.delete("/" + p); b.missing.set(p, v); say("missing", `${b.name} has ${p} no more (${v.text}, ${v.n}), by nobody's doing`); }
    }
  };
  const open = async (b) => {
    if (b.tab) return b.tab;
    const got = new Map(), t = { got }, { ws } = b, sent = new Map();
    if (b.due) turned(b);
    // (now and then an older page again, for a while, once one of this version has synced)
    const sure = !!b.idb && !b.older && !(b.old && (b.again || (!b.unsure && own() < 0.6)));
    b.again = false;
    if (b.old && !b.older) say(sure ? "a newer page" : "an older page again", `${b.name} opens ${sure ? "a newer page" : "an older page again"}`);
    // (nor does an older page know what was sent by one of this version)
    if (b.old && !b.older && b.kind !== sure) doubted(b);
    b.kind = sure;
    // (of a file that its record has otherwise, or not at all, it can't say that nobody changed it here)
    if (b.old && !b.older && !sure) { const x = recordOf(b)?.files ?? {}; for (const e of b.ws.files()) if (x[e.path.slice(1)] !== e.sha256) versionOf(b, e).back = true; }
    // (and what such a page had brought as it was closed in the middle of a sync, no other can tell from what was made here)
    if (b.beside && sure) for (const e of b.ws.files()) { const v = versionOf(b, e); if (b.brought.has(v)) v.back = true; }
    if (!b.beside || sure) b.brought = new Set();
    b.beside = !!b.old && !b.older && !sure;
    t.closed = new Promise((r) => (t.close = r));
    const commit = async (...args) => {
      if (quiet || !chance(lost)) return base.commit(...args);
      const how = pick(["never", "answer", "answer", "later"]);
      say(`lost: ${how}`, `${b.name}'s push is lost: ${how}`);
      if (how === "answer") await base.commit(...args);
      if (how === "later") flying.push(() => base.commit(...args).then(() => log.push(`${b.name}'s push lands late`), () => {}));
      throw new CloudError(503, "unavailable", "no answer");
    };
    const client = waits(b, t, { ...base, commit }, ["head", "push", "commit", "read"]);
    // (what the sync writes is the version it has just read, or lists)
    const view = ws.view(), C = await ws.cloudFiles();
    const { create, write, contents } = view, { place, mark } = C;
    view.create = async (p, o) => { const e = await create(p, o); is(b, e, got.get(p)); b.brought?.add(root(got.get(p))); return e; };
    view.write = async (p, content, o) => { const r = await write(p, content, o); is(b, r.entry, got.get(p)); b.brought?.add(root(got.get(p))); return r; };
    view.contents = async (e) => { sent.set(e.path, versionOf(b, e)); return contents(e); };
    waits(b, t, view, ["stat", "list", "contents", "mkdir", "write", "create", "remove", "rename"]);
    // (sent, it is still the version it was, wherever it is by now)
    const marked = async (_ws, changes) => {
      const was = new Map(changes.map((c) => ws.all().find((e) => e.ident === c.was.id)).filter((e) => e?.remote).map((e) => [e.ident, versionOf(b, e)])), done = await mark(_ws, changes);
      for (const e of ws.all()) if (was.has(e.ident)) is(b, e, was.get(e.ident));
      return done;
    };
    const inner = waits(b, t, { ...C, place, mark: marked }, ["place", "mark", "unlist"]);
    view.cloudFiles = async () => inner;
    const files = myFilesFiles(view, { scope: vid, store: b.store });
    files.letGo = async (l) => l.map(({ path, sha, mark }) => { const e = ws.entries.get("/" + path), v = e && versionOf(b, e), is = ws.letGo("/" + path, sha, { vid, ...mark }); if (is) same(v, trees.get(mark.v).get(mark.at)); return is; });
    const repo = await VolumeSync.open(base, mockCore, vid, PASS), { edit, read, snapshot } = Object.fromEntries(["edit", "read", "snapshot"].map((k) => [k, repo[k].bind(repo)]));
    repo.snapshot = async (id, ...rest) => { const r = await snapshot(id, ...rest); if (!trees.has(id)) throw new Error("the test doesn't know the snapshot " + id); b.read.add(id); return r; };
    repo.read = async (snap, p, ...rest) => { const r = await read(snap, p, ...rest); got.set("/" + p, root(trees.get(snap.id).get(p))); return r; };
    repo.edit = async (from, changes, ...rest) => {
      if (most && changes.filter((c) => c.bytes !== null).length > most) throw new CoreError("TooLarge", "split");
      const tree = new Map(trees.get(from?.id ?? null));
      for (const c of changes) {
        const w = tree.get(c.path);
        if (c.bytes) tree.set(c.path, sent.get("/" + c.path));
        // (a file that is only listed: which one that name has now)
        else if (c.from !== undefined) {
          const at = trees.get(c.of ?? from.id).get(c.from), l = ws.all().filter((e) => e.cloud?.at === c.from && (!c.of || e.cloud.v === c.of) && versionOf(b, e).text === at.text), e = l.find((e) => e.path === "/" + c.path) ?? l[0];
          tree.set(c.path, e ? versionOf(b, e) : at);
        }
        else tree.delete(c.path);
        // (the same text as the volume had there: no other browser can see that it is another)
        const v = tree.get(c.path);
        if (v && w && root(w) !== root(v) && w.text === v.text) root(v).either = true;
        // (nor can this one, where it knew one with that text there before)
        if (w) for (const id of b.read) { const x = trees.get(id).get(c.path); if (x && root(x) !== root(w) && x.text === w.text) root(w).either = true; }
      }
      // (renamed, and the volume still has it under the name before too: that one's removal comes later. Deleted by another person
      //  at the one name and taken off at the other, it would be at neither, which nobody meant: it's kept, for a file
      //  that is back can be deleted again, and a text that is gone can't be had again.
      //  So it may only be `back`: it's never excused that it is gone)
      const has = new Set([...tree.values()].map(root));
      for (const v of has) for (let w = v.from; w; w = w.from) if (has.has(root(w))) v.back = true;
      const staged = await edit(from, changes, ...rest);
      log.push(`${b.name} sends ${changes.map((c) => `${c.path}${c.from !== undefined ? ` from ${c.from}` : c.bytes ? `=${dec.decode(c.bytes)} (${root(tree.get(c.path)).n})` : " gone"}`).join(", ")}`);
      trees.set(staged.snapshot, tree);
      return staged;
    };
    t.sync = new VolumeSync(files, { vid, client, repo, listOnly: only.includes(b.name), device: "dev-" + b.name, store: b.store, now: () => ++clock, ...(sure ? { record: (key) => new RecordStore(key, b.store, b.idb.page({})) } : {}) });
    b.last = t.sync;
    // (noted as agreed on before that is: which of the two a deletion elsewhere then means, nobody can say)
    const { journal } = t.sync, settle = journal.settle.bind(journal);
    journal.settle = (p, states, ...rest) => { const e = ws.entries.get("/" + p); if (states.length === 1 && e?.bytes && e.sha256 === states[0]) for (const id of b.read) { const w = trees.get(id).get(p), v = versionOf(b, e); if (w && root(w) !== v && w.text === v.text) v.either = true; } return settle(p, states, ...rest); };
    // (what a browser and the volume agree on at a path is one version from then on, once that is written down)
    const { record } = t.sync, keep = record.keep.bind(record);
    let agreed = [];
    record.keep = (x) => {
      const tree = trees.get(x?.snapshot ?? null);
      if (x?.snapshot) for (const [p, sha] of Object.entries(x.files)) {
        if (p in (x.unread ?? {})) continue; // (what the volume has there waits: here is still what was before, and not taken for that)
        const e = ws.entries.get("/" + p);
        if (e?.bytes && e.sha256 === sha && tree?.get(p) && (x.idents?.[p]?.[1] ?? e.ident) === e.ident) agreed.push([versionOf(b, e), tree.get(p)]);
      }
      const r = keep(x);
      if (!sure) { for (const [v, w] of agreed) same(v, w); agreed = []; }
      return r;
    };
    if (sure) { const flush = record.flush.bind(record); record.flush = async () => { const l = agreed; agreed = []; await flush(); for (const [v, w] of l) same(v, w); }; }
    return (b.tab = t);
  };
  const sync = async (b) => {
    if (b.running) return null;
    b.running = true;
    const t = await open(b), before = [...b.dropped], r = await Promise.race([t.sync.sync(), t.closed]);
    b.running = false;
    if (r?.state === "idle") { for (const v of before) b.dropped.delete(v); b.unsure = b.beside = false; if (b.kind && !b.older) for (const p of [...b.missing.keys()]) if (b.ws.entries.has("/" + p)) b.missing.delete(p); }
    if (r) log.push(`${b.name} synced: ${r.state} ${r.message ?? r.generation}: ${b.ws.files().map((e) => e.path.slice(1) + (e.remote ? "*" : "")).join(" ")}`);
    return r;
  };
  const fail = (what) => ({ what, seed, log, settings });

  /** a file deleted by a newer page, known everywhere, and put back elsewhere with the same text: an older page opened then leaves
   *  it there */
  const putBackThere = async (b) => {
    quiet = true;
    while (flying.length) await flying.shift()();
    const all = async () => { for (let i = 0; i < 3; i++) for (const x of browsers) await sync(x); }, other = browsers.find((x) => x !== b && !only.includes(x.name)) ?? browsers.find((x) => x !== b);
    b.unsure = true; // (none but newer pages until then)
    await all(); await all();
    const e = b.ws.files().find((x) => x.bytes && x.path !== "/w"), p = e?.path.slice(1), text = e && versionOf(b, e).text;
    let wrong = null;
    if (e) {
      await remove(b, e); await all();
      if (!other.ws.entries.has("/" + p) && !trees.get((await base.head()).snapshot).has(p)) {
        await put(other, p, text); await sync(other);
        say("put back beside an older page", `${other.name} makes ${p} again: ${text}; ${b.name} opens an older page again`);
        b.tab?.close(); b.tab = null; b.again = true;
        await sync(b);
        if (!trees.get((await base.head()).snapshot).has(p)) wrong = `an older page deleted ${p} ("${text}"), which was put back elsewhere`;
        b.tab?.close(); b.tab = null;
      }
    }
    b.unsure = false; quiet = false;
    return wrong;
  };

  quiet = false;
  for (let i = 0; i < 14; i++) {
    for (const b of browsers) if (b.old && !b.older && !b.due && !b.running && own() < 0.1) { const wrong = await putBackThere(b); if (wrong) return fail(wrong); }
    for (let n = Math.floor(random() * 4); n > 0; n--) await step(pick(browsers));
    for (const b of browsers) if (b.older && i >= b.turn) { if (b.due || own() < 0.5) { b.tab?.close(); b.tab = null; } b.due = true; }
    if (chance(many)) {
      // (nothing is lost of these)
      const b = pick(browsers), n = 1 + Math.floor(random() * 50);
      say("many others", `${b.name} sends w ${n} times`);
      const kept = log.length;
      quiet = true;
      for (let j = 0; j < n; j++) {
        const e = b.ws.entries.get("/w"), t = "w " + ++texts;
        if (e?.remote) await remove(b, e);
        if (e?.bytes) await edit(b, e, t); else await put(b, "w", t);
        await sync(b);
      }
      log.splice(kept, log.length - kept, ...log.slice(kept).filter((l) => !/w=w \d+ \(\d+\)$|: w gone$/.test(l) && !/ synced: idle/.test(l)));
      quiet = false;
    } else await sync(pick(browsers));
  }
  quiet = true;
  while (flying.length) await flying.shift()();
  for (let i = 0, last = -1; ; i++) {
    const l = [];
    for (const b of browsers) l.push(await sync(b));
    if (l.some((x) => x.state !== "idle" || x.name_taken || x.unread || x.lost)) return fail("at rest, a sync isn't in sync: " + JSON.stringify(l));
    if (l.every((x) => x.generation === last)) break;
    if (i > 10) return fail("the browsers never come to rest");
    last = l.at(-1).generation;
  }
  // (a browser that has never been here)
  const fresh = memWorkspace(M, "fresh"), store = new Map(), repo = await VolumeSync.open(base, mockCore, vid, PASS);
  const end = await new VolumeSync(myFilesFiles(fresh.view(), { scope: vid, store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) } }), { vid, client: base, repo, device: "dev-fresh", store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) } }).sync();
  if (end.state !== "idle") return fail("the volume can't be read: " + end.message);
  const live = Object.fromEntries(fresh.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)])), tree = trees.get((await base.head()).snapshot), show = (o) => JSON.stringify(Object.entries(o).sort());
  const inTree = Object.fromEntries([...tree].map(([p, v]) => [p, v.text]));
  if (show(inTree) !== show(live)) return fail(`the test has lost track: the volume has ${show(live)}, not ${show(inTree)}`);
  for (const b of browsers) {
    const here = Object.fromEntries(b.ws.files().map((e) => [e.path.slice(1), versionOf(b, e).text]));
    if (show(here) !== show(live)) return fail(`${b.name} has ${show(here)}, and the volume ${show(live)}`);
  }
  const all = new Set(Object.values(live));
  for (const v of versions) { const r = root(v); if (!r.gone && !r.either && !all.has(v.text)) return fail(`"${v.text}" (${v.n}) is gone, and nobody deleted it`); }
  for (const [p, v] of tree) { const r = root(v); if (r.gone && !r.either && !r.back) return fail(`"${v.text}" (${r.n}) is back as ${p}, though it was deleted, replaced or renamed`); }
  return null;
}

const first = Number(process.env.SEED ?? 26209), ROUNDS = Number(process.env.ROUNDS ?? 600), started = Date.now(), count = {}, bad = [], kinds = {};
for (let i = 0; i < ROUNDS; i++) {
  const r = await Promise.race([round(first + i, count).catch((e) => ({ what: e.stack, seed: first + i, log: [] })), new Promise((ok) => setTimeout(() => ok({ what: "it never ends", seed: first + i, log: round.log }), 30000).unref())]);
  if (!r) continue;
  bad.push(r);
  const kind = r.what.split("\n")[0].replace(/"(?:[^"\\]|\\.)*"/g, "…").replace(/ as .*?,/, ",").slice(0, 60);
  (kinds[kind] ??= []).push(r.seed);
}
console.log(`seeds from ${first}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${JSON.stringify(count)}`);
for (const [k, l] of Object.entries(kinds)) console.log(`  ${l.length} x ${k}: ${l.slice(0, 8)}`);
if (bad.length) { const r = bad.sort((a, b) => a.log.length - b.log.length)[0]; console.log(`FAIL ${bad.length} of ${ROUNDS} rounds. Seed ${r.seed}: ${r.what}\n${JSON.stringify(r.settings)}`); if (process.env.LOG) console.log(r.log.filter(Boolean).join("\n")); }
else console.log(`ok ${ROUNDS} rounds: what is deleted stays deleted, and nothing else goes`);
process.exit(bad.length ? 1 : 0);
