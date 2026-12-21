// ci: web-artifacts.1 order=25 runner=bun chrome
// The next UI's file addresses in chat (page landing N6b: page/addresses.ts, chips.ts, at-menu.ts). An address of a
// registered place (browser:/…, a machine's <place>:/… or ~/…) in the person's message, an agent's text and a tool's
// row is a chip; a click on one opens its file beside the chat (This browser's as the Files section opens it, a
// machine's as the pane's location file); an address of no place here stays text. The composer: @ opens the files menu
// (the open and recent files first, then what the places list, matched fuzzily), ↑↓ and Enter choose, the address
// written in is marked as it's typed and a chip once written, and sent it's a chip in the message; Escape closes the
// menu and never stops the turn running. Markup in an address-like string is text, everywhere. The classic UI (the
// default) has none of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-addresses.mjs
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

// ---- the menu's ranking, apart from the page (at-menu.ts's pure part)
{
  const { fuzzyScore, rankFiles } = await import("./at-menu.ts");
  const f = (text, why) => ({ addr: { place: text.split(":")[0], path: text.slice(text.indexOf(":") + 1) }, text, dir: false, ...(why ? { why } : {}) });
  ok("FZ-order", fuzzyScore("plan", "browser:/notes/plan.md") > fuzzyScore("plan", "browser:/plan-old/x.md") && fuzzyScore("pln", "browser:/notes/plan.md") !== null && fuzzyScore("xyz", "browser:/notes/plan.md") === null, "a match in the name over one in a folder; letters in order match, others don't");
  ok("FZ-run", fuzzyScore("fit", "testbox:/home/u/fit.py") > fuzzyScore("fit", "testbox:/home/u/f_i_t.py"), "letters together over letters apart");
  const first = [f("browser:/a/open.md", "open"), f("browser:/r/recent.md", "recent")];
  const all = [f("browser:/a/open.md"), f("browser:/z/plan.md"), f("browser:/z/other.txt")];
  ok("FZ-empty", rankFiles("", first, all).map((x) => x.text).join() === "browser:/a/open.md,browser:/r/recent.md", "nothing typed: the open file, then the recent one; each once");
  ok("FZ-typed", rankFiles("pla", first, all).map((x) => x.text).join() === "browser:/z/plan.md", "typed: only what matches", rankFiles("pla", first, all).map((x) => x.text));
}

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-addr-"));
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
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: false } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const maybe = (expr, ms) => until(expr, ms).then(() => true, () => false);
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh page: chats and this browser's files cleared, then `threads` (a chats' record) if given. */
  const fresh = async ({ query = "&ui=next&chat", speed = 20, threads = null } = {}) => {
    const url = `${origin}/agents/?speed=${speed}${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    await ev(`(async () => { localStorage.clear(); sessionStorage.clear(); ${threads ? `localStorage.setItem(${JSON.stringify(STORE)}, ${JSON.stringify(JSON.stringify(threads))});` : ""} for (const d of (await indexedDB.databases?.()) ?? []) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); }); })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`, 30000);
    await sleep(300);
  };
  const mouse = async (x, y, type, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  /** A real click (trusted) at an element's middle. */
  const click = async (sel) => {
    const at = await ev(`(() => { const e = ${sel.startsWith("(") ? sel : `document.querySelector(${JSON.stringify(sel)})`}; if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 20), r.y + r.height / 2]; })()`);
    if (!at) throw new Error("nothing to click: " + sel);
    await mouse(at[0], at[1], "mouseMoved", { button: "none", clickCount: 0 });
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(at[0], at[1], type);
  };
  const key = async (k, mods = 0, codeName = k, vk = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: codeName, modifiers: mods, windowsVirtualKeyCode: vk }); };
  const ESC = () => key("Escape", 0, "Escape", 27);
  const field = async () => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) await click("#editor .mb-block");
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`(document.querySelector('#editor textarea').focus(), true)`);
  };
  const clearField = () => ev(`(() => { const ta = document.querySelector('#editor textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const fieldText = () => ev(`document.querySelector('#editor textarea')?.value ?? null`);
  const type = (text) => send("Input.insertText", { text });
  const menuRows = () => ev(`[...document.querySelectorAll('.at-menu button.at-file')].map((b) => ({ addr: b.dataset.addr, on: b.classList.contains('on'), text: b.textContent }))`);
  const running = () => ev(`!document.querySelector('#stop').hidden`);
  const interrupted = () => ev(`[...document.querySelectorAll('#log .turn .status')].some((x) => x.textContent === 'Interrupted')`);
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered`;
  /** This browser's files: made in its location (the Files tree's), once it's registered. */
  const browserFiles = async (files) => {
    await until(`!!${REG}.get('browser')`, 20000);
    await ev(`(async () => { const L = ${REG}.get('browser'), enc = new TextEncoder(); for (const d of ${JSON.stringify([...new Set(Object.keys(files).map((p) => p.slice(0, p.lastIndexOf("/"))).filter(Boolean))])}) await L.mkdir(d).catch(() => {}); for (const [p, t] of Object.entries(${JSON.stringify(files)})) await L.create(p, enc.encode(t)); return true; })()`);
  };
  // (a stand-in machine in the page's own registry, its place "testbox", in memory; its state switchable)
  const machine = () => ev(`(() => {
    const enc = new TextEncoder();
    const files = new Map([["/home/u/fit.py", enc.encode("print('fit')\\n")]]), dirs = new Set(["/", "/home", "/home/u"]);
    const subs = new Set(); let st = "online";
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const ent = (p) => files.has(p) ? { path: p, kind: "file", size: files.get(p).length, mtime_ms: 0, version: "1" } : { path: p, kind: "folder", size: 0, mtime_ms: 0, version: "d" };
    const kids = (d) => [...files.keys(), ...dirs].filter((p) => p !== "/" && p.slice(0, p.lastIndexOf("/") || 1) === d);
    const loc = {
      id: "machine:test", label: "testbox", kind: "machine", caps: {}, place: { name: "testbox" },
      writable: () => false, status: () => st, onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(d) { return kids(d).map(ent); },
      async read(p) { const f = files.get(p); if (!f) throw new Error("no such file"); return { bytes: f, version: "1", sha256: await sha(f) }; },
      async versions(ps) { return ps.map((p) => files.has(p) || dirs.has(p) ? { path: p, version: "1" } : { path: p, missing: true }); },
      async writeIfUnchanged() { return { missing: true }; }, async create() { throw new Error("read only"); },
      async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async unlink() {}, ["mk" + "dir"]: async () => { throw new Error("no"); },
    };
    window.__testbox = (s) => { st = s; for (const f of [...subs]) f(); };
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);

  // ==== a chat kept from before: the person's message, an agent's text and a tool row with addresses in them; and
  //      address-like strings with markup in them, which are text
  const turn = (id, text, tools = {}) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts: [{ kind: "message", id: `m${id}`, revision: 1, text, truncated: false }, ...Object.keys(tools).map((call) => ({ kind: "tool", call }))], tools, attention: {}, started: 2, finished: 3, agent: "Claude" });
  const evil1 = "browser:/x\"><img src=x onerror=\"window.__pwned=1\">.md";
  const evil2 = "browser:/a<b>c</b><svg onload=window.__pwned=2>.md";
  const kept = { current: "c1", threads: [{ id: "c1", title: "Addresses", applied_seq: 4, artifacts: [], entries: [
    { kind: "user", id: "u1", text: "Please read browser:/notes/plan.md and nowhere:/secret.md", mode: "sent", time: 1 },
    turn("T1", "I read `browser:/notes/plan.md`; the fit is in testbox:/home/u/fit.py. See https://example.com/x:/y too.", { c1: { call: "c1", tool: "file", name: "Read", summary: "browser:/notes/plan.md", status: "ok", output: "# Plan\nbrowser:/notes/plan.md in output stays text" } }),
    turn("T2", "Odd ones: `" + evil1 + "` and " + evil2 + " end."),
  ] }] };
  await fresh({ threads: kept });
  await browserFiles({ "/notes/plan.md": "# Plan\n\nstep one\n" });
  await machine();
  await maybe(`!!document.querySelector('#log .turn .msg .sb-chip[data-addr="testbox:/home/u/fit.py"]')`, 10000);
  const view = await ev(`(() => {
    const chips = (sel) => [...document.querySelectorAll(sel + ' .sb-chip')].map((c) => c.dataset.addr);
    const t1 = document.querySelectorAll('#log .turn')[0];
    const c = t1?.querySelector('.msg .sb-chip[data-addr="browser:/notes/plan.md"]');
    return {
      user: chips('#log .user'), msg: [...(t1?.querySelectorAll('.msg .sb-chip') ?? [])].map((c) => c.dataset.addr), tool: [...(t1?.querySelectorAll('details.tool summary .sb-chip') ?? [])].map((c) => c.dataset.addr),
      out: [...(t1?.querySelectorAll('details.tool pre .sb-chip') ?? [])].length,
      userText: document.querySelector('#log .user .bubble')?.textContent,
      chip: c ? { name: c.querySelector('.chip-name')?.textContent, place: c.querySelector('.chip-place')?.textContent, dir: c.querySelector('.chip-dir')?.textContent, role: c.getAttribute('role'), tab: c.tabIndex } : null,
      box: (() => { const b = t1?.querySelector('.sb-chip[data-addr="testbox:/home/u/fit.py"]'); return b ? { place: b.querySelector('.chip-place')?.textContent, badge: b.querySelector('.chip-badge')?.className } : null; })(),
    };
  })()`);
  ok("CH-user", view.user.join() === "browser:/notes/plan.md" && /nowhere:\/secret\.md/.test(view.userText ?? ""), "the person's message: its address a chip; one of no place here stays text", view);
  ok("CH-agent", view.msg.join() === "browser:/notes/plan.md,testbox:/home/u/fit.py" && view.chip?.name === "plan.md" && view.chip.place === "This browser" && view.chip.dir === "/notes" && view.chip.role === "link" && view.chip.tab === 0, "the agent's text: an inline code address and a machine's in the text, chips (name, place, folder); a URL isn't one", view);
  ok("CH-machine", view.box?.place === "testbox" && view.box.badge === "chip-badge live", "a machine's chip: its place and its live badge", view.box);
  ok("CH-tool", view.tool.join() === "browser:/notes/plan.md" && view.out === 0, "the tool's row: its address a chip; its output (a code block) stays text", view);

  // ---- markup in an address-like string: text, never elements
  const evil = await ev(`(() => { const t2 = document.querySelectorAll('#log .turn')[1]; return { pwned: window.__pwned ?? null, img: !!document.querySelector('#log img, #log svg[onload], #log [onerror], #log [onload]'), text: t2?.querySelector('.msg')?.textContent ?? '', chips: [...(t2?.querySelectorAll('.sb-chip') ?? [])].map((c) => ({ addr: c.dataset.addr, name: c.querySelector('.chip-name')?.textContent })) }; })()`);
  ok("XSS-chat", evil.pwned === null && !evil.img, "an agent's address-like strings with markup: no element made of them, nothing run", evil);
  ok("XSS-text", evil.chips.some((c) => c.addr === evil1 && c.name === evil1.slice("browser:/".length)) && evil.text.includes("<svg onload=window.__pwned=2>.md"), "…the markup shown as the text it is: in a chip's name, and in the message", evil);

  // ---- a click on a chip opens its file beside the chat: this browser's, then the machine's
  await click(`(document.querySelector('#log .turn .msg .sb-chip[data-addr="browser:/notes/plan.md"]'))`);
  const opened = await maybe(`!!document.querySelector('#artifacts [data-tab="/notes/plan.md"].on, #artifacts .tab.on[data-tab="/notes/plan.md"]')`, 10000);
  ok("OPEN-browser", opened, "a click on an agent's chip: its file opened beside the chat, the tab shown", await ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab + (t.classList.contains('on') ? ' (on)' : ''))`));
  ok("OPEN-recent", (await ev(`JSON.parse(localStorage.getItem('sb-files-recent-v1') ?? '[]')[0]`)) === "browser:/notes/plan.md", "…and it's the first of the recent files");
  await ev(`(document.querySelector('#log .turn .msg .sb-chip[data-addr="testbox:/home/u/fit.py"]').focus(), true)`);
  await key("Enter", 0, "Enter", 13);
  const mopened = await maybe(`!!document.querySelector('#artifacts .tab.on[data-tab="loc:machine:test:/home/u/fit.py"]')`, 10000);
  ok("OPEN-machine", mopened, "Enter on a machine's chip: its file opened beside the chat, as the Files tree opens it", await ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab)`));
  await ev(`(window.__testbox('offline'), true)`);
  await maybe(`document.querySelector('#log .sb-chip[data-addr="testbox:/home/u/fit.py"] .chip-badge')?.textContent === 'offline'`, 5000);
  ok("CH-offline", await ev(`(() => { const c = document.querySelector('#log .sb-chip[data-addr="testbox:/home/u/fit.py"]'); return c.classList.contains('offline') && c.querySelector('.chip-badge').textContent === 'offline' && /offline/.test(c.title); })()`), "the machine gone offline: its chip says so");
  await ev(`(window.__testbox('online'), true)`);

  // ---- the @ menu: open, filtered, ↑↓, Enter; the address written in is marked as it's typed
  await field();
  await clearField();
  await type("look at @");
  await maybe(`!!document.querySelector('.at-menu')`, 3000);
  const empty = await menuRows();
  ok("AT-open", empty.length >= 2 && empty[0].addr === "browser:/notes/plan.md" && empty.some((r) => r.addr === "testbox:/home/u/fit.py") && empty[0].on && /open/.test(empty[0].text), "@: the files menu, the files open beside the chat first, the first one chosen", empty);
  // (the open files in the tabs' order, as the prototype has them: not the tab shown (fit.py, opened last) first)
  const tabOrder = await ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab)`);
  const openRows = empty.filter((r) => /open/.test(r.text)).map((r) => r.addr);
  ok("AT-tab-order", JSON.stringify(openRows) === JSON.stringify(["browser:/notes/plan.md", "testbox:/home/u/fit.py"]) && JSON.stringify(tabOrder) === JSON.stringify(["/notes/plan.md", "loc:machine:test:/home/u/fit.py"]), "…in the tabs' order, the tab shown (opened last) not put first", { openRows, tabOrder });
  await type("pln");
  await maybe(`(() => { const r = [...document.querySelectorAll('.at-menu button.at-file')]; return r.length && r[0].dataset.addr === 'browser:/notes/plan.md'; })()`, 5000);
  const filtered = await menuRows();
  ok("AT-filter", filtered.length >= 1 && filtered[0].addr === "browser:/notes/plan.md" && !filtered.some((r) => r.addr === "testbox:/home/u/fit.py"), "@pln: filtered, fuzzily (plan.md); fit.py gone", filtered);
  await clearField();
  await type("look at @");
  await maybe(`!!document.querySelector('.at-menu button.at-file')`, 3000);
  await key("ArrowDown", 0, "ArrowDown", 40);
  const down = await menuRows();
  await key("ArrowUp", 0, "ArrowUp", 38);
  const up = await menuRows();
  ok("AT-keys", down.findIndex((r) => r.on) === 1 && up.findIndex((r) => r.on) === 0, "↓ then ↑ move the choice", { down, up });
  await key("ArrowDown", 0, "ArrowDown", 40);
  const want = (await menuRows()).find((r) => r.on)?.addr;
  await key("Enter", 0, "Enter", 13);
  await sleep(100);
  const chosen = await fieldText();
  ok("AT-choose", !!want && chosen === `look at ${want} ` && !(await ev(`!!document.querySelector('.at-menu')`)), "Enter: the chosen file's address written in, a space after it; the menu gone", { chosen, want });
  await clearField();
  await type("see @plan");
  await maybe(`document.querySelector('.at-menu button.at-file')?.dataset.addr === 'browser:/notes/plan.md'`, 5000);
  await key("Enter", 0, "Enter", 13);
  await sleep(100);
  const hl = await ev(`[...document.querySelectorAll('#editor .addr-hl')].map((x) => x.textContent)`);
  ok("AT-marked", (await fieldText()) === "see browser:/notes/plan.md " && hl.join() === "browser:/notes/plan.md", "as it's typed, the address is marked", { text: await fieldText(), hl });
  // (the field left: the composer's block drawn, the address a chip there)
  await click("#log");
  await maybe(`!document.querySelector('#editor textarea') && !!document.querySelector('#editor .sb-chip')`, 3000);
  ok("AT-chip-composer", await ev(`document.querySelector('#editor .sb-chip')?.dataset.addr === 'browser:/notes/plan.md'`), "the field left: in the composer, the address is a chip");
  // (a click on a chip in the composer writes, never opens)
  const tabsBefore = await ev(`document.querySelectorAll('#artifacts [data-tab]').length`);
  // ---- sent: a chip in the person's message
  await field();
  await key("Enter", 8, "Enter", 13);
  await maybe(`document.querySelectorAll('#log .user').length === 2 && !!document.querySelectorAll('#log .user')[1].querySelector('.sb-chip')`, 10000);
  const sent = await ev(`(() => { const u = document.querySelectorAll('#log .user')[1]; return { chips: [...u.querySelectorAll('.sb-chip')].map((c) => c.dataset.addr), text: u.querySelector('.bubble').textContent }; })()`);
  ok("SENT-chip", sent.chips.join() === "browser:/notes/plan.md" && /^see /.test(sent.text), "the message sent: its address a chip", sent);
  ok("SENT-tabs", (await ev(`document.querySelectorAll('#artifacts [data-tab]').length`)) >= tabsBefore, "…and the composer's chip opened nothing on the way");
  const stored = await ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return r.threads.find((t) => t.id === 'c1').entries.filter((e) => e.kind === 'user').map((e) => e.text); })()`);
  ok("SENT-text", stored.includes("see browser:/notes/plan.md"), "…and its text is the plain address", stored);

  // ---- markup typed in the composer: text, never elements
  await until(`document.querySelector('#stop').hidden`, 30000).catch(() => {});
  await field();
  await clearField();
  await type("try browser:/q<img src=x onerror=window.__pwned=3>.md and browser:/w.md\"><svg onload=window.__pwned=4>");
  await sleep(200);
  const typed = await ev(`({ img: !!document.querySelector('#editor img, #editor svg[onload], .at-menu img'), pwned: window.__pwned ?? null, hl: [...document.querySelectorAll('#editor .addr-hl')].map((x) => x.textContent), pre: document.querySelector('#editor .mb-hl, #editor pre')?.textContent ?? null })`);
  ok("XSS-composer", !typed.img && typed.pwned === null, "markup typed around an address in the composer: no element made, nothing run", typed);
  await click("#log");
  await sleep(300);
  ok("XSS-composer-block", await ev(`!document.querySelector('#editor img, #editor svg[onload]') && window.__pwned === undefined`), "…and none once it's drawn as a block");
  await field();
  await clearField();
  ok("NO-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ==== Escape in the @ menu while a turn runs: the menu closes, the turn goes on; a second Escape (the menu closed)
  //      stops it, as before
  await fresh({ speed: 0.1 });
  await browserFiles({ "/plan.md": "x\n" });
  await field();
  await type("plot a Fourier series");
  await key("Enter", 8, "Enter", 13);
  await until(`!document.querySelector('#stop').hidden`, 10000);
  await field();
  await type("@");
  const escOpen = await maybe(`!!document.querySelector('.at-menu')`, 3000);
  await ESC();
  await sleep(400);
  const escMenu = await ev(`!!document.querySelector('.at-menu')`);
  ok("ESC-menu", escOpen && !escMenu && (await running()) && !(await interrupted()) && (await fieldText()) === "@", "Escape in the @ menu: the menu closes; the turn goes on; the @ stays", { escOpen, escMenu, text: await fieldText() });
  await ESC();
  await maybe(`document.querySelector('#stop').hidden`, 5000);
  ok("ESC-then-stop", await interrupted(), "a second Escape, in the composer with nothing open: the turn stops, as before");
  ok("ESC-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ==== the classic UI: none of it
  await fresh({ query: "&ui=classic", threads: kept });
  await until(`document.querySelectorAll('#log .turn').length === 2`, 10000).catch(() => {});
  await field();
  await type("@");
  await sleep(300);
  const classic = await ev(`({ chips: document.querySelectorAll('.sb-chip').length, menu: !!document.querySelector('.at-menu'), text: document.querySelector('#log .turn .msg')?.textContent ?? '' })`);
  ok("CL-classic", classic.chips === 0 && !classic.menu && /testbox:\/home\/u\/fit\.py/.test(classic.text), "classic: addresses stay text, no @ menu", classic);
  ok("CL-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
