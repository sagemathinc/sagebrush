# scipy.integrate.solve_bvp over the kernel of engine/algo-boundary-bvp-collocation, against SciPy 1.18.1, whose output is
# boundary_bvp_collocation.expected.  The rows after "ours" are those SciPy can't pin: they are pinned by closed forms, and
# under CPython this file prints what they must be.
import contextlib, io, math, re, warnings
import numpy as np
from scipy.integrate import solve_bvp
try:
    import _algos
except ImportError:
    _algos = None

V = np.vstack
def show(tag, r, digits=5):
    z = r.sol(np.linspace(r.x[0], r.x[-1], 5))
    # (+ 0.0: no -0.0)
    print(tag, r.status, r.success, r.x.size, r.niter, r.message, r.y.shape, r.y.dtype, r.rms_residuals.shape,
          (np.round(z, digits) + 0.0).tolist(), None if r.p is None else (np.round(r.p, digits) + 0.0).tolist())

def said(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            print(tag, r.status, r.x.size, [(a.category.__name__, str(a.message)) for a in w])
        except Exception as e:
            print(tag, type(e).__name__, e)

f = lambda x, y: V((y[1], -np.exp(y[0])))
b = lambda ya, yb: np.array([ya[0], yb[0]])
x, z = np.linspace(0, 1, 5), np.zeros((2, 5))
T = 1e-8

# --- each argument.  Bratu's equation and the eigenvalue problem with p are the examples on the page of scipy.integrate.solve_bvp, SciPy 1.18.1,
# BSD-3-Clause, Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers (engine/algo-boundary-bvp-collocation/LICENSE-SCIPY.txt)
show("bratu", solve_bvp(f, b, x, z, tol=T))
show("bratu, upper", solve_bvp(f, b, x, z + [[3], [0]], tol=1e-7), 4)
g = z.copy(); g[0, 1], g[0, 3] = 1, -1
sl = lambda x, y, p: V((y[1], -p[0] ** 2 * y[0]))
slb = lambda ya, yb, p: np.array([ya[0], yb[0], ya[1] - p[0]])
show("parameter", solve_bvp(sl, slb, x, g, p=[6], tol=T))
show("jacobians", solve_bvp(sl, slb, x, g, p=[6], tol=T,
     fun_jac=lambda x, y, p: (np.array([[0 * x, 0 * x + 1], [0 * x - p[0] ** 2, 0 * x]]), np.array([[0 * x], [-2 * p[0] * y[0]]])),
     bc_jac=lambda ya, yb, p: ([[1, 0], [0, 0], [0, 1]], [[0, 0], [1, 0], [0, 0]], [[0], [0], [-1]])))
# (ours: y'' + 2 y'/x = 2 y^2 - 8 y^3 for y = 1/(1 + x^2))
show("singular term", solve_bvp(lambda x, y: V((y[1], 2 * y[0] ** 2 - 8 * y[0] ** 3)), lambda ya, yb: np.array([ya[1], yb[0] - .8]), x / 2, z + [[.9], [0]], S=[[0, 0], [0, -2]], tol=T))
w = 3 - .5j
show("complex", solve_bvp(lambda x, y: V((y[1], -w ** 2 * y[0])), lambda ya, yb: np.array([ya[0] - 1, yb[0] - 1j]), x, z + 0j, tol=T))
show("complex, jacobians", solve_bvp(lambda x, y: V((y[1], -w ** 2 * y[0])), lambda ya, yb: np.array([ya[0] - 1, yb[0] - 1j]), x, z + 0j, tol=T,
     fun_jac=lambda x, y: np.array([[0 * x, 0 * x + 1], [0 * x - w ** 2, 0 * x]]), bc_jac=lambda ya, yb: (np.diag([1, 0]), np.array([[0, 0], [1, 0]]))))
show("max_nodes", solve_bvp(f, b, x, z, tol=1e-6, max_nodes=9), 2)
show("fewer than the guess", solve_bvp(f, b, x, z, max_nodes=3), 2)
show("integers", solve_bvp(f, b, [0, 1], [[0, 0], [0, 0]], tol=T))
show("float32, strided, read-only", solve_bvp(f, b, np.linspace(0, 1, 9, dtype=np.float32)[::2], np.broadcast_to(np.float32(0), (2, 5)), tol=T))
show("lists", solve_bvp(lambda x, y: [y[1], -y[0]], lambda ya, yb: [ya[0], yb[0] - 1], x.tolist(), z.tolist(), tol=T))

# --- the result, and the report (the boundary residual is at rounding level: left out)
out = io.StringIO()
with contextlib.redirect_stdout(out):
    r = solve_bvp(f, b, x, z, tol=1e-5, verbose=2)
for line in out.getvalue().split("\n"):
    k = line.split()
    print([k[0], k[1], *k[3:]] if len(k) == 5 else line.split(":")[0] if "boundary" in line else line.rstrip())
print(type(r).__name__, type(r).__module__, [c.__name__ for c in type(r).__mro__[1:2]], sorted(r), type(r.status), type(r.success), type(r.niter), type(r.message))
print(type(r.sol).__name__, r.sol.c.shape, r.sol.axis, r.sol.x is r.x, bool(np.abs(r.sol(r.x) - r.y).max() < 1e-15), bool(np.abs(r.sol(r.x, 1) - r.yp).max() < 1e-14), np.round(r.sol(1.5), 2).tolist())

# --- what it refuses, and what a function does
nan = float("nan")
for tag, h in dict(
        dims_x=lambda: solve_bvp(f, b, x[None], z), order=lambda: solve_bvp(f, b, x[::-1], z), dims_y=lambda: solve_bvp(f, b, x, z[0]),
        columns=lambda: solve_bvp(f, b, x, z[:, :3]), dims_p=lambda: solve_bvp(f, b, x, z, p=1.0), verbose=lambda: solve_bvp(f, b, x, z, verbose=3),
        S=lambda: solve_bvp(f, b, x, z, S=np.eye(3)), fun=lambda: solve_bvp(lambda x, y: y[0], b, x, z), bc=lambda: solve_bvp(f, lambda *a: np.zeros(3), x, z),
        one=lambda: solve_bvp(f, b, [0], z[:, :1]), none=lambda: solve_bvp(f, b, [], z[:, :0]), nan_x=lambda: solve_bvp(f, b, x * nan, z),
        max_nodes=lambda: solve_bvp(f, b, x, z, max_nodes=None), raises=lambda: solve_bvp(lambda x, y: 1 // 0, b, x, z), text=lambda: solve_bvp(f, b, "a", z),
        tol=lambda: solve_bvp(f, b, x, z, tol=1e-20, max_nodes=30), nan_f=lambda: solve_bvp(lambda x, y: y * nan, b, x, z), nan_y=lambda: solve_bvp(f, b, x, z * nan),
        singular=lambda: solve_bvp(f, lambda ya, yb: np.array([ya[0], ya[0]]), x, z), empty_p=lambda: solve_bvp(f, b, x, z, p=[])).items():
    said(tag, h)

# a complex boundary residual counts by its modulus; p, x, y and S as strided views
r = solve_bvp(lambda x, y: 0 * y, lambda a, b: a - (1.000008 + 1.000008j), [0, 1], [[1 + 1j, 1 + 1j]], bc_tol=1e-5)
print("modulus", r.success, bool(abs(r.y[0, 0] - (1.000008 + 1.000008j)) < 1e-14))
r = solve_bvp(lambda x, y, p: 0 * y + p[0], lambda a, b, p: [a[0] - 1, b[0] - 3, p[1] - 1], [0, 1], [[1, 3]], p=np.arange(4.)[::2])
print("strided p", r.success, r.p)
r = solve_bvp(lambda x, y: np.vstack([y[1], -y[0]]), lambda a, b: np.array([a[0], b[0] - 1]), np.linspace(0, 1, 21)[::2], np.zeros((4, 22))[::2, ::2],
              S=np.zeros((4, 4))[::2, ::2])
print("strided", r.success, "%.5f" % r.sol(0.5)[0])
r = solve_bvp(lambda x, y, p: 0 * y + p[0], lambda a, b, p: [a[0] - 1j, b[0] - 3], [0, 1], np.ones((2, 4), complex)[::2, ::2], p=np.ones(4, complex)[::4])
print("strided, complex", r.success, r.p)

print("ours")
WANT = """complex 2+1j 0 True
a missed NaN False 2
no solution of the boundary conditions 3 False
memory: 11 shapes, refused after the start: 0
True True 1 1 1
the residual, integrated again: 1
1 0.51844 -0.44115
2 0.21264 -0.11726
3 0.07946 -0.02380
4 0.02930 -0.00429
the mean at an interface, a jump of 3: 2.5
"""
if _algos is None:
    print(WANT, end="")
else:
    # (SciPy: status 1, an error of 0.2)
    w = 2 + 1j
    r = solve_bvp(lambda x, y: V((y[1], -w ** 2 * y[0])), lambda ya, yb: np.array([ya[0] - 1, yb[0] - 1j]), x, z + 0j, tol=1e-6)
    t = np.linspace(0, 1, 30)
    print("complex 2+1j", r.status, bool(np.abs(r.sol(t)[0] - np.cos(w * t) - (1j - np.cos(w)) / np.sin(w) * np.sin(w * t)).max() < 1e-7))
    # y' = 1, NaN at one sample of the residual (SciPy: success)
    s = 0.5 + math.sqrt(3 / 7) / 2
    r = solve_bvp(lambda x, y: np.where(np.abs(x - s) < 1e-9, nan, 1.0)[None], lambda ya, yb: ya, [0, 1], [[0, 0]], max_nodes=2)
    r2 = solve_bvp(lambda x, y: np.where(np.abs(x - s) < 1e-1, nan, 1.0)[None], lambda ya, yb: ya, [0, 1], [[0, 0]])
    print("a missed NaN", r.success, r2.status)
    r = solve_bvp(lambda x, y: V((y[1], 0 * x)), lambda ya, yb: np.array([ya[0] ** 2 + 1, yb[0]]), x, z)
    print("no solution of the boundary conditions", r.status, r.success)

    # What the kernel says it needs is enough: each shape in a new instance that may grow by that alone.  (The first is large
    # enough that a formula a quarter too small is seen.)
    import _skltree
    from _packs import boundary_bvp_collocation as side
    rng, late, calls = np.random.default_rng(1), 0, 0
    def linear(n, m, k, K, jac, S):
        A, B, e = rng.normal(size=(n, n)) / n, rng.normal(size=(n, k)), n * K + k
        G = rng.normal(size=(e, e + n * K))
        def points(a):
            global calls
            calls += 1
            q = (a.size - 1 - k) // (n + 1)
            return a[1 + k:1 + k + q], a[1 + k + q:].reshape(q, n), a[1:1 + k]
        def rhs(a):
            X, Y, p = points(a)
            return Y @ A.T + B @ p + np.sin(9 * X)[:, None]
        def by(a):
            q = points(a)[0].size
            return np.concatenate((np.repeat(A.T[None], q, 0).ravel(), np.repeat(B.T[None], q, 0).ravel()))
        nodes = np.concatenate([np.linspace(i, i + 1, m // K) for i in range(K)])
        return side.run(nodes, np.zeros((nodes.size, n)), np.zeros(k), (rhs, lambda a: G @ np.concatenate((a[k:], a[:k])) - 1, by if jac else None, (lambda a: G.T) if jac else None),
                        regions=K, rtol=1e-9, bc_tol=1e-9, max_nodes=3 * nodes.size, one_plus=True, mean=True, S=np.ascontiguousarray(-np.eye(n)) if S else None)
    shapes = [(40, 120, 0, 1, 1, 0), (25, 120, 20, 1, 1, 0), (5, 1500, 3, 1, 1, 0), (5, 1500, 3, 1, 0, 0), (3, 200, 0, 1, 0, 1), (1, 20000, 0, 1, 0, 0),
              (2, 8000, 1, 3, 1, 0), (12, 60, 2, 6, 1, 0), (1, 200, 120, 1, 1, 0), (20, 2, 0, 1, 0, 1), (3, 2, 0, 1, 0, 0)]
    for shape in shapes:
        # (a refusal gives the idle instances back)
        _skltree._test_bound(3 * 65536)
        try:
            linear(20, 40, 0, 1, 0, 0)
        except MemoryError:
            pass
        else:
            print("not refused")
        _skltree._test_bound(None)
        calls = 0
        try:
            linear(*shape)
        except MemoryError:
            late += calls > 0
            print("refused", shape, calls)
    print(f"memory: {len(shapes)} shapes, refused after the start: {late}")

    # MATLAB's bvp4c, on problems of our own.  y = exp(-2 x) cos(5 x) is the solution of y'' = -4 y' - 29 y: the report, whose
    # residual is within RelTol, and the solution within ten times that
    import _matlab_examples
    said_ = _matlab_examples.run("""
o = bvpset('FJacobian', @(x, y) [0 1; -29 -4], 'RelTol', 1e-5, 'AbsTol', 1e-5, 'Stats', 'on'); Y = @(x) exp(-2*x).*cos(5*x);
s = bvp4c(@(x, y) [y(2); -29*y(1) - 4*y(2)], @(a, b) [a(1) - 1; b(1) - Y(1.5)], bvpinit(linspace(0, 1.5, 9), [0; 1]), o);
t = linspace(0, 1.5, 101);
fprintf('%d %d %d %d %.3e\\n', s.stats.maxresidual <= 1e-5, s.stats.meshpoints == numel(s.x), max(abs(deval(s, t, 1) - Y(t))) < 1e-4, numel(s.x), s.stats.maxresidual);
""").split("\n")
    *good, points, largest = said_[4].split()
    print(said_[0].rstrip() == f"The solution was obtained on a mesh of {points} points.", re.sub(r"\s+", " ", said_[1]).strip() == f"The maximum residual is {largest}.", *good)
    # the same residual, integrated here with the weight and norm of bvpset's page: f is near 1, where another weight would show
    print(_matlab_examples.run("""
f = @(y) [y(2, :); -17/16*y(1, :) - y(2, :)/2];
s = bvp4c(@(x, y) f(y), @(a, b) [a(1) - 1; b(1) - exp(-.75)*cos(3)], bvpinit(linspace(0, 3, 12), [0; 1]), bvpset('RelTol', 1e-3, 'AbsTol', 1e-3));
r = 0;
for i = 2:numel(s.x)
  h = s.x(i) - s.x(i-1); [y, d] = deval(s, s.x(i-1) + h*((1:400) - .5)/400);
  r = max(r, sqrt(h*mean(sum(((d - f(y))./max(abs(f(y)), 1)).^2, 1))));
end
fprintf('the residual, integrated again: %d\\n', abs(s.stats.maxresidual/r - 1) < .1);
"""), end="")
    # heat in a wall of two layers that conduct like 1 and 4 and lose heat, u'' = c^2 u; u = 0 and 1 outside, and the flux -k u' has no
    # jump.  So u = 0.8 / cosh(c) between the layers, and the flux at 0 is -0.8 c / (sinh(c) cosh(c)).  Each solution is the next guess
    print(_matlab_examples.run("""
k = [1 4]; s = bvpinit([0 .3 .6 1 1 1.5 2], [.5; -1]); o = bvpset('RelTol', 1e-7, 'AbsTol', 1e-9);
for c = 1:4
  s = bvp4c(@(x, y, r) [-y(2)/k(r); -c^2*k(r)*y(1)], @(L, R) [L(1, 1); R(1, 1) - L(1, 2); R(2, 1) - L(2, 2); R(1, 2) - 1], s, o);
  fprintf('%d %.5f %.5f\\n', c, deval(s, 1, 1), s.y(2, 1));
end
s = bvp4c(@(x, y, k) k, @(l, r) [l(1); l(2) - r(1) - 3], bvpinit([0 .5 1 1 1.5 2], @(x, k) k));
fprintf('the mean at an interface, a jump of 3: %.1f\\n', deval(s, 1));
"""), end="")
