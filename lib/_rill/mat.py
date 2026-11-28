"""Matrices (design/rill.md §4): matrix, t, %*%, crossprod, tcrossprod, cbind, rbind and their printing.

A matrix is an atomic vector with a "dim" attribute of two extents, its elements in column order, and an
optional "dimnames" attribute, a list of the row names and the column names (each a character vector or
NULL).  What each builtin returns, warns and refuses is R 4.5.3's (rill-tests/mat/).

The products run on engine/nd's GEMM through the runtime's native _numpy.matmul: no numpy package is imported.
R's NA is decided here, never by the kernel (a NaN's payload may not survive it): a cell of a product is NA when
its row of the left operand or its column of the right one holds an NA, as R's own product gives (NA times 0 is
NA).  Every result's size is reserved before it is built (§8.5).
"""

from . import fmt, mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector, Sym

RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def dims(v):
    """(rows, columns) of a matrix, or None."""
    d = v.attrs.get("dim") if isinstance(v, RVector) and v.attrs else None
    if d is None or len(d.data) != 2:
        return None
    return d.data[0], d.data[1]


def dimnames(v):
    """(row names, column names) of a matrix, each an RVector or None."""
    dn = v.attrs.get("dimnames") if v.attrs else None
    if dn is None:
        return None, None
    r, c = dn.data
    return (None if r is NULL else r), (None if c is NULL else c)


def _make(type, data, nr, nc, rn=None, cn=None):
    attrs = {"dim": RVector("integer", [nr, nc])}
    if rn is not None or cn is not None:
        attrs["dimnames"] = RList([NULL if rn is None else rn, NULL if cn is None else cn])
    return RVector(type, data, attrs)


def _atomic(v, what):
    if not isinstance(v, RVector):
        raise NotSupported("%s of this kind of value" % what)
    if v.attrs and not set(v.attrs) <= {"names", "dim", "dimnames"}:
        raise NotSupported("%s of a value with attributes other than names, dim and dimnames" % what)


# ---------------------------------------------------------------- matrix()

def _extent(v, which, call):
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise RError("non-numeric matrix extent", call)
    if len(v.data) != 1:
        raise NotSupported("matrix(%s =) other than one number" % which)
    x = v.data[0]
    if x is None or x != x or x > 2147483647:
        raise RError("invalid '%s' value (too large or NA)" % which, call)
    if x < 0:
        raise RError("invalid '%s' value (< 0)" % which, call)
    return int(x)


def _dimnames_arg(v, nr, nc, call):
    if v is NULL:
        return None, None
    if not isinstance(v, RList):
        raise RError("'dimnames' must be a list", call)
    if v.attrs:
        raise NotSupported("matrix(dimnames =) with names")
    if len(v.data) > 2:
        raise RError("length of 'dimnames' [%d] must match that of 'dims' [2]" % len(v.data), call)
    out = []
    for k, (part, n) in enumerate(zip(list(v.data) + [NULL] * (2 - len(v.data)), (nr, nc))):
        if part is NULL or (isinstance(part, RVector) and not part.data):
            out.append(None)
            continue
        if not isinstance(part, RVector) or part.type != "character":
            raise NotSupported("dimnames other than character vectors")
        if len(part.data) != n:
            raise RError("length of 'dimnames' [%d] not equal to array extent" % (k + 1), call)
        out.append(RVector("character", part.data))
    return out[0], out[1]


def matrix(sess, call, args):
    """matrix(data, nrow, ncol, byrow, dimnames): data recycled in column order (row order with byrow)."""
    a = dict(args)
    data = a.get("data", RVector("logical", [None]))
    _atomic(data, "matrix()")
    vals = data.data
    n = len(vals)
    has_r, has_c = "nrow" in a, "ncol" in a
    nr = _extent(a["nrow"], "nrow", call) if has_r else 1
    nc = _extent(a["ncol"], "ncol", call) if has_c else 1
    byrow = a.get("byrow")
    if byrow is not None:
        if not isinstance(byrow, RVector) or byrow.type != "logical" or len(byrow.data) != 1 or byrow.data[0] is None:
            raise NotSupported("matrix(byrow =) other than TRUE or FALSE")
        byrow = byrow.data[0]
    if not has_r and not has_c:
        nr = n
    elif not has_c:
        nc = -(-n // nr) if nr else 0
    elif not has_r:
        nr = -(-n // nc) if nc else 0
    size = nr * nc
    # (R's warnings, in R's order: the rows' extent, then the columns', then the whole size)
    if n > 1 and size % n:
        if (n > nr and (n // nr) * nr != n) or (n < nr and (nr // n) * n != nr):
            sess.warn("data length [%d] is not a sub-multiple or multiple of the number of rows [%d]" % (n, nr), call)
        elif (n > nc and (n // nc) * nc != n) or (n < nc and (nc // n) * n != nc):
            sess.warn("data length [%d] is not a sub-multiple or multiple of the number of columns [%d]" % (n, nc), call)
        else:
            sess.warn("data length differs from size of matrix: [%d != %d x %d]" % (n, nr, nc), call)
    elif n > 0 and size == 0:
        sess.warn("non-empty data for zero-extent matrix", call)
    rn, cn = _dimnames_arg(a.get("dimnames", NULL), nr, nc, call)
    with mem.reserve(size, data.type):
        if n == 0:
            out = [None] * size
        elif byrow:
            out = [vals[(i * nc + j) % n] for j in range(nc) for i in range(nr)]
        else:
            out = [vals[k % n] for k in range(size)]
        return _make(data.type, out, nr, nc, rn, cn)


# ---------------------------------------------------------------- t()

def t(sess, call, args):
    x = args[0][1]
    _atomic(x, "t()")
    if dims(x) is None:
        names = x.attrs.get("names") if x.attrs else None
        return _make(x.type, list(x.data), 1, len(x.data), None, names)
    with mem.reserve(len(x.data), x.type):
        return _transposed(x)


# ---------------------------------------------------------------- %*%, crossprod, tcrossprod

def _operand(v, call):
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        if isinstance(v, RVector) and v.type == "complex":
            raise NotSupported("complex matrix products")
        raise RError("requires numeric/complex matrix/vector arguments", call)
    _atomic(v, "%*%")
    return v


def _shapes(x, y, call):
    """The two operands' (rows, columns), with R's rules for a vector operand."""
    dx, dy = dims(x), dims(y)
    lx, ly = len(x.data), len(y.data)
    if dx is not None and dy is not None:
        pass
    elif dx is None and dy is not None:
        dx = (1, lx) if lx == dy[0] else (lx, 1)
    elif dx is not None and dy is None:
        dy = (ly, 1) if dx[1] == ly else (1, ly)
    elif lx == ly:
        dx, dy = (1, lx), (ly, 1)
    elif lx == 1:
        dx, dy = (1, 1), (1, ly)
    elif ly == 1:
        dx, dy = (lx, 1), (1, 1)
    else:
        raise RError("non-conformable arguments", call)
    if dx[1] != dy[0]:
        raise RError("non-conformable arguments", call)
    return dx, dy


def _array(vals, nr, nc):
    """A float64 array of a column-ordered R vector (NA as 0: NA is decided by the caller)."""
    import array
    import _numpy
    buf = array.array("d", [0.0 if e is None else float(e) for e in vals])
    return _numpy.frombuffer(buf.tobytes(), "float64").reshape((nc, nr)).T


def _product(x, xs, y, ys, call):
    (n, k), (_, m) = xs, ys
    with mem.reserve(n * m, "double", (n * k, "double"), (k * m, "double")):
        if n * m == 0:
            out = []
        elif k == 0:
            out = [0.0] * (n * m)
        else:
            import _numpy
            out = _numpy.matmul(_array(x.data, n, k), _array(y.data, k, m)).T.ravel().tolist()
        xv, yv = x.data, y.data
        na_rows = {i for i in range(n) for j in range(k) if xv[j * n + i] is None}
        na_cols = {j for j in range(m) for i in range(k) if yv[j * k + i] is None}
        if na_rows or na_cols:
            for j in range(m):
                for i in range(n):
                    if i in na_rows or j in na_cols:
                        out[j * n + i] = None
        rn = dimnames(x)[0] if dims(x) else None
        cn = dimnames(y)[1] if dims(y) else None
        return _make("double", out, n, m, rn, cn)


def matprod(sess, call, args):
    x, y = _operand(args[0][1], call), _operand(args[1][1], call)
    xs, ys = _shapes(x, y, call)
    return _product(x, xs, y, ys, call)


def _transposed(v):
    """v as a matrix, transposed (a vector is one column)."""
    d = dims(v)
    if d is None:
        d = (len(v.data), 1)
    nr, nc = d
    rn, cn = dimnames(v) if dims(v) else (None, None)
    data = v.data
    return _make(v.type, [data[j * nr + i] for i in range(nr) for j in range(nc)], nc, nr, cn, rn)


def cross(sess, call, args, left):
    """crossprod (left: t(x) %*% y) or tcrossprod (x %*% t(y)), y defaulting to x."""
    x = _operand(args[0][1], call)
    y = _operand(args[1][1], call) if len(args) > 1 and args[1][1] is not NULL else x
    with mem.reserve(len(x.data if left else y.data), "double"):
        if left:
            x = _transposed(x)
        else:
            y = _transposed(y)
    if dims(x) is None:
        x = _make(x.type, x.data, len(x.data), 1)
    if dims(y) is None:
        y = _make(y.type, y.data, len(y.data), 1)
    xs, ys = _shapes(x, y, call)
    return _product(x, xs, y, ys, call)


# ---------------------------------------------------------------- cbind(), rbind()

def bind(sess, call, args, cols):
    """cbind (cols) or rbind: each argument a vector (one column or row, recycled) or a matrix (its columns or
    rows); the labels from argument tags or symbol arguments (deparse.level = 1), or a matrix's own."""
    from .base import coerce
    parts = []
    for i, (tag, v) in enumerate(args):
        if tag == "deparse.level":
            raise NotSupported("cbind/rbind(deparse.level =)")
        if v is NULL:
            continue
        if isinstance(v, RList):
            raise NotSupported("cbind/rbind of lists")
        _atomic(v, "cbind/rbind")
        if tag is None:
            e = call.args[i][1]
            tag = e.name if isinstance(e, Sym) else None
        parts.append((i + 1, tag, v))
    if not parts:
        return NULL
    # the binding extent: the matrices' (all equal), else the longest vector's
    ext = None
    for k, _, v in parts:
        d = dims(v)
        if d is not None:
            e = d[0] if cols else d[1]
            if ext is None:
                ext = e
            elif e != ext:
                raise RError("number of %s of matrices must match (see arg %d)" % ("rows" if cols else "columns", k), call)
    if ext is None:
        ext = max(len(v.data) for _, _, v in parts)
    t = max((v.type for _, _, v in parts), key=RANK.get)
    lines, labels, other = [], [], None
    for k, tag, v in parts:
        d = dims(v)
        if d is not None:
            nr, nc = d
            rn, cn = dimnames(v)
            data = coerce(v, t)
            if cols:
                for j in range(nc):
                    lines.append(data[j * nr:(j + 1) * nr])
                labels.extend([None] * nc if cn is None else cn.data)
                other = other or rn
            else:
                for i in range(nr):
                    lines.append([data[j * nr + i] for j in range(nc)])
                labels.extend([None] * nr if rn is None else rn.data)
                other = other or cn
            continue
        n = len(v.data)
        if n == 0:
            continue
        if ext % n:
            sess.warn("number of %s of result is not a multiple of vector length (arg %d)" %
                      ("rows" if cols else "columns", k), call)
        data = coerce(v, t)
        lines.append([data[i % n] for i in range(ext)])
        labels.append(tag)
        names = v.attrs.get("names") if v.attrs else None
        if other is None and names is not None and n == ext:
            other = names
    with mem.reserve(ext * len(lines), t):
        m = len(lines)
        if cols:
            out = [e for line in lines for e in line]
            nr, nc = ext, m
        else:
            out = [lines[i][j] for j in range(ext) for i in range(m)]
            nr, nc = m, ext
        named = any(lb is not None for lb in labels)
        lab = RVector("character", ["" if lb is None else lb for lb in labels]) if named else None
        oth = RVector("character", other.data) if other is not None else None
        rn, cn = (oth, lab) if cols else (lab, oth)
        return _make(t, out, nr, nc, rn, cn)


# the builtins base.py registers, by R name (each reached through base._from_mat at its first call)
ENTRIES = {
    "matrix": matrix,
    "t": t,
    "%*%": matprod,
    "crossprod": lambda sess, call, args: cross(sess, call, args, True),
    "tcrossprod": lambda sess, call, args: cross(sess, call, args, False),
    "cbind": lambda sess, call, args: bind(sess, call, args, True),
    "rbind": lambda sess, call, args: bind(sess, call, args, False),
}


# ---------------------------------------------------------------- printing

def _column_strings(x, nr, nc, opts):
    t, v = x.type, x.data
    cols = []
    for j in range(nc):
        col = RVector(t, v[j * nr:(j + 1) * nr])
        cols.append(fmt.format_elements(col, True, opts))
    return cols


def print_matrix(x, write, opts):
    """A matrix as R prints it: each column formatted on its own, under its name or [,j]; rows labelled by their
    names (left-justified) or [i,] (right-justified); columns wrapped to opts.width."""
    nr, nc = dims(x)
    rn, cn = dimnames(x)
    left = x.type == "character"
    if rn is not None:
        rlab = ["<NA>" if s is None else s for s in rn.data]
        rw = max([fmt.width(s) for s in rlab] + [0])
        rlab = [fmt._pad(s, rw, True) for s in rlab]
    else:
        rw = len("[%d,]" % nr)
        rlab = [("[%d,]" % (i + 1)).rjust(rw) for i in range(nr)]
    heads = [("<NA>" if s is None else s) for s in cn.data] if cn is not None else ["[,%d]" % (j + 1) for j in range(nc)]
    cols = _column_strings(x, nr, nc, opts)
    widths = [max([fmt.width(heads[j])] + [fmt.width(s) for s in cols[j]]) for j in range(nc)]
    if nc == 0:
        write(" " * rw + "\n")
        for i in range(nr):
            write(rlab[i] + "\n")
        return True
    j0 = 0
    while j0 < nc:
        j1, w = j0, rw
        while j1 < nc and (j1 == j0 or w + widths[j1] + 1 <= opts.width):
            w += widths[j1] + 1
            j1 += 1
        write(" " * rw + "".join(" " + fmt._pad(heads[j], widths[j], left) for j in range(j0, j1)) + "\n")
        for i in range(nr):
            write(rlab[i] + "".join(" " + fmt._pad(cols[j][i], widths[j], left) for j in range(j0, j1)) + "\n")
        j0 = j1
    return True
