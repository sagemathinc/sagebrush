import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cli = join(__dirname, "../src/cli.js");
const py = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });

// Recorded with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1, without pooch.
for (const name of ["guide", "rows"]) {
  test("scipy.signal " + name + " agrees with SciPy 1.18.1", () => {
    const path = join(__dirname, "../../test/scipy_signal_" + name);
    assert.equal(py(path + ".py"), readFileSync(path + ".out", "utf8"));
  });
}

test("scipy.signal explicitly refuses unavailable methods and unstable coefficients", () => {
  assert.equal(py("-c", `
from scipy import signal as s
for call in (lambda: s.choose_conv_method([1], [1], measure=True),
             lambda: s.filtfilt([1.], [1.], [1.,2.], method="gust"),
             lambda: s.detrend([1.,2.,3.,4.,5.]),
             lambda: s.bessel(4,.2,output="zpk"),
             lambda: s.remez(31,[.05,.45],[1],type="hilbert"),
             lambda: s.savgol_filter([[0.,1.,2.],[3.,4.,5.]],3,1,axis=1),
             lambda: s.savgol_coeffs(5,2,deriv=1,use="dot")):
    try:
        call()
    except NotImplementedError as exc:
        print(exc)
`), [
    "choose_conv_method(measure=True) is not in Sagebrush's scipy yet",
    "filtfilt(method=gust) is not in Sagebrush's scipy yet",
    "detrend with only numerical residuals is not in Sagebrush's scipy yet",
    "digital Bessel zpk gain from polynomial roots is not in Sagebrush's scipy yet",
    "remez with cancellation-sensitive taps is not in Sagebrush's scipy yet",
    "savgol_filter with cancellation at an interpolated edge is not in Sagebrush's scipy yet",
    "savgol_coeffs with a cancellation-sensitive derivative is not in Sagebrush's scipy yet",
  ].join("\n") + "\n");
});

test("the signal rows catch a mutant that omits kernel reversal", () => {
  const base = join(__dirname, "../../test/scipy_signal_rows");
  const rows = readFileSync(base + ".py", "utf8");
  const expected = readFileSync(base + ".out", "utf8");
  const mutant = py("-c", "import scipy.signal._filter as kernels\nkernels._reverse_and_conj = lambda x: x\n" + rows);
  const input = ">>> s.convolve([1.,2.],[1.,2.,3.,4.], mode='same')\n";
  assert.ok(expected.includes(input + "array([4., 7.])"));
  assert.ok(mutant.includes(input + "array([11.,  8.])"));
});
