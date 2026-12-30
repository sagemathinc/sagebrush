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

  // stale is a result that may be out of date: a cell that never ran, or an empty one, has none
  {
    const say = (i) => ev(`(() => { const c = sagebrush.notebook.cells()[${i}]; return [c.el.classList.contains("stale"), c.time.textContent]; })()`);
    const bar = () => sleep(300).then(() => ev(`(() => { const b = document.querySelector("#runstale"); return b.hidden ? null : b.textContent.replace(/ \\(.*/, ""); })()`));
    await fresh("python", ["a = 1", "print(a)", "", "print(a + 5)"]);
    const s0 = await Promise.all([0, 1, 2, 3].map(say)), b0 = await bar();
    ok(s0.every(([s, t]) => !s && t === "") && b0 === null, `cells typed and never run, and an empty one: none is stale, and there's no Run stale (${JSON.stringify([s0, b0])})`);
    await run(0); await run(1); await until("sagebrush.notebook.cells()[1].out.textContent.trim() === '1'");
    await ev("(sagebrush.notebook.setBudget?.(0), 1)");
    await set(["a = 2"]); await run(0); await sleep(400);
    const s1 = await Promise.all([0, 1, 2, 3].map(say)), b1 = await bar();
    ok(!s1[0][0] && s1[1][0] && !s1[2][0] && !s1[3][0] && b1 === "Run 1 stale", `one that ran, and what it read changed: stale, and the only one counted (${JSON.stringify([s1, b1])})`);
    await ev("(document.querySelector('#runstale').click(), 1)"); await until("sagebrush.notebook.cells()[1].out.textContent.trim() === '2'"); await sleep(300);
    const b2 = await bar();
    ok((await out(3)) === "" && b2 === null, `Run stale runs that one alone (${JSON.stringify([await out(3), b2])})`);
    await ev("(sagebrush.notebook.restart(), 1)"); await sleep(600); await until("sagebrush.kernel?.ready"); await sleep(400);
    const s3 = await Promise.all([0, 1, 2, 3].map(say)), b3 = await bar();
    ok(s3[0][0] && s3[1][0] && !s3[2][0] && !s3[3][0] && b3 === "Run 2 stale", `the interpreter started again: those that ran are stale, with no output (a = 2) too (${JSON.stringify([s3, b3])})`);
    // (a saved notebook opened: each cell shows its place, [1], [2], which is no run's number)
    await fresh("python", ["a = 1", "print(a)"]);
    await ev("(sagebrush.notebook.load(sagebrush.notebook.snapshot()), 1)"); await sleep(500);
    const s4 = await Promise.all([0, 1].map(say)), b4 = await bar();
    ok(s4.every(([s, t]) => !s && t === "") && b4 === null, `a saved notebook opened whose cells never ran: none is stale (${JSON.stringify([s4, b4])})`);
    const again = async () => { await ev("(sagebrush.notebook.restart(), 1)"); await sleep(600); await until("sagebrush.kernel?.ready"); await sleep(400); };
    const press = async () => { await ev("(document.querySelector('#runstale').click(), 1)"); await sleep(900); };
    // (an earlier cell erased, or written anew: its text by now is what counts)
    await fresh("python", ["a = 1", "print(a)"]); await run(0); await run(1); await again();
    await set([""]);
    const e1 = [await say(0), await bar()]; await press();
    ok(!e1[0][0] && e1[0][1] === "" && e1[1] === "Run 1 stale" && /NameError: name 'a'/.test(await out(1)), `a stale cell erased: not stale, not counted, and its old text isn't run (${JSON.stringify([e1, await out(1)])})`);
    await fresh("python", ["a = 1", "print(a)"]); await run(0); await run(1); await again();
    await set([""]); await set(["a = 7"]);
    const e2 = [await say(0), await bar()]; await press();
    ok(e2[0][0] && e2[1] === "Run 2 stale" && (await out(1)) === "7", `erased and written in again: stale again, and run by its new text (${JSON.stringify([e2, await out(1)])})`);
    await fresh("python", ["a = 1"]); await run(0); await set([""]); await again();
    const e3 = [await say(0), await bar()];
    ok(!e3[0][0] && e3[1] === null, `erased, then the interpreter started again: nothing is stale (${JSON.stringify(e3)})`);
    await fresh("python", ["print(4)"]); await run(0); await again(); await set([""]);
    const e4 = [await say(0), await out(0), await bar()];
    ok(e4[0][0] && e4[1] === "4" && e4[2] === "Run 1 stale", `erased, with the output of its last run still there: that is stale (${JSON.stringify(e4)})`);
    await press();
    const e5 = [await say(0), await out(0), await ev("sagebrush.notebook.cells()[0].ta.value"), await bar()];
    ok(!e5[0][0] && e5[1] === "" && e5[2] === "" && e5[3] === null, `…and Run stale clears it, and brings no code back (${JSON.stringify(e5)})`);
    // (a saved notebook: a cell that never ran, and one with a result that needs it)
    await fresh("python", ["a = 1", "print(a)"]);
    await ev("(() => { const s = sagebrush.notebook.snapshot(); s.cells[1].outputs = [{ output_type: 'stream', name: 'stdout', text: '9\\n' }]; sagebrush.kernel.reactive = null; sagebrush.notebook.load(s); return 1; })()"); await sleep(800);
    const n1 = await bar(); await set(["a = 2"]); await press();
    const n2 = [await say(0), await say(1), await out(1)];
    ok(n1 === "Run 1 stale" && !n2[0][0] && n2[1][0] && n2[1][1] === "not run: cell 1, which it needs, never ran" && n2[2] === "9", `a result that needs a cell that never ran: neither runs, and it's said (${JSON.stringify([n1, n2])})`);
    // (a cell typed since, not run, that changes the object: the result that reads it waits for it)
    for (const [change, x] of [["a.append(3)"], ["a[0] = 5"], ["a.x.append(3)", true], ["a += [3]"]]) {
      const first = (n) => (x ? `class L(list): pass\na = L([${n}])\na.x = []` : `a = [${n}]`);
      await fresh("python", [first(1), "print(sum(a))"]); await run(0); await run(1); await again();
      await set([first(2)]);
      await ev(`(() => { const nb = sagebrush.notebook; nb.addCell(${JSON.stringify(change)}, { after: nb.cells()[0].el }, false); return 1; })()`); await sleep(400);
      const order = await ev("sagebrush.notebook.cells().map((c) => c.ta.value)");
      await press();
      const m = [await say(1), await say(2), await out(2), await bar()];
      const held = change === "a += [3]" ? !/^2$/.test(m[2]) : m[1][0] && m[1][1] === "not run: cell 2, which it needs, never ran" && m[2] === "1";
      ok(order[1] === change && held && !m[0][0], `${change}, typed and not run, between a list and what adds it up: no sum without it (${JSON.stringify([order, m])})`);
    }
    // (one not run since what it needs failed: that is said in its place, and is no result)
    await fresh("python", ["a = 1/0", "print(a)"]);
    await ev("Promise.resolve(sagebrush.notebook.runAll()).then(() => 1)"); await sleep(400);
    const d0 = await out(1); await again();
    const d1 = [await say(0), await say(1), await bar()];
    ok(/^Not run: /.test(d0) && d1[0][0] && !d1[1][0] && d1[2] === "Run 1 stale", `not run after an error above it: only the cell that failed is stale later (${JSON.stringify([d0, d1])})`);
    await ev("(() => { const s = sagebrush.notebook.snapshot(); sagebrush.kernel.reactive = null; sagebrush.notebook.load(s); return 1; })()"); await sleep(800);
    const d2 = [await out(1), await say(0), await say(1), await bar()];
    ok(/^Not run: /.test(d2[0]) && d2[1][0] && !d2[2][0] && d2[3] === "Run 1 stale", `…also in the notebook opened again (${JSON.stringify(d2)})`);
    // (Auto off: those a Run left out say so)
    await fresh("python", ["a = 1", "b = a + 1", "print(b)"]);
    await ev("(sagebrush.notebook.setBudget?.(0), sagebrush.kernel.reactive = null, sagebrush.notebook.load(sagebrush.notebook.snapshot()), 1)"); await sleep(500); await run(0); await sleep(300);
    const l1 = [await say(1), await say(2)];
    ok(l1.every(([st, t]) => !st && t === "not run"), `Auto off, cells below one that ran: "not run" (${JSON.stringify(l1)})`);
    // (no longer reactive: no Run stale)
    await fresh("python", ["a = 1"]); await run(0); await again();
    const c1 = await ev("(sagebrush.notebook.setReactive(false), [sagebrush.notebook.staleNow(), document.querySelector('#runstale').click()][0])"); await sleep(400);
    const c2 = [await bar(), await ev("!!sagebrush.notebook.cells()[0].el.querySelector('.time')?.textContent.match(/ms|s$/)")];
    ok(c1 === null && !c2[1] && c2[0] === null, `made not reactive: there's nothing for Run stale (${JSON.stringify([c1, c2])})`);
    await ev("(sagebrush.notebook.setReactive(true), 1)");
    // (a wave, all of whose cells are prepared at once, stopped in its first: the others never began)
    await fresh("python", ["a = 1", "b = 2", "c = 3"]);
    await ev(`(() => { const k = sagebrush.kernel; k.reactive = null; k.executeWave = async ({ entries }) => { window.__wave = entries.length; return { kept: true, decisions: entries.map((e, i) => { if (!i) { e.sink.start(); e.sink.done(1, { error: false }); return { kind: "run" }; } e.sink?.skipped({ notRun: "skip" }); return { kind: "stale", why: "interrupted" }; }) }; }; return 1; })()`);
    await ev("Promise.resolve(sagebrush.notebook.runAll()).then(() => 1)"); await sleep(400);
    const w = await ev("window.__wave"), s5 = await Promise.all([0, 1, 2].map(say)), b5 = await bar();
    ok(w === 3 && s5.every(([s]) => !s) && b5 === null, `a Run all stopped in its first cell: those that never began aren't stale (${JSON.stringify([w, s5, b5])})`);
    await ev("(delete sagebrush.kernel.executeWave, sagebrush.kernel.reactive = null, 1)");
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
