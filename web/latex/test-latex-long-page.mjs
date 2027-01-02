// ci: web-browser/latex order=52 chrome
// A long document in the LaTeX editor (drawn.ts): shown to its end, only what is near the window drawn; a link, the
// browser's find, printing and going to a place in the source reach what isn't drawn yet; what the person reads stays where
// it is while more is drawn, and when an agent changes the file; a worker replaced starts from the whole document; and
// opening it renders it once. The document is made here, of short chunks; what counts as long is set lower for it.
//   SAGEBRUSH_LATEX_PREVIEW=test SAGEBRUSH_AGENTS=1 bun web/build.ts && python3 web/serve.py 8765 &  CHROME=google-chrome node web/latex/test-latex-long-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const site = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-tex-long-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, "--window-size=1200,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); console.log((ok ? "ok   " : "FAIL ") + what); };

/** A tab on `url`: evaluated in, navigated (resolved once the new document runs), closed. */
async function open(url) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), listeners = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method) for (const f of listeners) f(m);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") fails.push("page error: " + (m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails)).slice(0, 500));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), sleep(20000).then(() => ({ exceptionDetails: { text: "no answer in 20 s" } }))]); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Network.enable");
  const goto = async (u) => {
    await ev("window.__old = true").catch(() => {});
    await send("Page.navigate", { url: u });
    for (let i = 0; i < 600; i++) { if (await ev("!window.__old && document.readyState !== 'loading'").catch(() => false)) return; await sleep(25); }
    throw new Error("never loaded: " + u);
  };
  for (let i = 0; i < 400 && !(await ev("document.readyState === 'complete'").catch(() => false)); i++) await sleep(25);
  const close = async () => { try { ws.close(); } catch {} await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); await sleep(300); };
  return { ev, send, goto, close, on: (f) => listeners.push(f) };
}

const until = async (t, expr, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await t.ev(expr).catch(() => false)) return true; await sleep(100); } return false; };

const N = 900;
const para = (k) => `Paragraph ${k} says $x_{${k}}^2+y=z$ and some words more, word${k}, so that it takes a line or two of the page to read.`;
const DOC = (edit = (s) => s, n = N) => "\\documentclass{own}\n\\input{names}\n\\begin{document}\n\\tableofcontents\n\n" + Array.from({ length: n }, (_, k) => edit((k % 30 ? "" : `\\section{Part ${k / 30}}\\label{s${k / 30}}\n`) + para(k), k)).join("\n\n") + "\n\nLASTWORDS of \\mine, see \\ref{s2}.\n\\end{document}\n";
// (over 2^18 characters, by a comment: the length from which the files are looked for before the first render)
const LONG = (edit) => "% " + "a long comment. ".repeat(12000) + "\n" + DOC(edit);
const P = `document.querySelector(".tex-preview")`, RIGHT = `document.querySelector(".tex-right")`;
const list = `[...document.querySelectorAll(".tex-preview > .ch:not([hidden])")]`, drawnOf = `${list}.filter((c) => c.querySelector(".pc"))`;
const marks = (name) => `performance.getEntriesByType("mark").filter((m) => m.name === "${name}").length`;
// (the first chunk that begins in view: its words, and how far down it begins)
const top = `(() => { const r = ${RIGHT}.getBoundingClientRect(), c = ${list}.find((x) => x.getBoundingClientRect().top >= r.top); return c && { t: c.textContent.replace(/\\s+/g, " ").slice(0, 14), y: Math.round(c.getBoundingClientRect().top - r.top) }; })()`;
const inView = (word) => `(() => { const r = ${RIGHT}.getBoundingClientRect(), c = ${list}.find((x) => x.querySelector(".pc") && x.textContent.includes(${JSON.stringify(word)})); if (!c) return false; const b = c.getBoundingClientRect(); return b.top < r.bottom && b.bottom > r.top; })()`;
// (paragraph k: how far down it begins)
const placeOf = (k) => `(() => { const r = ${RIGHT}.getBoundingClientRect(), c = ${list}.find((x) => x.textContent.includes("Paragraph ${k} ")); return c && { t: "Paragraph ${k}", y: Math.round(c.getBoundingClientRect().top - r.top) }; })()`;
const held = (a, b) => !!a && !!b && a.t === b.t && Math.abs(a.y - b.y) <= 2;

let code = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch {} await sleep(100); }
  let t = await open(site);
  check(await until(t, "!!window.sagebrush?.workspace", 60000), "(the workspace)");
  const put = (path, s) => t.ev(`(async () => { const w = window.sagebrush.workspace, b = new TextEncoder().encode(${JSON.stringify(s)}); const e = await w.stat(${JSON.stringify(path)}).catch(() => null); return e ? (await w.write(${JSON.stringify(path)}, b), e.fid) : (await w.create(${JSON.stringify(path)}, { content: b })).fid; })()`);
  await put("/l/names.tex", "\\newcommand{\\mine}{MYNAME}\n"); await put("/l/own.cls", "\\LoadClass{article}\n");
  const fid = await put("/l/long.tex", LONG());
  await t.ev(`(localStorage.setItem("sagebrush-tex-view", JSON.stringify({ last: "pdf" })), 1)`);
  // (long: over 100 KB of HTML; about 300 KB of it kept drawn. Each worker the page starts is kept for the rows below;
  //  the rest of the document reaches the page once its first pages are there, however busy the computer is)
  const LESS = "window.__sbTexDraw = { all: 1e5, keep: 3e5 };", START = `window.__workers = []; { const W = Worker; window.Worker = class extends W { constructor(...a) { super(...a); if (!/latex-worker/.test(String(a[0]))) return; window.__workers.push(this); let first = false; this.addEventListener("message", (e) => { if (e.data?.first) first = true; else if (first && !window.__firstSeen) { e.stopImmediatePropagation(); const i = setInterval(() => { if (window.__firstSeen) { clearInterval(i); this.dispatchEvent(new MessageEvent("message", { data: e.data })); } }, 10); } }); } }; }
    new MutationObserver(() => { const cs = window.__firstSeen ? [] : [...document.querySelectorAll(".tex-preview > .ch:not([hidden])")]; if (cs.length) window.__firstSeen = { n: cs.length, sign: document.querySelector(".tex-right").dataset.redraw, el: cs.find((c) => /Paragraph 5 /.test(c.textContent)) }; }).observe(document, { childList: true, subtree: true });`;
  const openDoc = async (f = fid, less = LESS) => { const x = await open("about:blank"); await x.send("Page.enable"); await x.send("Page.addScriptToEvaluateOnNewDocument", { source: less + START }); await x.goto(`${site}?tex=${encodeURIComponent(f)}`); return x; };
  const other = t;
  t = await openDoc();
  // (only a test build reads those sizes; another keeps far more drawn, which the rows below would call a fault)
  if (await until(t, "!!document.querySelector('.tex-src')", 60000) && !(await t.ev("!!window.__sbTexWs"))) throw new Error("not a test build: SAGEBRUSH_LATEX_PREVIEW=test bun web/build.ts");
  check(await until(t, `${P}?.textContent.includes("LASTWORDS of MYNAME")`), "a long document: its last words are in the page");
  await sleep(1500);
  let r = await t.ev(`({ all: ${list}.length, drawn: ${drawnOf}.length, stop: /stops here/.test(${P}.textContent), req: ${marks("tex-request")}, contents: ${inView("Contents")} })`);
  check(r.all > N && r.drawn > 3 && r.drawn < 200 && !r.stop && r.contents, `...all its chunks there, those near the window drawn, no note that it stops (${JSON.stringify(r)})`);
  const first = await t.ev(`({ n: window.__firstSeen.n, then: window.__firstSeen.sign, stays: !!window.__firstSeen.el?.isConnected && window.__firstSeen.el.querySelector(".pc") !== null, sign: ${RIGHT}.dataset.redraw ?? null })`);
  check(first.n > 5 && first.n < N && first.stays && first.then === "first" && first.sign === null, `its first pages are shown before the rest is drawn, and stay as they are when it comes (${JSON.stringify(first)})`);
  check(r.req === 1, `opened with one render, its class and its \\input file read first (${r.req})`);

  // ---- to its end, and through it
  await t.ev(`(${RIGHT}.scrollTop = ${RIGHT}.scrollHeight, 1)`);
  check(await until(t, inView("LASTWORDS")), "at the end, the last chunk is drawn");
  const STEPS = `(async () => { const r = ${RIGHT}, out = []; const f = () => new Promise((x) => requestAnimationFrame(() => setTimeout(x, 30)));
    let seen = 0, max = 0, blank = 0, jumps = 0;
    for (let k = 1; k <= 20; k++) { r.scrollTop = (r.scrollHeight - r.clientHeight) * (1 - k / 21); await f(); const v0 = r.getBoundingClientRect(), c = ${list}.find((x) => x.getBoundingClientRect().top >= v0.top), y = () => c.getBoundingClientRect().top, a = y(); for (let i = 0; i < 5; i++) await f();
      const v = r.getBoundingClientRect(); if (${list}.some((c) => { const x = c.getBoundingClientRect(); return x.top < v.bottom && x.bottom > v.top && !c.querySelector(".pc"); })) blank++;
      jumps = Math.max(jumps, Math.abs(y() - a)); max = Math.max(max, ${drawnOf}.length); }
    return { max, blank, jumps }; })()`;
  const steps = await t.ev(STEPS);
  check(steps.blank === 0 && steps.jumps <= 3, `scrolled through in twenty steps: what is in view is always drawn, and stays where it was while more is (${JSON.stringify(steps)})`);
  check(steps.max < 450, `...and what is far away is put away again (${steps.max} of ${r.all} drawn at most)`);

  // (a jump far away: what comes into view is drawn many at a time. The page is laid out at each question about it after a change)
  const jump = await t.ev(`(async () => { const r = ${RIGHT}, f = () => new Promise((x) => requestAnimationFrame(() => setTimeout(x, 30))); r.scrollTop = 0; for (let i = 0; i < 10; i++) await f();
    let wrote = false, layouts = 0; const E = Element.prototype, H = HTMLElement.prototype, i0 = Object.getOwnPropertyDescriptor(E, "innerHTML"), o0 = Object.getOwnPropertyDescriptor(H, "offsetHeight"), n0 = ${drawnOf}.length;
    Object.defineProperty(E, "innerHTML", { ...i0, set(x) { wrote = true; i0.set.call(this, x); } }); Object.defineProperty(H, "offsetHeight", { ...o0, get() { if (wrote) { wrote = false; layouts++; } return o0.get.call(this); } });
    const had = new Set(${drawnOf}); r.scrollTop = r.scrollHeight * 0.3; for (let i = 0; i < 20; i++) await f();
    Object.defineProperty(E, "innerHTML", i0); Object.defineProperty(H, "offsetHeight", o0); return { layouts, drawn: ${drawnOf}.filter((c) => !had.has(c)).length }; })()`);
  check(jump.drawn > 30 && jump.layouts <= 8, `a jump far away: ${jump.drawn} chunks drawn there with the page laid out ${jump.layouts} times`);

  // ---- a link to a part not drawn, and back
  await t.ev(`(${RIGHT}.scrollTop = 0, 1)`); await until(t, inView("Contents"));
  const link = await t.ev(`(() => { const a = [...document.querySelectorAll(".tex-preview a[href^='#']")].find((x) => x.textContent.includes("Part 25")); if (!a) return null; const id = decodeURIComponent(a.getAttribute("href").slice(1)); const had = !!document.getElementById(id); a.click(); return { had }; })()`);
  check(link && !link.had && await until(t, inView("Paragraph 750")), `a link in the contents to a part not drawn yet goes there (${JSON.stringify(link)})`);
  await t.ev("(history.back(), 1)");
  check(await until(t, inView("Contents")), "...and Back to the contents");

  // ---- the browser's own find
  // (the place Back went to is held for half a second)
  await sleep(700);
  // (window.find selects what it finds but, unlike the browser's own box, doesn't bring it into sight)
  const found = await t.ev(`(() => { const ok = window.find("word555,"), at = getSelection().anchorNode?.parentElement.closest(".ch"); const had = !!at?.querySelector(".pc"); at?.scrollIntoView({ block: "center" }); return ok && !!at && !had; })()`);
  check(found && await until(t, inView("word555")), "the browser's find finds words in a part not drawn, and it is drawn there");

  // ---- printed: all of it, then put away again
  const pr = await t.ev(`(async () => { let n = null; const real = window.print; window.print = () => { n = [${drawnOf}.length, ${list}.length]; }; window.sagebrush.latex.print(); for (let i = 0; i < 200 && !n; i++) await new Promise((x) => setTimeout(x, 50)); window.print = real; window.dispatchEvent(new Event("afterprint")); return n; })()`);
  check(pr && pr[0] === pr[1] && await until(t, `${drawnOf}.length < 450`), `printing prints all of it (${JSON.stringify(pr)}), then what is far away is put away`);

  // ---- a passage in the middle selected: commented on there (the first comment of this document)
  await t.ev(`(${RIGHT}.scrollTop = ${RIGHT}.scrollHeight / 2, 1)`); await sleep(1200);
  await t.ev(`(() => { const r = ${RIGHT}.getBoundingClientRect(), p = [...document.querySelectorAll(".tex-preview .p")].find((x) => x.getBoundingClientRect().top > r.top + 100), n = [...p.childNodes].find((x) => x.nodeType === 3 && /some words more/.test(x.data)), i = n.data.indexOf("some words"), g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + 15); getSelection().removeAllRanges(); getSelection().addRange(g); p.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); return 1; })()`);
  check(await until(t, `!!document.querySelector(".sb-cm-go")`, 10000), "words selected in the document: Comment is offered beside them, before any comment was made");
  await t.ev(`(document.querySelector(".sb-cm-go").click(), 1)`); await until(t, `!!document.querySelector(".sb-cm-compose textarea")`, 5000);
  await t.ev(`(document.querySelector(".sb-cm-compose textarea").value = "Why?", document.querySelector(".sb-cm-compose .sb-cm-send").click(), 1)`);
  const cm = await until(t, `document.querySelectorAll(".sb-cm-bubble").length === 1`, 10000) && await t.ev(`(async () => { const W = window.sagebrush.workspace, s = new TextDecoder().decode((await W.read("/l/long.tex")).content), d = JSON.parse(new TextDecoder().decode((await W.read("/l/long.tex.comments.json")).content)), a = d.threads[0].anchor.value ?? d.threads[0].anchor; return s.slice(a.start, a.end); })()`);
  check(cm === "some words more", `...and the comment is on those words of the source (${JSON.stringify(cm)})`);

  // ---- an agent changes the file: above what is read, below it, and what is read itself
  await t.ev(`(${RIGHT}.scrollTop = ${RIGHT}.scrollHeight / 2, 1)`); await sleep(1200);
  let was = await t.ev(top), done = await t.ev(marks("tex-patch-done"));
  const k0 = +/Paragraph (\d+)/.exec(was.t)[1];
  was = await t.ev(placeOf(k0));
  const later = async (edit, what) => {
    await t.ev(`window.sagebrush.workspace.write("/l/long.tex", new TextEncoder().encode(${JSON.stringify(LONG(edit))})).then(() => 1)`);
    check(await until(t, `${marks("tex-patch-done")} > ${done}`), `(${what}: in the preview)`);
    await sleep(500); done = await t.ev(marks("tex-patch-done"));
    return t.ev(placeOf(k0));
  };
  const more = "\n\nAn agent wrote this new paragraph here, a few words.";
  let e1 = (s, k) => (k < 200 && k % 20 === 0 ? s + more : s), now = await later(e1, "ten paragraphs put in far above");
  check(held(was, now), `an agent's edit far above: what is read stays where it is (${JSON.stringify([was, now])})`);
  const e2 = (s, k) => (k === k0 - 1 ? s + more + more : k > 800 ? s.replace("some words", "SOME WORDS") : e1(s, k));
  now = await later(e2, "right above what is read, and far below");
  check(held(was, now), `...right above it, and far below: the same (${JSON.stringify([was, now])})`);
  const e3 = (s, k) => (k === k0 ? s.replace("some words", "changed words") : e2(s, k));
  now = await later(e3, "what is read itself");
  check(held(was, now) && await t.ev(inView("changed words")), `...what is read itself: changed, in its place (${JSON.stringify([was, now])})`);

  // ---- the view made narrower, as when a chat opens beside it, and wide again
  was = await t.ev(placeOf(k0));
  await t.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(900);
  now = await t.ev(placeOf(k0));
  const slim = await t.ev(`${RIGHT}.clientWidth`);
  await t.send("Emulation.clearDeviceMetricsOverride"); await sleep(900);
  const wide = await t.ev(placeOf(k0));
  check(slim < 700 && held(was, now) && held(was, wide), `the view made narrower and wide again: what is read stays where it is (${JSON.stringify([was, now, wide])})`);

  // ---- a worker replaced: the page asks for all of it again; the old one's late reply is nobody's
  const before = await t.ev(`${list}.length`);
  await t.ev(`(() => { const w = window.__workers.at(-1); w.onmessage({ data: { doc: 1, rev: 1e6, ok: true, base: 12345, diff: [], pos: [] } }); return 1; })()`);
  const bogus = await t.ev(`window.__workers.length`);
  await t.ev(`(() => { window.__least = 1e9; window.__mo = new MutationObserver(() => { window.__least = Math.min(window.__least, ${list}.length); }); window.__mo.observe(${P}, { childList: true, subtree: true, attributes: true }); return 1; })()`);
  await later((s, k) => (k === k0 ? s.replace("some words", "again other words") : e2(s, k)), "an edit after it");
  await t.ev(`(() => { const w = window.__workers[0], f = { ps: ["<div>NOBODY</div>"], bs: [17], t: "NOBODY", px: 20 }; if (window.__workers.length > 1) w.onmessage?.({ data: { doc: 1, rev: 1e6, ok: true, base: null, diff: [{ from: 0, drop: 0, add: [f] }], pos: [] } }); return 1; })()`);
  await sleep(400);
  r = await t.ev(`({ n: ${list}.length, workers: ${bogus}, seen: ${inView("again other words")}, nobody: ${P}.textContent.includes("NOBODY"), least: window.__least })`);
  check(r.least > N, `a worker replaced draws the whole document again, never its first pages alone over what is there (${r.least} chunks at least)`);
  check(r.n === before && r.seen && !r.nobody, `a reply that isn't of what the page has, or of a worker since replaced, changes nothing (${JSON.stringify(r)})`);

  // ---- opened, its first pages come and then nothing more: what is typed next is drawn by a new worker once the first one's
  // time is up (watchdog.ts: its timer is run here as soon as the edit is made, if it is still set), and only one is started
  {
    const x = await openDoc(fid, LESS + `window.__cut = 1; { const W = Worker; window.Worker = class extends W {
      set onmessage(f) { super.onmessage = (m) => { if (window.__cut && /latex-worker/.test(this.__url) && window.__workers[0] === this) { if (m.data?.first) window.__firsts = (window.__firsts ?? 0) + 1; else if (!m.data?.began) return; } f(m); }; }
      get onmessage() { return super.onmessage; }
      constructor(...a) { super(...a); this.__url = String(a[0]); } }; }
      { const T = setTimeout, C = clearTimeout; let id = null, f0 = null;
        window.setTimeout = (f, ms, ...a) => { const h = T(f, ms, ...a); if (ms >= 15000 && ms < 30000) { id = h; f0 = f; } return h; };
        window.clearTimeout = (h) => { if (h === id) id = f0 = null; C(h); };
        window.__timeUp = () => { const f = f0; if (!f) return false; clearTimeout(id); f(); return true; }; }`);
    const came = await until(x, "window.__firsts === 1");
    await x.ev(`(() => { const s = document.querySelector(".tex-src"); s.setRangeText("NEWWORDS ", s.value.indexOf("some words"), s.value.indexOf("some words"), "end"); s.dispatchEvent(new InputEvent("input", { bubbles: true })); return 1; })()`);
    await sleep(1000);
    const up = await x.ev("window.__timeUp()");
    const drawn = await until(x, `${P}.textContent.includes("NEWWORDS") && ${P}.textContent.includes("LASTWORDS of MYNAME")`, 40000);
    const n = await x.ev("window.__workers.length");
    check(came && up && drawn && n === 2, `a long document whose rest never comes after its first pages: an edit is drawn all the same, by a new worker (${JSON.stringify({ came, up, drawn, n })})`);
    await x.ev(`(() => { const s = document.querySelector(".tex-src"); s.setRangeText("", s.value.indexOf("NEWWORDS "), s.value.indexOf("NEWWORDS ") + 9, "end"); s.dispatchEvent(new InputEvent("input", { bubbles: true })); return 1; })()`);
    await sleep(2500); await x.close();
  }

  // ---- after all these edits, what the page has is what the document opened anew gives
  // (a number for each chunk's HTML: megabytes of it needn't leave the page. printMode draws all of it at once)
  const all = `(() => { const L = window.sagebrush.latex; L.printMode(true); const h = ${list}.map((c) => { let n = 5381; for (const p of c.children) { const s = p.innerHTML; for (let i = 0; i < s.length; i++) n = (n * 33 ^ s.charCodeAt(i)) | 0; } return n + (c.querySelector(".pc") ? "" : " not drawn"); }); L.printMode(false); return h; })()`;
  const mine = await t.ev(all);
  await t.close();
  t = await openDoc();
  await until(t, `${P}?.textContent.includes("LASTWORDS of MYNAME")`); await sleep(500);
  const anew = await t.ev(all);
  check(mine?.length > N && new Set(mine).size > N && !mine.some((h) => /not/.test(h)) && JSON.stringify(mine) === JSON.stringify(anew), `after the edits the page is the one the file opened anew gives (${mine?.length}, ${anew?.length}; first difference ${mine?.findIndex((h, i) => h !== anew?.[i])})`);
  await t.close();

  // ---- at the sizes a person has, the first pages drawn before it was known to be long: scrolled through the same; and a
  // shorter one, all of it drawn, whose parts not yet seen stand about as high as they are
  t = await openDoc(fid, "");
  await until(t, `${P}?.textContent.includes("LASTWORDS of MYNAME")`); await sleep(1500);
  const own = await t.ev(`({ all: ${list}.length, drawn: ${drawnOf}.length })`), walk = await t.ev(STEPS);
  check(own.drawn < own.all && walk.blank === 0 && walk.jumps <= 3, `a long document at the page's own sizes: what is in view is drawn, and stays where it was while more is (${JSON.stringify({ own, walk })})`);
  await t.close();
  const fw = await other.ev(`(async () => (await window.sagebrush.workspace.create("/l/whole.tex", { content: new TextEncoder().encode(${JSON.stringify(DOC((s) => s, 200))}) })).fid)()`);
  t = await openDoc(fw, "");
  await until(t, `${P}?.textContent.includes("LASTWORDS of MYNAME")`); await sleep(1500);
  const whole = await t.ev(`({ all: ${list}.length, drawn: ${drawnOf}.length, h: ${RIGHT}.scrollHeight })`), walked = await t.ev(STEPS), then = await t.ev(`${RIGHT}.scrollHeight`);
  check(whole.drawn === whole.all && whole.h < 1.5 * then && whole.h > then / 1.5 && walked.jumps < 100, `a shorter one, all drawn: about as high from the start as once it was all seen (${JSON.stringify({ whole, walked, then })})`);
  await t.close();

  // ---- a source over 2 Mi characters, shown: the textarea's own text, nothing laid out behind it; typed in, and gone to
  // from the document (its lines wrap, so where a line is has to be measured)
  const huge = "\\documentclass{article}\n\\begin{document}\nFirst words.\n" + ("% " + "a comment line long enough to be wrapped where it is shown ".repeat(4) + "\n").repeat(9000) + "\nMIDDLE is here.\n\n" + "% more\n".repeat(9000) + "\\end{document}\n";
  const fh = await other.ev(`(async () => (await window.sagebrush.workspace.create("/l/huge.tex", { content: new TextEncoder().encode(${JSON.stringify(huge)}) })).fid)()`);
  await other.ev(`(localStorage.setItem("sagebrush-tex-view", JSON.stringify({ last: "both" })), 1)`);
  t = await openDoc(fh);
  check(await until(t, `${P}?.textContent.includes("MIDDLE is here")`), "a source of over 2 Mi characters beside its document");
  const bare = await t.ev(`({ len: document.querySelector(".tex-src").value.length, behind: document.querySelector(".tex-hl").childNodes.length, colour: getComputedStyle(document.querySelector(".tex-src")).color, said: document.querySelector(".tex-status").textContent })`);
  check(bare.len > 2 * 2 ** 20 && bare.behind === 0 && !/, 0\)$/.test(bare.colour) && /one colour/.test(bare.said), `...its own text is what is seen, and a line says it has no colours (${JSON.stringify(bare)})`);
  await t.ev(`(() => { const c = ${list}.find((x) => x.textContent.includes("MIDDLE")), n = document.createTreeWalker(c, NodeFilter.SHOW_TEXT).nextNode(), g = document.createRange(); g.setStart(n, 0); g.setEnd(n, 6); getSelection().removeAllRanges(); getSelection().addRange(g); c.firstElementChild.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); return 1; })()`);
  await sleep(500);
  // (the caret's line a third of the way down: what is above it in the source, laid out as the textarea lays it out)
  const at = await t.ev(`(() => { const s = document.querySelector(".tex-src"), m = document.createElement("div"), c = getComputedStyle(s); for (const k of ["font", "whiteSpace", "overflowWrap", "tabSize", "paddingLeft", "paddingRight", "paddingTop"]) m.style[k] = c[k]; m.style.cssText += ";position:absolute;visibility:hidden;box-sizing:border-box;width:" + s.clientWidth + "px"; m.textContent = s.value.slice(0, s.selectionStart) + "x"; document.body.append(m); const y = m.offsetHeight - s.scrollTop; m.remove(); return { sel: s.value.slice(s.selectionStart, s.selectionEnd), y: Math.round(y), h: s.clientHeight }; })()`);
  check(at.sel === "MIDDLE" && Math.abs(at.y - at.h / 3) < 40, `a word of the document double-clicked: its source is shown, a third of the way down (${JSON.stringify(at)})`);
  await t.ev(`(document.querySelector(".tex-src").focus(), 1)`); await t.send("Input.insertText", { text: "TYPED" });
  check(await until(t, `${P}.textContent.includes("TYPED is here")`) && await t.ev(`document.querySelector(".tex-hl").childNodes.length === 0`), "...and what is typed there is in the document");
  await t.close(); await other.close();
  code = fails.length ? 1 : 0;
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a long LaTeX document in the page, ${checks} checks`);
process.exit(fails.length ? 1 : code);
