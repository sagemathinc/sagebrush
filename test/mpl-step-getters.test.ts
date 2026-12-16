import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The lines step returns (test/mpl_step_getters_cases.py), against what Matplotlib 3.11.1 printed for the same program
// (CPython 3.14.10, NumPy 2.5.1): get_xdata and get_ydata read back the data as given (Matplotlib's drawstyle draws the
// steps), for where='pre' and 'post', a format string, NaN and infinities, after the setters, a 2-D y or x and y (a line per column),
// a one-column x broadcast against a 2-D y, a non-finite value or a boolean in a 2-D y column, the limits held after
// the setters, dates and Decimals in a 2-D array read back as given, and pyplot.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "post (['0.0', '1.0', '2.0'], ['5.0', '4.0', '3.0'])\npre (['0.0', '1.0', '2.0'], ['5.0', '4.0', '3.0'])\npre explicit (['0.0', '1.0', '2.0'], ['5.0', '4.0', '3.0'])\nnonfinite (['0.0', '1.0', '2.0'], ['1.0', 'nan', 'inf'])\nformat string (['0.0', '1.0', '2.0', '3.0'], ['1.0', '2.0', '1.0', '2.0'])\nlines returned 1\nset_ydata (['0.0', '1.0', '2.0'], ['9.0', '8.0', '7.0'])\nset_xdata (['10.0', '20.0', '30.0'], ['5.0', '4.0', '3.0'])\nset_data (['1.0', '2.0'], ['3.0', '4.0'])\npyplot (['0.0', '1.0', '2.0'], ['2.0', '1.0', '0.0'])\n2-D y [(['0.0', '1.0', '2.0'], ['1.0', '2.0', '3.0']), (['0.0', '1.0', '2.0'], ['10.0', '20.0', '30.0']), (['0.25', '1.25', '2.25'], ['1.0', '2.0', '3.0']), (-0.45, 31.45)]\n2-D x and y [(['0.0', '1.0', '2.0'], ['1.0', '2.0', '3.0']), (['10.0', '20.0', '30.0'], ['10.0', '20.0', '30.0']), (['0.0', '1.0', '2.0'], ['4.0', '5.0', '6.0']), (-1.5, 31.5)]\none-column x [(['0.0', '1.0', '2.0'], ['1.0', '2.0', '3.0']), (['0.0', '1.0', '2.0'], ['10.0', '20.0', '30.0'])]\n2-D y inf [(['0.0', '1.0', '2.0'], ['1.0', '2.0', '3.0']), (['0.0', '1.0', '2.0'], ['10.0', 'inf', '30.0']), (-0.45, 31.45)]\n2-D y nan [(['0.0', '1.0', '2.0'], ['nan', '2.0', '3.0']), (['0.0', '1.0', '2.0'], ['10.0', '20.0', '30.0']), (0.6, 31.4)]\n2-D y bool (['0.0', '1.0'], ['1.0', 'inf'])\nheld ylim (-0.055, 0.055)\nheld xlim (-0.055, 0.055)\n2-D date column ['datetime.date(2025, 1, 1)', 'datetime.date(2025, 1, 2)', 'datetime.date(2025, 1, 3)', '10.0', '20.0', '30.0', '4.0', '5.0', '6.0']\n2-D Decimal column [\"Decimal('0.10000000000000000002')\"]\n2-D Decimal NaN, set_ydata ['40.0', '50.0', '60.0']\n";

test("step lines read back their data as given, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_step_getters_cases.py"]), expected);
});

test("a step line set new data is still drawn as steps, pre and post, by each setter", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt
for where in ("pre", "post"):
    for how in ("x", "y", "data"):
        (l,) = plt.step([0, 1, 2], [5, 4, 3], where=where)
        if how == "x":
            l.set_xdata([10, 20, 30])
        elif how == "y":
            l.set_ydata([9, 8, 7])
        else:
            l.set_data([10, 20, 30], [9, 8, 7])
        print(where, how, l._prim.xs, l._prim.ys)
        plt.cla()`]);
  assert.equal(out, [
    "pre x [10.0, 10.0, 20.0, 20.0, 30.0] [5.0, 4.0, 4.0, 3.0, 3.0]",
    "pre y [0.0, 0.0, 1.0, 1.0, 2.0] [9.0, 8.0, 8.0, 7.0, 7.0]",
    "pre data [10.0, 10.0, 20.0, 20.0, 30.0] [9.0, 8.0, 8.0, 7.0, 7.0]",
    "post x [10.0, 20.0, 20.0, 30.0, 30.0] [5.0, 5.0, 4.0, 4.0, 3.0]",
    "post y [0.0, 1.0, 1.0, 2.0, 2.0] [9.0, 9.0, 8.0, 8.0, 7.0]",
    "post data [10.0, 20.0, 20.0, 30.0, 30.0] [9.0, 9.0, 8.0, 8.0, 7.0]",
  ].join("\n") + "\n");
});
