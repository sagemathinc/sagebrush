// ci: web-runner order=413 runner=bun chrome
// A text's history in this browser's own database (IndexedDB in Chromium), opened from its last snapshot
// (web/notebook/patch-history.js, stores.js loadFrom): random edits in two tabs, tabs closed and opened, versions that come
// late from one made long before, damaged snapshots and rows gone, each read from its end and a step at a time the same as
// all at once; and how many rows of 100,000 are read before the first edit.
//   CHROME=google-chrome bun web/timetravel/test-long-history.mjs [first seed] [count]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const built = await Bun.build({ entrypoints: [join(import.meta.dir, "test-long-history.page.ts")], target: "browser", format: "esm", define: { __SB_TEST_HOOKS__: "true" } });
if (!built.success) { console.error(built.logs.join("\n")); process.exit(1); }
const code = await built.outputs[0].text();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (new URL(req.url).pathname === "/page.js" ? new Response(code, { headers: { "content-type": "text/javascript" } })
  : new Response("<!doctype html><meta charset=utf-8><title>long history test</title>", { headers: { "content-type": "text/html" } })) });

/** On the page. */
async function page() {
  const [A, B] = await Promise.all([import("/page.js?a"), import("/page.js?b")]), W = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const SCHEMA = { primaryKeys: ["type"], stringCols: ["text"] }, plain = A.createImmerDbCodec(SCHEMA), textOf = (d) => d?.getOne({ type: "text" })?.text ?? null;
  // (what was typed in two tabs at once is put together by patchflow, for a text by all patches in the order of their times:
  // with a version that came late among them that depends on which one is asked for first, whatever is read. With a rule for
  // merging it doesn't: the histories with late versions, and with one lost, have the notebooks')
  const exact = (M) => { const p = M.createImmerDbCodec(SCHEMA); return { ...p, merge3: M.dbMerge3((s) => p.fromString(s), (d) => p.toString(d), SCHEMA) }; };
  let codec = plain, mod = (M) => M;
  const db = await A.openHistoryDb(), dbB = await B.openHistoryDb();
  const rows = (key, f, mode = "readonly") => new Promise((ok, no) => { const tx = db.transaction("history", mode), r = f(tx.objectStore("history"), IDBKeyRange.bound([key, ""], [key, "\uffff"]), IDBKeyRange.bound([key, -Infinity], [key, ""], false, true)); tx.oncomplete = () => ok(r?.result); tx.onabort = () => no(tx.error); });
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const at = (h, t) => { try { return textOf(h.valueAt(t)); } catch (e) { return "! " + e.message; } };
  const list = (h) => h.versions().map((v) => [v.time, at(h, v.time)]);
  const open = async (key, recent) => new A.PatchHistory(new A.IdbPatchStore(db, key), codec, { recent }).init();
  /** Read from its end, and then all of it a step at a time; what is wrong with that. `under`: what was
   *  made on a version that was lost (and "now"): its text is guessed at, however it's read, but for a snapshot's, which has it. */
  const compare = async (key, what, under = null) => {
    const all = await open(key, false), want = list(all), now = textOf(all.committed()), right = (t, x, y) => x === y || !!under?.has(t), like = (l, m) => l.length === m.length && l.every(([t, x], i) => t === m[i][0] && right(t, x, m[i][1])), h = await open(key, true), bad = [], first = h.versions(), J = JSON.stringify;
    if (first.some((v, i) => v.index !== want.length - first.length + i) || h.earlier() + first.length !== want.length) bad.push(`${what}: ${h.earlier()} and ${first.length} of ${want.length}`);
    if (!like(list(h), want.slice(-first.length))) bad.push(`${what}: the last ones aren't the same`);
    if (!right("now", textOf(h.committed()), now)) bad.push(`${what}: another text now`);
    let steps = 0;
    while (h.earlier() && steps++ < 1000) await h.back(h.earlier() - 1);
    const got = list(h);
    if (!like(got, want)) bad.push(`${what}: ${got.length} of ${want.length}, first other ${J(got.find((x, i) => !want[i] || !like([x], [want[i]])))} for ${J(want.find((x, i) => !got[i] || !like([got[i]], [x])))}`);
    all.close(); h.close();
    return { bad, steps, n: want.length };
  };
  W.stats = { versions: 0, snaps: 0, steps: 0, late: 0, partly: 0 };
  W.run = async (seed) => {
    for (const M of [A, B]) Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
    const late = seed % 2 === 1, r = rng(seed), int = (n) => Math.floor(r() * n), key = `file:run${seed}:text`, mods = [[A, db], [B, dbB]], bad = [];
    codec = late ? exact(A) : plain; mod = (M) => (late ? { ...M, createImmerDbCodec: () => exact(M) } : M);
    const tab = async (i) => new mods[i][0].TextLog(mod(mods[i][0]), new mods[i][0].IdbPatchStore(mods[i][1], key)).init(), tabs = [await tab(0), await tab(1)];
    let words = 0;
    const edit = (t) => { const l = t.split("\n"); for (let k = 1 + int(2); k > 0; k--) if (l.length < 5 || r() < 0.55) l.splice(int(l.length + 1), 0, `w${++words}` + "x".repeat(int(20))); else l.splice(int(l.length), 1); return l.join("\n"); };
    for (let k = 0; k < 90; k++) {
      const i = int(2), l = tabs[i], was = l.head() ?? "";
      l.typed(edit(was), was);
      if (r() < 0.5) await sleep(int(3) * 2);
      if (r() < 0.06) { await tabs[i].close(); tabs[i] = await tab(i); }
      if (r() < 0.06) await tabs[int(2)].back(int(60));
      if (late && r() < 0.05 && k > 20) {
        // (another tab that slept: its version is made on one from long before, by a clock of then, or of now)
        await sleep(30);
        const envs = (await rows(key, (st, all) => st.getAll(all))).map((x) => x.env), upTo = envs[int(envs.length - 5)].time, ms = r() < 0.5 ? parseInt(upTo.slice(0, 11), 36) : Date.now();
        const s = new A.Session({ codec, patchStore: new A.MemoryPatchStore(envs.filter((e) => e.time <= upTo)), clock: () => ms, clientId: `late${k}` });
        await s.init();
        const env = JSON.parse(JSON.stringify(s.commit(s.getCommittedDocument().set({ type: "text", text: edit(textOf(s.getCommittedDocument()) ?? "") }))));
        s.close();
        await rows(key, (st) => st.put({ nb: key, time: env.time, env }), "readwrite");
        if (r() < 0.7) new BroadcastChannel("sagebrush-history").postMessage({ from: "late", id: key, env });
        W.stats.late++;
      }
    }
    await sleep(60);
    // (what the two tabs have is what is there, but for a version neither was told of)
    for (const l of tabs) { await l.h.store.appending; await l.h.rebuilding; await l.h.snapping; await l.back(0); const have = new Map(l.versions().map((v) => [v.time, l.textAt(v.time)])), all = await open(key, false); for (const [t, x] of list(all)) if (have.has(t) && have.get(t) !== x) { bad.push(`a tab has another text at ${t}`); break; } all.close(); }
    for (const l of tabs) await l.close();
    const snaps = await rows(key, (st, _a, s) => st.getAll(s));
    W.stats.snaps += snaps.length;
    const see = async (what, under) => { const c = await compare(key, what, under); bad.push(...c.bad); W.stats.steps += c.steps; W.stats.partly += c.steps > 0; W.stats.versions += c.n; };
    await see("as they were left");
    // (another text in one; one that isn't of so many versions; one in a form of later; none)
    const put = (l) => rows(key, (st, _a, s) => { st.delete(s); for (const x of l) st.put(x); }, "readwrite"), some = (f) => snaps.map((x) => (r() < 0.6 ? f(structuredClone(x)) : x));
    for (const [what, l] of [["another text in some", some((x) => { x.snap.doc = x.snap.doc.replace("w", "v"); return x; })], ["some of another number", some((x) => ({ ...x, time: x.time + 0.5 }))], ["some of a later form", some((x) => { x.snap.form = 2; return x; })], ["some without a document", some((x) => { delete x.snap.doc; return x; })], ["none", []]]) { await put(l); await see(what); }
    if (!late) return bad;
    // (a version gone from the middle)
    await put(snaps);
    const ids = await rows(key, (st, all) => st.getAllKeys(all));
    const gone = ids[int(ids.length)];
    const under = new Set([gone[1]]);
    for (const { env } of await rows(key, (st, all) => st.getAll(all))) if (env.parents.some((p) => under.has(p))) under.add(env.time).add("now");
    await rows(key, (st) => st.delete(gone), "readwrite");
    await see("a version gone", under);
    return bad;
  };
  // ---- 100,000 versions
  let read = { rows: 0, chars: 0 };
  const count = (x) => { for (const y of Array.isArray(x) ? x : [x]) if (y?.env || y?.snap) { read.rows++; read.chars += JSON.stringify(y).length; } };
  for (const f of ["get", "getAll"]) { const g = IDBObjectStore.prototype[f]; IDBObjectStore.prototype[f] = function (...a) { const q = g.apply(this, a); q.addEventListener("success", () => count(q.result)); return q; }; }
  const reads = async (f) => { read = { rows: 0, chars: 0 }; const t = performance.now(), x = await f(); return { x, ...read, ms: Math.round(performance.now() - t) }; };
  W.long = async (N) => {
    codec = plain;
    for (const M of [A, B]) Object.assign(M.SNAPSHOTS, { every: 300, least: 50 });
    const key = "file:long:text", lines = Array.from({ length: 60 }, (_, i) => `line ${i}`), t0 = 1_700_000_000_000, id = (i) => (t0 + i * 1000).toString(36).padStart(11, "0") + "_big", hash = new A.Session({ codec, patchStore: new A.MemoryPatchStore([]) });
    let doc = codec.fromString("");
    for (let i = 0; i < N; ) {
      const l = [];
      for (const end = Math.min(N, i + 5000); i < end; i++) { lines[(i * 7) % 60] = `line ${i} ${((i * 2654435761) >>> 0).toString(36)}`; const next = codec.fromString(JSON.stringify({ type: "text", text: lines.join("\n") })), time = id(i); l.push({ nb: key, time, env: { time, wall: t0 + i * 1000, patch: codec.makePatch(doc, next), parents: i ? [id(i - 1)] : [], userId: 0, version: i + 1, ...(i > N - 10 ? { hash: hash.hashOf(next) } : {}) } }); doc = next; }
      await rows(key, (st) => { for (const x of l) st.put(x); }, "readwrite");
    }
    const tab = () => new A.TextLog(A, new A.IdbPatchStore(db, key)).init(), text = lines.join("\n"), out = {};
    // (the first time all is read, once: there is no snapshot of it yet)
    let l; out.first = await reads(async () => { l = await tab(); await l.h.snapping; }); out.head = l.head() === text; await l.close();
    out.snaps = (await rows(key, (st, _a, s) => st.getAllKeys(s))).map((k) => k[1]);
    // (one without the last version, so there is one with 50 after it: as an editing person leaves them)
    l = await tab(); for (let i = 0; i < 70; i++) l.came(`${text}\nmore ${i}`, {}); await l.close();
    out.opened = await reads(async () => { l = await tab(); }); l.begin(`${text}\nmore 69`, null); l.typed(`${text}\nmore 69!`, `${text}\nmore 69`);
    out.all = [l.earlier() + l.versions().length, l.versions().length, l.head() === `${text}\nmore 69!`];
    // (gone far back: all of what is before that snapshot, for there is no other)
    await l.close();
    return out;
  };
  // (all of it forgotten, and under another name)
  W.gone = async () => {
    for (const M of [A, B]) Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
    const fill = async (key) => { const l = await new A.TextLog(A, new A.IdbPatchStore(db, key)).init(); for (let i = 0; i < 40; i++) { await l.came(`text ${i} of this`, {}); await l.h.snapping; } await l.h.store.appending; await l.h.snapping; return l; }, snaps = async (key) => (await rows(key, (st, _a, s) => st.getAllKeys(s))).length;
    const a = await fill("file:g1:text"), had = await snaps("file:g1:text"), other = await new B.TextLog(B, new B.IdbPatchStore(dbB, "file:g1:text")).init();
    await a.clear("now"); await a.h.store.appending; await sleep(100);
    const out = { had, cleared: await snaps("file:g1:text"), a: [a.earlier(), a.versions().map((v) => a.textAt(v.time))], b: [other.earlier(), other.versions().map((v) => other.textAt(v.time))] };
    await a.close(); await other.close();
    const c = await fill("file:g2:text"); await c.close(); const n = await snaps("file:g2:text"), s = new A.IdbPatchStore(db, "file:g2:text");
    await s.renameTo("file:g3:text");
    const d = await new A.TextLog(A, new A.IdbPatchStore(db, "file:g3:text")).init();
    out.renamed = [n, await snaps("file:g2:text"), await snaps("file:g3:text"), d.earlier() > 0, d.earlier() + d.versions().length, d.head()];
    await d.close(); await new A.IdbPatchStore(db, "file:g3:text").drop();
    out.dropped = [await snaps("file:g3:text"), (await rows("file:g3:text", (st, all) => st.getAllKeys(all))).length];
    return out;
  };
  // (forgotten while another tab hears nothing: what it held is refused, one made from none too, and a rename doesn't hide it)
  W.deaf = async () => {
    const name = (n) => `file:d${n}:text`, tab = (M, d, key, deaf) => { const st = new M.IdbPatchStore(d, key); if (deaf) st.onClear = st.subscribe = () => () => {}; return new M.TextLog(M, st).init(); };
    const texts = async (key) => { const l = await tab(A, db, key), t = l.versions().map((v) => l.textAt(v.time)); await l.close(); return t; }, clears = (key) => rows(`clears:${key}`, (st, all) => st.getAll(all)).then((l) => l.map((x) => [x.n, x.upTo ?? null]));
    const a = await tab(A, db, name(1)), b = await tab(B, dbB, name(1), true), out = {};
    await a.came("one", {}); await a.came("two", {}); await a.clear("two", async () => 7);
    // (b read an empty history: what it makes is a first version, on nothing)
    const was = b.mark; await b.came("old", {}, undefined, was);
    out.refused = [await texts(name(1)), b.head(), b.mark === was, b.mark?.n, b.mark?.upTo, b.problem];
    await b.came("stale", {}, undefined, was); await b.came("new", {}, undefined, b.mark);
    out.after = await texts(name(1));
    // (under another name: the count goes along, and is no Clear to the one who renamed it)
    const mark = a.mark; await a.h.store.renameTo(name(2)); await a.came("three", {}, undefined, mark);
    out.renamed = [await texts(name(2)), await clears(name(1)), await clears(name(2)), a.mark === mark];
    await a.clear("three"); const c = await tab(B, dbB, name(2), true); await a.clear("four"); await c.look?.();
    out.looked = [c.head(), c.mark?.n, await clears(name(2))];
    for (const l of [a, b, c]) await l.close();
    await new A.IdbPatchStore(db, name(2)).drop(); out.dropped = [await clears(name(2)), await texts(name(2))];
    await new A.IdbPatchStore(db, name(1)).drop();
    return out;
  };
  // (…gone further back while a step is read)
  W.further = async () => {
    for (const M of [A, B]) Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
    const key = "file:f1:text", l = await new A.TextLog(A, new A.IdbPatchStore(db, key)).init();
    for (let i = 0; i < 40; i++) { l.came(`text ${i} of this`, {}); await l.h.snapping; }
    await l.h.store.appending; await l.h.snapping; await l.close();
    const h = await open(key, true), had = h.earlier(), near = h.back(had - 1), far = h.back(0);
    await far; const at = h.earlier(); await near;
    const out = [had, at, h.versions().length, textOf(h.valueAt(h.versions()[0].time))];
    h.close(); await new A.IdbPatchStore(db, key).drop();
    return out;
  };
  // (one made here, and one that comes from another tab, while all is read again for a late one: `when`, as the read begins, or
  // once it has read)
  W.meanwhile = async (recent, when) => {
    for (const M of [A, B]) Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
    const key = `file:m${recent}${when}:text`, tab = (M, d, o = {}, deaf = false) => { const st = new M.IdbPatchStore(d, key); if (deaf) st.subscribe = () => () => {}; return new M.PatchHistory(st, M.createImmerDbCodec(SCHEMA), o).init(); };
    const edit = (h, text) => h.commit(h.committed().set({ type: "text", text })), a = await tab(A, db, { recent });
    for (let i = 0; i < 3; i++) edit(a, `line ${i}`);
    await a.store.appending;
    const slept = await tab(B, dbB, {}, true);
    for (let i = 3; i < 40; i++) { edit(a, `line ${i}`); await a.store.appending; await a.snapping; }
    a.close();
    const c = await tab(A, db, { recent }), d = await tab(B, dbB, { recent }), name = recent ? "loadFrom" : "loadInitial", load = c.store[name].bind(c.store), earlier = c.earlier();
    let mine = null, theirs = null;
    const now = async () => { if (mine) return; mine = edit(c, "mine"); theirs = edit(d, "theirs"); await d.store.appending; await sleep(60); };
    c.store[name] = async (...x) => { if (when === "before") await now(); const got = await load(...x); if (when !== "before") await now(); return got; };
    const late = edit(slept, "late");
    await slept.store.appending;
    if (!recent) c.rebuild();
    for (let i = 0; i < 100 && !(mine && c.rebuilding === null); i++) await sleep(10);
    await c.store.appending; await c.rebuilding;
    const l = c.versions().map((v) => v.time), fresh = await tab(A, db, { recent: false }), want = fresh.versions().map((v) => v.time);
    const out = { earlier, has: [mine, theirs, late].map((e) => !!e && l.includes(e.time)), n: [c.earlier() + l.length, want.length], same: textOf(c.committed()) === textOf(fresh.committed()) && l.every((t) => at(c, t) === at(fresh, t)) };
    // (…and what is made next is on top of it)
    const next = edit(c, "next"); await c.store.appending;
    out.next = [textOf(c.committed()), c.versions().at(-1).time === next.time];
    for (const h of [slept, c, d, fresh]) h.close();
    await new A.IdbPatchStore(db, key).drop();
    return out;
  };
  // (a tab that hears nothing asks for what is stored by now: nothing new; another tab's; one made on a version from before the
  //  snapshot; one put in among those the snapshot is of)
  W.caughtUp = async () => {
    for (const M of [A, B]) Object.assign(M.SNAPSHOTS, { every: 6, least: 3 });
    const key = "file:c1:text", tab = (M, d, recent, deaf = false) => { const st = new M.IdbPatchStore(d, key); if (deaf) st.subscribe = () => () => {}; return new M.PatchHistory(st, M.createImmerDbCodec(SCHEMA), { recent }).init(); };
    const edit = (h, text) => h.commit(h.committed().set({ type: "text", text })), a = await tab(A, db, true), out = [];
    for (let i = 0; i < 3; i++) edit(a, `line ${i}`);
    await a.store.appending;
    const slept = await tab(B, dbB, false, true);
    for (let i = 3; i < 40; i++) { edit(a, `line ${i}`); await a.store.appending; await a.snapping; }
    a.close();
    const c = await tab(A, db, true, true), was = c.earlier();
    const see = async () => {
      await c.caughtUp();
      const fresh = await tab(A, db, false), l = c.versions().map((v) => v.time), want = fresh.versions().map((v) => v.time);
      out.push([c.earlier() + l.length, want.length, JSON.stringify(l) === JSON.stringify(want.slice(c.earlier())) && textOf(c.committed()) === textOf(fresh.committed()) && l.every((t) => at(c, t) === at(fresh, t))]);
      fresh.close();
    };
    await see(); const still = c.earlier() === was;
    const d = await tab(B, dbB, true); edit(d, "theirs"); await d.store.appending; await see(); d.close();
    edit(slept, "late"); await slept.store.appending; await see(); slept.close();
    const two = await rows(key, (st, all) => st.getAll(all, 3)), time = two[1].time.split("_")[0] + "_zzzzzzzzzzzzzzzz";
    await rows(key, (st) => st.put({ nb: key, time, env: { ...two[2].env, time, parents: [two[1].time] } }), "readwrite"); await see();
    c.close(); await new A.IdbPatchStore(db, key).drop();
    return { was, still, out };
  };
  window.W = W;
  return true;
}

const profile = mkdtempSync(join(tmpdir(), "sb-long-history-")), chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let count = 0, failed = 0;
const ok = (c, what, detail) => { count++; if (!c) failed++; console.log((c ? "ok   " : "FAIL ") + what + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); };
try {
  const port = await devtoolsPort(profile);
  let its;
  for (let i = 0; i < 300 && !its; i++) { its = (await (await fetch(`http://127.0.0.1:${port}/json`)).json().catch(() => [])).find((x) => x.type === "page"); if (!its) await Bun.sleep(100); }
  const ws = new WebSocket(its.webSocketDebuggerUrl), waits = new Map();
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waits.get(m.id)?.(m); waits.delete(m.id); };
  let n = 0;
  const send = (method, params) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => no(new Error(method + " timed out")), 120_000); waits.set(id, (m) => { clearTimeout(t); ok(m.result ?? m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 100 && (await ev("document.title").catch(() => "")) !== "long history test"; i++) await Bun.sleep(50);
  await ev(`(${page})()`);

  const first = Number(process.argv[2] ?? 1), many = Number(process.argv[3] ?? 12), bad = [];
  for (let s = first; s < first + many && bad.length < 4; s++) { const f = await ev(`W.run(${s})`).catch((e) => [String(e.message).slice(0, 700)]); if (f.length) bad.push([s, ...f]); }
  const stats = await ev("W.stats");
  ok(!bad.length, `${many} histories edited in two tabs, with versions made late: from their end, and a step at a time, the same as all at once; with damaged snapshots too`, bad);
  ok(stats.snaps > many / 2 && stats.late > many / 3 && stats.partly > many / 3, "…with snapshots in them, and late versions", stats);
  const g = await ev("W.gone()");
  ok(g.had > 2 && g.cleared === 0 && JSON.stringify([g.a, g.b]) === '[[0,["now"]],[0,["now"]]]', "all versions forgotten: no snapshot stays, in this tab or another", g);
  ok(g.renamed[0] > 2 && g.renamed[1] === 0 && g.renamed[2] === g.renamed[0] && g.renamed[3] && g.renamed[4] === 40 && g.renamed[5] === "text 39 of this", "under another name they go along", g.renamed);
  ok(JSON.stringify(g.dropped) === "[0,0]", "…and with the history dropped they are gone", g.dropped);
  const d = await ev("W.deaf()");
  ok(JSON.stringify([d.refused, d.after]) === '[[["two"],"two",false,1,7,""],["two","new"]]', "forgotten while a tab hears nothing: nothing it had from before is written, a first version neither, and what it makes after is", d);
  ok(JSON.stringify([d.renamed, d.looked, d.dropped]) === '[[["two","new","three"],[],[[1,7]],true],["four",3,[[3,null]]],[[],[]]]', "…how often goes along with a new name, and goes with the history", d);
  const f = await ev("W.further()");
  ok(f[0] > 10 && f[1] === 0 && f[2] === 40 && f[3] === "text 0 of this", "gone back to the first while a step is read: read as far as that", f);
  for (const recent of [true, false]) for (const when of ["before", "after"]) {
    const m = await ev(`W.meanwhile(${recent}, "${when}")`);
    ok((m.earlier > 0) === recent && JSON.stringify([m.has, m.same, m.next, m.n[0] === m.n[1]]) === '[[true,true,true],true,["next",true],true]', `edited while the history is read again for a late version${recent ? "" : ", all of it"}, ${when} its versions were: that one, and another tab's, are in the list`, m);
  }
  const c = await ev("W.caughtUp()");
  ok(c.was > 20 && c.still && JSON.stringify(c.out) === "[[40,40,true],[41,41,true],[42,42,true],[43,43,true]]", "a tab that heard nothing asks for what is stored by now: each version is there once, and those before the snapshot aren't read for it", c);
  const N = 100_000, l = await ev(`W.long(${N})`);
  console.log(JSON.stringify(l));
  ok(l.head && l.first.rows >= N && l.snaps.length === 1 && l.snaps[0] === N, "100,000 versions from before there were snapshots: read once, and a snapshot is kept", l);
  ok(l.opened.rows <= 100 && l.opened.chars < 60_000 && l.all[0] === N + 71 && l.all[1] <= 100 && l.all[2], `…then ${l.opened.rows} rows are read before the first edit, and how many there are is known`, l);
} catch (e) { ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { chrome.kill("SIGKILL"); await Bun.sleep(200); rmSync(profile, { recursive: true, force: true }); }
console.log(`${count} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
