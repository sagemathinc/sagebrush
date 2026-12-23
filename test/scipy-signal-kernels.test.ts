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
    "2**62, 2**62 | ValueError: Maximum allowed dimension exceeded",
    "2**31, 2**31 | array([1., 2.])",
  ]);
});

test("lfilter and upfirdn admit their dense copies before filtering", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const session = notebookSession(() => {}, { captureStreams: true });
  await session.ready;
  await session.handle({ id: 1, code: `
import numpy as np
from scipy import signal
x = np.ones(1000)
def attempt(name):
    try:
        signal.lfilter([1.], [1., .5, .25], x) if name == "lfilter" else signal.upfirdn([1., 2., 3.], x)
    except MemoryError as exc:
        return str(exc)
    return "ok"
` });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const attempt = Obj.callObj(Obj.getattr(main, "__getitem__"), ["attempt"]);
  const saved = ARRAY_LIMITS.bytes;
  try {
    // lfilter: the signal twice and two states. upfirdn: the signal, two samples past each end and 1002 results.
    for (const [name, need] of [["lfilter", 2002 * 8], ["upfirdn", 2006 * 8]] as [string, number][]) {
      ARRAY_LIMITS.bytes = need - 1;
      assert.match(Obj.callObj(attempt, [name]), new RegExp("^scipy\\.signal\\." + name + " needs .* of working memory"));
      ARRAY_LIMITS.bytes = need;
      assert.equal(Obj.callObj(attempt, [name]), "ok");
    }
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
});
