// ci: web-browser/reactive order=81
// A Run in the reactive notebook runs what the cell needs first, in headless Chromium on the full page (web/dist):
//   - a cell typed and never run that the cell reads runs first (Python and Sage: a = 10, then print(a+1));
//   - said over the cell while it runs ("Running 1 cell this needs…");
//   - through a chain; a never-run cell it doesn't need stays as it is;
//   - a cell it needs that last took over 10 s is asked about first, in the cell: Not now runs nothing, Run it runs;
//     the same with the notebook run-only (its edits locked, as a CoCalc project's file that can't be written, #6276);
//     two over 10 s (12 s and 15 s): asked, both counted, nothing run until answered;
//   - a cell it needs that ran and was edited since runs first too (asked about first when it took over 10 s);
//   - one left unrun all the same (edited while the cell ran): said under the cell, with "Run it too", which runs it,
//     none asked, then the cell; the line goes once nothing it needs is unrun;
//     a remote kernel's Run (which runs only the cell): the line, with no button;
//   - a cell pressed while another runs, then typed in: not run, said in the cell and to a screen reader, gone once it is
//     run again, not before; its first text back by its turn: it runs;
//   - where the dependencies the analyzer sees miss the definition (exec): the NameError offers a cell that may define
//     the name, and its button runs that cell and this one again; a name defined only below the cell isn't run
//     first (a run from the top hasn't reached it), and the NameError offers the cell that defines it;
//   - a name several cells define (a helper pasted twice with IPython magics, data defined again between uses):
//     nothing refused; each use reads its nearest definition above, as a run from the top; rerunning a definition
//     reruns only the uses that read it;
//   - the classic notebook (?reactive=0) runs only the cell, as Jupyter does;
//   - a machine of the fleet named in the address (?host=) with reactive off stays the choice; its Run is refused (#7932).
//   bun web/build.ts && python3 web/serve.py 8765 &  node web/test-reactive-upstream.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";
const base = (process.env.SB_URL ?? "http://127.0.0.1:8765/") + "?reactive";
let port = Number(process.env.CDP_PORT) || 0; // (CDP_PORT: several agents' runs do not collide)
const profile = mkdtempSync(join(tmpdir(), "sb-reactive-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
const ready = "window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready";
const out = (i) => ev(`sagebrush.notebook.cells()[${i}].out.textContent.trim()`);
const has = (i, cls) => ev(`sagebrush.notebook.cells()[${i}].el.classList.contains(${JSON.stringify(cls)})`);
// set cells' code (adding cells as needed), without running
const set = (codes) => ev(`(() => { const nb = sagebrush.notebook; const cs = ${JSON.stringify(codes)}; for (let i = 0; i < cs.length; i++) { if (cs[i] === null) continue; while (nb.cells().length <= i) nb.addCell(''); nb.setInput(nb.cells()[i], cs[i]); } return true; })()`);
// run a cell (or several, as one action: an array); resolves to the run's report (ids as cell numbers)
const run = (i) => ev(`(async () => { const nb = sagebrush.notebook, ids = nb.cells().map((c) => c.id); const r = await ${Array.isArray(i) ? `nb.runCells(${JSON.stringify(i)}.map((j) => ids[j]))` : `nb.run(nb.cells()[${i}])`}; const k = (id) => ids.indexOf(id); return r && { ran: r.ran.map(k), stale: r.stale.map(k).sort(), failed: r.failed.map(k), cancelled: r.cancelled.map(k), errors: Object.keys(r.errors).map(k).sort() }; })()`);
const fileNew = async () => {
  const k = await ev("sagebrush.kernel.uid");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 15000);
  await sleep(300);
  await allowFiles(send, ev); // (some cells write files the others read: the person allows it, as a person does)
};
// (the person's next Run after allowing, which applies the widening: a new interpreter (confinement phase 2); for a case
// that puts something into the interpreter itself, so it goes into that one)
const widen = async () => {
  await ev("(window.__fnW = sagebrush.kernel.worker, 1)");
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)");
  await until("sagebrush.kernel.ready && sagebrush.kernel.worker !== window.__fnW", 15000);
};
const cellsN = (k) => ev(`sagebrush.notebook.cells().length`);
const fresh = async (mode, codes) => { await fileNew(); await ev(`sagebrush.notebook.setMode(${JSON.stringify(mode)}); true`); await set(codes); await sleep(300); };
try {
  await send("Page.navigate", { url: base });
  await until(ready);

  // his case: a = 10 typed, never run; print(a+1) run
  for (const mode of ["python", "sage"]) {
    await fresh(mode, ["a = 10", "print(a+1)"]);
    const r = await run(1);
    ok((await out(1)) === "11" && JSON.stringify(r?.ran) === "[0,1]" && !(await has(0, "stale")), `${mode}: a cell typed and never run that the cell reads runs first (${JSON.stringify([await out(1), r])})`);
  }
  // said while it runs, over the cell, and gone after
  await fresh("python", ["import time\ntime.sleep(1.5)\nb = 3", "print(b)"]);
  await ev("(window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  const said = await until("sagebrush.notebook.cells()[1].el.querySelector('.upstream')?.textContent === 'Running 1 cell this needs…'", 10000).catch(() => false);
  await ev("window.__p.then(() => 1)");
  ok(said && (await out(1)) === "3" && !(await ev("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream')")), `said while it runs ("Running 1 cell this needs…"), gone after (${JSON.stringify(await out(1))})`);
  // (as many as run: an object changed in place is made anew first, by all the cells that change it)
  await fresh("python", ["import time\ntime.sleep(1.5)\nx = []", "x.append(1)", "x.append(2)", "print(x)"]);
  await run([0, 1, 2, 3]);
  await ev("sagebrush.kernel.restart(); true");
  await until("sagebrush.kernel.ready", 15000);
  await until("sagebrush.notebook.cells()[0].el.classList.contains('stale')", 10000);
  await ev("(window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[3]), 1)");
  const three = await until("sagebrush.notebook.cells()[3].el.querySelector('.upstream')?.textContent === 'Running 3 cells this needs…'", 10000).then(() => true, () => false);
  const rm = await ev("window.__p.then((r) => r.ran.length)");
  ok(three && rm === 4 && (await out(3)) === "[1, 2]", `an object changed in place: "Running 3 cells this needs…", and three run first (${JSON.stringify([three, rm, await out(3)])})`);
  // a chain, and a never-run cell not needed
  await fresh("python", ["x = 2", "print('UNRELATED')", "y = x * 3", "print(y + 1)"]);
  const rc = await run(3);
  ok((await out(3)) === "7" && JSON.stringify(rc?.ran) === "[0,2,3]", `through a chain: x, then y, then the cell (${JSON.stringify([await out(3), rc])})`);
  ok((await out(1)) === "" && !JSON.stringify(rc?.ran).includes("1"), `a never-run cell the cell doesn't need doesn't run (${JSON.stringify(await out(1))})`);

  // a slow one it needs: asked first, in the cell
  await fresh("python", ["a = 5", "print(a)"]);
  await run(1);
  await ev("sagebrush.kernel.restart(); true");
  await until("sagebrush.kernel.ready", 15000);
  await until("sagebrush.notebook.cells()[0].el.classList.contains('stale')", 10000);
  await ev("(sagebrush.notebook.reactive.times.set(sagebrush.notebook.cells()[0].id, 40000), 1)");
  await ev("(sagebrush.notebook.cells()[1].out.replaceChildren(), window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  await until("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream.fixes')", 10000);
  const ask = await ev("sagebrush.notebook.cells()[1].el.querySelector('.upstream.fixes').textContent");
  ok(ask === "This needs 1 earlier cell; it took 40 s. Run it? Run itNot now", `a cell it needs that took over 10 s: asked first (${JSON.stringify(ask)})`);
  await ev("([...sagebrush.notebook.cells()[1].el.querySelectorAll('.upstream.fixes button')].find((b) => b.textContent === 'Not now').click(), window.__p).then(() => 1)");
  ok((await out(1)) === "" && (await has(0, "stale")) && !(await ev("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream')")), `Not now: nothing runs, the ask goes (${JSON.stringify(await out(1))})`);
  // (run-only, #6276: its edits locked, its runs as ever, so asked the same, and Not now runs nothing)
  await ev("(sagebrush.notebook.setRunOnly(true), window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  const askRo = await until("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream.fixes')", 10000).then(() => ev("sagebrush.notebook.cells()[1].el.querySelector('.upstream.fixes').textContent"), () => null);
  await ev("([...sagebrush.notebook.cells()[1].el.querySelectorAll('.upstream.fixes button')].find((b) => b.textContent === 'Not now')?.click(), window.__p).then(() => 1)");
  const roOut = await out(1), roStale = await has(0, "stale"), roLocked = await ev("sagebrush.notebook.cells()[1].ta.readOnly");
  await ev("(sagebrush.notebook.setRunOnly(false), 1)");
  ok(askRo === ask && roOut === "" && roStale && roLocked, `run-only: asked the same first, Not now runs nothing, the cell's text locked (${JSON.stringify([askRo, roOut, roStale, roLocked])})`);
  await ev("(window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  await until("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream.fixes')", 10000);
  await ev("([...sagebrush.notebook.cells()[1].el.querySelectorAll('.upstream.fixes button')].find((b) => b.textContent === 'Run it').click(), window.__p).then(() => 1)");
  ok((await out(1)) === "5" && !(await has(0, "stale")), `Run it: the cell it needs runs, then this one (${JSON.stringify(await out(1))})`);

  // two it needs, each over 10 s (12 s and 15 s): asked first, with both counted; nothing runs until answered
  await fresh("python", ["a = 1", "b = a + 1", "print(b)"]);
  await run(2);
  await ev("sagebrush.kernel.restart(); true");
  await until("sagebrush.kernel.ready", 15000);
  await until("sagebrush.notebook.cells()[0].el.classList.contains('stale') && sagebrush.notebook.cells()[1].el.classList.contains('stale')", 10000);
  await ev("(() => { const nb = sagebrush.notebook, t = nb.reactive.times; t.set(nb.cells()[0].id, 12000); t.set(nb.cells()[1].id, 15000); nb.cells()[2].out.replaceChildren(); window.__done = false; window.__p = nb.run(nb.cells()[2]).then(() => { window.__done = true; }); return 1; })()");
  await until("!!sagebrush.notebook.cells()[2].el.querySelector('.upstream.fixes')", 10000);
  await sleep(500);
  const ask2 = await ev("sagebrush.notebook.cells()[2].el.querySelector('.upstream.fixes').textContent");
  const waiting = await ev("({ out: sagebrush.notebook.cells()[2].out.textContent.trim(), done: window.__done, stale: [0, 1].map((i) => sagebrush.notebook.cells()[i].el.classList.contains('stale')) })");
  ok(ask2 === "This needs 2 earlier cells; 2 of them took over 10 s, 27 s in all. Run them? Run themNot now" && waiting.out === "" && !waiting.done && waiting.stale.every(Boolean), `two it needs, 12 s and 15 s: asked first, both counted, nothing run until answered (${JSON.stringify([ask2, waiting])})`);
  await ev("([...sagebrush.notebook.cells()[2].el.querySelectorAll('.upstream.fixes button')].find((b) => b.textContent === 'Not now').click(), window.__p).then(() => 1)");

  // a cell it needs, run before (it took 12 s) and edited since: run first, as a never-run one is, asked about first
  const ask12 = "sagebrush.notebook.cells()[1].el.querySelector('.upstream.fixes:not(.skipped)')";
  const skip = "sagebrush.notebook.cells()[1].el.querySelector('.upstream.skipped')";
  await fresh("python", ["import time\ntime.sleep(0.2)\na = 500", "a+10"]);
  await run(1);
  await ev("(sagebrush.notebook.reactive.times.set(sagebrush.notebook.cells()[0].id, 12179), 1)");
  await set(["import time\ntime.sleep(0.2)\na = 1"]);
  await ev("(window.__done = false, window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]).then(() => { window.__done = true; }), 1)");
  await until(`!!${ask12}`, 10000).catch(() => {});
  await sleep(300);
  const ask3 = await ev(`${ask12}?.textContent ?? null`);
  ok(ask3 === "This needs 1 earlier cell; it took 12 s. Run it? Run itNot now" && (await out(1)) === "510" && !(await ev("window.__done")), `a cell it needs edited since it ran (12 s): asked first, nothing run until answered (${JSON.stringify([ask3, await out(1)])})`);
  await ev(`([...${ask12}.querySelectorAll('button')].find((b) => b.textContent === 'Not now').click(), window.__p).then(() => 1)`);
  ok((await out(1)) === "510" && (await has(0, "edited")) && !(await ev("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream')")), `Not now: nothing runs, no line (${JSON.stringify([await out(1), await has(0, "edited")])})`);
  await ev("(window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  await until(`!!${ask12}`, 10000);
  await ev(`([...${ask12}.querySelectorAll('button')].find((b) => b.textContent === 'Run it').click(), window.__p).then(() => 1)`);
  ok((await out(1)) === "11" && !(await has(0, "edited")) && !(await ev("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream')")), `Run it: the edited cell runs, then this one (${JSON.stringify(await out(1))})`);
  // a fast one (31 ms): run first, none asked
  await set(["a = 1", "a+10"]);
  await ev("(sagebrush.notebook.reactive.times.set(sagebrush.notebook.cells()[0].id, 31), 1)");
  await set(["a = 2"]);
  const rf = await run(1);
  ok((await out(1)) === "12" && JSON.stringify(rf?.ran) === "[0,1]" && !(await ev("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream')")), `an edited one that took 31 ms: runs first, none asked (${JSON.stringify([await out(1), rf])})`);
  // a cell it needs left unrun all the same (edited while this one ran): said under the cell, with a button that runs
  // it, none asked, then this one; the line goes once nothing it needs is unrun, however that happens
  await set(["a = 3", "import time\ntime.sleep(1.5)\na+10"]);
  await run(1);
  await set(["a = 4"]);
  await ev("(window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  await until("sagebrush.notebook.cells()[1].el.classList.contains('running')", 10000).catch(() => {});
  await set(["a = 5"]);
  await ev("(sagebrush.notebook.reactive.times.set(sagebrush.notebook.cells()[0].id, 12179), 1)");
  await ev("window.__p.then(() => 1)");
  const line = await ev(`${skip}?.textContent ?? null`);
  ok((await out(1)) === "14" && line === "Ran without re-running 1 earlier cell it needs (took 12 s last time). Run it too", `a cell it needs edited while this one ran: said under the cell (${JSON.stringify([await out(1), line])})`);
  await ev(`(${skip}.querySelector('button').click(), 1)`);
  await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === '15' && !${skip}`, 15000).catch(() => {});
  ok((await out(1)) === "15" && !(await ev("!!sagebrush.notebook.cells()[1].el.querySelector('.upstream')")), `Run it too: it runs, none asked, then this one; the line goes (${JSON.stringify([await out(1), await ev(`${skip}?.textContent ?? null`)])})`);
  await set(["a = 6"]);
  await ev("(window.__p = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  await until("sagebrush.notebook.cells()[1].el.classList.contains('running')", 10000).catch(() => {});
  await set(["a = 7"]);
  await ev("window.__p.then(() => 1)");
  const line2 = await ev(`!!${skip}`);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)");
  await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === '17' && !${skip}`, 15000).catch(() => {});
  ok(line2 && (await out(1)) === "17" && !(await ev(`!!${skip}`)), `the line goes when the cell it needs is run some other way (${JSON.stringify([line2, await out(1)])})`);

  // a remote kernel's Run runs only the cell: the line says what it needs, with no button (the page's remote branch,
  // on this interpreter marked remote for the row; the remote kernel itself: test-remote-kernel.mjs)
  await set(["a = 8"]);
  await ev("(sagebrush.notebook.kernel.remote = true, 1)");
  // (a person's Run, its button: the remote branch is theirs)
  await ev("(sagebrush.notebook.cells()[1].el.querySelector('.runb').click(), 1)");
  await until(`!!${skip}`, 10000).catch(() => {}).finally(() => ev("(delete sagebrush.notebook.kernel.remote, 1)"));
  const rline = await ev(`${skip}?.textContent ?? null`), rbtn = await ev(`!!${skip}?.querySelector('button')`);
  ok((await out(1)) === "17" && /^Ran without re-running 1 earlier cell it needs \(took [\d.]+ ms last time\)\.$/.test(rline) && !rbtn, `a remote kernel's Run: the line, no button (${JSON.stringify([await out(1), rline, rbtn])})`);

  // pressed while another cell runs, then typed in: a line half typed never runs
  await fresh("python", ["import time\ntime.sleep(1.5)\n1", "b = 1\nb", "b + 100"]);
  await run([0, 1, 2]);
  const press = (i) => ev(`(sagebrush.notebook.cells()[${i}].el.querySelector('.runb').click(), 1)`);
  const type = async (i, text) => { await ev(`(() => { const t = sagebrush.notebook.cells()[${i}].ta; t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`); await send("Input.insertText", { text }); };
  const back = () => send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }).then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }));
  const time = (i) => ev(`sagebrush.notebook.cells()[${i}].time.textContent`), aloud = () => ev(`[...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent).filter((t) => /not run/.test(t))`);
  const during = async (f) => { await press(0); await until("sagebrush.notebook.cells()[0].el.classList.contains('running')", 10000); await press(1); await f(); const still = await has(0, "running"); await until("!sagebrush.notebook.reactive.busy", 20000); return still; };
  const inTime = await during(() => type(1, " +"));
  const left = [await out(1), await time(1), await aloud(), await out(2), await ev("sagebrush.notebook.cells()[1].ta.value")];
  ok(inTime && JSON.stringify(left) === JSON.stringify(["1", "not run: changed after you pressed Run", ["Cell 2 not run: changed after you pressed Run"], "101", "b = 1\nb +"]), `a waiting cell typed in: not run, said there and aloud, what was typed kept (${JSON.stringify([inTime, left])})`);
  await type(1, " 4");
  await press(1);
  await until("sagebrush.notebook.cells()[1].out.textContent.trim() === '5'", 15000).catch(() => {});
  ok((await out(1)) === "5" && !/not run/.test(await time(1)), `pressed again: it runs as it is now, the line gone (${JSON.stringify([await out(1), await time(1)])})`);
  await set([null, "b = 2\nb"]);
  const inTime2 = await during(async () => { await type(1, "+"); await back(); });
  ok(inTime2 && (await out(1)) === "2" && (await out(2)) === "102" && !/not run/.test(await time(1)), `a letter typed and taken away again: it runs (${JSON.stringify([inTime2, await out(1), await out(2), await time(1)])})`);

  // …and it stays said while other cells run, until this one does; each Run that leaves it is heard
  await fresh("python", ["import time\ntime.sleep(1.5)\n1", "x = 1", "y = x\ny"]);
  await run([0, 1, 2]);
  await ev(`(() => { window.__said = []; for (const e of document.querySelectorAll('[aria-live="polite"]')) new MutationObserver(() => { if (/not run/.test(e.textContent)) window.__said.push(e.textContent); }).observe(e, { childList: true, characterData: true, subtree: true }); return 1; })()`);
  const pressTyped = async (text) => { await press(0); await until("sagebrush.notebook.cells()[0].el.classList.contains('running')", 10000); await press(2); await type(2, text); const still = await has(0, "running"); await until("!sagebrush.notebook.reactive.busy", 20000); return still; };
  const t1 = await pressTyped(" + 1"), note1 = await time(2);
  await run([1]);
  const note2 = await time(2), t2 = await pressTyped(" + 2"), heard = await ev("window.__said");
  const notRunLine = "not run: changed after you pressed Run";
  ok(t1 && t2 && note1 === notRunLine && note2 === notRunLine && JSON.stringify(heard) === JSON.stringify([`Cell 3 ${notRunLine}`, `Cell 3 ${notRunLine}`]), `why it wasn't run stays while a cell it needs runs, and a second Run left is heard too (${JSON.stringify([t1, t2, note1, note2, heard])})`);
  await press(2);
  await until("sagebrush.notebook.cells()[2].out.textContent.trim() === '4'", 15000).catch(() => {});
  ok((await out(2)) === "4" && !/not run/.test(await time(2)), `run again: the line is gone (${JSON.stringify([await out(2), await time(2)])})`);

  // the analyzer can't see exec's definition: the NameError offers the cell that defines it
  await fresh("python", ["exec('q = 5')", "print(q)"]);
  await run(1);
  await until("!!sagebrush.notebook.cells()[1].out.querySelector('.definer button')", 10000).catch(() => {});
  const fb = await ev("sagebrush.notebook.cells()[1].out.querySelector('.definer button')?.textContent ?? null");
  ok(/NameError: name 'q' is not defined/.test(await out(1)) && fb === "Run a cell that may define q", `a NameError for a name exec defines: offers that cell, as one that may define it (${JSON.stringify(fb)})`);
  await ev("sagebrush.notebook.cells()[1].out.querySelector('.definer button').click(), 1");
  await until("sagebrush.notebook.cells()[1].out.textContent.trim() === '5'", 15000).catch(() => {});
  ok((await out(1)) === "5", `its button runs that cell, then this one (${JSON.stringify(await out(1))})`);

  // a name defined only below the cell: a run from the top hasn't reached it, so a Run doesn't run it; the NameError
  // offers it (the analysis says it defines the name)
  await fresh("python", ["print(z)", "z = 5"]);
  const rb = await run(0);
  await until("!!sagebrush.notebook.cells()[0].out.querySelector('.definer button')", 10000).catch(() => {});
  const fz = await ev("sagebrush.notebook.cells()[0].out.querySelector('.definer button')?.textContent ?? null");
  ok(JSON.stringify(rb?.ran) === "[0]" && /NameError: name 'z' is not defined/.test(await out(0)) && fz === "Run the cell that defines z", `a name defined only below: not run first; the NameError offers its cell (${JSON.stringify([rb, fz])})`);

  // a name Sage has in a Python notebook: one press, and the notebook is Sage's and the cell run; nothing without it
  {
    const offer = (i) => ev(`sagebrush.notebook.cells()[${i}].out.querySelector('.definer button')?.textContent ?? null`), mode = () => ev("sagebrush.notebook.mode");
    const shown = (i) => until(`/NameError/.test(sagebrush.notebook.cells()[${i}].out.textContent)`, 20000).then(() => sleep(1500)).then(() => offer(i));
    const press = (i) => ev(`(sagebrush.notebook.cells()[${i}].out.querySelector('.definer button').click(), 1)`);
    const AS = "Run this notebook as Sage";
    await fresh("python", ["a = 1/2", "E = EllipticCurve([0,1,1,-2,0])\nprint(E.rank(), a)"]);
    await run(1);
    const o1 = await shown(1), m1 = await mode();
    ok(o1 === AS && m1 === "python", `EllipticCurve in a Python notebook: the cell offers Sage, and nothing changes by itself (${JSON.stringify([o1, m1])})`);
    await ev("window.__asked = 0, window.confirm = () => (window.__asked++, false), 1");
    await press(1);
    await until("/^2 /.test(sagebrush.notebook.cells()[1].out.textContent.trim())", 60000).catch(() => {});
    ok((await out(1)) === "2 1/2" && (await mode()) === "sage" && (await ev("document.querySelector('#mode').value")) === "sage" && !(await ev("window.__asked")) && (await offer(1)) === null, `\u2026one press: it runs, with the cell above that it needs, both as Sage; the language menu says so (${JSON.stringify([await out(1), await mode()])})`);
    await fresh("python", ["print(factor(12))", "factor = str"]);
    await run(0);
    const o2 = await shown(0);
    ok(o2 === "Run the cell that defines factor", `a name both Sage and another cell have: the cell that defines it is offered, not Sage (${JSON.stringify(o2)})`);
    await fresh("python", ["print(n + 1)", "print(no_such_name)"]);
    await run(0); const o3 = await shown(0); await run(1); const o4 = await shown(1);
    ok(o3 === null && o4 === null, `a name that isn't set yet, one letter or one Sage doesn't have: no offer (${JSON.stringify([o3, o4])})`);
    await fresh("python", ["print(1)", "print(ZZ(5).factor())", "print(3)"]);
    await ev("(document.querySelector('#runall').click(), 1)");
    const o5 = await shown(1);
    await press(1);
    await until("sagebrush.notebook.cells().map((c) => c.out.textContent.trim()).join() === '1,5,3'", 60000).catch(() => {});
    ok(o5 === AS && (await out(0)) === "1" && (await out(1)) === "5" && (await out(2)) === "3", `Run all: offered under the cell it stopped at, and all of it runs (${JSON.stringify([o5, await out(0), await out(1), await out(2)])})`);
    // (only code defines a name: not a comment, a module's own name, or a string; a function's global may)
    for (const [first, second] of [["# factor the number", "print(factor(12))"], ["import math; print(math.sqrt(4))", "print(sqrt(4))"], ["print('factor it')", "print(factor(12))"], ["print(dict(factor=2))", "print(factor(12))"]]) {
      await fresh("python", [first, second]);
      await run(1); const o = await shown(1);
      ok(o === AS, `${first}: defines nothing, so Sage is offered (${JSON.stringify(o)})`);
    }
    await fresh("python", ["def setup():\n    global factor\n    factor = str\nsetup()", "print(factor(12))"]);
    await run(1); const og = (await out(1)) === "12" ? "ran" : await shown(1);
    ok(og === "ran" || /^Run (the|a) cell that (may define|defines) factor$/.test(og), `a function's global: its cell is run or offered, not Sage (${JSON.stringify(og)})`);
    // (Run all: the first of the failed cells that has an offer)
    await fresh("python", ["print(4^(1/2))", "print(sqrt(4))"]);
    await ev("(document.querySelector('#runall').click(), 1)");
    const o7 = await shown(1), o8 = await offer(0);
    if (o7) await press(1);
    await until("sagebrush.notebook.cells().map((c) => c.out.textContent.trim()).join() === '2,2'", 60000).catch(() => {});
    ok(o7 === AS && o8 === null && (await out(0)) === "2" && (await out(1)) === "2", `Run all, an error of another kind above: still offered, and all of it runs (${JSON.stringify([o7, o8, await out(0), await out(1)])})`);
    // (an offer that is gone is kept by nothing)
    await fresh("python", ["print(ZZ(7))"]);
    await ev("window.__bars = [], 1");
    for (let i = 0; i < 4; i++) { await run(0); await until("!!sagebrush.notebook.cells()[0].out.querySelector('.definer button')", 20000).catch(() => {}); await ev("(__bars.push(new WeakRef(sagebrush.notebook.cells()[0].out.querySelector('.definer button'))), 1)"); }
    await ev("(sagebrush.notebook.clearOutputs(), 1)"); await sleep(300);
    let kept = 4;
    for (let i = 0; i < 20 && kept; i++) { await send("HeapProfiler.collectGarbage"); await sleep(100); kept = await ev("__bars.filter((w) => w.deref()).length"); }
    ok(kept === 0, `offers whose outputs were cleared are let go of (${kept} of 4 kept)`);
    // (a cell deleted, then put back once the notebook is in another language or locked: its offer as that has it)
    await fresh("python", ["print(ZZ(7))", "1"]);
    await run(0); await shown(0);
    const key = (k) => ev(`(() => { const el = sagebrush.notebook.cells()[0].el; el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true })); return sagebrush.notebook.cells().length; })()`);
    const high = () => ev("sagebrush.notebook.cells()[0].out.querySelector('.assage, .definer')?.getBoundingClientRect().height ?? -1");
    const h0 = await high(); await key("d"); const n1 = await key("d");
    await ev("(sagebrush.notebook.setMode('sage'), 1)"); const n2 = await key("z"), h1 = await high();
    await ev("(sagebrush.notebook.setMode('python'), sagebrush.notebook.setReadOnly(true), 1)"); const h2 = await high();
    await ev("(sagebrush.notebook.setReadOnly(false), 1)"); const h3 = await high();
    ok(h0 > 0 && n1 === 1 && n2 === 2 && h1 === 0 && h2 === 0 && h3 > 0, `a cell put back in Sage: its offer is away, there and with edits locked, and back with Python (${JSON.stringify([h0, n1, n2, h1, h2, h3])})`);
    await fresh("python", ["print(EllipticCurve)"]);
    await ev("(sagebrush.notebook.setRunOnly?.(true), 1)");
    await run(0); const o6 = await shown(0);
    ok(o6 === null, `a notebook whose edits are locked: its language isn't offered (${JSON.stringify(o6)})`);
    await ev("(sagebrush.notebook.setRunOnly?.(false), 1)");
    // (offered, and then the edits locked, or another language chosen: the button is away, and a press of it does nothing)
    const seen = () => ev("(sagebrush.notebook.cells()[0].out.querySelector('.definer')?.getBoundingClientRect().height ?? 0) > 0");
    for (const [what, on, off] of [["read-only", "setReadOnly(true)", "setReadOnly(false)"], ["its edits held", "lockEdits(true)", "lockEdits(false)"], ["only runs allowed", "setRunOnly(true)", "setRunOnly(false)"], ["another language chosen", "setMode('r')", "setMode('python')"]]) {
      await fresh("python", ["print(EllipticCurve)"]);
      await run(0); const o = await shown(0), was = await seen(), text = await out(0);
      await ev(`(sagebrush.notebook.${on}, 1)`);
      const then = await seen(), m0 = await mode(); await press(0); await sleep(700);
      const m1 = await mode(), t1 = await out(0);
      await ev(`(sagebrush.notebook.${off}, 1)`); const back = await seen();
      ok(o === AS && was && !then && m1 === m0 && m1 !== "sage" && t1 === text && back, `offered, then ${what}: the offer is away, a press changes neither the language nor the output, and it's back after (${JSON.stringify([o, was, then, m0, m1, t1 === text, back])})`);
    }
  }

  // a name several cells define, as a run from the top reads it: each use, its nearest definition above. A helper
  // pasted twice with IPython's magic lines (the same code, then different), the data defined again between uses
  const H = "%reload_ext autoreload\n%autoreload 2\nimport math\ndef helper(p, e):\n    return len(p) * 10 + len(e)";
  const twice = [H, "vals = [1, 2]\nitems = [3]\nprint(helper(vals, items))", H, "vals = []\nitems = []\nprint(helper(vals, items))", "%reload_ext autoreload\ndef helper(p, e):\n    return -1", "print(helper(vals, items), vals)"];
  await fresh("python", twice);
  await ev("sagebrush.notebook.runAll().then(() => 1)");
  const all = await ev("sagebrush.notebook.cells().map((c) => c.out.textContent.trim())");
  const errs = await ev("sagebrush.notebook.cells().filter((c) => c.el.classList.contains('error')).length");
  ok(errs === 0 && JSON.stringify(all) === JSON.stringify(["", "21", "", "0", "", "-1 []"]), `defined in several cells: no cell refused, each use reads its nearest definition above, as Run all from the top (${JSON.stringify([errs, all])})`);
  await fresh("python", twice);
  const r5 = await run(5);
  ok((await out(5)) === "-1 []" && JSON.stringify(r5?.ran) === "[2,3,4,5]", `a Run of the last use runs the definitions it reads, not the earlier ones (${JSON.stringify([await out(5), r5])})`);
  await ev("sagebrush.notebook.runAll().then(() => 1)");
  await set([H.replace("* 10", "* 100")]);
  const r0 = await run(0);
  ok(JSON.stringify(r0?.ran) === "[0,1]" && (await out(1)) === "201" && (await out(3)) === "0" && (await out(5)) === "-1 []", `a definition run again reruns only the uses that read it (${JSON.stringify([r0, await out(1), await out(3), await out(5)])})`);

  // the classic notebook: only the cell
  await send("Page.navigate", { url: base.replace("?reactive", "?reactive=0") });
  await until(ready);
  await fresh("python", ["a = 10", "print(a+1)"]);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1]).then(() => 1)");
  await until("/NameError|11/.test(sagebrush.notebook.cells()[1].out.textContent)", 15000).catch(() => {});
  ok(/NameError: name 'a' is not defined/.test(await out(1)) && !(await ev("!!sagebrush.notebook.cells()[1].out.querySelector('.definer')")), `the classic notebook runs only the cell, as Jupyter does (${JSON.stringify((await out(1)).slice(-60))})`);
  // (#7932) a machine of the fleet named in the address (?host=), with reactive off: it stays the choice, never a silent
  // switch to This browser; a Run is refused, saying it needs the reactive notebook, and nothing runs here
  const HOST_ID = "a".repeat(25) + "e"; // (a fleet id's shape: 26 base32 characters)
  await send("Page.navigate", { url: base.replace("?reactive", `?reactive=0&host=${HOST_ID}`) });
  await until(`window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && document.querySelector('#kernelpick').value === 'host:${HOST_ID}' && /reactive notebook/.test(document.querySelector('#status')?.textContent ?? '')`, 30000);
  // (a new code cell after the notebook's own: the first one may be text)
  const at7932 = await ev("sagebrush.notebook.cells().length");
  await set([...Array(at7932).fill(null), "3*5"]);
  await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${at7932}]).then(() => 1)`);
  await until(`/reactive notebook|15/.test(sagebrush.notebook.cells()[${at7932}].out.textContent)`, 15000).catch(() => {});
  const o7932 = await out(at7932), pick7932 = await ev("document.querySelector('#kernelpick').value");
  ok(!/\b15\b/.test(o7932) && /reactive notebook/.test(o7932) && pick7932 === `host:${HOST_ID}`, `a machine named in the address with reactive off stays the choice, its Run refused, nothing run in this browser (#7932) (${JSON.stringify([o7932, pick7932])})`);
  ok(await ev("[...document.querySelectorAll('button')].some((b) => b.textContent === 'Turn reactive on')"), "and the status offers turning reactive on (#7932)");
  // (This browser chosen: the machine's actions go with it at once (Codex #16275 r1, 3))
  await ev(`(() => { const k = document.querySelector('#kernelpick'); k.value = 'local'; k.dispatchEvent(new Event('change')); return true; })()`);
  ok(!(await ev("[...document.querySelectorAll('button')].some((b) => b.textContent === 'Turn reactive on')")), "another choice takes the machine's Turn reactive on away at once (#7932)");
  // (Turn reactive on: the same notebook, reactive, with the machine still the choice; the address names it again, so
  //  the reload never opens on This browser (Codex #16275 r1, 2); unreachable here, its Run is refused, nothing run)
  await send("Page.navigate", { url: base.replace("?reactive", `?reactive=0&host=${HOST_ID}`) });
  await until(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Turn reactive on')`, 30000);
  await ev("[...document.querySelectorAll('button')].find((b) => b.textContent === 'Turn reactive on').click(), true");
  await until(`new URLSearchParams(location.search).get('reactive') === '1' && window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && document.querySelector('#kernelpick').value === 'host:${HOST_ID}'`, 30000);
  const at2 = await ev("sagebrush.notebook.cells().length");
  await set([...Array(at2).fill(null), "3*5"]);
  await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${at2}]).then(() => 1)`);
  await until(`/Not run|15/.test(sagebrush.notebook.cells()[${at2}].out.textContent)`, 20000).catch(() => {});
  const o2 = await out(at2), pick2 = await ev("document.querySelector('#kernelpick').value");
  ok(!/\b15\b/.test(o2) && pick2 === `host:${HOST_ID}`, `Turn reactive on reloads with the machine still the choice, nothing run in this browser (#7932) (${JSON.stringify([o2, pick2])})`);
  await send("Page.navigate", { url: base });
} catch (e) {
  ok(false, "threw: " + String(e?.stack ?? e).slice(0, 400));
} finally {
  chrome.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
console.log(process.exitCode ? "FAIL: a run's upstream" : "ok: a run's upstream");
