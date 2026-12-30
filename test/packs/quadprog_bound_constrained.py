# Quadratic programs with bounds only (engine/algo-quadprog-bound-constrained), and which of them MATLAB's quadprog takes from there.
# quadprog_bound_constrained.expected is what this program prints under CPython: there the class Reference answers, by SciPy's lsq_linear on the factor of H, NumPy's eigenvalues and,
# for problems that aren't convex, by trying every face of the box.
import itertools
import numpy as np

try:
    import _skltree
    from _packs import quadprog_bound_constrained as side, quadprog_quick as quick
except ImportError:  # (CPython)
    side = None

IPC, TRR = "interior-point-convex", "trust-region-reflective"


def sagebrush(H, f, lb, ub, x0=None, algorithm=IPC, form="full"):
    H, f, lb, ub = (np.array(v, dtype=float) for v in (H, f, lb, ub))
    none = np.zeros(0)
    if np.any(lb > ub):
        return none, none, -2, none
    h = H
    if form == "sparse":
        j = np.nonzero(H)
        h = (np.searchsorted(j[0], np.arange(f.size + 1)).astype(np.uint32), j[1].astype(np.uint32), H[j])
    if form == "function":
        h = lambda v: H @ v
    a, convex = side.solve(h, f, lb, ub, None if x0 is None else np.array(x0, dtype=float))
    if not convex and algorithm == IPC:
        return none, none, -6, none
    if a.status in (side.UNBOUNDED, side.NEARLY_UNBOUNDED):
        return none, none, -3, none
    if a.status == side.NOT_FINITE:
        return none, none, -8, none
    assert a.status in (side.OPTIMAL, side.CONVERGED, side.KKT)
    return a.x, np.array([a.fun]), 1, np.where((a.x <= lb) & (a.r > 0) | (a.x >= ub) & (a.r < 0), a.r, 0.0)


def reference(H, f, lb, ub, x0=None, algorithm=IPC, form="full"):
    from scipy.optimize import lsq_linear
    H, f, lb, ub = (np.array(v, float) for v in (H, f, lb, ub))
    none = np.zeros(0)
    if np.any(lb > ub):
        return none, none, -2, none
    e, V = np.linalg.eigh(H)
    convex = e[0] >= -1e-12 * abs(e).max()
    flat = V[:, e <= 1e-12 * abs(e).max()]
    if not convex and algorithm == IPC:
        return none, none, -6, none
    if convex and flat.size and np.all(np.isinf(np.r_[lb, ub])) and np.abs(flat.T @ f).max() > 1e-9:
        return none, none, -3, none
    # (a direction of the box's cone with d'Hd < 0: one that is an eigenvector within its face of the cone, W. Kaplan, 2000)
    for signs in itertools.product((0, 1, -1), repeat=f.size if not convex and f.size < 6 else 0):
        signs = np.array(signs)
        on = signs != 0
        if on.any() and np.all(np.isinf(np.where(signs > 0, ub, lb)[on])):
            e, V = np.linalg.eigh(H[np.ix_(on, on)])
            V = V[:, e < -1e-9] * signs[on, None]
            if np.any(np.all(V > 1e-9, axis=0) | np.all(V < -1e-9, axis=0)):
                return none, none, -3, none
    if not convex or flat.size and f.size < 6:
        # (the least value of all faces)
        best = (np.inf, None)
        for face in itertools.product((0, 1, 2), repeat=f.size):
            face = np.array(face)
            x, free = np.where(face == 0, lb, ub), face == 2
            if not np.all(np.isfinite(x[~free])):
                continue
            if free.any() and abs(np.linalg.det(H[np.ix_(free, free)])) < 1e-9:
                continue
            if free.any():
                x[free] = np.linalg.solve(H[np.ix_(free, free)], -f[free] - H[np.ix_(free, ~free)] @ x[~free])
            if np.all((x >= lb) & (x <= ub)):
                best = min(best, (x @ H @ x / 2 + f @ x, tuple(x)))
        x = np.array(best[1])
    else:
        # (H singular and large: only the flag is asked for)
        root = np.sqrt(np.maximum(e, 1e-12 * abs(e).max()))
        fixed = lb == ub
        A, b = root[:, None] * V.T, -V.T @ f / root
        x = lb.copy()
        x[~fixed] = lsq_linear(A[:, ~fixed], b - A[:, fixed] @ lb[fixed], (lb[~fixed], ub[~fixed]), method="bvls", tol=1e-15).x
    # (SciPy's x can be a rounding away from its bound)
    for bound in (lb, ub):
        x = np.where(np.isfinite(bound) & (np.abs(x - bound) <= 1e-13 * np.abs(np.nan_to_num(bound))), bound, x)
    r = H @ x + f
    return x, np.array([x @ H @ x / 2 + f @ x]), 1, np.where((x <= lb) | (x >= ub), r, 0.0)


solve = sagebrush if side else reference


def digits(v, k):
    return [float(f"{t:.{k}g}") if abs(t) > 1e-7 else 0.0 for t in v]


def show(tag, *args, **kw):
    x, fval, flag, lam = solve(*args, **kw)
    print(tag, flag, digits(x, 5), digits(fval, 8), digits(lam, 4))


inf = np.inf
# by hand: x = (1, 0, 0), where the gradient is (-2, 1.5, 4); in the three forms H can have
H, f = [[3, 1, 0], [1, 4, -1], [0, -1, 2]], [-5, .5, 4]
show("full", H, f, [0] * 3, [1] * 3)
show("sparse", H, f, [0] * 3, [1] * 3, form="sparse")
show("function", H, f, [0] * 3, [1] * 3, algorithm=TRR, form="function")
# each exit flag
show("crossed", H, f, [0, 2, 0], [1] * 3)
show("not convex", [[1, 0], [0, -1]], [0, 0], [-1, -1], [1, 2])
show("unbounded", [[1, 1], [1, 1]], [-1, 1], [-inf] * 2, [inf] * 2)
show("H = 0", np.zeros((2, 2)), [-2, 4], [0, -1], [3, 5])
# not at a saddle point or a maximum, where the gradient is 0 too; the second has no curvature along either variable
show("saddle", [[1, 0], [0, -1]], [0, -1e-3], [-1, -1], [1, 2], x0=[0, -1e-3], algorithm=TRR)
show("corner", [[0, -1], [-1, 0]], [0, 0], [0, 0], [1, 1], x0=[0, 0], algorithm=TRR)
# falls without limit along (1, 1), though the start is a point where no single variable helps; and not with upper bounds
M = [[1, -2], [-2, 1]]
for form in ("full", "sparse", "function"):
    show("falls " + form, M, [0, 0], [0, 0], [inf, inf], x0=[0, 0], algorithm=TRR, form=form)
    show("ends " + form, M, [0, 0], [0, 0], [1, 1], x0=[0, 0], algorithm=TRR, form=form)
show("falls down", M, [0, 0], [-inf, -inf], [0, 0], algorithm=TRR)
show("falls uphill first", M, [5, 5], [0, 0], [inf, inf], x0=[0, 0], algorithm=TRR)
show("one bound", M, [0, 0], [0, 0], [inf, 1], x0=[0, 0], algorithm=TRR)
# the method itself meets negative curvature, along the third variable, so H isn't looked at as a whole: only the bounds' own search is left
show("falls, one search", [[1, -2, 0], [-2, 1, 0], [0, 0, -1]], [0, 0, 0], [0, 0, -1], [inf, inf, 1], x0=[0, 0, 0.5], algorithm=TRR)
# 200 variables, and H falls along (1, 1, 0, ...) by 6e-14 of its size only (-t^2 in all): not convex, and no such x = 0 for an answer.  With 2^44 in
# the place of 2^44 + 1 it is semidefinite, and 0 is the least value
for tag, off, hi in (("a hair below", 2.0 ** 44 + 1, 1.0), ("a hair below, no end", 2.0 ** 44 + 1, inf), ("semidefinite", 2.0 ** 44, 1.0)):
    H = np.eye(200)
    H[:2, :2] = [[2.0 ** 44, -off], [-off, 2.0 ** 44]]
    if side is None:  # (worked out by hand)
        print(tag, *{"a hair below": [(-6, 1, [-1.0])] * 2, "a hair below, no end": [(-6, -8, [])] * 2}.get(tag, [(1, 1, [0.0])] * 2), True)
        continue
    got = []
    for form in ("full", "sparse"):
        low = solve(H, [0] * 200, [0] * 200, [hi] * 200, x0=[0] * 200, form=form)[2]
        _, fval, flag, _ = solve(H, [0] * 200, [0] * 200, [hi] * 200, x0=[0] * 200, algorithm=TRR, form=form)
        got.append((low, flag, digits(fval, 8)))
    j = np.nonzero(np.triu(H).T)
    above = np.triu(H).T[j], np.searchsorted(j[0], np.arange(201)).astype(np.uint32), j[1].astype(np.uint32)
    # (the quick way into it, with the upper triangle: it says nothing where H isn't convex)
    a = quick.quick(above, np.zeros(200), None, np.zeros(0), np.zeros(0), np.zeros(200), np.full(200, hi), np.zeros(200), 1e-8, sparse=True)
    print(tag, *got, (a is None) == (off > 2.0 ** 44))
# only H as a whole has such a direction, (1, -1), and the bounds don't leave it open: 0 is the least value
show("only as a whole", [[1, 2], [2, 1]], [0, 0], [0, 0], [inf, inf], x0=[0, 0], algorithm=TRR)
# a weak negative curvature hides behind large ones and the bounds
r = np.random.default_rng(5)
Q = np.linalg.qr(r.normal(size=(12, 12)))[0]
for least in (-1e-2, -1e-4, -1e-6, 0.0):
    e = np.linspace(.5, 1, 12)
    e[0] = least
    M = (Q * e) @ Q.T
    print("least eigenvalue", least, [solve((M + M.T) / 2, 1e-9 * r.normal(size=12), [-1] * 12, [1] * 12, form=form)[2] for form in ("full", "sparse")])
# the same for a large sparse H in uneven units, which isn't factored: the convex one is a band of |1 - 0.9 z + 0.5 z^2|^2,
# the other has 0.4 less on the diagonal
n = 1100
i = np.arange(n)
s = np.exp2(np.floor(r.uniform(-9, 9, n)))
for less in (0.0, 0.4):
    M = np.zeros((n, n))
    for k, v in ((0, 2.06 - less), (1, -1.35), (2, 0.5)):
        M[i[k:], i[k:] - k] = M[i[k:] - k, i[k:]] = v * s[k:] * s[:n - k]
    if side:
        j = np.nonzero(M)
        h = (np.searchsorted(j[0], np.arange(n + 1)).astype(np.uint32), j[1].astype(np.uint32), M[j])
        a, convex = side.solve(h, np.sin(i) * s, -5 / s, 5 / s)
        print("sparse, large", convex)
    else:
        print("sparse, large", bool(np.linalg.eigvalsh(M / s / s[:, None])[0] > 0))
# far entries of a Gaussian kernel matrix, too small for the kernel's range
t = np.arange(5) * 20.0
show("kernel matrix", np.exp(-(t[:, None] - t) ** 2) + np.eye(5) * 1e-3, [1, -2, 3, -4, 5], [-1] * 5, [1.5] * 5)
# random convex problems: values to 8 digits, points to 5
for k in range(24):
    n = int(r.integers(1, 13))
    B = r.normal(size=(n + 2, n))
    M = B.T @ B * 10.0 ** r.integers(-3, 4)
    s = 10.0 ** r.uniform(-2, 2, n) if k % 3 == 0 else np.ones(n)
    M = (M + M.T) / 2 * s * s[:, None]
    M = (M + M.T) / 2
    g = -M @ (r.normal(size=n) / s)
    lb = np.where(r.random(n) < .7, -r.random(n), -inf) / s
    ub = np.where(r.random(n) < .7, r.random(n), inf) / s
    if k % 5 == 0:
        ub[0] = lb[0] = 0.25
    x, fval, flag, lam = solve(M, g, lb, ub, x0=r.normal(size=n), algorithm=(IPC, TRR)[k % 2], form=("full", "sparse", "full", "function")[k % 4])
    print(k, n, flag, digits(fval, 7), digits(x, 4), int(np.sum(lam != 0)))
# H a function: x = 1 everywhere, for variables in units that differ by 1e6 too (there H is read off the function first)
for d in (np.logspace(-6, 6, 60), np.linspace(1, 3, 2500)):
    n = d.size
    if side:
        a, convex = side.solve(lambda v: d * v, -d, np.full(n, -inf), np.full(n, inf))
        print("H a function", n, convex, a.status in (side.OPTIMAL, side.CONVERGED), float(np.round(np.max(np.abs(a.x - 1)), 6)))
    else:
        print("H a function", n, True, True, 0.0)

# quadprog's route: an answer only if x is known to be near the minimum, however H is conditioned; none for few variables, for an H that
# isn't convex or has no curvature somewhere, and where the objective falls for ever
B = r.normal(size=(500, 250))
M = B.T @ B
z = np.zeros(0)
for tag, M, lb, ub in (("well conditioned", M, 0.0, inf), ("few", M[:199, :199], 0.0, inf), ("not convex", M - 100 * np.eye(250), -1.0, 1.0),
                       ("singular", B[:200].T @ B[:200], 0.0, inf), ("nearly so", B[:200].T @ B[:200] + 1e-7 * np.eye(250), 0.0, inf),
                       ("unbounded", np.diag(np.arange(250) + 0.0), -inf, inf)):
    n = len(M)
    f = -M @ np.where(np.arange(n) % 3, 1.0, -1.0) - 1.0
    if side:
        a = quick.quick(M, f, np.zeros((0, n)), z, z, np.full(n, lb), np.full(n, ub), None, 1e-8)
        print(tag, None if a is None else digits([a.fun], 9))
    else:
        from scipy.optimize import nnls
        C = np.linalg.cholesky(M).T if tag == "well conditioned" else None
        x = C is not None and nnls(C, np.linalg.solve(C.T, -f))[0]
        print(tag, None if C is None else digits([x @ (M @ x) / 2 + f @ x], 9))

# memory: under the least bound with which a call may start, it isn't refused later.  Crossed bounds show whether it starts.
late = 0
for n, band, form in [(1, 0, 0), (300, 0, 0), (200, 199, 0), (3000, 2, 1), (3000, 12, 1), (20000, 1, 1), (20000, 6, 1), (1500, 40, 1), (3000, 3, 2), (30000, 1, 2)] if side else []:
    i = np.arange(n)
    pairs = [(i, i, np.full(n, 0.3 + band))] + [(i[k:], i[:-k], v) for k in range(1, band + 1) for v in [r.normal(size=n - k)]]
    c, j, v = (np.concatenate(z) for z in zip(*(pairs + [(b, a, v) for a, b, v in pairs[1:]])))
    order = np.lexsort((j, c))
    h = (np.r_[0, np.cumsum(np.bincount(c, minlength=n))].astype(np.uint32), j[order].astype(np.uint32), v[order])
    if form == 0:
        full = np.zeros((n, n))
        full[c, j] = v
        h = full
    elif form == 2:
        h = lambda v: (band + 0.3) * v
        h.diagonal = None
    g, lo, hi = r.normal(size=n), np.full(n, -1.0), np.where(i % 2, inf, 1.0)

    def starts(bound, lb):
        _skltree._test_bound(bound)
        try:
            side._call(h, g, lb, hi, g, 1e-8, False, 1000)
        except MemoryError:
            return False
        except side.Refused:
            pass
        finally:
            _skltree._test_bound(None)
        return True
    low, high = 0, 2 ** 27
    while high - low > high // 64:
        middle = (low + high) // 2
        if starts(middle, lo * -2):
            high = middle
        else:
            low = middle
    late += not starts(high, lo)
print("refused after the start:", late)
