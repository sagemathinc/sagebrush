"""Multivariate polynomials: divisibility over Z/n, and standard bases in
the local term orders (neglex, negdegrevlex, negdeglex).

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
    monomial, tails reduced where that ends."""
    F = [f for f in F if f._d]
    one = (0,) * R._n
    G, P = [], []

    def add(h):
        for i, g in enumerate(G):
            if not _m._is_coprime(g._leading()[0], h._leading()[0]):
                P.append((R._flat(_m._lcm_e(g._leading()[0], h._leading()[0])), i, len(G)))
        G.append(_m._monic(h))

    for f in F:
        h = normal_form(f, G)
        if h._d:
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
