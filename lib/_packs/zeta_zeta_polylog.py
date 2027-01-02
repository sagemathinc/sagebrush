"""Zeta, the Hurwitz zeta function, the polylogarithm and Lerch's Phi for real orders, over the kernels of
engine/algo-zeta-zeta-polylog: for scipy.special's zetac, spence and zeta(x, q) at q far below 0, and for Sage mode's
zeta, hurwitz_zeta, polylog and dilog.

Values are right to 0.51 units in the last place, but next to a function's zero, where the error is absolute.  A complex
value is right relative to its modulus: a part that is far smaller than the other (2^-51 of it, or less) can have no right
digit and the wrong sign (SPEC.md there, Claims).
"""

import math

import numpy as np
import _algos
from _special import NotCovered, PoleError


def _call(kernel, arrays):
    # (the number is for spence, whose arrays are one or two)
    return _algos.call("zeta", "zeta-polylog " + kernel, arrays, (len(arrays),) if kernel == "spence" else ())


def _run(kernel, *args):
    """a kernel's results for float64 arguments that are broadcast, each in their shape"""
    args = [np.asarray(a, dtype=np.float64) for a in args]
    if len(args) == 1:
        return [r.reshape(args[0].shape) for r in _call(kernel, [np.ascontiguousarray(args[0]).reshape(-1)])]
    shape = np.broadcast_shapes(*[a.shape for a in args])
    size = math.prod(shape)
    # (one number for all goes in as one number, unless there is nothing to compute)
    arrays = [np.ascontiguousarray(a if a.size == 1 and size else np.broadcast_to(a, shape)).reshape(-1) for a in args]
    return [r.reshape(shape) for r in _call(kernel, arrays)]


def zeta(s):
    """zeta(s) for real s: inf at 1, nan at -inf"""
    return _run("zeta", s)[0]


def zetac(x):
    """zeta(x) - 1 for real x, relatively accurate for large x"""
    return _run("zetac", x)[0]


def hurwitz_zeta(s, a):
    """the sum of (a+k)^-s over k >= 0, continued in s: real s and a > 0, or a < 0 and a whole s, where the terms at
    negative a + k are kept; nan elsewhere, inf at s = 1 and at a = 0, -1, -2, ... for s > 0"""
    return _run("hurwitz", s, a)[0]


def _complex(re, im):
    # (not re + 1j*im, which makes nan of an infinite part and loses a zero's sign)
    out = np.empty(re.shape, dtype=np.complex128)
    out.real, out.imag = re, im
    return out


def polylog(s, z):
    """Li_s(z) for real s and complex z, always complex.  On the cut z > 1 the sign of a zero imaginary part says which
    side: +0 above, -0 below."""
    z = np.asarray(z)
    return _complex(*_run("polylog", s, z.real, z.imag if z.dtype.kind == "c" else 0.0))


def lerch_phi(z, s, a):
    """Lerch's Phi, the sum of z^k (a+k)^-s over k >= 0, for a > 0 and |z| <= 1/2, z = 1, z = -1 or a = 1, always
    complex.  NotImplementedError where one of the values is not in these cases, or too much cancels in its sum."""
    z = np.asarray(z)
    re, im, known = _run("lerch", z.real, z.imag if z.dtype.kind == "c" else 0.0, s, a)
    if not known.all():
        zs, ss, as_ = np.broadcast_arrays(z, s, a)
        at = np.unravel_index(np.argmin(known), known.shape)
        raise NotImplementedError(f"Lerch's Phi at z = {zs[at]}, s = {ss[at]}, a = {as_[at]}: only for a > 0 and "
                                  "|z| <= 1/2, z = 1, z = -1 or a = 1, and where its terms don't cancel")
    return _complex(re, im)


# ---- scipy.special

def spence(z):
    """SciPy's spence(z) = Li_2(1 - z), real or complex as z is: nan for real z < 0, and where z isn't finite.  The sign of
    a zero imaginary part says from which side the cut z < 0 is met."""
    if z.dtype.kind == "c":
        return _complex(*_run("spence", z.real, z.imag))
    return _run("spence", z)[0]


def scipy_zeta(x, q, quick):
    """scipy.special's zeta(x, q) where `quick`, its loop, refuses columns for the many terms at q < 0: whole x > 1 are
    from here for these q, in a time that doesn't grow with -q"""
    far = (q < 0) & (q > -np.inf) & (q != np.floor(q)) & (x > 1) & (x < np.inf) & (x == np.floor(x))
    out = quick(x, np.where(far, 1, q).astype(q.dtype))
    out[far] = hurwitz_zeta(x[far], q[far])
    return out


# ---- Sage mode

def _one(kernel, *args):
    """a kernel's results for one number each, as floats (without `_run`'s broadcasting, which takes longer than the value)"""
    return [r.item() for r in _call(kernel, [np.array([float(a)]) for a in args])]


def sage(name, a):
    """name(*a) for one number each, floats and complexes, on the cut of the polylogarithm from below as Sage has it.
    None where this has no value, the pole of zeta's among them: _special says what is there."""
    if name in ("dilog", "polylog"):
        s, z = (2.0, a[0]) if name == "dilog" else a
        if isinstance(s, complex):
            if s.imag:
                return None
            s = s.real
        z = complex(z, -0.0) if (real := not isinstance(z, complex)) and z > 1 else complex(z)
        if not (math.isfinite(s) and math.isfinite(z.real) and math.isfinite(z.imag)):
            return None
        if z == 1 and s <= 1:
            raise PoleError(f"Li_{s:g} has a pole at 1")
        v = complex(*_one("polylog", s, z.real, z.imag))
        if v != v:
            return None
        if math.isinf(v.real) or math.isinf(v.imag):
            # (the sign of an infinite part isn't sure where the other is infinite too: SPEC.md, Claims)
            raise NotCovered("polylog: Sagebrush covers values within the double range (|Li_s(z)| is too large here)")
        return v.real if real and (z.real <= 1 or s <= 0 and s == math.floor(s)) else v
    if any(isinstance(t, complex) or not math.isfinite(t) for t in a) or a[0] == 1:
        return None
    if name == "hurwitz_zeta" and a[1] <= 0 and a[1] == math.floor(a[1]) and a[0] > 0:
        return None
    v, = _one("zeta" if name == "zeta" else "hurwitz", *a)
    return None if v != v else v
