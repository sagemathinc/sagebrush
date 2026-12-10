import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's colormap extremes (#5201): set_under, set_over, set_bad and get_* (test/mpl_cmap_extremes_cases.py,
// against what CPython with matplotlib printed: test/mpl-oracle.json), and the colors drawn with them: a colorbar's
// extension triangles and contourf's regions beyond its levels.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("set_under, set_over and set_bad as matplotlib's: lookup, get_*, bytes, alpha, empty tables (test/mpl_cmap_extremes_cases.py)", () => {
  assert.equal(run([TEST + "mpl_cmap_extremes_cases.py"]), oracle["mpl_cmap_extremes_cases.py"]);
});

test("a colorbar's extension triangles and contourf's extended regions take the colormap's under and over colors", () => {
  // (Matplotlib 3.11.1: cb._extend_patches' face colors and alpha; cs.get_facecolor() for contourf, its regions below
  // and above the levels first and last (here the palette of bytes Sagebrush draws them with))
  const out = run(["-c", `import matplotlib.pyplot as plt, re
from matplotlib.colors import ListedColormap
def tips(fig):
    return re.findall(r'<path d="M[\\d. ]+L[\\d. ]+L[\\d. ]+Z" fill="(#[0-9a-f]{6})"(?: fill-opacity="([\\d.]+)")?/>', fig._svg())
c = ListedColormap(['blue', 'red']); c.set_under('orange'); c.set_over('green')
fig, ax = plt.subplots(); fig.colorbar(ax.imshow([[0, 10]], cmap=c), extend='both'); print("imshow", tips(fig))
fig, ax = plt.subplots(); cs = ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], cmap=c, extend='both')
fig.colorbar(cs); print("contourf", cs._lut, tips(fig))
c2 = ListedColormap(['blue', 'red']); c2.set_under('orange', alpha=.5)
fig, ax = plt.subplots(); fig.colorbar(ax.imshow([[0, 10]], cmap=c2), extend='min'); print("under alpha", tips(fig))
fig, ax = plt.subplots(); print("contourf under alpha", ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], cmap=c2, extend='both')._lut)
fig, ax = plt.subplots(); print("contour alpha", ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], cmap=c2, extend='min', alpha=.25)._lut)
fig, ax = plt.subplots(); print("viridis", ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], extend='both')._lut)`]);
  assert.equal(out, [
    "imshow [('#ffa500', ''), ('#008000', '')]",
    // (#ffa500, #0000ff, #ff0000, #008000)
    "contourf [(255, 165, 0, 255), (0, 0, 255, 255), (255, 0, 0, 255), (0, 128, 0, 255)] [('#ffa500', ''), ('#008000', '')]",
    "under alpha [('#ffa500', '0.5')]",
    "contourf under alpha [(255, 165, 0, 128), (0, 0, 255, 255), (255, 0, 0, 255), (255, 0, 0, 255)]",
    // (an alpha of the contour set's own replaces the under color's; the region above not drawn: extend='min')
    "contour alpha [(255, 165, 0, 64), (0, 0, 255, 64), (255, 0, 0, 64), (0, 0, 0, 0)]",
    // (the defaults are the colormap's first and last colors (#440154, #fde725), not the outer bands' (#3b528b, #5ec962))
    "viridis [(68, 1, 84, 255), (59, 82, 139, 255), (94, 201, 98, 255), (253, 231, 37, 255)]",
  ].join("\n") + "\n");
});

test("extension colors as matplotlib's: through the norm (clip, values=, vmin and vmax), read when drawn, a subclass's lookup", () => {
  // (review round 1 of #9523; Matplotlib 3.11.1's cb._extend_patches and cs.get_facecolor(), the regions below and
  // above the levels first and last)
  const out = run(["-c", `import warnings; warnings.simplefilter("ignore")
import matplotlib.pyplot as plt, numpy as np, re
from matplotlib.colors import ListedColormap, Normalize, BoundaryNorm
def tips(fig):
    return re.findall(r'<path d="M[\\d. ]+L[\\d. ]+L[\\d. ]+Z" fill="(#[0-9a-f]{6})"', fig._svg())
def regions(cs):
    return ["#%02x%02x%02x" % c[:3] for c in cs._lut]
def ex():
    c = ListedColormap(['blue', 'red']); c.set_under('orange'); c.set_over('magenta'); return c
Z, L = [[0, 1], [2, 3]], [.5, 1.5, 2.5]
class Rev(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        if hasattr(X, "dtype") and X.dtype.kind in "iu" or isinstance(X, int):
            X = self.N - 1 - np.asarray(X)
        return super().__call__(X, alpha, bytes)
fig, ax = plt.subplots(); fig.colorbar(ax.imshow([[0, 1]], cmap=Rev(['blue', 'red'])), extend='both'); print("subclass", tips(fig))
for lab, kw, ckw in [("clip", dict(norm=Normalize(0, 1, clip=True)), {}), ("boundary clip", dict(norm=BoundaryNorm([0, .5, 1], 2, clip=True)), {}),
                     ("values", dict(norm=Normalize(0, 1)), dict(values=[.1, .3, .7, .9])), ("boundary", dict(norm=BoundaryNorm([0, .5, 1], 2)), {})]:
    fig, ax = plt.subplots(); fig.colorbar(ax.imshow([[0, 1]], cmap=ex(), **kw), extend='both', **ckw); print(lab, tips(fig))
c = ex(); fig, ax = plt.subplots(); cs = ax.contourf(Z, levels=L, cmap=c, extend='both')
c.set_under('yellow'); c.set_over('green'); fig.colorbar(cs); t = tips(fig)
print("changed", regions(cs), t)
c = ListedColormap(['blue', 'red']); c.set_under('orange'); c.set_over((np.nan, 0, 0, 1))
fig, ax = plt.subplots(); print("unused NaN over", regions(ax.contourf(Z, levels=L, cmap=c, extend='min'))[:3])
for lim in ((-1e280, 1e280), (1.2, 1.8)):
    fig, ax = plt.subplots(); cs = ax.contourf(Z, levels=L, cmap=ex(), extend='both', vmin=lim[0], vmax=lim[1]); fig.colorbar(cs); print(lim, regions(cs), tips(fig))
from matplotlib.colors import Colormap
f = Colormap('custom', N=1); f.set_over('orange'); print("fallback", f(2.0) == tuple(f.get_over()))`]);
  assert.equal(out, [
    "subclass ['#0000ff', '#ff0000']",
    "clip ['#0000ff', '#ff0000']",
    "boundary clip ['#0000ff', '#ff0000']",
    "values ['#0000ff', '#ff0000']",
    "boundary ['#ffa500', '#ff00ff']",
    "changed ['#ffff00', '#0000ff', '#ff0000', '#008000'] ['#ffff00', '#008000']",
    "unused NaN over ['#ffa500', '#0000ff', '#ff0000']",
    "(-1e+280, 1e+280) ['#ff0000', '#ff0000', '#ff0000', '#ff0000'] ['#ff0000', '#ff0000']",
    "(1.2, 1.8) ['#ffa500', '#ffa500', '#ff00ff', '#ff00ff'] ['#ffa500', '#ff00ff']",
    // (Sagebrush's own: a bare Colormap by a name it has no table for draws matplotlib's default; its getters agree)
    "fallback True",
  ].join("\n") + "\n");
});

test("contourf's picture takes the colormap's extremes as they are when drawn", () => {
  // (the palette in the PNG drawn: set_under after contourf changes it, as matplotlib draws the lut at draw time)
  const out = run(["-c", `import warnings; warnings.simplefilter("ignore")
import matplotlib.pyplot as plt, re, base64, zlib
from matplotlib.colors import ListedColormap
c = ListedColormap(['blue', 'red']); c.set_under('orange')
fig, ax = plt.subplots(); ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], cmap=c, extend='min')
def palette():
    png = base64.b64decode(re.findall(r'href="data:image/png;base64,([^"]+)"', fig._svg())[0])
    i = png.index(b"PLTE"); n = int.from_bytes(png[i - 4:i], "big")
    return png[i + 4:i + 4 + n][:3].hex()
a = palette(); c.set_under('yellow'); print(a, palette())`]);
  assert.equal(out, "ffa500 ffff00\n");
});
