// ci: web-runner order=196 runner=bun chrome
// File > Examples…'s preview of a LaTeX example renders inside the panel (William, Nov 6: every LaTeX example's
// preview was blank there, on DEV and PROD). The panel (web/examples/panel.ts) shows an example in an
// <iframe sandbox="">, an opaque origin. A LaTeX example's page frames its rendered document, and that frame was
// refused twice over: the page's sandboxed origin isn't the document's frame-ancestors 'self' (nor X-Frame-Options'
// same origin), and under the site's COEP require-corp the cross-origin frame (Cloudflare's redirect of preview.html
// to preview first, with none of _headers' headers) had no CORP. So the panel shows the rendered document itself.
// And what an example's page loads from the site (KaTeX, the banner) is cross-origin to that sandbox: CORP
// (web/_headers). Here, in Chrome: the fixture corpus as web/build-examples.ts serves it, with the headers the site
// gives it (web/_headers and every page's policy, web/csp.ts headersFor), on a server that redirects .html as the
// host does; first a control, that this harness sees a refused frame at all.
// And the gallery's pages are data, never code (web/csp-policy.mts examplesPolicy): each has exactly one policy, with
// no script-src; each sandboxed (an opaque origin; its one allow- token allow-downloads, the gallery's only one) but a
// LaTeX document's own page, which keeps the site's origin to frame its rendered document (frame-src 'self'), itself
// sandboxed at both its URLs. Its JSON and ZIPs: one sandboxed policy each, and as web/serve.py sends them, their own
// types, never HTML; nosniff in every gallery rule; KaTeX readable from any origin, never with credentials. Opened by
// itself, a notebook's page is origin null, its KaTeX styled and its fonts loaded (CORS from null), nothing refused,
// its ZIP link downloads (after a control that a sandbox without allow-downloads refuses it); a LaTeX document's page
// shows its preview; on either, a script of the site's own and an inline one never run (a probe page, its copy with
// both, after a control that the probe runs where nothing stops it). The early-alpha notice is static markup on every
// page, its script on none (web/test-alpha-banner.mjs).
//   CHROME=google-chrome bun web/examples/test-examples-preview.mjs
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { buildExamplesInto } from "../build-examples.ts";
import { headersFor } from "../csp.ts";
import { examplesFilePolicy, examplesPolicy } from "../csp-policy.mts";
import { startServe } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const web = join(here, "..");
const FIX = join(web, "..", "test", "fixtures", "examples");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the site: the fixture corpus built, what its pages load, and a page that opens the panel
const out = mkdtempSync(join(tmpdir(), "sb-examples-preview-"));
await buildExamplesInto(out, FIX);
mkdirSync(join(out, "katex"), { recursive: true });
copyFileSync(join(web, "..", "node_modules", "katex", "dist", "katex.min.css"), join(out, "katex", "katex.min.css"));
cpSync(join(web, "..", "node_modules", "katex", "dist", "fonts"), join(out, "katex", "fonts"), { recursive: true });
copyFileSync(join(web, "alpha-banner.js"), join(out, "alpha-banner.js"));
const built = await Bun.build({ entrypoints: [join(here, "panel.ts")], outdir: out, naming: "panel.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>examples preview test</title><script type="module">import * as P from "/panel.js"; window.P = P; window.ready = true;</script>`);
// (the site's headers for these files, as web/build.ts writes them: [pattern, [[name, value]]], every matching rule's;
// a "! Name" line, which detaches a header an earlier rule set, as ["!", name])
const rules = [];
const headersText = headersFor(out);
for (const line of headersText.split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  if (!/^\s/.test(line)) rules.push([line.trim(), []]);
  else if (rules.length && /^\s+! /.test(line)) rules.at(-1)[1].push(["!", line.trim().slice(2).trim()]);
  else if (rules.length) { const i = line.indexOf(":"); rules.at(-1)[1].push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); }
}
// (the two rules this fix adds are just those: each CORP alone, and the rule before them, /s/og.png's, unchanged (the correctness review,
// #777: inserted inside it, they took its Cache-Control))
{
  const block = (pat) => rules.filter(([q]) => q === pat).flatMap(([, h]) => h.map(([k, v]) => `${k}: ${v}`));
  const want = { "/s/og.png": ["Cross-Origin-Resource-Policy: cross-origin", "Cache-Control: public, max-age=86400"], "/katex/*": ["Cross-Origin-Resource-Policy: cross-origin", "Access-Control-Allow-Origin: *"], "/alpha-banner.js": ["Cross-Origin-Resource-Policy: cross-origin"] };
  for (const [pat, h] of Object.entries(want)) if (JSON.stringify(block(pat)) !== JSON.stringify(h)) { console.error(`FAIL: _headers' ${pat} rule is ${JSON.stringify(block(pat))}, not ${JSON.stringify(h)}`); process.exit(1); }
}
// (the host's matching, written here apart from web/csp.ts's: a splat, *, any characters, none too; a placeholder,
// :name, one or more but '/')
const matchesRule = (pat, p) => new RegExp("^" + pat.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z]\w*/g, "[^/]+")).join(".*") + "$").test(p);
// (as the host applies them: every matching rule in order, a detached header gone, a header set twice joined)
const headersOf = (p) => {
  const h = {};
  for (const [, list] of rules.filter(([pat]) => matchesRule(pat, p)))
    for (const [k, v] of list) {
      const name = Object.keys(h).find((x) => x.toLowerCase() === (k === "!" ? v : k).toLowerCase());
      if (k === "!") delete h[name];
      else if (name) h[name] += ", " + v;
      else h[k] = v;
    }
  return h;
};
// ---- the gallery's pages, as built: each URL's one policy, data only; the notice static, its script nowhere
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const walk = (d, rel = "", ext = ".html") => readdirSync(join(d, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d, join(rel, e.name), ext) : e.name.endsWith(ext) ? [join(rel, e.name)] : []));
const galleryPages = walk(join(out, "examples"));
const galleryFiles = [...walk(join(out, "examples"), "", ".json"), ...walk(join(out, "examples"), "", ".zip")];
const cspsOf = (u) => rules.filter(([pat]) => matchesRule(pat, u)).flatMap(([, h]) => h.filter(([k]) => k === "Content-Security-Policy").map(([, v]) => v));
const urlsOf = (p) => (p.endsWith("/index.html") || p === "index.html" ? [`/examples/${p.slice(0, -10)}`, `/examples/${p}`] : [`/examples/${p}`, `/examples/${p.slice(0, -5)}`]);
const directives = (csp) => csp.split(";").map((d) => d.trim()).filter(Boolean);
{
  const wrong = [];
  for (const p of galleryPages) for (const u of urlsOf(p)) {
    const csps = cspsOf(u);
    if (csps.length !== 1) { wrong.push(`${u}: ${csps.length} policies`); continue; }
    const d = directives(csps[0]), has = (x) => d.includes(x), named = (n) => d.some((x) => x.split(/\s+/)[0] === n);
    const doc = /^latex\/[^/]+\/index\.html$/.test(p);
    const sandbox = d.filter((x) => x.split(/\s+/)[0] === "sandbox");
    const why = [!has("default-src 'none'") && "default-src not 'none'", named("script-src") && "script-src", doc && /allow-/.test(csps[0]) && "an allow- token", doc && sandbox.length && "sandboxed", doc && !has("frame-src 'self'") && "no frame-src 'self'", !doc && JSON.stringify(sandbox) !== `["sandbox allow-downloads"]` && `sandbox ${JSON.stringify(sandbox)}, not exactly "sandbox allow-downloads"`, !doc && /allow-/.test(csps[0].replace("sandbox allow-downloads", "")) && "another allow- token", !doc && named("frame-src") && "frame-src", !has("frame-ancestors 'self'") && "frame-ancestors not 'self'"].filter(Boolean);
    if (why.length) wrong.push(`${u}: ${why.join(", ")}`);
  }
  check(galleryPages.length >= 10 && wrong.length === 0, `every URL of the gallery's ${galleryPages.length} pages has exactly one policy, no script-src; sandboxed, its sandbox exactly "sandbox allow-downloads" (the ZIP link), but a LaTeX document's page, with no allow- token and frame-src 'self' instead: ${JSON.stringify(wrong.slice(0, 6))}`);
  // (allow-downloads is the gallery's one allow- token: no other rule here has any; the site's runtime frames, /frame/*
  // and /fallback/*, sandbox themselves with their own, web/test-frame-ancestors.mjs)
  const allowing = rules.filter(([, h]) => h.some(([k, v]) => k === "Content-Security-Policy" && /allow-/.test(v)));
  check(allowing.length > 0 && allowing.every(([pat, h]) => pat.startsWith("/examples/") && h.some(([k, v]) => k === "Content-Security-Policy" && v === examplesPolicy())), "no other rule carries an allow- token: " + JSON.stringify(allowing.filter(([pat]) => !pat.startsWith("/examples/")).map(([pat]) => pat)));
  // (the document a LaTeX page frames, at both its URLs: the sandboxed rule)
  const pv = ["/examples/latex/article/preview.html", "/examples/latex/article/preview"].map((u) => [u, cspsOf(u)]);
  check(pv.every(([, c]) => c.length === 1 && c[0] === examplesPolicy()), "the preview a LaTeX page frames, as preview.html and as preview, has the sandboxed rule: " + JSON.stringify(pv));
  // (the gallery's catalog, files.json and ZIPs: one policy each, sandboxed, nothing allowed)
  const files = galleryFiles.map((f) => [`/examples/${f}`, cspsOf(`/examples/${f}`)]);
  const fileOk = ([, c]) => c.length === 1 && directives(c[0]).some((d) => d.split(/\s+/)[0] === "sandbox") && directives(c[0]).includes("default-src 'none'") && !/script-src/.test(c[0]);
  check(files.length >= 7 && files.every(fileOk), `every JSON and ZIP file of the gallery (${files.length}) has one policy, sandboxed, default-src 'none': ` + JSON.stringify(files.filter((f) => !fileOk(f))));
  check(files.filter(([u]) => /^\/examples\/(index\.json|latex\/)/.test(u)).every(([, c]) => c[0] === examplesFilePolicy()), "those no page's rule reaches (the catalog, a LaTeX document's) exactly sandbox; default-src 'none'");
  // (nosniff in every gallery rule itself, not only through /*: one value, the site-wide one detached first)
  const gallery = rules.filter(([pat]) => pat.startsWith("/examples/"));
  check(gallery.length > 0 && gallery.every(([, h]) => h.some(([k, v]) => k === "X-Content-Type-Options" && v === "nosniff")), "every gallery rule says nosniff itself");
  const sniff = [...galleryPages.flatMap(urlsOf), ...files.map(([u]) => u)].map((u) => [u, headersOf(u)["X-Content-Type-Options"]]);
  check(sniff.every(([, v]) => v === "nosniff"), "and every gallery URL gets exactly one nosniff: " + JSON.stringify(sniff.filter(([, v]) => v !== "nosniff").slice(0, 4)));
  const kx = headersOf("/katex/fonts/KaTeX_Main-Regular.woff2");
  check(kx["Access-Control-Allow-Origin"] === "*" && !Object.keys(kx).some((k) => /^access-control-allow-credentials$/i.test(k)) && !/Access-Control-Allow-Credentials/i.test(headersText), "KaTeX's files are readable from any origin (a sandboxed page's font fetch is CORS from origin null), and never with credentials: " + JSON.stringify(kx));
  const shown = galleryPages.filter((p) => !p.endsWith("preview.html")).map((p) => [p, readFileSync(join(out, "examples", p), "utf8")]);
  check(shown.length > 0 && shown.every(([, h]) => /<div id="sb-alpha-banner" role="note" style="position:fixed;[^"]*bottom:0;/.test(h) && /Early alpha, pre-launch: Sagebrush is not yet security-hardened\. Don't store anything sensitive here\./.test(h) && h.includes('href="https://github.com/sagemathinc/sagebrush/blob/master/SECURITY.md"')), `every gallery page (${shown.length}) carries the static early-alpha notice: ${shown.filter(([, h]) => !h.includes('id="sb-alpha-banner"')).map(([p]) => p).join(", ")}`);
  check(galleryPages.every((p) => !readFileSync(join(out, "examples", p), "utf8").includes("/alpha-banner.js")), "and no gallery page loads its script");
}
// ---- web/serve.py (web/dist's local server) on these files and _headers, applying them as the host does: every
// gallery URL with its one policy and exactly one nosniff (each gallery rule detaches the site-wide /* one, "! Name",
// and sets its own: never "nosniff, nosniff"), its JSON and ZIPs typed as such, never as HTML; and the other rule
// that detaches a header, /agents/fleet/*, its own COOP alone. (The preview's Worker: web/preview/test-preview.mjs;
// production's host types a static file by its extension, which nothing here defines)
writeFileSync(join(out, "_headers"), headersText);
mkdirSync(join(out, "agents", "fleet"), { recursive: true });
writeFileSync(join(out, "agents", "fleet", "index.html"), "<!doctype html><title>fleet</title>");
{
  const { child, port: served } = startServe(() => spawn("python3", [join(web, "serve.py"), "0"], { env: { ...process.env, SB_DIST: out }, stdio: ["ignore", "pipe", "pipe"] }));
  try {
    const sp = await served, got = [];
    const get = async (u) => {
      const r = await fetch(`http://127.0.0.1:${sp}${u}`, { redirect: "manual" });
      await r.arrayBuffer();
      return { u, status: r.status, type: r.headers.get("content-type"), sniff: r.headers.get("x-content-type-options"), csp: r.headers.get("content-security-policy"), coop: r.headers.get("cross-origin-opener-policy"), coep: r.headers.get("cross-origin-embedder-policy") };
    };
    // (the URLs serve.py has a file for: a directory's, an .html's, a JSON's or ZIP's)
    for (const u of [...galleryPages.flatMap(urlsOf).filter((u) => /(\/|\.html)$/.test(u)), ...galleryFiles.map((f) => `/examples/${f}`)]) got.push(await get(u));
    const wrong = got.filter((g) => g.status !== 200 || g.sniff !== "nosniff" || g.csp !== cspsOf(g.u)[0] || g.coop !== "same-origin" || g.coep !== "require-corp");
    check(got.length >= 30 && wrong.length === 0, `web/serve.py: every gallery URL (${got.length}) has exactly X-Content-Type-Options: nosniff, its one policy, and the site's COOP and COEP once: ` + JSON.stringify(wrong.slice(0, 4)));
    const files = got.filter((g) => /\.(json|zip)$/.test(g.u));
    const typed = (g) => (g.u.endsWith(".json") ? /^application\/json\b/.test(g.type ?? "") : /^application\/(zip|octet-stream)\b/.test(g.type ?? ""));
    check(files.length >= 7 && files.every((g) => typed(g) && !/html/i.test(g.type ?? "")), "web/serve.py sends the gallery's JSON as application/json and its ZIPs as application/zip, never as HTML: " + JSON.stringify(files.map((g) => [g.u, g.type])));
    check(files.every((g) => /^sandbox\b/.test(g.csp ?? "") && /default-src 'none'/.test(g.csp ?? "")), "and with a sandboxed, default-src 'none' policy: " + JSON.stringify(files.map((g) => [g.u, g.csp])));
    const fleet = await get("/agents/fleet/");
    check(fleet.coop === "same-origin-allow-popups" && fleet.coep === "require-corp" && fleet.sniff === "nosniff", "web/serve.py: /agents/fleet/ has its own COOP alone (the site-wide one detached), the site's COEP and nosniff: " + JSON.stringify(fleet));
  } finally {
    child.kill();
  }
}
rmSync(join(out, "agents"), { recursive: true, force: true });
// (the probes, written after the headers, which they would fail: a page of each kind, with a script of the site's
// own and an inline one; each marks the page if it runs)
writeFileSync(join(out, "probe.js"), `document.documentElement.dataset.ran = "1";`);
const PROBE = `<script src="/probe.js"></script><script>document.documentElement.dataset.inline = "1";</script>`;
for (const [from, to] of [["notebook/hello-python", "notebook/probe"], ["latex/article", "latex/probe"]]) {
  mkdirSync(join(out, "examples", to), { recursive: true });
  for (const f of ["index.html", "preview.html"]) if (existsSync(join(out, "examples", from, f))) writeFileSync(join(out, "examples", to, f), readFileSync(join(out, "examples", from, f), "utf8").replace("</head>", PROBE + "</head>"));
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".zip": "application/zip" };
const COI = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" };
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = decodeURIComponent(new URL(req.url).pathname);
  // (the control: a cross-origin-isolated page whose frame's URL is redirected with no CORP, as preview.html was)
  if (p === "/control/") return new Response(`<!doctype html><iframe sandbox="" src="frame.html"></iframe>`, { headers: { ...COI, "content-type": "text/html" } });
  if (p === "/control/frame") return new Response("<p>control</p>", { headers: { ...COI, "cross-origin-resource-policy": "cross-origin", "content-type": "text/html" } });
  // (the download's control: a sandboxed page without allow-downloads, its ZIP link refused)
  if (p === "/control/download") return new Response(`<!doctype html><a download href="/examples/notebook/hello-python/hello-python.zip" style="display:block;width:300px;height:80px">zip</a>`, { headers: { ...COI, "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-type": "text/html" } });
  // (the probe's control: its scripts in a page with no policy)
  if (p === "/control/probe") return new Response(`<!doctype html><title>probe</title>${PROBE}`, { headers: { ...COI, "content-type": "text/html" } });
  // (the host: x.html redirected to x, with none of _headers' headers; x served from x.html; a directory, its index)
  if (p.endsWith(".html")) return new Response(null, { status: 307, headers: { location: p.slice(0, -5) } });
  let f = join(out, p);
  if (p.endsWith("/")) f = join(f, "index.html");
  else if (!existsSync(f) && existsSync(f + ".html")) f += ".html";
  if (!f.startsWith(out) || !existsSync(f) || !statSync(f).isFile()) return new Response("not found", { status: 404 });
  return new Response(readFileSync(f), { headers: { ...headersOf(p), "content-type": TYPES[extname(f)] ?? "application/octet-stream" } });
} });

// ---- Chrome, with every frame's target attached (a sandboxed frame is its own process: its loads are reported there)
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-exprev-"));
const downloads = mkdtempSync(join(tmpdir(), "sb-exprev-dl-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((x) => x.type === "page")) break; } catch {} await sleep(100); }
  const ws = new WebSocket(targets.find((x) => x.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), frames = new Map(), blocked = [], sessions = new Map(), errors = [], requests = new Map(), failed = [], loaded = new Set(), refusals = [], began = [];
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const local = (u) => u.replace(/^http:\/\/127\.0\.0\.1:\d+/, "");
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Network.loadingFailed" && m.params.blockedReason) blocked.push(`${m.params.blockedReason} (${m.params.type})`);
    // (every request's fate, by URL: a CORS failure has no blockedReason; and the console's word of a refusal)
    if (m.method === "Network.requestWillBeSent") requests.set(m.params.requestId, local(m.params.request.url));
    if (m.method === "Network.loadingFinished") loaded.add(requests.get(m.params.requestId));
    if (m.method === "Network.loadingFailed" && !m.params.canceled) failed.push(`${requests.get(m.params.requestId)}: ${m.params.errorText} ${m.params.blockedReason ?? ""}${m.params.corsErrorStatus ? " CORS " + m.params.corsErrorStatus.corsError : ""}`);
    if (m.method === "Browser.downloadWillBegin" || m.method === "Page.downloadWillBegin") began.push(local(m.params.url));
    if (m.method === "Log.entryAdded" && /Content Security Policy|CORS|sandbox/i.test(m.params.entry.text)) refusals.push(m.params.entry.text.slice(0, 200));
    if (m.method === "Page.frameNavigated") frames.set(m.params.frame.id, local(m.params.frame.url));
    if (m.method === "Runtime.exceptionThrown" && !m.sessionId) errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
    if (m.method === "Target.attachedToTarget") {
      const sid = m.params.sessionId;
      sessions.set(sid, m.params.targetInfo);
      for (const x of ["Page.enable", "Network.enable", "Runtime.enable", "Log.enable"]) send(x, {}, sid);
      send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sid).then(() => send("Runtime.runIfWaitingForDebugger", {}, sid));
    }
    if (m.method === "Target.targetInfoChanged") for (const [sid, t] of sessions) if (t.targetId === m.params.targetInfo.targetId) sessions.set(sid, m.params.targetInfo);
  };
  for (const x of ["Page.enable", "Network.enable", "Runtime.enable", "Log.enable", "Target.setDiscoverTargets"]) await send(x, x === "Target.setDiscoverTargets" ? { discover: true } : {});
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  const ev = async (expression, sid) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sid); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r?.result?.value; };
  const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(100); } return false; };
  const fresh = () => { frames.clear(); blocked.length = 0; failed.length = 0; refusals.length = 0; loaded.clear(); };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  await until(() => ev("window.ready === true").catch(() => false), 30000);

  // the control: this harness sees a frame refused under COEP (a refused frame is chrome-error://, its load blocked)
  fresh();
  await ev(`(() => { const f = document.createElement("iframe"); f.setAttribute("sandbox", ""); f.src = "/control/"; f.id = "control"; document.body.append(f); return 1; })()`);
  check(await until(() => [...frames.values()].includes("chrome-error://chromewebdata/") && blocked.length > 0, 10000), "control: a sandboxed page's frame, redirected with no CORP, is seen refused: " + JSON.stringify({ frames: [...frames.values()], blocked }));
  await ev(`(() => { document.getElementById("control").remove(); return 1; })()`);

  // a LaTeX example in the panel: its page, its preview frame and what they load, none refused; the preview's text
  fresh();
  await ev(`(() => { window.P.openExamplesPanel({ ws: {}, open() {} }, { kind: "latex" }); return 1; })()`);
  const shown = () => [...frames.values()];
  const PV = "/examples/latex/article/preview";
  check(await until(() => shown().includes(PV), 15000), "the panel shows a LaTeX example's rendered document (preview.html, as the host serves it): " + JSON.stringify(shown()));
  await sleep(1000);
  check(!shown().some((u) => u.startsWith("chrome-error:")), "no frame refused: " + JSON.stringify(shown()));
  check(blocked.length === 0, "nothing is refused: " + JSON.stringify(blocked));
  let text = null;
  for (const [sid, t] of sessions) if (t.type === "iframe" && local(t.url) === PV) text = await ev("document.body.innerText", sid).catch((e) => "error: " + e.message);
  check(typeof text === "string" && /A small article/.test(text) && /Sums/.test(text), "the preview renders inside the panel, the document's text: " + JSON.stringify(text?.slice(0, 120)));
  // a notebook example there too: its page's KaTeX stylesheet not refused
  fresh();
  await ev(`(() => { const d = document.querySelector("dialog.sb-examples"); d.querySelector('button[data-kind="notebook"]').click(); return 1; })()`);
  check(await until(() => shown().some((u) => /^\/examples\/notebook\/[a-z0-9-]+\/$/.test(u)), 15000), "a notebook example's page shows: " + JSON.stringify(shown()));
  await sleep(1000);
  check(blocked.length === 0, "nothing a notebook example's page loads is refused: " + JSON.stringify(blocked));
  // …and the example alone, without the site's own head and foot, light as the page around it in a dark system
  for (const [sid, t] of sessions) if (t.type === "iframe" && /^\/examples\/notebook\//.test(local(t.url))) {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }, sid);
    const look = await ev(`(() => { const vis = (q) => [...document.querySelectorAll(q)].some((e) => e.getClientRects().length > 0); return { dark: matchMedia("(prefers-color-scheme: dark)").matches, site: vis("header.site, footer.site"), main: vis("main"), bg: getComputedStyle(document.body).backgroundColor }; })()`, sid);
    check(look.dark && look.main && !look.site && look.bg === "rgb(255, 255, 255)", "in the panel an example is shown alone, light where the page is: " + JSON.stringify(look));
  }
  const dlg = await ev(`(() => { const d = document.querySelector("dialog.sb-examples"); return [d.scrollHeight - d.clientHeight, d.querySelector(".bar h2").getBoundingClientRect().top - d.getBoundingClientRect().top]; })()`);
  check(dlg[0] <= 0 && dlg[1] >= 0, "the panel itself doesn't scroll, its bar whole: " + JSON.stringify(dlg));

  const visit = async (url) => {
    fresh();
    await send("Page.navigate", { url: `http://127.0.0.1:${server.port}${url}` });
    await until(async () => (await ev(`location.pathname + "|" + document.readyState`).catch(() => "")) === `${url}|complete`, 15000);
    await sleep(1000);
  };
  const ranOn = async () => ev(`JSON.stringify(document.documentElement.dataset)`);
  // the probe's control: where nothing stops it (a page with no policy) it runs, both ways
  await visit("/control/probe");
  check((await ranOn()) === `{"ran":"1","inline":"1"}`, "control: the probe's scripts run in a page without a policy: " + (await ranOn()));

  // a notebook's page by itself: an opaque origin, KaTeX styled by its stylesheet, its fonts loaded, nothing refused
  await visit("/examples/notebook/hello-python/");
  const nb = await ev(`(async () => {
    const k = document.createElement("span"); k.className = "katex"; k.textContent = "x"; document.querySelector("main").append(k);
    await document.fonts.load("1em KaTeX_Main").catch(() => {}); await document.fonts.ready;
    const n = document.getElementById("sb-alpha-banner"), r = n?.getBoundingClientRect();
    return { origin: self.origin, family: getComputedStyle(k).fontFamily, main: [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "KaTeX_Main").map((f) => f.status),
      notice: !!n && getComputedStyle(n).position === "fixed" && Math.round(r.bottom) === innerHeight && !n.querySelector("button") && /Early alpha, pre-launch/.test(n.textContent) };
  })()`);
  await sleep(500);
  check(nb?.origin === "null", "a notebook example's page, opened by itself, is an opaque origin (sandboxed by its policy): " + nb?.origin);
  check(/KaTeX_Main/.test(nb?.family ?? ""), "its KaTeX is styled by the site's stylesheet: " + nb?.family);
  check(nb?.main?.includes("loaded") && loaded.has("/katex/fonts/KaTeX_Main-Regular.woff2") && loaded.has("/katex/fonts/KaTeX_Math-Italic.woff2"), "its KaTeX fonts load (the two it preloads, and KaTeX_Main in use): " + JSON.stringify({ main: nb?.main, loaded: [...loaded].filter((u) => /katex/.test(u ?? "")) }));
  check(failed.length === 0 && refusals.length === 0, "nothing it loads is refused: " + JSON.stringify({ failed, refusals }));
  check(nb?.notice === true, "it shows the early-alpha notice, fixed at the window's foot, with nothing to dismiss it");
  // its Download (ZIP) link downloads (allow-downloads); the control, the same link in a page sandboxed without it, is
  // refused ("Download is disallowed"), so this harness sees a refusal at all
  const allowed = await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, eventsEnabled: true });
  if (allowed?.code) await send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const clickZip = async () => {
    const [x, y] = await ev(`(() => { const a = document.querySelector("a[download]"); a.scrollIntoView({ block: "center" }); const r = a.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const disallowed = () => refusals.some((t) => /Download is disallowed/.test(t));
  await visit("/control/download");
  began.length = 0;
  await clickZip();
  check(await until(disallowed, 5000) && began.length === 0, "control: a ZIP link in a page sandboxed without allow-downloads is refused: " + JSON.stringify({ refusals, began }));
  await visit("/examples/notebook/hello-python/");
  began.length = 0;
  await clickZip();
  check(await until(() => began.length > 0, 5000) && began[0] === "/examples/notebook/hello-python/hello-python.zip" && !disallowed(), "a notebook example's Download (ZIP) link downloads: " + JSON.stringify({ began, refusals }));
  await visit("/examples/notebook/probe/");
  check((await ranOn()) === "{}" && (await ev("self.origin")) === "null", "no script runs on a notebook example's page, the site's own or inline: " + (await ranOn()));

  // a LaTeX document's page: the site's origin, its rendered document framed and shown, no script run
  await visit("/examples/latex/article/");
  const origin = await ev("self.origin");
  check(origin === `http://127.0.0.1:${server.port}`, "a LaTeX document's page keeps the site's origin (not sandboxed: it frames its preview): " + origin);
  check(await until(() => shown().includes(PV), 10000), "its preview frame is navigated: " + JSON.stringify(shown()));
  await sleep(1000);
  const tree = await send("Page.getFrameTree");
  const kids = (tree?.frameTree?.childFrames ?? []).map((c) => c.frame);
  const ifr = [...sessions].filter(([, t]) => t.type === "iframe" && local(t.url) === PV);
  check(!shown().some((u) => u.startsWith("chrome-error:")) && (kids.some((f) => local(f.url) === PV) || ifr.length > 0) && !kids.some((f) => f.url.startsWith("chrome-error:")), "the preview frame loaded, not refused: " + JSON.stringify({ frames: shown(), tree: kids.map((f) => f.url), iframes: ifr.length }));
  let doc = null;
  if (ifr.length) doc = await ev("document.body.innerText", ifr[0][0]).catch((e) => "error: " + e.message);
  else if (kids.length) {
    const w = await send("Page.createIsolatedWorld", { frameId: kids[0].id });
    doc = (await send("Runtime.evaluate", { expression: "document.body.innerText", contextId: w.executionContextId, returnByValue: true }))?.result?.value;
  }
  check(typeof doc === "string" && /A small article/.test(doc), "the preview shows the document's text: " + JSON.stringify(doc?.slice(0, 80)));
  check(failed.length === 0 && refusals.length === 0, "nothing the LaTeX document's page or its preview loads is refused: " + JSON.stringify({ failed, refusals }));
  await visit("/examples/latex/probe/");
  check((await ranOn()) === "{}", "no script runs on a LaTeX document's page, the site's own or inline: " + (await ranOn()));
  for (const e of errors) fails.push("page error: " + e);
  ws.close();
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(downloads, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
}
if (fails.length) {
  console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log(`ok: an example's preview in the Examples panel, ${checks} checks`);
process.exit(0);
