// test-sync-kept.mjs's cases, in the page.
import { Workspace, K, capture, readNotebooks, SyncOwner, IdbStore, openHistoryDb } from "./m.js";

const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tx = (db, store, mode, f) => new Promise((ok, no) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); });
const get = (db, store, key) => tx(db, store, "readonly", (s) => s.get(key));
const all = (db, store) => tx(db, store, "readonly", (s) => s.getAll());
const put = (db, store, v, key) => tx(db, store, "readwrite", (s) => { s.put(v, key); });
const until = async (f, ms = 4000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(30)) if (await f()) return true; return false; };

let n = 0;
/** A browser after its first visit: a Workspace with the notebook Sagebrush makes, as the page stores it. */
async function visit(name = "Welcome", mode = "python") {
  const opts = { name: "kept-" + ++n, mainName: "kept-main-" + n }, w = await Workspace.open(opts), ref = "nb" + n + "x";
  const doc = () => ({ name, mode, cells: structuredClone(window.CELLS[name]) });
  await put(w.main, "notebooks", { ...doc(), id: ref, rev: 1, updated: 1 });
  const h = await openHistoryDb();
  await put(h, "history", { nb: ref, time: "1" });
  await w.adopt("/", name, ".ipynb", { kind: "notebook", ref });
  return {
    w, ref, h, opts, doc,
    rec: () => get(w.main, "notebooks", ref),
    /** its record changed by `f`, as no save would (nobody told) */
    async change(f) { const r = await get(w.main, "notebooks", ref); f(r); await put(w.main, "notebooks", r); },
    /** what a namespace's first sync does: the look, `between`, then the list written */
    async pick(between) {
      const p = await K.pickKept(w);
      await between?.();
      await new Promise((ok, no) => { const t = w.ws.transaction(["meta", "ops"], "readwrite"); void K.keepPicked(t, p); t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
      return (await K.keptNow(w)).includes(ref);
    },
    creates: async () => (await all(w.ws, "ops")).filter((o) => o.ref === ref && o.op === "create").length,
    /** `f` with this workspace's notebooks unreadable */
    async unreadable(f) { const main = w.main; w.main = { transaction() { throw new Error("test: unreadable"); } }; try { return await f(); } finally { w.main = main; } },
  };
}

export async function run() {
  const out = [], ok = (c, what) => out.push([!!c, what]);
  const code = (r) => r.cells.find((c) => !c.type), md = (r) => r.cells.find((c) => c.type);

  // ---- what is kept
  for (const [name, mode] of [["Welcome", "python"], ["Sage", "sage"]]) ok(await (await visit(name, mode)).pick(), `${name} as made: kept`);
  {
    const v = await visit();
    await v.change((r) => { let k = 0; for (const c of r.cells) if (!c.type) Object.assign(c, { outputs: [], n: ++k }); });
    ok(await v.pick(), "with what the page's own first save adds (no outputs, each number its place): kept");
  }
  // ---- each thing that makes it the person's, alone, at the first sync and once kept
  const row = (v, base, doc) => put(v.w.main, "pendingHistory", { nb: v.ref, rev: 2, base, doc });
  const DIFFER = {
    "another text": (v) => v.change((r) => { code(r).code += " "; }),
    "a cell more": (v) => v.change((r) => { r.cells.push({ id: "z", code: "" }); }),
    "a cell of another type": (v) => v.change((r) => { md(r).type = "raw"; }),
    "another language": (v) => v.change((r) => { r.mode = "sage"; }),
    "an output": (v) => v.change((r) => { code(r).outputs = [{ type: "text", text: "1" }]; }),
    "outputs that aren't a list": (v) => v.change((r) => { code(r).outputs = {}; }),
    "a cell's own field": (v) => v.change((r) => { md(r).attachments = { "a.png": {} }; }),
    "a number that isn't its place": (v) => v.change((r) => { code(r).n = 7; }),
    "a number on a text cell": (v) => v.change((r) => { md(r).n = 1; }),
    "a field of its own": (v) => v.change((r) => { r.metadata = { title: "mine" }; }),
    "another title": (v) => v.change((r) => { r.name = "Mine"; }),
    "a version waiting that ends in another text": (v) => { const d = v.doc(); d.cells[1].code = "x"; return row(v, v.doc(), d); },
    "a version waiting that began with another text": (v) => { const d = v.doc(); d.cells[1].code = "x"; return row(v, d, v.doc()); },
    "a second version": (v) => put(v.h, "history", { nb: v.ref, time: "2" }),
    "no history": (v) => tx(v.h, "history", "readwrite", (s) => { s.delete([v.ref, "1"]); }),
  };
  for (const [what, f] of Object.entries(DIFFER)) {
    const a = await visit();
    await f(a);
    ok(!(await a.pick()), `${what}: not kept`);
    const b = await visit();
    const was = await b.pick();
    await f(b);
    ok(was && !(await b.pick()) && (await b.creates()) === 1, `${what}, once kept: let go when the next first sync looks, its create logged`);
  }
  {
    const v = await visit();
    await row(v, v.doc(), v.doc());
    ok(await v.pick(), "a version waiting of the same cells: kept");
  }
  // ---- the synced history: none before the first sync, its root after
  {
    const a = await visit(), b = await visit();
    await put(a.h, "history", { nb: a.ref + ":s1", time: "1" });
    ok(!(await a.pick()), "its contents synced here before (a reset since): not kept");
    const was = await b.pick();
    await put(b.h, "history", { nb: b.ref + ":s1", time: "1" });
    ok(was && (await b.pick()), "once kept, its synced history's root: still kept");
    await put(b.h, "history", { nb: b.ref + ":s1", time: "2" });
    ok(!(await b.pick()), "a second synced version: let go");
  }
  // ---- what was done to it
  {
    const v = await visit();
    await v.w.rename("/Welcome.ipynb", "/Else.ipynb");
    ok(!(await v.pick()), "renamed: not kept");
    await v.w.rename("/Else.ipynb", "/Welcome.ipynb");
    await v.change((r) => { r.name = "Welcome"; });
    ok(!(await v.pick()), "renamed and back: not kept");
  }
  {
    const v = await visit();
    const kept = await v.pick(async () => { await v.w.rename("/Welcome.ipynb", "/Else.ipynb"); await v.w.rename("/Else.ipynb", "/Welcome.ipynb"); });
    ok(!kept, "renamed and back between the look and the list: not kept");
  }
  // ---- another account of this browser's
  {
    const a = await visit(), b = await visit();
    await put(a.w.ws, "meta", 0, "sync:other:main:scanned");
    ok(!(await a.pick()), "another account synced here before: it may be there, not kept");
    const was = await b.pick();
    await put(b.w.ws, "meta", 0, "sync:other:main:scanned");
    ok(was && (await b.pick()), "one kept then: still kept for the next account");
  }
  // ---- unreadable at the first sync: adopted, and sync goes on
  for (const known of [false, true]) {
    const v = await visit(), ns = "n:" + n;
    if (known) await v.pick();
    const r = await v.unreadable(() => capture(v.w, ns)).then(() => "went on", (e) => "ended: " + e);
    const journal = (await all(v.w.ws, "adoptJournal")).some((j) => J(j).includes(v.ref)), ops = await v.creates();
    ok(r === "went on" && !(await K.keptNow(v.w)).length && journal && ops === (known ? 1 : 0), `${known ? "kept, then " : ""}unreadable at a first sync: it goes on, and uploads it (${r}, in the journal ${journal}, creates ${ops})`);
  }
  {
    const v = await visit(), ns = "n:" + n, release = v.w.releaseKept;
    await v.pick();
    await v.change((r) => { code(r).code = "1"; });
    v.w.releaseKept = async () => { throw new Error("test: busy"); };
    const r = await capture(v.w, ns).then(() => "went on", (e) => "ended: " + e);
    const still = (await K.keptNow(v.w)).length;
    v.w.releaseKept = release;
    const off = K.watchKept(v.w, () => {}, () => {});
    ok(r === "went on" && still === 1 && (await until(async () => (await v.creates()) === 1)), `kept, changed, and its release failing: a first sync goes on, and the watch lets it go (${r}, listed ${still}, creates ${await v.creates()})`);
    off();
  }

  // ---- the watch: in every tab (here, Workspaces of one database), once whoever sees it first
  const tabs = async (v, k) => { const l = [v.w]; while (l.length < k) l.push(await Workspace.open(v.opts)); return l; };
  const save = async (w, v, text) => { const s = new IdbStore(w.main, v.ref), d = await s.load?.() ?? (await v.rec()); const doc = structuredClone(d); code(doc).code = text; return s.save({ ...doc, baseRev: d.rev }); };
  {
    const v = await visit(), ws = await tabs(v, 4), told = ws.map(() => 0);
    // (watching before there is a list, as a tab open before sync was turned on)
    const off = ws.map((w, i) => K.watchKept(w, () => { told[i]++; }, () => {}));
    await sleep(200);
    await v.pick();
    K.tellKept(v.w);
    await sleep(300);
    ok((await K.keptNow(v.w)).length === 1 && (await v.creates()) === 0, "four tabs watch it, unchanged: still kept");
    await save(ws[2], v, "edited = 1");
    ok(await until(async () => told.every((x) => x === 1)), `changed in one: each tab is told once (${told})`);
    await save(ws[1], v, "edited = 2");
    await sleep(300);
    ok((await v.creates()) === 1 && !(await K.keptNow(v.w)).length, `and its create is logged once (${await v.creates()})`);
    off.forEach((f) => f());
  }
  {
    const v = await visit();
    await v.pick();
    await v.change((r) => { code(r).code = "while = 0"; });
    const off = K.watchKept(v.w, () => {}, () => {});
    ok(await until(async () => (await v.creates()) === 1), "changed while nothing watched: found when a watch starts");
    off();
  }
  {
    const v = await visit();
    await v.pick();
    const off = K.watchKept(v.w, () => {}, () => {});
    await sleep(200);
    await v.change((r) => { code(r).code = "unheard = 1"; });
    K.tellKept(v.w);
    ok(await until(async () => (await v.creates()) === 1), "a change no save told of: found at the next connection");
    off();
  }
  // ---- failures while it is watched: never "Synced" over an edit that waits
  {
    const v = await visit();
    await v.pick();
    const off = K.watchKept(v.w, () => {}, () => {});
    await sleep(200);
    const real = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-history") throw new Error("test: unreadable"); return real.call(this, name, ...a); };
    await save(v.w, v, "edited = 1");
    const up = await until(async () => (await v.creates()) === 1);
    IDBFactory.prototype.open = real;
    ok(up, "edited, and its history can't be read: its create is logged all the same");
    off();
  }
  {
    const v = await visit(), release = v.w.releaseKept.bind(v.w);
    await v.pick();
    let k = 0;
    v.w.releaseKept = async (r) => { if (++k === 1) throw new Error("test: busy"); return release(r); };
    // (through the owner, as a page has it: its line's count)
    await put(v.w.ws, "meta", { ns: "h:1" }, "sync:current");
    const o = SyncOwner.of(v.w, { fetch: async () => { throw new Error("offline"); }, origin: location.origin }).start();
    await until(() => o.view().s.state === "off" && o.leaseNs === "h:1");
    const before = o.view().s.unsent ?? 0;
    await save(v.w, v, "edited = 1");
    ok(await until(() => o.view().s.unsent === 1), `edited, and its create can't be logged: counted as not sent (${before}, then ${o.view().s.unsent})`);
    ok(await until(async () => (await v.creates()) === 1, 8000) && k === 2, `tried again shortly, and logged (${k} tries)`);
    ok(await until(() => o.stuck === 0), "and no longer counted apart");
    o.destroy();
  }
  // ---- the panel's count of notebooks whose edits wait
  {
    const nb = await readNotebooks({ view: () => ({ s: { state: "offline" } }), stoppedDocs: () => [], keptDocs: async () => ["a"] }, async () => ({ ids: ["a", "b"], over: false }));
    ok(nb?.waiting === 1, `offline, a kept notebook isn't one whose edits wait (${J(nb)})`);
  }
  return out;
}
