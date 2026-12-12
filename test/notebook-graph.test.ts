import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NotebookGraph } from "../src/notebook-graph";
import { analyzeCell } from "../src/dataflow";

// src/notebook-graph.ts against marimo's own graph: test/notebook-graph-oracle.json
// (test/marimo_graph_oracle.py) has random notebooks and marimo's example
// notebooks, with marimo's parents, errors and run orders.

const oracle: {
  marimo: string;
  cases: { cells: string[]; parents: Record<string, string[]>; errors: Record<string, string[]>; order: string[]; runs: Record<string, string[]> }[];
} = JSON.parse(readFileSync(process.env.GRAPH_ORACLE ?? __dirname + "/../../test/notebook-graph-oracle.json", "utf8"));

const build = (cells: string[], strict: boolean) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { strict, analyze: (code, id) => analyzeCell(code, id, { strict }) });

function errorKinds(g: NotebookGraph): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [id, es] of g.errors) out[id] = [...new Set(es.map((e) => (e.kind === "multiple-definition" ? "multiple:" + e.name : e.kind)))].sort();
  return out;
}

// marimo records one cycle per edge closing one, so it can miss cells that
// are on a cycle (src/notebook-graph.ts).  Ours: every cell of a strongly
// connected component.  So compare cycle errors as: marimo's cells are among
// ours, and each component we report has a cell marimo reports.
function reconcileCycles(g: NotebookGraph, want: Record<string, string[]>): Record<string, string[]> {
  const marimo = new Set(Object.keys(want).filter((id) => want[id].includes("cycle")));
  const out: Record<string, string[]> = {};
  for (const [id, kinds] of Object.entries(errorKinds(g))) {
    const scc = (g.errors.get(id)!.find((e) => e.kind === "cycle") as { cells: string[] } | undefined)?.cells;
    const keep = kinds.filter((k) => k !== "cycle" || marimo.has(id) || !scc!.some((x) => marimo.has(x)));
    if (keep.length) out[id] = keep;
  }
  return out;
}

test(`the graph agrees with marimo ${oracle.marimo} (strict)`, () => {
  const wrong: string[] = [];
  let extra = 0;
  for (const c of oracle.cases) {
    const g = build(c.cells, true);
    const errors = reconcileCycles(g, c.errors);
    if (JSON.stringify(errors) !== JSON.stringify(errorKinds(g))) extra++;
    const got = {
      parents: Object.fromEntries(g.ids.map((id) => [id, [...g.parents(id)].sort()])),
      errors,
      order: g.order(g.ids),
      runs: Object.fromEntries(g.ids.map((id) => [id, g.order(g.closure([id]))])),
    };
    const want = { parents: c.parents, errors: c.errors, order: c.order, runs: c.runs };
    try {
      assert.deepEqual(got, want);
    } catch {
      const diff = Object.keys(want).filter((k) => JSON.stringify((got as any)[k]) !== JSON.stringify((want as any)[k]));
      wrong.push(`${JSON.stringify(c.cells).slice(0, 400)}\n  ${diff.map((k) => `${k}: marimo ${JSON.stringify((want as any)[k])} ours ${JSON.stringify((got as any)[k])}`).join("\n  ")}`);
    }
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${oracle.cases.length} differ:\n${wrong.slice(0, 8).join("\n")}`);
  // (in 70 of the 3,198 notebooks, marimo misses cells on a cycle)
  assert.ok(extra < oracle.cases.length / 20, `${extra} notebooks with cycle cells marimo misses`);
});

test("#1477: several cells may define a name no cell reads", () => {
  const g = build(["for i in range(3):\n    pass", "for i in range(5):\n    pass", "fig = 1", "fig = 2"], false);
  assert.equal(g.errors.size, 0);
  assert.deepEqual(g.definers.get("i"), ["c0", "c1"]);
  // ... until a cell reads it
  const h = build(["for i in range(3):\n    pass", "for i in range(5):\n    pass", "print(i)"], false);
  assert.deepEqual([...h.errors.keys()].sort(), ["c0", "c1", "c2"]);
  assert.deepEqual(h.errors.get("c2"), [{ kind: "multiple-definition", name: "i", cells: ["c0", "c1"], reading: true }]);
  assert.deepEqual(h.errors.get("c0"), [{ kind: "multiple-definition", name: "i", cells: ["c1"] }]);
  // `df = clean(df)` reads df: still an error
  const k = build(["df = 1", "df = df + 1"], false);
  assert.deepEqual([...k.errors.keys()].sort(), ["c0", "c1"]);
});

test("cycles, import *, syntax errors", () => {
  const g = build(["a = b", "b = c", "c = a", "d = a", "from m import *", "x = ("], false);
  assert.deepEqual(g.errors.get("c0"), [{ kind: "cycle", cells: ["c0", "c1", "c2"] }]);
  assert.equal(g.errors.has("c3"), false);
  assert.equal(g.errors.get("c4")![0].kind, "import-star");
  assert.equal(g.errors.get("c5")![0].kind, "syntax");
  // a definition below its use runs first
  const h = build(["print(y)", "y = 1"], false);
  assert.deepEqual(h.order(h.ids), ["c1", "c0"]);
});

test("updaters: cells mutating another cell's object run between its definer and readers", () => {
  const g = build(["print(v)", "v = [1]", "v.append(2)", "v[0] = 5", "z = len(v)"], false);
  assert.deepEqual(g.updatersOf.get("v"), ["c2", "c3"]);
  assert.deepEqual(g.order(g.ids), ["c1", "c2", "c3", "c0", "c4"]);
  assert.equal(g.errors.size, 0);
  // strict (marimo): no such edges
  const h = build(["print(v)", "v = [1]", "v.append(2)"], true);
  assert.deepEqual(h.order(h.ids), ["c1", "c0", "c2"]);
});

test("the same import in several cells is not a multiple definition", () => {
  const g = build(["import numpy as np", "import numpy as np\nx = np.zeros(3)", "print(np.pi)"], false);
  assert.equal(g.errors.size, 0);
  const h = build(["import numpy as np", "import math as np", "print(np.pi)"], false);
  assert.deepEqual([...h.errors.keys()].sort(), ["c0", "c1", "c2"]);
  const k = build(["from math import pi", "from math import pi\npi = 3", "print(pi)"], false);
  assert.deepEqual([...k.errors.keys()].sort(), ["c0", "c1", "c2"]);
});

test("output names: a cell reading _, __, ___ runs after the 1st, 2nd, 3rd nearest cell above that showed a value", () => {
  const g = build(["10", "x = 1", "20", "_", "(_, __, ___)", "30", "_N = 1\n_N"], false);
  // (no run yet: nothing showed a value, so no edges)
  assert.deepEqual([...g.parents("c3")], []);
  g.setShown(["c0", "c2", "c3"]);
  // c3 reads _: c2 (c1 showed nothing)
  assert.deepEqual([...g.parents("c3")], ["c2"]);
  // c4 reads all three: c3, c2, c0
  assert.deepEqual([...g.parents("c4")].sort(), ["c0", "c2", "c3"]);
  // c6 binds nothing of the three (its _N is its own): no edge; c5 reads none
  assert.deepEqual([...g.parents("c6")], []);
  assert.deepEqual([...g.parents("c5")], []);
  // the facts change: c1 shows, c2 doesn't; c3's _ is c1 now, and c4's ___ has none above
  g.setShown(["c0", "c1", "c3"]);
  assert.deepEqual([...g.parents("c3")], ["c1"]);
  assert.deepEqual([...g.parents("c4")].sort(), ["c0", "c1", "c3"]);
  // (a reader's output parents are only cells above it, so they never close a cycle)
  const h = build(["1", "y = _", "y"], false);
  h.setShown(["c0", "c2"]);
  assert.deepEqual([...h.parents("c1")], ["c0"]);
  assert.deepEqual(h.order(h.ids), ["c0", "c1", "c2"]);
  // (setShown with the same facts doesn't rebuild: the version is kept)
  const v = h.version;
  h.setShown(new Set(["c2", "c0"]));
  assert.equal(h.version, v);
});


// (the graph's state as these rows compare it: parents, children, output providers and error kinds)
const graphState = (g: NotebookGraph) => JSON.stringify({
  parents: g.ids.map((id) => [id, [...g.parents(id)].sort()]),
  children: g.ids.map((id) => [id, [...g.children(id)].sort()]),
  providers: [...g.outputProviders()].sort(),
  errors: [...g.errors].map(([id, es]) => [id, es.map((e) => e.kind)]),
});
// (a fresh graph with the same cells and shown cells, built in full: the reference)
const fullBuild = (cells: string[], shown: string[]) => {
  const ref = build(cells, false);
  ref.setShown(shown);
  ref.set(cells.map((code, i) => ({ id: `c${i}`, code })));
  return ref;
};
// (each reader's source per output name, from outputProviders()'s "_=c0 ___=c2")
const sources = (g: NotebookGraph) => new Map([...g.outputProviders()].map(([c, f]) => [c, Object.fromEntries(f.split(" ").filter(Boolean).map((x) => x.split("=")))] as const));

test("output names: after any sequence of setShown calls, the graph is the one a full build gives for the last (its edges, providers and error kinds); a change no reader sees keeps the version; every name is seen acquired, lost and moved", () => {
  // (xorshift32, seeded: the same cases every run)
  let x = 1473;
  const rnd = (n: number) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  const kinds = ["10", "20", "30", "_", "__ + 1", "(_, __, ___)", "x = 1", "y = x + _", "print(1)", "___", "z = y", "del x", "__"];
  const seen: Record<string, { acquired: number; lost: number; moved: number }> = { _: { acquired: 0, lost: 0, moved: 0 }, __: { acquired: 0, lost: 0, moved: 0 }, ___: { acquired: 0, lost: 0, moved: 0 } };
  let mixed = 0, empty = 0, full = 0, partial = 0;
  for (let c = 0; c < 80; c++) {
    const cells = Array.from({ length: 3 + rnd(12) }, () => kinds[rnd(kinds.length)]);
    const g = build(cells, false);
    for (let step = 0; step < 15; step++) {
      // (sets of every density: none, some, all)
      const d = rnd(5);
      const shown = d === 0 ? [] : g.ids.filter(() => rnd(d + 1) !== 0);
      if (!shown.length) empty++;
      else if (shown.length === g.ids.length) full++;
      else partial++;
      const before = graphState(g), v = g.version, was = sources(g);
      g.setShown(shown);
      assert.equal(graphState(g), graphState(fullBuild(cells, shown)), `case ${c}, step ${step}: ${JSON.stringify(cells)} shown ${JSON.stringify(shown)}`);
      if (graphState(g) === before) assert.equal(g.version, v, "nothing a reader sees changed: the same version");
      let changed = 0, same = 0;
      for (const [r, now] of sources(g)) {
        const old = was.get(r) ?? {};
        let moved = false;
        for (const name of ["_", "__", "___"]) {
          if (!(name in now)) continue;
          const a = old[name] ?? "", b = now[name];
          if (a === b) continue;
          moved = true;
          seen[name][!a ? "acquired" : !b ? "lost" : "moved"]++;
        }
        if (moved) changed++;
        else same++;
      }
      if (changed && same) mixed++;
    }
  }
  for (const name of ["_", "__", "___"]) for (const k of ["acquired", "lost", "moved"] as const) assert.ok(seen[name][k] > 0, `${name} ${k}: ${JSON.stringify(seen)}`);
  assert.ok(mixed > 0 && empty > 0 && full > 0 && partial > 0, JSON.stringify({ mixed, empty, full, partial }));
  // (a notebook no cell of which reads _, __ or ___: showing values never builds it again)
  const big = build(Array.from({ length: 300 }, (_, i) => `v${i} = ${i}`), false);
  const v = big.version;
  for (let i = 0; i < 300; i++) big.setShown(big.ids.slice(0, i + 1));
  assert.equal(big.version, v);
});

test("output names, each of _, __ and ___: acquired, moved and lost as shown cells come and go above its reader, each as a full build has it", () => {
  for (const [k, name] of ["_", "__", "___"].entries()) {
    const cells = ["1", "2", "3", "4", name];
    const g = build(cells, false);
    const step = (shown: string[], want: string) => {
      const v = g.version, before = g.outputProviders().get("c4");
      g.setShown(shown);
      assert.equal(graphState(g), graphState(fullBuild(cells, shown)), `${name} after ${JSON.stringify(shown)}`);
      assert.equal(sources(g).get("c4")![name], want, `${name} after ${JSON.stringify(shown)}`);
      assert.equal(g.version === v, before === g.outputProviders().get("c4"), "a new version exactly when the reader's source changed");
    };
    step(["c0", "c1", "c2"], ["c2", "c1", "c0"][k]); // (acquired)
    step(["c1", "c2", "c3"], ["c3", "c2", "c1"][k]); // (moved)
    step(["c0", "c1", "c2", "c3"], ["c3", "c2", "c1"][k]); // (more shown, the same source: kept)
    step(k === 0 ? [] : ["c3"].concat(k === 2 ? ["c2"] : []), ""); // (lost)
  }
  // (a ___ reader below exactly three shown cells: its source is the third, c0)
  const g = build(["1", "2", "3", "___"], false);
  g.setShown(["c0", "c1", "c2"]);
  assert.deepEqual([...g.parents("c3")], ["c0"]);
  assert.equal(graphState(g), graphState(fullBuild(["1", "2", "3", "___"], ["c0", "c1", "c2"])));
});

test("output names: holds that close a circle with the edges: order() still gives every cell (#5587 3)", () => {
  // (c1 reads _ and waits for c0, which may show a value; c3 reads _ and waits for c2; c0 reads c3's b, c2 reads c1's a)
  const g = new NotebookGraph(["b", "a = _", "a", "b = _"].map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id) });
  const order = g.order(g.ids);
  assert.deepEqual([...order].sort(), ["c0", "c1", "c2", "c3"]);
  assert.ok(order.indexOf("c1") < order.indexOf("c2") && order.indexOf("c3") < order.indexOf("c0"), JSON.stringify(order));
});

// ---- opaque cells (R, until R has a def/use analysis): every cell below one is its descendant

// (the reference: the plain all-pairs rule: an opaque cell reaches every cell below it, and from each its dependents)
function referenceClosures(cells: { id: string; code: string; analysis: any }[]): Map<string, string[]> {
  const plain = new NotebookGraph(cells.map((c) => ({ ...c, analysis: { ...c.analysis, opaque: undefined, ordered: undefined } })));
  const ids = cells.map((c) => c.id);
  const children = new Map(ids.map((id) => [id, new Set(plain.children(id))]));
  // (every pair: an opaque cell, every cell below it; an R cell with names, every opaque cell below it and every R cell
  // below that uses a name it defines or removes)
  ids.forEach((id, i) => {
    const a = cells[i].analysis;
    for (let j = i + 1; j < ids.length; j++) {
      const b = cells[j].analysis;
      if (a.opaque) children.get(id)!.add(ids[j]);
      else if (a.ordered && b.opaque) children.get(id)!.add(ids[j]);
      else if (a.ordered && b.ordered) {
        const uses = new Set([...b.ordered.refs, ...b.ordered.defs, ...b.ordered.deleted]);
        if ([...a.ordered.defs, ...a.ordered.deleted].some((n: string) => uses.has(n))) children.get(id)!.add(ids[j]);
      }
    }
  });
  const out = new Map<string, string[]>();
  for (const id of ids) {
    const seen = new Set([id]), q = [id];
    while (q.length) for (const c of children.get(q.pop()!)!) if (!seen.has(c)) (seen.add(c), q.push(c));
    out.set(id, [...seen].sort());
  }
  return out;
}

test("opaque cells: each cell's descendants are the all-pairs rule's, on mixed R and Python pages, with edges up the page", () => {
  const R = (code: string) => analyzeCell(code, "c", { mode: "r" });
  // (a seeded generator: the same pages every run)
  let seed = 12345;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  const names = ["a", "b", "c", "d"];
  for (let trial = 0; trial < 300; trial++) {
    const n = 2 + rnd(9);
    const cells = Array.from({ length: n }, (_, i) => {
      const id = `c${i}`;
      if (rnd(2)) {
        // (R: assignments, reads, removals, replacement targets, and an opaque cell now and then)
        const [p, q] = [names[rnd(4)], names[rnd(4)]];
        const src = [`${p} <- ${q} + 1`, `${p}`, `rm(${p})`, `${p}[1] <- 0`, `${p} <- 1`, "library(m)"][rnd(6)];
        return { id, code: src, analysis: R(src) };
      }
      // (Python: defines one name and reads another, so some edges point up the page)
      const src = `${names[rnd(4)]} = 1\nprint(${names[rnd(4)]})`;
      return { id, code: src, analysis: analyzeCell(src) };
    });
    const g = new NotebookGraph(cells);
    const want = referenceClosures(cells);
    for (const c of cells) assert.deepEqual([...g.closure([c.id])].sort(), want.get(c.id), `trial ${trial}, ${c.id}: ${cells.map((x) => x.code.replace("\n", "; ")).join(" | ")}`);
  }
});

test("opaque cells, no edge up the page: a Python cell between R cells keeps its own descendants, and the R cells reach every cell below", () => {
  const R = analyzeCell("library(m)", "c", { mode: "r" });
  const codes = ["x <- 1", "a = 1", "x <- 2", "print(a)", "b = 2"];
  const cells = codes.map((code, i) => ({ id: `c${i}`, code, analysis: code.includes("<-") ? R : analyzeCell(code) }));
  const g = new NotebookGraph(cells);
  const want = referenceClosures(cells);
  for (const c of cells) assert.deepEqual([...g.closure([c.id])].sort(), want.get(c.id), c.id);
  assert.deepEqual([...g.closure(["c0"])].sort(), ["c0", "c1", "c2", "c3", "c4"]);
  assert.deepEqual([...g.closure(["c1"])].sort(), ["c1", "c3"]);
  assert.deepEqual([...g.closure(["c2"])].sort(), ["c2", "c3", "c4"]);
});

test("opaque cells: the build stays cheap on long all-R pages (times are reported, not asserted)", (t) => {
  const R = analyzeCell("library(m)", "c", { mode: "r" });
  const time = (f: () => void) => { const t0 = performance.now(); f(); return performance.now() - t0; };
  for (const n of [300, 1000]) {
    const cells = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, code: `v${i} <- ${i}`, analysis: R }));
    let g!: NotebookGraph;
    const build = time(() => { g = new NotebookGraph(cells); });
    let rerun: string[] = [];
    const run = time(() => { rerun = g.order(g.closure(["c0"])); });
    // (every cell below c0 reruns, in page order)
    assert.equal(rerun.length, n);
    assert.deepEqual(rerun.slice(0, 3), ["c0", "c1", "c2"]);
    // (each cell below one is its descendant; the edges are a chain, not every pair)
    assert.equal(g.closure(["c0"]).size, n);
    assert.equal(g.closure([`c${n - 2}`]).size, 2);
    // (invalidation edges, a chain: not dependency edges)
    assert.equal(g.children("c0").size, 0);
    assert.equal(g.invalidates("c0").size, 1);
    assert.equal(g.parents("c1").size, 0);
    t.diagnostic(`${n} R cells: build ${build.toFixed(1)} ms, rerun from the first ${run.toFixed(1)} ms`);
  }
  // (R cells with names: v <- v + 1 in each cell, a chain through every cell; and cells that each define their own
  // name and read the first's: one cell's edges reach all of them, the others none)
  for (const n of [1000, 4000]) {
    const chain = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, code: "v <- v + 1", analysis: analyzeCell("v <- v + 1", "c", { mode: "r" }) }));
    let g!: NotebookGraph;
    const build = time(() => { g = new NotebookGraph(chain); });
    let rerun: string[] = [];
    const run = time(() => { rerun = g.order(g.closure(["c0"])); });
    assert.equal(rerun.length, n);
    assert.equal(g.invalidates("c0").size, 1);
    const fan = Array.from({ length: n }, (_, i) => {
      const code = i ? `w${i} <- w0 + ${i}` : "w0 <- 1";
      return { id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r" }) };
    });
    const gf = new NotebookGraph(fan);
    assert.equal(gf.closure(["c0"]).size, n);
    assert.equal(gf.closure(["c1"]).size, 1);
    t.diagnostic(`${n} R cells, v <- v + 1: build ${build.toFixed(1)} ms, rerun from the first ${run.toFixed(1)} ms`);
  }
  // (for comparison: 4,000 Python cells no cell reads)
  const py = Array.from({ length: 4000 }, (_, i) => ({ id: `p${i}`, code: `x${i} = 1`, analysis: analyzeCell(`x${i} = 1`) }));
  t.diagnostic(`4000 Python cells, no reader: build ${time(() => new NotebookGraph(py)).toFixed(1)} ms`);
});

test("R names: a call reads what the function's body reads, through an alias too, from the cell that calls it", () => {
  // (found by the soundness probe against R: f's body reads a, so a cell calling f, or g <- f, uses a; changing a
  // below f's definition reruns the call)
  const page = (codes: string[]) => {
    const cells = codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r" }) }));
    return new NotebookGraph(cells);
  };
  const g = page(["a <- 1", "f <- function(x) x + a", "a <- 2", "g <- f; g(7)", "h <- list(f)", "h[[1]](1)", "b <- 3"]);
  // (h <- list(f) mentions f, so it is counted as using a too: an extra rerun, as the design allows)
  assert.deepEqual([...g.closure(["c2"])].sort(), ["c2", "c3", "c4", "c5"]);
  // (a name rebound to a plain value no longer reads a)
  const r = page(["f <- function() a", "f <- 5", "a <- 1", "f"]);
  assert.deepEqual([...r.closure(["c2"])].sort(), ["c2"]);
  // (nor after rm())
  const d = page(["f <- function() a", "rm(f)", "a <- 1", "f()"]);
  assert.deepEqual([...d.closure(["c2"])].sort(), ["c2"]);
});

test("R names, explicit pages: opaque cells and named R cells together (the TESTS review's pins)", () => {
  const page = (codes: string[]) => new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r" }) })));
  const desc = (g: NotebookGraph, id: string) => [...g.closure([id])].sort();
  // (1) a named cell between an opaque cell and a reader below: the reader still reruns with the opaque cell
  const one = page(["library(m)", "w <- 2", "v"]);
  assert.deepEqual(desc(one, "c0"), ["c0", "c1", "c2"]);
  assert.deepEqual(desc(one, "c1"), ["c1"]);
  // (2) a reader above its definer, an opaque cell between: nothing reaches up the page
  const two = page(["v", "library(m)", "v <- 1"]);
  assert.deepEqual(desc(two, "c2"), ["c2"]);
  assert.deepEqual(desc(two, "c1"), ["c1", "c2"]);
  // (the reader above reaches the opaque cell below it, and so on down: an opaque cell may read anything a cell above
  // did, a file it wrote included, which no name shows; an extra rerun, never a missed one)
  assert.deepEqual(desc(two, "c0"), ["c0", "c1", "c2"]);
  // (3) a name's chain stops at the next opaque cell, and every cell after it is still reached through it
  const three = page(["v <- 1", "library(m)", "w <- 3", "v", "u <- 0"]);
  assert.deepEqual(desc(three, "c0"), ["c0", "c1", "c2", "c3", "c4"]);
  assert.deepEqual([...three.invalidates("c0")], ["c1"]);
});

test("R names fail safe (the TESTS HOLD at 5d10a413): each stale result checked against GNU R reruns now", () => {
  const page = (codes: string[]) => new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r" }) })));
  const reruns = (codes: string[], edited: number, cell: number) => page(codes).closure([`c${edited}`]).has(`c${cell}`);
  // (1) a function's reads survive an opaque cell between it and the cell changing what it reads
  for (const mid of ["library(stats)", "set.seed(1)", "options(digits = 3)"]) {
    assert.ok(reruns(["scale_by <- function(x) x * k", mid, "k <- 2", "scale_by(5)"], 2, 3), mid);
  }
  // (1, source) a function source() binds: its reads are unknown, so a cell calling it reruns on any change above it
  assert.ok(reruns(["source('helpers.R')", "k <- 2", "scale_by(5)"], 1, 2));
  assert.ok(reruns(["source('helpers.R')", "k <- 2", "z <- 1", "scale_by(5)"], 2, 3));
  // (2) S3 methods: an edited method reruns the cells that dispatch to it; a later change to what it reads too
  assert.ok(reruns(["area.circle <- function(s) pi * s$r^2", "c1 <- structure(list(r = 1), class = 'circle')", "area(c1)"], 0, 2));
  assert.ok(reruns(["print.foo <- function(x, ...) cat('foo', k, '\\n')", "obj <- structure(1, class = 'foo')", "k <- 2", "obj"], 2, 3));
  assert.ok(reruns(["summary.foo <- function(object, ...) k", "obj <- structure(1, class = 'foo')", "k <- 2", "summary(obj)"], 2, 3));
  // (3) a helper defined after its caller: f calls g, g reads a; changing a reruns f()
  assert.ok(reruns(["f <- function() g() * 2", "g <- function() a + 1", "a <- 1", "f()"], 2, 3));
  assert.ok(reruns(["f <- function() g() * 2", "g <- function() a + 1", "a <- 1", "f()"], 1, 3));
  // (hidden state: the RNG state, drawn from by two cells with no set.seed between them; also through a function)
  assert.ok(reruns(["x <- rnorm(1)", "y <- rnorm(1)"], 0, 1));
  assert.ok(reruns(["draw <- function() runif(1)", "x <- draw()", "y <- sample(5)"], 1, 2));
  assert.ok(reruns(["x <- rnorm(1)", "z <- 2", "y <- rnorm(1)"], 0, 2));
  // (session state set when a function is called: the calling cell reruns everything below it)
  assert.ok(reruns(["setd <- function() options(digits = 3)", "setd()", "print(pi)"], 1, 2));
  assert.ok(reruns(["setd <- function() options(digits = 3)", "x <- 1", "setd()", "print(pi)"], 1, 3));
  // (and still precise where it is provably safe: an unrelated name, with a session cell above)
  assert.ok(!reruns(["library(stats)", "v <- 1", "w <- 2", "v"], 2, 3));
});
