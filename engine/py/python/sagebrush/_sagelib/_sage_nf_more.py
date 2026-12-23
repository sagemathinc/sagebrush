"""What an element of a number field does beyond +, -, *, / and printing in its own field, loaded on first use
(lib/_sage_nf.py's _more): as the number it is (float, order, rounding, gcd, the symbolic form), beside operands
of other rings (inexact numbers, SR, AA, QQbar, polynomials, other cyclotomic fields), and the maps between
cyclotomic fields.  Values, errors and printing are the same whenever this loads."""
import operator
from fractions import Fraction as _F

from _sage_nf import (NumberField_absolute, NumberFieldElement, CyclotomicField, _RationalValue, _cyclo_maps, _cyclo_order,
                      _cyclotomic, _inexact_number, _is_algebraic, _is_expression, _is_rational_polynomial, _nf_embedded,
                      _prime_divisors, _refuse_inexact, _sa)

_RATIONAL_KINDS = ("FractionFieldElement", "MFraction")
_OPERATORS = {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv, "==": operator.eq, "<": operator.lt,
              "<=": operator.le, ">": operator.gt, ">=": operator.ge}


def _with_inexact(a, b, op, rev=False):
    """a op b (b op a when rev) of an element a and an inexact number b, for a field with an embedding: a is its
    image in b's field, complex when a's field is, as Sage; other fields are refused (_refuse_inexact)."""
    if _nf_embedded(a._K) and not a._is_rational():
        from _sage_nf_embed import _meet
        pair = _meet(a, b)
        if pair is not None:
            return _OPERATORS[op](*(pair[::-1] if rev else pair))
    if not (_nf_embedded(a._K) and a._is_rational()):
        return _refuse_inexact(a, b, op, rev)
    q = _sa().QQ(a._c[0])
    if type(b) not in (float, complex) and not _nf_real(a._K):
        import _sage_ffmat
        b = _sage_ffmat._complexified(b.parent())(b)
    if op == "==" and type(b) not in (float, complex):
        # (in b's field, as Sage: RealField(100)(1/3) == K(1/3))
        return bool(b.parent()(q) == b)
    f = _OPERATORS[op]
    return f(b, q) if rev else f(q, b)


def _common_pair(a, b):
    """a and b in their common parent where that is not a's: a larger cyclotomic field (_cyclo_pushout), the field
    with an embedding that holds the other one, or K[x] for a in K and a polynomial b over ZZ or QQ, or b's for a
    rational a; else None."""
    if isinstance(b, NumberFieldElement) and _nf_embedded(a._K) and _nf_embedded(b._K) and not (_cyclo_order(a._K) and _cyclo_order(b._K)):
        from _sage_nf_embed import _meet
        return _meet(a, b)
    if type(a._K) is NumberField_absolute and _is_rational_polynomial(b):
        f = a._K[b.variable_name()](b.list())
        return f.parent()(a), f
    if type(a._K) is NumberField_absolute and type(b).__name__ in _RATIONAL_KINDS and a._is_rational() and b.parent().base_ring() in (_sa().ZZ, _sa().QQ):
        # (a rational function times 3 in K, over QQ as Sage; u^2 + K(-2) in QQ[u, v] is over K in Sage, where it
        # factors, so polynomials in several variables and series are refused)
        return _sa().QQ(a._c[0]), b
    return _cyclo_pushout(a, b)


def _mixed(a, b, op, rev=False):
    """a op b (b / a when rev) of an element a and an operand b that does not coerce into its field, in their
    common parent (_common_pair), else NotImplemented."""
    ab = _common_pair(a, b) if a or not rev else None
    if ab is None:
        return NotImplemented
    if rev:
        return ab[1] * ~a
    if op == "/":
        if b and isinstance(b, NumberFieldElement):
            # (the inverse in b's own field: in the common one, of degree 144 for Q(zeta_7) and Q(zeta_45), it
            # took minutes)
            return a * ~b
        return ab[0] / ab[1]
    return ab[0] + ab[1] if op == "+" else ab[0] - ab[1] if op == "-" else ab[0] * ab[1]


def _embedded_value_eq(x, other):
    """x == other for an inexact number, or an element of SR, AA or QQbar beside a field with an embedding."""
    if _inexact_number(other):
        return _with_inexact(x, other, "==")
    if _is_expression(other):
        return _sa().SR(x) == other
    from _sage_nf_embed import _meet
    pair = _meet(x, other)  # (None for AA beside a field whose embedding isn't real: unequal, as Sage)
    return pair is not None and pair[0] == pair[1]


def _power(x, e):
    """x^e for a rational e that is no integer, an inexact e, or an e in SR, AA or QQbar, by the field's embedding or
    of a rational x; None where neither applies."""
    if _is_expression(e):
        return _sa().SR(x) ** e if _nf_embedded(x._K) else None
    if not isinstance(e, _F):
        if _is_algebraic(e) and not (e._is_rational() and e._q().denominator == 1):
            raise TypeError("unsupported operand parent(s) for ^: '%r' and '%r'" % (x.parent(), e.parent()))
        from _sage_nf_embed import _meet
        pair = _meet(x, e) if _nf_embedded(x._K) else None
        return None if pair is None else pair[0] ** pair[1]
    if x._is_rational():
        r = _sa().QQ(x._c[0]) ** _sa().QQ(e)
        return x._K(r) if isinstance(r, (int, _F)) else r
    return _sa().SR(x) ** e if _nf_embedded(x._K) else None


def _rpower(x, b):
    """b^x for b inexact, or in SR, AA or QQbar, by the embedding of x's field."""
    from _sage_nf_embed import _meet
    pair = _meet(x, b)
    return NotImplemented if pair is None else pair[1] ** pair[0]


def _nf_real(K):
    """Whether the embedding of K is real."""
    n = _cyclo_order(K)
    return n < 3 if n is not None else K._real_embedding()


def _quadratic_parts(x):
    """(p, q, D), p and q rational, with the element x of a quadratic field p + q sqrt(D), where sqrt(D) is
    positive or i times a positive number, by the field's embedding (without one, at +sqrt(D)); None for
    another field.  D is not reduced."""
    K = x._K
    if K._n != 2:
        return None
    h0, h1 = int(K._f[0]), int(K._f[1])
    D = h1 * h1 - 4 * h0
    # (the field's roots go up by real part, then by imaginary part: the second is the larger or the upper one)
    s = -1 if K._embedding_key is not None and K._embedding_key[1] == 0 else 1
    if h1 == 0:
        # (sqrt(-h0) as it is)
        return x._c[0], x._c[1] * s, -h0
    return x._c[0] - x._c[1] * h1 / 2, x._c[1] * s / 2, D


def _from_expression(e, K):
    """The constant e of SR in the quadratic field K, by its embedding (sqrt(2) in QuadraticField(2) is the
    generator, as Sage), or a rational e in any field; None when K is not quadratic, TypeError when e is not in K."""
    if e._s.startswith("n"):
        return K(e.pyobject())
    if K._n != 2:
        return None
    from _sage_qqbar import QQbar
    try:
        z = QQbar(e)
    except (TypeError, ValueError, NotImplementedError, ArithmeticError):
        return None
    m = z.minpoly()
    if m.degree() == 1:
        return K(-_F(m[0]))
    g = K.gen()
    D = _quadratic_parts(g)[2]
    if m.degree() == 2:
        # (z = -m1/2 +- sqrt(m1^2/4 - m0), a rational multiple of sqrt(D))
        r = _rational_root((_F(m[1]) ** 2 / 4 - _F(m[0])) / D)
        if r is not None:
            p, q, _ = _quadratic_parts(g)
            root = (g - K(p)) * K(r / q)
            for y in (root, -root):
                y = y - K(_F(m[1]) / 2)
                if y == z:
                    return y
    raise TypeError("unable to convert %r to %r" % (e, K))


def _rational_root(q):
    """The square root of the rational q, or None."""
    import math
    q = _F(q)
    if q < 0:
        return None
    a, b = math.isqrt(q.numerator), math.isqrt(q.denominator)
    return _F(a, b) if a * a == q.numerator and b * b == q.denominator else None


def _is_a_polynomial(x):
    return type(x).__name__.startswith("Polynomial") or type(x).__name__ == "MPolynomial"


def _is_magma(x):
    # (Magma mode's elements, of a subclass of the field, keep Magma's own rules)
    return isinstance(x, NumberFieldElement) and type(x._K) is not NumberField_absolute


def _cyclo_fold(terms, n):
    """The coordinates in Q(zeta_n) of the sum of a zeta_n^k over the terms (k, a), 0 <= k < n."""
    f = _cyclotomic(n)
    c = [0] * n
    for k, a in terms:
        c[k] += a
    d = len(f) - 1
    low = [(i, a) for i, a in enumerate(f[:-1]) if a]
    for k in range(n - 1, d - 1, -1):
        t = c[k]
        if t:
            for i, a in low:
                c[k - d + i] -= t * a
    return c[:d]


def _over_denominator(c):
    """(integers, D) with the rationals c = integers/D."""
    import math
    D = 1
    for a in c:
        D = D // math.gcd(D, a.denominator) * a.denominator
    return [a.numerator * (D // a.denominator) for a in c], D


def _cyclo_embed(m, c, K):
    """The element with coordinates c in Q(zeta_m), in a cyclotomic field K it maps into (_cyclo_maps):
    with N the even one of n and 2n, zeta_m = zeta_N^(N/m), where zeta_2n = -zeta_n^((n+1)/2) for an odd
    n, the embeddings being Sage's (zeta_k = e^(2 pi i/k))."""
    n = _cyclo_order(K)
    c, D = _over_denominator(c)
    if n % 2 == 0:
        terms = [(k * (n // m) % n, a) for k, a in enumerate(c) if a]
    else:
        e = 2 * n // m
        terms = [(k * e * ((n + 1) // 2) % n, -a if k * e % 2 else a) for k, a in enumerate(c) if a]
    return K._element_class(K, [_F(a, D) for a in _cyclo_fold(terms, n)])


def _cyclo_lowest(n, c):
    """(d, coordinates in Q(zeta_d)) of the element of Q(zeta_n) with coordinates c, for the least d with
    the element in Q(zeta_d) (d odd or divisible by 4): equal elements of any two cyclotomic fields, and
    only they, give the same pair.

    One prime p of n is taken out at a time.  When p^2 | n, Phi_n(x) = Phi_(n/p)(x^p): 1, zeta_n, ...,
    zeta_n^(p-1) is a basis over Q(zeta_(n/p)), and the element is in that field when only multiples of p
    are exponents.  When p divides n once, it is the sum of y_a zeta_p^a, 0 <= a < p, with the y_a in
    Q(zeta_(n/p)); the only relation being 1 + zeta_p + ... = 0, it is in that field when y_1 = ... =
    y_(p-1), and is then y_0 - y_1.  An element in no Q(zeta_(n/p)) is in no smaller field, as Q(zeta_r)
    and Q(zeta_s) meet in Q(zeta_gcd(r, s))."""
    c, D = _over_denominator(c)
    for p in _prime_divisors(n):
        while n % (p * p) == 0 and not any(a for k, a in enumerate(c) if k % p):
            c, n = c[::p], n // p
        if n % (p * p) == 0:
            continue
        m = n // p
        if p == 2:
            # (n is twice an odd m: the same field, zeta_n = -zeta_m^((m+1)/2))
            c, n = _cyclo_fold([(k * ((m + 1) // 2) % m, -a if k % 2 else a) for k, a in enumerate(c) if a], m), m
            continue
        u = pow(m, -1, p)
        v = pow(p, -1, m) if m > 1 else 0
        # (zeta_n^k = zeta_p^(k u) zeta_m^(k v), as 1 = u m + v p modulo n)
        parts = [[] for _ in range(p)]
        for k, a in enumerate(c):
            if a:
                parts[k * u % p].append((k * v % m, a))
        y = _cyclo_fold(parts[1], m)
        if all(_cyclo_fold(q, m) == y for q in parts[2:]):
            c, n = [a - b for a, b in zip(_cyclo_fold(parts[0], m), y)], m
    return n, tuple([_F(a, D) for a in c])


def _cyclo_convert(x, K):
    """x of a cyclotomic field in the cyclotomic field K, when it is an element of K (zeta9^3 of
    Q(zeta_3)); None when it isn't, or either field isn't cyclotomic."""
    m, n = _cyclo_order(x._K), _cyclo_order(K)
    if not (m and n):
        return None
    if _cyclo_maps(x._K, K):
        return _cyclo_embed(m, x._c, K)
    d, c = _cyclo_lowest(m, x._c)
    return _cyclo_embed(d, c, K) if (n if n % 2 == 0 else 2 * n) % d == 0 else None


def _cyclo_pushout(a, b):
    """a and b of cyclotomic fields where b's does not map into a's, both in b's field when a's maps into it
    (Python does not reflect an operation between two elements of one class), else in Q(zeta_lcm), as
    Sage's zeta3 + zeta4 in Cyclotomic Field of order 12 (audit B1356); None otherwise."""
    if not (isinstance(a, NumberFieldElement) and isinstance(b, NumberFieldElement)):
        return None
    m, n = _cyclo_order(a._K), _cyclo_order(b._K)
    if not (m and n) or _cyclo_maps(b._K, a._K):
        return None
    if _cyclo_maps(a._K, b._K):
        return b._K.coerce(a), b
    import math
    P = CyclotomicField(m * n // math.gcd(m, n))
    return P.coerce(a), P.coerce(b)


class RationalValueMethods:
    """The methods of _RationalValue: an element of an absolute or a relative field."""

    def _number(self, f, what):
        """f of the element's rational value; TypeError for an irrational one."""
        if not self._is_rational() or _is_magma(self):
            raise TypeError("%s not '%s'" % (what, type(self).__name__))
        return f(_sa().QQ(self._rational_()))

    def __float__(self):
        return self._number(float, "float() argument must be a string or a real number,")

    def __complex__(self):
        return self._number(lambda q: complex(float(q)), "complex() argument must be a string or a number,")

    def __int__(self):
        # (truncated, as Sage's int() of a rational element; ZZ and Integer refuse K(1/2))
        return self._number(int, "int() argument must be a string, a bytes-like object or a real number,")

    def __round__(self, ndigits=0):
        if ndigits:
            # (to that many decimal digits in RDF, as Sage: round(3*a, 3) is 4.243)
            q = self._rational_() if self._is_rational() else _F(int((self * 2 ** 1100).floor()), 2 ** 1100)
            return _sa().RDF(round(float(q), ndigits))
        # (to the nearest integer, a half to the even one, as Sage)
        if self._is_rational():
            return _sa().ZZ(round(_F(self._rational_())))
        return (abs(self) + _F(1, 2)).floor() * self._sign()

    def round(self):
        """The nearest integer, a half rounded to the even one.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (3*a).round(), K(-5/2).round(), round(3*a, 3), round(12*a, -1)
            (4, -2, 4.243, 20.0)
        """
        return self.__round__()

    def floor(self):
        """The largest integer at most the element, where it is a real number.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (3*a).floor(), (-a).floor(), K(7/2).floor()
            (4, -2, 3)
        """
        if self._is_rational():
            return _sa().floor(_sa().QQ(self._rational_()))
        self._sign()  # (a TypeError where the field has no real embedding)
        return _sa().floor(_sa().SR(self))

    def ceil(self):
        """The least integer at least the element, where it is a real number.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (3*a).ceil(), (-a).ceil(), K(7/2).ceil()
            (5, -1, 4)
        """
        return -(-self).floor()

    def _sign(self):
        if not self._is_rational():
            raise TypeError("sign not well defined for %r" % (self,))
        c = _F(self._rational_())
        return (c > 0) - (c < 0)

    def sign(self):
        """The sign, where the element is a real number.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (a - 1).sign(), (a - 3/2).sign(), K(0).sign()
            (1, -1, 0)
        """
        return self._sign()

    def __abs__(self):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); abs(1 - a), abs(K(-3))
            (a - 1, 3)
        """
        return -self if self._sign() < 0 else self

    def n(self, prec=None, digits=None, algorithm=None):
        """The numerical value of a rational element.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(1/3).n()
            0.333333333333333
        """
        if not self._is_rational():
            raise NotImplementedError("a numerical approximation of %r in %r is not available in sagebrush yet" % (self, self.parent()))
        return _sa().n(_sa().QQ(self._rational_()), prec=prec, digits=digits)

    numerical_approx = n

    def abs(self):
        """The absolute value: in a quadratic field with a real embedding an element of the field, elsewhere (of
        a rational element) in RR.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (1 - a).abs(), CyclotomicField(5)(-2).abs()
            (a - 1, 2.00000000000000)
        """
        K = self.parent()
        if isinstance(self, NumberFieldElement) and K._n == 2 and _nf_embedded(K) and _nf_real(K):
            return abs(self)
        return abs(self).n()

    def is_one(self):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(1).is_one(), a.is_one()
            (True, False)
        """
        return self == 1

    def is_unit(self):
        """Whether the element has an inverse in the field: whether it is not 0.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(3).is_unit(), K(0).is_unit()
            (True, False)
        """
        return bool(self)

    def is_prime(self):
        """Whether the element generates a nonzero prime ideal of the ring of integers.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(3).is_prime(), K(7).is_prime()
            (True, False)
        """
        return _sa().is_prime(self)

    def divides(self, other):
        """Whether other is a multiple of self in the field.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); a.divides(K(3)), K(0).divides(a)
            (True, False)
        """
        return bool(self) or not self._in_field(other)

    def _in_field(self, other):
        """other in the element's own field, by coercion."""
        if isinstance(other, _RationalValue) and other.parent() == self.parent():
            return other
        if isinstance(self, NumberFieldElement) and isinstance(other, NumberFieldElement):
            return self._coerce(other)  # (an element of an order, or of a field inside this one)
        if isinstance(other, (int, _F, NumberFieldElement)):
            return self.parent()(other)
        raise TypeError("cannot coerce %r into %r" % (other, self.parent()))

    def _polynomial_op(self, other, name):
        """The operation of self's polynomial and the polynomial other."""
        f = _common_pair(self, other) if isinstance(self, NumberFieldElement) else None
        a, b = f if f is not None else (other.parent()(self), other)
        return getattr(a, name)(b)

    def __floordiv__(self, other):
        # (in a field the quotient itself, as Sage)
        try:
            return self / self._in_field(other)
        except TypeError:
            return NotImplemented

    def __rfloordiv__(self, other):
        try:
            return self._in_field(other) / self
        except TypeError:
            return NotImplemented

    def gcd(self, other):
        """1, or 0 when both elements are 0: every nonzero element of a field is a unit.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(4).gcd(6), gcd(a, 2), gcd(K(0), 0)
            (1, 1, 0)
        """
        if _is_a_polynomial(other):
            return self._polynomial_op(other, "gcd")
        o = self._in_field(other)
        return self.parent()(1 if self or o else 0)

    def lcm(self, other):
        """0 for a zero element, the least common multiple of two integers, else 1.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(4).lcm(6), lcm(a, 2), lcm(K(0), 2)
            (12, 1, 0)
        """
        if _is_a_polynomial(other):
            return self._polynomial_op(other, "lcm")
        o = self._in_field(other)
        if self.is_integer() and o.is_integer():
            return self.parent()(_sa().lcm(int(self), int(o)))
        return self.parent()(1 if self and o else 0)

    def xgcd(self, other):
        """(g, s, t) with g = s*self + t*other: that of two integers, else g is 1, or 0 for two zeros.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(4).xgcd(6), xgcd(a, 2)
            ((2, -1, 1), (1, 1/2*a, 0))
        """
        if _is_a_polynomial(other):
            return self._polynomial_op(other, "xgcd")
        K, o = self.parent(), self._in_field(other)
        if self.is_integer() and o.is_integer():
            return tuple(K(c) for c in _sa().xgcd(int(self), int(o)))
        return (K(1), 1 / self, K(0)) if self else (K(1), K(0), 1 / o)

    def is_square(self, root=False):
        """Whether the element is a square in the field; with root=True also a square root, or None.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(2).is_square(), K(3).is_square(), (3 + 2*a).is_square()
            (True, False, True)
        """
        K = self.parent()
        r = _rational_root(_F(self._rational_())) if self._is_rational() else None
        if r is None:
            r = next((r for r, e in K["x"]([-self, 0, 1]).roots()), None)
        ok = r is not None
        return (ok, K(r) if ok else None) if root else ok

    def factor(self):
        """The factorization of a rational element, where every prime number in it is a prime of the field too.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(-9/5).factor()
            -1 * 3^2 * 5^-1
        """
        if self._is_rational():
            f = _sa().factor(_sa().QQ(self._rational_()))
            if all(_sa().is_prime(self.parent()(p)) for p, e in f):
                return f
        raise NotImplementedError("the factorization of %r in %r is not available in sagebrush yet" % (self, self.parent()))

    def is_integer(self):
        """Whether the element is an integer of QQ.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(3).is_integer(), a.is_integer()
            (True, False)
        """
        return self._is_rational() and _F(self._rational_()).denominator == 1

    def conjugate(self):
        """The complex conjugate: in a quadratic field, a cyclotomic field and of a rational number.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); a.conjugate(), QuadraticField(-3).gen().conjugate()
            (a, -a)
            sage: CyclotomicField(5).gen().conjugate()
            -zeta5^3 - zeta5^2 - zeta5 - 1
        """
        if self._is_rational():
            return self
        K = self.parent()
        if isinstance(self, NumberFieldElement):
            if K._n == 2:
                return self if _quadratic_parts(self)[2] > 0 else self._K(self.trace()) - self
            if _cyclo_order(K) is not None:
                w, r = ~K.gen(), K(0)
                for c in reversed(self._c):
                    r = r * w + c
                return r
        raise NotImplementedError("the complex conjugate of %r in %r is not available in sagebrush yet" % (self, K))

    def _order(self, other, op):
        import operator
        f = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge}[op]
        try:
            return f(_F(self._rational_()), _F(other._rational_() if isinstance(other, _RationalValue) else other)) if isinstance(other, (int, _F, _RationalValue)) else NotImplemented
        except TypeError:
            return NotImplemented

    def __lt__(self, other):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); a < 3/2, a > 1, sorted([a, K(1), 1 - a]), K(3) < 5
            (True, True, [-a + 1, 1, a], True)
        """
        return self._order(other, "<")

    def __le__(self, other):
        return self._order(other, "<=")

    def __gt__(self, other):
        return self._order(other, ">")

    def __ge__(self, other):
        return self._order(other, ">=")


class ElementMethods:
    """The methods of NumberFieldElement."""

    # A rational element is that number (Sage's vector([sqrt2, 3])[1] is 3
    # in the field, and float, int, round, abs, n, ... of it are 3's).  An
    # irrational one has them where its field's embedding is modelled
    # exactly: a quadratic field's order, absolute value and symbolic form.
    def _symbolic_(self):
        """The element in SR, by the field's embedding (Sage has none without one).

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); SR(1 + a), a*sqrt(3), SR(CyclotomicField(4).gen())
            (sqrt(2) + 1, sqrt(3)*sqrt(2), I)
            sage: x = polygen(QQ, 'x'); K.<b> = NumberField(x^2 - 2); SR(b)
            Traceback (most recent call last):
            ...
            TypeError: cannot convert b to a symbolic expression
        """
        K = self._K
        if not _nf_embedded(K):
            raise TypeError("cannot convert %r to a symbolic expression" % (self,))
        if self._is_rational():
            return self._c[0]
        from _sage_expr import _expr, I, exp, pi
        t = _quadratic_parts(self)
        if t is not None:
            p, q, D = t
            r = _expr(abs(D)) ** _F(1, 2)
            return _expr(p) + _expr(q) * (r if D > 0 else _expr(I) * r)
        n = _cyclo_order(K)
        if n is None:
            from _sage_nf_embed import _symbolic_image
            return _symbolic_image(self)
        s = _expr(0)
        for k, c in enumerate(self._c):
            if c:
                s = s + _expr(c) * exp(_expr(_F(2 * k, n)) * pi * I)
        return s

    def denominator(self):
        """The least positive integer d with integer coordinates of d times the element.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (a/2 + 1/3).denominator(), (a/2 + 1/3).numerator()
            (6, 3*a + 2)
        """
        return _sa().Integer(_over_denominator([_F(c) for c in self._K._to_user(self._c)])[1])

    def numerator(self):
        """The element times its denominator."""
        return self * self.denominator()

    def __float__(self):
        return self._python_number(True)

    def __complex__(self):
        return self._python_number(False)

    def _python_number(self, real):
        if self._is_rational() or not _nf_embedded(self._K):
            return getattr(RationalValueMethods, "__float__" if real else "__complex__")(self)
        from _sage_nf_embed import _python_number
        return _python_number(self, real)

    def _sign(self):
        """-1, 0 or 1, of a rational element, one of a real quadratic field (at +sqrt(D) without an
        embedding, as Sage orders it) or of a field with a real embedding; TypeError otherwise."""
        if self._is_rational():
            return _RationalValue._sign(self)
        K = self._K
        if type(K) is not NumberField_absolute or not (K._f[1] ** 2 > 4 * K._f[0] if K._n == 2 else K._real_embedding()):
            raise TypeError("sign not well defined for %r" % (self,))
        return self._compare(0)

    def _order(self, other, op):
        """self op other for "<", "<=", ">", ">=" and an operand that is no element of the field: beside a
        field with an embedding, an inexact number (for a rational element), or one of SR, AA or QQbar."""
        if type(self._K) is not NumberField_absolute or not _nf_embedded(self._K):
            return NotImplemented
        f = _OPERATORS[op]
        if _inexact_number(other):
            if self._is_rational():
                return f(_sa().QQ(self._c[0]), other)
            from _sage_nf_embed import _meet
            pair = _meet(self, other)
            return NotImplemented if pair is None else f(*pair)
        if _is_expression(other):
            return f(_sa().SR(self), other)
        from _sage_nf_embed import _meet
        pair = _meet(self, other)
        return NotImplemented if pair is None else f(*pair)

    def is_square(self, root=False):
        """Whether the element is a square in its field; with root=True, the
        pair of that and a square root (None when there is none).

        EXAMPLES::

            sage: K.<a> = QuadraticField(2)
            sage: (3 + 2*a).is_square(), a.is_square(), (3 + 2*a).is_square(root=True)
            (True, False, (True, a + 1))
        """
        from _sage_nf_embed import _square_roots
        r = _square_roots(self)
        return (bool(r), r[0] if r else None) if root else bool(r)

    def sqrt(self, all=False, extend=True):
        """A square root: in the field when there is one there (positive, or
        with argument in (-pi/2, pi/2], under the field's embedding), else in SR
        for a field with an embedding; ValueError without one, or with
        extend=False.  all=True gives both roots.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2)
            sage: (3 + 2*a).sqrt(), (3 + 2*a).sqrt(all=True), sqrt(-1/2*a + 3)
            (a + 1, [a + 1, -a - 1], sqrt(-1/2*sqrt(2) + 3))
            sage: a.sqrt(extend=False)
            Traceback (most recent call last):
            ...
            ValueError: a not a square in Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095?
        """
        from _sage_nf_embed import _square_roots
        r = _square_roots(self)
        if not r:
            if not extend or not _nf_embedded(self._K):
                raise ValueError("%s not a square in %s" % (self, self._K))
            s = _sa().sqrt(self._symbolic_())
            r = [s, -s]
        return r if all else r[0]

    def conjugate(self):
        """The complex conjugate, for a quadratic or cyclotomic field and a
        totally real one.

        EXAMPLES::

            sage: K.<a> = NumberField(x^2 + 5); z = CyclotomicField(5).gen()
            sage: (3 + a).conjugate(), z.conjugate() == z^4, QuadraticField(2).gen().conjugate()
            (-a + 3, True, a)
        """
        from _sage_nf_embed import _conjugate
        return _conjugate(self)

    def real(self):
        """The real part of an element of a quadratic field: the element
        itself when the field is real, else a rational number.

        EXAMPLES::

            sage: K.<w> = NumberField(x^2 + x + 1); w.real(), w.imag()
            (-1/2, 1/2*sqrt3)
        """
        return self._part(True)

    def imag(self):
        """The imaginary part of an element of a quadratic field.

        EXAMPLES::

            sage: K.<a> = NumberField(x^2 + 4); a.imag(), (1 + 3*a).imag()
            (2, 6)
        """
        return self._part(False)

    real_part, imag_part = real, imag

    def _part(self, real):
        K = self._K
        if K._n != 2:
            raise AttributeError("'NumberFieldElement_absolute' object has no attribute '%s'" % ("real" if real else "imag"))
        from _sage_nf import QuadraticField
        from _sage_nf_embed import _quadratic
        u, v, d = _quadratic(self)
        if d > 0:
            return self if real else _sa().QQ(0)
        if real:
            return _sa().QQ(u)
        if d == -1:
            return _sa().QQ(v)
        return QuadraticField(-d, "sqrt%d" % -d, embedding=_nf_embedded(K)).gen() * _sa().QQ(v)

    def sign(self):
        """1, 0 or -1, the sign under the field's real embedding (of a real
        quadratic field without one, that with the larger generator).

        EXAMPLES::

            sage: K.<a> = QuadraticField(2)
            sage: (a - 1).sign(), (1 - a).sign(), K(0).sign()
            (1, -1, 0)
            sage: CyclotomicField(5)(-1).sign(), NumberField(polygen(QQ)^3 - 2, 'h')(3/2).sign()
            (-1, 1)
        """
        if not any(self._c[1:]):
            c = _F(self._c[0])
            return (c > 0) - (c < 0)
        if self._K._n == 2 and self._K.discriminant() < 0:
            raise ValueError("a complex number has no sign!")
        if self._K._n > 2 and not self._K._real_embedding():
            raise TypeError("sign not well defined since no real embedding is specified")
        return self._compare(0)

    def floor(self):
        """The largest integer at most the element, by the field's real embedding.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2)
            sage: (10*a).floor(), (-a).floor(), (10*a).ceil(), (7/2 - a).round()
            (14, -2, 15, 2)
        """
        from _sage_nf_embed import _floor
        return _floor(self)

    def abs(self, prec=None, i=None):
        """The absolute value at the i-th embedding into CC, to prec bits; by
        default at the specified embedding (exact if it is real), or the first.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: (a + 1).abs(), (a + 1).abs(prec=80)
            (2.44948974278318, 2.4494897427831780981973)
        """
        K = self._K
        if i is None:
            if prec is None and K._emb is not None and K._real_embedding():
                return abs(self)
            if K._emb is not None:
                return abs(self.n(prec or 53))
            i = 0
        return abs(self.complex_embeddings(prec or 53)[i])
