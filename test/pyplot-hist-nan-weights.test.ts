import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// hist with NaN data and weights against matplotlib itself: the expected rows are what CPython 3.14.10's
// Matplotlib 3.11.1 (NumPy 2.5.1) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("hist: a NaN value is dropped with its own weight, so the other weights stay with their values", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
nan = float("nan")
for x, kw in [([0.2, nan, 1.2], dict(bins=[0, 1, 2], weights=[1, 10, 100])),
              ([nan, 0.5, nan, 1.5, 5], dict(bins=[0, 1, 2], weights=[1, 2, 3, 4, 5])),
              ([0.2, nan, 1.2], dict(bins=[0, 1, 2], weights=[1, 10, 100], density=True))]:
    print([float(v) for v in ax.hist(x, **kw)[0]])`);
  assert.deepEqual(out.trim().split("\n").map((l) => JSON.parse(l)), [
    [1.0, 100.0],
    [2.0, 4.0],
    [0.009900990099009901, 0.9900990099009901],
  ]);
});
