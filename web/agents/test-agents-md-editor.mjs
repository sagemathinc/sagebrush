// ci: web-runner-sync.1 order=56 runner=bun chrome
// The new Markdown editor (web/mdedit) as the Agents page's message box (page/md-composer.ts, md-editor.ts), on with
// ?ui=next&editor=new: fetched only when the person starts to write, it takes over what's typed, the caret and the focus;
// then the send keys, drafts by chat, the @ menu, an image put where the caret is, shown and resized there and shown in the message sent, formulas, the …
// menu, the grip on the box's top edge, and the source view. What's sent is what was typed, blank ends aside (as in the
// plain box). A touch screen, ?editor=plain, and a page whose file can't be fetched keep the
// plain box.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-md-editor.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0, n = 0;
const ok = (c, msg, detail) => { n++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`;
const B = await browser();
const JS = JSON.stringify;
const until = async (P, x, ms = 8000) => { const t = Date.now(); for (;;) { if (await P.ev(x)) return true; if (Date.now() - t > ms) return false; await sleep(40); } };
const type = (P, text) => P.send("Input.insertText", { text });
const press = async (P, key, mods = 0, code = key, vk = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowLeft: 37, Home: 36, End: 35, z: 90 }[key]) => {
  const text = key === "Enter" ? "\r" : key.length === 1 && !(mods & 6) ? key : undefined;
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers: mods, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
  await P.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers: mods, windowsVirtualKeyCode: vk });
};
const CTRL = 2, SHIFT = 8;
const fetched = (P) => P.ev(`performance.getEntriesByType("resource").some((r) => r.name.includes("md-editor.js"))`);
const shown = (P) => P.ev(`!!document.querySelector("#editor .me")`);
const store = (P, what) => P.ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return (${what})(r); })()`);
const chat = (P) => store(P, "(r) => r.current");
const draft = async (P, id) => { await sleep(450); return P.ev(`JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${JS(id)}] ?? ""`); };
const fresh = async (P) => { await until(P, `!!document.querySelector("#editor .mb-block, #editor textarea, #editor .me-c")`); await P.ev(`(document.querySelector("#new").click(), true)`); await sleep(400); await until(P, `(document.querySelector("#editor textarea, #editor .me-c")?.focus(), document.querySelector("#editor").contains(document.activeElement))`, 3000); return chat(P); };
const sent = (P) => store(P, `(r) => (r.threads.find((t) => t.id === r.current)?.entries ?? []).filter((e) => e.kind === "user").map((e) => e.text)`);
/** A picture of w × h pixels, as a PNG file's bytes. */
const png = (w, h) => {
  const crc = (u) => { let c = ~0; for (const b of u) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.alloc(1 + w * 3, 0x60); row[0] = 0;
  return [...Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), part("IEND", Buffer.alloc(0))])];
};
const paste = (P, bytes, name) => P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JS(bytes)})], ${JS(name)}, { type: "image/png" })); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
const mid = (P, sel) => P.ev(`(() => { const r = document.querySelector(${JS(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const mouse = (P, type, x, y) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const click = async (P, sel) => { const { x, y } = await mid(P, sel); await mouse(P, "mousePressed", x, y); await mouse(P, "mouseReleased", x, y); await sleep(80); };
const drag = async (P, sel, dx, dy) => { const { x, y } = await mid(P, sel); await mouse(P, "mousePressed", x, y); for (const k of [0.3, 0.7, 1]) await mouse(P, "mouseMoved", x + dx * k, y + dy * k); await mouse(P, "mouseReleased", x + dx, y + dy); await sleep(120); };
/** The box pressed (the mouse let go too), so that the editor is fetched. */
const wake = (P) => P.ev(`(() => { const e = document.querySelector("#editor textarea, #editor .mb-block"); for (const t of ["pointerdown", "pointerup"]) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); return true; })()`);
/** A page with the editor taken over, in a new chat; the chat's id. */
const begin = async (P, q = "?ui=next&editor=new&speed=20") => { await P.navigate(`${site}/agents/${q}`); await sleep(1200); const id = await fresh(P); return id; };

try {
  const P = await B.tab();
  let id = await begin(P);
  ok(!(await fetched(P)) && !(await shown(P)) && (await P.ev(`!!document.querySelector("#editor textarea")`)), "the page comes up with the plain box, and hasn't fetched the editor");
  await press(P, "H", 0, "KeyH", 72);
  await type(P, "ello **bold** and $x^2$");
  ok(await until(P, `!!document.querySelector("#editor .me")`), "the first key: the editor is fetched and takes the box over");
  await type(P, " end");
  ok((await draft(P, id)) === "Hello **bold** and $x^2$ end", "what was typed before, meanwhile and after: all there, in order", await draft(P, id));
  ok(await P.ev(`document.querySelector("#editor .me strong")?.textContent === "bold" && !!document.querySelector("#editor .me .katex")`), "shown as it will look: bold, and the formula drawn");
  await press(P, "Enter", SHIFT);
  await until(P, `document.querySelector("#editor .me-c")?.textContent.trim() === ""`);
  ok((await sent(P)).at(-1) === "Hello **bold** and $x^2$ end", "Shift+Enter sends it, to the letter", await sent(P));
  ok(await P.ev(`document.querySelector("#editor .me").contains(document.activeElement)`), "…the box empty, the caret still in it");
  await press(P, "z", CTRL, "KeyZ");
  ok((await draft(P, id)) === "", "Ctrl+Z doesn't bring back what was sent", await draft(P, id));

  // ---- the keyboard alone: Tab leaves the box, Shift+Tab goes back into it; before the editor is there too
  { const into = `!!document.activeElement.closest("#editor")`, tab = (mods) => press(P, "Tab", mods, "Tab", 9);
    await type(P, "kept words"); await tab(0); await sleep(150);
    const out = await P.ev(into); await tab(SHIFT); await sleep(150);
    ok(!out && (await P.ev(into)) && (await P.ev(`document.activeElement.getAttribute("role") + " " + document.activeElement.getAttribute("aria-label")`)) === "textbox Message", "Tab leaves the editor, Shift+Tab goes back into it", { out });
    await sleep(500); await P.reload(); await sleep(1300);
    const plain = !(await shown(P));
    await P.ev(`(document.querySelector("#attach-add").focus(), true)`); await sleep(150); await tab(SHIFT); await sleep(150);
    ok(plain && (await until(P, into, 3000)), "…and into the box that's there before the editor is", { plain, at: await P.ev(`document.activeElement.outerHTML.slice(0, 200)`) });
  }

  // Hold the editor download. In source view even a list marker can be selected.
  for (const [source, find] of [[false, true], [true, true], [true, false]]) {
    if (source) await P.ev(`(localStorage.setItem("sagebrush-md-source", "1"), true)`);
    let held = false;
    const T = await B.tab();
    const paused = (m) => { if (m.sessionId === T.sessionId && m.method === "Fetch.requestPaused") held = true; };
    B.handlers.add(paused);
    await T.send("Fetch.enable", { patterns: [{ urlPattern: "*md-editor.js*" }] });
    id = await begin(T);
    await wake(T); await type(T, source ? "- hello" : "first second");
    await T.ev(`(document.querySelector("#editor textarea").setSelectionRange(0, ${source ? 2 : 5}), true)`);
    if (find) await press(T, "f", CTRL, "KeyF", 70);
    for (let i = 0; !held && i < 100; i++) await sleep(20);
    await T.send("Fetch.disable");
    B.handlers.delete(paused);
    const loaded = await until(T, `!!document.querySelector("#editor ${source ? ".me-rawt" : ".me-c"}")`);
    const finding = await T.ev(`document.activeElement.matches(".sb-find input")`);
    if (find) await press(T, "Escape");
    await type(T, "X");
    const text = await draft(T, id);
    ok(held && loaded && finding === find && text === (source ? "Xhello" : "X second"),
      `selection while ${source ? "source" : "rich text"} loads${find ? " with Find open" : ""}`, { held, loaded, finding, text });
    await B.send("Target.closeTarget", { targetId: T.targetId });
  }
  await P.ev(`(localStorage.removeItem("sagebrush-md-source"), true)`);

  // Find borrows the focus from the draft. Replacing the selection afterwards must edit the same words.
  for (const mode of ["the plain box", "rich text", "Markdown source"]) {
    const source = mode === "Markdown source";
    id = await begin(P, mode === "the plain box" ? "?ui=next&editor=plain&speed=20" : undefined);
    if (mode !== "the plain box") { await wake(P); await until(P, `!!document.querySelector("#editor .me")`); }
    if (source) await click(P, "#md-plain");
    await type(P, "first second");
    await press(P, "Home");
    await press(P, "ArrowRight", CTRL | SHIFT, "ArrowRight", 39);
    await press(P, "f", CTRL, "KeyF", 70);
    const found = await P.ev(`document.activeElement.matches(".sb-find input")`);
    await press(P, "Escape");
    await type(P, "new");
    const after = await draft(P, id);
    ok(found && after === "new second", `Find then Escape keeps the selection in ${mode}`, { found, after });
    if (mode === "the plain box") {
      id = await fresh(P);
      await type(P, "First.\n\nSecond.");
      await press(P, "ArrowLeft"); await press(P, "ArrowUp", SHIFT, "ArrowUp", 38);
      await press(P, "f", CTRL, "KeyF", 70);
      const finding = await P.ev(`document.activeElement.matches(".sb-find input")`);
      await press(P, "Escape"); await type(P, "X");
      const text = await draft(P, id);
      ok(finding && text === "First.\nX.", "Find keeps a selection starting inside the paragraph break", text);
      id = await fresh(P);
      await type(P, "- one\n- two");
      await press(P, "ArrowLeft");
      for (let i = 0; i < 3; i++) await press(P, "ArrowLeft", SHIFT);
      await press(P, "f", CTRL, "KeyF", 70);
      const listFind = await P.ev(`document.activeElement.matches(".sb-find input")`);
      await press(P, "Escape"); await type(P, "X");
      const list = await draft(P, id);
      ok(listFind && list === "- one\n-Xo", "Find keeps the draft in one field while editing a list marker", list);
    }
    if (!source) {
      id = await fresh(P);
      const plain = mode === "the plain box";
      if (plain) {
        await type(P, "first"); await press(P, "Enter"); await type(P, "second");
        await press(P, "a", CTRL, "KeyA", 65);
      } else {
        await type(P, "> hello"); await press(P, "ArrowDown");
      }
      await press(P, "f", CTRL, "KeyF", 70);
      const finding = await P.ev(`document.activeElement.matches(".sb-find input")`);
      await press(P, "Escape"); await type(P, "X");
      const text = await draft(P, id);
      ok(finding && text === (plain ? "X" : "> hello\n\nX"), plain ? "Find keeps both selected paragraphs" : "Find keeps the caret below a quote", text);
    }
    if (source) {
      await press(P, "End");
      await press(P, "ArrowLeft", CTRL | SHIFT);
      await press(P, "f", CTRL, "KeyF", 70);
      await type(P, "xyz");
      await press(P, "Escape");
      await press(P, "ArrowLeft", SHIFT);
      await type(P, "draft");
      const extended = await draft(P, id);
      ok(extended === "newdraft", "Escape preserves the moving end of a backward source selection", { extended });
    }
    if (source) await click(P, "#md-plain");
  }

  // ---- Enter is a new line; a list goes on
  id = await fresh(P);
  await type(P, "- one"); await press(P, "Enter"); await type(P, "two");
  ok((await draft(P, id)) === "- one\n- two" && (await sent(P)).length === 0, "Enter: a new list item, nothing sent", await draft(P, id));
  // ---- drafts, by chat
  const other = await fresh(P);
  await type(P, "for the other chat");
  await P.ev(`(document.querySelector('#threads [data-thread=${JS(id)}]')?.click(), true)`);
  await sleep(500);
  const back = await chat(P);
  ok(back === id && (await P.ev(`document.querySelectorAll("#editor .me li").length`)) === 2 && (await draft(P, other)) === "for the other chat", "another chat: its own draft; back: this one's", { back, id });
  await press(P, "z", CTRL, "KeyZ");
  ok(!(await draft(P, id)).includes("other"), "…and Ctrl+Z never brings the other chat's words here", await draft(P, id));
  await P.reload(); await sleep(1300);
  await wake(P);
  await until(P, `!!document.querySelector("#editor .me")`);
  ok((await P.ev(`document.querySelectorAll("#editor .me li").length`)) >= 1, "after a reload: the draft, in the editor");

  // ---- the @ menu
  id = await fresh(P);
  await type(P, "see @");
  ok(await until(P, `!!document.querySelector(".at-menu")`, 3000), "@ opens the files menu");
  await press(P, "Escape");
  ok(!(await P.ev(`!!document.querySelector(".at-menu")`)) && (await draft(P, id)) === "see @", "Escape closes it, the text as it was");
  // ---- an image, where the caret is: shown there, resized with its grip, and shown in the message sent
  id = await fresh(P);
  await type(P, "before after");
  for (let i = 0; i < 5; i++) await press(P, "ArrowLeft");
  await paste(P, png(300, 200), "shot [1].png");
  ok(await until(P, `document.querySelector("#editor .me-im img")?.naturalWidth === 300`), "a pasted image: shown in the box", await P.ev(`document.querySelector("#editor").innerHTML.slice(0, 600)`));
  const d5 = await draft(P, id), path5 = /\((\/Attachments\/[^)]+)\)/.exec(d5)?.[1] ?? "";
  ok(new RegExp(`^before !\\[shot 1 \\.png\\]\\(/Attachments/${id}/[0-9a-f]{24}\\.png\\) ?after$`).test(d5), "…saved in the chat's folder, its Markdown where the caret was, one step to undo", d5);
  ok(await P.ev(`document.querySelector("#editor .me-im img").src.startsWith("blob:") && !performance.getEntriesByType("resource").some((r) => r.name.includes("/Attachments/"))`), "…from memory: the site is never asked for it");
  // (a wide one: all of it in the box, its grip too, with nothing to scroll sideways)
  { const w = await fresh(P); await type(P, "w "); await paste(P, png(1300, 330), "wide.png");
    ok(await until(P, `document.querySelector("#editor .me-im img")?.naturalWidth === 1300`), "a wide picture");
    ok(await P.ev(`(() => { const b = document.querySelector("#editor"), r = b.getBoundingClientRect(), i = document.querySelector("#editor .me-im"), g = i.querySelector(".me-grip").getBoundingClientRect(); i.classList.add("me-sel"); return b.scrollWidth <= b.clientWidth && g.right <= r.left + b.clientWidth - 8 && i.getBoundingClientRect().left - 3 >= r.left; })()`), "…all of it seen, its grip in reach", await P.ev(`[document.querySelector("#editor").scrollWidth, document.querySelector("#editor").clientWidth, document.querySelector("#editor .me-im").offsetWidth]`));
    void w; await P.ev(`(document.querySelector('#threads [data-thread="${id}"]').click(), true)`); await sleep(400); }
  // (its grip, dragged 100 to the left)
  await drag(P, "#editor .me-im .me-grip", -100, 0);
  const d6 = await draft(P, id), w6 = Number(/ width="(\d+)">/.exec(d6)?.[1]);
  ok(d6.includes(`<img src="${path5}" alt="shot 1 .png"`) && Math.abs(w6 - 200) <= 2, "its grip dragged: its width in the text", d6);
  await press(P, "Enter", SHIFT);
  ok(await until(P, `(() => { const i = [...document.querySelectorAll("#log .user .bubble img")].at(-1); return i?.naturalWidth === 300 && Math.abs(i.clientWidth - ${w6}) <= 1; })()`), "sent: the message shows the picture, at that width", await P.ev(`[...document.querySelectorAll("#log .user .bubble")].at(-1)?.innerHTML`));
  ok((await sent(P)).at(-1) === d6.trim(), "…and the agent gets the text with its path", await sent(P));
  // (after a reload the draft's picture and the message's are read from this browser's files again)
  await type(P, "again "); await paste(P, png(120, 80), "b.png");
  await until(P, `!!document.querySelector("#editor .me-im img")?.naturalWidth`);
  await sleep(500);
  await P.reload(); await sleep(1300);
  ok(await until(P, `[...document.querySelectorAll("#log .user .bubble img")].at(-1)?.naturalWidth === 300`), "after a reload: the message's picture");
  await wake(P);
  ok(await until(P, `document.querySelector("#editor .me-im img")?.naturalWidth === 120`), "…and the draft's");
  // (a path that isn't an attached picture: its words only, and nothing asked of the site)
  id = await fresh(P);
  await type(P, "x ![no](/private/a.png) ![gone](/Attachments/x/y.png) z");
  await press(P, "Enter", SHIFT); await sleep(500);
  ok(await P.ev(`(() => { const b = [...document.querySelectorAll("#log .user .bubble")].at(-1); return !b.querySelector("img") && /x no gone z/.test(b.textContent) && !performance.getEntriesByType("resource").some((r) => /Attachments|private/.test(r.name)); })()`), "any other path: its words, nothing asked of the site");

  // ---- "…": the one menu
  id = await fresh(P);
  const item = async (k) => { await click(P, "#md-format"); await click(P, `.me-menu [data-k=${k}]`); };
  ok(await P.ev(`(() => { const top = document.querySelector("#editor").getBoundingClientRect().top; return ![...document.querySelectorAll(".composer button")].some((b) => b.offsetWidth && b.getBoundingClientRect().top < top) && !document.querySelector(".me-menu"); })()`), "no buttons over the text; the menu closed");
  await type(P, "word");
  for (let i = 0; i < 4; i++) await press(P, "ArrowLeft", SHIFT);
  await item("strong");
  ok((await draft(P, id)) === "**word**" && (await P.ev(`document.querySelector("#editor .me").contains(document.activeElement) && !document.querySelector(".me-menu")`)), "Bold: the words selected are bold, the menu gone, the caret still in the box", await draft(P, id));
  await click(P, "#md-format");
  ok(await P.ev(`(() => { const r = document.querySelector(".me-menu").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && !document.querySelector(".me-menu [data-k=file]"); })()`), "all of the menu is on the page; no file item (+ is there)");
  await press(P, "Escape");
  ok(await P.ev(`!document.querySelector(".me-menu") && document.querySelector("#editor .me").contains(document.activeElement)`), "Escape closes it");
  await P.reload(); await sleep(1300);
  ok(await P.ev(`!!document.querySelector("#md-format").offsetWidth && !document.querySelector("#editor .me")`), "after a reload … is there before the editor is");
  await click(P, "#md-format");
  ok(await until(P, `!!document.querySelector("#editor .me") && !!document.querySelector(".me-menu")`, 4000), "…and pressed then, it opens with the editor");
  await press(P, "Escape");

  // ---- the grip on the box's top edge
  id = await fresh(P);
  await P.ev(`(() => { const dt = new DataTransfer(); dt.setData("text/plain", Array.from({ length: 12 }, (_, i) => "line " + i).join("\\n\\n")); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(300);
  const H = () => P.ev(`document.querySelector("#editor").clientHeight`), h0 = await H(), log0 = await P.ev(`document.querySelector("#log").clientHeight`);
  await drag(P, "#composer-grip", 0, 120);
  const h1 = await H();
  ok(Math.abs(h0 - 120 - h1) <= 2 && (await P.ev(`document.querySelector("#log").clientHeight`)) >= log0 + 115 && (await P.ev(`document.querySelector("#editor").scrollHeight`)) > h1 + 50, "the grip dragged down: the box smaller, its text scrolling in it, more of the chat", { h0, h1 });
  await type(P, " end");
  ok(await P.ev(`(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(), b = document.querySelector("#editor").getBoundingClientRect(); return r.top >= b.top - 2 && r.bottom <= b.bottom + 2; })()`), "…typing goes on in sight");
  const one = 60; // (a line, and its room)
  await press(P, "Enter", SHIFT); await sleep(500);
  ok((await H()) < one, "sent: the box is a line tall again", await H());
  id = await fresh(P);
  await type(P, "short");
  await drag(P, "#composer-grip", 0, -150);
  ok((await H()) >= 160, "dragged up past its text: that tall", await H());
  await press(P, "Enter", SHIFT); await sleep(500);
  ok((await H()) < one, "sent: a line tall again", await H());
  await type(P, "short");
  ok((await H()) < one, "…and the next message starts so", await H());
  await drag(P, "#composer-grip", 0, -150);
  await P.ev(`(document.querySelector("#composer-grip").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
  ok((await H()) < one, "a double click: as tall as its text again", await H());
  await drag(P, "#composer-grip", 0, -150);
  id = await fresh(P);
  ok((await H()) < one, "another chat: as tall as its text", await H());
  for (const n of [0, 12]) await P.ev(`(() => { const dt = new DataTransfer(); dt.setData("text/plain", Array.from({ length: 12 }, (_, i) => "line " + (i + ${n})).join("\\n\\n") + "\\n\\n"); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(300);
  ok(await P.ev(`(() => { const h = document.querySelector(".composer").getBoundingClientRect().height / innerHeight; return h > 0.42 && h < 0.6; })()`), "a long text: the box grows to about half the window, no more", await P.ev(`document.querySelector(".composer").getBoundingClientRect().height / innerHeight`));

  // ---- …and @ finds it
  id = await fresh(P);
  await type(P, "look at @");
  await type(P, "png");
  ok(await until(P, `!!document.querySelector(".at-menu .at-file.on")`, 6000), "@ and a part of a file's name: it's listed");
  const addr = await P.ev(`document.querySelector(".at-menu .at-file.on")?.dataset.addr ?? ""`);
  await press(P, "Enter");
  await type(P, "please");
  ok(addr.startsWith("browser:/Attachments/") && (await draft(P, id)) === `look at ${addr} please` && (await sent(P)).length === 0, "Enter puts its address in the text, the caret after it, and sends nothing", { d: await draft(P, id), addr });
  await press(P, "z", CTRL, "KeyZ"); await press(P, "z", CTRL, "KeyZ");
  ok(/@/.test(await draft(P, id)), "…and Ctrl+Z takes it back", await draft(P, id));

  // ---- the source view
  id = await fresh(P);
  await type(P, "a *b* c");
  await item("source");
  ok(await until(P, `document.querySelector("#editor .me textarea")?.value === "a *b* c"`, 3000), "the source, one press away");
  for (let i = 0; i < 1; i++) await press(P, "ArrowLeft", SHIFT);
  await item("strong");
  ok((await draft(P, id)) === "a *b* **c**" && (await P.ev(`document.activeElement === document.querySelector("#editor .me textarea")`)), "…the menu works there too", await draft(P, id));
  await item("strong"); await press(P, "End");
  await type(P, "!");
  ok((await draft(P, id)) === "a *b* c!", "…written in", await draft(P, id));
  await press(P, "Enter", SHIFT);
  await sleep(500);
  ok((await sent(P)).at(-1) === "a *b* c!", "…and sent with the same key", await sent(P));
  await item("source");
  ok(await until(P, `!!document.querySelector("#editor .me-c")`, 3000), "…and back");

  // ---- exact text, for what a composer sees most
  for (const t of ["```python\nx = 1\n\n  y  \n```\nafter", "| a | b |\n|---|---|\n| 1 | 2 |", "<div>raw</div>\n\ntext  \nbreak", "$$\\int_0^1 x\\,dx$$", "1. a\n   - b\n2. c", "tab\there and trailing   "]) {
    id = await fresh(P);
    await P.ev(`(() => { const dt = new DataTransfer(); dt.setData("text/plain", ${JS(t)}); dt.setData("text/x-sagebrush-markdown", ${JS(t)}); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(150);
    await press(P, "Enter", SHIFT);
    await sleep(500);
    const got = (await sent(P)).at(-1);
    ok(got === t || got === t.trim(), `sent as it was: ${JS(t).slice(0, 40)}`, got);
  }
  ok(P.console.filter((l) => /error/i.test(l)).length === 0, "nothing in the console", P.console.slice(-3));

  // ---- a formula in the box reads as in the message sent: the chat's macros too
  id = await fresh(P);
  await type(P, "here $\\QQ$ now");
  ok(await until(P, `(() => { const k = document.querySelector("#editor .katex-html"); return !!k && !/QQ/.test(k.textContent); })()`), "a macro the chats have is drawn in the box", await P.ev(`document.querySelector("#editor .me-c")?.textContent`));
  // (…and the draft's own: every formula in it, also one written before the definition; without it again, as before)
  const drawn = (x) => P.ev(`[...document.querySelectorAll("${x} .katex-html")].filter((k) => !k.closest(".me-src")).map((k) => k.textContent).join("|")`);
  const only = (words) => until(P, `(() => { const k = [...document.querySelectorAll("#editor .katex-html")].filter((x) => !x.closest(".me-src")).map((x) => x.textContent); return ${words}; })()`, 4000);
  id = await fresh(P);
  await type(P, "First $s=\\eps$ now");
  ok(await only(`k.length === 1 && k[0] === "s=ε"`), "\\eps, as built in", await drawn("#editor"));
  await type(P, ". Set $\\def\\eps{0.01}r=\\eps$ too");
  ok(await only(`k.join("|") === "s=0.01|r=0.01"`), "a macro the draft defines itself is used in all its formulas", await drawn("#editor"));
  const inDraft = await drawn("#editor");
  await press(P, "Enter", SHIFT); await sleep(600);
  ok(await until(P, `[...document.querySelectorAll("#log .user .katex-html")].map((k) => k.textContent).join("|") === ${JS(inDraft)}`, 4000), "…as in the message sent", await drawn("#log .user"));
  id = await fresh(P);
  await type(P, "First $s=\\eps$ now");
  ok(await only(`k.join("|") === "s=ε"`), "…and in no other chat's box", await drawn("#editor"));

  // ---- the draft's blank lines are there after a reload; a picture picked, or pasted, before anything else
  id = await fresh(P);
  await item("source");
  await type(P, "\n\nlast paragraph\n\n"); await sleep(500);
  const blank = await draft(P, id);
  await P.reload(); await sleep(1300); await wake(P);
  ok(blank === "\n\nlast paragraph\n\n" && await until(P, `document.querySelector("#editor .me textarea")?.value === ${JS(blank)}`), "a draft's blank lines at its ends are there after a reload", await P.ev(`document.querySelector("#editor textarea")?.value`));
  // (typed first, before the editor is there: the draft's blank lines stay)
  id = await fresh(P);
  await type(P, "\n# Title\n\n"); await sleep(500);
  await P.reload(); await sleep(1300);
  await P.ev(`(document.querySelector("#editor textarea") ?? (document.querySelector("#editor .mb-block").click(), document.querySelector("#editor textarea")))?.focus(), true`);
  await P.ev(`(() => { const t = document.querySelector("#editor textarea"), k = t.value.trimEnd().length; t.setSelectionRange(k, k); return true; })()`);
  const before = await shown(P);
  await press(P, "x", 0, "KeyX", 88);
  ok(!before && await until(P, `document.querySelector("#editor .me textarea")?.value === "\\n# Titlex\\n\\n"`) && (await draft(P, id)) === "\n# Titlex\n\n", "a saved draft gone on with by typing at once: its blank lines are still there", [await P.ev(`document.querySelector("#editor textarea")?.value`), await draft(P, id)]);
  await type(P, "y");
  ok((await draft(P, id)) === "\n# Titlexy\n\n", "…and the caret is where it was", await draft(P, id));
  await item("source");
  id = await fresh(P);
  await P.reload(); await sleep(1300);
  await P.ev(`(async () => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JS(png(90, 60))})], "p.png", { type: "image/png" })); document.querySelector("#editor textarea, #editor .mb-block").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  ok(await until(P, `document.querySelector("#editor .me-im img")?.naturalWidth === 90`, 6000) && /^!\[p\.png\]/.test(await draft(P, id)), "a picture first, before the editor is there: shown in the box all the same", await draft(P, id));

  // ---- files on their way while the person goes on
  const slow = (ms) => P.ev(`(() => { const real = (window.realBuf ??= Blob.prototype.arrayBuffer); Blob.prototype.arrayBuffer = ${ms} ? async function () { await new Promise((r) => setTimeout(r, ${ms})); return real.call(this); } : real; return true; })()`);
  const goTo = async (x) => { await P.ev(`(document.querySelector('#threads [data-thread="${x}"]')?.click(), true)`); await sleep(400); if ((await chat(P)) !== x) throw new Error(`chat ${x} didn't open`); };
  const pasteAll = (l) => P.ev(`(() => { const dt = new DataTransfer(); for (const [b, n] of ${JS(l)}) dt.items.add(new File([new Uint8Array(b)], n, { type: "image/png" })); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  const pics = (d) => (d.match(/!\[/g) ?? []).length;
  {
    const from = await fresh(P); await type(P, "two of them ");
    await slow(500); await pasteAll([[png(40, 30), "one.png"], [png(50, 30), "two.png"]]);
    await press(P, "Enter", SHIFT); await sleep(100);
    ok((await sent(P)).length === 0 && (await P.ev(`/still being added/.test(document.body.innerText)`)), "sent while they are being saved: it waits, and says so", await sent(P));
    const to = await fresh(P); await type(P, "meanwhile here");
    await press(P, "Enter", SHIFT);
    ok(await until(P, `/meanwhile here/.test(document.querySelector("#log").innerText)`, 3000), "…another chat's message is sent all the same", await sent(P));
    await type(P, "and on"); await sleep(1300);
    const [d1, d2] = [await draft(P, from), await draft(P, to)];
    ok(pics(d1) === 2 && d1.split(`/Attachments/${from}/`).length === 3 && d1.startsWith("two of them") && d2 === "and on", "two pictures, the chat left while the first is saved: both in their own chat's draft and folder, none here", [d1, d2]);
    // (away and back again before they're saved)
    const there = await fresh(P); await type(P, "stay "); await pasteAll([[png(41, 30), "three.png"]]);
    await goTo(to); await goTo(there); await sleep(900);
    const d3 = await draft(P, there);
    ok(pics(d3) === 1 && d3.startsWith("stay"), "left and come back to while it's saved: it's in the draft, once", d3);
    await slow(0);
    // (too many at once)
    const many = await fresh(P); await pasteAll(Array.from({ length: 9 }, (_, i) => [png(10 + i, 10), `n${i}.png`])); await sleep(600);
    ok((await draft(P, many)) === "" && (await P.ev(`/At most 8 images at once/.test(document.body.innerText)`)), "nine at once: none, and it says how many may be", await draft(P, many));
  }
  // ---- undo stays in its chat, also where one's text begins as the other's
  {
    const a1 = await fresh(P); await type(P, "Hi"); const b1 = await fresh(P); await type(P, "Hi there"); await sleep(400);
    await goTo(a1); await goTo(b1); await P.ev(`(document.querySelector("#editor .me-c").focus(), true)`);
    await press(P, "z", CTRL, "KeyZ");
    ok((await draft(P, b1)) === "Hi there" && (await draft(P, a1)) === "Hi", "a chat whose draft begins as the last one's: Ctrl+Z does nothing to it", [await draft(P, b1), await draft(P, a1)]);
  }
  // ---- keys: Escape puts the paste's choices away and stops nothing; Tab leaves the box, but for a list
  {
    id = await fresh(P);
    await P.ev(`(() => { window.stops = 0; document.querySelector("#stop").addEventListener("click", () => window.stops++, true); const dt = new DataTransfer(); dt.setData("text/html", "<p>a <b>b</b></p>"); dt.setData("text/plain", "a b"); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    const bar = await until(P, `!!document.querySelector("#editor .me-bar, .composer .me-bar")`, 2000), file = await P.ev(`[...document.querySelectorAll(".me-bar button")].map((b) => b.textContent).join()`);
    await P.ev(`(window.addEventListener("keydown", (e) => { if (e.key === "Escape") window.prevented = e.defaultPrevented; }, { once: true }), true)`);
    await press(P, "Escape");
    ok(bar && !(await P.ev(`!!document.querySelector(".me-bar")`)) && (await P.ev(`window.prevented`)) === true && (await draft(P, id)) === "a **b**", "Escape: the choices for what was pasted go, the text stays, and the page takes the key for nothing else", [bar, await draft(P, id)]);
    ok(!/File/.test(file), "no \"File\" among them where the chat takes only pictures", file);
    await press(P, "Tab", 0, "Tab", 9);
    ok((await draft(P, id)) === "a **b**" && !(await P.ev(`document.querySelector("#editor").contains(document.activeElement)`)), "Tab leaves the box, the text as it was", await draft(P, id));
    id = await fresh(P); await type(P, "- one"); await press(P, "Enter"); await type(P, "two"); await press(P, "Tab", 0, "Tab", 9);
    ok(/^- one\n {2,4}- two$/.test(await draft(P, id)) && (await P.ev(`document.querySelector("#editor").contains(document.activeElement)`)), "…in a list it indents", await draft(P, id));
  }
  // ---- Escape where Tab indents: the way out by keyboard, which stops nothing; a second one is the page's
  {
    id = await fresh(P); await type(P, "- one");
    const esc = async () => { await P.ev(`(window.addEventListener("keydown", (e) => { window.prevented = e.defaultPrevented; }, { once: true }), true)`); await press(P, "Escape"); return P.ev(`window.prevented`); };
    const first = await esc(), second = await esc();
    await press(P, "Tab", 0, "Tab", 9);
    ok(first === true && second === false && (await draft(P, id)) === "- one" && !(await P.ev(`document.querySelector("#editor").contains(document.activeElement)`)), "in a list: Escape, then Tab leaves; the first Escape isn't the page's, a second is", [first, second, await draft(P, id)]);
  }
  // ---- …but not once the box was left and come back to: Tab is the list's again
  {
    id = await fresh(P); await type(P, "- one"); await press(P, "Enter"); await type(P, "two"); await press(P, "Escape");
    await P.ev(`(() => { const c = document.querySelector("#editor .me-c"); c.blur(); c.focus(); return true; })()`);
    await press(P, "Tab", 0, "Tab", 9);
    ok(/^- one\n {2,4}- two$/.test(await draft(P, id)) && (await P.ev(`document.querySelector("#editor").contains(document.activeElement)`)), "Escape, the box left and come back to: Tab indents", await draft(P, id));
  }
  // ---- a drop on a part of the editor that isn't its text
  {
    id = await fresh(P);
    const kept = await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JS(png(33, 22))})], "drop.png", { type: "image/png" })); const e = new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }); document.querySelector("#editor .me").dispatchEvent(e); return e.defaultPrevented; })()`);
    await sleep(500);
    ok(kept && pics(await draft(P, id)) === 1, "a file dropped beside the text: attached, never opened in the page's place", [kept, await draft(P, id)]);
    // (the chat around the box takes files too: each one is attached once, wherever it's dropped)
    for (const [i, [at, where]] of [["#editor .me-c", "in the text"], ["#log", "on the conversation"]].entries()) {
      id = await fresh(P);
      await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JS(png(35 + i, 22))})], "drop.png", { type: "image/png" })); document.querySelector("${at}").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true })); return true; })()`);
      await sleep(700);
      ok(pics(await draft(P, id)) === 1, `a file dropped ${where}: attached once`, await draft(P, id));
    }
    // (a file with a text beside it: what Finder and Office put there)
    id = await fresh(P); await slow(700);
    await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JS(png(34, 22))})], "both.png", { type: "image/png" })); dt.setData("text/plain", "both.png"); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(100); await press(P, "Enter", SHIFT); await sleep(100);
    ok((await sent(P)).length === 0, "a paste with a file and a text, sent before the file is saved: it waits", await sent(P));
    await sleep(1000); await slow(0);
    ok(pics(await draft(P, id)) === 1 && /both\.png/.test(await draft(P, id)), "a paste with a file and a text: neither is lost", await draft(P, id));
  }
  // ---- an input method at work while words come in from elsewhere
  {
    id = await fresh(P); await type(P, "typed ");
    const away = await (async () => { await slow(500); await pasteAll([[png(35, 20), "ime.png"]]); const x = await chat(P); await fresh(P); await goTo(x); await P.ev(`(document.querySelector("#editor .me-c").focus(), true)`); return x; })();
    await P.send("Input.imeSetComposition", { text: "か", selectionStart: 1, selectionEnd: 1 });
    await sleep(900);
    const during = await draft(P, away);
    await P.send("Input.insertText", { text: "漢" }); await sleep(300); await slow(0);
    const after = await draft(P, away);
    ok(away === id && pics(during) === 1 && pics(after) === 1 && after.includes("漢") && after.startsWith("typed"), "a picture's line comes while an input method is at work: kept, and so is what's being written", [during, after]);
  }

  // (…and in the box it was pasted in, still open: the letters being written aren't broken off)
  {
    id = await fresh(P); await type(P, "here "); await slow(500); await pasteAll([[png(36, 20), "ime2.png"]]);
    await P.send("Input.imeSetComposition", { text: "か", selectionStart: 1, selectionEnd: 1 });
    await sleep(900);
    const waits = !(await P.ev(`!!document.querySelector("#editor .me-im img")`));
    await P.send("Input.imeSetComposition", { text: "かん", selectionStart: 2, selectionEnd: 2 });
    await P.send("Input.insertText", { text: "漢" }); await sleep(300); await slow(0);
    const d = await draft(P, id);
    ok(waits && pics(d) === 1 && d.replace(/!\[.*?\)/, "").replace(/\s+/g, " ").trim() === "here 漢", "…in the box it was pasted in: the picture waits until the letters are done", [waits, d]);
  }

  // ---- the editor takes over between two presses, never under one
  {
    const T = await B.tab(); id = await begin(T);
    await type(T, "all of this goes"); await sleep(500);
    ok(!(await fetched(T)), "(words put there with no key: the editor isn't fetched yet)");
    await press(T, "a", CTRL, "KeyA", 65);
    await until(T, `!!document.querySelector("#editor .me")`);
    await type(T, "X");
    ok((await draft(T, id)) === "X", "all of it selected as the editor takes over: still selected in it", await draft(T, id));
    const U = await B.tab(); await begin(U); await U.ev(`(document.querySelector("#new").focus(), true)`); // (a press on the box takes the focus from there)
    const { x, y } = await mid(U, "#editor textarea, #editor .mb-block, #editor .mb");
    await mouse(U, "mousePressed", x, y); await until(U, `performance.getEntriesByType("resource").some((r) => r.name.includes("md-editor.js"))`); await sleep(500);
    const under = await shown(U);
    await mouse(U, "mouseReleased", x, y);
    const then = await until(U, `!!document.querySelector("#editor .me")`), uid = await chat(U);
    await type(U, "pressed");
    ok(!under && then && (await draft(U, uid)) === "pressed", "the mouse held while the editor arrives: it waits, and the box has the caret", [under, then, await draft(U, uid)]);
  }
  // ---- one of a message's pictures is gone: the other is shown at once all the same
  {
    id = await fresh(P); await type(P, "gone and here "); await pasteAll([[png(44, 30), "here.png"]]); await sleep(500);
    await type(P, ` ![gone](/Attachments/${id}/ffffffffffffffffffffffff.png)`); await press(P, "Enter", SHIFT); await sleep(600);
    await P.navigate(`${site}/agents/?ui=next&speed=20&chat=${id}`);
    const t0 = Date.now(), here = await until(P, `[...document.querySelectorAll("#log .user .bubble img")].some((i) => i.naturalWidth === 44)`, 5000);
    ok(here, "a message with a picture that's gone: the other is shown at once", Date.now() - t0);
    await P.ev(`(document.querySelector("#editor textarea, #editor .mb-block")?.click(), true)`); await wake(P); await until(P, `!!document.querySelector("#editor .me")`);
  }
  // ---- an editor that breaks as it opens
  {
    const V = await B.tab();
    await V.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const add = Element.prototype.append; Element.prototype.append = function (...a) { if (window.breakIt && this.id === "editor" && a.some((x) => x?.classList?.contains("me"))) { add.apply(this, a); throw new Error("broken on purpose"); } return add.apply(this, a); }; for (const f of ["appendChild", "insertBefore"]) { const r = Node.prototype[f]; Node.prototype[f] = function (n, ...b) { const v = r.call(this, n, ...b); if (window.breakIt && this.id === "editor" && n?.classList?.contains("me")) throw new Error("broken on purpose"); return v; }; } }` });
    const vid = await begin(V); await V.ev(`(window.breakIt = true)`);
    await press(V, "p", 0, "KeyP", 80); await type(V, "lain"); await sleep(900); await type(V, " box");
    ok((await fetched(V)) && !(await shown(V)) && (await draft(V, vid)) === "plain box" && !(await V.ev(`!!document.querySelector("#md-format")`)), "an editor that breaks as it opens: the plain box stays, with all that's typed", [await shown(V), await draft(V, vid)]);
  }

  // ---- who keeps the plain box
  const Q = await B.tab();
  await Q.send("Network.enable"); await Q.send("Network.setBlockedURLs", { urls: ["*md-editor.js*"] });
  id = await begin(Q);
  await press(Q, "o", 0, "KeyO", 79); await type(Q, "ffline"); await sleep(600);
  ok(!(await shown(Q)) && (await draft(Q, id)) === "offline", "its file can't be fetched: the plain box goes on, nothing lost", await draft(Q, id));
  // ---- in the next UI it's the box without asking for it in the address, in the plain box's place to the pixel
  const D = await B.tab();
  await D.navigate(`${site}/agents/?ui=next&speed=20`); await D.ev(`(localStorage.removeItem("sagebrush-md-editor"), true)`);
  id = await begin(D, "?ui=next&speed=20");
  const spot = () => D.ev(`(() => { const c = document.querySelector("#editor .me-c"), t = document.querySelector("#editor textarea"), b = document.querySelector(".composer").getBoundingClientRect(); let y; if (c) { const r = document.createRange(); r.selectNodeContents(c.querySelector("p")); y = r.getClientRects()[0].bottom; } else { const s = getComputedStyle(t); y = t.getBoundingClientRect().top + parseFloat(s.paddingTop) + (parseFloat(s.lineHeight) + parseFloat(s.fontSize) * 1.2) / 2; } return { box: [b.top, b.height], y }; })()`);
  await D.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea").focus(), true)`); await type(D, "one"); const s0 = await spot();
  await press(D, "End"); ok(await until(D, `!!document.querySelector("#editor .me")`), "the next UI: the editor is the message box, with nothing in the address");
  await sleep(200); const s1 = await spot();
  ok(JS(s0.box) === JS(s1.box) && Math.abs(s0.y - s1.y) < 3, "…the box is as high as before, its words where they were", { s0, s1 });
  const md = () => D.ev(`({ on: document.querySelector("#md-plain").getAttribute("aria-pressed"), text: document.querySelector("#editor .me textarea")?.value ?? null, focus: document.querySelector("#editor").contains(document.activeElement), box: document.querySelector(".composer").getBoundingClientRect().height })`);
  await click(D, "#md-plain"); const m1 = await md(); await click(D, "#md-plain"); const m2 = await md();
  ok(m1.on === "true" && m1.text === "one" && m1.focus && m2.on === "false" && m2.text === null && m2.focus && m1.box === s0.box[1] && m2.box === s0.box[1], "Markdown: one click to the plain text, one back; the box keeps its height", { m1, m2 });
  await click(D, "#md-plain"); id = await begin(D, "?ui=next&speed=20");
  ok((await md()).on === "true", "…and it's kept: a page opened again says so before the editor is there");
  await press(D, "x", 0, "KeyX", 88); ok(await until(D, `!!document.querySelector("#editor .me textarea")`), "…and has the plain text at the first key");
  await D.ev(`(localStorage.removeItem("sagebrush-md-source"), localStorage.setItem("sagebrush-md-editor", "1"), true)`);
  // (chosen in another tab, before the editor is here: the button says so, and a click is the other way at once)
  id = await begin(D, "?ui=next&speed=20"); const T = await B.tab(); await T.navigate(`${site}/agents/?ui=next&speed=20`); await T.ev(`(localStorage.setItem("sagebrush-md-source", "1"), true)`);
  const told = await until(D, `document.querySelector("#md-plain").getAttribute("aria-pressed") === "true"`); await click(D, "#md-plain"); await until(D, `!!document.querySelector("#editor .me")`); const m3 = await md();
  ok(told && m3.on === "false" && m3.text === null, "Markdown chosen elsewhere: the button says so, and one click is enough", { told, m3 });
  // (a picture that's in the text itself: shown as it's written, as in the message sent)
  await fresh(D); await wake(D); await until(D, `!!document.querySelector("#editor .me-c")`); await D.ev(`(document.querySelector("#editor .me-c").focus(), true)`); await type(D, `![dot](data:image/png;base64,${Buffer.from(png(8, 6)).toString("base64")}) `);
  ok(await until(D, `document.querySelector("#editor .me img")?.naturalWidth === 8`), "a picture that's in the text itself is shown in the box");

  const R = await B.tab();
  await R.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const m = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer: coarse/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : m(q)); }` });
  id = await begin(R);
  await press(R, "t", 0, "KeyT", 84); await type(R, "ouch"); await sleep(500);
  ok(!(await fetched(R)) && !(await shown(R)), "a touch screen: the plain box");
  const S = await B.tab();
  id = await begin(S, "?ui=next&editor=plain&speed=20");
  await press(S, "p", 0, "KeyP", 80); await sleep(500);
  ok(!(await fetched(S)) && !(await shown(S)), "?editor=plain: the plain box, also after ?editor=new");
  ok(!(await S.ev(`!!document.querySelector("#composer-grip, #md-format")`)), "…with nothing of the editor's beside it: no grip, no menu");
  // (and pictures as they were there: a sent message has their words)
  await S.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JS(png(39, 20))})], "plain.png", { type: "image/png" })); document.querySelector("#editor").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(700); await S.ev(`(document.querySelector("#editor textarea") ?? document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`); await S.send("Input.insertText", { text: ` ![x](/Attachments/${/Attachments\/([^`\s)]+)/.exec(await draft(S, id))?.[1]})` }); await press(S, "Enter", SHIFT); await sleep(1500);
  ok(/!\[x\]\(\/Attachments\/[\w-]+\/[0-9a-f]{24}\.png\)/.test((await sent(S)).join()) && !(await S.ev(`!!document.querySelector("#log img")`)) && (await S.ev(`performance.getEntriesByType("resource").filter((r) => r.name.startsWith("blob:")).length`)) === 0, "…and no picture drawn in a message", await sent(S));
} finally { await B.close(); server?.kill(); }
console.log(failures ? `agents-md-editor: ${failures} of ${n} FAILED` : `agents-md-editor: all ${n} passed`);
process.exit(failures ? 1 : 0);
