// The /linux/ prototype end to end in headless Chromium: the server (server.mjs), the Agents page, "hi" with no agent
// connected, the choice (Claude in browser, Codex in browser), then AGENT's (claude, default, or codex): Linux boots in
// the tab, the guest's agent CLI is the test's stand-in (stub-claude.sh or stub-codex.sh, the only stand-ins: no model),
// the chat's "hi" goes over the real spawn and JSON pipes to it, and its reply comes back into the chat. Then the MCP
// bridge, its changes credited to that agent's own actor. Screenshots of each step go to $OUT (default /tmp/lp-shots).
//   SITE=<web/dist> CHROME=chromium [AGENT=codex] [REAL=1] node test-e2e.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = process.env.OUT ?? "/tmp/lp-shots";
mkdirSync(OUT, { recursive: true });
const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, d) => { console.log((c ? "ok   " : "FAIL ") + msg + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 300) : "")); if (!c) failures++; };
const LIMIT_S = Number(process.env.TIMEOUT_S ?? 300);
setTimeout(() => { console.log(`FAIL the run didn't end in ${LIMIT_S} s`); process.exit(1); }, LIMIT_S * 1000).unref();

const PORT = process.env.PORT ?? "41960";
const server = process.env.EXTERNAL ? { stdout: { on: (_e, f) => f("listening") }, kill() {} } : spawn(process.execPath, [join(here, "server.mjs")], { env: { ...process.env, PORT, RELAY_PROTO_KEY_FILE: process.env.RELAY_PROTO_KEY_FILE ?? "" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => server.stdout.on("data", (b) => { if (/listening/.test(String(b))) r(); }));
const profile = mkdtempSync(join(tmpdir(), "lp-e2e-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1500,950", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
process.on("exit", () => { chrome.kill("SIGKILL"); server.kill("SIGKILL"); });
const port = await new Promise((r) => { let s = ""; chrome.stderr.on("data", (b) => { s += b; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(s); if (m) r(m[1]); }); });
let targets;
for (let i = 0; i < 100 && !targets?.length; i++) targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => null) ?? (await sleep(100), null);
const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (cdp.onopen = r));
let n = 0;
const waiting = new Map(), logs = [];
cdp.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  else if (m.method === "Runtime.exceptionThrown") logs.push("exception: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
  else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") logs.push("console: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
const until = async (expr, ms = 30000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(200)) if (await ev(expr).catch(() => false)) return true; return false; };
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(OUT, name + ".png"), Buffer.from(r.data, "base64")); };
const typeAndSend = async (text, button = "#send") => {
  await ev(`(document.querySelector('#editor [contenteditable], #editor textarea, #editor') ?? document.body).focus(), true`);
  for (let i = 0; i < 20 && !(await ev(`(document.querySelector('#editor')?.innerText ?? '').includes(${JSON.stringify(text)})`)); i++) {
    const box = await ev(`(() => { const r = document.querySelector('#editor').getBoundingClientRect(); return [r.x + 30, r.y + 20]; })()`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box[0], y: box[1], button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box[0], y: box[1], button: "left", clickCount: 1 });
    await send("Input.insertText", { text });
    await sleep(200);
  }
  await ev(`document.querySelector('${button}').click(), true`);
};
await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });

const site = `http://localhost:${PORT}`;
await send("Page.navigate", { url: `${site}/agents/` });
ok(await until(`!!document.querySelector('#send')`), "the Agents page loads");
ok(await ev(`crossOriginIsolated`), "it's cross-origin isolated (COOP/COEP)");
const AGENT = process.env.AGENT ?? "claude", REAL = !!(process.env.REAL ?? process.env.REAL_CLAUDE), NAME = AGENT === "codex" ? "Codex" : "Claude";
await ev(`localStorage.setItem("lp-stub-agent", ${JSON.stringify(REAL ? "0" : "1")}), localStorage.setItem("lp-test-nosignin", ${JSON.stringify(process.env.NO_SIGNIN ? "1" : "0")}), localStorage.setItem("lp-proto", "1"), localStorage.setItem("lp-test-hooks", "1"), true`);
await send("Page.reload");
ok(await until(`!!document.querySelector('#send')`), "reloaded with the prototype on");
await shot("1-agents");
await typeAndSend("hi");
ok(await until(`!!document.querySelector('.lp-dlg')`, 10000), "\"hi\" with no agent: the choice appears");
// (the chooser, in two steps: Claude or Codex, then in your browser or on your computer)
const pickAgent = async (i) => {
  await ev(`document.querySelectorAll('.lp-two button.lp-opt')[${i}].click(), true`);
  await until(`!!document.querySelector('.lp-why')`, 5000);
  const step2 = await ev(`({ here: document.querySelector('.lp-box button.lp-opt b')?.textContent, there: document.querySelector('.lp-box a.lp-opt b')?.textContent, why: !!document.querySelector('.lp-why summary') })`);
  await ev(`document.querySelector('.lp-box button.lp-opt').click(), true`);
  return step2;
};
const opts = await ev(`[...document.querySelectorAll('.lp-two button.lp-opt b')].map((b) => b.textContent)`);
ok(JSON.stringify(opts) === JSON.stringify(["Claude", "Codex"]), "the chooser's first step: Claude or Codex", opts);
await shot("2-choice");
const t0 = Date.now();
const step2 = await pickAgent(AGENT === "codex" ? 1 : 0);
ok(step2.here === `${NAME} in your browser` && step2.there === `${NAME} on your computer` && step2.why, "its second step: in your browser or on your computer, with which to choose explained", step2);
ok(await until(`!!document.querySelector('.lp-panel .lp-bar')`, 5000), "the panel with its progress bar");
ok((await ev(`document.querySelector('.lp-head b')?.textContent`)) === "Linux in this tab", "the panel is Linux in this tab's");
await sleep(1500);
await shot("3-progress");
await until(`/is (signed in and )?running|Couldn.t start/.test(document.querySelector('.lp-status')?.textContent ?? '')`, (LIMIT_S - 30) * 1000);
const running = /is (signed in and )?running/.test(await ev(`document.querySelector('.lp-status')?.textContent ?? ''`));
if (!running) { console.log('logs:', JSON.stringify(logs.slice(-6))); }
ok(running, `Linux booted and ${AGENT} answered (${((Date.now() - t0) / 1000).toFixed(1)} s)`, await ev(`document.querySelector('.lp-status')?.textContent`));
await sleep(1500);
await shot("4-running");
if (REAL && AGENT === "codex") {
  // (the real Codex: installed from npm's tarball, checked against the pin's sha512; its settings; its MCP server)
  const x = (cmd) => ev(`window.__linuxProto.vm.exec("bash", ["-lc", ${JSON.stringify(cmd)}]).then((r) => "exit " + r.exitCode + "\\n" + r.stdout.slice(-1500) + r.stderr.slice(-1500), (e) => "ERR " + e.message)`);
  const facts = await x("uname -m; df -h ~ | tail -1; ls -la ~/.local/lib/codex-0.177.4/bin ~/.local/bin/codex; test -e ~/.cache/codex-dl && echo LEFTOVER || echo clean");
  console.log("guest:\n" + facts);
  ok(/codex-cli 0\.177\.4/.test(await x("codex --version")), "the real Codex 0.177.4 runs in the guest", await x("codex --version"));
  ok(/clean/.test(facts), "the download's scratch folder is gone");
  const mcp = await x("timeout 60 codex mcp list 2>&1");
  ok(/sagebrush/.test(mcp) && /sagebrush-mcp/.test(mcp), "Codex's config names the sagebrush MCP server", mcp.slice(-400));
  ok(/exporter|enabled/.test(await x("cat ~/.codex/config.toml")), "Codex's settings are written", (await x("cat ~/.codex/config.toml")).slice(0, 400));
  // (with the relay's OpenAI hosts open: Codex's device-auth sign-in shows its link and code in the terminal)
  if (!process.env.NO_SIGNIN) {
    ok(await until(`/auth\\.openai\\.com|chatgpt\\.com/i.test(document.querySelector('.lp-term')?.innerText ?? '')`, 60000), "the real Codex shows its device-auth sign-in link in the terminal", (await ev(`document.querySelector('.lp-term')?.innerText ?? ''`)).slice(-500));
  }
  await shot("6-codex");
  console.log(failures ? `${failures} FAILED` : "all passed");
  process.exit(failures ? 1 : 0);
}
if (REAL) {
  // (the real Claude Code's first screens, in the guest's terminal: the theme (Enter), then the sign-in method (Enter),
  //  up to its sign-in link)
  const enter = async () => { await ev(`document.querySelector('.lp-term textarea')?.focus(), true`); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); };
  for (let i = 0; i < 3 && !(await until(`/claude\\.ai|oauth|authorize/i.test(document.querySelector('.lp-term')?.innerText ?? '')`, 6000)); i++) { await enter(); await sleep(4000); await shot(`6-signin-${i}`); }
  ok(await until(`/claude\\.ai|oauth|authorize/i.test(document.querySelector('.lp-term')?.innerText ?? '')`, 20000), "the real Claude Code shows its sign-in link in the terminal", (await ev(`document.querySelector('.lp-term')?.innerText ?? ''`)).slice(-500));
  await shot("6-signin");
  // (the real Claude Code connects to Sagebrush's MCP server in the page: its own health check)
  const mcp = await ev(`window.__linuxProto.vm.exec("bash", ["-lc", "claude mcp add sagebrush -- sagebrush-mcp-claude >/dev/null 2>&1; timeout 120 claude mcp list 2>&1"], { env: { DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" } }).then((r) => r.stdout + r.stderr, (e) => "ERR " + e.message)`);
  ok(/sagebrush.*Connected/i.test(mcp), "the real Claude Code connects to the page's sagebrush MCP server (claude mcp list)", mcp.slice(-400));
  if (process.env.PKG_TEST) {
    const pk = await ev(`window.__linuxProto.vm.exec("bash", ["-lc", ${JSON.stringify(process.env.PKG_TEST)}], { user: "root" }).then((r) => "exit " + r.exitCode + "\\n" + r.stdout.slice(-1500) + r.stderr.slice(-1500), (e) => "ERR " + e.message)`);
    console.log("PKG_TEST:\n" + pk);
  }
  console.log(failures ? `${failures} FAILED` : "all passed");
  process.exit(failures ? 1 : 0);
}
const before = await ev(`document.querySelector('#log')?.innerText ?? ''`);
// (the "hi" that opened the choice is sent by itself once Claude is signed in: no second Send)
const REPLY = AGENT === "codex" ? "stub codex reply to: hi" : "stub reply to: hi";
const replied = await until(`document.querySelector('#log')?.innerText.includes(${JSON.stringify(REPLY)})`, 120000);
ok(replied, `"hi" went from the chat over the spawn and JSON events to the guest's ${AGENT}, and its reply is in the chat`, (await ev(`document.querySelector('#log')?.innerText ?? ''`)).slice(-300));
await shot("5-reply");
if (AGENT === "claude") {
  const log = () => ev(`document.querySelector('#log')?.innerText ?? ''`);
  const btn = (sel) => ev(`document.querySelector('${sel}')?.textContent ?? ''`);
  const turns = () => ev(`document.querySelectorAll('#log .turn, #log [data-turn]').length`);
  // (a steer: while a slow answer runs, the primary button is Steer, and the message goes into that same turn)
  await until(`!document.querySelector('#send-now') || document.querySelector('#send-now').hidden`, 20000);
  await typeAndSend("slow one");
  ok(await until(`document.querySelector('#send')?.textContent === 'Steer'`, 10000), "while Claude in browser runs, the composer offers Steer", await btn("#send"));
  const errsBefore = ((await log()).match(/Claude Code stopped/g) ?? []).length;
  await typeAndSend("steered");
  ok(await until(`/stub reply to: steered/.test(document.querySelector('#log')?.innerText ?? '')`, 30000), "the steer is answered", (await log()).slice(-300));
  ok(/Delivered to the running turn/.test(await ev(`document.querySelector('#log')?.innerHTML ?? ''`)), "the steer is marked delivered to the running turn");
  await shot("5c-steer");
  // (Send now during a slow answer: the turn is interrupted and the new message is answered; the killed process never
  //  ends the new turn with an error)
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 30000);
  await typeAndSend("slow two");
  await until(`document.querySelector('#send')?.textContent === 'Steer'`, 10000);
  const queuedOnly = /Queue/.test(await btn("#send-now"));
  ok(queuedOnly, "while steerable, the second button is Queue (not an interrupt)", await btn("#send-now"));
  await typeAndSend("after-stop", "#send-now");
  ok(await until(`/1 queued/.test(document.querySelector('#queued')?.textContent ?? '')`, 5000), "Queue holds the message for after the turn");
  await ev(`document.querySelector('#stop')?.click(), true`);
  await until(`document.querySelector('#send')?.textContent !== 'Steer'`, 15000);
  ok(await until(`/stub reply to: after-stop/.test(document.querySelector('#log')?.innerText ?? '')`, 60000), "after Stop, the queued message is answered by a new Claude process", (await log()).slice(-300));
  await sleep(2000);
  const errsAfter = ((await log()).match(/Claude Code stopped/g) ?? []).length;
  ok(errsAfter === errsBefore, "no 'Claude Code stopped' error from the killed process", (await log()).slice(-400));
  await shot("5d-stop");
}
if (AGENT === "claude") {
  // (pairing parity: during a turn, the agent's notebook made through MCP opens beside the chat, and its run_notebook
  //  runs it there and answers with its output)
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 30000);
  await typeAndSend("nb please");
  const ran = await until(`/stub reply to: nb please/.test(document.querySelector('#log')?.innerText ?? '')`, 180000);
  const logText = await ev(`document.querySelector('#log')?.innerText ?? ''`);
  ok(ran && /status:ok,out:5/.test(logText.split("stub reply to: nb please")[1] ?? ""), "the agent's run_notebook through MCP ran its notebook and answered with its output (5)", logText.slice(-600));
  ok(await until(`document.body.classList.contains('has-artifact') && /stub-run\.ipynb/.test(document.querySelector('#artifacts')?.textContent ?? '')`, 20000), "the notebook the agent made opens beside the chat", await ev(`document.querySelector('#artifacts')?.textContent?.slice(0, 200) ?? ''`));
  await shot("5e-notebook");
}
if (AGENT === "claude") {
  // (latex_build: a .tex with an error, built by the agent through MCP; the build's report names the error)
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 30000);
  await typeAndSend("tex please");
  const done = await until(`/stub reply to: tex please/.test(document.querySelector('#log')?.innerText ?? '')`, 240000);
  const tail = (await ev(`document.querySelector('#log')?.innerText ?? ''`)).split("stub reply to: tex please")[1] ?? "";
  ok(done && /nosuchmacro|Undefined control sequence|undefined/i.test(tail), "latex_build through MCP reports the document's error to the agent", tail.slice(0, 500));
  await shot("5g-latex");
}
if (AGENT === "claude") {
  // (A2: the model and thinking menus under the composer; a model chosen reaches Claude Code's next process)
  ok(await until(`!document.querySelector('#agent-opts')?.hidden && document.querySelectorAll('#agent-opts select').length === 2`, 10000), "the model and thinking menus are under the composer", await ev(`document.querySelector('#agent-opts')?.innerText ?? ''`));
  await ev(`(() => { const s = document.querySelector('#agent-opts select'); s.value = 'sonnet'; s.dispatchEvent(new Event('change')); return true; })()`);
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 30000);
  await typeAndSend("which model");
  ok(await until(`/stub reply to: which model \\(model sonnet\\)/.test(document.querySelector('#log')?.innerText ?? '')`, 60000), "the chosen model (Sonnet) is Claude Code's --model at its next process", (await ev(`document.querySelector('#log')?.innerText ?? ''`)).slice(-200));
  // (A1: the folded panel is one line)
  // (B1: signed in, the terminal is hidden; the >_ button in the top bar shows it and hides it again)
  const shown = () => ev(`!document.querySelector('.lp-panel').classList.contains('min')`);
  const hidden0 = !(await shown());
  await ev(`document.querySelector('#lp-term-btn').click(), true`);
  const on = await shown();
  await ev(`document.querySelector('#lp-term-btn').click(), true`);
  ok(hidden0 && on && !(await shown()), "the terminal is hidden once signed in, and the >_ button shows and hides it", { hidden0, on });
  await shot("5f-opts");
}
if (AGENT === "codex") {
  const log = () => ev(`document.querySelector('#log')?.innerText ?? ''`);
  ok(/mcp config yes/.test(await log()), "Codex is started with the sagebrush MCP server (as -c overrides; the person's config.toml untouched)", (await log()).slice(-200));
  ok(/Ran command/.test(await log()) && /Listed files/.test(await log()) && !/workspace_list|mcp__/.test(await log()), "its shell command and MCP call show as readable tool rows (\"Ran command\", \"Listed files\")", (await log()).slice(-400));
  const first = /thread (stub-thread-\d+)/.exec(await log())?.[1];
  // (await the composer being free again, then a second message: Codex resumes the same thread)
  await until(`!document.querySelector('#send')?.disabled`, 20000);
  await sleep(1000);
  await typeAndSend("again");
  ok(await until(`/stub codex reply to: again/.test(document.querySelector('#log')?.innerText ?? '')`, 60000), "a second message gets its own reply");
  const second = /reply to: again.*?thread (stub-thread-\d+)/s.exec(await log())?.[1];
  ok(first && second === first, "the second message resumes the first one's Codex thread", [first, second]);
  await shot("5b-again");
  // (a steer: Codex in app-server mode takes a message into its running turn (turn/steer), as Claude Code does)
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 30000);
  await typeAndSend("slow one");
  ok(await until(`document.querySelector('#send')?.textContent === 'Steer'`, 10000), "while Codex in browser runs, the composer offers Steer", await ev(`document.querySelector('#send')?.textContent`));
  await typeAndSend("steered");
  ok(await until(`/stub codex reply to: slow one.*steered: steered/s.test(document.querySelector('#log')?.innerText ?? '')`, 30000), "the steer reaches the same Codex turn (its reply quotes it)", (await log()).slice(-300));
  ok(/Delivered to the running turn/.test(await ev(`document.querySelector('#log')?.innerHTML ?? ''`)), "the steer is marked delivered to the running turn");
  // (Stop: turn/interrupt ends the turn; the same Codex process answers the next message)
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 30000);
  await typeAndSend("slow two");
  await until(`document.querySelector('#send')?.textContent === 'Steer'`, 10000);
  await ev(`document.querySelector('#stop')?.click(), true`);
  ok(await until(`[...document.querySelectorAll('.status')].some((x) => x.textContent === 'Interrupted')`, 10000), "Stop interrupts the Codex turn");
  await until(`document.querySelector('#send')?.textContent === 'Send'`, 15000);
  await typeAndSend("after stop");
  ok(await until(`/stub codex reply to: after stop/.test(document.querySelector('#log')?.innerText ?? '')`, 30000), "after Stop, the next message is answered", (await log()).slice(-200));
  await shot("5c-codex-steer");
}
// (Sagebrush's tools, as Claude Code reaches them: the guest's `sagebrush-mcp`, answered by the page over MCP)
{
  const msgs = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "workspace_create", arguments: { path: `/from-${AGENT}.md`, text: "# Hello from Linux\n" } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "workspace_read", arguments: { path: `/from-${AGENT}.md` } } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "workspace_list", arguments: { folder: "/" } } },
    { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "workspace_read", arguments: { path: "/no-such-file" } } },
  ];
  const input = msgs.map((m) => JSON.stringify(m)).join("\n") + "\n";
  const out = await ev(`window.__linuxProto.vm.exec("sagebrush-mcp-${AGENT}", [], { input: ${JSON.stringify(input)} }).then((r) => r.stdout, (e) => "ERR " + e.message)`);
  const lines = String(out).trim().split("\n").map((l) => { try { return JSON.parse(l); } catch { return { bad: l }; } });
  const by = Object.fromEntries(lines.filter((l) => l.id).map((l) => [l.id, l]));
  ok(by[1]?.result?.serverInfo?.name === "sagebrush" && by[2]?.result?.tools?.length === 9, "MCP: sagebrush-mcp in the guest initializes and lists its 9 tools (5 workspace, notebook, run_notebook, latex_build, run_file)", lines.slice(0, 2));
  ok(!by[3]?.result?.isError && new RegExp(`"path":"/from-${AGENT}.md"`).test(by[3]?.result?.content?.[0]?.text ?? ""), "MCP: workspace_create makes a file in the page's workspace", by[3]);
  ok(/Hello from Linux/.test(by[4]?.result?.content?.[0]?.text ?? ""), "MCP: workspace_read gives it back", by[4]);
  ok(new RegExp(`from-${AGENT}\\.md`).test(by[5]?.result?.content?.[0]?.text ?? ""), "MCP: workspace_list shows it", (by[5]?.result?.content?.[0]?.text ?? "").slice(0, 200));
  ok(by[6]?.result?.isError === true, "MCP: a missing file is a tool error, not a crash", by[6]);
  const by_ = await ev(`Promise.resolve(window.__linuxProto.authors("/from-${AGENT}.md")).then((h) => h, (e) => ["ERR " + e.message])`);
  ok(Array.isArray(by_) && by_.length > 0 && by_.every((b) => b === `agent:${AGENT}-in-browser`), `MCP: its change is credited to agent:${AGENT}-in-browser`, by_);
}
// (A3: the sidebar's Files section lists the workspace, and a file opened there opens in the pane beside the chat)
ok(await until(`/from-${AGENT}\\.md/.test(document.querySelector('#side-files-body')?.innerText ?? '')`, 15000), "the sidebar's Files section lists the workspace's files", (await ev(`document.querySelector('#side-files-body')?.innerText ?? ''`)).slice(0, 300));
await ev(`(() => { const el = [...document.querySelectorAll('#side-files-body *')].find((x) => x.children.length === 0 && x.textContent.trim() === 'from-${AGENT}.md'); const row = el?.closest('.frow') ?? el; row?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!el; })()`);
ok(await until(`document.body.classList.contains('has-artifact') && /from-${AGENT}\\.md/.test(document.querySelector('#artifacts')?.textContent ?? '')`, 15000), "a file opened in the sidebar opens in the pane beside the chat", await ev(`document.querySelector('#artifacts')?.textContent?.slice(0, 200) ?? ''`));
await shot("7-sidebar-file");
ok(!/scripted|This preview runs/i.test(await ev(`document.querySelector('#log')?.innerText ?? ''`)), "no scripted demo reply anywhere in the chat");
ok(new RegExp(`${NAME}.*in your browser`).test(await ev(`document.querySelector('#who')?.textContent ?? ''`)), `the header says ${NAME} is in your browser`, await ev(`document.querySelector('#who')?.textContent ?? ''`));
ok((await ev(`document.querySelector('#editor [data-placeholder]')?.dataset.placeholder ?? ''`)) === `Message ${NAME}…`, `the composer says "Message ${NAME}…"`, await ev(`document.querySelector('#editor [data-placeholder]')?.dataset.placeholder ?? ''`));
// (the composer's buttons are its bottom row: below the attach hint, and the mic as tall as Send)
const lay = await ev(`(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const send = r('#send'), hint = r('#attach-hint'), mic = r('#mic'); return { below: send.top >= hint.bottom - 1, mic: mic ? Math.abs(mic.height - send.height) : null }; })()`);
ok(lay.below && (lay.mic === null || lay.mic <= 1), "the composer's buttons sit below the attach hint, the mic as tall as Send", lay);
ok(!logs.some((l) => l.startsWith("exception")), "no page exceptions", logs.slice(-5));
// (B2: after a reload the chat still has its agent (no dialog), and nothing starts until a message is sent)
await send("Page.reload");
ok(await until(`!!document.querySelector('#send')`), "reloaded");
ok(await until(`/${NAME}.*in your browser/.test(document.querySelector('#who')?.textContent ?? '')`, 20000) && !(await ev(`!!document.querySelector('.lp-dlg')`)), "after a reload the chat keeps its agent, with no dialog", await ev(`document.querySelector('#who')?.textContent ?? ''`));
await sleep(3000);
ok(!(await ev(`!!document.querySelector('.lp-panel')`)), "and Linux doesn't start until a message is sent (B2)");
await typeAndSend("after reload");
ok(await until(`/reply to: after reload/.test(document.querySelector('#log')?.innerText ?? '')`, 180000), "a message starts it and is answered", (await ev(`document.querySelector('#log')?.innerText ?? ''`)).slice(-200));
// (B4: in this mode the header's status is the one place to connect: no Connect, no "Use your own Claude", no row
//  in the composer)
ok(await ev(`document.querySelector('#connect').hidden && document.querySelector('#howto').hidden && document.querySelector('#send-hint').hidden`), "the header's status is the only place to choose or connect an agent (B4)");
// (B3: each chat its own agent: a new chat set to the other agent answers from it; the first chat still from its own)
{
  const OTHER = AGENT === "codex" ? "claude" : "codex", OTHER_NAME = OTHER === "codex" ? "Codex" : "Claude", firstChat = await ev(`document.querySelector('#threads .thread.on')?.textContent ?? ''`);
  await ev(`document.querySelector('#new').click(), true`);
  await sleep(500);
  await ev(`document.querySelector('#who').click(), true`);
  ok(await until(`!!document.querySelector('.lp-dlg')`, 5000), "the header's status opens the chat's agent chooser");
  await pickAgent(OTHER === "codex" ? 1 : 0);
  ok(await until(`new RegExp('${OTHER_NAME}.*in your browser').test(document.querySelector('#who')?.textContent ?? '')`, 5000), `the new chat's agent is ${OTHER_NAME}`, await ev(`document.querySelector('#who')?.textContent ?? ''`));
  await typeAndSend("other agent");
  const otherReply = OTHER === "codex" ? "stub codex reply to: other agent" : "stub reply to: other agent";
  ok(await until(`(document.querySelector('#log')?.innerText ?? '').includes(${JSON.stringify(otherReply)})`, 240000), `the new chat is answered by ${OTHER_NAME}`, (await ev(`document.querySelector('#log')?.innerText ?? ''`)).slice(-200));
  await ev(`[...document.querySelectorAll('#threads .thread')].find((b) => b.textContent === ${JSON.stringify(firstChat)})?.click(), true`);
  ok(await until(`new RegExp('${NAME}.*in your browser').test(document.querySelector('#who')?.textContent ?? '')`, 5000), `back in the first chat, its agent is still ${NAME}`, await ev(`document.querySelector('#who')?.textContent ?? ''`));
  await shot("8-per-chat");
}
// (a chat's ⋯ menu: Rename and Pin; pinned chats listed under Pinned)
{
  await ev(`(() => { const r = document.querySelector('#threads .trow'); r.querySelector('.thread-more').click(); return true; })()`);
  await ev(`[...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Rename').click(), true`);
  await ev(`(() => { const i = document.querySelector('#threads .trename'); i.value = 'Renamed chat'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); return true; })()`);
  await ev(`(() => { const r = [...document.querySelectorAll('#threads .trow')].find((x) => x.textContent.includes('Renamed chat')); r.querySelector('.thread-more').click(); return true; })()`);
  await ev(`[...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Pin').click(), true`);
  const side = await ev(`document.querySelector('#threads').innerText`);
  ok(/^Pinned\s+Renamed chat/.test(side.trim()) && /Recent/.test(side), "a chat's ⋯ menu renames and pins it; pinned chats are listed first, under Pinned", side.slice(0, 200));
}
// (C7: the chat shown, which has turns, switched to the other agent: the box (ticked) gives it the conversation so far;
//  a line says so; its first turn gets the conversation before the message. C8: ⋯ Clear: a "Context cleared" line, and
//  the chat's agent sessions forgotten. C1: the handle between Agents and Files resizes the chat list.)
{
  const OTHER2 = AGENT === "codex" ? "claude" : "codex", OTHER2_NAME = OTHER2 === "codex" ? "Codex" : "Claude";
  await ev(`document.querySelector('#who').click(), true`);
  await until(`!!document.querySelector('.lp-two button.lp-opt')`, 5000);
  await ev(`document.querySelectorAll('.lp-two button.lp-opt')[${OTHER2 === "codex" ? 1 : 0}].click(), true`);
  ok(await until(`document.querySelector('.lp-carry input')?.checked === true`, 5000), "switching a chat with turns to the other agent: a box, ticked, offers it the conversation so far (C7)");
  await ev(`document.querySelector('.lp-box button.lp-opt').click(), true`);
  ok(await until(`[...document.querySelectorAll('#log .marker')].some((m) => m.textContent === 'Switched to ${OTHER2_NAME}, which was given the conversation so far')`, 5000), "a line in the chat says the agent switched, with the conversation", await ev(`[...document.querySelectorAll('#log .marker')].map((m) => m.textContent)`));
  await typeAndSend("after the switch");
  ok(await until(`/You are continuing a conversation/.test(document.querySelector('#log')?.innerText ?? '') && /after the switch/.test(document.querySelector('#log')?.innerText ?? '')`, 240000), `${OTHER2_NAME}'s first turn after the switch is given the conversation, then the message`);
  const sessions = () => ev(`(() => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('lp-chat-')) { const c = JSON.parse(localStorage.getItem(k)); if (c.claudeSession || c.codexThread) n++; } } return n; })()`);
  const before = await sessions();
  await ev(`(() => { const r = [...document.querySelectorAll('#threads .trow')].find((x) => x.querySelector('.thread.on')); r.querySelector('.thread-more').click(); return true; })()`);
  ok(await ev(`[...document.querySelectorAll('.tmenu button')].some((b) => b.textContent === 'Clear')`), "the chat's ⋯ menu has Clear (C8)");
  await ev(`[...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clear').click(), true`);
  ok(await until(`[...document.querySelectorAll('#log .marker')].some((m) => m.textContent === 'Context cleared')`, 5000), "Clear: a \"Context cleared\" line; the messages above stay");
  const after = await sessions();
  ok(after === before - 1, "Clear: this chat's agent session is forgotten (a new one at its next message)", [before, after]);
  // (and the agent itself starts over: the next message goes to a new process (Claude's stand-in says its process,
  //  Codex's its thread), not the one that had the conversation)
  //  (read after the message's last mention, its reply's own words: the conversation it was handed quotes earlier ones)
  const who = async (msg) => { const t = await ev(`document.querySelector('#log')?.innerText ?? ''`); const m = /^[\s\S]*?(?:\[process (\d+)\]|thread (stub-thread-\d+))/.exec(t.slice(t.lastIndexOf(msg))); return m ? (m[1] ?? m[2]) : null; };
  const was = await who("after the switch");
  await typeAndSend("after the clear");
  ok(await until(`/after the clear[\\s\\S]*?(\\[process|thread stub-thread)/.test(document.querySelector('#log')?.innerText ?? '')`, 120000), "Clear: the next message is answered");
  const now = await who("after the clear");
  ok(was && now && was !== now, "Clear: the next message goes to a new agent process or thread, not the one before the Clear", [was, now]);
  await shot("10-switch-clear");
  const h0 = await ev(`document.querySelector('#side-agents').getBoundingClientRect().height`);
  await ev(`document.querySelector('#side-split').focus(), true`);
  for (let i = 0; i < 3; i++) await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
  const h1 = await ev(`document.querySelector('#side-agents').getBoundingClientRect().height`);
  ok(h1 > h0 + 40 && Number(await ev(`localStorage.getItem('sb-side-agents-h')`)) > 0, "the handle between Agents and Files makes the chat list taller, and it's kept (C1)", [h0, h1]);
}
// (B1: the Files page has the same sections, its Agents section listing the chats)
await ev(`localStorage.setItem("sagebrush-files-sidebar", "1"), true`);
await send("Page.navigate", { url: `${site}/` });
await until(`!!document.querySelector('#wsfilesbtn, #wssidebar')`, 30000);
await ev(`(() => { const b = document.querySelector('#wssidebar'); if (b?.hidden) document.querySelector('#wsfilesbtn')?.click(); return true; })()`);
ok(await until(`[...document.querySelectorAll('#wssidebar .sec-h')].map((h) => h.textContent).join() === 'Agents,Files' && document.querySelectorAll('#wssidebar .ws-threads .thread').length >= 2`, 20000), "the Files page's sidebar has the same Agents and Files sections, its chats listed", await ev(`document.querySelector('#wssidebar')?.innerText?.slice(0, 300) ?? 'no sidebar'`));
await shot("9-files-page");
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
