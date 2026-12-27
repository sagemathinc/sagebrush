// ci: web-runner order=486 chrome env=SB_TEST_SITE=web/dist-hooks
// An agent's whole write of a notebook (Workspace.write: sagebrush-mcp's workspace_write, through the paired page) with
// notebook sync on in this browser (sync's journal: the notebooks' fence and both histories' in phase "journal", as
// Workspace.activateJournal leaves them).  The write goes through the journal, as a person's typing does:
//  W1. no tab has the notebook open: the write is saved, read back, and a notebook tab opened then shows it;
//  W2. the notebook open in another tab, the person's typing there saved: the agent writes from what it read (its
//      cells, the person's included, one of them changed): saved, and that tab shows it within 10 s, the person's text
//      kept;
//  W3. the agent's own page shows the notebook (it is its writer): the write is saved, and the page shows it at once;
//  W3b. a code edit at the revision read on opening keeps an imported result's own count;
//  W4. a write from an old revision: a conflict, nothing changed;
//  W5-W10, the holder's protocol: a hand-over while the holder prepares (nothing applied there); messages of the wrong
//      shape (no answer), the grant withdrawn while it prepares (no commit); its answer late (one revision, ok from
//      the record); two writes from one revision (one wins); a forged answer (no ok); the workspace not held meanwhile;
//      the whole document compared (an output or metadata changed is a change: W5c, W9b, W9c); at most 64 under way (W11).
//  W12-W13l (S6, S6c), an agent's write with its author: kept in TimeTravel before and after, attributed, by the tab
//      holding the notebook or, with none, by the agent's own page (headless); refused, nothing written, where it can't be.
// W13b-c step into the headless write through a test build's seam (web/workspace/api.ts __sbTestHeadless), so it runs
// on a test build, in a folder of its own beside web/dist (which stays the build that ships), served here on its own
// port (web/serve.py with SB_DIST):
//   SAGEBRUSH_TEST_HOOKS=1 SAGEBRUSH_OUT_DIR=web/dist-hooks bun web/build.ts
//   SB_TEST_SITE=web/dist-hooks node web/workspace/test-notebook-write-journal.mjs
// Without SB_TEST_SITE it takes the site already served at SB_URL (default http://127.0.0.1:8765/, web/dist), which
// must then be a test build itself (SAGEBRUSH_TEST_HOOKS=1 bun web/build.ts).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let server = null;
process.on("exit", () => { try { server?.kill(); } catch {} });
const base = process.env.SB_TEST_SITE
  ? `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SB_DIST: resolve(process.env.SB_TEST_SITE) } }))).port}/`
  : process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
// (the served build must have the seams: version.json's testHooks, web/build.ts; any other build has none to step into)
{
  const v = await fetch(new URL("version.json", base)).then((r) => r.json()).catch(() => null);
  const how = process.env.SB_TEST_SITE ? `SAGEBRUSH_TEST_HOOKS=1 SAGEBRUSH_OUT_DIR=${process.env.SB_TEST_SITE} bun web/build.ts` : "SAGEBRUSH_TEST_HOOKS=1 bun web/build.ts, or a test build in its own folder given as SB_TEST_SITE";
  if (v?.testHooks !== true) { console.log(`FAIL the served build is a test build (${new URL("version.json", base)} testHooks: ${J(v?.testHooks ?? null)}): rebuild with ${how}`); process.exit(1); }
}
const profile = mkdtempSync(join(tmpdir(), "sb-write-journal-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const port = await devtoolsPort(profile);
const fails = [];
let checks = 0;
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + J(detail).slice(0, 600))); if (!ok) fails.push(what); return ok; };

/** A tab at `url`: its own DevTools socket. */
async function tab(url) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const s = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (s.onopen = r));
  let n = 0;
  const w = new Map(), errors = [];
  s.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && w.has(m.id)) { w.get(m.id)(m.result ?? m.error); w.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push((m.params.exceptionDetails?.exception?.description ?? "").slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; w.set(id, r); s.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
  await send("Page.enable");
  await send("Runtime.enable");
  const go = async (u) => { await send("Page.navigate", { url: u }); await sleep(300); return until(`!!(window.sagebrush?.workspace && ${NB}?.store && document.querySelector("#cells .cell textarea"))`, 30000); };
  await go(url);
  return { ev, until, go, send, errors, close: async () => { try { s.close(); } catch {} await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {}); } };
}
const NB = "window.sagebrush?.notebook", W = "window.sagebrush.workspace";
const FENCE = "__sagebrush-workspace__";
// (sync's journal switched on as Workspace.activateJournal leaves it: the same fence, in phase "journal", in the
// notebooks' store and in both histories' [FENCE, ""] rows)
const journalOn = (x) => x.ev(`(async () => {
  const open = (n) => new Promise((ok, no) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const db = await open("sagebrush");
  const f0 = await new Promise((ok) => { const r = db.transaction("notebooks").objectStore("notebooks").get(${J(FENCE)}); r.onsuccess = () => ok(r.result); });
  if (!f0) return false;
  const f = { ...f0, phase: "journal", journal: 1 };
  await new Promise((ok) => { const t = db.transaction("notebooks", "readwrite"); t.objectStore("notebooks").put(f); t.oncomplete = ok; });
  const { id: _id, ...fence } = f;
  for (const n of ["sagebrush-history", "sagebrush-board-history"]) {
    if (!(await indexedDB.databases()).some((d) => d.name === n)) continue;
    const h = await open(n);
    if (h.objectStoreNames.contains("history")) await new Promise((ok) => { const t = h.transaction("history", "readwrite"), st = t.objectStore("history"), k = [${J(FENCE)}, ""]; const g = st.get(k); g.onsuccess = () => st.put({ ...(g.result ?? {}), nb: ${J(FENCE)}, time: "", fence }); t.oncomplete = ok; });
    h.close();
  }
  return true;
})()`);
const nbJson = (codes) => ({ cells: codes.map((c) => ({ cell_type: "code", source: c, metadata: {}, outputs: [] })) });
const codesOf = (r) => (r?.content?.json?.cells ?? r?.content?.cells ?? []).map((c) => c.code ?? (Array.isArray(c.source) ? c.source.join("") : c.source));
// (the agent's verbs, made in the agent's page as the pairing makes them)
const read = (x, p) => x.ev(`${W}.read(${J(p)}).then((r) => ({ rev: r.rev, content: r.content, ref: r.entry?.ref ?? null }), (e) => ({ err: (e.code ?? "") + " " + e.message }))`);
const write = (x, p, doc, b) => x.ev(`${W}.write(${J(p)}, ${J(doc)}, { base: ${b} }).then((r) => ({ ok: true, rev: r.rev }), (e) => ({ ok: false, code: e.code ?? null, msg: e.message }))`);
const create = (x, p, doc) => x.ev(`${W}.create(${J(p)}, { content: ${J(doc)} }).then((e) => e.path, (e) => "ERR " + e.message)`);
const refOf = (x, p) => x.ev(`${W}.stat(${J(p)}).then((e) => e?.ref ?? null, () => null)`);
const shown = (x) => x.ev(`${NB}?.snapshot?.().cells.map((c) => c.code) ?? null`);

const tabs = [];
try {
  // the agent's page: the notebook page, with sync's journal on (and loaded again under it, as after the switch)
  const A = await tab(base);
  tabs.push(A);
  check(await journalOn(A), "the journal switched on (all three fences)");
  check(await A.go(base) && (await A.ev(`!!${NB}.store.journaled`)), "the agent's page, loaded again, saves through the journal");

  // W1: no tab has the notebook open
  {
    const p = "/w1.ipynb";
    await create(A, p, nbJson(["x = 1"]));
    const r = await read(A, p);
    const w = await write(A, p, nbJson(["x = 2  # agent"]), r.rev);
    const r2 = await read(A, p);
    check(w.ok && J(codesOf(r2)) === J(["x = 2  # agent"]), "W1: with no tab showing it, the agent's write is saved and read back", { w, read: codesOf(r2) });
    const ref = await refOf(A, p);
    const B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    const seen = await B.until(`${NB}.snapshot().cells[0]?.code === "x = 2  # agent"`, 10000);
    check(!!ref && seen, "W1: …and a notebook tab opened then shows it", { ref, shown: await shown(B) });
    await B.close();
  }
  // W2: the notebook open in another tab, the person's typing there saved
  {
    const p = "/w2.ipynb";
    await create(A, p, nbJson(["y = 1", "z = 1"]));
    const ref = await refOf(A, p);
    const B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    const writer = await B.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready)`, 15000);
    await B.ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[1]; t.focus(); t.value = "z = 1  # person"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await B.ev(`${NB}.flush?.(), ${NB}.saved?.()`);
    await sleep(1500);
    const r = await read(A, p);
    const mine = codesOf(r);
    const w = await write(A, p, nbJson(["y = 2  # agent", mine[1]]), r.rev);
    const both = await B.until(`(() => { const c = ${NB}.snapshot().cells.map((x) => x.code); return c[0] === "y = 2  # agent" && c[1] === "z = 1  # person"; })()`, 10000);
    check(writer && mine[1] === "z = 1  # person" && w.ok && both, "W2: the notebook open in another tab: the agent's write (from what it read, the person's text in it) is saved, and that tab shows it within 10 s, the person's text kept", { writer, read: mine, w, shown: await shown(B) });
    const r2 = await read(A, p);
    check(J(codesOf(r2)) === J(["y = 2  # agent", "z = 1  # person"]), "W2: …and the workspace's copy has both", codesOf(r2));
    await B.close();
  }
  // W12 (S6): an agent's write with its author, the notebook open in another tab: that tab's TimeTravel keeps its result
  // as a version of its own, attributed, right after the version that holds the notebook as it was
  const AUTHOR = { kind: "agent", actor: "agent:qwen-test", label: "Qwen Test", place: "this browser", person: "Ada" };
  const authored = (x, p, doc, b) => x.ev(`window.__sbTestWs.asAgent(${J(AUTHOR)}).write(${J(p)}, ${J(doc)}, { base: ${b} }).then((r) => ({ ok: true, rev: r.rev, late: r.late ?? null }), (e) => ({ ok: false, code: e.code ?? null, msg: e.message }))`);
  {
    const p = "/w12.ipynb";
    await create(A, p, nbJson(["k = 1"]));
    const ref = await refOf(A, p);
    const B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    const writer = await B.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready && ${NB}.store.history?.head())`, 15000);
    const H = `${NB}.store.history`;
    const n0 = await B.ev(`${H}.versions().length`);
    const r = await read(A, p);
    const w = await authored(A, p, nbJson(["k = 2  # agent"]), r.rev);
    const kept = await B.until(`${H}.versions().length === ${n0} + 1`, 10000);
    const last = await B.ev(`(() => { const h = ${H}, vs = h.versions(), v = vs[vs.length - 1], b = vs[vs.length - 2]; return { meta: h.metaOf(v.time), code: h.docAt(v.time).cells[0]?.code, before: b ? h.docAt(b.time).cells[0]?.code : null, beforeMeta: b ? h.metaOf(b.time) : null }; })()`);
    check(writer && w.ok && !w.late && kept && last.meta?.step === "after" && last.meta?.author?.label === "Qwen Test" && last.meta?.author?.person === "Ada" && last.code === "k = 2  # agent" && last.before === "k = 1",
      "W12: an agent's write with its author, the notebook open in another tab: its TimeTravel keeps the state before (k = 1, already its latest version) and the agent's result as a version of its own, attributed", { writer, w, kept, last });
    // W12b-d: the holder refuses an agent's write, nothing written and no version kept, when its TimeTravel is paused,
    // when it isn't recording the notebook as it is, and when the change with its author is too large to sync
    // (assignable: no optional chain)
    const HS = "window.sagebrush.notebook.store", HH = `${HS}.history`;
    const refusedBy = async (setup, undo, doc, what) => {
      await B.ev(setup);
      const r1 = await read(A, p), v1 = await B.ev(`${H}.versions().length`);
      const w1 = await authored(A, p, doc, r1.rev);
      await B.ev(undo);
      const r2 = await read(A, p), v2 = await B.ev(`${H}.versions().length`);
      check(!w1.ok && w1.code === "storage" && J(codesOf(r2)) === J(codesOf(r1)) && r2.rev === r1.rev && v2 === v1, `W12${what}: nothing written, no version kept`, { w1, read: codesOf(r2), v1, v2 });
      return w1;
    };
    const wp = await refusedBy(`(${HH}.paused = true, true)`, `(${HH}.paused = false, true)`, nbJson(["k = 3  # paused"]), "b: the holder's TimeTravel paused: the agent's write refused");
    check(/TimeTravel isn't recording/.test(wp.msg ?? ""), "W12b: …said so", wp.msg);
    await refusedBy(`(${HS}.recordingHolds = async () => false, true)`, `(delete ${HS}.recordingHolds, true)`, nbJson(["k = 3  # not recording"]), "c: the holder's TimeTravel not holding the notebook as it is: the agent's write refused");
    const wf = await refusedBy("true", "true", nbJson(["k = '" + "x".repeat(262144) + "'"]), "d: a change too large to sync with its author: the agent's write refused");
    check(/too large/.test(wf.msg ?? ""), "W12d: …said so", wf.msg);
    // W12f: changes around what one synced version can hold with its author (a cell's text from 700 characters under
    // that bound to the bound): each either written with its version kept, attributed, or refused and never stored,
    // by the person's next save (a metadata-only one) either
    {
      const bad = [];
      for (let n = 261120 - 700; n <= 261120; n += 50) {
        const r1 = await read(A, p);
        const big = "x".repeat(n);
        const wb = await authored(A, p, nbJson(["y = 1", big]), r1.rev);
        await B.ev(`(async () => { ${NB}.setMeta({ tag: "w12f-${n}" }); ${NB}.flush?.(); await ${NB}.saved?.(); return true; })()`);
        await sleep(300);
        const r2 = await read(A, p);
        const stored = codesOf(r2).includes(big);
        const last = await B.ev(`(() => { const h = ${H}, vs = h.versions(), v = vs[vs.length - 1]; return { meta: h.metaOf(v.time), has: h.docAt(v.time).cells.some((c) => (c.code ?? "").length === ${n}) }; })()`);
        if (wb.ok ? !(stored && last.has && last.meta?.step === "after") : stored) bad.push({ n, ok: wb.ok, msg: wb.msg, stored, last: { step: last.meta?.step ?? null, has: last.has } });
      }
      check(!bad.length, "W12f: changes around the synced version's bound: each written with its attributed version, or refused and never stored later", bad);
    }
    // W12e: the notebook page shows who made a version in its TimeTravel with ?ui=next given to it (the address read
    // before the page takes its query off), and not with ?ui=classic
    const C = await tab(`${base}?nb=${ref}&ui=next`);
    tabs.push(C);
    await C.ev(`(document.querySelector("#ttbtn").click(), true)`);
    const shownNext = await C.until(`/changed by “Qwen Test”, an agent in this browser, for Ada/.test(document.querySelector("#ttinfo").textContent)`, 15000);
    check(shownNext, "W12e: ?ui=next: TimeTravel's line says who made the agent's version", await C.ev(`document.querySelector("#ttinfo").textContent`));
    await C.go(`${base}?nb=${ref}&ui=classic`);
    await C.ev(`(document.querySelector("#ttbtn").click(), true)`);
    const versionShown = await C.until(`/Version \\d+ of \\d+/.test(document.querySelector("#ttinfo").textContent)`, 15000);
    const info = await C.ev(`document.querySelector("#ttinfo").textContent`);
    check(versionShown && !/Qwen Test|an agent/.test(info), "W12e: ?ui=classic: the same version, its line as ever (no author)", info);
    await C.close();
    await B.close();
  }
  // W13 (S6c): an agent's write with its author and no tab holding the notebook: made by the agent's page itself,
  // headless (the journal's writer's lock taken if free, its load, the base checked, the save with the author), its
  // TimeTravel then holding the notebook as it was and the agent's result, attributed
  const versionsIn = async (ref) => {
    const B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    await B.until(`!!(${NB}.store.journaled && ${NB}.store.ready && ${NB}.store.history?.head())`, 15000);
    const v = await B.ev(`(() => { const h = ${NB}.store.history; return h.versions().map((x) => ({ step: h.metaOf(x.time)?.step ?? null, label: h.metaOf(x.time)?.author?.label ?? null, code: h.docAt(x.time).cells[0]?.code, cells: h.docAt(x.time).cells.length })); })()`);
    await B.close();
    return v;
  };
  const headlessStage = (stage, js) => A.ev(`(window.__sbTestHeadless = async (s) => { if (s === ${J(stage)}) { ${js} } }, true)`);
  const noStage = () => A.ev(`(delete window.__sbTestHeadless, true)`);
  {
    const p = "/w13.ipynb";
    await create(A, p, nbJson(["m = 1"]));
    const ref = await refOf(A, p);
    const r = await read(A, p);
    const w = await authored(A, p, nbJson(["m = 2  # agent"]), r.rev);
    const r2 = await read(A, p);
    const vs = await versionsIn(ref);
    const last = vs.at(-1), prev = vs.at(-2);
    check(w.ok && !w.late && J(codesOf(r2)) === J(["m = 2  # agent"]) && last?.step === "after" && last?.label === "Qwen Test" && last?.code === "m = 2  # agent" && prev?.code === "m = 1",
      "W13: an agent's write with its author, no tab holding the notebook: written by its own page, its TimeTravel keeping the notebook as it was and the agent's result, attributed", { w, read: codesOf(r2), vs });
  }
  // W13b: a tab takes the notebook while the agent's page is about to: the agent's page doesn't get the writer's
  // lock, so it asks that tab, which makes the write
  {
    const p = "/w13b.ipynb";
    await create(A, p, nbJson(["q = 1"]));
    const ref = await refOf(A, p);
    // (opened once first, as a notebook is before anyone edits it: its first load's own writes (cell ids, the journal's
    // stamp) made, so the revision the agent reads is the one the next tab loads)
    await versionsIn(ref);
    const r = await read(A, p);
    let B = null;
    await headlessStage("acquire", "await new Promise((ok) => { window.__w13bGo = ok; });");
    const pending = authored(A, p, nbJson(["q = 2  # agent"]), r.rev);
    await sleep(300);
    B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    const writer = await B.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready && ${NB}.store.history?.head())`, 15000);
    await A.ev(`(window.__w13bGo?.(), true)`);
    const w = await pending;
    await noStage();
    const shownThere = await B.until(`${NB}.snapshot().cells[0]?.code === "q = 2  # agent"`, 10000);
    const last = await B.ev(`(() => { const h = ${NB}.store.history, vs = h.versions(); return h.metaOf(vs[vs.length - 1].time); })()`);
    check(writer && w.ok && shownThere && last?.step === "after" && last?.author?.label === "Qwen Test", "W13b: a tab that takes the notebook first makes the agent's write (the agent's page asks it), attributed", { writer, w, shownThere, last });
    await B.close();
  }
  // W13c: the headless load fails: refused, nothing written
  {
    const p = "/w13c.ipynb";
    await create(A, p, nbJson(["s = 1"]));
    const r = await read(A, p);
    await headlessStage("load", "throw new Error('load failed for the test');");
    const w = await authored(A, p, nbJson(["s = 2  # agent"]), r.rev);
    await noStage();
    const r2 = await read(A, p);
    check(!w.ok && w.code === "busy" && /load failed for the test/.test(w.msg) && J(codesOf(r2)) === J(["s = 1"]) && r2.rev === r.rev, "W13c: the agent's page can't load the notebook to write it: refused, nothing written", { w, read: codesOf(r2) });
  }
  // W13d: the base isn't the record's revision: a conflict, nothing written
  {
    const p = "/w13d.ipynb";
    await create(A, p, nbJson(["t = 1"]));
    const r = await read(A, p);
    const w = await authored(A, p, nbJson(["t = 2  # agent"]), r.rev + 5);
    const r2 = await read(A, p);
    check(!w.ok && w.code === "conflict" && J(codesOf(r2)) === J(["t = 1"]), "W13d: an agent's write from a revision that isn't the record's, no tab holding it: a conflict, nothing written", { w, read: codesOf(r2) });
  }
  // W13e: a Python notebook with no cells (what a history holding nothing reads as, #21810): the agent's first cell is
  // written, its TimeTravel keeping the empty notebook and the result; opened again unchanged, nothing more is kept
  {
    const p = "/w13e.ipynb";
    await create(A, p, nbJson([]));
    const ref = await refOf(A, p);
    const r = await read(A, p);
    const w = await authored(A, p, nbJson(["e = 1  # agent"]), r.rev);
    const r2 = await read(A, p);
    const vs = await versionsIn(ref), again = await versionsIn(ref), r3 = await read(A, p);
    check(w.ok && !w.late && J(codesOf(r2)) === J(["e = 1  # agent"]) && vs.length === 2 && vs[0].cells === 0 && vs[1].code === "e = 1  # agent" && vs[1].step === "after" && vs[1].label === "Qwen Test" && J(again) === J(vs) && r3.rev === r2.rev,
      "W13e: an agent's first cell in an empty Python notebook, no tab holding it: written, its TimeTravel keeping the empty notebook and the result", { w, read: codesOf(r2), vs, again, revs: [r2.rev, r3.rev] });
  }
  // W13f: the same notebook opened by a person first and left untouched: one version, and opening it again writes nothing
  {
    const p = "/w13f.ipynb";
    await create(A, p, nbJson([]));
    const ref = await refOf(A, p);
    const one = await versionsIn(ref), r = await read(A, p), two = await versionsIn(ref), r2 = await read(A, p);
    check(one.length === 1 && one[0].cells === 0 && J(two) === J(one) && r2.rev === r.rev && r2.content?.cells?.length === 0, "W13f: an empty Python notebook opened twice: one version, nothing written the second time", { one, two, revs: [r.rev, r2.rev], cells: r2.content?.cells });
  }
  // W13g: one stamped before #21810 was fixed: its record unmarked, its j and hash right (those of W13f's record, the
  // same value), and no version in its history: the first load makes one, the next writes nothing, and an agent may write
  {
    const p = "/w13g.ipynb";
    await create(A, p, nbJson([]));
    const ref = await refOf(A, p), twin = await refOf(A, "/w13f.ipynb");
    const stamped = await A.ev(`new Promise((ok, no) => {
      const tx = window.__sbTestWs.main.transaction("notebooks", "readwrite"), st = tx.objectStore("notebooks"), a = st.get(${J(ref)}), b = st.get(${J(twin)});
      let put = null;
      b.onsuccess = () => { const { unjournaled, ...rec } = a.result; put = { ...rec, j: 0, hash: b.result.hash }; st.put(put); };
      tx.oncomplete = () => ok({ j: put.j, hash: put.hash, twinMarked: b.result.unjournaled ?? null }); tx.onerror = () => no(tx.error);
    })`);
    const one = await versionsIn(ref), r = await read(A, p), two = await versionsIn(ref), r2 = await read(A, p);
    const w = await authored(A, p, nbJson(["g = 1  # agent"]), r2.rev), vs = await versionsIn(ref);
    check(!!stamped.hash && !stamped.twinMarked && one.length === 1 && one[0].cells === 0 && J(two) === J(one) && r2.rev === r.rev && w.ok && vs.length === 2 && vs[1].code === "g = 1  # agent",
      "W13g: an empty Python notebook stamped with no version: its first load makes one, the next writes nothing, and an agent's write is kept", { stamped, one, two, revs: [r.rev, r2.rev], w, vs });
  }
  // W13h: two agents write the same first cell at once, one from the revision the record has, one from an earlier one: one
  // is written, the other told of a conflict, though the record holds just what it asked for
  {
    const p = "/w13h.ipynb";
    await create(A, p, nbJson([]));
    const ref = await refOf(A, p), old = (await read(A, p)).rev;
    await versionsIn(ref);
    const r = await read(A, p);
    // (the second asks to be the notebook's writer while the first is it, and about to load it)
    const both = await A.ev(`(async () => {
      const put = (base, actor) => window.__sbTestWs.asAgent({ ...${J(AUTHOR)}, actor, label: actor }).write(${J(p)}, ${J({ cells: [{ ...nbJson(["h = 1"]).cells[0], id: "h" }] })}, { base }).then(() => "written", (e) => e.code ?? e.message);
      let second = null, asks = false;
      window.__sbTestHeadless = async (s) => {
        if (s === "acquire" && second) asks = true;
        if (s !== "load" || second) return;
        second = put(${old}, "agent:two");
        for (let i = 0; i < 100 && !asks; i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 500));
      };
      try { return [await put(${r.rev}, "agent:one"), await second]; } finally { delete window.__sbTestHeadless; }
    })()`);
    const vs = await versionsIn(ref), r2 = await read(A, p);
    check(r.rev > old && J(both) === J(["written", "conflict"]) && J(codesOf(r2)) === J(["h = 1"]) && vs.filter((v) => v.step === "after").length === 1 && vs.at(-1).label === "agent:one",
      "W13h: two agents' same first cell at once, one from an earlier revision: one written, the other a conflict", { old, rev: r.rev, both, vs });
  }
  // W13j: …both from the revision the record has, the first's save so long that the second has stopped waiting for an answer
  // before it is made: nothing was asked of anybody, so what the record then holds isn't the second's
  {
    const p = "/w13j.ipynb";
    await create(A, p, nbJson(["j = 0"]));
    const ref = await refOf(A, p);
    await versionsIn(ref);
    const r = await read(A, p);
    const both = await A.ev(`(async () => {
      const put = (actor) => window.__sbTestWs.asAgent({ ...${J(AUTHOR)}, actor, label: actor }).write(${J(p)}, ${J({ cells: [{ ...nbJson(["j = 1"]).cells[0], id: "j" }] })}, { base: ${r.rev} }).then(() => "written", (e) => e.code ?? e.message);
      // (the second begins before the first holds the workspace's lock, and the first saves once the second waits for that
      // lock, to look for its own write, or begins again)
      let second = null, tries = 0;
      const until = async (f) => { for (let i = 0; i < 240 && !(await f()); i++) await new Promise((r) => setTimeout(r, 50)); };
      window.__sbTestHeadless = async (s) => {
        if (s === "acquire" && second) tries++;
        if (s === "load" && !second) { second = put("agent:two"); await until(() => tries > 0); }
        if (s === "save") await until(async () => tries > 1 || (await navigator.locks.query()).pending.some((l) => !/notebook/.test(l.name)));
      };
      try { return [await put("agent:one"), await second]; } finally { delete window.__sbTestHeadless; }
    })()`);
    const vs = await versionsIn(ref), r2 = await read(A, p);
    check(J(both) === J(["written", "conflict"]) && J(codesOf(r2)) === J(["j = 1"]) && vs.filter((v) => v.step === "after").length === 1 && vs.at(-1).label === "agent:one",
      "W13j: two agents' same document from the same revision, the first's save a long one: one written, the other a conflict", { both, vs });
  }
  // W13i: a notebook with no cells open in another tab, left untouched (it shows one blank cell); and one whose record has
  // Windows line endings: an agent's write from the revision read is made there; once something is typed there, a conflict
  for (const [p, first, cells] of [["/w13i.ipynb", "", []], ["/w13i2.ipynb", "a = 1\nb = 2", [{ cell_type: "code", source: "a = 1\r\nb = 2", metadata: {}, outputs: [] }]]]) {
    await create(A, p, { cells });
    const ref = await refOf(A, p), B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    const writer = await B.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready)`, 15000);
    const r = await read(A, p), there = await shown(B), w = await authored(A, p, nbJson(["i = 1  # agent"]), r.rev), r2 = await read(A, p);
    const seen = await B.until(`${NB}.snapshot().cells[0]?.code === "i = 1  # agent"`, 10000);
    check(writer && J(there) === J([first]) && w.ok && J(codesOf(r2)) === J(["i = 1  # agent"]) && seen, `W13i: ${cells.length ? "Windows line endings" : "no cells"}, open and untouched in another tab: an agent's write is made, and shown there`, { writer, there, w, read: codesOf(r2) });
    await B.close();
  }
  // W3: the agent's own page shows the notebook (it is its writer)
  {
    const p = "/w3.ipynb";
    await create(A, p, nbJson(["u = 1"]));
    const ref = await refOf(A, p);
    await A.go(`${base}?nb=${ref}&reactive=1`);
    const writer = await A.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready)`, 15000);
    const r = await read(A, p);
    check(await A.ev(`${NB}.reactiveOn && ${NB}.cells()[0].n.textContent === "[1]"`) && r.content.cells[0].n == null,
      "W3: an unrun cell has a position but no stored count");
    const w = await write(A, p, nbJson(["u = 2  # agent"]), r.rev);
    const seen = await A.until(`${NB}.snapshot().cells[0]?.code === "u = 2  # agent"`, 5000);
    check(writer && w.ok && seen, "W3: the agent's own page shows the notebook: the write is saved and shown there at once", { writer, w, shown: await shown(A) });
    // W4: a write from an old revision
    const w2 = await write(A, p, nbJson(["u = 3  # stale"]), r.rev);
    const r2 = await read(A, p);
    check(!w2.ok && w2.code === "conflict" && J(codesOf(r2)) === J(["u = 2  # agent"]), "W4: a write from an old revision is a conflict, nothing changed", { w2, read: codesOf(r2) });
    await A.ev(`${NB}.setInput(${NB}.cells()[0], "u = 11"), ${NB}.flush(), ${NB}.saved()`);
    const local = await read(A, p);
    const again = await write(A, p, nbJson(["u = 2"]), local.rev);
    const after = await read(A, p);
    check(codesOf(local)[0] === "u = 11" && local.content.cells[0].n === "1" && again.ok && again.rev === after.rev && codesOf(after)[0] === "u = 2" && after.content.cells[0].n == null,
      "W4b: after a local save a current write returns the revision it actually saved", { again, read: codesOf(after) });
    // The holder must preserve even a count-only replacement, then compare against that revision.
    const result = (n) => ({ output_type: "execute_result", execution_count: n, data: { "text/plain": "6" }, metadata: {} });
    const doc = (n, out) => ({ cells: [{ id: "use", code: "y + 1", n, outputs: [result(out)] }, { id: "def", code: "y = 5" }] });
    const first = await write(A, p, doc(9, 7), after.rev);
    await A.go(`${base}?nb=${ref}&reactive=1`);
    await A.until(`!!(${NB}.store.writer && ${NB}.store.ready)`);
    const second = await write(A, p, doc(8, 6), first.rev);
    const kept = await read(A, p);
    check(first.ok && second.ok && second.rev === kept.rev && +kept.content.cells[0].n === 8 && kept.content.cells[0].outputs[0].execution_count === 6,
      "W4c: whole writes compare and preserve independent cell and result counts", { first, second });
    await A.ev(`(async () => { const nb = ${NB}; await nb.runAll(); await nb.saved(); })()`);
    const run = await read(A, p);
    // A version with an insertion is already in history when the editor saves from the old base.
    await A.ev(`(async () => {
      const nb = ${NB}, st = nb.store, base = nb.snapshot();
      const cells = [{ id: "intro", type: "markdown", code: "# Intro" }, { id: "new", code: "z = 1" }, ...base.cells];
      await st.t1({ ...base, baseRev: ${run.rev}, cells }, base, true, true);
      nb.setMeta({ tag: "local" });
      await nb.saved();
    })()`);
    const merged = await read(A, p);
    const next = await write(A, p, nbJson(["u = 3"]), merged.rev);
    check(J(run.content.cells.map(c => c.n)) === '["1","2"]' && run.content.cells[0].outputs[0]?.execution_count === 1,
      "W4d: after Run all, the journal stores positions", run.content.cells);
    check(J(merged.content.cells.map(c => c.n)) === '[null,"1","2","3"]' && merged.content.cells[2].outputs[0]?.execution_count === 2 && next.ok,
      "W4e: a journal merge renumbers before saving and accepts a write based on that revision", { next, cells: merged.content.cells });
    // #15454: what the tab showing it has of a cell and the write doesn't name (its run time, its metadata) goes too, as
    // with no tab showing it: kept, the record was not the document written, and a saved write was answered "busy"
    const full = await read(A, p), ran = [{ id: "a", code: "sum(range(10))", metadata: { tags: ["t"] } }, { id: "b", code: "2 + 2" }];
    const w0 = await write(A, p, { cells: ran }, full.rev);
    await A.ev(`(async () => { const nb = ${NB}; await nb.runAll(); await nb.saved(); })()`);
    const timed = await read(A, p);
    const w1 = await write(A, p, { cells: ran.map(({ id, code }) => ({ id, code })) }, timed.rev);
    const bare = await read(A, p);
    check(w0.ok && timed.content.cells.every((c) => typeof c.ms === "number" && c.outputs.length) && timed.content.cells[0].metadata?.tags,
      "W4f: after Run all, the cells have outputs, run times and metadata", { w0, cells: timed.content.cells });
    check(w1.ok && w1.rev === bare.rev && bare.content.cells.length === 2 && bare.content.cells.every((c) => c.ms == null && !c.metadata && !c.outputs?.length),
      "W4f: …and a whole write that names none of them is confirmed, and none is kept", { w1, cells: bare.content.cells });
    // and the rest of what that tab keeps in its own form: the mark on outputs made on another computer (none here to
    // draw again), the "run by hand" mark (its look too), a line end of CR LF, and a notebook of no cells
    const marked = [{ id: "a", code: "import json", metadata: { sagebrush: { hostOutputs: true, manual: true } } }];
    const w2a = await write(A, p, { cells: marked }, bare.rev);
    const look = () => A.ev(`document.querySelector("#cells .cell").classList.contains("manual")`);
    const by = await look(), w2b = await write(A, p, { cells: [{ id: "a", code: "import json" }] }, w2a.rev), plain = await read(A, p);
    check(w2a.ok && by && w2b.ok && !plain.content.cells[0].metadata && !(await look()), "W4g: a write without a cell's marks is confirmed, and they go", { w2a, by, w2b, cells: plain.content.cells });
    const w3 = await write(A, p, { cells: [{ id: "a", code: "x = 1\r\ny = 2\rz = 3" }] }, w2b.rev), lf = await read(A, p);
    check(w3.ok && lf.content.cells[0].code === "x = 1\ny = 2\nz = 3", "W4h: a write with CR LF line ends is confirmed", { w3, cells: lf.content?.cells });
    const w4 = await write(A, p, { cells: [] }, lf.rev), none = await read(A, p);
    check(w4.ok && none.content.cells.length === 1 && none.content.cells[0].code === "", "W4i: a write of no cells is confirmed: one empty cell", { w4, cells: none.content?.cells });
  }
  // W4j-W4o: a whole write that takes a cell's marks away, in the tab showing it and in one that follows
  const opened = async (x, ref) => { await x.go(`${base}?nb=${ref}&reactive=1`); return x.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready && ${NB}.reactive)`, 15000); };
  // (its first load may save: the revision read again)
  const revOf = async (p) => (await read(A, p)).rev;
  const manual = { sagebrush: { manual: true } };
  const seen = (x, i) => x.ev(`(() => { const c = ${NB}.cells()[${i}]; return { manual: c.el.classList.contains("manual"), title: c.runb.title, time: c.time.textContent + " | " + c.time.title }; })()`);
  // W4j: never run, the manual cell's old code isn't run by the write that replaces it (what it reads deleted with it)
  for (const by of ["as opened", "marked in the page"]) {
    const p = `/w4j-${by.replaceAll(" ", "-")}.ipynb`;
    await create(A, p, nbJson([]));
    const cells = [{ id: "a", code: "x = 1" }, { id: "b", code: "print('old')\ny = x", ...(by === "as opened" ? { metadata: manual } : {}) }];
    await write(A, p, { cells }, await revOf(p));
    const writer = await opened(A, await refOf(A, p));
    await A.ev(`(async () => {
      const nb = ${NB}, h = nb.reactive.host, f = h.execute.bind(h);
      window.__sent = [];
      h.execute = (id, code, ...r) => { window.__sent.push(code); return f(id, code, ...r); };
      await nb.reactive.plan([]);
      if (${by !== "as opened"}) nb.setManual(nb.cells()[1], true);
      await nb.saved();
    })()`);
    const r = await read(A, p), w = await write(A, p, { cells: [{ id: "b", code: "print('new')" }] }, r.rev);
    await A.ev(`${NB}.reactive.plan([])`);
    await sleep(1000);
    const after = await read(A, p), sent = await A.ev("window.__sent");
    check(writer && r.content.cells[1].metadata?.sagebrush?.manual && w.ok && w.rev === after.rev && !sent.length && codesOf(after)[0] === "print('new')",
      `W4j: a manual cell (${by}) replaced: its old code isn't run, and nothing is saved after the write`, { writer, w, rev: after.rev, sent });
  }
  // W4k: a raw cell's text is kept as given, with no tab showing it and in one that does, also once another cell is edited
  {
    const p = "/w4k.ipynb", raw = (code) => ({ id: "raw", type: "raw", code });
    await create(A, p, nbJson(["1"]));
    const w = await write(A, p, { cells: [raw("a\r\nb\rc"), { id: "c", code: "1" }] }, await revOf(p)), shut = await read(A, p);
    check(w.ok && codesOf(shut)[0] === "a\r\nb\rc", "W4k: a raw cell's line ends are kept, no tab showing it", { w, codes: codesOf(shut) });
    const writer = await opened(A, await refOf(A, p));
    const w2 = await write(A, p, { cells: [raw("d\r\ne\rf"), { id: "c", code: "1" }] }, await revOf(p));
    await A.ev(`(async () => { const nb = ${NB}; nb.setInput(nb.cells()[1], "2"); await nb.saved(); })()`);
    const open = await read(A, p);
    await A.ev(`(async () => { const nb = ${NB}; nb.setInput(nb.cells()[0], "typed"); await nb.saved(); })()`);
    const typed = await read(A, p);
    check(writer && w2.ok && J(codesOf(open)) === J(["d\r\ne\rf", "2"]) && codesOf(typed)[0] === "typed", "W4k: …and in the tab that shows it, until it is edited", { writer, w2, open: codesOf(open), typed: codesOf(typed) });
  }
  // W4l: a tab that follows drops them too
  {
    const p = "/w4l.ipynb";
    await create(A, p, nbJson(["1"]));
    await write(A, p, { cells: [{ id: "a", code: "x = 1", ms: 20, metadata: manual }] }, await revOf(p));
    const ref = await refOf(A, p), writer = await opened(A, ref), F = await tab(`${base}?nb=${ref}&reactive=1`);
    tabs.push(F);
    const cell = () => F.ev(`(() => { const { ms = null, metadata = null } = ${NB}.snapshot().cells[0]; return { ms, metadata }; })()`);
    const follows = await F.until(`${NB}.store.readOnly === "other" && !!${NB}.reactive`), had = await cell(), was = await seen(F, 0);
    const w2 = await write(A, p, { cells: [{ id: "a", code: "x = 2" }] }, await revOf(p));
    const got = await F.until(`${NB}.snapshot().cells[0].code === "x = 2"`, 10000), has = await cell(), look = await seen(F, 0);
    check(writer && follows && had.ms === 20 && had.metadata && was.manual && w2.ok && got && has.ms === null && has.metadata === null && !look.manual && look.title === "Run (Shift+Enter)",
      "W4l: a tab that follows drops the replaced cell's manual mark and run time", { writer, follows, had, was, w2, got, has, look });
    await F.close();
  }
  // W4p: in a tab that follows, a raw cell's text goes when code replaces it, and a run time when raw text does
  {
    const p = "/w4p.ipynb";
    await create(A, p, nbJson(["1"]));
    await write(A, p, { cells: [{ id: "a", type: "raw", code: "x = 1\r\nprint(x)" }, { id: "b", code: "x = 1", ms: 20, metadata: manual }] }, await revOf(p));
    const ref = await refOf(A, p), writer = await opened(A, ref), F = await tab(`${base}?nb=${ref}&reactive=1`);
    tabs.push(F);
    const follows = await F.until(`${NB}.store.readOnly === "other" && !!${NB}.reactive`), had = await F.ev(`${NB}.snapshot().cells[1].ms`);
    const step = async (cells, type) => {
      const w = await write(A, p, { cells }, await revOf(p));
      await F.until(`${NB}.cells()[1].type === ${J(type)}`, 10000);
      return w.ok;
    };
    const ok1 = await step([{ id: "a", code: "print(42)" }, { id: "b", type: "raw", code: "notes" }], "raw");
    const ok2 = await step([{ id: "a", code: "print(42)" }, { id: "b", code: "x = 2" }], "code");
    const there = await F.ev(`${NB}.snapshot().cells.map(({ code, ms = null }) => ({ code, ms }))`);
    check(writer && follows && had === 20 && ok1 && ok2 && J(there) === J([{ code: "print(42)", ms: null }, { code: "x = 2", ms: null }]),
      "W4p: a tab that follows keeps no raw text of a cell made code, nor its run time from before it was raw", { writer, follows, had, ok1, ok2, there });
    await F.close();
  }
  // W4q: a manual cell that changes a list, replaced: a Run of the list's reader runs the new code first, never the old
  {
    const p = "/w4q.ipynb";
    await create(A, p, nbJson(["1"]));
    const cells = [{ id: "a", code: "v = []" }, { id: "b", code: "v.append(1)", metadata: manual }, { id: "c", code: "print(v)" }];
    await write(A, p, { cells }, await revOf(p));
    const writer = await opened(A, await refOf(A, p));
    cells[1] = { id: "b", code: "v.append(2)", metadata: { tags: ["edited"] } };
    const w = await write(A, p, { cells }, await revOf(p));
    const got = await A.ev(`(async () => { const nb = ${NB}; await nb.run(nb.cells()[2]); await nb.saved(); return { out: nb.cells()[2].out.textContent.trim(), stale: [...nb.reactive.stale] }; })()`);
    check(writer && w.ok && got.out === "[2]" && !got.stale.length, "W4q: a manual cell changing a list, replaced: running the list's reader runs the new code first", { writer, w, got });
  }
  // W4m: what the writer's tab says of a manual cell goes with its mark, and comes with it
  {
    const p = "/w4m.ipynb";
    await create(A, p, nbJson(["1"]));
    await write(A, p, { cells: [{ id: "a", code: "x = 1" }, { id: "b", code: "y = x", metadata: manual }] }, await revOf(p));
    const writer = await opened(A, await refOf(A, p));
    await A.ev(`(async () => { const nb = ${NB}; await nb.runAll(); nb.setInput(nb.cells()[0], "x = 2"); await nb.run(nb.cells()[0]); await nb.saved(); })()`);
    const r = await read(A, p), was = await seen(A, 1);
    const w = await write(A, p, { cells: r.content.cells.map(({ metadata: _m, ...c }) => c) }, r.rev), now = await seen(A, 1);
    check(writer && was.manual && /a manual cell/.test(was.time) && w.ok && !now.manual && /^stale/.test(now.time) && !/manual/.test(now.time), "W4m: a stale manual cell's mark gone: still stale, no longer said to be manual", { writer, was, w, now });
    const w2 = await write(A, p, { cells: [{ id: "a", code: "x = 2" }, { id: "new", code: "z = x", metadata: manual }] }, w.rev), inserted = await seen(A, 1);
    check(w2.ok && inserted.manual, "W4m: a manual cell a write inserts looks manual at once", { w2, inserted });
    await A.ev(`(async () => { const nb = ${NB}; nb.setManual(nb.cells()[1], true); await nb.saved(); })()`);
    const had = await seen(A, 1), w3 = await write(A, p, { cells: [{ id: "new", type: "raw", code: "text" }] }, await revOf(p)), raw = await seen(A, 0);
    const w4 = await write(A, p, { cells: [{ id: "new", code: "z = 1" }] }, w3.rev), code = await seen(A, 0);
    check(had.manual && w3.ok && !raw.manual && w4.ok && !code.manual && code.title === "Run (Shift+Enter)", "W4m: a manual cell replaced by raw text, then by code: no manual look left", { had, w3, raw, w4, code });
  }
  // W4n: a run time given as undefined is none, as one left out
  {
    const p = "/w4n.ipynb";
    await create(A, p, nbJson(["1"]));
    await write(A, p, { cells: [{ id: "a", code: "x = 1", ms: 20 }] }, await revOf(p));
    const writer = await opened(A, await refOf(A, p)), had = (await read(A, p)).content.cells[0].ms;
    const w2 = await A.ev(`${W}.write(${J(p)}, { cells: [{ id: "a", code: "x = 1", ms: undefined }] }, { base: ${await revOf(p)} }).then(() => ({ ok: true }), (e) => ({ ok: false, code: e.code }))`);
    const r = await read(A, p);
    check(writer && had === 20 && w2.ok && r.content.cells[0].ms == null, "W4n: a write whose ms is undefined is confirmed, the run time gone", { writer, had, w2, cells: r.content.cells });
  }
  // W4o: outputs kept, their mark (made on another computer) not named: drawn again at once as this page draws any
  // unmarked HTML, made safe, the same as when the notebook is next opened
  {
    const p = "/w4o.ipynb";
    await create(A, p, nbJson(["1"]));
    const html = '<b id="hostmark" onclick="window.__bad = 1">h</b><img src="data:," onerror="window.__bad = 1"><script>window.__bad = 1</script>';
    const cell = { id: "a", code: "f()", outputs: [{ output_type: "display_data", data: { "text/html": html, "text/plain": "h" }, metadata: {} }] };
    const drawn = () => A.ev(`(() => { const o = ${NB}.cells()[0].out, h = o.querySelector(".html-out"); return { hosts: o.querySelectorAll("sb-host-output").length, html: h?.innerHTML ?? null, bad: window.__bad ?? null }; })()`);
    await write(A, p, { cells: [{ ...cell, metadata: { sagebrush: { hostOutputs: true } } }] }, await revOf(p));
    const writer = await opened(A, await refOf(A, p));
    const isolated = await drawn(), w2 = await write(A, p, { cells: [cell] }, await revOf(p));
    await sleep(300);
    const now = await drawn(), r = await read(A, p);
    await opened(A, await refOf(A, p));
    const next = await drawn();
    check(writer && isolated.hosts === 1 && isolated.html === null && w2.ok && !r.content.cells[0].metadata && J(r.content.cells[0].outputs) === J(cell.outputs)
      && now.hosts === 0 && /<b[^>]*>h<\/b>/.test(now.html ?? "") && !/onclick|onerror|<script/i.test(now.html) && now.bad === null && next.html === now.html && next.hosts === 0,
      "W4o: a marked cell's outputs kept by a write that names no metadata: drawn again unmarked, through the safe HTML path", { writer, isolated, w2, now, next, cell: r.content.cells[0] });
  }
  // W3b: open an imported notebook as its writer. The prompt is [1], the cell count 9 and the result count 7.
  {
    const p = "/w3b.ipynb";
    const result = { output_type: "execute_result", execution_count: 7, data: { "text/plain": "6" }, metadata: {} };
    await create(A, p, { cells: [{ id: "imported", cell_type: "code", source: "2 * 3", metadata: {}, execution_count: 9, outputs: [result] }] });
    const ref = await refOf(A, p);
    await A.go(`${base}?nb=${ref}&reactive=1`);
    const writer = await A.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready)`, 15000);
    const r = await read(A, p);
    const before = r.content.cells[0];
    const opened = await A.ev(`${NB}.reactiveOn && ${NB}.cells()[0].n.textContent === "[1]" && ${NB}.cells()[0].out.textContent.trim() === "6"`);
    const w = await write(A, p, { ...r.content, cells: [{ ...before, code: "3 + 3" }] }, r.rev);
    const after = await read(A, p);
    const saved = after.content.cells[0];
    check(writer && opened && +before.n === 9 && before.outputs[0]?.execution_count === 7 && w.ok && w.rev === after.rev &&
      saved.code === "3 + 3" && +saved.n === 9 && saved.outputs[0]?.output_type === "execute_result" && saved.outputs[0].execution_count === 7,
      "W3b: a code edit at the current revision preserves the imported result count", { writer, opened, before, w, saved });
  }
  // ---- the holder's protocol (design r3): S1 writer lifetime, S2 validation and the grant, S3 one outcome per request,
  // the ok always read from the record, and the workspace's lock never held across the exchange
  // (a tab's holder held at a stage: "prepare" (after its save of what was typed), "commit", "wrote" (saved, before
  // its answer); every stage counted)
  const pauseAt = (x, stage) => x.ev(`(() => { window.__wp = { hits: {}, stop: ${J(stage)}, at: null, go: null, req: null }; window.__sbTestWritePause = (s, req) => { const w = window.__wp; w.hits[s] = (w.hits[s] ?? 0) + 1; w.req = req; if (w.stop === s) return new Promise((r) => { w.at = s; w.go = r; }); return null; }; return true; })()`);
  const resume = (x) => x.ev(`(() => { const w = window.__wp; w.stop = null; w.go?.(); return true; })()`);
  const typeIn = async (x, text) => {
    await x.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await x.send("Page.bringToFront");
    const at = await x.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return { x: b.left + b.width - 6, y: b.top + b.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await x.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    for (const c of text) {
      await x.send("Input.dispatchKeyEvent", { type: "keyDown", key: c, code: /\d/.test(c) ? "Digit" + c : "", text: c });
      await x.send("Input.dispatchKeyEvent", { type: "keyUp", key: c, code: /\d/.test(c) ? "Digit" + c : "" });
    }
  };
  const writerOf = (x) => x.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready)`, 15000);
  const rec = (x, ref) => x.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(ref)}); g.onsuccess = () => { ok(g.result ? { rev: g.result.rev, codes: g.result.cells.map((c) => c.code) } : null); r.result.close(); }; }; })`);
  // (the agent's write started, not awaited: its outcome kept in the page)
  const startWrite = (x, p, doc, b, k) => x.ev(`(() => { window.__w ??= {}; window.__w[${J(k)}] = null; ${W}.write(${J(p)}, ${J(doc)}, { base: ${b} }).then((r) => { window.__w[${J(k)}] = { ok: true, rev: r.rev }; }, (e) => { window.__w[${J(k)}] = { ok: false, code: e.code ?? null, msg: e.message }; }); return true; })()`);
  const outcome = async (x, k, ms = 30000) => { await x.until(`window.__w?.[${J(k)}] != null`, ms); return x.ev(`window.__w?.[${J(k)}] ?? null`); };
  // (a holder of a new notebook: tab x shows it as its writer)
  const held = async (p, codes) => {
    await create(A, p, nbJson(codes));
    const ref = await refOf(A, p);
    const B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    return { ref, B, writer: await writerOf(B) };
  };

  // W5 (S1): the holder held after its save (prepare) while the person takes the notebook over in another tab: the
  // holder answers nothing it applied (it never reaches commit), the person's text is kept, and the request ends as a
  // conflict (what it was made from is no longer there)
  {
    const p = "/w5.ipynb";
    const { ref, B, writer } = await held(p, ["v = 1"]);
    const C = await tab(`${base}?nb=${ref}`);
    tabs.push(C);
    const follows = await C.until(`!!(${NB}.store.journaled && ${NB}.store.readOnly === "other")`, 15000);
    await pauseAt(B, "prepare");
    const r = await read(A, p);
    await startWrite(A, p, nbJson(["v = 2  # agent"]), r.rev, "w5");
    const paused = await B.until(`window.__wp.at === "prepare"`, 10000);
    await typeIn(C, "7");
    const took = await C.until(`!!(${NB}.store.writer && ${NB}.store.ready && ${NB}.snapshot().cells[0]?.code.includes("7"))`, 15000);
    await resume(B);
    const o = await outcome(A, "w5");
    await sleep(800);
    const rc = await rec(A, ref), commits = await B.ev(`window.__wp.hits.commit ?? 0`), shownC = await shown(C);
    check(writer && follows && paused && took && o && !o.ok && o.code === "conflict" && commits === 0 && rc?.codes?.[0]?.includes("7") && !/agent/.test(J([rc, shownC])), "W5: the holder held after its save while the person takes the notebook over in another tab: nothing applied there (no commit reached), the person's text kept, and the write ends as a conflict", { writer, follows, paused, took, o, commits, rc, shownC });
    await B.ev(`window.__sbTestWritePause = null`);
    await C.close(); await B.close();
  }
  // W5d: an agent's write whose save fails (the workspace's lock held elsewhere past the save's 10 s, its version already
  // in the history) is taken back; what the person typed meanwhile stays, there and once saved and opened again, in
  // cells the write left alone, changed and added; nothing of the write does in the cells not typed in
  {
    const k = "w5d", p = "/w5d.ipynb";
    await create(A, p, nbJson(["1"]));
    const cells = [{ id: "x", code: "x = 1" }, { id: "y", code: "y = 1" }, { id: "z", code: "z = 1" }, { id: "gone", code: "g = 1" }, { id: "raw", type: "raw", code: "a\r\nb\rc" }];
    await write(A, p, { cells }, await revOf(p));
    const ref = await refOf(A, p), B = await tab(`${base}?nb=${ref}`);
    tabs.push(B);
    const writer = await B.until(`!!(${NB}.store.journaled && ${NB}.store.writer && ${NB}.store.ready && ${NB}.store.history?.head())`, 15000);
    const r = await read(A, p);
    await pauseAt(B, "commit");
    const marks = { tags: ["agent"] }, [x, y, z, , ...rest] = cells;
    const doc = { tag: "agent", cells: [{ ...x, code: "x = 2", metadata: marks }, { ...y, metadata: marks }, { ...z, code: "z = 2", metadata: marks }, { id: "new", code: "n = 1" }, { id: "new2", code: "m = 1" }, ...rest] };
    await A.ev(`(() => { window.__w ??= {}; window.__w[${J(k)}] = null; window.__sbTestWs.asAgent(${J(AUTHOR)}).write(${J(p)}, ${J(doc)}, { base: ${r.rev} }).then((r) => { window.__w[${J(k)}] = { ok: true, rev: r.rev }; }, (e) => { window.__w[${J(k)}] = { ok: false, code: e.code ?? null, msg: e.message }; }); return true; })()`);
    const paused = await B.until(`window.__wp.at === "commit"`, 10000);
    const C = await tab(base);
    tabs.push(C);
    // (its version kept first, then the lock taken, then its record's save asked for)
    const versions = `${NB}.store.history.versions().length`, had = await B.ev(versions);
    await B.ev(`(window.sagebrush.notebook.store.t2Hold = new Promise((go) => { window.__t2 = go; }), true)`);
    await resume(B);
    const applied = await B.until(`${NB}.snapshot().cells[0].code === "x = 2" && ${versions} > ${had}`, 5000);
    await C.ev(`new Promise((had) => { navigator.locks.request("sagebrush-workspace", () => new Promise((go) => { window.__letGo = go; had(true); })); })`);
    await B.ev(`(window.sagebrush.notebook.store.t2Hold = null, window.__t2(), true)`);
    // (typed as the save fails, before the write is taken back: any earlier than half a second, and a next save has it)
    await B.ev(`(() => { const off = ${NB}.on("saved", (s) => { if (!/^not saved/.test(s)) return; off(); for (const [id, more] of [["x", "  # mine"], ["y", "  # keep this note"], ["new", "  # and this"]]) { const c = ${NB}.cells().find((c) => c.id === id); c.ta.value += more; c.ta.dispatchEvent(new Event("input", { bubbles: true })); } }); return true; })()`);
    const back = await B.until(`${NB}.snapshot().cells.some((c) => c.code === "z = 1")`, 15000);
    await C.ev(`(window.__letGo(), true)`);
    const o = await outcome(A, k, 60000);
    await B.ev(`(async () => { for (let i = 0; i < 5; i++) { try { await ${NB}.saved(); return true; } catch { await new Promise((r) => setTimeout(r, 500)); } } return false; })()`);
    const want = [["x", "x = 2  # mine"], ["y", "y = 1  # keep this note"], ["z", "z = 1"], ["gone", "g = 1"], ["new", "n = 1  # and this"], ["raw", "a\r\nb\rc"]].sort();
    const is = (d) => J(d.cells.map((c) => [c.id, c.code]).sort()) === J(want) && d.cells.every((c) => c.id === "x" || !c.metadata) && d.tag === undefined;
    const now = await B.ev(`${NB}.snapshot()`), kept = (await read(A, p)).content;
    await B.close();
    const D = await tab(`${base}?nb=${ref}`);
    tabs.push(D);
    const next = await D.ev(`${NB}.snapshot()`);
    check(writer && paused && applied && back && o && !o.ok && is(now) && is(kept) && is(next), "W5d: an agent's write whose save fails is taken back, and what the person typed just before it failed stays", { writer, paused, applied, back, o, now: now.cells, tag: now.tag, kept: is(kept), next: is(next) });
    await D.close(); await C.close();
  }
  // W5b (S1): the holder held at the commit (after "ready") while the person takes the notebook over: it applies
  // nothing (its page never shows the agent's text), and the write then ends as a conflict
  {
    const p = "/w5b.ipynb";
    const { ref, B, writer } = await held(p, ["h = 1"]);
    const C = await tab(`${base}?nb=${ref}`);
    tabs.push(C);
    const follows = await C.until(`!!(${NB}.store.journaled && ${NB}.store.readOnly === "other")`, 15000);
    await pauseAt(B, "commit");
    // (whether B's page ever shows the agent's text, looked at every 20 ms from now on)
    await B.ev(`(() => { window.__sawAgent = false; window.__look = setInterval(() => { if (J2(${NB}.snapshot()).includes("# agent")) window.__sawAgent = true; }, 20); function J2(x) { return JSON.stringify(x); } return true; })()`);
    const r = await read(A, p);
    await startWrite(A, p, nbJson(["h = 2  # agent"]), r.rev, "w5b");
    const paused = await B.until(`window.__wp.at === "commit"`, 10000);
    await typeIn(C, "4");
    const took = await C.until(`!!(${NB}.store.writer && ${NB}.store.ready && ${NB}.snapshot().cells[0]?.code.includes("4"))`, 15000);
    await resume(B);
    const o = await outcome(A, "w5b");
    await sleep(1000);
    const saw = await B.ev(`(() => { clearInterval(window.__look); return window.__sawAgent; })()`);
    const rc = await rec(A, ref);
    check(writer && follows && paused && took && saw === false && o && !o.ok && o.code === "conflict" && rc?.codes?.[0]?.includes("4") && !/agent/.test(J(rc)), "W5b: the holder held at the commit while the person takes the notebook over: nothing applied there (its page never shows the agent's text), the person's text kept, and the write ends as a conflict", { writer, follows, paused, took, saw, o, rc });
    await B.ev(`window.__sbTestWritePause = null`);
    await C.close(); await B.close();
  }
  // W6 (S2): messages on the notebook's channel that aren't a whole write's exact shape get no answer and change
  // nothing; and a grant withdrawn while the holder prepares: no commit, nothing written
  {
    const p = "/w6.ipynb";
    const { ref, B, writer } = await held(p, ["s = 1"]);
    const r = await read(A, p);
    const lock = "sagebrush-nb-writer:" + ref;
    const big = { cells: Array.from({ length: 10001 }, () => ({ type: "code", code: "" })) };
    const bad = [
      { t: "write", req: "a1", ref, doc: { cells: [] } },
      { t: "write", req: "a2", ref, doc: { cells: [] }, base: r.rev, extra: 1 },
      { t: "write", req: "a3", ref, doc: big, base: r.rev },
      { t: "write", req: "a4", ref: "another", doc: { cells: [] }, base: r.rev },
      { t: "write", req: "a5", ref, doc: { cells: [] }, base: -1 },
      { t: "write", req: "x".repeat(65), ref, doc: { cells: [] }, base: r.rev },
      { t: "write", req: "a7", ref, doc: { cells: [{ type: "code", code: 5 }] }, base: r.rev },
      { t: "commit", req: "never-asked", ref },
      { t: "commit", req: "a8", ref, extra: true },
    ];
    const heard = await A.ev(`new Promise((ok) => { const ch = new BroadcastChannel(${J(lock)}), got = []; ch.onmessage = (e) => got.push(e.data); for (const m of ${J(bad)}) ch.postMessage(m); setTimeout(() => { ch.close(); ok(got); }, 1500); })`);
    const rc = await rec(A, ref);
    check(writer && heard.length === 0 && rc?.rev === r.rev && J(rc.codes) === J(["s = 1"]), "W6: messages that aren't a whole write's exact shape (missing or extra keys, too many cells, another notebook, a bad base or request id, a cell's text not a string, a commit never asked) get no answer and change nothing", { heard, rc });
    // (the grant withdrawn while the holder prepares: the write's own check before the commit refuses it)
    await pauseAt(B, "prepare");
    await A.ev(`(() => { window.__revoked = false; window.__w ??= {}; window.__w.w6 = null; window.__sbTestWs.write(${J(p)}, ${J(nbJson(["s = 2  # agent"]))}, { base: ${r.rev}, admit: () => { if (window.__revoked) throw new Error("not allowed any more (test)"); } }).then((x) => { window.__w.w6 = { ok: true, rev: x.rev }; }, (e) => { window.__w.w6 = { ok: false, msg: e.message }; }); return true; })()`);
    const paused = await B.until(`window.__wp.at === "prepare"`, 10000);
    await A.ev(`window.__revoked = true`);
    await resume(B);
    const o = await outcome(A, "w6");
    await sleep(6000); // (past the holder's wait for a commit)
    const rc2 = await rec(A, ref), commits = await B.ev(`window.__wp.hits.commit ?? 0`);
    check(paused && o && !o.ok && /not allowed any more/.test(o.msg ?? "") && commits === 0 && rc2?.rev === r.rev && J(rc2.codes) === J(["s = 1"]), "W6: the grant withdrawn while the holder prepares: no commit sent, nothing written, the write refused", { paused, o, commits, rc2 });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W7 (S3): the holder commits and saves, its answer held past the wait (5 s): the write is answered ok from the
  // record, with that one revision; the late answer changes nothing
  {
    const p = "/w7.ipynb";
    const { ref, B, writer } = await held(p, ["t = 1"]);
    const r = await read(A, p);
    await pauseAt(B, "wrote");
    await startWrite(A, p, nbJson(["t = 2  # agent"]), r.rev, "w7");
    const paused = await B.until(`window.__wp.at === "wrote"`, 10000);
    const o = await outcome(A, "w7", 20000);
    const rc = await rec(A, ref);
    await resume(B);
    await sleep(1000);
    const rc2 = await rec(A, ref);
    check(writer && paused && o?.ok && o.rev === r.rev + 1 && rc?.rev === r.rev + 1 && J(rc.codes) === J(["t = 2  # agent"]) && J(rc2) === J(rc), "W7: the holder's answer held past the wait: the write is answered ok from the record, exactly one new revision, and the late answer changes nothing", { paused, o, base: r.rev, rc, rc2 });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W8 (S3): two writes from the same revision at once: one is saved, the other is a conflict
  {
    const p = "/w8.ipynb";
    const { ref, B, writer } = await held(p, ["k = 1"]);
    const r = await read(A, p);
    await startWrite(A, p, nbJson(["k = 2  # first"]), r.rev, "w8a");
    await startWrite(A, p, nbJson(["k = 3  # second"]), r.rev, "w8b");
    const a = await outcome(A, "w8a"), b = await outcome(A, "w8b");
    const rc = await rec(A, ref);
    const won = a?.ok ? "k = 2  # first" : "k = 3  # second";
    check(writer && [a, b].filter((x) => x?.ok).length === 1 && [a, b].filter((x) => x && !x.ok && x.code === "conflict").length === 1 && rc?.rev === r.rev + 1 && rc.codes[0] === won, "W8: two writes from the same revision at once: exactly one saved, the other a conflict", { a, b, rc });
    await B.close();
  }
  // W9: a forged "wrote" for a write under way is no ok: the write ends only once the record holds it
  {
    const p = "/w9.ipynb";
    const { ref, B, writer } = await held(p, ["f = 1"]);
    const r = await read(A, p);
    await pauseAt(B, "prepare");
    await startWrite(A, p, nbJson(["f = 2  # agent"]), r.rev, "w9");
    const paused = await B.until(`window.__wp.at === "prepare"`, 10000);
    const req = await B.ev(`window.__wp.req`);
    await A.ev(`(() => { const ch = new BroadcastChannel(${J("sagebrush-nb-writer:" + ref)}); ch.postMessage({ t: "wrote", req: ${J(req)}, rev: ${r.rev + 1} }); ch.close(); return true; })()`);
    await sleep(1500);
    const early = await A.ev(`window.__w.w9`);
    await resume(B);
    const o = await outcome(A, "w9", 40000);
    const rc = await rec(A, ref);
    check(writer && paused && early === null && o?.ok && rc?.rev === r.rev + 1 && J(rc.codes) === J(["f = 2  # agent"]), "W9: a forged \"wrote\" for a write under way is no ok: it is answered only once the record holds the write", { paused, early, o, rc });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W10: while a holder is held in the middle of a write, another change of the workspace goes through at once
  {
    const p = "/w10.ipynb";
    const { ref, B, writer } = await held(p, ["g = 1"]);
    const r = await read(A, p);
    await pauseAt(B, "prepare");
    await startWrite(A, p, nbJson(["g = 2  # agent"]), r.rev, "w10");
    const paused = await B.until(`window.__wp.at === "prepare"`, 10000);
    const t0 = Date.now();
    const made = await A.ev(`Promise.race([${W}.mkdir("/w10-other").then(() => "made", (e) => "ERR " + e.message), new Promise((r) => setTimeout(() => r("blocked"), 3000))])`);
    const ms = Date.now() - t0;
    await resume(B);
    const o = await outcome(A, "w10");
    check(writer && paused && made === "made" && o?.ok, `W10: with a holder held in the middle of a write, another workspace change goes through (${ms} ms), and the write then completes`, { paused, made, ms, o });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
    void ref;
  }
  // W5c (S1, the whole document): the holder held at the commit while the person changes only the notebook's metadata
  // there and it is saved: the document shown is no longer the one it got ready on, so nothing is applied (its page
  // never shows the agent's text), the person's document stays whole, and the write is a conflict
  {
    const p = "/w5c.ipynb";
    const { ref, B, writer } = await held(p, ["c = 1"]);
    await pauseAt(B, "commit");
    await B.ev(`(() => { window.__sawAgent = false; window.__look = setInterval(() => { if (JSON.stringify(${NB}.snapshot()).includes("# agent")) window.__sawAgent = true; }, 20); return true; })()`);
    const r = await read(A, p);
    await startWrite(A, p, nbJson(["c = 2  # agent"]), r.rev, "w5c");
    const paused = await B.until(`window.__wp.at === "commit"`, 10000);
    await B.ev(`(async () => { ${NB}.setMeta({ tag: "person" }); ${NB}.flush(); await ${NB}.saved(); return true; })()`);
    const metaSaved = await B.until(`new Promise((ok) => { const q = indexedDB.open("sagebrush"); q.onsuccess = () => { const g = q.result.transaction("notebooks").objectStore("notebooks").get(${J(ref)}); g.onsuccess = () => { ok(g.result?.tag === "person"); q.result.close(); }; }; })`, 10000);
    await resume(B);
    const o = await outcome(A, "w5c");
    await sleep(800);
    const saw = await B.ev(`(() => { clearInterval(window.__look); return window.__sawAgent; })()`);
    const rc = await rec(A, ref), tag = await B.ev(`new Promise((ok) => { const q = indexedDB.open("sagebrush"); q.onsuccess = () => { const g = q.result.transaction("notebooks").objectStore("notebooks").get(${J(ref)}); g.onsuccess = () => { ok(g.result?.tag ?? null); q.result.close(); }; }; })`);
    check(writer && paused && metaSaved && saw === false && o && !o.ok && o.code === "conflict" && J(rc?.codes) === J(["c = 1"]) && tag === "person", "W5c: the holder held at the commit while the person changes only the notebook's metadata there, saved: nothing applied (its page never shows the agent's text), the person's document whole, and the write a conflict", { writer, paused, metaSaved, saw, o, rc, tag });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W9b, W9c (the ok is the whole document at a newer revision): forged "wrote" answers for a write under way are no ok
  // when the record still is at the base (an identical request), or holds the same sources with other outputs
  {
    const p = "/w9b.ipynb";
    const { ref, B, writer } = await held(p, ["e = 1"]);
    const r = await read(A, p);
    // (the document exactly as read: the same cells, ids included)
    const same = r.content?.json ?? r.content;
    await pauseAt(B, "prepare");
    await A.ev(`(() => { window.__w ??= {}; window.__w.w9b = null; ${W}.write(${J(p)}, ${J(same)}, { base: ${r.rev} }).then((x) => { window.__w.w9b = { ok: true, rev: x.rev }; }, (e) => { window.__w.w9b = { ok: false, code: e.code ?? null, msg: e.message }; }); return true; })()`);
    const paused = await B.until(`window.__wp.at === "prepare"`, 10000);
    const req = await B.ev(`window.__wp.req`);
    await A.ev(`(() => { const ch = new BroadcastChannel(${J("sagebrush-nb-writer:" + ref)}); ch.postMessage({ t: "wrote", req: ${J(req)}, rev: ${r.rev} }); ch.close(); return true; })()`);
    await sleep(1500);
    const early = await A.ev(`window.__w.w9b`);
    await resume(B);
    const o = await outcome(A, "w9b", 40000);
    const rc = await rec(A, ref);
    check(writer && paused && early === null && (!o?.ok || (o.rev > r.rev && rc?.rev === o.rev)), "W9b: an identical write with a forged \"wrote\" while its record stays at the base: no ok (an ok only from a newer revision holding it)", { paused, early, o, base: r.rev, rc });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  {
    const p = "/w9c.ipynb";
    const { ref, B, writer } = await held(p, ["u = 1"]);
    const r = await read(A, p);
    const cur = r.content?.json ?? r.content;
    // (the agent's document: the same sources, and the notebook-level field the person is about to save, with an
    // output on its cell: it differs from what the record will hold only in that output)
    const doc = { ...cur, tag: "person", cells: cur.cells.map((c) => ({ ...c, outputs: [{ output_type: "stream", name: "stdout", text: "agent-out\n" }] })) };
    await pauseAt(B, "prepare");
    await startWrite(A, p, doc, r.rev, "w9c");
    const paused = await B.until(`window.__wp.at === "prepare"`, 10000);
    const req = await B.ev(`window.__wp.req`);
    await B.ev(`(async () => { ${NB}.setMeta({ tag: "person" }); ${NB}.flush(); await ${NB}.saved(); return true; })()`);
    await sleep(500);
    const rc0 = await A.ev(`new Promise((ok) => { const q = indexedDB.open("sagebrush"); q.onsuccess = () => { const g = q.result.transaction("notebooks").objectStore("notebooks").get(${J(ref)}); g.onsuccess = () => { ok({ rev: g.result?.rev, tag: g.result?.tag, outs: g.result?.cells?.[0]?.outputs?.length ?? 0 }); q.result.close(); }; }; })`);
    await A.ev(`(() => { const ch = new BroadcastChannel(${J("sagebrush-nb-writer:" + ref)}); ch.postMessage({ t: "wrote", req: ${J(req)}, rev: ${rc0.rev} }); ch.close(); return true; })()`);
    await sleep(1500);
    const early = await A.ev(`window.__w.w9c`);
    await resume(B);
    const o = await outcome(A, "w9c", 40000);
    check(writer && paused && rc0.rev > r.rev && rc0.tag === "person" && rc0.outs === 0 && (early === null || early.code === "conflict") && o && !o.ok, "W9c: a forged \"wrote\" while the record, at a newer revision, holds the same sources with other outputs: no ok", { paused, rc0, early, o });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W13k: a notebook with no cells left open in a tab, which shows it with one blank cell its record doesn't have: an
  // agent's write, with its author or not, is made by that tab; one made while a cell was typed there keeps the typing
  for (const how of ["with its author", "without"]) {
    const p = how === "without" ? "/w13k.ipynb" : "/w13k2.ipynb", put = how === "without" ? write : authored;
    const { B, writer } = await held(p, []);
    const shows = await B.until(`${NB}.cells().length === 1 && document.querySelectorAll("#cells .cell").length === 1`, 10000);
    const r = await read(A, p), w = await put(A, p, nbJson(["h = 1  # agent"]), r.rev), r2 = await read(A, p);
    const seen = await B.until(`${J("h = 1  # agent")} === ${NB}.snapshot().cells.map((c) => c.code) + ""`, 10000);
    check(writer && shows && r.content.cells.length === 0 && w.ok && J(codesOf(r2)) === J(["h = 1  # agent"]) && seen, `W13k: a notebook with no cells open in a tab, an agent's write ${how}: made, and shown there`, { writer, shows, w, read: codesOf(r2), shown: await shown(B) });
    await B.close();
  }
  {
    const p = "/w13k3.ipynb";
    const { B } = await held(p, []);
    const r = await read(A, p);
    await B.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.focus(); t.value = "typed = 1"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    const w = await write(A, p, nbJson(["h = 1  # agent"]), r.rev), r2 = await read(A, p);
    check(!w.ok && w.code === "conflict" && J(codesOf(r2)) === J(["typed = 1"]) && J(await shown(B)) === J(["typed = 1"]), "W13k: …typed in there just before: a conflict, and what was typed is kept", { w, read: codesOf(r2), shown: await shown(B) });
    await B.close();
  }
  // W13l: that blank cell is the record's only as it was made: of two writes from one revision, the first leaving a blank
  // cell too, one is saved; and a write is a conflict once the person has put another blank cell in its place, or has
  // typed in it, saved, cleared it and saved again
  for (const [k, first] of [["none", { cells: [] }], ["blank", nbJson([""])]]) {
    const p = `/w13l-${k}.ipynb`, { ref, B, writer } = await held(p, []), r = await read(A, p);
    await startWrite(A, p, first, r.rev, "w13l-1" + k);
    await startWrite(A, p, nbJson(["second"]), r.rev, "w13l-2" + k);
    const a = await outcome(A, "w13l-1" + k), b = await outcome(A, "w13l-2" + k), rc = await rec(A, ref);
    check(writer && a?.ok && b && !b.ok && b.code === "conflict" && rc?.rev === r.rev + 1 && !rc.codes.includes("second"), `W13l: no cells, two writes from one revision, the first with ${k === "none" ? "no cells" : "a blank one"}: one saved, the other a conflict`, { a, b, rc });
    await B.close();
  }
  for (const stage of ["prepare", "commit"]) {
    const p = `/w13l-${stage}.ipynb`, { B, writer } = await held(p, []), r = await read(A, p);
    const ids = () => B.ev(`${NB}.snapshot().cells.map((c) => c.id)`), was = await ids();
    await pauseAt(B, stage);
    await startWrite(A, p, nbJson(["h = 1  # agent"]), r.rev, "w13l-" + stage);
    const paused = await B.until(`window.__wp.at === ${J(stage)}`, 10000);
    await B.ev(`Promise.resolve(${NB}.applyEdits({ insert: [{ id: "minenow", code: "", after: null }], remove: ${J(was)} }, { run: false })).then(() => true)`);
    const put = await ids();
    await resume(B);
    const o = await outcome(A, "w13l-" + stage), end = await ids();
    check(writer && paused && J(put) !== J(was) && put.length === 1 && o && !o.ok && o.code === "conflict" && J(end) === J(put), `W13l: another blank cell put in its place while a write is under way (${stage}): a conflict, and that cell is kept`, { paused, was, put, o, end });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  {
    const p = "/w13l-typed.ipynb", { ref, B, writer } = await held(p, []), r = await read(A, p);
    await pauseAt(B, "commit");
    await startWrite(A, p, nbJson(["h = 1  # agent"]), r.rev, "w13l-typed");
    const paused = await B.until(`window.__wp.at === "commit"`, 10000), revs = [];
    for (const text of ["x=123", ""]) {
      await B.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.focus(); t.value = ${J(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return ${NB}.store.flush?.(); })()`);
      for (let i = 0; i < 100 && J((await rec(A, ref))?.codes) !== J([text]); i++) await sleep(50);
      revs.push((await rec(A, ref))?.rev);
    }
    await resume(B);
    const o = await outcome(A, "w13l-typed"), rc = await rec(A, ref);
    check(writer && paused && revs[1] > revs[0] && revs[0] > r.rev && o && !o.ok && o.code === "conflict" && rc.rev === revs[1], "W13l: typed in there, saved, cleared and saved again while a write is under way: a conflict", { paused, base: r.rev, revs, o, rc });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W11 (bounded): at most 64 whole writes under way in a page, each holding its document: the 65th is refused at
  // once, nothing changed, and the 64 then end
  {
    const p = "/w11.ipynb";
    const { ref, B, writer } = await held(p, ["n = 0"]);
    const r = await read(A, p);
    await pauseAt(B, "prepare");
    // (the writing page's channels for this notebook, counted as they are made and closed: the 65th makes none)
    await A.ev(`(() => { const name = ${J("sagebrush-nb-writer:" + ref)}, B0 = window.BroadcastChannel; window.__ch = { live: 0, peak: 0, made: 0 }; window.__chB0 = B0; window.BroadcastChannel = class extends B0 { constructor(n) { super(n); this.__mine = n === name; if (this.__mine) { const c = window.__ch; c.made++; c.live++; c.peak = Math.max(c.peak, c.live); } } close() { if (this.__mine && !this.__closed) { this.__closed = true; window.__ch.live--; } return super.close(); } }; return true; })()`);
    for (let i = 1; i <= 64; i++) await startWrite(A, p, nbJson([`n = ${i}`]), r.rev, `w11-${i}`);
    await startWrite(A, p, nbJson(["n = 65"]), r.rev, "w11-65");
    await A.until(`window.__w["w11-65"] !== null`, 30000);
    const st = await A.ev(`(() => { const w = window.__w, out = { ended: 0, refused: null, ch: { ...window.__ch } }; for (let i = 1; i <= 64; i++) if (w["w11-" + i] !== null) out.ended++; out.refused = w["w11-65"]; return out; })()`);
    await resume(B);
    const allEnded = await A.until(`(() => { for (let i = 1; i <= 64; i++) if (window.__w["w11-" + i] === null) return false; return true; })()`, 120000);
    const okCount = await A.ev(`(() => { let n = 0; for (let i = 1; i <= 64; i++) if (window.__w["w11-" + i]?.ok) n++; return n; })()`);
    const rc = await rec(A, ref);
    const peak = await A.ev(`(() => { const c = { ...window.__ch }; window.BroadcastChannel = window.__chB0; return c; })()`);
    check(writer && st.ended === 0 && st.refused && !st.refused.ok && /too many notebook writes/.test(st.refused.msg ?? "") && st.ch.made <= 64 && peak.peak <= 64 && allEnded && okCount <= 1 && (okCount === 0 ? rc.rev === r.rev : rc.rev === r.rev + 1), "W11: 64 whole writes under way at once: the 65th is refused at once, before anything is made for it (the page's channels for the notebook never more than 64), nothing changed by it; the 64 then end, at most one of them saved", { st, peak, allEnded, okCount, rc });
    await B.ev(`window.__sbTestWritePause = null`);
    await B.close();
  }
  // W12 (bounded over time): writes that end leave nothing behind in the page's table of writes under way (each held
  // its whole document): 100 one after another, then none is kept
  {
    const p = "/w12.ipynb";
    await create(A, p, nbJson(["k = 0"]));
    const res = await A.ev(`(async () => { const ws = window.__sbTestWs; let ok = 0, peak = 0; for (let i = 1; i <= 100; i++) { const r = await ws.read(${J(p)}); await ws.write(${J(p)}, { cells: [{ cell_type: "code", source: "k = " + i + "  # " + "x".repeat(4096), metadata: {}, outputs: [] }] }, { base: r.rev }).then(() => ok++, () => {}); peak = Math.max(peak, ws.nbWrites.size); } return { ok, peak, left: ws.nbWrites.size }; })()`);
    check(res?.ok === 100 && res.left === 0 && res.peak === 0, "W12: 100 whole writes of 4 KiB documents one after another: each saved, and none kept in the page's table once it ended", res);
  }
  const errs = tabs.flatMap((x) => x.errors);
  check(errs.length === 0, "no page errors", errs);
} catch (e) {
  check(false, "the test ran to its end", { error: String(e?.stack ?? e).slice(0, 500) });
} finally {
  for (const x of tabs) await x.close().catch(() => {});
  chrome.kill();
  server?.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
console.log(`\n${checks - fails.length}/${checks} checks passed`);
if (fails.length) { console.log("FAILED:\n  " + fails.join("\n  ")); process.exit(1); }
