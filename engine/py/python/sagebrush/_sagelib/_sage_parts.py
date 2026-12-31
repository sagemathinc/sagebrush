"""Exact real and imaginary parts of the constants of SR.

parts(e) is the pair (real part, imaginary part) of a constant, by the usual formulas for sums, products, powers and
the elementary functions of a + b*I; constant_part(e, k) is one of them where it serves as well as a double does, and
else stays real_part(e) or imag_part(e).
"""

import re as _re
import struct as _struct
from fractions import Fraction as _Fraction
from math import comb as _comb, inf as _INF, nextafter as _nextafter


class _NoForm(Exception):
    """No closed form here, or one that is too long to be of use."""


# characters of intermediate results: the parts of a product of n numbers a + b*I have 2^n terms
_MAX_WORK = 30000
_work = [0]


def _charge(n):
    _work[0] -= n
    if _work[0] < 0:
        raise _NoForm


# (of a real number: real, and positive for exp and cosh)
_REAL_FUNCTIONS = frozenset(("sin", "cos", "tan", "cot", "sec", "csc", "sinh", "tanh", "sech", "arctan", "arccot", "arcsinh", "erf", "abs"))
_WIRE_TOKEN = _re.compile(r"[{}]|n(-?)(\d+)/(\d+);|f([0-9a-f]+);|c[peg]|[AM]\d+|P|F\d+:([a-z_]+)\d+")


def _plain_kind(s):
    """"+" where the constant with the wire form s is a positive number, "r" where it is a real one, as its operations
    and functions show without any number computed (sqrt(2 + sqrt(2)), sin(pi*sin(1))); None where they don't.  In one
    pass, however deeply it is nested."""
    heads, i, n = [["", []]], 0, len(s)
    while i < n:
        m = _WIRE_TOKEN.match(s, i)
        if m is None:
            return None
        i, t = m.end(), m[0]
        if t == "{":
            continue
        if t != "}":
            if t[0] == "n":
                heads.append([t, None, "r" if m[1] or m[2] == "0" else "+"])
            elif t[0] == "f":
                x = _struct.unpack("<d", _struct.pack("<Q", int(m[4], 16)))[0]
                if x - x != 0:
                    return None
                heads.append([t, None, "+" if x > 0 else "r"])
            elif t[0] == "c":
                heads.append([t, None, "+"])
            else:
                heads.append([m[5] or t[0], []])
        # an operand is complete: at its closing brace, or the whole text's end
        if t == "}":
            h = heads.pop()
            kind = _plain_value(h)
            if kind is None:
                return None
            heads[-1][1].append((kind, h[0]))
    return _plain_value(heads[-1]) if len(heads) == 2 else None


def _plain_value(h):
    """_plain_kind of one operation h: its name and its operands' kinds and names."""
    if h[1] is None:
        return h[2]
    name, args = h
    kinds = [k for k, _ in args]
    if name in ("A", "M"):
        return "+" if all(k == "+" for k in kinds) else "r"
    if name == "P":
        # (a power of a number that may be negative or 0: an integer one is real)
        return "+" if kinds[0] == "+" else "r" if _re.fullmatch(r"n-?\d+/1;", args[1][1]) else None
    if name in ("exp", "cosh"):
        return "+"
    if name == "log":
        return "r" if kinds[0] == "+" else None
    return "r" if name in _REAL_FUNCTIONS and len(kinds) == 1 else None


def _plain_parts(e):
    """(real part, imaginary part) of the constant e where e is real by its form, or a sum of such terms and of such
    terms times numbers a + b*I; else None."""
    from _sage_expr import _expr
    if _plain_kind(e._s) is not None:
        return e, _expr(0)
    op = e._op()
    parts = [_expr(0), _expr(0)]
    for t in e.operands() if op[0] == "add" else [e]:
        c, rest = None, t
        if t._s[:1] == "z":
            c, rest = t, _expr(1)
        elif t._s[:1] == "M":
            fs = t.operands()
            if fs[0]._s[:1] == "z":
                c, rest = fs[0], t / fs[0]
        if _plain_kind(rest._s) is None:
            return None
        if c is None:
            parts[0] += rest
        else:
            parts[0] += c.real_part() * rest
            parts[1] += c.imag_part() * rest
    return tuple(parts)


def symbolic_parts(e):
    """(real part, imaginary part) of an expression with variables: written out for sums, products, small integer
    powers, exp, sin, cos, sinh and cosh, each variable that isn't known to be real by its own real_part(x) and
    imag_part(x); anything else stays real_part(...).

    EXAMPLES::

        sage: from _sage_parts import symbolic_parts  # sagebrush only
        sage: symbolic_parts(sin(x))  # sagebrush only
        (cosh(imag_part(x))*sin(real_part(x)), cos(real_part(x))*sinh(imag_part(x)))
    """
    from _sage_expr import _is_real, _expr, _one, _exact_part, Expression, exp, sin, cos, sinh, cosh
    zero = _expr(0)

    def held(e):
        return _one("fun", "real_part", e._s), _one("fun", "imag_part", e._s)

    def times(u, v):
        return u[0] * v[0] - u[1] * v[1], u[0] * v[1] + u[1] * v[0]

    def parts(e):
        if not e._names():
            return _exact_part(e, 0), _exact_part(e, 1)
        if _is_real(e):
            return e, zero
        op = e._op()
        args = [Expression(t) for t in op[1:]] if op[0] != "symbol" else []
        if op[0] in ("add", "mul"):
            out = parts(args[0])
            for t in args[1:]:
                p = parts(t)
                out = times(out, p) if op[0] == "mul" else (out[0] + p[0], out[1] + p[1])
            return out
        if op[0] == "pow":
            if op[1] == "ce":
                a, b = parts(args[1])
                return exp(a) * cos(b), exp(a) * sin(b)
            m = _re.fullmatch(r"n(-?\d{1,2})/1;", op[2])
            if m is None or abs(int(m[1])) > 16 and args[0]._op()[0] != "symbol":
                return held(e)
            n, p = int(m[1]), parts(args[0])
            out = p
            if abs(n) > 1:
                # (the binomial formula: of (a + b*I)^n the terms with an even power of b, and with an odd one)
                out = [zero, zero]
                for j in range(abs(n) + 1):
                    out[j % 2] += (-1) ** (j // 2) * _comb(abs(n), j) * p[0] ** (abs(n) - j) * p[1] ** j
                out = tuple(t.expand() for t in out)
            if n > 0:
                return out
            size = (p[0] ** 2 + p[1] ** 2) ** -n
            return out[0] / size, -out[1] / size
        if len(args) == 1:
            if op[0] in ("fun:abs", "fun:arg", "fun:real_part", "fun:imag_part"):
                return e, zero
            if op[0] == "fun:conjugate":
                a, b = parts(args[0])
                return a, -b
            if op[0] in ("fun:sin", "fun:cos", "fun:sinh", "fun:cosh"):
                a, b = parts(args[0])
                return {"fun:sin": lambda: (sin(a) * cosh(b), cos(a) * sinh(b)),
                        "fun:cos": lambda: (cos(a) * cosh(b), -sin(a) * sinh(b)),
                        "fun:sinh": lambda: (sinh(a) * cos(b), cosh(a) * sin(b)),
                        "fun:cosh": lambda: (cosh(a) * cos(b), sinh(a) * sin(b))}[op[0]]()
        return held(e)

    return parts(e)


def constant_part(e, k):
    """The real (k = 0) or the imaginary (k = 1) part of the constant e: a closed form that passes _as_good, else
    real_part(e) or imag_part(e), a double if e has one in it.

    EXAMPLES::

        sage: from _sage_parts import constant_part  # sagebrush only
        sage: constant_part(log(1 + I*sqrt(2)), 0), constant_part(gamma(1 + I), 0)  # sagebrush only
        (log(sqrt(3)), real_part(gamma(I + 1)))
        sage: constant_part(exp(I*10^20*Ei(SR(2))), 0)  # sagebrush only
        cos(100000000000000000000*Ei(2))
    """
    from _sage_expr import _deeper, _expr, _has_float, _one, _product_of
    if e._op()[0] in ("fun:real_part", "fun:imag_part"):
        return _expr(0) if k else e
    if hasattr(e._s, "atoms"):
        # (an algebraic number as a radical, where it is one: sqrt(2), not a decimal)
        try:
            e = type(e)(e._s.image())
        except NotImplementedError:
            pass
    deep = _deeper(e._s, 200)
    if deep:
        p = _plain_parts(e)
        if p is not None:
            return p[k]
    box = _box(e, k)
    if box is None and deep:
        # (its double can be anything: after 100 steps of v = 2*v^2 - 1 no digit is right)
        raise NotImplementedError("the real and imaginary parts of a constant nested this deeply are not available "
                                  "in sagebrush yet")
    if box is None and _turns_often(e):
        # (a double doesn't tell where in the last turn the angle ends: the formula itself, or a refusal)
        _work[0] = _MAX_WORK
        try:
            return _parts(e, k)[k]
        except _NoForm:
            raise NotImplementedError("a part of a constant with so large an angle is not available in sagebrush yet") from None
    if box is None:
        try:
            c = complex(e)
            about = c.imag if k else c.real
            tol = 1e-9 * abs(c)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            about = tol = None
    else:
        about, tol = _double(box), 0
    _work[0] = _MAX_WORK
    # (e itself where its closed form fails: 10^16*arctanh(1/10^16) is better than its logarithm)
    # (a deep one isn't searched for a closed form: that evaluates every level)
    own = lambda: e if k == 0 and _real(e) else None
    if box is None:
        from _sage_expr_const import _real as real_by_form
        if real_by_form(e, 0):
            return e if k == 0 else _expr(0)
    for form in (own,) if deep else (lambda: _parts(e, k)[k], own):
        try:
            p = form()
            if p is not None and _as_good(p, box, about, tol):
                return p
        except (_NoForm, TypeError, ValueError, ArithmeticError, NotImplementedError):
            pass
    if box == (0, 0):
        return _expr(0)
    if about is None:
        c = complex(e)   # (its error)
        about = c.imag if k else c.real
    ts = e.operands()
    if box is None and e._s[:1] == "M" and not _has_float(e):
        # (the real factors, and a + b*I times the rest)
        reals = [t for t in ts if real_by_form(t, 0)]
        c = next((t for t in ts if t._s[:1] == "z"), None)
        if reals or c is not None:
            r = _product_of([t for t in ts if t is not c and not any(t is q for q in reals)])
            p = constant_part(r, k)
            if c is not None:
                other = constant_part(r, 1 - k)
                p = c.real_part() * p + (c.imag_part() if k else -c.imag_part()) * other
            return _product_of(reals) * p
    if not about and box is None and not _has_float(e):
        # (a part below the doubles: imag(gamma(1 + I/10^400)))
        from _sage_expr_const import proved
        try:
            about = proved(_one("fun", ("real_part", "imag_part")[k], e._s), 53) or 0.0
        except NotImplementedError:
            pass
    if _has_float(e) or not about or box is not None and abs(about) < 1e-12:
        return _expr(about)
    # (as Sage's: a double would lose the other digits)
    if e._s[:1] == "A":
        return sum((constant_part(t, k) for t in ts), _expr(0))
    return _one("fun", ("real_part", "imag_part")[k], e._s)


def _turns_often(e):
    """Whether e^z with an imaginary part of z over 2^20 is somewhere in the constant e."""
    todo = [e]
    while todo:
        t = todo.pop()
        tag = t._op()[0]
        if not (tag in ("add", "mul", "pow") or tag.startswith("fun:")):
            continue
        ops = t.operands()
        if tag == "pow" and ops[0]._s == "ce":
            try:
                if abs(complex(ops[1]).imag) > 2 ** 20:
                    return True
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                pass
        todo += ops
    return False


def _box(e, k):
    """The certified ends (fractions) of a part of the constant e, equal or at most 2^-60 of the value apart, or both
    below the smallest double (a part that is 0 and isn't seen to be); None where there is no such enclosure."""
    from _sage_expr import _ball
    for bits in (128, 512, 2048):
        b = _ball(e, bits)
        if b == "base":
            return None
        if b is None:
            continue
        (a, i), (c, j) = b[k]
        if max(abs(i), abs(j)) > 10 ** 5:
            return None
        lo, hi = (_Fraction(m * 2 ** x) if x >= 0 else _Fraction(m, 2 ** -x) for m, x in ((a, i), (c, j)))
        if (hi - lo) * 2 ** 60 <= min(abs(lo), abs(hi)):
            return lo, hi
        if max(abs(lo), abs(hi)) < _TINY:
            return lo, hi
    return None


# (2^-1100, which rounds to 0.0)
_TINY = _Fraction(1, 2 ** 1100)


def _double(box):
    q = (box[0] + box[1]) / 2
    try:
        return q.numerator / q.denominator
    except OverflowError:
        return _INF if q > 0 else -_INF


def _as_good(p, box, about, tol):
    """Whether the closed form p can take the place of the double about, for whatever is done with it next: it is
    known to be real, its enclosures exist and agree with the part's (box; about with its error tol where that is
    None), float() is right to 2e-15, RIF() has a value, and comparisons with the doubles beside it are decided."""
    from _sage_real import RIF
    if p.is_numeric():
        return about is None or float(p) == about or abs(float(p) - about) <= max(tol, 1e-15 * abs(about))
    mine = _box(p, 0)
    if mine is None or mine[0] <= 0 <= mine[1] or not p.is_real():
        return False
    v = _double(mine)
    if box is not None:
        if mine[1] < box[0] or box[1] < mine[0]:
            return False
    elif about is not None and not abs(v - about) <= tol:
        return False
    f = float(p)
    if not (f == v or abs(f - v) <= 2e-15 * abs(v)):
        return False
    if abs(v) != _INF and not (bool(p > _nextafter(v, -_INF)) and bool(p < _nextafter(v, _INF))):
        return False
    r = RIF(p)
    lo, hi = r.lower().exact_rational(), r.upper().exact_rational()
    return lo <= mine[1] and mine[0] <= hi and (lo > 0 or hi < 0)


def parts(e):
    """The real and the imaginary part of the constant e of SR; _NoForm where no formula is known.

    EXAMPLES::

        sage: from _sage_parts import parts  # sagebrush only
        sage: parts(sqrt(2) + I*pi), parts(1/(pi + I))  # sagebrush only
        ((sqrt(2), pi), (pi/(pi^2 + 1), -1/(pi^2 + 1)))
    """
    _work[0] = _MAX_WORK
    return _parts(e)


def _parts(e, k=None):
    """parts(e); with k = 0 or 1 only that one is needed, and the other may be None."""
    from _sage_expr import _number_parts, _expr
    r = _number_parts(e)
    if r is not None:
        return r
    _charge(len(e._s))
    op = e._op()
    if "7:arctanh" not in e._s and "7:arctan2" not in e._s and not _has_complex(e) and _real(e):
        # (arctanh(1/3) is a logarithm and arctan2(1, 3) is arctan(1/3), as in Sage, and I^I is e^(-pi/2))
        return e, _expr(0)
    tag = op[0]
    if tag == "add":
        ps = [_parts(a, k) for a in e.operands()]
        r = tuple(None if j == 1 - k else sum((p[j] for p in ps), _expr(0)) for j in (0, 1)) if k is not None else \
            tuple(sum((p[j] for p in ps), _expr(0)) for j in (0, 1))
    elif tag == "mul":
        r = _expr(1), _expr(0)
        *fs, last = [_parts(f) for f in e.operands()]
        for p in fs:
            r = _product(r, p)
        r = _product(r, last, k)
    elif tag == "pow":
        r = _power(*e.operands(), k)
    elif tag.startswith("fun:"):
        r = _function(tag[4:], e.operands(), k)
    else:
        raise _NoForm
    _charge(sum(len(p._s) for p in r if p is not None))
    return r


def _pick(k, re, im):
    """The parts re() and im(), only the one that is needed."""
    return re() if k != 1 else None, im() if k != 0 else None


def _real(e):
    """Whether the constant e is known to be real."""
    from _sage_expr import _ball, _is_real
    b = _ball(e, 128)
    if b != "base":
        return b is not None and not any(m for m, _ in b[1])
    if e._op()[0] in ("fun:erf", "fun:erfc", "fun:Ei"):
        # (Ei by its principal value at a negative number: DLMF 6.2.5)
        return _real(e.operands()[0])
    if e._op()[0] in ("add", "mul") and all(map(_real, e.operands())):
        return True
    # (with a function that has no enclosure: zeta(3), log(zeta(3)))
    return _is_real(e)


def _has_complex(e):
    return e._op()[0] == "complex" or any(_has_complex(t) for t in e.operands())


def _sign(e):
    """1 or -1 where the constant e is known to be a positive or a negative real number, else None (0 for 0)."""
    from _sage_expr import _ball_signs, _is_positive
    for bits in (128, 512):
        re, im = _ball_signs(e, bits)
        if im == 0 and re is not None:
            return re
        if im:
            return None
    return 1 if _is_positive(e, sage=True) else -1 if _is_positive(-e, sage=True) else None


def _odd(f, w):
    """f(w) for an odd function f, as -f(-w) where w < 0: sin(-2/7*pi) + sin(2/7*pi) is 0."""
    return -f(-w) if _sign(w) == -1 else f(w)


def _zero(a):
    return a._s == "n0/1;"


def _rational(*numbers):
    return all(a._s[:1] == "n" for a in numbers)


def _terms(e):
    """Bounds of the number of terms of the expansion of e, and of the characters of one."""
    tag = e._op()[0]
    if tag == "add":
        ts = [_terms(a) for a in e.operands()]
        return sum(t[0] for t in ts), max(t[1] for t in ts)
    if tag == "mul":
        n, c = 1, 0
        for a in e.operands():
            t = _terms(a)
            n, c = n * t[0], c + t[1]
        return n, c
    if tag == "pow":
        b, x = e.operands()
        n, c = _terms(b)
        if n > 1 and _rational(x) and x._s.endswith("/1;"):
            m = abs(int(x._s[1:-3]))
            if m > _MAX_WORK:
                raise _NoForm
            return _comb(m + n - 1, m), m * c
    return 1, len(e._s)


def _expand(e):
    n, c = _terms(e)
    _charge(n * c)
    return e.expand()


def _product(p, q, k=None):
    """(a + b*I)*(c + d*I), expanded where both factors have two parts."""
    (a, b), (c, d) = p, q
    if _zero(b) or _zero(d):
        return _pick(k, lambda: a * c, lambda: a * d if _zero(b) else b * c)
    if _zero(a) or _zero(c):
        return _pick(k, lambda: -b * d, lambda: b * c if _zero(a) else a * d)
    return _pick(k, lambda: _expand(a * c - b * d), lambda: _expand(a * d + b * c))


# (sqrt(2) + sqrt(3) + I)^n has many terms
_MAX_POWER = 64


def _power(b, x, k):
    from _sage_expr import _expr, _py_number
    import sage_all as S
    zero, one = _expr(0), _expr(1)
    n = _py_number(x._s) if x._s[:1] == "n" else None
    if n is not None and n.denominator == 1:
        n = int(n)
        a, c = z = _parts(b)
        if _zero(c):
            return a ** n, zero
        if _zero(a):
            # (c*I)^n
            r = c ** n if n % 4 in (0, 1) else -c ** n
            return (zero, r) if n % 2 else (r, zero)
        if abs(n) > _MAX_POWER:
            raise _NoForm
        r = one, zero
        bits = bin(abs(n))[2:]
        for i, bit in enumerate(bits):
            last = k if n > 0 and i == len(bits) - 1 else None
            if i:
                r = _product(r, r, None if bit == "1" else last)
            if bit == "1":
                r = _product(r, z, last)
        return r if n > 0 else _reciprocal(*r, k)
    u, v = _parts(x)
    if b._s == "ce":
        return _pick(k, lambda: S.exp(u) * S.cos(v), lambda: S.exp(u) * _odd(S.sin, v))
    s = _sign(b)
    if s:
        r, t = s * b, zero if s > 0 else S.pi
    else:
        a, c = _parts(b)
        r, t = _modulus(a, c), _angle(c, a)
        if n is not None and n.denominator == 2 and not _zero(c) and _rational(r, a, c):
            # (sqrt(3 - 4*I) is 2 - I)
            p, q = S.sqrt((r + a) / 2), S.sqrt((r - a) / 2)
            if _rational(p, q):
                return _power(p + (q if c > 0 else -q) * S.I, _expr(2 * n), k)
    m = r ** u
    if not _zero(t) and not _zero(v):
        m = m * S.exp(-t * v)
    w = u * t if _zero(v) else v * S.log(r) + u * t
    return _pick(k, lambda: m * S.cos(w), lambda: m * _odd(S.sin, w))


def _reciprocal(r, i, k):
    """1/(r + i*I)."""
    if _zero(i):
        return 1 / r, i
    if _zero(r):
        return r, -1 / i
    m = r ** 2 + i ** 2
    return _pick(k, lambda: r / m, lambda: -i / m)


def _angle(c, a):
    """arg(a + c*I)."""
    import sage_all as S
    if not _zero(c):
        s = _sign(a)
        if s == 1:
            return _odd(S.arctan, c / a)
        t = _sign(c)
        if s == -1 and t:
            return _odd(S.arctan, c / a) + t * S.pi
    return S.arctan2(c, a)


def _modulus(a, c):
    """abs(a + c*I)."""
    import sage_all as S
    if _zero(a) or _zero(c):
        return abs(c if _zero(a) else a)
    return S.sqrt(_expand(a ** 2 + c ** 2))


def _arctanh(x):
    """arctanh(x) for |x| < 1, a logarithm for a rational x, as in Sage."""
    import sage_all as S
    return S.log((1 + x) / (1 - x)) / 2 if _rational(x) else S.arctanh(x)


def _real_axis(f, a):
    """The parts of the inverse function f at the real number a, where f(a) isn't real."""
    import sage_all as S
    from _sage_expr import _expr
    zero, s = _expr(0), _sign(a)
    if not s:
        raise _NoForm
    x = s * a
    outside = _sign(x - 1) == 1
    if f == "arctanh" and outside:
        return s * _arctanh(1 / x), s * S.pi / 2
    if f == "arcsin" and outside:
        return s * S.pi / 2, -s * S.arccosh(x)
    if f == "arccos" and outside:
        return (zero, S.arccosh(x)) if s > 0 else (S.pi, -S.arccosh(x))
    if f == "arccosh":
        if outside:
            return -S.arccosh(x), S.pi
        if _sign(1 - x) == 1:
            return zero, S.arccos(a)
    raise _NoForm


def _imaginary_axis(f, b):
    """The parts of the inverse function f at b*I."""
    import sage_all as S
    from _sage_expr import _expr
    zero, s = _expr(0), _sign(b)
    if not s:
        raise _NoForm
    y = s * b
    if f == "arctanh":
        return zero, _odd(S.arctan, b)
    if f == "arcsin":
        return zero, _odd(S.arcsinh, b)
    if f == "arccos":
        return S.pi / 2, -_odd(S.arcsinh, b)
    if f == "arccosh":
        return S.arcsinh(y), s * S.pi / 2
    side = _sign(y - 1)
    if side == 1:
        return (s * S.pi / 2, s * _arctanh(1 / y)) if f == "arctan" else (s * S.arccosh(y), s * S.pi / 2)
    if side == -1:
        return zero, s * (_arctanh(y) if f == "arctan" else S.arcsin(y))
    raise _NoForm


def _function(f, args, k):
    import sage_all as S
    if f == "log" and len(args) == 2:
        return _parts(S.log(args[0]) / S.log(args[1]), k)
    if f == "arctan2":
        (y, u), (x, v) = _parts(args[0]), _parts(args[1])
        if _zero(u) and _zero(v):
            return _angle(y, x), u
    if len(args) != 1 or f not in _FORMULAS and f not in _INVERSE:
        raise _NoForm
    a, b = _parts(args[0])
    if f == "conjugate":
        return a, -b
    if f == "log":
        return _pick(k, lambda: S.log(_modulus(a, b)), lambda: _angle(b, a))
    if f in _INVERSE:
        if _zero(b):
            if f == "arctanh" and _sign(1 - a ** 2) == 1:
                return _arctanh(a), b
            return _real_axis(f, a)
        if _zero(a):
            return _imaginary_axis(f, b)
        if f not in ("arctan", "arctanh"):
            raise _NoForm
        # arctanh(z) = -I*arctan(I*z)
        c, d = (a, b) if f == "arctan" else (-b, a)
        q = _expand(c ** 2 + d ** 2)
        re, im = lambda: _angle(2 * c, 1 - q) / 2, lambda: S.log((q + 1 + 2 * d) / (q + 1 - 2 * d)) / 4
        return _pick(k, re, im) if f == "arctan" else _pick(k, im, lambda: -re())
    if f in ("tan", "cot"):
        m = S.cos(2 * a) + S.cosh(2 * b) if f == "tan" else S.cos(2 * a) - S.cosh(2 * b)
        return _pick(k, lambda: (S.sin(2 * a) if f == "tan" else -S.sin(2 * a)) / m, lambda: S.sinh(2 * b) / m)
    if f == "tanh":
        m = S.cos(2 * b) + S.cosh(2 * a)
        return _pick(k, lambda: S.sinh(2 * a) / m, lambda: S.sin(2 * b) / m)
    if f == "coth":
        m = S.sin(b) ** 2 + S.sinh(a) ** 2
        return _pick(k, lambda: S.cosh(a) * S.sinh(a) / m, lambda: -S.cos(b) * _odd(S.sin, b) / m)
    if f in ("sin", "csc"):
        re, im = lambda: S.sin(a) * S.cosh(b), lambda: S.cos(a) * S.sinh(b)
    elif f in ("cos", "sec"):
        re, im = lambda: S.cos(a) * S.cosh(b), lambda: -S.sin(a) * S.sinh(b)
    elif f in ("sinh", "csch"):
        re, im = lambda: S.sinh(a) * S.cos(b), lambda: S.cosh(a) * S.sin(b)
    else:
        re, im = lambda: S.cosh(a) * S.cos(b), lambda: S.sinh(a) * S.sin(b)
    if f in ("sin", "cos", "sinh", "cosh"):
        return _pick(k, re, im)
    return _reciprocal(re(), im(), k)


_INVERSE = frozenset("arcsin arccos arctan arcsinh arccosh arctanh".split())
_FORMULAS = frozenset("conjugate log sin cos tan cot sec csc sinh cosh tanh coth sech csch".split())
