// ci: web-artifacts.1 order=24 runner=bun chrome
// The next UI's chat polish (page landing N6a, page/chat-polish.ts): smart paste in the composer, a code block in the
// person's message boxed with the copy button over it, Retry on an interrupted turn, the chat's ⋯ menu (by right-click
// and keys too) with Clone… and Clear context… (and "/clear"), and Escape, which stops a running turn only from the
// composer with nothing open (William, Dec 17: a turn "Interrupted" he never stopped). The classic UI (the default)
// shows none of it, as before. Also the chats' titles and which chats are listed (agent-chat/title.ts, page/sidebar.ts),
// and a turn's finished tool calls as one line of steps (agent-chat/view.ts). The scripted agent answers; an open
// model's chat is one kept in the chats' store, its model a stand-in for OpenRouter on this computer, which keeps what
// each request held.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-chat-polish.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const STORE = "sagebrush-agents-preview-v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- smart paste's guess, apart from the page (smart-paste.ts's pure part)
{
  const { guessLanguage, pasteChoices, fenced, isBlockPaste, inOpenBlock } = await import("../workspace/agent-chat/smart-paste.ts");
  const py = "import numpy as np\n\ndef f(x):\n    return np.sin(x)\n";
  ok("SP-guess", guessLanguage(py)?.id === "python" && guessLanguage("\\begin{align}\n  x &= \\frac{1}{2}\n\\end{align}")?.id === "latex" && guessLanguage('{"a": [1, 2]}')?.id === "json" && guessLanguage("R.<x> = PolynomialRing(QQ)\nf = x^2 + 1\nf.factor()")?.id === "sage", "the language guessed: Python, LaTeX, JSON, Sage");
  const prose = pasteChoices("Dear William,\nthe proof works.\nBest");
  ok("SP-choices", pasteChoices(py).default === "lang" && pasteChoices(py).choices.join() === "markdown,code,lang" && prose.default === "markdown" && !prose.lang, "code: its language first; prose: Markdown", { py: pasteChoices(py), prose });
  ok("SP-fence", fenced("a ``` b\nc", "text") === "````text\na ``` b\nc\n````" && fenced("x", "", "before", "after") === "\n```\nx\n```\n", "a fence longer than any run of backticks in it, on lines of its own");
  const fence = "```py\nx = 1\n";
  ok("SP-open-block", !inOpenBlock("") && !inOpenBlock("Look at this:\n") && inOpenBlock("Look at this:\n```py\n") && inOpenBlock(fence) && !inOpenBlock(fence + "```\n") && !inOpenBlock(fence + "```\nand then\n") && inOpenBlock(fence + "```\n~~~\n") && inOpenBlock("so\n$$\nx") && !inOpenBlock("$$\nx\n$$\n"), "a block still open where the paste goes, not one the field starts with");
  ok("SP-threshold", !isBlockPaste("one short line") && isBlockPaste("two\nlines") && isBlockPaste("x".repeat(400)), "the bar for two lines or a long one only");
}

// ---- a clone's summary: what was sent and answered; never a note, a message still queued, or the chat's title
{
  const { clonePreamble } = await import("./chat-clone.ts");
  const u = (id, text, mode = "sent") => ({ kind: "user", id, text, mode, time: 1 });
  const t = { id: "t", title: "NOTE-ONLY", artifacts: [], applied_seq: 0, entries: [u("n", "NOTE-ONLY", "note"), u("a", "PUBLIC"), { kind: "turn", turn_id: "T", parts: [{ kind: "message", id: "m", revision: 1, text: "ANSWER" }], tools: {}, attention: {} }, u("q", "UNSENT", "queued")] };
  const pre = clonePreamble(t, 3);
  const since = clonePreamble({ ...t, entries: [...t.entries.slice(0, 3), { ...u("c", "Context cleared", "note"), marker: "context-cleared" }, u("b", "SINCE")] }, 3);
  ok("CL-summary-cleared", /SINCE/.test(since) && !/PUBLIC|ANSWER/.test(since), "…nor anything from before the last \"Context cleared\" line", since);
  const turn = (id, answers, text) => ({ kind: "turn", turn_id: id, answers, parts: [{ kind: "message", id: "m" + id, revision: 1, text }], tools: {}, attention: {} });
  const q3 = { ...t, entries: [u("a", "ASK-A"), turn("1", "a", "SAID-A"), u("b", "ASK-B"), u("c", "ASK-C"), turn("2", "b", "SAID-B"), turn("3", "c", "SAID-C")] };
  ok("CL-summary-queued", /ASK-C[^]*SAID-C/.test(clonePreamble(q3, 1)) && !/ASK-B|SAID-B|SAID-A/.test(clonePreamble(q3, 1)) && /ASK-B[^]*SAID-B[^]*ASK-C[^]*SAID-C/.test(clonePreamble(q3, 2)), "messages queued behind one another: each exchange its own message and answer", clonePreamble(q3, 1));
  const marked = { ...q3, entries: q3.entries.map((e) => (e.answers ? { ...e, answers: "sbp.6." + e.answers } : e)) };
  ok("CL-summary-marked", clonePreamble(marked, 1) === clonePreamble(q3, 1) && clonePreamble(marked, 2) === clonePreamble(q3, 2), "…also where a message is still under the id it had before it went out with a note", clonePreamble(marked, 1));
  // (both sent before the clear and answered after it, the second stopped and tried again: its turns name it by either id)
  const clear = { ...u("cl", "Context cleared", "note"), marker: "context-cleared" };
  for (const [first, again, id] of [["sbp.6.b", "b", "sbp.6.b"], ["b", "sbp.6.b", "sbp.6.b"], ["b", "b", "b"]]) {
    const re = { ...t, entries: [u("a", "ASK-A"), u(id, "ASK-B"), clear, turn("1", "a", "SAID-A"), turn("2", first, "PART-B"), turn("3", again, "SAID-B")] };
    ok("CL-summary-again", /ASK-A[^]*SAID-A[^]*ASK-B[^]*PART-B[^]*SAID-B/.test(clonePreamble(re, 2)) && /ASK-B[^]*PART-B[^]*SAID-B/.test(clonePreamble(re, 1)) && !/SAID-A/.test(clonePreamble(re, 1)), `…and one stopped, then tried again (${first}, ${again}): one exchange, its message first`, clonePreamble(re, 2));
    // (tried again only after another message's turn)
    const late = { ...re, entries: [u("a", "ASK-A"), u(id, "ASK-B"), clear, turn("2", first, "PART-B"), turn("1", "a", "SAID-A"), turn("3", again, "SAID-B")] };
    ok("CL-summary-again", /ASK-A[^]*SAID-A[^]*ASK-B[^]*PART-B[^]*SAID-B/.test(clonePreamble(late, 2)) && !/SAID-A/.test(clonePreamble(late, 1)), `…also after another's answer (${first}, ${again})`, clonePreamble(late, 2));
  }
  // (C sent with Send now while B waited: answered before it)
  const now = { ...t, entries: [u("a", "ASK-A"), turn("1", "a", "SAID-A"), u("b", "ASK-B"), u("c", "ASK-C"), turn("2", "c", "SAID-C"), turn("3", "b", "SAID-B")] };
  ok("CL-summary-now", /ASK-B[^]*SAID-B/.test(clonePreamble(now, 1)) && !/ASK-C|SAID-C/.test(clonePreamble(now, 1)) && /ASK-C[^]*SAID-C[^]*ASK-B[^]*SAID-B/.test(clonePreamble(now, 2)), "…a message sent ahead of one waiting: the exchanges in the order they were answered", clonePreamble(now, 2));
  // (BLUE steered into WAIT's turn: what the agent said from then on is its answer; the message itself stands below the turn)
  const words = (text) => ({ kind: "message", id: "m" + text, revision: 1, text }), into = { kind: "steer", id: "s" };
  const steered = (parts) => ({ ...t, entries: [u("a", "ASK-A"), turn("1", "a", "SAID-A"), u("w", "WAIT"), { ...turn("2", "w", ""), parts }, { ...u("s", "BLUE", "steer"), receipt: "delivered" }] });
  const s1 = clonePreamble(steered([words("BEFORE"), into, words("AFTER")]), 1), s2 = clonePreamble(steered([words("BEFORE"), into, words("AFTER")]), 2), s3 = clonePreamble(steered([into, words("AFTER")]), 2);
  // (steered in while a message was being written, which goes on after it: that message whole, both the person's before it;
  //  and before the agent's first word, the person's message kept above the turn)
  const part = (text) => ({ kind: "message", id: "one", revision: 1, text }), F = "`".repeat(3);
  const whole = steered([part(`${F}python\nprint(1)\n`), into, part(`print(2)\n${F}\nDONE`)]), w1 = clonePreamble(whole, 1), w2 = clonePreamble(whole, 2);
  ok("CL-summary-steer-within", [w1, w2].every((w) => w.includes(`WAIT\n\n**Person:** BLUE\n\n**Agent:** ${F}python\nprint(1)\nprint(2)\n${F}\nDONE`)) && !/SAID-A/.test(w1) && /SAID-A/.test(w2), "a message steered in while a code block was being written: the block is whole", { w1, w2 });
  const first = { ...t, entries: [u("a", "ASK-A"), turn("1", "a", "SAID-A"), u("w", "WAIT"), { ...u("s", "BLUE", "steer"), receipt: "delivered" }, { ...turn("2", "w", ""), parts: [into, words("ONE"), words("TWO")] }] }, f1 = clonePreamble(first, 1);
  ok("CL-summary-steer-first", /WAIT[^]*BLUE[^]*ONE[^]*TWO/.test(f1) && !/SAID-A/.test(f1), "one steered in before the agent's first word: with the message it came after", f1);
  ok("CL-summary-steer", /BLUE[^]*AFTER/.test(s1) && !/WAIT|BEFORE|SAID-A/.test(s1) && /WAIT[^]*BEFORE[^]*BLUE[^]*AFTER/.test(s2) && !/SAID-A/.test(s2) && /WAIT[^]*BLUE[^]*AFTER/.test(s3), "a message steered into a turn: an exchange of its own, with what was answered after it", { s1, s2, s3 });
  // (A and FAIL queued behind a turn; A answered, FAIL's turn ended in an error, without a word)
  const failed = { ...t, entries: [u("1", "FIRST"), u("a", "ASK-A"), u("f", "FAIL"), turn("1", "1", "SAID-1"), turn("2", "a", "SAID-A"), { ...turn("3", "f", ""), parts: [], outcome: "error" }] };
  ok("CL-summary-failed", /FAIL/.test(clonePreamble(failed, 1)) && !/ASK-A|SAID-A/.test(clonePreamble(failed, 1)) && /ASK-A[^]*SAID-A[^]*FAIL/.test(clonePreamble(failed, 2)), "a queued message whose turn failed without a word: the last exchange, as it was the last answered", clonePreamble(failed, 1));
  ok("CL-summary", /PUBLIC/.test(pre) && /ANSWER/.test(pre) && !/NOTE-ONLY|UNSENT/.test(pre), "a clone's summary: no note, no title made of one, no message still queued", pre);
}

// ---- a stand-in for OpenRouter: each chat request kept; a message with SLOW in it is answered after 15 s
const asked = [];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization", "access-control-allow-methods": "GET, POST, OPTIONS" };
// (pictures of another site: one its CORS header lets every site read, one only its Cross-Origin-Resource-Policy lets a
//  page show, one that takes a while; what follows a picture in an answer waits for restOf())
const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const pictures = [];
let restOf = () => {};
const stub = createServer((req, res) => {
  if (/\.png$/.test(req.url)) {
    pictures.push(req.url);
    return void setTimeout(() => { res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store", ...(/corp/.test(req.url) ? { "cross-origin-resource-policy": "cross-origin" } : { "access-control-allow-origin": "*" }) }); res.end(DOT); }, /slow/.test(req.url) ? 1500 : 0);
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    if (req.method !== "POST") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: req.url.endsWith("/key") ? { limit: 2, limit_remaining: 1 } : [] })); }
    asked.push(body);
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    const say = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: "s", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    const said = JSON.parse(body).messages.at(-1).content;
    if (/SLOW/.test(JSON.stringify(said))) { say({ role: "assistant", content: "slowly" }); await sleep(15_000); }
    if (/PICTURES/.test(JSON.stringify(said))) {
      const at = `http://127.0.0.1:${stub.address().port}/slow.png`;
      say({ role: "assistant", content: `First ![one](${at}) then ![two](${at}) end.\n\n` });
      await new Promise((r) => (restOf = r));
    }
    if (/GROWING-CODE/.test(JSON.stringify(said))) {
      say({ role: "assistant", content: "```python\nprint(1)\n" });
      await new Promise((r) => (restOf = r));
      say({ role: "assistant", content: "print(2)\n```\n\n" });
    }
    say({ role: "assistant", content: "STAND-IN ANSWER" });
    say({}, "stop");
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-polish-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
    // (a chat not written yet, on a slow disk: the page asks before it goes)
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const maybe = (expr, ms) => until(expr, ms).then(() => true, notYet);
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh page: chats cleared, then `threads` (a chats' record, the old single key the store merges in) if given.
   *  (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat) */
  const fresh = async ({ query = "&ui=next&chat", speed = 20, threads = null } = {}) => {
    const url = `${origin}/agents/?speed=${speed}${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    // (a turn left running, ended as this load found it: that write done first; then a page of the site without chats is
    //  where the storage is cleared: a page of chats keeps, as it goes, what it hasn't written yet, and the chat put
    //  here under the same id would be merged with it)
    await ev(`window.__sbChatStore?.flush().then(() => true)`);
    await send("Page.navigate", { url: `${origin}/sagebrush-math.js` });
    await until(`location.pathname === "/sagebrush-math.js" && document.readyState === "complete"`);
    await clearDatabases(send, origin);
    await ev(`(async () => { localStorage.clear(); sessionStorage.clear(); ${threads ? `localStorage.setItem(${JSON.stringify(STORE)}, ${JSON.stringify(JSON.stringify(threads))});` : ""} localStorage.setItem("sb-open-model-openrouter", "http://127.0.0.1:${stub.address().port}/api/v1"); localStorage.setItem("sb-open-model-keys-v2", JSON.stringify({ '': { openrouter: "sk-or-v1-${"0123456789abcdef".repeat(4)}" } })); })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`);
    await sleep(300);
  };
  const mouse = async (x, y, type, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  /** A real click (trusted) at an element's middle. */
  const click = async (sel) => {
    const at = await ev(`(() => { const e = ${sel.startsWith("(") ? sel : `document.querySelector(${JSON.stringify(sel)})`}; if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!at) throw new Error("nothing to click: " + sel);
    await mouse(at[0], at[1], "mouseMoved", { button: "none", clickCount: 0 });
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(at[0], at[1], type);
  };
  const key = async (k, mods = 0, codeName = k, vk = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: codeName, modifiers: mods, windowsVirtualKeyCode: vk }); };
  const ESC = () => key("Escape", 0, "Escape", 27);
  /** The composer's field, written in (a click on it first, as a person does). */
  const field = async () => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) await click("#editor .mb-block");
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`(document.querySelector('#editor textarea').focus(), true)`);
  };
  const say = async (text, wait) => {
    await field();
    await send("Input.insertText", { text });
    await key("Enter", 8, "Enter", 13);
    if (wait) await until(wait, 30000);
  };
  /** Emptied, as if typed over. */
  const empty = () => ev(`(() => { const ta = document.querySelector('#editor textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  /** A message queued (Alt+Enter), a note (Ctrl+Enter). */
  const queue = async (text, mods = 1) => { await field(); await send("Input.insertText", { text }); await key("Enter", mods, "Enter", 13); };
  /** A paste into the composer's field, as the browser dispatches one (its text in the clipboard data). */
  const paste = (text) => ev(`(() => { const ta = document.querySelector('#editor textarea'); const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)}); ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  const fieldText = () => ev(`document.querySelector('#editor textarea')?.value ?? null`);
  const running = () => ev(`!document.querySelector('#stop').hidden`);
  const interrupted = () => ev(`[...document.querySelectorAll('#log .turn .status')].some((x) => x.textContent === 'Interrupted')`);
  const chats = () => ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return { current: r.current, threads: r.threads }; })()`);
  const menuItems = () => ev(`[...document.querySelectorAll('.tmenu button')].map((b) => b.textContent)`);

  /** Another tab of this browser, on the same chats: its own `ev`, and `close`. */
  const secondTab = async () => {
    const { targetId } = await send("Target.createTarget", { url: `${origin}/agents/?speed=20&ui=next&chat` }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const there = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })); return () => waiting.delete(id); });
    const on = async (expression) => { const r = await there("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    for (let i = 0; i < 400 && !(await on(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#threads .thread-more')`).catch(notYet)); i++) await sleep(50);
    return { ev: on, close: () => send("Target.closeTarget", { targetId }) };
  };

  // ==== the next UI
  // ---- smart paste: a block of Python pasted offers Markdown, Code block and Python, Python first; Enter fences it
  await fresh();
  ok("CP-next", await ev(`document.body.classList.contains('ui-next') && !!document.querySelector('.copy-code')`), "the next UI, with its copy button mounted (hidden)");
  await field();
  const py = "import numpy as np\ndef f(x):\n    return np.sin(x) ** 2\nprint(f(1.0))";
  await paste(py);
  await maybe(`!document.querySelector('.sp-bar').hidden`, 3000);
  const bar = await ev(`(() => { const b = document.querySelector('.sp-bar'); return { shown: !b.hidden, what: b.querySelector('.sp-what')?.textContent, btns: [...b.querySelectorAll('button')].map((x) => x.textContent), on: b.querySelector('button.on')?.textContent }; })()`);
  ok("SP-bar", bar.shown && /looks like Python/.test(bar.what) && bar.btns.join() === "Markdown,Code block,Python" && bar.on === "Python", "a block of Python pasted: Markdown, Code block, Python offered, Python first", bar);
  ok("SP-as-pasted", (await fieldText()) === py, "…and pasted as it was, meanwhile", await fieldText());
  await key("Enter", 0, "Enter", 13);
  await sleep(150);
  ok("SP-enter", (await fieldText()) === "```python\n" + py + "\n```" && (await ev(`document.querySelector('.sp-bar').hidden`)), "Enter: fenced as Python, the bar gone", await fieldText());
  // (a choice pressed is stored as it's made, not 300 ms later as typing is: the tab may be closed straight after)
  await ev(`(() => { const ta = document.querySelector('#editor textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await paste("abc\ndef");
  await maybe(`!document.querySelector('.sp-bar').hidden`, 3000);
  const madeCode = await ev(`(() => {
    const texts = () => { const l = []; for (let i = 0; i < localStorage.length; i++) l.push(localStorage.getItem(localStorage.key(i))); return l.join(); }, want = '"\`\`\`\\\\nabc\\\\ndef\\\\n\`\`\`';
    const before = texts().includes(want); document.querySelector('.sp-bar button[data-choice=code]').click();
    return { before, after: texts().includes(want), text: document.querySelector('#editor textarea').value };
  })()`);
  ok("SP-stored", !madeCode.before && madeCode.after && madeCode.text === "```\nabc\ndef\n```", "Code block pressed: stored at once", madeCode);
  // (Tab moves the choice; Esc keeps it as pasted; a short line and Ctrl+Shift+V get no bar)
  await ev(`(() => { const ta = document.querySelector('#editor textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await paste("first line\nsecond line\nthird line");
  await maybe(`!document.querySelector('.sp-bar').hidden`, 3000);
  const prose = await ev(`document.querySelector('.sp-bar button.on')?.textContent`);
  await key("Tab", 0, "Tab", 9);
  const tabbed = await ev(`document.querySelector('.sp-bar button.on')?.textContent`);
  await ESC();
  await sleep(100);
  ok("SP-esc", prose === "Markdown" && tabbed === "Code block" && (await ev(`document.querySelector('.sp-bar').hidden`)) && (await fieldText()) === "first line\nsecond line\nthird line", "prose: Markdown first; Tab moves to Code block; Esc keeps it as pasted", { prose, tabbed, text: await fieldText() });
  await paste(" and one short line");
  await sleep(100);
  const short = await ev(`document.querySelector('.sp-bar').hidden`);
  await key("V", 2 | 8, "KeyV", 86);
  await paste("\nplain\nlines");
  await sleep(100);
  ok("SP-plain", short && (await ev(`document.querySelector('.sp-bar').hidden`)), "a short line, and a paste after Ctrl+Shift+V: no bar");
  // (Ctrl+V straight after it, and a paste from the menu: the choices, as ever)
  await empty();
  await key("V", 2 | 8, "KeyV", 86);
  await paste("plain");
  await empty();
  await key("v", 2, "KeyV", 86);
  await paste(py);
  const soon = await maybe(`!document.querySelector('.sp-bar').hidden`, 500);
  await empty();
  await key("V", 2 | 8, "KeyV", 86);
  await paste("plain");
  await empty();
  await paste(py);
  ok("SP-plain-once", soon && await maybe(`!document.querySelector('.sp-bar').hidden`, 500), "the paste right after a plain one: its choices are offered", { soon });
  // (into a fence opened below some prose: code already, no bar; below a fence that's closed: the bar)
  await empty();
  await send("Input.insertText", { text: "Look at this:\n```python\n" });
  await paste(py);
  await sleep(200);
  const inFence = await ev(`document.querySelector('.sp-bar').hidden`);
  await empty();
  await send("Input.insertText", { text: "```python\nx = 1\n```\n" });
  await paste(py);
  ok("SP-where", inFence && (await maybe(`!document.querySelector('.sp-bar').hidden`, 3000)), "pasted into a fence opened under some prose: no bar; under a closed one: the bar", { inFence });

  // ---- the person's code block, boxed in their bubble, and the copy button over it
  await ev(`(() => { const ta = document.querySelector('#editor textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await field();
  const long = "x = " + "1 + ".repeat(120) + "1";
  await paste(`${long}\nprint(x)`);
  await maybe(`!document.querySelector('.sp-bar').hidden`, 3000);
  await key("Enter", 0, "Enter", 13);
  const fencedText = await fieldText();
  await key("Enter", 8, "Enter", 13);
  if (!(await maybe(`!!document.querySelector('#log .user pre') && document.querySelector('#stop').hidden`, 30000))) console.log("DEBUG", JSON.stringify({ fencedText, now: await fieldText(), log: await ev(`document.querySelector('#log').innerHTML.slice(0, 1500)`) }));
  {
    const at = await ev(`["#log", "body"].map((q) => getComputedStyle(document.querySelector(q)).backgroundColor)`);
    ok("CP-log-paper", at[0] === "rgb(255, 255, 255)" && at[1] !== at[0], "what is read is on white, the page around it isn't", at);
  }
  const box = await ev(`(() => { const pre = document.querySelector('#log .user pre'), b = pre.closest('.bubble'), cs = getComputedStyle(pre); return { overflow: cs.overflowX, border: cs.borderTopStyle, inside: pre.getBoundingClientRect().right <= b.getBoundingClientRect().right + 0.5, scrolls: pre.scrollWidth > pre.clientWidth }; })()`);
  ok("UP-box", box.overflow === "auto" && box.border === "solid" && box.inside && box.scrolls, "a code block in the person's message: boxed, scrolling sideways inside the bubble", box);
  await ev(`(navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }, true)`);
  const pre = await ev(`(() => { const r = document.querySelector('#log .user pre').getBoundingClientRect(); return [r.x + 30, r.y + 10]; })()`);
  await mouse(pre[0], pre[1], "mouseMoved", { button: "none", clickCount: 0 });
  await maybe(`!document.querySelector('.copy-code').hidden`, 3000);
  const shown = await ev(`(() => { const b = document.querySelector('.copy-code'), p = document.querySelector('#log .user pre').getBoundingClientRect(), r = b.getBoundingClientRect(); return { shown: !b.hidden, corner: r.right <= p.right + 1 && r.top >= p.top - 1 && r.right > p.right - 40 }; })()`);
  ok("CC-shown", shown.shown && shown.corner, "pointing at the code block: the copy button in its upper right", shown);
  await click(".copy-code");
  await maybe(`window.__copied !== undefined`, 3000);
  ok("CC-copied", (await ev(`window.__copied`)) === `${long}\nprint(x)` && (await ev(`document.querySelector('.copy-code').title`)) === "Copied", "a click copies the block's text, exactly", await ev(`window.__copied`));
  // ---- a long code block in a message: its first lines, "Show all" under it; Copy copies all of it; open through a redraw
  {
    const lines = Array.from({ length: 60 }, (_, i) => `print(${i})  # line ${i}`).join("\n");
    await field();
    await send("Input.insertText", { text: "```python\n" + lines + "\n```" });
    await key("Enter", 8, "Enter", 13);
    const L = `[...document.querySelectorAll('#log .user pre')].at(-1)`, B = `${L}.nextElementSibling`;
    await maybe(`${L}?.textContent.includes("line 59") && document.querySelector('#stop').hidden`, 30000);
    const look = () => ev(`(() => { const p = ${L}, b = ${B}; return { h: p.clientHeight, all: p.scrollHeight, words: b?.matches('button.code-more') ? b.textContent : null, open: b?.getAttribute('aria-expanded') }; })()`);
    const shut = await look();
    ok("FC-folded", shut.words === "Show all 60 lines" && shut.open === "false" && shut.h < 260 && shut.all > shut.h * 3, "60 lines of code in a message: the first few, and \"Show all 60 lines\"", shut);
    ok("FC-short", await ev(`!document.querySelector('#log .user pre').nextElementSibling?.matches('.code-more')`), "…a short one has no such button");
    await ev(`(window.__copied = undefined, ${L}.scrollIntoView({ block: "center" }), true)`);
    await sleep(100);
    const at = await ev(`(() => { const r = ${L}.getBoundingClientRect(); return [r.x + 30, r.y + 10]; })()`);
    await mouse(at[0], at[1], "mouseMoved", { button: "none", clickCount: 0 });
    await maybe(`!document.querySelector('.copy-code').hidden`, 3000);
    await click(".copy-code");
    await maybe(`window.__copied !== undefined`, 3000);
    ok("FC-copy", (await ev(`window.__copied?.trimEnd()`)) === lines, "Copy on a folded block: all of its lines", await ev(`window.__copied?.length`));
    await ev(`(${B}.click(), true)`);
    const open = await look();
    ok("FC-open", open.words === "Show less" && open.open === "true" && open.h === open.all && open.h > 700, "Show all: the whole of it", open);
    await ev(`(${B}.click(), true)`);
    const again = await ev(`(() => { const r = ${B}.getBoundingClientRect(), l = document.querySelector('#log').getBoundingClientRect(); return { top: r.top - l.top, h: l.height }; })()`);
    ok("FC-less", (await look()).words === "Show all 60 lines" && again.top >= 0 && again.top < again.h, "Show less: folded again, still in sight", again);
    // (find in the chat, for words in the lines not shown)
    if (await ev(`document.querySelector('.sb-find').hidden`)) await click(".sb-find-btn");
    await ev(`(() => { const i = document.querySelector('.sb-find input'); i.value = "line 55"; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    ok("FC-find", await maybe(`${B}.textContent === "Show less"`, 5000), "find in the chat, for words further down in it: opened", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
    // (folded again with Find still open: a later message, and the search made again for it, leaves it folded)
    await ev(`(${L}.parentElement.dataset.fc = "1", document.querySelector('[data-fc] .code-more').click(), true)`);
    await field();
    await send("Input.insertText", { text: "and hello again, line 55" });
    await key("Enter", 8, "Enter", 13);
    await maybe(`[...document.querySelectorAll('#log .user')].at(-1).textContent.includes("hello again") && /of 2/.test(document.querySelector('.sb-find').textContent) && document.querySelector('#stop').hidden`, 30000);
    const kept = await ev(`[...document.querySelectorAll('#log .user .code-more')].at(-1)?.textContent + " / " + document.querySelector('.sb-find').textContent`);
    ok("FC-find-less", /^Show all 60 lines .*of 2/.test(kept), "Show less with Find open: still folded after another message, though its match is the current one", kept);
    await ESC();
    await ev(`(document.querySelector('.copy-code').hidden = true, true)`);
  }
  // ---- what was opened stays open, and nothing else is, as a turn's message is drawn again in another shape (the same
  //      code, given a turn's nodes by hand)
  {
    const dir = mkdtempSync(join(tmpdir(), "fold-"));
    await Bun.write(join(dir, "e.ts"), `import { hooks } from ${JSON.stringify(join(here, "page/hooks.ts"))}; import { mountFoldCode } from ${JSON.stringify(join(here, "page/fold-code.ts"))};
      mountFoldCode(); window.__fold = (html, e) => { const d = document.createElement("div"); d.innerHTML = html; for (const f of hooks.entryNode) f(d, { id: "t" }, e); return d; };`);
    const b = await Bun.build({ entrypoints: [join(dir, "e.ts")], format: "iife", target: "browser" });
    await ev(`(() => { ${await b.outputs[0].text()} })(), true`);
    rmSync(dir, { recursive: true, force: true });
    const r = await ev(`(() => {
      const code = (name, n) => "<pre>" + Array.from({ length: n }, (_, i) => name + " " + i).join("\\n") + "</pre>", said = (html) => '<div class="msg" data-part="0">' + html + "</div>";
      const steer = (html) => '<div class="inline-steer" data-steer="u2"><div class="bubble">' + html + "</div></div>", words = (d) => [...d.querySelectorAll(".code-more")].map((x) => x.textContent).join();
      const T = { kind: "turn", turn_id: "T" }, U = { kind: "user", id: "u2" }, out = {};
      const alone = __fold('<div class="bubble">' + code("mine", 31) + "</div>", U);
      alone.querySelector("button").click();
      out.opened = words(alone);
      out.moved = words(__fold(said(code("reply", 60)) + steer(code("mine", 31)), T));
      out.revised = words(__fold(said("prose") + steer(code("mine", 31)) + said(code("later", 32)), T));
      out.twice = words(__fold(said(code("same", 40) + code("same", 40)), T));
      return out; })()`);
    ok("FC-moved", r.opened === "Show less" && r.moved === "Show all 60 lines,Show less", "a message opened while it waits: still open once it's in the running turn, and the reply's own code isn't", r);
    ok("FC-revised", r.revised === "Show less,Show all 32 lines" && r.twice === "Show all 40 lines,Show all 40 lines", "…and after what's before it has changed; code that comes later starts folded", r);
  }
  // (the scripted agent's tool output is a code block too)
  // (its output done and the turn waiting on the person: nothing scrolls under the pointer)
  await say("fix the failing tests", `!!document.querySelector('#log .attention.open') && [...document.querySelectorAll('#log pre.out')].some((p) => p.offsetHeight > 0)`);
  await sleep(300);
  // (the turn drawn again as it goes moves its rows: the pointer put over the output where it is now, a few times)
  let overOut = false, out = null;
  for (let i = 0; i < 6 && !overOut; i++) {
    // (one the pointer can reach where it is: its middle hit-tests to it)
    out = await ev(`(() => { for (const p of document.querySelectorAll('#log pre.out')) { for (let d = p.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; p.scrollIntoView({ block: 'center' }); const r = p.getBoundingClientRect(), x = r.x + 20, y = r.y + Math.min(r.height / 2, 30); if (document.elementFromPoint(x, y)?.closest('pre.out') === p) return [x, y]; } return null; })()`);
    if (!out) { await sleep(500); continue; }
    await mouse(1, 1, "mouseMoved", { button: "none", clickCount: 0 });
    await mouse(out[0], out[1], "mouseMoved", { button: "none", clickCount: 0 });
    overOut = await maybe(`!document.querySelector('.copy-code').hidden && !!document.elementFromPoint(${out[0]}, ${out[1]})?.closest('pre.out')`, 800);
  }
  ok("CC-tool-output", overOut, "…and over a tool's output (its row opened)", out);

  // ---- Copy says "Copied" of the block it copied, not of the next one pointed at
  {
    const at = (i) => ev(`(() => { const r = document.querySelectorAll('#log .user pre')[${i}].getBoundingClientRect(); return [r.x + 30, r.y + 10]; })()`);
    const over = async (i) => { const [x, y] = await at(i); await mouse(x, y, "mouseMoved", { button: "none", clickCount: 0 }); await sleep(100); };
    const title = () => ev(`document.querySelector('.copy-code').hidden ? null : document.querySelector('.copy-code').title`);
    const two = async () => {
      await fresh({ threads: { current: "c", threads: [{ id: "c", title: "C", applied_seq: 1, artifacts: [], entries: [{ kind: "user", id: "u1", mode: "sent", time: 1, text: "```\nblock A\nand more\n```\n\nthen\n\n```\nblock B\nand more\n```" }] }] } });
      await until(`document.querySelectorAll('#log .user pre').length === 2`, 10000);
      await ev(`(window.__copied = "OLD", navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }, true)`);
    };
    await two();
    await over(0); await click(".copy-code");
    const a = [await maybe(`window.__copied !== "OLD"`, 3000), await title()];
    await over(1); const b = await title();
    await over(0); const back = await title();
    ok("CC-whose", a.join() === "true,Copied" && b === "Copy" && back === "Copied", "one block copied, another pointed at: only the first says Copied", { a, b, back });
    // (by touch: a tap on the block shows the button, a tap on that copies)
    for (const [width, height] of [[390, 844], [820, 1180], [1180, 820]]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      await two();
      const tap = async ([x, y]) => { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
      await tap(await at(1));
      const shown = await maybe(`!document.querySelector('.copy-code').hidden`, 3000);
      await tap(await ev(`(() => { const r = document.querySelector('.copy-code').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
      await maybe(`window.__copied !== "OLD"`, 2000);
      ok("CC-touch", shown && (await ev(`window.__copied.trimEnd()`)) === "block B\nand more", `by touch, ${width}x${height}: a tap on the block, then on its Copy, copies it`, { shown, copied: await ev(`window.__copied`) });
      await send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  // ---- Retry: a turn stopped with Stop gets Retry (no other model to choose for the scripted agent); a click runs the
  //      same message again as a new turn below, never a second copy of the message
  await fresh({ speed: 0.1 });
  await say("plot a Fourier series", `!document.querySelector('#stop').hidden`);
  await click("#stop");
  await until(`document.querySelector('#stop').hidden`, 10000);
  await until(`!!document.querySelector('#log .turn button.retry')`, 5000).catch(notYet);
  const rt = await ev(`[...document.querySelectorAll('#log .turn button.retry')].map((b) => b.textContent)`);
  ok("RT-offered", (await interrupted()) && rt.join() === "Retry", "an interrupted turn: Retry (and no other model to choose for this agent)", rt);
  await click("#log .turn button.retry");
  // (the turn pressed stays as it's drawn until the click is done, and is drawn anew a moment after)
  await maybe(`!document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length === 2 && !!document.querySelector('#log .turn .status.retried')`, 5000);
  const after = await ev(`({ turns: document.querySelectorAll('#log .turn').length, users: document.querySelectorAll('#log .user').length, retried: document.querySelector('#log .turn .status.retried')?.textContent ?? null, buttons: document.querySelectorAll('#log button.retry').length, running: !document.querySelector('#stop').hidden })`);
  ok("RT-retried", after.turns === 2 && after.users === 1 && after.retried === "Retried below" && after.buttons === 0 && after.running, "Retry: a new turn below, the same message once, the old turn \"Retried below\"", after);

  // (messages queued while another turn ran: a retry is of the message its turn answered, never the last one queued; and
  //  none is offered once a later message was answered)
  await fresh();
  await say("fix the failing tests", `!document.querySelector('#stop').hidden`);
  await queue("fix another bug");
  await queue("hello there");
  await click("#stop");
  await until(`document.querySelectorAll('#log .turn').length === 2 && !document.querySelector('#stop').hidden`, 10000);
  await click("#stop");
  await until(`document.querySelectorAll('#log .turn').length === 3 && document.querySelector('#stop').hidden`, 30000);
  ok("RT-moved-on", (await ev(`document.querySelectorAll('#log button.retry').length`)) === 0, "a stopped turn whose queue went on: no Retry, the conversation has moved on");
  const said = (id, text, mode = "sent") => ({ kind: "user", id, text, mode, time: 1 });
  const ended = (id, answers, outcome = "interrupted") => ({ kind: "turn", turn_id: id, state: outcome, outcome, parts: [], tools: {}, attention: {}, started: 2, finished: 3, ...(answers ? { answers } : {}) });
  await fresh({ speed: 0.1, threads: { current: "q", threads: [{ id: "q", title: "Q", applied_seq: 9, artifacts: [], entries: [said("u1", "fix the failing tests"), ended("T1", "u1"), said("u2", "fix another bug"), said("u3", "hello there", "queued"), ended("T2", "u2")] }] } });
  await until(`!!document.querySelector('#log button.retry')`, 10000);
  await click("#log button.retry");
  await maybe(`document.querySelectorAll('#log .turn').length === 3`, 5000);
  const again = (await chats()).threads[0].entries.at(-1);
  ok("RT-its-own", again.kind === "turn" && again.answers === "u2", "Retry sends the message its turn answered, not the last one before it", again);
  await fresh({ threads: { current: "q", threads: [{ id: "q", title: "Q", applied_seq: 9, artifacts: [], entries: [said("u1", "one"), ended("T1"), said("u2", "two"), said("u3", "three"), ended("T2")] }] } });
  await until(`document.querySelectorAll('#log .turn').length === 2`, 10000);
  ok("RT-unknown", (await ev(`document.querySelectorAll('#log button.retry').length`)) === 0, "a turn kept from before turns said which message they answer, with two before it: no Retry");
  // (a chat the page kept before turns said it: three messages queued behind the first, the last while the second ran, and
  //  the page closed in the third's turn. The only message between that turn and the one before is the fourth, still
  //  queued, never sent)
  const old = [said("u1", "Review the introduction"), ended("T1", null, "completed"), said("u2", "Check the references"), said("u3", "Suggest a title"), ended("T2", null, "completed")];
  await fresh({ speed: 0.1, threads: { current: "q", threads: [{ id: "q", title: "Q", applied_seq: 9, artifacts: [], entries: [...old, said("u4", "Write a cover letter", "queued"), ended("T3")] }] } });
  await until(`document.querySelectorAll('#log .turn').length === 3`, 10000);
  const wrong = await ev(`document.querySelectorAll('#log button.retry').length`);
  if (wrong) { await click("#log button.retry"); await maybe(`document.querySelectorAll('#log .turn').length === 4`, 5000); }
  ok("RT-still-queued", wrong === 0, "…or with only one before it that was never sent (still queued): no Retry", { retries: wrong, sent: (await chats()).threads[0].entries.at(-1).answers });
  // (and a message a steer's turn came before: the agent queued the steer, and ran it first)
  await fresh({ speed: 0.1, threads: { current: "q", threads: [{ id: "q", title: "Q", applied_seq: 9, artifacts: [], entries: [said("u1", "one"), ended("T1", null, "completed"), { ...said("s1", "steered", "steer"), receipt: "queued" }, said("u2", "two"), ended("T2")] }] } });
  await until(`document.querySelectorAll('#log .turn').length === 2`, 10000);
  ok("RT-steer-queued", (await ev(`document.querySelectorAll('#log button.retry').length`)) === 0, "…or after a steer the agent queued and a message: no Retry");
  await fresh({ speed: 0.1 });
  await say("plot a Fourier series", `!document.querySelector('#stop').hidden`);

  // ---- Escape, while that turn runs: a menu or a dialog closes and the turn goes on; Escape elsewhere stops nothing;
  //      in the composer, with nothing open, it stops the turn
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  const focusIn = await ev(`!!document.activeElement?.closest('.tmenu')`);
  await ESC();
  await sleep(300);
  ok("ESC-menu", focusIn && !(await ev(`!!document.querySelector('.tmenu')`)) && (await running()) && !(await interrupted2()), "Escape in the chat's ⋯ menu closes it; the turn goes on", { focusIn });
  async function interrupted2() { return ev(`[...document.querySelectorAll('#log .turn')].at(-1)?.querySelector('.status')?.textContent === 'Interrupted'`); }
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clone…'))`);
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await ESC();
  await sleep(300);
  ok("ESC-dialog", !(await ev(`!!document.querySelector('.cl-dlg')`)) && (await running()) && !(await interrupted2()), "Escape in the Clone… dialog closes it; the turn goes on");
  // (the status's popover open, the focus then put in the composer, on its + by the keyboard as Tab would)
  await click("#who");
  await until(`!document.querySelector('#who-info').hidden`, 3000);
  await ev(`(document.querySelector('.composer #attach-add').focus(), true)`);
  const popOpen = await ev(`!document.querySelector('#who-info').hidden && !!document.activeElement?.closest('.composer')`);
  await ESC();
  await sleep(300);
  ok("ESC-popover", popOpen && (await ev(`document.querySelector('#who-info').hidden`)) && (await running()) && !(await interrupted2()), "Escape in the composer while a popover is open: the popover closes; the turn goes on", { popOpen });
  await field();
  await paste("one\ntwo\nthree");
  await maybe(`!document.querySelector('.sp-bar').hidden`, 3000);
  await ESC();
  await sleep(300);
  ok("ESC-paste-bar", (await ev(`document.querySelector('.sp-bar').hidden`)) && (await running()) && !(await interrupted2()), "Escape in the composer with a paste's choices open: they close; the turn goes on");
  // (Escape held: its first press closes the choices, its repeats stop nothing)
  await empty();
  await paste("four\nfive\nsix");
  await maybe(`!document.querySelector('.sp-bar').hidden`, 3000);
  const held = await ev(`!document.querySelector('.sp-bar').hidden`);
  for (const [type, autoRepeat] of [["keyDown", false], ["keyDown", true], ["keyDown", true], ["keyUp", false]]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, autoRepeat });
  await sleep(300);
  ok("ESC-held", held && (await ev(`document.querySelector('.sp-bar').hidden`)) && (await running()) && !(await interrupted2()), "Escape held with a paste's choices open: they close; the turn goes on");
  await click("#log");
  await ev(`(document.activeElement?.blur?.(), true)`);
  const where = await ev(`document.activeElement?.tagName`);
  await ESC();
  await sleep(300);
  ok("ESC-elsewhere", (await running()) && !(await interrupted2()), "Escape outside the composer (the chat, the page) stops nothing (the bug of Dec 17)", { where });
  await field();
  const before = (await running()) && !(await interrupted2());
  await ESC();
  await maybe(`document.querySelector('#stop').hidden`, 5000);
  ok("ESC-composer", before && !(await running()) && (await interrupted2()), "Escape in the composer with nothing open: the turn stops, Interrupted", { before });

  // ---- the chat's ⋯: by right-click and by the ContextMenu key too, its items focused and moved through with the arrows;
  //      Clone… makes a new chat with this chat's open files and an empty log, shown
  await fresh();
  await say("plot a Fourier series", `!!document.querySelector('#artifacts [data-tab]') && document.querySelector('#stop').hidden`);
  const row = await ev(`(() => { const r = document.querySelector('#threads .thread').getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; })()`);
  await mouse(row[0], row[1], "mousePressed", { button: "right" });
  await mouse(row[0], row[1], "mouseReleased", { button: "right" });
  await maybe(`!!document.querySelector('.tmenu')`, 3000);
  const rc = await ev(`(() => { const m = document.querySelector('.tmenu'); if (!m) return null; const r = m.getBoundingClientRect(); return { items: [...m.querySelectorAll('button')].map((b) => b.textContent), x: Math.round(r.left), y: Math.round(r.top), focus: document.activeElement?.textContent }; })()`);
  ok("CM-right-click", rc && Math.abs(rc.x - Math.round(row[0])) <= 2 && rc.items.join() === "Rename,Pin,Clone…,Project…,Delete" && rc.focus === "Rename", "right-click on a chat: its menu there, first item focused; Clone… (no Clear context… for the scripted agent)", rc);
  await key("ArrowDown", 0, "ArrowDown", 40);
  await key("ArrowDown", 0, "ArrowDown", 40);
  ok("CM-arrows", (await ev(`document.activeElement?.textContent`)) === "Clone…", "↓ moves through the items");
  await ESC();
  await sleep(100);
  ok("CM-escape-back", !(await ev(`!!document.querySelector('.tmenu')`)) && (await ev(`document.activeElement?.classList.contains('thread')`)), "Escape closes it, back on the chat");
  await key("ContextMenu", 0, "ContextMenu", 93);
  ok("CM-key", await maybe(`!!document.querySelector('.tmenu')`, 2000), "the ContextMenu key on the chat opens the menu");
  await ESC();
  const src = (await chats()).threads[0];
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clone…'))`);
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  const dlg = await ev(`(() => { const d = document.querySelector('.cl-dlg'); return { title: d.querySelector('.cl-title').value, rows: [...d.querySelectorAll('dt')].map((x) => x.textContent), agent: [...d.querySelectorAll('dd')][1]?.textContent, files: [...d.querySelectorAll('dd')].at(-1)?.textContent, summary: d.querySelector('.cl-summary').disabled }; })()`);
  ok("CL-dialog", dlg.title === `${src.title} (clone)` && dlg.rows.join() === "Name,Agent,Where,Open files" && /scripted/i.test(dlg.agent) && dlg.files !== "none" && dlg.summary, "Clone…: its name, agent, where, the open files; no summary for an agent that can't take one", dlg);
  await click(".cl-dlg .cl-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await sleep(500);
  const cl = await chats();
  const clone = cl.threads.find((t) => t.id === cl.current);
  ok("CL-made", cl.threads.length === 2 && clone.id !== src.id && clone.title === `${src.title} (clone)` && clone.entries.length === 0 && clone.artifacts.length === src.artifacts.length && (await ev(`document.querySelectorAll('#log .turn, #log .user').length`)) === 0, "a new chat, shown: the same files open, an empty log", { clone: { title: clone.title, entries: clone.entries.length, artifacts: clone.artifacts.length }, src: { artifacts: src.artifacts.length } });

  // ---- an open model's chat (kept in the store): Clear context… and "/clear", after a confirm; Clone… carries its model
  //      (never its transcript) and, ticked, a summary for its first message; Retry with another model on its failed turn
  const om = { provider: "openrouter", model: "tiny/agent-1b", name: "Agent 1B", temperature: 0.3 };
  const kept = { current: "omchat", threads: [{ id: "omchat", title: "Open model chat", applied_seq: 4, artifacts: [], openModel: om, omSession: { model: "openrouter||tiny/agent-1b", clears: 0, messages: [{ role: "user", content: "x" }] },
    entries: [
      { kind: "user", id: "u1", text: "What is 2+2?", mode: "sent", time: 1 },
      { kind: "turn", turn_id: "T1", state: "completed", outcome: "completed", parts: [{ kind: "message", id: "m1", revision: 1, text: "It is 4.", truncated: false }], tools: {}, attention: {}, started: 2, finished: 3, agent: "Agent 1B · OpenRouter in browser" },
      { kind: "user", id: "u2", text: "And 3+3?", mode: "sent", time: 4 },
      { kind: "turn", turn_id: "T2", state: "error", outcome: "error", error: { code: "credit_limit", message: "Your OpenRouter key is out of credit." }, parts: [], tools: {}, attention: {}, started: 5, finished: 6, agent: "Agent 1B · OpenRouter in browser" },
    ] }] };
  await fresh({ threads: kept });
  await until(`document.querySelectorAll('#log .turn').length === 2`, 10000).catch(notYet);
  const omView = await ev(`({ pi: !!document.querySelector('#log .turn .avatar svg.pi-mark'), retry: [...document.querySelectorAll('#log .turn button.retry')].map((b) => b.textContent), err: [...document.querySelectorAll('#log .turn-error')].map((x) => x.textContent) })`);
  ok("OM-pi", omView.pi, "an open model's turns: Pi's mark");
  ok("OM-retry-other", omView.retry.join() === "Retry,Retry with another model…", "its failed turn: Retry, and Retry with another model…", omView.retry);
  ok("OM-wording", omView.err.join() === "Your OpenRouter key is out of credit.", "a key's used-up credit in its own words, no \"Error:\"", omView.err);
  // (the picker's Cancel sends nothing, though another tab changed the chat meanwhile; a model chosen there: once)
  {
    const other = await secondTab(), before = asked.length;
    const picker = async () => { await click(`([...document.querySelectorAll('#log .turn button.retry')].find((b) => /another model/.test(b.textContent)))`); await until(`!!document.querySelector('.om-dlg .om-foot')`, 20000); };
    const press = (words) => click(`([...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === ${JSON.stringify(words)}))`);
    const pin = async (words, there) => { await other.ev(`(document.querySelector('#threads .thread-more').click(), [...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === '${words}').click(), true)`); return maybe(there, 10000); };
    await picker();
    const came = await pin("Pin", `/Pinned/.test(document.querySelector('nav.side').textContent)`);
    await press("Cancel");
    await sleep(800);
    const quiet = await ev(`({ turns: document.querySelectorAll('#log .turn').length, retried: document.querySelectorAll('#log .retried').length })`);
    ok("RT-other-cancel", came && quiet.turns === 2 && !quiet.retried && asked.length === before, "Retry with another model, the chat pinned in another tab, then Cancel: nothing is sent", { came, quiet, sent: asked.length - before });
    await picker();
    await pin("Unpin", `!/Pinned/.test(document.querySelector('nav.side').textContent)`);
    await click(".om-dlg [data-tab=endpoint]");
    await ev(`(() => { for (const [c, v] of [[".om-url", "http://127.0.0.1:${stub.address().port}/api/v1"], [".om-model", "tiny/agent-2b"]]) { const i = document.querySelector(".om-dlg " + c); i.value = v; for (const k of ["input", "change"]) i.dispatchEvent(new Event(k, { bubbles: true })); } return true; })()`);
    await press("Use this model");
    await maybe(`document.querySelectorAll('#log .turn').length === 3 && document.querySelector('#stop').hidden && /STAND-IN ANSWER/.test(document.querySelector('#log').innerText)`, 15000);
    const sent = asked.slice(before), kept3 = (await chats()).threads[0].entries.filter((e) => e.kind === "turn");
    ok("RT-other-once", sent.length === 1 && /And 3\+3/.test(sent[0]) && kept3.length === 3 && kept3[1].retried === true && kept3[2].answers === "u2", "…a model chosen: the message goes to it once, the failed turn \"Retried below\"", { sent: sent.length, turns: kept3.map((e) => [e.outcome, e.retried, e.answers]) });
    // ---- Clear context… while another tab's turn runs in the chat: not now, and no line put in
    await other.ev(`(async () => { const s = ms => new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 100 && document.querySelectorAll('#log .turn').length < 3; i++) await s(50); document.querySelector('#editor .mb-block')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.querySelector('#editor .mb-block')?.click(); for (let i = 0; i < 40 && !document.querySelector('#editor textarea'); i++) await s(50); const ta = document.querySelector('#editor textarea'); ta.focus(); ta.value = 'SLOW-ELSEWHERE'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click(); return true; })()`);
    const runs = await maybe(`/SLOW-ELSEWHERE/.test(document.querySelector('#log').innerText)`, 10000);
    await say("/clear");
    const said = await maybe(`/working in another tab/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')`, 3000);
    const no = await ev(`({ dialog: !!document.querySelector('.cl-dlg'), lines: document.querySelectorAll('#log .marker').length })`);
    ok("CLR-elsewhere", runs && said && !no.dialog && !(await chats()).threads[0].entries.some((e) => e.marker === "context-cleared"), "/clear while the chat's agent works in another tab: said, and nothing cleared under it", { runs, said, no });
    await other.close();
  }
  // ---- Copy on code still being written, the pointer resting on the button as more comes: all that is shown
  {
    await fresh({ threads: { ...kept, threads: [{ ...kept.threads[0], entries: [] }] } });
    await say("GROWING-CODE", `/print\\(1\\)/.test(document.querySelector('#log .turn pre')?.textContent ?? '')`);
    await ev(`(window.__copied = undefined, navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }, true)`);
    const [x, y] = await ev(`(() => { const r = document.querySelector('#log .turn pre').getBoundingClientRect(); return [r.x + 30, r.y + 10]; })()`);
    await mouse(x, y, "mouseMoved", { button: "none", clickCount: 0 });
    await maybe(`!document.querySelector('.copy-code').hidden`, 3000);
    const b = await ev(`(() => { const r = document.querySelector('.copy-code').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await mouse(b[0], b[1], "mouseMoved", { button: "none", clickCount: 0 });
    restOf();
    const grew = await maybe(`/print\\(2\\)/.test(document.querySelector('#log .turn pre')?.textContent ?? '') && document.querySelector('#stop').hidden`, 10000);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(b[0], b[1], type);
    await maybe(`window.__copied !== undefined`, 3000);
    ok("CC-growing", grew && (await ev(`window.__copied?.trimEnd()`)) === "print(1)\nprint(2)", "Copy pressed after more of the code came: all of it", { grew, copied: await ev(`window.__copied`) });
  }
  // ---- the dialogs and the chat's menu close with Escape after Tab too; and the clone's button is reached in a low window
  {
    const files = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, kind: "markdown", title: `${"a-long-name-for-a-file-".repeat(5)}${i}.md`, body: "x", turn_id: "" }));
    await fresh({ threads: { ...kept, threads: [{ ...kept.threads[0], artifacts: files, closed: [] }] } });
    const tab = async (mods = 0) => key("Tab", mods, "Tab", 9);
    const menu = async () => { await click("#threads .thread-more"); await until(`!!document.querySelector('.tmenu')`, 3000); };
    const item = async (words) => { await menu(); await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === '${words}'))`); await until(`!!document.querySelector('.cl-dlg')`, 3000); };
    const shut = {};
    for (const words of ["Clone…", "Clear context…"]) for (const mods of [0, 8]) { await item(words); await tab(mods); await ESC(); await sleep(100); shut[words + mods] = await ev(`!document.querySelector('.cl-dlg')`); await ev(`(document.querySelector('.cl-dlg')?.remove(), true)`); }
    await menu(); await tab(8); await ESC(); await sleep(100); shut.menu = await ev(`!document.querySelector('.tmenu')`); await ev(`(document.querySelector('.tmenu')?.remove(), true)`);
    ok("ESC-after-tab", Object.values(shut).every(Boolean), "Clone…, Clear context… and the chat's menu, after Tab or Shift+Tab: Escape closes them", shut);
    // (a number of exchanges it can't give: said, and no clone made)
    await item("Clone…"); await click(".cl-dlg .cl-summary");
    const tries = [];
    for (const v of ["0", "1.5", "", "21"]) { await ev(`(document.querySelector('.cl-dlg .cl-n').value = '${v}', document.querySelector('.cl-dlg .cl-err').textContent = '', true)`); await click(".cl-dlg .cl-go"); await sleep(150); tries.push(await ev(`/from 1 to 20/.test(document.querySelector('.cl-dlg .cl-err')?.textContent ?? '')`)); if (!tries.at(-1)) break; }
    ok("CL-count", tries.length === 4 && tries.every(Boolean) && (await chats()).threads.length === 1, "a summary of 0, 1.5, no number or 21 exchanges: said, nothing cloned", tries);
    await fresh({ threads: { ...kept, threads: [{ ...kept.threads[0], artifacts: files, closed: [] }] } });
    await item("Clone…");
    await send("Emulation.setDeviceMetricsOverride", { width: 700, height: 320, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    const low = await ev(`(() => { const b = document.querySelector('.cl-dlg .cl-go'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b }; })()`);
    ok("CL-low", low.top >= 0 && low.bottom <= low.h && low.hit, "Clone… in a 700x320 window with long file names: its button can be reached", low);
    await ESC();
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await fresh({ threads: kept });
    await until(`document.querySelectorAll('#log .turn').length === 2`, 10000).catch(notYet);
  }
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  ok("CC-menu", (await menuItems()).join() === "Rename,Pin,Clone…,Clear context…,Project…,Delete", "an open model's chat: Clone… and Clear context…", await menuItems());
  await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clear context…'))`);
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  const cd = await ev(`({ h: document.querySelector('.cl-dlg h2')?.textContent, go: document.querySelector('.cl-dlg .cl-clear-go')?.textContent, p: document.querySelector('.cl-dlg p')?.textContent })`);
  await click(".cl-dlg .cl-clear-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await sleep(400);
  const markers = () => ev(`[...document.querySelectorAll('#log .marker')].map((m) => m.textContent)`);
  const m1 = await markers();
  ok("CLR-menu", /^Clear context .+ in this browser$/.test(cd.h) && /^Start this agent fresh\?/.test(cd.p) && cd.go === "Clear" && /Agent 1B · OpenRouter forgets this conversation/.test(cd.p) && m1.length === 1 && /^Context cleared · /.test(m1[0]), "Clear context…: asked first, then a \"Context cleared\" line in the log", { cd, m1 });
  // ("/clear": the same confirm; Cancel clears nothing; the command is never sent)
  await say("/clear");
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await click(`([...document.querySelectorAll('.cl-dlg button')].find((b) => b.textContent === 'Cancel'))`);
  await sleep(300);
  ok("CLR-slash-cancel", (await markers()).length === 1 && (await fieldText() ?? "") === "" && (await ev(`[...document.querySelectorAll('#log .user')].every((u) => !u.textContent.includes('/clear'))`)), "/clear: the confirm; Cancel clears nothing; the command isn't sent");
  await say("/clear");
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await click(".cl-dlg .cl-clear-go");
  await sleep(400);
  const st = await chats();
  const omt = st.threads.find((t) => t.id === "omchat");
  ok("CLR-slash", (await markers()).length === 2 && omt.entries.filter((e) => e.marker === "context-cleared").length === 2 && !omt.entries.some((e) => e.kind === "user" && e.text === "/clear"), "/clear, confirmed: a second line; nothing sent", omt.entries.map((e) => e.marker ?? e.kind));
  // (Clone… of it: nothing said since the clear, so no summary to start with)
  const cloneDlg = async () => {
    await click("#threads .thread-more");
    await until(`!!document.querySelector('.tmenu')`, 3000);
    await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clone…'))`);
    await until(`!!document.querySelector('.cl-dlg')`, 3000);
  };
  await cloneDlg();
  const none = await ev(`({ off: document.querySelector('.cl-dlg .cl-summary').disabled, why: document.querySelector('.cl-dlg .cl-summary').closest('label').title })`);
  ok("CL-cleared", none.off && /since its context was cleared/.test(none.why), "a cleared chat's clone: no summary of what was said before the clear", none);
  // (Clone… with a summary: the model and its settings, not its transcript; the summary for its first message)
  await fresh({ threads: kept });
  await cloneDlg();
  const od = await ev(`({ agent: [...document.querySelectorAll('.cl-dlg dd')][1]?.textContent, summary: document.querySelector('.cl-dlg .cl-summary').disabled })`);
  await click(".cl-dlg .cl-summary");
  await click(".cl-dlg .cl-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await sleep(500);
  const st2 = await chats();
  const oc = st2.threads.find((t) => t.id === st2.current);
  ok("CL-open-model", od.agent === "Agent 1B · OpenRouter · temperature 0.3" && !od.summary && oc.id !== "omchat" && oc.openModel?.model === "tiny/agent-1b" && oc.openModel.temperature === 0.3 && !oc.omSession && /You are a clone of another chat's agent/.test(oc.openModel.preamble ?? "") && !/Open model chat/.test(oc.openModel.preamble) && /It is 4\./.test(oc.openModel.preamble ?? ""), "an open model's clone: its model and settings, never its transcript; ticked, the summary for its first message", { od, oc: { openModel: oc.openModel, omSession: !!oc.omSession } });
  // (a clone cleared before its first message: its summary goes too)
  const requests = (word) => asked.filter((b) => b.includes(word));
  const heard = async (word) => { for (let i = 0; i < 200 && !requests(word).length; i++) await sleep(50); return requests(word).at(-1) ?? ""; };
  const chatKept = (over) => ({ current: "omchat", threads: [{ id: "omchat", title: "New chat", applied_seq: 4, artifacts: [], openModel: om, entries: [], ...over }] });
  await fresh({ threads: chatKept({ openModel: { ...om, preamble: "You are a clone. OLD-SUMMARY" } }) });
  await say("/clear");
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await click(".cl-dlg .cl-clear-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await say("FRESH-QUESTION");
  const cleared = await heard("FRESH-QUESTION");
  ok("CLR-summary", !!cleared && !/OLD-SUMMARY/.test(cleared), "a clone cleared before its first message: the model gets only the new question", cleared.slice(-300));
  // (Stop and clear with a message queued: the line, then the queued message, which the model gets with nothing before it)
  await fresh({ threads: chatKept({ entries: kept.threads[0].entries.slice(0, 2) }) });
  await say("SLOW-ONE", `!document.querySelector('#stop').hidden`);
  await heard("SLOW-ONE");
  await queue("QUEUED-NEXT");
  await say("/clear");
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await click(".cl-dlg .cl-clear-go");
  // (the whole request: its working folder is a new one too, not named by what was said before)
  const next = await heard("QUEUED-NEXT");
  await until(`document.querySelector('#stop').hidden`, 10000).catch(notYet);
  const line = (await chats()).threads[0].entries.map((e) => e.marker ?? e.text ?? e.outcome);
  ok("CLR-queue", !!next && !/SLOW-ONE|2\+2|What is 2|It is 4/.test(next) && line.slice(-4).join() === "interrupted,context-cleared,QUEUED-NEXT,completed", "Stop and clear with a message queued: cleared first, then the message, with nothing of before", { line, next: next.slice(-400) });
  // (two messages queued, and Stop and clear in the first one's turn: the second is above the line, its answer below it.
  //  Another model, which has only the chat's words, is given that exchange, and nothing else of before)
  await fresh({ threads: chatKept({ entries: kept.threads[0].entries.slice(0, 2) }) });
  await say("SLOW-FIRST", `!document.querySelector('#stop').hidden`);
  await heard("SLOW-FIRST");
  await queue("SLOW-REFERENCES");
  await queue("SUGGEST-A-TITLE");
  await click("#stop");
  await heard("SLOW-REFERENCES");
  await say("/clear");
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await click(".cl-dlg .cl-clear-go");
  await heard("SUGGEST-A-TITLE");
  await until(`document.querySelector('#stop').hidden`, 10000).catch(notYet);
  const split = (await chats()).threads[0], order = split.entries.map((e) => e.marker ?? e.text ?? e.outcome);
  await fresh({ threads: { current: "omchat", threads: [{ ...split, openModel: { ...om, model: "tiny/agent-2b", name: "Agent 2B" } }] } });
  await say("What did I just ask you?");
  const sentTo = JSON.parse(await heard("What did I just ask you?") || "{}").messages?.at(-1)?.content, other = Array.isArray(sentTo) ? sentTo.map((c) => c.text ?? "").join("") : String(sentTo);
  ok("CLR-split", order.slice(-3).join() === "interrupted,context-cleared,completed" && /Person: SUGGEST-A-TITLE\n\nAgent: STAND-IN ANSWER/.test(other) && !/SLOW-|2\+2|It is 4/.test(other), "Stop and clear with two messages queued: another model is given the one answered since, with its answer", { order, other: other.slice(-600) });
  // (a clone's first request: nothing of a note (nor of the title made of one) or of a message still queued)
  await fresh({ threads: chatKept({}) });
  await queue("NOTE-ONLY", 2);
  await say("PUBLIC-QUESTION", `/STAND-IN ANSWER/.test(document.querySelector('#log').innerText) && document.querySelector('#stop').hidden`);
  await say("SLOW-TWO", `!document.querySelector('#stop').hidden`);
  await queue("UNSENT");
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clone…'))`);
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  await click(".cl-dlg .cl-summary");
  await click(".cl-dlg .cl-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await say("FOLLOW-UP");
  const first = await heard("FOLLOW-UP");
  ok("CL-unsent", /PUBLIC-QUESTION/.test(first) && !/NOTE-ONLY|UNSENT/.test(first), "a clone's first request: the exchange, no note, nothing still queued", first.slice(-600));
  ok("OM-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- Clone with a cell of the shown chat's notebook running: asked first, as New chat asks; kept running, the chat
  //      stays, the clone in the list
  const nb = { id: "/slow.ipynb", kind: "notebook", title: "slow.ipynb", path: "/slow.ipynb", body: "notebook", turn_id: "" };
  await fresh({ threads: { current: "nb", threads: [{ id: "nb", title: "Slow", applied_seq: 0, artifacts: [], entries: [] }] } });
  await until(`!!globalThis[Symbol.for('sagebrush.file-locations.v1')]?.registered.get('browser')`, 20000);
  await ev(`globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser').create('/slow.ipynb', new TextEncoder().encode(${JSON.stringify(JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: "import time\nfor i in range(1200):\n    time.sleep(0.05)" }], metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, nbformat: 4, nbformat_minor: 5 }))})).then(() => true)`);
  await ev(`(() => { const s = JSON.parse(localStorage.getItem(${JSON.stringify(STORE)})); s.threads[0].id = s.current = "nb2"; s.threads[0].artifacts = [${JSON.stringify(nb)}]; localStorage.setItem(${JSON.stringify(STORE)}, JSON.stringify(s)); return true; })()`);
  await ev(`window.__sbChatStore.flush()`);
  await send("Page.navigate", { url: `${origin}/agents/?ui=next&chat=nb2` });
  await sleep(300);
  // (shown: until its cells are all there they're hidden, and nothing of them can be clicked)
  await until(`!!document.querySelector('#artifacts .runb') && !document.querySelector('#artifacts .nb-opening')`, 60000);
  // (the running mark is a dot on the icon: neither the tab nor the notebook under it moves as a cell starts)
  const boxes = () => ev(`[...document.querySelectorAll("#artifacts .tab-wrap, #artifacts .tab, #artifacts .sbnb .cell")].map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.width].map((n) => Math.round(n * 10) / 10).join(); }).join(" ")`);
  const idle = await boxes();
  await click("#artifacts .runb");
  await until(`/· running/.test(document.querySelector('#artifacts .tab.on')?.textContent ?? '')`, 120000);
  await sleep(300);
  const busy = await boxes(), dot = await ev(`(() => { const s = getComputedStyle(document.querySelector("#artifacts .tab.on .tab-ic.runs"), "::after"); return s.width + " " + s.position; })()`);
  ok("RUN-same-size", idle && idle === busy && dot === "7px absolute", "a cell starts: a dot on the tab's icon says so, and nothing changes its size or place", { idle, busy, dot });
  const cloneIt = async () => {
    await click("#threads .thread.on + .thread-more");
    await until(`!!document.querySelector('.tmenu')`, 3000);
    await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clone…'))`);
    await until(`!!document.querySelector('.cl-dlg')`, 3000);
    await click(".cl-dlg .cl-go");
    await until(`!document.querySelector('.cl-dlg')`, 5000);
  };
  await cloneIt();
  // (its notebook goes on behind, as when any chat is left: nothing to ask)
  const gone = await maybe(`/\\(clone\\)/.test(document.querySelector('#threads .thread.on')?.textContent ?? '')`, 10000), asks = await ev(`document.querySelector("#close-running").open`);
  ok("CL-running", gone && !asks && (await chats()).current !== "nb2", "Clone with a cell running: the clone is shown, nothing asked", { gone, asks });
  const RUNS = `/· running/.test(document.querySelector('#artifacts .tab.on')?.textContent ?? '')`;
  ok("CL-running-with", await maybe(RUNS, 5000), "…the clone has the same notebook open, its cell running on", await ev(`document.querySelector('#artifacts')?.innerText.slice(0, 300)`));
  await click(`#threads .thread[data-thread="nb2"]`);
  ok("CL-running-on", await maybe(RUNS, 5000), "…and so has the chat it was cloned from, shown again", await ev(`document.querySelector('#artifacts')?.innerText.slice(0, 300)`));

  // ==== the chats' titles, and the empty ones (agent-chat/title.ts, page/sidebar.ts)
  {
    const said = (id, ...texts) => texts.map((text, i) => ({ kind: "user", id: id + i, text, mode: "note", time: i + 1 }));
    const chat = (id, title, entries = [], over = {}) => ({ id, title, entries, artifacts: [], applied_seq: 0, ...over });
    await fresh({ threads: { current: "shown", threads: [chat("e1", "New chat"), chat("greeted", "hi", said("g", "hi", "Factor 91")), chat("mine", "Mine", said("m", "hi")), chat("later", "For later"), chat("pin", "New chat", [], { pinned: true }), chat("file", "New chat", [], { artifacts: [{ id: "a.md", kind: "markdown", title: "a.md", body: "x", turn_id: "" }] }), chat("e2", "New chat"), chat("shown", "New chat")] } });
    const rows = () => ev(`[...document.querySelectorAll('#threads .thread')].map((x) => x.dataset.thread + ":" + x.textContent)`);
    const first = await rows();
    ok("TI-listed", first.sort().join() === ["file:New chat", "greeted:Factor 91", "later:For later", "mine:Mine", "pin:New chat", "shown:New chat"].join(), "listed: every chat but the empty ones (the one shown is); one called by its greeting has its title; names given stay", first);
    ok("TI-kept", ["e1", "e2"].every((id) => first.every((x) => !x.startsWith(id)) ) && (await chats()).threads.filter((t) => ["e1", "e2"].includes(t.id)).length === 2, "the empty ones are kept, not deleted");
    const fresh1 = async () => { const was = await ev(`document.querySelector('#threads .thread.on').dataset.thread`); await click("#new"); await until(`document.querySelector('#threads .thread.on')?.dataset.thread !== ${JSON.stringify(was)}`, 5000); await sleep(100); return ev(`document.querySelector('#threads .thread.on').dataset.thread`); };
    const one = await fresh1();
    const left = await rows();
    ok("TI-left", !left.some((x) => x.startsWith("shown:")) && left.some((x) => x.startsWith(one)), "an empty chat left for a new one: no longer listed", left);
    await field();
    await send("Input.insertText", { text: "half a thought" });
    await sleep(100);
    const two = await fresh1();
    const drafted = await rows();
    await click(`#threads .thread[data-thread="${one}"]`);
    await until(`document.querySelector('#editor textarea, #editor .mb')?.closest('#editor').textContent.includes('half a thought') || document.querySelector('#editor textarea')?.value === 'half a thought'`, 5000);
    await field(); await empty();
    await fresh1();
    ok("TI-draft", drafted.some((x) => x.startsWith(one)) && drafted.some((x) => x.startsWith(two)) && !(await rows()).some((x) => x.startsWith(one)), "one with words in its box is listed; once they're gone and it's left, it isn't", { drafted, now: await rows() });
    const note = async (text) => { await field(); await send("Input.insertText", { text }); await key("Enter", 2, "Enter", 13); await sleep(150); }, title = () => ev(`document.querySelector('#threads .thread.on').textContent`);
    await note("hi");
    const t1 = await title();
    await note("**Factor** `8051` with [rho](https://x.org)");
    const t2 = await title();
    ok("TI-greeting", t1 === "hi" && t2 === "Factor 8051 with rho", "a greeting's title goes when a message says more, its Markdown gone", { t1, t2 });
    // (a name given, one the page might have given itself: kept from then on, after a reload too)
    const rename = async (to) => { await click("#threads .thread.on + .thread-more"); await until(`!!document.querySelector('.tmenu')`, 3000); await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Rename'))`); await until(`!!document.querySelector('#threads input.trename')`, 3000); if (to) await send("Input.insertText", { text: to }); await key("Enter", 0, "Enter", 13); await sleep(100); };
    const greet = await fresh1();
    await note("hi");
    await rename("hi");
    await chats();
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&chat=${greet}` });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(greet)}`);
    await note("Plot sin(x)");
    const st = (await chats()).threads.find((t) => t.id === greet);
    ok("TI-named", (await title()) === "hi" && st.title === "hi" && st.named === true && st.entries.length === 2, "the person names a chat \"hi\": it stays \"hi\", after a reload and a message that says more", st && { title: st.title, named: st.named, n: st.entries.length });
    ok("TI-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }

  // ==== tool calls (view.ts, page/render.ts): over, a quiet line; several, one line of steps
  {
    await fresh({ speed: 0.6 });
    await say("fix the failing tests", `/^Running /.test(document.querySelector('#log .status.working .now')?.textContent ?? "")`);
    const run = await ev(`({ row: !!document.querySelector('#log details.tool.running')?.getClientRects().length, marks: [...document.querySelectorAll('#log .turn .spinner')].filter((e) => e.getClientRects().length).length })`);
    ok("TS-running", !run.row && run.marks === 1, "a call that runs: said in the turn's last line, with one mark, in no row of its own", run);
    await until(`/^2 steps/.test(document.querySelector('#log details.steps > summary')?.textContent ?? "")`, 30000);
    const S = `document.querySelector('#log details.steps')`;
    const line = await ev(`(() => { const s = ${S}, c = (x) => getComputedStyle(x), m = document.createElement('i'); m.style.color = 'var(--muted)'; const b = document.createElement('i'); b.style.color = 'var(--bad)'; document.body.append(m, b); const r = { text: s.firstElementChild.textContent, open: s.open, muted: c(s.firstElementChild).color === c(m).color, bad: c(s.querySelector('summary .bad')).color === c(b).color, rows: s.querySelectorAll('details.tool').length }; m.remove(); b.remove(); return r; })()`);
    ok("TS-line", /^2 steps, 1 failed · \d+\.\d s$/.test(line.text) && !line.open && line.muted && line.bad && line.rows === 2, "two calls over: one muted line that says how many, how many failed (in the error colour) and how long", line);
    // (the answer streams on, its turn drawn again at each piece: a slow press still opens the line)
    const grows = async () => { const n = () => ev(`document.querySelector('#log .turn').textContent.length`), a = await n(); await sleep(250); return (await n()) > a; };
    const slowPress = async (sel) => { const [x, y] = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; })()`); await mouse(x, y, "mousePressed"); await sleep(250); await mouse(x, y, "mouseReleased"); await sleep(120); };
    await until(`!!document.querySelector('#log .turn > details.steps ~ .msg')`, 30000);
    const streaming = await grows();
    await slowPress("#log details.steps > summary");
    const opened = await ev(`${S}.open`);
    ok("TS-press", streaming && opened && (await grows()) && (await ev(`${S}.open`)), "pressed while the answer streams: it opens, stays open, and the answer goes on", { streaming, opened });
    // (its first row by the keyboard: the focus stays on it as the turn is drawn again)
    await ev(`(${S}.querySelector('summary').focus(), true)`);
    await key("Tab", 0, "Tab", 9);
    const on = `document.activeElement?.parentElement?.dataset?.k`, k0 = await ev(on);
    await sleep(200);
    // (with its character, as a real one has: what opens a line)
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await sleep(200);
    const rowOpen = await ev(`({ k: ${on}, open: ${S}.querySelector('details.tool').open, pre: ${S}.querySelector('details.tool pre.out')?.getClientRects().length })`);
    ok("TS-keys", /^tool:/.test(k0) && rowOpen.k === k0 && rowOpen.open && rowOpen.pre === 1, "Tab goes to its first row, Enter opens it; the focus stays there while the answer streams", { k0, rowOpen });
    // (allowed: the edit is a row of its own, never in the steps)
    await until(`!!document.querySelector('#log [data-approve="1"]')`, 60000);
    await click('#log [data-approve="1"]');
    // (in the steps at the turn's end, as all of them are there; its own row once more is said, or the turn is over)
    await until(`!!document.querySelector('#log .turn > details.tool.ok[data-k="tool:t2"]')`, 30000);
    const edit = await ev(`(() => { const d = document.querySelector('#log details.tool[data-k="tool:t2"]'), s = getComputedStyle(d.firstElementChild); return { out: !d.closest('details.steps'), seen: d.getClientRects().length, green: s.color === 'rgb(47, 125, 58)', bold: +s.fontWeight > 500, ticks: d.querySelectorAll('.ok').length, kept: ${S}.open }; })()`);
    ok("TS-edit", edit.out && edit.seen && !edit.green && !edit.bold && !edit.ticks && edit.kept, "a file changed: its row stays in view, neither green nor bold nor ticked", edit);
    await click("#stop");

    // (find: text in a row's output inside the steps, opened for it and closed again after)
    const call = (i, over = {}) => [`c${i}`, { call: `c${i}`, tool: "Ran command", name: "Ran command", summary: `make part${i}`, status: "ok", output: `built part ${i}`, duration_ms: 300, ...over }];
    const tools = [call(1), call(2), call(3, { output: "the needle" }), call(4, { tool: "Wrote", name: "Wrote", summary: "notes.md" }), call(5)];
    await fresh({ threads: { current: "s", threads: [{ id: "s", title: "S", artifacts: [], applied_seq: 0, entries: [{ kind: "user", id: "u", text: "go", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T", state: "completed", outcome: "completed", parts: [...tools.map(([id]) => ({ kind: "tool", call: id })), { kind: "message", id: "m", revision: 1, text: "Done.", truncated: false }], tools: Object.fromEntries(tools), attention: {}, started: 2, finished: 3 }] }] } });
    const shape = await ev(`[...document.querySelectorAll('#log .turn > details')].map((d) => d.className + ':' + d.firstElementChild.textContent.trim())`);
    ok("TS-shape", shape.length === 3 && shape[0] === "steps:3 steps · 0.9 s" && /^tool ok:•\s*Wrote notes\.md/.test(shape[1]) && /make part5/.test(shape[2]), "three calls, a file written, one call: a line of steps, the file's row, the call's row", shape);
    await click(".sb-find-btn");
    await ev(`(() => { const i = document.querySelector('.sb-find input'); i.value = 'needle'; i.dispatchEvent(new Event('input')); return true; })()`);
    await until(`window.__sbFind.state().count === 1`, 5000);
    await sleep(300);
    const found = await ev(`(() => { const s = ${S}, r = [...(CSS.highlights.get('sb-find-cur') ?? [])][0]?.getBoundingClientRect(); return { open: s.open, row: s.querySelector('[data-k="tool:c3"]').open, h: r?.height ?? 0 }; })()`);
    await click('.sb-find button[aria-label="Close find"]');
    await sleep(200);
    ok("TS-find", found.open && found.row && found.h > 0 && !(await ev(`${S}.open`)), "find in the chat: the steps and the row that hold it opened, and closed again after", found);
    await ev(`(navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }, true)`);
    await click("#copychat");
    await maybe(`!!window.__copied`, 3000);
    ok("TS-copy", (await ev(`['make part1', 'make part2', 'make part3', 'notes.md', 'make part5'].every((x) => window.__copied.includes(x))`)), "Copy chat has every call", await ev(`window.__copied`));
    ok("TS-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }

  // ==== the classic UI: none of it
  await fresh({ query: "&ui=classic", speed: 0.1 });
  await field();
  await paste("import os\nprint(os.getcwd())\n");
  await sleep(200);
  const classic = await ev(`({ next: document.body.classList.contains('ui-next'), bar: !!document.querySelector('.sp-bar:not([hidden])'), copy: !!document.querySelector('.copy-code') })`);
  ok("CL-classic-none", !classic.next && !classic.bar && !classic.copy, "classic: no paste bar, no copy button", classic);
  await ev(`(() => { const ta = document.querySelector('#editor textarea'); ta.value = 'plot a Fourier series'; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await key("Enter", 8, "Enter", 13);
  await until(`!document.querySelector('#stop').hidden`, 10000);
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  const cm = await menuItems();
  await ev(`(document.querySelector('.tmenu')?.remove(), true)`);
  await click("#stop");
  await until(`document.querySelector('#stop').hidden`, 10000);
  await sleep(300);
  ok("CL-classic-menu", cm.join() === "Rename,Pin,Delete" && (await ev(`document.querySelectorAll('#log button.retry').length`)) === 0, "classic: the menu as before; no Retry", cm);
  // ---- an answer's picture from another site: a button, which loads it
  {
    const at = `http://127.0.0.1:${stub.address().port}`, srcs = [`${at}/cors.png`, `${at}/corp.png`];
    const turn = { ...ended("T1", "u1", "completed"), parts: [{ kind: "message", id: "m1", revision: 1, truncated: false, text: srcs.map((s) => `Here: ![a dot](${s})`).join("\n\n") }] };
    const shown = `[...document.querySelectorAll('#log img')].map((i) => i.naturalWidth === 1 ? new URL(i.src).pathname + ' ' + i.alt : 'broken').join()`, buttons = `document.querySelectorAll('#log button.remote-picture').length`;
    for (const ui of ["next&chat", "classic"]) {
      const name = ui.split("&")[0];
      await fresh({ query: `&ui=${ui}`, threads: { current: "p", threads: [{ id: "p", title: "P", applied_seq: 3, artifacts: [], entries: [said("u1", "hi"), turn] }] } });
      const there = await maybe(`${buttons} === 2`, 10000);
      await sleep(300);
      const before = pictures.splice(0).length;
      for (let i = 0; there && i < 2; i++) await click("#log button.remote-picture");
      ok(`RP-${name}`, there && before === 0 && await maybe(`${shown} === "/cors.png a dot,/corp.png a dot"`, 5000), "pictures of another site in an answer: nothing is asked for before a button is clicked, then the picture shows, whichever way its site allows it", [there, before, pictures, await ev(shown)]);
      if (name === "next") {
        await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
        const dark = await ev(`document.documentElement.classList.contains("themed") && matchMedia("(prefers-color-scheme: dark)").matches`);
        const paper = await ev(`[...document.querySelectorAll('#log .msg img')].map(i => getComputedStyle(i).backgroundColor)`);
        ok("RP-paper", dark && paper.length === 2 && paper.every(c => c === "rgb(255, 255, 255)"), "an answer's pictures have a white background on a dark page", paper);
        await send("Emulation.setEmulatedMedia", { features: [] });
      }
      if (name === "classic") continue; // (no open model answers there; both draw a turn again by the same code)
      // (the second of two of one address, clicked while the answer is being written, and not loaded yet when more comes)
      await fresh({ query: `&ui=${ui}`, threads: kept });
      await say("PICTURES", `${buttons} === 2`);
      pictures.length = 0;
      await click(`(document.querySelectorAll('#log button.remote-picture')[1])`);
      await sleep(100);
      restOf();
      const more = await maybe(`/STAND-IN ANSWER/.test(document.querySelector('#log').innerText) && document.querySelector('#stop').hidden`, 10000);
      ok("RP-stream", more && await maybe(`${shown} === "/slow.png two" && ${buttons} === 1`, 5000) && pictures.length === 1, "…one clicked while the answer is still written stays as more comes, asked for once; the other keeps its button", [more, pictures, await ev(shown), await ev(buttons)]);
      pictures.length = 0;
    }
  }
  await fresh({ query: "&ui=classic", threads: { current: "e", threads: [{ id: "e", title: "E", applied_seq: 3, artifacts: [], entries: [said("u1", "hi"), { ...ended("T1", "u1", "error"), error: { code: "no_provider", message: "No provider" } }] }] } });
  await until(`!!document.querySelector('#log .turn-error')`, 10000).catch(notYet);
  ok("CL-classic-error", (await ev(`document.querySelector('#log .turn-error')?.textContent`)) === "Error: No provider", "classic: an open model's error said as before", await ev(`document.querySelector('#log .turn-error')?.textContent`));
  ok("CL-classic-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  // ---- a message's own lines (two spaces at a line's end are Markdown's line break: one, not two)
  for (const ui of ["next&chat", "classic"]) {
    const name = ui.split("&")[0], text = "one\ntwo  \nthree $a\n+b$ x\n\n- four\n  fourth\n- filler\n\nseven<br>\neight\n\nnine\nten\n===\n\n| a |\n|---|\n| b |";
    const pairs = [["one", "two"], ["two", "three"], ["four", "fourth"], ["seven", "eight"], ["nine", "ten"]];
    await fresh({ query: `&ui=${ui}`, threads: { current: "l", threads: [{ id: "l", title: "L", applied_seq: 3, artifacts: [], entries: [said("u1", text), { ...ended("T1", "u1", "completed"), parts: [{ kind: "message", id: "m1", revision: 1, truncated: false, text: "five\nsix" }] }] }] } });
    // (how many lines lie between the words of each pair, by their places on the page)
    const lines = (box, of) => ev(`(() => { const box = document.querySelector(${JSON.stringify(box)}); if (!box) return null; const at = (w) => { const t = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); while (t.nextNode()) { const i = t.currentNode.data.search(new RegExp("\\\\b" + w + "\\\\b")); if (i < 0) continue; const r = document.createRange(); r.setStart(t.currentNode, i); r.setEnd(t.currentNode, i + w.length); return [r.getBoundingClientRect().y, parseFloat(getComputedStyle(t.currentNode.parentElement).lineHeight) || 24]; } return [NaN, 1]; }; return ${JSON.stringify(of)}.map(([a, b]) => { const x = at(a), y = at(b); return Math.round((y[0] - x[0]) / y[1]); }).join(); })()`);
    await maybe(`/five/.test(document.querySelector('#log').innerText) && !!document.querySelector('#log .user .bubble .katex')`, 10000);
    const sent = await lines("#log .user .bubble", pairs), answer = await lines("#log .msg", [["five", "six"]]);
    await field();
    await send("Input.insertText", { text });
    await ev(`(document.activeElement.blur(), true)`);
    await maybe(`!!document.querySelector('#editor .mb-block p')`, 5000);
    const box = await lines("#editor", pairs);
    ok(`LB-${name}`, sent === "1,1,1,1,1" && box === "1,1,1,1,1" && answer === "0", "a message's lines are where the person broke them, in the chat and in the box; an answer's Markdown is as it was", { sent, box, answer });
  }

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  stub.closeAllConnections?.(); stub.close();
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
