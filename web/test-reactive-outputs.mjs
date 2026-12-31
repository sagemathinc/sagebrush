// ci: web-browser/reactive order=82
// IPython's output names in the reactive notebook (design/reactive-notebook.md), on the full page in headless
// Chromium, typed and run with Shift+Enter as a person does:
//   1. William's report: cell 1 `10`, cell 2 `_`, both show 10; cell 1 changed to `5`, Shift+Enter: cell 2 shows 5;
//   2. __ and ___ are the 2nd and 3rd nearest cells above that showed a value; a cell showing none is skipped;
//   3. the value is the cell above's, not the last one run: a cell below that runs first doesn't change it.
//   4. a cell that stops or starts showing a value moves ___ for a reader below it that it doesn't supply: it reruns.
//   5. a cell that showed a value and then gets an error (a cycle, import *, a syntax error) or raises: its old value
//      is no reader's `_` any more, now or when the reader runs again.
// Serve web/dist first:
//   bun web/build.ts && bash web/run-tests.sh reactive-outputs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = (process.env.SB_URL ?? "http://127.0.0.1:8765/") + "?reactive";
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-reactive-outputs-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
process.on("exit", () => { try { chrome.kill("SIGKILL"); } catch {} });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
// (every CDP call has its own deadline)
const send = (method, params = {}) => Promise.race([
  new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); }),
  sleep(30000).then(() => { throw new Error(`no answer to ${method} in 30 s`); }),
]);
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
const ready = "window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready";
const out = (i) => ev(`sagebrush.notebook.cells()[${i}].out.textContent.trim()`);
const count = () => ev("sagebrush.notebook.cells().length");
// (cell i, made if needed, its text replaced as typed, then Shift+Enter: a trusted key, the person's)
// (and waits for that run: a run has started, and nothing is queued or running)
const typeAndRun = async (i, text) => {
  await ev(`(() => { const nb = sagebrush.notebook; while (nb.cells().length <= ${i}) nb.addCell(''); const c = nb.cells()[${i}]; window.__started = false; const off = nb.on('running', on => { if (on) { window.__started = true; off(); } }); c.ta.focus(); c.ta.select(); return true; })()`);
  await send("Input.insertText", { text });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  await until("window.__started");
  await settled();
};
// (nothing queued or running)
const settled = () => until("!document.querySelector('#cells .cell.running, #cells .cell.queued')", 30000);
try {
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(navigator, "modelContext", { value: { registerTool(t) { (window.__tools ??= {})[t.name] = t; } } });` });
  await send("Page.navigate", { url: base });
  await until(ready);
  // (a new notebook: nothing from an earlier test)
  const k = await ev("sagebrush.kernel.uid");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 15000);
  ok(await ev("!!sagebrush.notebook.reactive"), "the reactive notebook is on");
  await ev("sagebrush.notebook.setBudget(Infinity); true");

  // 1. William's report, as he did it
  await typeAndRun(0, "10");
  await settled();
  await typeAndRun(1, "_");
  await settled();
  ok((await out(0)) === "10" && (await out(1)) === "10", `cell 1 \`10\`, cell 2 \`_\`: both show 10 (${await out(0)}, ${await out(1)})`);
  await typeAndRun(0, "5");
  await settled();
  await until("sagebrush.notebook.cells()[1].out.textContent.trim() === '5'", 15000).catch(() => {});
  ok((await out(0)) === "5" && (await out(1)) === "5", `cell 1 changed to \`5\`, Shift+Enter: cell 2 shows 5 (${await out(0)}, ${await out(1)})`);

  // 2. __ and ___, and a cell showing nothing skipped (cells 3, 4: one showing nothing, then all three)
  await typeAndRun(2, "x = 1");
  await settled();
  await typeAndRun(3, "(_, __, ___)");
  await settled();
  ok((await out(3)) === "(5, 5, '')", `__ and ___: the 2nd and 3rd cells above that showed a value, the one showing nothing skipped (${await out(3)})`);
  await typeAndRun(0, "7");
  await settled();
  await until("sagebrush.notebook.cells()[3].out.textContent.trim() === '(7, 7, \\'\\')'", 15000).catch(() => {});
  ok((await out(1)) === "7" && (await out(3)) === "(7, 7, '')", `a change at the top reaches both (${await out(1)}, ${await out(3)})`);

  // 3. the cell above's value, not the last one run: B reads z from D below it, so D runs first and shows 3
  const at = await count();
  await typeAndRun(at, "1");
  await settled();
  await typeAndRun(at + 2, "z = 3\nz");
  await settled();
  await typeAndRun(at + 1, "_ + z");
  await settled();
  ok((await out(at + 1)) === "4", `\`_ + z\` below \`1\`, with \`z = 3; z\` below it run first: 1 + 3 = 4, not 3 + 3 (${await out(at + 1)})`);
  await typeAndRun(at + 2, "z = 30\nz");
  await settled();
  await until(`sagebrush.notebook.cells()[${at + 1}].out.textContent.trim() === '31'`, 15000).catch(() => {});
  ok((await out(at + 1)) === "31", `changing D reruns B with A's value still: 1 + 30 = 31 (${await out(at + 1)})`);

  // 4. a cell that stops or starts showing a value moves ___ for a reader below it that it doesn't supply.
  // Stops: below D (showing 30), P `100`, Q `200`, S `300`, R `___` (100); Q to `y = 0`: R's ___ is D's 30.
  const p = at + 3;
  for (const [i, code] of [[p, "100"], [p + 1, "200"], [p + 2, "300"], [p + 3, "___"]]) { await typeAndRun(i, code); await settled(); }
  ok((await out(p + 3)) === "100", `\`___\` below \`100\`, \`200\`, \`300\`: 100 (${await out(p + 3)})`);
  await typeAndRun(p + 1, "y = 0");
  await settled();
  await until(`sagebrush.notebook.cells()[${p + 3}].out.textContent.trim() === '30'`, 15000).catch(() => {});
  ok((await out(p + 3)) === "30", `the 2nd of them stops showing a value: \`___\` reruns, now D's 30 (${await out(p + 3)})`);
  // Starts: below R (showing 30), P2 `1000`, Q2 `y = 0`, S2 `3000`, R2 `___` (R's 30); Q2 to `2000`: R2's ___ is P2's 1000.
  const q = p + 4;
  for (const [i, code] of [[q, "1000"], [q + 1, "y = 0"], [q + 2, "3000"], [q + 3, "___"]]) { await typeAndRun(i, code); await settled(); }
  ok((await out(q + 3)) === "30", `\`___\` below \`1000\`, \`y = 0\`, \`3000\`: the 3rd cell above showing one, 30 (${await out(q + 3)})`);
  await typeAndRun(q + 1, "2000");
  await settled();
  await until(`sagebrush.notebook.cells()[${q + 3}].out.textContent.trim() === '1000'`, 15000).catch(() => {});
  ok((await out(q + 3)) === "1000", `the middle one starts showing a value: \`___\` reruns, now 1000 (${await out(q + 3)})`);

  // 5. `1`, `a = 2; a`, `_ * 100` (200); the middle cell can't run or raises: the reader takes the 1 above it
  for (const [what, code] of [["a cycle", "a = b\na"], ["import *", "from math import *\na = 2\na"], ["a syntax error", "a = (\na"], ["an exception", "a = 1 / 0\na"]]) {
    const s = await count();
    await typeAndRun(s, "1");
    await typeAndRun(s + 1, "a = 2\na");
    await typeAndRun(s + 2, "_ * 100");
    await typeAndRun(s + 3, "b = a");
    const was = await out(s + 2);
    await typeAndRun(s + 1, code);
    await until(`sagebrush.notebook.cells()[${s + 2}].out.textContent.trim() === '100'`, 10000).catch(() => {});
    const now = await out(s + 2);
    await typeAndRun(s + 2, "_ * 1000");
    ok(was === "200" && now === "100" && (await out(s + 2)) === "1000", `${what} in the cell above: \`_ * 100\` was ${was}, is ${now}; \`_ * 1000\` is ${await out(s + 2)}`);
    // (the next round's names are its own)
    await typeAndRun(s + 1, "None");
    await typeAndRun(s + 3, "None");
  }

  // Positions include empty code cells. Record the prompt during the run too, before any result exists.
  const prev = await ev("sagebrush.kernel.uid");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`sagebrush.kernel.uid !== ${prev} && sagebrush.kernel.ready`);
  const positions = await ev(`(async () => {
    const nb = sagebrush.notebook;
    nb.load({ mode: "python", cells: [
      { id: "a", code: "1", n: 9, outputs: [{ output_type: "execute_result", execution_count: 7, data: { "text/plain": "1" }, metadata: { keep: true } }] },
      { id: "m", type: "markdown", code: "# Heading" }, { id: "b", code: "" }, { id: "c", code: "42" }
    ] });
    const prompts = () => nb.cells().map(c => c.n.textContent);
    const [a, m, b, c] = nb.cells(), before = prompts();
    nb.setInput(b, "0");
    const typed = prompts();
    nb.setInput(b, "");
    const during = [];
    const stop = nb.on("running", on => { if (on) queueMicrotask(() => during.push([c.n.textContent, getComputedStyle(c.n).visibility])); });
    for (let i = 0; i < 5; i++) await nb.run(c);
    stop();
    const after = prompts();
    const top = nb.addCell("", { first: true });
    const added = prompts();
    top.el.querySelector('[data-a=del]').click();
    const removed = prompts();
    c.el.querySelector('[data-a=up]').click();
    const moved = [c.n.textContent, b.n.textContent, c.runb.getAttribute("aria-label")];
    nb.setType(m, "code");
    const converted = prompts();
    nb.setType(m, "raw");
    const raw = prompts();
    const read = JSON.parse((await __tools.read_notebook.execute()).content[0].text);
    const graph = JSON.parse((await __tools.notebook_graph.execute()).content[0].text);
    const saved = JSON.parse(await sagebrush.imagesTest.exportIpynb());
    nb.setReactive(false);
    const classic = prompts();
    await nb.run(c);
    const next = c.n.textContent;
    nb.setReactive(true);
    return { before, typed, during, after, added, removed, moved, converted, raw, classic, next, back: prompts(),
      read: read.cells.map(c => [c.id, c.n, c.type]), graph: graph.map(c => [c.id, c.n, c.index]),
      saved: saved.cells.map(c => c.execution_count), outputs: saved.cells.map(c => c.outputs?.[0]?.execution_count),
      kept: saved.cells[0].outputs[0].metadata.keep };
  })()`);
  const row = (what, expected) => ok(JSON.stringify(positions[what]) === JSON.stringify(expected), what + " " + JSON.stringify(positions[what]));
  for (const what of ["before", "typed", "after", "removed", "raw", "back"]) row(what, ["[1]", "", "[2]", "[3]"]);
  row("during", Array(5).fill(["[3]", "visible"]));
  row("added", ["[1]", "[2]", "", "[3]", "[4]"]);
  row("moved", ["[2]", "[3]", "Run cell 2"]);
  row("converted", ["[1]", "[2]", "[3]", "[4]"]);
  row("read", [["a", 1, null], ["m", null, "raw"], ["c", 2, null], ["b", 3, null]]);
  row("graph", [["a", 1, 0], ["c", 2, 2], ["b", 3, 3]]);
  row("saved", [1, null, 2, 3]);
  row("outputs", [1, null, 2, null]);
  row("kept", true);
  row("classic", ["[9]", "", "[5]", "[ ]"]);
  row("next", "[6]");

  const remote = await ev(`(() => {
    const nb = sagebrush.notebook, doc = nb.snapshot(), c = nb.cells()[2], result = c.out.firstChild;
    [doc.cells[2], doc.cells[3]] = [doc.cells[3], doc.cells[2]];
    doc.cells[2].n = "2";
    doc.cells[3].n = "3";
    doc.cells[3].outputs[0].execution_count = 3;
    nb.applyRemote(doc);
    return [c.n.textContent, result === c.out.firstChild, nb.snapshot().cells[3].outputs[0].execution_count];
  })()`);
  ok(JSON.stringify(remote) === JSON.stringify(["[3]", true, 3]), "remote move keeps the result and renumbers it " + JSON.stringify(remote));
  const reports = await ev(`(async () => {
    const nb = sagebrush.notebook;
    const edit = JSON.parse((await __tools.edit_notebook.execute({ set: [{ id: "c", code: "43" }] })).content[0].text);
    // Restore the saved result. A different count alone is not a difference in what the cell showed.
    const doc = nb.snapshot();
    doc.cells[3].outputs[0].execution_count = 27;
    nb.load(doc);
    const verify = JSON.parse((await __tools.verify_notebook.execute()).content[0].text);
    return [edit.cell_numbers, verify.cell_numbers, verify.changed.some(c => c.id === "c")];
  })()`);
  const numbers = { a: 1, b: 2, c: 3 };
  ok(JSON.stringify(reports) === JSON.stringify([numbers, numbers, false]), "edit and verify by id " + JSON.stringify(reports));
  const cancelled = await ev(`(async () => {
    const nb = sagebrush.notebook;
    nb.clearOutputs();
    const cleared = nb.cells().map(c => c.n.textContent);
    nb.load({ mode: "python", cells: [{ id: "md", type: "markdown", code: "heading" },
      { id: "f", code: "fail = 1 / 0" }, { id: "g", code: "fail" }] });
    await nb.runAll();
    return [cleared, nb.cells().map(c => c.n.textContent), nb.cells()[2].out.textContent.trim()];
  })()`);
  ok(JSON.stringify(cancelled) === JSON.stringify([["[1]", "", "[2]", "[3]"], ["", "[1]", "[2]"],
    "Not run: cell 1, which this cell depends on, raised an error."]), "clear, failure and cancellation " + JSON.stringify(cancelled));
  const renumbered = await ev(`(() => {
    const nb = sagebrush.notebook;
    nb.setType(nb.cells()[0], "code");
    return [nb.cells()[2].out.textContent, nb.snapshot().cells[2].outputs[0].text];
  })()`);
  ok(renumbered.every(s => s.trim() === "Not run: cell 2, which this cell depends on, raised an error."), "renumbered cancellation shown and saved " + JSON.stringify(renumbered));
  const view = await ev(`(async () => {
    const nb = sagebrush.notebook;
    nb.load({ mode: "python", cells: [{ id: "md", type: "markdown", code: "text" },
      { id: "empty", code: "" }, { id: "last", code: "print(42)" }] });
    const [md, empty, last] = nb.cells();
    const stale = [empty, last].map(c => c.el.classList.contains("stale"));
    nb.setReadOnly(true);
    const visible = empty.n.textContent === "[1]" && empty.n.getBoundingClientRect().width > 0 &&
      getComputedStyle(empty.n).visibility === "visible" && !empty.runb.getBoundingClientRect().width;
    nb.setReadOnly(false);
    empty.ta.focus();
    const height = empty.el.offsetHeight, gap = empty.n.getBoundingClientRect().left - empty.runb.getBoundingClientRect().right;
    nb.setExecCount(0);
    await nb.run(last);
    const doc = nb.snapshot();
    doc.cells[0].code = "changed";
    nb.applyRemote(doc);
    nb.setReactive(false);
    const classic = [empty.n.textContent, last.n.textContent], baseline = empty.el.offsetHeight;
    const edit = JSON.parse((await __tools.edit_notebook.execute({ set: [{ id: "md", code: "text" }] })).content[0].text);
    const verify = JSON.parse((await __tools.verify_notebook.execute()).content[0].text);
    nb.setReactive(true);
    return { stale, visible, height, gap, baseline, classic, maps: ["cell_numbers" in edit, "cell_numbers" in verify] };
  })()`);
  ok(JSON.stringify(view.stale) === "[false,false]", "digits alone do not make unrun cells stale " + JSON.stringify(view.stale));
  ok(view.visible, "read-only shows the code position and hides Run");
  ok(view.height === view.baseline && view.height > 0 && view.gap > 0, "one-line height matches classic with space beside Run " + JSON.stringify(view));
  ok(JSON.stringify(view.classic) === '["[ ]","[1]"]', "remote text edit preserves classic prompts " + JSON.stringify(view.classic));
  ok(!view.maps.some(Boolean), "classic edit and verify omit cell_numbers");
  await ev('sagebrush.notebook.load({ mode: "python", cells: [{ id: "input", code: "" }] })');
  const hint = "a reactive notebook has no Out[]/_N: give the value a name (x = ...) and use x";
  for (const code of ["Out[1]", "In[0]", "_123", "_i42", "_i", "_12a", "Other", "raise ValueError('Out')"]) {
    const want = ["Out[1]", "In[0]", "_123", "_i42"].includes(code);
    const [text, error] = await ev(`(async () => {
      const nb = sagebrush.notebook, c = nb.cells()[0];
      nb.setInput(c, ${JSON.stringify(code)});
      await nb.run(c);
      return [c.out.textContent, nb.snapshot().cells[0].outputs[0]];
    })()`);
    if (code === "_i42") ok(error.evalue === "name '_i42' is not defined\n" + hint, "saved NameError uses the name as written " + error.evalue);
    ok(error?.ename === (code.startsWith("raise") ? "ValueError" : "NameError") && text.includes(hint) === want && error.evalue.includes(hint) === want, code + " hint=" + want + " " + text.trim());
  }
  const own = await ev(`(async () => {
    const nb = sagebrush.notebook;
    nb.load({ mode: "python", cells: [{ id: "first", code: '_1 = "mine"' }, { id: "second", code: "print(_1)" }] });
    await nb.runAll();
    return [nb.cells()[1].out.textContent, nb.snapshot().cells[1].outputs[0]?.evalue];
  })()`);
  ok(own[0].includes("NameError") && own[1] === "name '_1' is not defined" && !own[0].includes(hint), "a private binding is not missing history " + JSON.stringify(own));
  await ev(`(async () => { const nb = sagebrush.notebook, c = nb.cells()[0]; nb.setReactive(false); nb.setInput(c, "Out[1]"); await nb.run(c); })()`);
  ok((await out(0)).includes("NameError") && !(await out(0)).includes(hint), "classic NameError has no reactive hint");
} catch (e) {
  ok(false, "threw: " + (e?.stack ?? e));
} finally {
  try { ws.close(); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
