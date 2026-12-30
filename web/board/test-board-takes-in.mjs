// ci: web-browser/board-c order=161
// An open board takes in what is written to it elsewhere (another tab, an agent) while a person works in it
// (web/board/take.ts, page.ts adoptWrite, edit.ts took), in headless Chromium: shown at once, item by item, with no
// second board; what is being typed or dragged goes on and stays; Undo takes back the person's own steps only; and at
// random, a person and an agent at once, nothing either wrote is lost.  Serve web/dist first
// (python3 web/serve.py 8765), then  node web/board/test-board-takes-in.mjs   (SHOTS=folder: pictures)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { connectCDP } from "./find-test-cdp.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-takes-prof-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
chrome.stderr.on("data", () => {});
const port = await devtoolsPort(profile, 60_000, { child: chrome });
const fails = [];
let checks = 0;
const check = (ok, what, got) => { checks++; if (!ok) { fails.push(what + (got === undefined ? "" : "  " + JSON.stringify(got)?.slice(0, 700))); } };
async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const errors = [], c = await connectCDP(t.webSocketDebuggerUrl, { onEvent: (m) => { if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "?"); } });
  for (const m of ["Page.enable", "Runtime.enable"]) await c.send(m);
  const ev = async (expression) => { const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
  const until = async (expr, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(60); } return false; };
  return { ...c, ev, until, errors, go: (url) => c.send("Page.navigate", { url }) };
}
const J = JSON.stringify, W = "window.sagebrush.workspace", S = "window.sagebrush.board.snapshot()";
try {
  const A = await tab(), B = await tab();
  await A.send("Page.bringToFront");
  await A.go(`${base}board/?new=python`);
  check(await A.until(`/doc=local:/.test(location.search) && !!window.sagebrush?.board?.snapshot?.()?.doc`, 60000), "a board of the workspace");
  const id = await A.ev(`new URLSearchParams(location.search).get('doc').slice('local:'.length)`);
  check(await A.until(`${W}.list("/").then((l) => l.some((e) => e.kind === "board" && e.ref === ${J(id)}))`, 20000), "…in the files");
  const path = await A.ev(`${W}.list("/").then((l) => l.find((e) => e.kind === "board" && e.ref === ${J(id)}).path)`);
  await B.go(base);
  check(await B.until(`!!${W}`, 60000), "another tab, where the agent is");
  // (an agent's change: read, change, written over what it read; read again if it changed meanwhile)
  const agent = (f) => B.ev(`(async () => { for (;;) { const r = await ${W}.read(${J(path)}), d = structuredClone(r.content); (${f})(d); try { return (await ${W}.write(${J(path)}, d, { base: r.rev })).rev; } catch (e) { if (e.code !== "conflict") throw e; } } })()`);
  const file = () => B.ev(`${W}.read(${J(path)}).then((r) => r.content)`);
  const boards = () => B.ev(`${W}.list("/").then((l) => l.filter((e) => e.kind === "board").map((e) => e.path))`);
  const doc = () => A.ev(S + ".doc");
  const node = (d, k) => { let f; const walk = (ns) => { for (const n of ns ?? []) { if (n.id === k) f = n; walk(n.children); } }; walk(d.nodes); return f; };
  const has = (k, p = "true") => `(() => { const n = ${S}.doc.nodes.find((n) => n.id === ${J(k)}); return !!n && (${p}); })()`;
  const mouse = (type, x, y, clickCount = 1) => A.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  const press = async (key, mods = 0) => { const code = key.length === 1 ? "Key" + key.toUpperCase() : key, vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, End: 35 }[key]; for (const type of ["rawKeyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers: mods }); };
  const type = (text) => A.send("Input.insertText", { text });
  const spot = (k) => A.ev(`(() => { window.board.render(); const s = ${S}, i = s.items.find((i) => i.id === ${J(k)}), r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + (i.x + i.w / 2 - c.x) * c.z, y: r.top + (i.y + i.h / 2 - c.y) * c.z, ix: i.x, iy: i.y }; })()`);
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await A.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const saved = () => A.until(`window.sagebrush.saveLog && (async () => { const q = window.sagebrush.wsFlush(); await q; return window.sagebrush.wsFlush() === q; })()`);
  // Close the browser board, insert a page in the other tab, and
  // reopen it as the pane beside chat does, without a page in the URL.
  const closeBoard = async () => {
    await A.go("about:blank");
    if (!await A.until('location.href === "about:blank"')) throw new Error("board did not close");
  };
  const reopen = async (count) => {
    await A.go(`${base}board/?doc=local:${id}&embed=1`);
    if (!await A.until(`window.sagebrush?.board?.snapshot()?.doc?.pages?.length === ${count}`, 30000)) throw new Error("missing pages");
  };
  await closeBoard();
  await agent('d => { delete d.nodes; d.pages = [{ id: "east", nodes: [] }, { id: "west", nodes: [] }]; }');
  await reopen(2);
  await A.ev('(() => { const p = document.querySelector("[data-sbb=pgsel]"); p.value = "1"; p.dispatchEvent(new Event("change")); })()');
  if (!await A.until(S + ".page === 1")) throw new Error("West did not open");
  await closeBoard();
  await agent('d => { d.pages.unshift({ id: "north", nodes: [] }); }');
  await reopen(3);
  check(await A.until(S + ".page === 2", 3000), "the browser board reopens on West after a page is inserted before it", await A.ev(S + ".page"));

  const start = async () => {
    // Replacing the whole board and reloading it must not race the last save of the previous case.
    if (!await saved()) throw new Error("the previous edit did not finish saving");
    await agent(`(d) => { d.title = "Shared"; delete d.pages; d.nodes = [{ id: "a", title: "Plan", text: "first line\\n\\nlast line", x: 0, y: 0 }, { id: "b", text: "a second note", x: 340, y: 0 }, { id: "c", text: "a third note", x: 680, y: 0 }]; d.edges = [{ from: "a", to: "b", label: "then" }]; }`);
    await A.until(`${S}.doc.nodes?.length === 3 && ${S}.doc.nodes[0].text.startsWith("first")`);
    if (!await saved()) throw new Error("the reset board did not finish saving");
    await A.go(`${base}board/?doc=local:${id}`);
    await A.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length === 3`, 60000);
    await A.ev(`window.sagebrush.board.editing(true), window.board.setCamera({ x: -120, y: -260, z: 1 }), window.board.render(), 1`);
    await sleep(200);
  };
  const write = async (k) => { const p = await spot(k); for (const n of [1, 2]) { await mouse("mousePressed", p.x, p.y, n); await mouse("mouseReleased", p.x, p.y, n); } return A.until(`!!document.querySelector(".board-editing")`); };
  // (what is written in an item's text, wherever its caret is, now)
  const typed = `(() => { const e = document.querySelector(".board-editing"); return e && [...e.querySelectorAll("textarea, .me, .be-block, [contenteditable]")].map((x) => x.value ?? x.textContent).join("|"); })()`;

  // A color choice keeps the note while its fields stay open. Closing or continuing to type keeps both texts once.
  for (const more of ["", " MORE"]) {
    await start();
    await write("b");
    await press("End", 2);
    await type(" MINE");
    await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = "a second note, by the agent"; }`);
    check(await A.until(has("b", 'n.text.endsWith("by the agent")')), "the other writer's text arrives during an edit");
    await A.ev(`(document.querySelector(".ip-color").click(), document.querySelector(".ip-colors .ip-c:not(.none)").click(), 1)`);
    check(await A.until(has("b", 'n.color && n.text.includes("MINE") && n.text.includes("by the agent")')), "choosing a color saves both edits");
    await saved();
    if (more) await type(more);
    await press("Escape");
    await A.until("!document.querySelector('.board-editing')");
    await saved();
    const note = node(await file(), "b"), expected = "a second note MINE" + more + "\n\na second note, by the agent";
    check(note.color && note.text === expected && node(await doc(), "b").text === expected, more ? "typing again after a color keeps each edit once" : "closing after a color keeps each edit once", note);
  }

  // A page inserted before the one being edited is not a deletion of the note.
  await start();
  await write("b");
  await press("End", 2);
  await type(" MINE");
  await agent(`(d) => { d.pages = [{ id: "new", nodes: [], edges: [] }, { id: "page-1", nodes: d.nodes, edges: d.edges }]; delete d.nodes; delete d.edges; }`);
  check(await A.until(`${S}.doc.pages?.length === 2`), "a page arrives before the one being edited");
  await press("Escape");
  await A.until("!document.querySelector('.board-editing')");
  await saved();
  const pages = (await file()).pages;
  check(!pages[0].nodes?.length && node(pages[1], "b")?.text === "a second note MINE", "the edit stays on its page and the new page stays empty", pages);

  // ---- typing in one note, another changed and one added elsewhere
  await start();
  check(await write("b"), "(a note is being written in)");
  await press("End", 2);
  await type(" MINE");
  await agent(`(d) => { d.nodes.find((n) => n.id === "c").text = "a third note, by the agent"; d.nodes.push({ id: "t", text: "from the agent", x: 340, y: 160 }); }`);
  check(await A.until(`${has("t")} && ${has("c", 'n.text.endsWith("by the agent")')}`), "while a person types in a note, an agent's changes are shown at once");
  check(/MINE/.test(await A.ev(typed) ?? ""), "…and what they are typing is still there, still being typed", await A.ev(typed));
  await shot("takes-in-typing");
  await type(" MORE");
  await press("Escape");
  check(await A.until(has("b", 'n.text === "a second note MINE MORE"')), "…all of it is kept as they leave the note", (await doc()).nodes);
  await saved();
  let f = await file();
  check(node(f, "b")?.text === "a second note MINE MORE" && node(f, "t") && node(f, "c").text.endsWith("agent"), "…the file has both", f.nodes);
  check((await boards()).length === 1, "…and there is no second board", await boards());
  // ---- undo
  await A.ev(`document.activeElement?.blur(), 1`);
  await press("z", 2);
  check(await A.until(has("b", 'n.text === "a second note"')), "Undo after it takes back what the person typed", (await doc()).nodes);
  let d = await doc();
  check(node(d, "t") && node(d, "c").text.endsWith("by the agent"), "…and nothing of the agent's", d.nodes);
  await press("z", 10);
  check(await A.until(has("b", 'n.text === "a second note MINE MORE"')), "…Redo brings it back");
  // (a step from before an agent's change)
  await agent(`(d) => { d.nodes.find((n) => n.id === "c").text = "a third note, again"; }`);
  await A.until(has("c", 'n.text.endsWith("again")'));
  await press("z", 2);
  check(await A.until(`${has("b", 'n.text === "a second note"')} && ${has("c", 'n.text.endsWith("again")')}`), "Undo goes on after an agent's next change, which stays", (await doc()).nodes);

  // ---- the same note, typed in here and changed there
  await start();
  await write("a");
  await A.until(`document.querySelector(".board-editing .me") !== null`, 5000);
  await press("End", 2);
  await type(" MINE");
  check(/last line MINE/.test(await A.ev(typed) ?? ""), "(typed at the end of a note's text)", await A.ev(typed));
  await agent(`(d) => { d.nodes.find((n) => n.id === "a").text = "first line, by the agent\\n\\nlast line"; }`);
  await A.until(has("a", 'n.text.startsWith("first line, by")'));
  await press("Escape");
  await A.until(has("a", '/MINE/.test(n.text)'));
  d = await doc();
  check(node(d, "a").text === "first line, by the agent\n\nlast line MINE", "one note typed in here and changed elsewhere: both are in it", node(d, "a").text);

  // ---- the same words of a note, here and there: both texts, the person's first
  await start();
  await write("b");
  await press("End", 2);
  await type(" MINE");
  await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = "a second note, by the agent"; }`);
  await A.until(has("b", 'n.text.endsWith("by the agent")'));
  await press("Escape");
  await A.until(has("b", '/MINE/.test(n.text)'));
  await saved();
  f = await file();
  check(node(f, "b").text === "a second note MINE\n\na second note, by the agent" && (await boards()).length === 1, "the same words changed here and elsewhere: both texts are in the note, the person's first", node(f, "b").text);

  // ---- the note being typed in is deleted elsewhere
  await start();
  await write("b");
  await press("End", 2);
  await type(" MINE");
  await agent(`(d) => { d.nodes = d.nodes.filter((n) => n.id !== "b"); d.edges = []; }`);
  await A.until(`${S}.doc.edges?.length === 0 || !${S}.doc.edges`);
  check(/MINE/.test(await A.ev(typed) ?? ""), "the note a person is typing in is deleted elsewhere: it stays, still being typed", await A.ev(typed));
  await press("Escape");
  await A.until(has("b", '/MINE/.test(n.text)'));
  await saved();
  f = await file();
  check(node(f, "b")?.text === "a second note MINE", "…with what was typed", f.nodes);

  // ---- a note dragged meanwhile
  await start();
  let p = await spot("c");
  await mouse("mousePressed", p.x, p.y);
  for (let k = 1; k <= 6; k++) await mouse("mouseMoved", p.x + 10 * k, p.y + 12 * k);
  await agent(`(d) => { d.nodes.find((n) => n.id === "c").text = "a third note, by the agent"; d.nodes.push({ id: "t", text: "from the agent", x: 340, y: 160 }); }`);
  await sleep(500);
  for (let k = 7; k <= 10; k++) await mouse("mouseMoved", p.x + 10 * k, p.y + 12 * k);
  await mouse("mouseReleased", p.x + 100, p.y + 120);
  check(await A.until(`${has("t")} && ${has("c", 'n.x === 780 && n.y === 120 && n.text.endsWith("by the agent")')}`), "a note is dragged while it is changed elsewhere: it is where it was let go, with the new text", (await doc()).nodes);
  await saved();
  check((await boards()).length === 1 && node(await file(), "c").x === 780, "…in the file too, and no second board");

  // ---- an arrow's words being written
  await start();
  await A.ev(`(() => { const s = ${S}, e = s.edges[0], r = window.board.el.getBoundingClientRect(), c = s.camera; window.__e = { x: r.left + ((e.lx ?? 300) - c.x) * c.z, y: r.top + ((e.ly ?? 20) - c.y) * c.z }; return 1; })()`);
  const e = await A.ev(`window.__e`);
  for (const n of [1, 2]) { await mouse("mousePressed", e.x, e.y, n); await mouse("mouseReleased", e.x, e.y, n); }
  check(await A.until(`!!document.querySelector(".board-edge-editor .be-label")`), "(an arrow's words are being written)");
  await A.ev(`(() => { const l = document.querySelector(".board-edge-editor .be-label"); l.focus(); l.value = "then, MINE"; return 1; })()`);
  await agent(`(d) => { d.edges.unshift({ from: "b", to: "c", label: "the agent's" }); }`);
  await A.until(`${S}.doc.edges.length === 2`);
  await A.ev(`document.querySelector(".board-edge-editor .be-done").click(), 1`);
  await sleep(300);
  d = await doc();
  check(d.edges.find((x) => x.from === "a")?.label === "then, MINE" && d.edges.find((x) => x.from === "b")?.label === "the agent's", "an arrow's words written while an agent adds one before it: they are that arrow's", d.edges);

  // ---- an arrow selected, another between the same notes added, then the selected one removed
  await start();
  await mouse("mousePressed", e.x, e.y); await mouse("mouseReleased", e.x, e.y);
  await agent(`(d) => { d.edges.unshift({ from: "a", to: "b", label: "other" }); }`);
  check(await A.until(`${S}.doc.edges.length === 2 && window.board.selectedEdge === ${S}.edges.find(x => x.src === 1)?.id`), "the selected arrow follows its label past a new parallel arrow");
  await agent(`(d) => { d.edges.pop(); }`);
  await A.until(`${S}.doc.edges.length === 1`);
  await press("Delete");
  await saved();
  check((await doc()).edges?.[0]?.label === "other" && (await file()).edges?.[0]?.label === "other", "Delete after the selected arrow is removed leaves the parallel arrow alone");

  // ---- both at the same moment, before either is saved: one board, now and after a reload
  await start();
  await A.ev(`(async () => { for (let i = 0; i < 5; i++) await window.sagebrush.board.personEditForTests((d) => { d.nodes.find((n) => n.id === "b").text = "MINE " + i; }); return 1; })()`);
  await Promise.all([agent(`(d) => { d.nodes.find((n) => n.id === "c").text = "AGENT"; }`), A.ev(`window.sagebrush.board.personEditForTests((d) => { d.nodes.find((n) => n.id === "a").text = "MINE last"; }).then(() => 1)`)]);
  await A.until(has("c", 'n.text === "AGENT"'));
  await saved();
  f = await file();
  check(node(f, "a").text === "MINE last" && node(f, "b").text === "MINE 4" && node(f, "c").text === "AGENT", "a person and an agent at the same moment: both are in the file", f.nodes);
  await A.go(`${base}board/?doc=local:${id}`);
  await A.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length === 3`, 60000);
  check((await boards()).length === 1 && !(await A.ev(`/changed elsewhere|unsaved changes/i.test(document.body.innerText)`)), "…and after a reload: one board, nothing said", await boards());

  // ---- a page added here as a note is added there; then a page added there before the one a person is on
  await start();
  await Promise.all([A.ev(`(document.querySelector("[data-sbb=addpage]").click(), 1)`), agent(`(d) => { (d.pages?.[0] ?? d).nodes.push({ id: "t", text: "from the agent", x: 340, y: 160 }); }`)]);
  check(await A.until(`${S}.doc.pages?.length === 2 && ${S}.doc.pages[0].nodes.length === 4 && ${S}.page === 1`), "a page is added as an agent adds a note: the note is on the first page, the person on the new one", await doc());
  await saved();
  f = await file();
  check(f.pages?.length === 2 && f.pages[0].nodes.length === 4 && f.pages[0].edges.length === 1 && (await boards()).length === 1, "…in the file too, and no second board", { pages: f.pages, boards: await boards() });
  await A.ev(`window.sagebrush.board.personEditForTests((d) => { d.pages?.[1]?.nodes.push({ id: "m", text: "MINE", x: 0, y: 0 }); }).then(() => 1)`);
  await agent(`(d) => { (d.pages ??= []).splice(1, 0, { id: "tnew", title: "The agent's", nodes: [{ id: "z", text: "z", x: 0, y: 0 }] }); }`);
  check(await A.until(`${S}.doc.pages.length === 3 && ${S}.page === 2 && ${S}.items.some((i) => i.id === "m")`), "a page added elsewhere before the one a person is on: they stay on theirs", { page: await A.ev(`${S}.page`), pages: (await doc()).pages });
  await A.ev(`document.activeElement?.blur(), 1`);
  await press("z", 2);
  await A.until(`${S}.doc.pages[2]?.nodes.length === 0`);
  await press("z", 2);
  check(await A.until(`${S}.doc.pages.map((p) => p.id).join() === "page-1,tnew" && ${S}.doc.pages[0].nodes.length === 4`), "…Undo takes back their own page, not the agent's page or note", (await doc()).pages);

  // ---- what an agent deletes can be had again: TimeTravel's version before it
  await start();
  await A.ev(`window.sagebrush.board.personEditForTests((d) => { d.nodes.find((n) => n.id === "b").text = "worth keeping"; }).then(() => 1)`);
  await saved();
  await agent(`(d) => { d.nodes = d.nodes.filter((n) => n.id !== "b"); d.edges = []; }`);
  check(await A.until(`!${has("b")}`), "an agent deletes a note");
  let back = null;
  for (let i = 0; i < 40 && !back; i++) { back = await A.ev(`(async () => { const b = window.sagebrush.board, vs = await b.versions(); for (let i = vs.length - 1; i >= 0; i--) { const d = await b.version(i); if (d?.nodes?.some((n) => n.id === "b" && n.text === "worth keeping")) return { i, of: vs.length }; } return null; })()`); if (!back) await sleep(250); }
  check(back && back.i < back.of - 1, "…the version before it is in TimeTravel, with the note", back);
  if (back) {
    await A.ev(`(document.querySelector('[data-sbb="timetravel"]').click(), 1)`);
    await A.until(`!document.querySelector('[data-sbb="tt"]').hidden`);
    await A.ev(`(() => { const s = document.querySelector('[data-sbb="tt"] input[type=range]'); s.value = String(${back.i}); s.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
    await A.until(`!document.querySelector('[data-sbb="ttrevert"]').disabled`);
    await sleep(200);
    await A.ev(`(document.querySelector('[data-sbb="ttrevert"]').click(), 1)`);
    check(await A.until(has("b", 'n.text === "worth keeping"')), "…and taking that version brings the note back", (await doc()).nodes);
  }

  // ---- an older version is being looked at, as the board is changed elsewhere
  await start();
  await A.ev(`window.sagebrush.board.personEditForTests((d) => { d.nodes.find((n) => n.id === "b").text = "newer words"; }).then(() => 1)`);
  await saved();
  await A.ev(`(document.querySelector('[data-sbb="timetravel"]').click(), 1)`);
  await A.until(`!document.querySelector('[data-sbb="tt"]').hidden && !document.querySelector('[data-sbb="ttslider"]').disabled && Number(document.querySelector('[data-sbb="ttslider"]').max) > 0`);
  const onScreen = `window.board.el.textContent`, words = `document.querySelector('[data-sbb="ttwhen"]').textContent`;
  const old = await A.ev(`(async () => { const s = document.querySelector('[data-sbb="ttslider"]'); for (let i = Number(s.max) - 1; i >= 0; i--) { s.value = String(i); s.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 150)); if (/a second note/.test(${onScreen})) return i; } return -1; })()`);
  check(old >= 0 && !/meanwhile/.test(await A.ev(words)), "(an older version is on the screen)", { old, words: await A.ev(words) });
  await agent(`(d) => { d.nodes.push({ id: "t", text: "from the agent", x: 340, y: 160 }); }`);
  check(await A.until(`${has("t")} && /the board has changed meanwhile/.test(${words})`), "a change elsewhere as an older version is looked at: the bar says so", await A.ev(words));
  await sleep(300);
  check(await A.ev(`!document.querySelector('[data-sbb="tt"]').hidden && /a second note/.test(${onScreen}) && !/from the agent/.test(${onScreen})`), "…and that version stays on the screen", await A.ev(onScreen));
  await shot("takes-in-timetravel");
  await A.ev(`(document.querySelector('[data-sbb="ttclose"]').click(), 1)`);
  check(await A.until(`/from the agent/.test(${onScreen}) && /newer words/.test(${onScreen})`), "…closed: the board as it is now, with that change", await A.ev(onScreen));
  await saved();
  f = await file();
  check(node(f, "t") && node(f, "b").text === "newer words", "…and nothing of it was written over", f.nodes);

  // ---- at random, in the page: a person types, moves, undoes; an agent adds, changes, moves, deletes its own
  await start();
  let k = 1234567;
  const rnd = (n) => { k = (Math.imul(k, 1103515245) + 12345) & 0x7fffffff; return (k >> 8) % n; };
  const mine = new Set(), theirs = new Set();
  let stop = false, steps = 0, agentFailed = null;
  const agentRuns = (async () => {
    for (let i = 0; !stop; i++) {
      const w = `AG${i}x`;
      if (i % 4 === 3) await agent(`(d) => { d.nodes[${rnd(3)}].x = ${rnd(900)}; d.nodes[${rnd(3)}].y = ${rnd(500)}; }`);
      else if (i % 4 === 2) await agent(`(d) => { const n = d.nodes.find((n) => n.id === "c"); n.text = "${w}\\n" + n.text; }`);
      else await agent(`(d) => { d.nodes.push({ id: "${w}", text: "${w}", x: ${rnd(900)}, y: ${200 + rnd(500)} }); }`);
      if (i % 4 !== 3) theirs.add(w);
      await sleep(rnd(120));
    }
  })().catch((e) => { agentFailed = e; });
  for (let i = 0; i < 40; i++, steps++) {
    const w = `ME${i}x`, c = rnd(5);
    if (c <= 1) { await A.ev(`window.sagebrush.board.personEditForTests((d) => { const n = d.nodes.find((n) => n.id === "b"); n.text += "\\n${w}"; }).then(() => 1)`); mine.add(w); }
    else if (c === 2) { await A.ev(`window.sagebrush.board.personEditForTests((d) => { d.nodes.push({ id: "${w}", text: "${w}", x: ${rnd(900)}, y: ${rnd(500)} }); }).then(() => 1)`); mine.add(w); }
    else if (c === 3) await A.ev(`window.sagebrush.board.personEditForTests((d) => { const n = d.nodes.find((n) => n.id === "a"); n.x = ${rnd(900)}; n.y = ${rnd(500)}; }).then(() => 1)`);
    // (an undo and its redo: as it was)
    else { await A.ev(`document.activeElement?.blur(), 1`); await press("z", 2); await sleep(rnd(80)); await press("z", 10); }
    await sleep(rnd(90));
  }
  stop = true;
  await agentRuns;
  if (agentFailed) throw agentFailed;
  await saved();
  await sleep(600);
  await saved();
  const text = J(await file()), shown = J(await doc());
  const lost = [...mine, ...theirs].filter((w) => !text.includes(w));
  check(mine.size > 8 && theirs.size > 8 && !lost.length, `at random, ${steps} steps of a person and an agent at once: nothing either wrote is lost`, { lost, mine: mine.size, theirs: theirs.size });
  check([...mine, ...theirs].every((w) => shown.includes(w)), "…and the page shows what the file has", [...mine, ...theirs].filter((w) => !shown.includes(w)));
  check((await boards()).length === 1, "…in one board", await boards());
  await shot("takes-in-random");

  // Changes made elsewhere while the editor is open.
  const local = (f) => A.ev(`window.sagebrush.board.personEditForTests(d => { ${f} }).then(() => true)`);
  const flush = () => A.ev("window.sagebrush.wsFlush().then(() => true, () => false)");
  await start();
  const src = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>').toString("base64");
  await agent(`d => { d.images = { photo: { w: 10, h: 10, src: ${J(src)} } }; d.nodes[0].image = "photo"; }`);
  const picture = await A.until(has("a", 'n.image && n.image !== "photo"'));
  await agent(`d => { delete d.images; delete d.nodes[0].image; d.nodes[2].text = "removed"; }`);
  await A.until(has("c", 'n.text === "removed"'));
  await saved();
  const gone = (d) => !d.nodes[0].image && !Object.keys(d.images ?? {}).length;
  check(picture && gone(await doc()) && gone(await file()), "removing an embedded picture elsewhere also removes its local name", (await doc()).nodes[0]);

  await start();
  await agent(`d => { d.pages = [{ id: "old", nodes: d.nodes, edges: d.edges }, { id: "last", nodes: [] }]; delete d.nodes; delete d.edges; }`);
  await A.until(`${S}.doc.pages?.length === 2`);
  const editArrow = async () => {
    const pos = await A.ev(`(() => { const s = ${S}, e = s.edges[0], r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + (e.lx - c.x) * c.z, y: r.top + (e.ly - c.y) * c.z }; })()`);
    for (const n of [1, 2]) { await mouse("mousePressed", pos.x, pos.y, n); await mouse("mouseReleased", pos.x, pos.y, n); }
    if (!await A.until('!!document.querySelector(".board-edge-editor .be-label")')) throw new Error("arrow editor did not open");
    await A.ev('document.querySelector(".board-edge-editor .be-label").value = "mine"');
  };
  await editArrow();
  await agent(`d => { d.pages.unshift({ id: "new", nodes: [] }); }`);
  await A.until(`${S}.doc.pages?.length === 3`);
  const doneArrow = async () => { await sleep(250); await A.ev('document.querySelector(".board-edge-editor .be-done").click(), true'); await A.until(`JSON.stringify(${S}.doc).includes('mine')`, 5000); await saved(); };
  await doneArrow();
  const arrows = (await file()).pages[1].edges;
  check(arrows.length === 1 && arrows[0].label === "mine", "inserting a page before the arrow being edited leaves one arrow", arrows);

  // Promoting a single canvas gives it its first page id, wherever that page ends up.
  for (const first of [false, true]) {
    await start();
    await editArrow();
    await agent(`d => {
      d.pages = [{ id: "page-1", title: "Page 1", nodes: d.nodes, edges: d.edges }, { id: "new", nodes: [] }];
      if (${first}) d.pages.reverse();
      delete d.nodes; delete d.edges;
    }`);
    await A.until(`${S}.doc.pages?.length === 2`);
    await doneArrow();
    const edges = (await file()).pages.find(p => p.id === "page-1").edges;
    check(edges.length === 1 && edges[0].label === "mine", "an arrow edit survives adding the first page " + (first ? "before" : "after") + " the canvas", edges);
  }

  await start();
  await agent(`d => {
    d.pages = [{ id: "page-1", title: "Page 1", nodes: d.nodes, edges: d.edges }, { id: "new", nodes: [] }];
    delete d.nodes; delete d.edges;
  }`);
  await A.until(`${S}.doc.pages?.length === 2`);
  await editArrow();
  await agent('d => { d.nodes = d.pages[0].nodes; d.edges = d.pages[0].edges; delete d.pages; }');
  await A.until(`${S}.doc.nodes?.length === 3`);
  await doneArrow();
  const single = (await file()).edges;
  check(single.length === 1 && single[0].label === "mine", "an arrow edit survives returning to a single canvas", single);

  await start();
  // Fail the write, then the read that would reconcile it. The following save must still reach the store.
  await A.ev(`(() => {
    const p = IDBObjectStore.prototype, put = p.put, get = p.get;
    window.failures = [];
    p.put = function(...args) {
      if (this.name !== "boards") return put.apply(this, args);
      p.put = put;
      window.failures.push("write");
      p.get = function(...args) {
        if (this.name !== "boards") return get.apply(this, args);
        p.get = get;
        window.failures.push("read");
        throw new Error("temporarily unavailable");
      };
      throw Object.assign(new Error("changed"), { code: "conflict" });
    };
  })()`);
  await local('d.nodes[0].text = "retry"');
  const flushed = await flush();
  await local('d.nodes[1].text = "next"');
  const next = await flush(), failures = await A.ev("window.failures"), after = await file();
  check(failures.join() === "write,read" && flushed && next && after.nodes[0].text === "retry" && after.nodes[1].text === "next", "a failed read after a conflict leaves the next save working", { failures, flushed, next, log: await A.ev("window.sagebrush.saveLog().slice(-4)") });
  await A.go(`${base}board/?doc=local:${id}`);
  await A.until(`!!window.sagebrush?.board?.snapshot?.()?.doc`, 60000);

  // Delay the 100 ms notification until the edit has met the other revision in the save queue.
  const conflict = async (remote, here) => {
    await A.ev(`(() => {
      const timer = window.setTimeout, waiting = [];
      window.setTimeout = (fn, ms, ...args) => ms === 100 ? waiting.push(() => fn(...args)) : timer(fn, ms, ...args);
      window.resumeWrites = () => { window.setTimeout = timer; for (const f of waiting) f(); };
    })()`);
    try {
      await agent(`d => { ${remote} }`);
      await local(here);
      await saved();
    } finally { await A.ev("window.resumeWrites()"); }
  };
  const undo = async () => { await A.ev("document.activeElement?.blur(), true"); await press("z", 2); await sleep(350); await saved(); };
  await start();
  await local("d.nodes[2].x = 777");
  await saved();
  await conflict('d.nodes[1].text = "THEIRS"', 'd.nodes[1].text = "MINE"');
  const merged = await file();
  await undo();
  const undone = await file();
  check(merged.nodes[1].text === "MINE\n\nTHEIRS" && undone.nodes[1].text === "THEIRS" && undone.nodes[2].x === 777, "Undo removes the conflicting text before the previous move", [merged.nodes, undone.nodes]);

  for (const change of ['d.edges = []', 'd.edges[0].label = "new"']) {
    await start();
    await conflict(change + '; d.nodes[2].text = "remote"', change);
    await undo();
    const afterBoth = await file();
    check(afterBoth.nodes[2].text === "remote" && (change.includes("label") ? afterBoth.edges[0]?.label === "new" : !afterBoth.edges.length),
      "Undo leaves an identical change by the other writer in place: " + change, afterBoth);
  }

  const beginNote = async () => { if (!await write("b")) throw new Error("note did not open"); await press("End", 2); await type(" MINE"); };
  const finishNote = async () => { await press("Escape"); await A.until("!document.querySelector('.board-editing')"); await sleep(250); await saved(); };
  await start();
  await beginNote();
  await agent('d => { d.nodes.splice(1, 1); d.edges = []; }');
  await A.until(`${S}.doc.edges?.length === 0`);
  await saved();
  await agent('d => { d.nodes = d.nodes.filter(n => n.id !== "b"); d.nodes.push({ id: "b", text: "THEIRS", x: 340, y: 0 }); d.edges = [{ from: "a", to: "b", label: "new link" }]; }');
  await A.until(has("b", 'n.text === "THEIRS"'));
  await finishNote();
  const joint = await file();
  await undo();
  const restored = await file();
  check(node(joint, "b")?.text.includes("MINE") && node(restored, "b")?.text === "THEIRS" && restored.edges?.[0]?.label === "new link", "Undo after a note comes back", restored);

  await start();
  await local("d.nodes[2].x = 777"); await saved();
  await local("d.edges = []"); await saved();
  await agent('d => { d.edges = [{ from: "a", to: "b", label: "next", line: "thick" }]; }');
  await A.until(`${S}.doc.edges[0]?.label === "next"`);
  await undo();
  const links = await file();
  check(node(links, "c").x === 777 && links.edges.map(e => e.label).sort().join() === "next,then" && links.edges.find(e => e.label === "next").line === "thick", "Undo after a new arrow", links);

  for (const [name, other] of [['id: "old",', "last"], ["", "last"], ['id: "old",', "page-1"]]) {
    await start();
    await editArrow();
    await agent(`d => { d.pages = [{ ${name} title: "Original", nodes: d.nodes, edges: d.edges }, { id: "${other}", nodes: [] }]; delete d.nodes; delete d.edges; }`);
    await A.until(`${S}.doc.pages?.length === 2`);
    await doneArrow();
    const edges = (await file()).pages[0].edges;
    check(edges?.length === 1 && edges[0].label === "mine", "Done after adding a page " + name + other, edges);
  }

  await start();
  await agent(`d => { d.pages = [{ id: "first", nodes: d.nodes, edges: d.edges }, { id: "last", nodes: [{ id: "b", text: "unrelated" }] }]; delete d.nodes; delete d.edges; }`);
  await A.until(`${S}.doc.pages?.length === 2`);
  await beginNote();
  await agent('d => { d.pages.shift(); }');
  await sleep(600);
  await finishNote();
  const book = (await file()).pages;
  check(book.find(p => p.id === "last").nodes[0].text === "unrelated" && book.some(p => p.id === "first" && node(p, "b")?.text === "a second note MINE"), "typing stays on the original page even if the other page reuses its note id", book);

  for (const [again, reload] of [[true, false], [false, true], [true, true]]) {
    await start();
    await beginNote();
    await agent('d => { d.nodes[1].text = "THEIRS"; }');
    await A.until(has("b", 'n.text === "THEIRS"'));
    await A.ev(`(document.querySelector(".ip-color").click(), document.querySelector(".ip-colors .ip-c:not(.none)").click(), 1)`);
    await A.until(has("b", 'n.color && n.text.includes("MINE")'));
    await saved();
    if (again) {
      await agent('d => { d.nodes[1].text = d.nodes[1].text.replace("THEIRS", "NEW"); }');
      await A.until(has("b", 'n.text.includes("NEW")'));
    }
    await type(" MORE");
    if (reload) {
      await sleep(800);
      await A.ev("window.beforeReload = true");
      await A.send("Page.reload");
      await A.until(`!window.beforeReload && document.querySelector(".board-editing") && ${typed}?.includes("MORE")`, 15000);
    }
    await finishNote();
    const moreText = node(await file(), "b").text;
    check(moreText === `a second note MINE MORE\n\n${again ? "NEW" : "THEIRS"}`, `both paragraphs once after typing on (another edit ${again}, reload ${reload})`, moreText);
  }

  await start();
  await editArrow();
  await agent('d => { Object.assign(d.edges[0], { label: "theirs", line: "thick" }); }');
  await A.until(`${S}.doc.edges[0]?.label === "theirs"`);
  await doneArrow();
  const together = (await file()).edges;
  check(together.length === 1 && together[0].label === "mine / theirs" && together[0].line === "thick", "an open arrow editor keeps both labels and the changed line", together);

  await start();
  await beginNote();
  await agent('d => { d.nodes.splice(1, 1); d.edges = []; }');
  await A.until(`${S}.doc.edges?.length === 0`);
  await finishNote();
  const keptNote = node(await file(), "b");
  await undo();
  check(keptNote?.text === "a second note MINE" && !node(await file(), "b"), "undoing text that kept a deleted note removes that note", (await file()).nodes);

  await start();
  await local('d.nodes[1].text = "base\\n".repeat(2001)');
  await saved();
  const prior = await boards();
  await conflict('d.nodes[1].text = "theirs\\n".repeat(2001)', 'd.nodes[1].text = "mine\\n".repeat(2001)');
  await agent('d => { d.nodes[2].text = "later"; }');
  const follows = await A.until(has("c", 'n.text === "later"'), 5000);
  const extra = (await boards()).filter(p => !prior.includes(p));
  check(follows && extra.length === 1 && node(await file(), "b").text === "theirs\n".repeat(2001) && await B.ev(`${W}.read(${J(extra[0])}).then(r => r.content.nodes[1].text === "mine\\n".repeat(2001))`), "a long conflict keeps one copy and the open board still follows later writes", { follows, extra });

  // Seed 863: either of the two new labels could be the old arrow's.
  await start();
  const originals = await boards();
  await conflict('d.edges[0].label = "there"', 'd.edges[0].label = "here"; d.edges.push({ ...d.edges[0], label: "also" })');
  const branches = (await boards()).filter(p => !originals.includes(p));
  await agent('d => { d.nodes[2].text = "next edit"; }');
  check(branches.length === 1 && (await file()).edges.map(e => e.label).join() === "there" &&
    await B.ev(`${W}.read(${J(branches[0])}).then(r => r.content.edges.map(e => e.label).join() === "here,also")`) &&
    await A.until(has("c", 'n.text === "next edit"'), 5000), "ambiguous parallel edits keep each board once and later writes still arrive", branches);

  // An extra field can arrive while the board is open or already be there when it opens.
  await start();
  const beforeExtras = await boards();
  await agent('d => { d.nodes[1].glow = true; d.nodes[2].text = "new light"; }');
  check(await A.until(has("c", 'n.text === "new light"'), 3000), "a note with an extra field arrives with the other edits");
  await A.go(`${base}board/?doc=local:${id}`);
  await A.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length === 3`, 60000);
  await A.ev("window.sagebrush.board.editing(true), true");
  await agent('d => { d.nodes[2].text = "after opening"; }');
  check(await A.until(has("c", 'n.text === "after opening"'), 3000), "a board opened with that field keeps following writes");
  await conflict('d.nodes[1].glow = { colors: ["red"] }; d.nodes.reverse(); d.edges[0].wave = true; d.nodes[0].text = "reordered"',
    'd.nodes.find(n => n.id === "b").text = "here"');
  const extended = await file();
  check(node(extended, "b")?.text === "here" && node(extended, "b")?.glow?.colors?.[0] === "red" && extended.edges[0]?.wave &&
    node(extended, "c")?.text === "reordered" && (await boards()).length === beforeExtras.length,
    "an edit during a reorder keeps extra fields on their items in the same board", extended);
  await agent('d => { d.nodes.find(n => n.id === "a").text = "later still"; }');
  check(await A.until(has("a", 'n.text === "later still"'), 3000), "the next outside edit arrives after the save");

  await start();
  const countBefore = (await boards()).length;
  await agent('d => { d.tint = { alpha: 0.5 }; d.nodes[1].glow = { colors: ["gold"] }; d.edges[0].wave = [2, 4]; d.nodes[2].text = "lit"; }');
  const lit = await A.until(has("c", 'n.text === "lit"'), 3000);
  await beginNote();
  await finishNote();
  const litFile = await file();
  check(lit && node(litFile, "b").text.endsWith(" MINE") && node(litFile, "b").glow?.colors?.[0] === "gold" &&
    litFile.tint?.alpha === 0.5 && litFile.edges[0].wave?.join() === "2,4" && (await boards()).length === countBefore,
    "words typed after an outside edit are in the file with its board, note and arrow fields", litFile);
  await agent('d => { d.pages = [{ id: "p", pattern: { lines: [1, 3] }, nodes: d.nodes, edges: d.edges }]; delete d.nodes; delete d.edges; }');
  const onPage = await A.until(`${S}.doc.pages?.[0]?.id === "p"`, 3000);
  if (onPage) { await local('d.pages[0].nodes[1].text = "on the page"'); await saved(); }
  const pageFile = await file(), first = pageFile.pages?.[0];
  check(onPage && first?.pattern?.lines?.join() === "1,3" && first.nodes[1].text === "on the page" &&
    first.nodes[1].glow?.colors?.[0] === "gold" && first.edges[0].wave?.join() === "2,4" && pageFile.tint?.alpha === 0.5,
    "the page has its own extra field, and the items theirs", pageFile);

  await agent('d => { delete d.pages; delete d.tint; d.nodes = [{ id: "a", code: "print(20 + 22)", glow: true }]; }');
  await A.go(`${base}board/?doc=local:${id}&runner=0`);
  const runButton = 'document.querySelector("[data-sbb=runpaused]")';
  const offered = await A.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && !${runButton}.hidden`, 15000);
  if (offered) await A.ev(`${runButton}.click(), true`);
  check(offered && await A.until(`document.body.innerText.includes("can't be approved") && !${runButton}.hidden`, 3000),
    "Run checks the fields on the item as read, including ones the editor does not show");
  await A.go(`${base}board/?doc=local:${id}`);
  await A.until(`!!window.sagebrush?.board?.snapshot?.()?.doc`, 60000);

  const existed = await boards();
  await start();
  await agent(`d => { d.version = 2; d.future = "kept"; d.nodes[0].text = "version two"; }`);
  await sleep(500);
  await local('d.nodes[1].text = "local words"');
  await saved();
  await local('d.nodes[2].text = "later edit"');
  await saved();
  const newer = await file(), copies = (await boards()).filter((p) => !existed.includes(p));
  const separate = await B.ev(`Promise.all(${J(copies)}.map(p => ${W}.read(p).then(r => r.content)))`);
  check(newer.version === 2 && newer.future === "kept" && newer.nodes[1].text === "a second note" && separate.length === 1 && separate[0].nodes[1].text === "local words" && separate[0].nodes[2].text === "later edit", "a newer board format is left alone and the local edit kept separately", { newer, copies });

  check(!A.errors.length, "no errors in the page", A.errors.slice(0, 3));
  console.log(`steps: ${steps}, the person's words ${mine.size}, the agent's ${theirs.size}, taken in ${await A.ev(`window.sagebrush.saveLog().filter((x) => x.what === "taken in" || x.what === "conflict").length`)}`);
} catch (e) { fails.push("stopped: " + String(e?.stack ?? e).slice(0, 900)); } finally {
  chrome.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(fails.map((f) => "FAIL " + f).join("\n"));
console.log(fails.length ? `board-takes-in: ${fails.length} of ${checks} FAILED` : `board-takes-in: all ${checks} passed`);
process.exit(fails.length ? 1 : 0);
