// ci: web-browser/board-a order=5
// The board bench's budgets (bench-budget.mjs), without a browser: the
// first-paint samples are not rounded before the median and the gate (#4631).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { budgetMisses, paintMedian } from "./bench-budget.mjs";

const render = { work: { p95: 3 } };
const bench = (firstPaints) => ({ firstPaints, firstPaint: paintMedian(firstPaints), pan100: render, pan200: render, zoom: render, panFar: render });

test("a median of 400.4 ms misses the 400 ms budget of the nightly run (CI, BOARD_PAINT_GATE=1)", () => {
  const out = bench([400.4, 400.4, 400.4, 400.4, 400.4]);
  assert.equal(out.firstPaint, 400.4);
  assert.deepEqual(budgetMisses(out, { CI: "true", BOARD_PAINT_GATE: "1" }), ["first paint 400.4 ms > 400"]);
  assert.equal(out.paintBudget, 400);
});

test("a median of 300.4 ms misses the 300 ms budget outside CI", () => {
  const out = bench([300.4, 290, 310.2, 300.4, 299.6]);
  assert.equal(out.firstPaint, 300.4);
  assert.deepEqual(budgetMisses(out, {}), ["first paint 300.4 ms > 300"]);
});

test("just over the budget, the overrun is not lost (400.01 ms)", () => {
  assert.equal(budgetMisses(bench([400.01, 399, 401, 400.01, 380]), { CI: "1", BOARD_PAINT_GATE: "true" }).length, 1);
});

test("exactly the budget, or under it, passes", () => {
  assert.deepEqual(budgetMisses(bench([400, 400, 400, 400, 400]), { CI: "1", BOARD_PAINT_GATE: "1" }), []);
  assert.deepEqual(budgetMisses(bench([299.99, 299.99, 299.99]), {}), []);
});

test("in a pull request's CI (not gated), 400.4 ms is a note, not a miss", () => {
  const out = bench([400.4, 400.4, 400.4]);
  assert.deepEqual(budgetMisses(out, { CI: "true" }), []);
  assert.deepEqual(out.paintNotes, ["first paint 400.4 ms > 400"]);
});

test("the median: unsorted, one sample, an even count (the upper middle)", () => {
  assert.equal(paintMedian([500.5, 100.25, 300.75]), 300.75);
  assert.equal(paintMedian([400.4]), 400.4);
  assert.equal(paintMedian([1.5, 4.5, 2.5, 3.5]), 3.5);
  const s = [3.5, 1.5, 2.5];
  paintMedian(s);
  assert.deepEqual(s, [3.5, 1.5, 2.5], "the samples keep their order");
});

test("a render p95 over 8 ms is a miss", () => {
  const out = bench([100, 100, 100]);
  out.zoom = { work: { p95: 8.04 } };
  assert.deepEqual(budgetMisses(out, {}), ["zoom: render p95 8.0 ms > 8"]);
});

test("bench.mjs keeps each sample as the page measured it (no rounding before the median)", () => {
  const src = readFileSync(new URL("./bench.mjs", import.meta.url), "utf8");
  assert.match(src, /out\.firstPaints\.push\(await ev\("window\.firstPaint"\)\);/);
  assert.match(src, /out\.firstPaint = paintMedian\(out\.firstPaints\);/);
  assert.match(src, /budgetMisses\(out, process\.env\)/);
});
