import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// imshow with a colormap object, not a name: its pixels as matplotlib's (test/mpl_imshow_cmap_cases.py, against
// matplotlib 3.11.2's imshow: im.to_rgba(im.get_array(), bytes=True), the colors it stores and draws; NaN and
// +-inf, which it masks, transparent).  A custom map's color with alpha
// below 1 once raised (its drawing color, a CSS rgba() string, was parsed as a matplotlib color), and a custom map
// was sampled at 256 points rather than looked up in its own N colors.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "listed translucent [[[255, 0, 0, 255], [0, 255, 0, 127], [0, 0, 0, 0]], [[0, 0, 255, 255], [255, 0, 0, 255], [0, 0, 255, 255]]]\nfrom_list rgba N=5 [[[255, 0, 0, 51], [127, 0, 127, 153], [0, 0, 0, 0]], [[0, 0, 255, 255], [191, 0, 63, 102], [0, 0, 255, 255]]]\nsegments [[[0, 0, 0, 255], [255, 127, 0, 255], [0, 0, 0, 0]], [[255, 255, 127, 255], [85, 42, 0, 255], [255, 212, 170, 255]]]\nviridis object [[[68, 1, 84, 255], [32, 144, 140, 255], [0, 0, 0, 0]], [[253, 231, 36, 255], [58, 82, 139, 255], [121, 209, 81, 255]]]\njet object [[[0, 0, 127, 255], [124, 255, 121, 255], [0, 0, 0, 0]], [[127, 0, 0, 255], [0, 128, 255, 255], [255, 103, 0, 255]]]\ninfinities [[[255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 255, 255]], [[0, 0, 0, 0], [0, 255, 0, 127], [0, 0, 0, 0]]]\ninfinities viridis [[[68, 1, 84, 255], [0, 0, 0, 0], [253, 231, 36, 255]], [[0, 0, 0, 0], [32, 144, 140, 255], [0, 0, 0, 0]]]\nconstant viridis [[[68, 1, 84, 255], [68, 1, 84, 255]], [[68, 1, 84, 255], [68, 1, 84, 255]]]\nconstant listed [[[255, 0, 0, 255], [255, 0, 0, 255]], [[255, 0, 0, 255], [255, 0, 0, 255]]]\none finite [[[0, 0, 0, 0], [0, 0, 0, 0], [68, 1, 84, 255]]]\nequal vmin vmax [[[68, 1, 84, 255], [68, 1, 84, 255], [68, 1, 84, 255]]]\n";

test("imshow with a colormap object draws matplotlib's pixels: custom tables with alpha, built-in tables exact", () => {
  assert.equal(run([TEST + "mpl_imshow_cmap_cases.py"]), expected);
});
