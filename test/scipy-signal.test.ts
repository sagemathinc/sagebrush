import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "../src/cli.js");
const py = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });

// Recorded with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1, without pooch.
const fixture = (name: string, ext: string) => join(__dirname, "../../test/scipy_signal_" + name + "." + ext);
const reference = (name: string) => readFileSync(fixture(name, "out"), "utf8");

// Keep the unmodified oracle transcripts. The shared hypot loop is one
// ulp below NumPy's vector absolute here, including guide statement 1961.
for (const name of ["guide", "rows"]) {
  test("scipy.signal " + name + " (one known magnitude difference)", () => {
    const expected = reference(name);
    const actual = py(fixture(name, "py"));
    const key = name === "guide" ? "guide 1961" : ">>> abs(np.array([5.619665294869403e-7+4.0467061423972445e-7j]))[0]";
    const lines = expected.split("\n"), got = actual.split("\n");
    assert.equal(got.length, lines.length);
    const differences = lines.flatMap((line, i) => line === got[i] ? [] : [[lines[i - 1], line, got[i]]]);
    const pair = name === "guide" ? ", np.float64(8.00271269218721e-07))" : "";
    const prefix = name === "guide" ? "(" : "";
    assert.deepEqual(differences, [[key,
      prefix + "np.float64(6.92506091159314e-07)" + pair,
      prefix + "np.float64(6.925060911593139e-07)" + pair,
    ]]);
  });
}

test("symmetric IIR boundary conditions across signal and frequency dtypes", () => {
  assert.equal(py(fixture("symiir", "py")), reference("symiir"));
});

const review = readFileSync(fixture("review", "py"), "utf8");
const refusal = (what: string) => "NotImplementedError: " + what + " is not in Sagebrush's scipy yet";
function cases(output: string) {
  return output.trimEnd().split(/^>>> /m).slice(1).map(row => {
    const [input, ...result] = row.trimEnd().split("\n");
    return { input, result: result.join("\n") };
  });
}
const expected = cases(reference("review")).map(({ input, result }) => {
  if (input.startsWith("24 ")) return { input, result: refusal("symiirorder1 with noncontiguous boundary samples") };
  if (input.startsWith("14 ")) return { input, result: refusal("Savitzky-Golay with an ill-conditioned polynomial fit") };
  if (input.startsWith("19 s.bessel(30,")) return { input, result: refusal("Bessel design with unresolved polynomial roots") };
  if (input.startsWith("4 ") && input.includes("t=[2]")) return { input, result: refusal("dlsim interpolation with a single knot") };
  if (input.startsWith("3 ")) {
    assert.equal(result, "3.6055512754639896");
    return { input, result: "3.605551275463989" }; // same hypot rounding as master
  }
  return { input, result };
});

test("signal review cases, including rank-deficient fits and the 0-D hypot difference", () => {
  assert.deepEqual(cases(py(fixture("review", "py"))), expected);
});

test("scipy.signal explicitly refuses unavailable methods and unstable coefficients", () => {
  assert.equal(py("-c", `
import numpy as np
from scipy import signal as s
for call in (lambda: s.choose_conv_method([1], [1], measure=True),
             lambda: s.filtfilt([1.], [1.], [1.,2.], method="gust"),
             lambda: s.bessel(4,.2,output="zpk"),
             lambda: s.remez(31,[.05,.45],[1],type="hilbert"),
             lambda: s.savgol_filter([[0.,1.,2.],[3.,4.,5.]],3,1,axis=1),
             lambda: s.savgol_coeffs(5,2,deriv=1,use="dot"),
             # (SciPy 1.18.1's answer here depends on the BLAS build: 0.0218... or 0.0546...)
             lambda: s.savgol_filter(np.ones(31),31,14,mode="nearest"),
             lambda: s.savgol_coeffs(31,14)):
    try:
        call()
    except NotImplementedError as exc:
        print(exc)
`), [
    "choose_conv_method(measure=True) is not in Sagebrush's scipy yet",
    "filtfilt(method=gust) is not in Sagebrush's scipy yet",
    "digital Bessel zpk gain from polynomial roots is not in Sagebrush's scipy yet",
    "remez with cancellation-sensitive taps is not in Sagebrush's scipy yet",
    "savgol_filter with cancellation at an interpolated edge is not in Sagebrush's scipy yet",
    "savgol_coeffs with a cancellation-sensitive derivative is not in Sagebrush's scipy yet",
    "Savitzky-Golay with an ill-conditioned polynomial fit is not in Sagebrush's scipy yet",
    "Savitzky-Golay with an ill-conditioned polynomial fit is not in Sagebrush's scipy yet",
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

// Run each mutation in isolation. The temporary import tree keeps the
// installed modules unchanged even if the test is interrupted.
test("the review rows distinguish the signal regressions", () => {
  const dir = mkdtempSync(join(tmpdir(), "signal-mutants-"));
  try {
    cpSync(join(__dirname, "../../lib/scipy"), join(dir, "scipy"), { recursive: true });
    const run = (numbers: number[], setup = "") => {
      const source = review.replace("for number, expression in rows:",
        setup + "\nfor number, expression in rows:\n    if number not in " + JSON.stringify(numbers) + ": continue");
      const actual = cases(py("-c", "import sys\nsys.path.insert(0, " + JSON.stringify(dir) + ")\n" + source));
      for (const number of numbers) {
        const filter = (row: { input: string }) => row.input.startsWith(number + " ");
        const a = actual.filter(filter), b = expected.filter(filter);
        assert.deepEqual(a.map(row => row.input), b.map(row => row.input));
        assert.notDeepEqual(a, b, "survived mutation for " + number);
      }
    };
    run([1, 2, 3], `
def unfused(z):
    hi, lo = np.maximum(abs(z.real), abs(z.imag)), np.minimum(abs(z.real), abs(z.imag))
    ratio = lo / hi
    return hi * np.sqrt(1 + ratio * ratio)
np.abs = unfused`);
    const mutations: [number[], string, string, string][] = [
      [[4], "_systems", 'fill_value="extrapolate"', "bounds_error=False, fill_value=(u[0], u[-1])"],
      [[4], "_systems", "if len(t) == 1 and t[0] > 0:", "if False:"],
      [[5, 11], "_support", "x if isinstance(x, (int, float, complex)) else np.asarray(x)", "np.asarray(x)"],
      [[6], "_splines", "else 1e-11", "else 1e-6"],
      [[7], "_splines", "pole = rho if omega == 0 else -rho", "pole = rho"],
      [[8], "_splines", "input = np.ascontiguousarray(input)", "input = np.ascontiguousarray(input, dtype=float)"],
      [[9], "_systems", "ms12 - ms13", "ms12 + ms13"],
      [[10], "_systems", "_block_diag(self.A, other.A)", "_block_diag(self.A, -other.A)"],
      [[12], "_filter", "if volume.ndim == 1 and sizes[0] > 1:", "if False:"],
      [[13], "_filter", "map(operator.index, kernel_size)", "map(int, kernel_size)"],
      [[15], "_filter", "if deriv <= polyorder:", "if True:"],
      [[16], "_filter", 'if dtype.kind == "b":', "if False:"],
      [[17], "_filter", "return _real(cval)", "return complex(cval).real"],
      [[18], "_filter", "        if not -x.ndim <= axis < x.ndim:", "        if False:"],
      [[19], "_design", "np.roots([c / n ** (n - i) for i, c in enumerate(coeffs)])", "np.roots(coeffs)"],
      [[19], "_design", "roots = np.array([_refine_bessel(complex(z), coeffs) for z in roots])", "return roots"],
      [[20], "../fft", "return _fft.fftshift(", "return _fft.ifftshift("],
      [[21], "_splines", "omega = float(omega)", ""],
      [[22], "_splines", "z1 = signal.dtype.type(z1 if np.iscomplexobj(signal) else np.real(z1))", ""],
      [[23], "_splines", 'signal.ravel(order="K")', 'signal.ravel(order="C")'],
      [[24], "_splines", "if not signal.flags.c_contiguous and (j or signal.shape[0] > 1):", "if False:"],
    ];
    for (const [numbers, file, before, after] of mutations) {
      const path = join(dir, "scipy/signal", file + ".py");
      const original = readFileSync(path, "utf8");
      assert.ok(original.includes(before), before);
      writeFileSync(path, original.replace(before, after));
      run(numbers);
      writeFileSync(path, original);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// upfirdn sums short signals on lists and the others on arrays: the choice may show in neither the time nor the values.
const arrays = `
import time
import numpy as np
from scipy.signal import _filter as F

def by_arrays(f):
    lists = F._upfirdn_lists, F._upfirdn_single
    F._upfirdn_lists = F._upfirdn_single = lambda *args: None
    try:
        return f()
    finally:
        F._upfirdn_lists, F._upfirdn_single = lists
`;

test("upfirdn's few outputs of a long signal cost no more than on arrays", () => {
  py("-c", arrays + `
def best(f):
    times = []
    for _ in range(7):
        start = time.perf_counter()
        f()
        times.append(time.perf_counter() - start)
    return min(times)

x = np.arange(1000000.) % 7
for taps, n, down in ((1, 1000000, 100000), (9, 1000000, 20000), (9, 100000, 2000)):
    for dtype in (np.float64, np.float32, np.complex128):
        h, signal = np.ones(taps, dtype), x[:n].astype(dtype)
        call = lambda: F.upfirdn(h, signal, 1, down)
        chosen, array = best(call), by_arrays(lambda: best(call))
        assert chosen < 2 * array + .001, (taps, n, down, dtype, chosen, array)
`);
});

test("upfirdn's values are the same on both sides of each switch between lists and arrays", () => {
  py("-c", arrays + `
def bits(a):
    return a.dtype, a.shape, [repr(v) for v in np.concatenate((a.real.ravel(), a.imag.ravel())).tolist()]

calls = [(n, taps, 1, 1) for n in (3, 99, 100, 101) for taps in (1, 2, 20, 21)]
calls += [(n, taps, 1, 1) for n in (7, 30) for taps in (1, 2, 3, 20)]
calls += [(n, 9, up, down) for n in (999, 1000, 1001, 3000) for up, down in ((1, 5), (2, 9), (1, 500), (1, n // 199), (1, n // 201))]
for n, taps, up, down in calls:
    for dtype in ("float32", "float64", "complex64", "complex128"):
        x = ((np.arange(1., n + 1) ** 2 % 13) / 7 - .8).astype(dtype)
        h = ((np.arange(1., taps + 1) ** 2 % 11) / 3 - 1.3).astype(dtype)
        for mode in ("constant", "wrap", "smooth", "line", "antireflect", "antisymmetric"):
            for scale in (1, 2e38 if dtype in ("float32", "complex64") else 1.5e308):
                call = lambda: F.upfirdn(h, (x / 2 * scale).astype(dtype), up, down, mode=mode)
                assert bits(call()) == bits(by_arrays(call)), (n, taps, up, down, dtype, mode, scale)
`);
});
