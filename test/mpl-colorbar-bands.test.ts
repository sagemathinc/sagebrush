import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("colorbars are Matplotlib 3.11.1's: a BoundaryNorm's bands, boundaries= and values=, a contour set's levels, extensions, the side of the ticks, the range", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_colorbar_bands.py")], { encoding: "utf8" }).split("\n");
  const want = readFileSync(join(TEST, "mpl_colorbar_bands.out"), "utf8").split("\n");
  assert.equal(got.length, want.length);
  // (every line as it is but the lengths of a bar's colors, pixels, each within 6: outlines and antialiasing)
  const length = /(?<=\['#[0-9a-f]{6}', )\d+/g;
  want.forEach((line, i) => {
    assert.equal(got[i].replace(length, "n"), line.replace(length, "n"));
    const have = got[i].match(length) || [];
    (line.match(length) || []).forEach((n, k) => assert.ok(Math.abs(Number(n) - Number(have[k])) <= 6, `${got[i]}, Matplotlib ${line}`));
  });
});

test("a float32 image with a colorbar's limits around its one value is colored in float32, missing cells left out", () => {
  // (Matplotlib 3.11.1 draws the cells of 1 black, in float32 at exactly 1/2 of 0.9 to 1.1; in doubles it is just below)
  const code = `
import io
import numpy as np
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
for kw in ({"boundaries": [0, 1, 2]}, {}):
    for A in ([[1, np.nan], [np.nan, 1]], [[1, 1], [1, 1]]):
        fig, ax = plt.subplots()
        im = ax.imshow(np.array(A, dtype=np.float32), cmap=ListedColormap(["white", "black"]))
        fig.colorbar(im, **kw)
        fig.savefig(io.BytesIO(), format="svg")
        print(["black" if p[:3] == [0, 0, 0] and p[3] else "none" if not p[3] else p for p in im._prim._px.reshape(4, 4).tolist()])
`;
  const cells = "['black', 'none', 'none', 'black']\n['black', 'black', 'black', 'black']\n";
  assert.equal(execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8" }), cells + cells);
});

test("a colorbar's limits, scale, autoscaling and ticks after calls on its Axes are Matplotlib 3.11.1's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_colorbar_limits_cases.py")], { encoding: "utf8" }).split("\n");
  assert.deepEqual(got, readFileSync(join(TEST, "mpl_colorbar_limits_cases.out"), "utf8").split("\n"));
});
