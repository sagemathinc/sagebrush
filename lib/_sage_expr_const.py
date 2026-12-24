"""Constant symbolic expressions: their exact real and imaginary parts, and the order of two that the engine's
enclosures do not separate.  Loaded only when one of these is asked for (lib/_sage_expr.py real(), _const_sign)."""

from fractions import Fraction as _Fraction

from _sage_expr import Expression, _INF, _REAL_AT_REAL, _call, _const_sign_engine, _one, _py_number, _rat_s

_ZERO, _ONE = Expression("n0/1;"), Expression("n1/1;")
_HALF = Expression(_rat_s(1, 2))
# (real at a real argument, besides _REAL_AT_REAL: the functions whose real values have no cut)
_REAL_FUNCTIONS = _REAL_AT_REAL | {"erf", "erfc", "erfi", "exp", "sgn", "floor", "ceil", "dirac_delta", "heaviside"}
_PARTS_POWER = 32


def _i():
    return Expression(_call("const", "I")[0])


def _fun(name, *args):
    return _one("fun", name, *[a._s for a in args])


def _zero(e):
    return e._s == "n0/1;" or not e._names() and _call("is_zero", e._s)[0] == "1"


def _number_parts(e):
    """The parts of a number as they are written: a real one is its own real part and has the exact imaginary part 0."""
    from _sage_expr import _number_real_imag
    x, y = _number_real_imag(e, 0), _number_real_imag(e, 1)
    return None if x is None else (e, _ZERO) if _zero(y) else (x, y)


def _mul(a, b):
    return a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]


def _inverse(z):
    x, y = z
    if y._s == "n0/1;":
        return _ONE / x, y
    d = (x * x + y * y).expand()
    return x / d, -y / d


def _square(z):
    return (z[0] * z[0] + z[1] * z[1]).expand()


def _log(z):
    """The parts of the principal logarithm: log(abs(z)) and arg(z), or None where the sign of a real z is not known."""
    from _sage_expr import _const_sign
    x, y = z
    if y._s == "n0/1;":
        s = _const_sign(x)
        if s is None or s == 0:
            return None
        return (_fun("log", x), _ZERO) if s > 0 else (_fun("log", -x), Expression("cp"))
    t = _const_sign(y)
    if t in (None, 0):
        return None
    if x._s == "n0/1;":
        return _fun("log", y if t > 0 else -y), Expression("cp") * _HALF * t
    return _HALF * _fun("log", _square(z)), _fun("arctan2", y, x)


def _exp(z):
    r = Expression("ce") ** z[0]
    return (r, _ZERO) if z[1]._s == "n0/1;" else (r * _fun("cos", z[1]), r * _fun("sin", z[1]))


def _trig(name, z):
    """The parts of sin, cos, sinh or cosh of z."""
    x, y = z
    if name == "sin":
        return _fun("sin", x) * _fun("cosh", y), _fun("cos", x) * _fun("sinh", y)
    if name == "cos":
        return _fun("cos", x) * _fun("cosh", y), -_fun("sin", x) * _fun("sinh", y)
    if name == "sinh":
        return _fun("sinh", x) * _fun("cos", y), _fun("cosh", x) * _fun("sin", y)
    return _fun("cosh", x) * _fun("cos", y), _fun("sinh", x) * _fun("sin", y)


def _quotient(name, z):
    """The parts of tan, cot, tanh or coth of z, over one real denominator."""
    x, y = z[0] * 2, z[1] * 2
    if name in ("tan", "cot"):
        s, c, sh, ch = _fun("sin", x), _fun("cos", x), _fun("sinh", y), _fun("cosh", y)
        return (s / (c + ch), sh / (c + ch)) if name == "tan" else (s / (ch - c), -sh / (ch - c))
    sh, ch, s, c = _fun("sinh", x), _fun("cosh", x), _fun("sin", y), _fun("cos", y)
    return (sh / (c + ch), s / (c + ch)) if name == "tanh" else (sh / (ch - c), -s / (ch - c))


_RECIPROCALS = {"sec": "cos", "csc": "sin", "sech": "cosh", "csch": "sinh"}


def parts(e):
    """The exact (real part, imaginary part) of a constant expression, or None when the rules here don't give them.
    An imaginary part of 0 is the integer 0 when e is real by its form.

    EXAMPLES::

        sage: from _sage_expr_const import parts  # sagebrush only
        sage: parts(pi + I*sqrt(2)), parts(e^(I*pi/3)), parts(log(SR(-2)))  # sagebrush only
        ((pi, sqrt(2)), (1/2, 1/2*sqrt(3)), (log(2), pi))
        sage: parts(zeta(SR(3))), parts(zeta(1 + I))  # sagebrush only
        ((zeta(3), 0), None)
    """
    p = _parts(e, 0)
    if p is None:
        return None
    x, y = p
    return x, _ZERO if _zero(y) else y


def _parts(e, depth):
    from _sage_expr import _arc_hyp_parts, _const_sign
    if depth > 64:
        return None
    op = e._op()
    k = op[0]
    if e.is_numeric():
        return _number_parts(e)
    if k == "constant":
        return (e, _ZERO) if e._s in ("cp", "ce", "cg", "c+", "c-") else None
    if k in ("add", "mul"):
        ps = []
        for s in op[1:]:
            ps.append(_parts(Expression(s), depth + 1))
            if ps[-1] is None:
                return None
        if all(p[1]._s == "n0/1;" for p in ps):
            return e, _ZERO  # (as it is written)
        acc = ps[0]
        for p in ps[1:]:
            acc = (acc[0] + p[0], acc[1] + p[1]) if k == "add" else _mul(acc, p)
        return acc
    if k == "pow":
        b, x = Expression(op[1]), Expression(op[2])
        xs = _parts(x, depth + 1)
        if xs is None:
            return None
        if b._s == "ce":
            return (e, _ZERO) if xs[1]._s == "n0/1;" else _exp(xs)
        bs = _parts(b, depth + 1)
        if bs is None:
            return None
        n = _py_number(x._s)
        n = n if isinstance(n, int) and not isinstance(n, bool) else None
        if bs[1]._s == "n0/1;" and xs[1]._s == "n0/1;" and (n is not None or _const_sign(bs[0]) == 1):
            return e, _ZERO
        if n is not None and 0 < abs(n) <= _PARTS_POWER:
            acc = bs
            for _ in range(abs(n) - 1):
                acc = tuple(c.expand() for c in _mul(acc, bs))
            return _inverse(acc) if n < 0 else acc
        l = _log(bs)
        return None if l is None else _exp(_mul(xs, l))
    if not k.startswith("fun:"):
        return None
    name, args = k[4:], [Expression(s) for s in op[1:]]
    if name in ("abs", "arg"):
        return e, _ZERO
    ps = [_parts(a, depth + 1) for a in args]
    if None in ps or not ps:
        return None
    if all(p[1]._s == "n0/1;" for p in ps):
        if _real_function(name, args):
            return e, _ZERO
        if name == "conjugate":
            return ps[0][0], _ZERO
    if len(ps) != 1:
        return None
    z = ps[0]
    if name == "conjugate":
        return z[0], -z[1]
    if name == "exp":
        return _exp(z)
    if name == "log":
        return _log(z)
    if name in ("sin", "cos", "sinh", "cosh"):
        return _trig(name, z)
    if name in ("tan", "cot", "tanh", "coth"):
        return _quotient(name, z)
    if name in _RECIPROCALS:
        return _inverse(_trig(_RECIPROCALS[name], z))
    return _arc_hyp_parts(e)


def _real_function(name, args):
    """Whether the function is real at these real arguments."""
    from _sage_expr import _const_sign
    if name in _REAL_FUNCTIONS or name in ("max", "min"):
        return True
    if name == "beta" or name == "arctan2":
        return any(_const_sign(a) == 1 for a in args) if name == "arctan2" else all(_const_sign(a) == 1 for a in args)
    if len(args) != 1:
        return False
    a = args[0]
    if name in ("gamma", "log", "log_gamma", "psi", "Ei", "lambert_w"):
        return _const_sign(a) == 1
    if name in ("arcsin", "arccos", "arctanh"):
        return _const_sign(_ONE - a) == 1 and _const_sign(_ONE + a) == 1
    if name == "arccosh":
        return _const_sign(a - _ONE) == 1
    if name == "dilog":
        return _const_sign(_ONE - a) == 1
    return False


# ------------------------------------------------------------------ order

# The working precision, and the accuracy counted on for the functions that have a 53-bit evaluator only (they are
# good to a few units in the last place; 11 bits are given away).
_BITS = 160
_KERNEL = 42


def order_sign(d):
    """The sign (-1 or 1) of a constant that the engine's enclosures leave open, or None: of its real part when the
    imaginary part is 0 exactly, by its numerical value with an error bound carried through it.  0 is never the
    answer, and a value within its error bound of 0 is undecided.

    EXAMPLES::

        sage: from _sage_expr_const import order_sign  # sagebrush only
        sage: order_sign(zeta(SR(3)) - 1), order_sign(erf(SR(1)) - 1), order_sign(SR(I)^I - 1)  # sagebrush only
        (1, -1, -1)
        sage: order_sign(gamma(SR(1/3))*gamma(SR(2/3)) - 2*pi/sqrt(3)), order_sign(zeta(1 + I))  # sagebrush only
        (None, None)
        sage: order_sign(zeta(1 + I).real() - 1), order_sign(sqrt(2) - arcsin(-1 - I).real())  # sagebrush only
        (-1, 1)
    """
    if d._names() or "c+" in d._s or "c-" in d._s:
        return None
    p = parts(d)
    if p is not None:
        if p[1]._s != "n0/1;":
            return None
        d = p[0]
        s = _const_sign_engine(d)
        if s is not None:
            return s or None
    try:
        # (real(f) of an f without exact parts is half of f + conjugate(f), which is its own conjugate)
        b = _ball(d, 0) if p is not None or not _zero(d - _mirror(d, 0)) else _disc(d, 0)
    except (ArithmeticError, ValueError, TypeError, NotImplementedError):
        return None
    if b is None or abs(b[0]) <= 4 * b[1]:
        return None
    return 1 if b[0] > 0 else -1


def _field():
    from _sage_real import RealField
    return RealField(_BITS)


def _finite(v):
    return not getattr(v, "_special", None)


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
    if k == "fun:arg":
        p = parts(Expression(op[1]))
        p = p and _log(p)
        return p and _ball(p[1], depth + 1)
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
    return v, r + R(_Fraction(1, 1 << 1000))


def _mirror(e, depth):
    """The conjugate of e, with that of a function without exact parts as conjugate(f)."""
    if depth > 64:
        raise ValueError("too deep")
    p = parts(e)
    if p is not None:
        return p[0] - _i() * p[1]
    op = e._op()
    k = op[0]
    args = [Expression(s) for s in op[1:]]
    if k == "fun:conjugate":
        return args[0]
    if k == "add" or k == "mul":
        ms = [_mirror(a, depth + 1) for a in args]
        r = ms[0]
        for m in ms[1:]:
            r = r + m if k == "add" else r * m
        return r
    if k == "pow" and isinstance(_py_number(op[2]), int):
        return _mirror(args[0], depth + 1) ** args[1]
    return _fun("conjugate", e)


def _disc(e, depth):
    """(real part of the value, error bound) of a constant that is its own conjugate, both in RealField(160)."""
    z, r = _complex_disc(e, depth)
    R = _field()
    return R(z.real), R(r)


def _complex_disc(e, depth):
    """(value, error bound) of a constant as doubles, a function counted good to 36 of its 53 bits."""
    p = parts(e)
    if p is not None:
        bs = [_ball(t, 0) if t._s != "n0/1;" else (0, 0) for t in p]
        if None in bs:
            raise ValueError("no value")
        z = complex(float(bs[0][0]), float(bs[1][0]))
        return z, float(bs[0][1]) + float(bs[1][1]) + abs(z) * 2.0 ** -50
    op = e._op()
    k = op[0]
    if k == "fun:conjugate":
        z, r = _complex_disc(Expression(op[1]), depth + 1)
        return z.conjugate(), r
    if k in ("add", "mul"):
        z, r = _complex_disc(Expression(op[1]), depth + 1)
        for s in op[2:]:
            w, t = _complex_disc(Expression(s), depth + 1)
            z, r = (z + w, r + t) if k == "add" else (z * w, abs(z) * t + abs(w) * r + r * t)
            r += abs(z) * 2.0 ** -50
        return z, r
    z = complex(e)
    if z != z or abs(z) == _INF:
        raise ValueError("no value")
    return z, abs(z) * 2.0 ** -36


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
