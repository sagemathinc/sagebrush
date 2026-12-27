"""isapprox, isuniform, allbetween, allunique, numunique, issortedrows, mustBeSorted, underlyingType and
isUnderlyingType, from their documentation pages (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first
call).  What a page leaves open is refused; design/matlab.md, "Adding functions"."""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Sparse, Str, StrArr, ValueObj, _arr, _box, _dims, _err, _farr, _istext, _numel, _text, class_
from _matlab_fn import bi, bs

_NUMERIC = ("double", "single") + tuple(_m._INTS)


def _name(v):
    """a text argument in lower case, None for any other value"""
    return (_text(v) or "").lower() if _istext(v) else None


# ---- isapprox

# (its page's table: the tolerance of each level, and the one where A or B is single)
_LEVELS = {"verytight": (1e-15, 5e-7), "tight": (1e-12, 1e-6), "loose": (1e-8, 1e-4), "veryloose": (1e-3, 1e-2)}


def _tolerance(v, name):
    t = float(_farr(v).reshape(-1)[0].real) if class_(v) in ("double", "single") and _numel(v) == 1 and _farr(v).dtype.kind != "c" else -1.0
    if name == "relativetolerance":
        if not 0 <= t < 1:
            raise _err("isapprox: RelativeTolerance must be a real double or single scalar, at least 0 and less than 1.")
    elif not t >= 0:
        raise _err("isapprox: AbsoluteTolerance must be a nonnegative double or single scalar.")
    return t


@bs("isapprox", sparse=True)
def isapprox_(A, B, *args):
    """where |A-B| <= max(AbsoluteTolerance, RelativeTolerance*max(|A|,|B|)), for arrays of compatible sizes"""
    ca, cb = class_(A), class_(B)
    if type(A) is Sparse or type(B) is Sparse:
        raise _err("isapprox: sparse matrices are not supported in Sagebrush; use full(A).")
    if ca not in _NUMERIC or cb not in _NUMERIC:
        raise _err("isapprox: the inputs must be of a numeric class, not %s and %s." % (ca, cb))
    if ca != cb and "double" not in (ca, cb):
        raise _err("isapprox: comparing %s with %s is not supported in Sagebrush." % (ca, cb))
    single = "single" in (ca, cb)
    if len(args) == 1:
        level = _name(args[0])
        if level not in _LEVELS:
            raise _err('isapprox: the tolerance level must be "verytight", "tight", "loose" or "veryloose".')
        rel = tol = _LEVELS[level][single]
    else:
        given = {}
        if len(args) % 2:
            raise _err("isapprox: a tolerance level can't be combined with RelativeTolerance or AbsoluteTolerance, and each of these needs a value.")
        for k, v in zip(args[::2], args[1::2]):
            k = _name(k)
            if k not in ("relativetolerance", "absolutetolerance"):
                raise _err("isapprox: the options are RelativeTolerance and AbsoluteTolerance.")
            given[k] = _tolerance(v, k)
        # (one of them given: the other is 0; neither: both have the default)
        rest = 0.0 if given else _LEVELS["verytight"][single]
        rel, tol = given.get("relativetolerance", rest), given.get("absolutetolerance", rest)
    # (every value held is exact in double: the integers too, whose own subtraction would saturate)
    x, y = _farr(A), _farr(B)
    _m._broadcast(lambda a, b: a + b * 0, np.zeros(x.shape), np.zeros(y.shape))
    x, y = np.broadcast_arrays(x, y)
    with np.errstate(all="ignore"):
        infinite = lambda z: np.isinf(z.real) | np.isinf(z.imag)
        ix, iy = infinite(x), infinite(y)
        nan = np.isnan(x.real) | np.isnan(x.imag) | np.isnan(y.real) | np.isnan(y.imag)
        # (Inf-Inf and Inf <= tol*Inf: the page's formula has no meaning for them. With an absolute tolerance alone, an
        # infinite and a finite value are infinitely far apart)
        unclear = (ix | iy) & ~nan
        if rel == 0 and tol < _math.inf:
            unclear &= ix & iy
        if np.any(unclear):
            raise _err("isapprox: comparing an infinite value within a tolerance is not supported in Sagebrush (its documentation gives no rule).")
        near = lambda a, b, t: np.abs(a - b) <= np.maximum(t, rel * np.maximum(np.abs(a), np.abs(b)))
        r = near(x, y, tol)
        # (values so small that the relative tolerance's product may be rounded to a subnormal: all times 2^100, exactly)
        tiny = np.maximum(np.abs(x), np.abs(y)) < 2.0 ** -900
        if rel and np.any(tiny):
            up = lambda z: np.where(tiny, z, 0) * 2.0 ** 100
            r = np.where(tiny, near(up(x), up(y), tol * 2.0 ** 100), r)
        # (finite values whose difference or modulus is past the largest double: by a quarter of each)
        big = ~(ix | iy | nan) & (np.isinf(np.abs(x - y)) | np.isinf(np.abs(x)) | np.isinf(np.abs(y)))
        if np.any(big):
            r = np.where(big, near(x / 4, y / 4, tol / 4), r)
    return _box(np.array(r & ~nan & ~(ix | iy), dtype=bool))


# ---- isuniform

@bi("isuniform")
def isuniform_(nargout, v):
    """[tf, step]: whether the vector v has one finite step, to within 4*eps(max(abs(v))), and that step (else NaN)"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    cls = class_(v)
    d = _dims(v)
    if cls not in _NUMERIC or _arr(v).dtype.kind == "c" or len(d) != 2 or 1 not in d:
        raise _err("isuniform: the input must be a real numeric vector.")
    if 0 in d:
        raise _err("isuniform: an empty vector is not supported in Sagebrush (its documentation gives no rule).")
    x = _farr(v).reshape(-1)
    n = x.size
    step = _math.nan
    if n > 1 and not np.any(np.isnan(x)):
        first, last = float(x[0]), float(x[-1])
        same = bool(np.all(x == x[0]))
        if np.any(np.isinf(x)):
            if same or n == 2:
                raise _err("isuniform: a vector of two or of equal elements with an infinite one is not supported in Sagebrush (the rules of its documentation contradict each other).")
        elif same:
            step = 0.0
        else:
            mean = (last - first) / (n - 1)
            if _math.isinf(mean):
                mean = last / (n - 1) - first / (n - 1)
            if _math.isinf(mean) or cls == "single" and abs(mean) > float(np.finfo(np.float32).max):
                raise _err("isuniform: the step size is larger than the largest number of its class.")
            with np.errstate(over="ignore"):
                steps = x[1:] - x[:-1]
                off = float(np.max(np.abs(steps - mean)))
            top = _m._B["eps"].call(1, [_m._finish(np.array([[float(np.max(np.abs(x)))]]), "single" if cls == "single" else "double")])
            tol = 4 * float(_farr(top).reshape(-1)[0])
            if bool(np.all(steps == steps[0])):
                step = float(steps[0])
            elif off <= tol < abs(mean) and cls not in _m._INTS:
                # (the mean step: the page doesn't say which of the slightly different steps it gives)
                step = mean
            elif off <= tol:
                raise _err("isuniform: the steps are within the round-off of the elements, and Sagebrush can't tell whether they are equal (its documentation gives no rule).")
    tf = step == step
    if nargout < 2:
        return tf
    return [tf, _m._finish(np.array([[step]]), "single" if cls == "single" else "double")]


# ---- allbetween

# (interval type -> whether it leaves out the lower and the upper bound)
_INTERVALS = {"closed": (False, False), "open": (True, True), "openleft": (True, False), "closedright": (True, False),
              "openright": (False, True), "closedleft": (False, True)}


@bs("allbetween")
def allbetween_(A, lower, upper, interval=None, *rest):
    """whether every element of A lies between the bounds: a scalar, one for each column or row, or one for each element"""
    if rest or _name(interval) == "datavariables":
        raise _err("allbetween: DataVariables is for tables, which Sagebrush does not have.")
    ends = _INTERVALS.get("closed" if interval is None else _name(interval))
    if ends is None:
        raise _err('allbetween: the interval type must be "closed", "open", "openleft", "openright", "closedleft" or "closedright".')
    text = type(A) in (Str, StrArr)
    d = _dims(A)
    for v in (A, lower, upper):
        c = class_(v)
        if c not in _NUMERIC + ("logical", "char", "string", "datetime", "duration"):
            raise _err("allbetween: a value of class %s is not supported in Sagebrush." % c)
        if c in ("double", "single") and _farr(v).dtype.kind == "c":
            raise _err("allbetween: complex values are not supported in Sagebrush (its documentation gives no order for them).")
    for v in (lower, upper):
        c = class_(v)
        if text and not (c == "string" or c == "char" and _isrow(v)) or not text and c == "string" and not isinstance(A, ValueObj):
            raise _err("allbetween: bounds of class %s for values of class %s are not supported in Sagebrush." % (c, class_(A)))
        # (a text for strings or dates is one bound)
        b = (1, 1) if type(v) is Char and (text or isinstance(A, ValueObj)) else _dims(v)
        if b not in ((1, 1), d) and not (len(b) == 2 and (b == (1, d[1]) or b == (d[0], 1))):
            raise _err("allbetween: a bound must be a scalar, a row with an element for each column, a column with an element for each row, or of the size of A.")

    def below(a, b, strict):
        if not text:
            return bool(np.all(_arr((_m.lt if strict else _m.le)(a, b))))
        (p, dp), (q, dq) = ((["".join(v.rows())], (1, 1)) if type(v) is Char else _m._str_values(v) for v in (a, b))
        key = _m._utf16_key
        # (a missing string is in no order with another)
        return all(s is not None and t is not None and (key(s) < key(t) if strict else key(s) <= key(t))
                   for s, t in _m._str_pairs(p, dp, q, dq)[0])
    return below(lower, A, ends[0]) and below(A, upper, ends[1])


def _isrow(c):
    d = _dims(c)
    return len(d) == 2 and d[0] == 1 or 0 in d


# ---- allunique, numunique

def _columns(x, name):
    """the matrix x as columns to compare: for each, its keys (arrays, the first one first) and where it is missing"""
    d = _dims(x)
    if len(d) != 2:
        raise _err("%s: the input must be a matrix." % name)
    if type(x) in (Str, StrArr):
        vals = [_m._utf16_key(s) for s in ([x.s] if type(x) is Str else x.a)]
        rank = {s: i + 1 for i, s in enumerate(sorted({s for s in vals if s is not None}))}
        a = np.array([rank.get(s, 0) for s in vals], dtype=np.float64)
        gone = a == 0
    else:
        a = (x.a if isinstance(x, ValueObj) else _arr(x)).reshape(-1)
        gone = np.isnan(a.real) | np.isnan(a.imag) if a.dtype.kind in "fc" else np.zeros(a.shape, dtype=bool)
    return [(a[j * d[0]:(j + 1) * d[0]], gone[j * d[0]:(j + 1) * d[0]]) for j in range(d[1])]


def _count(name, x, opts):
    """(the number of distinct elements of x, or of its rows with "rows"; the number of all): each missing value is
    distinct"""
    rows = bool(opts)
    if rows and _name(opts[0]) != "rows":
        raise _err('%s: the only option is "rows".' % name)
    c = class_(x)
    if type(x) is Cell:
        if rows:
            raise _err('%s: "rows" does not support cell arrays.' % name)
        if not all(type(e) is Char and _isrow(e) for e in x.a):
            raise _err("%s: the elements of a cell array must be character vectors." % name)
        return len({_text(e) for e in x.a}), len(x.a)
    if c not in _NUMERIC + ("logical", "char", "string", "datetime", "duration"):
        raise _err("%s: an input of class %s is not supported in Sagebrush." % (name, c))
    if not rows:
        if c == "string":
            vals = [x.s] if type(x) is Str else x.a
            return len(set(vals) - {None}) + sum(s is None for s in vals), len(vals)
        a = (x.a if isinstance(x, ValueObj) else _arr(x)).reshape(-1)
        cols = [(a, np.isnan(a.real) | np.isnan(a.imag) if a.dtype.kind in "fc" else np.zeros(a.shape, dtype=bool))]
    else:
        cols = _columns(x, name)
        if not cols and _dims(x)[0]:
            raise _err("%s: rows without elements are not supported in Sagebrush." % name)
    n = cols[0][0].size if cols else 0
    if n == 0:
        return 0, 0
    keep = np.ones(n, dtype=bool)
    for _, gone in cols:
        keep &= ~gone
    keys = [k[keep] for a, _ in cols for k in ((a.real, a.imag) if a.dtype.kind == "c" else (a,))]
    m = int(np.count_nonzero(keep))
    if m == 0:
        return n, n
    order = np.arange(m, dtype=np.intp)
    for k in reversed(keys):
        order = order[_m._stable_order(k[order])]
    new = np.zeros(m - 1, dtype=bool)
    for k in keys:
        s = k[order]
        new |= s[1:] != s[:-1]
    return n - m + 1 + int(np.count_nonzero(new)), n


@bs("allunique")
def allunique_(A, *opt):
    """whether all elements of A, or with "rows" all its rows, are different; missing values are"""
    if len(opt) > 1:
        raise _err('allunique: the only option is "rows".')
    k, n = _count("allunique", A, opt)
    return k == n


@bs("numunique")
def numunique_(A, *opt):
    """the number of different elements of A, or with "rows" of different rows; each missing value counts"""
    if len(opt) > 1:
        raise _err('numunique: the only option is "rows".')
    return float(_count("numunique", A, opt)[0])


# ---- issortedrows, mustBeSorted

_DIRECTIONS = ("ascend", "descend", "monotonic", "strictascend", "strictdescend", "strictmonotonic")


def _sort_keys(a, gone, cplx, method):
    """a column's keys in the order ComparisonMethod names, 0 where it is missing"""
    a = np.where(gone, np.zeros((), dtype=a.dtype), a)
    if not cplx:
        # (the angle of a real number: 0, or pi for a negative one)
        return (np.abs(a.astype(np.float64)), a < 0) if method == "abs" else (a,)
    if method == "real":
        return a.real, a.imag
    size = np.abs(a)
    if np.any(np.isinf(size) & np.isfinite(a.real) & np.isfinite(a.imag)):
        raise _err("issortedrows: complex values whose magnitude is past the largest number are not supported in Sagebrush.")
    angle = np.angle(a)
    return size, np.where(size == 0, 0.0, np.where(angle <= -_math.pi, _math.pi, angle))


@bs("issortedrows")
def issortedrows_(A, *args):
    """whether the rows of A are sorted by its columns, or the ones given, a tie in one decided by the next"""
    c = class_(A)
    if c not in _NUMERIC + ("logical", "char", "string", "datetime", "duration"):
        raise _err("issortedrows: an input of class %s is not supported in Sagebrush." % c)
    columns = _columns(A, "issortedrows")
    nr, nc = _dims(A)
    args = list(args)
    order, named = list(range(1, nc + 1)), False
    if args and _m._isnumlike(args[0]) and type(args[0]) is not Char:
        v = _farr(args.pop(0))
        if v.dtype.kind == "c" or v.size == 0 or v.size != max(v.shape) or not all(k == _math.floor(k) and 0 < abs(k) <= nc for k in v.reshape(-1).tolist() if _math.isfinite(k)) or not np.all(np.isfinite(v)):
            raise _err("issortedrows: the columns must be a vector of nonzero integers, at most the number of columns in magnitude.")
        order, named = [int(k) for k in v.reshape(-1).tolist()], True
    ways = ["descend" if k < 0 else "ascend" for k in order]
    shared = False
    if args and (type(args[0]) in (Cell, StrArr) or _name(args[0]) in _DIRECTIONS):
        v = args.pop(0)
        given = [_name(e) for e in v.a] if type(v) is Cell else [(s or "").lower() for s in v.a] if type(v) is StrArr else [_name(v)]
        if any(w not in _DIRECTIONS for w in given):
            raise _err("issortedrows: a direction must be 'ascend', 'descend', 'monotonic', 'strictascend', 'strictdescend' or 'strictmonotonic'.")
        # (the direction decides, not the sign of a column, as sortrows' page says)
        # (a cell array of one direction is one for all columns only where no columns are named: the page asks for as many
        # as there are in the list of columns)
        shared = len(given) == 1 and not (named and type(v) is Cell)
        ways = given * len(order) if shared else given
        if len(ways) != len(order):
            raise _err("issortedrows: expected one direction, or one for each column.")
    opts = {"missingplacement": "auto", "comparisonmethod": "auto"}
    if len(args) % 2:
        raise _err("issortedrows: expected columns, a direction, and the options MissingPlacement and ComparisonMethod with a value each.")
    for k, v in zip(args[::2], args[1::2]):
        k, v = _name(k), _name(v)
        if k not in opts or v not in {"missingplacement": ("auto", "first", "last"), "comparisonmethod": ("auto", "real", "abs")}[k]:
            raise _err("issortedrows: the options are MissingPlacement ('auto', 'first' or 'last') and ComparisonMethod ('auto', 'real' or 'abs').")
        opts[k] = v
    method, placement = opts["comparisonmethod"], opts["missingplacement"]
    if method != "auto" and c not in _NUMERIC + ("logical",):
        raise _err("issortedrows: ComparisonMethod is for numeric input.")
    if nr == 0:
        return True
    if nc == 0:
        raise _err("issortedrows: rows without elements are not supported in Sagebrush.")
    cplx = c in ("double", "single") and _arr(A).dtype.kind == "c"
    if cplx and method == "auto" and not np.any(_arr(A).imag) and np.any(_arr(A).real < 0):
        raise _err("issortedrows: give 'ComparisonMethod' for a complex matrix without imaginary parts (its documentation leaves its order open).")
    # (tied: the pairs of neighboring rows that no column so far decides; vague: what the page leaves open and only
    # matters if nothing else shows that the rows aren't sorted)
    tied = np.ones(nr - 1, dtype=bool)
    vague = False
    fits = []
    for k, way in zip(order, ways):
        a, gone = columns[abs(k) - 1]
        strict = way.startswith("strict")
        if strict and np.any(gone):
            seen = np.zeros(nr, dtype=bool)
            seen[1:] |= tied
            seen[:-1] |= tied
            if k == order[0] or np.any(gone & seen):
                return False
            vague = True
        less, same = np.zeros(nr - 1, dtype=bool), np.ones(nr - 1, dtype=bool)
        for key in _sort_keys(a, gone, cplx, method):
            less |= same & (key[:-1] < key[1:])
            same &= key[:-1] == key[1:]
        g0, g1 = gone[:-1], gone[1:]
        one = g0 != g1
        same &= ~one
        fit = []
        for w in ("ascend", "descend"):
            ok = less if w == "ascend" else ~less & ~same
            first = placement == "first" or placement == "auto" and w == "descend"
            ok = np.where(one, g0 if first else g1, ok)
            fit.append(bool(np.all(ok | same | ~tied)))
        base = way[len("strict"):] if strict else way
        if base == "monotonic":
            if not any(fit):
                return False
            fits.append(fit)
        elif not fit[base == "descend"]:
            return False
        tied = tied & same
        if strict and np.any(tied):
            if k == order[-1] and len(order) == 1:
                return False
            vague = True
    if any(w.startswith("strict") for w in ways) and np.any(tied):
        return False
    if vague:
        raise _err("issortedrows: a strict direction where a column has equal elements that a later column decides, or a missing one after the deciding column, is not supported in Sagebrush (its documentation doesn't say what counts as a duplicate).")
    if shared and fits and not any(all(f[w] for f in fits) for w in (0, 1)):
        raise _err("issortedrows: one 'monotonic' for columns sorted in different directions is not supported in Sagebrush; give a direction for each column.")
    return True


@bi("mustBeSorted")
def mustBeSorted_(nargout, A, *args):
    """an error unless issorted(A, ...) is true"""
    if any(_name(a) == "rows" for a in args):
        raise _err("mustBeSorted: 'rows' is not an option.")
    if not _m.cond(_m._B["issorted"].call(1, [A, *args])):
        raise _m.MatlabError("Value must be sorted.", "MATLAB:validators:mustBeSorted")
    return _m.NOVAL


# ---- underlyingType, isUnderlyingType

@bs("underlyingType", sparse=True)
def underlyingType_(X):
    """the name of the class of X's data: its class, for every class Sagebrush has"""
    return Char(class_(X))


@bs("isUnderlyingType", sparse=True)
def isUnderlyingType_(X, typename):
    """whether underlyingType(X) is typename"""
    if not _istext(typename) or type(typename) is Char and not _isrow(typename):
        raise _err("isUnderlyingType: the type name must be a character vector or a string scalar.")
    return class_(X) == _text(typename)
