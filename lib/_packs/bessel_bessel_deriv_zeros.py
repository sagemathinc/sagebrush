"""scipy.special's derivatives and zeros of Bessel functions, spherical and Riccati-Bessel functions for Sagebrush, over the
kernel of engine/algo-bessel-bessel-deriv-zeros.

Names, arguments, result types and messages are SciPy 1.18.1's, seen from outside.  Values are for real arguments, each
computed by itself to about one unit in the last place of its terms; engine/algo-bessel-bessel-deriv-zeros/SPEC.md lists
the points where SciPy's differ.  A value that can't be had with a correct digit raises NotImplementedError.
"""

from operator import index

import numpy as np
import _algos

from scipy.special import _loop, _unsupported

_KINDS = {"jvp": (0, "jv"), "yvp": (1, "yv"), "ivp": (2, "iv"), "kvp": (3, "kv"),
          "h1vp": (0, "hankel1"), "h2vp": (1, "hankel2")}
_SPHERICAL = {"spherical_jn": 0, "spherical_yn": 1, "spherical_in": 2, "spherical_kn": 3}
_ZEROS = {"jn_zeros": 0, "yn_zeros": 1, "jnp_zeros": 2, "ynp_zeros": 3}
# (the most the kernel's phases and shifted orders keep their digits for: its MAX_ORDER, MAX_DERIVATIVE, MAX_DEGREE)
_MAX_DERIVATIVE = 1000
_MAX_DEGREE = 2 ** 39


def _call(kernel, arrays, numbers):
    return _algos.call("bessel", "bessel-deriv-zeros-" + kernel, arrays, numbers)


def _refused(name, why):
    return NotImplementedError("scipy.special.%s: %s" % (name, why))


def _floats(a):
    return np.ascontiguousarray(a, dtype=np.float64).reshape(-1)


def _values(name, kernel, orders, xs, numbers, limits, asked=None):
    """the kernel's arrays of values for two arrays of one shape; `limits`: what it takes at most, in words; `asked`: the
    two as the caller gave them, for a refusal"""
    if xs.size == 0:
        return [np.empty(0), np.empty(0)]
    flags, *parts = _call(kernel, (_floats(orders), _floats(xs)), numbers)
    why, at = flags.tolist()
    if why:
        at = int(at)
        shown = "%r, %r" % tuple(np.broadcast_to(a, xs.shape).reshape(-1)[at].item() for a in asked or (orders, xs))
        raise _refused(name, "at (%s) %s" % (shown, limits if why == 1 else "no digit of the value is certain"))
    return parts


def _count(n):
    """n as SciPy takes the order of a derivative"""
    message = "n must be a non-negative integer"
    try:
        n = index(n)
    except TypeError:
        raise TypeError(message) from None
    if n < 0:
        raise ValueError(message)
    return n


def derivative(name, v, z, n):
    """jvp, yvp, ivp, kvp, h1vp, h2vp"""
    which, ufunc = _KINDS[name]
    n = _count(n)
    if type(v) in (int, float) and type(z) in (int, float) and name[0] != "h" and 0 < abs(z) < 300 and abs(v) < 300 and n < _MAX_DERIVATIVE:
        value = _number("derivative", v, z, (which, n))
        if value is not None:
            return value
    if type(v) is int and not -2 ** 63 <= v < 2 ** 63:
        v = float(v)
    order = np.asarray(v)
    # (SciPy fails at v - n first)
    if n and order.dtype.kind in "SU":
        raise TypeError("ufunc 'subtract' did not contain a loop with signature matching types (%r, dtype('int64')) -> None" % order.dtype)
    if n and order.dtype.kind == "O" and order.ndim == 0:
        order.item() - n
    if n:
        # (what v - n is: an array's dtype, no longer a Python number's, and no bool)
        v = order.astype(np.int64) if order.dtype.kind == "b" else order
    # (v and z in the loop's types, as the function itself gets them: beside a float32 the order 1.99999999 is 2)
    asked = order, np.asarray(z)
    loop, (v, z) = _loop(ufunc, (v, z), True, real=1)
    if loop in "FD":
        raise _refused(name, "a complex argument is not supported in Sagebrush")
    single = loop == "f"
    try:
        v, z = np.broadcast_arrays(v, z)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s %s " % (v.shape, z.shape)) from None
    if n > _MAX_DERIVATIVE:
        raise _refused(name, "derivatives beyond the %dth are not supported in Sagebrush" % _MAX_DERIVATIVE)
    hankel = name[0] == "h"
    parts = _values(name, "hankel" if hankel else "derivative", v, z, (which, n),
                    "the order is beyond 2**40 in absolute value, where the digits are lost", asked)
    if hankel:
        out = np.empty(z.size, dtype=np.complex128)
        out.real, out.imag = parts
    else:
        out = parts[0]
        if name == "kvp" and n % 2:
            out[out == 0] = -0.0  # (a value below 0, too small for a double)
    if single:
        with np.errstate(over="ignore", under="ignore"):
            out = out.astype(np.complex64 if hankel else np.float32)
    return out.reshape(z.shape)[()]


def _number(kernel, order, x, numbers):
    """the value for two plain numbers, or None if it has none: a loop over numbers shouldn't pay for the arrays' rules"""
    flags, *parts = _call(kernel, (np.array([order], dtype=np.float64), np.array([x], dtype=np.float64)), numbers)
    return parts[0][0] if flags[0] == 0 else None


def spherical(name, n, z, derivative):
    """spherical_jn, spherical_yn, spherical_in, spherical_kn"""
    if type(n) is int and type(z) in (int, float) and 0 <= n <= _MAX_DEGREE and 0 < abs(z) < 1e300:
        value = _number("spherical", n, z, (_SPHERICAL[name], bool(derivative)))
        if value is not None:
            return value
    n, z = np.asarray(n), np.asarray(z)
    if n.dtype.kind == "c":
        raise _unsupported("remainder")
    # (a degree is cut to an integer; one that isn't finite has no value)
    given = n
    if n.dtype.kind == "f":
        n = np.where(np.isfinite(n), np.trunc(n), np.nan)
    elif n.dtype.kind not in "biu":
        n = n.astype(np.int64)
    if z.dtype.kind == "b" and name != "spherical_kn":
        raise TypeError("The numpy boolean negative, the `-` operator, is not supported, use the `~` operator or the "
                        "logical_not function instead.")
    if z.dtype.kind in "OSU" or not np.can_cast(z.dtype, np.complex128, "safe"):
        if z.dtype.kind in "OSU":
            z >= 0  # (NumPy's own error, as in SciPy)
        raise _unsupported("_" + name + "_d" * bool(derivative))
    if z.dtype.kind == "c":
        raise _refused(name, "a complex argument is not supported in Sagebrush")
    # (only k_n has a single precision result: SciPy's others go through a double)
    single = name == "spherical_kn" and z.dtype == np.float32
    z, n, given = np.broadcast_arrays(z, n, given)
    kind = _SPHERICAL[name]
    out = _values(name, "spherical", n, z, (kind, bool(derivative)), "the degree is beyond 2**39, where the digits are lost")[0]
    if name in ("spherical_jn", "spherical_yn", "spherical_in"):
        if given.dtype.kind == "f":
            # (SciPy has the values for z < 0 by reflection, with the parity of the degree as it was given: one that is
            # no integer counts as odd, so an even degree it is cut to has the other sign)
            other = (given % 2 != 0) & (n % 2 == 0) & (z < 0) & ((z != -np.inf) | (name == "spherical_in"))
            if other.any():
                out[other.reshape(-1)] *= -1
        _scipys_ends(name, n.reshape(-1), given.reshape(-1) % 2 != 0, z.reshape(-1).astype(np.float64), derivative, out)
    if single:
        with np.errstate(over="ignore", under="ignore"):
            out = out.astype(np.float32)
    return out.reshape(z.shape)[()]


def _scipys_ends(name, n, odd, z, derivative, out):
    """SciPy's values at 0 and infinity in `out`: signs of zeros; j_n' and i_n' at 0 also for a degree that has none; y_n' at 0
    for n >= 1, where the limit from the right is inf.  odd: whether the degree counts as odd, as it was given"""
    origin, far = z == 0, np.isinf(z)
    if name != "spherical_in" and far.any():
        negative = (z < 0) & (odd ^ (name == "spherical_yn") ^ bool(derivative))
        out[far & (n >= 0) & (negative ^ (bool(derivative) & (n == 0)))] = -0.0
    if derivative and origin.any():
        if name == "spherical_yn":
            some = origin & (n >= 1)
            out[some] = np.where(np.signbit(z[some]), -np.inf, np.nan)
        else:
            out[origin & ~(n >= 0)] = 0.0
            if name == "spherical_jn":
                out[origin & (n == 0)] = -0.0


def zeros(name, n, nt):
    """the first nt zeros of J_n, Y_n, J_n' or Y_n' for integers n >= 0, nt > 0"""
    got = _call("zeros", (), (_ZEROS[name], n, nt))
    if type(got) is int:
        raise _refused(name, "orders and counts beyond 2**40 are not supported in Sagebrush" if got == -11
                       else "a zero could not be enclosed")
    return got[0]


def riccati(name, n, x):
    """riccati_jn, riccati_yn"""
    if not (np.isscalar(n) and np.isscalar(x)):
        raise ValueError("arguments must be scalars.")
    message = "n must be a non-negative integer"
    if isinstance(n, (str, bytes, complex, np.complexfloating)):
        raise TypeError(message)
    if n == np.inf or n == -np.inf:
        raise OverflowError("cannot convert float infinity to integer")
    if n != n or n != int(n) or n < 0:
        raise ValueError(message)
    if np.asarray(x).dtype.kind not in "biuf":
        raise _unsupported("_rctj" if name == "riccati_jn" else "_rcty")
    n = int(n)
    if n > _MAX_DEGREE:
        raise _refused(name, "degrees beyond 2**39 are not supported in Sagebrush")
    return tuple(_call("riccati", (), (name == "riccati_yn", n, float(x))))
