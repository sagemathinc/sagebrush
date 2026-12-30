import test from "node:test";
import assert from "node:assert/strict";
import { Reactive, SCOPE_SEP, setTestHooks, type CellInfo, type CellState, type ExecResult, type RunReport, type WavePlan } from "../src/notebook-reactive";
import type { CellError } from "../src/notebook-graph";
import type { WaveDecision } from "../src/wave-policy";
import { Budget, BUDGET } from "../src/remote-approval";
import { analyzeCell } from "../src/dataflow";
import { analysisFromWire, analysisToWire } from "../src/analysis-wire";
import { renameRedefinitions } from "../src/rename";

// The reactive scheduler (src/notebook-reactive.ts) with a toy interpreter:
// running a cell sets the names it defines (to "cell@n") after checking the
// ones it reads are there or builtins (else NameError); `raise`
// raises; `# 3000 ms` says how long it takes.

const BUILTINS = new Set(["print", "range", "len"]);
const OUTS = new Set(["_", "__", "___"]);

function notebook(codes: string[], manual: number[] = [], scoped = false, outs = false) {
  let cells: CellInfo[] = codes.map((code, i) => ({ id: `c${i}`, code, manual: manual.includes(i) }));
  const globals = new Map<string, string>();
  const states = new Map<string, CellState>();
  const log: string[] = [];
  const toggles = new Map<string, number>();
  const runs = new Map<string, number>();
  let n = 0;
  const r = new Reactive({
    cells: () => cells,
    analyze: async (code) => {
      try {
        return analyzeCell(code);
      } catch (e: any) {
        return { error: { kind: e.name === "ImportStarError" ? "import-star" : "syntax", message: e.message } };
      }
    },
    execute: async (id, code, forget) => {
      for (const k of forget) globals.delete(k);
      log.push(id);
      const a = analyzeCell(code);
      const ms = +(/# (\d+) ms/.exec(code)?.[1] ?? 1);
      for (const ref of a.refs) if (!BUILTINS.has(ref) && !(outs && OUTS.has(ref)) && !globals.has(ref)) return { ok: false, ms };
      if (/\braise\b/.test(code)) return { ok: false, ms };
      for (const d of a.defs) globals.set(d, `${id}@${++n}`);
      for (const d of a.deleted) globals.delete(d);
      if (!outs) return { ok: true, ms };
      // (outputs mode: a cell shows a value when its last line is a bare expression, not print(...); `__ or None`
      // shows one only when the cell has a `__` source now, as its value is that output or None)
      const last = code.trim().split("\n").pop()!.replace(/\s*# [rw]:.*$/, "");
      let shown = !/^\w+\s*=|^print\(|^del\b|^import\b|^None$|^pass$|;$/.test(last);
      if (/__ or None/.test(last)) shown = /(^| )__=c/.test(r.graph.outputProviders().get(id) ?? "");
      // (`# toggle`: shows a value every other run, as `10 if x else None` with x flipping)
      if (/# toggle/.test(code)) shown = (toggles.set(id, (toggles.get(id) ?? 0) + 1).get(id)! % 2) === 1;
      // (files: `# r:F` reads F, `# w:F` writes it, `# w:F if _=cK` only when its _ comes from cK)
      const reads = [...code.matchAll(/# r:(\w+)/g)].map((m) => m[1]);
      const writes = [...code.matchAll(/# w:(\w+)(?: if _=(c\d+))?/g)].filter((m) => !m[2] || new RegExp(`(^| )_=${m[2]}( |$)`).test(r.graph.outputProviders().get(id) ?? "")).map((m) => m[1]);
      // (`# w2:F`: writes F from its second run on, as a cell writing only once its input changed)
      runs.set(id, (runs.get(id) ?? 0) + 1);
      if (runs.get(id)! > 1) for (const m of code.matchAll(/# w2:(\w+)/g)) writes.push(m[1]);
      return { ok: true, ms, shown, ...(reads.length || writes.length ? { files: { reads, writes } } : {}) };
    },
    forget: async (names) => {
      for (const k of names) globals.delete(k);
      log.push("forget:" + [...names].sort().join(","));
    },
    status: (id, s) => states.set(id, s),
    ...(scoped ? { rename: async (q: any) => { const r = renameRedefinitions(q.cells, q.name, new Set(q.taken), "python", SCOPE_SEP); return r ? [...r] : null; } } : {}),
  });
  return {
    r, globals, states, log,
    set(i: number, code: string, manual = cells[i].manual) { cells[i] = { ...cells[i], code, manual }; },
    del(i: number) { const id = cells[i].id; cells = cells.filter((_, j) => j !== i); return id; },
    insert(i: number, cell: CellInfo) { cells.splice(i, 0, cell); },
    move(i: number, j: number) { const c = cells.splice(i, 1)[0]; cells.splice(j, 0, c); },
  };
}

test("running a cell runs its descendants, in order", async () => {
  const nb = notebook(["a = 1", "b = a + 1", "c = b + 1", "print(a)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  assert.deepEqual([...nb.r.stale].sort(), ["c0", "c1", "c2", "c3"]);
  const rep = await nb.r.run(["c0"]);
  assert.deepEqual(rep.ran, ["c0", "c1", "c2", "c3"]);
  assert.equal(nb.r.stale.size, 0);
  // a definition below its use runs first
  const nb2 = notebook(["print(y)", "y = 1"]);
  await nb2.r.load();
  assert.deepEqual((await nb2.r.run(["c0"])).ran, ["c1", "c0"]);
});

test("lazy (budget 0): descendants go stale; running one runs its stale ancestors", async () => {
  const nb = notebook(["a = 1", "b = a + 1", "c = b + 1"]);
  nb.r.budget = 0;
  await nb.r.load();
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0"]);
  assert.deepEqual([...nb.r.stale].sort(), ["c1", "c2"]);
  assert.deepEqual((await nb.r.run(["c2"])).ran, ["c1", "c2"]);
  assert.equal(nb.r.stale.size, 0);
});

test("the budget: a slow descendant waits, with what is below it", async () => {
  const nb = notebook(["a = 1", "b = a + 1  # 3000 ms", "c = b + 1", "d = a"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  nb.r.budget = 2000;
  const rep = await nb.r.run(["c0"]);
  // the cheap one runs; the slow one waits, with the one below it
  assert.deepEqual(rep.ran, ["c0", "c3"]);
  assert.deepEqual(rep.stale.sort(), ["c1", "c2"]);
  assert.equal(nb.r.staleSummary().ms, 3001);
  assert.equal(nb.r.staleSummary().untimed, 0);
  assert.deepEqual(nb.states.get("c1"), { state: "stale", why: "budget" });
  assert.deepEqual(nb.states.get("c2"), { state: "stale", why: "ancestor" });
  // an explicit run of what is stale
  assert.deepEqual((await nb.r.run(["c2"])).ran, ["c1", "c2"]);
});

test("the default budget is 10 s: a 3 s descendant reruns by itself, a 12 s one waits", async () => {
  const nb = notebook(["a = 1", "b = a + 1  # 3000 ms", "c = a + 2  # 12000 ms"]);
  const first = nb.r.budget;
  assert.equal(first, 10000);
  // (the times measured first, by running everything)
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  nb.r.budget = first;
  const rep = await nb.r.run(["c0"]);
  assert.deepEqual(rep.ran, ["c0", "c1"]);
  assert.deepEqual(rep.stale, ["c2"]);
});

test("an exception cancels the descendants; they wait for it", async () => {
  const nb = notebook(["a = 1", "b = a\nraise", "c = b", "d = a"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  const rep = await nb.r.run(["c0"]);
  assert.deepEqual(rep.ran, ["c0", "c1", "c3"]);
  assert.deepEqual(rep.failed, ["c1"]);
  assert.deepEqual(rep.cancelled, ["c2"]);
  assert.deepEqual(nb.states.get("c2"), { state: "cancelled", by: "c1", why: "exception" });
  // running it later still waits for the failed cell
  assert.deepEqual((await nb.r.run(["c2"])).cancelled, ["c2"]);
  nb.set(1, "b = a");
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c1", "c2"]);
});

test("a second definition is an error on the new cell, not the old one (no action at a distance)", async () => {
  const nb = notebook(["x = 1", "y = x + 1", "pass"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  nb.set(2, "x = 2");
  const rep = await nb.r.run(["c2"]);
  assert.deepEqual(Object.keys(rep.errors), ["c2"]);
  assert.equal(nb.globals.get("x")?.startsWith("c0@"), true);
  assert.equal(nb.r.errors.has("c1"), false);
  // running the reader now: x is ambiguous
  assert.deepEqual((await nb.r.run(["c1"])).errors.c1, [{ kind: "multiple-definition", name: "x", cells: ["c0", "c2"], reading: true }]);
  // running the old cell again submits it: then both definers have the error (as in marimo)
  assert.deepEqual(Object.keys((await nb.r.run(["c0"])).errors).sort(), ["c0", "c1", "c2"]);
  // the fix: the new cell defines something else; both errors go, and the old cell and its reader rerun
  nb.set(2, "x2 = 2");
  const fixed = await nb.r.run(["c2"]);
  assert.deepEqual(fixed.errors, {});
  assert.deepEqual(fixed.ran, ["c0", "c1", "c2"]);
});

test("#1477: write-only names may be defined by several cells; a reader makes it an error", async () => {
  const nb = notebook(["for i in range(3):\n    pass", "for i in range(5):\n    pass", "pass"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  assert.deepEqual((await nb.r.run(["c0", "c1"])).errors, {});
  // the cell that starts reading it has the error; the definers stay valid
  nb.set(2, "print(i)");
  const rep = await nb.r.run(["c2"]);
  assert.deepEqual(Object.keys(rep.errors), ["c2"]);
  assert.deepEqual(rep.errors.c2, [{ kind: "multiple-definition", name: "i", cells: ["c0", "c1"], reading: true }]);
  // deleting one definer: the other is the only one, and reruns
  const gone = nb.del(1);
  const rep2 = await nb.r.remove([gone]);
  assert.deepEqual(rep2.errors, {});
  assert.deepEqual(rep2.ran, ["c0", "c2"]);
});

test("deleting a cell deletes its names; its readers rerun and fail", async () => {
  const nb = notebook(["a = 1", "b = a"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  const rep = await nb.r.remove([nb.del(0)]);
  assert.equal(nb.globals.has("a"), false);
  assert.deepEqual(rep.ran, ["c1"]);
  assert.deepEqual(rep.failed, ["c1"]);
});

test("a definition removed from a cell's code disappears", async () => {
  const nb = notebook(["a = 1\nz = 5", "print(z)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  assert.equal(nb.globals.has("z"), true);
  nb.set(0, "a = 1");
  const rep = await nb.r.run(["c0"]);
  assert.equal(nb.globals.has("z"), false);
  // its old reader reran (it was a child of the old code) and fails
  assert.deepEqual(rep.ran, ["c0", "c1"]);
  assert.deepEqual(rep.failed, ["c1"]);
});

test("manual cells never run automatically, nor what is below them", async () => {
  const nb = notebook(["a = 1", "b = a", "c = b", "d = a"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  const rep = await nb.r.run(["c0"]);
  assert.deepEqual(rep.ran, ["c0", "c3"]);
  assert.deepEqual(rep.stale.sort(), ["c1", "c2"]);
  assert.deepEqual(nb.states.get("c1"), { state: "stale", why: "manual" });
  // run explicitly
  assert.deepEqual((await nb.r.run(["c2"])).ran, ["c1", "c2"]);
});

test("a manual cell replaced by an unmarked one: the code only to be run by hand never runs, the new code once asked for", async () => {
  const nb = notebook(["a = 1", "b = a", "c = b"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  nb.set(1, "b = a + 1", false);
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0"]);
  assert.deepEqual(nb.states.get("c1"), { state: "stale", why: "changed" });
  // (nor when every cell below runs, nor once what it reads is deleted, nor for a cell that reads it)
  assert.deepEqual((await nb.r.run(["c0"], { all: true })).ran, ["c0"]);
  const gone = notebook(["a = 1", "b = a"], [1]);
  await gone.r.load();
  gone.del(0);
  gone.set(0, "print('new')", false);
  assert.deepEqual((await gone.r.reordered()).ran, []);
  gone.insert(1, { id: "c2", code: "c = b" });
  assert.deepEqual((await gone.r.run(["c2"])).ran, ["c2"]);
  // run (here for a cell that needs its new code), it is a cell like any other
  assert.deepEqual((await nb.r.run(["c2"])).ran, ["c1", "c2"]);
  assert.equal(nb.r.submitted("c1"), "b = a + 1");
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c1", "c2"]);
  // only the mark gone: its code is the page's, and runs
  const same = notebook(["a = 1", "b = a"], [1]);
  await same.r.load();
  same.set(1, "b = a", false);
  assert.deepEqual((await same.r.run(["c0"])).ran, ["c0", "c1"]);
});

test("Run stale and a manual cell replaced by an unmarked one: its new code runs when it is among the cells asked for, its old never", async () => {
  const nb = notebook(["a = 1", "b = a", "c = b"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  nb.set(1, "b = a + 1", false);
  await nb.r.run(["c0"]);
  assert.deepEqual(nb.states.get("c1"), { state: "stale", why: "changed" });
  assert.deepEqual((await nb.r.run([], { stale: true })).ran, []);
  assert.equal(nb.r.submitted("c1"), "b = a");
  assert.ok(nb.r.stale.has("c1") && nb.r.stale.has("c2"));
  assert.deepEqual((await nb.r.run([...nb.r.stale], { stale: true })).ran, ["c1", "c2"]);
  assert.equal(nb.r.submitted("c1"), "b = a + 1");
  assert.equal(nb.r.stale.size, 0);
});

test("Run stale and a current manual cell replaced by an unmarked one: a stale cell never runs without it and shows current", async () => {
  // its new code defines a name: it runs first
  const nb = notebook(["a = 1", "b = 1", "c = a + b", "d = b"], [1]);
  nb.r.budget = Infinity;
  await nb.r.run(["c0", "c1", "c2", "c3"]);
  nb.r.budget = 0;
  await nb.r.run(["c0"]);
  assert.deepEqual([...nb.r.stale], ["c2"]);
  nb.set(1, "b = 5", false);
  const { ran } = await nb.r.run([...nb.r.stale], { stale: true });
  assert.ok(ran.indexOf("c1") >= 0 && ran.indexOf("c1") < ran.indexOf("c2"), ran.join());
  assert.equal(nb.r.submitted("c1"), "b = 5");
  assert.equal(nb.r.errors.size, 0);
  for (const id of ["c2", "c3"]) assert.ok(ran.includes(id) || nb.r.stale.has(id), id);
  // it changes a list in place, and the list's own cell is current, so isn't run: both wait, and say so
  const up = notebook(["v = []", "v.append(2)", "k = 1", "print(v, k)"], [1]);
  up.r.budget = Infinity;
  await up.r.run(["c0", "c1", "c2", "c3"]);
  up.r.budget = 0;
  await up.r.run(["c2"]);
  assert.deepEqual([...up.r.stale], ["c3"]);
  up.set(1, "v.append(3)", false);
  const ran2 = (await up.r.run([...up.r.stale], { stale: true })).ran;
  for (const id of ["c1", "c3"]) assert.ok(ran2.includes(id) || up.r.stale.has(id), id + ": " + ran2.join());
  if (ran2.includes("c3")) assert.ok(ran2.includes("c0") && ran2.includes("c1"), ran2.join());
  // its old code changed a list in place, its new code doesn't: the list is made again, or shown stale with its readers
  const old = notebook(["v = []", "v.append(2); w = 1", "k = 1", "print(v, k, w)", "u = v"], [1]);
  old.r.budget = Infinity;
  await old.r.run(["c0", "c1", "c2", "c3", "c4"]);
  old.r.budget = 0;
  await old.r.run(["c2"]);
  old.set(1, "w = 5", false);
  const ran3 = (await old.r.run([...old.r.stale], { stale: true })).ran;
  for (const id of ["c0", "c1", "c3", "c4"]) assert.ok(ran3.includes(id) || old.r.stale.has(id), id + ": " + ran3.join());
  if (ran3.includes("c3")) assert.ok(ran3.indexOf("c0") >= 0 && ran3.indexOf("c0") < ran3.indexOf("c3"), ran3.join());
});

test("a manual cell replaced by an unmarked one runs first for a cell asked for that needs it, whatever way", async () => {
  // changed in place: the new updater, with the cell it updates, before the reader; never on its own
  const nb = notebook(["v = []", "v.append(1)", "print(v)"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  nb.set(1, "v.append(2)", false);
  assert.deepEqual((await nb.r.reordered()).ran, []);
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0"]);
  assert.deepEqual((await nb.r.run(["c2"])).ran, ["c0", "c1", "c2"]);
  assert.equal(nb.r.submitted("c1"), "v.append(2)");
  assert.equal(nb.r.stale.size, 0);
  // (its new code changes nothing the reader reads, and its old code never ran: the reader runs without it)
  const none = notebook(["v = []", "v.append(1)", "print(v)"], [1]);
  await none.r.load();
  none.set(1, "w = 1", false);
  assert.deepEqual((await none.r.run(["c2"])).ran, ["c0", "c2"]);
});

test("a manual cell replaced by an unmarked one runs first for a reader above it, and for one of its output", async () => {
  // a definition below its reader
  const below = notebook(["print(y)", "y = 1"], [1]);
  await below.r.load();
  below.set(1, "y = 2", false);
  assert.deepEqual((await below.r.run(["c0"])).ran, ["c1", "c0"]);
  // the output `_` reads
  const out = notebook(["1 + 1", "_ + 1"], [0], false, true);
  await out.r.load();
  await out.r.run(["c0"]);
  out.set(0, "2 + 2", false);
  assert.deepEqual((await out.r.run(["c1"])).ran, ["c0", "c1"]);
});

test("a manual cell replaced by an unmarked one, not run: a cell that would show what its old code left waits, stale", async () => {
  // its old code ran, on input that changed since, and its new code defines nothing: what it left isn't shown as current
  const left = notebook(["a = 1", "b = a", "c = b"], [1]);
  left.r.budget = Infinity;
  await left.r.load();
  await left.r.runAll();
  left.set(0, "a = 2");
  await left.r.run(["c0"]);
  left.set(1, "print('new')", false);
  const rep = await left.r.run(["c2"]);
  assert.deepEqual([rep.ran, rep.stale.sort()], [[], ["c1", "c2"]]);
});

test("a manual cell replaced by an unmarked one, not run: a cell only brought in with the one asked for waits for it", async () => {
  // (another updater of the same object)
  const family = notebook(["v = []", "w = 1", "v.append(5)", "v.append(w)"], [1]);
  await family.r.load();
  family.set(1, "w = 2", false);
  assert.deepEqual((await family.r.run(["c2"])).ran, ["c0", "c2"]);
  assert.ok(family.r.stale.has("c3"));
});

test("ties follow the page order", async () => {
  const nb = notebook(["a = 1", "print(a, 1)", "print(a, 2)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c1", "c2"]);
  nb.move(2, 1);
  nb.r.reordered();
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c2", "c1"]);
});

test("a change from elsewhere, held: nothing runs, what it affects is stale till a run", async () => {
  // never run: a cell removed
  const nb = notebook(["a = 1", "b = a", "print(b)", "c = 1"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  nb.del(0);
  let rep = await nb.r.reordered({ hold: true });
  assert.deepEqual([rep.ran, rep.stale], [[], ["c1", "c2"]]);
  // run, then a definition removed, and one moved: the same, and only what they affect
  const two = notebook(["x = 1", "x = 2", "print(x)", "y = 1"], [], true);
  two.r.budget = Infinity;
  await two.r.load();
  await two.r.runAll();
  two.move(1, 2); // x = 1, print(x), x = 2
  rep = await two.r.reordered({ hold: true });
  assert.deepEqual(rep.ran, []);
  assert.ok(two.r.stale.has("c2") && !two.r.stale.has("c0") && !two.r.stale.has("c3"));
  // (a later change held or not runs none of what waits; the person's run does)
  assert.deepEqual((await two.r.reordered()).ran, []);
  assert.deepEqual((await two.r.run(["c2"])).ran, ["c2"]);
  two.del(0);
  rep = await two.r.reordered({ hold: true });
  assert.deepEqual(rep.ran, []);
  assert.ok(two.r.stale.has("c2"));
  // an updater removed: its family waits, to be run whole
  const v = notebook(["v = [1]", "v.append(2)", "print(v)"]);
  v.r.budget = Infinity;
  await v.r.load();
  await v.r.runAll();
  v.del(1);
  rep = await v.r.reordered({ hold: true });
  assert.deepEqual([rep.ran, [...v.r.stale].sort()], [[], ["c0", "c2"]]);
  assert.deepEqual((await v.r.run(["c2"])).ran, ["c0", "c2"]);
});

// (a notebook whose cells another program can write: `write`, or with `other` false the person)
const shared = async (codes: string[]) => {
  const nb = notebook(codes), theirs = new WeakSet<object>();
  nb.r.budget = Infinity;
  nb.r.host.elsewhere = (v) => theirs.has(v);
  const write = (i: number, code: string, other = true) => { const v = { text: code }; if (other) theirs.add(v); nb.r.host.cells()[i] = { ...nb.r.host.cells()[i], code, version: v }; };
  codes.forEach((c, i) => write(i, c, false));
  await nb.r.load();
  const note = (id: string) => { const s = nb.states.get(id); return s?.state === "stale" ? s.note : undefined; };
  return { ...nb, write, note };
};

test("a Run that waited doesn't run a text another program wrote meanwhile, nor what needs it", async () => {
  const make = shared;
  // the cell itself: pressed, then changed there
  const nb = await make(["a = 1", "b = a", "c = 1"]);
  await nb.r.run(["c0"]);
  let p = nb.r.run(["c1"]);
  nb.write(1, "b = a + 666");
  let rep = await p;
  assert.deepEqual([rep.ran, rep.notRun, rep.stale], [[], ["c1"], []]); // (it ran with c0 before: still up to date)
  assert.match(nb.note("c1")!, /changed in the file after you pressed Run/);
  assert.equal(nb.r.submitted("c1"), "b = a");
  // (pressed again, with that text shown: it runs)
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c1"]);
  assert.equal(nb.r.submitted("c1"), "b = a + 666");
  // (a cell the Run doesn't cover: no matter)
  p = nb.r.run(["c1"]);
  nb.write(2, "c = 666");
  assert.deepEqual((await p).ran, ["c1"]);
  assert.equal(nb.r.submitted("c2"), "c = 1");
  // a cell the Run brings along: neither runs, also when the new text no longer defines what's needed
  for (const text of ["a = 666", "z = 666"]) {
    const two = await make(["a = 0", "b = a"]);
    two.write(0, "a = 1", false); // (edited, not run)
    p = two.r.run(["c1"], { pending: ["c0"] });
    two.write(0, text);
    rep = await p;
    assert.deepEqual([rep.ran, rep.stale.sort()], [[], ["c0", "c1"]], text);
    assert.match(two.note("c1")!, /a cell it needs changed/);
    assert.equal(two.r.submitted("c0"), "a = 0");
  }
  // a stale cell above it, registered as it was: brought along by the Run too
  const old = await make(["a = 1", "b = a", "c = 1"]);
  p = old.r.run(["c1"]);
  old.write(0, "a = 666");
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun?.sort()], [[], ["c0", "c1"]]);
  // (one that ran and is up to date isn't run again: its value is what the person saw)
  const done = await make(["a = 1", "b = a"]);
  await done.r.run(["c0"]);
  p = done.r.run(["c1"]);
  done.write(0, "a = 666");
  assert.deepEqual((await p).ran, ["c1"]);
  assert.equal(done.r.submitted("c0"), "a = 1");
  // a cell that would run after it, as it needs it: not run either (nor its older text), nor what needs that one; the
  // others that need it run
  const down = await make(["a = 1", "b = a", "c = b", "d = a"]);
  await down.r.runAll();
  down.log.length = 0;
  p = down.r.run(["c0"]);
  down.write(1, "b = a + 666");
  rep = await p;
  assert.deepEqual([down.log, rep.notRun?.sort(), rep.stale.sort()], [["c0", "c3"], ["c1", "c2"], ["c1", "c2"]]);
  assert.match(down.note("c1")!, /not run: changed in the file after you pressed Run/);
  assert.match(down.note("c2")!, /a cell it needs changed/);
  assert.deepEqual((await down.r.run(["c2"])).ran, ["c1", "c2"]);
  assert.equal(down.r.submitted("c1"), "b = a + 666");
  // (nothing changed meanwhile: all of them)
  assert.deepEqual((await down.r.run(["c0"])).ran, ["c0", "c1", "c2", "c3"]);
  // (…nor a cell that changes the same object as it does: `v` would be left with only a part of what is done to it)
  const one = await make(["a = 1", "v = [a]", "v.append(a)", "v.append(2)", "print(v)", "print(a)"]);
  await one.r.runAll();
  one.log.length = 0;
  p = one.r.run(["c0"]);
  one.write(3, "v.append(666)");
  rep = await p;
  assert.deepEqual([one.log, rep.notRun?.sort(), rep.stale.sort()], [["c0", "c1", "c5"], ["c2", "c3", "c4"], ["c2", "c3", "c4"]]);
  assert.match(one.note("c3")!, /not run: changed in the file after you pressed Run/);
  assert.match(one.note("c2")!, /a cell it needs changed/);
  // Run all: the others run; `seen`: taken before the call
  const all = await make(["a = 1", "b = a", "c = 1"]);
  p = all.r.runAll();
  all.write(0, "a = 666");
  rep = await p;
  assert.deepEqual([rep.ran, rep.stale.sort()], [["c2"], ["c0", "c1"]]);
  const seen = all.r.seenNow();
  all.write(2, "c = 666");
  assert.deepEqual((await all.r.run(["c2"], { seen })).ran, []);
  assert.deepEqual((await all.r.run(["c2"])).ran, ["c2"]);
});

test("a Run that waited doesn't run the cell it was pressed for with what was typed there meanwhile", async () => {
  // (in any notebook: the host says nothing of who wrote a text)
  const nb = await shared(["a = 1", "b = 1", "print(b)", "c = 1"]);
  delete nb.r.host.elsewhere;
  await nb.r.runAll();
  let first = nb.r.run(["c0"]), p = nb.r.run(["c1"]);
  nb.log.length = 0;
  nb.write(1, "b = ", false);
  await first;
  let rep = await p;
  assert.deepEqual([nb.log, rep.ran, rep.notRun, nb.r.submitted("c1")], [["c0"], [], ["c1"], "b = 1"]);
  assert.equal(nb.note("c1"), "not run: changed after you pressed Run");
  // pressed again: the text shown then, and what reads it
  nb.write(1, "b = 2", false);
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c1", "c2"]);
  assert.equal(nb.r.submitted("c1"), "b = 2");
  // pressed, typed in and pressed again, all while another runs: once, the last text
  first = nb.r.run(["c0"]);
  p = nb.r.run(["c1"]);
  nb.write(1, "b = 3", false);
  const again = nb.r.run(["c1"]);
  await first;
  assert.deepEqual([(await p).ran, (await again).ran, nb.r.submitted("c1")], [[], ["c1", "c2"], "b = 3"]);
  // a letter typed and taken away again: the same text, which runs
  p = nb.r.run(["c1"]);
  nb.write(1, "b = 34", false);
  nb.write(1, "b = 3", false);
  rep = await p;
  assert.deepEqual([rep.ran.includes("c1"), rep.notRun], [true, undefined]);
  // Run all: that cell and what needs it are left, the others run
  p = nb.r.runAll();
  nb.write(1, "b = 4", false);
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun!.sort(), nb.note("c1"), nb.note("c2")], [["c0", "c3"], ["c1", "c2"], "not run: changed after you pressed Run", "not run: a cell it needs changed after you pressed Run"]);
  // a cell the pressed one needs isn't one it was pressed for: it runs as it is by then
  p = nb.r.run(["c2"], { pending: ["c1"] });
  nb.write(1, "b = 5", false);
  assert.deepEqual([(await p).ran, nb.r.submitted("c1")], [["c1", "c2"], "b = 5"]);
  // Run all under way: a cell still to come runs as it was when that began, never what is typed meanwhile
  const execute = nb.r.host.execute.bind(nb.r.host);
  nb.r.host.execute = (id, ...rest) => { if (id === "c0") nb.write(1, "b = 6 +", false); return execute(id, ...rest); };
  rep = await nb.r.runAll();
  assert.deepEqual([rep.ran.includes("c1"), nb.r.submitted("c1")], [true, "b = 5"]);
});

test("a Run that waited: nothing it runs gets what a cell it left alone made before", async () => {
  const OWN = "not run: changed after you pressed Run", NEEDS = "not run: a cell it needs changed after you pressed Run";
  // `edits`, then Run all behind another action, and cell `at` typed in while it waits
  const go = async (codes: string[], edits: [number, string][], at: number, text: string, first: number[] = codes.map((_, i) => i)) => {
    const nb = notebook(codes, [], true, true);
    nb.r.budget = Infinity;
    await nb.r.load();
    if (first.length === codes.length) await nb.r.runAll();
    else await nb.r.run(first.map((i) => `c${i}`));
    for (const [i, code] of edits) nb.set(i, code);
    const before = nb.r.run(["c0"]), p = nb.r.runAll();
    nb.set(at, text);
    await before;
    nb.log.length = 0;
    const rep = await p, note = (i: number) => { const x = nb.states.get(`c${i}`); return x?.state === "stale" ? x.note : undefined; };
    return { ...nb, rep, note, ran: rep.ran.filter((id) => id !== "c0") };
  };
  // the older code of the cell left alone still defines x: print(x) would show 2, where the page as pressed and as it is has 1
  let nb = await go(["o = 0", "x = 1", "x = 2", "print(x)"], [[2, "y = 2"]], 2, "y = 3");
  assert.deepEqual([nb.ran, nb.rep.notRun!.sort(), nb.note(2), nb.note(3)], [["c1"], ["c2", "c3"], OWN, NEEDS]);
  // (pressed again: as the page is)
  assert.deepEqual([(await nb.r.runAll()).ran, nb.r.effective("c3")], [["c0", "c1", "c2", "c3"], "print(x)"]);
  // `_` is from the cell left alone once the one between shows no value any more: known only as that one has run
  nb = await go(["o = 0", "1", "2", "3", "print(_)", "z = _"], [[2, "4"], [3, "a = 3"]], 2, "5");
  assert.deepEqual([nb.ran, nb.note(2), nb.note(4), nb.note(5)], [["c1", "c3"], OWN, NEEDS, NEEDS]);
  assert.deepEqual((await nb.r.runAll()).ran.length, 6);
  // (one that has never run is in no graph: `_` isn't the output above it)
  nb = await go(["o = 0", "1", "2", "print(_)"], [], 2, "5", [0, 1]);
  assert.deepEqual([nb.ran, nb.note(2), nb.note(3)], [["c1"], OWN, NEEDS]);
  // (nor is it where the one above it isn't run only for what it needs, and showed none before)
  nb = await go(["o = 0", "x = 1", "x = 2", "10", "print(x)", "print(_)"], [[2, "y = 2"], [4, "x"]], 2, "y = 3");
  assert.deepEqual([nb.ran, nb.note(4), nb.note(5)], [["c1", "c3"], NEEDS, NEEDS]);
  // (a print shows none)
  nb = await go(["o = 0", "1", "print(2)", "print(_)"], [], 2, "print(3)");
  assert.deepEqual([nb.ran, nb.note(2), nb.note(3)], [["c1", "c3"], OWN, undefined]);
  // (one that shows none, before and now: no matter to `_`)
  nb = await go(["o = 0", "1", "b = 2", "print(_)"], [[2, "b = 3"]], 2, "b = 4");
  assert.deepEqual([nb.ran, nb.note(3)], [["c1", "c3"], undefined]);
  // (nor when the names count to cells below it)
  nb = await go(["o = 0", "1", "2", "3", "print(_)"], [[1, "7"]], 1, "8");
  assert.deepEqual(nb.ran, ["c2", "c3", "c4"]);
});

test("a Run that waited: each cell not run says its own reason, the same action's once", async () => {
  const nb = await shared(["o = 0", "x = 1", "print(x)", "y = 1", "print(y)", "print(x, y)"]), said: [string, CellState][] = [];
  await nb.r.runAll();
  const status = nb.r.host.status;
  nb.r.host.status = (id, s) => { if (s.state === "stale") said.push([id, s]); status(id, s); };
  const press = async (x: string) => {
    const first = nb.r.run(["c0"]), p = nb.r.runAll();
    nb.write(1, x, false);
    nb.write(3, `y = ${x.length}${said.length}`);
    await first;
    return p;
  };
  await press("x = 2");
  // (typed here; written by another program; and both)
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => nb.note(`c${i}`)), ["not run: changed after you pressed Run", "not run: a cell it needs changed after you pressed Run",
    "not run: changed in the file after you pressed Run", "not run: a cell it needs changed in the file after you pressed Run", "not run: a cell it needs changed in the file after you pressed Run"]);
  const left = () => new Set(said.map(([, s]) => (s as { left?: object }).left)), first = left();
  assert.ok(first.size === 1 && !first.has(undefined));
  await press("x = 3");
  assert.equal(left().size, 2);
});

test("a Run that waited doesn't run a cell that needs one another program took away meanwhile", async () => {
  const make = async (codes: string[]) => {
    const nb = await shared(codes), gone = new Set<string>();
    nb.r.host.deleted = (id) => gone.has(id);
    return { ...nb, away: (i: number, other = true) => { const [c] = nb.r.host.cells().splice(i, 1); if (other) gone.add(c.id); } };
  };
  // (never run; run, and up to date; and needed by way of another)
  for (const before of [false, true]) {
    const nb = await make(["a = 1", "b = a", "c = b", "d = 1"]);
    if (before) await nb.r.runAll();
    nb.log.length = 0;
    const p = nb.r.runAll();
    nb.away(0);
    const rep = await p;
    assert.deepEqual([nb.log.filter((x) => x !== "forget:a"), rep.notRun?.sort()], [["c3"], ["c1", "c2"]], String(before));
    assert.match(nb.note("c1")!, /not run: a cell it needs changed in the file after you pressed Run/);
    const one = await make(["a = 1", "b = a", "c = b", "d = 1"]);
    if (before) await one.r.runAll();
    one.log.length = 0;
    const q = one.r.run(["c2"], { pending: before ? [] : ["c0", "c1"] });
    one.away(0);
    assert.deepEqual([(await q).ran, one.log.filter((x) => x !== "forget:a")], [[], []], String(before));
    // (pressed again, with the notebook as it is now: it runs)
    assert.ok((await one.r.run(["c1"])).ran.includes("c1"));
  }
  // one that would run after it, as it needs it too: not run; what needs neither is
  const after = await make(["a = 1", "x = 1", "y = [a, x]", "z = x"]);
  await after.r.runAll();
  after.log.length = 0;
  let p = after.r.run(["c1"]);
  after.away(0);
  await p;
  assert.deepEqual(after.log.filter((x) => x !== "forget:a"), ["c1", "c3"]);
  // (one the person took away themselves: as ever)
  const mine = await make(["a = 1", "b = a"]);
  p = mine.r.run(["c1"]);
  mine.away(0, false);
  assert.deepEqual((await p).ran, ["c1"]);
});

test("runs an earlier page began, gone on with: nothing they need runs again, and what depends on them runs after them or waits", async () => {
  // (taken back with c1 running: c0 and c4 ran there before; c1 changes c0's object in place, and c3 does too)
  const back = async () => {
    const nb = notebook(["x = [1]", "x.append(2)\ny = 1", "print(y)", "x.append(3)\nprint(y)", "print(x)"]);
    nb.r.budget = Infinity;
    nb.globals.set("x", "c0@0");
    await nb.r.load({ fresh: new Set(["c0", "c4"]) });
    return nb;
  };
  let nb = await back();
  let rep = await nb.r.run(["c1"], { goesOn: { readers: true } });
  assert.deepEqual([nb.log.filter((l) => /^c/.test(l))[0], rep.ran.includes("c0"), rep.ran.includes("c2")], ["c1", false, true]);
  assert.ok(!nb.r.stale.has("c0") && !nb.r.stale.has("c1") && !nb.r.stale.has("c2"));
  nb = await back();
  rep = await nb.r.run(["c1"], { goesOn: { readers: false } });
  assert.deepEqual([rep.ran, nb.log.filter((l) => /^c/.test(l))], [["c1"], ["c1"]]);
  assert.ok(["c2", "c3"].every((id) => nb.r.stale.has(id) && rep.stale.includes(id)) && !nb.r.stale.has("c0"));
  // (a cell it needs whose text is another now: not run either)
  nb = notebook(["a = 1", "b = a", "c = b"]);
  nb.r.budget = Infinity;
  nb.globals.set("a", "c0@0");
  await nb.r.load();
  rep = await nb.r.run(["c1"], { goesOn: { readers: false } });
  assert.deepEqual([rep.ran, [...nb.r.stale].sort()], [["c1"], ["c0", "c2"]]);
  // (and the next Run is as any other)
  assert.deepEqual((await nb.r.run(["c2"])).ran.sort(), ["c0", "c1", "c2"]);
});

test("what a waiting Run leaves alone is decided once: no later round runs it, nothing else is touched", async () => {
  // Run all, Run stale: what runs doesn't bring back a cell below it that was left alone
  for (const how of ["all", "stale"]) {
    const nb = await shared(["a = 1", "b = a + 1", "print(b)", "c = 1"]);
    const p = how === "all" ? nb.r.runAll() : nb.r.run([...nb.r.stale]);
    nb.write(1, "b = a + 2");
    const rep = await p;
    assert.deepEqual([rep.ran.sort(), rep.notRun, rep.stale.sort()], [["c0", "c3"], ["c1", "c2"], ["c1", "c2"]], how);
    assert.match(nb.note("c1")!, /not run: changed/);
    assert.match(nb.note("c2")!, /a cell it needs/);
  }
  // a need typed while it waits
  const typed = await shared(["a = 1", "print(0)"]);
  let p = typed.r.run(["c1"]);
  typed.write(1, "print(a)", false);
  typed.write(0, "a = 2");
  let rep = await p;
  assert.deepEqual([rep.ran, rep.notRun!.sort()], [[], ["c0", "c1"]]);
  // an edit the Run doesn't need: as it was (up to date, not submitted)
  const other = await shared(["a = 1", "print(0)"]);
  await other.r.run(["c0"]);
  other.write(0, "a = 2");
  p = other.r.run(["c1"], { pending: ["c0"] });
  other.write(0, "a = 3");
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun, other.r.stale.has("c0"), other.r.submitted("c0")], [["c1"], undefined, false, "a = 1"]);
  // a definition left alone keeps its value for the next Run
  const kept = await shared(["a = 1", "print(a)"]);
  await kept.r.run(["c0"]);
  p = kept.r.run(["c0"]);
  const q = kept.r.run(["c1"]);
  kept.write(0, "a = 2");
  assert.deepEqual([(await p).ran, (await p).notRun, (await q).ran, kept.r.submitted("c0")], [[], ["c0"], ["c1"], "a = 1"]);
  // and pressed again, the reader runs nothing that is no longer on the page
  const again = await shared(["a = 1", "print(a)"]);
  await again.r.run(["c0"]);
  again.write(0, "a = 2");
  p = again.r.run(["c1"], { pending: ["c0"] });
  again.write(0, "z = 3");
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun!.sort()], [[], ["c0", "c1"]]);
  assert.deepEqual((await again.r.run(["c1"])).ran, ["c1"]);
  // an object changed in place: its definition, which the Run would run first
  const list = await shared(["l = []", "l.append(1)", "print(l)"]);
  await list.r.run(["c0"]);
  p = list.r.run(["c1"]);
  list.write(0, "l = [5]");
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun!.sort()], [[], ["c0", "c1"]]);
});

test("a skipped Run's new text is what a later Run of a cell that needs it runs first; an unchanged one isn't run again", async () => {
  // an object changed in place: the cell edited here, its Run skipped as the definition changed in the file
  const list = await shared(["values = []", "values.append(1)", "print(values)"]);
  await list.r.runAll();
  list.write(1, "values.append(2)", false);
  let p = list.r.run(["c1"]);
  list.write(0, "values = [10]");
  assert.deepEqual([(await p).ran, (await p).notRun!.sort()], [[], ["c0", "c1"]]);
  assert.deepEqual((await list.r.run(["c2"])).ran, ["c0", "c1", "c2"]);
  assert.deepEqual([list.r.submitted("c0"), list.r.submitted("c1")], ["values = [10]", "values.append(2)"]);
  // (then nothing waits any more)
  assert.deepEqual((await list.r.run(["c2"])).ran, ["c2"]);
  // a cell never submitted
  const fresh = await shared(["values = []", "print(values)"]);
  await fresh.r.runAll();
  fresh.r.host.cells().splice(1, 0, { id: "new", code: "values.append(2)", version: {} });
  p = fresh.r.run(["new"]);
  fresh.write(0, "values = [10]");
  assert.deepEqual((await p).ran, []);
  assert.deepEqual((await fresh.r.run(["c1"])).ran, ["c0", "new", "c1"]);
  assert.equal(fresh.r.submitted("new"), "values.append(2)");
  // a name defined
  const name = await shared(["a = 1", "b = a", "print(b)"]);
  await name.r.runAll();
  name.write(0, "a = 2", false);
  name.write(1, "b = a + 1", false);
  p = name.r.run(["c1"], { pending: ["c0"] });
  name.write(0, "a = 10");
  assert.deepEqual((await p).ran, []);
  assert.deepEqual((await name.r.run(["c2"])).ran, ["c0", "c1", "c2"]);
  assert.deepEqual([name.r.submitted("c0"), name.r.submitted("c1")], ["a = 10", "b = a + 1"]);
  // skipped with the text it ran with: its value is good, and it isn't run again
  const same = await shared(["a = 1", "b = a", "print(b)"]);
  await same.r.runAll();
  same.write(0, "a = 2", false);
  p = same.r.run(["c1"], { pending: ["c0"] });
  same.write(0, "z = 3");
  assert.deepEqual([(await p).ran, (await p).notRun!.sort()], [[], ["c0", "c1"]]);
  assert.deepEqual((await same.r.run(["c2"])).ran, ["c2"]);
});

test("cycles and syntax errors", async () => {
  const nb = notebook(["a = b", "b = a", "x = (", "c = 1"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  const rep = await nb.r.runAll();
  assert.deepEqual(Object.keys(rep.errors).sort(), ["c0", "c1", "c2"]);
  assert.deepEqual(rep.ran, ["c3"]);
});

test("mutation tracking: an updater runs with its family, and the readers after it", async () => {
  const nb = notebook(["v = [1]", "print(len(v))", "v.append(2)", "v.append(3)", "w = 1"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  // the reader runs after the updaters, though it is above them
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c2", "c3", "c1"]);
  // running one updater reruns the definer and every updater (never appending twice), then the reader
  assert.deepEqual((await nb.r.run(["c3"])).ran, ["c0", "c2", "c3", "c1"]);
  // deleting an updater undoes its mutation: the family reruns
  assert.deepEqual((await nb.r.remove([nb.del(2)])).ran, ["c0", "c3", "c1"]);
  // an updater's code changed to mutate nothing: the same
  nb.set(2, "pass");
  assert.deepEqual((await nb.r.run(["c3"])).ran, ["c0", "c1", "c3"]);
});

test("page-order scoping: a cell reads the nearest definition above it", async () => {
  const nb = notebook(["x = 1", "y = x", "x = 2", "z = x", "w = x + y"], [], true);
  nb.r.budget = Infinity;
  await nb.r.load();
  const rep = await nb.r.runAll();
  assert.deepEqual(rep.errors, {});
  assert.equal(nb.r.effective("c2"), "x\u02b92 = 2");
  assert.equal(nb.r.effective("c4"), "w = x\u02b92 + y");
  assert.equal(nb.r.submitted("c2"), "x = 2");
  // y read the first x; z and w the second
  assert.ok(nb.globals.get("y")!.startsWith("c1@"));
  assert.ok(nb.globals.has("x") && nb.globals.has("x\u02b92"));
  // editing the first definition reruns only what reads it
  nb.set(0, "x = 10");
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c1", "c4"]);
  // deleting the second definition: the cells below now read the first, and rerun
  const gone = nb.del(2);
  const r2 = await nb.r.remove([gone]);
  assert.equal(nb.r.effective("c3"), "z = x");
  assert.deepEqual(r2.ran.sort(), ["c3", "c4"]);
  assert.equal(nb.globals.has("x\u02b92"), false);
});

test("page-order scoping: moving a definition changes what the cells below read", async () => {
  const nb = notebook(["x = 1", "x = 2", "print(x)"], [], true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.equal(nb.r.effective("c2"), "print(x\u02b92)");
  nb.move(1, 2); // x = 1, print(x), x = 2
  const rep = await nb.r.reordered();
  assert.equal(nb.r.effective("c2"), "print(x)");
  assert.ok(rep.ran.includes("c2"));
});

test("an updater rerun automatically runs with its family (no change applied twice)", async () => {
  const nb = notebook(["v = []", "x = 1", "v.append(x)", "print(v)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(1, "x = 2");
  // x's change reaches the updater automatically: the definer of v reruns first
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c0", "c1", "c2", "c3"]);
});

test("a language change during a run waits for it (no crash)", async () => {
  const nb = notebook(["x = 1", "print(x)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  const run = nb.r.runAll();
  const reset = nb.r.reset();
  const rep = await run;
  assert.deepEqual(rep.ran, ["c0", "c1"]);
  await reset;
  assert.deepEqual([...nb.r.stale].sort(), ["c0", "c1"]);
});

test("a cell's cancellation is inherited: run alone, a descendant still waits for the cell that raised (REACT-F12)", async () => {
  const nb = notebook(["x = 1", "y = x + 1", "print(y)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(0, "x = 1\nraise");
  const rep = await nb.r.run(["c0"]);
  assert.deepEqual(rep.cancelled, ["c1", "c2"]);
  const alone = await nb.r.run(["c2"]);
  assert.deepEqual(alone.cancelled, ["c2"]);
  assert.deepEqual(nb.states.get("c2"), { state: "cancelled", by: "c0", why: "exception" });
});

test("a cell run by hand that reads a deleted name runs its definer first, whatever the budget (REACT-F19)", async () => {
  const nb = notebook(["x = 5", "print(x)", "del x"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.equal(nb.globals.has("x"), false);
  nb.r.budget = 0;
  const rep = await nb.r.run(["c1"]);
  assert.deepEqual(rep.ran.slice(0, 2), ["c0", "c1"]);
  assert.deepEqual(rep.failed, []);
  // an updater run by hand runs with its definer, whatever the budget
  const nb2 = notebook(["v = []", "v.append(1)", "print(v)"]);
  nb2.r.budget = Infinity;
  await nb2.r.load();
  await nb2.r.runAll();
  nb2.r.budget = 0;
  const rep2 = await nb2.r.run(["c1"]);
  assert.deepEqual(rep2.ran.slice(0, 2), ["c0", "c1"]);
});

test("the internal names' map is cleared when no cell needs renaming (REACT-3BC-18)", async () => {
  const nb = notebook(["def f(): pass", "def f(): pass", "print(f)"], [], true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.equal(nb.r.written("f\u02b92"), "f");
  // (one action: the other two cells go, the one left now uses fʹ2 itself)
  nb.set(1, "def f\u02b92(): pass");
  nb.del(2);
  nb.del(0);
  await nb.r.run(["c1"], { remove: ["c0", "c2"] });
  assert.equal(nb.r.written("f\u02b92"), "f\u02b92");
});

// Output keys and time from root (design/outputs.md)
import { createHash } from "node:crypto";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const keysOf = async (nb: ReturnType<typeof notebook>, mode = "python", seed = "s") => Object.fromEntries(await nb.r.keys({ mode, seed: (id) => seed + ":" + id, hash: sha }));

test("output keys change exactly when the cell or anything upstream does", async () => {
  const nb = notebook(["a = 1", "b = a + 1", "c = b + 1", "d = 5"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  const k0 = await keysOf(nb);
  assert.ok(Object.values(k0).every((k) => typeof k === "string" && /^[0-9a-f]{64}$/.test(k)));
  assert.equal(new Set(Object.values(k0)).size, 4);
  // the same notebook again: the same keys
  assert.deepEqual(await keysOf(nb), k0);
  // changing a: a, b, c change; d does not
  nb.set(0, "a = 2");
  await nb.r.run(["c0"]);
  const k1 = await keysOf(nb);
  for (const id of ["c0", "c1", "c2"]) assert.notEqual(k1[id], k0[id], id);
  assert.equal(k1.c3, k0.c3);
  // changing c: only c
  nb.set(2, "c = b + 2");
  await nb.r.run(["c2"]);
  const k2 = await keysOf(nb);
  assert.deepEqual([k2.c0, k2.c1, k2.c3], [k1.c0, k1.c1, k1.c3]);
  assert.notEqual(k2.c2, k1.c2);
  // the language and the seed are in every key
  const py = await keysOf(nb), sage = await keysOf(nb, "sage"), seeded = await keysOf(nb, "python", "t");
  for (const id of ["c0", "c1", "c2", "c3"]) {
    assert.notEqual(sage[id], py[id]);
    assert.notEqual(seeded[id], py[id]);
  }
});

test("output keys: a cell with an error, and what reads from it, have none", async () => {
  const nb = notebook(["a = (", "a = 1", "a = 2", "b = a + 1", "d = 5"]);
  await nb.r.load();
  const k = await keysOf(nb);
  assert.equal(k.c0, null);
  assert.equal(k.c1, null);
  assert.equal(k.c2, null);
  assert.equal(k.c3, null);
  assert.match(k.c4 ?? "", /^[0-9a-f]{64}$/);
});

test("time from root counts every cell it depends on, each once", async () => {
  // a diamond: d reads b and c, both read a
  const nb = notebook(["a = 1  # 1000 ms", "b = a  # 2000 ms", "c = a  # 3000 ms", "d = b + c  # 500 ms", "e = 1  # 7 ms"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  assert.deepEqual(nb.r.fromRoot("c3"), { ms: 0, untimed: 4 });
  await nb.r.runAll();
  assert.deepEqual(nb.r.fromRoot("c3"), { ms: 6500, untimed: 0 });
  assert.deepEqual(nb.r.fromRoot("c1"), { ms: 3000, untimed: 0 });
  assert.deepEqual(nb.r.fromRoot("c4"), { ms: 7, untimed: 0 });
});

test("cells run because a widget moved are marked, until a restart", async () => {
  const nb = notebook(["w = 1", "x = w + 1", "y = x + 1", "z = 2"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.equal(nb.r.widgetDriven.size, 0);
  await nb.r.namesChanged(["w"], ["c0"]);
  assert.deepEqual([...nb.r.widgetDriven].sort(), ["c1", "c2"]);
  nb.r.restarted();
  assert.equal(nb.r.widgetDriven.size, 0);
});

// --- remote approval's hooks: what the scheduler gives the host ---

function hooked(codes: string[], over: { notRun?: Map<string, "skip" | "wait">; prepare?: (p: { order: string[]; consent?: unknown; followUp: boolean }) => Promise<{ refuse?: string; skip?: Map<string, string> } | undefined>; rekey?: (units: number) => boolean; consent?: (stage: string) => void; analyze?: (code: string) => any } = {}) {
  const cells: CellInfo[] = codes.map((code, i) => ({ id: `c${i}`, code }));
  const states = new Map<string, CellState>();
  const events: string[] = [];
  const executed: { id: string; code: string; forget: string[]; scoped?: Record<string, string> }[] = [];
  const forgot: { names: string[]; cells?: string[] }[] = [];
  const r = new Reactive({
    cells: () => cells,
    analyze: async (code) => over.analyze?.(code) ?? analyzeCell(code),
    execute: async (id, code, forget, scoped) => {
      executed.push({ id, code, forget: [...forget], scoped });
      const nr = over.notRun?.get(id);
      return nr ? { ok: false, ms: 0, notRun: nr, note: `not run (${nr})` } : { ok: true, ms: 1 };
    },
    forget: async (names, cs) => {
      forgot.push({ names: [...names].sort(), cells: cs ? [...cs].sort() : undefined });
    },
    status: (id, s) => states.set(id, s),
    consent: (stage, c) => {
      events.push(`consent ${stage} ${String(c)}`);
      over.consent?.(stage);
    },
    ...(over.rekey ? { rekey: over.rekey } : {}),
    prepare: async (p) => {
      events.push(`prepare ${p.order.join(",")} consent=${String(p.consent)} followUp=${p.followUp}`);
      return over.prepare?.(p);
    },
    beginAction: () => events.push("begin"),
    endAction: () => events.push("end"),
  });
  r.budget = Infinity;
  return { r, cells, states, events, executed, forgot };
}

test("restart during registration includes repaired errors, edits and moved cells in Run stale", async () => {
  for (const action of ["edit", "move", "remove"]) {
    const nb = notebook(action === "edit" ? ["x = (", "print(x)"] : ["x = 1", "x = 2", "print(x)"], [], action === "move");
    const { r } = nb;
    await r.runAll();
    if (action === "edit") nb.set(0, "x = 1");
    if (action === "move") nb.move(1, 0);
    if (action === "remove") {
      // Deleting the competing definition clears the other cells' errors.
      assert.ok(r.errors.has("c0"));
      nb.del(1);
      r.host.rename = async () => null;
    }
    const analyze = r.host.analyze;
    r.host.analyze = async (code) => {
      r.host.analyze = analyze;
      r.restarted();
      return analyze(code);
    };
    nb.log.length = 0;
    const report = await (action === "edit" ? r.run(["c0"]) : action === "move" ? r.reordered() : r.remove(["c1"]));
    assert.equal(r.session, 1, action);
    assert.deepEqual(report.ran, [], action);
    assert.deepEqual(nb.log, [], action);
    const expected = action === "move" ? ["c1", "c0", "c2"] : ["c0", action === "edit" ? "c1" : "c2"];
    const stale = r.staleSummary().cells;
    assert.deepEqual(stale, expected, action);
    assert.deepEqual((await r.run(stale)).ran, expected, action);
    assert.equal(r.stale.size, 0, action);
  }
});

test("restart during analysis after removal does not put the deleted cell back in Run stale", async () => {
  const { r, cells } = hooked(["x = 1", "y = 2"]);
  await r.runAll();
  cells.shift();
  cells[0].code = "y = 3";
  r.host.analyze = async (code) => { r.restarted(); return analyzeCell(code); };
  await r.run(["c1"], { remove: ["c0"] });
  assert.deepEqual([...r.stale], ["c1"]);
});

for (const stage of ["prepare", "forget", "deferred forget", "execute", "wave"]) {
  test("restart during " + stage + " cannot run the next cell or publish a late success", async () => {
    const { r, cells, executed, forgot } = hooked(["x = 1", "print(x)"]);
    await r.runAll();
    executed.length = 0;
    cells[0].code = "x = 2";
    if (stage === "prepare") r.host.prepare = async () => { r.restarted(); return undefined; };
    if (stage === "forget" || stage === "deferred forget") r.host.forget = async () => r.restarted();
    if (stage === "execute") r.host.execute = async (id) => {
      assert.equal(id, "c0");
      r.restarted();
      return { ok: true, ms: 1 };
    };
    if (stage === "prepare") r.host.executeWave = async () => assert.fail("wave after restart");
    if (stage === "deferred forget") r.host.executeWave = async () => null;
    if (stage === "wave") r.host.executeWave = async ({ entries }) => {
      r.restarted();
      return { decisions: entries.map(() => ({ kind: "run" })), results: entries.map(() => ({ ok: true, ms: 1 })) };
    };
    await r.runAll();
    assert.equal(r.session, 1);
    assert.deepEqual(executed, []);
    if (stage === "prepare") assert.deepEqual(forgot, []);
    assert.equal(r.outcome.size, 0);
    assert.deepEqual(r.staleSummary().cells, ["c0", "c1"]);
  });
}

for (const host of ["cell by cell", "waves"]) {
  test(`a Stop while names are forgotten is the whole action's (${host}): no cell starts, all wait; the next Run runs them`, async () => {
    const { r, cells, executed, events, states, forgot } = hooked(["w = 1\nx = 1", "print(x)", "print('two')"]);
    // (a wave not formed: the names are forgotten by themselves, just before the first cell)
    if (host === "waves") r.host.executeWave = async () => null;
    await r.runAll();
    executed.length = events.length = 0;
    cells[0].code = "x = 2";
    let stop = true;
    const forget = r.host.forget;
    r.host.forget = async (names, cs) => { await forget(names, cs); return { stopped: stop }; };
    const report = await r.runAll();
    assert.deepEqual(forgot.map((f) => f.names), [["w", "x"]]);
    assert.equal(executed.length, 0);
    forgot.length = 0;
    // (cells that won't run: not asked about either)
    if (host === "cell by cell") assert.deepEqual(events, ["begin", "end"]);
    assert.deepEqual([report.ran, [...report.stale].sort()], [[], ["c0", "c1", "c2"]]);
    for (const id of ["c0", "c1", "c2"]) assert.deepEqual(states.get(id), { state: "stale", why: "interrupted" });
    // that Stop ended with its action, also when the next one forgets names again
    stop = false;
    cells[0].code = "x = 3\nv = 1";
    await r.runAll();
    assert.deepEqual(executed.map((e) => e.id), ["c0", "c1", "c2"]);
    assert.equal(r.stale.size, 0);
    // (what the stopped step may have left goes with them, once)
    assert.deepEqual(forgot.map((f) => f.names), [["w", "x"]]);
    await r.runAll();
    assert.equal(forgot.length, 1);
  });
}

test("names whose deletion was stopped, or not done, go before the next action's cells, unless defined again since or the interpreter restarted", async () => {
  const start = async (answer: { stopped?: boolean; kept?: boolean }) => {
    const h = hooked(["w = 1", "print(globals().get('w', 'gone'))"]);
    await h.r.runAll();
    h.cells[0].code = "v = 2";
    let say: { stopped?: boolean; kept?: boolean } = answer;
    const forget = h.r.host.forget;
    h.r.host.forget = async (names, cs) => { await forget(names, cs); const x = say; say = {}; return x; };
    h.executed.length = 0;
    await h.r.runAll();
    assert.deepEqual(h.executed.map((e) => e.id), answer.stopped ? [] : ["c0", "c1"]); // (not done: no Stop, the cells are asked for)
    assert.deepEqual(h.forgot, [{ names: ["w"], cells: ["c0"] }]);
    h.forgot.length = 0;
    return h;
  };
  for (const answer of [{ stopped: true }, { kept: true }, { stopped: true, kept: true }]) {
    // nothing edited: by themselves, once
    const a = await start(answer);
    await a.r.runAll();
    await a.r.runAll();
    assert.deepEqual(a.forgot, [{ names: ["w"], cells: ["c0"] }]);
    // an action of a changed file's readers, too
    const f = await start(answer);
    f.r.graph.readersOf = () => ["c1"];
    await f.r.filesChanged(["F"]);
    assert.deepEqual(f.forgot, [{ names: ["w"], cells: ["c0"] }]);
    // a host that sends waves: in the wave
    const w = await start(answer);
    const sent: unknown[] = [];
    w.r.host.executeWave = async (plan) => { sent.push(plan.forget); return null; };
    await w.r.runAll();
    assert.deepEqual(sent, [{ names: ["w"], cells: ["c0"] }]);
    assert.equal(w.forgot.length, 1);
    // the interpreter restarted: nothing to delete
    const s = await start(answer);
    s.r.restarted();
    await s.r.runAll();
    assert.equal(s.forgot.length, 0);
  }
  // defined again by a cell that ran after the deletion failed: that cell's now
  const h = hooked(["w = 1", "print(1)"]);
  await h.r.runAll();
  h.cells[0].code = "v = 2";
  h.cells[1].code = "w = 5";
  const forget = h.r.host.forget;
  h.r.host.forget = async (names, cs) => { await forget(names, cs); return { kept: true }; };
  await h.r.runAll();
  assert.deepEqual(h.forgot.map((x) => x.names), [["w"]]);
  await h.r.runAll();
  assert.equal(h.forgot.length, 1);
});

test("a wave stopped, or not sent, before any of its cells ran: its names' deletion goes with the next one", async () => {
  for (const ran of [false, true]) {
    const h = hooked(["w = 1", "print(1)"]);
    await h.r.runAll();
    h.cells[0].code = "v = 2";
    const sent: (string[] | undefined)[] = [];
    let first = true;
    h.r.host.executeWave = async (plan) => {
      sent.push(plan.forget?.names);
      const stop = first;
      first = false;
      return { decisions: plan.entries.map(() => ({ kind: "run" as const })), results: plan.entries.map((_, k) => (stop && !(ran && k === 0) ? { ok: false, ms: 0, stopped: true } : { ok: true, ms: 1 })) };
    };
    await h.r.runAll();
    await h.r.runAll();
    assert.deepEqual(sent, [["w"], ran ? undefined : ["w"]]);
  }
  // a wave of a deletion alone has no cells to tell by: it says itself whether it was done
  for (const kept of [false, true]) {
    const h = hooked(["w = 1", "print(1)"]);
    await h.r.runAll();
    const sent: (string[] | undefined)[] = [];
    h.r.host.executeWave = async (plan) => (sent.push(plan.forget?.names), { decisions: plan.entries.map(() => ({ kind: "run" as const })), results: plan.entries.map(() => ({ ok: true, ms: 1 })), kept: kept && !plan.entries.length });
    h.cells.splice(0, 1);
    await h.r.run([], { remove: ["c0"] });
    await h.r.runAll();
    assert.deepEqual(sent, [["w"], kept ? ["w"] : undefined]);
  }
  // one that didn't get to the names of the cells it cancelled
  {
    const h = hooked(["k = 1", "y = k"]);
    await h.r.runAll();
    const sent: (string[] | undefined)[] = [];
    h.r.host.executeWave = async (plan) => (sent.push(plan.forget?.names), sent.length === 1
      ? { decisions: [{ kind: "run" }, { kind: "cancelled", by: 0, why: "exception" }], results: [{ ok: false, ms: 1 }, undefined], kept: true }
      : { decisions: plan.entries.map(() => ({ kind: "run" as const })), results: plan.entries.map(() => ({ ok: true, ms: 1 })) });
    await h.r.runAll();
    await h.r.runAll();
    assert.deepEqual(sent, [undefined, ["y"]]);
  }
});

test("names whose deletion was stopped are deleted in the interpreter they are in, not in another language's", async () => {
  const { r, cells, forgot } = hooked(["w = 7"]);
  let where = "cpython", stopped = false;
  r.host.runtime = () => where;
  const forget = r.host.forget;
  r.host.forget = async (names, cs) => { await forget(names, cs); return { stopped }; };
  await r.runAll();
  where = "";
  await r.runAll();
  stopped = true;
  cells[0].code = "v = 2";
  await r.runAll();
  stopped = false;
  assert.deepEqual(forgot.map((f) => f.names), [["w"]]);
  where = "cpython";
  await r.runAll();
  assert.equal(forgot.length, 1);
  where = "";
  await r.runAll();
  assert.deepEqual(forgot.map((f) => f.names), [["w"], ["w"]]);
});

test("a Stop while names are forgotten after the cells ran: the reader of a file written then waits, not run", async () => {
  for (const stopped of [false, true]) {
    const nb = notebook(["print(1) # r:F", "x = 1 # w:F", "k = 1", "y = k"], [], false, true);
    nb.r.budget = Infinity;
    const forget = nb.r.host.forget;
    nb.r.host.forget = async (names, cs) => { await forget(names, cs); return { stopped }; };
    nb.set(2, "k = 1\nraise k");
    const report = await nb.r.runAll();
    assert.deepEqual(nb.log, ["c0", "c1", "c2", "forget:y", ...(stopped ? [] : ["c0"])]);
    assert.deepEqual(report.stale, stopped ? ["c0"] : []);
    if (stopped) assert.deepEqual(nb.states.get("c0"), { state: "stale", why: "interrupted" });
  }
});

test("runSpec is exactly what execute passes the host; runOutput is it, frozen, the same object until the cell's own output changes", async () => {
  const h = hooked(["a = 1", "b = a + 1"]);
  await h.r.load();
  await h.r.run(["c0"]);
  for (const e of h.executed) {
    const s = h.r.runSpec(e.id)!;
    assert.deepEqual({ code: s.code, forget: s.forget, scoped: s.scoped }, { code: e.code, forget: e.forget, scoped: e.scoped ?? {} });
  }
  const o1 = h.r.runOutput("c1")!;
  assert.equal(h.r.runOutput("c1"), o1, "the same object");
  assert.ok(Object.isFrozen(o1) && Object.isFrozen(o1.forget) && Object.isFrozen(o1.scoped));
  const reg = h.r.registration("c1");
  await h.r.run(["c0"]); // (nothing in c1 changed, but the graph was registered again: a new epoch)
  assert.equal(h.r.registration("c1"), reg, "its registration is the same object");
  assert.equal(h.r.runOutput("c1"), o1, "re-derived in the new epoch, equal, so kept");
  h.cells[1] = { ...h.cells[1], code: "b = a + 2" };
  await h.r.run(["c1"]);
  assert.notEqual(h.r.registration("c1"), reg, "a new registration when its code changed");
  assert.notEqual(h.r.runOutput("c1"), o1);
  assert.equal(h.r.runOutput("c1")!.code, "b = a + 2");
});

test("runOutput: one epoch re-derive per cell, kept if equal (the counts); one edit replaces only that cell's", async () => {
  const codes = Array.from({ length: 20 }, (_, i) => `# ${"a".repeat(i + 1)}`);
  const h = hooked(codes);
  await h.r.load();
  await h.r.runAll();
  const before = codes.map((_, i) => h.r.runOutput(`c${i}`)!);
  await h.r.runAll(); // (a warm repeat: the graph is registered again)
  for (let i = 0; i < codes.length; i++) h.r.runOutput(`c${i}`);
  for (let i = 0; i < codes.length; i++) h.r.runOutput(`c${i}`); // (looked up again: no more re-derives)
  assert.deepEqual(h.r.counts, { rederives: 20, outputsKept: 20 });
  assert.ok(codes.every((_, i) => h.r.runOutput(`c${i}`) === before[i]));
  h.cells[10] = { ...h.cells[10], code: h.cells[10].code.replace("a", "b") };
  await h.r.runAll();
  for (let i = 0; i < codes.length; i++) h.r.runOutput(`c${i}`);
  assert.deepEqual(h.r.counts, { rederives: 20, outputsKept: 19 });
  assert.ok(codes.every((_, i) => (h.r.runOutput(`c${i}`) === before[i]) === (i !== 10)));
});

test("registrations are frozen, with a private read-only analysis; a new one when the text version changes, even with the same text", async () => {
  const v1 = Object.freeze({ text: "a = 1" });
  const h = hooked(["a = 1"]);
  h.cells[0] = { ...h.cells[0], version: v1 };
  await h.r.load();
  const reg = h.r.registration("c0")!;
  assert.ok(Object.isFrozen(reg));
  assert.equal(reg.version, v1);
  assert.throws(() => { (reg as any).code = "a = 2"; }, TypeError);
  assert.throws(() => (reg.analysis!.defs as any).add("z"), TypeError, "the analysis has no mutator");
  assert.throws(() => (h.r.graph.analysis("c0")!.refs as any).clear(), TypeError);
  assert.throws(() => (h.r.errors as any).set("c0", []), TypeError, "the errors: a read-only view");
  const v2 = Object.freeze({ text: "a = 1" });
  h.cells[0] = { ...h.cells[0], version: v2 };
  await h.r.run(["c0"]);
  assert.notEqual(h.r.registration("c0"), reg, "a new version: a new registration");
  assert.equal(h.r.registration("c0")!.version, v2);
  assert.equal(h.r.registration("c0")!.analysis, reg.analysis, "(not analyzed again)");
});

test("the graph's views: no mutators, frozen lists; setFiles copies; every change replaces the version", async () => {
  const h = hooked(["a = 1", "b = a + 1"]);
  await h.r.load();
  const g = h.r.graph;
  const v0 = g.version;
  assert.ok(Object.isFrozen(v0));
  for (const call of [
    () => (g.parents("c1") as any).add("x"), () => (g.children("c0") as any).delete("c1"), () => (g.errors as any).clear(),
    () => (g.definers as any).set("a", []), () => (g.updatersOf as any).set("a", []), () => (g.deletersOf as any).delete("a"),
  ]) assert.throws(call, TypeError);
  assert.throws(() => (g.definers.get("a") as string[]).push("c9"), TypeError, "a frozen list");
  const files = new Map<string, { reads: string[]; writes: string[] }>([["c0", { reads: [], writes: ["f"] }], ["c1", { reads: ["f"], writes: [] }]]);
  g.setFiles(files);
  const v1 = g.version;
  assert.notEqual(v1, v0);
  files.get("c1")!.reads.length = 0; // (the caller's map, changed afterwards)
  files.delete("c0");
  assert.equal(g.version, v1);
  assert.deepEqual(g.readersOf("f"), ["c1"], "the graph kept its own copy");
});

test("the errors are deep read-only: a filtered list (an unsubmitted cell's cycle), its entries, the status alias, and a registration's error with cells", async () => {
  const h = hooked(["x = 1", "y = x"]);
  await h.r.load();
  await h.r.run(["c0", "c1"]);
  h.cells[0] = { ...h.cells[0], code: "x = y" }; // (c0 now reads c1: a cycle, and c1 is not submitted)
  const rep = await h.r.run(["c0"]);
  const es = h.r.errors.get("c1")!;
  assert.ok(es && es.length > 0 && es.some((e) => e.kind === "cycle"), "(c1 has the cycle error)");
  const before = h.r.errors;
  const out = h.r.runOutput("c0");
  const writes: [string, () => unknown][] = [
    ["get", () => (h.r.errors.get("c1") as CellError[]).push({ kind: "syntax", message: "x" })],
    ["get, an entry", () => { (h.r.errors.get("c1")![0] as any).kind = "syntax"; }],
    ["get, an entry's cells", () => ((h.r.errors.get("c1")!.find((e) => e.kind === "cycle") as any).cells as string[]).push("q")],
    ["iteration", () => { for (const [, l] of h.r.errors) (l as CellError[]).splice(0, 1); }],
    ["values", () => { for (const l of h.r.errors.values()) (l as CellError[]).length = 0; }],
    ["forEach", () => h.r.errors.forEach((l) => (l as CellError[]).pop())],
    ["the status", () => ((h.states.get("c1") as { errors: CellError[] }).errors).push({ kind: "syntax", message: "x" })],
    ["the report", () => (rep.errors.c1 as CellError[]).push({ kind: "syntax", message: "x" })],
  ];
  for (const [what, w] of writes) assert.throws(w, TypeError, what);
  assert.equal(h.r.errors, before, "the errors view is the same");
  assert.deepEqual(h.r.errors.get("c1"), es, "and so is what it holds");
  assert.equal(h.r.runOutput("c0"), out, "the epoch is unchanged");
  // a registration's error with cells: a frozen copy, not the analyzer's object
  const cells = ["z"];
  const g = hooked(["BAD"], { analyze: (code) => (code === "BAD" ? { error: { kind: "cycle", cells } } : undefined) });
  await g.r.load();
  const e = g.r.registration("c0")!.error as { kind: "cycle"; cells: string[] };
  assert.ok(Object.isFrozen(e) && Object.isFrozen(e.cells) && e.cells !== cells);
  cells.push("q");
  assert.deepEqual(g.r.registration("c0")!.error, { kind: "cycle", cells: ["z"] }, "the analyzer's later change doesn't reach it");
  assert.throws(() => e.cells.push("q"), TypeError);
});

test("the run outputs are bounded: when full, what no action in progress uses goes; if all are in use, an output isn't kept (its identity then isn't stable: fail-closed)", async () => {
  // (lookups made in an action, from its prepare hook: each twice, to see whether the object is kept)
  let inAction: string[] = [];
  const seen: unknown[][] = [];
  const g = hooked(["a = 1", "b = 2", "c = 3", "d = 4"], { prepare: async () => { seen.push(inAction.map((id) => g.r.runOutput(id)), inAction.map((id) => g.r.runOutput(id))); return undefined; } });
  await g.r.load();
  g.r.outputsMax = 3;
  inAction = ["c0", "c1", "c2", "c3"];
  await g.r.runAll();
  const [first, second] = seen;
  assert.equal(g.r.outputsSize(), 3, "bounded");
  assert.ok(first.slice(0, 3).every((o, i) => o === second[i]), "the first three, kept: the same objects within the action");
  assert.notEqual(first[3], second[3], "the fourth, past the bound with every entry in use: not kept, a new object each time");
  inAction = ["c3"];
  seen.length = 0;
  await g.r.run(["c3"]);
  assert.equal(seen[0][0], seen[1][0], "the next action: entries it doesn't use make room, and c3 is kept");
  assert.ok(g.r.outputsSize() <= 3);
});

test("rekeyUnits: exactly at the limit, the output is kept; one unit more, a new output (never a refusal)", async () => {
  for (const over of [0, 1]) {
    const budget = new Budget();
    const h = hooked(["a = 1\nbb = 2", "z = a"], { rekey: (u: number) => (budget.fits("rekeyUnits", u) ? (budget.charge("rekeyUnits", u), true) : false) });
    await h.r.load();
    await h.r.run(["c0"]);
    const o = h.r.runOutput("c0")!;
    const units = o.forget.reduce((t, f) => t + f.length, 0);
    assert.equal(units, 3, "(forget: a, bb)");
    budget.used.rekeyUnits = BUDGET.rekeyUnits - units + over;
    await h.r.run(["c1"]); // (a new epoch for c0: re-derived and compared)
    const p = h.r.runOutput("c0")!;
    assert.equal(p === o, !over, `+${over}`);
    assert.deepEqual(p, o, "equal either way");
    assert.equal(budget.used.rekeyUnits, BUDGET.rekeyUnits - units + over + (over ? 0 : units), "charged only when compared");
  }
});

test("a registration taken for the old one, or a re-derive skipped: the output stays stale while runSpec is fresh", async () => {
  try {
    const h = hooked(["a = 1"]);
    await h.r.load();
    await h.r.run(["c0"]);
    const o = h.r.runOutput("c0")!;
    setTestHooks({ sameRegistration: () => true });
    h.cells[0] = { ...h.cells[0], code: "a = 2" };
    await h.r.run(["c0"]);
    assert.equal(h.r.runOutput("c0"), o, "the hook: the old output kept");
    assert.equal(h.r.runSpec("c0")!.code, "a = 2", "what execute is given is fresh");
    setTestHooks({ skipRederive: () => true });
    h.cells[0] = { ...h.cells[0], code: "a = 3" };
    await h.r.run(["c0"]);
    assert.equal(h.r.runOutput("c0"), o, "the hook: no re-derive");
    setTestHooks(null);
    assert.equal(h.r.runOutput("c0")!.code, "a = 3", "unhooked: re-derived");
  } finally {
    setTestHooks(null);
  }
});

test("the errors written into the old map: a lookup between registration and the errors' replacement keeps a stale forget; unhooked, re-derived", async () => {
  for (const hooked_ of [true, false]) {
    try {
      // c0 and c1 both define x (no reader: #1477), so c0's forget leaves x to c1; then a reader c2 is run
      // with c1: c1 gets the multiple-definition error (it is still a definer), c0 keeps no error
      let probe: (() => void) | null = null;
      const h = hooked(["x = 1", "x = 2"], { consent: () => probe?.() });
      await h.r.load();
      await h.r.run(["c0", "c1"]);
      assert.deepEqual(h.r.runSpec("c0")!.forget, []);
      if (hooked_) setTestHooks({ errorsInPlace: (old, fresh) => { old.clear(); for (const [k, v] of fresh) old.set(k, v); return old; } });
      probe = () => { h.r.runOutput("c0"); }; // (at the registered stage: registered, the errors not yet replaced)
      h.cells.push({ id: "c2", code: "y = x" });
      await h.r.run(["c1", "c2"], { consent: "cap" });
      assert.ok(h.r.errors.has("c1") && !h.r.errors.has("c0"), "(c1 has the error, c0 doesn't)");
      assert.deepEqual(h.r.runSpec("c0")!.forget, ["x"], "fresh: c1 has an error, so c0's x is deleted first");
      assert.deepEqual(h.r.runOutput("c0")!.forget, hooked_ ? [] : ["x"], hooked_ ? "hooked: stale" : "unhooked: re-derived");
    } finally {
      setTestHooks(null);
    }
  }
});

test("notRun: a cell not sent is stale (approval, or ancestor for a wait), not ran, failed or cancelled; what reads it is stale too", async () => {
  for (const kind of ["skip", "wait"] as const) {
    const h = hooked(["a = 1", "b = a + 1", "c = b + 1"], { notRun: new Map([["c1", kind]]) });
    await h.r.load();
    const rep = await h.r.run(["c0"]);
    assert.deepEqual(rep.ran, ["c0"], kind);
    assert.deepEqual(rep.failed, []);
    assert.deepEqual(rep.cancelled, []);
    assert.deepEqual([...rep.stale].sort(), ["c1", "c2"]);
    assert.deepEqual(h.states.get("c1"), { state: "stale", why: kind === "wait" ? "ancestor" : "approval", note: `not run (${kind})` });
    assert.equal((h.states.get("c2") as { why: string }).why, "ancestor");
    assert.deepEqual(h.executed.map((e) => e.id), ["c0", "c1"], "c2 not asked for");
  }
});

test("prepare: before anything runs, once per round; refuse: nothing is sent and every cell is stale with the note; skip: those are not sent", async () => {
  const refuse = hooked(["a = 1", "b = a + 1"], { prepare: async () => ({ refuse: "too large" }) });
  await refuse.r.load();
  const rep = await refuse.r.run(["c0"]);
  assert.deepEqual(rep.ran, []);
  assert.equal(refuse.executed.length, 0);
  assert.deepEqual(refuse.states.get("c0"), { state: "stale", why: "approval", note: "too large" });
  assert.deepEqual(refuse.states.get("c1"), { state: "stale", why: "approval", note: "too large" });
  const skip = hooked(["a = 1", "b = a + 1", "z = 3"], { prepare: async () => ({ skip: new Map([["c0", "changed"]]) }) });
  await skip.r.load();
  const rep2 = await skip.r.run(["c0", "c2"]);
  assert.deepEqual(rep2.ran, ["c2"]);
  assert.deepEqual(skip.states.get("c0"), { state: "stale", why: "approval", note: "changed" });
  assert.ok(!skip.executed.some((e) => e.id === "c0"));
});

test("consent: checked before registration and after it; prepare sees it once; each serial step is one action", async () => {
  const h = hooked(["a = 1", "b = a + 1"]);
  await h.r.load();
  h.events.length = 0;
  await h.r.run(["c0"], { consent: "cap1" });
  assert.deepEqual(h.events, ["begin", "consent beforeRegistration cap1", "consent registered cap1", "prepare c0,c1 consent=cap1 followUp=false", "end"]);
  h.events.length = 0;
  await h.r.run(["c0"]);
  assert.deepEqual(h.events, ["begin", "prepare c0,c1 consent=undefined followUp=false", "end"], "a run without consent (an agent's)");
  h.events.length = 0;
  await h.r.runAll({ consent: "cap2" });
  assert.equal(h.events.filter((e) => e.startsWith("consent")).length, 2);
  assert.ok(h.events.includes("prepare c0,c1 consent=cap2 followUp=false"));
});

test("forget: the host is told which cells defined the names", async () => {
  const h = hooked(["a = 1", "b = a + 1", "c = 3"]);
  await h.r.load();
  await h.r.run(["c0", "c1", "c2"]);
  h.cells.splice(2, 1); // (c2 deleted)
  await h.r.remove(["c2"]);
  assert.deepEqual(h.forgot.at(-1), { names: ["c"], cells: ["c2"] });
  h.cells[0] = { ...h.cells[0], code: "q = 1" }; // (c0 no longer defines a)
  await h.r.run(["c0"]);
  assert.ok(h.forgot.some((f) => f.names.includes("a") && f.cells?.includes("c0")));
});

// (a notebook whose host says whether each run showed a value: a cell whose last line is an expression, not an
// assignment or a call of print, as the interpreter's display hook would)
// (`waves`: the host sends each action as one wave, running every entry with code)
function showingNotebook(codes: string[], sayShown = true, waves = false) {
  const cells: CellInfo[] = codes.map((code, i) => ({ id: `c${i}`, code }));
  const log: string[] = [];
  const execute = async (id: string, code: string) => {
    log.push(id);
    const last = code.trim().split("\n").pop() ?? "";
    const shown = !/(^|[^=!<>])=($|[^=])/.test(last) && !/^print\(/.test(last);
    return { ok: true, ms: 1, ...(sayShown ? { shown } : {}) };
  };
  const r = new Reactive({
    cells: () => cells,
    analyze: async (code) => analyzeCell(code),
    execute,
    forget: async () => {},
    status: () => {},
    ...(waves ? {
      executeWave: async (w: WavePlan) => {
        const decisions: WaveDecision[] = [], results: (ExecResult | undefined)[] = [];
        for (const e of w.entries) {
          if (!e.run) { decisions.push({ kind: "gone" }); results.push(undefined); continue; }
          decisions.push({ kind: "run" });
          results.push(await execute(e.cell, e.run.code));
        }
        return { decisions, results };
      },
    } : {}),
  });
  return {
    r, log, cells,
    set(i: number, code: string) { cells[i] = { ...cells[i], code }; },
    // (the page's cells and the reactive run state: every cell run once, from the top)
    async start() { r.budget = Infinity; await r.load(); await r.run(cells.map((c) => c.id)); log.length = 0; },
  };
}

test("output names: William's repro, `_` below `10` reruns when it changes to `5`", async () => {
  const nb = showingNotebook(["10", "_"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  assert.deepEqual((await nb.r.run(["c0", "c1"])).ran, ["c0", "c1"]);
  assert.deepEqual([...nb.r.graph.parents("c1")], ["c0"]);
  nb.set(0, "5");
  nb.log.length = 0;
  // (Shift+Enter on cell 1: it and what reads its value)
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c1"]);
});

test("output names: a cell that starts showing a value reruns the readers below it; one that stops hands them on", async () => {
  const nb = showingNotebook(["1", "x = 2", "_"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0", "c1", "c2"]);
  assert.deepEqual([...nb.r.graph.parents("c2")], ["c0"]);
  // c1 now shows a value: c2's _ is c1's (it wasn't c1's child before the run: a follow-up)
  nb.set(1, "2");
  nb.log.length = 0;
  const rep = await nb.r.run(["c1"]);
  assert.deepEqual(rep.ran, ["c1", "c2"]);
  assert.deepEqual([...nb.r.graph.parents("c2")], ["c1"]);
  // c1 stops showing one: c2 is its child, so it runs after it (and the worker binds c0's value)
  nb.set(1, "x = 3");
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c1", "c2"]);
  assert.deepEqual([...nb.r.graph.parents("c2")], ["c0"]);
});

test("output names: a kernel that doesn't say what was shown (a remote one): a run that completed counts as showing", async () => {
  const nb = showingNotebook(["x = 1", "_"], false);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0", "c1"]);
  assert.deepEqual([...nb.r.graph.parents("c1")], ["c0"]);
  nb.set(0, "x = 2");
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c1"]);
});

// A cell that starts or stops showing a value moves `_`, `__`, `___` for every reader below it whose names now come
// from other cells, its children or not: each such reader reruns, once; the others don't.  Both ways of running.
for (const waves of [false, true]) {
  const how = waves ? " (in waves)" : "";
  const changed = async (codes: string[], i: number, code: string) => {
    const nb = showingNotebook(codes, true, waves);
    await nb.start();
    nb.set(i, code);
    const rep = await nb.r.run([`c${i}`]);
    return { nb, ran: rep.ran };
  };
  const once = (ran: string[], id: string) => ran.filter((x) => x === id).length === 1;

  test(`output names${how}: a cell that starts showing shifts a \`___\` reader it doesn't supply: [1, 2, x = 0, 3, ___], the 3rd cell to 4`, async () => {
    const { nb, ran } = await changed(["1", "2", "x = 0", "3", "___"], 2, "4");
    assert.deepEqual(ran, ["c2", "c4"]);
    assert.deepEqual([...nb.r.graph.parents("c4")], ["c1"]);
  });
  test(`output names${how}: a cell that stops showing leaves a \`___\` reader with none: [1, 2, 3, ___], the 2nd cell to x = 0`, async () => {
    const { nb, ran } = await changed(["1", "2", "3", "___"], 1, "x = 0");
    assert.deepEqual(ran, ["c1", "c3"]);
    assert.deepEqual([...nb.r.graph.parents("c3")], []);
  });
  for (const [name, codes] of [["__", ["1", "2", "__"]], ["___", ["1", "2", "3", "___"]]] as const) {
    const n = codes.length, near = n - 2, reader = `c${n - 1}`;
    test(`output names${how}: \`${name}\` reruns when the nearest cell above stops showing a value`, async () => {
      const { ran } = await changed([...codes], near, "x = 0");
      assert.deepEqual(ran, [`c${near}`, reader]);
    });
    test(`output names${how}: \`${name}\` reruns when the nearest cell above starts showing a value`, async () => {
      const start: string[] = [...codes];
      start[near] = "x = 0";
      const nb = showingNotebook(start, true, waves);
      await nb.start();
      nb.set(near, "7");
      const rep = await nb.r.run([`c${near}`]);
      assert.deepEqual(rep.ran, [`c${near}`, reader]);
      assert.ok(once(rep.ran, reader));
    });
  }
  test(`output names${how}: a reader above the cell, or one whose cells don't move, doesn't rerun`, async () => {
    const { ran } = await changed(["1", "2", "_", "x = 0", "_ + 1"], 3, "4");
    // (c2 is above c3; c4's _ moves from c2 to c3, so it reruns, once)
    assert.deepEqual(ran, ["c3", "c4"]);
    const b = await changed(["1", "x = 0", "2", "_"], 1, "5");
    // (c3's _ is still c2's)
    assert.deepEqual(b.ran, ["c1"]);
  });
  test(`output names${how}: a deleted cell that showed a value moves the readers below it`, async () => {
    const nb = showingNotebook(["1", "2", "__"], true, waves);
    await nb.start();
    nb.cells.splice(1, 1);
    const rep = await nb.r.remove(["c1"]);
    assert.deepEqual(rep.ran, ["c2"]);
    assert.deepEqual([...nb.r.graph.parents("c2")], []);
  });
  test(`output names${how}: moving a cell that showed a value moves the readers' cells`, async () => {
    const nb = showingNotebook(["1", "2", "__"], true, waves);
    await nb.start();
    assert.deepEqual([...nb.r.graph.parents("c2")], ["c0"]);
    // c0 below c1: c2's __ is now c1's
    const [a, b] = [nb.cells[0], nb.cells[1]];
    nb.cells[0] = b; nb.cells[1] = a;
    const rep = await nb.r.reordered();
    assert.deepEqual(rep.ran, ["c2"]);
    assert.deepEqual([...nb.r.graph.parents("c2")], ["c1"]);
  });
}

// Audit B1301: output names (`_`, `__`): run order before anything has shown a value, follow-ups of follow-ups, and a
// cell whose output a cycle error hides.
test("output names: Run All runs a reader of _ once, after the cell above that may show the value (B1301 #1)", async () => {
  const nb = notebook(["x", "w = _", "x = 5"], [], false, true);
  await nb.r.load();
  const rep = await nb.r.runAll();
  assert.deepEqual(nb.log, ["c2", "c0", "c1"]);
  assert.deepEqual(rep.ran, ["c2", "c0", "c1"]);
});

test("output names: a reader whose _ moves because a follow-up started showing a value reruns (B1301 #3)", async () => {
  const nb = notebook(["x = 0", "1", "__ or None", "print(_)"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.equal(nb.r.stale.size, 0);
  nb.log.length = 0;
  nb.set(0, "2");
  await nb.r.run(["c0"]);
  // (c0 shows now, so c2's __ is c0's and c2 shows; c3's _ moves from c1 to c2: c3 reruns, or at least is stale)
  assert.ok(nb.log.includes("c3") || nb.r.stale.has("c3"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
  assert.ok(nb.log.includes("c3"), JSON.stringify(nb.log));
});

test("output names: a cell held by a cycle error no longer provides _ (B1301 #4)", async () => {
  const nb = notebook(["x = 1\nx", "y = x", "print(_)"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.match(nb.r.graph.outputProviders().get("c2") ?? "", /_=c0/);
  nb.log.length = 0;
  nb.set(0, "x = y\nx");
  await nb.r.run(["c0"]);
  assert.ok(nb.r.errors.has("c0") && nb.r.errors.has("c1"));
  // (c0 can't run: its last output is not c2's _ any more, and c2 reruns with no _ source)
  assert.doesNotMatch(nb.r.graph.outputProviders().get("c2") ?? "", /_=c0/);
  assert.ok(nb.log.includes("c2"), JSON.stringify(nb.log));
});

test("a reader whose other input is a stale manual cell waits for it: kept, and stale (B1301 #2)", async () => {
  const nb = notebook(["x = 1", "y = x", "z = 10", "print(y + z)"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(0, "x = 2");
  await nb.r.run(["c0"]);
  assert.ok(nb.r.stale.has("c1") && nb.r.stale.has("c3"));
  nb.log.length = 0;
  nb.set(2, "z = 20");
  await nb.r.run(["c2"]);
  // (y is x's old value's: the reader doesn't run with it, and stays stale until y runs)
  assert.deepEqual(nb.log.filter((e) => !e.startsWith("forget:")), ["c2"]);
  assert.ok(nb.r.stale.has("c3"));
  nb.log.length = 0;
  await nb.r.run(["c1"]);
  assert.deepEqual(nb.log.filter((e) => !e.startsWith("forget:")), ["c1", "c3"]);
  assert.ok(!nb.r.stale.has("c3"));
});

test("mutation tracking: moving updaters reruns the family in the new order, and the readers (B1301 #5)", async () => {
  const nb = notebook(["v = []", "v.append(1)", "v.append(2)", "print(v)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.move(2, 1);
  const rep = await nb.r.reordered();
  assert.deepEqual(rep.ran, ["c0", "c2", "c1", "c3"]);
});

// ---- Codex's round 1 on B1301 (#5451)

test("output names: a reader's order after a cell that may show a value is order only: that cell failing doesn't cancel it (Codex #1)", async () => {
  const nb = notebook(["10", "x = 1\nraise", "x", "print(repr(_))"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  const rep = await nb.r.runAll();
  assert.ok(nb.log.includes("c3") && !rep.cancelled.includes("c3"), JSON.stringify({ log: nb.log, rep }));
});

test("output names: running a reader alone runs no unrelated cell above it (Codex #3)", async () => {
  const nb = notebook(["print('manual side effect')", "print(repr(_))"], [0], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c1"]);
  assert.deepEqual(nb.log, ["c1"]);
});

test("output names: Run All runs a reader after every cell above it that may show a value, once (Codex #4)", async () => {
  for (const second of ["None", "99;"]) {
    const nb = notebook(["x", second, "print(repr(_))", "x = 5"], [], false, true);
    nb.r.budget = Infinity;
    await nb.r.load();
    await nb.r.runAll();
    assert.equal(nb.log.filter((c) => c === "c2").length, 1, `${second}: ${JSON.stringify(nb.log)}`);
  }
});

test("mutation tracking: an updater brought in with its family waits for a stale manual input (Codex #5)", async () => {
  const nb = notebook(["a = 1", "m = a", "v = []", "w = []", "v.append(1)", "v.append(2)\nw.append(2)", "w.append(m)\nprint(w)"], [1]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(0, "a = 9");
  await nb.r.run(["c0"]);
  assert.ok(nb.r.stale.has("c1"));
  nb.log.length = 0;
  await nb.r.run(["c4"]);
  assert.ok(!nb.log.includes("c6") && nb.r.stale.has("c6"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
});

test("follow-ups: a file an output-name follow-up writes reruns its reader, or leaves it stale (Codex #6)", async () => {
  const nb = notebook(["x = 0 # w:audit", "1", "__ or None", "z = _ # w:audit if _=c2", "print(1) # r:audit"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.log.length = 0;
  nb.set(0, "2");
  await nb.r.run(["c0"]);
  assert.ok(nb.log.includes("c3"), JSON.stringify({ log: nb.log, prov: [...nb.r.graph.outputProviders()], stale: [...nb.r.stale] }));
  assert.ok(nb.log.lastIndexOf("c4") > nb.log.lastIndexOf("c3") || nb.r.stale.has("c4"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
});

test("follow-ups: output-name feedback with no fixed point stops, the reader stale, not current (Codex #7)", async () => {
  const nb = notebook(["10 if x else None # toggle", "x = not bool(_)\nprint(x)"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.ok(nb.log.filter((c) => c === "c1").length <= 2, JSON.stringify(nb.log));
  assert.ok(nb.r.stale.has("c1") || nb.r.stale.has("c0"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
});

test("output names: a run tells the graph what showed only when it changes, not after every cell (Codex #8)", async () => {
  const nb = notebook(Array.from({ length: 200 }, () => "pass"), [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  let calls = 0;
  const g = nb.r.graph, orig = g.setShown.bind(g);
  g.setShown = (...a: Parameters<typeof orig>) => { calls++; return orig(...a); };
  await nb.r.runAll();
  assert.ok(calls <= 5, `${calls} setShown calls for 200 cells that show nothing`);
});

// ---- Codex's final round on #5451

test("follow-ups: a later round's closure doesn't run again a cell that already ran in the action: stale instead (Codex final 1)", async () => {
  // (c0 starts writing A; A's reader c1 then writes B; B's reader c2, in a later round, leads to c3, which ran with c0)
  const nb = notebook(["ready = 1", "b = 0 # r:A # w2:B", "value = 1 # r:B", "j = value + ready"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.log.length = 0;
  nb.set(0, "ready = 2 # w:A");
  await nb.r.run(["c0"]);
  assert.ok(nb.log.includes("c2"), JSON.stringify(nb.log));
  assert.equal(nb.log.filter((c) => c === "c3").length, 1, JSON.stringify(nb.log));
  assert.ok(nb.r.stale.has("c3"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
});

test("follow-ups: what reads a cell left stale is stale too, not current (Codex final 2)", async () => {
  const nb = notebook(["ready = 1", "b2 = 0 # r:A # w2:B", "c3 = 0 # r:B # w2:C", "content = ready # r:C", "print(content)"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.log.length = 0;
  nb.set(0, "ready = 2 # w:A");
  await nb.r.run(["c0"]);
  assert.ok(nb.log.includes("c2"), JSON.stringify(nb.log));
  assert.ok(nb.r.stale.has("c3") && nb.r.stale.has("c4"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
});

test("follow-ups: a list updater's family brought into a later round doesn't run again a cell that already ran (Codex final, 09:31)", async () => {
  // (c3 reads B, written in a later round; it updates items, whose family brings in c4, which ran with c0)
  const nb = notebook(["ready = 1", "b = 0 # r:A # w2:B", "items = []", "items.append(1) # r:B", "j = ready + items[-1]"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.log.length = 0;
  nb.set(0, "ready = 2 # w:A");
  await nb.r.run(["c0"]);
  assert.ok(nb.log.includes("c3"), JSON.stringify(nb.log));
  assert.equal(nb.log.filter((c) => c === "c4").length, 1, JSON.stringify(nb.log));
  assert.ok(nb.r.stale.has("c4"), JSON.stringify({ log: nb.log, stale: [...nb.r.stale] }));
});

// ---- #5587: follow-ups to #5451
test("output names: an edited cell's showing a value is unknown again: a reader below it waits for it and ends current (#5587 1)", async () => {
  const nb = notebook(["w = 1", "y = _", "v = 2"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(0, "v");
  nb.log.length = 0;
  await nb.r.runAll();
  const log = nb.log.filter((e) => !e.startsWith("forget:"));
  assert.ok(log.lastIndexOf("c1") > log.indexOf("c0"), JSON.stringify(log));
  assert.ok(!nb.r.stale.has("c1"), JSON.stringify([...nb.r.stale]));
});

test("follow-ups: a family cell a later round drops is in the report's stale list (#5587 2)", async () => {
  // (Codex's fixture: items = [ready] makes the definer c2 a cell the first round ran; the updater over the budget leaves
  // c2, c3, c4 stale, every one of them in the report)
  const nb = notebook(["ready = 1", "b = 0 # r:A # w2:B", "items = [ready]", "items.append(1) # 3000 ms # r:B", "j = items[-1]"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(0, "ready = 2 # w:A");
  const rep = await nb.r.run(["c0"], { budget: 1000 });
  assert.deepEqual(["c2", "c3", "c4"].filter((c) => !rep.stale.includes(c)), [], JSON.stringify({ stale: [...nb.r.stale], rep: rep.stale }));
});

test("output names: cells edited and then loaded (a board restoring its outputs) are unknown again too (#5587, Codex round 1)", async () => {
  const nb = notebook(["7", "w = 1", "print(_)", "v = 2"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(1, "v");
  nb.set(2, 'print("value", _)');
  nb.set(3, "v = 3");
  await nb.r.load({ fresh: new Set(["c0"]) });
  nb.log.length = 0;
  await nb.r.run(["c1", "c2", "c3"]);
  const log = nb.log.filter((e) => !e.startsWith("forget:"));
  assert.equal(log[log.length - 1], "c2", JSON.stringify(log));
  assert.ok(!nb.r.stale.has("c2"), JSON.stringify([...nb.r.stale]));
});

for (const how of ["removed", "dropped from the page"]) {
  test(`output names: a deleted cell (${how}) restored with the same ID is unknown again: a reader below it waits for it (#5603)`, async () => {
    // (c1 ran showing nothing; deleted and put back with the same ID, then edited to show v, it has no run record: c2,
    // which reads `_`, waits for it and prints c1's value, not c0's old one)
    const nb = notebook(["7", "w = 1", "print('restored', _)", "v = 2"], [], false, true);
    nb.r.budget = Infinity;
    await nb.r.load();
    await nb.r.runAll();
    const gone = nb.del(1);
    // (a run of other cells removes the cells no longer on the page)
    if (how === "removed") await nb.r.remove([gone]);
    else await nb.r.run(["c0"]);
    nb.insert(1, { id: gone, code: "w = 1", manual: false });
    nb.set(1, "v");
    nb.set(3, "v = 5");
    nb.log.length = 0;
    await nb.r.run(["c1", "c2", "c3"]);
    assert.deepEqual(nb.log.filter((e) => !e.startsWith("forget:")), ["c3", "c1", "c2"]);
    assert.equal(nb.r.graph.outputProviders().get("c2"), "_=c1");
    assert.ok(!nb.r.stale.has("c2"), JSON.stringify([...nb.r.stale]));
  });
}

test("follow-ups: a reader that ran before a writer in the same run reruns, its family not dropped in the first follow-up (web/test-reactive F8)", async () => {
  const nb = notebook(["print(1) # r:F", "x = 1 # w:F"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  const rep = await nb.r.run(["c0", "c1"]);
  assert.deepEqual(nb.log.filter((e) => !e.startsWith("forget:")), ["c0", "c1", "c0"]);
  assert.equal(rep.ran.length, 3);
});

test("page-order scoping, Sage, through the page's analysis wire: an ordinary u, var('u'), an except alias, then u (Codex on #5599)", async () => {
  // (the page's analyses cross src/analysis-wire.ts, unbinds and injects with them; the renamer is the Sage one)
  const { analysisToWire, analysisFromWire } = await import("../src/analysis-wire");
  const cells: CellInfo[] = ["u = 7", "a = var('u')", "try:\n    int('1')\nexcept ValueError as u:\n    pass", "print(u)"].map((code, i) => ({ id: `c${i}`, code, manual: false }));
  const ran: string[] = [];
  const r = new Reactive({
    cells: () => cells,
    analyze: async (code) => analysisFromWire(JSON.parse(JSON.stringify(analysisToWire(analyzeCell(code, "c", { mode: "sage" }))))),
    execute: async (id) => { ran.push(id); return { ok: true, ms: 1 }; },
    forget: async () => {},
    status: () => {},
    rename: async (q: any) => { const m = renameRedefinitions(q.cells, q.name, new Set(q.taken), "sage", SCOPE_SEP); return m ? [...m] : null; },
  });
  r.budget = Infinity;
  await r.load();
  const rep = await r.runAll();
  assert.deepEqual(rep.errors, {});
  assert.deepEqual(ran, ["c0", "c1", "c2", "c3"]);
});

test("output names: a cell edited to show a value is waited for again by a reader below, even when it waits on a cell further down (#5587, forgetRan)", async () => {
  // (c0 reads r from c2, below the reader c1: after both edits c0 waits for c2, while c1 is ready at once. c0 ran before,
  // as a cell showing nothing; edited to show its value, it is unknown again, and c1, which reads `_`, waits for it)
  const nb = notebook(["q = r", "y = _", "r = 1"], [], false, true);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  nb.set(0, "q = r\nq");
  nb.set(2, "r = 2");
  nb.log.length = 0;
  await nb.r.run(["c0", "c1", "c2"]);
  const log = nb.log.filter((e) => !e.startsWith("forget:"));
  // (c1 runs once, after c0: not first, reading the `_` c0 no longer leaves, and then again in a follow-up)
  assert.deepEqual(log, ["c2", "c0", "c1"]);
  assert.ok(!nb.r.stale.has("c1"), JSON.stringify([...nb.r.stale]));
});

test("the renamer's flags for a cell: one rule for the scheduler and the page (#5629 3)", async () => {
  const renameFlags = (await import("../src/notebook-reactive") as any).renameFlags as (a: any, n: string) => { defines: boolean; soft: boolean; reads: boolean };
  const sage = (code: string) => analyzeCell(code, "c", { mode: "sage" });
  // (var() alone: a soft definition, as the scheduler has had it since #5608)
  assert.deepEqual(renameFlags(sage("a = var('u')"), "u"), { defines: true, soft: true, reads: false });
  // (an `except ... as u` alone defines u: it unbinds it, B1301 #6)
  assert.deepEqual(renameFlags(sage("try:\n    int('1')\nexcept ValueError as u:\n    pass"), "u"), { defines: true, soft: false, reads: false });
  assert.deepEqual(renameFlags(sage("print(u)"), "u"), { defines: false, soft: false, reads: true });
  // (the page uses the same function)
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(__dirname + "/../../web/notebook/notebook.js", "utf8"), /renameFlags\(a, name\)/);
});

test("the names a fix of a name must not make: every name the cells write, one rule for the scheduler and the page (#6394 review)", async () => {
  const mod = await import("../src/notebook-reactive") as any;
  const renameTaken = mod.renameTaken as (cells: { code: string; analysis?: any }[]) => Set<string>;
  // (an except alias and a parameter named as the renamer would name a new x: taken, so the fix picks another)
  const codes = ["x = 7", "try:\n    pass\nexcept ValueError as x:\n    pass", "try:\n    raise ValueError('ran')\nexcept ValueError as x_2:\n    pass", "def f(x_3): return x\nprint(x, f(1))"];
  const taken = renameTaken(codes.map((code) => ({ code, analysis: analyzeCell(code) })));
  assert.ok(taken.has("x_2") && taken.has("x_3"), JSON.stringify([...taken]));
  const cells = codes.map((code, i) => ({ id: "c" + i, code, ...mod.renameFlags(analyzeCell(code), "x") }));
  const r = renameRedefinitions(cells, "x", taken, "python", "_");
  assert.ok(r, "renamed");
  assert.equal(r!.get("c3"), "def f(x_3): return x_4\nprint(x_4, f(1))");
  assert.equal(r!.has("c2"), false);
  // (the page uses it)
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(__dirname + "/../../web/notebook/notebook.js", "utf8"), /renameTaken\(/);
});

test("the names a fix of a name must not make include each written name as Python reads it (NFKC): a fullwidth parameter is taken (Codex round 2 of #6394)", async () => {
  const mod = await import("../src/notebook-reactive") as any;
  const codes = ["x = 7", "x = 8", "def first(x_2): return x_2\ndef second(ｘ_3): return x\nprint(second(99))"];
  const taken = mod.renameTaken(codes.map((code: string) => ({ code, analysis: analyzeCell(code) })));
  assert.ok(taken.has("x_3"), JSON.stringify([...taken]));
  const cells = codes.map((code, i) => ({ id: "c" + i, code, ...mod.renameFlags(analyzeCell(code), "x") }));
  const r = renameRedefinitions(cells, "x", taken, "python", "_");
  assert.ok(r, "renamed");
  assert.match(r!.get("c2")!, /return x_4\n/);
});

test("the names a fix of a name must not make: a name with any connector punctuation (a fullwidth low line) is scanned whole (coordinator check of #6394)", async () => {
  const mod = await import("../src/notebook-reactive") as any;
  const taken = mod.renameTaken([{ code: "def f(\uff58\uff3f\uff13): return 1\ndef g(x\u203f3): return 2" }]);
  // (Python reads \uff58\uff3f\uff13 as x_3; x\u203f3 is a name of its own)
  assert.ok(taken.has("x_3") && taken.has("x\u203f3"), JSON.stringify([...taken]));
  const codes = ["x = 7", "x = 8", "def first(x_2): return x_2\ndef second(\uff58\uff3f\uff13): return x\nprint(second(99))"];
  const cells = codes.map((code, i) => ({ id: "c" + i, code, ...mod.renameFlags(analyzeCell(code), "x") }));
  const r = renameRedefinitions(cells, "x", mod.renameTaken(codes.map((code) => ({ code, analysis: analyzeCell(code) }))), "python", "_");
  assert.match(r!.get("c2")!, /return x_4\n/);
});

// R cells (opaque until R has a def/use analysis: src/dataflow.ts): running one makes every R cell below it its
// descendant, so a cell below never silently keeps a result from before it.  A toy R interpreter: `name <- value`
// binds name, and a bare `name` shows its value.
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
    analyze: async (code) => analyzeCell(code, "c", { mode: "r", rNames: false }),
    execute: async (id, code) => {
      log.push(id);
      const bind = /^\s*(\w+)\s*<-\s*(\S+)\s*$/.exec(code);
      if (bind) env.set(bind[1], bind[2]);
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

test("R: re-running a cell reruns the cells below it under autorun, and marks them stale otherwise; none keeps an old result", async () => {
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
  // (every R cell below is downstream, in page order, not only the next one)
  const three = rNotebook(["v <- 1", "w <- 2", "v"]);
  three.r.budget = Infinity;
  await three.r.load();
  await three.r.run(["c0"]);
  three.set(0, "v <- 3");
  assert.deepEqual((await three.r.run(["c0"])).ran, ["c0", "c1", "c2"]);
  assert.equal(three.shown.get("c2"), "[1] 3");
  // (running a lower cell doesn't rerun the cells above it)
  assert.deepEqual((await three.r.run(["c1"])).ran, ["c1", "c2"]);
});

test("R: running a cell doesn't run a stale manual cell above it (the cells above aren't its ancestors), nor does a failure above stop it", async () => {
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
  const failing = rNotebook(["undefined_name", "y <- 2", "y"]);
  failing.r.budget = Infinity;
  await failing.r.load();
  const all = await failing.r.run(["c0"]);
  assert.deepEqual(all.ran, ["c0", "c1", "c2"]);
  assert.equal(failing.shown.get("c2"), "[1] 2");
});

test("R: a person's Run all stops at a cell that fails, as Jupyter's does: the cells below it wait, stale, with what they showed; verify()'s recompute doesn't stop", async () => {
  const nb = rNotebook(["y <- 2", "y", "z <- 3", "z"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.runAll();
  assert.equal(nb.shown.get("c1"), "[1] 2");
  // (the first cell now fails: Run all runs it, and nothing after it; a Run of it alone runs the cells below all the same)
  nb.set(0, "undefined_name");
  nb.log.length = 0;
  const all = await nb.r.runAll({ stopAtFailure: true });
  assert.deepEqual(nb.log, ["c0"]);
  assert.deepEqual(all.ran, ["c0"]);
  assert.deepEqual(all.failed, ["c0"]);
  assert.deepEqual([...all.stale].sort(), ["c1", "c2", "c3"]);
  for (const id of ["c1", "c2", "c3"]) assert.deepEqual(nb.states.get(id), { state: "stale", why: "raised" }, id);
  assert.equal(nb.shown.get("c1"), "[1] 2");
  nb.log.length = 0;
  const one = await nb.r.run(["c0"]);
  assert.deepEqual(one.ran, ["c0", "c1", "c2", "c3"]);
  // (and a recompute of every cell (verify()'s, runAll without stopAtFailure) runs them all, past the failure)
  const every = await nb.r.runAll();
  assert.deepEqual(every.ran, ["c0", "c1", "c2", "c3"]);
});

test("R: a cell left stale by the budget keeps the cells below it stale too (they would read its old values), and an R action is never a wave", async () => {
  // (x <- 1; a slow cell y <- 10 (3 s); y.  Under a 2 s budget, rerunning x <- 2 leaves the slow cell stale: y is
  // stale with it, not rerun against the old y and shown as current)
  const nb = rNotebook(["x <- 1", "y <- 10", "y"], [], { ms: { 1: 3000 }, waves: true });
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0", "c1", "c2"]);
  assert.equal(nb.shown.get("c2"), "[1] 10");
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
  const failing = rNotebook(["stop_here", "print_me <- 42", "print_me"], [], { waves: true });
  failing.r.budget = Infinity;
  await failing.r.load();
  assert.deepEqual((await failing.r.run(["c0"])).ran, ["c0", "c1", "c2"]);
  assert.equal(failing.shown.get("c2"), "[1] 42");
  assert.equal(nb.waveCalls() + failing.waveCalls(), 0);
});

test("R: with Auto Never, a non-adjacent runCells selection runs every cell asked for; only automatic reruns wait on a stale R cell", async () => {
  // (Auto Never: runCells([c0, c2]) runs both; c1, between them and not asked for, is left stale)
  const never = rNotebook(["v <- 1", "w <- 2", "v"]);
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

test("R: an agent's edits run at budget 0 (applyEdits) run the edited cells, even with a stale R cell between them", async () => {
  // (the notebook's own budget unlimited; the action's 0)
  const edits = rNotebook(["v <- 1", "w <- 2", "v"]);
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

test("R: a cell below a stale one stays stale through a requested cell between them (runCells, Auto 2 s)", async () => {
  await staleThroughRequested(async (nb) => { nb.r.budget = 2000; return nb.r.run(["c0", "c2"]); });
});

test("R: a cell below a stale one stays stale through a requested cell between them (applyEdits, budget 2000)", async () => {
  await staleThroughRequested((nb) => nb.r.run(["c0", "c2"], { budget: 2000 }));
});

test("R's opaque cells leave Python notebooks as they were: a cell no other reads reruns nothing", async () => {
  const nb = notebook(["a = 1", "b = 2", "print(a)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  assert.deepEqual((await nb.r.run(["c1"])).ran, ["c1"]);
  assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c2"]);
  assert.equal(analyzeCell("a = 1").opaque, undefined);
  assert.equal(analyzeCell("v <- 5", "c", { mode: "r", rNames: false }).opaque, true);
  // (and the flag crosses from the analyzer worker to the page)
  assert.equal(analysisFromWire(analysisToWire(analyzeCell("v <- 5", "c", { mode: "r", rNames: false }))).opaque, true);
  assert.equal(analysisFromWire(analysisToWire(analyzeCell("a = 1"))).opaque, undefined);
});

// ---- plan: what a Run needs run first (the page says it, and asks before a slow one: web/notebook/notebook.js's
// upstreamFirst). The planning rows of web/test-reactive-upstream.mjs, here on the scheduler itself.
test("plan: a cell never run that the cell reads comes first; through a chain, in page order", async () => {
  const nb = notebook(["a = 10", "b = a + 1", "print(b)"]);
  // (nothing run, nothing registered: every cell's text is pending, as on a fresh page)
  assert.deepEqual(await nb.r.plan(["c2"], ["c0", "c1", "c2"]), ["c0", "c1"]);
  assert.deepEqual(await nb.r.plan(["c1"], ["c0", "c1", "c2"]), ["c0"]);
  assert.deepEqual(nb.log, [], "planning runs nothing");
});

test("plan: a never-run cell the cell doesn't need stays as it is", async () => {
  const nb = notebook(["a = 1", "z = 5", "print(a)"]);
  assert.deepEqual(await nb.r.plan(["c2"], ["c0", "c1", "c2"]), ["c0"]);
});

test("plan: a cell that ran and was edited since (its new text pending) comes first", async () => {
  const nb = notebook(["a = 1", "print(a)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  assert.deepEqual(await nb.r.plan(["c1"]), [], "nothing stale, nothing pending: nothing first");
  nb.set(0, "a = 2");
  assert.deepEqual(await nb.r.plan(["c1"], ["c0"]), ["c0"]);
});

test("plan: a cell edited to define another name comes first for that name's reader (its new text, not the old)", async () => {
  const nb = notebook(["a = 1", "print(b)"]);
  nb.r.budget = Infinity;
  await nb.r.load();
  await nb.r.run(["c0"]);
  nb.set(0, "b = 2");
  assert.deepEqual(await nb.r.plan(["c1"], ["c0"]), ["c0"]);
});

test("plan: independent parents come in the page's order, before and after a move", async () => {
  const nb = notebook(["x = 2", "y = 4", "print(x + y)"]);
  assert.deepEqual(await nb.r.plan(["c2"], ["c0", "c1", "c2"]), ["c0", "c1"]);
  nb.move(1, 0); // y = 4, x = 2, print(x + y)
  assert.deepEqual(await nb.r.plan(["c2"], ["c0", "c1", "c2"]), ["c1", "c0"]);
});

test("plan: a stale ancestor comes first; the cell itself never does", async () => {
  const nb = notebook(["a = 1", "b = a + 1", "c = b + 1"]);
  nb.r.budget = 0;
  await nb.r.load();
  await nb.r.run(["c0"]);
  assert.deepEqual(await nb.r.plan(["c2"]), ["c1"]);
  assert.deepEqual(await nb.r.plan(["c2"], ["c2"]), ["c1"], "the cell run isn't its own need, pending or not");
});

test("run's first: the cells that run before the one asked for, as many as do", async () => {
  // (what reads a file, or an object changed in place, needs more than the names it reads say)
  for (const [codes, asked, want] of [
    [["a = 10", "z = 5", "b = a + 1", "print(b)"], "c3", ["c0", "c2"]],
    [["d = 1 # w:F", "e = 2 # r:F", "print(e)"], "c2", ["c0", "c1"]],
    [["x = []", "x.append(1)", "y = 3", "print(x)"], "c3", ["c0", "c1"]],
    [["x = []", "x.append(1)", "x.append(2)"], "c1", ["c0"]],
    [["q = 1"], "c0", []],
  ] as [string[], string, string[]][]) {
    const nb = notebook(codes, [], false, true);
    nb.r.budget = Infinity;
    await nb.r.load();
    await nb.r.run(codes.map((_, i) => `c${i}`));
    nb.r.restarted();
    nb.log.length = 0;
    const told: string[][] = [];
    await nb.r.run([asked], { first: (ids) => told.push(ids) });
    const ran = nb.log.filter((x) => /^c\d$/.test(x));
    assert.deepEqual(told, [want], codes.join(" | "));
    assert.deepEqual(ran.slice(0, ran.indexOf(asked)), want, "…and those are the ones that ran");
  }
});

test("run's first: a run that asks nothing of it isn't told of an earlier one's", async () => {
  const nb = notebook(["a = 1", "print(a)"]);
  const told: string[][] = [];
  await nb.r.run(["c1"], { pending: ["c0"], first: (ids) => told.push(ids) });
  await nb.r.run(["c0"]);
  assert.deepEqual(told, [["c0"]]);
});

test("plan: a name defined only below the cell isn't run first (a run from the top hasn't reached it)", async () => {
  const nb = notebook(["print(a)", "a = 1"]);
  assert.deepEqual(await nb.r.plan(["c0"], ["c0", "c1"]), []);
});

test("plan: each name resolves to its nearest definition above; a cell that doesn't parse is left out", async () => {
  const nb = notebook(["a = 1", "a = 2", "print(a)"]);
  assert.deepEqual(await nb.r.plan(["c2"], ["c0", "c1", "c2"]), ["c1"]);
  const bad = notebook(["a = (", "print(a)"]);
  assert.deepEqual(await bad.r.plan(["c1"], ["c0", "c1"]), []);
});

// otherwise(): which outputs would be others were the cells as given.  Checked against running both: small programs of
// numbers and lists, run in page order, and every cell whose output differs must be named.
type Item = { id: string; code: string };
async function otherwise(now: Item[], then: Item[], shows = (code: string, _id: string) => /^(sum\(|\d)/.test(code), sage = false) {
  const r: Reactive = new Reactive({
    cells: () => now,
    analyze: async (code) => {
      if (/broken/.test(code)) return { error: { kind: "analyzer", message: "no answer" } };
      try { return analyzeCell(code, "c", sage ? { mode: "sage" } : {}); } catch (e: any) { return { error: { kind: "syntax", message: e.message } }; }
    },
    execute: async (id, code) => {
      const io = (re: RegExp) => [...code.matchAll(re)].map((m) => "/home/" + m[1]);
      return { ok: true, ms: 1, shown: shows(code, id), files: { reads: io(/open\('(\w+)'\)/g), writes: io(/open\('(\w+)', 'w'\)/g) } };
    },
    forget: async () => {},
    status() {},
    rename: async ({ name, cells, taken }) => { const m = renameRedefinitions(cells, name, new Set(taken), "python", SCOPE_SEP); return m ? [...m] : null; },
  });
  await r.run(now.map((c) => c.id));
  const before = r.graph.version;
  const got = await r.otherwise(now, then);
  assert.equal(r.graph.version, before, "the page's own graph is left as it was");
  return got;
}
const items = (o: Record<string, string>, order: string) => order.split(" ").map((id) => ({ id, code: o[id] }));

test("otherwise: what would read from other cells", async () => {
  const of = async (o: Record<string, string>, a: string, b: string, edit: Record<string, string> = {}) => [...await otherwise(items(o, a), items({ ...o, ...edit }, b))].join(" ");
  const v = { a: "v = [1]", u: "v.append(2)", b: "v = [3]", p: "print(v)", y: "y = sum(v)", q: "print(y)", n: "v.append(4)" };
  assert.equal(await of(v, "a u b p y q", "a b u p y q"), "u p y q");
  assert.equal(await of(v, "a b p", "a n b p"), "");
  assert.equal(await of(v, "a b p", "a b n p"), "p");
  const o = { a: "1 + 1", b: "3 + 4", r: "print(_)", s: "print(__)" };
  assert.equal(await of(o, "a b r", "b a r"), "r");
  assert.equal(await of(o, "a b r s", "b a r s"), "r s");
  assert.equal(await of(o, "a b r", "a b r", { a: "2 + 2" }), "a");
  assert.equal(await of(o, "a b r", "a b r", { b: "z = 1" }), "b r");
  assert.equal(await of({ a: "1 + 1", b: "print(1)", s: "print(__)" }, "a b s", "a b s", { b: "3 + 4" }), "b s");
  const x = { a: "x = 1", b: "x = 5", c: "x += 1", r: "print(x)", m: "import math", k: "import math", t: "print(math.pi)", z: "z = 0" };
  assert.equal(await of(x, "a b c r", "b a c r"), "c r");
  assert.equal(await of(x, "a r", "a r b"), "");
  assert.equal(await of(x, "a b r z", "z a b r"), "");
  assert.equal(await of(x, "m t", "k m t"), "");
  // (a new item that may show a value: `__` may be from any of three)
  const n = { a: "1 + 1", b: "2 + 2", c: "3 + 3", p: "print(9)", s: "print(__)" };
  assert.equal(await of(n, "a b c s", "a b p s"), "s");
  // (an item that changes may show a value, or none, now)
  const d = { a: "d = {}", e: "d = {'k': 5}", b: "10 + 10", g: "d.get('k')", c: "1 + 1", r: "print(_)", s: "print(__)" };
  const got = (a: string, b: string, shows: RegExp) => otherwise(items(d, a), items({ ...d, a: d.e, e: d.a }, b), (code) => shows.test(code));
  assert.deepEqual([...await got("a b g r", "a b g r", /^\d/)], ["a", "g", "r"]);
  assert.deepEqual([...await got("e b c g s", "e b c g s", /^\d|get/)], ["e", "g", "s"]);
  // (a file a new or an edited item may write)
  const f = { w: "open('f', 'w').write('one');", p: "print(open('f').read())", n: "open('f', 'w').write('two');", q: "print(len(open('f').read()))", z: "z = 1" };
  assert.equal(await of(f, "w p z", "w p z n"), "p");
  assert.equal(await of(f, "w p z", "w p z", { z: f.n }), "p z");
  assert.equal(await of(f, "w p z", "w p q z"), "");
  // (several var() cells: a reader has the name from the nearest above)
  const sv = { a: "var('x')", p: "print(x^2)", b: "var('x y')", c: "f(x) = x^2", z: "z = 0" };
  for (const then of ["a p b", "a p c", "a p z"]) assert.deepEqual([...await otherwise(items(sv, "a p"), items(sv, then), () => false, true)], [], then);
  assert.deepEqual([...await otherwise(items(sv, "a p"), items(sv, "a b p"), () => false, true)], ["p"]);
  await assert.rejects(of({ a: "x = 1", p: "print(x)", b: "x = 7 # broken" }, "a p", "a b p"));
  const w = { a: "x = 1; w = 1", b: "x = 2; v = 2", r: "print(x, w, v)" };
  assert.equal(await of(w, "a b r", "b a r"), "r");
});

test("otherwise: no output that running would change is left out", async () => {
  let seed = +(process.env.SB_FUZZ_SEED ?? 7);
  const rnd = (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  // (runs a page anew with the scheduler itself, its cells' code on numbers; null: a cell had an error or raised)
  const run = async (cells: Item[]): Promise<{ out: Map<string, string>; showed: Set<string> } | null> => {
    const showed = new Set<string>(), vars = new Map<string, number[]>(), out = new Map<string, string>(), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
    const r: Reactive = new Reactive({
      cells: () => cells,
      analyze: async (code) => analyzeCell(code),
      execute: async (id, code) => {
        const N = "([xyz](?:\u02b9\\d+)?)", at = (re: string) => new RegExp(`^${re}$`).exec(code);
        const get = (n: string) => { if (!vars.has(n)) throw new RangeError(n); return vars.get(n)!; };
        let m, o = "", shown = false;
        try {
          if ((m = at(`${N} = \\[(\\d+)\\]`))) vars.set(m[1], [+m[2]]);
          else if ((m = at(`${N}\\.append\\((\\d+)\\)`))) get(m[1]).push(+m[2]);
          else if ((m = at(`${N} = ${N} \\+ \\[(\\d+)\\]`))) vars.set(m[1], [...get(m[2]), +m[3]]);
          else if ((m = at(`${N} = \\[sum\\(${N}\\)\\]`))) vars.set(m[1], [sum(get(m[2]))]);
          else if ((m = at(`print\\(${N}, ${N}\\)`))) o = JSON.stringify([get(m[1]), get(m[2])]);
          else if ((m = at("print\\((_+)\\)"))) o = out.get(new RegExp(`(?:^| )${m[1]}=(c\\d+)`).exec(r.graph.outputProviders().get(id) ?? "")?.[1] ?? "") ?? "none";
          else if ((m = at(`even\\(${N}\\)`))) { const n = sum(get(m[1])); if ((shown = n % 2 === 0)) o = String(n); }
          else if ((m = at(`sum\\(${N}\\)`))) { o = String(sum(get(m[1]))); shown = true; }
          else throw new Error(code);
        } catch (e) { if (e instanceof RangeError) return { ok: false, ms: 1 }; throw e; }
        out.set(id, o);
        if (shown) showed.add(id);
        return { ok: true, ms: 1, shown };
      },
      forget: async (names) => { for (const n of names) vars.delete(n); },
      status() {},
      rename: async ({ name, cells, taken }) => { const m = renameRedefinitions(cells, name, new Set(taken), "python", SCOPE_SEP); return m ? [...m] : null; },
    });
    await r.runAll();
    return r.errors.size || [...r.outcome.values()].some((x) => x !== "ok") ? null : { out, showed };
  };
  const name = () => "xyz"[rnd(3)];
  const code = () => [() => `${name()} = [${rnd(90)}]`, () => `${name()}.append(${rnd(90)})`, () => ((n) => `${n} = ${n} + [${rnd(90)}]`)(name()), () => { const a = name(), b = name(); return a === b ? `${a} = [1]` : `${a} = [sum(${b})]`; }, () => `print(${name()}, ${name()})`, () => `print(${"_".repeat(1 + rnd(2))})`, () => `sum(${name()})`, () => `even(${name()})`][rnd(8)]();
  let compared = 0, moved = 0, named = 0, all = 0;
  const rounds = +(process.env.SB_FUZZ_ROUNDS ?? 250);
  for (let k = 0; k < rounds; k++) {
    let id = 0;
    const now: Item[] = ["x", "y", "z"].map((n) => ({ id: `c${id++}`, code: `${n} = [${rnd(90)}]` }));
    for (let i = 3 + rnd(7); i > 0; i--) now.splice(3 + rnd(now.length - 2), 0, { id: `c${id++}`, code: code() });
    const then = now.map((c) => ({ ...c }));
    for (let i = 1 + rnd(2); i > 0; i--) {
      const at = rnd(then.length), what = rnd(4);
      if (what === 0) then[at].code = code();
      else if (what === 1) then.splice(at, 1);
      else if (what === 2) then.splice(at, 0, { id: `c${id++}`, code: code() });
      else then.splice(rnd(then.length), 0, ...then.splice(at, 1));
    }
    const a = await run(now), b = await run(then);
    if (!a || !b) continue;
    compared++;
    const got = await otherwise(now, then, (_code, id) => a.showed.has(id));
    all += now.length;
    named += got.size;
    for (const [c, o] of a.out) if (b.out.has(c) && b.out.get(c) !== o) {
      moved++;
      assert.ok(got.has(c), `${c} (${o} -> ${b.out.get(c)}) of ${JSON.stringify(now)} -> ${JSON.stringify(then)}: ${[...got]}`);
    }
  }
  assert.ok(compared > rounds / 5 && moved > compared / 4 && named < all / 2, `${compared} compared, ${moved} outputs moved, ${named} of ${all} named`);
});

test("Run stale, waited: a stale cell another program rewrote isn't run, nor its stale reader; the rest are", async () => {
  // never run: every cell is stale
  const nb = await shared(["a = 1", "b = a", "c = 1", "print(c)"]);
  assert.deepEqual([...nb.r.stale].sort(), ["c0", "c1", "c2", "c3"]);
  let p = nb.r.run([...nb.r.stale], { stale: true });
  nb.write(0, "a = 666");
  let rep = await p;
  assert.deepEqual([rep.ran, rep.notRun?.sort(), rep.stale.sort()], [["c2", "c3"], ["c0", "c1"], ["c0", "c1"]]);
  assert.deepEqual((await nb.r.run([...nb.r.stale], { stale: true })).ran, ["c0", "c1"]);
  assert.equal(nb.r.submitted("c0"), "a = 666");
  // stale through the budget: ran before, then what they need changed
  const old = await shared(["s = 0", "a = s", "b = a", "c = s", "print(c)"]);
  await old.r.runAll();
  old.write(0, "s = 1", false);
  await old.r.run(["c0"], { budget: 0 });
  assert.deepEqual([...old.r.stale].sort(), ["c1", "c2", "c3", "c4"]);
  p = old.r.run([...old.r.stale], { stale: true });
  old.write(1, "a = s + 666");
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun?.sort(), rep.stale.sort(), old.r.submitted("c1")], [["c3", "c4"], ["c1", "c2"], ["c1", "c2"], "a = s"]);
  assert.deepEqual((await old.r.run([...old.r.stale], { stale: true })).ran, ["c1", "c2"]);
});

test("Run stale leaves cells that never ran: submitted as they are now, not run, nor what needs one, which says so", async () => {
  for (const stale of [true, false]) {
    // (each stale: a saved notebook opened)
    let nb = await shared(["a = 1", "print(a)", "print(3)"]);
    let rep = await nb.r.run(["c0", "c1", "c2"], { budget: Infinity, stale, leave: ["c0"] });
    assert.deepEqual([rep.ran, [...nb.r.stale].sort()], [["c2"], ["c0", "c1"]]);
    assert.match(nb.note("c1")!, /^not run: cell 1, which it needs, never ran$/);
    assert.equal(nb.note("c0"), undefined);
    // (run by the person then: what needs it too)
    assert.deepEqual((await nb.r.run(["c0"])).ran, ["c0", "c1"]);
    // a descendant that never ran isn't brought in
    nb = await shared(["a = 1", "print(a)"]);
    assert.deepEqual((await nb.r.run(["c0", "c1"], { budget: Infinity, stale, leave: ["c1"] })).ran, ["c0"]);
    // erased since it ran: its old text isn't run, and its name is gone
    nb = await shared(["a = 1", "print(a)"]);
    await nb.r.runAll();
    nb.write(0, "", false);
    nb.r.restarted();
    nb.globals.clear();
    rep = await nb.r.run(["c0", "c1"], { budget: Infinity, stale, leave: ["c0"] });
    assert.deepEqual([rep.ran, rep.failed, nb.globals.has("a"), nb.r.submitted("c0")], [["c1"], ["c1"], false, ""]);
    // typed and never submitted (`pending`): what needs it says so too
    nb = await shared(["print(a)"]);
    nb.r.host.cells().unshift({ id: "new", code: "a = 2" });
    rep = await nb.r.run(["c0"], { budget: Infinity, stale, pending: ["new"], leave: ["new"] });
    assert.deepEqual([rep.ran, nb.r.submitted("new")], [[], "a = 2"]);
    assert.match(nb.note("c0")!, /^not run: cell 1, which it needs, never ran$/);
    assert.deepEqual((await nb.r.run(["c0"])).ran, ["new", "c0"]);
  }
});

test("Run stale and a cell typed since that never ran and changes an object in place: what reads the object waits for it, as in the notebook opened again", async () => {
  for (const change of ["a.append(3)", "a[0] = 5", "a.x.append(3)", "del a[0]", "b = [4]\na.append(b)"]) for (const at of [1, 2]) {
    const nb = await shared(["a = [1]", "print(sum(a))"]);
    await nb.r.runAll();
    nb.r.restarted();
    nb.globals.clear();
    nb.write(0, "a = [2]", false);
    nb.insert(at, { id: "new", code: change });
    const rep = await nb.r.run(["c0", "c1"], { budget: Infinity, stale: true, pending: ["new"], leave: ["new"] });
    const again = await shared(["a = [2]", ...(at === 1 ? [change, "print(sum(a))"] : ["print(sum(a))", change])]), reader = at === 1 ? "c2" : "c1";
    const rep2 = await again.r.run(["c0", "c1", "c2"], { budget: Infinity, stale: true, leave: [at === 1 ? "c1" : "c2"] });
    assert.deepEqual([rep.ran, rep2.ran, nb.r.stale.has("c1"), again.r.stale.has(reader)], [["c0"], ["c0"], true, true], change);
    assert.equal(nb.note("c1"), `not run: cell ${at + 1}, which it needs, never ran`);
    assert.equal(again.note(reader), nb.note("c1"));
    // (run by the person then: what reads it too)
    assert.deepEqual((await nb.r.run(["new"])).ran.slice(-1), ["c1"], change);
  }
  // one that only reads it, or changes another object, holds nothing up, and isn't submitted
  for (const code of ["c = a", "z.append(3)"]) {
    const nb = await shared(["a = [1]", "print(sum(a))"]);
    nb.insert(1, { id: "new", code });
    assert.deepEqual([(await nb.r.run(["c0", "c1"], { budget: Infinity, stale: true, pending: ["new"], leave: ["new"] })).ran, nb.r.submitted("new")], [["c0", "c1"], undefined], code);
  }
});

test("a cell that would run because the Run brings along what it needs: not run with a text another program wrote meanwhile", async () => {
  // (c1 is pressed; c0, never run, runs before it, and so c2 and c3 after it)
  const make = () => shared(["x = 1", "print(x)", "y = x + 1", "print(y)", "print(x, 0)"]);
  const nb = await make();
  const p = nb.r.run(["c1"]);
  nb.write(2, "y = x + 20");
  const rep = await p;
  assert.deepEqual([rep.ran.sort(), rep.notRun?.sort(), rep.stale.sort()], [["c0", "c1", "c4"], ["c2", "c3"], ["c2", "c3"]]);
  assert.match(nb.note("c2")!, /changed in the file after you pressed Run/);
  assert.match(nb.note("c3")!, /a cell it needs changed/);
  // (pressed with that text shown: it runs)
  assert.deepEqual((await nb.r.run(["c3"])).ran, ["c2", "c3"]);
  assert.equal(nb.r.submitted("c2"), "y = x + 20");
  // (nothing changed: all of them)
  assert.deepEqual((await (await make()).r.run(["c1"])).ran.sort(), ["c0", "c1", "c2", "c3", "c4"]);
});

test("a cell another program wrote while a Run waited isn't run with its older text, whichever way the Run comes to it", async () => {
  // (typed, not run: as it was run it needs the cell that's pressed)
  const typed = await shared(["b = 1", "a = b + 1", "print(a)"]);
  await typed.r.runAll();
  typed.write(1, "a = 5", false);
  let p = typed.r.run(["c0"]);
  typed.write(1, "a = b + 20");
  let rep = await p;
  assert.deepEqual([rep.ran, rep.notRun?.sort(), typed.r.submitted("c1")], [["c0"], ["c1", "c2"], "a = b + 1"]);
  assert.match(typed.note("c1")!, /changed in the file after you pressed Run/);
  assert.deepEqual((await typed.r.run(["c2"])).ran, ["c1", "c2"]);
  assert.equal(typed.r.submitted("c1"), "a = b + 20");
  // (what's typed meanwhile in a cell the pressed one needs gives another one what it reads)
  const reads = await shared(["a = 0", "z = 1", "print(a)", "y = a"]);
  await reads.r.runAll();
  reads.write(0, "print(z)", false);
  await reads.r.run(["c0"]);
  p = reads.r.run(["c3"], { pending: ["c0"] });
  reads.write(2, "print(a, 666)");
  reads.write(0, "a = 2", false);
  rep = await p;
  assert.deepEqual([rep.ran, rep.notRun, reads.r.submitted("c2")], [["c0", "c3"], ["c2"], "print(a)"]);
  // (one object changed in more than one cell: none of them without the one that was written)
  const one = await shared(["l = []", "l.append(1)", "l.append(2)", "n = 1", "print(n)"]);
  await one.r.runAll();
  p = one.r.run(["c0"]);
  one.write(2, "l.append(666)");
  rep = await p;
  assert.ok(!rep.ran.includes("c2") && one.r.submitted("c2") === "l.append(2)", JSON.stringify(rep));
});

test("a file changed outside: its readers rerun, but not one whose rerun writes that file again", async () => {
  const start = async (...codes: string[]) => { const nb = notebook(codes, [], false, true); nb.r.budget = Infinity; await nb.r.load(); await nb.r.runAll(); nb.log.length = 0; return nb; };
  // a reader, and what is below it
  const plain = await start("a = 1 # r:F", "b = a", "c = 2");
  assert.deepEqual((await plain.r.filesChanged(["F"])).ran, ["c0", "c1"]);
  // one that writes it too: it waits, with what is below it; another file's readers rerun
  const self = await start("c = 2 # r:E", "d = c", "a = 1 # r:F # w:F", "b = a");
  const rep = await self.r.filesChanged(["E", "F"]);
  assert.deepEqual([rep.ran, rep.stale.sort()], [["c0", "c1"], ["c2", "c3"]]);
  assert.deepEqual([self.states.get("c2"), self.states.get("c3")].map((s) => s?.state), ["stale", "stale"]);
  assert.deepEqual((await self.r.run(["c2"])).ran.slice(0, 2), ["c2", "c3"]);
  // …through a cell below it, by a name or by another file; another file's change is no such thing
  for (const codes of [["a = 1 # r:F", "b = a # w:F"], ["a = 1 # r:F # w:G", "b = 2 # r:G # w:F"]]) {
    const nb = await start(...codes);
    const f = await nb.r.filesChanged(["F"]);
    assert.deepEqual([f.ran, f.stale.sort()], [[], ["c0", "c1"]], codes.join(" / "));
  }
  const other = await start("a = 1 # r:E # w:F", "b = 2 # r:F");
  assert.deepEqual((await other.r.filesChanged(["E"])).ran, ["c0", "c1"]);
});

test("a cell that waits for the person because of its own file: only what would really go round waits, and it goes on waiting", async () => {
  const start = async (codes: string[], manual: number[] = []) => { const nb = notebook(codes, manual, false, true); nb.r.budget = Infinity; await nb.r.load(); await nb.r.runAll(); for (const m of manual) await nb.r.run([`c${m}`]); nb.log.length = 0; return nb; };
  const at = (nb: Awaited<ReturnType<typeof start>>) => [...nb.states].filter(([, s]) => s.state === "stale").map(([id]) => id).sort();
  // (another file's change doesn't run it either, till the person has)
  const two = await start(["a = 1 # r:E # r:F # w:F"]);
  assert.deepEqual((await two.r.filesChanged(["F"])).ran, []);
  assert.deepEqual([(await two.r.filesChanged(["E"])).ran, at(two)], [[], ["c0"]]);
  await two.r.run(["c0"]);
  assert.deepEqual([(await two.r.filesChanged(["E"])).ran, at(two)], [["c0"], []]);
  // (files changed together: the one it writes isn't one it reads)
  const both = await start(["a = 1 # r:E", "print(a)", "b = a # w:F"]);
  assert.deepEqual((await both.r.filesChanged(["E", "F"])).ran, ["c0", "c1", "c2"]);
  // (a writer that runs only by hand, or takes longer than the budget, writes nothing by itself: the reader reruns)
  const hand = await start(["a = 1 # r:F", "b = a # w:F", "print(a)"], [1]);
  assert.deepEqual([(await hand.r.filesChanged(["F"])).ran, at(hand)], [["c0", "c2"], ["c1"]]);
  const slow = await start(["a = 1 # r:F", "b = a # w:F # 500 ms", "print(a)"]);
  slow.r.budget = 100;
  assert.deepEqual([(await slow.r.filesChanged(["F"])).ran, at(slow)], [["c0", "c2"], ["c1"]]);
  // (through a list changed in place: its definer reruns with the cell that adds to it, and writes the file again)
  const list = await start(["v = []; step = 1 # w:E", "v.append(1) # r:E", "n = step # r:F # w:F"]);
  assert.deepEqual([(await list.r.filesChanged(["E", "F"])).ran, at(list)], [[], ["c1", "c2"]]);
});

test("one notebook open twice: what one's run writes doesn't rerun the other for ever", async () => {
  for (const codes of [["a = 1 # r:F # w:F"], ["a = 1 # r:F # w:G", "b = 2 # r:G # w:F"], ["a = 1 # r:F", "b = a # w:F", "c = 3 # r:F"],
    ["v = []; step = 1 # w:E", "v.append(1) # r:E", "n = step # r:F # w:F"], ["a = 1 # r:E # w:F", "b = 2 # r:F # w:E"], ["a = 1 # r:E # r:F # w:F", "b = 1 # w:E"]]) {
    const two = [0, 1].map(() => notebook(codes, [], false, true));
    for (const nb of two) { nb.r.budget = Infinity; await nb.r.load(); await nb.r.runAll(); nb.log.length = 0; }
    // (each is told of the files the other's runs wrote, as the page tells it, till nothing runs any more)
    let ran = (await two[0].r.run(["c0"])).ran, hops = 0;
    for (let i = 1; ran.length && hops < 20; i = 1 - i, hops++) {
      const wrote = [...new Set(ran.flatMap((id) => [...codes[+id.slice(1)].matchAll(/# w:(\w+)/g)].map((m) => m[1])))];
      ran = wrote.length ? (await two[i].r.filesChanged(wrote)).ran : [];
    }
    assert.ok(hops <= 2, `${codes.join(" / ")}: ${hops} rounds`);
  }
});

test("random notebooks open twice, told of each other's files: every exchange ends", async () => {
  let seed = 11;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % 9973 % n;
  for (let t = 0; t < 400; t++) {
    const codes = Array.from({ length: 2 + rnd(5) }, (_, i) => {
      const from = i && rnd(2) ? ` + v${rnd(i)}` : "", list = i && rnd(5) === 0 ? `v0.append(v${i}); ` : "";
      const io = Array.from({ length: rnd(3) }, () => ` # ${"rw"[rnd(2)]}:${"EFG"[rnd(3)]}`).join("");
      return `v${i} = ${i === 0 ? "[]" : `1${from}`}${list ? `; ${list.slice(0, -2)}` : ""}${io}`;
    });
    const manual = rnd(3) ? [] : [rnd(codes.length)];
    const two = [0, 1].map(() => notebook(codes, manual, false, true));
    for (const nb of two) { nb.r.budget = Infinity; await nb.r.load(); await nb.r.runAll(); for (const m of manual) await nb.r.run([`c${m}`]); }
    let ran = (await two[0].r.run([`c${rnd(codes.length)}`])).ran, hops = 0;
    for (let i = 1; ran.length && hops < 40; i = 1 - i, hops++) {
      const wrote = [...new Set(ran.flatMap((id) => [...codes[+id.slice(1)].matchAll(/# w:(\w+)/g)].map((m) => m[1])))];
      ran = wrote.length ? (await two[i].r.filesChanged(wrote)).ran : [];
    }
    assert.ok(hops < 40, `${JSON.stringify(codes)} by hand ${manual}`);
  }
});
