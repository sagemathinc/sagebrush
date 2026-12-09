// ci: web-browser/remote-preview order=10 env=REMOTE_PREVIEW_PART=1
// ci: web-browser/remote-preview order=11 env=REMOTE_PREVIEW_PART=2
// Remote compute's preview in the notebook page (web/notebook/remote-ui.js,
// sagebrush-remote.js), end to end in headless Chromium: the picker only
// with ?remote=1, the Connect sheet, a cell run by a person's Run (approved,
// sent through the simulated gateway, executed in a second interpreter), a
// run without a gesture refused, variables apart from the browser's own
// interpreter, Restart, and back to "This browser".  It serves web/dist
// itself (web/serve.py on a port of the system's choice):
//   bun web/build.ts && node web/test-remote-preview.mjs      (CHROME=... for another browser binary;
//   SHOTS=dir saves screenshots of the Connect sheet and of a cell run on the GPU kernel there;
//   REMOTE_PREVIEW_PART=1 runs scenarios 1-9 only, =2 scenarios 10-16 only, as CI's two shards do)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "./test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const part = process.env.REMOTE_PREVIEW_PART ?? "all";
if (!["1", "2", "all"].includes(part)) throw new Error(`bad REMOTE_PREVIEW_PART ${JSON.stringify(part)}`);
const profile = mkdtempSync(join(tmpdir(), "sb-remote-preview-"));
let server = null, chrome = null, ws = null, ev = null; // (ev here: the failure-state dump below uses it)
try {
  const serve = startServe(() => (server = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] })));
  const port = await serve.port;
  const base = `http://127.0.0.1:${port}/`;
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  const cdpPort = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  const paused = []; // (Fetch.requestPaused events: a request held until the test continues it)
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    else if (m.method === "Fetch.requestPaused") paused.push(m.params);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result?.value;
  };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
  const goto = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until("!!(window.sagebrush && window.sagebrush.notebook) && /ready/.test(document.querySelector('#status').textContent)", 60000); };
  const status = () => ev("document.querySelector('#status').textContent");
  const pick = (v) => ev(`(() => { const p = document.querySelector('#kernelpick'); p.value = ${JSON.stringify(v)}; p.dispatchEvent(new Event('change')); return true; })()`);
  // (a wait on the status line: a timeout says what the status was)
  const untilStatus = async (expr, ms) => { try { return await until(expr, ms); } catch (e) { throw new Error(`${e.message} (status ${JSON.stringify(await status())})`); } };
  const out = (i) => ev(`sagebrush.notebook.cells()[${i}].el.querySelector('.out')?.textContent ?? ''`);
  const setCode = (i, code) => ev(`(() => { const nb = sagebrush.notebook, c = nb.cells()[${i}]; nb.setInput(c, ${JSON.stringify(code)}); return true; })()`);
  // (a person's Run: the cell's own Run button, whose handler captures their consent)
  const clickRun = (i) => ev(`(() => { sagebrush.notebook.cells()[${i}].runb.click(); return true; })()`);
  const idle = (i) => until(`(() => { const el = sagebrush.notebook.cells()[${i}].el; return !el.classList.contains('running') && !el.classList.contains('queued'); })()`);
  // (a person's Run of new code, waited for: its output, once it has a fresh one (each code prints a marker))
  let mark = 0;
  const runCode = async (i, code) => {
    const m = `@@${++mark}@@`;
    await setCode(i, `print(${JSON.stringify(m)})\n${code}`);
    await clickRun(i);
    await until(`(sagebrush.notebook.cells()[${i}].el.querySelector('.out')?.textContent ?? '').includes(${JSON.stringify(m)})`, 120000);
    await idle(i);
    return (await out(i)).replace(m, "").trim();
  };
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    const r = await send("Page.captureScreenshot", { format: "png" });
    if (r?.data) writeFileSync(join(process.env.SHOTS, name), Buffer.from(r.data, "base64"));
  };
  await send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
  await send("Page.enable");
  await send("Runtime.enable");

  if (part !== "2") {
  // 1. without ?remote=1: no picker
  await goto(base);
  ok(await ev("document.querySelector('#kernelpick').hidden === true"), "without ?remote=1 the picker is hidden");

  // 2. with it: the picker; File > New gives a fresh notebook
  await goto(base + "?remote=1");
  ok(await ev("document.querySelector('#kernelpick').hidden === false && document.querySelector('#kernelpick').value === 'local'"), "with ?remote=1 the picker shows, on This browser");
  // (a code cell of its own, at the end of the notebook the page opened)
  // (two: L defines a name in the browser's interpreter; C is run on each kernel. In the reactive notebook a
  // cell's new code forgets the names its old code defined, so the name lives in a cell of its own.)
  const L = await ev("(() => { const nb = sagebrush.notebook; nb.addCell('', null, false, 'code'); return nb.cells().length - 1; })()");
  const C = await ev("(() => { const nb = sagebrush.notebook; nb.addCell('', null, false, 'code'); return nb.cells().length - 1; })()");
  ok(Number.isInteger(L) && C === L + 1 && (await ev(`sagebrush.notebook.cells()[${C}].type === 'code'`)), `two code cells to run (${L}, ${C})`);
  await runCode(L, "secret = 'local only'");

  // 2b. the module's load held (the first GPU choice imports sagebrush-remote.js): This browser is chosen meanwhile;
  // when the load finishes, nothing is shown or connected (astra P1D-A1)
  await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-remote.js*", requestStage: "Request" }] });
  await pick("gpu");
  for (let i = 0; i < 100 && !paused.length; i++) await sleep(50);
  ok(paused.length === 1, "the module's load is held");
  await pick("local");
  await send("Fetch.continueRequest", { requestId: paused[0].requestId });
  await send("Fetch.disable");
  await sleep(800);
  ok(await ev("!document.querySelector('#remotedlg') && document.querySelector('#kernelpick').value === 'local' && !/Remote compute/.test(document.querySelector('#status').textContent)"),
    "the load finishing after This browser was chosen shows no sheet and connects nothing");

  // 3. GPU: the Connect sheet
  await ev("(() => { const p = document.querySelector('#kernelpick'); p.value = 'gpu'; p.dispatchEvent(new Event('change')); return true; })()");
  await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
  const sheet = await ev("document.querySelector('#remotedlg').textContent");
  ok(/simulated/.test(sheet) && /nothing is billed/i.test(sheet) && /Proposed spending cap/.test(sheet) && /confirm the cap on CoCalc's page/.test(sheet), "the Connect sheet: simulated, unbilled, the proposed cap and its note");
  ok(await ev("document.activeElement !== document.querySelector('#remoteallow')"), "focus isn't on Connect (Enter doesn't connect)");
  // (Cancel: back to This browser)
  await ev("document.querySelector('#remotecancel').click(); true");
  await until("!document.querySelector('#remotedlg') && document.querySelector('#kernelpick').value === 'local'");
  ok(true, "Cancel closes the sheet and stays on This browser");
  await ev("(() => { const p = document.querySelector('#kernelpick'); p.value = 'gpu'; p.dispatchEvent(new Event('change')); return true; })()");
  await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
  await shot("remote-connect-sheet.png");
  await ev("document.querySelector('#remoteallow').click(); true");
  await untilStatus("/Remote compute \\(preview, simulated[^)]*\\) · ready/.test(document.querySelector('#status').textContent)");
  ok(true, `connected: ${await status()}`);

  // 4. a person's Run: approved, sent, executed
  const o0 = await runCode(C, "x = 6 * 7\nprint('on the GPU kernel')\nx");
  await ev(`(() => { sagebrush.notebook.cells()[${C}].el.scrollIntoView({ block: "center" }); return true; })()`);
  await shot("remote-gpu-run.png");
  ok(/on the GPU kernel/.test(o0) && /42/.test(o0), `a Run runs the cell on the GPU kernel (${JSON.stringify(o0.slice(0, 80))})`);
  // (the gateway's own record: one run, delivered, with this cell's code)
  // (variables are the remote kernel's: the browser's own interpreter's aren't there)
  const o4 = await runCode(C, "print('secret' in globals())");
  ok(/False/.test(o4), `the GPU kernel's variables are its own: the browser interpreter's 'secret' isn't there (${JSON.stringify(o4.slice(0, 80))})`);

  // 5. a run without a person's Run gesture isn't approved: never sent
  await setCode(C, "print('sneaky')");
  const before = await out(C);
  await ev(`(async () => { await sagebrush.notebook.run(sagebrush.notebook.cells()[${C}]); return true; })()`);
  await sleep(500);
  const o5 = await out(C);
  await shot("remote-not-approved.png");
  ok(!/sneaky/.test(o5), `a run without the person's Run is not sent (output ${JSON.stringify(o5.slice(0, 80))}, was ${JSON.stringify(before.slice(0, 40))})`);

  // 6. Restart: the remote kernel's variables are gone
  const oy = await runCode(C, "y = 1\nprint('y' in globals())");
  ok(/True/.test(oy), `y is set on the GPU kernel (${JSON.stringify(oy.slice(0, 80))})`);
  await ev("document.querySelector('#restart').click(); true");
  await untilStatus("/Remote compute \\(preview, simulated[^)]*\\) · ready/.test(document.querySelector('#status').textContent)");
  await sleep(300);
  const o6 = await runCode(C, "print('y' in globals())");
  ok(/False/.test(o6), `after Restart the GPU kernel's variables are gone (${JSON.stringify(o6.slice(0, 80))})`);

  // 6b. a remote kernel's markup is isolated (OUT-ISO phase 2 for host kernels, issue #3539): HTML, Markdown and SVG
  //     from the remote kernel are drawn by the renderer shell in an opaque frame (sandbox "allow-scripts" exactly),
  //     never in this page's DOM, which holds the person's keys; JavaScript output never runs; order is kept, and the
  //     saved notebook keeps each output's bundle
  {
    await ev("delete window.__pwned; true");
    const py = [
      "from IPython.display import HTML, Markdown, SVG, display",
      "display(HTML('<b id=\"hostb\">bold</b><img src=x onerror=\"window.__pwned=1\">'))",
      "display(Markdown('**md** <img src=x onerror=\"window.__pwned=2\">'))",
      "display(SVG('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\" onload=\"window.__pwned=3\"><circle cx=\"10\" cy=\"10\" r=\"8\"/></svg>'))",
      "class B:\n    def __init__(s, d): s.d = d\n    def _repr_mimebundle_(s, include=None, exclude=None): return s.d",
      "display(B({'application/javascript': 'window.__pwned=4', 'text/plain': 'js'}))",
      "print('after them')",
    ].join("\n");
    const o = await runCode(C, py);
    await ev(`(() => { sagebrush.notebook.cells()[${C}].el.scrollIntoView({ block: "center" }); return true; })()`);
    const box = `sagebrush.notebook.cells()[${C}].el.querySelector('.out')`;
    await until(`[...${box}.querySelectorAll('sb-host-output')].every((e) => e.querySelector('iframe'))`, 20000);
    const r = await ev(`(() => { const b = ${box}; const hosts = [...b.querySelectorAll('sb-host-output')];
      return { hosts: hosts.length, kinds: hosts.map((e) => e.sbOutputs?.[0]?.kind),
        sandboxes: hosts.map((e) => e.querySelector('iframe')?.getAttribute('sandbox')),
        sameOrigin: hosts.some((e) => { try { return !!e.querySelector('iframe').contentDocument; } catch { return false; } }),
        inline: b.querySelectorAll('.html-out, .md-out, figure svg').length, hostb: !!document.getElementById('hostb'),
        order: [...b.children].map((e) => e.tagName === 'SB-HOST-OUTPUT' ? 'host' : e.textContent.includes('after them') ? 'after' : 'other').filter((x) => x !== 'other') }; })()`);
    ok(r.hosts === 3 && JSON.stringify(r.kinds) === '["html","html","svg"]', `the remote kernel's HTML, Markdown and SVG are each an isolated output (${JSON.stringify(r.kinds)})`);
    ok(r.sandboxes.every((x) => x === "allow-scripts") && !r.sameOrigin, `each in a frame sandboxed "allow-scripts" exactly, its document unreachable from the page (${JSON.stringify(r.sandboxes)})`);
    ok(r.inline === 0 && !r.hostb, "nothing the remote kernel sent is in the page's DOM: no inline HTML, Markdown or SVG, no element of its markup");
    // (drawn, under the page's own policy from web/dist/_headers, which a srcdoc frame keeps too: a policy without the
    //  shell's hash leaves every one failed, its text shown instead)
    const drawn = `[...${box}.querySelectorAll('sb-host-output')].map((e) => e.sbArea?.state ?? null)`;
    await until(`${drawn}.every((s) => s && s.generation > 0 && s.pending === null)`, 20000);
    const st = await ev(drawn);
    ok(st.length === 3 && st.every((s) => !s.failed && s.height > 0), `each is drawn by the shell under the page's policy: committed, not failed, with a height (${JSON.stringify(st)})`);
    await sleep(1500);
    ok((await ev("typeof window.__pwned")) === "undefined", "no script the remote kernel sent ran in the page: not its HTML, Markdown or SVG handlers, not its JavaScript output");
    ok(JSON.stringify(r.order.slice(-4)) === '["host","host","host","after"]' && /after them/.test(o), `the outputs keep their order: the three isolated ones, then the printed line (${JSON.stringify(r.order)})`);
    const saved = await ev(`JSON.stringify(sagebrush.notebook.snapshot().cells[${C}]?.outputs ?? null)`);
    ok(/text\/html/.test(saved) && /text\/markdown/.test(saved) && /image\/svg\+xml/.test(saved), "the saved outputs keep each bundle, read from the page, never from a frame");
    // (detached: the cell run again, its outputs cleared, each isolated output's frame and area are gone with them)
    const areas = await ev(`(window.__hostAreas = [...${box}.querySelectorAll('sb-host-output')].map((e) => e.sbArea), __hostAreas.length)`);
    await runCode(C, "print('cleared')");
    const gone = await ev(`({ frames: ${box}.querySelectorAll('sb-host-output, iframe').length, live: __hostAreas.map((a) => a.state.live) })`);
    ok(areas === 3 && gone.frames === 0 && gone.live.every((x) => x === false), `clearing the outputs disposes each isolated output: no element or frame left, no area live (${JSON.stringify(gone)})`);
  }

  // 6c. a remote kernel's 3D scenes, graphs and math (the rulings on #3541): our viewers over its data, its labels as
  //     text, its SVG never in this page (drawn in the frame when no view is shown), a scene or graph past the viewers'
  //     bounds refused, its math as text; and a picture sized to 100% doesn't grow its frame without end
  {
    await ev("delete window.__pwned; true");
    const py = [
      "import json",
      "from IPython.display import HTML, Markdown, SVG, display",
      "class B:\n    def __init__(s, d): s.d = d\n    def _repr_mimebundle_(s, include=None, exclude=None): return s.d",
      "pic = '<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100%\" height=\"100%\" onload=\"window.__pwned=20\"><rect width=\"10\" height=\"10\"/></svg>'",
      "t2 = lambda text, x: {'type': 'text2', 'text': text, 'mode': '2d', 'position': [x, x]}",
      "scene = {'version': 2, 'lo': [0, 0, 0], 'hi': [1, 1, 1], 'scale': [1, 1, 1], 'title': '<img src=x onerror=\"window.__pwned=21\">', 'objects': [t2('<img src=x onerror=\"window.__pwned=22\">', 0.1), t2('javascript:window.__pwned=23', 0.5)]}",
      "big = dict(scene, title='big', objects=[t2('x', 0.5)] * 2001)",
      "node = lambda i, label: {'label': label, 'x': i, 'y': 0, 'color': '#fec7b8'}",
      "graph = {'format': 1, 'directed': False, 'nodes': [node(0, '<img src=x onerror=\"window.__pwned=24\">'), node(1, 'javascript:window.__pwned=25')], 'edges': [], 'radius': 12, 'thickness': 1, 'dash': '-', 'loop': 0.1, 'offset': 0, 'label_background': None, 'spring': False, 'range': [-1, 2, -1, 1]}",
      "huge = dict(graph, nodes=[node(i, 'v') for i in range(1501)])",
      "for d in (scene, big):",
      "    display(B({'application/vnd.sagebrush.scene3d+json': json.dumps(d), 'image/svg+xml': pic, 'text/plain': '3D'}))",
      "for g in (graph, huge):",
      "    display(B({'application/vnd.sagebrush.graph+json': json.dumps(g), 'image/svg+xml': pic, 'text/plain': 'graph'}))",
      "display(B({'text/latex': '$\\\\frac{<b>1</b>}{2}$', 'application/vnd.sagebrush.typeset': '1', 'text/plain': 'one half'}))",
      "display(SVG(pic))",
      "display(HTML('<b id=\"hostc\">c</b><img src=x onerror=\"window.__pwned=26\">'))",
      "display(Markdown('**mdc** <img src=x onerror=\"window.__pwned=27\">'))",
      "print('done 6c')",
    ].join("\n");
    const o = await runCode(C, py);
    const box = `sagebrush.notebook.cells()[${C}].el.querySelector('.out')`;
    // (each figure settled: our viewer's canvas in it, or the frame with its picture; then each frame drawn, brought
    //  into view one by one, as a frame is made only for an output on or near the screen)
    await until(`(() => { const f = [...${box}.querySelectorAll('figure')]; return f.length === 4 && f.every((x) => x.querySelector('canvas') || x.querySelector('sb-host-output')); })()`, 30000);
    const nHost = await ev(`${box}.querySelectorAll('sb-host-output').length`);
    for (let i = 0; i < nHost; i++) {
      const at = `${box}.querySelectorAll('sb-host-output')[${i}]`;
      await ev(`(${at}.scrollIntoView({ block: "center" }), true)`);
      await until(`((s) => !!s && s.pending === null && s.generation > 0)(${at}.sbArea?.state)`, 20000);
    }
    await sleep(1500);
    const r = await ev(`(() => { const b = ${box}; const figs = [...b.querySelectorAll('figure')];
      return { figs: figs.map((f) => ({ cls: f.className, viewer: !!f.querySelector('canvas'), framed: !!f.querySelector('sb-host-output'), why: (f.querySelector('.sb3d-why, p')?.textContent ?? '').slice(0, 80) })),
        pageSvg: b.querySelectorAll('svg rect[width="10"], svg[onload]').length, hostImg: b.querySelectorAll('img[src="x"], img[onerror]').length,
        labels: [...b.querySelectorAll('figure span, figure div')].map((e) => e.textContent).filter((t) => /onerror|javascript:/.test(t)).length,
        math: (() => { const h = [...b.querySelectorAll('sb-host-output')].find((e) => e.sbOutputs?.[0]?.kind === 'math'); return h && { text: h.sbBundle?.['text/plain'] ?? null, committed: !!h.sbArea && h.sbArea.state.pending === null && h.sbArea.state.generation > 0,
          pageKatex: !!b.querySelector('.katex, [data-tex]'), latexOut: !!b.querySelector('.latex-out'), bold: !!b.querySelector('.latex-out b') }; })(),
        hostHeights: [...b.querySelectorAll('sb-host-output')].map((e) => e.sbArea?.state.height ?? null) }; })()`);
    const [sceneF, bigF, graphF, hugeF] = r.figs;
    ok(r.figs.length === 4 && r.figs.every((f) => f.viewer !== f.framed), `each remote scene and graph shows our viewer or, failing that, its picture in the frame, not both (${JSON.stringify(r.figs)})`);
    ok(bigF?.framed && !bigF.viewer && hugeF?.framed && !hugeF.viewer, `a scene or graph past the viewers' bounds is refused: its picture in the frame only (${JSON.stringify([bigF, hugeF])})`);
    ok(r.pageSvg === 0 && r.hostImg === 0, `none of the kernel's SVG and no element of its markup in the page: ${r.pageSvg} of its pictures, ${r.hostImg} of its images`);
    ok(graphF?.viewer || graphF?.framed, `the hostile graph drew (${JSON.stringify(graphF)}); its labels, where shown in the page, as text only (${r.labels} label text(s) holding markup, no element)`);
    ok((await ev("typeof window.__pwned")) === "undefined", "no script from the kernel's scene, graph, labels, titles or pictures ran in the page");
    ok(r.math && r.math.committed && /one half/.test(r.math.text ?? "") && !r.math.pageKatex && !r.math.latexOut && !r.math.bold, `a remote kernel's math goes to a math frame of its own (typeset there, #3601), never typeset or put in the page (${JSON.stringify(r.math)})`);
    ok(r.hostHeights.length >= 1 && r.hostHeights.every((h) => h !== null && h > 0 && h < 2000), `a picture sized 100% doesn't grow its frame without end (heights ${JSON.stringify(r.hostHeights)})`);
    ok(/done 6c/.test(o), "and the cell's print came after them");
    // (the cell a remote kernel ran is marked so in its own metadata, which the next rows load back with this browser's
    //  interpreter; its outputs' metadata carries nothing of the page's)
    const saved = await ev(`(() => { const c = sagebrush.notebook.snapshot().cells[${C}]; return { mark: c?.metadata?.sagebrush?.hostOutputs ?? null, outs: (c?.outputs ?? []).filter((x) => x.output_type !== "stream").length, stamped: (c?.outputs ?? []).filter((x) => x.metadata && "sagebrush.host" in x.metadata).length }; })()`);
    ok(saved.mark === true && saved.outs === 8 && saved.stamped === 0, `the remote kernel's cell is saved marked a host's (sagebrush.hostOutputs), its 8 outputs' metadata untouched (${JSON.stringify(saved)})`);
  }

  // 6d. a remote run that outlives a switch away: this browser's interpreter bound and another
  //     notebook shown while it streams into the first one's cell. Its output is drawn by the run's own kernel, not the
  //     one bound when it arrives: isolated, its math as text, its cell marked a host's
  {
    const before = await ev("JSON.stringify(sagebrush.notebook.snapshot())");
    const D = await ev("(() => { const nb = sagebrush.notebook; nb.addCell('', null, false, 'code'); return nb.cells().length - 1; })()");
    await ev("delete window.__pwned; true");
    await setCode(D, [
      "import time",
      "from IPython.display import HTML, display",
      "class B:\n    def __init__(s, d): s.d = d\n    def _repr_mimebundle_(s, include=None, exclude=None): return s.d",
      "time.sleep(4)",
      "display(HTML('<b id=\"hostd\">d</b><img src=x onerror=\"window.__pwned=30\">'))",
      "display(B({'text/latex': '$\\\\frac{1}{3}$', 'application/vnd.sagebrush.typeset': '1', 'text/plain': 'one third'}))",
      "print('done 6d')",
    ].join("\n"));
    // (the notebook as saved before the run: cell D unmarked, as a copy loaded when the run is put back can be)
    const withD = await ev("JSON.stringify(sagebrush.notebook.snapshot())");
    await clickRun(D);
    await until(`sagebrush.notebook.cells()[${D}].el.classList.contains('running')`, 60000);
    // (the first notebook's cell kept by reference; then this browser's interpreter and another notebook)
    await ev(`(window.__dcell = sagebrush.notebook.cells()[${D}], window.__dbox = __dcell.el.querySelector('.out'), true)`);
    // (another notebook's interpreter bound, as a page that gives each notebook its own does (setKernel): the remote
    //  kernel isn't disconnected, its run goes on streaming into the first notebook's cell)
    const local = "({ remote: false, on() {}, execute(c, o, sink) { sink.start?.(); sink.done?.(0, {}); }, interact() {}, stop() {} })";
    await ev(`(window.__rk = sagebrush.notebook.kernel, sagebrush.notebook.setKernel(${local}, { stale: false }), true)`);
    await ev(`(sagebrush.notebook.load({ mode: "python", cells: [{ id: "other", code: "1+1", outputs: [] }] }), true)`);
    await until(`/done 6d/.test(window.__dbox?.textContent ?? "")`, 60000);
    await sleep(1500);
    const r = await ev(`(() => { const b = window.__dbox;
      return { hosts: b.querySelectorAll('sb-host-output').length, inline: b.querySelectorAll('.html-out').length, hostd: !!b.querySelector('#hostd'),
        tex: !!b.querySelector('.katex, [data-tex]'), latex: [...b.querySelectorAll('sb-host-output')].find((e) => e.sbOutputs?.[0]?.kind === 'math')?.sbBundle?.['text/plain'] ?? null, mark: __dcell.metadata?.sagebrush?.hostOutputs ?? null }; })()`);
    ok(r.hosts >= 1 && r.inline === 0 && !r.hostd && !r.tex && /one third/.test(r.latex ?? "") && r.mark === true,
      `a remote run that outlives a switch to another notebook and its own (local) interpreter: its HTML isolated, its math as text, its cell marked a host's (${JSON.stringify(r)})`);
    ok((await ev("typeof window.__pwned")) === "undefined", "and nothing it sent ran in the page");
    // (its notebook shown again with the remote kernel: the ended run, kept with that kernel, put in cell D of a copy
    //  saved before the run (unmarked); the cell takes the run's mark, and keeps it when reopened with a local interpreter)
    const dlook = `(() => { const c = sagebrush.notebook.cells()[${D}], b = c.el.querySelector('.out');
      return { done: /done 6d/.test(b.textContent), hosts: b.querySelectorAll('sb-host-output').length, inline: b.querySelectorAll('.html-out').length,
        hostd: !!document.getElementById('hostd'), tex: !!b.querySelector('.katex, [data-tex]'), mark: c.metadata?.sagebrush?.hostOutputs ?? null }; })()`;
    await ev(`(sagebrush.notebook.setKernel(window.__rk, { stale: false }), sagebrush.notebook.load(JSON.parse(${JSON.stringify(withD)})), true)`);
    await until(`/done 6d/.test(sagebrush.notebook.cells()[${D}]?.el.querySelector('.out')?.textContent ?? "")`, 30000);
    await sleep(500);
    const back = await ev(dlook);
    ok(back.hosts >= 1 && back.inline === 0 && !back.hostd && !back.tex && back.mark === true,
      `the ended run put back in its notebook (a copy saved before it, unmarked): isolated, its cell marked a host's (${JSON.stringify(back)})`);
    const saved = await ev("JSON.stringify(sagebrush.notebook.snapshot())");
    await ev(`(sagebrush.notebook.setKernel(${local}, { stale: false }), sagebrush.notebook.load(JSON.parse(${JSON.stringify(saved)})), true)`);
    await until(`/done 6d/.test(sagebrush.notebook.cells()[${D}]?.el.querySelector('.out')?.textContent ?? "")`, 30000);
    await sleep(500);
    const reopened = await ev(dlook);
    ok(reopened.hosts >= 1 && reopened.inline === 0 && !reopened.hostd && !reopened.tex && reopened.mark === true,
      `and its saved copy reopened with a local interpreter: still isolated, still marked (${JSON.stringify(reopened)})`);
    ok((await ev("typeof window.__pwned")) === "undefined", "and nothing it sent ran in the page then either");
    // (the first notebook back, as it was before this row, for the rows after: shown with the stand-in, as before)
    await ev(`(sagebrush.notebook.setKernel(${local}, { stale: false }), true)`);
    await ev(`(sagebrush.notebook.load(JSON.parse(${JSON.stringify(before)})), true)`);
    await until(`sagebrush.notebook.cells().length > ${C} && sagebrush.notebook.cells()[${C}].el.querySelectorAll('figure').length >= 4`, 30000);
  }

  // 7. back to This browser
  await ev("(() => { const p = document.querySelector('#kernelpick'); p.value = 'local'; p.dispatchEvent(new Event('change')); return true; })()");
  await untilStatus("/ready \\(sagebrush/.test(document.querySelector('#status').textContent) || !/Remote compute/.test(document.querySelector('#status').textContent)");
  {
    // (the remote kernel's outputs, loaded again with this browser's interpreter bound: a reload or a reopened notebook
    //  (load) and a synced copy (applyRemote) draw each stamped one isolated, whatever the kernel now; never in this DOM)
    const box = `sagebrush.notebook.cells()[${C}].el.querySelector('.out')`;
    const look = `(() => { const b = ${box}; return { hosts: b.querySelectorAll('sb-host-output').length, figs: b.querySelectorAll('figure').length,
      inline: b.querySelectorAll('.html-out, .md-out').length, hostc: !!document.getElementById('hostc'), pics: b.querySelectorAll('svg rect[width="10"], svg[onload]').length,
      imgs: b.querySelectorAll('img[src="x"], img[onerror]').length, katex: !!b.querySelector('.katex, [data-tex]') }; })()`;
    for (const [how, call] of [["reloaded (load)", "load"], ["synced (applyRemote)", "applyRemote"]]) {
      // (a synced copy with every output changed (its text/plain), so each is drawn anew, not kept)
      await ev(`(() => { const d = JSON.parse(JSON.stringify(sagebrush.notebook.snapshot()));
        ${call === "applyRemote" ? `for (const x of d.cells[${C}].outputs ?? []) if (x.data && typeof x.data["text/plain"] === "string") x.data["text/plain"] += " (synced)";` : ""}
        sagebrush.notebook.${call}(d${call === "applyRemote" ? ", false" : ""}); return true; })()`);
      await until(`${box} && ${box}.querySelectorAll('figure').length >= 4`, 20000);
      await sleep(1500);
      const r = await ev(look);
      if (call === "applyRemote") ok(await ev(`[...${box}.querySelectorAll('sb-host-output')].some((e) => e.sbOutputs?.[0]?.kind === 'math' && /one half \\(synced\\)/.test(e.sbBundle?.['text/plain'] ?? ""))`), "the synced copy's changed outputs were drawn anew (its math's text is the synced one)");
      ok(r.hosts >= 4 && r.inline === 0 && !r.hostc && r.pics === 0 && r.imgs === 0 && !r.katex, `the remote kernel's outputs ${how} with this browser's interpreter: each isolated, none of its markup in the page (${JSON.stringify(r)})`);
    }
    ok((await ev("typeof window.__pwned")) === "undefined", "and no script of the kernel's ran in the page after either");
  }
  const o7 = await runCode(C, "print(secret)");
  ok(/local only/.test(o7), `This browser again: the browser's interpreter, with its own variables (${JSON.stringify(o7.slice(0, 80))})`);
  // 8. another notebook opened while the Connect sheet is up: the sheet is settled, nothing connects, the picker is This browser
  await pick("gpu");
  await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until("!document.querySelector('#remotedlg')", 15000);
  await sleep(500);
  ok(await ev("document.querySelector('#kernelpick').value === 'local' && !/Remote compute/.test(document.querySelector('#status').textContent)"),
    "opening another notebook while the sheet is up: the sheet goes, nothing connects, the picker is This browser");
  // 9. the same cell run again and again, and a syntax error (William, Oct 29: his cell, with a stray | typed at its
  // end, ended with "Not run: a remote run must be approved first." on every Run: a syntax error's own path ran the
  // cell without the approval gate).  Each Run completes; a syntax error shows the SyntaxError and sends nothing.
  {
    await goto(base + "?remote=1");
    const W = await ev("(() => { const nb = sagebrush.notebook; nb.addCell('', null, false, 'code'); return nb.cells().length - 1; })()");
    await pick("gpu");
    await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
    await ev("document.querySelector('#remoteallow').click(); true");
    await untilStatus("/Remote compute \\(preview, simulated[^)]*\\) · ready/.test(document.querySelector('#status').textContent)");
    // (each run of code the page submits: the remote client's POSTs of runs with code; a forget's, of the names
    // a cell's old text defined, has none)
    await ev(`(() => { window.__runs = 0; const cl = sagebrush.notebook.kernel.client, f = cl.fetch;
      cl.fetch = (u, i) => { if (i?.method === 'POST' && /\\/runs$/.test(String(u))) { try { if (JSON.parse(i.body).payload.code) __runs++; } catch { __runs++; } } return f(u, i); }; return true; })()`);
    const runs = () => ev("__runs");
    const code = "import time; [print(i) or time.sleep(0.1) for i in range(8)]";
    const all8 = /0\s+1\s+2\s+3\s+4\s+5\s+6\s+7/;
    const doneW = `(() => { const el = sagebrush.notebook.cells()[${W}].el; return !el.classList.contains('running') && !el.classList.contains('queued'); })()`;
    await setCode(W, code);
    let good = 0, refused = 0;
    for (let i = 0; i < 10; i++) {
      const before = await runs();
      await clickRun(W);
      try { await until(`__runs > ${before}`, 20000); } catch {}
      try { await until(doneW, 30000); } catch {}
      const o = await out(W);
      if (/approved first/.test(o)) refused++;
      else if (all8.test(o)) good++;
    }
    ok(good === 10 && refused === 0, `the same cell, 10 Runs waited for: each completes (${good} of 10; refused as unapproved ${refused})`);
    // (quickly: Ctrl+Enter, a person's Run that never means Stop, every 150 ms)
    const ctrlEnter = () => ev(`(() => { const c = sagebrush.notebook.cells()[${W}]; c.ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); return true; })()`);
    const bq = await runs();
    for (let i = 0; i < 10; i++) { await ctrlEnter(); await sleep(150); }
    try { await until(`__runs > ${bq}`, 20000); } catch {}
    await sleep(500);
    try { await until(doneW, 60000); } catch {}
    const oq = await out(W);
    ok(all8.test(oq) && !/approved first/.test(oq), `the same cell, 10 quick Runs: it ends with its output, never refused as unapproved (${(await runs()) - bq} sent; ${JSON.stringify(oq.replace(/\s+/g, " ").slice(0, 80))})`);
    // (his text, with the stray | at its end: the SyntaxError is shown, and nothing is sent)
    const bs = await runs();
    await setCode(W, code + "|");
    await clickRun(W);
    try { await until(`/SyntaxError/.test(sagebrush.notebook.cells()[${W}].el.querySelector('.out')?.textContent ?? '')`, 20000); } catch {}
    await sleep(500);
    const os = await out(W);
    ok(/SyntaxError/.test(os) && !/approved first/.test(os) && !/SyntaxError: SyntaxError/.test(os) && (await runs()) === bs,
      `a syntax error on the GPU kernel: the SyntaxError is shown, nothing is sent (${JSON.stringify(os.replace(/\s+/g, " ").slice(0, 100))})`);
    // (fixed: the next Run runs it)
    await setCode(W, code);
    await clickRun(W);
    try { await until(`__runs > ${bs}`, 20000); } catch {}
    try { await until(doneW, 30000); } catch {}
    ok(all8.test(await out(W)), `and once it's fixed, a Run runs it (${JSON.stringify((await out(W)).replace(/\s+/g, " ").slice(0, 80))})`);
  }
  }
  if (part !== "1") {
  // 10. a slow network (&latency=MS&jitter=MS): what latency changes for a person (William, Oct 29: double-click
  // Run, stale output order, Stop during a slow start, typing during a run)
  for (const lat of [400, 1000]) {
    await goto(base + `?remote=1&latency=${lat}&jitter=${lat / 4}`);
    const L2 = await ev("(() => { const nb = sagebrush.notebook; nb.addCell('', null, false, 'code'); return nb.cells().length - 1; })()");
    await pick("gpu");
    await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
    await ev("document.querySelector('#remoteallow').click(); true");
    await untilStatus(`/Remote compute \\(preview, simulated · ${lat} ms/.test(document.querySelector('#status').textContent)`, 30000);
    ok(true, `${lat} ms: connected, and the status says so: ${await status()}`);
    const cellOut = () => out(L2);
    const busy = () => ev(`(() => { const el = sagebrush.notebook.cells()[${L2}].el; return el.classList.contains('running') || el.classList.contains('queued'); })()`);
    // (a person's Ctrl+Enter in the cell: a Run gesture)
    const ctrlEnter = () => ev(`(() => { const c = sagebrush.notebook.cells()[${L2}]; c.ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); return true; })()`);
    const settle = async () => { await sleep(200); await until(`(() => { const el = sagebrush.notebook.cells()[${L2}].el; return !el.classList.contains('running') && !el.classList.contains('queued'); })()`, 60000); await sleep(lat + 200); };
    // (each check waits for what its own run prints, never for the cell to look idle: under latency a Run's
    // consent and preparation take a round trip before the cell even shows it is queued)
    const waitFor = async (re, ms = 20000 + 8 * lat) => {
      const t = Date.now();
      while (Date.now() - t < ms) { if (re.test(await cellOut())) return true; await sleep(100); }
      return false;
    };
    // (what the simulated gateway actually executed: each run's code, in order)
    const execs = (code) => ev(`sagebrush.notebook.kernel.gateway.executions.filter((x) => x.code === ${JSON.stringify(code)}).length`);
    const execList = () => ev("sagebrush.notebook.kernel.gateway.executions.map((x) => x.code)");
    const idleNow = () => until(`(() => { const el = sagebrush.notebook.cells()[${L2}].el; return !el.classList.contains('running') && !el.classList.contains('queued'); })()`, 60000);
    // (a) double-click Run: never two runs' output
    await setCode(L2, "print('ran once')");
    await ev(`(() => { const b = sagebrush.notebook.cells()[${L2}].runb; b.click(); b.click(); return true; })()`);
    await waitFor(/ran once|Not run|KeyboardInterrupt|interrupted/i);
    await sleep(2 * lat + 500);
    await idleNow();
    const oa = await cellOut();
    ok((await execs("print('ran once')")) <= 1, `${lat} ms: a double-clicked Run executes at most once at the gateway (${await execs("print('ran once')")}; output ${JSON.stringify(oa.slice(0, 80))})`);
    // (b) a quick edit and run again: the newest run's output is what stays
    await setCode(L2, "print('first')");
    await ctrlEnter();
    await sleep(50);
    await setCode(L2, "print('second')");
    await ctrlEnter();
    const gotSecond = await waitFor(/second/);
    await sleep(2 * lat + 500);
    await idleNow();
    const ob = await cellOut();
    ok(gotSecond && /second/.test(ob) && !/first/.test(ob), `${lat} ms: edit and run again quickly: only the newest run's output stays (${JSON.stringify(ob.slice(0, 120))})`);
    // (c) Stop during a slow start: the cell ends, nothing is stuck, and the next run works
    await setCode(L2, "print('started')");
    await ctrlEnter();
    await sleep(Math.min(100, lat / 4));
    await ev("document.querySelector('#stop').click(); true");
    await sleep(2 * lat + 500);
    await idleNow();
    const oc = await cellOut();
    ok(!(await busy()), `${lat} ms: Stop during a slow start: the cell isn't left running (${JSON.stringify(oc.slice(0, 120))})`);
    await setCode(L2, "print('after stop')");
    await ctrlEnter();
    ok(await waitFor(/after stop/), `${lat} ms: and the next run works`);
    await idleNow();
    // (d) typing during a run: the run's own output arrives; the edited text is what runs next
    await setCode(L2, "import time\ntime.sleep(1.2)\nprint('slow done')");
    await ctrlEnter();
    await sleep(lat / 2 + 300);
    await setCode(L2, "print('typed meanwhile')");
    const endedD = await waitFor(/slow done|Not run/);
    await idleNow();
    const od = await cellOut();
    const edited = await ev(`sagebrush.notebook.cells()[${L2}].el.classList.contains('edited')`);
    ok(endedD, `${lat} ms: typing during a run: the run ends with its own output or a clear note (${JSON.stringify(od.slice(0, 120))}; edited ${edited})`);
    await ctrlEnter();
    ok(await waitFor(/typed meanwhile/), `${lat} ms: and the typed text is what runs next (${JSON.stringify((await cellOut()).slice(0, 120))})`);
    await idleNow();
    // (e) A held in flight, then B Run twice: B is queued once and executes exactly once (astra LAT-A1)
    const tag = `${lat}`;
    const A = `import time\ntime.sleep(1.5)\nprint('A${tag}')`, B = `print('B${tag}')`, Cc = `print('C${tag}')`;
    await setCode(L2, A);
    await ctrlEnter();
    await sleep(lat / 2 + 200);
    await setCode(L2, B);
    await ctrlEnter();
    await ctrlEnter();
    ok(await waitFor(new RegExp(`B${tag}`)), `${lat} ms: B's output arrives after A`);
    await sleep(2 * lat + 800);
    await idleNow();
    ok((await execs(A)) === 1 && (await execs(B)) === 1, `${lat} ms: A held, B Run twice: A executed once, B exactly once (A ${await execs(A)}, B ${await execs(B)})`);
    // (f) distinct A, B, C while A is in flight: each executes at most once, in order, and C (the newest) last
    const before = (await execList()).length;
    const A2 = A.replace(`A${tag}`, `A2${tag}`);
    await setCode(L2, A2);
    await ctrlEnter();
    await sleep(lat / 2 + 200);
    await setCode(L2, B.replace(`B${tag}`, `B2${tag}`));
    await ctrlEnter();
    await sleep(50);
    await setCode(L2, Cc);
    await ctrlEnter();
    ok(await waitFor(new RegExp(`C${tag}`)), `${lat} ms: C's output arrives`);
    await sleep(2 * lat + 800);
    await idleNow();
    const ran = (await execList()).slice(before);
    const counts = [A2, B.replace(`B${tag}`, `B2${tag}`), Cc].map((x) => ran.filter((y) => y === x).length);
    ok(counts.every((n) => n <= 1) && ran[0] === A2 && ran.at(-1) === Cc && /C/.test(await cellOut()) && !/B2/.test(await cellOut()),
      `${lat} ms: A, B, C in turn: each executed at most once, A first, C last, C's output shown (${JSON.stringify(ran)})`);
    if (lat === 1000) await shot("remote-latency-1000.png");
  }
  // (connect the page's notebook to remote compute: the sheet, Connect, and the status says it's ready)
  // `retries`: on a lossy link every bind's answer can be lost, and then the status says it couldn't connect and
  // offers Retry, which a person would click; each Retry is logged (section 14 tests that state itself)
  const connect = async (lat, { retries = 0 } = {}) => {
    await pick("gpu");
    await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
    await ev("document.querySelector('#remoteallow').click(); true");
    const ready = `/Remote compute \\(preview, simulated · ${lat} ms[^)]*\\) · ready/.test(document.querySelector('#status').textContent)`;
    const failed = "/couldn't connect/.test(document.querySelector('#status').textContent)";
    for (let t = 0; ; t++) {
      await untilStatus(retries ? `${ready} || ${failed}` : ready, 60000);
      if (await ev(ready)) return;
      if (t >= retries) throw new Error(`couldn't connect, ${t} of ${retries} Retries used (status ${JSON.stringify(await status())})`);
      console.log(`info ${lat} ms: the connect failed (status ${JSON.stringify(await status())}); Retry ${t + 1} of ${retries}`);
      if (!(await ev("(() => { const b = [...(document.querySelector('#remoteacts')?.children ?? [])].find((b) => b.textContent.startsWith('Retry')); if (!b) return false; b.click(); return true; })()")))
        throw new Error(`couldn't connect, and no Retry was offered (status ${JSON.stringify(await status())})`);
      // (the Retry takes the status off "couldn't connect"; one that failed again before a poll saw it is the next pass's)
      try { await until(`!(${failed}) || ${ready}`, 15000); } catch {}
    }
  };
  const newCell = () => ev("(() => { const nb = sagebrush.notebook; nb.addCell('', null, false, 'code'); return nb.cells().length - 1; })()");
  // 11. what one simple run costs at 400 ms, on a clean link: its requests, and the time from Run to its output
  {
    const lat = 400;
    await goto(base + `?remote=1&latency=${lat}`);
    const R = await newCell();
    await connect(lat);
    // (every request the page's remote client makes: method, path, when it was asked and answered)
    await ev(`(() => { window.__rq = []; const cl = sagebrush.notebook.kernel.client, f = cl.fetch;
      cl.fetch = (u, i) => { const e = { m: i?.method ?? 'GET', u: String(u).replace(/^.*\\/v1/, '').replace(/rq\\.[^/?]+/, 'RQ'), t0: performance.now() }; __rq.push(e);
        return f(u, i).then((r) => { e.t1 = performance.now(); return r; }); }; return true; })()`);
    const times = [];
    for (let i = 0; i < 5; i++) {
      const t = Date.now();
      const o = await runCode(R, "2+2");
      times.push(Date.now() - t);
      if (!/\b4\b/.test(o)) ok(false, `2+2 printed 4 (${JSON.stringify(o.slice(0, 80))})`);
    }
    const rq = await ev("__rq.map((e) => `${e.m} ${e.u}`)");
    const perRun = rq.length / 5;
    times.sort((a, b) => a - b);
    console.log(`info 400 ms: one 2+2 run's requests: ${JSON.stringify(rq.slice(0, perRun))}; Run to output, ms (5 runs): ${JSON.stringify(times)}`);
    ok(perRun <= 2 && rq.every((x) => /^POST \/bindings\/[^/]+\/runs$|^GET \/bindings\/[^/]+\/runs\/RQ\/events/.test(x)), `400 ms: one simple run is ${perRun} requests (submit, then its events), nothing else`);
    // (two round trips, the submit's and the events', plus the stream's last leg and the page's own work)
    ok(times[2] <= 3 * lat + 800, `400 ms: 2+2 shows its output in about two round trips (median ${times[2]} ms, at most ${3 * lat + 800})`);
  }
  // 12. a lossy link (William, Oct 29: latency=400 jitter=50 loss=10): 20 cells run at once; every run settles (its
  // output, or a note that says why it didn't run), the page never switches to This browser by itself, and the kernel
  // still runs a cell afterwards, with no reload
  {
    const lat = 400;
    await goto(base + `?remote=1&latency=${lat}&jitter=50&loss=10`);
    const first = await newCell();
    for (let i = 1; i < 20; i++) await newCell();
    await connect(lat, { retries: 3 });
    ok(/10% loss/.test(await status()), `loss=10 is 10%, and the status line says so: ${await status()}`);
    // (watching, from here on: the picker leaving remote compute, or the notebook's kernel replaced)
    await ev(`(() => { window.__k = sagebrush.notebook.kernel; window.__left = 0;
      window.__iv = setInterval(() => { if (document.querySelector('#kernelpick').value !== 'gpu' || sagebrush.notebook.kernel !== __k) __left++; }, 50); return true; })()`);
    const cells = Array.from({ length: 20 }, (_, i) => first + i);
    for (const i of cells) await setCode(i, `print('@@L${i}@@')`);
    for (const i of cells) await clickRun(i);
    const settled = `(() => { const cs = sagebrush.notebook.cells(); return ${JSON.stringify(cells)}.every((i) => { const el = cs[i].el; return !el.classList.contains('running') && !el.classList.contains('queued') && (el.querySelector('.out')?.textContent ?? '').trim() !== ''; }); })()`;
    let allSettled = true;
    try { await until(settled, 300000); } catch { allSettled = false; }
    const outs = await ev(`${JSON.stringify(cells)}.map((i) => (sagebrush.notebook.cells()[i].el.querySelector('.out')?.textContent ?? '').trim())`);
    const ran = cells.filter((i, k) => outs[k].includes(`@@L${i}@@`)).length;
    const notes = [...new Set(outs.filter((o, k) => !o.includes(`@@L${cells[k]}@@`)).map((o) => o.slice(0, 90)))];
    const lost = await ev("sagebrush.notebook.kernel.gateway.lost");
    console.log(`info loss 10%: ${ran} of 20 printed their output; the rest: ${JSON.stringify(notes)}; the network lost ${lost} replies or events`);
    ok(allSettled, `loss 10%: all 20 runs settled: each cell has its output or a note, none left running or queued`);
    ok((await ev("__left")) === 0 && (await ev("document.querySelector('#kernelpick').value")) === "gpu" && /Remote compute/.test(await status()),
      `loss 10%: never switched to This browser, and the kernel was never replaced (status ${JSON.stringify(await status())})`);
    // (and it still works: a new run prints its output, a few tries at most, as a person would rerun)
    const X = await newCell();
    let again = false;
    for (let t = 0; t < 5 && !again; t++) {
      const m = `@@again${t}@@`;
      await setCode(X, `print(${JSON.stringify(m)})`);
      await clickRun(X);
      try { await until(`(() => { const el = sagebrush.notebook.cells()[${X}].el; return !el.classList.contains('running') && !el.classList.contains('queued') && (el.querySelector('.out')?.textContent ?? '').trim() !== ''; })()`, 60000); } catch {}
      again = (await out(X)).includes(m);
    }
    ok(again, `loss 10%: afterwards a new run works, without a reload (${JSON.stringify((await out(X)).slice(0, 100))})`);
    ok((await ev("(clearInterval(__iv), __left)")) === 0, "loss 10%: still on remote compute at the end");
  }
  // 13. the same cell run again and again (William, Oct 29: his cell, run a few times, ended with "Not run: a remote
  // run must be approved first." and no Run fixed it): 10 Runs waited for, then 10 in quick succession; each one
  // completes, and nothing is ever refused as unapproved
  {
    const lat = 400;
    await goto(base + `?remote=1&latency=${lat}&jitter=50`);
    const W = await newCell();
    await connect(lat);
    const code = "import time; [print(i) or time.sleep(0.1) for i in range(8)]";
    await setCode(W, code);
    const execsW = () => ev(`sagebrush.notebook.kernel.gateway.executions.filter((x) => x.code.includes('range(8)')).length`);
    const doneW = `(() => { const el = sagebrush.notebook.cells()[${W}].el, o = el.querySelector('.out')?.textContent ?? ''; return !el.classList.contains('running') && !el.classList.contains('queued') && (/7/.test(o) || /Not run|unknown|error/i.test(o)); })()`;
    let good = 0, refused = 0;
    const outs = [];
    for (let i = 0; i < 10; i++) {
      const before = await execsW();
      await clickRun(W);
      // (the Run takes a round trip or more before the cell shows it: wait for this run's execution, then its end)
      try { await until(`sagebrush.notebook.kernel.gateway.executions.filter((x) => x.code.includes('range(8)')).length > ${before}`, 20000); } catch {}
      try { await until(doneW, 30000); } catch {}
      const o = await out(W);
      outs.push(o.replace(/\s+/g, " ").slice(0, 60));
      if (/approved first/.test(o)) refused++;
      else if (/0\s+1\s+2\s+3\s+4\s+5\s+6\s+7/.test(o)) good++;
    }
    ok(good === 10 && refused === 0, `the same cell, 10 Runs waited for: each completes (${good} of 10; refused as unapproved ${refused}; ${JSON.stringify([...new Set(outs)])})`);
    // (quickly: Ctrl+Enter, a person's Run that never means Stop, every 150 ms, each while the one before may
    // still be in flight; the cell's Run button would be Stop while it is queued or running)
    const ctrlEnterW = () => ev(`(() => { const c = sagebrush.notebook.cells()[${W}]; c.ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); return true; })()`);
    const before = await execsW();
    for (let i = 0; i < 10; i++) { await ctrlEnterW(); await sleep(150); }
    try { await until(`sagebrush.notebook.kernel.gateway.executions.filter((x) => x.code.includes('range(8)')).length > ${before}`, 20000); } catch {}
    await sleep(2 * lat);
    try { await until(doneW, 60000); } catch {}
    await sleep(2 * lat);
    const oq = await out(W);
    const nq = (await execsW()) - before;
    ok(!/approved first/.test(oq) && /0\s+1\s+2\s+3\s+4\s+5\s+6\s+7/.test(oq) && nq >= 1 && nq <= 10 && !(await ev(`(() => { const el = sagebrush.notebook.cells()[${W}].el; return el.classList.contains('running') || el.classList.contains('queued'); })()`)),
      `the same cell, 10 quick Runs: it ends with its output, never refused as unapproved (${nq} executed; ${JSON.stringify(oq.replace(/\s+/g, " ").slice(0, 80))})`);
    // (and a Run afterwards still works)
    const b2 = await execsW();
    await clickRun(W);
    try { await until(`sagebrush.notebook.kernel.gateway.executions.filter((x) => x.code.includes('range(8)')).length > ${b2}`, 20000); } catch {}
    try { await until(doneW, 30000); } catch {}
    ok(/0\s+1\s+2\s+3\s+4\s+5\s+6\s+7/.test(await out(W)) && !/approved first/.test(await out(W)), `and a Run afterwards completes (${JSON.stringify((await out(W)).replace(/\s+/g, " ").slice(0, 80))})`);
    // (the text as it may be mid-typing, its ] missing: the SyntaxError is shown, nothing is sent and nothing
    // is refused as unapproved; with the ] typed, the next Run runs it)
    const b3 = await execsW();
    await setCode(W, code.slice(0, -1));
    await clickRun(W);
    try { await until(`/SyntaxError/.test(sagebrush.notebook.cells()[${W}].el.querySelector('.out')?.textContent ?? '')`, 20000); } catch {}
    await sleep(2 * lat);
    const os = await out(W);
    ok(/SyntaxError/.test(os) && !/approved first/.test(os) && (await execsW()) === b3, `a syntax error on remote compute: the SyntaxError is shown, nothing sent (${JSON.stringify(os.replace(/\s+/g, " ").slice(0, 100))})`);
    await setCode(W, code);
    await clickRun(W);
    try { await until(`sagebrush.notebook.kernel.gateway.executions.filter((x) => x.code.includes('range(8)')).length > ${b3}`, 20000); } catch {}
    try { await until(doneW, 30000); } catch {}
    ok(/0\s+1\s+2\s+3\s+4\s+5\s+6\s+7/.test(await out(W)), `and once it's fixed, a Run runs it (${JSON.stringify((await out(W)).replace(/\s+/g, " ").slice(0, 80))})`);
  }
  // 14. recovery without a reload, never a silent switch (Reconnect/Switch plan r2): a connect that fails offers
  // Retry and Switch to browser; the Run/Stop guard; queued runs stopped before they ran; another tab takes the kernel
  {
    const lat = 400;
    const acts = () => ev("[...(document.querySelector('#remoteacts')?.children ?? [])].map((b) => b.textContent + (b.disabled ? ' (off)' : '')).join('|')");
    const clickAct = (label) => ev(`(() => { const b = [...(document.querySelector('#remoteacts')?.children ?? [])].find((b) => b.textContent.startsWith(${JSON.stringify(label)})); if (!b) return false; b.click(); return true; })()`);
    // (a) every bind refused: the picker stays, Retry and Switch to browser are offered, a Run says not connected; Retry connects
    await goto(base + `?remote=1&latency=${lat}`);
    const F = await newCell();
    await ev(`(async () => { const m = await import(new URL("sagebrush-remote.js", location.href).href); m.PreviewGateway.failNextBinds = 4; return true; })()`);
    await pick("gpu");
    await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
    await ev("document.querySelector('#remoteallow').click(); true");
    await untilStatus("!!document.querySelector('#remoteacts')", 60000);
    ok((await acts()) === "Retry|Switch to browser" && (await ev("document.querySelector('#kernelpick').value")) === "gpu" && /couldn't connect/.test(await status()),
      `a connect that fails: the picker stays on Remote compute, Retry and Switch to browser offered (${JSON.stringify(await status())})`);
    ok(await ev("sagebrush.notebook.kernel.remote === true && !sagebrush.notebook.kernel.ready"), "and the notebook's kernel is the remote one, unbound: nothing runs in this browser instead");
    await setCode(F, "print('ran somewhere')");
    await clickRun(F);
    await until(`/connected/.test(sagebrush.notebook.cells()[${F}].el.querySelector('.out')?.textContent ?? '')`, 20000);
    ok(/remote compute isn't connected/.test(await out(F)) && !/ran somewhere/.test(await out(F)), `a Run while not connected: told so, not run (${JSON.stringify((await out(F)).trim())})`);
    await clickAct("Retry");
    await untilStatus(`/Remote compute \\(preview, simulated · ${lat} ms[^)]*\\) · ready/.test(document.querySelector('#status').textContent) && !document.querySelector('#remoteacts')`, 30000);
    ok(true, `Retry connects, and the actions go: ${await status()}`);
    await clickRun(F);
    await until(`/ran somewhere/.test(sagebrush.notebook.cells()[${F}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    ok(true, "and the cell runs on the remote kernel");
    // (b) the Run/Stop guard: a click just after the button turned into Stop, and a double click's second click, don't stop;
    // a deliberate click later does
    const S = await newCell();
    await setCode(S, "import time\ntime.sleep(4)\nprint('slept')");
    const guard = await ev(`(async () => {
      const c = sagebrush.notebook.cells()[${S}];
      c.runb.click();
      for (let i = 0; i < 400 && !(c.el.classList.contains('queued') || c.el.classList.contains('running')); i++) await new Promise((r) => setTimeout(r, 5));
      const armed = c.stopArmedAt, t = performance.now() - armed;
      c.runb.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); // (within the guard)
      await new Promise((r) => setTimeout(r, 450));
      c.runb.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); // (a double click's second click)
      await new Promise((r) => setTimeout(r, 200));
      const busy = c.el.classList.contains('queued') || c.el.classList.contains('running');
      return { t, busy, armedSame: c.stopArmedAt === armed };
    })()`);
    ok(guard.busy && guard.armedSame && guard.t < 400, `a click ${Math.round(guard.t)} ms after the button turned into Stop, and a double click's second click: ignored, the cell still running`);
    await ev(`(() => { sagebrush.notebook.cells()[${S}].runb.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); return true; })()`);
    await until(`(() => { const el = sagebrush.notebook.cells()[${S}].el; return !el.classList.contains('running') && !el.classList.contains('queued'); })()`, 30000);
    ok(!/slept/.test(await out(S)), `a deliberate click after the guard stops it (${JSON.stringify((await out(S)).trim().slice(-60))})`);
    // (c) three Runs, the first slow, then the toolbar's Stop: the running one is interrupted and says so; the Runs asked
    // after it are each their own action and run then, as on This browser's interpreter (stopped before it ran is the
    // remote kernel's own queue: test-remote-kernel.mjs)
    const Q = [await newCell(), await newCell(), await newCell()];
    await setCode(Q[0], "import time\ntime.sleep(3)\nprint('first')");
    await setCode(Q[1], "print('second')");
    await setCode(Q[2], "print('third')");
    for (const i of Q) await clickRun(i);
    await until(`sagebrush.notebook.kernel.gateway.executions.some((x) => x.code.includes("print('first')"))`, 30000);
    await sleep(300);
    await ev("document.querySelector('#stop').click(); true");
    await until(`/third/.test(sagebrush.notebook.cells()[${Q[2]}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    const qo = [];
    for (const i of Q) qo.push((await out(i)).trim());
    ok(/KeyboardInterrupt/.test(qo[0]) && !/first/.test(qo[0]) && qo[1] === "second" && qo[2] === "third",
      `Stop while the first of three Runs runs: it is interrupted and says KeyboardInterrupt; the two asked after it run, as locally (${JSON.stringify(qo)})`);
    // (d) another tab takes this notebook's kernel: Reconnect (a fresh kernel, without the sheet) and Switch to browser
    const X = await newCell();
    await setCode(X, "kept = 5\nprint('kept set')");
    await clickRun(X);
    await until(`/kept set/.test(sagebrush.notebook.cells()[${X}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    await ev("(() => { for (const b of sagebrush.notebook.kernel.gateway.bindings.values()) b.epoch++; return true; })()"); // (another tab's takeover)
    const Y = await newCell();
    await setCode(Y, "print('kept' in globals())");
    await clickRun(Y);
    await untilStatus("!!document.querySelector('#remoteacts')", 30000);
    ok((await acts()) === "Reconnect (a fresh kernel: its variables are lost)|Switch to browser" && /another tab/.test(await status()),
      `another tab took the kernel: Reconnect (saying the kernel will be fresh) and Switch to browser (${JSON.stringify(await status())})`);
    await clickAct("Reconnect");
    await sleep(200);
    ok(!(await ev("!!document.querySelector('#remotedlg')")), "Reconnect doesn't ask the Connect sheet again (this notebook was connected in this page)");
    await untilStatus("/a fresh kernel: earlier variables are gone/.test(document.querySelector('#status').textContent)", 30000);
    await setCode(Y, "print('kept' in globals(), 'after reconnect')");
    await clickRun(Y);
    await until(`/after reconnect/.test(sagebrush.notebook.cells()[${Y}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    ok(/False after reconnect/.test(await out(Y)), `Reconnect: a fresh kernel, its variables gone, and it runs (${JSON.stringify((await out(Y)).trim())})`);
  }
  // 15. waves (William, Oct 30: "batching each reactive update into one request"): one reactive action is one
  // request, its cells' output in order; a failure in the middle; Stop and an edit while a wave runs; a cell
  // removed (a forget-only wave); and the cap, 256 entries (more: cell by cell, as before)
  {
    const lat = 400;
    await goto(base + `?remote=1&latency=${lat}`);
    const add = (code) => ev(`(() => { const nb = sagebrush.notebook; nb.addCell(${JSON.stringify(code)}, null, false, 'code'); return nb.cells().length - 1; })()`);
    const outs = (is) => ev(`${JSON.stringify(is)}.map((i) => (sagebrush.notebook.cells()[i].el.querySelector('.out')?.textContent ?? '').trim())`);
    const allIdle = (is, ms = 60000) => until(`${JSON.stringify(is)}.every((i) => { const el = sagebrush.notebook.cells()[i].el; return !el.classList.contains('running') && !el.classList.contains('queued'); })`, ms);
    const runWaited = async (i) => { await clickRun(i); await sleep(150); await idle(i); };
    const execs = () => ev("sagebrush.notebook.kernel.gateway.executions.length");
    const ranSince = (n) => ev(`sagebrush.notebook.kernel.gateway.executions.slice(${n}).map((x) => x.code)`);
    // (the page's remote client's requests from here on: method, path, the submit's kind)
    const watch = () => ev(`(() => { window.__rq = []; const cl = sagebrush.notebook.kernel.client; cl.__f ??= cl.fetch; const f = cl.__f;
      cl.fetch = (u, i) => { let kind = null; try { kind = JSON.parse(i.body).kind; } catch {} __rq.push({ m: i?.method ?? 'GET', u: String(u).replace(/^.*\\/v1/, '').replace(/rq\\.[^/?]+/, 'RQ'), kind }); return f(u, i); }; return true; })()`);
    const requests = () => ev("__rq.map((e) => `${e.m} ${e.u}${e.kind ? ' ' + e.kind : ''}`)");
    const W = [];
    for (const code of ["a = 10", "b = 20", "a+b", "a*b"]) W.push(await add(code));
    await connect(lat);
    for (const i of W) await runWaited(i);
    // (a) William's cells: a changed; a, a+b and a*b in one wave: one submit, one events stream
    await watch();
    let n = await execs();
    await setCode(W[0], "a = 11");
    const t = Date.now();
    await clickRun(W[0]);
    await until(`/220/.test(sagebrush.notebook.cells()[${W[3]}].el.querySelector('.out')?.textContent ?? '')`, 60000);
    const wall = Date.now() - t;
    await allIdle(W);
    await sleep(300);
    const rq = await requests();
    console.log(`info waves, 400 ms: a changed in William's cells: requests ${JSON.stringify(rq)}; Run to a*b's 220: ${wall} ms; ${JSON.stringify(await status())}`);
    ok(rq.length === 2 && /^POST \/bindings\/[^/]+\/runs wave$/.test(rq[0]) && /^GET \/bindings\/[^/]+\/runs\/RQ\/events/.test(rq[1]), `William's cells: one wave submit and its events, nothing else (${JSON.stringify(rq)})`);
    ok(JSON.stringify(await ranSince(n)) === JSON.stringify(["a = 11", "a+b", "a*b"]) && JSON.stringify((await outs(W)).slice(2)) === JSON.stringify(["31", "220"]), `the gateway ran a, a+b, a*b once each, in order; their outputs 31, 220 (${JSON.stringify(await outs(W))})`);
    ok(/3 cells, 1 submit, 2 round trips/.test(await status()), `the status line says what the wave cost (${JSON.stringify(await status())})`);
    const g = await ev("JSON.parse(JSON.stringify(sagebrush.notebook.kernel.remoteGate.audit().at(-1) ?? null))");
    ok(g && g.admitted && g.entries === 3 && g.records.every((r) => r.match && r.checked === r.sent), `the audit: the wave's group, admitted, each entry's checked and sent bytes the same (${JSON.stringify(g).slice(0, 200)})`);
    ok(wall <= 3 * lat + 800, `the whole reactive update shows in about two round trips (${wall} ms, at most ${3 * lat + 800})`);
    // (b) a failure in the middle: its dependent isn't run and says why; an independent cell still runs
    const F = [];
    for (const code of ["p = 1", "f = p / 0", "f + 1", "p + 1"]) F.push(await add(code));
    for (const i of F) await runWaited(i);
    await watch();
    n = await execs();
    await setCode(F[0], "p = 2");
    await clickRun(F[0]);
    await until(`/3/.test(sagebrush.notebook.cells()[${F[3]}].el.querySelector('.out')?.textContent ?? '')`, 60000);
    await allIdle(F);
    const fo = await outs(F);
    ok(JSON.stringify(await ranSince(n)) === JSON.stringify(["p = 2", "f = p / 0", "p + 1"]) && /ZeroDivisionError/.test(fo[1]) && /^Not run: .* raised an error\.$/.test(fo[2]) && fo[3] === "3",
      `a failure in the middle: f raises, f + 1 not run (it says why), p + 1 runs (${JSON.stringify(fo)})`);
    ok((await requests()).filter((x) => / wave$/.test(x)).length === 1 && (await requests()).filter((x) => /^POST/.test(x)).length === 1, `in one wave (${JSON.stringify(await requests())})`);
    // (c) Stop while a wave runs: the running entry is interrupted and says so; the rest are not run (stale), and
    // a Run afterwards runs them.  (The slow cell's own Run: its wave is it and the cell after it; a change of t
    // wouldn't rerun it automatically, as it takes longer than the reactive budget.)
    const S = [];
    for (const code of ["t = 1", "import time\ntime.sleep(3)\nu = t", "print('u', u)"]) S.push(await add(code));
    for (const i of S) await runWaited(i);
    n = await execs();
    await clickRun(S[1]);
    await until(`sagebrush.notebook.kernel.gateway.executions.slice(${n}).some((x) => x.code.includes('time.sleep(3)'))`, 30000);
    await sleep(400);
    await ev("document.querySelector('#stop').click(); true");
    await allIdle(S);
    const so = await outs(S);
    // (the cells settle as the wave's result is applied: the one after the Stop marked stale then)
    const stale2 = await until(`sagebrush.notebook.cells()[${S[2]}].el.classList.contains('stale')`, 10000).catch(() => false);
    ok(/KeyboardInterrupt/.test(so[1]) && !(await ranSince(n)).includes("print('u', u)") && stale2, `Stop in a wave: the running cell says KeyboardInterrupt; the one after it isn't run, stale (${JSON.stringify(so)}; ran ${JSON.stringify(await ranSince(n))}; stale ${stale2}; ${await ev(`sagebrush.notebook.cells()[${S[2]}].el.className + ' | ' + sagebrush.notebook.cells()[${S[2]}].time.textContent`)})`);
    await clickRun(S[2]);
    await until(`/u 1/.test(sagebrush.notebook.cells()[${S[2]}].el.querySelector('.out')?.textContent ?? '')`, 60000);
    ok(true, "and a Run afterwards runs what the Stop left: u 1");
    // (d) an edit while a wave runs: the run's own output arrives; the edited text is what runs next
    await allIdle(S);
    n = await execs();
    await clickRun(S[1]);
    await until(`sagebrush.notebook.kernel.gateway.executions.slice(${n}).some((x) => x.code.includes('time.sleep(3)'))`, 30000);
    await setCode(S[2], "print('v', u)");
    await allIdle(S);
    await sleep(300);
    const once = (await ranSince(n)).filter((c) => c === "print('u', u)").length;
    await clickRun(S[2]);
    await until(`/v 1/.test(sagebrush.notebook.cells()[${S[2]}].el.querySelector('.out')?.textContent ?? '')`, 60000);
    ok(once <= 1 && !(await ranSince(n)).slice(0, -1).includes("print('v', u)"), `an edit mid-wave: the wave's checked text runs at most once (${once}), the edited text only on the next Run: v 1`);
    // (e) a cell removed: one forget-only wave, and its name is gone from the remote kernel
    const Z = await add("z = 5");
    await runWaited(Z);
    await watch();
    const zid = await ev(`sagebrush.notebook.cells()[${Z}].id`);
    await ev(`sagebrush.notebook.applyEdits({ remove: [${JSON.stringify(zid)}] }).then(() => true)`);
    await sleep(1500);
    const zr = await requests();
    ok(zr.filter((x) => /^POST/.test(x)).length === 1 && / wave$/.test(zr.find((x) => /^POST/.test(x)) ?? ""), `a cell removed: one forget-only wave (${JSON.stringify(zr)})`);
    const Q = await add("");
    ok((await runCode(Q, "print('z' in globals())")) === "False", "and its name is gone from the remote kernel");
  }
  // (f) the cap: a wave of 256 entries is one request; 257 go cell by cell (no simulated latency: 257 runs)
  {
    await goto(base + "?remote=1");
    const add = (code) => ev(`(() => { const nb = sagebrush.notebook; nb.addCell(${JSON.stringify(code)}, null, false, 'code'); return nb.cells().length - 1; })()`);
    const R = await add("r = 1");
    const D = [];
    for (let i = 0; i < 255; i++) D.push(await add(`x${i} = r + ${i}`));
    await pick("gpu");
    await until("!!document.querySelector('#remotedlg') && document.querySelector('#remotedlg').open");
    await ev("document.querySelector('#remoteallow').click(); true");
    await untilStatus("/· ready/.test(document.querySelector('#status').textContent)", 60000);
    // (every dependent reruns, however long the cells took before: under the default 2 s budget a slow machine leaves
    // the tail stale, and the wave this section counts is then shorter than its cells)
    await ev("sagebrush.notebook.setBudget(Infinity, { save: false }), true");
    const runWaited = async (i) => { await clickRun(i); await sleep(20); await idle(i); };
    for (const i of [R, ...D]) await runWaited(i);
    const posts = () => ev("sagebrush.notebook.kernel.gateway.executions.length");
    const kinds = async (code) => {
      await ev(`(() => { window.__k = []; const cl = sagebrush.notebook.kernel.client; cl.__f ??= cl.fetch; const f = cl.__f;
        cl.fetch = (u, i) => { if ((i?.method ?? 'GET') === 'POST' && /\\/runs$/.test(String(u))) { try { const b = JSON.parse(i.body); __k.push(b.kind === 'wave' ? 'wave:' + b.payload.entries.length : 'run'); } catch {} } return f(u, i); }; return true; })()`);
      const n = await posts();
      await setCode(R, code);
      await clickRun(R);
      await until(`(sagebrush.notebook.kernel.gateway.executions.length - ${n}) >= ${D.length + 1} && sagebrush.notebook.cells().slice(${R}).every((c) => !c.el.classList.contains('running') && !c.el.classList.contains('queued'))`, 300000);
      return ev("__k");
    };
    const k256 = await kinds("r = 2");
    const g = await ev("JSON.parse(JSON.stringify(sagebrush.notebook.kernel.remoteGate.audit().at(-1) ?? null))");
    ok(JSON.stringify(k256) === JSON.stringify(["wave:256"]) && g?.admitted && g.entries === 256, `256 entries: one wave, its audit group of 256 (${JSON.stringify(k256)}; ${g?.entries})`);
    D.push(await add("x255 = r + 255"));
    await runWaited(D.at(-1));
    const k257 = await kinds("r = 3");
    ok(!k257.some((x) => x.startsWith("wave")) && k257.filter((x) => x === "run").length >= 257, `257 entries, over the cap: no wave, cell by cell as before (${k257.length} runs)`);
  }
  // 16. an import interrupted by Stop leaves no half-made module (Oct 31, found as 14(c)'s intermittent failure: a Stop
  // during the interpreter's first `import time` left an empty `time` in sys.modules, so a later `time.sleep` raised
  // AttributeError).  Deterministic here: a finder's module waits in its exec_module the first time it is loaded, and
  // Stop interrupts it there; the next import must run it again and get a whole module (src/runtime/modules.ts
  // dropFailed; the builtin path, and the Python-file loader's: test/import-failed.test.ts)
  {
    const lat = 400;
    await goto(base + `?remote=1&latency=${lat}`);
    const A = await newCell(), B = await newCell(), C = await newCell();
    await connect(lat);
    await setCode(A, [
      "import sys, time, types",
      "class SlowFinder:",
      "    loads = 0",
      "    def find_spec(self, name, path=None, target=None):",
      "        if name != 'slowmod':",
      "            return None",
      "        try:",
      "            from importlib.machinery import ModuleSpec",
      "        except ImportError:",
      "            return types.SimpleNamespace(name=name, loader=self)",
      "        return ModuleSpec(name, self)",
      "    def create_module(self, spec):",
      "        return None",
      "    def exec_module(self, m):",
      "        SlowFinder.loads += 1",
      "        m.started = True",
      "        if SlowFinder.loads == 1:",
      "            time.sleep(30)",
      "        m.done = True",
      "sys.meta_path.insert(0, SlowFinder())",
      "print('finder ready')",
    ].join("\n"));
    await clickRun(A);
    await until(`/finder ready/.test(sagebrush.notebook.cells()[${A}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    await setCode(B, "import slowmod as s1\nprint('B', s1.done)");
    await clickRun(B);
    await until(`sagebrush.notebook.kernel.gateway.executions.some((x) => x.code.includes('import slowmod as s1'))`, 30000);
    await sleep(1500);
    await ev("document.querySelector('#stop').click(); true");
    await until(`/KeyboardInterrupt/.test(sagebrush.notebook.cells()[${B}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    await setCode(C, "import sys\nimport slowmod as s2\nprint('C', hasattr(s2, 'done'), sys.modules['slowmod'] is s2)");
    await clickRun(C);
    await until(`/C (True|False)/.test(sagebrush.notebook.cells()[${C}].el.querySelector('.out')?.textContent ?? '')`, 30000);
    ok(/KeyboardInterrupt/.test(await out(B)) && /C True True/.test(await out(C)),
      `16: an import Stop interrupted leaves no half-made module: the next import runs it again, whole (${JSON.stringify((await out(B)).trim().slice(-40))}; ${JSON.stringify((await out(C)).trim())})`);
  }
  }
} catch (e) {
  ok(false, `the test ran to its end: ${e?.message ?? e}`);
  try {
    const d = await ev("JSON.stringify({ status: document.querySelector('#status').textContent, pick: document.querySelector('#kernelpick').value, cells: sagebrush.notebook.cells().map((c) => ({ cls: c.el.className, code: c.ta.value.slice(0, 60), out: (c.el.querySelector('.out')?.textContent ?? '').slice(0, 200) })) })");
    console.log("state at the failure: " + d);
  } catch (d) { console.log("state at the failure: (unavailable: " + (d?.message ?? d) + ")"); }
} finally {
  try { ws?.close(); } catch {}
  try { chrome?.kill("SIGKILL"); } catch {}
  try { server?.kill("SIGKILL"); } catch {}
  await sleep(200);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(process.exitCode ? "FAILED" : "all passed");
