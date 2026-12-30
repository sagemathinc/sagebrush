# MATLAB's quadprog (lib/_packs/quadprog_active_set.py, engine/algo-quadprog-active-set).  The first rows are the examples of
# its documentation page; those of random problems were computed in rationals, by trying every set of active constraints; the
# rest is by hand.
from fractions import Fraction
import numpy as np

INF = np.inf


def problems():
    """convex problems of small integers with one minimizer"""
    r = np.random.default_rng(7)
    for i in range(30):
        n, m = int(r.integers(1, 5)), int(r.integers(0, 4))
        C = r.integers(-3, 4, (n + 1, n)).astype(float)
        x, A = r.integers(-2, 3, n), r.integers(-3, 4, (m, n)).astype(float)
        yield (C.T @ C + np.eye(n), r.integers(-20, 21, n).astype(float), A, A @ x + r.integers(0, 3, m),
               np.ones((int(i % 3 == 0), n)), np.full(int(i % 3 == 0), float(x.sum())),
               np.where(r.random(n) < 0.5, x - 1.0, -INF), np.where(r.random(n) < 0.5, x + 0.0, INF))


def checked(minimize):
    """Random problems with H = C'*C of low rank: is each answer a minimum, by the conditions of Karush, Kuhn and Tucker, and each
    "unbounded" one by a direction d: H d = 0, g'd < 0, and d keeps every side?  The first three kinds have a minimum by what they are."""
    r = np.random.default_rng(7)
    answers = rays = 0
    wrong = []
    for i in range(360):
        kind, n = i % 6, int(r.integers(2, 9))
        k = int(r.integers(1, n))
        C = r.normal(size=(k, n)) if i // 6 % 2 else r.integers(-9, 10, (k, n)) / 10
        if r.random() < 0.3:
            C = C * 10.0 ** r.integers(-3, 4, n)
        g, l, u, A, cl, cu = np.zeros(n), np.full(n, -INF), np.full(n, INF), np.zeros((0, n)), np.zeros(0), np.zeros(0)
        if kind == 0:
            l = np.ones(n)
        elif kind == 1:
            g, l = -C.T @ r.normal(size=k), np.full(n, 100.0)
        elif kind == 2:
            l, A, cl, cu = np.zeros(n), np.ones((1, n)), np.ones(1), np.ones(1)
        elif kind == 3:
            g, l = r.normal(size=n), np.where(r.random(n) < 0.8, r.normal(size=n), -INF)
            u = np.where(r.random(n) < 0.3, np.maximum(l, 0) + 1, INF)
        else:
            q = int(r.integers(1, 4))
            A, x = r.integers(-3, 4, (q, n)) * 1.0, r.integers(-3, 4, n)
            cu = A @ x + r.integers(0, 2, q)
            cl = np.where(r.random(q) < 0.3, cu, -INF)
            if kind == 4:
                g, l = r.integers(-3, 4, n) * 1.0, np.where(r.random(n) < 0.7, x - 1.0, -INF)
            else:
                g = -C.T @ r.normal(size=k) - A.T @ np.abs(r.normal(size=q))
        H = C.T @ C
        s = minimize(H, g, A, cl, cu, l, u)
        R, low, high = np.vstack([A, np.eye(n)]), np.append(cl, l), np.append(cu, u)
        if s.verdict == 4:
            d, rays = s.proof / np.max(np.abs(s.proof)), rays + 1
            side = np.maximum(np.where(low > -INF, -(R @ d), 0), np.where(high < INF, R @ d, 0))
            good = np.all(np.abs(H @ d) <= 1e-12 * np.max(np.abs(H) @ np.abs(d))) and g @ d < -1e-10 * (np.abs(g) @ np.abs(d)) and np.all(side <= 1e-9) and kind not in (0, 1, 2, 5)
        else:
            x, y, answers = s.x, np.append(s.y, s.z), answers + 1
            if s.verdict > 1:
                wrong.append((i, s.verdict))
                continue
            size = np.max(np.abs(H) @ np.abs(x) + np.abs(g) + np.abs(R.T) @ np.abs(y))
            far = np.where(y > 0, R @ x - low, np.where(y < 0, high - R @ x, 0))
            good = (np.all(np.abs(H @ x + g - R.T @ y) <= 1e-12 * size) and np.all(np.maximum(low - R @ x, R @ x - high) <= 1e-9 * (1 + np.max(np.abs(x))))
                    and np.all(np.abs(y) * far <= 1e-9 * max(np.max(np.abs(x)), 1) * size))
        if not good:
            wrong.append((i, s.verdict))
    return answers, rays, wrong


def decided():
    """Programs with a singular H = C'*C whose answer is known: each unbounded one has a direction d of integers that proves it in rationals,
    and the others have f = -C'*w, so that the objective is |C x - w|^2 / 2 and a constant."""
    yield [[4, 5, -5], [0, -3, 3], [3, -5, 5]], 1, [-0.2, 0.3, 0.2], [[3, 3, 1], [-2, -3, 3], [2, 3, -3]], [-12, 21, -18], [-INF] * 3, [-1, INF, 4], [0, -1, -1]
    yield [[-4, -2, -2, 0], [-4, -2, -2, -4]], 1, [0.2, -0.2, -0.1, -0.1], [[2, -3, 0, 2]], [-1], [-INF, -2, -INF, -INF], [-1, 1, INF, -1], [-1, 0, 2, 0]
    yield [[4, 0, -4, -3, 5, 5]], 1, [5], [], [], [-INF, -INF, -4, 0, -INF, -4], [INF, INF, 1, 2, 2, 1], None
    yield [[1, 1, -3], [-2, -1, 3]], 1, [0.3, 0.1, -0.2], [], [], [-2, -INF, -INF], [INF] * 3, [0, -3, -1]
    yield [[0, 5, 0], [3, 0, 1]], 1000, [0, 300, -100], [], [], [-INF] * 3, [0, 2, INF], [-1, 0, 3]
    yield [[-3, 5, -5], [4, 0, 0]], 100, [10, -10, -20], [], [], [-6, -INF, 1], [0, INF, INF], [0, 1, 1]
    yield [[8, 0, -8], [-8, 0, 6]], 100, [30, -30, -20], [], [], [-33, -31, -INF], [INF] * 3, [0, 1, 0]
    yield [[-7, -4]], 10000, [-21000, -12000.00001], [], [], [-INF, -INF], [1, INF], [-4, 7]
    yield [[3, 2]], 100, [-59.9999999, -39.9999999], [], [], [-INF, -INF], [INF, INF], [2, -3]
    yield [[-6, 0, -9, 1]], 0.1, [0.09], [], [], [-INF, -INF, 1, -INF], [5, -1, INF, 5], None
    yield [[0, 2, 0, 3000, 0.001]], 100, [-50], [], [], [-INF, -INF, 1, -4, -INF], [1, 5, INF, 2, INF], None


def certified(minimize):
    """Random programs made around their certificate, in decimals: a direction d with C d = 0 that keeps every side while f falls, or an f that
    is -C'*w and multipliers of the sides.  Which ones are answered the other way, and how many aren't answered?"""
    r = np.random.default_rng(11)
    wrong, unknown = [], 0
    for i in range(1500):
        n, k, m = int(r.integers(2, 6)), int(r.integers(1, 4)), int(r.integers(0, 4))
        x, d, A = r.integers(-3, 4, n), r.integers(-3, 4, n), r.integers(-3, 4, (m, n))
        d[0] = d[0] or 1
        low, high, scale = r.random(n) < 0.4, r.random(n) < 0.4, 10.0 ** r.integers(-3, 4)
        C = r.integers(-5, 6, (k, n))
        if i % 2:
            # (each row is a sum of d_j e_h - d_h e_j)
            C = np.zeros((k, n), int)
            for row in C:
                for _ in range(2):
                    j, h = r.permutation(n)[:2]
                    a = r.integers(-2, 3)
                    row[h] += a * d[j]
                    row[j] -= a * d[h]
            A, low, high = np.where((A @ d > 0)[:, None], -A, A), low & (d >= 0), high & (d <= 0)
            f = r.integers(-3, 4, n)
            f = f if f @ d < 0 else -f
            if f @ d == 0:
                continue
        else:
            f = -10 * (C.T @ r.integers(-5, 6, k)) - 10 * (A.T @ r.integers(0, 4, m)) + r.integers(0, 4, n) * low - r.integers(0, 4, n) * high
        C, A = C / 10, A.astype(float)
        s = minimize(C.T @ C * scale, f / 10 * scale if i % 2 else f / 100 * scale, A, np.full(m, -INF), A @ x + r.integers(0, 3, m),
                     np.where(low, x - 1.0, -INF), np.where(high, x + 1.0, INF))
        if s.verdict == 7:
            unknown += 1
        elif (s.verdict == 4) != bool(i % 2) or s.verdict not in (0, 1, 4) or (s.verdict < 4 and np.max(np.abs(s.x)) > 1e9):
            wrong.append((i, s.verdict))
    return wrong, unknown


def text(v):
    return " ".join("%.8g" % (t + 0.0) for t in np.round(np.asarray(v, float).T.reshape(-1), 8))


def main():
    import _matlab as m, _algos, _skltree
    from _matlab_data import _out
    from _packs import quadprog_active_set as side

    def value(v):
        if not isinstance(v, (list, np.ndarray)):
            return v
        return _out(np.array(v, float).reshape((len(v), -1)) if len(v) else np.zeros((0, 0)))

    def options(*pairs):
        return m._B["optimoptions"].f(1, *[m.Char(p) if isinstance(p, str) else p for p in ("quadprog", "Display", "off") + pairs])

    off, local = options(), options("Algorithm", "trust-region-reflective")

    def quadprog(*args, nargout=5, o=off):
        args = [value(a) for a in args]
        return m._B["quadprog"].f(nargout, *args, *[None] * (9 - len(args)), o)

    def show(tag, *args, **more):
        x, fval, flag, output, lam = quadprog(*args, **more)
        print(" ".join((str(tag), str(int(flag)), "|", text(x), "|", text(fval), "|", " | ".join(text(lam.a[0][k]) for k in ("ineqlin", "eqlin", "lower", "upper")))).rstrip())
        return output.a[0]

    H, f, A, b = [[1, -1], [-1, 2]], [-2, -6], [[1, 1], [-1, 2], [2, 1]], [2, 2, 3]
    H3 = [[1, -1, 1], [-1, 2, -2], [1, -2, 4]]
    show("linear constraints", H, f, A, b)
    show("equation", H, f, None, None, [[1, 1]], 0.0)
    show("bounds and equation", H3, [2, -3, 1], None, None, [[1, 1, 1]], 0.5, [0, 0, 0], [1, 1, 1])
    show("objective", H3, [-7, -12, -15], [[1, 1, 1]], 3.0)
    show("multipliers", H3, [-7, -12, -15], [[1, 1, 1]], 3.0, None, None, [0, 0, 0])
    print("output", list(show("bounds", [[2, 1, -1], [1, 3, 0.5], [-1, 0.5, 5]], [4, -7, 12], None, None, None, None, [0, 0, 0], [1, 1, 1])))
    for i, p in enumerate(problems()):
        show(i, *p)

    # what isn't solved
    show("empty", [[1, 0], [0, 1]], [1, 1], [[1, 1], [-1, -1]], [1, -3])
    show("bounds crossed", 1.0, 1.0, None, None, None, None, 2.0, 1.0, 5.0)
    show("b = -Inf", 1.0, 1.0, 1.0, -INF)
    show("unbounded", [[1, 0], [0, 0]], [0, -1])
    show("unbounded by 1e-6", [[1, 1], [1, 1]], [1, 1 + 1e-6])
    show("not convex", [[1, 0], [0, -1]], [0, 0], None, None, None, None, [-1, -1], [1, 1])
    show("its local minimum", [[1, 0], [0, -1]], [0, 0], None, None, None, None, [-1, -1], [1, 1], [0, 0.5], o=local)
    show("convex on x1 + x2 = 1 only", [[0, -1], [-1, 0]], [0, 0], None, None, [[1, 1]], 1.0)
    show("convex on x1 = x2 only", [[0, 1], [1, 0]], [-2, -2], None, None, [[1, -1]], 0.0)
    show("iterations", H, f, A, b, o=options("MaxIterations", 1.0))
    print(options("MaxIterations", INF).props["MaxIterations"], m._text(off.props["Algorithm"]))

    # no quadratic term; b = Inf; a fixed variable; a start is used by the local algorithm alone
    show("linear", None, [-1, -2], [[1, 1]], 1.0, None, None, [0, 0])
    show("b = Inf", 1.0, -4.0, [1, 1], [INF, 2])
    show("fixed", 1.0, -4.0, None, None, None, None, 2.0, 2.0)
    for o in (off, local):
        show("start", [[-1]] if o is local else [[0]], 0.0, None, None, None, None, -1.0, 1.0, -0.5, o=o)

    # least squares by C'*C, singular, where the last bits of H and f make the doubles unbounded: groups with an intercept, and
    # fewer rows than columns
    r = np.random.default_rng(3)
    flags, worst = {}, 0.0
    for i in range(100):
        n = int(r.integers(2, 8))
        if i % 2:
            C = np.zeros((40, n))
            C[:, 0] = 1
            C[np.arange(40), r.integers(1, n, 40)] = 1
        else:
            C = r.normal(size=(max(1, n // 2), n))
        d = r.normal(size=len(C))
        x, _, flag, _, _ = quadprog(C.T @ C, -(C.T @ d))
        flags[flag] = flags.get(flag, 0) + 1
        if flag == 1:
            best = C @ np.linalg.lstsq(C, d, rcond=None)[0]
            worst = max(worst, float(np.max(np.abs(C @ x.reshape(-1) - best))))
    print("singular fits", flags, worst < 1e-7)

    # the same with bounds and rows, where the doubles are unbounded by their last bits but the problem isn't: with an f of zeros or in the
    # range of H nothing falls for ever
    P, Q, S = np.array([[2.0, -3.0]]), np.array([[0.3, -0.7]]), np.array([[-0.6, 0.7, -0.9]])
    for tag, args in (("singular, f = 0", (0.1 * (P.T @ P), [0, 0], None, None, None, None, [-1, 1])),
                      ("singular, far bounds", (Q.T @ Q, -Q[0], None, None, None, None, [100, 100])),
                      ("singular, simplex", (S.T @ S, [0, 0, 0], None, None, [[1, 1, 1]], 1.0, [0, 0, 0]))):
        x, fval, flag, _, _ = quadprog(*args)
        print(tag, int(flag), text(fval), bool(np.all(x.reshape(-1) >= args[6])))
    show("singular, and falls for ever", S.T @ S, [-1, 0, 0], None, None, None, None, [0, 0, 0])
    print("random singular problems", *checked(side.minimize))

    # unbounded beside a singular H, and not: a last bit of H, of f or of the null space decided before
    flags = []
    for C, scale, f0, B, c, lo, up, d in decided():
        C = np.array(C, float)
        f0 = np.array(f0, float) if d else -C.T / 10 @ np.array(f0, float) * scale
        x, fval, flag, _, _ = quadprog((C / 10).T @ (C / 10) * scale, f0, B or None, c or None, None, None, lo, up)
        if d:
            Q = lambda row: [Fraction(repr(float(t))) for t in row]
            assert all(sum(a * b for a, b in zip(Q(row), d)) == 0 for row in C) and sum(a * b for a, b in zip(Q(f0), d)) < 0
            assert all(sum(a * b for a, b in zip(row, d)) <= 0 for row in B) and all(t >= 0 or b == -INF for t, b in zip(d, lo)) and all(t <= 0 or b == INF for t, b in zip(d, up))
        flags.append("%d%s" % (flag, "" if flag == (-3 if d else 1) else " (wrong)"))
    print("decided", *flags)
    # (convex on -3x + 2y + 2z = 7 only)
    show("falls along an equation", [[0.9018, -1.2015, 0.0027], [-1.2015, 1.6012, -0.0036], [0.0027, -0.0036, -0.00039]], [0, 0, 0], None, None, [[-3, 2, 2]], 7.0, [-2, -INF, -INF])
    # an answer is one of the problem given, not the last attempt at it
    G = np.array([[0, 0.0005, 0, 0, 10, 0, 0], [0, 0, 0, -0.0004, 0, 0, 30]])
    A7 = [[-3, -3, -3, 1, 2, 2, -2], [3, -1, 0, 2, 0, 0, 1], [-2, -1, 3, -2, 1, -1, 1], [1, -1, 3, 1, -1, 2, 3], [-3, 3, -1, 1, -2, 0, -2]]
    f7 = np.array([0, 9.5001e-06, 0, -9.59976e-06, 0.190002, 0, 0.719982])
    H7 = np.round(G.T @ G * 0.001, 14)
    s = side.minimize(H7, f7, A7, [1, -INF, -6, -INF, -INF], [5, -8, INF, INF, INF], [-5, -INF, -INF, -INF, -4, -INF, -INF], [INF, INF, INF, INF, 0, 1, INF])
    print("gradient", s.verdict == 7 or bool(np.max(np.abs(H7 @ s.x + f7 - np.array(A7).T @ s.y - s.z)) < 1e-12))
    print("random programs with a certificate", *certified(side.minimize))

    # other numbers than double, read-only and non-contiguous ones, for the function that a front end calls
    T = np.array(H, float)
    T.flags.writeable = False
    found = []
    for G, g, B in ((T, f, A), (np.array(H), np.array(f, np.float32), np.array(A, np.int8)), (np.kron(T, np.ones((2, 2)))[::2, ::2], (-2, -6), np.array(A).T.copy().T)):
        found.append(text(side.minimize(G, g, B, [-INF] * 3, b, [-INF] * 2, [INF] * 2).x))
    print("; ".join(found))

    for args in ((), (1.0, [1, 2]), ([[1, 2]], 1.0), (float("nan"), 1.0), (1.0, INF), (1.0, 1.0, 1.0), (1.0, 1.0, None, 1.0), (1.0, 1.0, [[1, 1]], 1.0),
                 (1.0, 1.0, 1.0, [1, 2]), (1.0, 1.0, None, None, 1.0, INF), (1.0, 1.0, None, None, None, None, [1, 2]), (1j, 1.0),
                 (m.Char("a"), 1.0), (1.0, 1.0, None, None, None, None, None, None, [1, 2])):
        try:
            quadprog(*args)
            print("no error")
        except m.MatlabError as e:
            print(e)
    # fewer bounds than variables: the others have none, with a warning, however H and the bounds are stored
    sparse = lambda v: m._B["sparse"].f(1, value(v))
    for tag, make in (("full", value), ("sparse", sparse)):
        for lb, ub in (([0, 0], None), (None, [1, 2]), (None, [[1, 2]]), ([-4], [-2, 3])):
            m._lastwarn[:] = ["", ""]
            x = quadprog(make([[1, 0, 0], [0, 1, 0], [0, 0, 1]]), [1, 1, 1] if ub is None else [-5, -5, -5], None, None, None, None,
                         None if lb is None else make(lb), None if ub is None else make(ub), nargout=1)
            print("short bounds,", tag, text(x), "|", *m._lastwarn)
    m._warn_ids["Sagebrush:quadprog:notSymmetric"] = "off"
    show("not symmetric", [[1, -1.5], [-0.5, 2]], f, A, b)
    print(m._lastwarn[:2])

    # what a call says it needs is enough: each shape at the least bound that lets it start, in a new instance
    # (in the small ones the packed blocks of a matrix product, 1.3 MB, are most of it; in the one of 560 rows the proof that nothing is
    # feasible, in the last the factors and their products)
    r, late, solved = np.random.default_rng(1), 0, 0
    for n, k in ((1, 0), (1, 3000), (3, 9), (25, 60), (30, 1500), (60, 20), (120, 0), (40, 100), (220, 560), (300, 20)):
        C, B = r.integers(-3, 4, (n, n)).astype(float), r.integers(-3, 4, (k, n)).astype(float)
        G = C.T @ C + np.eye(n)
        g, low_end, high_end = r.normal(size=n), [-INF] * n, [INF] * n
        c = np.full(k, -1.0 if k > n else 1.0)
        if n >= 100:
            x = np.where(np.arange(n) % 3 == 0, 0.0, r.integers(0, 4, n))
            if k < n:
                g, low_end, high_end, c = -(G @ x), [0.0] * n, np.where(np.arange(n) % 4 == 1, x, 9.0), B @ x
        # (more than 2 n rows with a side of -1: nothing is feasible, by nearly all of them)
        p = G, g, B, [-INF] * k, c, low_end, high_end
        shape = [n * n, n, k * n, k, k, n, n, 0], [n, k, -1, 0]
        low, high = 0, 1024
        while high - low > 1:
            mid = (low + high) // 2
            _skltree._test_bound(mid * 65536)
            try:
                _algos.room("quadprog", "active_set", *shape)
                high = mid
            except MemoryError:
                low = mid
        _skltree._test_bound(low * 65536)
        for bound in (low, high):
            _skltree._test_bound(bound * 65536)
            given_up = _algos._state()[1]
            try:
                side.solve(*p)
                solved += 1
            except MemoryError:
                late += _algos._state()[1] > given_up
    _skltree._test_bound(None)
    print("shapes solved at the least bound:", solved, "refused after the start:", late)


if __name__ == "__main__":
    main()
