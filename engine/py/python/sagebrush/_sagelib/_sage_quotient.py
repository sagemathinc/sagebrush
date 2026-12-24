"""Quotients of multivariate polynomial rings, the part not needed at Sage's
start (_sage_mpoly.py has the rings): which operands meet an element of R/I,
exact division and inverses, and ideals of R/I.
"""

import _sage_mpoly as _m


def _sa():
    import sage_all
    return sage_all


def _named_in(Q, names):
    """Whether a ring in these variables maps to R/I by name, as far as its
    polynomials use R's variables only: they are among R's, in any order, or
    (Sage's R/I[z], for R's x, y and x, y, z or y, z) R's last ones in
    order, then others."""
    return _named_in_ring(Q._R, names)


def _named_in_ring(R, names):
    own = tuple(R._names)
    names = tuple(map(str, names))
    k = next((k for k, n in enumerate(names) if n not in own), len(names))
    return k == len(names) or 0 < k and names[:k] == own[-k:] and not set(names[k:]) & set(own)


def _coerces(P, B):
    """Whether the ring P has a canonical map to the coefficient ring B
    (conversion, B(x), is more liberal, and must not decide it: 1/3 has an
    image in GF(2), but QQ doesn't map to GF(2))."""
    sa = _sa()
    if P is sa.ZZ or P == B:
        return True
    try:
        p, n = int(B.characteristic()), int(P.characteristic())
    except (AttributeError, NotImplementedError, TypeError):
        return False
    if n and p:
        # (Z/n -> Z/p for p | n; not from a larger field of characteristic p)
        return n % p == 0 and P.order() == n
    # (from QQ to every field of characteristic 0, so not to ZZ; between larger ones, equality only)
    return not n and not p and P is sa.QQ and bool(B.is_field())


def _no_element(o, P):
    """Whether o, of parent P, is no element of a ring: a list, a dictionary, a
    vector or a matrix (Q(o) converts some of them)."""
    return isinstance(P, type) and P not in (float, complex) or not isinstance(o, _m.MPolynomial) \
        and not hasattr(P, "variable_name") and (hasattr(o, "__len__") or hasattr(o, "nrows"))


def _takes(P, R):
    """Whether the elements of P coerce into the polynomial ring R over a number
    field or a floating-point field: numbers by their ring, polynomials by their
    variables; no symbolic expression, fraction or series."""
    from _sage_series import _kind, _maps, _names, _poly_parent
    if P is R or P is R._base or P in (float, complex) and _m._ring_kind(R._base) in ("real", "complex"):
        return True
    if _poly_parent(P):
        return _named_in_ring(R, _names(P)) and _takes(P.base_ring(), R)
    return _kind(P) is not None and _maps(P, R._base)


def _rational_part(f, P, R, op):
    """f of P (a number or a polynomial) as something R converts: from a number
    field into a floating-point ring, only what is rational. Otherwise == is
    False: a float is rational."""
    from _sage_series import _poly_parent
    k = P.base_ring() if _poly_parent(P) else P
    if _m._ring_kind(k) != "nf" or _m._ring_kind(R._base) not in ("real", "complex"):
        return f
    try:
        return P.change_ring(_sa().QQ)(f) if k is not P else _sa().QQ(f)
    except (TypeError, ValueError):
        if op == "==":
            return None
        raise NotImplementedError("numbers of %r in a quotient over %r are not available in sagebrush yet" % (k, R._base)) from None


def exact_meet(k, S):
    """The common ring of two exact base rings (numbers, residues, number fields), which a quotient
    over k goes over to; None when there is none or another ring takes part."""
    from _sage_series import _common_base, _kind
    if not {_kind(k), _kind(S)} <= {"Z", "Q", "mod", "gf", "nf"}:
        return None
    return _common_base(k, S)


def _constant_part(Q, f):
    """The polynomial f, in some of R's variables in order and others after the
    last of them, as the element of Q it equals in Sage's R/I[z]: a term in
    another variable must vanish in Q (x + x^2*z is x modulo x^2). None where
    there is no such element or no such ring."""
    own, names, B = tuple(Q._R._names), tuple(f._ring._names), Q._R._base
    order = [own.index(n) for n in names if n in own]
    k = len(order)
    if not k or any(n not in own for n in names[:k]) or order != sorted(order) or order[-1] != len(own) - 1:
        return None
    parts = {}
    for e, c in f.dict().items():
        t = [0] * len(own)
        for i, a in zip(order, e):
            t[i] = int(a)
        parts.setdefault(tuple(e[k:]), {})[tuple(t)] = B(c)
    out = Q(0)
    for e, d in parts.items():
        a = Q(sum((c * Q._R.monomial(*t) for t, c in d.items()), Q._R(0)))
        if not any(e):
            out = a
        elif a._f._d:
            return None
    return out


def operand(Q, o, op=None):
    """(parent, element): o in Q, or in Q over a larger field or modulo a
    divisor (R/I over Z/6 and GF(2) meet over GF(2)); None if o has no
    canonical image there."""
    if isinstance(o, int):
        return Q, Q(int(o))
    if o is None or isinstance(o, (str, QuotientIdeal)):
        return None
    if op == "==" and isinstance(o, _m.MPolynomial) and not set(o._ring._names) <= set(Q._R._names):
        B, P = Q._R._base, o._ring._base
        if not _coerces(P, B):
            C = P if _over(B, P) else exact_meet(B, P)
            if C is None:
                return None
            Q = Q if C == B else Q._over_field(C)
        o = _constant_part(Q, o)
        return None if o is None else (Q, o)
    if isinstance(o, _m.MPolynomial) and not _named_in(Q, o._ring._names):
        return None
    if Q._R._base is not _sa().QQ and not Q._R._base.is_finite():
        from _sage_series import _kind
        P = _sa().parent(o)
        if _no_element(o, P):
            return None
        if _kind(Q._R._base) is not None and not (op == "==" and (isinstance(o, float) or _m._ring_kind(P) == "real")):
            # (a number field, RR: what coerces; an exact number and a float of the same value are equal here)
            if not _takes(P, Q._R):
                return None
            o = _rational_part(o, P, Q._R, op)
            if o is None:
                return None
        # (function fields: whatever converts)
        try:
            return Q, Q(_m._by_name(Q._R, o) if isinstance(o, _m.MPolynomial) else o)
        except (TypeError, ValueError):
            return None
    if isinstance(o, (float, complex)):
        return None
    parent = getattr(o, "parent", None)
    if not callable(parent):
        return None
    P, B = parent(), Q._R._base
    names = None
    if isinstance(o, _m.MPolynomial):
        names, P = o._ring._names, o._ring._base
    elif hasattr(P, "variable_name") and hasattr(P, "base_ring") and "PolynomialRing" in type(P).__name__:
        names, P = [str(P.variable_name())], P.base_ring()
    if names is not None and not _named_in(Q, names):
        return None
    if not _coerces(P, B):
        # GF(p) inside GF(p^k), QQ in a number field: the quotient over the larger field
        C = P if _over(B, P) else exact_meet(B, P)
        if C is None:
            return None
        if C != B:
            Q = Q._over_field(C)
    if isinstance(o, _m.MPolynomial):
        try:
            return Q, Q(_m._by_name(Q._R, o))
        except TypeError:
            return None  # (a term in another variable: R/I[z] is not available)
    return Q, Q(Q._R(o))


def _over(B, P):
    """Whether P is a proper extension of the prime field B."""
    try:
        return bool(B.is_field() and P.is_field() and B.characteristic() == P.characteristic() != 0
                    and B.order() == B.characteristic() < P.order())
    except (AttributeError, NotImplementedError, TypeError):
        return False


def lift_quotient(Q, a, b):
    """The normal form of some c with b c = a in R/I, None if a is not a
    multiple of b, for polynomials a and b of R.

    The pairs (f, c) with f = b c modulo I are a module over R, generated by
    (b, 1) and the (g, 0) for g in I. Written as f s + c t with s^2 = s t =
    t^2 = 0, a Groebner basis for an order with s before t before R's
    variables reduces a s to -c t, or leaves a term in s.

    In a local term order a quotient of the polynomials is one too.  Where
    there is none, the ideal of b and I decides: a is no multiple of b in the
    localization either, or it is one by a c that is no polynomial, as
    1/(1 + x), which is refused."""
    R = Q._R
    if not R._order.is_global():
        S = _m.MPolynomialRing(R._base, None, tuple(R._names), "degrevlex")
        # (over the standard basis, which generates the same ideal of the localization: (x^2) for x^2*(1 + x),
        # where 1 - x is the inverse of 1 + x)
        c = _lift(S, _m.MPolynomialIdeal(S, [_m.MPolynomial(S, g._d) for g in Q._I._groebner()]), _m.MPolynomial(S, a._d), _m.MPolynomial(S, b._d))
        if c is not None:
            return _m.MPolynomial(R, c._d)
        whole = _whole(Q, b)
        if not whole and (_whole(Q, a) or a not in _m.MPolynomialIdeal(R, [b] + list(Q._I._gens))):
            return None
        raise NotImplementedError("a quotient in a local term order that is no polynomial, as 1/(1 + x), is not available in sagebrush yet")
    return _lift(R, Q._I, a, b)


def _whole(Q, f):
    """Whether f and I generate the whole ring, for a local term order: 1/h is there for each h with leading term 1,
    so where 1 is the largest monomial, whether an h in the ideal has h(0) = 1."""
    R = Q._R
    F = [f] + list(Q._I._gens)
    one = (0,) * R._n
    if any(R._key(one) < R._key(tuple(int(i == j) for j in range(R._n))) for i in range(R._n)):
        return R(1) in _m.MPolynomialIdeal(R, F)
    c = [g._d[one] for g in F if one in g._d]
    if R._base is _sa().ZZ:
        from math import gcd
        return gcd(*map(int, c)) == 1
    if R._base.is_field():
        return bool(c)
    return R(1) in _m.MPolynomialIdeal(R, F)


def _lift(R, I, a, b):
    """lift_quotient in R/I, for a global term order."""
    names = tuple(R._names)
    s, t = "s", "t"
    while s in names:
        s += "_"
    while t in names or t == s:
        t += "_"
    T = _m.MPolynomialRing(R._base, None, (s, t) + names, "lex")
    one = R._dom.one if hasattr(R._dom, "one") else next(iter(R(1)._d.values()))

    def at(f, k):
        return _m.MPolynomial(T, {((1, 0) if k == 0 else (0, 1)) + tuple(e): c for e, c in f._d.items()})
    zero = (0,) * len(names)
    gens = [_m.MPolynomial(T, {e + zero: one}) for e in ((2, 0), (1, 1), (0, 2))]
    gens.append(at(b, 0) + at(R(1), 1))
    for g in I._groebner():
        gens += [at(g, 0), at(g, 1)]
    if R._base is _sa().ZZ:
        # (by the strong basis over ZZ: that over QQ divides by 2 and 3 too)
        rest = _m.MPolynomialIdeal(T, gens)._residue(at(a, 0))
    else:
        rest = _m._divide(at(a, 0), list(_m.groebner_basis(gens, T)))[1]
    if any(e[0] for e in rest._d):
        return None
    c = I._residue(_m.MPolynomial(R, {e[2:]: v for e, v in (-rest)._d.items()}))
    if I._residue(b * c - a)._d:
        raise RuntimeError("division in a quotient ring: internal error, the quotient found is wrong")
    return c


def divide(a, b):
    """a / b, elements of one quotient ring."""
    if not (a._f._d or b._f._d):
        raise ZeroDivisionError("division of zero by zero in a quotient ring")
    c = lift_quotient(a._Q, a._f, b._f) if b._f._d or not a._f._d else None
    if c is None:
        raise ArithmeticError("Division failed. The numerator is not a multiple of the denominator.")
    return a._Q(c)  # (reduced in the quotient's own order: c may come from another one)


def is_unit(a):
    R = a._Q._R
    if not R._order.is_global():
        return _whole(a._Q, a._f)  # (1 + x is a unit)
    return lift_quotient(a._Q, R(1), a._f) is not None


def inverse(a):
    c = lift_quotient(a._Q, a._Q._R(1), a._f)
    if c is None:
        raise ArithmeticError("element is non-invertible")
    return a._Q(c)


class QuotientIdeal:
    """An ideal of R/I, held as the ideal of R above it."""

    def __init__(self, Q, gens):
        self._Q = Q
        self._gens = [Q(g) for g in gens] or [Q(0)]
        self._up = _m.MPolynomialIdeal(Q._R, [g._f for g in self._gens] + list(Q._I._gens))

    def __repr__(self):
        return "Ideal (%s) of %r" % (", ".join(map(repr, self._gens)), self._Q)

    def ring(self):
        return self._Q

    def gens(self):
        return list(self._gens)

    def gen(self, i=0):
        return self._gens[i]

    def ngens(self):
        return len(self._gens)

    def reduce(self, f):
        """The normal form of f modulo the ideal."""
        return self._Q(self._up.reduce(self._Q(f)._f))

    def __contains__(self, f):
        try:
            return self._Q(f)._f in self._up
        except (TypeError, ValueError):
            return False

    def _ideal(self, o):
        """o as an ideal of the same ring: such an ideal, or (o) for an o with
        a canonical image in the ring; None for anything else."""
        Q = self._Q
        if isinstance(o, QuotientIdeal):
            return o if o._Q == Q else None
        if isinstance(o, _m.QuotientRingElement):
            return QuotientIdeal(Q, [Q._image(o)]) if o._Q is Q or o._Q._maps_to(Q) else None
        if isinstance(o, _m.MPolynomial) and not set(o._ring._names) <= set(Q._R._names):
            return None
        t = operand(Q, o)
        return QuotientIdeal(Q, [t[1]]) if t is not None and t[0] is Q else None

    def __eq__(self, o):
        o = self._ideal(o)
        return o is not None and self._up == o._up

    def __hash__(self):
        return hash(self._up)

    def __bool__(self):
        return not self.is_zero()

    def _inside(self, o):
        return all(g._f in o._up for g in self._gens)

    def _order(self, o, test):
        I = self._ideal(o)
        if I is None:
            raise TypeError("an ideal of %r is not compared with %r by inclusion" % (self._Q, o))
        return test(I)

    def __le__(self, o):
        return self._order(o, self._inside)

    def __ge__(self, o):
        return self._order(o, lambda I: I._inside(self))

    def __lt__(self, o):
        return self._order(o, lambda I: self._inside(I) and not I._inside(self))

    def __gt__(self, o):
        return self._order(o, lambda I: I._inside(self) and not self._inside(I))

    def __add__(self, o):
        o = self._ideal(o)
        return NotImplemented if o is None else QuotientIdeal(self._Q, self._gens + o._gens)

    def __radd__(self, o):
        if type(o) is int and not o:
            return self + o  # (sum() starts from it)
        o = self._ideal(o)
        return NotImplemented if o is None else o + self

    def __mul__(self, o):
        o = self._ideal(o)
        return NotImplemented if o is None else QuotientIdeal(self._Q, _products(self._gens, o._gens))

    __rmul__ = __mul__

    def __pow__(self, n):
        if not isinstance(n, int):
            return NotImplemented
        if n < 0:
            raise TypeError("an ideal of a quotient ring has no inverse")
        out, b = [self._Q(1)], self._gens
        while n:
            if n & 1:
                out = _products(out, b)
            n >>= 1
            if n:
                b = _products(b, b)
        return QuotientIdeal(self._Q, out)

    def is_zero(self):
        return not any(self._gens)

    def is_one(self):
        return self._Q(1) in self


def _products(A, B):
    """The products a b that are not 0, for generators of two ideals."""
    import _capacity
    need, limit = 256 * len(A) * len(B), _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("The product of ideals with %d and %d generators" % (len(A), len(B)), need, limit, "one list of generators")
    return [c for a in A for b in B for c in (a * b,) if c]
