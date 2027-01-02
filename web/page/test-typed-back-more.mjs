// ci: web-runner order=491 runner=bun chrome
// Text typed in a file of this browser's that comes back, on the less even roads: the file renamed under the typing and
// another made with its name, a text that's asked about, a store that is full and has room again, a byte-order mark, line ends mixed by another program,
// a page on plain http, a notebook's cell undone or made Markdown while its save is on its way, an earlier text dropped or
// typed on from. In headless Chrome on the built pages, and the keeper itself with stores of its own.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/page/test-typed-back-more.mjs
// (ONLY=saved,stay,over,moving,still,name,along,gone,asked,again,random,full,bom,ends,plain,cells,drop,away,elsewhere,old,units: some of them)
import { check } from "../../host/test/kit.mjs";
import { sleep, J, B, origin, plainOrigin, W, KEPT, seen, row, FIELD, TEXT, EDIT, PANE, A, read, write, kept, until, open, typeIn2, HOW, go, end } from "./typed-back-kit.mjs";
import { backIn, keepCells } from "./cells-kept.ts";

const { ok, done } = check("typed-back-more"), only = process.env.ONLY?.split(","), on = (id) => !only || only.includes(id);
let n = 0;
const make = async (ext, text = "first") => { const f = `/m${++n}${ext}`; await write(f, text); await A.until(`!!${row(f)}`, 15_000); return f; };
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const raw = (f) => A.ev(`${W}.read(${J(f)}).then((r) => [...r.content], () => null)`), bytes = (t) => [...new TextEncoder().encode(t)];
const close = async (...l) => { for (const P of l) await P.send("Page.close").catch(() => {}); };
const edit = async (P, page) => {
  await P.send("Page.bringToFront");
  if (!(await P.ev(`!!(${FIELD(page)})`))) { await P.until(`!!(${EDIT(page)})`, 15_000); await P.ev(`(${EDIT(page)}.click(), 1)`); }
  await P.until(`!!(${FIELD(page)})`, 15_000);
};
/** all of the text there replaced by `t` (or, `more`, `t` typed at its end) */
const type = async (P, page, t, more = false) => {
  await P.send("Page.bringToFront");
  await P.ev(`(() => { const e = ${FIELD(page)}; e.focus(); if (e.setSelectionRange) e.setSelectionRange(${more} ? e.value.length : 0, e.value.length); else { const w = document.createTreeWalker(e, 4), l = []; while (w.nextNode()) l.push(w.currentNode); const s = getSelection(), z = l.at(-1); s.setBaseAndExtent(${more} ? z : l[0], ${more} ? z.length : 0, z, z.length); } return 1; })()`); // (in the letters, as a key or a click leaves it)
  if (t) await P.send("Input.insertText", { text: t });
};
const bar = (P, page) => P.ev(page ? `document.querySelector(".code-page .code-bar:not([hidden])")?.innerText ?? ""` : `document.querySelector("#artifacts").innerText`);
/** no write of a file gets through in this page, or they do again */
const refuse = (P, page, no) => P.ev(page
  ? `(() => { const w = window.__sbTestWs; window.__write ??= w.write.bind(w); w.write = ${no} ? async () => { throw new Error("disk full"); } : window.__write; return true; })()`
  : `(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"); window.__write ??= l.writeIfUnchanged; window.__make ??= l.create; l.writeIfUnchanged = ${no} ? async () => { throw new Error("disk full"); } : window.__write; l.create = ${no} ? async () => { throw new Error("disk full"); } : window.__make; return true; })()`);
const inTab = (P, f) => P.ev(`Object.keys(sessionStorage).filter((k) => k.includes(${J(f)})).length`);

try {
  // ---- "Saved" is said only once the file has what is typed: whatever else changes while it's on its way
  if (on("saved")) for (const ext of [".txt", ".py", ".md"]) for (const what of ["it is renamed", "another file is written"]) {
    const f = await make(ext, "abc"), other = `/other${n}.txt`, to = f.replace("/m", "/saved"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    // (each write a second late; what's said meanwhile, as it's painted)
    await P.ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), w = l.writeIfUnchanged; window.landed = "abc"; window.early = []; window.typedNow = false;
      l.writeIfUnchanged = async function (p, b, ...a) { await new Promise((r) => setTimeout(r, 1000)); const x = await w.call(this, p, b, ...a); if ("ok" in x) window.landed = new TextDecoder().decode(b).trim(); return x; };
      const look = () => { const s = [...document.querySelectorAll("#artifacts .saved")].find((x) => x.offsetParent)?.textContent ?? ""; if (window.typedNow && /^Saved/.test(s) && window.landed !== "mine") window.early.push(s); requestAnimationFrame(look); }; look(); return 1; })()`);
    await type(P, false, "mine"); await P.ev("(window.typedNow = true, 1)");
    await A.ev(what === "it is renamed" ? `${W}.rename(${J(f)}, ${J(to)}).then(() => 1)` : `${W}.putFile(${J(other)}, new TextEncoder().encode("x")).then(() => 1)`);
    const at = what === "it is renamed" ? to : f, its = await until(async () => (await read(at)).trim() === "mine"), said = await seen(P, `/^Saved/.test([...document.querySelectorAll("#artifacts .saved")].find((x) => x.offsetParent)?.textContent ?? "")`, 5000);
    const early = await P.ev("[...new Set(window.early)]");
    ok(its && said && !early.length, `a ${ext} beside a chat, typed in as ${what} in another tab: "Saved" is said once the file has it, and not before`, { its, said, early, now: await read(at) });
    await close(P);
  }
  // (what stands in the editor and never came to the document: taken with the next change of anything, not called saved)
  if (on("saved")) {
    const f = await make(".py", "abc"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await P.ev(`(${FIELD(false)}.value = "abc and more", 1)`);
    await write(`/other${n}.txt`, "x");
    const its = await until(async () => (await read(f)) === "abc and more"), text = await P.ev(TEXT(false));
    ok(its && text === "abc and more", "a .py beside a chat whose editor has more than its document: that is saved too, and stays", { its, text, now: await read(f) });
    await close(P);
  }

  // ---- what is typed can't be kept in this browser (too long, or it has no room, or refuses): said while it's on its way to
  //  the file, and leaving asks until the file has it
  if (on("stay")) for (const [ext, what] of [[".txt", "too long"], [".py", "no room"], [".md", "no room"], [".py", "refused"]]) {
    const long = what === "too long" ? "b".repeat(600 << 10) + "\n" : "", f = await make(ext, long + "abc"), P = await B.tab();
    const said = `([...document.querySelectorAll("#artifacts .saved")].find((x) => x.offsetParent)?.textContent ?? "")`, asks = `(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`;
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    if (what !== "too long") await P.ev(`(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.includes(${J(f)})) throw new DOMException("no", ${J(what === "no room" ? "QuotaExceededError" : "SecurityError")}); return s.call(this, k, v); }; return 1; })()`);
    // (no write is answered till it's let)
    await P.ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), w = l.writeIfUnchanged, wait = new Promise((r) => { window.let = r; }); l.writeIfUnchanged = async function (...a) { await wait; return w.apply(this, a); }; return 1; })()`);
    await type(P, false, "d", true);
    const first = await P.ev(asks), told = await seen(P, `/^Saving… Keep this page open$/.test(${said})`);
    await type(P, false, "e", true);
    const still = await P.ev(said), holds = await P.ev(asks);
    await P.ev("(window.let(), 1)");
    const its = await until(async () => (await read(f)).trim().endsWith("abcde")), after = await seen(P, `${said} === "Saved"`), free = !(await P.ev(asks));
    ok(first && told && still === "Saving… Keep this page open" && holds && its && after && free, `a ${ext} beside a chat whose text can't be kept in this browser (${what}): said while it's typed, leaving asks until the file has it`, { first, told, still, holds, its, after, free });
    await close(P);
  }

  // ---- a write of it is on its way as its file is moved by this page (what was made before signing in, into its folder), and the
  //  text read for the move is from before it: what is typed stays in the editor, and is in the file where it is now
  if (on("over")) for (const ext of [".py", ".txt", ".md"]) {
    const f = await make(ext, "abc"), to = f.replace("/m", "/gone along "), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await P.ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), w = l.writeIfUnchanged, r = l.read; let land, answer; const lands = new Promise((ok) => { land = ok; }), answers = new Promise((ok) => { answer = ok; });
      window.over = { began: false, read: false, land, answer, less: [] };
      const look = () => { const t = ${TEXT(false)}; if (window.over.read && !/typed/.test(t)) window.over.less.push(t); requestAnimationFrame(look); }; look();
      l.writeIfUnchanged = async function (...a) { l.writeIfUnchanged = w; window.over.began = true; await lands; return w.apply(this, a); };
      window.over.arm = () => { l.read = async function (...a) { l.read = r; const x = await r.apply(this, a); window.over.read = true; await answers; return x; }; };
      return 1; })()`);
    await type(P, false, " typed", true);
    const began = await seen(P, "window.over.began");
    const waits = await P.ev(`(async () => { window.back = window.__pageFiles.moving(${J(f)}); window.over.arm(); return Promise.race([window.back.held ?? "not asked", new Promise((r) => setTimeout(r, 500, "waits"))]); })()`);
    await P.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => (window.back(${J(to)}), 1))`);
    const had = await seen(P, "window.over.read", 3000);
    await P.ev("(window.over.land(), 1)"); await until(async () => /typed/.test(await read(to)));
    // (and the next word typed just as that read is answered)
    await P.ev("new Promise((r) => setTimeout(r, 150)).then(() => (window.over.answer(), new Promise((r) => setTimeout(r, 20)))).then(() => 1)"); await type(P, false, " on", true);
    const its = await until(async () => (await read(to)).trim() === "abc typed on"), less = await P.ev("[...new Set(window.over.less)]");
    const text = await P.ev(TEXT(false)), said = await seen(P, `/^Saved/.test([...document.querySelectorAll("#artifacts .saved")].find((x) => x.offsetParent)?.textContent ?? "")`), now = await read(to);
    const names = await A.ev(`${W}.list("/").then((l) => l.map((e) => e.path).filter((p) => p.includes(${J(to.slice(1, -ext.length))})))`);
    ok(began && had && waits === "waits" && its && !less.length && /abc typed on/.test(text) && said && names.length === 1, `a ${ext} moved while a write of it is on its way: the move is told to wait; made all the same, what is typed stays, and is in the file`, { began, had, waits, its, less, text, now, said, names });
    await close(P);
  }
  // (another file has its name by then, so what is typed is in a copy beside it; and that other one is moved: the tab stays the copy's)
  if (on("over")) {
    const f = await make(".py", "total = 1"), to = f.replace("/m", "/other moved "), P = await B.tab();
    await open(P, f, false); await P.until(`/total = 1/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "total = 2");
    // (what is said from here on: "Saved" only with where)
    await P.ev(`(() => { window.bare = []; const look = () => { const s = [...document.querySelectorAll("#artifacts .saved")].find((x) => x.offsetParent)?.textContent ?? ""; if (/^Saved/.test(s) && !s.includes("(copy)")) window.bare.push(s); requestAnimationFrame(look); }; look(); return 1; })()`);
    await write(f, "theirs");
    const copy = f.replace(".py", " (copy).py"), beside = await until(async () => (await read(copy)) === "total = 2");
    // (said as the page hears that the copy is stored, which may be after the other tab has read it; its name in Files doesn't count)
    const told = await seen(P, `[...document.querySelectorAll("#artifacts .saved")].some((x) => x.offsetParent && x.textContent.startsWith(${J(`Saved in ${copy.slice(1)}: `)}))`);
    await P.ev(`(async () => { const back = window.__pageFiles.moving(${J(f)}); await back.held; await ${W}.rename(${J(f)}, ${J(to)}); back(${J(to)}); return 1; })()`);
    await sleep(500); await type(P, false, " on", true);
    const its = await until(async () => (await read(copy)) === "total = 2 on"), theirs = await read(to), head = await P.ev(`(${PANE})?.querySelector(".place-name")?.textContent ?? ""`), bare = await P.ev("[...new Set(window.bare)]");
    ok(beside && told && its && theirs === "theirs" && head === copy.slice(1) && !bare.length, "what is typed went on in a copy, and the file it was beside is moved: said where it is, never only \"Saved\", and the tab has the name of the file that is written", { bare, beside, told, its, theirs, head, copy });
    await close(P);
  }

  // ---- typed key by key before, while and after its file is renamed: the same field takes every key, and all of them are in the
  //  file under its new name. Renamed in Files here, or in another tab; as another kind of file too; and the page loaded again
  //  before any of it could be saved
  if (on("moving")) for (const [ext, then, where, left] of [[".py", ".py", "here"], [".txt", ".txt", "here"], [".md", ".md", "here"], [".txt", ".md", "here"], [".py", ".py", "in another tab"], [".md", ".md", "in another tab"], [".txt", ".md", "in another tab"], [".py", ".py", "here", true], [".py", ".py", "in another tab", true]]) {
    const f = await make(ext), to = f.replace("/m", "/then ").replace(ext, then), P = await B.tab(), all = "first" + LETTERS;
    await open(P, f, false); await P.until(`/first/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    // (a rename that takes a while, and, to be left, writes that take longer than the page lives)
    await P.ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), r = l.rename, w = l.writeIfUnchanged, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      window.renamed = false; let slow = ${where !== "here"}; l.rename = async function (...a) { slow = true; await wait(700); const x = await r.apply(this, a); await wait(300); window.renamed = true; return x; };
      if (${!!left}) l.writeIfUnchanged = async function (...a) { if (slow) await wait(60_000); return w.apply(this, a); };
      return 1; })()`);
    const keys = async (from, till) => { for (const c of LETTERS.slice(from, till)) { await P.send("Input.insertText", { text: c }); await sleep(40); } };
    const caret = () => P.ev(`(() => { const e = ${FIELD(false)}; e.focus(); if (e.setSelectionRange) e.setSelectionRange(e.value.length, e.value.length); else { const w = document.createTreeWalker(e, 4); let last = null; while (w.nextNode()) if (w.currentNode.data.trim()) last = w.currentNode; getSelection().collapse(last, last.data.length); } window.field = e; return 1; })()`);
    await P.send("Page.bringToFront"); await caret(); await keys(0, 8);
    if (where === "here") {
      await P.ev(`(${row(f)}.focus(), 1)`);
      await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "F2", code: "F2", windowsVirtualKeyCode: 113 }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
      await P.until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000); await sleep(50);
      await P.ev(`(() => { const i = document.querySelector("#side-files-body input.ft-input"); i.focus(); i.select(); return 1; })()`);
      await P.send("Input.insertText", { text: to.slice(1) });
      await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await caret();
    } else void A.ev(`new Promise((r) => setTimeout(r, 300)).then(() => ${W}.rename(${J(f)}, ${J(to)})).then(() => 1)`);
    await keys(8, 48);
    const moved = await until(async () => !/^ERR/.test(await read(to))), same = await P.ev(`${FIELD(false)} === window.field && (window.field === document.activeElement || window.field.contains(document.activeElement))`);
    await keys(48, LETTERS.length);
    const shown = await P.ev(TEXT(false));
    if (left) {
      if (where === "here") await seen(P, "window.renamed");
      await HOW["a reload"](P); await P.until(`!!window.__pageFiles?.w && !!${row(to)}`, 30_000); await P.ev(`(${row(to)}.click(), 1)`);
    }
    const its = await until(async () => (await read(to)).trim() === all), head = await seen(P, `(${PANE})?.querySelector(".place-name")?.textContent === ${J(to.slice(1))}`) ? to.slice(1) : await P.ev(`(${PANE})?.querySelector(".place-name")?.textContent ?? ""`), names = await A.ev(`${W}.list("/").then((l) => l.map((e) => e.path).filter((p) => p === ${J(f)} || p.includes("(copy)") && p.includes(${J(to.slice(1, -then.length))})))`);
    ok(moved && same && shown.trim() === all && its && head === to.slice(1) && !names.length, `a ${ext} renamed ${where}${then === ext ? "" : ` to a ${then}`} while it is typed in${left ? ", and the page loaded again before it is saved" : ""}: the field stays and takes every key, and all of them are in the file under its new name`, { moved, same, shown, its, now: await read(to), head, names });
    await close(P);
  }

  // (…and moved to another place: the view opened there has the text and the caret at once, and takes the next key)
  if (on("moving")) for (const ext of [".py", ".md"]) {
    const f = await make(ext), P = await B.tab(), all = "first" + LETTERS;
    await open(P, f, false); await P.until(`/first/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await P.ev(`(() => {
      const enc = new TextEncoder(), dec = new TextDecoder(), files = new Map(), subs = new Set(), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); let gen = 1;
      const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t))), (x) => x.toString(16).padStart(2, "0")).join(""), tell = () => { for (const f of [...subs]) f(); };
      const none = () => { throw Object.assign(new Error("no such file"), { code: "missing" }); }, entry = (p) => ({ path: p, kind: "file", size: files.get(p).t.length, mtime_ms: 0, version: String(files.get(p).v) });
      window.far = files;
      const loc = {
        id: "machine:far", label: "Far machine", kind: "machine", caps: {}, writable: () => true, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
        async list(d) { return d === "/" ? [...files.keys()].map(entry) : []; },
        async read(p) { await wait(600); const f = files.get(p) ?? none(); return { bytes: enc.encode(f.t), version: String(f.v), sha256: await sha(f.t) }; },
        async versions(l) { return l.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
        async writeIfUnchanged(p, b, base) { const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.t); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; f.t = dec.decode(b); f.v = ++gen; tell(); return { ok: true, version: String(f.v), sha256: await sha(f.t) }; },
        async create(p, b) { await wait(700); if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { t: dec.decode(b), v: ++gen }); tell(); return entry(p); },
        async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async mkdir() { throw new Error("no"); }, async unlink(p) { files.delete(p); },
      };
      const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f(); return 1; })()`);
    const far = `[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "machine:far")`;
    const shows = await seen(P, `!!${far}`);
    const keys = async (from, till) => { for (const c of LETTERS.slice(from, till)) { await P.send("Input.insertText", { text: c }); await sleep(40); } };
    const caret = () => P.ev(`(() => { const e = ${FIELD(false)}; e.focus(); if (e.setSelectionRange) e.setSelectionRange(e.value.length, e.value.length); else { const w = document.createTreeWalker(e, 4); let last = null; while (w.nextNode()) if (w.currentNode.data.trim()) last = w.currentNode; getSelection().collapse(last, last.data.length); } return 1; })()`);
    const ctrl = async (key, code, windowsVirtualKeyCode) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode, modifiers: 2 }); };
    await P.send("Page.bringToFront"); await caret(); await keys(0, 8);
    await P.ev(`(${row(f)}.focus(), 1)`); await ctrl("x", "KeyX", 88); await P.ev(`(${far}?.focus(), 1)`); await ctrl("v", "KeyV", 86); await caret();
    await keys(8, LETTERS.length);
    const there = `window.far.get(${J(f)})?.t.trim()`, its = await seen(P, `${there} === ${J(all)}`, 12_000), shown = (await P.ev(TEXT(false))).trim(), said = await P.ev(`document.querySelector("#artifacts").innerText.slice(0, 300)`);
    ok(shows && its && shown === all, `a ${ext} moved to another place while it is typed in: every key is in the file there`, { shows, its, now: await P.ev(`${there} ?? null`), here: await read(f), shown, said });
    await close(P);
  }

  // ---- a view that is opened anew for its file's new name (LaTeX, a notebook, a whiteboard): typed key by key, without a pause, as
  //  the file is renamed: it says that it's being moved in the very step in which it takes no more keys, and every key before that is
  //  in the file. And a whiteboard that isn't saved in time: its file stays where it is, and the next key goes in
  const VIEWS = {
    ".tex": { put: (f) => write(f, "\\documentclass{article}\n\\begin{document}\n\\end{document}\nfirst"), field: (h) => `${h}?.querySelector("iframe")?.contentDocument?.querySelector(".tex-src")` },
    ".ipynb": { put: (f) => A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "first" }] } }).then(() => 1)`), field: (h) => `[...(${h}?.querySelectorAll(".cell :is(textarea, .cm-content)") ?? [])].find((e) => e.getClientRects().length)` },
    ".board.json": { put: (f) => A.ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson(${J(f)}, new TextEncoder().encode(JSON.stringify({ format: "sagebrush-board", version: 1, title: "Untitled board", nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 260, height: 90, text: "first" }], edges: [] }))).then(() => 1)`), field: (h) => `((e) => (e?.isContentEditable || e?.tagName === "TEXTAREA" ? e : null))(${h}?.querySelector("iframe")?.contentDocument?.activeElement)` },
  };
  const textOf = (f) => A.ev(`${W}.read(${J(f)}).then((r) => (r.content instanceof Uint8Array ? new TextDecoder().decode(r.content) : typeof r.content === "string" ? r.content : JSON.stringify(r.content)), (e) => "ERR " + e.message)`);
  /** how many of the letters, from the first, are in the file, one after another */
  const had = (t) => { let k = LETTERS.length; while (k && !t.includes(LETTERS.slice(0, k))) k--; return k; };
  const twice = async (P) => { // (the board's note, pressed twice: written in)
    const [x, y] = await P.ev(`(() => { const f = (${PANE}).querySelector("iframe"), r = f.contentWindow.board.clientRect("a"), b = f.getBoundingClientRect(); return [b.left + r.left + 40, b.top + r.top + 16]; })()`);
    for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
  };
  const intoView = async (P, ext, f, chat = false) => { // (`chat`: beside a chat, not in Home)
    if (chat) {
      await go(P, "/agents/?ui=next&chat", `!!window.__pageFiles?.w`); await P.until(`!!${row(f)}`, 15_000); await P.ev(`(${row(f)}.click(), 1)`);
      await P.until(`(${PANE})?.textContent.includes(${J(f.slice(1))})`, 15_000);
    } else await open(P, f, false);
    await P.send("Page.bringToFront");
    if (ext === ".board.json") {
      const w = `(${PANE})?.querySelector("iframe")?.contentWindow`;
      await P.until(`!!${w}?.board?.clientRect?.("a") && ${w}.document.documentElement.dataset.asks === "may-close" && !(${PANE}).querySelector(".frame-opening")`, 40_000);
      await P.ev(`(${w}.sagebrush.board.editing(true), ${w}.board.focus(["a"], true), ${w}.board.render(), 1)`); await sleep(300);
      for (let i = 0; i < 8; i++) { await twice(P); if (await seen(P, `!!${VIEWS[ext].field(`(${PANE})`)}`, 1500)) break; }
      if (!(await P.ev(`!!${VIEWS[ext].field(`(${PANE})`)}`))) throw new Error("the note doesn't open: " + await P.ev(`(() => { const h = ${PANE}, i = h.querySelector("iframe"), r = i.contentWindow.board.clientRect("a"), b = i.getBoundingClientRect(), x = b.left + r.left + 40, y = b.top + r.top + 16, on = document.elementFromPoint(x, y), at = i.contentDocument.elementFromPoint(r.left + 40, r.top + 16); return JSON.stringify({ x, y, r: [r.left, r.top], b: [b.left, b.top, b.width, b.height], win: [innerWidth, innerHeight], on: on?.outerHTML.slice(0, 200), at: at?.outerHTML.slice(0, 200), active: i.contentDocument.activeElement?.outerHTML.slice(0, 200), focus: [document.hasFocus(), i.contentDocument.hasFocus()] }); })()`));
    }
    await P.until(`!!${VIEWS[ext].field(`(${PANE})`)}`, 40_000);
    if (ext === ".tex") await P.until(`/first/.test(${VIEWS[ext].field(`(${PANE})`)}.value) && !(${PANE}).querySelector(".frame-opening")`, 40_000);
    await P.until(`(() => { const e = ${VIEWS[ext].field(`(${PANE})`)}; if (e !== window.same) { window.same = e; window.since = performance.now(); } return !!e && performance.now() - window.since > 1000; })()`, 20_000);
    await P.ev(`(window.pane = ${PANE}, window.told = false, new MutationObserver(() => { if (window.pane.querySelector(":scope > .pane-still")) window.told = true; }).observe(window.pane, { childList: true }), 1)`);
  };
  const LOCKED = `(!window.pane.isConnected || window.pane.inert)`;
  /** the person's press into the editor, and the caret put at its end */
  const intoField = async (P, ext) => {
    const F = VIEWS[ext].field("window.pane");
    if (ext === ".board.json") { if (!(await P.ev(`!!${F}`))) for (let i = 0; i < 5; i++) { await twice(P); if (await seen(P, `!!${F} || ${LOCKED}`, 1000)) break; } }
    else {
      const at = await P.ev(`(() => { const e = ${F}, r = e.getBoundingClientRect(), w = e.ownerDocument.defaultView.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 }; return { x: w.left + r.left + Math.min(60, r.width / 2), y: w.top + r.top + Math.min(12, r.height / 2) }; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    }
    for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
  };
  const HAS = (ext, t) => `((e) => (e?.value ?? e?.innerText ?? "").includes(${J(t)}))(${VIEWS[ext].field("window.pane")})`;
  const renameHere = async (P, f, to, ext) => { // (its name typed in Files; the press back into the field ends that, and the rename begins)
    await P.ev(`(${row(f)}.focus(), 1)`);
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
    await P.until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000); await sleep(50);
    await P.ev(`(() => { const i = document.querySelector("#side-files-body input.ft-input"); i.focus(); i.select(); return 1; })()`);
    await P.send("Input.insertText", { text: to.slice(1) });
    await intoField(P, ext);
  };
  if (on("still")) for (const ext of Object.keys(VIEWS).filter((e) => !process.env.STILL || process.env.STILL === e)) for (const where of ["here", "in another tab", "in Files in another tab"]) for (const round of [1, 2, 3]) {
    const f = `/m${++n}${ext}`, to = f.replace("/m", "/then "), chat = where === "in Files in another tab" && round !== 2;
    await VIEWS[ext].put(f); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await intoView(P, ext, f, chat); await intoField(P, ext);
    const slow = `(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), r = l.rename; l.rename = async function (...a) { await new Promise((ok) => setTimeout(ok, 500)); return r.apply(this, a); }; return 1; })()`;
    const FRAME = `(window.pane.querySelector("iframe")?.contentWindow ?? {})`; if (ext !== ".ipynb") await P.ev(`(${FRAME}.same = 1)`);
    let before = 0, sent = 0;
    const key = async (c) => { await P.send("Input.insertText", { text: c }); sent++; if (!(await P.ev(LOCKED))) before = sent; };
    for (const c of LETTERS.slice(0, 6)) await key(c);
    const typed = await seen(P, HAS(ext, LETTERS.slice(0, 6)), 3000);
    if (where === "in Files in another tab") {
      await A.ev(`(${row(f)}.focus(), 1)`);
      for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
      await A.until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000);
      await A.ev(`((i) => { i.focus(); i.value = ${J(to.slice(1))}; i.dispatchEvent(new Event("input", { bubbles: true })); setTimeout(() => i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })), ${40 * round}); return 1; })(document.querySelector("#side-files-body input.ft-input"))`);
    } else if (where === "here") { await P.ev(slow); await renameHere(P, f, to, ext); } else void A.ev(`new Promise((r) => setTimeout(r, ${40 * round})).then(() => ${W}.rename(${J(f)}, ${J(to)})).then(() => 1)`);
    while (sent < LETTERS.length && sent === before) await key(LETTERS[sent]);
    // (what is written in a note on a board goes into the file as the note is left)
    if (ext === ".board.json" && sent === before) for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    const locked = sent > before, there = await until(async () => !/^ERR/.test(await textOf(to))), its = await until(async () => had(await textOf(to)) >= before), text = await textOf(to), told = await P.ev("window.told");
    const head = await seen(P, `(${PANE})?.querySelector(".place-name")?.textContent === ${J(to.slice(1))}`), free = await seen(P, `!(${PANE}).inert && !(${PANE}).querySelector(".pane-still")`);
    // (renamed in another tab, the frame is the very same, and nothing is taken away under the person's hands)
    const same = where === "here" || (!locked && (ext === ".ipynb" || (await P.ev(`window.pane.isConnected && ${FRAME}.same === 1`))));
    ok(typed && there && its && same && (!locked || told) && (head || ext === ".board.json") && free && /first/.test(text), `a ${ext}${chat ? " beside a chat," : ""} renamed ${where} while it is typed in, ${round}: every key is in the file, up to the one before "Being moved…" stands`, { typed, there, before, sent, had: had(text), locked, told, same, head, free, now: text.slice(-300) });
    await close(P);
  }
  // (renamed elsewhere just as it's about to be saved, the save waiting for its turn after the rename, by the held lock and never by
  //  luck: what was written is in its file, and another made with its earlier name meanwhile stays as it was made)
  const HOLD = `new Promise((held) => void navigator.locks.request("sagebrush-workspace", () => new Promise((r) => { window.letGo = r; held(1); })))`;
  /** how many wait for that lock: the first tab's own, and the others' */
  const queued = (own) => A.ev(`navigator.locks.query().then((q) => { const me = q.held.find((l) => l.name === "sagebrush-workspace")?.clientId; return q.pending.filter((l) => l.name === "sagebrush-workspace" && (l.clientId === me) === ${own}).length; })`);
  const leaveNote = async (P) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); };
  const ANOTHER = { ".tex": `new TextEncoder().encode("Another")`, ".ipynb": `{ name: "Another", mode: "python", cells: [{ id: "z1", code: "Another" }] }`, ".board.json": `{ format: "sagebrush-board", version: 1, title: "Another", nodes: [], edges: [] }` };
  if (on("still")) for (const ext of Object.keys(VIEWS).filter((e) => !process.env.STILL || process.env.STILL === e)) for (const other of [false, true]) {
    const f = `/m${++n}${ext}`, to = f.replace("/m", "/then ");
    await VIEWS[ext].put(f); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await intoView(P, ext, f); await intoField(P, ext); await sleep(800);
    await A.ev(HOLD);
    await A.ev(`(window.did = ${W}.rename(${J(f)}, ${J(to)}).then(() => 1), 1)`); const asked = [await until(async () => (await queued(true)) >= 1)];
    if (other) { await A.ev(`(window.made = ${W}.create(${J(f)}, { content: ${ANOTHER[ext]} }).then(() => 1, (e) => String(e)), 1)`); asked.push(await until(async () => (await queued(true)) >= 2)); }
    const none = await queued(false);
    await P.send("Input.insertText", { text: LETTERS }); asked.push(await seen(P, HAS(ext, LETTERS), 3000));
    if (ext === ".board.json") await leaveNote(P);
    asked.push(await until(async () => (await queued(false)) > none));
    await A.ev("(window.letGo(), window.did)"); const made = other ? await A.ev("window.made") : 1;
    const its = await until(async () => had(await textOf(to)) === LETTERS.length), theirs = other ? await textOf(f) : null, all = await A.ev(`${W}.list("/").then((l) => l.map((e) => e.path).filter((p) => p.includes(${J(f.slice(2, -ext.length))})))`);
    ok(asked.every(Boolean) && made === 1 && its && (!other || (/Another/.test(theirs) && !theirs.includes(LETTERS.slice(0, 6)))), `a ${ext} renamed in another tab as what was written in it is about to be saved${other ? ", and another made with its name" : ""}: it's in its file${other ? ", and the other is as it was made" : ""}`, { asked, none, made, its, theirs: theirs?.slice(0, 300), now: (await textOf(to)).slice(-300), all, page: await P.ev(`((h) => (h?.innerText ?? "") + "\\n" + (h?.querySelector("iframe")?.contentDocument?.body?.innerText ?? ""))(${PANE}).slice(0, 700)`) });
    await close(P);
  }
  // (renamed elsewhere, nothing unsaved on it: the board goes on as it is, the very same page, and what is written on it next is in its file)
  if (on("still") && (!process.env.STILL || process.env.STILL === ".board.json")) {
    const ext = ".board.json", f = `/m${++n}${ext}`, to = f.replace("/m", "/then "), w = `window.pane.querySelector("iframe").contentWindow`;
    await VIEWS[ext].put(f); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await intoView(P, ext, f); await intoField(P, ext); await P.ev(`(${w}.same = 1)`);
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`);
    const went = await seen(P, `!!${row(to)} && !${row(f)}`), same = await P.ev(`window.pane.isConnected && !window.pane.hidden && ${w}.same === 1`);
    await P.send("Input.insertText", { text: LETTERS }); await seen(P, HAS(ext, LETTERS), 3000); await leaveNote(P);
    const its = await until(async () => had(await textOf(to)) === LETTERS.length);
    ok(went && same && its && /^ERR/.test(await textOf(f)), "a whiteboard renamed in another tab: it goes on as it is, and what is written on it next is in its file", { went, same, its, now: (await textOf(to)).slice(-300) });
    await close(P);
  }
  // (a save that fails, for whatever reason: said there, and tried again by itself till it's kept)
  if (on("still")) for (const ext of [".tex", ".board.json"].filter((e) => !process.env.STILL || process.env.STILL === e)) {
    const f = `/m${++n}${ext}`, bar = `((d) => (${J(ext)} === ".tex" ? /Not saved: [^\\n]*/.exec(d.body.innerText)?.[0] : d.getElementById("sbb-unsaved")?.textContent) ?? "")(window.pane.querySelector("iframe").contentDocument)`;
    await VIEWS[ext].put(f); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await intoView(P, ext, f); await intoField(P, ext);
    await P.ev(`((w) => { const S = w.IDBObjectStore.prototype, put = S.put; S.put = () => { throw new w.DOMException("full", "QuotaExceededError"); }; window.mend = () => { S.put = put; }; return 1; })(${ext === ".tex" ? "window" : `window.pane.querySelector("iframe").contentWindow`})`);
    await P.send("Input.insertText", { text: LETTERS }); await seen(P, HAS(ext, LETTERS), 3000); if (ext === ".board.json") await leaveNote(P);
    const said = await seen(P, ext === ".tex" ? `${bar} !== ""` : `${bar} === "Your last changes aren't saved yet. Trying again…"`), not = !(await textOf(f)).includes(LETTERS.slice(0, 6));
    await P.ev("(window.mend(), 1)");
    const its = await until(async () => had(await textOf(f)) === LETTERS.length), unsaid = await seen(P, `${bar} === ""`);
    ok(said && not && its && unsaid, `a ${ext} whose save fails says so, and is saved by itself once it can be, with no other change to it`, { said, not, its, unsaid, bar: await P.ev(bar), log: await P.ev(`window.pane.querySelector("iframe").contentWindow.sagebrush?.saveLog?.().map((x) => x.what).join()`) });
    await close(P);
  }
  // (put in the Trash elsewhere at that moment: no other board is made of it, and what was written on it is kept in this browser)
  if (on("still") && (!process.env.STILL || process.env.STILL === ".board.json")) {
    const ext = ".board.json", f = `/m${++n}${ext}`, name = f.slice(1, -ext.length), saves = `(window.pane.querySelector("iframe").contentWindow.sagebrush.saveLog())`;
    await VIEWS[ext].put(f); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await intoView(P, ext, f); await intoField(P, ext);
    await P.send("Input.insertText", { text: LETTERS }); await seen(P, HAS(ext, LETTERS), 3000);
    await A.ev(`new Promise((held) => void navigator.locks.request("sagebrush-workspace", () => new Promise((r) => { window.letGo = r; held(1); })))`);
    const waiting = (k) => until(() => A.ev(`(async () => (await navigator.locks.query()).pending.filter((l) => l.name === "sagebrush-workspace").length >= ${k})()`));
    await A.ev(`(window.did = ${W}.remove(${J(f)}).then(() => 1, (e) => String(e)), 1)`); const asked = [await waiting(1)];
    for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    asked.push(await seen(P, `${saves}.some((x) => x.what === "save")`), await waiting(2));
    const did = await A.ev("(window.letGo(), window.did)"); await sleep(1500);
    const all = await A.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((p) => p.includes(${J(name)}) || /changed elsewhere/.test(p)))`), words = await A.ev(`Object.keys(localStorage).some((k) => localStorage.getItem(k).includes(${J(LETTERS)}))`), quiet = await until(() => A.ev(`(async () => !(await navigator.locks.query()).pending.some((l) => l.name === "sagebrush-workspace"))()`));
    const bar = `(window.pane.querySelector("iframe")?.contentDocument.getElementById("sbb-unsaved")?.textContent ?? "")`, said = await seen(P, `/^This board isn't in your files now, so your last changes aren't saved/.test(${bar})`);
    await A.ev(`${W}.restore(${J("/Trash" + f)}).then(() => 1)`); const back = await until(async () => had(await textOf(f)) === LETTERS.length, 40_000);
    ok(asked.every(Boolean) && did === 1 && !all.length && words && quiet && said && back, "a whiteboard put in the Trash in another tab as what was written on it is about to be saved: no other is made of it, what was written is kept in this browser, and the board says it isn't saved; put back, it's saved by itself", { asked, did, all, words, quiet, said, back, bar: await P.ev(bar), page: await P.ev("document.body.innerText.slice(0, 300)") });
    await close(P);
  }
  if (on("still") && (!process.env.STILL || process.env.STILL === ".board.json")) {
    const ext = ".board.json", f = `/m${++n}${ext}`, to = f.replace("/m", "/then ");
    await VIEWS[ext].put(f); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await intoView(P, ext, f); await intoField(P, ext);
    await P.ev(`(addEventListener("message", (e) => { if (e.data?.t === "may-close") e.stopImmediatePropagation(); }), 1)`);
    await P.send("Input.insertText", { text: LETTERS.slice(0, 6) }); await seen(P, HAS(ext, LETTERS.slice(0, 6)), 3000); await renameHere(P, f, to, ext);
    const told = await seen(P, "window.told"), said = await seen(P, `document.body.innerText.includes(${J(`${f.slice(1)} is still being saved. Try again in a moment.`)})`, 14_000), free = await seen(P, "!window.pane.inert && window.pane.isConnected && !window.pane.querySelector(':scope > .pane-still')");
    const stays = !/^ERR/.test(await textOf(f)) && /^ERR/.test(await textOf(to)), named = await P.ev(`[(${PANE})?.querySelector(".place-name")?.textContent, !!${row(f)}, !!${row(to)}]`);
    await intoField(P, ext); await P.send("Input.insertText", { text: LETTERS.slice(6, 12) });
    for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    const its = await until(async () => had(await textOf(f)) >= 12);
    ok(told && said && free && stays && J(named) === J([f.slice(1), true, false]) && its, "a whiteboard that isn't saved in time: its file isn't renamed, that is said, and it is written on as before", { told, said, free, stays, named, now: (await textOf(f)).slice(-300) });
    await close(P);
  }

  // ---- what was typed last went into a copy beside the file: said again when the file is opened, by whatever name, till it's seen to
  if (on("moving")) for (const [which, words] of [["latest", "Your latest typing"], ["other", "Other typing of yours"]]) {
    const f = await make(".py", "theirs"), copy = f.replace(".py", " (copy).py"), to = f.replace("/m", "/later ");
    await write(copy, "theirs and more"); await A.until(`!!${row(copy)}`, 15_000);
    await A.ev(`Promise.all([${J(f)}, ${J(copy)}].map((p) => ${W}.stat(p))).then(([a, b]) => (localStorage.setItem("sb-text-copies", JSON.stringify([[a.fid, b.fid, ${J(which)}]])), ${W}.rename(${J(f)}, ${J(to)}))).then(() => 1)`);
    const P = await B.tab(), BAR = `(document.querySelector(".pane-bar:not([hidden])")?.innerText ?? "")`;
    await open(P, to, false);
    const said = await seen(P, `${BAR}.includes(${J(`${words} is in ${copy.slice(1)}.`)})`);
    await HOW["a reload"](P); await P.until(`!!window.__pageFiles?.w`, 30_000);
    const again = await seen(P, `${BAR}.includes(${J(copy.slice(1))})`, 15_000);
    await P.ev(`([...document.querySelectorAll(".pane-bar:not([hidden]) button")].find((b) => b.textContent.trim() === "Open")?.click(), 1)`);
    const opened = await seen(P, `(${PANE})?.querySelector(".place-name")?.textContent === ${J(copy.slice(1))} && /and more/.test(${TEXT(false)})`), done = await A.ev(`localStorage.getItem("sb-text-copies")`);
    ok(said && again && opened && done === "[]", `a file whose ${which === "latest" ? "last typed" : "earlier"} text went into a copy, renamed since: it says so with a link when it's opened, and after a reload`, { said, again, opened, done });
    await close(P);
  }

  // A file moved between looking up its name and writing an edit, including when another took the name.
  if (on("moving")) for (const [page, again, twice] of [[true, false], [true, true], [false, false], [true, false, true], [false, false, true]]) {
    const f = await make(page ? ".py" : ".md", "first"), to = f.replace("/m", "/moved"), P = await B.tab();
    await open(P, f, page); await P.until(`/first/.test(${TEXT(page)})`, 15_000); await edit(P, page);
    await P.ev(`(() => {
      const loc = ${page} ? window.__sbTestWs : globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser");
      const key = ${page} ? "write" : "writeIfUnchanged", put = loc[key];
      let left = ${twice ? 2 : 1};
      loc[key] = async (...args) => {
        if (!--left) loc[key] = put;
        await new Promise(r => window.releaseWrite = r);
        return put.apply(loc, args);
      };
      return 1;
    })()`);
    await type(P, page, "mine");
    let from = f;
    for (const next of twice ? [to + ".tmp", to] : [to]) {
      await P.until("!!window.releaseWrite", 10_000);
      await A.ev(`${W}.rename(${J(from)}, ${J(next)}).then(() => 1)`);
      if (again) await write(f, "first");
      await P.ev("(window.releaseWrite(), delete window.releaseWrite, 1)");
      from = next;
    }
    const saved = await until(async () => (await read(to)) === "mine" && !(await kept(f)).length && !(await kept(to)).length);
    const other = await read(f);
    ok(saved && (again ? other === "first" : /^ERR/.test(other)), (page ? "on its own page" : "beside a chat") + ", the edit saved in the file moved " + (twice ? "twice " : "") + "during the write" + (again ? ", leaving the new one at its old name alone" : ""), { saved: await read(to), other, said: await bar(P, page) });
    await close(P);
  }
  // A rename reaches the page as it leaves. The write can start after the last chance to keep the edit
  // and the browser can end the page right there, without another timer or a reply to that write.
  if (on("moving")) {
    const f = await make(".py"), to = f.replace("/m", "/moved"), P = await B.tab();
    await open(P, f, true); await edit(P, true);
    await P.ev(`(() => {
      const w = window.__sbTestWs, path = w.pathOfFile.bind(w);
      w.pathOfFile = async (...a) => {
        w.pathOfFile = path;
        const r = await path(...a);
        await new Promise(go => window.tellMove = go);
        return r;
      };
      window.__sbCodeBeforeWrite = () => new Promise(go => window.startWrite = go);
      w.write = (_, bytes, { fid }) => new Promise(() => {
        window.atWrite = Object.keys(localStorage).filter(k => k.startsWith(${J(KEPT)}))
          .map(k => JSON.parse(localStorage.getItem(k))).filter(v => v.fid === fid).map(v => v.text);
      });
      return 1;
    })()`);
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`);
    await P.until("!!window.tellMove", 10_000);
    await type(P, true, "mine");
    await P.ev("(dispatchEvent(new PageTransitionEvent('pagehide')), 1)");
    await P.until("!!window.startWrite", 10_000);
    await P.ev("(window.tellMove(), 1)");
    await P.until(`document.querySelector(".code-head").innerText.includes(${J(to.slice(1))})`, 10_000);
    await P.ev("(window.startWrite(), 1)");
    await P.until("!!window.atWrite", 10_000);
    const left = await P.ev("window.atWrite");
    ok(left.length === 1 && left[0] === "mine", "a rename as the Code page closes leaves its unsaved text recoverable while the write waits", left);
    await close(P);
  }
  // Another move while this page waits for a draft. Once the write lands, nothing is offered a second time.
  if (on("moving")) {
    const f = await make(".py"), to = f.replace("/m", "/again"), P = await B.tab();
    await open(P, f, true); await edit(P, true);
    await P.ev("(window.__sbCodeBeforeWrite = () => new Promise(() => window.pending = true), 1)");
    await type(P, true, "waiting");
    await P.until("!!window.pending", 10_000);
    await close(P);
    const Q = await B.tab();
    await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const query = navigator.locks.query.bind(navigator.locks);
      navigator.locks.query = async () => {
        if (document.querySelector(".code-edit textarea")?.readOnly && !window.resume) await new Promise(go => window.resume = go);
        return query();
      };
    })()` });
    await open(Q, f, true); await edit(Q, true);
    await Q.until("!!window.resume", 10_000);
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`);
    await Q.until(`document.querySelector(".code-head").innerText.includes(${J(to.slice(1))})`, 10_000);
    await Q.ev("(window.resume(), 1)");
    // The other tab can read the new bytes before this one hears that its write succeeded.
    await Q.until('/What you typed here before/.test(document.querySelector(".code-status").textContent)', 10_000);
    const saved = await read(to) === "waiting";
    await close(Q);
    const left = [...await kept(f), ...await kept(to)];
    ok(saved && !left.length, "the file moved as the page put back an edit: saved once and no draft left", { saved, left });
  }
  // The page with the draft of a moved file closes just as a new file with the old name is being opened: the draft stays the
  // moved file's, whatever the new one says.
  if (on("moving")) for (const theirs of ["mine too", "another"]) {
    const f = await make(".py", "first"), to = f.replace("/m", "/moved"), P = await B.tab();
    await open(P, f, true); await refuse(P, true, true); await edit(P, true); await type(P, true, "mine");
    await until(async () => (await kept(f)).includes("mine"));
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`);
    await P.until(`document.querySelector(".code-head").innerText.includes(${J(to.slice(1))})`, 10_000);
    await type(P, true, "mine too");
    const its = await until(async () => [...await kept(f), ...await kept(to)].includes("mine too"));
    await write(f, theirs);
    const Q = await B.tab();
    // (Q looks which pages are open once; whatever it asks after that waits till P has closed)
    await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const query = navigator.locks.query.bind(navigator.locks), wait = new Promise((go) => window.resume = go);
      navigator.locks.query = async () => { if (window.looked) await wait; const r = await query(); window.looked = true; return r; };
    })()` });
    await open(Q, f, true);
    const looked = await seen(Q, "window.looked === true", 10_000);
    await close(P); await sleep(300);
    await Q.ev("(window.resume(), 1)"); await sleep(2500);
    const shows = await Q.ev(TEXT(true)), said = await bar(Q, true), left = [...await kept(f), ...await kept(to)];
    await close(Q);
    const R = await B.tab();
    await open(R, to, true);
    const back = await until(async () => (await read(to)) === "mine too");
    ok(its && looked && shows === theirs && !said && left.includes("mine too") && back && (await read(f)) === theirs, `a new file with the old name opened as the moved file's page closes, its text ${theirs === "another" ? "another" : "the same as the draft"}: the draft is there again in the moved file, and only there`, { its, looked, shows, said, left, back, moved: await read(to), f: await read(f) });
    await close(R);
  }
  // …and as that new file is open already: written elsewhere with the very text of the draft, it has its own text, not the draft
  if (on("moving")) {
    const f = await make(".py", "first"), to = f.replace("/m", "/moved"), P = await B.tab();
    await open(P, f, true); await refuse(P, true, true); await edit(P, true); await type(P, true, "mine");
    await until(async () => (await kept(f)).includes("mine"));
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`);
    await P.until(`document.querySelector(".code-head").innerText.includes(${J(to.slice(1))})`, 10_000);
    await type(P, true, "mine too");
    const its = await until(async () => [...await kept(f), ...await kept(to)].includes("mine too"));
    await write(f, "another");
    const Q = await B.tab();
    await open(Q, f, true); await sleep(2500);
    await close(P); await sleep(500);
    const id = () => A.ev(`${W}.stat(${J(f)}).then((e) => e.fid)`), was = await id();
    await write(f, "mine too");
    const told = await seen(Q, `${TEXT(true)} === "mine too"`, 10_000), one = was === await id();
    await sleep(2500);
    const left = [...await kept(f), ...await kept(to)];
    await close(Q);
    const R = await B.tab();
    await open(R, to, true);
    const back = await until(async () => (await read(to)) === "mine too");
    ok(its && told && one && left.includes("mine too") && back, "the new file, open, written elsewhere with the same text as the draft: the draft is still the moved file's", { its, told, one, left, back, moved: await read(to) });
    await close(R);
  }
  // ---- the file renamed elsewhere as something is being typed in it, and another made with its name and text: what's typed goes to its file
  if (on("name")) for (const ext of [".txt", ".md"]) for (const how of ["composed", "typed"]) for (const again of [true, false]) {
    const f = await make(ext, "abc"), to = f.replace("/m", "/moved"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    const rename = async () => { await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`); if (again) await write(f, "abc"); };
    if (how === "composed") {
      await type(P, false, "");
      await P.send("Input.imeSetComposition", { text: "mine", selectionStart: 4, selectionEnd: 4 });
      await rename(); await sleep(900);
      await P.send("Input.insertText", { text: "mine" });
    } else { await type(P, false, "mine"); await rename(); }
    const its = await until(async () => (await read(to)).trim() === "mine");
    await sleep(900);
    const said = await seen(P, `/Saved in ${to.slice(1)}: ${f.slice(1)} was (moved${again ? "|changed elsewhere too" : ""})/.test(document.querySelector("#artifacts").innerText)`, 3000);
    await type(P, false, " too", true);
    const on = await until(async () => /^mine\s?too$/.test((await read(to)).trim())), other = await read(f), gone = await until(async () => !(await kept(f)).length);
    ok(its && said && on && (again ? other === "abc" : /^ERR/.test(other)) && gone, `a ${ext} beside a chat, renamed in another tab as something is ${how} in it${again ? ", and another made with its name and text" : ""}: what's typed is saved in the renamed file, and said so${again ? ", the other as it was" : ""}`, { its, said, on, to: await read(to), other, kept: await kept(f), bar: (await bar(P, false)).slice(0, 200) });
    await close(P);
  }
  // (…its own file deleted: what's typed is in a copy beside the one that has its name now, which stays as it is)
  if (on("name")) {
    const f = await make(".txt", "abc"), copy = f.replace(".", " (copy)."), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "mine");
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`); await write(f, "abc");
    const its = await until(async () => (await read(copy)) === "mine");
    const said = await seen(P, `document.querySelector("#artifacts").innerText.includes(${J(`Saved in ${copy.slice(1)}: `)})`);
    await type(P, false, " too", true);
    const on = await until(async () => (await read(copy)) === "mine too"), gone = await until(async () => !(await kept(f)).length);
    ok(its && said && on && gone && (await read(f)) === "abc", "a .txt beside a chat, deleted elsewhere and another made with its name and text: what's typed is in a copy beside that one at once, and typing on goes there", { its, said, on, gone, now: await read(f), copy: await read(copy), bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }

  // ---- renamed, or moved to a folder, in another tab while the person is in it, all they typed saved: the view stays, and the next keys go to the file where it is now
  if (on("along")) for (const ext of [".txt", ".py", ".md"]) for (const how of ["renamed", "moved"]) for (const again of [true, false]) {
    const f = await make(ext, "abc"), to = how === "renamed" ? f.replace("/m", "/along") : f.replace("/m", "/a folder/m"), P = await B.tab();
    if (how === "moved") await A.ev(`${W}.mkdir("/a folder").then(() => 1, () => 1)`);
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "mine");
    const saved = await until(async () => (await read(f)).trim() === "mine");
    await P.ev(`(window.field = ${FIELD(false)}, 1)`);
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`); if (again) await write(f, "abc");
    await sleep(1200);
    // (to whatever has the keyboard: nothing is clicked again)
    const stays = await P.ev(`window.field.isConnected && window.field.contains(document.activeElement)`);
    for (const k of " too") { await P.send("Input.insertText", { text: k }); await sleep(60); }
    const its = await until(async () => /^mine\s?too$/.test((await read(to)).trim())), other = await read(f);
    const head = (c) => `[...document.querySelectorAll("#artifacts ${c}")].find((x) => x.offsetParent)?.textContent`; // (the view shown: others wait behind it)
    const tab = await seen(P, `${head(".place-name")} === ${J(to.split("/").pop())} && ${head(".place-where")}.includes(${J(how === "moved" ? "/a folder" : " · /")})`);
    const only = !(await A.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path))`)).some((x) => /\(copy/.test(x) && x.includes(f.slice(1, -ext.length)));
    ok(saved && stays && its && tab && only && (again ? other === "abc" : /^ERR/.test(other)), `a ${ext} beside a chat, ${how} in another tab, all typed in it saved${again ? ", and another made with its name" : ""}: the keyboard stays in it, the next keys go to the ${how} file, its tab goes along`, { saved, stays, its, tab, only, other, now: await read(to), bar: (await bar(P, false)).slice(0, 200) });
    await close(P);
  }

  // ---- what is typed went on elsewhere (in a copy; in the file under another name), and that is gone too: the file that has the first path is never written
  if (on("gone")) for (const how of ["copy", "copy renamed", "copy, the first file too", "copy, page loaded again", "file moved"]) {
    const f = await make(".txt", "total = 1"), copy = f.replace(".", " (copy)."), P = await B.tab(), first = how.includes("first") ? null : "total = 3";
    let at = how === "file moved" ? f.replace("/m", "/moved") : copy;
    const last = how === "file moved" ? at.replace(".", " (copy).") : copy; // (its tab went along: a copy is beside the file as it's called now)
    await open(P, f, false); await P.until(`/total = 1/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "total = 2");
    if (how === "file moved") await A.ev(`${W}.rename(${J(f)}, ${J(at)}).then(() => 1)`);
    await write(f, "total = 3");
    const went = await until(async () => (await read(at)) === "total = 2") && await seen(P, `document.querySelector("#artifacts").innerText.includes(${J(`Saved in ${at.slice(1)}: `)})`);
    if (how === "copy renamed") { const to = f.replace("/m", "/kept"); await A.ev(`${W}.rename(${J(at)}, ${J(to)}).then(() => 1)`); at = to; await seen(P, `document.querySelector("#artifacts").innerText.includes(${J(`Saved in ${at.slice(1)}: `)})`); }
    const again = how.includes("again");
    if (again) { await refuse(P, false, true); await type(P, false, "4", true); await until(async () => (await kept(f)).length); }
    if (first === null) await A.ev(`${W}.remove(${J(f)}).then(() => 1)`);
    await A.ev(`${W}.remove(${J(at)}).then(() => 1)`);
    if (again) { await P.send("Page.reload"); await open(P, f, false); await sleep(1500); }
    const said = again ? /total = 24/.test(await P.ev(TEXT(false))) || (await kept(f)).length > 0 : await seen(P, `/deleted or moved/.test(document.querySelector("#artifacts").innerText)`);
    if (!again) { await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 }); await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await P.send("Input.insertText", { text: "4" }); }
    const on = again || await until(async () => (await read(last)) === "total = 4"), now = await read(f);
    ok(went && said && on && (first === null ? /^ERR/.test(now) : now === first), `typed in a .txt beside a chat, which went on in ${how === "file moved" ? "the file under its new name" : "a copy"}, and that deleted (${how}): what's typed is kept, and the file at the first path is as it was`, { went, said, on, now, copy: await read(last), kept: await kept(f), bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }

  // ---- a text the person is asked about is asked about till they answer: also in the page after, and with the file as it was before
  if (on("asked")) {
    const press = (P, re) => P.ev(`(([...document.querySelectorAll("button")].find((b) => b.getClientRects().length && ${re}.test(b.textContent)))?.click(), 1)`);
    const f = await make(".txt", "abc"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await refuse(P, false, true); await type(P, false, "mine"); await until(async () => (await kept(f))[0] === "mine");
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`);
    const went = await seen(P, `/was deleted or moved/.test(document.querySelector("#artifacts").innerText)`);
    await write(f, "abc"); await refuse(P, false, false); await sleep(700);
    await press(P, "/^Save as new/");
    const asks = await seen(P, `/changed elsewhere/.test(document.querySelector("#artifacts").innerText)`);
    await sleep(900);
    await HOW["a reload"](P); await open(P, f, false);
    const still = await seen(P, `/changed elsewhere/.test(document.querySelector("#artifacts").innerText)`);
    await sleep(2000);
    const before = await read(f); await press(P, "/^Keep mine/");
    const mine = await until(async () => (await read(f)) === "mine", 6000);
    ok(went && asks && still && before === "abc" && mine, "a .txt beside a chat, deleted and another made with its name and text, and Save as new asking about that one: the page loaded again asks still, that one as it is till Keep mine", { went, asks, still, before, now: await read(f), bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }
  if (on("asked")) for (const page of [true, false]) {
    const f = await make(".py", "abc"), P = await B.tab();
    await open(P, f, page); await P.until(`/abc/.test(${TEXT(page)})`, 15_000); await edit(P, page);
    await refuse(P, page, true); await type(P, page, "mine"); await until(async () => (await kept(f))[0] === "mine");
    await write(f, "theirs");
    const asks = await until(async () => /changed elsewhere/.test(await bar(P, page)));
    await write(f, "abc"); await sleep(900); await close(P);
    const Q = await B.tab(); await open(Q, f, page);
    const still = await until(async () => /changed elsewhere/.test(await bar(Q, page)));
    await sleep(2000);
    ok(asks && still && (await read(f)) === "abc" && J(await kept(f)) === J(["mine"]), `${page ? "on its own page" : "a .py beside a chat"}: a text asked about, and the file made what it was before by another: asked still when it's opened again, nothing written`, { asks, still, file: await read(f), kept: await kept(f), bar: (await bar(Q, page)).slice(0, 200) });
    await close(Q);
  }

  // (deleted elsewhere before it's saved, the page loaded again, and then a file of that name made again)
  if (on("again")) for (const ext of [".txt", ".py", ".md"]) {
    const f = await make(ext, "abc"), P = await B.tab(), says = (re) => seen(P, `${re}.test(document.querySelector("#artifacts").innerText)`);
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await refuse(P, false, true); await type(P, false, "mine"); await until(async () => (await kept(f))[0] === "mine");
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`);
    const went = await says("/was deleted or moved/");
    await HOW["a reload"](P); const still = await says("/was deleted or moved/");
    await write(f, "theirs"); await sleep(1500);
    const asks = await says("/was deleted or moved|changed elsewhere/"), there = /mine/.test(await P.ev(TEXT(false))), k = await kept(f), file = await read(f);
    await HOW["a reload"](P);
    const later = await says("/was deleted or moved|changed elsewhere/") && /mine/.test(await P.ev(TEXT(false)));
    ok(went && still && asks && there && J(k) === J(["mine"]) && file === "theirs" && later, `a ${ext} beside a chat, deleted elsewhere before it's saved, the page loaded again, and a file of that name made again: asked still, the words there and kept, that file as it is; and after one more reload`, { went, still, asks, there, k, file, later, bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }
  // (…with nothing typed: the file is shown once it's there)
  if (on("again")) {
    const f = await make(".txt", "abc"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000);
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`); await HOW["a reload"](P); await P.until(`(${PANE})?.textContent.includes(${J(f.slice(1))})`, 15_000); await sleep(1000);
    const none = !/abc|theirs/.test(await P.ev(TEXT(false)));
    await write(f, "theirs");
    ok(none && await seen(P, `/theirs/.test(${TEXT(false)})`), "a .txt beside a chat that isn't there as the page is loaded: shown once it's made", { none, text: await P.ev(TEXT(false)) });
    await close(P);
  }
  const cellsOf = (f) => A.ev(`${W}.read(${J(f)}).then((r) => (typeof r.content === "string" ? JSON.parse(r.content) : r.content).cells.map((c) => [c.type ?? c.cell_type ?? "code", c.code ?? [].concat(c.source).join("")]), (e) => ["ERR " + e.message])`);
  // (…a notebook, and a LaTeX file, each known by its id: the new file is another one, and what was typed stays kept, the
  //  notebook's in a notebook of its own; the LaTeX file put back from Trash has it again)
  if (on("again")) for (const ext of [".ipynb", ".tex"]) {
    const f = `/m${++n}${ext}`, nb = ext === ".ipynb";
    const put = (t) => (nb ? A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: ${J(t)} }] } }).then(() => 1)`) : write(f, `\\documentclass{article}\n\\begin{document}\n${t}\n\\end{document}\n`));
    const fields = `[document, ...[...document.querySelectorAll("#artifacts iframe")].map((x) => x.contentDocument)].flatMap((d) => [...(d?.querySelectorAll(d === document ? "#artifacts textarea" : "textarea") ?? [])])`, has = (t) => `${fields}.find((x) => x.value.includes(${J(t)}))`;
    const text = `[document.querySelector("#artifacts"), ...[...document.querySelectorAll("#artifacts iframe")].map((x) => x.contentDocument?.body)].map((x) => x?.innerText ?? "").join(" ")`;
    const store = () => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(nb ? KEPT : "sb-tex-draft:")}) && /abcmine/.test(localStorage.getItem(k))).length`);
    await put("abc"); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await open(P, f, false); await P.until(`!!${has("abc")}`, 20_000); await sleep(1200); await P.send("Page.bringToFront");
    await P.ev(`(() => { const t = ${has("abc")}; t.focus(); const i = t.value.indexOf("abc") + 3; t.setSelectionRange(i, i); return 1; })()`);
    await P.send("Input.insertText", { text: "mine" });
    const trashed = await A.ev(`${W}.remove(${J(f)}).then((e) => e.path)`);
    const went = await until(async () => (await store()) === 1), said = await seen(P, `/was moved or removed|was deleted elsewhere/.test(${text})`);
    await HOW["a reload"](P); const none = await seen(P, `/isn't in this browser's workspace|isn't here any more/.test(${text})`, 15_000);
    await put("theirs");
    const back = await seen(P, `!!${has("theirs")}`, 15_000), mixed = await P.ev(`!!${has("abcmine")}`);
    await sleep(1000);
    // (a notebook's: the page loaded again has made one of it, and only then let go of what it kept)
    const own = f.replace(".ipynb", " (your changes, not saved there).ipynb"), made = nb && await until(async () => J(await cellsOf(own)) === J([["code", "abcmine"]]) && (await store()) === 0, 20_000), its = nb && J(await cellsOf(f));
    ok(went && said && none && back && !mixed && (nb ? made && its === J([["code", "theirs"]]) : (await store()) === 1), `a ${nb ? "notebook" : ext} beside a chat, deleted elsewhere before ${nb ? "a cell is" : "it's"} saved, the page loaded again, and one of that name made: that one is shown, and what was typed is kept${nb ? " in a notebook of its own" : ""}`, { went, said, none, back, mixed, made, its, store: await store(), text: (await P.ev(text)).slice(0, 300) });
    if (!nb) {
      const to = await A.ev(`${W}.restore(${J(trashed)}).then((e) => e.path)`);
      await P.until(`!!${row(to)}`, 15_000); await open(P, to, false);
      const again = await seen(P, `!!${has("abcmine")}`, 20_000), file = await until(async () => /abcmine/.test(await read(to)));
      ok(to !== f && again && file && /theirs/.test(await read(f)) && !/mine/.test(await read(f)), "…and that .tex put back from Trash, beside the new one: what was typed is in it again, and the new one is as it was", { to, again, file, text: (await P.ev(text)).slice(0, 300), store: await store() });
    }
    await close(P);
  }

  // ---- at random: typed in beside a chat (its saves getting through or not), deleted elsewhere, made again, renamed and
  //      another made with its name, written by another, the page loaded again, none of its questions answered: each word is
  //      in a file or kept, unless it was saved and then another deleted or replaced that file (SEED=, ROUNDS=). A page's
  //      saves are noted from its first moment: one may be on its way before anything is shown
  if (on("random")) {
    const seed = Number(process.env.SEED ?? Date.now() % 1e6), rounds = Number(process.env.ROUNDS ?? 6);
    let r = seed; const rnd = (k) => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) % k; };
    const noted = `(() => { const G = globalThis, l = (G[Symbol.for("sagebrush.file-locations.v1")] ??= { registered: new Map(), watchers: new Set() }).registered, set = l.set;
      const words = (a) => a.map((b) => (b instanceof Uint8Array ? new TextDecoder().decode(b) : "")).join(" ").match(/w\\d+q/g) ?? [];
      l.set = function (id, loc) { if (id === "browser") for (const k of ["writeIfUnchanged", "create"]) { const f = loc[k]; if (f) loc[k] = async function (...a) { const from = Date.now(), x = await f.apply(this, a); if (x?.ok) sessionStorage.setItem("test-saved", JSON.stringify([...JSON.parse(sessionStorage.getItem("test-saved") ?? "[]"), { words: words(a), from, to: Date.now() }])); return x; }; } return set.call(this, id, loc); }; })()`;
    let typed = 0, words = 0, stay = 0, replaced = 0;
    for (let i = 0; i < rounds; i++) {
      const ext = [".txt", ".py", ".md"][rnd(3)], f = await make(ext, "abc"), P = await B.tab(), did = [], here = new Set(), others = [];
      await P.send("Page.addScriptToEvaluateOnNewDocument", { source: noted });
      await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000);
      // (saved there, and about to go with that file on purpose)
      const other = async (what, then) => {
        did.push(what);
        const x = await A.ev(`(async () => { const w = ${W}, from = Date.now(), t = await w.read(${J(f)}).then((x) => new TextDecoder().decode(x.content), () => ""); await (${then}); return { t, from, to: Date.now() }; })()`);
        // (renamed, it's still there, under the other name)
        if (!what.startsWith("renamed")) for (const w of x.t.match(/w\d+q/g) ?? []) if (here.delete(w)) replaced++;
        others.push(x);
      };
      const again = `w.putFile(${J(f)}, new TextEncoder().encode("theirs ${i}"))`, gone = `w.remove(${J(f)}).catch(() => {})`;
      const words1 = async () => {
        await P.send("Page.bringToFront");
        if (!(await P.ev(`!!(${FIELD(false)})`))) { if (!(await seen(P, `!!(${EDIT(false)})`, 1500))) return; await P.ev(`(${EDIT(false)}.click(), 1)`); }
        if (!(await seen(P, `!!(${FIELD(false)}) && !${FIELD(false)}.readOnly`, 2000))) return;
        const w = `w${++words}q`, no = rnd(2) === 1;
        await refuse(P, false, no); await type(P, false, " " + w, true);
        if (!(await P.ev(`${TEXT(false)}.includes(${J(w)})`))) return;
        here.add(w); typed++; did.push(`${no ? "typed, no save gets through" : "typed"} ${w}`);
        if (rnd(3)) await sleep(rnd(1200));
      };
      const load = async () => { did.push("reload"); await sleep(600); await HOW["a reload"](P); await seen(P, `!!(${PANE})`, 15_000); };
      const steps = [words1, words1, () => other("deleted", gone), () => other("made again", again), () => other("renamed, another made", `w.rename(${J(f)}, ${J(f.replace("/m", `/r${i}x${rnd(1000)}m`))}).catch(() => {}).then(() => ${again})`), load];
      await words1();
      // (the reported order in some, whole)
      if (rnd(3) === 0) { await other("deleted", gone); await load(); if (rnd(2)) await sleep(1500); await other("made again", again); }
      for (let k = 0; k < 7; k++) { await steps[rnd(steps.length)](); await sleep(rnd(900)); }
      const missing = async () => {
        const all = await A.ev(`(async () => { const w = ${W}, l = await w.list("/", { recursive: true }); return (await Promise.all(l.map((e) => w.read(e.path).then((x) => (x.content instanceof Uint8Array ? new TextDecoder().decode(x.content) : JSON.stringify(x.content)), () => "")))).join(" ") + Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)})).map((k) => localStorage.getItem(k)).join(" "); })()`);
        return [...here].filter((w) => !all.includes(w));
      };
      // (saved in the very moment that another was at that file, after it had looked: gone with it just the same)
      const saves = async () => JSON.parse(await P.ev(`sessionStorage.getItem("test-saved") ?? "[]"`));
      const wrote = (l, w) => l.some((s) => s.words.includes(w) && others.some((o) => s.from <= o.to && s.to >= o.from));
      const left = async () => { const l = await missing(), s = l.length ? await saves() : []; return l.filter((w) => !wrote(s, w)); };
      await until(async () => !(await left()).length, 5000);
      const lost = await left(), with1 = (await missing()).length - lost.length;
      replaced += with1; stay += here.size - with1 - lost.length;
      if (lost.length) ok(false, `at random (SEED=${seed}, round ${i + 1}), a ${ext}: a word typed is nowhere`, { lost, did, bar: (await bar(P, false)).slice(0, 300) });
      await close(P);
    }
    ok(typed > 0 && stay + replaced === typed, `at random (SEED=${seed}): ${rounds} rounds, ${typed} words typed, ${stay} of them in a file or kept, the other ${replaced} saved before another deleted or replaced that file`);
  }

  // ---- beside a chat with the browser's store full, then on its own page in the same tab with room again: put back, undone and saved, it's over
  if (on("full")) {
    const f = await make(".py", "abc"), P = await B.tab(), long = "b".repeat(6000);
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false); await refuse(P, false, true);
    await type(P, false, "small"); await until(async () => (await kept(f))[0] === "small");
    await A.ev(`(() => { let i = 0; for (let size = 1 << 20; size >= 64; size >>= 1) try { for (;;) localStorage.setItem("fill" + i, "x".repeat(size)), i++; } catch {} return i; })()`);
    await type(P, false, long); await sleep(900);
    const had = [(await kept(f)).map((t) => t.length), await inTab(P, f)];
    await P.send("Page.navigate", { url: origin + "/version.json" }); await P.until(`location.pathname === "/version.json"`, 15_000);
    await A.ev(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("fill")) localStorage.removeItem(k); return 1; })()`);
    // (two scripts of that page keep texts: what the first has waiting, half a second, comes after the other has saved it,
    //  here always)
    const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const t = window.setTimeout; window.setTimeout = (f, ms, ...a) => t.call(window, f, ms === 500 ? 4000 : ms, ...a); }` });
    await open(P, f, true);
    const back = await until(async () => (await read(f)) === long);
    await sleep(4000);
    await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    await edit(P, true); await type(P, true, "abc");
    const undone = await until(async () => (await read(f)) === "abc");
    await sleep(1500);
    const left = [await kept(f), await inTab(P, f)];
    await open(P, f, true); await sleep(2000);
    ok(J(had) === J([[5], 1]) && back && undone && J(left) === J([[], 0]) && (await read(f)) === "abc" && (await P.ev(TEXT(true))).trim() === "abc", "a text the browser's store had no room for, put back on the file's own page, undone and saved there: it's kept nowhere, and doesn't come back", { had, back, undone, left: [left[0].map((t) => t.slice(0, 20)), left[1]], file: (await read(f)).slice(0, 30) });
    await close(P);
  }

  // ---- a file with a byte-order mark, typed in in one editor and opened in the other: it keeps its one
  if (on("bom")) for (const page of [true, false]) {
    const f = await make(".py", "\uFEFFabc"), P = await B.tab();
    await open(P, f, page); await P.until(`/abc/.test(${TEXT(page)})`, 15_000); await edit(P, page); await refuse(P, page, true);
    await type(P, page, "d", true); const had = await until(async () => (await kept(f)).length === 1); await close(P);
    const Q = await B.tab(); await open(Q, f, !page);
    const good = await until(async () => J(await raw(f)) === J(bytes("\uFEFFabcd")));
    ok(had && good && (await until(async () => !(await kept(f)).length)), `a file with a byte-order mark, typed in ${page ? "on its own page, and opened beside a chat" : "beside a chat, and opened on its own page"}: the text is back, and the mark is there once`, { had, raw: await raw(f) });
    await close(Q);
  }

  // ---- a save that landed as its page went, undone in another tab: undone it stays, a byte-order mark in the file or none
  if (on("bom")) for (const page of [true, false]) for (const mark of ["\uFEFF", ""]) {
    const f = await make(".py", mark + "abc"), P = await B.tab(), Q = await B.tab();
    for (const T of [Q, P]) { await T.send("Page.bringToFront"); await open(T, f, page); await T.until(`/abc/.test(${TEXT(page)})`, 15_000); await edit(T, page); }
    await P.ev(page ? `(() => { const w = window.__sbTestWs, f = w.write.bind(w); w.write = async (...a) => { await f(...a); return new Promise(() => {}); }; return 1; })()`
      : `(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), f = l.writeIfUnchanged; l.writeIfUnchanged = async function (...a) { await f.apply(this, a); return new Promise(() => {}); }; return 1; })()`);
    await type(P, page, "d", true);
    const landed = await until(async () => J(await raw(f)) === J(bytes(mark + "abcd"))), had = await until(async () => (await kept(f)).length === 1);
    await close(P);
    const shown = await seen(Q, `/abcd/.test(${TEXT(page)})`);
    await sleep(2500); // (its page's end is known)
    await Q.send("Page.bringToFront");
    await Q.ev(`(() => { const e = ${FIELD(page)}; e.focus(); e.setSelectionRange(e.value.length, e.value.length); return 1; })()`);
    for (const type of ["keyDown", "keyUp"]) await Q.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    const undone = await until(async () => J(await raw(f)) === J(bytes(mark + "abc")));
    await sleep(900); await close(Q);
    const R = await B.tab(); await open(R, f, page); await R.until(`/abc/.test(${TEXT(page)})`, 15_000); await sleep(2500);
    ok(landed && had && shown && undone && J(await raw(f)) === J(bytes(mark + "abc")) && !/abcd/.test(await R.ev(TEXT(page))) && !(await kept(f)).length, `${page ? "on its own page" : "a .py beside a chat"}, ${mark ? "with" : "without"} a byte-order mark: a save that landed as its tab went, undone in another tab and saved: it doesn't come back`, { landed, had, shown, undone, raw: await raw(f), kept: await kept(f) });
    await close(R);
  }

  // ---- on its own page: the very text that isn't saved here, written elsewhere with its line ends mixed, which couldn't be written back so
  if (on("ends")) {
    const f = await make(".py", "abc"), P = await B.tab();
    await open(P, f, true); await edit(P, true); await refuse(P, true, true);
    await type(P, true, "a\nb\n"); await until(async () => (await kept(f)).length === 1);
    await write(f, "a\r\nb\n");
    const asks = await until(async () => /changed elsewhere/.test(await bar(P, true)));
    await refuse(P, true, false); await type(P, true, "c", true); await sleep(1500);
    ok(asks && J(await raw(f)) === J(bytes("a\r\nb\n")) && (await kept(f))[0] === "a\nb\nc", "on its own page: a text not saved here, that another program wrote with mixed line ends: asked, and its line ends stay as they are", { asks, raw: await raw(f), kept: await kept(f), bar: await bar(P, true) });
    await close(P);
  }

  // ---- at a plain http address (one's own server on the network), which has no crypto.subtle: read and written as ever
  if (on("plain")) {
    const P = await B.tab(), f = "/plain.txt", at = async (path, ready) => { await P.send("Page.navigate", { url: plainOrigin + path }); await P.until(`document.readyState === "complete" && location.pathname === ${J(path.split("?")[0])} && ${ready}`, 30_000); };
    // (`__pageFiles` is there at a local address only: here, the Files section's own location. A browser has no Web Locks
    //  there either, and without them reads no file on its own page and writes none (api.ts): a stand-in, so that what's
    //  tried here is the digest alone)
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!navigator.locks) Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (n, o, g) => (g ?? o)({ name: n, mode: "exclusive" }), query: async () => ({ held: [], pending: [] }) } })` });
    const L = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
    const its = () => P.ev(`${L}.read(${J(f)}).then((r) => new TextDecoder().decode(r.bytes), (e) => "ERR " + e.message)`);
    await at("/agents/?ui=next&home", `!!${L}`);
    const none = await P.ev(`!isSecureContext && !crypto.subtle`);
    const fid = await P.ev(`${L}.create(${J(f)}, new TextEncoder().encode("abc")).then((e) => JSON.parse(e.id)[2])`);
    await P.until(`!!${row(f)}`, 15_000); await P.ev(`(${row(f)}.click(), 1)`);
    const beside = await seen(P, `/abc/.test(${TEXT(false)})`);
    if (beside) { await edit(P, false); await type(P, false, " one", true); }
    const one = beside && await until(async () => (await its()) === "abc one");
    await at(`/?code=${fid}`, "true");
    const shown = await seen(P, `/abc one/.test(${TEXT(true)})`), said = shown ? "" : await P.ev(`document.querySelector(".code-page")?.innerText.slice(0, 300) ?? ""`);
    if (shown) { await edit(P, true); await type(P, true, " two", true); await sleep(1500); }
    await at("/agents/?ui=next&home", `!!${L}`);
    ok(none && beside && one && shown && (await its()) === "abc one two", "in a browser without crypto.subtle, as at a plain http address: a file of this browser's is shown, and saved as it's typed in, beside a chat and on its own page", { none, beside, one, shown, said, now: await its() });
    await close(P);
  }

  // ---- a notebook on its own page
  const CELLS = `[...document.querySelectorAll("#cells .cell textarea")].map((t) => t.value)`, NBK = "window.sagebrush.notebook";
  const keptNb = (ref) => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)}) && k.includes(${J(`notebook:${ref}`)})).map((k) => localStorage.getItem(k).length)`);
  const makeNb = async () => { const f = `/k${++n}.ipynb`, ref = await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "abc" }, { id: "c2", code: "second" }] } }).then((e) => e.ref)`); return [f, ref]; };
  const show = async (P, ref) => { await go(P, "/?nb=" + encodeURIComponent(ref), `${CELLS}.length > 0`); await sleep(1500); };
  /** its saves held from here on: `land`, once they've landed */
  const hold = (P, land) => P.ev(`(() => { const s = ${NBK}.store, orig = s.save.bind(s); s.save = async (...a) => { if (${land}) { await orig(...a); window.__landed = (window.__landed ?? 0) + 1; } await new Promise(() => {}); }; return true; })()`);
  const cell = async (P, code, type) => P.ev(`${NBK}.applyEdits({ set: [{ id: "c1", code: ${J(code)}${type ? `, type: ${J(type)}` : ""} }] }, { run: false }).then(() => 1)`);
  if (on("cells")) for (const wait of [100, 1200]) {
    const [f, ref] = await makeNb(); let P = await B.tab();
    await show(P, ref); await hold(P, true); await cell(P, "xyz");
    await P.until("!!window.__landed", 8000);
    const landed = J(await cellsOf(f));
    await cell(P, "abc"); await sleep(wait);
    P = await HOW["the tab closed"](P);
    await show(P, ref);
    const back = await until(async () => J(await cellsOf(f)) === J([["code", "abc"], ["code", "second"]]));
    ok(landed === J([["code", "xyz"], ["code", "second"]]) && back && J(await P.ev(CELLS)) === J(["abc", "second"]) && (await until(async () => !(await keptNb(ref)).length)), `a notebook's cell undone while its save is on its way (${wait} ms after), and the tab closed: it's as it was again`, { landed, now: await cellsOf(f), here: await P.ev(CELLS), kept: await keptNb(ref) });
    await close(P);
  }
  if (on("cells")) {
    const [f, ref] = await makeNb(); let P = await B.tab();
    await show(P, ref); await hold(P, false); await cell(P, "My notes", "markdown"); await until(async () => (await keptNb(ref)).length === 1);
    P = await HOW["the tab closed"](P);
    await show(P, ref);
    const back = await until(async () => J(await cellsOf(f)) === J([["markdown", "My notes"], ["code", "second"]]));
    ok(back, "a code cell made Markdown and written in, and the tab closed before it's saved: it's back as Markdown", { now: await cellsOf(f), here: await P.ev(CELLS) });
    await close(P);
  }
  // (by its keys: Shift+M joins a cell with the one below, D D deletes one)
  if (on("cells")) for (const [how, ks, end, picture] of [["merged with the one below", [["M", 8]], ["abc\nsecond"]], ["deleted", [["d"], ["d"]], ["second"]], ["merged with the one below, which has a picture,", [["M", 8]], null, true]]) {
    const [f, ref] = await makeNb(); let P = await B.tab();
    if (picture) await A.ev(`${W}.read(${J(f)}).then(async (r) => { await ${W}.write(${J(f)}, { ...r.content, cells: r.content.cells.map((c) => ({ ...c, type: "markdown", ...(c.id === "c2" ? { attachments: { "a.png": { "image/png": "iVBORw0KGgo=" } } } : {}) })) }, { base: r.rev }); return 1; })`);
    await show(P, ref); await P.send("Page.bringToFront"); await hold(P, false);
    await P.ev(`(() => { const c = document.querySelector("#cells .cell"); (c.classList.contains("rendered") ? c : c.querySelector("textarea")).focus(); return 1; })()`);
    if (!picture) { await P.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", windowsVirtualKeyCode: 27 }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", windowsVirtualKeyCode: 27 }); }
    for (const [k, modifiers = 0] of ks) { const e = { key: k, code: "Key" + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers }; await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: k, ...e }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...e }); }
    const did = await P.ev(CELLS);
    P = await HOW["the tab closed"](P);
    await show(P, ref);
    const back = await until(async () => J((await cellsOf(f)).map((c) => c[1])) === J(end ?? [...did, "second"]));
    ok(back && did.length === 1 && (await until(async () => !(await keptNb(ref)).length)), `a notebook's cell ${how} by its keys, and the tab closed before that's saved: ${picture ? "its text is back, and the cell with the picture stays" : "it's so when it's opened again"}`, { did, now: await cellsOf(f), here: await P.ev(CELLS), kept: await keptNb(ref) });
    await close(P);
  }

  // (an earlier text, not the last one typed, with a deleted cell, of a page that ends only as this one waits for it: offered, and no cell goes by itself)
  if (on("cells")) for (const yes of [true, false]) {
    const [f, ref] = await makeNb(), P = await B.tab(), id = `late-${n}`, t = { cells: [{ id: "c1", code: "abc typed" }], was: [{ id: "c1", code: "abc" }, { id: "c2", code: "second" }], gone: ["c2"] };
    await A.ev(`(localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, ${J(id)}]), JSON.stringify({ text: ${J(J(t))}, base: null, as: "notebook", old: 1, at: Date.now() - 1000 })), 1)`);
    // (its lock, seen as held for two seconds from the first look: longer than one wait for it, shorter than two)
    await P.send("Page.enable"); await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const l = navigator.locks, q = l?.query.bind(l); let since = 0; if (l) l.query = async () => { const r = await q(); since ||= performance.now(); return performance.now() - since < 2000 ? { ...r, held: [...(r.held ?? []), { name: "sb-file-kept-${id}", mode: "exclusive" }] } : r; }; })()` });
    await show(P, ref);
    const asked = await P.until(`document.querySelectorAll(".cells-kept button").length === 2`, 15_000).then(() => true, () => false), before = await P.ev(CELLS), stored = (await cellsOf(f)).map((c) => c[1]);
    if (asked) await P.ev(`(document.querySelectorAll(".cells-kept button")[${yes ? 0 : 1}].click(), 1)`);
    const want = J([yes ? "abc typed" : "abc", "second"]), done = await until(async () => J(await P.ev(CELLS)) === want && J((await cellsOf(f)).map((c) => c[1])) === want && !(await keptNb(ref)).length);
    ok(asked && J(before) === J(["abc", "second"]) && J(stored) === J(before) && done, `a notebook's earlier text, its page a while in ending: offered, not put in by itself; ${yes ? "put back" : "dropped"}, and the cell deleted then stays`, { asked, before, stored, now: await P.ev(CELLS), its: await cellsOf(f), kept: await keptNb(ref) });
    await close(P);
  }

  // ---- a notebook's earlier text, too long for the browser's store and so only in its tab, dropped: neither it nor an earlier one comes back
  if (on("drop")) for (const put of [false, true]) {
    const [f, ref] = await makeNb(), P = await B.tab(), long = "B".repeat(530_000), inTabNow = () => P.ev(`Object.keys(sessionStorage).filter((k) => k.includes(${J(`notebook:${ref}`)})).map((k) => sessionStorage.getItem(k).length)`);
    const button = (t) => `[...document.querySelectorAll(".cells-kept button")].find((b) => b.textContent === ${J(t)})`;
    await show(P, ref); await hold(P, false);
    await cell(P, "small"); await until(async () => (await keptNb(ref)).length === 1);
    await cell(P, long); await until(async () => (await inTabNow())[0] > 530_000);
    await P.ev(`(() => { let i = 0; for (let size = 1 << 20; size >= 1024; size >>= 1) try { for (;;) sessionStorage.setItem("fill" + i, "x".repeat(size)), i++; } catch {} return i; })()`);
    await cell(P, "C".repeat(710_000)); await sleep(1200);
    await show(P, ref);
    const offered = await seen(P, `!!${button("Drop it")}`), most = Math.max(0, ...(await keptNb(ref)));
    await P.ev(`(${button(put ? "Put it back" : "Drop it")}?.click(), 1)`); await sleep(1500);
    await show(P, ref); await sleep(2500);
    const again = await P.ev(`!!document.querySelector(".cells-kept")`), now = (await cellsOf(f)).map((c) => c[1].slice(0, 5));
    ok(offered && most <= 512 * 1024 && !again && J(now) === J([put ? "BBBBB" : "abc", "secon"]) && !(await keptNb(ref)).length && !(await inTabNow()).length, `a notebook's earlier text that only its tab has room for is offered, and ${put ? "put back" : "dropped"}: nothing of it is offered again, and the browser's store never got more than it takes`, { offered, most, again, now, kept: await keptNb(ref), tab: await inTabNow() });
    await close(P);
  }

  // ---- beside a chat: a notebook put away (here by another tab's word of a move it can't go along with) while it can be neither
  //      saved nor kept in a copy: what was typed in it is there when it's opened again
  if (on("away")) {
    const [f, ref] = await makeNb(), P = await B.tab(), T = `[...document.querySelectorAll("#artifacts .cell textarea")]`, HERE = `${T}.filter((t) => t.checkVisibility({ visibilityProperty: true })).map((t) => t.value)`;
    await P.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await open(P, f, false); await P.until(`${HERE}.join() === "abc,second"`, 40_000); await sleep(1500);
    // (the workspace held, as by a long write of another tab's: neither a save nor a copy gets through)
    await P.ev(`(navigator.locks.request("sagebrush-workspace", () => new Promise((r) => (window.__release = r))), 1)`); await P.until("!!window.__release", 10_000);
    await P.ev(`(() => { const t = ${T}.find((x) => x.value === "abc"); t.focus(); t.setRangeText(" typed", 3, 3, "end"); t.dispatchEvent(new InputEvent("input", { bubbles: true, data: "d", inputType: "insertText" })); return true; })()`);
    await sleep(700);
    await P.ev(`(() => { const c = new BroadcastChannel("sb-pane-files"); for (const owner of [null, "", undefined]) c.postMessage({ from: { place: "browser", path: ${J(f)} }, to: { place: "browser", path: ${J(f.replace(".ipynb", ".py"))} }, owner }); return true; })()`);
    const said = await seen(P, `/couldn't be saved or kept as a copy/.test(document.querySelector("#kept-said")?.innerText ?? "")`, 30_000), away = await seen(P, `!${T}.length`);
    await P.ev("(window.__release(), 1)"); await sleep(1000);
    const before = await cellsOf(f), copies = () => A.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.path.startsWith(${J(f.replace(".ipynb", " ("))})).length)`);
    await open(P, f, false);
    const back = await seen(P, `${HERE}.join() === "abc typed,second"`, 20_000), saved = await until(async () => J(await cellsOf(f)) === J([["code", "abc typed"], ["code", "second"]]));
    ok(said && away && J(before) === J([["code", "abc"], ["code", "second"]]) && back && saved && (await copies()) === 0 && (await until(async () => !(await keptNb(ref)).length)), "a notebook put away that could be neither saved nor kept in a copy: it says so, and what was typed is in it again when it's opened, saved, and kept no longer", { said, away, before, back, saved, here: await P.ev(HERE), now: await cellsOf(f), copies: await copies(), kept: await keptNb(ref), notice: await P.ev(`document.querySelector("#kept-said")?.innerText ?? ""`) });
    await close(P);
  }

  // ---- beside a chat: a notebook that another tab moves away or deletes while it's typed in. What wasn't saved is said, leaving asks, and
  //      the next page has it as a notebook of its own, beside where it was; the notebook it came from, and the one it was copied to, are as they were
  if (on("elsewhere")) {
    const T = `[...(${PANE})?.querySelectorAll(".cell textarea") ?? []]`, L = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`, BAR = `(document.querySelector("#artifacts")?.innerText ?? "")`;
    const mine = (f) => A.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((p) => p.startsWith(${J(f.replace(".ipynb", " (your changes"))})).sort())`);
    const asks = (P) => P.ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`);
    // (from a word typed till `lets`, no save begins: none gets ahead of the other tab on a busy machine. The page's own timers wait for it)
    const waits = `(() => { const set = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window), at = new Map(); window.setTimeout = (f, ms = 0, ...a) => { if (ms < 300 || typeof f !== "function") return set(f, ms, ...a); const id = set(function t() { if (window.__still) at.set(id, set(t, 50)); else { at.delete(id); f(...a); } }, ms); return id; }; window.clearTimeout = (id) => { clear(id); if (at.has(id)) { clear(at.get(id)); at.delete(id); } }; })()`;
    const lets = (...l) => Promise.all(l.map((P) => P.ev("(window.__still = false, 1)")));
    const shownIn = async (f) => { const P = await B.tab(); await P.send("Page.addScriptToEvaluateOnNewDocument", { source: waits }); await P.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}); await open(P, f, false); await P.until(`${T}.map((t) => t.value).join() === "abc,second"`, 40_000); await sleep(1500); return P; };
    const typeAt = async (P, text) => { await P.send("Page.bringToFront"); await P.ev(`(() => { const t = ${T}[0]; t.focus(); t.setSelectionRange(3, 3); window.__still = true; return true; })()`); await P.send("Input.insertText", { text }); };
    // (as a move to another place: the same cells under another name, and the notebook in the Trash; `gone`: out of it too)
    const away = (f, to, gone = false) => A.ev(`(async () => { const r = await ${L}.read(${J(f)}); ${to ? `await ${L}.create(${J(to)}, r.bytes);` : ""} await ${L}.trash(${J(f)}, { sha256: r.sha256 }); ${gone ? `await ${W}.emptyTrash();` : ""} return true; })()`);
    const loaded = async (P) => { await HOW["a reload"](P); await P.until(`!!window.__pageFiles?.w`, 30_000); return P; };
    const WAS = J([["code", "abc"], ["code", "second"]]), NOW = J([["code", "abc zqzq"], ["code", "second"]]);
    // (moved; deleted; reloaded in the middle of a word, before this page has heard of it)
    for (const how of ["moved", "deleted", "loaded again at once"]) {
      const [f, ref] = await makeNb(), to = how === "deleted" ? "" : `/to${n}.ipynb`, P = await shownIn(f);
      await typeAt(P, how === "loaded again at once" ? " zq" : " zqzq");
      await away(f, to); if (how !== "loaded again at once") await lets(P);
      let bar = "", asked1 = null;
      if (how !== "loaded again at once") { await P.until(`/isn't saved anymore/.test(${BAR})`, 15_000); bar = await P.ev(`${BAR}.match(/This notebook[^\\n]*/)?.[0] ?? ""`); asked1 = await asks(P); }
      await loaded(P);
      // (loaded again at once: its last save may still land, in the notebook as the Trash has it)
      const trash = () => A.ev(`${W}.list("/Trash", { recursive: true }).then(async (l) => { const e = l.find((e) => e.ref === ${J(ref)}); return e ? (await ${W}.contents(e)).cells[0].code : null; })`), late = async () => how === "loaded again at once" && (await trash()) === "abc zq";
      const made = await until(async () => (await mine(f)).length === 1 || await late(), 20_000), at = (await mine(f))[0], said = await P.ev(`document.querySelector("#kept-said")?.innerText ?? ""`);
      const want = how === "loaded again at once" ? J([["code", "abc zq"], ["code", "second"]]) : NOW;
      await loaded(P); await sleep(4000);
      const d = { bar, asked1, made, said, now: at && await cellsOf(at), to: to && await cellsOf(to), again: await mine(f), kept: await keptNb(ref), trash: await trash() };
      if (d.trash === "abc zq" && how === "loaded again at once") ok(made && J(d.to) === WAS && !d.again.length && !d.kept.length, `a notebook moved in another tab, this page loaded again at once, as it's typed in: its last save landed in it, in the Trash`, d);
      else ok(made && J(d.now) === want && (!to || J(d.to) === WAS) && d.again.length === 1 && !d.kept.length && /wasn't saved before it was moved or deleted/.test(said) && (how === "loaded again at once" || (asked1 && !/the same cells/.test(bar) && (!to || /not what you typed after that/.test(bar)))), `a notebook ${how === "loaded again at once" ? "moved in another tab, this page loaded again at once," : `${how} in another tab`} as it's typed in: what wasn't saved is said, and is a notebook of its own after a reload, once`, d);
      await close(P);
    }
    // (nothing typed: the same cells, and nothing to ask or keep)
    {
      const [f] = await makeNb(), to = `/to${n}.ipynb`, P = await shownIn(f);
      await away(f, to);
      const same = await seen(P, `/has the same cells/.test(${BAR})`, 15_000), ask = await asks(P);
      await loaded(P); await sleep(4000);
      ok(same && !ask && !(await mine(f)).length, "…with nothing typed: the other one has the same cells, leaving doesn't ask, and no notebook is made", { same, ask, made: await mine(f) });
      await close(P);
    }
    // (Save as a copy…: in the copy, and nothing more to ask or to make)
    {
      const [f, ref] = await makeNb(), P = await shownIn(f);
      await typeAt(P, " zqzq"); await away(f, ""); await lets(P);
      const B1 = `[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Save as a copy…")`;
      await P.until(`!!${B1}`, 15_000); await P.ev(`(${B1}.click(), 1)`);
      const copy = f.replace(".ipynb", " (copy).ipynb"), saved = await until(async () => J(await cellsOf(copy)) === NOW), ask = await asks(P);
      await loaded(P); await sleep(4000);
      ok(saved && !ask && !(await mine(f)).length && !(await keptNb(ref)).length, "…saved as a copy: it's there, leaving doesn't ask, and no second one is made", { saved, ask, made: await mine(f), kept: await keptNb(ref) });
      await close(P);
    }
    // (out of the Trash too: what was typed is all there is)
    {
      const [f] = await makeNb(), P = await shownIn(f);
      await typeAt(P, " zqzq"); await away(f, "", true); await lets(P); await P.until(`/isn't saved anymore/.test(${BAR})`, 15_000);
      await loaded(P); await until(async () => (await mine(f)).length === 1, 20_000);
      const now = (await mine(f)).length === 1 && await cellsOf((await mine(f))[0]);
      ok(J(now) === J([["code", "abc zqzq"]]), "…deleted for good: the cell that was typed in", { now });
      await close(P);
    }
    // (in a folder, and the folder deleted: in the folder while it's there, else at the top)
    for (const all of [false, true]) {
      const d = `/dir${++n}`, f = `${d}/k.ipynb`;
      await A.ev(`${W}.create(${J(f)}, { content: { name: "k", mode: "python", cells: [{ id: "c1", code: "abc" }, { id: "c2", code: "second" }] } }).then(() => true)`);
      const P = await B.tab(); await P.send("Page.addScriptToEvaluateOnNewDocument", { source: waits }); await P.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
      await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`); await P.until(`!!${row(d)}`, 15_000); await P.ev(`(${row(d)}.click(), 1)`); await P.until(`!!${row(f)}`, 15_000); await P.ev(`(${row(f)}.click(), 1)`);
      await P.until(`${T}.map((t) => t.value).join() === "abc,second"`, 40_000); await sleep(1500);
      await typeAt(P, " zqzq"); await A.ev(`${W}.remove(${J(all ? d : f)}).then(() => true)`); await lets(P); await P.until(`/isn't saved anymore/.test(${BAR})`, 15_000);
      const at = `${all ? "" : d}/k (your changes, not saved there).ipynb`;
      await loaded(P); const made = await until(async () => J(await cellsOf(at)) === NOW, 20_000);
      ok(made, `…in a folder, ${all ? "the folder deleted: it's at the top" : "deleted from it: it's in that folder"}`, { at, files: await A.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((p) => p.includes("/k (")))`) });
      await close(P);
    }
    // (two tabs with words of their own; the one still open keeps its own till it's left)
    {
      const [f, ref] = await makeNb(), P = await shownIn(f), Q = await shownIn(f);
      await typeAt(P, " one"); await A.ev("1"); await typeAt(Q, " two"); await away(f, ""); await lets(P, Q);
      for (const X of [P, Q]) await seen(X, `/isn't saved anymore/.test(${BAR})`, 15_000);
      const both = [await P.ev(`${T}[0]?.value`), await Q.ev(`${T}[0]?.value`)];
      await loaded(P); await until(async () => (await mine(f)).length === 1, 20_000); await sleep(1500);
      const first = (await mine(f)).length;
      await loaded(Q); await until(async () => (await mine(f)).length === 2, 20_000);
      const texts = []; for (const x of await mine(f)) texts.push((await cellsOf(x))[0][1]);
      ok(first === 1 && J(texts.sort()) === J([...both].sort()) && both[0] !== both[1] && !(await keptNb(ref)).length, "…typed in by two tabs: a notebook of each one's words, the second's once it's left", { first, both, texts, kept: await keptNb(ref) });
      await close(P, Q);
    }
    // (it can't be stored: kept, and made by the next page that can)
    {
      const [f, ref] = await makeNb(), P = await shownIn(f);
      await typeAt(P, " zqzq"); await away(f, ""); await lets(P); await P.until(`/isn't saved anymore/.test(${BAR})`, 15_000); await until(async () => (await keptNb(ref)).length === 1);
      const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const put = IDBObjectStore.prototype.put, add = IDBObjectStore.prototype.add; for (const [k, own] of [["put", put], ["add", add]]) IDBObjectStore.prototype[k] = function (v, ...a) { if (JSON.stringify(v ?? null)?.includes("abc zqzq")) { window.__refused = 1; throw new DOMException("full", "QuotaExceededError"); } return own.call(this, v, ...a); }; })()` });
      await loaded(P); const refused = await seen(P, "window.__refused === 1", 20_000); await sleep(1500);
      const none = (await mine(f)).length, still = (await keptNb(ref)).length, said = await P.ev(`document.querySelector("#kept-said")?.innerText ?? ""`);
      await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
      await loaded(P); const made = await until(async () => (await mine(f)).length === 1, 20_000);
      ok(refused && !none && still === 1 && said.includes(`What you typed in ${f.slice(1)} isn't in your files yet`) && /This browser still keeps it/.test(said) && made && J(await cellsOf((await mine(f))[0])) === NOW && (await until(async () => !(await keptNb(ref)).length)), "…there's no room to store it: that's said, it stays kept, and the next page makes it", { refused, none, still, said, made, kept: await keptNb(ref) });
      await close(P);
    }
    // (the name taken already, two pages opened at once, and three reloads: one notebook, with a number, and that name said)
    {
      const [f, ref] = await makeNb(), P = await shownIn(f), name = f.replace(".ipynb", " (your changes, not saved there)");
      await A.ev(`${W}.create(${J(`${name}.ipynb`)}, { content: { name: "x", mode: "python", cells: [{ id: "c1", code: "there before" }] } }).then(() => true)`);
      await typeAt(P, " zqzq"); await away(f, ""); await lets(P); await P.until(`/isn't saved anymore/.test(${BAR})`, 15_000); await until(async () => (await keptNb(ref)).length === 1);
      const Q = await B.tab(), R = await B.tab();
      await Promise.all([loaded(P), ...[Q, R].map((X) => go(X, "/agents/?ui=next&home", `!!window.__pageFiles?.w`))]);
      await until(async () => (await mine(f)).length > 1, 20_000); await sleep(2000);
      const said = (await Promise.all([P, Q, R].map((X) => X.ev(`document.querySelector("#kept-said")?.innerText ?? ""`)))).filter(Boolean);
      for (let i = 0; i < 3; i++) { await loaded(P); await sleep(2500); }
      const all = await mine(f), d = { all, said, kept: await keptNb(ref), first: await cellsOf(`${name}.ipynb`), its: await cellsOf(`${name} (2).ipynb`) };
      ok(J(all) === J([`${name} (2).ipynb`, `${name}.ipynb`]) && J(d.its) === NOW && d.first[0][1] === "there before" && said.length === 1 && said[0].includes(`${name.slice(1)} (2)"`) && !d.kept.length, "…three pages opened at once, then three reloads, and its name taken before: one notebook, with a number, and that name is said", d);
      await close(P, Q, R);
    }
    // (kept text that doesn't say that it's of these files: nothing is made of it, and it stays kept)
    {
      const [f, ref] = await makeNb(), P = await B.tab();
      await A.ev(`(localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, "before"]), JSON.stringify({ text: ${J(J({ cells: [{ id: "c1", code: "from before" }], was: [{ id: "c1", code: "abc" }] }))}, name: ${J(f)}, base: null, as: "notebook", seen: { n: 0, who: "" }, at: Date.now() - 1000 })), true)`);
      await away(f, ""); await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`); await sleep(5000);
      const d = { made: await mine(f), kept: await keptNb(ref), said: await P.ev(`document.querySelector("#kept-said")?.innerText ?? ""`) };
      ok(!d.made.length && d.kept.length === 1 && !d.said, "…kept before it was said whose files it's of: nothing is made of it, and it stays kept", d);
      await close(P);
    }
    // (a cell deleted here too, by its keys: it's not in the notebook made; with no word typed, none is made, and nothing stays kept)
    for (const typed of [true, false]) {
      const [f, ref] = await makeNb(), P = await shownIn(f);
      if (typed) await typeAt(P, " zqzq"); else await P.send("Page.bringToFront");
      await P.ev(`(${T}[1].focus(), window.__still = true, 1)`);
      for (const [key, text] of [["Escape"], ["d", "d"], ["d", "d"]]) { const k = { key, windowsVirtualKeyCode: text ? 68 : 27 }; await P.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...(text ? { text } : {}), ...k }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...k }); }
      await away(f, ""); await lets(P); await P.until(`/isn't saved anymore/.test(${BAR})`, 15_000);
      const did = await P.ev(`${T}.map((t) => t.value)`), before = (await until(async () => (await keptNb(ref)).length === 1, 3000));
      await loaded(P); await until(async () => !(await keptNb(ref)).length, 20_000); await sleep(1500);
      const l = await mine(f), d = { did, before, l, now: l[0] && await cellsOf(l[0]), kept: await keptNb(ref) };
      ok(J(did) === J([typed ? "abc zqzq" : "abc"]) && before && !d.kept.length && (typed ? l.length === 1 && J(d.now) === J([["code", "abc zqzq"]]) : !l.length), typed ? "…a cell deleted here as well: the notebook made is without it" : "…only a cell deleted here, no word typed: no notebook is made, and nothing stays kept", d);
      await close(P);
    }
    // (an earlier text, or a cell with a picture, which isn't kept: no cell goes)
    for (const what of ["an earlier text", "a picture in the cell"]) {
      const [f, ref] = await makeNb(), P = await B.tab();
      if (what !== "an earlier text") await A.ev(`${W}.read(${J(f)}).then(async (r) => { await ${W}.write(${J(f)}, { ...r.content, cells: r.content.cells.map((c) => (c.id === "c2" ? { ...c, attachments: { "a.png": { "image/png": "iVBORw0KGgo=" } } } : c)) }, { base: r.rev }); return 1; })`);
      await A.ev(`(localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, "both"]), JSON.stringify({ text: ${J(J({ cells: [{ id: "c1", code: "abc zqzq" }], was: [{ id: "c1", code: "abc" }, { id: "c2", code: "second" }], gone: ["c2"], file: f }))}, name: ${J(f)}, base: null, as: "notebook", ${what === "an earlier text" ? "old: 1, " : ""}seen: { n: 0, who: "" }, at: Date.now() - 1000 })), true)`);
      await away(f, ""); await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
      const made = await until(async () => (await mine(f)).length === 1, 20_000), now = made && await cellsOf((await mine(f))[0]);
      ok(J(now) === NOW && (await until(async () => !(await keptNb(ref)).length)), `…${what}, and that cell deleted here: it stays in the notebook made`, { now, kept: await keptNb(ref) });
      await close(P);
    }
    // (two accounts, one after the other: each one's own is made once these are its files, the other's neither made nor named, and still kept)
    {
      // (whose the files here are, and who is signed in; every page after it is loaded anew)
      const owner = async (who) => {
        await A.ev(`(async () => { const d = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
          await new Promise((ok, no) => { const t = d.transaction("meta", "readwrite"), m = t.objectStore("meta"); ${who ? `m.put({ account: ${J(who)}, vid: "v", at: 1, held: [] }, "myfiles-keys")` : `m.delete("myfiles-keys")`}; t.oncomplete = ok; t.onerror = () => no(t.error); }); d.close();
          ${who ? `localStorage.setItem("sagebrush-signed-in", ${J(who)})` : `for (const k of ["sagebrush-signed-in", "sagebrush-myfiles-bound"]) localStorage.removeItem(k)`}; return true; })()`);
        await go(A, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
      };
      const P = await B.tab(), got = [];
      const its = []; for (const who of ["one", "two"]) {
        const [f, ref] = await makeNb();
        await A.ev(`(localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, "gone${who}"]), JSON.stringify({ text: ${J(J({ cells: [{ id: "c1", code: `typed by ${who}` }], was: [{ id: "c1", code: "abc" }], file: f }))}, name: ${J(f)}, base: null, as: "notebook", of: ${J(who)}, at: Date.now() - 1000 })), true)`);
        await away(f, ""); its.push([f, ref]);
      }
      for (const who of ["one", "two"]) {
        await owner(who);
        await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
        const k = who === "one" ? 0 : 1, other = its[1 - k];
        const made = await until(async () => (await mine(its[k][0])).length === 1, 20_000); await sleep(3000);
        got.push({ who, made, text: made && (await cellsOf((await mine(its[k][0]))[0]))[0][1], others: (await mine(other[0])).length, kept: [(await keptNb(its[0][1])).length, (await keptNb(its[1][1])).length], named: await P.ev(`document.querySelector("#kept-said")?.innerText.includes(${J(other[0].slice(1))}) ?? false`) });
      }
      await close(P); await owner(null);
      const [x, y] = got;
      ok(x.made && x.text === "typed by one" && !x.others && J(x.kept) === "[0,1]" && !x.named && y.made && y.text === "typed by two" && y.others === 1 && J(y.kept) === "[0,0]" && !y.named, "…typed by two accounts in one browser: each one's own is made where these are its files, the other's neither made nor named, and kept for it", got);
    }
  }

  // ---- on its own page: an earlier text typed on from is said to be that at once
  if (on("old")) {
    const f = await make(".py", "abc"), P = await B.tab();
    await A.ev(`(async () => { localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(f)}, "gone"]), JSON.stringify({ text: "short", base: null, old: 1, fid: (await ${W}.stat(${J(f)})).fid, at: Date.now() - 1000 })); return 1; })()`);
    await open(P, f, true);
    const first = await until(async () => /This is an earlier text of yours/.test(await bar(P, true)));
    await type(P, true, " plus edits", true); await sleep(100);
    const then = await bar(P, true);
    await type(P, true, "short"); await sleep(100);
    const undone = await bar(P, true);
    ok(first && /You typed on from an earlier text/.test(then) && /This is an earlier text/.test(undone) && (await read(f)) === "abc", "on its own page: an earlier text typed on from is said to be so at once, and what it was when that's undone", { first, then, undone });
    await close(P);
  }

  if (on("units")) {
    const c = (id, code, type) => ({ id, code, ...(type ? { type } : {}) }), was = [c("a", "1"), c("b", "2")];
    ok(J(backIn({ cells: was, was, sent: [c("a", "9")] }, [c("a", "9"), c("b", "2")])) === J({ set: [c("a", "1")], insert: [] }), "cells: a save that landed as the page went, and was undone before: undone again");
    ok(backIn({ cells: was, was, sent: [c("a", "9")] }, was) === null && backIn({ cells: was, was, sent: [c("a", "9")] }, [c("a", "8"), c("b", "2")]) === null, "cells: …nothing where it never landed, nor over a change of another's");
    ok(J(backIn({ cells: [c("a", "1", "markdown"), c("b", "2")], was }, was)) === J({ set: [c("a", "1", "markdown")], insert: [] }), "cells: a cell made Markdown is made so again");
    ok(J(backIn({ cells: was, was: [c("a", "x", "markdown"), c("b", "2")] }, [c("a", "x", "markdown"), c("b", "2")])) === J({ set: [c("a", "1", "code")], insert: [] }), "cells: …and one made code, code");
    ok(J(backIn({ cells: [c("a", "1\n2")], was, gone: ["b"] }, was)) === J({ set: [c("a", "1\n2")], insert: [], remove: ["b"] }), "cells: a cell merged into the one above goes, as its text comes back there");
    ok(J(backIn({ cells: [c("a", "1")], was, gone: ["b"] }, [c("a", "1"), c("b", "9")])) === "null" && backIn({ cells: [c("a", "1")], was, gone: ["b"] }, [c("a", "1")]) === null, "cells: …one deleted here and changed elsewhere since stays, and one gone already asks for nothing");
    // (a notebook component that shows one notebook after another)
    const hears = new Map(), nb = { cells: () => [], savedCells: null, on(e, f) { hears.set(e, (hears.get(e) ?? new Set()).add(f)); return () => hears.get(e).delete(f); }, applyEdits: async () => {} };
    const count = () => [...hears.values()].reduce((k, s) => k + s.size, 0), one = () => keepCells(nb, { ref: String(++n), name: () => "x", shown: () => true, back() {}, ask() {} });
    let k = one(); const first = count();
    for (let i = 0; i < 10; i++) { const next = one(); k.end(i % 2 === 0); k = next; }
    const last = count(); k.end(true);
    ok(first === 4 && last === 4 && count() === 0, "cells: a notebook left is listened to no more, however many are shown after another", [first, last, count()]);

    // (the keeper, in a page of its own: an account's file, its text too long for the browser's store)
    const store = () => Object.defineProperties({}, Object.fromEntries(Object.entries({ getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } }).map(([k, value]) => [k, { value }])));
    Object.assign(globalThis, { localStorage: store(), sessionStorage: store(), document: { addEventListener() {}, hidden: false } });
    globalThis.window = globalThis; globalThis.parent = globalThis; globalThis.addEventListener ??= () => {};
    const S = await import("../workspace/hostlink/sign-out.ts");
    const m = await import("../agents/page/kept-files.ts?page");
    // (a cell typed in, typed on and undone, each with its save; the first is answered, and the second lands as the page goes)
    for (const last of ["A", "C"]) {
      let text = "abc";
      const on = {}, of = (code) => [c("a", code)], N = { cells: () => [{ id: "a", type: "code", ta: { value: text } }], savedCells: of(text), on(e, f) { on[e] = f; return () => delete on[e]; }, applyEdits: async () => {} };
      const ref = `aba${last}`, K = keepCells(N, { ref, name: () => "x", shown: () => true, back() {}, ask() {} }); await sleep(20);
      for (text of ["A", "B", last]) { on.change({ cells: of(text) }); m.flush(); }
      N.savedCells = of("A"); on.saved("saved", { more: true }); m.flush();
      const left = Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && k.includes(ref)).map((k) => JSON.parse(JSON.parse(localStorage.getItem(k)).text));
      const all = () => Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && k.includes(ref)).length;
      ok(left.length === 1 && J(backIn(left[0], of("B"))) === J({ set: of(last), insert: [] }), `cells: A, B and ${last} typed, each with its save, the first answered and the second landed as the page went: it's ${last}`, left);
      N.savedCells = of(last); on.saved("saved", {}); m.flush();
      ok(!all(), "cells: …and nothing is kept once the last is answered", all());
      K.end(true);
    }
    // (a cell deleted here goes again; one of another tab's that's saved and was never shown here isn't taken for such)
    for (const shown of [true, false, "later"]) {
      let cells = [c("a", "1"), ...(shown === true ? [c("b", "2")] : [])];
      const on = {}, N = { cells: () => cells.map((x) => ({ id: x.id, type: "code", ta: { value: x.code } })), savedCells: was, on(e, f) { on[e] = f; return () => delete on[e]; }, applyEdits: async () => {} };
      const ref = `gone${shown}`, K = keepCells(N, { ref, name: () => "x", shown: () => true, back() {}, ask() {} }); await sleep(20);
      if (shown === "later") { cells = [c("a", "1"), c("b", "2")]; on.remote?.({}); } // (another tab's, put in here)
      cells = [c("a", "1")]; on.dirty(); m.flush();
      const left = Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && k.includes(ref)).map((k) => backIn(JSON.parse(JSON.parse(localStorage.getItem(k)).text), was));
      ok(J(left) === J(shown ? [{ set: [], insert: [], remove: ["b"] }] : []), shown ? `cells: a cell ${shown === true ? "" : "that came from another tab and is "}deleted here is kept as one that goes` : "cells: …and one never shown here, another tab's, isn't", left);
      K.end(true);
    }
    localStorage.setItem("sagebrush-myfiles-bound", "an account"); // (signed-in.ts)
    m.keepNow(S.UNSAVED_PREFIX + J(["browser", "/note.txt"]), { text: "n".repeat(530_000), base: null });
    m.keepNow(S.UNSAVED_PREFIX + J(["browser", "/short.txt"]), { text: "n", base: null });
    const inTabs = Object.keys(sessionStorage).length, said = m.filesUnsaved();
    // (nobody pressed Sign out, then another account signs out: both stay. Then that account's own sign-out)
    const left = () => Object.keys(sessionStorage).filter((k) => k.startsWith(S.UNSAVED_PREFIX)).length + Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && /note|short/.test(k)).length, all = left();
    S.forgetKept(); const still = [left()];
    S.forgetKept(undefined, false, undefined, true, { of: null, hash: "another account" }); still.push(left());
    S.forgetKept(undefined, false, undefined, true, { of: null, hash: "an account" });
    ok(inTabs === 1 && J(said) === J(["note.txt", "short.txt"]) && all === 2 && J(still) === "[2,2]", "the keeper: an account's text that only the tab has room for is named, as a short one is, and both stay where nobody pressed Sign out or another account signs out", { inTabs, said, all, still });
    ok(!left(), "the keeper: …and both go as that account signs out", Object.keys(sessionStorage));
  }
} catch (e) { ok(false, "the run threw", String(e?.stack ?? e).slice(0, 900)); }
finally { await end(); }
done();
