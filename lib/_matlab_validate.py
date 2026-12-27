"""MATLAB's validation functions (mustBeNumeric, mustBeMember, mustBeFile and the rest), for lib/_matlab.py.
Not imported by MATLAB mode's start: the first call of one of them loads this file (in the chunk matlab-validate,
web/lib-chunks.mts).
"""

import os as _os

import numpy as np

import _matlab as _m
from _matlab import Builtin, Cell, Char, MatlabError, NOVAL, Sparse, Str, StrArr, ValueObj, _B, _bi, _broadcast, _dims, _err, _farr, _isnumlike, _istext, _num2str_g, _numel, _numeric_class, _scalar, _text, class_, cond, isa_, isvarname_


def _vfail(msg, ident):
    raise MatlabError(msg, "MATLAB:validators:" + ident)


def _vnum(v):
    return _isnumlike(v) and type(v) is not Char


def _velems(v):
    values = _farr(v)
    return values


@_bi("mustBeNumeric")
def mustBeNumeric_(nargout, v):
    if not (_numeric_class(class_(v))):
        _vfail("Value must be numeric.", "mustBeNumeric")
    return NOVAL


@_bi("mustBeNumericOrLogical")
def mustBeNumericOrLogical_(nargout, v):
    if not (_numeric_class(class_(v)) or class_(v) == "logical"):
        _vfail("Value must be numeric or logical.", "mustBeNumericOrLogical")
    return NOVAL


@_bi("mustBeReal")
def mustBeReal_(nargout, v):
    # _isnumlike includes logical/char values. As isreal decides: a value stored complex, complex(1,0), is not real.
    # (empty values are ignored)
    real = v.pr.dtype.kind != "c" if type(v) is Sparse else _isnumlike(v) and (_m._sp.isreal(v) or _numel(v) == 0)
    if not real and _numel(v):
        _vfail("Value must be real.", "mustBeReal")
    return NOVAL


def _pred_validator(name, msg, pred, numeric=True, order=False):
    """Register an elementwise validator; admitted empty arrays skip pred.

    The default class check includes numeric, logical and char. Conversion to
    _farr still happens on empty input; only the predicate call is conditional.
    Successful validators return NOVAL, while _vfail supplies the identifier.
    """
    def g(nargout, v):
        if numeric and not (_numeric_class(class_(v)) or class_(v) in ("logical", "char")):
            _vfail(msg, name[0].lower() + name[1:])
        values = _farr(v)
        if order and values.dtype.kind == "c":
            # (the order of complex numbers is that of their real parts, as for < and >)
            values = values.real
        if values.size and not bool(np.all(pred(values))):
            _vfail(msg, name)
        return NOVAL
    _B[name] = Builtin(g, name)


_pred_validator("mustBeFinite", "Value must be finite.", lambda A: np.isfinite(A))
_pred_validator("mustBeNonNan", "Value must not be NaN.", lambda A: ~np.isnan(A))
_pred_validator("mustBePositive", "Value must be positive.", lambda A: A > 0, order=True)
_pred_validator("mustBeNonnegative", "Value must be nonnegative.", lambda A: A >= 0, order=True)
_pred_validator("mustBeNegative", "Value must be negative.", lambda A: A < 0, order=True)
_pred_validator("mustBeNonpositive", "Value must not be positive.", lambda A: A <= 0, order=True)
_pred_validator("mustBeNonzero", "Value must not be zero.", lambda A: A != 0)
_pred_validator("mustBeInteger", "Value must be integer.", lambda A: np.isfinite(A) & (A.real == np.floor(A.real)) & (A.imag == np.floor(A.imag)))


@_bi("mustBeNonempty")
def mustBeNonempty_(nargout, v):
    # (as isempty decides, its page says: a containers.Map without keys is empty, though its numel is 1)
    if cond(_B["isempty"].call(1, [v])):
        _vfail("Value must not be empty.", "mustBeNonempty")
    return NOVAL


@_bi("mustBeScalarOrEmpty")
def mustBeScalarOrEmpty_(nargout, v):
    if _numel(v) > 1:
        _vfail("Value must be scalar or empty.", "mustBeScalarOrEmpty")
    return NOVAL


def _all_empties(name, opt):
    if len(opt) > 1 or opt and not (_istext(opt[0]) and _text(opt[0]).lower() == "allow-all-empties"):
        raise _err("%s: the only option is 'allow-all-empties'." % name)
    return bool(opt)


def _shape_validator(name, msg, ok, option=False):
    """a validator of the value's size: ok(its dimensions)"""
    def g(nargout, v, *opt):
        if opt and not option:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        if not ok(_dims(v)) and not (option and _all_empties(name, opt) and _numel(v) == 0):
            _vfail(msg, name)
        return NOVAL
    _B[name] = Builtin(g, name)


def _vec_dims(d):
    return len(d) == 2 and 1 in d


# (a vector is 1-by-n or n-by-1, n = 0 too: zeros(1,0) is one, [] is not)
_shape_validator("mustBeVector", "Value must be a 1-by-n vector or an n-by-1 vector.", _vec_dims, option=True)
_shape_validator("mustBeVectorOrEmpty", "Value must be a 1-by-n vector, an n-by-1 vector, or empty.", lambda d: _vec_dims(d) or 0 in d)
_shape_validator("mustBeRow", "Value must be a row vector.", lambda d: len(d) == 2 and d[0] == 1)
_shape_validator("mustBeColumn", "Value must be a column vector.", lambda d: len(d) == 2 and d[1] == 1)
_shape_validator("mustBeMatrix", "Value must be a matrix.", lambda d: len(d) == 2)
_shape_validator("mustBeScalar", "Value must be a scalar.", lambda d: all(k == 1 for k in d))


@_bi("mustBeFloat")
def mustBeFloat_(nargout, v):
    if class_(v) not in ("double", "single"):
        _vfail("Value must be a floating-point array.", "mustBeFloat")
    return NOVAL


@_bi("mustBeSparse")
def mustBeSparse_(nargout, v):
    if type(v) is not Sparse and (not _isnumlike(v) or _numel(v)):
        _vfail("Value must be sparse.", "mustBeSparse")
    return NOVAL


def _cmp_validator(name, text, f):
    """Register a comparison with broadcast bounds, requiring every result true."""
    def g(nargout, v, c):
        values = _farr(v)
        bounds = _farr(c)
        if values.size and not bool(np.all(_broadcast(f, values, bounds))):
            _vfail("Value must be %s %s." % (text, _num2str_g(_scalar(c))), name)
        return NOVAL
    _B[name] = Builtin(g, name)


_cmp_validator("mustBeGreaterThan", "greater than", lambda a, c: a > c)
_cmp_validator("mustBeGreaterThanOrEqual", "greater than or equal to", lambda a, c: a >= c)
_cmp_validator("mustBeLessThan", "less than", lambda a, c: a < c)
_cmp_validator("mustBeLessThanOrEqual", "less than or equal to", lambda a, c: a <= c)


def _between(name, v, lo, hi, open_lo, open_hi, msg):
    values, low, high = _farr(v), _farr(lo), _farr(hi)
    above = _broadcast((lambda a, b: a > b) if open_lo else (lambda a, b: a >= b), values, low)
    below = _broadcast((lambda a, b: a < b) if open_hi else (lambda a, b: a <= b), values, high)
    if values.size and not bool(np.all(above) and np.all(below)):
        _vfail(msg, name)
    return NOVAL


@_bi("mustBeInRange")
def mustBeInRange_(nargout, v, lo, hi, *opt):
    """Inclusive bounds unless one or two flags exclude an endpoint."""
    flags = [_text(o).lower() if _istext(o) else None for o in opt]
    if len(flags) > 2 or any(f not in ("inclusive", "exclusive", "exclude-lower", "exclude-upper") for f in flags):
        raise _err("mustBeInRange: the boundary flags are 'inclusive', 'exclusive', 'exclude-lower' and 'exclude-upper'.")
    open_lo = "exclusive" in flags or "exclude-lower" in flags
    open_hi = "exclusive" in flags or "exclude-upper" in flags
    show = lambda b: _num2str_g(_scalar(b)) if _numel(b) == 1 else "the bounds given"
    return _between("mustBeInRange", v, lo, hi, open_lo, open_hi, "Value must be greater than %s%s, and less than %s%s." % (
        "" if open_lo else "or equal to ", show(lo), "" if open_hi else "or equal to ", show(hi)))


@_bi("mustBeBetween")
def mustBeBetween_(nargout, v, lo, hi, interval=None):
    kind = "closed" if interval is None else _text(interval).lower() if _istext(interval) else None
    ends = {"closed": (False, False), "open": (True, True), "openleft": (True, False), "closedright": (True, False),
            "openright": (False, True), "closedleft": (False, True)}.get(kind)
    if ends is None:
        raise _err("mustBeBetween: the interval types are 'closed', 'open', 'openleft', 'openright', 'closedleft' and 'closedright'.")
    if not all(_isnumlike(x) for x in (v, lo, hi)):
        raise _err("mustBeBetween: only numeric, logical and char values are supported in Sagebrush.")
    show = lambda b: _num2str_g(_scalar(b)) if _numel(b) == 1 else "the bounds given"
    return _between("mustBeBetween", v, lo, hi, ends[0], ends[1], "Value must be within the range specified by %s and %s." % (show(lo), show(hi)))


@_bi("mustBeMember")
def mustBeMember_(nargout, v, s):
    membership = _B["ismember"].f(1, v, s)
    if not cond(membership if _numel(membership) else True):
        s = StrArr([s.s], (1, 1)) if type(s) is Str else s
        items = [_text(element) for element in s.a] if type(s) is Cell else ([str(element) for element in s.a] if type(s) is StrArr else [_num2str_g(float(element)) for element in _farr(s).reshape(-1)])
        quote_items = type(s) is Cell or type(s) is StrArr
        # (one text is shown in the message, as the page has it; of numbers and arrays the page shows no message)
        one = quote_items and (_char_vector(v) or type(v) is Str and v.s is not None)
        _vfail(("Value\n    '%s'\nmust" % _text(v) if one else "Value must") + " be a member of this set:\n" + "\n".join("    " + ("'%s'" % item if quote_items else item) for item in items), "mustBeMember")
    return NOVAL


def _char_vector(v):
    return type(v) is Char and (len(_dims(v)) == 2 and _dims(v)[0] == 1 or tuple(_dims(v)) == (0, 0))


@_bi("mustBeText")
def mustBeText_(nargout, v):
    # A character vector is one row, or ''; a character matrix is not text here, alone or in a cell.
    if not (_char_vector(v) or type(v) is Str or type(v) is StrArr or (type(v) is Cell and all(_char_vector(e) for e in v.a))):
        _vfail("Value must be a character vector, string array, or cell array of character vectors.", "mustBeText")
    return NOVAL


@_bi("mustBeTextScalar")
def mustBeTextScalar_(nargout, v):
    # A character vector or a string scalar; not StrArr or Cell storage.
    if not (type(v) is Str or _char_vector(v)):
        _vfail("Value must be a character vector or string scalar.", "mustBeTextScalar")
    return NOVAL


@_bi("mustBeNonzeroLengthText")
def mustBeNonzeroLengthText_(nargout, v):
    # Every text of the value has characters: a string (array), a character vector, or a nonempty cell of them.
    if not ((type(v) is Str and v.s) or (type(v) is StrArr and all(v.a)) or (_char_vector(v) and v.a.size)
            or (type(v) is Cell and v.a and all(_char_vector(e) and e.a.size for e in v.a))):
        _vfail("Value must be text with one or more characters.", "mustBeNonzeroLengthText")
    return NOVAL


@_bi("mustBeA")
def mustBeA_(nargout, v, classes):
    names = [_text(e) for e in classes.a] if type(classes) is Cell else ([s for s in classes.a] if type(classes) is StrArr else [_text(classes)])
    if not any(isa_(v, Char(n)) for n in names):
        _vfail("Value must be of the following types: %s." % " or ".join("'%s'" % n for n in names), "mustBeA")
    return NOVAL


@_bi("mustBeUnderlyingType")
def mustBeUnderlyingType_(nargout, v, t):
    names = [_text(e) for e in t.a] if type(t) is Cell else [_text(t)]
    if class_(v) not in names:
        _vfail("Value must have one of these underlying types: %s." % ", ".join(names), "mustBeUnderlyingType")
    return NOVAL


@_bi("mustBeNonsparse")
def mustBeNonsparse_(nargout, v):
    if type(v) is Sparse and _numel(v):
        _vfail("Value must not be sparse.", "mustBeNonsparse")
    return NOVAL


@_bi("mustBeNonmissing")
def mustBeNonmissing_(nargout, v):
    # (NaN, in either part of a complex number; NaT and the NaN of durations)
    a = v.pr if type(v) is Sparse else _farr(v) if _isnumlike(v) else getattr(v, "a", None) if isinstance(v, ValueObj) else None
    if type(a) is np.ndarray and a.dtype.kind in "fc" and np.any(np.isnan(a)):
        _vfail("Value must not have missing data.", "mustBeNonmissing")
    # (missing: a missing string, and '' in a cell array of character vectors)
    if (type(v) is StrArr and any(x is None for x in v.a) or type(v) is Str and v.s is None
            or type(v) is Cell and any(type(e) is Char and not e.a.size for e in v.a)):
        _vfail("Value must not have missing data.", "mustBeNonmissing")
    return NOVAL


@_bi("mustBeValidVariableName")
def mustBeValidVariableName_(nargout, v):
    names = [_text(e) for e in v.a] if type(v) in (Cell, StrArr) and type(v) is not StrArr else ([s for s in v.a] if type(v) is StrArr else [_text(v)])
    bad = [n for n in names if not isvarname_(Char(n))]
    if bad:
        _vfail("These are not valid variable names: %s." % ", ".join("'%s'" % n for n in bad), "mustBeValidVariableName")
    return NOVAL


def _path_validator(name, what, ok):
    """every name of a text scalar, string array or cell array of character vectors is an existing file (or folder)"""
    def g(nargout, v):
        names = list(v.a) if type(v) is StrArr else [_text(e) for e in v.a] if type(v) is Cell else [_text(v)]
        bad = [n for n in names if not n or not ok(n)]
        if bad:
            _vfail("The following %s do not exist: %s." % (what, ", ".join("'%s'" % (n or "") for n in bad)), name)
        return NOVAL
    _B[name] = Builtin(g, name)


_path_validator("mustBeFile", "files", lambda n: _os.path.isfile(n))
_path_validator("mustBeFolder", "folders", lambda n: _os.path.isdir(n))


# ---- validateattributes. Its rules are those of its reference page and of MathWorks' topic on checking inputs with it.
# Where the pages leave a case open (named at each _va_open below), it is refused.


def _va_refuse(msg):
    return _err("validateattributes: " + msg, "Sagebrush:validateattributes:UnsupportedAttributes")


def _va_open(name, what):
    return _va_refuse("'%s' of %s isn't supported in Sagebrush." % (name, what))


def _va_number(name, v):
    """the number that follows an attribute's name: a real scalar"""
    if not _vnum(v) or type(v) is Sparse or _numel(v) != 1 or _farr(v).dtype.kind == "c":
        raise _va_refuse("'%s' must be followed by a real number." % name)
    return float(_scalar(v))


def _va_count(name, v):
    n = _va_number(name, v)
    if not (n >= 0 and n == np.floor(n) and np.isfinite(n)):
        raise _va_refuse("'%s' must be followed by a nonnegative integer." % name)
    return int(n)


def _va_size(name, v):
    a = _farr(v).reshape(-1) if _vnum(v) else np.zeros(0)
    if a.size < 2 or a.dtype.kind == "c" or not all(d != d or d >= 0 and d == np.floor(d) and np.isfinite(d) for d in a):
        raise _va_refuse("'size' must be followed by a vector of two or more nonnegative integers or NaN.")
    return [None if d != d else int(d) for d in a]


def _va_values(name, v):
    """the values an attribute is about; of a sparse matrix the stored ones, and one zero for all the others"""
    if not _vnum(v):
        raise _va_open(name, "an input of class %s" % class_(v))
    if type(v) is not Sparse:
        return _farr(v)
    a = v.pr.astype(np.complex128 if v.pr.dtype.kind == "c" else np.float64)
    return np.concatenate([a, np.zeros(1)]) if a.size < v.m * v.n else a


def _va_real_values(name, v):
    a = _va_values(name, v)
    if a.dtype.kind == "c":
        raise _va_open(name, "a complex input")
    return a


def _va_sign(name, ok):
    def f(v, _):
        a = _va_values(name, v)
        if a.dtype.kind == "c":
            # (complex numbers have no order: none is positive or negative, says the page)
            if not np.any(a.imag != 0):
                raise _va_open(name, "a complex input whose imaginary parts are all zero")
            return False
        return bool(np.all(ok(a)))
    return f


def _va_each(name, ok, values=_va_real_values):
    return lambda v, _: bool(np.all(ok(values(name, v))))


def _va_bound(name, ok):
    def f(v, n):
        a, b = _va_real_values(name, v), np.float64(_va_number(name, n))
        if "single" in (class_(v), class_(n)):
            # (a comparison of a single with a double is one of singles)
            a, b = a.astype(np.float32), b.astype(np.float32)
        return bool(np.all(ok(a, b)))
    return f


def _va_monotone(name, ok):
    def f(v, _):
        a = _va_real_values(name, _m._sp.full(v) if type(v) is Sparse else v)
        if np.any(np.isnan(a)):
            return False
        # (arrays are stored with their dimensions reversed: a column runs along the last axis)
        if not np.all(ok(a[..., 1:], a[..., :-1])):
            return False
        if a.shape[-1] == 1 and a.size > 1:
            # The page speaks of the elements of a column, and a row's columns have one element each. Whether a row
            # is taken as a vector it doesn't say: a row that is in order passes either way, another is refused.
            row = a.reshape(-1)
            if a.ndim != 2 or not np.all(ok(row[1:], row[:-1])):
                raise _va_open(name, "a row that is not in that order")
        return True
    return f


def _va_real(v, _):
    a = _va_values("real", v)
    if a.dtype.kind == "c" and not np.any(a.imag != 0):
        raise _va_open("real", "a complex input whose imaginary parts are all zero")
    return a.dtype.kind != "c"


def _va_diag(v, _):
    d = _dims(v)
    if len(d) != 2:
        return False
    if type(v) is Sparse:
        columns = np.repeat(np.arange(v.n), np.diff(np.asarray(v.jc)))
        return not np.any((np.asarray(v.ir) != columns) & (v.pr != 0))
    a = _va_values("diag", v)
    return not np.any((a != 0) & (np.arange(d[1])[:, None] != np.arange(d[0])[None, :]))


def _va_has_size(v, n):
    want, have = _va_size("size", n), _dims(v)
    k = max(len(want), len(have))
    same = all(w is None or w == h for w, h in zip(want + [1] * (k - len(want)), have + (1,) * (k - len(have))))
    if same and len(want) != len(have):
        raise _va_refuse("a 'size' with another number of dimensions than the input has isn't supported in Sagebrush "
                         "where only dimensions of 1 make the difference.")
    return same


def _va_integer(a):
    return np.isfinite(a) & (a == np.floor(a))


# name: (does the input have it; what follows "Expected input to be "; the end of MATLAB's identifier or None). The
# number after a name, if it has one, stands for %s.
# MATLAB's words are here where MathWorks' page prints them ('size', 'increasing', 'nonnegative', '<', '>'; '<=', '>=' and
# 'decreasing' are put alike) or where MATLAB's output was recorded, with its identifier (test/matlab-signal.test.ts,
# test/b1080-matlab.test.ts). The others are Sagebrush's own, and so is their identifier: see _VA_OWN.
_VA = {
    "2d": (lambda v, _: len(_dims(v)) == 2, "an array with two dimensions", None),
    "3d": (lambda v, _: len(_dims(v)) <= 3, "an array with at most three dimensions", None),
    "column": (lambda v, _: len(_dims(v)) == 2 and _dims(v)[1] == 1, "a column (N-by-1)", None),
    "row": (lambda v, _: len(_dims(v)) == 2 and _dims(v)[0] == 1, "a row (1-by-N)", None),
    "scalar": (lambda v, _: all(k == 1 for k in _dims(v)), "a single value (1-by-1)", None),
    "scalartext": (lambda v, _: type(v) is Str or _char_vector(v), "one text: a string scalar or a character vector", None),
    "vector": (lambda v, _: _vec_dims(_dims(v)), "a row, a column or a single value", None),
    "square": (lambda v, _: len(_dims(v)) == 2 and _dims(v)[0] == _dims(v)[1], "a matrix with as many rows as columns", None),
    "diag": (_va_diag, "a matrix that is zero off its diagonal", None),
    "nonempty": (lambda v, _: 0 not in _dims(v), "an array without a dimension of 0", None),
    "nonsparse": (lambda v, _: type(v) is not Sparse, "a full array, not a sparse one", None),
    "binary": (_va_each("binary", lambda a: (a == 0) | (a == 1)), "made of zeros and ones", None),
    "even": (_va_each("even", lambda a: _va_integer(a) & _va_integer(a / 2)), "made of even integers", None),
    "odd": (_va_each("odd", lambda a: _va_integer(a) & ~_va_integer(a / 2)), "made of odd integers", None),
    "integer": (_va_each("integer", _va_integer), "integer-valued", "expectedInteger"),
    "real": (_va_real, "real", "expectedReal"),
    "finite": (_va_each("finite", np.isfinite, _va_values), "free of Inf and NaN", None),
    "nonnan": (_va_each("nonnan", lambda a: ~np.isnan(a), _va_values), "free of NaN", None),
    "nonnegative": (_va_sign("nonnegative", lambda a: a >= 0), "nonnegative", "expectedNonnegative"),
    "nonzero": (_va_each("nonzero", lambda a: a != 0, _va_values), "free of zeros", None),
    "positive": (_va_sign("positive", lambda a: a > 0), "positive", "expectedPositive"),
    "decreasing": (_va_monotone("decreasing", lambda a, b: a < b), "strictly decreasing", None),
    "increasing": (_va_monotone("increasing", lambda a, b: a > b), "strictly increasing", None),
    "nondecreasing": (_va_monotone("nondecreasing", lambda a, b: a >= b), "in ascending order (equal neighbors allowed)", None),
    "nonincreasing": (_va_monotone("nonincreasing", lambda a, b: a <= b), "in descending order (equal neighbors allowed)", None),
}
_VA_NUMBER = {
    "size": (_va_has_size, "of size %s", None),
    "numel": (lambda v, n: _numel(v) == _va_count("numel", n), "an array with number of elements equal to %s", "incorrectNumel"),
    "ncols": (lambda v, n: _dims(v)[1] == _va_count("ncols", n), "an array whose number of columns is %s", None),
    "nrows": (lambda v, n: _dims(v)[0] == _va_count("nrows", n), "an array whose number of rows is %s", None),
    "ndims": (lambda v, n: len(_dims(v)) == _va_count("ndims", n), "an array whose number of dimensions is %s", None),
    ">": (_va_bound(">", lambda a, b: a > b), "an array with all of the values > %s", None),
    ">=": (_va_bound(">=", lambda a, b: a >= b), "an array with all of the values >= %s", None),
    "<": (_va_bound("<", lambda a, b: a < b), "an array with all of the values < %s", None),
    "<=": (_va_bound("<=", lambda a, b: a <= b), "an array with all of the values <= %s", None),
}
# Sagebrush's own identifiers: Sagebrush:validateattributes:not_square and the like, with these for the signs
_VA_OWN = {">": "above", ">=": "at_least", "<": "below", "<=": "at_most"}
# ('numeric' in the message is the list of its classes)
_VA_NUMERIC = "double, single, uint8, uint16, uint32, uint64, int8, int16, int32, int64"


def _va_names(v, what):
    """a list of names: text, a string array, or a cell array (of an attribute list, with numbers in it)"""
    items = [Char(s) if s is not None else None for s in v.a] if type(v) is StrArr else list(v.a) if type(v) is Cell else [v] if _istext(v) else None
    if items is None or what == "classes" and not all(_istext(c) for c in items):
        raise _err("validateattributes: %s must be a cell array%s, or a string array." % (
            what, " of character vectors, a character vector" if what == "classes" else ""), "Sagebrush:validateattributes:InvalidList")
    return items


def _va_label(names):
    """the function's name and the words for the input in a message, from the arguments after the attributes"""
    if len(names) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    names = list(names)
    # (a number alone, or last, is the argument's index; an empty or missing name is ignored)
    index = names.pop() if names and (len(names) == 3 or len(names) == 1 and not _istext(names[0])) else None
    if index is not None:
        n = _scalar(index) if _vnum(index) and _numel(index) == 1 else None
        if type(n) is complex or n is None or not (n >= 1 and n == np.floor(n) and np.isfinite(n)):
            raise _va_refuse("the argument index must be a positive integer.")
        index = int(n)
    names = [Char("") if class_(n) == "missing" else n for n in names]
    if not all(_istext(n) for n in names):
        raise _va_refuse("the names of the function and of the variable must be character vectors or string scalars.")
    func, var = ([_text(n) or "" for n in names] + ["", ""])[:2]
    if index is None:
        return func, var or "input"
    return func, "input number %d%s" % (index, ", %s," % var if var else "")


@_bi("validateattributes")
def validateattributes_(nargout, value, classes, attributes, *names):
    """Refuse a value that has none of the classes or lacks one of the attributes, which are checked in their order."""
    # (validateattributes has no outputs: x = validateattributes(...) is MATLAB:maxlhs)
    if nargout >= 1:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    func, label = _va_label(names)
    matlab = "MATLAB:" + (func + ":" if func else "")

    def fail(what, ident):
        e = _err("Expected %s to be %s" % (label, what), ident)
        # (uncaught, it is reported as "Error using" that function)
        e._using = func or False
        raise e
    checks, items = [], _va_names(attributes, "attributes")
    while items:
        name = items.pop(0)
        name = _text(name) if name is not None and _istext(name) else None
        if name not in _VA and name not in _VA_NUMBER:
            raise _va_refuse("%s is not one of the attributes." % ("'%s'" % name if name is not None else "a value where a name is expected"))
        if name in _VA_NUMBER and (not items or type(attributes) is not Cell):
            raise _va_refuse("'%s' must be followed by a number, in a cell array." % name)
        checks.append((name, items.pop(0) if name in _VA_NUMBER else None))
    kinds = _va_names(classes, "classes")
    # (no class at all: any will do)
    if kinds and not any(isa_(value, c) for c in kinds):
        fail("one of these types:\n\n%s\n\nInstead its type was %s." % (
            ", ".join(_VA_NUMERIC if _text(c) == "numeric" else _text(c) for c in kinds), class_(value)), matlab + "invalidType")
    for name, number in checks:
        ok, what, ident = _VA[name] if number is None else _VA_NUMBER[name]
        if ok(value, number):
            continue
        if name == "size":
            what = what % "x".join("NaN" if d is None else str(d) for d in _va_size(name, number)) + (
                " when it is actually size " + "x".join(str(d) for d in _dims(value)))
        elif number is not None:
            what = what % _num2str_g(_va_number(name, number))
        fail(what + ".", matlab + ident if ident else "Sagebrush:validateattributes:not_" + _VA_OWN.get(name, name))
    return NOVAL


validateattributes_._takes_sparse = True


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
