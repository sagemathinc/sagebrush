// ci: web-browser/space order=30 chrome
// The viewer's page in headless Chromium against the built site: what it reads and whom it tells. ?space= reads only a
// .space.json of this site (another origin, or another kind of file, is refused and said); the example loads and an
// object opens; the selection is posted to the page around only when that page embedded the viewer (?embed=1, which
// it sends the space), and only to this site: a viewer merely framed posts nothing.
//   (after a site build: bun web/build.ts)   node web/space/test-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8500 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-page-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1400,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map(), errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
const key = async (k, down = true, extra = {}) => send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key: k, ...extra });

// (the whole suite bounded: past 120 s it fails, Chrome and the server killed)
setTimeout(() => { console.log("FAIL the suite didn't end in 120 s"); process.exit(1); }, 120_000).unref();
await send("Runtime.enable");
await send("Page.enable");
const status = () => ev(`document.querySelector('[data-c="status"]')?.textContent ?? ''`);
const open = async (q) => { await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/${q}` }); await sleep(300); };

// ---- the viewer looks for its parts only inside its own root: a page with another #dims, #status and even another
//      [data-c="dims"] elsewhere (put in before the viewer's code runs) keeps them untouched, and the viewer works
const foreign = await send("Page.addScriptToEvaluateOnNewDocument", { source: `document.addEventListener("readystatechange", () => {
  if (document.readyState !== "interactive" || document.querySelector("[data-foreign]")) return;
  const box = document.createElement("div"); box.dataset.foreign = "1";
  const add = (tag, attr, value, text) => { const e = document.createElement(tag); e.setAttribute(attr, value); e.textContent = text; box.append(e); };
  add("button", "id", "dims", "foreign dims"); add("div", "id", "status", "foreign status"); add("button", "data-c", "dims", "foreign part");
  document.body.prepend(box);
});` });
await open("?space=intro.space.json");
const mine = (c) => `document.querySelector('[data-space3d] [data-c="${c}"]')`;
ok(await until(`/objects/.test(${mine("status")}?.textContent ?? '')`, 30000) && await ev(`document.querySelector('[data-foreign]') !== null && document.querySelector('[data-foreign]').compareDocumentPosition(document.querySelector('[data-space3d]')) & Node.DOCUMENT_POSITION_FOLLOWING`), "with another #dims, #status and [data-c=\"dims\"] before it in the page, the space loads (its status in its own part)");
const before = await ev(`space3d.grounded`);
await ev(`(${mine("dims")}.click(), true)`);
ok(await until(`space3d.grounded === ${!before}`, 5000), "its own Float/Ground button works", { before, after: await ev(`space3d.grounded`) });
ok(await ev(`document.querySelector('#dims').textContent === "foreign dims" && document.querySelector('#status').textContent === "foreign status" && document.querySelector('[data-foreign] [data-c="dims"]').textContent === "foreign part"`), "and the page's other #dims, #status and [data-c=\"dims\"] are untouched");
await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: foreign.result.identifier });

// ---- ?space= is read from this site only, and only a .space.json
await open(`?space=${encodeURIComponent("https://example.com/x.space.json")}`);
ok(await until(`/only files of this site/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 15000), "a space of another origin is refused", await status());
await open(`?space=${encodeURIComponent("/index.html")}`);
ok(await until(`/\.space\.json file/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 15000), "a file that isn't a .space.json is refused", await status());

// ---- the example: it loads; a click's selection; Back
await open("?space=intro.space.json");
ok(await until(`/objects/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 30000), "the example space loads", await status());
// (the larger examples are offered in the page's list, and fetched only when picked: the first load reads the list
//  and the space shown, no other space)
const spacesRead = () => ev(`performance.getEntriesByType("resource").map((r) => new URL(r.name).pathname).filter((p) => p.endsWith(".space.json"))`);
ok((await ev(`[...document.querySelector('[data-c="space"]').options].map((o) => o.value)`)).includes("modular-forms.space.json"), "the page's list offers Modular forms");
ok(JSON.stringify(await spacesRead()) === JSON.stringify(["/space/intro.space.json"]), "at first only the space shown is read", await spacesRead());
await ev(`(() => { const s = document.querySelector('[data-c="space"]'); s.value = "modular-forms.space.json"; s.dispatchEvent(new Event("change")); return true; })()`);
ok(await until(`space3d.space?.nodes?.length >= 70 && /objects/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 30000), "picked, Modular forms loads", { nodes: await ev(`space3d.space?.nodes?.length`), status: await status() });
ok((await spacesRead()).includes("/space/modular-forms.space.json"), "and is read then", await spacesRead());
await open("?space=intro.space.json");
ok(await until(`/objects/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 30000), "the example space loads again");
const first = await ev(`space3d.space.nodes[0].id`);
ok(await ev(`space3d.select(${JSON.stringify(first)})`) && await until(`space3d.selection?.id === ${JSON.stringify(first)} && !document.querySelector('[data-c="overlay"]').hidden`, 10000), "selecting an object opens it");

// ---- the selection goes to the page around only when it embedded the space, and only to this site
// (two frames of the viewer in this page, of this site: one only framed, one embedded (?embed=1), which is sent the
// space as a page of the site sends it; each is asked to select, and the messages the page gets are kept)
const space = JSON.parse(readFileSync(join(here, "examples", "intro.space.json"), "utf8"));
await ev(`(() => {
  window.__got = [];
  addEventListener("message", (e) => window.__got.push({ from: e.source === document.querySelector('#plain')?.contentWindow ? "plain" : e.source === document.querySelector('#embed')?.contentWindow ? "embed" : "?", origin: e.origin, kind: e.data?.sagebrush }));
  for (const [id, q] of [["plain", "?space=intro.space.json"], ["embed", "?embed=1"]]) { const f = document.createElement("iframe"); f.id = id; f.src = "/space/" + q; f.style.cssText = "width:400px;height:300px"; document.body.append(f); }
  return true;
})()`);
ok(await until(`window.__got.some((m) => m.from === "embed" && m.kind === "space-ready")`, 30000), "the embedded viewer says it is ready", await ev(`window.__got`));
await ev(`(document.querySelector('#embed').contentWindow.postMessage({ sagebrush: "space-load", version: 1, name: "intro", space: ${JSON.stringify(space)} }, location.origin), true)`);
ok(await until(`!!document.querySelector('#plain').contentWindow.space3d?.space && !!document.querySelector('#embed').contentWindow.space3d?.space`, 30000), "both frames show the space");
await ev(`(document.querySelector('#plain').contentWindow.space3d.select(${JSON.stringify(first)}), document.querySelector('#embed').contentWindow.space3d.select(${JSON.stringify(first)}), true)`);
ok(await until(`window.__got.some((m) => m.from === "embed" && m.kind === "space-select")`, 10000), "the embedded viewer tells the page around what is selected (the control)", await ev(`window.__got`));
await sleep(1000);
ok(await ev(`!window.__got.some((m) => m.from === "plain" && m.kind === "space-select")`), "a viewer only framed tells it nothing", await ev(`window.__got`));
ok(await ev(`window.__got.every((m) => m.origin === location.origin)`), "every message is from this site");


// ---- a space over the limits in all (nine 1 MiB texts: each within the string limit, 9 MiB together), refused from
// every source: given directly (the page's API), and sent by the page that embedded the viewer
const big = `({ format: "sagebrush-space", version: 1, nodes: Array.from({ length: 9 }, (_, i) => ({ id: "n" + i, kind: "note", text: "m".repeat(1 << 20) })) })`;
ok(await ev(`space3d.load(${big}, "big.space.json").then(() => "drawn", (e) => String(e.message))`) === "the space is too large to show here", "given directly: refused", await ev(`document.querySelector('[data-c="status"]').textContent`));
ok(await ev(`space3d.space?.nodes?.length`) === space.nodes.length, "and the space shown stays as it was");
await ev(`(document.querySelector('#embed').contentWindow.postMessage({ sagebrush: "space-load", version: 1, name: "big", space: ${big} }, location.origin), true)`);
ok(await until(`/too large/.test(document.querySelector('#embed').contentWindow.document.querySelector('[data-c="status"]')?.textContent ?? '')`, 15000), "sent by the embedding page: refused, and said", await ev(`document.querySelector('#embed').contentWindow.document.querySelector('[data-c="status"]')?.textContent`));

// ---- an object's code that can be run says where its edits are kept
const runnable = await ev(`space3d.space.nodes.find((n) => n.kind === "code")?.id`);
await ev(`space3d.select(${JSON.stringify(runnable)})`);
ok(await until(`/kept in this browser, on this site/.test(document.querySelector('[data-c="overlay"] .kept')?.textContent ?? '')`, 10000), "runnable code: its edits are said to be kept in this browser, on this site");

// ---- the repository's files: read from GitHub at the space's commit, and from nowhere else (the network stands in
//      for GitHub here: CDP's Fetch answers raw.githubusercontent.com, and sees every request to another host)
const paused = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.method !== "Fetch.requestPaused") return;
  paused.push(m.params.request.url);
  const body = Buffer.from("def answer():\n    return 42\n\nclass Box:\n    def open(self):\n        return answer()\n").toString("base64");
  void send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, body, responseHeaders: [{ name: "Content-Type", value: "text/plain; charset=utf-8" }, { name: "Access-Control-Allow-Origin", value: "*" }] });
});
await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
// (the build's commit, compiled into the viewer: the one its repository example names)
const H = JSON.parse(readFileSync(join(here, "..", "dist", "space", "repository.space.json"), "utf8")).tree.commit, RAW = `https://raw.githubusercontent.com/sagemathinc/sagebrush/${H}/`;
const repoSpace = (base) => JSON.stringify({ format: "sagebrush-space", version: 1, title: "r", nodes: [], tree: { name: "r", base, files: [["lib/a b.py", 6]], imports: [] } });
await open("?space=intro.space.json");
await until(`/objects/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 30000);
await ev(`space3d.load(${repoSpace(RAW)}, "r.space.json"), true`);
await until(`space3d.space?.nodes?.some((n) => n.id === "d:lib")`, 10000);
await ev(`space3d.enter("d:lib"), true`);
await until(`space3d.space?.nodes?.some((n) => n.id === "p:lib/a b.py")`, 10000);
const entered = await ev(`space3d.enter("p:lib/a b.py")`);
ok(entered && await until(`space3d.space?.nodes?.some((n) => n.kind === "class" && n.title === "class Box") && space3d.space.nodes.some((n) => n.kind === "fn" && n.title === "answer()")`, 15000), "a Python file of the repository is read from GitHub at the space's commit, and entered", { room: await ev(`space3d.room`), status: await status() });
ok(JSON.stringify(paused) === JSON.stringify([RAW + "lib/a%20b.py"]), "the one request is the file at that commit, its name encoded", paused);
paused.length = 0;
await ev(`space3d.load(${repoSpace(`https://example.com/sagemathinc/sagebrush/${H}/`)}, "r2.space.json"), true`);
await until(`space3d.space?.nodes?.some((n) => n.id === "d:lib")`, 10000);
await ev(`space3d.enter("d:lib"), true`);
await until(`space3d.space?.nodes?.some((n) => n.id === "p:lib/a b.py")`, 10000);
await ev(`space3d.enter("p:lib/a b.py").catch(() => false)`);
await sleep(1500);
ok(paused.length === 0 && !(await ev(`space3d.space.nodes.some((n) => n.kind === "class")`)), "a tree whose files are on another host: nothing is requested, and nothing is entered", { paused, status: await status() });
paused.length = 0;
await ev(`space3d.load(${repoSpace(`https://raw.githubusercontent.com/sagemathinc/sagebrush/${"f".repeat(40)}/`)}, "r3.space.json"), true`);
await until(`space3d.space?.nodes?.some((n) => n.id === "d:lib")`, 10000);
await ev(`space3d.enter("d:lib"), true`);
await until(`space3d.space?.nodes?.some((n) => n.id === "p:lib/a b.py")`, 10000);
await ev(`space3d.enter("p:lib/a b.py").catch(() => false)`);
await sleep(1500);
ok(paused.length === 0 && !(await ev(`space3d.space.nodes.some((n) => n.kind === "class")`)), "a tree at another commit of the repository (a fork's, say): nothing is requested, nothing entered", { paused, status: await status() });
// (and the page's policy: of that host, only the repository's own path can be reached at all)
paused.length = 0;
const blocked = await ev(`fetch("https://raw.githubusercontent.com/someone/other/${"0".repeat(40)}/x.py").then(() => "fetched", (e) => "refused")`);
ok(blocked === "refused" && paused.length === 0, "another repository on that host is refused by the page's policy, before any request", { blocked, paused });
const allowed = await ev(`fetch(${JSON.stringify(RAW + "x.py")}).then((r) => r.status, () => "refused")`);
ok(allowed === 200 && paused.length === 1, "while the repository's own path is let through", { allowed, paused });
await send("Fetch.disable");

ok(errors.length === 0, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
