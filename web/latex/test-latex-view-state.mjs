// ci: web-browser/latex order=47 chrome
// Where you were in a .tex (design/view-state.md, the LaTeX editor's adoption, V1): the source's scroll and cursor and
// the preview's scroll kept in this browser and put back when the file opens again (another file and back, a reload,
// a new tab), never given to another file; a target in the address wins; and with the view chunk unreachable the
// editor opens as before, nothing put back and no error.
// The shared rows are view-state-check.mjs's; this page's are the LaTeX editor's own.
//   bun web/build.ts && python3 web/serve.py 8765 &  CHROME=google-chrome node web/latex/test-latex-view-state.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { checkViewKept } from "../workspace/view-state-check.mjs";

const site = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-tex-view-"));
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
  // (run at the start of each page this tab loads from here on: only with the Page domain enabled)
  const atStart = async (source) => { await send("Page.enable"); await send("Page.addScriptToEvaluateOnNewDocument", { source }); };
  return { ev, send, goto, close, atStart, on: (f) => listeners.push(f) };
}

// (the editor laid out and its view chunk done, the kept view put back or not: view.ts's mark)
const ready = `document.querySelector(".tex-right")?.dataset.view === "1" && document.querySelectorAll(".tex-preview .ch").length > 20`;
// (what the person sees: the source's scroll and cursor, and the preview's top group and how far into it; not the
//  preview's scrollTop, which differs for the same view as the groups out of sight are laid out or not)
const read = `(() => { const s = document.querySelector(".tex-src"), r = document.querySelector(".tex-right"), top = r.getBoundingClientRect().top;
  const gs = [...document.querySelectorAll(".tex-preview .ch:not([hidden])")], i = gs.findIndex((g) => g.getBoundingClientRect().bottom > top);
  return { src: Math.round(s.scrollTop), sel: s.selectionStart, group: i, dy: i < 0 ? 0 : Math.round(top - gs[i].getBoundingClientRect().top) }; })()`;
// (the same place, within a few pixels: a scroll put back by line and group can land a fraction of a pixel off)
const same = (a, b) => !!a && !!b && a.sel === b.sel && a.group === b.group && Math.abs(a.src - b.src) <= 4 && Math.abs(a.dy - b.dy) <= 4;
const until = async (t, expr, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await t.ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
const DOC = (k) => "\\documentclass{article}\n\\begin{document}\n" + Array.from({ length: 120 }, (_, i) => `\\section{Part ${k}.${i}}\nWords of paragraph ${i} in document ${k}, enough of them to take a line or two in the preview.\n`).join("\n") + "\\end{document}\n";

let code = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch {} await sleep(100); }
  // two .tex files of this browser's workspace
  let t = await open(site);
  check(await until(t, "!!window.sagebrush?.workspace", 60000), "(the workspace)");
  // (the view last chosen: both, so that both have a place to keep)
  const views = (v) => t.ev(`(localStorage.setItem("sagebrush-tex-view", ${JSON.stringify(JSON.stringify(v))}), 1)`);
  await views({ last: "both" });
  const fids = [];
  for (const k of [1, 2]) fids.push(await t.ev(`window.sagebrush.workspace.create("/view${k}.tex", { content: new TextEncoder().encode(${JSON.stringify(DOC(k))}) }).then((e) => e.fid)`));
  await t.close();
  check(fids.every((f) => typeof f === "string" && f), `(two .tex files: ${JSON.stringify(fids)})`);
  const urlOf = (fid) => `${site}?tex=${encodeURIComponent(fid)}`;
  // (the person scrolls the source down, puts the cursor there, and scrolls the preview two thirds down, to the middle
  //  of the group at the top: a place within a pixel of where a group ends reads as the end of that group or the
  //  start of the next, and a scroll put back can land a fraction of a pixel to either side)
  const set = `(async () => {
    const s = document.querySelector(".tex-src"), r = document.querySelector(".tex-right");
    s.scrollTop = 1200; s.dispatchEvent(new Event("scroll")); s.setSelectionRange(2345, 2345); s.dispatchEvent(new Event("keyup"));
    const middle = () => {
      const top = r.getBoundingClientRect().top, g = [...document.querySelectorAll(".tex-preview .ch:not([hidden])")].find((x) => x.getBoundingClientRect().bottom > top);
      if (g) { const b = g.getBoundingClientRect(); r.scrollTop += b.top + b.height / 2 - top; }
    };
    // (the preview's pieces out of sight keep a placeholder height until a frame lays them out, so what is at the top
    //  can move for a few frames after a scroll, later on a busy machine: read only once three reads, each after two
    //  frames drawn, agree)
    const frames = () => new Promise((x) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(x, 50))));
    const still = async () => { let v = ${read}, same = 0; for (let i = 0; i < 100 && same < 2; i++) { await frames(); const w = ${read}; same = JSON.stringify(w) === JSON.stringify(v) ? same + 1 : 0; v = w; } return same >= 2; };
    r.scrollTop = (r.scrollHeight - r.clientHeight) * 2 / 3;
    const held = [await still()];
    // (then the middle of the group at the top, in the laid-out preview, and held still again: the view the person
    //  leaves, a scroll so it is the one kept)
    middle();
    r.dispatchEvent(new Event("scroll"));
    held.push(await still());
    r.dispatchEvent(new Event("scroll"));
    await new Promise((x) => setTimeout(x, 800));
    // (and whether it did hold still both times, for its own row: never settling is said as that, not as a view off)
    return { ...${read}, held };
  })()`;
  const v = await checkViewKept(check, { name: "tex", open, urlOf, docs: fids, ready, set, read, same });
  check(JSON.stringify(v.held) === "[true,true]", `tex: the preview held still before the view was read, after the scroll and after the move to a group's middle (${JSON.stringify(v.held)})`);
  check(v.src > 600 && v.sel === 2345 && v.group > 20, `tex: the view set is down in both panes, the cursor placed (${JSON.stringify(v)})`);

  // kept in this browser only, ids and numbers: the file's entry as the module writes it
  t = await open(urlOf(fids[0]));
  check(await until(t, ready), "(the file again)");
  const kept = await t.ev(`JSON.parse(localStorage.getItem("sagebrush-view-state"))[${JSON.stringify("tex:" + fids[0])}]?.v ?? null`);
  check(!!kept && Number.isInteger(kept.src?.line) && kept.src.sel === 2345 && Number.isInteger(kept.preview?.anchor) && Number.isFinite(kept.preview?.dy) && Number.isFinite(kept.preview?.frac) && !JSON.stringify(kept).includes("Words"), `tex: kept as numbers only, under tex:<fid> (${JSON.stringify(kept)})`);
  await t.close();

  // a target in the address wins: from a blank tab (a hash-only change of the same address loads nothing)
  t = await open("about:blank");
  await t.goto(`${urlOf(fids[0])}#top`);
  check(await until(t, ready), "(the file with #top)");
  let r = await t.ev(read);
  check(r.src === 0 && r.group === 0, `tex: a target in the address wins over the view kept (${JSON.stringify(r)})`);
  await t.close();

  // (the test review's #1001 rows) a source scroll and a cursor move alone are kept while the file is open; then a preview
  // scroll alone. Read from what's kept, before the page is left
  t = await open(urlOf(fids[1]));
  check(await until(t, ready), "(the second file)");
  const keptOf = (fid) => t.ev(`JSON.parse(localStorage.getItem("sagebrush-view-state"))?.[${JSON.stringify("tex:" + fid)}]?.v ?? null`);
  // (Follow off: the preview following the cursor would be a preview change of its own)
  await t.ev(`(() => { const f = [...document.querySelectorAll(".tex-tools button")].find((b) => b.textContent === "Follow"); if (f?.getAttribute("aria-pressed") === "true") f.click(); return 1; })()`);
  await sleep(800);
  const k0 = await keptOf(fids[1]);
  await t.ev(`(() => { const s = document.querySelector(".tex-src"); s.scrollTop = 900; s.dispatchEvent(new Event("scroll")); s.setSelectionRange(1234, 1234); s.dispatchEvent(new Event("keyup")); return 1; })()`);
  await sleep(800);
  const k1 = await keptOf(fids[1]);
  check(!!k1 && k1.src?.line > 20 && k1.src?.sel === 1234 && k1.src?.line !== k0?.src?.line && JSON.stringify(k1.preview) === JSON.stringify(k0?.preview), `tex: a source scroll and a cursor move alone are kept while the file is open, the preview's place as it was (${JSON.stringify({ k0, k1 })})`);
  await t.ev(`(() => { const r = document.querySelector(".tex-right"); r.scrollTop = (r.scrollHeight - r.clientHeight) / 2; r.dispatchEvent(new Event("scroll")); return 1; })()`);
  await sleep(800);
  const k2 = await keptOf(fids[1]);
  await t.ev(`(() => { const f = [...document.querySelectorAll(".tex-tools button")].find((b) => b.textContent === "Follow"); if (f?.getAttribute("aria-pressed") !== "true") f?.click(); return 1; })()`);
  check(!!k2 && k2.preview?.anchor > 20 && k2.src?.line === k1?.src?.line && k2.src?.sel === 1234, `tex: a preview scroll alone is kept while the file is open (${JSON.stringify(k2)})`);
  await t.close();

  // (the test review's #1001 row) the chunk held while the file opens, and the person scrolls the source first: nothing is put
  // back once the chunk comes, and their place stays
  t = await open("about:blank");
  let held = null;
  t.on((m) => { if (m.method === "Fetch.requestPaused") held = m.params.requestId; });
  // (seen here only when it doesn't go by the page's service worker)
  await t.send("Network.enable"); await t.send("Network.setBypassServiceWorker", { bypass: true });
  await t.send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-latex-view.js*" }] });
  await t.goto(urlOf(fids[1]));
  check(await until(t, `document.querySelectorAll(".tex-preview .ch").length > 20`), "(the file, its view chunk held)");
  for (let i = 0; i < 100 && !held; i++) await sleep(50);
  const box = await t.ev(`(() => { const r = document.querySelector(".tex-src").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await t.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x, y: box.y, deltaX: 0, deltaY: 300 });
  await sleep(500);
  const mine = await t.ev(`Math.round(document.querySelector(".tex-src").scrollTop)`);
  if (held) await t.send("Fetch.continueRequest", { requestId: held });
  await t.send("Fetch.disable");
  check(await until(t, ready), "(the chunk let through)");
  await sleep(300);
  r = await t.ev(read);
  check(!!held && mine > 0 && Math.abs(r.src - mine) <= 4 && r.group <= 2, `tex: the person scrolled the source before the view chunk came: nothing put back, their place stays (${JSON.stringify({ held: !!held, mine, r })})`);
  await t.close();

  // the document alone, its source out of sight: the source's place, which can't be seen, stays the one kept, and is there
  // when the source is shown
  t = await open(site);
  await views({ last: "both", [fids[1]]: "pdf" });
  const src0 = (await keptOf(fids[1])).src;
  await t.goto(urlOf(fids[1]));
  check(await until(t, ready), "(the document alone)");
  await t.ev(`(() => { const r = document.querySelector(".tex-right"); r.scrollTop = 700; r.dispatchEvent(new Event("scroll")); return 1; })()`);
  await sleep(800);
  const k3 = await keptOf(fids[1]);
  await t.ev(`(document.querySelector('.tex-view [data-view="both"]').click(), 1)`);
  await sleep(500);
  const top = await t.ev(`(() => { const s = document.querySelector(".tex-src"), l = document.querySelector(".tex-hl").children[${src0?.line}]; return { off: Math.abs(l.offsetTop - s.scrollTop), sel: s.selectionStart }; })()`);
  check(src0?.line > 10 && JSON.stringify(k3.src) === JSON.stringify(src0) && k3.preview?.anchor > 0 && top.off <= 4 && top.sel === src0.sel, `tex: read as the document alone, the source's place stays kept, and is there when the source is shown (${JSON.stringify({ src0, k3, top })})`);
  await t.close();

  // ---- the parts not seen yet stand about as high as they are, so what comes into view after a scroll stays where it is,
  // and the scrollbar says how long the document is: short paragraphs, code, and slides, whose shape is known
  const paras = Array.from({ length: 200 }, (_, k) => `Paragraph ${k} says $x_{${k}}^2+y=z$ and some words more, so that it takes a line or two of the page to read.`).join("\n\n");
  const code1 = Array.from({ length: 20 }, (_, k) => `\\begin{verbatim}\n${"x = 1\n".repeat(5 + k % 20)}\\end{verbatim}\n\nAfter ${k}.`).join("\n\n");
  for (const [what, cls, body, most] of [["200 short paragraphs", "article", paras, 5], ["code between words", "article", code1, 200],
    ["120 uneven slides", "beamer", Array.from({ length: 120 }, (_, k) => `\\begin{frame}{Slide ${k}}${"Some words of this slide, more on some than on others. ".repeat(k * 7 % 11)}\\end{frame}`).join("\n"), 5]]) {
    const src = `\\documentclass{${cls}}\n\\begin{document}\n${body}\n\\end{document}\n`;
    t = await open(site); await until(t, "!!window.sagebrush?.workspace");
    const f = await t.ev(`window.sagebrush.workspace.create("/${what.replace(/ /g, "-")}.tex", { content: new TextEncoder().encode(${JSON.stringify(src)}) }).then((e) => e.fid)`);
    await t.goto(urlOf(f));
    await until(t, `performance.getEntriesByName("tex-paint").length > 0`); await sleep(500);
    const walk = await t.ev(`(async () => { const r = document.querySelector(".tex-right"), f = () => new Promise((x) => requestAnimationFrame(() => setTimeout(x, 30))), parts = [...document.querySelectorAll(".tex-preview .ch:not([hidden])")], from = r.scrollHeight;
      let jumps = 0;
      for (let k = 1; k <= 15; k++) { r.scrollTop = (r.scrollHeight - r.clientHeight) * (1 - k / 16); await f(); const top = r.getBoundingClientRect().top, c = parts.find((x) => x.getBoundingClientRect().top >= top) ?? parts.at(-1), y = () => c.getBoundingClientRect().top, a = y(); for (let i = 0; i < 4; i++) await f(); jumps = Math.max(jumps, Math.abs(y() - a)); }
      for (const p of document.querySelectorAll(".tex-preview .pc")) p.style.contentVisibility = "visible"; await f();
      return { parts: parts.length, from, is: r.scrollHeight, jumps: Math.round(jumps) }; })()`);
    check(walk.parts >= 20 && walk.from < walk.is * 1.5 && walk.from > walk.is / 1.5 && walk.jumps <= most, `tex: ${what}: as high from the start, about, as once seen, and what is in view stays there (${JSON.stringify(walk)})`);
    await t.close();
  }
  // …also where the document isn't put back where it was: opened at a target, or scrolled before its first render; and left
  // before its first render
  t = await open(site);
  const place0 = { line: 60, sel: 2222 }, KEY = "sagebrush-view-state";
  await t.ev(`(() => { const m = JSON.parse(localStorage.getItem("${KEY}")); m[${JSON.stringify("tex:" + fids[1])}].v.src = ${JSON.stringify(place0)}; localStorage.setItem("${KEY}", JSON.stringify(m)); return 1; })()`);
  const hide = () => views({ last: "both", [fids[1]]: "pdf" }), alone = `document.querySelector(".tex-page")?.dataset.view === "pdf"`;
  const shownAt = async () => { await t.ev(`(document.querySelector('.tex-view [data-view="both"]').click(), 1)`); await sleep(500); return t.ev(`(() => { const s = document.querySelector(".tex-src"), l = document.querySelector(".tex-hl").children[${place0?.line}]; return { off: Math.abs(l.offsetTop - s.scrollTop), sel: s.selectionStart }; })()`); };
  const scrolled = `(() => { const r = document.querySelector(".tex-right"); r.scrollTop = 500; r.dispatchEvent(new Event("scroll")); return 1; })()`;
  for (const how of ["a target in the address", "a wheel before the first render"]) {
    await hide(); await t.close(); t = await open("about:blank");
    if (how.startsWith("a wheel")) await t.atStart(`window.__wheels = 0; setInterval(() => { const e = document.querySelector(".tex-right"); if (e && !e.dataset.view) { window.__wheels++; e.dispatchEvent(new WheelEvent("wheel", { bubbles: true })); } }, 1)`);
    await t.goto(urlOf(fids[1]) + (how.startsWith("a target") ? "#top" : ""));
    check(await until(t, ready) && await t.ev(alone), `(the document alone, ${how})`);
    if (how.startsWith("a wheel")) check(await t.ev("window.__wheels") > 0, "(wheeled before the first render)");
    await t.ev(scrolled); await sleep(800);
    const k = await keptOf(fids[1]), at = await shownAt();
    check(place0?.line > 10 && JSON.stringify(k.src) === JSON.stringify(place0) && at.off <= 4 && at.sel === place0.sel, `tex: read as the document alone, ${how}: the source's place stays kept, and is there when the source is shown (${JSON.stringify({ place0, k, at })})`);
    await sleep(800);
  }
  await hide(); await t.close(); t = await open("about:blank");
  await t.goto(site);
  const whole = await keptOf(fids[1]);
  // (what makes the preview never answers)
  await t.atStart("window.Worker = class extends EventTarget { postMessage() {} terminate() {} };");
  for (const [v, at] of [["pdf", ""], ["both", ""], ["both", "#top"]]) {
    await views({ last: "both", [fids[1]]: v });
    await t.goto(urlOf(fids[1]) + at);
    check(await until(t, `document.querySelector(".tex-page")?.dataset.view === "${v}" && performance.getEntriesByType("resource").some((e) => e.name.includes("sagebrush-latex-view.js") && e.responseEnd)`), `(shown: ${v}${at}, nothing rendered)`);
    await sleep(500);
    const none = await t.ev(`document.querySelectorAll(".tex-preview .ch").length`);
    await t.goto(site);
    const left = await keptOf(fids[1]);
    check(none === 0 && !!whole?.src && !!whole.preview && JSON.stringify(left) === JSON.stringify(whole), `tex: left before its first render, shown: ${v}${at}: both places stay kept (${JSON.stringify({ none, whole, left })})`);
  }
  await t.close();

  // the source scrolled, and the document alone chosen at once: that place is the one kept, and there again
  t = await open(site); await views({ last: "both", [fids[1]]: "both" });
  await t.goto(urlOf(fids[1]));
  check(await until(t, ready), "(both again)");
  const quick = await t.ev(`(() => { const s = document.querySelector(".tex-src"), h = document.querySelector(".tex-hl"); s.scrollTop = h.children[86].offsetTop; s.setSelectionRange(1500, 1500); s.dispatchEvent(new Event("scroll")); document.querySelector('.tex-view [data-view="pdf"]').click(); return s.clientHeight; })()`);
  await sleep(800);
  const k4 = await keptOf(fids[1]);
  check(quick === 0 && k4.src?.line === 86 && k4.src.sel === 1500, `tex: the source scrolled and hidden at once: that place is kept (${JSON.stringify({ quick, k4 })})`);
  await t.close();

  // the view chunk unreachable: the editor opens and works as before, nothing put back, no error
  t = await open("about:blank");
  await t.send("Network.setBlockedURLs", { urls: ["*sagebrush-latex-view.js*"] });
  await t.goto(urlOf(fids[0]));
  const shown = await until(t, `document.querySelectorAll(".tex-preview .ch").length > 20`);
  await sleep(1500);
  r = await t.ev(read);
  const mark = await t.ev(`document.querySelector(".tex-right")?.dataset.view ?? null`);
  check(shown && mark === null && r.src === 0 && r.group === 0, `tex: without the view chunk the file opens at the top, as before (${JSON.stringify({ shown, mark, r })})`);
  await t.close();
  // The file's own view, its two scroll positions, and Back among the preview's links.
  t = await open(site);
  await until(t, "!!window.sagebrush?.workspace", 60000);
  const article = async (name, body) => {
    const text = "\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\n" + body + "\n\\end{document}\n";
    return t.ev(`sagebrush.workspace.create("/${name}.tex", { content: new TextEncoder().encode(${JSON.stringify(text)}) }).then(e => e.fid)`);
  };
  const contents = await article("contents", "\\hyperlink{nowhere}{Gone}\n\\tableofcontents\n" + Array.from({ length: 50 }, (_, i) => `\\section{Part ${i}}\n${"Words go on. ".repeat(120)}\n`).join("\n"));
  const zoomed = await article("zoomed", "\\section{Start}\\label{start}\n" + "Words go on. ".repeat(900) + "See \\ref{start}.");
  const omitted = await article("omitted", "\\hyperlink{big}{Big}\n\n\\begin{tabular}{l}\n\\hypertarget{big}{Here}" + "Word ".repeat(27000) + "\\end{tabular}");
  const readable = await article("readable", "% example \\end{document}\nReadable text.");
  const empty = await article("empty", "% " + "x".repeat(16500));
  const show = (v) => `document.querySelector('.tex-view [data-view="${v}"]').click()`;
  const view = `document.querySelector(".tex-page")?.dataset.view`;
  const right = `document.querySelector(".tex-right")`;
  const visit = async (fid) => {
    await t.goto(urlOf(fid));
    if (!await until(t, `!!${view} && !!window.sagebrush?.latex`)) throw Error("no view for " + fid);
  };
  await views({});
  await visit(readable);
  check(await t.ev(`${view} === "pdf"`), "a commented end does not hide the article's text");
  await visit(empty);
  check(await t.ev(`${view} === "both"`), "a long comment alone leaves the source visible");

  await views(Object.fromEntries(Array.from({ length: 199 }, (_, i) => ["file" + i, "source"])));
  await t.ev(show("pdf"));
  check(await t.ev(`JSON.parse(localStorage.getItem("sagebrush-tex-view")).file0 === "source"`), "the last choice leaves room for 200 files");

  await views({ last: "both" });
  await visit(fids[0]);
  await until(t, ready);
  await t.ev(`(() => { const s = document.querySelector(".tex-src"); s.setSelectionRange(1234, 1234); s.dispatchEvent(new Event("keyup")); })()`);
  await sleep(700);
  await t.ev(`(() => { const s = document.querySelector(".tex-src"); s.setSelectionRange(3456, 3456); s.scrollTop = 2800; s.dispatchEvent(new Event("scroll")); ${show("pdf")}; })()`);
  await sleep(700);
  await visit(fids[0]);
  await until(t, ready);
  await t.ev(show("both"));
  await sleep(500);
  const restored = await t.ev(read);
  check(restored.sel === 3456 && Math.abs(restored.src - 2800) < 30, `hiding the source before its delayed save keeps the latest cursor and line (${JSON.stringify(restored)})`);

  await views({ last: "pdf" });
  await t.ev(`localStorage.setItem("sagebrush-latex-zoom", "200")`);
  await visit(zoomed);
  const link = `".tex-preview a[href^='#']"`;
  const back = async () => { await t.ev("history.back()"); await until(t, "!location.hash"); await sleep(800); };
  await until(t, `!!document.querySelector(${link}) && ${right}.dataset.view === "1"`);
  // (to its end: the paragraph has its own height only once it has been laid out in sight)
  await until(t, `(${right}.scrollTop = ${right}.scrollHeight, ${right}.scrollTop > 5000)`, 10000);
  await sleep(700);
  // (where the paragraph is in view, not how far down the preview is scrolled: what is above it has its own height once it
  //  has been in sight, as the link's place has after the jump)
  const at = `(() => { const r = ${right}, g = [...r.querySelectorAll(".tex-preview > .ch:not([hidden])")].at(-1).getBoundingClientRect(), b = r.getBoundingClientRect(); return { top: Math.round(g.top - b.top), end: Math.round(r.scrollHeight - r.clientHeight - r.scrollTop), down: Math.round(r.scrollTop) }; })()`;
  const from = await t.ev(at);
  await t.ev(`document.querySelector(${link}).click()`);
  await sleep(700);
  const jumped = await t.ev(`!!location.hash && ${right}.scrollTop < 500`);
  await back();
  const after = await t.ev(at);
  check(jumped && from.down > 5000 && from.top < -5000 && Math.abs(after.top - from.top) < 5 && from.end < 5 && after.end < 5, `Back restores the bottom of a long paragraph at 200% zoom (${JSON.stringify(from)} to ${JSON.stringify(after)})`);
  await t.ev(`localStorage.removeItem("sagebrush-latex-zoom")`);

  await visit(contents);
  await until(t, ready);
  await t.ev(`${right}.scrollTop = 650`);
  await sleep(500);
  await t.ev(`[...document.querySelectorAll(${link})].find(a => /Part 31$/.test(a.textContent)).click()`);
  const atSection = await until(t, `!!location.hash && ${right}.scrollTop > 2000`);
  await t.ev(show("source"));
  await back();
  await t.ev(show("pdf"));
  await sleep(700);
  const visible = await t.ev(`${right}.scrollTop`);
  check(atSection && Math.abs(visible - 650) < 5, `Back waits for the preview to be shown again (${visible})`);

  await visit(omitted);
  await until(t, `!!document.querySelector(${link}) && ${right}.dataset.view === "1"`);
  const said = `document.querySelector(".tex-status").textContent`;
  await t.ev(`document.querySelector(${link}).click()`);
  check(await t.ev(`!!document.querySelector(".tex-preview .toolarge") && /preview doesn't show/.test(${said})`), "a target inside an oversized table is reported as omitted");

  // Open two files of the same place, with a fresh frame id each time; the page around names the document (place-views.ts).
  await views({});
  await t.ev(`window.pane = (path) => {
    window.frame?.remove();
    const f = window.frame = document.createElement("iframe");
    const fid = crypto.randomUUID(), bytes = new TextEncoder().encode("Hello");
    window.onmessage = ({ source, data: d }) => {
      if (source !== f.contentWindow || d?.t !== "place" || d.fid !== fid) return;
      const value = d.op === "hello" ? { path, doc: path.charCodeAt(1).toString(16).padStart(16, "0"), address: "host:" + path, place: "host", label: "Host", acts: [] }
        : d.op === "list" ? [] : d.path === path ? { bytes, size: bytes.length, etag: "1" } : null;
      source.postMessage({ t: "place-reply", fid, id: d.id, value }, location.origin);
    };
    f.src = "/?tex=" + fid + "&place=1&latex=1&embed=1";
    document.body.append(f);
  }; true`);
  const pane = async (file, choose) => {
    await t.ev(`pane("/${file}.tex")`);
    const doc = "frame.contentDocument";
    if (!await until(t, view.replace("document", doc))) throw Error("no pane " + file);
    if (choose) await t.ev(show(choose).replace("document", doc));
    return t.ev(view.replace("document", doc));
  };
  await pane("A", "source"); await pane("B", "pdf");
  check(await pane("A") === "source", "a chat pane remembers each file across frame replacements");
  await pane("C", "pdf"); await pane("D", "source");
  check(await pane("C") === "pdf", "a different chat file's Source choice cannot replace a saved PDF choice");
  await views({ last: "both" });
  await t.close();

  // A slow reader must not change what an immediate print-to-PDF sees. Fail that
  // same request, then allow the retry and check the missing link in the same tab.
  t = await open("about:blank");
  await t.send("Network.setBypassServiceWorker", { bypass: true });
  let request, retry = false;
  t.on((m) => {
    if (m.method === "Fetch.requestPaused") request = m.params.requestId;
    if (m.method === "Network.responseReceived" && m.params.response.url.includes("sagebrush-latex-reader.js?")) retry = true;
  });
  await t.send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-latex-reader.js*" }] });
  await visit(contents);
  await until(t, ready);
  await t.ev("sagebrush.latex.printMode(true)");
  const pdf = await t.send("Page.printToPDF");
  const pages = Buffer.from(pdf.data, "base64").toString("latin1").match(/\/Type\s*\/Page\b/g)?.length;
  check(!!request && pages > 5, `printMode prints the document immediately while the reader is delayed (${pages} pages)`);
  await t.send("Fetch.failRequest", { requestId: request, errorReason: "Failed" });
  await t.send("Fetch.disable");
  await sleep(300);
  await t.ev(`sagebrush.latex.printMode(false); document.querySelector(${link}).click()`);
  for (let i = 0; i < 100 && !retry; i++) await sleep(50);
  await sleep(300);
  check(retry && await t.ev(`!location.hash && /doesn't have the place/.test(${said})`), "a click after the links' chunk failed fetches it again, and the link is followed in the open file");
  await t.close();
  code = fails.length ? 1 : 0;
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the LaTeX editor's kept view, ${checks} checks`);
process.exit(fails.length ? 1 : code);
