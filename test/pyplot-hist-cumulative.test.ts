import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// hist(cumulative=...) against matplotlib itself: the expected rows are what CPython 3.14.10's Matplotlib 3.11.1
// (NumPy 2.5.1) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("hist: cumulative with density accumulates each bin's share, so the last is 1; cumulative=-1 sums from the right", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
for x, kw in [([0.25, 0.5, 2.5], dict(bins=[0, 1, 3], cumulative=True, density=True)),
              ([0.25, 0.5, 2.5], dict(bins=[0, 1, 3], cumulative=-1, density=True)),
              ([0.25, 0.5, 2.5], dict(bins=[0, 1, 3], cumulative=-1)),
              ([0.25, 0.5, 2.5], dict(bins=[0, 1, 3], cumulative=True)),
              ([0.25, 0.5, 2.5, 9], dict(bins=[0, 1, 3], cumulative=True, density=True)),
              ([0.25, 0.5, 2.5], dict(bins=[0, 1, 3], cumulative=True, density=True, weights=[1, 2, 3])),
              ([1, 2, 2, 3, 3, 3], dict(bins=3, cumulative=True, density=True))]:
    print([float(v) for v in ax.hist(x, **kw)[0]])`);
  assert.deepEqual(out.trim().split("\n").map((l) => JSON.parse(l)), [
    [0.6666666666666666, 1.0],
    [1.0, 0.3333333333333333],
    [3.0, 1.0],
    [2.0, 3.0],
    [0.6666666666666666, 1.0],
    [0.5, 1.0],
    [0.16666666666666666, 0.5, 1.0],
  ]);
});
