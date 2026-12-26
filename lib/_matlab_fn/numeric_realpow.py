"""realpow (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call)."""

import _matlab as _m
from _matlab import _arr, _err, _isnumlike, _istext, Sparse
from _matlab_fn import bs


def _kind(x):
    return (x.pr if type(x) is Sparse else _arr(x)).dtype.kind


@bs("realpow", sparse=True)
def realpow_(x, y):
    """x.^y for real arrays of compatible sizes; an element whose power is complex is an error"""
    for v in (x, y):
        if _istext(v) or not _isnumlike(v) and type(v) is not Sparse:
            raise _err("realpow: the inputs must be numeric.")
        if _kind(v) == "c":
            raise _err("realpow: the inputs must be real.")
    r = _m._B["power"].call(1, [x, y])
    if _kind(r) == "c":
        raise _err("Realpow produced complex result.")
    return r
