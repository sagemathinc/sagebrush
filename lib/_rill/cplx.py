"""Re() and Im(), and the product of two complex numbers in a matrix product (mat.py), as R 4.5.3 gives them
(rill-tests/arith/test_4.R).  The operators on complex numbers are the parts': parts/arithmetic/, parts/rounding/.

The product works on the parts as doubles, a missing part (R's NA) as None.  Where a step's result is NaN or NA, it is
the first such operand's, sign included, as R's arithmetic gives on x86-64 (_nan): that is decided here, not left to
the runtime's floating point, whose NaN payloads aren't kept in every state.  It is C's complex multiplication in its
Annex G form.
"""

import math

from . import mem
from .eval import RError
from .values import RVector, cplx_parts


def _nan(x, y, w):
    """What a step on x and y gives where it gives NaN: of an NA (None) or NaN operand, x's, or y's first when w
    (the operand order R's compiled step has, fitted: an x86-64 instruction keeps its first NaN operand), sign
    included (C's copysign reads it); else a new NaN, which x86-64 makes negative."""
    for v in ((y, x) if w else (x, y)):
        if v is None or v != v:
            return v
    return -math.nan


def _a(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = x + y
    return r if r == r else _nan(x, y, w)


def _s(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = x - y
    return r if r == r else _nan(x, y, w)


def _m(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = x * y
    return r if r == r else _nan(x, y, w)


def _v(x):
    """A part as a double for a test: NA as NaN."""
    return math.nan if x is None else x


def _isnan(x):
    return x is None or x != x


def _unit(x):
    """C's copysign(isinf(x) ? 1 : 0, x): an infinite part as a signed 1, any other as a signed 0."""
    x = _v(x)
    return math.copysign(1.0 if math.isinf(x) else 0.0, x)


def _zero_nan(x):
    """Annex G's copysign(0, x) for a NaN part (NA as +0), else x."""
    return math.copysign(0.0, _v(x)) if _isnan(x) else x


def _cmul(a, b, c, d, matrix=False):
    """(a+bi)(c+di) as C's Annex G multiplication: the plain products, then, where both parts are NaN, the infinite
    operands recovered from them (Inf * (NA+1i) is NaN+Infi)."""
    # (the operand order of each step, fitted to R 4.5.3's NA and NaN parts; outer() differs from scalar *)
    ac, bd, ad, bc = _m(a, c, not matrix), _m(b, d, not matrix), _m(a, d, 0), _m(b, c, 1)
    x, y = _s(ac, bd), _a(ad, bc, not matrix)
    if _isnan(x) and _isnan(y):
        inf = lambda p: p is not None and math.isinf(p)
        again = False
        if inf(a) or inf(b):
            a, b, c, d = _unit(a), _unit(b), _zero_nan(c), _zero_nan(d)
            again = True
        if inf(c) or inf(d):
            c, d, a, b = _unit(c), _unit(d), _zero_nan(a), _zero_nan(b)
            again = True
        if not again and any(inf(p) for p in (ac, bd, ad, bc)):
            a, b, c, d = [_zero_nan(p) for p in (a, b, c, d)]
            again = True
        if again:
            x, y = math.inf * (a * c - b * d), math.inf * (a * d + b * c)
    return x, y


def _part(imag):
    """Re() and Im(): a complex vector's real or imaginary parts (a part that is NA, NA), a number's value or 0,
    with the argument's attributes (R 4.5.3: Im(NA_real_) is 0)."""
    def f(sess, call, args):
        v = args[0][1]
        if not isinstance(v, RVector) or v.type == "character" or (v.attrs and "class" in v.attrs):
            raise RError("non-numeric argument to function", call)
        with mem.reserve(len(v.data), "double"):
            if v.type == "complex":
                data = []
                for z in v.data:
                    data.append(cplx_parts(z)[1 if imag else 0])
            elif imag:
                data = [0.0] * len(v.data)
            else:
                data = [None if e is None else (1.0 if e else 0.0) if v.type == "logical" else float(e)
                        for e in v.data]
            return RVector("double", data, dict(v.attrs) if v.attrs else None)
    return f


# the builtins base.py registers, by R name (each reached through base._lazy at its first call)
ENTRIES = {"Re": _part(False), "Im": _part(True)}
