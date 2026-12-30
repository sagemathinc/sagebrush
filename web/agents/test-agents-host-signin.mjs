// ci: web-hosts.1 order=63 runner=bun chrome
// Signing a host's Claude Code or Codex in from the Agents page, the whole way in headless Chromium against the assembled
// host: Sign in… on the host's page opens the program's own sign-in in a terminal there (page/host-accounts.ts,
// page/host-term.ts, host/src/agents/accounts.ts, host/src/term/terms.ts); the code pasted; the list then says who; one
// that's given up, one stopped, and one still running after a reload. The programs are stand-ins on the PATH.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-signin.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { asksAgain, CODE_SITES, deviceCode, signInLink } from "./page/sign-in-card.ts";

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
const SECRET = "sk-canary-0123456789abcdef", GOOD = "made-up-code-0123456789#made-up-state-0123456789";
writeFileSync(join(bin, "claude"), `#!/bin/sh
D="$CLAUDE_CONFIG_DIR"
if [ "$1 $2" = "auth status" ]; then
  if [ -e "$D/secret" ] && [ -e "$D/unnamed" ]; then echo '{"loggedIn":true}'; exit 0; fi
  if [ -e "$D/secret" ]; then echo '{"loggedIn":true,"email":"person@example.com","subscriptionType":"max"}'; exit 0; fi
  echo '{"loggedIn":false}'; exit 1
fi
if [ "$1 $2 $3" = "auth login --claudeai" ] && [ -e "${home}/linked" ]; then
  U="https://claude.ai/oauth/authorize?code=true&state=made-up-state-0123456789"
  printf 'If the browser did not open, visit:\\n\\033]8;;%s\\007%s\\033]8;;\\007\\n\\nPaste code here if prompted > ' "$U" "$U"; read code
  # (one that asks again in the same run: "twice"; with a link of its own, "anew"; or says nothing and waits for another, "silent")
  while [ "$code" != "${GOOD}" ]; do
    if [ -e "${home}/silent" ]; then read code; continue; fi
    echo "That code wasn't accepted: $code"
    [ -e "${home}/anew" ] && echo "Visit: $U-anew"
    [ -e "${home}/twice" ] || exit 1
    printf 'Paste code here if prompted > '; read code
  done
  echo ${SECRET} > "$D/secret"; echo "Done"; exit 0
fi
if [ "$1 $2 $3" = "auth login --claudeai" ]; then
  echo "Open https://example.com/sign-in-here"; printf "Paste the code: "; read code
  [ "$code" = good ] || { echo "Wrong code"; exit 1; }
  echo ${SECRET} > "$D/secret"; echo "Done"; exit 0
fi
[ -e "$D/secret" ] || export STUB_OUT="$0"
exec ${join(STUBS, "claude")} "$@"
`, { mode: 0o755 });
writeFileSync(join(bin, "codex"), `#!/bin/sh
[ -e "${home}/codex-in" ] || export STUB_SIGNED_IN=0
# (as Codex prints it: its link, its code, and nothing more till that is entered there)
if [ "$1 $2" = "login --device-auth" ]; then
  printf '\\nWelcome to Codex [v\\033[90m0.0.0\\033[0m]\\n\\n1. Open this link in your browser and sign in to your account\\n   \\033[94mhttps://auth.openai.com/codex/device\\033[0m\\n\\n2. Enter this one-time code \\033[90m(expires in 15 minutes)\\033[0m\\n   \\033[94mMADE-UP123\\033[0m\\n\\n'
  while [ ! -e "${home}/entered" ]; do sleep 0.1; done
  [ "$(cat "${home}/entered")" = no ] && { echo "device auth timed out after 15 minutes" >&2; exit 1; }
  touch "${home}/codex-in"; echo "Successfully logged in"; exit 0
fi
exec ${join(STUBS, "codex")} "$@"\n`, { mode: 0o755 });
const logs = [];
const hostOpts = { name: "lab box", home, origins: [origin], site: origin, port: 0, programs: { which: (n) => join(bin, n), platform: "none-none" }, log: (s) => logs.push(s) };
let H = startHost({ ...hostOpts, dir: join(home, ".host"), work: join(home, "work") });
let H2;
// (the way to it from the page, cut and refused while `down`)
const link = { down: false, socks: new Set() };
const pass = (s) => { if (!s.up || !s.q?.length) return; const n = s.write(s.q); s.q = s.q.subarray(Math.max(0, n)); };
const to = (s, d) => { s.q = Buffer.concat([s.q ?? Buffer.alloc(0), d]); pass(s); };
const way = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
  open(c) { if (link.down) { c.end(); return; } link.socks.add(c); c.up = true; c.early = []; void Bun.connect({ hostname: "127.0.0.1", port: H.transport.loopbackPort, socket: { open(h) { h.up = true; h.peer = c; c.peer = h; for (const d of c.early) to(h, d); }, data(h, d) { to(c, d); }, drain: pass, close() { c.end(); } } }).catch(() => c.end()); },
  data(c, d) { if (c.peer) to(c.peer, d); else c.early?.push(Buffer.from(d)); }, drain: pass, close(c) { link.socks.delete(c); c.peer?.end(); } } });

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
  const pair = new URLSearchParams(H.transport.pairing().query);
  for (const [k, v] of [...pair]) if (v === String(H.transport.loopbackPort)) pair.set(k, String(way.port));
  await go(`${origin}/agents/?speed=19#${pair}`);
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
  const start = `document.querySelector("#empty-start")`, inStart = `[...${start}.querySelectorAll("button")].find((b) => b.offsetParent)`;
  // (one just made with New chat, which its host doesn't know yet: Claude Code's, as Codex isn't signed in there either;
  //  before any other chat there was shown)
  await real(`document.querySelector("#new")`);
  await until(`!!document.querySelector(".new-menu .on-host")`, 5000);
  await real(`[...document.querySelectorAll(".new-menu .on-host")].find((b) => /lab box/.test(b.textContent))`);
  await until(`!document.querySelector(".new-menu")`, 5000);
  ok("HS-draft-says", await seen(`${start}.offsetParent && ${start}.innerText === "Claude Code isn't signed in on lab box. Sign in"`, 5000) && H.chats.list().length === 0, "a chat just made says so too, before its host has it", await ev(`${start}.innerText`));
  await real(inStart);
  ok("HS-draft-opens", await has(/Paste the code:/, 15000) && H.terms.list({ key: "" }).length === 1, "…and its Sign in opens the sign-in", await ev(text));
  await more("Stop the sign-in"); for (let i = 0; i < 100 && H.terms.list({ key: "" }).length; i++) await sleep(50);
  const c0 = H.chats.create("claude").id;
  await go(`${origin}/agents/?speed=20&chat=${c0}`);
  await until(`/not signed in/.test(document.querySelector("#who").innerText)`, 15000);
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

  // ---- a sign-in that prints a link of the program's own site: a button for it, and one field for the code
  {
    const U = "https://claude.ai/oauth/authorize?code=true&state=made-up", C = CODE_SITES.claude, ask = "Paste code here if prompted > ", osc = (u) => `\x1b]8;;${u}\x07${u.slice(0, 20)}\r\n${u.slice(20)}\x1b]8;;\x07`;
    const is = (id, out, want, msg) => ok(id, signInLink(out, C) === want, msg, signInLink(out, C));
    is("HS-link-marked", `visit:\n${osc(U)}\n${ask}`, U, "the link as the program marks it is whole, though it's drawn on two lines");
    is("HS-link-plain", `visit:\r\n\x1b[2m${U}\x1b[0m\r\n${ask}`, U, "…and one that isn't marked, on a line of its own");
    is("HS-link-early", `visit:\r\n${U}\r\n`, undefined, "none before it asks for the code");
    is("HS-link-broken", `visit:\r\n${U.slice(0, 40)}\r\n${U.slice(40)}\r\n${ask}`, null, "none where the program broke it over two lines");
    for (const [i, u] of ["https://example.com/oauth?state=1", "https://claude.ai.example.com/?state=1", "https://claude.ai@example.com/", "http://claude.ai/oauth"].entries()) is(`HS-link-else-${i}`, `visit:\n${osc(u)}\r\n${u}\r\n${ask}`, null, `none for ${u}`);

    const asks = (...parts) => { const f = asksAgain(); return parts.map((p) => f(new TextEncoder().encode(p))).join(); };
    const again = [asks("my-code\r\nNot accepted.\r\nPaste co", "de here > "), asks("Paste code here > my-code", "\r\n"), asks("x\r\nVisit: https://claude.ai/", "\r\nPaste the code: "), asks("x\r\nSigning in\r\nppaste code")];
    ok("HS-asks", again.join("|") === ",again|,|,new link|again", "asked again: known also where the words come in two parts, not from the line the code is on, and with a new link", again);

    writeFileSync(join(home, "linked"), "");
    const had = readdirSync(home, { recursive: true }).map(String).filter((p) => /(^|\/)secret$/.test(p));
    const card = `${D}.querySelector(".ht-signin:not([hidden])")`, field = `${card}?.querySelector("input")`, hint = `${card}?.querySelector(".ht-hint:not(.ht-care)")?.textContent`;
    const begun = () => H.terms.list({ key: "" }).length;
    await press(btn("Add a sign-in", P));
    await until(`!!${P}.querySelector('[data-key="add-name"]')`);
    await ev(`(${P}.querySelector('[data-key="add-name"]').focus(), true)`);
    await line("linked");
    ok("HS-card", await seen(`${card}?.querySelector("a")?.textContent === "1. Open claude.ai"`, 15000) && await ev(`(() => { const a = ${card}.querySelector("a"); return a.href === "https://claude.ai/oauth/authorize?code=true&state=made-up-state-0123456789" && a.target === "_blank" && /noopener/.test(a.rel) && ${field}.autocomplete === "off"; })()`), "a button that opens the link, and a field for the code", await ev(`${card}?.outerHTML`));
    ok("HS-card-seen", await ev(`[...${card}.querySelectorAll("a, input, button")].every((e) => { const r = e.getBoundingClientRect(); return r.height >= 40 && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })`) && await has(/Paste code here/), "both in sight, with the terminal below them");
    const give = async (words) => { await ev(`(${field}.focus(), true)`); await line(words); };
    await give("not a code");
    ok("HS-card-not-it", await seen(`/doesn't look like the code/.test(${hint})`, 3000) && begun() === 1, "words that are no code aren't sent", await ev(hint));
    await ev(`(Object.assign(${field}, { value: "" }), true)`);
    await give("made-up-wrong-0123456789#made-up");
    ok("HS-card-wrong", await seen(`/ended without signing in/.test(${said})`) && await ev(`!${card}`) && await seen(`!!${btn("Try again", D)}`, 3000), "a code that doesn't fit: it ends, with Try again", await ev(said));
    await press(btn("Try again", D));
    ok("HS-card-again", await seen(`!!${field} && ${field}.value === "" && !${field}.disabled`, 15000) && begun() === 1, "…which begins another, its field empty");
    // (a phone's width)
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });
    ok("HS-card-phone", await seen(`(() => { const w = ${D}.getBoundingClientRect(); return [...${card}.querySelectorAll("a, input, button")].every((e) => { const r = e.getBoundingClientRect(); return r.left >= w.left && r.right <= w.right && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }); })()`, 5000), "on a phone's width all of it is in sight", await ev(`[...${card}.querySelectorAll("a, input, button")].map((e) => JSON.stringify(e.getBoundingClientRect()))`));
    if (process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    // (not connected)
    link.down = true; for (const s of link.socks) { s.peer?.terminate?.(); s.terminate?.(); }
    await until(`/reconnecting/.test(${said})`);
    await give(GOOD);
    ok("HS-card-away", await seen(`/^Not sent: lab box isn't connected now/.test(${hint})`, 3000) && await ev(`${field}.value === ${JSON.stringify(GOOD)} && !${field}.disabled`), "not connected: the code isn't taken, it says so, and the code stays in the field", await ev(hint));
    link.down = false;
    ok("HS-card-back", await seen(`!/reconnecting/.test(${said})`, 25000) && (await sleep(500), begun() === 1) && !/code-0123/.test(await ev(text)) && await ev(`${field}.value === ${JSON.stringify(GOOD)}`), "connected again: it's still in the field, and wasn't sent by itself", await ev(text));
    await ev(`(Object.assign(${field}, { value: "" }), true)`);

    // (a program that asks again in the same run)
    writeFileSync(join(home, "twice"), "");
    await give("made-up-wrong-0123456789#made-up");
    ok("HS-card-twice", await seen(`/^It asks for a code again\\. Copy all of it/.test(${hint})`, 5000) && await ev(`!${field}.disabled && ${field}.value === "" && !!${card}.querySelector("a:not([hidden])")`) && begun() === 1, "refused, and asked again in the same run: the field is open and empty, and the link still there", await ev(`${card}?.outerHTML`));
    writeFileSync(join(home, "anew"), "");
    await give("made-up-older-0123456789#made-up");
    ok("HS-card-anew", await seen(`/^It asks for a code again\\. There is a new link in the terminal/.test(${hint})`, 5000) && await ev(`!${field}.disabled && ${card}.querySelector("a").offsetParent === null`), "…with a new link: the button of the old one is gone, and it says where the new one is", await ev(hint));
    writeFileSync(join(home, "silent"), "");
    await give("made-up-slow-0123456789#made-up");
    const shut = await seen(`${hint} === "Signing in…" && ${field}.disabled`, 3000);
    ok("HS-card-slow", shut && await seen(`/^No answer yet/.test(${hint}) && !${field}.disabled`, 25000) && begun() === 1, "no answer at all: after 20 seconds another code can be given", await ev(hint));
    for (const f of ["twice", "anew", "silent"]) rmSync(join(home, f));
    await give(GOOD);
    ok("HS-card-done", await seen(`/^Signed in\\./.test(${said})`) && await ev(`!${card}`), "the code that fits: signed in, and the card is gone", await ev(said));
    ok("HS-card-kept-nowhere", !(await ev(`JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + [...document.querySelectorAll("input, textarea")].map((e) => e.value).join()`)).includes("made-up-code") && !logs.join().includes("made-up-code"), "the code is in no field, storage or log");
    rmSync(join(home, "linked"));

    // ---- Codex's, the other way round: it shows a code, to be entered at its link
    const O = CODE_SITES.codex, shows = (u, c = "MADE-UP123") => `1. Open this link\r\n   \x1b[94m${u}\x1b[0m\r\n\r\n2. Enter this one-time code \x1b[90m(expires in 15 minutes)\x1b[0m\r\n   \x1b[94m${c}\x1b[0m\r\n`, V = "https://auth.openai.com/codex/device";
    const dev = [deviceCode(shows(V), O), deviceCode(shows(V).slice(0, -8), O), deviceCode(shows("https://auth.openai.com.example.com/"), O), deviceCode(shows("https://claude.ai/"), O)];
    ok("HS-dev-read", JSON.stringify(dev) === JSON.stringify([{ url: V, code: "MADE-UP123" }, undefined, null, null]), "its link and code are read once both are whole, and only a link of its own maker's", dev);
    await signIn("codex/default");
    ok("HS-dev-card", await seen(`${card}?.querySelector("code")?.textContent === "MADE-UP123" && ${card}.querySelector("a").href === ${JSON.stringify(V)} && ${card}.querySelector("a").textContent === "2. Open auth.openai.com"`, 15000) && await ev(`!${field}`), "a button that copies the code, one that opens the link, and no field", await ev(`${card}?.outerHTML`));
    await send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    await real(`${card}.querySelector("button")`);
    ok("HS-dev-copy", await seen(`${card}.querySelector("button").textContent === "Copied"`, 3000) && await ev(`navigator.clipboard.readText()`) === "MADE-UP123", "…which copies it", await ev(`${card}.innerText`));
    const care = `${card}?.querySelector(".ht-care")?.textContent === "Enter it only if you started this sign-in yourself just now, and give it to nobody."`;
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });
    ok("HS-dev-phone", await seen(`${care} && ${card}.scrollHeight <= ${card}.clientHeight && ${D}.querySelector(".ht-body:not([hidden])").clientHeight > 80 && [...${card}.querySelectorAll("a, code, button, p")].every((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })`, 5000), "on a phone's width all of it is in sight, with whom the code is for, and the terminal below", await ev(`[${card}.scrollHeight, ${card}.clientHeight, ${D}.querySelector(".ht-body:not([hidden])").clientHeight, ${card}.innerText]`));
    if (process.env.SHOT) { await sleep(300); writeFileSync(process.env.SHOT.replace(".png", "-codex.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64")); }
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    // (a browser that refuses, then a page that has no clipboard)
    const copies = async (its) => { await ev(`(Object.defineProperty(navigator, "clipboard", { configurable: true, value: ${its} }), getSelection().removeAllRanges(), true)`); await real(`${card}.querySelector("button")`); await sleep(100); return ev(`[${card}.querySelector("button").textContent, ${hint}.slice(0, 34), getSelection().toString().trim()].join("|")`); };
    const no = [await copies(`{ writeText: () => Promise.reject(new Error("no")) }`), await copies("undefined")], yes = await copies(`{ writeText: async () => {} }`);
    ok("HS-dev-no-copy", no.every((x) => x === "1. Copy the code|This browser didn't allow copying:|MADE-UP123") && yes.startsWith("Copied|Sign in there") && await ev(care), "it can't be copied: said, the code selected, and no \"Copied\" left from before; copied after all, the first words are back", [no, yes]);
    await ev(`(delete navigator.clipboard, true)`);
    writeFileSync(join(home, "entered"), "no");
    ok("HS-dev-late", await seen(`/ended without signing in/.test(${said}) && !${card} && !!${btn("Try again", D)}`, 5000), "the code grown old: it ends, with Try again", await ev(said));
    rmSync(join(home, "entered"));
    await press(btn("Try again", D));
    await seen(`${card}?.querySelector("code")?.textContent === "MADE-UP123"`, 15000);
    writeFileSync(join(home, "entered"), "yes");
    ok("HS-dev-done", await seen(`/^Signed in\\./.test(${said}) && !${card}`, 5000), "entered there: signed in, and the card is gone", await ev(said));
    for (const f of ["entered", "codex-in"]) rmSync(join(home, f));
    await page();
    // (signed in no more: the rows below count who is)
    for (const p of readdirSync(home, { recursive: true }).map(String)) if (/(^|\/)secret$/.test(p) && !had.includes(p)) rmSync(join(home, p));
  }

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

  // ---- one added by a name, whose program doesn't say whose it is; then nobody signed in, on two hosts of one name
  const secrets = () => readdirSync(home, { recursive: true }).map(String).filter((p) => /(^|\/)secret$/.test(p)).map((p) => join(home, p));
  rmSync(join(own, "secret"));
  const left = secrets();
  for (const s of left) writeFileSync(join(dirname(s), "unnamed"), "");
  // (its host started anew, so that it asks them again)
  const again = async () => { const port = H.transport.loopbackPort; H.stop(); H = startHost({ ...hostOpts, dir: join(home, ".host"), work: join(home, "work"), port }); await sleep(300); };
  await again();
  await go(`${origin}/agents/?speed=21&chat=${c0}`);
  await until(`!!document.querySelector("#who .conn.on")`, 25000);
  await press(`document.querySelector("#who")`); await until(`!!document.querySelector("dialog.host-chat-dlg")`, 5000);
  ok("HS-settings-name", left.length === 1 && await seen(`document.querySelector("dialog.host-chat-dlg .hcs-who")?.textContent === "Runs as work."`, 8000), "a sign-in whose program doesn't say whose it is: the settings have the name it was added under", [left.length, await ev(`document.querySelector("dialog.host-chat-dlg").innerText`)]);
  await press(btn("Cancel", `document.querySelector("dialog.host-chat-dlg")`));
  for (const s of left) rmSync(s);
  await again();
  H2 = startHost({ ...hostOpts, dir: join(home, ".host2"), work: join(home, "work2") });
  const there = H2.chats.create("claude", "There").id, item = (id) => `document.querySelector('#threads .thread[data-thread="${id}"]')`;
  await go(`${origin}/agents/?speed=19#${H2.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  await until(`!!${item(there)}`, 15000);
  const lacks = `${start}.offsetParent && ${start}.innerText === "Claude Code isn't signed in on lab box. Sign in"`;
  await go(`${origin}/agents/?speed=20&chat=${there}`);
  await until(lacks, 15000);
  await go(`${origin}/agents/?speed=21&chat=${c0}`);
  await until(`${lacks} && !!${item(there)}`, 15000);
  await real(item(there));
  await until(`location.search.includes(${JSON.stringify(there)}) && ${lacks}`, 8000);
  await real(inStart);
  const one = await has(/Paste the code:/, 15000), where = [H.terms.list({ key: "" }).length, H2.terms.list({ key: "" }).length];
  ok("HS-two-hosts", one && where[0] === 0 && where[1] === 1, "two hosts of one name: Sign in opens on the one of the chat that's shown", where);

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
  way.stop(true); H.stop(); H2?.stop(); chrome.kill(); server.kill();
  for (const d of [home, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(code);
}
