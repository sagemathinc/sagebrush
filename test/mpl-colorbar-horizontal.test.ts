import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A horizontal colorbar (test/mpl_colorbar_horizontal_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1): orientation, positions once drawn, the values and ticks along x, a contour
// set's bands, the label and set_ticks on x.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "orientation horizontal ['horizontal', [0.2093, 0.341, 0.8157, 0.88], [0.125, 0.1738, 0.9, 0.2255], (0.0, 5.0), (0.0, 1.0), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0], []]\nlocation bottom ['horizontal', [0.2093, 0.341, 0.8157, 0.88], [0.125, 0.1738, 0.9, 0.2255], (0.0, 5.0), (0.0, 1.0), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0], []]\nlocation top ['horizontal', [0.166, 0.11, 0.859, 0.726], [0.125, 0.7645, 0.9, 0.8162], (0.0, 5.0), (0.0, 1.0), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0], []]\nvertical ['vertical', [], (0.0, 1.0), (0.0, 5.0)]\ncontourf horizontal ['horizontal', (0.0, 2.0), (0.0, 1.0)]\nlabel ['value', '']\nset_ticks [[1.0, 3.0]]\nboth refused 'TypeError: location and orientation are mutually exclusive'\nshrink=.2: ticks for its length [0.0, 2.5, 5.0]\nticks for its length after the subplot widens [[0.0, 5.0], [0.0, 1.0, 2.0, 3.0, 4.0, 5.0]]\n";

test("a horizontal colorbar is drawn along x below its Axes, as Matplotlib's", () => {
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

test("a horizontal colorbar's colormap runs low at the left to high at the right (a vertical one low at the bottom)", () => {
  // (the gradient picture decoded: viridis is dark purple at its low end, yellow at its high end)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re, base64, zlib, struct
def picture(cb):
    href = cb.ax._prims[0].href
    png = base64.b64decode(href.split(",", 1)[1])
    w, h = struct.unpack(">II", png[16:24])
    i, idat = 8, b""
    while i < len(png):
        n, kind = struct.unpack(">I", png[i:i + 4])[0], png[i + 4:i + 8]
        if kind == b"IDAT":
            idat += png[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(idat)
    rows = [raw[r * (4 * w + 1) + 1:(r + 1) * (4 * w + 1)] for r in range(h)]
    return w, h, rows
for orientation in ("horizontal", "vertical"):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3)), orientation=orientation)
    w, h, rows = picture(cb)
    if orientation == "horizontal":
        low, high = rows[0][0:3], rows[0][4 * (w - 1):4 * (w - 1) + 3]
    else:
        low, high = rows[h - 1][0:3], rows[0][0:3]
    print(orientation, w, h, tuple(low), tuple(high))`]);
  assert.equal(out, "horizontal 256 1 (68, 1, 84) (253, 231, 37)\nvertical 1 256 (68, 1, 84) (253, 231, 37)\n");
});

test("a horizontal colorbar of a contour set draws its bands along x, each the full height", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np
x = np.linspace(0, 1, 5)
fig, ax = plt.subplots()
cs = ax.contourf(x, x, np.add.outer(x, x), levels=[0, 0.5, 1, 1.5, 2])
cb = fig.colorbar(cs, orientation="horizontal")
print(cb.ax._prims[0].rects)`]);
  assert.equal(out, "[(0.0, 0.0, 0.5, 1.0), (0.5, 0.0, 0.5, 1.0), (1.0, 0.0, 0.5, 1.0), (1.5, 0.0, 0.5, 1.0)]\n");
});

test("a horizontal colorbar's labelpad moves its label as Matplotlib's: 36 points further for 40 than for 4", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
from matplotlib.pyplot import PT
ys = []
for pad in (4, 40):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3)), orientation="horizontal")
    cb.set_label("CB-LABEL", labelpad=pad)
    ys.append(float(re.findall(r'<text x="[^"]*" y="([^"]*)"[^>]*>CB-LABEL', fig._svg())[0]))
    plt.close(fig)
print(round((ys[1] - ys[0]) / PT, 3))`]);
  assert.equal(out, "36.0\n");
});

test("a colorbar above its Axes is drawn above the image, its ticks and label above the strip, as Matplotlib's", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3)), location="top")
cb.set_label("CB-LABEL")
svg = fig._svg()
im, bar = [[float(v) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", svg)]
label = float(re.findall(r'<text x="[^"]*" y="([^"]*)"[^>]*>CB-LABEL', svg)[0])
ticks = [float(y) for y in re.findall(r'<text x="[^"]*" y="([^"]*)" text-anchor="middle">[0-5]</text>', svg)]  # (the colorbar's 0 to 5)
print(bar[1] + bar[3] < im[1], label < bar[1], all(y < bar[1] for y in ticks) and len(ticks) > 0)`]);
  assert.equal(out, "True True True\n");
});

test("a horizontal colorbar's label sits where Matplotlib's does: inside the figure with labelpad=35", () => {
  // (Matplotlib's label box, from its renderer: 425.7 to 439.6 px from the top by default, its ink ending at 479 px
  // with labelpad=35, in a 480 px tall figure)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for pad in (None, 35):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3)), orientation="horizontal")
    cb.set_label("CB-LABEL", **({} if pad is None else {"labelpad": pad}))
    y = float(re.findall(r'<text x="[^"]*" y="([^"]*)"[^>]*>CB-LABEL', fig._svg())[0])
    print(pad, 435 < y < 440 if pad is None else y <= 480.5)
    plt.close(fig)`]);
  assert.equal(out, "None True\n35 True\n");
});

