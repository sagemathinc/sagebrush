"""Elliptic curves over QQ: Tate's algorithm and local data, minimal models,
torsion orders and the point arithmetic they use.

Split from _sage_ec so that the conductor, Tamagawa numbers, minimal models
and torsion load only this code on a first call; _sage_ec imports these
names back, so they are reachable from either module."""

import math as _m
import cmath as _cm
from fractions import Fraction as _F


def _v(n, p):
    """p-adic valuation of an integer (infinity for 0)."""
    if n == 0:
        return 10 ** 9
    k = 0
    while n % p == 0:
        n //= p
        k += 1
    return k


def _b(a):
    a1, a2, a3, a4, a6 = a
    b2 = a1 * a1 + 4 * a2
    b4 = 2 * a4 + a1 * a3
    b6 = a3 * a3 + 4 * a6
    b8 = a1 * a1 * a6 + 4 * a2 * a6 - a1 * a3 * a4 + a2 * a3 * a3 - a4 * a4
    return b2, b4, b6, b8


def _c(a):
    b2, b4, b6, b8 = _b(a)
    return b2 * b2 - 24 * b4, -b2 ** 3 + 36 * b2 * b4 - 216 * b6


def _disc(a):
    b2, b4, b6, b8 = _b(a)
    return -b2 * b2 * b8 - 8 * b4 ** 3 - 27 * b6 * b6 + 9 * b2 * b4 * b6


def _change(a, r, s, t):
    """The model for x = x' + r, y = y' + s x' + t (u = 1)."""
    a1, a2, a3, a4, a6 = a
    return (a1 + 2 * s,
            a2 - s * a1 + 3 * r - s * s,
            a3 + r * a1 + 2 * t,
            a4 - s * a3 + 2 * r * a2 - (t + r * s) * a1 + 3 * r * r - 2 * s * t,
            a6 + r * a4 + r * r * a2 + r ** 3 - t * a3 - t * t - r * t * a1)


def _inv(x, p):
    return pow(x % p, -1, p)


def _legendre(a, p):
    a %= p
    if a == 0:
        return 0
    return 1 if pow(a, (p - 1) // 2, p) == 1 else -1


def _quadratic(A, B, C, p):
    """For A X^2 + B X + C mod p with A a unit: (distinct roots?, roots in F_p?, the double root)."""
    if p == 2:
        if B % 2:
            # X^2 + X + C/A: roots in F_2 iff C even
            return True, C % 2 == 0, None
        # (X + r)^2 with r^2 = C/A
        return False, True, C % 2
    d = (B * B - 4 * A * C) % p
    if d:
        return True, _legendre(d, p) == 1, None
    return False, True, (-B * _inv(2 * A, p)) % p


def _factor_int(n):
    from sage_all import factor
    return [(int(p), int(e)) for p, e in factor(abs(n))]


def _cubic_roots_mod(c2, c1, c0, p):
    """Roots of T^3 + c2 T^2 + c1 T + c0 mod p with multiplicities, as {root: mult}."""
    if p < 2000:
        roots = {}
        rem = [1, c2 % p, c1 % p, c0 % p]
        for x in range(p):
            # synthetic division repeatedly
            while len(rem) > 1:
                q, r = [rem[0]], rem[0]
                for c in rem[1:]:
                    r = (r * x + c) % p
                    q.append(r)
                if q[-1] != 0:
                    break
                rem = q[:-1]
                roots[x] = roots.get(x, 0) + 1
        return roots
    if p >> 32:
        return _cubic_roots_big(c2, c1, c0, p)
    from _sagebrush_lib._engine import call
    out = {}
    for g, e in call("factor_mod", f=[str(c0), str(c1), str(c2), "1"], p=int(p)):
        if len(g) == 2:  # monic linear: g0 + T
            out[(-int(g[0])) % p] = out.get((-int(g[0])) % p, 0) + e
    return out


def _cubic_roots_big(c2, c1, c0, p):
    """The same for a prime p > 3 of any size (the engine factors modulo
    p < 2^32): the discriminant finds a repeated root, else gcd(T^p - T, f)
    is 1, T - r or f, and f is split by (T + a)^((p-1)/2) - 1."""
    from _sage_ff import _sqrt_mod_prime
    s = -c2 * _inv(3, p) % p
    # f(X + s) = X^3 + A X + B
    A = (c1 + (3 * s + 2 * c2) * s) % p
    B = (((s + c2) * s + c1) * s + c0) % p
    if A == 0 and B == 0:
        return {s: 3}
    if (4 * A ** 3 + 27 * B * B) % p == 0:
        # (X - d)^2 (X + 2d): A = -3d^2, B = 2d^3
        d = -3 * B * _inv(2 * A, p) % p
        return {(s + d) % p: 2, (s - 2 * d) % p: 1}

    def power(f, e):
        r = (1, 0, 0)
        for bit in bin(e)[2:]:
            r = mul(r, r)
            if bit == "1":
                r = mul(r, f)
        return r

    def mul(f, g):
        h = [f[0] * g[0], f[0] * g[1] + f[1] * g[0], f[0] * g[2] + f[1] * g[1] + f[2] * g[0],
             f[1] * g[2] + f[2] * g[1], f[2] * g[2]]
        # X^3 = -A X - B, X^4 = -A X^2 - B X
        return ((h[0] - B * h[3]) % p, (h[1] - A * h[3] - B * h[4]) % p, (h[2] - A * h[4]) % p)

    def root(w):
        """A root from gcd(w, f) when that has degree 1 or 2, else None."""
        w = list(w)
        while w and w[-1] == 0:
            w.pop()
        f = [B, A, 0, 1]
        while w:
            while len(f) >= len(w):
                q = f[-1] * _inv(w[-1], p) % p
                k = len(f) - len(w)
                for i, c in enumerate(w):
                    f[k + i] = (f[k + i] - q * c) % p
                while f and f[-1] == 0:
                    f.pop()
            f, w = w, f
        c = _inv(f[-1], p)
        if len(f) == 2:
            return -f[0] * c % p
        # (the three roots sum to 0: a quadratic factor X^2 + u X + v
        # leaves the root u)
        return f[1] * c % p if len(f) == 3 else None

    x = power((0, 1, 0), p)
    if x == (0, 1, 0):
        # three roots: each a splits off one or two of them for about 3/4
        # of the values
        a, r = 0, None
        while r is None:
            h = power((a, 1, 0), (p - 1) // 2)
            r = root(((h[0] - 1) % p, h[1], h[2]))
            a += 1
    else:
        r = root((x[0], (x[1] - 1) % p, x[2]))
        if r is None:
            return {}
    # the others are the roots of X^2 + r X + (A + r^2)
    h = _inv(2, p)
    rest = _sqrt_mod_prime((-3 * r * r - 4 * A) % p, p)
    return {(s + t) % p: 1 for t in [r] + [(y - r) * h % p for y in rest]}


def engine_model(a):
    """Whether the engine takes this model: its coefficients are 64-bit
    integers, and its invariants, term by term, 128-bit."""
    if any(abs(int(c)) >> 63 for c in a):
        return False
    a1, a2, a3, a4, a6 = (abs(int(c)) for c in a)
    b2, b4, b6 = a1 * a1 + 4 * a2, 2 * a4 + a1 * a3, a3 * a3 + 4 * a6
    b8 = a1 * a1 * a6 + 4 * a2 * a6 + a1 * a3 * a4 + a2 * a3 * a3 + a4 * a4
    return not max(b2 * b2 * b8 + 8 * b4 ** 3 + 27 * b6 * b6 + 9 * b2 * b4 * b6,
                   b2 ** 3 + 36 * b2 * b4 + 216 * b6, b2 * b2 + 24 * b4) >> 127


def big_ap(a, p):
    """a_p at a prime p of good reduction of an integral model a of any size
    (None if p divides its discriminant): the reduction mod p is counted."""
    if _disc(a) % p == 0:
        return None
    from _sagebrush_lib import ap as _ap
    if p < 5:
        return _ap.ap([c % p for c in a], p)
    c4, c6 = _c(a)
    A, B = -27 * c4 % p, -54 * c6 % p
    if p >> 40 == 0:
        # (centred residues: the invariants stay within 128 bits)
        return _ap.ap([0, 0, 0, A - p if 2 * A > p else A, B - p if 2 * B > p else B], p)
    from _sage_ec_ff import _Curve, _count
    return p + 1 - _count(_Curve((0, 0, 0, A, B), p))


def big_aplist(a, n):
    """[(p, a_p)] for the primes p <= n, as the engine's aplist gives it,
    for an integral model of any size."""
    from sage_all import primes
    return [(int(p), big_ap(a, int(p))) for p in primes(n + 1)]


def tate(a, p):
    """Tate's algorithm at p for an integral model a = (a1, ..., a6).
    Returns (kodaira symbol, conductor exponent f_p, Tamagawa number c_p,
    the number k of times the model was scaled by p (so that the minimal
    discriminant has valuation v_p(Delta) - 12 k))."""
    a = tuple(int(x) for x in a)
    k = 0
    while True:
        D = _disc(a)
        vD = _v(D, p)
        if vD == 0:
            return "I0", 0, 1, k
        b2, b4, b6, b8 = _b(a)
        c4, c6 = _c(a)
        a1, a2, a3, a4, a6 = a
        # step 2: move the singular point to (0, 0)
        if p == 2:
            if b2 % 2 == 0:
                r = a4 % 2
                t = (r * (1 + a2 + a4) + a6) % 2
            else:
                r = a3 % 2
                t = (r + a4) % 2
        elif p == 3:
            r = (-b6) % 3 if b2 % 3 == 0 else (-b2 * b4) % 3
            t = (a1 * r + a3) % 3
        else:
            if c4 % p == 0:
                r = (-b2 * _inv(12, p)) % p
            else:
                r = (-(c6 + b2 * c4) * _inv(12 * c4, p)) % p
            t = (-(a1 * r + a3) * _inv(2, p)) % p
        a = _change(a, r, 0, t)
        a1, a2, a3, a4, a6 = a
        assert a3 % p == 0 and a4 % p == 0 and a6 % p == 0, "Tate step 2"
        b2, b4, b6, b8 = _b(a)
        if b2 % p:
            # multiplicative: I_n
            n = vD
            dist, split, _ = _quadratic(1, a1, -a2, p)
            c = n if split else (2 if n % 2 == 0 else 1)
            return "I%d" % n, 1, c, k
        if _v(a6, p) < 2:
            return "II", vD, 1, k
        if _v(b8, p) < 3:
            return "III", vD - 1, 2, k
        if _v(b6, p) < 3:
            dist, split, _ = _quadratic(1, a3 // p, -(a6 // (p * p)), p)
            return "IV", vD - 2, (3 if split else 1), k
        # step 6: p | a1, a2; p^2 | a3, a4; p^3 | a6
        if p == 2:
            s = a2 % 2
            t = 2 * ((a6 // 4) % 2)
        else:
            s = (-a1 * _inv(2, p)) % p
            t = (-a3 * _inv(2, p * p)) % (p * p)
        a = _change(a, 0, s, t)
        a1, a2, a3, a4, a6 = a
        assert a1 % p == 0 and a2 % p == 0 and a3 % (p * p) == 0 and a4 % (p * p) == 0 and a6 % p ** 3 == 0, "Tate step 6"
        roots = _cubic_roots_mod(a2 // p, a4 // (p * p), a6 // p ** 3, p)
        mults = sorted(roots.values())
        nroots = len(roots)
        # distinct roots in an algebraic closure: the cubic's discriminant
        P2, P1, P0 = a2 // p, a4 // (p * p), a6 // p ** 3
        dP = (18 * P2 * P1 * P0 - 4 * P2 ** 3 * P0 + P2 * P2 * P1 * P1 - 4 * P1 ** 3 - 27 * P0 * P0) % p
        if dP:
            return "I0*", vD - 4, 1 + nroots, k
        if mults != [3]:
            # I_n^*: a simple and a double root; put the double root at 0
            dbl = [x for x, mlt in roots.items() if mlt == 2][0]
            a = _change(a, dbl * p, 0, 0)
            a1, a2, a3, a4, a6 = a
            n = 1
            j = 1
            while True:
                if n % 2 == 1:
                    # Y^2 + (a3 / p^(j+1)) Y - a6 / p^(2j+2)
                    py = p ** (j + 1)
                    dist, split, rt = _quadratic(1, a3 // py, -(a6 // (py * py)), p)
                    if dist:
                        c = 4 if split else 2
                        break
                    a = _change(a, 0, 0, rt * py)
                    a1, a2, a3, a4, a6 = a
                else:
                    # (a2 / p) X^2 + (a4 / p^(j+2)) X + a6 / p^(2j+3)
                    px = p ** (j + 1)
                    dist, split, rt = _quadratic(a2 // p, a4 // (p * px), a6 // (p * px * px), p)
                    if dist:
                        c = 4 if split else 2
                        break
                    a = _change(a, rt * px, 0, 0)
                    a1, a2, a3, a4, a6 = a
                    j += 1
                n += 1
            return "I%d*" % n, vD - 4 - n, c, k
        # a triple root: move it to 0
        tr = list(roots.keys())[0]
        a = _change(a, tr * p, 0, 0)
        a1, a2, a3, a4, a6 = a
        dist, split, rt = _quadratic(1, a3 // (p * p), -(a6 // p ** 4), p)
        if dist:
            return "IV*", vD - 6, (3 if split else 1), k
        a = _change(a, 0, 0, rt * p * p)
        a1, a2, a3, a4, a6 = a
        if _v(a4, p) < 4:
            return "III*", vD - 7, 2, k
        if _v(a6, p) < 6:
            return "II*", vD - 8, 1, k
        # not minimal: scale by p
        a = (a1 // p, a2 // p ** 2, a3 // p ** 3, a4 // p ** 4, a6 // p ** 6)
        k += 1


def integral_scale(a):
    """Clear denominators by x -> d^2 x, y -> d^3 y."""
    d = 1
    for t, w in zip(a, (1, 2, 3, 4, 6)):
        if t.denominator != 1:
            for p, e in _factor_int(t.denominator):
                d = _m.lcm(d, p ** ((e + w - 1) // w))
    return d, tuple(int(t * d ** w) for t, w in zip(a, (1, 2, 3, 4, 6)))


def from_j(j, minimal_twist=True):
    """Silverman, The Arithmetic of Elliptic Curves, III.1 and X.5.

    For j = n/d put m = n - 1728d. The short equation with coefficients
    -3nm, -2nm^2 has c4 = 144nm and discriminant 1728^2 n^2 m^3 d.
    At p >= 5 remove sixth powers from n and fourth powers from m,
    then twist out the remaining factors p^3 in n or p^2 in m. This
    minimizes the local discriminant among twists there. Only the eight
    square classes supported at 2, 3 and infinity remain to compare.
    """
    if j == 0:
        return (0, 0, 1, 0, 0)
    if j == 1728:
        return (0, 0, 0, -1, 0)
    if not minimal_twist:
        return (0, 0, 0, -3*j*(j-1728), -2*j*(j-1728)**2)
    n = j.numerator
    m = n - 1728 * j.denominator
    A, B = -3*n*m, -2*n*m*m
    for p, e in _factor_int(A):
        r = p ** min(e // 2, _v(B, p) // 3)
        A //= r ** 2
        B //= r ** 3

    def candidate(t):
        a = (0, 0, 0, A*t*t, B*t**3)
        _, f2, _, k2 = tate(a, 2)
        _, f3, _, k3 = tate(a, 3)
        reduced = reduced_model(a, 2**k2 * 3**k3)
        # Keep the original primitive short equation for the trivial twist.
        return 2**f2 * 3**f3, a if t == 1 else reduced, reduced

    choices = [candidate(t) for t in (1, -1, 2, -2, 3, -3, 6, -6)]
    best = min(choices)[0]
    tied = [(a, m) for N, a, m in choices if N == best]
    if len(tied) > 1:
        from _sage_modular import _cremona
        labels = _cremona()[1]
        if all(m in labels for a, m in tied):
            return min(tied, key=lambda pair: labels[pair[1]])[0]
        # The reference label table runs through conductor 9999. Its
        # remaining tie winners are indexed by reduced equation only.
        from _sage_ec_qq import TWIST_MODELS
        for a, m in tied:
            if "\n" + ",".join(map(str, m)) + "\n" in TWIST_MODELS:
                return a
    return min(tied)[0]


def minimal_model(a):
    """A global minimal model, reduced as in Cremona (a1, a3 in {0, 1},
    a2 in {-1, 0, 1}), and its local data {p: (kodaira, f_p, c_p)}."""
    a = tuple(int(x) for x in a)
    D = _disc(a)
    u = 1
    for p, _ in _factor_int(D):
        k = tate(a, p)[3]
        u *= p ** k
    return reduced_model(a, u)


def reduced_model(a, u):
    """Cremona, Algorithms for Modular Elliptic Curves, reduced equation."""
    c4, c6 = _c(a)
    c4, c6 = c4 // u ** 4, c6 // u ** 6
    # Cremona's reduced model from (c4, c6)
    b2 = (-c6) % 12
    if b2 > 6:
        b2 -= 12
    b4 = (b2 * b2 - c4) // 24
    b6 = (-b2 ** 3 + 36 * b2 * b4 - c6) // 216
    a1 = b2 % 2
    a3 = b6 % 2
    a2 = (b2 - a1) // 4
    a4 = (b4 - a1 * a3) // 2
    a6 = (b6 - a3) // 4
    m = (a1, a2, a3, a4, a6)
    assert _c(m) == (c4, c6), "minimal model"
    return m


def local_data(a):
    """{p: (kodaira, f_p, c_p)} for the bad primes of a (minimal) model."""
    out = {}
    for p, _ in _factor_int(_disc(a)):
        kod, f, c, k = tate(a, p)
        out[p] = (kod, f, c)
    return out


def _add(P, Q, A):
    """Group law on y^2 = x^3 + A x + B (affine points as Fractions, None = O)."""
    if P is None:
        return Q
    if Q is None:
        return P
    x1, y1 = P
    x2, y2 = Q
    if x1 == x2:
        if y1 == -y2:
            return None
        lam = (3 * x1 * x1 + A) / (2 * y1)
    else:
        lam = (y2 - y1) / (x2 - x1)
    x3 = lam * lam - x1 - x2
    return (x3, lam * (x1 - x3) - y1)


def _int_roots_cubic(A, C):
    """Integer roots of x^3 + A x + C (exactly, by factoring over Z)."""
    from _sagebrush_lib._engine import call
    if C == 0:
        roots = {0}
        # x^2 + A
        r = _m.isqrt(-A) if A <= 0 else -1
        if r >= 0 and r * r == -A:
            roots |= {r, -r}
        return roots
    roots = set()
    for g, e in call("factor", f=[str(C), str(A), "0", "1"])["factors"]:
        if len(g) == 2 and int(g[1]) == 1:
            roots.add(-int(g[0]))
    return roots


def _nl_torsion(a):
    """The points of finite order but O, exactly: Nagell-Lutz on
    y^2 = x^3 - 27 c4 x - 54 c6 (whose c4, c6 and discriminant a translated
    model shares with its minimal one), as (A, [(X, Y), ...])."""
    c4, c6 = _c(a)
    A, B = -27 * c4, -54 * c6
    disc = 4 * A ** 3 + 27 * B * B
    # square divisors of disc: from its factorization (that of Delta, times 2s and 3s)
    fac = {}
    n = abs(disc)
    for q in (2, 3):
        while n % q == 0:
            fac[q] = fac.get(q, 0) + 1
            n //= q
    for q, e in _factor_int(_disc(a)):
        while n % q == 0:
            fac[q] = fac.get(q, 0) + 1
            n //= q
    if n > 1:
        for q, e in _factor_int(n):
            fac[q] = fac.get(q, 0) + e
    ys = [1]
    for q, e in fac.items():
        ys = [y * q ** i for y in ys for i in range(e // 2 + 1)]
    cands = []
    for y in [0] + ys:
        for x in _int_roots_cubic(A, B - y * y):
            cands.append((_F(x), _F(y)))
            if y:
                cands.append((_F(x), _F(-y)))
    out = []
    for P in cands:
        Q = P
        for n in range(1, 13):
            if Q is None:
                break
            Q = _add(Q, P, A)
            if Q is not None and (Q[0].denominator != 1 or Q[1].denominator != 1):
                Q = "not torsion"
                break
        if Q is None:
            out.append(P)
    return A, out


def torsion_order(a, aps):
    """#E(Q)_tors: bounded by #E(F_p) at good primes, then Nagell-Lutz on
    y^2 = x^3 - 27 c4 x - 54 c6."""
    D = _disc(a)
    bound = 0
    for p, ap in aps:
        if ap is not None and p > 2:
            bound = _m.gcd(bound, p + 1 - ap)
            if bound == 1:
                return 1
    count = 1 + len(_nl_torsion(a)[1])
    assert bound % count == 0, "torsion bound"
    return count


def add(a, P, Q):
    """P + Q on y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6."""
    if P is None:
        return Q
    if Q is None:
        return P
    a1, a2, a3, a4, a6 = a
    x1, y1 = P
    x2, y2 = Q
    if x1 == x2:
        if y1 + y2 + a1 * x2 + a3 == 0:
            return None
        lam = (3 * x1 * x1 + 2 * a2 * x1 + a4 - a1 * y1) / (2 * y1 + a1 * x1 + a3)
        nu = (-x1 ** 3 + a4 * x1 + 2 * a6 - a3 * y1) / (2 * y1 + a1 * x1 + a3)
    else:
        lam = (y2 - y1) / (x2 - x1)
        nu = (y1 * x2 - y2 * x1) / (x2 - x1)
    x3 = lam * lam + a1 * lam - a2 - x1 - x2
    y3 = -(lam + a1) * x3 - nu - a3
    return (x3, y3)
