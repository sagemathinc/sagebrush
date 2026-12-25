"""
The range of a symbolic sum: which points v = a, a+1, ... up to b are meant,
and the sums that need no closed form.

rewritten from public sources: Sage's manual (Symbolic Calculus: symbolic_sum,
Expression.sum; Miscellaneous: sum) and printed answers of Sage 10.10; NIST
Digital Library of Mathematical Functions, Introduction (empty sums are zero)
and section 1.9(v) (infinite and doubly infinite series).

The numbers in brackets are the rules of the package's specification
(written from the same sources).
"""
import operator as _op

import sage_all as _sa
from _sage_expr import _expr
from sage_all import QQ, RDF, ZZ, RealField, RealIntervalField

SR = _expr
oo = _sa.oo
parent = _sa.parent
MAX_POINTS = 10000            # [106]
CLOSED_POINTS = 1000          # past them a sure closed form is quicker
MAX_BITS = 10**7              # one number [107]
MAX_ALL_BITS = 10**8          # all terms together [107]
PRECISIONS = (100, 400, 1600, 6400)

_ADD, _MUL, _POW = _op.add, _op.mul, _op.pow
_NOT_KNOWN = (TypeError, ValueError, ArithmeticError, NotImplementedError)


class _TooBig(Exception):
    pass


# ---------------------------------------------------------------- numbers

def _number(e):
    """The number inside a numeric expression, else None."""
    if not e.is_numeric():
        return None
    try:
        return e.pyobject()
    except TypeError:
        return None  # (a complex number of rational parts)


def _infinite(e):
    """1, -1 for +Infinity, -Infinity, 0 for anything else."""
    return {"+Infinity": 1, "-Infinity": -1}.get(str(e), 0) if not e._names() else 0


def _has(e, v):
    return str(v) in e._names()


def _no_number(e):
    """Is there an infinity, or a value which isn't a number, in e?"""
    if not e.operands():
        return str(e) in ("+Infinity", "-Infinity", "Infinity", "NaN", "undefined")
    op = e.operator()
    if op not in (_ADD, _MUL, _POW) and getattr(op, "name", None) and op.name() == "factorial":
        n = _rational(e.operands()[0])
        if n is not None and n < 0 and n.denominator() == 1:
            return True
    return any(_no_number(o) for o in e.operands())


def _apply(op, args):
    """op of the args, any number of them for a sum or product."""
    if op in (_ADD, _MUL):
        r = args[0]
        for a in args[1:]:
            r = op(r, a)
        return r
    return op(*args)


def _enclose(e, prec):
    """(lower, upper), RealField(prec) numbers around the real constant e."""
    i = _interval(e, RealIntervalField(prec))
    return i.lower(), i.upper()


def _interval(e, F):
    # The terms of a sum one by one: a sum that cancels has an enclosure
    # around 0 at once, and the field would refine it for very long.
    if e.operator() == _ADD:
        r = F(0)
        for t in e.operands():
            r = r + _interval(t, F)
        return r
    q = _rational(e)
    return F(e if q is None else q)


def _rational(e):
    """e as an exact rational number, or None."""
    p = _number(e)
    return QQ(p) if p is not None and parent(p) in (ZZ, QQ) else None


def _is_float(p):
    """Is the number p from _number a float, real or complex, of any precision?"""
    return p is not None and not isinstance(p, bool) and _expr(p)._s[:1] in "fdgmwh"


def _exact_real(x):
    """A binary float is a rational number [22]."""
    if isinstance(x, float) or parent(x) is RDF:
        x = RealField(53)(x)
    if x != x or x.is_infinity():
        raise ValueError("a float that is infinite or not a number can't be used in a sum")
    return SR(x.exact_rational())


def _exact(e):
    """(e with each float replaced by its exact value, was there a float)."""
    p = _number(e)
    if p is not None:
        if not _is_float(p):
            return e, False
        if e._s[:1] not in "gw":
            return _exact_real(p), True
        re, im = p.real(), p.imag()
        r = _exact_real(re)
        if im != 0:
            r += SR(-1).sqrt() * _exact_real(im)
        return r, True
    ops = e.operands()
    if not ops:
        return e, False
    new = [_exact(o) for o in ops]
    if not any(t for _, t in new):
        return e, False
    return _apply(e.operator(), [o for o, _ in new]), True


def _double(q):
    """The double nearest to a rational: one rounding, by MPFR [14]."""
    return RDF(RealField(53)(q))


def _round_real(e):
    """A real constant as a double, from enclosures; None if there are none."""
    q = _rational(e)
    if q is not None:
        return _double(q)
    R = RealField(53)
    for prec in PRECISIONS:
        try:
            i = _enclose(e, prec)
        except _NOT_KNOWN:
            return None
        lo, hi = R(i[0]), R(i[1])
        if lo == hi:
            return RDF(lo)
    return None


def _to_float(e):
    """
    The exact result e with floats: a real constant is rounded once; else each
    rational coefficient of the sum is rounded once and the rest stays exact.
    """
    if not e.variables():
        d = _round_real(e)
        if d is not None:
            return SR(d)
    parts = []
    for t in (e.operands() if e.operator() == _ADD else [e]):
        c, rest = QQ(1), SR(1)
        for o in (t.operands() if t.operator() == _MUL else [t]):
            q = _rational(o)
            if q is None:
                rest *= o
            else:
                c *= q
        parts.append(SR(_double(c)) * rest)
    return _add(parts, SR(0))


# ------------------------------------------------------- length of the range

def _is_nonreal(d):
    """True if an enclosure proves that the constant d is not real [21]."""
    try:
        im = d.imag()
        if im.is_trivial_zero():
            return False
        lo, hi = _enclose(im, PRECISIONS[0])
    except _NOT_KNOWN:
        return False
    return lo > 0 or hi < 0


def _holds(relation):
    """True if the relation can be shown, with the assumptions [38]."""
    try:
        return bool(relation)
    except _NOT_KNOWN + (RuntimeError,):
        return False


def _is_zero(c):
    """
    A proof that the constant c is 0, by rewriting or by algebraic numbers
    [20]. bool of a relation isn't used here: whether it is a proof for
    constants isn't documented in our sources.
    """
    try:
        if c.simplify_full().is_trivial_zero():
            return True
    except _NOT_KNOWN + (RuntimeError,):
        pass
    try:
        from sage_all import AA
        return bool(AA(c) == 0)
    except _NOT_KNOWN:
        return False


def _sign_by_factors(e):
    """The sign of a constant product, factor by factor; 0 if not known."""
    e = e.expand()
    s = 1
    for o in (e.operands() if e.operator() == _MUL else [e]):
        try:
            i = _enclose(o, PRECISIONS[0])
        except _NOT_KNOWN:
            return 0
        s *= 1 if i[0] > 0 else -1 if i[1] < 0 else 0
    return s


def _floor(d):
    """
    floor of the constant d [15, 20]; None if d has no numeric value.
    Never a guess: an undecided d is an error.
    """
    q = _rational(d)
    if q is not None:
        return q.floor()
    if _is_nonreal(d):
        raise ValueError("the distance between the ends of the sum must be real")
    near = None
    for prec in PRECISIONS:
        try:
            i = _enclose(d, prec)
        except _NOT_KNOWN:
            if near is None:
                return None
            break
        lo, hi = i[0].floor(), i[1].floor()
        if lo == hi:
            return lo
        if hi - lo == 1:
            if near is None and (d - hi).expand().is_trivial_zero():
                return hi
            near = hi
    # d is an integer, or extremely near to one: only a proof counts
    if near is not None:
        s = _sign_by_factors(d - near)
        if s:
            return near if s > 0 else near - 1
        if _is_zero(d - near):
            return near
    raise ValueError("can't decide whether the end of the sum is one of its points")


def _distance(a, b):
    """b - a, simplified if that makes it a constant [36]."""
    d = b - a
    if d.variables():
        s = d.expand()
        if s.variables():
            try:
                s = s.simplify_rational()
            except _NOT_KNOWN + (RuntimeError,):
                return d
        if not s.variables():
            return s
    return d


# ------------------------------------------------------------ adding up

def _bits(q):
    return q.numerator().nbits() + q.denominator().nbits()


def _guard(op, args):
    """Refuse a step that would make a huge number, before doing it [107]."""
    q = [_rational(o) for o in args]
    if any(x is None for x in q):
        return
    if op == _POW:
        size = 0 if q[0] in (0, 1, -1) else _bits(q[0]) * abs(q[1])
    else:
        name = op.name() if hasattr(op, 'name') else ''
        m = abs(q[0])
        if name in ('factorial', 'gamma'):
            size = m * _bits(q[0])
        elif name == 'binomial' and len(q) == 2:
            size = min(abs(q[1]), abs(q[0] - q[1])) * _bits(q[0])
        elif name in ('rising_factorial', 'falling_factorial') and len(q) == 2:
            size = abs(q[1]) * (_bits(q[0]) + _bits(q[1]))
        elif name in ('fibonacci', 'harmonic_number', 'bernoulli'):
            size = 3 * m
        else:
            size = 0
    if size > MAX_BITS:
        raise _TooBig


def _may_grow(e):
    """Can putting a number into e make a number much longer than its parts?"""
    op = e.operator()
    if op is None:
        return False
    ops = e.operands()
    if op == _POW:
        q = _rational(ops[1])
        if q is None or abs(q) > 100:
            return True
    elif op != _ADD and op != _MUL:
        return True
    return any(_may_grow(o) for o in ops)


def _divides(e, v):
    """Is there a power in e, with v below, whose exponent isn't a number >= 0?"""
    ops = e.operands()
    if e.operator() == _POW and _has(ops[0], v):
        q = _rational(ops[1])
        if q is None or q < 0:
            return True
    return any(_divides(o, v) for o in ops)


def _is_bounded(t):
    """False if a power of negative exponent in the constant t has a base that
    may be 0: no enclosure separates it from 0 [18]."""
    if t.operator() == _POW:
        b, n = t.operands()
        q = _rational(n)
        if (q is None or q < 0) and _rational(b) is None and not _is_nonreal(b):
            for prec in PRECISIONS[:3]:
                try:
                    lo, hi = _enclose(b, prec)
                except _NOT_KNOWN:
                    break
                if lo > 0 or hi < 0:
                    break
            else:
                return False
    return all(_is_bounded(o) for o in t.operands())


def _put(e, v, x):
    """e at v = x, step by step, each step guarded."""
    if not _has(e, v):
        return e
    ops = e.operands()
    if not ops:
        return x
    op = e.operator()
    args = [_put(o, v, x) for o in ops]
    _guard(op, args)
    return SR(_apply(op, args))


def _has_value(e):
    p = _number(e)
    if p is not None and _is_float(p):
        return bool(p == p)
    return not _no_number(e)


def _no_value(v, x):
    return ValueError("the summand has no value at %s = %s, which lies in the range"
                      % (v, x))


def _add(terms, zero):
    """Add up by halving, so that long numbers meet late [106]."""
    if not terms:
        return zero
    while len(terms) > 1:
        half = [terms[i] + terms[i + 1] for i in range(0, len(terms) - 1, 2)]
        if len(terms) % 2:
            half.append(terms[-1])
        terms = half
    return terms[0]


def _add_up(f, v, a, count):
    """f(a) + f(a+1) + ... (count terms), exact f and a [15, 17, 18]."""
    grows, singular = _may_grow(f), _divides(f, v)
    rationals, others, bits = [], [], 0
    for j in range(count):
        x = a + j
        try:
            t = _put(f, v, x) if grows else f.subs({v: x})
        except (ArithmeticError, ValueError, RuntimeError):
            raise _no_value(v, x) from None
        q = _rational(t)
        if q is None:
            if not _has_value(t):
                raise _no_value(v, x)
            if singular and not t.variables() and not _is_bounded(t):
                raise ValueError("can't decide whether the summand has a value at %s = %s"
                                 % (v, x))
            others.append(t)
        else:
            rationals.append(q)
            bits += _bits(q)
            if bits > MAX_ALL_BITS:
                raise _TooBig
    return SR(_add(rationals, QQ(0))) + _add(others, SR(0))


# ------------------------------------------------------------- the ends

def _check_end(e):
    """-1, 0, 1 for -Infinity, finite, +Infinity; other infinities: error."""
    if _infinite(e):
        return _infinite(e)
    p = _number(e)
    if p is not None and _is_float(p):
        _exact(e)                         # refuses float infinity and NaN
    elif _no_number(e):
        raise ValueError("%s can't be an end of a sum" % e)
    return 0


def _sign(c):
    """The sign of c if it can be shown, else None."""
    q = _rational(c)
    if q is not None:
        return (q > 0) - (q < 0)
    if not c.variables():
        for prec in PRECISIONS[:2]:
            try:
                i = _enclose(c, prec)
            except _NOT_KNOWN:
                break
            if i[0] > 0:
                return 1
            if i[1] < 0:
                return -1
    if _holds(c > 0):
        return 1
    if _holds(c < 0):
        return -1
    if _holds(c == 0):
        return 0
    return None


def _endless_constant(f):
    """A summand without v at infinitely many points [84]."""
    c = _exact(f)[0]
    if not c.variables() and _is_nonreal(c):
        raise ValueError("Sum is divergent.")
    s = _sign(c)
    if s is None:
        raise ValueError("the sign of %s must be known for a sum without end; "
                         "use assume()" % f)
    return SR(0) if s == 0 else SR(oo) if s > 0 else SR(-oo)


def _long_expand(e):
    """Would expanding e give very many terms?"""
    if e.operator() == _POW:
        base, n = e.operands()
        n = _rational(n)
        if n is not None and n > 20 and base.operator() == _ADD:
            return True
    return any(_long_expand(o) for o in e.operands())


# ------------------------------------------------------------- interface

def sum_range(f, v, a, b, closes=None):
    """
    ("value", r) if the sum of f over v = a, a+1, ..., up to b is known, else
    ("closed", f, a, b): look for a closed form of this sum.  closes(f)
    tells that there surely is one: it is preferred to adding many terms, or
    terms with variables in them, 3*n^2 + 6*n + 5 to n^2 + (n + 1)^2 + (n + 2)^2.
    """
    f, v, a, b = SR(f), SR(v), SR(a), SR(b)
    ia, ib = _check_end(a), _check_end(b)
    if ia and ia == ib:
        raise ValueError("a sum can't run from %s to %s" % (a, b))
    if ia > 0 or ib < 0:                                        # [81]
        return ("value", SR(0))
    if f.is_trivial_zero():                                     # [82]
        return ("value", SR(0))
    free = not _has(f, v)
    if free and not _has_value(f):
        raise ValueError("the summand %s has no value" % f)

    if ia or ib:
        for e, inf in ((a, ia), (b, ib)):                       # [21]
            if not inf and not e.variables() and _is_nonreal(_exact(e)[0]):
                raise ValueError("the distance between the ends of the sum must be real")
        if free:
            return ("value", _endless_constant(f))
        if ia and not ib:                                       # [79]
            return ("closed", f.subs({v: -v}), -b, SR(oo))
        return ("closed", f, a, b)

    fx, f_float = _exact(f)
    ax, a_float = _exact(a)
    bx = _exact(b)[0]
    d = _distance(ax, bx)
    n = None if d.variables() else _floor(d)

    if n is None:                                               # symbolic length
        if _holds(bx < ax):                                     # [16, 38]
            return ("value", SR(0))
        if not free:
            return ("closed", f, a, b)
        r = fx * (d + 1) if f_float else f * (b - a + 1)        # [63]
        if not _long_expand(r):
            r = r.expand()
        return ("value", _to_float(r) if f_float else r)

    count = n + 1
    if count <= 0:                                              # [16]
        return ("value", SR(0))
    if free:                                                    # [63]
        r = fx * count
        return ("value", _to_float(r) if f_float else r)
    if (count > CLOSED_POINTS or a.variables()) and not f_float and not a_float and closes and closes(f):
        return ("closed", f, a, a + n)
    if count <= MAX_POINTS:
        try:
            r = _add_up(fx, v, ax, count)
            return ("value", _to_float(r) if f_float or a_float else r)
        except _TooBig:
            pass
    # too long to add up: the last point is the end [106]
    if a_float and not (_exact(a + n)[0] - ax - n).is_trivial_zero():
        a = ax
    return ("closed", f, a, a + n)


def is_float(e):
    return _is_float(_number(e))


def double(e):
    """The closed form e of a sum with a float start: floats in it [14]."""
    return _to_float(e)


def finished(r):
    """A float result as a double; a float 0 is the integer 0, as Sage
    prints it for k over -2.0, ..., 2."""
    p = _number(r)
    if not _is_float(p) or r._s[:1] in "gw":
        return r
    return SR(RDF(p)) if p != 0 else SR(0)
