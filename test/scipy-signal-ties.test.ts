import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// find_peaks with distance over equal peaks closer than distance: which one is kept follows argsort's tie order, which
// is NumPy 2.5.1's X86_V3 (AVX2) order, the pinned oracle's (#21962).  SciPy 1.18.1's choice changes with the CPU
// (#11663), so these rows can't be compared with live SciPy on every machine (scipy-tests/test_signal.py keeps only
// ties every order agrees on).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("find_peaks distance ties: of equal peaks closer than distance, the one NumPy's X86_V3 argsort order keeps", () => {
  const got = py(`
import numpy as np
from scipy.signal import find_peaks
for x, d in (([0, 1, 0, 1, 0, 1, 0], 3), ([0, 1, 0, 1, 0, 1, 0, 1, 0], 5), ([0, 2, 0, 2, 0, 1, 0, 1, 0], 3),
             (np.tile([0.0, 1.0], 12), 3), (np.tile([0.0, 1.0, 0.0], 8), 4.5), (np.tile([0.0, 1.0, 1.0, 0.0], 6), 5)):
    print(find_peaks(x, distance=d)[0].tolist())
`);
  assert.equal(got, [
    "[1, 5]",
    "[1, 7]",
    "[1, 5]", // (SciPy on an AVX2 machine, the pinned oracle: [1, 5])
    "[1, 5, 9, 13, 17, 21]",
    "[4, 10, 16, 22]",
    "[5, 13, 21]",
  ].join("\n") + "\n");
});

// A prominence below 0 for a peak at the first or last sample: SciPy 1.18.1 interpolates with the sample before or after
// x, reading outside its buffer, so its answer is whatever is there.  Sagebrush's crossing on that side of the peak (the
// right one at the first sample, the left one at the last) is the peak's own sample.
test("peak_widths, a prominence below 0 at either end of x: nothing outside x is read", () => {
  const got = py(`
import numpy as np
from scipy.signal import peak_widths
for x, peak in (([2, 1, 0], 0), ([0, 1, 2], 2), ([1], 0)):
    print([a.tolist() for a in peak_widths(x, [peak], prominence_data=(np.array([-1.0]), np.array([0]), np.array([len(x) - 1])))])
`);
  assert.equal(got, [
    "[[0.5], [2.5], [-0.5], [0.0]]",
    "[[0.5], [2.5], [2.0], [2.5]]",
    "[[0.0], [1.5], [0.0], [0.0]]",
  ].join("\n") + "\n");
});

// SciPy's cast warnings name a line inside SciPy itself (_peak_finding.py); Sagebrush's name the caller's, as the peak
// property warnings do in both (scipy-tests/test_signal.py).
test("the peak functions' cast warnings name the caller's line", () => {
  const got = py(`
import sys, warnings
import numpy as np
from scipy.signal import find_peaks, peak_prominences, peak_widths
three, inf = np.complex128(3), np.float32(np.inf)
y = [0, 1, 3, 1, 0]
def f(call):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        call()
    print([(w.filename == f.__code__.co_filename, w.lineno == sys._getframe(1).f_lineno) for w in ws])
f(lambda: find_peaks(y, distance=three))
f(lambda: find_peaks(y, prominence=0, wlen=three))
f(lambda: find_peaks(y, width=0, rel_height=three))
f(lambda: peak_prominences(y, [2], wlen=three))
f(lambda: peak_widths(y, [2], wlen=three))
f(lambda: peak_widths(y, [2], rel_height=three))
f(lambda: find_peaks(y, prominence=0, wlen=inf))
f(lambda: peak_prominences(y, [2], wlen=inf))
f(lambda: peak_widths(y, [2], wlen=inf))
# (a number in an object array; the comparison of a NaN)
def held(v):
    a = np.empty((), dtype=object)
    a[()] = v
    return a
half, nan = held(np.complex128(0.5 + 1j)), np.float32(np.nan)
f(lambda: peak_widths(y, [2], rel_height=half))
f(lambda: find_peaks(y, width=0, rel_height=half))
f(lambda: find_peaks(y, distance=held(three)))
f(lambda: peak_prominences(y, [2], wlen=held(three)))
f(lambda: find_peaks(y, distance=held(nan)))
def refused(call):
    try:
        call()
    except ValueError:
        pass
f(lambda: refused(lambda: peak_prominences(y, [2], wlen=held(nan))))
f(lambda: refused(lambda: peak_widths(y, [2], wlen=held(nan))))
f(lambda: refused(lambda: find_peaks(y, width=0, wlen=held(nan))))
# (each line's warning is shown once by default: two lines, two warnings)
with warnings.catch_warnings(record=True) as ws:
    warnings.simplefilter("default")
    peak_widths(y, [2], rel_height=half)
    find_peaks(y, width=0, rel_height=half)
print(len(ws))
`);
  assert.equal(got, "[(True, True)]\n".repeat(17) + "2\n");
});

// (SciPy's own answer depends on the compiler its CPython was built with: GCC's reports an invalid comparison, Clang's none)
test("scipy.signal: a Python float's NaN in an object array is compared without a warning or an error of np.errstate", () => {
  const got = py(`
import warnings
import numpy as np
from scipy.signal import find_peaks, peak_prominences, peak_widths
nan = np.empty((), dtype=object)
nan[()] = float("nan")
y = [0, 1, 3, 1, 0]
warnings.simplefilter("error")
for how in ("warn", "raise"):
    with np.errstate(invalid=how):
        print(find_peaks([0, 1, 0, 3, 1, 2, 0], distance=nan)[0].tolist())
        for call in (lambda: peak_prominences(y, [2], wlen=nan), lambda: find_peaks(y, width=0, wlen=nan), lambda: peak_widths(y, [2], wlen=nan)):
            try:
                print(call())
            except ValueError as e:
                print(e)
`);
  assert.equal(got, ("[1, 3, 5]\n" + "`wlen` must be larger than 1, was nan\n".repeat(3)).repeat(2));
});
