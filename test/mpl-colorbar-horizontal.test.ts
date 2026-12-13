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

test("an image with a colorbar below or above it is painted in Matplotlib's box, the strip too (wide, square-ish, tall)", () => {
  // (Matplotlib 3.11.1's ax.get_window_extent() and cb.ax.get_window_extent(), rounded, as x, y from the top, width,
  // height in a 640x480 figure)
  const expected = `(1, 8) bottom [80, 254, 496, 62] [80, 372, 496, 25]
(1, 8) top [80, 132, 496, 62] [80, 88, 496, 25]
(2, 3) bottom [134, 58, 388, 259] [80, 372, 496, 25]
(2, 3) top [106, 132, 444, 296] [80, 88, 496, 25]
(4, 2) bottom [263, 58, 129, 259] [80, 372, 496, 25]
(4, 2) top [254, 132, 148, 296] [80, 88, 496, 25]
(8, 1) bottom [312, 58, 32, 259] [80, 372, 496, 25]
(8, 1) top [310, 132, 37, 296] [80, 88, 496, 25]
`;
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for shape in [(1, 8), (2, 3), (4, 2), (8, 1)]:
    for loc in ("bottom", "top"):
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow(np.arange(np.prod(shape)).reshape(shape)), location=loc)
        print(shape, loc, *[[round(float(v)) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", fig._svg())])
        plt.close(fig)`]);
  assert.equal(out, expected);
});

test("a colorbar's offset text (1e-8) is drawn above a top strip's tick labels and below a bottom one's, as Matplotlib's", () => {
  // (Matplotlib's offset text box: 46.6 to 60.5 px from the top above a top strip, its tick labels' 64.6 to 78.5, the
  // strip's top 88.2; 424.3 to 438.2 below a bottom strip; right-aligned at the strip's right end, 576)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for loc in ("top", "bottom"):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3) * 1e-8), location=loc)
    svg = fig._svg()
    x, y = [float(v) for v in re.findall(r'<text x="([^"]*)" y="([^"]*)" text-anchor="end">1e\\u22128</text>', svg)[0]]
    ticks = [float(t) for t in re.findall(r'<text x="[^"]*" y="([^"]*)" text-anchor="middle">[0-5]</text>', svg)]
    print(loc, x, 58 < y < 63 if loc == "top" else 424 < y < 441, y < min(ticks) - 10 if loc == "top" else y > 400)
    plt.close(fig)`]);
  assert.equal(out, "top 576.0 True True\nbottom 576.0 True True\n");
});

test("a 3-D plot with a colorbar below or above it keeps Matplotlib's square: its first pane where Matplotlib draws it", () => {
  // (Matplotlib 3.11.1's SVG: the first pane's four corners, in px, rounded; its width to height 0.519 either way)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for loc in ("bottom", "top"):
    fig, ax = plt.subplots(subplot_kw={"projection": "3d"})
    x, y = np.meshgrid([0, 1], [0, 1])
    fig.colorbar(ax.plot_surface(x, y, x + y, cmap="viridis"), location=loc)
    p = re.findall(r'<path d="([^"]*)"', fig._svg())[0]
    print(loc, [round(float(v)) for v in re.findall(r"[-\\d.]+", p)])
    plt.close(fig)`]);
  assert.equal(out, "bottom [218, 253, 304, 181, 302, 78, 213, 143]\ntop [202, 354, 300, 272, 299, 154, 196, 229]\n");
});
