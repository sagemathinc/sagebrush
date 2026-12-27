// ci: web-browser/notebook order=32
// ipywidgets' other controls, on the full page in headless Chromium: FloatLogSlider, FloatRangeSlider, the selection
// sliders, BoundedIntText, SelectMultiple, Combobox, Password, Textarea, ToggleButton, RadioButtons, Select, the date
// and time pickers, TagsInput, IntsInput, FileUpload and Play are drawn, and the page's own events on them (a person's
// typing, choosing, clicking) set their values in Python, a value Python corrects being redrawn; Image and Valid are
// drawn.  Serve web/dist first:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-widgets-more.mjs
// SB_MODE=cpython runs the same on Pyodide (?fallback-runtimes; it downloads Pyodide, so not in CI).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-widgets-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
const until = async (expr, ms = 120000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
const outs = "sagebrush.notebook.cells().map((c) => c.out.textContent)";

const MODE = process.env.SB_MODE === "cpython" ? "cpython" : "python";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CELLS = [
  `import ipywidgets as w, datetime
log = w.FloatLogSlider(value=100, min=0, max=4, description='log')
fr = w.FloatRangeSlider(value=(1.5, 3.5), min=0, max=5, description='fr')
ss = w.SelectionSlider(options=['lo', 'mid', 'hi'], value='mid', description='ss')
sr = w.SelectionRangeSlider(options=['a', 'b', 'c', 'd'], index=(1, 2), description='sr')
bi = w.BoundedIntText(value=5, min=0, max=10, description='bi')
sm = w.SelectMultiple(options=['p', 'q', 'r'], value=['q'], description='sm')
cb = w.Combobox(options=['red', 'green'], description='cb')
pw = w.Password(description='pw')
ta = w.Textarea('x', rows=3, description='ta')
tb = w.ToggleButton(description='tb')
rb = w.RadioButtons(options=['one', 'two'], description='rb')
se = w.Select(options=['s1', 's2', 's3'], rows=3, description='se')
dp = w.DatePicker(description='dp')
tp = w.TimePicker(description='tp')
dtp = w.DatetimePicker(description='dtp')
tg = w.TagsInput(value=['a'], allowed_tags=['a', 'b'], allow_duplicates=False, description='tg')
ints = w.IntsInput(value=[1], max=50, description='ints')
up = w.FileUpload(description='up')
pl = w.Play(max=3, interval=20, description='pl')
w.VBox([log, fr, ss, sr, bi, sm, cb, pw, ta, tb, rb, se, dp, tp, dtp, tg, ints, up, pl])`,
  `import base64\nw.VBox([w.Image(value=base64.b64decode('${PNG}'), format='png', width=20), w.Valid(False, readout='nope'), w.Valid(True), w.HTMLMath(value=r'area $\\pi r^2$ <b>bold</b>'), w.HTML(value='cost $5 and $6'), w.HTMLMath(value='a $" onmouseover="alert(1)$ b <code>$x$</code> $\\\\href{javascript:alert(1)}{x}$ $\\\\htmlClass{evil}{y}$'), w.HTMLMath(value=r'Pay \\$5 and compute $x^2$, then $p \\$ q$.'), w.HTMLMath(value='$a +\\nb$ and $c$ | $d<br>e$ and $f$'), w.HTMLMath(value='<b>$5</b> buys $x$ pens and $y$ pencils.'), w.HTMLMath(value=r'$x\\\\$ and $y$')])`,
  `for x in (log.value, fr.value, ss.value, sr.value, bi.value, sm.value, cb.value, ta.value, tb.value, rb.value, se.value, dp, tp, (dtp.value.hour, dtp.value.tzinfo is not None) if dtp.value else None, tg.value, ints.value, up.value[0]['content'].tobytes() if up.value else None, up.value[0]['name'] if up.value else None, pl.value):\n    print(repr(x.value if isinstance(x, w._Widget) else x))`,
  `cb2 = w.Combobox(options=['red', 'green'], ensure_option=True, description='cb2')
fl2 = w.FloatsInput(allowed_tags=[1.0, 2.0], description='fl2')
co2 = w.ColorsInput(allowed_tags=['red', 'green'], description='co2')
w.VBox([cb2, fl2, co2, w.Select(options=['a', 'b'], rows=1), w.SelectMultiple(options=['a'], rows=25)])`,
  `print(repr(cb2.value), fl2.value, co2.value)`,
  `inner = w.IntSlider(2, description='inner')
@w.interact(k=(1, 3))
def g(k=1):
    print('k', k, 'inner', inner.value)
    display(inner)`,
];
try {
  await send("Page.navigate", { url: MODE === "cpython" ? base + "?fallback-runtimes" : base });
  await until("window.sagebrush && document.querySelector('#status').textContent.startsWith('ready')");
  await ev(`(() => { sagebrush.notebook.replace({ mode: "${MODE}", cells: ${JSON.stringify(CELLS.map((code, i) => ({ id: "m" + i, code })))} }); return true; })()`);
  await sleep(500);
  await ev("(async () => { const nb = sagebrush.notebook; for (const c of nb.cells().slice(0, 2)) await nb.run(c); return true; })()");
  const ctl = (i) => `sagebrush.notebook.cells()[0].out.querySelectorAll('.interact .controls .ctl')[${i}]`;
  const drawn = await ev(`(() => { const q = (i, s) => ${ctl("i")}.querySelector(s); return {
    log: q(0, 'output')?.textContent, fr: [...${ctl(1)}.querySelectorAll('input[type=range]')].map((i) => i.step + ':' + i.value).join(' '),
    ss: q(2, 'output')?.textContent, sr: q(3, 'output')?.textContent, bi: q(4, 'input')?.value,
    sm: [...(q(5, 'select[multiple]')?.selectedOptions ?? [])].map((o) => o.text).join(','), cb: !!q(6, 'datalist') && q(6, 'input').getAttribute('list') === q(6, 'datalist').id,
    pw: q(7, 'input')?.type, ta: q(8, 'textarea')?.rows, tb: q(9, 'button.toggle')?.getAttribute('aria-pressed'), rb: ${ctl(10)}.querySelectorAll('input[type=radio]').length,
    se: q(11, 'select')?.size, dp: q(12, 'input')?.type, tp: q(13, 'input')?.type, dtp: q(14, 'input')?.type,
    tg: [...${ctl(15)}.querySelectorAll('.tag')].map((t) => t.firstChild.textContent).join(','), up: q(17, 'button.upload')?.textContent, pl: q(18, 'output')?.textContent }; })()`);
  const want = { log: "100", fr: "0.1:1.5 0.1:3.5", ss: "mid", sr: "b – c", bi: "5", sm: "q", cb: true, pw: "password", ta: 3, tb: "false", rb: 2, se: 3, dp: "date", tp: "time", dtp: "datetime-local", tg: "a", up: "up (0)", pl: "0" };
  for (const [k, v] of Object.entries(want)) ok(drawn[k] === v, `${k} drawn: ${JSON.stringify(drawn[k])}`);
  // (a range slider is one track with two handles, as ipywidgets draws it: its two inputs laid over each other, the
  // part between them filled)
  const two = await ev(`(() => { const r = ${ctl(1)}.querySelector('.range2'); if (!r) return null; const [a, b] = [...r.querySelectorAll('input[type=range]')].map((i) => i.getBoundingClientRect()); const f = r.querySelector('.fill').getBoundingClientRect(), t = r.getBoundingClientRect(); return { inputs: r.querySelectorAll('input[type=range]').length, over: Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.top - b.top) < 1, fillInside: f.left > t.left && f.right < t.right && f.width > 0, outside: ${ctl(1)}.querySelectorAll('input[type=range]').length }; })()`);
  ok(two && two.inputs === 2 && two.outside === 2 && two.over && two.fillInside, "a range slider is one track with two handles, the part between them filled: " + JSON.stringify(two));
  // (a handle stops at the other: the lower one dragged past the upper stays on it)
  const crossed = await ev(`(() => { const [lo, hi] = ${ctl(1)}.querySelectorAll('.range2 input[type=range]'); const before = hi.value; lo.value = hi.max; lo.dispatchEvent(new Event('input')); const r = { lo: lo.value, hi: hi.value, before }; lo.value = '1.5'; lo.dispatchEvent(new Event('input')); return r; })()`);
  // (put back: the rows below read fr as (1.5, 3.5))
  await until("(() => { const c = sagebrush.notebook.cells()[0].el.classList; return !c.contains('running') && !c.contains('queued'); })()");
  // (the readout keeps its width as its text grows and shrinks ("0 – 3.5", "1.5 – 3.5"): the track, and the handle not
  // dragged, never move with it)
  const steady = await ev(`(() => { const r = ${ctl(1)}.querySelector('.range2'), [lo, hi] = r.querySelectorAll('input'), out = ${ctl(1)}.querySelector('output'); const seen = []; for (const v of ['0', '1.5', '0.1', '2.5', '1.5']) { lo.value = v; lo.dispatchEvent(new Event('input')); seen.push([out.textContent, r.getBoundingClientRect().width, hi.getBoundingClientRect().right]); } return seen; })()`);
  await until("(() => { const c = sagebrush.notebook.cells()[0].el.classList; return !c.contains('running') && !c.contains('queued'); })()");
  ok(new Set(steady.map((x) => x[0].length)).size > 1 && new Set(steady.map((x) => x[1])).size === 1 && new Set(steady.map((x) => x[2])).size === 1, "a range's track keeps its width while its readout's text changes length: " + JSON.stringify(steady));
  ok(crossed.lo === crossed.hi && crossed.hi === crossed.before, "a range slider's lower handle stops at the upper one: " + JSON.stringify(crossed));
  const shown = await ev(`(() => { const o = sagebrush.notebook.cells()[1].out; const img = o.querySelector('.interact img.media'); const v = [...o.querySelectorAll('.interact .valid')].map((x) => x.textContent); return { img: img ? img.src.startsWith('data:image/png;base64,') && img.style.width === '20px' : false, v }; })()`);
  ok(shown.img && JSON.stringify(shown.v) === JSON.stringify(["✗ nope", "✓"]), "an Image as a data: picture, Valid as its mark: " + JSON.stringify(shown));
  await until("!!sagebrush.notebook.cells()[1].out.querySelector('.interact .html .katex')", 30000);
  const mathy = await ev("(() => { const hs = [...sagebrush.notebook.cells()[1].out.querySelectorAll('.interact .html')]; return { math: hs[0].querySelectorAll('.katex').length, tex: hs[0].querySelector('.math')?.dataset.tex, bold: !!hs[0].querySelector('b'), plain: hs[1].querySelectorAll('.math').length, text: hs[1].textContent }; })()");
  ok(mathy.math === 1 && mathy.tex === "\\pi r^2" && mathy.bold && mathy.plain === 0 && mathy.text === "cost $5 and $6", "HTMLMath typesets its math (KaTeX) and keeps its HTML; HTML leaves dollars as text: " + JSON.stringify(mathy));
  // (hostile HTMLMath, the security review's row: no on* attribute anywhere, the quote-breaking "math" kept as its
  // tex text, math in <code> left as text, KaTeX's trust off: no link from \\href and no class from \\htmlClass)
  const hostile = await ev("(() => { const h = [...sagebrush.notebook.cells()[1].out.querySelectorAll('.interact .html')][2]; return { on: [...h.querySelectorAll('*')].some((e) => [...e.attributes].some((a) => /^on/i.test(a.name))), tex: h.querySelector('.math')?.dataset.tex, codeMath: h.querySelectorAll('code .math').length, code: h.querySelector('code')?.textContent, links: h.querySelectorAll('a').length, evil: h.querySelectorAll('.evil').length }; })()");
  ok(!hostile.on && hostile.tex === '" onmouseover="alert(1)' && hostile.codeMath === 0 && hostile.code === "$x$" && hostile.links === 0 && hostile.evil === 0, "hostile HTMLMath: no on* attribute, the first math's tex exactly as written, no math in <code>, no link and no .evil: " + JSON.stringify(hostile));
  // (MathJax's delimiters: \\$ is a dollar, also inside math; math may span lines; a pair split by <br> stays text)
  const delims = await ev("(() => { const hs = [...sagebrush.notebook.cells()[1].out.querySelectorAll('.interact .html')]; const tex = (h) => [...h.querySelectorAll('.math')].map((m) => m.dataset.tex); return { escaped: tex(hs[3]), escapedText: hs[3].textContent.startsWith('Pay $5 and compute'), lines: tex(hs[4]), split: tex(hs[5]), bold: hs[5].querySelector('b')?.textContent, pairs: tex(hs[6]) }; })()");
  ok(JSON.stringify(delims.escaped) === JSON.stringify(["x^2", "p \\$ q"]) && delims.escapedText && JSON.stringify(delims.lines) === JSON.stringify(["a +\nb", "c", "f"]) && JSON.stringify(delims.split) === JSON.stringify(["x", "y"]) && delims.bold === "$5" && JSON.stringify(delims.pairs) === JSON.stringify(["x\\\\", "y"]), "HTMLMath: an escaped dollar isn't a delimiter (\\\\$ is), math spans lines, a pair split by an element (<br>, <b>) is never joined: " + JSON.stringify(delims));
  // (the page's own events, as a person's: each sets the widget in Python)
  const idle = "(() => { const c = sagebrush.notebook.cells()[0].el.classList; return !c.contains('running') && !c.contains('queued'); })()";
  const act = async (js) => { await ev(`(async () => { ${js}; return true; })()`); await sleep(150); await until(idle); };
  const fire = (el, v, type = "change") => `{ const e = ${el}; e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event(${JSON.stringify(type)})); }`;
  await act(fire(`${ctl(0)}.querySelector('input')`, "3", "input"));
  await act(fire(`${ctl(2)}.querySelector('input')`, "2", "input"));
  await act(fire(`${ctl(3)}.querySelectorAll('input')[1]`, "3", "input"));
  await act(fire(`${ctl(4)}.querySelector('input')`, "50"));
  await act(`{ const s = ${ctl(5)}.querySelector('select'); for (const o of s.options) o.selected = o.text !== 'q'; s.dispatchEvent(new Event('change')); }`);
  await act(fire(`${ctl(6)}.querySelector('input')`, "green"));
  await act(fire(`${ctl(8)}.querySelector('textarea')`, "hello\nthere"));
  await act(`${ctl(9)}.querySelector('button').click()`);
  await act(`{ const r = ${ctl(10)}.querySelectorAll('input')[1]; r.checked = true; r.dispatchEvent(new Event('change')); }`);
  await act(fire(`${ctl(11)}.querySelector('select')`, "2"));
  await act(fire(`${ctl(12)}.querySelector('input')`, "2026-12-12"));
  await act(fire(`${ctl(13)}.querySelector('input')`, "10:30:15"));
  await act(fire(`${ctl(14)}.querySelector('input')`, "2026-12-12T10:30:00"));
  const key = (sel, k) => `{ const i = ${sel}; i.value = ${JSON.stringify(k[0])}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); }`;
  await act(key(`${ctl(15)}.querySelector('input')`, ["b"]));
  await act(key(`${ctl(15)}.querySelector('input')`, ["z"]));
  await act(key(`${ctl(16)}.querySelector('input')`, ["60"]));
  await act(`{ const i = ${ctl(17)}.querySelector('input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File(['abc'], 'a.txt', { type: 'text/plain' })); i.files = dt.files; i.dispatchEvent(new Event('change')); }`);
  await sleep(300);
  await until(idle);
  const playing = await ev(`(() => { const b = ${ctl(18)}.querySelector('button.play'); b.click(); const bars = getComputedStyle(b, '::before'); return { label: b.getAttribute('aria-label'), pause: b.classList.contains('pause'), text: b.textContent, barsH: parseFloat(bars.height), btnH: b.getBoundingClientRect().height }; })()`);
  ok(/^Pause /.test(playing.label) && playing.pause && playing.text === "" && playing.barsH > 0 && playing.barsH < playing.btnH, "while Play plays, its button says Pause and draws two bars smaller than the button: " + JSON.stringify(playing));
  await until(`${ctl(18)}.querySelector('output').textContent === '3' && ${ctl(18)}.querySelector('button.play').textContent === '▶' && !${ctl(18)}.querySelector('button.play').classList.contains('pause')`, 15000);
  await until(idle);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[2]); return true; })()");
  // (it also reruns by itself, once for each value Play took: the last of those runs may still be to come)
  await until(`/(^|\\n)3$/.test((${outs})[2].trim())`, 10000).catch(() => {});
  const got = (await ev(outs))[2].trim().split("\n");
  const expect = ["1000.0", "(1.5, 3.5)", "'hi'", "('b', 'd')", "10", "('p', 'r')", "'green'", "'hello\\nthere'", "True", "'two'", "'s3'",
    "datetime.date(2026, 12, 12)", "datetime.time(10, 30, 15)", "(10, True)", "['a', 'b']", "[1]", "b'abc'", "'a.txt'", "3"];
  const names = ["log", "fr", "ss", "sr", "bi (clipped)", "sm", "cb", "ta", "tb", "rb", "se", "dp", "tp", "dtp (aware)", "tg (z not allowed)", "ints (60 past max refused)", "up content", "up name", "pl"];
  names.forEach((nm, i) => ok(got[i] === expect[i], `${nm} set from the page: ${got[i]}`));
  const fixed = await ev(`(() => ({ bi: ${ctl(4)}.querySelector('input').value, ints: [...${ctl(16)}.querySelectorAll('.tag')].map((t) => t.firstChild.textContent).join(','), up: ${ctl(17)}.querySelector('button.upload').textContent }))()`);
  ok(fixed.bi === "10" && fixed.ints === "1" && fixed.up === "up (1)", "a value Python corrected is redrawn on the page: " + JSON.stringify(fixed));
  // ---- a Password's value is never kept (William, Dec 12 2026): not in the journal, nor in the text agents read
  await act(fire(`${ctl(7)}.querySelector('input')`, "s3cr3t-pw"));
  // (CPython (the fallback runtime): its kernel has no REPL into a cell's names, and its runs keep no interact records in
  // the journal at all; the property itself, that the password typed is kept nowhere, is checked on what it does keep)
  const quiet = (code) => `new Promise((res) => sagebrush.kernel.execute(${JSON.stringify(code)}, { mode: 'python', repl: true }, { start() {}, out() {}, display() {}, interact() {}, clear() {}, done: res, stopped: res, skipped: res }))`;
  if (MODE === "cpython") {
    await sleep(500);
    const anywhere = await ev("JSON.stringify(sagebrush.history.records('run')).includes('s3cr3t')");
    const readCp = await ev("sagebrush.notebook.outputText(sagebrush.notebook.cells()[0].out)");
    ok(!anywhere && !readCp.includes("s3cr3t") && readCp.includes("a password, not shown"), "CPython: the password typed is in no run record and not in the text agents read: " + JSON.stringify([anywhere, readCp.slice(0, 120)]));
  } else {
  const pwSeen = await ev(`new Promise((res) => { let o = ""; sagebrush.kernel.execute('print(pw.value)', { mode: 'python', repl: true }, { start() {}, out(t) { o += t; }, display() {}, interact() {}, clear() {}, done: () => res(o), stopped: () => res(o), skipped: () => res(o) }); })`);
  ok(pwSeen.trim() === "s3cr3t-pw", "Python has the password typed: " + JSON.stringify(pwSeen));
  const kept = await ev(`(() => { const rs = sagebrush.history.records('run').filter((r) => r.kind === 'interact'); return { n: rs.length, leak: JSON.stringify(rs).includes('s3cr3t'), pw: rs.filter((r) => Object.entries(r.unkept ?? {}).some(([k, v]) => v === 'password' && r.values[k] === '')).length, up: rs.filter((r) => Object.entries(r.unkept ?? {}).some(([k, v]) => v === 'upload' && r.values[k].length === 1 && r.values[k][0].content === '' && r.values[k][0].name === 'a.txt')).length, b64: JSON.stringify(rs).includes('YWJj') }; })()`);
  ok(kept.n > 1 && !kept.leak && !kept.b64 && kept.pw === 1 && kept.up >= 1, "the journal keeps the run, a password as \"\" and an upload without its bytes (YWJj, 'abc'), named in unkept: " + JSON.stringify(kept));
  const read = await ev("sagebrush.notebook.outputText(sagebrush.notebook.cells()[0].out)");
  ok(!read.includes("s3cr3t") && read.includes("a password, not shown") && !read.includes("YWJj"), "the text agents read doesn't have it: " + JSON.stringify(read.slice(0, 160)));
  await sleep(500);
  const warned = await ev("sagebrush.history.replayPlan(sagebrush.history.head()).warnings.filter((w) => /password|uploaded/.test(w))");
  ok(warned.length === 2, "a replay says a password and an upload's bytes aren't kept: " + JSON.stringify(warned));
  // (nor in the output hash the journal keeps: two passwords set from Python hash the same)
  await ev(quiet("pw.value = 'first-pw-1'"));
  await ev(quiet("pw.value = 'other-pw-22'"));
  await sleep(500);
  const hs = await ev("sagebrush.history.records('run').filter((r) => r.kind === 'code').slice(-2).map((r) => r.out)");
  ok(hs.length === 2 && hs[0] === hs[1], "a password set from Python isn't in the output hash: " + JSON.stringify(hs));
  }
  // (a control named __proto__ is a value like any other)
  const proto = await ev("(() => { const it = [...sagebrush.notebook.interacts.values()][0]; return Object.getPrototypeOf(it.values) === null && Object.getPrototypeOf(it.setters) === null && Object.getPrototypeOf(it.ctls) === null; })()");
  ok(proto, "an interact's values, setters and controls have no prototype");
  // ---- review round 1: Combobox's ensure_option, allowed float and color tags, list-box rows as given
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[3]); return true; })()");
  const c3 = (i) => `sagebrush.notebook.cells()[3].out.querySelectorAll('.interact .controls .ctl')[${i}]`;
  const idle3 = "(() => { const c = sagebrush.notebook.cells()[3].el.classList; return !c.contains('running') && !c.contains('queued'); })()";
  const act3 = async (js) => { await ev(`(async () => { ${js}; return true; })()`); await sleep(150); await until(idle3); };
  await act3(fire(`${c3(0)}.querySelector('input')`, "blue"));
  const refused = await ev(`${c3(0)}.querySelector('input').value`);
  await act3(fire(`${c3(0)}.querySelector('input')`, "green"));
  await act3(key(`${c3(1)}.querySelector('input')`, ["1"]));
  await act3(key(`${c3(2)}.querySelector('input')`, ["red"]));
  const sizes = await ev(`[${c3(3)}.querySelector('select').size, ${c3(4)}.querySelector('select').size]`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[4]); return true; })()");
  const got3 = (await ev(outs))[4].trim();
  ok(refused === "" && got3 === "'green' [1.0] ['red']", "Combobox with ensure_option refuses text not an option (the box shows its value again); an allowed float typed 1 and an allowed color typed are taken: " + JSON.stringify([refused, got3]));
  ok(JSON.stringify(sizes) === "[1,25]", "Select(rows=1) and SelectMultiple(rows=25) show those rows: " + JSON.stringify(sizes));
  // ---- a widget an @interact's function shows, drawn into its rerun's buffer, is kept and works
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[5]); return true; })()");
  const idle5 = "(() => { const c = sagebrush.notebook.cells()[5].el.classList; return !c.contains('running') && !c.contains('queued'); })()";
  const outer = "sagebrush.notebook.cells()[5].out.querySelector('.interact')";
  await ev(`(async () => { const nb = sagebrush.notebook; await nb.setInteract(${outer}.dataset.key, { k: 3 }); return true; })()`);
  await until(idle5);
  const nested = await ev(`(() => { const el = ${outer}.querySelector('.iout .interact'); return el ? { kept: sagebrush.notebook.interacts.has(el.dataset.key), text: ${outer}.querySelector('.iout').textContent } : null; })()`);
  ok(nested?.kept && /k 3 inner 2/.test(nested.text), "a widget shown by an @interact's rerun (drawn in its buffer) is kept: " + JSON.stringify(nested));
  // ---- another notebook loaded: this one's controls, and the values typed into them, are forgotten
  const had = await ev("sagebrush.notebook.interacts.size");
  // (a password control as a kernel draws it, and where it can be drawn off the page: a detached box (as a rerun's
  // buffer is), one that was drawn on the page and then taken off it, and an old cell's sink after the load)
  const spec = (id) => JSON.stringify({ id, name: "f", controls: [{ name: "p", kind: "text", value: "kept-pw-" + id, password: true }] });
  const offPage = await ev(`(() => { const nb = sagebrush.notebook; const n = nb.interacts.size; nb.output.interact(document.createElement("div"), ${spec(9001)}); return nb.interacts.size - n; })()`);
  ok(offPage === 0, "an interact drawn off the page isn't kept: " + offPage);
  await ev(`(() => { const nb = sagebrush.notebook; const box = nb.cells()[0].out; nb.output.interact(box, ${spec(9002)}); box.lastElementChild.remove(); globalThis.__oldSink = nb.output.sink(nb.cells()[0].out); globalThis.__oldPw = ${ctl(7)}.querySelector('input'); return 1; })()`);
  const taken = await ev("[...sagebrush.notebook.interacts.keys()].some((k) => k.endsWith(':9002'))");
  await ev(`(sagebrush.notebook.load({ mode: "python", cells: [{ id: "other", code: "1", outputs: [] }] }), 1)`);
  const left = await ev("sagebrush.notebook.interacts.size");
  ok(had > 0 && taken && left === 0, "loading another notebook forgets the controls of the one it replaces, those taken off the page too: " + JSON.stringify([had, taken, left]));
  await ev(`(globalThis.__oldSink.interact(${spec(9003)}), 1)`);
  const late = await ev("[...sagebrush.notebook.interacts.values()].map((it) => JSON.stringify(it.values)).join()");
  ok(!late.includes("kept-pw"), "a run of the replaced notebook that draws an interact after the load doesn't make it kept: " + JSON.stringify(late));
  // (a change to a control of the replaced notebook, as a queued change or an upload read finishing late would make,
  // sends nothing)
  const runsBefore = await ev("sagebrush.history.records('run').filter((r) => r.kind === 'interact').length");
  await ev(`(() => { ${fire("globalThis.__oldPw", "late-pw-value")}; return 1; })()`);
  await sleep(1000);
  const runsAfter = await ev("sagebrush.history.records('run').filter((r) => r.kind === 'interact').length");
  ok(runsAfter === runsBefore, "a forgotten control's change runs nothing: " + JSON.stringify([runsBefore, runsAfter]));
  // ---- review round 2
  const doc = (cells) => `{ mode: "python", autorun: "never", cells: ${JSON.stringify(cells)} }`;
  const idleAll = "sagebrush.notebook.cells().every((c) => !c.el.classList.contains('running') && !c.el.classList.contains('queued'))";
  // (a cell deleted, its password typed, then another notebook loaded: Z restores nothing into it)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "d0", code: "import ipywidgets as w\np2 = w.Password(description='p2')\np2", outputs: [] }, { id: "d1", code: "1", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  await ev(`(() => { ${fire("sagebrush.notebook.cells()[0].out.querySelector('.interact input')", "zz-secret")}; return 1; })()`);
  await until(idleAll);
  await ev("(sagebrush.notebook.cells()[0].el.querySelector('[data-a=\"del\"]').click(), 1)");
  await ev(`(sagebrush.notebook.load(${doc([{ id: "q0", code: "2", outputs: [] }])}), 1)`);
  await ev("(sagebrush.notebook.cells()[0].el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true })), 1)");
  const undone = await ev("({ cells: sagebrush.notebook.cells().length, typed: [...document.querySelectorAll('input')].some((i) => i.value === 'zz-secret') })");
  ok(undone.cells === 1 && !undone.typed, "Z in the next notebook doesn't restore a cell deleted from the one before: " + JSON.stringify(undone));
  // (an @interact showing a Password: its rerun replaces it, and the one it replaced is forgotten with its value)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "n0", code: "import ipywidgets as w\n@w.interact(k=(1, 3))\ndef h(k=1):\n    display(w.Password(description='np'))", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const outerN = "sagebrush.notebook.cells()[0].out.querySelector('.interact')";
  await ev(`(async () => { await sagebrush.notebook.setInteract(${outerN}.dataset.key, { k: 2 }); return true; })()`);
  await until(idleAll);
  await ev(`(() => { ${fire(`${outerN}.querySelector('.iout .interact input')`, "nested-pw")}; return 1; })()`);
  await until(idleAll);
  const typedIn = await ev("[...sagebrush.notebook.interacts.values()].some((it) => JSON.stringify(it.values).includes('nested-pw'))");
  await ev(`(async () => { await sagebrush.notebook.setInteract(${outerN}.dataset.key, { k: 3 }); return true; })()`);
  await until(idleAll);
  const superseded = await ev("[...sagebrush.notebook.interacts.values()].some((it) => JSON.stringify(it.values).includes('nested-pw'))");
  ok(typedIn && !superseded, "a rerun's output replacing a Password it showed forgets it, and what was typed: " + JSON.stringify([typedIn, superseded]));
  // (a control named __proto__: its password blanked and marked, so a replay says so)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "p0", code: "import ipywidgets as w\ndef f(__proto__=''):\n    print(len(__proto__))\nw.interact(f, __proto__=w.Password(description='pp'))", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  await ev(`(() => { ${fire("sagebrush.notebook.cells()[0].out.querySelector('.interact input')", "proto-pw")}; return 1; })()`);
  await until(idleAll);
  await sleep(500);
  const protoRec = await ev("(() => { const r = sagebrush.history.records('run').filter((r) => r.kind === 'interact').at(-1); return { own: !!r?.unkept && Object.hasOwn(r.unkept, '__proto__'), blank: r && Object.hasOwn(r.values, '__proto__') && r.values['__proto__'] === '', leak: JSON.stringify(r).includes('proto-pw'), out: sagebrush.notebook.cells()[0].out.textContent.includes('8') }; })()");
  ok(protoRec.own && protoRec.blank && !protoRec.leak && protoRec.out, "a Password named __proto__ reaches Python, is journaled blank and marked: " + JSON.stringify(protoRec));
  // (a run that ends while its notebook isn't shown: its widgets, moved into the cell when the notebook is shown again,
  // are kept and work; a password typed into one before the notebook was left isn't shown or sent again)
  const slow = [{ id: "s0", code: "import ipywidgets as w, time\npq = w.Password(description='pq')\nsq = w.IntSlider(1, description='sq')\ndisplay(w.VBox([pq, sq]))\ntime.sleep(3)\nsw = w.IntSlider(4, description='sw')\ndisplay(sw)\nsw.value = 6", outputs: [] }];
  await ev(`(sagebrush.notebook.load(${doc(slow)}), 1)`);
  await ev("(sagebrush.notebook.run(sagebrush.notebook.cells()[0]), 1)");
  await until("!!sagebrush.notebook.cells()[0].out.querySelector('.interact input[type=password]')", 60000);
  await ev(`(() => { ${fire("sagebrush.notebook.cells()[0].out.querySelector('.interact input[type=password]')", "left-pw")}; return 1; })()`);
  await ev(`(sagebrush.notebook.load(${doc([{ id: "o0", code: "3", outputs: [] }])}), 1)`);
  await ev(`(sagebrush.notebook.load(${doc(slow)}), 1)`);
  await until("sagebrush.notebook.cells()[0].out.querySelectorAll('.interact').length === 2", 60000);
  await until(idleAll);
  const back = await ev("(() => { const els = [...sagebrush.notebook.cells()[0].out.querySelectorAll('.interact')]; return { kept: els.every((el) => sagebrush.notebook.interacts.get(el.dataset.key)?.el === el), sw: els[1].querySelector('input[type=range]')?.value, pw: els[0].querySelector('input[type=password]').value, vals: JSON.stringify(sagebrush.notebook.interacts.get(els[0].dataset.key).values) }; })()");
  ok(back.kept && back.sw === "6" && back.pw === "" && !back.vals.includes("left-pw"), "widgets drawn while their notebook wasn't shown are kept when it is shown again, Python's update made meanwhile shown, a password typed before leaving gone: " + JSON.stringify(back));
  // (a cell deleted while it runs, then restored with Z: the widget it drew meanwhile works, both ways)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "z0", code: "import ipywidgets as w, time\ntime.sleep(2)\nsz = w.IntSlider(1, description='sz')\nimport builtins\nbuiltins.SZ = sz\nsz", outputs: [] }, { id: "z1", code: "4", outputs: [] }])}), 1)`);
  await ev("(sagebrush.notebook.run(sagebrush.notebook.cells()[0]), 1)");
  await until("sagebrush.notebook.cells()[0].el.classList.contains('running')");
  await ev("(sagebrush.notebook.cells()[0].el.querySelector('[data-a=del]').click(), 1)");
  await until("sagebrush.kernel.pending.size === 0", 60000);
  await ev("(sagebrush.notebook.cells()[0].el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true })), 1)");
  const restored = await ev("(() => { const el = sagebrush.notebook.cells()[0].out.querySelector('.interact'); return !!el && sagebrush.notebook.interacts.get(el.dataset.key)?.el === el; })()");
  await ev(quiet("SZ.value = 7"));
  const shownZ = await ev("sagebrush.notebook.cells()[0].out.querySelector('.interact input[type=range]')?.value");
  await ev(`(() => { ${fire("sagebrush.notebook.cells()[0].out.querySelector('.interact input[type=range]')", "9", "input")}; return 1; })()`);
  await until(idleAll);
  const pyZ = await ev(`new Promise((res) => { let o = ""; sagebrush.kernel.execute('print(SZ.value)', { mode: 'python', repl: true }, { start() {}, out(t) { o += t; }, display() {}, interact() {}, clear() {}, done: () => res(o.trim()), stopped: () => res(o.trim()), skipped: () => res(o.trim()) }); })`);
  ok(restored && shownZ === "7" && pyZ === "9", "a widget drawn by a cell deleted while it ran works once Z restores it (Python's update shown, the page's change sent): " + JSON.stringify([restored, shownZ, pyZ]));
  // (a change queued behind a rerun, its interact then forgotten: the change's promise settles)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "h0", code: "import ipywidgets as w, time\n@w.interact(k=(1, 5))\ndef hq(k=1):\n    time.sleep(1)\n    print(k)", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const settled = await ev(`(async () => { const nb = sagebrush.notebook; const key = nb.cells()[0].out.querySelector('.interact').dataset.key; nb.setInteract(key, { k: 2 }); await new Promise((r) => setTimeout(r, 200)); const p = nb.setInteract(key, { k: 3 }); nb.load(${doc([{ id: "h1", code: "5", outputs: [] }])}); return await Promise.race([p.then(() => "settled"), new Promise((r) => setTimeout(() => r("hung"), 15000))]); })()`);
  ok(settled === "settled", "a change queued behind a rerun settles when its interact is forgotten: " + settled);
  // (a ColorPicker: its color as text and a swatch opening Sagebrush's color picker (web/color-picker.ts); the color
  // follows the picker as it changes, a name typed is taken as typed, Esc puts back the color it opened with)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "cp", code: "import ipywidgets as w\ncpk = w.ColorPicker(value='blue', description='Pick a color')\ncpk", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const pyColor = () => ev(`new Promise((res) => { let o = ""; sagebrush.kernel.execute('print(cpk.value)', { mode: 'python', repl: true }, { start() {}, out(t) { o += t; }, display() {}, interact() {}, clear() {}, done: () => res(o.trim()), stopped: () => res(o), skipped: () => res(o) }); })`);
  const cpq = "sagebrush.notebook.cells()[0].out.querySelector('.interact .colorpick')";
  const drawnColor = await ev(`(() => { const b = ${cpq}; return { text: b.querySelector('input').value, swatch: getComputedStyle(b.querySelector('.swatch')).backgroundColor, label: b.querySelector('.swatch').getAttribute('aria-label') }; })()`);
  ok(drawnColor.text === "blue" && drawnColor.swatch === "rgb(0, 0, 255)" && /^Pick a color: blue\. Choose a color$/.test(drawnColor.label), "a ColorPicker shows its color as given (a CSS name too) and as a swatch: " + JSON.stringify(drawnColor));
  await ev(`(${cpq}.querySelector('.swatch').click(), 1)`);
  await until("!!document.querySelector('.sbcp[role=dialog]')");
  const parts = await ev("(() => { const p = document.querySelector('.sbcp'); return { sv: !!p.querySelector('.sbcp-sv[role=slider]'), hue: p.querySelector('.sbcp-hue')?.type, hex: p.querySelector('.sbcp-hexf input')?.value, rgb: [...p.querySelectorAll('.sbcp-n input')].map((i) => i.value).join(), swatches: p.querySelectorAll('.sbcp-sw .sbcp-s').length, focus: document.activeElement?.className }; })()");
  ok(parts.sv && parts.hue === "range" && parts.hex === "#0000ff" && parts.rgb === "0,0,255" && parts.swatches >= 32 && parts.focus === "sbcp-sv", "its swatch opens the picker: a square, a hue strip, hex and R, G, B, a palette, the square focused: " + JSON.stringify(parts));
  // (keys move the square's knob: Left lowers saturation, and the widget follows)
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
  await sleep(200); await until(idleAll);
  const darker = await pyColor();
  ok(darker === "#0000e6", "Shift+Down in the square: 10% darker, in Python at once: " + darker);
  await ev("(() => { const i = document.querySelector('.sbcp-hexf input'); i.focus(); i.value = '#123456'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); return 1; })()");
  await sleep(200); await until(idleAll);
  const typedHex = [await pyColor(), await ev(`${cpq}.querySelector('input').value`)];
  ok(typedHex[0] === "#123456" && typedHex[1] === "#123456", "a hex typed in the picker sets the widget: " + JSON.stringify(typedHex));
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(200); await until(idleAll);
  const reverted = [await pyColor(), await ev("!document.querySelector('.sbcp')"), await ev(`document.activeElement === ${cpq}.querySelector('.swatch')`)];
  ok(reverted[0] === "blue" && reverted[1] && reverted[2] && (await ev(`${cpq}.querySelector('input').value`)) === "blue", "Esc closes it, puts back the color it opened with as written (blue), and the focus on the swatch: " + JSON.stringify(reverted));
  // (the picker's keys are its own: none reaches the page; the square stops at black however far it is pushed; a word
  // that isn't a color, typed, changes nothing; a drag in the square sets the widget while it moves)
  await ev(`(${cpq}.querySelector('.swatch').click(), 1)`);
  await until("!!document.querySelector('.sbcp')");
  await sleep(300); await until(idleAll);
  const blue = await pyColor();
  await ev("(() => { const i = document.querySelector('.sbcp-hexf input'); i.focus(); i.value = 'notacolor'; i.dispatchEvent(new Event('input')); return 1; })()");
  await sleep(150); await until(idleAll);
  ok((await pyColor()) === blue, "a word that isn't a color, typed in the picker, changes nothing: " + blue);
  await ev("(() => { document.querySelector('.sbcp-sv').focus(); globalThis.__leak = 0; globalThis.__leakF = (e) => { if (e.target.closest?.('.sbcp')) __leak++; }; document.addEventListener('keydown', __leakF); return 1; })()");
  for (let k = 0; k < 12; k++) {
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
  }
  const pushed = await ev("(() => { document.removeEventListener('keydown', __leakF); const sv = document.querySelector('.sbcp-sv'); return { leak: __leak, text: sv.getAttribute('aria-valuetext'), now: sv.getAttribute('aria-valuenow'), top: document.querySelector('.sbcp-knob').style.top }; })()");
  ok(pushed.leak === 0 && /brightness 0%, #000000$/.test(pushed.text) && pushed.now === "0" && pushed.top === "100%", "the picker's keys reach nothing below it, and the square stops at black: " + JSON.stringify(pushed));
  await sleep(300); await until(idleAll);
  const before = await pyColor();
  const sq = await ev("(() => { const r = document.querySelector('.sbcp-sv').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: sq.x + sq.w * 0.5, y: sq.y + sq.h * 0.5, button: "left", buttons: 1, clickCount: 1 });
  await sleep(200); await until(idleAll);
  const atPress = await pyColor();
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: sq.x + sq.w - 1, y: sq.y + 1, button: "left", buttons: 1 });
  await sleep(200); await until(idleAll);
  const mid = await pyColor();
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sq.x + sq.w - 1, y: sq.y + 1, button: "left", buttons: 0, clickCount: 1 });
  ok(atPress !== before && mid !== atPress && /^#[0-9a-f]{6}$/.test(mid), "a press in the square sets the widget, and so does each move of the drag, before it is let go: " + JSON.stringify([before, atPress, mid]));
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(150); await until(idleAll);
  await ev(`(() => { const i = ${cpq}.querySelector('input'); i.value = 'tomato'; i.dispatchEvent(new Event('change')); return 1; })()`);
  await sleep(200); await until(idleAll);
  const named = [await pyColor(), await ev(`getComputedStyle(${cpq}.querySelector('.swatch')).backgroundColor`)];
  await ev(`(() => { const i = ${cpq}.querySelector('input'); i.value = 'not a color'; i.dispatchEvent(new Event('change')); return 1; })()`);
  await sleep(200); await until(idleAll);
  const notColor = [await pyColor(), await ev(`${cpq}.querySelector('input').value`)];
  ok(named[0] === "tomato" && named[1] === "rgb(255, 99, 71)" && notColor[0] === "tomato" && notColor[1] === "tomato", "a CSS name typed is the value, as in Jupyter; text that isn't a color is refused: " + JSON.stringify([named, notColor]));
  // (Sage's color_selector takes hex only: a color typed in any CSS form reaches it as #rrggbb)
  await ev(`(sagebrush.notebook.load(${JSON.stringify({ mode: "sage", autorun: "never", cells: [{ id: "cs", code: "@interact\ndef cf(c=color_selector('red')):\n    print(c)", outputs: [] }] })}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const sageForms = [];
  for (const typed of ["rgb(0, 128, 255)", "hsl(120, 100%, 25%)", "#ffff", "#00ff0080", "tomato"]) {
    await ev(`(() => { const i = sagebrush.notebook.cells()[0].out.querySelector('.interact .colorpick input'); i.value = ${JSON.stringify(typed)}; i.dispatchEvent(new Event('change')); return 1; })()`);
    await sleep(200); await until(idleAll);
    sageForms.push(await ev("sagebrush.notebook.cells()[0].out.querySelector('.interact .iout')?.textContent.trim() ?? ''"));
  }
  ok(sageForms.every((t) => /^RGB color \(/.test(t)) && !sageForms.some((t) => /Error/.test(t)) && /^RGB color \(0\.0, 0\.50/.test(sageForms[0]), "Sage's color_selector gets every typed CSS form as hex, a Color each time: " + JSON.stringify(sageForms));
  // (Codex round 2: a choice kept by a click outside is never mistaken for Esc, though it has the same channels as the
  // color it opened with (transparent and black); and a value Python corrects while the picker is open is the picker's
  // too, so what is shown and what Python holds agree, also after Esc)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "cq", code: "import ipywidgets as w\nct = w.ColorPicker(value='transparent', description='ct')\nco = w.ColorPicker(value='blue', description='co')\nco.observe(lambda ch: setattr(co, 'value', 'red') if ch['new'] == '#0000e6' else None, 'value')\nw.VBox([ct, co])", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const pyOf = (name) => ev(`new Promise((res) => { let o = ""; sagebrush.kernel.execute('print(${name}.value)', { mode: 'python', repl: true }, { start() {}, out(t) { o += t; }, display() {}, interact() {}, clear() {}, done: () => res(o.trim()), stopped: () => res(o), skipped: () => res(o) }); })`);
  const pickAt = (i) => `sagebrush.notebook.cells()[0].out.querySelectorAll('.interact .colorpick')[${i}]`;
  await ev(`(${pickAt(0)}.querySelector('.swatch').click(), 1)`);
  await until("!!document.querySelector('.sbcp')");
  await ev(`(() => { [...document.querySelectorAll('.sbcp-sw .sbcp-s')].find((b) => b.dataset.color === '#fab005').click(); [...document.querySelectorAll('.sbcp-sw .sbcp-s')].find((b) => b.dataset.color === '#000000').click(); return 1; })()`);
  await sleep(200); await until(idleAll);
  const away = await ev(`(() => { const r = sagebrush.notebook.cells()[0].el.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: away.x, y: away.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: away.x, y: away.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(300); await until(idleAll);
  const keptBlack = [await pyOf("ct"), await ev(`${pickAt(0)}.querySelector('input').value`), await ev("!document.querySelector('.sbcp')")];
  ok(keptBlack[0] === "#000000" && keptBlack[1] === "#000000" && keptBlack[2], "black chosen from transparent and kept by a click outside stays black (not mistaken for Esc): " + JSON.stringify(keptBlack));
  await ev(`(${pickAt(1)}.querySelector('.swatch').click(), 1)`);
  await until("!!document.querySelector('.sbcp')");
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
  await sleep(400); await until(idleAll);
  // (#0000e6, which the observer corrects to red: the control is redrawn with red, and the picker open for it closes)
  const corrected = [await pyOf("co"), await ev(`${pickAt(1)}.querySelector('input').value`), await ev("!document.querySelector('.sbcp')")];
  ok(corrected[0] === "red" && corrected[1] === "red" && corrected[2], "a value Python corrects while the picker is open is shown, and the picker closes with the old control: Python and the page agree: " + JSON.stringify(corrected));
  // (and when its output is cleared: the cell run again, the picker open for its old control closes, never left on a
  // control no longer shown, whose choices would reach nothing)
  await ev(`(${pickAt(0)}.querySelector('.swatch').click(), 1)`);
  await until("!!document.querySelector('.sbcp')");
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  ok(await ev("!document.querySelector('.sbcp')"), "the picker closes when the cell runs again and its output is cleared");
  // (a slider whose reader cell reruns as it moves: nothing below moves (the rerun's output is drawn in the place of
  // the one it replaces; every slider move used to drop it and put it back, the page below jumping up and down))
  await ev(`(sagebrush.notebook.load(${JSON.stringify({ mode: MODE, cells: [{ id: "j0", code: "import ipywidgets as w\nnj = w.IntSlider(value=5, min=0, max=20, description='nj')\nnj" }, { id: "j1", code: "print(f'nj = {nj.value}, squared = {nj.value ** 2}')\nprint('a second line, as a taller reader')" }, { id: "j2", type: "markdown", code: "## Below" }] })}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; for (const c of nb.cells()) if (c.type === 'code') await nb.run(c); return true; })()");
  await until(idleAll);
  await until("/squared = 25/.test(sagebrush.notebook.cells()[1].out.textContent)");
  ok(await ev("sagebrush.notebook.mode") === MODE, "the slider and reader run in " + MODE);
  // (the heading's place read after every change to the page, before it is painted)
  await ev(`(() => { const head = sagebrush.notebook.cells()[2].el; globalThis.__tops = []; globalThis.__jumpObs = new MutationObserver(() => __tops.push(head.getBoundingClientRect().top)); __jumpObs.observe(sagebrush.notebook.root, { childList: true, subtree: true, characterData: true, attributes: true }); __tops.push(head.getBoundingClientRect().top); return 1; })()`);
  for (const v of [6, 7, 8, 9]) {
    await ev(`(() => { ${fire("sagebrush.notebook.cells()[0].out.querySelector('.interact input[type=range]')", String(v), "input")}; return 1; })()`);
    await until(`/nj = ${v},/.test(sagebrush.notebook.cells()[1].out.textContent)`);
    await until(idleAll);
  }
  const tops = await ev("(() => { __jumpObs.disconnect(); return __tops; })()");
  ok(tops.length > 4 && Math.max(...tops) === Math.min(...tops), "moving a slider whose reader cell reruns moves nothing below it: " + JSON.stringify([...new Set(tops)]));
  // (its reader, rerun many times a second, keeps its prompt: Stop and the ring only once a run has lasted a second)
  await ev(`(() => { const el = sagebrush.notebook.cells()[1].el; globalThis.__flash = { running: 0, slow: 0, empty: 0, outs: 0 }; globalThis.__slowObs = new MutationObserver(() => { if (el.classList.contains('running')) __flash.running++; if (el.classList.contains('slow')) __flash.slow++; }); __slowObs.observe(el, { attributes: true, attributeFilter: ['class'] }); const out = sagebrush.notebook.cells()[1].out; globalThis.__emptyObs = new MutationObserver(() => { __flash.outs++; if (!out.childNodes.length) __flash.empty++; }); __emptyObs.observe(out, { childList: true }); return 1; })()`);
  for (const v of [10, 11, 12, 13]) {
    await ev(`(() => { ${fire("sagebrush.notebook.cells()[0].out.querySelector('.interact input[type=range]')", String(v), "input")}; return 1; })()`);
    await until(`/nj = ${v},/.test(sagebrush.notebook.cells()[1].out.textContent)`);
    await until(idleAll);
  }
  const flash = await ev("(__slowObs.disconnect(), __emptyObs.disconnect(), __flash)");
  // (and its old output stays until the new one replaces it in one step: the cell is never seen empty between)
  ok(flash.outs > 0 && flash.empty === 0, "a reader rerun by a slider's move is never seen empty: its old output is replaced in one step: " + JSON.stringify(flash));
  // (a slider's own ▶, as Play's: while it plays it says Pause and draws the two bars; pressed again, Play again)
  const sliderPlay = await ev(`(() => { const b = sagebrush.notebook.cells()[0].out.querySelector('.interact button.play'); b.click(); const on = { label: b.getAttribute('aria-label'), pause: b.classList.contains('pause'), text: b.textContent }; b.click(); return { on, off: { label: b.getAttribute('aria-label'), pause: b.classList.contains('pause'), text: b.textContent } }; })()`);
  await until(idleAll);
  ok(sliderPlay.on.label === "Pause nj" && sliderPlay.on.pause && sliderPlay.on.text === "" && sliderPlay.off.label === "Play nj" && !sliderPlay.off.pause && sliderPlay.off.text === "▶", "a slider's ▶ says Pause with the bars while it plays, and Play again when stopped: " + JSON.stringify(sliderPlay));
  const promptShown = await ev("getComputedStyle(sagebrush.notebook.cells()[1].el.querySelector('.n')).visibility");
  ok(flash.running > 0 && flash.slow === 0 && promptShown === "visible", "a reader rerun quickly keeps its prompt, never showing Stop: " + JSON.stringify([flash, promptShown]));
  await ev(`(sagebrush.notebook.load(${doc([{ id: "sl", code: "import time\ntime.sleep(1.6)\nprint('done')", outputs: [] }, { id: "sl2", code: "1", outputs: [] }])}), 1)`);
  // A hovered cell shows its button immediately, even before the slow-run timer.
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  for (const reactive of [true, false]) {
    await ev(`sagebrush.notebook.setReactive(${reactive}); 1`);
    await ev("(sagebrush.notebook.cells()[1].ta.focus(), 1)");
    await ev("(sagebrush.notebook.run(sagebrush.notebook.cells()[0]), 1)");
    await until("sagebrush.notebook.cells()[0].el.classList.contains('running')", 5000);
    const early = await ev("(() => { const el = sagebrush.notebook.cells()[0].el; return { slow: el.classList.contains('slow'), n: getComputedStyle(el.querySelector('.n')).visibility, runb: getComputedStyle(el.querySelector('.runb')).visibility }; })()");
    await until("sagebrush.notebook.cells()[0].el.classList.contains('slow')", 5000);
    const later = await ev(`(() => { const el = sagebrush.notebook.cells()[0].el; const b = el.querySelector('.runb'), n = el.querySelector('.n');
      return { runb: getComputedStyle(b).visibility, n: getComputedStyle(n).visibility, text: n.textContent, apart: b.getBoundingClientRect().right <= n.getBoundingClientRect().left }; })()`);
    await until(idleAll);
    const after = await ev("sagebrush.notebook.cells()[0].el.classList.contains('slow')");
    ok(!early.slow && early.n === "visible" && early.runb === "hidden" && later.runb === "visible" && !after &&
      (reactive ? later.n === "visible" && later.text === "[1]" && later.apart : later.n === "hidden"),
      "after one second Stop appears " + (reactive ? "beside the position" : "in place of the classic prompt") + " until the run ends: " + JSON.stringify([early, later, after]));
  }
  // (a blank cell run outside the reactive notebook clears its output and lets go of its height: no run follows to)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "bk", code: "", outputs: [{ output_type: "stream", name: "stdout", text: "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n" }] }])}), 1)`);
  const blank = await ev("(async () => { const c = sagebrush.notebook.cells()[0]; const before = c.el.getBoundingClientRect().height; await sagebrush.notebook.run(c); await new Promise((r) => requestAnimationFrame(() => r())); return { before, after: c.el.getBoundingClientRect().height, min: c.el.style.minHeight, out: c.out.textContent }; })()");
  ok(blank.out === "" && blank.min === "" && blank.after < blank.before / 2, "a blank cell run without reactivity clears its output and its height: " + JSON.stringify(blank));
  await ev("sagebrush.notebook.setReactive(true); 1");
  // (the range sliders with a person's mouse: the pointer moves the handle nearer to it, so handles on one value, or
  // a step apart, can each still be moved; a pair given high first is drawn low first)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "rg", code: "import ipywidgets as w\nr1 = w.IntRangeSlider(min=0, max=100, value=(50, 50), description='r1')\nr2 = w.IntRangeSlider(min=0, max=100, value=(60, 60), description='r2')\nr3 = w.IntRangeSlider(min=0, max=100, value=(99, 100), description='r3')\nr4 = w.SelectionRangeSlider(options=list('abcd'), index=(2, 1), description='r4')\nr5 = w.IntRangeSlider(min=0, max=100, value=(40, 40), description='r5')\nr6 = w.IntRangeSlider(min=0, max=100, value=(40, 40), description='r6')\nr7 = w.IntRangeSlider(min=0, max=100, value=(20, 80), description='r7')\nw.VBox([r1, r2, r3, r4, r5, r6, r7])", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const rangeEl = (i) => `sagebrush.notebook.cells()[0].out.querySelectorAll('.interact .range2')[${i}]`;
  // (the viewport x of value v on range i, and its row's middle)
  const xy = async (i, v) => ev(`(() => { const r = ${rangeEl(i)}; r.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect(), t = parseFloat(getComputedStyle(r).getPropertyValue('--thumb')); const lo = r.querySelector('input'); const f = (${v} - +lo.min) / (+lo.max - +lo.min); return { x: b.left + t / 2 + f * (b.width - t), y: b.top + b.height / 2 }; })()`);
  const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const drag = async (i, from, to) => {
    const a = await xy(i, from), b = await xy(i, to);
    await mouse("mouseMoved", a.x, a.y); await mouse("mousePressed", a.x, a.y);
    for (let k = 1; k <= 5; k++) await mouse("mouseMoved", a.x + (b.x - a.x) * k / 5, a.y);
    await mouse("mouseReleased", b.x, b.y);
    await sleep(150); await until(idleAll);
  };
  const handles = (i) => ev(`[...${rangeEl(i)}.querySelectorAll('input')].map((x) => +x.value)`);
  const reversed = await ev(`(() => { const r = ${rangeEl(3)}; const [lo, hi] = r.querySelectorAll('input'); return { lo: +lo.value, hi: +hi.value, fill: r.querySelector('.fill').getBoundingClientRect().width, shown: r.parentElement.querySelector('output').textContent }; })()`);
  ok(reversed.lo === 1 && reversed.hi === 2 && reversed.fill > 0 && reversed.shown === "b – c", "a selection range given high first is drawn low first: " + JSON.stringify(reversed));
  await ev(`(() => { const hi = ${rangeEl(3)}.querySelectorAll('input')[1]; hi.focus(); return 1; })()`);
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await sleep(150); await until(idleAll);
  await drag(0, 50, 20);
  await drag(1, 60, 80);
  await drag(2, 99, 60);
  const dragged = { r1: await handles(0), r2: await handles(1), r3: await handles(2), r4: await handles(3) };
  const pyRanges = await ev(`new Promise((res) => { let o = ""; sagebrush.kernel.execute('print(r1.value, r2.value, r3.value, r4.value, r4.index)', { mode: 'python', repl: true }, { start() {}, out(t) { o += t; }, display() {}, interact() {}, clear() {}, done: () => res(o.trim()), stopped: () => res(o), skipped: () => res(o) }); })`);
  ok(JSON.stringify(dragged) === JSON.stringify({ r1: [20, 50], r2: [60, 80], r3: [60, 100], r4: [1, 3] }) && pyRanges === "(20, 50) (60, 80) (60, 100) ('b', 'd') (1, 3)",
    "range handles on one value, or a step apart, each move with the mouse; ArrowRight moves a reversed pair's upper end: " + JSON.stringify([dragged, pyRanges]));
  // (off the shared knob's centre, within it: the drag's direction still picks the handle, either way; a press on the
  // track between two values moves the nearer handle there)
  const dragFrom = async (i, from, dx, to) => {
    const a = await xy(i, from), b = await xy(i, to);
    const x0 = a.x + dx;
    await mouse("mouseMoved", x0, a.y); await mouse("mousePressed", x0, a.y);
    for (let k = 1; k <= 5; k++) await mouse("mouseMoved", x0 + (b.x - x0) * k / 5, a.y);
    await mouse("mouseReleased", b.x, b.y);
    await sleep(150); await until(idleAll);
  };
  const tap = async (i, v) => { const a = await xy(i, v); await mouse("mouseMoved", a.x, a.y); await mouse("mousePressed", a.x, a.y); await mouse("mouseReleased", a.x, a.y); await sleep(150); await until(idleAll); };
  await dragFrom(4, 40, -5, 70);
  await dragFrom(5, 40, 5, 10);
  await tap(6, 30);
  const tapped1 = await handles(6);
  await tap(6, 70);
  const offCentre = { r5: await handles(4), r6: await handles(5), r7a: tapped1, r7: await handles(6) };
  ok(JSON.stringify(offCentre) === JSON.stringify({ r5: [40, 70], r6: [10, 40], r7a: [30, 80], r7: [30, 70] }),
    "pressed 5px off a shared knob's centre (left, then right), a drag the other way still moves a handle; a press between two values moves the nearer: " + JSON.stringify(offCentre));
  // (an end between two steps keeps its value, and its place, until it is moved itself, #14569; a vertical touch scroll
  // across a range changes nothing, a tap and a sideways touch drag do, #14598; a Label's description is shown, #13050;
  // a widget set from Python replaces its interact's output, #13300)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "ex", code: "import ipywidgets as w\nx1 = w.FloatRangeSlider(min=0, max=1, step=.1, value=(.23, .24), description='x1')\nx2 = w.IntRangeSlider(min=0, max=100, value=(20, 80), description='x2')\nx3 = w.Label('a <b> c', description='D')\nw.VBox([x1, x2, x3])" }, { id: "in", code: "t = w.IntSlider(2, 0, 10)\nf = w.interact(lambda x: print(x * x), x=t)" }, { id: "st", code: "t.value = 3" }])}), 1)`);
  for (const i of [0, 1, 2]) { await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${i}]).then(() => 1)`); await until(idleAll); }
  const drawnAt = async () => ev(`(() => { const r = ${rangeEl(0)}, b = r.getBoundingClientRect(), t = parseFloat(getComputedStyle(r).getPropertyValue('--thumb')); const [lo, hi] = [...r.querySelectorAll('input')].map((i) => (i.getBoundingClientRect().left - b.left) / (b.width - t) + +i.value); return { at: [+lo.toFixed(2), +hi.toFixed(2)], text: r.parentElement.querySelector('output').textContent }; })()`);
  const pyExact = () => ev(`new Promise((res) => { let o = ""; sagebrush.kernel.execute('print(x1.value, x2.value)', { mode: 'python', repl: true }, { start() {}, out(t) { o += t; }, display() {}, interact() {}, clear() {}, done: () => res(o.trim()), stopped: () => res(o), skipped: () => res(o) }); })`);
  const ex0 = await drawnAt();
  await ev(`(${rangeEl(0)}.querySelectorAll('input')[1].focus(), 1)`);
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await sleep(150); await until(idleAll);
  const ex1 = await drawnAt(), py1 = await pyExact();
  ok(JSON.stringify([ex0, ex1, py1]) === JSON.stringify([{ at: [0.23, 0.24], text: "0.23 – 0.24" }, { at: [0.23, 0.3], text: "0.23 – 0.3" }, "(0.23, 0.3) (20, 80)"]),
    "a range's ends between two steps are drawn where they are, and the end not moved keeps its value: " + JSON.stringify([ex0, ex1, py1]));
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const touch = async (from, dx, dy) => {
    const p = await xy(1, from), at = (k) => [{ x: p.x + dx * k / 8, y: p.y + dy * k / 8 }];
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let k = 1; (dx || dy) && k <= 8; k++) { await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(k) }); await sleep(16); }
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(200); await until(idleAll);
    return handles(1);
  };
  const scrolled = await touch(40, 0, -60), scrolledPy = await pyExact(), tapped = await touch(40, 0, 0);
  const draggedBy = (await xy(1, 60)).x - (await xy(1, 40)).x, dragged2 = await touch(40, draggedBy, 0);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  ok(JSON.stringify([scrolled, scrolledPy, tapped, dragged2]) === JSON.stringify([[20, 80], "(0.23, 0.3) (20, 80)", [40, 80], [60, 80]]),
    "a vertical touch scroll across a range changes nothing; a tap and a sideways drag move the nearer handle: " + JSON.stringify([scrolled, scrolledPy, tapped, dragged2]));
  const lab = await ev(`(() => { const o = sagebrush.notebook.cells()[0].out; return { label: [...o.querySelectorAll('label')].at(-1).textContent, text: o.querySelector('.html')?.textContent, b: !!o.querySelector('.html b') }; })()`);
  const again = await ev("sagebrush.notebook.cells()[1].out.querySelector('.iout').textContent.trim()");
  ok(lab.label === "D" && lab.text === "a <b> c" && !lab.b && again === "9", "a Label's description beside its text (as text); a widget set from Python replaces its interact's output: " + JSON.stringify([lab, again]));
  // (forced colors (Windows high contrast): the track and its fill are still drawn, in system colors)
  await send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  const forced = await ev(`(() => { const r = ${rangeEl(0)}; const t = getComputedStyle(r.querySelector('.track')), f = getComputedStyle(r.querySelector('.fill')), page = getComputedStyle(r.closest('.sbnb') ?? document.body); return { track: t.backgroundColor, fill: f.backgroundColor, page: page.backgroundColor, adjust: t.forcedColorAdjust }; })()`);
  await send("Emulation.setEmulatedMedia", { features: [] });
  ok(forced.adjust === "none" && forced.track !== forced.fill && forced.track !== "rgba(0, 0, 0, 0)" && forced.fill !== "rgba(0, 0, 0, 0)" && forced.track !== forced.page && forced.fill !== forced.page, "under forced colors a range's track and fill stay visible: " + JSON.stringify(forced));
  // (a rerun shows its figure and what it returns in its own area, in place of the first run's; one run inside another
  // interact's function gives the output back to that one's area; a key on a range's end between two steps moves it to the
  // step it is drawn from, also at the track's end)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "fg", code: "import ipywidgets as w\nimport matplotlib.pyplot as plt\nfrom IPython.display import HTML\nt = w.IntSlider(2, 0, 10)\ndef pic(x):\n    plt.plot([0, x])\n    return HTML('<b>v%d</b>' % x)\nf = w.interact(pic, x=t)" }, { id: "fs", code: "t.value = 3" }, { id: "ne", code: "def g(y):\n    print('before')\n    t.value = y\n    print('after', y)\nw.interact(g, y=(4, 6))\nx4 = w.FloatRangeSlider(min=0, max=1, step=.1, value=(.27, .97))\nx4" }, { id: "rd", code: "0" }])}), 1)`);
  for (const i of [0, 1]) { await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${i}]).then(() => 1)`); await until(idleAll); }
  const areaOf = (i) => ev(`(() => { const o = sagebrush.notebook.cells()[${i}].out, a = o.querySelector('.iout'); return { b: a?.querySelector('b')?.textContent ?? null, figures: a ? a.querySelectorAll('svg, img').length : 0, text: a?.innerText.trim(), outside: [...o.childNodes].filter((n) => !n.classList?.contains('interact')).map((n) => n.textContent).join('').trim() }; })()`);
  const fig = await areaOf(0), setter = await ev("sagebrush.notebook.cells()[1].out.childNodes.length");
  ok(fig.b === "v3" && fig.figures === 1 && setter === 0, "a widget set from Python redraws its interact's figure and returned value in its area: " + JSON.stringify([fig, setter]));
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[2]).then(() => 1)"); await until(idleAll);
  const inner1 = await areaOf(0), outer1 = await areaOf(2);
  ok(inner1.b === "v5" && outer1.text === "before\nafter 5" && outer1.outside === "", "an interact run inside another's function: each one's output in its own area: " + JSON.stringify([inner1, outer1]));
  // (a cell's own figure, half made when it sets the widget, stays the cell's)
  await ev(`(sagebrush.notebook.setInput(sagebrush.notebook.cells()[1], ${JSON.stringify("plt.plot([1, 2])\nt.value = 7\nplt.title('mine')\nNone")}), sagebrush.notebook.run(sagebrush.notebook.cells()[1]).then(() => 1))`); await until(idleAll);
  const amid = await ev("(() => { const [a, b] = sagebrush.notebook.cells().map((c) => c.out); const n = (e) => e.querySelectorAll('svg, img').length; return [a.querySelector('.iout b')?.textContent, n(a.querySelector('.iout')), n(b), /mine/.test(b.innerHTML), /mine/.test(a.innerHTML)]; })()");
  ok(JSON.stringify(amid) === JSON.stringify(["v7", 1, 1, true, false]), "a widget set while a cell's figure is half made: the interact shows its own, the cell keeps its: " + JSON.stringify(amid));
  const endAfter = [];
  for (const [end, k] of [[1, "ArrowRight"], [0, "ArrowRight"]]) {
    await ev(`(sagebrush.notebook.cells()[2].out.querySelectorAll('.range2 input')[${end}].focus(), 1)`);
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: k, windowsVirtualKeyCode: 39 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: 39 });
    await sleep(150); await until(idleAll);
    endAfter.push(await ev("sagebrush.notebook.cells()[2].out.querySelector('.range2').parentElement.querySelector('output').textContent"));
  }
  ok(JSON.stringify(endAfter) === JSON.stringify(["0.27 – 1", "0.3 – 1"]), "a key moves a range's end from between two steps to the next one, the track's end too: " + JSON.stringify(endAfter));
  // (in this run's own runtime, MODE: a slider moved while a button's callback is about to set it isn't undone by that
  // redraw; a disabled control can't be used, by the person or the keyboard, until Python lets it go; an interact's
  // figures are its own, those a cell has open that cell's)
  const mdoc = (codes) => `{ mode: "${MODE}", autorun: "never", cells: ${JSON.stringify(codes.map((code, i) => ({ id: "md" + i, code })))} }`;
  const mrun = async (i) => { await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${i}]).then(() => 1)`); await until(idleAll, 60000); };
  await ev(`(sagebrush.notebook.load(${mdoc([
    "import time, ipywidgets as w\na = w.IntSlider(5, 0, 10)\nseen = []\na.observe(lambda c: seen.append(c['new']), names='value')\nreset = w.Button(description='Reset')\ndef zero(b):\n    time.sleep(.7)\n    a.value = 0\nreset.on_click(zero)\nw.HBox([a, reset])",
    "print(a.value, seen)",
    "n = []\noff = [w.IntSlider(2, disabled=True), w.Button(description='no', disabled=True), w.ToggleButton(description='t', disabled=True), w.Dropdown(options=['a', 'b'], disabled=True), w.IntRangeSlider(disabled=True), w.Text('q', disabled=True), w.Textarea('long', disabled=True), w.TagsInput(value=['a'], disabled=True)]\noff[1].on_click(lambda b: n.append(1))\nw.VBox(off)",
    "for x in off: x.disabled = False",
    "print(n, off[2].value)",
    "import matplotlib.pyplot as plt\nk = w.IntSlider(2, 0, 10)\ndef draw(x):\n    plt.plot([0, x])\nw.interact(draw, x=k)",
    "plt.plot([1, 2])\nk.value = 7\nplt.title('mine')\nprint('drawn')",
    "c = w.Dropdown(options=['US', 'FR'])\ncity = w.Dropdown(options=['NY', 'LA', 'SF'])\ndef cities(_):\n    time.sleep(.7)\n    city.options = ['Paris', 'Lyon', 'Nice']\nc.observe(cities, names='value')\nw.HBox([c, city])",
    "print(city.value)",
    "unit = w.Dropdown(options=['g', 'kg'])\nsize = w.Dropdown(options=[('small', 1), ('large', 2)])\ndef sizes(_):\n    time.sleep(.7)\n    size.options = [('small', 10), ('large', 20)]\nunit.observe(sizes, names='value')\nw.HBox([unit, size])",
    "print(size.value)",
  ])}), 1)`);
  await mrun(0);
  const slide = (v) => ev(`(() => { const i = sagebrush.notebook.cells()[0].out.querySelector('.interact input'); i.value = '${v}'; i.dispatchEvent(new Event('input')); return 1; })()`);
  await ev("([...sagebrush.notebook.cells()[0].out.querySelectorAll('.interact button')].find((b) => b.textContent === 'Reset').click(), 1)");
  // (within the time a rerun has before its output is shown: after it, a move stops the run it supersedes)
  await sleep(30); await slide(7); await sleep(200); await until(idleAll, 60000);
  await mrun(1);
  const newest = await ev("[sagebrush.notebook.cells()[0].out.querySelector('.interact input').value, sagebrush.notebook.cells()[1].out.textContent.trim()]");
  ok(JSON.stringify(newest) === JSON.stringify(["7", "7 [0, 7]"]), "a slider moved while a slow Reset's callback runs stays where it was put: " + JSON.stringify(newest));
  await mrun(2);
  const offs = "[...sagebrush.notebook.cells()[2].out.querySelectorAll('.interact .controls :is(input, select, button, textarea)')]";
  const dis = await ev(`(() => { const all = ${offs}; all.filter((e) => e.tagName === 'BUTTON').forEach((b) => b.click()); return [all.length, all.filter((e) => e.disabled).length, all.filter((e) => { e.focus(); return document.activeElement === e; }).length]; })()`);
  await sleep(200); await until(idleAll, 60000);
  await mrun(4);
  const offSaid = await ev("sagebrush.notebook.cells()[4].out.textContent.trim()");
  await mrun(3);
  const on = await ev(`(() => { const all = ${offs}; const r = all.filter((e) => e.disabled || e.closest('[inert]')).length; all.filter((e) => e.tagName === 'BUTTON').forEach((b) => b.click()); return r; })()`);
  await sleep(200); await until(idleAll, 60000);
  await mrun(4);
  const onSaid = await ev("sagebrush.notebook.cells()[4].out.textContent.trim()");
  ok(dis[0] >= 7 && dis[1] === dis[0] && dis[2] === 0 && offSaid === "[] False" && on === 0 && onSaid === "[1] True", "disabled controls take no click and no focus until Python sets disabled=False: " + JSON.stringify([dis, offSaid, on, onSaid]));
  const readable = await ev("[...sagebrush.notebook.cells()[2].out.querySelectorAll('.interact textarea')].map((t) => !!t.closest('[inert]'))");
  ok(JSON.stringify(readable) === "[false]", "a disabled text area is not inert: its text scrolls and can be selected: " + JSON.stringify(readable));
  {
    await mrun(7);
    const pick = (i, k) => ev(`(() => { const s = sagebrush.notebook.cells()[7].out.querySelectorAll('.interact select')[${i}]; s.selectedIndex = ${k}; s.dispatchEvent(new Event('change')); return 1; })()`);
    await pick(0, 1); await sleep(30); await pick(1, 2); await sleep(200); await until(idleAll, 60000);
    await mrun(8);
    const city = await ev("[sagebrush.notebook.cells()[7].out.querySelectorAll('.interact select')[1].selectedOptions[0]?.text, sagebrush.notebook.cells()[8].out.textContent.trim()]");
    // (the same labels with other values: still other options)
    await mrun(9);
    const size = (k, i) => ev(`(() => { const s = sagebrush.notebook.cells()[9].out.querySelectorAll('.interact select')[${i}]; s.selectedIndex = ${k}; s.dispatchEvent(new Event('change')); return 1; })()`);
    await size(1, 0); await sleep(30); await size(1, 1); await sleep(200); await until(idleAll, 60000);
    await mrun(10);
    const same = await ev("[sagebrush.notebook.cells()[9].out.querySelectorAll('.interact select')[1].selectedIndex, sagebrush.notebook.cells()[10].out.textContent.trim()]");
    ok(JSON.stringify(same) === JSON.stringify([0, "10"]), "…nor for the one of the same label: " + JSON.stringify(same));
    ok(JSON.stringify(city) === JSON.stringify(["Paris", "Paris"]), "a choice made as Python replaces the options isn't taken for another option of the new ones: " + JSON.stringify(city));
  }
  await mrun(5); await mrun(6);
  const figs = await ev("(() => { const [a, b] = [5, 6].map((i) => sagebrush.notebook.cells()[i].out); const n = (e) => e.querySelectorAll('svg, img').length; return [n(a.querySelector('.iout')), n(b), /drawn/.test(b.textContent) && !/Error/.test(b.textContent)]; })()");
  ok(JSON.stringify(figs) === JSON.stringify([1, 1, true]), "an interact redrawn amid a cell's plot draws its own figure, the cell keeps its: " + JSON.stringify(figs));
  // (boxes: an HBox's controls in a row, a VBox's in a column, a GridBox's in its grid, nested as given; a GridBox's
  // columns only in their plain forms)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "bx", code: "import ipywidgets as w\nfruit = w.Dropdown(options=['apple', 'banana'], description='fruit')\nsize = w.RadioButtons(options=['small', 'large'], description='size')\nspeed = w.ToggleButtons(options=['slow', 'fast'], description='speed')\ncity = w.Select(options=['Paris', 'Lima'], rows=2, description='city')\ng = [w.ToggleButton(description=str(i)) for i in range(6)]\nbad = w.GridBox([w.Checkbox(description='q')], layout=w.Layout(grid_template_columns='url(x) 1fr'))\nw.VBox([w.HBox([fruit, size, speed, city]), w.VBox([w.IntSlider(description='a'), w.IntSlider(description='b')]), w.GridBox(g, layout=w.Layout(grid_template_columns='repeat(3, 100px)')), bad])", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  const laid = await ev(`(() => { const f = sagebrush.notebook.cells()[0].out.querySelector('.interact .controls'); const box = (sel) => [...f.querySelectorAll(sel)]; const pos = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }; const outer = f.firstElementChild; const h = box('.box-h')[0], v = box('.box-v'), g = box('.box-grid'); return { outer: outer?.className, h: h ? [...h.children].map(pos) : null, v: v[1] ? [...v[1].children].map((c) => pos(c.querySelector('input'))) : null, grid: g[0] ? [...g[0].children].map(pos) : null, cols: g[0]?.style.gridTemplateColumns, badCols: g[1]?.style.gridTemplateColumns }; })()`);
  const row = laid.h && laid.h.length === 4 && laid.h.every((p, i) => p[1] === laid.h[0][1] && (i === 0 || p[0] > laid.h[i - 1][0]));
  const col = laid.v && laid.v.length === 2 && laid.v[1][1] > laid.v[0][1] && laid.v[1][0] === laid.v[0][0];
  const grid = laid.grid && laid.grid.length === 6 && laid.grid[1][1] === laid.grid[0][1] && laid.grid[2][1] === laid.grid[0][1] && laid.grid[3][1] > laid.grid[0][1] && laid.grid[3][0] === laid.grid[0][0] && laid.grid[1][0] - laid.grid[0][0] === 110;
  ok(laid.outer === "box box-v" && row && col && grid && laid.cols === "repeat(3, 100px)" && laid.badCols === "", "HBox in a row, VBox in a column, GridBox as its columns say (repeat(3, 100px)), nested; a column spec not plain is dropped: " + JSON.stringify(laid));
  // (destroy: the cells, and what was typed into their controls, are gone)
  await ev(`(sagebrush.notebook.load(${doc([{ id: "x0", code: "import ipywidgets as w\npx = w.Password(description='px')\npx", outputs: [] }])}), 1)`);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[0]); return true; })()");
  await until(idleAll);
  await ev(`(() => { const i = sagebrush.notebook.cells()[0].out.querySelector('.interact input'); i.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); ${fire("i", "destroy-pw")}; return 1; })()`);
  await until(idleAll);
  const activeBefore = await ev("!!sagebrush.notebook.active");
  await ev("(sagebrush.notebook.destroy(), 1)");
  const gone = await ev("({ cells: sagebrush.notebook.cells().length, interacts: sagebrush.notebook.interacts.size, active: !!sagebrush.notebook.active })");
  ok(activeBefore && gone.cells === 0 && gone.interacts === 0 && gone.active === false, "destroy() leaves no cells, no interacts and no active cell: " + JSON.stringify([activeBefore, gone]));
} finally {
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
