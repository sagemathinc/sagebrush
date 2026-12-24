"""Multivariate polynomials' work loaded on first use: n-th roots
(MPolynomial.nth_root and fractional powers) and the factorization over RR
and RDF of a polynomial in one variable."""

from fractions import Fraction as _F
import heapq
import math

from _sage_mpoly import MPolynomial, _deg, _generic_layers, _integral, _is_number_field, _ring_kind, _sa


def _nth_root(f, n):
    """The n-th root of a nonconstant f over an integral domain, from the
    squarefree layers: f is an n-th power when every multiplicity is a
    multiple of n and its scalar is an n-th power in the base ring."""
    R = f._ring
    dom = R._dom
    sfx = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    # (the trailing term, last variable first: it fixes the choice of root)
    first = lambda t: t[::-1]
    e = min(f._d, key=first)
    # (cheap necessary conditions first)
    if any(k % n for k in e) or any(k % n for k in f._leading()[0]):
        raise ValueError("not a %d%s power" % (n, sfx))
    if _ring_kind(R._base) in ("real", "complex"):
        r = _inexact_nth_root(f, n, e)
        if r is None:
            raise ValueError("not a %d%s power" % (n, sfx))
        return r
    if dom.generic:
        layers = _generic_layers(f)
    else:
        layers = list(f.squarefree_decomposition())
    if any(m % n for _, m in layers):
        raise ValueError("not a %d%s power" % (n, sfx))
    c = f._d[e]
    c = c if c == dom.one else _scalar_root(R, c, n)
    # Up to a scalar over the fraction field first (over ZZ the scaled
    # product is integral by Gauss's lemma).
    S = R.change_ring(_sa().QQ) if R._base is _sa().ZZ else R
    r = S.one()
    for h, m in layers:
        r = r * MPolynomial(S, h._d) ** (m // n)
    s = S._dom._mul(S._dom._conv(c), S._dom._inv(r._d[min(r._d, key=first)]))
    return MPolynomial(R, _integral(R, {t: S._dom._mul(v, s) for t, v in r._d.items()}))


def _inexact_nth_root(f, n, e):
    """The r over RR, RDF, CC or CDF with r^n == f, or None; e is the
    exponent of f's trailing term.

    From n*f*r' = f'*r, for the derivation that multiplies x^k by the weight
    of k: r's coefficients follow from the trailing one, in more precision
    than the field's.  Only an r whose rounded n-th power is f is returned
    (2*x^2 over RR has none: the square of 1.4142135623731*x is another
    polynomial); one is not always found where the coefficients of f were
    rounded.
    """
    R = f._ring
    K, dom = R._base, R._dom
    c = K(dom._out(f._d[e]))
    c = c if c == 1 else _inexact_root(K, c, n)
    if _mul_power(c, n) != K(dom._out(f._d[e])):
        return None
    sa = _sa()
    from _sage_rpoly import _info
    cplx, prec = _info(K)[1:]
    P = 4 * int(prec) + 128
    F = sa.RealField(P)
    if cplx:
        C = sa.ComplexField(P)
        lift, back = lambda a: C(F(a.real()), F(a.imag())), lambda a: K(a.real(), a.imag())
    else:
        lift, back = F, K
    top = [max(k[i] for k in f._d) for i in range(R._n)]
    M = 4 * max(top) + 1
    weight = lambda k: sum(a * M ** i for i, a in enumerate(k))
    # (relative exponents, the trailing term's weight being 0)
    terms = sorted((weight(k) - weight(e), tuple(a - b for a, b in zip(k, e)), lift(K(dom._out(a)))) for k, a in f._d.items())
    # (c^n itself, not its rounding, which f has)
    f0, terms = _mul_power(lift(c), n), terms[1:]
    size = max([abs(a / f0) for _, _, a in terms], default=F(1)) + 1
    start = tuple(a // n for a in e)
    # what counts as zero: first the rounding of this computation, then that
    # of a power computed in K
    for small in (F(2) ** (-2 * int(prec) - 64), F(2) ** (8 - int(prec))):
        small = small * abs(lift(c)) * size
        g = {0: (start, lift(c))}
        todo = {w: d for w, d, _ in terms}
        heap = list(todo)
        heapq.heapify(heap)
        while heap:
            k = heapq.heappop(heap)
            at = tuple(a + b for a, b in zip(start, todo.pop(k)))
            v = F(0)
            for w, _, a in terms:
                if w > k:
                    break
                b = g.get(k - w)
                if b is not None:
                    v = v + ((n + 1) * w - n * k) * a * b[1]
            v = v / (n * k * f0)
            if abs(v) <= small:
                continue
            if any(a < 0 or a * n > t for a, t in zip(at, top)):
                break  # (a term no root has)
            g[k] = at, v
            for w, d, _ in terms:
                if k + w not in todo:
                    todo[k + w] = tuple(a - b + c for a, b, c in zip(at, start, d))
                    heapq.heappush(heap, k + w)
        else:
            r = MPolynomial(R, {k: a for k, v in g.values() for a in (dom._conv(back(v)),) if a})
            if r ** n == f:
                return r
    return None


def _scalar_root(R, c, n):
    """An n-th root of the raw coefficient c, by the base ring's own choice."""
    K = R._base
    c = K(R._dom._out(c))
    if _ring_kind(K) in ("real", "complex"):
        return _inexact_root(K, c, n)
    if not _is_number_field(K):
        return c.nth_root(n)
    from _sage_poly import PolynomialRing
    t = PolynomialRing(K, "t").gen()
    roots = (t ** n - c).roots(multiplicities=False)
    if not roots:
        raise ValueError("%s not a %d-th root in %s" % (c, n, K))
    return roots[0]


def _mul_power(c, n):
    """c^n by multiplications, as a polynomial's (CDF's own power goes through
    logarithms: 1.4142135623730951^2 was 2.0; RR's rounds once)."""
    r = None
    while n:
        if n & 1:
            r = c if r is None else r * c
        n >>= 1
        if n:
            c = c * c
    return r


def _inexact_root(K, c, n):
    """The n-th root of c in RR, RDF, CC or CDF (rounded): the real one over
    the reals, the principal one over the complex numbers."""
    sa = _sa()
    from _sage_rpoly import _info
    cplx, prec = _info(K)[1:]
    F = sa.RealField(int(prec) + 64)
    if not cplx:
        # (a real field's own nth_root rounds once; an RDF element has none)
        return c.nth_root(n) if hasattr(c, "nth_root") else K(sa.RealField(53)(c).nth_root(n))
    a, b = F(c.real()), F(c.imag())
    r = (a * a + b * b).sqrt().nth_root(n)
    if b:
        t = 2 * (b / ((a * a + b * b).sqrt() + a)).arctan()
    else:
        # (the argument of -1 - 0.0*I is -pi)
        t = F(0) if a > 0 else -F.pi() if math.copysign(1.0, float(c.imag())) < 0 else F.pi()
    t = t / n
    x, y = r * t.cos(), r * t.sin()
    # (cos(pi/2) is zero, not 1e-36)
    tiny = r * F(2) ** (-int(prec) - 32)
    return K(F(0) if abs(x) < tiny else x, F(0) if abs(y) < tiny else y)


def _resolved_roots(g, prec):
    """The roots of the irreducible integer polynomial g (its coefficients,
    degree at least 2) as pairs of rational numbers (x, y), each coordinate
    zero exactly or within 2^-(prec + 10) of itself."""
    from _sage_qqbar import _separated_roots, _meets
    d = int(prec * 0.302) + 20
    even = not any(g[1::2])
    while d <= 6000:
        rs, d = _separated_roots(g, d)
        out = []
        for z in rs:
            x, y, r = z
            r = _F(r) * 2 ** (prec + 10)
            if abs(x) <= r:
                # (-conjugate(z) is a root when g(-t) = g(t); it is z if its
                # disk meets no other one: x = 0.  Otherwise x is not 0)
                if not even or sum(_meets((-x, y, z[2]), t) for t in rs) != 1:
                    break
                x = _F(0)
            if y and abs(y) <= r:
                break
            out.append((x, y))
        else:
            return out
        d *= 2
    raise ArithmeticError("could not compute the roots")


def _factor_real(f, i):
    """The monic linear and quadratic factors of f, over RR or RDF, in its
    one variable x_i.  The coefficients are rational numbers, so f is
    factored over QQ, which gives the multiplicities, and each factor's roots
    are algebraic numbers: only the results are rounded."""
    R = f._ring
    K = R._base
    sa = _sa()
    from _sage_poly import PolynomialRing
    from _sage_rpoly import _info
    cs = [sa.QQ(0)] * (_deg(f, i) + 1)
    for e, c in f._d.items():
        try:
            cs[e[i]] = sa.QQ(c.exact_rational() if hasattr(c, "exact_rational") else _F(float(c)))
        except (TypeError, ValueError, OverflowError):
            raise ValueError("cannot factor a polynomial with the coefficient %s" % c) from None
    prec = int(_info(K)[2])
    out = []
    for h, m in PolynomialRing(sa.QQ, "t", _internal=True)(cs).factor():
        if h.degree() == 1:
            out.append((1, int(m), (K(h[0] / h[1]),)))
            continue
        hs = [_F(c) for c in h.list()]
        den = math.lcm(*(c.denominator for c in hs))
        for x, y in _resolved_roots([int(c * den) for c in hs], prec):
            if not y:
                out.append((1, int(m), (K(sa.QQ(-x)),)))
            elif y > 0:
                out.append((2, int(m), (K(sa.QQ(-2 * x)), K(sa.QQ(x * x + y * y)))))
    gen = lambda k: (0,) * i + (k,) + (0,) * (R._n - i - 1)
    return [(MPolynomial(R, dict([(gen(d), R._dom.one)] + [(gen(d - 1 - j), c) for j, c in enumerate(cs)])), m) for d, m, cs in out]
