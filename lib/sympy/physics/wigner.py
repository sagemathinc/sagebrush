"""sympy.physics.wigner in Sagebrush: Wigner 3j, 6j and 9j symbols, Clebsch-Gordan, Racah W and Gaunt coefficients,
exact as SymPy 1.14's.

The arguments, exceptions and results are SymPy's: a rational number times the square root of one.  With prec, the
exact value is evaluated to that many digits: SymPy adds rounded terms there, so its last digit can differ, and a 9j
symbol that is 0 comes out as a small number (-2.9802e-8 with prec=5 where all nine are 1).

Most examples in the docstrings are those of SymPy 1.14.0's documentation (BSD 3-Clause, NOTICE.md).
"""

from fractions import Fraction as _Fraction
from operator import index as _index

from sympy import Integer, Rational, pi, sqrt, sympify, _EvalFloat, _exact_value

_TRIANGLE = "j values must be integer or half integer and fulfill the triangle relation"


def _is_bool(x):
    return isinstance(x, bool) or getattr(getattr(x, "dtype", None), "kind", None) == "b"


def _twice(x):
    """2*x as an int, or None if that isn't one (no number, or an array: None too)."""
    if _is_bool(x) or getattr(x, "shape", ()) != () or type(x).__name__ == "ndarray":
        return None
    try:
        return 2 * _index(x)
    except TypeError:
        pass
    if isinstance(x, str):
        x = sympify(x)
        return None if isinstance(x, str) else _twice(x)
    if isinstance(x, (Rational, _Fraction)):
        p, q = (x.p, x.q) if isinstance(x, Rational) else (x.numerator, x.denominator)
        return 2 * p // q if q in (1, 2) else None
    if isinstance(x, _EvalFloat):
        return _twice(_exact_value(x))
    try:
        d = 2 * float(x) if hasattr(x, "__float__") else 0.5
        return int(d) if d == d // 1 and d - d == 0 and x == d / 2 else None
    except (TypeError, ValueError, OverflowError, NotImplementedError):
        return None


def _shown(x):
    return {"inf": "oo", "-inf": "-oo"}.get(str(x), str(x))


def _halves(args):
    """The doubled arguments of a 3j symbol or a Clebsch-Gordan coefficient."""
    out = []
    for x in args:
        d = _twice(x)
        if d is None:
            raise ValueError("expecting integer or half-integer, got %s" % _shown(x))
        out.append(d)
    return out


def _momenta(args, words=True):
    """The doubled arguments of a 6j or 9j symbol, or of W, which reads no text."""
    out = []
    for x in args:
        if x is None or isinstance(x, (list, tuple, dict, set, bytes)) or _is_bool(x) and words or isinstance(x, str) and not words:
            raise TypeError("a %s is no angular momentum" % type(x).__name__)
        if x != x:
            raise TypeError("Cannot convert nan to int")
        d = 2 * int(x) if _is_bool(x) else _twice(x)
        if d is None:
            raise ValueError(_TRIANGLE)
        out.append(d)
    return out


def _triangle(a, b, c):
    return a <= b + c and b <= c + a and c <= a + b


def _triads(triads):
    """Whether all of them are triangles.  As in SymPy, one whose sum isn't an integer is an error, not a 0."""
    if any((a + b + c) % 2 for a, b, c in triads):
        raise ValueError(_TRIANGLE)
    return all(_triangle(*t) for t in triads)


def _value(kind, doubled, prec=None, negate=False):
    from _packs import wigner_wigner as _side
    sign, s, n, q = _side.exact(kind, doubled)
    if negate:
        sign = -sign
    value = Rational(sign * s, q)
    if n != 1:
        value = sqrt(Integer(n)) * value
    if kind == "gaunt" and sign:
        value = value / sqrt(pi)
    return value if prec is None or not sign else value.evalf(int(prec))


def _three(kind, j, m):
    if sum(j) % 2 or not _triangle(*j) or any(abs(b) > a or (a - b) % 2 for a, b in zip(j, m)):
        return Integer(0)
    return _value(kind, j + m)


def wigner_3j(j_1, j_2, j_3, m_1, m_2, m_3):
    """The Wigner 3j symbol (j_1 j_2 j_3; m_1 m_2 m_3); the arguments are integers or half-integers.

    >>> wigner_3j(2, 6, 4, 0, 0, 0)
    sqrt(715)/143
    >>> wigner_3j(2, 6, 4, 0, 0, 1)
    0
    """
    a = _halves((j_1, j_2, j_3, m_1, m_2, m_3))
    return _three("3j", a[:3], a[3:]) if a[3] + a[4] + a[5] == 0 else Integer(0)


def clebsch_gordan(j_1, j_2, j_3, m_1, m_2, m_3):
    """The Clebsch-Gordan coefficient <j_1 m_1 j_2 m_2 | j_3 m_3>: first the three j, then the three m.

    It is exact for arguments such as 2.5 too, where SymPy's can be a decimal number times a root.

    >>> clebsch_gordan(1.5, 0.5, 1, 1.5, -0.5, 1)
    sqrt(3)/2
    """
    a = _halves((j_1, j_2, j_3, m_1, m_2, m_3))
    return _three("clebsch_gordan", a[:3], a[3:]) if a[3] + a[4] == a[5] else Integer(0)


def _six(a, b, c, d, e, f, prec, negate=False):
    if not _triads([(a, b, c), (a, e, f), (d, b, f), (d, e, c)]):
        return Integer(0)
    return _value("6j", [a, b, c, d, e, f], prec or None, negate)


def wigner_6j(j_1, j_2, j_3, j_4, j_5, j_6, prec=None):
    """The Wigner 6j symbol {j_1 j_2 j_3; j_4 j_5 j_6}, to prec digits if prec is given.

    >>> wigner_6j(3, 3, 3, 3, 3, 3)
    -1/14
    """
    return _six(*_momenta((j_1, j_2, j_3, j_4, j_5, j_6)), prec)


def racah(aa, bb, cc, dd, ee, ff, prec=None):
    """Racah's W(aa bb cc dd; ee ff) = (-1)**(aa+bb+cc+dd) times the 6j symbol {aa bb ee; dd cc ff}.

    >>> racah(3, 3, 3, 3, 3, 3)
    -1/14
    """
    a, b, c, d, e, f = _momenta((aa, bb, cc, dd, ee, ff), False)
    return _six(a, b, e, d, c, f, prec, (a + b + c + d) // 2 % 2 == 1)


def wigner_9j(j_1, j_2, j_3, j_4, j_5, j_6, j_7, j_8, j_9, prec=None):
    """The Wigner 9j symbol, given by rows, to prec digits if prec is given.

    >>> wigner_9j(1, 1, 1, 1, 1, 1, 1, 1, 0)
    1/18
    """
    j = _momenta((j_1, j_2, j_3, j_4, j_5, j_6, j_7, j_8, j_9))
    if not _triads([j[:3], j[3:6], j[6:], j[::3], j[1::3], j[2::3]]):
        return Integer(0)
    return _value("9j", j, prec or None)


def gaunt(l_1, l_2, l_3, m_1, m_2, m_3, prec=None):
    """The Gaunt coefficient: the integral over the sphere of the product of the spherical harmonics (l_1, m_1),
    (l_2, m_2) and (l_3, m_3), to prec digits if prec is given; the arguments are integers.

    >>> gaunt(1, 0, 1, 1, 0, -1)
    -1/(2*sqrt(pi))
    """
    a = []
    for x in (l_1, l_2, l_3, m_1, m_2, m_3):
        d = None if isinstance(x, str) or isinstance(x, float) or getattr(getattr(x, "dtype", None), "kind", "i") == "f" else _twice(x)
        if d is None or d % 2:
            raise ValueError("%s is not an integer" % _shown(x))
        a.append(d)
    j, m = a[:3], a[3:]
    if sum(j) % 4 or sum(m) or not _triangle(*j) or any(abs(y) > x for x, y in zip(j, m)):
        return Integer(0)
    return _value("gaunt", a, prec)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
