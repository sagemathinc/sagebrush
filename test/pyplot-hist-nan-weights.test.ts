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

test("hist of a long sample with a NaN and weights fits a 96 MiB heap, as before (no list of pairs per sample)", () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", __dirname + "/../src/cli.js", "-c", `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
x = [0.5] * 500_000
x[250_000] = float("nan")
print([float(v) for v in ax.hist(x, bins=[0, 1], weights=[2.0] * len(x))[0]], [float(v) for v in ax.hist(x, bins=[0, 1])[0]])`], { encoding: "utf8", timeout: 300000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1) });
  assert.equal(r.status, 0, r.stderr);
  // (Matplotlib 3.11.1: [999998.0] and [499999.0])
  assert.equal(r.stdout, "[999998.0] [499999.0]\n");
});

test("hist compares each value as a float, as matplotlib's: an int past 2**53 at the last edge is counted with its weight", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
print([float(v) for v in ax.hist(9007199254740993, bins=[0.0, 9007199254740992.0], weights=[7])[0]])`);
  // (Matplotlib 3.11.1: [7.0])
  assert.equal(out, "[7.0]\n");
});
