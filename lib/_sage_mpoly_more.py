"""Multivariate polynomials: divisibility over Z/n, standard bases in the
local term orders (neglex, negdegrevlex, negdeglex), and Groebner bases over ZZ.

(Rarely used, so in its own module, imported when first needed.)
"""

import _sage_mpoly as _m


# ------------------------------------------------------------------ divisibility over Z/n

def divides(f, g):
    """Whether f divides g over a ring that is not a field.

    Over Z/n: by the Chinese remainder theorem modulo each prime power p^k.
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
    if _m._ring_kind(R._base) != "mod":
        return _m._exact_div(g, f) is not None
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


def normal_form(f, G):
    """A weak normal form of f by G (Mora's tangent cone algorithm): h with
    u f - h in the ideal of G for a unit u of the localization at the origin,
    h = 0 or its leading monomial divisible by none of G's.  With G a
    standard basis, h = 0 exactly when f is in the localized ideal."""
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

    def add(h):
        for i, g in enumerate(G):
            if not _m._is_coprime(g._leading()[0], h._leading()[0]):
                P.append((R._flat(_m._lcm_e(g._leading()[0], h._leading()[0])), i, len(G)))
        G.append(h)

    for f in F:
        h = normal_form(f, G)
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
        h = normal_form(s - t, G)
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


def _high_degree(lead, n):
    """A degree D with every monomial of degree >= D in the monomial ideal of
    lead, when it holds a power of each variable; else None."""
    pure = [None] * n
    for e in lead:
        s = [i for i, x in enumerate(e) if x]
        if len(s) == 1:
            i = s[0]
            pure[i] = e[i] if pure[i] is None else min(pure[i], e[i])
    if any(p is None for p in pure):
        return None
    return sum(p - 1 for p in pure) + 1


def _reduce_tails(G, R):
    """The basis with the tail terms that lie in the ideal removed: a unit
    factor dropped (x - x^2 is x times a unit), and in a zero-dimensional
    ideal every term reduced (from degree D on, all monomials are in the
    ideal, so the reduction ends)."""
    lead = [g._leading()[0] for g in G]
    G = [_m.MPolynomial(R, {e: R._dom.one}) if all(_m._divides_e(e, t) for t in g._d) else g for g, e in zip(G, lead)]
    D = _high_degree(lead, R._n)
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
            raise NotImplementedError("bases over ZZ in a local term order are available in sagebrush only for principal and homogeneous ideals")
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


def int_normal_form(f, G):
    """The normal form of f by the strong Groebner basis G over ZZ: 0 exactly
    when f is in the ideal."""
    R = f._ring
    if not R._order.is_global() and not all(_homogeneous(g) for g in G):
        raise NotImplementedError("reduction modulo an inhomogeneous ideal over ZZ in a local term order is not available in sagebrush yet")
    T = []
    for g in G:
        e, c = g._leading()
        T.append((e, int(c), {k: int(v) for k, v in g._d.items()}))
    d = _int_reduce({e: int(c) for e, c in f._d.items()}, T, R._key)
    return _m.MPolynomial(R, {e: R._dom._conv(c) for e, c in d.items()})


def compare(p, q):
    """-1, 0 or 1 for the order of two polynomials of one ring, as Sage's: by the first term, from the
    leading one, in which they differ.

    Over ZZ and QQ that is the sign of the leading coefficient of p - q.  Elsewhere, when both have the
    monomial, its coefficients are compared (residues by their representatives); when one has not, the
    coefficient's sign decides, a residue of a prime field GF(p), p < 2^29, or of Z/2^k being negative
    above half the modulus.  An irrational coefficient (or one outside the prime field) counts as positive.
    TypeError for two of those: they have no order here (Sage's depends on their representation).

    EXAMPLES::

        sage: R.<x,y> = ZZ[]; x - 1 < x, -x < R(1/1), min(x, x - 1), sorted([x, -x, x - y, R(-2), x + 1])
        (True, True, x - 1, [-x, -2, x - y, x, x + 1])
        sage: S.<x,y> = GF(5)[]; 4*x < S(1), 2*x > S(1), 2*x < 4*x, x - 1 < x
        (True, True, True, True)
    """
    R = p._ring
    k, a, b = R._key, p._terms(), q._terms()
    for (e, c), (g, d) in zip(a, b):
        if e != g:
            return _sign(R, c) if k(e) > k(g) else -_sign(R, d)
        if c != d:
            return _coefficient_order(R, c, d)
    if len(a) == len(b):
        return 0
    return _sign(R, a[len(b)][1]) if len(a) > len(b) else -_sign(R, b[len(a)][1])


def _prime_part(R, c):
    """c as a Fraction (a number field's) or an int (GF(p^k)'s) when it is in the prime field; None when it
    is not, and for another ring."""
    import _sage_ff
    c = R._dom._out(c)
    if type(c).__name__ in ("NumberFieldElement", "_RelativeElement"):
        return c._rational_() if c._is_rational() else None
    if type(c).__name__ == "FiniteFieldElement" and c.is_in_prime_field():
        return int(c._c[0]) if c._c else 0
    return None


def _sign(R, c):
    """The sign of the coefficient c of a term the other polynomial has not."""
    from sage_all import QQ, ZZ
    B = R._base
    if B is ZZ or B is QQ:
        return 1 if c > 0 else -1
    if _is_extension(B):
        c = _prime_part(R, c)
        if c is None:
            return 1
        n = int(B.characteristic())
        return (1 if c > 0 else -1) if not n else 1 if n >= 2 ** 29 or 2 * c <= n else -1
    n = int(B.characteristic()) if hasattr(B, "characteristic") else 0
    if n and (getattr(B, "_is_gf", False) and n < 2 ** 29 or n & (n - 1) == 0):
        return 1 if 2 * int(c) <= n else -1
    return 1


def _is_extension(B):
    return type(B).__name__ in ("NumberField_absolute", "NumberField_relative", "FiniteField_ext")


def _coefficient_order(R, c, d):
    B = R._base
    if _is_extension(B):
        u, v = _prime_part(R, c), _prime_part(R, d)
        if B.characteristic() and (u is None) != (v is None):
            return 1 if u is None else -1
        if u is None or v is None:
            raise TypeError("the elements %s and %s of %s have no order" % (R._dom._out(c), R._dom._out(d), B))
        return 1 if u > v else -1
    c, d = R._dom._out(c), R._dom._out(d)
    if hasattr(B, "_is_gf") or type(B).__name__ == "IntegerModRing_":
        c, d = int(c), int(d)
    return -1 if c < d else 1
