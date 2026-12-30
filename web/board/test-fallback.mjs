// ci: web-browser/board-b order=130
// Run against the built site, as test-modes does. Substitute only FallbackKernel's
// connection. Count what actually crosses the port, including after Forget.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { browser } from "./test-board-journal-lib.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const br = await browser();
const check = (ok, name) => { assert.ok(ok, name); console.log("ok   " + name); };
async function open(query, missing = false) {
  const t = await br.tab();
  if (missing) {
    await t.send("Network.enable");
    await t.send("Network.setBlockedURLs", { urls: ["*/fallback/"] });
  }
  await t.go(base + "board/?new=python" + query);
  await t.until("window.sagebrush?.board?.opened()");
  await t.ev(`(async () => {
    window.B = sagebrush.board;
    window.buttons = () => [...document.querySelectorAll("[data-sbb=lang] button")].filter(b => ["cpython","gnur"].includes(b.dataset.mode));
    window.click = part => document.querySelector("[data-sbb=" + part + "]").click();
    window.calls = [];
    window.openedFrames = 0;
    window.frames = () => document.querySelectorAll("iframe.stub").length;
    window.page = await import(new URL("board.js", location.href).href);
    const f = page.host.fallbacks, make = f.make;
    f.make = () => make({ connect(runtime, opened) {
      const frame = document.createElement("iframe");
      openedFrames++;
      frame.hidden = true;
      frame.className = "stub";
      document.body.append(frame);
      const { port1, port2 } = new MessageChannel();
      port2.onmessage = ({ data: { op, id, code, seed } }) => {
        if (op === "close") { calls.push("close"); return; }
        if (op === "run") {
          calls.push([runtime, code, seed]);
          if (runtime === "webr" && code === "stop(42)") {
            port2.postMessage({ t: "out", id, text: "Error: 42", err: true });
            port2.postMessage({ t: "done", id, ms: 1, error: true });
            return;
          }
          if (window.holdNext) {
            window.holdNext = false;
            window.finish = () => port2.postMessage({ t: "done", id, ms: 1 });
            return;
          }
          port2.postMessage({ t: "out", id, text: runtime + " " + code });
        }
        port2.postMessage({ t: "done", id, ms: 1 });
      };
      opened();
      port2.postMessage({ t: "ready", ms: 1 });
      return { port: port1, close() { port1.close(); port2.close(); frame.remove(); } };
    } });
  })()`);
  return t;
}

try {
  const off = await open("");
  check(await off.ev("!buttons().length"), "flag off hides both runtimes");
  await off.ev('B.load({ mode: "cpython", nodes: [{ id: "a", code: "print(7)" }] })');
  await off.ev("B.outputs()");
  check(await off.ev('!document.querySelector("[data-sbb=runpaused]").hidden && !calls.length && !frames()'), "unapproved saved CPython waits before opening a frame");
  await off.ev('click("runpaused")');
  await off.until('B.outputs().then(o => o[0]?.output.trim() === "pyodide print(7)")');
  check(await off.ev('buttons().find(b => b.dataset.mode === "cpython")?.getAttribute("aria-pressed") === "true"'), "flag off runs the approved saved language and shows it selected");
  const dir = mkdtempSync(join(tmpdir(), "board-fallback-"));
  try {
    const file = join(dir, "board.html"), exported = await br.tab();
    writeFileSync(file, await off.ev("B.exportHtml()"));
    await exported.go(pathToFileURL(file).href + "?fallback-runtimes");
    await exported.until(`document.querySelector(".board-code-refused")?.textContent.includes("can't run here")`);
    check(await exported.ev(`!document.querySelector('[data-mode=gnur], [data-mode=cpython], iframe[src*="/fallback/"]')`), "download explains the refusal without offering a runtime");
    await exported.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
  await off.ev('click("forgetrun"); B.run(["a"])');
  check(await off.ev('calls.length === 1 && calls[0][0] === "pyodide"'), "dispatch gate blocks Run after Forget");
  await off.ev('B.load({ nodes: [{ id: "t", text: "ordinary" }] })');
  check(await off.ev("!buttons().length"), "leaving the saved mode removes both choices");
  await off.close();

  const { ev, until } = await open("&fallback-runtimes");
  check(await ev(`buttons().map(b => b.textContent).join("|") === "Python (CPython)|R (GNU R)" &&
    buttons()[0].title.includes("Pyodide") && buttons()[1].title.includes("webR")`), "flag on offers both notebook choices");
  await ev('click("menubtn"); buttons()[0].click()');
  await until('B.snapshot().doc.mode === "cpython"');
  await ev('B.personEditForTests(d => { d.nodes = [{ id: "x", code: "print(9)" }]; })');
  check(await ev('B.outputs().then(o => o[0]?.output.trim() === "pyodide print(9)")'), "menu sets CPython and runs the item through Pyodide");
  await until('document.querySelector(".board-code-src span") !== null');
  await ev('B.load({ nodes: [{ id: "p", code: "print(6*7)" }, { id: "r", mode: "gnur", code: "print(TRUE)" }] })');
  await ev("B.outputs()");
  check(await ev('!document.querySelector("[data-sbb=runpaused]").hidden && !calls.some(x => x[0] === "webr")'), "unapproved per-item GNU R waits too");
  await ev('click("runpaused")');
  await until('B.outputs().then(o => o.some(x => x.id === "p" && x.output.trim() === "42") && o.some(x => x.id === "r" && x.output.trim() === "webr print(TRUE)"))');
  // (the language label and the highlighting are drawn after the outputs settle, a frame or more later: wait for them)
  await until('document.querySelector(".board-lang")?.textContent === "R (GNU R)"');
  check(await ev('document.querySelector(".board-lang")?.textContent === "R (GNU R)"'), "Python and per-item GNU R run side by side");
  await until(`[...document.querySelectorAll(".board-code-src .hk")].some(e => e.textContent === "TRUE")`);
  check(await ev(`[...document.querySelectorAll(".board-code-src .hk")].some(e => e.textContent === "TRUE")`), "GNU R highlights TRUE as an R keyword");
  await ev('B.edit(d => { d.nodes[1].code = "print(FALSE)"; })');
  await ev("B.outputs()");
  check(await ev('!document.querySelector("[data-sbb=runpaused]").hidden && !calls.some(x => x[1] === "print(FALSE)")'), "changed fallback code needs fresh approval");
  const held = await ev("B.run()");
  check(held.find(o => o.id === "p")?.output.trim() === "42" && held.find(o => o.id === "r")?.output.trim() === "webr print(TRUE)",
    "while approval is pending, Run keeps the unchanged and changed items' previous outputs");
  check(await ev('calls.filter(x => x[0] === "webr").length === 1'), "no fallback dispatch while held");
  const count = await ev("openedFrames");
  await ev("page.mounted.destroy()");
  await until("!frames()", 5000).catch(() => {});
  check(count > 0 && await ev(`!frames() && calls.filter(x => x === "close").length === ${count}`), "close stops each runtime and removes every fallback frame");

  // Observe the actual dispatches across approval and through a slow restart.
  const replay = await open("&fallback-runtimes");
  await replay.ev('B.load({ mode: "gnur", nodes: [{ id: "a", code: "y <- 6" }, { id: "b", code: "print(y * 7)" }] })');
  await replay.ev('B.outputs().then(() => click("runpaused"))');
  await replay.until('B.outputs().then(() => calls.length === 2)');
  await replay.ev('calls.length = 0; B.edit(d => { d.nodes.shift(); })');
  check(await replay.ev('B.outputs().then(o => o[0].output.trim() === "webr print(y * 7)" && !calls.length && openedFrames === 1)'),
    "deleting a definition keeps the reader's output and runtime untouched until approval");
  // The held edit remounts the items on the next paint. Start the slow replay
  // only once the reader is visible, then check it immediately at dispatch.
  await replay.until('document.querySelector("[data-code=b] .board-code-out")?.textContent.trim() === "webr print(y * 7)"');
  await replay.ev('window.holdNext = true; click("runpaused")');
  await replay.until('!!window.finish');
  // (polled while the replay is still held: the second frame's count and the reader's repaint after the remount can land a
  //  frame later on a busy runner; a reader that lost its result while held never satisfies it and fails the row)
  const keeps = 'openedFrames === 2 && document.querySelector("[data-code=b] .board-code-out")?.textContent.trim() === "webr print(y * 7)"';
  const kept = await replay.until(keeps, 5000).then(() => true, () => false);
  check(kept, "the reader keeps its previous result while the new runtime starts: " +
    JSON.stringify(await replay.ev('[openedFrames, document.querySelector("[data-code=b] .board-code-out")?.textContent.trim()]')));
  await replay.ev("finish()");
  check(await replay.ev('B.outputs().then(o => !o[0].output)'), "a silent replay replaces the previous output");
  await replay.until('calls.includes("close")');
  assert.deepEqual(await replay.ev('calls.filter(Array.isArray).map(x => x[1])'), ["print(y * 7)"], "only the surviving reader replays, once");
  await replay.ev(`calls.length = 0; B.personEditForTests(d => {
    const preview = { at: "2026-10-15T10:00:00Z", ms: 12000, total: 12000, outputs: [{ output_type: "stream", name: "stdout", text: "saved" }] };
    d.nodes.push({ id: "c", code: "print(1)" }, { id: "slow", code: "print(2)", preview });
  })`);
  await replay.ev("B.outputs()");
  check(await replay.ev('openedFrames === 2 && calls.length === 1 && calls[0][1] === "print(1)"'), "an append keeps the runtime and runs only the added item");
  await replay.ev('calls.length = 0; B.personEditForTests(d => { d.nodes[0].code = "print(0)"; })');
  check(await replay.ev('B.outputs().then(o => o.find(x => x.id === "slow").output.trim() === "saved" && openedFrames === 3)'),
    "a source edit restarts the runtime but keeps a manual preview held");
  assert.deepEqual(await replay.ev('calls.filter(Array.isArray).map(x => x[1])'), ["print(0)", "print(1)"], "replay follows board order exactly once");
  await replay.ev('B.personEditForTests(d => { d.nodes = [{ id: "b", code: "stop(42)" }]; })');
  check(await replay.ev('B.outputs().then(([b]) => b.output.trim() === "Error: 42" && b.state === "failed")'),
    "GNU R ran the item and raised an exception");
  await replay.ev('B.personEditForTests(d => { d.nodes[0].code = "print(42)"; })');
  check(await replay.ev('B.outputs().then(([b]) => b.output.trim() === "webr print(42)" && b.state === "")'),
    "a successful rerun clears the failure");
  await replay.close();

  // Same source in both languages. The second item keeps the old interpreter alive while held.
  const move = await open("&fallback-runtimes");
  await move.ev('B.load({ mode: "gnur", nodes: [{ id: "a", code: "print(6)" }, { id: "b", code: "print(7)" }] })');
  await move.ev('B.outputs().then(() => click("runpaused"))');
  await move.until('B.outputs().then(o => o[1]?.output.trim() === "webr print(7)")');
  const beforeMove = await move.ev("B.outputs()");
  await move.ev('calls.length = 0; B.edit(d => { d.nodes[0].mode = "cpython"; })');
  assert.deepEqual(await move.ev("B.outputs()"), [{ ...beforeMove[0], state: "stale" }, beforeMove[1]], "only the moved item's output is stale");
  await move.until('document.querySelector("[data-code=a].code-stale .board-code-out")?.textContent.trim() === "webr print(6)"');
  check(await move.ev('!calls.length && openedFrames === 1 && !document.querySelector("[data-sbb=runpaused]").hidden'),
    "a held language change keeps both results without dispatch or restart");
  // (its code edited too, then another's: an item's runtime can't say what reads it, so those after it are stale as well)
  await move.ev('B.edit(d => { delete d.nodes[0].mode; d.nodes[0].code = "print(8)"; })');
  assert.deepEqual(await move.ev("B.outputs().then(o => o.map(x => x.state))"), ["stale", "stale"], "an edited item and those after it are stale");
  await move.ev('B.edit(d => { d.nodes[0].code = "print(6)"; d.nodes[1].code = "print(9)"; })');
  assert.deepEqual(await move.ev("B.outputs().then(o => o.map(x => x.state))"), ["", "stale"], "...not one before it");
  // (edited and moved at once: by the order the board shows)
  await move.ev('B.edit(d => { d.nodes[1].code = "print(7)"; d.nodes.splice(0, 0, d.nodes.pop()); })');
  assert.deepEqual(await move.ev("B.outputs().then(o => o.map(x => x.state))"), ["stale", "stale"], "...and all from the first moved on");
  await move.ev('B.edit(d => { d.nodes.push(d.nodes.shift()); })');
  assert.deepEqual(await move.ev("B.outputs().then(o => o.map(x => x.state))"), ["", ""], "...moved back, none is");
  check(await move.ev("!calls.length && openedFrames === 1"), "held edits mark old results without a dispatch");
  await move.ev('B.edit(d => { d.nodes[0].mode = "cpython"; d.nodes[1].code = "print(7)"; })');
  await move.ev('click("runpaused")');
  await move.until('document.querySelector("[data-sbb=runpaused]").hidden');
  const moved = await move.ev("B.outputs()");
  assert.deepEqual(moved, [{ ...beforeMove[0], output: "pyodide print(6)" }, beforeMove[1]], "the moved item runs in its new language");
  assert.deepEqual(await move.ev("calls.filter(Array.isArray).map(x => x.slice(0, 2)).sort()"),
    [["pyodide", "print(6)"], ["webr", "print(7)"]], "the new language runs the item and the old one replays only its survivor");
  await move.until('document.querySelector("[data-code=a]:not(.code-stale) .board-code-out")?.textContent.trim() === "pyodide print(6)"');
  // (the old GNU R frame goes after approval settles: wait for it, bounded, rather than checking once)
  await move.until("openedFrames === 3 && frames() === 2");
  check(await move.ev("openedFrames === 3 && frames() === 2"), "approval starts CPython and replaces the old GNU R runtime");
  await move.close();

  const reactive = await open("&fallback-runtimes");
  await reactive.ev('window.holdNext = true; B.load({ mode: "cpython", nodes: [{ id: "a", code: "x = 6" }, { id: "b", code: "print(x * 7)" }] })');
  await reactive.ev('B.outputs().then(() => click("runpaused"))');
  await reactive.until('!!window.finish');
  await reactive.ev('click("forgetrun"); finish(); B.outputs()');
  // (run messages only: fix 3's "close" may reach the port before this check, or after)
  check(await reactive.ev('(() => { const runs = calls.filter(Array.isArray); return runs.length === 1 && runs[0][1] === "x = 6"; })()'), "Forget during a run prevents the dependent dispatch");
  await reactive.close();

  // (an edit and an item's Run in the same moment, before the edit's approval decision has started: the Run reaches the
  // interpreter, which asks for the board as it is after that decision; changed, unapproved, nothing is sent)
  const edited = await open("&fallback-runtimes");
  await edited.ev('B.load({ mode: "cpython", nodes: [{ id: "a", code: "x = 5" }, { id: "b", code: "print(x * 7)" }] })');
  await edited.ev('B.outputs().then(() => click("runpaused"))');
  await edited.until('B.outputs().then(() => calls.filter(Array.isArray).length === 2)');
  await edited.until('!!document.querySelector(".board-code-run")');
  await edited.ev('calls.length = 0; B.edit(d => { d.nodes[1].code = "print(x * 8)"; }); document.querySelector(".board-code-run").click(); 1');
  await edited.until('!document.querySelector("[data-sbb=runpaused]").hidden', 10000);
  await edited.ev("new Promise((r) => setTimeout(r, 500))");
  check(await edited.ev('!calls.some(Array.isArray)'), "an item's Run right after an edit sends nothing until the changed board is approved: " + await edited.ev("JSON.stringify(calls)"));
  await edited.ev('B.load({ mode: "cpython", nodes: [{ id: "a", code: "print(3)" }] })');
  await edited.until("!frames()", 5000);
  check(await edited.ev('B.outputs().then(o => !o[0].output && calls.length === 1 && calls[0] === "close")'), "another document reusing the item id inherits neither output nor runtime");
  await edited.close();

  // (Shift+Enter in an unapproved fallback item's own editor neither approves the board nor runs it: only the approval
  // button does)
  const viaEditor = await open("&fallback-runtimes");
  await viaEditor.ev('B.load({ mode: "cpython", nodes: [{ id: "a", code: "print(1)", x: 0, y: 0, w: 320 }] })');
  await viaEditor.ev("B.outputs()");
  await viaEditor.until('!document.querySelector("[data-sbb=runpaused]").hidden');
  // (in Edit, as a person edits: test-inplace's way; the editor must be open on the item, its code focused, before the
  // key, or the row proves nothing)
  await viaEditor.ev("(sagebrush.board.editing(true), 1)");
  await viaEditor.until('!!document.querySelector("[data-code=a] .board-code-src")', 10000);
  const src = await viaEditor.ev('(() => { const e = document.querySelector("[data-code=a] .board-code-src"); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + 12, y: r.top + 8 }; })()');
  const mouse = (type, clickCount) => viaEditor.send("Input.dispatchMouseEvent", { type, x: src.x, y: src.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  for (const n of [1, 2]) { await mouse("mousePressed", n); await mouse("mouseReleased", n); }
  const opened = await viaEditor.until("window.board.editing === 'a' && document.activeElement === document.querySelector('.board-editing .be-code')", 10000).then(() => true, () => false);
  check(opened, "the unapproved item's editor is open, its code focused (else the next row proves nothing)");
  await viaEditor.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  await viaEditor.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  await viaEditor.ev("new Promise((r) => setTimeout(r, 800))");
  check(await viaEditor.ev('!calls.some(Array.isArray) && !frames() && !document.querySelector("[data-sbb=runpaused]").hidden'), "Shift+Enter in an unapproved fallback item's editor neither approves nor runs it: " + await viaEditor.ev("JSON.stringify(calls)"));
  await viaEditor.close();

  const switched = await open("&fallback-runtimes");
  await switched.ev('B.load({ nodes: [{ id: "r", code: "print(2^3)" }] })');
  await switched.until('B.outputs().then(o => o[0]?.output.trim() === "1")');
  await switched.ev('window.counter = document.querySelector(".board-code-engine .gutter .n"); click("menubtn"); buttons()[1].click()');
  await switched.until('B.snapshot().doc.mode === "gnur" && !document.querySelector("[data-sbb=runpaused]").hidden');
  await switched.until('!!document.querySelector(".board-code-run")');
  await switched.ev('document.querySelector(".board-code-run").click(); B.outputs()');
  check(await switched.ev('counter.textContent === "[1]" && !calls.length && !frames()'), "item Run while awaiting GNU R approval does not rerun Python");
  await switched.ev('click("runpaused")');
  await switched.until('B.outputs().then(o => o[0]?.output.trim() === "webr print(2^3)")');
  check(await switched.ev('calls.length === 1 && calls[0][0] === "webr"'), "approval runs the item once in GNU R");
  await switched.ev('B.edit(d => { d.nodes = []; })');
  await switched.ev('B.run()');
  await switched.until("!frames()", 5000).catch(() => {});
  check(await switched.ev('!frames() && calls.length === 2 && calls[1] === "close"'), "deleting the last item closes GNU R and Run cannot send deleted code");
  await switched.close();

  const question = await open("&fallback-runtimes");
  await question.ev('B.load({ nodes: [{ id: "t", code: "import time\\nprint(time.time())" }, { id: "q", kind: "ask", text: "One plus one?", input: "number", check: "answer==2" }] })');
  await question.ev('B.outputs()');
  await question.ev('click("menubtn"); buttons()[0].click()');
  await question.until('B.snapshot().doc.mode === "cpython" && !document.querySelector("[data-sbb=runpaused]").hidden');
  await question.ev('click("runpaused")');
  await question.until('B.outputs().then(o => o[0]?.output.includes("pyodide import time"))');
  await question.until('!!document.querySelector(".board-ask-check")');
  const before = await question.ev("B.outputs()");
  await question.ev(`window.original = document.querySelector("iframe.stub");
    const field = document.querySelector(".board-ask-number");
    field.value = "2";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector(".board-ask-check").click()`);
  await question.until('document.querySelector(".board-ask")?.textContent.includes("Checks need a Python or Sage board.")');
  assert.deepEqual(await question.ev("B.outputs()"), before);
  check(await question.ev('calls.length === 1 && openedFrames === 1 && original.isConnected'), "refusing Check preserves the CPython frame and does not repeat the timestamp");
  await question.close();

  for (const [mode, code] of [["cpython", "import random\nprint(random.random())"], ["gnur", "print(runif(1))"]]) {
    const seeded = await open("&fallback-runtimes");
    await seeded.ev(`B.load({ mode: "${mode}", seed: "a".repeat(64), nodes: [{ id: "r", code: ${JSON.stringify(code)} }] })`);
    await seeded.ev('B.outputs().then(() => click("runpaused"))');
    await seeded.until('B.outputs().then(() => calls.length === 1)');
    await seeded.ev('B.run()');
    // SHA-256 of "a".repeat(64) + ":r"
    const seed = "584fe441519d711b578afc2fc0056deb493978bf07cc48ecc90999282f5743ae";
    assert.deepEqual(await seeded.ev("calls.map(x => x[2])"), [seed, seed], mode + " sends the same per-item seed on both runs");
    await seeded.close();
  }

  const mixed = await open("&fallback-runtimes");
  await mixed.ev(`window.builtins = ["python", "sage", "magma", "matlab"].map(mode => ({ id: mode, mode, code: "1" }));
    window.engines = () => document.querySelectorAll(".board-code-engine").length;
    window.six = { mode: "gnur", nodes: [{ id: "r", code: "print(2)" }, { id: "c", mode: "cpython", code: "print(3)" }, ...builtins] };
    B.load(six)`);
  await mixed.ev('B.outputs().then(() => click("runpaused"))');
  await mixed.until('B.outputs().then(() => frames() === 2)');
  const fresh = await mixed.ev("B.outputs()");
  assert.deepEqual(fresh.filter(x => x.output.includes("at most 4 languages")).map(x => x.id), ["magma", "matlab"]);
  await mixed.ev('B.load({ nodes: builtins })');
  await mixed.until('B.outputs().then(() => engines() === 4 && !frames())');
  await mixed.ev('calls.length = 0; B.load(six)');
  assert.deepEqual(await mixed.ev("B.outputs()"), fresh, "existing interpreters do not change which languages run");
  check(await mixed.ev('engines() === 4 && frames() === 2 && calls.length === 2'), "current board order selects four languages regardless of existing interpreters");
  await mixed.ev('B.personEditForTests(d => { d.nodes.splice(2); })');
  check(await mixed.ev('B.outputs().then(() => engines() === 2 && frames() === 2)'), "only the two remaining interpreters survive");
  await mixed.close();

  const saved = await br.tab();
  await saved.go(base + "board/?new=gnur");
  await saved.until("window.sagebrush?.board?.opened()");
  const id = await saved.ev('new URLSearchParams(location.search).get("doc")');
  check(id && await saved.ev('sagebrush.board.snapshot().doc.mode === "gnur"'), "new accepts GNU R");
  await saved.go(base + "board/?recent=gnur");
  await saved.until("window.sagebrush?.board?.opened()");
  check(id === await saved.ev('new URLSearchParams(location.search).get("doc")'), "recent finds that GNU R board");
  await saved.close();

  const absent = await open("&fallback-runtimes&runner=0", true);
  await absent.ev('B.load({ mode: "gnur", nodes: [{ id: "a", code: "print(1)" }] })');
  check(await absent.ev(`B.outputs().then(o => !buttons().length && !calls.length && o[0]?.state === "error" && o[0].output.includes("can't run here"))`), "missing runtime page hides choices and explains the refusal");
  assert.deepEqual(br.errors, []);
  console.log("PASS board fallback runtimes");
} finally { await br.close(); }
