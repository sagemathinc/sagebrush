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


_KEPT = "kept"  # (the form of what depends on a power pi^RIF(0, 1): its approximation is the enclosure, as in Sage)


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


def _power_form(a, c):
    """Where Sage takes the approximation of the power a^c, for an irrational constant c: at the middle of a ball, and
    at the middle of an interval's logarithm."""
    if a._ball:
        m = _middle(a)
        return None if m is None else m ** c
    if not a._complex and a._lo <= 0 <= a._hi:
        return None
    if not a._complex and a._lo < 0:
        from _sage_balls import ComplexIntervalField
        a = ComplexIntervalField(a.parent()._prec)(a)
        a = a.parent()(abs(a).log(), a.arg())
    else:
        a = a.log()
    m = _middle(a)
    return None if m is None else (m * c).exp()


def _keeps(c):
    """Whether the power c^a of the irrational constant c stays an enclosure: not that of e or a root."""
    if c._s == "ce":
        return False
    op = c._op()
    return op[0] != "pow" or _py_number(op[1]) is None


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
        return None

    def _number(self):
        """The enclosure, None where the engine holds the expression or it has a variable."""
        v = self._enclosure()
        return None if v is self else v

    def __float__(self):
        v = self._number()
        form = self._approximation()
        if form is not None and form is not _KEPT:
            return float(form)
        return Expression.__float__(self) if v is None else float(v)

    def __complex__(self):
        v = self._number()
        form = self._approximation()
        if form is not None and form is not _KEPT:
            return complex(form)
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
        h = getattr(v, name, None)
        if h is None:
            raise NotImplementedError("%s of an enclosure has no certified value in sagebrush yet" % name)
        return self._formed(_expr(h()), lambda form: getattr(form, name)() if hasattr(form, name) else Expression(_call("fun", name, form._s)[0]))

    def _formed(self, r, f):
        """The enclosure r of a function f of this one, approximated where this one is."""
        form = self._approximation() or self._linear()
        if form is None or not isinstance(r, _EnclosureExpression):
            return r
        return _EnclosureExpression(r._value, form if form is _KEPT else f(form))

    def _linear(self):
        """The form of a sum, product or quotient with a constant, which only functions of it need."""
        return None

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
        return self._formed(_EnclosureExpression(r), abs)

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
        self._form = _KEPT if isinstance(form, str) else form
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
        return (_EnclosureExpression, (self._value, self._form))

    def _approximation(self):
        return self._form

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
        return _EnclosureExpression(-self._value, self._form if self._form in (None, _KEPT) else -self._form)

    def _bin(self, op, other, rev=False):
        if isinstance(other, _EnclosureFormula):
            other = other._plain()
        r = self._combine(op, other, rev)
        if isinstance(r, _Enclosure) and self._form is not None:
            r = _EnclosureExpression(r)
        if not isinstance(r, _EnclosureExpression):
            return r
        forms = self._form, other._form if isinstance(other, _EnclosureExpression) else None
        x = other if isinstance(other, _EnclosureExpression) else self if isinstance(other, _Enclosure) else _expr(other)
        irrational = op == "pow" and not isinstance(other, (_Enclosure, _EnclosureExpression)) and _py_number(x._s) is None and not x._s.startswith("z")
        if irrational and rev and self._form is None and _keeps(x):
            form = _KEPT
        elif irrational and not rev:
            # (an irrational exponent: at the middle of the base, whatever the exponent's value)
            if forms[0] in (None, _KEPT):
                form = _power_form(self._value, x) if not self._value._complex or self._value._ball else None
            else:
                form = forms[0] ** x
        elif forms == (None, None):
            return r
        elif _KEPT in forms:
            form = _KEPT
        else:
            def of(form, v):
                return form if form is not None else _middle(v._value) if isinstance(v, _EnclosureExpression) else _middle(v) if isinstance(v, _Enclosure) else _expr(v)
            a, b = of(forms[0], self), of(forms[1], other)
            form = None if a is None or b is None else a._bin(op, b, rev)
        return _EnclosureExpression(r._value, form)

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
    """Integer powers in CIF and the ball fields, and the special
    square in RIF. Other RIF exponents act on the logarithm."""
    if not b:
        return a.parent().one()
    if b.is_exact() and not b.imag():
        q = b.real()._lo
        if not isinstance(q, float) and q.denominator == 1 and (q == 2 or a._ball or a._complex):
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
        return a.parent()(-_m.inf, _m.inf)
    if not a._complex and a._ball and a._lo < 0:
        return a.parent()._nan()
    if not a.imag() and a.real()._lo >= 0:
        return (a.real().log() * b).exp()
    if not a._complex:
        from _sage_balls import ComplexBallField, ComplexIntervalField
        a = (ComplexBallField if a._ball else ComplexIntervalField)(a.parent()._prec)(a)
    return (a.parent()(abs(a).log(), a.arg()) * b).exp()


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
        return _EnclosureExpression(a)._bin(self._operation, _EnclosureExpression(b), self._reverse)._value

    def _plain(self):
        """This term as an atom, or the engine's expression."""
        v = self._number()
        return Expression(self._s) if v is None else _EnclosureExpression(v, self._approximation())

    def _approximation(self):
        a, x, form = self._atom._value, self._symbol, self._atom._form
        if x._names():
            return None
        if form is not None and form is not _KEPT:
            return form._bin(self._operation, x, self._reverse)
        if self._operation != "pow":
            return form
        if self._reverse:
            return _KEPT if _keeps(x) else None
        return None if a._complex and not a._ball else _power_form(a, x)

    def _linear(self):
        m = None if self._symbol._names() else _middle(self._atom._value)
        return None if m is None else m._bin(self._operation, self._symbol, self._reverse)

    def _kept(self):
        """The enclosure, of a point too."""
        return _enclosure_power(*reversed(_around(self._atom._value, self._symbol)))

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
        if op == "pow" and not rev and not a._complex and not a._ball and a._lo > 0:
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
