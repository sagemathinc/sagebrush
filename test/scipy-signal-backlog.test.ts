import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "../src/cli.js"), root = join(__dirname, "../..");
const py = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const read = (name: string) => readFileSync(join(root, "test", name), "utf8");
const cases = (output: string) => output.trimEnd().split(/^>>> /m).slice(1).map(row => row.trimEnd());

// Recorded with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1.
test("scipy.signal backlog rows as SciPy 1.18.1", () => {
  assert.deepEqual(cases(py(join(root, "test/scipy_signal_backlog.py"))), cases(read("scipy_signal_backlog.out")));
});

// SciPy is wrong for these signals as written: `scipy_signal_mirror.py record` writes this file from a contiguous
// copy (symiirorder1) and from the definition with mpmath (symiirorder2, cspline2d).
test("symmetric IIR filters where SciPy's boundary values are wrong", () => {
  assert.deepEqual(cases(py(join(root, "test/scipy_signal_mirror.py"))), cases(read("scipy_signal_mirror.out")));
});

// SciPy returns uninitialized memory for the final state here. No sample was filtered, so the state is unchanged.
test("lfilter of no samples returns the initial state", () => {
  assert.equal(py("-c", "from scipy.signal import lfilter\nprint(lfilter([2.], [1., .5, .25], [], zi=[3., 4.]))"), "(array([], dtype=float64), array([3., 4.]))\n");
});

// Recorded as above. Every function whose scalars or casts changed takes floats, NumPy scalars, 0-d arrays, lists and arrays.
test("scalar, 0-d, list and array input to each changed function", () => {
  assert.deepEqual(cases(py(join(root, "test/scipy_signal_inputs.py"))), cases(read("scipy_signal_inputs.out")));
});

test("symiirorder2 refuses r next to 1 at once, before building weights", () => {
  // (weights up to r**k = 1e-20 would need petabytes here, and SciPy's error comes first)
  const out = py("-c", `
import numpy as np
from scipy.signal import _splines, symiirorder2
def ends(*args): raise SystemExit("built the weights")
_splines._symiirorder2_ends = ends
for r in (1 - 1e-4, 1 - 1e-5, 1 - 1e-13, -1 + 1e-13, 1 - 2**-53):
    try: symiirorder2(np.ones(50), r, 1.)
    except ValueError as exc: print(exc)
`);
  assert.equal(out, "Sum to find symmetric boundary conditions did not converge.\n".repeat(5));
});

test("symiirorder2 admits its weights first, no more than two for each sample", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const session = notebookSession(() => {}, { captureStreams: true });
  await session.ready;
  await session.handle({ id: 1, code: `
import numpy as np
from scipy import signal
x = np.ones(300)
def attempt():
    try:
        return repr(signal.symiirorder2(x, .99, 1., .01)[0].round(6))
    except MemoryError as exc:
        return str(exc)
attempt()
` });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const attempt = Obj.callObj(Obj.getattr(main, "__getitem__"), ["attempt"]);
  const saved = ARRAY_LIMITS.bytes;
  try {
    const need = 12 * 8 * (2 * 300 + 4);
    ARRAY_LIMITS.bytes = need - 1;
    assert.match(Obj.callObj(attempt, []), /^scipy\.signal\.symiirorder2 needs .* of working memory/);
    ARRAY_LIMITS.bytes = need;
    assert.equal(Obj.callObj(attempt, []), "np.float64(1.0)");
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
});

// (SciPy itself loses the state matrix here from a gain of about 1e150)
test("cont2discrete: the input gain never changes the state transition, and the response is linear in it", () => {
  assert.equal(py("-c", `
import numpy as np
from scipy import signal as s
for a in ([[-1., 2.], [.5, -3.]], [[-1., 2j], [.5, -3.]]):
    for method in ("zoh", "foh"):
        def at(gain): return s.cont2discrete((np.array(a), np.full((2, 1), gain), np.eye(2), np.zeros((2, 1))), 1., method)
        one = at(1.)
        for gain in (1e4, 1e18, 1e150, 1e300):
            got = at(gain)
            print(np.allclose(got[0], one[0], 1e-12, 0), np.allclose(got[1] / gain, one[1], 1e-12, 0), np.allclose(got[3] / gain, one[3], 1e-12, 0))
`), "True True True\n".repeat(16));
});

test("each backlog fix has a row that fails without it", () => {
  const dir = mkdtempSync(join(tmpdir(), "signal-backlog-"));
  const mutants: [string, string, string, string][] = [
    ["20756 ", "numpy/__init__.py", "full_ = [(x - low) % span + low for x in full_]", "pass"],
    ["20757 s.conv", "scipy/signal/_filter.py", '_nonempty(a_kernel, "v")', "pass"],
    ["20757 s.corr", "scipy/signal/_filter.py", '_nonempty(a_in1, "first array argument")', "pass"],
    ["20757 s.lfil", "scipy/signal/_filter.py", '_nonempty(x, "v")', "pass"],
    ["20757 s.lfil", "scipy/signal/_filter.py", "raise np.exceptions.AxisError(axis, x.ndim)", "pass"],
    ["20759 type", "scipy/signal/_spectral.py", "_scalar((a + 1j * b) * np.exp(1j * tau))", "(a + 1j * b) * np.exp(1j * tau)"],
    ["20759 s.chirp", "scipy/signal/_waveforms.py", "return _scalar(np.exp(1j * phase) if complex else np.cos(phase))", "return np.exp(1j * phase) if complex else np.cos(phase)"],
    ["20759 s.gauss", "scipy/signal/_waveforms.py", "yQ = _scalar(yenv * sin(2 * pi * fc * t))", "yQ = yenv * sin(2 * pi * fc * t)"],
    ["20759 s.conv", "scipy/signal/_filter.py", "_scalar(volume * kernel)", "volume * kernel"],
    ["21051 ", "scipy/linalg.py", "[[a.real, -a.imag], [a.imag, a.real]]", "[[a.real, a.imag], [a.imag, a.real]]"],
    ["21052 s.conv", "scipy/signal/_filter.py", "fill = _discard_imag(fill)", "_refuse_fill(dtype)"],
    ["21052 s.conv", "scipy/signal/_filter.py", "not info.min <= int(fill) <= info.max", "False"],
    ["21052 s.conv", "scipy/signal/_filter.py", "info.min <= int(fill) <= info.max", "info.min <= fill <= info.max"],
    ["21052 s.conv", "scipy/signal/_filter.py", "if not np.can_cast(fill.dtype, dtype):", "if False:"],
    ["21052 s.conv", "scipy/signal/_filter.py", 'if dtype.kind != "c":\n        _discard_imag(np.complex128(0))', "if True:\n        _discard_imag(np.complex128(0))"],
    ["21052 s.upf", "scipy/signal/_filter.py", "cval = _discard_imag(cval)", "raise TypeError"],
    ["21053 ", "scipy/signal/_design.py", "np.argsort(-(1 / roots).imag)", "np.argsort(roots.imag)"],
    ["2 ", "scipy/signal/_filter.py", "return np.asarray(fill).astype(dtype)", "return _fill_item(fill.item(), dtype)"],
    ["2 ", "scipy/signal/_filter.py", 'if dtype.kind == "u" and isinstance(fill, np.generic)', "if False and isinstance(fill, np.generic)"],
    ["2 ", "scipy/signal/_filter.py", "(int if dtype.kind in", "(float if dtype.kind in"],
    ["2 ", "scipy/signal/_filter.py", "    if isinstance(fill, np.ndarray):\n", "    if len(np.atleast_1d(fill)) > 1:\n        raise ValueError(\"`fillvalue` must be scalar or an array with one element.\")\n    if isinstance(fill, np.ndarray):\n"],
    ["3 (e", "scipy/linalg.py", "s = _expm_squarings(A, nrm)", "s = max(0, int(_math.ceil(_math.log2(nrm / _THETA13))))"],
    ["3 (e", "scipy/linalg.py", "_expm_diagonals(R, A *", "abs(A *"],
    ["4 s.symiirorder1", "scipy/signal/_splines.py", "abs(weight) ** 2 <= precision * precision", "abs(weight) <= precision"],
    ["4 s.symiirorder2", "scipy/signal/_splines.py", "if r <= -1:", "if False:"],
    ["4 s.symiirorder2", "scipy/signal/_splines.py", "if c0 else math.inf * cssq", "if c0 else 0.0"],
    ["5 s.upf", "scipy/signal/_filter.py", "cval = float(cval.item())", "pass"],
    ["5 s.lfi", "scipy/signal/_filter.py", "if len(a) > 1 and not -x.ndim <= axis < x.ndim:", "if len(a) > 1 and x.ndim == 0:"],
    ["0 ", "scipy/signal/_design.py", "np.zeros(0, b.dtype)", "np.roots(b)"],
    ["0 ", "scipy/signal/_design.py", "np.zeros(0, a.dtype)", "np.roots(a)"],
  ];
  try {
    const source = read("scipy_signal_backlog.py"), expected = cases(read("scipy_signal_backlog.out"));
    for (const part of ["scipy", "numpy"]) cpSync(join(root, "lib", part), join(dir, part), { recursive: true });
    for (const [prefix, file, before, after] of mutants) {
      const path = join(dir, file), original = readFileSync(path, "utf8");
      assert.ok(original.includes(before), before);
      writeFileSync(path, original.replace(before, after));
      const got = cases(py("-c", "import sys\nsys.path.insert(0, " + JSON.stringify(dir) + ")\n" + source));
      writeFileSync(path, original);
      const rows = (all: string[]) => all.filter(row => row.startsWith(prefix));
      assert.ok(rows(expected).length > 0, prefix);
      assert.notDeepEqual(rows(got), rows(expected), "survived: " + before);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
