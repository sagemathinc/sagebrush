"""Exact linear algebra over ZZ and QQ (sagebrush.linalg): the Rust engine
engine/arith, clean-room and MIT/Apache-licensed, multimodular and p-adic
with every answer certified.

Matrices are lists of rows; entries are ints or rationals (Fraction or
anything Fraction accepts).  Rational answers come back as Fractions,
integral ones as ints.

    from sagebrush import linalg
    linalg.det([[1, 2], [3, 4]])                    # -2
    linalg.rref([[1, 2, 3], [2, 4, 7]])             # ([[1, 2, 0], [0, 0, 1]], [0, 2])
    linalg.solve([[2, 1], [1, 3]], [[1], [2]])      # [[Fraction(1, 5)], [Fraction(3, 5)]]
    linalg.charpoly([[0, 1], [-1, 0]])              # [1, 0, 1]  (x^2 + 1)
    linalg.kernel([[1, 2, 3], [4, 5, 6]])           # [[1, -2, 1]]
"""

from fractions import Fraction as _F
from math import lcm as _lcm

from ._engine import call


def _num(x):
    return x if isinstance(x, int) else _F(x)


def _out(n, d=1):
    """n/d as an int when integral, else a Fraction."""
    n, d = int(n), int(d)
    if n % d == 0:
        return n // d
    return _F(n, d)


def _enc(rows):
    """Integer rows in the engine's compact wire format "a,b;c,d"."""
    return ";".join(",".join(map(str, r)) for r in rows)


def _dec(s):
    return [list(map(int, r.split(","))) if r else [] for r in s.split(";")] if s else []


# how _num_den reads each entry type, decided once per type: Fraction's
# metaclass is ABCMeta, so isinstance against it on a subclass (Sage mode's
# Rational) takes the slow abstract-class path for every entry
_KIND = {}


def _kind(t):
    k = _KIND.get(t)
    if k is None:
        k = _KIND[t] = 0 if issubclass(t, int) else 1 if issubclass(t, _F) else 2
    return k


def _num_den(x):
    """(numerator, denominator) of an int, a Fraction (or a subclass such as
    Sage mode's Rational: its slots, without the properties' overhead), or
    anything else with numerator and denominator, else of Fraction(x)."""
    k = _KIND.get(type(x))
    if k is None:
        k = _kind(type(x))
    if k == 1:
        return x._numerator, x._denominator
    if k == 0:
        return int(x), 1
    if hasattr(x, "denominator"):
        return int(x.numerator), int(x.denominator)
    f = _F(x)
    return f._numerator, f._denominator


def _scaled_rows(m):
    """(integer rows "a,b;c,d", row multipliers): row i of m times d[i] is
    integral.  Rows with fractions are cleared one row at a time: one lcm
    per row, and the wire text built in the same pass."""
    if all(isinstance(x, int) for r in m for x in r):
        return _enc(m), [1] * len(m)
    out, ds = [], []
    for r in m:
        nd = [_num_den(x) for x in r]
        d = _lcm(*[q for _, q in nd]) if nd else 1
        if d == 1:
            out.append(",".join([str(p) for p, _ in nd]))
        else:
            out.append(",".join([str(p * (d // q)) for p, q in nd]))
        ds.append(d)
    return ";".join(out), ds


def _check(m):
    m = [list(r) for r in m]
    if m and any(len(r) != len(m[0]) for r in m):
        raise ValueError("matrix rows of different lengths")
    return m


def det(m):
    """The determinant of a square matrix."""
    m = _check(m)
    if any(len(r) != len(m) for r in m):
        raise ValueError("self must be a square matrix")
    if not m:
        return 1
    rows, ds = _scaled_rows(m)
    d = 1
    for x in ds:
        d *= x
    return _out(call("mat_det", m=rows), d)


def rank(m):
    m = _check(m)
    if not m or not m[0]:
        return 0
    return call("mat_rank", m=_scaled_rows(m)[0])


def rref(m):
    """(R, pivots): the reduced row echelon form over QQ (all rows,
    zero rows last) and the pivot columns."""
    m = _check(m)
    if not m or not m[0]:
        return [list(r) for r in m], []
    ncols = len(m[0])
    r = call("mat_rref", m=_scaled_rows(m)[0], wire="csv")
    den = int(r["den"])
    out = [[_out(x, den) for x in row] for row in _dec(r["rows"])]
    out += [[0] * ncols for _ in range(len(m) - len(out))]
    return out, list(r["pivots"])


def solve(a, b):
    """X with a X = b, for a square nonsingular (b a matrix: list of rows);
    raises ZeroDivisionError if a is singular."""
    a, b = _check(a), _check(b)
    if any(len(r) != len(a) for r in a):
        # a rectangular a was silently cut down to a square one (audit F5)
        raise ValueError("a must be a square matrix")
    if len(a) != len(b):
        raise ValueError("number of rows of a and b differ")
    # scale row i of [a | b] by one integer
    n = len(a)
    if n == 0:
        return []
    rows = _dec(_scaled_rows([list(ra) + list(rb) for ra, rb in zip(a, b)])[0])
    r = call("mat_solve", a=_enc(row[:n] for row in rows), b=_enc(row[n:] for row in rows), wire="csv")
    if r is None:
        raise ZeroDivisionError("input matrix must be nonsingular")
    den = int(r["den"])
    return [[_out(x, den) for x in row] for row in _dec(r["rows"])]


def inverse(m):
    """The inverse of a square matrix; ZeroDivisionError if singular."""
    m = _check(m)
    if any(len(r) != len(m) for r in m):
        raise ArithmeticError("self must be a square matrix")
    if not m:
        return []
    rows, ds = _scaled_rows(m)
    r = call("mat_inverse", m=rows, wire="csv")
    if r is None:
        raise ZeroDivisionError("input matrix must be nonsingular")
    den = int(r["den"])
    # m = D^-1 M with D = diag(ds): m^-1 = M^-1 D
    return [[_out(x * ds[j], den) for j, x in enumerate(row)] for row in _dec(r["rows"])]


def charpoly(m):
    """The coefficients of det(x I - m), constant term first."""
    m = _check(m)
    n = len(m)
    if any(len(r) != n for r in m):
        raise ValueError("matrix must be square")
    if n == 0:
        return [1]
    d = 1
    for r in m:
        for x in r:
            x = _num(x)
            if not isinstance(x, int):
                d = _lcm(d, x.denominator)
    rows = _enc([int(_num(x) * d) for x in r] for r in m)
    c = list(map(int, call("mat_charpoly", m=rows, wire="csv").split(",")))
    # charpoly(M / d)(x) = d^-n charpoly(M)(d x): c_k / d^(n - k)
    return [_out(c[k], d ** (n - k)) for k in range(n + 1)]


def kernel(m):
    """A basis of the right kernel {x : m x = 0} over QQ, as integer
    vectors (one per non-pivot column)."""
    m = _check(m)
    if not m or not m[0]:
        n = len(m[0]) if m else 0
        return [[int(i == j) for j in range(n)] for i in range(n)]
    return _dec(call("mat_kernel", m=_scaled_rows(m)[0], wire="csv"))


def _smith_form(m):
    """(D, U, V, route): integer rows with U m V = D, the Smith form with
    its transforms, by the engine (route: "cyclic", "trailing" or
    "hermite", singular or rectangular input); m has at least one row and
    one column."""
    r = call("mat_smith_form", m=_enc(m), wire="csv")
    return _dec(r["d"]), _dec(r["u"]), _dec(r["v"]), r["route"]


def matmul(a, b):
    """The product of integer matrices."""
    a, b = _check(a), _check(b)
    return _dec(call("mat_mul", a=_enc(a), b=_enc(b), wire="csv"))


def matmul_qq(a, b, limit=None):
    """The product of rational matrices (rows of ints and Fractions), by the
    engine's integer product: row i of a times d[i] and column j of b times
    e[j] are integral, so entry (i, j) is the integer product's over
    d[i] e[j].  With `limit`, None where the product's text would need more
    than `limit` bytes (the caller then multiplies as before).

    EXAMPLES::

        sage: from sagebrush.linalg import matmul_qq  # sagebrush only
        sage: matrix(QQ, matmul_qq([[QQ(1)/2, 1], [0, QQ(2)/3]], [[2, QQ(1)/3], [3, 0]]))
        [  4 1/6]
        [  2   0]
    """
    a, b = _check(a), _check(b)
    n, m = len(a), len(b[0]) if b else 0
    if not n or not m or not b:
        return [[0] * m for _ in range(n)]
    ta, ds = _scaled_rows(a)
    tb, es = _scaled_rows([list(c) for c in zip(*b)])
    if limit is not None:
        # (entry (i, j) of the integer product has at most as many digits as
        # the longest entry of a's scaled row i plus the longest of b's scaled
        # column j, plus k's: summed over the entries, its text, the parsed
        # integers and the quotients, three times over)
        ra = [max(map(len, r.split(","))) for r in ta.split(";")]
        cb = [max(map(len, r.split(","))) for r in tb.split(";")]
        if 3 * (m * sum(ra) + n * sum(cb) + n * m * (len(str(len(b))) + 2)) > limit:
            return None
    cols = [list(map(int, r.split(","))) for r in tb.split(";")]
    tb = ";".join(",".join(str(c[k]) for c in cols) for k in range(len(b)))
    c = _dec(call("mat_mul", a=ta, b=tb, wire="csv"))
    out = []
    for i, r in enumerate(c):
        d = ds[i]
        row = []
        for j, x in enumerate(r):
            q = d * es[j]
            row.append(x if q == 1 else x // q if x % q == 0 else _F(x, q))
        out.append(row)
    return out
