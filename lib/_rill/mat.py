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
from .eval import LazyArg, NotSupported, RError, _argument_order, _named, force_arg
from .values import MISSING, NULL, Lang, RBuiltin, RList, RVector, Sym, cplx_of, cplx_parts, sym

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


def _make(type, data, nr, nc, rn=None, cn=None, keep=False):
    attrs = {"dim": RVector("integer", [nr, nc])}
    # (keep: a dimnames attribute even when both parts are NULL, as matrix(dimnames = list(NULL, NULL)) has one in
    # R 4.5.3, so that its operand's dimnames take precedence in arithmetic)
    if keep or rn is not None or cn is not None:
        attrs["dimnames"] = RList([NULL if rn is None else rn, NULL if cn is None else cn])
    return RVector(type, data, attrs)


def _atomic(v, what):
    if not isinstance(v, RVector):
        raise NotSupported("%s of this kind of value" % what)
    if v.attrs and not set(v.attrs) <= {"names", "dim", "dimnames"}:
        raise NotSupported("%s of a value with attributes other than names, dim and dimnames" % what)


# ---------------------------------------------------------------- matrix()

def _extent(sess, v, which, call, fn="matrix"):
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise RError("non-numeric matrix extent", call)
    if len(v.data) != 1:
        raise NotSupported("%s(%s =) other than one number" % (fn, which))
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
    """The row and column names of matrix(dimnames =), and whether the matrix has a dimnames attribute: a list of
    one or two parts gives one even when they are all NULL or empty (R 4.5.3), an empty list() does not."""
    if v is NULL:
        return None, None, False
    if not isinstance(v, RList):
        raise RError("'dimnames' must be a list", call)
    if v.attrs:
        raise NotSupported("matrix(dimnames =) with names")
    if len(v.data) > 2:
        raise RError("length of 'dimnames' [%d] must match that of 'dims' [2]" % len(v.data), call)
    out = []
    for k, (part, n) in enumerate(zip(list(v.data) + [NULL] * (2 - len(v.data)), (nr, nc))):
        # (an empty part, list() included, is NULL, R 4.5.3)
        if part is NULL or (isinstance(part, (RVector, RList)) and not part.data):
            out.append(None)
            continue
        if not isinstance(part, RVector) or part.type != "character":
            raise NotSupported("dimnames other than character vectors")
        if len(part.data) != n:
            raise RError("length of 'dimnames' [%d] not equal to array extent" % (k + 1), call)
        out.append(RVector("character", part.data))
    return out[0], out[1], bool(v.data)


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
    rn, cn, keep = _dimnames_arg(a.get("dimnames", NULL), nr, nc, call)
    with mem.reserve(size, data.type):
        if n == 0:
            out = [None] * size
        elif byrow:
            out = [vals[(i * nc + j) % n] for j in range(nc) for i in range(nr)]
        else:
            out = [vals[k % n] for k in range(size)]
        return _make(data.type, out, nr, nc, rn, cn, keep)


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
        # (a row when it fits, else a column; against a matrix of no rows an empty 0 x 0, R 4.5.3: 1:2 %*%
        # matrix(0, 0, 2) is 0 x 2)
        dx = (1, lx) if lx == dy[0] else (lx, 1) if dy[0] == 1 else (0, 0) if dy[0] == 0 else (lx, 1)
    elif dx is not None and dy is None:
        dy = (ly, 1) if dx[1] == ly else (1, ly) if dx[1] == 1 else (0, 0) if dx[1] == 0 else (1, ly)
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


def _product(x, xs, y, ys, call, right_first=False):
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
                        out[j * n + i] = _missing_dot(xv, yv, n, k, i, j, right_first)
        rn = dimnames(x)[0] if dims(x) else None
        cn = dimnames(y)[1] if dims(y) else None
        return _make("double", out, n, m, rn, cn)


def _missing_dot(xv, yv, n, k, i, j, right_first=False):
    """A product cell whose row or column holds an NA: NA or NaN, whichever R's sum meets first.  Each term is
    the left factor's kind when it is NA or NaN, else the right one's (crossprod's the right factor's first:
    crossprod(NA, NaN) is NaN, R 4.5.3); Inf times 0, and Inf plus -Inf in the running sum, are NaN; the first
    missing value met is the result (R 4.5.3: c(NaN, 1) %*% c(NA, 0) is NaN, c(NA, 1) %*% c(NaN, 0) is NA)."""
    acc = 0.0
    for p in range(k):
        a, b = xv[p * n + i], yv[j * k + p]
        for f in ((b, a) if right_first else (a, b)):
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
    shaped = dims(v) is not None
    rn, cn = dimnames(v) if shaped else (None, None)
    data = v.data
    # (a matrix's dimnames are kept even when both parts are NULL, R 4.5.3: t(matrix(1:4, 2, dimnames = list(NULL))))
    keep = shaped and "dimnames" in v.attrs
    return _make(v.type, [data[j * nr + i] for i in range(nr) for j in range(nc)], nc, nr, cn, rn, keep)


def cross(sess, call, args, left):
    """crossprod (left: t(x) %*% y) or tcrossprod (x %*% t(y)), y defaulting to x."""
    x = _operand(args[0][1], call)
    y = _operand(args[1][1], call) if len(args) > 1 and args[1][1] is not NULL else x
    # (the transposed operand is a vector taken as one column, so its transpose is one row; the other operand
    # is promoted as %*% promotes it: crossprod(1, 1:3) is 1 by 3)
    vector_left = left and dims(x) is None
    with mem.reserve(len(x.data if left else y.data), "double"):
        if left:
            x = _transposed(x)
        else:
            y = _transposed(y)
    if vector_left and dims(y) is not None and dims(y)[0] == 0 and len(x.data):
        # (crossprod(v, m) with m of no rows: 0 x ncol(m), R 4.5.3)
        return _make("double", [], 0, dims(y)[1], None, dimnames(y)[1])
    # (R names no call for this one: "Error: non-conformable arguments")
    xs, ys = _shapes(x, y, None)
    return _product(x, xs, y, ys, call, right_first=left)


# ---------------------------------------------------------------- cbind(), rbind()

_NO_LABEL = object()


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
                    labels.extend([_NO_LABEL] * nc if cn is None else cn.data)
                    other = other or rn
                else:
                    for i in range(nr):
                        lines.append([data[j * nr + i] for j in range(nc)])
                    labels.extend([_NO_LABEL] * nr if rn is None else rn.data)
                    other = other or cn
                continue
            n = 0 if v is NULL else len(v.data)
            data = coerce(v, t) if n else []
            lines.append([data[i % n] for i in range(ext)] if n else [])
            labels.append(_NO_LABEL if tag is None else tag)
            names = v.attrs.get("names") if n and v.attrs else None
            if other is None and names is not None and n == ext:
                other = names
        if cols:
            out = [e for line in lines for e in line]
            nr, nc = ext, m
        else:
            out = [lines[i][j] for j in range(ext) for i in range(m)]
            nr, nc = m, ext
        # (a matrix's NA label stays NA, R 4.5.3: cbind(a) keeps a column named NA; a line without one is "")
        named = any(lb is not _NO_LABEL for lb in labels)
        lab = RVector("character", ["" if lb is _NO_LABEL else lb for lb in labels]) if named else None
        oth = RVector("character", other.data) if other is not None else None
        rn, cn = (oth, lab) if cols else (lab, oth)
        return _make(t, out, nr, nc, rn, cn)


# ---------------------------------------------------------------- chol

def _method_error(message, call):
    """An error R raises inside the method its generic dispatches to: the dispatch table (base.METHODS) names
    the method in the header and lists the frames on Rscript's "Calls:" line."""
    return RError(message, call)


def _square(v, call, method, what="'a'", finite=True):
    """v as a square numeric matrix's (n, data): a scalar is 1 x 1, as R's solve() takes it. NA, NaN and Inf
    entries are refused, unless finite is False (the caller then refuses them with _finite)."""
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        if isinstance(v, RVector) and v.type == "complex":
            raise NotSupported("complex matrices in solve, det and chol")
        raise NotSupported("solve, det and chol of this kind of value")
    _atomic(v, method)
    d = dims(v) or (len(v.data), 1)
    if method == "solve.default" and d[0] == 0:
        # (R 4.5.3 checks for no rows before squareness: solve(matrix(0, 0, 2)) is "'a' is 0-diml")
        raise _method_error("'a' is 0-diml", call)
    if d[0] != d[1] and not (d == (1, 1)):
        if method == "determinant.matrix":
            raise RError("'x' must be a square matrix", call)
        if method == "chol.default":
            raise _method_error("'a' must be a square matrix", call)
        raise _method_error("%s (%d x %d) must be square" % (what, d[0], d[1]), call)
    if finite:
        _finite(v, method)
    return d[0], v.data


def _finite(v, method):
    if any(e is None or e != e or e in (float("inf"), float("-inf")) for e in v.data):
        # (R's answer then depends on its LAPACK's handling of NaN pivots: refused, not guessed)
        raise NotSupported("%s of a matrix with NA, NaN or Inf" % method.split(".")[0])


def _finite_upper(data, nr, k, method):
    """_finite of the upper triangle (diagonal included) of the leading k x k block of a column-major matrix with
    nr rows: chol() reads only it (as chol2inv() does), so R 4.5.3 ignores an NA, NaN or Inf below the diagonal."""
    if any(e is None or e != e or e in (float("inf"), float("-inf"))
           for e in (data[j * nr + i] for j in range(k) for i in range(j + 1))):
        raise NotSupported("%s of a matrix with NA, NaN or Inf" % method)


def _no_linpack(a, call, method=True):
    """R's error for the LINPACK argument, defunct since R 3.1.0, whatever its value."""
    if "LINPACK" in a:
        msg = "the LINPACK argument has been defunct since R 3.1.0"
        raise _method_error(msg, call) if method else RError(msg, call)


def chol(sess, call, args):
    """chol(x): the upper triangular R with t(R) %*% R == x, from x's upper triangle; engine/nd's Cholesky."""
    import _nplinalg
    a = dict(args)
    x = a["x"]
    _no_linpack(a, call)
    if dims(x) is None:
        raise NotSupported("chol() of a vector")
    n, data = _square(x, call, "chol.default", finite=False)
    if n == 0:
        raise _method_error("'a' must have dims > 0", call)
    if "pivot" in a:
        # (read as as.integer reads it, after the shape checks and before the entries, R 4.5.3: "0.9", -0.5 and
        # 0+1i are 0, false, the last with its warning; 1.9 is 1; NA, 2, -1, text that isn't a number and a value
        # past the integer range are invalid)
        from .base import _integer_scalar
        e, warning = _integer_scalar(a["pivot"])
        if warning:
            sess.warn(warning, Lang(sym("chol.default"), call.args))
        if e not in (0, 1):
            raise _method_error("invalid 'pivot' value", call)
        if e:
            raise NotSupported("chol(pivot = TRUE)")
    _finite_upper(data, n, n, "chol")
    # (the result; the mirrored copy, its array and the factor)
    with mem.reserve(n * n, "double", (n * n, "double"), (n * n, "double"), (n * n, "double")):
        # (the upper triangle, mirrored: R reads only it)
        sym_ = [float(data[max(i, j) * n + min(i, j)]) for j in range(n) for i in range(n)]
        lower, order = _nplinalg.cholesky(_array(sym_, n, n), True)
        if order:
            raise _method_error("the leading minor of order %d is not positive" % order, call)
        # R = t(L): column-ordered R is L's row order
        out = lower.ravel().tolist()
        rn, cn = dimnames(x)
        return _make("double", out, n, n, rn, cn)


# ---------------------------------------------------------------- outer

# (the operators that take no further arguments, R 4.5.3: outer(1:2, 1:2, "+", 1) is "operator needs one or two
# arguments")
OPERATORS = ("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|")


def _in_outer(err):
    """An error from inside outer() lists it first on Rscript's "Calls:" line."""
    if not err.frames or err.frames[0] != "outer":
        err.frames = ["outer"] + list(err.frames or [])
    return err


def outer(sess, call, args):
    """outer(X, Y, FUN = "*", ...), as R's closure computes it: "*" as tcrossprod(as.vector(X), as.vector(Y));
    any other FUN, a function's name (match.fun), on X and Y each extended to the product of their lengths, with
    the extra arguments; the result's dim c(length(X), length(Y)), its dimnames the operands' names."""
    x = y = fun = None
    extra = []
    for name, v in args:
        if name == "X":
            x = v
        elif name == "Y":
            y = v
        elif name == "FUN":
            fun = v
        else:
            extra.append((name, v))
    if fun is None or fun is MISSING:
        fun = RVector("character", ["*"])
    if isinstance(fun, RVector) and fun.type == "character" and (len(fun.data) == 1 and list(fun.data) == [None]):
        # (R's own test of FUN, if (is.character(FUN) && FUN == "*") { ... }, meets the NA)
        test = Lang(sym("&&"), [(None, Lang(sym("is.character"), [(None, sym("FUN"))])),
                                (None, Lang(sym("=="), [(None, sym("FUN")), (None, RVector("character", ["*"]))]))])
        raise _in_outer(RError("missing value where TRUE/FALSE needed",
                               Lang(sym("if"), [(None, test), (None, Lang(sym("{"), [(None, sym("..."))]))])))
    star = isinstance(fun, RVector) and fun.type == "character" and (len(fun.data) == 1 and list(fun.data) == ["*"])
    if star and extra:
        raise RError('using ... with FUN = "*" is an error', call)
    for v in (x, y):
        if v is not NULL and not isinstance(v, RVector):
            raise NotSupported("outer() of this kind of value")
        if v is not NULL and dims(v) is not None:
            raise NotSupported("outer() of matrices (an array result)")
    xs = RVector("logical", []) if x is NULL else x
    ys = RVector("logical", []) if y is NULL else y
    nx, ny = len(xs.data), len(ys.data)
    xn, yn = _names_of(xs), _names_of(ys)
    if star:
        return _outer_product(sess, x, y, xs, ys, nx, ny, xn, yn)
    name = _match_fun(sess, fun)
    f = sess.function(name, call)
    fun_call = Lang(sym("FUN"), [(None, sym("X")), (None, sym("Y")), (None, sym("..."))])
    # (X repeated as a whole, Y element by element; a factor stays one, names don't survive)
    keep = lambda v: {k: a for k, a in v.attrs.items() if k != "names"} if v.attrs else None
    # (both extended operands are held while FUN runs, so their reservation stays open around FUN's own)
    with mem.reserve(nx * ny, xs.type, (nx * ny, ys.type)):
        xr = RVector(xs.type, [xs.data[i] for j in range(ny) for i in range(nx)], keep(xs))
        yr = RVector(ys.type, [ys.data[j] for j in range(ny) for i in range(nx)], keep(ys))
        return _outer_apply(sess, f, name, fun_call, x, y, xr, yr, extra, nx, ny, xn, yn)


# (R's primitives among the builtins that declare a closure's formals for matching: no frame of their own, so an
# error inside outer() is under "outer" alone, R 4.5.3)
PRIMITIVE_SUMMARIES = frozenset(("sum", "prod", "min", "max", "range"))


def _outer_apply(sess, f, name, fun_call, x, y, xr, yr, extra, nx, ny, xn, yn):
    """FUN(X, Y, ...) on the extended operands, as R calls it: the extra arguments, unevaluated until now,
    evaluated first (a nested outer forces them as R does), then a function's arguments matched and an
    operator's count checked; errors and warnings under FUN(X, Y, ...), "Calls: outer -> FUN" from
    inside a closure; the result's own attributes kept under its new dim."""
    from .args import Closure
    if x is NULL:
        xr = NULL if not nx * ny else xr
    if y is NULL:
        yr = NULL if not nx * ny else yr
    sig = sess.formals.get(name)
    closure = isinstance(sig, Closure)
    # (the extra arguments, evaluated now, after FUN is found; an unused one is reported by its value, R 4.5.3:
    # outer(1, 1, "dnorm", foo = cat("x")) prints x, then "unused argument (foo = NULL)")
    if name in ("rm", "with"):
        # (they read their arguments as language, which R's FUN(X, Y, ...) hands them as ..1, X and Y: refused)
        raise NotSupported("outer(FUN = %s)" % name)
    # (forwarded unevaluated only to a nested outer, whose dots R forces as its own body asks)
    lazy = name == "outer"
    if not lazy:
        extra = [(n, force_arg(sess, v)) for n, v in extra]
    plan = None
    if sig is not None:
        from .args import match
        probe = Lang(sym(name), [(None, sym("X")), (None, sym("Y"))] +
                     [(n, v.expr if isinstance(v, LazyArg) else v) for n, v in extra])
        try:
            plan = match(probe, sig, name)
        except RError as err:
            err.call = fun_call
            raise _in_outer(err)
    if name in OPERATORS and extra:
        raise _in_outer(RError("operator needs one or two arguments", fun_call))
    if name == ":" and extra:
        raise _in_outer(RError("%d arguments passed to ':' which requires 2" % (2 + len(extra)), fun_call))
    actual = [(None, xr), (None, yr)] + extra
    if lazy:
        for j in _argument_order(name, sig, plan, len(actual)):
            n, v = actual[j]
            actual[j] = (n, force_arg(sess, v))
    actual = _named(actual, plan)
    # (applied as the function itself, which may read its own name, but reported under FUN(X, Y, ...), the call
    # R makes, its warnings without a call at top level included)
    as_call = Lang(sym(name), fun_call.args)
    seen = len(sess.warnings)
    try:
        r = sess._apply(f, as_call, actual)
    except RError as err:
        if err.call is as_call or err.call is None:
            err.call = fun_call
        # (a builtin may set its frames as a tuple)
        frames = list(err.frames or [])
        if frames[:1] == [name]:
            # (the function's own frame is FUN's: R 4.5.3, outer(1, 2, "range", na.rm = NA) is under
            # "outer -> FUN -> .rangeNum")
            err.frames = ["FUN"] + frames[1:]
        elif closure and name not in PRIMITIVE_SUMMARIES:
            err.frames = ["FUN"] + frames
        raise _in_outer(err)
    finally:
        sess.warnings[seen:] = [(fun_call if c is None or c is as_call else c, m) for c, m in sess.warnings[seen:]]
    dim_call = Lang(sym("<-"), [(None, Lang(sym("dim"), [(None, sym("robj"))])),
                                (None, Lang(sym("c"), [(None, sym("dX")), (None, sym("dY"))]))])
    if r is NULL:
        raise _in_outer(RError("attempt to set an attribute on NULL", dim_call))
    if not isinstance(r, RVector):
        raise NotSupported("outer() whose FUN returns this kind of value")
    if len(r.data) != nx * ny:
        raise _in_outer(RError("dims [product %d] do not match the length of object [%d]" % (nx * ny, len(r.data)),
                               dim_call))
    out = _outer_result(r.type, r.data, nx, ny, xn, yn)
    if r.attrs:
        # (the result's other attributes stay, R 4.5.3: outer(1, 1:2, "factor") is a factor; its names don't)
        kept = {k: v for k, v in r.attrs.items() if k not in ("names", "dim", "dimnames")}
        out.attrs = dict(kept, **out.attrs)
    return out


def _outer_op(sess, call, args):
    """X %o% Y: outer(X, Y), its errors listing %o% before outer on Rscript's "Calls:" line."""
    actual = dict(args)
    pair = []
    for name in ("X", "Y"):
        v = actual.get(name, MISSING)
        if v is MISSING:
            err = RError('argument "%s" is missing, with no default' % name, call)
            err.frames = ["%o%", "outer"]
            raise err
        pair.append((name, v))
    try:
        return outer(sess, call, pair)
    except RError as err:
        err.frames = ["%o%"] + list(err.frames or [])
        raise


def _names_of(v):
    return v.attrs.get("names") if v.attrs else None


def _outer_result(t, data, nx, ny, xn, yn):
    """The result: dim c(nx, ny), dimnames when either operand has names (R 4.5.3: an empty names vector gives
    dimnames list(NULL, NULL))."""
    attrs = {"dim": RVector("integer", [nx, ny])}
    if xn is not None or yn is not None:
        part = lambda n: NULL if n is None or not n.data else n
        attrs["dimnames"] = RList([part(xn), part(yn)])
    return RVector(t, data, attrs)


def _match_fun(sess, fun):
    """Find the builtin that outer can apply to its two extended operands."""
    if isinstance(fun, RBuiltin):
        return fun.name
    if isinstance(fun, RVector) and fun.type == "character" and len(fun.data) == 1 and fun.data[0] is not None:
        name = fun.data[0]
        if name in sess.builtins:
            return name
        from .eval import _later
        if _later(name):
            raise NotSupported("outer(FUN = \"%s\")" % name)
        get = Lang(sym("get"), [(None, Lang(sym("as.character"), [(None, sym("FUN"))])),
                                ("mode", RVector("character", ["function"])), ("envir", sym("envir"))])
        err = RError("object '%s' of mode 'function' was not found" % name, get)
        err.frames = ["outer", "match.fun", "get"]
        raise err
    text = fmt.deparse_constant(fun) if isinstance(fun, RVector) else None
    if text is None:
        raise NotSupported("outer(FUN =) of this kind of value")
    err = RError("'%s' is not a function, character or symbol" % text, Lang(sym("match.fun"), [(None, sym("FUN"))]))
    err.frames = ["outer", "match.fun"]
    raise err


def _outer_product(sess, x, y, xs, ys, nx, ny, xn, yn):
    """FUN = "*": tcrossprod(as.vector(X), as.vector(Y)), so a product is summed onto 0 (outer(0, -1) is 0, not
    -0), integers and logicals as doubles, complex as complex."""
    from .base import _cplx_op
    for v in (x, y) if x is NULL or y is not NULL else (x,):
        cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
        if v is NULL or v.type not in ("logical", "integer", "double", "complex") or cls is not None:
            av = lambda n: Lang(sym("as.vector"), [(None, sym(n))])
            err = RError("requires numeric/complex matrix/vector arguments",
                         Lang(sym("tcrossprod"), [(None, av("X")), (None, av("Y"))]))
            err.frames = ["outer"]
            raise err
    if y is NULL:
        # (tcrossprod(x, NULL) is tcrossprod(x), x's own products: R's dim<- then wants length(X) * 0 of them)
        if nx:
            dim_call = Lang(sym("<-"), [(None, Lang(sym("dim"), [(None, sym("robj"))])),
                                        (None, Lang(sym("c"), [(None, sym("dX")), (None, sym("dY"))]))])
            raise _in_outer(RError("dims [product 0] do not match the length of object [%d]" % (nx * nx), dim_call))
        return _outer_result("complex" if xs.type == "complex" else "double", [], 0, 0, xn, None)
    cplx = "complex" in (xs.type, ys.type)
    t = "complex" if cplx else "double"
    with mem.reserve(nx * ny, t):
        out = [None] * (nx * ny)
        if cplx:
            from .cplx import _cmul
            zero = complex(0.0, 0.0)
            for j in range(ny):
                for i in range(nx):
                    a, b = _as_cplx(xs.data[i], xs.type), _as_cplx(ys.data[j], ys.type)
                    p = cplx_of(*_cmul(*cplx_parts(a), *cplx_parts(b), matrix=True))
                    out[j * nx + i] = _cplx_op("+", zero, p)
        else:
            for j in range(ny):
                b = ys.data[j]
                for i in range(nx):
                    a = xs.data[i]
                    # (NA or NaN in X decides before Y's, R 4.5.3: outer(NaN, NA) is NaN, outer(NA, NaN) NA)
                    if a is None or a != a:
                        out[j * nx + i] = a
                    elif b is None or b != b:
                        out[j * nx + i] = b
                    else:
                        out[j * nx + i] = 0.0 + float(a) * float(b)
        return _outer_result(t, out, nx, ny, xn, yn)


def _as_cplx(e, t):
    if t == "complex":
        return e
    from .base import coerce_elt
    return coerce_elt(e, t, "complex")


# the builtins base.py registers, by R name (each reached through base._lazy at its first call)
ENTRIES = {
    "matrix": matrix,
    "t": t,
    "%*%": matprod,
    "crossprod": lambda sess, call, args: cross(sess, call, args, True),
    "tcrossprod": lambda sess, call, args: cross(sess, call, args, False),
    "cbind": lambda sess, call, args: bind(sess, call, args, True),
    "rbind": lambda sess, call, args: bind(sess, call, args, False),
    "chol": chol,
    "outer": outer,
    # (X %o% Y is outer(X, Y))
    "%o%": lambda sess, call, args: _outer_op(sess, call, args),
}


# ---------------------------------------------------------------- printing

def _column_strings(x, nr, nc, opts, quote=True):
    t, v = x.type, x.data
    cols = []
    for j in range(nc):
        col = RVector(t, v[j * nr:(j + 1) * nr])
        cols.append(fmt.format_elements(col, quote, opts))
    return cols


def print_need(x, row_padding=True):
    """print_matrix's peak as (strings, bytes beyond them), base._print_reservation's rule counted for a
    matrix: an element string per cell (each within base._print_need's bound), the row labels and column heads
    (a name up to ESCAPE_BOUND times its length), and the laid-out lines, held twice, with the row labels
    repeated in each block of wrapped columns (at most one block per column).  Running scalars only: nothing
    proportional to the matrix is built before the reservation is admitted (§8.5). Tables can omit the row
    padding component here and reserve their actual row-prefix layout separately."""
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
    # Tables reserve their actual repeated row prefixes after determining the block layout.
    laid_out = (nr + 1) * ((rw * max(nc, 1) if row_padding else 0) + widths + max(nc, 1))
    return n + nr + nc, total + heads + nr * rw + 2 * laid_out


def print_matrix(x, write, opts, quote=True):
    """A matrix as R prints it: each column formatted on its own, under its name or [,j]; rows labelled by their
    names (left-justified) or [i,] (right-justified); columns wrapped to opts.width."""
    nr, nc = dims(x)
    if nr == 0 and nc == 0:
        write("<0 x 0 matrix>\n")
        return True
    rn, cn = dimnames(x)
    # (labels print escaped, as names do: a newline in one is \n, R 4.5.3)
    heads = [("<NA>" if s is None else fmt.escape_string(s, "")) for s in cn.data] if cn is not None else \
        ["[,%d]" % (j + 1) for j in range(nc)]
    if rn is not None:
        rn = RVector("character", [None if s is None else fmt.escape_string(s, "") for s in rn.data])
    cols = _column_strings(x, nr, nc, opts, quote)
    # (an empty complex column needs space for the "+" and "i": R 4.5.3, outer(complex(), c(a = 1), "+"))
    empty = 2 if x.type == "complex" and nr == 0 else 0
    return print_columns(nr, rn, heads, cols, write, opts.width, left=x.type == "character", empty=empty)


def print_columns(nr, rn, heads, cols, write, width, left=False, gap=1, empty=0, left_head=False, row_width=None):
    """Print preformatted matrix columns, repeating row labels when they wrap."""
    nc = len(heads)
    if rn is not None:
        rlab = ["<NA>" if s is None else s for s in rn.data]
        rw = max([fmt.width(s) for s in rlab] + [0])
        rlab = [fmt._pad(s, rw, True) for s in rlab]
    else:
        rw = len("[%d,]" % nr) if row_width is None else row_width
        rlab = [("[%d,]" % (i + 1)).rjust(rw) for i in range(nr)]
    widths = [max([fmt.width(heads[j]), empty] + [fmt.width(s) for s in cols[j]]) for j in range(nc)]
    if nc == 0:
        write(" " * rw + "\n")
        for i in range(nr):
            write(rlab[i] + "\n")
        return True
    spacer = " " * gap
    # (a matrix of no rows wraps its headings one column earlier: a line of exactly width doesn't fit, R 4.5.3,
    # print(matrix(integer(), 0, 15), width = 85) puts [,15] on a second line, widths 84 and 86 as below)
    room = width - 1 if nr == 0 else width
    j0 = 0
    while j0 < nc:
        j1, w = j0, rw
        while j1 < nc and (j1 == j0 or w + widths[j1] + gap <= room):
            w += widths[j1] + gap
            j1 += 1
        write(" " * rw + "".join(spacer + fmt._pad(heads[j], widths[j], left or left_head)
                                 for j in range(j0, j1)) + "\n")
        for i in range(nr):
            write(rlab[i] + "".join(spacer + fmt._pad(cols[j][i], widths[j], left) for j in range(j0, j1)) + "\n")
        j0 = j1
    return True
