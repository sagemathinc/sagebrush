import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

test("signal's native loops match the scalar loops bit for bit", () => {
  const script = join(__dirname, "../../test/scipy_signal_kernels.py");
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), script], { encoding: "utf8" }), "done\n");
});

// Recorded with SciPy 1.18.1, except the Fortran-ordered sections, which SciPy refuses.
test("empty, object, reordered and huge arguments reach the loops checked", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", `
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy import signal as s
x, sos = np.arange(1., 5.), np.array([[1., 0., 0., 1., 0., 0.], [1., 2., 0., 1., .5, 0.]])
two, obj = [1., 2.], np.array([1., 2.], object)
grid, order = np.arange(6.).reshape(3, 2), lambda *arrays: [a.ravel(order="K").tolist() for a in arrays]
print(repr(s.sosfilt(sos, x)))
for name, call in [
    ("fortran", lambda: s.sosfilt(np.asfortranarray(sos), x)), ("transposed", lambda: s.sosfilt(sos.T.copy().T, x)),
    ("reversed", lambda: s.sosfilt(sos[::-1], x)), ("broadcast", lambda: s.sosfilt(np.broadcast_to(sos[1], (2, 6)), x) - s.sosfilt([sos[1], sos[1]], x)),
    ("sosfiltfilt", lambda: abs(s.sosfiltfilt(np.asfortranarray(sos), np.arange(40.)) - s.sosfiltfilt(sos, np.arange(40.))).max()),
    ("object sos", lambda: s.sosfilt(sos.astype(object), x)), ("object x", lambda: s.sosfilt(sos, obj)),
    ("upfirdn object", lambda: s.upfirdn(obj, two)), ("medfilt", lambda: s.medfilt([])), ("medfilt 3", lambda: s.medfilt(np.zeros(0, int), 3)),
    ("medfilt 2-D", lambda: s.medfilt(np.zeros((0, 3)), 3)), ("medfilt 1", lambda: s.medfilt([], 1)),
    ("2**70, 2**70", lambda: s.upfirdn(two, two, 2**70, 2**70)), ("2**70, 1", lambda: s.upfirdn(two, two, 2**70, 1)),
    ("1, 2**70", lambda: s.upfirdn(two, two, 1, 2**70)), ("1, 2**62", lambda: s.upfirdn(two, two, 1, 2**62)),
    ("2**62, 2**62", lambda: s.upfirdn(two, two, 2**62, 2**62)), ("2**31, 2**31", lambda: s.upfirdn(two, two, 2**31, 2**31)),
    ("sosfilt object, bad zi", lambda: s.sosfilt(sos[:1], obj, zi=[1.])), ("upfirdn object, 2**70", lambda: s.upfirdn(two, obj, up=2**70)),
    ("upfirdn object, cval", lambda: s.upfirdn(two, obj, cval="x")), ("one sample, 2**62, 2**62", lambda: s.upfirdn(two, [1.], 2**62, 2**62)),
    ("one sample, 2**63, 2**62", lambda: s.upfirdn(two, [1.], 2**63, 2**62)), ("complex64, 2**60", lambda: s.upfirdn(np.ones(2, "F"), [1.], 2**60)),
    ("text cval, complex", lambda: s.upfirdn(np.ones(2, complex), np.ones(2, complex), cval=np.array("5"))), ("text cval", lambda: s.upfirdn(two, two, cval=np.array("5"))),
    ("None cval", lambda: s.upfirdn(two, two, cval=np.array(None, object))), ("huge cval", lambda: s.upfirdn(two, two, cval=10**400)), ("dict cval", lambda: s.upfirdn(two, two, cval={})),
    ("order IIR", lambda: order(s.lfilter([1., 0.], [1., 0.], grid, axis=0))), ("order IIR states", lambda: order(*s.lfilter([1., 2., 3.], [1., 0.], grid, axis=0, zi=np.zeros((2, 2))))),
    ("order FIR", lambda: order(*s.lfilter([1., 2., 3.], [1.], grid, axis=0, zi=np.zeros((2, 2))))), ("order IIR 3-D", lambda: order(s.lfilter([1.], [1., .5], np.arange(8.).reshape(2, 2, 2), axis=1))),
    ("order upfirdn", lambda: order(s.upfirdn([1., 2.], grid, axis=0))), ("order sosfilt", lambda: order(*s.sosfilt(sos[1:], grid, axis=0, zi=np.ones((1, 2, 2))))),
]:
    try:
        print(name, "|", repr(call()))
    except Exception as exc:
        print(name, "|", type(exc).__name__ + ":", exc)
`], { encoding: "utf8" });
  const filtered = "array([1.   , 3.5  , 5.25 , 7.375])";
  assert.deepEqual(out.trimEnd().split("\n"), [
    filtered,
    "fortran | " + filtered,
    "transposed | " + filtered,
    "reversed | " + filtered,
    "broadcast | array([0., 0., 0., 0.])",
    "sosfiltfilt | np.float64(0.0)",
    "object sos | TypeError: No matching signature found",
    "object x | TypeError: No matching signature found",
    "upfirdn object | TypeError: No matching signature found",
    "medfilt | array([], dtype=float64)",
    "medfilt 3 | array([], dtype=int64)",
    "medfilt 2-D | array([], shape=(0, 3), dtype=float64)",
    "medfilt 1 | array([], dtype=float64)",
    "2**70, 2**70 | ValueError: Maximum allowed dimension exceeded",
    "2**70, 1 | ValueError: Maximum allowed dimension exceeded",
    "1, 2**70 | OverflowError: Python int too large to convert to C long",
    "1, 2**62 | array([1.])",
    "2**62, 2**62 | ValueError: array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.",
    "2**31, 2**31 | array([1., 2.])",
    "sosfilt object, bad zi | ValueError: Invalid zi shape. With axis=-1, an input with shape (2,), and an sos array with 1 sections, zi must have shape (1, 2), got (1,).",
    "upfirdn object, 2**70 | ValueError: Maximum allowed dimension exceeded",
    "upfirdn object, cval | TypeError: No matching signature found",
    "one sample, 2**62, 2**62 | ValueError: array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.",
    "one sample, 2**63, 2**62 | ValueError: Maximum allowed dimension exceeded",
    "complex64, 2**60 | ValueError: array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.",
    "text cval, complex | TypeError: Unable to convert dtype('<U1') to complex",
    "text cval | array([11.,  4.,  9.])",
    "None cval | TypeError: float() argument must be a string or a real number, not 'NoneType'",
    "huge cval | OverflowError: int too large to convert to float",
    "dict cval | TypeError: must be real number, not dict",
    "order IIR | [[0.0, 1.0, 2.0, 3.0, 4.0, 5.0]]",
    "order IIR states | [[0.0, 1.0, 2.0, 5.0, 8.0, 14.0], [14.0, 19.0, 12.0, 15.0]]",
    "order FIR | [[0.0, 2.0, 8.0, 1.0, 5.0, 14.0], [14.0, 12.0, 19.0, 15.0]]",
    "order IIR 3-D | [[0.0, 1.0, 2.0, 2.5, 4.0, 5.0, 4.0, 4.5]]",
    "order upfirdn | [[0.0, 1.0, 2.0, 5.0, 8.0, 11.0, 8.0, 10.0]]",
    "order sosfilt | [[1.0, 2.5, 6.75, 2.0, 5.0, 8.5], [4.625, 0.0, 5.75, 0.0]]",
  ]);
});

test("the filters and np.convolve admit their working memory before they allocate it", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const session = notebookSession(() => {}, { captureStreams: true });
  await session.ready;
  await session.handle({ id: 1, code: `
import numpy as np
from scipy import signal
x, y = np.ones(1000), np.ones(5000)
CALLS = {
    "lfilter": lambda: signal.lfilter([1.], [1., .5, .25], x),
    "lfilter columns": lambda: signal.lfilter([1.], [1., 0., 0., 0., 0.], np.ones((300, 1)), axis=0),
    "lfilter FIR": lambda: signal.lfilter([1., 2., 3.], [1.], x),
    "upfirdn": lambda: signal.upfirdn([1., 2., 3.], x),
    "upfirdn down": lambda: signal.upfirdn([1.], y, down=2),
    "upfirdn int": lambda: signal.upfirdn([1.], np.ones(5000, np.int64), up=2),
    "upfirdn columns": lambda: signal.upfirdn([1.], np.ones((3000, 2)), axis=0),
    "upfirdn inf": lambda: signal.upfirdn([np.inf], y),
    "medfilt": lambda: signal.medfilt(np.ones(1001, np.int8), 1001),
    "sosfilt": lambda: signal.sosfilt(np.ones((100, 6)), np.ones(1)),
    "convolve": lambda: np.convolve(x, [1.]),
}
def attempt(name):
    try:
        CALLS[name]()
    except MemoryError as exc:
        return str(exc)
    return "ok"
` });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const attempt = Obj.callObj(Obj.getattr(main, "__getitem__"), ["attempt"]);
  const saved = ARRAY_LIMITS.bytes;
  try {
    for (const [name, need] of [
      ["lfilter", (1000 + 2 + 4 * 3) * 8], // the signal, two states, the coefficients
      ["lfilter columns", (2 * (300 + 4) + 4 * 5) * 8], // both again, in the results' order
      ["lfilter FIR", (1000 + 2 + 4 * 1003 + 4 * 3) * 8], // and one row's convolution
      ["upfirdn", (1004 + 1002 + 3 + 3) * 8], // the signal, two samples past each end; the results; the filter, twice
      ["upfirdn down", (2500 + 1 + 1) * 8], // the signal as it is
      ["upfirdn int", (5000 + 9999 + 1 + 2) * 8], // the signal converted; two phases
      ["upfirdn columns", (3 * 6000 + 1 + 1) * 8], // the signal in rows, the results, those in columns
      ["upfirdn inf", (5000 + 1 + 1 + 3 * 5000 + 3 * 5000) * 8], // NumPy's loop: a tap's products, three indices
      ["medfilt", 3 * 1001 + 16 * 1001], // the padded signal, the results, the window's heap
      ["sosfilt", (1 + 2 * 200 + 600) * 8], // the signal, the states twice, the sections
      ["convolve", 2 * 1001 * 8],
    ] as [string, number][]) {
      const where = name === "convolve" ? "numpy\\.convolve" : "scipy\\.signal\\." + name.split(" ")[0];
      ARRAY_LIMITS.bytes = need - 1;
      assert.match(Obj.callObj(attempt, [name]), new RegExp("^" + where + " needs .* of working memory"), name);
      ARRAY_LIMITS.bytes = need;
      assert.equal(Obj.callObj(attempt, [name]), "ok", name);
    }
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
});
