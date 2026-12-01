// Audit B1080, Python mode: NumPy concatenation, matplotlib's plot and axis limits, CPython's argument order (int, list.pop).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
type Row = [string, string[]];

function python(item: number, args: string[], setup: string, rows: Row[]) {
  test(`B1080 #${item} ${setup}`, () => {
    const source = setup + "\nimport warnings, json\n" + rows.map(([expr]) => [
      "with warnings.catch_warnings(record=True) as recorded:",
      "    warnings.simplefilter('always')",
      "    try:",
      `        result = ['ok', repr(${expr})]`,
      "    except Exception as err:",
      "        result = [type(err).__name__, str(err)]",
      "    result.extend(w.category.__name__ + ': ' + str(w.message) for w in recorded)",
      "print(json.dumps(result))",
    ].join("\n")).join("\n");
    const run = spawnSync(process.execPath, [cli, ...args, "-c", source], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(run.stdout.trimEnd().split("\n").map((line) => JSON.parse(line)), rows.map(([, expected]) => expected));
  });
}

// NumPy 2.5.1
const concatSize = (dim: number, first: number, i: number, size: number) =>
  ["ValueError", `all the input array dimensions except for the concatenation axis must match exactly, but along dimension ${dim}, the array at index 0 has size ${first} and the array at index ${i} has size ${size}`];

python(1, [], "import numpy as np", [
  ["np.concatenate(([[1,2]],[[3]])).tolist()", concatSize(1, 2, 1, 1)],
  ["np.concatenate((np.array([['a','b']]),[['c']])).tolist()", concatSize(1, 2, 1, 1)],
  ["np.concatenate((np.array([[1,2]],dtype=object),[[3]])).tolist()", concatSize(1, 2, 1, 1)],
  ["np.concatenate(([[1,2]],[[3,4]],[[5]]),axis=-2).tolist()", concatSize(1, 2, 2, 1)],
  ["np.concatenate(([[1,2]],[[3,4]],[5])).tolist()", ["ValueError",
    "all the input arrays must have same number of dimensions, but the array at index 0 has 2 dimension(s) and the array at index 2 has 1 dimension(s)"]],
  ["np.concatenate((np.zeros((0,0)),np.zeros((0,1)))).tolist()", concatSize(1, 0, 1, 1)],
  ["np.concatenate((np.zeros((0,0)),np.zeros((0,1))),axis=-1).shape", ["ok", "(0, 1)"]],
  ["np.concatenate((np.zeros((0,0)),np.zeros((0,1))),axis=None).shape", ["ok", "(0,)"]],
]);

// matplotlib 3.11.2
python(2, [], "import matplotlib.pyplot as plt", [
  ["len(plt.plot([],[0]))", ["ValueError", "x and y must have same first dimension, but have shapes (0,) and (1,)"]],
  ["len(plt.plot([0],[]))", ["ValueError", "x and y must have same first dimension, but have shapes (1,) and (0,)"]],
  ["len(plt.plot([],[]))", ["ok", "1"]],
]);
python(3, [], "import matplotlib.pyplot as plt", [
  ["plt.xlim(0,float('inf'))", ["ValueError", "Axis limits cannot be NaN or Inf"]],
  ["plt.ylim(float('nan'),1)", ["ValueError", "Axis limits cannot be NaN or Inf"]],
  ["tuple(float(x) for x in plt.xlim(0,1))", ["ok", "(0.0, 1.0)"]],
]);

// CPython 3.14.10
python(13, [], "", [
  ["int(0,1)", ["ValueError", "int() base must be >= 2 and <= 36, or 0"]],
  ["int(0,2)", ["TypeError", "int() can't convert non-string with explicit base"]],
  ["[].pop([])", ["TypeError", "'list' object cannot be interpreted as an integer"]],
  ["[].pop()", ["IndexError", "pop from empty list"]],
]);
