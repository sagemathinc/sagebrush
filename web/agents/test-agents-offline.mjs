// ci: web-runner-sync.1 order=65 runner=bun chrome
// The Agents page without a network, in headless Chromium on the built page: opened once, then the server gone, a reload
// shows it, its chats, its files, and a notebook that runs; a whiteboard and the LaTeX editor once each was opened, and
// before that a page that says so. All it is made of is of one build: another build's page, script or worker, all or some
// of them there, never leaves a mix behind, and a newer build whose files can't all be had takes nothing away.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-offline.mjs
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-offline");
const DIST = process.env.SITE ?? join(import.meta.dirname, "..", "dist");
const sha = (b) => createHash("sha256").update(b).digest("hex"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = (p) => readFileSync(join(DIST, p));
const SW = file("sw.js").toString(), part = (n, text = SW) => JSON.parse(new RegExp(`^const ${n} = (.*);$`, "m").exec(text)[1]);
const BUILD = JSON.parse(file("agents/build.json")).build, SCRIPT = `agents/agents-${BUILD}.js`;

// ---- another build of the Agents page: its script under its own name, its page, and the worker that lists them
const build = (n) => {
  const id = sha("build " + n + BUILD).slice(0, 16), script = `agents/agents-${id}.js`, files = new Map();
  files.set(script, Buffer.from(file(SCRIPT).toString().replaceAll(BUILD, id) + `\n// build ${n}\n`));
  files.set("agents/index.html", Buffer.from(file("agents/index.html").toString().replaceAll(BUILD, id)));
  files.set("agents/build.json", Buffer.from(JSON.stringify({ build: id })));
  const digests = part("DIGESTS"), pages = part("PAGES");
  const entry = (p, was) => ({ ...digests[was], size: files.get(p).length, sha256: sha(files.get(p)) });
  digests[script] = entry(script, SCRIPT);
  delete digests[SCRIPT];
  digests["agents/"] = entry("agents/index.html", "agents/");
  pages["agents/"] = pages["agents/"].map((f) => (f === SCRIPT ? script : f));
  const line = (t, name, v) => t.replace(new RegExp(`^const ${name} = .*;$`, "m"), () => `const ${name} = ${JSON.stringify(v)};`);
  files.set("sw.js", Buffer.from(line(line(line(SW, "VERSION", id), "DIGESTS", digests), "PAGES", pages)));
  return { id, script, files };
};
const NEXT = build(2), THIRD = build(3);

// ---- the site: web/dist with its pages' headers, some of its files another build's, some failing
const TYPES = part("TYPES"), PAGE_HEADERS = Object.fromEntries(Object.entries(part("DIGESTS")).filter(([, d]) => d.headers).map(([p, d]) => ["/" + p.replace(/^\.\//, ""), d.headers]));
let other = new Map(), failing = new Set(), server, port = 0;
const start = () => {
  server = Bun.serve({ port, hostname: "127.0.0.1", idleTimeout: 60, fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname), p = path.slice(1) + (path.endsWith("/") ? "index.html" : "");
    if (path.startsWith("/api/")) return Response.json({ error: "not here" }, { status: path === "/api/share/me" ? 401 : 404 });
    if (failing.has(p)) return new Response("busy", { status: 503 });
    const f = join(DIST, p), body = other.get(p) ?? (existsSync(f) && statSync(f).isFile() ? readFileSync(f) : null);
    if (!body) return new Response("not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(body, { headers: { "Cache-Control": "no-cache", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Content-Type": TYPES[extname(p).slice(1)] ?? "application/octet-stream", ...PAGE_HEADERS[path] } });
  } });
  port = server.port;
};
const stop = () => server.stop(true);
start();
const origin = `http://localhost:${port}`;

const B = await browser({});
try {
  const P = await B.tab();
  const seen = async (expr, ms = 15_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const up = `document.readyState === "complete" && !!document.querySelector("#editor .mb") && document.body.classList.contains("ui-next") && !document.body.classList.contains("first")`;
  // (its own way there: a page made by the worker has no message box to wait for)
  const go = async (q = "?ui=next", at = "/agents/") => { await P.ev(`(window.__left = true)`); await P.send("Page.navigate", { url: origin + at + q }); return seen(`!window.__left && ${at === "/agents/" ? up : `document.readyState === "complete"`}`); };
  // (a new notebook's first cell, with nothing in it: the notebook open before may be there still, beside it)
  const cell = `[...document.querySelectorAll(".cell")].find((c) => /^\\[1\\]/.test(c.innerText.trim()) && c.getClientRects().length && c.querySelector("textarea")?.value === "")?.querySelector("textarea")`;
  const run = async (code, want) => {
    await P.ev(`(() => { const t = ${cell}; t.focus(); t.value = ${JSON.stringify(code)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    return seen(`[...document.querySelectorAll(".cell")].some((c) => c.innerText.includes(${JSON.stringify(want)}))`, 30_000);
  };
  const notebook = async () => { await go("?ui=next&home"); await P.ev(`(document.querySelector('#home [data-home="notebook"]').click(), true)`); return seen(`!!${cell}`); };
  const kept = (p) => P.ev(`(async () => { for (const k of await caches.keys()) if (k.startsWith("sagebrush-") && await (await caches.open(k)).match(${JSON.stringify("/" + p)})) return k.slice(10); return ""; })()`);
  const keptBy = async (p, version, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if ((await kept(p).catch(() => "")) === version) return true; return false; };
  const VERSION = part("VERSION"), made = () => P.ev(`window.__sbPageBuild + " " + [...document.scripts].map((s) => s.src).filter((s) => /agents-/.test(s)).map((s) => /agents-(.*)\\.js/.exec(s)[1]).join()`);
  const errors = () => P.errors.splice(0);

  // ---- opened once
  ok(await go(), "the page opens");
  ok(await keptBy("agents/", VERSION), "that one visit is enough: it is kept", await kept("agents/"));
  ok(await notebook() && await run("6 * 7", "42"), "a notebook opens and runs");
  await sleep(1500);
  await go("?ui=next&new");
  await P.ev(`document.querySelector("#editor .mb-block")?.click()`);
  await seen(`!!document.querySelector("#editor textarea")`);
  await P.ev(`(document.querySelector("#editor textarea").focus(), true)`);
  await P.send("Input.insertText", { text: "words of mine" });
  await sleep(1500);
  const all = part("PAGES")["agents/"];
  ok(all.includes(SCRIPT) && (await Promise.all(all.map((f) => kept(f)))).every((v) => v === VERSION), "all of it: its script, its parts and the notebook with it", all);
  const python = part("LAZY").filter((f) => /^lib\/(core|mod-pyjs-pretty|mod-display-budget)\./.test(f));
  ok(python.length === 5 && (await Promise.all(python.map((f) => keptBy(f, VERSION)))).every(Boolean), "…and what every Python cell needs", python);

  // ---- the server gone
  stop();
  errors();
  ok(await go() && (await made()) === `${BUILD} ${BUILD}`, "no server, a reload: the page", await P.ev(`document.title + document.body.innerText.slice(0, 200)`));
  ok(await seen(`[...document.querySelectorAll("#threads .thread")].length > 0`) && await seen(`[...document.querySelectorAll("*")].some((e) => !e.children.length && /^Untitled.*ipynb$/.test(e.textContent) && e.getClientRects().length)`), "its chats and files");
  ok(await seen(`JSON.stringify(localStorage).includes("words of mine")`), "the words not sent yet are kept");
  const h = await P.ev(`fetch("/agents/").then((r) => ({ csp: r.headers.get("content-security-policy"), frame: r.headers.get("x-frame-options"), coep: r.headers.get("cross-origin-embedder-policy") }))`);
  ok(h.csp === PAGE_HEADERS["/agents/"]["Content-Security-Policy"] && /frame-ancestors 'none'/.test(h.csp) && h.frame === "DENY" && h.coep === "require-corp", "with the headers the site gives it", h);
  for (const q of ["?ui=next&home", "?ui=next&new", "index.html?ui=next"]) ok(await go(q), `…at ${q}`);
  await go("?ui=next&new");
  const at = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block, #editor .mb").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  ok(await seen(`!!document.querySelector("#editor .me-c")`), "…writing a message, with the Markdown editor", await P.ev(`document.querySelector("#editor")?.innerHTML.slice(0, 300)`));
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  ok(await go(), "…on a phone's screen");
  await P.send("Emulation.clearDeviceMetricsOverride");
  ok(await notebook() && await run("6 * 7000", "42000"), "a new notebook opens, and runs", await P.ev(`[...document.querySelectorAll(".cell")].map((c) => c.innerText).join("|").slice(0, 300)`));
  ok(!errors().length, "nothing of the page went wrong", P.errors);

  // ---- a page not opened yet says so; once opened, it's there too
  await go("", "/board/");
  ok(/isn't on this device yet/.test(await P.ev(`document.body.innerText`)), "a whiteboard never opened: it says so", await P.ev(`document.body?.innerText.slice(0, 200)`));
  // (the page is another build's, of the same length, as while a deploy goes round: it isn't kept as this one's)
  other = new Map([["board/index.html", Buffer.from(file("board/index.html").toString().replace(/doctype/i, (w) => (w === "doctype" ? "DOCTYPE" : "doctype")))]]);
  start();
  await go("", "/board/");
  ok(await keptBy("board/board.js", VERSION), "a whiteboard of another build, online: its script is the same, and kept");
  await sleep(1500);
  ok((await kept("board/")) === "", "…its page isn't this build's, and isn't kept", await kept("board/"));
  other = new Map();
  await go("", "/board/");
  ok(await keptBy("board/", VERSION), "this build's, opened once…");
  await go("", "/");
  await P.ev(`import("/sagebrush-latex.js").then(() => true)`);
  ok(await keptBy("sagebrush-latex.js", VERSION) && (await kept("sagebrush-latex-worker.js")) === VERSION, "the LaTeX editor too, with all its parts");
  stop();
  await go("", "/board/");
  ok(await seen(`!!document.querySelector("canvas, svg, .board, #board") && !/isn't on this device/.test(document.body.innerText)`), "…it opens without a server");
  // (the editor in earnest: a new document from Home, typeset)
  await go("?ui=next&home");
  await P.ev(`(document.querySelector('#home [data-home="latex"]').click(), true)`);
  const tex = `document.querySelector(".tex-frame")?.contentDocument`;
  ok(await seen(`!!${tex}?.querySelector("textarea.tex-src")`), "…a new LaTeX document too");
  await P.ev(`(() => { const t = ${tex}.querySelector("textarea.tex-src"); t.focus(); t.value = "\\\\documentclass{article}\\n\\\\begin{document}\\nTypeset here: $x^2 + 1$\\n\\\\end{document}\\n"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  ok(await seen(`[...${tex}.querySelectorAll(".katex")].some((e) => e.getClientRects().length && /Typeset here/.test(e.parentElement.closest("p, div").textContent))`), "…and it is typeset", await P.ev(`${tex}.body.innerText.slice(0, 600)`));

  // ---- another build
  // (its page is there and its worker isn't yet: what is kept stays whole)
  other = NEXT.files; failing = new Set(["sw.js"]);
  start();
  ok(await go() && (await made()) === `${NEXT.id} ${NEXT.id}`, "a newer build: its page at once", await made());
  // (a page kept or still open asks for its own script, which the site has no more)
  failing.add(SCRIPT);
  ok(await P.ev(`fetch("/${SCRIPT}").then((r) => r.status)`) === 200, "…and the build before still has its script, though the site hasn't");
  await sleep(2500);
  stop();
  ok(await go() && (await made()) === `${BUILD} ${BUILD}`, "its worker not had: without a server, the build before, whole", await made());
  // (its worker is there and its script fails: it doesn't take over)
  failing = new Set([NEXT.script]);
  start();
  await go("", "/agents/connect/");
  await P.ev(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true, (e) => e.message)`);
  await sleep(6000);
  stop();
  ok(await go() && (await made()) === `${BUILD} ${BUILD}`, "its script not had: the build before, whole", await made());
  // (all of it)
  failing = new Set();
  start();
  ok(await go() && (await made()) === `${NEXT.id} ${NEXT.id}`, "all of it there: the newer page");
  await P.ev(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true, () => false)`);
  ok(await keptBy("agents/", NEXT.id) && !(await kept(SCRIPT)), "…and it is what's kept, the other gone", [await kept("agents/"), await kept(SCRIPT)]);
  stop();
  ok(await go() && (await made()) === `${NEXT.id} ${NEXT.id}`, "without a server: the newer one, whole", await made());
  // (an open page says a newer one is there)
  other = THIRD.files;
  start();
  await P.ev(`window.__sbCheckPageBuild()`);
  ok(await seen(`document.body.classList.contains("page-stale") && !document.querySelector("#page-reload").hidden`), "an open page is told of the next one as before");
} finally { try { stop(); } catch {} await B.close?.(); }
done();
