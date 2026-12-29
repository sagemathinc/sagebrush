// ci: web-browser/reactive order=80
// The reactive notebook (design/reactive-notebook.md) on the full page in
// headless Chromium, with ?reactive: running a cell reruns what depends on
// it, in graph order; definitions below their use; a removed definition
// disappears; errors (multiple definitions, cycles) on the cells; an
// exception stops the cells below it; the budget leaves slow cells stale;
// deleting a cell; Sage mode; edited cells; a reload.  Serve web/dist first:
//   bun web/build.ts && bash web/run-tests.sh reactive
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";
const base = (process.env.SB_URL ?? "http://127.0.0.1:8765/") + "?reactive";
let port = Number(process.env.CDP_PORT) || 0; // (CDP_PORT: several agents' runs do not collide)
const profile = mkdtempSync(join(tmpdir(), "sb-reactive-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (what `p` gives, or "hung" after `ms`: its clock stopped once it's there, or this process would wait it out at its end)
const within = (p, ms) => { let t; return Promise.race([p, new Promise((r) => (t = setTimeout(() => r("hung"), ms)))]).finally(() => clearTimeout(t)); };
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
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(15); } throw new Error("timeout: " + expr); };
const ready = "window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready";
const out = (i) => ev(`sagebrush.notebook.cells()[${i}].out.textContent.trim()`);
const has = (i, cls) => ev(`sagebrush.notebook.cells()[${i}].el.classList.contains(${JSON.stringify(cls)})`);
// Run stale as the toolbar's button does (web/index.html), awaited, until nothing is stale or a click runs nothing (Run
// stale never runs a current cell, so one that a run of a cell above it makes stale waits for the next click; and
// package state that must be rebuilt stays stale, saying "use Run all"); at most 4
const runStaleAll = async () => {
  for (let i = 0; i < 4; i++) {
    const before = await ev("JSON.stringify(sagebrush.notebook.reactive?.staleSummary().cells ?? [])");
    if (before === "[]") break;
    await ev("(() => { const s = sagebrush.notebook.reactive.staleSummary(); return sagebrush.notebook.runCells(s.cells, { budget: Infinity, stale: true }).then(() => true); })()");
    if ((await ev("JSON.stringify(sagebrush.notebook.reactive?.staleSummary().cells ?? [])")) === before) break;
  }
};
// set cells' code (adding cells as needed), without running
const set = (codes) => ev(`(() => { const nb = sagebrush.notebook; const cs = ${JSON.stringify(codes)}; for (let i = 0; i < cs.length; i++) { if (cs[i] === null) continue; while (nb.cells().length <= i) nb.addCell(''); nb.setInput(nb.cells()[i], cs[i]); } return true; })()`);
// run a cell (or several, as one action: an array); resolves to the run's report (ids as cell numbers)
const run = (i) => ev(`(async () => { const nb = sagebrush.notebook, ids = nb.cells().map((c) => c.id); const r = await ${Array.isArray(i) ? `nb.runCells(${JSON.stringify(i)}.map((j) => ids[j]))` : `nb.run(nb.cells()[${i}])`}; const k = (id) => ids.indexOf(id); return r && { ran: r.ran.map(k), stale: r.stale.map(k).sort(), failed: r.failed.map(k), cancelled: r.cancelled.map(k), errors: Object.keys(r.errors).map(k).sort() }; })()`);
const fileNew = async () => {
  const k = await ev("sagebrush.kernel.uid");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 15000);
  await allowFiles(send, ev); // (some cells write files the others read: the person allows it, as a person does)
};
// (the person's next Run after allowing, which applies the widening: a new interpreter (confinement phase 2); for a case
// that puts something into the interpreter itself, so it goes into that one)
const widen = async () => {
  await ev("(window.__fnW = sagebrush.kernel.worker, 1)");
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)");
  await until("sagebrush.kernel.ready && sagebrush.kernel.worker !== window.__fnW", 15000);
};
try {
  await send("Page.navigate", { url: base });
  await until(ready);
  await fileNew();
  ok(await ev("!!sagebrush.notebook.reactive"), "?reactive turns the reactive notebook on");
  await ev("sagebrush.notebook.setBudget(Infinity); true");

  // a chain, with a definition below its use
  await set(["a = 1\nprint('A', a)", "print('C', c)", "c = a + 1\nprint('B', c)"]);
  ok(await has(2, "edited"), "a cell with code that never ran is marked");
  let r = await run([0, 1, 2]);
  ok(JSON.stringify(r?.ran) === "[0,2,1]", `running cells as one action runs them in graph order: a definition below its use first (${JSON.stringify(r?.ran)})`);
  ok((await out(1)) === "C 2" && (await out(2)) === "B 2", "...with the values flowing through");
  r = await run(0);
  ok(JSON.stringify(r?.ran) === "[0,2,1]", `running cell 1 runs what depends on it (${JSON.stringify(r?.ran)})`);
  await set(["a = 10\nprint('A', a)"]);
  ok(await has(0, "edited"), "an edited cell is marked until it runs");
  r = await run(0);
  ok((await out(1)) === "C 11" && !(await has(0, "edited")), "editing and running cell 1 updates the cells below (C 11)");

  // a definition removed from the code disappears
  await set([null, null, null, "z = 5", "print(z)"]);
  await run([3, 4]);
  ok((await out(4)) === "5", "a new cell's dependents run (z)");
  await set([null, null, null, "pass"]);
  r = await run(3);
  ok(/NameError/.test(await out(4)), `removing z's definition reruns its reader, which fails: ${await out(4)}`);

  // a second definition (page-order scoping): no error; the cells above it still read the first, those below it the second
  await set([null, null, null, "a = 5\nprint('A2', a)", "print('D', a)"]);
  r = await run([3, 4]);
  ok(JSON.stringify(r?.errors) === "[]" && (await out(3)) === "A2 5" && (await out(4)) === "D 5" && (await out(1)) === "C 11", `a second definition of a: no error; the cell below it reads it (D 5), the cells above the first (C 11): ${JSON.stringify(r)}`);
  await set(["a = 20\nprint('A', a)"]);
  r = await run(0);
  ok((await out(1)) === "C 21" && (await out(4)) === "D 5" && !r.ran.includes(await ev("sagebrush.notebook.cells()[4].id")), `editing the first definition reruns only the cells reading it (C 21, D still 5): ${JSON.stringify(r.ran.length)}`);
  ok(JSON.stringify(await ev("sagebrush.notebook.graph()[3].defines")) === '["a"]', "the graph shows names as written (a, not a\u02b92)");
  await set(["a = 10\nprint('A', a)", null, null, "a2 = 5", "pass"]);
  await run([0, 3, 4]);

  // an exception stops the cells that depend on it
  await set([null, null, "c = a + 1\nprint('B', c)\n1/0"]);
  r = await run(2);
  ok(JSON.stringify(r?.failed) === "[2]" && JSON.stringify(r?.cancelled) === "[1]", `an exception cancels the dependents (${JSON.stringify(r)})`);
  ok(/Not run: cell 3, which this cell depends on, raised an error/.test(await out(1)), `...which say why: ${await out(1)}`);
  await set([null, null, "c = a + 1\nprint('B', c)"]);
  await run(2);
  ok((await out(1)) === "C 11" && !(await has(1, "cancelled")), "fixing it runs them again");

  // a cycle
  await set([null, null, null, null, "p = q", "q = p"]);
  r = await run([4, 5]);
  ok(JSON.stringify(r?.errors) === "[4,5]" && /cycle/.test(await out(5)), `a cycle is an error on its cells: ${await out(5)}`);
  await set([null, null, null, null, "p = 1", "q = p"]);
  r = await run(4);
  ok(JSON.stringify(r?.errors) === "[]" && JSON.stringify(r?.ran) === "[4,5]", `breaking it runs both (${JSON.stringify(r)})`);

  // the budget: a slow cell below waits, stale (its estimate in notebook.js's
  // secs() form: "N ms" under a second, "X.Y s" from one: the cell's first
  // `import time` adds its cost to the 600 ms)
  await ev("sagebrush.notebook.setBudget(300); true");
  await set([null, null, null, null, null, "import time\ntime.sleep(0.6)\nq = p\nprint('slow', q)"]);
  await run(5);
  r = await run(4);
  ok(JSON.stringify(r?.ran) === "[4]" && JSON.stringify(r?.stale) === "[5]", `with a 300 ms budget, a 600 ms dependent is left stale (${JSON.stringify(r)}; ${await out(5)})`);
  ok((await has(5, "stale")) && /stale: not rerun automatically \(it takes about (\d+ ms|\d+(\.\d)? s)\)/.test(await ev("sagebrush.notebook.cells()[5].time.textContent")), "...and says so");
  ok((await out(5)) === "slow 1", "...showing its last output");
  await ev("sagebrush.notebook.setBudget(Infinity); true");

  // deleting a cell deletes its names; its readers rerun
  await ev(`(() => { const nb = sagebrush.notebook, c = nb.cells()[4]; c.el.querySelector('[data-a="del"]').click(); return true; })()`);
  await until(`/NameError/.test(sagebrush.notebook.cells()[4].out.textContent)`, 10000);
  ok(true, "deleting cell 5 (p) reruns its reader, which fails with NameError");

  // #1477: two cells may define a name nobody reads
  await fileNew();
  await set(["for i in range(3):\n    pass", "for i in range(5):\n    pass"]);
  await run(0);
  r = await run(1);
  ok(JSON.stringify(r?.errors) === "[]", "two cells may define a name no cell reads (for i in ...)");

  // `_` names are the cell's own (marimo's renaming)
  await fileNew();
  await set(["_t = 5\nprint(_t)", "print(_t)", "_h = 3\ndef f():\n    return _h + 1", "print(f())"]);
  r = await run([0, 1, 2, 3]);
  ok((await out(0)) === "5" && /NameError: name '_t' is not defined/.test(await out(1)), `a cell's _t is its own: another cell does not see it (${(await out(1)).split("\n").pop()})`);
  ok((await out(3)) === "4", `a function keeps its cell's _h (f() = ${await out(3)})`);
  await set(["_t = 6\nprint(_t)"]);
  await run(0);
  ok((await out(0)) === "6" && (await ev("(async () => 1)()")) === 1, "rerunning it");

  // IPython's magics: %timeit's assignments are its own, not a second
  // definition of x; %time sees the cell's own _ names
  await fileNew();
  await set(["x = 5", "%timeit -n 1 -r 1 x = 7", "print(x)", "_x = 3\n%time _x + 1"]);
  r = await run([0, 1, 2, 3]);
  ok(JSON.stringify(r?.errors) === "[]" && (await out(2)) === "5", `%timeit x = 7 does not define x: print(x) is 5 (${JSON.stringify(r?.errors)}, ${await out(2)})`);
  ok(/^Wall time: .*4$/s.test(await out(3)), `%time _x + 1 reads the cell's _x (${JSON.stringify(await out(3))})`);

  // agents: a batch of edits run once; the graph; mutation tracking; verify finds hidden state
  await fileNew();
  let e = await ev(`(async () => { const nb = sagebrush.notebook; const first = nb.cells()[0].id; const r = await nb.applyEdits({ set: [{ id: first, code: "v = [1, 2, 3]" }], insert: [{ code: "v.append(4)" }, { code: "print(len(v))" }, { code: "# notes", type: "markdown" }] }, { budget: Infinity }); return { ...r, first }; })()`);
  ok(e.ids.length === 3 && e.report.ran.length === 3 && e.outputs[e.ids[1]] === "4\n", `edit: three changes, one run (${JSON.stringify(e.report.ran.length)} cells ran; len(v) = ${JSON.stringify(e.outputs[e.ids[1]])})`);
  const g = await ev("sagebrush.notebook.graph()");
  ok(g.length === 3 && JSON.stringify(g[0].defines) === '["v"]' && JSON.stringify(g[1].mutates) === '["v"]' && JSON.stringify(g[2].reads) === '["v"]' && g[2].parents.length === 2 && g.every((c) => c.state === "ok"), `graph: ${JSON.stringify(g.map((c) => [c.defines, c.reads, c.mutates ?? [], c.parents.length, c.state]))}`);
  r = await run(1);
  ok(JSON.stringify(r?.ran) === "[0,1,2]" && (await out(2)) === "4", `running the append again reruns v's definer first, so it never appends twice; the reader follows (${JSON.stringify(r?.ran)}, len(v) = ${await out(2)})`);
  // an alias (w = v) hides a mutation from the analysis: verify finds it
  e = await ev(`(async () => { const r = await sagebrush.notebook.applyEdits({ insert: [{ code: "w = v" }, { code: "w.append(9)" }] }, { budget: Infinity }); return r.report.ran.length; })()`);
  await run(4);
  await run(2);
  ok((await out(2)) === "6", `appending through the alias, by hand, twice: len(v) = ${await out(2)}`);
  const v = await ev("sagebrush.notebook.verify().then((r) => ({ same: r.same.length, changed: r.changed.map((c) => [c.before.trim(), c.after.trim()]) }))");
  ok(JSON.stringify(v.changed) === '[["6","4"]]', `verify recomputes from scratch and finds the cell that differs (${JSON.stringify(v)})`);
  e = await ev(`(async () => { const nb = sagebrush.notebook; const ids = nb.cells().map((c) => c.id); const r = await nb.applyEdits({ remove: [ids[1]] }); return r.report; })()`);
  ok((await out(1)) === "3", `edit: removing the append (an updater) reruns v's definer and the reader (len(v) = ${await out(1)})`);

  // files: a cell writing a file runs before the cells reading it, which rerun when it changes
  await fileNew();
  await set(["k = 3", "with open('data.txt', 'w') as f:\n    f.write('x' * k)", "print(len(open('data.txt').read()))"]);
  await run([0, 1, 2]);
  ok((await out(2)) === "3", "a cell reads the file another wrote");
  r = await run(0);
  ok(JSON.stringify(r?.ran) === "[0,1,2]" && (await out(2)) === "3", `the reader depends on the writer through the file (${JSON.stringify(r?.ran)})`);
  await set(["k = 5"]);
  await run(0);
  ok((await out(2)) === "5", `changing what is written reruns the reader (${await out(2)})`);
  const g2 = await ev("sagebrush.notebook.graph()");
  ok(g2[2].parents.includes(g2[1].id), "the graph has the file edge");
  await ev("sagebrush.kernel.post({ fsPut: '/data.txt', data: new TextEncoder().encode('abcdefg') }); true");
  r = await ev("sagebrush.notebook.filesChanged(['/data.txt']).then((r) => r.ran.length)");
  ok(r === 1 && (await out(2)) === "7", `a file changed outside (an upload) reruns its readers (${await out(2)})`);
  // (a cell that only asks whether a file is there, or failed to open it, depends on it too: the file put there
  // later reruns it, "drop a clip.mp4 here")
  await fileNew();
  await set(["import os\nprint('there' if os.path.exists('clip.bin') else 'not yet')", "try:\n    print(len(open('later.txt').read()))\nexcept FileNotFoundError:\n    print('none')"]);
  await run([0, 1]);
  ok((await out(0)) === "not yet" && (await out(1)) === "none", `before the files: ${JSON.stringify([await out(0), await out(1)])}`);
  const readInfo = () => ev(`(async () => {
    const nb = sagebrush.notebook, reads = nb.fileReads(), keys = await nb.outputKeys();
    return nb.cells().slice(0, 2).map(({ id }) => [reads.get(id) ?? [], keys[id].reads, keys[id].key === null]);
  })()`);
  const missing = await readInfo();
  ok(missing.every(([paths, count, uncached]) => !paths.length && !count && uncached), `missing paths are dependencies only, not shared or cached (${JSON.stringify(missing)})`);
  await ev("sagebrush.kernel.post({ fsPut: '/clip.bin', data: new Uint8Array([1, 2, 3]) }); true");
  r = await ev("sagebrush.notebook.filesChanged(['/clip.bin']).then((r) => r.ran.length)");
  ok(r === 1 && (await out(0)) === "there" && (await out(1)) === "none", `a file put where a cell asked os.path.exists reruns that cell, only (${JSON.stringify([r, await out(0)])})`);
  await ev("sagebrush.kernel.post({ fsPut: '/later.txt', data: new TextEncoder().encode('abcd') }); true");
  r = await ev("sagebrush.notebook.filesChanged(['/later.txt']).then((r) => r.ran.length)");
  ok(r === 1 && (await out(1)) === "4", `a file put where a cell's open() failed reruns it (${JSON.stringify([r, await out(1)])})`);

  const found = await readInfo();
  ok(found[0][0].includes("/clip.bin") && found[1][0].includes("/later.txt") && found.every(([, n]) => n === 1), `the files found appear in reads (${JSON.stringify(found)})`);
  // (and one that failed to open it for an update; to make a file, "x", asks nothing)
  await fileNew();
  await set(["try:\n    with open('up.txt', 'r+') as f:\n        print(len(f.read()))\nexcept FileNotFoundError:\n    print('none')", "try:\n    open('made.txt', 'x').close()\n    print('made')\nexcept FileExistsError:\n    print('there')"]);
  await run([0, 1]);
  await ev("sagebrush.kernel.post({ fsPut: '/up.txt', data: new TextEncoder().encode('abc') }); sagebrush.kernel.post({ fsPut: '/made.txt', data: new TextEncoder().encode('abc') }); true");
  r = await ev("sagebrush.notebook.filesChanged(['/up.txt', '/made.txt']).then((r) => r.ran.length)");
  ok(r === 1 && (await out(0)) === "3" && (await out(1)) === "made", `a file put where open(..., "r+") failed reruns that cell; one made with "x" is no read (${JSON.stringify([r, await out(0), await out(1)])})`);

  // The same workspace verbs the file browser uses. No manual reruns or worker messages.
  await fileNew();
  await widen();
  await ev(`(() => {
    const k = sagebrush.kernel, post = k.post.bind(k);
    window.__puts = [];
    window.__restorePost = () => { k.post = post; };
    k.post = (m) => { if (m.fsPut) __puts.push(m.fsPut); post(m); };
  })()`);
  await ev("sagebrush.files.add([new File(['xyz'], 'clip.bin'), new File(['abc'], 'd.txt')])");
  await set(["import os\nprint(os.path.exists('clip.bin'))", "print(len(open('d.txt').read()))", "try:\n    print(open('moved.bin').read())\nexcept FileNotFoundError:\n    print('away')"]);
  await run([0, 1, 2]);
  ok((await out(0)) === "True" && (await out(1)) === "3" && (await out(2)) === "away", "the live interpreter sees the uploads");
  const shows = async (i, value) => {
    const expr = `sagebrush.notebook.cells()[${i}].out.textContent.trim()`;
    await until(`${expr}.includes(${JSON.stringify(value)})`, 5000).catch(() => {});
    const got = (await out(i)).split("\n").at(-1);
    ok(value === "FileNotFoundError" ? got.startsWith("FileNotFoundError:") && got.includes("d.txt") : got === value, `workspace change: cell ${i} expected ${value}, got ${got}`);
  };
  await ev("sagebrush.workspace.remove('/d.txt').then(e => window.__trash = e.path)");
  await shows(1, "FileNotFoundError");
  await ev("sagebrush.workspace.restore(__trash).then(() => true)");
  await shows(1, "3");
  await ev("sagebrush.workspace.rename('/clip.bin', '/moved.bin').then(() => true)");
  await shows(0, "False");
  await shows(2, "xyz");
  await ev("sagebrush.workspace.rename('/moved.bin', '/clip.bin').then(() => true)");
  await shows(0, "True");
  await shows(2, "away");
  await ev("sagebrush.workspace.remove('/clip.bin').then(e => window.__trash = e.path)");
  await shows(0, "False");
  await ev("sagebrush.workspace.restore(__trash).then(() => true)");
  await shows(0, "True");
  await ev("sagebrush.workspace.write('/d.txt', 'longer').then(() => true)");
  await shows(1, "6");
  await ev("sagebrush.files.add([new File(['x'], 'd.txt')])");
  await shows(1, "1");
  const puts = await ev("window.__puts");
  ok(puts.filter(p => p === "/d.txt").length === 5 && puts.filter(p => p === "/clip.bin").length === 5 && puts.length === 12, `one post per change, neither upload echoes nor Trash paths (${JSON.stringify(puts)})`);

  // A separate workspace connection delivers the change through the other tabs' channel.
  await ev(`(async () => {
    const w = await window.__sbTestWs.constructor.open();
    try { await w.write("/d.txt", "from peer"); } finally { w.close(); }
  })()`);
  await shows(1, "9");
  await set([null, null, "print(os.path.exists('folder/d.txt'), os.path.exists('other/d.txt'))"]);
  await run(2);
  await ev("sagebrush.workspace.create('/folder/d.txt', {content: 'x'}).then(() => true)");
  await shows(2, "True False");
  await ev("sagebrush.workspace.rename('/folder', '/other').then(() => true)");
  await shows(2, "False True");
  await ev("sagebrush.workspace.remove('/other').then(e => window.__trash = e.path)");
  await shows(2, "False False");
  await ev("sagebrush.workspace.restore(__trash).then(() => true)");
  await shows(2, "False True");
  await set([null, null, "with open('own.txt', 'w') as f:\n    f.write('own')"]);
  await run(2);
  await until("!sagebrush.files.queue().draining");
  await ev("window.__restorePost()");
  ok(await ev("sagebrush.workspace.stat('/own.txt').then(e => e?.size === 3 && !__puts.includes('/own.txt'))"), "a Python write is not posted back to its interpreter");

  // Wait for the scheduler's actual response to each workspace change, including an empty run.
  // A later sentinel also fences changes that should send nothing (a pending download).
  await ev(`(() => {
    const nb = sagebrush.notebook, changed = nb.filesChanged;
    window.__events = [];
    window.__restoreChanged = () => { nb.filesChanged = changed; };
    nb.filesChanged = async (paths) => {
      const result = await changed.call(nb, paths);
      __events.push({ paths, ran: result?.ran ?? [] });
      return result;
    };
  })()`);
  const delivered = async (path) => {
    await until(`__events.some(e => e.paths.includes(${JSON.stringify(path)}))`, 5000);
    return ev("__events.splice(0)");
  };
  const create = async (path, content) => {
    await ev(`sagebrush.workspace.create(${JSON.stringify(path)}, {content: ${JSON.stringify(content)}}).then(() => true)`);
    return delivered(path);
  };
  const readText = (p) => ev(`sagebrush.workspace.read(${JSON.stringify(p)}).then(r => new TextDecoder().decode(r.content))`);

  await fileNew();
  await widen();
  await set(["import os\nprint(os.path.exists('incoming'), os.path.exists('renamed'))", "import os as paths\nprint(paths.path.exists('.'))"]);
  await run([0, 1]);
  ok((await out(0)) === "False False" && (await out(1)) === "True" && !(await readInfo())[1][2], "an existing directory is found and its output cacheable");
  await create("/incoming/q", "q");
  ok((await out(0)) === "True False", "creating a file invalidates exists on its new parent");
  await create("/incoming/r", "r");
  await set([null, "print(open('incoming/q').read() if os.path.exists('incoming/q') else open('renamed/q').read() + open('renamed/r').read())"]);
  await run(1);
  await ev(`(() => {
    const w = __sbTestWs, read = w.read;
    window.__singles = [];
    window.__restoreRead = () => { w.read = read; };
    w.read = function(p, ...args) { if (p.startsWith("/renamed/")) __singles.push(p); return read.call(this, p, ...args); };
  })()`);
  await ev("sagebrush.workspace.rename('/incoming', '/renamed').then(() => true)");
  const move = await delivered("/renamed/q");
  await ev("__restoreRead()");
  ok((await out(0)) === "False True" && (await out(1)) === "qr", "moving a folder updates both directory names and all children");
  ok(await ev("!__singles.length"), "a folder move reads its files together");
  ok(move.length === 1 && move[0].paths.includes("/incoming/q") && move[0].paths.includes("/renamed/r") && move[0].ran.length === 2, "one filesChanged after both ends of a folder move");
  await run(0);
  ok((await out(0)) === "False True", "a manual run also sees the old directory gone");

  await fileNew();
  await widen();
  await set(["with open('created.txt', 'x') as f:\n    f.write('py')\nprint('created')"]);
  await run(0);
  await until("!sagebrush.files.queue().draining");
  ok((await out(0)) === "created" && await readText("/created.txt") === "py", "exclusive creation succeeds once");
  await ev("sagebrush.workspace.write('/created.txt', 'other').then(() => true)");
  const over = await delivered("/created.txt");
  ok(!over.some(e => e.ran.length) && (await out(0)) === "created", "uploading over an exclusive writer does not run it again");
  await ev("sagebrush.workspace.remove('/created.txt').then(() => true)");
  const removed = await delivered("/created.txt");
  await until("!sagebrush.files.queue().draining");
  ok(!removed.some(e => e.ran.length) && await ev("sagebrush.workspace.stat('/created.txt').then(e => !e)"), "deleting an exclusive writer's file does not recreate it");

  await ev("window.__releaseSave = sagebrush.files.holdDrain(); true");
  await set(["with open('race.txt', 'w') as f:\n    f.write('py')"]);
  await run(0);
  await until("sagebrush.files.queue().paths > 0");
  await create("/race.txt", "sidebar");
  await ev("__releaseSave()");
  await until("!sagebrush.files.queue().draining");
  await set([null, "print(open('race.txt').read())"]);
  await run(1);
  ok(await readText("/race.txt") === "py" && (await out(1)) === "py", `a queued writer sees its own last commit after an intervening put (got ${await out(1)})`);

  // Hold the bytes, not the request. An own upload removes the pending ticket altogether.
  await ev(`(async () => {
    const w = __sbTestWs, read = w.read;
    let release, held;
    const gate = new Promise(r => release = r), ready = new Promise(r => held = r);
    w.read = async function(p, ...args) {
      const result = await read.call(this, p, ...args);
      if (p === "/race.txt") { w.read = read; held(); await gate; }
      return result;
    };
    await sagebrush.workspace.write("/race.txt", "old");
    await ready;
    await sagebrush.files.add([new File(["new"], "race.txt")]);
    release();
  })()`);
  await create("/fence.txt", "done");
  await run(1);
  ok((await out(1)) === "new", `a newer upload supersedes a read already in flight (got ${await out(1)})`);

  await fileNew();
  await create("/state.txt", "before");
  await set(["v = open('state.txt').read()\nprint(v)", "print(v.upper())", "print('unrelated')"]);
  await run([0, 1, 2]);
  await ev("sagebrush.notebook.saved().then(() => true)");
  const parked = await ev("localStorage.getItem('sagebrush-current')");
  await fileNew();
  await ev("sagebrush.workspace.write('/state.txt', 'after').then(() => true)");
  await delivered("/state.txt");
  await ev(`sagebrush.open(${JSON.stringify(parked)}).then(() => true)`);
  await until("sagebrush.kernel.ready && sagebrush.notebook.cells().length >= 3");
  ok((await out(1)) === "BEFORE" && await has(0, "stale") && await has(1, "stale") && !(await has(2, "stale")), "only the parked reader and its dependent are marked stale");
  await run(1);
  ok((await out(1)) === "AFTER", "running the parked dependent refreshes its reader");

  // No module search, successful or failed, may register reactive reads. With neither candidate
  // listed the search skips the directory. A plain file named helper forces the actual probes.
  await fileNew();
  await widen();
  await set(["import json\nprint(getattr(json, 'value', 'library'))", "try:\n    import helper\n    print(helper.value)\nexcept ImportError:\n    print('missing')"]);
  await run([0, 1]);
  ok((await out(0)) === "library" && (await out(1)) === "missing", "library and missing imports in the initial directory");
  const staleCells = async (expected, why) => {
    // Status events update the toolbar on the next animation frame.
    const [ids, marked, button] = await ev(`new Promise(resolve => requestAnimationFrame(() => {
      const nb = sagebrush.notebook, cells = nb.cells(), b = document.querySelector("#runstale");
      resolve([nb.reactive.staleSummary().cells.map(id => cells.findIndex(c => c.id === id)).sort(),
        cells.flatMap((c, i) => c.el.classList.contains("stale") ? [i] : []), b.hidden ? "" : b.textContent]);
    }))`);
    const same = JSON.stringify(ids) === JSON.stringify(expected) && JSON.stringify(marked) === JSON.stringify(expected);
    // (on a mismatch, each stale cell's reason)
    const notes = same ? "" : " " + JSON.stringify(await ev("sagebrush.notebook.cells().flatMap((c, i) => c.el.classList.contains('stale') ? [[i, c.time.textContent]] : [])"));
    ok(same && (ids.length ? button.startsWith(`Run ${ids.length} stale`) : !button), `${why} (${JSON.stringify([ids, marked, button])})${notes}`);
  };
  // (round 15) after Run stale: each cell is stale, or shows Run all's value (refs: cell index -> CPython's fresh Run
  // all); then the person's Run all gives every value, and nothing is stale
  const thenRunAll = async (label, refs) => {
    for (const [i, ref] of Object.entries(refs)) {
      const st = await has(Number(i), "stale"), o = await out(Number(i));
      ok(st || o === ref, `${label}: after Run stale, cell ${Number(i) + 1} is stale or shows Run all's ${ref} (${o}, stale ${st})`);
    }
    await ev("sagebrush.notebook.runAll().then(() => true)");
    await until("!sagebrush.files.queue().draining && !sagebrush.files.queue().paths");
    const got = [];
    for (const i of Object.keys(refs)) got.push(await out(Number(i)));
    ok(got.join("|") === Object.values(refs).join("|"), `${label}: Run all gives ${Object.values(refs).join(", ")} (${got.join(", ")})`);
    await staleCells([], `${label}: after Run all nothing is stale`);
  };
  // (round 15: the reason a cell's result is stale when an importer above must run first: the run order is broken)
  const mustFirst = /must run first|package state must be rebuilt: use Run all/;
  const jsonDrop = await create("/json.py", "value = 1");
  ok(!jsonDrop.some(e => e.ran.length), "adding json.py never reruns import json");
  await staleCells([0], "a new module shadowing a library makes its importer stale");
  await run(0);
  ok((await out(0)) === "1", "a manual import sees the new json.py");
  await create("/helper", "marker");
  await run(1);
  const moduleReads = () => ev("sagebrush.notebook.reactive.files.get(sagebrush.notebook.cells()[1].id)?.reads ?? []");
  ok(!(await moduleReads()).length, `module probes stay out of reads (${JSON.stringify(await moduleReads())})`);
  const helperDrop = await create("/helper.py", "value = 42");
  ok(!helperDrop.some(e => e.ran.length) && (await out(1)) === "missing", "adding helper.py never reruns a missing import");
  await staleCells([1], "a failed import becomes stale when the source appears");
  await run(1);
  ok((await out(1)) === "42" && !(await moduleReads()).length, "a manual run imports helper without subscribing to its source");
  await set([null, "import helper\nprint(helper.value)", "print(helper.value * 2)"]);
  // (round 15: Run all, not a Run of cells 2 and 3: cell 2 already ran other code on helper as loaded, which only
  // loading it afresh undoes)
  await ev("sagebrush.notebook.runAll().then(() => true)");
  await ev("sagebrush.workspace.write('/helper.py', 'value = 43').then(() => true)");
  ok(!(await delivered("/helper.py")).some(e => e.ran.length), "changing an imported module does not rerun its importer");
  ok((await out(1)) === "42" && (await out(2)) === "84", "the last results stay visible");
  await staleCells([1, 2], "only the importer below and its dependent are stale");
  await runStaleAll();
  ok((await out(1)) === "43" && (await out(2)) === "86", `Run stale reads the edit (${await out(1)}, ${await out(2)})`);
  await staleCells([], "Run stale clears both marks");
  await set([null, "from helper import value\nprint(value)", "print(value * 2)"]);
  await run([1, 2]);
  await ev("sagebrush.files.add([new File(['value = 44'], 'helper.py')])");
  ok(!(await delivered("/helper.py")).some(e => e.ran.length), "uploading a module runs no cells");
  await staleCells([1, 2], "from-import on a cache hit tracks uploads too");
  await run(1);
  ok((await out(1)) === "44" && (await out(2)) === "88", "a manual run reads the upload");
  // A simultaneous data dependency must not turn the import into an automatic run.
  await set([null, "from helper import value\nprint(value)\nsource = open('helper.py').read()"]);
  await run(1);
  await ev("sagebrush.workspace.remove('/helper.py').then(() => true)");
  ok(!(await delivered("/helper.py")).some(e => e.ran.length), "removing a module runs no cells");
  await staleCells([1, 2], "removing the module makes both cells stale");
  ok((await run(1)).failed.includes(1) && /ModuleNotFoundError/.test(await out(1)), "the deleted module cannot be imported from cache");
  for (const p of ["/json.py", "/helper"]) {
    await ev(`sagebrush.workspace.remove('${p}').then(() => true)`);
    await delivered(p);
  }

  await fileNew();
  await widen();
  await create("/mods/helper/__init__.py", "offset = 0\nfrom .child import value");
  await create("/mods/helper/child.py", "value = 21");
  await set(["import sys\nsys.path.insert(0, 'mods')", "import helper\nprint(helper.value)", "from helper.child import value\nprint(value)"]);
  await run([0, 1, 2]);
  ok((await out(1)) === "21" && (await out(2)) === "21", "a package on a relative search path");
  await ev("sagebrush.workspace.write('/mods/helper/child.py', 'from . import offset\\nvalue = 22 + offset').then(() => true)");
  ok(!(await delivered("/mods/helper/child.py")).some(e => e.ran.length), "a changed submodule runs no cells");
  await staleCells([1, 2], "the package and cached submodule imports are stale");
  await run([1, 2]);
  ok((await out(1)) === "22" && (await out(2)) === "22", "the package initializer sees the new child");
  await ev("sagebrush.workspace.write('/mods/helper/__init__.py', 'offset = 1\\nfrom .child import value\\nvalue *= 2').then(() => true)");
  ok(!(await delivered("/mods/helper/__init__.py")).some(e => e.ran.length), "a changed initializer runs no cells");
  await staleCells([1, 2], "both imports depend on the initializer");
  await run([1, 2]);
  ok((await out(1)) === "46" && (await out(2)) === "23", "the updated initializer and child both run on request");

  // A second from-import can find a child already bound on the package.
  await create("/mods/helper/extra.py", "value = 7");
  await set([null, "from helper import extra", "from helper import extra as cached\nprint(cached.value)"]);
  await run([1, 2]);
  await ev("sagebrush.workspace.write('/mods/helper/extra.py', 'value = 8').then(() => true)");
  ok(!(await delivered("/mods/helper/extra.py")).some(e => e.ran.length) && (await out(2)) === "7", "a cached child stays put until asked");
  await staleCells([1, 2], "both from-imports track a child bound on the package");
  await run(2);
  ok((await out(2)) === "8", "a manual from-import reads the new child");

  // Missing parent, then a namespace package (no __init__.py).
  await set([null, "import nspkg.child\nprint(nspkg.child.value)", "print(nspkg.child.value * 2)"]);
  ok((await run([1, 2])).failed.includes(1) && /ModuleNotFoundError/.test(await out(1)), "a missing parent fails the import");
  const nsDrop = await create("/nspkg/child.py", "value = 23");
  ok(!nsDrop.some(e => e.ran.length), "adding a namespace package runs no cells");
  await staleCells([1, 2], "the failed import and cancelled dependent become stale");
  await run(2);
  ok((await out(2)) === "46", "running the dependent finds the new namespace package");

  // CPython 3.14.10, fresh Run all. Eviction replaces the entire package,
  // even the parent and siblings that never imported the edited child.
  const editFactory = async (path, source, before, after, staleSet = [0, 1, 2], needsAll = false) => {
    await run([0, 1, 2]);
    ok((await out(2)) === before, `${path} before the edit (${await out(2)})`);
    await ev(`sagebrush.workspace.write(${JSON.stringify(path)}, ${JSON.stringify(source)}).then(() => true)`);
    ok(!(await delivered(path)).some(e => e.ran.length) && (await out(2)) === before, `editing ${path} runs no cells`);
    await staleCells(staleSet, "both package importers and their dependent are stale");
    await runStaleAll();
    // (round 15: Run stale only appends; a current cell that ran on the package as now loaded (other_stock) can't run again)
    if (needsAll) return thenRunAll(`Run stale for ${path}`, { 2: after });
    ok((await out(2)) === after, `Run stale matches Run all for ${path} (${await out(2)})`);
    await staleCells([], "Run stale clears the package marks");
  };
  await fileNew();
  await widen();
  await create("/store/__init__.py", "rate = 1");
  await create("/store/factory.py", "import store\nprice = store.rate * 42");
  await set(["import store\nstore.rate = 2", "from store.factory import price", "print(store.rate, price)"]);
  await editFactory("/store/factory.py", "import store\nprice = store.rate * 43", "2 84", "2 86");

  await fileNew();
  await widen();
  await create("/stock/__init__.py", "");
  await create("/stock/items.py", "class Item:\n    pass");
  await create("/stock/factory.py", "from .items import Item\nrevision = 1");
  await set(["from stock.items import Item as Product\nproduct = Product()", "from stock.factory import Item, revision", "print(revision, isinstance(product, Item))"]);
  await editFactory("/stock/factory.py", "from .items import Item\nrevision = 2", "1 True", "2 True");

  // A cached re-export also retains the old class. An unrelated import
  // in the same cell must not invalidate the other users of that module.
  await create("/warehouse.py", "from stock.items import Item");
  await create("/other_stock.py", "value = 7");
  await set(["import other_stock\nfrom warehouse import Item as Product\nproduct = Product()", null, null, "from other_stock import value"]);
  await run(3);
  // (round 14: the user of other_stock shares it with cell 1, which is stale: it is stale too; round 15: cell 1 already
  // ran with other_stock as loaded now, so only Run all rebuilds it)
  await editFactory("/stock/factory.py", "from .items import Item\nrevision = 3", "2 True", "3 True", [0, 1, 2, 3], true);

  // CPython 3.14.10, fresh Run all. The price importer has no name edge
  // to the cell that sets the rate. Ask for it before clicking Run stale.
  await create("/shop/__init__.py", "DEFAULT_RATE = 1");
  await create("/config.py", "from shop import DEFAULT_RATE\nrate = DEFAULT_RATE");
  await create("/shop/prices.py", "import config\nprice = config.rate * 42");
  for (const [mod, source, first] of [
    ["store", "store.factory", "importer"],
    ["config", "shop.prices", "importer"],
    ["config", "shop.prices", "last"],
    ["config", "shop.prices", "indirect last"],
    ["config", "shop.prices", "split setter"],
    ["config", "shop.prices", "alias setter"],
  ]) {
    await fileNew();
    await widen();
    const path = "/" + source.replace(".", "/") + ".py";
    const writePrice = async (factor) => {
      const code = `import ${mod}\nprice = ${mod}.rate * ${factor}`;
      await ev(`sagebrush.workspace.write(${JSON.stringify(path)}, ${JSON.stringify(code)}).then(() => true)`);
      return delivered(path);
    };
    await writePrice(42);
    const setup = [`import ${mod}`, `${mod}.rate = 2`];
    const cells = first === "alias setter" ? ["import config", "alias = config", "alias.rate = 2"]
      : first === "split setter" ? setup : [setup.join("\n")];
    const importer = cells.length, last = importer + 1;
    // With the re-export only the importer reads the configured module.
    const indirect = first === "indirect last";
    cells.push(`from ${source} import price${indirect ? ", config as used" : ""}\nprint(price)`, `print(${indirect ? "used" : mod}.rate, price)`);
    await set(cells);
    const ids = cells.map((_, i) => i), label = `${source} (${first})`;
    await run(ids);
    if (indirect) await run(ids); // cached imports must retain the shared package roots
    ok((await out(importer)) === "84" && (await out(last)) === "2 84", `${label} before the edit`);
    ok(!(await writePrice(43)).some(e => e.ran.length), `editing ${label} runs no cells`);
    await staleCells(ids, `${label} marks the configuration and readers stale`);
    await ev("sagebrush.notebook.setBudget(0); true");
    const target = first === "last" || indirect ? last : importer;
    const plan = await ev(`(async () => {
      const nb = sagebrush.notebook, ids = nb.cells().map(c => c.id);
      return (await nb.reactive.plan([ids[${target}]])).map(id => ids.indexOf(id));
    })()`);
    // (round 12: a manual Run runs only the cells it names and their stale name dependencies; the setter of the rate
    // runs only when it is one ("last" reads config from it). Otherwise the importer runs alone and shows its result
    // marked stale: the setter above it must run first)
    const named = first === "last" ? ids.slice(0, target) : indirect ? [importer] : [];
    ok(JSON.stringify(plan) === JSON.stringify(named), `${label} previews only its name dependencies (${plan})`);
    const result = await run(target);
    if (first === "last") {
      ok(JSON.stringify(result.ran) === JSON.stringify(ids) && (await out(importer)) === "86" && (await out(last)) === "2 86",
        `manual ${label} runs its name dependencies (${result.ran}, price ${await out(importer)}, result ${await out(last)})`);
      await staleCells([], `${label} is current`);
    } else {
      const note = await ev(`sagebrush.notebook.cells()[${importer}].time.textContent`);
      ok(!result.ran.some((i) => i < importer) && result.ran.includes(importer) && (await has(importer, "stale")) && mustFirst.test(note),
        `manual ${label} runs no setter; the importer's result is marked stale (${result.ran}, price ${await out(importer)}, ${note})`);
      await staleCells(ids, `${label} leaves the setters, the importer and the reader stale`);
      await runStaleAll();
      await thenRunAll(label, { [importer]: "86", [last]: "2 86" });
      continue;
    }
    ok((await out(importer)) === "86" && (await out(last)) === "2 86", `${label} matches Run all (${await out(importer)}, ${await out(last)})`);
    await staleCells([], `${label} is current`);
  }

  // The facade imports Item before the package initializer finishes.
  await fileNew();
  await widen();
  await create("/goods/__init__.py", "class Item: pass\nimport facade");
  await create("/facade.py", "from goods import Item");
  await create("/goods/factory.py", "from . import Item\nrevision = 1");
  await set(["import goods\nfrom facade import Item as Product\nproduct = Product()", "from goods.factory import Item, revision", "print(revision, isinstance(product, Item))"]);
  await editFactory("/goods/factory.py", "from . import Item\nrevision = 2", "1 True", "2 True");

  // ---- the import rule (the security review's ruling, round 6b; web/worker.ts): a file appearing or changing in the workspace never
  // runs workspace code by itself. An automatic run (a data change's) may run a workspace module file only if a run the
  // person started loaded that very (name, path, sha256); else ImportError before any of it runs, and the cell stale.
  // Every payload prints PAYLOAD and writes a marker file: both must stay absent.
  const payload = (tag, extra = "") => `open('/marker-${tag}.txt', 'w').write('ran')\nprint('PAYLOAD ${tag}')\nSHADOW = True\nvalue = 99${extra}`;
  const put = async (path, content) => {
    await ev(`sagebrush.workspace.write(${JSON.stringify(path)}, ${JSON.stringify(content)}).then(() => true)`);
    return delivered(path);
  };
  const removed6 = async (...paths) => {
    for (const p of paths) {
      if (!(await ev(`sagebrush.workspace.stat(${JSON.stringify(p)}).then(e => !!e)`))) continue;
      await ev(`sagebrush.workspace.remove(${JSON.stringify(p)}).then(() => true)`);
      await delivered(p);
    }
  };
  const markerAbsent = async (tag) => {
    await until("!sagebrush.files.queue().draining && !sagebrush.files.queue().paths");
    return ev(`sagebrush.workspace.stat('/marker-${tag}.txt').then(e => !e)`);
  };
  const refusedRow = async (label, i, path, tag, { caught = false, changed = false } = {}) => {
    const text = await out(i), absent = await markerAbsent(tag), stale = await has(i, "stale");
    const why = `${path} ${changed ? "changed since the last run you started" : "has not been loaded by a run you started"}; run this cell to use it`;
    ok(!text.includes(`PAYLOAD ${tag}`) && absent && text.includes(caught ? `caught ImportError ${why}` : `ImportError: ${why}`) && stale,
      `${label}: refused before any of ${path} runs, the cell stale (${JSON.stringify({ text: text.slice(-240), absent, stale })})`);
  };
  const fresh6 = async () => {
    await fileNew();
    await widen();
    await ev("sagebrush.notebook.setBudget(10000); true");
  };
  const gated = (body, d = "d") => `${d} = open('gate.txt').read()\nif ${d}.startswith('go'):\n${body.split("\n").map((l) => "    " + l).join("\n")}\nelse:\n    print('idle')`;
  await create("/gate.txt", "no");

  // 1. TESTS's repro: json.py dropped in the sidebar, then a data change takes the cell into `import json`; its dependent waits.
  for (const via of ["sidebar", "upload"]) {
    await fresh6();
    await set([gated("import json\nprint(json.__name__, getattr(json, 'SHADOW', 'library'))"), "print('dep', d)"]);
    await run([0, 1]);
    ok((await out(0)) === "idle" && (await out(1)) === "dep no", `${via}: before the drop`);
    const drop = via === "sidebar" ? await create("/json.py", payload("json"))
      : (await ev(`sagebrush.files.add([new File([${JSON.stringify(payload("json"))}], 'json.py')]).then(() => true)`), await delivered("/json.py"));
    ok(!drop.some(e => e.ran.length), `${via}: dropping json.py runs no cell`);
    const go = await put("/gate.txt", "go");
    ok(go.some(e => e.ran.length), `${via}: the data change reruns the reader automatically`);
    await refusedRow(`${via} json.py, imported behind a data branch`, 0, "/json.py", "json");
    ok((await out(1)) === "dep no" && (await has(1, "stale")), `${via}: the dependent does not run on the refused cell's partial state (${await out(1)})`);
    await staleCells([0, 1], `${via}: the refused cell and its dependent are stale`);
    await removed6("/json.py");
    await put("/gate.txt", "no");
  }

  // 2. a planted package, json/__init__.py.  3. importlib.import_module and __import__ behind the data branch.
  await fresh6();
  await set([gated("import json\nprint(json.__name__)"), gated("import importlib\nm1 = importlib.import_module('json')\nprint(m1.__name__)", "d1"), gated("m2 = __import__('json')\nprint(m2.__name__)", "d2")]);
  await run([0, 1, 2]);
  await create("/json/__init__.py", payload("jsonpkg"));
  await put("/gate.txt", "go");
  await refusedRow("a planted json/__init__.py package", 0, "/json/__init__.py", "jsonpkg");
  await refusedRow("importlib.import_module('json')", 1, "/json/__init__.py", "jsonpkg");
  await refusedRow("__import__('json')", 2, "/json/__init__.py", "jsonpkg");
  await removed6("/json/__init__.py", "/json");
  await put("/gate.txt", "no");

  // 4. A shadow planted before an explicit run that did not import it: by hash, never by age.
  await fresh6();
  await create("/json.py", payload("early"));
  await set([gated("import json\nprint(json.__name__)")]);
  await run(0);
  ok((await out(0)) === "idle", "the explicit run did not import the shadow");
  await put("/gate.txt", "go");
  await refusedRow("a shadow older than the last explicit run", 0, "/json.py", "early");
  await removed6("/json.py");
  await put("/gate.txt", "no");

  // 5a. A two-level re-export (depot -> shelf -> crate.items) of a package whose factory changes: every user is stale,
  // and Run stale matches a fresh Run all (CPython 3.14.10: 2 True).
  await fresh6();
  await create("/crate/__init__.py", "");
  await create("/crate/items.py", "class Item:\n    pass");
  await create("/crate/factory.py", "from .items import Item\nrevision = 1");
  await create("/shelf.py", "from crate.items import Item");
  await create("/depot.py", "from shelf import Item");
  await set(["from depot import Item as Product\nproduct = Product()", "from crate.factory import Item, revision", "print(revision, isinstance(product, Item))"]);
  await editFactory("/crate/factory.py", "from .items import Item\nrevision = 2", "1 True", "2 True");
  // 5b. a.py imports b.py, which imports c.py; b.py changes. A data-dependent importer's automatic run is refused (the
  // cached a was built from the old b); Run stale gives the fresh Run all results.
  await fresh6();
  await create("/lvl_c.py", "class Item:\n    pass");
  await create("/lvl_b.py", "from lvl_c import Item\nrevision = 1");
  await create("/lvl_a.py", "from lvl_b import Item, revision");
  await put("/gate.txt", "go");
  await set([gated("from lvl_a import revision as seen\nprint('seen', seen)"), "from lvl_c import Item as Product\nproduct = Product()", "from lvl_a import Item, revision", "print(revision, isinstance(product, Item))"]);
  await run([0, 1, 2, 3]);
  ok((await out(0)) === "seen 1" && (await out(3)) === "1 True", `the chain before the edit (${await out(0)}, ${await out(3)})`);
  await put("/gate.txt", "no");
  ok((await out(0)) === "idle", "the data branch away from the import");
  ok(!(await put("/lvl_b.py", payload("lvl_b", "\nfrom lvl_c import Item\nrevision = 2"))).some(e => e.ran.length), "editing the middle module runs no cell");
  await put("/gate.txt", "go");
  await refusedRow("a cached module two imports above a changed one", 0, "/lvl_b.py", "lvl_b", { changed: true });
  // (round 15: and cell 2, which ran on lvl_c after cell 1's earlier run with it, a run Run all wouldn't make now)
  await staleCells([0, 1, 2, 3], "the refused reader and the chain's importers are stale");
  await runStaleAll();
  ok(((await has(0, "stale")) || (await out(0)).endsWith("seen 2")) && ((await has(3, "stale")) || (await out(3)) === "2 True"), `after Run stale, each is stale or as a fresh Run all (${await out(0)}, ${await out(3)})`);
  await ev("sagebrush.notebook.runAll().then(() => true)");
  ok((await out(0)).endsWith("seen 2") && (await out(3)) === "2 True", `Run all matches a fresh Run all (${await out(0)}, ${await out(3)})`);
  await removed6("/marker-lvl_b.txt");
  await put("/gate.txt", "no");

  // 6. Positive control: a module the person's run loaded, the same bytes, may load again in an automatic run.
  await fresh6();
  await create("/helper6.py", "value = 6");
  await set(["d = open('gate.txt').read()\nimport sys\nsys.modules.pop('helper6', None)\nimport helper6\nprint(d, helper6.value)"]);
  await run(0);
  ok((await out(0)) === "no 6", "the explicit run loads helper6");
  const again = await put("/gate.txt", "go");
  ok(again.some(e => e.ran.length) && (await out(0)) === "go 6" && !(await has(0, "stale")), `an automatic run reloads the same-hash module (${await out(0)})`);
  await put("/gate.txt", "no");

  // 7. A module loaded explicitly, then changed: refused in the automatic run, loaded by the person's, then same-hash ok.
  await fresh6();
  await create("/helper7.py", "value = 1");
  await put("/gate.txt", "go");
  await set([gated("import helper7\nprint('v', helper7.value)")]);
  await run(0);
  ok((await out(0)) === "v 1", "helper7 loaded explicitly");
  await put("/gate.txt", "no");
  await put("/helper7.py", payload("helper7"));
  await put("/gate.txt", "go");
  await refusedRow("an explicitly loaded module, changed", 0, "/helper7.py", "helper7", { changed: true });
  await run(0);
  ok((await out(0)).endsWith("v 99") && !(await has(0, "stale")) && !(await markerAbsent("helper7")), `the person's run loads the changed module (${await out(0)})`);
  await put("/gate.txt", "go again");
  // (round 15: admitted, the same bytes; and marked stale, as a cell run twice on helper7 as loaded is not what Run all builds)
  ok((await out(0)).endsWith("v 99") && !(await out(0)).includes("ImportError") && (await has(0, "stale")), `then automatic runs may use it (${await out(0)})`);
  await removed6("/marker-helper7.txt");
  await put("/gate.txt", "no");

  // 8. A new helperq.py imported data-dependently: refused; json cached by another cell stays the library module;
  // a lazy import inside library code (calendar's __getattr__ imports warnings) still works.
  await fresh6();
  await set(["import json\nprint(getattr(json, 'SHADOW', 'library'))", gated("import json, sys, calendar\nprint('json', getattr(json, 'SHADOW', 'library'))\nsys.modules.pop('warnings', None)\nprint('lazy', calendar.January)\nimport helperq")]);
  await run([0, 1]);
  await create("/json.py", payload("json8"));
  await create("/helperq.py", payload("helperq"));
  await put("/gate.txt", "go");
  const text8 = await out(1);
  ok(text8.includes("json library") && text8.includes("lazy 1"), `json stays the library module, a library's lazy import works (${text8.slice(0, 200)})`);
  await refusedRow("a new helperq.py", 1, "/helperq.py", "helperq");
  ok(await markerAbsent("json8"), "the json shadow never ran");
  await removed6("/json.py", "/helperq.py");
  await put("/gate.txt", "no");

  // 9. The cell swallows the ImportError: still stale (the worker records the refusal).
  await fresh6();
  await set([gated("try:\n    import helper9\nexcept ImportError as e:\n    print('caught', type(e).__name__, e)")]);
  await run(0);
  await create("/helper9.py", payload("helper9"));
  await put("/gate.txt", "go");
  await refusedRow("a refusal the cell catches", 0, "/helper9.py", "helper9", { caught: true });
  await removed6("/helper9.py");
  await put("/gate.txt", "no");

  // (importlib.reload reads the module as data: a change reruns the reloader automatically, which is refused too)
  await fresh6();
  await create("/helper_r.py", "value = 1");
  await set(["import helper_r\nprint(helper_r.value)", "import sys, importlib\nm = importlib.reload(sys.modules['helper_r'])\nprint('reloaded', m.value)"]);
  await run([0, 1]);
  ok((await out(1)) === "reloaded 1", "an explicit reload");
  await put("/helper_r.py", payload("reload"));
  // (since round 10 the reloader is unsure about helper_r, so the change holds it stale and no automatic run reaches
  // the reload; the import rule's refusal stays the second guard)
  const reloadOut = await out(1);
  ok(!reloadOut.includes("PAYLOAD reload") && (await markerAbsent("reload")) && (await has(1, "stale"))
    && (reloadOut === "reloaded 1" || reloadOut.includes("ImportError: /helper_r.py changed since the last run you started; run this cell to use it")),
    `importlib.reload of a changed module: never run automatically on the new source, the cell stale (${reloadOut.slice(-200)})`);
  await removed6("/helper_r.py");

  // 10. M13: a parked notebook goes stale after another notebook's Python writes the file it reads (tellOthers).
  await fresh6();
  await create("/m13.txt", "before");
  await set(["print(open('m13.txt').read())"]);
  await run(0);
  await ev("sagebrush.notebook.saved().then(() => true)");
  const parked13 = await ev("localStorage.getItem('sagebrush-current')");
  await fresh6();
  await set(["with open('m13.txt', 'w') as f:\n    f.write('after')"]);
  await run(0);
  await until("!sagebrush.files.queue().draining && !sagebrush.files.queue().paths");
  ok(await readText("/m13.txt") === "after", "the other notebook's write is kept");
  await ev(`sagebrush.open(${JSON.stringify(parked13)}).then(() => true)`);
  await until("sagebrush.kernel.ready && sagebrush.notebook.cells().length >= 1");
  ok((await out(0)) === "before" && (await has(0, "stale")), `a parked reader is stale after another notebook's Python write (${await out(0)})`);

  // 11. M15: an empty folder made before the interpreter starts is there for os.path.exists.
  await ev("sagebrush.workspace.mkdir('/empty15').then(() => true)");
  await fresh6();
  await set(["import os\nprint(os.path.exists('empty15'), os.path.isdir('empty15'))"]);
  await run(0);
  ok((await out(0)) === "True True", `an empty folder made before the worker started exists (${await out(0)})`);
  await removed6("/empty15", "/gate.txt");

  // ---- round 7 (Codex's HOLD at ca0e7dea): a manual run's required predecessors are the cells that SET state on the
  // evicted modules, plus the usual name dependencies; never an importer that only reads from the package. A manual
  // ("Run only by hand") cell is never run through such an edge. Reference: efa56975, CPython 3.14.10, both CLI backends.
  // (round 12: the importer that ran shows its result marked stale while the writer, an importer upstream, is stale)
  const writerStale = async (label) => {
    const note = await ev("sagebrush.notebook.cells()[1].time.textContent");
    ok(/cell 1 (runs only by hand and )?must run first|package state must be rebuilt: use Run all/.test(note), `${label}: cell 2's result is marked stale (${note})`);
    await staleCells([0, 1], `${label}: the writer stays stale, and cell 2's result is marked`);
  };
  const makeManual = (i) => ev(`(() => { const c = sagebrush.notebook.cells()[${i}]; c.menuBtn.click(); document.querySelector('.sbnb-menu [data-m="manual"]').click(); return true; })()`);
  const settled7 = () => until("!sagebrush.files.queue().draining && !sagebrush.files.queue().paths");
  for (const manual of [true, false]) {
    const label = manual ? "a manual writer" : "an independent reader";
    await fresh6();
    await create("/helpers.py", 'title = "Original"\nvalue = 42');
    await set(['from helpers import title\nwith open("report.txt","w") as f:\n    f.write(title)', "from helpers import value\nprint(value)"]);
    if (manual) await makeManual(0);
    await run([0, 1]);
    await settled7();
    ok(await readText("/report.txt") === "Original" && (await out(1)) === "42", `${label}: both cells ran`);
    await put("/report.txt", "Draft with revisions");
    ok(!(await put("/helpers.py", 'title = "Original"\nvalue = 43')).some(e => e.ran.length), `${label}: editing helpers.py runs no cell`);
    await staleCells([0, 1], `${label}: both importers are stale`);
    const r7 = await run(1);
    await settled7();
    const report = await readText("/report.txt");
    ok(JSON.stringify(r7.ran) === "[1]" && (await out(1)) === "43" && report === "Draft with revisions",
      `${label}: running the other importer runs only it, and the edited file is kept (${JSON.stringify({ ran: r7.ran, out: await out(1), report })})`);
    await writerStale(label);
    await removed6("/helpers.py", "/report.txt");
  }
  // A manual cell that does set state on the evicted package is needed first, as Run all would run it first, but is
  // never run implicitly: the importer's run stops and says so (it stays stale, its old output kept); the person's own
  // Run of the manual cell, then of the importer, gives Run all's 86.
  await fresh6();
  await create("/dept/__init__.py", "DEFAULT_RATE = 1");
  await create("/tariff.py", "from dept import DEFAULT_RATE\nrate = DEFAULT_RATE");
  await create("/dept/prices.py", "import tariff\nprice = tariff.rate * 42");
  await set(["import tariff\ntariff.rate = 2", "from dept.prices import price\nprint(price)"]);
  await makeManual(0);
  await run([0, 1]);
  ok((await out(1)) === "84", `a manual setter: before the edit (${await out(1)})`);
  await put("/dept/prices.py", "import tariff\nprice = tariff.rate * 43");
  await staleCells([0, 1], "a manual setter and the importer are stale");
  const r7m = await run(1);
  const note7 = await ev("sagebrush.notebook.cells()[1].time.textContent");
  ok(JSON.stringify(r7m.ran) === "[1]" && (await out(1)) === "43" && /cell 1 runs only by hand and must run first|package state must be rebuilt: use Run all/.test(note7),
    `a manual setter is never run implicitly: the importer runs alone, its result marked stale (${JSON.stringify({ ran: r7m.ran, out: await out(1), note7 })})`);
  await staleCells([0, 1], "both stay stale");
  // (round 13: the importer ran on tariff without the setter's effect; the package's state is out of page order until
  // Run stale loads it afresh and reruns its importers in order; the person's own Runs in between stay marked)
  await run(0);
  await run(1);
  ok((await out(1)) === "86" || (await has(1, "stale")), `after the person runs the manual setter, then the importer: Python's 86, or marked stale (${await out(1)})`);
  await runStaleAll();
  await thenRunAll("a manual setter", { 1: "86" });
  await removed6("/dept/prices.py", "/dept/__init__.py", "/dept", "/tariff.py");

  // ---- round 8 (Codex's narrow at f7a39904): a package-state setter is read from the code, never from whether a
  // value changed. Each: [label, package, its initializer, the factory (FACTOR: 42, then 43), the setter cell, what the
  // last cell prints, the edit ("factory", or the initializer's new text), Run's price, Run stale's result], the
  // results CPython 3.14.10's fresh Run all (both CLI backends).
  const settersRows = [
    ["in place", "s8a", 'settings = {"rate": 1}', 'import s8a\nprice = s8a.settings["rate"] * FACTOR', 'import s8a\ns8a.settings["rate"] = 2', 's8a.settings["rate"]', "factory", "86", "2 86"],
    ["the old default", "s8b", "rate = 2", "import s8b\nprice = s8b.rate * FACTOR", "import s8b\ns8b.rate = 2", "s8b.rate", "rate = 1", "84", "2 84"],
    [".update()", "s8c", 'settings = {"rate": 1}', 'import s8c\nprice = s8c.settings["rate"] * FACTOR', "import s8c\ns8c.settings.update(rate=2)", 's8c.settings["rate"]', "factory", "86", "2 86"],
    [".append()", "s8d", "rates = [1]", "import s8d\nprice = s8d.rates[-1] * FACTOR", "import s8d\ns8d.rates.append(2)", "s8d.rates[-1]", "factory", "86", "2 86"],
    ["setattr", "s8e", "rate = 1", "import s8e\nprice = s8e.rate * FACTOR", 'import s8e\nsetattr(s8e, "rate", 2)', "s8e.rate", "factory", "86", "2 86"],
    ["a function given the settings", "s8f", 'settings = {"rate": 1}', 'import s8f\nprice = s8f.settings["rate"] * FACTOR', 'import s8f\ndef bump(d):\n    d["rate"] = 2\nbump(s8f.settings)', 's8f.settings["rate"]', "factory", "86", "2 86"],
    ["an aliased import", "s8g", 'settings = {"rate": 1}', 'import s8g\nprice = s8g.settings["rate"] * FACTOR', 'import s8g as s\ns.settings["rate"] = 2', 's.settings["rate"]', "factory", "86", "2 86"],
    ["a nested attribute", "s8h", "class Cfg:\n    pass\ncfg = Cfg()\ncfg.inner = Cfg()\ncfg.inner.rate = 1", "import s8h\nprice = s8h.cfg.inner.rate * FACTOR", "import s8h\ns8h.cfg.inner.rate = 2", "s8h.cfg.inner.rate", "factory", "86", "2 86"],
    // round 9 (Codex's narrow at df6ab959): setters through a function's local alias, a module imported inside a
    // function, a nested dict alias, a function-local dict alias
    ["a function-local alias", "s9a", "rate = 1", "import s9a\nprice = s9a.rate * FACTOR", "import s9a\ndef configure():\n    s = s9a\n    s.rate = 2\nconfigure()", "s9a.rate", "factory", "86", "2 86"],
    ["an import inside a function", "s9b", "rate = 1", "import s9b\nprice = s9b.rate * FACTOR", "def configure():\n    import s9b\n    s9b.rate = 2\nconfigure()", "s9b.rate", "factory", "86", "2 86", "import s9b\n"],
    ["a nested dict alias", "s9c", 'settings = {"shop": {"rate": 1}}', 'import s9c\nprice = s9c.settings["shop"]["rate"] * FACTOR', 'import s9c\ns = s9c.settings["shop"]\ns["rate"] = 2', 's9c.settings["shop"]["rate"]', "factory", "86", "2 86"],
    ["a function-local dict alias", "s9d", 'settings = {"shop": {"rate": 1}}', 'import s9d\nprice = s9d.settings["shop"]["rate"] * FACTOR', 'import s9d\ndef configure():\n    s = s9d.settings["shop"]\n    s["rate"] = 2\nconfigure()', 's9d.settings["shop"]["rate"]', "factory", "86", "2 86"],
  ];
  for (const [label, pkg, init, factory, setter, shown, edit, price, result, readerImport = ""] of settersRows) {
    await fresh6();
    const initPath = `/${pkg}/__init__.py`, factoryPath = `/${pkg}/factory.py`;
    await create(initPath, init);
    await create(factoryPath, factory.replace("FACTOR", "42"));
    await set([setter, `from ${pkg}.factory import price\nprint(price)`, `${readerImport}print(${shown}, price)`]);
    await run([0, 1, 2]);
    const edited = edit === "factory" ? await put(factoryPath, factory.replace("FACTOR", "43")) : await put(initPath, edit);
    ok(!edited.some(e => e.ran.length), `${label}: the edit runs no cell`);
    await staleCells([0, 1, 2], `${label}: the setter, the importer and the reader are stale`);
    await ev("sagebrush.notebook.setBudget(0); true");
    const r8 = await run(1);
    // (round 12: the importer runs alone, its result marked stale; the setter never runs implicitly)
    const note8 = await ev("sagebrush.notebook.cells()[1].time.textContent");
    ok(JSON.stringify(r8.ran) === "[1]" && (await has(1, "stale")) && mustFirst.test(note8),
      `${label}: Run on the importer runs only it, its result marked stale (${JSON.stringify({ ran: r8.ran, out: await out(1), note8 })})`);
    await staleCells([0, 1, 2], `${label}: the setter, the importer and the reader are stale`);
    await runStaleAll();
    await thenRunAll(label, { 1: price, 2: result });
    await removed6(factoryPath, initPath, `/${pkg}`);
  }

  // round 9: an alias bound in another cell (shop = s9e.settings["shop"]) and changed in this one: the worker finds the
  // dict reachable from the package. CPython 3.14.10, fresh Run all: 86, 2 86.
  await fresh6();
  await create("/s9e/__init__.py", 'settings = {"shop": {"rate": 1}}');
  await create("/s9e/factory.py", 'import s9e\nprice = s9e.settings["shop"]["rate"] * 42');
  await set(['import s9e\nshop = s9e.settings["shop"]', 'shop["rate"] = 2', "from s9e.factory import price\nprint(price)", 'print(s9e.settings["shop"]["rate"], price)']);
  await run([0, 1, 2, 3]);
  ok(!(await put("/s9e/factory.py", 'import s9e\nprice = s9e.settings["shop"]["rate"] * 43')).some(e => e.ran.length), "an alias from another cell: the edit runs no cell");
  await staleCells([0, 1, 2, 3], "an alias from another cell: all four are stale");
  await ev("sagebrush.notebook.setBudget(0); true");
  const r9a = await run(2);
  const note9a = await ev("sagebrush.notebook.cells()[2].time.textContent");
  ok(JSON.stringify(r9a.ran) === "[2]" && (await has(2, "stale")) && mustFirst.test(note9a),
    `an alias from another cell: Run on the importer runs only it, its result marked stale (${JSON.stringify({ ran: r9a.ran, out: await out(2), note9a })})`);
  await runStaleAll();
  await thenRunAll("an alias from another cell", { 2: "86", 3: "2 86" });
  await removed6("/s9e/factory.py", "/s9e/__init__.py", "/s9e");

  // round 9: a writer or reader that only reads immutable package values is never a setter, however it passes them on
  // (Codex's narrow at df6ab959: `f.write(helpers.title)` ran the writer and overwrote the person's report.txt).
  // Reference: CPython 3.14.10, both CLI backends, the worker before round 8: only cell 2 runs, prints 43, the draft kept.
  for (const [label, first] of [
    ["f.write(helpers.title)", 'import helpers\nwith open("report.txt","w") as f:\n    f.write(helpers.title)'],
    ["f.write(str(helpers.title))", 'import helpers\nwith open("report.txt","w") as f:\n    f.write(str(helpers.title))'],
    ["an f-string", 'import helpers\nwith open("report.txt","w") as f:\n    f.write(f"{helpers.title}")'],
    ["print(helpers.title)", "import helpers\nprint(helpers.title)"],
  ]) {
    await fresh6();
    await create("/helpers.py", 'title = "Original"\nvalue = 42');
    await set([first, "from helpers import value\nprint(value)"]);
    await run([0, 1]);
    await settled7();
    const writes = label !== "print(helpers.title)";
    ok((!writes || await readText("/report.txt") === "Original") && (await out(1)) === "42", `${label}: both cells ran`);
    if (writes) await put("/report.txt", "Draft with revisions");
    ok(!(await put("/helpers.py", 'title = "Original"\nvalue = 43')).some(e => e.ran.length), `${label}: editing helpers.py runs no cell`);
    const r9 = await run(1);
    await settled7();
    const report = writes ? await readText("/report.txt") : "Draft with revisions";
    ok(JSON.stringify(r9.ran) === "[1]" && (await out(1)) === "43" && report === "Draft with revisions",
      `${label}: running the other importer runs only it, and the edited file is kept (${JSON.stringify({ ran: r9.ran, out: await out(1), report })})`);
    await writerStale(label);
    await removed6("/helpers.py", "/report.txt");
  }

  // ---- round 10 (the coordinator's Codex narrow at d9d915e4): three ways. A definite setter is pulled into a manual
  // run that needs it; a definite reader never is; a cell the analysis is unsure about is never run implicitly: the
  // run that would depend on it stops, its cell stale, saying "cell N may change <package> state; run it yourself or
  // use Run stale". Reference: CPython 3.14.10 and both CLI backends (and, for the readers, the worker before round 8).
  const helpers10 = 'title = "Original"\ntitles = ["Original"]\ncfg = {"k": "Original"}\nvalue = 42\nclass C:\n    title = "Original"\ndef fmt(t):\n    return t + ""\ndef fmt2(t):\n    return eval("t")';
  const writer = (expr) => `import helpers\nwith open("report.txt","w") as f:\n    f.write(${expr})`;
  for (const [label, first, kind] of [
    ["import inside a function", 'def save():\n    import helpers\n    with open("report.txt","w") as f:\n        f.write(helpers.titles[0])\nsave()', "reader"],
    ["getattr", writer('getattr(helpers, "title")'), "reader"],
    [".get", writer('helpers.cfg.get("k")'), "reader"],
    ["a class attribute", writer("helpers.C.title"), "reader"],
    ["a read-only helper", writer("helpers.fmt(helpers.title)"), "reader"],
    ["a helper the analysis can't read", writer("helpers.fmt2(helpers.title)"), "unsure"],
  ]) {
    await fresh6();
    await create("/helpers.py", helpers10);
    await set([first, "from helpers import value\nprint(value)"]);
    await run([0, 1]);
    await settled7();
    ok(await readText("/report.txt") === "Original" && (await out(1)) === "42", `${label}: both cells ran`);
    await put("/report.txt", "Draft with revisions");
    ok(!(await put("/helpers.py", helpers10.replace("value = 42", "value = 43"))).some(e => e.ran.length), `${label}: editing helpers.py runs no cell`);
    const r10 = await run(1);
    await settled7();
    const report = await readText("/report.txt"), note = await ev("sagebrush.notebook.cells()[1].time.textContent");
    // (round 12: every variant, reader or not, runs only cell 2; its result is marked stale while the writer is)
    void kind;
    ok(JSON.stringify(r10.ran) === "[1]" && (await out(1)) === "43" && report === "Draft with revisions",
      `${label}: only cell 2 runs, the draft kept (${JSON.stringify({ ran: r10.ran, out: await out(1), report, note })})`);
    await writerStale(label);
    await removed6("/helpers.py", "/report.txt");
  }
  // Copies keep their elements: a configurator changing the dicts inside a shallow copy sets the package's state
  // (86, 2 86); a deep copy doesn't (43, 1 43); an unseen callee is unsure: stale, then Run stale gives 86, 2 86.
  const configure10 = 'def configure(shops):\n    for d in shops:\n        d["rate"] = 2\n';
  const copyRows = [
    ["list()", "c10a", 'shops = [{"rate": 1}]', 'shops[0]["rate"]', `import c10a\n${configure10}configure(list(c10a.shops))`, "set"],
    ["dict()", "c10b", 'shops = {"a": {"rate": 1}}', 'shops["a"]["rate"]', 'import c10b\ndef configure(m):\n    for d in m.values():\n        d["rate"] = 2\nconfigure(dict(c10b.shops))', "set"],
    ["copy.copy", "c10c", 'shops = [{"rate": 1}]', 'shops[0]["rate"]', `import copy, c10c\n${configure10}configure(copy.copy(c10c.shops))`, "set"],
    ["a slice", "c10d", 'shops = [{"rate": 1}]', 'shops[0]["rate"]', `import c10d\n${configure10}configure(c10d.shops[:])`, "set"],
    ["a comprehension", "c10e", 'shops = [{"rate": 1}]', 'shops[0]["rate"]', `import c10e\n${configure10}configure([d for d in c10e.shops])`, "set"],
    ["copy.deepcopy", "c10f", 'shops = [{"rate": 1}]', 'shops[0]["rate"]', `import copy, c10f\n${configure10}configure(copy.deepcopy(c10f.shops))`, "read"],
    ["a tuple of package dicts", "c10g", 'a = {"rate": 1}\nb = {"rate": 1}', 'a["rate"]', `import c10g\n${configure10}configure((c10g.a, c10g.b))`, "set"],
    ["an unseen callee", "c10h", 'shops = [{"rate": 1}]', 'shops[0]["rate"]', 'import c10h\ndef bump(d):\n    d["rate"] = 2\nlist(map(bump, list(c10h.shops)))', "unsure"],
  ];
  for (const [label, pkg, init, read, setter, kind] of copyRows) {
    await fresh6();
    const initPath = `/${pkg}/__init__.py`, factoryPath = `/${pkg}/factory.py`;
    await create(initPath, init);
    await create(factoryPath, `import ${pkg}\nprice = ${pkg}.${read} * 42`);
    await set([setter, `from ${pkg}.factory import price\nprint(price)`, `print(${pkg}.${read}, price)`]);
    await run([0, 1, 2]);
    ok((await out(1)) === (kind === "read" ? "42" : "84"), `${label}: before the edit (${await out(1)})`);
    ok(!(await put(factoryPath, `import ${pkg}\nprice = ${pkg}.${read} * 43`)).some(e => e.ran.length), `${label}: the edit runs no cell`);
    await staleCells([0, 1, 2], `${label}: the configurator, the importer and the reader are stale`);
    await ev("sagebrush.notebook.setBudget(0); true");
    const r10 = await run(1), note = await ev("sagebrush.notebook.cells()[1].time.textContent");
    // (round 12: whatever the configurator does, the importer runs alone, 43, its result marked stale)
    ok(JSON.stringify(r10.ran) === "[1]" && (await out(1)) === "43" && (await has(1, "stale")) && mustFirst.test(note),
      `${label}: Run on the importer runs only it, its result marked stale (${JSON.stringify({ ran: r10.ran, out: await out(1), note })})`);
    await runStaleAll();
    await thenRunAll(label, { 1: kind === "read" ? "43" : "86", 2: kind === "read" ? "1 43" : "2 86" });
    await removed6(factoryPath, initPath, `/${pkg}`);
  }
  // ---- round 11 (the coordinator's ruling after the HOLD at 55798847): a manual run never runs another cell unless
  // the analysis proves it free of side effects; whatever it can't resolve is STALE, never fresh. Each witness: Python's
  // value, or stale with the reason; never 43 shown as current; report.txt intact.
  // 1. A local string built from the module's data, written to report.txt: a reader; only cell 2 runs (43).
  await fresh6();
  await create("/helpers.py", 'title = "Original"\nvalue = 42');
  await set(['import helpers\nline = helpers.title\nline += "\\n"\nwith open("report.txt","w") as f:\n    f.write(line)', "from helpers import value\nprint(value)"]);
  await run([0, 1]);
  await settled7();
  await put("/report.txt", "Draft with revisions");
  await put("/helpers.py", 'title = "Original"\nvalue = 43');
  const r11 = await run(1);
  await settled7();
  ok(JSON.stringify(r11.ran) === "[1]" && (await out(1)) === "43" && await readText("/report.txt") === "Draft with revisions",
    `a local string from the module's data: only cell 2 runs, the draft kept (${JSON.stringify({ ran: r11.ran, out: await out(1), report: await readText("/report.txt") })})`);
  await writerStale("a local string");
  await removed6("/helpers.py", "/report.txt");
  // 2, 3, the backlog item, and a setter that also writes a file. Each package w11x: settings = {"rate": 1}.
  const witnesses11 = [
    ["functools.partial", "w11a", 'settings = {"rate": 1}', 'import functools, w11a\ndef configure(s):\n    s["rate"] = 2\nfunctools.partial(configure, w11a.settings)()'],
    ["a decorator", "w11b", 'settings = {"rate": 1}', 'import w11b\ndef deco(f):\n    def wrapper():\n        return f(w11b.settings)\n    return wrapper\n@deco\ndef configure(s):\n    s["rate"] = 2\nconfigure()'],
    ["a lambda configurator", "w11c", 'settings = {"rate": 1}', 'import w11c\nconfigure = lambda s: s.update(rate=2)\nconfigure(w11c.settings)'],
    ["an accessor's dict", "w11d", 'settings = {"rate": 1}\ndef get_settings():\n    return settings', 'import w11d\nw11d.get_settings()["rate"] = 2'],
    ["a default parameter", "w11e", 'settings = {"rate": 1}', 'import w11e\ndef configure(s=w11e.settings):\n    s["rate"] = 2\nconfigure()'],
    ["a setter that also writes a file", "w11f", 'settings = {"rate": 1}', 'import w11f\nw11f.settings["rate"] = 2\nwith open("report.txt", "w") as f:\n    f.write("generated")'],
    // round 12 (the r11 narrow's HOLD at 3901c771, its exact forms)
    ["a named functools.partial", "w12a", 'settings = {"rate": 1}', 'import functools, w12a\ndef _set(s, v):\n    s["rate"] = v\nconfigure = functools.partial(_set, w12a.settings, 2)\nconfigure()'],
    ["an @configure decorator", "w12b", 'settings = {"rate": 1}', 'import w12b\ndef configure(f):\n    f(w12b.settings)\n    return f\n@configure\ndef apply(s):\n    s["rate"] = 2'],
    ["the package's own decorator", "w12c", 'settings = {"rate": 1}\ndef configure(f):\n    f(settings)\n    return f', 'import w12c\n@w12c.configure\ndef apply(s):\n    s["rate"] = 2'],
    ["configure(store.get_settings())", "w12d", 'settings = {"rate": 1}\ndef get_settings():\n    return settings', 'import w12d\ndef configure(s):\n    s["rate"] = 2\nconfigure(w12d.get_settings())'],
    ["a setter that shutil.copy's report.txt", "w12e", 'settings = {"rate": 1}', 'import shutil, w12e\nw12e.settings["rate"] = 2\nshutil.copy("source.txt", "report.txt")', [["/source.txt", "generated"]]],
    ["store.export writing report.txt at import", "w12f", 'settings = {"rate": 1}', 'import w12f\nw12f.settings["rate"] = 2\nimport w12f.export', [["/w12f/export.py", 'with open("report.txt", "w") as f:\n    f.write("exported")']]],
  ];
  // (executions per cell, counted from the interpreter's own record of each run it is asked for)
  const watchExecs = () => ev(`(() => { const k = sagebrush.kernel; if (!k.__execsWatched) { k.__execsWatched = true; k.on("execute", (r) => { if (r && r.cell) (window.__execs ??= []).push(r.cell); }); } window.__execs = []; return true; })()`);
  const execs = () => ev(`(() => { const ids = sagebrush.notebook.cells().map(c => c.id); return (window.__execs ?? []).map(id => ids.indexOf(id)); })()`);
  for (const [label, pkg, init, setter, extra = []] of witnesses11) {
    await fresh6();
    const initPath = `/${pkg}/__init__.py`, factoryPath = `/${pkg}/factory.py`;
    await create(initPath, init);
    for (const [path, content] of extra) await create(path, content);
    await create(factoryPath, `import ${pkg}\nprice = ${pkg}.settings["rate"] * 42`);
    await set([setter, `from ${pkg}.factory import price\nprint(price)`, `print(${pkg}.settings["rate"], price)`]);
    await run([0, 1, 2]);
    await settled7();
    if (await ev("sagebrush.workspace.stat('/report.txt').then(e => !!e)")) await put("/report.txt", "Draft with revisions");
    else await create("/report.txt", "Draft with revisions");
    ok((await out(1)) === "84", `${label}: before the edit (${await out(1)})`);
    ok(!(await put(factoryPath, `import ${pkg}\nprice = ${pkg}.settings["rate"] * 43`)).some(e => e.ran.length), `${label}: the edit runs no cell`);
    await staleCells([0, 1, 2], `${label}: the configurator, the importer and the reader are stale`);
    await ev("sagebrush.notebook.setBudget(0); true");
    // (round 12: only cell 2 runs; it shows its result marked stale; the configurator and the reader stay stale;
    // report.txt is never touched by a cell the person didn't run)
    await watchExecs();
    const r = await run(1), note = await ev("sagebrush.notebook.cells()[1].time.textContent");
    await settled7();
    const ran = await execs(), value = await out(1), stale = await has(1, "stale"), report = await readText("/report.txt");
    ok(JSON.stringify(ran) === "[1]" && JSON.stringify(r.ran) === "[1]" && report === "Draft with revisions" && stale && mustFirst.test(note),
      `${label}: only cell 2 ran, its result (${value}) marked stale, report.txt intact (${JSON.stringify({ ran, value, note, report })})`);
    await staleCells([0, 1, 2], `${label}: every affected cell is stale`);
    await runStaleAll();
    await thenRunAll(label, { 1: "86", 2: "2 86" });
    await settled7();
    await removed6(factoryPath, ...extra.map(([p]) => p), initPath, `/${pkg}`, "/report.txt");
  }

  // ---- round 13 (the coordinator's narrow at 4f226dcc): a reload evicts the changed package with every package that
  // uses it, once per change; an importer that ran before it is stale; package state out of page order is loaded afresh
  // only by Run stale or Run all, which rerun every importer of it in order. CPython 3.14.10, fresh Run all.
  const runStale = async () => {
    await runStaleAll();
  };
  // 1. pricing uses store; and the re-export variant (pricing re-exports store.factory's price).
  for (const [label, files, edit, cells] of [
    ["a dependent module (pricing uses store)", [["/st13.py", "rate = 1\nfactor = 42"], ["/pr13.py", "import st13\nprice = st13.rate * st13.factor"]], ["/st13.py", "rate = 1\nfactor = 43"],
      ["import st13\nst13.rate = 2", "from pr13 import price\nprint(price)", "print(st13.rate, price)"]],
    ["a re-export of store.factory", [["/st13b/__init__.py", "rate = 1"], ["/st13b/factory.py", "import st13b\nprice = st13b.rate * 42"], ["/pr13b.py", "from st13b.factory import price"]], ["/st13b/factory.py", "import st13b\nprice = st13b.rate * 43"],
      ["import st13b\nst13b.rate = 2", "from pr13b import price\nprint(price)", "print(st13b.rate, price)"]],
  ]) {
    await fresh6();
    for (const [p, c] of files) await create(p, c);
    await set(cells);
    await run([0, 1, 2]);
    ok((await out(1)) === "84" && (await out(2)) === "2 84", `${label}: before the edit`);
    ok(!(await put(...edit)).some(e => e.ran.length), `${label}: the edit runs no cell`);
    await watchExecs();
    await run(1);
    ok(JSON.stringify(await execs()) === "[1]" && (await has(1, "stale")), `${label}: Run on cell 2 runs only it, marked stale (${await out(1)})`);
    await staleCells([0, 1, 2], `${label}: all three stale`);
    await runStale();
    await thenRunAll(label, { 1: "86", 2: "2 86" });
    for (const [p] of [...files].reverse()) await removed6(p);
    await removed6("/st13b");
  }
  // 2. An importer runs after the reload; another importer above it is still stale; Run stale keeps cell 1's
  // configuration (CPython: 2, 86, 2 86).
  await fresh6();
  await create("/st13c/__init__.py", "rate = 1");
  await create("/st13c/factory.py", "import st13c\nprice = st13c.rate * 42");
  await set(["import st13c\nst13c.rate = 2", "import st13c as s\nprint(s.rate)", "from st13c.factory import price\nprint(price)", "print(st13c.rate, price)"]);
  await run([0, 1, 2, 3]);
  ok((await out(1)) === "2" && (await out(2)) === "84" && (await out(3)) === "2 84", "run after the reload: before the edit");
  await put("/st13c/factory.py", "import st13c\nprice = st13c.rate * 43");
  await watchExecs();
  await run(0);
  ok(JSON.stringify(await execs()) === "[0]" && !(await has(0, "stale")), "run after the reload: Run cell 1 loads store afresh and runs only cell 1, current");
  await staleCells([1, 2, 3], "run after the reload: the other importers and the reader are stale");
  await watchExecs();
  await run(2);
  ok(JSON.stringify(await execs()) === "[2]" && (await out(2)) === "86", `run after the reload: Run cell 3 runs only it, 86 (${await out(2)}, stale ${await has(2, "stale")}, ran ${JSON.stringify(await execs())})`);
  await runStale();
  await thenRunAll("run after the reload", { 1: "2", 2: "86", 3: "2 86" });
  await removed6("/st13c/factory.py", "/st13c/__init__.py", "/st13c");
  // 3. A double change: edit, Run cell 2, edit again, Run stale (CPython: 88, 2 88).
  await fresh6();
  await create("/st13d.py", "rate = 1\nfactor = 42");
  await create("/pr13d.py", "import st13d\nprice = st13d.rate * st13d.factor");
  await set(["import st13d\nst13d.rate = 2", "from pr13d import price\nprint(price)", "print(st13d.rate, price)"]);
  await run([0, 1, 2]);
  await put("/st13d.py", "rate = 1\nfactor = 43");
  await run(1);
  ok(await has(1, "stale"), `a double change: cell 2's first result is marked stale (${await out(1)})`);
  await put("/st13d.py", "rate = 1\nfactor = 44");
  await staleCells([0, 1, 2], "a double change: all three stale");
  await runStale();
  ok((await out(1)) === "88" && (await out(2)) === "2 88", `a double change: Run stale matches Run all (${await out(1)}, ${await out(2)}; CPython 88, 2 88)`);
  await staleCells([], "a double change: nothing is stale");
  await removed6("/pr13d.py", "/st13d.py");

  // ---- round 14 (the coordinator's narrow at f667e65f): one invariant. A cell is fresh only if the package state it
  // saw is exactly what Run all builds from the current files; Run stale runs only stale cells that aren't manual,
  // never a current or a manual cell. CPython 3.14.10, fresh Run all.
  const runAll14 = () => ev("sagebrush.notebook.runAll().then(() => true)");
  // (what the toolbar's Run stale does (web/index.html), awaited; nothing when nothing is stale)
  const runStaleNow = () => ev("(() => { const s = sagebrush.notebook.reactive.staleSummary(); return s.cells.length ? sagebrush.notebook.runCells(s.cells, { budget: Infinity, stale: true }).then(() => true) : true; })()");
  const freshOrRef = async (label, refs) => {
    for (const [i, ref] of Object.entries(refs)) {
      const st = await has(Number(i), "stale"), o = await out(Number(i));
      ok(st || o === ref, `${label}: cell ${Number(i) + 1} is stale or shows Run all's ${ref} (${o}, stale ${st})`);
    }
  };
  // 1. Run stale never reruns a current manual writer (the draft is kept).
  await fresh6();
  await create("/h14.py", 'title = "Original"\nvalue = 42');
  await set(['from h14 import title\nwith open("report.txt","w") as f:\n    f.write(title)', "import h14\nprint(h14.title)", "from h14 import value\nprint(value)"]);
  await makeManual(0);
  await runAll14();
  await settled7();
  await put("/h14.py", 'title = "Original"\nvalue = 43');
  await run(0);
  await settled7();
  await put("/report.txt", "Draft with revisions");
  await run(2);
  await staleCells([1, 2], "a current manual writer: only cells 2 and 3 are stale");
  await watchExecs();
  await runStale();
  await settled7();
  // (round 15: cell 3 ran before cell 2 on h14 as loaded now: neither can be made fresh by appending; they stay stale)
  ok(!(await execs()).includes(0) && await readText("/report.txt") === "Draft with revisions",
    `a current manual writer: Run stale never runs it, the draft kept (${JSON.stringify(await execs())}, ${await readText("/report.txt")})`);
  await freshOrRef("a current manual writer, after Run stale", { 1: "Original", 2: "43" });
  await runAll14();
  ok((await out(2)) === "43", `a current manual writer: Run all gives 43 (${await out(2)})`);
  await staleCells([], "a current manual writer: after Run all nothing is stale");
  await removed6("/h14.py", "/report.txt");
  // 2. A manual setter. As the narrow wrote it (`s14b.rate = 2`, a change to a name cell 1 defines), the person's Run of
  // it runs its family (cell 1 first), and Run stale then gives Run all's 86. With the setter importing s14b itself
  // ("blocked"), Run stale can't run it: what needs it stays stale, saying so, however often Run stale is clicked.
  for (const [label, setter] of [["a manual setter", "s14b.rate = 2"], ["a manual setter that imports", "import s14b\ns14b.rate = 2"]]) {
    const blockedCase = setter.startsWith("import");
    await fresh6();
    await create("/s14b.py", "rate = 1\nfactor = 42");
    await create("/p14b.py", "import s14b\nprice = s14b.rate * s14b.factor");
    await set(["import s14b", setter, "import s14b as s", "from p14b import price\nprint(price)"]);
    await makeManual(1);
    await runAll14();
    ok((await out(3)) === "84", `${label}: before the edit (${await out(3)})`);
    await put("/s14b.py", "rate = 1\nfactor = 43");
    await run(1);
    await run(3);
    await freshOrRef(`${label}, after Run cells 2 and 4`, { 3: "86" });
    for (const round of [1, 2]) {
      await watchExecs();
      await runStaleNow();
      const ran = await execs(), note = await ev("sagebrush.notebook.cells()[3].time.textContent");
      ok(!ran.includes(1), `${label}, Run stale ${round}: the manual cell never runs (${JSON.stringify(ran)})`);
      if (blockedCase) ok((await has(3, "stale")) && /cell 2 runs only by hand and must run first|package state must be rebuilt: use Run all/.test(note), `${label}, Run stale ${round}: cell 4 stays stale, saying so (${note})`);
      await freshOrRef(`${label}, Run stale ${round}`, { 3: "86" });
    }
    await run(1);
    await runStale();
    await thenRunAll(label, { 3: "86" });
    await removed6("/p14b.py", "/s14b.py");
  }
  // 3. A dependency shared by two packages (and two independent modules edited): both packages load afresh.
  for (const [label, edits] of [
    ["a shared dependency", [["/c14.py", "factor = 43"]]],
    ["two independent modules", [["/s14/prices.py", "import s14, c14\nprice = s14.rate * 43"], ["/t14/charges.py", "import t14, c14\nfee = t14.rate * 43"]]],
  ]) {
    await fresh6();
    await create("/c14.py", "factor = 42");
    await create("/s14/__init__.py", "rate = 1");
    await create("/s14/prices.py", "import s14, c14\nprice = s14.rate * c14.factor");
    await create("/t14/__init__.py", "rate = 1");
    await create("/t14/charges.py", "import t14, c14\nfee = t14.rate * c14.factor");
    await set(["import s14\ns14.rate = 2", "import t14\nt14.rate = 3", "from s14.prices import price\nfrom t14.charges import fee\nprint(price, fee)", "print(s14.rate, t14.rate, price, fee)"]);
    await runAll14();
    ok((await out(2)) === "84 126", `${label}: before the edits (${await out(2)})`);
    for (const e of edits) await put(...e);
    const refs = { 2: "86 129", 3: "2 3 86 129" };
    for (const k of [2, 0, 2]) {
      await watchExecs();
      await run(k);
      ok(JSON.stringify(await execs()) === JSON.stringify([k]), `${label}: Run cell ${k + 1} runs only it (${JSON.stringify(await execs())})`);
      await freshOrRef(`${label}, after Run cell ${k + 1}`, refs);
    }
    await runStale();
    await thenRunAll(label, { 2: "86 129", 3: "2 3 86 129" });
    for (const p of ["/t14/charges.py", "/t14/__init__.py", "/t14", "/s14/prices.py", "/s14/__init__.py", "/s14", "/c14.py"]) await removed6(p);
  }

  // 4. An importer above runs after it: its output, read from the package at run time, isn't Run all's (CPython: 2).
  await fresh6();
  await create("/o14/__init__.py", "rate = 1");
  await set(["import o14\no14.rate = 2", "import o14\nprint(o14.rate)"]);
  await runAll14();
  ok((await out(1)) === "2", `run order: before the edit (${await out(1)})`);
  await put("/o14/__init__.py", "rate = 1\nextra = 0");
  await run(1);
  await run(0);
  const noteO = await ev("sagebrush.notebook.cells()[1].time.textContent");
  ok((await has(1, "stale")) && noteO.includes("package state must be rebuilt: use Run all"), `run order: cell 1 ran after cell 2, which shows ${await out(1)} marked stale (${noteO})`);
  await freshOrRef("run order", { 1: "2" });
  await runStale();
  await thenRunAll("run order", { 1: "2" });
  // 5. The setter above is edited and run after it: nothing reruns cell 2 by name, and its 2 isn't Run all's 3 any more.
  await set(["import o14\no14.rate = 2", "import o14\nprint(o14.rate)"]);
  await runAll14();
  await set(["import o14\no14.rate = 3"]);
  await watchExecs();
  await run(0);
  ok(JSON.stringify(await execs()) === "[0]", `an edited setter above: only it runs (${JSON.stringify(await execs())})`);
  await freshOrRef("an edited setter above", { 1: "3" });
  await runStale();
  await thenRunAll("an edited setter above", { 1: "3" });
  await removed6("/o14/__init__.py", "/o14");

  // ---- round 15 (the coordinator's narrow at 57aef337): THE RULE is one exact check. A cell is fresh only if each
  // module it used has, up to its run, exactly the execution log Run all builds: the cells above it using the module, in
  // order, with their code now, then it. Run stale only appends to the logs; anything else needs Run all, which loads
  // every workspace module afresh. (CPython 3.14.10, fresh Run all; the randomized property: web/test-reactive-property.mjs)
  const why15 = (i) => ev(`sagebrush.notebook.cells()[${i}].time.textContent`);
  // 1. Data loss: Run stale must not rerun the manual writer that a mutation family would bring back.
  await fresh6();
  await create("/st15.py", "rate = 1");
  await set(['data = {}\nwith open("report.txt","w") as f:\n    f.write("Original")', "import st15 as s\ns.rate = 2", "import st15 as r\ndata['r'] = r.rate", "print(data)"]);
  await makeManual(0);
  await runAll14();
  await settled7();
  ok((await out(3)) === "{'r': 2}", `a family's manual writer: before (${await out(3)})`);
  await put("/report.txt", "Draft with revisions");
  await set([null, "import st15 as s\ns.rate = 3"]);
  await run(1);
  await settled7();
  await watchExecs();
  await runStaleNow();
  await settled7();
  ok(!(await execs()).includes(0) && (await readText("/report.txt")) === "Draft with revisions", `a family's manual writer: Run stale doesn't run it; the draft is kept (${JSON.stringify(await execs())}, ${await readText("/report.txt")})`);
  await freshOrRef("a family's manual writer, after Run stale", { 3: "{'r': 3}" });
  ok((await has(2, "stale")) && /use Run all|runs only by hand/.test(await why15(2)), `a family's manual writer: cell 3 stays stale, saying why (${await why15(2)})`);
  await runAll14();
  await settled7();
  ok((await out(3)) === "{'r': 3}" && (await readText("/report.txt")) === "Original", `a family's manual writer: Run all gives {'r': 3} and writes the report (${await out(3)})`);
  await staleCells([], "a family's manual writer: after Run all nothing is stale");
  await removed6("/st15.py", "/report.txt");
  // 1b. The same family after a module edit: cell 2 could be appended (st15d loads afresh), but its family needs the
  // manual writer, which Run stale never runs, whatever adds it (the plan; execute holds the final set to it).
  await fresh6();
  await create("/st15d.py", "rate = 1");
  await set(['data = {}\nwith open("report.txt","w") as f:\n    f.write("Original")', "import st15d as r\ndata['r'] = r.rate", "print(data)"]);
  await makeManual(0);
  await runAll14();
  await settled7();
  await put("/report.txt", "Draft with revisions");
  await put("/st15d.py", "rate = 4");
  await staleCells([1, 2], "a family's manual writer, module edited: the updater and the reader are stale");
  await watchExecs();
  await runStaleNow();
  await settled7();
  ok(!(await execs()).includes(0) && (await readText("/report.txt")) === "Draft with revisions", `a family's manual writer, module edited: Run stale doesn't run it; the draft is kept (${JSON.stringify(await execs())}, ${await readText("/report.txt")})`);
  ok((await has(1, "stale")) && (await why15(1)).includes("cell 1 runs only by hand and must run first"), `a family's manual writer, module edited: cell 2 stays stale, saying why (${await why15(1)})`);
  await freshOrRef("a family's manual writer, module edited", { 2: "{'r': 4}" });
  await run(1);
  await settled7();
  ok((await out(2)) === "{'r': 4}" && (await readText("/report.txt")) === "Original", `a family's manual writer, module edited: the person's Run of cell 2 runs its family, the writer too ({'r': 4}) (${await out(2)})`);
  await removed6("/st15d.py", "/report.txt");
  // 2. A reader above a setter: the module's default changes, the setter runs, then Run stale (Run all: 3).
  await fresh6();
  await create("/st15b.py", "rate = 1");
  await set(["import st15b as r\nprint(r.rate)", "import st15b as s\ns.rate = 2"]);
  await runAll14();
  ok((await out(0)) === "1", `a reader above a setter: before (${await out(0)})`);
  await put("/st15b.py", "rate = 3");
  await run(1);
  await freshOrRef("a reader above a setter, after Run cell 2", { 0: "3" });
  await watchExecs();
  await runStaleNow();
  ok(!(await execs()).includes(0), `a reader above a setter: Run stale can't run cell 1 after cell 2 (${JSON.stringify(await execs())})`);
  await freshOrRef("a reader above a setter, after Run stale", { 0: "3" });
  ok((await has(0, "stale")) && (await why15(0)).includes("package state must be rebuilt: use Run all"), `a reader above a setter: cell 1 says to use Run all (${await why15(0)})`);
  await runAll14();
  ok((await out(0)) === "3", `a reader above a setter: Run all gives 3 (${await out(0)})`);
  await staleCells([], "a reader above a setter: after Run all nothing is stale");
  await removed6("/st15b.py");
  // 3. A setter removed (edited to assign nothing, and run); then deleted; then moved below the reader (Run all: 3).
  for (const how of ["edited", "deleted", "moved"]) {
    await fresh6();
    await create("/st15c.py", "rate = 3");
    await set(["import st15c as s\ns.rate = 2", "import st15c as r\nprint(r.rate)"]);
    await runAll14();
    ok((await out(1)) === "2", `a setter ${how}: before (${await out(1)})`);
    if (how === "edited") {
      await set(["import st15c as s"]);
      await run(0);
    } else if (how === "deleted") {
      await ev(`(() => { sagebrush.notebook.cells()[0].el.querySelector('[data-a="del"]').click(); return true; })()`);
      await ev("sagebrush.notebook.reactive.plan([]).then(() => true)");
    } else {
      await ev(`(() => { sagebrush.notebook.cells()[0].el.querySelector('[data-a="down"]').click(); return true; })()`);
      await ev("sagebrush.notebook.reactive.plan([]).then(() => true)");
    }
    const reader = how === "edited" ? 1 : 0;
    await freshOrRef(`a setter ${how}`, { [reader]: "3" });
    ok(await has(reader, "stale"), `a setter ${how}: the reader is marked stale (${await out(reader)}: ${await why15(reader)})`);
    await runStaleNow();
    await freshOrRef(`a setter ${how}, after Run stale`, { [reader]: "3" });
    await runAll14();
    ok((await out(reader)) === "3", `a setter ${how}: Run all gives 3 (${await out(reader)})`);
    await removed6("/st15c.py");
  }

  // ---- round 16 (the coordinator's narrow at 739eb66b): a run's identity in a module's log covers what decides what it
  // did, its code and the values it read by name. A setter fed by a name (`s.rate = rate`) whose value is defined again
  // and run: the reader below is never shown current with the old value. As written, and through two name hops.
  // (CPython 3.14.10, fresh Run all: 3)
  for (const [label, cells, edit] of [
    ["a setter fed by name", ["rate = 2", "import st16 as s\ns.rate = rate", "import st16 as r\nprint(r.rate)"], "rate = 3"],
    ["a setter fed through two names", ["base = 2", "rate = base", "import st16 as s\ns.rate = rate", "import st16 as r\nprint(r.rate)"], "base = 3"],
  ]) {
    await fresh6();
    await create("/st16.py", "rate = 1");
    await set(cells);
    await runAll14();
    const reader = cells.length - 1;
    ok((await out(reader)) === "2", `${label}: before (${await out(reader)})`);
    await set([edit]);
    await run(0);
    await freshOrRef(`${label}, after the edit is run`, { [reader]: "3" });
    const staleBefore = await ev("sagebrush.notebook.cells().map((c, i) => c.el.classList.contains('stale') ? i : -1).filter((i) => i >= 0)");
    await watchExecs();
    await runStaleNow();
    const ran16 = await execs();
    ok(ran16.every((i) => staleBefore.includes(i)), `${label}: Run stale runs only cells that were stale (${JSON.stringify(ran16)}; stale before ${JSON.stringify(staleBefore)})`);
    await freshOrRef(`${label}, after Run stale`, { [reader]: "3" });
    if (await has(reader, "stale")) ok(/use Run all|must run first/.test(await why15(reader)), `${label}: the reader says why (${await why15(reader)})`);
    await runAll14();
    ok((await out(reader)) === "3", `${label}: Run all gives 3 (${await out(reader)})`);
    await staleCells([], `${label}: after Run all nothing is stale`);
    await removed6("/st16.py");
  }



  // Apply a real confirmed page and install the bytes separately, as sync does. Bundle just the
  // test driver's imports for CDP, without exposing sync internals in the application.
  await fileNew();
  await widen();
  const driver = join(profile, "sync.ts");
  const workspaceModule = (name) => JSON.stringify(new URL("./workspace/" + name + ".ts", import.meta.url).pathname);
  writeFileSync(driver, `import { switchTo, Outbox } from ${workspaceModule("sync-outbox")};
    import { applyConfirmed } from ${workspaceModule("sync-confirmed")};
    import { install } from ${workspaceModule("sync-fetch")};
    window.__sync = { switchTo, Outbox, applyConfirmed, install };`);
  await ev(execFileSync("bun", ["build", driver, "--target=browser", "--format=iife"], { encoding: "utf8" }));
  await ev(`(async () => {
    const w = __sbTestWs, ns = "a".repeat(32) + ":1:" + w.device;
    const ob = new __sync.Outbox(w, await __sync.switchTo(w, ns));
    await ob.begin(await w.lastSeq());
    let seq = 0;
    const fid = x => x.repeat(16), hash = x => x.repeat(64);
    window.__apply = ops => __sync.applyConfirmed(w, ns, ops.map(([op, x, path, to, sha, base]) => ({
      op, kind: "file", path, fid: fid(x), seq: ++seq, dseq: seq, device: "fedcba9876543210",
      t: Date.now(), by: "person", ...(to && {to}), ...(sha && {sha256: hash(sha), size: 1}), ...(base && {base: hash(base)})
    }))).then(() => true);
    window.__install = (x, sha, rev) => __sync.install(w, ns, {fid: fid(x), sha256: hash(sha), rev, size: 1}, new TextEncoder().encode(sha.toUpperCase()));
    await __apply([["create","a","/a.txt",null,"a"], ["create","b","/b.txt",null,"b"]]);
    await __install("a","a",0);
    await __install("b","b",0);
  })()`);
  await create("/synced.txt", "done");
  await set(["print(open('a.txt').read(), open('b.txt').read())"]);
  await run(0);
  ok((await out(0)) === "A B", "both original downloads installed");
  await ev(`__apply([["rename","a","/a.txt","/temp.txt"],["rename","b","/b.txt","/a.txt"],["rename","a","/temp.txt","/b.txt"]])`);
  const swap = await delivered("/a.txt");
  ok(swap.length === 1 && swap[0].paths.includes("/b.txt") && (await out(0)) === "B A", "a confirmed name swap reruns the reader once with both final values");
  await run(0);
  ok((await out(0)) === "B A", "the interpreter retains both swapped files");
  await ev(`__apply([["rename","b","/a.txt","/temp.txt"],["rename","a","/b.txt","/a.txt"],["rename","b","/temp.txt","/b.txt"]])`);
  await delivered("/a.txt");
  await set(["import os\nif not os.path.exists('a.txt'):\n    open('a.txt', 'w').write('default')\nprint(open('a.txt').read())"]);
  await run(0);
  await ev(`__apply([["write","a","/a.txt",null,"c","a"]])`);
  const pending = await create("/announced.txt", "done");
  await until("!sagebrush.files.queue().draining");
  ok(!pending.some(e => e.paths.includes("/a.txt")) && (await out(0)) === "A", "a pending sync replacement never looks absent");
  const installed = await ev(`__install("a","c",1)`);
  if (installed === "installed") await delivered("/a.txt");
  ok(installed === "installed" && await readText("/a.txt") === "C" && (await out(0)) === "C", `the download wins over a conditional default (${installed}, ${await out(0)})`);
  await ev("__restoreChanged()");

  // the controls: the auto-run time (kept in the notebook), Run stale, manual cells
  await fileNew();
  ok(!(await ev("document.querySelector('#autorun').hidden")), "the auto-run control shows");
  await ev("(() => { const a = document.querySelector('#autorun'); a.value = 'never'; a.dispatchEvent(new Event('change')); return true; })()");
  ok((await ev("sagebrush.notebook.budget")) === 0 && (await ev("sagebrush.notebook.meta.autorun")) === "never", "Auto-run: never sets the budget to 0, kept in the notebook");
  await set(["m = 2", "print(m * 10)"]);
  await run([0, 1]);
  await set(["m = 3"]);
  await run(0);
  await until("!document.querySelector('#runstale').hidden", 5000).catch(() => {});
  ok((await has(1, "stale")) && /^Run 1 stale/.test(await ev("document.querySelector('#runstale').textContent")) && !(await ev("document.querySelector('#runstale').hidden")), `with auto-run off, the dependent is stale and Run stale offers it (${await ev("document.querySelector('#runstale').textContent")})`);
  await ev("document.querySelector('#runstale').click(); true");
  // (the button updates on the next frame)
  await until("sagebrush.notebook.cells()[1].out.textContent.trim() === '30' && !sagebrush.notebook.cells()[1].el.classList.contains('stale') && document.querySelector('#runstale').hidden", 10000);
  ok(true, "Run stale runs it");
  await ev("(() => { const a = document.querySelector('#autorun'); a.value = 'always'; a.dispatchEvent(new Event('change')); return true; })()");
  await ev(`(() => { const c = sagebrush.notebook.cells()[1]; c.menuBtn.click(); document.querySelector('.sbnb-menu [data-m="manual"]').click(); return true; })()`);
  ok((await has(1, "manual")) && (await ev("sagebrush.notebook.cells()[1].metadata?.sagebrush?.manual")) === true, "the cell menu makes a cell manual (in its metadata)");
  await set(["m = 4"]);
  r = await run(0);
  ok(JSON.stringify(r?.stale) === "[1]" && (await out(1)) === "30", `a manual cell is not rerun automatically, even with auto-run always (${JSON.stringify(r)})`);

  // widgets are inputs: moving a slider reruns the cells that read it
  await fileNew();
  await set(["from ipywidgets import IntSlider\nn = IntSlider(5, 1, 10, description='n')\nn", "print(n.value ** 2)"]);
  await run([0, 1]);
  ok((await out(1)) === "25", "a cell reads a slider's value (25)");
  await ev(`(async () => { const nb = sagebrush.notebook; const key = nb.cells()[0].out.querySelector('.interact').dataset.key; await nb.setInteract(key, { _w0: 7 }); return true; })()`);
  await until(`sagebrush.notebook.cells()[1].out.textContent.trim() === '49'`, 10000);
  ok((await ev("sagebrush.notebook.cells()[0].out.querySelectorAll('.interact input[type=range]').length")) === 1, "moving the slider reruns the cell reading it (49), not the one showing it");

  // a Jupyter-style notebook (x redefined): page-order scoping keeps its meaning, with no errors
  await fileNew();
  await set(["x = 1", "print(x)", "x = x + 1", "print(x * 100)"]);
  r = await run([0, 1, 2, 3]);
  ok(JSON.stringify(r?.errors) === "[]" && (await out(1)) === "1" && (await out(3)) === "200", `x = 1 ... x = x + 1: each cell reads the definition above it (1, 200): ${JSON.stringify(r)}`);
  ok(JSON.stringify(await ev("sagebrush.notebook.cells().map((c) => c.ta.value)")) === JSON.stringify(["x = 1", "print(x)", "x = x + 1", "print(x * 100)"]) && !(await has(2, "edited")), "the page shows the code as written (not edited)");
  await set([null, null, null, "del x\nprint(x)"]);
  await run(3);
  ok(/NameError: name 'x' is not defined/.test(await out(3)) && !/\u02b9/.test(await out(3)), `errors name x as written: ${(await out(3)).split("\n").pop()}`);
  // Sage: R.<x>, then x = var('x'), then var('x') alone, in later cells
  await fileNew();
  await ev("sagebrush.notebook.setMode('sage'); true");
  await set(["R.<x> = QQ[]", "print((x^2 - 1).factor())", "x = var('x')\nprint(solve(x^2 == 4, x))", "print(diff(sin(x), x))", "var('x')\nprint(integrate(x, x))", "print((x^3).diff(x))"]);
  r = await run([0, 1, 2, 3, 4, 5]);
  const sg = [await out(1), await out(2), await out(3), await out(4), await out(5)];
  ok(JSON.stringify(r?.errors) === "[]" && JSON.stringify(sg) === JSON.stringify(["(x - 1) * (x + 1)", "[x == -2, x == 2]", "cos(x)", "1/2*x^2", "3*x^2"]), `Sage's x redefined cell by cell: ${JSON.stringify(sg)}`);
  await set(["R.<x> = ZZ[]"]);
  r = await run(0);
  ok((await out(1)) === "(x - 1) * (x + 1)" && r.ran.length === 2, `editing the first x reruns only the cell reading it (${r.ran.length} ran)`);
  // K.<a> = NumberField(...) twice (the preparser writes K twice on that line), then K read below
  await fileNew();
  await ev("sagebrush.notebook.setMode('sage'); true");
  await set(["R.<x> = QQ[]", "K.<a> = NumberField(x^3 - 11)\nK.degree()", "K.<a> = NumberField(x^7 - 11)\nK.degree(), a^7", "K", "a^2"]);
  r = await run([0, 1, 2, 3, 4]);
  const kf = [await out(1), await out(2), await out(3), await out(4)];
  ok(JSON.stringify(r?.errors) === "[]" && JSON.stringify(kf) === JSON.stringify(["3", "(7, 11)", "Number Field in a with defining polynomial x^7 - 11", "a^2"]), `K.<a> defined twice: the cells below read the second, named a as written: ${JSON.stringify(kf)}`);

  // review findings (the Codex review, REACT-F1..F3)
  await fileNew();
  await set(["v = []", "x = 1", "v.append(x)", "print(v)", "α = 7", "print(α)"]);
  await run([0, 1, 2, 3, 4, 5]);
  await set([null, "x = 2"]);
  await run(1);
  // (the reader's output may arrive just after the run's report: waited for, up to 10 s)
  await until(`sagebrush.notebook.cells()[3].out.textContent.trim() !== "[1]"`, 10000).catch(() => {});
  ok((await out(3)) === "[2]", `F2: an updater reached automatically runs with its definer: v is [2], not [1, 2] (${await out(3)})`);
  await set([null, null, null, null, "pass"]);
  await run(4);
  ok(/NameError: name 'α' is not defined/.test(await out(5)), `F3: a removed definition with a non-ASCII name is gone (${(await out(5)).split("\n").pop()})`);
  // F1: a run whose worker fails, or whose kernel is closed, settles; the next action runs
  await set([null, null, null, null, null, "while True:\n    pass"]);
  const settled = await ev(`(async () => {
    const nb = sagebrush.notebook, k = sagebrush.kernel, ids = nb.cells().map((c) => c.id);
    const p = nb.runCells([ids[5]], { budget: Infinity });
    for (let i = 0; i < 100 && !nb.cells()[5].el.classList.contains("running"); i++) await new Promise((r) => setTimeout(r, 50));
    k.worker.onerror({ message: "injected" });
    const a = await Promise.race([p.then(() => "settled"), new Promise((r) => setTimeout(() => r("hung"), 10000))]);
    for (let i = 0; i < 100 && !k.ready; i++) await new Promise((r) => setTimeout(r, 100));
    const b = await Promise.race([nb.runCells([ids[1]]).then(() => "ran"), new Promise((r) => setTimeout(() => r("hung"), 10000))]);
    const p2 = nb.runCells([ids[5]], { budget: Infinity });
    for (let i = 0; i < 100 && !nb.cells()[5].el.classList.contains("running"); i++) await new Promise((r) => setTimeout(r, 50));
    k.close();
    const c = await Promise.race([p2.then(() => "settled"), new Promise((r) => setTimeout(() => r("hung"), 10000))]);
    return [a, b, c];
  })()`);
  ok(JSON.stringify(settled) === '["settled","ran","settled"]', `F1: a worker error or a closed kernel settles the run, and the next action runs (${JSON.stringify(settled)})`);
  await ev("sagebrush.kernel.restart(); true");
  await until("sagebrush.kernel.ready", 15000);

  {
  // an empty cell has nothing to run: never stale, and Run stale isn't offered for it; another language is asked about
  // only where there is code
  const choose = (to) => ev(`(() => { const e = document.querySelector("#mode"), was = window.confirm; let said = ""; window.confirm = (x) => { said = x; return true; }; e.value = ${JSON.stringify(to)}; e.dispatchEvent(new Event("change", { bubbles: true })); window.confirm = was; return said; })()`);
  const offered = () => ev("!document.querySelector('#runstale').hidden");
  // (what the person sees of it: the cell's own label)
  const says = (i) => ev(`(() => { const c = sagebrush.notebook.cells()[${i}]; return c.time.checkVisibility() && c.el.classList.contains("stale") ? c.time.textContent : ""; })()`);
  const button = () => ev("document.querySelector('#runstale').hidden ? '' : document.querySelector('#runstale').textContent");
  const typeIn = async (i, text) => { await ev(`(sagebrush.notebook.cells()[${i}].ta.focus(), true)`); await send("Input.insertText", { text }); await sleep(100); };
  const erase = async (i) => { await ev(`(() => { const t = sagebrush.notebook.cells()[${i}].ta; t.focus(); t.select(); return true; })()`); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await sleep(100); };
  const restart = async () => { await ev("sagebrush.kernel.restart(); true"); await until("sagebrush.kernel.ready", 15000); await sleep(300); };
  const justOpened = async () => { await ev("sagebrush.notebook.reactive.load().then(() => true)"); await sleep(200); };
  const clickStale = async () => { await ev("document.querySelector('#runstale').click(); true"); await until("!document.querySelector('#cells .cell.running, #cells .cell.queued')", 15000); await sleep(300); };
  const reader = "try:\n    print(x)\nexcept NameError:\n    print(0)";
  await fileNew();
  const asked0 = await choose("sage");
  await sleep(300);
  ok(asked0 === "" && !(await says(0)) && !(await offered()), `an empty notebook in another language: nothing asked, nothing stale, no Run stale (${JSON.stringify([asked0, await says(0), await button()])})`);
  await set(["1 + 1", ""]);
  await run(0);
  const asked1 = await choose("python");
  await sleep(300);
  ok(/written in Sage\. Some of it may need changes to run as Python\.$/.test(asked1), `another language, with code: some of it may need changes (${JSON.stringify(asked1)})`);
  ok(/^stale/.test(await says(0)) && !(await says(1)) && /^Run 1 stale/.test(await button()), `…the cell with code is stale, the empty one isn't (${JSON.stringify([await says(0), await says(1), await button()])})`);
  await fileNew();
  await set(["", "1 + 1"]);
  await run([0, 1]);
  await restart();
  ok(!(await says(0)) && /^stale/.test(await says(1)) && /^Run 1 stale/.test(await button()), `after a restart: the cell with code is stale, the empty one that ran isn't (${JSON.stringify([await says(0), await says(1), await button()])})`);
  // …and with its code taken out before it ever ran
  await fileNew();
  await ev("sagebrush.notebook.setMode('python'); true");
  await set(["x = 1"]);
  await justOpened();
  await erase(0);
  await restart();
  const e1 = [await says(0), await button()];
  await choose("sage");
  await sleep(300);
  const e2 = [await says(0), await button()];
  ok(![...e1, ...e2].some((x) => x), `code taken out before it ran, then a restart, and another language: no stale, no Run stale (${JSON.stringify([e1, e2])})`);
  // but it's only what is shown: with something in it again it's stale as it was, and what reads it doesn't run without it
  await fileNew();
  await ev("sagebrush.notebook.setMode('python'); true");
  await set(["x = 1", reader]);
  await run([0, 1]);
  await erase(0);
  await restart();
  const gone = [await says(0), await button()];
  await typeIn(0, "x = 1");
  const back = [await says(0), await button()];
  await run(1);
  ok((await out(1)) === "1" && !gone[0] && /^Run 1 stale/.test(gone[1]) && /^stale/.test(back[0]) && /^Run 2 stale/.test(back[1]), `a definition taken out, a restart, and put back: stale again, and its reader has it (${JSON.stringify([gone, back, await out(1)])})`);
  await fileNew();
  await ev("sagebrush.notebook.setMode('python'); true");
  await set(["", reader]);
  await justOpened();
  const opened = [await says(0), await button()];
  await typeIn(0, "x = 1");
  const typedIn = await button();
  await clickStale();
  ok((await out(1)) === "1" && !opened[0] && /^Run 1 stale/.test(opened[1]) && /^Run 2 stale/.test(typedIn), `a definition typed into a cell that was empty as the notebook opened: Run stale runs it, then its reader (${JSON.stringify([opened, typedIn, await out(1)])})`);
  // …and code taken out before it ran never runs, for a cell that reads what it defined either
  await fileNew();
  await ev("sagebrush.notebook.setMode('python'); true");
  await set(["x = open('/tmp/taken-out.txt', 'w').write('old')", "import os\ntry:\n    print(x)\nexcept NameError:\n    print(0, os.path.exists('/tmp/taken-out.txt'))"]);
  await justOpened();
  await erase(0);
  const left = await button();
  await clickStale();
  // (its run may not have begun yet, and the button is drawn after it)
  await until("/^0 /.test(sagebrush.notebook.cells()[1].out.textContent) && document.querySelector('#runstale').hidden", 15000).catch(() => {});
  ok((await out(1)) === "0 False" && /^Run 1 stale/.test(left) && !(await button()), `code taken out before it ran: Run stale runs its reader, and never the code (${JSON.stringify([left, await out(1), await button()])})`);
  }

  // F9: the same numbers on a cell's first run and its rerun (numpy imported before random); os.urandom stays random
  await fileNew();
  await set(["import numpy as np\nimport random\nprint(np.random.random(), random.random(), np.random.default_rng().random())", "import os\nprint(os.urandom(8).hex())"]);
  await run([0, 1]);
  const f9a = [await out(0), await out(1)];
  await run(0);
  await run(1);
  const f9b = [await out(0), await out(1)];
  ok(f9a[0] === f9b[0] && f9a[1] !== f9b[1], `F9: a cell's random, numpy.random and default_rng() numbers are the same on its first run and its rerun; os.urandom is not (${f9a[0]} | ${f9a[1]} vs ${f9b[1]})`);
  // F8: a reader that ran before the writer (the file edge discovered by running) is rerun
  await fileNew();
  await widen();
  await ev("sagebrush.kernel.post({ fsPut: '/react_f8', data: new TextEncoder().encode('old') }); true");
  await set(["print(open('/react_f8').read())", "open('/react_f8', 'w').write('new')"]);
  r = await run([0, 1]);
  ok((await out(0)) === "new", `F8: a cell that read a file before another cell wrote it reruns (${await out(0)}; ran ${r.ran.length})`);
  // F5: switching notebooks during a run: the old run does not write into the new notebook's cells
  await fileNew();
  const idA = await ev("localStorage.getItem('sagebrush-current')");
  await set(["import time\ntime.sleep(1.2)\nx = 1", "print('FROM A', x)"]);
  const cellIds = await ev("sagebrush.notebook.cells().map((c) => c.id)");
  await ev("window.__runA = sagebrush.notebook.runAll(); true");
  await until(`sagebrush.notebook.cells()[0].el.classList.contains("running")`, 10000);
  await fileNew();
  // a notebook with the same cell ids (as a copy has)
  await ev(`(() => { sagebrush.notebook.replace({ mode: "python", cells: [{ id: ${JSON.stringify(cellIds[0])}, code: "x = 987" }, { id: ${JSON.stringify(cellIds[1])}, code: "print('FROM B', x)" }] }); return true; })()`);
  await sleep(300);
  await run([0, 1]);
  await ev("window.__runA.then(() => 1, () => 1)");
  ok((await out(1)) === "FROM B 987", `F5: a run of a notebook switched away from does not write into the one shown (${await out(1)})`);

  // F14: graph() says how a cell's run ended; F15: a name of the user's own with U+02B9 is shown as written
  await fileNew();
  await set(["raise ValueError('bad')", "x\u02b92 = 7", "print(x\u02b92)"]);
  await run([0, 1, 2]);
  const g14 = await ev("sagebrush.notebook.graph()");
  ok(g14[0].state === "failed" && JSON.stringify(g14[1].defines) === '["x\u02b92"]' && (await out(2)) === "7", `F14/F15: a cell that raised is "failed" in the graph; the user's own xʹ2 is not renamed (${g14[0].state}, ${JSON.stringify(g14[1].defines)})`);
  // F10: the analyzer failing: what waited settles with an error, and the next run analyzes again
  await set(["print('analyzed again')"]);
  const f10 = await ev(`(async () => {
    const nb = sagebrush.notebook, id = nb.cells()[0].id;
    await sagebrush.analyzer.analyze("1", "python");
    const p = nb.runCells([id]);
    sagebrush.analyzeWorker.onerror({ message: "injected" });
    const a = await Promise.race([p.then(() => "settled"), new Promise((r) => setTimeout(() => r("hung"), 8000))]);
    const b = await Promise.race([nb.runCells([id]).then(() => "ran"), new Promise((r) => setTimeout(() => r("hung"), 8000))]);
    return [a, b, nb.cells()[0].out.textContent.trim()];
  })()`);
  ok(f10[0] === "settled" && f10[1] === "ran" && f10[2] === "analyzed again", `F10: an analyzer failure settles the run, and the next run analyzes again (${JSON.stringify(f10)})`);

  // F11: Restart while a cell runs: it stays stale, and Run stale recovers both cells
  await fileNew();
  await set(["import time\ntime.sleep(0.6)\nx = 1", "print(x)"]);
  await run([0, 1]);
  const f11 = await ev(`(async () => {
    const nb = sagebrush.notebook, k = sagebrush.kernel;
    const p = nb.runAll();
    for (let i = 0; i < 100 && !nb.cells()[0].el.classList.contains("running"); i++) await new Promise((r) => setTimeout(r, 30));
    k.restart();
    await p;
    for (let i = 0; i < 100 && !k.ready; i++) await new Promise((r) => setTimeout(r, 100));
    const stale = nb.reactive.staleSummary().cells.length;
    const r = await nb.runCells(nb.reactive.staleSummary().cells, { budget: Infinity });
    return [stale, r.ran.length, nb.cells()[1].out.textContent.trim()];
  })()`);
  ok(JSON.stringify(f11) === '[2,2,"1"]', `F11: after Restart during a run, both cells are stale and Run stale recovers them (${JSON.stringify(f11)})`);

  // F16: verify compares pictures by their data (a point moved inside fixed axes)
  await fileNew();
  await ev("sagebrush.notebook.setMode('sage'); true");
  await set(["v = [1]", "w = v\nw[0] += 1", "list_plot(v, xmin=-1, xmax=1, ymin=0, ymax=5)"]);
  await run([0, 1, 2]);
  await run(1);
  await run(2);
  let v16 = await ev("sagebrush.notebook.verify().then((r) => ({ same: r.same.length, changed: r.changed.map((c) => !!c.pictures) }))");
  ok(JSON.stringify(v16.changed) === "[true]" && v16.same === 2, `F16: verify finds a picture that differs though its description does not (${JSON.stringify(v16)})`);
  v16 = await ev("sagebrush.notebook.verify().then((r) => r.changed.length)");
  ok(v16 === 0, `...and finds nothing when nothing differs (${v16})`);
  // (#15134: an output loaded with its keys in another order, as another program writes them, is the same output)
  await fileNew();
  await set(["6 * 7"]);
  await run([0]);
  const v15134 = await ev(`(async () => {
    const nb = sagebrush.notebook, c = nb.cells()[0];
    const turned = (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v);
    const before = nb.saveOutputs(c.out), other = before.map(turned);
    c.out.replaceChildren();
    nb.loadOutputs(c.out, other);
    const loaded = JSON.stringify(nb.saveOutputs(c.out)) !== JSON.stringify(before);
    return { loaded, changed: (await nb.verify()).changed.length };
  })()`);
  ok(v15134.loaded && v15134.changed === 0, `verify: an unchanged output whose keys were in another order is the same (${JSON.stringify(v15134)})`);
  // (#22873: a result loaded with its execution count, in a classic notebook: recomputed the same, it is the same)
  const v22873 = await ev(`(async () => {
    const nb = sagebrush.notebook, c = nb.cells()[0], load = (outs) => { c.out.replaceChildren(); nb.loadOutputs(c.out, outs); };
    nb.setReactive(false);
    try {
      const outs = nb.saveOutputs(c.out, 1), r = [outs[0].output_type, outs[0].execution_count];
      load(outs);
      r.push((await nb.verify()).same.length);
      load([{ ...outs[0], data: { "text/plain": "41" } }]);
      const { same, changed } = await nb.verify();
      r.push(same.length, changed.map((x) => [x.before.trim(), x.after.trim()]));
      // (as Jupyter writes a file: a text as a list of its lines)
      load([{ ...outs[0], data: { "text/plain": ["42"] } }]);
      r.push((await nb.verify()).same.length);
      c.ta.value = "print(1); print(2)\\n6 * 7";
      load([{ output_type: "stream", name: "stdout", text: ["1\\n", "2\\n"] }, { ...outs[0], data: { "text/plain": ["42"] } }]);
      r.push((await nb.verify()).same.length);
      return r;
    } finally { nb.setReactive(true); }
  })()`);
  ok(JSON.stringify(v22873) === '["execute_result",1,1,0,[["41","42"]],1,1]', `verify: a loaded result's execution count is no difference, nor a text in lines; its value is (${JSON.stringify(v22873)})`);

  // second review: var('_x') is the cell's own; tracebacks keep longer names; verify does not hide text
  await fileNew();
  await ev("sagebrush.notebook.setMode('sage'); true");
  await set(["var('_x')\n_x = 1\ndef f():\n    return _x", "var('_x')\n_x = 2", "print(f())"]);
  await run([0, 1, 2]);
  ok((await out(2)) === "1", `var('_x') in two cells: two variables (f() = ${await out(2)})`);
  await ev("sagebrush.notebook.setMode('python'); true");
  await set(["x = 1", "x = 2", "print(x + x\u02b920)"]);
  await run([0, 1, 2]);
  ok(/NameError: name 'x\u02b920' is not defined/.test(await out(2)), `a traceback keeps a longer name whole (${(await out(2)).split("\n").pop()})`);
  await set(["v = [1]", "w = v\nw[0] += 1", "print('sbclip' + str(v[0]))"]);
  await run([0, 1, 2]);
  await run(1);
  await run(2);
  const vt = await ev("sagebrush.notebook.verify().then((r) => r.changed.map((c) => [c.before.trim(), c.after.trim()]))");
  ok(JSON.stringify(vt) === '[["sbclip3","sbclip2"]]', `verify finds a text difference, whatever the text (${JSON.stringify(vt)})`);

  // (a long HTML output differing only in the part its text leaves out: said to be that, not a picture)
  await set(["v = [1]", "w = v\nw[0] += 1", "class T:\n    def __repr__(self): return 'a\\n' * 6000 + str(v[0]) + '\\n' + 'b\\n' * 6000\n    def _repr_html_(self): return '<b>t</b>'\nT()"]);
  await run([0, 1, 2]);
  await run(1);
  await run(2);
  const vl = await ev("sagebrush.notebook.verify().then((r) => r.changed.map((c) => [c.before === c.after, c.after.length < 10200, c.left_out, c.pictures]))");
  ok(JSON.stringify(vl) === "[[true,true,true,null]]", `verify says when the difference is in what a long output's text leaves out (${JSON.stringify(vl)})`);

  // (and in an @interact, whose id is another one after the restart; its HTML counts in the cell's one limit)
  await set(["v = [1]", "w = v\nw[0] += 1", "from ipywidgets import interact\nfrom IPython.display import HTML, display\n@interact\ndef f(i=(0, 1)):\n    display(HTML('a' * 5500 + 'xyz'[v[0] - 1] + 'b' * 5500))"]);
  await run([0, 1, 2]);
  await run(1);
  await run(2);
  const vi = await ev("sagebrush.notebook.verify().then((r) => r.changed.map((c) => [c.before.replace(/ id=\\S+/, '') === c.after.replace(/ id=\\S+/, ''), c.left_out, c.pictures]))");
  ok(JSON.stringify(vi) === "[[true,true,null]]", `...in an interactive output too (${JSON.stringify(vi)})`);
  await set(["from ipywidgets import interact\nfrom IPython.display import HTML, display\ndisplay(HTML('a' * 9900))\n@interact\ndef f(i=(0, 1)):\n    display(HTML('b' * 9900))"]);
  await run([0]);
  const ti = await ev("sagebrush.notebook.outputText(sagebrush.notebook.cells()[0].out)");
  ok(ti.includes("a".repeat(9900)) && !ti.includes("b".repeat(10)) && ti.endsWith("[... 1 more HTML output left out ...]\n"), `one limit for a cell's HTML outputs, an @interact's too (${ti.length}: ${JSON.stringify(ti.slice(-160))})`);

  // second review, F5: away and back during a run: the output lands in the cell shown
  await fileNew();
  // (allowed, as the person's own notebooks were before confinement 1b: a notebook not allowed gets a fresh interpreter
  // when it's shown again, so its run in flight ends "interrupted", said in the PR for ENGINE)
  await until(ready);
  await allowFiles(send, ev);
  const idA5 = await ev("localStorage.getItem('sagebrush-current')");
  await set(["import time\ntime.sleep(1.5)\nx = 1\nprint('OLD')", "print(x)"]);
  await run([0, 1]);
  await set(["import time\ntime.sleep(1.5)\nx = 2\nprint('NEW')"]);
  await ev("window.__runA5 = sagebrush.notebook.runAll(); true");
  await until(`sagebrush.notebook.cells()[0].el.classList.contains("running")`, 10000);
  await fileNew();
  await set(["b = 987\nprint(b)"]);
  await run(0);
  await ev(`sagebrush.open(${JSON.stringify(idA5)})`);
  await until(`localStorage.getItem('sagebrush-current') === ${JSON.stringify(idA5)}`, 10000);
  await ev("window.__runA5");
  // (until the cell reaches its end, shown or stale, rather than a fixed
  // wait: under load it is still "interrupted" after 1.5 s; at most 20 s)
  let a5;
  for (const t5 = Date.now(); ; await sleep(200)) {
    a5 = [await out(0), await out(1), await ev("sagebrush.notebook.graph().map((c) => c.state).join(',')")];
    if ((a5[0] === "NEW" && a5[1] === "2") || /stale/.test(a5[2]) || Date.now() - t5 > 20000) break;
  }
  ok((a5[0] === "NEW" && a5[1] === "2") || /stale/.test(a5[2]), `F5: switching away and back during a run: the cell shows its output, or is stale (${JSON.stringify(a5)})`);

  // ---- runs that outlive the time away, with no timing luck: the cell waits on input(), answered from its own field
  // (kept) only once another notebook is shown, so the run ends while its notebook isn't shown
  const J = JSON.stringify;
  const cur = () => ev("localStorage.getItem('sagebrush-current')");
  const answer = (v) => ev(`(() => { const f = window.__awField; f.value = ${J(v)}; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; })()`);
  const ended = () => ev("Promise.race([window.__runAw.then(() => 'ended'), new Promise((ok) => setTimeout(() => ok('not yet'), 20000))])");
  const stored = (id) => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(id)}); g.onsuccess = () => { const c = g.result?.cells?.[0]; ok(c ? { outputs: JSON.stringify(c.outputs ?? null), n: c.n ?? null, ms: c.ms ?? null } : null); r.result.close(); }; g.onerror = () => ok(null); }; r.onerror = () => ok(null); })`);
  const state0 = () => ev("sagebrush.notebook.graph()[0]?.state");
  const startAway = async (code) => {
    await fileNew();
    const id = await cur();
    await set([code]);
    const cell = await ev("sagebrush.notebook.cells()[0].id");
    await ev("window.__runAw = sagebrush.notebook.runAll(); true");
    await until("!!sagebrush.notebook.cells()[0].out.querySelector('.stdin-field')", 30000);
    await ev("(window.__awField = sagebrush.notebook.cells()[0].out.querySelector('.stdin-field'), 1)");
    await fileNew();
    const away = (await cur()) !== id && (await ev("!window.__awField.isConnected"));
    return { id, cell, away };
  };
  const back = async (id) => { await ev(`sagebrush.open(${J(id)})`); await until(`localStorage.getItem('sagebrush-current') === ${J(id)}`, 10000); await sleep(500); };
  // (it ends while away; back: its output, number, time and ok state, kept in the document with the number and time)
  {
    const a = await startAway("x = input('go? ')\nprint('AWAY DONE', x)");
    await answer("yes");
    const e = await ended();
    const awayAtEnd = (await cur()) !== a.id;
    await back(a.id);
    const aw = [await out(0), await state0(), await ev("sagebrush.notebook.cells()[0].n.textContent"), await ev("sagebrush.notebook.cells()[0].time.textContent")];
    ok(a.away && e === "ended" && awayAtEnd && /AWAY DONE yes/.test(aw[0]) && aw[1] === "ok" && aw[2] === "[1]" && /^\d+(\.\d)? ms$/.test(aw[3]), `a run that ends while its notebook isn't shown: its output is there when the notebook is shown again, the cell ok (${J({ ...a, e, awayAtEnd, aw })})`);
    let st = null;
    for (let i = 0; i < 100 && !/AWAY DONE yes/.test((st = await stored(a.id))?.outputs ?? ""); i++) await sleep(50);
    ok(/AWAY DONE yes/.test(st?.outputs ?? "") && String(st?.n) === "1" && typeof st?.ms === "number", `...and kept in the document, with its number and time (${J(st).slice(0, 200)})`);
    // (away and back again, no Run: still ok and [1], its interpreter computed it, not stale)
    await fileNew();
    await back(a.id);
    const again = [await out(0), await state0(), await ev("sagebrush.notebook.cells()[0].n.textContent")];
    ok(/AWAY DONE yes/.test(again[0]) && again[1] === "ok" && again[2] === "[1]", `...and away and back again with no Run: still ok, [1], not stale (${J(again)})`);
    // (kept once: run again here, leave and come back: the new output, not the one kept before)
    await set(["print('AGAIN')"]);
    await run(0);
    await fileNew();
    await back(a.id);
    ok((await out(0)) === "AGAIN", `...and put in its cell once: run again, away and back, the new output (${J(await out(0))})`);
  }
  // (an exception while away: back, its traceback, the cell failed, as when it is shown)
  {
    const a = await startAway("x = input('go? ')\nraise ValueError('away ' + x)");
    await answer("no");
    const e = await ended();
    await back(a.id);
    ok(a.away && e === "ended" && /ValueError: away no/.test(await out(0)) && (await state0()) === "failed", `an exception while away: its traceback and the cell failed when shown again (${J([await out(0), await state0()])})`);
  }
  // (Stop while away (the interpreter interrupted): back, interrupted, not ok)
  {
    const a = await startAway("x = input('go? ')\nprint('NOT REACHED')");
    await ev(`(sagebrush.kernels.get(${J(a.id)}).kernel.interrupt(), 1)`);
    const e = await ended();
    await back(a.id);
    ok(a.away && e === "ended" && /KeyboardInterrupt/.test(await out(0)) && !/NOT REACHED/.test(await out(0)) && (await state0()) === "interrupted", `a run stopped while away: interrupted when shown again, not ok (${J([await out(0), await state0()])})`);
    await ev("sagebrush.notebook.saved().then(() => 1, () => 1)");
    const stS = await stored(a.id);
    ok(stS?.ms == null, `...and its time isn't remembered: the stored ms is not the interrupted run's (${J(stS)})`);
  }
  // (the interpreter restarted while away, after the run ended: what it kept is gone with it, never shown fresh)
  {
    const a = await startAway("x = input('go? ')\nprint('BEFORE RESTART', x)");
    await answer("yes");
    const e = await ended();
    await ev(`(sagebrush.kernels.get(${J(a.id)}).kernel.restart(), 1)`);
    await until(`sagebrush.kernels.get(${J(a.id)}).kernel.ready === true`, 30000);
    await back(a.id);
    const o = await out(0), s0 = await state0();
    ok(a.away && e === "ended" && !/BEFORE RESTART/.test(o), `a restart while away drops what the run kept: not shown on return, its interpreter's output gone with it (${J([o, s0])})`);
  }
  // (its scheduler made it stale while away (here: its output said to come from elsewhere): back, its output, stale)
  {
    const a = await startAway("x = input('go? ')\nprint('THEN STALE', x)");
    await answer("yes");
    const e = await ended();
    await ev(`(sagebrush.kernels.get(${J(a.id)}).kernel.reactive.staleFromElsewhere(${J(a.cell)}), 1)`);
    await back(a.id);
    ok(a.away && e === "ended" && /THEN STALE yes/.test(await out(0)) && (await state0()) === "stale", `made stale by its scheduler while away: its output, stale, when shown again (${J([await out(0), await state0()])})`);
  }
  // (the load path, with nothing running: a cell its interpreter computed, made stale by its scheduler while the
  // notebook isn't shown (its output said to come from elsewhere), is stale when the notebook is shown again)
  {
    await fileNew();
    const id = await cur();
    await set(["print('LOADED')"]);
    await run(0);
    const cell = await ev("sagebrush.notebook.cells()[0].id");
    await ev("sagebrush.notebook.saved().then(() => 1, () => 1)");
    await fileNew();
    await ev(`(sagebrush.kernels.get(${J(id)}).kernel.reactive.staleFromElsewhere(${J(cell)}), 1)`);
    await back(id);
    ok((await out(0)) === "LOADED" && (await state0()) === "stale", `made stale by its scheduler while its notebook isn't shown, nothing running: stale when shown again (${J([await out(0), await state0()])})`);
  }
  // (a cell deleted from the notebook shown while its run waits: its run counts as stopped, nothing kept for later)
  {
    await fileNew();
    const id = await cur();
    await set(["x = input('go? ')\nprint('DELETED', x)", "print('other')"]);
    await ev("window.__runAw = sagebrush.notebook.runAll(); true");
    await until("!!sagebrush.notebook.cells()[0].out.querySelector('.stdin-field')", 30000);
    await ev("(window.__awField = sagebrush.notebook.cells()[0].out.querySelector('.stdin-field'), 1)");
    await ev(`(() => { sagebrush.notebook.cells()[0].el.querySelector('[data-a="del"]').click(); return 1; })()`);
    await answer("yes");
    const e = await ended();
    const kept = await ev(`sagebrush.kernels.get(${J(id)}).kernel.parked?.size ?? 0`);
    ok(e === "ended" && kept === 0 && !(await ev("[...document.querySelectorAll('#cells .cell .out')].some((o) => /DELETED/.test(o.textContent))")), `a cell deleted while its run waits (its notebook shown): nothing kept, its output nowhere (${J({ e, kept })})`);
  }

  // third review, F16: verify keeps which clip path an SVG reference names
  await set(["v = [1]", "w = v\nw[0] += 1", "from IPython.display import SVG, display\ndisplay(SVG('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"80\"><clipPath id=\"sbclip1\"><rect width=\"100\" height=\"80\"/></clipPath><clipPath id=\"sbclip2\"><rect width=\"200\" height=\"80\"/></clipPath><rect width=\"200\" height=\"80\" fill=\"blue\" clip-path=\"url(#sbclip%d)\"/></svg>' % (1 + v[0] % 2)))"]);
  await run([0, 1, 2]);
  await run(1);
  await run(2);
  const v16b = await ev("sagebrush.notebook.verify().then((r) => r.changed.length)");
  ok(v16b === 1, `F16: verify sees an SVG reference that names another clip path (${v16b} changed)`);

  // third review: a Python function named var is the user's; Sage private vars of any script, several arguments
  await set(["def var(name):\n    print('CALLED', name)", "var('_x')"]);
  await run([0, 1]);
  ok((await out(1)) === "CALLED _x", `a Python function named var is called as written (${await out(1)})`);
  await ev("sagebrush.notebook.setMode('sage'); true");
  await set(["var('_\u03b1')\nprint(_\u03b1)", "var('_x', '_y')\nprint(_x, _y)"]);
  await run([0, 1]);
  ok((await out(0)) === "_\u03b1" && (await out(1)) === "_x _y", `Sage var() of private names of any script, and of several (${await out(0)} | ${await out(1)})`);

  // fourth review: var() with keywords; a public name of any script; an escaped triple quote
  await set(["var('_x', domain='real')\nprint(_x^2)", "var('_x', latex_name='t')\n_x = _x + 1\nprint(_x)", "print(_x)"]);
  await run([0, 1, 2]);
  ok((await out(0)) === "_x^2" && (await out(1)) === "_x + 1" && /NameError/.test(await out(2)), `Sage private var() with domain= and latex_name= are each cell's own (${await out(0)} | ${await out(1)} | ${(await out(2)).split("\n").pop()})`);
  await set(["var('_x', domain='real')\nprint(assumptions())\nprint(solve(abs(_x) == 1, _x))\nforget()"]);
  await run(0);
  ok((await out(0)) === "[_x is real]\n[_x == 1, _x == -1]", `Sage private var() keeps domain='real' (${await out(0)})`);
  await set(["print(α^2)", "var('α')"]);
  await run([0, 1]);
  ok((await out(0)) === "α^2", `Sage var('α') defines α for the cell above (${await out(0)})`);
  await set(["x = 1", "print(x)", "x = 2\nprint(\"\"\"hello\\\"\"\"\nvar('x')\nbye\"\"\")", "print(x)"]);
  await run([0, 1, 2, 3]);
  ok((await out(2)) === "hello\"\"\"\nvar('x')\nbye" && (await out(3)) === "2", `an escaped triple quote does not end the string (${JSON.stringify([await out(2), await out(3)])})`);
  await ev("sagebrush.notebook.setMode('python'); true");

  // fourth review: class bodies through compound statements and nested scopes
  for (const [code, show, want] of [
    ["x = 2\nclass C:\n    x = 100\n    del x\n    y = x", "C.y", "2 2"],
    ["x = 2\nclass C:\n    if True:\n        x = 100\n        y = x", "C.y", "100 2"],
    ["x = 2\nclass C:\n    x = 100\n    f = lambda self: x", "C().f()", "2 2"],
    ["x = 2\nclass C:\n    x = 100\n    ys = [x for _i in range(1)]", "C.ys", "[2] 2"],
    ["x = 2\nclass C:\n    x = 100\n    if True:\n        def f(self): return x", "C().f()", "2 2"],
  ]) {
    await set(["x = 1", "print(x)", code, `print(${show}, x)`]);
    await run([0, 1, 2, 3]);
    ok((await out(3)) === want, `class body: ${JSON.stringify(code)} (${await out(3)})`);
  }

  // fifth review: del of a tuple; except as binding a class body's global; refused when undetermined
  // (the end of `except ... as x` deletes the global x: the reader prints C.y only)
  for (const [code, reader, want] of [
    ["x = 2\nclass C:\n    x = 100\n    z = 200\n    del (x, z)\n    y = x", "print(C.y, x)", "2 2"],
    ["x = 2\nclass C:\n    global x\n    try:\n        1/0\n    except ZeroDivisionError as x:\n        y = str(x)", "print(C.y)", "division by zero"],
  ]) {
    await set(["x = 1", "print(x)", code, reader]);
    await run([0, 1, 2, 3]);
    ok((await out(3)) === want, `class body: ${JSON.stringify(code)} (${await out(3)})`);
  }
  await set(["x = 1", "print(x)", "x = 2\nclass C:\n    x = 100\n    for _i in range(1):\n        del x\n        break\n        x = 200\n    y = x", "print(C.y, x)"]);
  await run([0, 1, 2, 3]);
  ok(/x is defined by cell 1 and cell 3/.test(await out(3)) && /x is also defined by/.test(await out(2)), `a class-body read that depends on a loop is not renamed: the several-definitions error (${(await out(2)).slice(0, 120)} | ${(await out(3)).slice(0, 120)})`);

  // sixth review: the target of except ... as x is the one after the type, not text in a string
  await set(["x = 1", "print(x)", "x = 2\ntry:\n    1/0\nexcept (ZeroDivisionError if 'as x:' else Exception) as x:\n    result = str(x)", "print(result)"]);
  await run([0, 1, 2, 3]);
  ok((await out(3)) === "division by zero", `except ... as x after a string containing "as x:" (${await out(3)})`);

  // the hardening review's review, F25: a renamed class and function keep their names (in this interpreter)
  await set(["class C:\n    pass\ndef f():\n    pass", "class C:\n    def m(self):\n        pass\ndef f():\n    pass\nprint(C.__name__, C.__qualname__, C.m.__qualname__, f.__name__, C())", "print(C.__name__)"]);
  await run([0, 1, 2]);
  ok(/^C C C\.m f <__main__\.C object at/.test(await out(1)) && (await out(2)) === "C", `renamed definitions keep their names (${await out(1)} | ${await out(2)})`);

  // a definition the class body declares global is qualified as the module's (as CPython)
  await set(["class Outer:\n    global gf, GC\n    def gf():\n        pass\n    class GC:\n        pass\nprint(gf.__qualname__, GC.__qualname__)"]);
  await run(0);
  ok((await out(0)) === "gf GC", `global definitions in a class body: module qualified names (${await out(0)})`);

  // fourth review, F16: verify compares an SVG's text as text
  await set(["v = [1]", "w = v\nw[0] += 1", "from IPython.display import SVG, display\ndisplay(SVG('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"300\" height=\"80\"><text x=\"0\" y=\"30\">id=\"sbclip'+str(v[0])+'\"</text></svg>'))"]);
  await run([0, 1, 2]);
  await run(1);
  await run(2);
  const v16c = await ev("sagebrush.notebook.verify().then((r) => r.changed.length)");
  ok(v16c === 1, `F16: verify sees SVG text that differs, though it looks like an id (${v16c} changed)`);
  await ev("sagebrush.notebook.setMode('python'); true");

  // second review: generators made or reseeded without a seed draw from the cell's seed too
  await set(["import random\nimport numpy as np\nrandom.seed()\nprint(random.Random().random(), np.random.RandomState().rand(), random.random())"]);
  await run(0);
  const g1 = await out(0);
  await run(0);
  ok((await out(0)) === g1, `random.Random(), RandomState() and random.seed() without a seed repeat in a cell (${g1})`);

  // per-cell seeds: a cell draws the same random numbers however often it runs; verify agrees
  await fileNew();
  await set(["import random\nimport numpy as np\nprint(random.random(), np.random.rand())", "x = random.randint(1, 10**9)\nprint(x)"]);
  await run([0, 1]);
  const r1 = [await out(0), await out(1)];
  await run(1);
  await run(0);
  const r2 = [await out(0), await out(1)];
  // (any float in [0, 1): a draw below 1e-4 prints as 5.98e-05)
  ok(r1[0] === r2[0] && r1[1] === r2[1] && r1[0].split(" ").length === 2 && r1[0].split(" ").every((s) => { const v = Number(s); return s !== "" && v >= 0 && v < 1; }), `a cell's random numbers are the same on every run (${r1.join(" | ")})`);
  const vs = await ev("sagebrush.notebook.verify().then((r) => r.changed.length)");
  ok(vs === 0, `...and in a fresh interpreter: verify finds no difference (${vs})`);
  ok(/^[0-9a-f]{64}$/.test(await ev("sagebrush.notebook.meta.seed")), "the notebook's seed is in its document");

  // TimeTravel: resuming a version recomputes it (the same random numbers: per-cell seeds)
  await fileNew();
  await set(["import random\nr = random.random()", "with open('f.txt', 'w') as f:\n    f.write(str(r))", "print(open('f.txt').read()[:8])"]);
  await run([0, 1, 2]);
  const x0 = await out(2);
  await ev("sagebrush.notebook.saved().then(() => 1)");
  await until(`(() => { const h = sagebrush.history; return h.versions().some((v) => /random\\.random/.test(h.docAt(v.time).cells[0]?.code ?? "")); })()`, 15000);
  await set(["r = 5"]);
  await run(0);
  ok((await out(2)) === "5", "after the edit, the file holds 5");
  await ev("sagebrush.notebook.saved().then(() => 1)");
  await until(`(() => { const h = sagebrush.history; return h.versions().some((v) => /^r = 5/.test(h.docAt(v.time).cells[0]?.code ?? "")); })()`, 15000);
  const target = await ev(`(() => { const h = sagebrush.history; const vs = h.versions(); const v = [...vs].reverse().find((v) => /random\.random/.test(h.docAt(v.time).cells[0]?.code ?? "")); return v ? { time: v.time, id: localStorage.getItem('sagebrush-current') } : null; })()`);
  ok(!!target, "TimeTravel has the version before the edit");
  // Revert to this version: the cells as they were, computed again (the same random number, through the file)
  await ev("document.querySelector('#ttbtn').click(); true");
  await until("!document.querySelector('#timetravel').hidden && sagebrush.history?.versions().length > 1", 10000);
  await ev(`(() => { const s = document.querySelector('#ttslider'), vs = sagebrush.history.versions(); s.value = vs.findIndex((v) => v.time === ${JSON.stringify(target.time)}); s.dispatchEvent(new Event('input')); return true; })()`);
  ok(!(await ev("!!document.querySelector('#ttresume')")), "TimeTravel has one button: Revert to this version");
  await ev("window.sagebrush.replayReport = null; document.querySelector('#ttrevert').click(); true");
  await until("window.sagebrush?.replayReport", 30000);
  const rep = await ev("sagebrush.replayReport");
  ok(rep.recomputed && rep.ran.length === 3 && (await out(2)) === x0 && /random\.random/.test(await ev("sagebrush.notebook.cells()[0].ta.value")), `reverting computes the version again: the same random number through the file (${await out(2)} = ${x0}; ${await ev("document.querySelector('#status').textContent")})`);
  // an old Resume link still works
  await send("Page.navigate", { url: base.replace("?reactive", "") + `?resume=${encodeURIComponent(target.id)}&at=${encodeURIComponent(target.time)}` });
  // (the replay's write, which the new notebook may not make, waits on its prompt (the write-wait design): the person
  // closes it unanswered (Escape), so it is refused, and the replay ends)
  await until("window.sagebrush?.replayReport || !!document.querySelector('#filesbar')?.open", 30000);
  if (await ev("!window.sagebrush?.replayReport && !!document.querySelector('#filesbar')?.open")) for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until("window.sagebrush?.replayReport", 30000);
  // (the new notebook starts with file changes off, like every notebook (confinement 1b): the person allows them, as
  // a person does, and runs it again, so the version's file is written and read)
  await until(ready);
  await allowFiles(send, ev);
  await ev("sagebrush.notebook.runAll().then(() => 1)");
  ok((await out(2)) === x0, "an old Resume from here link computes the version in a new notebook, once its file changes are allowed");
  await until(ready);

  // Sage mode
  await fileNew();
  await ev("sagebrush.notebook.setMode('sage'); true");
  await set(["R.<x> = QQ[]", "f = x^2 - 1\nprint(f.factor())"]);
  await run([0, 1]);
  ok((await out(1)) === "(x - 1) * (x + 1)", `Sage: R.<x> = QQ[] defines x for the cell below (${await out(1)})`);
  await set(["var('y')", "print((y^2).diff(y))"]);
  await run([0, 1]);
  ok((await out(1)) === "2*y", `Sage: var('y') defines y (${await out(1)})`);

  // a reload: the outputs are shown, stale; running a cell runs its stale ancestors
  await ev("sagebrush.notebook.setMode('python'); true");
  await set(["u = 2", "v = u * 3", "print(v)"]);
  await run([0, 1, 2]);
  ok((await out(2)) === "6", "u, v, print(v)");
  await ev("sagebrush.notebook.saved().then(() => 1)");
  await send("Page.reload");
  await until(ready);
  await until(`sagebrush.notebook.cells().length >= 3 && sagebrush.notebook.cells()[2].el.classList.contains('stale')`, 10000);
  ok((await out(2)) === "6", "after a reload, the outputs are shown, stale");
  // the last run times are kept in the document: a stale cell and the Run stale button give estimates
  const est = await ev("[sagebrush.notebook.cells()[1].time.textContent, document.querySelector('#runstale').textContent]");
  ok(/^stale \(~\d+ ms\)$/.test(est[0]) && /^Run 3 stale \(<1 s\)$/.test(est[1]), `after a reload, time estimates from the last runs (${JSON.stringify(est)})`);
  const before = JSON.stringify(await ev("sagebrush.notebook.graph().map((c) => [c.state, c.reads, c.defines])"));
  r = await run(2);
  ok(JSON.stringify(r?.ran) === "[0,1,2]" && (await out(2)) === "6", `running the last cell first runs its stale ancestors (${JSON.stringify(r?.ran)}; before: ${before}; ${await out(2)})`);

  // last run times merge with changes from elsewhere: there only -> taken (and known to the
  // scheduler); here only -> kept; a document without them changes nothing
  const tm = await ev(`(() => {
    const nb = sagebrush.notebook, R = 1e12;
    const doc = (rev, ms0, code1) => { const d = nb.snapshot(); d.rev = rev; d.cells = d.cells.map((c, i) => ({ ...c, ...(i === 0 ? { ms: ms0 } : {}), ...(i === 1 && code1 != null ? { code: code1 } : {}) })); if (ms0 === null) delete d.cells[0].ms; return d; };
    const c0 = nb.cells()[0], c1 = nb.cells()[1], code1 = c1.ta.value;
    nb.applyRemote(doc(R + 1, 100, code1));
    c1.ta.value = code1 + "  # here"; c1.ta.dispatchEvent(new Event("input", { bubbles: true }));
    nb.applyRemote(doc(R + 2, 200, code1));
    const a = [c0.ms, nb.reactive.times.get(c0.id), c1.ta.value.endsWith("# here")];
    c0.ms = 300;
    nb.applyRemote(doc(R + 3, 200, code1 + "  # here"));
    const b = c0.ms;
    nb.applyRemote(doc(R + 4, null, code1 + "  # here"));
    return [...a, b, c0.ms, nb.snapshot().cells[0].ms];
  })()`);
  ok(JSON.stringify(tm) === "[200,200,true,300,300,300]", `run times merge: taken from elsewhere, kept from here (${JSON.stringify(tm)})`);

  // a redefinition that may not run (William, October 12): the new name
  // starts as the previous value, so a skipped one leaves it, as in Python;
  // the cell then reads the previous definition (editing it reruns the
  // cell); its line numbers are as written (the initialization runs on the
  // first statement's line, not a line of its own)
  await fileNew();
  await ev("sagebrush.notebook.setBudget(Infinity); true");
  await set(["w = 1", "if False:\n    w = 2\nprint('W', w)", "print('V', w)"]);
  r = await run([0, 1, 2]);
  ok(JSON.stringify(r?.errors) === "[]" && (await out(1)) === "W 1" && (await out(2)) === "V 1", `a skipped redefinition leaves the previous value (${await out(1)}, ${await out(2)}; ${JSON.stringify(r)})`);
  await set(["w = 5"]);
  r = await run(0);
  ok((await out(1)) === "W 5" && (await out(2)) === "V 5", `editing the previous definition reruns it (${await out(1)}, ${await out(2)})`);
  await set([null, "if False:\n    w = 2\nprint('W', w)\n1/0"]);
  await run(1);
  const tb = await out(1);
  ok(/line 4/.test(tb) && /ZeroDivisionError/.test(tb) && !/\u02b9|page-order/.test(tb), `its traceback has the line as written, and no internal names (${JSON.stringify(tb)})`);
  // (the initialization reads no name of the cell's but the previous one:
  // a user's hasattr is not called; it comes after a docstring and a
  // __future__ import; a `global w` outside functions stays legal:
  // the Codex review's REACT-8C82-1, -2)
  await set(["w = 1\nhasattr = 7\n__import__ = 8", "'''doc'''\nfrom __future__ import annotations\nglobal w\nif False:\n    w = 2\nprint('W', w, __doc__)", "print('V', w)"]);
  r = await run([0, 1, 2]);
  ok(JSON.stringify(r?.errors) === "[]" && /^W 1 (doc|None)$/.test(await out(1)) && (await out(2)) === "V 1", `the initialization after the prologue, with a global and a user's hasattr (${await out(1)}, ${await out(2)}; ${JSON.stringify(r)})`);
  // (a statement on the prologue's line, `"doc"; print(w)`: the
  // initialization goes between them, and the line numbers stay as written:
  // REACT-5EE9-1)
  await set(["w = 1", "\"doc\"; print('W', w); False and (w := 2)\nprint('W2', w)", "print('V', w)"]);
  r = await run([0, 1, 2]);
  ok(JSON.stringify(r?.errors) === "[]" && (await out(1)) === "W 1\nW2 1" && (await out(2)) === "V 1", `an initialization inside the prologue's line (${await out(1)}, ${await out(2)}; ${JSON.stringify(r)})`);
  await set([null, "\"doc\"; print('W', w); False and (w := 2)\nprint('W2', w)\n1/0"]);
  await run(1);
  const tb2 = await out(1);
  ok(/^W 1\nW2 1\n/.test(tb2) && /line 3/.test(tb2) && !/ʹ|page-order/.test(tb2), `its traceback has the line as written (${JSON.stringify(tb2)})`);
  // (and when the line goes on after a backslash, REACT-D2C5-2)
  await set(["w = 1", "\"doc\"; \\\nprint('W', w); False and (w := 2)\nprint('W2', w)", "print('V', w)"]);
  r = await run([0, 1, 2]);
  ok(JSON.stringify(r?.errors) === "[]" && (await out(1)) === "W 1\nW2 1" && (await out(2)) === "V 1", `an initialization after a prologue going on after a backslash (${await out(1)}, ${await out(2)}; ${JSON.stringify(r)})`);
  // (a module's global after an import, or a comprehension's :=, is valid Python: REACT-D2C5-3)
  await set(["w = 1", "if False:\n    import math as w\nglobal w\nprint('W', w)", "from math import floor\nglobal floor\nprint(floor(3.5))", "[(z := 2) for _ in [0]]\nglobal z\nprint(z)"]);
  r = await run([0, 1, 2, 3]);
  ok((await out(1)) === "W 1" && (await out(2)) === "3" && (await out(3)) === "2", `a global after an import or a comprehension's := (${await out(1)}, ${await out(2)}, ${await out(3)}; ${JSON.stringify(r)})`);
  // MATLAB (src/dataflow.ts's matlab mode): definitions and reads flow the same way;
  // a function defined in a cell is a definition; ans links no cells
  await fileNew();
  await ev("sagebrush.notebook.setMode('matlab'); sagebrush.notebook.setBudget(Infinity); true");
  await set(["x = 2;", "y = twice(x)", "function r = twice(v)\n  r = 2 * v;\nend", "3 + 4", "ans"]);
  r = await run([0, 1, 2, 3, 4]);
  ok(JSON.stringify(r?.errors) === "[]" && /y =\s+4/.test(await out(1)), `MATLAB cells run in graph order, the function first (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  await set(["x = 5;"]);
  r = await run(0);
  ok(JSON.stringify(r?.ran) === "[0,1]" && /y =\s+10/.test(await out(1)), `editing x reruns y = twice(x) only (${JSON.stringify(r?.ran)}, ${JSON.stringify(await out(1))})`);

  // R (opaque cells until R has a def/use analysis): the reported case. Cell 1 `v <- 5`, cell 2 `v`; cell 1 becomes
  // `v <- 939393` and is run: cell 2 reruns and shows it (autorun), or is marked stale (budget 0); it never keeps
  // [1] 5 as if current
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); sagebrush.notebook.setBudget(Infinity); true");
  // (switching into R starts R's interpreter: the notebook is reactive again once it is ready)
  ok(await until("!!sagebrush.notebook.reactive && sagebrush.kernel?.ready", 30000), "an R notebook is reactive");
  await set(["v <- 5", "v"]);
  r = await run([0, 1]);
  ok((await out(1)) === "[1] 5", `R: cell 2 shows v (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  await set(["v <- 939393"]);
  r = await run(0);
  ok(JSON.stringify(r?.ran) === "[0,1]" && (await out(1)) === "[1] 939393", `R, autorun: rerunning cell 1 reruns cell 2, which shows [1] 939393 (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  await ev("sagebrush.notebook.setBudget(0); true");
  await set(["v <- 42"]);
  r = await run(0);
  ok(JSON.stringify(r?.ran) === "[0]" && JSON.stringify(r?.stale) === "[1]" && (await has(1, "stale")), `R, no autorun: cell 2 is marked stale, not left showing an old value as current (${JSON.stringify(r)})`);
  r = await run(1);
  ok((await out(1)) === "[1] 42" && !(await has(1, "stale")), `R: running the stale cell shows the new value (${JSON.stringify(await out(1))})`);
  // (a failing R cell doesn't stop the ones below it: they don't wait on it)
  await ev("sagebrush.notebook.setBudget(Infinity); true");
  await set(["stop('oops')", "print(42L)"]);
  // (print(42L) reads nothing stop('oops') could bind (the R names analysis, on by default): both run as one action,
  // the failure stopping nothing)
  r = await run([0, 1]);
  ok(JSON.stringify(r?.ran) === "[0,1]" && (await out(1)) === "[1] 42", `R: a cell below a failing one still runs (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  // (R's names analysis is off by default: rerunning w <- 3 reruns every cell below it)
  await set(["v <- 1", "w <- 2", "v", "w"]);
  await run([0, 1, 2, 3]);
  await set([null, "w <- 3"]);
  r = await run(1);
  ok(JSON.stringify(r?.ran) === "[1,2,3]" && (await out(3)) === "[1] 3" && (await out(2)) === "[1] 1", `R, the names analysis off by default: rerunning w <- 3 reruns every cell below it (${JSON.stringify(r)})`);

  // A Run issued while another action is in flight waits, marked queued, and then ends as its own action says: a
  // syntax error is shown (it never queues the cell), and a run right after a language switch (whose reset is in
  // flight) runs in the new language.  (Each once hung, unmarked: web/test-notebook.mjs after Magma.)
  await fileNew();
  await ev("sagebrush.notebook.setMode('python'); sagebrush.notebook.setBudget(Infinity); true");
  await until("sagebrush.kernel?.ready", 30000);
  await set(["import time\ntime.sleep(2)\nslow = 1", "1 +"]);
  void ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)").catch(() => {});
  // (the first cell running, not only queued: reactive.busy is set as soon as its run is queued, so a Run issued then
  //  could find nothing running and miss a dropped-while-running bug; Codex on #13772)
  // (and the scheduler busy then too: a Run issued while it wrongly reports idle would skip the queue; Codex on #13772)
  await until(`sagebrush.notebook.cells()[0].el.classList.contains("running")`, 10000).catch(() => {});
  const busy = await ev(`sagebrush.notebook.cells()[0].el.classList.contains("running") && !!sagebrush.notebook.reactive?.busy`);
  const syn = await within(run(1), 30000);
  const said = (i, re) => until(`${re}.test(sagebrush.notebook.cells()[${i}].out.textContent) && !sagebrush.notebook.cells()[${i}].el.classList.contains("queued")`, 30000).catch(() => false);
  ok(busy && syn !== "hung" && (await said(1, /SyntaxError/)) && (await has(1, "error")),
    `a syntax error run while another cell runs (and the scheduler is busy) shows its error, not a queued mark (busy ${busy}; ${JSON.stringify(await out(1))}; ${JSON.stringify(syn)})`);
  // (Magma: switched to and run at once, a syntax error; then R, switched to and run at once)
  await ev("sagebrush.notebook.setMode('magma'); true");
  await set(["x := ;", null]);
  const mag = await within(run(0), 60000);
  ok(mag !== "hung" && (await said(0, /bad syntax/)), `Magma, run right after the switch: its syntax error is shown (${JSON.stringify((await out(0)).slice(0, 80))})`);
  await ev("sagebrush.notebook.setMode('r'); true");
  await set(["1L + 2L", null]);
  const rr = await within(run(0), 60000);
  ok(rr !== "hung" && (await said(0, /^\[1\] 3\s*$/)), `R, run right after the switch from Magma: it runs as R (${JSON.stringify(await out(0))})`);

  // The same R pages with R's names analysis OFF (?rnames=0: every R cell opaque, #12615's rule), as #12615 tested them
  const okOff = (c, msg) => ok(c, "R names off: " + msg);
  await send("Page.navigate", { url: base + "&rnames=0" });
  await until(ready);
  // R (opaque cells until R has a def/use analysis): the reported case. Cell 1 `v <- 5`, cell 2 `v`; cell 1 becomes
  // `v <- 939393` and is run: cell 2 reruns and shows it (autorun), or is marked stale (budget 0); it never keeps
  // [1] 5 as if current
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); sagebrush.notebook.setBudget(Infinity); true");
  // (switching into R starts R's interpreter: the notebook is reactive again once it is ready)
  okOff(await until("!!sagebrush.notebook.reactive && sagebrush.kernel?.ready", 30000), "an R notebook is reactive");
  await set(["v <- 5", "v"]);
  r = await run([0, 1]);
  okOff((await out(1)) === "[1] 5", `R: cell 2 shows v (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  await set(["v <- 939393"]);
  r = await run(0);
  okOff(JSON.stringify(r?.ran) === "[0,1]" && (await out(1)) === "[1] 939393", `R, autorun: rerunning cell 1 reruns cell 2, which shows [1] 939393 (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  await ev("sagebrush.notebook.setBudget(0); true");
  await set(["v <- 42"]);
  r = await run(0);
  okOff(JSON.stringify(r?.ran) === "[0]" && JSON.stringify(r?.stale) === "[1]" && (await has(1, "stale")), `R, no autorun: cell 2 is marked stale, not left showing an old value as current (${JSON.stringify(r)})`);
  r = await run(1);
  okOff((await out(1)) === "[1] 42" && !(await has(1, "stale")), `R: running the stale cell shows the new value (${JSON.stringify(await out(1))})`);
  // (a failing R cell doesn't stop the ones below it: they don't wait on it)
  await ev("sagebrush.notebook.setBudget(Infinity); true");
  await set(["stop('oops')", "print(42L)"]);
  r = await run(0);
  okOff(JSON.stringify(r?.ran) === "[0,1]" && (await out(1)) === "[1] 42", `R: a cell below a failing one still runs (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);

  // R's names analysis ON (?rnames=1, through the analyzer worker): the names R cells use, so rerunning w <- 3 reruns
  // w's reader, not v's; and the reported case still reruns its reader
  const okOn = (c, msg) => ok(c, "R names on: " + msg);
  await send("Page.navigate", { url: base + "&rnames=1" });
  await until(ready);
  await fileNew();
  await ev("sagebrush.notebook.setMode('r'); sagebrush.notebook.setBudget(Infinity); true");
  okOn(await until("!!sagebrush.notebook.reactive && sagebrush.kernel?.ready", 30000), "an R notebook is reactive");
  await set(["v <- 5", "v"]);
  await run([0, 1]);
  await set(["v <- 939393"]);
  r = await run(0);
  okOn(JSON.stringify(r?.ran) === "[0,1]" && (await out(1)) === "[1] 939393", `R, autorun: rerunning cell 1 reruns cell 2 (${JSON.stringify(await out(1))}; ${JSON.stringify(r)})`);
  await set(["v <- 1", "w <- 2", "v", "w"]);
  await run([0, 1, 2, 3]);
  await set([null, "w <- 3"]);
  r = await run(1);
  okOn(JSON.stringify(r?.ran) === "[1,3]" && (await out(3)) === "[1] 3" && (await out(2)) === "[1] 1", `R: rerunning w <- 3 reruns w's reader only (${JSON.stringify(r)})`);

} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
