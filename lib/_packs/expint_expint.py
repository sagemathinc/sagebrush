"""The exponential, sine, cosine and hyperbolic integrals of scipy.special and MATLAB mode's expint, over the kernels of
engine/algo-expint-expint.

SciPy's conventions, but for these values (engine/algo-expint-expint/SPEC.md has all of them): where SciPy 1.18.1 overflows early
(expi from 709.8, shichi from 710.5), underflows early (expn from 709.8), gives nan beside a part that overflowed or
at an infinite argument that has a limit, or is on the wrong side of a cut (its complex functions from |z| = 25 or so on), the
value here is the function's.  Odd functions keep the sign of a zero, and E_n takes any order n >= 0.
"""

import warnings

import numpy as np
import _algos

_WHICH = {"exp1": 0, "expi": 1, "sici": 2, "shichi": 3}


def _complex(which, z):
    got = _algos.call("expint", "expint_complex", (np.frombuffer(z, dtype=np.float64),), (which,))
    return [np.frombuffer(v, dtype=np.complex128) for v in got]


def ufunc(name, columns):
    """The results of the ufunc for its arguments, contiguous 1-D arrays of one length and of the loop's type: a list of float64 or
    complex128 arrays."""
    x = columns[-1]
    kind = np.complex128 if x.dtype.kind == "c" else np.float64
    if not x.size:
        return [np.empty(0, kind)] * (2 if name in ("sici", "shichi") else 1)
    columns = [c if c.dtype == kind else c.astype(kind) for c in columns]
    if name == "expn":
        values, truncated = _algos.call("expint", "expint_order", columns, ())
        if truncated[0]:
            # (the caller of the ufunc)
            warnings.warn("floating point number truncated to an integer", RuntimeWarning, stacklevel=3)
        return [values]
    if kind is np.complex128:
        return _complex(_WHICH[name], columns[0])
    return list(_algos.call("expint", "expint", columns, (_WHICH[name],)))


def matlab_expint(A):
    """MATLAB's expint of a float64 or complex128 array: real where every value is.  A negative number is on the upper side
    of the cut, a complex one on the side of its imaginary part's sign, also a zero's."""
    x = np.ascontiguousarray(A).ravel()
    if not x.size:
        return np.empty(A.shape)
    if x.dtype.kind != "c" and not np.any(x < 0):
        return _algos.call("expint", "expint", (x,), (0,))[0].reshape(A.shape)
    values = _complex(4, x.astype(np.complex128))[0]
    if x.dtype.kind != "c":
        values[np.isnan(x)] = np.nan  # (a real NaN's value has no imaginary part)
    return values.reshape(A.shape)
