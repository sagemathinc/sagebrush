import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// contourf's levels (test/mpl_contour_levels_cases.py) against what Matplotlib 3.11.1 printed for the same program
// (CPython 3.14.10, NumPy 2.5.1): the default 7 and a count from MaxNLocator(N + 1, min_n_ticks=1), trimmed to the
// data's finite range (one fewer each side extended); 0 and 1; LogLocator's decades for a LogNorm; a locator given;
// constant and nonfinite data; levels an ndarray; explicit levels checked.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "default ndarray [0.0, 0.4, 0.8, 1.2000000000000002, 1.6, 2.0, 2.4000000000000004, 2.8000000000000003, 3.2] []\nlevels=1 ndarray [0.0, 4.0, 8.0] []\nlevels=0 ndarray [0.0, 3.0] []\nlevels=3 ndarray [0.0, 0.8, 1.6, 2.4000000000000004, 3.2] []\nlevels=20 ndarray [0.0, 0.15000000000000002, 0.30000000000000004, 0.45000000000000007, 0.6000000000000001, 0.7500000000000001, 0.9000000000000001, 1.0500000000000003, 1.2000000000000002, 1.35, 1.5000000000000002, 1.6500000000000004, 1.8000000000000003, 1.9500000000000002, 2.1000000000000005, 2.2500000000000004, 2.4000000000000004, 2.5500000000000003, 2.7, 2.8500000000000005, 3.0000000000000004] []\nlognorm ndarray [0.1, 1.0, 10.0, 100.0, 1000.0] []\nlognorm levels=2 ndarray [1e-06, 1.0, 1000000.0, 1000000000000.0] []\nlognorm zero masked ndarray [1.0, 10.0, 100.0, 1000.0] ['Log scale: values of z <= 0 have been masked']\nextend both ndarray [0.25, 0.5, 0.75] []\nextend min ndarray [0.4, 0.8, 1.2000000000000002, 1.6, 2.0, 2.4000000000000004, 2.8000000000000003, 3.2] []\nextend max ndarray [0.0, 0.4, 0.8, 1.2000000000000002, 1.6, 2.0, 2.4000000000000004, 2.8000000000000003] []\nconstant zero ndarray [-2.4999999999999994e-14, 0.0, 2.4999999999999994e-14] []\nconstant 5 ndarray [4.999999999999451, 4.9999999999996, 4.999999999999751, 4.9999999999999005, 5.000000000000051, 5.000000000000201, 5.000000000000351, 5.000000000000501] []\nlocator list [0.0, 1.0, 3.0] []\nsymmetric locator list [-5.0, 0.0, 5.0] []\ninf sample ndarray [1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 2.75, 3.0] []\nnan sample ndarray [1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 2.75, 3.0] []\nbig offset ndarray [1000000.0, 1000000.4, 1000000.8, 1000001.2, 1000001.6, 1000002.0, 1000002.4, 1000002.8, 1000003.2] []\ntiny range ndarray [0.0, 4e-10, 8e-10, 1.2e-09, 1.6e-09, 2e-09, 2.4e-09, 2.8000000000000003e-09, 3.2e-09] []\nnegative ndarray [-7.5, -5.0, -2.5, 0.0, 2.5, 5.0, 7.5, 10.0, 12.5, 15.0] []\nbool ndarray [0.0, 0.5, 1.0] []\nexplicit ndarray [0.0, 1.0, 3.0] []\npositional ndarray [0.0, 2.0, 3.0] []\ndecreasing !! ValueError Contour levels must be increasing\none level !! ValueError Filled contours require at least 2 levels.\nlevels * 2 ndarray [0.0, 2.0, 6.0] float64 (3,)\nlognorm limits 0.1 1000.0\n";

test("contourf chooses Matplotlib's levels: counts, norms, locators, extensions, constant and nonfinite data", () => {
  assert.equal(run([TEST + "mpl_contour_levels_cases.py"]), expected);
});

test("a LogNorm's filled contours: each band at the norm's value of its middle in log space, as Matplotlib's", () => {
  // (Matplotlib's facecolors, to 8 bits: [[0.2788, 0.1755, 0.4834], [0.1727, 0.4488, 0.5579], [0.1579, 0.6838, 0.5017],
  // [0.6785, 0.8637, 0.1895]]; its colorbar's axis log, 0.1 to 1000)
  const out = run(["-c", `import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm, to_rgb
fig, ax = plt.subplots()
cs = ax.contourf([[1, 10], [10, 100]], norm=LogNorm())
print([[round(v * 255) for v in to_rgb(c)] for c in cs._band])
cb = fig.colorbar(cs)
print(cb.ax.get_yscale(), [float(v) for v in cb.ax.get_ylim()])`]);
  assert.equal(out, "[[71, 45, 123], [44, 114, 142], [40, 174, 128], [173, 220, 48]]\nlog [0.1, 1000.0]\n");
});
