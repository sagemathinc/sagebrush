"""SciPy's parabolic cylinder functions (scipy.special.pbdv, pbvv, pbwa, pbdv_seq, pbvv_seq, pbdn_seq) over the kernels of
engine/algo-parabolic-parabolic-cylinder, whose values are within 0.51 units in the last place.

Names, arguments, result types and messages are those SciPy 1.18.1 shows from outside.  The values differ where SciPy's are
wrong or missing: see the docstrings in lib/scipy/special.py."""

import numpy as np
import _algos
from _numpy import _admit_work
from scipy.special import _loop, _unsupported, _weak

_KIND = {"pbdv": 0, "pbvv": 1, "pbwa": 2}


def _refuse(name, *args):
    raise NotImplementedError("scipy.special.%s(%s): a value for these arguments is not in Sagebrush yet" % (name, ", ".join(map(repr, args))))


def pair(func, args, kw):
    """The ufuncs pbdv, pbvv and pbwa: (values, derivatives)."""
    name = func.__name__
    subok = np._check_subok(kw.pop("subok", True))
    if kw:
        raise NotImplementedError("scipy.special.%s: keyword arguments (%s) are not supported in Sagebrush" % (name, ", ".join(sorted(kw))))
    if len(args) in (3, 4):
        raise NotImplementedError("scipy.special.%s: positional out is not supported in Sagebrush" % name)
    if len(args) != 2:
        raise TypeError("%s() takes from 2 to 4 positional arguments but %d %s given" % (name, len(args), "was" if len(args) == 1 else "were"))
    dtype, arrays = _loop(name, args, False)
    if any(type(x) is int for x in args) and all(a.dtype.kind == "b" for x, a in zip(args, arrays) if not _weak(x)):
        dtype = "d"  # (a Python integer makes booleans int64)
    try:
        shape = np.broadcast_shapes(*(a.shape for a in arrays))
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s " % " ".join(str(a.shape) for a in arrays)) from None
    size = int(np.prod(shape, dtype=float))
    _admit_work(size * 5 * 16, "scipy.special." + name)
    # (a single number serves all elements as it is; float32 is computed as float64 and rounded once)
    columns = [np.ascontiguousarray((a if a.size == 1 and size else np.broadcast_to(a, shape)).reshape(-1).astype(dtype).astype(np.float64)) for a in arrays]
    f, d, bad = _algos.call("parabolic", "parabolic-cylinder", columns, (_KIND[name],))
    if bad[0] >= 0:
        _refuse(name, *(float(c[0 if c.size == 1 else int(bad[0])]) for c in columns))
    if dtype == "f":
        with np.errstate(all="ignore"):
            f, d = f.astype(np.float32), d.astype(np.float32)
    return tuple(np._ufunc_result(func, args, y.reshape(shape), subok, index=i) for i, y in enumerate((f, d)))


def _scalars(*args):
    if not all(np.isscalar(a) for a in args):
        raise ValueError("arguments must be scalars.")


def _real(x):
    # (a NumPy complex number gives its real part, with NumPy's warning, as in SciPy)
    if isinstance(x, (str, bytes, complex)) and not isinstance(x, np.generic):
        raise TypeError("must be real number, not " + type(x).__name__)
    return float(x)


def _orders(name, kind, v, count, x):
    """The function at the orders v - int(v), one further from 0 each time: (values, derivatives)"""
    f, d, bad = _algos.call("parabolic", "parabolic-cylinder-seq", (), (kind, v, count - 1, x))
    if bad[0] >= 0:
        _refuse(name, v, x)
    return f, d


def sequence(name, v, x):
    """pbdv_seq and pbvv_seq"""
    _scalars(v, x)
    count = abs(int(v)) + 1
    v, x = _real(v), _real(x)
    # (from 0 to 1 SciPy gives the order v + 1 too)
    return _orders(name, _KIND[name[:4]], v, 2 if 0 <= v < 1 else count, x)


def integer_sequence(n, z):
    """pbdn_seq"""
    _scalars(n, z)
    if isinstance(n, (str, bytes, complex)):
        raise _unsupported("floor")
    if np.floor(n) != n:
        raise ValueError("n must be an integer.")
    n = int(n)
    if isinstance(z, (str, bytes)):
        raise TypeError("must be real number, not " + type(z).__name__)
    z = complex(z)
    count = max(abs(n), 1 if n == 0 else 0) + 1  # (for n = 0 SciPy gives D_1 too)
    if z != z or not np.isfinite(z) and z.imag:
        # (as large as the answer: refused, if it is, before it is made)
        _algos.room("parabolic", "parabolic-cylinder-complex", (), (count - 1, 1.0, 1.0))
        return tuple(np.full(count, complex(np.nan, np.nan)) for _ in range(2))
    if z.imag == 0:
        f, d = _orders("pbdn_seq", 0, float(n), count, z.real)
        return f.astype(np.complex128), d.astype(np.complex128)
    if n < 0:
        raise NotImplementedError("scipy.special.pbdn_seq: a negative order with a complex argument is not in Sagebrush yet")
    got = _algos.call("parabolic", "parabolic-cylinder-complex", (), (count - 1, z.real, z.imag))
    if type(got) is int or got[2][0] >= 0:
        _refuse("pbdn_seq", n, z)
    out = tuple(np.empty(count, np.complex128) for _ in range(2))
    for a, parts in zip(out, got):
        a.real, a.imag = parts[:, 0], parts[:, 1]
    return out
