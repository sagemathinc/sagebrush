import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// lib/scipy/interpolate.py where it is not SciPy (scipy-tests/test_interpolate.py
// compares the rest with SciPy itself): what it does not implement raises
// NotImplementedError naming it (a name it lacks: the AttributeError of the
// _not_yet module, so hasattr() is False), never a plausible answer; scipy.interpolate
// loads as a submodule of scipy.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("scipy.interpolate: what is not ported raises NotImplementedError, or AttributeError for a name", () => {
  const out = py(`
import numpy as np
import scipy.interpolate as si
from scipy.interpolate import interp1d, CubicSpline, PPoly
x, y = [0.0, 1.0, 2.0, 3.0], [0.0, 1.0, 4.0, 9.0]
cases = [
    lambda: si.NdBSpline,
    lambda: si.bisplrep([0, 1, 2, 3], [0, 1, 0, 1], y, kx=1, ky=1, task=1),
]
for c in cases:
    try:
        c()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0].split(":")[0])
    except AttributeError as e:
        print("AttributeError", str(e).split(": ")[1].split(" is not")[0])
try:
    si.no_such_name
except AttributeError as e:
    print("AttributeError", e)
`);
  assert.equal(out, [
    "AttributeError scipy.interpolate.NdBSpline",
    "NotImplementedError bisplrep(task=1), going on from an earlier fit,",
    // (and that it is not in Sagebrush yet: the _not_yet module, src/runtime/modules.ts)
    "AttributeError module 'scipy.interpolate' has no attribute 'no_such_name': scipy.interpolate.no_such_name is not in Sagebrush yet (to find what is: sagebrush --search no_such_name --mode python, or the search box)",
    "",
  ].join("\n"));
});

test("scipy.interpolate.interp1d: the kinds that are splines, as SciPy", () => {
  const cases = join(__dirname, "../../test/scipy_interp1d_cases");
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), cases + ".py"], { encoding: "utf8" }), readFileSync(cases + ".expected", "utf8"));
});

// (the kernels are fetched at their first call: what computed without them before still does)
test("scipy.interpolate: splines without the packs' kernels", () => {
  const out = py(`
import sys
sys.modules["_algos"] = sys.modules["_packs"] = None
import numpy as np
from scipy.interpolate import BSpline, make_interp_spline, make_lsq_spline
x = np.arange(60.0)
print(abs(make_interp_spline(x, np.sin(x))(x) - np.sin(x)).max() < 1e-12, make_lsq_spline(x, x, [0.0] * 4 + [59.0] * 4).c.round(9).tolist() == [0, 19.666666667, 39.333333333, 59])
t = 1.7e9 + 86400 * x
s = make_interp_spline(t, np.where(x % 4 < 2, 1.0, -1.0), 5, bc_type=([(3, 0.0), (4, 0.0)],) * 2)
print(abs(float(s((t[0] + t[1]) / 2)) - 1.4283387336924946) < 1e-12)
from scipy.interpolate import splprep, splrep, sproot
(t, c, k), u = splprep([[3.0, 3.0], [4.0, 4.0]], u=[0.0, 1.0], k=1, s=1.0, per=True)
print([v.tolist() for v in splrep([0.0, 1.0], [3.0, 3.0], k=1, s=1.0, per=True)[:2]], t.tolist(), [v.tolist() for v in c], k)
print(np.isnan(splrep([0.0, 0.0, 1.0, 2.0], [1.0, 2.0, 0.0, 1.0], k=1, s=0)[1]).any(), len(sproot(splrep(1.7e15 + x, (-1.0) ** x), 100)))
for f in (lambda: BSpline.design_matrix(x, [0.0] * 4 + [59.0] * 4, 3), lambda: make_lsq_spline(x, x, [0.0] * 4 + [59.0] * 4, method="norm-eq")):
    try:
        f()
    except ImportError:
        print("ImportError")
`);
  assert.equal(out, [
    "True True",
    "True",
    // (SciPy 1.18.1's answers: two points of a closed curve, which needs no smoothing; NaN coefficients for a repeated site)
    "[[-1.0, 0.0, 1.0, 2.0], [3.0, 3.0, 0.0, 0.0]] [-1.0, 0.0, 1.0, 2.0] [[3.0, 3.0], [4.0, 4.0]] 1",
    "True 59",
    "ImportError",
    "ImportError",
    "",
  ].join("\n"));
});

// (#4409: a capability probe of a name not ported, hasattr() or getattr() with a default, answered False/None
// rather than raising NotImplementedError out of the module's __getattr__; dir() still lists SciPy's names)
test("scipy.interpolate: hasattr() of a name not ported is False, and its error says it is not in Sagebrush yet", () => {
  const out = py(`
import inspect
import scipy.interpolate as si
names = [n for n in dir(si) if not n.startswith("_") and n not in si.__all__ and not inspect.ismodule(getattr(si, n, None))]
print([n for n in ("NdPPoly", "NdBSpline", "lagrange", "make_splrep", "Rbf", "interp2d") if n not in names])
print(len(names) > 10, [n for n in names if hasattr(si, n)])
print(hasattr(si, "Akima1DInterpolator"), hasattr(si, "make_interp_spline"), hasattr(si, "interp1d"), hasattr(si, "no_such_name"))
print(getattr(si, "NdBSpline", None), "Akima1DInterpolator" in dir(si), len(inspect.getmembers(si)) > 6)
try:
    si.NdBSpline
except AttributeError as e:
    print(e.name, e)
try:
    from scipy.interpolate import NdBSpline
except ImportError as e:
    print(e)
`);
  const hint = (n: string) => `scipy.interpolate.${n} is not in Sagebrush yet (to find what is: sagebrush --search ${n} --mode python, or the search box)`;
  assert.equal(out, [
    "[]",
    "True []",
    "True True True False",
    "None True True",
    "NdBSpline module 'scipy.interpolate' has no attribute 'NdBSpline': " + hint("NdBSpline"),
    "cannot import name 'NdBSpline' from 'scipy.interpolate': " + hint("NdBSpline"),
    "",
  ].join("\n"));
});

test("scipy.interpolate as an attribute of scipy, and the rows of the gap first seen in published notebooks", () => {
  const out = py(`
import scipy
print(scipy.interpolate.__name__)
from scipy.interpolate import interp1d, CubicSpline
f = interp1d([0, 1, 2], [0, 10, 20])
print(abs(float(f(1.5)) - 15) < 1e-12, abs(float(CubicSpline([0, 1, 2, 3], [0, 1, 8, 27])(1.5)) - 3.375) < 0.2)
print(float(CubicSpline([0, 1, 2, 3], [0, 1, 8, 27])(1.5)))
`);
  assert.equal(out, "scipy.interpolate\nTrue True\n3.375000000000001\n"); // (as SciPy prints it)
});

test("scipy.interpolate.interp1d: a few float points (the fast path) as the general evaluation, on a grid", () => {
  // (interp1d.__call__ takes a float, a float64 scalar or 0-d array, or up to 16 float points point by point;
  // each answer here is compared with _Interpolator1D.__call__'s, the general path, in type, dtype, shape,
  // strides, values (float.hex) and error; and an ascending x skips the sort with the sorted gathers' copies)
  const out = py(`
import numpy as np
from scipy.interpolate import interp1d
from scipy.interpolate import _Interpolator1D
nan, inf = float('nan'), float('inf')
def key(f, xn):
    try:
        r = f(xn)
    except Exception as e:
        return ('E', type(e).__name__, str(e))
    vals = [complex(v) for v in np.asarray(r, dtype=complex).ravel().tolist()]
    return (type(r).__name__, str(r.dtype), r.shape, r.strides,
            [(v.real.hex() if v.real == v.real else 'nan', v.imag.hex() if v.imag == v.imag else 'nan') for v in vals])
x = np.array([-1.0, 0.0, 0.5, 0.5, 2.0, 3.5])
ys = [(np.array([1.0, -2.0, 0.25, 4.0, 1e300, -0.0]), -1),
      (np.array([[1.0, 2.0], [0.0, -1.0], [3.0, 3.0], [5.0, 1.0], [2.0, 2.0], [7.0, -7.0]]), 0),
      (np.array([[1.0, 0.0, 3.0, 5.0, 2.0, 7.0], [2.0, -1.0, 3.0, 1.0, 2.0, -7.0]]), -1),
      (np.array([1, 2, 3, 4, 5, 6]), 0),
      (np.array([1 + 1j, 2, 3j, 4, 5, 6]), 0)]
fills = [dict(), dict(bounds_error=False), dict(bounds_error=False, fill_value=0.5),
         dict(fill_value='extrapolate'), dict(bounds_error=False, fill_value=(-1.0, 1.0)),
         dict(bounds_error=False, fill_value=1j)]
pts = [-2.0, -1.0, 0.0, 0.25, 0.5, 1.0, 3.5, 4.0, nan, inf, -inf]
xns = pts + [np.float64(0.75), np.array(1.25), [0.0, 0.3, 5.0], np.array([0.5, -3.0]), [0.1] * 16]
n = bad = 0
for kind in ['linear', 'nearest', 'nearest-up', 'previous', 'next']:
    for y, axis in ys:
        for fk in fills:
            f = interp1d(x, y, kind=kind, axis=axis, **fk)
            for xn in xns:
                n += 1
                if key(f, xn) != key(lambda v: _Interpolator1D.__call__(f, v), xn):
                    bad += 1
                    print('differs', kind, y.dtype, axis, fk, xn)
fast = sum(interp1d(x, ys[0][0], kind=k, bounds_error=False)._evaluate_points([0.25, 9.0], (2,))[0] is not None
           for k in ['linear', 'nearest', 'nearest-up', 'previous', 'next'])
print(n, bad, fast)
xs = np.array([0.0, 1.0, 1.0, 2.0]); yv = np.array([[1.0, 2.0, 3.0, 4.0]])
for copy in (True, False):
    g = interp1d(xs, yv, copy=copy)
    print(g.x is xs, g.y is yv, g.x.tolist() == xs.tolist(), g.y.flags['C_CONTIGUOUS'], g.y.tolist() == yv.tolist())
`);
  assert.equal(out, "2400 0 5\nFalse False True True True\nFalse False True True True\n");
});

test("interp1d's fast paths leave to the general path: a read-only provider's array, complex data, a non-bool bounds_error, a wide row", () => {
  // (each as master gives it: the constructor's arrays writable copies; a complex fill's NaN bytes kept; a
  // bounds_error array's ambiguous truth raised; a wide 2-D y evaluated by the array kernels)
  const out = py(`
import numpy as np
from scipy.interpolate import interp1d
class Frozen:
    def __array__(self, dtype=None, copy=None):
        a = np.array([2., 3.], dtype=dtype)
        a.flags.writeable = False
        return a
f = interp1d([0., 1.], Frozen())
f.y[0] = 9.
print(float(f(0.0)))
fill = np.frombuffer(bytes.fromhex("0000000000000040785600000000f07f"), dtype=np.complex128)
print(interp1d([0., 1.], [1.+3j, 2.+4j], kind="nearest", bounds_error=False, fill_value=fill)(2.0).tobytes().hex())
try:
    interp1d([0., 1.], [2., 3.], bounds_error=np.array([True, False]))(0.5)
except ValueError:
    print("ValueError")
class LazyLinear(interp1d):
    def __init__(self, x, y):
        self.pending = (x, y)
    def _prepare_x(self, x):
        if self.pending is not None:
            super().__init__(*self.pending)
            self.pending = None
        return super()._prepare_x(x)
print(float(LazyLinear([0., 1.], [10., 20.])(0.5)))
y = np.arange(65536.).reshape(8, 8192)
print(interp1d(np.linspace(0., 1., 8), y, axis=0, bounds_error=False)([0.37, 0.58]).shape)
# (which path ran: the point-by-point one takes data of up to _FAST_X_MAX = 16 columns, none wider, for every kind;
# and __call__ does not even ask it for wider data)
kinds = ['linear', 'nearest', 'nearest-up', 'previous', 'next']
for cols in (16, 17, 8192):
    yw = np.arange(8. * cols).reshape(8, cols)
    print(cols, [interp1d(np.linspace(0., 1., 8), yw, axis=0, kind=k, bounds_error=False)
                 ._evaluate_points([0.37, 0.58], (2,))[0] is not None for k in kinds])
asked = []
points = interp1d._evaluate_points
interp1d._evaluate_points = lambda self, vs, shape: (asked.append(len(vs)), points(self, vs, shape))[1]
try:
    for cols in (16, 17, 8192):
        yw = np.arange(8. * cols).reshape(8, cols)
        calls = []
        for k in kinds:
            del asked[:]
            interp1d(np.linspace(0., 1., 8), yw, axis=0, kind=k, bounds_error=False)([0.37, 0.58])
            calls.append(list(asked))
        print(cols, calls)
finally:
    interp1d._evaluate_points = points
`);
  assert.equal(out, ["9.0", "0000000000000040785600000000f07f", "ValueError", "15.0", "(2, 8192)",
    "16 [True, True, True, True, True]", "17 [False, False, False, False, False]",
    "8192 [False, False, False, False, False]",
    "16 [[2], [2], [2], [2], [2]]", "17 [[], [], [], [], []]", "8192 [[], [], [], [], []]", ""].join("\n"));
});

test("interp1d's linear points on 1-d data in one runtime call: the general path's result, view, bytes and errors", () => {
  // (a delay solver's history lookup and its neighbours, each compared with _Interpolator1D.__call__: type, dtype,
  // shape, strides, flags and raw bytes (NaN payloads kept), or the error; the runtime call refuses what the loop did
  // not take (a fill of None or of two values, a non-bool bounds_error), strided or reversed data are still exact,
  // and an interpolator turned to extrapolate keeps np.interp's ends; a scalar's result is master's 0-d view of its
  // one-column rows)
  const out = py(`
import numpy as np, struct
from scipy.interpolate import interp1d, _Interpolator1D
def key(f, xn):
    try:
        r = f(xn)
    except Exception as e:
        return ('E', type(e).__name__, str(e))
    return (type(r).__name__, str(r.dtype), r.shape, r.strides, r.flags.owndata, r.flags.writeable, r.tobytes().hex())
pay = struct.unpack('>d', bytes.fromhex('fff8000000000042'))[0]
x = np.array([0.0, 0.5, 0.5, 1.0, 2.0, 4.0])
y = np.array([1.0, -0.0, 3.0, pay, 1e308, -1e308])
def make(m):
    f = interp1d(x, y, bounds_error=False, fill_value=np.array([y[-1]]))
    if m == 1: f._fill_value_below = None
    elif m == 2: f.bounds_error = 0
    elif m == 3:
        xx = np.zeros(12); xx[::2] = x; f.x = xx[::2]
        yy = np.zeros(18); yy[::3] = y; f.y = yy[::3]
    elif m == 4: f.y = y[::-1]
    elif m == 5: f._fill_value_above = np.array([1.0, 2.0])
    elif m == 6: f.fill_value = 'extrapolate'
    elif m == 7: f.bounds_error = True
    return f
pts = [-1.0, 0.0, 0.25, 0.5, 0.75, 1.5, 3.0, 4.0, 9.0, float('nan'), pay, -0.0, 5e-324, float('inf')]
xns = pts + [np.float64(0.3), np.array(2.5), np.array([0.1, 3.0, 7.0]), [0.6, -2.0], [0.2] * 16]
n = bad = 0
for m in range(8):
    f = make(m)
    for xn in xns:
        n += 1
        if key(f, xn) != key(lambda v: _Interpolator1D.__call__(f, v), xn):
            bad += 1
            print('differs', m, xn)
h = interp1d(x, y, bounds_error=False, fill_value=y[-1])
r = h(1.5)
print(n, bad, r.shape, r.base.shape, r.flags.owndata, r.tobytes().hex())
# (an infinite slope: the right knot's value where the left one's is NaN, and equal infinite ends their value)
inf = float('inf')
k = interp1d([0.0, 1.0, 2.0, 3.0], [-inf, 5.0, inf, inf])
print([float(k(v)) for v in (0.5, 1.5, 2.5)], [float(v) for v in k([0.5, 2.5])])
# (an instance's own _finish_y is called once, as for any other call, whatever it returns; a signaling NaN fill
# comes back with its bits, as SciPy's (master's Python rows gave those once warmed, a quieted NaN when cold))
c = interp1d([0.0, 1.0], [0.0, 1.0], bounds_error=False)
calls = []
c._finish_y = lambda y, shape: calls.append(shape) or ("custom" if len(calls) > 1 else None)
snan = np.frombuffer(bytes.fromhex("560000000000f07f"), dtype="<f8").copy()
print(c(0.5), calls, interp1d([0.0, 1.0], [0.0, 1.0], bounds_error=False, fill_value=snan)(-1.0).tobytes().hex())
# (the runtime call refuses a shape that is not non-negative ints of the points' count)
import _numpy
xa = np.array([0.0, 1.0])
print([_numpy.interp1d_linear_points([0.5] * 4, xa, xa, True, None, None, None, s) for s in ((-2, -2), (2.5, 1.6), (3,))])
`);
  assert.equal(out, [
    "152 0 () (1, 1) False 420000000000f8ff",
    "[-inf, inf, inf] [-inf, inf]",
    "None [()] 560000000000f07f",
    "[None, None, None]",
    "",
  ].join("\n"));
});

test("interp1d's ascending check refuses what x[1:] >= x[:-1] refused, before any scan", () => {
  // (a broadcast view of 2**36 points: the comparison's 64 GiB of bools refused, promptly, with its MemoryError;
  // a small zero-stride view and a strided one checked as before)
  const out = py(`
import numpy as np
from scipy.interpolate import interp1d
n = 2**36
x = np.broadcast_to(np.array([1.]), (n,)); y = np.broadcast_to(np.array([2.]), (n,))
try:
    interp1d(x, y, copy=False)
except MemoryError as e:
    print("MemoryError", e)
f = interp1d(np.broadcast_to(np.array([1.]), (3,)), np.array([1., 2., 3.]), copy=False)
g = interp1d(np.array([0., 9., 1., 9., 2.])[::2], np.array([1., 2., 3.]))
print(f.x.tolist(), f.y.tolist(), g(1.5).tolist())
`);
  assert.equal(out, [
    "MemoryError Unable to allocate 64.0 GiB for an array with shape (68719476735,) and data type bool",
    "[1.0, 1.0, 1.0] [1.0, 2.0, 3.0] 2.5",
    "",
  ].join("\n"));
});

test("interp1d's linear points on 2-d data in one runtime call: the general path's values and errors, bit for bit", () => {
  // (a subclass takes the general path, the array kernels: each result's bytes, or its error, the same)
  const out = py(`
import numpy as np
from scipy.interpolate import interp1d
class General(interp1d):
    pass
x = np.array([-2.0, -0.5, 0.0, 0.0, 1.5, 4.0])
y = np.array([[1.0, -0.0, 3.0], [2.5, 1e300, -1.0], [0.0, 2.0, 7.0], [5.0, -4.0, 1.0], [-3.0, 0.5, 0.25], [8.0, 6.0, -2.0]])
yi = y.copy(); yi[1, 1] = np.inf; yi[4, 2] = -np.inf; yi[5, 0] = np.nan  # (0 * inf at a knot: a NaN, sign bit and all)
pts = [-2.0, -1.25, -0.5, 1.5, 3.0, 4.0, -0.0, 5.0, -3.0, float("inf"), float("-inf"), float("nan"), 0.75, 2.0]
same, n = 0, 0
for data, axis in [(y, 0), (y.T.copy(), -1), (np.asfortranarray(y.T), 1), (yi, 0), (yi.T.copy(), -1)]:
    for be, fill in [(False, np.nan), (None, "extrapolate"), (False, np.array([9.0, -9.0, 0.5])), (False, -1.0), (True, np.nan)]:
        a, b = interp1d(x, data, axis=axis, bounds_error=be, fill_value=fill), General(x, data, axis=axis, bounds_error=be, fill_value=fill)
        for p in pts + [pts[:3], np.array(pts[3:6])]:
            r = []
            for f in (a, b):
                try:
                    v = f(p)
                    r.append((v.shape, v.dtype.str, v.tobytes()))
                except Exception as e:
                    r.append((type(e).__name__, str(e)))
            n += 1
            same += r[0] == r[1]
print(same, n)
`);
  assert.equal(out, "400 400\n");
});

test("interp1d's point-by-point lookups on a 2**32-point broadcast view: the general path's answer, promptly", () => {
  // (the bisection's midpoint exact past 2**31: a 32-bit one stopped advancing and never returned)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
from scipy.interpolate import interp1d
n = 2**32
f = interp1d(np.broadcast_to(np.array([0.0]), (n,)), np.broadcast_to(np.array([[1.0, 2.0]]), (n, 2)), axis=0,
             assume_sorted=True, copy=False, bounds_error=False, fill_value=-1.0)
g = interp1d(np.broadcast_to(np.array([0.0]), (n,)), np.broadcast_to(np.array([1.0]), (n,)), assume_sorted=True,
             copy=False, bounds_error=False, fill_value=-1.0)
for h in (f, g):
    try:
        print(h(1.0).tolist())
    except MemoryError:
        print("MemoryError")
# (an exact knot: the one-dimensional bisection itself, past 2**31)
print(g(0.0).tolist())
`], { encoding: "utf8", timeout: 60_000 });
  assert.equal(out, "MemoryError\n-1.0\n1.0\n");
});

test("interp1d on a broadcast view of more knots than a double counts exactly: the general path's MemoryError, promptly", () => {
  // (past 2**53 the bisection's midpoint can't advance in doubles: such a view never takes the kernels)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
from scipy.interpolate import interp1d
n = 2**53 + 2
f = interp1d(np.broadcast_to(np.array([0.0]), (n,)), np.broadcast_to(np.array([[1.0, 2.0]]), (n, 2)), axis=0,
             assume_sorted=True, copy=False, bounds_error=False, fill_value=-1.0)
g = interp1d(np.broadcast_to(np.array([0.0]), (n,)), np.broadcast_to(np.array([1.0]), (n,)), assume_sorted=True,
             copy=False, bounds_error=False, fill_value=-1.0)
for h in (f, g):
    try:
        print(h(1.0).tolist())
    except MemoryError:
        print("MemoryError")
`], { encoding: "utf8", timeout: 60_000 });
  assert.equal(out, "MemoryError\nMemoryError\n");
});

test("interp1d on 2-d data along its last axis: the result, its shape and its strides are the transpose of the first axis's", () => {
  // (_reshape_yi takes yi.T there, not np.moveaxis: the same view)
  const out = py(`
import numpy as np
from scipy.interpolate import interp1d
x = np.linspace(0.0, 1.0, 7)
y = np.vstack([x * x, 1.0 - 3.0 * x, x ** 3 / 7.0])
xi = np.array([[0.05, 0.5], [1.2, -0.1]])
for ax in (-1, 1):
    a = interp1d(x, y, axis=ax, fill_value="extrapolate")(xi)
    b = np.moveaxis(interp1d(x, y.T, axis=0, fill_value="extrapolate")(xi), -1, 0)
    print(a.shape, a.tolist() == b.tolist(), a.flags.c_contiguous == b.flags.c_contiguous)
    s = interp1d(x, y, axis=ax)(0.3)
    print(s.shape, s.tolist() == interp1d(x, y.T, axis=0)(0.3).tolist())
`);
  assert.equal(out, "(3, 2, 2) True True\n(3,) True\n(3, 2, 2) True True\n(3,) True\n");
});

test("interp1d linear: each overflowing subtraction reported by np.errstate's over mode, on every path (#4918)", () => {
  // (SciPy's _call_linear subtracts x_new - x_lo, x_hi - x_lo, x_hi - x_new and x_hi - x_lo again as NumPy arrays:
  // each infinite difference of finite values is NumPy's "overflow encountered in subtract", raised, warned, printed
  // or ignored by the over mode, before any bounds check or fill; the fast paths (a float, a few points, the runtime
  // call) leave it to the general path, whose values are unchanged; infinite knots or points overflow nothing, and
  // an empty complex query subtracts nothing real)
  const out = py(`
import warnings
import numpy as np
from scipy.interpolate import interp1d
B = 1.7e308
def run(f, x, mode='raise'):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            with np.errstate(over=mode):
                r = f(x)
        except FloatingPointError as e:
            return "FloatingPointError: %s" % e
    return "%s %s" % (np.asarray(r).tolist(), [str(m.message) for m in w])
f = interp1d([-B, B], [[0., 10.]], fill_value='extrapolate')
print(run(f, 0.0), "|", run(lambda v: f._evaluate(np.array([v])), 0.0))
print(run(f, [0.0, 1.0]), "|", run(f, np.zeros(40)), "|", run(f, np.nan))
print(run(f, 0.0, 'warn'), "|", run(f, [0.0, 1.0], 'warn'), "|", run(f, 0.0, 'ignore'), "|", run(f, np.zeros(0)))
print(run(interp1d([-B, B], [[0., 10.]]), 0.0), "|", run(interp1d([-B, B], [[0., 10.]], bounds_error=False), 1.0))
g = interp1d([-B, -1.6e308], [[0., 10.]], fill_value='extrapolate')
print(run(g, B), "|", run(lambda v: np.round(g(v), 9), 0.0))
h = interp1d([1.6e308, B], [[0., 10.]], bounds_error=False, fill_value=7.)
print(run(h, -1e307), "|", run(h, -1e307, 'warn'), "|", run(h, [-1e307, 0.0], 'warn'))
print(run(interp1d([0., 1.], [[0., 10.]], fill_value='extrapolate'), np.array([], dtype=complex)))
x32 = np.array([-3e38, 3e38], dtype=np.float32)
print(run(interp1d(x32, np.array([[0., 10.]]), fill_value='extrapolate'), 0.0))
print(run(interp1d([-np.inf, 0., 1.], [[1., 2., 3.]], fill_value='extrapolate'), [-5.0, 0.5]))
print(run(interp1d([0., 1., 2.], [[0., 10., 30.]], fill_value='extrapolate'), [0.5, 1.5, 3.0]))
`);
  const E = "FloatingPointError: overflow encountered in subtract";
  assert.equal(out, [
    `${E} | ${E}`,
    `${E} | ${E} | ${E}`,
    "[0.0] ['overflow encountered in subtract', 'overflow encountered in subtract'] | " +
      "[[0.0, 0.0]] ['overflow encountered in subtract', 'overflow encountered in subtract'] | [0.0] [] | [[]] []",
    `${E} | ${E}`,
    `${E} | [170.0] []`,
    `${E} | [7.0] ['overflow encountered in subtract'] | [[7.0, 7.0]] ['overflow encountered in subtract']`,
    "[[]] []",
    E,
    "[[nan, 2.5]] ['invalid value encountered in divide']",
    "[[5.0, 20.0, 50.0]] []",
    "",
  ].join("\n"));
});

test("interp1d linear: np.errstate(over='print') writes one line to stderr per overflowing subtraction (#4918)", () => {
  // (the issue's interpolator subtracts x_hi - x_lo twice, so two lines, as SciPy's)
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
from scipy.interpolate import interp1d
f = interp1d([-1.7e308, 1.7e308], [[0., 10.]], fill_value='extrapolate')
with np.errstate(over='print'):
    print(f(0.0).tolist())
`], { encoding: "utf8" });
  assert.equal(r.stdout, "[0.0]\n");
  assert.equal(r.stderr, "Warning: overflow encountered in subtract\n".repeat(2));
});

test("an empty interp1d result, and NumPy's new empty arrays, have NumPy 2.5.1's zero strides (#5062)", () => {
  // (expected: NumPy 2.5.1 and SciPy 1.18.1's own output; a reshape with an unknown dimension makes its own strides)
  const out = py(`
import numpy as np
from scipy.interpolate import interp1d
print(interp1d([0., 1.], [0., 1.])(np.array([], dtype=float)).strides)
print(np.interp(np.array([]), [0., 1.], [0., 1.]).strides, np.interp(np.empty((0, 3)), [0., 1.], [0., 1.]).strides)
print(np.zeros(0).strides, np.empty((0, 3)).strides, np.ones((2, 0)).strides, (np.zeros(3)[:0] + 1).strides, np.zeros(3)[:0].strides)
e = np.empty(0, "int8")
print(e.reshape(0).strides, e.reshape(-1).strides, np.zeros((0, 3)).reshape((3, 0)).strides)
a = np.zeros((4, 3))[::2, :1]
print(a.reshape(2, 1).strides, a.reshape(2, -1).strides)
`);
  assert.equal(out, "(0,)\n(0,) (0, 0)\n(0,) (0, 0) (0, 0) (0,) (8,)\n(0,) (1,) (8, 8)\n(48, 8) (48, 48)\n");
});

test("SciPy 1.18.1 spline coefficients, scalar shapes and distinct FITPACK rounding", () => {
  const out = py(`
from scipy.interpolate import make_interp_spline, PPoly, splrep, sproot, splev
b = make_interp_spline([0, 1, 2, 3], [1, 2, -1, 0])
print(b.c.tolist(), b(.5).shape, b(.5).tolist())
print(b.integrate(0, 2, extrapolate=False).shape, b.derivative().k)
print(PPoly.from_spline(b).derivative().roots(extrapolate=False).tolist())
tck = splrep([0, 1, 2, 3], [1, 2, -1, 0])
print(splev(.5, tck).tolist(), sproot(tck).tolist())
`);
  assert.equal(out, [
    "[1.0, 6.666666666666667, -5.666666666666667, 0.0] () 2.5",
    "() 2",
    "[0.5871290708247231, 2.4128709291752766]",
    // (SciPy's sproot loses the zero at the last knot: y(3) = 0.  The exact zeros are (6 + sqrt(52))/8 and 3)
    "2.4999999999999996 [1.6513878188659978, 3.0]",
    "",
  ].join("\n"));
});

// A deliberate difference from SciPy 1.18.1. When FITPACK refuses its
// input, full_output=1 returns ier = 10 and, for splrep, coefficient and
// knot arrays (and in both procedures fp) that were never written: the
// numbers are whatever the allocator left, and change from run to run. Here
// they are NaN, with the same shapes, ier and message.
test("scipy.interpolate: refused FITPACK input with full_output has NaN where SciPy has uninitialised memory", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
from scipy.interpolate import splprep, splrep
x = np.arange(7.0)
(t, c, k), fp, ier, msg = splrep(x[::-1], x, full_output=1)
print(t.shape, c.shape, k, np.isnan(t).all(), np.isnan(c).all(), np.isnan(fp), ier, msg)
([t, c, k], u), fp, ier, msg = splprep([x, x], s=-1.0, full_output=1)
print(t.shape, [v.shape for v in c], k, np.isnan(fp), ier, msg)
`], { encoding: "utf8" });
  assert.equal(out, "(11,) (11,) 3 True True True 10 Error on input data\n(0,) [(0,), (0,)] 3 True 10 Error on input data\n");
});

// SciPy 1.18.1's message; not in scipy-tests/test_splines.py, since SciPy itself writes past an array for these knots
// (the last site beyond the base interval) and its process often ends with a segmentation fault.
test("scipy.interpolate: make_interp_spline with the last site past the base interval is singular, as in SciPy", () => {
  const out = py(`
from scipy.interpolate import make_interp_spline
try: make_interp_spline([0., 1, 2.5, 3, 4.5, 6, 7], [1., -1, 2, .5, 3, 0, 1], t=[-1]*4 + [2.5, 3, 4] + [6.5, 8, 8, 8])
except Exception as e: print(type(e).__name__, e)
`);
  assert.equal(out, "LinAlgError Colocation matrix is singular.\n");
});

// A deliberate difference from SciPy 1.18.1, whose construct_fast evaluates the coefficients as powers
// (design/scipy-deviations.md): the value is 1*(1 - x) + 3*x at x = 1/2, as from the constructor.
test("scipy.interpolate: BPoly.construct_fast is the Bernstein polynomial of its constructor", () => {
  const out = py(`
import numpy as np
from scipy.interpolate import BPoly
c, x = np.array([[1., 2.], [3., 4.]]), np.array([0., 1., 2.])
at = np.linspace(-.5, 2.5, 13)
p, q = BPoly(c, x), BPoly.construct_fast(c, x)
print(q(.5), 1*(1 - .5) + 3*.5, q.derivative().c.tolist())
print(p(at).tolist() == q(at).tolist(), p.integrate(0, 2) == q.integrate(0, 2), p.antiderivative().c.tolist() == q.antiderivative().c.tolist())
`);
  assert.equal(out, "2.0 2.0 [[2.0, 2.0]]\nTrue True True\n");
});

test("scipy.interpolate: PPoly.extend, BPoly.extend and PPoly.from_bernstein_basis", () => {
  // (the values are those of the polynomials, reckoned by hand)
  const out = py(`
import numpy as np
from scipy.interpolate import BPoly, CubicSpline, PPoly
p = PPoly([[1., 2.], [3., 4.]], [0., 1., 3.])   # x + 3, then 2(x - 1) + 4
p.extend([[5]], [4])                             # 5 on [3, 4]: a lower order
print(p.c.tolist(), p.x.tolist(), p([.5, 2., 3.5]).tolist())
p.extend([[1.], [0.], [2.]], [-1.])              # (x + 1)^2 + 2 on [-1, 0]: a higher one, before
print(p.c.tolist(), p.x.tolist(), p([-.5, .5, 2., 3.5]).tolist())
q = PPoly([[1.], [0.]], [1., 0.])                # decreasing breakpoints
q.extend([[2.], [-1.]], [-1.])
q.extend([[1j]], [2.])
print(q.x.tolist(), q([-.5, .5, 1.5]).tolist())
b = BPoly([[1.], [3.]], [0., 1.])                # 1 + 2x
b.extend([[4]], [2.])
print(b.c.tolist(), b([.5, 1.5]).tolist())
b.extend([[0.], [0.], [1.]], [3.])               # (x - 2)^2
print(b.c.tolist(), b([.5, 1.5, 2.5]).tolist())
b = BPoly([[1., 0.], [2., 0.], [3., 4.]], [0., 1., 3.])
print(PPoly.from_bernstein_basis(b).c.tolist(), PPoly.from_bernstein_basis(b, False).extrapolate)
y = np.array([[1., -2., 0., 3., 1.], [0., 1., 5., 2., 2.]])
s = CubicSpline([0., 1., 1.5, 4., 5.], y, axis=1)
r = PPoly.from_bernstein_basis(BPoly.from_power_basis(s))
at = np.linspace(-1, 6, 29)
print(r.axis, r(at).shape, bool(abs(r(at) - s(at)).max() < 1e-11))
c = p.c.copy()
for f in (lambda: p.extend([[1.]], [2.]), lambda: p.extend([[1., 1.]], [6., 5.]), lambda: p.extend([[1.]], [5., 6.]),
          lambda: p.extend([1.], [5.]), lambda: p.extend([[[1.]]], [5.]), lambda: p.extend([[1.]], [np.nan]),
          lambda: b.extend([[1.]] * 5, [2.]), lambda: PPoly.from_bernstein_basis(p)):
    try:
        f()
        print("no error")
    except (TypeError, ValueError) as e:
        print(type(e).__name__)
p.extend(np.empty((2, 0)), [])
print(p.c.tolist() == c.tolist(), b.c.shape)
`);
  assert.equal(out, [
    "[[1.0, 2.0, 0.0], [3.0, 4.0, 5.0]] [0.0, 1.0, 3.0, 4.0] [3.5, 6.0, 5.0]",
    "[[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 2.0, 0.0], [2.0, 3.0, 4.0, 5.0]] [-1.0, 0.0, 1.0, 3.0, 4.0] [2.25, 3.5, 6.0, 5.0]",
    "[2.0, 1.0, 0.0, -1.0] [(-2+0j), (-0.5+0j), 1j]",
    "[[1.0, 4.0], [3.0, 4.0]] [2.0, 4.0]",
    "[[1.0, 4.0, 0.0], [2.0, 4.0, 0.0], [3.0, 4.0, 1.0]] [2.0, 4.0, 0.25]",
    "[[0.0, 1.0], [2.0, 0.0], [1.0, 0.0]] False",
    "1 (2, 29) True",
    ...Array(7).fill("ValueError"), "TypeError",
    "True (3, 2)",
    "",
  ].join("\n"));
});

test("scipy.interpolate: an Akima interpolant isn't extended, and PPoly.from_bernstein_basis at degree 70", () => {
  // (beside the exact coefficients, each to a rounding error of the terms it is the sum of)
  const out = py(`
from fractions import Fraction
from math import comb
from scipy.interpolate import Akima1DInterpolator, BPoly, PchipInterpolator, PPoly
a = Akima1DInterpolator([0., 1., 2., 3.], [0., 1., 4., 2.])
try:
    a.extend([[1.]], [4.])
except NotImplementedError as e:
    print(e)
print(a.c.shape, a.x.tolist())
p = PchipInterpolator([0., 1., 2.], [0., 1., 4.])
p.extend([[1.]], [4.])
print(p.c.shape, p.x.tolist(), float(p(3)))
k = 70
b = [[(7*i) % 5 - 2, (3*i) % 7 + 1] for i in range(k + 1)]
x = [0, 1, Fraction(3, 2)]
c = PPoly.from_bernstein_basis(BPoly([[float(v) for v in r] for r in b], [float(v) for v in x])).c.tolist()
worst = 0
for j in range(2):
    for s in range(k + 1):
        terms = [(-1)**(i + s) * comb(k, i) * comb(k - i, s - i) * b[i][j] / Fraction(x[j + 1] - x[j])**s for i in range(s + 1)]
        worst = max(worst, abs(Fraction(c[k - s][j]) - sum(terms)) / sum(map(abs, terms)))
print(comb(k, 35) > 2**63, worst < Fraction(1, 10**13))
`);
  assert.equal(out, [
    "Extending a 1-D Akima interpolator is not yet implemented",
    "(4, 3) [0.0, 1.0, 2.0, 3.0]",
    "(4, 3) [0.0, 1.0, 2.0, 4.0] 1.0",
    "True True",
    "",
  ].join("\n"));
});

test("make_interp_spline with a NaN in x and check_finite=False: coefficients that are NaN", () => {
  // (SciPy 1.18.1 writes outside its matrix here, so scipy-tests/test_splines.py doesn't compare it)
  const code = `
import numpy as np
from scipy.interpolate import make_interp_spline
y = np.array([1., -1, 2, .5, 3, 0, 1])
for p in range(1, 7):
    x = [0., 1, 2, 3, 4, 5, 6]
    x[p] = np.nan
    for k in (2, 3, 5):
        c = make_interp_spline(x, y, k, check_finite=False).c
        assert c.shape == (7,) and np.isnan(c).all(), (p, k, c)
print("ok")
`;
  assert.equal(py(code), "ok\n");
});
