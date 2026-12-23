// ci: web-browser/notebook order=101
// The notebook's Markdown cells in the new Markdown editor (web/mdedit, md-editor.ts), an option (?editor=new): its file is
// fetched only when somebody first writes in a Markdown cell, and takes over the text, the caret and the focus; the cell's
// textarea keeps the text, which changes only by typing; the notebook's keys, the arrows between cells, pictures, changes
// made elsewhere, read-only notebooks and the input journal work as with the blocks. Without the option nothing changes.
// Serve web/dist first (python3 web/serve.py 8765), then
//   CHROME=google-chrome bun web/notebook/test-md-editor.mjs
import { openPage } from "../mdedit/test-browser.mjs";

const url = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const { pg, errs, close } = await openPage(url + "?editor=new");
let n = 0, bad = 0;
const eq = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); } };
const ev = pg.evaluate, sleep = pg.waitForTimeout, press = async (...ks) => { for (const k of ks) await (k[0] === "~" ? pg.keyboard.type(k.slice(1)) : pg.keyboard.press(k)); };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const cell = (i) => ev((i) => { const c = sagebrush.notebook.cells()[i]; return { text: c.ta.value, blocks: !!c.blocks, made: !!c.blocks?.editor, rendered: c.el.classList.contains("rendered"), focus: c.el.contains(document.activeElement), at: c.blocks?.editor?.m.f }; }, i);
const fetched = () => ev(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("sagebrush-mdeditor.js")).length);
const three = (md) => ev(async (md) => { const nb = sagebrush.notebook, was = nb.cells(), a = nb.addCell("x = 1", { first: true }), m = nb.addCell(md, { after: a.el }, false, "markdown"); nb.addCell("y = 2", { after: m.el }); for (const c of was) c.el.remove(); await nb.renderMd(m); }, md);
// (a double-click beside the text of the shown cell's first paragraph)
const write = async () => { const p = await ev(() => { const e = sagebrush.notebook.cells()[1].el.querySelector(".mdout > :first-child"); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + 2, r.top + 8]; }); await pg.mouse.click(...p, { clickCount: 2 }); };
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
  await pg.click(".cell .me-md"); await press("Escape"); await sleep(50);
  eq("source and back: the text untouched", [(await cell(1)).text, (await cell(1)).focus], [MD, true]);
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
  await three("one two\n\nthree"); await write(); await made(); await ev(() => { const c = sagebrush.notebook.cells()[1]; c.blocks.focus({ a: 7, f: 7 }); sagebrush.notebook.setInput(c, "zero one two\n\nthree!"); });
  eq("changed elsewhere", [(await ev(() => sagebrush.notebook.cells()[1].blocks.value)), (await cell(1)).at], ["zero one two\n\nthree!", 12]);
  await press("~X"); eq("typed there", (await cell(1)).text, "zero one twoX\n\nthree!");
  // pictures: an attached one shows; one of another site waits for a click; a formula is drawn by the notebook's own
  await three("p ![a](attachment:a.png) ![b](https://pics.invalid/b.png) $x^2$");
  await ev((b64) => { sagebrush.notebook.cells()[1].attachments = { "a.png": { "image/png": b64 } }; }, PNG); await write(); await made(); await pg.waitForFunction(() => !!document.querySelector(".cell .me .katex"));
  eq("pictures", await ev(() => [...document.querySelectorAll(".cell .me .me-im")].map((x) => (x.querySelector("img").getAttribute("src") ?? "").slice(0, 21) + "|" + (x.querySelector("button")?.textContent ?? ""))), ["data:image/png;base64|", "|Show the picture from pics.invalid"]);
  // read-only: what is typed isn't taken
  await three("fixed"); await write(); await made(); await ev(() => { sagebrush.notebook.setReadOnly?.(true); }); await press("~no"); await sleep(50);
  eq("read-only", await ev(() => { const c = sagebrush.notebook.cells()[1], o = [c.ta.value, c.blocks?.value ?? c.ta.value]; sagebrush.notebook.setReadOnly?.(false); return o; }), ["fixed", "fixed"]);
  // turned off: the blocks, and nothing fetched
  await ev(() => localStorage.removeItem("sagebrush-md-editor")); await three("plain"); await write(); await sleep(100); eq("off", [(await cell(1)).blocks, (await cell(1)).made], [true, false]);
} catch (e) { bad++; console.log("FAIL", e.stack); }
if (errs.length) { bad++; console.log("FAIL page errors:", errs.join("\n")); }
await close();
console.log(`${n - Math.min(bad, n)}/${n} checks passed`);
process.exit(bad ? 1 : 0);
