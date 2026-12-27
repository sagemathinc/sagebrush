"""Magma's Polynomial(Q) and Polynomial(R, Q), loaded on the first call.
An outer polynomial keeps its polynomial or number field coefficients in
their own ring.  Also the square roots of polynomials (IsSquare, Sqrt)."""

import _magma as _m
from _magma import (MRange, MSeq, MagmaError, Parent, PolynomialRing, _MFFPoly, _MFFPolyRing, _MFinField, _MPolyRingZQ,
                    _MPolyVariable, _NOCOERCE, _QQ, _ZZ, _admit_poly_ranges, _arg_error, _coefficient_ring, _coerce,
                    _coerce_struct, _global_name, _int, _sp)


def polynomial_seq(Q):
    """Constant term first. Only a null sequence lacks a coefficient ring."""
    R = _coefficient_ring(Q)
    if R is None:
        raise _arg_error("Polynomial", "Argument 1 must be non-null")
    return polynomial_ring(R, Q)


def polynomial_ring(R, Q):
    """Polynomial(R, Q) uses R as the coefficient ring, even for R = Z[y]."""
    if R is _ZZ or R is _QQ or isinstance(R, _MFinField):
        P = PolynomialRing(R)
    elif isinstance(R, (_m._MNumberField, _MPolyRingZQ, _MFFPolyRing)):
        P = coefficient_parent(R)
    else:
        raise MagmaError("Polynomial over this coefficient ring is not supported yet", "'Polynomial'")
    try:
        return _coerce(P, Q)
    except MagmaError as e:
        if e.where != "'!'" or "not supported yet" in str(e):
            raise
        raise _arg_error("Polynomial", "Argument 2 is not coercible to a polynomial over argument 1")


def coefficient_parent(R):
    """Share the one ring on the base with ext<R | >."""
    P = getattr(R, "_polyring", None)
    if P is None:
        P = R._polyring = _MCoeffPolyRing(R)
    return P


# Only these intrinsics know the representation of an outer polynomial.
# Refuse others before a generic scalar or polynomial fallback can run.
_COEFF_COMMON = frozenset("Type Sprint Sprintf BaseRing CoefficientRing".split())


class _MCoeffPolyRing(_MPolyVariable):
    """A univariate parent for coefficients which are themselves polynomials
    or number field elements. Keep them in their own ring, without converting
    through the integer or rational polynomial backend."""

    _intrinsics = _COEFF_COMMON | {"AssignNames"}

    def __init__(self, base):
        self.base, self.name = base, None

    def __repr__(self):
        var = "" if self.name is None else " in " + self.name
        return "Univariate Polynomial Ring%s over %s" % (var, _global_name(self.base) or repr(self.base))

    def _magma_gen(self, i):
        if i != 1:
            raise MagmaError("Value for name index (%d) should be in the range [1..1]" % i, "'.'", True)
        return self._magma_coerce(MSeq([0, 1]))

    def _accepts(self, x):
        return (_int(x) or (isinstance(x, _MCoeffPoly) and x.R is self) or
                (isinstance(x, (_m._MNFElt, _sp.Polynomial, _MFFPoly)) and Parent(x) is self.base))

    def _magma_contains(self, x):
        if self._accepts(x):
            return True
        raise MagmaError("membership of this value in this polynomial ring is not supported yet", "'in'")

    def _magma_coerce(self, x):
        if isinstance(x, _MCoeffPoly):
            if x.R is self:
                return x
            raise MagmaError("coercion of a polynomial of another ring is not supported yet", "'!'")
        ff = isinstance(self.base, _MFFPolyRing)
        paid = _admit_poly_ranges(x, self.base.F if ff else None)
        cs = []
        for c in x if isinstance(x, (MSeq, MRange)) else [x]:
            if ff:
                v = self.base._magma_coerce(c, paid)
            elif isinstance(self.base, _MPolyRingZQ) and isinstance(c, (MSeq, MRange)):
                v = _coerce(self.base, c)
            else:
                v = _coerce_struct(c, self.base)
            if v is _NOCOERCE or v is None:
                raise MagmaError("Illegal coercion", "'!'")
            cs.append(v)
        while cs and cs[-1] == 0:
            cs.pop()
        return _MCoeffPoly(self, cs)


class _MCoeffPoly:
    _intrinsics = _COEFF_COMMON | frozenset(
        "Parent Degree Coefficients Coefficient LeadingCoefficient Eltseq IsZero IsOne IsMinusOne IsUnit".split())

    def __init__(self, R, cs):
        self.R, self.cs = R, cs

    def _magma_parent(self):
        return self.R

    def _magma_degree(self):
        return len(self.cs) - 1

    def __repr__(self):
        return _sp._poly_repr([repr(c) for c in self.cs], self.R._var(), atomic=False)

    def __eq__(self, other):
        return isinstance(other, _MCoeffPoly) and self.R is other.R and self.cs == other.cs


def square_root(f, where):
    """A square root of f, a polynomial over the integers, the rationals or a finite field, or a rational function, in
    f's own ring or field; None if it has none there.  `where` is the intrinsic's name, for a refusal.

    Of the two roots: over the integers and the rationals the one with a positive leading coefficient, over a finite
    field the one whose leading coefficient is the root Magma gives of f's; a rational function over the integers or
    the rationals has the negative leading coefficient, one over GF(p) the smaller of the two.  (Rewritten from public
    sources: Magma 2.18's printed answers.)"""
    if isinstance(f, _m._MFunRatElt):
        return _root_of_quotient(f)
    if isinstance(f, _MFFPoly):
        r = _finite_root(f.R, list(f.p._c))
        return None if r is None else _MFFPoly(f.R, f.R.P(r))
    if not _m._zq_poly(f):
        raise MagmaError("a square root of this value is not supported yet", "'%s'" % where, True)
    r = _rational_root(f._c)
    if r is None:
        return None
    return f.parent()([int(c) for c in r] if f._ring._base is _sp.ZZ else r)


def _root_of_quotient(f):
    # n/d in lowest terms is a square exactly when n and the monic d are: the two are prime to each other
    F, n, d = f.F, f.v._num._c, f.v._den._c
    if not n:
        return f
    if F._char:
        R = _m._ffpoly_ring(F._ground)
        r = _finite_root(R, list(n))
        s = None if r is None else _finite_root(R, list(d))
        if s is None:
            return None
        if 2 * int(r[-1]) > F._char:
            r = [-c for c in r]
        if s[-1] != 1:
            s = [-c for c in s]
    else:
        r = _rational_root(n)
        s = None if r is None else _rational_root(d)
        if s is None:
            return None
        r = [-c for c in r]
        r, s = ([_m._Rational(c) for c in p] for p in (r, s))
    B = F._backend_ring
    return _m._MFunRatElt(F, _m._sfrac.FractionFieldElement(B(r), B(s), reduce=False))


# If f = r^2 and f(0) isn't 0, and f is a polynomial in x^g, then r is one too where the characteristic is not 2: over a
# field with a primitive g-th root of unity w, r(w x)^2 = r(x)^2, so r(w x) = r(x), the values at 0 being equal; for g the
# characteristic p, f' = 2 r r' = 0 gives r' = 0.  So the powers of x and the common divisor of the exponents are taken
# out first, and what is left is short for a polynomial with few terms far apart.

def _taken_out(cs):
    """(k, g, core): cs is x^k times core(x^g), core(0) not 0; k is odd or core of odd degree for no square."""
    k = next(i for i, c in enumerate(cs) if c)
    cs = cs[k:]
    g = 0
    for i, c in enumerate(cs):
        if c:
            g = _m._math.gcd(g, i)
            if g == 1:
                break
    return k, g or 1, cs[::g or 1]


def _put_back(r, k, g, zero):
    out = [zero] * (k // 2 + (len(r) - 1) * g + 1)
    for i, c in enumerate(r):
        out[k // 2 + i * g] = c
    return out


def _is_int_square(n):
    return n >= 0 and _m._math.isqrt(n) ** 2 == n


def _rational_root(cs):
    """The root with a positive leading coefficient of the polynomial with rational coefficients cs, as numbers."""
    if not cs:
        return []
    if cs[-1] < 0 or len(cs) % 2 == 0:
        return None
    k, g, cs = _taken_out(list(cs))
    if k % 2 or len(cs) % 2 == 0:
        return None
    # f = (u/v) F, F with integer coefficients and content 1: by Gauss's lemma the square of a polynomial of content 1
    # has content 1, so f is a square exactly when u/v and F are
    gcd = _m._math.gcd
    v = 1
    for c in cs:
        d = int(c.denominator)
        if v % d:
            v = v // gcd(v, d) * d
    F = [int(c.numerator) * (v // int(c.denominator)) for c in cs]
    u = 0
    for c in F:
        u = gcd(u, c)
    if u > 1:
        F = [c // u for c in F]
    d = gcd(u, v)
    u, v = u // d, v // d
    if not (_is_int_square(u) and _is_int_square(v)):
        return None
    r = _integer_root(F)
    if r is None:
        return None
    u, v = _m._math.isqrt(u), _m._math.isqrt(v)
    if v > 1:
        r = [_m._Rational(c * u) / v for c in r]
    elif u > 1:
        r = [c * u for c in r]
    return _put_back(r, k, g, 0)


def _integer_root(F):
    """The root of F, integer coefficients with F(0) and the leading one not 0, of even degree; or None.

    F = r^2 makes every value F(a) a square: one that isn't proves that there is no root.  The value at 2^N is made and
    read off as a number: if it is s^2, the digits of s in base 2^N, between -2^(N-1) and 2^(N-1), are the coefficients
    of r as soon as these are smaller than that; whether they are is decided by squaring the polynomial.  If not, N is
    doubled.  This ends: F = h^2 + e with a polynomial h over Q and deg e < deg h, so for large a the value F(a) lies
    strictly between the squares next to h(a)^2, in units of h's denominator, unless e = 0."""
    if len(F) == 1:
        return [_m._math.isqrt(F[0])] if _is_int_square(F[0]) else None
    if not (_is_int_square(F[0]) and _is_int_square(F[-1]) and _is_int_square(sum(F))
            and _is_int_square(sum(-c if i & 1 else c for i, c in enumerate(F)))):
        return None
    m = len(F) // 2
    top = max(abs(c) for c in F).bit_length()
    size = (top // 2 + 8) // 8 + 1  # (N = 8*size)
    P = _m._zq_ring(_sp.ZZ)
    f = P(F)
    while True:
        need = max(size, top // 8 + 2)
        _m._poly_admit(8 * len(F) * need, "A square root of a polynomial of degree %d" % (len(F) - 1))
        a = _value_at_power(F, size, top)
        if a < 0:
            return None
        s = _m._math.isqrt(a)
        if s * s != a:
            return None
        r = _digits(s, size, m + 1)
        if r is not None and r[-1] > 0:
            q = P(r)
            if q * q == f:
                return r
        size *= 2


def _value_at_power(F, size, top):
    """F(2^(8 size)), made from bytes: coefficients that fit into `size` bytes are laid side by side, longer ones in
    several rows."""
    rows = top // (8 * size) + 1
    total = 0
    mask = (1 << 8 * size) - 1
    for sign in (1, -1):
        part = [c * sign if c * sign > 0 else 0 for c in F]
        if not any(part):
            continue
        for j in range(rows):
            line = b"".join([((c >> 8 * size * j) & mask).to_bytes(size, "little") for c in part])
            total += (int.from_bytes(line, "little") << 8 * size * j) * sign
    return total


def _digits(s, size, count):
    """The digits of s >= 0 in base B = 2^(8 size), from -B/2 to B/2 - 1, lowest first; None if there are more than count."""
    if s.bit_length() > 8 * size * count:
        return None
    raw = s.to_bytes(size * count, "little")
    out, carry, B = [], 0, 1 << 8 * size
    for i in range(count):
        d = int.from_bytes(raw[i * size:(i + 1) * size], "little") + carry
        carry = 1 if 2 * d >= B else 0
        out.append(d - B if carry else d)
    return None if carry else out


def _field_root(F, c):
    """The root Magma gives of the square c of the finite field F; where no rule for its choice applies, the backend's."""
    if F.n == 1:
        return _m._ff_sqrt(c)
    try:
        return _m._ff_sqrt(c) if F.q <= _m._FF_POWERS_MAX else c.sqrt()
    except MagmaError:
        return c.sqrt()


def _finite_root(R, cs):
    """The root of the polynomial with coefficients cs over the finite field of R, as a list; or None."""
    F = R.F
    if not cs:
        return []
    if len(cs) % 2 == 0:
        return None
    zero = F.K(0)
    if F.p == 2:
        # (the squares are the polynomials in x^2: squaring is additive, and each element has one root)
        if any(cs[1::2]):
            return None
        return [c.sqrt() if c else c for c in cs[::2]]
    if not cs[-1].is_square():
        return None
    k, g, cs = _taken_out(cs)
    if k % 2 or len(cs) % 2 == 0 or not cs[0].is_square():
        return None
    r = _core_root(R, cs)
    return None if r is None else _put_back(r, k, g, zero)


def _core_root(R, cs):
    """The root for p odd and cs of even degree 2m, with a leading coefficient c that is a square."""
    F = R.F
    lead = _field_root(F, cs[-1])
    m = len(cs) // 2
    if not m:
        return [lead]
    terms = [(i, c) for i, c in enumerate(cs) if c]
    if not _values_are_squares(F, terms):
        return None
    # The root of f/c is monic; reversed, it is the power series y = 1 + .. with y^2 = h, h the reversed f/c, up to x^m
    inv = 1 / cs[-1]
    h = [c * inv if c else c for c in reversed(cs)]
    fast = _m._ffp_engine(R.P(cs), _ENGINE_MAX, 1)
    # (with the engine's products, few steps of the recurrence are tried: for a sparse root they are all)
    y = _sparse_series(F, h, m, _FEW if fast else None)
    if y is None:
        y = _newton_series(R, h, m)
    r = [c * lead for c in reversed(y)]
    if fast:
        square = _product(R.P, r, r, 2 * m + 1)
        if square[m:] != cs[m:]:
            raise RuntimeError("the series of a square root is wrong")  # (it determines the upper half, square or not)
        return r if square[:m] == cs[:m] else None
    square = {}
    some = [(i, c) for i, c in enumerate(r) if c]
    for i, a in some:
        for j, b in some:
            square[i + j] = square[i + j] + a * b if i + j in square else a * b
    return r if {i: c for i, c in square.items() if c} == dict(terms) else None


_ENGINE_MAX = _m._sff._ENGINE_POLY_MUL_MAX
_FEW = 1 << 16


def _values_are_squares(F, terms):
    """Whether f is a square at some elements of the field, as it is everywhere if it is the square of a polynomial."""
    K = F.K
    points = [K(a) for a in range(1, min(F.p, 25))]
    if F.n > 1:
        x = K.gen()
        points += [x + a for a in points[:12]] + [x ** j for j in range(1, 13)]
    for a in points:
        s, at, power = K(0), 0, K(1)
        for i, c in terms:
            power = power * a ** (i - at)
            at = i
            s = s + c * power
        if s and not s.is_square():
            return False
    return True


def _sparse_series(F, h, m, steps):
    """y with y^2 = h up to x^m, y(0) = h(0) = 1: y_k = (h_k - the sum of y_i y_(k-i) over 0 < i < k)/2.  The products
    of y's nonzero coefficients are added up as these are found; None after more than `steps` of them."""
    zero, half = F.K(0), 1 / F.K(2)
    y, some, work = [zero] * (m + 1), [], 0
    y[0] = F.K(1)
    sums = {}
    for k in range(1, m + 1):
        c = h[k]
        if k in sums:
            c = c - sums.pop(k)
        if not c:
            continue
        c = c * half
        y[k] = c
        work += len(some) + 1
        if steps is not None and work > steps:
            return None
        twice = c + c
        for i, b in some:
            if i + k <= m:
                sums[i + k] = sums[i + k] + twice * b if i + k in sums else twice * b
        if 2 * k <= m:
            sums[2 * k] = sums[2 * k] + c * c if 2 * k in sums else c * c
        some.append((k, c))
    return y


def _product(P, a, b, n):
    """The first n coefficients of a*b, for coefficient lists a and b: in pieces that the engine takes."""
    size = _ENGINE_MAX
    A, B = ([P(v[i:i + size]) for i in range(0, len(v), size)] for v in (a, b))
    out = [P.base_ring()(0)] * n
    for k in range((n - 1) // size + 1):
        s = P([])
        for i in range(max(0, k - len(B) + 1), min(k + 1, len(A))):
            s = s + A[i] * B[k - i]
        for j, c in enumerate(s._c, k * size):
            if c and j < n:
                out[j] = out[j] + c
    return out


def _newton_series(R, h, m):
    """The same y by Newton's iteration for the inverse root z = h^(-1/2): if z^2 h = 1 + e with e = O(x^n), then
    z (3 - z^2 h)/2 = z (1 - e/2) is right up to x^(2n), as (1 + e)(1 - e/2)^2 = 1 + O(e^2); and y = z h."""
    P, K = R.P, R.F.K
    half, one = 1 / K(2), K(1)
    z, n = [one], 1
    while n <= m:
        n = min(2 * n, m + 1)
        t = _product(P, _product(P, z, z, n), h[:n], n)
        t = [-c * half if c else c for c in t]
        t[0] = t[0] + half + one
        z = _product(P, z, t, n)
    return _product(P, z, h[:m + 1], m + 1)


# Publish both types for the prelude's isinstance checks.
_m._MCoeffPoly = _MCoeffPoly
_m._MCoeffPolyRing = _MCoeffPolyRing
