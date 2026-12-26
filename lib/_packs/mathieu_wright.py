"""scipy.special's wrightomega, wright_bessel and log_wright_bessel, over the kernels of engine/algo-mathieu-wright.

Names, arguments, result types and errors are those of SciPy 1.18.1's ufuncs.  A float32 or complex64 result is the
double's, rounded once.  Where the values part from SciPy's on purpose:
- wrightomega on both sides of its cuts Im z = +-pi, Re z <= -1: no double is pi, so a z whose imaginary part is the
  double nearest pi lies below the cut, and one with the double nearest -pi above the other.  SciPy takes the second for
  a point beyond it: wrightomega(-3 - 3.141592653589793j) is -0.0525 (SciPy: -4.505).
- at an infinite z with a part beyond the cuts, or an infinite imaginary part, the value is the limit:
  wrightomega(complex(-inf, 4)) is -inf + 0.858j (SciPy: -inf + 4j), as at Re z = -1e300 in both.
- Phi(0, 0; x) = 0 for every x, at x = inf too (SciPy: inf there).
"""

import numpy as np
import _algos

from scipy.special import _loop

_PLAIN = {"out", "where", "subok"}
_OTHER = {"casting", "order", "dtype", "signature", "sig"}


def _call(f, args, kw, nin, complex_ok, compute):
    """f(*args, **kw) as a ufunc of SciPy's: compute(char, columns) has the values of its loop `char`, a flat
    array as long as the longest of the columns, which are flat, of one length or of length 1."""
    name = f.__name__
    if not nin <= len(args) <= nin + 1:
        raise TypeError("%s() takes from %d to %d positional arguments but %d were given" % (name, nin, nin + 1, len(args)))
    for k in kw:
        if k in _OTHER:
            raise NotImplementedError("scipy.special.%s: keyword arguments (%s) are not supported in Sagebrush" % (name, k))
        if k not in _PLAIN:
            raise TypeError("%s() got an unexpected keyword argument '%s'" % (name, k))
    subok, out, where = np._check_subok(kw.get("subok", True)), kw.get("out"), kw.get("where", True)
    if len(args) > nin:
        if "out" in kw:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        out = args[nin]
        np._high_out(out)
        args = args[:nin]
    scalar = out is not Ellipsis
    out = np._ufunc_out(out) if scalar else None
    np._out_writeable(out)
    given = args
    if nin > 1:
        # (beside other arguments a Python int of any size is a weak number)
        args = [float(x) if type(x) is int and not -2**63 <= x < 2**63 else x for x in args]
    char, arrays = _loop(name, args, complex_ok)
    if (char in "fd" and any(type(x) is int for x in args)
            and all(a.dtype.kind == "b" for x, a in zip(args, arrays) if type(x) not in (int, float, complex))):
        char = "d"  # (a Python int makes bools int64)
    dt = np.dtype(char)
    np._out_cast(name, dt, out, "same_kind")
    mask = None if where is True else np._where_mask(None, where, None)
    shape = np._float_out_shape([a.shape for a in arrays], out, mask)
    if mask is not None:
        # (an element left out is not computed: NaN goes straight through)
        arrays = [np.where(mask, a.astype(char), dt.type(np.nan)) for a in arrays]
    n = 1
    for d in shape:
        n *= d
    # (the kernels take a column of one number for one that repeats it; where all are, one value is all there is to compute)
    columns = [(a if a.size == 1 else np.broadcast_to(a, shape)).astype(char).ravel() for a in arrays]
    if n == 0:
        result = np.empty(shape, char)
    else:
        result = compute(char, columns).astype(char)
        # (one value for an out= or where= of more)
        result = (result if result.size == n else np.full(n, result[0], dt)).reshape(shape)
    if out is None:
        return np._ufunc_result(f, given, result, subok, scalar)
    np._store(out, result if mask is None else np.where(mask, result, out), name)
    return out


def _checked(name, got, columns):
    """The values, or the refusal of the first element that has none."""
    i = int(got[-1][0])
    if i >= 0:
        raise NotImplementedError("scipy.special.%s(%s): no value to double precision: it is lost beside the numbers it is the difference of"
                                  % (name, ", ".join(repr(c[i if c.size > 1 else 0].item()) for c in columns)))
    return got[:-1]


def omega(f, args, kw):
    def compute(char, columns):
        z, = columns
        if char in "fd":
            got = _algos.call("mathieu", "wright-omega", (z.astype("d"), None), ())
            return _checked("wrightomega", got, columns)[0]
        z = z.astype("D")
        re, im = _checked("wrightomega", _algos.call("mathieu", "wright-omega", (z.real.copy(), z.imag.copy()), ()), columns)
        w = np.empty(z.shape, "D")
        w.real, w.imag = re, im
        return w

    return _call(f, args, kw, 1, True, compute)


def bessel(f, args, kw, log):
    def compute(char, columns):
        got = _algos.call("mathieu", "wright-bessel", [c.astype("d") for c in columns], (log,))
        return _checked(f.__name__, got, columns)[0]

    return _call(f, args, kw, 3, False, compute)
