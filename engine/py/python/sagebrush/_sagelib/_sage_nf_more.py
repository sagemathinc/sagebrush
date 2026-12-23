"""More of the number field elements (_sage_nf): arithmetic between cyclotomic
fields, and the functions of an element that few programs use; loaded the first
time one is needed.
"""

from fractions import Fraction as _F
import functools as _ft
import math as _math
import operator as _op
from _sage_nf import (CyclotomicField, NumberFieldElement, _cyc_data, _cyc_order, _cyclotomic, _refuse_inexact,
                      _exact_int, _inexact_number, _q, _reduce, _sa)


# ---- cyclotomic fields together, by the standard embeddings zeta_m = zeta_n^(n/m), m | n
# (Washington, Introduction to Cyclotomic Fields, chapter 2: Q(zeta_m) is in Q(zeta_n) exactly
# when m | lcm(2, n), and Q(zeta_m) Q(zeta_n) = Q(zeta_lcm(m, n)))

_cyc_poly = _ft.lru_cache(maxsize=64)(_cyclotomic)


def _cyc_contains(n, m):
    """Whether Q(zeta_n) contains Q(zeta_m)."""
    return (n if n % 2 == 0 else 2 * n) % m == 0


def _cyc_meet(m, n):
    """The order of the field where values of orders m and n, in this operand order, meet, as in
    Sage: the containing field, the left one if they are equal, else the compositum."""
    if _cyc_contains(m, n):
        return m
    if _cyc_contains(n, m):
        return n
    from math import lcm
    return lcm(m, n)


def _cyc_descend(n, c):
    """(m, coordinates) of the element c of Q(zeta_n) in the least cyclotomic field that contains
    it (m is not 2 mod 4), so equal elements of different fields give equal pairs."""
    c = list(c) + [_F(0)] * (len(_cyc_poly(n)) - 1 - len(c))
    if not any(c[1:]):
        return 1, c[:1]
    k, p = n, 2
    while k > 1:
        if k % p:
            p += 1 if p * p <= k else k - p
            continue
        while k % p == 0:
            k //= p
        # Phi_n(x) = Phi_(n/p)(x^p) if p^2 | n
        while n % (p * p) == 0 and not any(x for j, x in enumerate(c) if j % p):
            c, n = c[::p], n // p
        if n % p or n % (p * p) == 0:
            continue
        # n = p M, p prime to M: zeta_n = zeta_p^a zeta_M^b. Over Q(zeta_M) the powers
        # zeta_p^0, ..., zeta_p^(p-2) are a basis, and all p powers sum to 0.
        M = n // p
        a, b = pow(M, -1, p), pow(p, -1, M) if M > 1 else 0
        rows = [[_F(0)] * M for _ in range(p)]
        for j, x in enumerate(c):
            if x:
                rows[a * j % p][b * j % M] += x
        last = rows.pop()
        f = _cyc_poly(M)
        for i in range(p - 2, -1, -1):
            r = _reduce([x - y for x, y in zip(rows[i], last)], f)
            if i and any(r):
                break
        else:
            c, n = r, M
    return n, c


def _cyc_equal(a, b):
    d, e = _cyc_data(a), _cyc_data(b)
    return bool(d and e) and _cyc_descend(*d) == _cyc_descend(*e)


def _cyc_convert(m, c, n):
    """The coordinates in Q(zeta_n) of the element c of Q(zeta_m), or None if it is not there."""
    if n % m:
        m, c = _cyc_descend(m, c)
        if n % m:
            return None
    out = [_F(0)] * n
    for j, x in enumerate(c):
        out[j * (n // m)] = x
    return _reduce(out, _cyc_poly(n))


def _cyc_hash(n, c):
    m, c = _cyc_descend(n, c)
    return hash(c[0]) if m == 1 else hash((m, tuple(c)))


def _outside(self, a, b, op):
    """a op b, one of them self, an element of a number field, and the other not of that field, in
    Sage's common ring of the two; None when the other is to be coerced into the field."""
    r = _refuse_inexact(self, b, op) if a is self else _refuse_inexact(self, a, op, True)
    if r is not None:
        return r
    d = _cyc_data(a)
    e = d and _cyc_data(b)
    p = _cyc_pair(a, b, d, e, op == "/") if e else _ring_pair(a, b)
    if p:
        return _OPS["*" if e and op == "/" else op](*p)


def _cyc_pair(a, b, d, e, invert):
    """a and b (or 1/b) in the field where they meet (_cyc_meet), d and e their _cyc_data. The field keeps an operand's generator name when it is that operand's."""
    Ka, Kb = getattr(a, "_K", None), getattr(b, "_K", None)
    n = _cyc_meet(d[0], e[0])
    if n not in (d[0], e[0]):
        from _sage_ff import _check_residue_list
        _check_residue_list(n, n + 1, "The compositum of two cyclotomic fields")
    if invert:
        e = _cyc_data(~b)
    K = Ka if Ka is not None and n == d[0] else Kb if Kb is not None and n == e[0] and n != d[0] else CyclotomicField(n)
    return tuple(NumberFieldElement(K, _cyc_convert(*t, n)) for t in (d, e))


_OPS = {"+": _op.add, "-": _op.sub, "*": _op.mul, "/": _op.truediv}
_RING_ELEMENTS = {"_sage_poly": "Polynomial", "_sage_mpoly": "MPolynomial", "_sage_series": "Series", "_sage_frac": "FractionFieldElement"}


def _ring_pair(a, b):
    """a and b, one an element of a number field K and the other a polynomial, series or fraction
    over ZZ or QQ, in Sage's common ring over K; else None.

    EXAMPLES::

        sage: R.<x> = QQ[]
        sage: K.<a> = QuadraticField(2)
        sage: x + a, a - x, (x - a) * (x + a), x^2 - a*x + 1
        (x + a, -x + a, x^2 - 2, x^2 - a*x + 1)
        sage: (R(3) + a).parent() is K['x'], x / a, a / x
        (True, 1/2*a*x, a/x)
    """
    v, f = (a, b) if isinstance(a, NumberFieldElement) else (b, a)
    m = type(f).__module__
    if type(f).__name__ != _RING_ELEMENTS.get(m):
        return None
    sa, K = _sa(), v._K
    B = f.parent().base_ring()
    if B is not sa.ZZ and B is not sa.QQ:
        return None
    if m == "_sage_frac":
        f = f.numerator().change_ring(K) / f.denominator().change_ring(K)
    else:
        f = f._over(K) if m == "_sage_series" else f.change_ring(K)
    return (v, f) if isinstance(a, NumberFieldElement) else (f, v)


def _from_cyclotomic(K, x):
    """x, in another cyclotomic field, under the standard embeddings
    zeta_m = zeta_n^(n/m)."""
    m, c = _cyc_data(x)
    n = K._cyclotomic_order
    c = _cyc_convert(m, c, n)
    if c is None:
        if m % n == 0:
            raise ValueError("Element %s has no image in the codomain" % (x,))
        raise TypeError("cannot coerce %s into %s" % (x, K))
    return K._element_class(K, c)


def _real(self, what):
    if not any(self._c[1:]):
        return _q(self._c[0])
    K = self._K
    n = _cyc_order(K)
    if (n and K._n == 2) or (getattr(K, "_emb", None) and K._f[0] > 0):
        raise ValueError("a complex number has no sign!" if what == "sign" else
                         "floor is not defined for complex quadratic number field elements")
    if n or not getattr(K, "_emb", None):
        raise TypeError("%s defined since no real embedding is specified" % (what + (" not well" if what == "sign" else " not uniquely")))
    raise NotImplementedError("%s of an irrational element of %r is not available in sagebrush yet" % (what, K))


def _quadratic(K):
    """(s, d) if the generator of K is embedded as s sqrt(d), s = 1 or -1 and d an integer; else None."""
    emb = getattr(K, "_emb", None)
    return (-1 if str(emb).lstrip().startswith("-") else 1, -K._f[0]) if emb and K._n == 2 and not K._f[1] else None


# The operators of NumberFieldElement that _sage_nf takes from here (_late), by name.
def _complex_(self):
    return complex(self.n())


def _round_(self, n=0):
    return self.round()


def _abs_(self):
    if self._K._n == 2 and self._K._f[1] ** 2 < 4 * self._K._f[0]:
        return _sa().sqrt(self.norm())  # (exact, in an imaginary quadratic field)
    return self.abs()


def _rlshift_(self, b):
    return b << int(self._integer_())


def _rrshift_(self, b):
    return b >> int(self._integer_())


def _lt_(self, other):
    return _order(self, other, _op.lt)


def _le_(self, other):
    return _order(self, other, _op.le)


def _gt_(self, other):
    return _order(self, other, _op.gt)


def _ge_(self, other):
    return _order(self, other, _op.ge)


def _floordiv_(self, other):
    return _euclid(self, other, 0)


def _rfloordiv_(self, other):
    return _euclid(other, self, 0)


def _mod_(self, other):
    return _euclid(self, other, 1)


def _rmod_(self, other):
    return _euclid(other, self, 1)


def _divmod_(self, other):
    return _euclid(self, other)


def _rdivmod_(self, other):
    return _euclid(other, self)


def _euclid(a, b, part=None):
    """a // b, a % b or divmod(a, b) where one operand is in a number field: division with remainder
    of polynomials when the other is one, else exact, as Sage; no % of field elements, as Sage's."""
    if any(type(x).__name__ in ("Polynomial", "Polynomial_nf") for x in (a, b)):
        S = (a * 0 + b * 0).parent()
        r = S(a).quo_rem(S(b))
    elif part and isinstance(a, _F) and not isinstance(a, int):
        # (a rational modulo an integral value)
        return a % _sa()._nf_rational(b)
    elif part:
        return NotImplemented
    elif "Adic" in type(a).__name__:
        return a // _sa()._nf_rational(b)
    else:
        r = (a / b, _sa().Integer(0) if isinstance(a, int) else (a / b) * 0)
    return r if part is None else r[part]


def _floor(self, what="floor"):
    e = _quadratic(self._K)
    if not any(self._c[1:]) or not e or e[1] < 0:
        return _sa().Integer(_math.floor(self._real(what)))
    a, b = _F(self._c[0]), _F(self._c[1]) * e[0]
    q = _math.lcm(a.denominator, b.denominator)
    r = _math.isqrt(int((b * q) ** 2 * e[1]))  # (the root is irrational: never exact)
    return _sa().Integer((int(a * q) + (r if b > 0 else -r - 1)) // q)


def _round(self):
    if not any(self._c[1:]):
        return _sa().Integer(round(_F(self._c[0])))
    return _floor(self + _F(1, 2), "round" if _quadratic(self._K) else "floor")


def _is_real(x):
    """Whether x is rational or in an embedded real quadratic field."""
    e = _quadratic(x.parent())
    return bool(e and e[1] > 0) or not any(getattr(x, "_element", lambda: x)()._c[1:])


def _sign(self):
    if not any(self._c[1:]):
        return _sa().Integer((self._c[0] > 0) - (self._c[0] < 0))
    return _sa().Integer(1 if _floor(self, "sign") >= 0 else -1)


def _abs(self):
    e = _quadratic(self._K)
    if e and e[1] > 0:
        return self if _sign(self) >= 0 else -self
    return abs(self.n()) if any(self._c[1:]) else _sa().RR(_q(abs(self._c[0])))


def _part(self, name):
    """The real or imaginary part ("real", "imag"), as Sage: in the field for a real quadratic one, in
    QQ when it is rational, else in SR."""
    sa, K, n, e = _sa(), self._K, _cyc_order(self._K), _quadratic(self._K)
    if e and e[1] > 0:
        return self if name == "real" else sa.Rational(0)
    if not any(self._c[1:]):
        return sa.Rational(self._c[0]) if name == "real" else sa.Integer(0)
    if e:
        r = self._c[0] if name == "real" else _q(self._c[1] * e[0]) * sa.sqrt(e[1] * -1)
    elif n:
        f = sa.cos if name == "real" else sa.sin
        r = sum(_q(c) * f(2 * sa.pi * j / n) for j, c in enumerate(self._c) if c)
    else:
        raise NotImplementedError("the %s part of an element of %r is not available in sagebrush" % ("real" if name == "real" else "imaginary", K))
    try:
        return sa.QQ(r)
    except (TypeError, ValueError):
        return r


def _equation(self, other, ne=False):
    """self == other (or !=), other in SR: an equation, but a truth value with a number of QQ(I) or infinity."""
    r = _sa().SR(self) != other if ne else _sa().SR(self) == other
    return bool(r) if other._s.startswith("z") or other is _sa().infinity else r


def _binomial(x, k):
    """x choose k in x's field, k an int."""
    K = x._K
    if k < 0:
        return K(0)
    if not any(x._c[1:]):
        return K(_sa().binomial(_q(x._c[0]), k))
    r = K(1)
    for i in range(k):
        r = r * (x - i) * _F(1, i + 1)
    return r


def _complex_embedding(self, prec, i):
    if i or (any(self._c[1:]) and not _cyc_order(self._K)):
        raise NotImplementedError("only the first embedding of a rational or cyclotomic element is available in sagebrush")
    return _sa().ComplexField(prec)(self.n(prec))


def _conjugate(self):
    K, n = self._K, _cyc_order(self._K)
    if not any(self._c[1:]):
        return self
    if n:
        r = [_F(0)] * n
        for i, c in enumerate(self._c):
            r[-i % n] += c
        return type(self)(K, _reduce(r, K._f))
    if getattr(K, "_emb", None) and K._n == 2 and not K._f[1]:
        return self if K._f[0] < 0 else type(self)(K, [self._c[0], -self._c[1]])
    raise NotImplementedError("complex conjugation in %r is not available in sagebrush" % K)


def _is_square(self):
    q = self._c[0]
    if self.is_rational() and q >= 0 and all(_math.isqrt(t) ** 2 == t for t in (q.numerator, q.denominator)):
        return True
    if self._K._n == 1:
        return False
    return bool(self._K["x"]([-self, 0, 1]).roots())


def _multiplicative_order(self):
    n = _cyc_order(self._K)
    if self.is_rational():
        ms = (1, 2)
    elif n:
        ms = [m for m in range(1, 2 * n + 1) if 2 * n % m == 0]
    else:
        # Phi_m is a monic integer reciprocal polynomial, and phi(m)^2 >= m/2
        f = [_F(c) for c in self.minpoly().list()]
        if f != f[::-1] or any(c.denominator != 1 for c in f):
            ms = ()
        else:
            ms = [m for m in range(3, 2 * (len(f) - 1) ** 2 + 1) if len(_cyc_poly(m)) == len(f)]
    for m in ms:
        if (self ** m).is_one():
            return _sa().Integer(m)
    return _sa().infinity


def _denominator(self):
    return _sa().Integer(_math.lcm(*[_F(c).denominator for c in self._K._to_user(self._c)]))


def _order(self, other, op):
    sa = _sa()
    if type(other).__name__ == "Expression":
        return op(sa.SR(self), other) if self._K._embedded() else NotImplemented
    e = _quadratic(self._K)
    if e and e[1] > 0 and (isinstance(other, (int, _F)) or getattr(other, "_K", None) is self._K):
        return op(_sign(self - other), 0)
    if getattr(other, "_is_nf_element", False):
        try:
            other = _q(other._rational_())
        except TypeError:
            return NotImplemented
    elif not self._K._embedded() and _inexact_number(other):
        return NotImplemented
    return NotImplemented if any(self._c[1:]) else op(_q(self._c[0]), other)


def _numerical_approx(self, prec, digits):
    v = _sa().QQbar(self) if any(self._c[1:]) else _q(self._c[0])
    return _sa().numerical_approx(v, prec=prec, digits=digits)


def _rpow_(self, b, m=None):
    if m is not None:
        return pow(b, int(self._integer_()), m)
    return NotImplemented if any(self._c[1:]) else b ** _sa().Rational(self._c[0])


def _int_(self):
    if any(self._c[1:]):
        raise TypeError("cannot convert nonconstant polynomial")
    return int(self._c[0])


def _float_(self):
    if any(self._c[1:]):
        e = _quadratic(self._K)
        if e and e[1] > 0:
            return float(self.n())
        raise TypeError("unable to coerce to a real number")
    return float(self._c[0])


def _pow(self, e):
    if getattr(e, "_is_nf_element", False):
        e = e._rational_()
    if not any(self._c[1:]) and not (isinstance(e, (int, float, _F)) and e == int(e)):
        return _q(self._c[0]) ** e  # (a rational's symbolic power)
    return self ** _exact_int(e, "an exponent")
