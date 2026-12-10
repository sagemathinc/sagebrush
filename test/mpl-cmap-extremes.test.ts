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
