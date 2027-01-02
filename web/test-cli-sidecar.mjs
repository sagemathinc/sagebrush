// ci: checks.3 order=13 runner=bun chrome -- build/cli/pyjs.cjs
// The CLI page's sidecar (#18145, scripts/cli-sidecar.mjs, src/notebook.ts): `sagebrush notebook`'s page has the LaTeX
// editor and the examples gallery, from plain files beside the bundle (build/cli/page-sidecar.bin), each served by its
// exact name in the manifest the bundle embeds, with bytes whose sha256 is the manifest's. William, Nov 2: "include the
// latex editor everywhere"; Dec 17: "the latex editor and examples are always available".
//   U-*  the build's own checks: names, a page's scripts and loads, the generator's output only, the manifest's contents
//        (what File ▸ Examples… reaches, no more), an example's injected script escaped;
//   S-*  the server: no cookie 403; each kind 200 with its type, nosniff, a page's sandbox policy (no allow-*) and
//        X-Frame-Options; ".." / %2e%2e / an encoded slash 400; a name not in the manifest, a method other than GET and
//        HEAD 404; a changed or missing file 404 and said on stderr; a bundle without its sidecar serves none of it;
//   B-*  in Chrome: a page is an opaque origin that loads nothing; on the page, the editor and Examples… are on, the
//        panel frames a notebook's page and a LaTeX document's preview; a new LaTeX document opens in the editor; a
//        bundle without its sidecar says they're coming (#18145).
//   node scripts/build-cli.mjs && bun web/build.ts && node scripts/build-cli.mjs && CHROME=google-chrome bun web/test-cli-sidecar.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, freePort } from "./test-port.mjs";
import { bytesOf, checkName, katexInline, pageBytes, SIDE_FILE, sidecarFrom } from "../scripts/cli-sidecar.mjs";
import { buildExamplesInto } from "./build-examples.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const BUNDLE = process.argv[2] ?? join(root, "build", "cli", "pyjs.cjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(String(e?.message ?? e)); } };
const tmp = mkdtempSync(join(tmpdir(), "sb-cli-sidecar-"));
const KATEX = readFileSync(join(root, "web", "dist", "katex", "katex.min.css"), "utf8");

// ======================================================================== the build's checks
ok("U-names", ["examples/../x", "examples/a\\b", "/examples/index.json", "examples//x", "x.js", "examples/a%2fb", "examples/a?b", "../sagebrush-latex.js"].every((n) => throws(() => checkName(n), /sidecar:/)) && checkName("examples/index.json") && checkName("sagebrush-latex-worker.js"),
  "a served name: no '..', backslash, leading '/', '//', escape or query; a module or in the examples tree");
ok("U-script", throws(() => pageBytes("p", "<p>x</p><script>alert(1)</script>"), /a script in a generated page/) && throws(() => pageBytes("p", '<script type="module" src="/x.js"></script>'), /a script/) && throws(() => pageBytes("p", '<script type="application/ld+json-extra">{}</script>'), /a script/) && throws(() => pageBytes("p", '<script type="application/ld+json" src="/x.json"></script>'), /a script/) && !!pageBytes("p", '<script type="application/ld+json">{"a":1}</script>'),
  "a generated page with any script but JSON-LD stops the build");
ok("U-loads", ['<img src="/icons/x.png">', '<link rel="stylesheet" href="/x.css">', '<style>@font-face{src:url(/katex/fonts/a.woff2)}</style>', '<p style="background:url(/a.png)">', "<style>@import '/x.css';</style>", '<img srcset="/small.png 1x, /large.png 2x">', "<p style='background-image:url(/paper.png)'>a</p>", '<meta http-equiv="refresh" content="0;url=/x">', '<video poster="/p.png"></video>', '<svg><image href="/i.png"/></svg>', '<object data="/o"></object>', '<table background="/b.png"></table>', '<p style="background:image-set(\'/a.png\' 1x)">a</p>'].every((h) => throws(() => pageBytes("p", h), /would load/)) && !!pageBytes("p", '<img src="data:image/png;base64,AA=="><a href="/examples/">x</a><link rel="canonical" href="https://sagebrush.space/examples/">'),
  "a page left loading anything from the server (it can't: sandboxed) stops the build; data: pictures, links and the canonical link don't");
{
  const site = '<head><link rel="preload" href="/katex/fonts/KaTeX_Main-Regular.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="icon" href="/icons/icon-192.png">\n<link rel="stylesheet" href="/katex/katex.min.css">\n<!-- the early-alpha notice (web/alpha-banner.js) -->\n<script src="/alpha-banner.js" defer></script>\n</head>';
  const math = pageBytes("p", site + '<span class="katex">x</span>', KATEX).toString(), plain = pageBytes("p", site + "<p>x</p>", KATEX).toString();
  ok("U-katex", math.includes("<style>" + katexInline(KATEX) + "</style>") && !/@font-face/.test(math) && !math.includes("/katex/") && !plain.includes("<style>") && !plain.includes("/icons/") && !plain.includes("alpha-banner"),
    "a page with math gets KaTeX's stylesheet inline, without @font-face; one without, none; the notice, icon and preloads out");
}
// (a corpus of the fixture's examples, one notebook given a script in its Markdown and its output, built by the site's
//  generator: its page served escaped)
const corpus = join(tmp, "corpus"), web = join(tmp, "web");
cpSync(join(root, "test", "fixtures", "examples"), corpus, { recursive: true });
{
  const f = join(corpus, "notebook", "hello-python", "main.ipynb"), nb = JSON.parse(readFileSync(f, "utf8"));
  nb.cells.unshift({ cell_type: "markdown", id: "inj", metadata: {}, source: 'Injected mark one. <script>alert("md")</script><img src=x onerror=alert(2)>' });
  nb.cells.push({ cell_type: "code", id: "inj2", metadata: {}, execution_count: 1, source: "x", outputs: [{ output_type: "display_data", metadata: {}, data: { "text/html": '<script>alert("out")</script><b>Injected mark two</b>', "text/plain": "<script>alert('plain')</script>" } }] });
  writeFileSync(f, JSON.stringify(nb));
}
await buildExamplesInto(web, corpus);
mkdirSync(join(web, "katex"), { recursive: true });
writeFileSync(join(web, "katex", "katex.min.css"), KATEX);
{
  let side = null, err = null;
  try { side = sidecarFrom(web, corpus); } catch (e) { err = String(e?.message ?? e); }
  const page = side ? bytesOf(side, "examples/notebook/hello-python/").toString() : "";
  ok("U-escaped", !!side && !/<script(?![^>]*application\/ld\+json)/i.test(page) && !/<[^>]+\sonerror\s*=/i.test(page) && page.includes("Injected mark one") && page.includes("Injected mark two"), "a script in an example's Markdown and outputs: its page has none to run (escaped or sanitized), and the build takes it", { err });
  const names = side ? Object.keys(side.files) : [];
  const latex = names.filter((n) => n.startsWith("examples/latex/"));
  const previews = names.filter((n) => n.endsWith("/preview.html"));
  const { joinPreview } = await import("../scripts/cli-sidecar.mjs");
  ok("U-preview-parts", previews.length > 0 && previews.every((n) => side.files[n].parts.length === 2 && side.files[n].parts[1][2] === side.files[previews[0]].parts[1][2] && side.files[n].parts[1][0] === side.files[previews[0]].parts[1][0]) && previews.every((n) => createHash("sha256").update(bytesOf(side, n)).digest("hex") === side.files[n].sha256) && Object.values(side.files).every((f) => f.parts.every(([o, len, h]) => createHash("sha256").update(side.blob.subarray(o, o + len)).digest("hex") === h)),
    "one blob: each part at its offset is its sha256; a LaTeX preview is its committed part plus the one stylesheet part every preview shares, which put together are the page served", previews);
  ok("U-panel-only", names.includes("examples/index.json") && names.includes("examples/notebook/hello-python/") && latex.includes("examples/latex/article/preview.html") && !latex.includes("examples/latex/article/") && !names.includes("examples/") && !names.some((n) => n.startsWith("examples/tags/")) && !names.some((n) => n.startsWith("examples/board/")) && !JSON.parse(bytesOf(side, "examples/index.json")).examples.some((e) => e.kind === "board") && names.every((n) => /^examples\/(index\.json|(notebook|latex)\/[^/]+\/([^/]+\.(zip|json|html))?)$/.test(n)),
    "the manifest: what File ▸ Examples… reaches (the catalog; a notebook's page, a LaTeX document's preview; files.json, the ZIP), not the gallery's own pages, and no boards (the CLI doesn't serve the board page: none in its catalog)", names);
  // (a page that is also a corpus file; a LaTeX preview that isn't the generator's transform of the committed one)
  writeFileSync(join(corpus, "notebook", "hello-python", "index.html"), "<p>raw</p>");
  ok("U-corpus-page", throws(() => sidecarFrom(web, corpus), /also a corpus file/), "a page whose name is also a corpus file stops the build");
  rmSync(join(corpus, "notebook", "hello-python", "index.html"));
  const pv = join(web, "examples", "latex", "article", "preview.html");
  writeFileSync(pv, readFileSync(pv, "utf8").replace("</body>", "<p>added</p></body>"));
  ok("U-preview-transform", throws(() => sidecarFrom(web, corpus), /also a corpus file/), "a LaTeX preview other than the generator's transform of the committed one stops the build");
  // (a LaTeX preview whose committed preview.html isn't in the corpus: it can't be checked, so it isn't shipped)
  writeFileSync(pv, readFileSync(pv, "utf8").replace("<p>added</p></body>", "</body>"));
  rmSync(join(corpus, "latex", "article", "preview.html"));
  ok("U-preview-missing", throws(() => sidecarFrom(web, corpus), /no committed preview\.html/), "a LaTeX preview without its committed preview.html in the corpus stops the build");
}

// ======================================================================== the server
const start = async (bundle, dir) => {
  const port = await freePort();
  const p = spawn(process.execPath.endsWith("bun") ? "node" : process.execPath, [bundle, "notebook", dir, "--port", String(port), "--no-browser"], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  for (let i = 0; i < 300 && !/token=/.test(out); i++) await sleep(100);
  const token = /token=(\w+)/.exec(out)?.[1];
  if (!token) throw new Error("the server printed no URL with a token: " + out + err);
  const base = `http://127.0.0.1:${port}`;
  return { p, port, token, base, stderr: () => err, get: (path, o = {}) => fetch(base + path, { redirect: "manual", ...o, headers: { ...(o.cookie === false ? {} : { Cookie: `sagebrush_token=${token}` }), ...(o.headers ?? {}) } }) };
};
const work = join(tmp, "work");
mkdirSync(work);
writeFileSync(join(work, "probe.ipynb"), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [] }));
const SIDE = globalThis.__SAGEBRUSH_WEB_SIDE__ ?? (await import(join(root, "build", "cli", "web-side.gen.js")), globalThis.__SAGEBRUSH_WEB_SIDE__);
const names = Object.keys(SIDE.files), sideBin = readFileSync(join(dirname(BUNDLE), SIDE_FILE));
const page = names.find((n) => SIDE.files[n].kind === "page" && n.startsWith("examples/notebook/"));
const zipName = names.find((n) => n.endsWith(".zip"));
const servers = [];
let chrome, profile;
let code = 1;
try {
  const S = await start(BUNDLE, work);
  servers.push(S.p);
  const noCookie = await S.get("/examples/index.json", { cookie: false });
  ok("S-cookie", noCookie.status === 403, "without the page's cookie: 403", noCookie.status);
  const row = async (name, type, csp) => {
    const r = await S.get("/" + name);
    const h = Object.fromEntries(r.headers);
    return r.status === 200 && h["content-type"] === type && h["x-content-type-options"] === "nosniff" && csp(h) ? true : { name, status: r.status, h };
  };
  const pageCsp = (h) => /^sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline' \S+\/katex\/katex\.min\.css; font-src data: \S+\/katex\/fonts\/; frame-ancestors 'self'; base-uri 'none'; form-action 'none'$/.test(h["content-security-policy"] ?? "") && !/allow-/.test(h["content-security-policy"]) && h["x-frame-options"] === "SAMEORIGIN";
  const dataCsp = (h) => h["content-security-policy"] === "sandbox; default-src 'none'";
  const got = [await row("sagebrush-latex.js", "text/javascript; charset=utf-8", () => true), await row("examples/index.json", "application/json", dataCsp), await row(page, "text/html; charset=utf-8", pageCsp), await row("examples/latex/article/preview.html", "text/html; charset=utf-8", pageCsp), await row(zipName, "application/octet-stream", dataCsp)];
  ok("S-types", got.every((x) => x === true), "each kind with its type and nosniff; a page sandboxed (no allow-*) with X-Frame-Options SAMEORIGIN; data sandboxed too", got.filter((x) => x !== true));
  const head = await S.get("/examples/index.json", { method: "HEAD" });
  ok("S-head", head.status === 200 && (await head.text()) === "", "HEAD: 200, no body");
  // (fetch normalizes "..": the raw request, as a client may send it)
  const raw = async (path) => {
    const net = await import("node:net");
    return new Promise((res) => { const s = net.connect(S.port, "127.0.0.1", () => s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${S.port}\r\nCookie: sagebrush_token=${S.token}\r\nConnection: close\r\n\r\n`)); let b = ""; s.on("data", (d) => (b += d)); s.on("end", () => res(Number(/^HTTP\/1\.1 (\d+)/.exec(b)?.[1]))); });
  };
  // (a dot segment the URL parser resolves first, as a browser does: what is left is a path like any other, checked
  //  by its exact name; one that would climb out of the examples tree names nothing)
  const bad = { dots: await raw("/examples/../x"), enc: await raw("/examples/%2e%2e/x"), up: await raw("/examples/notebook/../../../etc/passwd"), slash: await raw("/examples%2findex.json"), back: await raw("/examples%5cindex.json") };
  ok("S-paths", bad.slash === 400 && bad.back === 400 && [bad.dots, bad.enc, bad.up].every((s) => s === 400 || s === 404), "examples/../x, %2e%2e, a climb out: 400 or 404; an encoded slash or backslash: 400", bad);
  const nf = {};
  for (const p of ["/examples/", "/examples/nope.json", "/examples/latex/article/", "/examples/latex/article/article.tex", "/examples/latex/article/example.json", "/examples/notebook/", "/examples/tags/plots/", "/sagebrush-latex-nope.js", "/" + SIDE_FILE, "/examples/board/calculus/", "/examples/board/calculus/files.json"]) nf[p] = (await S.get(p)).status;
  ok("S-unknown", Object.values(nf).every((s) => s === 404), "a name not in the manifest (the gallery's own pages, a corpus file, the sidecar file itself, a board's files): 404, no listing", nf);
  const post = await S.get("/examples/index.json", { method: "POST", headers: { Origin: S.base, "Sec-Fetch-Site": "same-origin" } });
  ok("S-method", post.status === 404, "POST to a sidecar name: 404", post.status);

  // (a copy of the bundle beside a copy of the sidecar, the site's files as they are: one byte of a file's part flipped,
  //  one of the stylesheet every LaTeX preview shares, and the file cut short inside its last part; then the same bundle
  //  without its sidecar)
  const copy = join(tmp, "copy");
  mkdirSync(join(copy, "build", "cli"), { recursive: true });
  mkdirSync(join(copy, "web"), { recursive: true });
  copyFileSync(BUNDLE, join(copy, "build", "cli", "pyjs.cjs"));
  symlinkSync(join(root, "web", "dist"), join(copy, "web", "dist"));
  const binAt = join(copy, "build", "cli", SIDE_FILE), bin = readFileSync(join(dirname(BUNDLE), SIDE_FILE));
  bin[SIDE.files["examples/index.json"].parts[0][0]] ^= 1;
  bin[SIDE.files["examples/latex/article/preview.html"].parts[1][0] + 10] ^= 1;
  const last = names.reduce((a, n) => (SIDE.files[n].parts[0][0] > SIDE.files[a].parts[0][0] ? n : a));
  writeFileSync(binAt, bin.subarray(0, SIDE.files[last].parts[0][0] + 1));
  const C = await start(join(copy, "build", "cli", "pyjs.cjs"), work);
  servers.push(C.p);
  const t = { flipped: (await C.get("/examples/index.json")).status, short: (await C.get("/" + last)).status, intact: (await C.get("/sagebrush-latex.js")).status, preview: (await C.get("/examples/latex/article/preview.html")).status, file: (await C.get("/" + SIDE_FILE)).status };
  t.extras = /"extras":true/.test(await (await C.get("/nb/probe.ipynb/")).text());
  await sleep(200);
  ok("S-tampered", t.flipped === 404 && t.short === 404 && t.extras === false && t.intact === 200 && t.preview === 404 && t.file === 404 && /examples\/index\.json: its part isn't the one this build made/.test(C.stderr()) && /its part is cut short/.test(C.stderr()),
    "one byte flipped in a file's part, or in the stylesheet the LaTeX previews share, and the sidecar cut short: each such file 404, said on stderr; the rest served; and the page isn't told the editor and Examples are here (the catalog can't be read)", { t, last, stderr: C.stderr().slice(-300) });
  C.p.kill("SIGKILL");
  rmSync(binAt);
  const N = await start(join(copy, "build", "cli", "pyjs.cjs"), work);
  servers.push(N.p);
  const nb = await (await N.get("/nb/probe.ipynb/")).text();
  const without = { extras: /"extras":false/.test(nb), json: (await N.get("/examples/index.json")).status, mod: (await N.get("/sagebrush-latex.js")).status };
  ok("S-no-sidecar", without.extras && without.json === 404 && without.mod === 404, "a bundle without its sidecar: the page told so (extras false), none of it served", without);

  // ======================================================================== in Chrome
  profile = mkdtempSync(join(tmpdir(), "sb-cli-sidecar-chrome-"));
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((x) => x.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), failed = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    else if (m.method === "Network.loadingFailed") failed.push(m.params.errorText + " " + (m.params.blockedReason ?? ""));
    else if (m.method === "Network.responseReceived" && m.params.response.status >= 400) failed.push(m.params.response.status + " " + m.params.response.url);
    else if ((m.method === "Target.targetCreated" || m.method === "Target.targetInfoChanged") && m.params.targetInfo.type === "iframe") iframes.set(m.params.targetInfo.targetId, m.params.targetInfo.url);
    else if (m.method === "Runtime.exceptionThrown") pageErrors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  };
  const pageErrors = [], iframes = new Map();
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const settle = async (expr, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
  // (the page's frames: in its own process, and those Chrome puts in one of their own (a sandboxed frame's opaque origin
  //  may be): those are targets of their own)
  const frames = async () => { const t = await send("Page.getFrameTree"); const out = []; const walk = (f) => { out.push(f.frame.url); (f.childFrames ?? []).forEach(walk); }; walk(t.frameTree); return [...out, ...iframes.values()]; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable"); await send("Target.setDiscoverTargets", { discover: true });
  await send("Page.navigate", { url: `${S.base}/nb/probe.ipynb/?token=${S.token}` });
  // (the page up, its workspace open, before it is left)
  await settle(`document.readyState === 'complete' && !!window.__sbTestWs && typeof window.__sbTex === 'function'`, 30000);
  // a page on its own: an opaque origin, nothing it asks for refused (it asks for nothing)
  const mathPage = names.find((nm) => SIDE.files[nm].kind === "page" && nm.startsWith("examples/notebook/") && bytesOf(SIDE, nm, sideBin).includes('class="katex'));
  failed.length = 0;
  await send("Page.navigate", { url: `${S.base}/${mathPage}` });
  await settle(`document.readyState === 'complete'`);
  await sleep(800);
  const top = await ev(`({ origin, katex: document.querySelector('.katex') ? getComputedStyle(document.querySelector('.katex')).fontFamily : null, text: document.body.innerText.length })`);
  ok("B-page-origin", top.origin === "null" && /KaTeX_Main/.test(top.katex ?? "") && top.text > 100 && failed.length === 0, "a page of the sidecar: origin null (sandboxed), its math styled, nothing it loads refused", { top, failed });
  // the page: the editor and Examples… on
  await send("Page.navigate", { url: `${S.base}/nb/probe.ipynb/` });
  await settle(`document.readyState === 'complete' && typeof window.__sbTex === 'function' && !document.querySelector('#filemenu [data-f="examples"]')?.disabled`, 20000);
  const ed = await ev(`({ hooks: typeof window.__sbTex === 'function', newLatex: !!document.querySelector('#filemenu [data-item="newLatex"]'), examples: !document.querySelector('#filemenu [data-f="examples"]')?.disabled })`);
  ok("B-editor-on", ed.hooks && ed.newLatex && ed.examples, "on the CLI's page with its sidecar: the LaTeX editor (its hooks, New ▸ LaTeX document) and Examples… are on", { ed, pageErrors: pageErrors.slice(0, 3) });
  await ev(`(document.querySelector('#filebtn').click(), document.querySelector('#filemenu [data-f="examples"]').click(), true)`);
  const cat = JSON.parse(bytesOf(SIDE, "examples/index.json", sideBin).toString("utf8")).examples;
  const shown = await settle(`document.querySelectorAll('dialog.sb-examples li button[data-id]').length > 0`, 20000);
  const g = await ev(`({ rows: document.querySelectorAll('dialog.sb-examples li button[data-id]').length, kind: document.querySelector('dialog.sb-examples .bar button[data-kind][aria-pressed="true"]')?.dataset.kind })`);
  ok("B-gallery", shown && g.rows === cat.filter((e) => g.kind === "all" || e.kind === g.kind).length, "File ▸ Examples… opens the gallery, a row for each of the catalog's examples it shows", { ...g, text: await ev(`(document.querySelector('dialog.sb-examples')?.innerText ?? document.querySelector('#status')?.textContent ?? '').slice(0, 200)`).catch(() => null), failed: failed.slice(0, 5), pageErrors: pageErrors.slice(0, 3) });
  if (!shown) throw new Error("no gallery: the rest can't run");
  const pick = async (id) => {
    failed.length = 0;
    await ev(`(() => { const all = document.querySelector('dialog.sb-examples .bar button[data-kind="all"]'); all?.click(); return true; })()`);
    await sleep(200);
    iframes.clear();
    await ev(`(document.querySelector('dialog.sb-examples li button[data-id="${id}"]').click(), true)`);
    await sleep(2500);
    return { src: await ev(`[...document.querySelectorAll('dialog.sb-examples iframe')].map((f) => f.getAttribute('src'))`).catch(() => null), all: await frames(), frames: (await frames()).filter((u) => u.includes("/examples/")), errors: (await frames()).filter((u) => u.startsWith("chrome-error")), failed: [...failed] };
  };
  const nbId = cat.find((e) => e.kind === "notebook").id, texId = cat.find((e) => e.kind === "latex").id;
  const a = await pick(nbId), b = await pick(texId), at = (u) => u.split("#")[0];
  ok("B-panel-frames", a.frames.some((u) => at(u).endsWith(`/examples/${nbId}/`)) && b.frames.some((u) => at(u).endsWith(`/examples/${texId}/preview.html`)) && !a.errors.length && !b.errors.length && !a.failed.length && !b.failed.length,
    "the panel frames a notebook's page and a LaTeX document's preview, each loaded, nothing refused", { a, b });
  await ev(`(document.querySelector('dialog.sb-examples')?.close(), true)`);
  // New ▸ LaTeX document: the editor, its document rendered
  await ev(`(document.querySelector('#filemenu [data-item="newLatex"]').click(), true)`);
  const up = await settle(`/[?&]tex=/.test(location.search) && !!document.querySelector('.tex-page .tex-src') && !!document.querySelector('.tex-page .tex-preview')`, 60000);
  const TEXT = "\\documentclass{article}\n\\begin{document}\nHello from the CLI, $x^2$.\n\\end{document}\n";
  if (up) await ev(`(() => { const t = document.querySelector('.tex-page .tex-src'); t.value = ${JSON.stringify(TEXT)}; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const tex = up && (await settle(`document.querySelector('.tex-page .tex-preview').textContent.includes('Hello from the CLI') && !!document.querySelector('.tex-page .tex-preview .katex')`, 60000));
  const agent = await ev(`document.querySelector('.tex-page button.tex-agent')?.hidden ?? null`).catch(() => null);
  ok("B-new-latex", tex && agent === true, "New ▸ LaTeX document opens it in the editor (this page's own path, ?tex=), what is written rendered, math too; no Agent button (the CLI's page has no pairing)", { tex, agent, at: await ev(`location.href + ' | ' + (document.querySelector('.tex-page') ? 'page' : 'nopage') + ' | ' + (document.querySelector('#status')?.textContent ?? '') + ' | ' + document.body.innerText.slice(0, 200)`).catch((e) => String(e)), failed: failed.slice(0, 5), pageErrors: pageErrors.slice(-3) });
  // …its ⋯ ▸ TimeTravel: the panel, which is a file of its own (sagebrush-tt.js), with what the document was before
  await sleep(1000); // (what was typed is a version half a second later)
  await ev(`(document.querySelector('.tex-page .tex-more').click(), true)`).catch(() => false);
  await settle(`!!document.querySelector('[data-f="timetravel"]')`, 5000);
  await ev(`(document.querySelector('[data-f="timetravel"]').click(), true)`).catch(() => false);
  const TT = `document.querySelector('.tt-panel:not([hidden])')`, panel = await settle(`/^Version 2 of 2/.test(${TT}.querySelector('.tt-info').textContent) && ${TT}.querySelector('.tt-body').textContent.includes('Hello from the CLI')`, 15000);
  ok("B-latex-timetravel", panel, "the editor's TimeTravel opens there, with its versions", await ev(`(${TT} ?? document.body).innerText.slice(0, 300)`).catch((e) => String(e)));
  await ev(`(${TT}?.querySelector('button[aria-label="Close TimeTravel"]')?.click(), true)`).catch(() => false);
  // from the editor: a second LaTeX document (its File ▸ New) stays on this page's path, and a reload shows it again;
  // a new notebook (File ▸ New ▸ Notebook) opens on this page too (its ?nb=), not on the server's listing at /
  const firstTex = await ev(`location.search`).catch(() => "");
  await ev(`(document.querySelector('.tex-page .tex-filebtn').click(), document.querySelector('.tex-filemenu [data-f="texnew"]').click(), true)`).catch(() => false);
  const second = await settle(`location.search !== ${JSON.stringify(firstTex)} && /^\\?tex=/.test(location.search) && location.pathname === '/nb/probe.ipynb/'`, 30000);
  await send("Page.reload");
  const again = second && (await settle(`/^\\?tex=/.test(location.search) && location.pathname === '/nb/probe.ipynb/' && !!document.querySelector('.tex-page .tex-src')`, 30000));
  ok("B-second-latex", second && again, "a second LaTeX document from the editor's File ▸ New: on this page's own path (/nb/<file>/?tex=), and there again after a reload", await ev(`location.href`).catch(() => null));
  await settle(`!!document.querySelector('.tex-page .tex-filebtn')`, 20000);
  await ev(`(document.querySelector('.tex-page .tex-filebtn').click(), document.querySelector('.tex-filemenu [data-f="texnb"]').click(), true)`).catch(() => false);
  const nbOpen = await settle(`location.pathname === '/nb/probe.ipynb/' && !document.querySelector('.tex-page') && !!document.querySelector('#filemenu') && /Untitled/.test(document.title)`, 30000);
  ok("B-notebook-from-editor", nbOpen, "File ▸ New ▸ Notebook from the editor: the new notebook opens on this page (its ?nb=), not the server's listing", await ev(`({ href: location.href, title: document.title, text: document.body.innerText.slice(0, 80) })`).catch(() => null));
  // a bundle without its sidecar: coming
  await send("Page.navigate", { url: `${N.base}/nb/probe.ipynb/?token=${N.token}` });
  await settle(`document.readyState === 'complete' && !!document.querySelector('#filemenu [data-item="open"]')`);
  await sleep(800);
  const off = await ev(`({ hooks: typeof window.__sbTex === 'function', newLatex: !!document.querySelector('#filemenu [data-item="newLatex"]'), ex: document.querySelector('#filemenu [data-f="examples"]')?.disabled, title: document.querySelector('#filemenu [data-f="examples"]')?.title ?? '' })`);
  ok("B-no-sidecar", !off.hooks && !off.newLatex && off.ex === true && off.title.includes("#18145"), "without the sidecar: no editor, Examples… disabled, saying they're coming (#18145)", off);
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL ran to the end:", e?.stack ?? e);
} finally {
  chrome?.kill("SIGKILL");
  for (const p of servers) p.kill("SIGKILL");
  await sleep(200);
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
