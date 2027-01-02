// ci: web-runner order=491 runner=bun chrome
// What is typed in a whiteboard's open item is kept a moment after the last key, and as the page goes, and the item stays open
// (web/board/inplace.ts: keep): the caret, the selection and an input method's letters stay as they are, a visit is one step to
// undo and one version, code waits until the item is left, and so does an item that someone else has changed meanwhile; what waits
// is given to the page to keep apart (BoardHost.typed), till the board with it is saved.
// The board alone, mounted in a page of this test's with a store of its own, in headless Chrome.
//   CHROME=google-chrome bun web/board/test-note-saves.mjs     (no build; ONLY=word: the parts whose name has it)
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "../agents/a14-cases.mjs";

const { ok, done } = check("note-saves", { limitMs: 240_000 }), J = JSON.stringify, ONLY = process.env.ONLY ?? "", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const part = async (name, f) => { if (name.includes(ONLY)) try { await f(); } catch (e) { ok(false, `${name}: ${String(e?.stack ?? e).slice(0, 400)}`); } };
const built = await Bun.build({ entrypoints: [join(import.meta.dirname, "index.ts")], target: "browser", format: "esm", loader: { ".css": "text" } });
if (!built.success) { for (const l of built.logs) console.error(l); process.exit(1); }
const code = await built.outputs[0].text();
const md = await Bun.build({ entrypoints: [join(import.meta.dirname, "../notebook/md-editor.ts")], target: "browser", format: "esm" });
if (!md.success) { for (const l of md.logs) console.error(l); process.exit(1); }
const mdCode = await md.outputs[0].text();
const BOARD = { format: "sagebrush-board", version: 1, title: "B", nodes: [{ id: "a", title: "Plan", text: "first", x: 0, y: 0, w: 300 }, { id: "b", title: "Other", text: "second", x: 400, y: 0, w: 300 }, { id: "c", title: "Sum", code: "1+1", x: 0, y: 300, w: 300 }], edges: [] };
// (the store: this tab's sessionStorage, as a file that is there when the page comes again; `slow`: a change takes that long to be drawn; `fails`: so many can't be)
const PAGE = `<!doctype html><title>board</title><style>body{margin:0}#b{position:fixed;inset:0}</style><div id="b"></div><script type="module">
import { mountBoard, Images } from "/board.js";
const J = JSON.stringify, KEY = "doc";
window.saves = []; window.versions = []; window.slow = 0; window.fails = 0;
const images = new Images();
const absorb = images.absorb.bind(images); images.absorb = async (...a) => { if (fails) { fails--; throw new Error("not drawn"); } if (slow) await new Promise((r) => setTimeout(r, slow)); return absorb(...a); };
const store = {
  load: async () => ({ doc: JSON.parse(sessionStorage.getItem(KEY) ?? ${J(J(BOARD))}) }),
  save: (d) => { sessionStorage.setItem(KEY, J(d)); saves.push(J(d)); },
  subscribe: (f) => { window.elsewhere = async (change) => { const d = JSON.parse(J(M.agent.snapshot().doc)); new Function("d", change)(d); await f(d); sessionStorage.setItem(KEY, J(d)); return 1; }; return () => {}; },
};
const history = async () => ({ record: (d) => { versions.push(J(d)); }, versions: () => [], docAt: () => null, on: () => () => {} });
window.apart = []; window.held = true;
const typed = window.typed0 = { keep: (t) => { apart.push(t === null ? null : JSON.parse(t)); }, saved: async () => held };
window.M = mountBoard(document.getElementById("b"), { store, typed, images, history, mdEditor: location.search === "?md" ? () => import("/md.js") : undefined, mode: { start: true, toggled() {} } });
</script>`;
const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => (/\.js$/.test(new URL(r.url).pathname) ? new Response(r.url.endsWith("/md.js") ? mdCode : code, { headers: { "content-type": "text/javascript" } }) : new Response(PAGE, { headers: { "content-type": "text/html" } })) });
const B = await browser(), until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) if (await Promise.resolve().then(f).catch(() => false)) return true; return false; };
const P = await B.tab();
await P.send("Page.enable");
const open = async (q = "") => {
  await P.send("Page.navigate", { url: `http://127.0.0.1:${srv.port}/${q}` });
  if (!(await until(() => P.ev(`window.M?.agent.snapshot().items.length === 3`), 20_000))) throw new Error("the board isn't shown");
  await P.ev(`(M.board.setCamera({ x: -100, y: -100, z: 1 }), M.board.render(), 1)`);
};
const fresh = async (q) => { await P.ev("(sessionStorage.clear(), 1)").catch(() => {}); await open(q); await P.ev("(sessionStorage.clear(), 1)"); };
const node = (id) => P.ev(`M.agent.snapshot().doc.nodes.find((n) => n.id === ${J(id)}) ?? null`);
const stored = (id) => P.ev(`(() => { const d = JSON.parse(sessionStorage.getItem("doc") ?? "null"); return d?.nodes.find((n) => n.id === ${J(id)}) ?? null; })()`);
const mouse = (type, x, y, clickCount = 1) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount });
const E = "document.querySelector('.board-editing')", T = `${E}.querySelector('.be-title')`;
/** An item written in, the caret at the end of its title (or its text, or code). */
const write = async (id, what = ".be-title") => {
  await P.send("Page.bringToFront");
  const r = await P.ev(`(() => { const r = M.board.clientRect(${J(id)}); return { x: r.left + 30, y: r.top + 14 }; })()`);
  for (const n of [1, 2]) { await mouse("mousePressed", r.x, r.y, n); await mouse("mouseReleased", r.x, r.y, n); }
  if (!(await until(() => P.ev(`M.board.editing === ${J(id)}`)))) throw new Error(`${id} isn't open`);
  if (what === "text") { await P.ev(`(${E}.querySelector(".mb-block")?.click(), 1)`); what = ".mb-edit textarea"; }
  if (what) await P.ev(`(() => { const t = ${E}.querySelector(${J(what)}); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
};
const type = (text) => P.send("Input.insertText", { text });
const leave = async () => { await mouse("mousePressed", 1100, 650); await mouse("mouseReleased", 1100, 650); if (!(await until(() => P.ev("!M.writing()")))) throw new Error("the item wasn't left"); };
const undo = () => P.ev(`(document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })), 1)`);
const saves = () => P.ev("saves.length");

await part("open", async () => {
  await fresh(); await write("a", "text"); await type(" words");
  ok(await until(async () => (await stored("a"))?.text === "first words", 3000) && await P.ev("M.writing()"), "what is typed is in the board a moment later, and the note is still open", await stored("a"));
  await open(); ok((await node("a")).text === "first words", "…and there when the board is opened again, the note never left", await node("a"));
});

await part("closed", async () => {
  // (the page goes at once after the last key: sooner than the pause)
  await fresh(); await write("a"); await type(" B"); await open();
  ok((await node("a")).title === "Plan B", "the page left with the note open, right after a key: what was typed is there", await node("a"));
  await fresh(); await write("c", ".be-code"); await type("+5"); await open();
  ok((await node("c")).code === "1+1+5", "…an item's code too", await node("c"));
});

await part("typing goes on", async () => {
  await fresh(); await write("a"); await P.ev("(slow = 400, 1)"); await type(" one");
  await P.ev(`(window.t0 = ${T}, 1)`); const n = await saves();
  // (typed while the save is being drawn: it began 500 ms after the last key)
  if (!(await until(() => P.ev("M.unkept()")))) throw new Error("no save began"); await type(" two");
  ok(await until(async () => await saves() === n + 1) && await P.ev(`${T}.value`) === "Plan one two", "a letter typed while it's saved stays", await P.ev(`${T}.value`));
  ok(await until(async () => (await stored("a")).title === "Plan one two"), "…and is saved next", await stored("a"));
  await P.ev(`(slow = 0, ${T}.setSelectionRange(2, 6, "backward"), ${T}.dispatchEvent(new Event("input", { bubbles: true })), 1)`);
  await type("X"); const m = await saves(); await P.ev(`(${T}.setSelectionRange(1, 3, "backward"), 1)`);
  ok(await until(async () => (await stored("a")).title === "PlXne two") && await saves() === m + 1, "the letters changed in the middle are saved", await stored("a"));
  const c = await P.ev(`({ same: t0 === ${T} && t0.isConnected, on: document.activeElement === t0, at: [t0.selectionStart, t0.selectionEnd, t0.selectionDirection] })`);
  ok(c.same && c.on && J(c.at) === J([1, 3, "backward"]), "the field, the focus and the selection are as they were", c);
  const r = await P.ev(`(() => { const r = ${E}.getBoundingClientRect(); return [r.left, r.top, r.width]; })()`); await type("Z"); await until(async () => (await stored("a")).title === "PZXne two");
  ok(J(r) === J(await P.ev(`(() => { const r = ${E}.getBoundingClientRect(); return [r.left, r.top, r.width]; })()`)), "…and the note is where it was");
});

await part("the Markdown editor", async () => {
  await open();
  await P.ev(`(localStorage.setItem("sagebrush-md-editor", "1"), 1)`); await fresh("?md"); await write("b", null);
  if (!(await until(() => P.ev(`!!${E}.querySelector(".me")`)))) throw new Error("the new editor didn't come");
  const r = await P.ev(`(() => { const r = ${E}.querySelector(".be-text").getBoundingClientRect(); return { x: r.left + 20, y: r.top + 12 }; })()`);
  await mouse("mousePressed", r.x, r.y); await mouse("mouseReleased", r.x, r.y); await type("A");
  ok(await until(async () => (await stored("b"))?.text?.replace("A", "") === "second"), "the new Markdown editor: saved a moment later too", await stored("b"));
  await type("B"); ok(await until(async () => (await stored("b")).text.replace("AB", "") === "second") && await P.ev("M.writing()"), "…and its caret is where it was", await stored("b"));
  await P.ev(`(localStorage.removeItem("sagebrush-md-editor"), 1)`);
});

await part("input method", async () => {
  await fresh(); await write("a"); await type(" x"); const n = await saves();
  await P.ev(`(window.log = [], ["compositionstart", "compositionend"].forEach((t) => ${T}.addEventListener(t, (e) => log.push(t + ":" + e.data))), 1)`);
  await P.send("Input.imeSetComposition", { text: "に", selectionStart: 1, selectionEnd: 1 }); await sleep(900);
  await P.send("Input.imeSetComposition", { text: "にほ", selectionStart: 2, selectionEnd: 2 }); await sleep(900);
  ok(await saves() === n && J(await P.ev("log")) === J(["compositionstart:"]), "letters an input method is composing: nothing is saved meanwhile, and the composing goes on", [await saves() - n, await P.ev("log")]);
  await P.send("Input.insertText", { text: "日本" });
  ok(await until(async () => (await stored("a"))?.title === "Plan x日本"), "…what came of it is", await stored("a"));
});

await part("one step", async () => {
  await fresh(); await write("b"); await type(" before"); await leave(); await until(async () => await P.ev("versions.length") === 2); const v = await P.ev("versions.length");
  await write("a"); for (const [i, w] of [" one", " two", " three"].entries()) { const n = await saves(); await type(w); if (!(await until(async () => await saves() > n))) throw new Error(`save ${i} didn't come`); }
  await sleep(300); const v1 = await P.ev("versions.length");
  await leave(); await until(async () => await P.ev("versions.length") > v1, 3000); await sleep(300);
  ok(v1 === v && await P.ev("versions.length") === v + 1 && await P.ev(`JSON.parse(versions.at(-1)).nodes[0].title`) === "Plan one two three", "a visit saved three times is one version, made as it's left", [v, v1, await P.ev("versions.length")]);
  await undo(); ok(await until(async () => (await node("a")).title === "Plan") && (await node("b")).title === "Other before", "…and one step to undo: all of it, and not what came before", [await node("a"), await node("b")]);
  // (left while a save is being drawn)
  await write("a"); await P.ev("(slow = 1500, 1)"); await type(" one"); if (!(await until(() => P.ev("M.unkept()")))) throw new Error("no save began"); await P.ev(`(${T}.select(), 1)`); await type("Fresh"); await leave(); await P.ev("(slow = 0, 1)");
  ok(await until(async () => (await stored("a")).title === "Fresh"), "left while a save goes on: all of it is saved", await stored("a"));
  await undo(); ok(await until(async () => (await node("a")).title === "Plan") && (await node("b")).title === "Other before", "…as one step", await node("a"));
});

await part("code", async () => {
  await fresh(); await write("c", ".be-code"); await type("+"); await P.ev(`(${T}.focus(), ${T}.setSelectionRange(3, 3), 1)`); await type("s");
  ok(await until(async () => (await stored("c"))?.title === "Sums") && (await node("c")).code === "1+1", "code half typed isn't in the board while its item is open; its title is", await node("c"));
  await leave(); ok(await until(async () => (await stored("c")).code === "1+1+"), "…it is once the item is left", await stored("c"));
  await undo(); ok(await until(async () => { const c = await node("c"); return c.code === "1+1" && c.title === "Sum"; }), "…and both are one step", await node("c"));
});

await part("apart", async () => {
  const last = () => P.ev("apart.at(-1) ?? null"), none = async () => await P.ev("apart.length") > 0 && await last() === null;
  await fresh(); await write("c", ".be-code"); await type("+5");
  ok(await until(async () => (await last())?.[0]?.now.code === "1+1+5", 3000) && (await node("c")).code === "1+1", "code being typed is kept apart a moment after the last key, and isn't in the board", await last());
  const r = (await last())?.[0]; ok(r && r.id === "c" && r.page.at === 0 && r.node.code === "1+1" && r.was.code === "1+1" && J(Object.keys(r.now)) === J(["code"]), "...as what was typed in which item, and what it said before", r);
  await type("-5"); await P.ev(`(() => { const t = ${E}.querySelector(".be-code"); t.value = "1+1"; t.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
  ok(await until(none), "typed back to what it was: nothing is kept", await last());
  await P.ev(`(${E}.querySelector(".be-code").setSelectionRange(3, 3), 1)`); await type("+6"); await until(async () => (await last())?.[0]?.now.code === "1+1+6");
  await P.ev("(held = false, 1)"); await leave(); await sleep(300);
  ok((await node("c")).code === "1+1+6" && (await last())?.[0]?.now.code === "1+1+6", "left, and the board not kept yet: still kept apart", await last());
  await P.ev("(held = true, 1)"); await write("a"); await type("!");
  ok(await until(none), "...till a board with it is", await last());
  await leave(); await write("c", ".be-code"); await type("+7"); await until(async () => (await last())?.[0]?.now.code === "1+1+6+7");
  await P.ev("(held = false, 1)"); await leave(); await sleep(300); const waits = (await last())?.[0]?.now.code; await P.ev("(held = true, 1)");
  ok(waits === "1+1+6+7" && await until(none, 8000), "...or the board is kept at last, with nothing more written", [waits, await last()]);
  await P.ev("(apart.length = 0, 1)"); await write("b"); await type(" x"); await until(async () => (await stored("b"))?.title === "Other x"); await sleep(700);
  ok(await P.ev("apart.every((t) => t === null)"), "a title, saved as it is typed, isn't kept apart", await P.ev("apart"));
  // (given up on purpose, while nothing is saved yet: not kept any more, and gone before the board is saved)
  const typedIn = async () => { await fresh(); await write("c", ".be-code"); await type("+8"); await until(async () => (await last())?.[0]?.now.code === "1+1+8"); };
  await typedIn(); await P.ev("(held = false, 1)"); await leave(); await sleep(200);
  const before = (await last())?.[0]?.now.code; await undo();
  ok(before === "1+1+8" && (await node("c")).code === "1+1" && await last() === null, "left and undone at once, the board not saved yet: no longer kept apart", [before, await last(), await node("c")]);
  await typedIn(); await P.ev("(held = false, 1)"); await leave(); await sleep(200);
  const at = await P.ev(`(() => { const r = M.board.clientRect("c"); return { x: r.left + 30, y: r.top + 14 }; })()`);
  await mouse("mousePressed", at.x, at.y); await mouse("mouseReleased", at.x, at.y); await sleep(100);
  await P.ev(`(document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true })), 1)`);
  ok(await until(async () => !(await node("c")), 3000) && await last() === null, "left and its note deleted: no longer kept apart", [await last(), await node("c")]);
  await typedIn(); await P.ev("(held = false, 1)"); await P.ev(`(document.querySelector(".ip-delete").click(), 1)`);
  ok(await until(async () => !(await node("c")), 3000) && await last() === null, "its note deleted as it is written in: no longer kept apart", [await last(), await node("c")]);
  // (an id is its page's own: a note of another page with the same one is another note)
  await P.ev(`(() => { const d = ${J(BOARD)}, { nodes, edges, ...rest } = d; sessionStorage.setItem("doc", JSON.stringify({ ...rest, pages: [{ id: "one", nodes, edges }, { id: "two", nodes: [{ id: "c", title: "Three", code: "3", x: 0, y: 0, w: 300 }], edges: [] }] })); return 1; })()`);
  await open(); await write("c", ".be-code"); await type("+8"); const two = await until(async () => (await last())?.[0]?.page.id === "one" && (await last())[0].now.code === "1+1+8");
  await P.ev("(held = false, 1)"); await P.ev(`(document.querySelector(".ip-delete").click(), 1)`);
  const left2 = () => P.ev(`M.agent.snapshot().doc.pages.map((p) => p.nodes.filter((n) => n.id === "c").length).join()`);
  ok(two && await until(async () => await left2() === "0,1", 3000) && await last() === null, "...also where another page has a note of the same id", [two, await left2(), await last()]);
  // (many left while nothing can be saved: one wait for all of them, and each let go at last)
  await typedIn(); await P.ev(`(held = false, window.asks = 0, typed0.saved = async () => { asks++; return held; }, 1)`); await leave();
  for (const more of ["+1", "+2", "+3"]) { await write("c", ".be-code"); await type(more); await sleep(700); await leave(); }
  await sleep(3500); await P.ev("(asks = 0, 1)"); await sleep(9500); const asks = await P.ev("asks");
  ok(asks <= 4 * 4, "several left while nothing can be saved: asked for each once in three seconds, no more with time", asks);
  await P.ev("(held = true, 1)"); ok(await until(none, 5000), "...and let go once it is", await last());
  // (changed elsewhere meanwhile)
  await fresh(); await write("a", "text"); await type(" MINE"); await until(async () => (await stored("a"))?.text === "first MINE");
  await P.ev(`elsewhere("d.nodes[0].text = 'THEIRS'")`); await type(" too");
  ok(await until(async () => (await last())?.[0]?.now.text === "first MINE too", 3000) && (await node("a")).text === "THEIRS", "a note someone else changed meanwhile: what is typed is kept apart", [await last(), await node("a")]);
  // (then put together with theirs as the page is hidden for good, say, and typed on: both texts are in what is kept)
  await P.ev(`(window.dispatchEvent(new Event("pagehide")), 1)`); await until(async () => /THEIRS/.test((await stored("a"))?.text) && /MINE too/.test((await stored("a"))?.text));
  const joined = (await node("a")).text; ok(await until(none), "saved with the other's as the page goes: nothing is kept apart", [joined, await last()]);
  await type(" MORE");
  ok(await until(async () => { const t = (await last())?.[0]; return t && t.was.text === joined && t.now.text.includes("first MINE too MORE") && t.now.text.split("THEIRS").length === 2; }, 3000), "typed on after that: what is kept has both texts, each once", [joined, await last()]);
  await leave(); ok(await until(none) && (await node("a")).text.split("THEIRS").length === 2, "...and nothing once the note is left", [await last(), await node("a")]);
});

await part("dragged", async () => {
  // (by its grip, held on the way for longer than the pause)
  await fresh(); await write("a"); await type(" one");
  const g = await P.ev(`(() => { const r = M.board.clientRect("a"); return { x: r.left - 12, y: r.top + 13, on: M.board.gripAt(r.left - 12, r.top + 13) }; })()`); if (g.on !== "a") throw new Error("no grip there");
  const move = (i) => P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + i * 8, y: g.y + i * 12, button: "left", buttons: 1 });
  await mouse("mousePressed", g.x, g.y); for (let i = 1; i <= 5; i++) await move(i); await sleep(900); for (let i = 6; i <= 10; i++) await move(i); await mouse("mouseReleased", g.x + 80, g.y + 120);
  ok(await until(async () => { const a = await stored("a"); return a?.title === "Plan one" && Math.abs(a.x - 80) <= 8 && Math.abs(a.y - 120) <= 8; }), "typed in and dragged at once: it's where it was let go, and what was typed is saved", await stored("a"));
});

await part("not drawn", async () => {
  await fresh(); await write("a"); await P.ev("(fails = 1, 1)"); await type(" one"); if (!(await until(() => P.ev("fails === 0")))) throw new Error("no save began"); await sleep(200);
  ok((await node("a")).title === "Plan" && await P.ev("M.noteChanged()"), "a save that couldn't be drawn: the note says that it isn't saved", await node("a"));
  await leave(); ok(await until(async () => (await stored("a"))?.title === "Plan one"), "…and left then, what was typed is saved", await stored("a"));
  await undo(); ok(await until(async () => (await node("a")).title === "Plan"), "…and one Undo takes it back", await node("a"));
});

await part("taken off", async () => {
  for (const more of [" two", ""]) {
    await fresh(); await write("a"); await type(" one"); if (!(await until(async () => (await stored("a"))?.title === "Plan one"))) throw new Error("not saved"); await type(more); await P.ev("M.destroy().then(() => 1)");
    const v = () => P.ev("versions.map((v) => JSON.parse(v).nodes[0].title)"), want = "Plan one" + more;
    ok(await until(async () => (await v()).at(-1) === want) && (await stored("a")).title === want, `the board taken off ${more ? "right after a key that follows a save" : "with all of it saved"}: its last text is saved, and its last version`, await v());
  }
});

await part("someone else", async () => {
  await fresh(); await write("a", "text"); await type(" MINE"); await until(async () => (await stored("a"))?.text === "first MINE");
  await P.ev(`elsewhere("d.nodes[1].title = 'Theirs'")`); await type(" too");
  ok(await until(async () => (await stored("a")).text === "first MINE too") && (await stored("b")).title === "Theirs", "another note changed elsewhere: this one is still saved, and both are there", [await stored("a"), await stored("b")]);
  await P.ev(`elsewhere("d.nodes[0].text += '\\\\n\\\\nTHEIRS'")`); const n = await saves(); await type(" and"); await sleep(1200); await type(" on"); await sleep(1200);
  ok(await saves() === n && (await node("a")).text === "first MINE too\n\nTHEIRS" && await P.ev("M.noteChanged()"), "this one changed elsewhere: nothing is saved into it while it's open", await node("a"));
  await leave(); ok(await until(async () => (await stored("a")).text === "first MINE too and on\n\nfirst MINE too\n\nTHEIRS"), "…and once it's left it has both texts, one after the other, each once", await stored("a"));
  await fresh(); await write("a"); await type(" kept"); await until(async () => (await stored("a"))?.title === "Plan kept");
  await P.ev(`elsewhere("d.nodes.shift()")`); ok(await P.ev("M.board.editing") === "a", "deleted elsewhere after a save: it stays, and open", await P.ev("M.board.editing"));
  await type(" on"); await leave(); ok(await until(async () => (await stored("a"))?.title === "Plan kept on"), "…with what was typed", await stored("a"));
});

await B.close(); srv.stop(true);
done();
