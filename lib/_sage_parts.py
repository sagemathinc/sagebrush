"""Exact real and imaginary parts of the constants of SR.

parts(e) is the pair (real part, imaginary part) of a constant, by the usual
formulas for sums, products, powers and the elementary functions of a + b*I;
constant_part(e, k) is one of them where it is known to be right.
"""


class _NoForm(Exception):
    """No closed form here, or one that is too long to be of use."""


# characters of intermediate results: the parts of a product of n numbers a + b*I have 2^n terms
_MAX_WORK = 30000
_work = [0]


def constant_part(e, k):
    """The real (k = 0) or imaginary (k = 1) part of the constant e in closed form, or None: where a function has no
    formula here, where the form is long, and where it can't be evaluated to 100 bits (a sum that is 0 and isn't seen
    to be) or not as a double (sinh(800)/cosh(800)), which would leave comparisons undecided.

    EXAMPLES::

        sage: from _sage_parts import constant_part  # sagebrush only
        sage: constant_part(log(1 + I*sqrt(2)), 0), constant_part(gamma(1 + I), 0)  # sagebrush only
        (1/2*log(3), None)
    """
    try:
        c = complex(e)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        c = None
    _work[0] = _MAX_WORK
    try:
        p = parts(e)[k]
        if not p.is_numeric():
            if not _real(p):
                return None
            v = float(p.n(100))
            if c is not None and not (abs(float(p) - v) <= 1e-9 * abs(v)):
                return None
        else:
            v = float(p)
    except (_NoForm, TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None
    if c is not None and not abs(v - (c.imag if k else c.real)) <= 1e-9 * abs(c):
        return None
    return p


def parts(e):
    """The real and the imaginary part of the constant e of SR; _NoForm where no formula is known.

    EXAMPLES::

        sage: from _sage_parts import parts  # sagebrush only
        sage: parts(sqrt(2) + I*pi), parts(1/(pi + I))  # sagebrush only
        ((sqrt(2), pi), (pi/(pi^2 + 1), -1/(pi^2 + 1)))
    """
    r = _parts(e)
    _work[0] -= len(r[0]._s) + len(r[1]._s)
    if _work[0] < 0:
        raise _NoForm
    return r


def _real(e):
    """Whether the constant e is known to be real, arcsin(1/3), arccosh(2) and erf(1) too."""
    from _sage_expr import _is_real
    if _is_real(e, sage=True) or _is_real(e):
        return True
    tag, z = e._op()[0], e.operands()
    if len(z) != 1:
        return False
    if tag in ("fun:erf", "fun:erfc"):
        return _real(z[0])
    if tag in ("fun:arcsin", "fun:arccos", "fun:arccosh") and _rational(z[0]):
        return z[0] >= 1 if tag == "fun:arccosh" else z[0] ** 2 <= 1
    return False


def _parts(e):
    from _sage_expr import _number_parts, _arc_hyp_parts, _expr
    r = _number_parts(e)
    if r is not None:
        return r
    if _real(e):
        return e, _expr(0)
    r = _arc_hyp_parts(e)
    if r is not None:
        return r
    tag = e._op()[0]
    if tag == "add":
        ps = [parts(a) for a in e.operands()]
        return sum((p[0] for p in ps), _expr(0)), sum((p[1] for p in ps), _expr(0))
    if tag == "mul":
        a, b = _expr(1), _expr(0)
        for f in e.operands():
            c, d = parts(f)
            a, b = _product(a, b, c, d)
        return a, b
    if tag == "pow":
        return _power(*e.operands())
    if tag.startswith("fun:"):
        return _function(tag[4:], e.operands())
    raise _NoForm


def _odd(f, w):
    """f(w) for an odd function f, as -f(-w) where w < 0: sin(-2/7*pi) + sin(2/7*pi) is 0."""
    from _sage_expr import _is_positive
    return -f(-w) if _is_positive(-w, sage=True) else f(w)


def _zero(a):
    return a._s == "n0/1;"


def _rational(*numbers):
    return all(a._s[:1] == "n" for a in numbers)


def _product(a, b, c, d):
    """(a + b*I)*(c + d*I), expanded where both factors have two parts."""
    if _zero(b) and _zero(d):
        return a * c, b
    r, i = (a * c - b * d).expand(), (a * d + b * c).expand()
    _work[0] -= len(r._s) + len(i._s)
    if _work[0] < 0:
        raise _NoForm
    return r, i


# (sqrt(2) + sqrt(3) + I)^n has many terms
_MAX_POWER = 64


def _power(b, x):
    from _sage_expr import _expr, _is_positive, _py_number
    import sage_all as S
    zero, one = _expr(0), _expr(1)
    n = _py_number(x._s) if x._s[:1] == "n" else None
    if n is not None and n.denominator == 1:
        n = int(n)
        if abs(n) > _MAX_POWER:
            raise _NoForm
        a, c = parts(b)
        if _zero(c):
            return b ** n, zero
        if _zero(a):
            # (c*I)^n
            r = c ** n if n % 4 in (0, 1) else -c ** n
            return (zero, r) if n % 2 else (r, zero)
        r, i = a, c
        for bit in bin(abs(n))[3:]:
            r, i = _product(r, i, r, i)
            if bit == "1":
                r, i = _product(r, i, a, c)
        if n > 0:
            return r, i
        m = r ** 2 + i ** 2
        return r / m, -i / m
    u, v = parts(x)
    if b._s == "ce":
        return S.exp(u) * S.cos(v), S.exp(u) * _odd(S.sin, v)
    if _is_positive(b, sage=True):
        r, t = b, zero
    elif _is_positive(-b, sage=True):
        r, t = -b, S.pi
    else:
        a, c = parts(b)
        r, t = _modulus(b, a, c), _angle(c, a)
        if n is not None and n.denominator == 2 and not _zero(c) and _rational(r, a, c):
            # (sqrt(3 - 4*I) is 2 - I)
            p, q = S.sqrt((r + a) / 2), S.sqrt((r - a) / 2)
            if _rational(p, q):
                return _power(p + (q if c > 0 else -q) * S.I, _expr(2 * n))
    m = r ** u
    if not _zero(t) and not _zero(v):
        m = m * S.exp(-t * v)
    w = u * t if _zero(v) else v * S.log(r) + u * t
    return m * S.cos(w), m * _odd(S.sin, w)


def _angle(c, a):
    """arg(a + c*I)."""
    import sage_all as S
    from _sage_expr import _is_positive
    if not _zero(c):
        if _is_positive(a, sage=True):
            return _odd(S.arctan, c / a)
        if _is_positive(-a, sage=True):
            if _is_positive(c, sage=True):
                return _odd(S.arctan, c / a) + S.pi
            if _is_positive(-c, sage=True):
                return _odd(S.arctan, c / a) - S.pi
    return S.arctan2(c, a)


def _modulus(b, a, c):
    """abs(b) for b = a + c*I."""
    import sage_all as S
    if _zero(a) or _zero(c):
        return abs(c if _zero(a) else a)
    return S.sqrt((a ** 2 + c ** 2).expand())


def _function(f, args):
    import sage_all as S
    from _sage_expr import _expr
    zero = _expr(0)
    if f == "log" and len(args) == 2:
        return parts(S.log(args[0]) / S.log(args[1]))
    if len(args) != 1 or f not in _FORMULAS:
        raise _NoForm
    z = args[0]
    a, b = parts(z)
    if f == "conjugate":
        return a, -b
    if f == "log":
        return S.log(_modulus(z, a, b)), _angle(b, a)
    if f in ("arctan", "arctanh"):
        # arctanh(z) = -I*arctan(I*z)
        c, d = (a, b) if f == "arctan" else (-b, a)
        if _zero(c):
            raise _NoForm
        q = (c ** 2 + d ** 2).expand()
        r, i = _angle(2 * c, 1 - q) / 2, S.log((q + 1 + 2 * d) / (q + 1 - 2 * d)) / 4
        return (r, i) if f == "arctan" else (i, -r)
    if f in ("tan", "cot"):
        m = S.cos(2 * a) + S.cosh(2 * b) if f == "tan" else S.cos(2 * a) - S.cosh(2 * b)
        return (S.sin(2 * a) if f == "tan" else -S.sin(2 * a)) / m, S.sinh(2 * b) / m
    if f == "tanh":
        m = S.cos(2 * b) + S.cosh(2 * a)
        return S.sinh(2 * a) / m, S.sin(2 * b) / m
    if f == "coth":
        m = S.sin(b) ** 2 + S.sinh(a) ** 2
        return S.cosh(a) * S.sinh(a) / m, -S.cos(b) * _odd(S.sin, b) / m
    if f in ("sin", "csc"):
        r, i = S.sin(a) * S.cosh(b), S.cos(a) * S.sinh(b)
    elif f in ("cos", "sec"):
        r, i = S.cos(a) * S.cosh(b), -S.sin(a) * S.sinh(b)
    elif f in ("sinh", "csch"):
        r, i = S.sinh(a) * S.cos(b), S.cosh(a) * S.sin(b)
    else:
        r, i = S.cosh(a) * S.cos(b), S.sinh(a) * S.sin(b)
    if f in ("sin", "cos", "sinh", "cosh"):
        return r, i
    # (the reciprocals)
    if _zero(i):
        return 1 / r, zero
    if _zero(r):
        return zero, -1 / i
    m = r ** 2 + i ** 2
    return r / m, -i / m


_FORMULAS = frozenset("conjugate log arctan arctanh sin cos tan cot sec csc sinh cosh tanh coth sech csch".split())
