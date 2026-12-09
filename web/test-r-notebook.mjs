// ci: web-browser/notebook order=62
// An R notebook on the full page in headless Chromium: the mode menu offers R; a cell runs R on Sagebrush's R
// (lib/_rill, fetched as its own lazy group), R prints its own values, variables persist from cell to cell, and a
// function R has that Sagebrush doesn't implement yet says so on the cell's error output; a cell that ends in R's error
// is marked failed and Run all stops there, while one R only warns about isn't.  With the page's own default
// (no reactivity set here): an R notebook is not reactive, and its cells are never given to the Python analyzer, so
// R's own syntax (1L) runs and isn't flagged failed; a share link keeps R (m=r).  Serve web/dist first:
//   bun web/build.ts && bash web/run-tests.sh r-notebook
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-r-notebook-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
let checks = 0;
const ok = (c, msg) => { checks++; console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
// (each evaluation has its own deadline, so a wedged page fails the check instead of hanging the run)
const ev = async (expression, ms = 60000) => {
  const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), sleep(ms).then(() => ({ exceptionDetails: { text: "evaluation timed out" } }))]);
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1500));
  return r.result?.value;
};
const until = async (expr, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr, ms)) return true; await sleep(200); } return false; };
const J = JSON.stringify;
const out = (i) => ev(`sagebrush.notebook.cells()[${i}].out.textContent`);
const run = (i) => ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${i}]).then(() => 1)`, 120000);
try {
  await send("Page.navigate", { url: base });
  ok(await until("window.sagebrush && sagebrush.kernel?.ready", 90000), "the page is ready");
  ok(await ev(`[...document.querySelectorAll('#mode option')].some((o) => o.value === 'r' && o.textContent === 'R')`), "the mode menu offers R");
  const cells = [
    { id: "r1", code: "x <- c(4, 8, 15)\nx * 2" },
    { id: "r2", code: "x + 1" },
    { id: "r3", code: "pbirthday(23)" },
    { id: "r4", code: "1L + 2L" },
    // (fh-000, the webR demo's figure: plot then abline in one cell, one figure)
    { id: "r5", code: 'plot(mtcars$wt, mtcars$mpg, xlab="Weight (1000 lbs)", ylab="Miles per Gallon", main="Fuel Efficiency vs Vehicle Weight", pch=19)\ntrend <- lm(mpg ~ wt, data=mtcars)\nabline(trend, col="red", lwd=2)' },
  ];
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells })}), 1)`);
  ok((await ev("sagebrush.notebook.mode")) === "r", "a notebook loaded in R mode is in R mode");
  ok((await ev("sagebrush.notebook.reactiveOn")) === false, "an R notebook is not reactive");
  ok(await ev("document.getElementById('autorun').hidden"), "and the page doesn't offer automatic reruns for it");
  await run(0);
  ok(await until(`sagebrush.notebook.cells()[0].out.textContent.includes("[1]  8 16 30")`, 120000), "a cell runs R and prints R's value: " + J(await out(0)));
  await run(1);
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent.includes("[1]  5  9 16")`), "the next cell sees x: " + J(await out(1)));
  await run(2);
  ok(await until(`sagebrush.notebook.cells()[2].out.textContent.includes("not implemented in Sagebrush yet")`), "a function R has and Sagebrush doesn't yet says so: " + J(await out(2)));
  await run(3);
  ok(await until(`sagebrush.notebook.cells()[3].out.textContent.includes("[1] 3")`), "R's integer literals run: " + J(await out(3)));
  ok(!(await ev(`sagebrush.notebook.cells()[3].el.classList.contains("error")`)), "and the cell isn't flagged failed");
  await run(4);
  ok(await until(`sagebrush.notebook.cells()[4].out.querySelectorAll("svg").length === 1`, 120000), "plot() and abline() in one cell show one figure: " + J(await ev(`sagebrush.notebook.cells()[4].out.querySelectorAll("svg").length`)));
  ok((await ev(`sagebrush.notebook.cells()[4].out.querySelector("svg")?.getAttribute("aria-label") ?? ""`)).startsWith('Plot: "Fuel Efficiency vs Vehicle Weight"; 32 points, line through 2 points'), "…titled as R's, with its 32 points and the fitted line: " + J(await ev(`sagebrush.notebook.cells()[4].out.querySelector("svg")?.getAttribute("aria-label")`)));
  ok(!(await ev(`sagebrush.notebook.cells()[4].el.classList.contains("error")`)), "…and the cell isn't flagged failed");
  // (a share link keeps the language: m=r, and the link reopens as an R notebook with its cells)
  await ev("navigator.clipboard.writeText = async () => {}; document.querySelector('[data-f=share]').click()");
  ok(await until("document.querySelector('#sharedlg').open"), "the Share dialog opens");
  await ev("document.querySelector('#sharelink').click()");
  ok(await until("/[#&]m=r&/.test(location.hash)"), "an R notebook's share link says m=r: " + J(await ev("location.hash.slice(0, 40)")));
  const link = await ev("location.href");
  await send("Page.navigate", { url: "about:blank" });
  await send("Page.navigate", { url: link });
  ok(await until("window.sagebrush && sagebrush.kernel?.ready && document.querySelector('#nbname')?.value === 'Shared notebook'", 90000), "the share link opens");
  ok((await ev("sagebrush.notebook.mode")) === "r" && (await ev("document.querySelector('#mode').value")) === "r", "…as an R notebook");
  ok(J(await ev("sagebrush.notebook.cells().map((c) => c.ta.value)")) === J(cells.map((c) => c.code)), "…with its cells");
  // (an R cell whose run ends in R's error is marked failed, as a cell with an error is, and Run all stops there: R's
  // stop(), a runtime error, a function not implemented yet; a warning doesn't mark it)
  const failed = (i) => ev(`sagebrush.notebook.cells()[${i}].el.classList.contains("error")`);
  const runAllR = () => ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  for (const [what, code] of [["stop()", 'stop("boom")'], ["a runtime error", 'sqrt("a")'], ["a function not implemented yet", "pbirthday(23)"]]) {
    await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "f1", code: "x <- 1" }, { id: "f2", code }, { id: "f3", code: "x <- 99" }, { id: "f4", code: "x" }] })}), 1)`);
    await runAllR();
    ok(await until(`sagebrush.notebook.cells()[1].out.textContent.includes("Error")`), `${what} says R's error: ` + J(await out(1)));
    ok(await failed(1), `…and its cell is marked failed`);
    ok((await ev("sagebrush.notebook.graph()[1].state")) === "error", "…as the graph says: " + J(await ev("sagebrush.notebook.graph()[1].state")));
    ok(!(await failed(0)), "…not the cell before it");
    ok((await ev("sagebrush.notebook.cells().slice(2).map((c) => c.n.textContent + c.out.textContent).join('|')")) === "[ ]|[ ]", "Run all stopped there: the cells after it didn't run: " + J(await ev("sagebrush.notebook.cells().slice(2).map((c) => c.n.textContent + c.out.textContent)")));
  }
  // (the cell fixed and run again isn't marked; nor is a cell R warns about, and Run all goes on past it)
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "y <- 2"), 1)`);
  await run(1);
  ok(await until(`!sagebrush.notebook.cells()[1].el.classList.contains("error") && sagebrush.notebook.cells()[1].n.textContent !== "[*]"`), "the cell fixed and run again isn't marked failed");
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "w1", code: "sqrt(-1)" }, { id: "w2", code: 'as.integer("a")' }, { id: "w3", code: "x <- 5; x" }] })}), 1)`);
  await runAllR();
  ok(await until(`sagebrush.notebook.cells()[2].out.textContent.includes("[1] 5")`), "Run all goes on past cells R warns about: " + J(await out(2)));
  ok((await out(0)).includes("NaNs produced") && (await out(1)).includes("NAs introduced by coercion"), "…which say R's warnings: " + J([await out(0), await out(1)]));
  ok(!(await failed(0)) && !(await failed(1)) && !(await failed(2)), "…and none of them is marked failed");
  // (Run all queues every cell's run at once, as written when it was asked for, in the language it was asked in: a
  // later Run all while the first runs adds nothing, and the cells after a failed one are skipped all the same)
  const slow = "s <- sum(seq_len(2000000L))";
  const notRun = (from) => ev(`sagebrush.notebook.cells().slice(${from}).map((c) => c.n.textContent + c.out.textContent).join("|")`);
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "o1", code: slow + '; stop("boom")' }, { id: "o2", code: "from_later <- 8" }, { id: "o3", code: 'exists("from_later")' }] })}), 1)`);
  const first = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(200);
  await runAllR();
  await first;
  ok((await out(0)).includes("Error: boom") && (await failed(0)), "a second Run all while the first runs: the failed cell is marked: " + J(await out(0)));
  ok((await notRun(1)) === "[ ]|[ ]", "…and the cells after it still didn't run: " + J(await notRun(1)));
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "e1", code: slow }, { id: "e2", code: "2" }] })}), 1)`);
  const edited = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(200);
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "3"), 1)`);
  await edited;
  ok((await out(1)) === "[1] 2\n", "a cell edited while Run all waits runs as it was when Run all was asked for: " + J(await out(1)));
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "m1", code: slow }, { id: "m2", code: "print(42)" }] })}), 1)`);
  const switched = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(200);
  await ev(`(sagebrush.notebook.setMode("python"), 1)`);
  await switched;
  ok((await out(1)) === "[1] 42\n", "…and in the language it was asked in, the page switched to Python meanwhile: " + J(await out(1)));
  // (a Python run that raises isn't marked failed as an R one is, the page switched into R while it ran)
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "p0", code: 'import time\ntime.sleep(3)\nraise ValueError("python only")' }] })}), 1)`);
  await ev("sagebrush.notebook.setReactive(false); 1");
  const py = ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000);
  await sleep(1000);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  await py;
  ok((await out(0)).includes("ValueError: python only") && !(await failed(0)), "a Python error, the page switched into R while it ran, isn't marked as R's: " + J(await out(0)));
  // (verify() recomputes every cell, past a failed one: x is no longer defined)
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "v1", code: "x <- 7" }, { id: "v2", code: "x" }] })}), 1)`);
  await runAllR();
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent === "[1] 7\n"`), "x is 7");
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], 'stop("boom")'), 1)`);
  await run(0);
  const v = await ev("sagebrush.notebook.verify().then((r) => r.changed.map((c) => [c.before.trim(), c.after.trim()]))", 120000);
  ok(J(v) === J([["[1] 7", "Error: object 'x' not found"]]), "verify() recomputes the cell after the failed one, as R would: " + J(v));
  // (a reactive Python run in flight when the page switches into R: what it ran finishes, but its readers don't rerun,
  // in R or at all, since R runs only what a person runs: print(x + 1) keeps its 2)
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "p1", code: "x = 1" }, { id: "p2", code: "print(x + 1)" }] })}), 1)`);
  await ev("sagebrush.notebook.setBudget(Infinity, { save: false }); sagebrush.notebook.setReactive(true); 1");
  await ev("sagebrush.notebook.runAll(true).then(() => 1)", 120000);
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === "2"`, 120000), "Python, reactive: print(x + 1) prints 2: " + J(await out(1)));
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], "import time\\ntime.sleep(3)\\nx = 9"), 1)`);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0], true).then(() => 1)", 120000).catch(() => {});
  await sleep(1000);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  await sleep(6000);
  ok((await ev("sagebrush.notebook.mode")) === "r", "the page switched into R during the run");
  ok((await out(1)).trim() === "2", "…and the reader wasn't rerun in R: " + J(await out(1)));
  // (and nothing the scheduler had queued is left waiting: Run all shows, and the reader runs as R when a person runs it)
  ok(!(await ev(`!!document.querySelector("#cells .cell.queued, #cells .cell.running")`)), "no cell is left queued or running");
  ok(!(await ev(`document.getElementById("runall").hidden`)), "Run all shows again");
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "1L + 2L"), 1)`);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1], true).then(() => 1)", 120000);
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent.includes("[1] 3")`, 120000), "…and runs as R when run: " + J(await out(1)));
  // (a person runs the reader in R while the Python run is still in flight: its run is queued behind it, and it keeps
  // its queued/running marks and Stop until that run ends, so it can't be started a second time meanwhile)
  await ev("sagebrush.notebook.setMode('python'); 1");
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "q1", code: "x = 1" }, { id: "q2", code: "print(x + 1)" }] })}), 1)`);
  await ev("sagebrush.notebook.setBudget(Infinity, { save: false }); sagebrush.notebook.setReactive(true); 1");
  await ev("sagebrush.notebook.runAll(true).then(() => 1)", 120000);
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === "2"`, 120000), "Python again: print(x + 1) prints 2");
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], "import time\\ntime.sleep(3)\\nx = 9"), 1)`);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0], true).then(() => 1)", 120000).catch(() => {});
  await sleep(1000);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "s <- sum(seq_len(1000000L)); 1L + 2L"), 1)`);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1], true).then(() => 1)", 120000).catch(() => {});
  const unmarked = await ev(`new Promise((res) => { const c = sagebrush.notebook.cells()[1]; let bad = false; const t = setInterval(() => { const cl = c.el.classList; const done = c.out.textContent.includes("[1] 3"); if (!done && !cl.contains("queued") && !cl.contains("running")) bad = true; if (done) { clearInterval(t); res(bad); } }, 5); })`, 120000);
  ok(unmarked === false, "the early-run reader stays queued or running (Stop shown) until its R run ends");
  ok((await out(1)) === "[1] 3\n", "…and it ran once: " + J(await out(1)));
  // (the same overlap after the notebook was left and reopened while one of its cells ran: that run ends on the
  // reopened cell, and must not disarm the count of the person's later run of it)
  const cur = () => ev("localStorage.getItem('sagebrush-current')");
  const set = (codes) => ev(`(() => { const nb = sagebrush.notebook; const cs = ${J(codes)}; for (let i = 0; i < cs.length; i++) { while (nb.cells().length <= i) nb.addCell(''); nb.setInput(nb.cells()[i], cs[i]); } return 1; })()`);
  const fileNew = async () => {
    const k = await ev("sagebrush.kernel.uid");
    await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
    await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 30000);
    await sleep(300);
  };
  await ev("sagebrush.notebook.setMode('python'); 1");
  await fileNew();
  const reopenId = await cur();
  await set(["x = 1", "import time\ntime.sleep(4)\nprint(2)"]);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1], true).then(() => 1)", 120000).catch(() => {});
  await sleep(1000);
  await fileNew();
  await ev(`sagebrush.open(${J(reopenId)})`);
  ok(await until(`localStorage.getItem('sagebrush-current') === ${J(reopenId)}`, 15000), "the notebook is reopened while its cell runs");
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === "2"`, 30000), "…and its run ends on the reopened cell: " + J(await out(1)));
  await set(["x = 1", "print(x + 1)"]);
  await ev("sagebrush.notebook.setBudget(Infinity, { save: false }); sagebrush.notebook.setReactive(true); 1");
  await ev("sagebrush.notebook.runAll(true).then(() => 1)", 120000);
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === "2"`, 120000), "reopened, reactive: print(x + 1) prints 2");
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], "import time\\ntime.sleep(3)\\nx = 9"), 1)`);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0], true).then(() => 1)", 120000).catch(() => {});
  await sleep(1000);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "s <- sum(seq_len(1000000L)); 1L + 2L"), 1)`);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1], true).then(() => 1)", 120000).catch(() => {});
  const unmarked2 = await ev(`new Promise((res) => { const c = sagebrush.notebook.cells()[1]; let bad = false; const t = setInterval(() => { const cl = c.el.classList; const done = c.out.textContent.includes("[1] 3"); if (!done && !cl.contains("queued") && !cl.contains("running")) bad = true; if (done) { clearInterval(t); res(bad); } }, 5); })`, 120000);
  ok(unmarked2 === false, "after a reopen, the early-run reader still stays queued or running until its R run ends");
  ok((await out(1)) === "[1] 3\n", "…and it ran once: " + J(await out(1)));
  // (Run all's runs stay with the notebook's interpreter when another notebook is opened while they wait, and an R
  // error that ends while its notebook isn't shown is marked failed when the notebook is shown again)
  await ev("sagebrush.notebook.setMode('r'); 1");
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); 1");
  const nbA = await cur();
  await set(["total <- sum(seq_len(3000000L))", "from_first <- 42"]);
  void ev("sagebrush.notebook.runAll().then(() => 1)", 120000).catch(() => {});
  await sleep(300);
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); 1");
  await set(['exists("from_first")']);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000);
  ok((await out(0)) === "[1] FALSE\n", "another notebook's interpreter doesn't get Run all's waiting runs: " + J(await out(0)));
  await ev(`sagebrush.open(${J(nbA)})`);
  ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbA)} && sagebrush.notebook.cells()[1]?.n.textContent === "[2]"`, 30000), "…its own notebook ran them");
  await set(["total <- sum(seq_len(3000000L))", 'exists("from_first")']);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1]).then(() => 1)", 120000);
  ok((await out(1)) === "[1] TRUE\n", "…in its interpreter: " + J(await out(1)));
  await set(['s <- sum(seq_len(3000000L)); stop("boom")']);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000).catch(() => {});
  await sleep(300);
  await fileNew();
  await sleep(3000);
  await ev(`sagebrush.open(${J(nbA)})`);
  ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbA)} && sagebrush.notebook.cells()[0].out.textContent.includes("Error: boom")`, 30000), "an R error that ended while its notebook was away shows when it's back");
  ok(await failed(0), "…and its cell is marked failed");
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  console.log(process.exitCode ? "FAIL: the R notebook" : `ok: the R notebook, ${checks} checks`);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
