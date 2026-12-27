"""The order of two real constants that the engine's enclosures can't give, since a function in them has none
(zeta(3) > 1, erf(1) < 1).  Loaded only when one of these is asked for (lib/_sage_expr.py _const_sign)."""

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
    if _real(e, 0) and e._op()[0] not in ("fun:real_part", "fun:imag_part"):
        return tuple(t._q() for t in _ball(e, 0))
    op = e._op()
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
