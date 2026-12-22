import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A line's setters keep the values as given (test/mpl_setter_given_cases.py), against what Matplotlib 3.11.1 printed
// for the same program (CPython 3.14.10, NumPy 2.5.1): Decimals, Fractions, integers, booleans and None read back as
// given; processed and drawn as floats (a NaN a gap), the limits held.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "y Decimal NaN, -Infinity [\"Decimal('NaN')\", \"Decimal('-Infinity')\"]\ny Decimal precise [\"Decimal('0.10000000000000000002')\", \"Decimal('2')\"]\nx Fraction ['Fraction(1, 3)', 'Fraction(2, 3)']\ny ints ['3', '4']\ny bools ['True', 'False']\ny NumPy ints ['3', '4']\ny tuple ['7', '8']\ny None ['None', '2.5']\nx None ['0', 'None']\nset_data Decimal ([\"Decimal('1')\", \"Decimal('2')\"], [\"Decimal('3')\", \"Decimal('4')\"])\ny Decimal processed ['0.5', 'nan']\ny Decimal limits [(-0.05, 1.05), (-0.05, 1.05)]\n";

test("a line's setters keep the values as given, as Matplotlib's getters read them back", () => {
  assert.equal(run([TEST + "mpl_setter_given_cases.py"]), expected);
});

test("a line set Decimals is drawn through them as floats, a Decimal NaN a gap as a float NaN is, by either setter", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
from decimal import Decimal
for axis in ("x", "y"):
    for vs in ([Decimal(1), Decimal("NaN"), Decimal(3), Decimal(4)], [1.0, float("nan"), 3.0, 4.0]):
        plt.figure()
        (l,) = plt.plot([0, 1, 2, 3], [0, 1, 2, 3])
        getattr(l, "set_" + axis + "data")(vs)
        print(re.findall(r'<path d="([^"]*)"[^>]*stroke="#1f77b4"', plt.gcf()._svg()))`]);
  const [xdec, xflt, ydec, yflt] = out.trim().split("\n");
  assert.equal(xdec, xflt);
  assert.equal(ydec, yflt);
  for (const path of [xdec, ydec]) {
    assert.ok(!path.includes("nan"), path);
    assert.equal((path.match(/M/g) || []).length, 2, path);
  }
});

test("a setter given values it refuses leaves the line as it was: a step line set new data after is still drawn", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
for bad, good in (("x", "y"), ("y", "x")):
    plt.figure()
    (line,) = plt.step([0, 1, 2, 3], [0, 1, 2, 3], where="post")
    try:
        getattr(line, "set_" + bad + "data")([[0, 1, 2, 3]])
    except TypeError:
        pass
    getattr(line, "set_" + good + "data")([3, 2, 1, 0])
    path = re.findall(r'<path d="([^"]*)"[^>]*stroke="#1f77b4"', plt.gcf()._svg())[0]
    print(path.count("M"), path.count("L"))`]);
  assert.equal(out, "1 6\n1 6\n");
});

test("a setter keeps the values as given before converting them, as matplotlib's: a value converted from the line's new data", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
for axis in "xy":
    paths = []
    for last in ("derived", 15):
        plt.figure()
        (line,) = plt.plot([0, 1, 2, 3], [0, 1, 2, 3])
        get = getattr(line, "get_" + axis + "data")
        class V:
            def __float__(self):
                return float(get()[0]) + 5.0
        getattr(line, "set_" + axis + "data")([10, 1, 2, V() if last == "derived" else last])
        paths.append(re.findall(r'<path d="([^"]*)"[^>]*stroke="#1f77b4"', plt.gcf()._svg())[0])
        print(axis, last, float(get(orig=False)[3]))
    print(paths[0] == paths[1])`]);
  assert.equal(out, "x derived 15.0\nx 15 15.0\nTrue\ny derived 15.0\ny 15 15.0\nTrue\n");
});

test("a setter given a column or row array keeps it as given and draws it flattened, as matplotlib's recache ravels it (#4006)", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
(line,) = plt.plot([0, 1], [0, 1])
line.set_xdata(np.array([[float("nan")], [float("inf")]]))
print(np.asarray(line.get_xdata()).shape, line.get_xdata())
paths = []
for xs, ys in (([0, 1, 2], [2, 1, 0]), (np.array([[0.0], [1.0], [2.0]]), [[2, 1, 0]])):
    plt.figure()
    (line,) = plt.plot([0, 1, 2], [0, 1, 2])
    line.set_data(xs, ys)
    print(np.asarray(line.get_xdata()).shape, np.asarray(line.get_ydata()).shape, line.get_xdata(orig=False), line.get_ydata(orig=False))
    paths.append(re.findall(r'<path d="([^"]*)"[^>]*stroke="#1f77b4"', plt.gcf()._svg())[0])
print(paths[0] == paths[1])`]);
  assert.equal(out, "(2, 1) [[nan], [inf]]\n(3,) (3,) [0.0, 1.0, 2.0] [2.0, 1.0, 0.0]\n(3, 1) (1, 3) [0.0, 1.0, 2.0] [2.0, 1.0, 0.0]\nTrue\n");
});

// Matplotlib 3.11.1's output for test/mpl_setter_rows_cases.py (CPython 3.14.10, NumPy 2.5.1).
const rowsExpected = "column of 2 against 3 set ok\ncolumn of 2 against 3 processed ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (2,) and arg 1 with shape (3,).\ncolumn of 2 against 3 svg ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (2,) and arg 1 with shape (3,).\ncolumn of 2 against 3 png ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (2,) and arg 1 with shape (3,).\nrow of 2 against 3 set ok\nrow of 2 against 3 processed ok\nrow of 2 against 3 svg ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (3,) and arg 1 with shape (2,).\nrow of 2 against 3 png ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape (3,) and arg 1 with shape (2,).\nragged column set ok\nragged column processed ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\nragged column svg ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\nragged column png ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\nragged rows set ok\nragged rows processed ok\nragged rows svg ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\nragged rows png ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\na value beside a row set ok\na value beside a row processed ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\na value beside a row svg ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\na value beside a row png ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.\ncolumn of 3 set ok\ncolumn of 3 processed ok\ncolumn of 3 svg ok\ncolumn of 3 png ok\n";

test("rows or columns that don't broadcast, or rows of different lengths, are matplotlib's error when processed or drawn, not a line of part of the data (#4006)", () => {
  assert.equal(run([TEST + "mpl_setter_rows_cases.py"]), rowsExpected);
});
