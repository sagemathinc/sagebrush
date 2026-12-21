// The R names analysis (src/r-names.ts) in the reactive scheduler, with the setting ON (analyzeCell's rNames; OFF by
// default, test/r-names-default.test.ts): a cell that doesn't use what changed doesn't rerun; opaque cells rerun every
// cell below; staleness carries as with #12615's opaque cells.  A toy R interpreter: `name <- value` binds name (a
// value that is a bound name copies it), and a bare `name` shows its value.
import test from "node:test";
import assert from "node:assert/strict";
import { Reactive, type CellInfo, type CellState, type RunReport } from "../src/notebook-reactive";
import { analyzeCell } from "../src/dataflow";
import { analysisFromWire, analysisToWire } from "../src/analysis-wire";

// (`ms`: each cell's run time by number; `waves`: the host also offers to run an action as one wave, counted)
function rNotebook(codes: string[], manual: number[] = [], opts: { ms?: Record<number, number>; waves?: boolean } = {}) {
  let waveCalls = 0;
  let cells: CellInfo[] = codes.map((code, i) => ({ id: `c${i}`, code, manual: manual.includes(i) }));
  const env = new Map<string, string>();
  const shown = new Map<string, string>();
  const log: string[] = [];
  const states = new Map<string, CellState>();
  const r = new Reactive({
    cells: () => cells,
    analyze: async (code) => analyzeCell(code, "c", { mode: "r", rNames: true }),
    execute: async (id, code) => {
      log.push(id);
      const bind = /^\s*(\w+)\s*<-\s*(\S+)\s*$/.exec(code);
      if (bind && /^[a-z_]\w*$/i.test(bind[2]) && !env.has(bind[2])) return { ok: false, ms: 1 };
      if (bind) env.set(bind[1], env.get(bind[2]) ?? bind[2]);
      else if (env.has(code.trim())) shown.set(id, `[1] ${env.get(code.trim())}`);
      else return { ok: false, ms: 1 };
      return { ok: true, ms: opts.ms?.[Number(id.slice(1))] ?? 1 };
    },
    forget: async () => {},
    status: (id, s) => states.set(id, s),
    ...(opts.waves ? { executeWave: async () => { waveCalls++; throw new Error("an R action is never sent as a wave"); } } : {}),
  });
  return { r, shown, log, states, waveCalls: () => waveCalls, set(i: number, code: string) { cells[i] = { ...cells[i], code }; } };
}

test("R names on: re-running a cell reruns the cells below it under autorun, and marks them stale otherwise; none keeps an old result", async () => {
  // (the reported case: cell 1 `v <- 5`, cell 2 `v`; cell 1 becomes `v <- 939393` and is re-run)
  const auto = rNotebook(["v <- 5", "v"]);
  auto.r.budget = Infinity;
  await auto.r.load();
  await auto.r.run(["c0"]);
  assert.equal(auto.shown.get("c1"), "[1] 5");
  auto.set(0, "v <- 939393");
  auto.log.length = 0;
  const rep = await auto.r.run(["c0"]);
  assert.deepEqual(rep.ran, ["c0", "c1"]);
  assert.equal(auto.shown.get("c1"), "[1] 939393");
  assert.equal(auto.r.stale.size, 0);
  // (not autorun: the cell below is marked stale, not left showing [1] 5 as if current)
  const lazy = rNotebook(["v <- 5", "v"]);
  lazy.r.budget = Infinity;
  await lazy.r.load();
  await lazy.r.run(["c0"]);
  lazy.r.budget = 0;
  lazy.set(0, "v <- 939393");
  assert.deepEqual((await lazy.r.run(["c0"])).ran, ["c0"]);
  assert.deepEqual([...lazy.r.stale], ["c1"]);
  assert.equal(lazy.states.get("c1")?.state, "stale");
  // (the cells below that use the name rerun, in page order; one that doesn't use it doesn't)
  const three = rNotebook(["v <- 1", "w <- 2", "v"]);
  three.r.budget = Infinity;
  await three.r.load();
  await three.r.run(["c0"]);
  three.set(0, "v <- 3");
  assert.deepEqual((await three.r.run(["c0"])).ran, ["c0", "c2"]);
  assert.equal(three.shown.get("c2"), "[1] 3");
  // (running a lower cell doesn't rerun the cells above it, and w's cell has no reader)
  assert.deepEqual((await three.r.run(["c1"])).ran, ["c1"]);
  // (an opaque cell (library) reruns every cell below it)
  const lib = rNotebook(["library(m)", "w <- 2", "v <- 1", "v"]);
  lib.r.budget = Infinity;
  await lib.r.load();
  assert.deepEqual((await lib.r.run(["c0"])).ran, ["c0", "c1", "c2", "c3"]);
});

test("R names on: running a cell doesn't run a stale manual cell above it (the cells above aren't its ancestors), nor does a failure above stop it", async () => {
  // (x <- 10 has run; the manual cell x <- 11 above `x` is stale and was never run; running only `x` shows 10)
  const nb = rNotebook(["x <- 10", "x <- 11", "x"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  assert.ok(nb.r.stale.has("c1"), "the manual cell is left stale");
  nb.r.budget = 0;
  nb.log.length = 0;
  const rep = await nb.r.run(["c2"]);
  assert.deepEqual(rep.ran, ["c2"]);
  assert.deepEqual(nb.log, ["c2"]);
  assert.equal(nb.shown.get("c2"), "[1] 10");
  // (a cell that fails doesn't keep the cells below it from running: they don't wait on it)
  const failing = rNotebook(["library(nothing)", "y <- 2", "y"]);
  failing.r.budget = Infinity;
  await failing.r.load();
  const all = await failing.r.run(["c0"]);
  assert.deepEqual(all.ran, ["c0", "c1", "c2"]);
  assert.equal(failing.shown.get("c2"), "[1] 2");
});

test("R names on: a cell left stale by the budget keeps the cells below it stale too (they would read its old values), and an R action is never a wave", async () => {
  // (x <- 1; a slow cell y <- 10 (3 s); y.  Under a 2 s budget, rerunning x <- 2 leaves the slow cell stale: y is
  // stale with it, not rerun against the old y and shown as current)
  const nb = rNotebook(["x <- 1", "y <- x", "y"], [], { ms: { 1: 3000 }, waves: true });
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0", "c1", "c2"]);
  assert.equal(nb.shown.get("c2"), "[1] 1");
  nb.r.budget = 2000;
  nb.set(0, "x <- 2");
  nb.log.length = 0;
  const rep = await nb.r.run(["c0"]);
  assert.deepEqual(rep.ran, ["c0"]);
  assert.deepEqual([...rep.stale].sort(), ["c1", "c2"]);
  assert.deepEqual(nb.log, ["c0"]);
  assert.equal(nb.states.get("c1")?.state, "stale");
  assert.equal(nb.states.get("c2")?.state, "stale");
  // (Run stale: both, in page order)
  nb.r.budget = Infinity;
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c1", "c2"]);
  assert.equal(nb.r.stale.size, 0);
  // (a failure doesn't hold the cells below, in an action with a wave-capable host too)
  const failing = rNotebook(["library(nothing)", "print_me <- 42", "print_me"], [], { waves: true });
  failing.r.budget = Infinity;
  await failing.r.load();
  assert.deepEqual((await failing.r.run(["c0"])).ran, ["c0", "c1", "c2"]);
  assert.equal(failing.shown.get("c2"), "[1] 42");
  assert.equal(nb.waveCalls() + failing.waveCalls(), 0);
});

test("R names on: with Auto Never, a non-adjacent runCells selection runs every cell asked for; only automatic reruns wait on a stale R cell", async () => {
  // (Auto Never: runCells([c0, c2]) runs both; c1, between them and not asked for, is left stale)
  // (c1 reads v, so it is invalidated: left stale, as it isn't asked for)
  const never = rNotebook(["v <- 1", "w <- v", "v"]);
  never.r.budget = Infinity;
  await never.r.load();
  await never.r.run(["c0", "c1", "c2"]);
  never.r.budget = 0;
  never.set(0, "v <- 5");
  const rep = await never.r.run(["c0", "c2"]);
  assert.deepEqual(rep.ran, ["c0", "c2"]);
  assert.deepEqual(rep.stale, ["c1"]);
  assert.equal(never.shown.get("c2"), "[1] 5");
});

test("R names on: an agent's edits run at budget 0 (applyEdits) run the edited cells, even with a stale R cell between them", async () => {
  // (the notebook's own budget unlimited; the action's 0)
  const edits = rNotebook(["v <- 1", "w <- v", "v"]);
  edits.r.budget = Infinity;
  await edits.r.load();
  await edits.r.run(["c0", "c1", "c2"]);
  edits.set(0, "v <- 7");
  const rep = await edits.r.run(["c0", "c2"], { budget: 0 });
  assert.deepEqual(rep.ran, ["c0", "c2"]);
  assert.equal(edits.shown.get("c2"), "[1] 7");
});

// (x <- 1; a slow y <- x (3 s, over a 2 s budget); z <- 1; y.  x and z changed, and c0 and c2 run as asked: c1 is
// left stale by the budget, and c3, below it, must stay stale too, not rerun through c2 on c1's old value)
async function staleThroughRequested(run: (nb: ReturnType<typeof rNotebook>) => Promise<RunReport>) {
  const nb = rNotebook(["x <- 1", "y <- x", "z <- 1", "y"], [], { ms: { 1: 3000 } });
  nb.r.budget = Infinity;
  await nb.r.load();
  assert.deepEqual((await nb.r.run(["c0", "c1", "c2", "c3"])).ran, ["c0", "c1", "c2", "c3"]);
  nb.set(0, "x <- 2");
  nb.set(2, "z <- 2");
  nb.log.length = 0;
  const rep = await run(nb);
  assert.deepEqual(rep.ran, ["c0", "c2"]);
  assert.deepEqual([...rep.stale].sort(), ["c1", "c3"]);
  assert.deepEqual(nb.log, ["c0", "c2"]);
  assert.equal(nb.states.get("c3")?.state, "stale");
}

test("R names on: a cell below a stale one stays stale through a requested cell between them (runCells, Auto 2 s)", async () => {
  await staleThroughRequested(async (nb) => { nb.r.budget = 2000; return nb.r.run(["c0", "c2"]); });
});

test("R names on: a cell below a stale one stays stale through a requested cell between them (applyEdits, budget 2000)", async () => {
  await staleThroughRequested((nb) => nb.r.run(["c0", "c2"], { budget: 2000 }));
});


test("R names on: R cells' names, and opaque cells, cross the analyzer worker's wire", () => {
  assert.equal(analyzeCell("v <- 5", "c", { mode: "r", rNames: true }).opaque, undefined);
  assert.deepEqual([...analyzeCell("v <- 5", "c", { mode: "r", rNames: true }).ordered!.defs], ["v"]);
  assert.equal(analyzeCell("library(m)", "c", { mode: "r", rNames: true }).opaque, true);
  assert.equal(analysisFromWire(analysisToWire(analyzeCell("library(m)", "c", { mode: "r", rNames: true }))).opaque, true);
  const back = analysisFromWire(JSON.parse(JSON.stringify(analysisToWire(analyzeCell("x[1] <- y\nrm(z)", "c", { mode: "r", rNames: true })))));
  assert.deepEqual([[...back.ordered!.defs], [...back.ordered!.refs].sort(), [...back.ordered!.deleted]], [["x"], ["rm", "x", "y", "z"], ["z"]]);
  assert.equal(analysisFromWire(analysisToWire(analyzeCell("library(m)", "c", { mode: "r", rNames: true }))).opaqueKind, "session");
});
