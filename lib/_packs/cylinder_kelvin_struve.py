"""The Kelvin and Struve functions of scipy.special, over the kernels of engine/algo-cylinder-kelvin-struve.

Arguments, result types and messages are SciPy 1.18.1's, through scipy.special's own rules for a ufunc's loop.  Where
the values differ from SciPy's on purpose (SciPy is wrong there, or has no value):
- itstruve0 for |x| > 30, where SciPy's is wrong (6.30 at 50, the integral is 3.2445);
- at infinite x the limit where there is one: struve(1, inf) is 2/pi, ker(inf) is 0, itstruve0(inf) is inf;
- struve and modstruve are 0 at x = 0 for the orders -1.5, -2.5, ..;
- the lists of zeros have any length (SciPy's ber_zeros(1200) doesn't return).
An order beyond 2**30, and ber, bei, berp, beip beyond 2**40, raise NotImplementedError.
"""

import math

import numpy as np
import _algos

from scipy import special as _sc
from _numpy import _admit_work

# (their numbers in the kernels: ONE and TWO in engine/algos-cylinder/src/kelvin_struve.rs)
_KELVIN = ("ber", "bei", "ker", "kei", "berp", "beip", "kerp", "keip")
_WHICH = {name: i for i, name in enumerate(_KELVIN + ("itstruve0", "it2struve0", "itmodstruve0", "struve", "modstruve"))}


def _arguments(name, args, kw, nin, nout):
    """the loop's type, the arguments broadcast, and subok, after the checks of scipy.special's other functions"""
    subok = np._check_subok(kw.pop("subok", True))
    if kw:
        raise NotImplementedError("scipy.special.%s: keyword arguments (%s) are not supported in Sagebrush" % (name, ", ".join(sorted(kw))))
    if nin < len(args) <= nin + nout:
        raise NotImplementedError("scipy.special.%s: positional out is not supported in Sagebrush" % name)
    if len(args) != nin:
        raise TypeError("%s() takes from %d to %d positional arguments but %d %s given" % (name, nin, nin + nout, len(args), "was" if len(args) == 1 else "were"))
    c, arrs = _sc._loop(name, args, False)
    if c == "f" and any(type(x) is int for x in args) and all(a.dtype.kind == "b" for x, a in zip(args, arrs) if not _sc._weak(x)):
        c = "d"  # (a Python integer makes booleans alone the default integer)
    try:
        shape = np.broadcast_shapes(*(a.shape for a in arrs))
    except ValueError:
        shapes = " ".join(str(a.shape) for a in arrs)
        raise ValueError("operands could not be broadcast together with shapes %s " % shapes) from None
    return c, arrs, shape, subok


def _column(a, c, shape):
    # (as the loop reads it: a float32 loop rounds a number to float32 first; what is one number is given once)
    if a.size != 1 and a.shape != shape:
        a = np.broadcast_to(a, shape)
    return np.ascontiguousarray(a.astype(c), dtype=np.float64).reshape(-1)


def _inside(name, outside, cols):
    i = int(outside[0])
    if i >= 0:
        at = tuple(float(x[i if x.size > 1 else 0]) for x in cols)
        raise NotImplementedError("scipy.special.%s(%s): %s" % (name, ", ".join(map(repr, at)),
                                  "an order beyond 2**30" if len(at) == 2 else "an argument beyond 2**40"))


def ufunc(f, name, nin, args, kw):
    """f(*args), for the public function f: ber .. keip, the integrals, struve and modstruve"""
    c, arrs, shape, subok = _arguments(name, args, kw, nin, 1)
    n = math.prod(shape)
    if n == 0:
        return np._ufunc_result(f, args, np.empty(shape, c), subok, index=0)
    _admit_work(8 * n * (nin + 2), "scipy.special." + name)
    cols = [_column(a, c, shape) for a in arrs]
    values, outside = _algos.call("cylinder", "kelvin-struve", cols, (_WHICH[name],))
    if nin == 2:
        # (as SciPy: any order at 0, also NaN, and an infinite one at small x)
        v, x = cols
        if not np.isfinite(v).all():
            values[np.broadcast_to(np.isnan(v) & (x == 0) | (v == np.inf) & (0 <= x) & (x <= 2), n)] = 0
    _inside(name, outside, cols)
    return np._ufunc_result(f, args, values.astype(c, copy=False).reshape(shape), subok, index=0)


def kelvin(f, args, kw):
    c, (x,), shape, subok = _arguments("kelvin", args, kw, 1, 4)
    c = "F" if c == "f" else "D"
    if x.size == 0:
        return tuple(np._ufunc_result(f, args, np.empty(shape, c), subok, index=i) for i in range(4))
    _admit_work(8 * x.size * 10, "scipy.special.kelvin")
    x = _column(x, c.lower(), shape)
    *got, outside = _algos.call("cylinder", "kelvin", (x,), ())
    _inside("kelvin", outside, (x,))
    out = []
    for i, a in enumerate(got):
        z = np.empty(x.size, c)
        z.real, z.imag = a[::2], a[1::2]
        out.append(np._ufunc_result(f, args, z.reshape(shape), subok, index=i))
    return tuple(out)


def zeros(name, nt):
    """the first nt positive zeros of one function, or the eight lists of kelvin_zeros"""
    if not np.isscalar(nt):
        raise ValueError("nt must be positive integer scalar.")
    if isinstance(nt, (complex, np.complexfloating, str, bytes)):
        raise _sc._unsupported("floor")
    if nt != np.inf and nt != -np.inf and (nt != nt or nt != int(nt)) or nt <= 0:
        raise ValueError("nt must be positive integer scalar.")
    # (an infinite one is int()'s OverflowError; a number of zeros that no memory holds is refused by the kernel's need)
    n = min(int(nt), 2 ** 62)
    which = 8 if name == "kelvin_zeros" else _WHICH[name[:-6]]
    got = _algos.call("cylinder", "kelvin-zeros", (), (which, n))
    if type(got) is int:
        raise NotImplementedError("scipy.special.%s: a zero beyond the 2**36th" % name)
    return got if which == 8 else got[0]
