import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Two course-track gaps (#13883 and #8649): matplotlib.image.imsave (and pyplot.imsave) and Axes.set_facecolor, as
// matplotlib 3.11.1 has them. Each imsave row is the PNG read back with imread, the values matplotlib's.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("imsave: a 2-D array through the colormap (its range, vmin/vmax, cmap, origin; NaN in it all transparent), colors as given, pyplot.imsave the same, a bad shape matplotlib's ValueError", () => {
  const d = mkdtempSync(join(tmpdir(), "imsave-"));
  const out = run([
    "import os, numpy as np, matplotlib.image as mpimg, matplotlib.pyplot as plt",
    `d = ${JSON.stringify(d)}`,
    "def rt(name, arr, **kw):",
    "    p = os.path.join(d, name); mpimg.imsave(p, arr, **kw); a = mpimg.imread(p)",
    "    return a.shape, str(a.dtype), [round(float(v), 4) for v in a[0, 0]], [round(float(v), 4) for v in a[-1, -1]], round(float(a.sum()), 3)",
    "print(rt('z.png', np.zeros((4, 5))))",
    "print(rt('g.png', np.arange(20.).reshape(4, 5)))",
    "print(rt('gr.png', np.arange(20.).reshape(4, 5), cmap='gray', vmin=0, vmax=40, origin='lower'))",
    "print(rt('nan.png', np.array([[0., np.nan], [1., 2.]])))",
    "print(rt('rgb.png', np.random.default_rng(0).random((3, 4, 3))))",
    "print(rt('u8.png', np.arange(48, dtype=np.uint8).reshape(3, 4, 4)))",
    "plt.imsave(os.path.join(d, 'p.png'), np.eye(3)); print(mpimg.imread(os.path.join(d, 'p.png')).shape)",
    "try: mpimg.imsave(os.path.join(d, 'x.png'), np.zeros((2, 2, 5)))",
    "except Exception as e: print(type(e).__name__, e)",
  ].join("\n"));
  assert.equal(out, [
    "((4, 5, 4), 'float32', [0.2667, 0.0039, 0.3294, 1.0], [0.2667, 0.0039, 0.3294, 1.0], 32.0)",
    "((4, 5, 4), 'float32', [0.2667, 0.0039, 0.3294, 1.0], [0.9922, 0.9059, 0.1412, 1.0], 45.831)",
    "((4, 5, 4), 'float32', [0.3765, 0.3765, 0.3765, 1.0], [0.098, 0.098, 0.098, 1.0], 34.2)",
    "((2, 2, 4), 'float32', [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], 0.0)",
    "((3, 4, 4), 'float32', [0.6353, 0.2667, 0.0392, 1.0], [0.7176, 0.5216, 0.3098, 1.0], 30.733)",
    "((3, 4, 4), 'float32', [0.0, 0.0039, 0.0078, 0.0118], [0.1725, 0.1765, 0.1804, 0.1843], 4.424)",
    "(3, 3, 4)",
    "ValueError Third dimension must be 3 or 4",
    "",
  ].join("\n"));
});

test("Axes.set_facecolor / get_facecolor: the background drawn, its RGBA read back, rcParams' axes.facecolor by default, an invalid color matplotlib's ValueError", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, ax = plt.subplots(); print(ax.get_facecolor())",
    "print(ax.set_facecolor('black'), ax.get_facecolor())",
    "print(re.findall(r'<rect[^>]*fill=\"(#000000)\"', fig._svg())[:1])",
    "ax.set_fc((0, 0, 1, .5)); print(ax.get_fc())",
    "try: ax.set_facecolor('notacolor')",
    "except ValueError: print('ValueError')",
  ].join("\n"));
  assert.equal(out, ["(1.0, 1.0, 1.0, 1.0)", "None (0.0, 0.0, 0.0, 1.0)", "['#000000']", "(0.0, 0.0, 1.0, 0.5)", "ValueError", ""].join("\n"));
});

test("TESTS review of #13885: float colors outside [0, 1] matplotlib's ValueError (not wrapped), a NaN pixel transparent; with explicit limits +inf the colormap's over color and -inf its under one, NaN transparent", () => {
  const d = mkdtempSync(join(tmpdir(), "imsave-"));
  const out = run("import os\nd = " + JSON.stringify(d) + "\nimport numpy as np, matplotlib.image as mpimg\nfor arr in (np.full((2, 2, 3), 1.2), np.full((2, 2, 4), -0.1), np.full((2, 2, 3), np.nan)):\n    try:\n        mpimg.imsave(os.path.join(d, 'x.png'), arr); print('ok', [round(float(v), 4) for v in mpimg.imread(os.path.join(d, 'x.png'))[0, 0]])\n    except Exception as e: print(type(e).__name__, e)\nmpimg.imsave(os.path.join(d, 'y.png'), np.array([[np.inf, -np.inf], [np.nan, 0.5]]), vmin=0, vmax=1)\na = mpimg.imread(os.path.join(d, 'y.png')); print([[round(float(v), 4) for v in a[i, j]] for i in range(2) for j in range(2)])\n");
  assert.equal(out, "ValueError Floating point image RGB values must be in the [0,1] range\nValueError Floating point image RGB values must be in the [0,1] range\nok [0.0, 0.0, 0.0, 0.0]\n[[0.9922, 0.9059, 0.1412, 1.0], [0.2667, 0.0039, 0.3294, 1.0], [0.0, 0.0, 0.0, 0.0], [0.1255, 0.5647, 0.549, 1.0]]\n");
});
