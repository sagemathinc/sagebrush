"""n-th roots of polynomials, of fractions of polynomials, of rational and of
real numbers, and radicals of polynomials and of ideals.

Rewritten from public sources:
- J. von zur Gathen, J. Gerhard, Modern Computer Algebra, chapter 9 (Newton
  iteration, integer roots) and section 14.6 (squarefree factorization, also
  in characteristic p);
- D. Cox, J. Little, D. O'Shea, Ideals, Varieties, and Algorithms, chapter 4
  (radicals, radical membership, intersections, quotients) and chapter 9
  (dimension);
- T. Becker, V. Weispfenning, Groebner Bases, chapter 8 (Seidenberg's lemma
  92, and the reduction to dimension zero);
- D. Eisenbud, Commutative Algebra, chapter 15 (saturation by the last
  variable of a degree reverse lexicographic order);
- R. Matsumoto, Computing the radical of an ideal in positive characteristic,
  Journal of Symbolic Computation 32 (2001);
- R. Brent, P. Zimmermann, Modern Computer Arithmetic, chapter 1 (integer
  roots); A. Ziv, Fast evaluation of elementary mathematical functions with
  correctly rounded last bit, ACM TOMS 17 (1991);
- the prose of Sage's reference manual, and printed answers of Sage 10.10."""


def _sa():
    import sage_all
    return sage_all


# ------------------------------------------------------------------ the exponent n

_C_INT = 1 << 31


def _whole(n):
    """The int that n equals; a TypeError when it equals none."""
    if isinstance(n, int):
        return int(n)
    if n is None or isinstance(n, (str, bytes)):
        raise TypeError("an integer is required")
    try:
        return int(_sa().ZZ(n))
    except (ValueError, ArithmeticError) as e:
        raise TypeError(str(e)) from None


def _positive(n):
    n = _whole(n)
    if n <= 0:
        raise ValueError("n (=%d) must be positive" % n)
    return n


def _cut(n):
    """n cut to an integer that fits a C int, as the manual says of the roots
    of numbers: 2.7 and 5/2 give 2."""
    if n is None or isinstance(n, (str, bytes)):
        raise TypeError("an integer is required")
    if n != n:
        raise ValueError("cannot convert NaN to an integer")
    try:
        n = int(n)
    except OverflowError:
        raise ValueError("cannot convert infinity to an integer") from None
    if not -_C_INT <= n < _C_INT:
        raise OverflowError("%d doesn't fit a C int" % n)
    return n


def _ordinal(n):
    from _sage_ff import _ordinal
    return _ordinal(n)


def _no_power(n):
    return ValueError("not a %s power" % _ordinal(n))


_ZERO_DIVISORS = "n-th root of polynomials over rings with zero divisors not implemented"


# ------------------------------------------------------------------ one variable

def _squarefree_root(f, n):
    """The monic g with f/lc(f) = g^n over a field of characteristic 0, or None:
    n must divide every exponent of the squarefree decomposition (unique factorization)."""
    g = f.parent().one()
    for h, e in f.squarefree_decomposition():
        if h.degree() > 0:
            if e % n:
                return None
            g = g * h.monic() ** (e // n)
    return g


def _power_mod(f, m, k):
    """f^m modulo x^k."""
    r = None
    while m:
        if m & 1:
            r = f if r is None else (r * f).truncate(k)
        m >>= 1
        if m:
            f = (f * f).truncate(k)
    return r


def _newton_root(g, m, r0):
    """The power series root r = r0 + ... of r^m = g up to the degree
    deg(g)/m, for r0^m = g(0) != 0 and m a unit: by s <- s + s (1 - g s^m)/m,
    which doubles the precision of s = g^(-1/m), and r = g s^(m-1)."""
    R = g.parent()
    K = R.base_ring()
    k = g.degree() // m + 1
    inv = 1 / K(m)
    s, j = R(1 / r0), 1
    while j < k:
        j = min(2 * j, k)
        h = g.truncate(j)
        s = s + (s * (1 - (h * _power_mod(s, m, j)).truncate(j)) * inv).truncate(j)
    g = g.truncate(k)
    return g if m == 1 else (g * _power_mod(s, m - 1, k)).truncate(k)


def _frobenius_root(cs, p, q, a):
    """The coefficients of the p^a-th root of sum cs[i] x^i over GF(q), or
    None: only x^(p^a) may occur, and Frobenius is bijective on GF(q)."""
    s = p ** a
    if any(c for i, c in enumerate(cs) if i % s):
        return None
    cs = cs[::s]
    if q != p:
        k = 1
        while p ** k != q:
            k += 1
        e = p ** (-a % k)
        cs = [c ** e for c in cs]
    return cs


def poly_root(f, n):
    """The n-th root of f in one variable over ZZ, a finite field or an exact
    field of characteristic 0.

    Its lowest coefficient is 1 when f's is 1, else the root of f's that the
    ring of coefficients gives.

    EXAMPLES::

        sage: from _sage_nthroot import poly_root  # sagebrush only
        sage: R.<x> = QQ[]; poly_root((2*x - 5)^4, 2), poly_root((2*x - 5)^4, 4)  # sagebrush only
        (4*x^2 - 20*x + 25, -2*x + 5)
    """
    if _is_own_root(f, n):
        return f
    n = _positive(n)
    R = f.parent()
    K = R.base_ring()
    p = int(R.characteristic())
    if not K.is_integral_domain():
        raise ValueError(_ZERO_DIVISORS)
    if n == 1 or not f:
        return f
    if p and not K.is_finite():
        raise NotImplementedError("n-th roots of polynomials over %r are not available in sagebrush yet" % (K,))
    d = f.degree()
    cs = f.list()
    v = next(i for i, c in enumerate(cs) if c)
    if d % n or v % n:
        raise _no_power(n)
    c = cs[v]
    w = K(1) if c == 1 else K(c).nth_root(n)
    if d == v:
        r = R([0] * (v // n) + [w])
    elif not p:
        g = _squarefree_root(f.change_ring(_sa().QQ) if K is _sa().ZZ else f, n)
        if g is None:
            raise _no_power(n)
        g = g * (w / g[v // n])
        if K is _sa().ZZ and any(a.denominator() != 1 for a in g.list()):
            raise _no_power(n)
        r = g.change_ring(K)
    else:
        a, m = 0, n
        while m % p == 0:
            a, m = a + 1, m // p
        g = cs[v:]
        if a:
            g = _frobenius_root(g, p, int(K.order()), a)
            if g is None:
                raise _no_power(n)
        r = _newton_root(R(g), m, w).shift(v // n)
    if r ** n != f:
        raise _no_power(n)
    return r


def poly_radical(f):
    """The product of the distinct irreducible factors of f in one variable.

    Over QQ it has f's leading coefficient, over GF(q) when deg(f) is less
    than the characteristic (else it is monic, and 1 for a constant), over ZZ
    the radical of the content as a factor.

    EXAMPLES::

        sage: from _sage_nthroot import poly_radical  # sagebrush only
        sage: R.<x> = GF(7)[]; poly_radical(3*x^2*(x + 1)^3), poly_radical(3*x^7*(x + 1))  # sagebrush only
        (3*x^2 + 3*x, x^2 + x)
    """
    R = f.parent()
    K = R.base_ring()
    if not f:
        raise ZeroDivisionError
    p = int(R.characteristic())
    d = f.degree()
    if p:
        if not (K.is_field() and K.is_finite()):
            raise NotImplementedError("the radical of a polynomial over %r is not available in sagebrush yet" % (K,))
        if d == 0:
            return R(1)
    elif K is _sa().QQ:
        if d == 0:
            return f
    lc = f.leading_coefficient()
    F = f if K is not _sa().ZZ else f.change_ring(_sa().QQ)
    r = F.parent()(1)
    for h, _ in F.squarefree_decomposition():
        if h.degree() > 0:
            r = r * h.monic()
    if K is not _sa().ZZ:
        return r if d >= p > 0 else r * lc
    # (the primitive integral multiple of r, times the radical of the content)
    den = _sa().lcm([a.denominator() for a in r.list()])
    k = _sa().radical(_sa().gcd(f.list()))
    r = (r * (den * k)).change_ring(K)
    return -r if lc < 0 and d else r


def _one_variable(f):
    """f as a polynomial in several variables, of which there is one."""
    from _sage_poly import PolynomialRing
    R = f.parent()
    S = PolynomialRing(R.base_ring(), 1, R.variable_name())
    return S({(i,): c for i, c in enumerate(f.list()) if c})


def _from_one(R, g):
    """The polynomial of R with the coefficients of g, which has one variable."""
    d = g.dict()
    return R([d.get((i,), 0) for i in range(max((int(e[0]) for e in d), default=-1) + 1)])


def _over_qq(f):
    """f over QQ, from symbolic coefficients that are rational numbers."""
    sa = _sa()
    try:
        return f.parent().change_ring(sa.QQ)([sa.QQ(c) for c in f.list()])
    except (TypeError, ValueError):
        raise NotImplementedError("the roots and radicals of polynomials with symbolic coefficients "
                                  "are not available in sagebrush yet") from None


def _is_own_root(f, n):
    """Whether f is 0 or 1 and n a positive number: f is its n-th root, also
    for an n that isn't an integer."""
    if n is None or isinstance(n, (int, str, bytes)):
        return False
    try:
        return (not f or f == 1) and bool(n > 0)
    except TypeError:
        return False


def _over_fractions(f):
    """[(h, e)] for f in one variable over fractions: f is a constant times the product of the h^e, the h monic,
    squarefree and coprime in pairs.  By the squarefree decomposition in all variables (over GF(p) the fractions
    aren't a perfect field: x^p - t is irreducible)."""
    g, _ = f._clear_denominators()
    R = f.parent()
    return [(R(h).monic(), e) for h, e in _layers(g._flatten(R._flat_ring())) if R(h).degree() > 0]


def dense_root(f, n):
    """The n-th root of f in one variable over a number field, over real or
    complex numbers of a precision, or with coefficients that are polynomials,
    fractions or symbolic, chosen as in poly_root.

    EXAMPLES::

        sage: from _sage_nthroot import dense_root  # sagebrush only
        sage: R.<x> = QQ['t'][]; t = QQ['t'].gen(); dense_root((x - t)^2, 2), dense_root(4*(t*x + 1)^2, 2)  # sagebrush only
        (-x + t, 2*t*x + 2)
        sage: S.<y> = Frac(GF(3)['t'])[]; t = S.base_ring().gen(); dense_root((t*y + 1)^6, 6)  # sagebrush only
        t*y + 1
    """
    from _sage_mpoly import _ring_kind
    sa = _sa()
    if _is_own_root(f, n):
        return f
    R = f.parent()
    K = R.base_ring()
    n = _positive(n)
    if n == 1 or not f:
        return f
    if K is sa.SR:
        g = _over_qq(f)
        try:
            return R(g.nth_root(n).list())
        except ValueError:
            if any(e % n for h, e in g.squarefree_decomposition() if h.degree() > 0):
                raise
            raise NotImplementedError("roots with symbolic coefficients are not available in sagebrush yet") from None
    if R.characteristic() and hasattr(f, "_clear_denominators") and R._field:
        c = next(c for c in f.list() if c)
        r = R(1)
        for h, e in _over_fractions(f):
            if e % n:
                raise _no_power(n)
            r = r * h ** (e // n)
        w = K(1) if c == 1 else c.nth_root(n)
        r = r * (w / next(c for c in r.list() if c))
    else:
        try:
            r = _from_one(R, mpoly_root(_one_variable(f), n))
        except ValueError:
            if type(K).__name__ == "_FractionField" and not K.is_exact():
                # (1/s and s/s^2 are two fractions there, so a square need not be seen)
                raise NotImplementedError("whether this polynomial is a %s power is not decided over the rounded fractions of %r"
                                          % (_ordinal(n), K)) from None
            raise
        if f.degree() > 0 or _ring_kind(K) not in ("real", "complex"):
            return r
    # (over RR 2.0 has no square root: that of 1.4142135623731 is another number)
    if r ** n != f:
        raise _no_power(n)
    return r


def _exact(f):
    """f of real or complex coefficients over QQ or QQ(i): each coefficient
    is the number that is stored."""
    F, cs, back = _exact_numbers(f.list())
    return _sa().PolynomialRing(F, f.parent().variable_name())(cs), back


def _exact_numbers(cs):
    """(F, the real or complex numbers cs as they are stored in F, back): F is QQ or QQ(i), and back(K, c) is c of F
    in the real or complex field K."""
    from fractions import Fraction
    sa = _sa()

    def rational(a):
        if hasattr(a, "exact_rational"):
            return sa.QQ(a.exact_rational())
        a = Fraction(float(a))
        return sa.QQ(a.numerator) / a.denominator
    try:
        cs = [(rational(c.real()), rational(c.imag())) for c in cs]
    except (ValueError, OverflowError, ArithmeticError):
        raise ValueError("the radical of a polynomial with infinite or undefined coefficients") from None
    if not any(b for _, b in cs):
        return sa.QQ, [a for a, _ in cs], lambda K, c: K(c)
    F = sa.QuadraticField(-1, "I")
    i = F.gen()

    def back(K, c):
        u, v = c.list()
        return K(u, v)
    return F, [a + b * i for a, b in cs], back


def _radical_over_fractions(f):
    """The radical of f in several variables over a field of fractions, 1 for a constant.  Over fractions of
    polynomials with real or complex coefficients, monic and only where every coefficient of f is a number, taken as
    it is stored: the factors that fractions have in common aren't recognized there.

    EXAMPLES::

        sage: from _sage_nthroot import _radical_over_fractions  # sagebrush only
        sage: R.<x,y> = Frac(RR['s'])[]; s = R.base_ring().gen(); _radical_over_fractions((2*x + y)^2)  # sagebrush only
        x + 0.500000000000000*y
    """
    from _sage_mpoly import _ring_kind
    sa = _sa()
    R = f.parent()
    K = R.base_ring()
    A = K.ring()
    while hasattr(A, "gens") and A.ngens() and hasattr(A(1), "constant_coefficient"):
        A = A.base_ring()
    if _ring_kind(A) not in ("real", "complex") or f.is_constant():
        return sa.prod([_own_part(h) for h, e in _layers(f)], sa.Integer(1))
    d = f.dict()
    if not all(_is_number(c.numerator()) and _is_number(c.denominator()) for c in d.values()):
        raise NotImplementedError("the radical of a polynomial over %r is not available in sagebrush yet, where a coefficient isn't a number" % (K,))
    F, cs, back = _exact_numbers([_number(c.numerator(), A) / _number(c.denominator(), A) for c in d.values()])
    g = sa.PolynomialRing(F, R.variable_names(), order=R.term_order())(dict(zip(d, cs)))
    r = g.parent()(1)
    for h, _ in _layers(g):
        r = r * h
    r = r * F(1 / r.leading_coefficient())
    return R({e: K(back(A, F(c))) for e, c in r.dict().items()})


def squarefree_rounded(f):
    """Whether no square of a nonconstant polynomial divides f, which is not 0, in several variables over a real or
    complex field or over fractions of polynomials (nested ones too) over one.  All is decided with exact numbers, the
    denominators cleared and all variables in one ring.  A square is seen in the numbers as they are stored, or as the
    simple fractions that some of them are up to rounding (_simple), or where f is a power up to rounding (_is_power).

    EXAMPLES::

        sage: from _sage_nthroot import squarefree_rounded  # sagebrush only
        sage: R.<x,y> = Frac(CC['s'])[]; s = R.base_ring().gen(); [squarefree_rounded(f) for f in ((x + y/s)^2*(x + 1), (x + s*y/3)^2, x^2 + y/s^2)]  # sagebrush only
        [False, False, True]
        sage: S.<u,v> = RR[]; [squarefree_rounded(f) for f in ((u + sqrt(2.0)*v)^2, (u - 0.1)^2*(u + v), (u + 2^24*v^3)^2 + v^4)]  # sagebrush only
        [False, False, True]
    """
    from math import gcd
    sa = _sa()
    numbers = []
    _flat_quotient(f, sa.QQ, lambda c: numbers.append(c) or 1)
    try:
        F, exact, _ = _exact_numbers(numbers)
    except ValueError:
        raise ValueError("is_squarefree is not decided for a polynomial with infinite or undefined coefficients") from None
    m, p = f.parent().ngens(), int(innermost(f.parent().base_ring()).precision())
    if len(f.dict()) == 1:
        return max(map(int, list(f.dict())[0])) < 2
    simple = [_simple(c, p) for c in exact]
    for values in (exact, simple) if simple != exact else (exact,):
        if _has_square(_flat_quotient(f, F, iter(values).__next__)[0], m) if F is sa.QQ else _has_square_modulo(f, values):
            return False
    if gcd(*[int(f.degree(x)) for x in f.parent().gens()]) == 1:
        return True
    return not _is_power(*_flat_quotient(f, F, iter(exact).__next__), m, p)


def _flat_quotient(f, F, number):
    """(h, d): f is h/d, with h and d in one ring over F that has the variables of f first, then those of its
    coefficients, layer by layer.  number(c), or number() where it takes no argument, is c in F; the order is fixed.

    EXAMPLES::

        sage: from _sage_nthroot import _flat_quotient  # sagebrush only
        sage: K = Frac(RR['s']); x, y = K['x,y'].gens(); _flat_quotient(x/K.gen() + y/2, QQ, lambda c: c.exact_rational())  # sagebrush only
        (1/2*x1*x2 + x0, x2)
    """
    layers, K = [], f.parent()
    while K is not innermost(K):
        K = K.ring() if type(K).__name__ == "_FractionField" else K
        layers.append(K)
        K = K.base_ring()
    total = sum(R.ngens() for R in layers)
    S = _sa().PolynomialRing(F, total, "x")
    one = S(1)
    takes = not hasattr(number, "__self__") or not hasattr(number.__self__, "__next__")

    def walk(c, layer, at):
        """(n, d): c is n/d, where the variables of its layer are those of S from the one numbered at."""
        if layer == len(layers):
            return one * F(number(c) if takes else number()), one
        if hasattr(c, "denominator") and type(c.parent()).__name__ == "_FractionField":
            a, b = walk(c.numerator(), layer, at)
            u, v = walk(c.denominator(), layer, at)
            return a * v, b * u
        k = layers[layer].ngens()
        terms = c.dict().items() if type(c).__name__ == "MPolynomial" else [((i,), a) for i, a in enumerate(c.list()) if a]
        parts, common = [], one
        for e, a in terms:
            n, d = walk(a, layer + 1, at + k)
            parts.append(((0,) * at + tuple(map(int, e)) + (0,) * (total - at - k), n, d))
            if d != common:
                common = common * (d // common.gcd(d))
        h = {}
        for e, n, d in parts:
            for i, a in (n if d == common else n * (common // d)).dict().items():
                i = tuple(int(u) + v for u, v in zip(i, e))
                h[i] = h.get(i, 0) + a
        h = S(h)
        return h, common
    return walk(f, 0, 0)


def _has_square(h, m):
    """Whether the square of a polynomial that has one of the first m variables divides h, with exact coefficients."""
    xs = h.parent().gens()
    if m == len(xs):
        return not h.is_squarefree()
    g, xs = h, xs[:m]
    for d in sorted((d for d in (h.derivative(x) for x in xs) if d), key=lambda d: (d.degree(), len(d.dict()))):
        g = d.gcd(g)
        if all(g.degree(x) <= 0 for x in xs):
            return False
    return True


def _has_square_modulo(f, values):
    """_has_square for the polynomial f of squarefree_rounded with the given numbers of QQ(i), whose exact gcds are
    far too long: modulo primes where -1 is a square.  Where the degrees stay, a square stays one, so that no square
    modulo one prime proves that there is none; one is there if three primes of 30 bits show it.

    EXAMPLES::

        sage: from _sage_nthroot import _has_square_modulo  # sagebrush only
        sage: x, y = CC['x,y'].gens(); i = QuadraticField(-1, 'I').gen()  # sagebrush only
        sage: _has_square_modulo(x^2 + y^2 + x*y, [i^0, 2*i, i^2]), _has_square_modulo(x^2 + y^2 + x*y, [i^0, i, i])  # sagebrush only
        (True, False)
    """
    sa = _sa()
    p, shown, m = 2 ** 30, 0, f.parent().ngens()
    values = [[sa.QQ(a) for a in c.list()] for c in values]
    while shown < 3:
        p = sa.next_prime(p)
        if p % 4 == 3 or any(int(a.denominator()) % p == 0 for c in values for a in c):
            continue
        F = sa.GF(p)
        i = F(-1).sqrt()
        try:
            h = _flat_quotient(f, F, iter([F(a) + F(b) * i for a, b in values]).__next__)[0]
        except ZeroDivisionError:
            continue
        if any(int(h.degree(x)) != int(f.degree(y)) for x, y in zip(h.parent().gens(), f.parent().gens())):
            continue
        if not _has_square(h, m):
            return False
        shown += 1
    return True


def _is_power(h, d, m, p):
    """Whether h/d, with one of the first m variables, is a power up to rounding with p bits: a polynomial g is found
    term by term, and each coefficient of its power is that of h/d, up to a few units in the last place of the sum of
    the sizes of the products that it is the sum of.

    EXAMPLES::

        sage: from _sage_nthroot import _is_power  # sagebrush only
        sage: x, y = QQ['x,y'].gens(); r = RR(2).sqrt().exact_rational(); q = (2*r).numerator()/(2*r).denominator()  # sagebrush only
        sage: [_is_power(f, QQ['x,y'](1), 2, 53) for f in (x^2 + q*x*y + 2*y^2, x^2 + q*x*y + 2*y^2 + y^4/10^30, x^2 + 1)]  # sagebrush only
        [True, False, False]
    """
    from math import comb, gcd
    sa = _sa()
    C = sa.ComplexField(4 * p + 64)
    power = gcd(*[int(h.degree(x)) for x in h.parent().gens()[:m]])

    def root(q, near, n):
        """Whether q is an n-th power, with coefficients that are off by the sizes in near too."""
        first = max(q)
        if any(i % n for i in first):
            return False
        t, e = q[first] ** (C(1) / n), tuple(i // n for i in first)
        off = n * C(2).real() ** min(2 - p, -(p // 2))
        lead, rest = n * t ** (n - 1), tuple(i * (n - 1) for i in e)
        if len(q) > 1 and any(i < j for i, j in zip(max(u for u in q if u != first), rest)):
            return False  # (the second term of a power is n*lead*t for a term t)
        zero = (0,) * len(e)
        powers = [{zero: C(1)}] + [{} for _ in range(n)]  # (of g, and below of g with the sizes of its coefficients)
        sizes = [{zero: C(1)}] + [{} for _ in range(n)]
        while True:
            for table, c in (powers, t), (sizes, C(t.abs())):
                for i in range(n, 0, -1):
                    for j in range(1, i + 1):
                        a = comb(i, j) * c ** j
                        for u, b in table[i - j].items():
                            u = tuple(x + j * y for x, y in zip(u, e))
                            table[i][u] = table[i].get(u, C(0)) + a * b
            wrong = [u for u in {*q, *powers[n]} if (q.get(u, C(0)) - powers[n].get(u, C(0))).abs() > off * (sizes[n].get(u, C(0)) + near.get(u, 0)).real()]
            if not wrong:
                return True
            u = max(wrong)
            new = tuple(x - y for x, y in zip(u, rest))
            if min(new) < 0 or new >= e:
                return False
            t, e = (q.get(u, C(0)) - powers[n].get(u, C(0))) / lead, new
    def is_nth(n):
        q = {tuple(map(int, e)): C(c) for e, c in (h * d ** (n - 1)).dict().items()}
        j = next(i for i in range(m) if any(e[i] for e in q))
        line, near = {}, {}  # (all variables but one have values: fast, and hardly anything but a power passes)
        for e, c in q.items():
            for i, k in enumerate(e):
                if i != j and k:
                    c = c * (C((-1) ** i * (5 * i + 7)) / 11) ** k
            u = e[j],
            line[u], near[u] = line.get(u, C(0)) + c, near.get(u, C(0)) + c.abs()
        return root({u: c for u, c in line.items() if c}, near, n) and root(q, {}, n)
    # (the greatest first: few terms, so that rounding does not add up)
    return any(is_nth(n) for n in range(power, 1, -1) if power % n == 0)


def _simple(c, p):
    """The number c of QQ or QQ(i), stored with p bits, or a fraction with a denominator up to 2^(p/3) that is nearer
    to it than 8 units in the last place: 1/3 for RR(1/3), which no other number is by chance.

    EXAMPLES::

        sage: from _sage_nthroot import _simple  # sagebrush only
        sage: [_simple(RR(c).exact_rational(), 53) for c in (1/3, 0.1*0.1, 2, 0, 1 + 2^-40)], _simple(RR(pi).exact_rational(), 53) == RR(pi).exact_rational()  # sagebrush only
        ([1/3, 1/100, 2, 0, 1099511627777/1099511627776], True)
    """
    from fractions import Fraction
    if type(c.parent()).__name__ == "NumberField_absolute":
        K = c.parent()
        a, b = [_sa().QQ(x) for x in c.list()]
        return K(_simple(a, p)) + K(_simple(b, p)) * K.gen()
    a = Fraction(int(c.numerator()), int(c.denominator())) if callable(c.numerator) else Fraction(c.numerator, c.denominator)
    b = a.limit_denominator(2 ** (p // 3))
    return _sa().QQ(b.numerator) / b.denominator if p > 20 and a and abs(b - a) * 2 ** (p - 4) <= abs(a) else c


def innermost(K):
    """The ring of the numbers in K, whatever layers of polynomials and fractions it has.

    EXAMPLES::

        sage: from _sage_nthroot import innermost  # sagebrush only
        sage: innermost(Frac(RDF['s,t']['u'])), innermost(QQ)  # sagebrush only
        (Real Double Field, Rational Field)
    """
    while True:
        if type(K).__name__ == "_FractionField":
            K = K.ring()
        elif hasattr(K, "gens") and K.ngens() and hasattr(K(1), "constant_coefficient"):
            K = K.base_ring()
        else:
            return K


def _denominator(h):
    """The least common denominator of the rational numbers in h's coefficients over a number field."""
    sa = _sa()
    return sa.lcm([sa.QQ(q).denominator() for c in h.dict().values() for q in c.list()])  # (list() has Python's fractions)


def _real_radical(f):
    """The radical of f in one variable over polynomials with real or complex coefficients, for an f whose
    coefficients are all numbers, taken as they are stored: f itself when it is squarefree, else monic."""
    R = f.parent()
    K = R.base_ring()
    if not all(_is_number(c) for c in f.list()):
        raise NotImplementedError("the radical of a polynomial over %r is not available in sagebrush yet" % (K,))
    if f.degree() == 0:
        return R(1)
    A = K
    while hasattr(A, "gens") and A.ngens() and hasattr(A(1), "constant_coefficient"):
        A = A.base_ring()
    g, back = _exact(_sa().PolynomialRing(A, R.variable_name())([_number(c, A) for c in f.list()]))
    r = g.radical()
    return f if r.degree() == g.degree() else R([back(A, c) for c in r.monic().list()])


def _is_number(c):
    """Whether the polynomial c is a number: a constant, whatever layers of polynomials are below it.

    EXAMPLES::

        sage: from _sage_nthroot import _is_number  # sagebrush only
        sage: R = RR['s,t']['u,v']; [_is_number(c) for c in (R(2), R(RR['s,t'].gen(0)), R.gen(0))]  # sagebrush only
        [True, False, False]
    """
    while hasattr(c, "constant_coefficient"):
        if not c.is_constant():
            return False
        c = c.constant_coefficient()
    return True


def _number(c, A):
    """The number of the constant polynomial c, in A."""
    while hasattr(c, "constant_coefficient"):
        c = c.constant_coefficient()
    return A(c)


def dense_radical(f):
    """The radical of f in one variable over the rings of dense_root.

    Over a field it is chosen as in poly_radical; the coefficients of a
    polynomial over real or complex numbers are taken as they are stored.  With
    polynomials as coefficients it is that of the polynomial in all variables,
    with the constant that f has beside primitive (over GF(q), monic) factors,
    and without one when f is a constant or over AA and QQbar; over real or
    complex numbers only where all coefficients are numbers.

    EXAMPLES::

        sage: from _sage_nthroot import dense_radical  # sagebrush only
        sage: R.<x> = QQ['t'][]; t = QQ['t'].gen(); dense_radical(3*t^2*(2*x + 1)^2), dense_radical(3*t^2*x^0)  # sagebrush only
        (6*t*x + 3*t, t)
        sage: S.<y> = RR[]; dense_radical(2*(y - 1)^3)  # sagebrush only
        2.00000000000000*y - 2.00000000000000
        sage: T.<z> = RR['t'][]; dense_radical((z + 1)^2), dense_radical(2*z + 2)  # sagebrush only
        (z + 1.00000000000000, 2.00000000000000*z + 2.00000000000000)
    """
    from _sage_mpoly import _is_number_field, _is_poly_ring, _ring_kind
    sa = _sa()
    if not f:
        raise ZeroDivisionError
    R = f.parent()
    K = R.base_ring()
    d = f.degree()
    p = int(R.characteristic())
    if _is_poly_ring(K):
        if R.variable_name() in K.variable_names() and hasattr(K, "variable_name") and K.ngens() == 1:
            # (both variables have one name: here the coefficients get another)
            A = sa.PolynomialRing(K.base_ring(), R.variable_name() + "_")
            r = dense_radical(sa.PolynomialRing(A, R.variable_name())([A(c.list()) for c in f.list()]))
            return R([K(c.list()) for c in r.list()])
        flat = R._flat_ring()
        if _ring_kind(flat.base_ring()) in ("real", "complex"):
            return _real_radical(f)
        if d and flat.base_ring() in (sa.AA, sa.QQbar):
            return sa.prod([h for h, e in f.factor()], R(1))  # (the constant isn't kept there)
        if p and d:
            # (the primes as factor() has them)
            F = [(R(h), e) for h, e in sa.factor(f)]
            r = sa.prod([h for h, _ in F], R(1))
            if d >= p:
                return r
            return r * R(f._flatten(flat).leading_coefficient() / sa.prod([h ** e for h, e in F], R(1))._flatten(flat).leading_coefficient())
        g = f._flatten(flat)
        r = whole = flat(1)
        # (which of h and -h is taken shows in the constant, for an even e)
        by = (lambda e: e[::-1]) if _is_number_field(flat.base_ring()) else None
        for h, e in _layers(g):
            c = h.dict()[max(h.dict(), key=by)]
            if by or p:
                h = h * flat(1 / c)
                if by:
                    h = h * _denominator(h)
            elif c < 0:
                h = -h
            r = r * h
            whole = whole * h ** e
        c = g.leading_coefficient() / whole.leading_coefficient()
        if flat.base_ring() is sa.ZZ:
            c = sa.ZZ(c)
            r = r * (sa.radical(c) * (-1 if c < 0 and d else 1))
        elif d:
            r = r * flat(c)
        return R(r)
    if d == 0:
        return f
    if K is sa.SR:
        return R(_over_qq(f).radical().list())
    if _ring_kind(K) in ("real", "complex"):
        g, back = _exact(f)
        return R([back(K, c) for c in g.radical().list()])
    if p and type(K).__name__ == "_FractionField" and K.ngens() > 1:
        F = f.factor()
        return sa.prod([h for h, _ in F], R(1)) * (1 if d >= p else F.unit())
    if hasattr(f, "_clear_denominators"):
        layers = _over_fractions(f)
    else:
        layers = [(_from_one(R, h).monic(), e) for h, e in _layers(_one_variable(f))]
    r = R(1)
    for h, _ in layers:
        r = r * h
    return r if d >= p > 0 else r * f.leading_coefficient()


# ------------------------------------------------------------------ several variables

def mpoly_root(f, n):
    """The n-th root of f in several variables.

    f is a constant times an n-th power when n divides the exponents of its
    squarefree decomposition.  The lowest coefficient (exponents compared
    from the last variable on, from the first for "invlex" and "neglex") is
    chosen as in poly_root, but the root of a
    constant is always that of the ring of coefficients, whatever n is there.

    EXAMPLES::

        sage: from _sage_nthroot import mpoly_root  # sagebrush only
        sage: R.<x,y> = GF(3)[]; mpoly_root((x + 2*y + 1)^6, 6)  # sagebrush only
        x - y + 1
    """
    import _sage_mpoly as _m
    R = f._ring
    if f.is_constant():
        return R(_constant_root(R, f.constant_coefficient(), n))
    n = _positive(n)
    if not R.is_integral_domain():
        raise ValueError(_ZERO_DIVISORS)
    if n == 1:
        return f
    s = 1 if R._order._name in ("invlex", "neglex") else -1
    if _m._is_poly_ring(R._base):
        k = R._n
        g = _mpoly_root(_m._flat_element(f, _m._flat_ring(R)), n, lambda e: (e[:k][::s], e[k:][::-1]))
        return _m._unflat_element(g, R)
    return _mpoly_root(f, n, lambda e: e[::s])


def _constant_root(R, c, n):
    """The n-th root of the coefficient c of R in its own ring."""
    import _sage_mpoly as _m
    from _sage_mpoly_more import _inexact_root, _scalar_root
    K = R._base
    if _m._ring_kind(K) in ("real", "complex"):
        m = _cut(n)
        if _m._ring_kind(K) == "complex" and m != n and not (c.imag() == 0 and c.real() >= 0):
            raise ValueError("n must be an integer")
        n = m
        if n < 0 and c and K in (_sa().RDF, _sa().CDF):
            return _constant_root(R, 1 / c, -n)
        if n <= 0:
            raise ValueError("n must be positive")
        return c if n == 1 or not c else _inexact_root(K, c, n)
    if _m._is_number_field(K):
        n = _positive(n)
        return c if n == 1 or not c else _scalar_root(R, R._dom._conv(c), n)
    if not hasattr(c, "nth_root"):
        raise NotImplementedError("n-th roots in %r are not available in sagebrush yet" % (K,))
    return c.nth_root(_positive(_cut(n)) if K is _sa().ZZ else n)


def _mpoly_root(f, n, key):
    import _sage_mpoly as _m
    from _sage_mpoly_more import _inexact_nth_root, _scalar_root
    R = f._ring
    dom, K = R._dom, R._base
    lo, hi = min(f._d, key=key), max(f._d, key=key)
    if any(a % n for a in lo) or any(a % n for a in hi):
        raise _no_power(n)
    if _m._ring_kind(K) in ("real", "complex"):
        # (its recurrence orders the terms by the exponents from the last
        # variable on, whatever R's order is, and begins with the lowest)
        lo = min(f._d, key=lambda e: e[::-1])
        r = None if any(a % n for a in lo) else _inexact_nth_root(f, n, lo)
        if r is None:
            raise _no_power(n)
        return r
    c = K(dom._out(f._d[lo]))
    w = K(1) if c == 1 and any(hi) else _scalar_root(R, c, n)
    low = tuple(min(e[i] for e in f._d) for i in range(R._n))
    if any(a % n for a in low):
        raise _no_power(n)
    r = _m.MPolynomial(R, {tuple(a // n for a in low): dom.one})
    if len(f._d) > 1:
        g = f._new({tuple(a - b for a, b in zip(e, low)): a for e, a in f._d.items()})
        for h, e in _layers(g):
            if e % n:
                raise _no_power(n)
            r = r * h ** (e // n)
    b = K(dom._out(r._d[min(r._d, key=key)]))
    if K is _sa().ZZ:
        if w % b:
            raise _no_power(n)
        r = r * (w // b)
    else:
        r = r * R(w / b)
    if r ** n != f:
        raise _no_power(n)
    return r


def _layers(f):
    """[(g, e)]: f is a constant times the product of the g^e, the g
    squarefree and coprime in pairs."""
    import _sage_frac as _frac
    import _sage_mpoly as _m
    if f.is_constant():
        return []
    if f._ring._dom.generic:
        F = f._ring._base
        if isinstance(F, (_frac._FractionField, _m._FractionField)) and F.ring().base_ring() is not _sa().SR:
            # (over GF(p) not a perfect field: x^p - t is irreducible; so in all variables, without the denominators)
            R = f._ring
            S = _m.MPolynomialRing_(F.ring(), R.variable_names(), R._order)
            den = _sa().lcm([c.denominator() for c in f.dict().values()])
            g = S({e: (c * den).numerator() for e, c in f.dict().items()})
            out = [(R({e: F(c) for e, c in _m._unflat_element(h, S).dict().items()}), e)
                   for h, e in _layers(_m._flat_element(g, _m._flat_ring(S)))]
            return [(h, e) for h, e in out if not h.is_constant()]
        return _m._generic_layers(f)
    return [(g, int(e)) for g, e in f.squarefree_decomposition()]


# ------------------------------------------------------------------ fractions

def _unit_out(a, b):
    """a and b divided by the unit that makes b's lowest coefficient 1 (over
    ZZ positive); None when there is nothing to divide."""
    import _sage_mpoly as _m
    R = a.parent()
    K = R.base_ring()
    if isinstance(b, _m.MPolynomial):
        c = K(R._dom._out(b._d[min(b._d, key=lambda e: e[::-1])]))
    else:
        c = next(c for c in b.list() if c)
    if K is _sa().ZZ:
        return (-a, -b) if c < 0 else None
    if c == 1 or not K.is_field():
        return None
    c = R(1 / c)
    return a * c, b * c


def _own_part(h):
    """h in several variables over fractions, without a unit: in characteristic p, over QQ(t, s) and over the
    fractions of ZZ[t] without the denominators and the common factor of the coefficients (in characteristic p with
    the leading coefficient of its leading coefficient 1); over QQ(t) without a factor in t alone; else monic.

    EXAMPLES::

        sage: from _sage_nthroot import _own_part  # sagebrush only
        sage: t, s = GF(5)['t,s'].fraction_field().gens(); R.<u,v> = Frac(GF(5)['t,s'])[]; _own_part(2*u/t + v/s)  # sagebrush only
        s*u - 2*t*v
    """
    sa = _sa()
    F = h.base_ring()
    A = F.ring()
    p = F.characteristic()
    if not p and A.base_ring() not in (sa.QQ, sa.ZZ):
        return h * (1 / h.leading_coefficient())
    cs = h.coefficients()
    if not p and A.ngens() == 1 and A.base_ring() is sa.QQ:
        g = sa.gcd([c.numerator() for c in cs])
        if g.degree() <= 0:
            return h
        return h * (1 / F(g * _primitive(g.list())))
    m = sa.lcm([c.denominator() for c in cs])
    h = h * F(1 / sa.gcd([c.numerator() * (m // c.denominator()) for c in cs])) * F(m)
    if p:
        return h * F(1 / h.leading_coefficient().numerator().leading_coefficient())
    return h * F(_primitive([q for c in h.coefficients() for q in c.numerator().coefficients()]))


def _primitive(qs):
    """The number that makes the rational numbers qs integers without a common factor."""
    return _sa().lcm([q.denominator() for q in qs]) / _sa().gcd([q.numerator() for q in qs])


def fraction_root(f, n):
    """The n-th root of a fraction in lowest terms: that of the numerator
    over that of the denominator.  Where these have none, a unit common to
    the two may be in the way, as in (2*x^2)/(2*y^2).

    In several variables a root without a denominator is a polynomial, over
    QQ when f is over ZZ.

    EXAMPLES::

        sage: R.<x,y> = GF(5)[]; f = (2*x^2)/(2*(y + 1)^2)
        sage: from _sage_nthroot import fraction_root  # sagebrush only
        sage: fraction_root(f, 2)^2 == f  # sagebrush only
        True
        sage: (x^4/(y + 1)^4).nth_root(4).parent() == R.fraction_field(), ((x + 1)^4/1).nth_root(4).parent() is R
        (True, True)
    """
    import _sage_mpoly as _m
    r = _fraction_root(f, n)
    s = r._den
    if not isinstance(s, _m.MPolynomial) or not s.is_constant():
        return r
    R, QQ = s._ring, _sa().QQ
    if R._base is _sa().ZZ:
        return r._num.change_ring(QQ) * (1 / QQ(s.constant_coefficient()))
    return r._num if s == 1 else r


def _fraction_root(f, n):
    """fraction_root in the field of f."""
    import _sage_mpoly as _m
    a, b = f._num, f._den
    if not a.parent().characteristic() and _is_own_root(f, n):
        return f
    if isinstance(a, _m.MPolynomial) and n is not None and not isinstance(n, int) and (
            a.is_constant() and b.is_constant() and not a._ring.characteristic()):
        # (as the numbers: 5/2 is cut to 2)
        n = _cut(n)
    if isinstance(a, _m.MPolynomial) and isinstance(n, int) and n < 0 and a and a.is_constant() and b.is_constant() and (
            a._ring._base.is_field() and _m._ring_kind(a._ring._base) not in ("real", "complex")):
        return _fraction_root(1 / f, -n)
    n = _positive(n)
    if n == 1:
        return f
    if not hasattr(a, "nth_root"):
        raise NotImplementedError("n-th roots in %r are not available in sagebrush yet" % (f.parent(),))
    try:
        r, s = a.nth_root(n), b.nth_root(n)
    except ValueError as e:
        t = _unit_out(a, b)
        if t is None:
            raise
        try:
            r, s = t[0].nth_root(n), t[1].nth_root(n)
        except ValueError:
            raise e from None
    if isinstance(s, _m.MPolynomial) and s.is_constant() and s != 1 and s._ring._base.is_field():
        r, s = r * s._ring(1 / s.constant_coefficient()), s._ring.one()
    return type(f)(r, s)


# (the largest prime p for which Sage 10.10 has its own fractions over GF(p),
# with another message)
_SMALL_P = 46337


def fraction_power(f, e):
    """f^e for a fraction in one variable and a rational number e that isn't
    an integer: over QQ and ZZ the power of a root, refused elsewhere.

    EXAMPLES::

        sage: x = QQ['x'].gen(); (x^2/(x + 3)^4)^(3/2)
        x^3/(x^6 + 18*x^5 + 135*x^4 + 540*x^3 + 1215*x^2 + 1458*x + 729)
    """
    import _sage_mpoly as _m
    K = f._num.parent().base_ring()
    sa = _sa()
    if K is sa.QQ or K is sa.ZZ:
        return _fraction_root(f, int(e.denominator())) ** int(e.numerator())
    kind = _m._ring_kind(K)
    if kind == "mod" and int(K.characteristic()) == 2:
        raise TypeError("Only integral powers defined.")
    if kind == "mod" and int(K.characteristic()) <= _SMALL_P:
        raise TypeError("unable to convert rational %s to an integer" % e)
    if kind in ("mod", "ff"):
        raise TypeError("no conversion of this rational to integer")
    raise TypeError("non-integral exponents not supported")


# ------------------------------------------------------------------ rational numbers

def _exact_integer_root(a, n):
    """The integer r >= 0 with r^n = a, or None (a >= 0)."""
    if a < 2:
        return a
    if n >= a.bit_length():
        return None
    r = _sa()._iroot(a, n)
    return r if r ** n == a else None


def rational_root(x, n):
    """The n-th root of the rational number x, for n < 0 that of 1/x; n is cut
    to an integer.

    EXAMPLES::

        sage: (-27/64).nth_root(3), (16/81).nth_root(-4)
        (-3/4, 3/2)
        sage: (16/81).nth_root(9/2)
        2/3
    """
    n = _cut(n)
    if n == -_C_INT:
        raise ValueError("n (=%d) must be positive" % n)
    if n == 0:
        raise ValueError("n cannot be zero")
    a, b = int(x.numerator()), int(x.denominator())
    if n < 0:
        if not a:
            raise ZeroDivisionError("rational division by zero")
        a, b, n = (b, a, -n) if a > 0 else (-b, -a, -n)
    if a < 0 and n % 2 == 0:
        raise ValueError("cannot take even root of negative number")
    r = _exact_integer_root(abs(a), n)
    s = None if r is None else _exact_integer_root(b, n)
    if s is None:
        raise ValueError("not a perfect %s power" % _ordinal(n))
    return _sa().Rational._from_coprime_ints(-r if a < 0 else r, s)


# ------------------------------------------------------------------ real numbers

# (up to this size of N the integer root of N; beyond it powers of a candidate)
_ROOT_BITS = 12000


def real_root(m, e, p, n, rounding="RNDN"):
    """(m', e'): m' 2^e' is the n-th root of m 2^e, m > 0, rounded once to p
    bits; an exact root is given as it is.  RNDZ and RNDD round down, RNDU
    and RNDA up.

    With t = floor(root 2^j), of p + 1 bits, a root that isn't exact lies
    strictly between t and t + 1, and all numbers where the rounding changes
    are integers on this scale: a midpoint, of exactly p + 1 bits, is never
    a root, since its n-th power has more than p bits.

    EXAMPLES::

        sage: from _sage_nthroot import real_root  # sagebrush only
        sage: real_root(2, 0, 4, 2), real_root(2, 0, 4, 2, "RNDU"), real_root(27, 30, 53, 3)  # sagebrush only
        ((11, -3), (12, -3), (3, 10))
    """
    if n == 1:
        return m, e
    z = (m & -m).bit_length() - 1
    m, e = m >> z, e + z
    if m == 1:
        c = 1 if e % n == 0 else None
    else:
        c = _exact_integer_root(m, n) if e % n == 0 else None
    if c is not None:
        return c, e // n
    # (x = m 2^e = m 2^(1-b) 2^r 2^(q n): the root is y 2^q with 1 <= y < 2)
    b = m.bit_length()
    q, r = divmod(e + b - 1, n)
    k = r + n * p - (b - 1)
    if k < 0:  # (more bits in m than p: only a caller's m)
        raise ValueError("the mantissa has more than p bits")
    if n * (p + 2) <= _ROOT_BITS:
        t = _sa()._iroot(m << k, n)
    else:
        t = _floor_by_powers(m, k, n, p, r)
    up = t & 1 if rounding == "RNDN" else rounding in ("RNDU", "RNDA")
    return (t >> 1) + (1 if up else 0), q - p + 1


def _floor_by_powers(m, k, n, p, r):
    """floor((m 2^k)^(1/n)), of p + 1 bits, where m 2^k is no n-th power of
    an integer: a candidate from log and exp, moved until its power and that
    of the next integer enclose m 2^k."""
    from _sage_real import RealField_
    P = p + n.bit_length() + 32
    F = RealField_(P)
    y = ((F(m).log() + F(r + 1 - m.bit_length()) * F(2).log()) / F(n)).exp()
    y = y.exact_rational()
    t = (int(y.numerator()) << p) // int(y.denominator())
    while _power_exceeds(t, n, m, k, P):
        t -= 1
    while not _power_exceeds(t + 1, n, m, k, P):
        t += 1
    return t


def _power_exceeds(t, n, m, k, w):
    """Whether t^n > m 2^k, for t^n != m 2^k: t^n is enclosed in intervals
    of w bits, w doubled until they decide."""
    while True:
        lo = hi = 1
        x = 0
        for bit in bin(n)[2:]:
            lo, hi, x = lo * lo, hi * hi, 2 * x
            if bit == "1":
                lo, hi = lo * t, hi * t
            s = hi.bit_length() - w
            if s > 0:
                lo, hi, x = lo >> s, (hi >> s) + 1, x + s
        if _compare(lo, x, m, k) >= 0:
            return True
        if _compare(hi, x, m, k) <= 0:
            return False
        w *= 2


def _compare(a, x, b, y):
    """The sign of a 2^x - b 2^y, for a, b > 0."""
    d = a.bit_length() + x - b.bit_length() - y
    if d:
        return d
    if x > y:
        a <<= x - y
    else:
        b <<= y - x
    return (a > b) - (a < b)


def real_number_root(x, n, algorithm=0):
    """The n-th root of x in its real field, rounded once in that field's way;
    n is cut to an integer.
    algorithm must be a number, and has no other effect.

    EXAMPLES::

        sage: RR(5).nth_root(2)^2 == RR(5), RR(1024).nth_root(10), RR(-1/8).nth_root(3)
        (False, 2.00000000000000, -0.500000000000000)
    """
    from _sage_lang import RealNumber, _rr_from_mp, _rr_mp
    n = _cut(n)
    _cut(algorithm)
    if n <= 0:
        raise ValueError("n must be positive")
    if x != x or n == 1:
        return x
    if x < 0 and n % 2 == 0:
        raise ValueError("taking an even root of a negative number")
    if x == 0 or x + x == x:
        return x
    s, m, e = (int(a) for a in x.sign_mantissa_exponent())
    if not isinstance(x, RealNumber):
        from _sage_real import RealNumberMP
        F = x.parent()
        p, rnd = int(F.precision()), F.rounding_mode()
        if s < 0:
            rnd = {"RNDD": "RNDU", "RNDU": "RNDD"}.get(rnd, rnd)
        m, e = real_root(m, e, p, n, rnd)
        k = p - m.bit_length()
        return RealNumberMP(F, s * (m << k if k >= 0 else m >> -k), e - k)
    m, e = real_root(m, e, 53, n)
    if -1000 < e < 900:
        return RealNumber(float(s * m) * 2.0 ** e)
    F = _rr_mp()
    return _rr_from_mp(F(s * m) * F(2) ** e)

# ------------------------------------------------------------------ the radical of an ideal

def ideal_radical(I):
    """The radical of an ideal over QQ, a number field or a finite field, by
    its reduced Groebner basis for the order degrevlex, the smallest leading monomial
    first.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; R.ideal((x - y)^3*y^2, x*y^4).radical()
        Ideal (y) of Multivariate Polynomial Ring in x, y over Rational Field
        sage: S.<s,t> = GF(2)[]; S.ideal(s^4 + t^6, s*t^3 + t^2).radical().gens()
        [t^3 + s^2, s*t^2 + t, s^2*t + s, s^3 + t^2]
        sage: K.<w> = QuadraticField(-3); T.<x,y> = K[]; T.ideal((x^2 + 3)^2, (x - w)*y).radical().gens()
        [x*y + (-w)*y, x^2 + 3]
    """
    import _sage_mpoly as _m
    R = I._ring
    if not R._base.is_field():
        I._over_field("radical")
    if _m._ring_kind(R._base) not in ("QQ", "mod", "ff", "nf") or not R._base.is_field():
        raise NotImplementedError("radical for an ideal over %r is not available in sagebrush yet" % (R._base,))
    S = R if R._order._name == "degrevlex" else _m.MPolynomialRing(R._base, None, R._names, "degrevlex")
    J = _radical([_m.MPolynomial(S, g._d) for g in I._gens if g._d], S)
    out = J._basis_ideal(J._groebner())._gens
    if _m._ring_kind(R._base) == "nf":
        # (times the least integer that clears the denominators)
        out = [g * _sa().lcm([c.denominator() for c in g.coefficients()]) for g in out if g._d]
    return _m.MPolynomialIdeal(R, [_m.MPolynomial(R, g._d) for g in out if g._d])


def _ideal(gens, S):
    import _sage_mpoly as _m
    return _m.MPolynomialIdeal(S, [g for g in gens if g._d])


def _product_of_factors(f):
    """The product of the distinct irreducible factors of f, a constant apart."""
    r = f._ring.one()
    for g, _ in _layers(f):
        r = r * g
    return r


def _radical(gens, S):
    """The radical of (gens) as an ideal of S, a ring in degrevlex order."""
    import _sage_mpoly as _m
    J = _ideal(gens, S)
    G = list(J._groebner())
    if not G or G[0].is_constant():
        return J
    if len(G) == 1 or all(len(g._d) == 1 for g in G):
        # (a principal ideal, or one of monomials: factor by factor)
        return _ideal([_product_of_factors(g) for g in G], S)
    n = S._n
    lms = [frozenset(i for i, k in enumerate(g._leading()[0]) if k) for g in G]
    d = n - _m._least_cover(lms)
    # (variables that no leading monomial is made of alone are independent
    # modulo J, and d is the most there can be)
    rest = sorted(_cover(lms, n - d))
    u = [i for i in range(n) if i not in rest]
    hs = []
    for i in rest:
        if d:
            B = _lex_basis(G, [j for j in rest if j != i] + [i] + u, S)
            h = _least_alone(B, i, [j for j in rest if j != i])
        else:
            h = _minimal_polynomial(J, i)
        h = _product_of_factors(h)
        h = _m._primitive_part(h, i) if d else h
        # (Seidenberg's lemma asks for no common factor of h and its
        # derivative over the field of fractions in the variables u)
        if S.characteristic() and _m._deg(_m._gcd(h, _m._partial_derivative(h, i)), i) > 0:
            return _frobenius_step(G, S)
        hs.append(h)
    # (B, of the last i, is for the variables rest in their order)
    f = _leading_denominator(B, rest) if d else S.one()
    E = _saturated(G, f, S)
    more = [h for h in hs if E.reduce(h)._d]
    if more:
        E = _ideal(list(E._groebner()) + more, S)
        if d:
            B = _lex_basis(E._groebner(), rest + u, S)
            E = _saturated(E._groebner(), _leading_denominator(B, rest), S)
    if f.is_constant() or all(_in_radical(g, J) for g in E._groebner()):
        return E
    # J = (J : f^s) meet (J + (f^s)) once the quotients stay the same
    return E.intersection(_radical(G + [f], S))


def _cover(sets, k):
    """k elements that meet every one of the sets, None if there are none."""
    if not sets:
        return frozenset()
    if k:
        for x in sorted(min(sets, key=len)):
            c = _cover([t for t in sets if x not in t], k - 1)
            if c is not None:
                return c | {x}
    return None


def _lex_basis(G, order, S):
    """The reduced lexicographic basis of (G) for the variables in the given
    order, as polynomials of S."""
    import _sage_mpoly as _m
    L = _m.MPolynomialRing(S._base, None, tuple(S._names[i] for i in order), "lex")
    back = sorted(range(S._n), key=lambda k: order[k])
    return [_m.MPolynomial(S, {tuple(e[k] for k in back): c for e, c in g._d.items()})
            for g in _m.groebner_basis([_m.MPolynomial(L, {tuple(e[i] for i in order): c for e, c in g._d.items()}) for g in G], L)]


def _least_alone(B, i, others):
    """The element of B without the variables others, of least positive degree in x_i."""
    import _sage_mpoly as _m
    return min((g for g in B if _m._deg(g, i) > 0 and not any(e[j] for e in g._d for j in others)), key=lambda g: _m._deg(g, i))


def _leading_denominator(B, rest):
    """The squarefree lcm f of the leading coefficients of B, a lexicographic
    basis with the variables rest first, as polynomials in rest: (B) : f^oo
    is the part of (B) over the field of fractions in the other variables."""
    import _sage_mpoly as _m
    S = B[0]._ring
    lead = {}
    for g in B:
        at = lambda e: tuple(e[i] for i in rest)
        top = max(map(at, g._d))
        c = _m.MPolynomial(S, {tuple(0 if i in rest else a for i, a in enumerate(e)): c for e, c in g._d.items() if at(e) == top})
        if top not in lead or len(c._d) < len(lead[top]._d):
            lead[top] = c
    f = S.one()
    for t, c in lead.items():
        if not c.is_constant() and not any(s != t and _m._divides_e(s, t) for s in lead):
            c = _product_of_factors(c)
            f = f * _m._exact_div(c, _m._gcd(f, c))
    return f


def _minimal_polynomial(J, i):
    """The generator of J meet K[x_i], J of dimension 0: the first linear
    relation among the normal forms of 1, x_i, x_i^2, ..."""
    import _sage_mpoly as _m
    S = J._ring
    K = S._base
    x = S.gen(i)
    import _capacity
    limit, size = _capacity.heap_figure() // 4, 0
    rows = []  # (pivot, normal form with coefficient 1 there, combination of powers)
    v, k = S.one(), 0
    while True:
        w = {e: K(S._dom._out(c)) for e, c in v._d.items()}
        comb = {k: K(1)}
        for piv, row, cb in rows:
            c = w.get(piv)
            if c:
                for a, b in ((w, row), (comb, cb)):
                    for e, y in b.items():
                        z = a.get(e, 0) - c * y
                        if z:
                            a[e] = z
                        else:
                            a.pop(e, None)
        if not w:
            return _m.MPolynomial(S, {tuple(e if j == i else 0 for j in range(S._n)): S._dom._conv(c) for e, c in comb.items()})
        piv = next(iter(w))
        c = 1 / w[piv]
        rows.append((piv, {e: c * y for e, y in w.items()}, {e: c * y for e, y in comb.items()}))
        size += len(w) + len(comb)
        if 200 * size > limit:
            import _memguard
            raise _memguard.memory_guard("The radical of an ideal with more than %d points, counted with multiplicity" % k, 400 * size, limit, "one ideal")
        v, k = J.reduce(v * x), k + 1


def _saturated(G, f, S):
    """(G) : f^oo.  With a variable h that makes everything homogeneous and
    z = f as the last one, the basis for degrevlex is divided by powers of
    z; then h = 1 and z = f."""
    import _sage_mpoly as _m
    if f.is_constant():
        return _ideal(G, S)
    T = _m.MPolynomialRing(S._base, None, ("_h",) + S._names + ("_z",), "degrevlex")

    def homogeneous(g):
        d = max(sum(e) for e in g._d)
        return _m.MPolynomial(T, {(d - sum(e),) + e + (0,): c for e, c in g._d.items()})
    d = max(sum(e) for e in f._d)
    z = _m.MPolynomial(T, {(d - 1,) + (0,) * S._n + (1,): S._dom.one})
    out = []
    for g in _m.groebner_basis([homogeneous(g) for g in G] + [z - homogeneous(f)], T):
        low = min(e[-1] for e in g._d)
        parts = {}
        for e, c in g._d.items():
            parts.setdefault(e[-1] - low, {})[e[1:-1]] = c
        out.append(sum((_m.MPolynomial(S, t) * f ** k for k, t in parts.items()), S.zero()))
    return _ideal(out, S)


def _in_radical(g, J):
    """Whether a power of g is in J: 1 is in J + (1 - t g)."""
    import _sage_mpoly as _m
    if not J.reduce(g)._d:
        return True
    S = J._ring
    T = _m.MPolynomialRing(S._base, None, S._names + ("_t",), "degrevlex")
    lift = lambda f, k=0: _m.MPolynomial(T, {e + (k,): c for e, c in f._d.items()})
    B = _m.groebner_basis([lift(f) for f in J._groebner()] + [T.one() - lift(g, 1)], T)
    return B[0].is_constant()


def _frobenius_step(G, S):
    """The radical of (G) in characteristic p through the larger ideal of the
    g with g^p in (G): the polynomials in y_i = x_i^p of (G), the y_i renamed
    and the coefficients replaced by their p-th roots."""
    import _sage_mpoly as _m
    n, p = S._n, int(S.characteristic())
    q = int(S._base.order())
    L = _m.MPolynomialRing(S._base, None, S._names + tuple("_y%d" % i for i in range(n)), "lex")
    o = (0,) * n
    unit = lambda i, k: tuple(k if j == i else 0 for j in range(n))
    F = [_m.MPolynomial(L, {e + o: c for e, c in g._d.items()}) for g in G]
    F += [_m.MPolynomial(L, {unit(i, p) + o: L._dom.one}) - _m.MPolynomial(L, {o + unit(i, 1): L._dom.one}) for i in range(n)]
    dom = S._dom
    root = (lambda c: c) if q == p else lambda c: dom._conv(S._base(dom._out(c)) ** (q // p))
    B = [_m.MPolynomial(S, {e[n:]: root(c) for e, c in g._d.items()})
         for g in _m.groebner_basis(F, L) if not any(any(e[:n]) for e in g._d)]
    J = _ideal(G, S)
    if not any(J.reduce(g)._d for g in B):
        return J  # (g^p in J only for g in J)
    return _radical(B, S)
