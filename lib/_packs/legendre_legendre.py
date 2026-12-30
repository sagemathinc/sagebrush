"""Legendre functions, the kernels of engine/algo-legendre-legendre: SciPy's legendre_p and assoc_legendre_p with their _all
forms, lpmv, lqmn, lqn, and MATLAB's legendre.  (Spherical harmonics, which the kernels have too, are
lib/_packs/scattered_spherical_harmonics.py's.)

Each value is computed with about 100 bits and rounded once: the nearest double but in rare cases, or the nearest float32
where SciPy's result is one.  Where SciPy 1.18.1 differs from the functions' definitions, the definition counts:
- the second derivatives of P_n^m at x = 1 and -1, and the first ones with norm=True, are the one-sided limits;
- at infinite x a value is the limit, and beyond the doubles it is an infinity with its sign, not NaN;
- lqmn and lqn give infinities with their sign at 1 and -1 (from inside the interval; SciPy: 1e300), and the values at large
  |x| and between -1.1 and -1, where SciPy's are wrong.
Not here: complex arguments.
"""

import operator

import numpy as np
import _algos

_PLAIN, _ASSOCIATED, _FERRERS = 0, 1, 4
# engine/algo-legendre-legendre's N_MAX: beyond it a factor of the recurrences is no exact double
_N_MAX = 2 ** 24 - 1


def _call(name, kernel, arrays, numbers):
    got = _algos.call("legendre", kernel, arrays, numbers)
    if type(got) is int:
        raise NotImplementedError(f"{name}: a degree or order above {_N_MAX}")
    return got


def _flat(a):
    """The numbers of an array in a row, as the kernels take them."""
    return np.ascontiguousarray(a, dtype=np.float64).ravel()


def _numbers(name, args):
    """The arguments as arrays, for a loop over float32 or float64, and whether it is the former."""
    from scipy.special import _unsupported
    args = [np.asarray(a) for a in args]
    if any(a.dtype.kind not in "biufc" or not np.can_cast(a.dtype, "D" if a.dtype.kind == "c" else "d", "safe") for a in args):
        raise _unsupported(name)
    if any(a.dtype.kind == "c" for a in args):
        raise NotImplementedError(f"scipy.special.{name}: complex argument")
    return args, all(np.can_cast(a.dtype, "f", "safe") for a in args)


# ------------------------------------------------------------------ at points

def points(name, n, m, x, other, norm, diff, single):
    """The function `name` of scipy.special at the points of arrays of one shape, with `diff` derivatives, as SciPy returns it.
    `other`: phi, or where assoc_legendre_p has branch_cut=3, or None."""
    kind = _PLAIN if name == "legendre_p" else _ASSOCIATED
    got, = _call("scipy.special." + name, "legendre-points",
                 (_flat(n), _flat(m), _flat(x), None if other is None else _flat(other)), (kind, bool(norm), diff))
    got = got.reshape((diff + 1,) + x.shape)
    if kind == _ASSOCIATED and other is None and not x.all():
        # (a zero is 0.0 but for the degree |m| + 1, x times a number, which has SciPy's sign, that of _associated for one value)
        n, m, x = _flat(n), _flat(m), _flat(x)
        at = np.flatnonzero((x == 0) & (np.abs(m) == n - 1))
        got.reshape(-1)[at] = np.where((m > 0) & (m % 2 == 1), -x, x)[at]
    return got.astype("f" if single else "d", copy=False)


def ferrers(m, v, x):
    """lpmv at the points of three lists: a list, with None where it isn't for the kernel (a degree or order that isn't whole or
    is infinite, NaN, |m| > v, |x| > 1)."""
    m, v, x = np.array(m, dtype=np.float64), np.array(v, dtype=np.float64), np.array(x, dtype=np.float64)
    n = np.where(v < 0, -v - 1, v)
    ours = (m == np.floor(m)) & (v == np.floor(v)) & (np.abs(m) <= n) & (n <= _N_MAX) & (np.abs(x) <= 1)
    out = [None] * len(x)
    i = np.flatnonzero(ours)
    if i.size:
        got, = _call("scipy.special.lpmv", "legendre-points", (n[i], m[i], x[i], None), (_FERRERS, 0, 0))
        for j, value in zip(i.tolist(), got.tolist()):
            out[j] = value
    return out


# ------------------------------------------------------------------ all degrees and orders

def _derivatives(diff_n, received=False, known="0, 1, and 2"):
    if not isinstance(diff_n, (int, np.integer)) or diff_n < 0:
        raise ValueError("diff_n must be a non-negative integer" + (f", received: {diff_n}." if received else ""))
    if diff_n > 2:
        raise ValueError(f"diff_n is currently only implemented for orders {known}, received: {diff_n}.")
    return int(diff_n)


def _whole(value, name):
    """A degree or order as assoc_legendre_p_all takes it: no float, not even a whole one."""
    if not isinstance(value, (int, np.integer, np.bool_)) or value < 0:
        raise ValueError(f"{name} must be a non-negative integer.")
    return int(value)


def _degree(n):
    """A degree as legendre_p_all and lqn take it: 3.0 too."""
    if isinstance(n, np.ndarray) and n.ndim == 0:
        n = n[()]
    if not isinstance(n, (int, float, np.number, np.bool_)) or isinstance(n, np.complexfloating):
        raise TypeError("n must be a non-negative integer")
    if not n >= 0 or n != np.floor(n) or n == np.inf:
        raise ValueError("n must be a non-negative integer")
    return int(n)


def _table(name, kind, n, m, x, other, norm, diff, single):
    if max(n, m) > _N_MAX:
        raise NotImplementedError(f"scipy.special.{name}: a degree or order above {_N_MAX}")
    if other is not None:
        x, other = np.broadcast_arrays(x, other)
    shape = (n + 1,) + (() if kind == _PLAIN else (2 * m + 1,)) + x.shape
    got = _call("scipy.special." + name, "legendre-table", (_flat(x), None if other is None else _flat(other)),
                (kind, norm, diff, n, m))
    return got[0].reshape((diff + 1,) + shape).astype("f" if single else "d", copy=False)


def legendre_p_all(n, z, diff_n):
    n = _degree(n)
    diff_n = _derivatives(operator.index(diff_n))
    (z,), single = _numbers("legendre_p_all", (z,))
    return _table("legendre_p_all", _PLAIN, n, 0, z, None, False, diff_n, single)


def assoc_legendre_p_all(n, m, z, branch_cut, norm, diff_n):
    from scipy.special import _norm, _unsupported
    m, n = _whole(m, "m"), _whole(n, "n")
    diff_n = _derivatives(diff_n, received=True)
    norm = _norm(norm, diff_n)
    cut = np.asarray(branch_cut)
    if not np.can_cast(cut.dtype, "l", "safe"):
        raise _unsupported("assoc_legendre_p_all")
    (z,), single = _numbers("assoc_legendre_p_all", (z,))
    return _table("assoc_legendre_p_all", _ASSOCIATED, n, m, z, cut == 3, norm, diff_n, single)


# ------------------------------------------------------------------ the second kind

def _second(name, m, n, z):
    z = np.asarray(z)
    if z.dtype.kind == "c":
        raise NotImplementedError(f"scipy.special.{name}: complex argument")
    z = z.astype(np.float64)
    if max(n, m) > _N_MAX:
        raise NotImplementedError(f"scipy.special.{name}: a degree or order above {_N_MAX}")
    q, dq = _call("scipy.special." + name, "legendre-second", (_flat(z),), (m, n))
    shape = (m + 1, n + 1) + z.shape
    return q.reshape(shape), dq.reshape(shape)


def lqmn(m, n, z):
    if not np.isscalar(m) or m < 0:
        raise ValueError("m must be a non-negative integer.")
    if not np.isscalar(n) or n < 0:
        raise ValueError("n must be a non-negative integer.")
    return _second("lqmn", int(m), int(n), z)


def lqn(n, z):
    q, dq = _second("lqn", 0, _degree(n), z)
    return q[0], dq[0]


# ------------------------------------------------------------------ MATLAB

def column(n, x, normalization):
    """MATLAB's legendre: a row of the orders 0 to n for each number of a one-dimensional array in [-1, 1], or None for a degree
    the kernel doesn't take."""
    if n > _N_MAX:
        return None
    return _call("legendre", "legendre-column", (_flat(x),), (n, ("unnorm", "sch", "norm").index(normalization)))[0]
