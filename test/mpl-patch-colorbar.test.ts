import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Patches, ScalarMappable, legend arguments, anchors, a figure's saved size and colorbars of one value, as matplotlib
// 3.11.1's (test/mpl_patch_colorbar_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json).
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("rotation_point, color= over facecolor=, open polygons, RGB arrays in to_rgba, set_anchor, savefig's dpi and a colorbar of one value are matplotlib's (test/mpl_patch_colorbar_cases.py)", () => {
  assert.equal(run([TEST + "mpl_patch_colorbar_cases.py"]), oracle["mpl_patch_colorbar_cases.py"]);
});

test("an image of one value is drawn in the colormap's middle once it has a colorbar, and an anchored Axes at its anchor", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, ax = plt.subplots()
im = ax.imshow([[5, 5]], cmap="gray")
print(im._prim._px.tolist())
fig.colorbar(im)
fig._svg(background=False)  # (its pixels are made again when it is drawn)
print(im._prim._px.tolist())
fig, ax = plt.subplots()
ax.set(xlim=(0, 1), ylim=(0, 1))
ax.set_aspect("equal", anchor="E")
ax.plot([0, 1], [0, 1])
x, w = re.search(r'<clipPath id="[^"]*"><rect x="([0-9.]+)" y="[0-9.]+" width="([0-9.]+)"', fig._svg(background=False)).groups()
print(round(float(x)), round(float(w)))
`]);
  assert.deepEqual(out.trim().split("\n"), ["[[[0, 0, 0, 255], [0, 0, 0, 255]]]", "[[[128, 128, 128, 255], [128, 128, 128, 255]]]", "206 370"]);
});
