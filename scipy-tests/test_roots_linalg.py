# scipy.optimize's bracketing root finders (brentq, brenth, bisect, ridder, RootResults) and scipy.linalg (#4155).
# The root finders are Brent's, Ridders' and bisection from the literature, not SciPy's code: iteration and call
# counts, flags and messages are printed exactly; a root is exact where Sagebrush's arithmetic gives SciPy's bits
# (bisect always), else a check() line within the solver's own tolerance.  scipy.linalg is numpy.linalg with
# SciPy's conventions: small matrices to the last bit, larger ones within a tolerance (SciPy calls LAPACK itself).
# Each row prints its result or its error, so that every row is compared, and fails where a name is missing.
import math
import numpy as np
from _check import check
try:
    from scipy.optimize import brentq, brenth, bisect, ridder, RootResults, OptimizeResult
except ImportError as e:
    print("import scipy.optimize's root finders:", type(e).__name__)
try:
    from scipy import linalg
except ImportError as e:
    print("from scipy import linalg:", type(e).__name__)

EPS4 = 4 * np.finfo(float).eps


def show(name, f):
    try:
        v = f()
        print(name, repr(v.tolist()) if isinstance(v, np.ndarray) else repr(v))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


def row(name, f):
    # (a row that prints itself, or its error)
    try:
        f()
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


# ---------------------------------------------------------------- the issue's reproduction
row("repro-brentq", lambda: print(brentq(lambda t: t ** 2 - 2, 0, 2)))
row("repro-linalg", lambda: print(linalg.eigvals([[2, 0], [0, 3]])))
show("repro-linalg-repr", lambda: repr(linalg.eigvals([[2, 0], [0, 3]])))
row("import-scipy-linalg", lambda: print(__import__("scipy").linalg.__name__, "linalg" in dir(__import__("scipy"))))

# ---------------------------------------------------------------- root finders
CASES = [
    ("sqrt2", lambda t: t ** 2 - 2, 0, 2),
    ("cos", math.cos, 0, 3),
    ("cubic", lambda x: x ** 3 - 2 * x - 5, 2, 3),
    ("exp", lambda x: math.exp(x) - 10, -5, 5),
    ("linear", lambda x: x - 0.3, 0, 1),
    ("neg", lambda x: x + 7.5, -10, -1),
    ("step", lambda x: -1.0 if x < 0.3 else 1.0, 0, 1),
    ("atan", lambda x: math.atan(x) - 0.5, -10, 50),
    ("kepler", lambda x: x - 0.5 * math.sin(x) - 1, 0, 3),
    ("expx", lambda x: math.exp(-x) - x, 0, 1),
    ("log", math.log, 0.1, 100),
    ("tanh", lambda x: math.tanh(x - 2), -100, 100),
    ("xexp", lambda x: x * math.exp(x) - 1, 0, 2),
    ("cosx", lambda x: x - math.cos(x), -2, 2),
    ("odd", lambda x: x, -1, 1),
]
TOLS = [(2e-12, EPS4), (1e-3, EPS4), (1e-15, 1e-10)]
for meth in ("brentq", "brenth", "bisect", "ridder"):
    for name, f, a, b in CASES:
        for xt, rt in TOLS:
            def one(meth=meth, name=name, f=f, a=a, b=b, xt=xt, rt=rt):
                x, r = globals()[meth](f, a, b, xtol=xt, rtol=rt, full_output=True)
                print(meth, name, xt, rt, r.iterations, r.function_calls, r.converged, r.flag, r.method,
                      type(x).__name__, x == r.root)
                check("%s-%s-%g-%g" % (meth, name, xt, rt), [x], 2 * rt, 2 * xt)
            row("%s-%s-%g" % (meth, name, xt), one)

# roots that are SciPy's to the last bit
show("brentq-sqrt2", lambda: brentq(lambda t: t ** 2 - 2, 0, 2))
show("brentq-cos", lambda: brentq(math.cos, 0, 3))
show("brentq-linear", lambda: brentq(lambda x: x - 0.3, 0, 1))
show("brentq-step", lambda: brentq(lambda x: -1.0 if x < 0.3 else 1.0, 0, 1))
show("brenth-cos", lambda: brenth(math.cos, 0, 3))
show("ridder-linear", lambda: ridder(lambda x: x - 0.3, 0, 1))
show("ridder-sqrt2", lambda: ridder(lambda t: t ** 2 - 2, 0, 2))
for name, f, a, b in CASES:
    show("bisect-" + name, lambda f=f, a=a, b=b: bisect(f, a, b))
    show("bisect-loose-" + name, lambda f=f, a=a, b=b: bisect(f, a, b, xtol=1e-3))
show("bisect-tiny", lambda: bisect(lambda x: x - 1e-300, 0, 1e-200, full_output=True))
show("brentq-tiny", lambda: brentq(lambda x: x - 1e-300, 0, 1e-200, full_output=True))
show("brentq-full", lambda: brentq(lambda t: t ** 2 - 2, 0, 2, full_output=True))
show("bisect-full", lambda: bisect(lambda t: t ** 2 - 2, 0, 2, full_output=True))

# endpoints, arguments, types
for meth in ("brentq", "brenth", "bisect", "ridder"):
    F = globals().get(meth)
    show(meth + "-root-at-a", lambda F=F: F(lambda x: x, 0, 1))
    show(meth + "-root-at-b", lambda F=F: F(lambda x: x - 1, 0, 1))
    show(meth + "-a-eq-b", lambda F=F: F(lambda t: t - 3, 3, 3))
    show(meth + "-reversed", lambda F=F: F(lambda t: t - 3, 10, 0))
    show(meth + "-args", lambda F=F: F(lambda t, p, q: t - p * q, 0, 10, args=(2, 3)))
    show(meth + "-kw", lambda F=F: F(f=lambda x: x - 0.3, a=0, b=1))
    show(meth + "-np-endpoints", lambda F=F: F(lambda x: x - 0.3, np.float64(0), np.int64(1)))
    show(meth + "-0d-endpoint", lambda F=F: F(lambda x: x - 0.3, np.array(0.0), 1))
    show(meth + "-np-value", lambda F=F: type(F(lambda x: np.float64(x - 3), 0, 10)).__name__)
    show(meth + "-0d-value", lambda F=F: F(lambda x: np.array(x - 0.3), 0, 1))
    show(meth + "-bool-value", lambda F=F: F(lambda x: x > 0.3, -1, 1))
    show(meth + "-int-value", lambda F=F: F(lambda x: 1 if x > 0.3 else -1, 0, 1, full_output=True)[1].converged)
    show(meth + "-maxiter-np", lambda F=F: F(lambda x: x - 0.3, 0, 1, maxiter=np.int64(60)))
    # errors
    show(meth + "-sign", lambda F=F: F(lambda t: t ** 2 - 2, 0, 1))
    show(meth + "-sign-same", lambda F=F: F(lambda x: 1.0, 0, 1))
    show(meth + "-xtol0", lambda F=F: F(lambda t: t - 1, 0, 2, xtol=0))
    show(meth + "-xtol-neg", lambda F=F: F(lambda t: t - 1, 0, 2, xtol=-1))
    show(meth + "-rtol", lambda F=F: F(lambda t: t - 1, 0, 2, rtol=1e-17))
    show(meth + "-rtol0-first", lambda F=F: F(lambda t: t - 1, 0, 2, xtol=0, rtol=0, maxiter=-1))
    show(meth + "-maxiter-neg", lambda F=F: F(lambda t: t - 1, 0, 2, maxiter=-1))
    show(meth + "-maxiter0", lambda F=F: F(lambda t: t - 1.5, 0, 2, maxiter=0))
    show(meth + "-maxiter2", lambda F=F: F(lambda t: t ** 2 - 2, 0, 2, maxiter=2))
    show(meth + "-maxiter-float", lambda F=F: F(lambda t: t - 1, 0, 2, maxiter=2.5))
    show(meth + "-maxiter-huge", lambda F=F: F(lambda t: t - 1, 0, 2, maxiter=10 ** 20))
    show(meth + "-xtol-none", lambda F=F: F(lambda t: t - 1, 0, 2, xtol=None))
    show(meth + "-nan-a", lambda F=F: F(lambda t: math.nan if t == 0 else 1.0, 0, 2))
    show(meth + "-nan-b", lambda F=F: F(lambda t: math.nan if t == 2 else -1.0, 0, 2))
    show(meth + "-nan-endpoint", lambda F=F: F(lambda t: t, math.nan, 2))
    show(meth + "-args-not-tuple", lambda F=F: F(lambda t, p: t - p, 0, 10, args=2))
    show(meth + "-a-str", lambda F=F: F(lambda t: t - 1, "0", 2))
    show(meth + "-a-none", lambda F=F: F(lambda t: t - 1, None, 2))
    show(meth + "-a-list", lambda F=F: F(lambda t: t - 1, [0.0], 2))
    show(meth + "-a-complex", lambda F=F: F(lambda t: t - 1, 1j, 2))
    show(meth + "-value-list", lambda F=F: F(lambda t: [t - 1], 0, 2))
    show(meth + "-value-array", lambda F=F: F(lambda t: np.array([t - 1]), 0, 2))
    show(meth + "-raises", lambda F=F: F(lambda t: 1 / 0, 0, 2))

# not converged, disp=False: the flag and counts exactly, the estimate within the bracket
for meth in ("brentq", "brenth", "bisect", "ridder"):
    def nc(meth=meth):
        x, r = globals()[meth](lambda t: t ** 2 - 2, 0, 2, maxiter=3, disp=False, full_output=True)
        print(meth, "maxiter3", r.iterations, r.function_calls, r.converged, r.flag)
        check(meth + "-maxiter3", [x], 1e-15)
    row(meth + "-maxiter3", nc)
show("bisect-maxiter3-root", lambda: bisect(lambda t: t ** 2 - 2, 0, 2, maxiter=3, disp=False))
show("bisect-maxiter1", lambda: bisect(lambda x: x - 0.3, 0, 1, maxiter=1, disp=False, full_output=True))

# an infinite value, a huge interval
for meth in ("brentq", "brenth", "bisect", "ridder"):
    def inf(meth=meth):
        x, r = globals()[meth](lambda t: math.inf if t > 1 else -1.0, 0, 2, full_output=True)
        print(meth, "inf", r.converged, r.flag)
        check(meth + "-inf", [x], 2 * EPS4, 4e-12)
    row(meth + "-inf", inf)
    row(meth + "-huge", lambda meth=meth: check(meth + "-huge", [globals()[meth](lambda x: x - 1e300, 0, 1e308)],
                                                 2 * EPS4, 4e-12))

# (review HOLD: signs compared, not products, which underflow for tiny values; Ridders' zero square root; Brent's
# strict convergence test; SciPy's argument parsing; NumPy complex scalars read by their real part with a warning)
SIGN_CASES = [
    ("const-tiny", lambda x: 1e-200),
    ("const-negtiny", lambda x: -1e-200),
    ("tiny-lin", lambda x: 1e-200 * (x - 0.3)),
    ("tiny-lin-rev", lambda x: -1e-200 * (x - 0.3)),
    ("sub-cubic", lambda x: 1e-310 * (x - 0.3) ** 3),
    ("ninf-a", lambda x: -math.inf if x == 0 else x - 0.3),
    ("pinf-b", lambda x: math.inf if x == 1 else x - 0.3),
    ("huge-a", lambda x: -1e300 if x == 0 else 1e-100 * x - 3e-101),
]
for meth in ("brentq", "brenth", "bisect", "ridder"):
    for name, f in SIGN_CASES:
        def sc(meth=meth, name=name, f=f):
            x, r = globals()[meth](f, 0, 1, full_output=True)
            if meth in ("bisect", "ridder"):
                print(meth, name, r.iterations, r.function_calls, r.converged, r.flag)
            else:
                # (Brent's steps are its own arithmetic, not SciPy's: the counts can differ; on the flat triple
                # root any point where f underflows to 0 is a root)
                print(meth, name, r.converged, r.flag, f(x) == 0 if name == "sub-cubic" else "")
            if not (name == "sub-cubic" and meth in ("brentq", "brenth")):
                check("%s-%s" % (meth, name), [x], 2 * EPS4, 4e-12)
        row("%s-%s" % (meth, name), sc)
    F = globals().get(meth)
    for xt, mi in [(1, 1), (1, 0), (1, 2), (0.5, 1), (2, 1), (0.1, 2)]:
        show("%s-xtol%g-maxiter%d" % (meth, xt, mi), lambda F=F, xt=xt, mi=mi: F(lambda x: x - 0.3, 0, 1, xtol=xt, maxiter=mi))
        show("%s-xtol%g-maxiter%d-nodisp" % (meth, xt, mi), lambda F=F, xt=xt, mi=mi: (lambda x, r: (x, r.iterations, r.function_calls, r.flag))(
            *F(lambda x: x - 0.3, 0, 1, xtol=xt, maxiter=mi, disp=False, full_output=True)))
    for kw in [dict(disp=None), dict(full_output=None), dict(disp="x"), dict(full_output=2.5), dict(disp=np.float64(0)),
               dict(full_output=np.bool_(True)), dict(disp=0), dict(disp=2), dict(maxiter=True), dict(xtol=np.array([0.1])),
               dict(rtol=np.array([1e-10])), dict(xtol=np.array(0.1)), dict(maxiter=-1.5), dict(maxiter=2.0), dict(maxiter=None)]:
        show("%s-arg-%s" % (meth, sorted(kw)[0]) + "-" + repr(list(kw.values())[0]), lambda F=F, kw=kw: F(lambda x: x - 0.3, 0, 1, **kw))
    show(meth + "-a-10e500", lambda F=F: F(lambda x: x - 0.3, 10 ** 500, 1))
    show(meth + "-b-neg10e500", lambda F=F: F(lambda x: x - 0.3, 0, -10 ** 500))

    def cw(fn):
        import warnings
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            v = fn()
        return v, [x.category.__name__ for x in w]
    show(meth + "-a-complex128", lambda F=F: cw(lambda: F(lambda x: x - 0.3, np.complex128(0), 1)))
    show(meth + "-a-complex128j", lambda F=F: cw(lambda: F(lambda x: x - 0.3, np.complex128(1j), 1)))
    show(meth + "-a-0d-complex", lambda F=F: cw(lambda: F(lambda x: x - 0.3, np.array(0j), 1)))
    show(meth + "-value-complex128", lambda F=F: cw(lambda: F(lambda x: np.complex128(x - 0.3), 0, 1)))
    show(meth + "-value-complex128j", lambda F=F: cw(lambda: F(lambda x: np.complex128(x - 0.3 + 1j), 0, 1)))
    show(meth + "-value-complex", lambda F=F: cw(lambda: F(lambda x: complex(x - 0.3), 0, 1)))

# RootResults
show("rr-repr", lambda: RootResults(root=1.0, iterations=2, function_calls=3, flag=0, method="brentq"))
for fl in (0, -1, -2, -3, 1, -4):
    show("rr-flag%d" % fl, lambda fl=fl: (lambda r: (r.flag, r.converged))(
        RootResults(root=1.0, iterations=2, function_calls=3, flag=fl, method="x")))
show("rr-items", lambda: list(brentq(lambda x: x - 0.3, 0, 1, full_output=True)[1].items()))
show("rr-isinstance", lambda: (lambda r: (isinstance(r, OptimizeResult), isinstance(r, dict), type(r).__name__,
                                          type(r.root).__name__, type(r.iterations).__name__))(
    brentq(lambda x: x - 0.3, 0, 1, full_output=True)[1]))
show("rr-dir", lambda: dir(brentq(lambda x: x - 0.3, 0, 1, full_output=True)[1]))

# ---------------------------------------------------------------- scipy.linalg
A2 = [[1.0, 2.0], [3.0, 4.0]]


def cx(z):
    # (a complex array's real and imaginary parts, for check())
    z = np.asarray(z)
    return np.concatenate([z.real.ravel(), z.imag.ravel()])


def ck(name, f, rtol, atol=0.0):
    # (a row of values within a tolerance: the same values, whatever their last bits)
    row(name, lambda: check(name, f(), rtol, atol))


S2 = [[4.0, 2.0], [2.0, 3.0]]
B3 = np.array([[4.0, 1, 2], [1, 3, 0], [2, 0, 5]])
R = np.array([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]])
rng = np.random.RandomState(7)
G6 = np.round(rng.uniform(-3, 3, (6, 6)), 2)
P6 = G6 @ G6.T + 6 * np.eye(6)
show("eigvals-int", lambda: linalg.eigvals([[2, 0], [0, 3]]))
show("eigvals-A2", lambda: linalg.eigvals(A2))
show("eigvals-rot", lambda: linalg.eigvals([[0, 1], [-1, 0]]))
show("eigvals-dtype", lambda: (linalg.eigvals(A2).dtype.name, linalg.eigvals(np.array(A2, dtype=np.int32)).dtype.name,
                               linalg.eigvals(np.array(A2, dtype=np.float32)).dtype.name))
show("eigvals-empty", lambda: repr(linalg.eigvals(np.zeros((0, 0)))))
show("eig-diag", lambda: linalg.eig([[2, 0], [0, 3]]))
show("eig-rot", lambda: linalg.eig([[0.0, 1.0], [-1.0, 0.0]]))
show("eig-right-false", lambda: linalg.eig([[2, 0], [0, 3]], right=False))
show("eig-types", lambda: [x.dtype.name for x in linalg.eig(A2)] + [x.dtype.name for x in linalg.eig([[0, 1], [-1, 0]])])
show("eig-batch", lambda: [x.shape for x in linalg.eig(np.stack([np.eye(2), np.array(S2)]))])
row("eig-A2", lambda: (lambda w, v: (check("eig-A2-w", cx(np.sort_complex(w)), 1e-14, 1e-15),
                                      check("eig-A2-res", np.abs(np.array(A2) @ v - v * w).ravel(), 0, 1e-14)))(
    *linalg.eig(A2)))
row("eigvals-G6", lambda: check("eigvals-G6", cx(np.sort_complex(linalg.eigvals(G6))), 1e-12, 1e-12))
# (eigenvectors up to their signs, which LAPACK's drivers choose differently)
ck("eigh-S2", lambda: np.concatenate([linalg.eigh(S2)[0], np.abs(linalg.eigh(S2)[1]).ravel()]), 1e-14, 1e-15)
for lower in (False, True):
    ck("eigh-lower-%s" % lower, lambda: linalg.eigh([[1., 0.], [2., 1.]], lower=lower)[0], 1e-14)
ck("eigh-upper", lambda: np.concatenate([linalg.eigh([[2.0, 1.0], [7.0, 2.0]], lower=False)[0],
                                         np.abs(linalg.eigh([[2.0, 1.0], [7.0, 2.0]], lower=False)[1]).ravel()]),
   1e-14, 1e-15)
show("eigh-types", lambda: [(type(x).__name__, x.shape, x.dtype.name) for x in linalg.eigh(S2)])
ck("eigh-only", lambda: linalg.eigh([[2.0, 1.0], [1.0, 2.0]], eigvals_only=True), 1e-15)
ck("eigvalsh", lambda: linalg.eigvalsh([[2.0, 1.0], [1.0, 2.0]]), 1e-15)
row("eigvalsh-P6", lambda: check("eigvalsh-P6", linalg.eigvalsh(P6), 1e-13))
show("eig-nonsquare", lambda: linalg.eig(np.ones((2, 3))))
show("eigh-nonsquare", lambda: linalg.eigh(np.ones((2, 3))))
show("eig-nan", lambda: linalg.eigvals([[1, np.nan], [0, 1]]))

ck("inv-A2", lambda: linalg.inv(A2), 1e-15)
show("inv-int", lambda: linalg.inv([[2, 0], [0, 4]]))
ck("inv-S2", lambda: linalg.inv(S2), 1e-15)
row("inv-B3", lambda: check("inv-B3", linalg.inv(B3), 1e-14, 1e-16))
row("inv-G6", lambda: check("inv-G6", linalg.inv(G6), 1e-11, 1e-13))
show("inv-singular", lambda: linalg.inv([[1, 2], [2, 4]]))
show("inv-nonsquare", lambda: linalg.inv(np.ones((2, 3))))
show("inv-1d", lambda: linalg.inv([1.0, 2.0]))
show("inv-nan", lambda: linalg.inv([[np.inf, 0], [0, 1]]))
show("inv-empty", lambda: repr(linalg.inv(np.zeros((0, 0)))))
show("inv-1x1", lambda: linalg.inv([[4]]))
show("inv-float32", lambda: linalg.inv(np.array(A2, dtype=np.float32)).dtype.name)

show("solve-A2", lambda: linalg.solve(A2, [1, 2]))
ck("solve-A2-matrix", lambda: linalg.solve(A2, np.eye(2)), 1e-15)
show("solve-transposed", lambda: linalg.solve(A2, [1, 2], transposed=True))
ck("solve-sym", lambda: linalg.solve([[2.0, 1.0], [1.0, 4.0]], [1, 2]), 1e-15)
show("solve-triu", lambda: linalg.solve([[2.0, 1.0], [0.0, 4.0]], [1, 2]))
ck("solve-assume-sym", lambda: linalg.solve([[2.0, 1.0], [1.0, 4.0]], [1, 2], assume_a="sym"), 1e-15)
ck("solve-assume-sym-upper", lambda: linalg.solve([[2.0, 1.0], [9.0, 4.0]], [1, 2], assume_a="sym"), 1e-15)
ck("solve-assume-pos-lower", lambda: linalg.solve([[2.0, 9.0], [1.0, 4.0]], [1, 2], assume_a="pos", lower=True), 1e-15)
show("solve-assume-pos-not-pd", lambda: linalg.solve([[1.0, 2.0], [2.0, 1.0]], [1, 2], assume_a="pos"))
row("solve-B3", lambda: check("solve-B3", linalg.solve(B3, [1, 2, 3]), 1e-14))
row("solve-G6", lambda: check("solve-G6", linalg.solve(G6, np.arange(12.0).reshape(6, 2)), 1e-11, 1e-13))
show("solve-singular", lambda: linalg.solve([[1, 2], [2, 4]], [1, 2]))
show("solve-nonsquare", lambda: linalg.solve(np.ones((2, 3)), [1, 2]))
show("solve-mismatch", lambda: linalg.solve(np.eye(3), [1, 2]))
show("solve-scalar-b", lambda: linalg.solve(np.eye(2), 3.0))
show("solve-nan-b", lambda: linalg.solve(np.eye(2), [np.nan, 1]))
show("solve-bad-structure", lambda: linalg.solve(np.eye(2), [1, 2], assume_a="xyz"))
show("solve-empty-rhs", lambda: repr(linalg.solve(np.eye(2), np.zeros((2, 0)))))

ck("det-A2", lambda: [linalg.det(A2)], 1e-15)
ck("det-int", lambda: [linalg.det([[1, 2], [3, 4]])], 1e-15)
show("det-diag", lambda: linalg.det([[2, 0], [0, 4]]))
show("det-3", lambda: linalg.det([[2.0, 1, 0], [1, 3, 1], [0, 1, 4]]))
show("det-type", lambda: (type(linalg.det(A2)).__name__, type(linalg.det([[1, 2], [3, 4]])).__name__))
show("det-eye", lambda: linalg.det(np.eye(3, dtype=int)))
show("det-singular", lambda: linalg.det([[1.0, 2.0], [2.0, 4.0]]))
ck("det-B3", lambda: [linalg.det(B3)], 1e-15)
row("det-G6", lambda: check("det-G6", [linalg.det(G6)], 1e-12))
show("det-batch", lambda: linalg.det(np.stack([np.eye(2), np.array([[1.0, 2.0], [2.0, 4.0]])])))
show("det-empty", lambda: linalg.det(np.zeros((0, 0))))
show("det-1d", lambda: linalg.det([1, 2]))
show("det-nonsquare", lambda: linalg.det(np.ones((2, 3))))
show("det-nan", lambda: linalg.det([[1, np.nan], [0, 1]]))

for o in (None, "fro", 1, -1, np.inf, -np.inf):
    show("norm-matrix-%s" % (o,), lambda o=o: (lambda v: (v, type(v).__name__))(linalg.norm(np.array(S2), o)))
for o in (2, -2, "nuc"):
    show("norm-matrix-type-%s" % (o,), lambda o=o: type(linalg.norm(np.array(S2), o)).__name__)
    ck("norm-matrix-%s" % (o,), lambda o=o: [linalg.norm(np.array(S2), o)], 1e-15)
for o in (None, 1, 2, np.inf, 3, 0):
    show("norm-vector-%s" % (o,), lambda o=o: (lambda v: (v, type(v).__name__))(linalg.norm(np.array([3.0, 4.0]), o)))
show("norm-int", lambda: (lambda v: (v, type(v).__name__))(linalg.norm([3, 4])))
show("norm-axis", lambda: linalg.norm([[1, 2], [3, 4]], axis=1))
show("norm-keepdims", lambda: linalg.norm(np.array(S2), keepdims=True))
show("norm-complex", lambda: linalg.norm(np.array([3 + 4j, 0])))
show("norm-huge", lambda: linalg.norm(np.array([3e200, 4e200])))
show("norm-nan", lambda: linalg.norm([1.0, np.nan]))
show("norm-nan-unchecked", lambda: linalg.norm([1.0, np.nan], check_finite=False))
show("norm-bad-ord", lambda: linalg.norm([[1, 2], [3, 4]], ord=3))

show("lstsq-tall", lambda: linalg.lstsq(np.array([[1.0, 0], [0, 1], [1, 1]]), np.array([1.0, 2, 4])))
show("lstsq-tall-2rhs", lambda: linalg.lstsq(np.array([[1.0, 0], [0, 1], [1, 1]]), np.array([[1.0, 2], [2, 3], [4, 4]])))
ck("lstsq-square", lambda: np.concatenate([x.ravel() for x in linalg.lstsq(np.array(A2), np.array([1.0, 2.0]))[::3]]),
   1e-14, 1e-15)
show("lstsq-square-types", lambda: [repr(x) if not hasattr(x, "shape") else (x.shape, x.dtype.name)
                                    for x in linalg.lstsq(np.array(A2), np.array([1.0, 2.0]))])
show("lstsq-wide", lambda: linalg.lstsq(np.array([[1.0, 2, 3]]), np.array([1.0])))
ck("lstsq-line", lambda: linalg.lstsq(np.c_[np.ones(5), np.arange(5.0)], np.array([1.0, 3, 2, 5, 4]))[0], 1e-14)
ck("lstsq-line-residues", lambda: [linalg.lstsq(np.c_[np.ones(5), np.arange(5.0)], np.array([1.0, 3, 2, 5, 4]))[1]],
   1e-14)
show("lstsq-mismatch", lambda: linalg.lstsq(np.eye(3), np.array([1.0, 2.0])))
# (the precision is a's and b's common type's: a float64 b keeps a float32 system in double; the default cutoff is
# that precision's epsilon; a negative cond is refused)
E32 = np.eye(2, dtype=np.float32)
show("solve-f32-f64b", lambda: linalg.solve(E32, [16777217, 1]))
show("solve-f32-f32b", lambda: linalg.solve(E32, np.array([3, 1], np.float32)))
show("solve-f32-intb", lambda: linalg.solve(E32, np.array([3, 1])))
show("lstsq-f32-f64b", lambda: linalg.lstsq(E32, np.array([1e60, 1.0])))
show("lstsq-f32-f32b", lambda: linalg.lstsq(E32, np.array([3, 1], np.float32)))
show("lstsq-f32-rank", lambda: linalg.lstsq(np.diag(np.array([1.0, 1e-8], np.float32)), np.ones(2, np.float32)))
show("lstsq-f32-rank-1e-6", lambda: linalg.lstsq(np.diag(np.array([1.0, 1e-6], np.float32)), np.ones(2, np.float32)))
show("lstsq-f32-cond", lambda: linalg.lstsq(np.diag(np.array([1.0, 1e-8], np.float32)), np.ones(2, np.float32), cond=1e-10))
for _c in (-1, -1e-300, 0, -0.0):
    show("lstsq-cond-%r" % _c, lambda c=_c: linalg.lstsq(np.eye(2), np.ones(2), cond=c))

# (singular vectors up to their signs)
ck("svd-A2", lambda: np.concatenate([np.abs(x).ravel() for x in linalg.svd(A2)]), 1e-14, 1e-15)
show("svd-R", lambda: [x.shape for x in linalg.svd(R)] + [x.shape for x in linalg.svd(R, full_matrices=False)])
row("svd-R-s", lambda: check("svd-R-s", linalg.svd(R, compute_uv=False), 1e-14))
row("svdvals-G6", lambda: check("svdvals-G6", linalg.svdvals(G6), 1e-13))
show("svd-1d", lambda: linalg.svd([1.0, 2.0]))
show("svd-driver", lambda: linalg.svd(A2, lapack_driver="x"))

show("cholesky-upper", lambda: linalg.cholesky(S2))
show("cholesky-lower", lambda: linalg.cholesky(S2, lower=True))
show("cholesky-reads-upper", lambda: linalg.cholesky([[4.0, 2.0], [100.0, 3.0]]))
row("cholesky-P6", lambda: check("cholesky-P6", linalg.cholesky(P6), 1e-14, 1e-15))
show("cholesky-not-pd", lambda: linalg.cholesky([[1.0, 2.0], [2.0, 1.0]]))
show("cholesky-neg", lambda: linalg.cholesky([[-4.0, 2.0], [2.0, 3.0]]))
show("cholesky-3", lambda: linalg.cholesky([[4.0, 2, 0], [2, 3, 0], [0, 0, -1]]))
show("cholesky-nonsquare", lambda: linalg.cholesky(np.ones((2, 3))))
show("cholesky-scalar", lambda: linalg.cholesky(3.0))

show("lu-A2", lambda: linalg.lu(A2))
show("lu-int", lambda: linalg.lu([[1, 2], [3, 4]]))
show("lu-permute-l", lambda: linalg.lu(A2, permute_l=True))
show("lu-p-indices", lambda: (lambda p, l, u: (p.tolist(), p.dtype.name, l.tolist(), u.tolist()))(
    *linalg.lu(A2, p_indices=True)))
show("lu-B3", lambda: linalg.lu(B3))


# (p_indices: SciPy's p puts l's rows in a's order, a == l[p] @ u; these pivot orders are 3- and 4-cycles and
# longer, not their own inverses, so the inverse permutation cannot pass. p printed exactly, the residual checked)
def lu_p_row(name, a, tol):
    def f():
        a_ = np.asarray(a)
        p, l, u = linalg.lu(a_, p_indices=True)
        lp = np.take_along_axis(l, p[..., :, None].astype(np.intp), axis=-2)
        print(name, p.tolist(), p.dtype.name, p.shape, l.shape, u.shape,
              bool(np.abs(lp @ u - a_).max() <= tol * max(1.0, float(np.abs(a_).max()))))
        check(name + "-lu", np.concatenate([l.ravel(), u.ravel()]), 100 * tol, 10 * tol)
    row(name, f)


_rp = np.random.default_rng(5)
lu_p_row("lu-p-cycle3", [[1.0, 2, 3], [7, 1, 2], [4, 9, 0]], 1e-14)
lu_p_row("lu-p-square4", np.round(_rp.standard_normal((4, 4)), 3), 1e-14)
lu_p_row("lu-p-tall", np.round(_rp.standard_normal((5, 3)), 3), 1e-14)
lu_p_row("lu-p-wide", np.round(_rp.standard_normal((3, 5)), 3), 1e-14)
lu_p_row("lu-p-singular", [[1.0, 2, 3], [4, 5, 6], [7, 8, 9]], 1e-14)
lu_p_row("lu-p-int", [[1, 2, 3], [7, 1, 2], [4, 9, 0]], 1e-14)
lu_p_row("lu-p-float32", np.round(_rp.standard_normal((4, 4)), 3).astype(np.float32), 1e-6)
lu_p_row("lu-p-batch", np.round(_rp.standard_normal((2, 3, 4, 4)), 3), 1e-14)
lu_p_row("lu-p-batch-tall", np.round(_rp.standard_normal((2, 4, 3)), 3), 1e-14)
lu_p_row("lu-p-G6", G6, 1e-13)
lu_p_row("lu-p-1x1", [[2.0]], 1e-15)
lu_p_row("lu-p-batch-1x1", [[[2.0]], [[3.0]]], 1e-15)
show("lu-singular", lambda: linalg.lu([[1.0, 2.0], [2.0, 4.0]]))
show("lu-zero", lambda: linalg.lu([[0.0, 0.0], [0.0, 0.0]]))
show("lu-wide", lambda: linalg.lu([[1.0, 2, 3], [4, 5, 6]]))
show("lu-tall", lambda: linalg.lu(R))
show("lu-batch", lambda: linalg.lu(np.stack([np.eye(2), np.array(A2)])))
row("lu-G6", lambda: (lambda p, l, u: check("lu-G6", np.concatenate([p.ravel(), l.ravel(), u.ravel()]), 1e-13, 1e-14))(
    *linalg.lu(G6)))
show("lu-1d", lambda: linalg.lu([1.0, 2.0]))
show("lu-nan", lambda: linalg.lu([[1.0, np.nan], [0.0, 1.0]]))
show("lu_factor", lambda: linalg.lu_factor(A2))
# (b of 3 or more dimensions: a stack of (n, k) right-hand sides, its last two axes)
for _s in [(2, 2, 1), (3, 2, 1), (3, 2, 4), (2, 3, 4), (1, 1, 2, 3), (2, 2, 2)]:
    for _t in (0, 1):
        show("lu_solve-stack-%s-%d" % ("x".join(map(str, _s)), _t), lambda s=_s, t=_t: linalg.lu_solve(
            linalg.lu_factor(np.array(A2)), np.arange(1, 1 + int(np.prod(s)), dtype=float).reshape(s), trans=t).round(12))
show("lu_solve-stack-diag", lambda: linalg.lu_solve(linalg.lu_factor(np.diag([2.0, 4.0])), np.ones((2, 2, 1)))[:, :, 0])
show("lu_factor-B3", lambda: linalg.lu_factor(B3))
show("lu_factor-singular", lambda: linalg.lu_factor([[1.0, 2.0], [2.0, 4.0]]))
show("lu_solve", lambda: linalg.lu_solve(linalg.lu_factor(A2), [1.0, 2.0]))
show("lu_solve-trans", lambda: linalg.lu_solve(linalg.lu_factor(A2), [1.0, 2.0], trans=1))
row("lu_solve-G6", lambda: check("lu_solve-G6", linalg.lu_solve(linalg.lu_factor(G6), np.arange(6.0)), 1e-11, 1e-13))
row("lu_solve-G6-trans", lambda: check("lu_solve-G6-trans", linalg.lu_solve(linalg.lu_factor(G6), np.arange(6.0),
                                                                          trans=1), 1e-11, 1e-13))

# (Q's columns and R's rows up to their signs)
ck("qr-A2", lambda: np.concatenate([np.abs(x).ravel() for x in linalg.qr(A2)]), 1e-14, 1e-15)
ck("qr-A2-product", lambda: (lambda q, r: q @ r)(*linalg.qr(A2)), 1e-15, 1e-15)
show("qr-R-shapes", lambda: [x.shape for x in linalg.qr(R)] + [x.shape for x in linalg.qr(R, mode="economic")])
row("qr-R", lambda: check("qr-R", np.concatenate([np.abs(x).ravel() for x in linalg.qr(R)]), 1e-14, 1e-15))
row("qr-R-economic", lambda: check("qr-R-economic", np.concatenate([np.abs(x).ravel() for x in linalg.qr(R, mode="economic")]),
                                    1e-14, 1e-15))
row("qr-R-r", lambda: (lambda t: (print("qr-r", type(t).__name__, len(t), t[0].shape),
                                  check("qr-R-r", np.abs(t[0]), 1e-14, 1e-15)))(linalg.qr(R, mode="r")))
show("qr-bad-mode", lambda: linalg.qr(A2, mode="bad"))
show("qr-1d", lambda: linalg.qr([1.0, 2.0]))

show("expm-zero", lambda: linalg.expm(np.zeros((2, 2))))
show("expm-diag", lambda: linalg.expm(np.diag([1.0, 2.0])))
show("expm-nilpotent", lambda: linalg.expm([[0.0, 1.0], [0.0, 0.0]]))
show("expm-1x1", lambda: linalg.expm([[1.0]]))
show("expm-int", lambda: linalg.expm([[1, 0], [0, 1]]))
show("expm-big-diag", lambda: linalg.expm([[1000.0, 0.0], [0.0, 1.0]]))
show("expm-empty", lambda: repr(linalg.expm(np.zeros((0, 0)))))
row("expm-rot", lambda: check("expm-rot", linalg.expm([[0.0, 1.0], [-1.0, 0.0]]), 1e-15, 1e-16))
row("expm-A2", lambda: check("expm-A2", linalg.expm(np.array(A2)), 1e-13))
row("expm-B3", lambda: check("expm-B3", linalg.expm(B3 / 10), 1e-14))
row("expm-G6", lambda: check("expm-G6", linalg.expm(G6), 1e-12))
row("expm-small", lambda: check("expm-small", linalg.expm(G6 / 1000), 1e-15, 1e-17))
show("expm-batch-shape", lambda: linalg.expm(np.stack([np.eye(2), np.zeros((2, 2))])).shape)
show("expm-nonsquare", lambda: linalg.expm(np.ones((2, 3))))
show("expm-1d", lambda: linalg.expm([1.0, 2.0]))
show("LinAlgError", lambda: (linalg.LinAlgError is np.linalg.LinAlgError, issubclass(linalg.LinAlgWarning, RuntimeWarning)))
