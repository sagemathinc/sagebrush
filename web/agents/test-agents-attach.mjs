// ci: web-artifacts-files.1 order=51 runner=bun chrome
// An image pasted or dropped into the Agents page's composer (#1791 step 2), in the real page: saved in this browser's
// workspace in the chat's own folder, its path in that chat's draft; text pastes as before; the help line says the
// agent can see images only when its hello says workspace.image; and such an agent reads the saved file as an image.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-attach.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`;
const B = await browser();
const agents = [];
// (a PNG's signature, then 56 bytes: what each paste carries, made in the page)
const PNG_JS = `(() => { const u = new Uint8Array(64).fill(7); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return u; })()`;
/** A paste (or a drop) on the composer's field: a PNG file, and `text` with it if given. */
const paste = (P, { text = "", files = 1, drop = false } = {}) => P.ev(`(() => {
  const dt = new DataTransfer();
  for (let i = 0; i < ${files}; i++) dt.items.add(new File([${PNG_JS}], "shot.png", { type: "image/png" }));
  if (${JSON.stringify(text)}) dt.setData("text/plain", ${JSON.stringify(text)});
  const at = document.querySelector('#editor textarea') ?? document.querySelector('#editor .mb-block');
  const e = ${drop} ? new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }) : new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
  at.dispatchEvent(e);
  return e.defaultPrevented;
})()`);
const draftOfChat = (P, id) => P.ev(`JSON.parse(localStorage.getItem('sagebrush-agents-drafts-v1') ?? '{}')[${JSON.stringify(id)}] ?? ''`);
const chatId = (P) => P.ev(`JSON.parse(localStorage.getItem('sagebrush-agents-preview-v1') ?? 'null')?.current ?? null`);
/** A new chat shown, its composer empty and written in: its id. */
const fresh = async (P, text = "") => { await P.ev(`(document.querySelector('#new').click(), true)`); await sleep(400); await P.draft(text); await sleep(400); return chatId(P); };
/** The chat's draft once it has `n` image lines (its draft as kept: what the composer holds, as Markdown). */
const lines = async (P, id, n, ms = 10000) => { const t = Date.now(); let d = ""; while (Date.now() - t < ms) { d = await draftOfChat(P, id); if (d.split("Image: `").length - 1 >= n) break; await sleep(50); } return d; };
const hint = (P) => P.ev(`document.querySelector('#attach-hint')?.textContent ?? null`);
/** The workspace's entry at `path` and its bytes, read beside the page (as another tab would). */
const saved = (P, path) => P.ev(`(async () => {
  const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const get = (store, k) => new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  try { const e = await get("entries", ${JSON.stringify(path)}); if (!e) return null; const b = e.fid ? await get("fileBytes", e.fid) : null; return { kind: e.kind, size: e.size, bytes: b ? [...new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b)] : null }; } finally { db.close(); }
})()`);
const pathIn = (s) => /Image: `(\/Attachments\/[^`]+)`/.exec(s ?? "")?.[1] ?? null;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(56).fill(7)];
try {
  const P = await B.tab();
  await P.navigate(`${site}/agents/?ui=old&speed=20`);
  await sleep(1500);

  // ---- T1: the help line, no agent
  ok((await hint(P)) === "Paste or drop an image to attach it.", "T1: one help line under the composer; no agent connected, nothing said about seeing images", await hint(P));

  // ---- T2: a paste of an image: saved in the chat's folder, the path in the draft
  const id = await fresh(P, "Look at this");
  const took = await paste(P);
  const c2 = await lines(P, id, 1), p2 = pathIn(c2);
  const s2 = p2 && (await saved(P, p2));
  ok(took && new RegExp(`^/Attachments/${id}/[0-9a-f]{24}\\.png$`).test(p2 ?? "") && /^Look at this\n\nImage: `[^`]+`$/.test(c2), "T2: a pasted image: its path in the chat's draft, after what was typed, in /Attachments/<this chat>/ under a random name", { c2, id });
  ok(s2 && s2.kind === "file" && s2.size === 64 && JSON.stringify(s2.bytes) === JSON.stringify(PNG), "T2: …saved in this browser's workspace with its own bytes", s2);
  await P.ev(`(document.activeElement?.blur(), true)`);
  await sleep(300);
  ok(/Image: \/Attachments\//.test(await P.ev(`document.querySelector('#editor').textContent`)) && (await P.ev(`document.querySelectorAll('#editor img, #log img').length`)) === 0 && (await P.ev(`performance.getEntriesByType('resource').filter((r) => r.name.includes('/Attachments/')).length`)) === 0, "T2: …shown in the composer as text (code): no image element, nothing fetched from its path");

  // ---- T3: a drop
  const took3 = await paste(P, { drop: true });
  const all3 = [...(await lines(P, id, 2)).matchAll(/Image: `([^`]+)`/g)].map((m) => m[1]);
  ok(took3 && all3.length === 2 && all3[0] === p2 && all3[1] !== p2 && (await saved(P, all3[1]))?.size === 64, "T3: a dropped image: saved under another name, its path added too", all3);

  // ---- T4: text and an image in one paste (a document's selection): the text pasted as before, the image attached
  const id4 = await fresh(P);
  await paste(P, { text: "from a doc" });
  const c4 = await lines(P, id4, 1);
  ok(/^from a doc\n\nImage: `\/Attachments\//.test(c4), "T4: a paste of text with an image: the text pasted as before (the editor's own paste), the image's path after it", c4);

  // ---- T5: text alone pastes as before, nothing attached
  const id5 = await fresh(P);
  const took5 = await paste(P, { text: "just words", files: 0 });
  await sleep(800);
  ok((await draftOfChat(P, id5)) === "just words" && took5 === true, "T5: a paste of text alone: pasted as before, nothing attached", await draftOfChat(P, id5));

  // ---- T6: a paste that isn't an image: nothing saved, said
  await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })); document.querySelector('#editor textarea').dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(800);
  ok((await draftOfChat(P, id5)) === "just words" && /Only PNG, JPEG, GIF and WebP/.test(await P.ev(`document.querySelector('#toast')?.textContent ?? ''`)), "T6: an SVG pasted: not attached, and said why");

  // ---- T7: the image's path goes to the chat it was pasted in, even if another is shown by the time it is saved
  const a = await fresh(P, "for chat A");
  await P.ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await P.until(`typeof window.__release === "function"`);
  await paste(P);
  await sleep(300);
  const b = await fresh(P, "for chat B");
  await P.ev(`(window.__release(), true)`);
  const dA = await lines(P, a, 1);
  await sleep(800);
  const dB = await draftOfChat(P, b), shownB = await P.ev(`document.querySelector('#editor textarea')?.value ?? ''`);
  ok(a !== b && /^for chat A\n\nImage: `\/Attachments\//.test(dA) && (pathIn(dA) ?? "").startsWith(`/Attachments/${a}/`) && dB === "for chat B" && shownB === "for chat B", "T7: pasted in chat A, saved after chat B is shown: the path goes to A's draft, in A's folder; B's untouched", { a, b, dA, dB, shownB });

  // ---- T10: a name that's taken (the same random name twice): the workspace's create refuses it, the first file's
  //  bytes stay, nothing more goes in the draft, and the reason is said in the page's words
  const id10 = await fresh(P, "keep  ");
  await P.ev(`(() => { window.__grv = crypto.getRandomValues.bind(crypto); crypto.getRandomValues = (a) => (a.length === 12 ? a.fill(0xab) : window.__grv(a)); return true; })()`);
  await paste(P);
  const d10a = await lines(P, id10, 1);
  const p10 = pathIn(d10a);
  await P.ev(`(() => { const dt = new DataTransfer(); const u = new Uint8Array(64).fill(9); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); dt.items.add(new File([u], "b.png", { type: "image/png" })); (document.querySelector('#editor textarea') ?? document.querySelector('#editor .mb-block')).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await P.until(`/already there/.test(document.querySelector('#toast')?.textContent ?? '')`, 10000).catch(() => {});
  await P.ev(`(crypto.getRandomValues = window.__grv, true)`);
  const t10 = await P.ev(`document.querySelector('#toast')?.textContent ?? ''`);
  await sleep(500);
  const d10b = await draftOfChat(P, id10), s10 = p10 && (await saved(P, p10));
  ok(p10 === `/Attachments/${id10}/${"ab".repeat(12)}.png` && t10 === "The image wasn't saved: a file with its name is already there." && d10b === d10a && s10 && JSON.stringify(s10.bytes) === JSON.stringify(PNG), "T10: a second image at a taken name: refused by the workspace, the first file's bytes kept, the draft unchanged, said in the page's words", { p10, t10, d10a, d10b });
  ok(d10a.startsWith("keep  \n\nImage: `"), "T10: what was typed is kept as it is, its spaces too, the image's line after it", d10a);

  // ---- T11: typing on in the same chat while the image is saved: what is typed stays, the path after it
  const id11 = await fresh(P, "before");
  await P.ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await P.until(`typeof window.__release === "function"`);
  await paste(P);
  await sleep(300);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.send("Input.insertText", { text: " and after" });
  await sleep(500);
  await P.ev(`(window.__release(), true)`);
  const d11 = await lines(P, id11, 1);
  ok(/^before and after\n\nImage: `\/Attachments\//.test(d11), "T11: typing on while the image is saved: all of it kept, the image's path after it", d11);

  // ---- T13: the caret stays where it was once a file has come: what is typed next is in the message
  const typing = (P) => P.ev(`(() => { const t = document.activeElement; return t?.matches?.('#editor textarea') ? [t.value, t.selectionStart] : null; })()`);
  const id13 = await fresh(P, "What is this?");
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await paste(P);
  await lines(P, id13, 1);
  await sleep(300);
  const t13 = await typing(P);
  await P.send("Input.insertText", { text: " and more" });
  await sleep(500);
  const d13 = await draftOfChat(P, id13);
  ok(t13?.[0] === "What is this?" && t13[1] === 13 && /^What is this\? and more\n\nImage: `[^`]+`$/.test(d13), "T13: a picture pasted: the caret stays in the box, and what is typed next is in the message", { t13, d13 });
  const id13b = await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await paste(P);
  await lines(P, id13b, 1);
  await sleep(300);
  await P.send("Input.insertText", { text: "what is it?" });
  await sleep(500);
  const d13b = await draftOfChat(P, id13b);
  ok(/^Image: `[^`]+`\n\nwhat is it\?$/.test(d13b), "T13: …and pasted into an empty box, what is typed next comes after it", d13b);

  // ---- T14: a message isn't sent while its file is on its way, which is said; it goes with the file afterwards
  const id14 = await fresh(P, "read this");
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await P.until(`typeof window.__release === "function"`);
  await paste(P);
  await sleep(600);
  const adding = () => P.ev(`(() => { const a = document.querySelector('#adding'); return a?.checkVisibility() ? a.textContent : ''; })()`);
  const say14 = await adding();
  // (Ctrl+Enter: a note, which needs no agent)
  const note = () => P.ev(`(document.querySelector('#editor textarea')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })), true)`);
  const log = () => P.ev(`document.querySelector('#log')?.textContent ?? ''`);
  await note();
  await sleep(400);
  const held = { log: await log(), box: await P.ev(`document.querySelector('#editor textarea')?.value ?? null`), toast: await P.ev(`document.querySelector('#toast')?.textContent ?? ''`) };
  await fresh(P, "elsewhere");
  const other14 = await adding();
  await P.ev(`(window.__release(), true)`);
  const d14 = await lines(P, id14, 1);
  await sleep(300);
  ok(say14 === "Adding shot.png…" && other14 === "", "T14: a file on its way is said by its name, in its own chat only", { say14, other14 });
  ok(!held.log.includes("read this") && held.box === "read this" && /still being added/.test(held.toast) && /^read this\n\nImage: `/.test(d14), "T14: a message isn't sent without the file on its way into it: it stays, and why is said", { held, d14 });
  await P.ev(`(document.querySelector('#editor textarea')?.focus(), true)`);
  await note();
  await sleep(600);
  ok(/elsewhere/.test(await log()) && (await adding()) === "", "T14: …and with none on its way it goes as ever", await log());

  // (of several, only those still on their way are named)
  const id14b = await fresh(P);
  await P.ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await P.until(`typeof window.__release === "function"`);
  await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File(["words"], "notes.txt", { type: "text/plain" })); dt.items.add(new File([${PNG_JS}], "chart.png", { type: "image/png" })); (document.querySelector('#editor textarea') ?? document.querySelector('#editor .mb-block')).dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(700);
  const say14b = await adding();
  await P.ev(`(window.__release(), true)`);
  await lines(P, id14b, 1); await sleep(300);
  ok(say14b === "Adding chart.png…" && (await adding()) === "", "T14: a file that was refused isn't said to be on its way", say14b);

  // ---- T15: Undo takes a paste back, and the words it was pasted over are there again
  const id15 = await fresh(P, "my own words");
  await P.ev(`(() => { const t = document.querySelector('#editor textarea'); t.focus(); t.setSelectionRange(3, 6); return true; })()`);
  await paste(P, { text: "pasted\ntext", files: 0 });
  await sleep(500);
  const d15 = await draftOfChat(P, id15);
  const press = async (key, shift = false) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: shift ? 10 : 2, ...(type === "rawKeyDown" && key === "z" ? { commands: [shift ? "redo" : "undo"] } : {}) }); await sleep(60); };
  await press("z");
  await sleep(500);
  ok(d15 === "my pasted\ntext words" && (await draftOfChat(P, id15)) === "my own words", "T15: a paste over words, then Undo: the words are there again", [d15, await draftOfChat(P, id15)]);

  // ---- T16: Ctrl+A in the box takes the whole message, over all its paragraphs, and Undo brings it back
  const id16a = await fresh(P, "one");
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.send("Input.insertText", { text: "\n\ntwo\n\n- three" });
  await P.ev(`document.activeElement.blur()`);
  await sleep(300);
  await P.ev(`document.querySelectorAll('#editor .mb-block')[1].click()`);
  const blocks16 = await P.ev(`document.querySelectorAll('#editor .mb > *').length`);
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
  const s16a = await P.ev(`(() => { const t = document.activeElement; return t?.matches?.('#editor textarea') ? t.value.slice(t.selectionStart, t.selectionEnd) : null; })()`);
  await P.send("Input.insertText", { text: "other" });
  await sleep(500);
  const d16a = await draftOfChat(P, id16a);
  await P.ev(`document.execCommand("undo")`);
  await sleep(500);
  ok(blocks16 === 3 && s16a === "one\n\ntwo\n\n- three" && d16a === "other" && (await draftOfChat(P, id16a)) === s16a, "T16: Ctrl+A selects the whole message, what is typed takes its place, and Undo brings it back", { blocks16, s16a, d16a, now: await draftOfChat(P, id16a) });

  // (it only selects: each of these as the page does it without Ctrl+A, or as a plain textarea does)
  {
    const K = { all: ["a", 65, 2], right: ["ArrowRight", 39, 0], left: ["ArrowLeft", 37, 0], up: ["ArrowUp", 38, 0], bs: ["Backspace", 8, 0], del: ["Delete", 46, 0], enter: ["Enter", 13, 0], z: ["z", 90, 2], Z: ["z", 90, 10], c: ["c", 67, 2, "copy"] };
    const keys = async (...l) => {
      for (const k of l) {
        if (k[0] === "'") { for (const c of k.slice(1)) await P.send("Input.insertText", { text: c }); continue; }
        const [key, vk, modifiers, cmd] = K[k], x = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: vk, modifiers };
        await P.send("Input.dispatchKeyEvent", { type: k === "enter" ? "keyDown" : "rawKeyDown", ...x, ...(k === "enter" ? { text: "\r" } : {}), ...(cmd ? { commands: [cmd] } : {}) }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...x });
      }
      await sleep(30);
    };
    const start = async () => { const id = await fresh(P); await P.ev(`document.querySelector('#editor textarea').focus()`); return id; }, away = () => P.ev(`(document.activeElement.blur(), true)`);
    const now = async (id) => { await sleep(450); return draftOfChat(P, id); }, drawn = () => P.ev(`document.querySelectorAll('#editor .mb > *').length`);
    let id = await start(); const undo = [];
    await keys("'one", "enter", "'two", "all", "z"); undo.push(await now(id)); await keys("all", "Z"); undo.push(await now(id));
    await keys("all", "bs"); undo.push(await now(id)); for (const k of ["z", "z", "z", "z", "Z", "Z", "Z", "Z"]) { await keys(k); undo.push(await now(id)); }
    ok(JSON.stringify(undo) === JSON.stringify(["one\n\n", "one\n\ntwo", "", "one\n\ntwo", "one\n\n", "one", "", "one", "one\n\n", "one\n\ntwo", ""]), "T16: Ctrl+A keeps what there is to undo and redo, over all paragraphs; what was erased comes back once", undo);
    id = await start(); await keys("'one", "enter", "'two", "all", "'first", "all", "'second", "z"); const u1 = await now(id); await keys("z"); const u2 = await now(id);
    await start().then((x) => (id = x)); await keys("'abc", "all", "'xyz", "z"); const u3 = await now(id);
    ok(u1 === "first" && u2 === "one\n\ntwo" && u3 === "abc", "T16: each replacement of the whole message is a step of its own, of one paragraph too", [u1, u2, u3]);
    id = await start(); await keys("'one", "enter", "enter", "'two", "enter"); const n1 = [await now(id), await drawn()];
    await keys("all", "c"); await away(); const n2 = [await now(id), await drawn()];
    await P.ev(`[...document.querySelectorAll('#editor .mb-block')].at(-1).click()`); await keys("'three"); const n3 = await now(id);
    ok(n1[0] === "one\n\n\n\ntwo\n\n" && JSON.stringify(n1) === JSON.stringify(n2) && n3 === "one\n\n\n\ntwo\n\nthree", "T16: selected, copied and left: the message is as it was, its empty paragraphs too", [n1, n2, n3]);
    const lists = [];
    for (const [first, then] of [["'1. one", "'two"], ["'- one", ""]]) { id = await start(); await keys(first, "enter", ...(then ? [then] : ["enter", "'words"]), "all", "right", "enter", "'three"); lists.push(await now(id)); }
    ok(JSON.stringify(lists) === JSON.stringify(["1. one\n2. two\n3. three", "- one\n\nwords\n\nthree"]), "T16: Ctrl+A, then the arrow to its end: Enter goes on as the last paragraph does", lists);
    // (a list left, then words: the blank line the box puts between them is nobody's step, and Undo goes on over it)
    id = await start(); await keys("'- one", "enter", "enter", "'words", "left", "'x"); const apart = [await now(id)];
    for (const k of ["z", "z", "z", "z", "z", "Z", "Z", "Z", "Z", "Z"]) { await keys(k); apart.push(await now(id)); }
    ok(apart[0] === "- one\n\nwordxs" && apart[1] === "- one\n\nwords" && apart[3] === "- one\n- " && apart[5] === "" && apart[6] === "- one" && apart[9] === "- one\n\nwords" && apart[10] === apart[0], "T16: words after a list, a blank line put between them: Undo and Redo go over all of it", apart);
    id = await start(); await keys("'one", "enter", "'two", "all", "left", "'x"); const l1 = [await now(id), await drawn()];
    ok(l1[0] === "xone\n\ntwo" && l1[1] === 2, "T16: …or the arrow to its start: the first paragraph is written in", l1);
    id = await start(); await keys("'one", "enter", "'two"); for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "ф", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
    const cyr = await P.ev(`(() => { const t = document.activeElement; return t.value.slice(t.selectionStart, t.selectionEnd); })()`);
    ok(cyr === "one\n\ntwo", "T16: with a keyboard of other letters too", cyr);
    // (a click in the selected message: its own paragraph, nothing moved while the button is down)
    id = await start(); await keys("'one", "enter", "'two", "all"); const at = await P.ev(`(() => { const r = document.querySelector('#editor textarea').getBoundingClientRect(); return [r.x + 3, r.y + 8]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) { await P.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 }); await sleep(60); }
    await keys("'x"); const cl = [await now(id), await drawn()];
    ok(cl[0] === "xone\n\ntwo" && cl[1] === 2, "T16: …or a click in it", cl);
    // (typed over with an input method: nothing is moved before it's done)
    id = await start(); await keys("'one", "enter", "'two", "all"); for (const x of ["に", "日"]) await P.send("Input.imeSetComposition", { text: x, selectionStart: 1, selectionEnd: 1 });
    await P.send("Input.insertText", { text: "日" }); const im = [await now(id)]; await keys("z"); im.push(await now(id));
    ok(JSON.stringify(im) === JSON.stringify(["日", "one\n\ntwo"]), "T16: typed over with an input method, and undone", im);
    // (a file that comes while it's selected: at its end, and what's typed goes over the words that were selected)
    id = await start(); await keys("'one", "enter", "'two", "all"); await paste(P); await lines(P, id, 1); await keys("'new"); const fi = await now(id); await keys("z"); const fu = await now(id);
    ok(/^new\n\nImage: `[^`]+`\s*$/.test(fi) && /^one\n\ntwo\n\nImage: `[^`]+`\s*$/.test(fu), "T16: a file added while all is selected: it's after the message, whose words are still selected", [fi, fu]);
    const over = [];
    for (const blanks of [["'  "], []]) { id = await start(); await keys("'one", "enter", ...blanks, "all"); await paste(P); await lines(P, id, 1); await keys("'X"); over.push(await now(id)); }
    ok(over.every((v) => /^X\n\nImage: `[^`]+`\s*$/.test(v)), "T16: …also where its last paragraph is still empty: the file's line stays whole, and apart", over);
    // (blanks, then a paste, after a list left: the blank line put above is of the paste's step)
    id = await start(); await keys("'- item", "enter", "enter", "' "); const bl = [await now(id)]; await paste(P, { text: "words", files: 0 }); bl.push(await now(id)); await keys("z"); bl.push(await now(id)); await keys("Z"); bl.push(await now(id));
    ok(bl[1] === "- item\n\n words" && bl[2] === bl[0] && bl[3] === bl[1], "T16: a paste after a blank, under a list: Undo takes the blank line put there back too", bl);
  }

  // (the choice under a paste, made with all selected: it's for the paste, not for the same words before it)
  {
    const S = await B.tab(); await S.navigate(`${site}/agents/?speed=20&ui=next&editor=plain`); await sleep(1500);
    // (its chats are in the storage of every tab here: each by the draft that is new, not the other tab's picture saved late; and how it's shown, put back after)
    const drafts = () => S.ev(`JSON.parse(localStorage.getItem('sagebrush-agents-drafts-v1') ?? '{}')`), got = [];
    for (const first of ["x=4\ny=2", "intro"]) {
      const old = Object.keys(await drafts()), own = async () => Object.entries(await drafts()).find(([k, v]) => !old.includes(k) && !v.includes("Image:"))?.[1];
      await fresh(S); await S.ev(`document.querySelector('#editor textarea').focus()`);
      await S.send("Input.insertText", { text: first }); await S.key("Enter"); await paste(S, { text: "x=4\ny=2", files: 0 });
      await S.until(`!!document.querySelector('.sp-bar:not([hidden]) button[data-choice="code"]')`, 5000);
      await S.key("a", { modifiers: 2, code: "KeyA", windowsVirtualKeyCode: 65 });
      await S.ev(`(document.querySelector('.sp-bar button[data-choice="code"]').click(), true)`); await sleep(500);
      got.push(await own());
      await S.ev(`(document.querySelector('#editor textarea').dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })), true)`); await sleep(500);
      got.push(await own());
    }
    // (a paste of several paragraphs over several: the choice is there, and does what it says)
    {
      const old = Object.keys(await drafts()); await fresh(S); await S.ev(`document.querySelector('#editor textarea').focus()`);
      await S.send("Input.insertText", { text: "one" }); await S.key("Enter"); await S.send("Input.insertText", { text: "two" }); await S.key("a", { modifiers: 2, code: "KeyA", windowsVirtualKeyCode: 65 });
      await paste(S, { text: "x=1\n\ny=2", files: 0 }); const there = await S.until(`!!document.querySelector('.sp-bar:not([hidden]) button[data-choice="code"]')`, 5000).catch(() => false);
      if (there) await S.ev(`(document.querySelector('.sp-bar button[data-choice="code"]').click(), true)`); await sleep(500);
      const v = Object.entries(await drafts()).find(([k, x]) => !old.includes(k) && !x.includes("Image:"))?.[1];
      ok(there !== false && v === "```\nx=1\n\ny=2\n```", "T16: several paragraphs pasted over several: Code block is offered, and makes one of it", { there, v });
    }
    const F = "```\nx=4\ny=2\n```", X = "x=4\ny=2";
    ok(JSON.stringify(got) === JSON.stringify([`${X}\n\n${F}`, `${X}\n\n${X}`, `intro\n\n${F}`, `intro\n\n${X}`]), "T16: a paste made a code block with all selected: the paste, not the same words before it; Undo takes that back", got);
    await S.ev(`(["sb-ui", "sb-agents-editor"].forEach((k) => localStorage.removeItem(k)), true)`);
    await S.send("Page.close"); await P.send("Page.bringToFront"); await sleep(200);
  }

  // (against Chrome's own textarea, each in a tab of its own: after every key the same text. Between typing, erasing
  //  and a paste the caret is put to the end anew: without that Chrome takes some of them back in one step, where the box
  //  has a step for each, as it does for what's put in once all was erased. And Chrome's Redo of
  //  what was typed over all of a text of many lines loses it now and then, and at times puts nothing back: the box may have it, as it was. (A letter
  //  typed over the same letter alone is no step in the box.) Enter is left out: in the box it begins a paragraph)
  {
    const js = await (await Bun.build({ entrypoints: [join(here, "../board/blocks.ts")], format: "esm", target: "browser" })).outputs[0].text(), editor = `(() => { ${js.trim().replace(/export\s*\{[^}]*\};?\s*$/, "")}\nwindow.BE = BlockEditor; })()`;
    const tab = async (mine) => {
      const T = await B.tab(); await T.send("Page.navigate", { url: `${site}/agents/build.json` }); await sleep(500);
      if (mine) await T.ev(editor);
      await T.ev(`(async () => { document.documentElement.innerHTML = "<head></head><body></body>"; ${mine ? `window.ed = new BE("", { render: (s) => "<p>" + s.replace(/[<&]/g, "") + "</p>", keepEmpty: true, selectsAll: true }); document.body.append(ed.el);` : ""} return true; })()`);
      T.now = () => T.ev(mine ? `[ed.value, ed.fieldOffset + ed.field.selectionStart, ed.fieldOffset + ed.field.selectionEnd]` : `(() => { const t = document.querySelector("textarea"); return [t.value, t.selectionStart, t.selectionEnd]; })()`);
      T.reset = () => T.ev(mine ? `(ed.value = "", ed.focus(), true)` : `(document.body.innerHTML = "<textarea></textarea>", document.querySelector("textarea").focus(), true)`);
      return T;
    };
    const K = { bs: ["Backspace", 8, 0], all: ["a", 65, 2, "selectAll"], undo: ["z", 90, 2, "undo"], redo: ["z", 90, 10, "redo"], del: ["Delete", 46, 0], right: ["ArrowRight", 39, 0] };
    const hit = async (T, k) => {
      if (k[0] === "=") return T.ev(`(() => { const d = new DataTransfer(), s = ${JSON.stringify(k.slice(1))}; d.setData("text/plain", s); if (document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }))) document.execCommand("insertText", false, s); return true; })()`);
      const [key, vk, modifiers, cmd] = K[k] ?? [k, k.toUpperCase().charCodeAt(0), 0], x = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: vk, modifiers };
      await T.send("Input.dispatchKeyEvent", { type: K[k] ? "rawKeyDown" : "keyDown", ...x, ...(K[k] ? {} : { text: k }), ...(cmd ? { commands: [cmd] } : {}) }); await T.send("Input.dispatchKeyEvent", { type: "keyUp", ...x });
    };
    const E = await tab(true), N = await tab(false), t0 = Date.now();
    let seed = Number(process.env.SEED) || 11, done = 0, odd = 0, wrong = null;
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    while (Date.now() - t0 < (Number(process.env.RANDOM_MS) || 12000) && !wrong) {
      await Promise.all([E.reset(), N.reset()]);
      const said = [], was = new Set(); let gone = false, lost = false, before = "";
      const go = async (k) => {
        await Promise.all([hit(E, k), hit(N, k)]); said.push(k); done++;
        const [m, c] = await Promise.all([E.now(), N.now()]);
        if (m[0] !== c[0]) { if (k === "redo" && (c[0] === "" || c[0] === before) && was.has(m[0])) { lost = true; odd++; } else wrong = { said, box: m, chrome: c }; }
        was.add(m[0]); before = c[0];
      };
      for (let i = 0; i < 14 && !wrong && !lost; i++) {
        const [text] = await N.now(), r = gone ? 80 : rnd(100), some = Array.from({ length: 1 + rnd(3) }, () => "abcde"[rnd(5)]), last = /[^\n]*$/.exec(text)[0].length;
        const l = r < 25 && text ? ["all", "right", ...some] : r < 40 && last ? ["all", "right", ...some.slice(0, last).map(() => "bs")] : r < 55 && text && text !== some[0] ? ["all", ...some] : r < 62 && text ? ["all", ["bs", "del"][rnd(2)]]
          : r < 75 ? ["all", "right", ["=pq", "=one\n\ntwo", "=- x\n- y\n\nz", "=1. f\n\n\nend"][rnd(4)]] : Array(1 + rnd(3)).fill(r < 90 ? "undo" : "redo");
        for (const k of l) if (!wrong && !lost) await go(k);
        gone = /^(bs|del)$/.test(l.at(-1)) && !(await N.now())[0];
      }
    }
    ok(!wrong && done > 100 && odd < done / 50, `T16: random keys, ${done} of them: the text is a plain textarea's after each (${odd} times Chrome's Redo lost it)`, wrong);
    // (Enter and the keys that join paragraphs too: Undo then Redo is the message as it was after each key, its paragraphs and
    //  the caret, so what's typed next goes where it would have; and what divided or joined them, undone, as before it)
    Object.assign(K, { enter: ["Enter", 13, 0], home: ["Home", 36, 0, "moveToBeginningOfLine"], left: ["ArrowLeft", 37, 0, "moveBackward"], up: ["ArrowUp", 38, 0, "moveUp"], down: ["ArrowDown", 40, 0, "moveDown"] });
    const all = async () => JSON.stringify(await E.ev(`new Promise((r) => setTimeout(r, 5)).then(() => [ed.fieldOffset + ed.field.selectionStart, ed.fieldOffset + ed.field.selectionEnd, ed.blocks.map((b) => [b.src, b.sep])])`));
    const parts = (s) => JSON.parse(s)[2].length, text = (s) => JSON.parse(s)[2].map((b, i, l) => b[0] + (i < l.length - 1 ? b[1] : "")).join("");
    await E.send("Page.bringToFront");
    let bad = null, keys = 0, cuts = 0;
    for (const [first, then, want] of [["o enter t home left enter undo redo", "m", "o\n\nm\n\nt"], ["o enter t home bs undo redo", "m", "omt"], ["1. o enter undo redo", "t enter h", "1. o\n2. t\n3. h"], ["1. o enter bs undo redo b undo", "redo undo", "1. o\n2."]]) {
      await E.reset(); for (const k of `${first} ${then}`.split(" ")) { if (k === "1.") await E.send("Input.insertText", { text: "1. " }); else await hit(E, k); }
      const got = (await E.now())[0]; if (got !== want) bad ??= { first, then, got, want };
    }
    // (a line break that what's typed needs below it goes with it, and comes back with it)
    let kept = null;
    for (const l of ["enter =words all up b", "home enter c c enter =words b bs left c enter bs space c home =words up home enter a all up enter b", "enter b c up c home home enter home c del enter a c space del bs bs home del all up =words", "enter =words all up b c"]) {
      const its = l.split(" ").map((k) => (k === "space" ? " " : k)), n = l.endsWith("b c") ? 2 : 1;
      await E.reset(); for (const k of its.slice(0, -n)) await hit(E, k);
      const s0 = await all(); for (const k of its.slice(-n)) await hit(E, k); const s1 = await all();
      await hit(E, "undo"); const u = await all(); await hit(E, "redo"); const s2 = await all(); await hit(E, "undo"); const u2 = await all();
      if (text(s1) === text(s0) || u !== s0 || s2 !== s1 || u2 !== s0) kept ??= { l, before: s0, after: s1, undone: u, redone: s2, again: u2 };
    }
    ok(!kept, "T16: typed into an empty paragraph right over another: Undo takes back the line break that came below it too, and Redo brings both", kept);
    let far = null;
    for (const l of ["c enter b enter b del enter a all up b bs b home", "bs a bs bs all enter c c home c all up home a", "enter b home c b space enter enter a all up c del =words"]) {
      await E.reset(); for (const k of l.split(" ")) await hit(E, k === "space" ? " " : k);
      const end = text(await all()); for (let i = 0; i < 16; i++) await hit(E, "undo");
      const start = text(await all()); for (let i = 0; i < 16; i++) await hit(E, "redo");
      const again = text(await all()); if (start || again !== end) far ??= { l, end, start, again };
    }
    ok(!far, "T16: …and undone to the very start, the box is empty; redone, it's the whole text again", far);
    // (…as one step, whatever is done in between: all selected, words added at the end by a tool, or another block written in;
    //  and by the browser's own command, which tells the box only once it's done)
    let whole = null;
    const more = `ed.add(ed.value + "\\n\\nmore", true)`, cmd = (c) => `document.execCommand("${c}")`, over = "enter =words all up b";
    for (const [l, ...want] of [
      [`${over} undo all redo`, "\nb\n\nwords"], ["=a\n\nwords leave all up b undo undo redo redo", "a\n\nb\n\nwords"],
      [`${over} undo + down redo`, "\nb\n\nwords\n\nmore"], [`${over} undo & down redo`, "\nb\n\nwords\n\nmore"], [`${over} + undo`, "\n\nwords\n\nmore"], ["a enter =-_x all up b undo + down redo", "a\n\nb\n- x\n\nmore"],
      [`${over} U`, "\n\nwords", 1], [`${over} U R`, "\nb\n\nwords", 2], [`${over} U R undo`, "\n\nwords", 1], [`${over} U redo`, "\nb\n\nwords", 2], [`${over} U redo undo`, "\n\nwords", 1],
    ]) {
      await E.reset();
      for (const k of l.split(" ")) {
        if (k === "+") await E.ev(`(${more}, true)`); else if (k === "&") await E.ev(`(ed.putBeside(ed.value.length, 0, "\\n\\nmore"), true)`);
        else if (k === "leave") await E.ev("(document.activeElement.blur(), ed.focus(), true)"); else if (k === "U" || k === "R") await E.ev(cmd(k === "U" ? "undo" : "redo")); else await hit(E, k.replace("_", " "));
      }
      const now = await E.now(); if (now[0] !== want[0] || (want[1] !== undefined && now[1] !== want[1])) (whole ??= []).push({ l, now, want });
    }
    ok(!whole, "T16: …as one step, with all selected, words added or another block written in between, and by the browser's own command", whole);
    // (random keys, then undone and redone: each time a text that was there, with what a tool added meanwhile after it)
    {
      let off = null, rows = 0, added = 0;
      for (const t1 = Date.now(); Date.now() - t1 < (Number(process.env.RANDOM_MS) || 5000) && !off; rows++) {
        await E.reset(); const said = [], was = [""]; const now = async () => (await E.now())[0];
        const go = async (k) => { await hit(E, k); said.push(k); return now(); };
        for (let i = 0; i < 12; i++) { const r = rnd(100); was.push(await go(r < 35 ? "abc"[rnd(3)] : r < 45 ? "=words" : r < 65 ? "enter" : r < 73 ? "bs" : r < 80 ? "home" : r < 90 ? "up" : "all")); }
        for (let i = 0, n = 1 + rnd(8); i < n && !off; i++) { const v = await go("undo"); if (!was.includes(v)) off = { said, v, was }; }
        let end = ""; const v = await now();
        if (!off && rnd(2) && v.trim() && !v.endsWith("\n")) { await E.ev(`(${more}, true)`); said.push("+more"); end = "\n\nmore"; added++; }
        if (rnd(2)) await go(["all", "down", "up"][rnd(3)]);
        for (let i = 0; i < 8 && !off; i++) { const v = await go(i < 6 ? "redo" : "undo"); if (!was.some((x) => x + end === v)) off = { said, v, was }; }
        if (!off && !end) { for (let i = 0; i < 14; i++) await go("redo"); const last = await now(); if (last !== was.at(-1)) off = { said, last, was }; for (let i = 0; i < 16; i++) await go("undo"); if (await now()) off ??= { said, start: await now(), was }; }
      }
      ok(!off && rows > 3, `T16: …${rows} rows of random keys undone and redone, with words added in ${added}: always a text that was there`, off);
    }
    for (const t1 = Date.now(); Date.now() - t1 < (Number(process.env.RANDOM_MS) || 8000) && !bad; ) {
      await E.reset(); const said = [];
      for (let i = 0; i < 25 && !bad; i++) {
        const r = rnd(100), k = r < 28 ? "abc"[rnd(3)] : r < 32 ? " " : r < 35 ? "=words" : r < 60 ? "enter" : r < 72 ? "bs" : r < 76 ? "del" : r < 86 ? "home" : r < 92 ? "left" : r < 95 ? "up" : r < 97 ? "all" : ["=- x\n- y", "=1. f\n\n\nend"][rnd(2)];
        const s0 = await all(); await hit(E, k); const s1 = await all(); said.push(k); keys++;
        if (text(s0) === text(s1) || k === "all") continue;
        await hit(E, "undo"); const u = await all(); await hit(E, "redo"); const s2 = await all();
        if (k === "enter" || k === "bs" || k === "del") if (parts(s0) !== parts(s1)) { cuts++; if (JSON.parse(s0)[0] === JSON.parse(s0)[1] && u !== s0) bad = { said, before: s0, undone: u }; }
        if (text(u) !== text(s0)) bad ??= { said, before: s0, undone: u };
        if (s2 !== s1) bad ??= { said, after: s1, redone: s2 };
      }
    }
    ok(!bad && keys > 100 && cuts > 10, `T16: Undo and Redo, ${keys} random keys with Enter: the same paragraphs and caret (${cuts} times divided or joined)`, bad);
    for (const T of [E, N]) await T.send("Page.close");
    await P.send("Page.bringToFront"); await sleep(200);
  }

  // (one step for each paste, one for what's typed after it; a long one at once)
  const box15 = () => P.ev(`document.querySelector('#editor textarea')?.value`), id15b = await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.send("Input.insertText", { text: "one" });
  await paste(P, { text: "ABC", files: 0 });
  await P.send("Input.insertText", { text: "x" });
  const steps = [await box15()];
  for (const k of ["z", "Z", "z", "z", "Z"]) { await press(k.toLowerCase(), k === "Z"); steps.push(await box15()); }
  ok(steps.join() === "oneABCx,oneABC,oneABCx,oneABC,one,oneABC", "T15: a paste, then a letter: Undo takes back the letter, then the paste, and Redo puts them back", steps);
  await paste(P, { text: " two", files: 0 }); await paste(P, { text: " three", files: 0 });
  await press("z"); const twice = [await box15()]; await press("z"); twice.push(await box15());
  ok(twice.join() === "oneABC two,oneABC", "T15: two pastes are two steps", twice);
  // (typed and pasted in turn: all of it back, to the start and to the end, also after the box was left)
  await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.send("Input.insertText", { text: "one" });
  await paste(P, { text: "ABC", files: 0 }); await P.send("Input.insertText", { text: "x" }); await paste(P, { text: "DEF", files: 0 });
  const all15 = [], run15 = async (k, n) => { for (let i = 0; i < n; i++) { await press(k.toLowerCase(), k === "Z"); all15.push(await box15()); } };
  await run15("z", 4); await run15("Z", 5);
  ok(all15.join() === "oneABCx,oneABC,one,,one,oneABC,oneABCx,oneABCxDEF,oneABCxDEF", "T15: typed and pasted in turn: Undo goes back through all of it, and Redo to its end", all15);
  await run15("z", 2); await P.ev(`document.activeElement.blur()`); await sleep(100); await P.ev(`document.querySelector('#editor .mb-block').click()`);
  all15.length = 0; await run15("z", 1); await run15("Z", 3);
  ok(all15.join() === "one,oneABC,oneABCx,oneABCxDEF", "T15: …also after the box was left and come back to", all15);
  // (typed over a selection, then more: one step, its selection back; Backspace takes its own)
  await P.ev(`(() => { const t = document.querySelector('#editor textarea'); t.setSelectionRange(3, 6); return true; })()`);
  await P.send("Input.insertText", { text: "n" }); await P.send("Input.insertText", { text: "ew" });
  const over15 = [await box15()]; await press("z"); over15.push(await box15(), await P.ev(`(() => { const t = document.querySelector('#editor textarea'); return [t.selectionStart, t.selectionEnd].join("-"); })()`));
  await press("z", true); await P.key("Backspace", { windowsVirtualKeyCode: 8 }); over15.push(await box15()); await press("z"); over15.push(await box15());
  ok(over15.join() === "onenewxDEF,oneABCxDEF,3-6,onenexDEF,onenewxDEF", "T15: words typed over others are one step, and Undo selects those again", over15);
  await fresh(P);
  // (with Ctrl+Shift+V, as text: without it so many lines are a file, test-agents-long-paste.mjs)
  const lines15 = Array.from({ length: 3000 }, (_, i) => `line ${i} of a log`).join("\n"), t0 = Date.now();
  await P.ev(`(() => { const t = document.querySelector('#editor textarea'); t.focus(); t.dispatchEvent(new KeyboardEvent("keydown", { key: "V", code: "KeyV", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); return true; })()`);
  await paste(P, { text: lines15, files: 0 });
  const long15 = (await box15()) === lines15, took15 = Date.now() - t0;
  await press("z");
  ok(long15 && took15 < 3000 && (await box15()) === "", "T15: 3,000 lines pasted as text are there at once, and Undo takes them back", [long15, took15]);

  // (typed text that goes comes back: all of it erased, its end, its last word typed over)
  const run15b = async (f) => { await fresh(P); await P.ev(`document.querySelector('#editor textarea').focus()`); for (const c of "one two") await P.send("Input.insertText", { text: c }); await sleep(60); const l = []; await f(async () => l.push(await box15())); return l.join(); };
  const back15 = async (n = 1) => { for (let i = 0; i < n; i++) await P.key("Backspace", { windowsVirtualKeyCode: 8 }); await sleep(60); }, pick15 = (a, b) => P.ev(`(document.querySelector('#editor textarea').setSelectionRange(${a}, ${b}), true)`);
  const gone15 = [
    await run15b(async (see) => { await pick15(0, 7); await P.key("Delete", { windowsVirtualKeyCode: 46 }); await sleep(60); await see(); await press("z"); await see(); await press("z", true); await see(); }),
    await run15b(async (see) => { await back15(3); await P.send("Input.insertText", { text: "x" }); await sleep(60); await see(); for (let i = 0; i < 3; i++) { await press("z"); await see(); } }),
    await run15b(async (see) => { await pick15(4, 7); await P.send("Input.insertText", { text: "six" }); await sleep(60); await see(); await press("z"); await see(); })];
  ok(JSON.stringify(gone15) === JSON.stringify([",one two,", "one x,one two,,", "one six,one two"]), "T15: typed text that was erased or typed over comes back with Undo", gone15);
  // (an input method's: what it composed is one step, not its letters on the way; a selection it was over is back)
  const ime15 = await run15b(async (see) => {
    for (const x of ["n", "に", "にh", "日"]) await P.send("Input.imeSetComposition", { text: x, selectionStart: x.length, selectionEnd: x.length });
    await P.send("Input.insertText", { text: "日" }); await sleep(60); await see(); await press("z"); await see(); await press("z", true); await see();
    await pick15(4, 7); for (const x of ["h", "本"]) await P.send("Input.imeSetComposition", { text: x, selectionStart: x.length, selectionEnd: x.length }); await P.send("Input.insertText", { text: "本" }); await sleep(60); await see(); await press("z"); await see();
  });
  ok(ime15 === "one two日,one two,one two日,one 本日,one two日", "T15: what an input method composed is one step", ime15);

  // (more often than there are steps: nothing else comes back, and Redo has all of it)
  await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  for (const type of ["rawKeyDown", "char", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, ...(type === "char" ? { text: "a" } : {}) });
  for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await sleep(100);
  await paste(P, { text: "pasted", files: 0 }); await P.send("Input.insertText", { text: " and more" });
  all15.length = 0; await run15("z", 8); await run15("Z", 8);
  ok(all15[7] === "" && all15[15] === "pasted and more", "T15: Undo more often than there is something to undo, then Redo: all of it is there", all15);

  // ---- T16b: a file's line is apart from what's written, whatever ends it, and leaves the caret there
  const id16 = await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.send("Input.insertText", { text: "- item" });
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); await sleep(60); };
  await enter(); await enter();
  await paste(P); await lines(P, id16, 1); await sleep(500);
  const d16 = await draftOfChat(P, id16);
  ok(/^- item\n\nImage: /.test(d16), "T16b: a list left with Enter, then a picture: it isn't in the list", d16);
  const id17 = await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await paste(P, { text: "first\n", files: 0 });
  await paste(P); await lines(P, id17, 1); await sleep(300);
  await P.send("Input.insertText", { text: "next" }); await sleep(500);
  const d17 = await draftOfChat(P, id17);
  ok(/^first\nnext\n\nImage: `[^`]+`\s*$/.test(d17), "T16b: text that ends with a line's end, then a picture: what is typed next goes where the caret was", d17);
  // (small, with many: the box being written in is in sight)
  await P.send("Emulation.setDeviceMetricsOverride", { width: 420, height: 620, deviceScaleFactor: 1, mobile: false });
  const id18 = await fresh(P);
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await paste(P, { files: 8 }); await lines(P, id18, 8); await sleep(300);
  const see = await P.ev(`(() => { const t = document.activeElement.getBoundingClientRect(), e = document.querySelector("#editor").getBoundingClientRect(); return [document.activeElement.tagName, Math.round(t.top), Math.round(t.bottom), Math.round(e.top), Math.round(e.bottom)]; })()`);
  ok(see[0] === "TEXTAREA" && see[1] < see[4] && see[2] <= see[4] + 4, "T16b: eight pictures in a small window: the box being written in is in sight", see);
  await P.send("Emulation.clearDeviceMetricsOverride");

  // ---- T17: the keyboard alone: out of the box with Tab, back in with Shift+Tab, at the end of what's written; out of
  //      focus it's still a named text field; and a press on another paragraph puts the caret in that one
  const id17k = await fresh(P, "first words");
  await P.ev(`document.querySelector('#editor textarea').focus()`);
  await P.send("Input.insertText", { text: "\n\nlast words" });
  const at17k = () => P.ev(`(() => { const t = document.activeElement; return { box: !!t.closest('#editor'), text: t.value ?? null, caret: t.selectionStart ?? null, id: t.id }; })()`);
  const field17k = async () => { const { nodes } = await P.send("Accessibility.getFullAXTree"); return nodes.filter((x) => !x.ignored && x.role?.value === "textbox" && x.name?.value === "Message").length; };
  const in17k = await field17k();
  await P.key("Tab");
  await sleep(200);
  const out17k = await at17k(), named17k = await field17k();
  await P.key("Tab", { modifiers: 8 });
  await sleep(200);
  const back17k = await at17k();
  await P.send("Input.insertText", { text: "!" });
  await sleep(500);
  ok(!out17k.box && back17k.box && back17k.text === "last words" && back17k.caret === 10 && (await draftOfChat(P, id17k)) === "first words\n\nlast words!", "T17: Tab leaves the message box and Shift+Tab goes back into it, the caret at its end", { out17k, back17k, draft: await draftOfChat(P, id17k) });
  ok(in17k === 1 && named17k === 1, "T17: …one text field named Message to a screen reader, written in or not", { in17k, named17k });
  await P.key("Tab", { modifiers: 8 });
  await sleep(200);
  const before17k = await at17k();
  ok(!before17k.box, "T17: …and Shift+Tab in it goes on to what's before it", before17k);
  const p17k = await P.ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + 2, r.y + r.height / 2]; })()`);
  await P.send("Input.dispatchMouseEvent", { type: "mousePressed", x: p17k[0], y: p17k[1], button: "left", clickCount: 1 });
  await sleep(100);
  await P.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p17k[0], y: p17k[1], button: "left", clickCount: 1 });
  await sleep(200);
  const press17k = await at17k();
  ok(press17k.text === "first words" && press17k.caret === 0, "T17: …a click on another paragraph still writes there, where it was", press17k);

  // ---- T17: …with links and a wide table in what's written, after a touch that scrolls it, and in a long one, at whose
  //      end the caret is in sight
  const tab18k = async (mods = 0) => { await P.key("Tab", { modifiers: mods }); await sleep(200); };
  const wide18k = `| ${"wide ".repeat(80)}| b |\n| --- | --- |\n| [in](#t) | 2 |`;
  for (const [name, text] of [["a link", "[read](#info)"], ["links and a wide table before and after it", `[one](#a)\n\n${wide18k}\n\n\\[ ${"x + ".repeat(120)}y \\]\n\nlast [two](#b)`]]) {
    const id = await fresh(P, "");
    await P.ev(`(document.querySelector('#editor textarea') ?? document.querySelector('#editor .mb')).focus()`); await sleep(100);
    await P.send("Input.insertText", { text });
    await tab18k(); const out = await at17k(); await tab18k(8); const back = await at17k();
    await P.send("Input.insertText", { text: "!" }); await sleep(500);
    const draft = await draftOfChat(P, id);
    await tab18k(8); const before = await at17k();
    // (written in in the middle: what's after it is no stop either)
    await P.ev(`(() => { const b = document.querySelector('#editor .mb-block'), r = b.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: r.x + 2, clientY: r.y + 5 }; b.dispatchEvent(new MouseEvent('click', o)); })()`); await sleep(200);
    const first = await at17k(); await tab18k(); const after = await at17k();
    ok(!out.box && back.box && back.text !== null && draft === text + "!" && !before.box && first.box && !after.box, `T17: with ${name}, Shift+Tab goes into the box at the end of it, and Tab and Shift+Tab leave it`, { out, back, draft: draft?.slice(-60), before, first, after });
  }
  const id18k = await fresh(P, ""), long18k = Array.from({ length: 36 }, (_, i) => `Paragraph ${i}`).join("\n\n");
  await P.ev(`(document.querySelector('#editor textarea') ?? document.querySelector('#editor .mb')).focus()`); await sleep(100);
  await P.send("Input.insertText", { text: long18k });
  await tab18k();
  const scroller18k = `(() => { let e = document.querySelector('#editor .mb'); while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e; })()`;
  await P.ev(`(${scroller18k}.scrollTop = 0, true)`);
  const sight18k = () => P.ev(`(() => { const t = document.activeElement, r = t.getBoundingClientRect(), s = ${scroller18k}.getBoundingClientRect(); return { tag: t.tagName, caret: t.selectionStart ?? null, top: r.top, bottom: r.bottom, from: s.top, to: s.bottom }; })()`);
  const seen18k = (r) => r.tag === "TEXTAREA" && r.caret === 12 && r.top >= r.from - 1 && r.bottom <= r.to + 1;
  await tab18k(8);
  const long18ka = await sight18k();
  ok(seen18k(long18ka), "T17: Shift+Tab into a long message: its end is in sight, the caret there", long18ka);
  await tab18k();
  await P.ev(`(window.__ev18 = [], ['pointerdown', 'pointercancel'].forEach((k) => addEventListener(k, (e) => __ev18.push(k), true)), ${scroller18k}.scrollTop = 0, true)`);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const at18k = await P.ev(`(() => { const r = ${scroller18k}.getBoundingClientRect(); return [r.x + r.width / 2, r.bottom - 12]; })()`);
  await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at18k[0], y: at18k[1] }] });
  for (let i = 1; i <= 6; i++) { await P.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at18k[0], y: at18k[1] - 12 * i }] }); await sleep(30); }
  await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await sleep(700);
  const ev18k = await P.ev(`__ev18`);
  await tab18k(8);
  const long18kb = await sight18k();
  await P.send("Input.insertText", { text: "!" }); await sleep(500);
  ok(ev18k.includes("pointercancel") && seen18k(long18kb) && (await draftOfChat(P, id18k)) === long18k + "!", "T17: …and after a touch that scrolled it", { ev18k, long18kb, end: (await draftOfChat(P, id18k))?.slice(-20) });

  // ---- T12: the workspace's own limit (a folder of 10,000 entries): the attachment is refused by it, nothing added
  const id12 = await fresh(P, "full");
  const filled = await P.ev(`(async () => {
    const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try { await new Promise((ok, no) => { const t = db.transaction("entries", "readwrite"), st = t.objectStore("entries"); for (let i = 0; i < 10000; i++) st.put({ path: "/Attachments/${id12}/f" + i, kind: "file", created: 1, updated: 1, size: 0, fid: "x" + i }); t.oncomplete = ok; t.onerror = () => no(t.error); }); return true; } finally { db.close(); }
  })()`, {}, 60000);
  await paste(P);
  await P.until(`/limits/.test(document.querySelector('#toast')?.textContent ?? '')`, 15000).catch(() => {});
  const t12 = await P.ev(`document.querySelector('#toast')?.textContent ?? ''`);
  await sleep(500);
  const n12 = await P.ev(`(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); }); try { return await new Promise((ok) => { const r = db.transaction("entries").objectStore("entries").count(IDBKeyRange.bound("/Attachments/${id12}/", "/Attachments/${id12}/\\uffff")); r.onsuccess = () => ok(r.result); }); } finally { db.close(); } })()`);
  ok(filled && t12 === "The image wasn't saved: the workspace is at one of its limits." && n12 === 10000 && (await draftOfChat(P, id12)) === "full", "T12: a folder the workspace says is full: the image refused by its limit, nothing saved, the draft unchanged", { t12, n12 });

  // ---- T8: an agent that takes images: the help line says so, and it reads the pasted file as an image
  const A = fakeAgent({ features: ["workspace.image"] });
  agents.push(A);
  const Q = await B.tab();
  await pair(Q, A, site, "page");
  await sleep(500);
  ok((await hint(Q)) === "Paste or drop an image to attach it. Claude can see images.", "T8: an agent whose hello says workspace.image: the help line says it can see images", await hint(Q));
  await fresh(Q);
  // (the page everybody has now: its new chat isn't in the kept list yet, and its box writes a picture as Markdown)
  const drafted = async () => [...(await Q.ev(`localStorage.getItem('sagebrush-agents-drafts-v1') ?? ''`)).matchAll(/\/Attachments\/[\w/-]+\.png/g)].map((m) => m[0]);
  const old8 = await drafted();
  await paste(Q);
  let p8 = null;
  for (let i = 0; i < 200 && !p8; i++) { p8 = (await drafted()).find((x) => !old8.includes(x)) ?? null; if (!p8) await sleep(50); }
  const r8 = p8 ? await A.call("workspace.read", { path: p8 }) : null;
  ok(r8?.result && Object.keys(r8.result).sort().join() === "entry,image,rev" && JSON.stringify([...Buffer.from(r8.result.image.base64, "base64")]) === JSON.stringify(PNG), "T8: …and its workspace.read of the pasted path gets the image ({entry, rev, image}) with the pasted bytes", r8 && { keys: Object.keys(r8.result ?? r8.error ?? {}), err: r8.error?.data });

  // ---- T9: an agent that doesn't: nothing said about seeing images
  const A2 = fakeAgent();
  agents.push(A2);
  const R = await B.tab();
  await pair(R, A2, site, "page");
  await sleep(500);
  ok((await hint(R)) === "Paste or drop an image to attach it.", "T9: an agent that didn't say workspace.image: the help line doesn't say it can see images", await hint(R));
  ok([P, Q, R].every((t) => t.errors.length === 0), "no page errors", [P, Q, R].map((t) => t.errors));
} catch (e) {
  ok(false, "the run threw: " + (e?.stack ?? e).toString().slice(0, 600));
} finally {
  for (const A of agents) A.stop();
  await B.close();
  server?.kill();
}
console.log(failures ? `${failures} FAILED` : "test-agents-attach: all passed");
process.exit(failures ? 1 : 0);
