"""4-descent on an elliptic curve over Q, from a 2-covering C: Y^2 = g(X).

The theory is that of Merriman, Siksek and Smart, Womack, and Fisher; this
follows T. Fisher, "Some improvements to 4-descent on an elliptic curve"
(ANTS VIII, LNCS 5011, 2008), sections 3 to 5.

Let a be the leading coefficient of g and F = Q[theta] = Q[X]/(g) its flex
algebra (here a field: g irreducible).  For xi in F* with
N(xi) = a mod squares, expanding

    X - theta = xi (x1 + x2 theta + x3 theta^2 + x4 theta^3)^2

in powers of theta and taking the coefficients of theta^2 and theta^3
gives a pair of quadrics in P^3: a 2-covering D of C, so a 4-covering of
the Jacobian E.  D depends only on the class of xi in F*/Q* F*^2.  It is
everywhere locally soluble exactly when, at every prime p (and at the real
place), xi lies in the image of C(Q_p) under x -> x - theta.  The xi that
can occur lie in F(S,2), S the primes dividing 2 a disc(g).

So the 4-Selmer elements above C are found by linear algebra over F_2:
F(S,2) from the class group computation (engine op bnf_relations, every
prime above S in its factor base: GRH, which project policy counts as
proven), the norm condition, and at each place the exact local image,
computed by a tree of p-adic discs on which the class of x - theta is
constant (the classes from engine op nf_local_classes).  Every local
image is checked to be a coset, as the theory says it is.

Everything is over the monic model h(T) = a^3 g(T/a), theta' = a theta:
x - theta = (a x - theta')/a, and the factor a is rational, so it does not
change classes modulo Q*.
"""

from fractions import Fraction as _F

_DEPTH = 200            # p-adic discs: a deeper tree is an error, never an answer
_EXTRA_CHARS = 48


def _v(n, p):
    if n == 0:
        raise ValueError("4-descent: the valuation of 0")
    v = 0
    while n % p == 0:
        n //= p
        v += 1
    return v


def _vq(x, p):
    x = _F(x)
    return _v(x.numerator, p) - _v(x.denominator, p)


def _legendre(u, p):
    r = pow(u % p, (p - 1) // 2, p)
    return -1 if r == p - 1 else r


def _is_square_qp(x, p):
    """Is the nonzero rational x a square in Q_p?"""
    x = _F(x)
    v = _vq(x, p)
    if v & 1:
        return False
    n = x.numerator // p ** max(v, 0)
    d = x.denominator // p ** max(-v, 0)
    if p == 2:
        return (n * d) % 8 == 1
    return _legendre(n * d, p) == 1


def _factor_small(n):
    n = abs(n)
    out = []
    q = 2
    while q * q <= n:
        if n % q == 0:
            out.append(q)
            while n % q == 0:
                n //= q
        q += 1 if q == 2 else 2
    if n > 1:
        out.append(n)
    return out


# ------------------------------------------------------------ F_2 algebra

def _reduce(m, basis):
    for b, piv in basis:
        if m >> piv & 1:
            m ^= b
    return m


def _add_basis(basis, m):
    m = _reduce(m, basis)
    if m:
        basis.append((m, m.bit_length() - 1))
        basis.sort(key=lambda t: -t[1])
        return True
    return False


def _span(vectors):
    basis = []
    for m in vectors:
        _add_basis(basis, m)
    return basis


def _combine(vecs, e):
    m, i = 0, 0
    while e:
        if e & 1:
            m ^= vecs[i]
        e >>= 1
        i += 1
    return m


def _nullspace(rows):
    """A basis of {e : sum e_i rows_i = 0} (rows: bit masks), as masks over the rows."""
    pivots, out = [], []
    for i, m in enumerate(rows):
        e = 1 << i
        for pm, pe, pb in pivots:
            if m >> pb & 1:
                m ^= pm
                e ^= pe
        if m:
            pivots.append((m, e, m.bit_length() - 1))
        else:
            out.append(e)
    return out


def _solve_affine(rows, target):
    """Some e with sum e_i rows_i = target, or None."""
    pivots = []
    for i, m in enumerate(rows):
        e = 1 << i
        for pm, pe, pb in pivots:
            if m >> pb & 1:
                m ^= pm
                e ^= pe
        if m:
            pivots.append((m, e, m.bit_length() - 1))
    # in insertion order: each pivot is zero at the earlier pivots' bits,
    # so a later step never sets a bit an earlier one cleared
    t, e = target, 0
    for pm, pe, pb in pivots:
        if t >> pb & 1:
            t ^= pm
            e ^= pe
    return e if t == 0 else None


# ------------------------------------------------------ the flex algebra

class _Algebra:
    """F = Q[t]/(h), h monic of degree 4 (constant term first); elements
    are lists of 4 Fractions over 1, t, t^2, t^3."""

    def __init__(self, h):
        self.h = [_F(c) for c in h]
        self.n = len(h) - 1

    def mul(self, x, y):
        n = self.n
        r = [_F(0)] * (2 * n - 1)
        for i, xi in enumerate(x):
            if xi:
                for j, yj in enumerate(y):
                    if yj:
                        r[i + j] += xi * yj
        for k in range(2 * n - 2, n - 1, -1):
            c = r[k]
            if c:
                r[k] = _F(0)
                for i in range(n):
                    r[k - n + i] -= c * self.h[i]
        return r[:n]

    def inverse(self, x):
        """x^-1 by solving x y = 1 (exact)."""
        n = self.n
        cols = []
        for j in range(n):
            e = [_F(int(i == j)) for i in range(n)]
            cols.append(self.mul(x, e))
        # solve sum y_j cols_j = 1
        M = [[cols[j][i] for j in range(n)] + [_F(int(i == 0))] for i in range(n)]
        for c in range(n):
            piv = next(r for r in range(c, n) if M[r][c] != 0)
            M[c], M[piv] = M[piv], M[c]
            inv = 1 / M[c][c]
            M[c] = [v * inv for v in M[c]]
            for r in range(n):
                if r != c and M[r][c] != 0:
                    f = M[r][c]
                    M[r] = [a - f * b for a, b in zip(M[r], M[c])]
        return [M[i][n] for i in range(n)]

    def norm(self, x):
        n = self.n
        rows = []
        for j in range(n):
            e = [_F(int(i == j)) for i in range(n)]
            rows.append(self.mul(x, e))
        return _det(rows)


def _det(M):
    M = [row[:] for row in M]
    n = len(M)
    d = _F(1)
    for c in range(n):
        piv = next((r for r in range(c, n) if M[r][c] != 0), None)
        if piv is None:
            return _F(0)
        if piv != c:
            M[c], M[piv] = M[piv], M[c]
            d = -d
        d *= M[c][c]
        for r in range(c + 1, n):
            if M[r][c] != 0:
                f = M[r][c] / M[c][c]
                M[r] = [a - f * b for a, b in zip(M[r], M[c])]
    return d


def _elem_arg(x):
    """An element as [numerators, common denominator] for the engine."""
    den = 1
    for c in x:
        den = den * c.denominator // _gcd(den, c.denominator)
    return [[str(int(c * den)) for c in x], str(den)]


def _gcd(a, b):
    while b:
        a, b = b, a % b
    return abs(a)


# ------------------------------------------------------- local classes

class _LocalAt:
    """The local classes of F at the primes above p, modulo Q_p*: a
    coordinate map to bit masks, with the image of Q_p* divided out."""

    def __init__(self, h, p, factors=None):
        self.h, self.p = h, p
        # the flex algebra as a product of fields Q[x]/(f_i): the classes
        # are computed in each factor (elements reduced mod f_i)
        self.factors = factors or [list(h)]
        rat = [-1, p]
        if p == 2:
            rat.append(5)
        else:
            u = 2
            while _legendre(u, p) != -1:
                u += 1
            rat.append(u)
        d = self._call([[_F(r), 0, 0, 0] for r in rat])
        self.primes = d["primes"]
        self.dims = [q["dim"] for q in self.primes]
        self.dim = sum(self.dims)
        self.modq = _span([self._mask(c) for c in d["coords"]])

    def _call(self, elems):
        from _sagebrush_lib._engine import call
        out = {"primes": [], "coords": [[] for _ in elems], "vals": [[] for _ in elems]}
        for f in self.factors:
            d = call("nf_local_classes", f=[str(int(c)) for c in f], p=self.p, m=2,
                     elems=[_elem_arg(_polmod([_F(c) for c in x], f)) for x in elems])
            out["primes"] += d["primes"]
            for i in range(len(elems)):
                out["coords"][i] += d["coords"][i]
                out["vals"][i] += d["vals"][i]
        return out

    def _mask(self, per):
        m, s = 0, 0
        for v, dim in zip(per, self.dims):
            for i, b in enumerate(v):
                if b:
                    m |= 1 << (s + i)
            s += dim
        return m

    def classes(self, elems):
        """(masks modulo Q_p*, exact valuations per prime) of the elements."""
        if not elems:
            return [], []
        d = self._call(elems)
        return [_reduce(self._mask(c), self.modq) for c in d["coords"]], d["vals"]

    def raw(self, elems):
        d = self._call(elems)
        return d["coords"], d["vals"]

    def replace(self, mask, i, comp):
        """mask with the coordinates of prime i replaced by comp (a list)."""
        s = sum(self.dims[:i])
        for j in range(self.dims[i]):
            mask &= ~(1 << (s + j))
            if comp[j]:
                mask |= 1 << (s + j)
        return mask


def _local_image(alg, a, g, p, loc):
    """The exact set {class(x - theta) : (x, y) in C(Q_p)} modulo Q_p*, as
    bit masks (a coset of a subgroup, checked by the caller).

    Two charts: x in Z_p (element a x - theta'), and x = 1/t with t in p Z_p
    (element a - t theta'; t = 0 is the point at infinity).  On a disc
    z0 + p^k Z_p the class is constant once, at every prime P above p,
    k e_P - v_P(E(z0)/beta) >= 2 e_P v_p(2) + 1, where E(z) = alpha + z beta
    is the chart's element.  A disc around a p-adic root r of the chart's
    quartic G, at a degree-1 prime P where only P fails the test, has one
    class: G(z) = (z - r) H(z) square forces the P-component to be the
    class of beta G'(r)."""
    h = alg.h
    one = [_F(1), _F(0), _F(0), _F(0)]
    th = [_F(0), _F(1), _F(0), _F(0)]
    _, vth = loc.raw([th])
    vth = vth[0]
    e2 = [q["e"] * (1 if p == 2 else 0) for q in loc.primes]
    out = set()
    gx = lambda x: sum(c * x ** i for i, c in enumerate(g))          # g constant term first
    gs = list(reversed(g))                                             # g*(t) = t^4 g(1/t)
    gt = lambda t: sum(c * t ** i for i, c in enumerate(gs))
    # E(z) = alpha + z beta in each chart, with root r of the component:
    # chart x: E = a x - theta', beta = a, r = theta'/a, G = g;
    # chart t: E = a - t theta', beta = -theta', r = a/theta', G = g*.
    # Near r, G(z) = (z - r) H(z) is a square exactly when z - r has the
    # class of H(r) = G'(r), so E = beta (z - r) has the class of beta G'(r).
    def g_prime_at(poly, z):
        acc = [_F(0)] * 4
        for i in range(1, len(poly)):
            term = one
            for _ in range(i - 1):
                term = alg.mul(term, z)
            acc = [u + i * poly[i] * w for u, w in zip(acc, term)]
        return acc
    th_over_a = [c / a for c in th]
    a_over_th = [c * a for c in alg.inverse(th)]
    forced_x = alg.mul([_F(a), 0, 0, 0], g_prime_at(g, th_over_a))
    forced_t = alg.mul([-c for c in th], g_prime_at(gs, a_over_th))
    fx, _ = loc.raw([forced_x])
    ft, _ = loc.raw([forced_t])
    charts = [
        ("x", lambda z: [_F(a) * z, _F(-1), _F(0), _F(0)], gx, [q["e"] * _vq(a, p) for q in loc.primes], fx[0],
         [(_F(r), 1) for r in range(p)]),
        ("t", lambda z: [_F(a), -z, _F(0), _F(0)], gt, vth, ft[0], [(_F(0), 1)]),
    ]
    for name, elem, G, vbeta, forced, start in charts:
        stack = list(start)
        while stack:
            batch, stack = stack[:64], stack[64:]
            masks, vals = loc.classes([elem(z0) for z0, k in batch])
            raws, _ = loc.raw([elem(z0) for z0, k in batch])
            for (z0, k), m, vv, raw in zip(batch, masks, vals, raws):
                if k > _DEPTH:
                    raise ArithmeticError("4-descent: the p-adic disc tree passed depth %d at p = %d" % (_DEPTH, p))
                fails = []
                for i, q in enumerate(loc.primes):
                    if k * q["e"] - (vv[i] - vbeta[i]) < 2 * e2[i] + 1:
                        fails.append(i)
                if not fails:
                    if G(z0) != 0 and _is_square_qp(G(z0), p):
                        out.add(m)
                    continue
                if len(fails) == 1:
                    i = fails[0]
                    q = loc.primes[i]
                    # a degree-1 prime whose root lies in the disc
                    if q["e"] == 1 and q["f"] == 1 and vv[i] - vbeta[i] >= k:
                        mm = loc.replace(loc._mask(raw), i, forced[i])
                        out.add(_reduce(mm, loc.modq))
                        continue
                for r in range(p):
                    stack.append((z0 + r * _F(p) ** k, k + 1))
    return out


def _sturm(f):
    """The Sturm sequence of f (Fractions, constant term first)."""
    def deriv(p):
        return [i * c for i, c in enumerate(p)][1:]
    def rem(p, q):
        p = list(p)
        while len(p) >= len(q) and any(p):
            c = p[-1] / q[-1]
            k = len(p) - len(q)
            for i, qc in enumerate(q):
                p[k + i] -= c * qc
            p.pop()
            while p and p[-1] == 0:
                p.pop()
        return p
    seq = [list(f), deriv(f)]
    while True:
        r = rem(seq[-2], seq[-1])
        if not r:
            return seq
        seq.append([-c for c in r])


def _peval(f, x):
    v = _F(0)
    for c in reversed(f):
        v = v * x + c
    return v


def _sign_changes(seq, x):
    signs = [v for v in (_peval(p, x) for p in seq) if v != 0]
    return sum(1 for u, w in zip(signs, signs[1:]) if (u < 0) != (w < 0))


def _real_roots_isolated(f):
    """Disjoint rational intervals (lo, hi), increasing, each holding
    exactly one real root of the squarefree f, its ends not roots (Sturm)."""
    seq = _sturm(f)
    B = 1 + sum(abs(c) for c in f[:-1]) / abs(f[-1])        # Cauchy's bound
    out = []
    stack = [(-B, B)]
    while stack:
        lo, hi = stack.pop()
        n = _sign_changes(seq, lo) - _sign_changes(seq, hi)
        if n == 0:
            continue
        if n == 1:
            out.append((lo, hi))
            continue
        mid = (lo + hi) / 2
        if _peval(f, mid) == 0:
            mid += (hi - lo) / 7
        stack += [(lo, mid), (mid, hi)]
    return sorted(out), seq


def _refine(f, seq, iv):
    lo, hi = iv
    mid = (lo + hi) / 2
    if _peval(f, mid) == 0:
        mid += (hi - lo) / 7
    if _sign_changes(seq, lo) - _sign_changes(seq, mid) == 1:
        return (lo, mid)
    return (mid, hi)


def _interval_eval(x, lo, hi):
    """An enclosure of the polynomial x (constant first) on [lo, hi]."""
    vlo = vhi = _F(0)
    for c in reversed(x):
        cands = [vlo * lo, vlo * hi, vhi * lo, vhi * hi]
        vlo, vhi = min(cands) + c, max(cands) + c
    return vlo, vhi


def _real_image(alg, a, g, gens):
    """The real place, exactly: (sign vectors of the generators at the real
    roots of h, the image of C(R)), modulo the all-ones vector (R* = +-1).
    The real roots are isolated by Sturm sequences over Q; a sign at a root
    is read off an exact interval enclosure, refining the root's interval
    until the enclosure misses 0 (it does: the generators are units)."""
    h = alg.h
    ivs, seq = _real_roots_isolated(h)
    nr = len(ivs)
    allones = (1 << nr) - 1
    def sign_vec(x):
        m = 0
        for i in range(nr):
            iv = ivs[i]
            for _ in range(4000):
                lo, hi = _interval_eval(x, *iv)
                if lo > 0 or hi < 0:
                    break
                iv = _refine(h, seq, iv)
            else:
                raise ArithmeticError("4-descent: no sign found at a real root")
            ivs[i] = iv
            if hi < 0:
                m |= 1 << i
        return m
    def modq(m):
        return min(m, m ^ allones) if nr else 0
    gsig = [modq(sign_vec(x)) for x in gens]
    img = set()
    # points x with a x in each gap between the isolated roots theta'_i of h
    # (the roots of g are theta'_i / a), and x = oo
    ts = []
    if ivs:
        ts.append(ivs[0][0] - 1)
        ts.append(ivs[-1][1] + 1)
        for (l1, h1), (l2, h2) in zip(ivs, ivs[1:]):
            ts.append((h1 + l2) / 2)
    else:
        ts.append(_F(0))
    for t in ts:
        x = t / a
        if _peval([_F(c) for c in g], x) > 0:
            m = 0
            for i, (lo, hi) in enumerate(ivs):
                # t lies outside every interval: sign of t - theta'_i
                if t < lo:
                    m |= 1 << i
            img.add(modq(m))
    if a > 0:
        img.add(0)
    return nr, gsig, img, modq


def _coset(img):
    """img (a set of masks) as (base, subgroup basis), checked to be a coset."""
    img = sorted(img)
    if not img:
        return None
    base = img[0]
    W = _span([m ^ base for m in img])
    size = 1 << len(W)
    if size != len(img):
        raise ArithmeticError("4-descent: a local image of %d classes is not a coset (span %d)" % (len(img), size))
    return base, W


def _bad_primes_at_most(g, B):
    """Are 2 and the primes of the leading coefficient and of the
    discriminant of g (integer coefficients, constant term first), the
    primes where four_descent works p-adically, all at most B?  Trial
    division by q <= B only: a cofactor > 1 left over has a prime factor
    above B.  (four_descent's time at p grows about linearly with p: one
    disc per residue mod p.)"""
    g = [int(c) for c in g]
    for n in (g[4], _disc_quartic(g)):
        n = abs(n)
        q = 2
        while q <= B and n > 1:
            while n % q == 0:
                n //= q
            q += 1 if q == 2 else 2
        if n > 1:
            return False
    return True


def four_descent(g, verbose=False, merge=True, max_classes=None):
    """The 4-coverings above the 2-covering Y^2 = g(X) (g: integer
    coefficients, constant term first, irreducible of degree 4):
    a dict with 'coverings' (pairs of quadrics, as 4 x 4 symmetric
    matrices of Fractions, one per class of F*/Q* F*^2 that is everywhere
    locally soluble), 'xi' (the classes), 'dim' (of the fiber's subgroup,
    or None when the fiber is empty) and 'assumes'.  With merge=False,
    one covering per class of F*/Q* F*^2 (as Magma's FourDescent lists
    them), without merging the classes an automorphism of g relates.
    With max_classes, a fiber of more classes returns 'coverings' None
    (nonempty, no models made)."""
    from _sagebrush_lib._engine import call
    from _erh import unproven
    g = [int(c) for c in g]
    if len(g) != 5 or g[4] == 0:
        raise ValueError("4-descent needs a quartic")
    e_, d_, c_, b_, a = g
    h = [a ** 3 * e_, a ** 2 * d_, a * c_, b_, 1]
    alg = _Algebra(h)
    disc = _disc_quartic(g)
    S = sorted(set([2] + _factor_small(a) + _factor_small(disc)))
    fac = call("factor", f=[str(x) for x in h])["factors"]
    if any(m > 1 for _, m in fac):
        raise ValueError("4-descent: the quartic is not squarefree")
    facs = [[int(c) for c in f] for f, _ in fac]
    if any(len(f) == 2 for f in facs):
        raise ValueError("4-descent: the quartic has a rational root")
    idem = _idempotents(alg, facs)
    gens, rows_blocks, fb_all, assumes_all, certified, dim_F, cyc = [], [], [], [], True, 0, []
    for f, eps in zip(facs, idem):
        try:
            d = call("bnf_relations", f=[str(x) for x in f], extra=S)
        except (ValueError, RuntimeError) as err:
            raise NotImplementedError("4-descent: the class group of the flex field: %s" % err)
        fb = [tuple(q) for q in d["fb"]]
        n_f = len(f) - 1
        def lift(y, eps=eps):
            # y in Q[x]/(f) -> F with the other components 1
            yy = [_F(c) for c in y] + [_F(0)] * (4 - len(y))
            one = [_F(1), _F(0), _F(0), _F(0)]
            return [u + w - z for u, w, z in zip(alg.mul(yy, eps), one, eps)]
        gam = [[_F(int(x), int(den)) for x in num] for num, den in d["elems"]]
        inS = [q[0] in S for q in fb]
        nonS = [j for j in range(len(fb)) if not inS[j]]
        col = {j: i for i, j in enumerate(nonS)}
        block = [0]
        for rel in d["rels"]:
            m = 0
            for j, ex in rel:
                if j in col and ex & 1:
                    m ^= 1 << col[j]
            block.append(m)
        dim_F += (d["r1"] + d["r2"] - 1) + 1 + len(fb) - len(_span(block))
        gens += [lift([_F(-1)] + [_F(0)] * (n_f - 1))] + [lift(y) for y in gam]
        rows_blocks.append((block, len(nonS)))
        fb_all += fb
        assumes_all += d.get("assumes", ["GRH"])
        certified = certified and bool(d.get("certified", False))
        cyc.append(d["cyc"])
    # valuations off S, block-diagonal over the factors
    rows, shift = [], 0
    for block, width in rows_blocks:
        rows += [m << shift for m in block]
        shift += width
    ker = _nullspace(rows)
    gam = gens
    fb = fb_all
    # quadratic characters at degree-1 primes outside the factor base: a
    # basis of F(S,2) among the kernel vectors
    fbp = {q[0] for q in fb}
    chars = []
    q = 101
    while len(chars) < dim_F + _EXTRA_CHARS:
        q += 2
        if any(q % s == 0 for s in range(3, int(q ** 0.5) + 1, 2)) or q in fbp or disc % q == 0:
            continue
        if any(x.denominator % q == 0 for y in gam for x in y):
            continue
        for t0 in range(q):
            if sum(c * pow(t0, i, q) for i, c in enumerate(h)) % q == 0:
                chars.append((q, t0))
    def char_vec(y):
        m = 0
        for i, (q, t0) in enumerate(chars):
            v = sum((x.numerator * pow(x.denominator, -1, q)) * pow(t0, j, q) for j, x in enumerate(y)) % q
            if v == 0:
                raise ArithmeticError("4-descent: a character at a factor-base prime")
            if _legendre(v, q) == -1:
                m |= 1 << i
        return m
    cv = [char_vec(y) for y in gens]
    chosen, cbasis = [], []
    for e in ker:
        if _add_basis(cbasis, _combine(cv, e)):
            chosen.append(e)
    if len(chosen) != dim_F:
        raise ArithmeticError("4-descent: F(S,2) has dimension %d by the characters, %d by the relations" % (len(chosen), dim_F))
    # Q(S,2) inside F(S,2): the rational elements -1 and p in S, as
    # combinations of the chosen basis (through the characters)
    def express(y):
        target = char_vec(y)
        e = _solve_affine([_combine(cv, c) for c in chosen], target)
        if e is None:
            raise ArithmeticError("4-descent: a rational element outside F(S,2)")
        return e
    modq = _span([express([_F(r), 0, 0, 0]) for r in [-1] + S])
    # the norm condition: N(xi) = a mod squares, on the classes of the norms in Q(S,2)
    def qvec(r):
        r = _F(r)
        m = int(r < 0)
        for i, p in enumerate(S):
            if _vq(r, p) & 1:
                m |= 1 << (i + 1)
        return m
    norms = [qvec(alg.norm(y)) for y in gens]
    nrows = [_combine(norms, c) for c in chosen]
    nker = _nullspace(nrows)
    e0 = _solve_affine(nrows, qvec(a))
    assumes = unproven(sorted(set(assumes_all)) or ["GRH"])
    # The norm condition first only when the 2-covering is decided soluble
    # everywhere by the exact local test (fast); otherwise the places come
    # first, so that a 2-covering insoluble somewhere is reported as such
    # ("C(R) is empty", "C(Q_p) is empty"), never as a descent result.
    if e0 is None and _decided_els(g, S):
        return {"coverings": [], "xi": [], "dim": None, "assumes": assumes, "certified": certified, "S": S, "reason": "no element of norm a"}
    # local conditions, as affine conditions on the coefficient vector over chosen
    places = []
    nr, gsig, rimg, rmod = _real_image(alg, a, g, gens)
    rco = _coset(rimg)
    if rco is None:
        return {"coverings": [], "xi": [], "dim": None, "assumes": assumes, "certified": certified, "S": S, "reason": "C(R) is empty"}
    places.append(("oo", [rmod(_combine(gsig, c)) for c in chosen], rco, lambda m: rmod(m)))
    for p in S:
        loc = _LocalAt(h, p, facs)
        gm, _ = loc.classes(gens)
        img = _local_image(alg, a, g, p, loc)
        co = _coset(img)
        if co is None:
            return {"coverings": [], "xi": [], "dim": None, "assumes": assumes, "certified": certified, "S": S, "reason": "C(Q_%d) is empty" % p}
        places.append((p, [_reduce(_combine(gm, c), loc.modq) for c in chosen], co, lambda m, loc=loc: _reduce(m, loc.modq)))
        if verbose:
            print("p = %d: primes %s, image %d classes" % (p, [(q["e"], q["f"]) for q in loc.primes], len(img)))
    if e0 is None:
        return {"coverings": [], "xi": [], "dim": None, "assumes": assumes, "certified": certified, "S": S, "reason": "no element of norm a"}
    # xi = e0 + sum t_j nker_j (over chosen); condition at each place:
    # loc(xi) - base in W, i.e. its reduction by W vanishes
    def loc_of(place, e):
        return place[3](_combine(place[1], e))
    nk = len(nker)
    cond_rows = [0] * nk
    target = 0
    shift = 0
    for pl in places:
        base, W = pl[2]
        width = 64 * 8
        t0 = _reduce(loc_of(pl, e0) ^ base, W)
        rows_here = [_reduce(loc_of(pl, kv), W) for kv in nker]
        # each place's coordinates fit their slot (a place has at most
        # 2 + 4 + 1 coordinates per prime; this guards the packing)
        if t0 >> width or any(m >> width for m in rows_here):
            raise ArithmeticError("4-descent: a place's coordinates overflow their slot")
        target |= t0 << shift
        for j, m in enumerate(rows_here):
            cond_rows[j] |= m << shift
        shift += width
    # also modulo Q(S,2): directions in modq are free (they do not change the class)
    t = _solve_affine(cond_rows, target)
    if t is None:
        return {"coverings": [], "xi": [], "dim": None, "assumes": assumes, "certified": certified, "S": S, "reason": "no everywhere locally soluble lift"}
    sol0 = e0 ^ _combine(nker, t)
    sub = [_combine(nker, s) for s in _nullspace(cond_rows)]
    # classes modulo Q(S,2)
    qb = list(modq)
    sub_mod = []
    for s_ in sub:
        if _add_basis(qb, s_):
            sub_mod.append(s_)
    if max_classes is not None and (1 << len(sub_mod)) > max_classes:
        # (the caller asked for at most max_classes coverings: the fiber is
        # nonempty, which is all a bound needs; no models are made)
        return {"coverings": None, "xi": None, "dim": len(sub_mod), "raw": 1 << len(sub_mod), "assumes": assumes,
                "certified": certified, "S": S, "reason": "more than max_classes classes"}
    classes = []
    for k in range(1 << len(sub_mod)):
        classes.append(sol0 ^ _combine(sub_mod, k))
    def element(e):
        x = [_F(1), _F(0), _F(0), _F(0)]
        for i, c in enumerate(chosen):
            if e >> i & 1:
                x = alg.mul(x, _element_of(c, gens, alg))
        return x
    xis = [element(e) for e in classes]
    covs = [quadrics(alg, a, xi) for xi in xis]
    # one covering per class of E-coverings: classes related by an
    # automorphism of g (from E(Q)[2] acting on C; Fisher section 5, step 1)
    # give equivalent coverings of E
    mq = _span([m for m, _ in modq])
    def cls(x):
        return _reduce(express(x), mq)
    keys = [cls(x) for x in xis]
    for (A, B), x, k in zip(covs, xis, keys):
        if cls(lambda_class(alg, a, A, B)) != k:
            raise ArithmeticError("4-descent: lambda(A, B) differs from xi")
    autos = _automorphisms(g)
    orbit = {}
    for i, ((A, B), k) in enumerate(zip(covs, keys)):
        o = {k}
        for (al, be, ga, de) in autos:
            A2 = [[al * x + ga * y for x, y in zip(r, t)] for r, t in zip(A, B)]
            B2 = [[be * x + de * y for x, y in zip(r, t)] for r, t in zip(A, B)]
            o.add(cls(lambda_class(alg, a, A2, B2)))
        orbit[i] = min(o)
    # minimise (odd primes) and reduce every model, then keep the smallest
    # model of each orbit
    tidy = [_tidy(A, B, g) for A, B in covs]
    best = {}
    for i, (A, B) in enumerate(tidy):
        size = max(abs(c) for M in (A, B) for r in M for c in r)
        if orbit[i] not in best or size < best[orbit[i]][0]:
            best[orbit[i]] = (size, i)
    keep = sorted(i for _, i in best.values()) if merge else list(range(len(covs)))
    raw = len(covs)
    covs = [tidy[i] for i in keep]
    xis = [xis[i] for i in keep]
    for A, B in covs:
        _check_pencil(A, B, g)
    return {"coverings": covs, "xi": xis, "dim": len(sub_mod), "raw": raw, "automorphisms": len(autos), "assumes": assumes, "S": S,
            "class_group": cyc, "certified": certified}


def _decided_els(g, S):
    """Is y^2 = g(x) decided soluble over R and over Q_p for p in S (the
    2-descent's exact local test; undecided counts as no)?"""
    import _sage_ec as ec
    if not ec.quartic_real_soluble(g):
        return False
    return all(ec.quartic_locally_soluble(g, p) is True for p in S)


def proves_no_lift(d):
    """Whether a result d of four_descent proves that no everywhere locally
    soluble 4-covering lies above the 2-covering: only for the descent's
    own reasons ("no everywhere locally soluble lift", "no element of norm
    a"), certified with nothing assumed (both rest on F(S,2) being
    complete, so on the class groups' certificates).  A 2-covering that is
    itself insoluble somewhere ("C(R) is empty", "C(Q_p) is empty") is no
    2-Selmer element, so its empty result says nothing about the 4-Selmer
    group.

    EXAMPLES::

        sage: from _sage_ec_four import four_descent, proves_no_lift  # sagebrush only
        sage: len(four_descent([-3, 0, 0, 0, 81])["coverings"])  # sagebrush only
        1
        sage: d = four_descent([-1, 0, 0, 0, -1]); d["reason"], proves_no_lift(d)  # sagebrush only
        ('C(R) is empty', False)
        sage: d = four_descent([3, 0, 0, 0, 3]); d["reason"], proves_no_lift(d)  # sagebrush only
        ('C(Q_2) is empty', False)
        sage: d = four_descent([-916, -68, 104, 4, -3]); d["reason"], proves_no_lift(d)  # sagebrush only
        ('no everywhere locally soluble lift', True)
        sage: d = four_descent([4, 4, 0, 0, 1]); len(d["coverings"]), proves_no_lift(d)  # sagebrush only
        (1, False)
    """
    if d.get("coverings") or d.get("coverings", []) is None:
        return False
    if d.get("reason") not in ("no everywhere locally soluble lift", "no element of norm a"):
        return False
    return bool(d.get("certified")) and not d.get("assumes")


def _element_of_chosen(e, chosen, gens, alg):
    x = [_F(1), _F(0), _F(0), _F(0)]
    for i, c in enumerate(chosen):
        if e >> i & 1:
            x = alg.mul(x, _element_of(c, gens, alg))
    return x


def _element_of(e, gens, alg):
    x = [_F(1), _F(0), _F(0), _F(0)]
    i = 0
    while e:
        if e & 1:
            x = alg.mul(x, gens[i])
        e >>= 1
        i += 1
    return x


def _disc_quartic(g):
    e, d, c, b, a = g
    I = 12 * a * e - 3 * b * d + c * c
    J = 72 * a * c * e + 9 * b * c * d - 27 * a * d * d - 27 * e * b * b - 2 * c ** 3
    return 4 * I ** 3 - J * J      # 27 disc(g)


def quadrics(alg, a, xi):
    """The pair (A, B) of symmetric 4 x 4 matrices (Fractions) of the
    quadrics, normalised as in Fisher section 3: det(A X + B) is a constant
    times g(X).  With Q2, Q3 the coefficients of theta'^2 and theta'^3 in
    xi (x1 + x2 theta' + x3 theta'^2 + x4 theta'^3)^2 and b the coefficient
    of T^3 in h(T) = a^3 g(T/a), det(Q3 T + b Q3 - Q2) is a constant times
    h(T), so (A, B) = (a Q3, b Q3 - Q2) (checked by _check_pencil)."""
    basis = [[_F(int(i == j)) for i in range(4)] for j in range(4)]
    # products xi w_i w_j
    P = [[alg.mul(xi, alg.mul(basis[i], basis[j])) for j in range(4)] for i in range(4)]
    Q2 = [[P[i][j][2] for j in range(4)] for i in range(4)]
    Q3 = [[P[i][j][3] for j in range(4)] for i in range(4)]
    b = alg.h[3]
    return ([[a * x for x in r] for r in Q3],
            [[b * x - y for x, y in zip(r3, r2)] for r3, r2 in zip(Q3, Q2)])


def _check_pencil(A, B, g):
    """det(A X + B) is a nonzero constant times g(X) (Fisher section 3):
    checked exactly at five points, which determine a quartic."""
    ratio = None
    for x in range(5):
        M = [[A[i][j] * x + B[i][j] for j in range(4)] for i in range(4)]
        d = _det(M)
        gv = sum(c * x ** i for i, c in enumerate(g))
        if gv == 0:
            if d != 0:
                raise ArithmeticError("4-descent: det(A X + B) is not a multiple of g")
            continue
        r = d / gv
        if ratio is None:
            ratio = r
        elif r != ratio:
            raise ArithmeticError("4-descent: det(A X + B) is not a multiple of g")
    if not ratio:
        raise ArithmeticError("4-descent: a degenerate quadric pair")


def _adj(M):
    """The adjugate of a 4 x 4 matrix (Fractions)."""
    n = len(M)
    out = [[None] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            minor = [[M[r][c] for c in range(n) if c != j] for r in range(n) if r != i]
            out[j][i] = (-1) ** (i + j) * _det(minor)
    return out


def _interp_matrices(mats, deg):
    """Matrix coefficients (constant first) of a matrix polynomial of the
    given degree from its values at X = 0..deg."""
    n = len(mats[0])
    xs = list(range(deg + 1))
    # Lagrange: solve the Vandermonde system entrywise
    V = [[_F(x) ** k for k in range(deg + 1)] for x in xs]
    inv = _inverse(V)
    return [[[sum(inv[k][t] * mats[t][i][j] for t in range(deg + 1)) for j in range(n)] for i in range(n)]
            for k in range(deg + 1)]


def _inverse(M):
    n = len(M)
    A = [list(r) + [_F(int(i == j)) for j in range(n)] for i, r in enumerate(M)]
    for c in range(n):
        p = next(r for r in range(c, n) if A[r][c] != 0)
        A[c], A[p] = A[p], A[c]
        iv = 1 / A[c][c]
        A[c] = [v * iv for v in A[c]]
        for r in range(n):
            if r != c and A[r][c] != 0:
                f = A[r][c]
                A[r] = [x - f * y for x, y in zip(A[r], A[c])]
    return [r[n:] for r in A]


def covering_map(A, B):
    """The forms (T1, T2) (symmetric matrices) with X = -T1/T2 the map from
    {A = B = 0} to Y^2 = g(X), g(X) = det(A X + B) (Fisher section 3):
    adj(adj(A) X + adj(B)) = a^2 A X^3 + a T1 X^2 + e T2 X + e^2 B with a,
    e the leading and constant coefficients of det(A X + B)."""
    aA, aB = _adj(A), _adj(B)
    vals = [_adj([[aA[i][j] * x + aB[i][j] for j in range(4)] for i in range(4)]) for x in range(4)]
    C = _interp_matrices(vals, 3)
    dets = [_det([[A[i][j] * x + B[i][j] for j in range(4)] for i in range(4)]) for x in range(5)]
    V = _inverse([[_F(x) ** k for k in range(5)] for x in range(5)])
    gco = [sum(V[k][t] * dets[t] for t in range(5)) for k in range(5)]
    lead, const = gco[4], gco[0]
    T1 = [[C[2][i][j] / lead for j in range(4)] for i in range(4)]
    T2 = [[C[1][i][j] / const for j in range(4)] for i in range(4)]
    return T1, T2, gco


def _qf(M, v):
    return sum(M[i][j] * v[i] * v[j] for i in range(4) for j in range(4))


def _isqrt_rat(x):
    import math
    x = _F(x)
    if x < 0:
        return None
    n, d = x.numerator, x.denominator
    rn, rd = math.isqrt(n), math.isqrt(d)
    if rn * rn == n and rd * rd == d:
        return _F(rn, rd)
    return None


def search_points(A, B, bound):
    """Points of {A = B = 0} in P^3(Q) whose first three coordinates, up to
    scaling, lie in [-bound, bound] (x4 solved from a quadric), and the
    point (0 : 0 : 0 : 1) when it lies on both; as primitive integer
    4-tuples (clearing x4's denominator can take the coordinates past the
    bound).

    EXAMPLES::

        sage: from _sage_ec_four import search_points  # sagebrush only
        sage: Z = lambda rows: [[QQ(x) for x in r] for r in rows]  # sagebrush only
        sage: A = Z([[0, 0, 0, 1], [0, 0, 1, 0], [0, 1, 0, 0], [1, 0, 0, 0]])  # sagebrush only
        sage: B = Z([[1, 0, 0, 0], [0, -1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])  # sagebrush only
        sage: [0, 0, 0, 1] in search_points(A, B, 2)  # sagebrush only
        True
    """
    import math
    out = []
    if A[3][3] == 0 and B[3][3] == 0:
        out.append([0, 0, 0, 1])
    # write A(v) = alpha x4^2 + beta(x1..x3) x4 + gamma(x1..x3)
    for x1 in range(0, bound + 1):
        for x2 in range(-bound, bound + 1):
            for x3 in range(-bound, bound + 1):
                if x1 == 0 and (x2 < 0 or (x2 == 0 and x3 <= 0)):
                    continue
                v = [_F(x1), _F(x2), _F(x3), _F(0)]
                for M, N in ((A, B), (B, A)):
                    alpha = M[3][3]
                    beta = 2 * sum(M[i][3] * v[i] for i in range(3))
                    gamma = _qf(M, v)
                    if alpha == 0:
                        if beta == 0:
                            continue
                        roots = [-gamma / beta]
                    else:
                        r = _isqrt_rat(beta * beta - 4 * alpha * gamma)
                        if r is None:
                            continue
                        roots = [(-beta + r) / (2 * alpha), (-beta - r) / (2 * alpha)]
                    for x4 in roots:
                        w = [x1, x2, x3, x4]
                        if _qf(N, w) == 0:
                            den = 1
                            for c in w:
                                den = den * _F(c).denominator // _gcd(den, _F(c).denominator)
                            iw = [int(_F(c) * den) for c in w]
                            gg = 0
                            for c in iw:
                                gg = _gcd(gg, c)
                            iw = [c // gg for c in iw]
                            if iw not in out and [-c for c in iw] not in out:
                                out.append(iw)
                    break
    return out


def point_to_E(a_inv, A, B, g, P):
    """The point of E (minimal model a_inv) under {A = B = 0} -> Y^2 = g(X) -> E,
    for g from the 2-descent (invariants I = c4, J = 2 c6); checked on E."""
    import _sage_ec as ec
    T1, T2, _ = covering_map(A, B)
    n, d = -_qf(T1, P), _qf(T2, P)
    if d == 0:
        x0, z0 = 1, 0
    else:
        q = _F(n) / _F(d)
        x0, z0 = q.numerator, q.denominator
    f = list(reversed(g))
    v = sum(c * x0 ** (4 - i) * z0 ** i for i, c in enumerate(f))
    import math
    if v < 0 or math.isqrt(v) ** 2 != v:
        raise ArithmeticError("4-descent: the covering map left the quartic")
    s = math.isqrt(v)
    if s == 0:
        raise ArithmeticError("4-descent: a ramification point")
    X, Y = ec._quartic_to_E(f, x0, z0, s)
    b2 = ec._b(a_inv)[0]
    a1, a3 = a_inv[0], a_inv[2]
    x = (X - 3 * b2) / 36
    y = (Y / 108 - a1 * x - a3) / 2
    if not ec.on_curve(a_inv, (x, y)):
        raise ArithmeticError("4-descent: the covering map left the curve")
    return (x, y)


def lambda_class(alg, a, A, B):
    """Fisher's lambda (formula (6)): the element xi of F with
    e theta^-1 A + T1 + theta T2 + a theta^2 B = xi l^2 (a rank-1 form),
    evaluated at a point where it is nonzero; theta = theta'/a_g is a root
    of g, and a, e are the leading and constant coefficients of
    det(A X + B)."""
    T1, T2, gco = covering_map(A, B)
    lead, const = gco[4], gco[0]
    ag = a
    th = [_F(0), 1 / _F(ag), _F(0), _F(0)]
    thinv = alg.inverse(th)
    th2 = alg.mul(th, th)
    for v in ([1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [1, 1, 0, 0], [1, 0, 1, 0], [1, 2, 3, 5], [2, -1, 1, 3]):
        qa, qt1, qt2, qb = _qf(A, v), _qf(T1, v), _qf(T2, v), _qf(B, v)
        x = [const * qa * c for c in thinv]
        x[0] += qt1
        x = [u + qt2 * w for u, w in zip(x, th)]
        x = [u + lead * qb * w for u, w in zip(x, th2)]
        if any(x) and alg.norm(x) != 0:
            return x
    raise ArithmeticError("4-descent: lambda found no point with a nonzero value")


def _croots(coeffs):
    """The complex roots of a polynomial (coefficients constant term first,
    squarefree), in double precision: Aberth iteration, then Newton steps.
    Used only where floating point proposes something that is then checked
    exactly, or that cannot change a result (a basis to reduce in, a
    candidate automorphism)."""
    import cmath
    c = [complex(float(x)) for x in coeffs]
    while len(c) > 1 and c[-1] == 0:
        c.pop()
    n = len(c) - 1
    if n < 1:
        return []
    lead = c[-1]
    c = [x / lead for x in c]
    def f(z):
        v = 0j
        for a in reversed(c):
            v = v * z + a
        return v
    def df(z):
        v = 0j
        for i in range(n, 0, -1):
            v = v * z + i * c[i]
        return v
    R = 1 + max(abs(x) for x in c[:-1])
    zs = [R * cmath.exp(2j * cmath.pi * (k + 0.25) / n) for k in range(n)]
    for _ in range(500):
        moved = 0.0
        for k in range(n):
            fz, dz = f(zs[k]), df(zs[k])
            if fz == 0:
                continue
            ratio = fz / dz if dz != 0 else fz
            s_ = sum(1 / (zs[k] - zs[j]) for j in range(n) if j != k and zs[k] != zs[j])
            w = ratio / (1 - ratio * s_)
            zs[k] -= w
            moved = max(moved, abs(w))
        if moved < 1e-15 * R:
            break
    for k in range(n):
        for _ in range(3):
            dz = df(zs[k])
            if dz != 0:
                zs[k] -= f(zs[k]) / dz
    return zs


def _automorphisms(g):
    """The nontrivial (alpha, beta, gamma, delta) in PGL2(Q) with
    g(alpha X + beta, gamma X + delta) (homogenised) a constant times g(X):
    from the complex roots (any three determine the map), each candidate
    checked exactly (a missed one only leaves classes unmerged)."""
    import itertools
    roots = _croots(g)
    def gh(x, z):
        return sum(c * x ** i * z ** (4 - i) for i, c in enumerate(g))
    def solve3(rows):
        # a null vector of a 3 x 4 complex system: fix one coordinate to 1
        for k in range(4):
            cols = [j for j in range(4) if j != k]
            M = [[row[j] for j in cols] + [-row[k]] for row in rows]
            ok = True
            for c in range(3):
                piv = max(range(c, 3), key=lambda r: abs(M[r][c]))
                if abs(M[piv][c]) < 1e-12:
                    ok = False
                    break
                M[c], M[piv] = M[piv], M[c]
                for r in range(3):
                    if r != c:
                        f_ = M[r][c] / M[c][c]
                        M[r] = [x - f_ * y for x, y in zip(M[r], M[c])]
            if not ok:
                continue
            nv = [None] * 4
            nv[k] = 1 + 0j
            for i, j in enumerate(cols):
                nv[j] = M[i][3] / M[i][i]
            return nv
        return None
    out = []
    if len(roots) != 4:
        return out
    for perm in itertools.permutations(range(4), 3):
        if perm == (0, 1, 2):
            continue
        r = roots[:3]
        t = [roots[j] for j in perm]
        nv = solve3([[r[i], 1, -t[i] * r[i], -t[i]] for i in range(3)])
        if nv is None or any(abs(x.imag) > 1e-6 * (1 + abs(x)) for x in nv):
            continue
        try:
            cand = [_F(x.real).limit_denominator(10 ** 6) for x in nv]
        except (OverflowError, ValueError):
            continue
        al, be, ga, de = cand
        if al * de - be * ga == 0:
            continue
        vals = [(gh(al * x + be, ga * x + de), gh(_F(x), _F(1))) for x in range(5)]
        ratios = {u / w for u, w in vals if w}
        if len(ratios) == 1 and all(w or not u for u, w in vals) and (al, be, ga, de) not in out:
            if not (be == 0 and ga == 0 and al == de):
                out.append((al, be, ga, de))
    return out


# ------------------------------------------------------------ minimisation
#
# Cremona, Fisher and Stoll, "Minimisation and reduction of 2-, 3- and
# 4-coverings of elliptic curves" (Algebra & Number Theory 4, 2010), 4.3:
# Womack's lemma, at odd primes.  A model is a pair of symmetric matrices
# (A, B) of quadratic forms x^T A x, x^T B x; its level at p is v_p(lambda)
# where det(A X + B) = lambda g.  Situations 1 and 2 lower the level by 2;
# situation 3 (the "flip-flop") keeps it and changes the common nullity.
# Minimisation never affects correctness (every model is equivalent and
# checked by the pencil identity); it makes the coefficients, and so the
# point search, small.

def _modp(M, p):
    return [[(int(c.numerator) * pow(int(c.denominator), -1, p)) % p for c in r] for r in M]


def _kernel_fp(Ms, p):
    """A basis of the common kernel of the matrices Ms over F_p."""
    rows = [r for M in Ms for r in M]
    n = len(rows[0])
    R = [list(r) for r in rows]
    piv = []
    rk = 0
    for c in range(n):
        pr = next((i for i in range(rk, len(R)) if R[i][c] % p), None)
        if pr is None:
            continue
        R[rk], R[pr] = R[pr], R[rk]
        iv = pow(R[rk][c], -1, p)
        R[rk] = [x * iv % p for x in R[rk]]
        for i in range(len(R)):
            if i != rk and R[i][c] % p:
                f = R[i][c]
                R[i] = [(x - f * y) % p for x, y in zip(R[i], R[rk])]
        piv.append(c)
        rk += 1
    free = [c for c in range(n) if c not in piv]
    out = []
    for fc in free:
        v = [0] * n
        v[fc] = 1
        for i, c in enumerate(piv):
            v[c] = (-R[i][fc]) % p
        out.append(v)
    return out


def _unimodular_with_columns(cols, p):
    """An integer matrix N with det N = +-1 whose first len(cols) columns
    are congruent mod p to multiples of cols (vectors mod p, independent),
    by completing their integer lifts (made primitive) through an
    elimination over Z."""
    n = 4
    import itertools
    # lift and complete: try the standard basis vectors as complements,
    # then fix the determinant to be prime to p by adding multiples of p
    lifts = [[int(x) for x in c] for c in cols]
    for comp in itertools.combinations(range(n), n - len(cols)):
        M = lifts + [[int(i == j) for i in range(n)] for j in comp]
        d = _det([[_F(M[j][i]) for j in range(n)] for i in range(n)])
        if d % p:
            # N = M (columns), det prime to p: invertible over Z_(p), which
            # is all the local transformation needs
            return [[_F(M[j][i]) for j in range(n)] for i in range(n)]
    raise ArithmeticError("4-descent minimisation: no completion")


def _apply(A, B, N, D=None, scale=1):
    """(N D)^T A (N D) / scale, likewise B (D diagonal, as a list)."""
    n = 4
    ND = [[N[i][j] * (D[j] if D else 1) for j in range(n)] for i in range(n)]
    def tr(M):
        T = [[sum(ND[k][i] * M[k][l] * ND[l][j] for k in range(n) for l in range(n)) for j in range(n)] for i in range(n)]
        return [[c / scale for c in r] for r in T]
    return tr(A), tr(B)


def _form_on(M, basis):
    """The Gram matrix of x^T M x restricted to the span of basis."""
    return [[sum(u[k] * M[k][l] * v[l] for k in range(4) for l in range(4)) for v in basis] for u in basis]


def _level(A, B, g, p):
    dets = [_det([[A[i][j] * x + B[i][j] for j in range(4)] for i in range(4)]) for x in range(5)]
    for x in range(5):
        gv = sum(c * x ** i for i, c in enumerate(g))
        if gv:
            return _vq(dets[x] / gv, p)
    raise ArithmeticError("4-descent minimisation: g vanishes at 0..4")


def _p_integral(A, B, p):
    """(A, B) scaled by a power of p to be p-integral and p-primitive."""
    vals = [_vq(c, p) for M in (A, B) for r in M for c in r if c]
    m = min(vals)
    s = _F(p) ** (-m)
    return [[c * s for c in r] for r in A], [[c * s for c in r] for r in B]


def _find_plane(Q1, Q2, p, vars_):
    """A linear form l (a vector over F_p supported on vars_) with
    Q1 = Q2 = 0 on {l = 0}, or None (Q1, Q2 mod p)."""
    import itertools
    k = len(vars_)
    # projectively: the first nonzero coordinate is 1, so (p^k - 1)/(p - 1)
    # candidates, not p^k
    def proj():
        for lead in range(k):
            for rest in itertools.product(range(p), repeat=k - 1 - lead):
                yield (0,) * lead + (1,) + rest
    for coef in proj():
        l = [0] * 4
        for v, c in zip(vars_, coef):
            l[v] = c
        # a basis of {l = 0} in F_p^4
        piv = next(i for i in range(4) if l[i])
        basis = []
        for j in range(4):
            if j == piv:
                continue
            u = [0] * 4
            u[j] = 1
            u[piv] = (-l[j] * pow(l[piv], -1, p)) % p
            basis.append(u)
        ok = True
        for M in (Q1, Q2):
            G = [[sum(u[a] * M[a][b] * w[b] for a in range(4) for b in range(4)) % p for w in basis] for u in basis]
            if any(x for r in G for x in r):
                ok = False
                break
        if ok:
            return l
    return None


def minimise_at(A, B, g, p, steps=200):
    """Womack's lemma at an odd prime p (CFS 4.3), applied until the level
    is below 2 or the model is critical; returns (A, B) (equivalent)."""
    if p == 2:
        return A, B
    A, B = _p_integral(A, B, p)
    for _ in range(steps):
        if _level(A, B, g, p) < 2:
            return A, B
        Ab, Bb = _modp(A, p), _modp(B, p)
        ker = _kernel_fp([Ab, Bb], p)
        s = len(ker)
        moved = False
        if s >= 1:
            # move the common kernel to the last s coordinates
            N = _unimodular_with_columns(ker, p)
            perm = list(range(s, 4)) + list(range(s))   # kernel columns last
            N = [[N[i][perm[j]] for j in range(4)] for i in range(4)]
            A, B = _apply(A, B, N)
            A, B = _p_integral(A, B, p)
            Ab, Bb = _modp(A, p), _modp(B, p)
        if s == 0 or s >= 1:
            # situation 2: a kernel point x with Q1(x) = Q2(x) = 0 mod p^2
            if s >= 1:
                for t in range(4 - s, 4):
                    # (a zero entry has infinite valuation)
                    if all(c == 0 or _vq(c, p) >= 2 for c in (A[t][t], B[t][t])):
                        D = [_F(1)] * 4
                        D[t] = 1 / _F(p)
                        A, B = _apply(A, B, [[_F(int(i == j)) for j in range(4)] for i in range(4)], D)
                        moved = True
                        break
            if moved:
                continue
            # situation 1: a plane on the reduction
            # (with the common kernel in the last s coordinates the reduced
            # forms involve only the first 4 - s variables, so a plane there
            # is searched in P^(3-s)(F_p); with s = 0 only for small p)
            if s == 4:
                l = [1, 0, 0, 0]          # both forms vanish mod p: any plane
            else:
                l = _find_plane(Ab, Bb, p, list(range(4 - s))) if (s >= 1 and p ** (3 - s) <= 10 ** 6) or p <= 31 else None
            if l is not None:
                # move {l = 0} to {x_t = 0}: N^-1 has first row l
                t = next(i for i in range(4) if l[i])
                L = [[_F(int(i == j)) for j in range(4)] for i in range(4)]
                L[t] = [_F(c) for c in l]
                N = _inverse(L)
                D = [_F(1)] * 4
                D[t] = _F(p)
                A, B = _apply(A, B, N, D, scale=p)
                continue
            # situation 3 (flip-flop) when the kernel has dimension 2 and the
            # binary forms on the complement have no common zero
            if s == 2:
                D = [_F(p), _F(p), _F(1), _F(1)]
                A, B = _apply(A, B, [[_F(int(i == j)) for j in range(4)] for i in range(4)], D, scale=p)
                A, B = _p_integral(A, B, p)
                Ab, Bb = _modp(A, p), _modp(B, p)
                l = _find_plane(Ab, Bb, p, list(range(4))) if p <= 31 else None
                if l is not None:
                    continue
            return A, B          # critical, or not handled here: equivalent, not minimal
    raise ArithmeticError("4-descent minimisation: no progress at p = %d" % p)


# --------------------------------------------------------------- reduction
#
# CFS section 6.4: with theta_j the roots of f(X) = det(A X + B), the
# rank-1 forms alpha_j G_j^2 = e theta_j^-1 A + M1 + theta_j M2 + a theta_j^2 B
# (Fisher; a, e the leading and constant coefficients, M1, M2 as in
# covering_map) give the reduction covariant
#     sum_j |alpha_j| |f'(theta_j)|^(-1/2) |G_j|^2,
# a positive definite form; an LLL-reduced basis for it is the reduced
# model.  Floating point only chooses the basis change, which is
# unimodular and exact, so it cannot affect correctness.

def reduce_model(A, B):
    """An equivalent (A, B) by an exact unimodular change of coordinates."""
    from _sage_ec_cubic import _lll_exact
    import cmath
    T1, T2, gco = covering_map(A, B)
    a, e = complex(float(gco[4])), complex(float(gco[0]))
    f = [complex(float(c)) for c in gco]
    roots = _croots(gco)
    if len(roots) != 4:
        return A, B
    def fprime(t):
        return sum(i * f[i] * t ** (i - 1) for i in range(1, 5))
    fl = lambda M: [[complex(float(x)) for x in r] for r in M]
    Af, Bf, T1f, T2f = fl(A), fl(B), fl(T1), fl(T2)
    H = [[0j] * 4 for _ in range(4)]
    for t in roots:
        R = [[e / t * Af[i][j] + T1f[i][j] + t * T2f[i][j] + a * t * t * Bf[i][j] for j in range(4)] for i in range(4)]
        k = max(range(4), key=lambda i: abs(R[i][i]))
        if abs(R[k][k]) == 0 or abs(fprime(t)) == 0:
            return A, B
        w = [R[i][k] for i in range(4)]
        c = 1 / (abs(R[k][k]) * abs(fprime(t)) ** 0.5)
        for i in range(4):
            for j in range(4):
                H[i][j] += c * w[i] * w[j].conjugate()
    try:
        G = [[_F((H[i][j].real + H[j][i].real) / 2) for j in range(4)] for i in range(4)]
    except (OverflowError, ValueError):
        return A, B
    # (positive definite through leading minors; else no reduction: any
    # basis is valid)
    if any(_det([r[:k] for r in G[:k]]) <= 0 for k in range(1, 5)):
        return A, B
    U = _lll_exact(G)
    N = [[U[j][i] for j in range(4)] for i in range(4)]       # columns: the new basis
    if abs(_det(N)) != 1:
        raise ArithmeticError("4-descent reduction: not unimodular")
    return _apply(A, B, N)



def _primitive(A, B):
    """(A, B) times the rational making the quadratic forms integral
    (diagonal and doubled off-diagonal entries) and primitive."""
    ent = [A[i][i] for i in range(4)] + [B[i][i] for i in range(4)]
    ent += [2 * M[i][j] for M in (A, B) for i in range(4) for j in range(i + 1, 4)]
    den, num = 1, 0
    for c in ent:
        den = den * c.denominator // _gcd(den, c.denominator)
    for c in ent:
        num = _gcd(num, int(c * den))
    sc = _F(den, num or 1)
    return [[c * sc for c in r] for r in A], [[c * sc for c in r] for r in B]


def _tidy(A, B, g):
    """Integral and primitive, minimised at the odd primes of the level,
    then reduced; repeated until no odd prime has level 2 or more (or no
    progress).  Checked by the pencil identity."""
    for _ in range(4):
        A, B = _primitive(A, B)
        T1, T2, gco = covering_map(A, B)
        lam = gco[4] / g[4]
        odd = [p for p in _factor_small(lam.numerator * lam.denominator) if p != 2 and _vq(lam, p) >= 2]
        if not odd:
            break
        for p in odd:
            A, B = minimise_at(A, B, g, p)
            if p <= 7 and _level(A, B, g, p) >= 2:
                A, B = _lattice_minimise(A, B, g, p, 1, max_j=2)
    T1, T2, gco = covering_map(A, B)
    # (A, B) are the matrices x^T A x, half CFS's second-derivative
    # matrices, so det(2A X + 2B) = 16 lambda g: level 0 at 2 is lambda = 1/16
    if _vq(gco[4] / g[4], 2) > -4:
        A, B = minimise_at_2(A, B, g)
        if _level(A, B, g, 2) > -4:
            A, B = _lattice_minimise(A, B, g, 2, -4)
    # reduction: an exact size reduction first (LLL for the Gram matrix
    # A^2 + B^2 + I of the coefficients, which needs no floating point),
    # then the covariant's, whose double-precision Gram matrix is only well
    # conditioned once the coefficients are small
    A, B = _size_reduce(A, B)
    A, B = _primitive(A, B)
    A, B = reduce_model(A, B)
    A, B = _primitive(A, B)
    _check_pencil(A, B, g)
    return A, B


def _size_reduce(A, B):
    """An equivalent (A, B) by an exact unimodular change of coordinates
    that LLL-reduces the positive definite Gram matrix A^2 + B^2 + I."""
    from _sage_ec_cubic import _lll_exact
    G = [[sum(A[i][k] * A[k][j] + B[i][k] * B[k][j] for k in range(4)) + (1 if i == j else 0) for j in range(4)] for i in range(4)]
    U = _lll_exact(G)
    N = [[U[j][i] for j in range(4)] for i in range(4)]
    if abs(_det(N)) != 1:
        raise ArithmeticError("4-descent reduction: not unimodular")
    return _apply(A, B, N)


def _form_entries(A, B):
    """The coefficients of the two quadratic forms (diagonal and doubled
    off-diagonal matrix entries)."""
    out = [M[i][i] for M in (A, B) for i in range(4)]
    out += [2 * M[i][j] for M in (A, B) for i in range(4) for j in range(i + 1, 4)]
    return out


def _two_primitive(A, B):
    vals = [_vq(c, 2) for c in _form_entries(A, B) if c]
    s = _F(2) ** (-min(vals))
    return [[c * s for c in r] for r in A], [[c * s for c in r] for r in B]


def minimise_at_2(A, B, g, rounds=60):
    """A search at 2 (CFS 4.4 needs generalised models; this tries every
    transformation of Womack's lemma over F_2 instead): planes
    [1/2, diag(2,1,1,1)], points [1, diag(1/2,1,1,1)] and lines
    (the flip-flop [1/2, diag(2,2,1,1)], also followed by a plane or a
    point), each after moving the subspace into place; a change is kept
    when the forms stay 2-integral and the level at 2 drops."""
    import itertools
    A, B = _two_primitive(A, B)
    pts = [list(v) for v in itertools.product(range(2), repeat=4) if any(v)]
    I4 = [[_F(int(i == j)) for j in range(4)] for i in range(4)]
    def moves():
        for x in pts:                      # point to e1, then scale x1 by 1/2
            N = _unimodular_with_columns([x], 2)
            yield [(N, [_F(1, 2), 1, 1, 1], 1)]
        for l in pts:                      # plane {l = 0} to {x_t = 0}, then x_t * 2
            t = next(i for i in range(4) if l[i])
            L = [r[:] for r in I4]
            L[t] = [_F(c) for c in l]
            yield [(_inverse(L), [_F(2) if i == t else _F(1) for i in range(4)], 2)]
        for u, v in itertools.combinations(pts, 2):
            w = [(a + b) % 2 for a, b in zip(u, v)]
            if not any(w):
                continue
            try:
                N = _unimodular_with_columns([u, v], 2)
            except ArithmeticError:
                continue
            yield [(N, [_F(2), _F(2), 1, 1], 2)]
    def lvl(A, B):
        return _level(A, B, g, 2)
    def integral(A, B):
        return all(_vq(c, 2) >= 0 for c in _form_entries(A, B) if c)
    cur = lvl(A, B)
    for _ in range(rounds):
        improved = False
        for mv in moves():
            A2, B2 = A, B
            for N, D, sc in mv:
                A2, B2 = _apply(A2, B2, N, [_F(d) for d in D], scale=sc)
            if not integral(A2, B2):
                continue
            A2, B2 = _two_primitive(A2, B2)
            if lvl(A2, B2) < cur:
                A, B, cur = A2, B2, lvl(A2, B2)
                improved = True
                break
        if not improved:
            # one flip-flop, then a level-lowering move
            for mv in moves():
                if mv[0][2] != 2 or mv[0][1][1] != 2:
                    continue
                A1, B1 = _apply(A, B, mv[0][0], [_F(d) for d in mv[0][1]], scale=2)
                if not integral(A1, B1):
                    continue
                for mv2 in moves():
                    A2, B2 = A1, B1
                    for N, D, sc in mv2:
                        A2, B2 = _apply(A2, B2, N, [_F(d) for d in D], scale=sc)
                    if integral(A2, B2):
                        A2, B2 = _two_primitive(A2, B2)
                        if lvl(A2, B2) < cur:
                            A, B, cur = A2, B2, lvl(A2, B2)
                            improved = True
                            break
                if improved:
                    break
        if not improved:
            return A, B
    return A, B



def _polmod(x, f):
    """x (coefficients over 1, t, ..., constant first) mod the monic f."""
    x = list(x)
    n = len(f) - 1
    for k in range(len(x) - 1, n - 1, -1):
        c = x[k]
        if c:
            for i in range(n):
                x[k - n + i] -= c * f[i]
        x[k] = 0
    return x[:n]


def _idempotents(alg, facs):
    """The idempotents of F = Q[x]/(h) for its factors f_i (e_i = 1 mod
    f_i, 0 mod the others), as elements of F."""
    if len(facs) == 1:
        return [[_F(1), _F(0), _F(0), _F(0)]]
    f1, f2 = facs
    # u f1 + v f2 = 1 with deg u, v < 2: a 4 x 4 linear system
    def polmul(a, b):
        r = [_F(0)] * (len(a) + len(b) - 1)
        for i, x in enumerate(a):
            for j, y in enumerate(b):
                r[i + j] += x * y
        return r
    cols = []
    for basis in ([1, 0], [0, 1]):
        cols.append((polmul([_F(c) for c in basis], [_F(c) for c in f1]) + [_F(0)] * 4)[:4])
    for basis in ([1, 0], [0, 1]):
        cols.append((polmul([_F(c) for c in basis], [_F(c) for c in f2]) + [_F(0)] * 4)[:4])
    M = [[cols[j][i] for j in range(4)] for i in range(4)]
    sol = [sum(r[k] * t for k, t in enumerate([_F(1), _F(0), _F(0), _F(0)])) for r in _inverse(M)]
    u, v = sol[:2], sol[2:]
    e1 = (polmul(v, [_F(c) for c in f2]) + [_F(0)] * 4)[:4]     # 1 mod f1, 0 mod f2
    e2 = [_F(int(i == 0)) - c for i, c in enumerate(e1)]
    return [e1, e2]



def _lattice_minimise(A, B, g, p, target, max_j=3, rounds=40):
    """A search at a small prime p: equivalent models (N^T A N, N^T B N)/p^m
    with N the Hermite basis of a sublattice of Z^4 of index p^j (j <= 3)
    and m = 1 or 2, kept when the forms stay p-integral and the level
    drops; until the level is at most target or nothing helps.  (Womack's
    situations are special cases; this also finds the ones the structured
    path does not, such as a line on the reduction.)"""
    import itertools
    def integral(A, B):
        return all(c == 0 or _vq(c, p) >= 0 for c in _form_entries(A, B))
    def lvl(A, B):
        return _level(A, B, g, p)
    def hnf_lattices(j):
        for exps in itertools.product(range(j + 1), repeat=4):
            if sum(exps) != j:
                continue
            d = [p ** e for e in exps]
            # column i of N: d[i] on the diagonal, entries above it in row r
            # reduced mod d[r]
            slots = [(r, i) for i in range(4) for r in range(i) if d[r] > 1]
            for vals in itertools.product(*[range(d[r]) for r, i in slots]):
                N = [[_F(0)] * 4 for _ in range(4)]
                for i in range(4):
                    N[i][i] = _F(d[i])
                for (r, i), v in zip(slots, vals):
                    N[r][i] = _F(v)
                yield N
    cur = lvl(A, B)
    for _ in range(rounds):
        if cur <= target:
            return A, B
        best = None
        for j in range(1, max_j + 1):
            for m in (1, 2):
                if 2 * j - 4 * m >= 0:
                    continue
                for N in hnf_lattices(j):
                    A2, B2 = _apply(A, B, N, None, scale=_F(p) ** m)
                    if integral(A2, B2):
                        l2 = lvl(A2, B2)
                        if l2 < cur and (best is None or l2 < best[0]):
                            best = (l2, A2, B2)
                if best is not None:
                    break
            if best is not None:
                break
        if best is None:
            return A, B
        cur, A, B = best
    return A, B
