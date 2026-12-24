"""Exact real and imaginary parts of symbolic expressions.

parts(e) is the pair (real part, imaginary part) of an expression of SR, by
the usual formulas for sums, products, powers and the elementary functions
of a + b*I.  A symbol that is not known to be real has the parts
real_part(x) and imag_part(x); a function without a formula here is left
unevaluated in the same way, real_part(gamma(I + 1)).
"""


def _held(e):
    from _sage_expr import _one
    return _one("fun", "real_part", e._s), _one("fun", "imag_part", e._s)


def parts(e):
    """The real and the imaginary part of the symbolic expression e.

    EXAMPLES::

        sage: from _sage_parts import parts  # sagebrush only
        sage: parts(sqrt(2) + I*pi), parts(1/(x + I))  # sagebrush only
        ((sqrt(2), pi), (real_part(x)/((imag_part(x) + 1)^2 + real_part(x)^2), -(imag_part(x) + 1)/((imag_part(x) + 1)^2 + real_part(x)^2)))
    """
    from _sage_expr import _is_real, _number_parts, _arc_hyp_parts, _expr
    if e.is_numeric():
        r = _number_parts(e)
        return _held(e) if r is None else r
    if _is_real(e, sage=True):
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
        r = _power(*e.operands())
    elif tag.startswith("fun:"):
        r = _function(tag[4:], e.operands())
    return _held(e) if r is None else r


def _zero(a):
    return a._s == "n0/1;"


def _rational(*numbers):
    return all(a._s[:1] == "n" for a in numbers)


def _product(a, b, c, d):
    """(a + b*I)*(c + d*I), expanded where both factors have two parts."""
    if _zero(b) and _zero(d):
        return a * c, b
    return (a * c - b * d).expand(), (a * d + b * c).expand()


# (x + y + I)^n has O(n^2) terms or more
_MAX_POWER = 64


def _power(b, x):
    from _sage_expr import _expr, _is_positive, _py_number
    import sage_all as S
    zero, one = _expr(0), _expr(1)
    n = _py_number(x._s) if x._s[:1] == "n" else None
    if n is not None and n.denominator == 1:
        n = int(n)
        if abs(n) > _MAX_POWER:
            return None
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
        return S.exp(u) * S.cos(v), S.exp(u) * S.sin(v)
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
    return m * S.cos(w), m * S.sin(w)


def _angle(c, a):
    """arg(a + c*I)."""
    import sage_all as S
    from _sage_expr import _is_positive
    if not a._names() and not c._names() and not _zero(c):
        if _is_positive(a, sage=True):
            return S.arctan(c / a)
        if _is_positive(-a, sage=True):
            if _is_positive(c, sage=True):
                return S.arctan(c / a) + S.pi
            if _is_positive(-c, sage=True):
                return S.arctan(c / a) - S.pi
    return S.arctan2(c, a)


def _modulus(b, a, c):
    """abs(b) for b = a + c*I, in closed form where a and c are rational."""
    import sage_all as S
    if _rational(a, c):
        return S.sqrt(a ** 2 + c ** 2)
    if _zero(a) or _zero(c):
        return abs(c if _zero(a) else a)
    return abs(b)


def _function(f, args):
    import sage_all as S
    from _sage_expr import _expr, _is_real, _one
    zero = _expr(0)
    if f in ("real_part", "imag_part", "arg", "argument"):
        return _one("fun", f, args[0]._s), zero
    if f == "heaviside" or f in ("max", "min") and all(_is_real(a, sage=True) for a in args):
        return _one("fun", f, *[a._s for a in args]), zero
    if f == "log" and len(args) == 2:
        return parts(S.log(args[0]) / S.log(args[1]))
    if len(args) != 1 or f not in _FORMULAS:
        return None
    z = args[0]
    a, b = parts(z)
    if f == "conjugate":
        return a, -b
    if f == "log":
        return S.log(_modulus(z, a, b)), _angle(b, a)
    if f in ("tan", "cot"):
        m = S.cos(2 * a) + S.cosh(2 * b) if f == "tan" else S.cos(2 * a) - S.cosh(2 * b)
        return (S.sin(2 * a) if f == "tan" else -S.sin(2 * a)) / m, S.sinh(2 * b) / m
    if f == "tanh":
        m = S.cos(2 * b) + S.cosh(2 * a)
        return S.sinh(2 * a) / m, S.sin(2 * b) / m
    if f == "coth":
        m = S.sin(b) ** 2 + S.sinh(a) ** 2
        return S.cosh(a) * S.sinh(a) / m, -S.cos(b) * S.sin(b) / m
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


_FORMULAS = frozenset("conjugate log sin cos tan cot sec csc sinh cosh tanh coth sech csch".split())
