"""Multivariate polynomials' work loaded on first use: n-th roots
(MPolynomial.nth_root and fractional powers), the factorization over RR
and RDF of a polynomial in one variable, divisibility over Z/n, standard bases
in the local term orders, and Groebner bases over ZZ."""

from fractions import Fraction as _F
import itertools
import math
import heapq

import _sage_mpoly as _m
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


# ------------------------------------------------------------------ divisibility over Z/n

def divides(f, g):
    """Whether f divides g over Z/n: by the Chinese remainder theorem modulo each prime power p^k.
    There f = p^j f1 with f1 nonzero modulo p.  If p^j divides g too, f | g
    exactly when f1 divides g/p^j modulo p^(k-j), and since f1 is no zero
    divisor modulo p, the quotient is found one p-adic digit after another,
    each by an exact division over GF(p).  (Leading coefficients that are no
    units need no special case: over Z/4, 2*x + 1 is a unit, its own inverse,
    and divides everything.)

        sage: R.<x,y> = Zmod(4)[]; (2*x + 1).divides(R(1)), (2*x + 1)^2  # sagebrush only
        (True, 1)
        sage: S.<x,y> = Zmod(36)[]; h = 2*x + 3*y; h.divides(h*(5*x - 6*y + 1))  # sagebrush only
        True
        sage: (2*x).divides(x), (10*x).divides(2*x), (6*x + 18).divides(12*x*y)
        (False, True, True)
    """
    R = f._ring
    a = {e: int(c) for e, c in f._d.items()}
    b = {e: int(c) for e, c in g._d.items()}
    sa = _m._sa()
    return all(_divides_mod(R, a, b, int(p), int(k)) for p, k in sa.factor(sa.Integer(R.characteristic())))


def _valuation(n, p):
    v = 0
    while n % p == 0:
        n //= p
        v += 1
    return v


def _divides_mod(R, a, b, p, k):
    """Whether a divides b modulo p^k (dicts of integers)."""
    n = p ** k
    a = {e: c % n for e, c in a.items() if c % n}
    b = {e: c % n for e, c in b.items() if c % n}
    if not b or not a:
        return not b
    pj = p ** min(_valuation(c, p) for c in a.values())
    if any(c % pj for c in b.values()):
        return False
    n //= pj
    a = {e: c // pj for e, c in a.items()}
    b = {e: c // pj for e, c in b.items()}
    S = R.change_ring(_m._sa().GF(p))
    mod_p = lambda d: _m.MPolynomial(S, {e: c % p for e, c in d.items() if c % p})
    abar = mod_p(a)
    while n > 1:
        h = mod_p(b)
        if h._d:
            q = _m._exact_div(h, abar)
            if q is None:
                return False
            b = dict(b)
            for e, c in q._d.items():
                c = int(c)
                for t, v in a.items():
                    s = tuple(x + y for x, y in zip(e, t))
                    b[s] = b.get(s, 0) - c * v
        n //= p
        b = {e: c // p % n for e, c in b.items() if c // p % n}
    return True


# ------------------------------------------------------------------ local term orders

def _ecart(f):
    return max(sum(e) for e in f._d) - sum(f._leading()[0])


def _times(f, c, m):
    """c x^m f."""
    dom = f._ring._dom
    return {tuple(x + y for x, y in zip(e, m)): dom._mul(c, v) for e, v in f._d.items()}


def _cancel(h, g):
    """h minus the multiple of g that cancels its leading term."""
    R = h._ring
    dom = R._dom
    (eh, ch), (eg, cg) = h._leading(), g._leading()
    c = dom._div(ch, cg)
    d = dict(h._d)
    for e, v in _times(g, c, tuple(x - y for x, y in zip(eh, eg))).items():
        w = dom._sub(d[e] if e in d else dom.zero, v)
        if w if dom.generic else w != 0:
            d[e] = w
        else:
            d.pop(e, None)
    d.pop(eh, None)
    return _m.MPolynomial(R, d)


def _below(f, D):
    """f without its terms of degree D and more."""
    if all(sum(e) < D for e in f._d):
        return f
    return _m.MPolynomial(f._ring, {e: c for e, c in f._d.items() if sum(e) < D})


def normal_form(f, G, D=None):
    """A weak normal form of f by G (Mora's tangent cone algorithm): h with
    u f - h in the ideal of G for a unit u of the localization at the origin,
    h = 0 or its leading monomial divisible by none of G's.  With G a
    standard basis, h = 0 exactly when f is in the localized ideal.  With D,
    a degree from which on every monomial is in the ideal (_high_degree), those
    terms are dropped, and finitely many monomials are left: no other divisor
    than G's is needed for the reduction to end."""
    if D is not None:
        h = _below(f, D)
        while h._d:
            e = h._leading()[0]
            g = next((g for g in G if _m._divides_e(g._leading()[0], e)), None)
            if g is None:
                break
            h = _below(_cancel(h, g), D)
        return h
    T = [(_ecart(g), g) for g in G]
    h = f
    while h._d:
        e = h._leading()[0]
        best = None
        for t in T:
            if (best is None or t[0] < best[0]) and _m._divides_e(t[1]._leading()[0], e):
                best = t
        if best is None:
            break
        k = _ecart(h)
        if best[0] > k:
            T.append((k, h))
        h = _cancel(h, best[1])
    return h


def standard_basis(F, R):
    """The minimal standard basis of the ideal of F in the localization of R
    at the origin, for R's local term order: monic, by decreasing leading
    monomial, tails reduced where that ends.  Over Z/n only when each
    leading coefficient that comes up is a unit (then S-polynomials decide,
    as over a field); a ZeroDivisionError otherwise."""
    F = [f for f in F if f._d]
    if R._dom.generic and _m._ring_kind(R._base) != "mod" and not R._base.is_field():
        raise NotImplementedError("standard bases over %s are not available in sagebrush yet" % (R._base,))
    one = (0,) * R._n
    G, P = [], []
    degrees = R._order._name in _DEGREE_FIRST
    D = None

    def add(h):
        nonlocal D
        for i, g in enumerate(G):
            if not _m._is_coprime(g._leading()[0], h._leading()[0]):
                P.append((R._flat(_m._lcm_e(g._leading()[0], h._leading()[0])), i, len(G)))
        G.append(h)
        if degrees:
            # (all of degree D is in the ideal of G: modulo what comes later
            # it reduces to terms of higher degree, Nakayama's lemma)
            D = _high_degree([g._leading()[0] for g in G], R)

    for f in F:
        h = normal_form(f, G, D)
        if h._d:
            h = _m._monic(h)  # (an error for a leading coefficient that is no unit)
            if h._leading()[0] == one:
                return [R.one()]
            add(h)
    while P:
        # (the largest lcm first: the lowest order in a local ordering)
        P.sort()
        _, i, j = P.pop()
        a, b = G[i], G[j]
        ea, eb = a._leading()[0], b._leading()[0]
        l = _m._lcm_e(ea, eb)
        s = _m.MPolynomial(R, _times(a, R._dom.one, tuple(x - y for x, y in zip(l, ea))))
        t = _m.MPolynomial(R, _times(b, R._dom.one, tuple(x - y for x, y in zip(l, eb))))
        h = normal_form(s - t, G, D)
        if h._d:
            h = _m._monic(h)  # (an error for a leading coefficient that is no unit)
            if h._leading()[0] == one:
                return [R.one()]
            add(h)
    lead = [g._leading()[0] for g in G]
    keep = [g for i, g in enumerate(G)
            if not any(_m._divides_e(lead[j], lead[i]) and (lead[j] != lead[i] or j < i) for j in range(len(G)) if j != i)]
    keep = _reduce_tails(keep, R)
    keep.sort(key=lambda g: R._key(g._leading()[0]), reverse=True)
    return keep


_DEGREE_FIRST = ("negdegrevlex", "negdeglex")


def _high_degree(lead, R):
    """A degree D with every monomial of degree >= D in the ideal of a
    standard basis with leading monomials lead, when they hold a power of
    each variable; else None.

    With a degree first order a D for the monomial ideal of lead serves: what
    a monomial of that degree reduces to has no lower degree.  Otherwise (in
    neglex y^3 reduces to x*y - y^4 modulo y^2 + y^3 - x) D is the dimension s
    of the quotient, a local ring where products of s variables vanish; over
    Z/n they vanish modulo each prime, and D is s times the bits of n."""
    n = R._n
    pure = [None] * n
    for e in lead:
        s = [i for i, x in enumerate(e) if x]
        if len(s) == 1:
            i = s[0]
            pure[i] = e[i] if pure[i] is None else min(pure[i], e[i])
    if any(p is None for p in pure):
        return None
    if R._order._name in _DEGREE_FIRST:
        return sum(p - 1 for p in pure) + 1
    s = math.prod(pure)
    if s <= 1 << 12:
        s = sum(not any(_m._divides_e(l, e) for l in lead) for e in itertools.product(*map(range, pure)))
    k = 1 if R._base.is_field() else int(R._base.characteristic()).bit_length()
    return s * k


def _reduce_tails(G, R):
    """The basis with the tail terms that lie in the ideal removed: a unit
    factor dropped (x - x^2 is x times a unit), and in a zero-dimensional
    ideal every term reduced (from degree D on, all monomials are in the
    ideal, so the reduction ends).

    EXAMPLES::

        sage: R.<x,y> = PolynomialRing(QQ, order='neglex'); f = y^2 + y^3 - x
        sage: I = R.ideal(f, x^2); I.groebner_basis(), f in I, y^2 - x in I
        ([y^2 + y^3 - x, x^2], True, False)
    """
    lead = [g._leading()[0] for g in G]
    G = [_m.MPolynomial(R, {e: R._dom.one}) if all(_m._divides_e(e, t) for t in g._d) else g for g, e in zip(G, lead)]
    D = _high_degree(lead, R)
    if D is None:
        # (a tail monomial that is itself in the ideal goes)
        out = []
        for g, eg in zip(G, lead):
            d = {e: c for e, c in g._d.items()
                 if e == eg or not any(_m._divides_e(l, e) for l in lead)
                 or normal_form(_m.MPolynomial(R, {e: R._dom.one}), G)._d}
            out.append(_m.MPolynomial(R, d))
        return out
    dom, key = R._dom, R._key
    out = []
    for g, eg in zip(G, lead):
        p, r = dict(g._d), {eg: g._d[eg]}
        del p[eg]
        while p:
            e = max(p, key=key)
            c = p.pop(e)
            if sum(e) >= D:
                continue
            j = next((j for j, l in enumerate(lead) if _m._divides_e(l, e)), None)
            if j is None:
                r[e] = c
                continue
            m = tuple(x - y for x, y in zip(e, lead[j]))
            for t, v in _times(G[j], c, m).items():
                if t == e or sum(t) >= D:
                    continue
                w = dom._sub(p[t] if t in p else dom.zero, v)
                if w if dom.generic else w != 0:
                    p[t] = w
                else:
                    p.pop(t, None)
        out.append(_m.MPolynomial(R, r))
    return out


# ------------------------------------------------------------------ Groebner bases over ZZ

def _int_reduce(d, G, key, tail=True):
    """The normal form of the integer polynomial d ({exponents: coefficient})
    by G, a list of (exponents, coefficient > 0, dict) of leading terms: each
    term's coefficient is reduced into (-c/2, c/2] by the smallest leading
    coefficient c whose monomial divides the term's."""
    d, out = dict(d), {}
    while d:
        e = max(d, key=key)
        a = d.pop(e)
        best = None
        for t in G:
            if (best is None or t[1] < best[1]) and _m._divides_e(t[0], e):
                best = t
        if best is not None:
            c = best[1]
            q = -((c - 2 * a) // (2 * c))  # (a - q c lies in (-c/2, c/2])
            if q:
                a -= q * c
                m = tuple(x - y for x, y in zip(e, best[0]))
                for f, b in best[2].items():
                    if f != best[0]:
                        f = tuple(x + y for x, y in zip(f, m))
                        v = d.get(f, 0) - q * b
                        if v:
                            d[f] = v
                        else:
                            d.pop(f, None)
        if a:
            out[e] = a
            if not tail:
                out.update(d)
                break
    return out


def _homogeneous(f):
    return len({sum(e) for e in f._d}) < 2


def _drop_unit(f):
    """f over ZZ in a local order, without a factor 1 + (smaller terms),
    where f is one times its leading term (x - x^2 is x times a unit)."""
    e, c = f._leading()
    if all(_m._divides_e(e, t) and int(v) % int(c) == 0 for t, v in f._d.items()):
        return _m.MPolynomial(f._ring, {e: abs(c)})
    return f


def _combine(u, d, f, v, e, g):
    """u x^d f + v x^e g, for polynomials as dicts."""
    out = {}
    for c, m, h in ((u, d, f), (v, e, g)):
        for k, a in h.items():
            k = tuple(i + j for i, j in zip(k, m))
            t = out.get(k, 0) + c * a
            if t:
                out[k] = t
            else:
                out.pop(k, None)
    return out


# The most reduction steps of one weak normal form over ZZ in a local term order: past it the basis is refused (some
# inhomogeneous ideals make the coefficients and degrees grow without end here; a bound, never a wrong answer).
_LOCAL_INT_STEPS = 2000


def _local_int_form(G, f, key):
    """Mora's weak normal form over ZZ of f (a dict) by the triples (leading exponents, coefficient > 0, dict) in G:
    an h with u f - h in the ideal of G for some u of leading term 1, h empty or with a leading term that is no
    multiple of one of G's.  It ends over every Noetherian ring (Greuel and Pfister, A Singular Introduction to
    Commutative Algebra, 1.7)."""
    T = [(m, a, g, max(map(sum, g)) - sum(m)) for m, a, g in G]
    steps = 0
    while f:
        steps += 1
        if steps > _LOCAL_INT_STEPS:
            raise NotImplementedError("a standard basis over ZZ of this ideal in a local term order is not available in sagebrush yet (its reduction did not end within %d steps)" % _LOCAL_INT_STEPS)
        n = max(f, key=key)
        c = f[n]
        t = min((t for t in T if c % t[1] == 0 and _m._divides_e(t[0], n)), key=lambda t: t[3], default=None)
        if t is None:
            return f
        s = max(map(sum, f)) - sum(n)
        if t[3] > s:
            T.append((n, c, f, s))
        f = _combine(1, (0,) * len(n), f, -(c // t[1]), tuple(j - i for i, j in zip(t[0], n)), t[2])
    return f


def _local_int_basis(F, R):
    """A minimal strong standard basis over ZZ in a local term order, by decreasing leading monomial: Buchberger's
    algorithm with S- and G-polynomials as in int_basis, and Mora's normal form.  Tail terms seen to be in the ideal
    are dropped; unlike in a global order the basis isn't unique."""
    from math import gcd
    key, G, pairs = R._key, [], []

    def multiple(m, a, f):
        return all(c % a == 0 and _m._divides_e(m, k) for k, c in f.items())

    def add(f):
        m = max(f, key=key)
        if f[m] < 0:
            f = {k: -c for k, c in f.items()}
        if multiple(m, f[m], f):
            f = {m: f[m]}  # (a unit times its leading term)
        for i, (n, b, _) in enumerate(G):
            heapq.heappush(pairs, (sum(_m._lcm_e(m, n)), f[m] * b, i, len(G)))
        G.append((m, f[m], f))

    for f in sorted(({e: int(c) for e, c in f._d.items()} for f in F), key=len):
        f = _local_int_form(G, f, key)
        if f:
            add(f)
    while pairs:
        i, j = heapq.heappop(pairs)[2:]
        (m, a, f), (n, b, g) = G[i], G[j]
        l = _m._lcm_e(m, n)
        d, e = tuple(x - y for x, y in zip(l, m)), tuple(x - y for x, y in zip(l, n))
        w = gcd(a, b)
        u = pow(a // w, -1, b // w) if w != a and w != b else 0
        for h in (_combine(u, d, f, (w - u * a) // b, e, g) if u else {}, _combine(b // w, d, f, -(a // w), e, g)):
            h = _local_int_form(G, h, key)
            if h:
                add(h)
    M = []
    for t in sorted(G, key=lambda t: (sum(t[0]), t[1], len(t[2]))):
        if not any(t[1] % a == 0 and _m._divides_e(m, t[0]) for m, a, _ in M):
            M.append(t)
    more = True
    while more:
        more, one = False, [(m, a) for m, a, f in M if len(f) == 1]
        for i, (m, a, f) in enumerate(M):
            h = {k: c for k, c in f.items() if k == m or not any(c % b == 0 and _m._divides_e(n, k) for n, b in one)}
            if multiple(m, a, h):
                h = {m: a}
            if len(h) < len(f):
                M[i], more = (m, a, h), True
    out = [_m.MPolynomial(R, {e: R._dom._conv(c) for e, c in f.items()}) for _, _, f in M]
    if R._order._name in _DEGREE_FIRST and all(a == 1 for _, a, _ in M) and _high_degree([m for m, _, _ in M], R) is not None:
        # (leading coefficients 1 and a power of each variable among the leading terms: every monomial of degree D
        # is in the ideal, by Nakayama's lemma as over a field, so the tails reduce as there)
        out = _reduce_tails(out, R)
    out.sort(key=lambda g: key(g._leading()[0]), reverse=True)
    return out


def int_basis(F, R):
    """The reduced strong Groebner basis over ZZ of the ideal of F: the
    leading term of every element of the ideal, coefficient included, is a
    multiple of one of the basis.  (The basis over QQ generates a larger
    ideal: that of (2*x, 3*y) is [x, y].)

    Buchberger's algorithm over a principal ideal domain: for each pair the
    S-polynomial, and the G-polynomial, whose leading coefficient is the gcd
    of the two when neither divides the other.  The result is unique, tails
    being reduced into (-c/2, c/2], so equal ideals have equal bases.

        sage: R.<x,y> = ZZ[]; R.ideal(2*x, 3*y).groebner_basis(), R.ideal(6, 4*x).groebner_basis()
        ([x*y, 2*x, 3*y], [2*x, 6])
        sage: x in R.ideal(2*x), x*y in R.ideal(2*x, 3*y), R.ideal(2*x) == R.ideal(x)
        (False, True, False)
    """
    import heapq
    from math import gcd
    if not R._order.is_global():
        F = [_drop_unit(f) for f in F if f._d]
        if any(f._d == {(0,) * R._n: 1} for f in F):
            return [R.one()]
        if len({f if f._leading()[1] > 0 else -f for f in F}) == 1:
            # (the leading term of g f is the product of theirs)
            return [F[0] if F[0]._leading()[1] > 0 else -F[0]]
        if not all(_homogeneous(f) for f in F):
            return _local_int_basis(F, R)
        # (a homogeneous ideal: every step below stays in one degree, with
        # finitely many monomials, so it ends as in a global order)
    key = R._key
    G = {}  # index: (exponents, coefficient, dict)
    ordered = R._order.is_global()
    done, heap, count = set(), [], [0]
    todo = [{e: int(c) for e, c in f._d.items()} for f in F]

    def combine(s, a, t, b, l):
        # a * (s moved to the monomial l) + b * (t moved to l)
        r = {}
        for u, c in ((s, a), (t, b)):
            m = tuple(x - y for x, y in zip(l, u[0]))
            for f, v in u[2].items():
                f = tuple(x + y for x, y in zip(f, m))
                v = r.get(f, 0) + c * v
                if v:
                    r[f] = v
                else:
                    r.pop(f, None)
        return r

    while todo or heap:
        if todo:
            r = todo.pop()
        else:
            i, j = heapq.heappop(heap)[-1]
            done.add((i, j))
            if i not in G or j not in G:
                continue
            s, t = G[i], G[j]
            l = _m._lcm_e(s[0], t[0])
            a, b = s[1], t[1]
            g = gcd(a, b)
            if g != a and g != b and not any(u[1] <= g and g % u[1] == 0 and _m._divides_e(u[0], l) for u in G.values()):
                u = pow(a // g, -1, b // g)
                todo.append(combine(s, u, t, (g - u * a) // b, l))
            c = a * b // g
            if g == 1 and _m._is_coprime(s[0], t[0]):
                continue
            if any(k != i and k != j and c % u[1] == 0 and _m._divides_e(u[0], l)
                   and (min(i, k), max(i, k)) in done and (min(j, k), max(j, k)) in done for k, u in G.items()):
                continue
            r = combine(s, c // a, t, -(c // b), l)
        r = _int_reduce(r, list(G.values()), key)
        if not r:
            continue
        e = max(r, key=key)
        if r[e] < 0:
            r = {f: -c for f, c in r.items()}
        h = (e, r[e], r)
        for i in [i for i, u in G.items() if u[1] % h[1] == 0 and _m._divides_e(e, u[0])]:
            todo.append(G.pop(i)[2])
        n = count[0]
        count[0] += 1
        for i, u in G.items():
            l = _m._lcm_e(u[0], e)
            # (by degree first in a local order, whose smallest monomials
            # are those of the highest degree)
            heapq.heappush(heap, (0 if ordered else sum(l), key(l), i, n, (i, n)))
        G[n] = h
    B = sorted(G.values(), key=lambda t: key(t[0]), reverse=True)
    out = []
    for k, t in enumerate(B):
        d = _int_reduce({e: c for e, c in t[2].items() if e != t[0]}, B[k + 1:] + B[:k], key)
        d[t[0]] = t[1]
        out.append(_m.MPolynomial(R, {e: R._dom._conv(c) for e, c in d.items()}))
    return out


def _int_terms(G):
    out = []
    for g in G:
        e, c = g._leading()
        out.append((e, int(c), {k: int(v) for k, v in g._d.items()}))
    return out


def int_contains(f, G):
    """Whether f is in the ideal over ZZ with the strong basis G; in a local
    term order, in the ideal it generates in the localization."""
    if f._ring._order.is_global() or all(_homogeneous(g) for g in G):
        return not int_normal_form(f, G)._d
    return not _local_int_form(_int_terms(G), {e: int(c) for e, c in f._d.items()}, f._ring._key)


def int_normal_form(f, G):
    """The normal form of f by the strong Groebner basis G over ZZ: 0 exactly
    when f is in the ideal."""
    R = f._ring
    T = _int_terms(G)
    if not R._order.is_global() and not all(_homogeneous(g) for g in G):
        d = {e: int(c) for e, c in f._d.items()}
        if int_contains(f, G):
            return R.zero()
        if any(_m._divides_e(m, k) and not -a < 2 * c <= a for m, a, _ in T for k, c in d.items()):
            raise NotImplementedError("the normal form over ZZ of an element outside an inhomogeneous ideal, in a local term order, is not available in sagebrush yet")
        return f  # (no term of it can be reduced)
    d = _int_reduce({e: int(c) for e, c in f._d.items()}, T, R._key)
    return _m.MPolynomial(R, {e: R._dom._conv(c) for e, c in d.items()})
