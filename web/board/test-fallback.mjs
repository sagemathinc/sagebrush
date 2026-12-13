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
      port2.onmessage = ({ data: { op, id, code } }) => {
        if (op === "close") { calls.push("close"); return; }
        if (op === "run") {
          calls.push([runtime, code]);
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
  check(await ev('document.querySelector(".board-lang")?.textContent === "R (GNU R)"'), "Python and per-item GNU R run side by side");
  check(await ev(`[...document.querySelectorAll(".board-code-src .hk")].some(e => e.textContent === "TRUE")`), "GNU R highlights TRUE as an R keyword");
  await ev('B.edit(d => { d.nodes[1].code = "print(FALSE)"; })');
  await ev("B.outputs()");
  check(await ev('!document.querySelector("[data-sbb=runpaused]").hidden && !calls.some(x => x[1] === "print(FALSE)")'), "changed fallback code needs fresh approval");
  const count = await ev("openedFrames");
  await ev("page.mounted.destroy()");
  await until("!frames()", 5000).catch(() => {});
  check(count > 0 && await ev(`!frames() && calls.filter(x => x === "close").length === ${count}`), "close stops each runtime and removes every fallback frame");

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
