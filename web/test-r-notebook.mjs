// ci: web-browser/notebook order=62
// An R notebook on the full page in headless Chromium: the mode menu offers R; a cell runs R on Sagebrush's R
// (lib/_rill, fetched as its own lazy group), R prints its own values, variables persist from cell to cell, and a
// function R has that Sagebrush doesn't implement yet says so on the cell's error output.  With the page's own default
// (no reactivity set here): an R notebook is reactive (its cells are opaque: running one reruns the R cells below it, or
// marks them stale), and its cells are analyzed as R, never by the Python analyzer, so R's own syntax (1L) runs and
// isn't flagged failed; its cells are highlighted as R; a share link keeps R (m=r).  A cell that ends in R's
// error is marked failed, and Run all stops there (reactive or not), the cells after it keeping their outputs and
// counts; one R only warns about isn't.  Serve web/dist first:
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
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("evaluation timed out: " + expression.slice(0, 180))), ms); });
  const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), deadline]).finally(() => clearTimeout(timer));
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
  ok((await ev("sagebrush.notebook.reactiveOn")) === true, "an R notebook is reactive");
  // (its cells are highlighted as R: web/notebook/highlight-r.js)
  const spans = (i) => ev(`[...sagebrush.notebook.cells()[${i}].hl.querySelectorAll('span')].map((e) => e.className + ' ' + e.textContent)`);
  const hl0 = await spans(0), hl4 = await spans(4);
  ok(["hk <-", "hf c", "hn 4", "hn 15"].every((t) => hl0.includes(t)), "an R cell is highlighted as R (<-, the called c, numbers): " + J(hl0));
  ok(["hf plot", 'hs "Weight (1000 lbs)"', "hk <-", "hf lm"].every((t) => hl4.includes(t)) && !hl4.some((t) => t.endsWith(" wt") || t.endsWith(" mtcars")),
    "...calls, strings and <- are, plain names aren't: " + J(hl4));
  ok(!(await ev("document.getElementById('autorun').hidden")), "and the page offers automatic reruns for it");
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
    ok((await ev("sagebrush.notebook.graph()[1].state")) === "failed", "…as the graph says: " + J(await ev("sagebrush.notebook.graph()[1].state")));
    ok(!(await failed(0)), "…not the cell before it");
    // (no output: an R notebook is reactive, where a code cell's prompt is its position, [3] and [4] (PR #15106), not [ ])
    const unreached = (await ev("sagebrush.notebook.reactiveOn")) ? "[3]|[4]" : "[ ]|[ ]";
    ok((await ev("sagebrush.notebook.cells().slice(2).map((c) => c.n.textContent + c.out.textContent).join('|')")) === unreached, "Run all stopped there: the cells after it didn't run: " + J(await ev("sagebrush.notebook.cells().slice(2).map((c) => c.n.textContent + c.out.textContent)")));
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
  // (the reactive notebook off: Run all queues every cell's run at once, as written when it was asked for, in the
  // language it was asked in: a later Run all while the first runs adds nothing, and the cells after a failed one are
  // skipped all the same)
  const slow = "s <- sum(seq_len(2000000L))";
  const notRun = (from) => ev(`sagebrush.notebook.cells().slice(${from}).map((c) => c.n.textContent + c.out.textContent).join("|")`);
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "o1", code: slow + '; stop("boom")' }, { id: "o2", code: "from_later <- 8" }, { id: "o3", code: 'exists("from_later")' }] })}), 1)`);
  await ev("sagebrush.notebook.setReactive(false); 1");
  const first = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(200);
  await runAllR();
  await first;
  ok((await out(0)).includes("Error: boom") && (await failed(0)), "a second Run all while the first runs: the failed cell is marked: " + J(await out(0)));
  ok((await notRun(1)) === "[ ]|[ ]", "…and the cells after it still didn't run: " + J(await notRun(1)));
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "e1", code: slow }, { id: "e2", code: "2" }] })}), 1)`);
  await ev("sagebrush.notebook.setReactive(false); 1");
  const edited = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(200);
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "3"), 1)`);
  await edited;
  ok((await out(1)) === "[1] 2\n", "a cell edited while Run all waits runs as it was when Run all was asked for: " + J(await out(1)));
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "m1", code: slow }, { id: "m2", code: "print(42)" }] })}), 1)`);
  await ev("sagebrush.notebook.setReactive(false); 1");
  const switched = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(200);
  await ev(`(sagebrush.notebook.setMode("python"), 1)`);
  await switched;
  ok((await out(1)) === "[1] 42\n", "…and in the language it was asked in, the page switched to Python meanwhile: " + J(await out(1)));
  // (a Python run that raises isn't marked failed as an R one is, the page switched into R while it ran)
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "p0", code: 'import time\ntime.sleep(3)\nraise ValueError("python only")' }] })}), 1)`);
  await ev("sagebrush.notebook.setReactive(false); 1");
  const pyRun = ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000);
  await sleep(1000);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  await pyRun;
  ok((await out(0)).includes("ValueError: python only") && !(await failed(0)), "a Python error, the page switched into R while it ran, isn't marked as R's: " + J(await out(0)));
  // (verify() recomputes every cell, past a failed one: x is no longer defined)
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "v1", code: "x <- 7" }, { id: "v2", code: "x" }] })}), 1)`);
  await runAllR();
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent === "[1] 7\\n"`), "x is 7");
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], 'stop("boom")'), 1)`);
  await run(0);
  const v = await ev("sagebrush.notebook.verify().then((r) => r.changed.map((c) => [c.before.trim(), c.after.trim()]))", 120000);
  ok(J(v) === J([["[1] 7", "Error: object 'x' not found"]]), "verify() recomputes the cell after the failed one, as R would: " + J(v));
  // (a reactive Python run in flight when the page switches into R: what it ran finishes, but its readers don't rerun,
  // in R or at all, since an action runs only in the language it began in: print(x + 1) keeps its 2)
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
    const k = await ev("sagebrush.kernel.uid"), id = await cur();
    await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
    const opened = `sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready && sagebrush.notebook.store?.id !== ${J(id)}
      && sagebrush.notebook.store?.id === localStorage.getItem("sagebrush-current")`;
    if (!await until(opened, 30000)) throw new Error("File > New did not finish opening a new notebook");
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
  // (the reactive notebook off: Run all's runs stay with the notebook's interpreter when another notebook is opened
  // while they wait, and an R error that ends while its notebook isn't shown is marked failed when the notebook is
  // shown again)
  await ev("sagebrush.notebook.setMode('r'); 1");
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); sagebrush.notebook.setReactive(false); 1");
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
  // (a run of a few seconds: the notebook is left while it runs, and it ends while another notebook is shown)
  await set(['s <- 0; for (i in 1:50000) s <- s + i; stop("boom")']);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000).catch(() => {});
  await sleep(300);
  ok(await ev(`sagebrush.notebook.cells()[0].el.classList.contains("running")`), "the R cell is running when its notebook is left");
  await fileNew();
  ok(await until(`!document.querySelector("#cells .cell.running")`, 30000) && (await ev("sagebrush.kernel.ready")), "…and another notebook is shown");
  await sleep(12000);
  await ev(`sagebrush.open(${J(nbA)})`);
  ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbA)} && sagebrush.notebook.cells()[0].out.textContent.includes("Error: boom")`, 30000), "an R error that ended while its notebook was away shows when it's back");
  ok(await failed(0), "…and its cell is marked failed");
  // (one that ended before the notebook was left: still marked failed when it's back, as the graph says)
  await set(['stop("boom")']);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000);
  ok(await failed(0), "an R error run to its end is marked failed");
  await fileNew();
  await ev(`sagebrush.open(${J(nbA)})`);
  ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbA)} && sagebrush.notebook.cells()[0].out.textContent.includes("Error: boom")`, 30000), "…shown again when its notebook is back");
  ok(await failed(0) && (await ev("sagebrush.notebook.graph()[0].state")) === "failed", "…still marked failed, as the graph says: " + J(await ev("sagebrush.notebook.graph()[0].state")));
  await set(["1 + 1"]);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000);
  ok(!(await failed(0)) && (await ev("sagebrush.notebook.cells()[0].metadata")) === null, "…and fixed and run again, its mark is gone, from its metadata too");
  // (a cell Run all doesn't reach, after an earlier one failed, keeps its saved outputs and execution count, as one
  // Jupyter's Run all doesn't reach does: shown, saved and reopened, in the reactive notebook (the default) and with
  // it off; there a cell edited since its run stays marked edited)
  const kept = () => ev(`sagebrush.notebook.cells().slice(1).map((c) => c.n.textContent + c.out.textContent).join("|")`);
  for (const reactiveR of [true, false]) {
    const how = reactiveR ? "reactive" : "not reactive";
    await fileNew();
    await ev(`sagebrush.notebook.setMode('r'); sagebrush.notebook.setReactive(${reactiveR}); 1`);
    const nbK = await cur();
    await set(["value <- 42", "value", "value + 1"]);
    await runAllR();
    ok((await kept()) === "[2][1] 42\n|[3][1] 43\n", `${how}: Run all: value is 42: ` + J(await kept()));
    await set(['stop("boom")', "value", "value + 2"]);
    await runAllR();
    ok((await out(0)).includes("Error: boom") && (await failed(0)), `${how}: the first cell fails: ` + J(await out(0)));
    ok((await kept()) === "[2][1] 42\n|[3][1] 43\n", "…and the cells Run all didn't reach keep their outputs and counts: " + J(await kept()));
    if (!reactiveR) ok(await ev(`sagebrush.notebook.cells()[2].el.classList.contains("edited")`), "…the one edited since its run still marked edited");
    await fileNew();
    await ev(`sagebrush.open(${J(nbK)})`);
    ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbK)} && sagebrush.notebook.cells()[0].out.textContent.includes("Error: boom")`, 30000), `${how}: the notebook reopened`);
    ok((await kept()) === "[2][1] 42\n|[3][1] 43\n", "…keeps the outputs and counts of the cells Run all didn't reach: " + J(await kept()));
    ok(await failed(0), "…and the failed cell's mark: " + J(await ev("sagebrush.notebook.graph()[0].state")));
    // (the same, the notebook left while the failing cell runs: the cells it skips are saved with their counts)
    await set(["value <- 42", "value", "value + 1"]);
    await runAllR();
    const shownBefore = await kept();
    ok(/^\[\d+\]\[1\] 42\n\|\[\d+\]\[1\] 43\n$/.test(shownBefore), `${how}: Run all again: ` + J(shownBefore));
    await set(['s <- sum(seq_len(5000000L)); stop("boom")', "value", "value + 1"]);
    // Hold the first cell's completion until File > New has detached this notebook. In one run finish before
    // the new cells replace the old ones, in the other after. Read the record before a reopen can mask a lost save.
    await ev(`(() => {
      const k = sagebrush.kernel, execute = k.execute, nb = sagebrush.notebook, first = nb.cells()[0];
      const gate = Promise.withResolvers();
      k.execute = function (code, opts, sink) {
        if (opts.cell !== first.id) return execute.call(this, code, opts, sink);
        k.execute = execute;
        return execute.call(this, code, opts, { ...sink, done: (...args) => gate.promise.then(() => sink.done(...args)) });
      };
      window.leftStore = nb.store;
      const leftRun = nb.runAll();
      window.finishRun = () => { gate.resolve(); return leftRun; };
      if (${reactiveR}) sagebrush.shareTest.beforeAttach = () => {
        delete sagebrush.shareTest.beforeAttach;
        return finishRun();
      };
    })()`);
    if (!await until('sagebrush.notebook.cells()[0].el.classList.contains("running")', 30000)) throw new Error(`${how}: Run all never started the first cell`);
    await fileNew();
    const saved = await ev(`(async () => {
      await finishRun();
      await sagebrush.notebook.saved();
      return (await leftStore.loadRecord()).cells[0];
    })()`, 30000);
    ok(saved.metadata?.sagebrush?.failed === true && saved.n === (reactiveR ? "1" : "8") && saved.outputs.some((o) => o.name === "stderr" && o.text === "Error: boom\n"), `${how}: Run all saved the late error before reopen: ` + J(saved));
    await ev(`sagebrush.open(${J(nbK)})`, 30000);
    ok((await cur()) === nbK && (await out(0)).includes("Error: boom") && await failed(0), `${how}: left during Run all, the notebook reopened: ` + J(await out(0)));
    ok((await kept()) === shownBefore, "…keeps the outputs and counts of the cells Run all didn't reach: " + J(await kept()));
    await fileNew();
    await ev(`sagebrush.open(${J(nbK)})`);
    ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbK)} && sagebrush.notebook.cells().length === 3`, 30000) && (await kept()) === shownBefore, "…and again after another reopen: " + J(await kept()));
  }
  // (with the reactive notebook off, a cell emptied since its run, after the failed one, isn't cleared: Run all didn't
  // reach it)
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); sagebrush.notebook.setReactive(false); 1");
  const nbE = await cur();
  await set(["value <- 42", "value"]);
  await runAllR();
  await set(['stop("boom")', ""]);
  await runAllR();
  ok((await kept()) === "[2][1] 42\n", "an emptied cell after the failed one keeps its output and count: " + J(await kept()));
  await fileNew();
  await ev(`sagebrush.open(${J(nbE)})`);
  ok(await until(`localStorage.getItem('sagebrush-current') === ${J(nbE)} && sagebrush.notebook.cells()[0].out.textContent.includes("Error: boom")`, 30000) && (await kept()) === "[2][1] 42\n", "…after a reopen too: " + J(await kept()));
  await set(["value <- 1", ""]);
  await runAllR();
  ok((await kept()) === "[ ]", "…and is cleared when Run all reaches it: " + J(await kept()));
  // (a cell blank when Run all was asked for isn't run with text typed into it while Run all runs: it is cleared, and its
  // draft left unrun, as Jupyter's Run all runs the cells as they were)
  await set(["x <- 7", "s <- 0; for (i in 1:30000) s <- s + i", "", "x"]);
  const typed = ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(300);
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[2], "x <- 99"), 1)`);
  await typed;
  ok((await out(3)) === "[1] 7\n" && (await ev("sagebrush.notebook.cells()[2].n.textContent")) === "[ ]" && (await out(2)) === "", "a blank cell typed into while Run all runs isn't run: " + J([await out(2), await out(3)]));
  // (reactive: verify() recomputes every cell, past a failed one, as Run all doesn't)
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "rv1", code: "x <- 7" }, { id: "rv2", code: "x" }] })}), 1)`);
  await ev("sagebrush.notebook.setBudget(Infinity, { save: false }); sagebrush.notebook.setReactive(true); 1");
  await runAllR();
  ok(await until(`sagebrush.notebook.cells()[1].out.textContent === "[1] 7\\n"`), "reactive: x is 7: " + J(await out(1)));
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], 'stop("boom")'), 1)`);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)", 120000);
  const rv = await ev("sagebrush.notebook.verify().then((r) => r.changed.map((c) => [c.before.trim(), c.after.trim()]))", 120000);
  ok(J(rv) === J([["[1] 7", "Error: object 'x' not found"]]), "reactive: verify() recomputes the cell after the failed one: " + J(rv));
  // (a run that ends after another document is loaded into the same interpreter, the middle of a notebook switch, is
  // kept for its own notebook (by its id) and shown when it is back, not dropped as stopped and not given to another
  // document's cell of that id: the window the reopen rows above can fall into by timing, entered on purpose here)
  {
    const doc = { id: "nb-swh1", mode: "r", cells: [{ id: "swh1", code: 's <- sum(seq_len(5000000L)); stop("boom")' }] };
    const startRun = () => ev("(window.swhEnded = null, sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then((r) => { window.swhEnded = r ?? {}; }), 1)");
    await ev(`(sagebrush.notebook.load(${J(doc)}), sagebrush.notebook.setReactive(false), 1)`);
    await startRun();
    await sleep(200);
    ok(await ev(`sagebrush.notebook.cells()[0].el.classList.contains("running") || sagebrush.notebook.cells()[0].el.classList.contains("queued")`), "a switch half done: the R cell is running");
    await ev(`(sagebrush.notebook.load(${J({ id: "nb-swh2", mode: "r", cells: [{ id: "swh2", code: "1" }] })}), 1)`);
    // (the reload only once the run has ended, while the other document was shown)
    ok(await until("window.swhEnded !== null", 60000), "…the run ends while another document is shown");
    ok((await ev("window.swhEnded.stopped === true")), "…and counts as stopped there, so a Run all goes no further: " + J(await ev("window.swhEnded")));
    // (another document with a cell of that id: not given the run)
    await ev(`(sagebrush.notebook.load(${J({ id: "nb-swh3", mode: "r", cells: [{ id: "swh1", code: "3" }] })}), 1)`);
    await sleep(300);
    ok((await out(0)) === "" && !(await ev(`sagebrush.notebook.cells()[0].el.classList.contains("error")`)), "…another document's cell of that id isn't given it: " + J(await out(0)));
    await ev(`(sagebrush.notebook.load(${J(doc)}), 1)`);
    ok(await until(`sagebrush.notebook.cells()[0].out.textContent.includes("Error: boom")`, 10000), "…and its run, ended while another document was shown, is kept: " + J(await out(0)));
    // (the same document reloaded without the cell (deleted) while it runs: the run counts as stopped and is not kept
    // to come back over what the cell shows later)
    const del = { id: "nb-swh4", mode: "r", cells: [{ id: "swh4", code: "s <- sum(seq_len(5000000L)); 7" }] };
    await ev(`(sagebrush.notebook.load(${J(del)}), 1)`);
    await startRun();
    await sleep(200);
    await ev(`(sagebrush.notebook.load(${J({ ...del, cells: [{ id: "swh5", code: "1" }] })}), 1)`);
    ok(await until("window.swhEnded !== null", 60000) && (await ev("window.swhEnded.stopped === true")), "a run whose cell was deleted in its own document counts as stopped");
    await ev(`(sagebrush.notebook.load(${J(del)}), 1)`);
    await sleep(300);
    ok((await out(0)) === "", "…and isn't kept to show when the cell is back: " + J(await out(0)));
  }
  // (R in Markdown: ```r and ```R fences are highlighted as R in any notebook, an unlabelled fence in an R notebook; the
  // rendered code is escaped text, the source exactly)
  const fenceSrc = 'x <- c(1L, 2L) # "<b>&amp;"';
  const fences = async (mode, labels) => {
    await ev(`(sagebrush.notebook.load(${J({ mode, cells: labels.map((l, i) => ({ id: "f" + i, type: "markdown", code: "```" + l + "\n" + fenceSrc + "\n```" })) })}), 1)`);
    await until(`sagebrush.notebook.cells().every((c) => c.el.classList.contains("rendered"))`, 15000);
    return ev(`sagebrush.notebook.cells().map((c) => { const code = c.md.querySelector("pre code") ?? c.md.querySelector("pre"); return { text: code?.textContent, b: !!c.md.querySelector("b"), spans: [...(code?.querySelectorAll("span") ?? [])].map((e) => e.className + " " + e.textContent) }; })`);
  };
  const asR = (f) => f.text?.replace(/\n$/, "") === fenceSrc && !f.b && ["hk <-", "hf c", "hn 1L", "hn 2L", 'hc # "<b>&amp;"'].every((t) => f.spans.includes(t));
  const py = await fences("python", ["r", "R"]);
  ok(py.length === 2 && py.every(asR), "```r and ```R fences in a Python notebook are highlighted as R, as escaped text: " + J(py));
  const rf = await fences("r", ["", "r", "R"]);
  ok(rf.length === 3 && rf.every(asR), "...and in an R notebook, an unlabelled fence too: " + J(rf));
  // (a mode switch draws rendered fences again: the unlabelled one in the new language, the labelled ones still as R)
  const rendered = () => ev(`sagebrush.notebook.cells().map((c) => { const code = c.md.querySelector("pre code") ?? c.md.querySelector("pre"); return { text: code?.textContent, b: !!c.md.querySelector("b"), spans: [...(code?.querySelectorAll("span") ?? [])].map((e) => e.className + " " + e.textContent) }; })`);
  // (no selection: a fence the selection is in waits for it to leave, below; the browser may have left a caret here)
  await ev("(getSelection().removeAllRanges(), 1)");
  await ev(`(sagebrush.notebook.setMode("python"), 1)`);
  const toPy = await rendered();
  ok(!asR(toPy[0]) && !toPy[0].spans.includes("hf c") && !toPy[0].spans.includes("hn 1L") && toPy[0].text?.replace(/\n$/, "") === fenceSrc && !toPy[0].b && asR(toPy[1]) && asR(toPy[2]),
    "R to Python: the unlabelled fence is drawn again as Python (no R call or 1L), ```r and ```R stay R: " + J(toPy));
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  const toR = await rendered();
  ok(toR.length === 3 && toR.every(asR), "...and Python to R: it is drawn as R again: " + J(toR));
  // (a Markdown cell's editor highlights its fences as they are rendered: its text's copy, and a block being written)
  const edited = await ev(`sagebrush.notebook.cells().map((c) => ({ text: c.hl.textContent, b: !!c.hl.querySelector("b"), spans: [...c.hl.querySelectorAll("span")].map((e) => e.className + " " + e.textContent) }))`);
  ok(edited.length === 3 && edited.every((f) => f.text.includes(fenceSrc) && !f.b && ["hk <-", "hf c", "hn 1L", "hn 2L", 'hc # "<b>&amp;"'].every((t) => f.spans.includes(t))),
    "a Markdown cell's editor highlights an unlabelled, ```r and ```R fence in an R notebook as R, not as one string: " + J(edited));
  await ev(`(() => { const p = sagebrush.notebook.cells()[1].md.querySelector("pre"), r = p.getBoundingClientRect(); p.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: r.left + 4, clientY: r.top + 4 })); return 1; })()`);
  await until(`!!sagebrush.notebook.cells()[1].el.querySelector(".mb-edit pre span")`, 10000);
  const writing = await ev(`[...(sagebrush.notebook.cells()[1].el.querySelector(".mb-edit pre")?.querySelectorAll("span") ?? [])].map((e) => e.className + " " + e.textContent)`);
  ok(["hk <-", "hf c", "hn 1L", 'hc # "<b>&amp;"'].every((t) => writing.includes(t)) && !writing.some((t) => t.startsWith("hs x")), "...and so does a block being written: " + J(writing));
  // (a mode switch highlights a Markdown cell being written again: the block being written, and its blocks shown rendered)
  const switched = async (pick) => {
    await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "w1", type: "markdown", code: "# Title\n\n```\nx <- c(1L) # comment\n```" }] })}), 1)`);
    await until(`sagebrush.notebook.cells()[0].el.classList.contains("rendered")`, 15000);
    await ev(`(() => { const p = sagebrush.notebook.cells()[0].md.querySelector(${J(pick)}), r = p.getBoundingClientRect(); p.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: r.left + 4, clientY: r.top + 4 })); return 1; })()`);
    await until(`!!sagebrush.notebook.cells()[0].el.querySelector(".mb-edit")`, 10000);
    await ev(`(sagebrush.notebook.setMode("r"), 1)`);
    const el = `sagebrush.notebook.cells()[0].el`;
    return ev(`({ editing: ${el}.querySelector(".mb-edit textarea")?.value, writing: [...(${el}.querySelector(".mb-edit pre")?.querySelectorAll("span") ?? [])].map((e) => e.className + " " + e.textContent), shown: [...(${el}.querySelector(".mb-block pre.code code")?.querySelectorAll("span") ?? [])].map((e) => e.className + " " + e.textContent) })`);
  };
  const inFence = await switched("pre");
  ok(inFence.editing?.startsWith("```") && ["hk <-", "hf c", "hn 1L", "hc # comment"].every((t) => inFence.writing.includes(t)), "Python to R while an unlabelled fence's block is written: it is highlighted as R at once: " + J(inFence));
  const inTitle = await switched("h1");
  ok(inTitle.editing === "# Title" && ["hk <-", "hf c", "hn 1L", "hc # comment"].every((t) => inTitle.shown.includes(t)), "...and while another block is written, the fence shown rendered is drawn as R: " + J(inTitle));
  // (only the fences are highlighted again: nothing else in a rendered cell is drawn again, so a mode switch, or opening
  // a notebook in another language, neither loads a click-gated picture, nor spends the next notebook's picture budget
  // on the last one's pictures, nor hides a picture already loaded)
  const requested = [];
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.method === "Network.requestWillBeSent") requested.push(m.params.request.url); });
  await send("Network.enable");
  const far = "https://pic.example.invalid/far.png";
  const onePx = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  // (two distinct 40 MP pictures: together exactly the 80 MP a document shows; the second differs in a data byte only)
  const sized = (w, h, k = 0) => { const b = Buffer.from(onePx, "base64"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[40] ^= k; return b.toString("base64"); };
  const allRendered = `sagebrush.notebook.cells().every((c) => c.type !== "markdown" || c.el.classList.contains("rendered"))`;
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [
    { id: "g1", type: "markdown", code: `![far](${far})\n\n` + "```\nx <- c(1L)\n```" },
    { id: "g2", type: "markdown", code: `![big](data:image/png;base64,${sized(8000, 5000)}) ![big2](data:image/png;base64,${sized(8000, 5000, 1)})` },
  ] })}), 1)`);
  await until(allRendered, 15000);
  ok(await ev(`!!sagebrush.notebook.cells()[0].md.querySelector("button.remote-picture")`), "a Python notebook's remote picture waits for its click");
  // (made here: a notebook created on this device shows remote pictures without a click, which the last one's must not get)
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", here: true, cells: [{ id: "h1", type: "markdown", code: `![dot](data:image/png;base64,${onePx})\n\n` + "```\nx <- c(1L)\n```" }] })}), 1)`);
  await until(allRendered, 15000);
  await sleep(500);
  ok(!requested.some((u) => u.startsWith(far)), "opening an R notebook after it requests nothing of the last notebook's click-gated picture: " + J(requested.filter((u) => u.includes("example.invalid"))));
  ok(await ev(`!!sagebrush.notebook.cells()[0].md.querySelector('img[src^="data:image/png"]')`), "...and the R notebook's small picture shows: the last notebook's big ones spent none of its budget");
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "k1", type: "markdown", code: `![far](${far})\n\n` + "```\nx <- c(1L)\n```" }] })}), 1)`);
  await until(allRendered, 15000);
  await ev(`(sagebrush.notebook.cells()[0].md.querySelector("button.remote-picture").click(), 1)`);
  ok(await until(`!!sagebrush.notebook.cells()[0].md.querySelector('img[src="${far}"]')`, 10000), "a click loads the remote picture");
  await ev(`(sagebrush.notebook.cells()[0].md.querySelector('img[src="${far}"]').dataset.kept = "1", 1)`);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  ok(await ev(`(() => { const md = sagebrush.notebook.cells()[0].md; return md.querySelector('img[data-kept="1"]') !== null && !md.querySelector("button.remote-picture") && md.querySelector("pre.code code").textContent.startsWith("x <- c(1L)") && !!md.querySelector("pre.code code .hf"); })()`),
    "a mode switch keeps the loaded picture (the same element, no load button), and its fence is drawn as R");
  // (a selection in an unlabelled fence through mode switches)
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "s1", type: "markdown", code: "```\nanswer = c(42)\n```" }] })}), 1)`);
  await until(allRendered, 15000);
  const selectFence = `(() => { const code = sagebrush.notebook.cells()[0].md.querySelector("pre.code code"); const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); })()`;
  // (a fence the selection touches isn't drawn again while it does: the selection and its nodes stay; it is drawn in
  // the new language once the selection leaves it)
  const fenceState = `[getSelection().toString(), !!sagebrush.notebook.cells()[0].md.querySelector("pre.code code .hf")]`;
  const picked = await ev(selectFence);
  const node0 = await ev(`(sagebrush.notebook.cells()[0].md.querySelector("pre.code code").firstChild.__mark = 1, 1)`);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  const kept1 = await ev(fenceState);
  const sameNode = await ev(`sagebrush.notebook.cells()[0].md.querySelector("pre.code code").firstChild.__mark === 1`);
  await ev("(getSelection().removeAllRanges(), 1)");
  await sleep(200);
  const left1 = await ev(fenceState);
  await ev(selectFence);
  await ev(`(sagebrush.notebook.setMode("python"), 1)`);
  const kept2 = await ev(fenceState);
  await ev("(getSelection().removeAllRanges(), 1)");
  await sleep(200);
  const left2 = await ev(fenceState);
  ok(node0 === 1 && picked.startsWith("answer = c(42)") && kept1[0] === picked && !kept1[1] && sameNode && left1[0] === "" && left1[1] && kept2[0] === picked && kept2[1] && left2[0] === "" && !left2[1],
    "a selected unlabelled fence keeps its selection and nodes through a mode switch, and is drawn in the new language once the selection leaves it (Python to R and back): " + J({ picked, kept1, sameNode, left1, kept2, left2 }));
  // (a caret inside the fence: the fence waits, the caret keeps its node and offset; it is drawn once the caret leaves)
  const caretAt3 = `(() => { const code = sagebrush.notebook.cells()[0].md.querySelector("pre.code code"); const t = document.createTreeWalker(code, NodeFilter.SHOW_TEXT).nextNode(); t.__caret = 1; getSelection().collapse(t, 3); return !!code.querySelector(".hf"); })()`;
  const caretNow = `(() => { const code = sagebrush.notebook.cells()[0].md.querySelector("pre.code code"), s = getSelection(); return [s.isCollapsed, s.anchorNode?.__caret === 1, s.anchorOffset, !!code.querySelector(".hf")]; })()`;
  const carets = [];
  for (const m of ["r", "python"]) {
    const hfBefore = await ev(caretAt3);
    await ev(`(sagebrush.notebook.setMode("${m}"), 1)`);
    const now = await ev(caretNow);
    await ev("(getSelection().removeAllRanges(), 1)");
    await sleep(200);
    carets.push([hfBefore, now, await ev(`!!sagebrush.notebook.cells()[0].md.querySelector("pre.code code .hf")`)]);
  }
  ok(carets.every(([hfBefore, now, hfAfter], i) => now[0] && now[1] && now[2] === 3 && now[3] === hfBefore && hfAfter === (i === 0)),
    "a caret inside an unlabelled fence keeps its node and offset through a mode switch; the fence is drawn in the new language once the caret leaves, both ways: " + J(carets));
  // (and a selection from the paragraph before into the fence keeps both ends)
  await ev(`(sagebrush.notebook.load(${J({ mode: "python", cells: [{ id: "s2", type: "markdown", code: "before\n\n```\nanswer = c(42)\n```\n\nafter" }] })}), 1)`);
  await until(allRendered, 15000);
  const across = await ev(`(() => { const md = sagebrush.notebook.cells()[0].md, p = md.querySelector("p"), code = md.querySelector("pre.code code"); const r = document.createRange(); r.setStart(p.firstChild, 2); r.setEnd(code, code.childNodes.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); })()`);
  await ev(`(sagebrush.notebook.setMode("r"), 1)`);
  const across1 = await ev("getSelection().toString()");
  await ev(`(sagebrush.notebook.setMode("python"), 1)`);
  const across2 = await ev("getSelection().toString()");
  ok(/^fore\s+answer = c\(42\)/.test(across) && across1 === across && across2 === across,
    "...and one from the paragraph before into the fence keeps both its ends, both ways: " + J({ across, across1, across2 }));
  // (a backward selection keeps its direction: inside the fence, and from the paragraph after to the one before)
  const point = `(el, n) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode()); ) { if (n <= t.length) return [t, n]; n -= t.length; } }`;
  const offsetIn = `(el, node, off) => { const r = document.createRange(); r.setStart(el, 0); r.setEnd(node, off); return r.toString().length; }`;
  const md0 = `sagebrush.notebook.cells()[0].md`;
  const backInside = `(() => { const code = ${md0}.querySelector("pre.code code"), p = ${point}; getSelection().setBaseAndExtent(...p(code, 6), ...p(code, 1)); return getSelection().toString(); })()`;
  const readInside = `(() => { const code = ${md0}.querySelector("pre.code code"), s = getSelection(), o = ${offsetIn}; return [s.toString(), code.contains(s.anchorNode) && o(code, s.anchorNode, s.anchorOffset), code.contains(s.focusNode) && o(code, s.focusNode, s.focusOffset)]; })()`;
  const backOutside = `(() => { const ps = ${md0}.querySelectorAll("p"); getSelection().setBaseAndExtent(ps[1].firstChild, 2, ps[0].firstChild, 2); return getSelection().toString(); })()`;
  const readOutside = `(() => { const ps = ${md0}.querySelectorAll("p"), s = getSelection(); return [s.toString(), s.anchorNode === ps[1].firstChild && s.anchorOffset, s.focusNode === ps[0].firstChild && s.focusOffset]; })()`;
  const backs = [];
  for (const m of ["r", "python"]) {
    const inside = await ev(backInside);
    await ev(`(sagebrush.notebook.setMode("${m}"), 1)`);
    backs.push([inside, await ev(readInside)]);
    const outside = await ev(backOutside);
    await ev(`(sagebrush.notebook.setMode("${m === "r" ? "python" : "r"}"), 1)`);
    backs.push([outside, await ev(readOutside)]);
    await ev(`(sagebrush.notebook.setMode("${m}"), 1)`);
  }
  ok(backs.every(([before, [after, anchor, focus]], i) => after === before && (i % 2 === 0 ? before === "nswer" && anchor === 6 && focus === 1 : anchor === 2 && focus === 2)),
    "a backward selection keeps its text and direction (anchor after focus) through mode switches: inside the fence, and from the paragraph after to the one before: " + J(backs));
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  console.log(process.exitCode ? "FAIL: the R notebook" : `ok: the R notebook, ${checks} checks`);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
