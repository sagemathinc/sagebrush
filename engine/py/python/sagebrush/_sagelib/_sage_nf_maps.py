"""Maps between absolute number fields: hom, embeddings, is_isomorphic and
optimized_representation of _sage_nf's NumberField_absolute. Kept apart from _sage_nf so that only users
of these methods load this code.

The roots come from p-adic lifting and LLL when that certifies the
whole list, else from factoring over the codomain. Each route, forced, and the
two agreeing (sagebrush only)::

    sage: x = polygen(QQ, 'x')
    sage: import _sage_nf_maps as S  # sagebrush only
    sage: A.<u> = NumberField(x^4 - 3*x^3 + 7*x - 11); B.<v> = NumberField((u^2 - u + 2).minpoly())
    sage: fast = S._padic_roots(A._f, B._f); len(fast)  # sagebrush only
    1
    sage: exact = B['y']([B(c) for c in A._uf]).roots(multiplicities=False)  # sagebrush only
    sage: [B._from_model([QQ(c) / d for c in C]) / A._d for C, d in fast] == exact  # sagebrush only
    True
    sage: S._padic_roots(NumberField(x^2 - 2, 'r')._f, NumberField(x^2 + 1, 'i')._f)  # sagebrush only
    []
    sage: S._padic_roots(NumberField(x^3 - 2, 's')._f, NumberField(x^3 - 3, 't')._f)  # sagebrush only
    []
    sage: S._padic_roots(NumberField(x - 3, 'w')._f, B._f)  # sagebrush only
    Traceback (most recent call last):
    ...
    _sage_nf_maps._NoFastPath
    sage: [phi(NumberField(x - 3, 'w').gen()) for phi in NumberField(x - 3, 'w').embeddings(B)]
    [3]

The text of an optimized field's embedding, read back and computed (sagebrush only)::

    sage: K = QuadraticField(45, 'a'); S._embedding(K, *S._polredabs(K))  # sagebrush only
    '-0.618033988749895?'
    sage: [str(c) for c in S._approx('0.50000000000000000? - 5.25?e6*I')]  # sagebrush only
    ['1/2', '-5250000']
    sage: S._error('0.50000000000000000? - 5.25?e6*I') == 10000 + 1/10^17, S._error('-1*I')  # sagebrush only
    (True, Fraction(0, 1))
"""

from fractions import Fraction as _F

from _sage_nf import NumberField_absolute, _generator_name, _nf, _q, _repr_poly, _sa, _unique


class _NoFastPath(Exception):
    """_padic_roots could not decide: the caller factors over L instead."""


def _int_disc(G):
    """The discriminant of a monic integer polynomial (constant term first):
    (-1)^(n(n-1)/2) Res(G, G'), the Sylvester determinant by Bareiss."""
    n = len(G) - 1
    a = list(reversed(G))
    b = list(reversed([i * G[i] for i in range(1, n + 1)]))
    w = 2 * n - 1
    S = [[0] * i + a + [0] * (w - len(a) - i) for i in range(n - 1)] + [[0] * i + b + [0] * (w - len(b) - i) for i in range(n)]
    sign, prev = 1, 1
    for k in range(w - 1):
        if S[k][k] == 0:
            for i in range(k + 1, w):
                if S[i][k] != 0:
                    S[k], S[i] = S[i], S[k]
                    sign = -sign
                    break
            else:
                return 0
        for i in range(k + 1, w):
            for j in range(k + 1, w):
                S[i][j] = (S[i][j] * S[k][k] - S[i][k] * S[k][j]) // prev
        prev = S[k][k]
    return (-1) ** (n * (n - 1) // 2) * sign * S[w - 1][w - 1]


def _peval(F, x, q):
    s = 0
    for c in reversed(F):
        s = (s * x + c) % q
    return s


def _hensel(F, r, p, N):
    """The root of F modulo p^N above the simple root r modulo p (Newton)."""
    dF = [i * F[i] for i in range(1, len(F))]
    x, k = r % p, 1
    while k < N:
        k = min(2 * k, N)
        q = p ** k
        x = (x - _peval(F, x, q) * pow(_peval(dF, x, q), -1, q)) % q
    return x


def _is_root_model(F, C, D, G):
    """Whether alpha = (sum C_i y^i) / D is a root of F in Z[y]/(G) (G monic):
    D^n F(alpha) = sum F_k C^k D^(n-k), computed exactly modulo G."""
    m = len(G) - 1

    def mulmod(u, v):
        w = [0] * (len(u) + len(v) - 1)
        for i, x in enumerate(u):
            if x:
                for j, y in enumerate(v):
                    w[i + j] += x * y
        for k in range(len(w) - 1, m - 1, -1):
            t = w[k]
            if t:
                for i in range(m + 1):
                    w[k - m + i] -= t * G[i]
        return (w + [0] * m)[:m]

    n = len(F) - 1
    s = [0] * m
    s[0] = F[n]
    for k in range(n - 1, -1, -1):  # Horner on D^n F(C / D)
        s = mulmod(s, list(C) + [0] * (m - len(C)))
        s[0] += F[k] * D ** (n - k)
    return all(x == 0 for x in s)


def _padic_roots(F, G):
    """The roots of the monic integer F in Q[y]/(G), G monic integer
    irreducible: [(C, D)], each root (sum C_i y^i) / D, all of them, each
    checked exactly.  Raises _NoFastPath when it cannot certify the list.

    A prime p not dividing disc(F) disc(G) at which G has a root gives a prime
    of degree 1 of the maximal order, whose residue field is F_p: the roots
    of F in L (algebraic integers) reduce to distinct roots of F mod p.  So
    each such prime bounds the number of roots, and a prime with no root of
    F mod p proves there is none.  At the prime with the fewest roots, each
    root of F mod p is lifted p-adically and its coordinates (numerators over
    D = |disc(G)|, a multiple of every denominator in O_L over Z[y]) are
    recovered by LLL, with increasing precision.  The list is complete when
    it reaches the smallest bound; otherwise the caller factors over L."""
    F = [int(c) for c in F]
    G = [int(c) for c in G]
    n, m = len(F) - 1, len(G) - 1
    if n < 2 or m < 2:
        raise _NoFastPath()
    nf = _nf()
    cands, p = [], 2
    while len(cands) < 20 and p < 60000:
        p += 1
        if any(p % d == 0 for d in range(2, int(p ** 0.5) + 1)):
            continue
        fg = nf.factor_mod(G, p)
        if any(int(e) > 1 for _, e in fg):
            continue
        lin = [(-int(g[0])) % p for g, e in fg if len(g) == 2]
        if not lin:
            continue
        ff = nf.factor_mod(F, p)
        if any(int(e) > 1 for _, e in ff):
            continue
        rf = [(-int(g[0])) % p for g, e in ff if len(g) == 2]
        if not rf:
            return []  # (proof: no root of F modulo a prime of degree 1)
        cands.append((len(rf), p, lin[0], rf))
    if not cands:
        raise _NoFastPath()
    k, p, r0, rf = min(cands)
    D = abs(_int_disc(G))
    found, done = [], set()
    bits = 64 * m + 2 * D.bit_length()
    idle = 0  # (doublings without a new root: two of them, and the caller factors instead)
    while bits <= 16384 * m and len(found) < k and idle < 2:
        before = len(found)
        N = bits // p.bit_length() + 1
        q = p ** N
        R = _hensel(G, r0, p, N)
        pw = [pow(R, i, q) for i in range(m)]
        M = max(1, int(round(q ** (1.0 / (m + 1))))) if q.bit_length() < 1000 else 1 << (q.bit_length() // (m + 1))
        for rho in rf:
            if rho in done:
                continue
            T = (D * _hensel(F, rho, p, N)) % q
            rows = [[q] + [0] * m]
            for i in range(1, m):
                rows.append([(-pw[i]) % q] + [int(j == i) for j in range(1, m)] + [0])
            rows.append([T] + [0] * (m - 1) + [M])
            for row in nf.lll(rows):
                if abs(row[-1]) == M:
                    C = [x if row[-1] == M else -x for x in row[:m]]
                    if sum(c * w for c, w in zip(C, pw)) % q == T and _is_root_model(F, C, D, G):
                        found.append((C, D))
                        done.add(rho)
                    break
        idle = idle + 1 if len(found) == before else 0
        bits *= 2
    if len(found) < k:
        raise _NoFastPath()
    return found


def _horner(coeffs, r, L):
    """sum(coeffs[i] * r^i) in L, exactly (coeffs rational, constant first)."""
    s = L(0)
    for c in reversed(coeffs):
        s = s * r + L(_q(c))
    return s


class NumberFieldHomomorphism:
    """A ring map between absolute number fields, determined by the image of
    the generator (checked by its maker: hom, embeddings)."""

    def __init__(self, domain, codomain, im_gen):
        self._domain, self._codomain, self._im = domain, codomain, im_gen

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def im_gens(self):
        return [self._im]

    def __call__(self, x):
        x = self._domain(x)
        return _horner(x.list(), self._im, self._codomain)

    def __eq__(self, other):
        return (isinstance(other, NumberFieldHomomorphism) and self._domain is other._domain
                and self._codomain is other._codomain and self._im == other._im)

    def __hash__(self):
        return hash((id(self._domain), id(self._codomain), repr(self._im)))

    def __repr__(self):
        if self._domain is self._codomain:
            return "Ring endomorphism of %r\n  Defn: %s |--> %r" % (self._domain, self._domain._name, self._im)
        return "Ring morphism:\n  From: %r\n  To:   %r\n  Defn: %s |--> %r" % (
            self._domain, self._codomain, self._domain._name, self._im)


def _roots_in(K, L):
    """The roots in the number field L of K's defining polynomial,
    each certified (f(r) == 0, evaluated exactly in L)."""
    if not isinstance(L, NumberField_absolute):
        raise NotImplementedError("maps from a number field to %r are not available in sagebrush yet" % (L,))
    try:
        ys = _padic_roots(K._f, L._f)
        roots = [L._from_model([_F(c, den) for c in cs]) / K._d for cs, den in ys]
    except _NoFastPath:
        # (the exact route: factoring over L)
        R = L["y"]
        f = R([L(c) for c in K._uf])
        roots = f.roots(multiplicities=False)
    for r in roots:
        if _horner(K._uf, r, L) != 0:  # (the certificate: never returned unchecked)
            raise RuntimeError("internal error: a root of %s in %r failed its check" % (_repr_poly(K._uf, "x"), L))
    return roots


def _hom(K, im_gens, codomain, check):
    """K.hom(im_gens, codomain, check)."""
    if not isinstance(im_gens, (list, tuple)) or len(im_gens) != 1:
        raise ValueError("number of images must equal number of generators")
    r = im_gens[0]
    if codomain is None:
        codomain = r.parent()
    if not isinstance(codomain, NumberField_absolute):
        # (a field of characteristic 0 has no map to one of positive characteristic: Sage's ValueError;
        # maps to other rings of characteristic 0 are not implemented here)
        char = getattr(codomain, "characteristic", None)
        if char is not None and char() != 0:
            raise ValueError("relations do not all (canonically) map to 0 under map determined by images of generators")
        raise NotImplementedError("maps from a number field to %r are not available in sagebrush yet" % (codomain,))
    r = codomain(r)
    if check and _horner(K._uf, r, codomain) != 0:
        raise ValueError("relations do not all (canonically) map to 0 under map determined by images of generators")
    return NumberFieldHomomorphism(K, codomain, r)


def _embeddings(K, L):
    """K.embeddings(L)."""
    if not isinstance(L, NumberField_absolute):
        raise NotImplementedError("embeddings of a number field into %r are not available in sagebrush yet" % (L,))
    if L.degree() % K._n:
        return []
    return [NumberFieldHomomorphism(K, L, r) for r in _roots_in(K, L)]


def _is_isomorphic(K, other):
    """K.is_isomorphic(other)."""
    if not isinstance(other, NumberField_absolute):
        raise NotImplementedError("is_isomorphic of a number field and %r is not available in sagebrush yet" % (other,))
    if K._n != other._n:
        return False
    if K._uf == other._uf:
        return True
    return bool(_roots_in(K, other))


# ---- optimized_representation

def _optimized(K, name, both_maps):
    """K.optimized_representation(name, both_maps)."""
    name = _generator_name(K._name if name is None else name)
    name += "_1" if name[-1].isdigit() else "1"
    P, alpha = _polredabs(K)
    L = NumberField_absolute(list(P), name, _embedding(K, P, alpha), irreducible=True)
    L._optimized_rep = L._emb is not None
    L = _unique(L)
    from_L = _hom(L, [alpha], K, True)
    if not both_maps:
        return L, from_L
    # (the inverse: K's generator as a polynomial in alpha, by linear algebra
    # over Q; both _hom calls check their relation exactly)
    n, M, power = K._n, [], K(1)
    for _ in range(n):
        M.append(power.list())
        power = power * alpha
    sa = _sa()
    c = sa.matrix(sa.QQ, M).solve_left(sa.vector(sa.QQ, K.gen().list()))
    r = L(list(c))
    if from_L(r) != K.gen():
        raise RuntimeError("internal error: the optimized representation's maps are not inverse to each other")
    return L, from_L, _hom(K, [r], L, True)


def _polredabs(K):
    """(P, alpha): the canonical defining polynomial P of K (integers,
    constant term first) and a root alpha of P in K, which is K's generator g
    if P is K's polynomial, -g if P is that of -g. Degree 1, where every
    P = x - r defines Q: r is the sign of g, as Sage has it."""
    r = getattr(K, "_polred", None)
    if r is not None:
        return r
    n, g = K._n, K.gen()
    if n == 1:
        q = g.list()[0]
        c = (q > 0) - (q < 0)
        r = K._polred = ([-c, 1], K(c))
        return r
    d = _nf().polredabs(K._f)
    P = d["poly"]
    if P == [c * (-1) ** (n - i) for i, c in enumerate(K._uf)]:
        alpha = -g
    else:
        alpha = K._from_model([_F(a, d["den"]) for a in d["alpha"]])
    if P == list(K._uf):
        alpha = g
    elif n == 2:
        # (of the two roots, Sage's: for x^2 - c the positive multiple of g
        # plus a rational; for x^2 - x + c so when g's trace is positive,
        # else the negative one)
        up = P[1] == 0 or K._uf[1] < 0
        if (alpha.list()[1] > 0) != up:
            alpha = -P[1] - alpha
    if _horner(P, alpha, K) != 0:  # (the certificate: P(alpha) == 0 in K)
        raise RuntimeError("internal error: polredabs gave a polynomial its root does not satisfy")
    r = K._polred = (P, alpha)
    return r


def _embedding(K, P, alpha):
    """The text of the optimized field's embedding: the value of alpha, a root
    of P, under K's embedding, or None if K has none. K's text gives its
    generator to about 15 digits: Newton's iteration finds a root of K's
    polynomial there, which must be the only one those digits allow
    (_root_near refuses otherwise), and the exact alpha gives the digits here.
    """
    n = getattr(K, "_cyclotomic_order", None)
    if K._emb is None and n is None:
        return None
    if len(P) == 2:
        return str(-P[0])
    if n is not None:
        import math
        t = 2 * math.pi / n
        z, err = (_F(math.cos(t)), _F(math.sin(t))), _F(1, 10 ** 15)
    else:
        z, err = _approx(K._emb), _error(K._emb)
    a = [_F(c) for c in alpha.list()]
    size = max(1, abs(z[0]) + abs(z[1]))
    bits = 400 + sum(int(c.numerator).bit_length() + int(c.denominator).bit_length() for c in list(K._uf) + a)
    bits += (K._n + 1) * (int(size) + 1).bit_length()
    z = _root_near([_F(c) for c in K._uf], z, err, bits)
    re, im = _ceval(a, z, bits)
    # (what is zero, or rational, is known exactly for a quadratic P alone;
    # otherwise a part below 2^-200 of the value is taken as 0)
    small = max(abs(re), abs(im)) / 2 ** 200
    if len(P) == 3:
        real = P[1] ** 2 > 4 * P[0]
        rtext = _digits(re) if real else _exact(_F(-P[1], 2))
        m = 4 * P[0] - P[1] ** 2
        import math
        r = math.isqrt(m) if m > 0 else 0
        itext = None if real else _exact(_F(r, 2)) if r * r == m else _digits(abs(im))
    else:
        rtext = _digits(re) if abs(re) > small else None
        itext = _digits(abs(im)) if abs(im) > small else None
    if itext is None:
        return rtext
    if rtext is None:
        return ("-" if im < 0 else "") + itext + "*I"
    return "%s %s %s*I" % (rtext, "-" if im < 0 else "+", itext)


def _approx(text):
    """(re, im), as Fractions, of an embedding's text: "1.4142?", "1*I",
    "-0.30? - 0.95?*I", "1.5?e6"."""
    parts = {"re": _F(0), "im": _F(0)}
    for t in text.replace(" - ", " -").replace(" + ", " ").split():
        k = "re"
        if t.endswith("*I"):
            t, k = t[:-2], "im"
        parts[k] = _F(t.replace("?", ""))
    return parts["re"], parts["im"]


def _error(text):
    """How far the value of an embedding's text can be from its digits: one
    unit in the last place of a part marked "?"; an exact part has none."""
    err = _F(0)
    for t in text.replace("*I", "").split():
        if "?" in t:
            digits, exp = t.split("?")
            places = len(digits.partition(".")[2])
            err += _F(10) ** ((int(exp[1:]) if exp else 0) - places)
    return err


def _fix(q, bits):
    """q rounded down to a multiple of 2^-bits."""
    return _F((q.numerator << bits) // q.denominator, 1 << bits)


def _ceval(c, z, bits):
    """sum(c[i] z^i), rounded to 2^-bits at each step."""
    x, y = z
    re, im = _F(0), _F(0)
    for a in reversed(c):
        re, im = _fix(re * x - im * y + a, bits), _fix(re * y + im * x, bits)
    return re, im


def _root_near(f, z, err, bits):
    """The one root of the squarefree f within err (in each part) of z, by
    Newton's iteration to about 2^-bits. It is proved to be the only one: at a
    root r, f(r + w) = w (g_0 + g_1 w + ...), which has no other zero with
    |w| <= t when |g_0| > sum |g_i| t^i; t is twice the box's diagonal."""
    df = [i * a for i, a in enumerate(f)][1:]
    z0, near = z, err + _F(1, 1 << (bits // 2))
    for _ in range(200):
        a, b = _ceval(f, z, bits)
        c, d = _ceval(df, z, bits)
        m = c * c + d * d
        if m == 0:
            break
        u, v = _fix((a * c + b * d) / m, bits), _fix((b * c - a * d) / m, bits)
        z = z[0] - u, z[1] - v
        if abs(u) + abs(v) < _F(1, 1 << (bits // 2)):
            if abs(z[0] - z0[0]) > near or abs(z[1] - z0[1]) > near:
                break
            # (the Taylor coefficients at z, by repeated synthetic division)
            g, taylor = [(_F(a), _F(0)) for a in f], []
            while g:
                q, s = [], (_F(0), _F(0))
                for x, y in reversed(g):
                    s = _fix(s[0] * z[0] - s[1] * z[1] + x, bits), _fix(s[0] * z[1] + s[1] * z[0] + y, bits)
                    q.append(s)
                taylor.append(q.pop())
                g = q[::-1]
            t, power, rest = 4 * near, _F(1), _F(0)
            for x, y in taylor[2:]:
                power *= t
                rest += (abs(x) + abs(y)) * power
            if max(abs(taylor[1][0]), abs(taylor[1][1])) > rest:
                return z
            break
    raise NotImplementedError("optimized_representation: the embedding's digits don't determine a root of %s; "
                              "not available in sagebrush yet" % _repr_poly(f, "x"))


def _exact(q):
    """The text of an exact rational part of an embedding (0: no text)."""
    if q == 0:
        return None
    if q.denominator == 1:
        return str(q.numerator)
    from _sage_real import RealIntervalField
    return repr(RealIntervalField(53)(_sa().QQ(q)))


def _digits(q):
    """The text of an irrational real number near q (to far more than 53
    bits): the interval of the two doubles around it, as Sage prints it."""
    import math
    f = float(q)
    # (a value within 2^-200 of a double is that double, such as the 1/2 of
    # zeta_12: a double on each side)
    if abs(q - _F(f)) * 2 ** 200 <= abs(q):
        lo, hi = math.nextafter(f, -math.inf), math.nextafter(f, math.inf)
    elif _F(f) < q:
        lo, hi = f, math.nextafter(f, math.inf)
    else:
        lo, hi = math.nextafter(f, -math.inf), f
    from _sage_real import RealIntervalField
    return repr(RealIntervalField(53)(_F(lo), _F(hi)))
