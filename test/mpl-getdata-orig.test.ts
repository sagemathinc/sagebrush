import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Line2D.get_xdata/get_ydata with orig (test/mpl_getdata_orig_cases.py), against what Matplotlib 3.11.1 printed for the
// same program (CPython 3.14.10, NumPy 2.5.1): orig=True and orig=False, positional and keyword, after plot, plot with y
// only and the setters, NaN and infinities kept, and an axhline's line.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "nonfinite y (['0.0', '1.0'], ['nan', 'inf'], ['0.0', '1.0'], ['nan', 'inf'], ['0.0', '1.0'], ['nan', 'inf'])\nplain (['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'], ['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'], ['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'])\ny only (['0.0', '1.0'], ['7.0', '8.0'], ['0.0', '1.0'], ['7.0', '8.0'], ['0.0', '1.0'], ['7.0', '8.0'])\nafter set_ydata (['0.0', '1.0'], ['-inf', '2.0'], ['0.0', '1.0'], ['-inf', '2.0'], ['0.0', '1.0'], ['-inf', '2.0'])\nafter set_data (['5.0', '6.0'], ['7.0', 'nan'], ['5.0', '6.0'], ['7.0', 'nan'], ['5.0', '6.0'], ['7.0', 'nan'])\ndefault unchanged (['0.0', '1.0'], ['2.0', '3.0'])\naxhline orig (['0.0', '1.0'], ['0.5', '0.5'])\n";

test("Line2D get_xdata/get_ydata accept orig, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_getdata_orig_cases.py"]), expected);
});
