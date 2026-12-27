"""The order of two real constants that the engine's enclosures can't give, since a function in them has none
(zeta(3) > 1, erf(1) < 1).  Loaded only when one of these is asked for (lib/_sage_expr.py _const_sign)."""

import math
import re as _re
from fractions import Fraction as _Fraction

from _sage_expr import Expression, _INF, _REAL_AT_REAL, _const_sign, _one, _py_number

# The working precision, and the accuracy counted on for the functions that have a 53-bit evaluator only (they are
# good to a few units in the last place; 11 bits are given away).
_BITS = 160
_KERNEL = 42
# (real at a real argument, besides _REAL_AT_REAL: the functions whose real values have no cut)
_REAL_FUNCTIONS = _REAL_AT_REAL | {"erf", "erfc", "erfi", "exp", "sgn", "floor", "ceil", "dirac_delta", "heaviside"}
_PERIODIC = {"sin", "cos", "tan", "cot", "sec", "csc"}
_ONE = Expression("n1/1;")


def order_sign(d):
    """The sign (-1 or 1) of a constant known to be real, by its numerical value with an error bound carried
    through it, or None.  0 is never the answer, and a value within its error bound of 0 is undecided.

    EXAMPLES::

        sage: from _sage_expr_const import order_sign  # sagebrush only
        sage: order_sign(zeta(SR(3)) - 1), order_sign(erf(SR(1)) - 1)  # sagebrush only
        (1, -1)
        sage: order_sign(zeta(1 + I)), order_sign(abs(zeta(1 + I)))  # sagebrush only
        (None, None)
    """
    if d._names() or "c+" in d._s or "c-" in d._s:
        return None
    try:
        b = _ball(d, 0) if _real(d, 0) else None
    except (ArithmeticError, ValueError, TypeError, NotImplementedError):
        return None
    if b is None or abs(b[0]) <= 4 * b[1]:
        return None
    return 1 if b[0] > 0 else -1


def part(e):
    """(value, error bound) of e = real_part(c) or imag_part(c) with a c that has a function without an enclosure, by
    doubles, or of such a c itself that is real."""
    for W in (_BITS, 8 * _BITS):
        try:
            z = _enclosed(e, W)
        except _MoreBits:
            continue
        except (ArithmeticError, ValueError, TypeError, NotImplementedError):
            break
        if z is None:
            break
        if abs(z[1][0]) > z[1][1]:
            raise TypeError("unable to simplify to a real interval approximation")
        if not z[1][1]:
            return z[0]
    op = e._op()
    if op[0] not in ("fun:real_part", "fun:imag_part"):
        b = _ball(e, 0) if _real(e, 0) else None
        if b is None:
            raise NotImplementedError("no certified enclosure of %s" % e)
        return tuple(t._q() for t in b)
    from _sage_constants import _with_error
    try:
        z, a, b = _with_error(Expression(op[1]), {})
    except (ArithmeticError, ValueError, TypeError) as err:
        # (exp(I*10^20*Ei(2)) can be any point of the unit circle)
        raise NotImplementedError("the value of %s: its argument is not known well enough" % e) from err
    v, r = (z.real, a) if op[0] == "fun:real_part" else (z.imag, b)
    if not abs(v) + r < _INF:
        raise NotImplementedError("no finite value of %s" % e)
    return _Fraction(v), _Fraction(r)


def _real(e, depth):
    """Whether the constant e is real by its form and the signs of the arguments."""
    if depth > 64:
        return False
    op = e._op()
    k = op[0]
    if e.is_numeric():
        return e.imag()._s == "n0/1;"
    if k == "constant":
        return e._s in ("cp", "ce", "cg")
    args = [Expression(s) for s in op[1:]]
    if k in ("fun:abs", "fun:arg", "fun:real_part", "fun:imag_part"):
        return True
    if not all(_real(a, depth + 1) for a in args):
        return False
    if k in ("add", "mul"):
        return True
    if k == "pow":
        return isinstance(_py_number(op[2]), int) or _const_sign(args[0]) == 1
    return k.startswith("fun:") and _real_function(k[4:], args)


def _real_function(name, args):
    """Whether the function is real at these real arguments."""
    if name in _REAL_FUNCTIONS or name in ("max", "min"):
        return True
    if name == "arctan2":
        # (of two real numbers not both 0)
        return any(_const_sign(a) in (-1, 1) for a in args)
    if name == "beta":
        return all(_const_sign(a) == 1 for a in args)
    if len(args) != 1:
        return False
    a = args[0]
    if name in ("gamma", "psi") and _const_sign(a) == -1:
        # (between the poles)
        q = _py_number(a._s)
        return q.denominator != 1 if isinstance(q, (int, _Fraction)) else _const_sign(_fun("sin", a * Expression("cp"))) in (-1, 1)
    if name in ("gamma", "log", "log_gamma", "psi", "Ei", "lambert_w"):
        return _const_sign(a) == 1
    if name in ("arcsin", "arccos", "arctanh"):
        return _const_sign(_ONE - a) == 1 and _const_sign(_ONE + a) == 1
    if name == "arccosh":
        return _const_sign(a - _ONE) == 1
    if name == "dilog":
        return _const_sign(_ONE - a) == 1
    return False


def _field():
    from _sage_real import RealField
    return RealField(_BITS)


def _finite(v):
    return not getattr(v, "_special", None)


def _fun(name, *args):
    return _one("fun", name, *[a._s for a in args])


def _ball(e, depth):
    """(value, error bound) of a real constant, both in RealField(160), or None."""
    import _sage_real
    if depth > 64:
        return None
    R = _field()
    try:
        v = _sage_real._certified_n(e, _BITS - 20)
    except NotImplementedError:
        v = None
        if e._op()[0] not in ("add", "mul"):
            return None
    if v is not None:
        if not isinstance(v, _sage_real.RealNumberMP) or not _finite(v):
            return None
        v = R(v)
        return v, abs(v) * R(_Fraction(1, 1 << (_BITS - 24)))
    op = e._op()
    k = op[0]
    if k not in ("add", "mul", "pow") and not k.startswith("fun:"):
        return None
    if k in ("fun:real_part", "fun:imag_part"):
        return tuple(R(t) for t in part(e))
    args = []
    for s in op[1:]:
        args.append(_ball(Expression(s), depth + 1))
        if args[-1] is None:
            return None
    unit = R(_Fraction(1, 1 << (_BITS - 24)))
    if k in ("add", "mul"):
        v, r = args[0]
        for w, t in args[1:]:
            v, r = (v + w, r + t) if k == "add" else (v * w, abs(v) * t + abs(w) * r + r * t)
            r = r + abs(v) * unit
        return v, r
    if k == "pow":
        n = _py_number(op[2])
        if isinstance(n, int) and not isinstance(n, bool):
            f, args = (lambda b: b ** n), args[:1]
        elif args[0][0] - args[0][1] > 0:
            f = lambda b, x: b ** x
        else:
            return None
        return _spread(f, args, unit, R)
    name = k[4:]
    if any(256 * t > 1 and (name in _PERIODIC or a < 0) for a, t in args):
        return None  # (the ends of an interval longer than a period say nothing)
    if name in ("max", "min"):
        pick = max if name == "max" else min
        return pick(a[0] for a in args), max(a[1] for a in args)
    if name == "sgn":
        return None if abs(args[0][0]) <= 4 * args[0][1] else (R(1 if args[0][0] > 0 else -1), R(0))
    if name == "factorial":
        name, args = "gamma", [(args[0][0] + 1, args[0][1] + abs(args[0][0]) * unit)]
    if len(args) == 1 and (name in ("zeta", "gamma") or name not in _special_names()):
        if hasattr(args[0][0], name):
            return _spread(lambda a: getattr(a, name)(), args, unit, R)
    # (a 53-bit evaluator: its argument is rounded first)
    from sage_all import RR
    from _sage_expr import _expr
    args = [(a, r + abs(a) * R(_Fraction(1, 1 << 52))) for a, r in args]

    def kernel(*xs):
        z = complex(_fun(name, *[_expr(RR(x)) for x in xs]))
        if z.imag or z.real != z.real or abs(z.real) == _INF:
            raise ValueError("no real value")
        return R(z.real)
    v, r = _spread(kernel, args, R(_Fraction(1, 1 << _KERNEL)), R)
    # (near a zero of the function its error is not small beside the value; erfc has none)
    return v, r + R(_Fraction(1, 1 << (1000 if name == "erfc" else _KERNEL)))


def _special_names():
    from _sage_expr import _SPECIAL_NAMES
    return _SPECIAL_NAMES


def _spread(f, args, unit, R):
    """f at the arguments, with the error their error bounds make: twice the change of f as each argument moves to
    the ends of its interval, which is far below its size."""
    v = f(*[a for a, _ in args])
    r = abs(v) * unit
    for i, (a, t) in enumerate(args):
        if t == 0:
            continue
        for w in (a - t, a + t):
            u = f(*[w if j == i else b for j, (b, _) in enumerate(args)])
            if not _finite(u):
                raise ValueError("no finite value")
            r = r + 2 * abs(u - v)
    if not _finite(v) or not _finite(r):
        raise ValueError("no finite value")
    return v, r


# ---------------------------------------------------------------- sums and products of gamma and zeta

class _MoreBits(Exception):
    """The working precision doesn't tell an argument from a pole."""


def proved(x, prec):
    """The value of a constant made of gamma and zeta by sums, products, integer powers, parts and exp, sin, cos, arctan
    and log of real numbers, in a field of prec + 20 bits: the working precision grows until the error bounds that go through the calculation prove prec bits of each
    part.  None for any other constant.

    EXAMPLES::

        sage: from _sage_expr_const import proved  # sagebrush only
        sage: proved(real_part(10^17*gamma(1 + I)) - 49801566811835607, 53)  # sagebrush only
        -2.7286308882537901908047
        sage: proved(erf(SR(1)), 53) is None  # sagebrush only
        True
    """
    if x._names() or not _GAMMA_ZETA.search(x._s):
        return None
    from _sage_real import ComplexNumberMP, RealField, _complex_mp_field
    W, last = prec + 64, 16 * prec + 2000 + 4 * len(x._s)
    R, small, turned = RealField(prec + 20), _Fraction(1, 1 << (prec + 20)), None
    while True:
        try:
            z = _enclosed(x, W)
            if z is None:
                return None
            size = max(abs(v) for v, _ in z)
            close = all(r <= size * small for _, r in z)
            if close and turned is None and any(r > abs(v) * small for v, r in z):
                # (is one part 0?  gamma(I) + gamma(-I) is its own conjugate)
                turned = getattr(_conjugate(x), "_s", "")
            z = tuple(_ZERO if turned == s else p for p, s in zip(z, ((-x)._s, x._s)))
            done = all(r <= abs(v) * small for v, r in z) or close and W == last
        except _MoreBits:
            done = False
        except (ArithmeticError, ValueError, TypeError, NotImplementedError):
            return None
        if done:
            re, im = (R(v) for v, _ in z)
            return re if im.is_zero() else ComplexNumberMP(_complex_mp_field(prec + 20), re, im)
        if W == last:
            raise NotImplementedError("the value of %s at %d bits: its terms cancel" % (x, prec))
        W = min(last, 2 * W)


def _conjugate(e):
    """The conjugate of e written out, where every function in it has the conjugate value at the conjugate argument, else
    None."""
    op = e._op()
    k, q = op[0], _py_number(op[2]) if op[0] == "pow" else 0
    if e.is_numeric():
        return e.conjugate()
    if e._s in ("cp", "ce", "cg") or k in ("fun:real_part", "fun:imag_part"):
        return e
    if k == "pow" and op[1][:1] == "n" and op[1][:2] != "n-" and isinstance(q, _Fraction):
        return e   # (sqrt(2))
    if k not in ("add", "mul", "fun:gamma", "fun:zeta", "fun:sin", "fun:cos") and not (k == "pow" and (op[1] == "ce" or isinstance(q, int))):
        return None
    args = [_conjugate(Expression(s)) for s in op[1:]]
    if any(a is None for a in args):
        return None
    if k[:4] == "fun:":
        return _fun(k[4:], *args)
    r = args[0]
    for a in args[1:]:
        r = r + a if k == "add" else r * a if k == "mul" else r ** a
    return r


_GAMMA_ZETA = _re.compile(r"F(?:5:gamma|4:zeta)1\{")
_ZERO = (_Fraction(0), _Fraction(0))


def _enclosed(e, W):
    """((x, a), (y, b)) with |re(e) - x| <= a and |im(e) - y| <= b, all exact fractions, from W bits; None for a constant
    of another kind than proved() takes."""
    from _sage_real import _certified_n
    if e.is_numeric() and not hasattr(e._s, "atoms"):
        parts = [_py_number(t._s) for t in (e.real(), e.imag())]
        return tuple((_Fraction(t), _Fraction(0)) for t in parts) if all(isinstance(t, (int, _Fraction)) for t in parts) else None
    if not _GAMMA_ZETA.search(e._s):
        v = _certified_n(e, W)
        parts = None if v is None else (v._re, v._im) if hasattr(v, "_im") else (v,)
        if parts is None or not all(_finite(t) for t in parts):
            return None
        return tuple((t._q(), abs(t._q()) / (1 << (W - 1))) for t in parts) + (_ZERO,) * (2 - len(parts))
    op = e._op()
    k, n = op[0], _py_number(op[2]) if op[0] == "pow" else None
    if k == "pow" and op[1] == "ce" or k in _SLOW:
        return _slow(k[4:] or "exp", _enclosed(Expression(op[-1]), W), W)
    if k not in _ENCLOSED or k == "pow" and (not isinstance(n, int) or abs(n) > 1000):
        return None
    args = [_enclosed(Expression(s), W) for s in op[1:2 if k == "pow" else None]]
    if None in args:
        return None
    z = args[0]
    if k == "add":
        return tuple(_tidy(sum(t[i][0] for t in args), sum(t[i][1] for t in args)) for i in (0, 1))
    if k == "mul":
        for w in args[1:]:
            z = _product(z, w)
        return z
    if k == "pow":
        w = z = _inverse(z) if n < 0 else z
        for bit in bin(abs(n))[3:]:
            w = _product(w, w)
            w = _product(w, z) if bit == "1" else w
        return w
    if k == "fun:real_part":
        return z[0], _ZERO
    if k == "fun:imag_part":
        return z[1], _ZERO
    if k == "fun:conjugate":
        return z[0], (-z[1][0], z[1][1])
    return _gamma_or_zeta(k[4:], z, W)


_ENCLOSED = frozenset(("add", "mul", "pow", "fun:real_part", "fun:imag_part", "fun:conjugate", "fun:gamma", "fun:zeta"))


_SLOW = frozenset(("fun:sin", "fun:cos", "fun:arctan", "fun:log"))


def _slow(name, z, W):
    """exp, sin, cos, arctan or log on the interval z of real numbers, by a bound of the derivative there; else None."""
    if z is None or z[1] != _ZERO:
        return None
    from _sage_real import RealField
    p = RealField(W + 10)(z[0][0])
    h = z[0][1] + abs(p._q() - z[0][0])
    if name == "log":
        if p._q() <= 2 * h:
            if z[0][0] + z[0][1] <= 0:
                return None
            raise _MoreBits
        h = 2 * h / p._q()
    v = getattr(p, name)()
    if not _finite(v):
        return None
    if name == "exp":
        if 2 * h > 1:
            raise _MoreBits
        h = 2 * h * v._q()
    return _tidy(v._q(), h + abs(v._q()) / (1 << (W - 4))), _ZERO


def _tidy(v, r):
    """(v, r) in the few bits that r leaves of v."""
    if not r:
        return v, r
    # (4*q > r, and the rounding moves v by q/2 at most)
    q = _Fraction(2) ** (r.numerator.bit_length() - r.denominator.bit_length() - 1)
    return round(v / q) * q, 5 * q


def _product(z, w):
    def times(p, q):
        return p[0] * q[0], abs(p[0]) * q[1] + abs(q[0]) * p[1] + p[1] * q[1]
    (x, y), (u, v) = z, w
    a, b, c, d = times(x, u), times(y, v), times(x, v), times(y, u)
    return _tidy(a[0] - b[0], a[1] + b[1]), _tidy(c[0] + d[0], c[1] + d[1])


def _inverse(z):
    (x, a), (y, b) = z
    low, r = max(abs(x), abs(y)), a + b
    if low <= 2 * r:
        if not r:
            raise ZeroDivisionError("division by zero")
        raise _MoreBits
    # (|1/z - 1/w| <= r/(|z|*(|z| - r)); a part that is exactly 0 stays 0)
    n, r = x * x + y * y, 2 * r / low ** 2
    return tuple(_tidy(v / n, r) if v or t else _ZERO for v, t in ((x, a), (-y, b)))


def _gamma_or_zeta(name, z, W):
    """gamma or zeta on the disc about the argument: its value at a number of W + 10 bits near the centre, and a bound of
    its derivative times the distance."""
    from _sage_real import ComplexNumberMP, RealField, _complex_mp_field, _ev_mpmath
    (x, a), (y, b) = z
    R = RealField(W + 10)
    p, q = R(x), R(y)
    h = a + b + abs(p._q() - x) + abs(q._q() - y)
    x, y = p._q(), abs(q._q())
    d = max(abs(x - (1 if name == "zeta" else min(0, round(x)))), y)   # (at most the distance to the next pole)
    if d <= 4 * h:
        if not h:
            raise ValueError("a pole")
        raise _MoreBits
    if y or b:
        v = _ev_mpmath(name, ComplexNumberMP(_complex_mp_field(W + 10), p, q), R, W + 10)
        parts = [v._re, v._im] if hasattr(v, "_im") else [v, R(0)]
    else:
        parts = [getattr(p, name)()]
    if not all(_finite(t) for t in parts):
        raise ValueError("no finite value")
    parts = [t._q() for t in parts]
    size, n = sum(abs(t) for t in parts), abs(x) + y + 1
    if name == "gamma":
        # (|psi| <= s on the disc: psi(w) = psi(w + n) - sum(1/(w + k)), and |psi(u)| <= log|u| + 2.2 for re(u) >= 1;
        # |gamma(w)/gamma(z) - 1| <= exp(h*s) - 1)
        s = 2 / d + 10 + 4 * (int(n) + 4).bit_length()
        if 2 * h * s > 1:
            raise _MoreBits
        r = 3 * h * s * size + size / (1 << (W - 4))
    else:
        # (Cauchy's bound from the circle of radius c; |zeta(s)| <= 1/|s - 1| + 1/2 + |s|/12 + |s|*|s + 1|/6 for
        # re(s) >= -1/2, the functional equation to the left)
        c = min(_Fraction(1, 4), d / 2)
        if 2 * h > c:
            raise _MoreBits
        m = 2 / d + 1 + n * (n + 1) / 4
        if 4 * x < -1:
            if n > 10 ** 4:
                raise ValueError("too far to the left")
            # (|zeta(1 - t)| <= 2*(2*pi)^-re(t)*exp(pi*|im(t)|/2)*gamma(re(t))*zeta(3/2) for re(t) >= 3/2)
            m += 1 << max(0, int(4 + (1.5708 * (float(y) + 0.25) + math.lgamma(1.25 - float(x)) - 1.8378 * (0.75 - float(x))) / 0.6931))
        r = 2 * h * m / c + (size + m) / (1 << (W - 4))
    parts = [_tidy(t, r) for t in parts]
    return parts[0], parts[1] if len(parts) == 2 else _ZERO
