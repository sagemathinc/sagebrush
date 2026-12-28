"""Matrices for Rill: matrix(), t(), is.matrix(), %*%, crossprod(), tcrossprod(), kronecker(), %x%,
rowSums() and kin, lower.tri(), upper.tri(), row(), col(), slice.index().

Written from the help pages, CASES.md and observed results. The numbers in brackets are rows of BASIS.md."""
import fractions
import math

from ...adapt import (NULL, Name, NotSupported, RError, RList, RVector, as_matrix, attr, exact_sum, force,
                      int_, is_df, is_factor, is_function, listed, matmul, repeated, reserve, standing_function, to_strings, whole_na)

Fraction = fractions.Fraction

INT_MAX = 2 ** 31 - 1
YES, NO = {"T", "TRUE", "true", "True"}, {"F", "FALSE", "false", "False"}
NUMERIC = ("logical", "integer", "double", "complex")

# Class vectors whose behaviour was observed [A6], where R would call a generic that Rill can't ask: as.matrix() for the
# triangles, length() for slice.index(), as.vector() of a list for matrix().
KNOWN_CLASSES = {
    ("ordered", "factor"), ("AsIs", "factor"), ("AsIs", "Date"), ("POSIXct", "POSIXt"),
    ("package_version", "numeric_version"), ("R_system_version", "package_version", "numeric_version"),
    ("summaryDefault", "table"), ("xtabs", "table"), ("poly", "matrix"), ("matrix", "array"), ("mts", "ts", "matrix", "array"),
    *((c,) for c in (
        "factor", "Date", "difftime", "numeric_version", "roman", "person", "noquote", "AsIs", "table", "ftable", "by",
        "hexmode", "octmode", "object_size", "proc_time", "ts", "dist", "rle", "logLik", "density", "htest", "acf",
        "simple.list", "loadings", "matrix", "integer", "numeric", "character", "logical", "list"))}


# ---------------------------------------------------------------- arguments and shapes

def _need(args, name, call):
    for k, v in args:
        if k == name:
            return listed(force(v))
    raise RError('argument "%s" is missing, with no default' % name, call)            # [A1]


def _given(args, name, default=None):
    return next((listed(force(v)) for k, v in args if k == name), default)


def _or_null(v, name):
    held = attr(v, name)
    return NULL if held is None else held


def _is_nan(v):
    return v is not None and not isinstance(v, str) and v != v


def _first_yes(v, name, call):
    """byrow, na.rm: the first value decides [A2]."""
    bad = RError("invalid '%s' argument" % name, call)
    if not isinstance(v, RVector) or not v.data or v.data[0] is None or _is_nan(v.data[0]):
        raise bad
    x = v.data[0]
    if isinstance(x, str):
        if x in YES or x in NO:
            return x in YES
        raise bad
    return x != 0


def _one_yes(v, call, text_allowed=True):
    """diag, as.factor, make.dimnames: exactly one value [A3]."""
    n = 0 if v is NULL else len(v.data) if isinstance(v, (RVector, RList)) else None
    if n == 0:
        raise RError("argument is of length zero", call)
    if n is not None and n > 1:
        raise RError("the condition has length > 1", call)
    x = v.data[0] if isinstance(v, RVector) else NULL
    if is_factor(v):
        x = NULL if x is None or not text_allowed else True
    if x is None and v.type != "character":
        raise RError("missing value where TRUE/FALSE needed", call)
    if isinstance(x, str) and x in YES | NO and text_allowed:
        return x in YES
    if x is NULL or x is None or isinstance(x, str) or _is_nan(x):
        raise RError("argument is not interpretable as logical", call)
    return x != 0


def _class_of(v, what):
    """The class vector as a tuple, () without one; one that was never observed is refused [A6]."""
    c = _or_null(v, "class")
    words = tuple(c.data) if isinstance(c, RVector) else ()
    if words and words not in KNOWN_CLASSES:
        raise NotSupported("%s of class %s" % (what, "/".join(map(str, words))))
    return words


def _sound(v):
    """v itself; a factor must have a label for every code [A7]."""
    if is_factor(v):
        levels = attr(v, "levels")
        count = len(levels.data) if isinstance(levels, RVector) and levels.type == "character" else -1
        if v.type != "integer" or any(c is not None and not 1 <= c <= count for c in v.data) or count < 0:
            raise NotSupported("a factor whose codes don't fit its levels")
    return v


def _text(v):
    return to_strings(_sound(v))


def _row_names(frame):
    """The row names of a data frame as text [A4]; a frame that contradicts itself is refused [A5]."""
    given = attr(frame, "row.names")
    text = _text(given) if isinstance(given, RVector) else [None]
    heights = [(_shape(c) or [len(c.data)])[0] for c in frame.data if isinstance(c, (RVector, RList))]
    if None in text or any(h != len(text) for h in heights):
        raise NotSupported("a data frame whose row names don't fit its columns")
    return text


def _column_names(frame):
    names = attr(frame, "names")
    if not isinstance(names, RVector) or len(names.data) != len(frame.data):
        raise NotSupported("a data frame without names for its columns")               # [G5]
    return to_strings(names)


def _shape(v):
    """The extents as a list, or None [A4]."""
    if is_df(v):
        return [len(_row_names(v)), len(v.data)]
    if isinstance(v, (RVector, RList)):
        d = attr(v, "dim")
        if d is not None and d is not NULL:
            return [int(e) for e in d.data]
    return None


def _labels(v, rank):
    """(vectors or None per dimension, their list names or None), or None without dimnames."""
    dn = attr(v, "dimnames")
    if dn is None or dn is NULL:
        return None
    names = attr(dn, "names")
    vectors = [None if e is NULL else e for e in dn.data] + [None] * (rank - len(dn.data))
    return vectors, None if names is None or names is NULL else list(names.data)


def _dimnames(vectors, names):
    attrs = None if names is None else {"names": RVector("character", list(names))}
    return RList([NULL if e is None else e for e in vectors], attrs)


def _attrs(shape, labels=None):
    a = {"dim": int_(shape)}
    if labels is not None:
        a["dimnames"] = _dimnames(*labels)
    return a


def _like(v, data, attrs=None):
    return RList(data, attrs or None) if isinstance(v, RList) else RVector(v.type, data, attrs or None)


def _turned(data, rows):
    """The transposed grid: every row slice becomes a column [C1]."""
    out = []
    for i in range(rows):
        out += data[i::rows]
    return out


# ---------------------------------------------------------------- matrix(), t(), is.matrix()

def _extent(sess, v, name, call):
    """nrow or ncol [B3]."""
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or is_factor(v):
        raise RError("non-numeric matrix extent", call)
    x = v.data[0] if v.data else None
    if x is None or x != x or abs(x) > INT_MAX:
        raise RError("invalid '%s' value (too large or NA)" % name, call)
    x = int(x)
    if x < 0:
        raise RError("invalid '%s' value (< 0)" % name, call)
    return x


def _misfit(n, rows, cols):
    """The text of the warning when n values don't fill the matrix evenly, or None [B7]."""
    def uneven(extent):
        return n % extent != 0 and extent % n != 0
    if n < 2:
        return None
    if rows * cols == 0:
        return "non-empty data for zero-extent matrix"
    if rows * cols % n == 0:
        return None
    for extent, what in ((rows, "rows"), (cols, "columns")):
        if uneven(extent):
            return "data length [%d] is not a sub-multiple or multiple of the number of %s [%d]" % (n, what, extent)
    return "data length differs from size of matrix: [%d != %d x %d]" % (n, rows, cols)


def _label_vector(e, call):
    """One element of a dimnames argument as text, or None [B8]."""
    if e is NULL:
        return None
    if isinstance(e, RList):
        if is_df(e) or not all(isinstance(x, RVector) and len(x.data) == 1 for x in e.data):
            raise NotSupported("dimnames made of lists with other than single values")
        text = [_text(x)[0] for x in e.data]
    elif isinstance(e, RVector):
        if e.type == "character":
            return RVector(e.type, list(e.data), e.attrs and dict(e.attrs)) if e.data else None
        text = _text(e if is_factor(e) else RVector(e.type, e.data))
    else:
        raise RError("dimnames have to be vectors", call)
    return RVector("character", text) if text else None


def _dimnames_argument(v, shape, call):
    if v is None or v is NULL or isinstance(v, (RVector, RList)) and not v.data:
        return None
    if not isinstance(v, RList):
        raise RError("'dimnames' must be a list", call)
    if len(v.data) > 2:
        raise RError("length of 'dimnames' [%d] must match that of 'dims' [2]" % len(v.data), call)
    vectors = [_label_vector(e, call) for e in v.data]
    for k, e in enumerate(vectors):
        if e is not None and len(e.data) != shape[k]:
            raise RError("length of 'dimnames' [%d] not equal to array extent" % (k + 1), call)
    names = attr(v, "names")
    names = None if names is None or names is NULL else [s or "" for s in names.data]
    if len(vectors) == 1:
        vectors, names = vectors + [None], names and names + [""]
    return vectors, names


def r_matrix(sess, call, args):
    data = _given(args, "data", RVector("logical", [None]))
    if not isinstance(data, (RVector, RList)):
        raise RError("'data' must be of a vector type", call)                          # [B1]
    if isinstance(data, RList) and not is_df(data):
        _class_of(data, "a list as data")
    values = _text(data) if is_factor(data) else data.data                            # [B2]
    kind = "list" if isinstance(data, RList) else "character" if is_factor(data) else data.type
    by_row = _first_yes(_given(args, "byrow", RVector("logical", [False])), "byrow", call)
    n = len(values)
    nrow, ncol = _given(args, "nrow"), _given(args, "ncol")
    rows = None if nrow is None else _extent(sess, nrow, "nrow", call)
    cols = None if ncol is None else _extent(sess, ncol, "ncol", call)
    if rows is None or cols is None:                                                  # [B4]
        known = rows if cols is None else cols
        if known is None:
            known, other = 1, n
        elif known == 0 and n:
            raise RError("data is too long", call)
        else:
            other = -(-n // known) if known else 0
        rows, cols = (other, known) if rows is None else (known, other)
    warning = _misfit(n, rows, cols)
    if warning:
        sess.warn(warning, call)
    labels = _dimnames_argument(_given(args, "dimnames"), (rows, cols), call)
    cells = rows * cols
    again = (cells + n + (cells // 8 + rows if by_row else 0), "list") if n and cells and (cells % n or by_row) else (0, "list")   # cut, turned
    with reserve(cells, "integer" if kind == "logical" else kind, again):              # [B9]
        if not n:
            grid = [NULL if kind == "list" else None] * cells                         # [B6]
        else:
            grid = values[:cells] if cells <= n else (values * -(-cells // n))[:cells] if cells % n else values * (cells // n)
            if by_row and cells:
                grid = _turned(grid, cols)                                            # [B5]
    attrs = _attrs([rows, cols], labels)
    return RList(grid, attrs) if kind == "list" else RVector(kind, grid, attrs)


def r_t(sess, call, args):
    x = _need(args, "x", call)
    shape = _shape(x)
    if is_df(x):
        x = as_matrix(sess, x)                                                        # [C5]
        shape = _shape(x)
    if not isinstance(x, (RVector, RList)) or shape is not None and len(shape) > 2:
        raise RError("argument is not a matrix", call)                                # [C6]
    if isinstance(x, RList) and "class" in (x.attrs or {}):                           # [C3a]
        raise NotSupported("t() of this kind of value")
    kept = {k: v for k, v in (x.attrs or {}).items() if k not in ("dim", "dimnames", "names")}
    if "tsp" in kept:                                                                 # [C4]
        if any(c not in ("ts", "mts", "matrix", "array") for c in getattr(kept.get("class"), "data", [])):
            raise NotSupported("t() of a time series with a further class")
        kept.pop("tsp"), kept.pop("class", None)
    labels = _labels(x, 2)
    kind, spare = "list" if isinstance(x, RList) else x.type, 0
    if kind in ("logical", "list") and shape is not None and len(shape) == 2:
        spare = len(x.data) // 8 + shape[1]             # (the list as it grows, a row; a number's own bytes cover them)
    with reserve(len(x.data), kind, (spare, "list")):
        if shape is not None and len(shape) == 2:
            data, turned = _turned(x.data, shape[0]), [shape[1], shape[0]]
            if labels:
                labels = labels[0][::-1], labels[1] and labels[1][::-1]
        else:                                                                         # [C2]
            data, turned = list(x.data), [1, len(x.data)]
            if labels:
                labels = [None, labels[0][0]], labels[1] and ["", labels[1][0]]
            elif _or_null(x, "names") is not NULL:
                labels = [None, x.attrs["names"]], None
    return _like(x, data, {**_attrs(turned, labels), **kept})                         # [C3]


def r_is_matrix(sess, call, args):
    x = _need(args, "x", call)
    d = None if is_df(x) else _shape(x)
    return RVector("logical", [d is not None and len(d) == 2])                    # [C7]


# ---------------------------------------------------------------- products

def _factor(v, call):
    if not isinstance(v, RVector) or v.type not in NUMERIC or is_factor(v):
        raise RError("requires numeric/complex matrix/vector arguments", call)         # [D2]
    return v


def _plan(op, x, y):
    """Extents ((r, n), (n, c)) of the two effective operands, or None if they don't fit [D4]-[D8].
    For a matrix the effective operand is the turned one where op turns it."""
    sx, sy = _shape(x), _shape(y)
    vx, vy = sx is None or len(sx) != 2, sy is None or len(sy) != 2
    nx, ny = len(x.data), len(y.data)
    if not vx:
        left = tuple(sx[::-1]) if op == "crossprod" else tuple(sx)
    if not vy:
        right = tuple(sy[::-1]) if op == "tcrossprod" else tuple(sy)
    if vx and vy:
        if op == "tcrossprod":
            return (nx, 1), (1, ny)
        return ((1, nx), (nx, 1)) if nx == ny else ((1, 1), (1, ny)) if nx == 1 else None
    if vx:
        if nx == right[0]:
            return (1, nx), right
        if right[0] == 0:
            return (0, 0), right                                                      # [D19]
        return ((nx, 1), right) if right[0] == 1 and op != "crossprod" else None
    if vy:
        as_column, as_row = (ny, 1), (1, ny)
        if op == "tcrossprod":
            if left[0] == 1:
                return (left, as_column) if left[1] == ny else None
            return (left, as_row) if left[1] == 1 else None
        if left[1] == 0 and ny:
            return left, (0, 0)                                                       # [D19]
        return (left, as_column) if left[1] == ny else (left, as_row) if left[1] == 1 else None
    return (left, right) if left[1] == right[0] else None


def _outer_labels(op, v, side, extent):
    """(vector or None, list name or None) of the result's rows (side 0) or columns (side 1) [D16]-[D18]."""
    shape = _shape(v)
    found = _labels(v, len(shape)) if shape else None
    if found is None:
        return None, None
    vectors, names = found
    if len(shape) == 2:
        k = 1 if (op == "crossprod" if side == 0 else op != "tcrossprod") else 0
        return vectors[k], names and names[k]
    if len(shape) == 1 and (op == "%*%" or op == "crossprod" and side == 1):
        if vectors[0] is not None and len(vectors[0].data) == extent:
            return vectors[0], names and names[0]
    return None, None


def _finite(v):
    return v is not None and (math.isfinite(v) if not isinstance(v, complex)
                              else math.isfinite(v.real) and math.isfinite(v.imag))


def _real_term(a, b):
    """a*b where a's NA or NaN goes before b's [D13]."""
    for v in (a, b):
        if v is None or v != v:
            return v
    return a * b


def _complex_term(a, b):
    """[D15]"""
    def kind(v):
        if v is None:
            return "NA"
        if math.isinf(v.real) or math.isinf(v.imag):
            return "Inf"
        return "NaN" if v != v else ""
    kinds = {kind(a), kind(b)} - {""}
    if not kinds:
        v = a * b
        if not _finite(v):
            raise NotSupported("complex products that pass the range of double numbers")   # [D21]
        return v
    if kinds == {"NA"}:
        return None
    if kinds == {"NaN"}:
        return complex(math.nan, math.nan)
    raise NotSupported("complex products that mix infinite, NaN and missing values")


def _specials(lines):
    return [[j for j, v in enumerate(line) if not _finite(v)] for line in lines]


def _either(p, q):
    """The places of two rising lists, each once and only as far as they are asked for."""
    a = b = 0
    while a < len(p) or b < len(q):
        j = min(p[a] if a < len(p) else INT_MAX, q[b] if b < len(q) else INT_MAX)
        a += a < len(p) and p[a] == j
        b += b < len(q) and q[b] == j
        yield j


def _settled(row, col):
    """What an entry of finite factors is when its products or partial sums may pass the range of doubles [D20]:
    None: the range is enough in any order; an infinity: it comes out in any order; NaN: it depends on the order."""
    terms = [a * b for a, b in zip(row, col)]
    if math.isfinite(sum(v for v in terms if v > 0)) and math.isfinite(sum(v for v in terms if v < 0)):
        return None
    terms = [Fraction(a) * Fraction(b) for a, b in zip(row, col)]
    up, down = [v for v in terms if v > 0], [-v for v in terms if v < 0]
    for most, least, end in ((up, down, math.inf), (down, up, -math.inf)):
        if most and sum(least) < 2 ** 1023 and (not least or max(most) > sum(least) + 2 ** 1024):
            return end
    return math.nan


def _engine(ldata, rdata, r, n, c, is_complex, wanted=lambda i, k: True):
    """The product of finite operands. Only the wanted entries are looked after when the range is too small."""
    def call(a, da, b, db):
        (rows, inner), cols = da, db[1]
        m = matmul([a[j * rows:(j + 1) * rows] for j in range(inner)], [b[k * inner:(k + 1) * inner] for k in range(cols)], True)
        out = [v + 0.0 for column in m for v in column]                               # [D11]
        if max(map(abs, a)) * max(map(abs, b)) * inner > 1e307:
            lines = [a[i::rows] for i in range(rows)]
            for k in range(cols):
                col = b[k * inner:(k + 1) * inner]
                for i, line in enumerate(lines):
                    entry = _settled(line, col) if wanted(i, k % c) else None
                    if entry is not None:
                        if is_complex or entry != entry:
                            raise NotSupported("a product whose terms pass the range of double numbers")   # [D20], [D21]
                        out[i + k * rows] = entry
        return out
    if not is_complex:
        return call(ldata, [r, n], rdata, [n, c])
    wide = [v.real for v in ldata] + [v.imag for v in ldata]                          # [D14]
    first, second = [], []
    for k in range(c):
        col = rdata[k * n:(k + 1) * n]
        re, im = [v.real for v in col], [v.imag for v in col]
        first += re + [-v for v in im]
        second += im + re
    m = call(wide, [r, 2 * n], first + second, [2 * n, 2 * c])
    return [complex(a, b) for a, b in zip(m[:r * c], m[r * c:])]


def _parts(values):
    """Real and imaginary parts, finite numbers only."""
    return [p for v in values for p in (v.real, v.imag)]


NEARLY_INF = 2 ** 1024 - 2 ** 1000      # below it no order of up to 2^28 rounded additions reaches Inf


def _cancels(row, col):
    """Whether finite complex terms could meet as Inf - Inf in the real or the imaginary part [D12]."""
    pairs = [(Fraction(a.real), Fraction(a.imag), Fraction(b.real), Fraction(b.imag))
             for a, b in zip(row, col) if _finite(a) and _finite(b)]
    for part in ([t for p, q, s, u in pairs for t in (p * s, -q * u)], [t for p, q, s, u in pairs for t in (p * u, q * s)]):
        if sum(t for t in part if t > 0) >= NEARLY_INF and sum(-t for t in part if t < 0) >= NEARLY_INF:
            return True
    return False


def _multiply(ldata, rdata, r, n, c, is_complex, right_first):
    """The product of an r by n and an n by c grid as one list [D9]."""
    zero = 0j if is_complex else 0.0
    if not (r and n and c):
        return [zero] * (r * c)
    cast = complex if is_complex else float
    ldata = [None if v is None else cast(v) for v in ldata]
    rdata = [None if v is None else cast(v) for v in rdata]
    term = _complex_term if is_complex else _real_term
    if all(map(_finite, ldata)) and all(map(_finite, rdata)):
        return _engine(ldata, rdata, r, n, c, is_complex)
    rows = [ldata[i::r] for i in range(r)]
    cols = [rdata[k * n:(k + 1) * n] for k in range(c)]
    in_rows, in_cols = _specials(rows), _specials(cols)
    clean_l = [v if _finite(v) else zero for v in ldata]
    clean_r = [v if _finite(v) else zero for v in rdata]
    out = _engine(clean_l, clean_r, r, n, c, is_complex, lambda i, k: not in_rows[i] and not in_cols[k])
    walk_all = not is_complex and max(map(abs, clean_l)) * max(map(abs, clean_r)) * n > 1e300    # [D12]
    may_cancel = is_complex and max(map(abs, _parts(clean_l))) * max(map(abs, _parts(clean_r))) * n > 1e300
    for k in range(c):
        for i in range(r):
            if not in_rows[i] and not in_cols[k]:
                continue
            row, col, total = rows[i], cols[k], zero
            if walk_all:
                places = range(n)
            elif not in_cols[k] or not in_rows[i]:
                places = in_cols[k] or in_rows[i]
            else:
                places = _either(in_rows[i], in_cols[k])
            for j in places:
                v = term(col[j], row[j]) if right_first else term(row[j], col[j])
                total = v if v is None or v != v else total + v
                if total is None or total != total:
                    break
            if total is None and may_cancel and _cancels(row, col):
                raise NotSupported("complex products where huge terms of both signs meet a missing value")   # [D12]
            out[i + k * r] = total
    return out


def _product(op):
    def product(sess, call, args):
        values = [v for _, v in args]                                                 # [D1]
        if len(values) < (2 if op == "%*%" else 1):
            raise RError("too few arguments for '%s'" % op, call)
        if len(values) > 2 and op != "%*%":                                           # (rare.py warns of `%*%`)
            sess.warn("'%s' takes two arguments, the others are not used" % op, call)
        x = values[0]
        y = values[1] if len(values) > 1 else NULL
        if y is NULL and op != "%*%":
            y = x
        x, y = _factor(x, call), _factor(y, call)
        plan = _plan(op, x, y)
        if plan is None:
            raise RError("non-conformable arguments", call if op == "%*%" else None)
        (r, n), (_, c) = plan
        is_complex = "complex" in (x.type, y.type)                                    # [D3]
        both = len(x.data) + len(y.data)
        kinds = ("complex", "double") if is_complex else ("double", "integer")
        with reserve(r * c, kinds[0], *((both, k) for k in kinds)):
            sx, sy = _shape(x), _shape(y)
            ldata = _turned(x.data, sx[0]) if op == "crossprod" and sx and len(sx) == 2 else x.data
            rdata = _turned(y.data, sy[0]) if op == "tcrossprod" and sy and len(sy) == 2 else y.data
            data = _multiply(ldata, rdata, r, n, c, is_complex, op == "crossprod")
        (rl, rn), (cl, cn) = _outer_labels(op, x, 0, r), _outer_labels(op, y, 1, c)
        labels = None
        if rl is not None or cl is not None:
            labels = [rl, cl], None if rn is None and cn is None else [rn or "", cn or ""]
        return RVector("complex" if is_complex else "double", data, _attrs([r, c], labels))
    return product


# ---------------------------------------------------------------- Kronecker products

def _grid_of(v, call):
    """(extents, label vectors or None) of a factor [E1], [E6]."""
    if v is NULL:
        raise RError("attempt to set an attribute on NULL", call)                      # [E7]
    if not isinstance(v, (RVector, RList)) or is_df(v):
        raise RError("a Kronecker product needs vectors or arrays", call)
    shape = _shape(v)
    if shape is None:
        names = attr(v, "names")
        return [len(v.data)], None if names is None or names is NULL else [names]
    found = _labels(v, len(shape))
    return shape, found and found[0]


def _own_names(v, rank):
    """The names that v still has as an operand of a product with that many extents, or None [E10]."""
    shape = _shape(v)
    names = _or_null(v, "names")
    if shape is None:
        found = names if rank == 1 else NULL
    elif len(shape) != rank:
        found = NULL
    else:
        labels = _labels(v, 1) if rank == 1 else None
        found = labels[0][0] if labels else names
    return None if found is NULL else found


def _stretched(sess, v, times, each, padded):
    """v as an operand of FUN, repeated by rep() [E3]; an empty one keeps what it has and gets the padded extents [E9]."""
    if not v.data:
        whole = _shape(v) is not None and len(_shape(v)) == len(padded)
        gone = () if whole else ("dimnames", "names")
        return _like(v, [], {**{k: a for k, a in (v.attrs or {}).items() if k not in gone}, "dim": int_(padded)})
    plain = {k: a for k, a in (_sound(v).attrs or {}).items() if k not in ("dim", "dimnames", "names")}
    out = listed(repeated(sess, _like(v, v.data, plain), times, each))
    names = _own_names(v, len(padded))
    if names is not None:
        out = _like(out, out.data, {**(out.attrs or {}), "names": repeated(sess, _like(names, names.data, None), times, each)})
    return out


def _kronecker(sess, call, x, y, fun, label, extra):
    (dx, lx), (dy, ly) = _grid_of(x, call), _grid_of(y, call)
    rank = max(len(dx), len(dy))
    dx, dy = dx + [1] * (rank - len(dx)), dy + [1] * (rank - len(dy))
    nx, ny = len(x.data), len(y.data)
    shape, cells = [a * b for a, b in zip(dx, dy)], nx * ny
    if fun is None:
        for v in (x, y):
            _factor(v, call)
        kind = "complex" if "complex" in (x.type, y.type) else "double"               # [E2]
    else:
        kind = "list"
    kinds = [kind] if fun is None else ["list" if isinstance(v, RList) else v.type for v in (x, y)]
    factors = (nx + ny if fun is None else 0, kind)                                   # (as doubles or complex numbers)
    with reserve(cells, kind, (cells, "integer"), (cells, "list"), factors, *((cells, k) for k in kinds)):
        # where[p] = position of X's term + nx * position of Y's term for cell p, built extent by extent
        where, sx, sy = [0] if cells else [], 1, nx
        for a, b in zip(dx, dy):
            if not cells:
                break
            steps = [i * sx + j * sy for i in range(a) for j in range(b)]
            where = [s + w for s in steps for w in where]
            sx, sy = sx * a, sy * b
        if fun is None:
            cast = complex if kind == "complex" else float
            xs = [None if v is None else cast(v) for v in x.data]
            ys = [None if v is None else cast(v) for v in y.data]
            term = _complex_term if kind == "complex" else _real_term
            products = [term(a, b) for b in ys for a in xs]
            zero = 0j if kind == "complex" else 0.0
            products = [None if v is None else v + zero for v in products]            # [E8]
            result = RVector(kind, [products[p] for p in where])
        else:
            got = listed(sess.apply(fun, [_stretched(sess, x, ny, 1, dx), _stretched(sess, y, 1, nx, dy), *extra]))
            if got is NULL:
                raise RError("attempt to set an attribute on NULL", call)              # [E4]
            if not isinstance(got, (RVector, RList)) or is_df(got):
                raise RError("FUN has to return a vector", call)
            if len(got.data) != cells:
                raise RError("dims [product %d] do not match the length of object [%d]" % (cells, len(got.data)), call)
            result = _like(got, [got.data[p] for p in where])
    labels = None
    if label and (lx or ly):                                                          # [E6]
        vectors = []
        for k, (a, b) in enumerate(zip(dx, dy)):
            p, q = ([""] * n if not l or k >= len(l) or l[k] is None else
                    ["NA" if s is None else s for s in to_strings(l[k])] for l, n in ((lx, a), (ly, b)))
            words = [s + ":" + u for s in p for u in q]
            vectors.append(RVector("character", words) if words else None)
        labels = vectors, None
    result.attrs = _attrs(shape, labels)
    return result


def _function_of(sess, f, call):
    """What FUN stands for: a function, or None for the built-in product [E5], [E11]."""
    if f is None or is_function(f):
        return f
    if isinstance(f, Name):
        return standing_function(sess, f.name, call)
    if not isinstance(f, (RVector, RList)) and f is not NULL:
        raise NotSupported("FUN that is neither a function nor its name")
    if not isinstance(f, RVector) or f.type != "character" or len(f.data) != 1 or f.data[0] is None:
        raise RError("FUN has to be a function or one name of a function", call)
    return None if f.data[0] == "*" else standing_function(sess, f.data[0], call)


def r_kronecker(sess, call, args):
    x, y = _need(args, "X", call), _need(args, "Y", call)
    fun = _function_of(sess, _given(args, "FUN"), call)
    label = _one_yes(_given(args, "make.dimnames", RVector("logical", [False])), call, text_allowed=False)
    extra = [(k, listed(force(v))) for k, v in args if k not in ("X", "Y", "FUN", "make.dimnames")]
    if fun is None:
        if extra:
            raise RError("the product \"*\" takes no further arguments", call)          # [E12]
        return r_x(sess, call, [("X", x), ("Y", y)], label)
    return _kronecker(sess, call, x, y, fun, label, extra)


@whole_na
def _by_product(sess, call, args):
    (_, x), (_, y), (_, label) = args
    return _kronecker(sess, call, x, y, None, label, [])


def r_x(sess, call, args, label=False):
    """The product itself, which takes a number with NA in one part for NA; FUN gets such a number as it is [E13]."""
    return _by_product(sess, call, [("X", _need(args, "X", call)), ("Y", _need(args, "Y", call)), ("label", label)])


# ---------------------------------------------------------------- sums and means over dimensions

def _exact(values):
    """The sum of finite numbers rounded once, never -0 [F4]. Beyond the range on the way: exact fractions."""
    try:
        s = float(exact_sum(values))
    except (OverflowError, ValueError):
        s = math.inf
    return s + 0.0 if math.isfinite(s) else _to_double(sum(map(Fraction, values)))


def _to_double(q):
    try:
        return float(q)
    except OverflowError:
        return math.inf if q > 0 else -math.inf


def _fold_real(values, mean):
    n = len(values)
    if not n:
        return math.nan if mean else 0.0                                              # [F7]
    odd = [v for v in values if v is None or v - v != 0]
    if odd:                                                                           # [F6]
        total = 0.0
        for v in odd:
            if v is None or v != v:
                return v
            total += v
            if total != total:
                break
        return total
    s = _exact(values)
    if not mean:
        return s
    if not math.isfinite(s):
        return _to_double(sum(map(Fraction, values)) / n)
    return _to_double((Fraction(s) + Fraction(_exact(values + [-s]))) / n)            # [F5]


def _fold_complex(values, mean):
    if None in values:                                                                # [F8]
        rest = [v for v in values if v is not None]
        for part in ([v.real for v in rest], [v.imag for v in rest]):
            if any(v != v for v in part) or math.inf in part and -math.inf in part:
                raise NotSupported("complex sums that mix NA with NaN or with infinities of both signs")
        return None
    return complex(_fold_real([v.real for v in values], mean), _fold_real([v.imag for v in values], mean))


def _dims_argument(v, rank, call):
    """How many leading dimensions form the rows [F2]."""
    bad = RError("invalid 'dims'", call)
    if is_factor(v) or isinstance(v, RVector) and v.type == "character" and v.data:
        raise NotSupported("dims given as text or as a factor")
    if not isinstance(v, RVector) or v.type == "complex" or len(v.data) != 1 or v.data[0] is None or _is_nan(v.data[0]):
        raise bad
    x = v.data[0]
    if not 1 <= x <= rank - 1:
        raise bad
    return int(x)


def _margin(over_rows, mean):
    def margin(sess, call, args):
        x = _need(args, "x", call)
        shape = _shape(x)
        if shape is None or len(shape) < 2:
            raise RError("'x' must be an array of at least two dimensions", call)      # [F1]
        d = _dims_argument(_given(args, "dims", int_([1])), len(shape), call)
        if is_df(x):
            x = as_matrix(sess, x)
            shape = _shape(x)
        if not isinstance(x, RVector) or x.type not in NUMERIC:
            raise RError("'x' must be numeric or complex", call)
        drop = _first_yes(_given(args, "na.rm", RVector("logical", [False])), "na.rm", call)
        p, q = math.prod(shape[:d]), math.prod(shape[d:])
        is_complex = x.type == "complex"
        fold = _fold_complex if is_complex else _fold_real
        data = x.data
        with reserve(p if over_rows else q, "complex" if is_complex else "double",
                     (q if over_rows else p, "double" if is_complex else "integer")):    # [F3], [F9]
            out = []
            for k in range(p if over_rows else q):
                part = data[k::p] if over_rows else data[k * p:(k + 1) * p]
                if drop:
                    part = [v for v in part if v is not None and v == v]
                out.append(fold(part, mean))
        kept = slice(0, d) if over_rows else slice(d, None)                           # [F10]
        labels, left = _labels(x, len(shape)), shape[kept]
        if labels:
            labels = labels[0][kept], labels[1] and labels[1][kept]
        if len(left) > 1:
            attrs = _attrs(left, labels)
        else:
            attrs = {"names": RVector("character", to_strings(labels[0][0]))} if labels and labels[0][0] is not None else {}
        return RVector("complex" if is_complex else "double", out, attrs or None)
    return margin


# ---------------------------------------------------------------- triangles and positions

def _tall(v):
    """The extents that a triangle gives to a value without two extents [G2]."""
    n = len(v.data)
    if _class_of(v, "a triangle") != ("dist",):
        return n, 1
    size = attr(v, "Size")
    size = size.data[0] if isinstance(size, RVector) and size.type in ("integer", "double") and size.data else None
    if not n or size is None or not size > 1 or size * (size - 1) != 2 * n:
        raise NotSupported("distances whose number doesn't fit their Size")
    return int(size), int(size)


def _triangle(lower):
    def triangle(sess, call, args):
        diag = _one_yes(_given(args, "diag", RVector("logical", [False])), call)   # [G7]
        x = _need(args, "x", call)
        if not isinstance(x, (RVector, RList)):
            raise RError("a triangle needs a matrix or a vector", call)                # [G3]
        shape = _shape(x)
        rows, cols = shape if shape is not None and len(shape) == 2 else _tall(x)   # [G2]
        out = []
        with reserve(rows * cols, "logical", (rows * cols // 8 + 2 * rows, "list")):   # (the list as it grows, a column)
            for j in range(cols):                                                     # [G1]
                above = min(rows, j + (diag != lower))        # cells of this column before the triangle's border
                out += [not lower] * above + [lower] * (rows - above)
        return RVector("logical", out, _attrs([rows, cols]))
    return triangle


def _position(k, word):
    def position(sess, call, args):
        as_factor = _one_yes(_given(args, "as.factor", RVector("logical", [False])), call)
        x = _need(args, "x", call)
        shape = _shape(x)
        if shape is None or len(shape) != 2:
            raise RError("a matrix-like object is required as argument to '%s'" % word, call)   # [G4]
        rows, cols = shape
        with reserve(rows * cols, "integer", *([(shape[k], "character")] * 3 if as_factor else [(shape[k], "integer"), (shape[k], "list")])):
            codes = list(range(1, shape[k] + 1))
            attrs = {}
            if as_factor:                                                             # [G5]
                if is_df(x):
                    text = _column_names(x) if k else _row_names(x)
                else:
                    found = _labels(x, 2)
                    text = [str(i) for i in codes] if not found or found[0][k] is None else to_strings(found[0][k])
                if rows * cols == 0 and len(text) > 1:                                # [G6]
                    raise RError("no cells for the %d labels of the factor" % len(text), call)
                number = {}
                codes = [number.setdefault(s, len(number) + 1) for s in text]
                attrs = {"levels": RVector("character", list(number)), "class": RVector("character", ["factor"])}
            out = [c for c in codes for _ in range(rows)] if k else codes * cols
        return RVector("integer", out, {**attrs, **_attrs(shape)})
    return position


def _margins_argument(v, x, rank, call):
    """The dimensions to slice by, counted from 0 [G9]."""
    bad = RError("incorrect value for 'MARGIN'", call)
    if v is NULL:
        raise bad
    if not isinstance(v, RVector) or v.type == "complex":
        raise RError("'MARGIN' has to hold numbers or names of dimensions", call)
    if is_factor(v) or v.type == "logical" and any(e is not None for e in v.data):
        raise NotSupported("MARGIN given as logical values or a factor")
    if v.type == "character":
        found = _labels(x, rank) if isinstance(x, (RVector, RList)) and _shape(x) and not is_df(x) else None
        if not found or not found[1]:
            raise RError("'x' must have named dimnames", call)
        if not v.data:
            raise bad
        if any(s is None or s not in found[1] for s in v.data):
            raise RError("not all elements of 'MARGIN' are names of dimensions", call)
        return [found[1].index(s) for s in v.data]
    if not v.data:
        raise bad
    if any(e is None or _is_nan(e) for e in v.data):
        raise RError("missing value where TRUE/FALSE needed", call)
    if any(not 1 <= e <= rank for e in v.data):
        raise bad
    return [int(e) - 1 for e in v.data]


def r_slice_index(sess, call, args):
    x, margin = _need(args, "x", call), _need(args, "MARGIN", call)
    shape = _shape(x)
    if shape is None:                                                                 # [G8], [G10]
        if not (x is NULL or is_function(x) or isinstance(x, (RVector, RList))):
            raise NotSupported("slice.index() of an environment or an expression")
        if isinstance(x, (RVector, RList)):
            _class_of(x, "slice.index()")
        shape = [0 if x is NULL else 1 if is_function(x) else len(x.data)]
    weights, step = [0] * len(shape), 1
    for m in _margins_argument(margin, x, len(shape), call):
        weights[m] += step
        step *= shape[m]
    if sum(w * max(d - 1, 0) for w, d in zip(weights, shape)) >= INT_MAX:
        raise NotSupported("slice numbers beyond the whole numbers")                  # [G11]
    cells = math.prod(shape)
    with reserve(cells, "integer", (2 * cells, "list")):
        out = [1] if cells else []
        for w, d in zip(weights, shape):
            if cells:
                out = [v + w * i for i in range(d) for v in out]
    return RVector("integer", out, _attrs(shape))
