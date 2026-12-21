// ci: web-artifacts.1 order=24 runner=bun chrome
// The next UI's chat polish (page landing N6a, page/chat-polish.ts): smart paste in the composer, a code block in the
// person's message boxed with the copy button over it, Retry on an interrupted turn, the chat's ⋯ menu (by right-click
// and keys too) with Clone… and Clear context… (and "/clear"), and Escape, which stops a running turn only from the
// composer with nothing open (William, Dec 17: a turn "Interrupted" he never stopped). The classic UI (the default)
// shows none of it, as before. The scripted agent answers; an open model's chat is one kept in the chats' store (its
// model is never asked: nothing here runs a turn on it).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-chat-polish.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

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
  const { guessLanguage, pasteChoices, fenced, isBlockPaste } = await import("../workspace/agent-chat/smart-paste.ts");
  const py = "import numpy as np\n\ndef f(x):\n    return np.sin(x)\n";
  ok("SP-guess", guessLanguage(py)?.id === "python" && guessLanguage("\\begin{align}\n  x &= \\frac{1}{2}\n\\end{align}")?.id === "latex" && guessLanguage('{"a": [1, 2]}')?.id === "json" && guessLanguage("R.<x> = PolynomialRing(QQ)\nf = x^2 + 1\nf.factor()")?.id === "sage", "the language guessed: Python, LaTeX, JSON, Sage");
  const prose = pasteChoices("Dear William,\nthe proof works.\nBest");
  ok("SP-choices", pasteChoices(py).default === "lang" && pasteChoices(py).choices.join() === "markdown,code,lang" && prose.default === "markdown" && !prose.lang, "code: its language first; prose: Markdown", { py: pasteChoices(py), prose });
  ok("SP-fence", fenced("a ``` b\nc", "text") === "````text\na ``` b\nc\n````" && fenced("x", "", "before", "after") === "\n```\nx\n```\n", "a fence longer than any run of backticks in it, on lines of its own");
  ok("SP-threshold", !isBlockPaste("one short line") && isBlockPaste("two\nlines") && isBlockPaste("x".repeat(400)), "the bar for two lines or a long one only");
}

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
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const maybe = (expr, ms) => until(expr, ms).then(() => true, () => false);
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh page: chats cleared, then `threads` (a chats' record, the old single key the store merges in) if given.
   *  (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat) */
  const fresh = async ({ query = "&ui=next&chat", speed = 20, threads = null } = {}) => {
    const url = `${origin}/agents/?speed=${speed}${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    await ev(`(async () => { localStorage.clear(); sessionStorage.clear(); ${threads ? `localStorage.setItem(${JSON.stringify(STORE)}, ${JSON.stringify(JSON.stringify(threads))});` : ""} await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-agents-chats"); q.onsuccess = q.onerror = q.onblocked = () => r(); }); })()`);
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
  /** A paste into the composer's field, as the browser dispatches one (its text in the clipboard data). */
  const paste = (text) => ev(`(() => { const ta = document.querySelector('#editor textarea'); const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)}); ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  const fieldText = () => ev(`document.querySelector('#editor textarea')?.value ?? null`);
  const running = () => ev(`!document.querySelector('#stop').hidden`);
  const interrupted = () => ev(`[...document.querySelectorAll('#log .turn .status')].some((x) => x.textContent === 'Interrupted')`);
  const chats = () => ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return { current: r.current, threads: r.threads }; })()`);
  const menuItems = () => ev(`[...document.querySelectorAll('.tmenu button')].map((b) => b.textContent)`);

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
  await sleep(1100); // (Ctrl+Shift+V's plain paste is the one within a second of it)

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
  // (the scripted agent's tool output is a code block too)
  // (its output done and the turn waiting on the person: nothing scrolls under the pointer)
  await say("fix the failing tests", `!!document.querySelector('#log .attention.open') && [...document.querySelectorAll('#log pre.out')].some((p) => p.offsetHeight > 0)`);
  await sleep(300);
  // (the turn drawn again as it goes moves its rows: the pointer put over the output where it is now, a few times)
  let overOut = false, out = null;
  for (let i = 0; i < 6 && !overOut; i++) {
    // (one the pointer can reach where it is: its middle hit-tests to it)
    out = await ev(`(() => { for (const p of document.querySelectorAll('#log pre.out')) { const d = p.closest('details'); if (d && !d.open) d.open = true; p.scrollIntoView({ block: 'center' }); const r = p.getBoundingClientRect(), x = r.x + 20, y = r.y + Math.min(r.height / 2, 30); if (document.elementFromPoint(x, y)?.closest('pre.out') === p) return [x, y]; } return null; })()`);
    if (!out) { await sleep(500); continue; }
    await mouse(1, 1, "mouseMoved", { button: "none", clickCount: 0 });
    await mouse(out[0], out[1], "mouseMoved", { button: "none", clickCount: 0 });
    overOut = await maybe(`!document.querySelector('.copy-code').hidden && !!document.elementFromPoint(${out[0]}, ${out[1]})?.closest('pre.out')`, 800);
  }
  ok("CC-tool-output", overOut, "…and over a tool's output (its row opened)", out);

  // ---- Retry: a turn stopped with Stop gets Retry (no other model to choose for the scripted agent); a click runs the
  //      same message again as a new turn below, never a second copy of the message
  await fresh({ speed: 0.1 });
  await say("plot a Fourier series", `!document.querySelector('#stop').hidden`);
  await click("#stop");
  await until(`document.querySelector('#stop').hidden`, 10000);
  await until(`!!document.querySelector('#log .turn button.retry')`, 5000).catch(() => {});
  const rt = await ev(`[...document.querySelectorAll('#log .turn button.retry')].map((b) => b.textContent)`);
  ok("RT-offered", (await interrupted()) && rt.join() === "Retry", "an interrupted turn: Retry (and no other model to choose for this agent)", rt);
  await click("#log .turn button.retry");
  await maybe(`!document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length === 2`, 5000);
  const after = await ev(`({ turns: document.querySelectorAll('#log .turn').length, users: document.querySelectorAll('#log .user').length, retried: document.querySelector('#log .turn .status.retried')?.textContent ?? null, buttons: document.querySelectorAll('#log button.retry').length, running: !document.querySelector('#stop').hidden })`);
  ok("RT-retried", after.turns === 2 && after.users === 1 && after.retried === "Retried below" && after.buttons === 0 && after.running, "Retry: a new turn below, the same message once, the old turn \"Retried below\"", after);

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
  ok("CM-right-click", rc && Math.abs(rc.x - Math.round(row[0])) <= 2 && rc.items.join() === "Rename,Pin,Clone…,Delete" && rc.focus === "Rename", "right-click on a chat: its menu there, first item focused; Clone… (no Clear context… for the scripted agent)", rc);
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
  await until(`document.querySelectorAll('#log .turn').length === 2`, 10000).catch(() => {});
  const omView = await ev(`({ pi: !!document.querySelector('#log .turn .avatar svg.pi-mark'), retry: [...document.querySelectorAll('#log .turn button.retry')].map((b) => b.textContent), err: [...document.querySelectorAll('#log .turn-error')].map((x) => x.textContent) })`);
  ok("OM-pi", omView.pi, "an open model's turns: Pi's mark");
  ok("OM-retry-other", omView.retry.join() === "Retry,Retry with another model…", "its failed turn: Retry, and Retry with another model…", omView.retry);
  ok("OM-wording", omView.err.join() === "Your OpenRouter key is out of credit.", "a key's used-up credit in its own words, no \"Error:\"", omView.err);
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  ok("CC-menu", (await menuItems()).join() === "Rename,Pin,Clone…,Clear context…,Delete", "an open model's chat: Clone… and Clear context…", await menuItems());
  await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clear context…'))`);
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  const cd = await ev(`({ h: document.querySelector('.cl-dlg h2')?.textContent, go: document.querySelector('.cl-dlg .cl-clear-go')?.textContent, p: document.querySelector('.cl-dlg p')?.textContent })`);
  await click(".cl-dlg .cl-clear-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await sleep(400);
  const markers = () => ev(`[...document.querySelectorAll('#log .marker')].map((m) => m.textContent)`);
  const m1 = await markers();
  ok("CLR-menu", cd.h === "Start this agent fresh?" && cd.go === "Clear" && /Agent 1B · OpenRouter forgets this conversation/.test(cd.p) && m1.length === 1 && /^Context cleared · /.test(m1[0]), "Clear context…: asked first, then a \"Context cleared\" line in the log", { cd, m1 });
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
  // (Clone… with a summary: the model and its settings, not its transcript; the summary for its first message)
  await click("#threads .thread-more");
  await until(`!!document.querySelector('.tmenu')`, 3000);
  await click(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Clone…'))`);
  await until(`!!document.querySelector('.cl-dlg')`, 3000);
  const od = await ev(`({ agent: [...document.querySelectorAll('.cl-dlg dd')][1]?.textContent, summary: document.querySelector('.cl-dlg .cl-summary').disabled })`);
  await click(".cl-dlg .cl-summary");
  await click(".cl-dlg .cl-go");
  await until(`!document.querySelector('.cl-dlg')`, 3000);
  await sleep(500);
  const st2 = await chats();
  const oc = st2.threads.find((t) => t.id === st2.current);
  ok("CL-open-model", od.agent === "Agent 1B · OpenRouter · temperature 0.3" && !od.summary && oc.id !== "omchat" && oc.openModel?.model === "tiny/agent-1b" && oc.openModel.temperature === 0.3 && !oc.omSession && /You are a clone of the agent in the chat "Open model chat"/.test(oc.openModel.preamble ?? "") && /It is 4\./.test(oc.openModel.preamble ?? ""), "an open model's clone: its model and settings, never its transcript; ticked, the summary for its first message", { od, oc: { openModel: oc.openModel, omSession: !!oc.omSession } });
  ok("OM-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
  ok("CL-classic-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
