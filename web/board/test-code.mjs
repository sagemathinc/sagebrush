// ci: web-browser/board-b order=40
// Code items on a board (web/board/code.ts): examples/live.board.json runs, in
// reading order, reactively; outputs show in their items, which grow to hold
// them; editing (the agent API, and the code editor: double-click, then
// Shift+Enter) reruns what depends on the change; deleting an item removes
// its definitions; ▶ runs an item.  Serve web/dist first (python3
// web/serve.py 8765), then
//   node web/board/test-code.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { expectedLoadError } from "./test-load-errors-lib.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
// (the DevTools port: CDP_PORT, so that runs of several agents do not collide)
let port = Number(process.env.CDP_PORT) || 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-code-prof-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  // (the control below: the account's path answered 500, any other path 404)
  if (m.method === "Fetch.requestPaused") send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: new URL(m.params.request.url).pathname === "/api/share/me" ? 500 : 404 }).catch(() => {});
  if (m.method === "Inspector.targetCrashed") die("the page crashed");
  if (m.method === "Debugger.paused") paused?.(m.params.callFrames);
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
  // (a static host's 404 for the sync status or the site's account is expected: test-load-errors-lib.mjs)
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/favicon/.test(m.params.entry.url ?? "") && !expectedLoadError(m.params.entry)) errors.push(m.params.entry.text + " " + (m.params.entry.url ?? ""));
};
// (an answer that never comes, the page or the browser gone, fails by name instead of leaving node nothing to wait for;
// and ends the run at once, saying whether the page crashed or where its own code is: a page that stopped answering here
// left only four waits of 60 s and no cause, job 160023861450)
let dead = "", paused = null;
function die(why) {
  dead ||= why;
  for (const [id, w] of waiting) { waiting.delete(id); w({ exceptionDetails: dead }); }
}
ws.onclose = () => die("the DevTools socket closed");
async function hung(what) {
  // (Debugger.pause reaches a page whose code never returns; one that is stopped elsewhere gives no frames)
  const frames = await new Promise((r) => { paused = r; ws.send(JSON.stringify({ id: ++n, method: "Debugger.pause" })); setTimeout(() => r(null), 5000); });
  paused = null;
  die(`${what}; ${!frames ? "its own code can't be paused, so none of it is running" : "paused, its code is at " + frames.slice(0, 8).map((f) => `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.location.lineNumber + 1}:${f.location.columnNumber + 1}`).join(" < ")}`);
}
const send = (method, params = {}, ms = 60000) => new Promise((resolve, reject) => {
  if (dead) return reject(new Error(dead));
  const id = ++n, timer = setTimeout(() => hung(`${method}: no answer within ${ms / 1000} s`), ms);
  waiting.set(id, (r) => { clearTimeout(timer); if (dead) reject(new Error(dead)); else resolve(r); });
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch((e) => { if (dead) throw e; return false; })) return true; await sleep(50); } return false; };
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const outputs = () => ev("window.sagebrush.board.outputs().then((os) => Object.fromEntries(os.map((o) => [o.id, o])))");
const item = (id) => ev(`window.sagebrush.board.snapshot().items.find((it) => it.id === ${JSON.stringify(id)})`);
const show = (id) => ev(`window.board.focus([${JSON.stringify(id)}], true), window.board.render(), 1`);
const setCode = (id, code) => ev(`window.sagebrush.board.edit((d) => { const walk = (ns) => { for (const x of ns) { if (x.id === ${JSON.stringify(id)}) x.code = ${JSON.stringify(code)}; if (x.children) walk(x.children); } }; walk(d.nodes); })`);
try {
  for (const m of ["Page.enable", "Runtime.enable", "Log.enable", "Debugger.enable"]) await send(m);
  // (SLOW=1: a slow network, as a first visit)
  if (process.env.SLOW) { await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true }); await send("Network.emulateNetworkConditions", { offline: false, latency: 300, downloadThroughput: 400000, uploadThroughput: 100000 }); }
  // (what a note is written in here is the plain box; the Markdown editor has a suite of its own, test-md-notes.mjs)
  await send("Page.navigate", { url: `${base}board/?editor=plain&doc=${encodeURIComponent("examples/live.board.json")}` });
  await until("window.sagebrush?.board?.snapshot().items.length > 0", 60000);
  await ev("localStorage.clear()");
  // everything runs on load, in reading order
  check(await until("window.sagebrush.board.outputs().then((os) => os.length === 5 && os.every((o) => o.state === '' && (o.output || o.id === 'start' || o.id === 'collatz')))", 90000), "the board's code items all ran");
  check(await until("document.querySelectorAll('.board-code .board-code-run').length === 5 && !!document.querySelector('[data-code=path] .board-code-out pre.txt')", 10000), "every code item is shown, with ▶");
  let o = await outputs();
  if (fails.length) fails.push(JSON.stringify(o).slice(0, 600));
  check(/^111 steps, as high as 9232/.test(o.path?.output), "path: " + o.path?.output);
  check(/^27 → 82 → 41/.test(o.head?.output), "head: " + o.head?.output);
  check(/^871 takes 178 steps/.test(o.record?.output), "record: " + o.record?.output);
  const order = await ev("Object.keys(window.sagebrush.board.snapshot()) && [...document.querySelectorAll('.board-code')].map((el) => [el.dataset.code, el.querySelector('.board-code-n').textContent])");
  const nth = Object.fromEntries(order);
  // (by position: rows top to bottom, each left to right)
  const pos = await ev("Object.fromEntries(window.sagebrush.board.snapshot().items.map((it) => [it.id, it]))");
  const byRows = Object.keys(nth).sort((a, b) => (Math.abs(pos[a].y - pos[b].y) < 30 ? pos[a].x - pos[b].x : pos[a].y - pos[b].y));
  check(byRows.every((id, i) => nth[id] === String(i + 1)), "reading order: " + JSON.stringify(nth) + " rows: " + byRows);
  check(Number(nth.start) < Number(nth.path) && Number(nth.collatz) < Number(nth.path) && Number(nth.path) < Number(nth.head), "definitions read before their readers");
  // the output is the notebook's, in the item, and the item holds it
  check(await ev("!!document.querySelector('[data-code=path] .board-code-out pre.txt')"), "path's output is in its item");
  const fits = await until("[...document.querySelectorAll('.board-code')].every((el) => el.scrollHeight <= el.clientHeight + 2)", 5000);
  check(fits, "code items hold their output (no overflow)");
  // a change reruns what reads it, and only that
  const diag = await ev("JSON.stringify({ it: window.board.item('record'), view: window.board.view(), cam: window.board.camera, mounted: window.board.stats.mounted, codes: [...document.querySelectorAll('.board-code')].map((e) => e.dataset.code), pages: location.href })");
  if (!(await ev("!!document.querySelector('[data-code=record] .board-code-out')"))) console.log("note: record was not mounted here (seen once on a first visit): " + diag);
  await show("record");
  const recordBefore = await ev("document.querySelector('[data-code=record] .board-code-out').textContent");
  await ev("window.__marker = document.querySelector('[data-code=record] .board-code-out pre.txt'); 1");
  await setCode("start", "start = 97");
  check(await until("window.sagebrush.board.outputs().then((os) => /^118 steps/.test(os.find((x) => x.id === 'path').output))", 30000), "path reran after start changed");
  o = await outputs();
  check(/^97 → 292/.test(o.head?.output), "head reran: " + o.head?.output);
  check(await ev("document.querySelector('[data-code=record] .board-code-out pre.txt') === window.__marker"), "record did not rerun (its output element is the same)");
  check(recordBefore === (await ev("document.querySelector('[data-code=record] .board-code-out').textContent")), "record's output unchanged");
  // more output: the item grows
  const h0 = (await item("head")).h;
  await setCode("head", "for k in path[:12]:\n    print(k)");
  check(await until("window.sagebrush.board.outputs().then((os) => os.find((x) => x.id === 'head').output.split('\\n').filter(Boolean).length === 12)", 30000), "head printed 12 lines");
  check(await until(`window.sagebrush.board.snapshot().items.find((it) => it.id === 'head').h > ${h0 + 80}`, 10000), "head grew with its output");
  check(await ev("[...document.querySelectorAll('.board-code')].every((el) => el.scrollHeight <= el.clientHeight + 2)"), "still no overflow after growing");
  // an error shows, and its item is marked
  await setCode("start", "start = 1 // 0");
  check(await until("window.sagebrush.board.outputs().then((os) => os.find((x) => x.id === 'start').state === 'failed')", 30000), "start is an error");
  o = await outputs();
  check(/ZeroDivisionError/.test(o.start.output), "the error's traceback: " + o.start.output);
  await show("start");
  check(await until("document.querySelector('[data-code=start]').classList.contains('code-failed')", 3000), "the item shows the error: " + await ev("document.querySelector('[data-code=start]').className + ' ' + window.board.code.state('start') + ' ' + document.querySelectorAll('[data-code=start]').length + ' ' + window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'start').code"));
  // the code editor: outside Edit, a double-click only flies there; in Edit it opens the editor; type, Shift+Enter
  const dbl = () => ev(`(() => { const el = document.querySelector('[data-code=start]'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + 20, clientY: r.top + 10 })); return 1; })()`);
  await dbl();
  await sleep(600);
  check(await ev("!document.querySelector('.board-editing')"), "outside Edit, a double-click does not edit the item");
  await ev("window.sagebrush.board.editing(true)");
  await show("start");
  await dbl();
  check(await until("!!document.querySelector('[data-code=start].board-editing .be-code')", 5000), "in Edit, a double-click makes the item's code editable where it is");
  await ev(`(() => { const ta = document.querySelector('.board-editing .be-code'); ta.value = 'start = 6'; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); return 1; })()`);
  check(await until("window.sagebrush.board.outputs().then((os) => /^8 steps, as high as 16/.test(os.find((x) => x.id === 'path').output))", 30000), "Shift+Enter in its code ran the change");
  check(await ev("!!document.querySelector('[data-code=start].board-editing .be-code')"), "...and it is still being edited");
  await ev("document.querySelector('.board-editing .be-code').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1");
  check(await until("!document.querySelector('.board-editing') && !document.querySelector('.ip-bar')", 3000), "Esc leaves it");
  check(await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'start').code") === "start = 6", "the document has the new code");
  // ▶ runs an item
  await setCode("record", "import time\nprint(time.time())");
  await until("window.sagebrush.board.outputs().then((os) => /^\\d+\\.\\d/.test(os.find((x) => x.id === 'record').output))", 30000);
  const r0 = (await outputs()).record.output;
  await show("record");
  await ev("document.querySelector('[data-code=record] .board-code-run').click(), 1");
  check(await until(`window.sagebrush.board.outputs().then((os) => { const t = os.find((x) => x.id === 'record').output; return /^\\d+\\.\\d/.test(t) && t !== ${JSON.stringify(r0)}; })`, 30000), "▶ ran the item again: " + r0 + " / " + (await outputs()).record.output + " " + await ev("document.querySelector('[data-code=record] .board-code-run')?.outerHTML"));
  // an item added while another runs: its output shows in it when it runs
  await setCode("record", "import time\nt0 = time.time()\nwhile time.time() - t0 < 1.5:\n    pass\nprint('slow')");
  await sleep(300);
  await ev("window.sagebrush.board.edit((d) => { d.nodes.push({ id: 'late', kind: 'code', code: 'print(\"late\", 6 * 7)' }); })");
  check(await until("window.sagebrush.board.outputs().then((os) => os.find((x) => x.id === 'late')?.output === 'late 42\\n')", 30000), "the late item ran");
  await show("late");
  check(await until("document.querySelector('[data-code=late] .board-code-out')?.textContent === 'late 42\\n'", 5000), "its output is in its item: " + await ev("document.querySelector('[data-code=late]')?.innerHTML.slice(0, 300)"));
  await ev("window.sagebrush.board.edit((d) => { d.nodes = d.nodes.filter((x) => x.id !== 'late'); })");
  // deleting an item: its names go, and what read them fails
  await ev("window.sagebrush.board.edit((d) => { d.nodes = d.nodes.filter((x) => x.id !== 'start'); d.edges = d.edges.filter((e) => e.from !== 'start' && e.to !== 'start'); })");
  check(await until("window.sagebrush.board.outputs().then((os) => os.length === 4 && os.find((x) => x.id === 'path').state === 'failed')", 30000), "path fails without start");
  check(/NameError/.test((await outputs()).path.output), "a NameError: " + (await outputs()).path.output);
  // a new item from the menu, at the view's center
  await ev("window.sagebrush.board.editing(true)");
  await ev("document.querySelector('.board-toolbar [data-tool=code]').click(), 1");
  check(await until("document.activeElement === document.querySelector('.board-editing .be-code')", 5000), "Add Python code: its code is being written");
  await ev(`(() => { const ta = document.querySelector('.board-editing .be-code'); ta.value = 'start = 7'; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); return 1; })()`);
  check(await until("window.sagebrush.board.outputs().then((os) => os.length === 5 && /^16 steps, as high as 52/.test(os.find((x) => x.id === 'path').output))", 30000), "the new item defines start: path runs again");
  await ev("document.querySelector('.board-editing .be-code').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1");
  // one kind of item: any note can have code; its parts are edited in the order they show
  await ev("window.sagebrush.board.edit((d) => { d.nodes.push({ id: 'plain', title: 'Square', text: 'A note', x: 3000, y: 0 }); })");
  await show("plain");
  const dblAt = (id) => ev(`(() => { const r = window.board.clientRect(${JSON.stringify(id)}); const x = r.left + 20, y = r.top + 12; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y })); return 1; })()`);
  await dblAt("plain");
  check(await until("!!document.querySelector('.board-editing .be-title')", 5000), "a note is being edited where it is");
  const partNames = await ev("[...document.querySelectorAll('.board-editing .be-title, .board-editing .be-text, .board-editing .be-codepart, .board-editing .be-detail, .board-editing .be-ref, .ip-bar > button')].filter((e) => e.offsetParent).map((e) => e.classList[0])");
  check(JSON.stringify(partNames) === JSON.stringify(["be-title", "mb", "ip-image", "ip-code", "ip-detail", "ip-link", "ip-drawer", "ip-color", "ip-delete"]), "a plain note: its title and text, and a toolbar with + image, + code, + detail, + link, the drawer, color and delete: " + JSON.stringify(partNames));
  // its text is Markdown, highlighted as in the notebook (headings, math, emphasis), under a clear textarea
  // (its text is blocks: a click on one writes in it)
  await ev("document.querySelector('.board-editing .mb-block').click(), 1");
  await ev(`(() => { const ta = document.querySelector('.board-editing .mb-edit textarea'); ta.value = '## Head\\n$x^2$ and **bold**'; ta.dispatchEvent(new Event('input')); return 1; })()`);
  check(await ev("(() => { const ta = document.querySelector('.board-editing .mb-edit textarea'), pre = ta.parentElement.querySelector('pre'); return ta.parentElement.classList.contains('be-md') && !!pre.querySelector('.hf') && !!pre.querySelector('.hd') && !!pre.querySelector('.hk') && pre.textContent === ta.value + '\\n' && getComputedStyle(ta).color === 'rgba(0, 0, 0, 0)'; })()"), "a note's text is highlighted Markdown");
  await ev("(() => { const ta = document.querySelector('.board-editing .mb-edit textarea'); ta.value = 'A note'; ta.dispatchEvent(new Event('input')); return 1; })()");
  await ev("document.querySelector('.ip-bar .ip-code').click(), 1");
  check(await ev("document.activeElement?.classList.contains('be-code') && !document.querySelector('.ip-bar .ip-run').hidden && document.querySelector('.ip-bar .ip-code').hidden"), "+ code: the code is being written, and the toolbar has run instead of + code");
  check(await ev("!!document.querySelector('.board-editing .be-codebox pre')"), "code is written over its highlighted copy");
  await ev(`(() => { const ta = document.querySelector('.board-editing .be-code'); ta.value = 'sq = 12 ** 2\\nprint(sq)'; ta.dispatchEvent(new Event('input')); return 1; })()`);
  check(await ev("document.querySelector('.board-editing .be-codebox pre').textContent.startsWith('sq = 12') && !!document.querySelector('.board-editing .be-codebox pre span')"), "highlighted as it is typed");
  await ev(`(() => { document.querySelector('.board-editing .be-code').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); return 1; })()`);
  check(await until("window.sagebrush.board.outputs().then((os) => os.find((x) => x.id === 'plain')?.output === '144\\n')", 30000), "the note's code ran");
  check(await until("document.querySelector('.board-editing .board-code-out')?.textContent === '144\\n'", 5000), "its output shows in it while it is being written");
  await ev("document.querySelector('.board-editing .be-code').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1");
  const pn = await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'plain')");
  check(pn.title === "Square" && pn.text === "A note" && pn.code === "sq = 12 ** 2\nprint(sq)" && pn.kind === undefined, "the note kept its title and text, and has the code: " + JSON.stringify(pn));
  await show("plain");
  const shown = () => ev("[...document.querySelector('[data-code=plain]').children].map((e) => ['board-code-head', 'board-text', 'board-code-src', 'board-code-out'].find((c) => e.classList.contains(c)) ?? e.className).join()");
  check(await until("document.querySelector('[data-code=plain] .board-code-out')?.textContent === '144\\n'", 5000) && (await shown()) === "board-code-head,board-text,board-code-src,board-code-out", "shown in order: title, text, code, output: " + (await shown()));
  // { } hides the code (its output stays): in Edit, in the document
  await ev("document.querySelector('[data-code=plain] .board-code-toggle').click(), 1");
  check(await until("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'plain').hideCode === true", 5000), "in Edit, { } hides the code, in the document");
  await show("plain");
  check(await until("document.querySelector('[data-code=plain] .board-code-out')?.textContent === '144\\n'", 5000) && (await shown()) === "board-code-head,board-text,board-code-out", "hidden: the output shows, not the code: " + (await shown()));
  // outside Edit, { } shows it to this reader only
  await ev("window.sagebrush.board.editing(false)");
  await show("plain");
  await ev("document.querySelector('[data-code=plain] .board-code-toggle').click(), 1");
  check(await until("!!document.querySelector('[data-code=plain] .board-code-src')", 5000), "outside Edit, { } shows the code");
  check((await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'plain').hideCode")) === true, "...to this reader: the document still hides it");
  await ev("document.querySelector('[data-code=plain] .board-code-toggle').click(), 1");
  check(await until("!document.querySelector('[data-code=plain] .board-code-src') && !!document.querySelector('[data-code=plain] .board-code-out')", 5000), "{ } again hides it");
  // the editor's switch; and code left empty: a plain note again
  await ev("window.sagebrush.board.editing(true)");
  await show("plain");
  await dblAt("plain");
  await until("!!document.querySelector('.board-editing')", 5000);
  check(await ev("document.querySelector('.ip-bar .ip-hide').getAttribute('aria-pressed') === 'true' && document.querySelector('.board-editing .be-codepart').hidden && !!document.querySelector('.board-editing .board-code-out')"), "being edited, its code stays hidden (its output shows), and { } says so");
  await ev("document.querySelector('.ip-bar .ip-hide').click(), 1");
  check(await until("!document.querySelector('.board-editing .be-codepart').hidden && window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'plain').hideCode === undefined", 3000), "{ } on its toolbar shows the code again");
  await ev(`(() => { const ta = document.querySelector('.board-editing .be-code'); ta.value = ''; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1; })()`);
  check(await until("(() => { const n = window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'plain'); return n.code === undefined && n.hideCode === undefined && n.title === 'Square' && n.text === 'A note'; })()", 5000), "code left empty: a plain note again");
  check(await until("window.sagebrush.board.outputs().then((os) => !os.some((x) => x.id === 'plain'))", 10000), "...no longer a code item");
  await ev("window.sagebrush.board.edit((d) => { d.nodes = d.nodes.filter((x) => x.id !== 'plain'); })");
  // run() for agents: everything, then the outputs
  const all = await ev("window.sagebrush.board.run()");
  check(all.length === 5 && all.every((x) => x.state === "" || x.id === "record"), "run(): " + JSON.stringify(all.map((x) => [x.id, x.state])));
  // print has the outputs
  const printed = await ev("window.sagebrush.board.print({ dialog: false }).then(() => document.querySelector('.pr-sheet [data-code=path] .board-code-out')?.textContent ?? JSON.stringify([document.querySelectorAll('.pr-sheet').length, document.querySelectorAll('.pr-sheet .board-code').length, document.querySelector('.pr-sheet')?.dataset.far, document.querySelector('.pr-sheet [data-code=path]')?.outerHTML.slice(0, 300)]))");
  check(/16 steps/.test(printed), "printed sheets show outputs: " + printed.slice(0, 80));
  // widgets (I2): one shown with display() (a builtin, as in IPython), and the
  // item reading it reruns when it changes
  await ev(`window.sagebrush.board.edit((d) => { d.nodes.push({ id: 'wid', code: 'import ipywidgets as wg\\nknob = wg.IntSlider(value=2, min=1, max=9)\\ndisplay(knob)', x: 0, y: 3000 }, { id: 'reader', code: 'print("knob is", knob.value)', x: 600, y: 3000 }); })`);
  check(await until("window.sagebrush.board.outputs().then((os) => /knob is 2/.test(os.find((x) => x.id === 'reader')?.output ?? ''))", 30000), "a widget shown with display() (no import)");
  await show("wid");
  await ev("(() => { const r = [...document.querySelectorAll('.board-item input[type=range]')].pop(); r.value = 7; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()");
  check(await until("window.sagebrush.board.outputs().then((os) => /knob is 7/.test(os.find((x) => x.id === 'reader')?.output ?? ''))", 20000), "moving it reruns the item that reads it");
  // a board's language (I3): Sage from the ⋯ menu, every item runs in it; Python again
  await ev(`window.sagebrush.board.edit((d) => { d.nodes.push({ id: 'pow', code: 'print(2^10)', x: 0, y: 3600 }); })`);
  check(await until("window.sagebrush.board.outputs().then((os) => (os.find((x) => x.id === 'pow')?.output ?? '') === '8\\n')", 20000), "Python: ^ is xor");
  await ev("document.querySelector('[data-sbb=lang] [data-mode=sage]').click(), 1");
  check(await until("window.sagebrush.board.outputs().then((os) => (os.find((x) => x.id === 'pow')?.output ?? '') === '1024\\n' && /knob is 2/.test(os.find((x) => x.id === 'reader')?.output ?? ''))", 60000), "Sage, from the menu: ^ is a power, and every item ran again (the knob made anew)");
  check(await ev("window.sagebrush.board.snapshot().doc.mode === 'sage' && document.querySelector('[data-sbb=lang] [data-mode=sage]').getAttribute('aria-pressed') === 'true'"), "the document says Sage, and so does the menu");
  await ev("document.querySelector('[data-sbb=lang] [data-mode=python]').click(), 1");
  check(await until("window.sagebrush.board.outputs().then((os) => (os.find((x) => x.id === 'pow')?.output ?? '') === '8\\n')", 20000) && await ev("window.sagebrush.board.snapshot().doc.mode === undefined"), "Python again (the default, not written)");
  // An output that changes every frame without changing size (a 3D view's
  // labels as it turns): dragging another item works, and resizing an item
  // whose output grows with its width does not snap back (William's I2, I3).
  await ev(`window.sagebrush.board.edit((d) => { d.nodes.push({ id: 'ticker', code: 'print("tick")', x: 0, y: 5000 }, { id: 'mover', title: 'Mover', text: 'drag me', x: 0, y: 5300, w: 220 }, { id: 'wide', code: 'print("w")', x: 700, y: 5000, w: 300 }); })`);
  check(await until("window.sagebrush.board.outputs().then((os) => os.find((x) => x.id === 'ticker')?.output === 'tick\\n' && os.find((x) => x.id === 'wide')?.output === 'w\\n')", 30000), "the ticker and the wide item ran");
  await ev("window.sagebrush.board.editing(true), window.board.setCamera({ x: -100, y: 4900, z: 1 }), window.board.render(), 1");
  await sleep(300);
  await ev("window.__tick = setInterval(() => { const t = document.querySelector('[data-code=ticker] .board-code-out pre.txt')?.firstChild; if (t) t.data = t.data === 'tick\\n' ? 'tock\\n' : 'tick\\n'; }, 16), 1");
  const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const x0 = (await item("mover")).x, m0 = await ev("(() => { const r = window.board.clientRect('mover'); return { x: r.left + r.width / 2, y: r.top + 15 }; })()");
  await mouse("mousePressed", m0.x, m0.y);
  for (let i = 1; i <= 10; i++) { await mouse("mouseMoved", m0.x + 15 * i, m0.y); await sleep(40); }
  await mouse("mouseReleased", m0.x + 150, m0.y);
  // (let go further than the last move came: where it was let go, as when a browser coalesced the last move away; CI, Oct 14)
  {
    const y0 = (await item("mover")).x, s0 = await ev("(() => { const r = window.board.clientRect('mover'); return { x: r.left + r.width / 2, y: r.top + 15 }; })()");
    await mouse("mousePressed", s0.x, s0.y);
    for (let i = 1; i <= 5; i++) { await mouse("mouseMoved", s0.x + 15 * i, s0.y); await sleep(40); }
    await mouse("mouseReleased", s0.x + 150, s0.y);
    check(await until(`Math.abs(window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x - ${y0 + 150}) <= 8`, 3000), "let go past the last move, the note lands where it was let go: " + JSON.stringify([y0, (await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x"))]));
    await mouse("mousePressed", s0.x + 150, s0.y);
    for (let i = 1; i <= 10; i++) { await mouse("mouseMoved", s0.x + 150 - 15 * i, s0.y); await sleep(40); }
    await mouse("mouseReleased", s0.x, s0.y);
    await until(`Math.abs(window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x - ${y0}) <= 8`, 3000);
  }
  check(await until(`Math.abs(window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x - ${x0 + 150}) <= 8`, 3000), "dragged while another output changes every frame, the note lands where it was let go: " + JSON.stringify([x0, (await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover')"))?.x]));
  // (fonts arriving as a drag starts, and while it goes on, KaTeX's on CI: the
  // board laid out again only once it is let go, Oct 14)
  {
    const z0 = (await item("mover")).x, p0 = await ev("(() => { const r = window.board.clientRect('mover'); return { x: r.left + r.width / 2, y: r.top + 15 }; })()");
    await ev("document.fonts.dispatchEvent(new Event('loadingdone')), 1");
    await mouse("mousePressed", p0.x, p0.y);
    for (let i = 1; i <= 10; i++) { await mouse("mouseMoved", p0.x + 15 * i, p0.y); if (i === 5) await ev("document.fonts.dispatchEvent(new Event('loadingdone')), 1"); await sleep(40); }
    await mouse("mouseReleased", p0.x + 150, p0.y);
    check(await until(`Math.abs(window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x - ${z0 + 150}) <= 8`, 3000), "fonts arriving as a drag starts and while it goes on: the note lands where it was let go: " + JSON.stringify([z0, (await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x"))]));
    await mouse("mousePressed", p0.x + 150, p0.y);
    for (let i = 1; i <= 10; i++) { await mouse("mouseMoved", p0.x + 150 - 15 * i, p0.y); await sleep(40); }
    await mouse("mouseReleased", p0.x, p0.y);
    await until(`Math.abs(window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'mover').x - ${z0}) <= 8`, 3000);
  }
  // the wide item's output as tall as a third of its width (as a 3D view is), and it resized by its corner
  await ev("(() => { const o = document.querySelector('[data-code=wide] .board-code-out .out'); o.style.aspectRatio = '3 / 1'; return 1; })()");
  const wr = await ev("(() => { const r = window.board.clientRect('wide'); return { x: r.left, y: r.top, w: r.width }; })()");
  await mouse("mousePressed", wr.x + 30, wr.y + 10);
  await mouse("mouseReleased", wr.x + 30, wr.y + 10);
  await sleep(200);
  const corner = await ev("(() => { const r = window.board.clientRect('wide'); return { x: r.left + r.width - 2, y: r.top + r.height - 2 }; })()");
  await mouse("mousePressed", corner.x, corner.y);
  const widths = [];
  for (let i = 1; i <= 8; i++) {
    await mouse("mouseMoved", corner.x + 20 * i, corner.y);
    await sleep(60);
    widths.push(await ev("document.querySelector('[data-code=wide]').getBoundingClientRect().width"));
  }
  await mouse("mouseReleased", corner.x + 160, corner.y);
  await ev("clearInterval(window.__tick), 1");
  check(widths.every((w, i) => i === 0 || w >= widths[i - 1] - 1) && widths.at(-1) > widths[0] + 100, "resizing it, it grows steadily, never put back: " + JSON.stringify(widths.map(Math.round)));
  check(await until("Math.abs(window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'wide').w - 460) <= 4", 3000), "...and keeps its new width: " + (await ev("window.sagebrush.board.snapshot().doc.nodes.find((x) => x.id === 'wide').w")));
  await ev("window.sagebrush.board.editing(false)");
  // another document loaded while an item is dragged, with an item of the same id (CORR-59E-1, the hardening review): the drag dropped, nothing of it in the new one
  {
    await ev("window.sagebrush.board.editing(true), window.board.setCamera({ x: -100, y: 4900, z: 1 }), window.board.render(), 1");
    await sleep(300);
    const q0 = await ev("(() => { const r = window.board.clientRect('mover'); return r && { x: r.left + r.width / 2, y: r.top + 15 }; })()");
    await mouse("mousePressed", q0.x, q0.y);
    for (let i = 1; i <= 4; i++) { await mouse("mouseMoved", q0.x + 15 * i, q0.y); await sleep(40); }
    await ev(`window.sagebrush.board.load({ title: "B", nodes: [{ id: "mover", title: "Mover in B", x: 1000, y: 5300, w: 220 }, { id: "other", title: "Other", x: 0, y: 5000 }] }).then(() => 1)`);
    for (let i = 5; i <= 8; i++) { await mouse("mouseMoved", q0.x + 15 * i, q0.y); await sleep(40); }
    await mouse("mouseReleased", q0.x + 120, q0.y);
    await sleep(400);
    const b = await ev("(() => { const d = window.sagebrush.board.snapshot().doc, n = d.nodes.find((x) => x.id === 'mover'), o = d.nodes.find((x) => x.id === 'other'); return { title: d.title, x: n?.x, y: n?.y, ox: o?.x, oy: o?.y, drawn: window.board.item('mover')?.x }; })()");
    check(b.title === "B" && b.x === 1000 && b.y === 5300 && b.ox === 0 && b.oy === 5000 && b.drawn === 1000, "another document loaded during a drag: drawn, and nothing of the drag in it: " + JSON.stringify(b));
  }
  // an id on two pages (ids are a page's): two cells, each page's item showing its own output, once
  {
    await ev("window.sagebrush.board.editing(false), 1");
    const page = (title, said) => ({ title, nodes: [{ id: "same", title, code: `print(${JSON.stringify(said)})`, x: 0, y: 0, w: 300 }] });
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "Pages", pages: [page("One", "first"), page("Two", "second")] })}).then(() => 1)`);
    const ran = await until("window.sagebrush.board.outputs().then((os) => os.length === 2 && os.every((o) => o.state === '' && o.output))", 30000);
    const os = await ev("window.sagebrush.board.outputs().then((os) => os.map((o) => [o.id, o.output]))");
    check(ran && JSON.stringify(os) === JSON.stringify([["same@p1", "first\n"], ["same@p2", "second\n"]]), "an id on two pages: two cells, each with its own output: " + JSON.stringify(os));
    // (each page's item shows its own output, in one box, which stays one: no render loop)
    const boxes = () => ev("[...document.querySelectorAll('.board-world .board-code-out')].map((e) => e.textContent)");
    await sleep(1000);
    const p1 = await boxes();
    await sleep(1500);
    check(JSON.stringify(p1) === JSON.stringify(["first\n"]) && JSON.stringify(await boxes()) === JSON.stringify(p1), "page 1 shows its item's output, once: " + JSON.stringify([p1, await boxes()]));
    await ev("window.sagebrush.board.page(1)");
    await sleep(1000);
    const p2 = await boxes();
    await sleep(1500);
    check(JSON.stringify(p2) === JSON.stringify(["second\n"]) && JSON.stringify(await boxes()) === JSON.stringify(p2), "page 2 shows its item's output, once: " + JSON.stringify([p2, await boxes()]));
  }

  // an id on two pages, and a third page's item whose own id is the first's cell's: three cells, one each (CORR-79B-1)
  {
    const page = (title, id, said) => ({ title, nodes: [{ id, title, code: `print(${JSON.stringify(said)})`, x: 0, y: 0, w: 300 }] });
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "Three", pages: [page("One", "x", "first"), page("Two", "x", "second"), page("Three", "x@p2", "real")] })}).then(() => 1)`);
    const ran = await until("window.sagebrush.board.outputs().then((os) => os.length === 3 && os.every((o) => o.state === '' && o.output))", 30000);
    const os = await ev("window.sagebrush.board.outputs().then((os) => os.map((o) => [o.id, o.output]))");
    check(ran && JSON.stringify(os) === JSON.stringify([["x@p1", "first\n"], ["x@p2~2", "second\n"], ["x@p2", "real\n"]]), "an item whose id is another's cell's: three cells, each its own: " + JSON.stringify(os));
    const shows = async (p) => { await ev(`window.sagebrush.board.page(${p})`); await sleep(800); return ev("[...document.querySelectorAll('.board-world .board-code-out')].map((e) => e.textContent).join()"); };
    const on = [await shows(0), await shows(1), await shows(2)];
    check(JSON.stringify(on) === JSON.stringify(["first\n", "second\n", "real\n"]), "each page shows its own item's output: " + JSON.stringify(on));
  }

  // previews of items whose id other pages' items have: neither shown nor kept (their cell, and seed, change as pages come and go: CORR-79B-3)
  {
    // (in a page of its own: nothing of the boards before it, their cells or their runs)
    await send("Page.navigate", { url: `${base}board/?doc=${encodeURIComponent("examples/primes.board.json")}&fresh=${Math.random()}` });
    await until("window.sagebrush?.board?.snapshot().items.length > 0", 60000);
    // (in Edit: previews are kept, or dropped, in Edit only; View writes nothing, web/doc-mode.ts)
    await ev("window.sagebrush.board.editing(true)");
    const stale = { at: "2026-10-14T00:00:00Z", ms: 20000, total: 20000, outputs: [{ output_type: "stream", name: "stdout", text: "STALE\n" }] };
    const page = (title) => ({ title, nodes: [{ id: "x", title, code: "import random\nprint(random.random())", preview: stale, x: 0, y: 0, w: 300 }] });
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "Previews", pages: [page("One"), page("Two")] })}).then(() => 1)`);
    const ran = await until("window.sagebrush.board.outputs().then((os) => os.length === 2 && os.every((o) => o.state === '' && /^0\\.\\d+\\n$/.test(o.output)))", 30000);
    check(ran, "items whose id another page's item has: their previews not shown, they run: " + JSON.stringify(await outputs()));
    check(await until("window.sagebrush.board.snapshot().doc.pages.every((p) => !p.nodes[0].preview)", 5000), "...and the previews they had are not kept: " + JSON.stringify(await ev("window.sagebrush.board.snapshot().doc.pages.map((p) => !!p.nodes[0].preview)")));
  }

  // ...nor taken, the item its own again, by a sync that came before the first's runs dropped it (CORR-BB9-1)
  {
    // (in a page of its own: nothing of the boards before it, their cells or their runs)
    await send("Page.navigate", { url: `${base}board/?doc=${encodeURIComponent("examples/primes.board.json")}&fresh=${Math.random()}` });
    await until("window.sagebrush?.board?.snapshot().items.length > 0", 60000);
    // (in Edit: previews are kept, or dropped, in Edit only; View writes nothing, web/doc-mode.ts)
    await ev("window.sagebrush.board.editing(true)");
    const stale = { at: "2026-10-14T00:00:00Z", ms: 20000, total: 20000, outputs: [{ output_type: "stream", name: "stdout", text: "STALE\n" }] };
    const page = (title) => ({ title, nodes: [{ id: "x", title, code: "import time\ntime.sleep(2)\nimport random\nprint(random.random())", preview: stale, x: 0, y: 0, w: 300 }] });
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "Previews", pages: [page("One"), page("Two")] })}).then(() => 1)`);
    // (at once: the first sync's runs not yet done, nor their previews dropped)
    await ev("window.sagebrush.board.edit((d) => { d.pages = [d.pages[0]]; }).then(() => 1)");
    const ran = await until("window.sagebrush.board.outputs().then((os) => os.length === 1 && os[0].id === 'x' && os[0].state === '' && /^0\\.\\d+\\n$/.test(os[0].output))", 60000);
    check(ran, "the item its own again before its preview was dropped: it runs, its old preview not shown: " + JSON.stringify(await outputs()));
    await sleep(1500);
    const kept = await ev("JSON.stringify(window.sagebrush.board.snapshot().doc.pages.map((p) => p.nodes[0].preview ?? null))");
    check(!/STALE/.test(kept), "...nor kept: " + kept);
  }

  // the language changed while an item runs by hand (one held by its preview, so nothing had run): the run first, then a new interpreter (CORR-79B-2)
  {
    // (in a page of its own: nothing of the boards before it, their cells or their runs)
    await send("Page.navigate", { url: `${base}board/?doc=${encodeURIComponent("examples/primes.board.json")}&fresh=${Math.random()}` });
    await until("window.sagebrush?.board?.snapshot().items.length > 0", 60000);
    const held = { at: "2026-10-14T00:00:00Z", ms: 20000, total: 20000, outputs: [{ output_type: "stream", name: "stdout", text: "held\n" }] };
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "Race", mode: "sage", nodes: [{ id: "r", code: "import time\ntime.sleep(2)\nprint(pi)", preview: held, x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
    await sleep(1500);
    await ev("window.sagebrush.board.run(['r']), 1");
    const running = await until("!!document.querySelector('.board-code-engine .running')", 20000);
    await ev(`window.sagebrush.board.edit((d) => { d.mode = "matlab"; d.nodes[0].code = "t = 2*pi"; }).then(() => 1)`);
    check(running && await until("window.sagebrush.board.outputs().then((os) => os.length === 1 && os[0].state === '' && /6\\.2832/.test(os[0].output))", 60000), "the language changed during a run: the MATLAB item's 2*pi is MATLAB's: " + JSON.stringify(await outputs()));
  }

  // the board fitted again once its code has first run, its outputs in place (William): unless the reader has moved the view meanwhile
  {
    const doc = { title: "Refit", layout: "column", nodes: [
      { id: "top", title: "Top", text: "Above the code." },
      { id: "long", title: "Long", code: "import time\ntime.sleep(1.5)\nfor i in range(60):\n    print(i)" },
      { id: "bottom", title: "Bottom", text: "Pushed down by the output." },
    ] };
    // (all of the board's items in the view)
    const inView = "(() => { const s = window.sagebrush.board.snapshot(), v = s.view; return s.items.every((it) => it.x >= v.x0 - 1 && it.y >= v.y0 - 1 && it.x + it.w <= v.x1 + 1 && it.y + it.h <= v.y1 + 1); })()";
    const ran = "window.sagebrush.board.outputs().then((os) => os.length === 1 && os[0].state === '' && /59\\n$/.test(os[0].output))";
    const camera = () => ev("JSON.stringify(window.sagebrush.board.snapshot().camera)");
    for (const moved of [false, true]) {
      // (in a page of its own: nothing of the boards before it)
      await send("Page.navigate", { url: `${base}board/?doc=${encodeURIComponent("examples/primes.board.json")}&fresh=${Math.random()}` });
      await until("window.sagebrush?.board?.snapshot().items.length > 0", 60000);
      await ev(`window.sagebrush.board.load(${JSON.stringify(doc)}).then(() => 1)`);
      // (the reader scrolls before the code has run)
      if (moved) await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 640, y: 400, deltaX: 0, deltaY: 200 });
      await sleep(200);
      const before = await camera();
      check(await until(ran, 60000), "the long item ran: " + JSON.stringify(await outputs()));
      // (and the board laid out with its output: the item under it pushed down)
      check(await until("window.sagebrush.board.snapshot().items.find((it) => it.id === 'bottom').y > 1000", 10000), "the output pushed the bottom item down");
      // (shown again as it opens: all of it, or, too large to read whole, at
      // the legible zoom from its top, the pushed-down item a scroll away:
      // William, Oct 15, legibility first)
      const opened = "(() => { const s = window.sagebrush.board.snapshot(), v = s.view, t = s.items.find((it) => it.id === 'top'); return Math.abs(s.camera.z - 0.6) < 1e-6 && t.x >= v.x0 - 1 && t.y >= v.y0 - 1 && t.y + t.h <= v.y1 + 1; })()";
      if (!moved) check(await until(`${inView} || ${opened}`, 10000), "after the first run, the board shown again as it opens (all of it, or legible from its top): " + JSON.stringify(await ev("window.sagebrush.board.snapshot().view")));
      else {
        await sleep(2500);
        check((await camera()) === before, "the reader moved the view: it stays where they put it: " + before + " then " + (await camera()));
      }
    }
  }

  // ...nor when the reader's move is a flight not yet begun (Find, a double-click), or a key pressed during the refit's own flight (CORR-300-1)
  {
    // (a real picture, which the board mounts as an <img>: the refit waits for it to decode)
    const leaf = JSON.parse(readFileSync(new URL("../../examples/board/hello/gallery-hello.board.json", import.meta.url), "utf8")).images.leaf;
    const doc = { title: "Refit", layout: "column", images: { pic: leaf }, nodes: [
      { id: "pic", title: "A picture", image: "pic" },
      { id: "long", title: "Long", code: "import time\ntime.sleep(1.5)\nfor i in range(120):\n    print(i)" },
      { id: "bottom", title: "Bottom", text: "Pushed down by the output." },
    ] };
    const camera = () => ev("JSON.stringify(window.sagebrush.board.snapshot().camera)");
    // (animation frames held: a flight asked for has not begun until the test lets them go)
    const holdFrames = `(() => {
      const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame;
      let held = [], n = 1e9;
      window.requestAnimationFrame = (f) => { held.push([++n, f]); return n; };
      window.cancelAnimationFrame = (i) => { held = held.filter(([j]) => j !== i); caf(i); };
      window.__frames = () => { window.requestAnimationFrame = raf; window.cancelAnimationFrame = caf; for (const [, f] of held) raf(f); held = []; };
    })();`;
    // (the refit held where it waits for pictures, until the test lets it go)
    const open = async () => {
      await send("Page.navigate", { url: `${base}board/?doc=${encodeURIComponent("examples/primes.board.json")}&fresh=${Math.random()}` });
      await until("window.sagebrush?.board?.snapshot().items.length > 0", 60000);
      await ev("(() => { const held = new Promise((r) => (window.__letGo = r)); HTMLImageElement.prototype.decode = function () { return held; }; return 1; })()");
      await ev(`window.sagebrush.board.load(${JSON.stringify(doc)}).then(() => 1)`);
      return until("window.sagebrush.board.outputs().then((os) => os.length === 1 && os[0].state === '' && /119\\n$/.test(os[0].output)) && window.sagebrush.board.snapshot().items.find((it) => it.id === 'bottom').y > 1500", 60000);
    };
    // Find: its result off screen, its flight asked for, and the refit let go in the same task
    check(await open(), "the long item ran, the bottom item pushed down");
    await ev(`(() => { ${holdFrames} const q = document.querySelector('[data-sbb=findq]'); q.value = 'Pushed'; q.dispatchEvent(new Event('input')); return 1; })()`);
    // (Find's flight asked for, the camera not yet moved; then the refit looks)
    await sleep(300);
    await ev("window.__letGo(), 1");
    await sleep(1000);
    await ev("window.__frames(), 1");
    await sleep(2500);
    const found = JSON.parse(await camera());
    check(found.z >= 0.5 && await ev("(() => { const s = window.sagebrush.board.snapshot(), v = s.view, b = s.items.find((it) => it.id === 'bottom'); return b.y >= v.y0 && b.y + b.h <= v.y1; })()"), "Find's flight, asked for before the refit looked, wins: " + JSON.stringify(found));
    // a double-click on the picture: its flight asked for, and the refit let go in the same task
    check(await open(), "the long item ran again, in a new page");
    await ev(`(() => {
      const s = window.sagebrush.board.snapshot(), c = s.camera, it = s.items.find((x) => x.id === "pic");
      const r = document.querySelector(".board-world").parentElement.getBoundingClientRect();
      const cx = r.left + (it.x + it.w / 2 - c.x) * c.z, cy = r.top + (it.y + it.h / 2 - c.y) * c.z;
      ${holdFrames}
      document.elementFromPoint(cx, cy).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: cx, clientY: cy }));
      return 1;
    })()`);
    await sleep(300);
    await ev("window.__letGo(), 1");
    await sleep(1000);
    await ev("window.__frames(), 1");
    await sleep(2500);
    const doubled = JSON.parse(await camera());
    check(doubled.z >= 1, "the double-click's flight, asked for before the refit looked, wins: " + JSON.stringify(doubled));
    // a key zooming during the refit's own flight: the zoom stays
    check(await open(), "the long item ran again, in a new page");
    const start = await camera();
    await ev("window.__letGo(), 1");
    check(await until(`JSON.stringify(window.sagebrush.board.snapshot().camera) !== ${JSON.stringify(start)}`, 10000), "the refit's flight began");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "+", text: "+", code: "Equal" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "+", code: "Equal" });
    const zoomed = await camera();
    await sleep(1500);
    check((await camera()) === zoomed, "the key's zoom stays, the flight stopped: " + zoomed + " then " + (await camera()));
  }

  // a board in another language after one in Sage, in the same page: a new interpreter, nothing of Sage's left (Sage's pi in MATLAB's 2*pi)
  {
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "Sage", mode: "sage", nodes: [{ id: "s", code: "x = var('x')\ndiff(sin(x), x)", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
    check(await until("window.sagebrush.board.outputs().then((os) => os.length === 1 && os[0].output === 'cos(x)\\n')", 60000), "a Sage board runs: " + JSON.stringify(await outputs()));
    await ev(`window.sagebrush.board.load(${JSON.stringify({ title: "MATLAB", mode: "matlab", nodes: [{ id: "m", code: "t = 2*pi", x: 0, y: 0, w: 300 }] })}).then(() => 1)`);
    check(await until("window.sagebrush.board.outputs().then((os) => os.length === 1 && os[0].state === '' && /6\\.2832/.test(os[0].output))", 60000), "then a MATLAB board in the same page: 2*pi is MATLAB's: " + JSON.stringify(await outputs()));
  }
  // the allowance is that 404 only: a 500 from the account's path, or a 404 from another path, is still an error
  {
    const before = errors.length;
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
    await ev(`Promise.all(["/api/share/me", "/api/share/me-not"].map((u) => fetch(u).catch(() => 0))).then(() => 1)`);
    await send("Fetch.disable");
    for (let i = 0; i < 100 && errors.length < before + 2; i++) await sleep(50);
    const seen = errors.splice(before);
    check(seen.length === 2 && seen.some((e) => /status of 500\b/.test(e) && /\/api\/share\/me$/.test(e)) && seen.some((e) => /status of 404\b/.test(e) && /\/api\/share\/me-not$/.test(e)), "control: a 500 from /api/share/me and a 404 from another path are errors: " + JSON.stringify(seen));
  }
  check(!errors.length, "errors: " + errors.join(" | "));
} catch (e) {
  fails.push(String(e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL", f);
process.exit(fails.length ? 1 : 0);
