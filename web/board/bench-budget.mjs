// The board bench's budgets (bench.mjs; design/board.md, "Fast"), apart from
// the browser so a test can check them: the first-paint median and the misses.
// Samples stay unrounded: a median of 400.4 ms is over a 400 ms budget (#4631);
// only the printed JSON is rounded (to 0.01).

// the median of the first-paint samples (the upper one of an even count)
export const paintMedian = (samples) => [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];

// out: the bench's result (firstPaint, pan100/pan200/zoom/panFar); env: process.env.
// Sets out.paintBudget, out.paintGated, out.paintNotes; returns the misses.
export function budgetMisses(out, env) {
  const misses = [];
  const ci = /^(1|true)$/i.test(env.CI ?? "");
  out.paintBudget = ci ? 400 : 300;
  out.paintGated = !ci || /^(1|true)$/i.test(env.BOARD_PAINT_GATE ?? "");
  if (out.firstPaint > out.paintBudget) (out.paintGated ? misses : (out.paintNotes ??= [])).push(`first paint ${out.firstPaint} ms > ${out.paintBudget}`);
  for (const k of ["pan100", "pan200", "zoom", "panFar"]) if (out[k] && out[k].work.p95 > 8) misses.push(`${k}: render p95 ${out[k].work.p95.toFixed(1)} ms > 8`);
  return misses;
}
