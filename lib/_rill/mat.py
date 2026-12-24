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
from .eval import EMPTY_DOT, PLAIN, TEXT_ORDER, Callback, LazyArg, NotSupported, RError, _argument_order, _named, force_arg, plain_call, settled
from .values import MISSING, NULL, Lang, MadeCall, RBuiltin, RClosure, REnv, RList, RVector, Sym, cplx_of, cplx_parts, has_class, sym

RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def dims(v):
    """(rows, columns) of a matrix, or None."""
    d = v.attrs.get("dim") if isinstance(v, RVector) and v.attrs else None
    if d is None or len(d.data) != 2:
        return None
    return d.data[0], d.data[1]


def dimnames(v, named=False):
    """(row names, column names) of a matrix, each an RVector or None.  Dimnames with names (matrix(dimnames =
    list(rows = ..., cols = ...))) are refused unless the caller keeps or prints those names itself (named=True):
    an operation that rebuilt the dimnames from these two parts would silently drop them."""
    dn = v.attrs.get("dimnames") if v.attrs else None
    if dn is None:
        return None, None
    if not named and dn.attrs and "names" in dn.attrs:
        raise NotSupported("this operation on a matrix with named dimnames")
    r, c = dn.data
    return (None if r is NULL else r), (None if c is NULL else c)


def dimnames_titles(v):
    """The names of a matrix's dimnames, (rows' title, columns' title), or None when they have none."""
    dn = v.attrs.get("dimnames") if v.attrs else None
    if dn is None or not dn.attrs or "names" not in dn.attrs:
        return None
    r, c = dn.attrs["names"].data
    return ("<NA>" if r is None else r), ("<NA>" if c is None else c)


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


def _is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "class" in v.attrs and "factor" in v.attrs["class"].data and \
        set(v.attrs) <= {"names", "levels", "class"}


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
    """matrix(dimnames =)'s (row names, column names, the list's names or None, whether the matrix has a dimnames
    attribute).  The list's names are kept, padded with "" to two (matrix(1:4, 2, dimnames = list(rows = c("a",
    "b"))), R 4.5.3); a list of one or two parts gives a dimnames attribute even when they are all NULL or empty
    (R 4.5.3), an empty list() does not."""
    if v is NULL:
        return None, None, None, False
    if not isinstance(v, RList):
        raise RError("'dimnames' must be a list", call)
    titles = None
    if v.attrs:
        if set(v.attrs) != {"names"}:
            raise NotSupported("matrix(dimnames =) with attributes other than names")
        given = list(v.attrs["names"].data)
        if any(e is None for e in given):
            raise NotSupported("matrix(dimnames =) with NA names")
        titles = (given + ["", ""])[:2]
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
    return out[0], out[1], titles, bool(v.data)


def matrix(sess, call, args):
    """matrix(data, nrow, ncol, byrow, dimnames): data recycled in column order (row order with byrow)."""
    a = dict(args)
    data = a.get("data", RVector("logical", [None]))
    if isinstance(data, RVector) and data.attrs and "class" in data.attrs:
        from .dates import numbers
        data = numbers(data)
        if _is_factor(data):
            # (its values as strings, NA where it is: vec/test_85 matrix-and-bind-of-a-factor)
            from .factors import vector_labels
            with mem.reserve(len(data.data), "character"):
                text = RVector("character", vector_labels(data))
                return matrix(sess, call, [("data", text), *(p for p in args if p[0] != "data")])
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
    rn, cn, titles, keep = _dimnames_arg(a.get("dimnames", NULL), nr, nc, call)
    with mem.reserve(size, data.type):
        if n == 0:
            out = [None] * size
        elif byrow:
            out = [vals[(i * nc + j) % n] for j in range(nc) for i in range(nr)]
        else:
            out = [vals[k % n] for k in range(size)]
        made = _make(data.type, out, nr, nc, rn, cn, keep)
        if titles is not None and keep:
            # (named dimnames stay even when both parts are NULL: they print as titles, R 4.5.3; a named empty
            # list() gives none, so another operand's dimnames win in arithmetic)
            made.attrs["dimnames"] = RList([NULL if rn is None else rn, NULL if cn is None else cn],
                                           {"names": RVector("character", titles)})
        return made


# ---------------------------------------------------------------- t()

def t(sess, call, args):
    x = args[0][1]
    _atomic(x, "t()")
    with mem.reserve(len(x.data), x.type):
        if dims(x) is None:
            names = x.attrs.get("names") if x.attrs else None
            return _make(x.type, list(x.data), 1, len(x.data), None, names)
        titles = dimnames_titles(x)
        if titles is None:
            return _transposed(x)
        # (named dimnames swap with their parts, and stay even when both parts are NULL, R 4.5.3)
        dn = x.attrs["dimnames"]
        out = _transposed(RVector(x.type, x.data, {"dim": x.attrs["dim"]}))
        out.attrs["dimnames"] = RList([dn.data[1], dn.data[0]],
                                      {"names": RVector("character", [dn.attrs["names"].data[1], dn.attrs["names"].data[0]])})
        return out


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
    from .eval import argument_expr
    if any(isinstance(v, RList) for _, v in args):
        from . import dfbind
        if dfbind.has_frame(args):
            return (dfbind.cbind if cols else dfbind.rbind)(sess, call, args)
    parts = []
    for i, (tag, v) in enumerate(args):
        if tag == "deparse.level":
            raise NotSupported("cbind/rbind(deparse.level =)")
        if isinstance(v, RList):
            raise NotSupported("cbind/rbind of lists")
        if v is not NULL:
            if isinstance(v, RVector) and v.attrs and "class" in v.attrs:
                from .dates import numbers
                v = numbers(v)
                if _is_factor(v):
                    # (its codes, under its names: vec/test_85 matrix-and-bind-of-a-factor)
                    v = RVector(v.type, v.data, {"names": v.attrs["names"]} if "names" in v.attrs else None)
            _atomic(v, "cbind/rbind")
        if tag is None:
            e = argument_expr(call.args[i][1])
            if e is None:
                raise NotSupported("cbind/rbind() called by this function")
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
                err = RError("number of %s of matrices must match (see arg %d)" % ("rows" if cols else "columns", k), call)
                # (its own frame on the "Calls:" line, under the caller's name: "Calls: Reduce -> f", R 4.5.3)
                err.frames = ["cbind" if cols else "rbind"]
                raise err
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
            break  # (one warning, for the first of them: vec/test_85 bind-warns-once)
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


# ---------------------------------------------------------------- solve, det, chol, chol2inv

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


def _first_zero_pivot(data, n, a=None):
    """LAPACK's partial-pivoting LU (each column's pivot the first of largest magnitude, the column below it scaled
    by the pivot's reciprocal, as dgetrf2 and _lapack_lu: R's solve(matrix(c(5, 3, 1, 0.6000000000000001), 2)) is
    exactly singular at U[2,2], 3 * (1 / 5) cancelling where 3 / 5 doesn't, #6716): the first column whose pivot
    is exactly 0 (1-based), or 0 when none is.  The engine's unblocked elimination (lu_factors, stopping at the
    first zero pivot): the same pivots, scaling and row updates, natively.  From LU_ND_MIN rows engine/nd's blocked
    LU, several times faster, comes first (#11119's review: the unblocked one on every system cost about 1 s at
    1024 rows), as a screen.  Each LU is the exact one of a matrix within n eps |L| |U| of the scaled a (Higham,
    Accuracy and Stability of Numerical Algorithms, 2nd ed., theorem 9.3), so where the unblocked one has an exact
    zero, this one has a pivot of the size n eps times U's largest entry: 1e-8 leaves a factor above 40,000 over
    that at n = 1000.  A pivot nearer than that (or a NaN or Inf in U) sends the matrix to the unblocked one, which
    decides; one further off never does.  Below LU_ND_MIN the blocked call is the unblocked elimination itself.
    (a: the data as an array, when the caller has it already.)"""
    import math
    import _nplinalg
    import _numpy
    a = _array(data, n, n) if a is None else a
    big = float(_numpy.amax(abs(a)))
    # (the screen on a scaled by a power of 2 to a largest entry in [1, 2): U's largest entry is then the largest of
    # the factors, L's multipliers being at most 1)
    s = a * 2.0 ** (1 - math.frexp(big)[1]) if 0 < big < float("inf") else a
    lu, _, _, info, blocked = _nplinalg.lu_factors(s, False, True, True, False)
    if blocked:
        big = float(_numpy.amax(abs(lu)))
        if all(abs(lu.item(i, i)) > 1e-8 * big for i in range(n)):
            return 0
        info = _nplinalg.lu_factors(a, False, False, True, True)[3]
    return max(0, int(info))


def _norm1(data, n):
    """The 1-norm of a column-ordered n x n matrix: its largest column sum of magnitudes."""
    return max(sum(abs(float(data[j * n + i])) for i in range(n)) for j in range(n))


def solve(sess, call, args):
    """solve(a, b): the solution of a x = b (b a vector or a matrix), or a's inverse; on engine/nd's LU."""
    import math
    import _nplinalg
    a = dict(args)
    _no_linpack(a, call)
    n, data = _square(a["a"], call, "solve.default")
    if n == 0:
        raise _method_error("'a' is 0-diml", call)
    # (tol: the reciprocal condition number below which the system is refused, by default .Machine$double.eps, 2^-52:
    # ?solve; other arguments in ... are ignored, as R ignores them)
    tol = 2.0 ** -52
    if "tol" in a:
        v = a["tol"]
        if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1 and
                v.data[0] is not None and v.data[0] == v.data[0]):
            raise NotSupported("solve(tol =) other than one number")
        tol = float(v.data[0])
    b = a.get("b")
    rn, cn = dimnames(a["a"]) if dims(a["a"]) else (None, None)
    if b is not None:
        if not isinstance(b, RVector) or b.type not in ("logical", "integer", "double"):
            raise NotSupported("solve(b =) of this kind of value")
        _atomic(b, "solve")
        db = dims(b) or (len(b.data), 1)
        if db[0] != n:
            raise _method_error("'b' (%d x %d) must be compatible with 'a' (%d x %d)" % (db[0], db[1], n, n), call)
        if db[1] == 0:
            raise _method_error("no right-hand side in 'b'", call)
        if any(e is None or e != e or e in (float("inf"), float("-inf")) for e in b.data):
            raise NotSupported("solve() with NA, NaN or Inf in b")
    m = n if b is None else (dims(b) or (len(b.data), 1))[1]
    exact = "Lapack routine dgesv: system is exactly singular: U[%d,%d] = 0"

    arrays = []

    def a_array():
        # (a as an array, made once: the zero-pivot check, the inverse and the solve share it)
        if not arrays:
            arrays.append(_array(data, n, n))
        return arrays[0]

    def lapack_lu():
        # (an exactly singular system is an error before tol or b counts: rill-tests/mat/test_8.R,
        # solve-tol-zero-singular-first.  It is a zero on the diagonal of LAPACK's LU, the first one named, where the
        # engine's LU may not meet it, #6716; past _DGECON_MAX by _first_zero_pivot)
        lu = _lapack_lu(data, n) if n <= _DGECON_MAX else None
        k = next((j + 1 for j in range(n) if lu[j][j] == 0), 0) if lu is not None else _first_zero_pivot(data, n, a_array())
        if k:
            raise _method_error(exact % (k, k), call)
        return lu

    def engine_singular(lu, estimate, anorm):
        # (the engine's LU, dividing by its pivots, met a zero that LAPACK's, scaling by their reciprocals,
        # doesn't: R 4.3.3 on LAPACK 3.12 refuses solve(matrix(c(5, 7, 3, 4.2), 2)) with its estimate, and
        # solves it with tol = 0, which is refused here)
        if tol > 0 and estimate:
            rcond = _dgecon(lu, n, anorm)
            if rcond < tol:
                raise _method_error("system is computationally singular: reciprocal condition number = %g" % rcond,
                                    call)
        if tol > 0 and lu is None:
            large_rcond(anorm)
        raise NotSupported("solve() of a nearly singular matrix whose zero pivot LAPACK's LU doesn't meet")

    def large_rcond(anorm):
        # (LAPACK's estimate past _DGECON_MAX, on the engine's elimination.  R's is on another order of the same steps,
        # and near singularity the number is their rounding: refused within a factor 8 of a tol that small, as in
        # diag(65) with a[1:3, 1:3] = c(5, 0, 3, 0, 1, 1, 5, 1, 4 - 14 * 2^-51), 2.07e-16 in R 4.5.3 and above 2^-52 here.
        # A tol that is no rounding is decided by the estimate, but where the two are the same to 9 digits)
        rcond = _large_dgecon(a_array(), n, anorm)
        if rcond is None or (tol / 8 < rcond < 8 * tol if tol < 1e-8 else abs(rcond / tol - 1) < 1e-9):
            raise NotSupported("solve() of a large matrix this near to singular")
        if rcond < tol:
            raise _method_error("system is computationally singular: reciprocal condition number = %g" % rcond, call)

    if tol <= 0 and b is not None:
        # (no reciprocal condition number is below a tol of 0 or less, so R checks only for an exactly singular
        # system: engine/nd's solve alone, with no inverse; the result, a and b as arrays)
        with mem.reserve(n * m, "double", (n * n, "double"), (n * m, "double")):
            lu = lapack_lu()
            try:
                out = _nplinalg.solve(a_array(), _array(b.data, n, m)).T.ravel().tolist()
            except ValueError:
                engine_singular(lu, False, 0.0)
            if dims(b) is None:
                return RVector("double", out, {"names": cn} if cn is not None else None)
            return _make("double", out, n, m, cn, dimnames(b)[1])
    # (the result; a as an array, its inverse, which the condition check needs even with b, and b as an array)
    with mem.reserve(n * m, "double", (n * n, "double"), (n * n, "double"), (n * m, "double")):
        lu = lapack_lu()
        anorm = _norm1(data, n)
        # (the estimate is a number only for a finite LU, or for an a whose 1-norm overflows, where it is 0)
        estimate = lu is not None and (anorm > _DBL_MAX or all(math.isfinite(e) for row in lu for e in row[:n]))
        try:
            inv = _nplinalg.inv(a_array()).T.ravel().tolist()
        except ValueError:
            engine_singular(lu, estimate, anorm)
        # (R refuses a system whose reciprocal condition number, in the 1-norm, is below tol: rill-tests/mat/)
        # (a matrix whose 1-norm is below the smallest normal double has reciprocal condition number 0, as
        # R 4.5.3's estimate gives it: solve(matrix(2.2e-308)) is singular, solve(matrix(2.3e-308)) is not)
        if tol > 0 and estimate:
            # (R's number: LAPACK's estimate on the LU, rill-tests/mat/: solve(diag(2.3e-308, 2)) is singular with 0,
            # solve(diag(4.5e-308, 2)) solves; an inverse that overflows is singular unless tol is below the estimate)
            rcond = _dgecon(lu, n, anorm)
        else:
            # (also where the reference LU of a finite matrix overflows: R's BLAS, adding in another order, can stay
            # finite where it doesn't, and the estimate on an infinite U would be NaN, which passes any tol)
            rcond = 0.0 if anorm < 2.2250738585072014e-308 else 1.0 / (anorm * _norm1(inv, n))
            if n > _DGECON_MAX and tol > 0:
                # (first that number, 1 / (|a| |inv(a)|) in the 1-norm.  LAPACK's estimate of |inv(a)| is |inv(a) x| for
                # an x of 1-norm 1, never above it but for rounding (Higham, "FORTRAN codes for estimating the one-norm of
                # a real or complex matrix", ACM Trans. Math. Softw. 14 (1988), 381-396): a system 8 times over tol is
                # accepted, any other decided by the estimate.  Of a matrix below 1e-300 R 4.5.3's estimate
                # underflows: solve(diag(1e-307, 65)) is singular to it, solve(diag(1e-300, 65)) isn't)
                if anorm < 1e-300:
                    raise NotSupported("solve() of a large matrix with entries this small")
                # (an inverse with an NaN has no norm)
                finite = all(math.isfinite(e) for e in inv)
                if not (finite and 8 * tol <= rcond < math.inf):
                    large_rcond(anorm)
                    if not finite and b is None:
                        raise NotSupported("solve() of a large matrix whose inverse overflows")
                    rcond = tol
        if tol <= 0:
            return _make("double", inv, n, n, cn, rn)
        if rcond < tol:
            raise _method_error("system is computationally singular: reciprocal condition number = %g" % rcond, call)
        if b is None:
            out = inv
        else:
            out = _nplinalg.solve(a_array(), _array(b.data, n, m)).T.ravel().tolist()
        if b is None:
            return _make("double", out, n, n, cn, rn)
        if dims(b) is None:
            return RVector("double", out, {"names": cn} if cn is not None else None)
        return _make("double", out, n, m, cn, dimnames(b)[1])


# ---------------------------------------------------------------- LAPACK's condition estimate
# Ported from LAPACK 3.12.0 (Reference-LAPACK, modified BSD licence; Copyright (c) 1992-2023 The University of
# Tennessee and The University of Tennessee Research Foundation, (c) 2000-2023 The University of California
# Berkeley, (c) 2006-2023 The University of Colorado Denver; NOTICE.md): DGECON, DLACN2, DLATRS and DRSCL, and
# DGETRF2 in _lapack_lu. R's solve() compares their estimate of the reciprocal condition number with tol, and
# prints it. Where R's LAPACK predates 3.12's DGECON (an infinite 1-norm), Rill follows 3.12 (#3671).

# (the size up to which solve() takes LAPACK's estimate at once, its LU in Python: a matter of time only, solve())
_DGECON_MAX = 64
_SFMIN = 2.0 ** -1022
_EPS = 2.0 ** -52
_DBL_MAX = 1.7976931348623157e308


def _idamax(x, lo=0, hi=None):
    """The index of the first largest |x[i]| for lo <= i < hi (IDAMAX; a NaN never wins after the first)."""
    hi = len(x) if hi is None else hi
    best, dmax = lo, abs(x[lo])
    for i in range(lo + 1, hi):
        if abs(x[i]) > dmax:
            best, dmax = i, abs(x[i])
    return best


def _dscal(x, s):
    for i in range(len(x)):
        x[i] *= s


def _drscl(x, sa):
    """x / sa, by steps that neither overflow nor underflow (DRSCL)."""
    small, big = _SFMIN, 1.0 / _SFMIN
    cden, cnum = sa, 1.0
    while True:
        cden1, cnum1 = cden * small, cnum / big
        if abs(cden1) > abs(cnum) and cnum != 0:
            mul, done, cden = small, False, cden1
        elif abs(cnum1) > abs(cden):
            mul, done, cnum = big, False, cnum1
        else:
            mul, done = cnum / cden, True
        _dscal(x, mul)
        if done:
            return


def _dtrsv(a, n, upper, trans, unit, x):
    if not trans:
        order = range(n - 1, -1, -1) if upper else range(n)
        for j in order:
            if x[j] != 0:
                if not unit:
                    x[j] /= a[j][j]
                t = x[j]
                for i in (range(j - 1, -1, -1) if upper else range(j + 1, n)):
                    x[i] -= t * a[i][j]
    else:
        order = range(n) if upper else range(n - 1, -1, -1)
        for j in order:
            t = x[j]
            for i in (range(j) if upper else range(n - 1, j, -1)):
                t -= a[i][j] * x[i]
            if not unit:
                t /= a[j][j]
            x[j] = t


def _dlatrs(a, n, upper, trans, unit, x, cnorm):
    """Solves the triangular system in place, scaling to avoid overflow; returns the scale (DLATRS). cnorm holds
    the columns' off-diagonal 1-norms (NORMIN = 'Y')."""
    smlnum = _SFMIN / _EPS
    bignum = 1.0 / smlnum
    scale = 1.0
    imax = _idamax(cnorm)
    tmax = cnorm[imax]
    if tmax <= bignum:
        tscal = 1.0
    elif tmax <= _DBL_MAX:
        tscal = 1.0 / (smlnum * tmax)
        _dscal(cnorm, tscal)
    else:
        # (a column norm overflowed: the largest off-diagonal entry instead, the overflowed norms summed again
        # already scaled; an infinite entry leaves the solve to the BLAS, Inf and NaN propagating)
        tmax = 0.0
        for j in range(n):
            for i in (range(j) if upper else range(j + 1, n)):
                tmax = max(abs(a[i][j]), tmax)
        if tmax > _DBL_MAX:
            _dtrsv(a, n, upper, trans, unit, x)
            return 1.0
        tscal = 1.0 / (smlnum * tmax)
        for j in range(n):
            if cnorm[j] <= _DBL_MAX:
                cnorm[j] *= tscal
            else:
                c = 0.0
                for i in (range(j) if upper else range(j + 1, n)):
                    c += tscal * abs(a[i][j])
                cnorm[j] = c
    xmax = abs(x[_idamax(x)])
    xbnd = xmax
    if not trans:
        jorder = list(range(n - 1, -1, -1)) if upper else list(range(n))
    else:
        jorder = list(range(n)) if upper else list(range(n - 1, -1, -1))
    if tscal != 1.0:
        grow = 0.0
    elif not trans:
        if not unit:
            grow = 1.0 / max(xbnd, smlnum)
            xbnd = grow
            for j in jorder:
                if grow <= smlnum:
                    break
                tjj = abs(a[j][j])
                xbnd = min(xbnd, min(1.0, tjj) * grow)
                if tjj + cnorm[j] >= smlnum:
                    grow = grow * (tjj / (tjj + cnorm[j]))
                else:
                    grow = 0.0
            else:
                grow = xbnd
        else:
            grow = min(1.0, 1.0 / max(xbnd, smlnum))
            for j in jorder:
                if grow <= smlnum:
                    break
                grow = grow * (1.0 / (1.0 + cnorm[j]))
    else:
        if not unit:
            grow = 1.0 / max(xbnd, smlnum)
            xbnd = grow
            for j in jorder:
                if grow <= smlnum:
                    break
                xj = 1.0 + cnorm[j]
                grow = min(grow, xbnd / xj)
                tjj = abs(a[j][j])
                if xj > tjj:
                    xbnd = xbnd * (tjj / xj)
            else:
                grow = min(grow, xbnd)
        else:
            grow = min(1.0, 1.0 / max(xbnd, smlnum))
            for j in jorder:
                if grow <= smlnum:
                    break
                grow = grow / (1.0 + cnorm[j])
    if grow * tscal > smlnum:
        _dtrsv(a, n, upper, trans, unit, x)
    else:
        if xmax > bignum:
            scale = bignum / xmax
            _dscal(x, scale)
            xmax = bignum
        if not trans:
            for j in jorder:
                xj = abs(x[j])
                skip = False
                if not unit:
                    tjjs = a[j][j] * tscal
                else:
                    tjjs = tscal
                    skip = tscal == 1.0
                if not skip:
                    tjj = abs(tjjs)
                    if tjj > smlnum:
                        if tjj < 1.0 and xj > tjj * bignum:
                            rec = 1.0 / xj
                            _dscal(x, rec)
                            scale *= rec
                            xmax *= rec
                        x[j] = x[j] / tjjs
                        xj = abs(x[j])
                    elif tjj > 0.0:
                        if xj > tjj * bignum:
                            rec = (tjj * bignum) / xj
                            if cnorm[j] > 1.0:
                                rec = rec / cnorm[j]
                            _dscal(x, rec)
                            scale *= rec
                            xmax *= rec
                        x[j] = x[j] / tjjs
                        xj = abs(x[j])
                    else:
                        for i in range(n):
                            x[i] = 0.0
                        x[j] = 1.0
                        xj = 1.0
                        scale = 0.0
                        xmax = 0.0
                if xj > 1.0:
                    rec = 1.0 / xj
                    if cnorm[j] > (bignum - xmax) * rec:
                        rec *= 0.5
                        _dscal(x, rec)
                        scale *= rec
                elif xj * cnorm[j] > bignum - xmax:
                    _dscal(x, 0.5)
                    scale *= 0.5
                if upper:
                    if j > 0:
                        t = -x[j] * tscal
                        for i in range(j):
                            x[i] += t * a[i][j]
                        xmax = abs(x[_idamax(x, 0, j)])
                else:
                    if j < n - 1:
                        t = -x[j] * tscal
                        for i in range(j + 1, n):
                            x[i] += t * a[i][j]
                        xmax = abs(x[_idamax(x, j + 1, n)])
        else:
            for j in jorder:
                xj = abs(x[j])
                uscal = tscal
                rec = 1.0 / max(xmax, 1.0)
                tjjs = None
                if cnorm[j] > (bignum - xj) * rec:
                    rec *= 0.5
                    tjjs = a[j][j] * tscal if not unit else tscal
                    tjj = abs(tjjs)
                    if tjj > 1.0:
                        rec = min(1.0, rec * tjj)
                        uscal = uscal / tjjs
                    if rec < 1.0:
                        _dscal(x, rec)
                        scale *= rec
                        xmax *= rec
                sumj = 0.0
                rows = range(j) if upper else range(j + 1, n)
                if uscal == 1.0:
                    for i in rows:
                        sumj += a[i][j] * x[i]
                else:
                    for i in rows:
                        sumj += (a[i][j] * uscal) * x[i]
                if uscal == tscal:
                    x[j] = x[j] - sumj
                    xj = abs(x[j])
                    skip = False
                    if not unit:
                        tjjs = a[j][j] * tscal
                    else:
                        tjjs = tscal
                        skip = tscal == 1.0
                    if not skip:
                        tjj = abs(tjjs)
                        if tjj > smlnum:
                            if tjj < 1.0 and xj > tjj * bignum:
                                rec = 1.0 / xj
                                _dscal(x, rec)
                                scale *= rec
                                xmax *= rec
                            x[j] = x[j] / tjjs
                        elif tjj > 0.0:
                            if xj > tjj * bignum:
                                rec = (tjj * bignum) / xj
                                _dscal(x, rec)
                                scale *= rec
                                xmax *= rec
                            x[j] = x[j] / tjjs
                        else:
                            for i in range(n):
                                x[i] = 0.0
                            x[j] = 1.0
                            scale = 0.0
                            xmax = 0.0
                else:
                    x[j] = x[j] / tjjs - sumj
                xmax = max(xmax, abs(x[j]))
        scale = scale / tscal
    if tscal != 1.0:
        _dscal(cnorm, 1.0 / tscal)
    return scale


def _large_dgecon(a, n, anorm):
    """_dgecon on the engine's elimination of the array a (lu_factors: LAPACK's pivots, scaling and updates), or None
    where that isn't finite or the estimate isn't a number."""
    import _nplinalg
    import _numpy
    # (the factors as an array and as rows, and the estimate's vectors)
    with mem.reserve(n * n, "double", (n * n, "double"), (n * n, "double"), (4 * n, "double")):
        lu = _nplinalg.lu_factors(a, False, False, False, False)[0]
        if not bool(_numpy.all(_numpy.u_isfinite(lu))):
            return None
        rcond = _dgecon(lu.tolist(), n, anorm)
        return rcond if rcond == rcond else None


def _dgecon(a, n, anorm):
    """LAPACK's estimate of the reciprocal condition number in the 1-norm from the LU a (DGECON with DLACN2)."""
    import math
    if n == 0:
        return 1.0
    if anorm == 0 or anorm > _DBL_MAX:
        return 0.0
    smlnum = _SFMIN
    # (the columns' off-diagonal 1-norms of L and U, computed once: NORMIN 'N' on the first calls)
    cl = [sum(abs(a[i][j]) for i in range(j + 1, n)) for j in range(n)]
    cu = [sum(abs(a[i][j]) for i in range(j)) for j in range(n)]
    x = [1.0 / n] * n
    v = [0.0] * n
    isgn = [0] * n
    est = 0.0
    kase, state = 1, 1
    jcur = iters = 0
    ainvnm = 0.0
    while True:
        # (apply inv(A) for kase 1, inv(A**T) for kase 2, scaled)
        if kase == 1:
            sl = _dlatrs(a, n, False, False, True, x, cl)
            su = _dlatrs(a, n, True, False, False, x, cu)
        else:
            su = _dlatrs(a, n, True, True, False, x, cu)
            sl = _dlatrs(a, n, False, True, True, x, cl)
        sc = sl * su
        if sc != 1.0:
            ix = _idamax(x)
            if sc < abs(x[ix]) * smlnum or sc == 0.0:
                return 0.0
            _drscl(x, sc)
        # (DLACN2's next step)
        if state == 1:
            if n == 1:
                v[0] = x[0]
                ainvnm = abs(v[0])
                break
            est = sum(abs(e) for e in x)
            for i in range(n):
                x[i] = 1.0 if x[i] >= 0 else -1.0
                isgn[i] = int(x[i])
            kase, state = 2, 2
            continue
        if state == 2:
            jcur, iters = _idamax(x), 2
        elif state == 3:
            v[:] = x
            estold = est
            est = sum(abs(e) for e in v)
            if all((1 if e >= 0 else -1) == isgn[i] for i, e in enumerate(x)) or est <= estold:
                state = 120
            else:
                for i in range(n):
                    x[i] = 1.0 if x[i] >= 0 else -1.0
                    isgn[i] = int(x[i])
                kase, state = 2, 4
                continue
        elif state == 4:
            jlast = jcur
            jcur = _idamax(x)
            if x[jlast] != abs(x[jcur]) and iters < 5:
                iters += 1
                state = 2
            else:
                state = 120
        elif state == 5:
            temp = 2.0 * (sum(abs(e) for e in x) / (3 * n))
            if temp > est:
                v[:] = x
                est = temp
            ainvnm = est
            break
        if state == 2:
            for i in range(n):
                x[i] = 0.0
            x[jcur] = 1.0
            kase, state = 1, 3
            continue
        if state == 120:
            alt = 1.0
            for i in range(n):
                x[i] = alt * (1.0 + i / (n - 1))
                alt = -alt
            kase, state = 1, 5
            continue
    if n == 1:
        ainvnm = abs(v[0])
    return (1.0 / ainvnm) / anorm if ainvnm != 0 else 0.0


def _lapack_lu(data, n):
    """The LU of the n x n column-ordered data by LAPACK's recursive LU (dgetrf2: halves of the columns, the first
    largest pivot, the column below scaled by the pivot's reciprocal): its rows, L below the diagonal and U on and
    above it, each with the original row's index appended."""
    a = [[float(data[j * n + i]) for j in range(n)] + [i] for i in range(n)]

    def lu(r0, c0, m, k):
        if m == 1 or k == 1:
            if m == 1:
                return
            best = max(range(r0, r0 + m), key=lambda i: (abs(a[i][c0]), -i))
            if a[best][c0] != 0:
                a[r0], a[best] = a[best], a[r0]
                p = a[r0][c0]
                if abs(p) >= 2.2250738585072014e-308:
                    rp = 1.0 / p
                    for i in range(r0 + 1, r0 + m):
                        a[i][c0] *= rp
                else:
                    for i in range(r0 + 1, r0 + m):
                        a[i][c0] /= p
            return
        k1 = min(m, k) // 2
        lu(r0, c0, m, k1)
        for j in range(c0 + k1, c0 + k):
            for i in range(r0, r0 + k1):
                s = a[i][j]
                for q in range(r0, i):
                    s -= a[i][q] * a[q][j]
                a[i][j] = s
        for j in range(c0 + k1, c0 + k):
            for q in range(r0, r0 + k1):
                t = a[q][j]
                if t:
                    for i in range(r0 + k1, r0 + m):
                        a[i][j] -= t * a[i][q]
        lu(r0 + k1, c0 + k1, m - k1, k - k1)

    lu(0, 0, n, n)
    return a


# (the size up to which det() takes LAPACK's own order for a zero or overflowing determinant, in Python: a matter of
# time only)
_LAPACK_DET_MAX = 64


def _lapack_det(data, n):
    """The determinant by LAPACK's elimination, its modulus summed in logs and exponentiated (det()): up to
    _LAPACK_DET_MAX by _lapack_lu, past it by the engine's lu_factors (LAPACK's pivots, scaling by the pivot's
    reciprocal and updates).  R 4.5.3's det(matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2)) is
    -2.337001075320916e+307 where dividing by the pivot overflows.  NaN where rounding decides between 0 and Inf."""
    import math
    if n <= _LAPACK_DET_MAX:
        a = _lapack_lu(data, n)
        sign, seen, perm, pivots = 1, [False] * n, [row[n] for row in a], [a[i][i] for i in range(n)]
        # (the permutation's sign: each cycle of even length turns it)
        for start in range(n):
            j, length = start, 0
            while not seen[j]:
                seen[j], j, length = True, perm[j], length + 1
            if length and length % 2 == 0:
                sign = -sign
    else:
        import _nplinalg
        d, _, sign, info, _ = _nplinalg.lu_factors(_array(data, n, n), False, False, True, True)
        if info:
            # (a zero pivot; an entry that isn't finite, info -1, is refused by _square before)
            return 0.0
        pivots = d.tolist()
    logmod = 0.0
    for e in pivots:
        if e == 0:
            return 0.0
        if e < 0:
            sign = -sign
        logmod += math.log(abs(e))
    try:
        return sign * math.exp(logmod)
    except OverflowError:
        # (a pivot within n 2^-52 of its column's largest entry is the elimination's rounding (the size of its backward
        # error: Higham, "Accuracy and Stability of Numerical Algorithms", 2nd ed., SIAM 2002, theorem 9.3): then the
        # product is as much 0 as infinite)
        if any(abs(e) <= n * 2.0 ** -52 * max(abs(v) for v in data[j * n:j * n + n]) for j, e in enumerate(pivots)):
            return math.nan
        return sign * math.inf


def preflight_det(call, plan):
    """det(x, logarithm = ...): R's duplicate-argument error from determinant(), before x or any argument is
    evaluated (R 4.5.3: det({ cat("forced"); matrix(1) }, logarithm = FALSE) prints nothing)."""
    if any(formal is None and name == "logarithm" for (name, _), formal in zip(call.args, plan or [])):
        err = RError('formal argument "logarithm" matched by multiple actual arguments',
                     PLAIN)
        err.frames = ["det"]
        raise err


def det(sess, call, args):
    """det(x): sign times exp of the log modulus, the two parts ?det gives of determinant(x, logarithm = TRUE); the
    product of the pivots has other last digits (rill-tests/mat/test_12.R, det-by-logarithm)."""
    import math
    import _nplinalg
    # (det(x, ...) passes its dots to determinant(x, logarithm = TRUE, ...), which ignores them, never forced; a
    # second logarithm is preflight_det's error)
    x = dict(args)["x"]
    if isinstance(x, RVector) and dims(x) is not None and dims(x)[0] != dims(x)[1]:
        raise RError("'x' must be a square matrix", PLAIN)
    if dims(x) is None:
        raise NotSupported("det() of a vector")
    n, data = _square(x, PLAIN, "determinant.matrix")
    if n == 0:
        return RVector("double", [1.0])
    # (x as an array, and the factorization's own copy of it)
    with mem.reserve(1, "double", (n * n, "double"), (n * n, "double")):
        sign, logdet = _nplinalg.slogdet(_array(data, n, n))
        # (a modulus past the largest double is Inf, as R's exp() gives it)
        try:
            mod = math.exp(float(logdet)) if sign else 0.0
        except OverflowError:
            mod = float("inf")
        if not sign or mod == float("inf"):
            # (an exact zero pivot or an overflowing modulus can come of the factorization's own rounding: then the
            # LU as LAPACK orders it, R 4.5.3: det(t(matrix(c(1, 1e17, 1, 0, 1, 0, 0, 1e75, 1), 3))) is 1, not 0;
            # the untransposed matrix is 1 in R only by OpenBLAS's order, and 0 here: a known difference)
            other = _lapack_det(data, n)
            if other != other or (other == 0) != (mod == 0) and math.inf in (mod, abs(other)):
                # (0 by one order of the steps and infinite by another: only their rounding decides, and R's order is
                # its BLAS's: rill-tests/mat/test_12.R, det-zero-or-infinite-refused)
                raise NotSupported("det() of a matrix this near to singular with entries this large")
            return RVector("double", [other])
        return RVector("double", [float(sign) * mod])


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


def chol2inv(sess, call, args):
    """chol2inv(x, size): the inverse of t(R) %*% R, R the leading size x size block of x's upper triangle (size
    ncol(x) by default; a vector is one column)."""
    import _numpy
    a = dict(args)
    x = a["x"]
    _no_linpack(a, call, method=False)
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double"):
        raise NotSupported("chol2inv() of this kind of value")
    _atomic(x, "chol2inv")
    nr, nc = dims(x) or (len(x.data), 1)
    size = nc
    if "size" in a:
        # (as.integer of its first element, R 4.5.3: "1.9" is 1, 1+1i is 1 with its warning; a NaN part, text
        # that isn't a number and a value past the integer range are NA, with as.integer's warnings)
        from .base import _integer_scalar
        e, warning = _integer_scalar(a["size"])
        if warning:
            sess.warn(warning, call)
        size = 0 if e is None else e
    if size <= 0:
        raise RError("'size' argument must be a positive integer", call)
    if size > nc:
        raise RError("'size' cannot exceed ncol(x) = %d" % nc, call)
    if size > nr:
        raise RError("'size' cannot exceed nrow(x) = %d" % nr, call)
    k = size
    # (the result; the block's copy; R's inverse and its array; their product's.  Inverting R, not t(R) %*% R,
    # keeps an ill-conditioned but nonsingular factor finite, as LAPACK's inverse from the factor does)
    with mem.reserve(k * k, "double", (k * k, "double"), (k * k, "double"), (k * k, "double")):
        block = [x.data[j * nr + i] for j in range(k) for i in range(k)]
        # (only the upper triangle is R: what is below the diagonal is never read, NA included, R 4.5.3)
        if any(e is None or e != e or e in (float("inf"), float("-inf"))
               for j in range(k) for e in block[j * k:j * k + j + 1]):
            raise NotSupported("chol2inv of a matrix with NA, NaN or Inf")
        for i in range(k):
            if block[i * k + i] == 0:
                raise RError("element (%d, %d) is zero, so the inverse cannot be computed" % (i + 1, i + 1), call)
        if k <= CHOL2INV_LAPACK:
            u = [[float(block[j * k + i]) if j >= i else 0.0 for j in range(k)] for i in range(k)]
            out = _lapack_chol2inv(u, k)
        else:
            # (the inverse of t(R) %*% R is inv(R) %*% t(inv(R)): (AB)^-1 = B^-1 A^-1)
            w = _upper_inverse([float(block[j * k + i]) if i <= j else 0.0 for j in range(k) for i in range(k)], k)
            out = _numpy.matmul(w, w.T).T.ravel().tolist()
        return _make("double", out, k, k)


# (up to this many columns chol2inv takes LAPACK's unblocked order, as dtrtri.f and dlauum.f do up to their block size,
# 64 (ilaenv.f), so that where a result overflows the same Inf and NaN come out, an Inf meeting a zero or not by the order
# (rill-tests/mat/test_6.R, chol2inv-mixed-scale-overflow).  Finite digits: R's BLAS adds in an order that depends on the
# processor.  Of 600 random factors of 2 to 12 columns 375 are the recording machine's R 4.5.3 to the last bit; an entry
# that cancels to rounding can be another small number, or 0, on another machine (test_12.R, chol2inv-digits,
# chol2inv-cancelled-entry; design/rill.md).  Past it the runtime's upper_inverse (engine/nd's trinv) and a product, the
# last digits its own)
CHOL2INV_LAPACK = 64


def _upper_inverse(data, k):
    """inv(R) for the k x k upper triangular R (column-major floats, zero below the diagonal, finite, no zero on the
    diagonal: checked by the caller), as an array, on the runtime's upper_inverse.  Memory decides only whether it
    runs: past the runtime's limit it is Rill's allocation error."""
    import _memguard
    import _nplinalg
    try:
        w = _nplinalg.upper_inverse(_array(data, k, k))
    except _memguard.SagebrushMemoryError:
        raise
    except MemoryError as e:
        err = _memguard.SagebrushMemoryError(str(e), "A %d x %d matrix" % (k, k), 32 * k * k, 0, "one array",
                                             fixed=True)
        err.r_bytes = 8 * k * k
        raise err from None
    if w is None:
        # (an Inf, NaN or zero diagonal element, refused before: never reached)
        raise NotSupported("chol2inv of this factor")
    return w


def _lapack_chol2inv(u, k):
    """inv(R) %*% t(inv(R)) for an upper triangular R in LAPACK's reference order (ported from LAPACK 3.12.0, dtrti2.f
    then dlauu2.f, with the reference BLAS's loops, dtrmv.f and dgemv.f; NOTICE.md), column-major."""
    a = [row[:] for row in u]
    for j in range(k):
        a[j][j] = 1.0 / a[j][j]
        ajj = -a[j][j]
        for jj in range(j):
            temp = a[jj][j]
            for i in range(jj):
                a[i][j] = a[i][j] + temp * a[i][jj]
            a[jj][j] = a[jj][j] * a[jj][jj]
        for i in range(j):
            a[i][j] = ajj * a[i][j]
    for i in range(k):
        aii = a[i][i]
        if i < k - 1:
            s = 0.0
            for c in range(i, k):
                s = s + a[i][c] * a[i][c]
            a[i][i] = s
            for r in range(i):
                a[r][i] = aii * a[r][i]
            for c in range(i + 1, k):
                temp = a[i][c]
                for r in range(i):
                    a[r][i] = a[r][i] + temp * a[r][c]
        else:
            for r in range(i + 1):
                a[r][i] = aii * a[r][i]
    return [a[min(i, j)][max(i, j)] for j in range(k) for i in range(k)]


# ---------------------------------------------------------------- diag, outer

def _names_flag(v):
    """diag(names =) read as R's if (names) reads it where that succeeds: TRUE or FALSE, a number (nonzero is
    true), or a string R reads as logical.  Where R's if () errors (NA, length 0 or more than 1, another string),
    Rill refuses in words: it doesn't evaluate if () yet."""
    if isinstance(v, RVector) and len(v.data) == 1 and v.data[0] is not None:
        e = v.data[0]
        if v.type in ("logical", "integer", "double") and e == e:
            return bool(e)
        if v.type == "character":
            if e in ("TRUE", "true", "T", "True"):
                return True
            if e in ("FALSE", "false", "F", "False"):
                return False
    raise NotSupported("diag(names =) other than one TRUE, FALSE or number")


def diag(sess, call, args):
    """diag(x, nrow, ncol, names): a matrix's diagonal, an identity, or a matrix with x on its diagonal."""
    a = dict(args)
    x = a.get("x")
    if x is NULL:
        x = RVector("double", [])
    if x is not None and dims(x) is not None:
        _atomic(x, "diag()")
        if "nrow" in a or "ncol" in a:
            raise RError("'nrow' or 'ncol' cannot be specified when 'x' is a matrix", call)
        nr, nc = dims(x)
        m = min(nr, nc)
        # (names from the dimnames when the row and column names agree along the diagonal, unless names is false;
        # reserved whenever both exist, so the names are compared after admission)
        keep = _names_flag(a["names"]) if "names" in a else True
        rn, cn = dimnames(x)
        maybe = keep and rn is not None and cn is not None
        with mem.reserve(m, x.type, *([(m, "character")] if maybe else [])):
            named = maybe and all(rn.data[i] == cn.data[i] for i in range(m))
            names = RVector("character", [rn.data[i] for i in range(m)]) if named else None
            return RVector(x.type, [x.data[i * nr + i] for i in range(m)], {"names": names} if named else None)
    def extent(name):
        # (coerced as matrix() coerces its extents: R's errors and warning for NA, NaN, infinite or negative)
        return _extent(sess, a[name], name, call, "diag")
    if x is None:
        if "nrow" not in a:
            raise RError('argument "nrow" is missing, with no default', call)
        vals, t = [1.0], "double"
        nr = extent("nrow")
    else:
        if not isinstance(x, RVector):
            raise NotSupported("diag() of this kind of value")
        _atomic(x, "diag()")
        if len(x.data) == 1 and "nrow" not in a and "ncol" not in a:
            if x.type == "complex":
                raise NotSupported("diag() of a complex size")
            # (diag(n): an n x n identity, n coerced as the rows' extent)
            nr, vals, t = _extent(sess, x, "nrow", call, "diag"), [1.0], "double"
        else:
            vals, t = x.data, x.type
            nr = extent("nrow") if "nrow" in a else len(vals)
    nc = extent("ncol") if "ncol" in a else nr
    k = min(nr, nc)
    if not vals and k:
        raise RError("'x' must have positive length", call)
    zero = {"logical": False, "integer": 0, "double": 0.0, "complex": 0j}.get(t)
    if zero is None:
        raise NotSupported("diag() of this type")
    with mem.reserve(nr * nc, t):
        out = [zero] * (nr * nc)
        for i in range(k):
            out[i * nr + i] = vals[i % len(vals)]
        return _make(t, out, nr, nc)


# (the operators that take no further arguments, R 4.5.3: outer(1:2, 1:2, "+", 1) is "operator needs one or two
# arguments")
OPERATORS = ("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|")


def _in_outer(err):
    """An error from inside outer() lists it first on Rscript's "Calls:" line."""
    if not err.frames or err.frames[0] != "outer":
        err.frames = ["outer"] + list(err.frames or [])
    return err


def outer(sess, call, args, whole={}):
    """outer(X, Y, FUN = "*", ...), as ?outer describes it: "*" as as.vector(X) %*% t(as.vector(Y));
    any other FUN, a function's name (match.fun), on X and Y each extended to the product of their lengths, with
    the extra arguments; the result's dim c(length(X), length(Y)), its dimnames the operands' names; an array's or a
    table's dim and dimnames instead of its length and names.
    whole: the arrays without elements among the operands, which the program's own function gets as they are."""
    if any(k in ("X", "Y") and isinstance(v, RVector) and v.attrs and "dim" in v.attrs for k, v in args):
        return _outer_arrays(sess, call, args)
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
    if isinstance(fun, RBuiltin) and fun.name == "eigen":
        # (an error tryCatch() catches: mat/test_21.R eigen-outer-result-length. Before the
        # operands are checked, FUN runs or anything is forced, outer() behaves as on track/r, where the missing
        # eigen was an error tryCatch() catches; #3593)
        raise _in_outer(RError("Sagebrush's R doesn't support outer(FUN = eigen) yet", call))
    if fun is None or fun is MISSING:
        fun = RVector("character", ["*"])
    if isinstance(fun, RVector) and fun.type == "character" and (len(fun.data) == 1 and list(fun.data) == [None]):
        raise _in_outer(RError("missing value where TRUE/FALSE needed", PLAIN))
    if isinstance(fun, RVector) and fun.type == "character" and len(fun.data) != 1:
        # (a character FUN of another length: sum <- c("a", "b"); outer(1, 2, sum) is an error, R 4.5.3)
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(fun.data) if fun.data
                     else "missing value where TRUE/FALSE needed", PLAIN)
    star = isinstance(fun, RVector) and fun.type == "character" and (len(fun.data) == 1 and list(fun.data) == ["*"])
    if star and extra:
        raise RError('using ... with FUN = "*" is an error', call)
    if star and any(isinstance(v, RVector) and v.attrs and "class" in v.attrs for v in (x, y)):
        # (as.vector() of each: a Date's or time difference's numbers, a plain matrix, R 4.5.3)
        from .dates import numbers
        x, y = numbers(x), numbers(y)
    bare = False
    for v in (y, x):
        if v is not NULL and not isinstance(v, RVector):
            if not star and isinstance(v, (RClosure, RBuiltin, Lang, Sym, REnv)) and isinstance(
                    _match_fun(sess, fun, _written_fun(sess, call)), RClosure):
                # (FUN is found first, then Y and then X must be a vector: apply/test_42.R outer-not-a-vector)
                from .base import typeof_
                from .envs import env_length
                if isinstance(v, REnv) and not env_length(sess, v).data[0]:
                    # (no error of its own, so X is still looked at: apply/test_42.R outer-empty-environment)
                    bare = True
                    continue
                raise _in_outer(RError("attempt to replicate an object of type '%s'" % typeof_(sess, call, [("x", v)]).data[0],
                                       PLAIN))
            raise NotSupported("outer() of this kind of value")
        if v is not NULL and dims(v) is not None:
            raise NotSupported("outer() of matrices (an array result)")
    if bare:
        # (R 4.5.3 calls the function with the environment)
        raise NotSupported("outer() of an environment without variables")
    xs = RVector("logical", []) if x is NULL else x
    ys = RVector("logical", []) if y is NULL else y
    nx, ny = len(xs.data), len(ys.data)
    xn, yn = _names_of(xs), _names_of(ys)
    if star:
        return _outer_product(sess, x, y, xs, ys, nx, ny, xn, yn)
    name = _match_fun(sess, fun, _written_fun(sess, call))
    if isinstance(name, RClosure):
        from .eval import Callback
        return Callback(_outer_closure(sess, name, x, y, xs, ys, extra, xn, yn, whole), frame_call=call)
    if name == "eigen":
        # ("eigen" by name is refused where track/r, which lacked it, refused it)
        raise NotSupported('outer(FUN = "eigen")')
    if name in ("print", "format", "summary") and sess.has_shown(name):
        from .s3 import refuse_fun
        if any(k in ("x", "object") for k, _ in extra):
            raise NotSupported("outer(FUN = %s) with this argument and a method of the program's own" % name)
        # (FUN's first argument is X's)
        refuse_fun(sess, "outer", name, (xs,))
    f = sess.function(name, call)
    # (X repeated as a whole, Y element by element; a factor stays one, names don't survive)
    keep = lambda v: {k: a for k, a in v.attrs.items() if k != "names"} if v.attrs else None
    # (both extended operands are held while FUN runs, so their reservation stays open around FUN's own)
    with mem.reserve(nx * ny, xs.type, (nx * ny, ys.type)):
        xr = RVector(xs.type, [xs.data[i] for j in range(ny) for i in range(nx)], keep(xs))
        yr = RVector(ys.type, [ys.data[j] for j in range(ny) for i in range(nx)], keep(ys))
        return _outer_apply(sess, f, name, call, x, y, xr, yr, extra, nx, ny, xn, yn)


# (R's primitives among the builtins that declare a closure's formals for matching: no frame of their own, so an
# error inside outer() is under "outer" alone, R 4.5.3)
PRIMITIVE_SUMMARIES = frozenset(("sum", "prod", "min", "max", "range"))


# (outer()'s ... in the call it applies FUN under)
DOTS = Sym("...")


def _outer_arrays(sess, call, args):
    """outer() with an array or a table among its operands: their elements' product under dim(X), dim(Y)."""
    from .access import names_or_1d
    dims_, labels, titles, plain, titled, kept, whole = [], [], [], [], False, False, {}
    for name, v in sorted(args, key=lambda a: a[0] != "X"):
        if name not in ("X", "Y"):
            continue
        classed = isinstance(v, RVector) and v.attrs and "class" in v.attrs and "table" not in v.attrs["class"].data
        if not isinstance(v, RVector) or classed and "dim" in v.attrs:
            raise NotSupported("outer() of an array and this kind of value")
        attrs = v.attrs or {}
        if "dim" in attrs:
            dn = attrs.get("dimnames")
            own = dn.attrs["names"].data if dn is not None and dn.attrs and "names" in dn.attrs else None
            dims_ += attrs["dim"].data
            labels += [NULL if n is NULL or not n.data else n for n in dn.data] if dn is not None else [NULL] * len(attrs["dim"].data)
            titles += own or [""] * len(attrs["dim"].data)
            titled = titled or own is not None
            kept = kept or dn is not None
            if not v.data:
                whole[name] = v
        else:
            dims_.append(len(v.data))
            # (names without elements leave no labels, but dimnames: apply/test_43.R outer-names-without-elements)
            labels.append(attrs["names"] if "names" in attrs and v.data else NULL)
            kept = kept or "names" in attrs
            titles.append("")
        # (a factor, a Date: outer() itself takes or refuses it)
        own = {k: a for k, a in v.attrs.items() if k != "names"} if classed else {}
        # (the program's own function gets a vector's names, and a table's or array's of one extent, but nothing of a
        # matrix's dim and dimnames: apply/test_42.R outer-matrix-operands, outer-one-extent-operands; names a matrix has
        # beside its dimnames it does get: apply/test_43.R outer-matrix-names)
        names = names_or_1d(v)
        if names is not None and names is not NULL:
            own["names"] = names
        plain.append((name, RVector(v.type, v.data, own or None)))
    out = outer(sess, call, plain + [(name, v) for name, v in args if name not in ("X", "Y")], whole)

    def under_dims(out, others):
        attrs = dict(others, dim=RVector("integer", dims_))
        if kept or any(e is not NULL for e in labels):
            attrs["dimnames"] = RList(labels, {"names": RVector("character", titles)} if titled else None)
        return RVector(out.type, out.data, attrs)
    if isinstance(out, Callback):
        def steps():
            r = yield from out.steps
            return under_dims(r, {k: a for k, a in r.attrs.items() if k != "dimnames"})
        return Callback(steps(), frame_call=call)
    fun = dict(args).get("FUN", NULL)
    if len({tuple(v.attrs["dim"].data) for v in whole.values()}) == 2 and isinstance(fun, RVector) and fun.data[0] != "*" and \
            fun.data[0] in OPERATORS:
        # (both without elements reach the operator as they are: apply/test_43.R outer-empty-matrix)
        raise _in_outer(RError("non-conformable arrays", PLAIN))
    if not isinstance(out, RVector) or set(out.attrs or ()) - {"dim", "dimnames"}:
        raise NotSupported("outer() of an array whose FUN gives this kind of value")
    return under_dims(out, {})


def _outer_closure(sess, target, x, y, xs, ys, extra, xn, yn, whole):
    """outer() with the user's own function: called once on both operands extended to the product of their lengths, their
    names with them, the extra arguments forced only where it reads them (apply/test_42.R outer-own-function-*), an
    empty one as one left out (apply/test_43.R outer-empty-extra-argument)."""
    from .apply import _invoke
    extra = [(n, LazyArg(EMPTY_DOT) if (v.expr if isinstance(v, LazyArg) else v) in (MISSING, EMPTY_DOT) else v) for n, v in extra]
    nx, ny = len(xs.data), len(ys.data)
    shown = Lang(Sym("FUN"), [(None, Sym("X")), (None, Sym("Y")), (None, DOTS)])

    def extended(formal, v, given, at):
        if given is NULL:
            return NULL
        if formal in whole:
            # (apply/test_43.R outer-empty-matrix)
            return whole[formal]
        # (the names, then the class, before a factor's levels: apply/test_44.R outer-attribute-order-factors,
        # apply/test_47.R outer-attribute-order-empty)
        attrs = dict(v.attrs or {})
        if "names" in attrs:
            attrs["names"] = RVector("character", [attrs["names"].data[i] for i in at()])
        if "class" in attrs and v.data:
            own = ("names", "class")
            attrs = {k: attrs[k] for k in (*(k for k in own if k in attrs), *(k for k in attrs if k not in own))}
        return RVector(v.type, [v.data[i] for i in at()], attrs or None)
    with mem.reserve(nx * ny, xs.type, (nx * ny, ys.type), *((nx * ny, "character") for n in (xn, yn) if n is not None)):
        args = [(None, extended("X", xs, x, lambda: (i for j in range(ny) for i in range(nx)))),
                (None, extended("Y", ys, y, lambda: (j for j in range(ny) for i in range(nx))))]
        r = yield _invoke(target, args, [(n, sess._argument(v.expr) if isinstance(v, LazyArg) else v) for n, v in extra],
                          shown)
        return _shaped(sess, r, nx, ny, xn, yn)


def _outer_apply(sess, f, name, call, x, y, xr, yr, extra, nx, ny, xn, yn):
    """FUN on the extended operands, as R calls it: the extra arguments, unevaluated until now,
    evaluated first (a nested outer forces them as R does), then a function's arguments matched and an
    operator's count checked; errors and warnings under no call; the result's own attributes kept under its new dim."""
    from .args import Closure
    fun_call = plain_call("FUN")
    own = lambda c: PLAIN if c is None or any(e is DOTS for _, e in c.args) else c
    if x is NULL:
        xr = NULL if not nx * ny else xr
    if y is NULL:
        yr = NULL if not nx * ny else yr
    sig = sess.formals.get(name)
    if name == "%in%" and extra:
        # (?match: x %in% table; what is left over is unused: apply/test_42.R outer-in-extra)
        sig = Closure("x", "table")
    closure = isinstance(sig, Closure)
    # (the extra arguments, evaluated now, after FUN is found; an unused one is reported by its value, R 4.5.3:
    # outer(1, 1, "dnorm", foo = cat("x")) prints x, then "unused argument (foo = NULL)")
    if name in ("rm", "with"):
        # (they read their arguments as language: refused)
        raise NotSupported("outer(FUN = %s)" % name)
    if any((v.expr if isinstance(v, LazyArg) else v) in (MISSING, EMPTY_DOT) for _, v in extra):
        # (R passes it on to FUN, which dispatches on it or counts it)
        raise NotSupported("outer() with an empty argument for FUN")
    # Nested outer, warning, pretty and the text functions need their own argument order.
    lazy = name in ("outer", "warning", "pretty") or name in TEXT_ORDER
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
    if name in OPERATORS and extra and any(has_class(x, k) for k in ("factor", "Date", "difftime")):
        # (what X's own operators don't take, by value and without names: apply/test_42.R outer-classed-operator-extra)
        from .callfns import _deparse_plain
        raise _in_outer(RError("unused argument%s (%s)" % ("s" if len(extra) > 1 else "", ", ".join(
            _deparse_plain(v) for _, v in extra)), fun_call))
    if name in OPERATORS and extra:
        from .language import count_error
        raise _in_outer(count_error(name, 2 + len(extra), fun_call))
    if name == ":" and extra:
        raise _in_outer(RError("%d arguments passed to ':' which requires 2" % (2 + len(extra)), fun_call))
    actual = [(None, xr), (None, yr)] + extra
    if name == "warning":
        from .warnings import warning
        sess.preflight[name](probe, plan)
    if lazy:
        order = _argument_order(name, sig, plan, len(actual))
        if name == "pretty":
            # (its own order, and nothing of what falls to its `...`)
            from .pretty import _FORMALS
            order = sorted((j for j in order if plan[j] in _FORMALS), key=lambda j: _FORMALS.index(plan[j]))
        for j in order:
            n, v = actual[j]
            actual[j] = (n, force_arg(sess, v))
    actual = _named(actual, plan)
    # (applied as the function itself, which may read its own name, but reported under no call: DOTS marks every call made
    # from this one, a method's too)
    as_call = MadeCall(sym(name), [(None, sym("X")), (None, sym("Y")), (None, DOTS)])
    seen = len(sess.warnings)
    try:
        r = warning(sess, as_call, actual, parent=call) if name == "warning" else settled(
            sess._apply(f, as_call, actual))
    except RError as err:
        if name == "stop":
            # (its error is under outer's own call, or none: R 4.5.3)
            if not err.callless:
                err.call, err.frames = call, ["FUN"]
                raise _in_outer(err)
            raise
        err.call = own(err.call)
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
        if name != "warning":  # call.=FALSE deliberately leaves the call empty
            sess.warnings[seen:] = [(own(c), m) for c, m in sess.warnings[seen:]]
    return _shaped(sess, r, nx, ny, xn, yn)


def _shaped(sess, r, nx, ny, xn, yn):
    """What FUN gave, under outer()'s dim and dimnames."""
    if r is NULL:
        raise _in_outer(RError("attempt to set an attribute on NULL", PLAIN))
    if isinstance(r, (RClosure, RBuiltin, Lang, Sym, REnv)):
        # (apply/test_42.R outer-result-not-a-vector)
        raise _in_outer(RError("invalid first argument, must be vector (list or atomic)", PLAIN))
    if not isinstance(r, RVector) and (type(r) is not RList or "class" in (r.attrs or {})):
        raise NotSupported("outer() whose FUN returns this kind of value")
    from .lengths import _method
    if any(_method(sess, generic, r) for generic in ("dim<-", "dimnames<-")):
        raise NotSupported("outer() whose FUN returns a class with a dim<- or dimnames<- method of its own")
    if len(r.data) != nx * ny:
        raise _in_outer(RError("dims [product %d] do not match the length of object [%d]" % (nx * ny, len(r.data)),
                               PLAIN))
    if isinstance(r, RList):
        # (R 4.5.3 gives the list a dim; Rill's [ and print don't take a list matrix yet)
        raise NotSupported("outer() whose FUN returns a list")
    out = _outer_result(r.type, r.data, nx, ny, xn, yn)
    if r.attrs:
        # (the result's other attributes stay, R 4.5.3: outer(1, 1:2, "factor") is a factor; its names don't, and a dim of
        # its own gives way, at its place among them: apply/test_42.R outer-result-attributes)
        kept = {k: v for k, v in r.attrs.items() if k not in ("names", "dimnames")}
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


def _written_fun(sess, call):
    """FUN's expression as outer's call writes it: tagged FUN, or F or FU where no tag is FUN (apply/test_42.R
    outer-partial-fun), else the untagged argument after X and Y.  A name a `...` passes on counts as the name (R 4.5.3: f <-
    function(...) outer(...); sum <- 7; f(1, 2, sum) is 3)."""
    from .eval import _Literal, _Promise
    if call is None or not isinstance(call, Lang):
        return None
    args = call.args
    if any(isinstance(a, Sym) and a.name == "..." for _, a in args):
        from .apply import through_dots
        return _written_fun(sess, Lang(call.fn, through_dots(sess, args)))
    if any(isinstance(a, (_Promise, _Literal)) for _, a in args):
        return _written_fun(sess, Lang(call.fn, [(t, a.expr if isinstance(a, _Promise) else a.value if isinstance(a, _Literal)
                                                  else a) for t, a in args]))
    tags = [t for t, _ in args if t is not None]
    for tag in ("FUN", "FU", "F"):
        for t, a in call.args:
            if t == tag:
                return a
    untagged = [a for t, a in call.args if t is None]
    at = 2 - sum(t in ("X", "Y") for t in tags)
    return untagged[at] if len(untagged) > at else None


def _bound_function(sess, name):
    """The function a name is bound to in the caller's frames (?match.fun: it "will look past non-function objects"):
    a binding that isn't a function is passed over (sum <- NULL; outer(1, 1, sum) is base's sum)."""
    from .eval import NESTED_TOO_DEEPLY, _Promise
    scoped = sess._data_function(name)
    if scoped is not None:
        return scoped
    frame = sess.frame
    while True:
        target, owner = sess._binding(name, frame)
        if isinstance(target, _Promise):
            try:
                target = sess.evaluate(target)
            except RecursionError:
                # (g <- function(h = g()) outer(1, 1, quote(h)): each lookup forces the next)
                raise RError(NESTED_TOO_DEEPLY) from None
        if isinstance(target, (RBuiltin, RClosure)):
            return target
        if owner is None or target is None:
            return None
        frame = owner.parent


def _match_fun(sess, fun, written=None):
    """The name of the builtin that outer applies to its two extended operands, or the user's function."""
    if isinstance(fun, RBuiltin):
        return fun.name
    if isinstance(fun, RClosure):
        return fun
    if isinstance(written, Sym) and not isinstance(fun, (Sym, RBuiltin, RClosure)) and not (
            isinstance(fun, RVector) and fun.type == "character"):
        # A written name is looked up as a function's whatever its value (x <- NULL; outer(1, 1, x) is
        # "object 'x' of mode 'function' was not found")
        fun = written
    if isinstance(fun, Sym) or (isinstance(fun, RVector) and fun.type == "character" and len(fun.data) == 1
                                and fun.data[0] is not None):
        # A symbol is looked up by its name, as a string is (outer(1:2, 1:2, quote(paste))), in the caller's frames
        # first: a function bound there masks the builtin (sum <- prod; outer(3, 2, quote(sum)) is 6).
        name = fun.name if isinstance(fun, Sym) else fun.data[0]
        bound = _bound_function(sess, name)
        if bound is None:
            # (an attached object's: apply/test_47.R outer-attached-function)
            bound = sess.attached_function(name)
            if bound is not None and not isinstance(bound, (RBuiltin, RClosure)):
                raise NotSupported("outer() with a function that is attached and not read yet")
        if isinstance(bound, RBuiltin):
            return bound.name
        if bound is not None:
            # (the user's own function by its name: apply/test_42.R outer-own-function-*)
            return bound
        if name in sess.builtins:
            return name
        if name == "":
            raise RError("invalid first argument", PLAIN)
        from .errors import _later
        if _later(name):
            raise NotSupported("outer(FUN = \"%s\")" % name)
        err = RError("object '%s' of mode 'function' was not found" % name, PLAIN)
        err.frames = ["outer", "match.fun", "get"]
        raise err
    from .apply import deparsed
    text = deparsed(fun if written is None or isinstance(written, Sym) else written)
    if text is None:
        raise NotSupported("outer(FUN =) of this kind of value")
    err = RError("'%s' is not a function, character or symbol" % text, PLAIN)
    err.frames = ["outer", "match.fun"]
    raise err


def _outer_product(sess, x, y, xs, ys, nx, ny, xn, yn):
    """FUN = "*": the matrix product as.vector(X) %*% t(as.vector(Y)) (?outer), so a product is summed onto 0 (outer(0, -1) is 0, not
    -0), integers and logicals as doubles, complex as complex."""
    from .base import _cplx_op
    for v in (x, y) if x is NULL or y is not NULL else (x,):
        cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
        if v is NULL or v.type not in ("logical", "integer", "double", "complex") or cls is not None and "factor" in cls.data:
            err = RError("requires numeric/complex matrix/vector arguments",
                         PLAIN)
            err.frames = ["outer"]
            raise err
    if y is NULL:
        # (the message counts length(X) squared values against none: mat/test_4.R outer-null-y-star)
        if nx:
                    raise _in_outer(RError("dims [product 0] do not match the length of object [%d]" % (nx * nx), PLAIN))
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


# ---------------------------------------------------------------- eigen

# (outside these bounds on its largest entry, LAPACK rescales the matrix before its eigenvalues, with a rounding Rill
# doesn't reproduce: refused.  In LAPACK 3.12.0, with safmin 2^-1022 and eps 2^-53: dsterf.f scales below
# sqrt(safmin) / eps^2 = 2^-405, 1.2e-122, and above sqrt(1 / safmin) / 3, 2.2e153; dsyevr.f above
# safmin^(-1/4) = 2^255.5, 8.2e76, and below 2^-485)
_EIGEN_RANGE = (1e-120, 1e75)
# (the strings R's if() reads as TRUE and FALSE)
_IF_STRINGS = {"TRUE": True, "true": True, "T": True, "True": True,
               "FALSE": False, "false": False, "F": False, "False": False}


def _dlaev2(a, b, c):
    """The eigen decomposition of the symmetric 2 x 2 [[a, b], [b, c]], as LAPACK's DLAEV2 computes it (BSD): the
    eigenvalue of larger absolute value rt1, the other rt2, and (cs1, sn1), rt1's unit eigenvector."""
    import math
    sm, df, tb = a + c, a - c, b + b
    adf, ab = abs(df), abs(tb)
    acmx, acmn = (a, c) if abs(a) > abs(c) else (c, a)
    if adf > ab:
        rt = adf * math.sqrt(1.0 + (ab / adf) ** 2)
    elif adf < ab:
        rt = ab * math.sqrt(1.0 + (adf / ab) ** 2)
    else:
        rt = ab * math.sqrt(2.0)
    if sm < 0.0:
        rt1, sgn1 = 0.5 * (sm - rt), -1
        rt2 = (acmx / rt1) * acmn - (b / rt1) * b
    elif sm > 0.0:
        rt1, sgn1 = 0.5 * (sm + rt), 1
        rt2 = (acmx / rt1) * acmn - (b / rt1) * b
    else:
        rt1, rt2, sgn1 = 0.5 * rt, -0.5 * rt, 1
    if df >= 0.0:
        cs, sgn2 = df + rt, 1
    else:
        cs, sgn2 = df - rt, -1
    if abs(cs) > ab:
        ct = -tb / cs
        sn1 = 1.0 / math.sqrt(1.0 + ct * ct)
        cs1 = ct * sn1
    elif ab == 0.0:
        cs1, sn1 = 1.0, 0.0
    else:
        tn = -cs / tb
        cs1 = 1.0 / math.sqrt(1.0 + tn * tn)
        sn1 = tn * cs1
    if sgn1 == sgn2:
        cs1, sn1 = -sn1, cs1
    return rt1, rt2, cs1, sn1


def _if_logical(v):
    """v as R's if() reads it, or None where if() errors (NA, length other than 1, other kinds)."""
    from . import factors
    if not isinstance(v, RVector) or len(v.data) != 1 or v.data[0] is None or factors.is_factor(v):
        return None
    e = v.data[0]
    if v.type == "logical":
        return e
    if v.type in ("integer", "double"):
        return None if e != e else e != 0
    if v.type == "character":
        return _IF_STRINGS.get(e)
    if v.type == "complex":
        return None if e.real != e.real or e.imag != e.imag else e != 0
    return None


def _formal(arg):
    """An unevaluated formal, forced by the evaluator's trampoline in eigen's own frame (Callback's frame_call):
    eigen's call names a warning raised there, and is a frame of an error's "Calls:" line, as in R."""
    return (yield arg.expr) if isinstance(arg, LazyArg) else arg


def eigen(sess, call, args):
    """eigen(x, symmetric, only.values, EISPACK): a symmetric matrix of size 1 or 2, its eigenvalues decreasing
    and its unit eigenvectors, as LAPACK gives them, signs included (rill-tests/mat/), class "eigen"; R reads the
    lower triangle.  symmetric and only.values arrive unevaluated (eval.LAZY_FORMALS), forced where R forces them;
    EISPACK, which R ignores, never is.  A nonsymmetric matrix and sizes past 2 are refused."""
    a = dict(args)
    steps = _eigen(sess, call, a)
    if any(isinstance(a.get(k), LazyArg) for k in ("symmetric", "only.values")):
        return Callback(steps, frame_call=call)
    # (nothing to force, as where outer() or another builtin calls eigen with values: its result, now)
    try:
        next(steps)
    except StopIteration as end:
        return end.value
    raise AssertionError("eigen yielded with nothing to force")


def _eigen(sess, call, a):
    import math
    from . import factors
    x = a["x"]
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double", "character"):
        if isinstance(x, RVector) and x.type == "complex":
            raise NotSupported("eigen() of a complex matrix")
        raise NotSupported("eigen() of this kind of value")
    is_factor = factors.is_factor(x)
    if x.attrs and "class" in x.attrs and not is_factor:
        raise NotSupported("eigen() of a classed value")
    nr, nc = dims(x) or (len(x.data), 1)
    if nr != nc:
        raise RError("non-square matrix in 'eigen'", call)
    n = nr
    if n == 0:
        raise RError("0 x 0 matrix", call)
    if is_factor or x.type == "character" or any(e is None or e != e or e in (math.inf, -math.inf) for e in x.data):
        raise RError("infinite or missing values in 'x'", call)
    if n > 2:
        # (past size 2, LAPACK's values and its vectors' signs come of algorithms Rill doesn't reproduce: the
        # engine's values differ in the last digits, which can show at 7 digits for a small eigenvalue)
        raise NotSupported("eigen() of a matrix larger than 2 x 2")
    v = [float(e) for e in x.data]
    if "symmetric" in a:
        symmetric = _if_logical((yield from _formal(a["symmetric"])))
        if symmetric is None:
            raise NotSupported("eigen(symmetric =) that isn't TRUE or FALSE")
    else:
        # (exactly symmetric; R also takes a matrix symmetric within a tolerance, which Rill refuses below)
        symmetric = all(v[j * n + i] == v[i * n + j] for j in range(n) for i in range(j + 1, n))
    only = False
    if "only.values" in a:
        o = yield from _formal(a["only.values"])
        if not isinstance(o, RVector) or len(o.data) > 1:
            raise NotSupported("eigen(only.values =) of this kind or of length more than 1")
        only = _if_logical(o)
        if only is None:
            raise RError("invalid 'only.values' argument", call)
    if not symmetric:
        raise NotSupported("eigen() of a nonsymmetric matrix")
    # (the lower triangle, mirrored)
    low = [v[min(i, j) * n + max(i, j)] for j in range(n) for i in range(n)]
    if any(e and not _EIGEN_RANGE[0] <= abs(e) <= _EIGEN_RANGE[1] for e in low):
        raise NotSupported("eigen() of a matrix with entries this large or this small")
    if n == 1:
        values, vectors = [low[0]], [1.0]
    elif only and abs(low[1]) <= math.sqrt(abs(low[0])) * math.sqrt(abs(low[3])) * 2.0 ** -53:
        # (the values alone come of LAPACK's DSTERF, which splits off an off-diagonal this small: the diagonal
        # itself)
        values, vectors = sorted([low[0], low[3]], reverse=True), None
    else:
        rt1, rt2, cs, sn = _dlaev2(low[0], low[1], low[3])
        # (rt2's vector is (-sn, cs).  They are put in increasing order, a tie left as it is, and then reversed: two
        # equal values give the vectors (0, 1) and (-1, 0) that eigen(diag(2)) prints, rill-tests/mat/test_21.R,
        # eigen-signs-diagonal; swapping a tie gives them the other way round)
        pairs = [(rt2, [-sn, cs]), (rt1, [cs, sn])]
        if rt2 > rt1:
            pairs.reverse()
        values, vectors = [pairs[1][0], pairs[0][0]], pairs[1][1] + pairs[0][1]
    out = [("values", RVector("double", values)),
           ("vectors", NULL if only else _make("double", vectors, n, n))]
    attrs = {"names": RVector("character", [k for k, _ in out])}
    if not only:
        attrs["class"] = RVector("character", ["eigen"])
    return RList([e for _, e in out], attrs)


def print_eigen(sess, v, digits):
    """print.eigen: its heading, then the list without its class, each element under its tag and followed by a
    blank line (a list holding a matrix, which Rill's list printing doesn't take yet)."""
    from .base import print_value
    sess.write_out("eigen() decomposition\n")
    for name, e in zip(v.attrs["names"].data, v.data):
        sess.write_out("$%s\n" % name)
        print_value(sess, e, digits)
        sess.write_out("\n")


# the builtins base.py registers, by R name (each reached through base._lazy at its first call)
ENTRIES = {
    "matrix": matrix,
    "t": t,
    "%*%": matprod,
    "crossprod": lambda sess, call, args: cross(sess, call, args, True),
    "tcrossprod": lambda sess, call, args: cross(sess, call, args, False),
    "cbind": lambda sess, call, args: bind(sess, call, args, True),
    "rbind": lambda sess, call, args: bind(sess, call, args, False),
    "solve": solve,
    "det": det,
    "chol": chol,
    "chol2inv": chol2inv,
    "eigen": eigen,
    "diag": diag,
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
    rn, cn = dimnames(x, named=True)
    # (a table reserves its own titled layout: only print_matrix's rows are charged for the titles here)
    titles = dimnames_titles(x) if row_padding else None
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
    lines = nr + 1
    if titles is not None:
        # (named dimnames: the labels indented by two under the rows' title, and a line for the columns' title)
        rw = max(ESCAPE_BOUND * len(titles[0]), rw + 2)
        lines += 1
    heads = widths = 0
    for j in range(nc):
        s = cn.data[j] if cn is not None else None
        h = (4 if s is None else ESCAPE_BOUND * len(s)) if cn is not None else len("[,%d]" % (j + 1))
        heads += h
        widths += max(w, h) + 1
    # Tables reserve their actual repeated row prefixes after determining the block layout.
    laid_out = lines * ((rw * max(nc, 1) if row_padding else 0) + widths + max(nc, 1))
    if titles is not None:
        laid_out += max(nc, 1) * ESCAPE_BOUND * len(titles[1])
    return n + nr + nc, total + heads + nr * rw + 2 * laid_out


def has_control(s):
    """Whether s has a control character: R writes one in a title of dimnames as it is (a line break breaks it)."""
    return any(c < " " or "\x7f" <= c <= "\x9f" for c in s)


def print_matrix(x, write, opts, quote=True, right=False, limit=None):
    """A matrix as R prints it: each column formatted on its own, under its name or [,j]; rows labelled by their
    names (left-justified) or [i,] (right-justified); columns wrapped to opts.width.  Strings and the names above
    them are left-justified, or right-justified with right, where a [,j] stays left-justified (R 4.5.3).  limit
    (max.print, 1 or more, of a matrix it shortens): the first limit columns at most, and as many whole rows as limit
    entries hold, one at least, each column as wide as with every row, then a line counting what is left out."""
    nr, nc = dims(x)
    if nr == 0 and nc == 0:
        write("<0 x 0 matrix>\n")
        return True
    rn, cn = dimnames(x, named=True)
    titles = dimnames_titles(x)
    # (labels print escaped, as names do: a newline in one is \n, R 4.5.3)
    heads = [("<NA>" if s is None else fmt.escape_string(s, "")) for s in cn.data] if cn is not None else \
        ["[,%d]" % (j + 1) for j in range(nc)]
    if rn is not None:
        rn = RVector("character", [None if s is None else fmt.escape_string(s, "") for s in rn.data])
    shown_nr, shown_nc = nr, nc
    if limit is not None and (nr * nc > limit or nc > limit):
        shown_nc = min(nc, limit)
        shown_nr = min(nr, max(1, limit // nc))
    heads = heads[:shown_nc]
    cols = _column_strings(x, nr, shown_nc, opts, quote)
    # (an empty complex column needs space for the "+" and "i": R 4.5.3, outer(complex(), c(a = 1), "+"))
    # (and an empty heading over no rows is one wide for integers and logicals, R 4.5.3)
    empty = {"complex": 2, "integer": 1, "logical": 1}.get(x.type, 0) if nr == 0 else 0
    if titles is not None:
        if nc == 0:
            raise NotSupported("printing a matrix of no columns with named dimnames")
        # (R prints the titles as they are, unescaped, and pads the rows' by its bytes: rill-tests/table/test_5.R
        # tab5-titles-unicode; one with a line break or another control character is refused)
        if any(has_control(t_) for t_ in titles):
            raise NotSupported("printing named dimnames whose names have control characters")
        # (the label column is as wide as the rows' title escaped, though the title prints raw: "r\\s" takes 4)
        titles = (titles[0], titles[1], fmt.width(fmt.escape_string(titles[0], "")))
    left = x.type == "character"
    print_columns(nr, rn, heads, cols, write, opts.width, left=left and not right, empty=empty,
                  left_head=left and cn is None, titles=titles, rows=shown_nr)
    omitted = ["%d %s%s" % (k, what, "" if k == 1 else "s")
               for k, what in ((nr - shown_nr, "row"), (nc - shown_nc, "column")) if k]
    if omitted:
        write(" [ reached 'max' / getOption(\"max.print\") -- omitted %s ]\n" % " and ".join(omitted))
    return True


def print_cut(sess, v, opts, limit, right=False):
    """A matrix max.print shortens (print_matrix's limit): True if v is one, printed."""
    if not set(v.attrs) <= {"dim", "dimnames"}:
        return False
    d = v.attrs["dim"].data
    if len(d) != 2 or (len(v.data) <= limit and d[1] <= limit) or not d[1]:
        return False
    if not limit:
        # (R 4.5.3 writes the row labels alone and counts one row omitted)
        raise NotSupported("printing a matrix with max = 0")
    from .base import _print_reservation
    # (R formats every row, so that the columns shown are as wide as the whole matrix's)
    with _print_reservation(v):
        print_matrix(v, sess.write_out, opts, right=right, limit=limit)
    return True


def print_columns(nr, rn, heads, cols, write, width, left=False, gap=1, empty=0, left_head=False, row_width=None,
                  titles=None, rows=None):
    """Print preformatted matrix columns, repeating row labels when they wrap.  With titles (the names of
    named dimnames), each block starts with a line of the columns' title, then the rows' title before the column
    heads, the row labels indented by two (as a table prints, R 4.5.3).  A line is shorter than width, unless one
    column alone is longer.  rows: only the first so many are written, every row still counting for the widths."""
    nc = len(heads)
    if rn is not None:
        rlab = ["<NA>" if s is None else s for s in rn.data]
        rw = max([fmt.width(s) for s in rlab] + [0])
        rlab = [fmt._pad(s, rw, True) for s in rlab]
    else:
        # (R sizes the row labels as for nr + 1 rows: 9 rows get [10,]'s width, so a leading space; R 4.5.3)
        rw = len("[%d,]" % (nr + 1)) if row_width is None else row_width
        rlab = [("[%d,]" % (i + 1)).rjust(rw) for i in range(nr)]
    corner = ""
    if titles is not None:
        lw = rw
        rw = max(titles[2] if len(titles) > 2 else fmt.width(titles[0]), lw + 2)
        rlab = [fmt._pad(s, rw, False) for s in rlab]
        corner = titles[0] + " " * max(0, rw - len(titles[0].encode()))
    widths = [max([fmt.width(heads[j]), empty] + [fmt.width(s) for s in cols[j]]) for j in range(nc)]
    if nc == 0:
        write(" " * rw + "\n")
        for i in range(nr):
            write(rlab[i] + "\n")
        return True
    spacer = " " * gap
    # (a line as long as the width wraps, with rows or without, in print() and in printCoefmat(); the columns' title
    # doesn't count: R 4.5.3, cm-width-* in rill-tests/lm/test_8.R)
    room = width - 1
    j0 = 0
    while j0 < nc:
        j1, w = j0, rw
        while j1 < nc and (j1 == j0 or w + widths[j1] + gap <= room):
            w += widths[j1] + gap
            j1 += 1
        if titles is not None:
            write(" " * rw + titles[1] + "\n")
        write((corner or " " * rw) + "".join(spacer + fmt._pad(heads[j], widths[j], left or left_head)
                                             for j in range(j0, j1)) + "\n")
        for i in range(nr if rows is None else rows):
            write(rlab[i] + "".join(spacer + fmt._pad(cols[j][i], widths[j], left) for j in range(j0, j1)) + "\n")
        j0 = j1
    return True
