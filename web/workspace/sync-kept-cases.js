// test-sync-kept.mjs's cases, in the page.
import { Workspace, K, R, capture, readNotebooks, SyncOwner, wireOf, SyncIndex, reduce, applyView, VIEW_STORES, capNow, IdbStore, openHistoryDb } from "./m.js";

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
    // (each: what the older tab does; then where the account has the notebook once this build has looked, and, with
    // `then`, after what this build's page does next)
    const CASES = {
      "put in Trash": { old: (o) => o.remove(HOME), at: TRASHED },
      "put in Trash, then restored here": { old: (o) => o.remove(HOME), at: TRASHED, then: (w) => w.restore(TRASHED), end: HOME },
      "put in Trash and restored there, then edited": { old: async (o, v) => { await o.remove(HOME); await o.restore(TRASHED); await v.change((r) => { code(r).code = "1"; }); }, at: HOME },
      "put in Trash, another put at its name": { old: async (o) => { await o.remove(HOME); await other(o, HOME); }, at: TRASHED, paths: [TRASHED, HOME] },
      "put in Trash, another put at its name, then restored here": { old: async (o) => { await o.remove(HOME); await other(o, HOME); }, at: TRASHED, then: (w) => w.restore(TRASHED), end: "/Welcome (2).ipynb", paths: ["/Welcome (2).ipynb", HOME] },
      "put in Trash and edited": { old: async (o, v) => { await o.remove(HOME); await v.change((r) => { code(r).code = "1"; }); }, at: TRASHED },
      "moved into a folder": { old: async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); }, at: "/D/Welcome.ipynb", paths: ["/D", "/D/Welcome.ipynb"] },
      "in a folder, put in Trash from it": { old: async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); await o.remove("/D/Welcome.ipynb"); }, at: TRASHED, from: "/D/Welcome.ipynb", then: (w) => w.restore(TRASHED), end: "/D/Welcome.ipynb", paths: ["/D", "/D/Welcome.ipynb"] },
      "in a folder, put in Trash from it, then the folder too": { old: async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); await o.remove("/D/Welcome.ipynb"); await o.remove("/D"); }, at: TRASHED, from: HOME, paths: ["/Trash/D", TRASHED] },
      "in a folder, put in Trash from it, the folder deleted for good": { old: async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); await o.remove("/D/Welcome.ipynb"); await o.remove("/D"); await o.forget("/Trash/D"); }, at: TRASHED, from: HOME, paths: [TRASHED] },
      "in a folder put in Trash": { old: async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); await o.remove("/D"); }, at: TRASHED, local: "/Trash/D/Welcome.ipynb", paths: ["/Trash/D", TRASHED] },
      "in a folder put in Trash, and restored there": { old: async (o) => { await o.mkdir("/D"); await o.rename(HOME, "/D/Welcome.ipynb"); await o.remove("/D"); await o.restore("/Trash/D"); }, at: "/D/Welcome.ipynb", paths: ["/D", "/D/Welcome.ipynb"] },
      "put in Trash, restored, renamed": { old: async (o) => { await o.remove(HOME); await o.restore(TRASHED); await o.rename(HOME, "/Mine.ipynb"); }, at: "/Mine.ipynb" },
      "put in Trash with a name of its own there": { old: async (o) => { const e = await other(o, "/X.ipynb"); await o.rename(e.path, HOME.replace("W", "w")); await o.remove(HOME.replace("W", "w")); await o.remove(HOME); }, trash: true },
      "renamed and left as it was": { old: (o) => o.rename(HOME, "/Mine.ipynb"), at: "/Mine.ipynb" },
      "renamed to a name sync might give it": { old: (o) => o.rename(HOME, "/Welcome (5).ipynb"), at: "/Welcome (5).ipynb" },
      "deleted for good": { old: async (o) => { await o.remove(HOME); await o.forget(TRASHED); }, gone: true },
    };
    for (const [what, c] of Object.entries(CASES)) for (const open of [true, false]) {
      const v = await visit(), o = await older(v);
      await v.pick();
      const from = (await all(v.w.ws, "ops")).at(-1).seq, told = [];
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
      v.w.watch((ch) => told.push(...ch.ops));
      // (a change made to the record by no save: looked at again as at a connection; an op needs nothing more)
      if (open && what.endsWith("edited")) K.tellKept(v.w);
      if (!open) off = K.watchKept(v.w, () => {}, () => {});
      const let_ = await until(async () => !(await K.keptNow(v.w)).length);
      await sleep(50);
      const a = await account(v, from), here = await mine(v), when = open ? "with this build's tab open" : "found by this build's tab later";
      if (c.gone) ok(let_ && !here && !a.at, `older tab, ${what} (${when}): off the list, nothing of it in the account (${J(a.paths)})`);
      else {
        // (let go at its first move, with this build's tab open: the account follows what comes after)
        const same = c.trash ? a.at && a.at.path.startsWith("/Trash/") && here.path.startsWith("/Trash/") : open ? a.at?.path === here.path : a.at?.path === c.at && here.path === (c.local ?? c.at) && (!c.from || a.at.trashed?.from === c.from);
        ok(let_ && same && !a.over.length && (open || !c.paths || c.then || J(a.paths) === J([...c.paths].sort())), `older tab, ${what} (${when}): in the account as here, no op of it passed over (${J({ at: a.at?.path, from: a.at?.trashed?.from, here: here?.path, over: a.over, paths: a.paths })})`);
      }
      // (a folder on the disk that mirrors this workspace is told of nothing that moves another file)
      if (!open && c.at?.startsWith("/Trash/")) ok(told.length > 0 && told.every((x) => x.origin === "server"), `older tab, ${what}: letting it go tells no change to files here (${J(told.map((x) => [x.op, x.path, x.origin]))})`);
      if (c.then) {
        await c.then(v.w);
        const b = await account(v, from), now = await mine(v);
        ok(b.at?.path === c.end && now.path === c.end && !b.over.length && (!c.paths || J(b.paths) === J([...c.paths].sort())), `older tab, ${what} (${when}): in the account where it is here (${J({ at: b.at?.path, here: now.path, over: b.over, paths: b.paths })})`);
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
    for (const [what, f, end] of [["restored", (w) => w.restore(TRASHED), HOME], ["deleted for good", (w) => w.forget(TRASHED), undefined], ["Trash emptied", (w) => w.emptyTrash(), undefined]]) {
      const v = await visit(), o = await older(v);
      await v.pick();
      const from = (await all(v.w.ws, "ops")).at(-1).seq;
      await o.remove(HOME);
      await f(v.w);
      const a = await account(v, from);
      ok(!(await K.keptNow(v.w)).length && a.at?.path === end && (await mine(v))?.path === end && !a.over.length, `older tab, put in Trash; ${what} here before it was looked at: the same in the account (${J({ at: a.at?.path, over: a.over })})`);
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
