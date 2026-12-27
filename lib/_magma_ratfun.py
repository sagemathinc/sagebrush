"""Rational functions in one variable in Magma mode: quotients of polynomials, what meets a rational function, its
coercions, comparison, valuation and values, its places in sets and sequences, and matrices of rational functions.
Loaded when a program first makes one.

Rewritten from public sources: Magma 2.18's printed answers (which values meet, the words of the errors)."""

import _magma as _m
from _magma import (MRange, MReal, MSeq, MSet, MTuple, MagmaError, _Fraction, _MFFMat, _MFFPoly, _MFFPolyRing,
                    _MFinField, _MFunRat, _MFunRatElt, _NFElt, _fixed_universe, _MResElt, _QQ, _UNDEF, _ZZ,
                    _bad_types, _ext_type, _ffsub, _ffwrap, _fun_field, _incompatible, _int, _is_ff, _num, _sfrac,
                    _smat, _sp, _zq_poly)

_Frac = _sfrac.FractionFieldElement


# ------------------------------------------------------------------ into the field

def _field_const(F, x):
    """The number x (an integer, a rational, an element of the field's prime field) as a constant of the ring behind F,
    or None where it has no place there."""
    if F._char:
        if _is_ff(x):
            W = _ffwrap(x.parent())
            return F._ground.K(int(x)) if W.n == 1 and W.p == F._char else None
        q = _Fraction(x)
        return None if q.denominator % F._char == 0 else F._ground.K(q.numerator) / F._ground.K(q.denominator)
    return None if _is_ff(x) else _m._Rational(x)


def _value(F, num, den=None):
    """The value num/den of the field F, from lists of constants of its ring."""
    B = F._backend_ring
    if den is None:
        return _Frac(B(num), F._one, reduce=False)
    return _Frac(B(num), B(den))


def _constant_value(F, c):
    return _value(F, [c] if c else [])


def _own_poly(F, x):
    """Whether x is a polynomial of the ring whose field of fractions F is."""
    if isinstance(x, _MFFPoly):
        return x.R.F is F._ground
    return not F._char and _zq_poly(x) and (x._ring._base is _sp.ZZ) == (F._ground is _ZZ)


def _poly_value(F, x):
    return _value(F, list(x.p._c if isinstance(x, _MFFPoly) else x._c))


def _reduced(F, n, d):
    """n/d over F's prime field, for lists n and d of integers; ZeroDivisionError where d vanishes there."""
    K = F._ground.K
    return _value(F, [K(int(c)) for c in n], [K(int(c)) for c in d])


def accepts(F, x):
    """Whether x goes into F by itself, beside one of its elements: a number (its denominator prime to the
    characteristic), an element of the prime field, a polynomial of F's own ring, an element of F, and one of the field
    over the integers wherever its denominator doesn't vanish."""
    return meet_value(F, x) is not None


def meet_value(F, x):
    """The value of x in F by Magma's automatic coercion (accepts), or None."""
    if isinstance(x, _MFunRatElt):
        G = x.F
        if G is F:
            return x.v
        if G._char or not F._char and G._ground is not _ZZ:
            return None
        if not F._char:
            return _rehome(F, x.v)
        n, d = G._parts(x.v)
        p = F._char
        if any(int(c.denominator) % p == 0 for q in (n, d) for c in q._c):
            return None
        try:
            return _value(F, *([F._ground.K(int(c.numerator)) / F._ground.K(int(c.denominator)) for c in q._c] for q in (n, d)))
        except ZeroDivisionError:
            return None
    if _num(x) or _is_ff(x):
        c = _field_const(F, x)
        return None if c is None else _constant_value(F, c)
    return _poly_value(F, x) if _own_poly(F, x) else None


def _rehome(F, v):
    """The value v of a field over the integers or the rationals in the other one of the two."""
    B = F._backend_ring
    return _Frac(B(v._num._c), B(v._den._c), reduce=False)


def parent_from(a, b):
    """The field in which a and b meet, one of them its element: of two fields the one over the integers goes into any
    other, and the one over the rationals into those of characteristic p.  None when neither is a rational function."""
    x, y = (a, b) if isinstance(a, _MFunRatElt) else (b, a)
    if not isinstance(x, _MFunRatElt):
        return None
    return y.F if isinstance(y, _MFunRatElt) and _goes_into(x.F, y.F) else x.F


def _apart(op, a, b, pos):
    """The error for a and b that don't meet: two rational functions, or a polynomial divided by a rational function,
    are "not compatible"; anything else is "Bad argument types"."""
    both = isinstance(a, _MFunRatElt) and isinstance(b, _MFunRatElt)
    over = op == "/" and (_zq_poly(a) or isinstance(a, (_MFFPoly, _m._MMPoly, _m._MCoeffPoly)))
    if op.endswith(":="):
        return MagmaError("%s\nArgument types given: %s ~, %s" % ("Arguments are not compatible" if both else "Bad argument types", _ext_type(a), _ext_type(b)),
                          "'%s'" % op, True, pos)
    return _incompatible("C" if both or over else "B", op, a, b, pos) if both or over else _bad_types(op, (a, b), pos)


def _pair(op, a, b, pos):
    """The field in which a and b meet, and their values there."""
    if isinstance(a, _MFunRatElt) and isinstance(b, _MFunRatElt) and a.F is b.F:
        return a.F, a.v, b.v
    F = parent_from(a, b)
    u, v = meet_value(F, a), meet_value(F, b)
    if u is None or v is None:
        raise _apart(op, a, b, pos)
    return F, u, v


def shown(a, b):
    """The operands of div, mod or GCD as Magma's error names them: both as elements of the field, if they meet there."""
    F = parent_from(a, b)
    u, v = meet_value(F, a), meet_value(F, b)
    return (a, b) if u is None or v is None else (_MFunRatElt(F, u), _MFunRatElt(F, v))


# ------------------------------------------------------------------ arithmetic

def _sign(op):
    """The operation: op is "+", "+:=" or, in a reduction, "&+"."""
    return op.lstrip("&")[0]


def binary(op, a, b, pos):
    if not isinstance(a, _MFunRatElt) and not isinstance(b, _MFunRatElt):
        return None
    o = _sign(op)
    F, u, v = _pair(op, a, b, pos)
    if o == "+":
        return _MFunRatElt(F, u + v)
    if o == "-":
        return _MFunRatElt(F, u - v)
    if o == "*":
        return _MFunRatElt(F, u * v)
    if o != "/":
        raise ValueError(op)
    if not v:
        raise MagmaError("Argument 1 is not invertible" if op == "/:=" else "Division by zero", "'%s'" % op, True, pos)
    return _MFunRatElt(F, u / v)


def equal(a, b, pos, op):
    F, u, v = _pair(op, a, b, pos)
    return _same_value(u, v)


def _same_value(u, v):
    # (both in lowest terms with a monic denominator)
    return u._num._c == v._num._c and u._den._c == v._den._c


def python_eq(q, o):
    """q == o for Python: False for what has no place in q's field; elements of the fields over the integers and the
    rationals are equal by value, and one over a finite field equals none of theirs (so that equal ones hash equally)."""
    if isinstance(o, _MFunRatElt):
        return (q.F is o.F or not q.F._char and not o.F._char) and _same_value(q.v, o.v)
    if _zq_poly(o) and not q.F._char:
        return len(q.v._den._c) == 1 and list(q.v._num._c) == list(o._c)
    if isinstance(o, bool) or not (_num(o) or _is_ff(o) or _own_poly(q.F, o)):
        return False
    v = meet_value(q.F, o)
    return v is not None and _same_value(q.v, v)


def whole(x):
    """The rational function x over Q or Z as the number or the polynomial of its field's ring that it equals, or None."""
    if x.F._char:
        return None
    n, d = x.v._num._c, x.v._den._c
    if len(d) > 1:
        return None
    if len(n) < 2:
        c = _Fraction(n[0]) if n else 0
        return int(c) if not n or c.denominator == 1 else _m._qelt(c)
    if x.F._ground is _ZZ and any(_Fraction(c).denominator != 1 for c in n):
        return None
    return x.F._poly_out(x.v._num)


def constant(x):
    """The rational function x over GF(p) as the element of GF(p) that it equals, or None."""
    n, d = x.v._num._c, x.v._den._c
    if not x.F._char or len(n) > 1 or len(d) > 1:
        return None
    return n[0] if n else x.F._ground.K(0)


def key(x):
    """The key of x in a set or multiset: the number or the polynomial it equals under theirs, else its reduced
    numerator and denominator, which determine it."""
    p = constant(x) if x.F._char else whole(x)
    if p is not None:
        return p if x.F._char else _m._key(p)
    lift = int if x.F._char else _Fraction
    return ("fun", x.F._char, tuple(lift(c) for c in x.v._num._c), tuple(lift(c) for c in x.v._den._c))


def hash_of(x):
    if not x.F._char and len(x.v._den._c) == 1:
        # (as the polynomial over the rationals, over the integers too: equal polynomials of the two rings hash equally)
        return hash(_m._zq_ring(_sp.QQ)([_Fraction(c) for c in x.v._num._c]))
    return hash(key(x))


# ------------------------------------------------------------------ quotients of polynomials

def _ground_of(f):
    """The ground ring of the field of fractions of the polynomial f's ring, or None for one Sagebrush doesn't make."""
    if isinstance(f, _MFFPoly):
        return f.R.F if f.R.F.n == 1 else None
    return _ZZ if f._ring._base is _sp.ZZ else _QQ if f._ring._base is _sp.QQ else None


def _wider(a, b):
    """The ground ring of the field in which the polynomials a and b meet, None if they don't, or if it isn't one of
    the three kinds."""
    j, k = _ground_of(a), _ground_of(b)
    if j is None or k is None:
        return None
    if j is k:
        return j
    if j is _ZZ:
        return k
    if k is _ZZ:
        return j
    # (a polynomial over the rationals goes into GF(p)[x] where p divides none of its denominators)
    f, k = (a, k) if j is _QQ else (b, j) if k is _QQ else (None, None)
    return k if f is not None and all(int(c.denominator) % k.p for c in f._c) else None


def quotient(a, b, pos, op):
    """a / b, or the value of a /:= b, one of them a polynomial in one variable and the other a polynomial or a number:
    rational functions of the field of fractions, or for /:= a polynomial."""
    poly = lambda x: _zq_poly(x) or isinstance(x, _MFFPoly)
    if any(isinstance(x, _MFFPoly) and x.R.F.n > 1 for x in (a, b)):
        return None
    if poly(a) and poly(b):
        ground = _wider(a, b)
        if ground is None:
            if _ground_of(a) is None or _ground_of(b) is None:
                return None
            raise _operands("Arguments are not compatible", op, a, b, pos)
    else:
        f, c = (a, b) if poly(a) else (b, a)
        ground = _ground_of(f)
        if ground is None:
            return None
        if isinstance(c, (MReal, _NFElt, _MResElt, bool)) or not (_num(c) or _is_ff(c)):
            raise _operands("Bad argument types", op, a, b, pos)
        if ground is _ZZ and isinstance(c, _Fraction) and not _int(c) or ground is _QQ and _is_ff(c):
            # (the integers' polynomials take no rational number beside them, not even 2/1)
            raise _operands("Bad argument types", op, a, b, pos)
    F = _fun_field(ground)
    if not F._named:
        _name_after_ring(F)
    u, v = (_into_ring(F, x) for x in (a, b))
    if u is None or v is None:
        raise _operands("Bad argument types", op, a, b, pos)
    if op == "/:=":
        # (the quotient stays among the polynomials: the divisor is to be a unit of their ring)
        if len(v) != 1 or ground is _ZZ and v[0] not in (1, -1):
            raise MagmaError("Argument 1 is not invertible", "'/:='", True, pos)
        return F._poly_out(F._backend_ring([c / v[0] for c in u]))
    if not v:
        raise MagmaError("Division by zero", "'%s'" % op, True, pos)
    return _MFunRatElt(F, _value(F, u, v))


def _operands(words, op, a, b, pos):
    if op.endswith(":="):
        return MagmaError("%s\nArgument types given: %s ~, %s" % (words, _ext_type(a), _ext_type(b)), "'%s'" % op, True, pos)
    return _incompatible("C", op, a, b, pos) if "compatible" in words else _bad_types(op, (a, b), pos)


def _into_ring(F, x):
    """The polynomial or number x as coefficients of the ring behind F, or None."""
    if isinstance(x, _MFFPoly):
        return list(x.p._c)
    if _zq_poly(x):
        cs = [_field_const(F, _Fraction(int(c.numerator), int(c.denominator))) for c in x._c]
        while cs and not cs[-1]:
            cs.pop()
        return cs
    c = _field_const(F, x)
    return None if c is None else [c] if c else []


def _name_after_ring(F):
    """A field of fractions that has no name of its own takes its polynomial ring's name when a quotient is first made."""
    R = F._integer_ring
    name = R.name if isinstance(R, _MFFPolyRing) else R._shown
    if name is not None:
        F._magma_names([name])


# ------------------------------------------------------------------ coercions: F!x, P!q, k!q

def _illegal(words="Illegal coercion"):
    return MagmaError(words, "'!'", False)


def _ring_coefficients(F, x):
    """x as F's polynomial ring takes it under !: a list of constants, or TypeError."""
    if isinstance(x, (_MFunRatElt, bool, str)):
        if isinstance(x, _MFunRatElt):
            p = as_polynomial(F._ground, x)
            if p is not None:
                return p
        raise TypeError("no element of the ring")
    if _zq_poly(x):
        if F._ground is _ZZ and any(_Fraction(c).denominator != 1 for c in x._c) and len(x._c) > 1:
            raise TypeError("not integral")
        cs = [_field_const(F, _Fraction(int(c.numerator), int(c.denominator))) for c in x._c]
    elif isinstance(x, _MFFPoly):
        if F._char and x.R.F is F._ground:
            return list(x.p._c)
        cs = [_ff_const(F, c) for c in x.p._c]
    else:
        cs = [_scalar_const(F, x)]
    if None in cs:
        raise TypeError("a coefficient outside the ground ring")
    while cs and not cs[-1]:
        cs.pop()
    return cs


def _ff_const(F, c):
    """An element of a finite field as a constant of F: the integer it lifts to over the integers, itself over its own
    prime field; None elsewhere."""
    if F._ground is _QQ:
        return None
    if F._char and _ffwrap(c.parent()).p != F._char:
        return None
    k = _ffsub.prime_value(c)
    return None if k is None else F._ground.K(int(k)) if F._char else _m._Rational(int(k))


def _scalar_const(F, x):
    if _num(x):
        return _field_const(F, x)
    if _is_ff(x):
        return _ff_const(F, x)
    if isinstance(x, _MResElt):
        if F._char:
            return F._ground.K(int(x.v)) if x.R.m % F._char == 0 else None
        return _m._Rational(int(x.v)) if F._ground is _ZZ else None
    if isinstance(x, _NFElt):
        v = _m._scalar(x)
        return None if v is None else _field_const(F, _Fraction(v))
    if isinstance(x, MReal):
        k = _m._more().real_int(x) if F._ground is _ZZ else None
        return None if k is None else _m._Rational(k)
    if isinstance(x, _m._MMPoly) and x.p.is_constant():
        return _scalar_const(F, x.p.constant_coefficient())
    return None


def coerce_value(F, x):
    """The value of F!x.  A sequence of two is numerator and denominator, any other one the coefficients of a
    polynomial; TypeError for what has no place, ZeroDivisionError for the denominator 0."""
    if isinstance(x, _MFunRatElt):
        return _from_field(F, x)
    if _is_sequence(x):
        return _from_sequence(F, x)
    return _value(F, _ring_coefficients(F, x))


def _is_sequence(x):
    return isinstance(x, (MSeq, MRange)) and not isinstance(x, MTuple)


def _admit_sequence(x):
    """Refuse a sequence x whose coercion isn't settled: a range of one integer (Magma 2.18 takes [3..3] into Q(t) as
    0 and stops with an internal error over Z), or a hole; at any depth, after a count of the entries."""
    _m._admit_poly_ranges(x)
    stack = [x]
    while stack:
        y = stack.pop()
        if isinstance(y, MRange):
            if y.size() == 1:
                raise MagmaError("coercion of a range of one integer into a field of rational functions is not supported yet", "'!'")
        else:
            for c in y:
                if c is _UNDEF:
                    raise MagmaError("coercion of a sequence with undefined entries is not supported yet", "'!'")
                if _is_sequence(c):
                    stack.append(c)


def _from_sequence(F, x):
    _admit_sequence(x)
    if (x.size() if isinstance(x, MRange) else len(x)) == 2:
        a, b = x
        if F._ground is _QQ:
            # (two whole numbers, whatever ring they lie in, are a rational number: only else elements of Q[t])
            try:
                return _constant_value(F, _whole_quotient(a, b))
            except (TypeError, ZeroDivisionError):
                pass
        n, d = _entry(F, a), _entry(F, b)
        return _value(F, n, d)
    return _value(F, _stripped([_constant_entry(F, c, x) for c in x]))


class _Whole:
    """What _constant_entry asks of a field, for the ring of integers."""
    _ground, _char = _ZZ, 0


class _Rationals:
    """The same for the rational numbers."""
    _ground, _char = _QQ, 0


def _stripped(cs):
    while cs and not cs[-1]:
        cs.pop()
    return cs


def _entry(F, x):
    """An entry x of a sequence of two, as an element of F's polynomial ring: its coefficients."""
    if _is_sequence(x):
        return _stripped([_constant_entry(F, c, x) for c in x])
    cs = _ring_coefficients(F, x)
    if F._ground is _ZZ and any(_Fraction(c).denominator != 1 for c in cs):
        raise TypeError("not integral")  # (Z(t)!(1/2) is there, but Z[t] has no 1/2)
    return cs


def _constant_entry(F, x, s):
    """An entry x of the sequence s as a coefficient, an element of the ring behind F: a sequence again as that ring
    takes it.  Over Z and Q a sequence of one is its entry, over Q one of two integers a quotient; over GF(p) one of
    an integer or of an element of GF(p) is its entry, and one of no integers or no elements of GF(p) is 0."""
    if not _is_sequence(x):
        cs = _entry(F, x)
        if len(cs) > 1:
            raise TypeError("no constant")
        return cs[0] if cs else F._ground.K(0) if F._char else _m._Rational(0)
    if isinstance(x, MRange):
        raise TypeError("a range")
    if F._char:
        u = _m._universe(x)
        if u is None and isinstance(getattr(x, "universe", None), _MFinField):
            u = ("struct", x.universe)
        if u is None:
            if len(x) or all(_m._universe(y) is None for y in s if _is_sequence(y)):
                raise TypeError("no universe")
            return F._ground.K(0)
        R = u[1]
        if u[0] != "struct":
            R = _scalar_ring(R) if type(R) is int or _is_ff(R) else None
        if len(x) > 1 or not (R is _ZZ or isinstance(R, _MFinField) and R.p == F._char and R.n == 1):
            raise TypeError("no element of the prime field")
        return _constant_entry(F, x[0], x) if len(x) else F._ground.K(0)
    if len(x) == 1:
        return _constant_entry(F, x[0], x)
    if len(x) != 2 or F._ground is _ZZ:
        raise TypeError("no number")
    try:
        return _whole_quotient(*x)
    except ZeroDivisionError:
        raise TypeError("no number")


def _whole_quotient(a, b):
    """a/b for two entries that are whole numbers by value; TypeError otherwise."""
    a, b = _whole_number(a), _whole_number(b)
    if not b:
        raise ZeroDivisionError
    return _m._Rational(a) / _m._Rational(b)


def _whole_number(x):
    if _is_sequence(x):
        if isinstance(x, MRange) or len(x) != 1:
            raise TypeError("no number")
        return _whole_number(x[0])
    cs = _entry(_Whole, x)
    if len(cs) > 1:
        raise TypeError("no number")
    return int(cs[0]) if cs else 0


def _from_field(F, x):
    """F!x for an element x of another function field: numerator and denominator taken over one after the other."""
    G = x.F
    if G is F:
        return x.v
    if not F._char and not G._char:
        return _rehome(F, x.v)
    if not x.v:
        return _value(F, [])
    n, d = G._parts(x.v)
    if G._char:
        if F._ground is not _ZZ:
            raise _illegal("Denominator cannot be coerced")
        return _value(F, *([_m._Rational(int(c)) for c in p.p._c] for p in (n, d)))
    if G._ground is _QQ:
        p = F._char
        for q, words in ((d, "Denominator"), (n, "Numerator")):
            if any(int(c.denominator) % p == 0 for c in q._c):
                raise _illegal(words + " cannot be coerced")
        K = F._ground.K
        return _value(F, *([K(int(c.numerator)) / K(int(c.denominator)) for c in q._c] for q in (n, d)))
    try:
        return _reduced(F, n.list(), d.list())
    except ZeroDivisionError:
        raise _illegal("Resulting denominator is zero")


def as_polynomial(ground, x):
    """The rational function x as the coefficients of the polynomial that it is over ground (the integers, the
    rationals, a finite field), as P!x takes it, or None: a constant goes wherever its number goes, a polynomial only
    into the ring of its own field."""
    n, d = x.v._num._c, x.v._den._c
    if len(d) > 1:
        return None
    if len(n) > 1:
        if x.F._ground is not ground or ground is _ZZ and any(_Fraction(c).denominator != 1 for c in n):
            return None
        return list(n)
    c = n[0] if n else 0
    if x.F._char:
        if ground is _ZZ:
            return [int(c)] if c else []
        if not isinstance(ground, _MFinField) or ground.p != x.F._char:
            return None
        return [ground.K(int(c))] if c else []
    c = _Fraction(c)
    if isinstance(ground, _MFinField):
        if c.denominator % ground.p == 0:
            return None
        c = ground.K(c.numerator) / ground.K(c.denominator)
    elif ground is _ZZ:
        if c.denominator != 1:
            return None
        c = int(c)
    return [c] if c else []


def into_polynomials(R, x, pos):
    """R!x for a ring R of polynomials over the integers, the rationals or a finite field."""
    ff = isinstance(R, _MFFPolyRing)
    p = as_polynomial(R.F if ff else _ZZ if R.base_ring() is _sp.ZZ else _QQ, x)
    if p is None:
        raise MagmaError("Illegal coercion", "'!'", False, pos)
    return _MFFPoly(R, R.P(p)) if ff else R(p)


def in_finite_ring(R, x):
    """x in R, x a rational function and R the polynomials over a finite field."""
    if x.F._ground is not R.F:
        raise MagmaError("Bad argument types", "'in'", True)
    return len(x.v._den._c) == 1


def into_finite_field(K, x):
    """K!x for a finite field K: only a constant goes in."""
    n, d = x.v._num._c, x.v._den._c
    if len(n) > 1:
        raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: FldFunRatUElt", "'!'", False)
    p = as_polynomial(K, x) if len(d) == 1 and len(n) < 2 else None
    if p is None:
        raise _illegal()
    return p[0] if p else K.K(0)


def into_finite_ring(R, x):
    """R!x for a ring R of polynomials over a finite field and x of another ring, by its value, or None."""
    if isinstance(x, _MResElt):
        return _MFFPoly(R, R.P([R.F.K(int(x.v))] if int(x.v) % R.F.p else [])) if x.R.m % R.F.p == 0 else None
    return _put_polynomial(R, (1, R.F), x)


# ------------------------------------------------------------------ parts and valuation

def _one_of(f):
    return _MFFPoly(f.R, f.R.P([f.R.F.K(1)])) if isinstance(f, _MFFPoly) else f.parent()(1)


def numerator(x):
    return x.F._parts(x.v)[0] if isinstance(x, _MFunRatElt) else x


def denominator(x):
    return x.F._parts(x.v)[1] if isinstance(x, _MFunRatElt) else _one_of(x)


def valuation(f, p):
    """The largest k with p^k dividing f, for polynomials over one finite field; of a rational function the numerator's
    less the denominator's."""
    where = "'Valuation'"
    if isinstance(f, _MFunRatElt):
        if not (_zq_poly(p) or isinstance(p, _MFFPoly)):
            raise _bad_types("Valuation", (f, p))
        if not _own_poly(f.F, p):
            raise _incompatible("C", "Valuation", f, p, _m._located("Valuation"))
        if not f.v:
            raise MagmaError("Valuation of 0 (Infinity in Magma) is not supported yet", where)
        n, d = f.F._parts(f.v)
        if not f.F._char:
            return _m._poly_valuation(n, p) - _m._poly_valuation(d, p)
        return valuation(n, p) - valuation(d, p)
    if not isinstance(f, _MFFPoly) and not _zq_poly(f):
        raise _bad_types("Valuation", (f, p))
    if not isinstance(p, _MFFPoly) or not isinstance(f, _MFFPoly) or f.R is not p.R:
        raise MagmaError("Valuation of polynomials of two rings is not supported yet", where)
    if not f.p._c:
        raise MagmaError("Valuation of 0 (Infinity in Magma) is not supported yet", where)
    if not p.p._c:
        raise MagmaError("Valuation by 0 of a polynomial over a finite field is not supported yet", where)
    if p.p.degree() < 1:
        raise MagmaError("Valuation by a unit is not supported yet (Magma's never returns)", where)
    c, e = f.p._c, p.p._c
    if not any(e[:-1]):
        # (by a power of the variable: the zeros below the lowest term)
        return next(i for i, x in enumerate(c) if x) // (len(e) - 1)
    k = 0
    while True:
        q, r = _m._ffpoly_op("div", f, p, None), _m._ffpoly_op("mod", f, p, None)
        if r.p._c:
            return k
        f, k = q, k + 1


# ------------------------------------------------------------------ matrices of rational functions

# Such a matrix is an _MMatrix whose entries are _MFunRatElt, all of one field.  Below, the ring of a matrix is that
# field, the integers, the rationals, a polynomial ring or a finite field; it is "of an algebra" when it is square and
# not of a module of matrices (_MModMat).

def matrix_ring(M):
    """The coefficient ring of the matrix M, as far as rational functions meet it; None for another one."""
    if isinstance(M, _MFFMat):
        return M.F
    for r in M._rows:
        for x in r:
            if isinstance(x, _MFunRatElt):
                return x.F
    K = _m._matalg().kind_of(M)
    return None if K is None or K[0] not in ("Z", "Q", "PZ", "PQ") else K[1]


def _algebra(M):
    return M.is_square() and not (M.mod if isinstance(M, _MFFMat) else isinstance(M, _m._MModMat))


def _goes_into(R, F):
    """Whether the ring R goes into the function field F without being asked."""
    if isinstance(R, _MFunRat):
        return R is F or R._ground is _ZZ or R._ground is _QQ and bool(F._char)
    if isinstance(R, _MFinField):
        return R is F._ground
    if isinstance(R, _sp.PolynomialRing_):
        return not F._char and (R._base is _sp.ZZ) == (F._ground is _ZZ)
    return R is not None


def _cover(R, S):
    """The function field in which the rings R and S meet, one of them such a field, or None."""
    for F, T in ((R, S), (S, R)):
        if isinstance(F, _MFunRat) and _goes_into(T, F):
            return F
    return None


def _values(F, M):
    """The entries of M as values of the function field F, or None where one has no place there."""
    if isinstance(M, _MFFMat):
        n, v = M.ncols(), M.M.list()
        rows = [v[i:i + n] for i in range(0, len(v), n)] if n else [[] for _ in range(M.nrows())]
    else:
        rows = M._rows
    out = [[meet_value(F, x) for x in r] for r in rows]
    return None if any(x is None for r in out for x in r) else out


def _matrix_of(F, rows, n, module=False):
    cls = _m._MModMat if module and len(rows) == n else _m._MMatrix
    return cls(_m._sa.SR, [[_MFunRatElt(F, v) for v in r] for r in rows], n)


def _zero(F):
    return _constant_value(F, 0)


def _one(F):
    return _constant_value(F, F._backend_ring.base_ring()(1))


def _times(F, A, B, n):
    """The product of the rows A and B, n the number of B's columns."""
    zero = _zero(F)
    out = []
    for r in A:
        row = [zero] * n
        for x, s in zip(r, B):
            if x:
                row = [y + x * z if z else y for y, z in zip(row, s)]
        out.append(row)
    return out


def _eliminated(F, rows, n):
    """The reduced row echelon form of rows, by Gauss and Jordan's elimination over the field, and its pivots' number:
    pivots are sought in the first n columns only."""
    rows, at = [list(r) for r in rows], 0
    for j in range(n):
        i = next((i for i in range(at, len(rows)) if rows[i][j]), None)
        if i is None:
            continue
        rows[at], rows[i] = rows[i], rows[at]
        p = rows[at][j]
        top = rows[at] = [x / p if x else x for x in rows[at]]
        for k, r in enumerate(rows):
            c = r[j]
            if k != at and c:
                rows[k] = [x - c * y if y else x for x, y in zip(r, top)]
        at += 1
    return rows, at


def _unit_rows(F, n):
    zero, one = _zero(F), _one(F)
    return [[one if i == j else zero for j in range(n)] for i in range(n)]


def _inverse_rows(F, rows):
    """The inverse of a square matrix, None if it has none."""
    n = len(rows)
    out, rank = _eliminated(F, [r + e for r, e in zip(rows, _unit_rows(F, n))], n)
    return [r[n:] for r in out] if rank == n else None


def echelon(M):
    """The reduced echelon form of M, a matrix T with T*M equal to it (None unless M's rows are independent, when T is
    the only one), both as matrices."""
    F, m, n = matrix_ring(M), M.nrows(), M.ncols()
    rows, _ = _eliminated(F, [r + e for r, e in zip(_values(F, M), _unit_rows(F, m))], n)
    module = isinstance(M, _m._MModMat)
    E = _matrix_of(F, [r[:n] for r in rows], n, module)
    full = all(any(r[:n]) for r in rows)
    return E, _matrix_of(F, [r[n:] for r in rows], m) if full else None


def rank(M):
    F = matrix_ring(M)
    return _eliminated(F, _values(F, M), M.ncols())[1]


def matrix_power(M, e, op, pos):
    """M^e, e any integer: by repeated squaring, of the inverse for e < 0."""
    fail = lambda words: MagmaError(words, "'%s'" % op, True, pos)
    if not M.is_square():
        raise fail("Argument 1 is not square")
    F, n = matrix_ring(M), M.ncols()
    rows = _values(F, M)
    if e < 0:
        rows, e = _inverse_rows(F, rows), -e
        if rows is None:
            raise fail("Argument 1 is not invertible")
    out = None
    while e:
        if e & 1:
            out = rows if out is None else _times(F, out, rows, n)
        e >>= 1
        if e:
            rows = _times(F, rows, rows, n)
    return _matrix_of(F, _unit_rows(F, n) if out is None else out, n, isinstance(M, _m._MModMat))


def _type_name(x):
    """The type Magma's errors name for a matrix or a scalar."""
    if not isinstance(x, _smat.Matrix):
        return _ext_type(x)
    R = matrix_ring(x)
    return "%s[%s]" % ("AlgMatElt" if _algebra(x) else "ModMatFldElt" if isinstance(R, _MFunRat) or R is _m._sa.QQ else "ModMatRngElt", _ring_name(R))


def _ring_name(R):
    if isinstance(R, _MFunRat):
        return "FldFunRat[%s]" % ("FldFin" if R._char else "RngInt" if R._ground is _ZZ else "FldRat")
    if isinstance(R, _MFinField):
        return "FldFin"
    if isinstance(R, _sp.PolynomialRing_):
        return "RngUPol[%s]" % ("RngInt" if R._base is _sp.ZZ else "FldRat")
    return "RngInt" if R is _m._sa.ZZ else "FldRat"


def _meeting(words, op, a, b, pos):
    tilde = " ~" if op.endswith(":=") else ""
    return MagmaError("%s\nArgument types given: %s%s, %s" % (words, _type_name(a), tilde, _type_name(b)), "'%s'" % op, True, pos)


_NC, _BAD = "Arguments are not compatible", "Bad argument types"


def _by_value(R, c):
    """The scalar c as an element of the matrix ring R by its value (Magma's !), or None: a value of the function field
    R; else a number, a polynomial or a finite field's element for a rational function c."""
    if isinstance(R, _MFunRat):
        if isinstance(c, bool):
            return None
        try:
            return coerce_value(R, c)
        except (TypeError, ValueError, ZeroDivisionError, MagmaError):
            return None
    if R is None:
        return None
    ground = R if isinstance(R, _MFinField) else _QQ if R is _m._sa.QQ or getattr(R, "_base", None) is _sp.QQ else _ZZ
    p = as_polynomial(ground, c)
    if p is None or len(p) > 1 and not isinstance(R, _sp.PolynomialRing_):
        return None
    if isinstance(R, _sp.PolynomialRing_):
        return R(p)
    c = p[0] if p else 0
    return c if isinstance(R, _MFinField) and p else R.K(0) if isinstance(R, _MFinField) else _m._qelt(c) if ground is _QQ else int(c)


def _entries(M):
    return M.nrows() and M.ncols()


def matrix_binary(op, a, b, pos):
    """a op b for + - * / and their := forms: one a matrix, and rational functions in one of the two."""
    A, B = (isinstance(x, (_smat.Matrix, _MFFMat)) for x in (a, b))
    if A and B:
        if op == "*" and a.ncols() == b.nrows() and not (_entries(a) and _entries(b)):
            # (the shape is the product's; Magma takes no such matrices beside rational functions)
            F = next(R for R in (matrix_ring(a), matrix_ring(b)) if isinstance(R, _MFunRat))
            return _matrix_of(F, [[_zero(F)] * b.ncols() for _ in range(a.nrows())], b.ncols(), a.nrows() != b.ncols())
        return _matrix_matrix(op, a, b, pos)
    M, c = (a, b) if A else (b, a)
    if isinstance(c, _MFunRatElt) and not _entries(M) and (op == "*" or op == "/" and A and c.v):
        return M  # (as it is, whatever its shape)
    if isinstance(c, _MODULES):
        raise MagmaError("arithmetic of a matrix of rational functions and a vector is not supported yet", "'%s'" % op, True, pos)
    R, o, algebra = matrix_ring(M), _sign(op), _algebra(M)
    if R is None:
        raise MagmaError("arithmetic of a matrix over this ring and a rational function is not supported yet", "'%s'" % op, True, pos)
    if not (_num(c) or _is_ff(c) or _zq_poly(c) or isinstance(c, (_MFunRatElt, _MFFPoly, MReal, _MResElt, _NFElt, _m._MMPoly))) or isinstance(c, bool):
        raise _meeting(_BAD, op, a, b, pos)
    if not algebra:
        if op.endswith(":=") and (o in "+-" or o == "/" and not A):
            raise MagmaError(_BAD, "'%s'" % op, True, pos)
        if o in "+-" or not A and o == "/":
            raise _meeting(_BAD, op, a, b, pos)
        op = o
    if op.endswith(":=") or o == "/" and not A:
        # (by the rings alone, not by the scalar's value)
        S = c.F if isinstance(c, _MFunRatElt) else None
        F = _cover(R, S) if S is not None else R
        v = None if F is None else meet_value(F, c)
        rows = None if v is None else _values(F, M)
        if rows is None:
            number = _num(c) or _is_ff(c) or isinstance(c, (MReal, _MResElt, _NFElt))
            raise _meeting(_BAD if op.endswith(":=") or number or not isinstance(R, _MFunRat) else _NC, op, a, b, pos)
        if not op.endswith(":="):
            raise _no_division(F, op, pos)
        # (c /:= M is c times the inverse of M)
        if o == "/" and not A:
            o, rows = "*", _inverse_rows(F, rows)
            if rows is None:
                raise MagmaError("Argument 1 is not invertible", "'%s'" % op, True, pos)
        return _scalar_op(o, F, rows, M, v, A, op, pos)
    k = _by_value(R, c)
    if k is not None:
        if isinstance(R, _MFunRat):
            return _scalar_op(o, R, _values(R, M), M, k, A, op, pos)
        act = {"+": _m._add, "-": _m._sub, "*": _m._mul, "/": _m._div}[o]
        return act(M, k, pos) if A else act(k, M, pos)
    F = _cover(R, c.F) if algebra and isinstance(c, _MFunRatElt) else None
    rows = None if F is None else _values(F, M)
    if rows is None or meet_value(F, c) is None:
        raise _meeting(_NC, op, a, b, pos)
    if o == "/":
        raise _no_division(F, op, pos)
    return _scalar_op(o, F, rows, M, meet_value(F, c), A, op, pos)


# (what a rational function meets in place of a scalar and isn't one)
_MODULES = (_m._MVector, _m._MFFVec)


def _no_division(F, op, pos):
    t = "AlgMatElt[%s]" % _ring_name(F)
    return MagmaError("%s\nArgument types given: %s, %s" % (_NC, t, t), "'%s'" % op[:1], True, pos)


def _scalar_op(o, F, rows, M, v, first, op, pos):
    """The matrix with the given rows over F (M's) and the scalar v under o, the matrix first or not."""
    if o == "/":
        if not v:
            raise MagmaError("Argument 1 is not invertible" if op.endswith(":=") else "Argument 2 is not a unit", "'%s'" % op, True, pos)
        rows = [[x / v for x in r] for r in rows]
    elif o == "*":
        rows = [[x * v for x in r] for r in rows]
    else:
        if o == "-" and first:
            v = -v
        elif o == "-":
            rows = [[-x for x in r] for r in rows]
        rows = [[x + v if i == j else x for j, x in enumerate(r)] for i, r in enumerate(rows)]
    return _matrix_of(F, rows, M.ncols(), not _algebra(M))


def _matrix_matrix(op, a, b, pos):
    R, S, o, mutate = matrix_ring(a), matrix_ring(b), _sign(op), op.endswith(":=")
    if R is None or S is None:
        raise MagmaError("arithmetic of a matrix of rational functions and one over this ring is not supported yet", "'%s'" % op, True, pos)
    p, q = _algebra(a), _algebra(b)
    same = a.nrows() == b.nrows() and a.ncols() == b.ncols()
    if o == "*" and not (p and q):
        if R is not S:
            raise MagmaError("Arguments %shave incompatible coefficient rings" % ("" if p or q else "1 and 2 "), "'*'", True, pos)
        if a.ncols() != b.nrows():
            raise MagmaError("Arguments have incompatible degrees", "'*'", True, pos)
        return _matrix_of(R, _times(R, _values(R, a), _values(R, b), b.ncols()), b.ncols(), True)
    if p and q:
        F = _cover(R, S)
        if F is not None and a.ncols() != b.ncols():
            raise MagmaError("Arguments have incompatible degrees", "'%s'" % op, True, pos)
    elif not p and not q:
        if o == "/":
            raise MagmaError(_BAD, "'%s'" % op, True, pos) if mutate else _meeting(_BAD, op, a, b, pos)
        if R is not S:
            raise _meeting(_BAD, op, a, b, pos)
        if not same:
            raise _meeting(_NC, op, a, b, pos)
        F = R
    else:
        # (a square matrix of a module goes into the algebra, but no := does that)
        if mutate and (o != "/" or p):
            raise MagmaError(_BAD, "'%s'" % op, True, pos)
        F = _cover(R, S) if same else None
        op, mutate = o, False
    u = v = None
    if F is not None:
        u, v = _values(F, a), _values(F, b)
    if u is None or v is None:
        raise _meeting(_BAD if p != q and (o != "/" or p) else _NC, op, a, b, pos)
    n = b.ncols()
    if o == "/":
        if not mutate:
            raise _no_division(F, op, pos)
        v = _inverse_rows(F, v)
        if v is None:
            raise MagmaError("Argument 1 is not invertible", "'%s'" % op, True, pos)
    if o == "/":
        # (a /:= b makes b^-1 * a, in that order)
        return _matrix_of(F, _times(F, v, u, n), n)
    if o == "*":
        return _matrix_of(F, _times(F, u, v, n), n)
    rows = [[x + y if o == "+" else x - y for x, y in zip(r, s)] for r, s in zip(u, v)]
    return _matrix_of(F, rows, n, not p and not q)


def matrix_equal(a, b, op, pos):
    """a eq b, one of them a matrix, and rational functions in one of the two."""
    A, B = (isinstance(x, (_smat.Matrix, _MFFMat)) for x in (a, b))
    fail = lambda words: MagmaError(words, "'%s'" % op, True, pos)
    if not (A and B):
        M, c = (a, b) if A else (b, a)
        R = matrix_ring(M)
        F = v = None
        if _algebra(M) and R is not None:
            F = _cover(R, c.F) if isinstance(c, _MFunRatElt) else R
            v = None if F is None or not (_num(c) or _is_ff(c) or _zq_poly(c) or isinstance(c, (_MFunRatElt, _MFFPoly))) or isinstance(c, bool) else meet_value(F, c)
        rows = None if v is None else _values(F, M)
        if rows is None:
            raise _meeting(_BAD, op, a, b, pos)
        return all(_same_value(x, v) if i == j else not x for i, r in enumerate(rows) for j, x in enumerate(r))
    R, S, p, q = matrix_ring(a), matrix_ring(b), _algebra(a), _algebra(b)
    if R is None or S is None:
        raise MagmaError("comparison of a matrix of rational functions with one over this ring is not supported yet", "'%s'" % op, True, pos)
    same = a.nrows() == b.nrows() and a.ncols() == b.ncols()
    if p != q:
        if not same:
            raise fail("Arguments have incompatible degrees")
        F, T = (S, R) if p else (R, S)
        if not isinstance(F, _MFunRat) or not _goes_into(T, F):
            raise fail("Arguments have incompatible coefficient rings")
    elif p:
        F = _cover(R, S)
        if F is None or not same:
            raise _meeting(_NC, op, a, b, pos)
    else:
        if R is not S:
            raise _meeting(_BAD, op, a, b, pos)
        if not same:
            raise _meeting(_NC, op, a, b, pos)
        F = R
    u, v = _values(F, a), _values(F, b)
    if u is None or v is None:
        raise _meeting(_NC, op, a, b, pos)
    return all(_same_value(x, y) for r, s in zip(u, v) for x, y in zip(r, s))


# ------------------------------------------------------------------ in collections

# Membership and Index: x is taken into the universe of the collection by value, place by place in a tuple or a
# sequence.  A rational function that is a polynomial or a constant of its ring counts as that.  What doesn't go in is
# absent if its parent and the universe lie in a common ring, else there is no common universe.

class _Absent(Exception):
    """x is not in the collection, though the two have a common universe."""


class _NoUniverse(Exception):
    pass


def _tells(x):
    """Whether x says which ring its elements are of, as a sequence or a set with nothing in it, at any depth, doesn't."""
    if not isinstance(x, (MSeq, MSet)):
        return True
    return _fixed_universe(x) is not None or any(y is not _UNDEF and _tells(y) for y in _items(x))


def _first_told(x):
    """The first element of the sequence or set x that says its ring, or else its first one; None if there is none."""
    first = None
    for y in _items(x):
        if y is not _UNDEF:
            if _tells(y):
                return y
            first = y if first is None else first
    return first


def _universe_of(x):
    """The universe of the collection x, ("struct", the ring) or ("elt", an element that says it), or None."""
    u = _m._universe(x, True)
    return ("elt", _first_told(x)) if u is not None and u[0] == "elt" and not _tells(u[1]) else u


def holds_functions(x):
    """Whether x is a rational function, or a tuple, sequence or set with one: by the first element of a sequence or
    a set that says its ring, for its elements are of one kind."""
    while isinstance(x, (MSeq, MSet)) and not isinstance(x, MTuple):
        if isinstance(getattr(x, "universe", None), _MFunRat):
            return True
        x = _first_told(x)
    if isinstance(x, MTuple):
        return any(holds_functions(y) for y in x)
    return isinstance(x, _MFunRatElt)


def _plain(x):
    """The rational function x as the polynomial or the constant of its ring that it is, else itself."""
    if len(x.v._den._c) > 1:
        return x
    if x.F._char:
        return x.v._num._c[0] if len(x.v._num._c) == 1 else x.F._ground.K(0) if not x.v._num._c else x.F._poly_out(x.v._num)
    p = whole(x)
    return x if p is None else p


def _scalar_ring(x):
    return _ZZ if type(x) is int else _QQ if isinstance(x, _Fraction) else _m.Parent(x)


def _kind(R):
    """(shape, ground): the shape 0 for a ring of constants, 1 for polynomials, 2 for rational functions; None for other rings."""
    if R is _ZZ or R is _QQ or isinstance(R, _MFinField):
        return 0, R
    if isinstance(R, _MFFPolyRing):
        return 1, R.F
    if isinstance(R, _sp.PolynomialRing_) and R._base in (_sp.ZZ, _sp.QQ):
        return 1, _ZZ if R._base is _sp.ZZ else _QQ
    return (2, R._ground) if isinstance(R, _MFunRat) else None


def _lies_in(j, k):
    """Whether the ring of kind j goes into the one of kind k without being asked."""
    (s, G), (t, H) = j, k
    if G is H:
        return s <= t
    if G is _ZZ:
        return s == 0 or s == t
    return G is _QQ and s == 0 and t == 2 and H is _ZZ


def _put(R, x):
    """x in the ring R by value; _Absent or _NoUniverse where it doesn't go in."""
    k = _kind(R)
    if _is_sequence(x):
        try:
            return _by_bang(R, x)
        except (TypeError, ValueError, ZeroDivisionError, MagmaError) as e:
            _propagate(e)
        if k is not None and k[0] == 1:
            # (what a ring of polynomials doesn't take goes through its ring of coefficients)
            try:
                return _put_polynomial(R, k, _by_bang(k[1], x))
            except (TypeError, ValueError, ZeroDivisionError, MagmaError) as e:
                _propagate(e)
        raise _NoUniverse
    if isinstance(x, _MFunRatElt):
        # (a constant counts as such everywhere, a polynomial in its own ring only, and in another field of functions
        # it is taken over as a quotient: t/2 is u/2 there)
        y = _plain(x)
        if _num(y) or _is_ff(y) or k is None or k[0] != 2 and _scalar_ring(y) is R:
            x = y
    j = None if isinstance(x, (bool, str)) or not (_num(x) or _is_ff(x) or _zq_poly(x) or isinstance(x, (_MFFPoly, _MFunRatElt))) else _kind(_scalar_ring(x))
    if j is None or k is None:
        if isinstance(x, (bool, str, MSeq, MSet, MRange, MTuple)):
            raise _NoUniverse
        raise MagmaError("membership of this value among rational functions is not supported yet", "'in'", True)
    if k[0] == 2:
        try:
            return _MFunRatElt(R, coerce_value(R, x))
        except (TypeError, ValueError, ZeroDivisionError, MagmaError):
            pass
    elif j[0] < 2:
        y = _put_polynomial(R, k, x)
        if y is not None:
            return y
    if _lies_in(j, k) or _lies_in(k, j):
        raise _Absent
    raise _NoUniverse


def _propagate(e):
    """Raise e again if it is a refusal, or a want of memory, and no answer about the value."""
    if hasattr(e, "need_bytes") or isinstance(e, _m._Refusal) or "not supported yet" in str(e):
        raise e


def _by_bang(R, x):
    """R!x, as an element of a collection over R is looked up: any sequence in place of an element, and any x in an
    indexed set."""
    if _is_sequence(x):
        _admit_sequence(x)
    k = _kind(R)
    if k is None:
        if _is_sequence(x) and isinstance(R, (_m._MResRing, _m.RealField_)):
            raise TypeError("no element of the ring")
        raise MagmaError("looking up this value among these elements is not supported yet", "'in'", True)
    if k[0] == 2:
        return _MFunRatElt(R, coerce_value(R, x))
    try:
        return _m._coerce(R, x)
    except (TypeError, ValueError, ZeroDivisionError, MagmaError) as e:
        _propagate(e)
        if k[0] == 0 and not isinstance(R, _MFinField) and _is_sequence(x):
            # (entries that are sequences themselves, [[1], [2]])
            try:
                c = _Fraction(_constant_entry(_Rationals if R is _QQ else _Whole, x, None))
                return int(c) if R is _ZZ else _m._qelt(c)
            except (TypeError, ZeroDivisionError):
                pass
        raise e


def _bang_words(R, x, e):
    """What Index says in an indexed set over R where R!x fails with e: the first line of the words of !."""
    if isinstance(e, ZeroDivisionError):
        return "Division by zero"
    k = _kind(R)
    if k[0] == 1 and _is_sequence(x):
        # (Magma names the last entry that isn't a coefficient)
        for i in range(len(x), 0, -1):
            try:
                _m._coerce(k[1], x[i - 1])
            except (TypeError, ValueError, ZeroDivisionError, MagmaError):
                return "Cannot coerce sequence element %d into the coefficient ring" % i
    words = str(e).split("\n")[0] if isinstance(e, MagmaError) else ""
    return words if k[0] == 2 and words or k[1] is _QQ and k[0] == 0 and _is_sequence(x) and words else "Illegal coercion"


def _put_polynomial(R, k, x):
    """A number or a polynomial x as an element of R, a ring of numbers or of polynomials, or None."""
    ground = k[1]
    cs = list(x.p._c) if isinstance(x, _MFFPoly) else list(x._c) if _zq_poly(x) else [x]
    out = []
    for c in cs:
        if _is_ff(c):
            if ground is _QQ:
                return None
            if ground is _ZZ:
                c = _ffsub.prime_value(c)
                if c is None:
                    return None
                c = int(c)
            else:
                c = _m._ff_into(ground, c) if _ffwrap(c.parent()).p == ground.p else None
                if c is None:
                    return None
        else:
            c = _Fraction(int(c.numerator), int(c.denominator))
            if isinstance(ground, _MFinField):
                if c.denominator % ground.p == 0:
                    return None
                c = ground.K(c.numerator) / ground.K(c.denominator)
            elif ground is _ZZ:
                if c.denominator != 1:
                    return None
                c = int(c)
        out.append(c)
    while out and not out[-1]:
        out.pop()
    if k[0] == 0:
        if len(out) > 1:
            return None
        c = out[0] if out else ground.K(0) if isinstance(ground, _MFinField) else 0
        return _m._qelt(c) if ground is _QQ else c
    return _MFFPoly(R, R.P(out)) if isinstance(R, _MFFPolyRing) else R(out)


def _items(s):
    return s.items if isinstance(s, MSet) else s


def _is_scalar(x):
    """Whether _put knows the ring of x: a number, a polynomial, a rational function or a finite field's element."""
    return _num(x) or _is_ff(x) or isinstance(x, _MFunRatElt) or (_zq_poly(x) or isinstance(x, _MFFPoly)) and _kind(_scalar_ring(x)) is not None


def _beside(y, x):
    """x looked up at the place of y, which is no number, polynomial, rational function or finite field's element, or x
    itself is none: x in y's structure, or as it is where the two compare."""
    if isinstance(x, _MFunRatElt):
        x = _plain(x)
        if not (_num(x) or _is_ff(x)):
            raise _Absent if isinstance(y, _smat.Matrix) else _NoUniverse
    if isinstance(x, (MTuple, MSet)) and (_is_scalar(y) or isinstance(y, MReal)):
        raise _NoUniverse  # (no ring of numbers or functions has tuples or sets in it)
    unknown = MagmaError("membership of this value among rational functions is not supported yet", "'in'", True)
    matrices = isinstance(x, _smat.Matrix), isinstance(y, _smat.Matrix)
    if _num(y) or isinstance(y, MReal):
        if _num(x) or isinstance(x, MReal):
            return x
        if matrices[0]:
            raise _Absent
        if _is_ff(x) or _zq_poly(x):
            raise _NoUniverse
        raise unknown
    if _is_scalar(y):
        raise unknown
    if all(matrices):
        if (x.nrows(), x.ncols()) != (y.nrows(), y.ncols()):
            raise _NoUniverse
        return x
    if _m._is_struct(x) or _m._is_struct(y):
        if type(x) is not type(y):
            raise _NoUniverse
        return x
    if matrices[1] and _num(x):
        try:
            return _m._more().number_places(x, y)
        except _m._more().Elsewhere:
            raise _Absent
    z = _m._elt_into(x, y)
    if z is _m._NOCOERCE:
        raise _NoUniverse
    if z is None:
        if type(x) is not type(y):
            raise unknown
        return x
    return z


def _into_structure(R, x):
    """x in the structure R, a component of a product that isn't one of _put's rings."""
    if isinstance(x, _MFunRatElt):
        x = _plain(x)
        if not (_num(x) or _is_ff(x)):
            raise _NoUniverse
    z = _m._NOCOERCE if isinstance(x, (bool, str)) else _m._coerce_struct(x, R)
    if z is _m._NOCOERCE:
        raise _NoUniverse
    if z is None:
        raise MagmaError("membership of this value among rational functions is not supported yet", "'in'", True)
    return z


def _place(u, x):
    """x as an element of the universe u, ("struct", a ring or a product) or ("elt", one of its elements)."""
    what, y = u
    if what == "struct":
        if isinstance(y, _m._MPairUniverse):
            if not isinstance(x, MTuple) or len(x) != len(y.rings):
                raise _NoUniverse
            return MTuple([_place(("struct", R), c) for R, c in zip(y.rings, x)])
        return _put(y, x) if _kind(y) is not None else _into_structure(y, x)
    if isinstance(y, MTuple):
        if not isinstance(x, MTuple) or len(x) != len(y):
            raise _NoUniverse
        return MTuple([_place(("elt", z), c) for z, c in zip(y, x)])
    if isinstance(y, (MSeq, MRange, MSet)):
        if not isinstance(x, (MSeq, MRange)) if not isinstance(y, MSet) else not isinstance(x, MSet):
            raise _NoUniverse
        inner = _universe_of(y)
        if inner is None:
            return x
        if isinstance(x, MSet):
            return _m._more().mapped_set(x, lambda c: _place(inner, c))
        return MSeq([c if c is _UNDEF else _place(inner, c) for c in x])
    if isinstance(y, (bool, str)) or isinstance(x, (bool, str)):
        if type(x) is not type(y):
            raise _NoUniverse
        return x
    return _put(_scalar_ring(y), x) if _is_scalar(y) and (_is_scalar(x) or _is_sequence(x)) else _beside(y, x)


def _with_real(x):
    """Whether x is, or a tuple or collection x holds, a real number or a rational: these may be equal, and a set keeps
    them under two keys."""
    if isinstance(x, (MTuple, MSeq, MSet)):
        return any(_with_real(y) for y in _items(x))
    return isinstance(x, (MReal, _Fraction))


def member(x, s, op, pos):
    """x in s, for a sequence, range or set s, and rational functions in x or in s."""
    u = _universe_of(s)
    if u is None:
        return False
    try:
        y = _place(u, x)
    except _Absent:
        return False
    except _NoUniverse:
        raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
    except MagmaError as e:
        if e.where == "'in'":
            e.where, e.pos = "'%s'" % op, pos
        raise
    if isinstance(s, MRange):
        return _m._in_range(y, s)
    if isinstance(s, MSet) and (y in s or not _with_real(y)):
        return y in s
    return any(z is not _UNDEF and _m._cmpeq(y, z) for z in _items(s))


def index(name, s, x):
    """Index(s, x) and Position(s, x), where rational functions are in x or in s."""
    cannot = MagmaError("Cannot coerce element into the universe", "'%s'" % name, True, _m._located(name))
    u = _universe_of(s)
    if u is None:
        return 0
    R = None
    if isinstance(s, MSet):
        R = u[1] if u[0] == "struct" else None if isinstance(u[1], (MTuple, MSeq, MRange, MSet, bool, str)) else _scalar_ring(u[1])
    if _kind(R) is not None:
        # (an indexed set takes x by !, and says why it can't)
        try:
            y = _by_bang(R, x)
        except (TypeError, ValueError, ZeroDivisionError, MagmaError) as e:
            _propagate(e)
            words = _bang_words(R, x, e)
            raise MagmaError(words, "'%s'" % name, words.startswith("Cannot"), _m._located(name))
    else:
        try:
            y = _place(u, x)
        except (_Absent, _NoUniverse):
            raise cannot
    if isinstance(s, MRange):
        return (y - s.a) // s.c + 1 if _m._in_range(y, s) else 0
    for k, z in enumerate(s if isinstance(s, MSeq) else _m._iter(s)):
        if z is not _UNDEF and _m._cmpeq(y, z):
            return k + 1
    return 0


def together(items):
    """The elements of a sequence with rational functions and polynomials over a finite field, in one function field."""
    F = None
    for x in items:
        if isinstance(x, _MFunRatElt):
            F = x.F if F is None or F._ground is _ZZ else F
    out = []
    for x in items:
        if x is not _UNDEF:
            v = None if isinstance(x, (bool, str)) or not (_num(x) or _is_ff(x) or _zq_poly(x) or isinstance(x, (_MFunRatElt, _MFFPoly))) else meet_value(F, x)
            if v is None:
                raise MagmaError("No valid universe containing all elements", "[ ... ]", True)
            x = _MFunRatElt(F, v)
        out.append(x)
    return out
