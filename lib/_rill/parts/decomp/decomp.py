"""qr() and its helpers, is.qr(), solve.qr(), svd(), chol(), backsolve(), norm(), rcond(), kappa() for Rill, and what
eigen() of the part linear asks for above size 2.  Numbers are worked out in core.py; row numbers refer to
rill-tests/basis/decomp/BASIS.md."""
import functools
import math
import re

from ...adapt import (NULL, NotSupported, RError, RList, RVector, attr, chr_, dbl, force, has_class, int_, is_df,
                      is_factor, lgl, listed, reserve, to_strings,
                      whole)
from . import core

NAN = math.nan
NUMBER = re.compile(r"\s*[-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|"
                    r"0[xX][0-9a-fA-F]+)\s*\Z", re.A)
WORDS = {"inf": math.inf, "+inf": math.inf, "-inf": -math.inf, "infinity": math.inf,
         "-infinity": -math.inf, "nan": NAN}


# ---------------------------------------------------------------- making it known

# R name -> function; joined.py has the signatures
FUNCTIONS = {}


def known(name):
    def deco(f):
        @functools.wraps(f)
        def guarded(sess, call, args):
            return within(name, call, f, Ask(sess, call, args))
        FUNCTIONS[name] = guarded
        return f
    return deco


def within(name, call, work, *given):
    """work(*given), its failures as errors of this call."""
    try:
        return work(*given)
    except core.NoConvergence:
        raise RError("the iteration in %s() did not converge" % name, call)
    except (OverflowError, ZeroDivisionError):
        raise RError("numbers in %s() left the range of double precision" % name, call)


class Ask:
    """The arguments of one call, each evaluated when it is first read, and errors that carry the call."""

    def __init__(self, sess, call, args):
        self.sess, self.call = sess, call
        self.given, self.held = {}, []
        for k, v in args:
            if k is not None:
                self.given.setdefault(k, v)

    def __contains__(self, k):
        return k in self.given

    def __getitem__(self, k):
        if k not in self.given:
            self.fail("argument '%s' is missing" % k)
        v = force(self.given[k])
        if isinstance(v, RVector) and not isinstance(v.data, list):
            with reserve(len(v.data), v.type):
                v = listed(v)
        self.given[k] = v = whole(listed(v))
        return v

    def read(self, *names):
        """Evaluates these arguments now, those that are there."""
        for k in names:
            if k in self.given:
                self[k]

    def fail(self, text):
        raise RError(text, self.call)

    def warn(self, text):
        self.sess.warn(text, self.call)

    def tell(self):
        """The warnings matrix_of() held back."""
        for text in self.held:
            self.warn(text)
        self.held = []

    # -- scalars (row 63)
    def flag(self, k, default):
        if k not in self.given:
            return default
        v = self[k]
        if not isinstance(v, RVector) or is_factor(v):
            self.fail("'%s' must be TRUE or FALSE" % k)
        if len(v.data) != 1:
            self.fail("'%s' must be one value, not %d" % (k, len(v.data)))
        x = v.data[0]
        if isinstance(x, str):
            x = {"TRUE": True, "true": True, "T": True, "True": True, "FALSE": False,
                 "false": False, "F": False, "False": False}.get(x)
        if x is None or x != x:
            self.fail("'%s' must be TRUE or FALSE, not missing" % k)
        return bool(x)

    def number(self, k, default, single=False):
        """First value as a float; text is read as a number."""
        if k not in self.given:
            return default
        v = self[k]
        if not isinstance(v, RVector) or is_factor(v) or not v.data or \
                single and len(v.data) > 1:
            self.fail("'%s' must be a number" % k)
        x = v.data[0]
        if isinstance(x, str):
            x = read_number(x)
        if isinstance(x, complex):
            self.fail("'%s' must be a real number" % k)
        if x is None or x != x:
            self.fail("'%s' must be a number, not missing" % k)
        return float(x)

    def word(self, k):
        """One character string, or None if left out."""
        if k not in self.given:
            return None
        v = self[k]
        if not isinstance(v, RVector) or v.type != "character" or not v.data:
            self.fail("give '%s' as text in quotes" % k)
        return v

    def no_linpack(self):
        """LINPACK was withdrawn: no value may be given."""
        if "LINPACK" in self.given:
            self.fail("LINPACK can no longer be chosen")


def read_number(s):
    if s is None:
        return None
    if NUMBER.match(s):
        t = s.strip()
        try:
            return float(int(t, 16)) if "x" in t.lower() else float(t)
        except (OverflowError, ValueError):
            return math.inf
    return WORDS.get(s.strip().lower())


# ---------------------------------------------------------------- matrices

class Matrix:
    """Columns of floats (NaN for a missing value) with names."""

    def __init__(self, m, n, cols, rows=None, names=None, heads=None, plain=False,
                 holes=()):
        self.m, self.n, self.cols = m, n, cols
        self.rows, self.names, self.heads = rows, names, heads
        self.plain = plain                      # it was a vector
        self.holes = list(holes)                # for each column: does it hold NA?
        self.missing = any(self.holes)
        self.frame = False
        self.attrs = None                       # all attributes of a vector (row 120)
        self.more, self.double = {}, False      # a matrix's beside dim and dimnames; it was one of doubles (row 143)

    def finite(self):
        return all(map(math.isfinite, (x for c in self.cols for x in c)))


def text_list(v):
    return to_strings(v) if isinstance(v, RVector) else None


def split_columns(data, m, n):
    with reserve(n * (m + 8), "double"):        # row 91: empty columns cost too
        pass
    return [data[j * m:(j + 1) * m] for j in range(n)]


def matrix_of(ask, v, k, text=True, lists=True, complex_real=False, tell=True):
    """The matrix an argument stands for (rows 7, 62).  tell: with its warnings, else they wait for ask.tell()."""
    a = _matrix_of(ask, v, k, text, lists, complex_real)
    if tell:
        ask.tell()
    return a


def _matrix_of(ask, v, k, text, lists, complex_real):
    if v is NULL:
        ask.fail("'%s' is NULL, a matrix is needed" % k)
    if is_df(v):
        return frame_matrix(ask, v, k, text)
    if isinstance(v, RList):
        if not lists or not all(isinstance(e, RVector) and len(e.data) == 1 and
                                e.type != "character" and not is_factor(e)
                                for e in v.data):
            ask.fail("'%s' is a list, a numeric matrix is needed" % k)
        data = [e.data[0] for e in v.data]
        kind = "complex" if any(isinstance(x, complex) for x in data) else "double"
        v = RVector(kind, data, {a: v.attrs[a] for a in ("dim", "dimnames", "names")
                                 if attr(v, a) is not None} or None)
    if not isinstance(v, RVector):
        ask.fail("'%s' is not a matrix" % k)
    data = v.data
    kind = v.type
    if is_factor(v):
        data, kind = to_strings(v), "character"
    if kind == "character":
        if not text:
            ask.fail("'%s' must be numeric, not text" % k)
        fresh = [read_number(s) for s in data]
        if any(x is None and s is not None and s != "NA" for x, s in zip(fresh, data)):
            ask.held.append("text in '%s' that is no number became NA" % k)
        data = fresh
    if kind == "complex":
        if not complex_real:
            raise NotSupported("complex matrices in this function")
        if any(x is not None and x.imag != 0 for x in data):
            ask.held.append("imaginary parts of '%s' are left out" % k)
        data = [None if x is None else x.real for x in data]
    lost = [x is None for x in data]
    data = [NAN if x is None else float(x) for x in data]
    dim = attr(v, "dim")
    if isinstance(dim, RVector) and len(dim.data) == 2:
        m, n = map(int, dim.data)
        rows = names = heads = None
        dn = attr(v, "dimnames")
        if isinstance(dn, RList) and len(dn.data) == 2:
            rows, names = map(text_list, dn.data)
            h = attr(dn, "names")
            heads = h if isinstance(h, RVector) else None
        a = Matrix(m, n, split_columns(data, m, n), rows, names, heads, False,
                   [any(lost[j * m:(j + 1) * m]) for j in range(n)])
        a.more = {} if is_factor(v) else {k: x for k, x in v.attrs.items() if k not in ("dim", "dimnames")}
        a.double = v.type == "double"
        return a
    return Matrix(len(data), 1, [data], text_list(attr(v, "names")), None, None,
                  True, [any(lost)])


def frame_matrix(ask, v, k, text):
    cols, holes = [], []
    m = None
    for c in v.data:
        if not isinstance(c, RVector) or attr(c, "dim") is not None:
            raise NotSupported("a data frame with a column that is no plain vector")
        if (c.type == "character" or is_factor(c)) and not text:
            ask.fail("'%s' has a column that is not numeric" % k)
        one = _matrix_of(ask, RVector(c.type, c.data, {a: c.attrs[a] for a in ("class", "levels")
                                                       if attr(c, a) is not None} or None), k, text, True, False)
        holes += one.holes
        cols += one.cols
        m = one.m
    rows = attr(v, "row.names")
    if m is None:
        m = len(rows.data) if isinstance(rows, RVector) else 0
    rows = rows.data if isinstance(rows, RVector) and rows.type == "character" else None
    return Matrix(m, len(cols), cols, rows, text_list(attr(v, "names")), None, False,
                  holes)


def r_values(data, missing):
    """Floats to R's numbers: NaN is NA where missing values went in (row 64)."""
    if missing:
        return [None if x != x else x for x in data]
    return data


def r_matrix(cols, m, rows=None, names=None, heads=None, missing=False):
    attrs = {"dim": int_([m, len(cols)])}
    if rows is not None or names is not None:
        attrs["dimnames"] = RList([NULL if t is None else chr_(t) for t in (rows, names)],
                                  None if heads is None else {"names": heads})
    return RVector("double", r_values([x for c in cols for x in c], missing), attrs)


def named_list(**parts):
    names = [k for k, v in parts.items() if v is not None]
    return RList([parts[k] for k in names], {"names": chr_(names)})


# ---------------------------------------------------------------- qr()

def need_finite(ask, a, k):
    if not a.finite():
        ask.fail("'%s' holds NA, NaN or infinite values" % k)


def of_fit(ask, k):
    """An argument; for a fitted linear model the decomposition it keeps (row 121)."""
    v = ask[k]
    if isinstance(v, RList) and has_class(v, "lm"):
        v = ask.given[k] = dict(zip(text_list(attr(v, "names")) or [], v.data)).get("qr", NULL)
        if v is NULL:
            ask.fail("the fit holds no QR decomposition")
    return v


@known("qr")
def r_qr(ask):
    if isinstance(ask["x"], RList) and has_class(ask["x"], "lm"):
        return of_fit(ask, "x")
    if isinstance(ask["x"], RList) and has_class(ask["x"], "qr"):
        ask.fail("'x' is a QR decomposition already")
    lapack = ask.flag("LAPACK", False)
    tol = 1e-7 if lapack else tolerance(ask)
    a = matrix_of(ask, ask["x"], "x")
    return make_qr(ask, a, tol, lapack)


def tolerance(ask):
    tol = ask.number("tol", 1e-7, True)
    if math.isinf(tol):
        ask.fail("'tol' must be a finite number")
    return tol


def make_qr(ask, a, tol, lapack=False):
    """The object of class "qr" (rows 1-7)."""
    m, p = a.m, a.n
    if lapack and not a.finite():
        raise NotSupported("qr(LAPACK = TRUE) with NA, NaN or infinite values")
    need_finite(ask, a, "x")
    if lapack and m == 0:
        ask.fail("LAPACK = TRUE needs at least one row")
    with reserve(2 * m * p, "double"):
        f = core.factor(a.cols, m, None if lapack else tol)
        store, aux = f.cols, []
        for j in range(min(m, p) if lapack else p):
            h = f.refl[j] if j < len(f.refl) else None
            if h is None:
                aux.append(0.0 if lapack else f.rest[j])
            else:
                aux.append(h.v[0])
                t = h.v[0] if lapack else 1.0
                store[j][j + 1:] = [x / t for x in h.v[1:]]
        names = None if a.names is None else [a.names[j] for j in f.order]
        out = named_list(qr=r_matrix(store, m, a.rows, names, a.heads),
                         rank=int_([f.rank]), qraux=dbl(aux),
                         pivot=int_([j + 1 for j in f.order]))
    if not (lapack and a.double):               # row 143
        out.data[0].attrs.update(a.more)
    if lapack:
        out.attrs["useLAPACK"] = lgl([True])
    out.attrs["class"] = chr_(["qr"])
    return out


class Compact:
    """What an object of class "qr" says, checked."""

    def __init__(self, ask, k="qr"):
        v = ask[k]
        self.ask = ask
        if not (isinstance(v, RList) and has_class(v, "qr")):
            ask.fail("'%s' is not a QR decomposition" % k)
        names = text_list(attr(v, "names")) or []
        parts = dict(zip(names, v.data))
        store = parts.get("qr")
        if not (isinstance(store, RVector) and attr(store, "dim") is not None):
            ask.fail("the QR decomposition has no matrix 'qr'")
        a = matrix_of(ask, store, "qr", text=False)
        self.m, self.p, self.store = a.m, a.n, a.cols
        self.rows, self.names, self.heads, self.more = a.rows, a.names, a.heads, a.more
        use = attr(v, "useLAPACK")
        self.lapack = isinstance(use, RVector) and use.data == [True]
        self.rank = int(self.whole(parts, "rank", 1, 0, min(self.m, self.p))[0])
        few = min(self.m, self.p) if self.lapack else self.p
        aux = self.whole(parts, "qraux", few, None, None)
        pivot = self.whole(parts, "pivot", self.p, 1, self.p)
        self.order = [int(j) - 1 for j in pivot]
        if sorted(self.order) != list(range(self.p)):
            ask.fail("'pivot' of the QR decomposition is no permutation")
        if not a.finite():
            ask.fail("the QR decomposition holds NA, NaN or infinite values")
        whole = []                              # row 151: of dependent columns too
        for j in range(few if self.lapack else max(0, min(self.p, self.m - 1))):
            t = aux[j]
            if t == 0.0:
                whole.append(None)
                continue
            below = self.store[j][j + 1:]
            whole.append(core.Reflector(j, [t] + ([t * x for x in below]
                                                  if self.lapack else below)))
        self.whole_q, self.refl = whole, whole[:self.rank]

    def whole(self, parts, k, count, low, high):
        v = parts.get(k)
        good = isinstance(v, RVector) and v.type in ("integer", "double") and \
            len(v.data) >= count
        if good:
            data = v.data[:count]
            good = all(x is not None and math.isfinite(x) and
                       (low is None or low <= x <= high) for x in data)
        if not good:
            self.ask.fail("'%s' of the QR decomposition is not usable" % k)
        return [float(x) for x in data]

    def original_names(self):
        if self.names is None:
            return None
        out = [None] * self.p
        for i, j in enumerate(self.order):
            out[j] = self.names[i]
        return out

    def side(self, k="y"):
        """The right-hand side as a matrix with as many rows; a data frame gives
        its columns without their names (row 94)."""
        v = self.ask[k]
        a = matrix_of(self.ask, v, k, complex_real=True, tell=False)
        if a.m != self.m:
            self.ask.fail("'qr' and 'y' must have the same number of rows")
        self.ask.tell()
        if is_df(v):
            a.plain, a.rows, a.names, a.frame = a.n == 1, None, None, True
        elif isinstance(v, RVector) and not is_factor(v):
            a.attrs = v.attrs or {}
        return a


def blank(v):
    """v with zeros for its values: extents and names are all that count (row 134)."""
    if is_df(v):
        return RList([blank(c) for c in v.data], v.attrs)
    if not isinstance(v, (RVector, RList)):
        return v
    return RVector("double", [0.0] * len(v.data),
                   {k: x for k, x in (v.attrs or {}).items() if k not in ("class", "levels")} or None)


def spoiled(c, hole):
    """LAPACK = TRUE: what the whole result of column c of y is because of values that
    aren't finite, in a list of one; [] if there are none (row 137)."""
    if all(map(math.isfinite, c)):
        return []
    if hole:
        return [None]
    if any(x != x for x in c):
        return [NAN]
    raise NotSupported("infinite values in the right-hand side after qr(LAPACK = TRUE)")


def coefficients(q, y):
    """Columns of coefficients in the order of the original columns (row 10)."""
    k = q.rank
    if not q.lapack and any(i > j for i, j in zip(q.order, q.order[1:k])):
        raise NotSupported("a qr object whose 'pivot' isn't in an order that qr() makes")
    for j in range(k):
        if q.store[j][j] == 0.0:
            q.ask.fail("the matrix is singular: diagonal value %d of R is 0" % (j + 1))
    out = []
    for c, hole in zip(y.cols, y.holes):
        if q.lapack and (all_same := spoiled(c, hole)):
            b = all_same * k
        elif all(map(math.isfinite, c)):
            b = core.upper_solve(q.store, core.forth(q.refl, c[:]), k)
        else:
            b = core.upper_solve(q.store, core.forth_plain(q.refl, c[:]), k)
        full = [None] * q.p
        for i in range(k):
            full[q.order[i]] = None if hole and b[i] != b[i] else b[i]
        out.append(full)
    return out


def coefficient_value(q, y, cols):
    names = q.original_names()
    if y.plain:
        return RVector("double", cols[0], None if names is None else {"names": chr_(names)})
    if y.frame and q.p == 1:                    # row 94
        return dbl([c[0] for c in cols])
    attrs = r_matrix([[]] * len(cols), q.p, names, y.names).attrs
    return RVector("double", [x for c in cols for x in c], attrs)


@known("qr.coef")
def r_qr_coef(ask):
    q = Compact(ask)
    if q.rank == 0:
        ask.given["y"] = blank(ask["y"])
    y = q.side()
    with reserve((q.p + q.m) * y.n, "double"):
        return coefficient_value(q, y, coefficients(q, y))


def like_side(y, cols):
    """A result with the extents and the attributes of y (row 120)."""
    if y.attrs is not None and not (y.lapack and y.plain):
        return RVector("double", [x for c in cols for x in c], dict(y.attrs) or None)
    if y.plain and not y.lapack:
        return RVector("double", cols[0], None if y.rows is None else {"names": chr_(y.rows)})
    return r_matrix(cols, y.m, y.rows, y.names, y.heads)


def right_side(ask, q):
    """y for the functions whose result looks like y."""
    if is_df(ask["y"]):
        ask.fail("'y' must be a vector or a matrix, not a data frame")
    if is_factor(ask["y"]) and not q.lapack:
        ask.fail("'y' must be a vector or a matrix, not a factor")
    y = q.side()
    y.lapack = q.lapack                         # row 12
    return y


def plain_qr(ask):
    q = Compact(ask)
    if q.lapack:
        raise NotSupported("qr.fitted() and qr.resid() for LAPACK = TRUE")
    return q


@known("qr.fitted")
def r_qr_fitted(ask):
    q = plain_qr(ask)
    k = q.rank
    if "k" in ask:
        k = ask.number("k", 0, True)
        if k < 0:                               # row 88
            ask.fail("'k' must be a number of columns from 0 on")
        k = math.trunc(min(k, 1e9))
        if k > q.rank:
            ask.fail("'k' is larger than the rank %d" % q.rank)
    y = right_side(ask, q)
    need_finite(ask, y, "y")                    # row 119: also when no column is used
    if k == 0:                                  # row 11
        return like_side(y, y.cols)
    return like_side(y, [core.back(q.refl, core.forth(q.refl, c[:])[:k] + [0.0] * (y.m - k))
                         for c in y.cols])


@known("qr.resid")
def r_qr_resid(ask):
    q = plain_qr(ask)
    k = q.rank
    v = ask["y"]
    if k == 0 and (v is NULL or isinstance(v, (RVector, RList))):
        return v                                # rows 118, 133
    y = right_side(ask, q)
    need_finite(ask, y, "y")
    return like_side(y, [core.back(q.refl, [0.0] * k + core.forth(q.refl, c[:])[k:])
                         for c in y.cols])


def turned_side(ask, move):
    """Q y or Q'y."""
    q = Compact(ask)
    y = right_side(ask, q)
    if not q.lapack:
        need_finite(ask, y, "y")
    out = []
    for c, hole in zip(y.cols, y.holes):
        out.append(spoiled(c, hole) * y.m or move(q.whole_q, c[:]))    # row 137
    return like_side(y, out)


@known("qr.qy")
def r_qr_qy(ask):
    return turned_side(ask, core.back)


@known("qr.qty")
def r_qr_qty(ask):
    return turned_side(ask, core.forth)


@known("qr.Q")
def r_qr_q(ask):
    q = Compact(ask)
    n = q.m if ask.flag("complete", False) else min(q.m, q.p)
    scale = [1.0] * n
    if "Dvec" in ask:
        d = ask["Dvec"]                         # row 75
        if is_df(d) or isinstance(d, RVector) and d.type == "character":
            ask.fail("'Dvec' must be a vector of numbers")
        d = matrix_of(ask, d, "Dvec", lists=False)
        scale = [x for c in d.cols for x in c]
        if not d.plain and len(scale) > n:
            ask.fail("'Dvec' is a matrix with more than %d values" % n)
        scale = scale[:n]
        if len(scale) < n or not all(map(math.isfinite, scale)):
            ask.fail("'Dvec' must hold %d numbers" % n)
    with reserve(q.m * (n + q.p), "double"):
        cols = core.unit(q.m, n)
        for j, s in enumerate(scale):
            cols[j][j] = s
        return r_matrix([core.back(q.whole_q, c) for c in cols], q.m)


@known("qr.R")
def r_qr_r(ask):
    q = Compact(ask)
    whole = ask.flag("complete", False)
    if "complete" in ask and ask["complete"].type == "character":
        ask.fail("'complete' must be TRUE or FALSE, not text")
    if q.m == 0 and not whole:
        ask.fail("the QR decomposition has no rows")
    m = q.m if whole else max(1, min(q.m, q.p))    # row 66
    cols = [[c[i] if i <= j else 0.0 for i in range(m)] for j, c in enumerate(q.store)]
    out = r_matrix(cols, m, None if q.rows is None or not m else q.rows[:m], q.names, q.heads)
    out.attrs.update(q.more if whole else {})   # row 143
    return out


@known("qr.X")
def r_qr_x(ask):
    q = Compact(ask)
    n = q.m if "ncol" not in ask and ask.flag("complete", False) else min(q.m, q.p)
    if "ncol" in ask:
        v = ask.number("ncol", 0, True)
        if v < 0 or v > 2 ** 31:
            ask.fail("'ncol' must be a number of columns")
        n = int(v)
    moved = q.order != list(range(q.p))
    if moved and n < q.p:
        ask.fail("columns were exchanged: 'ncol' must be at least %d" % q.p)
    with reserve((q.m + 8) * n + q.m * q.p, "double"):      # row 91
        cols = []
        for j in range(n):
            if j < q.p:
                c = [x if i <= j else 0.0 for i, x in enumerate(q.store[j])]
            else:
                c = [0.0] * q.m
                if j < q.m:
                    c[j] = 1.0
            cols.append(core.back(q.whole_q, c))
        names = q.original_names()
        if moved:
            place = cols[:]
            for i, j in enumerate(q.order):
                place[j] = cols[i]
            cols = place
        if n > q.p:
            return r_matrix(cols, q.m)
        out = r_matrix(cols, q.m, q.rows, None if names is None else names[:n] or None, q.heads)
        out.attrs.update(q.more if n == q.p else {})    # row 143
        return out


@known("is.qr")
def r_is_qr(ask):                               # row 93
    return lgl([isinstance(ask["x"], RList) and has_class(ask["x"], "qr")])


@known("as.qr")
def r_as_qr(ask):
    ask["x"]
    ask.fail("nothing can be turned into a QR decomposition; call qr()")


@known("qr.solve")
def r_qr_solve(ask):
    a = of_fit(ask, "a")
    if not (isinstance(a, RList) and has_class(a, "qr")):
        ask.given["a"] = make_qr(ask, matrix_of(ask, a, "a"), tolerance(ask))
    return solution(ask)


@known("solve.qr")
def r_solve_qr(ask):
    return solution(ask)                        # Compact refuses what is no "qr"


def solution(ask):
    q = Compact(ask, "a")
    if "b" not in ask and q.m != q.p:
        ask.fail("only square matrices can be inverted")
    if q.rank < min(q.m, q.p):
        ask.fail("singular matrix 'a' in 'solve'")
    if "b" in ask:
        y = q.side("b")
    else:
        y = Matrix(q.m, q.m, core.unit(q.m), holes=[False] * q.m)
    with reserve((2 * q.p + q.m) * y.n, "double"):
        cols = [q.lapack and spoiled(c, hole) * q.p or          # row 138, else row 14
                [0.0 if x is None or x != x else x for x in b]
                for c, hole, b in zip(y.cols, y.holes, coefficients(q, y))]
        return coefficient_value(q, y, cols)


# ---------------------------------------------------------------- svd()

def count_of(ask, k, most):
    if k not in ask:
        return most[0]
    v = ask[k]
    if not isinstance(v, RVector) or v.type not in ("integer", "double", "logical") or \
            is_factor(v) or len(v.data) != 1:
        ask.fail("'%s' must be one number" % k)
    x = v.data[0]
    if x is None or x != x or x < 0:
        ask.fail("'%s' must be a number from 0 on" % k)
    return most[1] if x >= most[1] else int(x)


def singular(ask):
    ask.no_linpack()
    a = matrix_of(ask, ask["x"], "x", text=False, lists=False)
    need_finite(ask, a, "x")
    if a.m == 0 or a.n == 0:
        ask.fail("'x' has no rows or no columns")
    ask.read("nu", "nv")
    q = min(a.m, a.n)
    nu, nv = count_of(ask, "nu", (q, a.m)), count_of(ask, "nv", (q, a.n))
    with reserve(3 * a.m * a.n + 5 * q * q + a.m * nu + a.n * nv, "double"):
        d, u, v = core.svd(a.cols, a.m, nu, nv)
    return a, d, u, v


@known("svd")
def r_svd(ask):
    a, d, u, v = singular(ask)
    return named_list(d=dbl(d), u=r_matrix(u, a.m) if u else None,
                      v=r_matrix(v, a.n) if v else None)


@known("La.svd")
def r_la_svd(ask):
    if is_df(ask["x"]):
        ask.fail("'x' must be a matrix, not a data frame")
    a, d, u, v = singular(ask)
    return named_list(d=dbl(d), u=r_matrix(u, a.m) if u else None,
                      vt=r_matrix(core.turned(v, a.n), len(v)) if v else None)


def svd_values(matrix):
    """For other parts: d, U and V of a numeric matrix without missing values, by columns; min(rows, columns) of each."""
    m, n = map(int, matrix.attrs["dim"].data)
    q = min(m, n)
    if q == 0 or not all(x is not None and math.isfinite(x) for x in matrix.data):
        raise NotSupported("singular values of such a matrix")
    cols = split_columns([float(x) for x in matrix.data], m, n)
    with reserve(3 * m * n + 5 * q * q + (m + n) * q, "double"):
        return within("svd", None, core.svd, cols, m, q, q)


# ---------------------------------------------------------------- eigen() above size 2

def eigen_pairs(call, data, n, symmetric, only):
    """eigen() above size 2, for the part linear, which reads the arguments: data are the finite numbers, real or
    complex, of an n by n matrix by columns.  (kind, values, kind of the vectors, all vectors one after the other or
    None)."""
    return within("eigen", call, pairs_of, data, n, symmetric, only)


def pairs_of(data, n, symmetric, only):
    cols = split_columns(data, n, n)
    if isinstance(data[0], complex):            # rows 96, 97
        if not symmetric:
            raise NotSupported("eigen() of a complex matrix that isn't Hermitian")
        with reserve(10 * n * n, "double"):
            values, vectors = core.hermitian_eigen(cols, not only)
            return "double", values, "complex", None if only else [x for c in vectors for x in c]
    with reserve(5 * n * n, "double"):
        if symmetric:
            values, vectors = core.sym_eigen(cols, not only)
            return "double", values, "double", None if only else [x for c in vectors for x in c]
        pairs, vectors = core.real_eigen(cols, not only)
        if any(im for _, im in pairs):
            return "complex", [complex(*t) for t in pairs], "complex", \
                None if only else [complex(x, y) for p in vectors for x, y in zip(*p)]
        return "double", [re for re, _ in pairs], "double", None if only else [x for p in vectors for x in p[0]]


# ---------------------------------------------------------------- chol()

@known("chol")
def r_chol(ask):
    ask.no_linpack()
    ask.read("x", "pivot", "tol")
    a = matrix_of(ask, ask["x"], "x", lists=False)
    if a.m != a.n:
        ask.fail("'x' is not a square matrix")
    if a.n == 0:
        ask.fail("'x' has no rows")
    pivot = 0
    if "pivot" in ask:                          # row 39
        v = ask["pivot"]
        x = v.data[0] if isinstance(v, RVector) and v.data and not is_factor(v) else None
        x = read_number(x) if isinstance(x, str) else x
        if x is None or x != x or not -1 < (x.real if isinstance(x, complex) else x) < 2:
            ask.fail("'pivot' must be TRUE or FALSE")
        if isinstance(x, complex):              # row 146
            if x.imag:
                ask.warn("imaginary parts discarded in coercion")
            x = x.real
        pivot = int(x)
    n = a.n
    with reserve(2 * n * n, "double"):
        if not pivot:
            r = core.cholesky(a.cols)
            if isinstance(r, int):
                ask.fail("the matrix is not positive definite: "
                         "it fails at order %d" % r)
            out = r_matrix(r, n, a.rows, a.names, a.heads, missing=a.missing)
            out.attrs.update(a.more)            # row 143
            return out
        if "tol" in ask:
            v = ask["tol"]
            if v is NULL or (isinstance(v, RVector) and v.data and
                             (v.data[0] is None or v.data[0] != v.data[0])):
                raise NotSupported("chol(pivot = TRUE) without a number as 'tol'")
        if not all(math.isfinite(x) for j, c in enumerate(a.cols) for x in c[:j + 1]):
            ask.fail("'x' holds NA, NaN or infinite values; pivot = TRUE needs numbers")
        r, order, rank = core.cholesky_pivot(a.cols, ask.number("tol", -1.0))
        if rank < n:
            ask.warn("the matrix is not positive definite, or its rank is below %d" % n)
        out = r_matrix(r, n, a.rows, None if a.names is None else
                       [a.names[j] for j in order], a.heads, missing=a.missing)
        out.attrs.update(a.more)
        out.attrs["pivot"] = int_([j + 1 for j in order])
        out.attrs["rank"] = int_([rank])
        return out


# ---------------------------------------------------------------- triangular systems

def triangular(ask, k, upper):
    ask.read(k, "x", "k", "upper.tri", "transpose")
    r = matrix_of(ask, ask[k], k, complex_real=True)
    b = matrix_of(ask, ask["x"], "x", complex_real=True)
    n = ask.number("k", float(r.n))
    if not 1 <= n < min(r.m, r.n, b.m) + 1:
        ask.fail("'k' must lie between 1 and the extents of '%s' and 'x'" % k)
    n = int(n)
    upper = ask.flag("upper.tri", upper)
    turn = ask.flag("transpose", False)
    for i in range(n):
        if r.cols[i][i] == 0.0:
            ask.fail("the matrix is singular: diagonal value %d is 0" % (i + 1))
    # lines[i]: the row of the system that belongs to unknown i
    lines = [c[:n] for c in r.cols[:n]] if turn else core.turned([c[:n] for c in r.cols[:n]], n)
    down = upper == turn
    out = []
    with reserve(n * (n + b.n), "double"):
        for c in b.cols:
            y = c[:n]
            for i in range(n) if down else range(n - 1, -1, -1):
                part = slice(0, i) if down else slice(i + 1, n)
                y[i] = (y[i] - core.dot_safe(lines[i][part], y[part])) / lines[i][i]
            out.append(y)
    out = [r_values(c, r.missing or hole) for c, hole in zip(out, b.holes)]     # row 135
    return dbl(out[0]) if b.plain else r_matrix(out, n)


@known("backsolve")
def r_backsolve(ask):
    return triangular(ask, "r", True)


@known("forwardsolve")
def r_forwardsolve(ask):
    return triangular(ask, "l", False)


# ---------------------------------------------------------------- norm()

def is_matrix(v):
    return isinstance(v, RVector) and isinstance(attr(v, "dim"), RVector) and \
        len(v.attrs["dim"].data) == 2


def norm_type(ask, v, k):
    t = v.data[0]
    if t is None or len(t) != 1 or t not in "MmOo1IiFfEe2":
        ask.fail("'%s' must be one of \"O\", \"I\", \"F\", \"M\", \"2\"" % k)
    return {"m": "M", "o": "O", "1": "O", "i": "I", "f": "F", "e": "F", "E": "F"}.get(t, t)


@known("norm")
def r_norm(ask):
    word = ask.word("type")
    x = ask["x"]
    kind = "O" if word is None else norm_type(ask, word, "type")
    if kind == "2" and x is NULL:
        return dbl([0.0])
    if kind == "2" and is_df(x):                # row 149
        return dbl([spectral(ask, numbers_of_frame(ask, x))])
    if not isinstance(x, RVector) or is_factor(x) or x.type == "character":
        ask.fail("'x' must be a numeric matrix")
    if kind != "2" and not is_matrix(x):
        ask.fail("'x' must be a matrix")
    if kind == "2":
        a = matrix_of(ask, x, "x")
        return dbl([spectral(ask, a)])
    m, n = map(int, x.attrs["dim"].data)
    return dbl([element_norm(split_columns(x.data, m, n), m, kind)])


def numbers_of_frame(ask, x):
    """A data frame as a matrix, for norm(): NaN counts as NA (row 149)."""
    if any(isinstance(c, RVector) and attr(c, "class") is not None and not is_factor(c) for c in x.data):
        raise NotSupported("norm() of a data frame with a column of a class")
    a = matrix_of(ask, x, "x", text=False)
    if a.n and not a.m:
        ask.fail("'x' has no rows")
    a.missing = True
    return a


def spectral(ask, a):
    if a.m == 0 or a.n == 0:
        return 0.0
    if any(x != x for c in a.cols for x in c):  # row 43
        return None if a.missing else NAN
    need_finite(ask, a, "x")
    with reserve(3 * a.m * a.n + 5 * min(a.m, a.n) ** 2, "double"):
        return core.svd(a.cols, a.m, 0, 0)[0][0]


def element_norm(cols, m, kind):
    """O, I, F or M of columns that may hold None and NaN (row 42): NA if one is NA, else NaN."""
    odd = [x for c in cols for x in c if x is None or x != x]
    if odd:
        return None if None in odd else NAN
    cols = [[abs(x) + 0.0 for x in c] for c in cols]
    if not cols or not m:
        return 0.0
    if kind == "F":
        return math.hypot(*(x for c in cols for x in c))
    if kind == "M":
        return max(map(max, cols))
    return max(map(careful_sum, cols if kind == "O" else zip(*cols)))


def careful_sum(xs):
    try:
        return math.fsum(xs)
    except OverflowError:
        return math.inf


# ---------------------------------------------------------------- condition numbers

def triangle_choice(ask):
    """None, or the triangle that is asked for."""
    if not ask.flag("triangular", False):
        return None
    ask.read("LINPACK")
    v = ask.word("uplo")
    if v is None:
        return "U"
    if len(v.data) != 1 or v.data[0] not in ("U", "L"):
        ask.fail("'uplo' has to name a triangle, \"U\" or \"L\"")
    return v.data[0]


def one_triangle(cols, which):
    return [[x if (i <= j if which == "U" else i >= j) else 0.0 for i, x in enumerate(c)]
            for j, c in enumerate(cols)]


def square_part(a):
    """The matrix itself, or R of the QR of its tall form (rows 46, 51)."""
    if a.m == a.n:
        return a.cols
    cols, m = (a.cols, a.m) if a.m > a.n else (core.turned(a.cols, a.m), a.n)
    return r_factor(cols, m)


def r_factor(cols, m):
    n = len(cols)
    f = core.factor(cols, m, 1e-7)
    return [[x if i <= j else 0.0 for i, x in enumerate(c[:n])]
            for j, c in enumerate(f.cols)]


@known("rcond")
def r_rcond(ask):
    which = "O"
    if "norm" in ask and ask["norm"] is not NULL:
        v = ask.word("norm")
        if len(v.data) != 1 or v.data[0] not in ("O", "I", "1"):
            ask.fail("'norm' must be \"O\", \"I\" or \"1\"")
        which = v.data[0]
    x = ask["x"]
    if not is_matrix(x):
        ask.fail("'x' must be a numeric matrix")
    a = matrix_of(ask, x, "x")
    return dbl([reciprocal(ask, a, which)])


def reciprocal(ask, a, which):
    tri = triangle_choice(ask) if a.m == a.n else None      # else R is the triangle
    if a.m == 0 or a.n == 0:
        return math.inf
    if tri:
        a.cols = one_triangle(a.cols, tri)
    need_finite(ask, a, "x")
    with reserve(4 * a.m * a.n, "double"):
        return core.reciprocal_condition(
            square_part(a), which == "I", tri if a.m == a.n else "U")


@known("kappa")
def r_kappa(ask):
    z = of_fit(ask, "z")
    decomposed = isinstance(z, RList) and has_class(z, "qr")
    ask.read(*(("exact", "norm") if decomposed else ("norm", "exact")))
    exact = ask.flag("exact", False)
    norm = None
    if "norm" in ask and ask["norm"] is not NULL:
        v = ask["norm"]
        if not isinstance(v, RVector) or len(v.data) != 1 or v.data[0] is None or \
                v.type == "complex":
            ask.fail("'norm' takes a single text")
        norm = v.data[0] if v.type == "character" else None if exact else \
            to_strings(v)[0]
        if norm is None:
            ask.fail("give 'norm' as text in quotes")
    if is_factor(z):
        ask.fail("'z' is a factor, not a numeric matrix")
    if decomposed:
        q = Compact(ask, "z")
        k = min(q.m, q.p)                       # row 108: all columns of R
        a = Matrix(k, q.p, [[x if i <= j else 0.0 for i, x in enumerate(c[:k])]
                            for j, c in enumerate(q.store)])
    else:
        a = matrix_of(ask, z, "z", tell=not exact)
    method = "qr"
    if not exact and not decomposed and "method" in ask and ask["method"] is not NULL:
        v = ask.word("method")
        t = v.data[0]
        if v.data != ["qr", "direct"]:
            hit = [w for w in ("qr", "direct") if t and w.startswith(t)]
            if len(v.data) != 1 or len(hit) != 1:
                ask.fail("'method' must be \"qr\" or \"direct\"")
            method = hit[0]
    if a.m == 0 or a.n == 0:
        return dbl([0.0])
    if exact or method != "direct":
        need_finite(ask, a, "z")
    with reserve(6 * a.m * a.n, "double"):
        if exact:
            return dbl([exact_condition(ask, a, norm)])
        if method == "direct":
            return dbl([direct_condition(ask, a, norm)])
        if decomposed:
            ask.read("LINPACK", "uplo")
        cols = a.cols if decomposed and a.m == a.n else r_factor(
            *((a.cols, a.m) if a.m >= a.n else (core.turned(a.cols, a.m), a.n)))
        return dbl([estimate(ask, cols, norm)])


def exact_condition(ask, a, norm):
    if norm is None or norm == "2":             # row 47
        d = core.svd(a.cols, a.m, 0, 0)[0]
        return d[0] / d[-1] if d[-1] else math.inf
    kind = norm_type(ask, RVector("character", [norm]), "norm")
    if "inv_z" in ask:
        v = ask["inv_z"]
        if not is_matrix(v) or v.type == "character":
            ask.fail("'inv_z' must be a numeric matrix")
        b = matrix_of(ask, v, "inv_z")
        need_finite(ask, b, "inv_z")
        inverse, m = b.cols, b.m
    else:
        if a.m != a.n:
            ask.fail("only a square matrix has an inverse; give 'inv_z'")
        if core.reciprocal_condition(a.cols) < core.EPS:    # row 54
            ask.fail("the matrix is singular, or nearly so")
        s = core.LuSolver(a.cols)
        inverse, m = [s.solve(c) for c in core.unit(a.n)], a.n
    return element_norm(a.cols, a.m, kind) * element_norm(inverse, m, kind)


def direct_condition(ask, a, norm):
    tri = triangle_choice(ask) if a.m == a.n else None
    if tri:                                     # row 152: the other triangle isn't read
        a.cols = one_triangle(a.cols, tri)
    need_finite(ask, a, "z")
    if tri is None and a.m == a.n:
        if norm not in (None, "1", "O", "I"):
            ask.fail("'norm' must be \"O\", \"1\" or \"I\" for this method")
        r = core.reciprocal_condition(a.cols, norm == "I")
        return 1.0 / r if r else math.inf
    return estimate(ask, one_triangle(square_part(a), tri or "U"), norm, tri or "U")


def estimate(ask, t, norm, which="U"):
    """Estimates from a triangle, `which` = "U" or "L" (rows 45, 49, 65, 104, 105)."""
    if norm not in (None, "1", "O", "I"):
        ask.warn("without exact = TRUE the 1-norm is used, not \"%s\"" % norm)
    if not ask.flag("LINPACK", True):
        k = core.reciprocal_condition(t, norm == "I", which)
        return 1.0 / k if k else math.inf
    if norm == "I":                             # row 105: the turned triangle
        t, which = core.turned(t, len(t)), "L" if which == "U" else "U"
    if which == "L":                            # its mirror image is an upper triangle
        t = [c[::-1] for c in t[::-1]]
    return core.triangle_condition(t, len(t))
