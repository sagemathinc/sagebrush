"""Lambert W over the kernels of engine/algo-special-lambertw: correctly rounded doubles for lib/_special.py's
lambert_w (scipy.special.lambertw and Sage's lambert_w), and proved balls for Sage's values of more than 53 bits."""

from math import copysign

import numpy as np
import _algos


def _halves(ks):
    """int64s as uint32s, the low half first"""
    return np.array([(k >> s) & 0xffffffff for k in ks for s in (0, 32)], dtype=np.uint32)


def doubles(points):
    """W_k(z) for pairs (z, k) of a complex number and an int64, each part correctly rounded; a zero imaginary part's sign
    picks the side of a cut, as in _special.lambert_w.  nan + nan j where the kernel has no value."""
    # (the kernel takes the side above: the one below by W_k(conj z) = conj W_-k(z))
    below = [z.imag == 0 and copysign(1, z.imag) < 0 for z, _ in points]
    re = np.array([z.real for z, _ in points], dtype=np.float64)
    im = np.array([z.imag for z, _ in points], dtype=np.float64)
    # (-(-2^63) is no int64, but -2^63 differs from 2^63 by a branch 2^64 away: such a point has no value here)
    lost = [b and k == -1 << 63 for b, (_, k) in zip(below, points)]
    re, im = _algos.call("special", "lambertw", (re, im, _halves([-k if b else k for b, (_, k) in zip(below, points)])), ())
    out = [complex(x, -y if b else y) for x, y, b in zip(re.tolist(), im.tolist(), below)]
    return [complex("nan+nanj") if no else w for w, no in zip(out, lost)]


def _limbs(m):
    m = abs(m)
    n = max(1, (m.bit_length() + 31) // 32)
    return np.frombuffer(m.to_bytes(4 * n, "little"), dtype=np.uint32).copy()


def ball(k, re, im, prec):
    """The two parts of a ball that holds W_k over the ball z, each as (its lower and its upper end's integer, their
    exponent); an int, the kernel's error, if there is none.  A part of z is (m, e, r): m 2^e with a radius 2^r, or none
    for r = None."""
    numbers = [x for m, e, r in (re, im) for x in (-1 if m < 0 else 1, e, r is not None, r or 0)]
    got = _algos.call("special", "lambertw_ball", (_limbs(re[0]), _limbs(im[0]), _halves([k])), (*numbers, prec))
    if type(got) is int:
        return got
    out = []
    for limbs, (sign, e, rm, r) in zip(got, got[2].reshape(2, 4).tolist()):
        m, e, rm, r = int(sign) * int.from_bytes(limbs.tobytes(), "little"), int(e), int(rm), int(r)
        if rm:
            low = min(e, r)
            m, rm, e = m << (e - low), rm << (r - low), low
        out.append((m - rm, m + rm, e))
    return out


_ERRORS = {-13: "its argument is beyond the range of exponents", -14: "it has a logarithmic singularity at 0"}


def value(arg, k, prec, R):
    """W_k of a constant symbolic argument (its serialization) for lib/_sage_real.py's evaluator: a number of the field R,
    of prec bits, or a complex one, each part correctly rounded."""
    import _sage_expr
    import _sage_real as sr
    k = _sage_expr._py_number(k)
    if k is None or isinstance(k, (sr.RealNumberMP, sr.ComplexNumberMP, complex)) or k != int(k):
        raise NotImplementedError("lambert_w: a non-integer k is not available in sagebrush yet")
    k = int(k)
    if not -1 << 63 < k < 1 << 63:
        raise NotImplementedError("lambert_w: a branch beyond 2^63 is not available at more than 53 bits in sagebrush yet")
    x, exact = _sage_expr._bare(arg), False
    held = _sage_expr._py_number(arg) if x._op()[0] in ("mp", "mpc") else None
    if held is not None:
        # (a number of RealField(p) or ComplexField(p) stands for the number it is)
        exact = True
    # the argument's precision p and the ball's grow together: as in _sage_real._certified_n, to 64 times what is asked
    # (an argument that is -1/e, not known to be, would never do); a dyadic number has a value, so to the kernel's end
    most, p = 1000000 if exact else 64 * prec, prec + 32
    while True:
        z = held if exact else sr._certified_n(x, p)
        if z is None:
            raise NotImplementedError("lambert_w at more than 53 bits, of an argument with a function that has no proved "
                                      "enclosure, is not available in sagebrush yet")
        parts = [z.real(), z.imag()] if isinstance(z, sr.ComplexNumberMP) else [z]
        if any(t._special for t in parts):
            raise NotImplementedError("lambert_w of an infinite or undefined number is not available in sagebrush yet")
        # (a certified number is correctly rounded to p bits: within 2^(top - p), but for a 0, which is exact)
        parts = [(int(t._m), int(t._e), None if exact or not t._m else int(t._m).bit_length() + int(t._e) - p) for t in parts]
        below = len(parts) == 2 and not parts[1][0] and z.imag()._signbit()
        got = ball(-k if below else k, *(parts if len(parts) == 2 else (parts[0], (0, 0, None))), min(p, 1000000))
        if type(got) is not int:
            (a, b, e), (c, d, f) = got
            if below:
                c, d = -d, -c
            ends = [[sr._round_int(m, e, prec, R._rnd) for m in (a, b)], [sr._round_int(m, f, prec, R._rnd) for m in (c, d)]]
            if ends[0][0] == ends[0][1] and ends[1][0] == ends[1][1]:
                re = sr.RealNumberMP(R, *ends[0][0])
                return re if c == d == 0 else sr.ComplexNumberMP(sr._complex_mp_field(prec), re, sr.RealNumberMP(R, *ends[1][0]))
        elif got in _ERRORS:
            raise NotImplementedError("lambert_w at this argument is not available in sagebrush yet: " + _ERRORS[got])
        if p >= most or p > 1000000:
            raise NotImplementedError("cannot certify lambert_w to %d bits at %d working bits" % (prec, p))
        p *= 2
