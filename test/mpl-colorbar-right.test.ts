import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The default colorbar (on the right), drawn as Matplotlib 3.11.1 draws it (CPython 3.14.10, NumPy 2.5.1): the bar and
// its Axes' image in the boxes Matplotlib's make_axes geometry gives them, at the default size and on a 4x3-inch figure
// (#5043, whose labels ran past the canvas).
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("a colorbar on the right is drawn in Matplotlib's boxes, the image's and the bar's (wide, square-ish, tall; two sizes)", () => {
  // (Matplotlib's ax.get_window_extent() and cb.ax.get_window_extent(), rounded: x, y from the top, width, height, in px)
  const expected = "None (1, 8) [80, 218, 397, 50] [502, 58, 18, 370]\nNone (2, 3) [80, 110, 397, 265] [502, 58, 18, 370]\nNone (8, 1) [431, 58, 46, 370] [502, 58, 18, 370]\n(4, 3) (1, 8) [50, 136, 248, 31] [314, 36, 12, 231]\n(4, 3) (2, 3) [50, 69, 248, 165] [314, 36, 12, 231]\n(4, 3) (8, 1) [269, 36, 29, 231] [314, 36, 12, 231]\n";
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for figsize in [None, (4, 3)]:
    for shape in [(1, 8), (2, 3), (8, 1)]:
        fig, ax = plt.subplots(figsize=figsize)
        fig.colorbar(ax.imshow(np.arange(np.prod(shape)).reshape(shape)))
        print(figsize, shape, *[[round(float(v)) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", fig._svg())])
        plt.close(fig)`]);
  assert.equal(out, expected);
});

test("a colorbar's tick labels on a 4x3-inch figure start right of its bar and end inside the canvas, as Matplotlib's", () => {
  // (Matplotlib's labels from x=334.77 to 361.77 of 400; its bar 313.50-325.05: Sagebrush's start at the bar's edge and
  // pad, 6 px, and the widest, '100', fits)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots(figsize=(4, 3))
fig.colorbar(ax.imshow([[0, 100], [100, 0]], aspect="auto"))
s = fig._svg()
bar = [float(v) for v in re.findall(r'(?:x|width)="([^"]*)"', re.findall(r"<image[^>]*>", s)[1])[:2]]
xs = [float(x) for x in re.findall(r'<text x="([^"]*)"[^>]*text-anchor="start"[^>]*>[\\d.]+</text>', s)]
print(round(bar[0], 2), round(bar[0] + bar[1], 2), len(xs) > 0 and all(round(x - (bar[0] + bar[1]), 2) == 6 for x in xs), max(xs) + 27 <= 400)`]);
  assert.equal(out, "313.5 325.05 True True\n");
});
