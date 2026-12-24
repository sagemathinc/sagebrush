// ci: web-browser/notebook order=30
// ipywidgets' widgets on their own, on the full page in headless Chromium: a
// widget (or a VBox of them) that is a cell's value is drawn as controls;
// moving one sets its .value, calls its observers and Button.on_click
// handlers, and reruns interactive_output's function; a widget changed from
// Python (a progress bar in a loop, a slider's value and bounds) is redrawn
// where it is shown; an HTML widget is drawn sanitized.  Serve web/dist first:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-widgets.mjs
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
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
const outs = "sagebrush.notebook.cells().map((c) => c.out.textContent)";
const MODE = process.env.SB_MODE === "cpython" ? "cpython" : "python";
const CELLS = [
  "from ipywidgets import IntSlider, Button, VBox, Dropdown, interactive_output\nn = IntSlider(5, 1, 10, description='n')\nn",
  "clicks = []\nb = Button(description='Go')\nb.on_click(lambda w: (clicks.append(1), print('clicked', len(clicks))))\nd = Dropdown(options=['a', 'b'], description='d')\nseen = []\nd.observe(lambda ch: seen.append(ch['new']), names='value')\nout = interactive_output(lambda n, d: print('f', n, d), {'n': n, 'd': d})\nVBox([n, d, b])",
  "print(n.value, d.value, len(clicks), seen)",
  "IntSlider(1, 10)",
  // (a widget changed from Python: its control redrawn where it is shown, as the cell runs)
  "from ipywidgets import IntProgress, HTML\np = IntProgress(0, 0, 10, description='P', bar_style='info')\np",
  "for i in range(1, 6):\n    p.value = i",
  "n.value = 3\nn.max = 20",
  "HTML('<b>bold</b><script>window.__pwned = 1</script>')",
  // (a button's callback drawing a progress bar and setting it, its output still held before it is shown)
  "from ipywidgets import Button\ncb = Button(description='Make')\ndef mk(_):\n    a = IntProgress()\n    display(a)\n    a.value = 25\n    print(a.value)\ncb.on_click(mk)\ncb",
];
try {
  await send("Page.navigate", { url: MODE === "cpython" ? base + "?fallback-runtimes&reactive=0" : base });
  await until("window.sagebrush && document.querySelector('#status').textContent.startsWith('ready')");
  await ev(`(() => { sagebrush.notebook.replace({ mode: "${MODE}", cells: ${JSON.stringify(CELLS.map((code, i) => ({ id: "w" + i, code })))} }); return true; })()`);
  await sleep(500);
  await ev("(async () => { const nb = sagebrush.notebook; for (const c of nb.cells().slice(0, 2)) await nb.run(c); return true; })()");
  const c0 = await ev("(() => { const o = sagebrush.notebook.cells()[0].out; return { sliders: o.querySelectorAll('.interact input[type=range]').length, label: o.querySelector('.interact label')?.textContent, text: o.textContent }; })()");
  ok(c0.sliders === 1 && c0.label === "n" && !/IntSlider\(value/.test(c0.text), "a widget as a cell's value is a slider, not its repr: " + JSON.stringify(c0));
  const c1 = await ev("(() => { const o = sagebrush.notebook.cells()[1].out; return { range: o.querySelectorAll('input[type=range]').length, select: o.querySelectorAll('select').length, button: o.querySelector('.interact button:not(.play)')?.textContent, text: o.querySelector('.iout')?.textContent }; })()");
  ok(c1.range === 1 && c1.select === 1 && c1.button === "Go" && c1.text.trim() === "f 5 a", "a VBox of a slider, a dropdown and a button, with interactive_output's first output: " + JSON.stringify(c1));
  const key1 = "(() => { const o = sagebrush.notebook.cells()[1].out; return o.querySelector('.interact').dataset.key; })()";
  const after = await ev(`(async () => { const nb = sagebrush.notebook; const box = await nb.setInteract(${key1}, { _w0: 8 }); return box.textContent; })()`);
  ok(after.trim() === "f 8 a", "moving the slider reruns the function: " + after.trim());
  const after2 = await ev(`(async () => { const nb = sagebrush.notebook; const box = await nb.setInteract(${key1}, { _w1: 1 }); return box.textContent; })()`);
  ok(after2.trim() === "f 8 b", "choosing in the dropdown too: " + after2.trim());
  await ev("(() => { sagebrush.notebook.cells()[1].out.querySelector('.interact button:not(.play)').click(); return true; })()");
  await until("/clicked 1/.test(sagebrush.notebook.cells()[1].out.querySelector('.iout').textContent)", 10000);
  ok(true, "a click calls on_click's handler");
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[2]); return true; })()");
  const c2 = (await ev(outs))[2].trim();
  ok(c2 === "8 b 1 ['b']", "the values are the widgets', and observe saw the change: " + c2);
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[3]); return true; })()");
  const c3 = await ev("(() => { const i = sagebrush.notebook.cells()[3].out.querySelector('input[type=range]'); return i ? [i.min, i.max, i.value] : null; })()");
  ok(JSON.stringify(c3) === '["10","100","10"]', "IntSlider(1, 10) is value 1, min 10: clipped to 10, as ipywidgets: " + JSON.stringify(c3));
  // ---- widgets changed from Python (lib/ipywidgets _push; the page's updateInteract)
  await ev("(async () => { const nb = sagebrush.notebook; for (const c of nb.cells().slice(4, 6)) await nb.run(c); return true; })()");
  const bar = await ev("(() => { const b = sagebrush.notebook.cells()[4].out.querySelector('.interact .progress'); return b ? { now: b.getAttribute('aria-valuenow'), width: b.querySelector('.fill').style.width, info: b.classList.contains('info') } : null; })()");
  ok(bar?.now === "5" && parseFloat(bar?.width) === 50 && bar?.info === true, "a progress bar set from Python in a later cell's loop is redrawn where it is shown: " + JSON.stringify(bar));
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[6]); return true; })()");
  const moved = await ev("(() => { const i = sagebrush.notebook.cells()[0].out.querySelector('input[type=range]'); return i ? [i.value, i.max] : null; })()");
  ok(JSON.stringify(moved) === '["3","20"]', "a slider's value and max set from Python move its drawn control: " + JSON.stringify(moved));
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[7]); return true; })()");
  const html = await ev("(() => { const d = sagebrush.notebook.cells()[7].out.querySelector('.interact .html'); return d ? { b: d.querySelector('b')?.textContent ?? null, script: !!d.querySelector('script'), pwned: window.__pwned === 1 } : null; })()");
  ok(html?.b === "bold" && html.script === false && html.pwned === false, "an HTML widget is drawn as HTML, sanitized (no script): " + JSON.stringify(html));
  // (an update reaches a control not yet shown: a callback's output is held until it is swapped in)
  await ev("(async () => { const nb = sagebrush.notebook; await nb.run(nb.cells()[8]); return true; })()");
  await ev("(() => { sagebrush.notebook.cells()[8].out.querySelector('.interact button:not(.play)').click(); return true; })()");
  await until("!!sagebrush.notebook.cells()[8].out.querySelector('.iout .progress')", 15000);
  await sleep(300);
  const made = await ev("(() => { const o = sagebrush.notebook.cells()[8].out.querySelector('.iout'); const b = o.querySelector('.progress'); return { now: b?.getAttribute('aria-valuenow'), text: o.textContent }; })()");
  ok(made.now === "25" && /25/.test(made.text), "a callback's own progress bar, set while its output is held, shows its value: " + JSON.stringify(made));
  // (a progress bar is shown only: a move of another control in its group never takes its value from the page)
  const pv = await ev("(async () => { const nb = sagebrush.notebook; const o = nb.cells()[4].out; return o.querySelector('.interact').dataset.key; })()");
  ok(typeof pv === "string", "the progress bar's interact is registered");
  if (MODE === "cpython") {
    // IPython 9.12.0, ipywidgets 8.1.8. Check the rendered outputs across moves, including
    // what is *outside* the interact. Stop, automatic reader reruns and redraw limits are notebook contracts.
    const J = JSON.stringify;
    const run = async (...codes) => ev(`(async () => {
      const nb = sagebrush.notebook;
      nb.load({ mode: "cpython", cells: ${J(codes.map((code, i) => ({ id: "cw" + i, code })))} });
      for (const c of nb.cells()) await nb.run(c);
      return nb.cells().map(c => c.out.textContent.trim());
    })()`);
    const cell = "sagebrush.notebook.cells()[0].out";
    const move = (n) => ev(`(async () => {
      await sagebrush.notebook.setInteract(${cell}.querySelector('.interact').dataset.key, { n: ${n} });
      return ${cell}.textContent;
    })()`);
    await ev("sagebrush.notebook.setReactive(false); 1");
    const [kw] = await run(`display({'text/html':'<b>raw</b>'}, raw=True)
display('ok', include=['text/plain'])
handle = display('hi', display_id=True)
print(type(handle).__name__, bool(handle.display_id))`);
    ok(kw.replace(/\s/g, "") === "raw'ok''hi'DisplayHandleTrue" && await ev(`${cell}.querySelector('b')?.textContent === 'raw'`), "CPython 2: raw HTML, include and display handle: " + kw);
    const [optional] = await run(`from IPython.display import display, HTML, clear_output, Image
class Row(dict):
    __getattr__ = dict.__getitem__
class B:
    _ipython_display_ = None
    def __repr__(self): return 'B'
class C(B):
    def _ipython_display_(self): raise NotImplementedError()
display(B(), C())
Row(x=1)`);
    ok(optional.replace(/\s/g, "") === "BB{'x':1}", "CPython 3: optional display hooks fall back to plain text: " + optional);
    const [ordered, cleared] = await run("print('before',end='')\ndisplay(HTML('<b>middle</b>'))\nprint('after')", "print('gone',end='')\nclear_output()\nprint('kept')");
    ok(ordered === "beforemiddleafter" && cleared === "kept", "CPython 4: partial text ordered across display and clear: " + J([ordered, cleared]));
    const [plain] = await run("class A:\n    def __repr__(self): return 'A'\n    def _repr_json_(self): return {'x':float('nan')}\ndisplay(A())\nA()");
    ok(plain.replace(/\s/g, "") === "AA", "CPython 11: nonfinite JSON keeps both plain outputs: " + plain);
    const [keep, replace] = await run("display('keep')\nclear_output(wait=True)", "display('old')\nclear_output(wait=True)\nprint('new',end='')");
    ok(keep === "'keep'" && replace === "new", "CPython 12: wait keeps output until replacement: " + J([keep, replace]));
    await run(`import base64
class M:
    def _repr_mimebundle_(self, include, exclude):
        return {'text/html':'<b>bundle</b>'} if include is None and exclude is None else {}
display(M())
Image(data=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), format='png', width=20)`);
    const rich = await ev(`[${cell}.querySelector('b')?.textContent, ${cell}.querySelector('img')?.width]`);
    ok(J(rich) === '["bundle",20]', "CPython 10: bundle arguments and image width: " + J(rich));
    await run("import ipywidgets as w\n@w.interact(n=(1,10))\ndef sq(n=3): return n*n\nw.ColorPicker(value='#00ff00')");
    const result = () => ev(`${cell}.querySelector('.iout')?.textContent.trim()`);
    const nine = await result();
    await move(7);
    const fortyNine = await result(), color = await ev(`${cell}.querySelector('.colorpick input[type=text]')?.value`);
    ok(nine === "9" && fortyNine === "49" && color === "#00ff00", "CPython 1: interact return and ColorPicker: " + J([nine, fortyNine, color]));
    // ipywidgets 8.1.8: callbacks see the values at their place in the page's event order.
    const duringSleep = async (setup, read, actions) => {
      const codes = [setup, "import time\nprint('busy', flush=True)\ntime.sleep(1.5)", read];
      await ev(`(async () => {
        const nb = sagebrush.notebook;
        nb.load({ mode: "cpython", cells: ${J(codes.map((code, i) => ({ id: "q" + i, code })))} });
        await nb.run(nb.cells()[0]);
        void nb.run(nb.cells()[1]);
      })()`);
      await until("sagebrush.notebook.cells()[1].out.textContent.includes('busy') && sagebrush.notebook.cells()[1].el.classList.contains('running')");
      await actions();
      await until("[...sagebrush.notebook.interacts.values()].every(it => !it.busy)");
      return ev(`(async () => {
        const nb = sagebrush.notebook, reader = nb.cells()[2];
        await nb.run(reader);
        return reader.out.textContent.trim();
      })()`);
    };
    const inputs = (values) => ev(`(() => {
      const slider = ${cell}.querySelector('input[type=range]');
      for (const value of ${J(values)}) { slider.value = value; slider.dispatchEvent(new Event('input')); }
    })()`);
    const record = "clicks, moves = [], []\nb = w.Button()\nb.on_click(lambda _: clicks.append(1))\ns = w.IntSlider()\ns.observe(lambda c: moves.append(c['new']), names='value')\ndisplay(b, s)";
    const click = () => ev(`${cell}.querySelector('.interact button:not(.play)').click()`);
    const [clicks, moves] = (await duringSleep(record, "print(clicks)\nprint(moves)", async () => {
      await click();
      await click();
      await inputs([4, 7]);
    })).split("\n");
    ok(clicks === "[1, 1]", "CPython: both clicks queued during sleep: " + clicks);
    ok(moves === "[4, 7]", "CPython: both slider moves queued during sleep, in order: " + moves);
    const burst = await duringSleep(record, "print(moves)", () => inputs([4, 5, 6, 7]));
    ok(burst === "[4, 7]", "CPython: a busy slider keeps the first and last move: " + burst);
    const repeated = await duringSleep(record, "print(moves)", () => inputs([4, 4]));
    ok(repeated === "[4]", "CPython: repeating the value fires one observer: " + repeated);
    const add = "s = w.IntSlider(value=0)\nbutton = w.Button(description='Add')\nsaved = []\nbutton.on_click(lambda _: saved.append(s.value))\ndisplay(s, button)";
    const right = async (index = 0) => {
      await ev(`${cell}.querySelectorAll('input[type=range]')[${index}].focus()`);
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    };
    const saved = await duringSleep(add, "print(saved, s.value)", async () => {
      await right(); await sleep(275); await right(); await sleep(275); await click();
    });
    ok(saved === "[2] 2", "CPython: Right, Right, Add saves the visible value: " + saved);
    const mixed = await duringSleep(add, "print(saved, s.value)", async () => {
      await click(); await right(); await click();
    });
    ok(mixed === "[0, 1] 1", "CPython: Add, Right, Add sees both values: " + mixed);
    // A queued change belongs to its source. Earlier callbacks can change its siblings.
    const sliders = () => ev(`[...${cell}.querySelectorAll('input[type=range]')].map(s => +s.value).join(' ')`);
    for (const kind of ["link", "dlink"]) {
      const linked = await duringSleep(`s, t = w.IntSlider(), w.IntSlider()
binding = w.${kind}((s, 'value'), (t, 'value'))
display(w.HBox([s, t]))`, "print(s.value, t.value)", async () => {
        await right(); await right();
      });
      const page = await sliders();
      ok(linked === "2 2" && page === linked, `CPython: Right twice with ${kind}: ${linked}, page ${page}`);
    }
    const reset = `s = w.IntSlider(value=5)
reset, add = w.Button(description='Reset'), w.Button(description='Add')
saved, seen = [], []
s.observe(lambda c: seen.append(c['new']), names='value')
reset.on_click(lambda _: setattr(s, 'value', 0))
add.on_click(lambda _: saved.append(s.value))
display(w.HBox([s, reset, add]))`;
    const resetAdd = await duringSleep(reset, "print(saved, s.value)", async () => {
      await click();
      await ev(`${cell}.querySelectorAll('.interact button:not(.play)')[1].click()`);
    });
    ok(resetAdd === "[0] 0" && await sliders() === "0", "CPython: Add reads the reset slider: " + resetAdd);
    const movedAfterReset = await duringSleep(reset, "print(seen, s.value)", async () => {
      await click(); await inputs([7]);
    });
    const resetPage = await sliders();
    ok(movedAfterReset === "[0, 7] 7" && resetPage === "7", `CPython: move after Reset: ${movedAfterReset}, page ${resetPage}`);
    const round = `s = w.IntSlider()
seen = []
s.observe(lambda c: seen.append(c['new']), names='value')
s.observe(lambda c: setattr(s, 'value', c['new'] // 2 * 2), names='value')
display(s)`;
    for (const [last, expected] of [[8, "[5, 4, 8] 8"], [9, "[5, 4, 9, 8] 8"]]) {
      const rounded = await duringSleep(round, "print(seen, s.value)", () => inputs([5, last]));
      const page = await sliders();
      ok(rounded === expected && page === "8", `CPython: 5 then ${last} with rounding: ${rounded}, page ${page}`);
    }
    // A function can mix live widgets with abbreviations. Each argument keeps its last value.
    const args = await duringSleep(`s, t = w.IntSlider(), w.IntSlider()
binding = w.link((s, 'value'), (t, 'value'))
seen = []
@w.interact(a=s, b=t, n=(0, 10), m=(0, 10))
def record_args(a, b, n, m):
    seen.append((a, b, n, m))`, "print(seen[-1])", () => ev(`(async () => {
      const nb = sagebrush.notebook, key = ${cell}.querySelector('.interact').dataset.key;
      await Promise.all([nb.setInteract(key, { a: 7 }), nb.setInteract(key, { n: 8 }), nb.setInteract(key, { m: 9 })]);
    })()`));
    ok(args === "(7, 7, 8, 9)", "CPython: interact keeps linked widgets and abbreviated arguments: " + args);
    // A partial update passes the arguments in the interact's declared order, as the first run does.
    const order = await duringSleep(`s, t = w.IntSlider(), w.IntSlider()
orders = []
@w.interact(a=s, n=(0, 10), b=t)
def record_order(**kw):
    orders.append(list(kw))`, "print(orders)", () => ev(`(async () => {
      const nb = sagebrush.notebook, key = ${cell}.querySelector('.interact').dataset.key;
      await nb.setInteract(key, { b: 1 }); await nb.setInteract(key, { n: 3 });
    })()`));
    const declared = "['a', 'n', 'b']";
    ok(order === `[${declared}, ${declared}, ${declared}]`, "CPython: **kwargs keep the declared order after partial updates: " + order);
    const pair = "a, b = w.IntSlider(), w.IntSlider()\nseen = []\na.observe(lambda c: seen.append(('A', a.value)), names='value')\nb.observe(lambda c: seen.append(('B', b.value)), names='value')";
    const interleaved = await duringSleep(pair + "\ndisplay(w.HBox([a, b]))", "print(seen)", async () => {
      await right(); await right(1); await right();
    });
    ok(interleaved === "[('A', 1), ('B', 1), ('A', 2)]", "CPython: A, B, A in one box stays in order: " + interleaved);
    const switched = await duringSleep(pair + "\ndisplay(a, b)", "print(seen)", async () => {
      await right(); await right(1); await right(); await right(); await right(1);
    });
    ok(switched === "[('A', 1), ('B', 1), ('A', 2), ('A', 3), ('B', 2)]", "CPython: switching back to a busy slider starts a new burst: " + switched);
    await run("@w.interact(n=(1,10))\ndef partial(n=3): print(n,end='!')");
    const partial = await move(7);
    const [initial] = await run("@w.interact(n=(1,10))\ndef outer(n=3):\n    print(n,end='!')\n    display(w.IntSlider())\n    print('after',n)");
    const nested = await move(7);
    ok(partial.endsWith("7!") && !partial.includes("3!") && /3!.*after 3/s.test(initial) && /7!.*after 7/s.test(nested) && !/3!|after 3/.test(nested) && await ev(`${cell}.querySelectorAll('.iout .interact').length === 1`), "CPython 8: nested displays and partial lines replaced: " + J(nested));
    await run("import matplotlib.pyplot as plt\n@w.interact(n=(1,10))\ndef chart(n=1):\n    plt.plot([0,1],[0,n])");
    const image = () => ev(`${cell}.querySelector('.iout img')?.src`);
    const first = await image();
    await move(3);
    const second = await image();
    ok(first && second && first !== second && await ev(`${cell}.querySelectorAll('img').length === 1`), "CPython 9: one updated plot in the interact");
    const [, notice] = await run("box = w.Textarea(value='old')\nbox", "box.value = 'x'*300000\nprint(len(box.value))");
    ok(/256 KiB/.test(notice) && /300000/.test(notice) && await ev(`${cell}.querySelector('textarea')?.value === 'old'`), "CPython 13: oversized redraw retains old view: " + notice);
    await run("history=[]\n@w.interact(n=(1,10))\ndef spin(n=1):\n    history.append(n)\n    print(n)\n    while n == 2: pass", "print(history)");
    await ev(`(() => { const nb = sagebrush.notebook, key = ${cell}.querySelector('.interact').dataset.key;
      window.spinDone = nb.setInteract(key, { n: 2 }); return 1; })()`);
    await until(`${cell}.querySelector('.iout').textContent.trim() === '2'`);
    const stopped = await ev(`(async () => {
      const nb = sagebrush.notebook, key = ${cell}.querySelector('.interact').dataset.key;
      const queued = nb.setInteract(key, { n: 3 });
      nb.interrupt();
      await Promise.all([spinDone, queued]);
      await nb.run(nb.cells()[1]);
      return nb.cells()[1].out.textContent.trim();
    })()`);
    ok(stopped === "[1, 2]" && /KeyboardInterrupt/.test(await result()), "CPython 5: Stop cancels the pending move: " + stopped);
    await ev("sagebrush.notebook.setReactive(true); 1");
    await run("import ipywidgets as w\na=w.IntSlider(1)\nb=w.IntSlider(2)\na.observe(lambda c: print(a.value),names='value')\ndisplay(a,b)", "print(a.value)", "print(b.value)");
    const unchanged = await ev(`(async () => {
      const nb = sagebrush.notebook, reader = nb.cells()[1];
      const before = reader.out.firstChild;
      await nb.setInteract(nb.cells()[0].out.querySelectorAll('.interact')[1].dataset.key, { _w0: 8 });
      for (let i = 0; i < 100 && nb.cells()[2].out.textContent.trim() !== "8"; i++) await new Promise(r => setTimeout(r, 50));
      return [!!before && reader.out.firstChild === before, reader.out.textContent.trim(), nb.cells()[2].out.textContent.trim()];
    })()`);
    ok(J(unchanged) === '[true,"1","8"]', "CPython 7: moving b reruns only its reader: " + J(unchanged));
    // (a handler's import of a package not loaded yet loads it, as a cell's does)
    const clicked = await (async () => {
      await run("import ipywidgets as w, importlib\nb = w.Button(description='go')\ndef go(_):\n    print(importlib.import_module('mp' + 'math').__name__, 'loaded')\nb.on_click(go)\nb");
      await ev(`(${cell}.querySelector('.interact button:not(.play)').click(), 1)`);
      await until(`/loaded|Error/.test(${cell}.textContent)`, 60000);
      return ev(`${cell}.querySelector(".iout").textContent.trim()`);
    })();
    ok(clicked === "mpmath loaded", "CPython: a button's handler imports a package not loaded yet: " + clicked.slice(-200));
    // (sys.exit() in a handler ends the handler, never the runtime)
    await run("import ipywidgets as w, sys\nkept = 41\nb = w.Button(description='go')\nb.on_click(lambda _: sys.exit(3))\nb", "0");
    await ev(`(${cell}.querySelector('.interact button:not(.play)').click(), 1)`);
    await until(`/SystemExit/.test(${cell}.textContent)`, 20000).catch(() => {});
    await ev("(async () => { const nb = sagebrush.notebook, c = nb.cells()[1]; window.__exit = nb.cells()[0].out.textContent; nb.setInput(c, 'print(kept + 1)'); await nb.run(c); return true; })()");
    const alive = await ev(`[/SystemExit: 3/.test(window.__exit), sagebrush.notebook.cells()[1].out.textContent.trim()]`);
    ok(J(alive) === '[true,"42"]', "CPython: sys.exit() in a handler is an error there, and the runtime keeps its variables: " + J(alive));
    // ipywidgets 8.1.8 values. Put a's reader last so its new output also tells us when
    // to check that an unchanged b kept its original output node.
    const readers = async (label, setup, expected, { interact = false, initialB = 2 } = {}) => {
      const initial = await run("import ipywidgets as w\na=w.IntSlider(1)\nb=w.IntSlider(2)\nc=w.IntSlider(3)\n" +
        setup + (interact ? "" : "\ndisplay(a,b,c)"), "print(b.value)", "print(c.value)", "print(a.value)");
      const after = await ev(`(async () => {
        const nb = sagebrush.notebook, [owner, b, c, a] = nb.cells();
        const readers = [a, b, c], old = readers.map(r => r.out.firstChild);
        await nb.setInteract(owner.out.querySelector('.interact').dataset.key, ${interact ? "{ n: 7 }" : "{ _w0: 7 }"});
        for (let i = 0; i < 100 && a.out.textContent.trim() !== "7"; i++) await new Promise(r => setTimeout(r, 50));
        return readers.map((r, i) => [r.out.textContent.trim(), r.out.firstChild !== old[i]]);
      })()`);
      const before = [initial[3], initial[1], initial[2]];
      ok(J(before) === J(["1", String(initialB), "3"]) && J(after) === J(expected.map((v, i) => [String(v), String(v) !== before[i]])),
        "CPython readers " + label + ": " + J({ before, after }));
    };
    const twice = "a.observe(lambda change: setattr(b, 'value', 2*change['new']), names='value')";
    const next = "b.observe(lambda change: setattr(c, 'value', change['new']+1), names='value')";
    await readers("observer", twice, [7, 14, 3]);
    await readers("observer chain", twice + "\n" + next, [7, 14, 15]);
    await readers("same value", "a.observe(lambda change: setattr(b, 'value', b.value), names='value')", [7, 2, 3]);
    await readers("restored value", "a.observe(lambda change: (setattr(b, 'value', 5), setattr(b, 'value', 2)), names='value')", [7, 2, 3]);
    await readers("selection", "b=w.Dropdown(options=[2,14])\na.observe(lambda change: setattr(b, 'index', 1), names='value')", [7, 14, 3]);
    await readers("interact chain", next + "\n@w.interact(n=a)\ndef update(n): b.value = 2*n", [7, 14, 15], { interact: true });
    for (const kind of ["link", "dlink", "jslink"]) {
      await readers(kind, `binding = w.${kind}((a, 'value'), (b, 'value'))`, [7, 7, 3], { initialB: kind === "jslink" ? 2 : 1 });
    }
  }
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
