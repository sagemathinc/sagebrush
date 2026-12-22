"""More of the number field elements (_sage_nf): arithmetic between cyclotomic
fields, and the functions of an element that few programs use; loaded the first
time one is needed.
"""

from fractions import Fraction as _F
import functools as _ft
import math as _math
from _sage_nf import (CyclotomicField, NumberFieldElement, _cyc_data, _cyc_order, _cyclotomic,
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


def _ring_pair(a, b):
    """a and b, one an element of a number field K and the other a polynomial, series or fraction
    over ZZ or QQ, in Sage's common ring over K; else None. A rational value stays in QQ, where the
    same element prints the same (but with K[t] for one polynomial over K of degree > 1)."""
    v, f = (a, b) if isinstance(a, NumberFieldElement) else (b, a)
    m = type(f).__module__
    sa, K = _sa(), v._K
    B = f.parent().base_ring()
    if B is not sa.ZZ and B is not sa.QQ:
        return None
    if not any(v._c[1:]) and (K._n == 1 or m != "_sage_poly"):
        v = sa.Rational(v._c[0])
    elif m == "_sage_frac":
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


def _round(self):
    q = _F(self._real("floor"))
    r = _sa().Integer((2 * abs(q) + 1) // 2)
    return -r if q < 0 else r


def _abs(self):
    q = None if any(self._c[1:]) else abs(self._c[0])
    if q is not None and getattr(self._K, "_emb", None) and self._K._f[0] < 0:
        return _q(q)
    return _sa().RR(_q(q)) if q is not None else abs(self.n())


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


def _rpow(self, b):
    return NotImplemented if any(self._c[1:]) else b ** _sa().Rational(self._c[0])


def _int(self):
    if any(self._c[1:]):
        raise TypeError("cannot convert nonconstant polynomial")
    return int(self._c[0])


def _float(self):
    if any(self._c[1:]):
        raise TypeError("unable to coerce to a real number")
    return float(self._c[0])


def _pow(self, e):
    if getattr(e, "_is_nf_element", False):
        e = e._rational_()
    if not any(self._c[1:]) and not (isinstance(e, (int, float, _F)) and e == int(e)):
        return _q(self._c[0]) ** e  # (a rational's symbolic power)
    return self ** _exact_int(e, "an exponent")
