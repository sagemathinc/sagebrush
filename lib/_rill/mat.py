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

def _extent(sess, v, which, call):
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise RError("non-numeric matrix extent", call)
    if len(v.data) != 1:
        raise NotSupported("matrix(%s =) other than one number" % which)
    x = v.data[0]
    # (coerced to an integer as R does: NA and NaN are NA; a value whose truncation is outside the integer range,
    # infinities included, is NA with a warning; otherwise truncated toward zero, so matrix(1, -0.5, 2) has no
    # rows, before the sign is checked)
    if x is not None and x == x and not -2147483648 < x < 2147483648:
        sess.warn("NAs introduced by coercion to integer range", call)
        x = None
    if x is None or x != x:
        raise RError("invalid '%s' value (too large or NA)" % which, call)
    x = int(x)
    if x < 0:
        raise RError("invalid '%s' value (< 0)" % which, call)
    return x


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
    nr = _extent(sess, a["nrow"], "nrow", call) if has_r else 1
    nc = _extent(sess, a["ncol"], "ncol", call) if has_c else 1
    byrow = a.get("byrow")
    if byrow is not None:
        if not isinstance(byrow, RVector) or byrow.type != "logical" or len(byrow.data) != 1 or byrow.data[0] is None:
            raise NotSupported("matrix(byrow =) other than TRUE or FALSE")
        byrow = byrow.data[0]
    if not has_r and not has_c:
        nr = n
    elif not has_c or not has_r:
        given = nr if has_r else nc
        if given == 0 and n > 0:
            raise RError("data is too long", call)
        other = -(-n // given) if given else 0
        if has_r:
            nc = other
        else:
            nr = other
    size = nr * nc
    # (R's warnings, in R's order: the rows' extent, then the columns', then the whole size; a zero-extent
    # matrix warns only of data longer than one element)
    if n > 1 and size and size % n:
        if (n > nr and (n // nr) * nr != n) or (n < nr and (nr // n) * n != nr):
            sess.warn("data length [%d] is not a sub-multiple or multiple of the number of rows [%d]" % (n, nr), call)
        elif (n > nc and (n // nc) * nc != n) or (n < nc and (nc // n) * n != nc):
            sess.warn("data length [%d] is not a sub-multiple or multiple of the number of columns [%d]" % (n, nc), call)
        else:
            sess.warn("data length differs from size of matrix: [%d != %d x %d]" % (n, nr, nc), call)
    elif n > 1 and size == 0:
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
    with mem.reserve(len(x.data), x.type):
        if dims(x) is None:
            names = x.attrs.get("names") if x.attrs else None
            return _make(x.type, list(x.data), 1, len(x.data), None, names)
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
                        out[j * n + i] = _missing_dot(xv, yv, n, k, i, j)
        rn = dimnames(x)[0] if dims(x) else None
        cn = dimnames(y)[1] if dims(y) else None
        return _make("double", out, n, m, rn, cn)


def _missing_dot(xv, yv, n, k, i, j):
    """A product cell whose row or column holds an NA: NA or NaN, whichever R's sum meets first.  Each term is
    the left factor's kind when it is NA or NaN, else the right one's; Inf times 0, and Inf plus -Inf in the
    running sum, are NaN; the first missing value met is the result (R 4.5.3: c(NaN, 1) %*% c(NA, 0) is NaN,
    c(NA, 1) %*% c(NaN, 0) is NA)."""
    acc = 0.0
    for p in range(k):
        a, b = xv[p * n + i], yv[j * k + p]
        for f in (a, b):
            if f is None:
                return None
            if f != f:
                return NAN
        acc += float(a) * float(b)
        if acc != acc:
            return NAN
    return acc


NAN = float("nan")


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
    # (the transposed operand is a vector taken as one column, so its transpose is one row; the other operand
    # is promoted as %*% promotes it: crossprod(1, 1:3) is 1 by 3)
    with mem.reserve(len(x.data if left else y.data), "double"):
        if left:
            x = _transposed(x)
        else:
            y = _transposed(y)
    # (R names no call for this one: "Error: non-conformable arguments")
    xs, ys = _shapes(x, y, None)
    return _product(x, xs, y, ys, call)


# ---------------------------------------------------------------- cbind(), rbind()

def bind(sess, call, args, cols):
    """cbind (cols) or rbind: each argument a vector (one column or row, recycled or cut to the binding extent)
    or a matrix (its columns or rows); the labels from argument tags or symbol arguments (deparse.level = 1), or
    a matrix's own.  A zero-length vector is a line of its own only when the binding extent is zero (NULL too,
    then); otherwise it is dropped, though its type still counts.  The whole peak is reserved before anything
    is copied (§8.5)."""
    from .base import coerce
    parts = []
    for i, (tag, v) in enumerate(args):
        if tag == "deparse.level":
            raise NotSupported("cbind/rbind(deparse.level =)")
        if isinstance(v, RList):
            raise NotSupported("cbind/rbind of lists")
        if v is not NULL:
            _atomic(v, "cbind/rbind")
        if tag is None:
            e = call.args[i][1]
            tag = e.name if isinstance(e, Sym) else None
        parts.append((i + 1, tag, v))
    typed = [v for _, _, v in parts if v is not NULL]
    if not typed:
        return NULL
    t = max((v.type for v in typed), key=RANK.get)
    # the binding extent: the matrices' (all equal), else the longest vector's
    ext = None
    for k, _, v in parts:
        d = dims(v) if v is not NULL else None
        if d is not None:
            e = d[0] if cols else d[1]
            if ext is None:
                ext = e
            elif e != ext:
                raise RError("number of %s of matrices must match (see arg %d)" % ("rows" if cols else "columns", k), call)
    matrices = ext is not None
    if ext is None:
        ext = max(len(v.data) for v in typed)
    kept = [(k, tag, v) for k, tag, v in parts
            if ext == 0 or (v is not NULL and (dims(v) is not None or len(v.data) > 0))]
    m = sum(((dims(v)[1] if cols else dims(v)[0]) if v is not NULL and dims(v) is not None else 1) for _, _, v in kept)
    for k, _, v in kept:
        n = 0 if v is NULL or dims(v) is not None else len(v.data)
        # (with a matrix setting the extent, a longer vector is cut, with the same warning as a fractional one)
        if n and (ext % n or (matrices and n > ext)):
            sess.warn("number of %s of result is not a multiple of vector length (arg %d)" %
                      ("rows" if cols else "columns", k), call)
    widest = max(len(v.data) for v in typed)
    with mem.reserve(ext * m, t, (ext * m, t), (widest, t), (m, "character")):
        lines, labels, other = [], [], None
        for k, tag, v in kept:
            d = dims(v) if v is not NULL else None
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
            n = 0 if v is NULL else len(v.data)
            data = coerce(v, t) if n else []
            lines.append([data[i % n] for i in range(ext)] if n else [])
            labels.append(tag)
            names = v.attrs.get("names") if n and v.attrs else None
            if other is None and names is not None and n == ext:
                other = names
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


def print_need(x):
    """print_matrix's peak as (strings, bytes beyond them), base._print_reservation's rule counted for a
    matrix: an element string per cell (each within base._print_need's bound), the row labels and column heads
    (a name up to ESCAPE_BOUND times its length), and the laid-out lines, held twice, with the row labels
    repeated in each block of wrapped columns (at most one block per column).  Running scalars only: nothing
    proportional to the matrix is built before the reservation is admitted (§8.5)."""
    from .base import ESCAPE_BOUND
    nr, nc = dims(x)
    rn, cn = dimnames(x)
    n = len(x.data)
    if x.type == "character":
        w = total = 0
        for e in x.data:
            b = 2 if e is None else ESCAPE_BOUND * len(e) + 2
            total += b
            w = max(w, b)
    else:
        w = {"logical": 5, "complex": 50}.get(x.type, 24) if n else 0
        total = w * n
    if rn is not None:
        rw = 0
        for s in rn.data:
            rw = max(rw, 4 if s is None else ESCAPE_BOUND * len(s))
    else:
        rw = len("[%d,]" % nr)
    heads = widths = 0
    for j in range(nc):
        s = cn.data[j] if cn is not None else None
        h = (4 if s is None else ESCAPE_BOUND * len(s)) if cn is not None else len("[,%d]" % (j + 1))
        heads += h
        widths += max(w, h) + 1
    laid_out = (nr + 1) * (rw * max(nc, 1) + widths + max(nc, 1))
    return n + nr + nc, total + heads + nr * rw + 2 * laid_out


def print_matrix(x, write, opts):
    """A matrix as R prints it: each column formatted on its own, under its name or [,j]; rows labelled by their
    names (left-justified) or [i,] (right-justified); columns wrapped to opts.width."""
    nr, nc = dims(x)
    if nr == 0 and nc == 0:
        write("<0 x 0 matrix>\n")
        return True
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
