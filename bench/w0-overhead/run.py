"""Worker shared by the CLI and the native package. See README for the clocks."""
import json
import math
import random
import sys
from time import perf_counter as clock

JS = sys.implementation.name == "pyjs"
if JS:
    import _sbengine

    def read():
        return json.loads(_sbengine.call("w0:read"))
else:
    from sagebrush import _native

    def timed(name, fn):
        def invoke(*args, **kwargs):
            global binding, inside_forms, carry
            if inside_forms:
                # The factor callback re-enters call() from newspace_orbits.
                # Keep preceding counters and discard the child already timed
                # by the outer Rust clock. No concurrent benchmark callers.
                carry += _native.w0_read()
                result = fn(*args, **kwargs)
                _native.w0_read()
                return result
            inside_forms = name == "newforms"
            t = clock()
            try:
                result = fn(*args, **kwargs)
            finally:
                inside_forms = False
            binding += (clock() - t) * 1e6
            counts[name] = counts.get(name, 0) + 1
            return result
        return invoke

    binding, counts, inside_forms, carry = 0, {}, False, 0
    for name in ("call", "call_bin", "mpoly_call"):
        setattr(_native, name, timed(name, getattr(_native, name)))

    for name in ("dims", "newforms"):
        setattr(_native.mf, name, timed(name, getattr(_native.mf, name)))

    def read():
        global binding, counts, carry
        a = (carry + _native.w0_read()) / 1000
        carry = 0
        result = a, binding - a, counts
        binding, counts = 0, {}
        return result


def matvec(A, v, p):
    return [sum(x*y for x, y in zip(row, v)) % p for row in A]


def ints(M):
    return [[int(x) for x in row] for row in M.rows()]


def sage_case(op, n):
    if JS:
        import sage_all as s
    else:
        import sagebrush.sage as s
    rng = random.Random(704 + n)
    if op in ("mul61", "mul89"):
        p = 2**int(op[3:]) - 1
        F = s.GF(p)

        def dense():
            return [[rng.randrange(1, p) for _ in range(n)] for _ in range(n)]

        a, b = dense(), dense()
        A, B = s.matrix(F, a), s.matrix(F, b)
        vectors = [[rng.randrange(p) for _ in range(n)] for _ in range(2)]
        targets = [matvec(a, matvec(b, v, p), p) for v in vectors]

        def freivalds(C):
            c = ints(C)
            return len(c) == n and all(len(r) == n for r in c) and [matvec(c, v, p) for v in vectors] == targets
        return lambda: A * B, freivalds
    return algebra(s, op, n, rng)


def codec(fn):
    def measure(*args, **kwargs):
        global wire
        t = clock()
        result = fn(*args, **kwargs)
        wire += (clock() - t)*1e6
        return result
    return measure


def install_codecs():
    # Disjoint outer frames. Each includes its binding and kernel time.
    if JS:
        import sage_all
    else:
        import sagebrush.sage
    import _sage_ff as ff
    import _sage_ffmat_bin as mat
    import _sage_mpoly as mp
    from _sagebrush_lib import linalg, nf, poly
    for module, names in ((ff, ["_engine_bin"]), (mp, ["_mp"]), (linalg, ["rank"]),
                          (poly, ["qmul"]), (nf, ["lll"]),
                          (mat, ["_ech_bin_call", "_ech_rows", "_ech_words", "_mul_bin_call"])):
        for name in names:
            setattr(module, name, codec(getattr(module, name)))


wire = 0


def bench(op, n, make, reps):
    global wire
    run, check = make(op, n)
    samples = []
    for i in range(reps + 1):
        if op in ("Delta", "E4"):
            import _sage_modular as mf
            mf._QBASIS.clear()
            mf._NEWROWS.clear()
        read()
        wire = 0
        t = clock()
        value = run()
        c = (clock() - t) * 1e6
        a, raw, calls = read()
        b = wire-a if wire else raw
        if a < 0 or raw < -0.01 or (wire and wire+0.01 < a+raw) or a+b > c+0.01:
            raise ValueError("clock nesting failed " + repr((a, b, c, raw, calls)))
        if not check(value):
            raise ValueError("identity failed")
        del value
        if i:
            samples.append([a, b, c, calls, raw])
    print("W0", op, n, json.dumps(samples), flush=True)


def main():
    mode, reps, *only = sys.argv[1:]
    with open("rows.json") as f:
        rows = json.load(f)
    if mode == "sage":
        install_codecs()
    failed = False
    for op, sizes, site, cause in rows[mode]:
        for n in sizes:
            if only and op not in only and op + str(n) not in only:
                continue
            print("start", op, n, flush=True)
            try:
                bench(op, n, sage_case if mode == "sage" else numeric, int(reps))
            except Exception as e:
                failed = True
                print("FAIL", op, n, type(e).__name__, str(e), flush=True)
    if failed:
        raise RuntimeError("failed rows")


def horner(coeffs, x, p):
    y = 0
    for c in reversed(coeffs):
        y = (x*y + c) % p
    return y


def reduced(B):
    # Input is unit triangular over ZZ. Check that the answer is an
    # orthonormal integer basis, a stronger certificate for this lattice
    # than LLL. Thus b_i* = b_i and all Gram-Schmidt denominators are 1.
    rows = ints(B)
    norms = []
    for i, r in enumerate(rows):
        norm = sum(t*t for t in r)
        if norm != 1:
            return False
        for j in range(i):
            mu = sum(a*b for a, b in zip(r, rows[j]))
            if 100*abs(mu) > 51:
                return False
            if j == i-1 and 100*norm < (99-100*mu*mu)*norms[j]:
                return False
        norms.append(norm)
    return True


def algebra(s, op, n, rng):
    if op == "rankZZ":
        rows = [[n*10 if i == j else rng.randrange(-9, 10) for j in range(n)] for i in range(n)]
        A = s.matrix(s.ZZ, rows)
        return A.rank, lambda r: r == n  # strict diagonal dominance
    if op == "LLL":
        A = s.matrix(s.ZZ, [[rng.randrange(-15, 16) if j < i else int(i == j)
                            for j in range(n)] for i in range(n)])
        return A.LLL, lambda B: B.nrows() == n and B.ncols() == n and reduced(B)
    if op in ("kernel", "inv2", "minpoly"):
        p = 2 if op == "inv2" else 65537
        rows = [[rng.randrange(p) if i < j else int(i == j) for j in range(n)] for i in range(n)]
        if op == "kernel":
            for r in rows:
                r.append(rng.randrange(p))
        if op == "minpoly":
            for i in range(n-1):
                rows[i][i+1] = 1  # one Jordan block, minimal degree n
        A = s.matrix(s.GF(p), rows)
        if op == "kernel":
            def annihilate(K):
                if K.dimension() != 1:
                    return False
                v = [int(t) for t in K.basis()[0]]
                return len(v) == n+1 and v[-1] != 0 and matvec(rows, v, p) == [0]*n
            return A.right_kernel, annihilate
        if op == "minpoly":
            def kills(f):
                if f.degree() != n or int(f[n]) != 1:
                    return False
                v = [0]*(n-1) + [1]
                w = [0]*n
                for c in reversed(f.list()):
                    w = matvec(rows, w, p)
                    w[-1] = (w[-1] + int(c)) % p
                return w == [0]*n  # e_n is cyclic, hence f(A) = 0
            return A.minpoly, kills

        def identity(B):
            cols = list(zip(*ints(B)))
            return len(cols) == n and all(matvec(rows, v, 2) == [int(i == j) for i in range(n)]
                                          for j, v in enumerate(cols))
        return A.inverse, identity
    if op == "galois":
        f = s.PolynomialRing(s.QQ, "x").gen()**n - 2
        # Eisenstein at 2, with nonsquare discriminant for the cubic.
        return f.galois_group, lambda group: group.order() == (2 if n == 2 else 6)
    if op == "Tate":
        # Fresh model to avoid the local-data cache. Discriminant 37, c4 = 48.
        def local():
            return s.EllipticCurve([0, 0, 1, -1, 0]).local_data(n)
        return local, lambda d: (str(d.kodaira_symbol()) == "I1" and d.discriminant_valuation() == 1
                                 and d.conductor_valuation() == 1 and d.tamagawa_number() == 1)
    if op == "cusp":
        G = s.Gamma0(1)
        return lambda: G.dimension_cusp_forms(n), lambda d: d == n//12
    if op in ("Delta", "E4"):
        if op == "E4":
            forms = s.ModularForms(1, 4)
            coeff = [1] + [240*sum(d**3 for d in range(1, i+1) if i % d == 0) for i in range(1, n)]
        else:
            forms = s.CuspForms(1, 12)
            coeff = [0, 1] + [0]*(n-2)
            for j in range(1, n):
                for _ in range(24):
                    for k in range(n-1, j-1, -1):
                        coeff[k] -= coeff[k-j]
        return (lambda: forms.q_expansion_basis(n),
                lambda basis: len(basis) == 1 and all(basis[0][i] == coeff[i] for i in range(n)))
    if op in ("rankK", "charK", "minK"):
        K = s.QuadraticField(2, "a")
        a = K.gen()
        A = s.matrix(K, [[a+i if i == j else int(i < j) for j in range(n)] for i in range(n)])
        if op == "rankK":
            return A.rank, lambda r: r == n
        return (A.minpoly if op == "minK" else A.charpoly), lambda f: f.degree() == n and f[n] == 1 and all(f(a+i) == 0 for i in range(n))
    if op in ("mulQ", "mul2", "quo", "compose", "multi"):
        p = 2 if op == "mul2" else 65537
        R = s.PolynomialRing(s.QQ if op == "mulQ" else s.GF(p), "x")

        def coefficients(size):
            return [rng.randrange(min(p, 31)) for _ in range(size)] + [1]

        a, b = coefficients(n), coefficients(n//2 if op == "quo" else n)
        if op == "mulQ":
            from fractions import Fraction
            f, g = R([Fraction(x, 3) for x in a]), R([Fraction(x, 5) for x in b])
        else:
            f, g = R(a), R(b)
        if op == "multi":
            pts = [rng.randrange(p) for _ in range(n)]
            args = [R.base_ring()(x) for x in pts]
            expected = [horner(a, x, p) for x in pts]
            return lambda: [f(x) for x in args], lambda v: list(map(int, v)) == expected
        if op == "compose":
            # Reduce mod x^n - 1 by cyclic convolution, independent of division.
            mod = R.gen()**n - 1
            out = [0]*n
            for t in reversed(a):
                w = [0]*n
                w[0] = t
                for i, x in enumerate(out):
                    for j, y in enumerate(b):
                        w[(i+j) % n] += x*y
                out = [x % p for x in w]
            return lambda: f.modular_composition(g, mod), lambda h: h.degree() < n and [int(h[i]) for i in range(n)] == out
        if op == "quo":
            def division(pair):
                q, r = pair
                w = [0]*(n+1)
                for i, x in enumerate(q.list()):
                    for j, y in enumerate(b):
                        w[i+j] += int(x)*y
                for i, x in enumerate(r.list()):
                    w[i] += int(x)
                return r.degree() < g.degree() and [x % p for x in w] == a
            return lambda: f.quo_rem(g), division
        if op == "mul2":
            # Random nonzero points in GF(2^8), modulus x^8+x^4+x^3+x+1.
            def times(x, t):
                z = 0
                for j in range(8):
                    if (t >> j) & 1:
                        z ^= x
                    x = (x << 1) ^ (283 if x >= 128 else 0)
                return z

            def evaluate(c, t):
                v = 0
                for bit in reversed(c):
                    v = times(v, t) ^ bit
                return v
            # Also check every coefficient via carryless integer multiplication.
            bits = sum(x << i for i, x in enumerate(a))
            expected = 0
            for i, x in enumerate(b):
                if x:
                    expected ^= bits << i
            points = [rng.randrange(1, 256) for _ in range(2)]

            def binary(h):
                c = list(map(int, h.list()))
                return (sum(x << i for i, x in enumerate(c)) == expected and
                        all(evaluate(c, t) == times(evaluate(a, t), evaluate(b, t)) for t in points))
            return lambda: f*g, binary
        points = [rng.randrange(2, p) for _ in range(3)]

        def rational(h):
            c = [x*15 for x in h.list()]
            return (len(c) == 2*n+1 and all(x == int(x) for x in c) and
                    all(horner(list(map(int, c)), t, p) == horner(a, t, p)*horner(b, t, p) % p for t in points))
        return lambda: f*g, rational
    R = s.PolynomialRing(s.QQ, "x,y")
    x, y = R.gens()
    X, Y = R.ideal(x), R.ideal(y)
    if op == "resultant":
        f, g = x**n-y, x-y
        want = (-1)**n * (y**n-y)
        return lambda: f.resultant(g, x), lambda h: h == want
    if op == "elim":
        I = R.ideal(x-y**2, y-2)
        return lambda: I.elimination_ideal([y]), lambda J: list(J.gens()) == [x-4]
    if op == "sat":
        I = R.ideal(x**2*y)
        return lambda: I.saturation(X), lambda pair: pair[1] == 2 and list(pair[0].gens()) == [y]
    if op == "quotient":
        I = R.ideal(x**2, x*y)
        return lambda: I.quotient(X), lambda J: len(J.gens()) == 2 and x in J.gens() and y in J.gens()
    if op == "intersect":
        return lambda: X.intersection(Y), lambda J: list(J.gens()) == [x*y]
    raise ValueError(op)


def numeric(op, n):
    import numpy as np
    rng = random.Random(108+n)

    def close(a, b):
        return bool(np.allclose(a, b, rtol=1e-9, atol=1e-9))

    if op == "multiDot":
        # Deliberately expensive left association, with both products routed.
        matrices = [np.ones((n, 16)), np.ones((16, n)), np.ones((n, 16))]
        return lambda: np.linalg.multi_dot(matrices), lambda C: C.shape == (n, 16) and close(C, 16*n)
    if op in ("gemm", "gemv", "A*B", "chol", "lu", "solve"):
        v = np.arange(n, dtype=float)
        A = ((v[:, None]+v) % 3 - 1) + np.eye(n)*(2*n)
        B = ((v[:, None]*7 + v*5) % 17) - 8
        b = np.arange(n, dtype=float).reshape(n, 1)
        if op == "gemv":
            x = b.ravel()
            want = [sum(j*t for j, t in enumerate(r)) for r in A.tolist()]
            return lambda: A @ x, lambda y: close(y, want)
        if op == "gemm":
            run = lambda: A @ B
        else:
            import w0_matlab
            # MATLAB stores matrices transposed, including every output.
            run = w0_matlab.prepare(op, A.T.copy(), B.T.copy(), b.T.copy())
        if op == "chol":
            return run, lambda R: close(R @ R.T, A) and close(R, np.tril(R)) and bool(np.all(np.diag(R) > 0))
        if op == "lu":
            def factors(value):
                L, U, P = (v.T for v in value)
                return (close(P @ A, L @ U) and close(L, np.tril(L)) and close(U, np.triu(U))
                        and close(np.diag(L), 1) and close(P.T @ P, np.eye(n)))
            return run, factors
        if op == "solve":
            return run, lambda X: close(A @ X.T, b)
        vs = [np.array([float(rng.randrange(-1024, 1025)) for _ in range(n)]) for _ in range(2)]
        targets = [A @ (B @ v) for v in vs]
        return run, lambda C: C.shape == (n, n) and all(close((C if op == "gemm" else C.T) @ v, t) for v, t in zip(vs, targets))
    if op in ("fft", "fft2"):
        a = np.arange(n if op == "fft" else n*n, dtype=float)
        if op == "fft":
            return lambda: np.fft.fft(a), lambda z: close(np.fft.ifft(z), a) and close(z[0], np.sum(a))
        a = a.reshape(n, n)
        return lambda: np.fft.fft2(a), lambda z: close(np.fft.ifft2(z), a) and close(z[0, 0], np.sum(a))
    if op == "conv":
        a, b = np.arange(n, dtype=float), np.ones(n)
        want = [sum(range(max(0, i-n+1), min(n, i+1))) for i in range(2*n-1)]
        return lambda: np.convolve(a, b), lambda y: close(y, want)
    from scipy import optimize, integrate
    if op == "minimize":
        x = np.zeros(n)
        def objective(v):
            return np.sum((v-2)**2)
        return lambda: optimize.minimize(objective, x), lambda r: r.success and r.fun < 1e-9 and np.max(abs(r.x-2)) < 1e-5
    if op == "ivp":
        y0 = np.arange(1, n+1, dtype=float)
        def decay(t, v):
            return -v
        return (lambda: integrate.solve_ivp(decay, (0., 1.), y0, rtol=1e-7, atol=1e-9),
                lambda r: r.success and r.t[-1] == 1 and np.max(abs(r.y[:, -1]-y0/math.e)) < 1e-6)
    if op == "quad":
        def power(t):
            return t**n
        return lambda: integrate.quad(power, 0., 1.), lambda r: abs(r[0]*(n+1)-1) < 1e-10 and 0 <= r[1] < 1e-9
    if op == "assign":
        costs = np.array([[float((i+j+1) % n) for j in range(n)] for i in range(n)])
        return (lambda: optimize.linear_sum_assignment(costs),
                lambda rc: rc[0].tolist() == list(range(n)) and rc[1].tolist() == list(reversed(range(n))))
    raise ValueError(op)


if __name__ == "__main__":
    main()
