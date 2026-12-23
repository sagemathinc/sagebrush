// The R names analysis is OFF by default (#14516's review: a conditional reassignment above a literal initializer, and
// exists(nm) / rm(list = nm), are still wrong-precise); its own tests set rNames: true.  Off, an R notebook is exactly #12615's (every R cell opaque, so running one reruns, or stales, every
// cell below it); #12615's own tests (test/notebook-reactive.test.ts, test/rill-notebook.test.ts,
// test/notebook-graph.test.ts) pass rNames: false and keep testing that path.
import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCell, R_NAMES_DEFAULT } from "../src/dataflow";
import { NotebookGraph } from "../src/notebook-graph";

// (#12615's analysis of every R cell)
const OPAQUE = { defs: new Set(), refs: new Set(), deleted: new Set(), mutations: new Set(), imports: new Map(), unbinds: new Set(), outputs: new Set(), opaque: true };

test("R names: the setting is off by default, every R cell's analysis #12615's opaque one, exactly; on when asked", () => {
  assert.equal(R_NAMES_DEFAULT, false);
  assert.deepEqual(analyzeCell("v <- 5", "c", { mode: "r" }), OPAQUE);
  assert.equal(analyzeCell("v <- 5", "c", { mode: "r", rNames: true }).opaque, undefined);
  assert.deepEqual([...analyzeCell("v <- 5", "c", { mode: "r", rNames: true }).ordered!.defs], ["v"]);
  const cells = ["v <- 5", "v", "x <- x + 1", "library(stats)", "f <- function(x) x + a", "print.foo <- function(x, ...) 1",
    "y <- rnorm(1)", "rm(z)", "for (i in 1:3) s <- s + i", "x <- 'unterminated", ""];
  for (const code of cells) {
    assert.deepEqual(analyzeCell(code, "c", { mode: "r", rNames: false }), OPAQUE, code);
  }
});

test("R names off: every R cell reaches every cell below it, and none above, as in #12615", () => {
  let seed = 4242;
  // (mulberry32: the low bits of a linear congruential generator repeat after a few draws)
  const rnd = (n: number) => { let t = (seed = (seed + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
  const forms = ["v <- 1", "w <- v + 1", "v", "library(m)", "rm(v)", "f <- function() v", "f()", "x <- rnorm(1)"];
  for (let trial = 0; trial < 100; trial++) {
    const n = 1 + rnd(12);
    const cells = Array.from({ length: n }, (_, i) => {
      const code = forms[rnd(forms.length)];
      return { id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: false }) };
    });
    const g = new NotebookGraph(cells);
    for (let i = 0; i < n; i++) {
      assert.deepEqual([...g.closure([`c${i}`])].sort(), cells.slice(i).map((c) => c.id).sort(), `trial ${trial} c${i}`);
      // (invalidation edges only: no dependency edges between R cells)
      assert.equal(g.children(`c${i}`).size, 0);
      assert.equal(g.parents(`c${i}`).size, 0);
    }
  }
});
