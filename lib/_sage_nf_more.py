"""What an element of a number field does beyond +, -, *, / and printing in its own field, loaded on first use
(lib/_sage_nf.py's _more): as the number it is (float, order, rounding, gcd, the symbolic form), beside operands
of other rings (inexact numbers, SR, AA, QQbar, polynomials, other cyclotomic fields), and the maps between
cyclotomic fields.  Values, errors and printing are the same whenever this loads."""
import math as _math
from fractions import Fraction as _F

from _sage_poly import hash_key
from _sage_nf import (NumberField_absolute, NumberFieldElement, CyclotomicField, _RationalValue, _cyclo_maps, _cyclo_order, _cyclo_power, _is_tower_field,
                      _cyclotomic, _cyclotomic_coordinates, _inexact_number, _is_algebraic, _is_expression, _is_rational_polynomial,
                      _nf_embedded, _real_order, _prime_divisors, _refuse_inexact, _sa)


def _residue_action(K, scalar, divide=False):
    # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §1
    from _sage_ff import IntegerMod, FiniteFieldElement
    if type(K) is not NumberField_absolute or not isinstance(scalar, (IntegerMod, FiniteFieldElement)):
        return None
    F = scalar.parent()
    if not F.is_field() or _nf_embedded(K):
        raise TypeError("no finite scalar action on this coefficient field")

    def reduce_q(q):
        q = _F(q)
        return F(q.numerator) / F(q.denominator)

    R = F[K.variable_name()]
    f = R([reduce_q(c) for c in K.polynomial().monic().list()])
    if getattr(F, "_is_gf", False) and f.is_irreducible():
        raise TypeError("the finite field has no quotient action on this module")
    Q = R.quotient(f, K.variable_name())
    factor = ~scalar if divide else scalar

    def scale(c):
        return Q(R([reduce_q(q) * factor for q in c.list()]))

    return Q, scale


def _module_residue_action(K, scalar, divide, matrix):
    # rewritten from public sources: Sage 10.10 printed answers
    from _sage_ff import Polynomial_ff
    from _sage_series import Series, PowerSeriesRing, LaurentSeriesRing
    F = scalar.base_ring()
    Q, reduce = _residue_action(K, F(1))
    if isinstance(scalar, Series):
        if divide:
            scalar = ~scalar
        R = scalar.parent()
        build = LaurentSeriesRing if R._laurent or divide and matrix else PowerSeriesRing
        P = build(Q, R._name, R._dp, sparse=R._sparse)
        def scale(c):
            v = reduce(c)
            return Series(P, scalar._v, [v * Q(k) for k in scalar._c], scalar._prec)
    elif isinstance(scalar, Polynomial_ff):
        if divide:
            raise TypeError("no division by a finite polynomial in this module")
        P = Q[scalar.variable_name()]
        def scale(c):
            v = reduce(c)
            return P([v * Q(k) for k in scalar.list()])
    else:
        if divide:
            if matrix or not scalar.is_constant():
                raise TypeError("no polynomial quotient in this module")
            scalar = scalar.parent()(~scalar.constant_coefficient())
        P = scalar.parent().change_ring(Q)
        def scale(c):
            v = reduce(c)
            return P({e: v * Q(k) for e, k in scalar.dict().items()})
    return P, scale


def _with_inexact(a, b, op, rev=False):
    # rewritten from public sources: Sage 10.10 printed answers, IEEE 754-2019 §4.3
    import operator
    from _sage_matrix import _inexact_parent
    from _sage_nf_numeric import meeting_field
    from _sage_ffmat import _complexified
    B = _inexact_parent(b)
    if B is None:
        return NotImplemented
    P = meeting_field(a._K, B)
    if P is None:
        return _refuse_inexact(a, b, op, rev)
    # (the element is rounded once, then the operation is P's, or Python's for its own numbers)
    if type(b) is complex or type(b) is float and P is _sa().RDF:
        P = type(b)
    x, y = P(_algebraic(a)), P(b)
    if rev:
        x, y = y, x
    if op == "//" and not isinstance(P, type) and _complexified(P) is P:
        op = "/"  # (a complex field's quotient is its floor too, as in Sage)
    return {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv,
            "//": operator.floordiv, "%": operator.mod}[op](x, y)


def _value_beside(a, b):
    """The value of the element a of an embedded field in the field of the inexact number b (RDF for a Python
    float), or in the complex field of its precision where a's field is not real."""
    from _sage_matrix import _inexact_parent
    from _sage_nf_numeric import _target
    F = _target(a._K, _inexact_parent(b))
    return F(_algebraic(a))


def _is_complex_number(b):
    import _sage_ffmat
    return type(b) is complex or type(b) is not float and _sage_ffmat._complexified(b.parent()) is b.parent()


def _algebraic(x):
    """The element x of an embedded field as an element of QQbar."""
    import _sage_qqbar
    return _sage_qqbar._convert(x)


def _floor_beside(x, o, op, rev):
    """x // o or x % o (o first when rev) beside one of NumPy's floats o, by the embedding of x's field (as for AA and
    QQbar; _with_inexact serves Python's and Sage's own numbers); else NotImplemented."""
    if isinstance(o, (int, _F, NumberFieldElement)) or not isinstance(x, NumberFieldElement) or not _nf_embedded(x._K):
        return NotImplemented
    import _sage_qqbar
    return _sage_qqbar._floor_beside(_algebraic(x), o, op, rev, _nf_real(x._K))


def _embedded_image(x, K):
    """The element of the number field K that is the same complex number as x, an element of another field, when
    x's field lies in K by the two embeddings; None otherwise.

    EXAMPLES::

        sage: K.<a> = QuadraticField(2); L.<b> = QuadraticField(8); M.<c> = QuadraticField(2, embedding=-1)
        sage: a + b, b + a, b == 2*a, a == -c, a == c, a + CyclotomicField(8).gen()
        (3*a, 3/2*b, True, True, False, -zeta8^3 + 2*zeta8)
    """
    S = x._K
    if S._embedding_key == ("rational", 0):
        return K(x._c[0])
    y = _changed(x, K)
    if y is not None:
        return y
    if not (type(S) is type(K) is NumberField_absolute and _nf_embedded(S) and _nf_embedded(K)):
        return None
    images = K.__dict__.setdefault("_images", {})
    if S not in images:
        import _sage_series_coerce
        images[S] = _sage_series_coerce._generator_image(S, K)
    g = images[S]
    if g is None:
        return None
    r = K(0)
    for c in reversed(S._to_user(x._c)):
        r = r * g + K(c)
    return r


def _changed(x, K):
    """x, of a field that change_generator made, in K: the field at the start of its chain of changes, or another field
    of a chain from there; else None.

    EXAMPLES::

        sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^3 - 2); J.<t> = K.change_generator(a + 1)[0]
        sage: N.<u> = J.change_generator(t^2)[0]; N, u == (a + 1)^2, u in K, K(u), N(a), J(u)
        (Number Field in u with defining polynomial x^3 - 3*x^2 - 9*x - 9 with u = a^2 + 2*a + 1, True, True, a^2 + 2*a + 1, -1/6*u^2 + u + 1/2, t^2)
        sage: u + t, t + u, u + a
        (-1/6*u^2 + 2*u + 3/2, t^2 + t, a^2 + 3*a + 1)
    """
    F = x._K._into_field
    G = getattr(K, "_into_field", None)
    if F is None or not (F[0] is K or G is not None and G[0] is F[0]):
        return None
    return K(x._K.coerce_embedding()(x))


def _chained(S, K):
    """Whether _changed takes S into the number field K or, for a relative one, into the absolute field under it::

        sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 - 2); T.<b> = K.extension(x^2 - 3)
        sage: J.<t> = K.change_generator(a + 1)[0]; N.<u> = J.change_generator(t - 1)[0]
        sage: b + u, vector([t, u, a]), T.has_coerce_map_from(N), N.has_coerce_map_from(K)
        (b + a, (a + 1, a, a), True, False)
    """
    if getattr(S, "_into_field", None) is None:
        return False
    while _is_tower_field(K):
        K = K.base_field()
    return S is not K and _changed(S.gen(), K) is not None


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
    """A hash of the number x, the same in every field with an embedding that holds it."""
    t = _quadratic_parts(x) if _cyclo_order(x._K) is None else None
    if t is not None:
        p, q, D = t
        return hash((p, q * q * D, q > 0))
    if _cyclo_order(x._K) is not None:
        return _cyclo_hash(*_cyclo_normalized(x))
    n = x._K._n
    p = _F(x.trace()) / n
    y = x - p
    s = y * y
    if s._is_rational():
        # (as in a quadratic field: x = p +- sqrt(D))
        z = _algebraic(y)
        D = _F(s._c[0])
        return hash((p, D, (z if D > 0 else z.imag()) > 0))
    # (traces over the degree do not depend on the field)
    return hash((p, _F(s.trace()) / n + p * p))


def _cyclo_hash(n, c):
    """_embedded_hash of the element of Q(zeta_n) with coordinates c, for the least such n."""
    import math
    # (the trace of a primitive m-th root of unity over the degree: mu(m)/phi(m))
    means = {}
    for g in range(1, n + 1):
        if n % g == 0:
            ps = _prime_divisors(n // g)
            r = n // g
            for p in ps:
                r = r // p * (p - 1)
            means[g] = _F(0 if any(n // g % (p * p) == 0 for p in ps) else (-1) ** len(ps), r)
    mean = lambda c: sum((a * means[math.gcd(k, n)] for k, a in enumerate(c) if a), _F(0))
    t = mean(c)
    y, M = _over_denominator([c[0] - t, *c[1:]])
    terms = [(k, a) for k, a in enumerate(y) if a]
    # (the square of y, by one product of integers: a coefficient takes b bits)
    b = 2 * max(abs(a) for k, a in terms).bit_length() + n.bit_length() + 2
    v = sum(a << b * k for k, a in terms) ** 2
    square = [0] * n
    for k in range(2 * len(y)):
        r = v & (1 << b) - 1
        if r >> b - 1:
            r -= 1 << b
        v = v - r >> b
        square[k % n] += r
    D = mean(square)
    q = [(k, a) for k, a in enumerate(square) if a]
    if D.denominator == 1 and not any(_cyclo_fold(q + [(0, -int(D))], n)):
        # (x = t +- sqrt(D), as in a quadratic field)
        m = max(abs(a) for k, a in terms)
        D /= M * M
        f = math.cos if D > 0 else math.sin
        return hash((t, D, sum(a / m * f(2 * math.pi * k / n) for k, a in terms) > 0))
    return hash((t, D / (M * M) + t * t))


def _common_pair(a, b):
    """a and b in their common parent where that is neither's or b's: a larger cyclotomic field (_cyclo_pushout), or
    K[x] for a in K and a polynomial b over ZZ or QQ, or b's for a rational a; else None."""
    if type(a._K) is NumberField_absolute and _is_rational_polynomial(b):
        f = a._K[b.variable_name()](b.list())
        return f.parent()(a), f
    if type(a._K) is NumberField_absolute and type(b).__name__ == "FractionFieldElement" and a._is_rational() and b.parent().base_ring() in (_sa().ZZ, _sa().QQ):
        # (a rational function of one variable times 3 in K, over QQ as Sage; one of several variables answers
        # itself, over K; series are refused)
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


def _power(x, e):
    sa = _sa()
    if _is_expression(e):
        try:
            v = e.pyobject()
        except TypeError:
            v = None
        if isinstance(v, (int, _F)) and _F(v).denominator == 1:
            return x ** int(v)
        return sa.SR(x) ** e
    if x._is_rational():
        q = x._rational_()
        if q < 0 and e.denominator == 2:
            root = _rational_root(-q)
            if root is not None:
                if not _nf_embedded(x._K):
                    raise TypeError("a complex embedding is required for this root")
                y = sa.I * sa.QQ(root)
                try:
                    return x._K(y) ** int(e.numerator)
                except (TypeError, ValueError):
                    return y ** int(e.numerator)  # (outside the field: Sage 10.10 raises ValueError)
        y = sa.QQ(q) ** e
        return x._K(y) if isinstance(y, (int, _F)) else y
    if not _nf_embedded(x._K):
        raise TypeError("an embedding into RR or CC must be specified")
    return sa.SR(x) ** e


def _imaginary_unit(K):
    """The element of the field K that is I by its embedding, or None.

    EXAMPLES::

        sage: C = CyclotomicField(8); C(-1)^(1/2), C(-4)^C(3/2), QuadraticField(-1, 'i')(-1)^(1/2), CyclotomicField(5)(-1)^(1/2)
        (zeta8^2, -8*zeta8^2, i, I)
    """
    n = _cyclo_order(K)
    if n is not None:
        return K.gen() ** (n // 4 * (_cyclo_power(K) % 4)) if n % 4 == 0 else None
    if not _nf_embedded(K) or K._n % 2 or _nf_real(K):
        return None
    r = K(-1).is_square(root=True)[1]
    return r if r is None or _algebraic(r).imag() > 0 else -r


def _nf_real(K):
    n = _cyclo_order(K)
    return n <= 2 if n else _real_order(K)


def _side(K):
    """1 or -1: whether the generator of the quadratic field K is the larger (or upper) of the two roots of its
    polynomial, by the embedding.  Without one it is the root that the order of the elements takes: the
    larger, or for a negative leading coefficient the smaller, as in Sage.

    EXAMPLES::

        sage: x = polygen(QQ, 'x'); u = NumberField(-x^2 + 2, 'u').gen(); u < 0, u.floor(), (u^2).sqrt()
        (True, -2, -u)
        sage: h = QuadraticField(2, 'h', embedding=-1).gen(); h.floor(), polygen(RR, 's')(h)
        (-2, -1.41421356237309)
    """
    s = K.__dict__.get("_root_side")
    if s is None:
        # (the field's roots go up by real part, then by imaginary part: the second is the larger or the upper one)
        if K._embedding_key is not None:
            s = 1 if K._embedding_key[1] else -1
        elif _cyclo_order(K) is not None:
            s = 1
        elif K._emb is not None:
            s = 1 if K._chosen_root() == K._algebraic_roots()[1] else -1
        else:
            s = -1 if K._uf[-1] < 0 else 1
        K._root_side = s
    return s


def _quadratic_parts(x):
    """(p, q, D), p and q rational, with the element x of a quadratic field p + q sqrt(D), where sqrt(D) is
    positive or i times a positive number, by the field's embedding (without one, by _side); None for
    another field.  D is not reduced."""
    K = x._K
    if K._n != 2:
        return None
    h0, h1 = int(K._f[0]), int(K._f[1])
    D = h1 * h1 - 4 * h0
    s = _side(K)
    if h1 == 0:
        # (sqrt(-h0) as it is)
        return x._c[0], x._c[1] * s, -h0
    return x._c[0] - x._c[1] * h1 / 2, x._c[1] * s / 2, D


def _hash(x):
    """The hash of an irrational element x: equal elements of different cyclotomic fields hash alike, by their
    coordinates in the smallest cyclotomic field holding them (Sage's zeta9^3 and zeta3 are equal with different
    hashes, audit B1356), and a + b*i as the built-in a + b*I it equals (I in {j} for j^2 = -1, as in Sage)."""
    if hasattr(x._K, "_cyclotomic_order") and (_cyclo_order(x._K) is None or not _nf_embedded(x._K)):
        return hash(_cyclotomic_coordinates(x))  # (Magma mode's cyclotomic fields, and those without a place)
    K, c = x._K, x._c
    n = _cyclo_order(K)
    if n is not None:
        n, c = _cyclo_normalized(x)
        if n != 4:
            return _embedded_hash(x)
        a, b = c
    else:
        if not _nf_embedded(K):
            return hash(tuple([hash_key(z) for z in c]))
        if K._n != 2:
            return _embedded_hash(x)
        a, b, D = _quadratic_parts(x)
        r = _rational_root(-D) if D < 0 else None
        if r is None:
            return _embedded_hash(x)
        b = b * r
    # (that of QQbar's elements, by the minimal polynomial x^2 - 2 a x + a^2 + b^2 and the sign of b; the symbolic
    # a + b*I has it too)
    t, m = _F(-2 * a), _F(a * a + b * b)
    d = _math.lcm(t.denominator, m.denominator)
    return hash(("QQbar", (int(m * d), int(t * d), d), b > 0))


def _cyclotomic_root(K, c):
    """A square root of the rational number c in the cyclotomic field K, or None: QQ(sqrt(c)) of discriminant D is
    in QQ(zeta_n) just when D divides n, and then sqrt(D) is a Gauss sum (Washington, Introduction to Cyclotomic
    Fields, chapters 3 and 4).

    EXAMPLES::

        sage: K.<z> = CyclotomicField(24); [K(c).is_square() for c in (2, -2, 3, -3, 6, 1/6, 5, 0)]
        [True, True, True, True, True, True, False, True]
        sage: all(K(c).sqrt()^2 == c for c in (2, -2, 3, -3, 6, 1/6))
        True
    """
    n = _cyclo_order(K)
    D, f = _discriminant(c)
    if n % abs(D):
        return None
    w = K.gen() ** (n // abs(D))
    r, p, kronecker = K(0), K(1), _sa().kronecker
    for a in range(abs(D)):
        r, p = r + int(kronecker(D, a)) * p, p * w
    r = r * K(f)
    if r * r != K(c):
        raise ArithmeticError("a Gauss sum fails")
    return r


# The largest order of a cyclotomic field in which a constant of SR is computed.
_MAX_EXPRESSION_ORDER = 1000


def _discriminant(b):
    """(D, f) with sqrt(b) = f*sqrt(D) for a rational b, D the discriminant of QQ(sqrt(b))."""
    b = _F(b)
    m = b.numerator * b.denominator
    s = int(_sa().squarefree_part(m))
    f = _F(_sa().isqrt(m // s), b.denominator)
    return (s, f) if s % 4 == 1 else (4 * s, f / 2)


def _circle(t):
    """q for the angle 2*pi*q, else None."""
    from _sage_expr import Expression, pi
    q = Expression(t) / (2 * pi)
    return _F(q.pyobject()) if q._s.startswith("n") else None


def _expression_order(e):
    """An n such that the constant e of SR is in QQ(zeta_n), for an e made by +, * and integer powers from
    rationals, square roots of rationals, I, e^(2/7*I*pi), cos(2/7*pi) and sin(2/7*pi); 0 for any other e, and past _MAX_EXPRESSION_ORDER."""
    from math import lcm
    from _sage_expr import Expression
    from _sage_qqbar import _turns
    op = e._op()
    tag, args = op[0], op[1:]
    if e._s.startswith("n"):
        return 1
    if tag == "complex":
        return 4
    n = 0
    if tag == "pow":
        q = _turns(e)
        b, k = Expression(args[0]), Expression(args[1])
        if q is not None:
            n = q.denominator
        elif k._s.startswith("n"):
            k = _F(k.pyobject())
            if k.denominator == 1:
                n = _expression_order(b)
            elif k.denominator == 2 and b._s.startswith("n") and max(abs(_F(b.pyobject()).numerator), _F(b.pyobject()).denominator) <= _MAX_EXPRESSION_ORDER ** 2:
                n = abs(_discriminant(b.pyobject())[0])
    elif tag in ("fun:cos", "fun:sin"):
        q = _circle(args[0])
        n = 0 if q is None else lcm(q.denominator, 4)
    elif tag in ("add", "mul"):
        n = lcm(*(_expression_order(Expression(t)) for t in args))
    return n if n <= _MAX_EXPRESSION_ORDER else 0


def _in_cyclotomic(e, K):
    """The constant e of SR in the cyclotomic field K, whose order is a multiple of _expression_order(e)."""
    from _sage_expr import Expression
    from _sage_qqbar import _turns
    op = e._op()
    tag, args = op[0], op[1:]
    n = _cyclo_order(K)

    step = pow(_cyclo_power(K), -1, n)

    def roots(terms):  # the sum of c e^(2 pi I q), for q in (1/n) ZZ
        return K._element_class(K, [_F(c) for c in _cyclo_fold([(int(q * n) * step % n, c) for q, c in terms], n)])

    def zeta(q):
        return roots([(q, 1)])
    if e._s.startswith("n"):
        return K(e.pyobject())
    if tag == "complex":
        a, b = (_F(v) for v in e._s[1:].split(";")[:2])
        return K(a) + K(b) * zeta(_F(1, 4))
    if tag == "pow":
        q = _turns(e)
        if q is not None:
            return zeta(q)
        b, k = Expression(args[0]), _F(Expression(args[1]).pyobject())
        if k.denominator == 1:
            return _in_cyclotomic(b, K) ** int(k)
        # (Gauss: the sum of (D/a) e^(2 pi I a/|D|) is sqrt(D), the positive one or I times it)
        D, f = _discriminant(b.pyobject())
        r = K(1) if D == 1 else roots([(_F(a, abs(D)), int(_sa().kronecker(D, a))) for a in range(1, abs(D))])
        return (r * K(f)) ** k.numerator
    if tag in ("fun:cos", "fun:sin"):
        z = zeta(_circle(args[0]))
        return (z + 1 / z) / 2 if tag == "fun:cos" else (z - 1 / z) / 2 * -zeta(_F(1, 4))
    r = [_in_cyclotomic(Expression(t), K) for t in args]
    y = r[0]
    for t in r[1:]:
        y = y + t if tag == "add" else y * t
    return y


def _from_expression(e, K):
    """The constant e of SR in the quadratic or cyclotomic field K, by its embedding (sqrt(2) in QuadraticField(2)
    is the generator, as Sage); None when e has no value by this route, TypeError when e is not in K."""
    if e._s.startswith("n"):
        return K(e.pyobject())
    n = _cyclo_order(K)
    from math import lcm
    m = lcm(n or 0, _expression_order(e) if n else 0)
    if m and (m == n or m <= _MAX_EXPRESSION_ORDER):
        y = _in_cyclotomic(e, K if m == n else CyclotomicField(m))
        y = _cyclo_convert(y, K)
        if y is None:
            raise TypeError("unable to convert %r to %r" % (e, K))
        return y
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
    from _sage_order import field_order, operator
    return field_order(x, y, operator.eq)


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


def _cyclo_embed(m, c, K, power):
    n = _cyclo_order(K)
    if n % m == 0:
        stride, alternate = n // m, False
    elif n % 2 and (2 * n) % m == 0:
        stride, alternate = ((n + 1) // 2) * (2 * n // m), True
    else:
        raise TypeError("the cyclotomic generator has no compatible image")
    # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra VI §3
    # Without compatible places, explicit conversion reads the formal
    # coordinates. With places, invert the target's generator exponent.
    if power is not None:
        stride = stride * power * pow(_cyclo_power(K), -1, n) % n
    terms = [(j * stride % n, -a if alternate and j % 2 else a)
             for j, a in enumerate(c) if a]
    return K._from_model(_cyclo_fold(terms, n))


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


def _cyclo_normalized(x):
    """Minimal conductor and coefficients in the standard primitive root."""
    n, c = _cyclo_lowest(_cyclo_order(x._K), x._c)
    power = _cyclo_power(x._K)
    if power != 1:
        c = tuple(_cyclo_fold([(k * power % n, a) for k, a in enumerate(c) if a], n))
    return n, c


def _cyclo_convert(x, K):
    """x of a cyclotomic field in the cyclotomic field K, when it is an element of K (zeta9^3 of
    Q(zeta_3)); None when it isn't, or either field isn't cyclotomic."""
    m, n = _cyclo_order(x._K), _cyclo_order(K)
    if not (m and n):
        return None
    if x._K is K:
        return x
    power = _cyclo_power(x._K) if _nf_embedded(x._K) and _nf_embedded(K) else None
    if power is None and n % m:
        # Without places only formal generator powers identify roots
        # in a smaller order. There is no numerical choice of root.
        if m % n or x ** (2 * n if n % 2 else n) != 1:
            return None
    if (2 * n if n % 2 else n) % m == 0:
        return _cyclo_embed(m, x._c, K, power)
    d, c = _cyclo_lowest(m, x._c)
    return _cyclo_embed(d, c, K, power) if n % d == 0 else None


def _embedded_convert(x, K):
    """x, an element of another field, in the number field K when both fields
    are embedded in the complex numbers, one contains the other, and x's value
    is in K; else None.  For the fields of _embedded_image, exactly.

    EXAMPLES::

        sage: K.<a> = QuadraticField(5); J.<b> = QuadraticField(5, 'b', embedding=-2.2)
        sage: a in J, J(a), a == -b, J(a) == a, QuadraticField(2).gen() in K, QuadraticField(2)(1) in K
        (True, -b, True, True, False, False)
        sage: C.<z> = CyclotomicField(5); C(a), C(b) + C(a), K(z + 1/z), z in K, a in C
        (-2*z^3 - 2*z^2 - 1, 0, 1/2*a - 1/2, False, True)
        sage: Q.<q> = QuadraticField(20); Q(a), K(q), i in QuadraticField(-1, 'i', embedding=-I)
        (1/2*q, 2*a, True)
        sage: x = polygen(QQ, 'x'); S.<s> = NumberField(x^6 - 2, embedding=1); T.<t> = NumberField(x^3 - 2, embedding=1)
        sage: T(s^2 + 1), s^2 in T, s in T, CyclotomicField(8)(s^3)
        (t + 1, True, False, -zeta8^3 + zeta8)
    """
    y = _embedded_image(x, K)
    if y is not None:
        return y
    g = _embedded_image(K.gen(), x._K) if K._n == 2 else None
    if g is None:
        if x._is_rational() or _cyclo_order(K) and _cyclo_order(x._K) or not (_nf_embedded(K) and _nf_embedded(x._K)):
            return None
        # (x itself may generate a smaller field)
        f = x.minpoly().list()
        if len(f) - 1 == x._K._n or K._n % (len(f) - 1):
            return None
        import _sage_series_coerce
        return _sage_series_coerce._root_in(K, f, _algebraic(x))
    # (K is quadratic inside x's field: x = u + v g, v from a coordinate where g has one)
    xs, gs = x.list(), g.list()
    j = next(j for j in range(1, len(gs)) if gs[j])
    v = xs[j] / gs[j]
    if any(a != v * b for a, b in zip(xs[1:], gs[1:])):
        return None
    return K([xs[0] - v * gs[0], v])


def _real_sign(x):
    """The sign, 1 or -1, of the nonzero element x of a field with an embedding, None if its number is not real."""
    n = _cyclo_order(x._K)
    if n is None:
        z = _algebraic(x)
        return z._cmp(0) if z._is_real() else None
    c, _ = _over_denominator(x._c)
    if _cyclo_fold([(-k % n, a) for k, a in enumerate(c) if a], n) != c:
        return None  # (not its own conjugate)
    # (a sum of cosines, in floating point where its error is certainly smaller: each term is off by less than
    # 2^-45 |a|, the angle's rounding included)
    import math
    size = sum(map(abs, c))
    if size < 2 ** 53:
        power = _cyclo_power(x._K)
        v = math.fsum(a * math.cos(2 * math.pi * (k * power % n) / n) for k, a in enumerate(c) if a)
        if abs(v) > size * 2.0 ** -44:
            return 1 if v > 0 else -1
    return _algebraic(x)._cmp(0)


def _compare_numbers(a, b):
    """-1, 0 or 1 for elements of two fields, by their numbers: the elements need embeddings and a common field, or
    to be real.  Two that are not real go by real part, then imaginary part, as in QQbar."""
    c = _common_pair(a, b)
    if c is not None:
        a, b = c
        if a == b:
            return 0
    if not (_nf_embedded(a._K) and _nf_embedded(b._K)):
        if a == b:
            return 0
        raise TypeError("no coercion between different number fields")
    if c is not None and (s := _real_sign(a - b)):
        return s
    a, b = _algebraic(a), _algebraic(b)
    if c is None and not (a._is_real() and b._is_real() or a == b):
        raise TypeError("no coercion between different number fields")
    return a._cmp(b)


def _cyclo_pushout(a, b):
    """a and b of cyclotomic fields where b's does not map into a's, both in b's field when a's maps into it
    (Python does not reflect an operation between two elements of one class), else in Q(zeta_lcm), as
    Sage's zeta3 + zeta4 in Cyclotomic Field of order 12 (audit B1356); None otherwise."""
    if not (isinstance(a, NumberFieldElement) and isinstance(b, NumberFieldElement)):
        return None
    m, n = _cyclo_order(a._K), _cyclo_order(b._K)
    if not (m and n and _nf_embedded(a._K) and _nf_embedded(b._K)) or _cyclo_maps(b._K, a._K):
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
            sage: b = NumberField(x^2 - x - 1, 'b').gen(); (3*b/2).floor(), (-b).floor(), b.ceil(), srange(b)
            (2, -2, 2, [0, 1])
        """
        if self._is_rational():
            return _sa().floor(_sa().QQ(self._rational_()))
        self._sign()  # (a TypeError where the field has no real embedding)
        if self._K._n > 2:
            return _sa().AA(self).floor()
        if self._K._emb is None:
            # (u + v*sqrt(D) = (n + m*sqrt(D))/d, the generator the root that the order takes)
            u, v, D = (_F(c) for c in _quadratic_parts(self))
            w = v * v * D
            d = _math.lcm(u.denominator, w.denominator)
            r = _math.isqrt(int(w * d * d))
            return _sa().Integer((int(u * d) + (r if v > 0 else -r - 1)) // d)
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
        """The absolute value: in a field with a real embedding an element of the field, elsewhere in RR.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); (1 - a).abs(), CyclotomicField(5)(-2).abs()
            (a - 1, 2.00000000000000)
        """
        K = getattr(self, "_K", None) or self.parent()  # (the field, for an element of an order)
        if isinstance(self, NumberFieldElement) and _cyclo_order(K) is None and _nf_embedded(K) and _nf_real(K):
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
        if isinstance(other, (int, _F)) or isinstance(other, NumberFieldElement) and not isinstance(self, NumberFieldElement):
            return self.parent()(other)
        raise TypeError("cannot coerce %r into %r" % (other, self.parent()))

    def _common(self, other):
        """(self, other) in their common field."""
        try:
            return self, self._in_field(other)
        except TypeError:
            if not (isinstance(self, NumberFieldElement) and isinstance(other, NumberFieldElement)):
                raise
        try:
            return self, self._coerce(other)
        except TypeError:
            c = _common_pair(self, other)
            if c is None:
                raise
            return c

    def _polynomial_op(self, other, name):
        """The operation of self's polynomial and the polynomial other."""
        f = _common_pair(self, other) if isinstance(self, NumberFieldElement) else None
        a, b = f if f is not None else (other.parent()(self), other)
        return getattr(a, name)(b)

    def __floordiv__(self, other):
        # (in a field the quotient itself, as Sage)
        if isinstance(self, NumberFieldElement) and _inexact_number(other):
            return _with_inexact(self, other, "//")
        r = _floor_beside(self, other, "//", False)
        if r is not NotImplemented:
            return r
        if _is_algebraic(other) and isinstance(self, NumberFieldElement) and _nf_embedded(self._K):
            return self / other
        try:
            a, b = self._common(other)
        except TypeError:
            return NotImplemented
        return a / b

    def __rfloordiv__(self, other):
        if isinstance(self, NumberFieldElement) and _inexact_number(other):
            return _with_inexact(self, other, "//", True)
        r = _floor_beside(self, other, "//", True)
        if r is not NotImplemented:
            return r
        if _is_algebraic(other) and isinstance(self, NumberFieldElement) and _nf_embedded(self._K):
            return other / self
        try:
            return self._in_field(other) / self
        except TypeError:
            return NotImplemented

    def __rpow__(self, b):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); 2^a, 2.0^a
            (2^sqrt(2), 2.66514414269023)
            sage: L.<i> = QuadraticField(-1); zero, inf = float(0), float('inf')
            sage: [zero^L(2), zero^L(0), inf^L(-2), inf^L(0)] == [0, 1, 0, 1], zero^L(-2) == 0
            (True, False)
        """
        if not isinstance(self, NumberFieldElement):
            return NotImplemented
        embedded, K = _nf_embedded(self._K), self._K
        if self._is_rational() and isinstance(b, (int, _F)):
            # (in the field, as Sage; where that has no root of b, the root in SR)
            if embedded or self._c[0].denominator == 1:
                return K(b) ** self
            r = _sa().QQ(b) ** _sa().QQ(self._c[0])
            return K(r) if isinstance(r, (int, _F)) else r
        if not embedded:
            return K(0) if self._is_rational() and self._c[0] > 0 and isinstance(b, float) and b == 0 else NotImplemented
        if not hasattr(b, "parent") and type(b).__name__.startswith(("float", "complex")):
            # (a Python or NumPy number: Python's power, CDF's of a float where the field isn't real)
            v = _algebraic(self)
            if type(b).__name__.startswith("complex"):
                return complex(b) ** complex(v)
            if _nf_real(K):
                import _sage_real
                return _sage_real._cpow(float(b), float(v))
            C = _sa().CDF
            return C(float(b)) ** C(v)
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
        if _is_algebraic(other) and _nf_embedded(self._K):
            return (self + other).parent()(1 if self or other else 0)
        a, b = self._common(other)
        return a.parent()(1 if a or b else 0)

    def lcm(self, other):
        """0 for a zero element, the least common multiple of two integers, else 1.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(4).lcm(6), lcm(a, 2), lcm(K(0), 2)
            (12, 1, 0)
        """
        if _is_a_polynomial(other):
            return self._polynomial_op(other, "lcm")
        a, b = self._common(other)
        if a.is_integer() and b.is_integer():
            return a.parent()(_sa().lcm(int(a), int(b)))
        return a.parent()(1 if a and b else 0)

    def xgcd(self, other):
        """(g, s, t) with g = s*self + t*other: that of two integers, else g is 1, or 0 for two zeros.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(4).xgcd(6), xgcd(a, 2)
            ((2, -1, 1), (1, 1/2*a, 0))
        """
        if _is_a_polynomial(other):
            return self._polynomial_op(other, "xgcd")
        a, b = self._common(other)
        K = getattr(a, "_K", None) or a.parent()  # (the field, for an element of an order)
        if a.is_integer() and b.is_integer():
            return tuple(K(c) for c in _sa().xgcd(int(a), int(b)))
        return (K(1), 1 / a, K(0)) if a else (K(1), K(0), 1 / b)

    def is_square(self, root=False):
        """Whether the element is a square in the field; with root=True also a square root, or None.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(2).is_square(), K(3).is_square(), (3 + 2*a).is_square()
            (True, False, True)
        """
        K = getattr(self, "_K", None) or self.parent()  # (the field, for an element of an order)
        r = _rational_root(_F(self._rational_())) if self._is_rational() else None
        if r is None and self._is_rational() and _cyclo_order(K) is not None:
            r = _cyclotomic_root(K, _F(self._rational_()))
        elif r is None and _rational_root(_F(self.absolute_norm())) is not None:  # (the norm of a square is a square)
            r = next((r for r, e in K["x"]([-self, 0, 1]).roots()), None)
        ok = r is not None
        return (ok, K(r) if ok else None) if root else ok

    def factor(self):
        """The factorization into prime elements, each a generator of a prime ideal; an ArithmeticError where one of
        those ideals isn't principal.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); K(-9/5).factor(), K(7).factor()
            (-1 * 3^2 * 5^-1, (2*a - 1) * (2*a + 1))
            sage: QuadraticField(-5)(2).factor()
            Traceback (most recent call last):
            ...
            ArithmeticError: 2 has no factorization into primes: its prime ideal Fractional ideal (2, a + 1) is not principal
        """
        if self._is_rational():
            f = _sa().factor(_sa().QQ(self._rational_()))
            if all(_sa().is_prime(self.parent()(p)) for p, e in f):
                return f
        if isinstance(self, NumberFieldElement):
            pairs = dict(self._prime_powers())
            pairs = [(p, pairs[p]) for p in _sa()._element_order(list(pairs))]
            unit = self
            for p, e in pairs:
                unit = unit / p ** e
            return _sa().Factorization(pairs, unit, sort=False)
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
        K = getattr(self, "_K", None) or self.parent()  # (the field, for an element of an order)
        if self._is_rational():
            return K(self)
        if isinstance(self, NumberFieldElement):
            if K._n == 2:
                return K(self) if _quadratic_parts(self)[2] > 0 else self._K(self.trace()) - self
            if _cyclo_order(K) is not None:
                w, r = ~K.gen(), K(0)
                for c in reversed(self._c):
                    r = r * w + c
                return r
        raise NotImplementedError("the complex conjugate of %r in %r is not available in sagebrush yet" % (self, K))

    def _order(self, other, op):
        import operator
        f = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge}[op]
        if other is None:
            return f(1, 0)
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


def _abs_at(K, a, i, bits):
    """The absolute value of a at complex embedding i of K, with an error below 2^(14 - bits) of it."""
    cs, q = a.list(), bits
    while True:
        C = _sa().ComplexField(q)
        image = K.embeddings(C)[i]
        v, z = abs(image(a)), abs(image(K.gen()))
        # the terms c*g^k, together at most size, have an error below 8*(k + 1)*2^-q of that: they may cancel
        size = sum(abs(C(c)) * z ** k for k, c in enumerate(cs))
        if not a or v * _sa().QQ(2) ** (q - bits + 14) > 8 * (len(cs) + 1) * size:
            return v
        q *= 2


class ElementMethods:
    """The methods of NumberFieldElement."""

    def _prime_powers(self, generators=True):
        """[(p, e), ...]: a generator p of each prime ideal that divides the ideal (self), and its exponent, negative
        for one of the denominator; an ArithmeticError where such a prime ideal isn't principal. Without generators
        p is that ideal: the exponents are known where no generator is found."""
        K = self._K
        if not self:
            raise ArithmeticError("factorization of 0 is not defined")
        out = []
        for P, e in K.ideal(K(self)).factor():
            if not P.is_principal():
                raise ArithmeticError("%s has no factorization into primes: its prime ideal %s is not principal" % (self, P))
            g = P.gens_reduced() if generators else (P,)
            if len(g) != 1:
                raise NotImplementedError("a generator of %s is not available in sagebrush yet" % (P,))
            out.append((g[0], e))
        return out

    # A rational element is that number (Sage's vector([sqrt2, 3])[1] is 3
    # in the field, and float, int, round, abs, n, ... of it are 3's).  An
    # irrational one has them where its field's embedding is modelled
    # exactly: a quadratic field's order, absolute value and symbolic form.
    def abs(self, prec=None, i=None):
        """Return the absolute value at the chosen embedding, or at complex
        embedding i. With neither argument, preserve the element's parent
        at a chosen real embedding. Otherwise return a real number with
        prec bits of precision (default 53).

        EXAMPLES::

            sage: K.<r> = QuadraticField(2); (1 - r).abs(), r.abs(prec=100)
            (r - 1, 1.4142135623730950488016887242)
            sage: (1 - r).abs(i=0), (1 - r).abs(80, 1)
            (2.41421356237309, 0.41421356237309504880169)

        The number is rounded once, so the last digit can differ from Sage's (1.41421356237309, 1.0)::

            sage: r.abs(prec=53), CyclotomicField(5)([1, 1]).abs(prec=1)  # sagebrush only
            (1.41421356237310, 2.0)
        """
        K = self._K
        if i is None and prec is None and K._real_embedding():
            return abs(self)
        if isinstance(prec, bytearray):
            raise TypeError("an integer is required")
        R = _sa().RealField(53 if prec is None else prec)
        p = R.precision()
        if i is None and _nf_embedded(K):
            from _sage_nf_embed import _interval_approx
            z = _algebraic(K(self))
            value = lambda bits: abs(_interval_approx(z, bits))
        else:
            value = lambda bits: _abs_at(K, K(self), 0 if i is None else i, bits)
        # rounded once, from at least 50 more bits: within 1/2 + 2^-49 units of the last place. Halfway between two
        # numbers of R (7 at 2 bits), the more even one: this counts as halfway where 300 more bits agree
        v = value(p + 64)
        for bits in (40, 300):
            S = v.parent()
            c = S(_sa().RealField(p + 1)(v))
            if abs(v - c) > c * S(2) ** -(p + bits):
                return R(v)
            if bits == 40:
                v = value(p + 320)
        return R(c)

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
        if n is None and not any(K._f[1:-1]) and K._chosen_root()._is_real():
            # (the model's root is a positive radical, 2^(1/3), or the negative of one)
            r, s = _expr(abs(int(K._f[0]))), 1 if _algebraic(K.gen())._cmp(0) > 0 else -1
            return sum((_expr(c * s ** k) * r ** _F(k, K._n) for k, c in enumerate(self._c) if c), _expr(0))
        if n is None:
            raise NotImplementedError("%r of %r as a symbolic expression is not available in sagebrush yet" % (self, K))
        s = _expr(0)
        power = _cyclo_power(K)
        for k, c in enumerate(self._c):
            if c:
                s = s + _expr(c) * exp(_expr(_F(2 * (k * power % n), n)) * pi * I)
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
        """The sign at the selected real root.

        EXAMPLES::

            sage: a = QuadraticField(2, 'a').gen(); (1 - a).sign()
            -1
        """
        K = self._K
        if not self._is_rational():
            if K._n == 2 and K._f[1] ** 2 < 4 * K._f[0]:
                raise ValueError("a nonreal quadratic element has no sign")
            if K._n != 2 and not _real_order(K):
                raise TypeError("sign requires a chosen real embedding")
        return self._compare(0)

    def _order(self, other, op):
        """self op other for "<", "<=", ">", ">=" and an operand that is no element of the field: beside a
        field with an embedding, an inexact number (for a rational element), or one of SR, AA or QQbar."""
        import operator
        if type(self._K) is not NumberField_absolute or not _nf_embedded(self._K):
            return NotImplemented
        f = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge}[op]
        if _inexact_number(other):
            if self._is_rational():
                return f(_sa().QQ(self._c[0]), other)
            if _nf_real(self._K):
                return f(_value_beside(self, other), other)
            if _is_complex_number(other) or not _real_sign(self):
                return NotImplemented
            # (a real number of a cyclotomic field)
            return f((_sa().RDF if type(other) is float else other.parent())(_algebraic(self)), other)
        if _is_expression(other):
            if _nf_real(self._K) and repr(other) in ("+Infinity", "-Infinity"):
                return f(0, 1 if repr(other)[0] == "+" else -1)
            try:
                return f(_sa().SR(self), other)
            except NotImplementedError:
                # (no form in radicals: by enclosures)
                if other.variables() or not _nf_real(self._K):
                    raise
                if self == other:
                    return op in ("<=", ">=")
                for p in (100, 400):
                    R = _sa().RealIntervalField(p)
                    u, v = R(self), R(other)
                    if u < v or v < u:
                        return f(0, 1 if u < v else -1)
                raise
        import _sage_qqbar
        return f(_sage_qqbar._convert(self), other)

    def sqrt(self, all=False, extend=True):
        """The square root: in the field for a square, else symbolic, by the embedding.  The root is the one with
        a positive real part (or on the upper half of the imaginary axis), in a cyclotomic field and in a field
        of degree more than 2 without an embedding the one with a positive last coordinate, as in Sage.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); sqrt(K(9/4)), sqrt(K(2)), sqrt(K(3)), sqrt(3 + 2*a)
            (3/2, a, sqrt(3), a + 1)
            sage: x = polygen(QQ, 'x'); H.<h> = NumberField(x^4 - 10*x^2 + 1, embedding=3); H(2).sqrt() + h
            1/2*h^3 - 7/2*h
            sage: z = CyclotomicField(5).gen(); z.sqrt(), z.parent()(5).sqrt(), (z^2).sqrt()^2 == z^2
            (zeta5^3, 2*zeta5^3 + 2*zeta5^2 + 1, True)
            sage: r = NumberField(x^2 - 2, 'r').gen(); (3 - 2*r).sqrt()
            r - 1
            sage: (r - 1).sqrt()
            Traceback (most recent call last):
            ...
            ValueError: r - 1 not a square in Number Field in r with defining polynomial x^2 - 2
        """
        K = self._K
        if all or not extend:
            r = self.is_square(root=True)[1]
            if r is None and not extend:
                if all:
                    return []
                raise ValueError("%r not a square in %r" % (self, K))
            r = self.sqrt()
            return [r, -r][:2 if self else 1] if all else r
        if self._is_rational():
            c = self._c[0]
            r = _rational_root(c)
            if r is not None:
                return K(r)
            if K._n == 2 and _cyclo_order(K) is None:
                g = K([0, 1])
                p, q, D = _quadratic_parts(g)
                r = _rational_root(c / D)
                if r is not None:
                    return (g - K(p)) * K(r / q)
        r = self.is_square(root=True)[1] if K._n % 2 == 0 or not self._is_rational() else None
        if r is not None:
            return self._principal(r)
        if not _nf_embedded(K):
            raise ValueError("%r not a square in %r" % (self, K))
        if self._is_rational():
            return _sa().sqrt(_sa().QQ(self._c[0]))
        from _sage_expr import _expr
        return _expr(self).sqrt()

    def _principal(self, r):
        """r or -r, the one that sqrt takes."""
        if self._K._n > 2 and _cyclo_order(self._K) is not None or self._K._n > 2 and not _nf_embedded(self._K):
            # (by the last coordinate on the powers of the root of the polynomial with a positive leading coefficient)
            i, c = next((i, c) for i, c in reversed(list(enumerate(r._c))) if c)
            return -r if (c < 0) != (i % 2 == 1 and self._K._uf[-1] < 0) else r
        if not _nf_embedded(self._K):
            from _sage_nfpoly import _element_key
            return r if _element_key(self._K)(r, self._K(0)) > 0 else -r
        if _nf_real(self._K):
            return abs(r)
        z = _algebraic(r)
        re = z.real()
        return -r if re < 0 or re == 0 and z.imag() < 0 else r
