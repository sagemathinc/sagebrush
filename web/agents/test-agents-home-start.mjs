// ci: web-runner-sync.1 order=61 runner=bun chrome
// Sagebrush (the brand) pressed with a file open on Home, in the real page in headless Chromium: Home's start, with its
// buttons, the file still open and one press away; Back shows it again.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-home-start.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-home-start");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const B = await browser();
try {
  const P = await B.tab();
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  await P.navigate(`${origin}/agents/?home`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
  await P.navigate(`${origin}/agents/?home`);
  const START = `getComputedStyle(document.querySelector("#home")).display !== "none" && !!document.querySelector("#home [data-home=latex]")?.getClientRects().length`;
  const FILE = `document.body.classList.contains("has-artifact") && !!document.querySelector("#artifacts [data-tab]")`;
  const click = (q) => P.ev(`(document.querySelector(${JSON.stringify(q)}).click(), true)`);
  const first = `document.querySelector("#artifacts .pane-host:not([hidden]) .file-body:not(.nb-opening) .nb-root .cell .ed textarea")`;
  const leave = '!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))';
  const notebook = "#home [data-home=notebook]", box = 'document.activeElement.matches("textarea.vh")';
  const middle = () => P.ev('document.querySelector("#artifacts .tab-wrap.on [data-tab]").dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true }))');
  const special = async (key, code, modifiers = 0) => {
    for (const type of [key === "Tab" ? "rawKeyDown" : "keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, modifiers, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) });
  };
  // Home can be pressed before the page's program has arrived.
  await P.send("Network.enable"); await P.send("Network.setCacheDisabled", { cacheDisabled: true });
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
  await P.send("Page.navigate", { url: origin + "/agents/?home&slow" });
  await P.until('location.search.endsWith("slow") && !!window.__sbFirst && !__sbFirst.over && !!document.querySelector("#home [data-home=notebook]")');
  await click(notebook);
  await P.send("Input.insertText", { text: "if x:" });
  await special("Enter", 13);
  await special("Tab", 9);
  await P.send("Input.insertText", { text: "pass" });
  const stayed = await P.ev("document.activeElement === window.__sbFirst.notebook");
  ok(await P.ev(leave), "before the page has loaded: reloading would lose the words, so it asks");
  await P.send("Fetch.disable"); await P.send("Network.setCacheDisabled", { cacheDisabled: false });
  await P.until(`!!${first} && !document.querySelector("textarea.vh")`, 20_000);
  const earlyCode = "if x:\n        pass";
  ok(stayed && await P.ev(`${first}.value === ${JSON.stringify(earlyCode)} && document.activeElement === ${first} && ${first}.selectionStart === ${earlyCode.length}`), "Tab before the program came: the cursor and everything typed after it reach the first cell");
  await middle();
  await P.until(START);
  await click("#home [data-home=notebook]");
  await P.until(FILE, 20_000);
  await P.until(`!!${first}`, 20_000);
  await P.send("Input.insertText", { text: "x = 1" });
  ok(await P.ev(`document.activeElement === ${first} && ${first}.value === "x = 1"`), "New notebook: typing goes straight into its first cell", await P.ev("document.activeElement.tagName"));
  const nb = await P.ev(`document.querySelector("#artifacts [data-tab]").dataset.tab`);
  await click("#brand");
  ok(await seen(`${START} && !(${FILE})`, 3000), "pressed with a file open on Home: Home's start, its buttons there to press", await P.ev(`location.search`));
  const named = await P.ev(`document.querySelector("#home-open")?.innerText`);
  ok(!(await P.ev(`new URLSearchParams(location.search).has("file")`)) && /^Open now:/.test(named) && named.includes(nb.split("/").pop()), "…the file still open, and named there", named);
  await P.ev(`(history.back(), true)`);
  ok(await seen(`${FILE} && !(${START}) && new URLSearchParams(location.search).get("file") === ${JSON.stringify(nb)}`, 3000), "Back: the file again", await P.ev(`location.search`));
  await click("#brand");
  await seen(START, 3000);
  await P.ev(`(document.querySelector("#home-open button")?.click(), true)`);
  ok(await seen(`${FILE} && !(${START})`, 3000), "its name there: the file again");
  await click("#brand");
  await seen(START, 3000);
  await click("#home [data-home=latex]");
  ok(await seen(`${FILE} && document.querySelectorAll("#artifacts [data-tab]").length === 2`, 20_000), "a LaTeX document made there next: both are tabs", await P.ev(`document.querySelectorAll("#artifacts [data-tab]").length`));
  await click("#new");
  await P.until(`!document.body.classList.contains("file-main")`);
  await click("#brand");
  ok(await seen(FILE, 5000), "from a chat, as before: Home as it was left, with its file");
  // (a phone: Home's words and buttons have its width)
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await click("#brand");
  const start = await seen(START, 5000);
  const room = await P.ev(`(() => { const h = document.querySelector("#home"), c = getComputedStyle(h); return [parseFloat(c.paddingLeft), parseFloat(c.paddingRight), h.scrollWidth - h.clientWidth]; })()`);
  ok(start && room[0] <= 20 && room[1] <= 20 && room[2] <= 0, "on a phone, Home has narrow margins and nothing wider than the screen", { start, room });
  // ---- typed from the press on, while the new notebook is being made, read and drawn: every letter is in its first cell
  await P.send("Emulation.clearDeviceMetricsOverride");
  const key = (c) => P.send("Input.dispatchKeyEvent", { type: "char", text: c, unmodifiedText: c });
  const tabs = `document.querySelectorAll("#artifacts [data-tab]").length`;
  for (const [what, rate, phone] of [["a computer", 1, false], ["one six times slower", 6, false], ["a slow phone with a keyboard", 6, true]]) {
    await click("#brand"); await seen(START, 5000);
    if (phone) { await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true }); }
    const had = await P.ev(tabs), sent = "total = 12345 # abcdefghij";
    await P.send("Emulation.setCPUThrottlingRate", { rate });
    await click("#home [data-home=notebook]");
    const early = await P.ev(`!${first} || ${tabs} === ${had}`);
    for (const c of sent) { void key(c); await new Promise((r) => setTimeout(r, 15)); }
    await seen(`${tabs} > ${had} && ${first}?.value.length >= ${sent.length}`, 15_000);
    await P.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    ok(early && await P.ev(`${first}?.value === ${JSON.stringify(sent)} && document.activeElement === ${first} && ${first}.selectionStart === ${sent.length}`), `typed at once after New notebook, on ${what}: all of it is in the first cell, the cursor after it`, { early, got: await P.ev(`${first}?.value`), at: await P.ev("document.activeElement.tagName") });
  }
  await P.send("Emulation.clearDeviceMetricsOverride"); await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  // (the person goes on elsewhere meanwhile: what was typed is in the notebook, the cursor stays with them)
  {
    await click("#brand"); await seen(START, 5000);
    const had = await P.ev(tabs);
    await P.ev(`(window.__other = Object.assign(document.createElement("input"), { id: "other" }), document.body.append(__other), true)`);
    await click("#home [data-home=notebook]");
    await key("x"); await key("7");
    await P.ev(`(__other.focus(), true)`); await key("z");
    await seen(`${tabs} > ${had} && ${first}?.value === "x7"`, 10_000);
    ok(await P.ev(`${first}?.value === "x7" && document.activeElement === __other && __other.value === "z"`), "gone on elsewhere meanwhile: those words are in the notebook, and the cursor stays where it was put", await P.ev(`[${first}?.value, __other.value, document.activeElement.id]`));
    ok(await P.ev(`(__other.remove(), !document.querySelector("textarea.vh"))`), "…and nothing of it is left on the page");
  }
  // (the cursor moved back in those words, or some of them selected, before the notebook is there: it goes on from there)
  for (const [what, shift, want] of [["the cursor moved back", 0, "x=102"], ["the last letter selected", 8, "x=10"]]) {
    await click("#brand"); await seen(START, 5000);
    const had = await P.ev(tabs);
    await P.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await click("#home [data-home=notebook]");
    await P.send("Input.insertText", { text: "x=12" });
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37, modifiers: shift });
    const early = await P.ev(`document.activeElement.matches("textarea.vh")`);
    await seen(`${tabs} > ${had} && ${first}?.value === "x=12" && document.activeElement === ${first}`, 15_000);
    await P.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const at = await P.ev(`[${first}.selectionStart, ${first}.selectionEnd, ${first}.selectionDirection]`);
    await key("0");
    ok(early && await seen(`${first}?.value === ${JSON.stringify(want)}`, 2000), `${what} before the notebook is there: it's so in the first cell too, and typing goes on there`, { early, at, got: await P.ev(`${first}?.value`) });
  }
  // ---- made in the Files tree: the same from its name's Enter on; one opened there leaves the cursor on its row
  {
    const enter = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); };
    const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${JSON.stringify(name)})`, field = `document.querySelector("#side-files-body input.ft-input")`;
    await seen(`!!document.querySelector("#side-files-body .ft-row.ft-place")`);
    await P.ev(`(() => { const x = document.querySelector("#side-files-body .ft-row.ft-place"), b = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
    await seen(`!!document.querySelector(".ft-menu")`);
    await P.ev(`([...document.querySelectorAll(".ft-menu button")].find((b) => /^New notebook/.test(b.textContent)).click(), true)`);
    await seen(`!!${field}`); await new Promise((r) => setTimeout(r, 100));
    await P.send("Input.insertText", { text: "Named" });
    await enter();
    const sent = "total = 12345 # abcdefghij", tab = `document.querySelector('#artifacts [data-tab="/Named.ipynb"]')`;
    for (const c of sent) { void key(c); await new Promise((r) => setTimeout(r, 15)); }
    await seen(`!!${tab} && ${first}?.value === ${JSON.stringify(sent)}`, 15_000);
    ok(await P.ev(`!!${tab} && ${first}?.value === ${JSON.stringify(sent)} && document.activeElement === ${first}`), "a notebook named in the Files tree: what's typed from its Enter on is in its first cell, with the cursor", { got: await P.ev(`${first}?.value`), at: await P.ev(`document.activeElement.outerHTML.slice(0, 80)`) });
    // (another one that is there already, by Enter on its row)
    const other = (await P.ev(`[...document.querySelectorAll("#side-files-body .ft-row .ft-name")].map((x) => x.textContent)`)).find((n) => /^Untitled.*\.ipynb$/.test(n));
    await P.ev(`(${row(other)}.focus(), true)`); await enter();
    await seen(`new URLSearchParams(location.search).get("file") === ${JSON.stringify(`/${other}`)} && !!${first}`, 15_000);
    await new Promise((r) => setTimeout(r, 1000));
    ok(await P.ev(`document.activeElement === ${row(other)}`), "one that was there, opened from the tree: the cursor stays on its row", { other, at: await P.ev(`document.activeElement.outerHTML.slice(0, 120)`) });
  }
  // The new cell isn't there yet. Tab and Enter indent as they do in it.
  await click("#brand"); await P.until(START);
  await P.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await click(notebook);
  await P.send("Input.insertText", { text: "if x:" });
  ok(await P.ev(`${box} && ${leave}`), "reloading with words still waiting for the notebook asks first");
  for (const [key, code] of [["Enter", 13], ["Tab", 9]]) {
    await special(key, code);
    const want = key === "Enter" ? "if x:\n    " : "if x:\n        ";
    ok(await P.ev(`${box} && document.activeElement.value === ${JSON.stringify(want)}`), key + " indents even before the first cell shows");
  }
  await P.send("Input.insertText", { text: "pass" });
  await P.ev("document.activeElement.select()");
  await special("Tab", 9);
  ok(await P.ev(`${box} && document.activeElement.value === ${JSON.stringify(earlyCode)}`), "Tab keeps the selected lines");
  await special("Tab", 9, 8);
  ok(await P.ev(`${box} && document.activeElement.selectionEnd === ${earlyCode.length}`), "Shift+Tab also keeps the selection and the cursor");
  await P.send("Input.insertText", { text: "y=2" });
  await P.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await P.until(`!!${first} && !document.querySelector("textarea.vh")`);
  ok(await P.ev(`${first}.value === "y=2"`), "typing replaces the selected lines");
  await click("#brand"); await P.until(START);
  // The cell was there when the handoff started, but is gone by the time the input method finishes.
  const prior = await P.ev(tabs);
  await click(notebook);
  await P.send("Input.insertText", { text: "code = " });
  await P.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
  await P.until(`${tabs} > ${prior} && !!${first} && ${box}`);
  await middle();
  await P.until(`${tabs} === ${prior}`);
  await P.send("Input.insertText", { text: "ni" });
  ok(await seen('!document.querySelector("textarea.vh") && document.querySelector("#kept-said:not([hidden])")?.textContent.includes("code =")', 3000), "tab closed during a composition: the earlier words are offered");
  const warned = await P.ev(leave);
  await P.ev('document.querySelector("#kept-said .toast-x")?.click()');
  ok(warned && !await P.ev(leave), "the only copy is in the notice, so reloading asks until it is dismissed");
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
  // ---- no room for the notebook: what was typed is offered to copy, as it was, its spaces and line ends too
  {
    await click("#brand"); await seen(START, 5000);
    const sent = "    x = 5\n    print(x)\n";
    await P.ev(`(Object.defineProperty(navigator.clipboard, "writeText", { writable: true, value: async (s) => { window.__copy = s; } }), ["add", "put"].forEach((k) => { IDBObjectStore.prototype[k] = () => { throw new DOMException("Full", "QuotaExceededError"); }; }), true)`);
    await click("#home [data-home=notebook]");
    await P.send("Input.insertText", { text: sent });
    const copy = `[...document.querySelectorAll("#kept-said:not([hidden]) button")].find((b) => b.textContent === "Copy it")`;
    await seen(`!!${copy}`, 15_000);
    await P.ev(`(${copy}?.click(), true)`);
    ok(await seen(`window.__copy === ${JSON.stringify(sent)}`, 2000), "it couldn't be made: what was typed is offered to copy, exactly as it was", await P.ev("window.__copy"));
    const copied = !await P.ev(leave);
    for (const text of ["    \n", "    x = 5\n".repeat(20)]) {
      await click(notebook);
      await P.send("Input.insertText", { text });
      if (text.trim()) await P.ev('navigator.clipboard.writeText = async () => { throw new DOMException("Denied", "NotAllowedError"); }');
      if (await seen(`!!${copy}`, 3000)) await P.ev(`${copy}.click()`);
      if (!text.trim()) ok(await seen(`window.__copy === ${JSON.stringify(text)}`, 2000), "even spaces and a line end alone can be copied");
      else ok(await seen(`document.querySelector("#kept-said:not([hidden]) textarea")?.value === ${JSON.stringify(text)}`, 2000), "copying failed: all the text stays in a field to select and copy");
    }
    ok(copied && await P.ev(leave), "reloading asks after a failed copy but lets a successful one go");
  }
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 500));
} finally {
  await B.close();
  dist?.kill("SIGKILL");
}
done();
