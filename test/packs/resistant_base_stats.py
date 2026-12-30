# MATLAB's outlier tests, moving median absolute deviations, weighted least squares and trends (engine/algo-resistant-base-stats,
# lib/_packs/resistant_base_stats.py).  Under CPython with SciPy this program prints the references, which is how
# resistant_base_stats.expected was made: the tests step by step from their definition with SciPy's t distribution, windows written out, curves
# by SciPy's interpolators, least squares by the normal equations of small well-conditioned problems, trends by numpy.linalg.lstsq over
# truncated powers.  Data made here.
import numpy as np

try:
    from _packs import resistant_base_stats as pack
except ImportError:
    pack = None

NAN = float("nan")
rng = np.random.default_rng(23)


def show(tag, a, digits=9):
    print(tag, *("nan" if v != v else "%.8g" % (v + 0.0) for v in np.round(np.asarray(a, dtype=float), digits).reshape(-1).tolist()))


def scaled_mad(v):
    return -np.median(np.abs(v - np.median(v))) / (2 ** 0.5 * -0.4769362762044699)  # (erfcinv(3/2))


def test_by_steps(v, most, alpha, every):
    """the places the two tests take out: `every` step up to the last significant one, or steps until one isn't"""
    from scipy.stats import t
    left, gone, last = np.flatnonzero(~np.isnan(v)).tolist(), [], 0
    while len(left) > 2 and len(gone) < most:
        x = v[left]
        d, n = np.abs(x - x.mean()), len(left)
        q = t.ppf(1 - alpha / (2 * n), n - 2)
        significant = d.max() / x.std(ddof=1) > (n - 1) / n ** 0.5 * (q * q / (n - 2 + q * q)) ** 0.5
        if not every and not significant:
            break
        gone.append(left.pop(int(np.argmax(d))))
        last = len(gone) if significant else last
    return gone[:last]


def bounds(v, method, param, factor):
    if method in ("median", "movmedian"):
        c, d = np.median(v), factor * scaled_mad(v)
        return c - d, c + d, c
    if method in ("mean", "movmean"):
        c, d = v.mean(), factor * (v.std(ddof=1) if v.size > 1 else 0.0)
        return c - d, c + d, c
    q = np.quantile(v, [0.25, 0.75] if method == "quartiles" else np.array(param) / 100, method="hazen")
    w = factor * (q[1] - q[0]) if method == "quartiles" else 0.0
    return q[0] - w, q[1] + w, NAN


def inside(x, i, w):
    return (x >= x[i] - w[0]) & (x <= x[i] + w[1]) if len(w) == 2 else (x >= x[i] - w[0] / 2) & (x < x[i] + w[0] / 2)


def outliers(A, method, param, factor, points):
    if pack:
        got = pack.outliers(A, method, param, factor, points)
        return got[:1] if method in ("grubbs", "gesd") else got
    if method in ("grubbs", "gesd"):
        F = np.zeros(A.shape, dtype=bool)
        for c in range(A.shape[1]):
            n = A.shape[0]
            F[test_by_steps(A[:, c], n if method == "grubbs" else param or (n + 5) // 10, factor, method == "gesd"), c] = True
        return [F]
    x = np.arange(1.0, len(A) + 1) if points is None else points
    moving = method.startswith("mov")
    w = param if moving else None
    if moving and len(w) == 1 and points is None:
        w = ((w[0] - 1) / 2,) * 2 if w[0] % 2 else (w[0] / 2, w[0] / 2 - 1)
    T = [np.array([[bounds(v[inside(x, i, w)] if moving else v[~np.isnan(v)], method, param, factor)[k] for v in A.T]
                   for i in (range(len(A)) if moving else [0])]) for k in range(3)]
    return [(A < T[0]) | (A > T[1])] + T


def fill(A, marked, method, points):
    if pack:
        return pack.fill(A, marked, method, points)
    from scipy.interpolate import Akima1DInterpolator, CubicSpline, PchipInterpolator
    x, B = np.arange(1.0, len(A) + 1) if points is None else points, A.copy()
    for c in range(A.shape[1]):
        k, g = np.flatnonzero(~marked[:, c] & ~np.isnan(A[:, c])), np.flatnonzero(marked[:, c])
        u, y = x[k], A[k, c]
        if method in ("previous", "next", "nearest"):
            for i in g:
                b, a = k[k < i], k[k > i]
                j = [b[-1] if b.size else None, a[0] if a.size else None]
                near = j[0] if j[1] is None else j[1] if j[0] is None else j[1] if x[j[1]] - x[i] <= x[i] - x[j[0]] else j[0]
                j = {"previous": j[0], "next": j[1], "nearest": near}[method]
                B[i, c] = NAN if j is None else A[j, c]
        elif method == "linear":
            j = np.clip(np.searchsorted(u, x[g]), 1, len(u) - 1)
            B[g, c] = y[j - 1] + (x[g] - u[j - 1]) / (u[j] - u[j - 1]) * (y[j] - y[j - 1])
        else:
            f = {"spline": CubicSpline, "pchip": PchipInterpolator}.get(method) or (lambda u, y: Akima1DInterpolator(u, y, method="makima", extrapolate=True))
            B[g, c] = f(u, y)(x[g])
    return B


def movmad(A, w, omit, ends, points):
    if pack:
        return pack.movmad(A, w, omit, ends, points)
    n = len(A)
    if points is not None:
        near = [[A[inside(points, i, w)] for i in range(n)]]
    else:
        b, f = w if len(w) == 2 else ((w[0] - 1) / 2,) * 2 if w[0] % 2 else (w[0] / 2, w[0] / 2 - 1)
        b, f = int(b), int(f)
        near = [[], []]
        for i in range(n):
            whole = i >= b and i + f < n
            if ends == "discard" and not whole:
                continue
            v = A[max(i - b, 0):i + f + 1]
            if not isinstance(ends, str):
                v = np.concatenate([np.full((max(b - i, 0) + max(i + f - n + 1, 0), A.shape[1]), ends), v])
            near[0].append(v)
    out = []
    for v in near[0]:
        row = []
        for z in v.T:
            z = z[~np.isnan(z)] if omit else z
            row.append(np.median(np.abs(z - np.median(z))) if z.size else NAN)
        out.append(row)
    return np.array(out)


def lscov(A, b, w, C, orthogonal):
    if pack:
        return pack.lscov(A, b, w, C, orthogonal)[:4]
    m, n = A.shape
    W = np.linalg.inv(C) if C is not None else np.diag(np.ones(m) if w is None else w)
    S = np.linalg.inv(A.T @ W @ A)
    x = S @ (A.T @ W @ b)
    r = b - A @ x
    mse = np.array([z @ W @ z for z in r.T]) / (m - n)
    return x, np.sqrt(np.diag(S)[:, None] * mse), mse, S * mse[0] if b.shape[1] == 1 else np.zeros((0, 0))


def detrend(A, degree, breaks, continuous, omit, points):
    if pack:
        return pack.detrend(A, degree, breaks, continuous, omit, points)
    x, R = np.arange(1.0, len(A) + 1) if points is None else points, np.full(A.shape, NAN)
    s = lambda t: (t - x[0]) / (x[-1] - x[0])
    for c, v in enumerate(A.T):
        k = ~np.isnan(v)
        if not k.all() and not omit:
            continue
        cols = [s(x) ** p for p in range(degree + 1)]
        for b in sorted(breaks):
            cols += [np.where(x >= b, (s(x) - s(b)) ** p, 0.0) for p in range(1 if continuous else 0, degree + 1)]
        V = np.array(cols).T
        R[k, c] = v[k] - V[k] @ np.linalg.lstsq(V[k], v[k], rcond=None)[0]
    return R


# ---- which are outliers, and the thresholds
A = np.round(rng.normal(size=(40, 3)), 3)
A[[4, 17], [0, 0]] = [9.0, -7.5]
A[[3, 8, 9, 30], [1, 1, 1, 1]] = [6.0, 6.5, 7.0, 6.25]
A[21, 2] = NAN
t = np.cumsum(np.round(rng.uniform(0.2, 1.7, 40), 2))
for method, param, factor in [("median", None, 3.0), ("mean", None, 2.0), ("quartiles", None, 1.5), ("percentiles", (5.0, 90.0), None),
                              ("grubbs", None, 0.05), ("gesd", None, 0.05), ("gesd", 9, 0.05), ("gesd", 2, 0.3)]:
    F, *T = outliers(A, method, param, factor, None)
    print(method, param, *(np.flatnonzero(F[:, c]).tolist() for c in range(3)))
    for v in T:
        show(" ", v)
for method in ("movmedian", "movmean"):
    for w, x in [((7.0,), None), ((6.0,), None), ((5.0, 2.0), None), ((4.3,), t), ((2.9, 0.4), t)]:
        F, *T = outliers(A[:, :2], method, w, 3.0, x)
        print(method, w, x is None, *(np.flatnonzero(F[:, c]).tolist() for c in range(2)))
        for v in T:
            show(" ", v[::3])

# ---- marked entries replaced
marked = rng.uniform(size=A.shape) < 0.25
marked[:2, 0] = marked[-1, 1] = True
for method in ("previous", "next", "nearest", "linear", "spline", "pchip", "makima"):
    for x in (None, t):
        show(method, fill(A, marked, method, x)[marked], 7)

# ---- moving deviations
B = A.copy()
B[[5, 6, 7, 20], [0, 0, 0, 1]] = NAN
for w, omit, ends, x in [((5.0,), False, "shrink", None), ((8.0,), True, "shrink", None), ((3.0, 1.0), True, "discard", None), ((6.0,), False, 1.5, None),
                         ((3.0,), True, "shrink", None), ((90.0,), True, "shrink", None), ((3.6,), True, "shrink", t), ((0.0, 2.75), False, "shrink", t)]:
    show("movmad %s %s" % (w, ends), movmad(B, w, omit, ends, x))
long = np.round(rng.normal(size=(700, 1)), 3)
show("movmad long", movmad(long, (301.0,), False, "shrink", None)[::23])

# ---- least squares
M = np.column_stack([np.ones(12), np.round(rng.uniform(-2, 2, (12, 3)), 2)])
b = np.round(rng.normal(size=(12, 2)), 2)
G = np.round(rng.normal(size=(12, 12)), 1)
C = np.round(G @ G.T + 4 * np.eye(12), 2)
for name, w, K, orthogonal in [("plain", None, None, False), ("weights", np.round(rng.uniform(0.1, 3, 12), 2), None, False), ("covariance", None, C, False), ("orth", None, C, True)]:
    for rhs in (b, b[:, :1]):
        for v in lscov(M, rhs, w, K, orthogonal):
            show(name, v, 8)

# ---- trends
Y = A + np.linspace(0, 6, 40)[:, None] ** [1, 2, 0.5]
for degree, breaks, meet, x in [(0, [], True, None), (1, [], True, None), (4, [], True, t), (1, [12.0, 25.5], True, None), (2, [10.0, 30.0], False, None),
                                (3, [t[9], 14.2], True, t), (2, [7.7, 20.0, 21.5], False, t)]:
    for omit in (False, True):
        show("detrend %d %d %s %s" % (degree, len(breaks), meet, omit), detrend(Y, degree, np.array(breaks), meet, omit, x), 8)
