import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The scatter rows of #18009 (test/mpl_scatter_seq_rows_cases.py, its cases from #7081's test/mpl_scatter_color_sequences.py),
// against what Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): (color, alpha) pairs one
// per point as color= or edgecolors= refused, as Matplotlib's _combine_masks makes them an array of strings; the edges
// named one per point of the points left out of a mapped scatter transparent black (not for 3 or 4 points, which
// Matplotlib unmasks); color= a UserList of colors.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "color alpha pairs ValueError\nedge alpha pairs ValueError\ncolor alpha pairs, message ValueError RGBA sequence should have length 3 or 4\nedge alpha pairs, message ValueError RGBA sequence should have length 3 or 4\nedge alpha pairs, mapped ValueError RGBA sequence should have length 3 or 4\nedge alpha pairs, three points [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]]\ncolor alpha pairs, marker x [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]]\nevery point left out [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]]\nevery point left out, faces [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]]\npoints left out, one of two [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0]]\npoints left out, alpha [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]]\npoints left out, rgb rows [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\npoints left out, three of three [[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\npoints left out, one of four [[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]]\npoints left out, one of five [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0], [0.75, 0.0, 0.75, 1.0]]\npoints left out, position, two [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]]\npoints left out, plotnonfinite [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\npoints left out, plotnonfinite, position [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]]\npoints left out, string array [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]]\nUserList color [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\n";

test("scatter's (color, alpha) pairs in a color sequence, the edges of points left out, a UserList of colors as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_scatter_seq_rows_cases.py"]), expected);
});
