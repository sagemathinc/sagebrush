import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A horizontal colorbar (test/mpl_colorbar_horizontal_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1): orientation, positions once drawn, the values and ticks along x, a contour
// set's bands, the label and set_ticks on x.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "orientation horizontal ['horizontal', [0.2093, 0.341, 0.8157, 0.88], [0.125, 0.1738, 0.9, 0.2255], (0.0, 5.0), (0.0, 1.0), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0], []]\nlocation bottom ['horizontal', [0.2093, 0.341, 0.8157, 0.88], [0.125, 0.1738, 0.9, 0.2255], (0.0, 5.0), (0.0, 1.0), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0], []]\nlocation top ['horizontal', [0.166, 0.11, 0.859, 0.726], [0.125, 0.7645, 0.9, 0.8162], (0.0, 5.0), (0.0, 1.0), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0], []]\nvertical ['vertical', [], (0.0, 1.0), (0.0, 5.0)]\ncontourf horizontal ['horizontal', (0.0, 2.0), (0.0, 1.0)]\nlabel ['value', '']\nset_ticks [[1.0, 3.0]]\nboth refused 'TypeError: location and orientation are mutually exclusive'\n";

test("a horizontal colorbar is drawn along x below or above its Axes, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_colorbar_horizontal_cases.py"]), expected);
});

test("a horizontal colorbar's gradient runs along x, below the image", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
fig, ax = plt.subplots()
fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3)), orientation="horizontal")
im, bar = [[float(v) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", fig._svg())]
print(bar[2] > 10 * bar[3], bar[1] > im[1] + im[3])`]);
  assert.equal(out, "True True\n");
});
