"""arrayInd(), kronecker() and %x%, embed(), max.col() and rapply(), as R 4.5.3 gives them (rill-tests/everyday/
test_6.R, R as a black box; the manual's pages of those names).  Loaded at the first call of one.

- arrayInd(ind, .dim) is an integer matrix, a row for each position in ind and a column for each extent (the j-th is
  1 + (ind - 1) %/% (the product of the extents before) %% the extent, cut to a whole number); useNames = TRUE
  names the rows by .dimnames' first element and the columns by its names, row and col, or dim1, dim2, ...
- kronecker(X, Y, FUN) puts FUN of each element of X and all of Y in X's element's place; a value without extents counts
  as an array of one, and the one with fewer gets extents of 1.  FUN is called once, as outer() calls it.
- embed(x, dimension) has x's rows from the dimension-th on, each beside the ones before it, the latest first; numbers
  from a matrix are doubles.
- max.col(m) is each row's column of its largest element, NA for a row with one missing.
- rapply(object, f, classes, deflt, how) calls f for the elements of a nested list that aren't lists and are of one of
  classes; the others become deflt, or stay with how = "replace".  A NULL inside is never given to f: it is an empty
  list with how = "list".
Refused: max.col() with ties.method "random", the default, of a row with a tie, also one between
elements that a later one passes (R draws a random number there), embed() with a dimension that isn't whole, and values of a class where R would look for a method.

Memory (design §8.5): each reserves its result before it builds it.
"""

import math

from . import mem
from .apply import _invoke
from .eval import PLAIN, Callback, Caught, Catching, NotSupported, RError, _condition
from .formula import class_of
from .frames import is_df, nrow_of
from .onneed import flag, needed, on_need, value
from .values import MISSING, NULL, PLAIN_ATTRS, RBuiltin, RClosure, RExpr, RList, RVector, Sym, chr_, int_

# (R's integers end at .Machine$integer.max; whole doubles are all exact below 2^53, ?double)
WIDEST, EXACT = 2**31 - 1, 2**53
NUMBERS = ("logical", "integer", "double")
# (rapply() of lists nested deeper is refused)
DEEPEST = 100
# (an empty list and its place in another, sys.getsizeof([]) + 8, rounded up)
LIST_BYTES = 72


def _choice(v, choices):
    """match.arg(v, choices), choices the formal's default."""
    if v is NULL:
        return choices[0]
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("'arg' must be NULL or a character vector", PLAIN)
    if tuple(v.data) == choices and not v.attrs:
        return choices[0]
    if len(v.data) != 1:
        raise RError("'arg' must be of length 1", PLAIN)
    found = [c for c in choices if v.data[0] and c.startswith(v.data[0])]
    if v.data[0] in found:
        return v.data[0]
    if len(found) != 1:
        raise RError("'arg' should be one of %s" % ", ".join("\u201c%s\u201d" % c for c in choices), PLAIN)
    return found[0]


def _plain_dim(x):
    return list(x.attrs["dim"].data) if x.attrs and "dim" in x.attrs else None


# ---------------------------------------------------------------- arrayInd

def _numbers(v, what, call):
    if v is NULL:
        return []
    if isinstance(v, RVector) and v.type == "character":
        raise RError("non-numeric argument to binary operator", PLAIN)
    if not isinstance(v, RVector) or v.type not in NUMBERS or v.attrs and "class" in v.attrs:
        raise NotSupported("arrayInd() with this %s" % what)
    return v.data


def _divided(a, b):
    """(a %/% b, a %% b), None for what R has as NA or NaN there or an infinity."""
    if a is None or b is None or a != a or b != b or b == 0 or abs(a) == math.inf:
        return None, None
    if abs(b) == math.inf:
        # (R 4.5.3: 5 %/% Inf is 0 and 5 %% Inf is 5, -5 %/% Inf is -1 and -5 %% Inf is Inf)
        if b < 0:
            raise NotSupported("arrayInd() with an extent of -Inf")
        return (0, a) if a >= 0 else (-1, b)
    if abs(a) >= EXACT:
        raise NotSupported("arrayInd() with a position this large")
    return divmod(a, b)


def _array_ind(sess, call, args):
    given = dict(args)
    ind = yield from needed(given, "ind", "arrayInd", call)
    dim = yield from needed(given, ".dim", "arrayInd", call)
    whole = isinstance(dim, RVector) and dim.type != "double"
    ind, dim = _numbers(ind, "ind", call), _numbers(dim, ".dim", call)
    names = yield from flag(call, given, "useNames", "arrayInd", False)
    n, k = len(ind), len(dim)
    with mem.reserve(n * k, "integer", (2 * n, "double")):
        # (an infinity counts as missing from the first division on, as its remainder is NaN)
        if any(e is not None and -math.inf < e <= -WIDEST for e in ind):
            raise NotSupported("arrayInd() with a position this large")
        rest = [None if e is None else e - 1 for e in ind]
        data, before = [], 1
        for j, d in enumerate(dim):
            for e in rest:
                r = _divided(e if j == 0 else _divided(e, before)[0], d)[1]
                if r is not None and abs(r) >= WIDEST:
                    raise NotSupported("arrayInd() with a subscript past R's largest integer")
                data.append(None if r is None else int(1 + r))
            before = None if before is None or d is None else before * d
            if whole and before is not None and abs(before) > WIDEST and j < k - 1:
                # (a product of integers past the largest)
                before = None
                sess.warn("NAs produced by integer overflow", PLAIN)
        attrs = {"dim": int_([n, k])}
        if names:
            dn = (yield from value(given[".dimnames"], "arrayInd")) if ".dimnames" in given else NULL
            if not k or dn is not NULL and (not isinstance(dn, RList) or len(dn.data) != k):
                raise NotSupported("arrayInd(useNames = TRUE) with this .dimnames or .dim")
            rows = NULL
            if dn is not NULL and dn.data[0] is not NULL:
                first = dn.data[0]
                if not isinstance(first, RVector) or first.type != "character" or len(first.data) != dim[0]:
                    raise NotSupported("arrayInd(useNames = TRUE) with this .dimnames")
                with mem.reserve(n, "character"):
                    rows = chr_([None if i is None else first.data[i - 1] for i in data[:n]]) if n else NULL
            columns = dn.attrs["names"].data if dn is not NULL and dn.attrs and "names" in dn.attrs else \
                ["row", "col"] if k == 2 else ["dim%d" % (i + 1) for i in range(k)]
            attrs["dimnames"] = RList([rows, chr_(columns)])
        return RVector("integer", data, attrs)


# ---------------------------------------------------------------- kronecker

def _operand(sess, given, formal, call, name):
    """An operand's value; an error in kronecker()'s first is reported as by R's look for its method (not in %x%'s)."""
    if given.get(formal, MISSING) is MISSING:
        raise RError('argument "%s" is missing, with no default' % formal, call)
    if name == "kronecker" and formal == "X":
        from .conditions import Handler, established, own_method
        token = object()
        v = yield from established(sess, [Handler("error", None, token)], Catching(given[formal], token, PLAIN))
        if isinstance(v, Caught):
            if v.error is None or own_method(sess, "conditionMessage", v.condition) is not None:
                raise NotSupported("kronecker() of an argument that signals a condition of the program's own")
            raise RError("error in evaluating the argument 'X' in selecting a method for function 'kronecker': "
                         + v.error.message, PLAIN)
    else:
        v = yield given[formal]
    if v is NULL:
        raise RError("attempt to set an attribute on NULL", PLAIN)
    if not isinstance(v, RVector) or v.attrs and v.attrs.keys() - PLAIN_ATTRS:
        raise NotSupported("kronecker() of this kind of value")
    return v


def _extents(x, rank):
    dim = _plain_dim(x) or [len(x.data)]
    return dim + [1] * (rank - len(dim))


def _labels(x, rank):
    """x's names along each of rank extents, None for the ones without any; None when it has no names at all."""
    if x.attrs and "dim" in x.attrs:
        dn = x.attrs.get("dimnames")
        if dn is None:
            return None
        out = [None if v is NULL else v.data for v in dn.data]
    elif x.data and x.attrs and "names" in x.attrs:
        out = [x.attrs["names"].data]
    else:
        return None
    return out + [None] * (rank - len(out))


def _kronecker(sess, call, args, name="kronecker"):
    given = {k: v for k, v in args if k in ("X", "Y", "FUN", "make.dimnames")}
    extra = [(k, v) for k, v in args if k not in given]
    x = yield from _operand(sess, given, "X", call, name)
    y = yield from _operand(sess, given, "Y", call, name)
    label = given.get("make.dimnames", False)
    if label is not False:
        given["make.dimnames"] = yield from value(label, "kronecker")
        label = _condition(given["make.dimnames"], PLAIN)
    fun = (yield given["FUN"]) if "FUN" in given else chr_(["*"])
    if not isinstance(fun, (RClosure, RBuiltin, Sym)) and not (isinstance(fun, RVector) and fun.type == "character"):
        raise RError("object 'FUN' of mode 'function' was not found", PLAIN)
    rank = max(len(_plain_dim(v) or [0]) for v in (x, y))
    dx, dy = _extents(x, rank), _extents(y, rank)
    nx, ny = len(x.data), len(y.data)
    # (FUN sees the names of a vector or of an array of one extent when both are one, never a matrix's extents or its
    # names, R 4.5.3)
    bare = [RVector(v.type, v.data) if rank > 1 else _unshaped(v) if v.attrs and "dim" in v.attrs else v for v in (x, y)]
    if isinstance(fun, RClosure):
        r = yield from _all_pairs(fun, *bare, extra)
    else:
        r = yield _invoke(RBuiltin("outer"), [("X", bare[0]), ("Y", bare[1]), ("FUN", fun)], extra)
    if not isinstance(r, RVector) or r.attrs and r.attrs.keys() - PLAIN_ATTRS or len(r.data) != nx * ny:
        raise NotSupported("kronecker() with these results of FUN")
    if any(a * b > WIDEST for a, b in zip(dx, dy)):
        raise NotSupported("kronecker() with an extent past R's largest integer")
    if isinstance(given.get("make.dimnames"), RVector) and given["make.dimnames"].type == "character":
        raise RError("invalid 'x' type in 'x && y'", PLAIN)
    with mem.reserve(nx * ny, r.type, (2 * nx * ny, "integer")):
        # (the place in outer()'s matrix of each element of the result, extent by extent)
        at, sx, sy = [0], 1, nx
        for a, b in zip(dx, dy) if nx * ny else ():
            at = [p + i * sx + j * sy for i in range(a) for j in range(b) for p in at]
            sx, sy = sx * a, sy * b
        data = r.data
        attrs = {"dim": int_([a * b for a, b in zip(dx, dy)])}
        data = [data[p] for p in at] if nx * ny else []
        if label:
            lx, ly = _labels(x, rank), _labels(y, rank)
            if lx or ly:
                none = [None] * rank
                sides = zip(lx or none, dx, ly or none, dy)
                attrs["dimnames"] = RList([_pairs(u, a, v, b) for u, a, v, b in sides])
        return RVector(r.type, data, attrs)


def _unshaped(v):
    """v without its extents, named when it had one extent with names."""
    names = _labels(v, 1) if len(v.attrs["dim"].data) == 1 else None
    return RVector(v.type, v.data, {"names": chr_(names[0])} if names and names[0] else None)


def _check_formals(f, n, extra, what):
    """Refuse f, a function of the user's that takes fewer than n arguments beside extra: R's error names them in a way
    of its own."""
    if isinstance(f, RClosure):
        names = [name for name, _ in f.definition.args[0][1].items]
        tags = {k for k, _ in extra if k}
        partly = tuple(tags.difference(names))
        if "..." not in names and sum(name not in tags and not name.startswith(partly) for name in names) < n:
            raise NotSupported("%s with a function that takes too few arguments" % what)


def _all_pairs(f, x, y, extra):
    """f, a function of the user's, of every element of x with every one of y, as outer() calls it: once."""
    _check_formals(f, 2, extra, "kronecker()")
    nx, ny = len(x.data), len(y.data)
    named = [len(v.data) and v.attrs and v.attrs.get("names") for v in (x, y)]
    with mem.reserve(nx * ny, x.type, (nx * ny, y.type), *[(nx * ny, "character") for v in named if v]):
        def whole(v, names, spread):
            return RVector(v.type, spread(v.data), {"names": chr_(spread(names.data))} if names else None)
        r = yield _invoke(f, [(None, whole(x, named[0], lambda d: list(d) * ny)),
                              (None, whole(y, named[1], lambda d: [e for e in d for _ in range(nx)]))], extra)
    if r is NULL:
        raise RError("attempt to set an attribute on NULL", PLAIN)
    if isinstance(r, RVector) and len(r.data) != nx * ny:
        raise RError("dims [product %d] do not match the length of object [%d]" % (nx * ny, len(r.data)), PLAIN)
    return r


def _pairs(u, a, v, b):
    """The names "u:v" along one extent, a missing side's empty; NULL along one of none."""
    if not a * b:
        return NULL
    if u and None in u or v and None in v:
        raise NotSupported("kronecker(make.dimnames = TRUE) with a name that is NA")
    chars = b * sum(map(len, u or ())) + a * sum(map(len, v or ())) + a * b
    with mem.reserve(a * b, "character", (a + b, "character"), extra_bytes=4 * chars):
        u, v = u or [""] * a, v or [""] * b
        return chr_(["%s:%s" % (i, j) for i in u for j in v])


# ---------------------------------------------------------------- embed

def _embed(sess, call, args):
    given = dict(args)
    x = yield from needed(given, "x", "embed", call, own=True)
    dim = _plain_dim(x) if isinstance(x, (RVector, RList)) else None
    if not isinstance(x, (RVector, RList)) or (x.attrs and x.attrs.keys() - PLAIN_ATTRS if dim is None else
                                               len(dim) != 2):
        if dim is not None and len(dim) == 1:
            raise NotSupported("embed() of an array of one dimension")
        raise RError("'x' is not a vector or matrix", call)
    if isinstance(x, RList) or x.attrs and x.attrs.keys() - PLAIN_ATTRS:
        raise NotSupported("embed() of a list or of this kind of matrix")
    n, m = dim or (len(x.data), 1)
    k = 1
    if "dimension" in given:
        v = yield from value(given["dimension"], "embed")
        if v is not NULL and (not isinstance(v, RVector) or v.type not in NUMBERS or v.attrs):
            raise NotSupported("embed() with this dimension")
        if v is not NULL and len(v.data) > 1:
            raise RError("'length = %d' in coercion to 'logical(1)'" % len(v.data), call)
        k = v.data[0] if v is not NULL and v.data else None
        if k is None or k != k:
            raise RError("missing value where TRUE/FALSE needed", call)
    if n < k or k < 1:
        raise RError("wrong embedding dimension", call)
    if k != int(k):
        raise NotSupported("embed() with a dimension that isn't a whole number")
    k = int(k)
    rows = n - k + 1
    kind = "double" if dim is not None and x.type in NUMBERS else x.type
    with mem.reserve(rows * m * k, kind):
        data = []
        for lag in range(k - 1, -1, -1):
            for j in range(m):
                data += x.data[j * n + lag:j * n + lag + rows]
        if kind != x.type:
            data = [None if e is None else float(e) for e in data]
        return RVector(kind, data, {"dim": int_([rows, m * k])})


# ---------------------------------------------------------------- max.col

def _max_col(sess, call, args):
    given = dict(args)
    ties = _choice((yield from value(given["ties.method"], "max.col")) if "ties.method" in given else NULL,
                   ("random", "first", "last"))
    m = yield from needed(given, "m", "max.col", call)
    if is_df(m):
        n, columns = nrow_of(m), m.data
        if any(not isinstance(c, RVector) or c.type not in NUMBERS or c.attrs for c in columns):
            raise NotSupported("max.col() of a data frame with columns that aren't plain numbers")
        columns = [c.data for c in columns]
    else:
        if m is NULL:
            raise RError("'data' must be of a vector type, was 'NULL'", call)
        if not isinstance(m, RVector) or m.type not in NUMBERS or m.attrs and m.attrs.keys() - PLAIN_ATTRS:
            raise NotSupported("max.col() of this kind of value")
        dim = _plain_dim(m)
        n, k = dim if dim is not None and len(dim) == 2 else (len(m.data), 1)
        columns = None
    count = k if columns is None else len(columns)
    # (LIST_BYTES: a column of its own even of no rows)
    with mem.reserve(n, "integer", (n * count, "double"), extra_bytes=LIST_BYTES * count):
        if not n or not count:
            return RVector("integer", [None] * n)
        if columns is None:
            columns = [m.data[j * n:(j + 1) * n] for j in range(k)]
        return RVector("integer", [_largest(row, ties) for row in zip(*columns)])


def _largest(row, ties):
    """The place of row's largest element, from 1; None where one is missing."""
    if any(e is None or e != e for e in row):
        return None
    top = max(row)
    if ties == "last":
        return len(row) - row[::-1].index(top)
    at = row.index(top)
    if ties == "random" and len(row) > 1:
        # (?max.col: elements within 1e-5 of the row's largest finite magnitude are tied; within twice that here, so no
        # doubtful one is decided)
        near = 2e-5 * max((abs(e) for e in row if abs(e) != math.inf), default=0)
        most = row[0]
        for e in row[1:]:
            # (a tie with the largest so far draws a number too: set.seed(1); max.col(matrix(c(1, 1, 2), 1)); runif(1))
            if e == most or abs(e - most) <= near:
                raise NotSupported('max.col() of a row with a tie by random choice (ties.method "first" and "last" '
                                   'work)')
            most = max(most, e)
    return at + 1


# ---------------------------------------------------------------- rapply

def _rapply(sess, call, args):
    formals = ("object", "f", "classes", "deflt", "how")
    given = {k: v for k, v in args if k in formals}
    extra = [(k, v) for k, v in args if k not in formals]
    how = _choice((yield from value(given["how"], "rapply")) if "how" in given else NULL, ("unlist", "replace", "list"))
    x = yield from needed(given, "object", "rapply", call, own=True)
    f = yield from needed(given, "f", "rapply", call)
    classes = (yield from value(given["classes"], "rapply")) if "classes" in given else chr_(["ANY"])
    deflt = (yield from value(given["deflt"], "rapply", True)) if "deflt" in given else NULL
    if isinstance(x, RExpr):
        raise NotSupported("rapply() of an expression")
    if not isinstance(x, RList):
        raise RError("'object' must be a list or expression", call)
    if not isinstance(f, (RClosure, RBuiltin)):
        raise RError("invalid 'f' argument", call)
    if not isinstance(classes, RVector) or classes.type != "character":
        raise RError("invalid 'classes' argument", call)
    replace = how == "replace"
    # ("ANY" stands for every class as the first of classes only, R 4.5.3)
    every, wanted = classes.data[:1] == ["ANY"], set(classes.data)

    def walk(v, depth):
        if depth > DEEPEST:
            raise NotSupported("rapply() of lists nested deeper than %d" % DEEPEST)
        with mem.reserve(len(v.data), "list"):
            out = []
            for e in v.data:
                if isinstance(e, RExpr):
                    raise NotSupported("rapply() of an expression")
                if isinstance(e, RList):
                    e = yield from walk(e, depth + 1)
                elif e is NULL:
                    e = e if replace else RList([])
                elif every or not wanted.isdisjoint(class_of(e)):
                    was = e
                    _check_formals(f, 1, extra, "rapply()")
                    e = yield _invoke(f, [(None, e)], extra)
                    if replace and is_df(v) and (not isinstance(e, RVector) or len(e.data) != len(was.data)):
                        raise NotSupported("rapply(how = \"replace\") giving a data frame's column another length")
                elif not replace:
                    e = deflt
                out.append(e)
            attrs = v.attrs or {}
            if not replace:
                attrs = {k: a for k, a in attrs.items() if k == "names"}
            return RList(out, dict(attrs) or None)

    out = yield from walk(x, 0)
    if how == "unlist":
        return (yield _invoke(RBuiltin("unlist"), [(None, out)]))
    return out


ENTRIES = {name: on_need(name, steps) for name, steps in (
    ("arrayInd", _array_ind), ("kronecker", _kronecker), ("embed", _embed), ("max.col", _max_col), ("rapply", _rapply),
    ("%x%", lambda sess, call, args: _kronecker(sess, call, args, "%x%")))}
