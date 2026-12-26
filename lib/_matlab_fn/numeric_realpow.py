"""realpow (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call)."""

import numpy as np

import _matlab as _m
from _matlab import _arr, _err, _isnumlike, _istext, Char, Sparse
from _matlab_fn import bs


def _values(x):
    """the elements of x that a rule on their signs has to look at (a sparse matrix's stored ones)"""
    return x.pr if type(x) is Sparse else _arr(x)


def _complex_power(x, y):
    """whether an element of x.^y is complex: a negative base with a finite exponent that is no integer (asked of the
    operands, as a complex power can round to 0)"""
    b, e = _values(x), _values(y)
    if b.dtype.kind not in "if" or e.dtype.kind != "f" or not np.any(b < 0) or not np.any((e != np.floor(e)) & ~np.isnan(e)):
        return False
    neg = _m._B["lt"].call(1, [x, 0.0])
    part = _m._B["ne"].call(1, [y, _m._B["floor"].call(1, [y])])
    number = _m._B["eq"].call(1, [y, y])
    at = _m._B["times"].call(1, [_m._B["times"].call(1, [neg, part]), number])
    return bool(np.any(_values(at) != 0))


@bs("realpow", sparse=True)
def realpow_(x, y):
    """x.^y for real arrays of compatible sizes; an element whose power is complex is an error"""
    for v in (x, y):
        if type(v) is not Char and (_istext(v) or not _isnumlike(v) and type(v) is not Sparse):
            raise _err("realpow: the inputs must be numeric.")
        if _values(v).dtype.kind == "c":
            raise _err("realpow: the inputs must be real.")
    if all(_m.class_(v).startswith(("int", "uint")) for v in (x, y)) and np.any(_values(y) < 0):
        raise _err("realpow: with integer types the exponents must be nonnegative.")
    if _complex_power(x, y):
        raise _err("Realpow produced complex result.")
    return _m._B["power"].call(1, [x, y])
