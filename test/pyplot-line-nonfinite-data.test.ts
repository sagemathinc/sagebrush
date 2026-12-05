import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Line2D's data against matplotlib itself: the expected lines are what CPython 3.14.10's Matplotlib 3.11.1 prints
// for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("Line2D get_xdata/get_ydata keep a NaN or an infinity as given, as matplotlib's (not None), after set_ydata too", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
nan, inf = float("nan"), float("inf")
l = ax.plot([0, 1, 2], [1, nan, inf])[0]
print([float(v) for v in l.get_xdata()], [float(v) for v in l.get_ydata()])
l.set_ydata([2, inf, nan])
print([float(v) for v in l.get_ydata()])
m = ax.plot([1, nan], "o")[0]
print([float(v) for v in m.get_xdata()], [float(v) for v in m.get_ydata()])`);
  assert.equal(out, "[0.0, 1.0, 2.0] [1.0, nan, inf]\n[2.0, inf, nan]\n[0.0, 1.0] [1.0, nan]\n");
});
