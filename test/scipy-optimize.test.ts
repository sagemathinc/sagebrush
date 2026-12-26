import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// lib/scipy/optimize.py where it is not SciPy (scipy-tests/test_optimize.py
// compares the rest with SciPy itself): what it does not implement raises
// NotImplementedError, never a plausible answer; a callback's form is read
// without the inspect module.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("scipy.optimize: derivative forms and types not ported raise NotImplementedError", () => {
  const out = py(`
import numpy as np
from scipy.optimize import minimize
f = lambda x: float(np.sum((x - 1.0) ** 2))
cases = [
    lambda: minimize(f, [0.0, 0.0], method="trust-krylov", jac=lambda x: 2 * (x - 1.0), hess="cs"),
    lambda: minimize(f, [0.0], method="Newton-CG", jac=lambda x: 2 * (x - 1.0), hess="3-point"),
    lambda: minimize(f, np.zeros(3), method="dogleg", jac=lambda x: x - 1 + 0j, hess=lambda x: np.eye(3) + 1.0),
    lambda: minimize(f, np.ones(2, dtype=np.float32), method="trust-ncg", jac=lambda x: x, hessp=lambda x, p: p),
    lambda: minimize(f, np.zeros(2), method="Newton-CG", jac=lambda x: (x - 1).astype(np.float32)),
    lambda: minimize(f, np.zeros(2), method="trust-exact", jac=lambda x: x - 1 + 0j, hess=lambda x: np.eye(2)),
    lambda: minimize(f, np.zeros(2), method="trust-ncg", jac=lambda x: x - 1, hess=lambda x: np.eye(2) + 0j),
    lambda: minimize(f, np.zeros(2), method="trust-ncg", jac=lambda x: x - 1, hessp=lambda x, p: p + 0j),
    lambda: minimize(f, np.zeros(2), method="Newton-CG", jac=lambda x: x - 1, hessp=lambda x, p: p + 0j),
]
for c in cases:
    try:
        c()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0])
`);
  assert.equal(out, [
    "NotImplementedError scipy.optimize: trust-krylov with hess='cs'",
    "NotImplementedError scipy.optimize: Newton-CG with hess='3-point'",
    "NotImplementedError scipy.optimize: dogleg with jac dtype complex128",
    "NotImplementedError scipy.optimize: trust-ncg with x0 dtype float32",
    "NotImplementedError scipy.optimize: Newton-CG with jac dtype float32",
    "NotImplementedError scipy.optimize: trust-exact with jac dtype complex128",
    "NotImplementedError scipy.optimize: trust-ncg with hess dtype complex128",
    "NotImplementedError scipy.optimize: trust-ncg with hessp dtype complex128",
    "NotImplementedError scipy.optimize: Newton-CG with hessp dtype complex128",
    "",
  ].join("\n"));
});

test("scipy.optimize: a callback taking intermediate_result gets the result, in each form inspect.signature reads", () => {
  const out = py(`
import numpy as np
from scipy.optimize import minimize
f = lambda x: float((x[0] - 2.0) ** 2 + (x[1] + 1.0) ** 2)
got = []
def by_name(intermediate_result):
    got.append(("def", type(intermediate_result).__name__))
class ByMethod:
    def cb(self, intermediate_result):
        got.append(("method", type(intermediate_result).__name__))
class ByCall:
    def __call__(self, intermediate_result):
        got.append(("call", type(intermediate_result).__name__))
def classic(xk):
    got.append(("classic", type(xk).__name__))
for cb in (by_name, ByMethod().cb, ByCall(), classic, lambda xk, *a: got.append(("varargs", type(xk).__name__))):
    minimize(f, [0.0, 0.0], method="CG", callback=cb, options={"maxiter": 1})
print(sorted(set(got)))
`);
  assert.equal(out, "[('call', 'OptimizeResult'), ('classic', 'ndarray'), ('def', 'OptimizeResult'), ('method', 'OptimizeResult'), ('varargs', 'ndarray')]\n");
});

// #6623: options={"workers": 1} is SciPy's builtin map (an int passed through
// to be called raised TypeError). As SciPy 1.18.1 (#8642's review, black-box):
// a false value (0, False, a callable whose bool is False) is the builtin map,
// a callable is called, anything else is read with int() (1, "1", 1.5,
// np.True_, a 0-d array are map; an n-d array is a TypeError, "bad" a
// ValueError, -2 a RuntimeError), and only when a finite difference needs it:
// with an analytic gradient a pool's worker count is never read. A pool (-1,
// an int above 1) is refused, as Sagebrush has none.
test("scipy.optimize: workers=1 is the builtin map, a pool is refused", () => {
  const out = py(`
import numpy as np
from scipy.optimize import minimize
from scipy import optimize
f = lambda x: float(np.sum((x - 2.0) ** 2))
jac = lambda x: 2 * (x - 2.0)
used = []
def mapper(fn, it):
    used.append(m)
    return map(fn, it)
class Off:
    def __bool__(self):
        return False
    def __call__(self, fn, it):
        raise RuntimeError("mapper unavailable")
def run(w, **kw):
    try:
        r = minimize(f, [0.0, 1.0], method=m, options={"workers": w}, **kw)
        same = (r.nfev, r.njev, r.nit, r.x.tolist()) == (ref.nfev, ref.njev, ref.nit, ref.x.tolist())
        return "same" if same else "differs %s" % np.round(r.x, 6).tolist()
    except Exception as e:
        return type(e).__name__
for m in ("BFGS", "CG"):
    ref = minimize(f, [0.0, 1.0], method=m)
    print(m, *[run(w) for w in (1, np.int64(1), mapper, 0, False, np.int64(0), np.False_, Off(), np.True_, "1",
                                1.5, np.array(1))])
    print(m, *[run(w) for w in (np.array([1]), np.array([[1]]), np.array([1, 1]), -2, "bad", 2, -1)])
    ref = minimize(f, [0.0, 1.0], method=m, jac=jac)
    print(m, "jac", *[run(w, jac=jac) for w in (2, -1)])
print(used.count("BFGS") > 0, used.count("CG") > 0)
for w in (1, 0):
    print(optimize.approx_derivative(f, [0.0, 1.0], workers=w).round(6).tolist())
`);
  const each = (m: string) => [
    `${m}` + " same".repeat(12),
    `${m} TypeError TypeError ValueError RuntimeError ValueError NotImplementedError NotImplementedError`,
    `${m} jac same same`,
  ];
  assert.equal(out, [...each("BFGS"), ...each("CG"), "True True", "[-4.0, -2.0]", "[-4.0, -2.0]", ""].join("\n"));
});

// OPT671-WORK-1 (the correctness review): what an optimizer step keeps at once is admitted
// together against the array limit, before its first array (_numpy's
// _admit_work, admitWork's message). Each pair: one byte under the step's
// admission it is refused, with the function never called; at the admission
// it runs (the control). The Jacobian's differences are written into it as
// they are made, so one n x m array is its peak, charged with the vectors
// beside it (scipy-tests/test_optimize_memory.py traces the true peak under
// CPython against the same charge); a long input with one output, one-sided,
// is the correctness review's second case.
test("scipy.optimize: each step's working memory is admitted at once, refused one byte under it", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const np = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const F = require("../src/runtime/format");
  const s = notebookSession(() => {}, { captureStreams: true });
  await s.ready;
  await s.handle({
    id: 1,
    code: [
      "import numpy as np",
      "from scipy.optimize import approx_fprime, minimize, rosen, rosen_hess",
      "from scipy.optimize import _dense_difference, root, least_squares",
      "import scipy._lsq, scipy._minpack",
      "calls = [0]",
      "def sq(x):",
      "    calls[0] += 1",
      "    return x * x",
      "def ros(x):",
      "    calls[0] += 1",
      "    return rosen(x)",
      "X32 = np.ones(32); F32 = np.ones(32); H32 = np.full(32, 1e-6); X16 = np.zeros(16); ONE = np.zeros(32, bool)",
      "X128 = np.ones(128); F1 = np.ones(1); H128 = np.full(128, 1e-6); SIDED = np.ones(128, bool)",
      "def first_sq(x):",
      "    calls[0] += 1",
      "    return x[:1] * x[:1]",
      "CASES = {",
      "    '2-point': lambda: _dense_difference(sq, X32, F32, H32, ONE, '2-point', map),",
      "    '3-point': lambda: _dense_difference(sq, X32, F32, H32, ONE, '3-point', map),",
      "    'cs': lambda: _dense_difference(sq, X32, F32, H32, ONE, 'cs', map),",
      "    '3-point one-sided 128 x 1': lambda: _dense_difference(first_sq, X128, F1, H128, SIDED, '3-point', map),",
      "    'Newton-CG': lambda: minimize(ros, X16, method='Newton-CG', jac=lambda x: x, hess=rosen_hess),",
      "    'trust-ncg': lambda: minimize(ros, X16, method='trust-ncg', jac=lambda x: x, hessp=lambda x, p: p),",
      "    'trust-exact': lambda: minimize(ros, X16, method='trust-exact', jac=lambda x: x, hess=rosen_hess),",
      "    'BFGS': lambda: minimize(ros, X16, method='BFGS', options={'maxiter': 2}),",
      "    'Nelder-Mead': lambda: minimize(ros, X16, method='Nelder-Mead', options={'maxiter': 2}),",
      "    'L-BFGS-B': lambda: minimize(ros, X16, method='L-BFGS-B', options={'maxiter': 2}),",
      "    'rosen_hess': lambda: rosen_hess(X16),",
      "    'hybr': lambda: root(lambda x: x, X16, jac=lambda x: np.eye(16)),",
      "    'lm': lambda: least_squares(lambda x: x, X16, method='lm', jac=lambda x: np.eye(16)),",
      "}",
      "def attempt(name):",
      "    calls[0] = 0",
      "    try:",
      "        CASES[name]()",
      "        return 'ok %d' % calls[0]",
      "    except MemoryError as e:",
      "        return 'MemoryError %d %s' % (calls[0], e)",
    ].join("\n"),
  });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const attempt = Obj.callObj(Obj.getattr(main, "__getitem__"), ["attempt"]);
  // (each step's admission: lib/scipy/optimize.py's _admit calls)
  const NEED: [string, number, string][] = [
    ["2-point", 8 * 32 * 32 + 16 * (16 * 32 + 8 * 32), "approx_derivative"],
    ["3-point", 8 * 32 * 32 + 16 * (16 * 32 + 8 * 32), "approx_derivative"],
    ["cs", 8 * 32 * 32 + 16 * (16 * 32 + 8 * 32), "approx_derivative"],
    ["3-point one-sided 128 x 1", 8 * 128 * 1 + 16 * (16 * 128 + 8 * 1), "approx_derivative"],
    ["Newton-CG", 16384 + 8 * (32 * 16 + 2 * 16 * 16), "Newton-CG's working memory"],
    ["trust-ncg", 16384 + 8 * 32 * 16, "trust-ncg's working memory"],
    ["trust-exact", 16384 + 8 * (32 * 16 + 12 * 16 * 16), "trust-exact's working memory"],
    ["BFGS", 8 * 8 * 16 * 16, "BFGS's inverse Hessian"],
    ["Nelder-Mead", 8 * 5 * 17 * 16, "Nelder-Mead's simplex"],
    // (L-BFGS-B's whole working memory, n = 16 and m = 10: the work lists and steps' temporaries at 32 bytes an
    // element, the result's s, y and rho, 1024 bytes a variable and 16 KiB fixed; traced by test_optimize_lbfgsb_memory.py)
    ["L-BFGS-B", 32 * (3 * 10 * 16 + 11 * 10 * 10 + 8 * 10) + 8 * (3 * 10 * 16 + 10) + 1024 * 16 + 16384, "L-BFGS-B's working memory"],
    ["rosen_hess", 8 * 4 * 16 * 16, "rosen_hess"],
    ["hybr", (128 + 256) * 16 * 16 + 2048 * 32, "MINPACK"],
    ["lm", (128 + 256) * 16 * 16 + 2048 * 32, "MINPACK"],
  ];
  const saved = { ...np.ARRAY_LIMITS };
  try {
    for (const [name, need, what] of NEED) {
      np.ARRAY_LIMITS.bytes = need - 1;
      const under = F.str(Obj.callObj(attempt, [name]));
      assert.match(under, new RegExp(`^MemoryError 0 ${what} needs .* of working memory, more than Sagebrush's limit of`), `${name} one byte under ${need}`);
      np.ARRAY_LIMITS.bytes = need;
      assert.match(F.str(Obj.callObj(attempt, [name])), ["rosen_hess", "hybr", "lm"].includes(name) ? /^ok 0$/ : /^ok [1-9]/, `${name} at ${need}`);
    }
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
});

test("scipy.optimize: L-BFGS-B's dnrm2 is correctly rounded at the ends of the double range, as BLAS's", () => {
  // (SciPy's OpenBLAS dnrm2 values; the subnormal and overflowing ends take _lb_nrm2_exact's integer path)
  const out = py(`
from scipy.optimize import _lb_dnrm2 as nrm
M = 1.7976931348623157e308
for v in ([5e-324], [1e-320, 3e-320], [M, M], [1e-160, 3e-160], [3e300, 4e300], [0.0, -0.0], [1e-310, 1e300]):
    print(nrm(len(v), v).hex())
`);
  assert.equal(out, [
    "0x0.0000000000001p-1022",
    "0x0.0000000001900p-1022",
    "inf",
    "0x1.1c894a6a87fdfp-530",
    "0x1.ddd4baa009303p+998",
    "0x0.0p+0",
    "0x1.7e43c8800759cp+996",
    "",
  ].join("\n"));
});

test("scipy.optimize: unsupported least-squares paths identify the option", () => {
  const out = py(`
from scipy.optimize import least_squares
f = lambda x: x - 1
for case in [
    lambda: least_squares(lambda x: x + x[0], [2., 3.], bounds=(0, 100)),
    lambda: least_squares(f, 0., method="dogbox"),
    lambda: least_squares(f, 0., tr_solver="lsmr"),
    lambda: least_squares(f, 0., jac="cs"),
    lambda: least_squares(f, 0., jac_sparsity=[[1]]),
]:
    try:
        case()
        print("no error")
    except NotImplementedError as e:
        print(str(e).split(" is not")[0])
`);
  assert.equal(out, [
    "scipy.optimize: least_squares method='trf' with coupled Jacobian (gesdd)",
    "scipy.optimize: least_squares method='dogbox'",
    "scipy.optimize: least_squares tr_solver='lsmr'",
    "scipy.optimize: least_squares jac='cs'",
    "scipy.optimize: least_squares jac_sparsity",
    "",
  ].join("\n"));
});

// A deliberate difference from SciPy 1.18.1. MINPACK keeps the residual
// SciPy hands it by reference, so a function that fills and returns one
// buffer overwrites the accepted residual at every trial point, and SciPy
// reports convergence where there is none. Here each result is copied.
// The proof is in the assertions: at the returned x the residual,
// evaluated afresh, is zero, or J^T f is (the least-squares optimum).
test("scipy.optimize: a residual function that reuses its buffer converges (SciPy's does not)", () => {
  const out = py(`
import numpy as np
from scipy.optimize import least_squares, root
buf = np.zeros(2)
def f(x):
    buf[0] = x[0]**2 + x[1] - 3
    buf[1] = x[0] - x[1]**2 + 1
    return buf
def fresh(x):
    return f(x).copy()
for method in ("hybr", "lm"):
    r = root(f, [1.0, 2.0], method=method)
    print(method, r.success, np.max(np.abs(fresh(r.x))) < 1e-9, r.x.tolist() == root(fresh, [1.0, 2.0], method=method).x.tolist())
A, b, three = np.array([1.0, 2.0, 3.0]), np.array([1.0, 1.0, 5.0]), np.zeros(3)
def g(x):
    three[:] = A * x[0] - b
    return three
for method in ("trf", "lm"):
    r = least_squares(g, [4.0], method=method)
    print(method, r.success, abs(np.dot(A, A * r.x[0] - b)) < 1e-6)
one = np.zeros(1)
def line(x):
    one[0] = x[0] - 2
    return one
for method in ("trf", "lm"):
    for jac in ("2-point", "3-point"):
        r = least_squares(line, [1.0], jac=jac, method=method)
        s = least_squares(lambda x: line(x).copy(), [1.0], jac=jac, method=method)
        print(method, jac, r.success, abs(r.x[0] - 2) < 1e-6, r.x.tolist() == s.x.tolist(), r.nfev == s.nfev)
`);
  assert.equal(out, "hybr True True True\nlm True True True\ntrf True True\nlm True True\n"
    + ["trf 2-point", "trf 3-point", "lm 2-point", "lm 3-point"].map((l) => l + " True True True True\n").join(""));
});

test("SLSQP where SciPy is wrong or refuses: a constraint that writes into its argument, a float32 start, no limits at all", () => {
  // (SciPy 1.18.1 calls [7, 7, 7] a success, refuses float32, and has an IndexError for the last)
  const out = py(`
import numpy as np, warnings
from scipy.optimize import LinearConstraint, minimize
warnings.simplefilter("ignore")
def total(x):
    s = x.sum() - 1
    x[:] = 7
    return s
r = minimize(lambda x: float(x @ x), np.arange(3.0), method="SLSQP", constraints={"type": "ineq", "fun": total})
print(r.success, r.x.round(4).tolist())
r = minimize(lambda x: float((x - 1) @ (x - 1)), np.zeros(2, np.float32), method="SLSQP", constraints=LinearConstraint([[1, 1]]))
print(r.success, r.x.round(4).tolist(), r.x.dtype)
`);
  assert.equal(out, "True [0.3333, 0.3333, 0.3333]\nTrue [1.0, 1.0] float64\n");
});
