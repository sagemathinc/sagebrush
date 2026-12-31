"""numpy.lib.scimath, which is numpy.emath: square roots, logarithms, powers and inverse functions whose results are complex
where the real function has none (after NumPy 2.5.1, lib/_scimath_impl.py, BSD-3-Clause, see NOTICE.md)."""
import numpy as np

__all__ = ["sqrt", "log", "log2", "logn", "log10", "power", "arccos", "arcsin", "arctanh"]


def _array(x):
    # (Sage mode's numbers that stay objects, pi or a RealField(100) number, have no answer here yet)
    x = np.asarray(x)
    if x.dtype.kind == "O":
        from numpy._more import _PLAIN, _sage_type, _shown
        for v in x.ravel().tolist():
            if _sage_type(v) and not isinstance(v, _PLAIN):
                raise NotImplementedError("numpy.emath's functions of %s are not implemented in Sagebrush" % _shown(v))
    return x


def _complex(x, when):
    # (x as an array, complex where a real element is one of `when`)
    x = _array(x)
    if np.any(np.isreal(x) & when(x)):
        return x.astype(np.complex64 if x.dtype.kind in "iu" and x.dtype.itemsize < 4 or x.dtype.name in ("float32", "complex64")
                        else np.complex128)
    return x


def _negative(x):
    return x < 0


def _outside(x):
    return abs(x) > 1


def sqrt(x):
    return np.sqrt(_complex(x, _negative))


def log(x):
    return np.log(_complex(x, _negative))


def log10(x):
    return np.log10(_complex(x, _negative))


def logn(n, x):
    x = _complex(x, _negative)
    n = _complex(n, _negative)
    return np.log(x) / np.log(n)


def log2(x):
    return np.log2(_complex(x, _negative))


def power(x, p):
    x = _complex(x, _negative)
    p = _array(p)
    if np.any(np.isreal(p) & (p < 0)):
        p = p * 1.0
    return np.power(x, p)


def arccos(x):
    return np.arccos(_complex(x, _outside))


def arcsin(x):
    return np.arcsin(_complex(x, _outside))


def arctanh(x):
    return np.arctanh(_complex(x, _outside))


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
