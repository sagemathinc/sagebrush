# MATLAB's quadprog (lib/_packs/quadprog_active_set.py, engine/algo-quadprog-active-set).  The first rows are the examples of
# its documentation page; those of random problems were computed in rationals, by trying every set of active constraints; the
# rest is by hand.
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
    m._warn_ids["optim:quadprog:HessianNotSym"] = "off"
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
