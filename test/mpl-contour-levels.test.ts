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

const expectedNorm = "round [0.0, 2.0, 4.0] [0.0, 4.0]  []\nnorm linear [0.0, 1.0, 3.0] [0.0, 3.0] [(68, 57, 131, 255), (53, 183, 121, 255)] []\nnorm log [1.0, 10.0, 100.0] [1.0, 100.0] [(45, 113, 142, 255), (168, 219, 52, 255)] []\nboundary [0.0, 1.0, 2.0, 3.0] [0.0, 3.0] [(255, 0, 0, 255), (0, 255, 0, 255), (0, 0, 255, 255)] []\nlog neg levels [-1.0, 1.0, 100.0] [1.0, 100.0] [(0, 0, 0, 0), (33, 145, 140, 255)] []\nlog zero level [0.0, 1.0, 100.0] [1.0, 100.0] [(0, 0, 0, 0), (33, 145, 140, 255)] []\nlog masked [10.0, 100.0, 1000.0] [10.0, 1000.0] [(59, 82, 139, 255), (94, 201, 98, 255)] ['Log scale: values of z <= 0 have been masked']\nlog masked levels [1.0, 10.0, 100.0] [1.0, 100.0] [(59, 82, 139, 255), (94, 201, 98, 255)] ['Log scale: values of z <= 0 have been masked']\nlog vmin obj [0.1, 1.0, 10.0, 100.0, 1000.0] [1.0, 100.0] [(68, 1, 84, 255), (59, 82, 139, 255), (94, 201, 98, 255), (253, 231, 37, 255)] []\nlog vmin kw [0.1, 1.0, 10.0, 100.0, 1000.0] [1.0, 100.0] [(68, 1, 84, 255), (59, 82, 139, 255), (94, 201, 98, 255), (253, 231, 37, 255)] []\nlog huge [1e+303, 1e+304, 1e+305, 1e+306, 1e+307, 1e+308, inf] [1e+303, 1e+308]  []\nlog extend [1.0, 10.0, 100.0] [1.0, 100.0] [(68, 1, 84, 255), (59, 82, 139, 255), (94, 201, 98, 255), (253, 231, 37, 255)] []\nlin extend [0.25, 0.5, 0.75] [0.25, 0.75] [(68, 1, 84, 255), (59, 82, 139, 255), (94, 201, 98, 255), (253, 231, 37, 255)] []\nall nan [-1e-13, -7.500000000000001e-14, -5e-14, -2.4999999999999994e-14, 0.0, 2.4999999999999994e-14, 5.0000000000000014e-14, 7.500000000000001e-14, 1e-13] [-1e-13, 1e-13]  []\nnan level !! ValueError lower_level and upper_level cannot be NaN\nclip False\ncolors+log colorbar False\nlevels=300 257\n";

test("contourf with a norm as Matplotlib's: names, BoundaryNorm, LogNorm limits, masking and extension colors (test/mpl_contour_norm_cases.py)", () => {
  assert.equal(run([TEST + "mpl_contour_norm_cases.py"]), expectedNorm);
});

test("contourf's picture: more than 256 colors a valid PNG; masked and invalid corners left out, the rest drawn; a level's value in the band below", () => {
  // (Matplotlib 3.11.1's Agg pixels at data points (0.25, 0.25), (0.9, 0.9), (0.5, 0.9): a LogNorm's masked corner
  // white (nothing), the valid triangle (59, 82, 139); an inf corner left out, (94, 201, 98) beyond it; a NaN corner
  // likewise, (132, 212, 75) and (63, 188, 115); constant 1 between levels [0, 1, 2] red, the band below)
  const out = run(["-c", `import matplotlib.pyplot as plt, re, base64, zlib, struct, warnings
from matplotlib.colors import LogNorm
warnings.simplefilter("ignore")
def picture(fig):
    png = base64.b64decode(re.search(r'data:image/png;base64,([^"]*)', fig._svg()).group(1))
    w, h, depth, kind = struct.unpack(">IIBB", png[16:26])
    i, idat, plte, trns = 8, b"", b"", b""
    while i < len(png):
        n, t = struct.unpack(">I", png[i:i + 4])[0], png[i + 4:i + 8]
        body = png[i + 8:i + 8 + n]
        idat += body if t == b"IDAT" else b""
        plte, trns = (body, trns) if t == b"PLTE" else (plte, body) if t == b"tRNS" else (plte, trns)
        i += 12 + n
    raw, bpp = zlib.decompress(idat), (1 if kind == 3 else 4)
    def at(x, y):
        c, r = round(x * (w - 1)), round((1 - y) * (h - 1))
        px = raw[r * (w * bpp + 1) + 1 + c * bpp:r * (w * bpp + 1) + 1 + (c + 1) * bpp]
        if kind == 3:
            k = px[0]
            return tuple(plte[3 * k:3 * k + 3]) + (trns[k] if k < len(trns) else 255,)
        return tuple(px)
    return kind, len(plte) // 3, at
fig, ax = plt.subplots()
cs = ax.contourf([[0, 384], [0, 384]], levels=300)
kind, n, at = picture(fig)
print(len(cs.levels), kind, n <= 256)
inf, nan = float("inf"), float("nan")
for z, kw in (([[-1, 100], [100, 100]], dict(norm=LogNorm())), ([[inf, 1], [2, 3]], dict(levels=[1, 2, 3])),
              ([[nan, 1], [2, 3]], {}), ([[1, 1], [1, 1]], dict(levels=[0, 1, 2], colors=["#ff0000", "#0000ff"]))):
    fig, ax = plt.subplots()
    ax.contourf(z, **kw)
    at = picture(fig)[2]
    print([at(x, y) for x, y in ((0.25, 0.25), (0.9, 0.9), (0.5, 0.9))])
    plt.close(fig)`]);
  assert.equal(out, "257 6 True\n" +
    "[(0, 0, 0, 0), (59, 82, 139, 255), (59, 82, 139, 255)]\n" +
    "[(0, 0, 0, 0), (94, 201, 98, 255), (94, 201, 98, 255)]\n" +
    "[(0, 0, 0, 0), (132, 212, 75, 255), (63, 188, 115, 255)]\n" +
    "[(255, 0, 0, 255), (255, 0, 0, 255), (255, 0, 0, 255)]\n");
});

test("contourf, final review: corner_mask=False, other scale names, TwoSlopeNorm's ends, a masked grid's minimum, a constant grid, equal LogNorm limits, BoundaryNorm alpha", () => {
  // (Matplotlib 3.11.1's Agg pixels: corner_mask=False leaves the cell with a NaN corner unfilled; norm='symlog' over
  // [-10, 10] (33, 145, 140); TwoSlopeNorm's outer bands (68, 1, 84) and (253, 231, 37); [[-1, 1], [1, 1]] with a
  // LogNorm and levels [1, 10, 100] (59, 82, 139) at (0.9, 0.9); constant 0.1 on levels [0, 0.1, 1] red everywhere;
  // LogNorm(1, 1) with extensions all (68, 1, 84); a BoundaryNorm colorbar's bands at alpha 0.25 and 0.5)
  const out = run(["-c", `import matplotlib.pyplot as plt, re, base64, zlib, struct, warnings
from matplotlib.colors import LogNorm, BoundaryNorm, ListedColormap, TwoSlopeNorm
warnings.simplefilter("ignore")
nan = float("nan")
def picture(fig):
    png = base64.b64decode(re.search(r'data:image/png;base64,([^"]*)', fig._svg()).group(1))
    w, h, depth, kind = struct.unpack(">IIBB", png[16:26])
    i, idat, plte, trns = 8, b"", b"", b""
    while i < len(png):
        n, t = struct.unpack(">I", png[i:i + 4])[0], png[i + 4:i + 8]
        body = png[i + 8:i + 8 + n]
        idat += body if t == b"IDAT" else b""
        plte, trns = (body, trns) if t == b"PLTE" else (plte, body) if t == b"tRNS" else (plte, trns)
        i += 12 + n
    raw, bpp = zlib.decompress(idat), (1 if kind == 3 else 4)
    def at(x, y):
        c, r = round(x * (w - 1)), round((1 - y) * (h - 1))
        px = raw[r * (w * bpp + 1) + 1 + c * bpp:r * (w * bpp + 1) + 1 + (c + 1) * bpp]
        if kind == 3:
            k = px[0]
            return tuple(plte[3 * k:3 * k + 3]) + (trns[k] if k < len(trns) else 255,)
        return tuple(px)
    return at, [at(x / (w - 1), 1 - r / (h - 1)) for r in range(0, h, 7) for x in range(0, w, 7)]
for z, kw, pts in (([[nan, 1], [2, 3]], dict(levels=[1, 2, 3], corner_mask=False), [(0.9, 0.9)]),
                   ([[-10, 10], [-10, 10]], dict(levels=[-10, 10], norm="symlog"), [(0.5, 0.5)]),
                   ([[-5, 5], [-5, 5]], dict(levels=[-5, -2, 0, 2, 5], norm=TwoSlopeNorm(vcenter=0, vmin=-1, vmax=1)), [(0.1, 0.5), (0.9, 0.5)]),
                   ([[-1, 1], [1, 1]], dict(levels=[1, 10, 100], norm=LogNorm()), [(0.9, 0.9)]),
                   ([[.1, 1000], [.1, 1000]], dict(levels=[1, 10, 100], norm=LogNorm(1, 1), extend="both"), [(0.02, 0.5), (0.98, 0.5)])):
    fig, ax = plt.subplots()
    ax.contourf(z, **kw)
    at = picture(fig)[0]
    print([at(x, y)[:3] if at(x, y)[3] else None for x, y in pts])
    plt.close(fig)
fig, ax = plt.subplots()
ax.contourf([[.1, .1], [.1, .1]], levels=[0, .1, 1], colors=["#ff0000", "#0000ff"])
print(sorted(set(picture(fig)[1])))
fig, ax = plt.subplots()
cs = ax.contourf([[0, 2], [0, 2]], levels=[0, 1, 2], norm=BoundaryNorm([0, 1, 2], 2), cmap=ListedColormap([(1, 0, 0, .25), (0, 0, 1, .5)]))
print(fig.colorbar(cs).ax._prims[0].options.get("colors"))`]);
  assert.equal(out, "[None]\n[(33, 145, 140)]\n[(68, 1, 84), (253, 231, 37)]\n[(59, 82, 139)]\n[(68, 1, 84), (68, 1, 84)]\n" +
    "[(255, 0, 0, 255)]\n['rgba(255, 0, 0, 0.25)', 'rgba(0, 0, 255, 0.5)']\n");
});
