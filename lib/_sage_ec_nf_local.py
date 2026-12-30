"""Local data of elliptic curves over number fields: Tate's algorithm at a
prime ideal, in exact arithmetic.  Loaded on first use.

The steps S1 to S11, their sources and their proofs are in
design/tate-algorithm.md.  This is the plain version: every residue is computed
from the exact element.  It works for primes of any size.
"""

from _sage_ec_qq import KodairaSymbol_class, _LocalData


class _Residues:
    """Roots over the residue field k of a prime ideal."""

    def __init__(self, k):
        self.k = k
        self.p, self.q = int(k.characteristic()), int(k.order())

    def proot(self, c):
        return c ** (self.q // self.p)

    def is_square(self, c):
        return self.p == 2 or not c or c ** ((self.q - 1) // 2) == 1

    def quadratic(self, a, b, c):
        """The roots of a T^2 + b T + c: ("double", root), "split" or "inert"."""
        if self.p == 2:
            if not b:
                return "double", self.proot(c/a)
            z = trace = a*c/(b*b)
            for _ in range(self.q.bit_length() - 2):
                z = z*z
                trace = trace + z
            return "inert" if trace else "split"
        d = b*b - 4*a*c
        if not d:
            return "double", -b/(2*a)
        return "split" if self.is_square(d) else "inert"

    def cubic(self, b, c, d):
        """The roots of T^3 + b T^2 + c T + d: ("distinct", their number in
        k), ("double", root) or ("triple", root)."""
        if b*b*c*c - 4*c*c*c - 4*b*b*b*d - 27*d*d + 18*b*c*d:
            return "distinct", self.count((d, c, b))
        e = b*b - 3*c
        if not e:
            return "triple", self.proot(-d) if self.p == 3 else -b/3
        return "double", self.proot(c) if self.p == 2 else (9*d - b*c)/(2*e)

    def count(self, f):
        """The number of roots in k of a monic cubic without multiple roots,
        f its coefficients from the constant one on: deg gcd(f, T^q - T)."""
        zero, one = self.k(0), self.k(1)

        def mul(x, y):
            z = [zero]*5
            for i, a in enumerate(x):
                for j, b in enumerate(y):
                    z[i + j] = z[i + j] + a*b
            for n in (4, 3):
                for i in range(3):
                    z[n - 3 + i] = z[n - 3 + i] - z[n]*f[i]
            return z[:3]
        h = [one, zero, zero]
        for bit in bin(self.q)[2:]:
            h = mul(h, h)
            if bit == "1":
                h = mul(h, [zero, one, zero])
        g, h = list(f) + [one], [h[0], h[1] - one, h[2]]
        while True:
            while h and not h[-1]:
                h.pop()
            if not h:
                return len(g) - 1
            while len(g) >= len(h):
                t = g[-1]/h[-1]
                for i in range(len(h)):
                    g[len(g) - len(h) + i] = g[len(g) - len(h) + i] - t*h[i]
                g.pop()
            g, h = h, g


class _Place:
    """The valuation at P with the uniformizer w = 1/tau, where v_P(tau) = -1
    and tau is integral at all other primes, so that dividing by w keeps what
    is integral elsewhere integral.

    pi is an element with v_P(pi) = 1: p when p is unramified, else the
    second generator of P = (p, pi), as p and pi would both lie in P^2
    otherwise.  tau = n/pi with n in the ideal pi P^-1 and 1 modulo P."""

    def __init__(self, P):
        K = self.K = P.number_field()
        self.P = P
        self.pi = K(P._p) if P._e == 1 else P._pi
        rest = K.ideal(self.pi)/P
        n = K(1) if rest == K.ideal(1) else K.solve_CRT([K(0), K(1)], [rest, P])
        self.tau = n/self.pi
        self.k = P.residue_field()
        self.unit = self.k(self.pi*self.tau)

    def v(self, x, big=10**9):
        return int(x.valuation(self.P)) if x else big

    def residue(self, x, n):
        """The residue of x/w^n, for v(x) >= n."""
        return self.k(x*self.tau**n)

    def lift(self, c, n):
        """An integral y with v(y) >= n and residue(y, n) = c."""
        return self.K(self.k._lift(c/self.unit**n))*self.pi**n


def tate(a, P):
    """Tate's algorithm at the prime ideal P for the equation a: the Kodaira
    symbol, f, c, whether multiplicative reduction is split (else None), v of
    the minimal discriminant, and an equation minimal at P, integral at every
    other prime where a is.

    EXAMPLES::

        sage: from _sage_ec_nf_local import tate  # sagebrush only
        sage: K.<i> = QuadraticField(-1)  # sagebrush only
        sage: tate((K(0), K(0), K(0), i, K(1)), K.prime_above(2))[:5]  # sagebrush only
        ('II', 8, 1, None, 8)
    """
    from _sage_ec_local import _b, _c, _change, _disc
    L = _Place(P)
    v, residue, lift, zero = L.v, L.residue, L.lift, L.K(0)
    R = _Residues(L.k)
    # (an equation that isn't integral at P: multiplied by powers of pi)
    n = max(-(v(c, 0) // i) for c, i in zip(a, (1, 2, 3, 4, 6)))
    if n > 0:
        a = [c*L.pi**(n*i) for c, i in zip(a, (1, 2, 3, 4, 6))]
    vD = v(_disc(a))
    while True:
        if vD == 0:
            return "I0", 0, 1, None, 0, tuple(a)  # S1
        # S2
        A = [residue(c, 0) for c in a]
        b2, b4, b6, _ = [residue(c, 0) for c in _b(a)]
        if R.p == 2:
            if A[0]:
                x = A[2]/A[0]
                y = (x*x + A[3])/A[0]
            else:
                x = R.proot(A[3])
                y = R.proot(((x + A[1])*x + A[3])*x + A[4])
        elif R.p == 3:
            x = -b4/b2 if b2 else R.proot(-b6)
            y = A[0]*x + A[2]
        else:
            c4 = residue(_c(a)[0], 0)
            x = (18*b6 - b2*b4)/c4 if c4 else -b2/12
            y = -(A[0]*x + A[2])/2
        a = _change(a, lift(x, 0), zero, lift(y, 0))
        b2, b4, b6, b8 = _b(a)

        def in_y(j):
            return R.quadratic(L.k(1), residue(a[2], j), -residue(a[4], 2*j))

        if v(b2) == 0:
            split = R.quadratic(L.k(1), residue(a[0], 0), -residue(a[1], 0)) == "split"
            return "I%d" % vD, 1, vD if split else 2 - vD % 2, split, vD, tuple(a)
        if v(a[4]) == 1:
            return "II", vD, 1, None, vD, tuple(a)  # S3
        if v(b8) == 2:
            return "III", vD - 1, 2, None, vD, tuple(a)  # S4
        if v(b6) == 2:
            return "IV", vD - 2, 3 if in_y(1) == "split" else 1, None, vD, tuple(a)  # S5
        # S6
        if R.p == 2:
            s, t = R.proot(residue(a[1], 0)), R.proot(residue(a[4], 2))
        else:
            s, t = -residue(a[0], 0)/2, -residue(a[2], 1)/2
        a = _change(a, zero, lift(s, 0), lift(t, 1))
        kind, x = R.cubic(residue(a[1], 1), residue(a[3], 2), residue(a[4], 3))
        if kind == "distinct":
            return "I0*", vD - 4, 1 + x, None, vD, tuple(a)
        a = _change(a, lift(x, 1), zero, zero)
        if kind == "double":
            # S7
            n = j = 1
            while True:
                q = in_y(j + 1) if n % 2 else R.quadratic(residue(a[1], 1), residue(a[3], j + 2), residue(a[4], 2*j + 3))
                if q in ("split", "inert"):
                    return "I%d*" % n, vD - 4 - n, 4 if q == "split" else 2, None, vD, tuple(a)
                y = lift(q[1], j + 1)
                a = _change(a, zero, zero, y) if n % 2 else _change(a, y, zero, zero)
                j += 1 - n % 2
                n += 1
        # S8
        q = in_y(2)
        if q in ("split", "inert"):
            return "IV*", vD - 6, 3 if q == "split" else 1, None, vD, tuple(a)
        a = _change(a, zero, zero, lift(q[1], 2))
        if v(a[3]) == 3:
            return "III*", vD - 7, 2, None, vD, tuple(a)  # S9
        if v(a[4]) == 5:
            return "II*", vD - 8, 1, None, vD, tuple(a)  # S10
        a = [c*L.tau**i for c, i in zip(a, (1, 2, 3, 4, 6))]  # S11
        vD -= 12


class LocalData(_LocalData):
    """The reduction of a curve over a number field at a prime ideal."""

    def __init__(self, E, P):
        from _sage_ec_nf import EllipticCurve_number_field
        from sage_all import Integer
        self._p = P
        symbol, f, c, self._split, v, a = tate(E._a, P)
        self._symbol = KodairaSymbol_class(symbol)
        self._f, self._c, self._v = Integer(f), Integer(c), Integer(v)
        self._model = E if tuple(a) == E._a else EllipticCurve_number_field(E._R, a)

    def prime(self):
        return self._p

    def bad_reduction_type(self):
        """1 for split and -1 for non-split multiplicative reduction, 0 for
        additive, None for good."""
        if self._f == 0:
            return None
        return 0 if self._f > 1 else 1 if self._split else -1
