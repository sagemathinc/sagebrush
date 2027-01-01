// ci: web-runner order=597 runner=bun chrome
// The Markdown editor (editor.ts) in a real browser, with real key events: after each case the text and the caret are
// what they should be, and the page shows the text and has the browser's caret where the text's is.  Builds its own page
// (test-page.ts), so no web build is needed.
//
//   CHROME=google-chrome bun web/mdedit/test-mdedit.mjs [keys|mouse|paste|will|api]
//   BROWSER=webkit PLAYWRIGHT=<dir with node_modules/playwright> bun web/mdedit/test-mdedit.mjs     (or firefox)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPage } from "./test-browser.mjs";

const part = process.argv[2] ?? "", dir = mkdtempSync(join(tmpdir(), "sb-mdedit-"));
const built = await Bun.build({ entrypoints: [join(import.meta.dir, "test-page.ts")], target: "browser", format: "iife" });
if (!built.success) throw new Error(built.logs.join("\n"));
const css = await Bun.file(join(import.meta.dir, "editor.css")).text(), file = join(dir, "page.html");
writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>mdedit</title><style>body { margin: 40px; font: 15px sans-serif; } #in { width: 700px; } .katex-html .base { display: inline-block; } ${css}</style><div id="in"></div><script>${(await built.outputs[0].text()).replaceAll("</script", "<\\/script")}</script>`);
const { pg, errs, close } = await openPage("file://" + file);
await pg.waitForFunction(() => !!globalThis.__me);
let ok = 0, bad = 0;
const val = () => pg.evaluate(() => { const m = __me.editor.m, a = m.lo, b = m.hi; return a === b ? m.T.slice(0, a) + "¦" + m.T.slice(a) : m.T.slice(0, a) + "‹" + m.T.slice(a, b) + "›" + m.T.slice(b); });
const load = (s) => pg.evaluate((s) => { const e = __me.editor, i = s.search(/[¦‹]/); s = s.replace(/[¦‹]/, ""); let j = s.indexOf("›"); if (j >= 0) s = s.replace("›", ""); else j = i; e.load(s); if (i >= 0) { e.m.a = i; e.m.f = j; e.m.norm(); } e.focus(); }, s);
// the page says what the text says: every mapped piece, and the browser's caret where the text's caret is
const sane = () => pg.evaluate(() => {
  const e = __me.editor, m = e.m, bad = [];
  if (e.comp) return "composing";
  for (const L of m.leaves) { const v = L.view; if (!v || !v.el.isConnected) { bad.push("no view " + L.type); continue; }
    for (const p of v.map) if (p.k === "t" && p.d.data !== m.T.slice(L.s + p.s, L.s + p.e)) bad.push(`text ${JSON.stringify(p.d.data.slice(0, 30))} is ${JSON.stringify(m.T.slice(L.s + p.s, L.s + p.e).slice(0, 30))}`); else if (!p.d.isConnected) bad.push("piece not in the page"); }
  const s = getSelection(), [an, ao] = e.point(m.a), [fn, fo] = e.point(m.f);
  if (document.activeElement === e.c && !(s.anchorNode === an && s.anchorOffset === ao && s.focusNode === fn && s.focusOffset === fo)) bad.push(`caret in the page is elsewhere: ${s.focusNode?.nodeName} ${s.focusOffset}, not ${fn.nodeName} ${fo}`);
  // (and it is what the text drawn anew gives; a formula open at the caret is the one difference)
  if (!e.c.querySelector(".me-src")) {
    const norm = (c) => { const x = c.cloneNode(true); x.querySelectorAll(".me-sel, .me-fold").forEach((y) => y.classList.remove("me-sel", "me-fold")); return x.innerHTML.replace(/ (class|style)=""/g, "").replaceAll("\u200b", ""); };
    const d = document.createElement("div"); d.style.cssText = "position:absolute;left:-9999px;width:700px"; document.body.append(d);
    const f = new e.constructor(d, { ...e.o, state: null, value: m.T, onChange: null, onSelect: null, onFocus: null }), x = norm(e.c), y = norm(f.c); f.destroy(); d.remove();
    if (x !== y) { let i = 0; while (x[i] === y[i]) i++; bad.push(`the page isn't the text's: ${x.slice(Math.max(0, i - 40), i + 60)} <> ${y.slice(Math.max(0, i - 40), i + 60)}`); }
  }
  return bad.slice(0, 3).join("; ");
});
const eq = (name, got, want) => { if (got === want) ok++; else { bad++; console.log(`FAIL ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); } };
const keys = async (...ks) => { for (const k of ks) if (k.startsWith("~")) await pg.keyboard.type(k.slice(1)); else await pg.keyboard.press(k); };
const t = async (name, from, ks, want) => { try { await load(from); await keys(...ks); eq(name, await val(), want); const s = await sane(); if (s) { bad++; console.log(`FAIL ${name}: ${s}`); } } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message.slice(0, 300)}`); } };

const item = async (k) => { await pg.click("#more"); await pg.click(`.me-menu [data-k=${k}]`); };

if (!part || part === "keys") {
await t("type", "¦", ["~Hello **bold** and `code` and $x^2$ ok"], "Hello **bold** and `code` and $x^2$ ok¦");
await t("list", "¦", ["~- one", "Enter", "~two", "Enter", "Tab", "~sub", "Enter", "Enter", "~three", "Enter", "Enter", "~after"], "- one\n- two\n  - sub\n- three\n\nafter¦");
await t("untab", "- a\n  - b¦", ["Shift+Tab"], "- a\n- b¦");
await t("move up", "- a\n- b¦\n  - c", ["Control+Shift+ArrowUp"], "- b¦\n  - c\n- a");
await t("move down", "- a¦\n- b", ["Alt+ArrowDown"], "- b\n- a¦");
await t("quote", "¦foo", ["~> "], "> ¦foo");
await t("quote undone", "> ¦foo", ["Backspace"], "¦foo");
await t("fence", "¦", ["~```python", "Enter", "~def f(x):", "Enter", "~return x", "Enter", "Enter", "Enter", "~done"], "```python\ndef f(x):\n    return x\n```\n\ndone¦");
await t("bold key", "a ‹b› c", ["Control+b"], "a **‹b›** c");
await t("bold typed", "x ¦", ["Control+b", "~y z", "Control+b", "~ w"], "x **y z** w¦");
await t("undo", "a¦", ["~ bc", "Control+z", "Control+z"], "a¦");
await t("undo redo", "¦", ["~- a", "Enter", "~b", "Control+z", "Control+z", "Control+z", "Control+z", "Control+y", "Control+y", "Control+y", "Control+y"], "- a\n- b¦");
await t("left through bold", "ab **cd** ef¦", [..."Lx".repeat(0), ...Array(7).fill("ArrowLeft"), "~X"], "aX¦b **cd** ef");
await t("code edge", "a `b`¦", ["ArrowLeft", "~c"], "a `bc¦`");
await t("into formula", "a $x$ b¦", ["ArrowLeft", "ArrowLeft", "ArrowLeft", "~2"], "a $x2¦$ b");
await t("out of formula", "a $x¦$ b", ["Escape", "~!"], "a $x$!¦ b");
await t("down to code", "ab¦c\n\n```\nxyz\n```\n\nend", ["ArrowDown", "~1"], "abc\n\n```\nx1¦yz\n```\n\nend");
await t("down out of code", "```\nx¦\n```", ["ArrowDown", "~y"], "```\nx\n```\n\ny¦");
await t("up from code", "abc\n\n```\nxy¦z\n```", ["ArrowUp", "~1"], "abc1¦\n\n```\nxyz\n```");
await t("across paragraphs", "one\n\ntw¦o\n\nthree", ["ArrowUp", "~X", "ArrowDown", "ArrowDown", "~Y"], "onXe\n\ntwo\n\nthreY¦e");
await t("shift select delete", "ab¦\n\ncd", ["Shift+ArrowRight", "Shift+ArrowRight", "Backspace"], "ab¦d");
await t("word delete", "one two¦", ["Control+Backspace"], "one ¦");
await t("select all code", "x\n\n```\na¦b\n```", ["Control+a", "Backspace", "~q"], "x\n\n```\nq¦\n```");
await t("select all", "x¦\n\n- y", ["Control+a", "~q"], "q¦");
await t("table tab", "| a¦ | b |\n|---|---|\n| c | d |", ["Tab", "Tab", "Tab", "Tab", "~new"], "| a | b |\n|---|---|\n| c | d |\n| new¦ |  |");
await t("raw and back", "a **b¦** c", ["Control+Shift+m", "~X", "Control+Shift+m", "~Y"], "a **bXY¦** c");
await t("emoji", "a👩‍👩‍👧¦", ["Backspace"], "a¦");
await t("spaces", "a¦", ["~  b"], "a  b¦");
await t("empty paragraphs", "a¦", ["Enter", "Enter", "~b", "ArrowUp", "ArrowUp", "~c"], "ac¦\n\n\n\nb");
await t("code tab", "```\n¦a\n```", ["Tab", "~b"], "```\n    b¦a\n```");
await t("comment", "```python\n¦a = 1\n```", ["Control+/"], "```python\n# ¦a = 1\n```");
await t("task", "¦", ["~- [ ] do", "Enter", "~more"], "- [ ] do\n- [ ] more¦");
await t("mention", "¦", ["~hi @sageb", "Enter", "~x"], "hi @sagebrush x¦");
await t("end out of a formula", "a $x¦+1$ b", ["End", "~Q"], "a $x+1$ bQ¦");
await t("home out of a formula", "a $x¦+1$ b", ["Home", "~Q"], "Qa¦ $x+1$ b".replace("Qa¦", "Q¦a"));
await t("word out of a formula", "ab $x¦$ cd ef", ["End", "Control+ArrowLeft", "Control+ArrowLeft", "~Q"], "ab $x$ Q¦cd ef");
await t("two spaces at a line's end", "one.¦\nnext", ["~  Two"], "one.  Two¦\nnext");
await t("home end", "one **two** three¦", ["Home", "~A", "End", "~B"], "Aone **two** threeB¦");
}
if (!part || part === "mouse") {
  // a click between any two letters puts the caret there
  await load("The **quick** `brown` fox\n\n- jumps *over*\n- [a link](https://x.y) end\n\n```\ncode here\n```¦");
  const spots = await pg.evaluate(() => { const e = __me.editor, o = []; for (const L of e.m.leaves) for (const p of L.view.map) if (p.k === "t") for (let i = 0; i < p.d.length; i += 3) { const r = document.createRange(); r.setStart(p.d, i); r.setEnd(p.d, i + 1); const b = r.getBoundingClientRect(); o.push([b.left + 1, b.top + b.height / 2, L.s + p.s + i]); } return o; });
  let miss = 0;
  for (const [x, y, at] of spots) {
    await pg.mouse.click(x, y);
    // (a marker may lie between: before or after it is the same place on the page)
    const near = async () => { const [T, a, f] = await pg.evaluate(() => [__me.editor.value, __me.editor.m.a, __me.editor.m.f]), s = T.slice(Math.min(at, f), Math.max(at, f)); return a === f && (!s || /^([*`\[]+|\]\([^)]*\))$/.test(s)) ? null : [at, a, f, s]; };
    let off = await near();
    for (let i = 0; off && i < 50; i++) { await pg.waitForTimeout(20); off = await near(); } // (a busy browser takes its time)
    if (off) { miss++; console.log("click", off); }
  }
  eq("clicks", miss, 0);
  // drag to select
  const [a, z] = [spots[1], spots[6]];
  await pg.mouse.move(a[0], a[1]); await pg.mouse.down(); await pg.mouse.move(z[0], z[1], { steps: 5 }); await pg.mouse.up(); await pg.waitForTimeout(30);
  eq("drag", (await val()).includes("›"), true); eq("drag sane", await sane(), "");
  // a picture: added, then its corner dragged
  await load("pic: ¦");
  await pg.evaluate(async () => { const c = document.createElement("canvas"); c.width = 400; c.height = 200; c.getContext("2d").fillRect(0, 0, 400, 200); const bl = await new Promise((r) => c.toBlob(r)); await __me.editor.pasted({ files: [new File([bl], "image.png", { type: "image/png" })], getData: () => "" }); });
  await pg.waitForTimeout(200);
  eq("picture", /^pic: !\[picture-\d+\.png\]\(attachment:picture-\d+\.png\)¦$/.test(await val()), true);
  await pg.hover(".me-c .me-im"); const g = await pg.locator(".me-c .me-im .me-grip").first().boundingBox();
  await pg.mouse.move(g.x + 7, g.y + 7); await pg.mouse.down(); await pg.mouse.move(g.x - 143, g.y - 60, { steps: 6 }); await pg.mouse.up();
  eq("resized", /<img src="attachment:picture-\d+\.png" alt="picture-\d+\.png" width="250">/.test(await val()), true); console.log("   ", await val());
  eq("resized sane", await sane(), "");
  // a checkbox
  await load("- [ ] a¦"); await pg.click(".me-c .me-ck"); await pg.waitForTimeout(30); eq("check", await val(), "- [x] a¦");
}
if (!part || part === "paste") {
  const paste = (plain, html, extra) => pg.evaluate(([p, h, x]) => __me.editor.pasted({ files: [], getData: (k) => (k === "text/plain" ? p : k === "text/html" ? h ?? "" : x?.[k] ?? "") }), [plain, html, extra]);
  const log = Array.from({ length: 500 }, (_, i) => `2026-12-23T08:00:00Z INFO step ${i} finished in ${i} ms`).join("\n");
  await load("see ¦"); let t0 = Date.now(); await paste(log); console.log("    500 lines pasted in", await pg.evaluate(() => __me.editor.stats.last.toFixed(1)), "ms");
  eq("log is code", (await val()).startsWith("see\n\n```\n2026"), true); eq("log folded", await pg.evaluate(() => document.querySelector(".me-c .me-cb pre").clientHeight < 260), true); eq("log sane", await sane(), "");
  await pg.click(".me-bar button:has-text('File')"); await pg.waitForTimeout(150); eq("as file", /^see \[pasted-\d+\.txt\]\(attachment:pasted-\d+\.txt\)¦$/.test(await val()), true); console.log("   ", await val(), "|", await pg.locator(".me-c .me-file").innerText());
  await pg.click(".me-bar button:has-text('Code')"); await pg.waitForTimeout(50); eq("back to code", (await val()).startsWith("see\n\n```\n2026"), true);
  await load("¦"); await paste("x", "<p>Some <b>bold</b> and <a href='https://a.b/c'>link</a></p><ul><li>one</li><li>two<ul><li>in</li></ul></li></ul>"); eq("html", await val(), "Some **bold** and [link](https://a.b/c)\n\n- one\n- two\n  - in¦");
  await load("¦"); await paste("def f():\n    return 1", "<pre>x</pre>", { "vscode-editor-data": '{"mode":"python"}' }); eq("vscode", await val(), "```python\ndef f():\n    return 1\n```\n\n¦");
  await load("¦"); await paste("Dear all,\n\nthis is a letter, with some words in it and more.\n\nBest"); eq("prose", await val(), "Dear all,\n\nthis is a letter, with some words in it and more.\n\nBest¦");
}
if (!part || part === "will") {
  // A1
  await t("underline", "a ‹word› b", ["Control+u"], "a <u>‹word›</u> b");
  await t("underline off", "a <u>‹word›</u> b", ["Control+u"], "a ‹word› b");
  await t("underline typed", "a ¦", ["Control+u", "~two words", "Control+u", "~ x"], "a <u>two words</u> x¦");
  await t("underline part of bold", "a **big ‹word›** b", ["Control+u"], "a **big <u>‹word›</u>** b");
  // A2, in the chat box
  await t("after code at the end", "```\nx¦\n```", ["ArrowDown"], "```\nx¦\n```");
  eq("the line is there", await pg.evaluate(() => { const r = __me.editor.gap.getBoundingClientRect(), c = document.querySelector("#in .me-cb").getBoundingClientRect(), o = __me.editor.el.getBoundingClientRect(); return r.width > 300 && r.top >= c.bottom && r.bottom <= o.bottom; }), true);
  await t("type there", "```\nx¦\n```", ["ArrowDown", "~after"], "```\nx\n```\n\nafter¦");
  await t("up again", "```\nx¦\n```", ["ArrowDown", "ArrowUp", "~y"], "```\nxy¦\n```");
  await t("between two", "```\nx¦\n```\n\n```\ny\n```", ["ArrowDown", "~mid"], "```\nx\n```\n\nmid¦\n\n```\ny\n```");
  await t("between two, close", "```\nx¦\n```\n```\ny\n```", ["ArrowDown", "~mid"], "```\nx\n```\n\nmid¦\n\n```\ny\n```");
  await t("through", "```\nx¦\n```\n\n```\ny\n```", ["ArrowDown", "ArrowDown", "~z"], "```\nx\n```\n\n```\nzy\n```".replace("zy", "z¦y"));
  await t("from below", "```\nx\n```\n\n```\n¦y\n```", ["ArrowUp", "~mid"], "```\nx\n```\n\nmid¦\n\n```\ny\n```");
  await t("right arrow", "```\nx¦\n```", ["ArrowRight", "Enter", "~a"], "```\nx\n```\n\na¦");
  await t("before the first", "```\n¦x\n```", ["ArrowUp", "~top"], "top¦\n\n```\nx\n```");
  await t("after a table", "| a |\n|---|\n| b¦ |", ["ArrowDown", "~x"], "| a |\n|---|\n| b |\n\nx¦");
  await t("after math", "$$\nx¦\n$$", ["ArrowDown", "ArrowDown", "~x"], "$$\nx\n$$\n\nx¦");
  await t("formula, list", "$$x^3$$¦\n\n- foo", ["ArrowDown", "~mid"], "$$x^3$$\n\nmid¦\n\n- foo");
  await t("list, formula above", "$$x^3$$\n\n- foo¦\n- b", ["ArrowUp", "~mid"], "$$x^3$$\n\nmid¦\n\n- foo\n- b");
  await t("formula, list close to it", "$$\nx\n$$¦\n- foo", ["ArrowDown", "~mid"], "$$\nx\n$$\n\nmid¦\n\n- foo");
  await t("through to the list", "$$x^3$$¦\n\n- foo", ["ArrowDown", "ArrowDown", "End", "~!"], "$$x^3$$\n\n- foo!¦");
  await t("left into it", "```\nx\n```\n\n1. ¦a", ["ArrowLeft", "~m"], "```\nx\n```\n\nm¦\n\n1. a");
  await t("code, quote", "```\nx¦\n```\n\n> q", ["ArrowDown", "~m"], "```\nx\n```\n\nm¦\n\n> q");
  await t("table, rule", "| a |\n|---|\n| b¦ |\n\n---", ["ArrowDown", "~m"], "| a |\n|---|\n| b |\n\nm¦\n\n---");
  await t("in an item", "- $$x$$¦\n  - in", ["ArrowDown", "~m"], "- $$x$$\n\n  m¦\n\n  - in");
  await t("no stop before text", "$$x^3$$¦\n\nfoo", ["ArrowDown", "Home", "~m"], "$$x^3$$\n\nm¦foo");
  await t("undo there", "```\nx¦\n```", ["ArrowDown", "~a", "Control+z"], "```\nx¦\n```");
  // A4
  await t("heading", "¦", ["~# foo", "Enter", "~## Issue #12", "Enter", "~#tag"], "# foo\n\n## Issue #12\n\n#tag¦");
  eq("is a heading", await pg.evaluate(() => __me.editor.c.querySelector("h1")?.innerText + "|" + __me.editor.c.querySelector("h2")?.innerText + "|" + __me.editor.c.querySelector("p").innerText), "foo|Issue #12|#tag");
  // A6
  const L = "one\n\n¦\n\ntwo\n\n```js\nf()\n```\n\nthree", W = (x) => L.replace("¦", x);
  await t("``` space", L, ["~``` x = 1"], W("```\nx = 1¦\n```"));
  await t("``` alone", L, ["~```"], W("```\n¦\n```"));
  await t("``` enter", L, ["~```", "Enter", "~x"], W("```\nx¦\n```"));
  await t("``` python", L, ["~```python", "Enter", "~x = 1", "Enter", "~y"], W("```python\nx = 1\ny¦\n```"));
  await t("``` undo", L, ["~```", "Control+z"], W("``¦"));
  await t("``` in a list", "- a\n- ¦\n- b", ["~```", "~x"], "- a\n- ```\n  x¦\n  ```\n- b");
  await t("``` before text", "one\n\n¦two\n\nthree", ["~```"], "one\n\n```\n¦two\n```\n\nthree");
  await t("bold italic", "¦", ["~***both*** x"], "***both*** x¦");
  // A7
  await t("loose", "- a¦\n- b\n  - c\n- d", ["Control+Shift+l"], "- a¦\n\n- b\n  - c\n\n- d");
  await t("tight", "x\n\n1. a\n\n2. b¦\n\n3. c", ["Control+Shift+l"], "x\n\n1. a\n2. b¦\n3. c");
  await t("loose in a quote", "> - a¦\n> - b", ["Control+Shift+l", "Enter", "~n"], "> - a\n>\n> - n¦\n>\n> - b");
  await load("- a\n- b¦"); await item("space"); eq("space, from the menu", await val(), "- a\n\n- b¦"); await pg.click("#more"); eq("shown on", await pg.evaluate(() => document.querySelector(".me-menu [data-k=space]").getAttribute("aria-checked")), "true"); await pg.click("#more");
  // A8
  const pick = async (n) => { await item("color"); await pg.click(`.me-colors ${n}`); };
  await load("a ‹word› b"); await pick("[title=darkred]"); eq("color", await val(), 'a <span style="color: darkred">‹word›</span> b');
  eq("is dark red", await pg.evaluate(() => getComputedStyle(document.querySelector(".me-clr")).color.match(/[\d.]+/g).length >= 3 && document.querySelector(".me-clr").innerText), "word");
  await pick("[title=blue]"); eq("other color", await val(), 'a <span style="color: blue">‹word›</span> b'); eq("color sane", await sane(), "");
  await pick("button:has-text('No color')"); eq("no color", await val(), "a ‹word› b");
  await load("a ¦"); await pick("[title=darkred]"); await keys("~Note this", "ArrowRight", "~!"); eq("color typed", await val(), 'a <span style="color: darkred">Note this</span>!¦');
  await load('a <span style="color: darkred">‹one› two</span>'); await pick("button:has-text('No color')"); eq("part plain", (await val()).replace(/[‹›]/g, ""), 'a one <span style="color: darkred">two</span>');
  await load("**a ‹b c› d**"); await pick("[title=green]"); eq("color in bold", await val(), '**a <span style="color: green">‹b c›</span> d**');
  // A3: the caret in a formula can be seen. Two pictures of it, with the caret and without
  const { createHash } = await import("node:crypto"), diff = async () => { const box = await pg.locator("#in .me-c p").first().boundingBox(), clip = { x: box.x, y: box.y, width: 300, height: box.height }; const h = async (c) => createHash("md5").update(await pg.screenshot({ clip, caret: c })).digest("hex"); const no = await h("hide"); const s = new Set(); for (let i = 0; i < 14; i++) { s.add(await h("initial")); await pg.waitForTimeout(90); } s.delete(no); return s.size > 0; };
  await load("a plain¦ word"); await pg.waitForTimeout(100); const plain = await diff();
  await load("so $x^2¦+1$ is"); await pg.waitForTimeout(100); eq("the caret in a formula is seen", await diff(), plain); console.log("    caret seen in text:", plain);
  eq("its preview is seen", await pg.evaluate(() => { const p = document.querySelector(".me-pva > .me-pv").getBoundingClientRect(), s = document.querySelector("#in .me-src").getBoundingClientRect(); return p.width > 20 && p.bottom <= s.top && p.top > 0; }), true);

  await load("a\n\n$$\nx^2¦\n$$\n\nb"); await pg.click(".me-mb .me-pv .katex"); await keys("~+1"); eq("a click on the preview", await val(), "a\n\n$$\nx^2+1¦\n$$\n\nb"); eq("preview sane", await sane(), "");
}
if (!part || part === "source") {
  // the menu and the keys in the source view: the text, and where the caret or the selection is in the field itself
  const src = async (name, from, act, want) => {
    const changes = await pg.evaluate((s) => { const e = __me.editor, i = s.search(/[¦‹]/); s = s.replace(/[¦‹]/, ""); let j = s.indexOf("›"); if (j >= 0) s = s.replace("›", ""); else j = i; e.setRaw(false); e.load(s); e.setRaw(true); e.ta.focus(); e.ta.setSelectionRange(i, j); window.__n = 0; e.o.onChange = () => window.__n++; }, from);
    await act();
    const got = await pg.evaluate(() => { const t = __me.editor.ta, a = t.selectionStart, b = t.selectionEnd, v = t.value; return (v === __me.editor.m.T ? "" : "NOT THE TEXT ") + (document.activeElement === t ? "" : "NO FOCUS ") + (a === b ? v.slice(0, a) + "¦" + v.slice(a) : v.slice(0, a) + "‹" + v.slice(a, b) + "›" + v.slice(b)); });
    eq("source: " + name, got, want);
    if (want.replace(/[¦‹›]/g, "") !== from.replace(/[¦‹›]/g, "")) eq(`source: ${name}: one change`, await pg.evaluate(() => window.__n), 1);
    await keys("Control+z"); eq(`source: ${name}: undone at once`, await pg.evaluate(() => __me.editor.ta.value), from.replace(/[¦‹›]/g, ""));
  };
  const S = (k) => () => item(k), K = (k) => () => keys(k), C = (c) => async () => { await item("color"); await pg.click(`.me-colors ${c}`); };
  await src("bold", "a ‹word› b", S("strong"), "a **‹word›** b"); await src("bold, its key", "a ‹word› b", K("Control+b"), "a **‹word›** b");
  await src("not bold", "a **‹word›** b", S("strong"), "a ‹word› b"); await src("not bold, the marks selected too", "a ‹**word**› b", S("strong"), "a ‹word› b");
  await src("a space selected with it", "a ‹word ›b", S("em"), "a *‹word›* b");
  await src("nothing selected", "a ¦", S("strong"), "a **¦**"); await src("...and again", "a **¦**", S("strong"), "a ¦"); await src("bold and italic", "a **¦** b", S("em"), "a ***¦*** b"); await src("...on a line of its own", "**¦**", S("em"), "***¦***"); await src("struck out, on its own", "¦", S("del"), "~~¦~~"); await src("...not italic", "a ***¦*** b", S("em"), "a **¦** b");
  await src("the end of bold", "a **b¦**", S("strong"), "a **b**¦");
  await src("in a bold word", "a **wo¦rd** b", S("strong"), "a wo¦rd b"); await src("underline", "x ‹y›", K("Control+u"), "x <u>‹y›</u>"); await src("code", "x ‹y›", S("code"), "x `‹y›`");
  await src("color", "a ‹word› b", C("[title=darkred]"), 'a <span style="color: darkred">‹word›</span> b'); await src("another", 'a <span style="color: darkred">‹word›</span> b', C("[title=blue]"), 'a <span style="color: blue">‹word›</span> b');
  await src("no color", 'a <span style="color: blue">‹word›</span> b', C("[title='No color']"), "a ‹word› b"); await src("a color to type in", "a ¦", C("[title=green]"), 'a <span style="color: green">¦</span>');
  await src("heading", "a\n\nb¦c\nd", S("h2"), "a\n\n## b¦c d"); await src("no heading", "## h¦i\n\n- foo", S("h2"), "h¦i\n\n- foo"); await src("heading, its key", "hi¦", K("Control+Alt+3"), "### hi¦");
  await src("list", "‹a\n\nb›\n\nc", S("bullet"), "- ‹a\n- b›\n\nc"); await src("list on an empty line", "a\n\n¦\n\nb", S("bullet"), "a\n\n- ¦\n\nb"); await src("numbers", "- a\n- b¦", S("number"), "1. a\n2. b¦"); await src("tasks", "¦", S("task"), "- [ ] ¦");
  await src("quote", "a¦", S("quote"), "> a¦"); await src("code block", "¦", S("block"), "```\n¦\n```"); await src("space", "- a\n- b¦", K("Control+Shift+l"), "- a\n\n- b¦");
  await src("formula", "a ‹x+1› b", S("math"), "a $‹x+1›$ b"); await src("formula, nothing selected", "a ¦", S("math"), "a $‹x›$");
  await src("in code nothing is bold", "```\nx ‹y› z\n```", S("strong"), "```\nx ‹y› z\n```");
  await pg.evaluate(() => { __me.editor.o.ask = async () => "https://a.b/c"; });
  await src("link", "a ‹word› b", S("link"), "a [word](https://a.b/c)¦ b"); await src("link, nothing selected", "a ¦", K("Control+k"), "a [https://a.b/c](https://a.b/c)¦");
  await pg.evaluate(() => __me.editor.setRaw(false));
  await t("a leading space with bold", "a‹ red› b", ["Control+b", "Control+Shift+m", "~X", "Control+Shift+m"], "aX¦ b");
  await t("the space between two marks", "**red‹** [›blue](url)", ["Control+Shift+m", "~X", "Control+Shift+m"], "**red**X¦[blue](url)");
  // A space selected with a styled word takes just one delimiter into the range.
  // Switching views must include its partner too, whichever end the person moved.
  for (const [left, right] of [["**", "**"], ["*", "*"], ["`", "`"], ["~~", "~~"], ["[", "](url)"], ["[**", "**](url)"]]) {
    for (const before of [true, false]) for (const back of [false, true]) for (const source of [false, true]) {
      const text = "a " + left + "red" + right + " b", word = text.indexOf("red");
      const lo = before ? 1 : word, hi = before ? word + 3 : text.length - 1;
      await pg.evaluate(({ text, lo, hi, back, source }) => {
        const e = __me.editor;
        e.setRaw(source); e.load(text); e.focus();
        if (source) { e.ta.setSelectionRange(lo, hi, back ? "backward" : "forward"); e.readRaw(); }
        else e.go(back ? hi : lo, back ? lo : hi);
      }, { text, lo, hi, back, source });
      await keys("Control+Shift+m");
      const range = await pg.evaluate(() => {
        const { ta, m } = __me.editor;
        return ta ? [ta.selectionStart, ta.selectionEnd, ta.selectionDirection === "backward"] : [m.lo, m.hi, m.f < m.a];
      });
      await keys("~X");
      const name = [source ? "to rich" : "to source", left, before ? "leading" : "trailing", back ? "backward" : "forward"].join(" ");
      eq(name, range + " " + await val(), [before ? 1 : 2, text.length - (before ? 2 : 1), back] + (before ? " aX¦ b" : " a X¦b"));
    }
  }
  await pg.evaluate(() => __me.editor.setRaw(false));
  // the menu itself
  const n = () => pg.evaluate(() => document.querySelectorAll(".me-menu, .me-colors").length), on = () => pg.evaluate(() => document.activeElement?.dataset?.k ?? (document.activeElement === (__me.editor.ta ?? __me.editor.c) ? "text" : "other"));
  await pg.evaluate(() => { window.__keys = []; addEventListener("keydown", (e) => window.__keys.push(e.key)); });
  for (const raw of [false, true]) {
  await pg.evaluate((raw) => { window.__keys = []; __me.editor.setRaw(raw); }, raw); await load("a ‹word› b"); await pg.click("#more");
  eq("open, the caret still in the text", `${await n()} ${await on()}`, "1 text");
  await keys("ArrowDown", "ArrowDown"); eq("the arrows go through it", await on(), "em"); await keys("Enter"); eq("Enter does it, the selection kept", `${await val()} ${await n()} ${await on()}`, "a *‹word›* b 0 text");
  await pg.click("#more"); await keys("Escape"); eq("Escape closes it, the text as it was", `${await val()} ${await n()} ${await on()}`, "a *‹word›* b 0 text");
  eq("...and the page hears none of these keys", await pg.evaluate(() => window.__keys.join()), "");
  await pg.click("#more"); await keys("~X"); eq("typing goes on", `${await val()} ${await n()}`, "a *X¦* b 0");
  await pg.click("#more"); await pg.mouse.click(5, 5); eq("a press elsewhere closes it", await n(), 0);
  }
  eq("an editor that goes takes its menu along", await pg.evaluate(() => { const d = document.createElement("div"), b = document.createElement("button"); document.body.append(d, b); const e = new __me.editor.constructor(d, { value: "x" }); __me.menu(e, b); const o = [document.querySelectorAll(".me-menu").length, !!document.querySelector(".me-menu [data-k=file]")]; e.destroy(); o.push(document.querySelectorAll(".me-menu").length); d.remove(); b.remove(); return o.join(); }), "1,false,0");
  await pg.evaluate(() => { __me.editor.setRaw(false); __me.editor.o.onChange = null; __me.editor.o.ask = undefined; });
}
if (!part || part === "api") {
  const ev = (f, a) => pg.evaluate(f, a);
  // opened and handed back as it was, in both views, whatever it holds
  const odd = ["", " ", "\n", "\n\n", "a  \nb\\\nc   ", "\t- x\n\t\t- y\n", "* a\n+ b\n- c\n\n\n\n1) d\n3) e", "```py\nx = 1  \n\n\n```\n\n~~~\nun closed", "$a_b*c*$ and $$x\n\\\\ y$$\n\n$$\nz\n$$", "|a|b|\n|-|:-:|\n| 1|2 |\n|x\\|y|", "<div  class='x'>\n<b>hi</b>\n</div>\n\n<!-- c -->", "Title\n=====\n\nSub\n---", "a\r\nb\r\n", "a\r\nb\nc\r\n", "old\rmac\r", "\u00a0x\u200b\ufeff\u2028y", "&amp; &#42; \\* *", ">q\nlazy\n>\n> - z", "[a]: http://x 'T'\n[^1]: note", "****  __ ** _"];
  const same = await ev((odd) => odd.flatMap((t) => { const d = document.createElement("div"); document.body.append(d); const e = new __me.editor.constructor(d, { value: t }), o = [e.value === t]; e.focus("start"); o.push(e.value === t); e.setRaw(true); o.push(e.value === t); e.setRaw(false); o.push(e.value === t); const f = new e.constructor(d, { state: e.state() }); o.push(f.value === t); e.destroy(); f.destroy(); o.push(!d.firstChild); d.remove(); return o.every(Boolean) ? [] : [JSON.stringify(t) + o]; }), odd);
  eq("untouched text", same.join(" "), "");
  eq("CRLF kept when edited", await ev(() => { const e = __me.editor; e.load("a\r\nb"); e.edit("type", (m) => m.insert("c")); const x = e.value; e.undo(); return JSON.stringify([x, e.value]); }), JSON.stringify(["a\r\nbc", "a\r\nb"]));
  eq("each line keeps its own end", await ev(() => { const e = __me.editor, t = "First\r\n\r\nSecond\n\nLast\r\n", o = [], put = (at, s) => { e.m.set(at); e.edit("fix", (m) => m.insert(s)); o.push(e.value); }; e.load(t); put(0, "X"); put(17, "Y"); e.m.set(8); e.edit("enter", (m) => m.enter()); o.push(e.m.T.replace(/[^\n]/g, "").length === 7); e.undo(); e.undo(); o.push(e.value); e.undo(); o.push(e.value === t); return JSON.stringify(o); }),
    JSON.stringify(["XFirst\r\n\r\nSecond\n\nLast\r\n", "XFirst\r\n\r\nSecond\n\nLYast\r\n", true, "XFirst\r\n\r\nSecond\n\nLast\r\n", true]));
  // a textarea's text, caret and focus; then typing
  await ev(() => { const t = document.createElement("textarea"); t.id = "tmp"; document.body.append(t); t.value = "hi **bold** x"; t.focus(); t.setSelectionRange(3, 3); const d = document.createElement("div"); document.body.append(d); globalThis.__e2 = new __me.editor.constructor(d, { from: t, onSelect(e) { globalThis.__w = e.caret(); } }); t.remove(); });
  await keys("~yo "); eq("taken over", await ev(() => __e2.value), "hi yo **bold** x");
  await keys("Control+End", "~ (@sa"); let w = await ev(() => [__w?.before, __w?.after, __w?.at, __w?.rect?.height > 5]); eq("caret", w.join("|"), "hi yo **bold** x (@sa||21|true");
  await ev(() => __e2.replace(18, 21, "@sage ")); await keys("~ok"); eq("replaced", await ev(() => __e2.value), "hi yo **bold** x (@sage ok"); await keys("Control+z", "Control+z"); eq("one step", await ev(() => __e2.value), "hi yo **bold** x (@sa"); await keys("Control+y", "Control+y");
  await ev(() => __e2.insert("- a\n- b")); await keys("~!"); eq("insert", (await ev(() => __e2.value)).endsWith("- b!"), true);
  await keys("Control+Shift+m", "Control+End", "~ /co"); w = await ev(() => { const x = __e2.caret(); return [/\/co$/.test(x?.before), x?.after, x?.rect?.height > 5, x?.at === __e2.value.length]; }); eq("caret in the source", w.join(), "true,,true,true");
  await ev(() => { const a = __e2.caret().at; __e2.replace(a - 3, a, "/compact "); }); await keys("~z"); eq("replaced in the source", (await ev(() => __e2.value)).endsWith("- b! /compact z"), true);
  await ev(() => { __e2.load("one\n\ntwo"); __e2.ta.setSelectionRange(0, 0); }); await keys("ArrowRight"); eq("source line", await ev(() => { const x = __e2.caret(); return x.before + "|" + x.after; }), "o|ne"); await keys("Control+Shift+m");
  // files: slow, where they were put, though one types on; failing; sent meanwhile; pasted text never lost
  await ev(() => { globalThis.__go = []; __e2.o.addFile = (b, a) => new Promise((ok, no) => __go.push({ ok, no, b, a })); globalThis.__put = (n, t = "", type = "text/plain") => __e2.pasted({ files: Array.from({ length: n }, (_, i) => new File(["x"], `f${i}.txt`, { type })), getData: () => t }); });
  const at = (s) => ev((s) => { const i = s.indexOf("¦"); __e2.load(s.replace("¦", "")); __e2.m.a = __e2.m.f = i; __e2.m.norm(); __e2.focus(); }, s), v2 = () => ev(() => { const m = __e2.m; return m.T.slice(0, m.lo) + "¦" + m.T.slice(m.hi); }), tick = () => pg.waitForTimeout(30);
  await at("see ¦ end"); await ev(() => void __put(2)); await tick(); await keys("End", "~!"); eq("not in the text", (await v2()) + (await ev(() => __e2.adding)), "see  end!¦2"); await pg.waitForTimeout(250); eq("said", await ev(() => __e2.row?.textContent), "Adding 2 files…");
  await ev(() => __go.shift().ok("`a:/f0` ")); await tick(); eq("first file", await v2(), "see `a:/f0`  end!¦"); await pg.waitForTimeout(250); eq("one left, by its name", (await ev(() => __e2.row?.textContent)) + (await ev(() => __e2.adding)), "Adding f1.txt…1"); await ev(() => __go.shift().ok("`a:/f1`")); await tick(); eq("second file, after it", await v2(), "see `a:/f0` `a:/f1` end!¦"); eq("row gone", await ev(() => [__e2.row, __e2.adding, __e2.spots.size].join()), ",0,0");
  await keys("Control+z"); eq("undo a file", await v2(), "see `a:/f0`  end!¦");
  await at("a¦"); await ev(() => void __put(1)); await tick(); await ev(() => __go.shift().ok("F")); await tick(); await keys("~z"); eq("caret after it", await v2(), "aFz¦");
  await at("a¦"); await ev(() => void __put(2)); await tick(); await ev(() => __go.shift().no(new Error("full"))); await tick(); await ev(() => __go.shift().ok(null)); await tick(); eq("refused", (await v2()) + (await ev(() => __e2.adding)), "a¦0");
  await at("a¦"); await ev(() => void __put(1)); await tick(); await ev(() => __e2.clear()); await ev(() => __go.shift().ok("F")); await tick(); eq("sent meanwhile", await v2(), "¦");
  await at("a ¦"); await ev(() => void __e2.pasted({ files: [], getData: (k) => (k === "text/plain" ? "l1();\nl2();\nl3();" : "") })); const was = await ev(() => __e2.value); await ev(() => void __e2.pasteAs("file", { text: "l1();\nl2();\nl3();", md: "", n: 3 }, true)); await tick(); eq("pasted text stays until then", await ev(() => __e2.value), was); await keys("~q"); await ev(() => __go.shift().ok("F")); await tick(); eq("and after typing on", /l3\(\);[^]*q|q[^]*l3/.test(await v2()) && !(await v2()).includes("F"), true);
  await at("a¦"); await ev(() => void __e2.pasteAs("file", { text: "long", md: "", n: 1 })); await tick(); await ev(() => __go.shift().no()); await tick(); eq("no file: the text", await v2(), "along¦");
  await at("ab¦c"); await keys("Control+Shift+m"); await ev(() => void __put(1)); await tick(); await ev(() => __go.shift().ok("F")); await tick(); await keys("~z"); eq("file in the source", await v2(), "abFz¦c"); await keys("Control+Shift+m");
  await keys("Control+Shift+m"); eq("source is text", await ev(() => __e2.hl.children.length), 0); await keys("Control+Shift+m");
  // over a selection: what was selected goes when the file comes, not before, and stays if none comes
  const over = (s) => ev((s) => { const i = s.indexOf("‹"), j = s.indexOf("›") - 1; __e2.load(s.replace(/[‹›]/g, "")); __e2.m.a = i; __e2.m.f = j; __e2.focus(); }, s);
  await over("a ‹SEL› b"); await ev(() => void __put(1)); await tick(); await ev(() => __go.shift().ok(null)); await tick(); eq("no file: the selection stays", await ev(() => __e2.value), "a SEL b");
  await over("a ‹SEL› b"); await ev(() => void __put(2)); await tick(); await ev(() => __go.shift().ok("F")); await tick(); await ev(() => __go.shift().ok("G")); await tick(); await keys("~z"); eq("files over a selection", await v2(), "a FGz¦ b");
  await over("a ‹SEL› b"); await ev(() => void __put(1)); await tick(); await keys("End", "~!"); await ev(() => __go.shift().ok("F")); await tick(); eq("typed on elsewhere: nothing goes", await v2(), "a FSEL b!¦");
  // the text is again as it was when the file was pasted
  for (const how of ['e.setFromOutside("zzz")', 'e.edit("cut", (m) => { m.a = 0; m.f = 8; m.erase(); })']) for (const raw of [false, true]) {
    await at("abc¦defgh"); await ev((raw) => { __e2.setRaw(raw); void __put(1); }, raw); await tick(); await ev((how) => { new Function("e", how)(__e2); __e2.undo(); __go.shift().ok("F"); }, how); await tick(); eq(`undone, then the file: ${how} ${raw}`, await ev(() => { const v = __e2.value; __e2.setRaw(false); return v; }), "abcFdefgh"); }
  // the bar under a paste takes back that paste and nothing else
  eq("a paste that changed nothing", await ev(() => { __e2.load("one\n\ntwo"); __e2.edit("type", (m) => m.insert(" precious")); const T = __e2.value; __e2.m.a = 0; __e2.m.f = T.length; __e2.pasteAs("text", { text: T, md: "", lang: "", n: 3 }); return !!__e2.bar + " " + (__e2.value === T); }), "false true");
  eq("pasted another way", await ev(() => { __e2.load("one "); const p = { text: "x\ny", md: "", lang: "", n: 2 }; __e2.m.a = __e2.m.f = 4; __e2.edit("type", (m) => m.insert("w")); __e2.pasteAs("text", p); __e2.pasteAs("code", p, true); __e2.pasteAs("text", p, true); const a = __e2.value; __e2.undo(); return JSON.stringify([a, __e2.value]); }), JSON.stringify(["one wx\ny", "one w"]));
  // two editors from one state don't share their history
  eq("a state is a copy", await ev(() => { __e2.load("abc def"); __e2.edit("cut", (m) => { m.a = 3; m.f = 7; m.erase(); }); const s = __e2.state(), was = JSON.stringify(s), D = document.createElement("div"); document.body.append(D); const A = new __e2.constructor(D, { state: s }), B = new __e2.constructor(D, { state: s }); A.edit("cut", (m) => { m.a = 0; m.f = 2; m.erase(); }); B.undo(); const o = [A.value, B.value, JSON.stringify(s) === was].join(); A.destroy(); B.destroy(); D.remove(); return o; }), "c,abc def,true");
  // changes from outside while an input method is at work wait: the last of them counts, and what is composed goes in too
  for (const [name, T0, outs, want] of [["two", "ab", ["Xab", "XYab"], "XYabか"], ["there and back", "ab", ["Xab", "ab"], "abか"], ["CRLF", "a\r\nb", ["Xa\r\nb"], "Xa\r\nbか"]])
    eq("composing, " + name, await ev(([T0, outs]) => { __e2.load(T0); __e2.focus("end"); __e2.c.dispatchEvent(new CompositionEvent("compositionstart")); for (const x of outs) __e2.setFromOutside(x); __e2.c.dispatchEvent(new CompositionEvent("compositionend", { data: "か" })); return __e2.value; }, [T0, outs]), want);
  eq("composing over a selection changed elsewhere", await ev(() => { __e2.load("old"); __e2.focus(); __e2.m.a = 0; __e2.m.f = 3; __e2.select(); __e2.c.dispatchEvent(new CompositionEvent("compositionstart")); __e2.setFromOutside("XoldY"); __e2.c.dispatchEvent(new CompositionEvent("compositionend", { data: "か" })); return __e2.value; }), "XoldYか");
  eq("composing over a selection, nothing changed elsewhere", await ev(() => { __e2.load("say old"); __e2.focus(); __e2.m.a = 4; __e2.m.f = 7; __e2.select(); __e2.c.dispatchEvent(new CompositionEvent("compositionstart")); __e2.setFromOutside("say old"); __e2.value = "say old"; __e2.c.dispatchEvent(new CompositionEvent("compositionend", { data: "か" })); return __e2.value; }), "say か");
  if (pg.cdp) { await at("ab¦"); await pg.cdp("Input.imeSetComposition", { text: "か", selectionStart: 1, selectionEnd: 1 }); await tick(); eq("the source while composing", await ev(async () => { __e2.setRaw(true); await new Promise((r) => setTimeout(r, 50)); const o = [__e2.value, __e2.ta.value, !!__e2.comp, document.activeElement === __e2.ta]; __e2.setRaw(false); return [...o, __e2.c.innerText.trim()].join(); }), "abか,abか,false,true,abか"); }
  // the page left while an input method is at work, and the browser says no end of it: what it has so far is in the text
  for (const raw of [false, true]) eq("composing, then the page is left" + (raw ? ", in the source" : ""), await ev((raw) => { __e2.load("ab"); __e2.setRaw(raw); __e2.focus("end"); const x = __e2.ta ?? __e2.c, say = (t) => x.dispatchEvent(new CompositionEvent(t, { data: "か", bubbles: true })); say("compositionstart"); say("compositionupdate");
    if (raw) { x.value = "abか"; x.selectionEnd = 3; x.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", data: "か", isComposing: true, bubbles: true })); }
    x.dispatchEvent(new FocusEvent("blur")); const o = [__e2.value, !!__e2.comp].join(); __e2.setRaw(false); return o; }, raw), "abか,false");
  // an input method that's done without a word of it (Chrome, at the start of a block of code): what it gave is there, once,
  // and what comes next after it, by a key, by the page or none at all
  if (pg.cdp) for (const [T, i] of [["```\nabc\n```", 4], ["x\n\n~~~\nabc\n~~~", 7], ["    abc", 4], ["**abc**", 2], ["$$\nabc\n$$", 3], ["abc", 0]]) for (const [how, want, f] of [
    ["a dead key", "éZ", async () => { await pg.cdp("Input.insertText", { text: "é" }); await pg.cdp("Input.insertText", { text: "Z" }); }],
    ["a letter's key", "´z", async () => { await keys("~z"); }],
    ["another key", "", async () => { await keys("Backspace"); }],
    ["nothing", "´", async () => {}],
  ]) for (const raw of [false, true]) {
    if (how !== "a dead key" && (raw || !T.startsWith("```"))) continue; // (elsewhere Chrome goes on with it: a key then is the input method's)
    await ev(([T, i, raw]) => { __e2.setRaw(false); __e2.load(T); __e2.setRaw(raw); __e2.m.set(i); __e2.focus(); globalThis.__ends = 0; __e2.el.addEventListener("compositionend", () => __ends++, { once: true }); }, [T, i, raw]);
    await pg.cdp("Input.imeSetComposition", { text: "´", selectionStart: 1, selectionEnd: 1 }); await tick(); await f(); await tick();
    const [v, ends, comp] = await ev(() => { (__e2.ta ?? __e2.c).blur(); const v = [__e2.value, __ends, !!__e2.comp]; __e2.setRaw(false); return v; });
    eq(`an input method done in one step, then ${how}${raw ? ", in the source" : ""}: ${T}`, [v, ends, comp].join("|"), [T.slice(0, i) + want + T.slice(i), 1, false].join("|"));
  }
  // another text put here while an input method is at work (Chrome's own protocol for one): typing goes on in the new text
  if (pg.cdp) for (const how of ["load('KEEP')", "value = 'KEEP'", "clear()", "restore({ text: 'KEEP', a: 4, f: 4 })"]) {
    await over("‹old›"); await pg.cdp("Input.imeSetComposition", { text: "k", selectionStart: 1, selectionEnd: 1 }); await tick();
    await ev((how) => { new Function("e", "e." + how)(__e2); }, how); await pg.cdp("Input.insertText", { text: "か" }); await tick(); await keys("~abc");
    const [v, page, comp] = await ev(() => [__e2.value, __e2.c.innerText.trim(), !!__e2.comp]); eq("composing, then " + how, [v.endsWith("abc"), v.includes("old"), page === v, comp].join(), "true,false,true,false");
  }
  // in the source: what is composed is in the text when it is done, after a change made elsewhere meanwhile, and goes with one undo
  if (pg.cdp) { const raw = async (T, i, j = i) => { await ev(([T, i, j]) => { __e2.load(T); __e2.setRaw(true); __e2.ta.focus(); __e2.ta.setSelectionRange(i, j); __e2.ta.onkeyup(); }, [T, i, j]); await pg.cdp("Input.imeSetComposition", { text: "k", selectionStart: 1, selectionEnd: 1 }); await tick(); };
    const done = async (how, more) => { await ev((how) => { new Function("e", how)(__e2); }, how); await pg.cdp("Input.insertText", { text: "か" }); await tick(); const o = [await ev(() => [__e2.value, __e2.ta.value === __e2.value, __e2.ta.selectionEnd, !!__e2.comp].join())]; for (let i = 0; i < more; i++) { await keys("Control+z"); o.push(await ev(() => __e2.value)); } return o.join(" | "); };
    await raw("abc", 1); eq("composing in the source, then undone", await done("", 1), "aかbc,true,2,false | abc");
    await raw("abc", 1); eq("...a change elsewhere meanwhile", await done('e.setFromOutside("abc!")', 2), "aかbc!,true,2,false | abc! | abc");
    await raw("a old b", 2, 5); eq("...over a selection", await done("", 1), "a か b,true,3,false | a old b");
    await raw("a old b", 2, 5); eq("...and one changed elsewhere", await done('e.setFromOutside("a XoldY b")', 0), "a XoldYか b,true,8,false");
    await raw("abc", 1); await ev(() => __e2.load("KEEP")); await pg.cdp("Input.insertText", { text: "か" }); await tick(); await keys("~x"); eq("...another text meanwhile", await ev(() => [__e2.value === __e2.ta.value, __e2.value.includes("KEEP"), __e2.value.includes("x"), __e2.value.includes("bc"), !!__e2.comp].join()), "true,true,true,false,false");
    await raw("abc", 1); eq("...the page shown meanwhile", await ev(async () => { __e2.setRaw(false); await new Promise((r) => setTimeout(r, 50)); return [__e2.value, __e2.c.innerText.trim()].join(); }), "akbc,akbc"); }
  // a file's text put back late: into its own link, wherever that is by then, or nowhere
  const late = (md, meanwhile) => ev(([md, meanwhile]) => { let back; const was = __e2.o.openFile; __e2.o.openFile = (id, el, b) => { if (el instanceof HTMLElement) back = b; }; __e2.load(md); __e2.c.querySelector(".me-file").click(); __e2.o.openFile = was; new Function("e", meanwhile)(__e2); back("ok"); back("twice"); return __e2.value; }, [md, meanwhile]);
  eq("late, another text", await late("see [x](attachment:x)", 'e.load("new important message")'), "new important message");
  eq("late, moved", await late("see [x](attachment:x)", 'e.edit("fix", (m) => { m.set(0); m.insert("Today "); })'), "Today see\n\n```\nok\n```\n\n");
  eq("late, changed", await late("[x](attachment:x) y", 'e.edit("fix", (m) => { m.T = m.T.replace("[x]", "[z]"); })'), "[z](attachment:x) y");
  eq("late, right before it", (await late("[x](attachment:x)", 'e.edit("fix", (m) => { m.T = "Today " + m.T; })')).includes("Today"), true);
  // ("Make it a file", and another text in the editor by the time the file is there: that one stays, though it reads the same)
  eq("made a file, another text here by then", await ev(async () => {
    const v = "```\nx\n```", out = [];
    for (const again of [false, true]) { __e2.load(v); const p = __e2.toFile(__e2.m.leaves[0], "x\n"); await new Promise((r) => setTimeout(r)); if (again) __e2.load(v); __go.shift().ok("[x](/x)"); await p; out.push(__e2.value); }
    return out.join("|");
  }), "[x](/x)|```\nx\n```");
  await over("‹keep› this"); eq("a file nobody takes", await ev(async () => { const was = __e2.o.addFile; __e2.o.addFile = undefined; await __e2.pasted({ files: [new File(["x"], "f")], getData: () => "" }); __e2.o.addFile = was; return __e2.value; }), "keep this");
  eq("alignment changed elsewhere", await ev(() => { __e2.load("| a | b |\n|:---|---|\n| c | d |"); __e2.setFromOutside("| a | b |\n|---:|---|\n| c | d |"); return [...__e2.c.querySelectorAll("th, td")].map((x) => x.style.textAlign || "-").join(); }), "right,-,right,-");
  await at("a¦ \u05d0\u05d1\u05d2"); const went = []; for (let i = 0; i < 5; i++) { await keys("ArrowRight"); went.push(await ev(() => __e2.m.f)); } eq("right, into Hebrew", went.join(), "2,3,4,5,5");
  await at("\u05d0\u05d1¦\u05d2 a"); await keys("ArrowLeft"); eq("left, in a Hebrew line", await ev(() => __e2.m.f), 3);
  // the source view's own caret and undo steps, and line ends
  await at("¦# abc"); await ev(() => __e2.setRaw(true)); await keys("Home", "ArrowRight", "~x", "Control+z", "~y"); eq("undo in the source", await ev(() => __e2.value), "#y abc");
  eq("source state", await ev(() => { __e2.ta.setSelectionRange(1, 1); __e2.ta.onkeyup(); const D = document.createElement("div"); document.body.append(D); const A = new __e2.constructor(D, { state: __e2.state() }), o = [A.m.a, A.m.f, !!A.ta].join(); A.destroy(); D.remove(); return o; }), "1,1,true");
  await ev(() => { __e2.load("a"); __e2.ta.focus(); __e2.ta.setSelectionRange(1, 1); }); await keys("~b"); await ev(() => __e2.replace(2, 2, "X")); await keys("Control+z"); eq("a replacement in the source is a step", await ev(() => __e2.value), "ab");
  eq("CRLF put in the source", await ev(() => { __e2.load("a\r\nb"); __e2.ta.setSelectionRange(3, 3); __e2.m.a = __e2.m.f = 3; __e2.insert("\r\nx"); return JSON.stringify([__e2.value, __e2.m.f, __e2.ta.selectionEnd]); }), JSON.stringify(["a\r\nb\r\nx", 5, 5])); await ev(() => __e2.setRaw(false));
  eq("CRLF after clearing", await ev(() => { __e2.load("a\r\nb"); __e2.clear(); const s = __e2.state(); __e2.undo(); const x = __e2.value; __e2.restore(s); __e2.undo(); return JSON.stringify([x, __e2.value]); }), JSON.stringify(["a\r\nb", "a\r\nb"]));
  eq("CR LF from outside", await ev(() => { __e2.load("a\nb"); __e2.setFromOutside("a\r\nX\nb"); const o = [__e2.m.T, __e2.value]; __e2.undo(); return JSON.stringify([...o, __e2.value]); }), JSON.stringify(["a\nX\nb", "a\r\nX\nb", "a\nb"]));
  eq("line ends come back", await ev(() => { __e2.load("a\r\nb"); __e2.value = "c\nd"; const x = __e2.value; __e2.undo(); const y = __e2.value; __e2.redo(); return JSON.stringify([x, y, __e2.value]); }), JSON.stringify(["c\nd", "a\r\nb", "c\nd"]));
  // the language field changes the first word of what the line says, and Escape nothing
  for (const [key, typed, want] of [["Escape", "zz", "```{r, echo=FALSE}"], ["Enter", null, "```{r, echo=FALSE}"], ["Enter", "py", "```py echo=FALSE}"]])
    { await ev(() => { __e2.load("```{r, echo=FALSE}\nx\n```"); __e2.focus(); __e2.c.querySelector(".me-lang").focus(); __e2.c.querySelector(".me-lang").select(); }); if (typed) await keys("~" + typed); await keys(key); await keys("~q"); eq("language, " + key + " " + typed, await ev(() => __e2.value), want + "\nqx\n```"); }
  // addresses: only those of the web and of mail are links, however they are written
  const links = await ev((ts) => ts.map((t) => { __e2.load(t); return __e2.c.querySelector("a")?.getAttribute("href") ?? "none"; }), ["[x](<java\tscript:alert(1)>)", "[x](\u0001javascript:alert(1))", "[x][r]\n\n[r]: \u0001javascript:alert(1)", "[x](JaVaScRiPt:alert(1))", "<javascript:alert(1)>", "[x](vbscript:a)", "[x](data:text/html,a)", "[x](https://a.b/c?d)", "[x](mailto:a@b.c)", "[x](#here)", "[x](a/b.md)"]);
  eq("addresses", links.join(" "), "none none none none none none none https://a.b/c?d mailto:a@b.c #here a/b.md");
  eq("a picture's odd name", await ev(() => { const was = __e2.o.file, asked = []; __e2.o.file = (n) => (asked.push(n), n === "a b.png" ? { url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", info: "" } : undefined); __e2.load("![p](attachment:100%.png) ![q](attachment:a%20b.png)"); __e2.o.file = was; return [asked.includes("100%.png"), [...__e2.c.querySelectorAll(".me-im")].map((x) => x.classList.contains("me-lost")).join()].join(); }), "true,true,false");
  // a picture of another site is fetched only when asked for, unless the page says otherwise
  const remote = await ev(async () => {
    const src = "https://user@pics.invalid/a.png", D = document.createElement("div"), o = [], q = (e) => [...e.c.querySelectorAll(".me-im img")].map((x) => x.getAttribute("src") ?? "none").join();
    document.body.append(D);
    const A = new __e2.constructor(D, { value: `![p](${src}) x ![q](plots/b.png) ![r](c.png)`, picture: (s) => (s === "plots/b.png" ? "data:image/gif;base64,R0lGODlhAQABAAAAACw=" : null) }), B = new __e2.constructor(D, { value: `![p](${src})`, remote: true });
    o.push(q(A), A.c.querySelector("button").textContent, A.c.querySelectorAll(".me-lost").length, q(B));
    A.c.querySelector("button").click(); o.push(q(A).split(",")[0], A.c.querySelectorAll("button").length);
    A.edit("type", (m) => { m.set(m.T.length); m.insert("z"); }); o.push(q(A).split(",")[0], A.value.endsWith("z"));
    A.destroy(); B.destroy(); D.remove(); return o.join("|"); });
  eq("a picture of another site", remote, "none,data:image/gif;base64,R0lGODlhAQABAAAAACw=,none|Show the picture from pics.invalid|1|https://user@pics.invalid/a.png|https://user@pics.invalid/a.png|0|https://user@pics.invalid/a.png|true");
  eq("link asked for, then gone", await ev(async () => { const D = document.createElement("div"); document.body.append(D); let go; const seen = [], A = new __e2.constructor(D, { value: "abc", ask: () => new Promise((ok) => (go = ok)), onChange: (t) => seen.push(t) }); A.m.a = 0; A.m.f = 3; A.askLink(); A.destroy(); go("https://x.y"); await new Promise((r) => setTimeout(r, 20)); D.remove(); return seen.length; }), 0);
  // formatted text from other pages: what is plain text there is plain text here
  const from = (h) => ev((h) => __me.editor.o.fromHtml(h), h);
  eq("written-out HTML", await from("<b>Use</b> &lt;b&gt; and &lt;img src=x&gt; &amp;lt; ~~no~~ a &lt; b, AT&amp;T x"), "**Use** \\<b> and \\<img src=x> \\&lt; \\~~no\\~~ a < b, AT&T x");
  // what was begun in one text isn't carried on in another
  await at("a¦"); await keys("Control+b", "~x "); await ev(() => { __e2.value = "0123456"; }); await keys("~y"); eq("bold begun before", await ev(() => __e2.value), "0123456y");
  await ev(() => { __e2.was0 = __e2.o.names; __e2.o.names = new Set(["sam"]); }); await at("¦"); await keys("~@sa"); eq("the menu", await ev(() => !!__e2.pop), true); await ev(() => { __e2.load("KEEP"); }); await keys("Enter"); eq("a name begun before", await ev(() => { __e2.o.names = __e2.was0; return __e2.value; }), "KEEP\n\n");
  for (const x of ["https:", "https://", "https:/x", "http:?"]) { await at("¦"); await keys("~![a](" + x + ")"); eq("a picture at " + x, await ev(() => __e2.value), `![a](${x})`); }
  eq("whose picture", await ev(() => { const o = [], was = __e2.o.picture; __e2.o.picture = (s) => { o.push("asked " + s); return null; };
    for (const s of ["https://good.example\n@other.example/a.png", "https:/\t/other.example/a", " https://o.example/a", "h\tttps://o.example/a", "//o.example/a", "https://", "a.png"]) { __e2.load(""); __e2.load(`<img src="${s}">`); const i = __e2.c.querySelector(".me-im"); if (i) o.push([i.querySelector("button")?.textContent ?? "-", i.querySelector("img").getAttribute("src")].join()); }
    __e2.o.picture = was; return JSON.stringify(o); }), JSON.stringify(["Show the picture from other.example,", "Show the picture from other.example,", "Show the picture from o.example,", "Show the picture from o.example,", "Show the picture from o.example,", "-,", "asked a.png", "-,"]));
  eq("a page that can't be read", await ev(async () => { __e2.load(""); await __e2.pasted({ files: [], getData: (t) => t === "text/html" ? "<form><input name=childNodes><input name=classList></form><b>x</b>" : t === "text/plain" ? "plain x" : "" }); return __e2.value; }), "plain x");
  eq("a file put back in the source", await ev(() => { let back; const was = __e2.o.openFile; __e2.o.openFile = (id, el, b) => { back = b; }; __e2.load("see [x](attachment:x) end"); __e2.c.querySelector(".me-file").click(); __e2.o.openFile = was; __e2.setRaw(true); back("# a\nx = a*b*c"); const v = __e2.value; __e2.setRaw(false); return v; }), "see\n\n```\n# a\nx = a*b*c\n```\n\nend");
  eq("the history of a long CRLF text", await ev(() => { const x = "ab\r\n".repeat(5e4); __e2.load(x); for (let i = 0; i < 20; i++) __e2.value = x + "c".repeat(i); const s = JSON.stringify(__e2.state()).length; __e2.undo(); return [s < 1.5 * JSON.stringify(x).length, __e2.value === x + "c".repeat(18)].join(); }), "true,true");
  await ev(() => { __e2.load("\u05d0\u05d1\u05d2"); __e2.focus(); __e2.go(1, 2); }); await keys("ArrowRight"); eq("right, from a selection in Hebrew", await ev(() => __e2.m.f), 1);
  eq("CRLF cleared again and again", await ev(() => { const o = []; __e2.load("a\r\nb"); for (const v of ["", "c", "d\r\ne", ""]) { __e2.value = v; __e2.undo(); o.push(__e2.value === "a\r\nb"); __e2.redo(); o.push(__e2.value === v); __e2.undo(); } __e2.clear(); __e2.undo(); __e2.clear(); return o.join() + "|" + __e2.value; }), "true,true,true,true,true,true,true,true|");
  await at("```\nx\n    ```¦\ny\n```"); await keys("Shift+Tab"); eq("a fence in code moved left", await ev(() => __e2.value), "````\nx\n```\ny\n````");
  await at("```py\n# ```¦\ny\n```"); await keys("Control+/"); eq("a fence in code uncommented", await ev(() => __e2.value), "````py\n```\ny\n````");
  eq("in two pieces", await from("<b>x</b> <i>&lt;</i><span>b&gt;</span> &amp;<span>lt;</span>"), "**x** <em>\\<</em>b> \\&lt;");
  for (const h of ["<b>Use</b> &lt;b&gt;bold&lt;/b&gt; &lt;img src=x&gt; &amp;lt; ~~no~~ [a](b) *c* `d`"]) eq("read back", await ev((h) => { __e2.load(__me.editor.o.fromHtml(h)); return __e2.c.querySelectorAll("img, a, code, del").length + __e2.m.plain(__e2.m.leaves[0]); }, h), "0Use <b>bold</b> <img src=x> &lt; ~~no~~ [a](b) *c* `d`");
  eq("brackets", await ev(() => { __e2.load(__me.editor.o.fromHtml('<b>x</b> [a] and \\\\[b\\\\] <a href="https://u.v">[c] d</a> <a href="https://u.v/[1]">https://u.v/[1]</a>')); return [__e2.c.querySelectorAll(".me-m").length, [...__e2.c.querySelectorAll("a")].map((x) => x.textContent).join("|"), __e2.m.plain(__e2.m.leaves[0])].join(";"); }), "0;[c] d|https://u.v/[1];x [a] and \\\\[b\\\\] [c] d https://u.v/[1]");
  for (const [h, want] of [
    ["<p># Section <b>one</b></p>", "\\# Section **one**"], ["<p>- <b>a</b><br>+ b<br>1. c<br>2) d<br>&gt; e<br>---<br>f - g # h 3. i</p>", "\\- **a**\\\n\\+ b\\\n1\\. c\\\n2\\) d\\\n\\> e\\\n\\---\\\nf - g # h 3. i"],
    ["<ul><li># a</li><li><b>b</b></li></ul>", "- \\# a\n- **b**"], ["<b style='font-weight:normal'><ul><li>x</li></ul><p>y <i>z</i></p></b>", "- x\n\ny *z*"],
    ["<p><b>one</b><b>two</b></p>", "**onetwo**"], ["<b><i>a</i></b><b><i>b</i></b>", "***ab***"], ["<b>a</b><i>b</i> c", "<strong>a</strong><em>b</em> c"], ["<b>(a)</b>b", "<strong>(a)</strong>b"], ["a<i>b</i>c", "a*b*c"], ["<s>~10</s>", "<del>~10</del>"], ["<span class=katex><annotation>a \\ </annotation></span> then <span class=katex><annotation>b \\ \\ </annotation></span> <span class=katex><annotation>\\ </annotation></span>c", "$a$ then $b$ c"], ["<span class=katex><annotation>\\$5 + \\$3 = \\$8</annotation></span>", "$\\$5 + \\$3 = \\$8$"], ["<span class=katex><annotation>a % first $ term\n + b\\\\\nc 5\\% d</annotation></span>", "$a + b\\\\ c 5\\% d$"], ["<span class=katex><annotation>x$\n\n# y$z</annotation></span>", "$x # y z$"], ["<span class=katex><annotation>a % b&#8232;c\n+ d</annotation></span>", "$a + d$"], ["<span class=katex><annotation>a\\ </annotation></span> b", "$a$ b"], ["<span class=katex><annotation>a\\\\</annotation></span>", "$a\\\\$"], ["Party <b>now 🎉</b>today", "Party <strong>now 🎉</strong>today"], ["🎉<b>(a)</b> b", "🎉**(a)** b"], ["word<b>- x</b>", "word<strong>- x</strong>"], ["word<b>&gt; 5</b> end", "word<strong>> 5</strong> end"], ["<b>a <strong>b</strong> <i>c</i></b>", "**a b *c***"], ["x <del>a</del>, <b>`</b>", "x ~~a~~, **\\`**"],
    ["<pre>a  \nb  \n\n\nc\\\n\nd</pre>", "```\na  \nb  \n\n\nc\\\n\nd\n```"], ["<b style='font-weight:normal'><span>q</span><pre>a \n\n\n\nb</pre></b>", "q\n\n```\na \n\n\n\nb\n```"], ["<b>a\ufdd3\ufdd0</b> <code>\ufdd1c</code>", "**a** `c`"],
  ]) eq("from " + h, await from(h), want);
  for (const h of ["<b>one</b><i>two</i>three", "<b>(a)</b>b <i>x</i><b>y</b>", "<i>a<b>b</b></i><b>c</b> # d", "<p># x</p><p>1. y <b>z</b></p>"]) eq("shown as " + h, await ev((h) => { __e2.load(__me.editor.o.fromHtml(h)); return __e2.m.leaves.map((L) => L.type + ":" + __e2.m.plain(L)).join("|"); }, h), await ev((h) => { const d = document.createElement("div"); d.innerHTML = h; return [...(d.querySelector("p") ? d.children : [d])].map((x) => "p:" + x.textContent).join("|"); }, h));
  eq("tables in tables", await ev(() => { let h = "deep"; for (let i = 0; i < 25; i++) h = `<table><tr><td>${h}</td><td>b|c</td></tr></table>`; const t0 = performance.now(), md = __me.editor.o.fromHtml(h); return [md.split("deep").length - 1, md.split("\n").length, performance.now() - t0 < 2000].join(); }), "1,2,true");
  // long and odd: not slower than its length asks for
  eq("long and odd", await ev(async () => {
    const slow = [], N = 1e5, time = async (n, f) => { const t0 = performance.now(); await f(); const d = performance.now() - t0; if (d > 6000) slow.push(n + " " + Math.round(d)); };
    for (const u of ["\n", " ", "\u00a0", "a) ", "= ", "```a\n", "\\[a\n"]) { await time("pasted " + JSON.stringify(u), () => { __e2.load("a"); return __e2.pasted({ files: [], getData: (k) => (k === "text/plain" ? "A" + u.repeat(N / u.length) + "x\nb" : "") }); }); }
    for (const u of ["\n", "\u00a0", "<br>", "<i> </i>"]) await time("formatted " + u, () => __me.editor.o.fromHtml("<b>a" + u.repeat(N / 4) + "b</b><table><tr><td>a" + u.repeat(N / 4) + "b</td></tr></table>"));
    await time("a formula of comments", () => __me.editor.o.fromHtml("<span class=katex><annotation>" + "%".repeat(N) + "&#13;x</annotation></span>"));
    __e2.load("x"); return slow.join(); }), "");
  await ev(() => { __e2.load("abc"); __e2.setRaw(true); __e2.ta.focus(); __e2.ta.setSelectionRange(1, 1); __e2.ta.onkeyup(); globalThis.__s = __e2.state(); }); await keys("~x"); await ev(() => __e2.restore(__s)); await keys("~y"); eq("the source restored where one types", await ev(() => __e2.value), "aybc"); await ev(() => __e2.setRaw(false));
  // a picture's file read later
  await ev(() => { globalThis.__p = [__e2.o.picture, null]; __e2.o.picture = () => __p[1]; }); await at("a¦ ![x](/f/x.png) b"); await keys("~c"); const pics = () => ev(() => [...__e2.c.querySelectorAll("img")].map((x) => x.getAttribute("src") ?? "-").join()), before = await pics();
  await ev(() => { __p[1] = "data:image/gif;base64,R0lGODlhAQABAAAAACw="; __e2.refresh(); }); eq("a picture read later", [before, await pics()].join("|"), "-|data:image/gif;base64,R0lGODlhAQABAAAAACw="); await keys("~d", "Control+z"); eq("…the caret and undo as they were", await v2(), "a¦ ![x](/f/x.png) b"); await ev(() => { __e2.o.picture = __p[0]; });
  await ev(() => { globalThis.__p = [__e2.o.picture]; __e2.o.picture = () => null; __e2.load("![a](img.png)"); __e2.setRaw(true); __e2.o.picture = () => "data:image/gif;base64,R0lGODlhAQABAAAAACw="; __e2.refresh(); __e2.setRaw(false); }); eq("a picture read while the source is shown", (await pics()).slice(0, 5), "data:"); await ev(() => { __e2.o.picture = __p[0]; });
  await ev(() => { __e2.load("abcd"); __e2.setRaw(true); __e2.ta.focus(); __e2.ta.setSelectionRange(1, 3, "backward"); __e2.ta.onkeyup(); __e2.restore(__e2.state()); }); await keys("Shift+ArrowLeft", "~z"); eq("a selection made backwards, restored in the source", await ev(() => __e2.value), "zd"); await ev(() => __e2.setRaw(false));
  // changes from outside: the caret stays at its text, the page isn't told, and each is a step to undo
  const out = (v) => ev((v) => { let told = 0; const was = __e2.o.onChange; __e2.o.onChange = () => told++; __e2.setFromOutside(v); __e2.o.onChange = was; return told; }, v);
  await at("one two¦ three"); await keys("~X"); eq("outside: not told", await out("ONE and twoX three"), 0); eq("outside, before", await v2(), "ONE and twoX¦ three"); await out("ONE and twoX three\n\n- end"); await keys("~Y"); eq("outside, after", await v2(), "ONE and twoXY¦ three\n\n- end");
  await keys("Control+z", "Control+z", "Control+z"); eq("undone, step by step", (await v2()).replace("¦", ""), "one twoX three"); await keys("Control+y", "Control+y", "Control+y"); eq("redo", (await v2()).replace("¦", ""), "ONE and twoXY three\n\n- end");
  await over("hello ‹world›"); await out("hello big world"); await keys("~x"); eq("put right before what is selected", await v2(), "hello big x¦");
  eq("outside, in the source", await ev(() => { __e2.load("a\r\nb\r\nc"); __e2.setRaw(true); __e2.m.a = __e2.m.f = 3; __e2.setFromOutside("Xa\r\nb\r\nc"); const o = JSON.stringify([__e2.value, __e2.ta.value, __e2.m.f]); __e2.setRaw(false); return o; }), JSON.stringify(["Xa\r\nb\r\nc", "Xa\nb\nc", 4]));
  // on a board zoomed by 2 and by 1/2: the line between blocks, a formula's preview
  for (const z of [2, 0.5]) { await ev((z) => { const p = __e2.el.parentNode; p.style.cssText = `position:absolute;left:60px;top:90px;width:300px;transform-origin:0 0;transform:scale(${z});z-index:9;background:#fff`; }, z);
    await at("\`\`\`\na¦\n\`\`\`\n\n$$\nx\n$$"); await keys("ArrowDown"); eq("line, zoom " + z, await ev((z) => { const g = __e2.gap.getBoundingClientRect(), b = __e2.m.slot?.n.view.el.getBoundingClientRect(); return b ? Math.abs(g.left - b.left) < 2 && Math.abs(g.width - b.width) < 2 && g.top > b.bottom - 2 * z - 1 && g.top < b.bottom + 14 * z : "no slot"; }, z), true);
    await at("a $x¦^2$ b"); eq("preview, zoom " + z, await ev(() => { const p = __e2.el.querySelector(".me-pva > .me-pv")?.getBoundingClientRect(), s = __e2.el.querySelector(".me-src")?.getBoundingClientRect(); return p && s ? Math.abs(p.left - s.left) < 3 && (Math.abs(p.top - s.bottom) < 9 || Math.abs(p.bottom - s.top) < 9) : "none"; }), true); }

  await ev(() => { __e2.destroy(); __e2.destroy(); }); await pg.mouse.click(400, 300); eq("gone", await ev(() => __e2.el.isConnected), false);
}
await close();
rmSync(dir, { recursive: true, force: true });
if (errs.length) { bad++; console.log("page errors:", [...new Set(errs)].slice(0, 5).join("\n---\n")); }
console.log(`${ok}/${ok + bad} checks passed`);
process.exit(bad ? 1 : 0);
