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

// The final review round's witnesses (PR #10244), Matplotlib 3.11's output: a line setter's one-element NumPy arrays
// are their values, as Matplotlib's asarray and ravel take them (finding 6), and only an ndarray is so taken: another
// object with ndim and size attributes is an element float() converts (finding 7).
test("Line2D setters take one-element arrays, scatter a float-convertible object, as Matplotlib's", () => {
  assert.deepEqual(run(["-c", "import matplotlib\nmatplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt\nimport numpy as np\nfig, ax = plt.subplots()\nline, = ax.plot([1, 2], [1, 2])\nline.set_ydata([np.array([3]), np.array([4])])\nprint(\"set_ydata one-element arrays\", [float(v) for v in line.get_ydata(orig=False)])\nline.set_xdata([np.array([5.5]), np.array([6])])\nprint(\"set_xdata one-element arrays\", [float(v) for v in line.get_xdata(orig=False)])\nclass Number:\n    ndim = 1\n    size = 1\n    def __float__(self):\n        return 1.0\nprint(\"scatter float-convertible\", plt.scatter([Number(), Number()], [3, 4]).get_offsets().tolist())\n"]).trimEnd().split("\n"), [
    "set_ydata one-element arrays [3.0, 4.0]",
    "set_xdata one-element arrays [5.5, 6.0]",
    "scatter float-convertible [[1.0, 3.0], [1.0, 4.0]]",
  ]);
});

// Codex round 1 of PR #12708, Matplotlib 3.11's output: scatter converts an object that is not an ndarray by float()
// alone, never asking its size (finding 2); a one-element complex array is its real part with NumPy's ComplexWarning,
// and an object array holding arrays NumPy's ValueError, in scatter and plot (finding 10).
test("scatter and plot convert values as Matplotlib's asarray and ravel", () => {
  assert.deepEqual(run(["-c", "import warnings\nimport matplotlib\nmatplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt\nimport numpy as np\ndef run(label, f):\n    with warnings.catch_warnings(record=True) as w:\n        warnings.simplefilter(\"always\")\n        try:\n            r = f()\n        except Exception as e:\n            r = \"%s: %s\" % (type(e).__name__, e)\n    print(label, r, sorted(set(x.category.__name__ for x in w)))\n    plt.close(\"all\")\nclass Number:\n    ndim = 1\n    def __float__(self):\n        return 3.0\n    @property\n    def size(self):\n        raise ValueError(\"size unavailable\")\no = np.empty(2, dtype=object)\no[0], o[1] = np.array([1.]), np.array([2.])\nrun(\"scatter size raises\", lambda: plt.scatter([Number()], [0]).get_offsets().tolist())\nrun(\"scatter complex one-element arrays\", lambda: plt.scatter([np.array([1+2j]), np.array([3+4j])], [0, 1]).get_offsets().tolist())\nrun(\"scatter complex list\", lambda: plt.scatter([1+2j], [0]).get_offsets().tolist())\nrun(\"scatter object array of arrays\", lambda: plt.scatter(o, [0, 1]).get_offsets().tolist())\ndef line(x):\n    l, = plt.plot(x, [0, 1])\n    return [float(v) for v in l.get_xdata(orig=False)]\nrun(\"plot complex one-element arrays\", lambda: line([np.array([1+2j]), np.array([3+4j])]))\nrun(\"plot object array of arrays\", lambda: line(o))\n"]).trimEnd().split("\n"), [
    "scatter size raises [[3.0, 0.0]] []",
    "scatter complex one-element arrays [[1.0, 0.0], [3.0, 1.0]] ['ComplexWarning']",
    "scatter complex list [[1.0, 0.0]] ['ComplexWarning']",
    "scatter object array of arrays ValueError: setting an array element with a sequence. []",
    "plot complex one-element arrays [1.0, 3.0] ['ComplexWarning']",
    "plot object array of arrays ValueError: setting an array element with a sequence. []",
  ]);
});

// Codex round 2 of PR #12708, Matplotlib 3.11's output but where a decision names it: an object array's elements
// are converted as NumPy's cast to float converts them, in order: a 0-d array is its value (finding 7), a Python
// complex float()'s TypeError (finding 8), a NumPy complex scalar its real part with a ComplexWarning, an array of
// one or more dimensions NumPy's ValueError; in scatter, plot and set_xdata. scatter refuses x and y of different
// sizes before converting them, 'x and y must be the same size', never truncating (finding 9). Decision (finding
// 10): round 1's raveling of a column array is withdrawn, so scatter refuses a column as master does, float()'s
// TypeError, where Matplotlib ravels it and masks a NaN row (get_offsets() [[1.0, 0.0], [None, None]]): the
// offsets here are a plain array, no masked rows, as for a 1-d NaN on master.
test("object arrays, sizes and columns in scatter and plot, as Matplotlib's or as master", () => {
  assert.deepEqual(run(["-c", "import numpy as np, warnings\nimport matplotlib\nmatplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt\ndef run(label, f):\n    with warnings.catch_warnings(record=True) as w:\n        warnings.simplefilter(\"always\")\n        try:\n            r = f()\n        except Exception as e:\n            r = \"%s: %s\" % (type(e).__name__, e)\n    print(label, r, sorted(set(x.category.__name__ for x in w)))\n    plt.close(\"all\")\ndef obj(*vals):\n    o = np.empty(len(vals), dtype=object)\n    for i, v in enumerate(vals):\n        o[i] = v\n    return o\ndef line(x):\n    l, = plt.plot(x, [0, 1])\n    return [float(v) for v in l.get_xdata(orig=False)]\ndef setx(x):\n    l, = plt.plot([0, 1], [0, 1])\n    l.set_xdata(x)\n    return [float(v) for v in l.get_xdata(orig=False)]\ncases = {\n \"0-d elements\": obj(np.array(1.), 2.),\n \"complex element\": obj(1+2j, 2.),\n \"np complex element\": obj(np.complex128(1+2j), 2.),\n \"1-elt array element\": obj(np.array([1.]), 2.),\n \"array then complex\": obj(np.array([1.]), 1+2j),\n}\nfor k, x in cases.items():\n    run(\"scatter \" + k, lambda: plt.scatter(x, [0, 1]).get_offsets().tolist())\n    run(\"plot \" + k, lambda: line(x))\n    run(\"set_xdata \" + k, lambda: setx(x))\nrun(\"scatter 1-d mismatch\", lambda: plt.scatter([1., 2.], [0]).get_offsets().tolist())\nrun(\"scatter column mismatch\", lambda: plt.scatter(np.array([[1.],[2.]]), [0]).get_offsets().tolist())\nrun(\"scatter column nan\", lambda: plt.scatter(np.array([[1.],[np.nan]]), [0, 1]).get_offsets().tolist())\n"]).trimEnd().split("\n"), [
    "scatter 0-d elements [[1.0, 0.0], [2.0, 1.0]] []",
    "plot 0-d elements [1.0, 2.0] []",
    "set_xdata 0-d elements [1.0, 2.0] []",
    "scatter complex element TypeError: float() argument must be a string or a real number, not 'complex' []",
    "plot complex element TypeError: float() argument must be a string or a real number, not 'complex' []",
    "set_xdata complex element TypeError: float() argument must be a string or a real number, not 'complex' []",
    "scatter np complex element [[1.0, 0.0], [2.0, 1.0]] ['ComplexWarning']",
    "plot np complex element [1.0, 2.0] ['ComplexWarning']",
    "set_xdata np complex element [1.0, 2.0] ['ComplexWarning']",
    "scatter 1-elt array element ValueError: setting an array element with a sequence. []",
    "plot 1-elt array element ValueError: setting an array element with a sequence. []",
    "set_xdata 1-elt array element ValueError: setting an array element with a sequence. []",
    "scatter array then complex ValueError: setting an array element with a sequence. []",
    "plot array then complex ValueError: setting an array element with a sequence. []",
    "set_xdata array then complex ValueError: setting an array element with a sequence. []",
    "scatter 1-d mismatch ValueError: x and y must be the same size []",
    "scatter column mismatch ValueError: x and y must be the same size []",
    "scatter column nan TypeError: float() argument must be a string or a real number, not 'list' []",
  ]);
});
