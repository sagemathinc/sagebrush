"""What an element of a number field does beyond +, -, *, / and printing in its own field, loaded on first use
(lib/_sage_nf.py's _more): as the number it is (float, order, rounding, gcd, the symbolic form), beside operands
of other rings (inexact numbers, SR, AA, QQbar, polynomials, other cyclotomic fields), and the maps between
cyclotomic fields.  Values, errors and printing are the same whenever this loads."""
from fractions import Fraction as _F

from _sage_nf import (NumberField_absolute, NumberFieldElement, CyclotomicField, _RationalValue, _cyclo_maps, _cyclo_order,
                      _cyclotomic, _inexact_number, _is_algebraic, _is_expression, _is_rational_polynomial, _nf_embedded,
                      _prime_divisors, _refuse_inexact, _sa)

_RATIONAL_KINDS = ("FractionFieldElement", "MFraction")


def _with_inexact(a, b, op, rev=False):
    """a op b (b op a when rev) of an element a and an inexact number b.  An element
    of a field with an embedding is its number in b's field, complex when a's field is, as Sage; other
    elements are refused (_refuse_inexact)."""
    if not _nf_embedded(a._K):
        return _refuse_inexact(a, b, op, rev)
    import operator
    if not a._is_rational():
        q = _value_beside(a, b)
        python = type(b) if type(b) is complex or type(b) is float and _nf_real(a._K) else None
        b = q.parent()(b)
        f = {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv, "==": operator.eq}[op]
        r = f(b, q) if rev else f(q, b)
        return bool(r) if op == "==" else python(r) if python else r
    q = _sa().QQ(a._c[0])
    if type(b) not in (float, complex) and not _nf_real(a._K):
        import _sage_ffmat
        b = _sage_ffmat._complexified(b.parent())(b)
    if op == "==" and type(b) not in (float, complex):
        # (in b's field, as Sage: RealField(100)(1/3) == K(1/3))
        return bool(b.parent()(q) == b)
    f = {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv, "==": operator.eq}[op]
    return f(b, q) if rev else f(q, b)


def _value_beside(a, b):
    """The value of the element a of an embedded field in the field of the inexact number b (RDF for a Python
    float), or in the complex field of its precision where a's field is not real."""
    sa = _sa()
    if type(b) in (float, complex):
        F = sa.CDF if type(b) is complex or not _nf_real(a._K) else sa.RDF
    else:
        F = b.parent()
        if not _nf_real(a._K):
            import _sage_ffmat
            F = _sage_ffmat._complexified(F)
    return F(_algebraic(a))


def _algebraic(x):
    """The element x of an embedded field as an element of QQbar."""
    import _sage_qqbar
    return _sage_qqbar._convert(x)


def _embedded_field(K, z):
    """The number field K (given without an embedding) with its generator at the root of its polynomial nearest
    to the number z, as Sage chooses it: among the real roots for a real z, the first by real, then imaginary
    part of two at the same distance; an exact symbolic z, or an interval, must be (contain) a root."""
    return _with_root(K, _nearest_root(K.polynomial(), z))


def _with_root(K, r):
    """The field K with its generator at the root r, an element of QQbar."""
    from _sage_nf import _sqrt_repr, _unique
    sa = _sa()
    c = K._uf
    if len(c) == 3 and c[1] == 0 and c[2] == 1 and _F(c[0]).denominator == 1:
        s = _sqrt_repr(-int(c[0]))
        emb = s if (r if r._is_real() else r.imag()) > 0 else "-" + s
    else:
        emb = repr(sa.AA(r)) if r._is_real() else repr(r)
        if emb in ("I", "-I"):
            emb = emb[:-1] + "1*I"
    L = NumberField_absolute(K.polynomial(), K._name, emb, irreducible=True)
    if K._n == 2:
        # (which root it is, exactly: the two may print alike)
        m = -_F(c[1]) / _F(c[2])
        L._upper = bool(r > m / 2 if r._is_real() else r.imag() > 0)
        if c[1] and r._is_real() and repr(sa.AA(m - r)) == emb:
            L._twin = L._upper
    L = _unique(L)
    if K._n > 2:
        if L._root is None:
            L._root = r
        elif L._root != r:
            # (the printed digits are the field's identity)
            raise NotImplementedError("two roots of %s that agree to the digits %s: not available in sagebrush yet" % (K.polynomial(), emb))
    return L


def _upper_root(K):
    """Whether the generator of the quadratic field K is the larger of its polynomial's two real roots, or the one
    with a positive imaginary part, by the embedding (True without one)."""
    if K._upper is None:
        # (QuadraticField(D)'s own embedding: sqrt(D))
        K._upper = not str(K._emb or "").startswith("-")
    return K._upper


def _nearest_root(f, z):
    sa = _sa()
    import _sage_real
    from _sage_qqbar import AlgebraicNumber, AlgebraicReal

    def no_root():
        return ValueError("%s is not a root of %s" % (z, f))

    def roots():
        # (the real ones first, then by real and imaginary part: their exact order is slow.  Parts that are equal
        # agree to 2^-200, whatever their last digits)
        def key(r):
            v = C(r)
            return (not r._is_real(), round(_F(v.real().exact_rational()) * 2 ** 200), round(_F(v.imag().exact_rational()) * 2 ** 200))
        C = sa.ComplexField(max(300, 260 + max(_F(t).numerator.bit_length() + _F(t).denominator.bit_length() for t in f.list())))
        return sorted(f.roots(sa.QQbar, multiplicities=False), key=key)
    if isinstance(z, _sage_real.RealIntervalElement):
        inside = [r for r in roots() if r._is_real() and sa.AA(r) in z]
        if len(inside) != 1:
            raise no_root() if not inside else ValueError("%s contains %d roots of %s" % (z, len(inside), f))
        return inside[0]
    if _is_expression(z):
        try:
            w = sa.QQbar(z)
        except (TypeError, ValueError, ArithmeticError):
            raise no_root() from None
        if not f(w) == 0:
            if not (w.real()._is_rational() and w.imag()._is_rational()):
                raise no_root()
            z = w  # (a number of QQ[I], as I itself: only near a root)
        else:
            return w
        real = w._is_real()
    elif isinstance(z, NumberFieldElement):
        if not _nf_embedded(z._K):
            raise TypeError("%r of %r has no value: its field has no embedding" % (z, z._K))
        z, real = _algebraic(z), _nf_real(z._K)
    elif isinstance(z, AlgebraicNumber):
        real = isinstance(z, AlgebraicReal)
    elif isinstance(z, (int, _F)):
        real = True
    elif _inexact_number(z):
        z = z if type(z) not in (float, complex) else sa.RDF(z) if type(z) is float else sa.CDF(z)
        real = z.parent()._real_or_complex_() == "real"
    elif type(z).__name__.endswith("Infinity"):
        raise no_root()
    else:
        raise TypeError("embedding must be a number, not %r" % (z,))
    rs = roots()
    if isinstance(z, AlgebraicNumber) and z in rs:
        return next(r for r in rs if r == z)
    if real:
        rs = [r for r in rs if r._is_real()]
        if not rs:
            raise ValueError("%s has no real roots" % (f,))
    p = 200 + 2 * (int(z.parent().precision()) if _inexact_number(z) else 100)
    C = sa.ComplexField(p)
    w = C(z)
    if not (w.real() - w.real() == 0 and w.imag() - w.imag() == 0):
        raise no_root()  # (infinite, or no number)

    def distance(r):
        v = C(r) - w
        return v.real() ** 2 + v.imag() ** 2

    best = None
    for r in rs:
        d = distance(r)
        # (the same distance, to all digits but the last: the first root)
        if best is None or d < best[0] - best[0] / 2 ** (p - 40):
            best = d, r
    return best[1]


def _embedded_image(x, K):
    """The element of the number field K that is the same complex number as x, an element of another field, when
    x's field lies in K by the two embeddings (quadratic and cyclotomic fields, and copies of one field); None
    otherwise, or where that is not known.

    EXAMPLES::

        sage: K.<a> = QuadraticField(2); L.<b> = QuadraticField(8); M.<c> = QuadraticField(2, embedding=-1)
        sage: a + b, b + a, b == 2*a, a == -c, a == c, a + CyclotomicField(8).gen()
        (3*a, 3/2*b, True, True, False, -zeta8^3 + 2*zeta8)
    """
    S = x._K
    if not (type(S) is type(K) is NumberField_absolute and _nf_embedded(S) and _nf_embedded(K)):
        return None
    images = K.__dict__.setdefault("_images", {})
    if S not in images:
        import _sage_series_coerce
        try:
            images[S] = _sage_series_coerce._generator_image(S, K)
        except NotImplementedError:
            images[S] = None
    g = images[S]
    if g is None:
        return None
    r = K(0)
    for c in reversed(S._to_user(x._c)):
        r = r * g + K(c)
    return r


def _same_number(x, y):
    """Whether the elements x and y of two fields with embeddings are one complex number."""
    if x._is_rational() or y._is_rational():
        return False
    s, t = _quadratic_parts(x), _quadratic_parts(y)
    if s is not None and t is not None:
        return s[0] == t[0] and s[1] ** 2 * s[2] == t[1] ** 2 * t[2] and (s[1] > 0) == (t[1] > 0)
    a, b = _algebraic(x), _algebraic(y)
    (p, q, d), (u, v, e) = a._ball(20), b._ball(20)
    if max(abs(p - u), abs(q - v)) > d + e:
        return False
    return x.minpoly() == y.minpoly() and bool(a == b)


def _embedded_hash(x):
    """A hash of the number x, the same in every field with an embedding that holds it, cyclotomic ones apart."""
    t = _quadratic_parts(x)
    if t is not None:
        p, q, D = t
        return hash((p, q * q * D, q > 0))
    n = x._K._n
    if x.minpoly().degree() == 2:
        # (as in a quadratic field: x = p +- sqrt(D))
        p = _F(x.trace()) / n
        y = x - p
        z = _algebraic(y)
        D = (y * y)._c[0]
        return hash((p, D, (z if D > 0 else z.imag()) > 0))
    # (traces over the degree do not depend on the field)
    return hash((_F(x.trace()) / n, _F((x * x).trace()) / n))


def _common_pair(a, b):
    """a and b in their common parent where that is neither's or b's: a larger cyclotomic field (_cyclo_pushout), or
    K[x] for a in K and a polynomial b over ZZ or QQ, or b's for a rational a; else None."""
    if type(a._K) is NumberField_absolute and _is_rational_polynomial(b):
        f = a._K[b.variable_name()](b.list())
        return f.parent()(a), f
    if type(a._K) is NumberField_absolute and type(b).__name__ in _RATIONAL_KINDS and a._is_rational() and b.parent().base_ring() in (_sa().ZZ, _sa().QQ):
        # (a rational function times 3 in K, over QQ as Sage; u^2 + K(-2) in QQ[u, v] is over K in Sage, where it
        # factors, so polynomials in several variables and series are refused)
        return _sa().QQ(a._c[0]), b
    if isinstance(b, NumberFieldElement):
        c = _embedded_image(a, b._K)
        if c is not None:
            return c, b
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
    if type(other).__name__.endswith("Infinity"):
        return False
    import _sage_qqbar
    if _is_expression(other):
        try:
            return _sa().SR(x) == other
        except NotImplementedError:
            # (no form in radicals: as algebraic numbers)
            if other.variables():
                raise
            try:
                other = _sage_qqbar._convert(other)
            except TypeError:
                return False  # (pi is not algebraic)
    return _sage_qqbar._convert(x) == other


def _power(x, e):
    """x^e for a rational e that is no integer, or an e in SR, by the field's embedding or of a rational x;
    None where neither applies."""
    if _is_expression(e):
        return _sa().SR(x) ** e if _nf_embedded(x._K) else None
    if x._is_rational():
        r = _sa().QQ(x._c[0]) ** _sa().QQ(e)
        return x._K(r) if isinstance(r, (int, _F)) else r
    return _sa().SR(x) ** e if _nf_embedded(x._K) else None


def _nf_real(K):
    """Whether the embedding of K is real."""
    n = _cyclo_order(K)
    return n < 3 if n is not None else not str(K._emb).endswith("I")


def _quadratic_parts(x):
    """(p, q, D), p and q rational, with the element x of a quadratic field p + q sqrt(D), where sqrt(D) is
    positive or i times a positive number, by the field's embedding (without one, at +sqrt(D)); None for
    another field.  D is not reduced."""
    K = x._K
    if K._n != 2:
        return None
    h0, h1 = int(K._f[0]), int(K._f[1])
    D = h1 * h1 - 4 * h0
    s = 1 if _upper_root(K) else -1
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


def _nf_inside(S, K):
    """Whether the field S lies in K, both quadratic with an embedding or cyclotomic; NotImplementedError for
    embedded fields of higher degree (QQ[2^(1/3)])."""
    m, n = _cyclo_order(S), _cyclo_order(K)
    if m and n:
        return _cyclo_maps(S, K)
    if S._n == 1:
        return True
    if K._n % S._n:
        return False
    if S._n != 2 or (K._n != 2 and not n):
        raise NotImplementedError("the inclusion of %r in %r is not available in sagebrush yet" % (S, K))
    D = _quadratic_parts(S.gen())[2]
    if K._n == 2:
        return _rational_root(D * _quadratic_parts(K.gen())[2]) is not None
    # (sqrt(D) is in Q(zeta_n) when the discriminant d or 4 d of Q(sqrt(D)), d squarefree, divides n (2 n for
    # an odd n): d is, up to sign, a product of primes of n)
    N = n if n % 2 == 0 else 2 * n
    ds = [1]
    for p in _prime_divisors(n):
        ds += [d * p for d in ds]
    for d in ds:
        d = d if D > 0 else -d
        if _rational_root(_F(D) * d) is not None:
            return N % (d if d % 4 == 1 else 4 * d) == 0
    return False


def _embedded_eq(x, y):
    """Whether the elements x and y of two fields with embeddings (quadratic or cyclotomic) are one complex
    number, exactly."""
    if x._is_rational() or y._is_rational():
        return x._is_rational() and y._is_rational() and x._c[0] == y._c[0]
    if _cyclo_order(x._K) and _cyclo_order(y._K):
        return x == y
    s, t = _quadratic_parts(x), _quadratic_parts(y)
    if s is None:
        x, y, s, t = y, x, t, s
    if s is None or (t is None and not _cyclo_order(y._K)):
        raise NotImplementedError("comparing elements of %r and %r is not available in sagebrush yet" % (x._K, y._K))
    p, q, D = s
    if t is not None:
        return p == t[0] and q * q * D == t[1] * t[1] * t[2] and (q > 0) == (t[1] > 0)
    # (y - p is +- q sqrt(D) when its square is q^2 D; which of the two, a numerical value tells)
    w = y - p
    if not w * w == q * q * D:
        return False
    import cmath
    n = _cyclo_order(y._K)
    z = sum(float(c) * cmath.exp(2j * cmath.pi * k / n) for k, c in enumerate(w._c) if c)
    return ((z.real if D > 0 else z.imag) > 0) == (q > 0)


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
            if isinstance(self, NumberFieldElement) and _nf_embedded(self._K):
                z = _algebraic(self)
                if f is complex or f is float and z._is_real():
                    return f(z)
            raise TypeError("%s not '%s'" % (what, type(self).__name__))
        if f is complex:
            f = lambda q: complex(float(q))
        return f(_sa().QQ(self._rational_()))

    def __float__(self):
        return self._number(float, "float() argument must be a string or a real number,")

    def __complex__(self):
        return self._number(complex, "complex() argument must be a string or a number,")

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
        if self._K._n > 2:
            return _algebraic(self).floor()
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
        K = self.parent()
        if isinstance(self, NumberFieldElement) and K._n > 2 and not self._is_rational() and _nf_embedded(K) and not _nf_real(K):
            return self.abs()
        if isinstance(self, NumberFieldElement) and K._n == 2 and not self._is_rational() and _nf_embedded(K) and not _nf_real(K):
            # (the square root of the norm: a rational number, or in SR)
            return _sa().sqrt(_sa().QQ(self.norm()))
        return -self if self._sign() < 0 else self

    def n(self, prec=None, digits=None, algorithm=None):
        """The numerical value of a rational element, or by the field's embedding.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(1/3).n(), (a - 1).n(), a.n(digits=30)
            (0.333333333333333, 0.414213562373095, 1.41421356237309504880168872421)
            sage: CyclotomicField(5).gen().n()
            0.309016994374947 + 0.951056516295154*I
        """
        if not self._is_rational():
            if isinstance(self, NumberFieldElement) and _nf_embedded(self._K):
                return _sa().n(_algebraic(self), prec=prec, digits=digits)
            if isinstance(self, NumberFieldElement) and type(self._K) is NumberField_absolute:
                raise TypeError("%r has no numerical value: %r has no embedding" % (self, self._K))
            raise NotImplementedError("a numerical approximation of %r in %r is not available in sagebrush yet" % (self, self.parent()))
        return _sa().n(_sa().QQ(self._rational_()), prec=prec, digits=digits)

    numerical_approx = n

    def abs(self):
        """The absolute value: in a field with a real embedding an element of the field, elsewhere in RR, by the
        embedding or of a rational element.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (1 - a).abs(), CyclotomicField(5)(-2).abs()
            (a - 1, 2.00000000000000)
        """
        K = self.parent()
        if isinstance(self, NumberFieldElement) and (K._n == 2 or K._root is not None) and _nf_embedded(K) and _nf_real(K):
            return abs(self)
        if isinstance(self, NumberFieldElement) and not self._is_rational() and _nf_embedded(K):
            return _sa().RR(abs(_algebraic(self)))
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
        if isinstance(other, (int, _F)) or isinstance(other, NumberFieldElement) and not isinstance(self, NumberFieldElement):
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

    def __rpow__(self, b):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); 2^a, 2.0^a
            (2^sqrt(2), 2.66514414269023)
        """
        if not isinstance(self, NumberFieldElement) or not _nf_embedded(self._K):
            return NotImplemented
        if _inexact_number(b):
            v = _value_beside(self, b)
            return v.parent()(b) ** v
        if isinstance(b, (int, _F)):
            return _sa().SR(b) ** _sa().SR(self)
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
        if n is None and not any(K._f[1:-1]) and K._f[0] < 0 and _nf_real(K) and not K._emb.startswith("-"):
            # (the model's root is a positive radical, 2^(1/3))
            r = _expr(-int(K._f[0]))
            return sum((_expr(c) * r ** _F(k, K._n) for k, c in enumerate(self._c) if c), _expr(0))
        if n is None:
            raise NotImplementedError("%r of %r as a symbolic expression is not available in sagebrush yet" % (self, K))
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

    def _sign(self):
        """-1, 0 or 1, of a rational element or one of a real quadratic field, by its embedding (at
        +sqrt(D) without one, as Sage orders it); TypeError otherwise."""
        if self._is_rational():
            return _RationalValue._sign(self)
        t = _quadratic_parts(self) if type(self._K) is NumberField_absolute else None
        if t is None and self._K._root is not None and _nf_real(self._K):
            return 1 if _sa().AA(_algebraic(self)) > 0 else -1
        if t is None or t[2] < 0:
            raise TypeError("sign not well defined for %r" % (self,))
        p, q, D = t
        if p == 0 or (p > 0) == (q > 0):
            return 1 if q > 0 else -1
        return 1 if (p * p > q * q * D) == (p > 0) else -1

    def _order(self, other, op):
        """self op other for "<", "<=", ">", ">=": the order of the real numbers they are.  (Sage orders
        the elements of other fields arbitrarily: refused, unless both are rational.)"""
        import operator
        if type(self._K) is not NumberField_absolute:
            return NotImplemented
        f = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge}[op]
        if _inexact_number(other):
            if not _nf_embedded(self._K):
                return NotImplemented
            if self._is_rational():
                return f(_sa().QQ(self._c[0]), other)
            return f(_value_beside(self, other), other) if _nf_real(self._K) else NotImplemented
        if _nf_embedded(self._K):
            if _is_expression(other):
                return f(_sa().SR(self), other)
            if _is_algebraic(other):
                import _sage_qqbar
                return f(_sage_qqbar._convert(self), other)
        try:
            return f((self - self._coerce(other))._sign(), 0)
        except TypeError:
            return NotImplemented

    def sqrt(self):
        """The square root: in the field for the square of a rational number, in a quadratic field for r^2 D and,
        with an embedding, for any square (the root with a positive real part); else symbolic, by the embedding.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); sqrt(K(9/4)), sqrt(K(2)), sqrt(K(3)), sqrt(3 + 2*a)
            (3/2, a, sqrt(3), a + 1)
        """
        K = self._K
        if self._is_rational():
            c = self._c[0]
            r = _rational_root(c)
            if r is not None:
                return K(r)
            if K._n == 2:
                g = type(self)(K, [0, 1])
                p, q, D = _quadratic_parts(g)
                r = _rational_root(c / D)
                if r is not None:
                    return (g - K(p)) * K(r / q)
            if not _nf_embedded(K):
                raise ValueError("%r not a square in %r" % (self, K))
            return _sa().sqrt(_sa().QQ(c))
        if (K._n == 2 or K._root is not None) and _nf_embedded(K):
            r = self.is_square(root=True)[1]
            if r is not None:
                if _nf_real(K):
                    return abs(r)
                z = _algebraic(r)
                re = z.real()
                return -r if re < 0 or re == 0 and z.imag() < 0 else r
        from _sage_expr import _expr
        return _expr(self).sqrt()
