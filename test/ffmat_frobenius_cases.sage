# Minimal polynomials and rational canonical forms over prime fields: the
# engine's nmod_frobenius route (engine/arith nmod_mat/frobenius.rs) against
# the Python paths it replaces, and certificates at larger sizes.
# test/ffmat-frobenius.test.ts runs each case (build/cli --sage THIS CASE);
# each prints "ok CASE ..." lines and raises on a failure.
#
#   agree:P    seeded matrices over GF(P), n from 1 to 12 (random,
#              derogatory, nilpotent, block-diagonal companions, zero,
#              scalar, permutation, repeated eigenvalues, Jordan blocks):
#              minpoly, minimal_polynomial, _invariant_factors and
#              rational_form in every format, with and without subdivision,
#              identical (text, parents, variable names, subdivisions) on
#              the engine route and on the Python one
#   planted:P  P F P^-1 for planted invariant factors at n up to 240: the
#              same factors back, the minpoly the largest
#   cert:P     random and derogatory matrices at n up to 200: the factors
#              monic, each dividing the next, their product the charpoly
#              (the existing route), m(A) = 0 exactly, deg m reached by a
#              Krylov rank
#   shapes     0 x 0, 1 x 1, non-square errors, other rings (GF(4), Z/6,
#              Z/9) on their own paths, and the "unproved" reply's fallback
import sys
import random as _random

import _sage_ffmat as FM

CASE = sys.argv[1]
P61 = 2305843009213693951


def ok(*a):
    print("ok", CASE, *a, flush=True)


ENGINE = FM._engine_invariant_factors
calls = [0, 0]


def counting(M):
    r = ENGINE(M)
    calls[0 if r is None else 1] += 1
    return r


def reference_minpoly(self, var="x"):
    # FFMatrix.minpoly as it was before the engine's route and the Krylov
    # vectors: the first linear dependence among I, M, M^2, ...
    n = self.nrows()
    R = PolynomialRing(self._base, var)
    powers = [identity_matrix(self._base, n)]
    for d in range(1, n + 1):
        powers.append(powers[-1] * self)
        k = FM.FFMatrix(self._base, [P.list() for P in powers]).left_kernel()
        if k.dimension() > 0:
            return R(list(k._basis[-1])).monic()
    return self.charpoly(var)


MINPOLY = FM.FFMatrix.minpoly


def python_path(f):
    FM._engine_invariant_factors = lambda M: None
    FM.FFMatrix.minpoly = reference_minpoly
    try:
        return f()
    finally:
        FM._engine_invariant_factors = counting
        FM.FFMatrix.minpoly = MINPOLY


FM._engine_invariant_factors = counting


def outcome(f):
    try:
        return ("value", f())
    except Exception as e:
        return ("raise", type(e).__name__, str(e))


def snapshot(A):
    out = []
    for var in ("x", "t"):
        out.append(outcome(lambda: (repr(A.minpoly(var)), str(A.minpoly(var).parent()))))
    out.append(outcome(lambda: (repr(A.minimal_polynomial()), str(A.minimal_polynomial().parent()))))
    out.append(outcome(lambda: (repr(A.minimal_polynomial("y")), str(A.minimal_polynomial("y").parent()))))
    out.append(outcome(lambda: repr(A._invariant_factors())))
    for fmt in ("right", "bottom", "left", "top"):
        for sub in (True, False):
            def rf():
                F = A.rational_form(format=fmt, subdivide=sub)
                return (str(F), repr(F.subdivisions()), str(F.parent()))
            out.append(outcome(rf))
    out.append(outcome(lambda: repr(A.rational_form(format="invariants"))))
    out.append(outcome(lambda: repr(A.rational_form("bogus"))))
    return out


def rand_matrix(F, n, g, m=None):
    p = int(F.order())
    return matrix(F, n, m if m is not None else n, [g.randrange(p) for _ in range(n * (m if m is not None else n))])


def invertible(F, n, g):
    while True:
        P = rand_matrix(F, n, g)
        if P.det() != 0:
            return P


def companion_blocks(F, polys):
    # the block diagonal of the companions (right format) of the monic polys
    n = sum(f.degree() for f in polys)
    rows = [[F(0)] * n for _ in range(n)]
    k = 0
    for f in polys:
        c = f.list()
        d = f.degree()
        for i in range(d):
            if i:
                rows[k + i][k + i - 1] = F(1)
            rows[k + i][k + d - 1] = -c[i]
        k += d
    return matrix(F, n, n, rows)


def chain(F, n, g, maxdeg=3):
    # monic polynomials c_1 | c_2 | ... of degrees summing to n
    R = PolynomialRing(F, "x")
    x = R.gen()
    p = int(F.order())
    while True:
        out, cur, left = [], R(1), n
        while left > 0:
            d = g.randrange(0 if out else 1, min(maxdeg, left) + 1)
            if out and d == 0 and cur.degree() > left:
                d = 1
            f = x ** d + R([g.randrange(p) for _ in range(d)]) if d else R(1)
            cur = cur * f
            if cur.degree() > left:
                break
            out.append(cur)
            left -= cur.degree()
        if left == 0 and out:
            return out


def family(F, n, g, kind):
    p = int(F.order())
    if kind == "random":
        return rand_matrix(F, n, g)
    if kind == "derogatory":
        h = n // 2
        B = rand_matrix(F, h, g)
        rows = [[F(0)] * n for _ in range(n)]
        for i in range(h):
            for j in range(h):
                rows[i][j] = rows[h + i][h + j] = B[i, j]
        if n % 2:
            rows[n - 1][n - 1] = F(g.randrange(p))
        P = invertible(F, n, g)
        return P * matrix(F, n, n, rows) * P.inverse()
    if kind == "nilpotent":
        rows = [[F(g.randrange(p)) if j > i and g.random() < 0.6 else F(0) for j in range(n)] for i in range(n)]
        P = invertible(F, n, g)
        return P * matrix(F, n, n, rows) * P.inverse()
    if kind == "companions":
        C = companion_blocks(F, chain(F, n, g))
        if g.random() < 0.5:
            return C
        P = invertible(F, n, g)
        return P * C * P.inverse()
    if kind == "zero":
        return matrix(F, n, n, 0)
    if kind == "scalar":
        return F(g.randrange(p)) * identity_matrix(F, n)
    if kind == "permutation":
        s = list(range(n))
        g.shuffle(s)
        return matrix(F, n, n, [[F(1) if s[i] == j else F(0) for j in range(n)] for i in range(n)])
    if kind == "repeated":
        vals = [F(g.randrange(p)) for _ in range(2)]
        D = diagonal_matrix(F, [vals[g.randrange(2)] for _ in range(n)])
        P = invertible(F, n, g)
        return P * D * P.inverse()
    if kind == "jordan":
        lam = F(g.randrange(p))
        rows = [[lam if i == j else F(0) for j in range(n)] for i in range(n)]
        i = 0
        while i < n:
            size = g.randrange(1, n - i + 1)
            for k in range(i + 1, i + size):
                rows[k - 1][k] = F(1)
            i += size
        P = invertible(F, n, g)
        return P * matrix(F, n, n, rows) * P.inverse()
    raise ValueError(kind)


KINDS = ["random", "derogatory", "nilpotent", "companions", "zero", "scalar", "permutation", "repeated", "jordan"]


def case_agree(p, count):
    F = GF(p)
    g = _random.Random(1000 + p % 100003)
    seen = {}
    for i in range(count):
        kind = KINDS[i % len(KINDS)]
        n = 1 + g.randrange(12)
        A = family(F, n, g, kind)
        before = calls[1]
        got = snapshot(A)
        assert calls[1] > before, "the engine route did not run for %s n=%d" % (kind, n)
        want = python_path(lambda: snapshot(A))
        if got != want:
            for a, b in zip(got, want):
                if a != b:
                    print("MISMATCH", kind, n, list(A), a, b, flush=True)
            raise AssertionError("p=%d %s n=%d differs" % (p, kind, n))
        seen[kind] = seen.get(kind, 0) + 1
    assert calls[0] == 0, "the engine gave up %d times" % calls[0]
    ok(p, count, "matrices agree;", " ".join("%s:%d" % kv for kv in sorted(seen.items())), "; engine calls", calls[1])


def krylov_rank(A, v, d):
    rows = [v]
    for _ in range(d - 1):
        rows.append(A * rows[-1])
    return matrix(A.base_ring(), rows).rank()


def evaluate(f, A):
    n = A.nrows()
    X = matrix(A.base_ring(), n, n, 0)
    I = identity_matrix(A.base_ring(), n)
    for c in reversed(f.list()):
        X = X * A + c * I
    return X


def certify(A, g):
    inv = A._invariant_factors()
    m = A.minpoly()
    assert inv[-1] == m, "the minpoly is the largest invariant factor"
    prod = 1
    for i, f in enumerate(inv):
        assert f.leading_coefficient() == 1 and f.degree() >= 1
        if i:
            assert f % inv[i - 1] == 0, "the chain"
        prod = prod * f
    assert sum(f.degree() for f in inv) == A.nrows()
    assert prod == A.charpoly(), "the product is the charpoly"
    assert evaluate(m, A) == 0, "m(A) = 0"
    # minimality: some vector's Krylov space has dimension deg m
    d = m.degree()
    F = A.base_ring()
    for _ in range(40):
        v = vector(F, [g.randrange(int(F.order())) for _ in range(A.nrows())])
        if krylov_rank(A, v, d) == d:
            break
    else:
        raise AssertionError("no vector reached deg m")
    return inv


def case_cert(p):
    F = GF(p)
    g = _random.Random(7 + p % 1000)
    for n in (40, 120, 200):
        for kind in ("random", "derogatory", "jordan", "repeated"):
            A = family(F, n, g, kind)
            inv = certify(A, g)
            ok(p, n, kind, "factors", len(inv), "deg m", inv[-1].degree())


def case_planted(p):
    F = GF(p)
    g = _random.Random(11 + p % 1000)
    for n in (30, 90, 240):
        for maxdeg in (1, 3, 12):
            fs = chain(F, n, g, maxdeg)
            C = companion_blocks(F, fs)
            P = invertible(F, n, g)
            A = P * C * P.inverse()
            got = A._invariant_factors()
            assert got == fs, "planted factors back (n=%d)" % n
            assert A.minpoly() == fs[-1]
            ok(p, n, "planted", len(fs), "factors")


def case_shapes():
    import _sagebrush_lib._engine as EN
    for F in (GF(7), GF(2), GF(4, "a"), Zmod(6), Zmod(9)):
        for shape in ((0, 0), (1, 1), (2, 3), (3, 2)):
            A = matrix(F, shape[0], shape[1], [F(i + 1) for i in range(shape[0] * shape[1])])
            got = snapshot(A)
            want = python_path(lambda: snapshot(A))
            assert got == want, (F, shape, got, want)
        ok(F, "shapes agree")
    # other rings never reach the engine
    before = calls[1]
    for F in (GF(4, "a"), Zmod(6), Zmod(9), GF(25, "b")):
        A = matrix(F, 3, 3, [F(i * i + 1) for i in range(9)])
        outcome(A.minpoly), outcome(A.rational_form)
    assert calls[1] == before, "another ring reached the engine route"
    ok("other rings keep their paths")
    # GF(q), q not a prime: minpoly by Krylov vectors in Python, on random
    # matrices and on block diagonals of equal and of companion blocks
    g = _random.Random(23)
    for F in (GF(4, "a"), GF(8, "a"), GF(9, "a"), GF(25, "b"), GF(49, "b")):
        elts = list(F)
        for i in range(24):
            n = 1 + g.randrange(7)
            rows = [[g.choice(elts) for _ in range(n)] for _ in range(n)]
            h = n // 2
            if i % 3 == 1:
                rows = [[rows[r % h][c % h] if r < 2 * h and c < 2 * h and r // h == c // h else F(0) for c in range(n)] for r in range(n)] if h else rows
            elif i % 3 == 2:
                rows = [[rows[r][c] if c > r else F(0) for c in range(n)] for r in range(n)]
            A = matrix(F, n, n, rows)
            for var in ("x", "t"):
                got, want = A.minpoly(var), reference_minpoly(A, var)
                assert got == want and repr(got) == repr(want) and got.parent() is want.parent(), (F, rows, got, want)
        ok(F, "minpoly agrees on 24 matrices")
    # an "unproved" reply: the Python path's answer
    real = EN.call

    def unproved(op, **kw):
        if op == "nmod_frobenius":
            return "unproved"
        return real(op, **kw)
    A = family(GF(2), 9, _random.Random(5), "jordan")
    want = python_path(lambda: snapshot(A))
    EN.call = unproved
    try:
        before = calls[0]
        got = snapshot(A)
        assert calls[0] > before, "the fallback ran"
    finally:
        EN.call = real
    assert got == want
    ok("unproved falls back to the Python path")


if CASE.startswith("agree:"):
    case_agree(int(CASE.split(":")[1]), int(CASE.split(":")[2]) if CASE.count(":") > 1 else 150)
elif CASE.startswith("cert:"):
    case_cert(int(CASE.split(":")[1]))
elif CASE.startswith("planted:"):
    case_planted(int(CASE.split(":")[1]))
elif CASE == "shapes":
    case_shapes()
else:
    raise ValueError(CASE)
