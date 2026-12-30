"""Elliptic curves over a prime field: GF(p) or Zmod(p), p prime.

y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6, its points in affine
coordinates (the point at infinity is None), the group law of the general
Weierstrass form, and the number of points:

- p < 4096: counted, x by x (a Legendre symbol per x);
- j = 0 or j = 1728 (on the short model): the complex-multiplication
  candidates (Cornacchia), told apart by points; any p, so secp256k1's;
- otherwise: Mestre's baby-step giant-step on the curve and its quadratic
  twist, in the Hasse interval (O(p^(1/4)) steps; Sage uses PARI's SEA),
  its baby-step table admitted against the memory figure.

EllipticCurve() (in _sage_modular) comes here when the base ring is a prime
field or Zmod(p), or a coefficient is an element of one.
"""

import math as _m
import random as _random

from _sage_ec_iso import FiniteCurveMethods
from _sage_ecpoint import affine_point, points_over


def _sa():
    import sage_all
    return sage_all


def _ff():
    import _sage_ff
    return _sage_ff


def _is_modp_ring(R):
    return isinstance(R, _ff().IntegerModRing_)


def _same_ring(R, S):
    return R._n == S._n and bool(R._is_gf) == bool(S._is_gf)


def _v(c):
    """The int in [0, p) of an element of the base ring."""
    return c._v


def _legendre(a, p):
    a %= p
    if a == 0:
        return 0
    return 1 if pow(a, (p - 1) // 2, p) == 1 else -1


def _cornacchia(d, p):
    """(a, b) with a^2 + d*b^2 = p (p prime), or None."""
    r = _ff()._sqrt_mod_prime(-d % p, p)
    if not r:
        return None
    r0 = r[-1]
    a, b = p, r0
    lim = _m.isqrt(p)
    while b > lim:
        a, b = b, a % b
    rest = p - b * b
    if rest % d:
        return None
    c2 = rest // d
    c = _m.isqrt(c2)
    return (b, c) if c * c == c2 else None


class _Curve:
    """The arithmetic of y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6 over
    Z/pZ on ints: a point is (x, y) or None (the point at infinity)."""

    def __init__(self, a, p):
        self.a = tuple(int(c) % p for c in a)
        self.p = p

    def on_curve(self, x, y):
        a1, a2, a3, a4, a6 = self.a
        return (y * y + a1 * x * y + a3 * y - (x * x * x + a2 * x * x + a4 * x + a6)) % self.p == 0

    def neg(self, P):
        if P is None:
            return None
        a1, _, a3, _, _ = self.a
        x, y = P
        return (x, (-y - a1 * x - a3) % self.p)

    def add(self, P, Q):
        if P is None:
            return Q
        if Q is None:
            return P
        p = self.p
        a1, a2, a3, a4, a6 = self.a
        x1, y1 = P
        x2, y2 = Q
        if x1 == x2:
            if (y1 + y2 + a1 * x2 + a3) % p == 0:
                return None
            d = (2 * y1 + a1 * x1 + a3) % p
            inv = pow(d, -1, p)
            lam = (3 * x1 * x1 + 2 * a2 * x1 + a4 - a1 * y1) * inv % p
            nu = (-x1 * x1 * x1 + a4 * x1 + 2 * a6 - a3 * y1) * inv % p
        else:
            inv = pow(x2 - x1, -1, p)
            lam = (y2 - y1) * inv % p
            nu = (y1 * x2 - y2 * x1) * inv % p
        x3 = (lam * lam + a1 * lam - a2 - x1 - x2) % p
        y3 = (-(lam + a1) * x3 - nu - a3) % p
        return (x3, y3)

    def mul(self, n, P):
        n = int(n)
        if n < 0:
            n, P = -n, self.neg(P)
        R = None
        while n:
            if n & 1:
                R = self.add(R, P)
            n >>= 1
            if n:
                P = self.add(P, P)
        return R

    def miller(self, n, P, X):
        """f_{n,P}(X) for n >= 1, an affine P and an affine X: f_{n,P} has the
        divisor n(P) - (nP) - (n - 1)(O) and is normalized at O (its lines
        y - lam*x - nu and x - c are monic in the uniformizer x/y).  Miller's
        algorithm, V. S. Miller, "The Weil pairing, and its efficient
        calculation", J. Cryptology 17 (2004), section 3.  None when a line
        vanishes at X: then X is a multiple of P."""
        p = self.p
        a1, a2, a3, a4, a6 = self.a
        xq, yq = X

        def step(T, S):
            # (the line through T and S over the vertical line through T + S,
            # at X, as (numerator, denominator); and T + S)
            if T is None or S is None:
                return 1, 1, self.add(T, S)
            x1, y1 = T
            x2, y2 = S
            if x1 == x2 and (y1 + y2 + a1 * x2 + a3) % p == 0:
                return (xq - x1) % p, 1, None
            if x1 == x2:
                lam = (3 * x1 * x1 + 2 * a2 * x1 + a4 - a1 * y1) * pow(2 * y1 + a1 * x1 + a3, -1, p) % p
            else:
                lam = (y2 - y1) * pow(x2 - x1, -1, p) % p
            U = self.add(T, S)
            return (yq - y1 - lam * (xq - x1)) % p, (xq - U[0]) % p, U

        num, den = 1, 1
        T = P
        for bit in bin(n)[3:]:
            a, b, T = step(T, T)
            num, den = num * num * a % p, den * den * b % p
            if bit == "1":
                a, b, T = step(T, P)
                num, den = num * a % p, den * b % p
            if num == 0 or den == 0:
                return None
        if num == 0 or den == 0:
            return None
        return num * pow(den, -1, p) % p

    def ys(self, x):
        """The y with (x, y) on the curve, ascending."""
        p = self.p
        a1, a2, a3, a4, a6 = self.a
        x %= p
        if p == 2:
            return [y for y in (0, 1) if self.on_curve(x, y)]
        h = (a1 * x + a3) % p
        f = (x * x * x + a2 * x * x + a4 * x + a6) % p
        disc = (h * h + 4 * f) % p
        inv2 = (p + 1) // 2
        return sorted({(s - h) * inv2 % p for s in _ff()._sqrt_mod_prime(disc, p)})

    def short(self):
        """(A, B) of the short model y^2 = x^3 + A x + B (p > 3), isomorphic."""
        p = self.p
        c4, c6 = self.c4c6()
        return (-27 * c4 % p, -54 * c6 % p)

    def b_invariants(self):
        a1, a2, a3, a4, a6 = self.a
        b2 = a1 * a1 + 4 * a2
        b4 = 2 * a4 + a1 * a3
        b6 = a3 * a3 + 4 * a6
        b8 = a1 * a1 * a6 + 4 * a2 * a6 - a1 * a3 * a4 + a2 * a3 * a3 - a4 * a4
        return b2, b4, b6, b8

    def c4c6(self):
        b2, b4, b6, _ = self.b_invariants()
        p = self.p
        return ((b2 * b2 - 24 * b4) % p, (-b2 ** 3 + 36 * b2 * b4 - 216 * b6) % p)

    def discriminant(self):
        b2, b4, b6, b8 = self.b_invariants()
        return (-b2 * b2 * b8 - 8 * b4 ** 3 - 27 * b6 * b6 + 9 * b2 * b4 * b6) % self.p

    def points_from(self, start=0):
        """Points (x, y) for x = start, start + 1, ... (each x's first y)."""
        x = start
        while x < self.p:
            ys = self.ys(x)
            if ys:
                yield (x, ys[-1])
            x += 1


def _naive_count(C):
    p = C.p
    if p == 2:
        return 1 + sum(len(C.ys(x)) for x in range(2))
    a1, a2, a3, a4, a6 = C.a
    n = 1 + p
    for x in range(p):
        h = (a1 * x + a3) % p
        f = (x * x * x + a2 * x * x + a4 * x + a6) % p
        n += _legendre(h * h + 4 * f, p)
    return n


def _hasse(p):
    w = _m.isqrt(4 * p)
    return p + 1 - w, p + 1 + w


def _point_order_multiple(C, P, lo, hi):
    """An m in [lo, hi] with m*P = O (baby-step giant-step), or None."""
    width = hi - lo
    s = _m.isqrt(width) + 1
    table = {}
    R = None
    for j in range(s):
        table.setdefault(R, j)
        R = C.add(R, P)
    G = C.mul(s, P)
    Q = C.mul(lo, P)
    for i in range(s + 1):
        j = table.get(C.neg(Q))
        if j is not None:
            m = lo + i * s + j
            if m <= hi:
                return m
        Q = C.add(Q, G)
    return None


def _order_from_multiple(C, P, m):
    """The order of P, given m with m*P = O."""
    o = m
    for q, _ in _sa().factor(m) if m > 1 else []:
        q = int(q)
        while o % q == 0 and C.mul(o // q, P) is None:
            o //= q
    return o


def _crt_count(M, Mt, p, lo, hi):
    """The N in [lo, hi] with M | N and Mt | 2p + 2 - N: (first, unique?)."""
    g = _m.gcd(M, Mt)
    t = (2 * p + 2) % Mt
    if t % g:
        return None, False
    L = M // g * Mt
    # N = M*k, M*k = t (mod Mt): k = (t/g) * (M/g)^-1 (mod Mt/g)
    mt = Mt // g
    k = (t // g) * pow(M // g, -1, mt) % mt if mt > 1 else 0
    N0 = M * k % L
    first = lo + (N0 - lo) % L
    if first > hi:
        return None, False
    return first, first + L > hi


def _table_bytes(p):
    """About the bytes of a baby-step table of _mestre over GF(p): about
    sqrt(hi - lo) points of the Hasse interval, about 600 bytes each in pyjs
    (230 in CPython) and two ints of bits(p) bits."""
    lo, hi = _hasse(p)
    return (_m.isqrt(hi - lo) + 1) * (600 + 8 * ((p.bit_length() + 29) // 30))


def _mestre(C):
    p = C.p
    A, B = C.short()
    S = _Curve((0, 0, 0, A, B), p)
    d = 2
    while _legendre(d, p) != -1:
        d += 1
    T = _Curve((0, 0, 0, A * d * d, B * d * d * d), p)
    lo, hi = _hasse(p)
    # (the baby-step table is admitted before the loop against a quarter of
    # the memory figure; one no larger than for p < 2^64, about 80 MB, is
    # always built, as it was before the guard, whatever the figure)
    need = _table_bytes(p)
    import _capacity
    limit = max(_capacity.heap_figure() // 4, _table_bytes(2 ** 64 - 1))
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("Counting the points of an elliptic curve over GF(%d) by baby-step giant-step" % p,
                                     need, limit, "one table")
    M, Mt = 1, 1
    gs, gt = S.points_from(0), T.points_from(0)
    for _ in range(400):
        for curve, gen, twist in ((S, gs, False), (T, gt, True)):
            P = next(gen, None)
            if P is None:
                continue
            m = _point_order_multiple(curve, P, lo, hi)
            if m is None:
                continue
            o = _order_from_multiple(curve, P, m)
            if twist:
                Mt = Mt * o // _m.gcd(Mt, o)
            else:
                M = M * o // _m.gcd(M, o)
            first, unique = _crt_count(M, Mt, p, lo, hi)
            if unique:
                return first
    raise RuntimeError("point counting did not converge (p = %d)" % p)


def _cm_count(C):
    """The number of points when the short model has A = 0 or B = 0, or None."""
    p = C.p
    A, B = C.short()
    if A == 0:
        if p % 3 == 2:
            return p + 1
        a, b = _cornacchia(3, p)
        traces = {2 * a, -2 * a, a + 3 * b, -(a + 3 * b), a - 3 * b, -(a - 3 * b)}
    elif B == 0:
        if p % 4 == 3:
            return p + 1
        a, b = _cornacchia(1, p)
        traces = {2 * a, -2 * a, 2 * b, -2 * b}
    else:
        return None
    S = _Curve((0, 0, 0, A, B), p)
    cands = sorted(p + 1 - t for t in traces)
    for P in S.points_from(0):
        cands = [N for N in cands if S.mul(N, P) is None]
        if len(cands) <= 1:
            break
    if len(cands) != 1:
        raise RuntimeError("point counting did not converge (p = %d)" % p)
    return cands[0]


def _count(C):
    p = C.p
    if p < 4096:
        return _naive_count(C)
    N = _cm_count(C)
    if N is not None:
        return N
    return _mestre(C)


def _exact_integer(x):
    """x as an int when it is exactly an integer (a bool, an int, an integral
    rational or real, a residue by its lift); None otherwise."""
    from fractions import Fraction
    if isinstance(x, (bool, int)):
        return int(x)
    if isinstance(x, str):
        return None
    num, den = getattr(x, "numerator", None), getattr(x, "denominator", None)
    if callable(num) and callable(den):
        return int(num()) if int(den()) == 1 else None
    if isinstance(x, (Fraction, float)):
        if isinstance(x, float) and (x != x or x in (float("inf"), float("-inf"))):
            return None
        q = Fraction(x)
        return int(q) if q.denominator == 1 else None
    if callable(getattr(x, "is_integer", None)):
        try:
            return int(x) if x.is_integer() else None
        except (TypeError, ValueError, OverflowError):
            return None
    if callable(getattr(x, "lift", None)):
        try:
            return int(x)
        except (TypeError, ValueError):
            return None
    return None


def _zz_text(x):
    """The integer that text (or bytes) x writes as ZZ reads it, None for
    other text: up to a NUL, underscores dropped anywhere, a sign, then
    decimal digits or digits after a base prefix ('0x2', '0b10', '0o2'),
    ASCII blanks ignored after the sign and among the digits."""
    if isinstance(x, bytes):
        try:
            # (up to a NUL first, as Sage reads it: b'3\x00\xff' is 3)
            x = bytes(x).split(b"\0")[0].decode("ascii")
        except UnicodeDecodeError:
            return None
    # (one pass, never a regular expression: three runs of blanks that touch
    # backtrack in cubic time on a long blank text)
    s = x.split("\0")[0].replace("_", "")
    blank = " \t\n\r\f\v"
    i, n = 0, len(s)
    while i < n and s[i] in blank:
        i += 1
    sign = ""
    if i < n and s[i] in "+-":
        sign, i = s[i], i + 1
        while i < n and s[i] in blank:
            i += 1
    base = 10
    if s[i:i + 2] in ("0x", "0X", "0b", "0B", "0o", "0O"):
        base, i = {"x": 16, "b": 2, "o": 8}[s[i + 1].lower()], i + 2
    digits = "".join(c for c in s[i:] if c not in blank)
    ok = "0123456789abcdefghijklmnopqrstuvwxyz"[:base]
    ok += ok.upper()
    if not digits or any(c not in ok for c in digits):
        return None
    return int(sign + digits, base)


def _zero_scalar(Q):
    """Whether Q is a scalar Sage takes as the identity in point
    arithmetic: the integer 0 (False too), or a Python float 0.0 (Sage's P + float(0)
    is P; an RR element is refused)."""
    return (isinstance(Q, int) and Q == 0) or (type(Q) is float and Q == 0.0)


def point_set(E):
    """E's group of points, made once and kept on E (Sage returns the same
    object: P.parent() is P.parent())."""
    S = getattr(E, "_point_set", None)
    if S is None:
        S = EllipticCurvePointSet(E)
        E._point_set = S
    return S


class Sequence_generic(list):
    """The points of a curve, as Sage lists them: a list that can't be
    changed in place (copy it with list(L)); slices and sums are lists.

    EXAMPLES::

        sage: L = EllipticCurve(GF(5), [1, 1]).points(); L[0] = L[1]
        Traceback (most recent call last):
        ...
        ValueError: object is immutable; please change a copy instead.
        sage: M = list(L); M[0] = L[1]; len(M), len(L), L == list(L)
        (9, 9, True)
    """

    def _refuse(self, *args, **kwds):
        raise ValueError("object is immutable; please change a copy instead.")

    __setitem__ = __delitem__ = append = extend = insert = remove = pop = clear = sort = reverse = _refuse

    def __iadd__(self, other):
        # (L += M makes L a new list; other names of L keep the points)
        return list(self) + list(other)

    def __imul__(self, n):
        return list(self) * n

    def __hash__(self):
        return hash(tuple(self))

    def __reduce_ex__(self, protocol):
        return (Sequence_generic, (list(self),))

    def is_immutable(self):
        return True

    def is_mutable(self):
        return False

    def universe(self):
        return self[0].parent()


class EllipticCurvePointSet:
    """The group of points of an elliptic curve over a finite field.

    EXAMPLES::

        sage: E = EllipticCurve([Mod(7, 11), Mod(2, 11)]); E(0).parent()
        Abelian group of points on Elliptic Curve defined by y^2 = x^3 + 7*x + 2 over Ring of integers modulo 11
    """

    def __init__(self, E):
        self._E = E

    def __repr__(self):
        return "Abelian group of points on %s" % (self._E,)

    def __eq__(self, other):
        return isinstance(other, EllipticCurvePointSet) and other._E == self._E

    def __hash__(self):
        return hash(("pointset", self._E))

    def __call__(self, *args):
        """The point with these coordinates; without any, the infinite one.

        EXAMPLES::

            sage: E = EllipticCurve(GF(7), [1, 0]); E(GF(7))(), E(GF(7))(0, 0)
            ((0 : 1 : 0), (0 : 0 : 1))

        An element of a torsion subgroup is refused (but over QQ), as in Sage,
        though the curve itself takes it::

            sage: E = EllipticCurve(GF(5), [0, 1]); g = EllipticCurve(QQ, [0, 1]).torsion_subgroup().gen(0); E(g)
            (2 : 3 : 1)
            sage: E(GF(5))(g)
            Traceback (most recent call last):
            ...
            TypeError: an element of Torsion Subgroup isomorphic to Z/6 associated to the Elliptic Curve defined by y^2 = x^3 + 1 over Rational Field is no point
        """
        if len(args) == 1 and type(args[0]).__name__ == "_TorsionElement" and self.base_ring() is not _sa().QQ:
            raise TypeError("an element of %r is no point" % (args[0].parent(),))
        return self._E(*args) if args else self._E(0)

    def __contains__(self, P):
        # (a point of this curve, as in Sage: not the integer 0, nor a point
        # of another curve, nor the group itself)
        # (a torsion subgroup's element is not one: its parent is the
        # subgroup, and it has no curve())
        return (getattr(P, "_group", None) is None and getattr(P, "curve", None) is not None
                and not isinstance(P, (int, EllipticCurvePointSet)) and P.curve() == self._E)

    def base_ring(self):
        """The curve's field: QQ, or GF(p).

        EXAMPLES::

            sage: EllipticCurve('37a1')(0).parent().base_ring()
            Rational Field
        """
        return self._E.base_ring()

    def zero(self):
        return self._E(0)

    def curve(self):
        return self._E

    def points(self):
        return self._E.points()

    def order(self):
        return self._E.order()

    cardinality = order


class EllipticCurvePoint_finite_field:
    """A point of an elliptic curve over a finite field, printed in projective
    coordinates as Sage does.

    EXAMPLES::

        sage: E = EllipticCurve([Mod(7, 11), Mod(2, 11)])
        sage: P = E((Mod(8, 11), Mod(3, 11))); Q = E(Mod(10, 11), Mod(4, 11)); P, Q
        ((8 : 3 : 1), (10 : 4 : 1))
        sage: (P + Q).xy(), (-Q).xy(), (3 * P - 4 * Q).xy()
        ((7, 3), (10, 7), (10, 4))
        sage: E(0), P.order(), P[0], P[2]
        ((0 : 1 : 0), 7, 8, 1)
    """

    __slots__ = ("_E", "_P", "_order")

    def __init__(self, E, P):
        self._E = E
        self._P = P
        self._order = None

    def __repr__(self):
        if self._P is None:
            return "(0 : 1 : 0)"
        return "(%s : %s : 1)" % self._P

    def _latex_(self):
        if self._P is None:
            return "\\left(0 : 1 : 0\\right)"
        return "\\left(%d : %d : 1\\right)" % self._P

    def parent(self):
        return point_set(self._E)

    def curve(self):
        return self._E

    def scheme(self):
        return self._E

    def change_ring(self, R):
        """Map the curve and the projective coordinates into R."""
        return self._E.change_ring(R)(self)

    def __iter__(self):
        return iter(self._coords())

    def __len__(self):
        return 3

    def _coords(self):
        R = self._E._R
        if self._P is None:
            return (R(0), R(1), R(0))
        return (R(self._P[0]), R(self._P[1]), R(1))

    def __getitem__(self, i):
        return self._coords()[i]

    def xy(self):
        """The affine coordinates (x, y); a ZeroDivisionError at infinity, as Sage's.

        EXAMPLES::

            sage: E = EllipticCurve([Mod(7, 11), Mod(2, 11)]); E((8, 3)).xy()
            (8, 3)
            sage: E(0).xy()
            Traceback (most recent call last):
            ...
            ZeroDivisionError: inverse of Mod(0, 11) does not exist
        """
        if self._P is None:
            if isinstance(self._E._C, _ExtensionLaw):
                raise ZeroDivisionError("division by zero in finite field")
            raise ZeroDivisionError("inverse of Mod(0, %d) does not exist" % self._E._p)
        R = self._E._R
        return (R(self._P[0]), R(self._P[1]))

    def is_zero(self):
        return self._P is None

    def __bool__(self):
        return self._P is not None

    def _other(self, Q):
        if not isinstance(Q, EllipticCurvePoint_finite_field) or not (Q._E == self._E):
            raise TypeError("unsupported operand parent(s) for +: '%s' and '%s'" % (self.parent(), _sa().parent(Q)))
        return Q._P

    def __add__(self, Q):
        if _zero_scalar(Q):
            return self
        return EllipticCurvePoint_finite_field(self._E, self._E._C.add(self._P, self._other(Q)))

    def __radd__(self, Q):
        if _zero_scalar(Q):
            return self
        return NotImplemented

    def __rsub__(self, Q):
        # (0 - P is -P, as in Sage, B26-F3; float(0) - P too)
        if _zero_scalar(Q):
            return -self
        return NotImplemented

    def __sub__(self, Q):
        if _zero_scalar(Q):
            return self
        C = self._E._C
        return EllipticCurvePoint_finite_field(self._E, C.add(self._P, C.neg(self._other(Q))))

    def __neg__(self):
        return EllipticCurvePoint_finite_field(self._E, self._E._C.neg(self._P))

    def __pos__(self):
        return self

    def __mul__(self, n):
        if isinstance(n, EllipticCurvePoint_finite_field):
            return NotImplemented
        if isinstance(n, float):
            # (an integral float is its integer, as in Sage; a NaN and an
            # infinity are int()'s errors)
            if int(n) != n:
                raise TypeError("cannot convert non-integral float to integer")
            n = int(n)
        if isinstance(n, _ff().IntegerMod):
            n = n._v
        elif isinstance(n, _ff().FiniteFieldElement) and n.is_in_prime_field():
            # (an element of GF(p) in a larger field counts as its residue)
            n = _ff()._prime_field_constant(n)
        try:
            k = int(n)
        except (TypeError, ValueError):
            return NotImplemented
        if k != n and not isinstance(n, int):
            return NotImplemented
        return EllipticCurvePoint_finite_field(self._E, self._E._C.mul(k, self._P))

    __rmul__ = __mul__

    def __lt__(self, Q):
        if not isinstance(Q, EllipticCurvePoint_finite_field) or self._E != Q._E:
            return NotImplemented
        return (self._P is not None, self._P) < (Q._P is not None, Q._P)

    def __eq__(self, Q):
        if isinstance(Q, EllipticCurvePoint_finite_field):
            return Q._E == self._E and Q._P == self._P
        if isinstance(Q, _EmbeddedGroupElement):
            return self == Q._pt
        # (a tuple or list of coordinates is no point, as in Sage; compare
        # with E(...))
        return self._P is None and _zero_scalar(Q)

    def __ne__(self, Q):
        return not self.__eq__(Q)

    def __hash__(self):
        return hash(("ecpt", self._P))

    def log(self, base):
        """The x with x * base equal to this point, 0 <= x < base.order(), or ValueError.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [-2, 1]); P = E(7, 16); (5*P).log(P), (0*P).log(P), P.log(5*P)
            (5, 0, 13)
            sage: P.log(E(0))
            Traceback (most recent call last):
            ...
            ValueError: ECDLog problem has no solution (order does not divide order of base)
        """
        if not isinstance(base, EllipticCurvePoint_finite_field) or base._E != self._E:
            raise ValueError("not a point on the same curve")
        n = base.order()
        if self * int(n):
            raise ValueError("ECDLog problem has no solution (order does not divide order of base)")
        if n == 1:
            return _sa().Integer(0)
        return _sa().discrete_log(self, base, n, operation="+")

    def order(self, algorithm=None):
        """The order of the point in the group of points.

        ``algorithm`` is one of Sage's names: None or ``'pari'`` (from the
        curve's order), ``'generic_small'`` or ``'hybrid'`` (baby-step
        giant-step on the point alone, without counting the curve: fast for
        a point of small order).  As in Sage 10.10, the identity's order and
        an order already computed for the point are returned whatever the
        name; otherwise ``'generic'`` and an unknown name are refused (the
        error Sage 10.10 raises).

        EXAMPLES::

            sage: E = EllipticCurve(GF(42997061), [32122457, 12623843]); E((22035006, 41971927)).order()
            42994062
            sage: EllipticCurve(GF(101), [2, 3])(1, 39).order(algorithm='generic_small')
            96
        """
        if self._P is None:
            return _sa().Integer(1)
        if self._order is not None:
            return self._order
        C = self._E._C
        if algorithm is None or algorithm == "pari":
            o = _order_from_multiple(C, self._P, int(self._E.order()))
        elif algorithm in ("generic_small", "hybrid"):
            # (an order with only small prime factors first, then, for
            # 'hybrid', the curve's count when it can be had, so that a
            # large smooth order or a countable curve isn't left to the
            # sqrt(order) search)
            o = _order_smooth(C, self._P)
            if o is None and algorithm == "hybrid":
                try:
                    o = _order_from_multiple(C, self._P, int(self._E.order()))
                except NotImplementedError:
                    pass
            if o is None:
                o = _order_bsgs(C, self._P)
        else:
            _check_order_algorithm(algorithm)
            raise NotImplementedError("algorithm %r is not available for a point whose order is not known" % (algorithm,))
        self._order = _sa().Integer(o)
        return self._order

    additive_order = order

    def _pairing_args(self, Q, n, negative=False):
        if not isinstance(Q, EllipticCurvePoint_finite_field) or not (Q._E == self._E):
            raise ValueError("points must both be on the same curve")
        k = _exact_integer(n)
        if negative and k is not None and k < 0:
            return k
        if k is None or k <= 0:
            raise ValueError("n must be a positive integer")
        return k

    def weil_pairing(self, Q, n, algorithm=None):
        """The Weil pairing e_n(P, Q) of n-torsion points P = self and Q: an
        n-th root of unity in the base field; 1 when P and Q are linearly
        dependent.  (algorithm, None, 'pari' or 'sage' as in Sage, picks no
        other method here: the value is the same, except for a negative n,
        which pairs as -n, inverted with 'sage' as in Sage 10.10.)

        e_n(P, Q) = (-1)^n f_{n,P}(Q) / f_{n,Q}(P), with f_{n,P} of divisor
        n(P) - n(O) normalized at O: Proposition 8 of V. S. Miller, "The Weil
        pairing, and its efficient calculation", J. Cryptology 17 (2004).

        EXAMPLES::

            sage: E = EllipticCurve(GF(5), [-1, 0]); P = E(0, 0); Q = E(1, 0)
            sage: P.weil_pairing(Q, 2), Q.weil_pairing(P, 2), P.weil_pairing(P, 2), P.weil_pairing(E(0), 2)
            (4, 4, 1, 1)
            sage: P.weil_pairing(E(2, 1), 2)
            Traceback (most recent call last):
            ...
            ValueError: points must both be n-torsion
            sage: E = EllipticCurve(GF(7), [0, 2]); P = E(0, 3); Q = E(3, 1)
            sage: P.weil_pairing(Q, 3), P.weil_pairing(Q, -3), P.weil_pairing(Q, -3, algorithm='sage')
            (4, 4, 2)
        """
        if algorithm not in (None, "pari", "sage"):
            raise ValueError("unknown algorithm")
        n = self._pairing_args(Q, n, negative=True)
        invert = n < 0 and algorithm == "sage"
        n = abs(n)
        C = self._E._C
        if C.mul(n, self._P) is not None or C.mul(n, Q._P) is not None:
            raise ValueError("points must both be n-torsion")
        R = self._E._R
        if self._P is None or Q._P is None or self._P == Q._P:
            return R(1)
        fp = C.miller(n, self._P, Q._P)
        fq = C.miller(n, Q._P, self._P)
        if fp is None or fq is None:
            # (a line of the loop vanishes at Q or P: they are dependent)
            return R(1)
        p = self._E._p
        w = (-1) ** n * fp * pow(fq, -1, p) % p
        return R(pow(w, -1, p) if invert else w)

    def tate_pairing(self, Q, n, k, q=None):
        """The reduced Tate pairing of the n-torsion point P = self with Q:
        f_{n,P}(Q)^((q^k - 1)/n), with f_{n,P} of divisor n(P) - n(O)
        normalized at O, k the embedding degree and q the size of the base
        field (deduced when None).  When Q is a multiple of P, f_{n,P} is
        evaluated at the divisor (Q + R) - (R) instead, for a point R off the
        multiples of P (the same value).  Miller's algorithm, as in
        weil_pairing.

        EXAMPLES::

            sage: E = EllipticCurve(GF(5), [-1, 0]); P = E(0, 0); Q = E(1, 0)
            sage: P.tate_pairing(Q, 2, 1), P.tate_pairing(E(2, 1), 2, 1), P.tate_pairing(P, 2, 1)
            (1, 4, 1)
        """
        n = self._pairing_args(Q, n)
        k = _exact_integer(k)
        if k is None or k <= 0:
            raise ValueError("k must be a positive integer")
        C = self._E._C
        if C.mul(n, self._P) is not None:
            raise ValueError("The point P must be n-torsion")
        p = self._E._p
        q = p if q is None else _exact_integer(q)
        if q is None or q <= 1:
            raise ValueError("q must be an integer greater than 1")
        # (the value is in GF(p)^*: the exponent (q^k - 1)/n matters mod p - 1)
        M = n * (p - 1)
        t = (pow(q, k, M) - 1) % M
        if t % n:
            raise ValueError("n must divide q^k - 1")
        e = t // n
        Rg = self._E._R
        if self._P is None or Q._P is None or e == 0:
            return Rg(1)
        f = C.miller(n, self._P, Q._P)
        if f is None:
            # (Q is a multiple of P: (Q + R) - (R) is equivalent to (Q) - (O))
            for S in C.points_from(0):
                for T in (S, C.neg(S)):
                    U = C.add(Q._P, T)
                    if U is None:
                        continue
                    a, b = C.miller(n, self._P, U), C.miller(n, self._P, T)
                    if a is not None and b is not None:
                        f = a * pow(b, -1, p) % p
                        break
                if f is not None:
                    break
            if f is None:
                raise NotImplementedError("the Tate pairing when every point of the curve over GF(%d) is a "
                                          "multiple of P is not available in Sagebrush yet" % p)
        return Rg(pow(f, e, p))

    def __reduce__(self):
        return (_rebuild_point, (self._E, self._P))


def _order_smooth(C, P, B=1024):
    """The order of P != O when all its prime factors are at most B, else
    None: M*P with M the product of the largest powers q^e <= the Hasse
    bound of the primes q <= B, then M reduced prime by prime (the
    order divides M exactly when M*P = O)."""
    H = C.p + 1 + 2 * _m.isqrt(C.p) + 2
    sieve = bytearray([1]) * (B + 1)
    primes = []
    for q in range(2, B + 1):
        if sieve[q]:
            primes.append(q)
            sieve[q * q::q] = bytearray(len(sieve[q * q::q]))
    M, Q, used = 1, P, []
    for q in primes:
        e = q
        while e * q <= H:
            e *= q
        Q = C.mul(e, Q)
        M *= e
        used.append((q, e))
        if Q is None:
            break
    if Q is not None:
        return None
    # the q-part of the order: the least q^k with q^k (M/q^e) P = O
    o = 1
    for q, e in used:
        R = C.mul(M // e, P)
        while R is not None:
            R = C.mul(q, R)
            o *= q
    return o


def _order_bsgs(C, P):
    """The order of P != O by baby-step giant-step on P alone (Shanks), the
    bound m doubling until m^2 passes the Hasse bound: about sqrt(order)
    additions, so a point of small order is fast even on a curve that
    can't be counted.  With baby steps jP (0 <= j < m) and giant steps imP, the first
    i with imP = jP gives the order im - j."""
    H = C.p + 1 + 2 * _m.isqrt(C.p) + 2
    m = 16
    while True:
        baby = {}
        R = None
        for j in range(m):
            if j and R is None:
                return j
            baby[R] = j
            R = C.add(R, P)
        # (R = mP now, and no jP with 0 < j < m is O)
        G = R
        for i in range(1, m + 1):
            j = baby.get(G)
            if j is not None:
                return i * m - j
            G = C.add(G, R)
        if m * m >= H:
            raise ArithmeticError("no order found for a point within the Hasse bound")
        m *= 2


def _check_order_algorithm(algorithm):
    """Refuse an algorithm name a point's order() doesn't know (Sage's
    documented choices; shared with the points over QQ), with the error
    Sage 10.10 raises."""
    if algorithm is not None and not (isinstance(algorithm, str) and
                                      algorithm in _ORDER_ALGORITHMS):
        raise NotImplementedError("unknown algorithm %r" % (algorithm,))


_ORDER_ALGORITHMS = ("pari", "generic", "generic_small", "hybrid")


def _rebuild_point(E, P):
    return EllipticCurvePoint_finite_field(E, P)


_GROUP_POINT_CAP = 4096


def _prime_factors(m):
    return [int(q) for q, _ in _sa().factor(m)] if m > 1 else []


def _vq(m, q):
    k = 0
    while m % q == 0:
        m //= q
        k += 1
    return k


def _point_of_lcm_order(C, P1, e1, P2, e2):
    """A point of order lcm(e1, e2), from points P1, P2 of orders e1, e2:
    the sum over primes q of the q-primary part of whichever has more q."""
    L = e1 * e2 // _m.gcd(e1, e2)
    R = None
    for q in _prime_factors(L):
        a, b = _vq(e1, q), _vq(e2, q)
        if a >= b:
            R = C.add(R, C.mul(e1 // q ** a, P1))
        else:
            R = C.add(R, C.mul(e2 // q ** b, P2))
    return R, L


def _weil_value(C, n, P, Q):
    """e_n(P, Q) as an integer mod p, for n-torsion points P, Q on C (Miller's
    algorithm, as EllipticCurvePoint_finite_field.weil_pairing)."""
    p = int(C.p)
    if P is None or Q is None or P == Q:
        return 1
    fp = C.miller(n, P, Q)
    fq = C.miller(n, Q, P)
    if fp is None or fq is None:
        return 1  # a line of the loop vanishes at Q or P: dependent
    return (-1) ** n * fp * pow(fq, -1, p) % p


def _complement(C, l, P, R, a, b):
    """Remove R's component along P modulo l^(b-a), one digit at a time.

    The pairing certifies order l^a modulo <P>, not necessarily in E.
    At digit i, l^(b-1-i) R belongs to the line generated by l^(b-1) P.
    Subtracting a multiple of P leaves the pairing unchanged.
    """
    T = C.mul(l**(b-1), P)
    for i in range(b-a):
        U = C.mul(l**(b-1-i), R)
        if U is None:
            continue
        # Baby steps and giant steps on the order-l line.
        m = _m.isqrt(l)+1
        table = {C.mul(j, T): j for j in range(m)}
        step = C.mul(-m, T)
        for k in range(m):
            if U in table:
                R = C.add(R, C.mul(-(m*k+table[U])*l**i, P))
                break
            U = C.add(U, step)
        else:
            raise ArithmeticError("inconsistent pairing certificate")
    return R


_COORD_WORK_CAP = 1 << 22
_COORD_TABLE_CAP = 1 << 18  # baby-step table entries (memory)


def _point_key(P):
    return P._P if P._P is None else tuple(P._P) if isinstance(P._P, (tuple, list)) else P._P


class _EmbeddedGroupElement:
    """An element of E(F_q) as an abstract group: prints as its point,
    iterates as its coordinates on the group's generators."""

    def __init__(self, G, point, coords):
        self._G, self._pt = G, point
        self._c = tuple(_sa().Integer(int(c) % int(d)) for c, d in zip(coords, G._inv))

    def __repr__(self):
        return repr(self._pt)

    __str__ = __repr__

    def parent(self):
        return self._G

    def element(self):
        return self._pt

    def __iter__(self):
        return iter(self._c)

    def __len__(self):
        return len(self._c)

    def __getitem__(self, i):
        return self._c[i]

    def vector(self):
        return _sa().vector(_sa().ZZ, list(self._c))

    def order(self):
        o = 1
        for c, d in zip(self._c, self._G._inv):
            k = int(d) // _m.gcd(int(c), int(d))
            o = o * k // _m.gcd(o, k)
        return _sa().Integer(o)

    def _new(self, pt, coords):
        return _EmbeddedGroupElement(self._G, pt, coords)

    def __add__(self, other):
        if not isinstance(other, _EmbeddedGroupElement) or other._G != self._G:
            return NotImplemented
        return self._new(self._pt + other._pt, [a + b for a, b in zip(self._c, other._c)])

    def __radd__(self, other):
        # 0 + g, so that sum() of elements works as in Sage.
        if isinstance(other, int) and other == 0:
            return self
        return NotImplemented

    def __sub__(self, other):
        if not isinstance(other, _EmbeddedGroupElement) or other._G != self._G:
            return NotImplemented
        return self._new(self._pt - other._pt, [a - b for a, b in zip(self._c, other._c)])

    def __neg__(self):
        return self._new(-self._pt, [-a for a in self._c])

    def __mul__(self, n):
        try:
            k = int(_sa().ZZ(n))
        except (TypeError, ValueError):
            return NotImplemented
        return self._new(k * self._pt, [k * a for a in self._c])

    __rmul__ = __mul__

    def __eq__(self, other):
        if isinstance(other, int) and other == 0:
            return not any(self._c)
        if isinstance(other, EllipticCurvePoint_finite_field):
            return self._pt == other
        return isinstance(other, _EmbeddedGroupElement) and other._G == self._G and self._c == other._c

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(self._c)

    def is_zero(self):
        return not any(self._c)

    def __bool__(self):
        return any(self._c)


class _EmbeddedGroup:
    """Invariant factors of E(F_p) = Z/d1 x Z/d2 with d1 | d2 and d1 | p - 1.

    A point P1 of order e and, for each prime l dividing d1 = #E/e (l^a
    exactly, l^b exactly dividing e), a point R in E[l^oo] whose Weil
    pairing e_{l^b}(P1_l, R) with the l-part P1_l of P1 has order l^a,
    prove the structure Z/d1 x Z/e: the pairing's order bounds the smaller
    l-invariant from below, and the orders multiply to #E.  So the answer
    is never a guess.  Points come in order of x; when they run out (a small
    field), the walk has met every point up to sign and its exponent is
    exact.  Past _GROUP_POINT_CAP points with no certificate, the call
    refuses rather than run on.
    """
    def __init__(self, E, need_points=False):
        self._E = E
        C = E._C
        n = int(E.order())
        p = int(C.p)
        if not need_points and _m.gcd(n, p - 1) == 1:
            self._set(1, n)  # d1 divides gcd(n, p - 1): cyclic
            return
        P1, e1 = None, 1
        done = {}
        seen = 0
        for P in C.points_from():
            seen += 1
            if seen > _GROUP_POINT_CAP:
                raise NotImplementedError("abelian_group: no certificate of the group structure after %d points" % _GROUP_POINT_CAP)
            if C.mul(e1, P) is not None:
                o = _order_from_multiple(C, P, n)
                P1, e1 = _point_of_lcm_order(C, P1, e1, P, o) if P1 is not None else (P, o)
                done = {}
            if e1 == n:
                self._set(1, n, P1)
                return
            d1 = n // e1
            if n % e1 or e1 % d1 or (p - 1) % d1 or isinstance(C, _ExtensionLaw):
                continue
            for l in _prime_factors(d1):
                if l in done:
                    continue
                a, b = _vq(d1, l), _vq(e1, l)
                R = C.mul(n // l ** (a + b), P)
                if R is None or C.mul(l ** b, R) is not None:
                    continue
                Pl = C.mul(e1 // l ** b, P1)
                z = _weil_value(C, l ** b, Pl, R)
                if pow(z, l ** (a - 1), p) != 1:
                    done[l] = (Pl, R, a, b)
            if all(l in done for l in _prime_factors(d1)):
                self._set(d1, e1, P1, done)
                return
        # Every point (up to sign) met: e1 is the exponent.
        self._set(n // e1, e1, P1)

    def _set(self, d1, d2, P=None, witnesses=None):
        self._inv = tuple(_sa().Integer(v) for v in (d1, d2) if v > 1)
        self._generator = P
        self._witnesses = witnesses

    def __eq__(self, other):
        return isinstance(other, _EmbeddedGroup) and self._E == other._E

    def __hash__(self):
        return hash(self._E)

    def _gen_points(self):
        """The generating points, in the order of invariants()."""
        if not self._inv:
            return ()
        if self._generator is None:  # cyclicity was immediate from the order
            return _EmbeddedGroup(self._E, True)._gen_points()
        C = self._E._C
        P = self._generator
        gens = [EllipticCurvePoint_finite_field(self._E, P)]
        if len(self._inv) == 2:
            d, e = map(int, self._inv)
            Q = None
            for l in _prime_factors(d):
                if self._witnesses:
                    R = _complement(C, l, *self._witnesses[l])
                else:
                    # Exhaustive small-field case. Order l^a and distinct
                    # order-l subgroups certify independence.
                    la = l**_vq(d, l)
                    T = C.mul(e//l, P)
                    line = {C.mul(i, T) for i in range(l)}
                    for R in C.points_from():
                        if C.mul(la, R) is None and C.mul(la//l, R) not in line:
                            break
                    else:
                        raise ArithmeticError("missing independent torsion point")
                Q = C.add(Q, R)
            gens.insert(0, EllipticCurvePoint_finite_field(self._E, Q))
        return tuple(gens)

    def gens(self):
        """Generators of the group, as its elements: one per invariant
        factor, largest order first. Each prints as its point;
        list(g) gives its coordinates. (The points are generators of the
        right orders; they need not be the ones Sage picks, so coordinates
        can differ from Sage's.)

        EXAMPLES::

            sage: G = EllipticCurve(GF(5), [1, 1]).abelian_group(); P = G.gens()[0]
            sage: P.order(), P.parent() == G, list(9*P), matrix([P, -P]).rank()
            (9, True, [0], 1)
        """
        n = len(self._inv)
        els = [_EmbeddedGroupElement(self, g, tuple(1 if j == i else 0 for j in range(n)))
               for i, g in enumerate(self._gen_points())]
        if n == 2 and self._inv[0] == self._inv[1]:
            # Equal orders: as in Sage, list(gens()[i]) is the i-th unit
            # vector, so G(list(g)) == g for every element g.
            return tuple(els)
        return tuple(reversed(els))  # (largest order first, as Sage lists them)

    def _zero_point(self):
        return EllipticCurvePoint_finite_field(self._E, None)

    def zero(self):
        return _EmbeddedGroupElement(self, self._zero_point(), (0,) * len(self._inv))

    def __call__(self, x):
        """The group element of a point of the curve, of 0, or of a list of
        integers: the combination of gens() with those coefficients, as Sage.

        EXAMPLES::

            sage: G = EllipticCurve(GF(5), [1, 0]).abelian_group()
            sage: G([0, 0]).is_zero(), G([1, 1]).order(), G(G.gens()[0].element()) == G.gens()[0]
            (True, 2, True)
        """
        if isinstance(x, _EmbeddedGroupElement) and x._G == self:
            return x
        if isinstance(x, int) and x == 0:
            return self.zero()
        if isinstance(x, (list, tuple)):
            gens = self.gens()
            if len(x) != len(gens):
                raise ValueError("need %d coordinates on the generators" % len(gens))
            out = self.zero()
            for c, g in zip(x, gens):
                out = out + int(_sa().ZZ(c)) * g
            return out
        if not isinstance(x, EllipticCurvePoint_finite_field):
            raise TypeError("expected a point of the curve, 0, or coordinates on the generators")
        return _EmbeddedGroupElement(self, x, self._coordinates(x))

    def __iter__(self):
        """Every element once, as combinations of gens() (lazily)."""
        gens = self.gens()
        orders = [int(g.order()) for g in gens]
        def walk(i, acc):
            if i == len(gens):
                yield acc
                return
            for _ in range(orders[i]):
                yield from walk(i + 1, acc)
                acc = acc + gens[i]
        return walk(0, self.zero())

    def _coordinates(self, pt):
        """(c_1, ..., c_k) with pt = sum c_i g_i, by baby-step giant-step on
        the largest generator for each multiple of the others."""
        gens = self._gen_points()
        if not gens:
            return ()
        d = [int(v) for v in self._inv]
        big = gens[-1]
        m = _m.isqrt(d[-1]) + 1
        if m > _COORD_TABLE_CAP or m * (d[0] if len(d) == 2 else 1) > _COORD_WORK_CAP:
            raise NotImplementedError("abelian_group coordinates: the group is too large for this search (table cap %d, work cap %d)" % (_COORD_TABLE_CAP, _COORD_WORK_CAP))
        baby = {}
        T = self._zero_point()
        for j in range(m):
            baby.setdefault(_point_key(T), j)
            T = T + big
        giant = -(m * big)
        for c1 in range(d[0] if len(d) == 2 else 1):
            S = pt - c1 * gens[0] if len(d) == 2 else pt
            for i in range(m + 1):
                j = baby.get(_point_key(S))
                if j is not None:
                    c2 = (i * m + j) % d[-1]
                    return (c1, c2) if len(d) == 2 else (c2,)
                S = S + giant
        raise ValueError("the point is not in the group")

    def __repr__(self):
        g = " + ".join("Z/%s" % d for d in reversed(self._inv))
        name = "Additive abelian group isomorphic to " + g if g else "Trivial group"
        return "%s embedded in Abelian group of points on %s" % (name, self._E)

    def invariants(self):
        return self._inv

    def order(self):
        return self._E.order()

    cardinality = order


class _VeluIsogeny:
    """Vélu, Isogénies entre courbes elliptiques.

    Accumulate one term per pair {Q,-Q}, including a singleton when
    the kernel has even order. These formulas also work in characteristic 2.
    """
    def __init__(self, E, P):
        if not isinstance(P, EllipticCurvePoint_finite_field) or P.curve() != E:
            raise ValueError("expected a kernel point on the domain curve")
        self._domain = E
        self._generator = P
        self._degree = P.order()
        C = E._C
        a1, a2, a3, a4, a6 = C.a
        v = w = 0
        Q = P._P
        for _ in range(int(self._degree) // 2):
            x, y = Q
            gx = 3*x*x + 2*a2*x + a4 - a1*y
            gy = -(2*y + a1*x + a3)
            t = gx if gy % C.p == 0 else 2*gx - a1*gy
            v += t
            w += gy*gy + x*t
            Q = C.add(Q, P._P)
        self._target = EllipticCurve_finite_field(E.base_ring(),
            (a1, a2, a3, a4 - 5*v, a6 - (a1*a1 + 4*a2)*v - 7*w))

    def __call__(self, P):
        """Vélu's normalized map: sum coordinate differences over the kernel."""
        if not isinstance(P, EllipticCurvePoint_finite_field) or P.curve() != self._domain:
            raise TypeError("expected a point of the isogeny domain")
        if not P:
            return self._target(0)
        C = self._domain._C
        x, y = P._P
        Q = self._generator._P
        for _ in range(int(self._degree)-1):
            T = C.add(P._P, Q)
            if T is None:
                return self._target(0)
            x += T[0]-Q[0]
            y += T[1]-Q[1]
            Q = C.add(Q, self._generator._P)
        return self._target(x, y)

    def domain(self):
        return self._domain

    def codomain(self):
        return self._target

    def degree(self):
        return self._degree


class EllipticCurve_finite_field(FiniteCurveMethods):
    """An elliptic curve over a prime field GF(p) or Zmod(p).

    EXAMPLES::

        sage: E = EllipticCurve([Mod(7, 11), Mod(2, 11)]); E
        Elliptic Curve defined by y^2 = x^3 + 7*x + 2 over Ring of integers modulo 11
        sage: E.points()
        [(0 : 1 : 0), (7 : 3 : 1), (7 : 8 : 1), (8 : 3 : 1), (8 : 8 : 1), (10 : 4 : 1), (10 : 7 : 1)]
        sage: E.order(), E.discriminant(), E.j_invariant()
        (7, 3, 5)
        sage: EllipticCurve(GF(1009), [1, 2, 3, 4, 5])
        Elliptic Curve defined by y^2 + x*y + 3*y = x^3 + 2*x^2 + 4*x + 5 over Finite Field of size 1009
    """

    def __init__(self, R, ainvs):
        self._R = R
        self._p = R._n
        self._a = tuple(R(c) for c in ainvs)
        self._C = _Curve([_v(c) for c in self._a], self._p)
        self._order = None
        if self._C.discriminant() == 0:
            raise ArithmeticError("%s defines a singular curve" % self._equation())

    def _equation(self):
        from _sage_poly import _poly_repr
        a1, a2, a3, a4, a6 = self._C.a

        def term(c, mono):
            if c == 0:
                return ""
            return " + " + ("" if c == 1 else "%d*" % c) + mono

        lhs = "y^2" + term(a1, "x*y") + term(a3, "y")
        return "%s = %s" % (lhs, _poly_repr([a6, a4, a2, 1], "x"))

    def __repr__(self):
        return "Elliptic Curve defined by %s over %s" % (self._equation(), self._R)

    def __eq__(self, other):
        return (isinstance(other, EllipticCurve_finite_field) and _same_ring(self._R, other._R)
                and self._C.a == other._C.a)

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(("ecff", self._p, bool(self._R._is_gf), self._C.a))

    def __reduce__(self):
        return (EllipticCurve_finite_field, (self._R, [_v(c) for c in self._a]))

    # ---- invariants
    def a_invariants(self):
        return self._a

    ainvs = a_invariants

    def a1(self):
        return self._a[0]

    def a2(self):
        return self._a[1]

    def a3(self):
        return self._a[2]

    def a4(self):
        return self._a[3]

    def a6(self):
        return self._a[4]

    def b_invariants(self):
        return tuple(self._R(b) for b in self._C.b_invariants())

    def c_invariants(self):
        return tuple(self._R(c) for c in self._C.c4c6())

    def discriminant(self):
        return self._R(self._C.discriminant())

    def j_invariant(self):
        c4 = self._C.c4c6()[0]
        p = self._p
        return self._R(c4 ** 3 * pow(self._C.discriminant(), -1, p) % p)

    def base_ring(self):
        return self._R

    base_field = base_ring

    def change_ring(self, R):
        if isinstance(R, _ff().FiniteField_ext):
            # Convert the residues themselves. Lifting to integers here
            # would silently allow an incompatible characteristic.
            return _ExtensionCurve(R, self._a)
        if _is_modp_ring(R) and (R._n == self._p or R._is_gf):
            return EllipticCurve_finite_field(R, self._a)
        raise NotImplementedError("change_ring of an elliptic curve over %s to %s is not available in Sagebrush yet"
                                  % (self._R, R))

    base_extend = change_ring

    # ---- points
    def zero(self):
        return EllipticCurvePoint_finite_field(self, None)

    point_at_infinity = zero

    def __call__(self, *args):
        """A point from its coordinates, from 0 or from a point of another curve
        (_sage_ecpoint); for a ring, the group of points over it.

        EXAMPLES::

            sage: E = EllipticCurve(GF(7), [1, 3]); E(4, 1), E([4, 1]), E(1, 2, 2), E(0), E(1/2, -1)
            ((4 : 1 : 1), (4 : 1 : 1), (4 : 1 : 1), (0 : 1 : 0), (4 : 6 : 1))
            sage: E(EllipticCurve([1, 3])(11/49, 617/343))
            (0 : 1 : 0)
        """
        if len(args) == 1:
            t = args[0]
            if isinstance(t, EllipticCurvePoint_finite_field) and t._E == self:
                return t
            if not isinstance(t, (tuple, list)) and _is_ring(t):
                return points_over(t, self._R, lambda K: _natural_map(self._R, K), lambda: point_set(self), self)
            args = (_one_argument(t),)
        found = affine_point(args, self._R, self._holds, _point_data, self)
        if found is None:
            return self.zero()
        return EllipticCurvePoint_finite_field(self, self._stored(*found))

    def _stored(self, x, y):
        """Two field elements as the points keep them: residues over GF(p)."""
        return (x, y) if isinstance(self._C, _ExtensionLaw) else (_v(x), _v(y))

    def _holds(self, x, y):
        """Whether two field elements satisfy the equation."""
        return self._C.on_curve(*self._stored(x, y))

    def point(self, P, check=True):
        """The point P (coordinates as a list or tuple, or 0), as Sage:
        the second argument is the check flag, never a coordinate.
        Points are always checked here.

        EXAMPLES::

            sage: E = EllipticCurve(GF(49, 'u'), [1, 1])
            sage: E.point(0, True), E.point([0, 1], True)
            ((0 : 1 : 0), (0 : 1 : 1))

        A vector is no list of coordinates; one of zeros counts as 0::

            sage: E.point(vector([0, 0]))
            (0 : 1 : 0)
        """
        return self(P)

    def __contains__(self, t):
        if isinstance(t, EllipticCurvePoint_finite_field):
            return t._E == self
        if _is_other_point(t) or not isinstance(t, (tuple, list)) and _is_ring(t):
            return False
        try:
            self(t)
            return True
        except (TypeError, ValueError, ZeroDivisionError):
            return False

    def is_on_curve(self, x, y):
        """Whether (x, y) is a point; the coordinates must be in the field
        (or integers, or residues that map to it): a rational number is not.

        EXAMPLES::

            sage: E = EllipticCurve(GF(7), [-1, 0]); E.is_on_curve(1, 0), E.is_on_curve(8, GF(7)(1))
            (True, False)
            sage: E.is_on_curve(QQ(1), 0)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Finite Field of size 7' and 'Rational Field'
        """
        R = self._R
        for c in (x, y):
            if not _coerces(R, c):
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (R, _sa().parent(c)))
        if isinstance(self._C, _ExtensionLaw):
            return self._C.on_curve(R(x), R(y))
        return self._C.on_curve(_v(R(x)), _v(R(y)))

    def is_x_coord(self, x):
        return bool(self._C.ys(_v(self._R(x))))

    def lift_x(self, x, all=False, extend=False):
        """A point with x-coordinate x (the one with the smaller y), or all of them.

        EXAMPLES::

            sage: E = EllipticCurve([Mod(7, 11), Mod(2, 11)]); E.lift_x(Mod(8, 11)), E.lift_x(8, all=True)
            ((8 : 3 : 1), [(8 : 3 : 1), (8 : 8 : 1)])
            sage: E.lift_x(Mod(1, 11))
            Traceback (most recent call last):
            ...
            ValueError: No point with x-coordinate 1 on Elliptic Curve defined by y^2 = x^3 + 7*x + 2 over Ring of integers modulo 11

        For x in a larger field, the points over that field::

            sage: E = EllipticCurve(GF(3), [1, 1]); K = GF(9, 'a'); E.lift_x(2, all=True), E.lift_x(K(2), all=True)
            ([], [(2 : a + 1 : 1), (2 : 2*a + 2 : 1)])
        """
        if not _coerces(self._R, x):
            raise TypeError("Unable to construct a point with x in %s over %s" % (_sa().parent(x), self._R))
        if isinstance(x, _ff().FiniteFieldElement) and isinstance(x.parent(), _ff().FiniteField_ext):
            K = x.parent()
            E = getattr(self, "_lifted", None)
            if E is None or E._R != K:
                E = self._lifted = self.change_ring(K)
            if x.is_in_prime_field():
                # (the points with y in GF(p), if there are any, are all of them, and quickly found)
                pts = [EllipticCurvePoint_finite_field(E, (x, K(y))) for y in self._C.ys(_v(self._R(x)))]
                if pts:
                    return pts if all else pts[0]
            try:
                return E.lift_x(x, all, extend)
            except ValueError:
                raise ValueError("No point with x-coordinate %s on %s" % (x, self)) from None
        xv = _v(self._R(x))
        pts = [EllipticCurvePoint_finite_field(self, (xv, y)) for y in self._C.ys(xv)]
        if extend and not pts:
            raise NotImplementedError("lift_x(extend=True) with y outside %s is not available in Sagebrush yet" % (self._R,))
        if all:
            return pts
        if not pts:
            raise ValueError("No point with x-coordinate %s on %s" % (self._R(x), self))
        return pts[0]

    def points(self):
        """All the points: the point at infinity, then by x and y.

        EXAMPLES::

            sage: EllipticCurve(GF(13), [0, 1]).points()
            [(0 : 1 : 0), (0 : 1 : 1), (0 : 12 : 1), (2 : 3 : 1), (2 : 10 : 1), (4 : 0 : 1), (5 : 3 : 1), (5 : 10 : 1), (6 : 3 : 1), (6 : 10 : 1), (10 : 0 : 1), (12 : 0 : 1)]
        """
        out = [self.zero()]
        for x in range(self._p):
            for y in self._C.ys(x):
                out.append(EllipticCurvePoint_finite_field(self, (x, y)))
        return Sequence_generic(out)

    rational_points = points

    def random_point(self):
        """A random point, each with the same probability (the point at
        infinity included): the 2p + 1 draws are the identity and, for each
        x, a first and a second y; a draw without a point is repeated.

        EXAMPLES::

            sage: E = EllipticCurve(GF(11), [7, 2]); E.random_point() in E
            True
        """
        p = self._p
        while True:
            k = _random.randrange(2 * p + 1)
            if k == 2 * p:
                return self.zero()
            x, i = divmod(k, 2)
            ys = self._C.ys(x)
            if i < len(ys):
                return EllipticCurvePoint_finite_field(self, (x, ys[i]))

    random_element = random_point

    def dimension(self):
        return _sa().Integer(1)

    def order(self, algorithm=None, extension_degree=1):
        """The number of points, over the field or its extension of degree
        ``extension_degree``.  ``algorithm`` is one of Sage's names; every
        one gives the same number, and Sagebrush picks its own method.

        EXAMPLES::

            sage: E = EllipticCurve(GF(5), [1, 1]); E.order(), E.cardinality(extension_degree=2), E.cardinality(algorithm='pari')
            (9, 27, 9)
            sage: EllipticCurve(GF(42997061), [32122457, 12623843]).order()
            42994062
            sage: p = 2^256 - 2^32 - 977; EllipticCurve([Mod(0, p), Mod(7, p)]).order()
            115792089237316195423570985008687907852837564279074904382605163141518161494337
        """
        _check_count_algorithm(algorithm)
        if _sa()._real_kind(extension_degree) is not None and extension_degree > 1:
            raise NotImplementedError("non-integral exponents not supported")
        if self._order is None:
            self._order = _count(self._C)
        return _extension_count(self._p, self._order, extension_degree)

    cardinality = order

    def trace_of_frobenius(self):
        return _sa().Integer(self._p + 1 - int(self.order()))

    def abelian_group(self):
        return _EmbeddedGroup(self)

    def gens(self):
        """Generators in decreasing order of the invariant factors.

        The certified group supplies a deterministic basis. Its points
        can differ from Sage's, even up to sign.

        EXAMPLES::

            sage: EllipticCurve(GF(5), [2, 1]).gens()  # sagebrush only
            ((0 : 4 : 1),)
        """
        return tuple(g.element() for g in self.abelian_group().gens())

    def is_supersingular(self):
        return self.trace_of_frobenius() % self._p == 0

    def is_ordinary(self):
        return not self.is_supersingular()

    def isogeny(self, kernel):
        return _VeluIsogeny(self, kernel)

    def frobenius_polynomial(self):
        """The characteristic polynomial x^2 - t x + p of Frobenius, t its
        trace (B26-F6).

        EXAMPLES::

            sage: EllipticCurve(GF(5), [1, 1]).frobenius_polynomial()
            x^2 + 3*x + 5
        """
        sa = _sa()
        x = sa.PolynomialRing(sa.ZZ, "x").gen()
        return x ** 2 - int(self.trace_of_frobenius()) * x + self._p

    def count_points(self, n=1):
        """The number of points over GF(p^k) for k = 1, ..., n (the number
        itself for n = 1), from the trace: p^k + 1 - s_k, s_0 = 2, s_1 = t,
        s_k = t s_(k-1) - p s_(k-2).  No curve over an extension is built.

        EXAMPLES::

            sage: E = EllipticCurve(GF(5), [1, 1]); E.count_points(), E.count_points(3)
            (9, [9, 27, 108])
        """
        # (an exact integer, as in Sage: True, QQ(2), 2.0 and '2' are 1, 2,
        # 2, 2, and text is read as ZZ reads it, '0x2' too; an infinite or
        # NaN float is int()'s error, and an RR one refused, as in Sage)
        import _sage_lang
        if isinstance(n, float) and not isinstance(n, _sage_lang.RealNumber) and (n != n or n in (float("inf"), float("-inf"))):
            # (a float's, a float subclass's or RDF's; RR's reals, by their
            # class, are float subclasses too, and refused below)
            int(n)
        if isinstance(n, (str, bytes)):
            v = _zz_text(n)
        else:
            try:
                v = _exact_integer(n)
            except (OverflowError, ValueError):
                v = None
        if v is None:
            raise TypeError("n must be a positive integer")
        if v < 1:
            raise ValueError("n must be a positive integer")
        n = v
        sa = _sa()
        if n == 1:
            return self.order()
        p, t = self._p, int(self.trace_of_frobenius())
        # (the n counts have about k bits(p) bits each, n^2/2 bits(p) in all:
        # admitted before the loop against a quarter of the memory figure)
        need = (n * (n + 1) // 2 * p.bit_length() + 7) // 8 + 40 * n
        import _capacity
        limit = _capacity.heap_figure() // 4
        if need > limit:
            import _memguard
            raise _memguard.memory_guard("The point counts over GF(%d^k) for k up to %d" % (p, n), need, limit, "one list")
        out, s0, s1, pk = [], 2, t, 1
        for k in range(1, n + 1):
            pk *= p
            out.append(sa.Integer(pk + 1 - s1))
            s0, s1 = s1, t * s1 - p * s0
        return out

    def __iter__(self):
        return iter(self.points())


from _sage_modular import EllipticCurve_rational_field


def _check_count_algorithm(algorithm):
    if not (algorithm is None or isinstance(algorithm, str) and algorithm in ("pari", "bsgs", "exhaustive", "subfield", "all")):
        raise ValueError("algorithm %r is not known" % (algorithm,))


def _extension_count(q, N, k):
    """#E(GF(q^k)) from N = #E(GF(q)): q^k + 1 - s_k, where s_k = a^k + b^k
    for the Frobenius eigenvalues a, b, by s_2j = s_j^2 - 2 q^j and
    s_(2j+1) = s_j s_(j+1) - t q^j."""
    from _sage_modular import _exact_int
    if isinstance(k, str):
        raise TypeError("extension_degree must be an integer, not %r" % (k,))
    k = _exact_int(k, "extension_degree")
    if k < 1:
        raise ValueError("extension_degree must be a positive integer")
    if k == 1:
        return _sa().Integer(N)
    import _capacity
    need, limit = 4 * (k * q.bit_length() // 8), _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("The point count over GF(%d^%d)" % (q, k), need, limit, "one number")
    t = q + 1 - N
    a, b, u = 2, t, 1  # s_j, s_(j+1), q^j
    for bit in bin(k)[2:]:
        if bit == "0":
            a, b, u = a * a - 2 * u, a * b - t * u, u * u
        else:
            a, b, u = a * b - t * u, b * b - 2 * u * q, u * u * q
    return _sa().Integer(u + 1 - a)


def _is_other_point(t):
    """Whether t is a point of an elliptic curve over any ring.  An element of a
    torsion subgroup isn't: it is in every curve it converts to, as in Sage."""
    return (type(t).__name__.startswith("EllipticCurvePoint") and hasattr(t, "curve")
            and not isinstance(t, EllipticCurvePointSet))


def _is_point(t):
    """Whether t is such a point or an element of a torsion subgroup."""
    return _is_other_point(t) or type(t).__name__ == "_TorsionElement"


def projective_coordinates(t):
    """The three coordinates of the point t: those of the point for an element
    of a torsion subgroup too (its own list is of its coefficients), and
    rationals for integers, which divide exactly (ints give a float)."""
    if type(t).__name__ == "_TorsionElement":
        t = t.element()
    QQ = _sa().QQ
    return tuple(QQ(c) if isinstance(c, int) else c for c in t)


def _point_data(t):
    """(False, the projective coordinates) of a point of an elliptic curve over
    any field, or None.  (E(P) for a point of E itself never comes here.)"""
    return (False, projective_coordinates(t)) if _is_point(t) else None


def _one_argument(t):
    """The single argument of E(...) for affine_point.  Vectors and polynomials
    have a length: a zero of any of these stands for infinity like any other
    zero, and another vector is refused (many of ours are lists)."""
    if hasattr(t, "__len__") and hasattr(t, "is_zero"):
        if t.is_zero():
            return 0
        if isinstance(t, (list, tuple)):
            raise TypeError("v (=(%r,)) must have 3 components" % (t,))
    return t


def _is_ring(t):
    """Whether t is a commutative ring (every one of ours but these two says
    whether it is a field)."""
    return hasattr(t, "is_field") or type(t).__name__ in ("Order", "QuotientRing_")


def _natural_map(field, K):
    """Whether the field has a natural map into the ring K, decided at the ring
    of constants under K's polynomials, series, fractions and quotients.
    1 has additive order p in the field, so K must have characteristic p; then
    the integers modulo p map into K in one way.  A larger field needs a map we
    know, and Sage 10.10 has none from GF(p) into Integers(p)."""
    ff = _ff()
    while not isinstance(K, (ff.IntegerModRing_, ff.FiniteField_ext)):
        base = getattr(K, "base_ring", None)
        below = base() if base is not None else K
        if below is K:
            return False
        K = below
    if int(K.characteristic()) != int(field.characteristic()):
        return False
    if isinstance(field, ff.IntegerModRing_):
        return K._is_gf or not field._is_gf if isinstance(K, ff.IntegerModRing_) else True
    return isinstance(K, ff.FiniteField_ext) and bool(K.has_coerce_map_from(field))


def _coerces(R, x):
    """Whether x is in the finite field R or maps to it canonically: an
    integer, a residue modulo a multiple of the characteristic, or an
    element of a field of that characteristic.  A rational number or a
    float only converts."""
    ff = _ff()
    if isinstance(x, int):
        return True
    if not isinstance(R, (ff.IntegerModRing_, ff.FiniteField_ext)):
        return False
    p = R._n if _is_modp_ring(R) else int(R.characteristic())
    if isinstance(x, ff.IntegerMod):
        return x._parent._n % p == 0
    if isinstance(x, ff.FiniteFieldElement):
        return int(x.parent().characteristic()) == p
    # (a NumPy integer is an integer)
    return type(x).__module__ == "numpy" and hasattr(type(x), "__index__")


class _FieldCurve:
    """Weierstrass equations and invariants over an exact extension field."""
    def __init__(self, R, a):
        self._R = R
        self._a = tuple(map(R, a))
        if self.discriminant() == 0:
            raise ArithmeticError("%s defines a singular curve" % self._equation())

    def __eq__(self, other):
        return isinstance(other, _FieldCurve) and self._R == other._R and self._a == other._a

    def __hash__(self):
        return hash((self._R, self._a))

    def __repr__(self):
        return "Elliptic Curve defined by %s over %s" % (self._equation(), self._R)

    def dimension(self):
        return _sa().Integer(1)

    def _equation(self):
        def term(c, mon):
            if c == 0:
                return ""
            v = repr(c)
            if "+" in v or "-" in v[1:]:
                v = "(" + v.replace(" ", "") + ")"
            if mon:
                v = ("" if v == "1" else "-" if v == "-1" else v + "*") + mon
            return " - " + v[1:] if v.startswith("-") else " + " + v
        a1, a2, a3, a4, a6 = self._a
        lhs = "y^2" + term(a1, "x*y") + term(a3, "y")
        rhs = "x^3" + term(a2, "x^2") + term(a4, "x") + term(a6, "")
        return "%s = %s" % (lhs, rhs)

    def base_ring(self):
        return self._R

    base_field = base_ring

    def a_invariants(self):
        return self._a

    ainvs = a_invariants

    def b_invariants(self):
        import _sage_ec as ec
        return ec._b(self._a)

    def c_invariants(self):
        import _sage_ec as ec
        return ec._c(self._a)

    def discriminant(self):
        import _sage_ec as ec
        return ec._disc(self._a)

    def j_invariant(self):
        return self.c4() ** 3 / self.discriminant()

    a1 = EllipticCurve_rational_field.a1
    a2 = EllipticCurve_rational_field.a2
    a3 = EllipticCurve_rational_field.a3
    a4 = EllipticCurve_rational_field.a4
    a6 = EllipticCurve_rational_field.a6
    b2 = EllipticCurve_rational_field.b2
    b4 = EllipticCurve_rational_field.b4
    b6 = EllipticCurve_rational_field.b6
    b8 = EllipticCurve_rational_field.b8
    c4 = EllipticCurve_rational_field.c4
    c6 = EllipticCurve_rational_field.c6


class _ExtensionLaw:
    """Affine group law and representatives modulo negation over GF(q)."""
    mul = _Curve.mul

    def __init__(self, E):
        self.F, self.a = E._R, E._a
        self.p = int(self.F.order())

    def on_curve(self, x, y):
        a1, a2, a3, a4, a6 = self.a
        return y*(y+a1*x+a3) == ((x+a2)*x+a4)*x+a6

    def neg(self, P):
        if P is None:
            return None
        x, y = P
        return x, -y-self.a[0]*x-self.a[2]

    def add(self, P, Q):
        if P is None:
            return Q
        if Q is None:
            return P
        a1, a2, a3, a4, _ = self.a
        x, y = P
        u, v = Q
        if x == u:
            if Q == self.neg(P):
                return None
            slope = (3*x*x+2*a2*x+a4-a1*y)/(2*y+a1*x+a3)
        else:
            slope = (v-y)/(u-x)
        z = slope*(slope+a1)-a2-x-u
        return z, slope*(x-z)-y-a1*z-a3

    def ys(self, x):
        """The y with (x, y) on the curve, in the order of the field's elements.

        With h = a1 x + a3 and f = x^3 + a2 x^2 + a4 x + a6 they solve
        y^2 + h y = f.  In characteristic 2 and for h != 0, y = h t with
        t^2 + t = c = f/h^2.  t^2 + t has trace 0, so there is no t when
        Tr(c) = 1.  Else take u with Tr(u) = 1 and let
        t = sum_{0 < i < m} (c + c^2 + ... + c^(2^(i-1))) u^(2^i), m the degree:
        in t^2 + t the factor of u^(2^i) is c for each 0 < i < m, and
        that of u^(2^m) = u is c^2 + ... + c^(2^(m-1)) = c, in all c Tr(u) = c."""
        F = self.F
        a1, a2, a3, a4, a6 = self.a
        h = a1*x+a3
        f = ((x+a2)*x+a4)*x+a6
        if F.characteristic() != 2:
            d = h*h+4*f
            r = None
            if d.is_in_prime_field():
                # (a root in GF(p), where there is one, takes a fraction of the time)
                c = _sa().GF(F.characteristic())(_ff()._prime_field_constant(d))
                if c.is_square():
                    r = F(c.sqrt())
            if r is None:
                if not d.is_square():
                    return []
                r = d.sqrt()
            return sorted({(r-h)/2, (-r-h)/2})
        if not h:
            return [f.sqrt()]
        c = f/(h*h)
        if c.trace():
            return []
        g = F.gen()
        u = F(1)
        while not u.trace():
            u = u*g
        t = part = F(0)
        for _ in range(int(F.degree())-1):
            part, u = part*part+c, u*u
            t = t+part*u
        return sorted({h*t, h*t+h})

    def points_from(self):
        a1, a2, a3, a4, a6 = self.a
        binary = self.F.characteristic() == 2
        if binary:
            roots = {t*t+t: t for t in self.F}
        for x in self.F:
            h = a1*x+a3
            f = ((x+a2)*x+a4)*x+a6
            if binary:
                if not h:
                    yield x, f.sqrt()
                else:
                    t = roots.get(f/(h*h))
                    if t is not None:
                        yield x, h*t
            else:
                d = h*h+4*f
                if d.is_square():
                    yield x, (d.sqrt()-h)/2


class _ExtensionCurve(FiniteCurveMethods, _FieldCurve):
    """Count affine fibres over a small extension and add the origin."""
    def __init__(self, R, a):
        super().__init__(R, a)
        self._p = int(R.order())
        self._C = _ExtensionLaw(self)

    __call__ = EllipticCurve_finite_field.__call__
    _stored = EllipticCurve_finite_field._stored
    _holds = EllipticCurve_finite_field._holds
    __contains__ = EllipticCurve_finite_field.__contains__
    point = EllipticCurve_finite_field.point
    zero = point_at_infinity = EllipticCurve_finite_field.zero
    is_on_curve = EllipticCurve_finite_field.is_on_curve

    def lift_x(self, x, all=False, extend=False):
        """A point with x-coordinate x (the one with the smaller y), or all of them.

        EXAMPLES::

            sage: K = GF(9, 'a'); a = K.gen(); E = EllipticCurve(K, [1, 1]); E.lift_x(a), E.lift_x(2, all=True)
            ((a : a + 1 : 1), [(2 : a + 1 : 1), (2 : 2*a + 2 : 1)])
            sage: E = EllipticCurve(GF(4, 'b'), [0, 0, 1, 0, 0]); E.lift_x(1, all=True), E.lift_x(1).curve() == E
            ([(1 : b : 1), (1 : b + 1 : 1)], True)
            sage: E = EllipticCurve(GF(8, 'b'), [1, 0, 0, 0, 1]); E.lift_x(1, all=True), E.lift_x(GF(8, 'b').gen(), all=True)
            ([(1 : 0 : 1), (1 : 1 : 1)], [])
        """
        R = self._R
        if not _coerces(R, x):
            raise TypeError("Unable to construct a point with x in %s over %s" % (_sa().parent(x), R))
        S = x.parent() if isinstance(x, _ff().FiniteFieldElement) else R
        if S != R and not R.has_coerce_map_from(S):
            if not S.has_coerce_map_from(R):
                raise TypeError("Unable to construct a point with x in %s over %s" % (S, R))
            raise NotImplementedError("lift_x with x in %s for a curve over %s is not available in Sagebrush yet" % (S, R))
        x = R(x)
        ys = self._C.ys(x)
        if all and ys or all and not extend:
            return [EllipticCurvePoint_finite_field(self, (x, y)) for y in ys]
        if ys:
            return EllipticCurvePoint_finite_field(self, (x, ys[0]))
        if extend:
            raise NotImplementedError("lift_x(extend=True) with y outside %s is not available in Sagebrush yet" % (R,))
        raise ValueError("No point with x-coordinate %s on %s" % (x, self))

    def is_x_coord(self, x):
        return bool(self._C.ys(self._R(x)))

    change_ring = base_extend = EllipticCurve_finite_field.change_ring
    count_points = EllipticCurve_finite_field.count_points
    __iter__ = EllipticCurve_finite_field.__iter__

    def points(self):
        """All the points: the point at infinity, then by x and y, in the order of the field's elements.

        EXAMPLES::

            sage: K = GF(9, 'a'); a = K.gen(); EllipticCurve(K, [a, 1]).points()
            [(0 : 1 : 0), (0 : 1 : 1), (0 : 2 : 1), (a : 0 : 1), (a + 1 : a : 1), (a + 1 : 2*a : 1), (a + 2 : a + 2 : 1), (a + 2 : 2*a + 1 : 1), (2*a : a + 1 : 1), (2*a : 2*a + 2 : 1)]
        """
        from _sage_ec_iso import _digits
        out = [self.zero()]
        for x in sorted(self._R, key=lambda c: _digits(self._R, c)):
            out += [EllipticCurvePoint_finite_field(self, (x, y)) for y in self._C.ys(x)]
        return Sequence_generic(out)

    rational_points = points

    def random_point(self):
        """A random point, each with the same probability.

        EXAMPLES::

            sage: E = EllipticCurve(GF(5^8, 'a'), [1, 1]); E.random_point() in E
            True
        """
        while True:
            # (0 is the point at infinity, and x with its first or second y the others: one of 2 q + 1 cases for each)
            if not _random.randrange(2 * self._p + 1):
                return self.zero()
            x, k = self._R.random_element(), _random.randrange(2)
            ys = self._C.ys(x)
            if k < len(ys):
                return EllipticCurvePoint_finite_field(self, (x, ys[k]))

    gens = EllipticCurve_finite_field.gens

    def abelian_group(self):
        if self._p > 4096:
            raise NotImplementedError("abelian_group over extension fields supports q <= 4096")
        if not hasattr(self, "_group"):
            self._group = _EmbeddedGroup(self)
        return self._group

    def order(self, algorithm=None, extension_degree=1):
        _check_count_algorithm(algorithm)
        if not hasattr(self, "_order"):
            self._order = self._count()
        return _extension_count(self._p, int(self._order), extension_degree)

    def _count(self):
        R = self._R
        if R.order() > 4096:
            raise NotImplementedError("order: extension-field point counting supports q <= 4096")
        binary = R.characteristic() == 2
        a1, a2, a3, a4, a6 = self._a
        n = 1
        for x in R:
            h = a1*x + a3
            f = ((x + a2)*x + a4)*x + a6
            if binary:
                # y^2 + h*y = f reduces to the Artin-Schreier equation.
                n += 1 if not h else 2 * int((f / (h*h)).trace() == 0)
            else:
                d = h*h + 4*f
                n += 1 if not d else 2 * int(d.is_square())
        return _sa().Integer(n)

    cardinality = order

    def trace_of_frobenius(self):
        return self._R.order() + 1 - self.order()

    def is_supersingular(self):
        return self.trace_of_frobenius() % self._R.characteristic() == 0

    def is_ordinary(self):
        return not self.is_supersingular()


def common_ring(x):
    """The ring in which the coefficients x, some of them in finite fields or
    residue rings, meet: a residue ring gives way to a field of a
    characteristic dividing its modulus, two residue rings to the one modulo
    the gcd, and a field to a larger one.

    EXAMPLES::

        sage: EllipticCurve([Mod(1, 7), GF(7)(1)]).base_ring(), EllipticCurve([Mod(1, 21), Mod(1, 7)]).base_ring()
        (Finite Field of size 7, Ring of integers modulo 7)
    """
    ff = _ff()
    R = None
    for t in x:
        if not isinstance(t, (ff.IntegerMod, ff.FiniteFieldElement)):
            continue
        S = t.parent()
        if R is None or R is S:
            R = S
            continue
        a, b = (Q._n if _is_modp_ring(Q) and not Q._is_gf else 0 for Q in (R, S))
        ok = True
        if a and b:
            g = _m.gcd(a, b)
            ok = g > 1
            R = R if g == a else S if g == b else _sa().Zmod(g) if ok else R
        elif a or b:
            K = S if a else R
            ok = (a or b) % int(K.characteristic()) == 0
            R = K if ok else R
        else:
            ok = R.characteristic() == S.characteristic()
            if ok and S.order() > R.order():
                R = S
        if not ok:
            raise TypeError("unsupported operand parent(s) for -: '%s' and '%s'" % (S, R))
    return R


def elliptic_curve(R, ainvs, explicit=True):
    """A curve over a finite field, including prime residue rings."""
    from fractions import Fraction
    from _sage_modular import _qfrac

    def coerce(c):
        # Field inference requires a common parent. Only an explicit
        # choice of field supplies the reduction map on rationals.
        if isinstance(c, (_sa().Rational, Fraction)):
            if explicit:
                q = _qfrac(c)
                return R(q.numerator) / R(q.denominator)
            if isinstance(R, _ff().FiniteField_ext):
                raise TypeError("cannot infer a common coefficient field")
        return c

    if isinstance(R, _ff().FiniteField_ext):
        ainvs = [coerce(c) for c in ainvs]
        from _sage_modular import _coefficients
        return _ExtensionCurve(R, _coefficients(ainvs))
    if type(R).__name__ == "NumberField_absolute":
        from _sage_ec_nf import EllipticCurve_number_field
        from _sage_modular import _coefficients
        return EllipticCurve_number_field(R, _coefficients(list(ainvs)))
    if type(R).__name__ == "RationalFunctionField":
        from _sage_funfield import EllipticCurve_function_field
        from _sage_modular import _coefficients
        return EllipticCurve_function_field(R, _coefficients(list(ainvs)))
    if type(R).__name__ == "_FractionField" and type(R).__module__ == "_sage_frac" and R._R.base_ring().is_field():
        # (k(t) as the fractions of k[t]: the same curves, their coefficients staying there)
        from _sage_funfield import EllipticCurve_function_field, FunctionField
        from _sage_modular import _coefficients
        K = FunctionField(R._R.base_ring(), R._R.variable_name())
        return EllipticCurve_function_field(K, _coefficients(list(ainvs)), R)
    if not _is_modp_ring(R):
        raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (R,))
    from _sage_modular import _coefficients
    a = list(_coefficients([coerce(c) for c in ainvs]))
    for c in a:
        if isinstance(c, _ff().IntegerMod):
            if c._parent._n % R._n:
                raise TypeError("unsupported operand parent(s) for -: '%s' and '%s'" % (c._parent, R))
        elif not isinstance(c, int):
            raise TypeError("unsupported operand parent(s) for -: '%s' and '%s'" % (_sa().parent(c), R))
    if not _sa().is_prime(R._n):
        from _sage_ec_ring import EllipticCurve_generic_with_category
        return EllipticCurve_generic_with_category(R, a)
    return EllipticCurve_finite_field(R, a)
