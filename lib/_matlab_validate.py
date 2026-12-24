"""MATLAB's validation functions (mustBeNumeric, mustBeMember, mustBeFile and the rest), for lib/_matlab.py.
Not imported by MATLAB mode's start: the first call of one of them loads this file (in the chunk matlab-more,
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
    if _numel(v) == 0:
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
        items = [_text(element) for element in s.a] if type(s) is Cell else ([str(element) for element in s.a] if type(s) is StrArr else [_num2str_g(float(element)) for element in _farr(s).reshape(-1)])
        quote_items = type(s) is Cell or type(s) is StrArr
        _vfail("Value must be a member of this set:\n" + "\n".join("    " + ("'%s'" % item if quote_items else item) for item in items), "mustBeMember")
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
        _vfail("Value must be one of the following types: %s." % " or ".join("'%s'" % n for n in names), "mustBeA")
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
        _vfail("Value must be nonsparse.", "mustBeNonsparse")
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


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
