"""What an element of a number field does beyond +, -, *, / and printing in its own field, loaded on first use
(lib/_sage_nf.py's _more): as the number it is (float, order, rounding, gcd, the symbolic form), beside operands
of other rings (inexact numbers, SR, AA, QQbar, polynomials, other cyclotomic fields), and the maps between
cyclotomic fields.  Values, errors and printing are the same whenever this loads."""
from fractions import Fraction as _F
import math as _math

from _sage_nf import (NumberField_absolute, NumberFieldElement, CyclotomicField, _RationalValue, _cyclo_maps, _cyclo_order,
                      _cyclotomic, _inexact_number, _is_algebraic, _is_expression, _is_rational_polynomial, _nf_embedded,
                      _prime_divisors, _refuse_inexact, _sa)

_RATIONAL_KINDS = ("FractionFieldElement", "MFraction")


def _with_inexact(a, b, op, rev=False):
    """a op b (b op a when rev) of an element a and an inexact number b.  In a field with an embedding
    a is its number in b's field, complex when a's field is, as Sage; elements of other fields are refused
    (_refuse_inexact)."""
    if not _nf_embedded(a._K):
        return _refuse_inexact(a, b, op, rev)
    import operator
    q, real = _value(a), _nf_real(a._K)
    if type(b) is float and real or type(b) is complex:
        q = _python_number(type(b), q)  # (Python's own numbers stay Python's, as in Sage; a float beside a complex field is in CDF)
    else:
        b = b if real else _complexified(_sa().RDF(b) if type(b) is float else b)
        # (in b's field, == too, as Sage: RealField(100)(1/3) == K(1/3))
        q = _in_field(b.parent(), q)
    f = {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv, "==": operator.eq}[op]
    return f(b, q) if rev else f(q, b)


def _python_number(kind, v):
    """float(v) or complex(v), infinite past the doubles, as Sage's."""
    try:
        return kind(v)
    except OverflowError:
        if kind is complex:
            return complex(_python_number(float, v.real()), _python_number(float, v.imag()))
        return -_math.inf if v < 0 else _math.inf


def _in_field(P, v):
    """v in the field P of real or complex numbers; past the range of RDF and CDF its infinity, as Sage."""
    try:
        return P(v)
    except OverflowError:
        return P(_python_number(float if P is _sa().RDF else complex, v))


def _complexified(b):
    """The inexact number b in the complex field of its precision."""
    import _sage_ffmat
    return _sage_ffmat._complexified(b.parent())(b)


def _value(x):
    """The number an element x of a field with an embedding is: an element of QQ, AA or QQbar, whose conversion
    to a field of real or complex numbers is correctly rounded."""
    if x._is_rational():
        return _sa().QQ(x._c[0])
    import _sage_qqbar
    v = _sage_qqbar._convert(x)
    return _sage_qqbar.AA(v) if v._is_real() else v


def _value_hash(x):
    """The hash of an irrational element x of a field with an embedding: of the integer parts of
    64*Re(v) + pi and 64*Im(v) + pi for the number v that x is, so the same in every field that holds v.
    v is algebraic and pi is not: neither is an integer, and enough digits tell the integer part.

    EXAMPLES::

        sage: b = NumberField(x^4 + 1, 'b', embedding=CC(1, 1)).gen(); z = CyclotomicField(8).gen()
        sage: b == z, hash(b) == hash(z), {z: 1}.get(b), hash(z) == hash(z^3), hash(10^400*b) == hash(10^400*z)
        (True, True, 1, False, True)
        sage: e = NumberField(2*x^2 - 4*x + 1, 'e', embedding=1.7).gen(); {QuadraticField(2).gen(): 1}.get(2*e - 2)
        1
    """
    import math
    K = x._K
    c = x._c if _cyclo_order(K) is not None else K._to_user(x._c)  # (in powers of K.gen())
    g = K.__dict__.get("_hash_gen")
    if g is None:
        if _cyclo_order(K) is None:
            K._gen_exact()  # (the embedding may be a rough value: 1.7 for a root of 2*x^2 - 4*x + 1)
        g = K._hash_gen = complex(K._gen_value_mp(_sa().ComplexField(64)))
    try:
        # (floats: the error of each operation, of the generator and of its powers is below 2^-48 of the sum
        # of the absolute values)
        v, size, r = 0j, 0.0, abs(g)
        for a in reversed(c):
            a = float(a)
            v, size = v * g + a, size * r + abs(a)
        e = 64 * size * len(c) * 2.0 ** -48
        p = [math.floor(64 * t + math.pi - e) for t in (v.real, v.imag)]
        if p == [math.floor(64 * t + math.pi + e) for t in (v.real, v.imag)]:
            return hash(tuple(p))
    except (OverflowError, ValueError):
        pass  # (floor of an infinity or a NaN too)
    bits = 128
    while True:
        C, R = _sa().ComplexField(bits), _sa().RealField(bits)
        g, v, size = K._gen_value_mp(C), C(0), R(0)
        r = abs(g)
        for a in reversed(c):
            a = R(a)
            v, size = v * g + a, size * r + abs(a)
        e = 64 * size * len(c) / R(2) ** (bits - 10)
        p = [[(64 * t + R.pi() + s * e).floor() for t in (v.real(), v.imag())] for s in (-1, 1)]
        if p[0] == p[1]:
            return hash(tuple(map(int, p[0])))
        bits *= 2


def _embedded_pair(a, b):
    """The elements a and b of two fields with embeddings in the one that holds the other, else None."""
    c = _embedded_convert(b, a._K)
    if c is not None and _embedded_gen(b._K, a._K) is not None:
        return a, c
    c = _embedded_convert(a, b._K)
    return (c, b) if c is not None and _embedded_gen(a._K, b._K) is not None else None


def _common_pair(a, b):
    """a and b in their common parent where that is neither's: a larger cyclotomic field (_cyclo_pushout), or
    K[x] for a in K and a polynomial b over ZZ or QQ, or b's for a rational a; else None."""
    if type(a._K) is NumberField_absolute and _is_rational_polynomial(b):
        f = a._K[b.variable_name()](b.list())
        return f.parent()(a), f
    if type(a._K) is NumberField_absolute and type(b).__name__ in _RATIONAL_KINDS and a._is_rational() and b.parent().base_ring() in (_sa().ZZ, _sa().QQ):
        # (a rational function times 3 in K, over QQ as Sage; u^2 + K(-2) in QQ[u, v] is over K in Sage, where it
        # factors, so polynomials in several variables and series are refused)
        return _sa().QQ(a._c[0]), b
    r = _cyclo_pushout(a, b)
    return _embedded_pair(a, b) if r is None and isinstance(b, NumberFieldElement) else r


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
    import _sage_qqbar
    return _sage_qqbar._convert(x) == other


def _power(x, e):
    """x^e for a rational e that is no integer, or an e in SR, by the field's embedding or of a rational x;
    None where neither applies."""
    if _is_expression(e):
        return _sa().SR(x) ** e if _nf_embedded(x._K) else None
    if _inexact_number(e):
        # (an integral one is an exact power, a^2.0)
        # (a complex exponent stays one, as Sage)
        if not _nf_embedded(x._K) or not (type(e) is complex or _is_complex(e.parent() if type(e) is not float else None)) and e == int(e):
            return None
        b = _with_inexact(x, type(e)(0) if type(e) in (float, complex) else e.parent()(0), "+")
        return b ** e
    if x._is_rational():
        r = _sa().QQ(x._c[0]) ** _sa().QQ(e)
        return x._K(r) if isinstance(r, (int, _F)) else r
    return _sa().SR(x) ** e if _nf_embedded(x._K) else None


def _is_complex(P):
    return P is not None and _sa()._real_kind(P(1)) is None


def _power_of(b, x):
    """b^x for a number b and an element x, by the field's embedding: in b's field when b is inexact, else in SR
    (2^sqrt(2)); an integral x is an exact power."""
    if x._is_rational() and x._c[0].denominator == 1:
        return b ** int(x._c[0])
    if not _nf_embedded(x._K):
        return NotImplemented
    if _inexact_number(b):
        return b ** _with_inexact(x, type(b)(0) if type(b) in (float, complex) else b.parent()(0), "+")
    return _sa().SR(b) ** _sa().SR(x) if isinstance(b, (int, _F)) else NotImplemented


def _choose_root(K, z):
    """Embed K, just made, at the root of its polynomial nearest to z: a real root when z is a real number, as Sage."""
    sa = _sa()
    given = z if _is_expression(z) else None
    if isinstance(z, NumberFieldElement) and _nf_embedded(z._K):
        z = _value(z)
    elif _is_expression(z):
        try:
            z = sa.QQbar(z)
        except (TypeError, NotImplementedError):
            z = sa.CC(z)
    # (I and 2*I + 1 are numbers of Q(i), not names of a root)
    named = given is not None and "." not in str(given) and not (_is_algebraic(z) and not z._is_real() and z.real() in sa.QQ and z.imag() in sa.QQ)
    if isinstance(z, bool) or not (isinstance(z, (int, _F)) or _is_algebraic(z) or _inexact_number(z)):
        raise TypeError("an embedding is given by a real or complex number near the generator's value, not %r" % (z,))
    real = isinstance(z, (int, _F, float)) or z.parent() is sa.AA or not isinstance(z, complex) and not hasattr(type(z), "conjugate")
    roots = K.polynomial().roots(sa.AA if real else sa.QQbar, multiplicities=False)
    if not roots:
        raise ValueError("%s has no real root for the embedding" % (K.polynomial(),))
    root = _nearest(roots, z)
    if named and not (_is_algebraic(z) and z == root):
        # (an exact expression names the root itself: sqrt(6) is not near sqrt(7), as Sage)
        raise ValueError("%s is not a root of %s" % (given, K.polynomial()))
    K._emb, K._root, K._chosen = str(root), root, True
    # (two roots can print alike: the exact one tells them apart)
    K._emb_twin = sum(1 for r in roots[:roots.index(root)] if str(r) == K._emb)


def _nearest(roots, z):
    """The root nearest to z, a number itself among them first; of two at one distance the first (Sage: the smaller)."""
    if _is_algebraic(z):
        for r in roots:
            if r == z:
                return r
    p = 200
    while True:
        # (two distances that agree to p - 20 bits are told apart by more bits; at 6400, they are one)
        C = _sa().ComplexField(p)
        w = C(z)
        near = sorted(((abs(C(r) - w), i) for i, r in enumerate(roots)), key=lambda t: t[0])
        if len(near) == 1 or p >= 6400 or near[1][0] - near[0][0] > (abs(w) + near[1][0] + 1) * _sa().RealField(p)(2) ** (20 - p):
            break
        p *= 2
    if len(near) > 1 and p >= 6400:
        near = [t for t in near if t[0] - near[0][0] <= (abs(w) + near[1][0] + 1) * _sa().RealField(p)(2) ** (20 - p)]
        return roots[min(i for _, i in near)]
    return roots[near[0][1]]


def _side(K):
    """1 when the generator of the quadratic field K is the larger, or the upper, root of its polynomial by the
    field's embedding (and without one), else -1; exactly."""
    if K._emb is None and _cyclo_order(K) is None:
        return 1
    p = _F(K._uf[1]) / _F(K._uf[2])
    r = K.__dict__.get("_root")
    if r is None:
        if p == 0 and K._emb is not None:
            return -1 if str(K._emb).lstrip().startswith("-") else 1
        if K._emb is None:
            return 1  # (zeta_3, zeta_4 and zeta_6 are above the real axis)
        r = K._gen_exact()
    v = r + _sa().QQ(p / 2)
    v = v if v._is_real() else v.imag()
    return 1 if _sa().AA(v) > 0 else -1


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
    s = _side(K)  # (d times the generator, d > 0, is (-h1 +- sqrt(D))/2)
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
    """Whether the elements x and y of two fields with embeddings, one of which holds the other, are one complex
    number, exactly."""
    if x._is_rational() or y._is_rational():
        return x._is_rational() and y._is_rational() and x._c[0] == y._c[0]
    if _cyclo_order(x._K) and _cyclo_order(y._K):
        return x == y
    s, t = _quadratic_parts(x), _quadratic_parts(y)
    if s is None:
        x, y, s, t = y, x, t, s
    if s is None or (t is None and not _cyclo_order(y._K)):
        ab = _embedded_pair(x, y)
        return ab is not None and ab[0] == ab[1]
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


def _embedded_convert(x, K):
    """x, an element of another field, in the number field K when both fields
    are embedded in the complex numbers, one contains the other, and x's value
    is in K; else None.  For quadratic and cyclotomic fields (those that come
    with an embedding here), exactly.

    EXAMPLES::

        sage: K.<a> = QuadraticField(5); J.<b> = QuadraticField(5, 'b', embedding=-2.2)
        sage: a in J, J(a), a == -b, J(a) == a, QuadraticField(2).gen() in K, QuadraticField(2)(1) in K
        (True, -b, True, True, False, False)
        sage: C.<z> = CyclotomicField(5); C(a), C(b) + C(a), K(z + 1/z), z in K, a in C
        (-2*z^3 - 2*z^2 - 1, 0, 1/2*a - 1/2, False, True)
        sage: Q.<q> = QuadraticField(20); Q(a), K(q), i in QuadraticField(-1, 'i', embedding=-I)
        (1/2*q, 2*a, True)
    """
    L = x._K
    if not (_nf_embedded(K) and _nf_embedded(L)):
        return None
    g = _embedded_gen(L, K)
    if g is not None:
        r = K(0)
        for c in reversed(x.list()):
            r = r * g + c
        return r
    g = _embedded_gen(K, L) if K._n == 2 else None
    if g is None:
        return None
    # (K is quadratic inside L: x = u + v g, v from a coordinate where g has one)
    xs, gs = x.list(), g.list()
    j = next(j for j in range(1, len(gs)) if gs[j])
    v = xs[j] / gs[j]
    if any(a != v * b for a, b in zip(xs[1:], gs[1:])):
        return None
    return K([xs[0] - v * gs[0], v])


def _embedded_gen(L, K):
    """The generator of the field L in K, both embedded; None when it is not
    in K."""
    m, n = _cyclo_order(L), _cyclo_order(K)
    if m and n or K._n % L._n:
        return None
    known = K.__dict__.setdefault("_embedded_gens", {})
    if L not in known:
        known[L] = _find_gen(L, K, n) if L._n == 2 and (n or K._n == 2) else _gen_among_roots(L, K)
    return known[L]


def _gen_among_roots(L, K):
    """The generator of L in K as a root there of its polynomial, the one of the same complex number."""
    if L._n * K._n > 100:
        if _not_inside(L, K):
            return None
        raise NotImplementedError("the inclusion of %r in %r is not available in sagebrush yet" % (L, K))
    try:
        return K(_sa().QQbar(L.gen()))
    except (TypeError, ValueError):
        return None


def _not_inside(L, K):
    """Whether a small prime shows that L is not isomorphic to a subfield of K: the residue degree of a prime of K is a
    multiple of that of the prime of L below it, and each prime of L has one of K above it.  (For primes modulo which both polynomials are squarefree, of the
    same degree and with integral coefficients, the degrees of the factors are the residue degrees.)"""
    sa = _sa()

    def degrees(M, p):
        f = [_F(c) for c in M._uf]
        if any(c.denominator % p == 0 for c in f) or f[-1].numerator % p == 0:
            return None
        F = sa.PolynomialRing(sa.GF(p), "x")([c.numerator * pow(c.denominator, -1, p) for c in f]).factor()
        return None if any(e > 1 for _, e in F) else {g.degree() for g, _ in F}
    for p in sa.primes(1200):
        k = degrees(K, p)
        l = k and degrees(L, p)
        if l and (any(all(b % a for a in l) for b in k) or any(all(b % a for b in k) for a in l)):
            return True
    return False


def _root(L):
    """(t, sign, D): the generator of the quadratic field L is t + sign sqrt(D)/2, sqrt(D) > 0 or on the upper half
    of the imaginary axis."""
    q, p, c = [_F(c) for c in L._uf]
    q, p = q / c, p / c
    return -p / 2, _side(L), p * p - 4 * q


def _square_root(q):
    """The positive square root of the positive fraction q when it is rational, else None."""
    import math
    r = _F(math.isqrt(q.numerator), math.isqrt(q.denominator))
    return r if r * r == q else None


def _find_gen(L, K, n):
    t, sign, D = _root(L)
    if not n:
        u, s, E = _root(K)
        r = _square_root(D / E) if D / E > 0 else None
        # (sqrt(D) = r sqrt(E), and sqrt(E)/2 = s (the generator of K - u))
        return None if r is None else K([t - sign * s * r * u, sign * s * r])
    # the least d of D's sign dividing n with D/d a square is the discriminant of L, and sqrt(d) is its Gauss sum
    for e in range(3, n + 1):
        d = e if D > 0 else -e
        if n % e == 0 and d % 4 < 2:
            r = _square_root(D / d)
            if r is not None:
                break
    else:
        return None
    c = [_F(0)] * n
    for k in range(1, e):
        c[k * (n // e)] = sign * r / 2 * int(_sa().kronecker_symbol(d, k))
    c[0] = t
    return K(c)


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
        return _sa().floor(_sa().SR(self) if self._K._n == 2 else _value(self))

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
            raise TypeError("%r has no numerical value: %r has no embedding here" % (self, self.parent()))
        return _sa().n(_sa().QQ(self._rational_()), prec=prec, digits=digits)

    numerical_approx = n

    def abs(self):
        """The absolute value: in a field embedded in the real numbers an element of the field, elsewhere (of
        a rational element) in RR.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (1 - a).abs(), CyclotomicField(5)(-2).abs()
            (a - 1, 2.00000000000000)
        """
        K = self.parent()
        if isinstance(self, NumberFieldElement) and _cyclo_order(K) is None and _nf_embedded(K) and _nf_real(K):
            return abs(self)
        v = abs(self).n()
        return v.real() if v.parent() is _sa().CC else v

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
        if n is None and not any(K._uf[1:-1]) and _nf_real(K):
            # (x^m - q: the real root is q^(1/m) or its opposite)
            q, m = _F(-K._uf[0], K._uf[-1]), K._n
            r = _expr(abs(q)) ** _F(1, m)
            r = -r if K._gen_value().real < 0 else r
            s = _expr(0)
            for k, c in enumerate(K._to_user(self._c)):
                if c:
                    s = s + _expr(c) * r ** k
            return s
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
        if t is None and _nf_embedded(self._K) and _nf_real(self._K):
            v = _value(self)
            return (v > 0) - (v < 0)
        if t is None or t[2] < 0:
            raise TypeError("sign not well defined for %r" % (self,))
        p, q, D = t
        if p == 0 or (p > 0) == (q > 0):
            return 1 if q > 0 else -1
        return 1 if (p * p > q * q * D) == (p > 0) else -1

    def _number(self, f, what):
        """f of the number the element is, by its field's embedding; without one only of a rational element."""
        if self._is_rational() or type(self._K) is not NumberField_absolute or not _nf_embedded(self._K) or f is int:
            if self._is_rational() and f in (float, complex):
                return _python_number(f, _sa().QQ(self._rational_()))
            return _RationalValue._number(self, f, what)
        return _python_number(f, _value(self)) if f in (float, complex) else f(_value(self))

    def n(self, prec=None, digits=None, algorithm=None):
        """The numerical value, by the field's embedding (without one, of a rational element), correctly rounded.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); a.n(), (a/3).n(100), CyclotomicField(5).gen().n(digits=5)
            (1.41421356237310, 0.47140452079103168293389624140, 0.30902 + 0.95106*I)
        """
        if not _nf_embedded(self._K):
            return _RationalValue.n(self, prec, digits, algorithm)
        v = _value(self)
        # (RR holds what a double doesn't)
        v = (_sa().RR if _nf_real(self._K) or self._is_rational() else _sa().CC)(v) if prec is digits is None else _sa().n(v, prec=prec, digits=digits)
        # (complex in a complex field, whatever the element, as Sage)
        return v if _nf_real(self._K) else _complexified(v)

    numerical_approx = n

    def __abs__(self):
        """The absolute value: exact in a real field, in RR for an element of a complex field of degree over 2.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); abs(1 - a), abs(CyclotomicField(5).gen() + 1)
            (a - 1, 1.61803398874989)
        """
        K = self._K
        if type(K) is NumberField_absolute and K._n == 2 and _nf_embedded(K) and not _nf_real(K) and not self._is_rational():
            # (the root of the norm: abs(I) is 1, abs(1 + I) is sqrt(2))
            return _sa().sqrt(_sa().QQ(self.norm()))
        if type(K) is not NumberField_absolute or self._is_rational() or K._n == 2 or not _nf_embedded(K) or _nf_real(K):
            return _RationalValue.__abs__(self)
        return _sa().RR(abs(_value(self)))

    def _order(self, other, op):
        """self op other for "<", "<=", ">", ">=": the order of the real numbers they are.  (Sage orders
        the elements of other fields arbitrarily: refused, unless both are rational.)"""
        import operator
        if type(self._K) is not NumberField_absolute:
            return NotImplemented
        f = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge}[op]
        if type(other) is complex:
            return NotImplemented
        if _inexact_number(other):
            if not _nf_embedded(self._K):
                return NotImplemented
            v = _value(self)
            if type(other) is float:
                return f(_python_number(float, v), other)
            # (in other's field, as ==; complex when this one is)
            P = other.parent()
            if not _nf_real(self._K):
                other = _complexified(other)
                P = other.parent()
            return f(_in_field(P, v), other)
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
        """A square root: in the field for the square of a rational number, in a quadratic field for r^2 D and,
        in a real one, for any square; else symbolic, by the embedding.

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
        if K._n == 2 and _nf_embedded(K) and _nf_real(K):
            r = self.is_square(root=True)[1]
            if r is not None:
                return abs(r)
        from _sage_expr import _expr
        return _expr(self).sqrt()
