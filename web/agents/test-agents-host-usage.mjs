// ci: web-artifacts.1 order=53 runner=bun chrome
// What a chat's agent runs on, and what each turn used, as the page shows them (page/runs-on.ts, agent-chat/use-box.ts),
// in headless Chromium against the assembled host (host/src/main.ts) with stand-ins for its agents: the model and
// thinking level by name in the header and the menu though none was chosen, from the first paint; the box a click on a
// message's tokens opens. PICS=<folder>: pictures of them too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-usage.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { ACCOUNTS } from "../../host/src/agents/accounts.ts";
import { writeState } from "../../host/src/state-file.ts";
import { startHost } from "../../host/src/main.ts";
import { plainBox } from "./plain-box.mjs";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostuse-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htuse-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, programs: { which: (name) => join(STUBS, name), platform: "none-none" }, log: () => {} };
mkdirSync(join(home, ".sagebrush-host"), { mode: 0o700 });
writeState(join(hostOpts.dir, "accounts.json"), ACCOUNTS, { accounts: [{ agent: "codex", id: "default" }, { agent: "codex", id: "work", configDir: join(home, "work-account") }] });
let H = startHost({ ...hostOpts, port: 0 });

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const side = text("#threads"), log = text("#log"), who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  // (a click in the box, as a person's: it may be drawn, not being written in, since the page last changed)
  const box = async () => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000).catch(() => {});
    }
    await ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
  };
  const say = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); await enter(); };
  const turns = (k) => `document.querySelectorAll("#log .turn").length === ${k} && !/Working|Thinking…/.test(${log})`;

  // ---- paired; a new chat, before any turn
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000);
  const shot = async (name) => { if (process.env.PICS) writeFileSync(join(process.env.PICS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const header = async () => (await ev(`document.querySelector("#who").title`)).replace(/\s+/g, " ").trim();
  const dlg = `document.querySelector("dialog.host-chat-dlg[open]")`;
  const row = (label) => ev(`(() => { const s = [...(${dlg}?.querySelectorAll("label.hcs-row") ?? [])].find((l) => l.firstChild.textContent === ${JSON.stringify(label)})?.querySelector("select"); return s && { on: s.selectedOptions[0].textContent, all: [...s.options].map((o) => o.textContent) }; })()`);
  const set = (label, v) => ev(`(() => { const s = [...${dlg}.querySelectorAll("label.hcs-row")].find((l) => l.firstChild.textContent === ${JSON.stringify(label)}).querySelector("select"); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  const done = () => ev(`([...${dlg}.querySelectorAll("button")].find((b) => b.textContent === "Save").click(), true)`);
  const open = async () => { await click("#who"); await until(`!!${dlg}`, 5000); };
  ok("HU-claude", await seen(`/Claude Code · Opus 5\\.6 · medium/.test(document.querySelector("#who").title)`), "a new chat with nothing chosen: the name's tooltip says the model and thinking level it will run on", await header());
  await open();
  ok("HU-claude-menu", (await row("Thinking"))?.on === "medium (default)" && (await row("Thinking")).all.join() === "low,medium (default),high,xhigh,max", "…and so does the menu: the default level by name, in its place", await row("Thinking"));
  await set("Agent", "codex");
  // (the host asks Codex for its models once it's paired: on a busy computer that's still on its way here)
  for (let i = 0; i < 300 && !((await row("Model"))?.all.length > 1); i++) await sleep(50);
  ok("HU-codex-menu", (await row("Model"))?.on === "Stub (default)" && (await row("Model")).all.join() === "Stub (default),Stub Mini" && (await row("Thinking"))?.on === "medium (default)", "Codex: its default model and level by name, never only Default", [await row("Model"), await row("Thinking")]);
  await shot("menu");
  await set("Model", "gpt-stub-mini");
  ok("HU-codex-other", (await row("Thinking"))?.on === "low (default)", "another model: that one's own level", await row("Thinking"));
  await set("Model", "");
  await done();
  ok("HU-codex", await seen(`/Codex · Stub · medium/.test(document.querySelector("#who").title)`), "…and the tooltip after it", await header());

  // ---- its turn, and what it used
  await say("hello there");
  await until(turns(1), 15000);
  ok("HU-turn", await seen(`/gpt-stub · thinking: medium/.test(document.querySelector("#log .turn .who-info")?.innerText ?? "")`), "the message says the model and level it ran on", await ev(`document.querySelector("#log .turn .who-info")?.innerText`));
  const summary = `[...document.querySelectorAll("#log .turn")].at(-1).querySelector(".status.done details[data-k='meta:tokens'] > summary")`, useBox = `[...document.querySelectorAll("#log .turn")].at(-1).querySelector(".use-box")`;
  ok("HU-line", await seen(`/^\\d+\\.\\d s · 13 tokens$/.test([...document.querySelectorAll("#log .turn")].at(-1).querySelector(".status.done").innerText.replace(/\\s+/g, " ").trim())`), "the line itself: time and tokens, as before", await ev(`document.querySelector("#log .turn .status.done")?.innerText`));
  await ev(`(${summary}.click(), true)`);
  const b = (await ev(`${useBox}?.innerText`)) ?? "";
  ok("HU-box", ["Model", "gpt-stub", "Thinking level", "medium", "New input", "5", "Read from cache", "4", "Written to cache", "1", "Output", "3 (2 thinking)", "Time"].every((x) => b.includes(x)) && await ev(`${useBox}.checkVisibility()`), "a click on the tokens: model, thinking level, tokens by kind, time", b);
  await shot("box-codex");
  const sub = (q) => seen(`/Subscription.*lab box's own.*ChatGPT/s.test(${q}.innerText)`, 2000);
  ok("HU-sub", await sub(useBox), "the token box names the subscription and who signed in");
  // (forgotten there since: opened again, it says only what the turn recorded)
  {
    const who0 = H.accounts.who, toggle = async (to) => { await ev(`(() => { const d = ${useBox}?.closest("details") ?? document.querySelector('#log details[data-k="meta:tokens"]'); d.open = ${to}; return true; })()`); await sleep(500); };
    const slot = `document.querySelector('#log details[data-k="meta:tokens"] [data-identity]')?.textContent`;
    const had = await ev(slot); await toggle(false); H.accounts.who = () => undefined; await toggle(true); const gone = await ev(slot);
    await toggle(false); H.accounts.who = who0; await toggle(true);
    ok("HU-sub-again", !!had && gone === "" && (await ev(slot)) === had, "opened again, the name is looked up again: not there once it's forgotten", [had, gone, await ev(slot)]);
  }
  const time = `document.querySelector("#log .turn details[data-k='meta:time']")`;
  await ev(`(${time}.querySelector("summary").click(), true)`);
  ok("HU-time-sub", await sub(time), "the time panel shows the same subscription");
  // (seen, not only there: two boxes would lie one on the other)
  const lines = await ev(`(() => { const d = ${time}, w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), out = []; for (let t = w.nextNode(); t; t = w.nextNode()) { if (!/Started|Subscription/.test(t.data)) continue; const g = document.createRange(); g.selectNodeContents(t); const r = g.getClientRects()[0]; out.push([t.data.slice(0, 12), !!r && document.elementFromPoint(r.left + 4, r.top + r.height / 2) === t.parentElement, Math.round(r?.top ?? 0)]); } return out; })()`);
  ok("HU-time-when", lines.length === 2 && lines.every((x) => x[1]) && lines[0][0].startsWith("Started") && lines[0][2] < lines[1][2], "a click on the time says when the turn ran, and below it the subscription, both to be read", lines);
  // (another model from here on)
  await open(); await set("Agent", "claude"); await done();
  await until(`/Claude Code/.test(document.querySelector("#who").title)`, 8000);
  // (the header follows the host's word, the window the answer to Save: a click while it's still open isn't one in the box)
  await until(`!${dlg}`, 5000);
  await say("sub agents please");
  await until(turns(2), 15000);
  await ev(`(${summary}.click(), true)`);
  const c = (await ev(`${useBox}?.innerText`)) ?? "";
  ok("HU-box-claude", /Opus 5\.6, medium/.test(c) && /stub-small\n49 tokens/.test(c) && c.indexOf("Opus 5.6, medium") < c.indexOf("stub-small") && /Paid\s+in your subscription\s+API price\s+about \$0\.0007/.test(c), "Claude Code with a subagent: each model's part, and the cost, on a subscription", c);
  await sleep(150);
  ok("HU-in-view", await ev(`(() => { const r = ${useBox}.getBoundingClientRect(); return r.bottom <= document.querySelector("#log").getBoundingClientRect().bottom + 1; })()`), "the last message's box opens in view");
  await shot("box-claude");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(400);
  ok("HU-phone", await ev(`(() => { const r = ${useBox}.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth && r.left >= 0 && document.documentElement.scrollWidth <= innerWidth; })()`), "on a phone the box fits", await ev(`JSON.stringify(${useBox}.getBoundingClientRect())`));
  await shot("box-phone");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- the page opened again with its host away: the names are there still, kept in this browser
  const url = await ev("location.href");
  await H.stop();
  await go(url);
  ok("HU-kept", await seen(`/Claude Code · Opus 5\\.6 · medium/.test(document.querySelector("#who").title)`), "opened again while its host is away: the names all the same", await header());
  ok("HU-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
  rmSync(home, { recursive: true, force: true });
}
process.exit(code);
