"""Properties of scipy.linalg.qz and ordqz that don't depend on LAPACK's choices of order, sign and phase.

For every pencil: the factors reproduce it and are unitary to a small multiple of n u; AA is (quasi-)triangular, its
2 x 2 blocks belong to complex pairs and have a diagonal BB block; BB is triangular with a nonnegative diagonal; alpha
and beta are the pencil's eigenvalues; and the eigenvalues ordqz selected lead. Prints the pencils checked for each
family. Run by CPython with the argument "count", it goes on past a failure and prints SciPy's own failures: its
exchanges over- and underflow for scaled pencils, are refused for A = 0, and leave negative entries on BB's diagonal; its
iteration cycles for I + C, and tiny entries of B are lost.
"""
import sys
import warnings
from fractions import Fraction
import numpy as np
try:
    import _nplinalg
except ImportError:  # (CPython)
    _nplinalg = None
from scipy.linalg import LinAlgWarning, inv, ordqz, qr, qz

U = 2. ** -53
LIMIT = 20.  # (times n U: the largest seen is 9, in SciPy and here)
rng = np.random.RandomState(11)
counts = {}
failures = {}


def norm(x):
    return float(np.sqrt((abs(x) ** 2).sum()))


def exponent(x):
    size = float(abs(x).max())
    return int(np.floor(np.log2(size))) if size else 0


def shift(x, e):
    """x * 2 ** e, in two steps as the power itself can overflow"""
    return x * 2. ** (e // 2) * 2. ** (e - e // 2)


def unit(x):
    """x by the power of two that brings its largest entry to [1, 2)"""
    return shift(x, -exponent(x))


def error(x, y, q, z):
    e = exponent(x)
    size = norm(shift(x, -e))
    # (what rounding to a multiple of 2 ** -1074 costs in any case)
    floor = 4 * len(x) * 2. ** (-1074 - e)
    return max(norm(q @ shift(y, -e) @ z.conj().T - shift(x, -e)) - floor, 0.) / (size or 1.)


def check_form(aa, bb):
    n = len(aa)
    assert not np.tril(bb, -1).any()
    if aa.dtype.kind == "c":
        assert not np.tril(aa, -1).any()
        d = np.diag(bb)
        assert not d.imag.any() and (d.real >= 0).all()
        return
    assert not np.tril(aa, -2).any()
    j = 0
    while j < n:
        if j + 1 < n and aa[j+1, j]:
            assert j + 2 == n or not aa[j+2, j+1]
            assert not bb[j, j+1]
            a, b = unit(aa[j:j+2, j:j+2]), unit(np.diag(bb)[j:j+2])
            assert (b > 0).all(), "a negative entry on BB's diagonal"
            # det(a - w b) = b0 b1 w^2 - p w + det(a) has no real root
            p = a[0, 0] * b[1] + a[1, 1] * b[0]
            r = 4 * b[0] * b[1] * (a[0, 0] * a[1, 1] - a[0, 1] * a[1, 0])
            assert p * p - r < 1e-14 * (p * p + abs(r)), "a 2 x 2 block with real eigenvalues"
            j += 2
        else:
            assert bb[j, j] >= 0
            j += 1


def check_pairs(aa, bb, alpha, beta):
    """alpha and beta against the diagonal blocks"""
    j = 0
    while j < len(aa):
        if aa.dtype.kind != "c" and j + 1 < len(aa) and aa[j+1, j]:
            assert alpha[j].imag > 0 and alpha[j+1].imag < 0
            for k in (j, j + 1):
                # det(beta A - alpha B) in exact integers, against the size of its terms
                num = [Fraction(float(v)) for v in (alpha[k].real, alpha[k].imag, beta[k])]
                a = [[Fraction(float(v)) for v in line] for line in aa[j:j+2, j:j+2]]
                b = [Fraction(float(v)) for v in np.diag(bb)[j:j+2]]
                m = [[(num[2] * a[r][c] - (num[0] * b[r] if r == c else 0), -num[1] * b[r] if r == c else Fraction(0))
                      for c in (0, 1)] for r in (0, 1)]
                (p, pi), (q, _), (s, _), (t, ti) = m[0][0], m[0][1], m[1][0], m[1][1]
                det = abs(p * t - pi * ti - q * s) + abs(p * ti + pi * t)
                size = (abs(p) + abs(pi)) * (abs(t) + abs(ti)) + abs(q * s)
                assert beta[k] > 0 and det <= size / 10 ** 12, "alpha and beta aren't an eigenvalue of their block"
            j += 2
        else:
            assert alpha[j] == aa[j, j] and beta[j] == bb[j, j]
            j += 1


def check(family, *args, **kwargs):
    counts[family] = counts.get(family, 0) + 1
    if "count" not in sys.argv[1:]:
        return check_pencil(family, *args, **kwargs)
    try:
        check_pencil(family, *args, **kwargs)
    except (AssertionError, ValueError, RuntimeWarning, LinAlgWarning) as e:
        failures.setdefault(family, []).append(str(e)[:60])


def check_pencil(family, a, b, lead=True, outputs=("real", "complex")):
    n = len(a)
    a, b = np.asarray(a), np.asarray(b)
    for output in outputs[:1] if "c" in (a.dtype.kind, b.dtype.kind) else outputs:
        def verify(aa, bb, q, z):
            got = [error(a, aa, q, z), error(b, bb, q, z)] + [norm(x.conj().T @ x - np.eye(n)) for x in (q, z)]
            assert max(got) <= LIMIT * n * U, "%s, n = %d, %s: %s" % (family, n, output, [x / (n * U) for x in got])
            check_form(aa, bb)
        aa, bb, q, z = qz(a, b, output=output)
        verify(aa, bb, q, z)
        for sort in ("lhp", "rhp", "iuc", "ouc", "third", "pairs"):
            if sort == "third":
                f = lambda x, y: np.arange(n) % 3 == 1
            elif sort == "pairs":
                f = lambda x, y: x.imag < 0
            else:
                f = sort
            aa, bb, alpha, beta, q, z = ordqz(a, b, sort=f, output=output)
            verify(aa, bb, q, z)
            check_pairs(aa, bb, alpha, beta)
            if sort == "pairs" and aa.dtype.kind != "c":
                # choosing the second of a pair takes both
                side = alpha.imag != 0
                assert not side[int(side.sum()):].any(), "%s, n = %d: a pair was split" % (family, n)
            if not lead or sort in ("third", "pairs"):
                continue
            finite = beta != 0
            w = np.zeros(n, dtype=complex)
            with np.errstate(over="ignore", invalid="ignore"):
                w[finite] = alpha[finite] / beta[finite]
            side = {"lhp": w.real < 0, "rhp": w.real > 0, "iuc": abs(w) < 1, "ouc": abs(w) > 1}[sort] & finite
            if sort == "ouc":
                side = side | ~finite
            assert not side[int(side.sum()):].any(), "%s, n = %d: %s doesn't lead: %s" % (family, n, sort, w)


def random(n, kind):
    x = rng.standard_normal((n, n))
    return x + 1j * rng.standard_normal((n, n)) if kind == "c" else x


def unitary(n, kind):
    return qr(random(n, kind))[0]


def drop(x, rows):
    """the triangle of x with zeros at these places of the diagonal"""
    x = np.triu(x)
    for i in rows:
        x[i, i] = 0
    return x


warnings.simplefilter("error")
for kind in "fc":
    def R(n):
        return random(n, kind)

    def O(n):
        return unitary(n, kind)
    for n in list(range(1, 13)) + [25, 60]:
        check("random", R(n), R(n), outputs=("real", "complex") if n < 60 else ("real",))
    for n in (3, 6, 12):
        for k in (1, 2, n // 2):
            d = np.ones(n)
            d[:k] = 0
            check("infinite", R(n), O(n) @ np.diag(d) @ O(n), lead=k == 1)
            check("singular a", O(n) @ np.diag(d) @ O(n), R(n), lead=False)
            # exact zeros on B's diagonal: at the start, the end, and anywhere
            for rows in (range(k), range(n - k, n), rng.permutation(n)[:k]):
                check("infinite, exact", np.triu(R(n), -1), drop(R(n), rows), lead=k == 1)
        # regular with both matrices singular: an eigenvalue 0 and an infinite one
        q, z = O(n), O(n)
        check("both singular", q @ drop(R(n) + 4 * np.eye(n), [0]) @ z, q @ drop(R(n) + 4 * np.eye(n), [n-1]) @ z)
        # several eigenvalues isolated at each end, by exchanges whose order matters when they are undone
        a, b = np.triu(R(n)), np.triu(R(n))
        a[n//3:n//3+2, n//3:n//3+2] = [[1, 2], [-3, 1]]
        rows, columns = rng.permutation(n), rng.permutation(n)
        check("isolated", a[rows][:, columns], b[rows][:, columns])
        # a singular pencil: (0, 0) up to rounding, and then the other eigenvalues mean nothing
        q, z = O(n), O(n)
        a, b = q @ drop(R(n), [0]) @ z, q @ drop(R(n), [0]) @ z
        aa, bb, q, z = qz(a, b)
        assert max(error(a, aa, q, z), error(b, bb, q, z)) < LIMIT * n * U
        check_form(aa, bb)
        counts["singular pencil"] = counts.get("singular pencil", 0) + 1
    for n in (2, 5, 12):
        q = O(n)
        check("defective", q @ (2 * np.eye(n) + np.eye(n, k=1)) @ q.conj().T, np.eye(n))
        check("nilpotent b", np.eye(n), np.eye(n, k=1) + 0 * q)
        x = R(n)
        check("clustered", x @ np.diag(1 + 1e-9 * np.arange(1, n+1)) @ inv(x), np.eye(n), lead=n < 12)
        # a cyclic permutation: the ordinary shifts leave it as it is
        one = np.eye(n, k=-1) + np.eye(n, k=n-1) * (1j if kind == "c" else 1)
        for output in ("real", "complex"):
            aa, bb, q, z = qz(one, np.eye(n), output=output)
            assert error(one, aa, q, z) < LIMIT * n * U
            check_form(aa, bb)
        counts["cyclic"] = counts.get("cyclic", 0) + 1
        check("zero b", R(n), np.zeros((n, n)), lead=False)
        check("triangular", np.triu(R(n)), np.triu(R(n)))
        check("lower triangular", np.tril(R(n)), np.tril(R(n)))
        # I + C, where LAPACK's shifts, the exceptional ones too, repeat one another
        for m in (n, n + 1, 3 * n):
            check("identity plus cyclic", np.eye(m) + np.eye(m, k=1) + np.eye(m, k=1-m) + 0 * R(m), np.eye(m), lead=False)
        # B at and below the least normal number, alone and with A
        for e in (-1000, -1021, -1022, -1023, -1025, -1040):
            check("tiny b", R(n), shift(unit(R(n)), e), lead=n < 12)
            x, y = R(n), unit(R(n))
            check("tiny", shift(x, e), shift(y, e), lead=n < 12)
        # one tiny entry on the diagonal of a triangular B
        y = np.triu(R(n))
        y[n-1, :] = 0
        y[n-1, n-1] = 3e-310
        check("one tiny entry", np.triu(R(n)), y, lead=False)
        if "count" not in sys.argv[1:]:
            assert ordqz(np.triu(R(n)), y, sort=lambda x, y: [0] * n, output="complex")[3][n-1] == 3e-310
        # a column of B in the subnormal range, where a norm has few digits, with and without the diagonal in it
        for e in (-1074, -1060, -1030):
            for column in {0, n // 2, n - 1}:
                y = R(n)
                y[:, column] = shift(np.round(3 * unit(y[:, column])) + (y[:, column] == 0), e)
                check("subnormal column", R(n), y, lead=False)
                y[:, column] = shift(np.ones(n), e) * (1 + 1j if kind == "c" else 1)
                check("subnormal column", R(n), y, lead=False)
        # isolated eigenvalues that different exchanges of rows and columns bring to the diagonal
        rows, columns = rng.permutation(n), rng.permutation(n)
        check("permuted triangular", np.triu(R(n))[rows][:, columns], np.triu(R(n))[rows][:, columns])
        check("integer", rng.randint(-9, 10, (n, n)), rng.randint(-9, 10, (n, n)))
        h, s = R(n), R(n)
        check("definite", h + h.conj().T, s @ s.conj().T + np.eye(n))
        for p, q in ((150, 150), (-150, -150), (150, -150), (-150, 150), (290, 0), (0, -290), (300, 300), (-300, -300)):
            check("scaled", R(n) * 10. ** p, R(n) * 10. ** q)
        g = np.logspace(0, -20, n)
        check("graded", R(n) * g[:, None], R(n) * g, lead=False)
        check("graded", np.triu(R(n)) * np.logspace(-150, 150, n), np.triu(R(n)) * np.logspace(150, -150, n), lead=False)
        check("zero a", np.zeros((n, n)), R(n), lead=False)
if "count" in sys.argv[1:]:
    # (what follows asserts single points, some of which SciPy misses)
    for family in sorted(counts):
        print(family, counts[family], *failures.get(family, []))
    sys.exit()
# A complex pair that rounding made of a double eigenvalue 1 can become two real eigenvalues while it moves up. Both
# must arrive.
splits = 0
for trial in range(60):
    n = 5
    a, b = np.triu(rng.randint(-9, 10, (n, n))) + 0., np.triu(rng.randint(-3, 4, (n, n)), 1) + 0.
    b = b + np.diag(rng.randint(1, 4, n))
    a[3:, 3:] = [[1, 1], [0, 1]]
    b[3:, 3:] = np.eye(2)
    if (np.diag(a) == np.diag(b))[:3].any():
        continue
    q, z = unitary(n, "f"), unitary(n, "f")
    before = []

    def pairs(x, y):
        before.append(int((x.imag != 0).sum()))
        return x.imag != 0
    aa, bb, alpha, beta, q, z = ordqz(q @ a @ z, q @ b @ z, sort=pairs)
    check_form(aa, bb)
    if before[0] == 2 and not alpha.imag.any():
        splits += 1
        assert abs(alpha[:2] / beta[:2] - 1).max() < 1e-4, "half of a split pair was left behind"
assert splits, "no pair split"
# Boundaries: |w| = 1 is neither inside nor outside, and a zero real part on neither side.
for sort in ("iuc", "ouc"):
    assert ordqz(np.diag([1., -1., .5, 2.]), np.eye(4), sort=sort)[2].real.tolist()[0] == {"iuc": .5, "ouc": 2.}[sort]
for sort, first in (("lhp", -1.), ("rhp", 1.)):
    for output in ("real", "complex"):
        assert ordqz(np.diag([0., first, -first]), np.eye(3), sort=sort, output=output)[2][0] == first
# The same where alpha / beta under- or overflows, or |alpha| does: signs and sizes still decide. (SciPy's quotient is
# 0 or infinite there, and it selects none or the wrong ones.)
for dtype, scales in ((np.float64, ((-150, 150), (-163, 163), (-200, 200), (-300, 300), (-300, 30), (0, 308), (200, -200),
                                    (300, -300), (-308, -308), (300, 300))),
                      (np.float32, ((-20, 20), (-23, 23), (-25, 25), (-30, 20), (20, -20), (25, -25), (-37, -37)))):
    for p, q in scales:
        for output in ("real", "complex"):
            for sign, sort in ((1, "lhp"), (-1, "rhp")):
                a = (sign * np.array([[1., 2.], [0., -3.]]) * 10. ** p).astype(dtype)
                b = (np.eye(2) * 10. ** q).astype(dtype)
                aa, bb, alpha, beta, _, _ = ordqz(a, b, sort=sort, output=output)
                assert (alpha.real * sign < 0).tolist() == [True, False], (dtype, p, q, sort)
                assert abs(float(alpha[0].real) / 10. ** p * sign + 3) < 1e-5
                # and a complex pair after a real eigenvalue
                a = (sign * np.array([[1., 2., 1.], [0., -1., 2.], [0., -2., -1.]]) * 10. ** p).astype(dtype)
                alpha = ordqz(a, (np.eye(3) * 10. ** q).astype(dtype), sort=sort, output=output)[2]
                assert (alpha.real * sign < 0).tolist() == [True, True, False], (dtype, p, q, sort)
                if output == "complex":
                    alpha = ordqz(a * np.complex64(1j), (np.eye(3) * 10. ** q).astype(dtype), sort=sort)[2]
                    want = sorted((alpha.real * sign < 0).tolist(), reverse=True)
                    assert (alpha.real * sign < 0).tolist() == want and True in want and False in want
            for sort, inside in (("iuc", p < q), ("ouc", p > q)):
                if p == q or p == 0 and q == 308:
                    continue
                b = (np.diag([10. ** p / 1000, 10. ** q])).astype(dtype)
                a = (np.eye(2) * 10. ** p).astype(dtype)
                if not b[0, 0] or not np.isfinite(b).all():
                    continue
                # eigenvalues 1000 and 10 ** (p - q)
                alpha, beta = ordqz(a, b, sort=sort, output=output)[2:4]
                assert (np.asarray(beta[0]).real == b[1, 1]) == inside or sort == "ouc", (dtype, p, q, sort)
# the modulus of alpha itself: subnormal parts, and parts near the largest number, one pair each
if _nplinalg is not None:
    from scipy.linalg import _pencil_selector
    tiny, big, inf = 5e-324, 1.5e308, np.inf
    for w, d, answers in ((tiny * (1 + 1j), tiny, "rhp ouc"), (tiny * (2 + 2j), 3 * tiny, "rhp iuc"), (big * (1 + 1j), big, "rhp ouc"),
                          (big * (.5 + .5j), big, "rhp iuc"), (1j * tiny, big, "iuc"), (-big, tiny, "lhp ouc"),
                          (-tiny, big, "lhp iuc"), (tiny, big, "rhp iuc"), (0, tiny, "iuc"), (-0., 1, "iuc"), (3 + 4j, 5, "rhp"),
                          (0, 0, ""), (-1, 0, "ouc"), (1 + 1j, 0, "ouc"), (1j, 0, "ouc"),
                          (np.nan, 1, ""), (np.nan, 0, "ouc")):
        got = [k for k in ("lhp", "rhp", "iuc", "ouc")
               if _pencil_selector(k)(np.array([w], dtype=complex), np.array([d], dtype=float))[0]]
        assert " ".join(got) == answers, (w, d, got)
# Repeated eigenvalues 0, infinity and 0/0 to rounding, strongly coupled: an exchange within rounding may not exist, and
# is then refused. One that is accepted is right.
refused = accepted = 0
for trial in range(300):
    n = (6, 8, 10, 12)[trial % 4]
    q, z = unitary(n, "f"), unitary(n, "f")
    a, b = q @ np.triu(rng.randint(-3, 4, (n, n))) @ z, q @ np.triu(rng.randint(0, 2, (n, n))) @ z
    for sort in (lambda x, y: np.arange(n) % 3 == 1, lambda x, y: np.arange(n) % 3 == 2, "rhp"):
        try:
            aa, bb, alpha, beta, q, z = ordqz(a, b, sort=sort)
        except ValueError as e:
            assert str(e).startswith("Reordering of (A, B) failed")
            refused += 1
        else:
            assert max(error(a, aa, q, z), error(b, bb, q, z)) < LIMIT * n * U, "a wrong exchange"
            accepted += 1
assert refused and accepted, (refused, accepted)
# Subnormal pencils: many exchanges cost no more than one rounding of the result.
n = 24
for output in ("real", "complex"):
    a, b = shift(random(n, "f"), -1045), shift(random(n, "f"), -1045)
    aa, bb, alpha, beta, q, z = ordqz(a, b, sort=lambda x, y: np.arange(n) >= n // 2, output=output)
    for x, y in ((a, aa), (b, bb)):
        assert norm(q @ shift(y, 1000) @ z.conj().T - shift(x, 1000)) < n * 2. ** -74, "digits lost to the exchanges"
    # (NumPy's quotient overflows for such a divisor)
    for sort in ("lhp", "rhp", "iuc", "ouc"):
        alpha, beta = ordqz(a, b, sort=sort, output=output)[2:4]
        w = np.array([complex(x) * 2. ** 200 / (float(y.real) * 2. ** 200) for x, y in zip(alpha, beta)])
        side = {"lhp": w.real < 0, "rhp": w.real > 0, "iuc": abs(w) < 1, "ouc": abs(w) > 1}[sort]
        assert side.any() and not side[int(side.sum()):].any(), sort + " of subnormal pairs"
small = ordqz(np.diag([1., 3.]).astype(np.float32) * 2.**-140, np.diag([2., 2.]).astype(np.float32) * 2.**-140, sort="ouc")
assert small[2].dtype == np.complex64 and small[2][0].real > small[3][0]
# alpha and beta of a complex pair fit in single precision whatever the scales
for p, q in ((0, 0), (-23, 23), (-35, 35), (35, -35), (-37, -37), (37, 37), (-40, 0), (0, -40), (-30, 20), (37, -37)):
    a = (np.array([[1., 2.], [-3., 1.]]) * 10. ** p).astype(np.float32)
    b = (np.eye(2) * 10. ** q).astype(np.float32)
    alpha, beta = ordqz(a, b, sort="rhp")[2:4]
    want = float(a[0, 0]) / float(b[0, 0])
    assert alpha.dtype == np.complex64 and beta.dtype == np.float32
    assert abs(complex(alpha[0]) / float(beta[0]) / want - (1 + 6 ** .5 * 1j)) < 1e-4, (p, q, alpha, beta)
# A 2 x 2 block whose entries of B are more than 2 ** 511 apart, with nothing selected
for x, y in () if _nplinalg is None else ((1.85, 4.7e180), (4.7e180, 1.85), (3e-300, 7.), (1e-200, 1e200), (1e-320, 2e307)):
    a, b = np.array([[x, 2 * x], [-3 * y, y]]), np.diag([x, y])
    if x < 1e-100 and y > 1e100:
        # the off-diagonal entries only matter by their product
        a[0, 1], a[1, 0] = 2. * x * y, -3.
    aa, bb, alpha, beta, _, _, _ = _nplinalg.scipy_ordqz(a, b, np.eye(2), np.eye(2), np.zeros(2))
    check_pairs(aa, bb, alpha, beta)
    assert abs(alpha[0] / beta[0] - (1 + 6 ** .5 * 1j)) < 1e-14
# The same with a diagonal entry of A that must not set the scale of the balanced block: one 2 ** 1100 below the others,
# and a zero among tiny ones, whose digits a wrong scale loses. The eigenvalues are c + c i and c - c i in exact arithmetic.
c = 129 / 128
for c, a, b in () if _nplinalg is None else (
        (1., [[2., -2. ** 275], [2. ** 276, 2. ** -550]], [1., 2. ** 550]),
        (c, [[0., -c * 2. ** -1059], [c * 2. ** -1060, c * 2. ** -1049]], [2. ** -1070, 2. ** -1050])):
    (p, q), (r, t) = [[Fraction(v) for v in line] for line in a]
    x, y, c = map(Fraction, (*b, c))
    # det(A - w B) / det(B) = w ** 2 - 2 c w + 2 c ** 2, but for a 2 ** -1100 in the first block, far below rounding
    assert max(abs(p / x + t / y - 2 * c), abs((p * t - q * r) / (x * y) - 2 * c * c)) <= Fraction(1, 2 ** 1000)
    aa, bb, alpha, beta, _, _, _ = _nplinalg.scipy_ordqz(np.array(a), np.diag(b), np.eye(2), np.eye(2), np.zeros(2))
    assert np.isfinite(alpha).all() and np.isfinite(beta).all() and (beta > 0).all(), (alpha, beta)
    for k, sign in ((0, 1), (1, -1)):
        w = [Fraction(float(v)) / Fraction(float(beta[k])) for v in (alpha[k].real, alpha[k].imag)]
        assert max(abs(w[0] - c), abs(w[1] - sign * c)) <= Fraction(1, 2 ** 48), (alpha, beta)
# The entries of eigenvalues that permutations isolate, exactly, whatever the scale of the others. The rest is one active
# window, or nothing. (SciPy scales the matrix first and loses small ones.)
sizes = np.array([5e-324, 1e-320, 1e-309, 1e-290, 1e-160, 1., 1e160, 1e290, 1e307])


def near(x, y):
    # to a few roundings, of subnormal numbers too; the products inside overflow for none of these
    return abs(x.real - y.real) <= 1e-14 * abs(y) + 1e-323 and abs(x.imag - y.imag) <= 1e-14 * abs(y) + 1e-323


for trial in range(160):
    n = rng.randint(2, 6)
    k = n if trial % 2 else rng.randint(1, max(n - 1, 2))
    ab = []
    for m in range(2):
        x = np.triu(rng.randint(-9, 10, (n, n)) * sizes[rng.randint(0, 9, (n, n))])
        x[k:, k:] = rng.standard_normal((n - k, n - k)) * sizes[rng.randint(3, 8)]
        x[np.arange(k), np.arange(k)] = rng.randint(1, 9, k) * sizes[rng.randint(0, 9, k)]
        ab.append(x)
    a, b = ab
    if trial % 4 > 1:
        # (an active window's phases don't reach these)
        a = a * (1 + 0j)
        a[np.arange(k), np.arange(k)] *= 1j
    want = [(complex(a[i, i]), float(b[i, i])) for i in range(k)]
    rows, columns = rng.permutation(n), rng.permutation(n)
    a, b = a[rows][:, columns], b[rows][:, columns]
    for output in ("real", "complex"):
        aa, bb, alpha, beta, q, z = ordqz(a, b, sort=lambda x, y: [0] * n, output=output)
        assert max(error(a, aa, q, z), error(b, bb, q, z)) < LIMIT * n * U
        check_form(aa, bb)
        check_pairs(aa, bb, alpha, beta)
        got = [(complex(x), float(y.real)) for x, y in zip(alpha, beta)]
        assert all(got.count(w) >= want.count(w) for w in want), (want, got)
# A window of order one with a complex entry of B: phases only
for x, y, r in ((1., 3e-320 + 4e-320j, 5e-320), (1e160j, 3e307 + 4e307j, 5e307), (1e-309, -3e160 - 4e160j, 5e160)):
    for c in (0., 1.):
        a, b = np.array([[x, c], [0, 1e160]]), np.array([[y, c], [0, 1e-309]])
        aa, bb, q, z = qz(a, b)
        assert max(error(a, aa, q, z), error(b, bb, q, z)) < LIMIT * U and norm(q @ q.conj().T - np.eye(2)) < 1e-15
        assert near(complex(bb[0, 0]), r) and complex(bb[1, 1]) == 1e-309 and near(abs(complex(aa[0, 0])) + 0j, abs(x))
# Diagonal pencils: the exchange is a permutation, and the selected pairs lead in their old order. (Where both entries of
# one are far below the others, SciPy's rotations vanish: it leaves the pair in place or makes it (0, 0).)
for trial in range(300):
    n = rng.randint(2, 6)
    a, b = (np.diag(rng.randint(1, 9, n) * sizes[rng.randint(0, 9, n)] * rng.choice([-1, 1], n)) for _ in range(2))
    if trial % 2:
        a = a * np.array([1, 1j, -1, -1j])[rng.randint(0, 4, n)]
    chosen, seen = rng.randint(0, 2, n), []
    for output in ("real", "complex"):
        alpha, beta = ordqz(a, b, output=output, sort=lambda x, y: seen.append((x.copy(), y.copy())) or chosen.tolist())[2:4]
        x, y = seen.pop()
        order = np.argsort(1 - chosen, kind="stable")
        for i, j in enumerate(order):
            assert near(complex(alpha[i]), complex(x[j])) and near(complex(beta[i]), complex(y[j])), (np.diag(a), np.diag(b), chosen)
# alpha and beta of a complex pair at any scale, the ends of the range included, before and after an exchange
for p in (-323, -315, -308, -300, 0, 300, 307, 308):
    for q in (-323, -315, -308, -300, 0, 300, 307, 308):
        for w in ([[1., -1.], [1., 1.]], [[0., -1.], [1., 0.]], [[1., 1.], [-.5, 1.]], [[1.5, -1.5], [1.5, 1.5]]):
            a, b = np.array(w) * 10. ** p, np.eye(2) * 10. ** q
            c = np.zeros((2, 2))
            four = np.block([[a, c], [c, a]]), np.block([[b, c], [c, b / 2 if q > -323 else 3 * b]])
            for x, y, chosen in ((a, b, [0, 0]), (*four, [0, 0, 1, 1])):
                aa, bb, alpha, beta, _, _ = ordqz(x, y, sort=lambda s, t: chosen)
                assert np.isfinite(alpha).all() and np.isfinite(beta).all() and (beta > 0).all(), (p, q, w, alpha, beta)
                for k in range(len(x)):
                    # the eigenvalues of the block in AA, to rounding, with alpha and beta each to one unit of theirs
                    j = k // 2 * 2
                    (r, s), (t, u) = [[Fraction(float(v)) for v in line] for line in aa[j:j+2, j:j+2]]
                    y0, y1 = [Fraction(float(v)) for v in np.diag(bb)[j:j+2]]
                    f, g, h = (Fraction(float(v)) for v in (alpha[k].real, abs(alpha[k].imag), beta[k]))
                    last = Fraction(2) ** -1074
                    size = max(abs(r), abs(s), abs(t), abs(u)) * h + max(y0, y1) * (abs(f) + g)
                    slack = size / 10 ** 13 + 4 * last * (max(abs(r), abs(s), abs(t), abs(u)) + max(y0, y1))
                    m0, m1 = h * r - f * y0, h * u - f * y1
                    det = abs(m0 * m1 - g * g * y0 * y1 - h * h * s * t) + g * abs(m0 * y1 + m1 * y0)
                    assert det <= slack * (2 * size + slack), (p, q, w, alpha, beta)
# Rows of A so far apart that the last active ones, over the norm of A, are subnormal. Shifts computed from them so, as
# LAPACK does, stall the iteration for these seeds, which a warning (an error here) would show.
for seed, kind in ((2115, "f"), (2682, "f"), (3778, "f"), (1213, "c"), (1821, "c"), (455, "c"), (1718, "c")):
    rng = np.random.RandomState(seed)
    n = 4 + seed % 4
    a, b = rng.standard_normal((n, n)), rng.standard_normal((n, n))
    if kind == "c":
        a = a + 1j * rng.standard_normal((n, n))
    a = a * np.array([1e-300, 1., 1e300])[rng.randint(0, 3, n)][:, None]
    b = b * np.array([1e-300, 1., 1e300])[rng.randint(0, 3, n)]
    aa, bb, q, z = qz(a, b)
    assert max(error(a, aa, q, z), error(b, bb, q, z)) < LIMIT * n * U
    check_form(aa, bb)
# After a failed iteration (NaN here) AA can have a larger block, and nothing may move.
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    try:
        ordqz(np.full((3, 3), np.nan), np.eye(3), sort=lambda x, y: [1, 0, 0], check_finite=False)
    except ValueError as e:
        assert "too far from generalized Schur form" in str(e)
    else:
        raise AssertionError("reordered a matrix that is not in Schur form")
# An object array may hold either kind of number. SciPy drops the imaginary part of the matrix it is paired with.
aa, bb, q, z = qz(np.array([[1j, 2], [3, 4]]), np.array([[1, 0], [0, 2]], dtype=object))
assert aa.dtype == complex and abs(q @ aa @ z.conj().T - [[1j, 2], [3, 4]]).max() < 1e-14
for family in sorted(counts):
    print(family, counts[family])
