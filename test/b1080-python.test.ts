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

// (the review's rows: CPython 3.14.10, matplotlib 3.11.2 with NumPy 2.5.1)
python(13, [], "", [
  ["int(base=1)", ["TypeError", "int() missing string argument"]],
  ["int(base=10)", ["TypeError", "int() missing string argument"]],
  ["int()", ["ok", "0"]],
  ["int(None, 10)", ["TypeError", "int() can't convert non-string with explicit base"]],
]);
python(3, [], "import numpy as np\nimport matplotlib.pyplot as plt", [
  ["(plt.xlim(-5, -3), tuple(float(v) for v in plt.xlim('0', '1')), tuple(float(v) for v in plt.xlim()))[1:]", ["ok", "((0.0, 1.0), (0.0, 1.0))"]],
  ["(plt.ylim(-5, -3), tuple(float(v) for v in plt.ylim('0', '1')), tuple(float(v) for v in plt.ylim()))[1:]", ["ok", "((0.0, 1.0), (0.0, 1.0))"]],
  ["plt.xlim(xmin=float('nan'))", ["ValueError", "Axis limits cannot be NaN or Inf"]],
  ["plt.gca().set_ylim(ymax=float('inf'))", ["ValueError", "Axis limits cannot be NaN or Inf"]],
  ["plt.xlim(np.array([-2.0, float('inf')]))", ["ValueError", "Axis limits cannot be NaN or Inf"]],
  ["tuple(float(v) for v in plt.xlim(np.array([-2.0, 3.0])))", ["ok", "(-2.0, 3.0)"]],
  ["tuple(float(v) for v in plt.xlim(xmin=-1.0, xmax=2.0))", ["ok", "(-1.0, 2.0)"]],
  ["plt.xlim(0, xmin=1)", ["TypeError", "Cannot pass both 'left' and 'xmin'"]],
  ["(plt.figure(), tuple(float(v) for v in plt.xlim(np.array(2.0))), tuple(float(v) for v in plt.xlim()))[1:]", ["ok", "((2.0, 1.0), (2.0, 1.0))"]],
  ["(plt.figure(), tuple(float(v) for v in plt.gca().set_ylim(np.array(float('nan')))), tuple(float(v) for v in plt.ylim()))[1:]", ["ok", "((-0.05, 0.05), (-0.05, 0.05))"]],
  ["plt.xlim(np.float64('nan'), 1)", ["ValueError", "Axis limits cannot be NaN or Inf"]],
]);
python(2, [], "import numpy as np\nimport matplotlib.pyplot as plt", [
  ["len(plt.plot(['a', 'b'], [1]))", ["ValueError", "x and y must have same first dimension, but have shapes (2,) and (1,)"]],
  ["len(plt.plot([[[1]], [[2]]], [[[3]]]))", ["ValueError", "x and y must have same first dimension, but have shapes (2, 1, 1) and (1, 1, 1)"]],
  ["len(plt.plot(np.zeros((2, 3)), np.zeros((3, 2))))", ["ValueError", "x and y must have same first dimension, but have shapes (2, 3) and (3, 2)"]],
  ["[tuple(float(v) for v in l.get_xdata()) + tuple(float(v) for v in l.get_ydata()) for l in plt.plot(range(2), [7, 9])]", ["ok", "[(0.0, 1.0, 7.0, 9.0)]"]],
  ["len(plt.plot(range(3), range(2)))", ["ValueError", "x and y must have same first dimension, but have shapes (3,) and (2,)"]],
]);
python(2, [], "import matplotlib.pyplot as plt\nfrom collections import defaultdict, deque\ndef keys_after_plot(d):\n    try:\n        plt.plot(d, [7, 9])\n    except ValueError:\n        pass\n    return sorted(d)", [
  ["plt.plot(defaultdict(int, {2: 100, 3: 200}), [7, 9])", ["ValueError", "x and y must have same first dimension, but have shapes (1,) and (2,)"]],
  ["keys_after_plot(defaultdict(int, {2: 100, 3: 200}))", ["ok", "[2, 3]"]],
  ["plt.plot([0, 1], b'34')", ["ValueError", "x and y must have same first dimension, but have shapes (2,) and (1,)"]],
  ["plt.plot(deque([deque([1, 2]), deque([3, 4])]), [0])", ["ValueError", "x and y must have same first dimension, but have shapes (2, 2) and (1,)"]],
]);
// (a failed set_xlim leaves the axis as it was: its limits still read; an iterable with ndim 0 is a pair, as
// matplotlib's np.iterable reads it)
python(3, [], "import matplotlib.pyplot as plt\nclass IterableWithNdim:\n    ndim = 0\n    def __iter__(self):\n        return iter((2.0, 3.0))\nclass Odd:\n    pass\ndef after_failure():\n    plt.figure()\n    ax = plt.gca()\n    ax.set_xlim(4.0, 5.0)\n    try:\n        ax.set_xlim(Odd(), 6.0)\n    except Exception as e:\n        pass\n    return tuple(float(v) for v in ax.get_xlim())", [
  ["(plt.figure(), tuple(float(v) for v in plt.gca().set_xlim(IterableWithNdim())), tuple(float(v) for v in plt.gca().get_xlim()))[1:]", ["ok", "((2.0, 3.0), (2.0, 3.0))"]],
  ["after_failure()", ["ok", "(4.0, 5.0)"]],
]);
// (review round 4, matplotlib 3.11.2: a UserDict or ChainMap is read by index, a dict is one value and is never
// indexed; a string limit that isn't a finite number is a ConversionError and the limits stay; bytes is one value)
python(2, [], "import matplotlib.pyplot as plt\nfrom collections import UserDict, ChainMap, defaultdict\nfrom types import MappingProxyType\ndef xy(lines):\n    return [tuple(float(v) for v in l.get_xdata()) + tuple(float(v) for v in l.get_ydata()) for l in lines]\ndef proxy_keys():\n    d = defaultdict(int, {2: 100, 3: 200})\n    try:\n        plt.plot(MappingProxyType(d), [7, 9])\n        r = 'plotted'\n    except ValueError as e:\n        r = str(e)\n    return r, sorted(d)", [
  ["xy(plt.plot(UserDict({0: 20, 1: 30}), [7, 9]))", ["ok", "[(0.0, 1.0, 7.0, 9.0)]"]],
  ["xy(plt.plot(UserDict({4: 20, 5: 30}), [7, 9]))", ["ok", "[(4.0, 5.0, 7.0, 9.0)]"]],
  ["xy(plt.plot(ChainMap({4: 20, 5: 30}), [7, 9]))", ["ok", "[(4.0, 5.0, 7.0, 9.0)]"]],
  ["proxy_keys()", ["ok", "('x and y must have same first dimension, but have shapes (1,) and (2,)', [2, 3])"]],
  ["(lambda r: ([float(c) for c in r[0]], [float(e) for e in r[1]]))(plt.hist(b'0', bins=[0, 100]))", ["ok", "([1.0], [0.0, 100.0])"]],
]);
python(3, [], "import matplotlib.pyplot as plt\nclass Odd:\n    pass\ndef string_limit():\n    plt.figure()\n    ax = plt.gca()\n    try:\n        ax.set_xlim(0, 'inf')\n        kind = 'returned'\n    except Exception as e:\n        kind = type(e).__name__ + ': ' + str(e)\n    return kind, tuple(float(v) for v in ax.get_xlim())\ndef shared_rollback():\n    fig, (a1, a2) = plt.subplots(2, 1, sharex=True)\n    a1.set_xlim(4.0, 5.0)\n    try:\n        r = a1.set_xlim(Odd(), 6.0)\n        kind = 'returned ' + repr(r)\n    except Exception as e:\n        kind = type(e).__name__\n    return kind, tuple(float(v) for v in a1.get_xlim()), tuple(float(v) for v in a2.get_xlim())", [
  ["string_limit()", ["ok", "(\"ConversionError: Failed to convert value(s) to axis units: 'inf'\", (0.0, 1.0))"]],
  ["shared_rollback()", ["ok", "('TypeError', (4.0, 5.0), (4.0, 5.0))"]],
]);
// (Sagebrush's own: matplotlib stores bytes as one categorical value, [b"34"]; categorical data isn't supported
// here, so it is refused by name, never split into its byte values)
python(2, [], "import matplotlib.pyplot as plt", [
  ["plt.plot([0], b'34')", ["NotImplementedError", "plotting bytes values (categorical data) is not supported in Sagebrush's matplotlib"]],
]);
python(2, [], "import matplotlib.pyplot as plt\nfrom types import MappingProxyType", [
  ["plt.plot(MappingProxyType({4: 20, 5: 30}), [7])", ["TypeError", "float() argument must be a string or a real number, not 'mappingproxy'"]],
  ["plt.plot({4: 20, 5: 30}, [7])", ["TypeError", "float() argument must be a string or a real number, not 'dict'"]],
]);
