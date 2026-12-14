import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// colorbar keeps the current Axes current (test/mpl_colorbar_gca_cases.py), against what Matplotlib 3.11.1 printed for
// the same program (CPython 3.14.10, NumPy 2.5.1): gca after fig.colorbar and plt.colorbar, where the next plt.plot goes,
// a colorbar Axes given, ax= another Axes, two colorbars, a subplot after.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "colorbar Axes made [True, True, 2, (-0.5, 10.525), (21.025, -0.5)]\npyplot colorbar [True, 2, (-0.5, 10.525), (21.025, -0.5)]\ncolorbar Axes given [True, False]\nax= another Axes [True, False, 3]\ntwo colorbars [True, 3]\nsubplot after [True, False]\n";

test("colorbar keeps the current Axes current, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_colorbar_gca_cases.py"]), expected);
});
