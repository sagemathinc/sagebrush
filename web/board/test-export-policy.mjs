// ci: web-browser/board-a order=75 runner=bun
// A downloaded board states its own page policy (web/board/export.ts assemble(), web/csp-policy.mts boardFilePolicy):
// a <meta> at the head's start, naming the file's own scripts by their hashes, its engine's sites, and the https sites
// its pictures are at, in whichever form and on whichever page.  Opened from file:, with the engine in it and without:
// its code runs, its math draws, a picture it names shows, and it exports again to a file that does the same.  A script
// that isn't the file's own doesn't run, nor does a picture from a site it doesn't name load: a line with its address says
// so.  From a site a policy can't name, a file carries its engine.  A 3D plot, a k3d plot and an animation made in the
// file work there, and so does the page each is saved as, which states its own policy.  The frame's page
// (frameHtml) states none: its server does.  The site here is this test's own server; pictures' sites are answered by the test, so nothing leaves
// the machine.  Build web/dist first, then
//   bun web/board/test-export-policy.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";
import { inlineScripts, policyOrigins } from "../csp-policy.mts";
import { FILES_RUNNER_SCRIPT } from "../notebook/files-runner.js";
import { assemble, canShowPicture, frameHtml } from "./export.ts";
import { render as markdown } from "../markdown.ts";
import { boardFromHtml } from "./fromhtml.ts";

const here = dirname(fileURLToPath(import.meta.url)), dist = join(here, "..", "dist");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) { fails.push(what); console.log("  not: " + what); } };
const hash = (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/;
const policyOf = (html) => META.exec(html.slice(0, html.indexOf("</head>")))?.[1] ?? null;
const directive = (html, name) => (policyOf(html) ?? "").split("; ").find((d) => d.startsWith(name + " "));

// ---- the file as text
{
  const template = readFileSync(join(here, "index.html"), "utf8");
  const make = (t, pictures = [], site = "https://boards.example/x/") => assemble(t, { pictures, doc: "{}", site, board: "/*b*/ let s = '</script><!--\u00e9\u{1F600}';", title: "t", generator: "test" });
  const html = make(template), head = html.slice(html.indexOf("<head>") + 6), own = hash(FILES_RUNNER_SCRIPT);
  check(/^\n<meta charset="utf-8">\n<meta name="generator" [^>]*>\n<meta http-equiv="Content-Security-Policy" /.test(head), "the policy is at the head's start, after the encoding and the generator, before every script and style");
  // (and with many sites in the policy: the encoding still in the first 1024 bytes, the generator where fromhtml.ts looks)
  const many = make(template, Array.from({ length: 500 }, (_, i) => `https://h${i}.example/x.png`));
  for (const h of [html, many]) check(Buffer.byteLength(h.slice(0, h.indexOf('<meta charset="utf-8">') + 22)) < 1024 && boardFromHtml(h), "the encoding is in the first 1024 bytes, and the file reads as a board");
  const scripts = inlineScripts(html);
  check(scripts.length === 2 && policyOf(html).match(/'sha256-[^']+'/g).join() === [...scripts.map(hash), own].join(), "script-src names exactly the file's two scripts and the runner frame's");
  check(!/script-src[^;]*'(unsafe-inline|self|unsafe-hashes)'|https?:/.test(directive(html, "script-src")), "script-src has no 'unsafe-inline', 'self' or site");
  check(policyOf(html).replace(/ 'sha256-[^']+'/g, "") === "default-src 'none'; script-src blob: 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src blob: https://boards.example https://sagebrush.space; worker-src blob:; media-src data: blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'", "the whole policy: " + policyOf(html));
  // (a carriage return is read as a newline: the same hashes)
  check(policyOf(make(template.replace(/\n/g, "\r\n"))) === policyOf(html), "a template with CRLF line endings: the same policy");
  check(directive(make(template, ["https://Pics.example:8443/a.png", "https://b.example/", "https://pics.example:8443/b", "https://dot.example./a.png", "https://*.star.example/", "https://a;b.example/", "https://a_b.example/", "https://a~b.example/", "https://a,b.example/", "https://a'b.example/", 'https://a"b.example/', "https://a&b.example/", "https://[::1]/"]), "img-src") === "img-src data: blob: https://b.example https://dot.example. https://pics.example:8443", "img-src names the pictures' sites, each once, and nothing a policy can't name");
  check(directive(make(template, [], null), "connect-src") === "connect-src blob:", "a file with no engine fetches from nowhere");
  check(policyOrigins(["https://u:p@h.example/a", "javascript:1", "", "https://h.example; script-src *"]).join() === "https://h.example", "policyOrigins: origins only");
  check(!META.test(frameHtml(template, "/*b*/", "/*m*/", "/*c*/")), "the frame's page states no policy: its server does");
  // (a file runs the latest engine only if its api is the file's, and allows that engine's runner frame by the hash of
  // the script it was made with: so that script and ENGINE_API change together, with this line)
  const api = Number(/const ENGINE_API = (\d+);/.exec(readFileSync(join(here, "..", "build.ts"), "utf8"))?.[1]);
  check({ 3: "'sha256-4x8HR1pAwwTaEGJYN3k49k95+vAs5w9jmNj1IrNPyRo='" }[api] === own, `the runner frame's script is the one ENGINE_API ${api} has: changed (${own}), it takes a new ENGINE_API (web/build.ts)`);
  // (an editor that trims lines leaves the scripts as they are)
  check([...scripts, FILES_RUNNER_SCRIPT].every((x) => !/[^\S\n]$/m.test(x)), "no line of the page's own script or the runner frame's ends in white space");
}

// ---- which texts are read for pictures: each that shows one, by many texts made of Markdown's and HTML's pieces
{
  const PIECES = ["!", "[", "]", "(", ")", "![", "![a](https://p.example/a.png)", "](https://p.example/b.png)", "[r]", "[r]: https://p.example/r.png", "<", ">", "<img", "<IMG", "<Img ", "<image", " src=https://p.example/c.png>", " src='https://p.example/d.png'", "/>", "<picture>", "<svg>", "<b", "&lt;img", "&#33;", "&#60;img", "\\", "\\!", "`", "```\n", "~~~", "$", "$$", "*", "**", "_", "|", "\n|---|---|\n", "\n", "\n\n", "    ", "\t", "> ", "- ", "1. ", "# ", "<!--", "-->", "<div>", "</div>", "<a href='x'>", "</a>", "<td ", "\0", "\u200b", "\u00a0", "\r", "x", "img", "https://p.example/e.png", "<https://p.example/f.png>", '"t"'];
  let seed = 20261223, shown = 0, missed = null;
  const next = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  for (let i = 0; i < 40000 && missed === null; i++) {
    const t = Array.from({ length: 2 + next(12) }, () => PIECES[next(PIECES.length)]).join("");
    if (!/<img\b/i.test(markdown(t, { remote: true }))) continue;
    shown++;
    if (!canShowPicture(t)) missed = t;
  }
  check(missed === null && shown > 2000, `every text that shows a picture is read for its address (${shown} of 40000 made texts show one): ${JSON.stringify(missed)}`);
}

// ---- in the browser
// (a picture in each form a board shows one in, each at a site of its own; and addresses no picture is shown from: a
// background shows only a picture the board carries, and srcset, poster and a style's url() are cleaned out)
const FORMS = {
  inline: "![a](https://inline.example/p.png)", titled: '![a](<https://titled.example/p.png> "t")', reference: "![a][r]\n\n[r]: https://reference.example/p.png", collapsed: "![r][]\n\n[r]: https://collapsed.example/p.png", shortcut: "![r]\n\n[r]: https://shortcut.example/p.png",
  linked: "[![a](https://linked.example/p.png)](https://target.example/)", html: '<img src="https://html.example/p.png" srcset="https://srcset.example/p.png 2x">', entity: "<IMG SRC='&#104;ttps://entity.example/p.png'>", table: "| a |\n|---|\n| ![a](https://table.example/p.png) |",
};
const NOT_PICTURES = "[a](https://link.example/) https://bare.example/x.png `![a](https://span.example/p.png)`\n\n```\n![a](https://fence.example/p.png)\n```\n\n<span style=\"background-image:url(https://css.example/p.png)\">s</span> <video poster=\"https://poster.example/p.png\" src=\"https://video.example/v\"></video> <picture><source srcset=\"https://source.example/p.png\"></picture> <!-- <img src=\"https://comment.example/p.png\"> --> ![a](http://plain.example/p.png)\n\n[unused]: https://unused.example/p.png";
const at_ = (h) => `![a](https://${h}.example/p.png)`;
const formsBoard = {
  format: "sagebrush-board", version: 1, title: "Pictures",
  images: { far: { w: 40, h: 40, src: "https://images.example/p.png" }, back: { w: 40, h: 40, src: "https://background.example/p.png" }, spare: { w: 40, h: 40, src: "https://spare.example/p.png" } },
  // (a board with pages: the document's own items are on none)
  nodes: [{ id: "nowhere", text: at_("nowhere"), image: "spare" }],
  pages: [
    { intro: at_("intro"), nodes: [...Object.entries(FORMS).map(([id, text]) => ({ id, text })), { id: "detail", text: "d", detail: at_("detail") }, { id: "g", kind: "group", text: at_("group"), children: [{ id: "child", text: at_("child") }, { id: "named", image: "far" }] },
      { id: "q", kind: "ask", input: "radio", text: at_("question"), options: [at_("option"), { value: "b", label: at_("label") }], check: "'![a](https://check.example/p.png)'", hints: [at_("hint")], result: "wrong", attempts: 1, wrongAttempts: 1 },
      { id: "line", kind: "ask", input: "text", text: "One line", answer: "$x$\n\n    " + at_("oneline") }, { id: "own", kind: "ask", input: "text", text: "In words", answer: "$x$ " + at_("answer"), note: "$y$ " + at_("words") }, { id: "not", text: NOT_PICTURES }, { id: "c", code: "s = '![a](https://code.example/p.png)'", preview: { at: "2026-12-23T00:00:00Z", ms: 11000, total: 11000, outputs: [{ output_type: "stream", name: "stdout", text: at_("printed") }] } }],
      steps: [{ focus: "inline", say: at_("say") }] },
    { slide: { x: 0, y: 0, w: 800, h: 450 }, background: { image: "back" }, nodes: [{ id: "second", text: at_("second") }] },
  ],
};
const FIRST = [...Object.keys(FORMS), "detail", "group", "child", "images", "question", "option", "label", "hint", "answer", "words", "oneline"], ALL = [...FIRST, "intro", "say", "second"];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const board = {
  format: "sagebrush-board", version: 1, title: "Page policy", images: { far: { w: 40, h: 40, src: "https://named.example/far.png" }, near: { w: 40, h: 40, src: "data:image/png;base64," + PNG } },
  nodes: [{ id: "m", title: "Math", text: "Euler: $e^{i\\pi} + 1 = 0$" }, { id: "far", image: "far" }, { id: "near", image: "near" }, { id: "c", title: "Code", code: "print(sum(range(10)), 'is the sum')" }],
};
// (pictures the file's policy refuses: at an address that leads to another site, at an http address, at one a policy can't
// name; one that is only missing; one at an address that leads to another; and one refused only after a while)
const REFUSED = { redirects: "https://redirects.example/p.png", plain: "http://plain.example/p.png", under: "https://my_bucket.example/p.png" }, MISSING = "https://missing.example/p.png", LEADS = "https://leads.example/p.png", SLOW = "https://slow.example/p.png";
const TWO = "![a](http://one.example/a/picture.png)\n\n![b](http://two.example/a/picture.png)";
// (each kind of item that shows a text, and each outline a note can have, its pictures at addresses of its own)
const KINDS = {
  note: { text: TWO }, detail: { text: "d", detail: TWO }, group: { kind: "group", text: TWO, children: [{ id: "in-group", text: "in it" }] }, ask: { kind: "ask", input: "text", text: TWO }, code: { code: "1", text: TWO },
  ...Object.fromEntries(["round", "stadium", "circle", "diamond", "hexagon", "cylinder", "subroutine", "lean-right", "lean-left", "trapezoid", "inv-trapezoid", "flag"].map((shape) => [shape, { shape, text: TWO }])),
};
const slowBoard = { format: "sagebrush-board", version: 1, title: "Slow", nodes: [{ id: "slow", title: "slow", x: 0, y: 0, text: `![a](${SLOW})` }, { id: "away", title: "away", x: 30000, y: 30000, text: "far" }] };
const refusedBoard = {
  format: "sagebrush-board", version: 1, title: "Refused",
  images: Object.fromEntries([...Object.entries(REFUSED).filter(([k]) => k !== "plain"), ["missing", MISSING]].map(([k, src]) => [k, { w: 300, h: 200, src }])),
  // (an http picture of a note's own is no part of a board: it is left out as the board is read)
  nodes: [...[...Object.entries(REFUSED), ["missing", MISSING]].flatMap(([k, u]) => [{ id: "t-" + k, title: "t-" + k, text: `Text ![a](${u})` }, ...(k === "plain" ? [] : [{ id: "n-" + k, title: "n-" + k, image: k }])]),
    { id: "leads", title: "leads", text: `![a](${LEADS})` },
    { id: "low", title: "low", h: 100, w: 260, text: TWO }, { id: "low-shape", title: "low-shape", shape: "hexagon", h: 100, w: 260, text: TWO },
    ...Object.entries(KINDS).map(([k, x], i) => JSON.parse(JSON.stringify({ id: "two-" + k, ...x }).replaceAll("picture.png", `pictu${10 + i}.png`)))],
};
// (what has code, and what only seems to: a question's check alone, and a picture by the name of `code`)
const CHECK_ONLY = { format: "sagebrush-board", version: 1, title: "Check", nodes: [{ id: "q", kind: "ask", title: "Two and two", input: "text", answer: "4", check: "answer == '4'" }] };
const PICTURE_ONLY = { format: "sagebrush-board", version: 1, title: "Picture", images: { code: { w: 40, h: 40, src: "https://named.example/code.png" } }, nodes: [{ id: "p", image: "code" }] };
// (texts that take long to render, on a page not shown: long ones with no picture, and many with one)
const longBoard = {
  format: "sagebrush-board", version: 1, title: "Long",
  pages: [{ nodes: [{ id: "a", text: "short" }] }, { nodes: [{ id: "stars", text: "*a **b ".repeat(6000) }, { id: "log", text: "2026-12-23 [info] step _one_ of *many\n".repeat(13000) }] }],
};
const manyBoard = { ...longBoard, pages: [longBoard.pages[0], { nodes: Array.from({ length: 60 }, (_, i) => ({ id: "p" + i, text: `![a](https://p${i}.example/p.png) ` + "*a **b ".repeat(500) })) }] };
// (each kind: an item that shows it, and one that prints the page it is saved as)
const PLOTS = {
  "a 3D plot": ["from sage_plot3d import sphere\ng = sphere()\ng", 'g.save("s.html")\nprint(open("s.html").read() + "END")'],
  "a k3d plot": ["import k3d, numpy as np\np = k3d.plot()\np += k3d.mesh(np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype=np.float32), np.array([[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]], dtype=np.uint32))\np", 'print(p.get_snapshot() + "END")'],
  "an animation": ["import matplotlib.pyplot as plt\nfrom matplotlib.animation import FuncAnimation\nfig, (ax, im) = plt.subplots(1, 2)\nline, = ax.plot([0, 1], [0, 1])\npicture = im.imshow([[(i * j) % 7 for i in range(200)] for j in range(200)])\ndef step(i):\n    line.set_ydata([0, i])\n    return line,\na = FuncAnimation(fig, step, frames=5, interval=200)\na", 'a.save("a.html")\nprint(open("a.html").read() + "END")'],
};
const plotsBoard = { format: "sagebrush-board", version: 1, title: "Plots", layout: "grid", nodes: Object.values(PLOTS).flatMap(([show, print], i) => [{ id: "plot" + i, code: show, hideCode: true, w: 700 }, { id: "page" + i, code: print, hideCode: true, h: 100 }]) };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css", ".woff2": "font/woff2" };
let noWasm = false; // (the engine's WASM not to be had, at either of its addresses)
const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split("?")[0]);
  if (noWasm && /\.wasm$/.test(path)) { res.writeHead(404); return res.end(); }
  const f = normalize(join(dist, path.endsWith("/") ? path + "index.html" : path));
  let body;
  if (path === "/board/examples/policy.board.json") body = JSON.stringify(board);
  else if (path === "/board/examples/forms.board.json") body = JSON.stringify(formsBoard);
  else if (path === "/board/examples/refused.board.json") body = JSON.stringify(refusedBoard);
  else if (path === "/board/examples/plots.board.json") body = JSON.stringify(plotsBoard);
  else if (path === "/board/examples/slow.board.json") body = JSON.stringify(slowBoard);
  else if (path === "/board/examples/long.board.json") body = JSON.stringify(longBoard);
  else if (path === "/board/examples/many.board.json") body = JSON.stringify(manyBoard);
  else try { if (!f.startsWith(dist)) throw 0; body = readFileSync(f); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream", "access-control-allow-origin": "*" });
  res.end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}/`;
const dir = mkdtempSync(join(tmpdir(), "sb-export-policy-")), profile = mkdtempSync(join(tmpdir(), "sb-export-policy-prof-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0", "--window-size=1280,800", "--host-resolver-rules=MAP my_host 127.0.0.1", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
process.on("exit", () => { try { chrome.kill("SIGKILL"); } catch {} });
let at = "starting Chrome";
const DEADLINE = Number(process.env.SB_TEST_DEADLINE) || 300_000;
setTimeout(() => { console.log(`FAIL\n  the test did not end within ${DEADLINE / 1000} s; it was at: ${at}`); process.exit(1); }, DEADLINE).unref();
const port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0, pictures = [];
const waiting = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Fetch.requestPaused") {
    const { requestId, request } = m.params;
    pictures.push(request.url);
    if (request.url === MISSING) void send("Fetch.fulfillRequest", { requestId, responseCode: 404 });
    else if (request.url === REFUSED.redirects) void send("Fetch.fulfillRequest", { requestId, responseCode: 302, responseHeaders: [{ name: "Location", value: "https://elsewhere.example/p.png" }] });
    else if (request.url === SLOW) setTimeout(() => void send("Fetch.fulfillRequest", { requestId, responseCode: 302, responseHeaders: [{ name: "Location", value: "https://elsewhere.example/p.png" }] }), 1500);
    else if (request.url === LEADS) void send("Fetch.fulfillRequest", { requestId, responseCode: 302, responseHeaders: [{ name: "Location", value: "https://missing.example/there.png" }] });
    else void send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "image/png" }], body: PNG });
  }
};
const send = (method, params = {}, ms = 60000) => new Promise((resolve, reject) => { const id = ++n, timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: no answer within ${ms / 1000} s, at: ${at}`)); }, ms); waiting.set(id, (r) => { clearTimeout(timer); resolve(r); }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
const SHOWN = "window.sagebrush?.board?.snapshot().items.length > 0";
// (the frame's page with no page around it: a board with nothing on it)
const EMPTY = "!!window.sagebrush?.board?.snapshot()";
const goto = async (url, shown = SHOWN) => {
  await send("Page.navigate", { url: "about:blank" });
  await until("location.href === 'about:blank'", 5000);
  await sleep(200);
  pictures = [];
  await send("Page.navigate", { url });
  return until(shown, 60000);
};
const save = (name, html) => { const f = join(dir, name); writeFileSync(f, html); return "file://" + f; };
const undated = (html) => html.replace(/(<meta name="generator" content="[^"]*, exported )\d{4}-\d{2}-\d{2}"/, '$1(day)"');
const refusals = () => ev("window.__refused.map((v) => v.directive + ' ' + v.uri)");
const addPicture = (src) => ev(`new Promise((ok) => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = ${JSON.stringify(src)}; document.body.append(i); })`);
// all a board does, in the file open now
const works = async (what) => {
  check(await until("window.sagebrush.board.outputs().then((os) => os.some((o) => /45 is the sum/.test(o.output)))", 90000), `${what}: its code runs: ` + (await ev("document.querySelector('[data-sbb=say]').textContent")));
  await ev("window.board.focus(['m'], true)");
  check(await until("document.querySelectorAll('.board-note .katex').length > 0", 15000), `${what}: its math is typeset`);
  await ev("document.fonts.ready.then(() => 1)");
  check(await until("[...document.fonts].some((f) => f.family.includes('KaTeX') && f.status === 'loaded')", 10000), `${what}: in KaTeX's fonts, the file's own`);
  await ev("window.board.focus(['far', 'near'], true)");
  check(await until("(() => { const i = [...document.querySelectorAll('.board-img')]; return i.length === 2 && i.every((x) => x.complete && x.naturalWidth > 0); })()", 15000), `${what}: its pictures show, the one it carries and the one it names`);
  const r = await refusals();
  check(r.length === 0, `${what}: nothing of its own is refused: ${r.slice(0, 4).join(", ")}`);
};
try {
  for (const m of ["Page.enable", "Runtime.enable", "Network.enable"]) await send(m);
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  // (scrollbars that take room, as on a desktop)
  await send("Emulation.setScrollbarsHidden", { hidden: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__refused = []; addEventListener('securitypolicyviolation', (e) => window.__refused.push({ directive: e.effectiveDirective, uri: e.blockedURI }));" });
  at = "the site";
  check(await goto(`${site}board/?doc=${encodeURIComponent("examples/policy.board.json")}`), "the board opens on the site");
  const files = { "with Python": await ev("window.sagebrush.board.exportHtml({ python: true })"), "without Python": await ev("window.sagebrush.board.exportHtml()") };
  for (const [what, html] of Object.entries(files)) {
    at = what;
    const python = what === "with Python";
    check(inlineScripts(html).length === 2 && inlineScripts(html).every((x) => !/[^\S\n]$/m.test(x)), `${what}: no line of its scripts ends in white space`);
    check(directive(html, "img-src") === "img-src data: blob: https://named.example" && directive(html, "connect-src").includes(site.slice(0, -1)), `${what}: its policy names its picture's site and its engine's`);
    check(await goto(save("a.html", html)), `${what}: the file opens`);
    await works(what);
    check(!(await addPicture("https://other.example/x.png")) && !pictures.some((u) => /other\.example/.test(u)), `${what}: a picture from a site it doesn't name isn't asked for`);
    check(await addPicture("https://named.example/x.png"), `${what}: another from the site it names is`);
    // exported again, from the file: the same, and that copy works
    const again = await ev(`window.sagebrush.board.exportHtml({ python: ${python} })`);
    check(undated(again) === undated(html), `${what}: exported again, the same file`);
    check(inlineScripts(again).every((s) => policyOf(again).includes(hash(s))), `${what}: the copy's policy names the copy's own scripts`);
    // (and with an edit made in the file)
    await ev("window.sagebrush.board.edit((d) => { d.images.far.src = 'https://second.example/far.png'; }).then(() => 1)");
    const edited = await ev(`window.sagebrush.board.exportHtml({ python: ${python} })`);
    check(directive(edited, "img-src") === "img-src data: blob: https://second.example", `${what}: edited in the file and exported, the copy names the new picture's site: ${directive(edited, "img-src")}`);
    await ev("localStorage.clear(), 1");
    check(await goto(save("b.html", edited)), `${what}: the copy opens`);
    await works(`${what}, the copy`);
    await ev("localStorage.clear(), 1");
  }

  // every form of picture shows, on every page, and only pictures' sites are named; the export itself loads none
  at = "forms of pictures";
  check(await goto(`${site}board/?doc=${encodeURIComponent("examples/forms.board.json")}`), "a board with pictures in every form opens on the site");
  await sleep(1000);
  pictures = [];
  const forms = await ev("window.sagebrush.board.exportHtml()"), named = (h) => directive(h, "img-src").split(" ").slice(3).join();
  check(!pictures.length, "exporting loads no picture: " + pictures.join(", "));
  check(named(forms) === ALL.map((h) => `https://${h}.example`).sort().join(), "the policy names every picture's site and no other: " + named(forms));
  await ev("window.sagebrush.board.edit((d) => { d.pages[1].nodes[0].text = '![a](https://changed.example/p.png)'; }).then(() => 1)");
  const changed = named(await ev("window.sagebrush.board.exportHtml()"));
  check(/changed\.example/.test(changed) && !/second\.example/.test(changed), "a text changed on a page not shown: its picture's site now: " + changed);
  await ev("localStorage.clear(), 1");
  check(await goto(save("g.html", forms)), "its file opens");
  // (a picture from another site is a button until it is pressed)
  const shows = (hosts) => until(`(() => { for (const b of document.querySelectorAll("button.remote-picture")) b.click(); const s = new Set([...document.images].filter((i) => i.complete && i.naturalWidth).map((i) => i.src)); return ${JSON.stringify(hosts)}.every((h) => s.has("https://" + h + ".example/p.png")); })()`, 15000);
  const missing = (hosts) => ev(`${JSON.stringify(hosts)}.filter((h) => ![...document.images].some((i) => i.naturalWidth && i.src === "https://" + h + ".example/p.png")).join()`);
  check(await shows(["intro"]), "the page's intro shows its picture");
  await ev("window.sagebrush.board.step(0)");
  check(await shows(["say"]), "a step's caption shows its picture");
  for (const h of FIRST) {
    await ev(`window.board.focus([${JSON.stringify({ group: "g", images: "named", question: "q", option: "q", label: "q", hint: "q", answer: "own", words: "own", oneline: "line" }[h] ?? h)}], true)`);
    check(await shows([h]), `a picture in the form "${h}" shows: missing ${await missing([h])}`);
  }
  await ev("window.sagebrush.board.page(1)");
  await ev("window.board.focus(['second'], true)");
  check(await shows(["second"]), "a picture on the second page shows");
  check((await refusals()).every((x) => x === "img-src http://plain.example/p.png"), "none of its https pictures is refused (one at an http: address is): " + (await refusals()).slice(0, 4).join(", "));
  await ev("localStorage.clear(), 1");

  // what isn't the file's own: refused, the board as before
  at = "additions";
  const added = '<script>window.__added = ["script"]</script><img src="data:," onerror="(window.__added ??= []).push(\'handler\')"><base href="https://other.example/">';
  const withAdded = files["with Python"].replace("<body>", "<body>" + added);
  check(await goto(save("c.html", withAdded)), "a file with markup added opens");
  await sleep(300);
  check((await ev("window.__added ?? null")) === null, "an inline script and an event handler that aren't the file's own don't run");
  check(await ev("document.baseURI === location.href"), "nor is a <base> taken");
  check((await refusals()).filter((r) => /^script-src-(elem|attr) inline$/.test(r)).length === 2, "...each refused by the file's policy: " + (await refusals()).join(", "));
  check(await ev("(() => { const a = document.createElement('a'); a.href = 'javascript:window.__added=1'; document.body.append(a); a.click(); return new Promise((ok) => setTimeout(() => ok(window.__added === undefined), 300)); })()"), "nor does a javascript: link");
  await ev("localStorage.clear(), 1");
  // (a check of the test itself)
  check(await goto(save("d.html", withAdded.replace(META, ""))) && (await ev("window.__added?.sort().join()")) === "handler,script", "the same file without its policy, so that the checks above are known to see what they look for");

  // a file as an editor or a mail program saves it again
  const EDITS = {
    "CRLF line endings": (h) => h.replace(/\n/g, "\r\n"), "its lines trimmed": (h) => h.replace(/[^\S\n]+$/gm, ""), "a newline added at its end": (h) => h + "\n", "a byte order mark": (h) => "\ufeff" + h,
    "its lines trimmed, CRLF and a byte order mark": (h) => "\ufeff" + h.replace(/[^\S\n]+$/gm, "").replace(/\n/g, "\r\n") + "\r\n",
  };
  for (const [what, edit] of Object.entries(EDITS)) {
    at = what;
    await ev("localStorage.clear(), 1");
    check(await goto(save("e.html", edit(files["without Python"]))), `a file saved again with ${what} opens`);
    await works(`with ${what}`);
  }

  // a picture the policy refuses: a line in its place, with its address; one that is only missing isn't said to be
  at = "refused pictures";
  await ev("localStorage.clear(), 1");
  check(await goto(`${site}board/?doc=${encodeURIComponent("examples/refused.board.json")}`), "a board of pictures at such addresses opens on the site");
  const refusedFile = await ev("window.sagebrush.board.exportHtml()");
  check(await goto(save("h.html", refusedFile)), "its file opens");
  // (an item's own element; its remote pictures asked for)
  const card = (id) => `window.board.mounted.get(${JSON.stringify(id)})`;
  const press = async (id) => {
    await ev(`window.board.focus([${JSON.stringify(id)}], true)`);
    await until(`!!${card(id)}?.querySelector("button.remote-picture, img, .board-refused")`, 5000);
    await ev(`(() => { for (const b of ${card(id)}?.querySelectorAll("button.remote-picture") ?? []) b.click(); return 1; })()`);
  };
  for (const { id } of refusedBoard.nodes.filter((x) => /^[tn]-/.test(x.id))) {
    const k = id.slice(2), u = REFUSED[k] ?? MISSING;
    await press(id);
    if (u === MISSING) {
      await sleep(800);
      check(await ev(`(() => { const c = ${card(id)}, i = c?.querySelector("img"); return !!i && !c.querySelector(".board-refused") && i.src === ${JSON.stringify(u)} && !i.naturalWidth; })()`), `${id}: a picture that is only missing stays as the browser shows it`);
      continue;
    }
    check(await until(`!!${card(id)}?.querySelector(".board-refused a")`, 5000), `${id}: a line is in the picture's place`);
    const l = await ev(`(() => { const c = ${card(id)}, l = c?.querySelector(".board-refused"), a = l?.querySelector("a"); if (!a) return null; const r = l.getBoundingClientRect(); return [l.textContent, a.href, a.target, a.rel, r.width > 40 && r.height > 10, c.querySelectorAll("img, button.remote-picture").length]; })()`);
    check(JSON.stringify(l) === JSON.stringify([`This picture couldn't be loaded in this file. Open it: ${u}`, u, "_blank", "noopener noreferrer", true, 0]), `${id}: ...which says so, its address a link: ${JSON.stringify(l)}`);
  }
  check(!refusedFile.includes('"n-plain"') && Object.keys(JSON.parse(/id="sb-doc">([^]*?)<\/script>/.exec(refusedFile)[1]).images).join() === "redirects,under,missing", "a note's own picture is at an https address, or carried");
  // (every link can be pressed: its note made as tall as they need, or, of a height of its own, scrolled to them)
  const atPoint = (id, i) => ev(`(() => { const a = ${card(id)}.querySelectorAll(".board-refused a")[${i}], r = a?.getClientRects()[0]; return !!r && a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`);
  const fits = (id) => `(() => { const c = ${card(id)}; return c?.querySelectorAll(".board-refused a").length === 2 && c.scrollHeight <= c.clientHeight + 1; })()`;
  const size = (id) => ev(`(() => { const c = ${card(id)}; return [c?.clientHeight, c?.scrollHeight, c?.querySelectorAll(".board-refused a").length].join(); })()`);
  for (const k of Object.keys(KINDS)) {
    const id = "two-" + k;
    if (k === "group") {
      await ev(`window.board.focus([${JSON.stringify(id)}], true)`);
      await until(`!!${card(id)}?.querySelector("button.remote-picture")`, 5000);
      // (once the board has come to rest there: until then the button is on its way to where it's looked for)
      check(await until(`(() => { const b = ${card(id)}.querySelector("button.remote-picture"), r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`, 5000), `${id}: the button for a picture can be pressed`);
    }
    await press(id);
    check(await until(fits(id), 5000), `${id}: as tall as its lines need: ${await size(id)}`);
    await ev(`window.board.focus([${JSON.stringify(id)}], true)`);
    await sleep(200);
    check((await atPoint(id, 0)) && (await atPoint(id, 1)), `${id}: ...and each of its links can be pressed`);
  }
  for (const id of ["low", "low-shape"]) {
    await press(id);
    await until(`${card(id)}?.querySelectorAll(".board-refused a").length === 2`, 5000);
    await sleep(300);
    check(await atPoint(id, 0), `${id}: a note of a height of its own shows its first link`);
    const [x, y, z] = await ev(`(() => { const r = ${card(id)}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.y]; })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 400 });
    check(await until(`${card(id)}.scrollTop > 0`, 3000), `${id}: ...the wheel moves it to the last`);
    await sleep(300);
    check((await atPoint(id, 1)) && Math.abs((await ev(`${card(id)}.getBoundingClientRect().y`)) - z) < 1, `${id}: ...which can be pressed, the board where it was`);
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 40 });
    check(await until(`Math.abs(${card(id)}.getBoundingClientRect().y - ${z}) > 10`, 3000), `${id}: ...and at its end the wheel moves the board`);
  }
  await press("leads");
  check(await until(`${card("leads")}?.querySelector("img")?.naturalWidth > 0`, 5000), "leads: its picture shows");
  // (a new board made in the file: its pictures are asked for at once, those of an item not drawn yet too)
  await ev("document.querySelector('[data-sbb=newboard]').click(), 1");
  await until("!window.sagebrush.board.snapshot().items.length", 10000);
  await ev(`window.sagebrush.board.edit((d) => { d.nodes = [...Array.from({ length: 100 }, (_, i) => ({ id: "f" + i, text: "note " + i, x: (i % 10) * 300, y: Math.floor(i / 10) * 100 })), { id: "corner", title: "corner", text: ${JSON.stringify(TWO.replaceAll("example/a", "example/b"))}, x: 9000, y: 9000 }]; }).then(() => 1)`);
  await sleep(1000);
  await ev("window.board.focus(['corner'], true)");
  check(await until(fits("corner"), 5000), "a note not drawn yet when its pictures are refused is as tall as its lines need: " + (await size("corner")));
  await sleep(200);
  check((await atPoint("corner", 0)) && (await atPoint("corner", 1)), "...and each of its links can be pressed");
  // (refused while its item is off the page)
  await ev("localStorage.clear(), 1");
  await goto(`${site}board/?doc=${encodeURIComponent("examples/slow.board.json")}`);
  check(await goto(save("o.html", await ev("window.sagebrush.board.exportHtml()"))), "a file whose picture is refused only after a while opens");
  await press("slow");
  await ev("window.board.focus(['away'], true)");
  check(await until(`!${card("slow")}`, 3000), "...its note is off the page meanwhile");
  await sleep(2500);
  await ev("window.board.focus(['slow'], true)");
  check(await until(`!!${card("slow")}?.querySelector(".board-refused a") && !${card("slow")}.querySelector("img")`, 3000), "...and has its line when it is shown again");
  check(!pictures.some((u) => /elsewhere/.test(u)), "the site an address leads to isn't asked");
  await ev("localStorage.clear(), 1");

  // the engine: a file that may not ask its site says so; at a site a policy can't name, a file carries it
  at = "the engine's site";
  const other = files["without Python"].replace(`"site":"${site}"`, `"site":"${site.replace("127.0.0.1", "localhost")}"`);
  check(other !== files["without Python"] && (await goto(save("i.html", other))), "a file whose engine is at a site its policy doesn't name opens");
  const says = "document.querySelector('[data-sbb=say]').textContent";
  check(await until(`/can't run here/.test(${says})`, 30000) && /a downloaded file can't fetch them from localhost:\d+\. Download it again in offline mode/.test(await ev(says)) && !/can't be reached/.test(await ev(says)), "...and says why its code can't run: " + (await ev(says)));
  await ev("localStorage.clear(), 1");
  await goto(`${site.replace("127.0.0.1", "my_host")}board/?new=python`, EMPTY);
  await ev(`window.sagebrush.board.load(${JSON.stringify(board)}).then(() => 1)`);
  check(await until(SHOWN, 30000), "a site whose name a policy can't hold: a board opens");
  const carries = await ev("window.sagebrush.board.exportHtml()");
  check(/data-sb-engine="sagebrush-worker\.js"/.test(carries), "...its file carries the engine");
  await ev("document.querySelector('[data-sbb=sharehtml], [data-sbb=html]').click(), 1");
  await until("!!document.querySelector('dialog[open] [data-sbb=html-go]')", 10000);
  await ev("document.querySelector('dialog[open] [data-sbb=html-go]').click(), 1");
  check(await until(`/Downloaded in offline mode.*can't fetch Sagebrush from this address \\(my_host:\\d+\\)/.test(${says})`, 60000), "...and the page says so: " + (await ev(says)));
  // (what has code: a question's check, not a picture's name)
  const exportOf = (d) => ev(`window.sagebrush.board.load(${JSON.stringify(d)}).then(() => window.sagebrush.board.exportHtml()).catch((e) => "failed: " + e)`);
  const checkOnly = await exportOf(CHECK_ONLY), pictureOnly = await exportOf(PICTURE_ONLY);
  check(/<script[^>]* data-sb-engine="sagebrush-worker\.js"/.test(checkOnly), "...so does the file of a board whose only code is a question's check");
  check(/^<!doctype html>/i.test(pictureOnly) && !/<script[^>]* data-sb-engine="sagebrush/.test(pictureOnly), "...and that of a board with no code but a picture named code doesn't");
  // (a part of the engine not to be had: the file without it, unless it was asked for)
  noWasm = true;
  const partless = await exportOf(board);
  check(/^<!doctype html>/i.test(partless) && !/<script[^>]* data-sb-engine="sagebrush/.test(partless), "...with a part of the engine missing, the board is downloaded without it: " + partless.slice(0, 80));
  check(/^failed: /.test(await ev("window.sagebrush.board.exportHtml({ python: true }).catch((e) => 'failed: ' + e)")), "...and in offline mode, which asks for it, says that it can't be");
  noWasm = false;
  await ev("localStorage.clear(), 1");
  check(await goto(save("m.html", partless)), "...the file without it opens");
  check(await until(`/can't run here/.test(${says})`, 30000), "...and says why its code can't run: " + (await ev(says)));
  await ev("localStorage.clear(), 1");
  check(await goto(save("n.html", checkOnly)), "the file of the question opens");
  await ev("window.board.focus(['q'], true)");
  await until("!!document.querySelector('.board-ask-foot .board-ask-check:not(:disabled)')", 60000);
  await ev("document.querySelector('.board-ask-foot .board-ask-check').click(), 1");
  check(await until("!!document.querySelector('.board-ask-result.board-ask-right')", 60000), "...and its check runs: " + (await ev("document.querySelector('.board-ask')?.textContent ?? ''")));
  await ev("localStorage.clear(), 1");
  check(await goto(save("j.html", carries)), "...the file opens");
  await works("from such a site");
  // (downloaded again, from the file, as its menu does it)
  const carriesAgain = await ev("window.sagebrush.board.exportHtml()");
  check(/data-sb-engine="sagebrush-worker\.js"/.test(carriesAgain), "...a file downloaded again from that file carries it too");
  await ev("localStorage.clear(), 1");
  check(await goto(save("k.html", carriesAgain)), "...and opens");
  await works("from such a site, downloaded again");
  await ev("localStorage.clear(), 1");
  // (a file there whose board got its code only later: no engine in it, and none to be had; it is still downloaded)
  const bare = carries.replace(/<script type="application\/octet-stream" data-sb-engine="[^"]*">[\w+/=]*<\/script>\n?/g, "");
  check(bare.length < carries.length / 2 && (await goto(save("l.html", bare))), "...a file without it opens");
  const bareAgain = await ev("window.sagebrush.board.exportHtml().catch((e) => 'failed: ' + e)");
  check(/^<!doctype html>/i.test(bareAgain) && !/<script[^>]* data-sb-engine="sagebrush/.test(bareAgain), "...and is downloaded again without it: " + bareAgain.slice(0, 80));
  await ev("localStorage.clear(), 1");

  // plots made in the file, and the page each is saved as
  at = "plots";
  check(await goto(`${site}board/?doc=${encodeURIComponent("examples/plots.board.json")}`), "a board of plots opens on the site");
  const turns = async () => {
    // (the view that is in sight, where the pointer reaches it)
    const find = "(() => { for (const c of document.querySelectorAll('canvas')) { if (!c.sagebrush) continue; const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height, 500) / 2; if (document.elementFromPoint(x, y) === c) { window.__c = c; return [x, y]; } } return null; })()";
    if (!(await until("!!" + find, 15000))) return false;
    await sleep(500);
    const at_ = await ev(find);
    if (!at_) return false;
    const view = "JSON.stringify(window.__c.sagebrush.view)", before = await ev(view), drawn = await ev("window.__c.toDataURL()");
    const mouse = (type, dx) => send("Input.dispatchMouseEvent", { type, x: at_[0] + dx, y: at_[1], button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await mouse("mousePressed", 0); await mouse("mouseMoved", 40); await sleep(100); await mouse("mouseMoved", 50); await sleep(100); await mouse("mouseReleased", 50); await sleep(200);
    return (await ev(view)) !== before && (await ev("window.__c.toDataURL()")) !== drawn;
  };
  const plays = async () => {
    await until("!!document.querySelector('.sb-frame')", 15000);
    const seen = new Set();
    for (let i = 0; i < 30; i++) { seen.add(await ev("[...document.querySelectorAll('.sb-frame')].map((e) => { const c = getComputedStyle(e); return c.visibility + c.opacity + c.display; }).join()")); await sleep(60); }
    return seen.size >= 4;
  };
  const plotFiles = { "with Python": await ev("window.sagebrush.board.exportHtml({ python: true })"), "without Python": await ev("window.sagebrush.board.exportHtml()") };
  for (const [what, html] of Object.entries(plotFiles)) for (const [i, kind] of Object.keys(PLOTS).entries()) {
    await ev("localStorage.clear(), 1").catch(() => {});
    const does = kind === "an animation" ? plays : turns;
    check(await goto(save("k.html", html)), `${what}, ${kind}: the board's file opens`);
    const text = `window.sagebrush.board.outputs().then((os) => os.find((o) => o.id === "page${i}")?.output ?? "")`;
    check(await until(`${text}.then((t) => /END/.test(t))`, 120000), `${what}, ${kind}: the board's code runs`);
    await ev(`window.board.focus(["plot${i}"], true)`);
    check(await does(), `${what}, ${kind}: it ${does === plays ? "plays" : "turns"} in the board's file`);
    check((await refusals()).length === 0, `${what}, ${kind}: nothing refused there: ${(await refusals()).slice(0, 3).join(", ")}`);
    const page = /(<!doctype[^]*)END/i.exec(await ev(text))?.[1] ?? "", own = inlineScripts(page);
    check(directive(page, "default-src") === "default-src 'none'" && (does === plays ? own.length === 0 && !directive(page, "script-src") : own.length === 1 && directive(page, "script-src") === "script-src " + hash(own[0])),
      `${what}, ${kind}: the page it is saved as states its policy: ${policyOf(page)}`);
    check(await goto(save("l.html", page), does === plays ? "!!document.querySelector('.sb-frame')" : "!!document.querySelector('canvas')?.sagebrush"), `${what}, ${kind}: that page opens`);
    check(await does(), `${what}, ${kind}: ...and does the same`);
    check((await refusals()).length === 0, `${what}, ${kind}: ...nothing refused: ${(await refusals()).slice(0, 3).join(", ")}`);
  }

  // long texts: exporting doesn't render those that can't show a picture, and gives the page its turn between the others
  at = "long texts";
  const timed = "(async () => { let last = performance.now(), gap = 0; const t = setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; }, 5); const from = last, html = await window.sagebrush.board.exportHtml(); await new Promise((r) => setTimeout(r, 20)); clearInterval(t); return { ms: Math.round(performance.now() - from), gap: Math.round(gap), html }; })()";
  check(await goto(`${site}board/?doc=${encodeURIComponent("examples/long.board.json")}`), "a board with long texts opens");
  const long = await ev(timed);
  check(long.ms < 3000, `exporting it takes no time to speak of: ${long.ms} ms`);
  check(await goto(`${site}board/?doc=${encodeURIComponent("examples/many.board.json")}`), "a board with many texts with pictures opens");
  const many = await ev(timed);
  check(directive(many.html, "img-src").split(" ").length === 63 && many.gap < Math.max(500, many.ms / 3), `exporting it names each site, the page answering meanwhile: ${many.ms} ms, at most ${many.gap} ms at a time`);
  await ev("localStorage.clear(), 1");

  // the frame's page: no policy of its own, and a file downloaded from it has one
  at = "the frame";
  check(!META.test((await (await fetch(site + "frame/board/")).text()).split("</head>")[0]), "the frame as built states no policy");
  check(await goto(site + "frame/board/", EMPTY), "the frame's page opens");
  const fromFrame = await ev("window.sagebrush.board.exportHtml()");
  check(inlineScripts(fromFrame).every((s) => policyOf(fromFrame)?.includes(hash(s))) && !/data-sb-from="parent">/.test(fromFrame), "a file downloaded from the frame states its own");
  check(await goto(save("f.html", fromFrame), EMPTY) && !(await refusals()).length, "...and opens");
  await goto(`${site.replace("127.0.0.1", "my_host")}frame/board/`, EMPTY);
  await ev(`window.sagebrush.board.load(${JSON.stringify(board)}).then(() => 1)`);
  check(/<script[^>]* data-sb-engine="sagebrush-worker\.js"/.test(await ev("window.sagebrush.board.exportHtml()")), "...one from the frame at a site whose name a policy can't hold carries the engine");
} catch (e) {
  fails.push(`at ${at}: ${e?.stack ?? e}`);
} finally {
  server.close();
  chrome.kill("SIGKILL");
  await sleep(200);
  for (const d of [dir, profile]) try { rmSync(d, { recursive: true, force: true }); } catch {}
}
console.log(fails.length ? `FAIL (${fails.length} of ${checks})\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
