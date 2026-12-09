import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// scatter's color= and edgecolors= as sequences of colors, one per point (#4050), read back and drawn
// (test/mpl_scatter_color_sequences.py): color= gives the same face and edge rows as c= with those colors (rows
// test/mpl-scatter-getters.test.ts checks against Matplotlib 3.11.1's), edgecolors= each point's own edge.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "color names True True\ncolor tuple True True\ncolor rgb array True True\nedgecolors names True True\nedgecolors rgb array [[0.0, 0.0, 1.0, 1.0]] True\none rgb [[0.0, 0.0, 1.0, 1.0]]\ndrawn [('#0000ff', '#ff0000'), ('#0000ff', '#008000'), ('#bfbf00', ''), ('#bf00bf', ''), ('#000000', '#ff0000'), ('#ffffff', '#008000'), ('rgba(0, 0, 255, 0.5)', 'rgba(255, 0, 0, 0.5)')]\n";

test("scatter's color= and edgecolors= take a sequence of colors, one per point", () => {
  assert.equal(run([TEST + "mpl_scatter_color_sequences.py"]), expected);
});
