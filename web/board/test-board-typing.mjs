// ci: web-browser/board-c order=162 runner=bun
// What is typed on a board is kept as it is typed (web/board/typing.ts, edit.ts keepTyped, inplace.ts, mount.ts,
// page.ts), in headless Chromium: a note, a code item, a group, an arrow's label, the board's title and a question's
// answer are in the file a moment after the last key, and there again after the page is reloaded, closed, left by a link
// or its process ended, while the field, its caret, an input method's work, Undo and other tabs' changes go on as before.
// Then at random (SEED=n, ROUNDS=n): whatever was typed longer before an end than KEEP_AT_MOST_MS is in the file.
//   bun web/build.ts && CHROME=google-chrome bun web/board/test-board-typing.mjs   (SB_DIST: another built site)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { connectCDP } from "./find-test-cdp.mjs";
import { serve, activateExpr } from "./test-board-journal-lib.mjs";

const KEEP_AT_MOST_MS = 2000; // (typing.ts)
const SAVED_MS = 700; // (and the time a loaded machine takes to write it)
const { origin, stop } = await serve({ "": process.env.SB_DIST ?? new URL("../dist", import.meta.url).pathname });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-typing-prof-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
chrome.stderr.on("data", () => {});
const port = await devtoolsPort(profile, 60_000, { child: chrome });
const J = JSON.stringify, W = "window.sagebrush.workspace", S = "window.sagebrush.board.snapshot()";
const fails = [];
let checks = 0;
const check = (ok, what, got) => { checks++; console.log((ok ? "  ok " : "  -- ") + what); if (!ok) fails.push(what + (got === undefined ? "" : "  " + J(got)?.slice(0, 700))); return !!ok; };
async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const errors = [];
  let c = null;
  c = await connectCDP(t.webSocketDebuggerUrl, { onEvent: (m) => {
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "?");
    // (asked whether to leave: yes)
    if (m.method === "Page.javascriptDialogOpening") c.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  } });
  for (const m of ["Page.enable", "Runtime.enable"]) await c.send(m);
  const ev = async (expression) => { const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
  const until = async (expr, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  const close = () => fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  return { ...c, ev, until, errors, close, front: () => c.send("Page.bringToFront"), go: (url) => c.send("Page.navigate", { url }) };
}
const near = async (f, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await f().catch(() => false)) return true; await sleep(60); } return false; };

const errors = [];
try {
  const B = await tab();
  let A = await tab();
  errors.push(A.errors, B.errors);
  await A.front();
  await A.go(`${origin}/board/?new=python`);
  check(await A.until(`/doc=local:/.test(location.search) && !!window.sagebrush?.board?.snapshot?.()?.doc`, 60000), "(a board of the workspace)");
  const id = await A.ev(`new URLSearchParams(location.search).get('doc').slice('local:'.length)`);
  await B.go(origin + "/");
  await B.until(`!!${W}`, 60000);
  let path;
  const where = async () => (path = await B.ev(`${W}.list("/").then((l) => l.find((e) => e.kind === "board" && e.ref === ${J(id)})?.path)`));
  check(await near(where), "(…in the files)");
  const agent = (f) => B.ev(`(async () => { for (;;) { const r = await ${W}.read(${J(path)}), d = structuredClone(r.content); (${f})(d); try { return (await ${W}.write(${J(path)}, d, { base: r.rev })).rev; } catch (e) { if (e.code !== "conflict") throw e; } } })()`);
  const file = async () => { await where(); return B.ev(`${W}.read(${J(path)}).then((r) => r.content)`); };
  const boards = () => B.ev(`${W}.list("/").then((l) => l.filter((e) => e.kind === "board").map((e) => e.path))`);
  const node = (d, k) => { let f; const walk = (ns) => { for (const n of ns ?? []) { if (n.id === k) f = n; walk(n.children); } }; walk(d.nodes); return f; };
  const has = (k, p = "true") => `(() => { const n = ${S}.doc.nodes.find((n) => n.id === ${J(k)}); return !!n && (${p}); })()`;
  const inFile = (f, ms = 3000) => near(async () => f(await file()), ms);
  const mouse = (t, type, x, y, clickCount = 1) => t.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  const twice = async (t, p) => { for (const n of [1, 2]) { await mouse(t, "mousePressed", p.x, p.y, n); await mouse(t, "mouseReleased", p.x, p.y, n); } };
  const press = async (key, mods = 0, t = A) => { const code = key.length === 1 ? "Key" + key.toUpperCase() : key, vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, End: 35, Enter: 13 }[key]; for (const type of ["rawKeyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers: mods }); };
  const type = (text, t = A) => t.send("Input.insertText", { text });
  const saved = (t = A) => t.until(`window.sagebrush.saveLog && (async () => { const q = window.sagebrush.wsFlush(); await q; return window.sagebrush.wsFlush() === q; })()`);
  const opened = async (t) => {
    await t.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length > 0`, 60000);
    await t.ev(`window.sagebrush.board.editing(true), window.board.setCamera({ x: -120, y: -260, z: 1 }), window.board.render(), 1`);
    await sleep(150);
  };
  const BOARD = `d.title = "Shared"; delete d.pages; d.nodes = [{ id: "a", title: "Plan", text: "first line\\n\\nlast line", x: 0, y: 0 }, { id: "b", text: "a second note", x: 340, y: 0 }, { id: "c", text: "a third note", x: 680, y: 0 }, { id: "k", code: "x = 40", x: 0, y: 220 }, { id: "g", kind: "group", text: "a group's text", x: 340, y: 220, w: 240, h: 120, children: [] }, { id: "q", kind: "ask", input: "text", text: "Why?", x: 680, y: 220 }]; d.edges = [{ from: "a", to: "b", label: "then" }];`;
  // (the board as at first, in a page just opened)
  const start = async (t = A) => {
    await t.go(origin + "/");
    await t.until(`!!${W} && !location.pathname.startsWith("/board")`, 60000);
    if (process.env.TRACE) console.log("start", J(await boards()), J(await B.ev(`Object.entries(localStorage).filter(([k]) => k.includes("pending")).map(([k, v]) => k + v.slice(0, 40))`)));
    await where();
    await agent(`(d) => { ${BOARD} }`);
    await t.front();
    await t.go(`${origin}/board/?doc=local:${id}`);
    await opened(t);
  };
  // (opened again: what a person finds)
  const again = async () => { await A.front(); await A.go(`${origin}/board/?doc=local:${id}`); await opened(A); return A.ev(S + ".doc"); };
  const spot = (k, t = A) => t.ev(`(() => { window.board.render(); const s = ${S}, i = s.items.find((i) => i.id === ${J(k)}), r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + (i.x + i.w / 2 - c.x) * c.z, y: r.top + (i.y + ${k === "g" ? 14 : "i.h / 2"} - c.y) * c.z }; })()`);
  const write = async (k, t = A) => {
    await t.front();
    const p = await spot(k, t);
    await twice(t, p);
    if (!await t.until(`!!document.querySelector(".board-editing")`, 5000)) throw new Error(`${k} isn't being written in: ` + J([p, await t.ev(`[document.elementFromPoint(${p.x}, ${p.y})?.outerHTML.slice(0, 200), ${S}.items.map((i) => [i.id, i.y, i.h])]`)]));
    await sleep(120);
    await press("End", 2, t);
  };
  const FIELD = `[...document.querySelectorAll(".board-editing textarea, .board-editing .me, .board-editing .be-block, .board-editing [contenteditable]")].map((x) => x.value ?? x.textContent).join("|")`;
  // (the field being written in, its caret, and that it is the very one from before)
  const mark = () => A.ev(`(window.__at = document.activeElement, 1)`);
  const same = () => A.ev(`!!document.querySelector(".board-editing") && document.activeElement === window.__at && window.__at !== document.body`);
  const label = async () => {
    const p = await A.ev(`(() => { const s = ${S}, e = s.edges[0], r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + ((e.lx ?? 300) - c.x) * c.z, y: r.top + ((e.ly ?? 20) - c.y) * c.z }; })()`);
    await twice(A, p);
    await A.until(`!!document.querySelector(".board-edge-editor .be-label")`);
    await A.ev(`document.querySelector(".board-edge-editor .be-label").focus(), 1`);
    await press("End");
  };
  const TITLE = '[data-sbb="title"]';
  const title = async () => { await A.ev(`document.querySelector(${J(TITLE)}).click(), 1`); if (!await A.until(`!!document.querySelector(${J(TITLE + " input")})`, 3000)) throw new Error("the title isn't being written"); };

  // ---- each kind of text, and each way a page ends with it still open
  const field = {
    "a note": { open: () => write("b"), of: (d) => node(d, "b").text, was: "a second note" },
    "a note's title and text": { open: () => write("a"), of: (d) => node(d, "a").text, was: "first line\n\nlast line" },
    "a code item": { open: () => write("k"), of: (d) => node(d, "k").code, was: "x = 40" },
    "a group": { open: () => write("g"), of: (d) => node(d, "g").text, was: "a group's text" },
    "an arrow's label": { open: label, of: (d) => d.edges[0].label, was: "then" },
    "a question's answer": { open: async () => { await A.ev(`document.querySelector(".board-ask-text").focus(), 1`); }, of: (d) => node(d, "q").answer ?? "", was: "" },
    "the board's title": { open: async () => { await title(); await press("End"); }, of: (d) => d.title, was: "Shared" },
  };
  const ends = {
    "the page reloaded": () => A.send("Page.reload"),
    "left by a link": () => A.ev(`(location.href = ${J(origin + "/")}, 1)`),
    "the tab closed": async () => { const old = A; A = await tab(); errors.push(A.errors); await old.close(); },
  };
  for (const [what, f] of Object.entries(field)) for (const [how, end] of Object.entries(ends)) {
    if (what !== "a note" && how === "left by a link") continue;
    await start();
    await f.open();
    await type(" and 7");
    await end().catch(() => {});
    await sleep(300);
    const d = await again(), got = f.of(d);
    check(typeof got === "string" && got.trim() === (f.was + " and 7").trim(), `${what} typed in, ${how} at once: it is there at the next opening`, got);
    await saved();
    check(f.of(await file()) === got && got !== f.was, `${what}, ${how}: …and in the file`);
  }
  check(await near(async () => /and 7/.test(await where()), 5000), "a title typed as the page was closed: its file is named by it", await boards());
  // (no pagehide at all: only what was kept while typing)
  await start();
  await write("b");
  await type(" MINE");
  await sleep(KEEP_AT_MOST_MS + SAVED_MS);
  check(node(await file(), "b").text === "a second note MINE", "a note typed in is in the file a moment later, still open", node(await file(), "b").text);
  { const old = A; A = await tab(); errors.push(A.errors); old.send("Page.crash").catch(() => {}); await sleep(300); await old.close(); }
  check(node(await again(), "b").text === "a second note MINE", "…and the page's process ended then: it is there at the next opening");

  // ---- typing without a stop: kept every so often, not only at the end
  await start();
  await write("b");
  for (let i = 0; i < 18; i++) { await type("" + (i % 10)); await sleep(180); }
  check(/note\d{4,}/.test(node(await file(), "b").text), "typing without a stop: what was typed is in the file meanwhile", node(await file(), "b").text);
  await press("Escape");
  await saved();

  // ---- another tab, open on the board
  await start();
  const C = await tab();
  errors.push(C.errors);
  await C.go(`${origin}/board/?doc=local:${id}`);
  await opened(C);
  await A.front();
  await write("b");
  await mark();
  await type(" MINE");
  check(await C.until(has("b", 'n.text === "a second note MINE"'), 6000), "typed in a note: another tab shows it while it is still being written");
  check(await same(), "…the field is the same one, with the caret");
  await C.ev(`window.sagebrush.board.personEditForTests((d) => { d.nodes.find((n) => n.id === "c").text = "theirs"; }), 1`);
  await type(" MORE");
  const seen = await A.until(has("c", 'n.text === "theirs"'));
  await type(" LAST");
  check(seen && await same(), "another tab changes another item meanwhile: shown, and the note is still being written in, the caret in it");
  check(await inFile((d) => node(d, "b").text === "a second note MINE MORE LAST" && node(d, "c").text === "theirs"), "…no key lost, and both are in the file, the note still open", (await file()).nodes);
  await press("Escape");
  await saved();
  check(await C.until(has("b", 'n.text === "a second note MINE MORE LAST"')), "…and the note left: the same");
  check((await boards()).length === 1, "…one board", await boards());

  // ---- the same note, changed there while it is typed in here
  await start();
  await write("b");
  await mark();
  await type(" MINE");
  await inFile((d) => /MINE/.test(node(d, "b").text));
  await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = "by the agent"; }`);
  await A.until(has("b", '/by the agent/.test(n.text)'));
  await type(" MORE");
  await sleep(KEEP_AT_MOST_MS);
  await type(" LAST");
  check(await same(), "the note being typed in is changed elsewhere: it is still being written in");
  check(await inFile((d) => /MINE MORE LAST/.test(node(d, "b").text) && /by the agent/.test(node(d, "b").text)), "…both texts are in the file, the note still open", node(await file(), "b").text);
  await press("Escape");
  await A.until("!document.querySelector('.board-editing')");
  await saved();
  { const t = node(await file(), "b").text; check(t.split("MINE").length === 2 && t.split("by the agent").length === 2, "…each once, as it is left", t); }

  // ---- two people typing in one note
  await start();
  await C.go(`${origin}/board/?doc=local:${id}`);
  await opened(C);
  await write("b");
  await write("b", C);
  for (let i = 0; i < 4; i++) { await A.front(); await type(` A${i}`); await sleep(700); await C.front(); await type(` C${i}`, C); await sleep(700); }
  await press("Escape", 0, C);
  await saved(C);
  await A.front();
  await press("Escape");
  await saved();
  await sleep(500);
  { const t = node(await file(), "b").text; check([0, 1, 2, 3].every((i) => t.includes(`A${i}`) && t.includes(`C${i}`)), "two tabs type in one note at once: every word of both is in the file", t); check(t.length < 400, "…and it hasn't grown by copies of itself", t.length); }
  await C.close();

  // ---- Undo
  await start();
  await write("c");
  await type(" BEFORE");
  await press("Escape");
  await A.until("!document.querySelector('.board-editing')");
  await write("b");
  let each = true;
  for (const w of [" ONE", " TWO", " THREE"]) { await type(w); each = await inFile((d) => node(d, "b").text.endsWith(w.trim())) && each; await sleep(300); }
  check(each, "typed with pauses: in the file at each");
  await press("Escape");
  await A.until("!document.querySelector('.board-editing')");
  await A.ev(`document.activeElement?.blur(), 1`);
  await press("z", 2);
  check(await A.until(`${has("b", 'n.text === "a second note"')} && ${has("c", 'n.text === "a third note BEFORE"')}`, 4000), "…one Undo takes back that writing of the note, and no more", (await A.ev(S + ".doc")).nodes);
  await press("z", 10);
  check(await A.until(has("b", 'n.text === "a second note ONE TWO THREE"'), 4000), "…and Redo brings it all back");
  await press("z", 2); await press("z", 2);
  check(await A.until(has("c", 'n.text === "a third note"'), 4000), "…the next Undo takes the one before");
  check(await inFile((d) => node(d, "b").text === "a second note" && node(d, "c").text === "a third note"), "…in the file too");

  // ---- an input method at work
  await start();
  await write("b");
  await type(" MINE");
  await A.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
  await mark();
  await sleep(KEEP_AT_MOST_MS + SAVED_MS);
  check(node(await file(), "b").text === "a second note MINE", "an input method at work: what was typed before is in the file, what it is composing not yet", node(await file(), "b").text);
  check(await same() && /にほん/.test(await A.ev(FIELD)), "…and its work goes on, untouched", await A.ev(FIELD));
  await A.send("Input.imeSetComposition", { text: "にほんご", selectionStart: 4, selectionEnd: 4 });
  await A.send("Input.insertText", { text: "日本語" });
  check(await inFile((d) => node(d, "b").text === "a second note MINE日本語"), "…its word taken: in the file, once, the note still open", node(await file(), "b").text);
  check(await same(), "…the caret still in it");

  // ---- Escape
  await start();
  await write("b");
  await type(" MINE");
  await press("Escape");
  await saved();
  check(node(await file(), "b").text === "a second note MINE", "Escape in a note leaves it, with what was typed (as before)");
  for (const [what, open, of, was] of [["an arrow's label", label, (d) => d.edges[0].label, "then"], ["the board's title", title, (d) => d.title, "Shared"]]) {
    await start();
    await open();
    await press("End");
    await type(" NEW");
    const kept = await inFile((d) => /NEW$/.test(of(d)));
    await press("Escape");
    check(kept && await inFile((d) => of(d) === was), `Escape in ${what}, kept meanwhile: what it was is back, in the file too`, of(await file()));
    await saved();
    check(of(await again()) === was && !/NEW/.test(await where()), "…and at the next opening", path);
  }

  // ---- code being written
  await start();
  await A.ev(`document.querySelector('[data-sbb="runpaused"]').click(), 1`);
  await write("k");
  await A.send("Input.insertText", { text: "\nprint('ran', x + 2)" });
  check(await inFile((d) => /ran/.test(node(d, "k").code)), "code being written is in the file");
  const ran = `window.sagebrush.board.outputs().then((os) => (os.find((x) => x.id === "k")?.output ?? "").includes("ran 42"))`;
  await sleep(2500);
  check(!await A.ev(ran), "…not run until it is left");
  await press("Escape");
  check(await A.until(ran, 60000), "…and run then", await A.ev("window.sagebrush.board.outputs()"));

  // ---- at random
  const seed = Number(process.env.SEED) || Math.floor(Math.random() * 1e9), rounds = Number(process.env.ROUNDS) || 12;
  let r32 = seed;
  const rnd = () => { r32 = (r32 + 0x6d2b79f5) | 0; let t = Math.imul(r32 ^ (r32 >>> 15), 1 | r32); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  console.log(`  at random: seed ${seed}, ${rounds} rounds`);
  await start();
  // (the notes alone: they grow, over what is under them)
  await agent(`(d) => { d.nodes = d.nodes.filter((n) => "abc".includes(n.id)); }`);
  await A.until(`${S}.items.length === 3`);
  const all = { b: "a second note", c: "a third note" };
  let words = 0, lostLate = [], lostSoon = [], wrong = [], theirs = 0, theirsLost = 0, inCopy = [];
  // (changes a page left as it ended, the file changed by another writer since the page last saw it: a board of their own)
  const copies = () => B.ev(`${W}.list("/").then(async (l) => { const out = []; for (const e of l) if (e.kind === "board" && /unsaved changes from a closed page/.test(e.path)) out.push([e.path, JSON.stringify((await ${W}.read(e.path)).content)]); return out; })`);
  const before = new Set((await copies()).map(([p]) => p));
  for (let round = 0; round < rounds; round++) {
    let k = rnd() < 0.5 ? "b" : "c";
    const log = [];
    await write(k);
    for (let n = 2 + Math.floor(rnd() * 9); n > 0; n--) {
      const w = ` w${words++}`;
      await type(w);
      log.push({ k, w, at: Date.now() });
      all[k] += w;
      if (rnd() < 0.25) { theirs++; await agent(`(d) => { d.nodes.find((n) => n.id === "a").text = "theirs ${theirs}"; }`); }
      if (rnd() < 0.12) { await press("Escape"); await A.until("!document.querySelector('.board-editing')"); k = k === "b" ? "c" : "b"; await write(k); }
      await sleep(rnd() < 0.3 ? 400 + rnd() * 2200 : rnd() * 250);
    }
    const how = ["reload", "close", "link", "crash"][Math.floor(rnd() * 4)], ended = Date.now();
    if (how === "reload") await A.send("Page.reload").catch(() => {});
    else if (how === "link") await A.ev(`(location.href = ${J(origin + "/")}, 1)`).catch(() => {});
    else { const old = A; A = await tab(); errors.push(A.errors); if (how === "crash") { old.send("Page.crash").catch(() => {}); await sleep(200); } await old.close(); }
    await sleep(400);
    // (the file itself, no page having opened the board since)
    if (how !== "reload") { const f = await file(); for (const l of log) if (ended - l.at > KEEP_AT_MOST_MS + SAVED_MS && !(node(f, l.k).text + " ").includes(l.w + " ")) lostLate.push([round, how, l.w, ended - l.at]); }
    const d = await again();
    await saved();
    const f = await file(), kept = (await copies()).filter(([p]) => !before.has(p));
    for (const [p] of kept) before.add(p);
    for (const n of ["b", "c"]) {
      const got = node(f, n).text;
      if (node(d, n).text !== got) wrong.push([round, how, n, "the page and the file differ"]);
      if (got === all[n]) continue;
      if (!all[n].startsWith(got)) wrong.push([round, how, n, got.slice(-60), all[n].slice(-60)]);
      for (const l of log) if (l.k === n && !(got + " ").includes(l.w + " ")) (ended - l.at <= KEEP_AT_MOST_MS + SAVED_MS && kept.some(([, x]) => (new RegExp(l.w + "\\b")).test(x)) ? inCopy : how === "crash" && ended - l.at <= KEEP_AT_MOST_MS + SAVED_MS ? lostSoon : lostLate).push([round, how, l.w, ended - l.at]);
      all[n] = got;
    }
    if (theirs && node(f, "a").text !== `theirs ${theirs}`) theirsLost++;
  }
  check(!lostLate.length, `at random (seed ${seed}): of ${words} words, each typed over ${KEEP_AT_MOST_MS} ms before an end, or before any end but the process's, is there (${inCopy.length} in a board of their own, as another wrote at that moment)`, lostLate);
  check(!wrong.length, "…in order, none twice, nothing else changed", wrong);
  check(!theirsLost, `…and each of the other writer's ${theirs} changes`, theirsLost);
  console.log(`  (the process ended ${lostSoon.length ? "with" : "without"} words of its last moment lost: ${lostSoon.length})`);

  // ---- under the board journal, whose saves make no copy of their own
  await start();
  const H = await tab();
  await H.go(`${origin}/__bj/`);
  await H.until("window.ready === true");
  check(await H.ev(activateExpr), "(the journal is on)", await H.ev(activateExpr));
  for (const how of ["the page reloaded", "the tab closed"]) {
    await start();
    await write("b");
    await type(" MINE");
    await sleep(900);
    await type(" LAST");
    await ends[how]().catch(() => {});
    await sleep(300);
    check(node(await again(), "b").text === "a second note MINE LAST", `under the journal, ${how} with a note open: all of it is there at the next opening`, node(await again(), "b").text);
    await saved();
    check(node(await file(), "b").text === "a second note MINE LAST", "…and in the file");
    check(await A.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-workspace-pending")).length`) === 0, "…and no copy is left over");
  }
  const thrown = errors.flat();
  check(!thrown.length, "no error on any page", thrown.slice(0, 3));
} catch (e) { fails.push("threw: " + (e?.stack ?? e)); }
finally { chrome.kill(); stop(); await sleep(300); try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {} }
if (fails.length) { for (const f of fails) console.log("FAIL " + f); console.log(`${fails.length} of ${checks} failed`); process.exit(1); }
console.log(`ok: what is typed on a board is kept as it is typed (${checks} checks)`);
process.exit(0);
