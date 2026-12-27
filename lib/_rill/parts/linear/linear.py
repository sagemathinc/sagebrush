"""solve, chol2inv, det, determinant, diag, diag<- and eigen for Rill; above size 2 eigen()'s numbers, and solve() for
a "qr" object, are the part decomp's.

DESIGN.md explains the arrangement; the marks S1, C1, ... are the rows of BASIS.md."""
import cmath
import datetime
import decimal
import fractions
import math
import operator
import re

from ...adapt import (NULL, NotSupported, RError, RList, RVector, eigen_pairs, force, has_class, holding, is_df, is_factor,
                      late, left_out, matmul, reserve, solve_qr, to_strings, whole)
from .kernels import factor_lu
from .symmetric import looks_symmetric

Fraction, mul = fractions.Fraction, operator.mul

EPS = 2.0 ** -52
TINY = 2.0 ** -1022            # the smallest normal number
LARGEST = math.ldexp(2.0 - EPS, 1023)
HERE = 128                     # up to this order the factorization runs in Python
LEAF = 32
LIST_BYTES = 88                # a list's own bytes, its room to grow with it
WIDE = 2 ** 16                 # so many numbers of 'b' are solved for at a time up to the order HERE
EPOCH = datetime.date(1970, 1, 1).toordinal()
MAX_INT = 2 ** 31 - 1
NUMERIC = ("logical", "integer", "double")
TRUE_WORDS = ("T", "TRUE", "True", "true")
FALSE_WORDS = ("F", "FALSE", "False", "false")


# ---------------------------------------------------------------- arguments

def _given(args, *names):
    """The named arguments of a call as a dict; the rest (from ...) is left alone, unevaluated."""
    return {name: value for name, value in args if name in names}


def _attr(v, name):
    return (getattr(v, "attrs", None) or {}).get(name)


def _dims(v):
    d = _attr(v, "dim")
    return [int(k) for k in d.data] if isinstance(d, RVector) and None not in d.data else None


def _shape(v):
    """(rows, columns); a vector counts as one column (page NCOL). None for other arrays."""
    d = _dims(v)
    if d is None or len(d) == 1:
        return len(v.data), 1
    return tuple(d) if len(d) == 2 else None


def _dim_names(v):
    """Row names and column names, each a list of strings or None."""
    dn = _attr(v, "dimnames")
    if not isinstance(dn, RList) or len(dn.data) != 2:
        return None, None
    return tuple(list(p.data) if isinstance(p, RVector) and p.data else None for p in dn.data)


def _matrix(type_, data, nrow, ncol, rows=None, cols=None):
    attrs = {"dim": RVector("integer", [nrow, ncol])}
    if rows is not None or cols is not None:
        attrs["dimnames"] = RList([NULL if p is None else RVector("character", p)
                                   for p in (rows, cols)])
    return RVector(type_, data, attrs)


def _drop_class(v):
    """A factor's codes, a table's or a date's numbers: the same data without the class (G9)."""
    if not isinstance(v, RVector) or _attr(v, "class") is None:
        return v
    return RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k not in ("class", "levels")})


def _from_data_frame(v):
    """A data frame of numbers as a matrix; None if a column holds something else (S20)."""
    cols = list(v.data)
    if not cols:                                                            # S20c
        rows = _attr(v, "row.names")
        return _matrix("double", [], len(rows.data) if isinstance(rows, RVector) else 0, 0)
    if not all(isinstance(c, RVector) and c.type in NUMERIC + ("complex",) and _attr(c, "dim") is None
               and getattr(_attr(c, "class"), "data", ["AsIs"]) == ["AsIs"] for c in cols):     # S20d
        return None
    type_ = "complex" if any(c.type == "complex" for c in cols) else "double"
    number = _complex if type_ == "complex" else _float
    n = len(cols[0].data)
    if any(len(c.data) != n for c in cols):
        return None
    names, rows = _attr(v, "names"), _attr(v, "row.names")
    rows = list(rows.data) if isinstance(rows, RVector) and len(rows.data) == n else None
    if rows == list(range(1, n + 1)):
        rows = None
    return _matrix(type_, [e if e is None else number(e) for c in cols for e in c.data], n, len(cols),
                   None if rows is None else [str(r) for r in rows],
                   list(names.data) if isinstance(names, RVector) else None)


_DECIMAL = re.compile(r"[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)(e[+-]?[0-9]+)?")
_HEX = re.compile(r"[+-]?0x([0-9a-f]+\.?[0-9a-f]*|\.[0-9a-f]+)(p[+-]?[0-9]+)?")
_WORD = re.compile(r"[+-]?(nan|inf|infinity)")
_CUT_OFF = re.compile(r"[+-]?(0x[0-9a-f.]+p[+-]?|[0-9.]+e[+-])")


def _read_number(text):
    """(number or None for NA, whether the text is no number) (T1)."""
    if text is None or not text.strip(" \t\n\r\f\v"):
        return None, False
    short = text.strip(" \t\n\r\f\v").lower()
    if len(short) > 400 or _CUT_OFF.fullmatch(short):
        raise NotSupported("such text in place of a number")
    if _DECIMAL.fullmatch(short) or _WORD.fullmatch(short):
        return float(short), False
    if _HEX.fullmatch(short):
        try:
            return float.fromhex(short), False
        except OverflowError:
            return math.copysign(math.inf, -1 if short[0] == "-" else 1), False
    return None, True


def _single(e, call):
    """An element of a list as (type, value) (T2)."""
    if isinstance(e, RList) and len(e.data) == 1 or isinstance(e, RVector) and not e.data:
        return "double", None
    if not isinstance(e, RVector) or len(e.data) != 1:
        raise RError(NOT_ONE_VALUE, call)
    if e.type not in NUMERIC + ("character", "complex"):
        raise NotSupported("a list of such values in place of numbers")
    return e.type, e.data[0]


COERCED = "NAs introduced by coercion"
NOT_ONE_VALUE = "'list' object cannot be coerced to type 'double'"


def _numbers(v, sess, call):
    """The data of a vector or list as numbers, None for NA (S21, D9, G11): a factor's codes,
    text read as numbers, each element of a list by itself."""
    if isinstance(v, RList):
        parts = [_single(e, call) for e in v.data]
    elif isinstance(v, RVector) and v.type in NUMERIC:
        return list(v.data)
    elif isinstance(v, RVector) and v.type == "character":
        parts = [("character", e) for e in v.data]
    elif isinstance(v, RVector) and v.type == "complex":                    # C10
        parts = [("complex", e) for e in v.data]
    else:
        raise NotSupported("such values in place of numbers")
    out, unreadable, cut = [], False, False                                 # T2a
    for type_, e in parts:
        if type_ == "character":
            e, bad = _read_number(e)
            unreadable |= bad
        elif type_ == "complex":
            z = None if e is None or cmath.isnan(e) else complex(e)
            cut |= z is not None and z.imag != 0
            e = None if z is None else z.real
        out.append(e)
    if cut:
        sess.warn("imaginary parts discarded in coercion", call)
    if unreadable:
        sess.warn(COERCED, call)
    return out


def _whole_number(v, sess, call):
    """The first value cut to a whole number, for a size, or None (O2, C2b)."""
    if not isinstance(v, RVector) or not v.data:
        return None
    e = _first_number(v, sess, call)
    return int(e) if e is not None and -MAX_INT - 1 < e < MAX_INT + 1 else None


def _first_number(v, sess, call):
    """The first value as a number; None for NA."""
    return _numbers(RVector(v.type, v.data[:1]), sess, call)[0]


def _float(e):
    """An element as a double: NaN for NA, infinite for a whole number beyond the range."""
    if e is None:
        return math.nan
    try:
        return float(e)
    except OverflowError:
        return math.inf if e > 0 else -math.inf


def _complex(e):
    """An element as a complex number; NaN for NA."""
    if e is None:
        return complex(math.nan, 0.0)
    return complex(e) if isinstance(e, complex) else complex(_float(e))


def _floats(v):
    return [_float(e) for e in v.data]


def _columns(data, nrow, ncol):
    return [data[j * nrow:(j + 1) * nrow] for j in range(ncol)]


def _transpose(m):
    return [list(r) for r in zip(*m)]


def _truth(e, type_):
    """One value as True or False; None if it is NA or can't be read as either (E3)."""
    if type_ == "character":
        return True if e in TRUE_WORDS else False if e in FALSE_WORDS else None
    if e is None or type_ not in NUMERIC + ("complex",) or e != e:
        return None
    return bool(e)


def _first_truth(v):
    """The truth of the first value; None for anything without one (D7a, E3b)."""
    return _truth(v.data[0], v.type) if isinstance(v, RVector) and v.data else None


def _one_truth(v, call):
    """The truth of a value that has to be the only one, or R's error (E3a)."""
    count = 0 if v is NULL else len(v.data) if isinstance(v, (RVector, RList)) else 1
    if count != 1:
        raise RError("the condition has length > 1" if count else "argument is of length zero", call)
    truth = _first_truth(v)
    if truth is None:
        missing = isinstance(v, RVector) and v.type == "logical" and v.data[0] is None
        raise RError("missing value where TRUE/FALSE needed" if missing else
                     "argument is not interpretable as logical", call)
    return truth


def _defunct(got, call):
    if "LINPACK" in got:                                                    # S17a
        raise RError("the LINPACK argument has been defunct since R 3.1.0", call)


# ---------------------------------------------------------------- sums and factors

def _sum(terms):
    """The sum rounded once; if it leaves the range, the running sum with its Inf and NaN (S4)."""
    try:
        return math.fsum(terms)
    except (OverflowError, ValueError):
        total = 0.0
        for t in terms:
            total += t
        return total


def _over(a, b):
    """a / b as the hardware does it, for b not zero."""
    try:
        return a / b
    except OverflowError:
        return math.copysign(math.inf, a) * math.copysign(1.0, b)


def _minus_products(start, left, right):
    terms = [-t for t in map(mul, left, right)]
    terms.append(start)
    return _sum(terms)


def _lu_here(rows):
    """PA = LU by inner products (S1-S3). Returns L (without its unit diagonal), U, perm.

    L[i] holds the i elements left of the diagonal; Ut[j] the elements of column j of U
    from the top to the diagonal."""
    n = len(rows)
    rows = [list(r) for r in rows]
    perm = list(range(n))
    low = [[] for _ in range(n)]
    ut = []
    for j in range(n):
        col = []
        for i in range(j):
            col.append(_minus_products(rows[i][j], low[i], col))
        cand = [_minus_products(rows[i][j], low[i], col) for i in range(j, n)]
        size = [abs(c) if c == c else -1.0 for c in cand]
        p = size.index(max(size))
        if p:
            for seq in (rows, low, perm):
                seq[j], seq[j + p] = seq[j + p], seq[j]
            cand[0], cand[p] = cand[p], cand[0]
        pivot = cand[0]
        ut.append(col + [pivot])
        inverse = 1.0 / pivot if abs(pivot) >= TINY else None
        for i in range(j + 1, n):
            c = cand[i - j]
            low[i].append(0.0 if pivot == 0 else c * inverse if inverse is not None
                          else _over(c, pivot))
    return low, ut, perm


class _Factors:
    """The factors of a square matrix given by columns, wherever they were made."""

    def __init__(self, cols):
        self.n = n = len(cols)
        self.cols = cols
        self.here = n <= HERE
        if self.here:
            self.low, self.ut, self.perm = _lu_here(_transpose(cols))
        else:
            with reserve(3 * n * n, "double"):
                lu, self.perm = factor_lu(cols)
            self.perm = list(self.perm)
            rows = _transpose(lu)
            self.low = [rows[i][:i] for i in range(n)]
            self.ut = [lu[j][:j + 1] for j in range(n)]
        self.pivots = [c[-1] for c in self.ut]
        # row i of U right of the diagonal, from the last column to the first
        self.right = [[self.ut[j][i] for j in range(n - 1, i, -1)] for i in range(n)]

    def finite(self):
        return all(map(math.isfinite, (e for part in (self.low, self.ut) for r in part for e in r)))

    def odd(self):
        """Whether perm is an odd permutation."""
        seen, odd = [False] * self.n, False
        for start in range(self.n):
            k, length = start, 0
            while not seen[k]:
                seen[k] = True
                k = self.perm[k]
                length += 1
            odd ^= length > 0 and length % 2 == 0
        return odd

    def solve(self, b):
        """Columns of A^-1 b, b given by columns."""
        b = [[c[p] for p in self.perm] for c in b]
        if self.here:
            return [self._back(self._forward(c)) for c in b]
        n = self.n
        full_l = [r + [1.0] + [0.0] * (n - i - 1) for i, r in enumerate(self.low)]
        y = _halves(full_l, b, True)
        full_u = [[0.0] * i + [self.ut[j][i] for j in range(i, n)] for i in range(n)]
        return _halves(full_u, y, False)

    def _forward(self, b):
        x = []
        for row, e in zip(self.low, b):
            x.append(_minus_products(e, row, x))
        return x

    def _back(self, y):
        n, x = self.n, []                           # x is built from the bottom up
        for i in range(n - 1, -1, -1):
            x.append(_over(_minus_products(y[i], self.right[i], x), self.ut[i][i]))
        x.reverse()
        return x


def _halves(t, b, lower):
    """Solves T X = B for a triangle T given by rows, B and X by columns, with matmul (S5)."""
    n = len(t)
    if n <= LEAF:
        inv = []
        for j in range(n):
            x = [0.0] * n
            for i in (range(j, n) if lower else range(j, -1, -1)):
                e = 1.0 if i == j else 0.0
                x[i] = _over(_minus_products(e, t[i], x), t[i][i])
            inv.append(x)
        return matmul(inv, b, True)
    h = n // 2
    first, second = (slice(0, h), slice(h, n)) if lower else (slice(h, n), slice(0, h))
    x1 = _halves([r[first] for r in t[first]], [c[first] for c in b], lower)
    link = _transpose([r[first] for r in t[second]])
    done = matmul(link, x1, True)
    rest = [[e - d for e, d in zip(c[second], dc)] for c, dc in zip(b, done)]
    x2 = _halves([r[second] for r in t[second]], rest, lower)
    return [p + q if lower else q + p for p, q in zip(x1, x2)]


# ---------------------------------------------------------------- the condition check

def _wide_numbers():
    """A context of 60 digits and any size of exponent, without exceptions."""
    return decimal.localcontext(decimal.Context(
        prec=60, Emax=decimal.MAX_EMAX, Emin=decimal.MIN_EMIN, traps=[]))


def _wide_inverse(cols):
    """|A|_1, the rows of A^-1 and the determinant in such decimals."""
    D = decimal.Decimal
    a = [[D(e) for e in c] for c in cols]
    n = len(a)
    norm = max(sum(map(abs, c), D(0)) for c in a)
    rows = [list(r) + [D(int(i == k)) for k in range(n)] for i, r in enumerate(zip(*a))]
    product = D(1)
    for k in range(n):
        p = max(range(k, n), key=lambda i: abs(rows[i][k]))
        rows[k], rows[p] = rows[p], rows[k]
        pivot = rows[k][k]
        product *= pivot if p == k else -pivot
        if pivot == 0:
            return norm, None, product
        rows[k] = [e / pivot if e else e for e in rows[k]]
        for i in range(n):
            f = rows[i][k]
            if i != k and f:
                rows[i] = [e - f * g if g else e for e, g in zip(rows[i], rows[k])]
    return norm, [r[n:] for r in rows], product


UNIT = 2.0 ** -53


def _moduli(m):
    return [[abs(e) for e in c] for c in m]


def _exponent(e):
    """(odd whole number, exponent of two) with e = number * 2^exponent; (0, 0) for 0."""
    if not e:
        return 0, 0
    top, bottom = e.as_integer_ratio()
    zeros = (top & -top).bit_length() - 1
    return top >> zeros, zeros - bottom.bit_length() + 1


class _Estimate:
    """Estimates |W|_1 with the published method (S9), W given by rows, its columns in the
    order of the pivots (S9b)."""

    def __init__(self, w, add):
        self.w, self.n, self.add = w, len(w), add
        self.one = type(w[0][0])(1)
        self.cols = _transpose(w)
        self.norms = [add([abs(e) for e in c]) for c in self.cols]
        n = self.n
        start = [self.one / n] * n
        self.first = self._times(self.w, start)
        if n > 1:
            wave = [(1 if i % 2 == 0 else -1) * (self.one + self.one * i / (n - 1))
                    for i in range(n)]
            self.wave = 2 * add([abs(e) for e in self._times(self.w, wave)]) / (3 * n)

    def _times(self, rows, x):
        return [self.add([a * b for a, b in zip(r, x)]) for r in rows]

    @staticmethod
    def _signs(v):
        return tuple(1 if e >= 0 else -1 for e in v)

    def number(self):
        v, est, last = self.first, self.add([abs(e) for e in self.first]), None
        for _ in range(4 if self.n > 1 else 0):
            signs = self._signs(v)
            z = [abs(e) for e in self._times(self.cols, signs)]
            j = z.index(max(z))                                 # S9a
            if last is not None and z[last] == z[j]:
                break
            v, before, est, last = self.cols[j], est, self.norms[j], j
            if self._signs(v) == signs or est <= before:
                break
        return max(est, self.wave) if self.n > 1 else est


def _one_per_line(cols):
    """The nonzero elements if no row and no column has two of them, else None (S11)."""
    used, found = set(), []
    for c in cols:
        hits = [i for i, e in enumerate(c) if e]
        if len(hits) != 1 or hits[0] in used:
            return None
        used.add(hits[0])
        found.append(abs(c[hits[0]]))
    return found


def _clearly_regular(factors, r, norm, tol):
    """Whether even all roundings of factorization and substitutions together leave the
    reciprocal condition number r above tol (S10v; DESIGN, "Condition check", "Shortcut")."""
    low = max(sum(abs(e) for e in c) for c in _transpose(
        [row + [1.0] + [0.0] * (factors.n - i - 1) for i, row in enumerate(factors.low)]))
    up = max(sum(abs(e) / norm for e in c) for c in factors.ut)
    return r - 8 * (factors.n + 2) * UNIT * low * up >= tol


def _lower_end(cols, factors, inverse):
    """How LAPACK's estimate ends for a matrix with a very large inverse: "gives up" for sure,
    "goes on" for sure, or "open" (S7b, S7f). The inverse is given by columns."""
    if len(cols) == 1:                                                      # S7b
        return "gives up" if abs(cols[0][0]) < TINY else "goes on"
    if all(map(math.isfinite, (e for c in inverse for e in c))):
        return _against_limit(cols, inverse, factors, float)
    if len(cols) > HERE:
        return "open"
    with _wide_numbers():
        rows = _wide_inverse(cols)[1]
        if rows is None:
            return "goes on"                                                # exactly singular: S6d
        return _against_limit(cols, _transpose(rows), factors, decimal.Decimal)


def _against_limit(cols, w, factors, number):
    """_lower_end for order 2 and more (S7f); all sizes are fractions of the limit 2^1022.
    A sum of moduli may be four times as large as an element (S7h)."""
    n, one, limit = factors.n, number(1), number(2.0 ** 1022)
    single = _one_per_line(cols)
    if n == 2 and single and all(math.frexp(e)[0] == 0.5 for e in single):  # S7j
        first, second = (abs(e) for e in factors.pivots)
        return "gives up" if max(1 / Fraction(first), 2 / Fraction(second)) > 2 ** 1022 \
            else "goes on"
    part = _transpose([[e / limit for e in w[row]] for row in factors.perm])        # S9b
    small = _moduli(part)
    even = [abs(sum(r)) / n for r in part]
    by_column = [sum(c) for c in zip(*small)]
    edge = one / 1000

    grow = [one + one * k / (n - 1) for k in range(n)]                      # S7n
    swing = [-g if k % 2 else g for k, g in enumerate(grow)]
    formed = even, [abs(sum(map(mul, r, swing))) for r in part]
    most = [sum(map(mul, r, grow)) for r in small]
    noise = 2 * _noise_of_inverse(w, factors, most, by_column, number)
    if not noise < math.inf:
        return "open"
    if any(max(v) > one + edge + noise or sum(v) / 4 > one + edge + n * noise for v in formed):
        return "gives up"
    if max(max(most), max(by_column)) < one - edge - noise and \
            sum(most) / 4 < one - edge - n * noise and not _tiny_pivot(factors):
        return "goes on"
    return "open"


def _noise_of_inverse(w, factors, most, by_column, number):
    """How far rounding moves |W| v and v'|W|, to the first order (S7g)."""
    n = factors.n
    low = [[number(abs(e)) for e in row] for row in factors.low]
    up = [[number(abs(e)) for e in c] for c in factors.ut]
    wide = _transpose([[abs(number(e)) for e in w[row]] for row in factors.perm])
    lost = number(n * 2.0 ** -1022 / (2 * n + 4)) if any(map(any, low)) else number(0)

    # |L| |U| and what falls below the normal numbers, applied to |W| v and to v'|W|
    right = [sum(up[j][i] * most[j] for j in range(i, n)) for i in range(n)]
    right = [right[i] + sum(map(mul, low[i], right)) + lost * sum(most) for i in range(n)]
    left = [by_column[j] + sum(low[i][j] * by_column[i] for i in range(j + 1, n)) for j in range(n)]
    left = [sum(map(mul, c, left)) + lost * sum(by_column) for c in up]
    moved = [sum(map(mul, r, right)) for r in wide]
    moved += [sum(a * b for a, b in zip(left, c)) for c in zip(*wide)]
    if not all(map(math.isfinite, moved)):
        return number(math.inf)
    return max(moved) * number(4 * (n + 2) * UNIT)


def _tiny_pivot(factors, last=True):
    """Whether a pivot that isn't 0, or one before the last, is below the smallest normal number
    (S7b, S7c, D4h)."""
    count = factors.n if last else factors.n - 1
    return factors.n > 1 and any(0 < abs(p) < TINY for p in factors.pivots[:count])


def _divided_by_tiny(factors):
    """Whether a pivot below the normal range, before the last one, has numbers below it or was
    brought up by an exchange of rows, or came after one (D4h, D4j)."""
    steady = True
    for k, p in enumerate(factors.pivots[:-1]):
        steady = steady and factors.perm[k] == k
        if 0 < abs(p) < TINY and not (steady and not any(row[k] for row in factors.low[k + 1:])):
            return True
    return False


def _surely_regular(cols, factors, inverse, tol):
    """The shortcut S10v (limits: S9h2); with tol = 0 it shows that A isn't exactly singular."""
    norm = max(_sum([abs(e) for e in c]) for c in cols)
    size = max(_sum([abs(e) for e in c]) for c in inverse)
    if not (factors.finite() and all(map(math.isfinite, (e for c in inverse for e in c)))
            and 1e-290 < norm < 1e300 and 1e-290 < size < 1e290
            and 1 / size / norm > 1e-290):
        return False
    return _clearly_regular(factors, 1 / size / norm, norm, tol)


def _badly_conditioned(r, call):
    raise RError("system is computationally singular: reciprocal condition number = %s"
                 % _six_digits(r), call)


def _condition_number(cols, factors, inverse):
    """Our estimate of the reciprocal condition number (S9g; limits: S9h2); the inverse is given by columns."""
    norm = max(_sum([abs(e) for e in c]) for c in cols)
    if factors.finite() and all(map(math.isfinite, (e for c in inverse for e in c))):
        size = _Estimate([[row[p] for p in factors.perm] for row in _transpose(inverse)], _sum).number()
        if 1e-290 < norm < 1e300 and 1e-290 < size < 1e290 and 1 / size / norm > 1e-290:
            return 1 / size / norm
    if factors.n > HERE:
        raise NotSupported("the condition check of a large matrix whose inverse leaves the range "
                           "of the numbers")
    with _wide_numbers():
        norm, rows, _ = _wide_inverse(cols)
        if rows is None:
            return 0.0
        size = _Estimate([[row[p] for p in factors.perm] for row in rows],
                         lambda t: sum(t, decimal.Decimal(0))).number()
        return float(1 / size / norm)


def _check_condition(cols, factors, inverse, tol, call):
    """Raises the error if the reciprocal condition number is below tol (S7, S9g, S11)."""
    single = _one_per_line(cols)
    if single is not None:
        exact = Fraction(min(single)) / Fraction(max(single))
        if tol == math.inf or exact < Fraction(tol):
            _badly_conditioned(float(exact), call)
        return
    r = _condition_number(cols, factors, inverse)
    if r < tol:
        _badly_conditioned(r, call)


PRIMES = (11863289, 14529499, 10368899, 13805593, 11044661)       # below 2^24, far from a power of two (S6i)
MORE_PRIMES = (13468349, 9421309, 11399279, 15064531, 11619617, 13151371, 9082877, 11770267, 13064747, 15566363)
WHOLE_WORK = 2e8                # order^4 bits: about 0.2 seconds of elimination in whole numbers (S6i)


def _exactly_singular(cols):
    """Whether the determinant is 0: not if it isn't modulo one of several primes (S6d); up to the order HERE a
    0 modulo each of them is settled by the elimination in whole numbers, or by ten more primes where that takes
    long (S6i).  Proven: False, and True from the elimination.  True from the fifteen primes alone isn't
    proven, only overwhelmingly likely: they would all have to divide a determinant that isn't 0."""
    least = min((_exponent(e)[1] for c in cols for e in c if e), default=0)
    parts = [[_exponent(e) for e in c] for c in cols]
    n = len(cols)
    if not all(_singular_modulo(parts, least, prime) for prime in PRIMES):
        return False
    bits = max((abs(o).bit_length() + x - least for c in parts for o, x in c if o), default=0)
    if n > HERE or n ** 4 * bits > WHOLE_WORK:
        return all(_singular_modulo(parts, least, prime) for prime in MORE_PRIMES)
    with reserve(n ** 3 * (bits + n) // 200 + 4 * n * n, "double"):         # (4/27 n^3 numbers' bits at the most, twice)
        return not _whole_determinant([[o << x - least if o else 0 for o, x in c] for c in parts])


def _is_singular(cols, factors):
    """The same; for a large matrix the bound S10v is asked first, which costs less (D4n)."""
    if factors.n > HERE and factors.finite() and 0.0 not in factors.pivots and \
            _surely_regular(cols, factors, factors.solve(_identity(factors.n)), 0.0):
        return False
    return _exactly_singular(cols)


def _identity(n, one=1.0):
    return [[one if i == j else 0 * one for i in range(n)] for j in range(n)]


def _singular_modulo(parts, least, prime):
    """The elimination by columns in blocks; a block's effect on the rest goes through matmul,
    whose sums of LEAF products below 2^48 are exact."""
    powers = {}
    a = []
    for c in parts:
        for _, x in c:
            if x not in powers:
                powers[x] = pow(2, x - least, prime)
        a.append([o * powers[x] % prime for o, x in c])
    while a:
        width = min(LEAF, len(a))
        block, rest = a[:width], a[width:]
        # row operations on the block that turn it into the identity, kept in 'steps'
        order = list(range(len(a)))
        for k in range(width):
            c = block[k]
            p = next((i for i in range(k, len(c)) if c[i]), None)
            if p is None:
                return True
            if p != k:
                order[k], order[p] = order[p], order[k]
                for d in block:
                    d[k], d[p] = d[p], d[k]
            inverse = pow(c[k], -1, prime)
            for i in range(k + 1, len(c)):
                c[i] = c[i] * inverse % prime                       # the multipliers
            tail = c[k + 1:]
            for d in block[k + 1:]:
                f = d[k]
                if f:
                    d[k + 1:] = [(e - f * m) % prime for e, m in zip(d[k + 1:], tail)]
        if not rest:
            return False
        rest = [[c[i] for i in order] for c in rest]
        heads = []
        for c in rest:
            head = c[:width]
            for k in range(width):
                f = head[k]
                if f:
                    low = block[k]
                    for i in range(k + 1, width):
                        head[i] = (head[i] - f * low[i]) % prime
            heads.append([float(e) for e in head])
        done = matmul([[float(e) for e in c[width:]] for c in block], heads, True)
        a = [[(e - int(d)) % prime for e, d in zip(c[width:], dc)] for c, dc in zip(rest, done)]
    return False


def _six_digits(r):
    return "%g" % r


# ---------------------------------------------------------------- solve

def _tolerance(v, sess, call):
    """The first value as a number; 0 (no check) for NA, NaN, and what has no such value
    (S7a, S7m)."""
    v = force(v)
    if not isinstance(v, RVector) or not v.data:
        return 0.0
    e = _float(_first_number(v, sess, call))
    return 0.0 if e != e else e


INFINITE = "%s with an infinite number"


def _unknown(values, what):
    """"NA" or "NaN" if one of the values is that, NA first; "" if all are finite; an infinite one
    beside neither is refused (S16p to S16r, D6c, C11a)."""
    found = {"NA" if e is None else "NaN" if cmath.isnan(z := _complex(e)) else
             "" if cmath.isfinite(z) else "Inf" for e in values}
    for kind in ("NA", "NaN"):
        if kind in found:
            return kind
    if "Inf" in found:
        raise NotSupported(INFINITE % what)
    return ""


def _solved_with_unknowns(a, b, n, k, solution):
    """The columns of the solution. solution(columns of a, columns of b) is asked only for what no
    missing number touches; a column of zeros stands in for the others (S16p, S16q)."""
    hole = {"NA": None, "NaN": math.nan}
    kind = _unknown(a, "solve()")
    if kind:
        return [[hole[kind]] * n for _ in range(k)]
    kinds = [_unknown(c, "solve()") for c in _columns(b, n, k)] if b is not None else []
    x = solution(_columns(a, n, n), None if b is None else
                 [[0.0] * n if kind else c for kind, c in zip(kinds, _columns(b, n, k))])
    for j, kind in enumerate(kinds):
        if kind:
            x[j] = [hole[kind]] * n
    return x


ZERO_PIVOT = "Lapack routine dgesv: system is exactly singular: U[%d,%d] = 0"
NO_VECTOR = "'data' must be of a vector type, was 'NULL'"
NOT_A_MATRIX = "'a' must be a numeric matrix"


def _solve_a(v, call):
    """The matrix 'a', from a data frame or any class as well (S20, S20a), and its order."""
    if isinstance(v, RList) and has_class(v, "data.frame"):
        v = _from_data_frame(v)
    if v is NULL:                                                           # S14f
        raise RError(NO_VECTOR, call)
    if not isinstance(v, RVector) or v.type not in NUMERIC + ("complex",) or is_factor(v):
        raise RError(NOT_A_MATRIX, call)
    v = _drop_class(v)
    shape = (1, 1) if len(v.data) == 1 else _shape(v) or (len(v.data), 1)
    if shape[0] != shape[1]:                                                # S14g
        raise RError("'a' (%d x %d) must be square" % shape, call)
    if shape[0] == 0:
        raise RError("'a' is 0-diml", call)
    return v, shape[0]


def _name_of_one(v):
    """The name of a single number that isn't a matrix, as a list, or None (S20b)."""
    names, extents = _attr(v, "names"), _attr(v, "dimnames")
    if len(_dims(v) or ()) == 1 and isinstance(extents, RList) and len(extents.data) == 1:
        names = extents.data[0]
    return list(names.data) if isinstance(names, RVector) and len(names.data) == 1 else None


def _solve_b(b, sess, call):
    """(values, rows, columns, whether b is a vector) of the right-hand side (S21, S21b, S14g)."""
    dims = None if is_df(b) else _dims(b)
    vector = dims is None or len(dims) != 2
    if b is NULL:
        return [], 0, 1, True
    if not isinstance(b, (RVector, RList)):
        raise RError("'b' must be numeric", call)
    rows, k = (len(b.data), 1) if vector else dims
    if k == 0:                                                              # S14d
        raise RError("no right-hand side in 'b'", call)
    if isinstance(b, RVector) and b.type == "complex":                      # X1
        return list(b.data), rows, k, vector
    return _numbers(b, sess, None), rows, k, vector


def _vector(v, held):
    """A vector that is read late as on_lists() and whole_na() give those evaluated before; held: what is reserved
    for the copies, until the call ends."""
    given = late(v, held)
    v = whole(given)
    if v is not given:
        held.add(reserve(len(v.data), v.type))
    return v


@holding
def solve(sess, call, args, held):
    got = _given(args, "a", "b", "tol", "LINPACK")
    a = force(got["a"])
    if has_class(a, "qr"):
        return solve_qr(sess, call, [(name, got[name]) for name in ("a", "b") if name in got])
    a, n = _solve_a(a, call)
    _defunct(got, call)
    rows_a, cols_a = _dim_names(a)
    if "b" not in got and len(_dims(a) or ()) < 2:
        rows_a = _name_of_one(a)
    b, vector, k, names_b, rows_b = None, False, n, rows_a, n
    complex_ = a.type == "complex"
    if "b" in got:
        given = _vector(got["b"], held)
        if isinstance(given, RVector):                      # (the list of numbers made of it, from text by pairs)
            held.add(reserve(len(given.data), "list" if given.type in NUMERIC + ("complex",) else "character"))
        b, rows_b, k, vector = _solve_b(given, sess, call)
        names_b = None if vector else _dim_names(given)[1]
        complex_ = complex_ or getattr(given, "type", "") == "complex"      # X1
    tol = _tolerance(got["tol"], sess, call) if "tol" in got else EPS
    if rows_b != n:
        raise RError("'b' (%d x %d) must be compatible with 'a' (%d x %d)" % (rows_b, k, n, n), call)
    type_, flat = "double", []
    # a wide 'b' in blocks: its columns are short lists, which take several times their numbers' bytes, and in _solution()
    # five of them are there at a time for each column; _solution() reserves the numbers of a block itself (DESIGN.md)
    block = k if n > HERE or b is None else min(k, WIDE // n)
    if b is not None:
        held.add(reserve(n * k, "complex" if complex_ else type_,
                         extra_bytes=block * (5 * (LIST_BYTES + 8 * n) - (0 if complex_ else 56 * n))))
    for j in range(0, k, block):
        some = min(block, k - j)
        for c in _solved_with_unknowns(a.data, b if some == k else b[j * n:(j + some) * n], n, some, lambda p, q:
                                       (_complex_solution if complex_ else _real_solution)(p, q, tol, call)):
            flat += c
    if complex_:
        type_ = "complex"
        flat = [e if e is None or e == e else complex(math.nan, math.nan) for e in flat]
        if not vector and (cols_a is None or names_b is None):              # X6
            cols_a = names_b = None
    if vector:                                                              # S14c
        return RVector(type_, flat, None if cols_a is None else
                       {"names": RVector("character", cols_a)})
    return _matrix(type_, flat, n, k, cols_a, names_b)


def _real_solution(a, b, tol, call):
    return _solution([[_float(e) for e in c] for c in a],
                     None if b is None else [[_float(e) for e in c] for c in b], tol, call)


# ---------------------------------------------------------------- complex systems (X1 to X5)

def _taxicab(z):
    return abs(z.real) + abs(z.imag)


def _complex_factors(rows, spare):
    """PA = LU for complex rows: (L, U, perm, the number of the first zero pivot or 0) (X2). 'spare'
    takes the place of a pivot that is 0 (S6h)."""
    n = len(rows)
    rows, perm, low, zero = [list(r) for r in rows], list(range(n)), [[] for _ in range(n)], 0
    for k in range(n):
        head = [_taxicab(rows[i][k]) for i in range(k, n)]
        p = k + head.index(max(head))
        for seq in (rows, low, perm):
            seq[k], seq[p] = seq[p], seq[k]
        if rows[k][k] == 0:
            rows[k][k], zero = complex(spare), zero or k + 1
        pivot = rows[k][k]
        for i in range(k + 1, n):
            f = rows[i][k] / pivot
            low[i].append(f)
            if f:
                rows[i][k + 1:] = [e - f * g for e, g in zip(rows[i][k + 1:], rows[k][k + 1:])]
    return low, rows, perm, zero


DOWN = 2.0 ** -100


def _too_small(z):
    """The parts of a complex number that lose bits when they are scaled down, 0 in place of the others (X7)."""
    return complex(*(p if p * DOWN / DOWN != p and p == p else 0.0 for p in (z.real, z.imag)))


def _within_range(solve, b):
    """The solution for b; where it isn't finite, what 2^-100 b gives, times 2^100, and beside it the solution for
    the parts of b that are too small to be scaled down (X7)."""
    x = solve(b)
    if all(map(cmath.isfinite, x)) or not all(map(cmath.isfinite, b)):
        return x
    least = list(map(_too_small, b))
    down = solve([(e - f) * DOWN for e, f in zip(b, least)])
    rest = solve(least) if any(least) else [0j] * len(b)
    return [e if cmath.isfinite(e) else complex(f.real / DOWN + g.real, f.imag / DOWN + g.imag) for e, f, g in zip(x, down, rest)]


def _complex_substitution(low, up, perm, b):
    n, y, x = len(up), [], [0j] * len(up)
    for i in range(n):
        y.append(b[perm[i]] - sum(map(mul, low[i], y)))
    for i in range(n - 1, -1, -1):
        x[i] = (y[i] - sum(map(mul, up[i][i + 1:], x[i + 1:]))) / up[i][i]
    return x


def _complex_estimate(w):
    """The published estimate of the 1-norm for a complex matrix, w by columns (X3)."""
    n = len(w)
    if n == 1:
        return abs(w[0][0])
    rows, norms = _transpose(w), [_sum([abs(e) for e in c]) for c in w]

    def image(x):
        return [sum(map(mul, r, x)) for r in rows]

    v = image([1.0 / n] * n)
    est, last = _sum([abs(e) for e in v]), None
    for _ in range(4):
        turned = [(e / abs(e)).conjugate() if abs(e) > TINY else 1.0 for e in v]
        z = [abs(sum(map(mul, c, turned))) for c in w]
        j = z.index(max(z))
        if last is not None and z[last] == z[j]:
            break
        v, before, est, last = w[j], est, norms[j], j
        if est <= before:
            break
    wave = image([(-1) ** i * (1 + i / (n - 1)) for i in range(n)])
    return max(est, 2 * _sum([abs(e) for e in wave]) / (3 * n))


def _complex_solution(a, b, tol, call):
    """The columns of the solution where 'a' or 'b' is complex (X1 to X5)."""
    n = len(a)
    cols = [[_complex(e) for e in c] for c in a]
    data_b = _identity(n, 1 + 0j) if b is None else [[_complex(e) for e in c] for c in b]
    after = False
    if max((max(abs(e.real), abs(e.imag)) for c in cols for e in c), default=0) > 2.0 ** 1000:      # X7
        small = [[e * DOWN for e in c] for c in cols]
        if any(e / DOWN != f and f == f for c, d in zip(small, cols) for e, f in zip(c, d)):
            raise NotSupported("solve() for complex numbers near both ends of the range")
        # (the parts of b too small for the factor: their solution is 2^100 times too large instead, and is scaled down)
        least = [[_too_small(e) for e in c] for c in data_b]
        after = any(e != 0 for c in least for e in c)
        cols, data_b = small, [[(e - f) * DOWN for e, f in zip(c, d)] for c, d in zip(data_b, least)] + (least if after else [])
    try:
        with reserve(10 * n * n, "complex"):
            out = (_complex_by_parts if n > HERE else _complex_here)(cols, data_b, tol, call)
        if after:
            if not all(cmath.isfinite(e) for c in out for e in c):
                raise NotSupported("solve() for complex numbers near both ends of the range")
            half = len(out) // 2
            out = [[complex(e.real + f.real * DOWN, e.imag + f.imag * DOWN) for e, f in zip(c, d)] for c, d in zip(out[:half], out[half:])]
        return out
    except (OverflowError, ZeroDivisionError):
        raise NotSupported("solve() for complex numbers near the ends of the range") from None


def _in_parts(cols):
    """The real matrix [Re, -Im; Im, Re] by columns (X5)."""
    return [[e.real for e in c] + [e.imag for e in c] for c in cols] + \
        [[-e.imag for e in c] + [e.real for e in c] for c in cols]


def _judge_complex(r, zero, singular, tol, call):
    """The error or refusal for a complex matrix, if there is one (S6h): r is our condition number,
    'zero' the number of a pivot that came out as 0, None if one did but has no number here."""
    if singular and zero:
        raise RError(ZERO_PIVOT.replace("dgesv", "zgesv") % (zero, zero), call)
    if tol > 0 and r < tol:
        _badly_conditioned(r, call)
    if singular:
        raise RError(NO_INVERSE, call)
    if zero != 0:
        raise NotSupported(ROUNDED_AWAY)


def _complex_here(cols, b, tol, call):
    n = len(cols)
    norm = max(_sum([abs(e) for e in c]) for c in cols)
    low, up, perm, zero = _complex_factors(_transpose(cols), 2.0 ** -70 * norm or 5e-324)
    singular, r = _exactly_singular(_in_parts(cols)), 0.0
    if tol > 0 and not (singular and zero):
        w = [_complex_substitution(low, up, list(range(n)), e) for e in _identity(n, 1 + 0j)]
        r = 1 / _complex_estimate(w) / norm
    _judge_complex(r, zero, singular, tol, call)
    return [_within_range(lambda c: _complex_substitution(low, up, perm, c), c) for c in b]


def _complex_by_parts(cols, b, tol, call):
    """The same through the real matrix of twice the order (X5)."""
    n = len(cols)
    whole = _in_parts(cols)
    norm = max(_sum([abs(e) for e in c]) for c in cols)
    factors = _Factors(whole)
    singular, zero = _is_singular(whole, factors), 0
    if 0.0 in factors.pivots:
        zero = None
        for c in factors.ut:
            c[-1] = c[-1] or 2.0 ** -70 * norm or 5e-324

    def solved(columns):
        out = factors.solve([[e.real for e in c] + [e.imag for e in c] for c in columns])
        return [[complex(p, q) for p, q in zip(c[:n], c[n:])] for c in out]

    r = 1 / _complex_estimate(solved(_identity(n, 1 + 0j))) / norm if tol > 0 else 0.0
    _judge_complex(r, zero, singular, tol, call)
    return [_within_range(lambda c: solved([c])[0], c) if not all(map(cmath.isfinite, x)) else x for x, c in zip(solved(b), b)]


def _solution(cols, b_columns, tol, call):
    """A^-1 b by columns, or A^-1, or the error for a singular A."""
    n = len(cols)
    with reserve(4 * n * n + n * len(b_columns or cols), "double"):
        factors = _Factors(cols)
        if 0.0 in factors.pivots:
            _zero_pivot(cols, factors, tol, call)
        inverse = factors.solve(_identity(n))
        end = _lower_end(cols, factors, inverse) if tol > 0 else \
            "open" if _tiny_pivot(factors, last=False) else "goes on"       # S7b, S7c
        if end != "goes on":
            if end == "gives up":
                _badly_conditioned(0.0, call)
            if not _exactly_singular(cols):
                raise NotSupported("solve() of a matrix so small that its inverse nearly leaves "
                                   "the range of the numbers")
        if not _surely_regular(cols, factors, inverse, max(tol, 0.0)):
            if _exactly_singular(cols):                                     # S6d, S6f
                if tol > 0 and (r := _condition_number(cols, factors, inverse)) < tol:
                    _badly_conditioned(r, call)
                raise RError(NO_INVERSE, call)
            if tol > 0:
                _check_condition(cols, factors, inverse, tol, call)
        x = inverse if b_columns is None else factors.solve(b_columns)
        if n > 1 and not _settled(factors, x, b_columns):
            raise NotSupported("solve() where the result leaves the range of the numbers")  # S7i
        return x


NO_INVERSE = "the matrix is exactly singular, so it has no inverse"
ROUNDED_AWAY = "solve() where rounding makes a pivot 0 and 'tol' doesn't rule the matrix out"


def _zero_pivot(cols, factors, tol, call):
    """What becomes of a matrix in whose elimination a pivot came out as 0 (S6g)."""
    if _exactly_singular(cols):
        k = factors.pivots.index(0.0) + 1
        raise RError(ZERO_PIVOT % (k, k), call)                             # S6e
    if tol > 0:
        least = 2.0 ** -70 * max(_sum([abs(e) for e in c]) for c in cols) or 5e-324
        for c in factors.ut:
            c[-1] = c[-1] or least
        r = _condition_number(cols, factors, factors.solve(_identity(factors.n)))
        if r < tol:
            _badly_conditioned(r, call)
    raise NotSupported(ROUNDED_AWAY)


def _settled(factors, x, b_columns):
    """Whether every order of evaluation gives the Inf and NaN in the solution x (S7k)."""
    n = factors.n
    far = [j for j, c in enumerate(x) if not all(map(math.isfinite, c))]
    if not far:
        return True
    if n > HERE or _tiny_pivot(factors):                                    # S7e
        return False
    for j in far:
        b = b_columns[j] if b_columns is not None else [float(i == j) for i in range(n)]
        y = []
        for row, p in zip(factors.low, factors.perm):
            y.append(_minus_products(b[p], row, y))
        if not all(map(math.isfinite, y)):
            return False
        for i in range(n):
            pairs = [(factors.ut[k][i], x[j][k]) for k in range(i + 1, n)]
            if any(u == 0 and not math.isfinite(v) for u, v in pairs):
                return False
            terms = [y[i]] + [-u * v for u, v in pairs]
            plain = [t for t in terms if math.isfinite(t)]
            grown = [k for k, (u, v) in enumerate(pairs) if math.isinf(u * v) and math.isfinite(v)]
            wild = [k for k, (_, v) in enumerate(pairs) if not math.isfinite(v)]
            loose = not math.isfinite(sum(map(abs, plain)))
            if grown and wild:                                              # S7l
                if loose or min(grown) < max(wild) or len({terms[k + 1] for k in grown}) > 1:
                    return False
            elif grown or loose:
                if wild or min(terms) < 0 < max(terms):
                    return False
            elif len(plain) == n - i and math.isinf(x[j][i]) and \
                    math.isfinite(_over(_sum(terms) / 1.000001, factors.ut[i][i])):
                return False
    return True


# ---------------------------------------------------------------- chol2inv

def _size_argument(v, sess, call):
    """'size' cut to a whole number, or the error of case 32 (C1, C2b)."""
    if isinstance(v, RVector) and v.data and v.type in NUMERIC + ("character", "complex"):
        size = _whole_number(v, sess, call)                                 # O2
        if size is not None and size >= 1:
            return size
    raise RError("'size' argument must be a positive integer", call)


def _upper_inverse(u):
    """W with W U = I; u and W by columns, each down to the diagonal (C4)."""
    n = len(u)
    w = []
    wrows = [[] for _ in range(n)]                 # wrows[i] = W[i, i..]
    for j in range(n):
        d = _over(1.0, u[j][j])
        col = []
        for i in range(j):
            s = 0.0
            for t in map(mul, wrows[i], u[j][i:j]):
                s += t
            col.append(-s * d)
            wrows[i].append(col[-1])
        col.append(d)
        wrows[j].append(d)
        w.append(col)
    return w, wrows


def _upper_inverse_wide(u):
    """The same by halves with matmul, u by columns of full length."""
    n = len(u)
    if n <= LEAF:
        w, _ = _upper_inverse([c[:j + 1] for j, c in enumerate(u)])
        return [c + [0.0] * (n - len(c)) for c in w]
    h = n // 2
    w1 = _upper_inverse_wide([c[:h] for c in u[:h]])
    w2 = _upper_inverse_wide([c[h:] for c in u[h:]])
    corner = matmul(matmul(w1, [c[:h] for c in u[h:]], True), w2, True)
    return [c + [0.0] * (n - h) for c in w1] + \
        [[-e for e in top] + low for top, low in zip(corner, w2)]


def _zero_on_diagonal(k, call):
    raise RError("element (%d, %d) is zero, so the inverse cannot be computed" % (k, k), call)


def _inverse_square(e, call):
    """The result for size 1; NA, NaN and infinite values follow the formula (C8)."""
    if e is None:
        return None
    e = _float(e)
    if e == 0:
        _zero_on_diagonal(1, call)
    w = _over(1.0, e)                                                       # C8a
    return w * w


OUT_OF_RANGE = "chol2inv() where numbers leave the range and the order of the sums decides"    # C9b


def _careful_product(u, w):
    """W W' for size 2 and more where a number may leave the range; w[i] = W[i, i..], u by
    columns. What the order of the sums could change is refused (C9b)."""
    n = len(w)
    noise = [[0.0] * (n - i) for i in range(n)]
    for j in range(n):
        for i in range(j):
            terms = list(map(mul, w[i], u[j][i:j]))
            size = sum(map(abs, terms))
            if sum(t != 0 for t in terms) > 1 and size == size:
                if size == math.inf:
                    raise NotSupported(OUT_OF_RANGE)
                noise[i][j - i] = 2.0 ** -50 * n * size * abs(w[j][0])
    out = [[0.0] * n for _ in range(n)]
    for j in range(n):
        for i in range(j + 1):
            left, right, dl, dr = w[i][j - i:], w[j], noise[i][j - i:], noise[j]
            terms = list(map(mul, left, right))
            surely = {t for t, p, q in zip(terms, left, right) if math.inf in (abs(p), abs(q))}
            if any(t != t for t in terms) or {math.inf, -math.inf} <= surely:
                e = math.nan
            elif sum((abs(p) + dp) * (abs(q) + dq) if abs(p) + dp and abs(q) + dq else 0.0
                     for p, q, dp, dq in zip(left, right, dl, dr)) < math.inf:
                e = _sum(terms)
            else:
                e = sum(terms)
                if math.isfinite(e) or min(terms) < 0 < max(terms) or any(
                        2 * dp > abs(p) or 2 * dq > abs(q)
                        for p, q, dp, dq in zip(left, right, dl, dr)):
                    raise NotSupported(OUT_OF_RANGE)
            out[i][j] = out[j][i] = e
    return out


def chol2inv(sess, call, args):
    got = _given(args, "x", "size", "LINPACK")
    x = force(got["x"])                                                     # C1b
    x = x if is_factor(x) else _drop_class(x)                               # C6c
    dims = _dims(x)
    flat = dims is None or len(dims) != 2
    if flat and (not isinstance(x, RVector) or x.type != "double" or                        # C6b
                 dims is not None and len(dims) > 2 and len(x.data) != 1):                  # C6d
        raise RError(NOT_A_MATRIX, call)
    nrow, ncol = (len(x.data), 1) if flat else dims
    values = None if flat else _numbers(x, sess, None)                      # C6c, C6d
    _defunct(got, call)
    size = _size_argument(force(got["size"]), sess, call) if "size" in got else ncol
    if size < 1:
        raise RError("'size' argument must be a positive integer", call)
    if flat:
        if size > 1:
            raise RError(NOT_A_MATRIX, call)
        return _matrix("double", [_inverse_square(x.data[0], call) if x.data else math.inf], 1, 1)
    if size > ncol:
        raise RError("'size' cannot exceed ncol(x) = %d" % ncol, call)
    if size > nrow:
        raise RError("'size' cannot exceed nrow(x) = %d" % nrow, call)
    with reserve(4 * size * size, "double"):
        if size == 1:
            return _matrix("double", [_inverse_square(values[0], call)], 1, 1)
        read = [values[j * nrow:j * nrow + j + 1] for j in range(size)]
        u = [[_float(e) for e in c] for c in read]
        for j, c in enumerate(u):                                           # C3
            if c[j] == 0:
                _zero_on_diagonal(j + 1, call)
        kind = _unknown([e for c in read for e in c], "chol2inv()")          # C11a
        if kind:
            return _matrix("double", [None if kind == "NA" else math.nan] * size ** 2, size, size)
        if size <= HERE:
            _, w = _upper_inverse(u)
            if not size * max(abs(e) if e == e else math.inf for r in w for e in r) < 1e150:    # C9c
                return _matrix("double", [e for c in _careful_product(u, w) for e in c], size, size)
            out = [[0.0] * size for _ in range(size)]
            for j in range(size):
                for i in range(j + 1):
                    out[i][j] = out[j][i] = _sum(list(map(mul, w[i][j - i:], w[j])))
        else:
            w = _upper_inverse_wide([c + [0.0] * (size - len(c)) for c in u])
            out = matmul(w, _transpose(w), True)
            if not all(map(math.isfinite, (e for c in out for e in c))):
                raise NotSupported(OUT_OF_RANGE)
            for j in range(size):                  # exactly symmetric
                for i in range(j):
                    out[i][j] = out[j][i]
        return _matrix("double", [e for c in out for e in c], size, size)


# ---------------------------------------------------------------- det

def _class_words(x):
    """How R names the class of a value in the error below."""
    given = _attr(x, "class")
    if isinstance(given, RVector) and given.data:
        words = [str(e) for e in given.data]
    elif x is NULL:
        words = ["NULL"]
    elif not isinstance(x, (RVector, RList)):
        raise RError("det() and determinant() need a numeric matrix", None)
    else:
        type_ = x.type if isinstance(x, RVector) else "list"
        words = ["array"] * (_dims(x) is not None) + [type_] + ["numeric"] * (type_ in ("integer", "double"))
    return words[0] if len(words) == 1 else "c(%s)" % ", ".join("'%s'" % w for w in words)


def _square_numbers(x, sess, call):
    """The numbers of a square matrix, also one of text or a list, or R's error (D7, D9)."""
    d = _dims(x)
    if d is None or len(d) != 2 or _attr(x, "class") is not None:
        raise RError("no applicable method for 'determinant' applied to an object of class \"%s\""
                     % _class_words(x), call)
    if isinstance(x, RVector) and x.type == "complex":
        raise RError("'determinant' not currently defined for complex matrices", call)
    if d[0] != d[1]:
        raise RError("'x' must be a square matrix", call)
    return _numbers(x, sess, None)


SINGULAR = 0.0, 0, None


def _log_and_sign(x, values, what):
    """(mantissa, exponent) of the determinant with sign, and the factors if they are ours (D1);
    SINGULAR if it is exactly 0."""
    n = _dims(x)[0]
    data = [_float(e) for e in values]
    if n == 0:
        return 1.0, 0, None
    shift, cols = 0, _columns(data, n, n)
    with reserve(5 * n * n, "double"):
        factors = _Factors(cols)
        if _is_singular(cols, factors):                                     # D4n
            return SINGULAR
        if not factors.finite() and n <= HERE:                              # D1a
            with _wide_numbers():
                q = Fraction(_wide_inverse(cols)[2])
            if q == 0:
                return 0.0, 0, None
            e = abs(q.numerator).bit_length() - q.denominator.bit_length()
            return float(q / Fraction(2) ** e), e, None
        if not factors.finite():
            shift = 64
            small = [math.ldexp(e, -shift) for e in data]
            factors = _Factors(_columns(small, n, n))
            if not factors.finite() or any(math.ldexp(s, shift) != e
                                           for s, e in zip(small, data)):
                raise NotSupported("%s where the factorization leaves the range of the numbers"
                                   % what)
    mantissa, exponent = -1.0 if factors.odd() else 1.0, shift * n
    for p in factors.pivots:
        m, e = math.frexp(p)
        mantissa, up = math.frexp(mantissa * m)
        exponent += e + up
    return mantissa, exponent, factors


def _from_parts(m, e):
    try:
        return math.ldexp(m, e)
    except OverflowError:
        return math.copysign(math.inf, m)


TOO_SMALL = "%s of a matrix whose factorization has a pivot below the normal range"    # D4h


def det(sess, call, args):
    x = force(_given(args, "x")["x"])
    values = _square_numbers(x, sess, call)
    kind = _unknown(values, "det()")                                        # D6c
    if kind:
        return RVector("double", [None if kind == "NA" else math.nan], None)
    parts = m, e, factors = _log_and_sign(x, values, "det()")
    found = _from_parts(m, e) if m else 0.0
    if parts is not SINGULAR and _in_doubt(m, factors) and not (found == 0 and _vanishes(values)):
        raise NotSupported(TOO_SMALL % "det()")                             # D4q
    return RVector("double", [found], None)


def _in_doubt(m, factors):
    """Whether the determinant of a regular matrix hangs on numbers near the lower end (D4g, D4h):
    m is the mantissa of the product of the pivots."""
    if m:
        return bool(factors) and _divided_by_tiny(factors)
    return factors is None or any(0 < abs(e) < TINY for c in factors.cols for e in c)


def _vanishes(values):
    """Whether the exact determinant is shown to be so small that it rounds to 0 (D4q)."""
    n = math.isqrt(len(values))
    cols = _columns([Fraction(_float(e)) for e in values], n, n)
    limit = Fraction(2) ** -1075
    return math.prod(sum(map(abs, c)) for c in cols) <= limit or \
        n <= 16 and abs(_exact_determinant(cols)) <= limit


def _exact_determinant(cols):
    """The determinant of a matrix of doubles, given as fractions, by elimination in whole numbers."""
    return Fraction(_whole_determinant([[int(e * 2 ** 1074) for e in c] for c in cols]), 2 ** (1074 * len(cols)))


def _whole_determinant(left):
    """The determinant of a matrix of whole numbers, up to its sign."""
    before = 1
    while left:
        at = next((j for j, c in enumerate(left) if c[0]), None)
        if at is None:
            return 0
        first = left.pop(at)                                                # a sign at most
        left = [[(first[0] * e - c[0] * f) // before for e, f in zip(c[1:], first[1:])]
                for c in left]
        before = first[0]
    return before


def determinant(sess, call, args):
    got = _given(args, "x", "logarithm")
    x = force(got["x"])
    values = _square_numbers(x, sess, call)
    log = True
    if "logarithm" in got:
        given = force(got["logarithm"])
        if not values:                                                      # D7d
            log = _one_truth(given, call)
            return _determinant_list(0.0 if log else 1.0, 1, RVector(given.type, given.data, given.attrs))
        log = _first_truth(given)                                           # D7a
        if log is None:
            raise RError("argument 'logarithm' must be logical", call)
    kind = _unknown(values, "determinant()")                                # D6c
    if kind:
        return _determinant_list(None if kind == "NA" else math.nan, 1, log)
    parts = m, e, factors = _log_and_sign(x, values, "determinant()")
    pivots = factors and factors.pivots
    if not m:                                                               # D4n, D4o
        if parts is not SINGULAR and _in_doubt(m, factors):                 # D4g
            raise NotSupported("determinant() where rounding makes a pivot 0 and numbers are near "
                               "the ends of the range")
        m, size = 1.0, -math.inf if log else 0.0
    elif _in_doubt(m, factors):
        raise NotSupported(TOO_SMALL % "determinant()")
    elif log:
        size = _sum([math.log(abs(m)), e * math.log(2.0)]) if pivots is None or abs(e) > 1000 \
            else _sum([math.log(abs(p)) for p in pivots])
    else:
        size = _from_parts(abs(m), e)
    return _determinant_list(size, 1 if m > 0 else -1, log)


def _determinant_list(modulus, sign, log):
    if not isinstance(log, RVector):
        log = RVector("logical", [log])
    return RList([RVector("double", [modulus], {"logarithm": log}),
                  RVector("integer", [sign], None)],
                 {"names": RVector("character", ["modulus", "sign"]),
                  "class": RVector("character", ["det"])})                  # D3a


# ---------------------------------------------------------------- diag

_ZERO = {"logical": False, "integer": 0, "double": 0.0, "complex": 0j}
_RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def _extent(v, name, sess, call):
    """nrow or ncol: the first number, cut to a whole one (case 78, G10, G11)."""
    e = _whole_number(v, sess, call)                                        # O2
    if e is None:
        raise RError("invalid '%s' value (too large or NA)" % name, call)
    if e < 0:
        raise RError("invalid '%s' value (< 0)" % name, call)
    return e


def _with_diagonal(values, type_, nrow, ncol):
    with reserve(nrow * ncol, type_):
        data = [_ZERO[type_]] * (nrow * ncol)
        for i in range(min(nrow, ncol)):
            data[i * (nrow + 1)] = values[i % len(values)]
        return _matrix(type_, data, nrow, ncol)


def _diagonal_values(x, sess, call):
    """A vector that can stand on a diagonal: text and lists are read as numbers (G11)."""
    if isinstance(x, RList) or isinstance(x, RVector) and x.type == "character":
        return RVector("double", _numbers(x, sess, call))
    if not isinstance(x, RVector) or x.type not in _ZERO:
        raise RError("diag() needs a matrix or a numeric vector", call)
    return x


def diag(sess, call, args):
    got = _given(args, "x", "nrow", "ncol", "names")
    if "x" not in got:                                                      # G6
        if "nrow" not in got:
            raise RError('argument "nrow" is missing, with no default', call)
        nrow = _extent(force(got["nrow"]), "nrow", sess, call)
        ncol = _extent(force(got["ncol"]), "ncol", sess, call) if "ncol" in got and not left_out(got["ncol"]) else nrow    # G12
        return _with_diagonal([1.0], "double", nrow, ncol)
    x = force(got["x"])
    dims = _dims(x)
    if is_df(x):
        dims, x = None, RList(x.data)                                       # G11
    x = _drop_class(x)                                                      # G9
    if dims is not None and len(dims) == 2:                                 # G1, G2
        if "nrow" in got or "ncol" in got:
            raise RError("'nrow' or 'ncol' cannot be specified when 'x' is a matrix", call)
        named = _one_truth(force(got["names"]), call) if "names" in got else True
        m = min(dims)
        attrs = None
        if named and m:
            rows, cols = _dim_names(x)
            if rows is not None and cols is not None and rows[:m] == cols[:m]:
                attrs = {"names": RVector("character", rows[:m])}
        values = [x.data[i * (dims[0] + 1)] for i in range(m)]
        return RList(values, attrs) if isinstance(x, RList) else RVector(x.type, values, attrs)
    if dims is not None and len(dims) > 2:                                  # G13
        raise RError("'x' is an array, but not one-dimensional.", call)
    if x is NULL:
        x = RVector("double", [], None)
    alone = len(getattr(x, "data", ())) == 1 and not {"nrow", "ncol", "names"} & set(got)
    if alone:                                                               # G3, G3a
        try:
            n = _extent(_diagonal_values(x, sess, call), "nrow", sess, call)
        except RError as error:
            if error.message == NOT_ONE_VALUE:
                raise RError(NOT_ONE_VALUE.replace("double", "integer"), call) from None
            raise
        return _with_diagonal([1.0], "double", n, n)
    x = _diagonal_values(x, sess, call)                                     # G12
    nrow = _extent(force(got["nrow"]), "nrow", sess, call) if "nrow" in got and not left_out(got["nrow"]) else len(x.data)
    ncol = _extent(force(got["ncol"]), "ncol", sess, call) if "ncol" in got and not left_out(got["ncol"]) else nrow
    if not x.data and min(nrow, ncol):                                      # G5
        raise RError("'x' must have positive length", call)
    return _with_diagonal(x.data, x.type, nrow, ncol)                       # G4a, G5a


def _lifted(v, type_):
    """The data of a vector in a higher type; a list holds each value by itself (G8d)."""
    if type_ == "list":
        return list(v.data) if isinstance(v, RList) else [RVector(v.type, [e]) for e in v.data]
    if v.type == type_:
        return list(v.data)
    if type_ == "character":
        return list(to_strings(RVector(v.type, v.data)))
    make = {"integer": int, "double": _float, "complex": lambda e: complex(_float(e))}[type_]
    return [None if e is None else make(e) for e in v.data]


def _replaced(v, places, value, which):
    """The data of v, and its type, with value[which(i)] at each place i, in the higher type."""
    if isinstance(v, RList) or isinstance(value, RList):
        type_ = "list"
    else:
        type_ = max(v.type, value.type, key=_RANK.get)
    data, new = _lifted(v, type_), _lifted(value, type_)
    for i, place in enumerate(places):
        data[place] = new[which(i)]
    if type_ == "list":                                                     # G8e
        return RList(data, dict(v.attrs) if isinstance(v, RList) and v.attrs else None)
    return RVector(type_, data, dict(v.attrs) if v.attrs else None)         # G8g


OTHER_VALUE = "putting such a value on the diagonal of this data frame"


def _new_cell(column, i, value, k, sess, call):
    """Column i of a data frame with value[k] in its row i (G8b, G8h to G8j)."""
    if isinstance(column, RVector) and column.type in _RANK and _attr(column, "dim") is None:
        kind = _attr(column, "class")
        plain = isinstance(value, RVector) and _attr(value, "class") is None
        if kind is None or getattr(kind, "data", None) == ["AsIs"] or \
                getattr(kind, "data", None) == ["difftime"] and not has_class(value, "difftime"):
            return _replaced(column, [i], value, lambda _: k)                # G8b, G8j
        if is_factor(column) and (plain or is_factor(value)):
            return _with_labels(column, [i], value, lambda _: k, sess, call)
        clock = next((c for c in ("Date", "POSIXct") if has_class(column, c)), None)    # G8i
        if clock and (plain or has_class(value, clock)) and \
                value.type in NUMERIC and column.type in ("integer", "double"):
            e = value.data[k]
            if value.type == "logical" and e is not None:
                raise RError("do not know how to convert 'value' to class \u201c%s\u201d" % clock, call)
            one = RVector("double" if value.type == "logical" else value.type, [e])
            return _replaced(column, [i], one, lambda _: 0)
        if clock and plain and value.type == "character" and column.type in ("integer", "double"):
            days = _day_from_text(value.data[k], call)                      # G8k
            if clock == "POSIXct":
                zone = _attr(column, "tzone")
                if not isinstance(zone, RVector) or zone.data not in (["UTC"], ["GMT"]):
                    raise NotSupported(OTHER_VALUE)
                days = None if days is None else days * 86400.0
            return _replaced(column, [i], RVector("double", [days]), lambda _: 0)
        raise NotSupported(OTHER_VALUE)
    raise NotSupported("replacing the diagonal of a data frame with such columns")


NOT_A_DATE = "character string is not in a standard unambiguous format"
_DATE = re.compile(r"([0-9]{4})([-/])([0-9]{1,2})\2([0-9]{1,2})", re.ASCII)


def _day_from_text(text, call):
    """The days from 1970-01-01 to a date written year-month-day or year/month/day (G8k)."""
    if text is None:
        return None
    parts = _DATE.fullmatch(text)
    if parts:
        year, month, day = (int(parts.group(g)) for g in (1, 3, 4))
        if year:
            try:
                return float(datetime.date(year, month, day).toordinal() - EPOCH)
            except ValueError:
                raise RError(NOT_A_DATE, call) from None
    elif text.strip() and not any(map(str.isdigit, text)):
        raise RError(NOT_A_DATE, call)
    raise NotSupported("reading this text as a date")


def _code_for(column, value, k, warn):
    """The code of value[k] among a factor's levels, or NA and a warning (G8h)."""
    levels, theirs = _attr(column, "levels"), _attr(value, "levels")
    e = value.data[k]
    if not isinstance(levels, RVector) or value.type == "complex" and e is not None and e != e:
        raise NotSupported(OTHER_VALUE)
    levels = levels.data
    if is_factor(value):
        if not isinstance(theirs, RVector) or e is not None and not 1 <= e <= len(theirs.data):
            raise NotSupported(OTHER_VALUE)
        text = None if e is None else theirs.data[e - 1]
    else:
        text = None if e is None else to_strings(RVector(value.type, [e]))[0]
    if text is None and (None in levels or "NA" in levels):
        raise NotSupported(OTHER_VALUE)
    code = levels.index(text) + 1 if text is not None and text in levels else None
    if code is None and text is not None and e == e:
        warn("invalid factor level, NA generated")
    return code


def _with_labels(x, places, value, which, sess, call):
    """A factor, also one that is a matrix, with value[which(i)] at each place i, by its label (G8h, G8n)."""
    said = {}
    codes = [_code_for(x, value, which(i), said.setdefault) for i in range(len(places))]
    for words in said:
        sess.warn(words, call)
    data = list(x.data)
    for place, code in zip(places, codes):
        data[place] = code
    return RVector("integer", data, dict(x.attrs))


def _known(v):
    return isinstance(v, RList) and not is_df(v) or isinstance(v, RVector) and v.type in _RANK


def set_diag(sess, call, args):
    got = _given(args, "x", "value")
    x = force(got["x"])
    frame = is_df(x)
    if frame:
        rows = _attr(x, "row.names")
        dims = [len(rows.data) if isinstance(rows, RVector) else
                len(getattr(x.data[0], "data", ())) if x.data else 0, len(x.data)]
    else:
        dims = _dims(x)
    if dims is None or len(dims) != 2:
        raise RError("only matrix diagonals can be replaced", call)
    if not frame and not _known(x):
        raise NotSupported("replacing the diagonal of a matrix of this kind")
    value = force(got["value"])                                             # G8l
    if is_df(value):                                                        # G8f
        value = RList(value.data)
    if value is not NULL and not _known(value):
        raise NotSupported("a new diagonal of this kind")
    m, count = min(dims), 0 if value is NULL else len(value.data)
    if count != m and count != 1:
        raise RError("replacement diagonal has wrong length", call)
    if m == 0:                                                              # G8c
        return x

    def which(i):
        return i % count
    if not frame:
        places = [i * (dims[0] + 1) for i in range(m)]
        with reserve(len(x.data), "double"):
            if is_factor(x):                                                # G8n
                if not isinstance(value, RVector) or _attr(value, "class") is not None and not is_factor(value):
                    raise NotSupported("such a value on the diagonal of a factor")
                return _with_labels(x, places, value, which, sess, call)
            return _replaced(x, places, value, which)
    if any(len(getattr(c, "data", ())) != dims[0] for c in x.data[:m]):     # G8m
        raise NotSupported("replacing the diagonal of a data frame with such columns")
    return RList([_new_cell(c, i, value, which(i), sess, call) for i, c in enumerate(x.data[:m])]
                 + list(x.data[m:]), dict(x.attrs))


# ---------------------------------------------------------------- eigen, size 1 and 2

class _Open(Exception):
    """A choice that rounding inside LAPACK would make."""


def _root(q):
    """The square root of a fraction, right to a relative error of 2^-120 at least."""
    if q == 0:
        return q
    up = 250 - (q.numerator.bit_length() - q.denominator.bit_length())
    up += up % 2
    whole = (q.numerator << up) // q.denominator if up >= 0 \
        else q.numerator // (q.denominator << -up)
    r = math.isqrt(whole)
    half = up // 2
    return Fraction(r, 1 << half) if half >= 0 else Fraction(r << -half)


def _round(q):
    try:
        return float(q)
    except OverflowError:
        return math.inf if q > 0 else -math.inf


def _unit(x, y):
    """The vector (x, y) of fractions, brought to length 1."""
    big = max(abs(x), abs(y))
    x, y = _round(x / big), _round(y / big)
    h = math.hypot(x, y)
    return x / h, y / h


def _pair_of_values(a, d, bc):
    """m + r and m - r for the real values of [a, b; c, d], r > = 0, without cancellation."""
    m, r = (a + d) / 2, _root(((a - d) / 2) ** 2 + bc)
    if m == 0:
        return r, -r
    big = m + r if m > 0 else m - r
    small = (a * d - bc) / big
    return (big, small) if m > 0 else (small, big)


def _symmetric_2(a, b, d, only):
    """Values in decreasing order and their vectors (E6-E8), arguments as floats.

    The rule, from dlaev2 read with exact numbers: let p = a - d, g = p + s r with
    r = sqrt(p^2 + 4b^2) and s the sign of p (+ for 0). u = k (-2b, g) with k = s, but
    k = -sign(b) if p is so small that |p| + |2b| rounds to |2b|; u = (1, 0) for p = b = 0.
    The value of larger modulus has the vector w = u, turned by 90 degrees if s is the sign
    of a + d (+ for 0); the other value has w turned by 90 degrees. dstemr then orders."""
    qa, qb, qd = Fraction(a), Fraction(b), Fraction(d)
    p, trace = qa - qd, qa + qd
    values = _pair_of_values(qa, qd, qb * qb)
    if only:                                           # E19
        return values, None
    top = max(abs(a), abs(b), abs(d))
    s = 1 if p >= 0 else -1
    t = 1 if trace >= 0 else -1
    if b == 0:
        g = 2 * p
        u = (Fraction(0), Fraction(1)) if p else (Fraction(1), Fraction(0))
    else:
        g = p + s * _root(p * p + 4 * qb * qb)
        ratio = abs(p) / abs(2 * qb)
        lost = _round(ratio) + 1.0 == 1.0
        if p and Fraction(1, 2 ** 55) < ratio < Fraction(1, 2 ** 51):
            f = 2.0 ** -math.frexp(top)[1]
            lost = abs(a * f - d * f) + abs(2 * b * f) == abs(2 * b * f)
        k = (-1 if b > 0 else 1) if lost else s
        u = (-2 * qb * k, g * k)
    u = _unit(*u)
    w = (-u[1], u[0]) if s == t else u
    other = (-w[1], w[0])
    leading_first = t > 0
    if values[0] - values[1] <= 8 * EPS * Fraction(top) and values[0] != values[1]:
        leading_first = not _swapped(a, b, d)
    elif values[0] == values[1]:
        leading_first = True
    return values, ((w, other) if leading_first else (other, w))


def _swapped(a, b, d):
    """Whether the rounded formulas of dlaev2 (lines 164-205) put rt1 below rt2, used only for
    values that agree to the last digits."""
    adf, ab = abs(a - d), abs(2 * b)
    big, small = max(adf, ab), min(adf, ab)
    r = big * math.sqrt(1 + (small / big) ** 2)
    trace = a + d
    if trace == 0:
        return False
    first = 0.5 * (trace - r if trace < 0 else trace + r)
    hi, lo = (a, d) if abs(a) > abs(d) else (d, a)
    x, y = hi / first, b / first
    return first < x * lo - y * b


LEAST = 2.0 ** -969             # smallest normal number / epsilon, times the order 2


def _unsymmetric_2(a, b, c, d, only):
    """Values and vectors of [a, b; c, d] as dgeev finds them, in doubles (E21).

    The steps: rescale, bring to triangular form by an exchange or balance, turn into
    [a, b; 0, d] or [a, b; c, a], solve there for the vectors, and take it all back."""
    top = max(map(abs, (a, b, c, d)))
    edge = min(max(top, 2.0 ** -459), 2.0 ** 459) if top else 0.0
    if edge != top:                                                         # E21g
        a, b, c, d = (e * (edge / top) for e in (a, b, c, d))
    exchanged = b == 0 and c != 0                                           # E21a
    if exchanged:
        a, b, c, d = d, c, 0.0, a
    grow = (1.0, 1.0)
    turn = (1.0, 0.0)
    if c != 0:
        b, c, grow = _balanced(a, b, c, d)
        if _negligible(a, b, c, d):
            c = 0.0
        else:
            a, b, c, d, turn = _standard_form(a, b, c, d)
    if c == 0:
        values, vectors = [a, d], None if only else _triangle_vectors(a, b, d, turn)
    else:
        w = math.sqrt(abs(b)) * math.sqrt(abs(c))
        values, vectors = [complex(a, w), complex(a, -w)], None
        if not only:
            vectors = _pair_vectors(b, c, turn, grow)
    if edge != top:
        back = top / edge
        values = [complex(e.real * back, e.imag * back) if isinstance(e, complex) else e * back
                  for e in values]
    if only:
        return _by_modulus(values, None)
    if c == 0:
        vectors = [_of_length_1([e * g for e, g in zip(v, grow)]) for v in vectors]
    if exchanged:
        vectors = [v[::-1] for v in vectors]
    if not all(cmath.isfinite(e) for part in (values, *vectors) for e in part):
        raise _Open
    return _by_modulus(values, vectors)


def _by_modulus(values, vectors):
    """The larger modulus first, a tie as LAPACK left it (E6, E14)."""
    if not isinstance(values[0], complex) and abs(values[1]) > abs(values[0]):
        values = values[::-1]
        vectors = vectors and vectors[::-1]
    return values, vectors


def _norm(x, y):
    """The length, rounded once (E21j)."""
    return math.hypot(x, y)


def _of_length_1(v):
    size = 1.0 / _norm(*v)
    return [e * size for e in v]


def _balanced(a, b, c, d):
    """b and c after scaling by powers of two, and the two powers (E21a, E21f)."""
    grow = [1.0, 1.0]

    def less(p, q, own, at_a_tie=None):
        """p < q for two norms; 'own' is the element on the diagonal that both contain."""
        if own and at_a_tie is not None and abs(p - q) <= 8 * EPS * q:
            return at_a_tie
        return p < q

    moved = True
    while moved:
        moved = False
        for k, own in ((0, a), (1, d)):
            down, across = (c, b) if k == 0 else (b, c)
            col, row = _norm(own, down), _norm(own, across)
            before, power = col + row, 1.0
            while less(col, row / 2, own, False if power == 1 else None):   # E21h
                col, row, power = col * 2, row / 2, power * 2
            while not less(col / 2, row, own, True if power == 1 else None):
                col, row, power = col / 2, row * 2, power / 2
            if not less(col + row, 0.95 * before, own):
                continue
            if not 2.0 ** -900 < power * grow[k] < 2.0 ** 900:
                raise _Open
            moved = True
            grow[k] *= power
            down, across = down * power, across / power
            b, c = (across, down) if k == 0 else (down, across)
    return b, c, tuple(grow)


def _negligible(a, b, c, d):
    """Whether c counts as zero beside the others (E21b)."""
    if abs(c) <= LEAST:
        return True
    if abs(c) > EPS * (abs(a) + abs(d)):
        return False
    most, less = max(abs(b), abs(c)), min(abs(b), abs(c))
    far, near = max(abs(d), abs(a - d)), min(abs(d), abs(a - d))
    whole = far + most
    return less * (most / whole) <= max(LEAST, EPS * (near * (far / whole)))


def _sign(x, y):
    return math.copysign(x, y)


def _standard_form(a, b, c, d):
    """[a, b; c, d] turned by (cs, sn) into a triangle or a block with equal diagonal (E21c)."""
    gap = a - d
    if gap == 0 and _sign(1.0, b) != _sign(1.0, c):
        return a, b, c, d, (1.0, 0.0)
    p = 0.5 * gap
    most, less = max(abs(b), abs(c)), min(abs(b), abs(c)) * _sign(1.0, b) * _sign(1.0, c)
    scale = max(abs(p), most)
    z = (p / scale) * p + (most / scale) * less
    if z >= 4 * EPS:                                    # clearly two real values
        z = p + _sign(math.sqrt(scale) * math.sqrt(z), p)
        length = _long_side(c, z)
        return d + z, b - c, 0.0, d - (most / z) * less, (z / length, c / length)
    # make the diagonal equal first
    both = b + c
    shift = -math.frexp(max(abs(gap), abs(both)))[1]    # a power of two changes no rounding
    gap, wide = math.ldexp(gap, shift), math.ldexp(both, shift)
    length = _long_side(wide, gap)
    cs = math.sqrt(0.5 * (1.0 + abs(wide) / length))
    sn = -(0.5 * gap / (length * cs)) * _sign(1.0, wide)
    left = a * cs + b * sn, -a * sn + b * cs
    right = c * cs + d * sn, -c * sn + d * cs
    mean = 0.5 * ((left[0] * cs + right[0] * sn) + (-left[1] * sn + right[1] * cs))
    b, c = left[1] * cs + right[1] * sn, -(left[0] * sn) + right[0] * cs
    if c == 0:
        return mean, b, c, mean, (cs, sn)
    if b == 0:
        return mean, -c, 0.0, mean, (-sn, cs)
    if (b > 0) != (c > 0):                              # a complex pair
        return mean, b, c, mean, (cs, sn)
    rb, rc = math.sqrt(abs(b)), math.sqrt(abs(c))
    half, inverse = _sign(rb * rc, c), 1.0 / math.sqrt(abs(b + c))
    c1, s1 = rb * inverse, rc * inverse
    return mean + half, b - c, 0.0, mean - half, (cs * c1 - sn * s1, cs * s1 + sn * c1)


def _long_side(x, y):
    big, small = max(abs(x), abs(y)), min(abs(x), abs(y))
    return big * math.sqrt(1.0 + (small / big) ** 2) if small else big


def _triangle_vectors(a, b, d, turn):
    """The two vectors of [a, b; 0, d], turned back; the largest element is 1 (E21d)."""
    cs, sn = turn
    gap, least = a - d, max(EPS * abs(d), LEAST)
    x = -b / (gap if abs(gap) >= least else least)
    out = []
    for v in ((cs, sn), (x * cs - sn, x * sn + cs)):
        size = max(map(abs, v))
        if not 0 < size < math.inf:
            raise _Open
        out.append([e * (1.0 / size) for e in v])
    return out


def _pair_vectors(b, c, turn, grow):
    """The two vectors of the values a + iw, a - iw of [a, b; c, a] (E21d, E21e)."""
    cs, sn = turn
    w = math.sqrt(abs(c)) * math.sqrt(abs(b))
    p, q = (1.0, w / b) if abs(b) >= abs(c) else (-w / c, 1.0)
    v = [(cs * p, -sn * q), (sn * p, cs * q)]           # (real, imaginary) of each element
    size = 1.0 / max(abs(x) + abs(y) for x, y in v)
    v = [(x * size * g, y * size * g) for (x, y), g in zip(v, grow)]
    size = 1.0 / _long_side(*(_norm(*part) for part in zip(*v)))
    v = [(x * size, y * size) for x, y in v]
    k = 0 if v[0][0] * v[0][0] + v[0][1] * v[0][1] >= v[1][0] * v[1][0] + v[1][1] * v[1][1] else 1
    f, g = v[k]
    if g == 0:
        cs, sn = 1.0, 0.0
    elif f == 0:
        cs, sn = 0.0, _sign(1.0, g)
    else:
        length = math.sqrt(f * f + g * g)
        cs, sn = abs(f) / length, g / _sign(length, f)
    first = [complex(cs * x + sn * y, 0.0 if i == k else cs * y - sn * x)
             for i, (x, y) in enumerate(v)]
    return [first, [e.conjugate() for e in first]]


def _flags(got, call):
    """only.values, and symmetric or None; read in the order of the page (E1a)."""
    symmetric = None
    if "symmetric" in got:
        symmetric = _one_truth(force(got["symmetric"]), call)               # E3a
    only = False
    if "only.values" in got:
        given = force(got["only.values"])
        if _first_truth(given) is None:                                     # E3b
            raise RError("invalid 'only.values' argument", call)
        only = _one_truth(given, call)
    return only, symmetric


def eigen(sess, call, args):
    got = _given(args, "x", "symmetric", "only.values")
    x = force(got["x"])
    if has_class(x, "data.frame"):                                          # E22
        whole = _from_data_frame(x)
        if whole is None:                                                   # E22a
            rows = _attr(x, "row.names")
            if isinstance(rows, RVector) and len(rows.data) != len(x.data):
                raise RError("non-square matrix in 'eigen'", call)
            raise RError("infinite or missing values in 'x'", call)
        x = whole
    if isinstance(x, RList):                                                # E22b
        raise RError("non-square matrix in 'eigen'" if len(x.data) != 1 and
                     (_shape(x) or (0, 1))[0] != (_shape(x) or (0, 1))[1] else
                     "default method not implemented for type 'list'", call)
    if x is NULL:                                                           # E25
        raise RError(NO_VECTOR, call)
    if not isinstance(x, RVector):
        raise RError("eigen() needs a numeric matrix", call)
    if isinstance(x, RVector) and x.type == "complex":                      # Z1
        return _complex_eigen(x, got, call)
    coded = is_factor(x)
    x = _drop_class(x)                                                      # E24
    if x.type not in NUMERIC + ("character",):
        raise RError("eigen() needs a numeric matrix", call)
    shape = (1, 1) if len(x.data) == 1 else _shape(x)
    if shape is None or shape[0] != shape[1]:                               # E1
        raise RError("non-square matrix in 'eigen'", call)
    n = shape[0]
    if n == 0:
        raise RError("0 x 0 matrix", call)
    if x.type == "character" or coded or \
            not all(map(math.isfinite, data := _floats(x))):                # E2
        raise RError("infinite or missing values in 'x'", call)
    only, symmetric = _flags(got, call)
    if n > 2:
        symmetric = looks_symmetric(data, n) if symmetric is None else symmetric
        return _eigen_list(*eigen_pairs(call, data, n, symmetric, only), n, only)
    if n == 1:
        values, vectors = [data[0]], [1.0]
        kind = "double"
    else:
        values, vectors = _eigen_2(x, data, symmetric, only)
        kind = "complex" if isinstance(values[0], complex) else "double"
    return _eigen_list(kind, values, kind, vectors, n, only)


def _eigen_list(kind, values, kind_v, vectors, n, only):
    names = {"names": RVector("character", ["values", "vectors"])}
    if only:
        return RList([RVector(kind, values, None), NULL], names)
    names["class"] = RVector("character", ["eigen"])
    return RList([RVector(kind, values, None), _matrix(kind_v, vectors, n, n)], names)


def _eigen_2(x, data, symmetric, only):
    a, c, b, d = data
    if symmetric is None:
        symmetric = looks_symmetric(data, 2)                                # E4, E5b
    try:
        values, vectors = _symmetric_2(a, c, d, only) if symmetric else _unsymmetric_2(a, b, c, d, only)
    except _Open:
        raise NotSupported("eigen() of this matrix, where numbers leave the range") from None
    return ([v if isinstance(v, complex) else _round(v) for v in values],
            None if only else [e for v in vectors for e in v])


# ---------------------------------------------------------------- eigen for complex numbers

def _complex_eigen(x, got, call):
    x = _drop_class(x)
    shape = (1, 1) if len(x.data) == 1 else _shape(x)
    if shape is None or shape[0] != shape[1]:
        raise RError("non-square matrix in 'eigen'", call)
    n = shape[0]
    if n == 0:
        raise RError("0 x 0 matrix", call)
    data = [_complex(e) for e in x.data]
    if not all(map(cmath.isfinite, data)):
        raise RError("infinite or missing values in 'x'", call)
    only, symmetric = _flags(got, call)
    if any(math.isinf(_length(e)) for e in data):                           # Z3b
        raise NotSupported("eigen() with an element whose length is beyond the largest number")
    if symmetric is None:
        symmetric = looks_symmetric(data, n)                                # Z2a
    if n > 2:
        return _eigen_list(*eigen_pairs(call, data, n, symmetric, only), n, only)
    if n == 1:
        return _eigen_list("double" if symmetric else "complex",
                           [data[0].real if symmetric else data[0]], "complex", [1 + 0j], 1, only)
    a, c, b, d = data
    if symmetric:
        top = max(map(_length, (a.real, c, d.real)))
        k = 0 if MODEST[0] < top < MODEST[1] or not top else math.frexp(top)[1]
        below = c
        if k:                                                               # Z3b
            a, c, d = (_shifted(e, -k) for e in (a, c, d))
            size = _length(c)
            rescaled = _working_unit(max(abs(a.real), abs(d.real), size), k)[1] or \
                _from_parts(max(abs(a.real), abs(d.real)) + size, k) < 2.0 ** -404   # Z3i
            if c and rescaled and min(abs(a.real + d.real), abs(a.real - d.real)) < 16 * EPS:
                raise NotSupported("eigen() of a complex matrix near the ends of the range, where "
                                   "rounding decides the signs of the vectors")
        values, vectors = _hermitian_2(a.real, below, d.real, k)
        values = [_from_parts(e, k) for e in values] if k else values
        if not all(map(math.isfinite, values)):
            raise NotSupported("eigen() where a value leaves the range of the numbers")
    else:
        values, flat = _complex_2((a, b, c, d), only)
        return _eigen_list("complex", values, "complex", flat, 2, only)
    return _eigen_list("double", values, "complex", [e for v in vectors for e in v], 2, only)


def _hermitian_2(a, c, d, k):
    """Values and vectors of [a, conj(c); c, d], a and d real (Z3), where a and d were multiplied by
    2^-k before and c was not. A turn of the second unit vector makes c the real number e, found
    from c in a unit of its own (Z3d); the rest is the real 2 x 2 rotation of dlaev2."""
    own = math.frexp(max(abs(c.real), abs(c.imag)))[1]
    c = _shifted(c, -own)
    top = max(abs(a), abs(d), _length(_shifted(c, own - k)))
    if top and _working_unit(top, k)[1]:                                    # Z3g
        c = complex(c.real - c.imag * 0.0, c.imag)
    if c.imag:
        most = max(abs(c.real), abs(c.imag))                                    # dlapy3
        size = most * math.sqrt((c.real / most) ** 2 + (c.imag / most) ** 2)
        e = -math.copysign(size, c.real)
        phase = complex(c.real / e, c.imag / e)
        t = complex((e - c.real) / e, -c.imag / e)                          # zlarfg's tau
        w = t * d
        w -= 0.5 * (t * w.conjugate()) * 1.0
        turned = d - 2 * w.real
    else:
        e, phase, turned = c.real, 1 + 0j, d
    e = _from_parts(e, own - k)
    if _taken_for_zero(a, d, e, k):                                             # Z3e
        first, second, one, two = a, d, (1.0, 0.0), (0.0, 1.0)              # nothing to turn
        falling = turned < a                                                # Z3f
    else:
        gap, twice = a - turned, 2 * e                                      # Z3c
        side = 1 if gap >= 0 else -1
        lead = gap + side * _long_side(gap, twice)
        if abs(lead) > abs(twice):
            t = -twice / lead
            sn = 1 / math.sqrt(1 + t * t)
            cs = t * sn
        else:
            t = -lead / twice
            cs = 1 / math.sqrt(1 + t * t)
            sn = t * cs
        trace = a + turned                          # with the rounding of zhetd2 (Z3)
        if (1 if trace >= 0 else -1) == side:
            cs, sn = -sn, cs
        first, second = sorted(map(_round, _pair_of_values(Fraction(a), Fraction(d), Fraction(e) ** 2)),
                               reverse=trace >= 0)                          # Z3h
        one, two = (cs, sn), (-sn, cs)
        falling = second < first
    if falling:                              # increasing, then turned round
        first, second, one, two = second, first, two, one
    return [second, first], [[complex(v[0]), v[1] * phase] for v in (two, one)]


def _working_unit(top, k):
    """What zheev multiplies a matrix by, if its largest modulus is 'top' in units of 2^k, together
    with those units; and whether that is a change of scale (Z3e)."""
    full = _from_parts(top, k)
    inside = min(max(full, 2.0 ** -485), 2.0 ** 485)
    return (_from_parts(1.0, k), False) if inside == full else (inside / top, True)


def _taken_for_zero(a, d, e, k):
    """Whether zsteqr takes e, beside the diagonal a, d, for 0 (Z3, Z3e); all in units of 2^k."""
    if abs(e) <= math.sqrt(abs(a)) * math.sqrt(abs(d)) * EPS / 2:
        return True
    unit = _working_unit(max(abs(a), abs(d), abs(e)), k)[0]
    a, d, e = abs(a) * unit, abs(d) * unit, abs(e) * unit
    row = max(a, d) + e
    if row < 2.0 ** -405:                                       # and the one of zsteqr
        a, d, e = (v / row * 2.0 ** -405 for v in (a, d, e))
    return e * e <= (EPS / 2) ** 2 * a * d + 2.0 ** -1022


def _exact_root(x, y):
    """The square root of x + iy in fractions, real part >= 0."""
    r = _root(x * x + y * y)
    if x >= 0:
        p = _root((r + x) / 2)
        return p, y / (2 * p) if p else p
    q = _root((r - x) / 2)
    return abs(y) / (2 * q), q if y >= 0 else -q


def _complex_2(entries, only):
    """Values and vectors of a complex matrix [a, b; c, d] that isn't Hermitian (Z4)."""
    top = max(max(abs(e.real), abs(e.imag)) for e in entries)
    k = 0 if MODEST[0] < top < MODEST[1] else math.frexp(top)[1]
    a, b, c, d = (_shifted(e, -k) for e in entries)                         # Z4a
    frobenius = _length(a, b, c, d)
    if b == 0 or c == 0:
        values, vectors = _complex_triangle(a, b, c, d, k)
        allowed = 8 * EPS
    else:
        values, vectors = _complex_full(a, b, c, d)
        gap = abs(values[0] - values[1])
        apart = abs(abs(values[0]) - abs(values[1]))
        if gap == 0:
            raise NotSupported(TWO_ALIKE)                                   # Z5
        rest = max(frobenius ** 2 - abs(values[0]) ** 2 - abs(values[1]) ** 2, 0.0)
        worst = math.hypot(1.0, math.sqrt(rest) / gap) * 16 * EPS * frobenius
        if apart <= 2 * worst:                                              # Z5a
            raise NotSupported(TWO_ALIKE)
        allowed = 2 * worst / gap + 8 * EPS                                 # Z4b
    if abs(values[1]) > abs(values[0]):
        values, vectors = values[::-1], vectors[::-1]
    if k:
        values = [_shifted(e, k) for e in values]
        if not all(map(cmath.isfinite, values)):
            raise NotSupported("eigen() where a value leaves the range of the numbers")
    return values, None if only else [e for v in vectors for e in _real_leader(v, allowed)]


MODEST = 2.0 ** -400, 2.0 ** 400        # between them no square leaves the range (Z4f)
TWO_ALIKE = "eigen() of a complex matrix with two values of equal modulus"


def _shifted(z, k):
    """z times 2^k; an infinite part where the product is too large."""
    return complex(*(_from_parts(e, k) for e in (z.real, z.imag)))


def _length(*z):
    return math.hypot(*(part for e in z for part in (e.real, e.imag)))


def _complex_triangle(a, b, c, d, k):
    """Values and vectors (Z4, Z4a), for a matrix that was multiplied by 2^-k."""
    lower = c != 0
    if lower:
        a, b, d = d, c, a
    size = max(map(abs, (a, b, d)))
    whole = _from_parts(size, k)
    edge = min(max(whole, 2.0 ** -459), 2.0 ** 459) if size else whole
    least = LEAST if edge == whole and not k else LEAST * (size / edge)     # in the units used here
    gap, least = a - d, max(EPS * _taxicab(d), least)
    if _taxicab(gap) < least:
        gap = complex(least)
    second = (-b, gap)
    vectors = [(1 + 0j, 0j), second]
    return [a, d], [v[::-1] for v in vectors] if lower else vectors


def _complex_full(a, b, c, d):
    """Values from exact fractions, and a multiple of each vector (Z4)."""
    def times(p, q):
        return p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]

    a, b, c, d = ((Fraction(e.real), Fraction(e.imag)) for e in (a, b, c, d))
    mean = (a[0] + d[0]) / 2, (a[1] + d[1]) / 2
    half = (a[0] - d[0]) / 2, (a[1] - d[1]) / 2
    square, product = times(half, half), times(b, c)
    root = _exact_root(square[0] + product[0], square[1] + product[1])
    values, vectors = [], []
    for sign in (1, -1):
        v = mean[0] + sign * root[0], mean[1] + sign * root[1]
        by_row = b, (v[0] - a[0], v[1] - a[1])
        by_next = (v[0] - d[0], v[1] - d[1]), c
        best = max(by_row, by_next, key=lambda w: sum(e * e for part in w for e in part))
        most = max(abs(e) for part in best for e in part)
        values.append(complex(_round(v[0]), _round(v[1])))
        vectors.append(tuple(complex(_round(p / most), _round(q / most)) for p, q in best))
    return values, vectors


def _real_leader(v, allowed):
    """The vector with length 1 and its larger element real and positive (Z4, Z4a, Z4b)."""
    k = -math.frexp(max(_taxicab(e) for e in v))[1]
    v = [_shifted(e, k) for e in v]
    size = _length(*v)
    v = [e / size for e in v]
    p, q = map(abs, v)
    if abs(p - q) <= allowed:
        raise NotSupported("the vectors of eigen() for a complex matrix where both elements are "
                           "equally long, so that rounding decides which one is made real")
    lead = 0 if p > q else 1
    turn = v[lead].conjugate() / abs(v[lead])
    return [complex(abs(e)) if i == lead else e * turn for i, e in enumerate(v)]
