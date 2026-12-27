// ci: web-browser/notebook order=101
// The notebook's Markdown cells in the new Markdown editor (web/mdedit, md-editor.ts), an option (?editor=new): its file is
// fetched only when somebody first writes in a Markdown cell, and takes over the text, the caret and the focus; the cell's
// textarea keeps the text, which changes only by typing; the notebook's keys, the arrows between cells, pictures, changes
// made elsewhere, read-only notebooks and the input journal work as with the blocks. Without the option nothing changes.
// Serve web/dist first (python3 web/serve.py 8765), then
//   CHROME=google-chrome bun web/notebook/test-md-editor.mjs
import { samples, positions, shifts } from "../mdedit/still-cases.mjs";
import { openPage } from "../mdedit/test-browser.mjs";

const url = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const { pg, errs, close } = await openPage(url + "?editor=new");
let n = 0, bad = 0;
const eq = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); } };
const ev = pg.evaluate, sleep = pg.waitForTimeout, press = async (...ks) => { for (const k of ks) await (k[0] === "~" ? pg.keyboard.type(k.slice(1)) : pg.keyboard.press(k)); };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const cell = (i) => ev((i) => { const c = sagebrush.notebook.cells()[i]; return { text: c.ta.value, blocks: !!c.blocks, made: !!c.blocks?.editor, rendered: c.el.classList.contains("rendered"), focus: c.el.contains(document.activeElement), at: c.blocks?.editor?.m.f }; }, i);
const fetched = () => ev(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("sagebrush-mdeditor.js")).length);
const three = (md) => ev(async (md) => { localStorage.removeItem("sagebrush-md-source"); const nb = sagebrush.notebook, was = nb.cells(), a = nb.addCell("x = 1", { first: true }), m = nb.addCell(md, { after: a.el }, false, "markdown"); nb.addCell("y = 2", { after: m.el }); for (const c of was) c.el.remove(); await nb.renderMd(m); }, md);
// (a double-click beside the text of the shown cell's first paragraph)
const write = async () => { const p = await ev(() => { const e = sagebrush.notebook.cells()[1].el.querySelector(".mdout > :first-child"); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + 2, r.top + 8]; }); await pg.mouse.click(...p, { clickCount: 2 }); };
const item = async (k) => { await pg.click(".cell .me-more"); await pg.click(`.me-menu [data-k=${k}]`); };
const made = () => pg.waitForFunction(() => !!sagebrush.notebook.cells()[1].blocks?.editor);
try {
  await pg.waitForFunction(() => document.querySelector("#status")?.textContent.startsWith("ready") && document.querySelectorAll(".cell").length > 0);
  // asked for only when somebody writes in a Markdown cell; what is typed meanwhile goes on in it
  const MD = "# Title\n\nSome *text* here,\nmore.\n\n* one\n* two\n\n| a | b |\n|--|--|\n| c | d |  \n";
  await three(MD); await sleep(100);
  eq("not fetched with the page", await fetched(), 0);
  await write(); await made(); await sleep(50);
  eq("fetched once", await fetched(), 1);
  eq("opened: the text as it was, the caret in it", await cell(1), { text: MD, blocks: true, made: true, rendered: false, focus: true, at: (await cell(1)).at });
  eq("shown as it looks", await ev(() => { const c = sagebrush.notebook.cells()[1].el; return [c.querySelector(".me h1").textContent, c.querySelector(".me em").textContent, c.querySelectorAll(".me li").length, c.querySelectorAll(".me td").length, getComputedStyle(c.querySelector(".ed")).display]; }), ["Title", "text", 2, 2, "none"]);
  await press("Shift+Enter"); await sleep(100);
  eq("Shift+Enter: shown, the text untouched", [(await cell(1)).text, (await cell(1)).rendered, (await cell(2)).focus], [MD, true, true]);
  await write(); await made(); await press("Control+Shift+M"); await sleep(50);
  eq("its source", await ev(() => document.querySelector(".cell .me-rawt").value), MD);
  await item("source"); eq("back from it by the menu", await ev(() => !document.querySelector(".cell .me-rawt")), true); await press("Escape"); await sleep(50);
  eq("source and back: the text untouched", [(await cell(1)).text, (await cell(1)).focus], [MD, true]);
  // the one menu, "…": on the selection, in the source view too, by the keyboard; it takes its own keys, and goes with its cell
  const at = (a, f) => ev(([a, f]) => sagebrush.notebook.cells()[1].blocks.focus({ a, f }), [a, f]), menus = () => ev(() => document.querySelectorAll(".me-menu, .me-colors").length);
  await three("one two"); await write(); await made(); await at(4, 7);
  eq("no row of buttons, two small ones", await ev(() => [document.querySelectorAll(".cell .me-tools").length, [...document.querySelectorAll(".cell .me button")].map((b) => b.textContent).join()]), [0, "Markdown,…"]);
  await pg.click(".cell .me-more"); eq("its keys are plain text, not the page's key caps", await ev(() => [...document.querySelectorAll(".me-menu kbd")].filter((k) => { const c = getComputedStyle(k); return parseFloat(c.borderBottomWidth) || c.boxShadow !== "none" || (!k.textContent && k.offsetWidth); }).length), 0); eq("no file item: a cell takes none here", await ev(() => [!!document.querySelector(".me-menu [data-k=strong]"), !!document.querySelector(".me-menu [data-k=file]")]), [true, false]);
  await pg.click(".me-menu [data-k=strong]"); eq("bold by the menu", [(await cell(1)).text, (await cell(1)).focus, await menus()], ["one **two**", true, 0]);
  await pg.click(".cell .me-more"); eq("...checked in it", await ev(() => document.querySelector(".me-menu [data-k=strong]").getAttribute("aria-checked")), "true");
  await press("Escape"); eq("Escape closes the menu, not the cell", [await menus(), (await cell(1)).focus, await ev(() => document.activeElement.isContentEditable)], [0, true, true]);
  await press("Control+Shift+M"); await sleep(50); await ev(() => { const t = document.querySelector(".cell .me-rawt"); t.focus(); t.setSelectionRange(0, 3); }); await item("em");
  eq("in the source view", [(await cell(1)).text, await ev(() => document.activeElement.className)], ["*one* **two**", "me-rawt"]); await press("Control+Shift+M"); await sleep(50);
  await ev(() => document.querySelector(".cell .me-more").focus()); await press("Enter"); eq("by the keyboard: its first item", await ev(() => document.activeElement.dataset.k), "strong");
  await press("ArrowDown", "ArrowUp", "ArrowUp"); eq("the arrows stay in it", [await ev(() => document.activeElement.dataset.k), (await cell(1)).made], ["source", true]); await press("Escape"); eq("...and back in the cell", (await cell(1)).focus, true);
  await pg.click(".cell .me-more"); await ev(() => { const nb = sagebrush.notebook; nb.renderMd(nb.cells()[1]); }); await sleep(50); eq("the cell shown: its menu goes", await menus(), 0);
  await three(MD); await write(); await made();
  // typing
  await ev((t) => { const c = sagebrush.notebook.cells()[1]; c.blocks.focus({ a: 7, f: 7 }); }); await press("~!", "Enter", "~New");
  eq("typed", (await cell(1)).text, MD.replace("# Title", "# Title!\n\nNew"));
  await press("Control+z", "Control+z"); eq("undone", (await cell(1)).text.startsWith("# Title"), true);
  // the arrows leave at the two ends; Alt+arrows move the cell
  await ev(() => sagebrush.notebook.cells()[1].blocks.focus("start")); await press("ArrowUp"); eq("up, into the cell above", [(await cell(0)).focus, (await cell(1)).focus], [true, false]);
  await press("ArrowDown"); eq("down, back at the start", [(await cell(1)).focus, (await cell(1)).at !== undefined], [true, true]);
  await ev(() => sagebrush.notebook.cells()[1].blocks.focus("end")); await press("ArrowDown"); eq("down, to the empty place under a table", (await cell(1)).focus, true); await press("ArrowDown"); eq("down, into the cell below", (await cell(2)).focus, true);
  await ev(() => sagebrush.notebook.cells()[1].blocks.focus("end")); await press("Alt+ArrowUp"); eq("Alt+Up moves the cell, its editor with it", [(await cell(0)).made, (await cell(0)).text.startsWith("# Title")], [true, true]);
  await ev(() => sagebrush.notebook.cells()[0].blocks.focus("end")); await press("Alt+ArrowDown"); await press("~z"); eq("...and it is still written in", (await cell(1)).text.trimEnd().endsWith("| c | dz |"), true);
  // another's change of the cell while it is written: the caret stays at its text
  await three("one two\n\nthree"); await write(); await made(); await ev(() => { const c = sagebrush.notebook.cells()[1]; c.blocks.focus({ a: 7, f: 7 }); sagebrush.notebook.setInput(c, "zero one two\n\nthree"); });
  eq("changed elsewhere", [(await ev(() => sagebrush.notebook.cells()[1].blocks.value)), (await cell(1)).at], ["zero one two\n\nthree", 12]);
  await press("~X"); eq("typed there", (await cell(1)).text, "zero one twoX\n\nthree");
  // pictures: an attached one shows; one of another site waits for a click; a formula is drawn by the notebook's own
  await three("p ![a](attachment:a.png) ![b](https://pics.invalid/b.png) $x^2$");
  await ev((b64) => { sagebrush.notebook.cells()[1].attachments = { "a.png": { "image/png": b64 } }; }, PNG); await write(); await made(); await pg.waitForFunction(() => !!document.querySelector(".cell .me .katex"));
  eq("pictures", await ev(() => [...document.querySelectorAll(".cell .me .me-im")].map((x) => (x.querySelector("img").getAttribute("src") ?? "").slice(0, 21) + "|" + (x.querySelector("button")?.textContent ?? ""))), ["data:image/png;base64|", "|Show the picture from pics.invalid"]);
  // read-only: what is typed isn't taken
  await three("fixed"); await write(); await made(); await ev(() => { sagebrush.notebook.setReadOnly?.(true); }); await press("~no"); await sleep(50);
  eq("read-only", await ev(() => { const c = sagebrush.notebook.cells()[1], o = [c.ta.value, c.blocks?.value ?? c.ta.value]; sagebrush.notebook.setReadOnly?.(false); return o; }), ["fixed", "fixed"]);
  // ...nor does Undo bring it back
  await three("fixed"); await write(); await made(); await ev(() => sagebrush.notebook.setReadOnly(true)); await press("~no"); await sleep(50); await ev(() => sagebrush.notebook.setReadOnly(false)); await press("Control+z"); eq("refused, then Undo", (await cell(1)).text, "fixed");
  // a lock while an input method is at work: what it has so far stays
  const compose = (text) => pg.cdp("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await three("abc"); await write(); await made(); await ev(() => sagebrush.notebook.cells()[1].blocks.focus("end")); await compose("か"); await ev(() => { sagebrush.notebook.lockEdits(true); sagebrush.notebook.lockEdits(false); }); eq("locked while composing", (await cell(1)).text, "abcか");
  await three("abc"); await write(); await made(); await press("Control+Shift+m"); await compose("か"); await ev(() => { sagebrush.notebook.lockEdits(true); sagebrush.notebook.lockEdits(false); }); eq("...in its source", (await cell(1)).text.includes("か"), true);
  // a cell dragged over an open editor is moved, its text not put in
  await three("notes"); await write(); await made();
  await ev(() => { const [a, m] = sagebrush.notebook.cells(), d = new DataTransfer(), r = m.el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, dataTransfer: d, clientX: r.left + 80, clientY: r.bottom - 2 }; a.el.querySelector(".gutter").dispatchEvent(new DragEvent("dragstart", at)); const c = m.el.querySelector(".me-c"); c.dispatchEvent(new DragEvent("dragover", at)); c.dispatchEvent(new DragEvent("drop", at)); });
  eq("a cell dropped on it", await ev(() => sagebrush.notebook.cells().map((c) => c.ta.value)), ["notes", "x = 1", "y = 2"]);
  // a picture whose file is there later; one pasted in CoCalc has no address outside it
  await three("![p](attachment:a.png)"); await write(); await made(); const src = () => ev(() => (document.querySelector(".cell .me-im img")?.getAttribute("src") ?? "").slice(0, 15));
  const none = await src(); await ev((b64) => { const c = sagebrush.notebook.cells()[1]; c.attachments = { "a.png": { "image/png": b64 } }; c.blocks.editor.refresh(); }, PNG); eq("a picture's file read later", [none, await src()], ["", "data:image/png;"]);
  // deleted while it is written in, and back
  await three("gone"); await write(); await made(); await press("Escape", "~dd"); await ev(() => { const nb = sagebrush.notebook, m = nb.addCell("other", {}, true, "markdown"); m.el.focus(); }); await sleep(50); await press("Escape", "~z"); await sleep(50);
  eq("deleted and restored", await ev(() => { const c = sagebrush.notebook.cells().find((c) => c.ta.value === "gone"); return !!c && (!!c.blocks?.editor || c.el.classList.contains("rendered")); }), true);
  // what the input journal is told (web/cocalc/input-journal.js): the kind of each change and how much, and the caret
  await three("- [ ] a\n\ntext"); await write(); await made();
  const told = (md) => ev(async (md) => { const m = await import(new URL("sagebrush-mdeditor.js", document.baseURI)), out = [], D = document.createElement("div"); D.className = "cell"; const nb = document.querySelector(".sbnb"); nb.append(D);
    globalThis.__o = out; globalThis.__D = D; globalThis.__m = m.open({ value: md, placeholder: "", remote: false, picture: () => null, typeset() {}, onKey() {}, onEdge() {}, onChange: (t, h) => { if (h.type) out.push(h.type + " " + h.chars); }, onCaret: (e, at) => out.push("cursor " + at) }); D.append(__m.el); __m.focus("end"); await new Promise((r) => setTimeout(r, 30)); out.length = 0; }, md);
  const said = async () => { await sleep(40); const o = await ev(() => __o.splice(0)); return o; }, done = () => ev(() => { __m.destroy(); __D.remove(); });
  await told("one two");
  await press("Enter"); const enter = await said(); await press("Backspace"); const back = await said(); await press("Control+z"); const un = await said(); await press("Control+Shift+z"); const re = await said();
  eq("Enter, Backspace, Undo, Redo", [enter, back, un, re].map((l) => l.filter((x) => !x.startsWith("cursor")).map((x) => x.split(" ")[0])), [["insertParagraph"], ["deleteContentBackward"], ["historyUndo"], ["historyRedo"]]);
  await press("~x"); eq("a letter", await said(), ["insertText 1"]);
  await press("Home"); eq("the caret", (await said()).length, 1);
  await press("Control+Shift+m"); await said(); await press("ArrowRight"); eq("the caret in the source", (await said()).length, 1);
  await compose("に"); await compose("にほ"); await pg.cdp("Input.insertText", { text: "日" }); eq("composed in the source: once", (await said()).filter((x) => !x.startsWith("cursor")), ["insertCompositionText 1"]);
  await ev(() => { document.activeElement.blur(); }); await sleep(20); await ev(() => { __m.focus(); }); eq("back in the cell", (await said()).length, 1); await done();
  await told("- [ ] a"); await ev(() => __D.querySelector(".me-ck").click()); eq("a task ticked", await said().then((l) => l.filter((x) => !x.startsWith("cursor"))), ["insertReplacementText 1"]); await done();
  await told("one two"); await ev(() => __m.focus({ a: 4, f: 7 })); await said(); await ev(() => __D.querySelector(".me-more").click()); await sleep(20); await ev(() => document.querySelector(".me-menu [data-k=strong]").click()); eq("a command of the menu: one entry", (await said()).filter((x) => !x.startsWith("cursor")), ["insertReplacementText 7"]); await done();
  await told("a "); await ev(() => { const d = new DataTransfer(); d.setData("text/plain", "x\ny"); __m.editor.c.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }); const pasted = await said(); await ev(() => [...__D.querySelectorAll(".me-bar button")].find((b) => b.textContent === "Code block").click()); const other = await said();
  eq("a paste, and another way for it: one change each", [pasted[0], other.filter((x) => !x.startsWith("cursor")).map((x) => x.split(" ")[0]), await ev(() => __m.value.includes("```\nx\ny\n```"))], ["insertFromPaste 3", ["insertReplacementText"], true]); await done();
  // a paste in the source view, over what it shares letters with: all that was pasted
  const clipboard = (c) => pg.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: c[0].toLowerCase(), windowsVirtualKeyCode: c === "copy" ? 67 : 86, modifiers: 2, commands: [c] });
  await told("abcde"); await press("Control+Shift+m"); await ev(() => __m.editor.ta.setSelectionRange(0, 5)); await clipboard("copy"); await ev(() => __m.editor.ta.setSelectionRange(0, 2)); await said(); await clipboard("paste");
  eq("pasted in the source", [(await said()).filter((x) => !x.startsWith("cursor")), await ev(() => __m.value)], [["insertFromPaste 5"], "abcdecde"]); await done();
  // Escape: the bar under a paste goes first, then the cell is left
  await three("first"); await write(); await sleep(50); await press("End"); await ev(() => { const d = new DataTransfer(); d.setData("text/plain", "x\ny"); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }); await sleep(50);
  const under = () => ev(() => [!!sagebrush.notebook.cells()[1].blocks?.editor?.bar, sagebrush.notebook.cells()[1].el.contains(document.activeElement) && document.activeElement.isContentEditable]);
  const b0 = await under(); await press("Escape"); const b1 = await under(); await press("Escape"); eq("Escape: the bar, then the cell", [b0, b1, (await under())[1]], [[true, true], [false, true], false]);
  // a picture pasted in CoCalc, at the address the notebook gives for it: asked for with no cookies and no referrer, as in the shown cell
  await ev(async () => { const m = await import(new URL("sagebrush-mdeditor.js", document.baseURI)), set = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src"); globalThis.__asked = [];
    Object.defineProperty(HTMLImageElement.prototype, "src", { ...set, set(v) { __asked.push([v, this.crossOrigin, this.referrerPolicy].join(" ")); } });
    const e = m.open({ value: "![p](/blobs/a.png?uuid=u) ![q](https://pics.invalid/q.png) ![r](r.png)", placeholder: "", remote: true, picture: (s) => (s.startsWith("/blobs/") ? "https://hub.invalid" + s : s === "r.png" ? "data:image/png;base64,AA==" : null), typeset() {}, onKey() {}, onEdge() {}, onChange() {}, onCaret() {} });
    e.destroy(); Object.defineProperty(HTMLImageElement.prototype, "src", set); });
  eq("pictures of a site: no referrer; CoCalc's: no cookies", await ev(() => [...new Set(__asked)]), ["https://hub.invalid/blobs/a.png?uuid=u anonymous no-referrer", "https://pics.invalid/q.png  no-referrer", "data:image/png;base64,AA==  "]);
  // composed while read-only, and still at it when that ends: not taken
  for (const raw of [false, true]) {
    await three("abc"); await write(); await made(); await ev(() => sagebrush.notebook.cells()[1].blocks.focus("end")); if (raw) await press("Control+Shift+m");
    await ev(() => sagebrush.notebook.setReadOnly(true)); await compose("か"); await ev(() => sagebrush.notebook.setReadOnly(false)); await press("Escape"); await ev(() => document.activeElement.blur()); await sleep(50);
    eq("composed while read-only" + (raw ? ", in the source" : ""), [(await cell(1)).text, await ev(() => sagebrush.notebook.cells()[1].blocks?.value ?? "abc")], ["abc", "abc"]);
  }
  // the arrows at the two ends: Shift selects and stays in the cell; without it they leave, from the source view too
  const texts = () => ev(() => sagebrush.notebook.cells().map((c) => c.ta.value)), begin = async (md, raw, where) => { await three(md); await write(); await made(); if (raw) { await press("Control+Shift+m"); await sleep(30); } await ev((w) => sagebrush.notebook.cells()[1].blocks.focus(w), where); };
  for (const [key, where, want] of [["Shift+ArrowRight", "end", "abcX"], ["Shift+ArrowLeft", "start", "Xabc"], ["Shift+ArrowDown", "end", "abcX"]]) { await begin("abc", false, where); await press(key, "~X"); eq(key + " at the " + where, await texts(), ["x = 1", want, "y = 2"]); }
  for (const [key, where, to] of [["ArrowDown", "end", 2], ["ArrowRight", "end", 2], ["ArrowUp", "start", 0], ["ArrowLeft", "start", 0]]) { await begin("abc", true, where); await press(key, "~X"); const t = await texts(); eq("the source: " + key + " at the " + where, [t[1], t[to].includes("X")], ["abc", true]); }
  await begin("one\n" + "word ".repeat(80) + "\nlast", true, "start"); await press("ArrowDown", "ArrowDown"); eq("the source: down a line of several rows, still in it", [(await cell(1)).focus, await ev(() => { const p = document.querySelector(".cell .me-rawt").selectionStart; return p > 4 && p < 400; })], [true, true]);
  await begin("one\nlast", true, "start"); await press("ArrowDown", "ArrowRight", "ArrowDown"); eq("...from the middle of its last line, to the next cell", (await cell(2)).focus, true);
  // a picture pasted: in a paragraph of its own
  const picture = async (md, raw, at) => { await begin(md, raw, "end"); if (at !== undefined) await ev((a) => { const b = sagebrush.notebook.cells()[1].blocks; b.focus({ a, f: a }); }, at); await ev(() => sagebrush.notebook.cells()[1].blocks.insert("![image](attachment:a.png)")); return (await cell(1)).text.replace("![image](attachment:a.png)", "@"); };
  eq("a picture after a backslash, a heading, in one, before one, in a list, in text, alone", [await picture("text\\"), await picture("# Title"), await picture("# Title\nmore", false, 7), await picture("# Title", false, 2), await picture("- item"), await picture("one two", false, 3), await picture("")],
    ["text\\\n\n@", "# Title\n\n@", "# Title\n\n@\n\nmore", "@\n\n# Title", "- item\n\n  @", "one\n\n@\n\ntwo", "@"].map((x) => x));
  eq("...in the source", [await picture("text\\", true), await picture("# Title", true)], ["text\\\n\n@", "# Title\n\n@"]);
  // its cell removed by somebody else as its menu is open: the menu goes, nothing more is written
  await begin("abc", false, { a: 0, f: 3 }); await pg.click(".cell .me-more"); const open = await menus();
  eq("removed elsewhere", [open, await ev(async () => { const nb = sagebrush.notebook, c = nb.cells()[1], b = c.blocks, said = []; c.ta.addEventListener("input", () => said.push(c.ta.value)); const bold = document.querySelector(".me-menu [data-k=strong]"), d = nb.snapshot(); nb.applyRemote({ ...d, cells: d.cells.filter((x) => x.id !== c.id) }, false); await new Promise((r) => setTimeout(r, 50)); bold.click(); b.editor.act("strong"); return [c.el.isConnected, document.querySelectorAll(".me-menu").length, said, c.ta.value]; })], [1, [false, 0, [], "abc"]]);
  // typed while its file is on the way: an empty paragraph at the end stays
  await three("first"); await ev(() => { const c = sagebrush.notebook.cells()[1]; localStorage.setItem("sagebrush-md-editor", "0"); }); await write(); await sleep(50); await press("End", "Enter", "Enter"); const was = (await cell(1)).text; await ev(() => { localStorage.setItem("sagebrush-md-editor", "1"); document.querySelector(".sbnb").dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); }); await sleep(100);
  eq("taken over at an empty last line", [(await cell(1)).made, (await cell(1)).text], [true, was]);
  // its file late: the caret stays where it is after blank lines at the start, and Undo goes back through what was typed
  // (each in a page of its own, side by side)
  await Promise.all([["\n\nabc", ["End"], ["~X"], /^\n*abcX$/], ["abc", ["End", "~y"], ["Control+z"], /^abc$/], ["abc", ["End", "~ one two"], ["Control+z", "~Z"], /^abc one ?Z$/]].map(async ([md, keys, then, want]) => {
    const { pg, errs, close } = await openPage(url + "?editor=new"), now = () => pg.evaluate(() => { const c = sagebrush.notebook.cells()[0]; return [!!c.blocks?.editor, c.ta.value]; }), press = async (ks) => { for (const k of ks) await (k[0] === "~" ? pg.keyboard.type(k.slice(1)) : pg.keyboard.press(k)); };
    try {
      await pg.waitForFunction(() => document.querySelector("#status")?.textContent.startsWith("ready") && document.querySelectorAll(".cell").length > 0);
      await pg.evaluate((md) => { const nb = sagebrush.notebook, was = nb.cells(), m = nb.addCell(md, { first: true }, false, "markdown"); for (const c of was) c.el.remove(); return nb.renderMd(m); }, md); await sleep(100);
      await pg.cdp("Network.enable"); await pg.cdp("Network.emulateNetworkConditions", { offline: false, latency: 1500, downloadThroughput: -1, uploadThroughput: -1 });
      const p = await pg.evaluate(() => { const r = document.querySelector(".cell .mdout > :first-child").getBoundingClientRect(); return [r.left + 2, r.top + 8]; }); await pg.mouse.click(...p, { clickCount: 2 }); await sleep(50);
      await press(keys); const early = await now(); await pg.waitForFunction(() => !!sagebrush.notebook.cells()[0].blocks?.editor); await sleep(50); await press(then); await sleep(30); const t = (await now())[1];
      eq("late: " + JSON.stringify(md) + " " + keys, [early[0], want.test(t) || t, errs], [false, true, []]);
    } finally { await close(); }
  }));
  // (double-click a rendered cell, then render it again: each word stays in its place in the cell)
  const atWords = (sel) => ev(positions, sel);
  for (const [name, sample] of Object.entries(samples)) {
    await three("Start\n\n" + sample + "\n\nFinish.");
    if (sample.includes("$")) await pg.waitForFunction(() => !!document.querySelector(".mdout .katex"));
    const before = await atWords(".mdout");
    await write(); await made();
    const editing = await atWords(".me-c");
    await ev(() => sagebrush.notebook.renderMd(sagebrush.notebook.cells()[1]));
    eq(name + ": nothing moves on Edit or back", [...shifts(before, editing), ...shifts(before, await atWords(".mdout"))].slice(0, 3), []);
  }
  // turned off: the blocks, and nothing fetched
  await ev(() => localStorage.setItem("sagebrush-md-editor", "0")); await three("plain"); await write(); await sleep(100); eq("off", [(await cell(1)).blocks, (await cell(1)).made], [true, false]);
} catch (e) { bad++; console.log("FAIL", e.stack); }
if (errs.length) { bad++; console.log("FAIL page errors:", errs.join("\n")); }
await close();
console.log(`${n - Math.min(bad, n)}/${n} checks passed`);
process.exit(bad ? 1 : 0);
