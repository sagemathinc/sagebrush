"""Bessel functions of real order and complex argument (engine/algo-cylinder-bessel-complex), for scipy.special and MATLAB."""

import numpy as np
import _algos

_FUNCTIONS = {"j": 0, "y": 1, "i": 2, "k": 3, "h1": 4, "h2": 5}
# scipy.special's names: the function, and whether it is the scaled form
_SCIPY = {"jv": ("j", 0), "yv": ("y", 0), "iv": ("i", 0), "kv": ("k", 0), "hankel1": ("h1", 0), "hankel2": ("h2", 0),
          "jve": ("j", 1), "yve": ("y", 1), "ive": ("i", 1), "kve": ("k", 1), "hankel1e": ("h1", 1), "hankel2e": ("h2", 1)}
# (beyond this order the kernel has no correct digits)
_LAST_ORDER = 2.0 ** 44


def values(function, scaled, order, z):
    """The function ("j", "y", "i", "k", "h1", "h2") at the orders and arguments, which are broadcast: a complex128 array.
    A part that overflows is an infinity with its sign.  NaN for a NaN or infinite argument and for |order| > 2^44."""
    order, z = np.asarray(order, np.float64), np.asarray(z, np.complex128)
    shape = np.broadcast_shapes(order.shape, z.shape)
    n = 1
    for d in shape:
        n *= d
    if n == 0:
        return np.empty(shape, np.complex128)
    # (one order for all arguments, the usual case, goes in as one number, and so does one argument)
    order, z = (np.ascontiguousarray(a if a.size == 1 else np.broadcast_to(a, shape)).reshape(-1) for a in (order, z))
    parts = [np.ascontiguousarray(p) for p in (z.real, z.imag)]
    got = np.empty(n, np.complex128)
    got.real, got.imag = _algos.call("cylinder", "bessel-complex", (order, *parts), (_FUNCTIONS[function], scaled, n))
    return got.reshape(shape)


def scipy(name, order, z):
    """scipy.special's function of this name for complex z: a complex128 array.

    Unlike SciPy 1.18.1, which gives up and returns NaN there, it has values beyond |z| = 2^51 (iv, kv: 2^31), and infinities with
    their signs where yv or kv overflow off the positive real axis, as jv and iv have in both.  As in SciPy a Hankel function
    that overflows is NaN, and so is a pole at z = 0, but for yv's infinity."""
    function, scaled = _SCIPY[name]
    order, z = np.asarray(order, np.float64), np.asarray(z, np.complex128)
    if function == "j" and np.any((np.abs(order) > _LAST_ORDER) & np.isfinite(order) & np.isfinite(z) & (z != 0)):
        # (SciPy has 0 for some of these)
        raise NotImplementedError("scipy.special.%s: an order beyond 2**44 with a complex argument is not supported in Sagebrush" % name)
    got = values(function, scaled, order, z)
    lost = ~np.isfinite(got)
    if name != "yv" and lost.any():
        if function not in ("h1", "h2"):
            lost &= z == 0
        got[lost] = complex(np.nan, np.nan)
        if name == "hankel2":
            got[lost & (z == 0) & (order == 0)] = complex(np.nan, np.inf)
    return got


def matlab(function, scaled, order, z):
    """MATLAB's besselj, bessely, besseli, besselk or besselh: a complex128 array.  At z = 0 each part is its limit from the
    right.  At +Inf I and K are their limits too; every other infinite argument gives NaN, as besselj has it for real Z."""
    order, z = np.asarray(order, np.float64), np.asarray(z, np.complex128)
    if np.any((np.abs(order) > _LAST_ORDER) & np.isfinite(order)):
        raise ValueError("Sagebrush covers orders up to 2^44")
    got = values(function, scaled, order, z)
    if function in "ik":
        end = (z.real == np.inf) & (z.imag == 0) & np.isfinite(order)
        if np.any(end):
            got[end] = np.inf if function == "i" and not scaled else 0.0
    return got
