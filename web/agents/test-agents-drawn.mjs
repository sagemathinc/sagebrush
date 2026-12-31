// ci: web-hosts.1 order=61 runner=bun chrome
// A picture Codex draws, on the Agents page, in headless Chromium against the assembled host and the stand-in Codex: while
// it draws, the turn's last line says so; then the picture is in the chat, in the room it was given before it was read; a click opens it
// beside; it's there after a reload and in another browser; a second one of the same turn is shown
// too; one that failed says so, and one whose file is gone keeps its box. More pictures than the page holds don't keep it reading.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-drawn.mjs
//   (SHOTS=DIR: pictures of it there)
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-drawn-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1; its own folder inside that home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-drawnh-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log"); process.env.CODEX_HOME = join(home, "cx");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {};
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw, this, ctx); return r ?? call0.call(this, name, raw, ctx); };
const H = startHost({ ...hostOpts, port: 0 });

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `drawn-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  // (another browser, for all the page knows)
  const anew = async () => {
    await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), indexedDB.databases().then((l) => Promise.all(l.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(true); })))).then(() => true))`);
    await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes");
    await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${text("#who")})`, 15000);
  };
  const show = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${id}"`, 8000); };
  let k = 0;
  const say = (chat, t) => H.chats.send(chat, { id: `m${++k}`, text: t });
  const over = async (chat) => { for (let i = 0; i < 400 && H.chats.isRunning(chat); i++) await sleep(25); };
  const box = `(() => { const b = document.querySelector("#log .drawn"); if (!b) return null; const r = b.getBoundingClientRect(), i = b.querySelector("img"), n = b.closest(".turn").querySelector(".msg")?.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), img: !!i && i.complete && i.naturalWidth, next: n ? Math.round(n.top - r.top) : null, wide: Math.round(b.parentElement.clientWidth) }; })()`;
  const drawn = `(${box})?.img === 1536`;

  await go(`${origin}/agents/?speed=20&setup=1`);
  const A = H.chats.create("codex", "Numbats").id;
  await anew();
  exceptions = [];
  await show(A);

  // ---- while it draws, then drawn; its bytes held on their way, to see the room it has till then
  writeFileSync(join(home, "drawing"), "");
  say(A, "draw wait a numbat at dusk");
  ok("DR-draws", await seen(`/^Drawing a picture/.test(document.querySelector("#log .status.working .now")?.innerText ?? "") && !document.querySelector("#log .drawn")`), "while it draws: the turn's last line says so", await ev(text("#log")));
  await shot("1-draws");
  let go_; const held = new Promise((r) => (go_ = r));
  at["fs.read"] = async (raw) => { if (/Attachments/.test(JSON.stringify(raw))) await held; };
  rmSync(join(home, "drawing"));
  await over(A);
  await until(`!!(${box}) && (${box}).next !== null`);
  const empty = await ev(box);
  go_(); delete at["fs.read"];
  ok("DR-shown", await seen(drawn), "drawn: it's in the chat", await ev(box));
  const full = await ev(box);
  ok("DR-room", empty.img === false && full.w === empty.w && full.h === empty.h && full.next === empty.next && Math.abs(full.w / full.h - 1.5) < 0.02 && full.w <= full.wide, "nothing moves as it comes: it has its size before it's read, and fits the chat", [empty, full]);
  ok("DR-step", await ev(`/Drew a picture/.test(document.querySelector("#log details.tool")?.innerText ?? "") && /a numbat at dusk/.test(document.querySelector("#log .drawn img").alt)`), "...under its step, which says what it's of", await ev(text("#log")));
  await shot("2-drawn");

  // ---- opened beside
  await click("#log .drawn");
  ok("DR-beside", await seen(`(() => { const i = document.querySelector("#artifacts img"); return !!i && i.naturalWidth === 1536; })()`) && await ev(`/drawn-[0-9a-f]+\\.png/.test(${text("#artifacts")})`), "a click opens it beside the chat", await ev(text("#artifacts")));
  const tools = await ev(`[...document.querySelectorAll("#artifacts button")].map((b) => b.textContent.trim())`);
  ok("DR-tools", tools.includes("Copy address") && tools.some((t) => /download/i.test(t)), "...with Copy address and Download, as any picture there", tools);
  await shot("3-beside");

  // ---- again after a reload, and in another browser
  await send("Page.reload"); await sleep(500);
  ok("DR-reload", await seen(drawn, 30000), "there after a reload", await ev(box));
  await anew(); await show(A);
  ok("DR-other", await seen(drawn, 30000), "there in another browser of the person's", await ev(box));

  // ---- two in one turn, the second finished right after the first was shown
  const D = H.chats.create("codex", "Two quokkas").id, shown2 = `[...document.querySelectorAll("#log .drawn img")].filter((i) => i.naturalWidth === 1536).length`;
  await show(D);
  writeFileSync(join(home, "drawing"), "");
  say(D, "draw2 wait a quokka");
  await until(`${shown2} === 1`); await sleep(200);
  rmSync(join(home, "drawing"));
  ok("DR-two", await seen(`${shown2} === 2`, 4000), "two in one turn, the second right after the first is seen: both are shown", await ev(`[...document.querySelectorAll("#log .drawn")].map((b) => !!b.querySelector("img"))`));
  await over(D);

  // ---- more in one message than the page holds at a time (60): each read, and then no more of them
  const E = H.chats.create("codex", "Many").id, some = readFileSync(join(home, "Attachments", readdirSync(join(home, "Attachments"))[0]));
  for (let i = 0; i < 70; i++) writeFileSync(join(home, "Attachments", `many-${i}.png`), some);
  let reads = 0; at["fs.read"] = async (raw) => { if (/many-/.test(JSON.stringify(raw))) reads++; };
  say(E, `slow ${Array.from({ length: 70 }, (_, i) => `![](Attachments/many-${i}.png)`).join("\n")}`); await show(E); await over(E);
  await sleep(4000); const first = reads; await sleep(3000);
  ok("DR-many", first >= 70 && reads === first, "70 pictures in one message, of which the page holds 60: each is read, and it doesn't go on reading", [first, reads]);
  delete at["fs.read"];

  // ---- not drawn, and gone
  const B = H.chats.create("codex", "Quolls").id;
  say(B, "draw limit a quoll"); await over(B); await show(B);
  ok("DR-not", await seen(`/^\\S\\s+Picture\\s+not drawn: its picture limit is reached until/.test(document.querySelector("#log details.tool.error > summary")?.innerText ?? "")`) && !(await ev(box)), "not drawn: its step says so, and why, with no picture", await ev(text("#log")));
  await shot("4-not");
  const C = H.chats.create("codex", "Bilbies").id;
  say(C, "draw ok a bilby"); await over(C);
  for (const f of readdirSync(join(home, "Attachments"))) rmSync(join(home, "Attachments", f));
  await show(C);
  ok("DR-gone", await seen(`!!document.querySelector("#log .drawn span svg") && !document.querySelector("#log .drawn img")`) && (await ev(box)).h > 100, "its file is gone: its box stays, with what it was of", await ev(box));
  await click("#log .drawn");
  ok("DR-gone-click", await seen(`/isn't there/.test(document.querySelector("#toast")?.textContent ?? "")`), "...and a click says that it isn't there", await ev(text("#toast")));

  // ---- on a phone
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300);
  ok("DR-phone", await ev(`(() => { const r = document.querySelector("#log .drawn").getBoundingClientRect(); return r.width > 200 && r.left >= 0 && r.right <= innerWidth; })()`), "it fits a phone", await ev(box));
  ok("DR-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
