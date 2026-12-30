// ci: web-runner order=173 chrome
// A public GitHub repository's notebook and folder pages (/gh/..., web/gh/source.ts in the shared-collection page), end
// to end in Chromium against the built site (web/serve.py, its headers and CSP), with GitHub, raw.githubusercontent.com
// and jsDelivr answered by this test (CDP Fetch) from fixtures (web/gh/fixtures/math-repo: a notebook that reads the
// zeta-zero data beside it, a README and notes), as a repository o/math-notebooks with them in examples/notebooks.
// What it shows:
//   - the page's policy: its fetches to GitHub's three hosts (other origins than the page's) allowed, and refused to any
//     other site; the /s/ page's policy as it was;
//   - a folder: its title and banner (repository, ref, commit), its files, its README rendered with its links to /gh/
//     pages; two calls on GitHub's API (the commit, then its tree), none for the README (raw, checked);
//   - a notebook opened from a folder's list: scrolled into view, focus on its name;
//   - a notebook: opened with nothing run, its folder's list folded into one line; Run all reads zeta_zeros_1000.txt
//     through the mount, from the notebook's own folder (1000 numbers, up to 1419.422480946);
//   - the first edit makes the reader's copy at /GitHub/<owner>/<repo>/<path>, with the files of its folder beside it;
//   - a file whose bytes aren't the ones listed (its git blob id) can't be read: EIO, and the cell says why;
//   - on a phone's width: the bar one line with one main button, results first, long code behind "Show the code (24 lines)",
//     and nothing saved with its code called stale: only a change of the code does; each cell the page's whole width, and
//     nothing that edits cells till "Edit cells", nor ever over the bar or another cell;
//   - not found (or private), GitHub's limit (with jsDelivr's listing, and the banner's line), the limit with jsDelivr
//     failing too, and an address that isn't one: each said in one line.
//   bun web/build.ts && CHROME=chromium node web/gh/test-gh-page.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : " " + JSON.stringify(detail).slice(0, 500))); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the stand-in repository: o/math-notebooks at commit C, its examples/notebooks folder from the fixtures
const C = "0123456789abcdef0123456789abcdef01234567";
const fx = (f) => readFileSync(join(here, "fixtures", "math-repo", f));
const FILES = { "examples/notebooks/count-zeros.ipynb": fx("count-zeros.ipynb"), "examples/notebooks/README.md": fx("README.md"), "examples/notebooks/NOTES.txt": fx("NOTES.txt"), "examples/notebooks/zeta_zeros_1000.txt": fx("zeta_zeros_1000.txt"), "NOTES.txt": fx("NOTES.txt"),
  // (a picture beside it, which the README shows only when clicked)
  "examples/notebooks/plot.png": Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"),
  // (a data file in a folder below the notebook's, and enough files below that to pass the copy's 20-file cap)
  "examples/notebooks/data/x.csv": Buffer.from("n,p\n1,2\n2,3\n"),
  ...Object.fromEntries(Array.from({ length: 19 }, (_, i) => [`examples/notebooks/data/pad/p${String(i + 1).padStart(2, "0")}.txt`, Buffer.from(`pad ${i + 1}\n`)])),
  // (two folders whose paths are as long as examples/notebooks/, which has a README: one with none, one with its own,
  //  listed after it)
  "examples/noreadme1/a.txt": Buffer.from("no README here\n"),
  "examples/zeta-only/README.md": Buffer.from("# Zeta's own README\n\nOnly this folder's.\n"),
  "examples/zeta-only/b.txt": Buffer.from("b\n"),
  // (saved with its results: long code, short code, and long code whose cell shows nothing)
  "examples/phone/a-long-name-for-a-notebook-read-on-a-phone.ipynb": Buffer.from(JSON.stringify({ cells: [
    { cell_type: "code", execution_count: 1, metadata: {}, outputs: [{ output_type: "stream", name: "stdout", text: "saved long\n" }], source: Array.from({ length: 23 }, (_, i) => [`# numbers, from ${i}`, "def f(s): return s + 'a' * 2"][i] ?? `x${i} = ${i}`).join("\n") + "\nprint('ran long')" },
    { cell_type: "code", execution_count: 2, metadata: {}, outputs: [{ output_type: "stream", name: "stdout", text: "saved short\n" }], source: "print('ran short')" },
    { cell_type: "code", execution_count: 3, metadata: {}, outputs: [], source: Array.from({ length: 9 }, (_, i) => `y${i} = ${i}`).join("\n") },
  ], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 })),
  // (a reader's changes to it: short code with its result, long code under it, text, and two lines to split)
  "examples/changed/four.ipynb": Buffer.from(JSON.stringify({ cells: [
    { cell_type: "code", id: "one", execution_count: 1, metadata: {}, outputs: [{ output_type: "stream", name: "stdout", text: "1\n" }], source: "print(1)" },
    { cell_type: "code", id: "long", execution_count: null, metadata: {}, outputs: [], source: Array.from({ length: 9 }, (_, i) => `y${i} = ${i}`).join("\n") },
    { cell_type: "markdown", id: "words", metadata: {}, source: "abcdefghijklmnopqrstuvwxyz0123456789" },
    { cell_type: "code", id: "two", execution_count: 2, metadata: {}, outputs: [{ output_type: "stream", name: "stdout", text: "1\n" }], source: "a = 1\nprint(a)" },
  ], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 })) };
const blobId = (b) => createHash("sha1").update(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])).digest("hex");
const TREE = { sha: "t".repeat(40), truncated: false, tree: [{ path: "examples", mode: "040000", type: "tree", sha: "a".repeat(40) }, { path: "examples/notebooks", mode: "040000", type: "tree", sha: "b".repeat(40) },
  ...Object.entries(FILES).map(([path, b]) => ({ path, mode: "100644", type: "blob", sha: blobId(b), size: b.length }))].sort((a, b) => (a.path < b.path ? -1 : 1)) };
const FLAT = { type: "gh", name: "o/math-notebooks", version: "main", files: Object.entries(FILES).map(([p, b]) => ({ name: "/" + p, hash: createHash("sha256").update(b).digest("base64"), size: b.length })) };
// (what this test's GitHub does now: "ok", "notfound", "limited" (jsDelivr lists), "limitedAll" (jsDelivr fails too);
// `tamper`: raw serves other bytes for zeta_zeros_1000.txt)
let mode = "ok", tamper = false;
const asked = [];
const CORS = [{ name: "Access-Control-Allow-Origin", value: "*" }, { name: "Access-Control-Expose-Headers", value: "X-RateLimit-Remaining, X-RateLimit-Reset" }];
function answer(url) {
  const u = new URL(url);
  asked.push(u.host + u.pathname);
  const json = (code, body, extra = []) => ({ responseCode: code, responseHeaders: [...CORS, { name: "Content-Type", value: "application/json" }, ...extra], body: Buffer.from(JSON.stringify(body)) });
  const limit = [{ name: "X-RateLimit-Remaining", value: "0" }, { name: "X-RateLimit-Reset", value: String(Math.floor(Date.now() / 1000) + 1800) }];
  if (u.host === "api.github.com") {
    if (mode === "notfound") return json(404, { message: "Not Found" });
    if (mode.startsWith("limited")) return json(403, { message: "API rate limit exceeded" }, limit);
    if (u.pathname === "/repos/o/math-notebooks/commits/main") return { responseCode: 200, responseHeaders: [...CORS, { name: "Content-Type", value: "application/vnd.github.sha" }], body: Buffer.from(C) };
    if (u.pathname === `/repos/o/math-notebooks/git/trees/${C}` && u.searchParams.get("recursive") === "1") return json(200, TREE);
    return json(404, { message: "Not Found" });
  }
  // (a shared collection of four files; its page, as the site's Worker serves it)
  if (u.pathname === "/s/abcdefghijkl") return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }], body: readFileSync(join(here, "..", "dist", "s", "index.html")) };
  if (u.pathname === "/api/share/c/abcdefghijkl") return json(200, { id: "abcdefghijkl", version: "1".repeat(64), latest: "1".repeat(64), files_origin: "https://example.org", manifest: { title: "Four files", created: "2026-01-01T00:00:00Z", files: ["a", "b", "c", "d"].map((x) => ({ path: `${x}.txt`, size: 2, sha256: "0".repeat(64) })) } });
  if (u.host === "example.org") return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "image/png" }], body: FILES["examples/notebooks/plot.png"] };
  if (u.host === "data.jsdelivr.com") return mode === "limited" && u.pathname === "/v1/packages/gh/o/math-notebooks@main" ? json(200, FLAT) : json(404, { status: 404 });
  if (u.host === "raw.githubusercontent.com") {
    const m = /^\/o\/math-notebooks\/([^/]+)\/(.+)$/.exec(u.pathname);
    const p = m && decodeURIComponent(m[2]);
    if (!m || !(m[1] === C || (mode === "limited" && m[1] === "main")) || !FILES[p]) return { responseCode: 404, responseHeaders: CORS, body: Buffer.from("404: Not Found") };
    const b = tamper && p.endsWith("zeta_zeros_1000.txt") ? Buffer.from(FILES[p].toString().replace("14.1347251417347", "14.1347251417348")) : FILES[p];
    return { responseCode: 200, responseHeaders: [...CORS, { name: "Content-Type", value: "text/plain; charset=utf-8" }], body: b };
  }
  return null;
}

// ---- the built site, as web/serve.py serves it (the site's headers: COOP/COEP and the CSP); /gh/ is the /s/ page
const server = spawn("python3", ["-u", join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "inherit"] });
const sport = await new Promise((res, rej) => { let acc = ""; server.stdout.on("data", (b) => { acc += b; const m = /(\d{2,5})/.exec(acc); if (m) res(+m[1]); }); setTimeout(() => rej(new Error("no server port")), 15000); });
const origin = `http://127.0.0.1:${sport}`;
let cdp = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-gh-page-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${cdp}`, "--window-size=1300,900", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
try {
  if (!cdp) cdp = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json(); break; } catch { await sleep(100); } }
  const sock = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (sock.onopen = r));
  let n = 0;
  const waiting = new Map();
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); sock.send(JSON.stringify({ id, method, params })); });
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    // (left with something unsaved: a check above has said so; the rest goes on)
    if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
    if (m.method === "Fetch.requestPaused") {
      const a = answer(m.params.request.url);
      if (!a) return void send("Fetch.continueRequest", { requestId: m.params.requestId });
      void send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: a.responseCode, responseHeaders: a.responseHeaders, body: a.body.toString("base64") });
    }
  };
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (!r.result || r.result.exceptionDetails) throw new Error(JSON.stringify(r.result?.exceptionDetails ?? r.error ?? r).slice(0, 400)); return r.result.result.value; };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
  const go = async (path) => { asked.length = 0; await ev("window.__old = 1").catch(() => {}); await send("Page.navigate", { url: origin + path }); await sleep(300); return until("!window.__old && document.readyState === 'complete'", 30000); };
  const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ""`);
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Fetch.enable", { patterns: ["https://api.github.com/*", "https://raw.githubusercontent.com/*", "https://data.jsdelivr.com/*", "https://cdn.jsdelivr.net/*", "https://example.org/*", "*://*/api/share/c/*", "*://*/s/abcdefghijkl"].map((urlPattern) => ({ urlPattern, requestStage: "Request" })) });
  // (every refusal by the page's policy, from each page's start: GitHub's hosts are other origins than the page's)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__refused = []; document.addEventListener("securitypolicyviolation", (e) => window.__refused.push(e.effectiveDirective + " " + e.blockedURI));` });

  // ---- the policy: a /gh/ page's fetches go to GitHub's three hosts and no other site; the /s/ page's are as they were
  const GH_CONNECT = "connect-src 'self' data: blob: ws://127.0.0.1:* ws://localhost:* https://api.github.com https://raw.githubusercontent.com https://data.jsdelivr.com";
  const policyOf = async (path) => (await fetch(origin + path)).headers.get("content-security-policy") ?? "";
  const ghCsp = await policyOf("/gh/o/math-notebooks/tree/main/examples/notebooks"), sCsp = await policyOf("/s/");
  ok(/connect-src [^;]+/.exec(ghCsp)?.[0] === GH_CONNECT, "a /gh/ page's connect-src: GitHub's three hosts, by exact origin", ghCsp);
  ok(/connect-src [^;]+/.exec(sCsp)?.[0] === "connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:*" && ghCsp.replace(/connect-src [^;]+/, "") === sCsp.replace(/connect-src [^;]+/, ""), "the /s/ page's policy unchanged, and the /gh/ page's otherwise the same", sCsp);

  // ---- a folder
  ok(await go("/gh/o/math-notebooks/tree/main/examples/notebooks"), "a folder's /gh/ page opens (the /s/ page)");
  ok(await until(`document.querySelectorAll("#files li").length >= 5 && !document.querySelector("#readme").hidden`), "its list and its README");
  ok(await text("#title") === "o/math-notebooks / examples/notebooks", "titled by the repository and the folder", await text("#title"));
  const meta = await ev(`document.querySelector("#meta").innerText`);
  ok(/^From github\.com\/o\/math-notebooks\nmain at 0123456\nCopy badge$/.test(meta), "the banner: where it's from, the ref and its commit, and Copy badge", meta);
  ok(await ev(`document.querySelector("#meta a").href`) === `https://github.com/o/math-notebooks/tree/${C}/examples/notebooks`, "the banner links to the folder on GitHub, at the commit");
  const items = await ev(`[...document.querySelectorAll("#files li")].map((l) => l.firstElementChild.textContent)`);
  ok(JSON.stringify(items) === JSON.stringify(["../", "data/", "NOTES.txt", "README.md", "count-zeros.ipynb", "plot.png", "zeta_zeros_1000.txt"]), "the folder's files, a link up, no download links (GitHub's own are a click away)", items);
  // (a text cell and the README each stay in their own box: something larger than it is cut at its edges, and a picture at its side counts in its height)
  const inBox = (sel) => ev(`(() => { const box = document.querySelector(${JSON.stringify(sel)}); if (!box) return null; const c = getComputedStyle(box), out = { overflow: c.overflow, contain: c.contain };
    const put = (css) => { const d = box.appendChild(document.createElement("div")); d.style.cssText = css; return d; };
    const large = put("position:absolute;width:3000px;height:3000px"); box.scrollIntoView({ block: "center" }); const r = box.getBoundingClientRect(), at = (x, y) => large.contains(document.elementFromPoint(x, y)), x = r.left + r.width / 2;
    out.cut = !at(x, r.bottom + 6) && !at(r.right + 6, r.bottom - 6); large.remove();
    const side = put("float:right;width:40px;height:300px"); out.side = side.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1; side.remove(); return out; })()`);
  const boxed = (o) => !!o && o.cut && o.side && o.contain === "paint" && o.overflow === "auto hidden";
  const readmeBox = await inBox("#readme");
  ok(boxed(readmeBox), "the README stays in its own box, a picture at its side in it", readmeBox);
  const links = await ev(`[...document.querySelectorAll("#readme a")].map((a) => a.getAttribute("href"))`);
  ok(links.includes("/gh/o/math-notebooks/blob/main/examples/notebooks/01-primes-as-atoms.ipynb") && links.includes("/gh/o/math-notebooks/blob/main/examples/notebooks/NOTES.txt") && links.includes("https://sagebrush.space"), "the README's relative links go to /gh/ pages at the same ref; its absolute ones stay", links.slice(0, 3));
  // (the README's pictures, a relative one and another site's: none fetched on opening the folder, each a button that
  // loads it when clicked, as an imported document's pictures are)
  await sleep(1500);
  const pics = await ev(`[...document.querySelectorAll("#readme button.remote-picture")].map((b) => [b.dataset.loadSrc, b.textContent])`);
  ok(pics.length === 2 && pics[0][0] === `https://raw.githubusercontent.com/o/math-notebooks/${C}/examples/notebooks/plot.png` && pics[1][0] === "https://example.org/remote.png" && !(await ev(`!!document.querySelector("#readme img")`)), "the README's pictures are buttons, the relative one by its raw URL at the commit", pics);
  ok(!asked.some((a) => a.startsWith("example.org") || a.endsWith("/plot.png")), "opening the folder fetched no picture", asked);
  await ev(`document.querySelector("#readme button.remote-picture").click(), 1`);
  ok(await until(`!!document.querySelector("#readme img")`) && (await sleep(500), asked.includes(`raw.githubusercontent.com/o/math-notebooks/${C}/examples/notebooks/plot.png`)) && !asked.some((a) => a.startsWith("example.org")), "a click loads that picture, and only it", asked);
  ok(JSON.stringify(await ev("window.__refused")) === "[]", "the folder, its README and a picture: nothing the policy refused (GitHub's hosts allowed)", await ev("window.__refused"));
  const refused = await ev(`new Promise((r) => { document.addEventListener("securitypolicyviolation", (e) => r(e.effectiveDirective + " " + e.blockedURI), { once: true }); fetch("https://cdn.jsdelivr.net/gh/o/math-notebooks@main/NOTES.txt").catch(() => {}); setTimeout(() => r(null), 5000); })`);
  ok(refused === "connect-src https://cdn.jsdelivr.net/gh/o/math-notebooks@main/NOTES.txt" && !asked.some((a) => a.startsWith("cdn.jsdelivr.net")), "a fetch to another site is refused by the policy, never sent", { refused, asked });
  ok(asked.filter((a) => a.startsWith("api.github.com")).join() === `api.github.com/repos/o/math-notebooks/commits/main,api.github.com/repos/o/math-notebooks/git/trees/${C}` && asked.includes("raw.githubusercontent.com/o/math-notebooks/" + C + "/examples/notebooks/README.md"), "two calls on GitHub's API; the README from raw, at the commit", asked);

  // ---- a folder's README is its own: none for a folder without one, and its own where another folder's path is as long
  //  (each folder is a page of its own, so nothing of the folder before it carries over)
  ok(await go("/gh/o/math-notebooks/tree/main/examples/noreadme1") && await until(`[...document.querySelectorAll("#files li")].some((l) => l.textContent.includes("a.txt"))`), "a folder with no README: its list");
  await sleep(1500);
  // (and none asked for: no README fetched for this page, so none can be drawn late either)
  const readmeAsked = () => asked.filter((a) => /^raw\.githubusercontent\.com\/.*\/readme\.md$/i.test(a));
  ok(await ev(`document.querySelector("#readme").hidden && document.querySelector("#readme").textContent === ""`) && readmeAsked().length === 0, "…and no README shown, not another folder's, nor fetched", { shown: await text("#readme"), asked: readmeAsked() });
  ok(await go("/gh/o/math-notebooks/tree/main/examples/zeta-only") && await until(`!document.querySelector("#readme").hidden`), "a folder with its own README, after another as long");
  ok((await text("#readme")).includes("Zeta's own README") && !(await text("#readme")).includes("companion-notebook"), "…shows its own", await text("#readme"));
  ok(await go("/gh/o/math-notebooks/tree/main/examples/notebooks") && await until(`!document.querySelector("#readme").hidden`) && (await text("#readme")).includes("companion-notebook"), "(examples/notebooks still shows its own)");
  await ev(`[...document.querySelectorAll("#files a")].find((a) => a.textContent === "../").click(), 1`);
  ok(await until(`location.pathname === "/gh/o/math-notebooks/tree/main/examples" && document.querySelectorAll("#files li").length > 0`), "(its ../ link: up to examples)");
  asked.length = 0;
  await ev(`[...document.querySelectorAll("#files a")].find((a) => a.textContent === "noreadme1/").click(), 1`);
  ok(await until(`location.pathname.endsWith("/examples/noreadme1") && [...document.querySelectorAll("#files li")].some((l) => l.textContent.includes("a.txt"))`), "(then into noreadme1/, by its link)");
  await sleep(1500);
  ok(await ev(`document.querySelector("#readme").hidden && document.querySelector("#readme").textContent === ""`) && readmeAsked().length === 0, "from a folder with a README to one without, by its links: no README shown, nor fetched", { shown: await text("#readme"), asked: readmeAsked() });

  // ---- a notebook opened from the folder's list: brought into view (its bar at the window's top), focus on its name;
  // in a short window, where it opens below the list and the README
  await send("Emulation.setDeviceMetricsOverride", { width: 1300, height: 420, deviceScaleFactor: 1, mobile: false });
  ok(await go("/gh/o/math-notebooks/tree/main/examples/notebooks") && await until(`!document.querySelector("#readme").hidden`), "the folder again, in a window 420 pixels tall");
  ok(await ev(`window.scrollY === 0 && document.querySelector("#nbbar").hidden`), "at the top, no notebook open");
  await ev(`[...document.querySelectorAll("#files button.link")].find((b) => b.textContent === "count-zeros.ipynb").click(), 1`);
  ok(await until(`!document.querySelector("#nb").hidden && document.querySelector("#nbname").textContent === "examples/notebooks/count-zeros.ipynb"`, 60000), "a click on count-zeros.ipynb in the list opens it");
  const at = await ev(`({ top: document.querySelector("#nbbar").getBoundingClientRect().top, y: window.scrollY, h: innerHeight, focus: document.activeElement?.id })`);
  ok(at.y > 0 && at.top >= 0 && at.top < 2, "…scrolled to it: the top of the notebook at the top of the window", at);
  ok(at.focus === "nbname", "…and focus on the notebook's name (for a keyboard and a screen reader)", at);
  await send("Emulation.clearDeviceMetricsOverride");

  // ---- a notebook: nothing runs until Run; Run all reads the data file beside it
  ok(await go("/gh/o/math-notebooks/blob/main/examples/notebooks/count-zeros.ipynb"), "a notebook's /gh/ page");
  ok(await until(`!document.querySelector("#nb").hidden`, 60000), "the notebook opens");
  ok(/^Nothing has run yet/.test(await text("#status")) && (await ev(`window.shared.nb.snapshot().cells.filter((c) => !c.type).every((c) => c.n == null)`)), "nothing has run", await text("#status"));
  ok(await ev(`document.querySelector("#files").hidden && document.querySelector("#filestoggle").textContent === "examples/notebooks · 5 files ▸"`), "its folder's list folded into one line", await text("#filestoggle"));
  await ev(`document.querySelector("#filestoggle").click(), 1`);
  ok(await ev(`!document.querySelector("#files").hidden && document.querySelector("#filestoggle").textContent.endsWith("▾") && document.querySelector("#filestoggle").getAttribute("aria-expanded") === "true"`), "…which opens");
  const outText = `(window.shared.nb.snapshot().cells.filter((c) => !c.type)[0].outputs ?? []).map((o) => o.text ?? o.data?.["text/plain"] ?? o.evalue ?? "").join("")`;
  await ev(`document.querySelector("#runall").click(), 1`);
  ok(await until(`/1000 numbers of the Riemann spectrum, up to 1419\\.422480946/.test(${outText})`, 180000), "Run all reads zeta_zeros_1000.txt from the notebook's own folder, through the mount", await ev(outText).catch(() => null));
  ok(asked.includes(`raw.githubusercontent.com/o/math-notebooks/${C}/examples/notebooks/zeta_zeros_1000.txt`), "…from raw, at the commit");
  ok(JSON.stringify(await ev("window.__refused")) === "[]", "…and nothing the policy refused", await ev("window.__refused"));

  // ---- the first edit makes the reader's copy
  await ev(`(() => { const ta = document.querySelector('#nb .cell:not(.md) textarea') ?? [...document.querySelectorAll('#nb textarea')].pop(); ta.value += "\\nprint('mine')"; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  ok(await until(`/kept in this browser at \\/GitHub\\/o\\/math-notebooks\\/examples\\/notebooks\\/count-zeros\\.ipynb/.test(document.querySelector("#copyline").textContent)`, 60000), "the first edit: the copy, at /GitHub/o/math-notebooks/examples/notebooks/count-zeros.ipynb", await text("#copyline"));
  ok(/Back to GitHub's version/.test(await text("#copyline")), "…with \"Back to GitHub's version\"");
  const copied = await ev(`(async () => { const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace(); return (await ws.list("/GitHub/o/math-notebooks/examples/notebooks")).map((e) => e.path).sort(); })()`);
  ok(JSON.stringify(copied) === JSON.stringify(["/GitHub/o/math-notebooks/examples/notebooks/NOTES.txt", "/GitHub/o/math-notebooks/examples/notebooks/README.md", "/GitHub/o/math-notebooks/examples/notebooks/count-zeros.ipynb", "/GitHub/o/math-notebooks/examples/notebooks/data", "/GitHub/o/math-notebooks/examples/notebooks/plot.png", "/GitHub/o/math-notebooks/examples/notebooks/zeta_zeros_1000.txt"]), "…with the files of its folder beside it (not the repository's other files)", copied);
  const below = await ev(`(async () => { const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace(); const d = (await ws.list("/GitHub/o/math-notebooks/examples/notebooks/data")).map((e) => e.path); const p = (await ws.list("/GitHub/o/math-notebooks/examples/notebooks/data/pad")).map((e) => e.path); return { d, p }; })()`);
  ok(below.d.includes("/GitHub/o/math-notebooks/examples/notebooks/data/x.csv") && below.p.length === 15, "…and its subfolders' files, the folder's own first, up to the copy's 20 files: data/x.csv and 15 of data/pad's 19", below);
  ok(/^4 files of its folder stayed on GitHub \(over the copy's limit of 20 files or 10 MB\): data\/pad\/p16\.txt, data\/pad\/p17\.txt, data\/pad\/p18\.txt, data\/pad\/p19\.txt\.$/.test(await until(`!!document.querySelector("#copyline .left")`) && await text("#copyline .left")), "the 4 over the cap are named in the copy's line, each with its path below the notebook's folder", await text("#copyline"));

  // ---- bytes that aren't the listed ones can't be read
  tamper = true;
  ok(await go("/gh/o/math-notebooks/blob/main/examples/notebooks/count-zeros.ipynb?original"), "(again, the file now served with other bytes)");
  await until(`!document.querySelector("#nb").hidden`, 60000);
  // (the reader's copy opens now: back to GitHub's version, whose bytes come from raw)
  await ev(`[...document.querySelectorAll("#copyline button")].find((b) => /GitHub's version/.test(b.textContent))?.click(), 1`);
  await until(`/Nothing has run yet/.test(document.querySelector("#status").textContent)`, 30000);
  await ev(`document.querySelector("#runall").click(), 1`);
  ok(await until(`/EIO|Errno 5/.test(${outText}) && /git blob id/.test(${outText})`, 180000), "a file whose bytes aren't its listing's: EIO, \"wrong git blob id\"", await ev(outText).catch(() => null));
  tamper = false;

  // ---- a notebook on a phone: the bar one line, results first, long code behind one line; nothing saved is "stale"
  await send("Emulation.setDeviceMetricsOverride", { width: 402, height: 760, deviceScaleFactor: 1, mobile: true });
  ok(await go("/gh/o/math-notebooks/blob/main/examples/phone/a-long-name-for-a-notebook-read-on-a-phone.ipynb") && await until(`!document.querySelector("#nb").hidden && document.querySelectorAll("#nb .cell").length === 3`, 60000), "a notebook on a screen 402 wide");
  const shownIn = (sel) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((b) => b.offsetParent).map((b) => b.textContent)`);
  const bar = await ev(`(() => { const b = document.querySelector("#nbbar"), n = document.querySelector("#nbname"), r = document.createRange(); r.selectNodeContents(n); return { h: b.offsetHeight, name: n.offsetHeight, w: n.offsetWidth, title: n.title, page: document.documentElement.scrollWidth }; })()`);
  ok(bar.h <= 56 && bar.name <= 24 && bar.w > 150 && bar.title === "examples/phone/a-long-name-for-a-notebook-read-on-a-phone.ipynb" && bar.page <= 402, "the bar is one line: the file's name shortened, all of it in its title", bar);
  const above = () => ev(`["#title", "#filestoggle", "#meta", "#files", "#status"].filter((q) => document.querySelector(q)?.offsetParent).map((q) => q + " " + document.querySelector(q).innerText.split(String.fromCharCode(10)).join(" | "))`);
  ok(JSON.stringify(await above()) === JSON.stringify(["#filestoggle o/math-notebooks · 1 file ▸", "#status Run all runs this in your browser. Your changes stay in your own copy."]) && await ev(`document.querySelector("#nbbar").getBoundingClientRect().top < 100`), "above the notebook: one line saying where it's from, the bar, one short sentence", await above());
  await ev(`document.querySelector("#filestoggle").click(), 1`);
  ok(/#meta From github\.com\/o\/math-notebooks.*main at 0123456.*Copy badge/.test((await above()).join("; ")) && (await above()).some((x) => x.startsWith("#files ")), "…which opens to the branch, the commit, the badge and the files", await above());
  await ev(`document.querySelector("#filestoggle").click(), 1`);
  ok(JSON.stringify(await shownIn("#nbbar button")) === JSON.stringify(["▶ Run all", "…"]), "…with one main button, and the rest behind \"…\"", await shownIn("#nbbar button"));
  await ev(`document.querySelector("#nbmoreb").click(), 1`);
  const menu = await ev(`(() => { const m = document.querySelector("#nbmore").getBoundingClientRect(); return { in: m.left >= 0 && m.right <= innerWidth, focus: document.activeElement?.id, open: document.querySelector("#nbmoreb").getAttribute("aria-expanded") }; })()`);
  ok(JSON.stringify(await shownIn("#nbmore button")) === JSON.stringify(["Download .ipynb", "Edit cells", "Copy to my workspace"]) && menu.in && menu.focus === "download" && menu.open === "true", "\"…\" opens them as a menu, the focus in it", { menu, b: await shownIn("#nbmore button") });
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok(await ev(`!document.querySelector("#nbmore").offsetParent && document.activeElement.id === "nbmoreb"`), "…and Escape closes it");
  const marks = () => ev(`({ stale: document.querySelectorAll("#nb .stale").length, word: /stale/.test(document.querySelector("#nb").innerText), faded: [...document.querySelectorAll("#nb .out, #nb .n")].filter((x) => getComputedStyle(x).opacity !== "1").length })`);
  const none = JSON.stringify({ stale: 0, word: false, faded: 0 });
  ok(JSON.stringify(await marks()) === none, "the results saved with the code aren't faded, nor called stale", await marks());
  const folds = () => ev(`[...document.querySelectorAll("#nb .cell")].map((c) => { const y = (q) => { const e = c.querySelector(q); return e?.offsetParent ? Math.round(e.getBoundingClientRect().top) : null; }; return { out: y(".out"), code: y(".ed"), line: c.querySelector(".codefold")?.offsetParent ? c.querySelector(".codefold").textContent : null, at: y(".codefold") }; })`);
  let f = await folds();
  ok(f[0].line === "Show the code (24 lines)" && f[0].code === null && f[0].out < f[0].at, "a cell with 24 lines of code: its result first, then \"Show the code (24 lines)\"", f[0]);
  ok(f[1].line === null && f[1].code !== null && f[1].code < f[1].out && f[2].line === "Show the code (9 lines)" && f[2].code === null, "short code stays as it is; long code that shows nothing is its line", f);
  await ev(`document.querySelector("#nb .codefold").click(), 1`);
  f = await folds();
  const whole = await ev(`(() => { const t = document.querySelector("#nb .cell textarea"); return { h: t.offsetHeight, need: t.scrollHeight, n: t.value.split("\\n").length }; })()`);
  ok(f[0].line === "Hide the code" && f[0].code !== null && whole.n === 24 && whole.h >= whole.need && whole.h > 24 * 15, "opened, all of it is there", { f: f[0], whole });
  ok(await ev(`window.shared.nb.snapshot().cells[0].code.split("\\n").length === 24 && !/codefold|longcode/.test(JSON.stringify(window.shared.nb.snapshot())) && document.querySelector("#copyline").hidden`), "the notebook itself is as it was, and no copy was made");
  await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
  f = await folds();
  ok(f.every((x) => x.line === null && x.code !== null) && f[0].code < f[0].out && JSON.stringify(await shownIn("#nbbar button")) === JSON.stringify(["▶ Run all", "■ Stop", "Download .ipynb", "Copy to my workspace"]), "on a wide screen all the code is there, above its results, and all the bar's buttons", { f, b: await shownIn("#nbbar button") });
  await send("Emulation.setDeviceMetricsOverride", { width: 402, height: 760, deviceScaleFactor: 1, mobile: true });
  // (a cell has the whole width, its count and Run in the line under its result, over nothing)
  const box = (q, i = 0) => `(() => { const e = document.querySelectorAll("#nb .cell")[${i}]?.querySelector(${JSON.stringify(q)}); if (!e?.offsetParent || getComputedStyle(e).visibility !== "visible") return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; })()`;
  const parts = await ev(`({ out: ${box(".out", 1)}, ed: ${box(".ed", 1)}, n: ${box(".n", 1)}, run: ${box(".runb", 1)}, time: ${box(".time", 1)} })`);
  ok(parts.ed && parts.ed.l < 24 && parts.ed.r > 402 - 24 && parts.n.t >= parts.out.b - 1 && parts.run.t >= parts.out.b - 1 && parts.n.r <= parts.run.l && parts.run.r <= 402, "a cell has the page's width, its count and Run on the line under its result", parts);
  // (what edits cells: nothing of it till it is asked for, though a cell is chosen; then in lines of its own)
  const editing = () => ev(`[...document.querySelectorAll("#nb .head, #nb .adder, #nb .addend")].filter((e) => e.offsetParent && getComputedStyle(e).visibility === "visible").map((e) => e.className).sort().join()`);
  const choose = (i) => ev(`(() => { const o = document.querySelectorAll("#nb .cell")[${i}]; o.scrollIntoView({ block: "center" }); const b = (o.querySelector(".ed").offsetParent ? o.querySelector(".ed") : o.querySelector(".out")).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + Math.min(10, b.height / 2) }; })()`).then(async (at) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 }); await sleep(150); });
  await choose(1);
  ok(await ev(`document.querySelectorAll("#nb .cell")[1].classList.contains("active")`) && (await editing()) === "", "a cell touched: nothing that edits cells is shown", await editing());
  await ev(`(document.querySelector("#nbmoreb").click(), [...document.querySelectorAll("#nbmore button")].find((b) => b.textContent === "Edit cells").click()), 1`);
  await choose(1);
  const tools = await ev(`({ all: ${box(".body", 1)}, head: ${box(".head", 1)}, add: ${box(".adder", 1)}, next: (() => { const b = document.querySelectorAll("#nb .cell")[2].getBoundingClientRect(); return { t: b.top }; })() })`);
  ok((await editing()) === "addend,adder,adder,head,head,head" && tools.head.t >= tools.all.b - 1 && tools.add.t >= tools.head.b - 1 && tools.next.t >= tools.add.b - 1, "after \"Edit cells\": each cell's controls, then + Code and + Text, each in a line of its own under the cell", { tools, shown: await editing() });
  // (one touch on a cell's text puts the cursor there, another cell chosen before: nothing moves away from the finger)
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const touched = [];
  for (const part of [0.1, 0.5, 0.9]) {
    await choose(0);
    const at = await ev(`(() => { const t = document.querySelectorAll("#nb .cell")[1].querySelector("textarea"); t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return { x: b.left + b.width * ${part}, y: b.top + 12, top: b.top }; })()`);
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
    await sleep(60);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(400);
    touched.push(await ev(`(() => { const t = document.querySelectorAll("#nb .cell")[1].querySelector("textarea"); return document.activeElement === t && Math.abs(t.getBoundingClientRect().top - ${at.top}) < 2; })()`));
  }
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  ok(touched.every((x) => x === true), "…and one touch at the left, the middle or the right of a cell's text puts the cursor in it", touched);
  await ev(`(document.querySelector("#nbmoreb").click(), [...document.querySelectorAll("#nbmore button")].find((b) => b.textContent === "Done editing cells").click()), 1`);
  ok((await editing()) === "", "…till \"Done editing cells\"", await editing());
  // (its code is there to change and run all the same: only adding, moving and deleting cells wait for "Edit cells")
  await choose(1);
  const typed = await ev(`(() => { const t = document.querySelectorAll("#nb .cell textarea")[1]; t.setSelectionRange(t.value.length, t.value.length); return document.activeElement === t; })()`);
  await send("Input.insertText", { text: "; print(6 * 7)" });
  const go1 = await ev(`(() => { const b = document.querySelectorAll("#nb .cell")[1].querySelector(".runb"); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...go1, button: "left", clickCount: 1 });
  ok(typed && await until(`/ran short\\n42/.test(document.querySelectorAll("#nb .cell .out")[1].textContent)`, 120000) && (await editing()) === "", "without it a cell's code can be changed and run", { typed, out: await ev(`document.querySelectorAll("#nb .cell .out")[1].textContent`) });
  await ev(`(() => { const t = document.querySelectorAll("#nb .cell textarea")[1]; t.value = "print('ran short')"; t.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
  await ev(`document.querySelectorAll("#nb .cell")[1].querySelector(".runb").click(), 1`);
  await until(`document.querySelectorAll("#nb .cell .out")[1].textContent.trim() === "ran short"`, 30000);
  // (a wide page shows a cell's controls at its top: under the bar, when the cell's top is there)
  await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 420, deviceScaleFactor: 1, mobile: false });
  await choose(0);
  await ev(`(window.scrollBy(0, document.querySelector("#nb .cell .head").getBoundingClientRect().top - document.querySelector("#nbbar").getBoundingClientRect().top - 6), 1)`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 500, y: 100 });
  await sleep(150);
  const covered = await ev(`(() => { const bar = document.querySelector("#nbbar"), c = document.querySelector("#nb .cell"), h = c.querySelector(".head"); const b = h.getBoundingClientRect(), s = bar.getBoundingClientRect(), at = [...bar.querySelectorAll("button")].filter((x) => x.offsetParent); return { over: b.top < s.bottom && b.bottom > s.top && getComputedStyle(h).visibility === "visible", head: [b.top, b.bottom], bar: [s.top, s.bottom], free: at.every((x) => { const r = x.getBoundingClientRect(); return [r.left + 3, (r.left + r.right) / 2, r.right - 3].every((px) => bar.contains(document.elementFromPoint(px, (r.top + r.bottom) / 2))); }) }; })()`);
  ok(covered.over && covered.free, "on a wide page a cell's controls go under the bar, never over its buttons", covered);
  await send("Emulation.setDeviceMetricsOverride", { width: 402, height: 760, deviceScaleFactor: 1, mobile: true });
  // (all of it can be read, light and dark: the least contrast of the text shown, over what is behind it)
  await ev(`(document.querySelector("#nb").classList.add("editing"), [...document.querySelectorAll("#nb .codefold")].filter((b) => b.textContent.startsWith("Show")).forEach((b) => b.click())), 1`);
  for (const scheme of ["light", "dark"]) {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    await sleep(300);
    const least = await ev(`(() => {
      const rgb = (c) => { const m = c.match(/[0-9.]+/g).map(Number); return { c: m.slice(0, 3), a: m[3] ?? 1 }; };
      const lum = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const behind = (e) => { for (; e; e = e.parentElement) { const b = rgb(getComputedStyle(e).backgroundColor); if (b.a === 1) return b.c; } return [255, 255, 255]; };
      const all = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode()); ) { const e = t.parentElement; if (!t.data.trim() || !e.offsetParent || !e.closest("#nb, #nbbar, #status, #filestoggle") || e.closest("textarea, option") || getComputedStyle(e).visibility !== "visible") continue; const [a, b] = [lum(rgb(getComputedStyle(e).color).c), lum(behind(e))].sort((x, y) => y - x); all.push([Math.round(100 * (a + 0.05) / (b + 0.05)) / 100, t.data.trim().slice(0, 20), e.className || e.id || e.tagName]); }
      all.sort((x, y) => x[0] - y[0]); return { n: all.length, code: all.filter((x) => x[2].length <= 3).length, low: all.slice(0, 4), dark: lum(behind(document.querySelector("#nb .ed"))) < 0.2 };
    })()`);
    ok(least.n > 60 && least.low[0][0] >= 4.5 && least.dark === (scheme === "dark"), `${scheme}: the code, the results and the buttons can be read (contrast 4.5 and more)`, least);
  }
  await send("Emulation.setEmulatedMedia", { features: [] });
  await ev(`document.querySelector("#nb").classList.remove("editing"), 1`);
  // (only a change of the code makes a result stale; the code as it was again, it isn't)
  const type = (text) => ev(`(() => { const t = document.querySelectorAll("#nb .cell textarea")[1]; t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return [...document.querySelectorAll("#nb .cell")].map((c) => c.classList.contains("stale")); })()`);
  ok(JSON.stringify(await type("print('other')")) === "[false,true,false]" && (await marks()).word, "a change of a cell's code: its result alone is stale", await marks());
  ok(JSON.stringify(await type("print('ran short')")) === "[false,false,false]" && JSON.stringify(await marks()) === none, "…and not once the code is as it was", await marks());
  // (Stop is the main button while cells run)
  await type("import time; time.sleep(3); print('ran short')");
  await ev(`(document.querySelector("#runall").focus(), document.querySelector("#runall").click()), 1`);
  ok(await until(`document.querySelector("#stop").offsetParent && !document.querySelector("#runall").offsetParent`) && await ev(`document.activeElement.id`) === "stop", "while cells run, the main button is Stop", await shownIn("#nbbar button"));
  ok(await until(`/ran long/.test(document.querySelector("#nb").innerText) && /ran short/.test(document.querySelectorAll("#nb .cell .out")[1].textContent) && document.querySelector("#runall").offsetParent && !document.querySelector("#stop").offsetParent`, 180000), "…and Run all again after it");
  ok(JSON.stringify(await marks()) === none, "…its results fresh", await marks());
  // (another interpreter: what the last one showed is still this code's)
  await ev(`window.shared.nb.restart(), 1`);
  await sleep(500);
  ok(JSON.stringify(await marks()) === none, "an interpreter started again leaves the results as they are", await marks());

  // (turned from wide to upright: as if opened so, and back)
  const PHONE = "/gh/o/math-notebooks/blob/main/examples/phone/a-long-name-for-a-notebook-read-on-a-phone.ipynb", shapeNow = () => ev(`["#title", "#meta", "#filestoggle", "#files"].filter((q) => document.querySelector(q)?.offsetParent).map((q) => q + " " + Math.round(document.querySelector(q).getBoundingClientRect().top) + (q === "#filestoggle" ? " " + document.querySelector(q).textContent : "")).join("; ")`);
  const sizeTo = async (width, height) => { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true }); await sleep(300); await ev(`window.scrollTo(0, 0), 1`); return shapeNow(); };
  await sizeTo(390, 850); await go(PHONE); await until(`!document.querySelector("#nbbar").hidden`); await sleep(300);
  const narrow = await shapeNow();
  await sizeTo(850, 390); await go(PHONE); await until(`!document.querySelector("#nbbar").hidden`); await sleep(300);
  const wideNow = await shapeNow(), turned = await sizeTo(390, 850), again = await sizeTo(850, 390);
  ok(/^#filestoggle \d+ o\/math-notebooks/.test(narrow) && turned === narrow && /^#title .*#meta .*#filestoggle/.test(wideNow) && again === wideNow, "a phone turned: the lines above the notebook are as if it had been opened so", { narrow, turned, wideNow, again });

  const listNow = async () => { await until(`document.querySelectorAll("#files li").length === 4`); return ev(`({ files: !!document.querySelector("#files").offsetParent, line: document.querySelector("#filestoggle").offsetParent ? document.querySelector("#filestoggle").textContent : null })`); };
  const lists = [];
  for (const [w, h] of [[390, 850], [850, 390]]) { await sizeTo(w, h); await go("/s/abcdefghijkl"); lists.push(await listNow()); await sizeTo(h, w); lists.push(await listNow()); }
  const FOLDED = { files: false, line: "4 files \u25b8" }, OPEN = { files: true, line: null };
  ok(JSON.stringify(lists) === JSON.stringify([FOLDED, OPEN, OPEN, FOLDED]), "a shared collection's list: one line upright, open when wide, also once the phone is turned", lists);

  // ---- a reader's changes on a phone
  await sizeTo(390, 800);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const FOUR = "/gh/o/math-notebooks/blob/main/examples/changed/four.ipynb", four = async () => (await go(FOUR)) && (await until(`!document.querySelector("#nb").hidden && document.querySelectorAll("#nb .cell").length >= 4`, 60000)) && (await sleep(300), true);
  const key = (k, code, vk, modifiers = 0) => send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers });
  const code = () => ev(`[...document.querySelectorAll("#nb .cell")].map((c) => c.querySelector(".ed textarea").value)`), stale = () => ev(`[...document.querySelectorAll("#nb .cell")].map((c) => c.classList.contains("stale") ? 1 : 0).join("")`);
  const caret = (i, n) => ev(`(() => { const t = document.querySelectorAll("#nb .cell")[${i}].querySelector(".ed textarea"); t.focus(); t.setSelectionRange(${n}, ${n}); return 1; })()`);
  ok(await four() && (await stale()) === "0000", "a notebook with its results: none is stale", await stale());
  await caret(0, 8); await key("ArrowDown", "ArrowDown", 40); await send("Input.insertText", { text: "#" });
  const down = await code();
  ok(down[0] === "print(1)" && down[1].startsWith("#y0 = 0"), "the arrow key from the cell above goes into folded code, shown first", down.slice(0, 2));
  const cellBox = await inBox("#nb .cell.markdown .mdout");
  ok(boxed(cellBox), "a text cell stays in its own box, a picture at its side in it", cellBox);
  // (Markdown being written: all of its line can be touched)
  await ev(`(() => { const c = document.querySelectorAll("#nb .cell")[2]; c.scrollIntoView({ block: "center" }); c.querySelector(".mdout").focus(); return 1; })()`);
  await key("Enter", "Enter", 13);
  const writing = `(document.activeElement.closest(".cell") === document.querySelectorAll("#nb .cell")[2] && /TEXTAREA|DIV/.test(document.activeElement.tagName) && !document.querySelectorAll("#nb .cell")[2].classList.contains("rendered"))`;
  await until(writing); await sleep(300);
  const spot = await ev(`(() => { const e = document.activeElement.getBoundingClientRect(); return { x: e.right - 20, y: e.top + Math.min(e.height - 4, 14) }; })()`);
  for (const [type, touchPoints] of [["touchStart", [spot]], ["touchEnd", []]]) { await send("Input.dispatchTouchEvent", { type, touchPoints }); await sleep(60); }
  await sleep(400);
  ok(await ev(writing) && await ev(`(() => { const r = document.querySelectorAll("#nb .cell")[2].querySelector(".runb"), b = r.getBoundingClientRect(); return !r.offsetParent || b.top >= ${spot.y}; })()`), "a touch at the right of Markdown being written stays in it: Show is under it", { spot, at: await ev(`document.activeElement.outerHTML.slice(0, 120)`) });
  // (its code split, or changed and the page loaded again: the result kept is the old code's, and says so)
  await ev(`document.querySelectorAll("#nb .cell")[2].querySelector(".runb").click(), 1`);
  await until(`document.querySelectorAll("#nb .cell")[2].classList.contains("rendered")`, 5000);
  await caret(3, 5); await sleep(300); await key(";", "Semicolon", 186, 2);
  await until(`document.querySelectorAll("#nb .cell").length === 5`, 5000);
  ok((await stale()) === "00010" && (await code())[3] === "a = 1", "a cell split: the result it keeps is stale", [await stale(), await code(), await ev(`document.activeElement.outerHTML.slice(0, 80)`)]);
  const saved = async (want) => { for (const end = Date.now() + 20000; Date.now() < end; await sleep(200)) if ((await ev(`document.querySelector("#copyline").dataset.copy && !window.shared.nb ? 0 : document.querySelector("#copyline").dataset.copy ? 1 : 0`)) && (await ev(`window.shared.nb.saved().then(() => 1, () => 0)`)) && JSON.stringify(await code()).includes(want)) return true; return false; };
  await caret(0, 7); await send("Input.insertText", { text: "+1" });
  ok((await stale()) === "10010" && await saved("print(1+1)"), "a cell's code changed: its result is stale, and the copy is saved", await stale());
  await four();
  ok((await code())[0] === "print(1+1)" && (await stale()) === "10010" && await ev(`document.querySelector("#nb .cell .time").title`) === "The code was changed since: run the cell to update it", "the copy opened again: the results of code since changed are still stale", [await stale(), await code()]);
  await caret(0, 9);
  for (let i = 0; i < 2; i++) await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  ok((await code())[0] === "print(1)" && (await stale()) === "00010" && await saved('"print(1)"'), "the code as it was: not stale any more", [await stale(), await code()]);
  await ev(`document.querySelectorAll("#nb .cell")[3].querySelector(".runb").click(), 1`);
  await until(`!document.querySelectorAll("#nb .cell")[3].matches(".running, .queued, .stale")`, 120000); await sleep(1500); await saved("print(1)");
  await four();
  ok((await stale()) === "00000", "…nor when opened again, nor one run since", await stale());
  // (left just as the change is saved: from the copy's own write on, nothing more is kept)
  await ev(`(() => { const set = Storage.prototype.setItem; window.wrote = 0; for (const m of ["put", "add"]) { const f = IDBObjectStore.prototype[m]; IDBObjectStore.prototype[m] = function (...a) { if (!window.wrote++) Storage.prototype.setItem = () => {}; return f.apply(this, a); }; } return !!set; })()`);
  await caret(0, 7); await send("Input.insertText", { text: "+2" });
  const gone = await saved("print(1+2)") && await ev(`window.wrote > 0`);
  await four();
  ok(gone && (await code())[0] === "print(1+2)" && (await stale()) === "10000", "left as the change is being saved: its old result is still stale when it's opened again", [gone, await stale(), await code()]);
  await caret(0, 9);
  for (let i = 0; i < 2; i++) await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await saved('"print(1)"');
  // (changed and run again, and left before the interpreter is there: what it shows is still the old code's)
  const held = await send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(HTMLIFrameElement.prototype, "src", { set() {} });` });
  await four();
  await caret(0, 7); await send("Input.insertText", { text: "+1" }); await key("Enter", "Enter", 13, 2); await sleep(300);
  const waits = await ev(`document.querySelector("#nb .cell").matches(".queued, .running")`) && await saved("print(1+1)");
  await sleep(1500); await saved("print(1+1)");
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: held.identifier }); await four();
  ok(waits && (await code())[0] === "print(1+1)" && (await stale()) === "10000", "run again, and the page loaded again before that run began: its old result is still stale", [waits, await stale(), await code()]);
  ok(!/ranMark|wasOf|"ran"/.test(await ev(`JSON.stringify(window.shared.nb.snapshot())`)), "nothing of it is in the notebook");
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await send("Emulation.clearDeviceMetricsOverride");

  // ---- not found, the limit, and an address that isn't one
  mode = "notfound";
  await go("/gh/o/math-notebooks/blob/main/examples/notebooks/count-zeros.ipynb");
  ok(await until(`/^Not found on GitHub: o\\/math-notebooks at main\\. If the repository is private, Sagebrush can't open it yet\\.$/.test(document.querySelector("#status").textContent)`) && await text("#title") === "This can't be opened from GitHub", "not found, or private: one line, and the title says so", await text("#status"));
  mode = "limited";
  await go("/gh/o/math-notebooks/tree/main/examples/notebooks");
  ok(await until(`/\\(via jsDelivr, may be up to 12 hours old\\)/.test(document.querySelector("#meta").innerText) && document.querySelectorAll("#files li").length >= 5`), "GitHub's limit used up: jsDelivr's listing, and the banner says it may be behind", await ev(`document.querySelector("#meta").innerText`));
  ok(asked.some((a) => a === "data.jsdelivr.com/v1/packages/gh/o/math-notebooks@main") && !asked.some((a) => a.startsWith("api.github.com/repos/o/math-notebooks/git/trees")), "…one call refused, then jsDelivr", asked);
  mode = "limitedAll";
  await go("/gh/o/math-notebooks/tree/main/examples/notebooks");
  ok(await until(`/^GitHub's limit for your network is used up until .+\\. Try again then\\.$/.test(document.querySelector("#status").textContent)`), "the limit, and jsDelivr can't list it either: when to try again", await text("#status"));
  mode = "ok";
  await go("/gh/-o/math-notebooks/blob/main/x.ipynb");
  ok(await until(`document.querySelector("#status").textContent === "That isn't a GitHub file or folder address."`) && asked.length === 0, "an address that isn't one: said, and nothing asked of GitHub", await text("#status"));
} catch (e) {
  ok(false, "the test ran: " + (e?.stack ?? e));
} finally {
  try { chrome.kill(); } catch {}
  server.kill();
}
console.log(failures ? `${failures} of ${checks} failed` : `all ${checks} passed`);
process.exit(failures ? 1 : 0);
