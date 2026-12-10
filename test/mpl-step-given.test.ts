import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.step's arguments and data (test/mpl_step_given_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1), and its markevery as drawn.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "empty format [['1']]\nempty format, two groups [['1', '2'], ['3', '4']]\n2**53 + 1 [['9007199254740993']]\nDecimals [['0.1', '0.2']]\nFractions [['1/3', '2/3']]\nx read back ['9007199254740993', '9007199254740995']\n";

test("step reads an empty format as the format and gives back its values exactly, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_step_given_cases.py"]), expected);
});

test("step's markevery draws the markers it keeps: every 2nd of 4, a slice, a list, a mask; a fraction refused", () => {
  // (Matplotlib 3.11.1 draws 2 markers for markevery=2 on 4 points; the others as its markevery reads them)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
def count(**kw):
    fig, ax = plt.subplots()
    p = ax.step([0, 1, 2, 3], [0, 1, 0, 1], "o", **kw)[0]._prim
    plt.close(fig)
    return len(p.marker_xs)
print(count(), count(markevery=2), count(markevery=(1, 2)), count(markevery=slice(0, 3)), count(markevery=[0, 3]),
      count(markevery=[True, False, False, True]))
try:
    count(markevery=0.5)
except NotImplementedError:
    print("refused")`]);
  assert.equal(out, "4 2 2 3 2 2\nrefused\n");
});
