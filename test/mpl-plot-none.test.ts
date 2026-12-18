import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// plot with None among the coordinates (test/mpl_plot_none_cases.py), against what Matplotlib 3.11.1 printed for the
// same program (CPython 3.14.10, NumPy 2.5.1): the line reads back the None as given and the axis limits leave it out;
// a ragged x or y (at any depth, before any line is drawn) and an x given as None are refused with Matplotlib's ValueError;
// a 0-d array is a value, alone or in a list; an array-like read through __array__; a list holding itself refused.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "y None inf [(['0.0', '1.0', '2.0'], ['0.0', None, 'inf']), (-0.055, 0.055), (-0.055, 0.055)]\ny None first [(['0.0', '1.0', '2.0'], [None, '1.0', '2.0']), (0.95, 2.05), (0.95, 2.05)]\ny all None [(['0.0', '1.0'], [None, None]), (-0.055, 0.055), (-0.055, 0.055)]\nx None [(['0.0', None, '2.0'], ['1.0', '2.0', '3.0']), (-0.1, 2.1), (0.9, 3.1)]\ny only [(['0.0', '1.0', '2.0'], ['3.0', None, '5.0']), (-0.1, 2.1), (2.9, 5.1)]\nmarker only [(['0.0', '1.0', '2.0'], ['1.0', None, '3.0']), (-0.1, 2.1), (0.9, 3.1)]\nobject array [(['0.0', '1.0', '2.0'], ['1.0', None, '3.0']), (-0.1, 2.1), (0.9, 3.1)]\n2-D y [(['0.0', '1.0'], ['1.0', '2.0']), (['0.0', '1.0'], [None, '3.0']), (-0.05, 1.05), (0.9, 3.1)]\ntuple [(['0.0', '1.0', '2.0'], ['1.0', None, '2.0']), (-0.1, 2.1), (0.95, 2.05)]\nragged y ['ValueError: Input could not be cast to an at-least-1D NumPy array', (0.0, 1.0), (0.0, 1.0)]\nragged y pair ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nragged x pair ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nragged numbers ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nragged tuple ['ValueError: Input could not be cast to an at-least-1D NumPy array', (0.0, 1.0), (0.0, 1.0)]\nragged object array ['ValueError: setting an array element with a sequence.', (0.0, 1.0), (0.0, 1.0)]\nrows of different lengths ['ValueError: Input could not be cast to an at-least-1D NumPy array', (0.0, 1.0), (0.0, 1.0)]\nragged second group ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nx None ['ValueError: x, y, and format string must not be None', (0.0, 1.0), (0.0, 1.0)]\nx None second group ['ValueError: x, y, and format string must not be None', (0.0, 1.0), (0.0, 1.0)]\n0-d None [(['0.0'], [None]), (-0.055, 0.055), (-0.055, 0.055)]\n0-d None x [([None], ['5.0']), (-0.055, 0.055), (-0.055, 0.055)]\n0-d None y [(['5.0'], [None]), (-0.055, 0.055), (-0.055, 0.055)]\n0-d array in a list [(['0.0', '1.0'], ['1.0', '2.0']), (-0.05, 1.05), (0.95, 2.05)]\n0-d arrays in a list [(['0.0', '1.0'], ['1.0', '2.0']), (-0.05, 1.05), (0.95, 2.05)]\nnested ragged ['ValueError: Input could not be cast to an at-least-1D NumPy array', (0.0, 1.0), (0.0, 1.0)]\nnested ragged pair ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 2 dimensions. The detected shape was (2, 2) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nragged at depth 3 ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 2 dimensions. The detected shape was (2, 2) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nragged 1-d arrays ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\narray-like list [(['0.0', '1.0'], ['1.0', '2.0']), (-0.05, 1.05), (0.95, 2.05)]\narray-like list pair [(['0.0', '1.0'], ['1.0', '2.0']), (-0.05, 1.05), (0.95, 2.05)]\nlist holding itself ['ValueError: Input could not be cast to an at-least-1D NumPy array', (0.0, 1.0), (0.0, 1.0)]\nlist holding itself pair ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\nshared rows, depth 26 ['ValueError: Input could not be cast to an at-least-1D NumPy array', (0.0, 1.0), (0.0, 1.0)]\nshared rows, depth 26 pair ['ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.', (0.0, 1.0), (0.0, 1.0)]\n";

test("plot keeps a None among the coordinates, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_plot_none_cases.py"]), expected);
});

test("a None coordinate is drawn as a gap in the line, as a NaN is", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
for v in (None, float("nan")):
    plt.figure()
    plt.plot([0, 1, 2, 3], [0, 1, v, 3])
    print(re.findall(r'<path d="([^"]*)"[^>]*stroke="#1f77b4"', plt.gcf()._svg()))`]);
  const [none, nan] = out.trim().split("\n");
  assert.equal(none, nan);
  assert.equal((none.match(/M/g) || []).length, 2);
});

test("ragged rows sharing nested rows are refused at once, each shared row looked at once", () => {
  // (counted, not timed: each row is a list subclass counting the times it is iterated; 15 distinct rows and 2**14
  // paths to the innermost, so a walk looking at a shared row once per path iterates 2**15 - 1 times, one looking at
  // each row once, 15)
  const depth = 14;
  const out = run(["-c", `import matplotlib.pyplot as plt
visits = [0]
class Row(list):
    def __iter__(self):
        visits[0] += 1
        return list.__iter__(self)
deep = Row([1])
for _ in range(${depth}):
    deep = Row([deep, deep])
for args in (([[], deep],), ([0, 1], [[], deep])):
    visits[0] = 0
    try:
        plt.plot(*args)
        print("drawn", visits[0])
    except ValueError:
        print("ValueError", visits[0])`]);
  const lines = out.trim().split("\n");
  assert.equal(lines.length, 2, out);
  for (const line of lines) {
    const [kind, visits] = line.split(" ");
    assert.equal(kind, "ValueError", out);
    assert.ok(Number(visits) <= 4 * depth, `nested rows iterated ${visits} times at depth ${depth}: ${out}`);
  }
});

test("an int too large for a float is refused by plot, before any line is made, as Matplotlib's", () => {
  // (Matplotlib 3.11.1 raises OverflowError in plot itself; the axes keep their empty limits)
  const out = run(["-c", `import matplotlib.pyplot as plt
for args in ((10**400,), (10**400, 1), (1, 10**400), ([0, 1], [1, 10**400])):
    fig, ax = plt.subplots()
    try:
        ax.plot(*args)
        print("drawn")
    except OverflowError as e:
        print("OverflowError:", e, ax.get_xlim(), ax.get_ylim())
    plt.close(fig)`]);
  assert.equal(out, "OverflowError: int too large to convert to float (np.float64(0.0), np.float64(1.0)) (np.float64(0.0), np.float64(1.0))\n".repeat(4));
});

test("an int subclass whose __float__ raises is plotted by its value, as Matplotlib's: the overflow check doesn't call it", () => {
  // (Matplotlib 3.11.1 returns one line for each: NumPy converts the int by its value)
  const out = run(["-c", `import matplotlib.pyplot as plt
class T(int):
    def __float__(self):
        raise ValueError("float unavailable")
for args in ((T(7),), (T(7), 1)):
    fig, ax = plt.subplots()
    try:
        print(len(ax.plot(*args)))
    except Exception as e:
        print(type(e).__name__, e)
    plt.close(fig)`]);
  assert.equal(out, "1\n1\n");
});
