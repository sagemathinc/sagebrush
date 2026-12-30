# Least squares with equalities, inequalities and bounds together (engine/algo-linmod-constrained-ls, for MATLAB's lsqlin).
# linmod_constrained_ls.expected is what CPython prints, where this program tries every set of active constraints itself and
# takes the one whose point is feasible with multipliers of the right sign: the definition of the minimum.
import itertools
import math

import numpy as np

try:
    from _packs import linmod_constrained_ls as side
except ImportError:
    side = None


def show(tag, *a):
    print(tag, *["%.6g" % (round(float(v), 9) + 0.0) for x in a for v in np.ravel(x)])


# data every NumPy makes alike
def table(m, n, k=0):
    i, j = np.arange(1.0, m + 1)[:, None], np.arange(1.0, n + 1)
    return np.round(3 * np.sin(i * j * 1.7 + k + i * i * 0.3), 2)


def rows(p, E, f, G, h, lb, ub):
    """All constraints as rows C x >= d, and how many of them, the first, are equalities"""
    unit, C, d = np.eye(p), [np.zeros((0, p))], [np.zeros(0)]
    for a, b, sign in ((E, f, 1), (G, h, 1), (unit, lb, 1), (unit, ub, -1)):
        if a is not None and b is not None:
            C.append(sign * a)
            d.append(sign * np.asarray(b, float))
    return np.concatenate(C), np.concatenate(d), 0 if E is None else len(f)


def by_all_sets(A, b, *constraints):
    p = A.shape[1]
    C, d, e = rows(p, *constraints)
    for k in range(min(p, len(d)) - e + 1):
        for more in itertools.combinations(np.flatnonzero(np.isfinite(d[e:])) + e, k):
            on = [*range(e), *more]
            if np.linalg.matrix_rank(C[on]) < len(on):
                continue
            K = np.block([[A.T @ A, -C[on].T], [C[on], np.zeros((len(on),) * 2)]])
            z = np.linalg.solve(K, np.concatenate([A.T @ b, d[on]]))
            y = np.zeros(len(d))
            y[on] = z[p:]
            if (C @ z[:p] >= d - 1e-10).all() and (y[e:] >= -1e-10).all():
                return z[:p], y
    return None


def solved(A, b, *constraints):
    if side is None:
        return by_all_sets(A, b, *constraints)
    s = side.fit(A, b, *constraints)
    if s.status == side.INFEASIBLE:
        return None
    assert s.status == side.OPTIMAL and s.unique
    assert np.allclose(s.residuals, b - A @ s.x) or np.allclose(s.residuals, A @ s.x - b)
    y = [s.m, s.v, s.lower, s.upper]
    E, f, G, h, lb, ub = constraints
    return s.x, np.concatenate([np.zeros(0), *(v for v, g in zip(y, (f, h, lb, ub)) if g is not None)])


for case in range(24):
    p, n = 2 + case % 3, 5 + case % 4
    A, b = table(n, p, case), table(n, 1, case + 7)[:, 0]
    E, f = (table(1, p, case + 1), table(1, 1, case + 2)[0] / 4) if case % 4 == 1 else (None, None)
    G, h = (table(3, p, case + 3), table(3, 1, case + 4)[:, 0] / 5) if case % 3 else (None, None)
    lb = np.where(np.arange(p) % 2 == case % 2, -0.2, -np.inf) if case % 5 else None
    ub = np.where(np.arange(p) % 2 == case % 2, 0.3, np.inf) if case % 7 else None
    got = solved(A, b, E, f, G, h, lb, ub)
    print(case, "infeasible") if got is None else show(case, *got)

if side is None:
    print("larger: True\nrows that depend on each other: True\nanother minimum: False")
else:
    # larger ones: feasible, the gradient is that of the multipliers, their signs, and nothing pushed that isn't held
    good = True
    for n, p, g in [(60, 12, 8), (40, 40, 30), (300, 25, 60), (12, 20, 15)]:
        A, b, G = table(n, p, 1), table(n, 1, 5)[:, 0], table(g, p, 2)
        h, E, f = -np.abs(table(g, 1, 3)[:, 0]) / 9, np.ones((1, p)), np.array([0.25])
        s = side.fit(A, b, E, f, G, h, np.full(p, -1.0), np.full(p, 1.0))
        slack = np.concatenate([G @ s.x - h, s.x + 1, 1 - s.x])
        push = np.concatenate([s.v, s.lower, s.upper])
        gradient = A.T @ (A @ s.x - b) - E.T @ s.m - G.T @ s.v - s.lower + s.upper
        size = np.linalg.norm(A) ** 2
        good = good and s.status == side.OPTIMAL and slack.min() > -1e-12 and push.min() >= 0 and abs(s.x.sum() - 0.25) < 1e-13 * p \
            and abs(gradient).max() < 1e-11 * size and abs(push * slack).max() < 1e-11 * size
    print("larger:", bool(good))
    A, b = table(9, 3), table(9, 1, 2)[:, 0]
    one = side.fit(A, b, np.ones((1, 3)), np.array([0.5]))
    two = side.fit(A, b, np.ones((2, 3)), np.array([0.5, 0.5]))
    print("rows that depend on each other:", bool(two.status == side.OPTIMAL and np.allclose(one.x, two.x, rtol=0, atol=1e-13)))
    print("another minimum:", side.fit(np.ones((3, 2)), np.ones(3), None, None, np.ones((1, 2)), np.array([-1.0])).unique)

# Memory: a call is refused before it starts or not at all.
late = 0
try:
    import _memguard
    import _skltree
except ImportError:
    pass
else:
    from _packs.linmod_constrained_ls import fit
    guard, bound = _memguard.memory_guard, 0

    # (refused at the start: by the bound that is set; later: by what the call was let grow to)
    def told(what, need, limit, *a, **k):
        global late
        late += limit != bound
        return guard(what, need, limit, *a, **k)

    _memguard.memory_guard = told
    done = 0
    for n, p, g in [(3000, 3, 0), (60000, 2, 0), (400, 60, 0), (150, 150, 0), (20, 120, 0), (900, 30, 200), (5, 40, 90), (2000, 40, 0), (1, 1, 3000), (8000, 12, 12)]:
        A, b, G = table(n, p), table(n, 1, 7)[:, 0], table(g, p, 2) if g else None
        A[:, -1] = 0.1 * A[:, 0] + (0.3 * A[:, 1] if p > 1 else 0)  # (dependent but for rounding: the most work)
        for bound in (int(1.02 ** k * 3e6) for k in range(0, 200, 4)):
            _skltree._test_bound(bound)
            try:
                fit(A, b, None, None, G, None if G is None else np.full(g, -1.0), np.zeros(p))
            except MemoryError:
                continue
            done += 1
            break
    _skltree._test_bound(None)
    _memguard.memory_guard = guard
    if done < 10:
        print("never let through:", 10 - done)
print("refused after the start:", late)
