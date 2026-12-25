// ci: web-runner order=198 runner=bun chrome
// A Delegate task's proposal for the person to read (proposal-view.ts), in a real browser, from a fake source (the
// page's view of the host's tasks.diff and tasks.file): its list, each kind of file's diff, the notebook as proposed
// (read only, no code run, outputs filtered), a .tex rendered (a stand-in LaTeX module: what it's given and when it's
// let go), a .md rendered by the host's Markdown renderer (a stand-in), a plain text file as text, code and boards as
// "Diff only", its bounds, a failing source, one open at a time, close, and the host page's actions at its foot.
//   CHROME=google-chrome bun web/workspace/review/test-proposal-view.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../../test-port.mjs";

const here = new URL("..", import.meta.url).pathname;
const site = mkdtempSync(join(tmpdir(), "sb-proposal-site-"));
writeFileSync(join(site, "entry.ts"), `export { openProposal, PROPOSAL_TEXT, PROPOSAL_LIMITS } from ${JSON.stringify(join(here, "review", "proposal-view.ts"))};`);
const built = await Bun.build({ entrypoints: [join(site, "entry.ts")], outdir: site, naming: "pv.js", target: "browser", format: "esm" });
if (!built.success) { console.error(built.logs.join("\n")); process.exit(1); }
const nbBuilt = await Bun.build({ entrypoints: [join(here, "..", "notebook", "index.js")], outdir: site, naming: "nb.js", target: "browser", format: "esm" });
if (!nbBuilt.success) { console.error(nbBuilt.logs.join("\n")); process.exit(1); }

// (the documents: an ipynb whose proposal changes a cell, adds one with a picture, an html output and a script, and
//  a text file, a deleted file, an added file and a picture)
const nb = (cells) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3" } }, cells });
const code = (id, src, outputs = []) => ({ id, cell_type: "code", source: src, outputs, execution_count: outputs.length ? 1 : null, metadata: {} });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FILES = {
  base: {
    "nb.ipynb": nb([code("c1", "x = 1"), code("c2", "print(x)"), { id: "m1", cell_type: "markdown", source: "# Title", metadata: {} }]),
    "notes.txt": "one\ntwo\nthree\n",
    "old.txt": "gone\n",
    "doc.tex": "\\documentclass{article}\n\\begin{document}\nOld text.\n% \\input{commented}\n\\end{document}\n",
    "readme.md": "# Old title\n\nSome text.\n",
    "page.txt": "plain\n",
    "calc.py": "x = 1\n",
    "plan.board.json": "{\"v\":1,\"items\":[]}\n",
  },
  proposal: {
    "nb.ipynb": nb([code("c1", "x = 2"), code("c2", "print(x)"), code("c3", "plot()", [
      { output_type: "display_data", data: { "image/png": PNG, "text/plain": "<Figure>" }, metadata: {} },
      { output_type: "display_data", data: { "text/html": "<b id=planted>bold</b><img src=x onerror=\"window.__ran=1\"><script>window.__ran=2</script>" }, metadata: {} },
    ]), { id: "m1", cell_type: "markdown", source: "# Title", metadata: {} }]),
    "notes.txt": "one\nTWO\nthree\n",
    "new.md": "fresh\n",
    "pic.png": "\x89PNG...",
    "doc.tex": "\\documentclass{article}\n\\begin{document}\n\\section{Results}\nNew text.\n\\input{more}\n\\end{document}\n",
    "fresh.tex": "\\documentclass{article}\n\\begin{document}\nFresh.\n\\end{document}\n",
    "readme.md": "# New title\n\nSome text.\n",
    "page.txt": "<b id=txtplanted>bold</b><img src=x onerror=\"window.__ranTxt=1\">\n",
    "calc.py": "x = 2\n",
    "plan.board.json": "{\"v\":1,\"items\":[{\"id\":\"a\"}]}\n",
  },
};
const LIST = { base: "1111111aaaaaaaa", proposal: "2222222bbbbbbbb", round: 2, seq: 9, files: [
  { path: "nb.ipynb", kind: "notebook", change: "modified" },
  { path: "notes.txt", kind: "text", change: "modified" },
  { path: "old.txt", kind: "text", change: "deleted" },
  { path: "new.md", kind: "text", change: "added" },
  { path: "pic.png", kind: "file", change: "added" },
] };
// (a proposal of .tex files: one changed, one added, beside a text file)
const TEXLIST = { base: "1111111aaaaaaaa", proposal: "2222222bbbbbbbb", round: 1, seq: 3, files: [
  { path: "doc.tex", kind: "tex", change: "modified" },
  { path: "fresh.tex", kind: "tex", change: "added" },
  { path: "notes.txt", kind: "text", change: "modified" },
] };
// (a proposal of a Markdown file, a plain text file that looks like HTML, code and a board)
const MDLIST = { base: "1111111aaaaaaaa", proposal: "2222222bbbbbbbb", round: 1, seq: 4, files: [
  { path: "readme.md", kind: "text", change: "modified" },
  { path: "page.txt", kind: "text", change: "modified" },
  { path: "calc.py", kind: "code", change: "modified" },
  { path: "plan.board.json", kind: "board", change: "modified" },
] };
// (inlined into the page's script: "<" escaped, so a "</script>" in a document can't end it)
const safe = (v) => JSON.stringify(v).replace(/</g, "\\u003c");
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>proposal test</title><div id="p"></div><script type="module">
import { openProposal, PROPOSAL_TEXT, PROPOSAL_LIMITS } from "./pv.js";
const FILES = ${safe(FILES)}, LIST = ${safe(LIST)};
window.TEXLIST = ${safe(TEXLIST)}; window.MDLIST = ${safe(MDLIST)};
// (a stand-in for the host page's Markdown renderer: what it's given; its HTML marks the first line)
window.mdCalls = [];
const mdStub = (src) => { window.mdCalls.push(src); return '<h2 class="stub-md">' + src.split("\\n")[0].replace(/[<>&]/g, "") + "</h2>"; };
// (a stand-in for the LaTeX page module: what mountEditor is given, and each mount let go)
window.tex = { mounts: [], destroyed: 0 };
const texMod = { mountEditor: (root, opts) => {
  window.tex.mounts.push({ text: opts.text, readOnly: opts.readOnly, layout: opts.layout });
  root.append(Object.assign(document.createElement("div"), { className: "stub-tex", textContent: "RENDERED " + opts.text }));
  return { destroy: () => { window.tex.destroyed++; root.textContent = ""; } };
} };
const commitSide = (c) => (c === LIST.base ? "base" : c === LIST.proposal ? "proposal" : null);
window.T = PROPOSAL_TEXT; window.L = PROPOSAL_LIMITS;
window.FILES_PROPOSAL_DOC = FILES.proposal["doc.tex"]; window.FILES_BASE_DOC = FILES.base["doc.tex"];
window.FILES_PROPOSAL_MD = FILES.proposal["readme.md"]; window.FILES_PROPOSAL_TXT = FILES.proposal["page.txt"];
window.reads = [];
window.calls = { fromFile: 0, mount: 0 };
// (a notebook's .ipynb text padded with trailing spaces (JSON allows them) to exactly n UTF-8 bytes; with fill, a
//  multibyte character repeated in a cell first, so its length in UTF-16 units is far under its bytes)
window.padded = (n, fill) => {
  const head = JSON.parse(FILES.proposal["nb.ipynb"]);
  if (fill) head.cells[0].source = fill;
  const t = JSON.stringify(head), bytes = new TextEncoder().encode(t).length;
  return bytes > n ? t : t + " ".repeat(n - bytes);
};
window.make = (o = {}) => ({
  diff: async () => { if (o.failDiff) throw new Error("no"); return o.list ?? LIST; },
  file: async (path, commit) => {
    window.reads.push(path + "@" + commit.slice(0, 7));
    if (o.slow?.[path]) await new Promise((r) => setTimeout(r, o.slow[path]));
    if (o.big === path) return "x".repeat(PROPOSAL_LIMITS.bytes + 1);
    if ((o.nbBytes || o.nbFill) && path === "nb.ipynb") return window.padded(o.nbBytes ?? 0, o.nbFill);
    // (under the bound in UTF-16 units, over it in UTF-8 bytes: 3 bytes each)
    if (o.wide === path) return "\u4e00".repeat(Math.floor(PROPOSAL_LIMITS.bytes / 2));
    const side = commitSide(commit);
    return side ? FILES[side][path] ?? null : null;
  },
});
window.open1 = (o, withActions) => {
  const p = document.getElementById("p");
  const actions = withActions ? Object.assign(document.createElement("div"), { id: "acts", textContent: "ACTIONS" }) : undefined;
  window.view?.close();
  const latex = o.latex === "stub" ? () => new Promise((r) => setTimeout(() => r(texMod), o.latexDelay ?? 0)) : o.latex === "fail" ? () => Promise.reject(new Error("no")) : undefined;
  const markdown = o.markdown === "stub" ? mdStub : undefined;
  window.view = openProposal(window.make(o), p, { notebook: () => import("./nb.js").then((m) => ({ ...m, fromFile: (...a) => { window.calls.fromFile++; return m.fromFile(...a); }, createNotebook: (...a) => { window.calls.mount++; return m.createNotebook(...a); } })), latex, markdown, actions });
  return true;
};
window.clickFile = (path) => { [...document.querySelectorAll("#p .file .path")].find((b) => b.textContent === path).click(); return true; };
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (!["/", "/pv.js", "/nb.js"].includes(p)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(join(site, p === "/" ? "index.html" : p.slice(1))), { headers: { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html" } });
} });
const url = `http://127.0.0.1:${server.port}/`;

let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-proposal-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
process.on("exit", () => { try { chrome.kill(); } catch {} });
const fails = [];
let checks = 0;
const ok = (cond, what, got) => { checks++; if (!cond) fails.push(`${what}${got === undefined ? "" : `  ${JSON.stringify(got).slice(0, 300)}`}`); if (process.env.SHOW) console.log((cond ? "  ok   " : "  FAIL ") + what); };

let code1 = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch {} await sleep(100); }
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") fails.push("page error: " + (m.params.exceptionDetails?.exception?.description ?? "").slice(0, 300));
  };
  const send = (method, params = {}) => Promise.race([
    new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); }),
    sleep(15000).then(() => { throw new Error(`no answer to ${method}`); }),
  ]);
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const until = async (expr, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  await send("Runtime.enable");
  await until("window.ready === true");

  // ---- the list
  await ev("window.open1({}, true)");
  await until("document.querySelectorAll('#p .file').length === 5");
  const head = await ev(`({ h: document.querySelector('#p h3')?.textContent, st: document.querySelector('#p .st')?.textContent, rows: [...document.querySelectorAll('#p .file')].map((r) => r.textContent), acts: document.querySelector('#p .sbpv + #acts')?.textContent ?? null })`);
  ok(head.h === "Proposal, round 2" && head.st === "5 files changed · from 1111111 to 2222222", "the header: its round, its files and both commits, short", head);
  ok(head.rows.join("|") === "nb.ipynb changed|notes.txt changed|old.txt deleted|new.md added|pic.png added", "each changed file a row, with its change", head.rows);
  ok(head.acts === "ACTIONS", "the host page's actions at the foot", head.acts);
  // (the actions beside what is drawn: kept while it is read again, and when that read fails)
  await ev("window.open1({ failDiff: true }, true)");
  await until("!!document.querySelector('#p .sbpv .msg')");
  ok((await ev(`document.querySelector('#p .sbpv + #acts')?.textContent ?? null`)) === "ACTIONS", "a read that fails: the host page's actions still there");
  await ev("window.open1({}, true)");
  await until("document.querySelectorAll('#p .file').length === 5");
  ok((await ev("window.reads.length")) === 0, "nothing read before a file is opened", await ev("window.reads"));

  // ---- a notebook: cell by cell, and as proposed
  await ev("window.clickFile('nb.ipynb')");
  await until("!!document.querySelector('#p details .sbnb, #p details .nb-root, #p details .cell textarea')", 15000);
  const nbv = await ev(`(() => { const f = [...document.querySelectorAll('#p .file')][0]; return { chg: f.querySelectorAll('.cell.chg').length, add: f.querySelectorAll('.cell.add').length, del: f.querySelectorAll('.cell.del').length, folds: [...f.querySelectorAll('.fold')].map((x) => x.textContent), diffText: [...f.querySelectorAll('.cell pre.diff')].map((p) => p.textContent), summary: f.querySelector('details summary')?.textContent, reads: window.reads.slice() }; })()`);
  ok(nbv.chg === 1 && nbv.add === 1 && nbv.del === 0, "a notebook's diff: the changed cell and the added one", nbv);
  ok(nbv.diffText.some((t) => /- x = 1/.test(t) && /\+ x = 2/.test(t)) && nbv.diffText.some((t) => /\+ plot\(\)/.test(t)), "the changed cell's line diff, the added cell's code", nbv.diffText);
  ok(nbv.reads.join() === "nb.ipynb@1111111,nb.ipynb@2222222", "both sides read, at the base and the proposal commits", nbv.reads);
  ok(nbv.summary === "The notebook as proposed", "the notebook as proposed, under its own heading", nbv.summary);
  await sleep(800);
  const mount = await ev(`(() => { const d = document.querySelector('#p details'); d.open = true; const imgs = [...d.querySelectorAll('img')].map((i) => i.getAttribute('src')?.slice(0, 22)); const btns = [...d.querySelectorAll('button')]; return { imgs, enabled: btns.filter((b) => !b.disabled).length, scripts: d.querySelectorAll('script').length, ran: window.__ran ?? null, planted: !!document.getElementById('planted'), h1: d.querySelectorAll('h1').length, rawTitle: [...d.querySelectorAll('textarea, pre, .raw, code')].some((e) => /# Title/.test(e.value ?? e.textContent)), editable: [...d.querySelectorAll('textarea')].filter((t) => !t.readOnly && !t.disabled).length }; })()`);
  ok(mount.imgs.some((s) => s?.startsWith("data:image/png")) && mount.scripts === 0 && mount.ran === null, "the notebook as proposed: its picture shown; its html output's script and onerror never run", mount);
  ok(!mount.planted, "the notebook as proposed: an html output's markup isn't shown at all (outputs.ts's filter)", mount);
  ok(mount.h1 === 0 && mount.rawTitle, "the notebook as proposed: a Markdown cell shown as its text, not rendered (outputs.ts's filter)", mount);
  ok(mount.enabled === 0 && mount.editable === 0, "the notebook as proposed is read only: no button, nothing to type in", mount);

  // ---- a text file, a deletion, an addition, a picture
  await ev("window.clickFile('notes.txt')");
  await until("[...document.querySelectorAll('#p .file')][1].querySelector('pre.diff')");
  const txt = await ev(`(() => { const f = [...document.querySelectorAll('#p .file')][1]; return { minus: [...f.querySelectorAll('.l-')].map((x) => x.textContent), plus: [...f.querySelectorAll('.l\\\\+')].map((x) => x.textContent), nbGone: !document.querySelector('#p details') }; })()`);
  ok(txt.minus.join() === "- two" && txt.plus.join() === "+ TWO", "a text file line by line", txt);
  ok(txt.nbGone, "opening another file lets the notebook go (one file open at a time)", txt);
  await ev("window.clickFile('old.txt')");
  await until("[...document.querySelectorAll('#p .file')][2].querySelector('pre.diff')");
  ok((await ev(`[...[...document.querySelectorAll('#p .file')][2].querySelectorAll('.l-')].map((x) => x.textContent).join()`)) === "- gone" && (await ev("window.reads.slice(-1)[0]")) === "old.txt@1111111", "a deleted file: its lines removed, only the base read");
  await ev("window.clickFile('new.md')");
  await until("[...document.querySelectorAll('#p .file')][3].querySelector('pre.diff')");
  ok((await ev(`[...[...document.querySelectorAll('#p .file')][3].querySelectorAll('.l\\\\+')].map((x) => x.textContent).join()`)) === "+ fresh", "an added file: its lines added");
  await ev("window.clickFile('pic.png')");
  await until("[...document.querySelectorAll('#p .file')][4].querySelector('p')");
  ok((await ev(`[...document.querySelectorAll('#p .file')][4].querySelector('p').textContent`)) === "No preview for this kind of file.", "a picture: no preview, said so");

  // ---- a .tex: its diff, and under it the document rendered (the stand-in module: its text, read only, preview alone)
  const texRows = () => ev(`[...document.querySelectorAll('#p .file')].map((f) => f.querySelector('.path').textContent)`);
  const texState = () => ev(`(() => { const r = document.querySelector('#p .tex-rendered'); return { mounts: window.tex.mounts.slice(), destroyed: window.tex.destroyed, buttons: r ? [...r.querySelectorAll('button')].map((b) => b.textContent + ":" + b.getAttribute('aria-pressed')) : null, note: r?.querySelector('p.st:not(:first-child)')?.textContent ?? null, shown: r?.querySelector('.stub-tex')?.textContent ?? null, plus: [...document.querySelectorAll('#p .l\\\\+')].map((x) => x.textContent), msg: document.querySelector('#p .file .msg')?.textContent ?? null }; })()`);
  await ev("window.tex = { mounts: [], destroyed: 0 }; window.open1({ list: window.TEXLIST, latex: 'stub' })");
  await until("document.querySelectorAll('#p .file').length === 3");
  ok((await texRows()).join() === "doc.tex,fresh.tex,notes.txt" && (await ev("window.tex.mounts.length")) === 0, "a .tex proposal's list: nothing rendered before a file is opened");
  await ev("window.clickFile('doc.tex')");
  await until("!!document.querySelector('#p .tex-rendered .stub-tex')");
  const t1 = await texState();
  ok(t1.plus.includes("+ \\section{Results}") && t1.mounts.length === 1 && t1.mounts[0].text === await ev("FILES_PROPOSAL_DOC") , "a changed .tex: its line diff, and under it the proposal's text rendered", t1);
  ok(t1.mounts[0].readOnly === true && t1.mounts[0].layout === "preview", "rendered read only, the preview alone (mountEditor's readOnly and layout preview)", t1.mounts);
  ok(JSON.stringify(t1.buttons) === JSON.stringify(["As proposed:true", "Before:false"]), "As proposed shown first, Before offered", t1.buttons);
  ok(t1.note === "Only this file is rendered: the files it includes aren't shown here.", "a proposal that \\inputs another file: said that only this file is rendered", t1.note);
  await ev("[...document.querySelectorAll('#p .tex-rendered button')].find((b) => b.textContent === 'Before').click()");
  await until("window.tex.mounts.length === 2");
  const t2 = await texState();
  ok(t2.destroyed === 1 && t2.mounts[1].text === await ev("FILES_BASE_DOC") && JSON.stringify(t2.buttons) === JSON.stringify(["As proposed:false", "Before:true"]), "Before: the proposal's render let go, the base's text rendered in its place", t2);
  ok(t2.note === "", "the base's \\input only in a comment: no note", t2.note);
  await ev("window.clickFile('fresh.tex')");
  await until("window.tex.mounts.length === 3");
  const t3 = await texState();
  ok(t3.destroyed === 2 && JSON.stringify(t3.buttons) === JSON.stringify(["As proposed:true"]) && /Fresh\./.test(t3.mounts[2].text), "an added .tex: the earlier render let go; only As proposed (no Before)", t3);
  await ev("window.clickFile('notes.txt')");
  await until("[...document.querySelectorAll('#p .file')][2].querySelector('pre.diff')");
  const t4 = await texState();
  ok(t4.destroyed === 3 && t4.mounts.length === 3 && t4.buttons === null, "a text file: the render let go, nothing rendered for it", t4);
  await ev("window.clickFile('doc.tex')");
  await until("window.tex.mounts.length === 4");
  await ev("window.view.close()");
  await sleep(200);
  ok((await ev("window.tex.destroyed")) === 4 && (await ev("document.getElementById('p').childElementCount")) === 0, "close: the render let go, the panel emptied");
  // (a render overtaken: the module still loading when another file is opened is never mounted)
  await ev("window.tex = { mounts: [], destroyed: 0 }; window.open1({ list: window.TEXLIST, latex: 'stub', latexDelay: 1200 })");
  await until("document.querySelectorAll('#p .file').length === 3");
  await ev("window.clickFile('doc.tex')");
  await sleep(150);
  await ev("window.clickFile('notes.txt')");
  await sleep(1800);
  ok((await ev("window.tex.mounts.length")) === 0 && (await ev("!document.querySelector('#p .tex-rendered')")), "a .tex overtaken by another open while its module loads: never rendered");
  // (no LaTeX module on this page: the diff only; a module that fails to load: the diff kept, said so)
  await ev("window.tex = { mounts: [], destroyed: 0 }; window.open1({ list: window.TEXLIST })");
  await until("document.querySelectorAll('#p .file').length === 3");
  await ev("window.clickFile('doc.tex')");
  await until("!!document.querySelector('#p pre.diff')");
  await sleep(300);
  ok((await ev("!document.querySelector('#p .tex-rendered') && !document.querySelector('#p .file .msg')")) && (await ev("window.tex.mounts.length")) === 0, "a page without the LaTeX editor: a .tex's diff only, nothing said");
  await ev("window.open1({ list: window.TEXLIST, latex: 'fail' })");
  await until("document.querySelectorAll('#p .file').length === 3");
  await ev("window.clickFile('doc.tex')");
  await until("!!document.querySelector('#p .file .msg')");
  const t5 = await texState();
  ok(t5.msg === "Can't show the rendered document here." && t5.plus.length > 0 && t5.mounts.length === 0, "a LaTeX module that fails to load: the diff kept, said so", t5);
  await ev("window.open1({ list: window.TEXLIST, latex: 'stub', big: 'doc.tex' })");
  await until("document.querySelectorAll('#p .file').length === 3");
  await ev("window.clickFile('doc.tex')");
  await until("!!document.querySelector('#p .file p')");
  ok((await ev("window.tex.mounts.length")) === 0 && (await ev("document.querySelector('#p .file p').textContent")) === "Too large to show here.", "a .tex past PROPOSAL_LIMITS.bytes: neither diffed nor rendered");

  // ---- a .md rendered by the host's renderer, a plain text file as text, code and a board: "Diff only"
  const fileAt = (i) => `[...document.querySelectorAll('#p .file')][${i}]`;
  await ev("window.mdCalls = []; window.open1({ list: window.MDLIST, markdown: 'stub' })");
  await until("document.querySelectorAll('#p .file').length === 4");
  ok((await ev("window.mdCalls.length")) === 0, "a Markdown proposal's list: nothing rendered before a file is opened");
  await ev("window.clickFile('readme.md')");
  await until("!!document.querySelector('#p .md-rendered .stub-md')");
  const m1 = await ev(`(() => { const f = ${fileAt(0)}, r = f.querySelector('.md-rendered'); return { plus: [...f.querySelectorAll('.l\\\\+')].map((x) => x.textContent), shown: r.querySelector('.stub-md')?.textContent, buttons: [...r.querySelectorAll('button')].map((b) => b.textContent + ":" + b.getAttribute('aria-pressed')), calls: window.mdCalls.slice() }; })()`);
  ok(m1.plus.join() === "+ # New title" && m1.shown === "# New title" && m1.calls.length === 1 && m1.calls[0] === await ev("FILES_PROPOSAL_MD"), "a changed .md: its line diff, and under it the proposal's text through the host's renderer, shown as its HTML", m1);
  ok(JSON.stringify(m1.buttons) === JSON.stringify(["As proposed:true", "Before:false"]), "a .md: As proposed shown first, Before offered (the same shape as a .tex)", m1.buttons);
  await ev(`[...${fileAt(0)}.querySelectorAll('.md-rendered button')].find((b) => b.textContent === 'Before').click()`);
  await until(`${fileAt(0)}.querySelector('.stub-md')?.textContent === '# Old title'`);
  ok((await ev("window.mdCalls.length")) === 2 && (await ev(`${fileAt(0)}.querySelectorAll('.md-rendered .stub-md').length`)) === 1, "Before: the base's text rendered in place of the proposal's");
  await ev("window.clickFile('page.txt')");
  await until(`!!${fileAt(1)}.querySelector('.text-rendered pre')`);
  const t6 = await ev(`(() => { const f = ${fileAt(1)}; return { pre: f.querySelector('.text-rendered pre').textContent, planted: !!document.getElementById('txtplanted'), imgs: f.querySelectorAll('.text-rendered img').length, ran: window.__ranTxt ?? null, mdGone: !document.querySelector('#p .md-rendered'), calls: window.mdCalls.length }; })()`);
  ok(t6.pre === await ev("FILES_PROPOSAL_TXT") && !t6.planted && t6.imgs === 0 && t6.ran === null, "a plain text file that looks like HTML: shown as its text, never read as HTML", t6);
  ok(t6.mdGone && t6.calls === 2, "a text file isn't given to the Markdown renderer; the .md's render let go", t6);
  for (const [i, path] of [[2, "calc.py"], [3, "plan.board.json"]]) {
    await ev(`window.clickFile('${path}')`);
    await until(`!!${fileAt(i)}.querySelector('pre.diff')`);
    const c = await ev(`(() => { const f = ${fileAt(i)}; return { diff: f.querySelectorAll('pre.diff').length, says: [...f.querySelectorAll('p.st')].map((p) => p.textContent), rendered: f.querySelectorAll('.md-rendered, .text-rendered, .tex-rendered').length }; })()`);
    ok(c.diff === 1 && c.says.includes("Diff only: no rendered preview or code execution here yet.") && c.rendered === 0, `${path}: its line diff and "Diff only", nothing rendered`, c);
  }
  // (no Markdown renderer on the page: the diff only; past PROPOSAL_LIMITS.bytes: never given to the renderer)
  await ev("window.mdCalls = []; window.open1({ list: window.MDLIST })");
  await until("document.querySelectorAll('#p .file').length === 4");
  await ev("window.clickFile('readme.md')");
  await until("!!document.querySelector('#p pre.diff')");
  await sleep(300);
  ok((await ev("!document.querySelector('#p .md-rendered') && !document.querySelector('#p .file .msg')")) && (await ev("window.mdCalls.length")) === 0, "a page without a Markdown renderer: a .md's diff only, nothing said");
  await ev("window.open1({ list: window.MDLIST, markdown: 'stub', big: 'readme.md' })");
  await until("document.querySelectorAll('#p .file').length === 4");
  await ev("window.clickFile('readme.md')");
  await until("!!document.querySelector('#p .file p')");
  ok((await ev("window.mdCalls.length")) === 0 && (await ev("document.querySelector('#p .file p').textContent")) === "Too large to show here.", "a .md past PROPOSAL_LIMITS.bytes: neither diffed nor rendered");

  // ---- bounds, failures, one open at a time, close
  await ev("window.open1({ big: 'notes.txt' })");
  await until("document.querySelectorAll('#p .file').length === 5");
  await ev("window.clickFile('notes.txt')");
  await until("[...document.querySelectorAll('#p .file')][1].querySelector('p')");
  ok((await ev(`[...document.querySelectorAll('#p .file')][1].querySelector('p').textContent`)) === "Too large to show here.", "a side past PROPOSAL_LIMITS.bytes: not shown, said so");
  await ev("window.open1({ wide: 'notes.txt' })");
  await until("document.querySelectorAll('#p .file').length === 5");
  await ev("window.clickFile('notes.txt')");
  await until("[...document.querySelectorAll('#p .file')][1].querySelector('p')", 15000);
  ok((await ev(`[...document.querySelectorAll('#p .file')][1].querySelector('p')?.textContent`)) === "Too large to show here.", "the bound is UTF-8 bytes: a side under it in characters, over it in bytes, isn't shown");
  // (a notebook at the bound, one byte over, and over only in UTF-8: fromFile and the component never see one past it)
  const nbAt = async (o) => {
    await ev(`window.calls = { fromFile: 0, mount: 0 }; window.open1(${JSON.stringify(o)})`);
    await until("document.querySelectorAll('#p .file').length === 5");
    await ev("window.clickFile('nb.ipynb')");
    await until("!!document.querySelector('#p .file p, #p .file .cell, #p .file details')", 30000);
    await sleep(500);
    return ev(`({ calls: window.calls, msg: [...document.querySelectorAll('#p .file')][0].querySelector('p')?.textContent ?? null, cells: [...document.querySelectorAll('#p .file')][0].querySelectorAll('.cell').length })`);
  };
  const L = await ev("window.L.bytes");
  const at = await nbAt({ nbBytes: L });
  ok(at.calls.fromFile === 2 && at.cells > 0 && at.msg !== "Too large to show here.", "an ASCII notebook of exactly PROPOSAL_LIMITS.bytes: admitted, read and diffed", at);
  const over = await nbAt({ nbBytes: L + 1 });
  ok(over.calls.fromFile === 0 && over.calls.mount === 0 && over.msg === "Too large to show here.", "an ASCII notebook one byte over: neither fromFile nor the component sees it", over);
  const wide = await nbAt({ nbFill: "\u6f22".repeat(1398102) });
  ok(wide.calls.fromFile === 0 && wide.calls.mount === 0 && wide.msg === "Too large to show here.", "a notebook under the bound in characters, over it in UTF-8 (1,398,102 of 漢): neither fromFile nor the component sees it", wide);
  await ev("window.open1({ failDiff: true })");
  await until("!!document.querySelector('#p .msg')");
  ok((await ev("document.querySelector('#p .msg').textContent")) === "Couldn't load the proposal.", "a source that fails: said so");
  await ev("window.open1({ slow: { 'notes.txt': 1500 } })");
  await until("document.querySelectorAll('#p .file').length === 5");
  await ev("window.clickFile('notes.txt')");
  await sleep(100);
  await ev("window.clickFile('new.md')");
  await sleep(2200);
  const one = await ev(`[...document.querySelectorAll('#p .file')].map((f) => f.querySelectorAll('pre.diff').length)`);
  ok(one.join() === "0,0,0,1,0", "a slow file overtaken by another open: only the newer is shown", one);
  await ev("window.open1({ slow: { 'notes.txt': 1000 } })");
  await until("document.querySelectorAll('#p .file').length === 5");
  await ev("window.clickFile('notes.txt')");
  await ev("window.view.close()");
  await sleep(1500);
  ok((await ev("document.getElementById('p').childElementCount")) === 0, "close: the panel emptied, and a read that ends after it adds nothing");
  await ev(`window.open1({ list: { ...${JSON.stringify(LIST)}, round: 1, files: [${JSON.stringify(LIST.files[1])}] } })`);
  ok(await until("!!document.querySelector('#p pre.diff')"), "a proposal of one file: opened at once");
  ok((await ev("document.querySelector('#p h3').textContent")) === "Proposal", "round 1 says Proposal");
  await ev("window.open1({ list: { ...{ base: 'a'.repeat(40), proposal: 'b'.repeat(40), round: 1, seq: 1, files: [] } } })");
  ok(await until("/No files changed/.test(document.querySelector('#p')?.textContent ?? '')"), "a proposal with no files: said so");

  try { ws.close(); } catch {}
  if (fails.length) console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  else { console.log(`ok: the proposal view, ${checks} checks`); code1 = 0; }
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
process.exit(code1);
