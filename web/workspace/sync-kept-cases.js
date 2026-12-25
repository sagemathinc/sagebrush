// test-sync-kept.mjs's cases, in the page.
import { Workspace, K, S, ADOPT, R, capture, readNotebooks, SyncOwner, wireOf, SyncIndex, reduce, applyView, VIEW_STORES, capNow, DocSync, IdbStore, openHistoryDb } from "./m.js";

const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tx = (db, store, mode, f) => new Promise((ok, no) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); });
const get = (db, store, key) => tx(db, store, "readonly", (s) => s.get(key));
const all = (db, store) => tx(db, store, "readonly", (s) => s.getAll());
const put = (db, store, v, key) => tx(db, store, "readwrite", (s) => { s.put(v, key); });
const until = async (f, ms = 4000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(30)) if (await f()) return true; return false; };

let n = 0;
/** A browser after its first visit: a Workspace with the notebook Sagebrush makes, as the page stores it. */
async function visit(name = "Welcome", mode = "python") {
  const opts = { name: "kept-" + ++n, mainName: "kept-main-" + n }, w = await Workspace.open(opts), ref = crypto.randomUUID();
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
    "no title": (v) => v.change((r) => { delete r.name; }),
    "a text cell with no id": (v) => v.change((r) => { delete md(r).id; }),
    "a code cell with no id": (v) => v.change((r) => { delete code(r).id; }),
    "two cells of one id": (v) => v.change((r) => { r.cells[1].id = r.cells[0].id; }),
    "a cell with no text": (v) => v.change((r) => { delete code(r).code; }),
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
  // ---- sync's own names: `Welcome (2)`, then `(3)`, the page's retitle after either still to come or cut short
  for (const [title, at] of [["Welcome", 2], ["Welcome", 3], ["Welcome (2)", 3], ["Welcome (3)", 3]]) {
    const v = await visit(), to = `/Welcome (${at}).ipynb`;
    await v.pick();
    const e = await v.w.stat("/Welcome.ipynb");
    await tx(v.w.ws, "entries", "readwrite", (st) => { st.delete(e.path); st.put({ ...e, path: to, nkey: "/\u0000" + to.slice(1), renamed: { from: at === 3 ? "/Welcome (2).ipynb" : e.path, to } }); });
    await v.change((r) => { r.name = title; });
    const off = K.watchKept(v.w, () => {}, () => {});
    await sleep(250);
    ok((await K.keptNow(v.w)).length === 1 && (await v.creates()) === 0, `named ${to} by sync, its title still "${title}": kept`);
    off();
  }
  // ---- the look at the ops ends, however many are logged meanwhile
  {
    const v = await visit(), page = v.w.opsPage.bind(v.w);
    await v.w.mkdir("/F0");
    let k = 0;
    v.w.opsPage = async (...a) => { if (k < 60) { await v.w.rename(`/F${k}`, `/F${k + 1}`); k++; } return page(...a); };
    const kept = await v.pick();
    ok(kept && k <= 2, `a folder renamed before each page of ops read: kept, after ${k} pages`);
    const b = await visit(), pb = b.w.opsPage.bind(b.w);
    b.w.opsPage = async (...a) => { const l = await pb(...a); await b.w.rename("/Welcome.ipynb", "/Else.ipynb"); await b.w.rename("/Else.ipynb", "/Welcome.ipynb"); b.w.opsPage = pb; return l; };
    ok(!(await b.pick()), "renamed and back during that look: not kept");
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
  // (its root made by the page's own first save, after sync was turned on and before this look)
  {
    const at = (c, i = 0) => String(i).padStart(11, "0") + "_" + c, C = "c".repeat(16), D = "d".repeat(16);
    const in1 = (v, f) => new Promise((yes, no) => { const t = v.h.transaction("history", "readwrite"); void f(t.objectStore("history")).catch(no); t.oncomplete = yes; t.onerror = t.onabort = () => no(t.error); });
    const save = (v, i, start) => in1(v, (st) => R.t1Write(st, v.ref, { row: { nb: v.ref + ":s1", time: at(C, i), env: {} }, start }));
    const began = async () => { const v = await visit(); await save(v, 1, { n: 1, client: C }); return v; };
    ok(await (await began()).pick(), "its synced history begun by its first save, nothing sent: kept");
    const SENT = {
      "a client claimed": (v, st) => R.recordClaim(st, v.ref, { gen: 1, client: C, epoch: 1, fgen: 1 }),
      "a claim since dropped": (v, st) => R.recordClaim(st, v.ref, { gen: 1, client: C, epoch: null, fgen: 1 }),
      "a second client": (v, st) => R.rotate(st, v.ref, D),
      "a page of the account's pulled": (v, st) => R.applyPage(st, v.ref, { expect: null, next: { epoch: 1, after: 1, chain: "" }, rows: [], start: { client: C } }),
    };
    for (const [what, f] of Object.entries(SENT)) {
      const v = await began();
      await in1(v, (st) => f(v, st));
      ok(!(await v.pick()), `its synced history begun, ${what}: not kept`);
    }
    const v = await began();
    await save(v, 2);
    ok(!(await v.pick()), "its synced history begun, a second version in it: not kept");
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
  // ---- an older build's tab: its Workspace leaves the list alone and logs its ops as ever.  What this browser logs goes
  // up as it does (wireOf), after an account's own ops, and the shared reducer puts it there
  {
    const TRASHED = "/Trash/Welcome.ipynb", HOME = "/Welcome.ipynb";
    const older = async (v) => { const o = await Workspace.open(v.opts); o.unkeep = async () => {}; return o; };
    const mine = async (v) => { const l = await v.w.list("/", { recursive: true }), t = await v.w.list("/Trash", { recursive: true }).catch(() => []); return [...l, ...t].find((e) => e.ref === v.ref); };
    /** the account after this browser's ops from `from` on: its index, and the ops from the notebook's create on that it passed over */
    const account = async (v, from) => {
      const ix = new SyncIndex(), over = [];
      let seq = 0, made = false;
      for (const o of await all(v.w.ws, "ops")) {
        const op = o.seq > from && o.origin !== "server" ? wireOf(o, seq + 1) : null;
        if (!op) continue;
        const r = reduce(ix, { ...op, seq: ++seq, device: "a".repeat(16) });
        if (o.ref === v.ref && o.op === "create") made = true;
        if (made && r.skipped) over.push(`${op.op} ${op.path}: ${r.skipped}`);
      }
      return { at: ix.byId.get(v.ref), paths: [...ix.byId.values()].map((e) => e.path).sort(), over };
    };
    const other = (o, p) => o.create(p, { content: { mode: "python", cells: [{ id: "o", code: "other = 1" }] } });
    // (each: what the older tab does; then where it is here (`here`) and in the account (`at`; none: still kept) once this
    // build has looked, and, with `then`, both after what this build's page does next: `end`, and `kept` if it still is)
    const toD = async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); }, IN = "/D/Welcome.ipynb", edit = (v) => v.change((r) => { code(r).code = "1"; });
    const CASES = {
      "put in Trash": { old: (o) => o.remove(HOME), here: TRASHED },
      "put in Trash, then restored here": { old: (o) => o.remove(HOME), here: TRASHED, then: (w) => w.restore(TRASHED), end: HOME, kept: true },
      "put in Trash, then deleted for good here": { old: (o) => o.remove(HOME), here: TRASHED, then: (w) => w.forget(TRASHED), paths: [] },
      "put in Trash and restored there, then edited": { old: async (o, v) => { await o.remove(HOME); await o.restore(TRASHED); await edit(v); }, at: HOME },
      "put in Trash, another put at its name, then restored here": { old: async (o) => { await o.remove(HOME); await other(o, HOME); }, here: TRASHED, then: (w) => w.restore(TRASHED), end: "/Welcome (2).ipynb", paths: ["/Welcome (2).ipynb", HOME] },
      "put in Trash and edited, then restored here": { old: async (o, v) => { await o.remove(HOME); await edit(v); }, here: TRASHED, then: (w) => w.restore(TRASHED), end: HOME, paths: [HOME] },
      "moved into a folder": { old: toD, at: IN, paths: ["/D", IN] },
      "in a folder, put in Trash from it, then restored here": { old: async (o) => { await toD(o); await o.remove(IN); }, here: TRASHED, then: (w) => w.restore(TRASHED), end: IN, paths: ["/D", IN] },
      "in a folder, put in Trash from it, then the folder too": { old: async (o) => { await toD(o); await o.remove(IN); await o.remove("/D"); }, here: TRASHED },
      "in a folder, put in Trash from it, the folder deleted for good": { old: async (o) => { await toD(o); await o.remove(IN); await o.remove("/D"); await o.forget("/Trash/D"); }, here: TRASHED },
      "in a folder put in Trash, the folder then restored here": { old: async (o) => { await toD(o); await o.remove("/D"); }, here: "/Trash/D/Welcome.ipynb", then: (w) => w.restore("/Trash/D"), end: IN, paths: ["/D", IN] },
      "in a folder put in Trash, and Trash then emptied here": { old: async (o) => { await toD(o); await o.remove("/D"); }, here: "/Trash/D/Welcome.ipynb", then: (w) => w.emptyTrash(), paths: [] },
      "in a folder put in Trash, and restored there": { old: async (o) => { await toD(o); await o.remove("/D"); await o.restore("/Trash/D"); }, at: IN, paths: ["/D", IN] },
      "put in Trash, restored, renamed": { old: async (o) => { await o.remove(HOME); await o.restore(TRASHED); await o.rename(HOME, "/Mine.ipynb"); }, at: "/Mine.ipynb" },
      "renamed and left as it was": { old: (o) => o.rename(HOME, "/Mine.ipynb"), at: "/Mine.ipynb" },
      "renamed to a name sync might give it": { old: (o) => o.rename(HOME, "/Welcome (5).ipynb"), at: "/Welcome (5).ipynb" },
      "deleted for good": { old: async (o) => { await o.remove(HOME); await o.forget(TRASHED); }, paths: [] },
    };
    for (const [what, c] of Object.entries(CASES)) for (const open of [true, false]) {
      const v = await visit(), o = await older(v);
      await v.pick();
      const from = (await all(v.w.ws, "ops")).at(-1).seq;
      let off = () => {};
      // (this build's tab open all along, or opened after)
      if (open) {
        off = K.watchKept(v.w, () => {}, () => {});
        await sleep(100);
        // (a person's own pace: each step looked at before the next)
        for (const m of ["mkdir", "rename", "remove", "restore", "forget"]) { const f = o[m].bind(o); o[m] = async (...a) => { const e = await f(...a); await sleep(100); return e; }; }
      }
      await c.old(o, v);
      await sleep(50);
      // (a change made to the record by no save: looked at again as at a connection; an op needs nothing more)
      if (open && what.includes("edited")) K.tellKept(v.w);
      if (!open) off = K.watchKept(v.w, () => {}, () => {});
      const when = open ? "with this build's tab open" : "found by this build's tab later";
      /** The account and this browser agree: in the account where it is here, or still kept and nothing of it there. */
      const agree = async (path, still, paths) => {
        let a, h, kept;
        const fine = await until(async () => {
          a = await account(v, from); h = await mine(v); kept = (await K.keptNow(v.w)).length === 1;
          return h?.path === path && (still === undefined ? kept || !path || !!a.at : kept === still) && a.at?.path === (kept ? undefined : path) && !a.over.length && (!paths || J(a.paths) === J([...paths].sort()));
        }, 1500);
        return [fine, J({ at: a.at?.path, here: h?.path, kept, over: a.over, paths: a.paths })];
      };
      // (with this build's tab open it is let go at its first move out of Trash, and the account follows what comes after)
      const [same, how] = await agree(c.at ?? c.here, open ? undefined : !!c.here, c.then ? undefined : c.paths);
      ok(same, `older tab, ${what} (${when}): ${c.here ? "in Trash here, and the account told nothing of it alone" : "in the account as here"} (${how})`);
      if (c.then) {
        await c.then(v.w);
        const [then, how2] = await agree(c.end, !!c.kept, c.paths);
        ok(then, `older tab, ${what} (${when}), after it: ${c.kept ? "still kept" : "in the account as here"} (${how2})`);
      }
      if (c.kept) {
        await edit(v);
        K.tellKept(v.w);
        const [then, how3] = await agree(HOME, false);
        ok(then, `older tab, ${what} (${when}), and edited: in the account (${how3})`);
      }
      off();
      o.close();
    }
    {
      const v = await visit(), o = await older(v);
      await v.pick();
      await o.remove(HOME);
      await o.restore(TRASHED);
      const off = K.watchKept(v.w, () => {}, () => {});
      await sleep(300);
      ok((await K.keptNow(v.w)).length === 1 && (await v.creates()) === 0, "older tab, put in Trash and restored there, unchanged: as it was made, so still kept");
      off();
      o.close();
    }
    // (this build's page acting on one in Trash before any look let it go)
    for (const [what, f, end] of [["restored", (w) => w.restore(TRASHED), HOME], ["renamed", async (w) => { await w.restore(TRASHED); await w.rename(HOME, "/Mine.ipynb"); }, "/Mine.ipynb"], ["deleted for good", (w) => w.forget(TRASHED), undefined], ["Trash emptied", (w) => w.emptyTrash(), undefined]]) {
      const v = await visit(), o = await older(v);
      await v.pick();
      const from = (await all(v.w.ws, "ops")).at(-1).seq;
      await o.remove(HOME);
      await f(v.w);
      const off = K.watchKept(v.w, () => {}, () => {}), stays = end === HOME;
      await until(async () => (await K.keptNow(v.w)).length === (stays ? 1 : 0));
      off();
      const a = await account(v, from);
      ok((await K.keptNow(v.w)).length === (stays ? 1 : 0) && a.at?.path === (stays ? undefined : end) && (await mine(v))?.path === end && !a.over.length, `older tab, put in Trash; ${what} here before it was looked at: ${stays ? "still kept" : "the same in the account"} (${J({ at: a.at?.path, over: a.over })})`);
      o.close();
    }
    // (sync's view, before a look: one an older tab moved stays where it was put)
    for (const [what, f, at] of [["moved into a folder", async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); }, "/D/Welcome.ipynb"], ["in a folder put in Trash", async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); await o.remove("/D"); }, "/Trash/D/Welcome.ipynb"], ["renamed", (o) => o.rename(HOME, "/Welcome (5).ipynb"), "/Welcome (5).ipynb"]]) {
      const v = await visit(), o = await older(v), cap = await capNow(v.w), empty = { byId: async () => undefined, gone: async () => undefined, folder: async () => [] };
      await v.pick();
      await f(o);
      // (its ops gone up and passed over, as an older holder's are)
      await put(v.w.ws, "meta", 1e6, "sync:n:1:scanned");
      await new Promise((yes, no) => { const t = v.w.ws.transaction([...new Set([...VIEW_STORES, "syncIndex", "meta"])], "readwrite"); applyView({ w: v.w, tx: t, ns: "n:1", store: empty, cap }, [v.ref]).catch((e) => { no(e); t.abort(); }); t.oncomplete = yes; t.onerror = t.onabort = () => no(t.error); });
      ok((await mine(v))?.path === at, `older tab, ${what}: sync's view leaves it there (${(await mine(v))?.path})`);
      o.close();
    }
  }

  // ---- an older build's tab touching it while a journal is made, the first sync's or a rebuild's (its own ops replayed, and
  // those already sent whose records are replaced): the account never lists one still kept, whose contents wouldn't come
  {
    const HOME = "/Welcome.ipynb", TRASHED = "/Trash/Welcome.ipynb";
    const older = async (v) => { const o = await Workspace.open(v.opts); o.unkeep = async () => {}; return o; };
    const ref1 = async (v) => { const l = await v.w.list("/", { recursive: true }), t = await v.w.list("/Trash", { recursive: true }).catch(() => []); return [...l, ...t].find((e) => e.ref === v.ref)?.path; };
    /** Sync on for `v`, by hand: `up()` sends all there is to an account (the shared reducer), and its echoes come back. */
    const account = async (v) => {
      // (the history is one for all these browsers: what the cases before left in it reads as an older build's sync)
      await tx(v.h, "history", "readwrite", (s) => { s.clear(); s.put({ nb: v.ref, time: "1" }); });
      const ns = "a".repeat(32) + ":1:" + v.w.device, ob = new S.Outbox(v.w, await S.switchTo(v.w, ns)), ix = new SyncIndex(), log = [], over = [];
      const up = async () => {
        for (let k = 0; k < 40; k++) {
          const d = await ob.drainJournal();
          if (!d.more) await ob.scan();
          const recs = await ob.records();
          if (!recs.length && !d.more) return;
          const ops = recs.map((r, i) => ({ ...r.op, seq: log.length + i + 1, device: v.w.device }));
          for (const op of ops) {
            const had = ix.byId.has(op.ref), r = reduce(ix, op);
            if (op.ref === v.ref && r.skipped && had && op.op !== "create") over.push(`${op.op}: ${r.skipped}`);
          }
          log.push(...ops);
          await S.applyConfirmed(v.w, ns, ops);
          for (const r of recs) await ob.confirmed([r.dseq]);
        }
        throw new Error("still sending");
      };
      /** A rebuild, the server having decided every record made. */
      const rebuild = async () => {
        await new Promise((yes, no) => { const t = v.w.ws.transaction("meta", "readwrite"); void S.obligate(t.objectStore("meta"), ns, "refused").catch(no); t.oncomplete = yes; t.onerror = () => no(t.error); });
        while (await S.cleanStep(v.w, ns));
        const next = (await ob.status()).nextDseq, p = await S.stage(v.w, ns, next);
        if (typeof p !== "object") throw new Error("stage: " + p);
        await S.applyOps(v.w, ns, log, { prefix: S.genPrefix(ns, p.gen), cursorAt: `sync:${ns}:pass:cursor` });
        await S.logDone(v.w, ns, (await S.passOf(v.w, ns)).gen);
        while (!(await S.captureStep(v.w, ns, p.gen)));
        const d = await S.rebuildDone(v.w, ns, p.gen);
        if (d !== "committed") throw new Error("rebuild: " + d);
        while (!(await S.viewStep(v.w, ns, p.gen)).done);
        while (!(await S.retireStep(v.w, ns, p.gen)));
        await S.rebuiltAcked(v.w, ns, p.gen, next - 1);
      };
      return { ns, ob, ix, over, up, rebuild };
    };
    const change = (v) => v.change((r) => { code(r).code = "1"; });
    /** When the older tab's `act` comes: in the first sync, the tree walked and its log not yet closed; or before a rebuild, its op
     * past the last scan, or scanned and sent. */
    const WHEN = {
      "during the first sync": async (v, a, act) => { ADOPT.before = async (s) => { if (s === "close") await act(); }; try { await capture(v.w, a.ns); } finally { ADOPT.before = null; } },
      "before a rebuild": async (v, a, act) => { await capture(v.w, a.ns); await a.up(); await v.w.create("/b.txt", { content: "b" }); await a.ob.scan(); await act(); await a.rebuild(); },
      "before a rebuild, its op sent": async (v, a, act) => { await capture(v.w, a.ns); await a.up(); await v.w.create("/b.txt", { content: "b" }); await act(); await a.ob.scan(); await a.rebuild(); },
    };
    const THEN = { "restored": [(w) => w.restore(TRASHED), HOME], "Trash emptied": [(w) => w.emptyTrash(), undefined] };
    for (const [when, during] of Object.entries(WHEN)) for (const edited of [false, true]) for (const [then, [f, end]] of Object.entries(THEN)) {
      const v = await visit(), o = await older(v), a = await account(v), what = `older tab, put in Trash ${when}${edited ? ", and edited" : ""}`;
      await v.w.create("/a.txt", { content: "a" });
      await during(v, a, async () => { await o.remove(HOME); if (edited) await change(v); });
      const off = K.watchKept(v.w, () => {}, () => {});
      const state = async () => { await a.up(); const kept = (await K.keptNow(v.w)).length === 1, there = a.ix.byId.get(v.ref)?.path, at = await ref1(v); return { fine: (there === undefined ? kept || at === undefined : !kept && there === at) && !a.over.length, kept, there, at, over: a.over }; };
      await sleep(150);
      let s = await state();
      ok(s.fine && s.at === TRASHED && a.ix.at("/a.txt"), `${what}: the account lists it only if its contents go too (${J(s)})`);
      await f(v.w);
      K.tellKept(v.w);
      await until(async () => { s = await state(); return s.fine && s.at === end && s.there === (edited ? end : undefined); }, 1500);
      ok(s.fine && s.at === end && s.there === (edited ? end : undefined), `${what}, then ${then} here: ${end && edited ? "in the account, its contents too" : end ? "still kept, the account told nothing" : "gone, and not in the account"} (${J(s)})`);
      off();
      o.close();
    }
    // (moved there, then let go before the replay reads that move: listed once, where it is)
    {
      const v = await visit(), o = await older(v), a = await account(v);
      ADOPT.before = async (s) => { if (s === "close") await o.rename(HOME, "/Mine.ipynb"); if (s === "replay") await v.w.releaseKept(v.ref); };
      try { await capture(v.w, a.ns); } finally { ADOPT.before = null; }
      await a.up();
      ok(!(await K.keptNow(v.w)).length && a.ix.byId.get(v.ref)?.path === "/Mine.ipynb" && a.ix.byId.size === 1 && !a.over.length, `older tab, moved during the first sync, and let go before the replay: in the account there, once (${J([...a.ix.byId.values()].map((e) => e.path))})`);
      o.close();
    }
    // (an older build's tab finished the first sync itself, and put it in the journal: the account has it, so its contents go)
    {
      const v = await visit(), o = await older(v), a = await account(v), got = [];
      const held = async () => new Promise((yes, no) => { const t = v.w.ws.transaction(K.KEPT_OUT ?? "meta"); (K.keptOut ? K.keptOut(t, a.ns) : K.keptIn(t.objectStore("meta"))).then((s) => yes([...s].length), no); });
      ADOPT.before = async (s) => { if (s === "close") { await o.remove(HOME); await put(v.w.ws, "meta", [], "firstVisit:kept"); } };
      try { await capture(v.w, a.ns); } finally { ADOPT.before = null; }
      await put(v.w.ws, "meta", [v.ref], "firstVisit:kept");
      got.push(await held());
      while ((await a.ob.drainJournal()).more);
      got.push(await held());
      await a.up();
      got.push(await held());
      ok(J(got) === "[0,0,0]" && a.ix.byId.get(v.ref)?.path === TRASHED, `an older tab's own capture listed it: its contents aren't held back, from the journal, the outbox or the index on (${J(got)})`);
      await o.restore(TRASHED);
      await v.w.create("/b.txt", { content: "b" });
      await a.ob.scan();
      await a.rebuild();
      await a.up();
      ok(a.ix.byId.get(v.ref)?.path === HOME && !a.over.length, `and a rebuild keeps what was done to it (${a.ix.byId.get(v.ref)?.path})`);
      o.close();
    }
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
  // ---- the list unread for a moment, as a notebook's contents are to be sent: asked again, the sender never stopped
  for (const how of ["by itself", "at the next connection"]) {
    const v = await visit(), C = "c".repeat(16), asked = [], ws = v.w.ws;
    await new Promise((yes, no) => { const t = v.h.transaction("history", "readwrite"); void R.t1Write(t.objectStore("history"), v.ref, { row: { nb: v.ref + ":s1", time: "00000000001_" + C, env: {} }, start: { n: 1, client: C } }).catch(no); t.oncomplete = yes; t.onerror = t.onabort = () => no(t.error); });
    const d = new DocSync({ retryMs: how === "by itself" ? 300 : 60_000 });
    let req = 0;
    const link = { owner: "o", reserve: () => ++req, kept: async (id) => (await K.keptNow(v.w)).includes(id), ask: async (_r, m) => { asked.push(m.t); return m.t === "pull" ? { t: "error", code: "unknown_doc" } : { t: "error", code: "readonly" }; } };
    v.w.ws = { name: ws.name, transaction(...a) { const t = ws.transaction(...a); t.abort(); return t; } };
    d.link = link;
    d.kick(v.ref);
    await d.idle();
    v.w.ws = ws;
    const first = asked.length, stopped = d.stopped.get(v.ref)?.code;
    if (how !== "by itself") { d.disconnected(); d.link = link; d.conn++; d.held.clear(); d.kick(v.ref); }
    ok((await until(() => asked.includes("doc_claim"), 3000)) && first === 0 && !stopped && !d.stopped.size, `the kept list unread once: nothing sent then, and sent later, ${how} (${J({ first, stopped, asked })})`);
    d.disconnected();
  }
  // ---- another device's change to one not started here: its pull still owed after a list unread, or an answer that passes
  for (const why of ["the list unread", "the pull refused for a moment", "kept, then let go"]) for (const how of ["by itself", "at the next connection"]) {
    const v = await visit(), asked = [], d = new DocSync({ retryMs: how === "by itself" ? 300 : 60_000 });
    let req = 0, bad = true;
    const link = {
      owner: "o", reserve: () => ++req,
      kept: async () => { if (bad && why === "the list unread") throw new Error("test: unread"); return bad && why === "kept, then let go"; },
      ask: async (_r, m) => { if (m.doc === v.ref) asked.push(m.t); return { t: "error", code: bad ? "busy" : "unknown_doc" }; },
    };
    await d.connected(link);
    d.changed({ owner: "o", doc: v.ref });
    await d.idle();
    const first = asked.length;
    bad = false;
    if (how !== "by itself") { d.disconnected(); await d.connected(link); } else if (why === "kept, then let go") d.kick(v.ref);
    const again = await until(() => asked.length > first, 2000);
    await d.idle();
    d.kick(v.ref);
    await d.idle();
    ok(again && first === (why === "the pull refused for a moment" ? 1 : 0) && asked.length === first + 1 && asked.every((t) => t === "pull"), `changed elsewhere, not started here, ${why}: pulled later, ${how}, once (${J(asked)})`);
    d.disconnected();
    if (how !== "by itself") {
      bad = true;
      await d.connected(link);
      d.changed({ owner: "o", doc: v.ref });
      await d.idle();
      d.disconnected();
      const n = asked.length;
      bad = false;
      await d.connected({ ...link, owner: "p" });
      await d.idle();
      ok(asked.length === n, `and another account isn't asked for it, ${why} (${J(asked.slice(n))})`);
      d.disconnected();
    }
  }
  // ---- a browser without BroadcastChannel: sync's owner starts, and this tab's own watch works
  {
    const B = globalThis.BroadcastChannel;
    const v = await visit();
    await v.pick();
    let o, how = "";
    globalThis.BroadcastChannel = undefined;
    try {
      o = SyncOwner.of(v.w, { fetch: async () => { throw new Error("offline"); }, origin: location.origin }).start();
      await sleep(200);
      await v.change((r) => { code(r).code = "1"; });
      K.tellKept(v.w);
    } catch (e) { how = String(e); }
    ok(!how && (await until(async () => (await v.creates()) === 1)), `no BroadcastChannel: the owner starts, and a changed one is let go (${how || await v.creates()})`);
    try { o?.destroy(); } finally { globalThis.BroadcastChannel = B; }
  }
  // ---- the panel's count of notebooks whose edits wait
  {
    const nb = await readNotebooks({ view: () => ({ s: { state: "offline" } }), stoppedDocs: () => [], keptDocs: async () => ["a"] }, async () => ({ ids: ["a", "b"], over: false }));
    ok(nb?.waiting === 1, `offline, a kept notebook isn't one whose edits wait (${J(nb)})`);
  }
  return out;
}
