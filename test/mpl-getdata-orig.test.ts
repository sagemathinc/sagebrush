import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Line2D.get_xdata/get_ydata with orig (test/mpl_getdata_orig_cases.py), against what Matplotlib 3.11.1 printed for the
// same program (CPython 3.14.10, NumPy 2.5.1): orig=True and orig=False, positional and keyword, after plot, plot with y
// only and the setters, NaN and infinities kept, an axhline's line, and orig=False broadcasting
// x and y (a single value repeated, NumPy's shape-mismatch error) with Matplotlib's cache (a coordinate made again only once set, or
// after a draw).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "nonfinite y (['0.0', '1.0'], ['nan', 'inf'], ['0.0', '1.0'], ['nan', 'inf'], ['0.0', '1.0'], ['nan', 'inf'])\nplain (['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'], ['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'], ['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'])\ny only (['0.0', '1.0'], ['7.0', '8.0'], ['0.0', '1.0'], ['7.0', '8.0'], ['0.0', '1.0'], ['7.0', '8.0'])\nafter set_ydata (['0.0', '1.0'], ['-inf', '2.0'], ['0.0', '1.0'], ['-inf', '2.0'], ['0.0', '1.0'], ['-inf', '2.0'])\nafter set_data (['5.0', '6.0'], ['7.0', 'nan'], ['5.0', '6.0'], ['7.0', 'nan'], ['5.0', '6.0'], ['7.0', 'nan'])\ndefault unchanged (['0.0', '1.0'], ['2.0', '3.0'])\naxhline orig (['0.0', '1.0'], ['0.5', '0.5'])\norig=False one x [['7.0'], ['3.0', '4.0', '5.0'], ['7.0', '7.0', '7.0'], ['3.0', '4.0', '5.0']]\norig=False one y [['1.0', '2.0', '3.0'], ['9.0'], ['1.0', '2.0', '3.0'], ['9.0', '9.0', '9.0']]\norig=False lengths 3 and 2 [['1.0', '2.0', '3.0'], ['9.0', '10.0'], 'ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (3,) and arg 1 with shape (2,).', 'ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (3,) and arg 1 with shape (2,).']\norig an array 'ValueError: The truth value of an array with more than one element is ambiguous. Use a.any() or a.all()'\ncached x after a new y [['7.0'], ['3.0', '4.0', '5.0'], ['7.0'], ['3.0', '4.0', '5.0']]\nx read before and after y [['7.0'], ['3.0', '4.0', '5.0'], ['7.0', '7.0', '7.0']]\nswapped [['7.0'], ['3.0', '4.0', '5.0'], ['7.0', '7.0', '7.0']]\nx after an incompatible y (None, ['1.0', '2.0', '3.0'])\nx after a new y and savefig ['7.0', '7.0', '7.0']\nx after a new y and canvas.draw ['7.0', '7.0', '7.0']\n";

test("Line2D get_xdata/get_ydata accept orig, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_getdata_orig_cases.py"]), expected);
});
