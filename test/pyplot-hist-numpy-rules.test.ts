import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// hist's bins and weights as NumPy's histogram takes them under matplotlib: each expected line is what CPython
// 3.14.10's Matplotlib 3.11.1 (NumPy 2.5.1) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("hist refuses what NumPy's histogram refuses (descending edges, weights of another length, an all-NaN sample with bins to place), takes a single edge, and sums weights over given edges as NumPy does (float32 and large dynamic range), as matplotlib's", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\ndef t(name, f):\n    try: r=f(); print(name, [float(v) for v in np.asarray(r[0]).ravel()], [float(v) for v in r[1]])\n    except Exception as e: print(name, type(e).__name__, repr(str(e)))\n    plt.close('all')\nt('3994', lambda: plt.hist([.25,.5,2.5], bins=[0,3,1]))\nt('3994b', lambda: plt.hist([.25,.5,2.5], bins=[0,3,1], cumulative=True, density=True))\nt('4011', lambda: plt.hist([float('nan')]*2, bins=2, weights=[1,2]))\nt('4011b', lambda: plt.hist([float('nan')]*2, bins=2))\nt('4011c', lambda: plt.hist([float('nan')]*2, bins=[0,1]))\nt('4011d', lambda: plt.hist([], bins=2))\nt('4016a', lambda: plt.hist([0.5], bins=[0,1,2], weights=[2,3]))\nt('4016b', lambda: plt.hist([0.5, 3], bins=[0,1], weights=[2]))\nt('3995', lambda: plt.hist([.25,.5,2.5], bins=[.25]))\nt('3995b', lambda: plt.hist([.25,.5,2.5], bins=[.25], cumulative=-1, density=True))\nt('3998', lambda: plt.hist([.25, 1.25, 2.25], bins=[0, 1, 2, 3], weights=[1e16, 1, 1]))\nt('3999', lambda: plt.hist([.25, 1.25, 2.25], bins=[0, 1, 2, 3], weights=np.array([16777216, 1, -16777216], dtype=np.float32)))\nt('f32int', lambda: plt.hist([.25,1.25,2.25,2.5], bins=3, range=(0,3), weights=np.array([16777216, 1, -16777216, 0.1], dtype=np.float32)))\nt('f32edges', lambda: plt.hist([2.5,.25,1.25,2.25], bins=[0,1,2,3], weights=np.array([0.1, 16777216, 1, -16777216], dtype=np.float32)))\nt('f64edges', lambda: plt.hist([2.5,.25,1.25,2.25, float('nan')], bins=[0,1,2,3], weights=[0.1, 1e16, 1, 1, 5]))\nt('f64edges-dens', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=[1e16,1,1], density=True))\nt('intw', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=[2**60,1,3]))\nt('intw-np', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=np.array([2**60,1,3])))\nt('edge-incl', lambda: plt.hist([0, 1, 2, 3, 3, -1, 4], bins=[0,1,2,3], weights=[1,2,3,4,5,6,7]))\nt('rep-edges-w', lambda: plt.hist([0.5, 1, 1, 2.5], bins=[0,1,1,3], weights=[1.5, 2, 3, 4]))\nt('plain', lambda: plt.hist([1, 2, 2, 3, 7, 7.5], bins=4))\nt('plain-w', lambda: plt.hist([1, 2, 2, 3, 7, 7.5], bins=4, weights=[.1,.2,.3,.4,.5,.6]))\nt('cum-w', lambda: plt.hist([1, 2, 2, 3], bins=[0, 1.5, 2.5, 4], weights=[.1,.2,.3,.4], cumulative=True))");
  assert.equal(out,
    "3994 ValueError '`bins` must increase monotonically, when an array'\n" +
    "3994b ValueError '`bins` must increase monotonically, when an array'\n" +
    "4011 ValueError 'autodetected range of [nan, nan] is not finite'\n" +
    "4011b ValueError 'autodetected range of [nan, nan] is not finite'\n" +
    "4011c [0.0] [0.0, 1.0]\n" +
    "4011d [0.0, 0.0] [0.0, 0.5, 1.0]\n" +
    "4016a ValueError 'weights should have the same shape as x'\n" +
    "4016b ValueError 'weights should have the same shape as x'\n" +
    "3995 [] [0.25]\n" +
    "3995b [] [0.25]\n" +
    "3998 [1e+16, 0.0, 0.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "3999 [16777216.0, 0.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f32int [16777216.0, 1.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f32edges [16777216.0, 0.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f64edges [1e+16, 0.0, 0.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f64edges-dens [1.0, 0.0, 0.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "intw [1.152921504606847e+18, 1.0, 3.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "intw-np [1.152921504606847e+18, 1.0, 3.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "edge-incl [1.0, 2.0, 12.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "rep-edges-w [1.5, 0.0, 9.0] [0.0, 1.0, 1.0, 3.0]\n" +
    "plain [3.0, 1.0, 0.0, 2.0] [1.0, 2.625, 4.25, 5.875, 7.5]\n" +
    "plain-w [0.6000000000000001, 0.4, 0.0, 1.1] [1.0, 2.625, 4.25, 5.875, 7.5]\n" +
    "cum-w [0.1, 0.6000000000000001, 1.0] [0.0, 1.5, 2.5, 4.0]\n");
});
