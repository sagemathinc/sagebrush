// ci: web-artifacts-files.1 order=25 runner=bun chrome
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
  const pln = rankFiles("pln", [f("browser:/plans/x.md", "open")], [f("browser:/plan-old/y.md"), f("browser:/notes/plan.md")]).map((x) => x.text);
  ok("FZ-emoji", fuzzyScore("🔥", "browser:/😄🤥.txt") === null && fuzzyScore("🔥", "browser:/a🔥.txt") !== null && fuzzyScore("😄🔥", "browser:/😄-🔥.txt") !== null, "an emoji matches itself, never halves of two others");
  ok("FZ-name", pln[0] === "browser:/notes/plan.md", "letters in order in a file's name over the same ones in a folder, that file open or not", pln);
}

// ---- an address in Markdown (markdown.ts, verbatim): its *s and _s its own; Markdown around it as ever
{
  const { render } = await import("../markdown.ts"), text = await import("../workspace/address-text.ts");
  const p = (s) => render(s, { texParens: true, lines: true, verbatim: text.addressEnd }).trim().replace(/^<p>|<\/p>$/g, "");
  for (const [s, want] of [
    ["see sb://browser/ab**c** now", "see sb://browser/ab**c** now"], ["sb://browser/__init__.py", "sb://browser/__init__.py"], ["browser:/a/__init__.py, **b**", "browser:/a/__init__.py, <strong>b</strong>"],
    ["**sb://browser/ab**", "<strong>sb://browser/ab</strong>"], ["**browser:/a.md**: *x*", "<strong>browser:/a.md</strong>: <em>x</em>"], ["*see browser:/a.md*", "<em>see browser:/a.md</em>"],
    ["`browser:/__a__`", "<code>browser:/__a__</code>"], ["browser:/a\\_b\\_.md", "browser:/a_b_.md"], ["browser:/www.a.com/x", "browser:/www.a.com/x"], ["a*b*c __d__", "a<em>b</em>c <strong>d</strong>"],
    ["sb://browser/__init__.py's first line", "sb://browser/__init__.py&#39;s first line"],
  ]) ok("MD-verbatim", p(s) === want, JSON.stringify(s), p(s));
  // (a list of files without spaces, one word: it isn't read to its end again for each. Seconds, before)
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join(","), time = (s) => { const t = performance.now(); p(s); return Math.round(performance.now() - t); };
  p("browser:/a_b.md");
  const took = [`{${many(800, (i) => `"p${i}":"browser:/data/my_file_${i}.md"`)}}`, `[${many(800, (i) => `"sb://browser/my_file_${i}.md"`)}]`, 'browser:/x"*'.repeat(1000)].map(time);
  ok("MD-long-word", took.every((ms) => ms < 1000), "a list of 800 files without spaces is drawn at once", took);
}

// ---- addresses in text, apart from the page (address-text.ts)
{
  const { findAddresses, parseKnown, written } = await import("../workspace/address-text.ts");
  const known = (p) => ["browser", "testbox"].includes(p), found = (s) => findAddresses(s, known).map((h) => s.slice(h.start, h.end));
  ok("AD-linelike", !parseKnown("sb://browser/plan.md%3A10", known) && parseKnown("sb://browser/plan.md#L10", known)?.lines?.[0] === 10 && !found("sb://browser/plan.md%3A10").length, "a file named plan.md:10 is no address (written out, it's a line of plan.md); a line reference is one");
  ok("AD-url", !parseKnown("browser://foo/bar", known) && !found("see browser://foo/bar").length && found("see browser:/foo/bar.").join() === "browser:/foo/bar", "browser://… is a URL, never an address");
  const as = (t) => written?.(t);
  ok("AD-apostrophe", found("sb://browser/a'b and 'sb://browser/x.md', 'sb://browser/c'd.md'.").join("|") === "sb://browser/a'b|sb://browser/x.md|sb://browser/c'd.md", "a link's apostrophe is its own; those around it aren't", found("sb://browser/a'b and 'sb://browser/x.md', 'sb://browser/c'd.md'."));
  ok("AD-shorter", !["browser:/a'b", "browser:/a\"b", "browser:/a<b", "sb://browser/a'", "testbox:~:12x", "testbox:~.old"].some((s) => found(s).length) && found('{"path":"browser:/a.md","n":1} <browser:/b.md> "browser:/c.md"').join("|") === "browser:/a.md|browser:/b.md|browser:/c.md", "an address that can't be read whole is none, never the shorter one it begins with; one in quotes is what's in them", ["browser:/a'b", "browser:/a\"b", "browser:/a<b", "sb://browser/a'", "testbox:~:12x", "testbox:~.old"].flatMap(found));
  const its = "sb://browser/plan.md's first line, browser:/plan.md's first line; (sb://browser/a'b.md's), browser:/c.md's. sb://browser/James's.md", itsFound = found(its).join("|");
  ok("AD-its", itsFound === "sb://browser/plan.md|browser:/plan.md|sb://browser/a'b.md|browser:/c.md|sb://browser/James's.md" && !found('"browser:/plan.md\'s"').length, "an English 's after an address isn't its own; one in a name is", itsFound);
  ok("AD-scheme", parseKnown("SB://browser/x", known)?.path === "/x" && found("see SB://browser/x").join() === "SB://browser/x", "a link's scheme in capitals");
  ok("AD-home-line", found("testbox:~:1 and testbox:~:2-3, testbox:~.").join("|") === "testbox:~:1|testbox:~:2-3|testbox:~", "a home folder's address with a line", found("testbox:~:1 and testbox:~:2-3, testbox:~."));
  ok("AD-paren", found("See (browser:/example(1).md) and (browser:/a.md), browser:/f(2)/x(3).txt.").join("|") === "browser:/example(1).md|browser:/a.md|browser:/f(2)/x(3).txt", "a sentence's closing parenthesis isn't the address's; the path's own are", found("See (browser:/example(1).md) and (browser:/a.md), browser:/f(2)/x(3).txt."));
  ok("WR-plain", ["browser:/notes/plan.md", "browser:/a_b/fit_2 (1).py".replace(" ", "-"), "testbox:/home/u/été.py"].every((t) => as(t) === t), "an ordinary address is written as it is");
  ok("WR-code", ["browser:/my notes.md", "browser:/note.md'bak", "browser:/__init__.py", "browser:/a*b*.md", "browser:/end.", "browser:/$x$.md", "browser:/a&amp;b.md", "testbox:~/x.py"].every((t) => as(t) === "`" + t + "`") && as("browser:/a`b.md") === "`` browser:/a`b.md ``", "one that wouldn't be read back whole, or that Markdown would draw as something else, as inline code");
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
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh page: chats and this browser's files cleared, then `threads` (a chats' record) if given. */
  const fresh = async ({ query = "&ui=next&chat", speed = 20, threads = null } = {}) => {
    const url = `${origin}/agents/?speed=${speed}${query}`;
    // (cleared, its workspace's marks too, from a page of this origin with no app in it to write them again)
    await send("Page.navigate", { url: `${origin}/agents/no-such-page` });
    await until(`location.pathname === '/agents/no-such-page' && document.readyState === 'complete'`);
    await send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await ev(`(() => { sessionStorage.clear(); ${threads ? `localStorage.setItem(${JSON.stringify(STORE)}, ${JSON.stringify(JSON.stringify(threads))});` : ""} })()`);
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
  // (offline, with a saved copy of another home folder: refused, saying why, and no tab or recent file is left)
  await ev(`(() => { const L = ${REG}.get('machine:test'); window.__was = L.list; L.copied = () => ({ time: 1 }); L.list = async () => { throw Object.assign(new Error('testbox has another home folder now'), { code: 'home_moved' }); }; window.__testbox('offline'); return true; })()`);
  await click(`(document.querySelector('#log .turn .msg .sb-chip[data-addr="testbox:/home/u/fit.py"]'))`);
  const movedSaid = await maybe(`[...document.body.querySelectorAll('*')].some((x) => !x.children.length && /^Can't open testbox:.*another home folder now$/.test(x.textContent))`, 5000);
  ok("OPEN-moved-copy", movedSaid && await ev(`!document.querySelector('#artifacts [data-tab="loc:machine:test:/home/u/fit.py"]') && !(localStorage.getItem('sb-files-recent-v1') ?? '').includes('fit.py')`), "a machine away whose saved copy is of another home folder: the click is refused, with no tab and no recent file", movedSaid);
  await ev(`(() => { const L = ${REG}.get('machine:test'); L.list = window.__was; delete L.copied; window.__testbox('online'); return true; })()`);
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
  ok("SENT-tabs", (await ev(`document.querySelectorAll('#artifacts [data-tab]').length`)) === tabsBefore, "…and the composer's chip opened nothing on the way");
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

  // ==== files that aren't text, a slow computer, and a file renamed
  {
  const pics = { current: "c3", threads: [{ id: "c3", title: "Pictures", applied_seq: 4, artifacts: [{ id: "a1", kind: "code", title: "agent-made.py", path: "/agent-made.py", body: "x = 1\n", turn_id: "T0", lang: "python" }], entries: [
    { kind: "user", id: "u1", text: "See browser:/photo.png and browser:/paper.pdf and browser:/plain.csv and testbox:/home/u/fit.py", mode: "sent", time: 1 }] },
    { id: "c4", title: "Elsewhere", applied_seq: 4, artifacts: [], entries: [{ kind: "user", id: "u2", text: "another chat", mode: "sent", time: 2 }] }] };
  await fresh({ threads: pics });
  await browserFiles({ "/photo.png": "not really a picture", "/paper.pdf": "%PDF-1.4", "/plain.csv": "a,b\n1,2\n", "/draft-one.md": "# One\n", "/agent-made.py": "x = 1\n" });
  await machine();
  await maybe(`document.querySelectorAll('#log .user .sb-chip').length === 4`, 10000);
  for (const [p, id] of [["/photo.png", "PNG"], ["/paper.pdf", "PDF"], ["/plain.csv", "CSV"]]) {
    await click(`(document.querySelector('#log .user .sb-chip[data-addr="browser:${p}"]'))`);
    ok(`OPEN-${id}`, await maybe(`!!document.querySelector('#artifacts .tab.on[data-tab="loc:browser:${p}"]')`, 5000), `a click on ${p}'s chip: opened beside the chat, as Files opens it`, await ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab)`));
  }
  // (its folder answers after another chat is shown: the file goes to the chat clicked in)
  await ev(`(() => { const l = ${REG}.get('machine:test'), list = l.list; window.__quick = () => { l.list = list; }; l.list = async (d) => { await new Promise((r) => setTimeout(r, 1300)); return list(d); }; return true; })()`);
  await click(`(document.querySelector('#log .user .sb-chip[data-addr="testbox:/home/u/fit.py"]'))`);
  await ev(`([...document.querySelectorAll('#threads .thread[data-thread="c4"]')][0].click(), true)`);
  await until(`/another chat/.test(document.querySelector('#log').textContent)`, 5000);
  await sleep(2500);
  const slow = await ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return { shown: /another chat/.test(document.querySelector('#log').textContent), at: r.threads.filter((t) => (t.artifacts ?? []).some((a) => a.path === "/home/u/fit.py")).map((t) => t.id) }; })()`);
  ok("OPEN-slow", slow.shown && slow.at.join() === "c3", "a chip's file that opens after another chat is shown: beside the chat clicked in, not that one", slow);

  // (…again, its tab there closed since: open there once more)
  const back = (id) => ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`);
  const fit = "loc:machine:test:/home/u/fit.py";
  await back("c3");
  await maybe(`!!document.querySelector('#artifacts [data-tab="${fit}"]')`, 5000);
  await ev(`(document.querySelector('#artifacts [data-tab="${fit}"]').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })), true)`);
  const shut = await maybe(`!document.querySelector('#artifacts [data-tab="${fit}"]')`, 5000);
  await click(`(document.querySelector('#log .user .sb-chip[data-addr="testbox:/home/u/fit.py"]'))`);
  await back("c4");
  await sleep(2000);
  await back("c3");
  ok("OPEN-slow-again", shut && await maybe(`!!document.querySelector('#artifacts [data-tab="${fit}"]')`, 3000), "…and one whose tab was closed there: open there again", { shut, tabs: await ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab)`) });
  await ev(`(window.__quick(), true)`);
  // (a file opened, closed, then renamed: @ has its new name, never the old one; and one renamed elsewhere)
  const at = async (q) => { await field(); await clearField(); await type("see @" + q); await maybe(`[...document.querySelectorAll('.at-menu button.at-file')].length > 0`, 4000); await sleep(400); const r = (await menuRows()).map((x) => x.addr); await ESC(); await clearField(); return r; };
  const treeRow = (p) => `([...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === 'browser' && r.dataset.path === ${JSON.stringify(p)}))`;
  await until(`!!${treeRow("/draft-one.md")}`, 10000);
  await click(treeRow("/draft-one.md"));
  await maybe(`!!document.querySelector('#artifacts [data-tab="/draft-one.md"]')`, 10000);
  await ev(`(document.querySelector('#artifacts [data-tab="/draft-one.md"]').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })), true)`);
  await maybe(`!document.querySelector('#artifacts [data-tab="/draft-one.md"]')`, 5000);
  const before = await at("draft");
  await ev(`(${treeRow("/draft-one.md")}.focus(), true)`);
  await key("F2", 0, "F2", 113);
  await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
  await ev(`(document.querySelector('#side-files-body input.ft-input').select(), true)`);
  await type("draft-two.md");
  await key("Enter", 0, "Enter", 13);
  await until(`!!${treeRow("/draft-two.md")}`, 10000);
  const renamed = await at("draft");
  ok("AT-renamed", before.join() === "browser:/draft-one.md" && renamed.join() === "browser:/draft-two.md", "a file renamed in Files: @ offers its new name, never the old", { before, renamed });
  await ev(`${REG}.get('browser').rename("/draft-two.md", "/draft-three.md").then(() => true)`);
  await sleep(300);
  await at("draft");
  const again = await at("draft");
  ok("AT-renamed-elsewhere", again.join() === "browser:/draft-three.md", "…and one renamed by an agent or another tab, the next time @ is asked", again);
  // (a file open beside the chat, deleted: @ doesn't offer it)
  await click(treeRow("/draft-three.md"));
  await maybe(`!!document.querySelector('#artifacts [data-tab="/draft-three.md"]')`, 10000);
  const there = await at("draft");
  await ev(`${REG}.get('browser').trash("/draft-three.md").then(() => true)`);
  await sleep(300);
  await at("draft");
  const left = await at("draft");
  ok("AT-deleted", there.join() === "browser:/draft-three.md" && !left.some((x) => /draft-three/.test(x)), "a file open beside the chat, deleted: @ doesn't offer it any more", { there, left });
  // (an agent's file renamed: still that artifact, by which its card in the chat finds it)
  await ev(`(${treeRow("/agent-made.py")}.focus(), true)`);
  await key("F2", 0, "F2", 113);
  await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
  await ev(`(document.querySelector('#side-files-body input.ft-input').select(), true)`);
  await type("agent-named.py");
  await key("Enter", 0, "Enter", 13);
  await until(`!!${treeRow("/agent-named.py")}`, 10000);
  await sleep(300);
  const arts = await ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return r.threads.find((t) => t.id === "c3").artifacts.filter((a) => /agent/.test(a.path)).map((a) => [a.id, a.path, a.body]); })()`);
  ok("REN-agents", JSON.stringify(arts) === JSON.stringify([["a1", "/agent-named.py", "x = 1\n"]]), "an agent's file renamed: the same artifact, at its new path", arts);
  ok("PIC-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }

  // ==== code, URLs and odd names in a message; Find over chips; a root folder's chip
  const tick = "`";
  const odd = { current: "c2", threads: [{ id: "c2", title: "Odd names", applied_seq: 4, artifacts: [], entries: [
    { kind: "user", id: "u1", text: "First browser:/note.md and then browser:/plan.md please", mode: "sent", time: 1 },
    turn("T1", `Run ${tick}cat browser:/plan.md${tick}, not ${tick}browser://foo/bar${tick}. See sb://browser/plan.md%3A10 and sb://browser/note.md#L2 in browser:/ there.`),
  ] }] };
  await fresh({ threads: odd });
  await browserFiles({ "/note.md": "# Note\n", "/note.md'bak": "old\n", "/plan.md": "# Plan\n", "/my notes.md": "# Mine\n", "/__init__.py": "x = 1\n" });
  await machine();
  await maybe(`!!document.querySelector('#log .turn .msg .sb-chip')`, 10000);
  const tabs = () => ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab)`);
  const recents = () => ev(`JSON.parse(localStorage.getItem('sb-files-recent-v1') ?? '[]')`);
  const said = await ev(`(() => { const m = document.querySelector('#log .turn .msg'); return { chips: [...m.querySelectorAll('.sb-chip')].map((c) => c.dataset.addr), code: [...m.querySelectorAll('code')].map((c) => c.textContent + (c.querySelector('.sb-chip') ? ' (chip)' : '')), text: m.textContent }; })()`);
  ok("CH-code", said.code.join("|") === "cat browser:/plan.md|browser://foo/bar", "inline code with an address in it, or a URL, stays the code it is", said);
  ok("CH-linelike", said.chips.join() === "browser:/note.md:2,browser:/" && said.text.includes("sb://browser/plan.md%3A10"), "a file whose name reads as a line of another stays text; a line reference is a chip", said);
  await click(`(document.querySelector('#log .turn .msg .sb-chip[data-addr="browser:/"]'))`);
  ok("OPEN-root", await maybe(`document.querySelector('#toast').textContent === 'browser:/ is a folder'`, 3000), "a click on a place's root: said to be a folder, not missing", await ev(`document.querySelector('#toast').textContent`));
  // (Find: the address's chip highlighted, by its text or as it was written)
  const find = async (q) => {
    if (await ev(`document.querySelector('.sb-find').hidden`)) await click(".sb-find-btn");
    await ev(`(() => { const i = document.querySelector('.sb-find input'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await until(`window.__sbFind.state().query === ${JSON.stringify(q)}`, 3000);
    return ev(`(() => { const h = CSS.highlights.get('sb-find-cur'), r = h && [...h][0]; const c = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest('.sb-chip'); return { n: window.__sbFind.state().count, chip: c?.dataset.addr ?? null, text: r?.toString() ?? null, flash: !!document.querySelector('.sb-find-flash') }; })()`);
  };
  const f1 = await find("browser:/note.md"), f2 = await find("sb://browser/note"), f3 = await find("and then browser:/plan"), f4 = await find("and then");
  ok("FIND-chip", f1.n === 1 && f1.chip === "browser:/note.md" && !f1.flash && f2.n === 1 && f2.chip === "browser:/note.md:2" && !f2.flash, "Find by an address: its chip highlighted, that one of the message's two; by the link as it was written too", { f1, f2 });
  ok("FIND-across", f3.n === 1 && f3.text?.startsWith("and then ") && f3.text.includes("plan.md") && !f3.flash && f4.text === "and then", "…and a match from the words into a chip; words alone as before", { f3, f4 });
  await ESC();

  // ---- the @ menu: chosen by a click alone, an odd name whole, the caret moved, Undo, the closed tab
  const say = async (text) => { await field(); await clearField(); await type(text); };
  const row = (addr) => `([...document.querySelectorAll('.at-menu button.at-file')].find((b) => b.dataset.addr === ${JSON.stringify(addr)}))`;
  const middle = (sel) => ev(`(() => { const r = ${sel}.getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; })()`);
  const choose = async (text, addr) => { await say(text); if (!(await maybe(`!!${row(addr)}`, 8000))) return null; await click(row(addr)); await sleep(100); return fieldText(); };
  const marks = () => ev(`[...document.querySelectorAll('#editor .addr-hl')].map((x) => x.textContent).join('|')`);
  const bak = "browser:/note.md'bak";
  await say("see @bak");
  await maybe(`!!${row(bak)}`, 8000);
  const p = await middle(row(bak));
  await mouse(p[0], p[1], "mousePressed", { button: "right" });
  await mouse(p[0], p[1], "mouseReleased", { button: "right" });
  const afterRight = await fieldText();
  if (await ev(`!!${row(bak)}`)) {
    await mouse(p[0], p[1], "mousePressed");
    await mouse(p[0], p[1] - 300, "mouseMoved");
    await mouse(p[0], p[1] - 300, "mouseReleased");
  }
  const afterDrag = await fieldText();
  ok("AT-gesture", afterRight === "see @bak" && afterDrag === "see @bak", "a right click on a file, or a press that moves off it, chooses nothing", { afterRight, afterDrag });
  const bakText = await choose("see @bak", bak), bakMarks = await marks();
  ok("AT-click", bakText === "see `" + bak + "` " && bakMarks === bak, "a click chooses: a name with a quote in inline code, the whole of it marked", { bakText, bakMarks });
  await click("#log");
  await maybe(`!document.querySelector('#editor textarea') && !!document.querySelector('#editor .sb-chip')`, 3000);
  const bakChip = await ev(`document.querySelector('#editor .sb-chip')?.dataset.addr ?? null`);
  await field();
  await key("Enter", 8, "Enter", 13);
  await maybe(`document.querySelectorAll('#log .user').length === 2 && !!document.querySelectorAll('#log .user')[1].querySelector('.sb-chip')`, 10000);
  await click(`(document.querySelectorAll('#log .user')[1].querySelector('.sb-chip'))`);
  await sleep(600);
  ok("AT-odd-opens", bakChip === bak && (await recents())[0] === bak && (await tabs()).includes("loc:browser:/note.md'bak") && !(await tabs()).includes("/note.md"), "…and sent, its chip opens that file, never the one its name starts with", { bakChip, recents: await recents(), tabs: await tabs() });
  await until(`document.querySelector('#stop').hidden`, 30000).catch(() => {});
  const spaced = await choose("see @my", "browser:/my notes.md"), spacedMarks = await marks();
  ok("AT-spaces", spaced === "see `browser:/my notes.md` " && spacedMarks === "browser:/my notes.md", "a name with a space: the whole address marked", { spaced, spacedMarks });
  const init = await choose("see @init", "browser:/__init__.py");
  await click("#log");
  await maybe(`!document.querySelector('#editor textarea')`, 3000);
  ok("AT-markdown", init === "see `browser:/__init__.py` " && (await ev(`document.querySelector('#editor .sb-chip')?.dataset.addr ?? null`)) === "browser:/__init__.py", "a name Markdown would draw bold: its own chip", { init, html: await ev(`document.querySelector('#editor').innerHTML.slice(0, 400)`) });
  await say("run `cat browser:/plan.md`");
  ok("AT-code-unmarked", (await marks()) === "", "inline code with an address in it isn't marked as one", await marks());
  const plan = `document.querySelector('.at-menu button.at-file')?.dataset.addr === 'browser:/plan.md'`;
  await say("see @plan");
  await maybe(plan, 8000);
  await key("ArrowLeft", 0, "ArrowLeft", 37);
  await sleep(100);
  await maybe(plan, 3000);
  await key("Enter", 0, "Enter", 13);
  await sleep(100);
  const moved = await fieldText();
  await say("see @plan");
  await maybe(plan, 8000);
  await key("Home", 0, "Home", 36);
  const gone = await maybe(`!document.querySelector('.at-menu')`, 1000);
  ok("AT-caret", moved === "see browser:/plan.md " && gone && (await fieldText()) === "see @plan", "the caret moved back in the word: the whole word is what's replaced; out of it: the menu closes", { moved, gone, text: await fieldText() });
  await say("see @plan");
  await maybe(plan, 8000);
  await key("Tab", 0, "Tab", 9);
  await sleep(100);
  const tabbed = await fieldText();
  await ev(`document.execCommand('undo')`);
  await sleep(100);
  ok("AT-undo", tabbed === "see browser:/plan.md " && (await fieldText()) === "see @plan", "Undo after a file is chosen: the draft as it was", { tabbed, undone: await fieldText() });
  // (a click on the chip itself in the composer writes there: nothing opened, nothing recent)
  await say("see browser:/plan.md now");
  await click("#log");
  await maybe(`!document.querySelector('#editor textarea') && !!document.querySelector('#editor .sb-chip')`, 3000);
  const before = JSON.stringify([await tabs(), await recents()]);
  await click("#editor .sb-chip");
  const writing = await maybe(`!!document.querySelector('#editor textarea')`, 3000);
  await sleep(600);
  ok("COMP-chip", writing && JSON.stringify([await tabs(), await recents()]) === before, "a click on a chip in the composer: writing goes on there, no file opened", { before, now: [await tabs(), await recents()] });
  // (a press in the chat, held as a person holds it, with the caret in the message box and the chat at its end, as
  //  the box gets taller and the chat has less room; what is pressed stays under the pointer, so the click opens it)
  {
    const sent = `document.querySelector('#log .user .sb-chip[data-addr="browser:/plan.md"]')`;
    const chat = () => ev(`(() => { const L = document.querySelector('#log'), r = ${sent}.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2, tall: L.clientHeight, left: Math.round(L.scrollHeight - L.scrollTop - L.clientHeight), over: L.scrollHeight - L.clientHeight }; })()`);
    await ev(`(() => { const L = document.querySelector('#log'); for (const d of L.querySelectorAll('details.thinking')) d.open = true; L.scrollTop = L.scrollHeight; return true; })()`);
    await sleep(100);
    const p0 = await chat();
    await mouse(p0.x, p0.y, "mouseMoved", { button: "none", clickCount: 0 });
    await mouse(p0.x, p0.y, "mousePressed");
    // (leaving the box doesn't change its height, so it's changed here)
    await ev(`(document.querySelector('#editor').style.minHeight = "70px", true)`);
    await sleep(150);
    const p1 = await chat();
    await mouse(p0.x, p0.y, "mouseReleased");
    const opened = await maybe(`!!document.querySelector('#artifacts .tab.on[data-tab="/plan.md"]')`, 8000);
    const ended = await maybe(`(() => { const L = document.querySelector('#log'); return L.scrollHeight - L.scrollTop - L.clientHeight < 2; })()`, 2000);
    await ev(`(document.querySelector('#editor').style.minHeight = "", true)`);
    ok("CHAT-press", p0.over > 0 && p0.left < 2 && p1.tall < p0.tall && p1.y === p0.y && opened && ended, "a press in the chat while the message box changes its height: what is pressed stays under the pointer, its click counts, and the chat's end is in view after it", { p0, p1, opened, ended });
  }
  // (a tab closed is no longer open: the open file first, the closed one a recent one)
  const open = async (addr, tab) => { await click(`(document.querySelector('#log .user .sb-chip[data-addr="${addr}"]'))`); await maybe(`!!document.querySelector('#artifacts .tab.on[data-tab="${tab}"]')`, 8000); };
  await open("browser:/plan.md", "/plan.md");
  await open("browser:/note.md", "/note.md");
  await click(`#artifacts [data-close="/note.md"]`);
  await maybe(`!document.querySelector('#artifacts [data-tab="/note.md"]')`, 5000);
  await say("@");
  await maybe(`!!document.querySelector('.at-menu button.at-file')`, 3000);
  const kinds = (await menuRows()).map((r) => `${r.addr} ${/ · (\w+)$/.exec(r.text)?.[1]}`);
  ok("AT-closed", kinds.includes("browser:/plan.md open") && kinds.indexOf("browser:/note.md recent") > kinds.findLastIndex((k) => / open$/.test(k)) && kinds.includes("browser:/note.md recent") && !kinds.includes("browser:/note.md open"), "a tab closed: its file is a recent one, the open ones first", kinds);
  await clearField();

  // ---- two places of one name: neither's files offered, and their chips say why
  await say("ask testbox:/home/u/fit.py");
  await key("Enter", 8, "Enter", 13);
  const box = `document.querySelector('#log .user:last-of-type .sb-chip[data-addr="testbox:/home/u/fit.py"], #log .sb-chip[data-addr="testbox:/home/u/fit.py"]')`;
  await maybe(`!!${box}`, 10000);
  await click(`(${box})`);
  await maybe(`!!document.querySelector('#artifacts [data-tab="loc:machine:test:/home/u/fit.py"]')`, 8000);
  await until(`document.querySelector('#stop').hidden`, 30000).catch(() => {});
  await say("@fit");
  const offered = await maybe(`!!${row("testbox:/home/u/fit.py")}`, 8000);
  await clearField();
  await ev(`(() => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], one = R.registered.get("machine:test"); R.registered.set("machine:two", { ...one, id: "machine:two", label: "another" }); for (const f of [...R.watchers]) f(); return true; })()`);
  const badge = await maybe(`${box}?.querySelector('.chip-badge')?.textContent === 'ambiguous'`, 5000);
  await say("@");
  await sleep(300);
  const bare = (await menuRows()).map((r) => r.addr);
  // (at once, while the menu still has the places' files it listed before; and once it has listed them again)
  await say("@fit");
  await sleep(300);
  const typedFit = (await menuRows()).map((r) => r.addr);
  await sleep(15500);
  await say("@fit");
  await sleep(1500);
  typedFit.push(...(await menuRows()).map((r) => r.addr));
  ok("AT-ambiguous", offered && ![...bare, ...typedFit].some((a) => a.startsWith("testbox:")), "two places of one name: neither's files are in the menu, open, recent or found", { offered, bare, typedFit });
  ok("CH-ambiguous", badge, "…and a chip of theirs says ambiguous, not offline", await ev(`${box}?.outerHTML`));
  await clearField();
  ok("ODD-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ==== addresses that Markdown, a cut or a name could make another's; copy
  {
    const long = "browser:/" + "d".repeat(100) + "/" + "e".repeat(300 - 9 - 101 - 5) + "/x.md";
    const threads = { current: "c5", threads: [{ id: "c5", title: "Whole", applied_seq: 4, artifacts: [], entries: [
      { kind: "user", id: "u1", text: "Read these", mode: "sent", time: 1 },
      turn("T1", "Links sb://browser/a'b and sb://browser/ab**c** and sb://browser/__init__.py and SB://browser/x.txt and *so browser:/q*r end.", { c1: { call: "c1", tool: "file", name: "Read", summary: long, status: "ok", output: "" }, c2: { call: "c2", tool: "terminal", name: "Ran command", summary: "cat browser:/x.t… → ended", status: "ok", output: "" }, c3: { call: "c3", tool: "file", name: "Read", summary: "browser:/x.txt", status: "ok", output: "" } }),
      turn("T2", "see browser:/x.txt then"),
    ] }] };
    await fresh({ threads });
    await browserFiles({ "/a": "short", "/a'b": "whole", "/ab": "short", "/ab**c**": "whole", "/__init__.py": "x = 1\n", "/x.txt": "x\n", "/moving-one.md": "m\n" });
    await maybe(`document.querySelectorAll('#log .turn .msg .sb-chip').length >= 5`, 10000);
    const inT1 = await ev(`[...document.querySelectorAll('#log .turn')[0].querySelectorAll('.msg .sb-chip')].map((c) => c.dataset.addr)`);
    ok("CH-whole", inT1.join("|") === "browser:/a'b|browser:/ab**c**|browser:/__init__.py|browser:/x.txt", "links with an apostrophe, *s and _s are chips of the files they name; one that emphasis cuts is none", inT1);
    ok("CH-cut", (await ev(`[...document.querySelectorAll('#log .turn')[0].querySelectorAll('details.tool summary .sb-chip')].map((c) => c.dataset.addr).join()`)) === "browser:/x.txt" && (await ev(`document.querySelectorAll('#log .turn')[0].querySelector('details.tool summary').textContent.includes('/x.md')`)), "an address a tool's row may have cut short stays text; a whole one is a chip");

    // ---- a tool's row that is an address all through, one cut or not; and links in quotation marks and in emphasis
    const rows = { spaced: "browser:/My notes/" + "x".repeat(179) + ".md", whole122: "browser:/" + "z".repeat(110) + ".md", whole162: "browser:/" + "z".repeat(150) + ".md", dot: ("browser:/" + "y".repeat(190) + ".md").slice(0, 200), ended: "browser:/x.t… → ended", twice: ("cat browser:/x.txt browser:/" + "w".repeat(300)).slice(0, 200) };
    const said = { a1: ["'sb://browser/James'.md'", "browser:/James'.md"], a2: ["'sb://browser/James'-b.md'", "browser:/James'-b.md"], a3: ["'sb://browser/x.txt'", "browser:/x.txt"], a4: ["'sb://browser/x.txt','sb://browser/a'", "browser:/x.txt|browser:/a"], b1: ["**sb://browser/ab**c**.md**", ""], b2: ["*sb://browser/a*b*c.txt*", ""], b3: ["**sb://browser/x.txt**, *sb://browser/a*.", "browser:/x.txt|browser:/a"], b4: ["**sb://browser/x.txt**,**sb://browser/a**", "browser:/x.txt|browser:/a"], b5: ["**sb://browser/x.txt**'s", "browser:/x.txt"], r1: ["SB://browser", "browser:/"], r2: ["see SB://browser#L2.", "browser:/:2"] };
    const calls = Object.fromEntries(Object.entries(rows).map(([k, summary]) => [k, { call: k, tool: "file", name: "Read", summary, status: "ok", output: "" }]));
    await fresh({ threads: { current: "c6", threads: [{ id: "c6", title: "Whole", applied_seq: 4, artifacts: [], entries: [{ kind: "user", id: "u1", text: "Read these", mode: "sent", time: 1 }, turn("T1", "rows", calls), ...Object.entries(said).map(([k, [text]]) => turn(k, text))] }] } });
    await maybe(`document.querySelectorAll('#log .turn').length === ${Object.keys(said).length + 1} && !!document.querySelector('#log .turn:last-child .sb-chip')`, 10000);
    const chipsIn = (sel) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((x) => [...x.querySelectorAll('.sb-chip')].map((c) => c.dataset.addr).join("|"))`);
    const inRows = await chipsIn("#log .turn details.tool summary"), wantRows = ["", rows.whole122, rows.whole162, "", "", "browser:/x.txt"];
    ok("CH-rows", JSON.stringify(inRows) === JSON.stringify(wantRows), "a tool's row that is one whole address is its chip, at any length a row isn't cut at; one that may be cut is text, never a shorter file's chip", inRows);
    // (the chips made again as a place comes: what's cut stays text)
    await ev(`(() => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; for (const f of [...R.watchers]) f(); return true; })()`); await sleep(500);
    ok("CH-rows-again", JSON.stringify(await chipsIn("#log .turn details.tool summary")) === JSON.stringify(wantRows), "…and so when the places change", await chipsIn("#log .turn details.tool summary"));
    const inText = (await chipsIn("#log .turn")).slice(1), wantText = Object.values(said).map((x) => x[1]);
    ok("CH-quoted", JSON.stringify(inText) === JSON.stringify(wantText), "a link in quotation marks is all of what they hold; one in emphasis that may go on is text; SB:// is a place's root too", Object.keys(said).filter((_, i) => inText[i] !== wantText[i]).map((k) => [said[k][0], inText[Object.keys(said).indexOf(k)]]));

    // ---- the @ menu's first search: the best match is chosen, not what was there before the files were listed
    await fresh({ query: "&ui=next&chat" });
    await browserFiles({ "/plan.md": "p\n", "/notes-plan.md": "n\n" });
    await ev(`(localStorage.setItem("sb-files-recent-v1", '["browser:/notes-plan.md"]'), true)`);
    await say("@plan");
    const both = await maybe(`!!${row("browser:/plan.md")} && !!${row("browser:/notes-plan.md")}`, 8000), order = (await menuRows()).map((r) => r.addr);
    await key("Tab", 0, "Tab", 9); await sleep(100);
    ok("AT-first-best", both && order[0] === "browser:/plan.md" && (await fieldText()) === "browser:/plan.md ", "the first search writes in its best match", { order, text: await fieldText() });
    await clearField();
    const { fuzzyScore } = await import("./at-menu.ts"), got = [["🇺🇸", "/🇺🇦-🇸🇪.txt"], ["🇺🇸", "/🇦🇺🇸🇪.txt"], ["👍🏽", "/👍🏻👎🏽.md"], ["🇺🇸", "/a 🇺🇸.txt"], ["👍", "/👍🏽.md"]].map(([q, t]) => fuzzyScore(q, t) !== null).join();
    ok("AT-emoji", got === "false,false,false,true,true", "a flag, or a thumb with a skin color, is one letter: never found in others'", got);
    await fresh({ threads });
    await browserFiles({ "/x.txt": "x\n", "/moving-one.md": "m\n" });
    await maybe(`document.querySelectorAll('#log .turn .msg .sb-chip').length >= 5`, 10000);

    // ---- copy: a selection that ends at a chip, with nothing of it in it, or that holds some of it
    const copied = (from, to) => ev(`(() => { const m = [...document.querySelectorAll('#log .turn .msg')].find((x) => x.textContent.startsWith("see ")), c = m.querySelector('.sb-chip'), before = c.previousSibling, name = c.querySelector('.chip-name').firstChild, after = c.nextSibling;
      const at = { before: [before, 0], chip: [c, 0], end: [c, c.childNodes.length], name: [name, 1], after: [after, 5] };
      getSelection().setBaseAndExtent(...at[${JSON.stringify(from)}], ...at[${JSON.stringify(to)}]);
      let got = null; const d = new DataTransfer(), e = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: d }); before.parentElement.dispatchEvent(e); got = e.defaultPrevented ? d.getData("text/plain") : "own:" + getSelection().toString(); getSelection().removeAllRanges(); return got; })()`);
    const cut = [await copied("before", "chip"), await copied("before", "name"), await copied("end", "after"), await copied("name", "after"), await copied("before", "after")].map((x) => x.replace("own:", ""));
    ok("COPY-ends", cut.join("|") === "see |see browser:/x.txt| then|browser:/x.txt then|see browser:/x.txt then", "a chip nothing is selected of isn't copied; one some of which is, whole", cut);

    // ---- the @ menu: a file renamed elsewhere while it's open
    await say("see @moving");
    await until(`!!${row("browser:/moving-one.md")}`, 8000);
    await ev(`${REG}.get('browser').rename("/moving-one.md", "/moving-two.md").then(() => true)`);
    const followed = await maybe(`!!${row("browser:/moving-two.md")} && !${row("browser:/moving-one.md")}`, 6000);
    await key("Tab", 0, "Tab", 9);
    await sleep(100);
    ok("AT-open-renamed", followed && (await fieldText()) === "see browser:/moving-two.md ", "a file renamed elsewhere while the menu is open: its new name is what's offered, and written in", { followed, text: await fieldText() });
    await clearField();
    ok("WHOLE-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }

  // ==== @ as the very first key: the new editor takes the box's place while the menu is open, and the menu is its
  {
    const md = "document.querySelector('#editor .me')";
    for (const [how, pick, done] of [["click", null, true], ["Enter", ["Enter", 0, "Enter", 13], true], ["Escape", ["Escape", 0, "Escape", 27], false], ["Tab, the Markdown shown", ["Tab", 0, "Tab", 9], true]]) {
      await fresh({ query: "&ui=next&chat&editor=new" });
      if (/Markdown/.test(how)) await ev(`(localStorage.setItem("sb-md-source", "1"), true)`);
      await browserFiles({ "/plan.md": "x\n" });
      await ev(`(localStorage.setItem("sb-files-recent-v1", '["browser:/plan.md"]'), true)`);
      await ev(`(document.querySelector('#editor textarea') ?? (document.querySelector('#editor .mb-block').click(), document.querySelector('#editor textarea'))).focus()`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "@", code: "Digit2", text: "@", modifiers: 8, windowsVirtualKeyCode: 50 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "@", code: "Digit2", modifiers: 8, windowsVirtualKeyCode: 50 });
      const swapped = await maybe(`!!${md} && !document.querySelector('#editor .mb')`, 10000);
      const there = await maybe(`!!${row("browser:/plan.md")}`, 8000);
      if (pick) await key(...pick); else if (there) await click(row("browser:/plan.md"));
      await sleep(300);
      const now = await ev(`({ menu: !!document.querySelector('.at-menu'), text: (document.querySelector('#editor textarea')?.value ?? document.querySelector('#editor').textContent).replace(/\\u200b/g, '').trim() })`);
      ok(`AT-first-${how}`, swapped && there && !now.menu && (done ? now.text === "browser:/plan.md" : now.text === "@") && !exceptions.length, `@ as the first key, then ${how}: the menu is the editor's that took the box's place`, { swapped, there, now, exceptions: exceptions.slice(0, 2) });
    }
  }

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
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
