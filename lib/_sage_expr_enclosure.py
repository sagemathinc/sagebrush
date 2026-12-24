"""Balls and intervals inside symbolic expressions: SR(RIF(1, 2)), x*RBF(2)
and their relations. _sage_expr imports this module when an expression first
meets an enclosure, so a session without one does not hold it.
"""

import math as _m
from fractions import Fraction as _Fraction

from _sage_expr import _REL_OPS, Expression, _call, _expr, _py_number, _to_s, infinity
from _sage_real import _Enclosure, _EnclosureAtom


def _point(v):
    """Whether the engine can hold the enclosure v: a finite point."""
    return v.is_exact() and not any(isinstance(x._lo, float) for x in (v.real(), v.imag()))


def _around(a, c):
    """(a, the enclosure of the symbolic constant c) in one field: a's, or its complex field for a c that is not real."""
    try:
        return a, a.parent()(c)
    except (TypeError, ValueError, NotImplementedError):
        if a._complex:
            raise
    from _sage_balls import ComplexBallField, ComplexIntervalField
    field = (ComplexBallField if a._ball else ComplexIntervalField)(a.parent()._prec)
    return field(a), field(c)


_KEPT = "kept"  # (the approximation of what depends on a power pi^RIF(0, 1) is the enclosure, as in Sage)


def _rounded(form):
    """The value of an expression to more bits than a double has, to be rounded once: the engines' own doubles differ
    in the last bit."""
    from _sage_real import N
    return N(form, 128)


def _middle(v):
    """The exact middle of the enclosure v as an expression, None for one without."""
    from _sage_real import _middle as middle
    parts = [middle(x) for x in (v.real(), v.imag())]
    if any(isinstance(m, float) for m in parts):
        return None
    if not v.imag():
        return _expr(parts[0])
    from _sage_expr import I
    return _expr(parts[0]) + _expr(parts[1]) * I


class _NoForm(Exception):
    """The approximation is the exact middle of the enclosure."""


class _Kept(Exception):
    """The approximation is the enclosure."""


def _number(op, a, b):
    """a op b for numbers a and b: rational expressions, or atoms with an enclosure."""
    if isinstance(a, _EnclosureExpression):
        return _expr(a._combine(op, b, False))
    if isinstance(b, _EnclosureExpression):
        return _expr(b._combine(op, a, True))
    return a._bin(op, b)


def _text(x):
    """The engine's text of a number, None for an enclosure."""
    return None if isinstance(x, _EnclosureExpression) else x._s


def _sign(x):
    """1 or -1 for a number that is certainly positive or negative, else 0."""
    if isinstance(x, _EnclosureExpression):
        v = x._value
        return 0 if v._complex else 1 if v._lo > 0 else -1 if v._hi < 0 else 0
    q = _py_number(x._s)
    return 0 if q is None else (q > 0) - (q < 0)


class _Form:
    """An expression with enclosures as Sage keeps it, which decides its approximation: every number in it is taken at
    its middle, and a power of a constant with an enclosure as its exponent stays one.

    A sum of terms (number, factors); a factor is (base, exponent), the exponent a _Form and the base one of these: the
    engine's text of a constant, a number, a _Form, or a function's (name, _Form). As in Sage, numbers combine at once
    (RIF(1, 2)*pi*RIF(3, 4) has the middle of the product), a number is multiplied into a sum, a positive number comes
    out of a power, the powers of one base are one, and A^c is exp(log(A)*c) for an interval A and a constant c."""
    __slots__ = ("terms", "key")

    def __init__(self, terms):
        self.terms = tuple((c, f) for c, f in terms if isinstance(c, _EnclosureExpression) or c._s != "n0/1;")
        self.key = "[%s]" % "+".join(sorted("%s*%s" % (_key(c), _factors_key(f)) for c, f in self.terms))
        if len(self.key) > 4000:
            # (its text can double with each operation)
            raise _NoForm

    def number(self):
        """The number this is, or None."""
        if not self.terms:
            return _expr(0)
        (c, f), *rest = self.terms
        return None if f or rest else c

    def __reduce__(self):
        return (_Form, (self.terms,))

    def __add__(self, other):
        terms = {}
        for c, f in self.terms + other.terms:
            k = _factors_key(f)
            terms[k] = (_number("add", terms[k][0], c) if k in terms else c, f)
        return _Form(terms.values())

    def __mul__(self, other):
        for a, b in ((self, other), (other, self)):
            c = a.number()
            if c is not None:
                if _text(c) == "n1/1;":
                    return b
                return _Form([(_number("mul", x, c), f) for x, f in b.terms])
        c, factors, again = _expr(1), {}, []
        for x in (self, other):
            if len(x.terms) == 1:
                c, fs = _number("mul", c, x.terms[0][0]), x.terms[0][1]
            else:
                fs = ((x, _one()),)
            for base, e in fs:
                k = _key(base)
                if k in factors:
                    e = factors[k][1] + e
                    again.append(k)
                factors[k] = (base, e)
        r = _Form([(c, tuple(v for k, v in factors.items() if k not in again))])
        for k in dict.fromkeys(again):
            # (pi^2 pi^-2, sqrt(2) sqrt(2) and e^A e^-A are numbers)
            base, e = factors[k]
            r = r * _raised(base, e)
        if len(r.terms) == 1 and len(r.terms[0][1]) == 1:
            c, ((base, e),) = r.terms[0]
            if isinstance(base, _Form) and e.key == _one().key:
                return _Form([(_number("mul", x, c), f) for x, f in base.terms])
        return r

    def value(self):
        """The expression with every number at its middle; _Kept where a power stays an enclosure."""
        total = _expr(0)
        for c, factors in self.terms:
            t = _center(c)
            for base, e in factors:
                x = _at(base)
                n = e.number()
                if isinstance(n, _EnclosureExpression):
                    raise _Kept
                y = e.value()
                if x._s == "n0/1;" and (_py_number(y._s) or float(y)) > 0:
                    t = _expr(0)
                    break
                w = _turned(y) if x._s == "ce" else None
                t = t * (x ** y if w is None else w)
            total = total + t
        return total


def _key(x):
    """A text that tells the bases and numbers of forms apart."""
    if isinstance(x, str):
        return x
    if isinstance(x, _Form):
        return x.key
    if isinstance(x, tuple):
        return "%s(%s)" % (x[0], x[1].key)
    if isinstance(x, _EnclosureExpression):
        v = x._value
        return "%s%s%s%s" % ("ball" if v._ball else "interval", v.parent()._prec, *[(p._lo, p._hi) for p in (v.real(), v.imag())])
    return x._s


def _factors_key(factors):
    return "*".join(sorted("%s^%s" % (_key(b), e.key) for b, e in factors))


def _constant(x):
    return _Form([(x, ())])


def _one():
    return _constant(_expr(1))


def _center(x):
    if not isinstance(x, _EnclosureExpression):
        return x
    m = _middle(x._value)
    if m is None:
        raise _NoForm
    return m


def _at(base):
    if isinstance(base, str):
        return Expression(base)
    if isinstance(base, _Form):
        return base.value()
    if isinstance(base, tuple):
        return _apply(base[0], base[1].value())
    return _center(base)


def _turned(y):
    """exp(z pi) for a complex number z by its angle, as exp(3/2 pi + I pi/2) has the real part 0, which no rounding
    certifies. None for another y."""
    op = y._op()
    if op[0] != "mul" or len(op) != 3 or op[2] != "cp" or not op[1].startswith("z"):
        return None
    from _sage_expr import I
    z = Expression(op[1])
    re, im = (_expr(p) * Expression(op[2]) for p in (z.real(), z.imag()))
    return Expression("ce") ** re * (_apply("cos", im) + _apply("sin", im) * I)


def _apply(name, x):
    return getattr(x, name)() if hasattr(x, name) else Expression(_call("fun", name, x._s)[0])


def _based(base):
    """The form of a factor's base."""
    if isinstance(base, _Form):
        return base
    if isinstance(base, str) and _py_number(base) is not None:
        base = Expression(base)
    if isinstance(base, Expression):
        return _constant(base)
    return _factor(base, _one())


def _factor(base, e):
    return _Form([(_expr(1), ((base, e),))])


def _form_of(x):
    """The form of the expression x."""
    if isinstance(x, _EnclosureConstant):
        return x._structure()
    if _py_number(x._s) is not None or x._s.startswith("z"):
        return _constant(x)
    op = x._op()
    if op[0] in ("add", "mul"):
        parts = [_form_of(Expression(t)) for t in op[1:]]
        r = parts[0]
        for p in parts[1:]:
            r = r + p if op[0] == "add" else r * p
        return r
    if op[0] == "pow":
        return _power(*[_form_of(Expression(t)) for t in op[1:]])
    return _factor(x._s, _one())


def _positive(base):
    """Whether the powers of a factor's base are those of a positive number."""
    if isinstance(base, _EnclosureExpression):
        return _sign(base) > 0
    if not isinstance(base, str):
        return False
    try:
        return float(Expression(base)) > 0
    except (TypeError, ValueError):
        return False


def _power(a, e):
    x, c = a.number(), e.number()
    if x is not None:
        if c is not None:
            if isinstance(x, _EnclosureExpression) or isinstance(c, _EnclosureExpression):
                return _constant(_number("pow", x, c))
            r = x ** c
            op = r._op()
            return _factor(op[1], _constant(Expression(op[2]))) if op[0] == "pow" else _form_of(r)
        if not isinstance(x, _EnclosureExpression):
            return _factor(x._s, e)
        v = x._value
        if v._ball or not isinstance(x, _Bare):
            return _factor(x, e)
        if v._complex:
            return _constant(_EnclosureExpression(_enclosure_power(v, v.parent()(e.value()))))
        if not v._lo and v._hi > 0:
            if _exp(e * _constant(x)).number() is None:
                # (exp(-infinity) or exp(infinity), at the middle of the logarithm)
                return _constant(_expr(0) if e.value() > 0 else infinity)
        if v._lo <= 0 <= v._hi:
            raise _NoForm
        if v._lo < 0:
            from _sage_balls import ComplexIntervalField
            v = ComplexIntervalField(v.parent()._prec)(v)
            v = v.parent()(abs(v).log(), v.arg())
        else:
            v = v.log()
        return _exp(_constant(_EnclosureExpression(v)) * e)
    if len(a.terms) == 1:
        k, factors = a.terms[0]
        whole = c is not None and not isinstance(c, _EnclosureExpression) and getattr(_py_number(c._s), "denominator", 0) == 1
        if whole:
            r = _constant(_number("pow", k, c))
            for base, f in factors:
                r = r * _raised(base, f * e)
            return r
        s = _sign(k)
        if s and c is not None and _text(k) not in ("n1/1;", "n-1/1;"):
            # (sqrt(2 pi) is sqrt(2) sqrt(pi), and (-2 pi)^(1/3) is 2^(1/3) (-pi)^(1/3))
            return _power(_constant(k if s > 0 else -k), e) * _power(_Form([(_expr(s), factors)]), e)
        if len(factors) == 1 and _text(k) == "n1/1;" and _positive(factors[0][0]) and (
                factors[0][1].number() is not None or isinstance(factors[0][0], _EnclosureExpression)):
            # (but exp(A sqrt(2))^sqrt(2) stays as it is)
            base, f = factors[0]
            return _raised(base, f * e)
    elif c is not None and _text(c) == "n1/1;":
        return a
    return _factor(a, e)


def _reciprocal(a):
    x = a.number()
    # (an interval's own reciprocal: its power -1 goes through the logarithm)
    return _power(a, _constant(_expr(-1))) if x is None else _constant(_number("div", _expr(1), x))


def _raised(base, e):
    """The power e of a factor's base."""
    if isinstance(base, str) and base == "ce":
        return _exp(e)
    b, n = _based(base), e.number()
    if b.number() is not None:
        return _power(b, e)
    n = None if n is None else _text(n)
    return _one() if n == "n0/1;" else b if n == "n1/1;" else _factor(base, e)


def _exp(e):
    n = e.number()
    if isinstance(n, _EnclosureExpression):
        return _constant(type(n)(n._value.exp()))
    if n is not None and n._s == "n0/1;":
        return _one()
    if len(e.terms) == 1 and len(e.terms[0][1]) == 1:
        # (exp(A log(2)) is 2^A)
        c, ((base, f),) = e.terms[0]
        if isinstance(base, str) and f.key == _one().key and isinstance(c, _EnclosureExpression):
            op = Expression(base)._op()
            if op[0] == "fun:log" and _py_number(op[1]) is not None:
                return _constant(_number("pow", Expression(op[1]), c))
    return _factor("ce", e)


def _shape(f, *args):
    """The form f gives for these forms, None where it has none."""
    try:
        return f(*args)
    except (_NoForm, TypeError, ValueError, NotImplementedError, ZeroDivisionError, OverflowError):
        return None


_SHAPES = {"add": lambda a, b: a + b, "sub": lambda a, b: a + b * _constant(_expr(-1)), "mul": lambda a, b: a * b,
           "div": lambda a, b: a * _reciprocal(b), "pow": _power}


class _EnclosureConstant(_EnclosureAtom):
    """What an expression with a non-point enclosure and no variable does by its value, an element of the enclosure's
    field: its numerical values, elementary functions, hash and LaTeX. (A point goes to the engine.)

    EXAMPLES::

        sage: v = RIF(3, 4) + pi; w = sqrt(2)*RIF(3, 4)
        sage: 6 < RIF(v).lower(), bool(4 < w), bool(v > 6), hash(w) == hash(w)
        (True, True, True, True)
        sage: RIF(sin(SR(RIF(1, 1.5)))).lower() > 0.84
        True
    """
    __slots__ = ()

    def _approximation(self):
        """The expression without enclosures whose value approximates this one, _KEPT, or None (the exact middle)."""
        try:
            f = self._structure()
            return None if f.number() is not None and isinstance(f.number(), _EnclosureExpression) else f.value()
        except _Kept:
            return _KEPT
        except (_NoForm, TypeError, ValueError, NotImplementedError, ZeroDivisionError, OverflowError):
            return None

    def _structure(self):
        """The _Form; _NoForm for one with a variable, or too long."""
        raise _NoForm

    def _number(self):
        """The enclosure, None where the engine holds the expression or it has a variable."""
        v = self._enclosure()
        return None if v is self else v

    def __float__(self):
        v = self._number()
        form = self._approximation()
        if form is not None and form is not _KEPT:
            return float(_rounded(form))
        return Expression.__float__(self) if v is None else float(v)

    def __complex__(self):
        v = self._number()
        form = self._approximation()
        if form is not None and form is not _KEPT:
            return complex(_rounded(form))
        return Expression.__complex__(self) if v is None else complex(v)

    def n(self, prec=None, digits=None):
        v = self._number()
        if v is None and self._approximation() is None:
            return Expression.n(self, prec, digits)
        # (rounded once from the exact middle; more bits than the enclosure's field has are Sage's too)
        from _sage_real import N
        return N(self, prec, digits)

    numerical_approx = N = n

    def _elementary(self, name):
        """The function of that name at the enclosure, None where the engine is asked."""
        v = self._number()
        if v is None:
            return None
        if name == "sqrt" and not v._complex and not v._ball and v._hi < 0:
            from _sage_balls import ComplexIntervalField
            r = ComplexIntervalField(v.parent()._prec)(0, (-v).sqrt())
            return self._formed(_EnclosureExpression(r), name)
        h = getattr(v, name, None)
        if h is None:
            raise NotImplementedError("%s of an enclosure has no certified value in sagebrush yet" % name)
        return self._formed(_expr(h()), name)

    def _formed(self, r, name):
        """The enclosure r of that function of this one, approximated where this one is."""
        if not isinstance(r, _EnclosureExpression):
            return r
        def f():
            a = self._structure()
            if isinstance(a.number(), _EnclosureExpression):
                return None
            if name == "exp":
                return _exp(a)
            return _power(a, _constant(_expr(_Fraction(1, 2)))) if name == "sqrt" else _factor((name, a), _one())
        return _EnclosureExpression(r._value, _shape(f))

    def __abs__(self):
        v = self._number()
        if v is None:
            return Expression.__abs__(self)
        if v._complex or v._ball:
            return self._elementary("abs")
        if v._lo >= 0 or v._hi <= 0:
            r = v if v._lo >= 0 else -v
        else:
            r = v.parent()(0, max(-v._lo, v._hi))
        return self._formed(_EnclosureExpression(r), "abs")

    def exp(self):
        r = self._elementary("exp")
        return Expression.exp(self) if r is None else r

    def sqrt(self):
        r = self._elementary("sqrt")
        return Expression.sqrt(self) if r is None else r

    def __hash__(self):
        v = self._number()
        return Expression.__hash__(self) if v is None else hash(v)

    def _latex_(self):
        return Expression._latex_(self) if self._number() is None else str(self).replace("pi", "\\pi")


class _EnclosureExpression(_EnclosureConstant, Expression):
    """An SR numeric atom. Preserve the enclosure, including precision,
    through arithmetic and pyobject(). Only finite points can also be
    serialized as exact coefficients for the symbolic engine.
    """
    __slots__ = ("_value", "_form")

    def __init__(self, value, form=None):
        self._value = value
        self._form = form
        self._repr = self._fast = self._h = None

    @property
    def _s(self):
        v = self._value
        x, y = v.real()._lo, v.imag()._lo
        if not _point(v):
            raise NotImplementedError("a non-point enclosure as a symbolic coefficient")
        if not y:
            return _to_s(x)
        return "z%s%s" % (_to_s(x)[1:], _to_s(y)[1:])

    def __reduce__(self):
        return (type(self), (self._value, self._form))

    def _structure(self):
        return self._form or _constant(self)

    def _kept(self):
        return self._value

    def __repr__(self):
        return repr(self._value)

    __str__ = __repr__

    def pyobject(self):
        return self._value

    def _enclosure(self):
        return self if _point(self._value) else self._value

    def __bool__(self):
        if self._value and self._value.contains_zero():
            raise TypeError("indeterminate symbolic enclosure")
        return bool(self._value)

    def __neg__(self):
        return _EnclosureExpression(-self._value, self._form and _shape(_SHAPES["mul"], self._form, _constant(_expr(-1))))

    def _bin(self, op, other, rev=False):
        if isinstance(other, _EnclosureFormula):
            other = other._plain()
        r = self._combine(op, other, rev)
        if not isinstance(other, Expression):
            other = _expr(other)
        if self._form is None and (other._form is None if isinstance(other, _EnclosureExpression) else other._s.startswith("z") or _py_number(other._s) is not None):
            return r  # (two numbers)
        if isinstance(r, _Enclosure) and not isinstance(self, _Bare):
            r = _EnclosureExpression(r)
        if not isinstance(r, _EnclosureExpression):
            return r
        a, b = (_shape(_form_of, x) for x in ((other, self) if rev else (self, other)))
        # (e^RIF(1, 2) is RIF(1, 2).exp(), an interval of its own)
        own = rev and isinstance(self, _Bare) and other._s == "ce"
        return (_Bare if own else _EnclosureExpression)(r._value, None if a is None or b is None else _shape(_SHAPES[op], a, b))

    def _combine(self, op, other, rev):
        import operator
        a = self._value
        if rev and op == "div" and not a:
            raise ZeroDivisionError("symbolic division by zero")
        if isinstance(other, _EnclosureExpression):
            b = other._value
        elif isinstance(other, _Enclosure):
            b = other
        else:
            other = _expr(other)
            if not a and op in ("add", "sub"):
                return -other if op == "sub" and not rev else other
            if other._s.startswith("z"):
                if (rev and op == "pow" and a and not a.imag() and a.is_exact()
                        and isinstance(a.real()._lo, _Fraction) and a.real()._lo.denominator == 1):
                    raise NotImplementedError("non-integral exponents not supported")
                from _sage_balls import ComplexBallField, ComplexIntervalField
                field = (ComplexBallField if a._ball else ComplexIntervalField)(a.parent()._prec)
                b = field(other)
                if op != "div" or not rev:
                    a = field(a)
            else:
                q = _py_number(other._s)
                if q is None:
                    if op == "pow" and not rev and a._complex and not a._ball:
                        if other._names():
                            raise TypeError("unable to simplify to a complex interval approximation")
                        return _enclosure_power(a, a.parent()(other))
                    if other.is_symbol() or other._s in ("cp", "ce"):
                        return _EnclosureFormula(self, op, other, rev)
                    if other._names() or _point(a):
                        return Expression(self._s)._bin(op, other, rev)
                    # (a constant beside inner points: by its enclosure, as the engine has no coefficient for a)
                    a, q = _around(a, other)
                    return _EnclosureExpression(a)._bin(op, _EnclosureExpression(q), rev)
                if op != "pow" and not isinstance(q, (int, _Fraction)):
                    raise TypeError("no common parent for an enclosure and a symbolic floating-point value")
                if op == "div" and not rev and isinstance(q, (int, _Fraction)) and q:
                    return _EnclosureExpression(a * a.parent()(_Fraction(1) / q))
                if op == "pow":
                    if rev and q == 0 and a.real()._hi < 0:
                        raise ValueError("power::eval(): division by zero")
                    if not rev and not a and q and not a._complex and not a._ball:
                        from _sage_real import RealField
                        return infinity if q < 0 else _expr(RealField(a.parent()._prec)(0))
                    if not rev and not a and a._ball and q < 0:
                        raise ValueError("power::eval(): division by zero")
                    if rev and q == 1:
                        return _expr(1)
                b = a.parent()(q)
        if rev:
            a, b = b, a
        if op == "div":
            if not b:
                raise ZeroDivisionError("symbolic division by zero")
            # Symbolic division multiplies by the rounded reciprocal.
            return _EnclosureExpression(a * (1 / b))
        if op == "pow":
            power = _enclosure_power(a, b)
            if not rev and not a._ball and (self._value._complex or b == 2):
                return power
            if not b:
                return _expr(1)
            if not rev and not a._ball and not self._value._complex and not self._value.is_exact():
                # Wide real intervals in SR pass through midpoint-radius
                # arithmetic. Round the radius out before returning to
                # the original endpoint field.
                from _sage_balls import RealBallField
                field = RealBallField(a.parent()._prec)
                def widen(x):
                    if isinstance(x._lo, float) or isinstance(x._hi, float):
                        return x
                    return x.parent()(field(x))
                if power._complex:
                    power = power.parent()(widen(power.real()), widen(power.imag()))
                else:
                    power = widen(power)
            return _EnclosureExpression(power)
        f = {"add": operator.add, "sub": operator.sub, "mul": operator.mul}[op]
        return _EnclosureExpression(f(a, b))

    def __pow__(self, other, mod=None):
        if mod is not None:
            raise TypeError("the 3-argument version of pow() is not supported")
        return self._bin("pow", other)

    def _rel(self, op, other, left=False):
        """The relation self op other (other op self if left)."""
        return _EnclosureRelation(op, _expr(other), self) if left else _EnclosureRelation(op, self, _expr(other))


def _enclosure_power(a, b):
    """Integer powers in CIF and the ball fields, those of a negative
    interval, and the special square in RIF. Other RIF exponents act on
    the logarithm."""
    if not b:
        return a.parent().one()
    if b.is_exact() and not b.imag():
        q = b.real()._lo
        if not isinstance(q, float) and q.denominator == 1 and (q == 2 or a._ball or a._complex or a._hi < 0):
            if q < 0:
                return (1 / a) ** int(-q)
            return a ** int(q)
        if q == _Fraction(1, 2) and a._ball and not a.imag():
            if a.real()._lo >= 0:
                return a.parent()(a.real() ** q)
            if a._complex and a.real()._hi < 0:
                return a.parent()(0, (-a.real()) ** q)
    if not a and b.real()._lo > 0:
        return a
    if not a._complex and a._lo <= 0 <= a._hi:
        if a._ball:
            return a.parent()._nan()
        if a._lo < 0:
            return a.parent()(_m.nan)
        if b._complex or b.contains_zero() or b._hi == _m.inf or b._lo == -_m.inf:
            return a.parent()(-_m.inf, _m.inf)
        # (from the power of 0, which is 0 or infinite, to that of the upper end)
        top = None if a._hi == _m.inf else (a.parent()(a._hi).log() * b).exp()
        if b._lo > 0:
            return a.parent()(0, _m.inf if top is None else top._hi)
        return a.parent()(0 if top is None else top._lo, _m.inf)
    if not a._complex and a._ball and a._lo < 0:
        return a.parent()._nan()
    if not a.imag() and a.real()._lo >= 0:
        return (a.real().log() * b).exp()
    if not a._complex:
        from _sage_balls import ComplexBallField, ComplexIntervalField
        a = (ComplexBallField if a._ball else ComplexIntervalField)(a.parent()._prec)(a)
    return (a.parent()(abs(a).log(), a.arg()) * b).exp()


class _Bare(_EnclosureExpression):
    """An interval or ball of its own beside an expression. Sage's RIF(1, 2)^sqrt(2) is exp(log(RIF(1, 2))*sqrt(2)),
    while SR(RIF(1, 2))^sqrt(2) stays a power, with its base at its middle."""
    __slots__ = ()


class _EnclosureFormula(_EnclosureConstant, Expression):
    """A symbolic term with an enclosure coefficient. Substitution
    reuses the original field rather than an approximate midpoint."""
    __slots__ = ("_atom", "_operation", "_symbol", "_reverse")

    def __init__(self, atom, op, symbol, rev):
        self._atom, self._operation, self._symbol, self._reverse = atom, op, symbol, rev
        self._repr = self._fast = self._h = None

    def __reduce__(self):
        return (_EnclosureFormula, (self._atom, self._operation, self._symbol, self._reverse))

    def _enclosure(self):
        a = self._atom._value
        if _point(a) or self._symbol._names():
            return self
        a, b = _around(a, self._symbol)
        return _EnclosureExpression(a)._combine(self._operation, _EnclosureExpression(b), self._reverse)._value

    def _plain(self):
        """This term as an atom, or the engine's expression."""
        v = self._number()
        return Expression(self._s) if v is None else _EnclosureExpression(v, _shape(self._structure))

    def _structure(self):
        if self._symbol._names():
            raise _NoForm
        a, b = self._atom._structure(), _form_of(self._symbol)
        return _SHAPES[self._operation](*((b, a) if self._reverse else (a, b)))

    def _kept(self):
        """The enclosure, of a point too."""
        a, b = _around(self._atom._value, self._symbol)
        return _EnclosureExpression(a)._combine(self._operation, _EnclosureExpression(b), self._reverse)._value

    def _bin(self, op, other, rev=False):
        if isinstance(other, _EnclosureFormula):
            other = other._plain()
        return self._plain()._bin(op, other, rev)

    def _rel(self, op, other, left=False):
        return self._plain()._rel(op, other, left)

    def __neg__(self):
        return -self._plain()

    def __pow__(self, other, mod=None):
        return self._plain().__pow__(other, mod)

    @property
    def _s(self):
        return Expression(self._atom._s)._bin(self._operation, self._symbol, self._reverse)._s

    def _names(self):
        return self._symbol._names()

    def subs(self, *args, **kw):
        return self._atom._bin(self._operation, self._symbol.subs(*args, **kw), self._reverse)

    substitute = subs

    def __repr__(self):
        a, op, x, rev = self._atom._value, self._operation, str(self._symbol), self._reverse
        if op in ("add", "sub"):
            if op == "sub":
                if rev:
                    a = -a
                else:
                    x = "-" + x
            s = str(a)
            return x + (" - " + s[1:] if s.startswith("-") else " + " + s)
        if op == "div" and rev:
            a, op = 1 / a, "mul"
        if op == "pow" and not rev and not a._complex and not a._ball and a._lo > 0 and isinstance(self._atom, _Bare):
            log_a = a.log()
            if not self._symbol.is_symbol():
                # The SR exponential of a real term expands into its
                # even and odd parts. Normalize the sign in both.
                negative = log_a._lo <= 0
                t = "%s*%s" % (-log_a if negative else log_a, x)
                return "cosh(%s) %s sinh(%s)" % (t, "-" if negative else "+", t)
            return "e^(%s*%s)" % (log_a, x)
        s = str(a)
        if " " in s or s.startswith("[") or (op == "pow" and s.startswith("-")):
            s = "(" + s + ")"
        if op == "pow" and rev:
            return x + "^" + s
        return s + _REL_OPS[op] + x

    __str__ = __repr__

    def __bool__(self):
        a = self._atom._value
        if a._ball and self._symbol.is_symbol():
            coefficient = 1 / a if self._operation == "div" and self._reverse else a
            if not coefficient.is_exact() and not (self._operation == "pow" and self._reverse):
                raise TypeError("indeterminate symbolic enclosure")
        return bool(Expression(self._s)) if a.is_exact() else True


class _EnclosureRelation(Expression):
    """Compare in the enclosure's field on truth testing, keeping both
    operands of the unevaluated relation in their original order."""
    __slots__ = ("_comparison",)

    def __init__(self, op, left, right):
        self._comparison = op
        self._sides = left, right
        self._repr = self._fast = self._h = None

    @property
    def _s(self):
        a, b = self._sides
        return _call("rel", self._comparison, a._s, b._s)[0]

    def __reduce__(self):
        return (_EnclosureRelation, (self._comparison,) + self._sides)

    def __repr__(self):
        def side(x):
            s = str(x)
            if " " in s or "/" in s or s.startswith("["):
                return "(" + s + ")"
            return s
        a, b = self._sides
        return "%s %s %s" % (side(a), self._comparison, side(b))

    __str__ = __repr__

    def subs(self, *args, **kw):
        # Serializing the relation would lose a non-point operand.
        sides = [v if isinstance(v, _EnclosureExpression) else v.subs(*args, **kw)
                 for v in self._sides]
        return _EnclosureRelation(self._comparison, *sides)

    substitute = subs

    def __bool__(self):
        a, b = [x._plain() if isinstance(x, _EnclosureFormula) else x for x in self._sides]
        if not isinstance(a, _EnclosureExpression) and not isinstance(b, _EnclosureExpression):
            return bool(a._rel(self._comparison, b))
        rev = not isinstance(a, _EnclosureExpression)
        atom, other = (b, a) if rev else (a, b)
        v = atom._value
        if not isinstance(other, _EnclosureExpression):
            if not v and other._s.startswith("z"):
                # Against zero, the first nonzero component determines
                # the sign of a symbolic Gaussian rational.
                part = other.real_part() or other.imag_part()
                left, right = (part, _expr(0)) if rev else (_expr(0), part)
                return bool(left._rel(self._comparison, right))
            if (not v.is_exact() and not other._s.startswith("z")
                    and not other._names() and _py_number(other._s) is None):
                # A symbolic constant needs certified bounds. Overlap
                # leaves even disequality undecided.
                other = v.parent()(other)
                if self._comparison == "!=":
                    return bool(_EnclosureExpression(v - other))
        d = atom._bin("sub", other, rev)
        if isinstance(d, _EnclosureFormula):
            v = d._atom._value
            if not v._ball and v.imag() and self._comparison not in ("==", "!="):
                raise TypeError("non-real symbolic comparison")
            if d._symbol.is_symbol():
                if v._ball and not v.is_exact():
                    raise TypeError("indeterminate symbolic enclosure")
                return self._comparison == "!="
            if not v.is_exact():
                c = v.parent()(d._symbol)
                d = _EnclosureExpression(c - v if d._reverse else v - c)
        if not isinstance(d, _EnclosureExpression):
            return bool(Expression(self._s))
        v, op = d._value, self._comparison
        if op == "!=":
            return bool(v)
        if op == "==":
            return not bool(d)
        if v._complex and v._ball:
            raise TypeError("complex balls are unordered")
        if op in ("<", "<="):
            v = -v
        x, y = v.real(), v.imag()
        if x > 0 or (not x and y > 0) or (not v and op in (">=", "<=")):
            return True
        if not y and (x < 0 or (op in ("<", ">") and x <= 0)):
            return False
        if not y and x >= 0 and op in (">=", "<="):
            return True
        raise TypeError("indeterminate symbolic comparison")
