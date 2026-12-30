"""Wigner 3j, 6j and 9j symbols, Clebsch-Gordan and Gaunt coefficients over the kernel of engine/algo-wigner-wigner:
exact values, and whole families of 3j symbols in float64.  sympy.physics.wigner is written on `exact`.

Angular momenta and projections go to the kernel doubled, as whole numbers.
"""

import numpy as np  # (the kernel's results are arrays: without it they have no methods)
import _algos

_KINDS = {"3j": 0, "clebsch_gordan": 1, "6j": 2, "9j": 3, "gaunt": 4}


def _integer(words):
    return int.from_bytes(words.tobytes(), "little")


def exact(kind, doubled):
    """The symbol `kind` of the doubled arguments, all of them ints with j >= 0 and every j - m whole: (sign, s, n, q) for
    the value sign*s*sqrt(n)/q, for "gaunt" sign*s*sqrt(n)/(q*sqrt(pi)).  s and q have no common factor, n has no
    square in it, and sign is 0, 1 or -1.  A 9j symbol is given by rows; the 6j symbol {a b c; d e f} as a, ..., f."""
    got = _algos.call("wigner", "wigner", (), (_KINDS[kind], *doubled, *(0,) * (9 - len(doubled))))
    (zero, negative), s, n, q = got[0].tolist(), *map(_integer, got[1:])
    return (0 if zero else -1 if negative else 1), s, n, q


def _doubled(x, what):
    d = 2 * x
    if d != d // 1 or d - d != 0:
        raise ValueError("%s must be an integer or a half-integer, got %s" % (what, x))
    return int(d)


def family_3j(j2, j3, m2, m3):
    """All Wigner 3j symbols (j1 j2 j3; -m2-m3 m2 m3) that the selection rules allow, for given j2, j3, m2, m3: the
    float64 arrays j1 (from max(|j2 - j3|, |m2 + m3|) to j2 + j3 in steps of 1) and values.

    A recurrence from both ends in double-double arithmetic: a value that is 0 is exactly 0, and the others had a relative
    error below 2**-53 in all comparisons with exact values, apart from rare ones next to a change of sign that are far
    smaller than their neighbours, and from values below 2.2e-308.  j2 and j3 may be up to 500000.
    """
    j2, j3 = _doubled(j2, "j2"), _doubled(j3, "j3")
    m2, m3 = _doubled(m2, "m2"), _doubled(m3, "m3")
    if j2 < 0 or j3 < 0:
        raise ValueError("j2 and j3 must not be negative")
    if (j2 - m2) % 2 or (j3 - m3) % 2:
        raise ValueError("j2 - m2 and j3 - m3 must be integers")
    if abs(m2) > j2 or abs(m3) > j3:
        return np.empty(0), np.empty(0)
    got = _algos.call("wigner", "wigner_family", (), (j2, j3, m2, m3))
    if type(got) is int:
        # (beyond, products of whole numbers in the recurrence would leave 64 bits)
        raise ValueError("j2 and j3 must be at most 500000")
    first, values = got
    return first[0] / 2 + np.arange(len(values)), values
