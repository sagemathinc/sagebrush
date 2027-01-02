"""Matrices over RealField(p) and ComplexField(p): determinant, inverse and
solve_right, correctly rounded, and the enclosures of eigenvalues and
eigenvectors that _sage_eigen prints.  The characteristic and the minimal
polynomial and the adjugate, over RDF and CDF too.

rewritten from public sources: Golub and Van Loan, Matrix Computations, 4th
ed. (elimination with partial pivoting, back substitution); Higham, Accuracy
and Stability of Numerical Algorithms, 2nd ed.; Moore, Kearfott and Cloud,
Introduction to Interval Analysis; Cohen, A Course in Computational Algebraic
Number Theory, GTM 138 (Gauss-Bareiss elimination, the characteristic
polynomial with the adjoint matrix, squarefree decomposition, complex roots);
Aberth, Iteration methods for finding all zeros of a polynomial
simultaneously, Math. Comp. 27 (1973) 339-344; Berkowitz, On computing the
determinant in small parallel time using a small number of processors,
Information Processing Letters 18 (1984) 147-150; the MPFR manual (rounding);
prose, examples and printed answers of Sage 10.10.  For larger matrices the
eigenvalues and eigenvectors are enclosed around numpy's approximate ones: see
the papers named at _Similar.

The stored entries are exact dyadic numbers.  That exact problem is solved,
and its answer rounded once.
"""
import math as _math
from fractions import Fraction as _F
from operator import mul as _mul

# Up to this size the exact elimination is tried first, not the intervals.
_SMALL = 8
# The terms that exact sums of powers of 2 may have in all, where another way is left.
_LONG = 1 << 20
# A tie or an exact 0 in an eigenvector is proved up to this precision, in bits.
_PROOF_BITS = 1 << 13
# From this size on the eigenvalues are first enclosed around numpy's.
_REFINED = 13


def _sa():
    import sage_all
    return sage_all


# ------------------------------------------------------------------ fields

class _Field:
    """RealField(p) or ComplexField(p): reads elements, builds rounded ones."""

    def __init__(self, base):
        self.base = base
        self.complex = type(base).__name__ == "ComplexField_"
        self.p = int(base.precision())
        self.rnd = "RNDN" if self.complex else getattr(base, "_rnd", "RNDN")

    def parts(self, x):
        """((m, e), (m, e)): the exact real and imaginary part, m 2^e, of x;
        None for NaN and infinity."""
        if not self.complex:
            re = _dyadic(x)
            return None if re is None else (re, (0, 0))
        re, im = _dyadic(x.real()), _dyadic(x.imag())
        return None if re is None or im is None else (re, im)

    def round(self, n, d=1, shift=0):
        """(m, e): n/d 2^shift rounded to the field's precision."""
        from _sage_real import _round_q
        return _round_q(n, d, self.p, self.rnd, shift) if n else (0, 0)

    def ball(self, m, r, e):
        """The rounded value of every number of [m - r, m + r] 2^e, or None."""
        from _sage_real import _round_int
        a = _round_int(m - r, e, self.p, self.rnd)
        return a if r == 0 or a == _round_int(m + r, e, self.p, self.rnd) else None

    def element(self, re, im=(0, 0)):
        """The element with the parts re and im, pairs that round() or ball() gave."""
        from _sage_real import ComplexNumberMP, RealField, RealNumberMP, _cc_from_mp, _cc_mp
        if not self.complex:
            if self.p == 53 and self.rnd == "RNDN":
                from _sage_lang import _rr_from_mp, _rr_mp
                return _rr_from_mp(RealNumberMP(_rr_mp(), *re))
            return RealNumberMP(self.base, *re)
        if self.p == 53:
            C = _cc_mp()
            return _cc_from_mp(ComplexNumberMP(C, RealNumberMP(C._R, *re), RealNumberMP(C._R, *im)))
        R = RealField(self.p)
        return ComplexNumberMP(self.base, RealNumberMP(R, *re), RealNumberMP(R, *im))

    def nan(self):
        if not self.complex:
            return self.base("NaN")
        R = _sa().RealField(self.p)
        return self.base(R("NaN"), R("NaN"))


class _Double(_Field):
    """RDF or CDF, the same for Python's doubles."""

    def __init__(self, base):
        self.base = base
        self.complex = type(base).__name__ == "ComplexDoubleField_"
        self.p, self.rnd = 53, "RNDN"

    def parts(self, x):
        z = complex(x)
        if not (_math.isfinite(z.real) and _math.isfinite(z.imag)):
            return None
        out = []
        for t in (z.real, z.imag):
            n, d = t.as_integer_ratio()
            out.append((n, 1 - d.bit_length()))
        return tuple(out)

    def round(self, n, d=1, shift=0):
        """n 2^shift (d is 1), rounded to a double; the least ones have fewer bits,
        and a negative number that rounds to 0 gives -0, as _round_q does."""
        if not n or n.bit_length() + shift > -1022:
            return super().round(n, d, shift)
        k = -1074 - shift
        if k <= 0:
            return n, shift
        q, half = abs(n) >> k, 1 << (k - 1)
        rest = abs(n) - (q << k)
        q += rest > half or rest == half and q & 1
        if not q:
            from _sage_real import _NEGZ_E
            return 0, _NEGZ_E if n < 0 else 0
        return -q if n < 0 else q, -1074

    def ball(self, m, r, e):
        a = self.round(m - r, 1, e)
        return a if r == 0 or a == self.round(m + r, 1, e) else None

    def element(self, re, im=(0, 0)):
        from _sage_real import _NEGZ_E

        def double(m, e):
            if not m:
                return -0.0 if e is _NEGZ_E else 0.0
            try:
                return _math.ldexp(m, e)
            except OverflowError:
                return -_math.inf if m < 0 else _math.inf
        return self.base(complex(double(*re), double(*im)) if self.complex else double(*re))


def _numeric_field(base):
    """base as a _Field or a _Double; None for another ring."""
    if is_mpfr_field(base):
        return _Field(base)
    return _Double(base) if type(base).__name__ in ("RealDoubleField_", "ComplexDoubleField_") else None


def _dyadic(x):
    """(m, e) with x = m 2^e exactly, or None for NaN and infinity."""
    if x.is_NaN() or x.is_infinity():
        return None
    # (an element of RR past the doubles holds its value as a RealNumberMP)
    x = getattr(x, "_mp", x)
    if type(x).__name__ == "RealNumberMP":
        return int(x._m), int(x._e)
    q = _F(x.exact_rational())
    return q.numerator, 1 - q.denominator.bit_length()


def is_mpfr_field(base):
    """Whether base is RealField(p) or ComplexField(p), RR and CC among them.

    EXAMPLES::

        sage: from _sage_realmat import is_mpfr_field  # sagebrush only
        sage: [is_mpfr_field(F) for F in (RR, CC, RealField(7), ComplexField(90), RDF, CDF, QQ)]  # sagebrush only
        [True, True, True, True, False, False, False]
    """
    return getattr(base, "_numeric", False) and type(base).__name__ in ("_RealField", "RealField_", "ComplexField_")


# ------------------------------------------------------------------ exact entries

def _entries(F, rows):
    """The exact parts of the entries: rows of real and of imaginary parts
    (None when all are 0); None when an entry is NaN or infinity."""
    parts = [[F.parts(x) for x in r] for r in rows]
    if any(t is None for r in parts for t in r):
        return None
    re = [[t[0] for t in r] for r in parts]
    im = [[t[1] for t in r] for r in parts]
    return re, im if any(m for r in im for m, _ in r) else None


def _admit(what, count, bits):
    """The memory guard for count integers of so many bits."""
    need = count * bits // 8
    if need < 1 << 20:
        return
    from _capacity import heap_figure
    allowed = heap_figure() // 4
    if need > allowed:
        from _memguard import memory_guard
        raise memory_guard(what, need, allowed, "one matrix")


def _finite(F, rows, what):
    t = _entries(F, rows)
    if t is None:
        raise ValueError("%s of a matrix with NaN or infinite entries is not defined" % what)
    return t


def _scaled(lists):
    """(e, lists of integers): the dyadic numbers of the lists over one power 2^e."""
    es = [e for r in lists for m, e in r if m]
    if not es:
        return 0, [[0] * len(r) for r in lists]
    low = min(es)
    _admit("The exact entries of this matrix", len(es), max(es) - low)
    return low, [[m << (e - low) if m else 0 for m, e in r] for r in lists]


def _integer_rows(re, im):
    """Each row over its own power of 2: (exponents, integers, integers or None)."""
    es, a, b = [], [], None if im is None else []
    for i, r in enumerate(re):
        e, t = _scaled([r] if im is None else [r, im[i]])
        es.append(e)
        a.append(t[0])
        if im is not None:
            b.append(t[1])
    return es, a, b


def _scaled_columns(F, re, im):
    """Scale each row as in _integer_rows, then divide column j by 2^t[j],
    the largest power leaving integer entries. Return t, the real and
    imaginary integers. Return None if the remaining exponents still
    span too many bits."""
    both = re if im is None else [r + s for r, s in zip(re, im)]
    k, t = len(re[0]), {}
    lows = [min((e for m, e in r if m), default=0) for r in both]
    for r, low in zip(both, lows):
        for j, (m, e) in enumerate(r):
            if m:
                t[j % k] = min(t.get(j % k, e - low), e - low)
    t = [t.get(j, 0) for j in range(k)]
    reduced = [[(m, e - low - t[j % k]) if m else (0, 0)
                for j, (m, e) in enumerate(r)] for r, low in zip(both, lows)]
    # Every nonzero row has minimum exponent zero. Test before shifting.
    if _is_far(F, reduced, None):
        return None
    _, out = _scaled(reduced)
    return t, [r[:k] for r in out], None if im is None else [r[k:] for r in out]


def pivots(rows, n, base):
    """The pivots among the first n columns of rows of entries of base,
    RealField(p) or ComplexField(p), taken as the exact numbers they are;
    None when one is NaN or infinity, or when their exponents span too many
    bits.

    EXAMPLES::

        sage: matrix(CC, [[0, 1, I], [0, I, -1]]).pivots(), matrix(CC, [[1, I], [I, 1]]).rank()
        ((1,), 2)
    """
    if not rows or not n:
        return ()
    F = _Field(base)
    parts = _entries(F, [r[:n] for r in rows])
    t = None if parts is None else _scaled_columns(F, *parts)
    if t is None:
        return None
    from _sage_matrix import Matrix
    _, a, b = t
    if b is None:
        return tuple(Matrix(_sa().ZZ, a, n).pivots())
    # (each complex column is two real ones, pivots both or neither)
    _admit("The exact elimination of this matrix", 4 * len(rows) * n, _bits(a, b) + 1)
    return tuple(int(j) // 2 for j in Matrix(_sa().ZZ, _real_form(a, b), 2 * n).pivots() if not int(j) % 2)


def _bits(*tables):
    return max((abs(x).bit_length() for t in tables if t is not None for r in t for x in r), default=0)


def _check_exact(k, bits):
    # (Hadamard: a minor of order k has at most about k (bits + 1) bits)
    _admit("The exact elimination of this matrix", k * k, k * (bits + 1))


def _real_form(a, b):
    """The real matrix of a + b I, each entry x + y I a block [x, -y; y, x]."""
    out = []
    for r, s in zip(a, b):
        out.append([t for x, y in zip(r, s) for t in (x, -y)])
        out.append([t for x, y in zip(r, s) for t in (y, x)])
    return out


def _gaussian_det(a, b):
    """The determinant of a + b I over Z[I], by Bareiss's fraction-free elimination."""
    n = len(a)
    a, b = [list(r) for r in a], [list(r) for r in b]
    sign, pr, pi = 1, 1, 0
    for c in range(n - 1):
        k = next((i for i in range(c, n) if a[i][c] or b[i][c]), None)
        if k is None:
            return 0, 0
        if k != c:
            a[c], a[k], b[c], b[k], sign = a[k], a[c], b[k], b[c], -sign
        ur, ui, xr, xi = a[c], b[c], a[c][c], b[c][c]
        size = pr * pr + pi * pi
        for i in range(c + 1, n):
            vr, vi, yr, yi = a[i], b[i], a[i][c], b[i][c]
            for j in range(c + 1, n):
                s = vr[j] * xr - vi[j] * xi - yr * ur[j] + yi * ui[j]
                t = vr[j] * xi + vi[j] * xr - yr * ui[j] - yi * ur[j]
                vr[j], vi[j] = (s * pr + t * pi) // size, (t * pr - s * pi) // size
        pr, pi = xr, xi
    return sign * a[-1][-1], sign * b[-1][-1]


# ------------------------------------------------------------------ interval elimination
#
# A row holds centres, integers over 2^w, and one radius that bounds the
# error of each of its entries (in modulus, for complex ones).

def _fixed_rows(a, b, n, w):
    """The rows divided by powers 2^k so that their first n entries are at
    most 1: (rows, imaginary rows or None, radii, [k])."""
    A, B, rad, ks = [], None if b is None else [], [], []
    for i, r in enumerate(a):
        k = max(_bits([r[:n]], None if b is None else [b[i][:n]]), 1)
        s = w - k
        cut = (lambda x: x << s) if s >= 0 else (lambda x: x >> -s)
        A.append([cut(x) for x in r])
        if b is not None:
            B.append([cut(x) for x in b[i]])
        rad.append(0 if s >= 0 else 2)
        ks.append(k)
    return A, B, rad, ks


def _size(x, y):
    """A lower bound of |x + y I|, less than 1 below it."""
    return abs(x) if not y else _math.isqrt(x * x + y * y)


def _largest(r, s):
    """An upper bound of the moduli of a row's entries."""
    m = max(map(abs, r), default=0)
    return m if s is None else m + max(map(abs, s), default=0)


def _quotient(x, y, p, q, w):
    """(x + y I)/(p + q I), each part rounded down."""
    if not y and not q:
        return (x << w) // p, 0
    d = p * p + q * q
    return ((x * p + y * q) << w) // d, ((y * p - x * q) << w) // d


def _less_multiple(r, s, x, y, u, v, w):
    """The row r + s I less x + y I times the row u + v I."""
    if s is None:
        return [a - (x * b >> w) for a, b in zip(r, u)], None
    return ([a - ((x * c - y * d) >> w) for a, c, d in zip(r, u, v)],
            [b - ((x * d + y * c) >> w) for b, c, d in zip(s, u, v)])


def _eliminate(A, B, rad, n, w):
    """Partial pivoting on the first n columns, in place: the sign of the row
    exchanges, or None when no pivot is certainly nonzero."""
    im = B is not None
    sign = 1
    for c in range(n):
        sizes = [_size(A[i][c], B[i][c] if im else 0) - rad[i] for i in range(c, n)]
        low = max(sizes)
        if low <= 0:
            return None
        k = c + sizes.index(low)
        if k != c:
            A[c], A[k], rad[c], rad[k], sign = A[k], A[c], rad[k], rad[c], -sign
            if im:
                B[c], B[k] = B[k], B[c]
        p, q, rp = A[c][c], B[c][c] if im else 0, rad[c]
        u, v = A[c][c + 1:], B[c][c + 1:] if im else None
        top = _largest(u, v)
        for i in range(c + 1, n):
            x, y = A[i][c], B[i][c] if im else 0
            if not x and not y and not rad[i]:
                continue
            x, y = _quotient(x, y, p, q, w)
            size = abs(x) + abs(y) + 2
            # |a*/p* - a/p| <= (rad a + |a/p| rad p)/|p*|
            err = ((rad[i] + (size * rp >> w) + 1) << w) // low + 3
            r, s = _less_multiple(A[i][c + 1:], B[i][c + 1:] if im else None, x, y, u, v, w)
            A[i][c + 1:] = r
            if im:
                B[i][c + 1:] = s
            rad[i] += (size * rp >> w) + (top * err >> w) + (err * rp >> w) + 5
    return sign


def _back(A, B, rad, n, w):
    """The solution rows (centres, imaginary centres, radii) of an eliminated system."""
    im = B is not None
    X, Y, rx = [None] * n, [None] * n, [0] * n
    for i in reversed(range(n)):
        r, s, err = A[i][n:], B[i][n:] if im else None, rad[i]
        for j in range(i + 1, n):
            x, y = A[i][j], B[i][j] if im else 0
            if not x and not y and not rad[i]:
                continue
            r, s = _less_multiple(r, s, x, y, X[j], Y[j], w)
            err += ((abs(x) + abs(y)) * rx[j] >> w) + (rad[i] * (_largest(X[j], Y[j]) + rx[j]) >> w) + 5
        p, q = A[i][i], B[i][i] if im else 0
        t = [_quotient(x, y, p, q, w) for x, y in zip(r, s if im else [0] * len(r))]
        X[i], Y[i] = [x for x, _ in t], [y for _, y in t] if im else None
        rx[i] = ((err + (_largest(X[i], Y[i]) * rad[i] >> w) + 1) << w) // (_size(p, q) - rad[i]) + 3
    return X, Y, rx


def _precisions(F, n, bits):
    """The working precisions, up to four doublings, while the intervals are
    cheaper than exact integers."""
    w = F.p + 32 + 10 * n
    for _ in range(5):
        if n > _SMALL and w > 2 * n * (bits + 1):
            return
        yield w
        w *= 2


def _interval_solution(F, a, b, n):
    """The solution of the square system with augmented rows a + b I, rounded:
    rows of pairs of parts, or None when it isn't decided."""
    size = _bits([r[:n] for r in a], None if b is None else [r[:n] for r in b])
    for w in _precisions(F, n, size):
        A, B, rad, _ = _fixed_rows(a, b, n, w)
        if _eliminate(A, B, rad, n, w) is None:
            continue
        X, Y, rx = _back(A, B, rad, n, w)
        out = []
        for r, s, e in zip(X, Y, rx):
            row = [(F.ball(x, e, -w), (0, 0) if s is None else F.ball(s[j], e, -w)) for j, x in enumerate(r)]
            if any(x is None or y is None for x, y in row):
                break
            out.append(row)
        else:
            return out
    return None


def _checked(A, C, p, check):
    """Solve the first independent rows over QQ. With check, require
    each residual to be at most 2^(-floor(p/2)) of the size of its terms.
    If those rows are independent only by rounding, try least squares
    on all rows, then on rows scaled relative to their right sides."""
    X = A.solve_right(C, check=False)
    if not check or _satisfied(A, X, C, p):
        return X._rows
    T = A.transpose()
    X = (T * A).solve_right(T * C, check=False)
    if _satisfied(A, X, C, p):
        return X._rows
    # Equilibrate the right sides, so large rows cannot drown out
    # smaller equations. Use a common multiple of the dyadic weights.
    sizes = [_bits([c]) or _bits([a]) for a, c in zip(A._rows, C._rows)]
    top = max(sizes)
    T = type(A)(_sa().QQ, [[x << (2 * (top - e)) for x, e in zip(r, sizes)]
                           for r in T._rows], A.nrows())
    X = (T * A).solve_right(T * C, check=False)
    if not _satisfied(A, X, C, p):
        raise ValueError("matrix equation has no solutions")
    return X._rows


def _satisfied(A, X, C, p):
    Y = A * X
    if Y == C:
        return True
    size = lambda M: type(M)(_sa().QQ, [[abs(x) for x in r] for r in M._rows], M.ncols())
    Z = size(A) * size(X)
    return all(abs(y - c) * (1 << p // 2) <= z + abs(c)
               for u, v, w in zip(Y._rows, C._rows, Z._rows) for y, c, z in zip(u, v, w))


def _exact_solution(F, a, b, c, d, k, t, check):
    """The basic solution of (a + b I) x = c + d I, k columns, rounded.  Its
    pivots are the first independent columns.  The columns of a, b and then
    those of c, d have been divided by 2^t[j]: that keeps the pivots and
    every term a_ij x_j, and x_ij is 2^(t[n + j] - t[i]) times the solution."""
    from _sage_matrix import Matrix
    QQ, m, n = _sa().QQ, len(a), len(a[0])
    _check_exact(min(m, n), _bits(a, b, c, d))
    if b is None and d is None:
        X = _checked(Matrix(QQ, a, n), Matrix(QQ, c, k), F.p, check)
        return [[(_fraction(F, x, t[n + j] - t[i]), (0, 0)) for j, x in enumerate(r)] for i, r in enumerate(X)]
    zero = [[0] * n for _ in a]
    rhs = []
    for r, s in zip(c, d or [[0] * k for _ in c]):
        rhs += [r, s]
    X = _checked(Matrix(QQ, _real_form(a, b or zero), 2 * n), Matrix(QQ, rhs, k), F.p, check)
    return [[(_fraction(F, x, t[n + j] - t[i]), _fraction(F, y, t[n + j] - t[i])) for j, (x, y) in enumerate(zip(X[2 * i], X[2 * i + 1]))] for i in range(n)]


def _fraction(F, x, shift=0):
    return F.round(int(x.numerator), int(x.denominator), shift) if type(x) is _F else _rational(F, x, shift)


def _rational(F, x, shift):
    q = _F(x)
    return F.round(q.numerator, q.denominator, shift)


# ------------------------------------------------------------------ entries of very different size
#
# When the powers of 2 in a row lie far apart, integers over one power would be
# long and mostly zeros.  Then the elimination runs in floating point with
# error bounds, whose exponents are integers of any size, and what this doesn't
# decide (a tie, an exact 0, a singular matrix) is decided by determinants in
# sums of separated terms m 2^e, which are exact.

class _Undecided(ArithmeticError):
    pass


class _Float:
    """A real number between (m - r) 2^e and (m + r) 2^e, m of about w bits."""

    def __init__(self, m, e, r, w):
        k = max(abs(m), r).bit_length() - w
        if k > 0:
            m, e, r = m >> k, e + k, (r >> k) + 2 if r or m & ((1 << k) - 1) else 0
        self.m, self.e, self.r, self.w = m, e, r, w

    def __bool__(self):
        return bool(self.m or self.r)

    def __add__(self, o, sign=1):
        if not o:
            return self
        if not self:
            return o if sign > 0 else -o
        d = self.e - o.e
        if d >= 0:
            x, y, k = self, o, 1
        else:
            x, y, k, d = o, self, sign, -d
            sign = 1
        # x k + y sign, x with the higher power
        size = abs(y.m) + y.r
        if d > size.bit_length() + 2 * self.w:
            # (y is below 2^-w units of x's last place)
            s = x.w - abs(x.m).bit_length() + 2
            return _Float(k * x.m << s, x.e - s, (x.r << s) + 1, x.w)
        return _Float((k * x.m << d) + sign * y.m, y.e, (x.r << d) + y.r, x.w)

    def __sub__(self, o):
        return self.__add__(o, -1)

    def __neg__(self):
        return _Float(-self.m, self.e, self.r, self.w)

    def __mul__(self, o):
        return _Float(self.m * o.m, self.e + o.e, abs(self.m) * o.r + self.r * abs(o.m) + self.r * o.r, self.w)

    def __truediv__(self, o):
        low = abs(o.m) - o.r
        if low <= 0:
            raise _Undecided
        if not self:
            return self
        s = max(0, self.w + 2 + o.m.bit_length() - self.m.bit_length())
        # |a/b - m/n| <= (r + |m/n| rad b)/|b|
        q = (self.m << s) // o.m
        return _Float(q, self.e - o.e - s, ((self.r << s) + (abs(q) + 1) * o.r) // low + 2, self.w)

    def top(self):
        """The power of 2 next above the least absolute value, None when 0 is possible."""
        low = abs(self.m) - self.r
        return low.bit_length() + self.e if low > 0 else None

    def __abs__(self):
        return -self if self.m < 0 else self

    def sign(self):
        if not self:
            return 0
        if abs(self.m) <= self.r:
            raise _Undecided
        return 1 if self.m > 0 else -1

    def rounded(self, F, shift=0):
        return (0, 0) if not self else F.ball(self.m, self.r, self.e + shift)


class _Terms:
    """An exact sum of terms m 2^e, the highest first, each at least 2^64
    times what follows it: the first one has the sign of the sum."""

    def __init__(self, terms):
        out = []
        for m, e in sorted((t for t in terms if t[0]), key=lambda t: -t[1]):
            while out and out[-1][1] - e - m.bit_length() < 64:
                k, f = out.pop()
                m += k << (f - e)
                if not m:
                    break
            if m:
                out.append((m, e))
        self.terms = out

    def __bool__(self):
        return bool(self.terms)

    def __add__(self, o):
        return type(self)(self.terms + o.terms)

    def __sub__(self, o):
        return type(self)(self.terms + [(-m, e) for m, e in o.terms])

    def __neg__(self):
        return type(self)([(-m, e) for m, e in self.terms])

    def __mul__(self, o):
        return type(self)([(m * n, e + f) for m, e in self.terms for n, f in o.terms])

    def __abs__(self):
        return -self if self.sign() < 0 else self

    def sign(self):
        return 0 if not self.terms else 1 if self.terms[0][0] > 0 else -1

    def float(self, w):
        s = _Float(0, 0, 0, w)
        for m, e in self.terms:
            s = s + _Float(m, e, 0, w)
        return s


class _TooLong(ArithmeticError):
    """Sums of separated terms have grown so long that they are no way."""


def _counted(limit):
    """_Terms that raise _TooLong when the sums formed have had limit terms in all."""
    class Counted(_Terms):
        left = limit

        def __init__(self, terms):
            terms = list(terms)
            Counted.left -= len(terms) + 1
            if Counted.left < 0:
                raise _TooLong
            super().__init__(terms)

    return Counted


class _Pair:
    """x + y I with parts of either kind."""

    def __init__(self, x, y):
        self.x, self.y = x, y

    def __bool__(self):
        return bool(self.x) or bool(self.y)

    def __add__(self, o):
        return _Pair(self.x + o.x, self.y + o.y)

    def __sub__(self, o):
        return _Pair(self.x - o.x, self.y - o.y)

    def __neg__(self):
        return _Pair(-self.x, -self.y)

    def __mul__(self, o):
        return _Pair(self.x * o.x - self.y * o.y, self.x * o.y + self.y * o.x)

    def __truediv__(self, o):
        d = o.x * o.x + o.y * o.y
        t = self * _Pair(o.x, -o.y)
        return _Pair(t.x / d, t.y / d)

    def top(self):
        return max((t for t in (self.x.top(), self.y.top()) if t is not None), default=None)

    def float(self, w):
        return _Pair(self.x.float(w), self.y.float(w))


def _edge(F, c, r, e):
    """(m, k): m 2^k is the only number of [c - r, c + r] 2^e, a small
    interval without 0, where the rounding of F changes."""
    ends = F.ball(c - r, 0, e), F.ball(c + r, 0, e)
    if not ends[0][0] or not ends[1][0]:
        # Nearest at half the smallest magnitude. Zero has no scale to align.
        m, k = ends[0] if ends[0][0] else ends[1]
        return m, k - 1
    (m, k), (o, l) = sorted(ends, key=lambda t: (t[0] > 0, t[1] if t[0] > 0 else -t[1], t[0]))
    low = min(k, l)
    m, o = m << (k - low), o << (l - low)
    if F.rnd == "RNDN":
        return m + o, low - 1
    # (rounded down the upper one is that number, rounded up the lower one)
    up = {"RNDU": True, "RNDD": False, "RNDZ": c < 0, "RNDA": c > 0}[F.rnd]
    return (m if up else o), low


def _quotient_rounded(F, n, d, shift=0):
    """n/d 2^shift for exact sums, d not 0, rounded."""
    if not n:
        return 0, 0
    for w in (F.p + 64, 4 * F.p + 256):
        q = n.float(w) / d.float(w)
        t = q.rounded(F, shift)
        if t is not None:
            return t
    m, e = _edge(F, q.m, q.r, q.e + shift)
    side = (n - _Terms([(m, e - shift)]) * d).sign() * d.sign()
    return F.ball(4 * m + side, 0, e - 2)


def _berkowitz(rows):
    """Division-free determinant with polynomially many ring operations."""
    # For [a R; C M], convolve the coefficients of det(t - M) with
    # 1, -a, -RC, -RMC, ... and keep terms through the constant term.
    # Neither list stores its leading 1.
    coeff = _berkowitz_all(rows)
    return -coeff[-1] if len(rows) % 2 else coeff[-1]


def _berkowitz_all(rows):
    """The coefficients of the characteristic polynomial after the leading 1."""
    n, coeff = len(rows), []
    zero = rows[0][0] - rows[0][0]
    entries = [[(j, x) for j, x in enumerate(r) if x] for r in rows]
    for i in reversed(range(n)):
        border = [-rows[i][i]]
        col = {k: rows[k][i] for k in range(i + 1, n) if rows[k][i]}

        def dot(k):
            return sum((x * col[j] for j, x in entries[k] if j in col), zero)

        for j in range(i + 1, n):
            border.append(-dot(i) if col else zero)
            if col and j + 1 < n:
                new = ((k, dot(k)) for k in range(i + 1, n))
                col = {k: x for k, x in new if x}
        old = [(h, x) for h, x in enumerate(border) if x]
        for k in range(1, len(border)):
            border[k] = border[k] + sum((x * coeff[k - 1 - h] for h, x in old if h < k), zero)
        coeff = [x + y for x, y in zip(border, coeff)] + [border[-1]]
    return coeff


def _expansion(rows):
    """Laplace expansion over sets of columns. Switch to Berkowitz when
    the table outgrows the matrix. None also represents a zero determinant."""
    table = {0: None}
    for r in rows:
        if len(table) > len(rows) ** 2:
            return _berkowitz(rows)
        new = {}
        for used, v in table.items():
            for j, x in enumerate(r):
                if x and not used >> j & 1:
                    t = x if v is None else v * x
                    if (used >> j).bit_count() & 1:
                        t = -t
                    key = used | 1 << j
                    new[key] = new[key] + t if key in new else t
        table = {k: v for k, v in new.items() if v}
    return table.get((1 << len(rows)) - 1)


class _Far:
    """A matrix with columns to its right, given by the parts of the
    entries, some rows of which have very different powers of 2."""

    def __init__(self, F, re, im, terms=_Terms):
        self.F, self.n, self.complex, self.terms = F, len(re), im is not None, terms
        real = [[terms([t]) for t in r] for r in re]
        self.rows = real if im is None else [[_Pair(x, terms([t])) for x, t in zip(r, s)] for r, s in zip(real, im)]

    def _eliminate(self, w):
        """(rows, product of the pivots with sign) by partial pivoting."""
        n, A, det = self.n, [[x.float(w) for x in r] for r in self.rows], None
        for c in range(n):
            tops = [(A[i][c].top(), -i) for i in range(c, n)]
            best = max((t for t in tops if t[0] is not None), default=None)
            if best is None:
                raise _Undecided
            k = -best[1]
            A[c], A[k] = A[k], A[c]
            p = A[c][c]
            det = p if det is None else det * p
            if k != c:
                det = -det
            for i in range(c + 1, n):
                if A[i][c]:
                    q = A[i][c] / p
                    A[i] = A[i][:c + 1] + [x - q * y if y else x for x, y in zip(A[i][c + 1:], A[c][c + 1:])]
        return A, det

    def _precisions(self):
        w = self.F.p + 64 + 2 * self.n
        return w, 4 * w, 16 * w

    def _parts(self, x, shift=0):
        """The rounded parts of a floating point number, None where undecided."""
        if self.complex:
            return x.x.rounded(self.F, shift), x.y.rounded(self.F, shift)
        return x.rounded(self.F, shift), (0, 0)

    def _exact_parts(self, x, d):
        """The rounded parts of x/d for exact numbers."""
        F = self.F
        if not x:
            return (0, 0), (0, 0)
        if self.complex:
            size, t = d.x * d.x + d.y * d.y, x * _Pair(d.x, -d.y)
            return _quotient_rounded(F, t.x, size), _quotient_rounded(F, t.y, size)
        return _quotient_rounded(F, x, d), (0, 0)

    def _one(self):
        return self._whole(1)

    def _whole(self, k):
        k = self.terms([(k, 0)])
        return _Pair(k, self.terms([])) if self.complex else k

    def determinant(self):
        """The rounded parts of the determinant."""
        for w in self._precisions():
            try:
                t = self._parts(self._eliminate(w)[1])
            except _Undecided:
                continue
            if None not in t:
                return t
        return self._exact_parts(_expansion(self.rows), self._one())

    def basic(self, n, check):
        """First independent columns and rows, with zero free variables.
        A bordered minor is the next pivot times the current determinant."""
        rows, cols, d = [], [], self._one()
        unused = list(range(len(self.rows)))
        for j in range(n):
            if not unused:
                break
            js = cols + [j]
            for i in unused:
                t = _expansion([[self.rows[u][v] for v in js] for u in rows + [i]])
                if t:
                    rows.append(i)
                    cols.append(j)
                    unused.remove(i)
                    d = t
                    break
        basis = [self.rows[i] for i in rows]
        out = self._candidate(n, cols, [(basis, d, None)], unused if check else ())
        if out is not None:
            return out
        if cols:
            for relative in (False, True):
                systems = self._normal(n, cols, relative)
                out = self._candidate(n, cols, systems, range(self.n))
                if out is not None:
                    return out
        raise ValueError("matrix equation has no solutions")

    def _normal(self, n, cols, relative):
        """Cauchy-Binet for the normal equations on independent columns.
        Each minor and each Cramer numerator has the same multiplier:
        the conjugate minor times the squared row weights. As for _checked,
        scale by the low exponent first, then by the right-hand side."""
        from itertools import combinations
        def terms(row):
            parts = [t for x in row for t in (x.x, x.y)] if self.complex else row
            return [t for x in parts for t in x.terms]

        weights = []
        for r in self.rows:
            if relative:
                e = max((m.bit_length() + e for m, e in terms(r[n:]) or terms(r[:n])), default=0)
            else:
                e = min((e for m, e in terms(r)), default=0)
            weights.append(-2 * e)

        def weighted(x, e):
            w = _Terms([(1, e)])
            return _Pair(x.x * w, -x.y * w) if self.complex else x * w

        # On tall matrices form the smaller Gram matrix directly.
        if _math.comb(self.n, len(cols)) > self.n * len(cols):
            basis = []
            zero = self._one() - self._one()
            for c in cols:
                t = [weighted(r[c], e) for r, e in zip(self.rows, weights)]
                basis.append([sum((x * y for x, y in zip(t, r)), zero) for r in zip(*self.rows)])
            return [(basis, _expansion([[r[c] for c in cols] for r in basis]), None)]
        systems = []
        for indices in combinations(range(self.n), len(cols)):
            basis = [self.rows[i] for i in indices]
            d = _expansion([[r[c] for c in cols] for r in basis])
            if d:
                systems.append((basis, d, weighted(d, sum(weights[i] for i in indices))))
        return systems

    def _candidate(self, n, cols, systems, unused):
        """Check every RHS before returning the rounded solution. Enclose
        products of separated minors first. An uncertain sign or rounding
        retries with the full sums."""
        k = len(self.rows[0]) - n

        widths = (2 * self.F.p + 64, None) if unused else (None,)
        for w in widths:
            def value(x):
                return x.float(w) if w else x

            def combine(values):
                total = None
                for x, (_, _, multiplier) in zip(values, systems):
                    if x:
                        y = value(x)
                        if multiplier is not None:
                            y = y * value(multiplier)
                        total = y if total is None else total + y
                return total

            out = [[((0, 0), (0, 0))] * k for _ in range(n)]
            d = combine(d for _, d, _ in systems)
            try:
                for j in range(n, n + k):
                    nums = []
                    for h, c in enumerate(cols):
                        js = cols[:h] + [j] + cols[h + 1:]
                        num = combine(_expansion([[r[v] for v in js] for r in basis])
                                      for basis, _, _ in systems)
                        if num:
                            nums.append((c, num))
                    if unused and not self._satisfied(unused, j, nums, d, value):
                        return None
                    for c, num in nums:
                        t = self._parts(num / d) if w else self._exact_parts(num, d)
                        if None in t:
                            raise _Undecided
                        out[c][j - n] = t
                return out
            except _Undecided:
                if not w:
                    raise

    def _satisfied(self, rows, j, nums, d, value):
        """Clear the denominator and test each real component separately."""
        if self.complex:
            conj = _Pair(d.x, -d.y)
            d = (d * conj).x
            nums = [(c, num * conj) for c, num in nums]
        scale = value(_Terms([(1, self.F.p // 2)]))
        zero = value(_Terms([]))
        for i in rows:
            r = self.rows[i]
            b = value(r[j])
            if self.complex:
                real, imag = [b.x * d], [b.y * d]
                for c, num in nums:
                    a = value(r[c])
                    real.extend((-a.x * num.x, a.y * num.y))
                    imag.extend((-a.x * num.y, -a.y * num.x))
                parts = real, imag
            else:
                parts = ([b * d] + [-value(r[c]) * num for c, num in nums],)
            for terms in parts:
                residual = sum(terms, zero)
                if residual:
                    size = sum(map(abs, terms), zero)
                    if (abs(residual) * scale - size).sign() > 0:
                        return False
        return True

    def solution(self):
        """Rounded square solution, or None for a singular matrix."""
        n, done = self.n, {}
        k = len(self.rows[0]) - n
        for w in self._precisions():
            try:
                A, _ = self._eliminate(w)
            except _Undecided:
                continue
            X = [None] * n
            try:
                for i in reversed(range(n)):
                    r = A[i][n:]
                    for j in range(i + 1, n):
                        if A[i][j]:
                            r = [x - A[i][j] * y if y else x for x, y in zip(r, X[j])]
                    X[i] = [x / A[i][i] for x in r]
            except _Undecided:
                continue
            done = {(i, j): self._parts(x) for i, r in enumerate(X) for j, x in enumerate(r)}
            if not any(None in t for t in done.values()):
                break
        else:
            # (Cramer's rule)
            d = _expansion([r[:n] for r in self.rows])
            if not d:
                return None
            for i in range(n):
                for j in range(k):
                    if None in done.get((i, j), (None,)):
                        done[i, j] = self._exact_parts(_expansion([r[:i] + [r[n + j]] + r[i + 1:n] for r in self.rows]), d)
        return [[done[i, j] for j in range(k)] for i in range(n)]


def _is_far(F, re, im):
    """Whether the powers of 2 of a row lie so far apart that _Far is used."""
    for i, r in enumerate(re):
        t = [(m, e) for m, e in (r if im is None else r + im[i]) if m]
        if t and max(m.bit_length() + e for m, e in t) - min(e for _, e in t) > max(4096, 8 * F.p):
            return True
    return False


# ------------------------------------------------------------------ the methods

def determinant(M):
    """The determinant of the stored entries, rounded once.  With NaN or
    infinite entries: up to size 3 the expansion along the first column in the
    field's arithmetic, else NaN.

    EXAMPLES::

        sage: matrix(RR, 2, [0.5, 3, 1, 0.25]).det()
        -2.87500000000000
        sage: A = matrix(RealField(70), 3, [1/3, 1/7, 2, 5, 1/11, 1, 0, 1, 1/9])
        sage: A.det() == RealField(70)(matrix(QQ, 3, [x.exact_rational() for x in A.list()]).det())  # sagebrush only
        True
    """
    n = M.nrows()
    if n != M.ncols():
        raise ValueError("the determinant needs a square matrix, not %d x %d" % (n, M.ncols()))
    F = _Field(M._base)
    if not n:
        return M._base.one()
    t = _entries(F, M._rows)
    if t is None:
        return _expanded(M._rows) if n <= 3 else F.nan()
    if _is_far(F, *t):
        return F.element(*_Far(F, *t).determinant())
    es, a, b = _integer_rows(*t)
    shift, bits = sum(es), _bits(a, b)
    if n > _SMALL:
        for w in _precisions(F, n, bits):
            A, B, rad, ks = _fixed_rows(a, b, n, w)
            sign = _eliminate(A, B, rad, n, w)
            if sign is None:
                continue
            x, y, r, e = sign, 0, 0, shift + sum(ks)
            for i in range(n):
                p, q = A[i][i], 0 if B is None else B[i][i]
                r = (abs(x) + abs(y)) * rad[i] + r * (abs(p) + abs(q)) + r * rad[i]
                x, y, e = x * p - y * q, x * q + y * p, e - w
                cut = max(0, max(abs(x), abs(y)).bit_length() - w)
                x, y, r, e = x >> cut, y >> cut, (r >> cut) + 3, e + cut
            u, v = F.ball(x, r, e), (0, 0) if B is None else F.ball(y, r, e)
            if u is not None and v is not None:
                return F.element(u, v)
    _check_exact(n, bits)
    if b is None:
        from _sagebrush_lib import linalg
        return F.element(F.round(int(linalg.det(a)), 1, shift))
    x, y = _gaussian_det(a, b)
    return F.element(F.round(x, 1, shift), F.round(y, 1, shift))


def _expanded(rows):
    """The determinant up to size 3, along the first column."""
    if len(rows) == 1:
        return rows[0][0]
    if len(rows) == 2:
        (a, b), (c, d) = rows
        return a * d - b * c
    (a, b, c), (d, e, f), (g, h, i) = rows
    return a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e)


def inverse(M):
    """The inverse of the matrix of the stored entries, each entry rounded once.

    EXAMPLES::

        sage: matrix(RealField(30), 2, [4, 0, 1, 2]).inverse()
        [ 0.25000000  0.00000000]
        [-0.12500000  0.50000000]
        sage: matrix(RR, 2, [0.5, 1.5, 1, 3]).inverse()
        Traceback (most recent call last):
        ...
        ZeroDivisionError: input matrix must be nonsingular
    """
    n = M.nrows()
    if n != M.ncols():
        raise ArithmeticError("self must be a square matrix")
    from _sage_ffmat import FFMatrix
    if not n:
        return FFMatrix(M._base, [], 0)
    F = _Field(M._base)
    re, im = _finite(F, M._rows, "the inverse")
    if _is_far(F, re, im):
        right = lambda one: [[one if i == j else (0, 0) for j in range(n)] for i in range(n)]
        join = lambda s, t: [r + q for r, q in zip(s, t)]
        far = _Far(F, join(re, right((1, 0))), None if im is None else join(im, right((0, 0))))
        out = far.solution()
        if out is None:
            raise ZeroDivisionError("input matrix must be nonsingular")
        return FFMatrix(M._base, [[F.element(*t) for t in r] for r in out], n)
    es, a, b = _integer_rows(re, im)
    # (A = diag(2^e) N, so the j-th column of N^-1 is divided by 2^e_j: here
    # the right-hand side has 2^(low - e_j) in place of 1/2^e_j)
    low, k = max(es), max(es) - min(es)
    out = None
    # If the identity would span more than a few mantissas, invert N
    # directly and apply each column exponent only at final rounding.
    if n > _SMALL and k <= 8 * F.p:
        rows = [r + [1 << (low - es[i]) if i == j else 0 for j in range(n)] for i, r in enumerate(a)]
        G = _Shifted(F, -low)
        out = _interval_solution(G, rows, None if b is None else [s + [0] * n for s in b], n)
    if out is None:
        _check_exact(n, _bits(a, b))
        from _sagebrush_lib import linalg
        try:
            X = linalg.inverse(a if b is None else _real_form(a, b))
        except (ZeroDivisionError, ValueError, ArithmeticError):
            raise ZeroDivisionError("input matrix must be nonsingular") from None
        if b is None:
            out = [[(_fraction(F, x, -es[j]), (0, 0)) for j, x in enumerate(r)] for r in X]
        else:
            out = [[(_fraction(F, X[2 * i][2 * j], -es[j]), _fraction(F, X[2 * i + 1][2 * j], -es[j])) for j in range(n)] for i in range(n)]
    return FFMatrix(M._base, [[F.element(*t) for t in r] for r in out], n)


class _Shifted(_Field):
    """The field, for values that still have to be multiplied by 2^shift."""

    def __init__(self, F, shift):
        self.base, self.complex, self.p, self.rnd, self.shift = F.base, F.complex, F.p, F.rnd, shift

    def ball(self, m, r, e):
        return _Field.ball(self, m, r, e + self.shift)


def _common_field(R, S):
    """The field in which a system with a matrix over R and a right-hand side over S is solved."""
    from _sage_ffmat_more import _solve_ring
    name = type(S).__name__
    p = int(R.precision())
    complex_ = type(R).__name__ == "ComplexField_"
    if name == "RealDoubleField_" and p <= 53:
        return R
    if name == "ComplexDoubleField_" and p < 53:
        return R if complex_ else _sa().ComplexField(p)
    if hasattr(S, "gen_embedding"):
        # (a number field goes into the real or complex numbers by its embedding)
        z = S.gen_embedding()
        if z is None:
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (R, S))
        return R if complex_ or z._is_real() else _sa().ComplexField(p)
    return _solve_ring(R, S)


def solve_right(M, B, check=True):
    """X with M X = B in the common field of both, each entry rounded once;
    None for a common field that isn't RealField(p) or ComplexField(p).  Free
    unknowns are 0. Each equation must hold to half precision relative to the
    sum of the absolute values of its terms. With check=False the first
    independent rows are solved.

    EXAMPLES::

        sage: matrix(RR, 2, [2, 1, 1, 1]).solve_right(vector(RR, [1, 0.25]))
        (0.750000000000000, -0.500000000000000)
        sage: matrix(RR, 2, 3, [1, 1, 0, 2, 2, 4]).solve_right(vector([1, 6]))
        (1.00000000000000, 0.000000000000000, 1.00000000000000)
        sage: matrix(ComplexField(20), 1, [2]).solve_right(matrix(RR, 1, 2, [1, 3]))
        [0.50000  1.5000]
        sage: matrix(RR, 2, [1, 2, 2, 4]).solve_right(vector(RR, [1, 3]))  # sagebrush only (Sage: (1, 0), which is no solution)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
    """
    from _sage_ffmat import FFMatrix, FFVector
    from _sage_matrix import Matrix, Vector
    is_mat = isinstance(B, (Matrix, FFMatrix))
    if not is_mat and not isinstance(B, (Vector, FFVector)):
        if B is None or isinstance(B, (list, tuple)):
            raise TypeError("the right-hand side must be a vector or a matrix")
        raise AttributeError("%r is not a vector or a matrix" % type(B).__name__)
    if (B.nrows() if is_mat else len(B)) != M.nrows():
        raise ValueError("number of rows of self must equal %s of right-hand side" % ("number of rows" if is_mat else "degree"))
    P = _common_field(M._base, B.base_ring())
    if not is_mpfr_field(P):
        return None
    F, m, n = _Field(P), M.nrows(), M.ncols()
    left = M._rows if M._base is P else [[P(x) for x in r] for r in M._rows]
    right = [[P(x) for x in r] for r in B._rows] if is_mat else [[P(x)] for x in B]
    k = B.ncols() if is_mat else 1
    from _sage_ffmat import _admit_size
    _admit_size(P, n, k)
    if not m or not n or not k:
        if check and not n and any(x != 0 for r in right for x in r):
            raise ValueError("matrix equation has no solutions")
        out = [[((0, 0), (0, 0))] * k for _ in range(n)]
    else:
        re, im = _finite(F, left, "the solution")
        c, d = _finite(F, right, "the solution")
        if im is not None or d is not None:
            nothing = lambda cols: [[(0, 0)] * cols for _ in range(m)]
            im, d = im or nothing(n), d or nothing(k)
        re, im = [r + s for r, s in zip(re, c)], None if im is None else [r + s for r, s in zip(im, d)]
        far = _Far(F, re, im) if _is_far(F, re, im) else None
        out = None
        if m == n:
            if far:
                out = far.solution()
            elif n > _SMALL:
                _, a, b = _integer_rows(re, im)
                out = _interval_solution(F, a, b, n)
        if out is None:
            scaled = _scaled_columns(F, re, im)
            if scaled is None:
                out = far.basic(n, check)
            else:
                t, a, b = scaled
                cols = lambda t, i, j: None if t is None else [r[i:j] for r in t]
                out = _exact_solution(F, cols(a, 0, n), cols(b, 0, n), cols(a, n, n + k),
                                      cols(b, n, n + k), k, t, check)
    out = [[F.element(*t) for t in r] for r in out]
    return FFMatrix(P, out, k) if is_mat else FFVector(P, [r[0] for r in out])


# ------------------------------------------------------------------ the characteristic polynomial

def _root_of_minus_one(p):
    return next(s for s in (pow(g, (p - 1) // 4, p) for g in range(2, p)) if s * s % p == p - 1)


def _charpoly(a, b):
    """The coefficients, constant first, of the characteristic polynomial of
    the integer matrix a + b I: real parts, and imaginary parts or None.
    Over Z[I] from its images modulo primes that split there."""
    if 0 < len(a) < 5:
        if b is None:
            return _berkowitz_all(a)[::-1] + [1], None
        cs = _berkowitz_all([[_Pair(x, y) for x, y in zip(r, s)] for r, s in zip(a, b)])[::-1]
        im = [c.y for c in cs] + [0]
        return [c.x for c in cs] + [1], im if any(im) else None
    from _sagebrush_lib import linalg
    if b is None:
        return [int(c) for c in linalg.charpoly(a)], None
    from _sage_ffmat import FFMatrix
    n, sa = len(a), _sa()
    # (the eigenvalues are at most h, the coefficients at most (1 + h)^n)
    h = max(sum(map(abs, r)) + sum(map(abs, s)) for r, s in zip(a, b))
    need = n * (h + 1).bit_length() + 2
    re, im, modulus, p = [0] * (n + 1), [0] * (n + 1), 1, (1 << 61) + 1
    while modulus.bit_length() <= need:
        p -= 4
        if not sa.is_prime(p):
            continue
        s, K = _root_of_minus_one(p), sa.GF(p)
        f, g = ([int(c) for c in FFMatrix(K, [[(x + t * y) % p for x, y in zip(r, q)] for r, q in zip(a, b)], n).charpoly().list()] for t in (s, -s))
        inv, half, scale = pow(modulus, -1, p), pow(2, -1, p), pow(2 * s, -1, p)
        re = [x + modulus * (((u + v) * half - x) * inv % p) for x, u, v in zip(re, f, g)]
        im = [x + modulus * (((u - v) * scale - x) * inv % p) for x, u, v in zip(im, f, g)]
        modulus *= p
    centred = lambda x: x - modulus if 2 * x > modulus else x
    re, im = [centred(x) for x in re], [centred(x) for x in im]
    return re, im if any(im) else None


def _spread(tables):
    """(low, top): every entry m 2^e that isn't 0 is a multiple of 2^low, and below 2^top in size."""
    ts = [t for a in tables if a is not None for r in a for t in r if t[0]]
    return (min(e for _, e in ts), max(m.bit_length() + e for m, e in ts)) if ts else (0, 0)


def _multiples(table, low):
    """The entries over 2^low, their fractional parts cut off."""
    def over(m, e):
        k = e - low
        return m << k if k >= 0 else -(-m >> -k) if m < 0 else m >> -k
    return None if table is None else [[over(*t) for t in r] for r in table]


def _elementary(xs):
    """The elementary symmetric functions of xs, from order 0 on."""
    out = [1]
    for x in xs:
        out = [1] + [a + x * b for a, b in zip(out[1:] + [0], out)]
    return out


def charpoly(M):
    """The coefficients, constant first, of the characteristic polynomial of the
    stored entries, each rounded once; None with NaN or infinite entries.

    Entries of very different sizes are first cut off below a power of 2. The
    coefficient of x^(n-k) is, up to its sign, the sum of the principal minors of
    order k. If row i has the sum R_i of absolute values and each entry changes by
    at most u, that sum changes by at most e_k(R_i + n u) - e_k(R_i), e_k the
    elementary symmetric function. A coefficient that this could round otherwise
    is computed with more bits, at last with all of them.  Where the powers of 2
    are too far apart for that, _far_charpoly; a coefficient that this doesn't
    give either is None.

    EXAMPLES::

        sage: matrix(RR, [[1, 0, 0], [2^(-30), 2, 1], [1, 0, 3]]).charpoly()
        x^3 - 6.00000000000000*x^2 + 11.0000000000000*x - 6.00000000000000
        sage: A = matrix(RDF, 3, [1/3, 1e-30, 2, 5, 1e12, 1, 0, 1, 1/9]); f = matrix(QQ, 3, [QQ(x.as_integer_ratio()) for x in A.list()]).charpoly()  # sagebrush only
        sage: A.charpoly().list() == [RDF(c) for c in f.list()]  # sagebrush only
        True
    """
    F, n = _numeric_field(M._base), M.nrows()
    parts = _entries(F, M._rows)
    if parts is None:
        return None
    low, top = _spread(parts)
    re, im = parts
    bits = F.p + 2 * n + 128
    if n <= _SMALL:
        bits = max(bits, 1 << 11)
    far = top - low
    if n <= _SMALL or far > 1 << 16:
        far = max(1 << 13 if n <= _SMALL and im is None else 1 << 12, 2 * bits)
    done = {n: ((1, 0), (0, 0))}
    while bits < top - low and len(done) <= n:
        if bits > far:
            _far_charpoly(F, re, im, done)
            break
        cut = top - bits
        a, b = _multiples(re, cut), _multiples(im, cut)
        sums = [sum(map(abs, r)) for r in a]
        if b is not None:
            sums = [x + sum(map(abs, r)) for x, r in zip(sums, b)]
        change = n if b is None else 2 * n
        errors = [x - y for x, y in zip(_elementary([x + change for x in sums]), _elementary(sums))]
        cs, ds = _charpoly(a, b)
        for j in range(n):
            if j not in done:
                e = cut * (n - j)
                u, v = F.ball(cs[j], errors[n - j], e), (0, 0) if b is None else F.ball(0 if ds is None else ds[j], errors[n - j], e)
                if u is not None and v is not None:
                    done[j] = u, v
        bits *= 4
    if len(done) <= n and _fits(F, n, n * n + n, top - low):
        cs, ds = _charpoly(_multiples(re, low), _multiples(im, low))
        for j in range(n):
            done[j] = tuple(F.round(0 if c is None else c[j], 1, low * (n - j)) for c in (cs, ds))
    return [F.element(*done[j]) if j in done else None for j in range(n + 1)]


def _far_charpoly(F, re, im, done):
    """Adds the coefficients of an n x n matrix with exponents far apart to done, those
    that it finds: from intervals, whose exponents are integers of any size, then
    from exact sums of powers of 2 (beyond _SMALL while these don't grow long)."""
    n = len(re)

    def take(cs, parts):
        for k, c in enumerate(cs, 1):
            if n - k not in done:
                t = parts(c)
                if None not in t:
                    done[n - k] = t
    if _SMALL < n <= 24:
        w, far = F.p + 64 + 8 * n, _Far(F, re, im)
        take(_berkowitz_all([[x.float(w) for x in r] for r in far.rows]), far._parts)
        if 0 not in done:
            try:
                d = far._eliminate(w)[1]
                take([None] * (n - 1) + [-d if n % 2 else d], lambda c: (None,) if c is None else far._parts(c))
            except _Undecided:
                pass
    if len(done) <= n:
        far = _Far(F, re, im, _Terms if n <= _SMALL else _counted(_LONG))
        try:
            take(_berkowitz_all(far.rows), lambda c: far._exact_parts(c, far._one()))
        except _TooLong:
            pass


def _fits(F, n, count, bits):
    """Whether the work with count integers of n times so many bits is within reach: they
    fit in memory, and when the exponents are far apart so is the time."""
    if bits > max(1 << 13, 8 * F.p) and n ** 3 * bits ** 2 > 1 << 50:
        return False
    from _memguard import SagebrushMemoryError
    try:
        _admit("The exact numbers of this matrix", count, n * (bits + 1))
    except SagebrushMemoryError:
        return False
    return True


def _residue(re, im, skip=0):
    """The matrix modulo a prime below 2^61 (skip: another one), with a root of -1 for I."""
    sa, p = _sa(), (1 << 61) + 1
    while True:
        p -= 4
        if sa.is_prime(p):
            if not skip:
                break
            skip -= 1
    s, n = _root_of_minus_one(p), len(re)
    def residue(m, e):
        return m * pow(2, e, p) % p
    rows = [[residue(*t) for t in r] for r in re]
    if im is not None:
        rows = [[(x + s * residue(*t)) % p for x, t in zip(r, q)] for r, q in zip(rows, im)]
    return sa.matrix(sa.GF(p), n, n, [x for r in rows for x in r])


def _times(P, A):
    """The product of matrices given by the nonzero entries of each row."""
    out = []
    for r in P:
        s = {}
        for k, x in r.items():
            for j, y in A[k].items():
                t = x * y
                s[j] = s[j] + t if j in s else t
        out.append({j: t for j, t in s.items() if t})
    return out


def _sparse(rows):
    return [{j: x for j, x in enumerate(r) if x} for r in rows]


def _horner(A, cs):
    """c_0 A^d + c_1 A^(d-1) + ... + c_d for the list cs."""
    P = [{} for _ in A]
    for k, c in enumerate(cs):
        if k:
            P = _times(P, A)
        if c:
            for i, r in enumerate(P):
                t = r.pop(i) + c if i in r else c
                if t:
                    r[i] = t
    return P


def is_nilpotent(M):
    """Whether a power of the matrix of the stored entries is 0: decided on the exact
    numbers, for the coefficients of charpoly(M) may all round to 0. None with NaN or
    infinite entries.

    EXAMPLES::

        sage: t = RDF('1e-200'); A = matrix(RDF, [[0, t], [t, 0]]); A.charpoly(), A.is_nilpotent()  # sagebrush only
        (x^2, False)
        sage: matrix(RDF, [[t, t], [-t, -t]]).is_nilpotent()
        True
    """
    F, n = _numeric_field(M._base), M.nrows()
    parts = _entries(F, M._rows)
    if parts is None:
        return None
    # (a coefficient that isn't 0 modulo a prime isn't 0)
    if any(_residue(*parts).charpoly().list()[:-1]):
        return False
    # (no cycle among the entries that aren't 0: nilpotent, whatever they are)
    left = [{j for j in range(n) if any(t[i][j][0] for t in parts if t is not None)} for i in range(n)]
    last = set()
    while True:
        done = {i for i in range(n) if left[i] <= last}
        if len(done) == n:
            return True
        if done == last:
            break
        last = done
    low, top = _spread(parts)
    if top - low <= max(4096, 8 * F.p) and _fits(F, n, n * n + n, top - low):
        cs, ds = _charpoly(*(_multiples(t, low) for t in parts))
        return not any(cs[:-1]) and not any(ds or ())
    try:
        P, k = _sparse(_Far(F, *parts, _counted(_LONG)).rows), 1
        while k < n:
            P, k = _times(P, P), 2 * k
        return not any(P)
    except _TooLong:
        # (too long to multiply out: by a second prime)
        return not any(_residue(*parts, 1).charpoly().list()[:-1])


def factored_charpoly(M, f):
    """The factors of the characteristic polynomial f of a matrix over RDF or CDF when
    f has lost a coefficient, one below or above all doubles. They are those of the
    eigenvalues, found with the exponents of RealField(53) and rounded to doubles.
    Over RealField(p) the factors when the exponents in f are beyond what the roots
    of a polynomial take. Else None: the factors of f.

    EXAMPLES::

        sage: t = RDF('1e-200'); A = diagonal_matrix(RDF, [t, 1, 1, -t]); A.charpoly()  # sagebrush only
        x^4 - 2.0*x^3 + x^2
        sage: A.fcp()  # sagebrush only
        (x - 1e-200) * (x + 1e-200) * (x - 1.0)^2
    """
    B = M._base
    F, cs = _numeric_field(B), f.list()
    if type(F) is not _Double:
        from _sage_real import _EXACT_BITS
        parts = [t for c in cs for t in F.parts(c) or ()]
        if all(abs(e) <= _EXACT_BITS for m, e in parts if m):
            return None
        # (too far apart for the roots: without the coefficients that the
        # field's arithmetic loses)
        return M._field_charpoly(f.parent()).factor()
    if all(c and F.parts(c) for c in cs) or _entries(F, M._rows) is None:
        return None
    A = M.change_ring((_sa().ComplexField if F.complex else _sa().RealField)(53))
    if all(F.parts(c) and (c or not d) for c, d in zip(cs, A.charpoly().list())):
        return None
    R, found = f.parent(), {}
    for z in A.eigenvalues():
        # (0 - x: a zero without a sign)
        if F.complex:
            key = 1, B(0) - B(z)
        elif not z.imag():
            key = 1, B(0) - B(z.real())
        elif z.imag() > 0:
            key = 1, B(0) - B(2 * z.real()), B(z.real() ** 2 + z.imag() ** 2)
        else:
            continue
        found[key] = found.get(key, 0) + 1
    from _sage_poly import PolyFactorization
    order = lambda t: (t[0].degree(), t[1], [(complex(c).real, complex(c).imag) for c in reversed(t[0].list())])
    return PolyFactorization([(R(list(reversed(k))), e) for k, e in found.items()], B.one(), field=True, sort_key=order)


def minpoly(M):
    """The coefficients, constant first, of the minimal polynomial of the stored
    entries, each rounded once; None with NaN or infinite entries.

    EXAMPLES::

        sage: matrix(RR, [[1/3, 0, 0], [0, 1/3, 0], [0, 0, 5]]).minpoly()
        x^2 - 5.33333333333333*x + 1.66666666666667
        sage: matrix(CDF, [[I, 0], [0, I]]).minpoly(), matrix(CDF, [[I, 1], [0, I]]).minpoly()
        (x - I, x^2 - 2.0*I*x - 1.0)
    """
    F, n = _numeric_field(M._base), M.nrows()
    parts = _entries(F, M._rows)
    if parts is None:
        return None
    if n < 2:
        return charpoly(M)
    R = _residue(*parts)
    f = R.charpoly()
    # (no repeated root modulo a prime: then none, and it is the minimal polynomial too)
    if f.gcd(f.derivative()).degree() == 0:
        return M.charpoly().list()
    low, top = _spread(parts)
    if top - low > max(4096, 8 * F.p):
        cs = _far_minpoly(F, *parts, R)
        if cs is not None:
            return M.charpoly().list() if len(cs) == n else [F.element(*c) for c in cs] + [M._base.one()]
    if not _fits(F, n, n * n + n, top - low):
        return None
    sa, (a, b) = _sa(), (_multiples(t, low) for t in parts)
    if b is None:
        cs = [(int(c), 0) for c in sa.matrix(sa.ZZ, n, n, [x for r in a for x in r]).minpoly().list()]
    else:
        K = sa.QuadraticField(-1, "I")
        f = sa.matrix(K, n, n, [K([x, y]) for r, s in zip(a, b) for x, y in zip(r, s)]).minpoly()
        cs = [tuple(int(t) for t in c.list()) for c in f.list()]
    d = len(cs) - 1
    return [F.element(*(F.round(x, 1, low * (d - j)) for x in c)) for j, c in enumerate(cs)]


def _far_minpoly(F, re, im, R):
    """The rounded coefficients below the leading 1 of the minimal polynomial of a
    matrix with exponents far apart; None when the sums get too long. R is the matrix
    modulo a prime, whose minimal polynomial has at most the same degree; d is the
    dimension of the space of v, R v, R^2 v, ... for a vector v, at most that degree. If it
    is n, there is nothing to find (n times None). Else solve
    A^d v = -(c_0 v + ... + c_(d-1) A^(d-1) v) by Cramer's rule on d rows. That this
    polynomial maps A to 0 is then checked exactly, so it is the minimal polynomial."""
    n, K = len(re), R.base_ring()
    q, rows = int(K.order()), [[int(x) for x in r] for r in R.rows()]

    def reached(v):
        out = [v]
        for _ in range(n - 1):
            out.append([sum(map(_mul, r, out[-1])) % q for r in rows])
        k = _sa().matrix(K, n, n, [x for r in out for x in r])
        return k, k.rank()
    # (vectors of the moment curve: any n of them are a basis)
    curve = lambda t: [t ** i for i in range(n)]
    d = reached([pow(3 << 40, i, q) for i in range(n)])[1]
    if d == n:
        return [None] * n
    small = [[int(i == j) for i in range(n)] for j in range(n)] if n <= 24 else []
    for v in small + [curve(t) for t in range(1, 2 * n)]:
        k, r = reached(v)
        if r >= d:
            break
    else:
        return None
    d, rows = r, [int(i) for i in k[:r, :].pivots()]
    try:
        far = _Far(F, re, im, _counted(_LONG))
        A, V = _sparse(far.rows), [[far._whole(x) for x in v]]
        zero = far._whole(0)
        for _ in range(d):
            V.append([sum((x * V[-1][j] for j, x in r.items() if V[-1][j]), zero) for r in A])
        B = [[V[k][i] for k in range(d + 1)] for i in rows]
        minors = [_expansion([r[:k] + r[k + 1:] for r in B]) or zero for k in range(d + 1)]
        den = minors[d]
        cs = [-c if (d - k) % 2 else c for k, c in enumerate(minors)]
        if any(_horner(A, cs[::-1])):
            return None
        return [far._exact_parts(c, den) for c in cs[:d]]
    except _TooLong:
        return None


def _product(a, b, c, d):
    """(a + b I)(c + d I) for integer matrices, b and d None for 0."""
    if b is None:
        return a * c, None
    return a * c - b * d, a * d + b * c


def adjugate(M):
    """The rows of the adjugate of the stored entries, each entry rounded once; None with
    NaN or infinite entries.  By Cayley and Hamilton: with the characteristic polynomial
    x^n + c_(n-1) x^(n-1) + ..., (-1)^(n-1) (A^(n-1) + c_(n-1) A^(n-2) + ... + c_1).

    EXAMPLES::

        sage: matrix(RR, [[1, 0, 0], [2^(-30), 2, 1], [1, 0, 3]]).adjugate()
        [ 6.00000000000000 0.000000000000000 0.000000000000000]
        [0.999999997206032  3.00000000000000 -1.00000000000000]
        [-2.00000000000000 0.000000000000000  2.00000000000000]
    """
    F, n = _numeric_field(M._base), M.nrows()
    parts = _entries(F, M._rows)
    if parts is None:
        return None
    if n < 2:
        return [[M._base.one()] for _ in range(n)]
    if n <= _SMALL and _is_far(F, *parts):
        rows, one = _Far(F, *parts).rows, _Terms([(1, 0)])
        out = []
        for i in range(n):
            out.append([])
            for j in range(n):
                t = _expansion([r[:i] + r[i + 1:] for k, r in enumerate(rows) if k != j])
                t = _Terms([]) if t is None else -t if (i + j) % 2 else t
                x, y = (t.x, t.y) if isinstance(t, _Pair) else (t, _Terms([]))
                out[i].append(F.element(_quotient_rounded(F, x, one), _quotient_rounded(F, y, one)))
        return out
    if _is_far(F, *parts):
        try:
            far = _Far(F, *parts, _counted(_LONG))
            P = _horner(_sparse(far.rows), [far._one()] + _berkowitz_all(far.rows)[:-1])
            return [[F.element(*far._exact_parts(-r[j] if n % 2 == 0 else r[j], far._one())) if j in r else F.element((0, 0))
                     for j in range(n)] for r in P]
        except _TooLong:
            pass
    # (each row over its own power of 2: a minor lacks one row)
    spans = [_spread([[r]] if parts[1] is None else [[r], [parts[1][i]]]) for i, r in enumerate(parts[0])]
    if not _fits(F, n, 2 * n * n, max(top - low for low, top in spans)):
        return None
    es, a, b = _integer_rows(*parts)
    sa = _sa()
    def whole(t):
        return None if t is None else sa.matrix(sa.ZZ, n, n, [x for r in t for x in r])
    A, B = whole(a), whole(b)
    cs, ds = _charpoly(a, b)
    I = sa.identity_matrix(sa.ZZ, n)
    P, Q = I, None if B is None else 0 * I
    for k in range(n - 1, 0, -1):
        P, Q = _product(P, Q, A, B)
        P = P + sa.ZZ(cs[k]) * I
        if ds is not None:
            Q = Q + sa.ZZ(ds[k]) * I
    sign, total = 1 if n % 2 else -1, sum(es)
    re, im = P.rows(), None if Q is None else Q.rows()
    return [[F.element(F.round(sign * int(re[i][j]), 1, total - es[j]),
                       (0, 0) if im is None else F.round(sign * int(im[i][j]), 1, total - es[j]))
             for j in range(n)] for i in range(n)]


def _polynomial(re, im):
    """The polynomial over QQ, or over Q(I) for imaginary parts im."""
    sa = _sa()
    if im is None:
        return sa.PolynomialRing(sa.QQ, "x")(list(re))
    K = sa.QuadraticField(-1, "I")
    return sa.PolynomialRing(K, "x")([K([x, y]) for x, y in zip(re, im)])


def _coefficients(f):
    """The integer parts of a monic polynomial that divides one with integer
    coefficients (they are integers, by Gauss's lemma)."""
    f = f / f.list()[-1]
    cs = f.list()
    if f.base_ring() is _sa().QQ:
        return [int(c) for c in cs], None
    parts = [[int(t) for t in c.list()] for c in cs]
    re, im = [t[0] for t in parts], [t[1] for t in parts]
    return re, im if any(im) else None


def _is_squarefree(re, im):
    """Whether the polynomial has no repeated root."""
    if im is not None:
        # (no repeated factor modulo a prime that splits: none over Q(I))
        sa, p, tries = _sa(), (1 << 61) + 1, 0
        while tries < 3:
            p -= 4
            if sa.is_prime(p):
                tries += 1
                s, K = _root_of_minus_one(p), sa.GF(p)
                f = sa.PolynomialRing(K, "x")([(x + s * y) % p for x, y in zip(re, im)])
                if f.gcd(f.derivative()).degree() == 0:
                    return True
    f = _polynomial(re, im)
    return f.gcd(f.derivative()).degree() == 0


def _squarefree_parts(re, im):
    """[(re, im, e)]: monic squarefree polynomials, coprime, with the product
    of their e-th powers the given monic polynomial (characteristic 0)."""
    if len(re) == 2 or _is_squarefree(re, im):
        return [(re, im, 1)]
    f = _polynomial(re, im)
    d = f.derivative()
    c = f.gcd(d)
    g, e, out = f // c, 1, []
    while g.degree() > 0:
        h = g.gcd(c)
        if (g // h).degree() > 0:
            out.append(_coefficients(g // h) + (e,))
        g, c, e = h, c // h, e + 1
    return out


# ------------------------------------------------------------------ enclosures of roots

class _Poly:
    """A monic squarefree polynomial over Z or Z[I], not 0 at 0, whose roots
    z have modulus at most 2^(b-1).  It is evaluated at y = z/2^b, with
    |y| <= 1, where all rounding errors only add up."""

    def __init__(self, re, im, b):
        self.re, self.im, self.b, self.n = re, im, b, len(re) - 1
        self._fixed, self._lines, self._factors = {}, {}, None

    def fixed(self, w):
        if w not in self._fixed:
            cut = lambda c, s: c << s if s >= 0 else c >> -s
            shifts = [w - self.b * (self.n - i) for i in range(self.n + 1)]
            self._fixed[w] = ([cut(c, s) for c, s in zip(self.re, shifts)],
                              None if self.im is None else [cut(c, s) for c, s in zip(self.im, shifts)])
        return self._fixed[w]

    def values(self, x, y, w):
        """The polynomial and its derivative at x + y I, over 2^w; the errors
        are at most 4(n + 1) and 4(n + 1)^2."""
        re, im = self.fixed(w)
        p = q = u = v = 0
        if im is None and not y:
            for c in reversed(re):
                u = (u * x >> w) + p
                p = (p * x >> w) + c
            return p, 0, u, 0
        for i in reversed(range(self.n + 1)):
            u, v = ((u * x - v * y) >> w) + p, ((u * y + v * x) >> w) + q
            p, q = ((p * x - q * y) >> w) + re[i], ((p * y + q * x) >> w) + (im[i] if im else 0)
        return p, q, u, v

    def may_vanish(self, x, y, r, w):
        """Whether the disc of radius r at x + y I can have a root."""
        p, q, _, _ = self.values(x, y, w)
        re, im = self.fixed(w)
        slope = sum(i * (abs(c) + (abs(im[i]) if im else 0) + 2) for i, c in enumerate(re))
        return _size(p, q) <= 4 * (self.n + 1) + (r * slope >> w) + 1

    def factors(self):
        """The irreducible factors over QQ of a polynomial over Z."""
        if self._factors is None:
            fs = [f for f, _ in _polynomial(self.re, None).factor() if f.degree() > 0]
            self._factors = [_Poly(*_coefficients(f), self.b) for f in fs]
        return self._factors

    def newton(self, x, y, w):
        """Newton's iteration from x + y I until it no longer moves."""
        one, last = 1 << w, None
        for _ in range(80):
            p, q, u, v = self.values(x, y, w)
            if not u and not v:
                break
            s, t = _quotient(p, q, u, v, w)
            x, y = x - s, y - t
            if _size(x, y) >= one:
                return None
            step = max(abs(s), abs(t))
            if step <= 2 or (last is not None and step >= last and step.bit_length() < w // 2):
                break
            last = step
        return x, y

    def radius(self, x, y, w):
        """r with a root in the disc |z - (x + y I)| <= r (n |g/g'|), or None."""
        p, q, u, v = self.values(x, y, w)
        n = self.n
        low = _size(u, v) - 4 * (n + 1) ** 2
        return (n * (_size(p, q) + 1 + 4 * (n + 1)) << w) // low + 2 if low > 0 else None

    def disc(self, x, y, w):
        """An enclosing disc for the root near x + y I, centred on the real
        line when the polynomial is real and the disc meets that line."""
        r = self.radius(x, y, w)
        if r is not None and self.im is None and y and abs(y) <= 2 * r:
            y, r = 0, self.radius(x, 0, w)
        return None if r is None else (x, y, r)

    def aberth(self, zs, w):
        """Aberth's simultaneous iteration, from the approximations zs."""
        one = 1 << w
        zs = list(zs)
        # (near close roots a step gains about one bit)
        for _ in range(60 + 4 * self.n + w):
            moved = 0
            for k, (x, y) in enumerate(zs):
                p, q, u, v = self.values(x, y, w)
                if not p and not q:
                    continue
                sr = si = 0
                for j, (a, b) in enumerate(zs):
                    if j != k:
                        a, b = x - a, y - b
                        if not a and not b:
                            a = 1 + j
                        s, t = _quotient(one, 0, a, b, w)
                        sr, si = sr + s, si + t
                # g/(g' - g S)
                u, v = u - ((p * sr - q * si) >> w), v - ((p * si + q * sr) >> w)
                if not u and not v:
                    u = 1
                s, t = _quotient(p, q, u, v, w)
                size = max(abs(s), abs(t))
                if size > one:
                    s, t = s * one // size, t * one // size
                x, y = x - s, y - t
                size = _size(x, y)
                if size >= one:
                    x, y = x * one // (2 * size), y * one // (2 * size)
                zs[k] = x, y
                moved = max(moved, abs(s), abs(t))
            if moved.bit_length() < w // 2:
                break
        return zs

    def spread(self):
        """Starting points (x, y, e) for Aberth's iteration, x 2^e + y 2^e I, and
        a precision that suits the smallest root.  The slopes of the Newton
        polygon of the sizes of the coefficients are about the sizes of the
        roots (Bini, Numerical Algorithms 13, 1996)."""
        n, hull = self.n, []
        for i, c in enumerate(self.re):
            c = max(abs(c), abs(self.im[i]) if self.im else 0)
            if c:
                k = c.bit_length()
                q = i, k + _math.log2(c >> k - 53 if k > 53 else c << 53 - k) - 53 - self.b * (n - i)
                while len(hull) > 1 and (hull[-1][1] - hull[-2][1]) * (i - hull[-2][0]) <= (q[1] - hull[-2][1]) * (hull[-1][0] - hull[-2][0]):
                    hull.pop()
                hull.append(q)
        out = []
        for (i, a), (j, c) in zip(hull, hull[1:]):
            s = min((a - c) / (j - i), -1.0)
            e = _math.floor(s)
            for k in range(j - i):
                t = 0.7 + i + 2 * _math.pi * k / (j - i)
                out.append((2 ** (s - e) * _math.cos(t), 2 ** (s - e) * _math.sin(t), e))
        return out, int(-hull[0][1]) + 64

    def isolate(self, starts, w):
        """The roots, as _Root: discs of which each contains exactly one."""
        n = self.n
        if n == 1:
            return [_Root(self, None, 0, 0, 0, self.im is None)]
        shift = lambda t: int(_math.ldexp(t, 60)) << w >> 60
        cut = lambda t, s: int(_math.ldexp(t, 60)) << s >> 60 if s >= 0 else 0
        zs = [(shift(z.real), shift(z.imag)) for z in starts]
        tries = 0
        while True:
            _admit("Separating the eigenvalues of this matrix", 4 * n, w)
            found = []
            for z in zs:
                z = self.newton(z[0], z[1], w)
                d = None if z is None else self.disc(z[0], z[1], w)
                if d is not None and not any(_meet(d, o, 1) for o in found):
                    found.append(d)
            if len(found) == n and not any(_meet(d, o, 2) for i, d in enumerate(found) for o in found[:i]):
                return [_Root(self, w, x, y, r, self.im is None and not y) for x, y, r in found]
            if len(zs) != n or not tries:
                zs, need = self.spread()
                w = max(w, need)
                zs = [(cut(x, w + e), cut(y, w + e)) for x, y, e in zs]
            zs = self.aberth(zs, w)
            if tries:
                zs = [(x << w, y << w) for x, y in zs]
                w *= 2
            tries += 1

    def line(self, vertical, a):
        """The common factor of the real and the imaginary part of g on the
        line Re z = a/2 (vertical) or Im z = a/2, a polynomial in twice the
        coordinate along the line; None when there is none."""
        key = vertical, a
        if key not in self._lines:
            n = self.n
            p, q = [], []
            for k in reversed(range(n + 1)):
                # times (a + I t) or (t + I a)
                up, uq = [0] + p, [0] + q
                p, q = p + [0], q + [0]
                if vertical:
                    p, q = [a * x - y for x, y in zip(p, uq)], [a * y + x for y, x in zip(q, up)]
                else:
                    p, q = [y - a * x for x, y in zip(q, up)], [a * x + y for x, y in zip(p, uq)]
                p[0] += self.re[k] << (n - k)
                q[0] += self.im[k] << (n - k) if self.im else 0
            d = _polynomial(p, None).gcd(_polynomial(q, None))
            self._lines[key] = None if d.degree() < 1 else [_F(c) for c in d.list()]
        return self._lines[key]


def _meet(a, b, k):
    d, r = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, k * (a[2] + b[2]) + 2
    return d <= r * r


def _value(f, t):
    s = _F(0)
    for c in reversed(f):
        s = s * t + c
    return s


class _Root:
    """One root of a _Poly: the only one in the disc of twice its radius."""

    def __init__(self, g, w, x, y, r, real):
        self.g, self.w, self.x, self.y, self.r, self.real = g, w, x, y, r, real

    def at(self, w):
        """(x, y, r): a disc for the root over 2^w, refined to that precision."""
        g = self.g
        if g.n == 1:
            s = w - g.b
            cut = (lambda c: (-c) << s) if s >= 0 else (lambda c: (-c) >> -s)
            return cut(g.re[0]), cut(g.im[0]) if g.im else 0, 0 if s >= 0 else 2
        if w > self.w:
            k = w - self.w
            x, y, r = self.x << k, self.y << k, self.r << k
            z = g.newton(x, y, w)
            d = None if z is None else g.disc(z[0], 0 if self.real else z[1], w)
            # (inside the disc of twice the radius there is no other root; the new
            # one has to lie in it with twice its radius, too)
            if d is not None and d[2] < r and _size(d[0] - x, d[1] - y) + 1 + 2 * d[2] <= 2 * r:
                self.w, self.x, self.y, self.r = w, d[0], d[1], d[2]
            else:
                self.w, self.x, self.y, self.r = w, x, y, r
        k = self.w - w
        return self.x >> k, self.y >> k, (self.r >> k) + (2 if k else 0)

    def conjugates(self, gaussian):
        """A bound for the degree over QQ of the field of the root, its
        complex conjugate and, for a matrix over Z[I], I."""
        return self._pairs(self._degree(), gaussian)

    def _pairs(self, n, gaussian):
        d = n if self.real else n * n if gaussian else n * (n - 1)
        return 2 * d if gaussian else d

    def _degree(self):
        return self.g.n

    def fewer_conjugates(self, gaussian):
        """The same bound from the irreducible factor over QQ that has the root."""
        g = self.g
        if g.im is not None:
            return self.conjugates(gaussian)
        left, w = g.factors(), max(self.w or 0, 2 * g.b)
        while len(left) > 1:
            x, y, r = self.at(w)
            left = [f for f in left if f.may_vanish(x, y, r, w)]
            w *= 2
        return self._pairs(left[0].n, gaussian)

    def _on_line(self, part, q):
        """Whether the real part (part 0) or imaginary part is exactly q (a
        rational number, z's own scale)."""
        g = self.g
        if g.im is None and self.real:
            return part == 1 and not q or part == 0 and q.denominator == 1 and not _value(g.re, q.numerator)
        # (twice a rational part is z plus or minus its conjugate, an algebraic integer)
        if (2 * q).denominator != 1:
            return False
        f = g.line(part == 0, int(2 * q))
        if f is None:
            return False
        c, r, scale = (self.x, self.y)[1 - part], self.r, _F(2, 1) * _F(2) ** (g.b - self.w)
        # (this part of the line lies within 2^(1/2) r of the centre)
        lo, hi = _value(f, (c - r) * scale), _value(f, (c + r) * scale)
        return lo * hi <= 0

    def rounded(self, F, e):
        """The two parts of z 2^e, rounded in the field F."""
        return self._part(F, 0, e), (0, 0) if self.real else self._part(F, 1, e)

    def _part(self, F, part, e):
        w = max(self.w or self.g.b, F.p + 32)
        first = True
        while True:
            d = self.at(w)
            c, r, s = d[part], d[2], e + self.g.b - w
            t = F.ball(c, r, s)
            if t is not None:
                return t
            if not first:
                # (the one number inside where the rounding changes)
                if abs(c) <= r:
                    q = _F(0)
                else:
                    m, k = _edge(F, c, r, s)
                    q = m * _F(2) ** (k - e)
                if self._on_line(part, q):
                    return F.round(q.numerator, q.denominator, e)
            first = False
            w *= 2
            _admit("Rounding an eigenvalue of this matrix", 4 * len(self.g.re), w)


class _Zero:
    """The root 0."""
    real = True

    def conjugates(self, gaussian):
        return 2 if gaussian else 1

    fewer_conjugates = conjugates

    def __init__(self, b):
        self.g, self.w = _Poly([0, 1], None, b), None

    def at(self, w):
        return 0, 0, 0

    def rounded(self, F, e):
        return (0, 0), (0, 0)


# ------------------------------------------------------------------ enclosures from approximate eigenvectors
#
# van der Hoeven and Mourrain, Efficient certification of numeric solutions to
# eigenproblems (2017); Rump, Verification methods, Acta Numerica 19 (2010);
# Gershgorin's theorem.  With X near the eigenvectors of A, R near X^-1, and
# L = diag(l_j) near the eigenvalues, let G = I - R X and E = R (A X - X L).
# When |G| < 1, X is regular and
#     X^-1 A X = L + H,  H = (I - G)^-1 E,  |H_ij - E_ij| <= g_i c_j/(1 - max g)
# with g_i the row sums of |G| and c_j the largest |E_kj| of column j.
# X, R, L are exact integers over powers of 2; products are exact, and each
# shift or division after them adds its rounding error to the bounds.

def _matmul(p, q):
    """The product of integer matrices, pairs of a real and an imaginary part (or None)."""
    from _sagebrush_lib import linalg
    (a, b), (c, d) = p, q
    if b is None and d is None:
        return linalg.matmul(a, c), None
    if b is None or d is None:
        return (linalg.matmul(a, c), linalg.matmul(a, d)) if b is None else (linalg.matmul(a, c), linalg.matmul(b, c))
    add = lambda s, t: [[x + y for x, y in zip(u, v)] for u, v in zip(s, t)]
    r, s, t = linalg.matmul(a, c), linalg.matmul(b, d), linalg.matmul(add(a, b), add(c, d))
    return ([[x - y for x, y in zip(u, v)] for u, v in zip(r, s)],
            [[z - x - y for x, y, z in zip(u, v, w)] for u, v, w in zip(r, s, t)])


def _shifted(p, k):
    """The parts times 2^k, rounded down."""
    if not k:
        return p
    cut = (lambda t: [[x << k for x in r] for r in t]) if k > 0 else (lambda t: [[x >> -k for x in r] for r in t])
    return cut(p[0]), None if p[1] is None else cut(p[1])


def _apart(x, y):
    """A lower bound of |x + y I| (181/256 < 1/sqrt 2), without a root."""
    x, y = abs(x), abs(y)
    return max(x, y, (x + y) * 181 >> 8)


class _Similar:
    """X^-1 A X = L + H for A = (a + b I)/2^size.

    For a complex A, X and R are pairs of integer matrices.  For a real A
    they are real: the columns are first the real eigenvectors, k of them,
    then the real parts u and then the imaginary parts v of one u + v I from
    each of the m pairs of conjugate ones.  So the products are real, and
    only the entries of E and G are turned into those for u + v I, u - v I.

    A is 2^zoom times the given matrix with row i divided and column i
    multiplied by 2^scale[i], which leaves the eigenvalues as they are."""

    def __init__(self, a, b, size, scale, zoom, k, X, R, L, wx, wr, wl, wv):
        self.a, self.b, self.size, self.scale, self.zoom, self.n, self.k = a, b, size, scale, zoom, len(a), k
        self.m = 0 if b is not None else (len(a) - k) // 2
        self.X, self.R, self.L, self.wx, self.wr, self.wl, self.wv = X, R, L, wx, wr, wl, wv

    @classmethod
    def start(cls, a, b, size):
        """From numpy's eigenvectors; None when these are of no use."""
        n = len(a)
        try:
            import numpy as np
            inv = getattr(np.linalg, "_inv_rounded", np.linalg.inv)     # (NumPy itself, in the Python package, has no such name)
            a, b, size, shifts, zoom = _balanced(np, a, b, size)
            scale = 1 << size
            A = np.array([[x / scale for x in r] for r in a])
            k = n
            if b is not None:
                # (the eigenvalues of A + I have positive imaginary parts, their
                # conjugates negative ones: both are those of the real form)
                B = np.array([[x / scale for x in r] for r in b]) + np.eye(n)
                w, V = np.linalg.eig(np.vstack([np.hstack([A, -B]), np.hstack([B, A])]))
                keep = [j for j, z in enumerate(w.tolist()) if complex(z).imag > 0]
                if len(keep) != n:
                    return None
                w, V = w[keep] - 1j, V[:, keep]
                P = V[:n] + 1j * V[n:]
                P = P / np.sqrt((P.real ** 2 + P.imag ** 2).sum(axis=0))
                X = P.real, P.imag
                Q = inv(np.vstack([np.hstack([X[0], -X[1]]), np.hstack([X[1], X[0]])]))
                R = Q[:n, :n], Q[n:, :n]
            elif all(a[i][j] == a[j][i] for i in range(n) for j in range(i)):
                w, V = np.linalg.eigh(A)
                X, R = (V, None), (V.T, None)
            else:
                w, V = np.linalg.eig(A)
                zs = [complex(z) for z in w.tolist()]
                order = [[j for j, z in enumerate(zs) if t(z.imag)] for t in (lambda y: y == 0, lambda y: y > 0)]
                k = len(order[0])
                if k + 2 * len(order[1]) != n:
                    return None
                if k < n:
                    V = np.hstack([V.real[:, order[0]], V.real[:, order[1]], V.imag[:, order[1]]])
                    w = np.array([zs[j] for j in order[0] + order[1]] + [zs[j].conjugate() for j in order[1]])
                X, R = (V, None), (inv(V), None)
            gaps = np.abs(w.reshape(n, 1) - w.reshape(1, n)) + np.eye(n)
            top = max(float(np.abs(t).max()) for t in R if t is not None)
            if not float(gaps.min()) > 1e-13 or not top < 1e15:
                return None
            wr = 52 - max(0, _math.frexp(top)[1])
            fixed = lambda t, s: None if t is None else np.rint(t * 2.0 ** s).astype(np.int64).tolist()
            L = [(int(z.real * 2.0 ** 52), int(z.imag * 2.0 ** 52)) for z in map(complex, w.tolist())]
            X, R = tuple(fixed(t, 52) for t in X), tuple(fixed(t, wr) for t in R)
        except (ImportError, ArithmeticError, NotImplementedError, TypeError, ValueError):
            return None
        return cls(a, b, size, shifts, zoom, k, X, R, L, 52, wr, 52, 112)

    def _times_diagonal(self):
        """X L, over 2^(wx + wl)."""
        (X, Y), k, m = self.X, self.k, self.m
        xs, ys = [x for x, _ in self.L], [y for _, y in self.L]
        if self.b is not None:
            return ([[p * x - q * y for p, q, x, y in zip(r, s, xs, ys)] for r, s in zip(X, Y)],
                    [[p * y + q * x for p, q, x, y in zip(r, s, xs, ys)] for r, s in zip(X, Y)])
        if not m:
            return [[p * x for p, x in zip(r, xs)] for r in X], None
        # A (u + v I) = (x + y I)(u + v I)
        x0, x1, y1 = xs[:k], xs[k:k + m], ys[k:k + m]
        return [[p * x for p, x in zip(r, x0)] + [u * x - v * y for u, v, x, y in zip(r[k:k + m], r[k + m:], x1, y1)]
                + [u * y + v * x for u, v, x, y in zip(r[k:k + m], r[k + m:], x1, y1)] for r in X], None

    def _complex_rows(self, M):
        """The rows (real, imaginary parts) of the matrix M for the complex
        eigenvectors; for a real A twice the entries, and of two conjugate
        rows only the first."""
        if self.b is not None:
            return list(zip(*M))
        M, k, m = M[0], self.k, self.m
        if not m:
            return [([2 * x for x in r], None) for r in M]
        out = []
        for r in M[:k]:
            u, v = [2 * x for x in r[k:k + m]], [2 * x for x in r[k + m:]]
            out.append(([2 * x for x in r[:k]] + u + u, [0] * k + v + [-x for x in v]))
        for p, q in zip(M[k:k + m], M[k + m:]):
            pu, pv, qu, qv = p[k:k + m], p[k + m:], q[k:k + m], q[k + m:]
            out.append((p[:k] + [x + y for x, y in zip(pu, qv)] + [x - y for x, y in zip(pu, qv)],
                        [-x for x in q[:k]] + [y - x for x, y in zip(qu, pv)] + [-x - y for x, y in zip(qu, pv)]))
        return out

    def _real_rows(self, rows):
        """The inverse of _complex_rows, without its factor 2."""
        if self.b is not None:
            return [r for r, _ in rows], [s for _, s in rows]
        k, m = self.k, self.m
        if not m:
            return [r for r, _ in rows], None
        top, first, second = [], [], []
        for i, (r, s) in enumerate(rows):
            ru, rv, su, sv = r[k:k + m], r[k + m:], s[k:k + m], s[k + m:]
            if i < k:
                top.append(r[:k] + ru + su)
            else:
                first.append([2 * x for x in r[:k]] + [x + y for x, y in zip(ru, rv)] + [x - y for x, y in zip(su, sv)])
                second.append([-2 * x for x in s[:k]] + [-x - y for x, y in zip(su, sv)] + [x - y for x, y in zip(ru, rv)])
        return top + first + second, None

    def _both(self, t):
        """The larger of the bounds of two conjugate columns, for each column."""
        k, m = self.k, self.m
        if not m:
            return t
        u = [max(x, y) for x, y in zip(t[k:k + m], t[k + m:])]
        return t[:k] + u + u

    def certify(self):
        """Whether each disc of centre self.at[j] and radius self.rad[j], over
        2^self.w, holds exactly one eigenvalue, also when it is three times as
        large.  Then self.F is the first order term of the eigenvectors X (I +
        F), and self.off[j] bounds the error of each entry of F's column j."""
        n, k, m, wv = self.n, self.k, self.m, self.wv
        half, gauss = int(self.b is None), 1 if self.b is None else 2
        w = self.w = wv + half
        d = max(self.size, self.wl)
        P, Q = _shifted(_matmul((self.a, self.b), self.X), d - self.size), _shifted(self._times_diagonal(), d - self.wl)
        V = tuple(None if p is None else [[x - y for x, y in zip(r, s)] for r, s in zip(p, q)] for p, q in zip(P, Q))
        E = _shifted(_matmul(self.R, _shifted(V, wv - self.wx - d)), -self.wr)
        S = _matmul(self.R, self.X)
        one = 1 << (self.wr + self.wx)
        G = [[-x for x in r] for r in S[0]], S[1] and [[-x for x in r] for r in S[1]]
        for i in range(n):
            G[0][i][i] += one
        self.G = G = _shifted(G, wv - self.wr - self.wx)
        # the errors of E: 1 for each part of V, times the row sums of |R|, and 1 for each part of E
        size = [sum(map(abs, r)) + (sum(map(abs, s)) if s else 0) for r, s in zip(self.R[0], self.R[1] or [None] * n)]
        self.spread = max(size) >> self.wr
        err = [(gauss * x >> self.wr) + 1 + gauss for x in size]
        if half:
            err = [2 * (err[i] + (err[i + m] if i >= k else err[i])) for i in range(k + m)]
        rows = self._complex_rows(E)
        real = rows[0][1] is None
        one = 1 << w
        g = [sum(map(abs, r)) + (sum(map(abs, s)) if s else 0) + 4 * n for r, s in self._complex_rows(G)]
        low = one - max(g)
        if low <= one >> 1:
            return False
        xs, ys = [x << (w - self.wl) for x, _ in self.L], [y << (w - self.wl) for _, y in self.L]
        for i, (r, s) in enumerate(rows):
            xs[i] += r[i]
            if not real:
                ys[i] += s[i]
            if i >= k and half:
                xs[i + m], ys[i + m] = xs[i], -ys[i]
        self.at = list(zip(xs, ys))
        # h bounds |E_ij|, q bounds |H_ij - E_ij|
        h = [[abs(x) + e for x in r] if real else [abs(x) + abs(y) + e for x, y in zip(r, s)] for (r, s), e in zip(rows, err)]
        top = self._both([max(c) for c in zip(*h)])
        q = [[t * c // low + 1 + e for c in top] for t, e in zip(g, err)]
        # s_i: the row sums of |H| without the part of E_ii, which the centre has
        s = [sum(u) - u[i] + sum(v) for i, (u, v) in enumerate(zip(h, q))]
        r = [2 * x for x in s]
        r += r[k:k + m]
        # Row j times t and column j by t: the disc j shrinks with t < 1, the
        # disc i grows by at most |H_ij|/t.  They stay disjoint when t >=
        # |H_ij|/(|l_i - l_j| - r_i - r_j) for all i, and then an eigenvector
        # with j-th coordinate 1 has all others at most t.
        t, F, gaps = [0] * n, [], []
        for i, (u, v) in enumerate(zip(h, q)):
            x, y, ri = xs[i], ys[i], r[i]
            dx = [z - x for z in xs]
            if real:
                gap = [abs(z) - ri - e for z, e in zip(dx, r)]
            else:
                dy = [z - y for z in ys]
                gap = [_apart(p, o) - ri - e for p, o, e in zip(dx, dy, r)]
            gap[i] = one
            if min(gap) <= 0:
                return False
            gaps.append(gap)
            new = [((p + o) << w) // z + 1 for p, o, z in zip(u, v, gap)]
            new[i] = 0
            t = [p if p > o else o for p, o in zip(t, new)]
            a, b = rows[i]
            if real:
                dx[i] = one
                f, o = [(p << w) // z for p, z in zip(a, dx)], None
                f[i] = 0
            else:
                z = [p * p + o * o for p, o in zip(dx, dy)]
                z[i] = 1
                f = [((p * c + o * d) << w) // e for p, o, c, d, e in zip(a, b, dx, dy, z)]
                o = [((o * c - p * d) << w) // e for p, o, c, d, e in zip(a, b, dx, dy, z)]
                f[i] = o[i] = 0
            F.append((f, o))
        t = self._both(t)
        if max(t) >= one:
            return False
        full = lambda c: c + c[k:k + m]
        s, own = full(s), full([v[i] for i, v in enumerate(q)])
        self.rad = [v + (e * z >> w) + 1 for v, e, z in zip(own, t, s)]
        if any(3 * x >= y for x, y in zip(self.rad, r)):
            return False
        # (l_i - z) f_i + H_ij + sum of H_ik f_k = 0 for the coordinates f of an
        # eigenvector with f_j = 1 and its eigenvalue z
        off = [0] * n
        for i, (v, gap) in enumerate(zip(q, gaps)):
            ri = r[i]
            new = [((c + (e * (ri + rj) >> w) + 1) << w) // z for c, e, rj, z in zip(v, t, r, gap)]
            new[i] = 0
            off = [p if p > o else o for p, o in zip(off, new)]
        self.off = [x + 4 for x in self._both(off)]
        self.F = self._real_rows(F)
        self._better = None
        return True

    def better(self):
        """(X (I + F), bounds of the errors of the eigenvectors' entries), over 2^w."""
        if self._better is None:
            (X, Y), wx, w, k = self.X, self.wx, self.w, self.k
            P = _matmul(self.X, self.F)
            join = lambda p, q: None if p is None else [[((x << w) + y) >> wx for x, y in zip(r, s)] for r, s in zip(p, q)]
            if Y is not None:
                size = max(sum(map(abs, r)) + sum(map(abs, s)) for r, s in zip(X, Y))
            else:
                size = max(sum(map(abs, r[:k])) + 2 * sum(map(abs, r[k:])) for r in X)
            self._better = (join(X, P[0]), join(Y, P[1])), [(size * e >> wx) + 3 for e in self.off]
        return self._better

    def digits(self):
        """The bits of the eigenvectors' entries that are certain."""
        return self.w - max(self.better()[1]).bit_length()

    def next(self, need):
        """The next approximation, from X (I + F), with about twice the bits
        but not many more than need; None when it can't be certified."""
        have = min(self.digits(), need // 2 + self.n.bit_length()) + 8
        w, wr, R, F = self.w, self.wr, self.R, self.F
        # (I + F)^-1 (I - G)^-1 R, up to second order
        C = tuple(None if p is None else [[x - y for x, y in zip(r, s)] for r, s in zip(p, q)] for p, q in zip(_shifted(self.G, w - self.wv), F))
        P = _matmul(C, R)
        R = tuple(None if p is None else [[((x << w) + y) >> (w + wr - have) for x, y in zip(r, s)] for r, s in zip(p, q)] for p, q in zip(R, P))
        L = [(x >> (w - have), y >> (w - have)) for x, y in self.at]
        k, m = self.k, self.m
        if m:
            L[k + m:] = [(x, -y) for x, y in L[k:k + m]]
        new = _Similar(self.a, self.b, self.size, self.scale, self.zoom, k, _shifted(self.better()[0], have - w), R, L, have, have, have, 2 * have + self.spread.bit_length() + 8)
        if not new.certify():
            return None
        # (its disc j lies in the double of the old disc j, so it has the same eigenvalue)
        s = new.w - w
        up = (lambda x: x << s) if s >= 0 else (lambda x: x >> -s)
        for (x, y), r, (u, v), e in zip(self.at, self.rad, new.at, new.rad):
            if _size(u - up(x), v - up(y)) + 4 + e > up(2 * r):
                return None
        return new

    def vector(self, j):
        """The j-th eigenvector of the given matrix: [(real, imaginary part)],
        up to a power of 2 over 2^w, and the bounds of their errors."""
        (X, Y), err = self.better()
        k, m, up = self.k, self.m, self.scale
        if Y is not None:
            v = [(r[j], s[j]) for r, s in zip(X, Y)]
        elif j < k:
            v = [(r[j], 0) for r in X]
        elif j < k + m:
            v = [(r[j], r[j + m]) for r in X]
        else:
            v = [(r[j - m], -r[j]) for r in X]
        return [(x << e, y << e) for (x, y), e in zip(v, up)], [err[j] << e for e in up]


def _balanced(np, a, b, size):
    """(a', b', size', d, z): (a' + b' I)/2^size', of row sums below 1, is
    exactly 2^z (a + b I)/2^size with row i divided and column i multiplied by 2^d[i].  The sums of row i and
    column i outside the diagonal come within a factor of about 4 of each other
    (Parlett and Reinsch, Balancing a matrix, Numer. Math. 13 (1969) 293-304)."""
    n, one, d = len(a), 1 << size, [0] * len(a)
    M = np.array([[abs(x) / one for x in r] for r in a])
    if b is not None:
        M = M + np.array([[abs(x) / one for x in r] for r in b])
    M[np.arange(n), np.arange(n)] = 0.0
    for _ in range(12):
        rows, columns = M.sum(axis=1).tolist(), M.sum(axis=0).tolist()
        if all(not r or not c or 0.25 <= r / c <= 4 for r, c in zip(rows, columns)):
            break
        for i in range(n):
            r, c = float(M[i].sum()), float(M[:, i].sum())
            if r > 0 and c > 0 and not 0.25 <= r / c <= 4:
                e = round((_math.log2(r) - _math.log2(c)) / 2)
                d[i] += e
                M[i] = M[i] * 2.0 ** -e
                M[:, i] = M[:, i] * 2.0 ** e
    if not any(d):
        return a, b, size, d, 0
    low = min(d)
    d = [e - low for e in d]
    more = max(d[i] - d[j] for i in range(n) for j in range(n) if a[i][j] or b and b[i][j])
    cut = lambda t: None if t is None else [[x << (more + d[j] - d[i]) if x else 0 for j, x in enumerate(r)] for i, r in enumerate(t)]
    a, b = cut(a), cut(b)
    own = max(sum(map(abs, r)) + (sum(map(abs, b[i])) if b else 0) for i, r in enumerate(a)).bit_length()
    return a, b, own, d, size + more - own


class _Block:
    """An irreducible diagonal block of the matrix, all of whose eigenvalues
    are simple, with their discs self.roots; None from start() when that isn't certified."""

    def __init__(self, a, b, size, state):
        self.a, self.b, self.size, self.state = a, b, size, state
        n = len(a)
        lower = [(i, j) for i in range(n) for j in range(i + 1)]
        same = lambda t, sign: t is None or all(t[i][j] == sign * t[j][i] for i, j in lower)
        # (a Hermitian matrix has real eigenvalues, I times one imaginary ones)
        self.hermitian, self.skew = same(a, 1) and same(b, -1), same(a, -1) and same(b, 1)
        self._poly, self.rounds = None, 0
        self.roots = [_Disc(self, j) for j in range(n)]
        self._place()

    @classmethod
    def start(cls, a, b, size):
        s = _Similar.start(a, b, size)
        return cls(a, b, size, s) if s is not None and s.certify() else None

    def poly(self):
        if self._poly is None:
            self._poly = _Poly(*_charpoly(self.a, self.b), self.size)
        return self._poly

    def _place(self):
        s = self.state
        for root, (x, y), r in zip(self.roots, s.at, s.rad):
            w = s.w + s.zoom
            if root.w is None or r << max(0, root.w - w) < root.r << max(0, w - root.w):
                root.w, root.x, root.y, root.r = w, 0 if self.skew else x, 0 if self.hermitian else y, r

    def refine(self, p):
        """Smaller discs, for 2p bits, then 4p and 8p; False when there are none."""
        self.rounds += 1
        new = self.state.next(p << self.rounds) if self.rounds < 4 else None
        if new is None:
            return False
        self.state = new
        self._place()
        return True


class _Disc(_Root):
    """An eigenvalue in a disc; its polynomial is only computed when needed."""

    def __init__(self, block, j):
        s = block.state
        self.block, self.w = block, None
        self.real = block.hermitian or block.b is None and j < s.k

    @property
    def g(self):
        return self.block.poly()

    def _degree(self):
        return len(self.block.a)

    def at(self, w):
        if w > self.w:
            return _Root.at(self, w)
        k = self.w - w
        return self.x >> k, self.y >> k, (self.r >> k) + (2 if k else 0)

    def _part(self, F, part, e):
        if self.block.skew and not part:
            return 0, 0
        while True:
            c, r = (self.x, self.y)[part], self.r
            t = F.ball(c, r, e + self.block.size - self.w)
            if t is not None:
                return t
            # (a small disc around half an integer: likely that number, which
            # no refinement decides)
            k = self.w - self.block.size - 1
            if k > r.bit_length() + 16 and (c + r) % (1 << k) <= 2 * r or not self.block.refine(F.p):
                return _Root._part(self, F, part, e)


# ------------------------------------------------------------------ eigenvalues and eigenvectors

class _DiagonalRoot:
    """A diagonal entry of a triangular matrix, already exact."""

    def __init__(self, i, x, y):
        self.i, self.x, self.y, self.real = i, x, y, not y[0]

    def rounded(self, F, shift):
        return tuple(F.round(m, 1, e + shift) for m, e in (self.x, self.y))


def _normalized_part(F, x, norm2):
    """x / sqrt(norm2), by exact comparisons of squares. Find a guard
    digit and keep a sticky bit so that the field decides ties and signs."""
    if not x:
        return 0, 0
    square = x * x

    def top(t):
        m, e = t.terms[0]
        return m.bit_length() + e
    # Each positive sum with leading bit at h-1 lies in (2^(h-2), 2^(h+1)).
    # The lower bound on the quotient gives at least p+1 significant bits.
    e = (top(square) - top(norm2) - 3) // 2 - F.p

    def compare(k):
        return (square - norm2 * _Terms([(k * k, 2 * e)])).sign()
    lo, hi = 0, 1 << (F.p + 4)
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if compare(mid) >= 0:
            lo = mid
        else:
            hi = mid
    return F.ball(x.sign() * (2 * lo + int(compare(lo) != 0)), 0, e - 1)


def _triangular_vectors(rows, roots, left, F):
    """Column i of adj(A - lambda_i I) is nonzero for a simple diagonal
    root. Its phase is fixed by its first nonzero entry."""
    if left:
        rows = list(zip(*rows))
    out = []
    for root, _ in roots:
        i = root.i
        z = rows[i][i]
        minor = [[x - z if j == k else x for k, x in enumerate(r)]
                 for j, r in enumerate(rows) if j != i]
        v = []
        for j in range(len(rows)):
            if minor:
                t = _expansion([r[:j] + r[j + 1:] for r in minor])
            else:
                t = _Pair(_Terms([(1, 0)]), _Terms([]))
            v.append(-t if t and j % 2 else t)
        first = next(t for t in v if t)
        phase = _Pair(first.x, -first.y)
        v = [t * phase if t else _Pair(_Terms([]), _Terms([])) for t in v]
        norm2 = sum((t.x * t.x + t.y * t.y for t in v), _Terms([]))
        out.append([(_normalized_part(F, t.x, norm2), _normalized_part(F, t.y, norm2)) for t in v])
    return out


class Eigen:
    """The eigenvalue problem of the exact stored entries of a square matrix
    over RealField(p) or ComplexField(p).  self.roots holds [(root, multiplicity)].

    EXAMPLES::

        sage: from _sage_realmat import Eigen  # sagebrush only
        sage: [e for r, e in Eigen(matrix(RR, 3, [2, 1, 0, 0, 2, 0, 0, 0, 5])).roots]  # sagebrush only
        [1, 2]
        sage: A = matrix(RR, 20, 20, lambda i, j: min(i, j) + 1)  # (its eigenvalues are 1/(4 sin(t)^2))
        sage: E = Eigen(A)  # sagebrush only
        sage: len(E.roots), all(r.real for r, _ in E.roots)  # sagebrush only
        (20, True)
        sage: A.eigenvalues()[0], 1/(4*sin(RR(39*pi/82))^2)
        (0.251473581905183282, 0.251473581905183)
    """

    def __init__(self, M):
        n = self.n = M.nrows()
        F = _Field(M._base)
        re, im = _finite(F, M._rows, "an eigenvalue")
        self.triangular = None
        entries = (t for r in re + (im or []) for t in r)
        if _is_far(F, [entries], None):
            # Acyclic off-diagonal support means triangular up to permutation.
            rows = _Far(F, re, im or [[(0, 0)] * n for _ in re]).rows
            reach = _reach(rows, None)
            if all(not ((reach[i] >> j) & (reach[j] >> i) & 1) for i in range(n) for j in range(i)):
                self.triangular, self.e = rows, 0
                roots = {}
                for i in range(n):
                    key = re[i][i], im[i][i] if im else (0, 0)
                    root, count = roots.get(key, (_DiagonalRoot(i, *key), 0))
                    roots[key] = root, count + 1
                self.roots = list(roots.values())
                return
        self.e, t = _scaled(re + (im or []))
        a, b = self.a, self.b = t[:n], t[n:] or None
        h = max((sum(map(abs, r)) + (sum(map(abs, b[i])) if b else 0) for i, r in enumerate(a)), default=0)
        _check_exact(n, h.bit_length())
        self.size = h.bit_length() + 1
        self.roots, self.blocks, self._char = [], None, None
        if not n or n >= _REFINED and self._enclose():
            return
        starts = self._doubles()
        w = F.p + 64 + 2 * n
        for cr, ci, e in _squarefree_parts(*self.char):
            if not cr[0] and not (ci and ci[0]):
                self.roots.append((_Zero(self.size), e))
                cr, ci = cr[1:], ci[1:] if ci else None
            if len(cr) > 1:
                self.roots.extend((r, e) for r in _Poly(cr, ci, self.size).isolate(starts, w))

    @property
    def char(self):
        if self._char is None:
            if self.blocks and len(self.blocks[0].roots) == self.n:
                g = self.blocks[0].poly()
                self._char = g.re, g.im
            else:
                self._char = _charpoly(self.a, self.b)
        return self._char

    def _enclose(self):
        """The roots by _Similar, block by block of the block triangular form;
        False when some of them aren't certainly simple (those of blocks of
        size 1 are known exactly, and may be equal)."""
        a, b, n = self.a, self.b, self.n
        self.reach = _reach(a, b)
        blocks, exact, seen = [], {}, 0
        for i in range(n):
            if seen >> i & 1:
                continue
            own = [j for j in range(i, n) if self.reach[i] >> j & 1 and self.reach[j] >> i & 1]
            seen |= sum(1 << j for j in own)
            if len(own) == 1:
                exact.setdefault((a[i][i], b[i][i] if b else 0), []).append(i)
                continue
            part = lambda t: None if t is None else [[t[j][l] for l in own] for j in own]
            x, y = part(a), part(b)
            block = _Block.start(x, y if y and any(map(any, y)) else None, self.size)
            if block is None:
                return False
            blocks.append((block, own))
        roots, where = [], []
        for (x, y), own in exact.items():
            g = _Poly([-x, 1], [-y, 0] if y else None, self.size)
            roots.append((_Root(g, None, 0, 0, 0, not y) if x or y else _Zero(self.size), len(own)))
            where.append(own[0])
        for block, own in blocks:
            roots.extend((r, 1) for r in block.roots)
            where.extend([own[0]] * len(own))
        # (over no more bits than the discs have: more would need the polynomials)
        w = min((r.w for block, _ in blocks for r in block.roots), default=self.size + 128)
        if (exact or len(blocks) > 1) and not _separate([r for r, _ in roots], w):
            return False
        self.roots, self.where, self.blocks = roots, where, [block for block, _ in blocks]
        return True

    def _refined(self, left, F):
        """The eigenvectors as in vectors(), None for those not decided here."""
        n, out = self.n, [None] * self.n
        whole = self.blocks[0] if len(self.blocks) == 1 and len(self.blocks[0].roots) == n else None
        if whole and not left:
            state, order = whole.state, range(n)
        else:
            flip = lambda t: t if t is None or not left else [list(r) for r in zip(*t)]
            state = _Similar.start(flip(self.a), flip(self.b), self.size)
            order = state is not None and state.certify() and _matched(state, [r for r, _ in self.roots])
            if not order:
                return out
        # (an entry outside the blocks that lead to that of the eigenvalue is 0)
        reach = self.reach
        zeros = [{i: True for i in range(n) if not (reach[k] >> i if left else reach[i] >> k) & 1} for k in self.where]
        need, last = F.p + 2 * n.bit_length() + 24, 4 * F.p + 2 * self.size + 2 * n.bit_length() + 80
        proof = [_Proof(n, self.size, r, self.b is not None) for r, _ in self.roots]
        todo, more = list(range(n)), 0
        for _ in range(8):
            rest = []
            for j in todo:
                root, zero = self.roots[order[j]][0], dict(zeros[order[j]])
                v, err = state.vector(j)
                small = [i for i, (x, y) in enumerate(v) if i not in zero and _size(x, y) <= err[i]]
                zero.update((i, False) for i in range(n) if i not in zero)
                for i in small:
                    del zero[i]
                first = next(i for i in range(n) if not zero.get(i))
                if first in zero and _size(*v[first]) > 16 * err[first] and not small:
                    v = _normalized(n, root.real and self.b is None, v, err, first, zero, F, state.w, proof[order[j]])
                    out[order[j]] = v if type(v) is list else None
                # (what is still so near 0 is likely 0, which no refinement decides)
                if out[order[j]] is None and not ((small or proof[order[j]].bits(0) <= _PROOF_BITS) and state.digits() > 2 * need):
                    rest.append(j)
            todo, have = rest, state.digits()
            if not todo or have > last:
                break
            goal = next(t for t in (need, 2 * need, last + 16) if have < t)
            state = state.next(goal + more)
            if state is None:
                break
            # (close eigenvalues cost more bits than next() reckons with)
            more = max(more, goal + 16 - state.digits())
            if whole and not left:
                whole.state = state
        return out

    def _doubles(self):
        """Eigenvalues in double precision, over 2^size: where Newton's
        iteration starts.  Nothing depends on their accuracy."""
        sa, k = _sa(), 1 << self.size
        rows = self.a if self.b is None else _real_form(self.a, self.b)
        try:
            zs = [complex(z) for z in sa.matrix(sa.RDF, [[x / k for x in r] for r in rows]).eigenvalues()]
        except (ImportError, ArithmeticError, NotImplementedError, TypeError, ValueError):
            return []  # (without NumPy too: _Poly.isolate finds its own starts)
        return [z for z in zs if abs(z) < 1]

    def vectors(self, left, F):
        """For each root, in the order of self.roots, the eigenvector of
        2-norm 1 whose first nonzero entry is positive, as parts rounded in F.
        All roots must be simple.

        Each part is the exact one, rounded once.  An exact 0 or a tie of the
        rounding is proved with B bits (see _Proof) while B is at most 8192 (_PROOF_BITS),
        so always for small matrices.  Beyond that, a part not decided with
        an error below 2^-(4p + 64 + 2h) of the entry's modulus, h the bits of
        the matrix's integer entries' row sums, is the value of its
        approximation, 0 when 0 is within the error."""
        if self.triangular is not None:
            return _triangular_vectors(self.triangular, self.roots, left, F)
        a, b, n = self.a, self.b, self.n
        done = [None] * n if self.blocks is None else self._refined(left, F)
        if left:
            a, b = [list(r) for r in zip(*a)], None if b is None else [list(r) for r in zip(*b)]
        out, families = [], {}
        for (root, _), v in zip(self.roots, done):
            k = 0
            while v is None:
                if k not in families:
                    families[k] = _Family(a, b, self.char, self._start(k), self.size)
                v = families[k].vector(root, F)
                k += 1
            out.append(v)
        return out

    def _start(self, k):
        n = self.n
        if k == 0:
            return [(7 * i * i + 3 * i) % 31 + 1 for i in range(n)]
        return [int(i == k - 1) for i in range(n)]


class _Family:
    """The columns v(z) = adj(z - A) s, polynomials in z with (A - z) v(z) =
    -chi(z) s: an eigenvector at every root z of chi where v(z) isn't 0."""

    def __init__(self, a, b, char, s, size):
        n = len(a)
        cr, ci = char
        self.n, self.size, self.char = n, size, char
        self.gaussian = b is not None
        v, u = list(s), [0] * n if b is not None else None
        table = [(v, u)]
        for i in range(n - 1, 0, -1):
            if b is None:
                v = [sum(map(_mul, r, v)) + cr[i] * x for r, x in zip(a, s)]
            else:
                c = ci[i] if ci else 0
                v, u = ([sum(map(_mul, r, v)) - sum(map(_mul, q, u)) + cr[i] * x for r, q, x in zip(a, b, s)],
                        [sum(map(_mul, r, u)) + sum(map(_mul, q, v)) + c * x for r, q, x in zip(a, b, s)])
            table.append((v, u))
        table.reverse()
        # per component: the coefficients, constant first
        self.re = [[t[0][j] for t in table] for j in range(n)]
        self.im = [[t[1][j] for t in table] for j in range(n)] if b is not None else [None] * n
        self._fixed, self._common = {}, {}

    def fixed(self, w):
        if w not in self._fixed:
            shifts = [w - self.size * (self.n - 1 - i) for i in range(self.n)]
            cut = lambda cs: None if cs is None else [c << s if s >= 0 else c >> -s for c, s in zip(cs, shifts)]
            rows = [(cut(r), cut(s)) for r, s in zip(self.re, self.im)]
            slopes = [sum(i * (abs(c) + (abs(s[i]) if s else 0) + 2) for i, c in enumerate(r)) for r, s in rows]
            self._fixed[w] = rows, slopes
        return self._fixed[w]

    def values(self, root, w):
        """The components at the root, over 2^w, and one bound for their errors."""
        x, y, r = root.at(w)
        rows, slopes = self.fixed(w)
        out = []
        for re, im in rows:
            p = q = 0
            if im is None and not y:
                for c in reversed(re):
                    p = (p * x >> w) + c
            else:
                for i in reversed(range(self.n)):
                    p, q = ((p * x - q * y) >> w) + re[i], ((p * y + q * x) >> w) + (im[i] if im else 0)
            out.append((p, q))
        return out, 4 * (self.n + 1) + (r * max(slopes) >> w) + 1

    def is_zero(self, j, root):
        """Whether the j-th component is exactly 0 at the root."""
        if root.g.n == 1 and root.w is None:
            x, y = -root.g.re[0], -root.g.im[0] if root.g.im else 0
            p = q = 0
            for c, d in zip(reversed(self.re[j]), reversed(self.im[j] or [0] * self.n)):
                p, q = p * x - q * y + c, p * y + q * x + d
            return not p and not q
        key = j, id(root.g)
        if key not in self._common:
            f = _polynomial(self.re[j], self.im[j])
            g = _polynomial(root.g.re, root.g.im if root.g.im or not self.gaussian else [0] * (root.g.n + 1))
            if f == 0:
                self._common[key] = True
            else:
                h = f.gcd(g)
                self._common[key] = False if h.degree() < 1 else True if h.degree() == g.degree() else \
                    (_Poly(*_coefficients(h), self.size), _Poly(*_coefficients(g // h), self.size))
        t = self._common[key]
        if t is True or t is False:
            return t
        w = 256
        while True:
            _admit("Telling an entry of an eigenvector from 0", 4 * self.n, w)
            x, y, r = root.at(w)
            for g, answer in zip(t, (False, True)):
                if not g.may_vanish(x, y, r, w):
                    return answer
            w *= 2

    def vector(self, root, F):
        """The normalized eigenvector at the root, or None when v is 0 there."""
        n, p = self.n, F.p
        w, zero, tries, proof = p + 64 + 4 * n, {}, 0, _Proof(n, self.size, root, self.gaussian)
        while True:
            _admit("Enclosing an eigenvector of this matrix", 4 * self.n ** 2, w)
            vs, err = self.values(root, w)
            first = None
            for j, (x, y) in enumerate(vs):
                if _size(x, y) > err:
                    zero[j] = False
                elif j not in zero and tries > 1:
                    zero[j] = self.is_zero(j, root)
                if first is None and not zero.get(j, False):
                    first = j
            tries += 1
            if len(zero) == n and all(zero.values()):
                return None
            size = _size(*vs[first])
            if size > 16 * (n + 2) * err:
                t = _normalized(n, root.real and not self.gaussian, vs, [err] * n, first, zero, F, w, proof)
                if type(t) is list:
                    return t
                if t is not None:
                    w = t
                    continue
            w *= 2


def _reach(a, b):
    """For each i the set, as bits, of all j with a path of nonzero entries from i to j."""
    n = len(a)
    if b is None:
        out = [sum(1 << j for j, x in enumerate(r) if x) | 1 << i for i, r in enumerate(a)]
    else:
        out = [sum(1 << j for j, x in enumerate(r) if x or b[i][j]) | 1 << i for i, r in enumerate(a)]
    for k in range(n):
        t = out[k]
        out = [x | t if x >> k & 1 else x for x in out]
    return out


def _separate(roots, w):
    """Whether the discs of twice the radius are disjoint."""
    discs = sorted(r.at(w) for r in roots)
    wide = 2 * max(r for _, _, r in discs)
    for i, d in enumerate(discs):
        for j in range(i):
            o = discs[i - 1 - j]
            if d[0] - o[0] > 2 * wide + 2:
                break
            if _meet(d, o, 2):
                return False
    return True


def _matched(state, roots):
    """For each disc of the state the number of the only root whose disc it
    meets, None when there isn't one such root for each."""
    own = state.w + state.zoom
    w = min([own] + [r.w for r in roots if r.w is not None])
    discs, out, k = [r.at(w) for r in roots], [], own - w
    for (x, y), r in zip(state.at, state.rad):
        x, y, r = x >> k, y >> k, (r >> k) + 2
        near = [j for j, (u, v, e) in enumerate(discs) if _apart(x - u, y - v) <= r + e]
        if len(near) != 1:
            return None
        out += near
    return out if len(set(out)) == len(out) else None


class _Proof:
    """How near a part t of an entry of a normalized eigenvector can come to a
    dyadic number q = m/2^a, |q| <= 1, without being equal.

    The matrix has entries in Z or Z[I] and row sums below 2^(size-1).  The
    eigenvector is v = adj(z - A) s, s of integers with sum at most 31 n, f its
    first nonzero entry.  With x = v_j conj(f), t = (x + conj(x))/(2 |f| |v|),
    or the difference over 2 I |f| |v|.  Then
        e = 2^(2a) (x +- conj(x))^2 -+ 4 m^2 |f|^2 |v|^2 = 4^(a+1) |f|^2 |v|^2 (t^2 - q^2)
    (up to sign) is an algebraic integer.  All conjugates of the v_i are at most V = 31 n
    2^(size (n-1)), so those of e at most (4 + 4n) 4^a V^4.  There are at most d
    of them and their product is an integer: t^2 = q^2, or |t - q| >
    2^-(d (2a + 6 + log2(n) + 4 log2(V)))."""

    def __init__(self, n, size, root, gaussian):
        self.root, self.gaussian, d = root, gaussian, root.conjugates(gaussian)
        self.v, self.n, self.d, self.size = size * (n - 1) + (31 * n).bit_length(), n.bit_length(), d, size

    def bits(self, a):
        return self.d * (2 * a + 6 + self.n + 4 * self.v)

    def sharpen(self):
        """Fewer conjugates, by factoring the characteristic polynomial."""
        if self.root is not None:
            self.d, self.root = self.root.fewer_conjugates(self.gaussian), None


def _normalized(n, real, vs, err, first, zero, F, w, proof):
    """v conj(f)/(|f| |v|) for its first nonzero entry f, rounded; None or a
    precision to try when it isn't decided.  The
    entries of v are over 2^w with errors up to err[j]; zero[j] is True for an
    entry that is exactly 0, False for one that certainly isn't."""
    a, b = vs[first]
    size = _size(a, b)
    norm = _math.isqrt(sum(x * x + y * y for j, (x, y) in enumerate(vs) if not zero.get(j)))
    # (each entry its own error over |v|, and for its size over |v| twice the
    # relative error of f for the phase, once that of |v|; twice the sum, for
    # their products and the approximate divisors, and 8 for the roundings)
    wrong = _math.isqrt(sum(e * e for e in err)) + 2
    if 4 * wrong > norm:
        return None
    turn = (2 * err[first] << w) // size + (wrong << w) // norm + 2
    d = size * norm
    out = []
    for j, (x, y) in enumerate(vs):
        if zero.get(j):
            out.append(((0, 0), (0, 0)))
            continue
        u, v = ((x * a + y * b) << w) // d, ((y * a - x * b) << w) // d
        size = _size(u, v)
        r = 2 * ((err[j] << w) // norm + ((size + 2) * turn >> w)) + 8
        fine = r << (4 * F.p + 64 + 2 * proof.size) <= size
        pair = []
        for t, known in ((u, False), (v, real or j == first)):
            m = (0, 0) if known else F.ball(t, r, -w)
            if m is None and zero.get(j) is False and (abs(t) <= r or r << (F.p + 4) <= abs(t)):
                q = (0, 0) if abs(t) <= r else _edge(F, t, r, -w)
                need = proof.bits(max(0, -q[1]))
                if 4096 < need <= 16 * _PROOF_BITS:
                    proof.sharpen()
                    need = proof.bits(max(0, -q[1]))
                if need <= _PROOF_BITS:
                    if r.bit_length() + 1 + need > w:
                        # (as many bits more as the error has to shrink)
                        return w + max(64, r.bit_length() + need + 32 - w)
                    m = F.ball(q[0], 0, q[1])
                elif fine:
                    m = (0, 0) if abs(t) <= 2 * r else F.ball(t, 0, -w)
            if m is None:
                return None
            pair.append(m)
        out.append(tuple(pair))
    return out
