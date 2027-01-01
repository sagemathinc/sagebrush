// ci: web-browser/board-b order=101
// A board's note written in the new Markdown editor (web/mdedit, inplace.ts), an option (?editor=new): its file is fetched
// only when a note is first written in, and takes over the text, the caret and the focus from the blocks; opening and
// leaving changes nothing; a visit is one undo step; the note's keys, its menu, a drag over its text and a zoomed board work
// as with the blocks. Without the option nothing changes. Serve web/dist first (python3 web/serve.py 8765), then
//   CHROME=google-chrome bun web/board/test-md-notes.mjs
import { openPage } from "../mdedit/test-browser.mjs";

const url = (process.env.SB_URL ?? "http://127.0.0.1:8765/") + "board/";
const { pg, errs, close } = await openPage(url + "?editor=new");
let n = 0, bad = 0;
const eq = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); } };
const ev = pg.evaluate, sleep = pg.waitForTimeout, press = async (...ks) => { for (const k of ks) await (k[0] === "~" ? pg.keyboard.type(k.slice(1)) : pg.keyboard.press(k)); };
const MD = "Some *text* with $x^2$\nand more.\n\n* one\n* two\n\n## Head\n\nlast";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const DOC = { sagebrush_board: 1, title: "Notes", nodes: [
  { id: "a", title: "Alpha", text: MD, x: 0, y: 0, w: 320 },
  { id: "b", text: "plain", x: 420, y: 0, w: 260 },
  { id: "g", kind: "group", title: "Group", text: "of *notes* here", children: [{ id: "m", title: "Member", text: "inside" }], x: 420, y: 160 },
], edges: [] };
const load = async (doc = DOC) => { await ev((d) => sagebrush.board.load(d).then(() => 1), doc); await pg.waitForFunction((t) => sagebrush.board.snapshot().doc?.title === t && !!window.board?.item("a"), doc.title); await ev(() => { sagebrush.board.editing(true); return 1; }); await sleep(150); };
const go = async (q) => { await pg.cdp("Page.navigate", { url: url + q }); await pg.waitForFunction((q) => location.search === q && window.sagebrush?.board?.snapshot().items.length > 0, q); };
const node = (id) => ev((id) => sagebrush.board.snapshot().doc.nodes.find((x) => x.id === id), id);
const at = (sel) => ev((sel) => { const e = [...document.querySelectorAll(sel)].at(-1), r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
// (the words of an item as shown, once they are: where)
const word = (text, scope = ".board-note") => pg.waitForFunction(([text, scope]) => {
  for (const it of document.querySelectorAll(scope)) { const w = document.createTreeWalker(it, 4); while (w.nextNode()) { const i = w.currentNode.data.indexOf(text); if (i >= 0 && w.currentNode.parentElement.checkVisibility()) { const r = document.createRange(); r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + text.length); const b = r.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; } } }
  return null;
}, [text, scope]);
const twice = async (p) => pg.mouse.click(p.x + p.w / 2, p.y + p.h / 2, { clickCount: 2 });
const state = () => ev(() => { const e = document.querySelector(".board-editing"), a = document.activeElement; return { on: window.board.editing, me: !!e?.querySelector(".me"), mb: !!e?.querySelector(".mb"), focus: !!a?.closest?.(".board-editing .me") }; });
const inNew = () => pg.waitForFunction(() => !!document.querySelector(".board-editing .me")), left = () => pg.waitForFunction(() => !window.board.editing);
const outside = async () => { await pg.mouse.click(1150, 700); await left(); await sleep(50); };
const fetched = () => ev(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("sagebrush-mdeditor.js")).length);
const near = (a, b, d = 1.5) => !!a && !!b && Math.abs(a.x - b.x) <= d && Math.abs(a.y - b.y) <= d;
try {
  await pg.waitForFunction(() => window.sagebrush?.board?.snapshot().items.length > 0);
  await load();
  eq("not fetched with the page, nor by Edit", await fetched(), 0);
  // opened where it was double-clicked; its text stays where it was; left unchanged
  await pg.waitForFunction(() => !!document.querySelector(".board-note .katex"));
  // (the math's letters there: the words after a formula move as they come)
  await ev(() => document.fonts.ready.then(() => 1));
  const words = ["and more", "one", "Head", "last"], was = []; for (const w of words) was.push(await word(w));
  await twice(was[3]); await inNew(); await sleep(150);
  eq("fetched once", await fetched(), 1);
  eq("written in the new editor", await state(), { on: "a", me: true, mb: false, focus: true });
  for (let i = 0; i < words.length; i++) { const now = await word(words[i], ".board-editing"); eq(`"${words[i]}" stays where it was`, near(now, was[i]) || [now, was[i]], true); }
  eq("its math is typeset", await ev(() => !!document.querySelector(".board-editing .me .katex")), true);
  await outside();
  eq("left: the text as it was", (await node("a")).text, MD);
  // typing, bold by the key, then a press outside: kept, one undo step
  await twice(await word("last")); await inNew(); await press("Control+End", "~ and ", "Control+b", "~bold", "Control+b"); await sleep(50);
  for (let i = 0; i < 100 && (await node("a")).text === MD; i++) await sleep(50);
  eq("kept a moment later, and still being written", [(await node("a")).text, (await state()).on], [MD + " and **bold**", "a"]);
  await outside();
  eq("kept", (await node("a")).text, MD + " and **bold**");
  await press("Control+z"); await sleep(150);
  eq("one undo takes the visit back", (await node("a")).text, MD);
  // math typed is typeset; Escape keeps, once
  await twice(await word("plain")); await inNew(); await press("Control+End", "~ $y_1$ x"); await sleep(400);
  eq("math as it is typed", await ev(() => !!document.querySelector(".board-editing .me .katex")), true);
  await press("Escape"); await left(); eq("Escape keeps", (await node("b")).text, "plain $y_1$ x");
  // the menu: one button; choosing in it stays in the note, Escape closes it alone
  await twice(await word("plain")); await inNew(); await press("Control+a");
  await pg.click(".board-editing .me-more"); await sleep(50);
  eq("the menu", await ev(() => [document.querySelectorAll(".me-menu").length, window.board.editing]), [1, "b"]);
  await press("Escape"); await sleep(50);
  eq("Escape: the menu only", await ev(() => [document.querySelectorAll(".me-menu").length, window.board.editing]), [0, "b"]);
  await pg.click(".board-editing .me-more"); await pg.click(".me-menu [data-k=h2]"); await sleep(50);
  eq("a heading by the menu, still written in", await state(), { on: "b", me: true, mb: false, focus: true });
  await press("Control+Shift+m"); await sleep(80);
  const src = await ev(() => { const t = document.querySelector(".board-editing .me-rawt"); return [t.value, t.getBoundingClientRect().height >= 15]; });
  eq("its source", src, ["## plain $y_1$ x", true]);
  await press("Control+End", "~!"); await outside();
  eq("written in the source, kept", (await node("b")).text, "## plain $y_1$ x!");
  // (the next note is written in its source too; one click, and it's as it looks, no less high)
  const high = () => ev(() => { const e = document.querySelector(".board-editing"); return [!!e.querySelector(".me-rawt"), e.getBoundingClientRect().height, e.contains(document.activeElement)]; });
  await twice(await word("plain")); await inNew(); await sleep(100); const h0 = await high(); await ev(() => document.querySelector(".board-editing .me-plain").click()); await sleep(100); const h1 = await high();
  eq("the source is kept for the next note, and one click shows it as it looks, as high", [h0[0], h0[2], h1[0], h1[2], Math.abs(h1[1] - h0[1]) < 1], [true, true, false, true, true]);
  await press("Escape"); await left();
  // the keys pressed with the focus in the menu or the colors aren't the board's: it has an earlier step to undo, and the note selected
  const doc = () => ev(() => JSON.stringify(sagebrush.board.snapshot().doc)), inMenu = () => ev(() => !!document.activeElement.closest(".me-menu, .me-colors")), kept = await doc();
  await twice(await word("plain")); await inNew(); await sleep(800); // (for a moment after a note is opened, a click gives it the focus back)
  await ev(() => document.querySelector(".board-editing .me-more").focus()); await press("Enter"); await sleep(30);
  const m0 = await inMenu(); await press("Control+z", "Control+y", "Delete", "Backspace", "Control+d", "Control+a", "b", "o"); await sleep(80);
  eq("keys in the menu: the board as it was, the note still written in", [m0, await doc() === kept, (await state()).on], [true, true, "b"]);
  for (let i = 0; i < 30 && await ev(() => document.activeElement.dataset.k !== "color"); i++) await press("ArrowDown");
  await press("Enter"); await sleep(30); const c0 = await ev(() => document.activeElement.className);
  await press("Delete", "Backspace", "Control+z", "Control+d", "Control+a", "b", "o"); await sleep(80);
  eq("...in the colors", [c0.includes("me-sw"), await doc() === kept, (await state()).on], [true, true, "b"]);
  await press("Escape", "Escape"); await left(); eq("...and left as it was", await doc() === kept, true);
  // Find marks what is shown, not the text being written
  await twice(await word("plain")); await inNew(); const found = await ev(async () => { const q = document.querySelector("[data-sbb=findq]"); q.value = "plain"; q.dispatchEvent(new Event("input")); await new Promise((r) => setTimeout(r, 100)); const h = CSS.highlights.get("sb-find"), n = h ? [...h].filter((r) => r.startContainer.parentElement.closest(".me")).length : 0; q.value = ""; q.dispatchEvent(new Event("input")); return n; });
  eq("Find marks nothing in it", found, 0); if ((await state()).on) { await ev(() => document.querySelector(".board-editing .me-c").focus()); await press("Escape"); await left(); }
  // a drag over the text selects, the note stays; Ctrl+Enter leaves; Alt+Enter goes on in another
  await twice(await word("last")); await inNew(); const w = await word("and more", ".board-editing"), x0 = (await node("a")).x;
  await pg.mouse.move(w.x + 1, w.y + w.h / 2); await pg.mouse.down(); await pg.mouse.move(w.x + w.w - 1, w.y + w.h / 2, { steps: 5 }); await pg.mouse.up();
  eq("a drag selects", (await ev(() => getSelection().toString())).length >= 6, true); eq("...and moves nothing", (await node("a")).x, x0);
  await press("ArrowRight", "Delete", "Control+z", "Control+Enter"); await left();
  eq("the keys are the text's: undone there, nothing changed", (await node("a")).text, MD);
  const k = await ev(() => sagebrush.board.snapshot().doc.nodes.length);
  await twice(await word("last")); await inNew(); await press("Alt+Enter"); await sleep(300);
  eq("Alt+Enter: another note, written in", [await ev(() => sagebrush.board.snapshot().doc.nodes.length), (await state()).on !== "a"], [k + 1, true]);
  await press("~New", "Enter", "~words"); await sleep(50); eq("Enter in its title: its text", (await state()).focus, true); await press("Escape"); await left();
  eq("the new note", await ev(() => { const x = sagebrush.board.snapshot().doc.nodes.find((x) => x.title === "New"); return [x?.title, x?.text]; }), ["New", "words"]);
  // a zoomed board; a group's text
  await load({ ...DOC, title: "Zoomed" }); await ev(() => { const b = window.board; b.setCamera({ z: 1.6, x: -60, y: -90 }); b.render(); return 1; }); await sleep(300);
  const z = await word("last"); await twice(z); await inNew(); await sleep(100);
  eq("zoomed in: where it was", near(await word("last", ".board-editing"), z, 2.5) || [await word("last", ".board-editing"), z], true);
  await press("Control+End", "~Z"); await outside(); eq("...and kept", (await node("a")).text, MD + "Z");
  await load({ ...DOC, title: "Group" }); await twice(await word("notes", ".board-group")); await inNew(); await press("Control+End", "~!"); await outside();
  eq("a group's text", (await node("g")).text, "of *notes* here!");
  // pictures: a data: one shown, another site's only when asked for, as in the shown note
  await load({ ...DOC, title: "Pictures", nodes: [{ id: "a", text: `here ![](${PNG}) and ![](https://picture.invalid/a.png) end`, x: 0, y: 0, w: 320 }] });
  await twice(await word("here")); await inNew(); await sleep(100);
  eq("its pictures", await ev(() => [[...document.querySelectorAll(".board-editing .me img")].filter((i) => i.getAttribute("src")).map((i) => i.src.slice(0, 15)), document.querySelectorAll(".board-editing .me-held button").length]), [["data:image/png;"], 1]);
  await press("Escape"); await left();
  // a picture pasted, wherever the caret is in the note: the note's picture, its text as it was; more of them, one where it
  // has one and one in a group: beside it, still written in; one still being read as the note is left; what is no picture: said
  const nodes = () => ev(() => sagebrush.board.snapshot().doc.nodes);
  const paste = (n = 1, type = "image/png", times = 1) => ev(async ([n, type, times]) => { const dt = new DataTransfer(); for (let i = 0; i < n; i++) { const c = document.createElement("canvas"); c.width = 30; c.height = 20 + i; c.getContext("2d").fillRect(0, 0, 9, 9); const b = await new Promise((r) => c.toBlob(r)); dt.items.add(new File([type === b.type ? b : "words"], "image.png", { type })); }
    while (times--) document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, [n, type, times]);
  const pic = () => pg.waitForFunction(() => document.querySelector(".board-editing .be-pic img")?.naturalWidth === 30).then(() => true, () => false);
  await load({ ...DOC, title: "Pasted" }); await twice(await word("plain")); await inNew(); await press("Control+End"); await paste();
  eq("a picture pasted in a note: shown in it, still written in", [await pic(), await state()], [true, { on: "b", me: true, mb: false, focus: true }]);
  await press("~ words"); await paste(2); await pg.waitForFunction(() => sagebrush.board.snapshot().doc.nodes.length === 5); await press("~!"); await press("Escape"); await left();
  let ns = await nodes(), b = ns.find((x) => x.id === "b"), more = ns.filter((x) => !["a", "b", "g"].includes(x.id));
  eq("...kept with its text; two more are beside it", [b.text, !!b.image, more.map((x) => !!x.image && x.x >= b.x + b.w)], ["plain words!", true, [true, true]]);
  await load({ ...DOC, title: "Pasted in its source" }); await twice(await word("plain")); await inNew(); await press("Control+Shift+m"); await paste(); eq("...in its source", await pic(), true); await press("Control+Shift+m", "Escape"); await left();
  await load({ ...DOC, title: "Pasted and left" }); await twice(await word("plain")); await inNew(); await paste(); await press("Escape"); await left();
  eq("...and left at once", await pg.waitForFunction(() => !!sagebrush.board.snapshot().doc.nodes.find((x) => x.id === "b").image).then(() => true, () => false), true);
  await load({ ...DOC, title: "Pasted in a group" }); await twice(await word("notes", ".board-group")); await inNew(); await paste(); await pg.waitForFunction(() => sagebrush.board.snapshot().doc.nodes.length === 4);
  await press("Escape"); await left(); ns = await nodes(); eq("...in a group: beside it", [ns.find((x) => x.id === "g").text, !!ns.at(-1).image], ["of *notes* here", true]);
  // ...another page, or another board, asked for while it's being read: it's in the note it was pasted in, never one of the
  // same id there; the same for those that go beside it; and the page's deleting waits for it too
  const slowly = (on) => ev((on) => { window.__cib ??= window.createImageBitmap; window.createImageBitmap = on ? async (...a) => { await new Promise((r) => setTimeout(r, 400)); return window.__cib(...a); } : window.__cib; }, on);
  const two = (title) => ({ sagebrush_board: 1, title, pages: ["One", "Two"].map((t) => ({ title: t, nodes: [{ id: "a", text: `on page ${t}`, x: 0, y: 0, w: 260 }] })) });
  const pages = () => ev(() => sagebrush.board.snapshot().doc.pages.map((p) => p.nodes.map((x) => [x.text ?? "", !!x.image])));
  await slowly(true);
  await load(two("Pasted, then the next page")); await twice(await word("page One")); await inNew(); await press("Control+End", "~!"); await paste(3);
  const nx = await ev(() => document.querySelector("[data-sbb=pgnext]").getBoundingClientRect().toJSON()); await pg.mouse.click(nx.x + nx.width / 2, nx.y + nx.height / 2); await word("page Two"); await left(); await sleep(600);
  eq("...and the next page shown at once", await pages(), [[["on page One!", true], ["", true], ["", true]], [["on page Two", false]]]);
  await load(two("Pasted, then another board")); await twice(await word("page Two")); await inNew(); await paste(2); await load(two("The other board")); await sleep(900);
  eq("...another board loaded: none of it there", await pages(), [[["on page One", false]], [["on page Two", false]]]);
  const gone = () => ev(() => /The picture wasn't added/.test(document.querySelector("[data-sbb=caption]")?.textContent ?? document.body.innerText));
  eq("...which is said", await gone(), true);
  // ...the note itself deleted meanwhile: said too, and put nowhere else
  await load({ ...two("Pasted, then its note deleted"), pages: [{ title: "One", nodes: [{ id: "a", text: "on page One", x: 0, y: 0, w: 260 }, { id: "z", text: "stays", x: 0, y: 200, w: 260 }] }] });
  eq("...(nothing said yet)", await gone(), false);
  await twice(await word("page One")); await inNew(); await paste(); await press("Escape"); await left(); await press("Delete");
  eq("...its note deleted: said", await pg.waitForFunction(() => /The picture wasn't added/.test(document.querySelector("[data-sbb=caption]")?.textContent ?? document.body.innerText), { timeout: 5000 }).then(() => true, () => false), true);
  eq("...and nothing of it on the board", await ev(() => sagebrush.board.snapshot().doc.pages[0].nodes.map((x) => [x.id, !!x.image])), [["z", false]]);
  // ...a second one pasted while the first is read, and one that comes when the note has got another meanwhile: beside it, none lost
  const both = async () => { const ns = await nodes(), b = ns.find((x) => x.id === "b"); return [!!b.image, ns.filter((x) => !["a", "b", "g"].includes(x.id)).map((x) => !!x.image)]; };
  await load({ ...DOC, title: "One after the other" }); await twice(await word("plain")); await inNew(); await paste(1, "image/png", 2); await sleep(900); await press("Escape"); await left();
  eq("...a second while the first is read: both", await both(), [true, [true]]);
  await load({ ...DOC, title: "Left, then another" }); await twice(await word("plain")); await inNew(); await paste(); await press("Escape"); await left();
  await slowly(false); await twice(await word("plain")); await inNew(); await paste(); await pic(); await press("Escape"); await left(); await sleep(700);
  eq("...it has another by the time the first comes: both", await both(), [true, [true]]);
  // ...and one that comes when the note is open again: into it, beside one pasted there first
  await slowly(true);
  await load({ ...DOC, title: "Left, then open again" }); await twice(await word("plain")); await inNew(); await paste(); await press("Escape"); await left(); await twice(await word("plain")); await inNew();
  eq("...its note open again: shown there", await pic(), true); await press("Control+End", "~!", "Escape"); await left(); ns = await nodes(); b = ns.find((x) => x.id === "b");
  eq("...and kept, with what's written", [b.text, !!b.image, ns.length], ["plain!", true, 3]);
  await load({ ...DOC, title: "Open again, with another" }); await twice(await word("plain")); await inNew(); await paste(); await press("Escape"); await left();
  await slowly(false); await twice(await word("plain")); await inNew(); await paste(); await pic(); await pg.waitForFunction(() => sagebrush.board.snapshot().doc.nodes.length === 4).catch(() => {}); await press("Escape"); await left();
  eq("...open again with another picture: both", await both(), [true, [true]]);
  // the page left while an input method is at work in a note (by a button, no click in the page): what it has so far is in it
  for (const src of [false, true]) {
    await load(two("Composing" + (src ? " in the source" : ""))); await twice(await word("page One")); await inNew(); if (src) await press("Control+Shift+m"); await press("Control+End");
    await pg.cdp("Input.imeSetComposition", { text: "か", selectionStart: 1, selectionEnd: 1 }); await sleep(50); await ev(() => document.querySelector("[data-sbb=pgnext]").click()); await word("page Two"); await left(); await sleep(100);
    eq("composing" + (src ? " in its source" : "") + ", and the page is left: kept", await pages(), [[["on page Oneか", false]], [["on page Two", false]]]); if (src) await ev(() => localStorage.removeItem("sagebrush-md-source"));
  }
  await load({ ...DOC, title: "Not a picture" }); await twice(await word("plain")); await inNew(); await paste(1, "application/pdf");
  eq("...what is no picture: said", await pg.waitForFunction(() => /Only PNG/.test(document.querySelector("[data-sbb=caption]")?.textContent ?? document.body.innerText)).then(() => true, () => false), true); await press("Escape"); await left();
  // the caret at the letter that was double-clicked, though the editor lays code, formulas and quotes out otherwise
  let k0 = 0; const one = (text, more = {}) => load({ ...DOC, title: "One " + ++k0, nodes: [{ id: "a", text, x: 0, y: 0, w: 320, ...more }] });
  for (const before of ["~~~\nabc\n~~~", "$$\nx^2 + \\frac{1}{2}\n$$", "> quoted\n\n> more", "a [link](https://e.invalid) **b** &amp; `c`\n\n| a | b |\n|--|--|\n| c | d |", "# Big\n\n- [ ] do\n- x\n\n<b>raw</b>\n\n---"]) {
    await one(before + "\n\nlast"); if (before[0] === "$") await pg.waitForFunction(() => !!document.querySelector(".board-note .katex")); await twice(await word("last")); await inNew(); await sleep(60); await press("~X", "Escape"); await left();
    const t = (await node("a")).text; eq("clicked in the middle of the last word, under " + JSON.stringify(before.slice(0, 12)), t, before + "\n\nlaXst");
  }
  await one("~~~\nabc def\n~~~\n\nlast"); await twice(await word("abc")); await inNew(); await press("~X"); await sleep(30); eq("...in the code", /a[X]?b?X?c def/.test(await ev(() => document.querySelector(".board-editing .me pre").textContent)), true); await press("Escape"); await left();
  // ...and at a word's edges, before and after a space, at a line's end: on the side of the space that was clicked
  const at = async (w, side) => { const q = await word(w); await pg.mouse.click(side < 0 ? q.x + 0.6 : q.x + q.w - 0.6 + (side > 1 ? 1.4 : 0), q.y + q.h / 2, { clickCount: 2 }); await inNew(); await sleep(60); };
  const S = "Buy apple today", cases = [[S, "Buy", -1, "XBuy apple today"], [S, "Buy", 1, "BuyX apple today"], [S, "apple", -1, "Buy Xapple today"], [S, "apple", 1, "Buy appleX today"], [S, "today", -1, "Buy apple Xtoday"], [S, "today", 1, "Buy apple todayX"],
    ["one two\nthree four", "two", 1, "one twoX\nthree four"], ["one two\nthree four", "three", -1, "one two\nXthree four"], ["~~~\nabc\n~~~\n\n" + S, "apple", 1, "~~~\nabc\n~~~\n\nBuy appleX today"], ["~~~\nabc\n~~~\n\n" + S, "today", -1, "~~~\nabc\n~~~\n\nBuy apple Xtoday"],
    ["- Buy apple\n- today now", "apple", 1, "- Buy appleX\n- today now"], ["Buy **apple** today", "apple", 2, /^Buy \*\*apple(X\*\*|\*\*X) today$/], ["Buy **apple** today", "today", -1, "Buy **apple** Xtoday"], ["Buy **apple** today", "Buy", 1, "BuyX **apple** today"],
    ["~~~\nabc\n~~~\n\n**red** **blue**", "red", 2, /\*\*red(X\*\*|\*\*X) \*\*blue\*\*$/], ["~~~\nabc\n~~~\n\n**red** **blue**", "blue", -1, /\*\*red\*\* (X\*\*|\*\*X)blue\*\*$/]];
  for (const [text, w, side, want] of cases) {
    await one(text); await at(w, side); await press("~X", "Escape"); await left(); const t = (await node("a")).text;
    eq(`clicked at the ${side < 0 ? "start" : "end"} of ${JSON.stringify(w)} in ${JSON.stringify(text)}`, want instanceof RegExp ? want.test(t) || t : t, want instanceof RegExp ? true : want);
  }
  await one("Buy apples today"); await at("apples", 1); await press("Backspace", "Escape"); await left(); eq("Backspace at a word's end takes its last letter", (await node("a")).text, S);
  await one(S); await ev(() => { const b = window.board; b.setCamera({ z: 1.5, x: -60, y: -90 }); b.render(); return 1; }); await sleep(300); await at("apple", 1); await press("~s", "Escape"); await left(); eq("a word's end on a zoomed board", (await node("a")).text, "Buy apples today");
  // the source view: one text, its colored copy exactly under it
  await one("simple\n\n" + "some words ".repeat(12)); await twice(await word("simple")); await inNew(); await press("Control+Shift+m"); await sleep(80);
  eq("its source: one readable text, the caret at it", await ev(() => { const t = document.querySelector(".board-editing .me-rawt"), l = document.querySelector(".board-editing .me-rawh"), a = getComputedStyle(t), b = getComputedStyle(l), p = t.getBoundingClientRect(), q = l.getBoundingClientRect();
    return [a.color, a.caretColor !== "rgba(0, 0, 0, 0)", b.color !== "rgba(0, 0, 0, 0)", ["fontFamily", "fontSize", "lineHeight", "paddingTop", "paddingLeft", "marginTop", "letterSpacing", "whiteSpace", "overflowWrap", "tabSize"].filter((k) => a[k] !== b[k]), Math.abs(p.left - q.left) + Math.abs(p.top - q.top) + Math.abs(p.width - q.width) < 1, t.scrollHeight <= q.height + 1]; }), ["rgba(0, 0, 0, 0)", true, true, [], true, true]);
  // Escape with the focus in its small button: the menu if it is open, else the note is left
  await ev(() => document.activeElement.focus()); await press("Tab"); eq("Tab: its buttons", await ev(() => document.activeElement.className), "me-plain");
  await press("Tab"); eq("...the second", await ev(() => document.activeElement.className), "me-more");
  await press("Enter"); await sleep(30); await press("Escape"); eq("Escape: the menu", await ev(() => [document.querySelectorAll(".me-menu").length, window.board.editing]), [0, "a"]);
  await ev(() => document.querySelector(".board-editing .me-more").focus()); await press("Escape"); await sleep(50); eq("Escape in its button: left", await ev(() => window.board.editing ?? null), null);
  // a note taller than the window, written in at its end: the board stays, so the caret is where it was clicked
  const many = Array.from({ length: 40 }, (_, i) => "paragraph " + (i + 1)).join("\n\n"); await one(many); await ev(() => { localStorage.removeItem("sagebrush-md-source"); const b = window.board; b.setCamera({ ...b.camera, z: 1 }); b.render(); return 1; }); await sleep(100);
  await ev(() => { const w = document.createTreeWalker(document.querySelector(".board-note"), 4); let y; while (w.nextNode()) if (w.currentNode.data.includes("paragraph 40")) y = w.currentNode.parentElement.getBoundingClientRect().top; window.board.panBy(0, y - 460); window.board.render(); return 1; }); await sleep(200);
  const p40 = await word("paragraph 40"); await twice(p40); await inNew(); await sleep(250); const n40 = await word("paragraph 40", ".board-editing");
  eq("a tall note: opened at its end, nothing moves", [Math.abs(p40.y - 460) < 5, near(n40, p40, 3) || [n40, p40]], [true, true]); await press("Control+End", "~Y"); await sleep(50); eq("...what is typed is in view", await ev(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return r.top > 100 && r.bottom < 780; }), true); await press("Escape"); await left(); eq("...and kept", (await node("a")).text, many + "Y");
  // turned off in another tab, once it is there: the blocks, and an input method's work stays in place
  await one("sample"); await ev(() => localStorage.setItem("sagebrush-md-editor", "0")); await twice(await word("sample")); await pg.waitForFunction(() => !!document.querySelector(".board-editing .mb textarea")); await press("Home", "ArrowRight");
  await pg.cdp("Input.imeSetComposition", { text: "あ", selectionStart: 1, selectionEnd: 1 }); await pg.cdp("Input.insertText", { text: "愛" }); await sleep(80); await press("~X"); eq("turned off elsewhere: the blocks", (await state()).mb, true); await press("Escape"); await left();
  eq("...composed in them", (await node("a")).text, "s愛Xample"); await ev(() => localStorage.setItem("sagebrush-md-editor", "1"));
  // the option off: the blocks, and nothing fetched
  await go("?editor=plain"); await load({ ...DOC, title: "Off" });
  await twice(await word("last")); await pg.waitForFunction(() => !!document.querySelector(".board-editing .mb")); await sleep(300);
  eq("off: the blocks", [(await state()).me, await fetched()], [false, 0]); await press("Escape"); await left(); eq("off: unchanged", (await node("a")).text, MD);
  // the file late: what is written in the blocks goes on in the new editor, the caret with it
  await go("?editor=new"); await load({ ...DOC, title: "Late" });
  await pg.cdp("Network.enable"); await pg.cdp("Network.setCacheDisabled", { cacheDisabled: true }); await pg.cdp("Network.emulateNetworkConditions", { offline: false, latency: 1500, downloadThroughput: -1, uploadThroughput: -1 });
  await twice(await word("last")); await pg.waitForFunction(() => !!document.querySelector(".board-editing :is(.mb, .me)")); eq("the blocks meanwhile", (await state()).mb, true); await press("End", "~ fi"); await inNew(); await press("~rst"); await outside();
  eq("the file late: nothing typed is lost", (await node("a")).text, MD + " first");
  // ...and never while an input method is at work in the blocks: once it's done
  await pg.cdp("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await go("?editor=new&ime"); await one("abc"); await pg.cdp("Network.emulateNetworkConditions", { offline: false, latency: 1200, downloadThroughput: -1, uploadThroughput: -1 });
  await twice(await word("abc")); await pg.waitForFunction(() => !!document.querySelector(".board-editing :is(.mb, .me)")); await press("End"); await pg.cdp("Input.imeSetComposition", { text: "あ", selectionStart: 1, selectionEnd: 1 });
  await pg.waitForFunction(() => performance.getEntriesByType("resource").some((r) => /mdeditor/.test(r.name) && r.responseEnd > 0), { timeout: 15000 }).catch(() => {}); await sleep(400); const during = (await state()).mb; await pg.cdp("Input.insertText", { text: "愛" }); await inNew(); await press("~x", "Escape"); await left();
  eq("the file late, an input method at work: after it", [during, (await node("a")).text], [true, "abc愛x"]);
  // ...after lines that end as on Windows; and Undo goes back through what was typed in the blocks
  const latency = (ms) => pg.cdp("Network.emulateNetworkConditions", { offline: false, latency: ms, downloadThroughput: -1, uploadThroughput: -1 });
  for (const [md, word1, keys, then, want] of [["# Header\r\nsecond", "second", ["Home", "ArrowRight"], ["~X"], "# Header\r\nsXecond"], ["abc", "abc", ["End", "~y"], ["Control+z"], "abc"]]) {
    await latency(0); await go("?editor=new&k=" + k0); await one(md); await latency(1200); await twice(await word(word1)); await pg.waitForFunction(() => !!document.querySelector(".board-editing :is(.mb, .me)")); const mb = (await state()).mb; await press(...keys); await inNew(); await sleep(50); await press(...then, "Escape"); await left();
    eq("late: " + JSON.stringify(md), [mb, (await node("a")).text], [true, want]);
  }
  eq("no page errors", errs, []);
} catch (e) { bad++; console.log("FAIL " + (e?.stack ?? e)); }
console.log(`${n - bad}/${n} checks passed`);
await close();
process.exit(bad || !n ? 1 : 0);
