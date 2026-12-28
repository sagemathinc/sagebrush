# scipy.interpolate's B-splines over their kernels (engine/algo-interpolate-bspline).  The output of interpolate_bspline.expected
# is SciPy 1.18.1's, but for the lines that start with "right:": there SciPy is wrong, and the exact answers are given here.
import hashlib
import numpy as np
from scipy.interpolate import BSpline, make_interp_spline, make_lsq_spline


def bits(a):
    return hashlib.sha256(np.ascontiguousarray(a).tobytes()).hexdigest()[:16]


def digits(a):
    # (the solvers' last digits aren't SciPy's)
    a = np.asarray(a).ravel()
    return a.dtype.name, [f"{v.real:.8f}{v.imag:+.8f}" if a.dtype.kind == "c" else f"{v:.8f}" for v in (a + 0.0).tolist()][::max(1, a.size // 6)]


def refused(f):
    try:
        print("no error", f())
    except Exception as e:
        print(type(e).__name__, repr(str(e)))


# design_matrix: the same bits as SciPy's, a csr_array with its explicit zeros
rng = np.random.default_rng(5)
for k in (0, 1, 2, 3, 5, 8):
    t = np.r_[[0.0] * (k + 1), np.sort(rng.uniform(0, 7, 9)), [7.0] * (k + 1)]
    for extrapolate in (False, True, "periodic"):
        x = np.r_[t, rng.uniform(0, 7, 100)] + (0 if extrapolate is False else 1.5)
        a = BSpline.design_matrix(x, t, k, extrapolate)
        print(k, extrapolate, type(a).__name__, a.shape, a.nnz, a.indices.dtype, a.has_canonical_format, bits(a.data), bits(a.indices), bits(a.indptr))
t = np.r_[[0.0] * 4, 1, 2, [3.0] * 4]
print(BSpline.design_matrix([0, 1.5, 3], t.tolist(), 3).toarray().tolist())
print(BSpline.design_matrix([], t, 3, True).shape, BSpline.design_matrix(np.float32(1.5), t, np.int64(3)).toarray().tolist())
many = BSpline.design_matrix(np.linspace(0, 1, 5), [0.0] * 121 + [1.0] * 121, 120)  # (a degree above 100)
print(many.shape, bits(many.data))
for bad in (lambda: BSpline.design_matrix([], t, 3), lambda: BSpline.design_matrix([4.0], t, 3), lambda: BSpline.design_matrix([np.nan], t, 3),
            lambda: BSpline.design_matrix([1.0], t[::-1], 3), lambda: BSpline.design_matrix([1.0], t, 5), lambda: BSpline.design_matrix([1j], t, 3)):
    refused(bad)
# the last knots repeated once more than k+1 times: a row still adds up to 1 (SciPy: 0)
print("right:", BSpline.design_matrix([3.0], [0, 0, 1, 3, 3, 3], 1).toarray().tolist())

# make_lsq_spline by the normal equations
x = np.linspace(0, 3, 200)
y = np.sin(3 * x) + rng.normal(size=200) / 9
for values, w in ((y, None), (y, 1 + x), (y * (1 + 2j), None), (np.c_[y, y ** 2], x), (y.astype(np.float32), None)):
    s = make_lsq_spline(x, values, t, 3, w=w, method="norm-eq")
    print(s.c.shape, *digits(s.c))
print(make_lsq_spline(x, np.ones((2, 200, 3)), t, 3, axis=1, method="norm-eq").c.shape)
holes = y.copy()
holes[7] = np.nan
print(digits(make_lsq_spline(x, np.c_[y, holes], t, 3, check_finite=False, method="norm-eq").c.T))
for bad in (lambda: make_lsq_spline(x, holes, t, 3, method="norm-eq"), lambda: make_lsq_spline(x / 9, y, t, 3, method="norm-eq"),
            lambda: make_lsq_spline(x, y, t, 3, w=0 * x, method="norm-eq"), lambda: make_lsq_spline(x[::-1], y, t, 3, method="norm-eq"),
            lambda: make_lsq_spline(x, y[1:], t, 3, method="norm-eq"), lambda: make_lsq_spline(x, 1e308 * y, t, 3, method="norm-eq")):
    refused(bad)
# fewer points than coefficients: always refused (SciPy's rounding lets some pass, with coefficients that mean nothing)
passed = 0
for i in range(60):
    few = np.sort(rng.uniform(0, 3, 8))
    try:
        make_lsq_spline(few, few, np.r_[[0.0] * 4, .5, 1, 1.5, 2, 2.5, [3.0] * 4], 3, method="norm-eq")
        passed += 1
    except np.linalg.LinAlgError:
        pass
print("right:", passed)

# make_interp_spline, above and below the size from which it asks the kernel
for n in (12, 41, 300):
    x = np.cumsum(rng.uniform(.5, 1.5, n))
    y = rng.normal(size=(n, 2))
    for k, bc in ((3, None), (3, "natural"), (3, ([(1, [1.0, 2.0])], [(2, [0.0, 3.0])])), (2, None), (5, None)):
        c = make_interp_spline(x, y, k, bc_type=bc).c
        print(n, k, c.shape, *digits(c))
    print(n, *digits(make_interp_spline(x, y[:, 0] + 1j * y[:, 1]).c))
x = np.arange(60.0)
refused(lambda: make_interp_spline(x, x, t=np.r_[[0.0] * 4, np.full(56, .5), [59.0] * 4]))
refused(lambda: make_interp_spline(x, x * np.nan))
refused(lambda: make_interp_spline(x, x, bc_type=([(1, 0.0), (1, 0.0)], None)))
# natural splines through 1, 1, -1, -1, ... at n days: between the first two the quintic one is 1.4283387336924946 (n = 60) or
# 1.4283356222832475 (n = 12), whatever the unit of time is.  SciPy: in seconds 30.5 and 1.42844, in nanoseconds 1.7e23
for n, exact in ((12, 1.4283356222832475), (60, 1.4283387336924946)):
    for unit in (1.0, 1e3, 1e9):
        x = (1.7e9 + 86400.0 * np.arange(n)) * unit
        s = make_interp_spline(x, np.where(np.arange(n) % 4 < 2, 1.0, -1.0), 5, bc_type=([(3, 0.0), (4, 0.0)],) * 2)
        print("right:", abs(float(s((x[0] + x[1]) / 2)) - exact) < 1e-12)
