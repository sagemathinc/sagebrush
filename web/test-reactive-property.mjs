// ci: web-browser/notebook order=82
// The reactive notebook's package-state PROPERTY (round 15), on random notebooks and random actions, in headless
// Chromium on the full page (web/dist), against an oracle that shares nothing with the scheduler: after every action,
//   - every cell not marked stale shows exactly what a FRESH Run all gives: a new CPython process, the cells' current
//     code and the workspace's current files in a new directory, every cell run in Run all's order (page order, a
//     name's object changed in place by its updaters before its readers: src/notebook-graph.ts), manual ones included;
//   - report.txt changed only by a writer the action may run, from the action list alone: a Run of the writer (or of
//     a cell using, or edited from using, the dict its manual writer defines: that cell's name family), Run all, or
//     Run stale running a writer that was stale (marked) and isn't manual;
//   - Run stale ran only cells that were stale (marked) and aren't manual.
// Notebooks of 3-6 cells: a dict `data` defined in the first (with a write of report.txt, manual, or neither), then
// readers of workspace module state (import store as s, from store import rate, from store import child, two packages
// pa and pb sharing dep), setters (s.rate = k, s.cfg['k'] = k in place, dep.factor = k), updaters of `data` from
// module state, a reader of `data`, writers of report.txt, cells defining `val` and setters fed by it (s.rate = val;
// round 16); random cells manual. Actions: edit a module's default, edit a cell defining val and run it, edit a cell (add, remove or change a setter, change a reader) and run it, Run a cell, Run stale, Run all, a draft of
// report.txt, delete a cell, move a cell. Fixed seeds (PROP_SEEDS; default 1-200 on the nightly schedule (GITHUB_EVENT_NAME=schedule), 1-50 otherwise, as
// @sagebrush ruled Dec 16 2026 for CI time), PROP_STEPS (default 20) each;
// a failing seed is printed with its notebook and a minimal action list (the first PROP_MINIMIZE failures, default 4).
//   bun web/build.ts && python3 web/serve.py 8765 &  node web/test-reactive-property.mjs
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";
const base = (process.env.SB_URL ?? "http://127.0.0.1:8765/") + "?reactive";
let port = Number(process.env.CDP_PORT) || 0; // (CDP_PORT: several agents' runs do not collide)
const profile = mkdtempSync(join(tmpdir(), "sb-reactive-"));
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
const ready = "window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready";
const set = (codes) => ev(`(() => { const nb = sagebrush.notebook; const cs = ${JSON.stringify(codes)}; for (let i = 0; i < cs.length; i++) { if (cs[i] === null) continue; while (nb.cells().length <= i) nb.addCell(''); nb.setInput(nb.cells()[i], cs[i]); } return true; })()`);
const fileNew = async () => {
  const k = await ev("sagebrush.kernel.uid");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 15000);
  await sleep(300);
  await allowFiles(send, ev); // (the writers write report.txt: the person allows it, as a person does)
};
// (the person's next Run after allowing applies the widening: a new interpreter (confinement phase 2))
const widen = async () => {
  await ev("(window.__fnW = sagebrush.kernel.worker, 1)");
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => 1)");
  await until("sagebrush.kernel.ready && sagebrush.kernel.worker !== window.__fnW", 15000);
};
const settled = () => until("!sagebrush.files.queue().draining && !sagebrush.files.queue().paths");
// (the scheduler's actions are serial: one more, empty, waits for those before it)
const quiet = () => ev("sagebrush.notebook.reactive.plan([]).then(() => true)");
const makeManual = (i) => ev(`(() => { const c = sagebrush.notebook.cells()[${i}]; c.menuBtn.click(); document.querySelector('.sbnb-menu [data-m="manual"]').click(); return true; })()`);
const watchExecs = () => ev(`(() => { const k = sagebrush.kernel; if (!k.__execsWatched) { k.__execsWatched = true; k.on("execute", (r) => { if (r && r.cell) (window.__execs ??= []).push(r.cell); }); } window.__execs = []; return true; })()`);
const execs = () => ev(`(() => { const ids = sagebrush.notebook.cells().map(c => c.id); return (window.__execs ?? []).map(id => ids.indexOf(id)); })()`);
// what the page shows: each cell's output, and whether it is marked stale
const shown = () => ev("sagebrush.notebook.cells().map((c) => ({ out: c.out.textContent.trim(), stale: c.el.classList.contains('stale'), edited: c.el.classList.contains('edited') }))");
const readText = (p) => ev(`sagebrush.workspace.stat(${JSON.stringify(p)}).then((e) => e ? sagebrush.workspace.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.content)) : null)`);
let delivered;
const put = async (path, content) => {
  const exists = await ev(`sagebrush.workspace.stat(${JSON.stringify(path)}).then((e) => !!e)`);
  await ev(exists ? `sagebrush.workspace.write(${JSON.stringify(path)}, ${JSON.stringify(content)}).then(() => true)` : `sagebrush.workspace.create(${JSON.stringify(path)}, {content: ${JSON.stringify(content)}}).then(() => true)`);
  return delivered(path);
};
const removed = async (...paths) => {
  for (const p of paths) {
    if (!(await ev(`sagebrush.workspace.stat(${JSON.stringify(p)}).then(e => !!e)`))) continue;
    await ev(`sagebrush.workspace.remove(${JSON.stringify(p)}).then(() => true)`);
    await delivered(p);
  }
};

// ---- the oracle: a fresh CPython, the cells' code and the files as they are now, Run all's order
const ORACLE = `
import sys, json, os, io, contextlib, tempfile, shutil
spec = json.load(sys.stdin)
d = tempfile.mkdtemp()
for p, c in spec["files"].items():
    fp = os.path.join(d, p.lstrip("/"))
    os.makedirs(os.path.dirname(fp), exist_ok=True)
    with open(fp, "w") as f:
        f.write(c)
os.chdir(d)
sys.path.insert(0, d)
sys.dont_write_bytecode = True
g = {"__name__": "__main__"}
out = [None] * len(spec["cells"])
for i in spec["order"]:
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            exec(compile(spec["cells"][i], "<cell %d>" % (i + 1), "exec"), g)
    except BaseException as e:
        buf.write("EXC %s: %s" % (type(e).__name__, e))
    out[i] = buf.getvalue().strip()
shutil.rmtree(d, ignore_errors=True)
print(json.dumps(out))
`;
// Run all's order for these notebooks (src/notebook-graph.ts): page order, except that the cells changing `data` in
// place (its updaters) run after its definer, in page order, and before the cells reading it; nothing else links cells
// by name (every other name is the cell's own)
const runAllOrder = (cells) => {
  const edges = cells.map(() => new Set()), indeg = cells.map(() => 0);
  const edge = (a, b) => { if (a !== b && !edges[a].has(b)) { edges[a].add(b); indeg[b]++; } };
  const ups = cells.map((c, i) => (c.kind === "updater" ? i : -1)).filter((i) => i >= 0);
  cells.forEach((c, i) => { if (c.data && i !== 0) edge(0, i); });
  for (let k = 0; k + 1 < ups.length; k++) edge(ups[k], ups[k + 1]);
  cells.forEach((c, i) => { if (c.kind === "reader-data") for (const u of ups) edge(u, i); });
  const order = [], done = new Set();
  while (order.length < cells.length) {
    const i = cells.findIndex((_, j) => !done.has(j) && indeg[j] === 0);
    done.add(i);
    order.push(i);
    for (const j of edges[i]) indeg[j]--;
  }
  return order;
};
const oracle = (files, cells) => JSON.parse(execFileSync("python3", ["-I", "-c", ORACLE], { input: JSON.stringify({ files, cells: cells.map((c) => c.code), order: runAllOrder(cells) }), encoding: "utf8" }));

// ---- the grammar
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (rand, xs) => xs[Math.floor(rand() * xs.length)];
// a cell (u: its own suffix, so that no two cells share a name but `data`)
const cellOf = (kind, u, k) => {
  const s = `s${u}`;
  const code = {
    "reader-rate": `import store as ${s}\nprint(${s}.rate)`,
    "reader-from": `from store import rate as rate${u}\nprint(rate${u})`,
    "reader-child": `from store import child as child${u}\nprint(child${u}.level)`,
    "reader-cfg": `import store as ${s}\nprint(${s}.cfg['k'])`,
    "reader-pa": `import pa as pa${u}\nprint(pa${u}.scale)`,
    "reader-pb": `import pb as pb${u}\nprint(pb${u}.bonus)`,
    "setter-rate": `import store as ${s}\n${s}.rate = ${k}`,
    "setter-cfg": `import store as ${s}\n${s}.cfg['k'] = ${k}`,
    "setter-dep": `import dep as d${u}\nd${u}.factor = ${k}`,
    // (round 16: a setter fed by name, from the nearest cell above defining val: the first, or a value cell)
    "setter-val": `import store as ${s}\n${s}.rate = val`,
    "value": `val = ${k}`,
    "no-setter": `import store as ${s}`,
    "updater-rate": `import store as r${u}\ndata['r${u}'] = r${u}.rate`,
    "updater-pa": `import pa as a${u}\ndata['a${u}'] = a${u}.scale`,
    "reader-data": "print(sorted(data.items()))",
    "writer": `import store as ${s}\nwith open("report.txt", "w") as fh${u}:\n    fh${u}.write("W${u}:" + str(${s}.rate))`,
  }[kind];
  const k2 = kind.startsWith("updater") ? "updater" : kind;
  return { kind: k2, code, u, data: kind.startsWith("updater") || kind === "reader-data", writer: kind === "writer" };
};
// (the first cell: `data`, and `val` for the setters fed by it; with a manual writer of report.txt, or not)
const definerCode = (writer, v) => `data = {}\nval = ${v}${writer ? '\nwith open("report.txt", "w") as fh0:\n    fh0.write("Original")' : ""}`;
const KINDS = ["value", "value", "setter-val", "setter-val", "setter-val", "reader-rate", "reader-rate", "reader-from", "reader-child", "reader-cfg", "reader-pa", "reader-pb", "setter-rate", "setter-rate", "setter-cfg", "setter-dep",
  "updater-rate", "updater-rate", "updater-pa", "reader-data", "writer", "writer"];
const EDIT_KINDS = [...KINDS, "no-setter", "no-setter"];
// A seed's notebook and its actions, data only (each action's cell numbers are taken modulo the cells there are then)
const generate = (seed) => {
  const rand = rng(seed);
  let u = 0;
  const first = rand() < 0.4
    ? { kind: "definer", code: definerCode(true, 1), u: u++, data: true, writer: true, manual: true }
    : { kind: "definer", code: definerCode(false, 1), u: u++, data: true, writer: false, manual: rand() < 0.25 };
  const cells = [first];
  const count = 3 + Math.floor(rand() * 4);
  while (cells.length < count) cells.push({ ...cellOf(pick(rand, KINDS), u++, 2 + Math.floor(rand() * 4)), manual: rand() < 0.2 });
  const files = { S: 1 + Math.floor(rand() * 2), F: 42, B: 0 };
  const actions = [];
  let draft = 0;
  for (let i = 0; i < STEPS; i++) {
    const x = rand();
    if (x < 0.1) {
      const which = pick(rand, ["S", "S", "F", "B"]);
      actions.push({ t: "module", which, value: which === "S" ? 1 + Math.floor(rand() * 5) : which === "F" ? 40 + Math.floor(rand() * 10) : Math.floor(rand() * 4) });
    } else if (x < 0.17) actions.push({ t: "value", k: Math.floor(rand() * 5), value: 2 + Math.floor(rand() * 6) });
    else if (x < 0.27) actions.push({ t: "edit", k: 1 + Math.floor(rand() * 5), kind: pick(rand, EDIT_KINDS), u: u++, value: 2 + Math.floor(rand() * 4) });
    else if (x < 0.52) actions.push({ t: "run", k: Math.floor(rand() * 6) });
    else if (x < 0.7) actions.push({ t: "stale" });
    else if (x < 0.76) actions.push({ t: "all" });
    else if (x < 0.84) actions.push({ t: "draft", n: ++draft });
    else if (x < 0.92) actions.push({ t: "delete", k: 1 + Math.floor(rand() * 5) });
    else actions.push({ t: "move", k: 1 + Math.floor(rand() * 5), up: rand() < 0.5 });
  }
  return { cells, files, actions };
};
const moduleFiles = (f) => ({
  "/store/__init__.py": `rate = ${f.S}\ncfg = {'k': 0}`,
  "/store/child.py": "import store\nlevel = store.rate * 10",
  "/dep.py": `factor = ${f.F}`,
  "/pa.py": "import dep\nscale = dep.factor * 2",
  "/pb.py": `import dep\nbonus = dep.factor + ${f.B}`,
});
const fileOf = { S: "/store/__init__.py", F: "/dep.py", B: "/pb.py" };
// (the cells defining val: the first, and the value cells)
const valueCells = (cells) => cells.flatMap((c, i) => (i === 0 || c.kind === "value" ? [i] : []));
// (the cell an edit, a deletion or a move acts on: never the first, `data`'s definer)
const kOf = (a, cells) => 1 + (a.k % Math.max(1, cells.length - 1));
const say = (a, cells) => ({
  module: () => `edit ${fileOf[a.which]} (${a.which === "S" ? "rate" : a.which === "F" ? "factor" : "bonus"} ${a.value})`,
  edit: () => `edit cell ${kOf(a, cells) + 1} to ${cellOf(a.kind, a.u, a.value).code.replace(/\n/g, "; ")} and run it`,
  run: () => `Run cell ${(a.k % cells.length) + 1}`,
  value: () => { const vs = valueCells(cells), k = vs[a.k % vs.length]; return `edit cell ${k + 1} to define val = ${a.value} and run it`; },
  stale: () => "Run stale",
  all: () => "Run all",
  draft: () => `draft ${a.n} of report.txt`,
  delete: () => `delete cell ${kOf(a, cells) + 1}`,
  move: () => `move cell ${kOf(a, cells) + 1} ${a.up ? "up" : "down"}`,
}[a.t]());
const describe = (cells) => cells.map((c, i) => `[${i + 1}${c.manual ? " manual" : ""}] ${c.code.replace(/\n/g, "; ")}`).join("  ");

// ---- one replay of a seed's notebook and actions: null, or the first failure {step, why}
const STEPS = Number(process.env.PROP_STEPS ?? 20);
const play = async (spec, actions, log = []) => {
  await fileNew();
  await widen();
  await ev("sagebrush.notebook.setBudget(10000); true");
  const files = { ...spec.files };
  for (const [p, c] of Object.entries(moduleFiles(files))) await put(p, c);
  await removed("/report.txt");
  const cells = spec.cells.map((c) => ({ ...c }));
  await set(cells.map((c) => c.code));
  for (let i = 0; i < cells.length; i++) if (cells[i].manual) await makeManual(i);
  await ev("sagebrush.notebook.runAll().then(() => true)");
  await settled();
  await quiet();
  let failure = null;
  // (what the actions did so far, for the witness a failure is of: a setter removed (edited into something else, deleted)
  // or moved; the setters run, each by its own suffix, after a module was edited)
  const did = { removed: false, moved: false, setRunAfterEdit: new Set(), moduleEdited: false, valueEdited: false };
  const setter = (c) => c.kind.startsWith("setter");
  for (let step = 0; step < actions.length && !failure; step++) {
    const a = actions[step];
    const before = await shown(), reportBefore = await readText("/report.txt");
    const staleBefore = new Set(before.flatMap((c, i) => (c.stale ? [i] : [])));
    // (the writers this action may run, by their own suffix: from the action alone)
    let may = new Set(), runStaleCheck = false;
    log.push(say(a, cells));
    await watchExecs();
    if (a.t === "module") {
      files[a.which] = a.value;
      did.moduleEdited = true;
      await put(fileOf[a.which], moduleFiles(files)[fileOf[a.which]]);
    } else if (a.t === "edit") {
      if (cells.length < 2) continue;
      const k = kOf(a, cells), was = cells[k];
      cells[k] = { ...cellOf(a.kind, a.u, a.value), manual: was.manual };
      if (setter(was) && !setter(cells[k])) did.removed = true;
      if (setter(cells[k]) && did.moduleEdited) did.setRunAfterEdit.add(cells[k].u);
      await set([...Array(k).fill(null), cells[k].code]);
      await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${k}]).then(() => true)`);
      // (its name family, by its code before or after: an updater edited into something else undoes its change by
      // running the family again)
      may = new Set([cells[k].u, ...(cells[k].data || was.data ? [cells[0].u] : [])]);
    } else if (a.t === "value") {
      const vs = valueCells(cells), k = vs[a.k % vs.length];
      cells[k] = { ...cells[k], code: k === 0 ? definerCode(cells[0].writer, a.value) : `val = ${a.value}` };
      did.valueEdited = true;
      await set([...Array(k).fill(null), cells[k].code]);
      await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${k}]).then(() => true)`);
      may = new Set([cells[k].u]);
    } else if (a.t === "run") {
      const k = a.k % cells.length;
      if (setter(cells[k]) && did.moduleEdited) did.setRunAfterEdit.add(cells[k].u);
      await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${k}]).then(() => true)`);
      may = new Set([cells[k].u, ...(cells[k].data ? [cells[0].u] : [])]);
    } else if (a.t === "stale") {
      await ev("(() => { const s = sagebrush.notebook.reactive.staleSummary(); return s.cells.length ? sagebrush.notebook.runCells(s.cells, { budget: Infinity, stale: true }).then(() => true) : true; })()");
      may = new Set(cells.filter((c, i) => staleBefore.has(i) && !c.manual).map((c) => c.u));
      runStaleCheck = true;
    } else if (a.t === "all") {
      await ev("sagebrush.notebook.runAll().then(() => true)");
      may = new Set(cells.map((c) => c.u));
    } else if (a.t === "draft") {
      await put("/report.txt", `Draft ${a.n}`);
    } else if (a.t === "delete") {
      if (cells.length <= 3) continue;
      const k = kOf(a, cells);
      await ev(`(() => { sagebrush.notebook.cells()[${k}].el.querySelector('[data-a="del"]').click(); return true; })()`);
      if (setter(cells[k])) did.removed = true;
      cells.splice(k, 1);
    } else if (a.t === "move") {
      if (cells.length < 3) continue;
      const k = kOf(a, cells);
      const to = a.up ? k - 1 : k + 1;
      if (to < 1 || to >= cells.length) continue;
      await ev(`(() => { sagebrush.notebook.cells()[${k}].el.querySelector('[data-a="${a.up ? "up" : "down"}"]').click(); return true; })()`);
      if (setter(cells[k]) || setter(cells[to])) did.moved = true;
      [cells[k], cells[to]] = [cells[to], cells[k]];
    }
    await settled();
    await quiet();
    const ran = await execs();
    // (the witnesses of the narrow at 57aef337 a failure here is of: W1 Run stale ran a current or manual cell, or the
    // report changed in it; W2 a setter below the failing cell ran after a module edit; W3 a setter was removed; and
    // a setter moved)
    const tags = (f) => [
      ...(f.kind === "runstale" || (f.kind === "report" && a.t === "stale") ? ["W1"] : []),
      ...(f.kind === "value" && cells.some((c, j) => j > f.cell && did.setRunAfterEdit.has(c.u)) ? ["W2"] : []),
      ...(did.removed ? ["W3"] : []),
      ...(did.moved ? ["moved"] : []),
      ...(f.kind === "value" && did.valueEdited && cells.some((c, j) => j < f.cell && c.kind === "setter-val") ? ["W16"] : []),
    ];
    const after = await shown(), reportAfter = await readText("/report.txt");
    // Run stale: only cells stale before it, that aren't manual
    if (runStaleCheck) {
      const wrong = ran.filter((i) => i < 0 || !staleBefore.has(i) || cells[i].manual);
      if (wrong.length) failure = { step, kind: "runstale", why: `Run stale ran cells ${wrong.map((i) => i + 1)} (stale before: ${[...staleBefore].map((i) => i + 1)})` };
    }
    // report.txt: changed only by a writer the action may run (each writes its own text)
    if (!failure && reportAfter !== reportBefore && a.t !== "draft") {
      const by = reportAfter === "Original" ? cells.find((c) => c.kind === "definer")?.u : Number(/^W(\d+):/.exec(reportAfter ?? "")?.[1]);
      if (!may.has(by)) failure = { step, kind: "report", why: `report.txt changed on "${log.at(-1)}": ${JSON.stringify(reportBefore)} -> ${JSON.stringify(reportAfter)}` };
    }
    // every cell not marked stale shows what a fresh Run all gives
    if (!failure) {
      const want = oracle(moduleFiles(files), cells);
      for (let i = 0; i < cells.length && !failure; i++) {
        if (after[i]?.stale) continue;
        if (after[i]?.out !== want[i]) failure = { step, kind: "value", cell: i, why: `cell ${i + 1} shows ${JSON.stringify(after[i]?.out)} unmarked; a fresh Run all gives ${JSON.stringify(want[i])}` };
      }
    }
    if (failure) failure.tags = tags(failure);
  }
  for (const p of ["/report.txt", ...Object.keys(moduleFiles(files)).reverse(), "/store"]) await removed(p);
  return failure;
};

const SEEDS = (process.env.PROP_SEEDS ?? (process.env.GITHUB_EVENT_NAME === "schedule" ? "1-200" : "1-50")).split(",").flatMap((r) => { const [a, b = a] = r.split("-").map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
const MINIMIZE = Number(process.env.PROP_MINIMIZE ?? 4), TRIES = Number(process.env.PROP_MIN_TRIES ?? 30);
try {
  await send("Page.navigate", { url: base });
  await until(ready);
  await fileNew();
  // (each workspace change's response from the scheduler, awaited)
  await ev(`(() => {
    const nb = sagebrush.notebook, changed = nb.filesChanged;
    window.__events = [];
    nb.filesChanged = async (paths) => {
      const result = await changed.call(nb, paths);
      __events.push({ paths, ran: result?.ran ?? [] });
      return result;
    };
  })()`);
  delivered = async (path) => {
    await until(`__events.some(e => e.paths.includes(${JSON.stringify(path)}))`, 5000);
    return ev("__events.splice(0)");
  };
  const failing = { value: [], report: [], runstale: [] }, byWitness = {};
  let minimized = 0;
  for (const seed of SEEDS) {
    const spec = generate(seed), log = [];
    const f = await play(spec, spec.actions, log);
    if (!f) {
      ok(true, `property, seed ${seed}: held over ${log.length} actions`);
      continue;
    }
    failing[f.kind].push(seed);
    for (const t of f.tags) (byWitness[t] ??= []).push(seed);
    let acts = spec.actions.slice(0, f.step + 1), last = f, lastLog = log;
    // a minimal action list: drop each action in turn while the replay still fails the same way
    if (minimized++ < MINIMIZE) {
      let tries = 0;
      for (let i = 0; i < acts.length && tries < TRIES; ) {
        const shorter = [...acts.slice(0, i), ...acts.slice(i + 1)], l = [];
        tries++;
        const g = await play(spec, shorter, l);
        if (g && g.kind === f.kind) { acts = shorter.slice(0, g.step + 1); last = g; lastLog = l; } else i++;
      }
    }
    ok(false, `property, seed ${seed}: FAILED (${last.kind}${f.tags.length ? "; " + f.tags.join(", ") : ""}): ${last.why}\n      notebook: ${describe(spec.cells)}\n      files: store.rate = ${spec.files.S}, dep.factor = 42, pb bonus 0\n      actions: ${lastLog.join(" | ")}`);
  }
  console.log(`property seeds failing: ${JSON.stringify(failing)}`);
  console.log(`property seeds failing, by witness: ${JSON.stringify(byWitness)}`);
} catch (e) {
  ok(false, "threw: " + String(e?.stack ?? e).slice(0, 400));
} finally {
  chrome.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
console.log(process.exitCode ? "FAIL: the package-state property" : "ok: the package-state property");
