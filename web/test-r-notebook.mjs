// ci: web-browser/notebook order=62
// An R notebook on the full page in headless Chromium: the mode menu offers R; a cell runs R on Sagebrush's R
// (lib/_rill, fetched as its own lazy group), R prints its own values, variables persist from cell to cell, and a
// function R has that Sagebrush doesn't implement yet says so on the cell's error output.  With the page's own default
// (no reactivity set here): an R notebook is not reactive, and its cells are never given to the Python analyzer, so
// R's own syntax (1L) runs and isn't flagged failed; its cells are highlighted as R; a share link keeps R (m=r); graph() says
// a cell that raised is failed and one stopped is interrupted.  Serve web/dist first:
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
  // (its cells are highlighted as R: web/notebook/highlight-r.js)
  const spans = (i) => ev(`[...sagebrush.notebook.cells()[${i}].hl.querySelectorAll('span')].map((e) => e.className + ' ' + e.textContent)`);
  const hl0 = await spans(0), hl4 = await spans(4);
  ok(["hk <-", "hf c", "hn 4", "hn 15"].every((t) => hl0.includes(t)), "an R cell is highlighted as R (<-, the called c, numbers): " + J(hl0));
  ok(["hf plot", 'hs "Weight (1000 lbs)"', "hk <-", "hf lm"].every((t) => hl4.includes(t)) && !hl4.some((t) => t.endsWith(" wt") || t.endsWith(" mtcars")),
    "...calls, strings and <- are, plain names aren't: " + J(hl4));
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
  // (graph() says how each R cell's run ended, with no reactive scheduler to ask (#4170): an error is "failed", Stop
  // "interrupted", and a later run that finishes is "ok" again)
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "g1", code: "1L + 2L" }, { id: "g2", code: "stop('boom')" }, { id: "g3", code: "repeat {}" }] })}), 1)`);
  const states = () => ev("sagebrush.notebook.graph().map((g) => g.state)");
  await run(0);
  await run(1);
  await ev("(window.__g3 = sagebrush.notebook.run(sagebrush.notebook.cells()[2]), 1)");
  ok(await until(`sagebrush.notebook.cells()[2].el.classList.contains("running")`), "a cell that loops forever runs");
  await sleep(300);
  await ev("(sagebrush.kernel.interrupt(), 1)");
  await ev("window.__g3.then(() => 1)", 30000);
  const g = await states();
  ok(J(g) === J(["ok", "failed", "interrupted"]) && /KeyboardInterrupt/.test(await out(2)) && /boom/.test(await out(1)),
    "graph() of an R notebook: a cell that raised is failed and one stopped is interrupted, not ok: " + J(g));
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[2], "4L"), 1)`);
  await run(2);
  const g2 = await states();
  ok(J(g2) === J(["ok", "failed", "ok"]) && /\[1\] 4/.test(await out(2)), "...and run again to the end, ok: " + J(g2));
  // (a run's end is its cell's while the cell shows that run's prompt number: not another cell given its id, removed and
  // added again unrun; never the last run's end once a rerun is shown finished; not a run ended by a restart, once
  // its outputs are cleared; not another document's cell with that id)
  await ev(`sagebrush.notebook.applyEdits({ remove: ["g2"] }).then(() => sagebrush.notebook.applyEdits({ insert: [{ id: "g2", code: "42L", after: "g1" }] }, { run: false })).then(() => 1)`);
  const g3 = await states();
  ok(J(g3) === J(["ok", "ok", "ok"]) && (await ev("sagebrush.notebook.cells()[1].n.textContent")) === "[ ]", "a cell removed and added again with its id, not run: ok, not the removed cell's failed: " + J(g3));
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "stop(42)"), 1)`);
  await run(1);
  const g4 = (await states())[1];
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "42L"), 1)`);
  const seen = await ev(`new Promise((done) => {
    const nb = sagebrush.notebook, c = nb.cells()[1];
    const mo = new MutationObserver(() => { if (!c.el.classList.contains("running") && !c.el.classList.contains("queued") && c.out.textContent.includes("[1] 42")) { mo.disconnect(); done(nb.graph()[1].state); } });
    mo.observe(c.el, { attributes: true, childList: true, subtree: true, characterData: true });
    nb.run(c);
    setTimeout(() => done("timeout"), 60000);
  })`, 70000);
  ok(g4 === "failed" && seen === "ok", "a rerun that finishes is ok as soon as it is shown finished, never the last run's failed: " + J([g4, seen]));
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], "stop('again')"), 1)`);
  await run(1);
  const g45 = (await states())[1];
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "g2", code: "42L" }, { id: "g3", code: "repeat {}" }] })}), 1)`);
  const g5 = await states();
  ok(g45 === "failed" && J(g5) === J(["ok", "ok"]), "another document's cell with a failed cell's id: ok: " + J([g45, g5]));
  await ev("(window.__g3 = sagebrush.notebook.run(sagebrush.notebook.cells()[1]), 1)");
  ok(await until(`sagebrush.notebook.cells()[1].el.classList.contains("running")`), "a cell that loops forever runs again");
  await sleep(300);
  await ev("(sagebrush.notebook.restart(), 1)");
  await ev("window.__g3.then(() => 1)", 30000);
  const g6 = (await states())[1];
  await ev("(sagebrush.notebook.clearOutputs(), 1)");
  const g7 = (await states())[1];
  ok(g6 === "stale" && g7 === "ok", "a run ended by a restart: stale, then ok once outputs are cleared, not interrupted: " + J([g6, g7]));
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  console.log(process.exitCode ? "FAIL: the R notebook" : `ok: the R notebook, ${checks} checks`);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
