// ci: web-hosts.1 order=63 runner=bun chrome
// Signing a host's Claude Code or Codex in from the Agents page, the whole way in headless Chromium against the assembled
// host: Sign in… on the host's page opens the program's own sign-in in a terminal there (page/host-accounts.ts,
// page/host-term.ts, host/src/agents/accounts.ts, host/src/term/terms.ts); the code pasted; the list then says who; one
// that's given up, one stopped, and one still running after a reload. The programs are stand-ins on the PATH.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-signin.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostsi-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-sihome-")), bin = join(home, "bin"), own = join(home, "own");
mkdirSync(bin);
mkdirSync(own);
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ ", STUB_LOG: join(home, "stub.log"), CLAUDE_CONFIG_DIR: own });
// (a stand-in for Claude Code: signed in where its folder has a file "secret"; its sign-in asks for a code, and takes "good")
const SECRET = "sk-canary-0123456789abcdef";
writeFileSync(join(bin, "claude"), `#!/bin/sh
D="$CLAUDE_CONFIG_DIR"
if [ "$1 $2" = "auth status" ]; then
  if [ -e "$D/secret" ]; then echo '{"loggedIn":true,"email":"person@example.com","subscriptionType":"max"}'; exit 0; fi
  echo '{"loggedIn":false}'; exit 1
fi
if [ "$1 $2 $3" = "auth login --claudeai" ]; then
  echo "Open https://example.com/sign-in-here"; printf "Paste the code: "; read code
  [ "$code" = good ] || { echo "Wrong code"; exit 1; }
  echo ${SECRET} > "$D/secret"; echo "Done"; exit 0
fi
[ -e "$D/secret" ] || export STUB_OUT="$0"
exec ${join(STUBS, "claude")} "$@"
`, { mode: 0o755 });
writeFileSync(join(bin, "codex"), `#!/bin/sh\nexec ${join(STUBS, "codex")} "$@"\n`, { mode: 0o755 });
const logs = [];
const H = startHost({ dir: join(home, ".host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, port: 0, programs: { which: (n) => join(bin, n), platform: "none-none" }, log: (s) => logs.push(s) });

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
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };
  globalThis.look = () => ev(`[document.body.innerText.slice(0, 1500), document.querySelector('dialog[open]')?.innerText ?? '', document.querySelector('#host-term')?.innerText ?? ''].join(' -- ')`);

  const D = "document.querySelector('#host-term')";
  const text = `[...document.querySelectorAll('#host-term .ht-body:not([hidden]) .xterm-rows > div')].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("\\n")`;
  const has = (re, ms) => seen(`${re}.test(${text})`, ms);
  const said = `${D}?.querySelector('.ht-say')?.textContent ?? ""`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const btn = (words, at = "document") => `[...${at}.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(words)} && b.offsetParent !== null)`;
  const key = async (k, code, n) => { for (const t of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: k, code, windowsVirtualKeyCode: n, ...(t === "keyDown" && k === "Enter" ? { text: "\r" } : {}) }); };
  const type = async (s) => { await send("Input.insertText", { text: s }); };
  const line = async (s) => { await type(s); await key("Enter", "Enter", 13); };
  const more = async (words) => { await press(`${D}.querySelector('.ht-more')`); await until(`!!${btn(words, D)}`, 3000); await press(btn(words, D)); };
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  exceptions = [];
  await go(`${origin}/agents/?speed=19#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  const heading = `document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .thost-name')`, P = `document.querySelector("dialog.host-page-dlg[open]")`;
  await until(`!!document.querySelector("#threads .thost .conn.on")`);
  const page = async () => { if (!(await ev(`!!${P}`))) await press(heading); await until(`!!${btn("Manage…", P)} || !!${P}?.querySelector(".hp-over.on")`); if (await ev(`!${P}.querySelector(".hp-over.on")`)) await press(btn("Manage…", P)); await until(`!!${P}?.querySelector(".si-acts button")`); };
  const row = (key) => `(${P}?.querySelector('.si-acts [data-key="${key}"]')?.closest(".si-row")?.innerText ?? "")`;
  const signIn = async (key) => { await page(); await until(`${P}.querySelector('.si-acts [data-key="${key}"]')?.textContent === "Sign in…"`, 5000); await press(`${P}.querySelector('.si-acts [data-key="${key}"]')`); };
  // (what a click there would reach: a dialog over it would take it)
  const reached = () => seen(`(() => { const r = ${D}?.querySelector('.ht-body:not([hidden])')?.getBoundingClientRect(); return !!r && !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#host-term'); })()`);

  // ---- a chat with nothing in it yet: said before anything is written, with the way to it; and in its settings
  // (pressed once it stays where it is: a message just drawn still moves what's under it)
  const at = (sel) => ev(`(() => { const e = ${sel}; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const real = async (sel) => { let p = await at(sel); for (let i = 0; i < 20; i++) { await sleep(150); const q = await at(sel), same = q.x === p.x && q.y === p.y; p = q; if (same) break; } for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 }); };
  const c0 = H.chats.create("claude").id;
  await go(`${origin}/agents/?speed=20&chat=${c0}`);
  await until(`/not signed in/.test(document.querySelector("#who").innerText)`, 15000);
  const start = `document.querySelector("#empty-start")`, inStart = `[...${start}.querySelectorAll("button")].find((b) => b.offsetParent)`;
  ok("HS-new-says", await seen(`${start}.offsetParent && ${start}.innerText === "Claude Code isn't signed in on lab box. Sign in"`, 5000) && await ev(`!document.querySelector("#who .conn.on")`), "a chat with nothing in it yet, whose program isn't signed in, says so, with no green dot", await ev(`[${start}.innerText, document.querySelector("#who").innerHTML]`));
  await real(inStart);
  ok("HS-new-opens", await has(/Paste the code:/, 15000), "…its Sign in opens the program's own sign-in", await ev(text));
  await more("Stop the sign-in"); for (let i = 0; i < 100 && H.terms.list({ key: "" }).length; i++) await sleep(50);

  // ---- a chat with it before that
  const c = H.chats.create("claude").id, log = `document.querySelector("#log").innerText`, inLog = (words) => `[...document.querySelectorAll("#log button")].find((b) => b.textContent === ${JSON.stringify(words)})`;

  H.chats.send(c, { id: "s1", text: "words that wait" });
  await go(`${origin}/agents/?speed=20&chat=${c}`);
  const SAYS = "Claude Code isn't signed in on lab box. Your message waits until it is.";
  ok("HS-chat-says", await seen(`${log}.includes(${JSON.stringify(SAYS)})`) && await ev(`document.querySelectorAll("#log .turn-error").length === 1 && !/\\/login|Error:|Not logged in/.test(${log})`), "a message to a program that isn't signed in: says so, once", await ev(log));
  ok("HS-chat-offers", await ev(`!!${inLog("Sign in")} && !!${inLog("Try again")}`), "…with Sign in, and Try again", await ev(log));
  await real(inLog("Sign in"));
  ok("HS-opens", await has(/Paste the code:/, 15000) && await reached(), "Sign in… opens the program's own sign-in in a terminal, in front of all else", await ev(text));
  ok("HS-tab", await ev(`${D}.querySelector('.ht-tab').textContent === "Sign in to Claude Code" && document.activeElement === ${D}.querySelector('.ht-body:not([hidden]) textarea')`), "its tab says which, and it has the keyboard");
  await line("good");
  ok("HS-done", await seen(`/^Signed in\\./.test(${said})`), "the code pasted: it says so", await ev(said));
  ok("HS-chat-goes-on", await seen(`/stub reply to: words that wait/.test(${log})`) && await ev(`!${inLog("Sign in")} && !${log}.includes("waits until")`), "…and the chat's message runs by itself", await ev(log));
  // (in that chat it's gone, and the settings say whose it is)
  await go(`${origin}/agents/?speed=20&chat=${c0}`);
  ok("HS-new-in", await seen(`!${start}.offsetParent && !!document.querySelector("#who .conn.on") && !document.querySelector("#log .turn")`, 8000), "signed in: that chat says nothing of it, its dot green", await ev(`document.querySelector("#who").innerHTML`));
  await press(`document.querySelector("#who")`); await until(`!!document.querySelector("dialog.host-chat-dlg")`, 5000);
  ok("HS-settings-who", await seen(`document.querySelector("dialog.host-chat-dlg .hcs-who")?.textContent === "Runs as person@example.com, max."`, 5000), "…and its settings say which account it runs as", await ev(`document.querySelector("dialog.host-chat-dlg").innerText`));
  await press(btn("Cancel", `document.querySelector("dialog.host-chat-dlg")`));
  await page();
  ok("HS-who", await seen(`/person@example\\.com, max/.test(${row("claude/default")})`) && existsSync(join(own, "secret")), "the host's list says who, without being asked again", await ev(row("claude/default")));

  // ---- one added (its sign-in opens by itself), its code wrong, then right
  await press(btn("Add a sign-in", P));
  await until(`!!${P}.querySelector('[data-key="add-name"]')`);
  await ev(`(${P}.querySelector('[data-key="add-name"]').focus(), true)`);
  await line("work");
  await until(`${D}.querySelector(".ht-tab[aria-selected=true]")?.textContent === "Sign in to Claude Code: work"`);
  await has(/Paste the code:/, 15000);
  await line("bad");
  ok("HS-wrong", await seen(`/ended without signing in \\(1\\)/.test(${said})`), "a wrong code: it ended without signing in", await ev(said));
  await signIn("claude/work");
  await has(/Paste the code: *$/m, 15000);
  // ---- a reload in the middle
  await ev(`(window.before = 1, true)`);
  await send("Page.reload");
  await until(`window.before === undefined && document.readyState === "complete" && !!document.querySelector("#threads .thost .conn.on")`);
  await signIn("claude/work");
  ok("HS-reload", await has(/Paste the code:/, 15000) && H.terms.list({ key: "" }).filter((t) => t.kind === "sign-in").length === 1, "a reload in the middle: Sign in… goes on with the same one", await ev(text));
  await line("good");
  // (what was typed, or its end, may be what didn't get there: told apart from a list that isn't there yet)
  ok("HS-second-done", await seen(`/^Signed in\\./.test(${said})`), "…the code pasted there: it says so", { said: await ev(said), shown: (await ev(text)).trim().slice(-160), keyboard: await ev(`document.activeElement?.className`), running: H.terms.list({ key: "" }).map((t) => t.kind) });
  await page();
  ok("HS-second", await seen(`/person@example\\.com, max/.test(${row("claude/work")})`), "…and it signs that one in", await ev(row("claude/work")));

  // ---- stopped
  await press(btn("Add a sign-in", P));
  await until(`!!${P}.querySelector('[data-key="add-name"]')`);
  await ev(`(${P}.querySelector('[data-key="add-name"]').focus(), true)`);
  await line("third");
  await until(`${D}.querySelector(".ht-tab[aria-selected=true]")?.textContent === "Sign in to Claude Code: third"`);
  await has(/Paste the code:/, 15000);
  await more("Stop the sign-in");
  for (let i = 0; i < 100 && H.terms.list({ key: "" }).length; i++) await sleep(50);
  ok("HS-stop", H.terms.list({ key: "" }).length === 0 && await ev(`!${D}.innerText.includes("third")`), "Stop the sign-in ends it on the host, and its tab goes");

  // ---- stopped with another page of this browser showing it too (stood in for at the host)
  await signIn("claude/third");
  await has(/Paste the code:/, 15000);
  {
    const t = [...H.terms.terms.values()].find((x) => x.kind === "sign-in"), told = [];
    H.terms.attach({ id: "other", key: t.dev, notify: (m, p) => { told.push([m, p]); return true; }, onClose: () => {} }, t.id, 0);
    await until(`/Open in 2 windows/.test(${said})`, 5000);
    await more("Stop the sign-in");
    for (let i = 0; i < 100 && !told.some(([m]) => m === "term.exit"); i++) await sleep(50);
    ok("HS-stop-two", H.terms.list({ key: "" }).length === 0 && told.some(([m, p]) => m === "term.exit" && /ended by the person/.test(p.why)), "Stop ends it though another page shows it too, which is told", [H.terms.list({ key: "" }), told.at(-1)]);
    for (let i = 0; i < 100 && H.terms.dying.size; i++) await sleep(50);
    ok("HS-stop-gone", (() => { try { process.kill(t.p.pid, 0); return false; } catch { return true; } })(), "…and its program is gone");
  }
  // ---- stopped while the host still looks it up
  {
    const give = H.terms.o.signIn;
    let asked = 0, given = 0;
    H.terms.o.signIn = async (...a) => { asked++; await sleep(1200); const r = await give(...a); given++; return r; };
    await signIn("claude/third");
    await until(`${D}.querySelector(".ht-tab[aria-selected=true]")?.textContent === "Sign in to Claude Code: third"`);
    for (let i = 0; i < 100 && !asked; i++) await sleep(20);
    await more("Stop the sign-in");
    const early = given === 0;
    for (let i = 0; i < 100 && !given; i++) await sleep(50);
    await sleep(500);
    H.terms.o.signIn = give;
    ok("HS-stop-early", asked === 1 && early && H.terms.list({ key: "" }).length === 0, "Stop while it's still being opened: it never starts", { asked, early, now: H.terms.list({ key: "" }) });
  }

  // ---- a reload, and stopped as the page joins it again (a slow answer)
  await signIn("claude/third");
  await has(/Paste the code:/, 15000);
  {
    const attach = H.terms.attach;
    let joined = 0;
    // (answered as ever, but the page is told late: as on a slow link; the page joins it by itself)
    H.terms.attach = function (...a) { joined++; const r = attach.apply(this, a); return new Promise((y) => setTimeout(() => y(r), 1500)); };
    await ev(`(window.before = 1, true)`);
    await send("Page.reload");
    await until(`window.before === undefined && document.readyState === "complete" && !!document.querySelector("#threads .thost .conn.on")`);
    await signIn("claude/third");
    await until(`${D}?.querySelector(".ht-tab[aria-selected=true]")?.textContent === "Sign in to Claude Code: third"`);
    for (let i = 0; i < 100 && !joined; i++) await sleep(20);
    await more("Stop the sign-in");
    await sleep(2200);
    H.terms.attach = attach;
    ok("HS-stop-joining", joined === 1 && H.terms.list({ key: "" }).length === 0, "Stop as the page joins it again after a reload: it ends", { joined, now: H.terms.list({ key: "" }) });
  }

  const seenAll = await ev(`document.documentElement.outerHTML + JSON.stringify(localStorage) + JSON.stringify(sessionStorage)`);
  ok("HS-secret", !seenAll.includes(SECRET) && !logs.join().includes(SECRET) && !/sign-in-here|good|Paste/.test(logs.join()), "the credential is in no page, and it and what was typed in no log");
  ok("HS-errors", exceptions.length === 0, "no error in the page", exceptions);
  code = fails ? 1 : 0;
} catch (e) {
  console.log(String(e?.stack ?? e));
  try { console.log("shown:", await globalThis.look?.()); } catch {}
  code = 1;
} finally {
  console.log(fails || code ? `host sign-in page: ${fails} of ${checks} FAILED${code && !fails ? " (stopped early)" : ""}` : `host sign-in page: all ${checks} passed`);
  H.stop(); chrome.kill(); server.kill();
  for (const d of [home, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(code);
}
