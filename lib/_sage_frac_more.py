"""Fraction-field work loaded on first use rather than at Sage's start:
partial fraction decomposition in a univariate fraction field
(FractionFieldElement.partial_fraction_decomposition) and the hash of a
multivariate fraction (MFraction.__hash__) and its normal form (MFraction's
reduction), as Sage; and what the polynomial rings ask for rarely: inverses
modulo a polynomial over Z/n, a modulus given by a constant or a list, and the
common ring of an evaluation's values and of two lists of variables, and the
order of polynomials in several variables; the ring where the elements of two
quotients of R[x] meet, and the ideals of a field."""

from fractions import Fraction as _F

from _sage_frac import FractionFieldElement, PrincipalIdeal, QuotientRing_, _over_zz, _inverse_mod


def partial_fraction_decomposition(self):
    R = self._num.parent()
    zz = _over_zz(R)
    n, d = self._num, self._den
    if zz:
        return _pfd_zz(n, d, R)
    q, r = n.quo_rem(d)
    P = d.parent()
    parts = []
    facs = list(d.factor())
    for k, (g, e) in enumerate(facs):
        pk = g ** e
        other = P(1)
        for j, (h, m) in enumerate(facs):
            if j != k:
                other = other * h ** m
        # r/den = sum a_k / p_k with a_k = r * other^-1 mod p_k
        inv = _inverse_mod(other % pk, pk)
        a = (r * inv) % pk
        parts += _by_powers(a, g, e, lambda c, den: FractionFieldElement(c, den))
    return q, parts


def _by_powers(a, g, e, make):
    # a = sum c_i g^i: the parts c_(e-1)/g, ..., c_0/g^e (zero ones left out)
    cs = []
    for i in range(e):
        a, c = a.quo_rem(g)
        cs.append(c)
    return [make(cs[i], g ** (e - i)) for i in range(e - 1, -1, -1) if cs[i]]


def _pfd_zz(n, d, R):
    # Sage's algorithm in ZZ[x]: its division (x.quo_rem(2*x + 1) is
    # (0, x), so x/(2*x + 1) is its own part), each factor's cofactor
    # inverted modulo the factor's power, which must be possible in ZZ[x]
    # (x + 1 is 2 modulo x - 1: 1/(x^2 - 1) is "element is non-invertible"),
    # a content above 1 refused the same way
    from _sage_poly import PolynomialRing, QQ
    if d.content() != 1:
        raise ArithmeticError("element is non-invertible")
    S = PolynomialRing(QQ, R.variable_name(), _internal=True)
    q, r = n.quo_rem(d)
    F = d.factor()
    facs = list(F)
    # (the factorization's unit, -1 for a negative leading coefficient,
    # moves to the numerator)
    u = d.leading_coefficient()
    for g, e in facs:
        u = u // (g.leading_coefficient() ** e)
    if u == -1:
        r = -r
    parts = []
    for k, (g, e) in enumerate(facs):
        pk = g ** e
        other = R(1)
        for j, (h, m) in enumerate(facs):
            if j != k:
                other = other * h ** m
        inv = _inverse_mod(S(other) % S(pk), S(pk))
        if any(_F(c).denominator != 1 for c in inv._c):
            raise ArithmeticError("element is non-invertible")
        a = (r * R(inv)) % pk
        parts += _by_powers(a, g, e, lambda c, den: FractionFieldElement(c, den))
    return q, parts


def mfraction_hash(self):
    from _sage_mpoly import MPolynomial, _sa
    n, d = self._num, self._den
    if d == 1:
        # (as Sage: hash(F(x)) == hash(x))
        return hash(n)
    # equal fractions hash alike: x/(-y) and (-x)/y, 3/(6*y) and 1/(2*y)
    R = n._ring
    dom = R._dom
    c = d._leading()[1]
    if R._base is _sa().ZZ:
        return hash((-n, -d) if c < 0 else (n, d))
    il = dom._inv(c)
    return hash((MPolynomial(R, {e: dom._mul(v, il) for e, v in n._d.items()}), MPolynomial(R, {e: dom._mul(v, il) for e, v in d._d.items()})))


def mfraction_reduce(num, den):
    from _sage_mpoly import MPolynomial, _sa, _gcd_shown, _exact_div, _is_fraction, _nested
    # as Sage: the gcd cancelled (over ZZ with its content, over a
    # field without constants: 3*x/(6*x*y) is 3/(6*y) in
    # Frac(QQ[x, y]), 1/(2*y) in Frac(ZZ[x, y])), and a unit
    # denominator moved up (x*y/(-y) is -x); no other constant
    # normalized
    R = num._ring
    if not num:
        return num, R.one()
    dom = R._dom
    zz = R._base is _sa().ZZ
    sr = R._base is _sa().SR
    if sr and not num._d:
        return num, R.one()
    # (over SR nothing is cancelled, as Sage: t/t stays; the remainders of a
    # gcd need to know which expressions are 0, and may never end; over
    # Frac(SR[x]) the coefficients of one grow without bound)
    own = _nested(R._base)
    g = R.one() if sr or own and own[1] and own[0].base_ring() is _sa().SR else _gcd_shown(num, den)
    if (g != 1) if zz else not g.is_constant():
        num, den = _exact_div(num, g), _exact_div(den, g)
    if own and not own[1]:
        # (over QQ[t], no field: the coefficients' common divisor too, and only a unit moves up)
        A, cs = R._base, list(den._d.values()) + list(num._d.values())
        g, m = A(0), A(1)
        for v in cs:
            if _is_fraction(v):  # (the division above leaves c/1)
                m = m.lcm(A(v.denominator()))

        def whole(v):
            v = v * m
            return A(v.numerator()) // A(v.denominator()) if _is_fraction(v) else A(v)
        for v in cs:
            g = g.gcd(whole(v))
        num, den = (MPolynomial(R, {e: whole(v) // g for e, v in f._d.items()}) for f in (num, den))
    if den.is_constant():
        c = den._leading()[1]
        if c == -1 or not zz and (not own or own[1] or c.degree() == 0 and own[0].base_ring().is_field()):
            il = dom._inv(c)
            num = MPolynomial(R, {e: dom._mul(v, il) for e, v in num._d.items()})
            den = R.one()
    return num, den


def _inverse_mod_composite(self, m):
    """The inverse modulo m over Z/n where Euclid's algorithm meets a
    leading coefficient that is no unit: one modulo each prime p of n,
    lifted to p's power, and combined.

    If f*s = 1 + t*m + p*u, then f*s*(2 - f*s) = 1 - (f*s - 1)^2, whose
    distance from 1 lies in the ideal of m and p^2.

    EXAMPLES::

        sage: x = Zmod(8)['x'].gen(); f = 2*x + 1; m = 2*x^2 + x
        sage: f*f.inverse_mod(m) - 1 in [m*c for c in (0, 2, 4, 6, 4*x, 4*x + 4)]
        True
        sage: (x + 1).inverse_mod(Zmod(8)['x'](2))
        Traceback (most recent call last):
        ...
        ArithmeticError: element is non-invertible
    """
    R = self._ring
    n = R._base._n
    if n.bit_length() > 128:
        raise NotImplementedError("inverse_mod with a leading coefficient that is no unit, modulo a number past 2^128")
    import sage_all as sa
    out, N = [], 1
    for p, k in sa.factor(sa.ZZ(n)):
        p, k = int(p), int(k)
        F = sa.PolynomialRing(sa.GF(p), R._name)
        f, h = (F([int(c) for c in v._c]) for v in (self, m))
        if h:
            g, s, t = f.xgcd(h)
        else:
            g, s = f, F(1 / f._c[0]) if len(f._c) == 1 else f
        if len(g._c) != 1:
            raise ArithmeticError("element is non-invertible")
        P = sa.PolynomialRing(sa.Zmod(p ** k), R._name)
        f, s = P([int(c) for c in self._c]), P([int(c) for c in s._c])
        e = 1
        while e < k:
            s, e = s * (2 - f * s), 2 * e
        q = p ** k
        new = [int(c) for c in s._c]
        size = max(len(new), len(out))
        new, out = new + [0] * (size - len(new)), out + [0] * (size - len(out))
        u = pow(N, -1, q) if q > 1 else 0
        out = [a + N * ((b - a) * u % q) for a, b in zip(out, new)]
        N *= q
    s = R(out)
    try:
        return s % m if len(s._c) >= len(m._c) else s
    except ZeroDivisionError:
        return s


def _constant_modulus(self, m):
    """The moduli that Sage takes through the ring of coefficients: None is 0; a list or tuple, and a
    polynomial in another variable over ZZ, QQ or the prime field, are elements of an extension field,
    by their value at its generator; a constant polynomial is its constant, an exact series the
    polynomial it is. None for any other modulus.

    EXAMPLES::

        sage: t = GF(49, 'a')['t'].gen(); t.inverse_mod([1, 1]), t.inverse_mod(ZZ['x'].gen() + 1)
        (0, 0)
        sage: (t + 1).inverse_mod(ZZ[['t']].gen()), GF(7)['t'].gen().inverse_mod(QQ['x'](1/3))
        (1, 0)
    """
    import _sage_poly
    from _sage_ff import FiniteField_ext, Polynomial_ff
    R, B = self._ring, self._ring._base
    ext = isinstance(B, FiniteField_ext)
    if m is None:
        return R(0)
    if type(m).__name__ == "Series":
        if m._prec is not None or m._v < 0 or m._R._name != R._name and m._v + len(m._c) > 1:
            return None
        return R([B(c) for c in [0] * m._v + list(m._c)]) if m._c else R(0)
    if isinstance(m, (list, tuple)):
        if len(m) > 1 and not ext:
            return None
        cs = m
    elif isinstance(m, Polynomial_ff) or _sage_poly._is_polynomial(m):
        P = m.parent()
        S, cs = P.base_ring(), m.list()
        p = 0 if S is _sage_poly.ZZ or S is _sage_poly.QQ else int(S.characteristic())
        if P.variable_name() == R._name or p and p != int(B.characteristic()) or len(cs) > 1 and (
                not ext or isinstance(S, FiniteField_ext)):
            return None
    else:
        return None
    v = B(0)
    try:
        for c in reversed(cs):
            v = v * B.gen() + B(c) if ext else B(c)
    except (TypeError, ValueError):
        return None
    return R(v)


def _check_values(B, vals, op=None):
    """Raise Sage's TypeError if the ring B of the coefficients and the
    values of an evaluation have no common ring (a QQ[x,y] polynomial at
    elements of GF(7), whose coefficients the arithmetic would reduce)."""
    import _sage_mpoly as M
    sa = M._sa()
    C = B
    for v in vals:
        if type(v) is int:
            continue
        P = M._coefficient_ring(v)
        if P is None or P is C or C is sa.QQ and (M._is_fraction(v) or type(v) is _F):
            # (1/2 is 4 in Frac(GF(7)[x]), as in arithmetic)
            continue
        last = C
        try:
            C = M._common_base(C, P)
        except NotImplementedError:
            if not M._ring_kind(C) == M._ring_kind(P) == "nf":
                return
            C = None
        if C is not None and B.characteristic() and (C is sa.SR or C.characteristic() == 1 and B.is_field()):
            C = None
        if C is None:
            if op is None:
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (last, M._parent_text(v)))
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, B, M._parent_text(v)))


def _merge_names(a, b):
    """The variables of two rings in the one order that both lists fix, or
    None if there is not exactly one: (x, y) and (y, z) give (x, y, z);
    (x, y) and (x, z) leave y and z in no order."""
    at, bt = set(a), set(b)
    if len(at) != len(a) or len(bt) != len(b):
        return None
    out, i, j = [], 0, 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            out.append(a[i])
            at.discard(a[i])
            bt.discard(a[i])
            i, j = i + 1, j + 1
        elif (a[i] in bt) == (b[j] in at):
            return None
        elif a[i] in bt:
            out.append(b[j])
            bt.discard(b[j])
            j += 1
        else:
            out.append(a[i])
            at.discard(a[i])
            i += 1
    if not (at & set(b)) and not (bt & set(a)):
        return tuple(out) + tuple(a[i:]) + tuple(b[j:])
    return None


def _scaled(f, o):
    """(f, o) over the finite field of the number o, for a polynomial f over QQ and the operator * (or a
    division by o): Sage scales f there, though the two rings have no common one ((x/2)*GF(7)(3) is
    -2*x, x/2 + GF(7)(3) a TypeError); None if that does not apply."""
    from _sage_mpoly import _map_vars, _sa
    if f._ring._base is not _sa().QQ:
        return None
    from _sage_ff import FiniteFieldElement, IntegerMod
    if not isinstance(o, (FiniteFieldElement, IntegerMod)) or not o.parent().is_field():
        return None
    K = o.parent()
    if type(K).__name__ == "IntegerModRing_" and not K._is_gf:
        return None
    T = f._ring.change_ring(K)
    return _map_vars(f, T), T(o)


def _symbolic_fraction(f, o, op):
    """(f, o) in their common parent, for f a polynomial or a fraction in several variables and o in
    Frac(SR[x]); False if they have none.  Another ring of characteristic 0 maps to SR, f to a constant; over SR
    the x of SR[x, y] is o's, and f + o a polynomial in y over Frac(SR[x]).

    EXAMPLES::

        sage: F = 1/SR['x'].gen(); u, v = QQ['x,y'].gens(); u + F, F - u*v, u/v*F
        ((x*x + 1)/x, (-x*y*x + 1)/x, x/y/x)
        sage: u, v = SR['x,y'].gens(); u + F, (u + F).parent()
        ((x^2 + 1)/x, Univariate Polynomial Ring in y over Fraction Field of Univariate Polynomial Ring in x over Symbolic Ring)
    """
    from _sage_mpoly import MFraction, MPolynomial, _sa, _symbolic
    SR = _sa().SR
    R = f._ring if isinstance(f, MPolynomial) else f._num._ring
    if R._base is not SR:
        if R.characteristic():
            if op in ("*", "/"):
                from _sage_ff import _no_coercion
                _no_coercion("*", R._base.one(), SR(1))  # (the scalars act first, there)
            return False
        t = _symbolic(f, o)
        return t and (o.parent()(t[0]), o)
    x = str(o._num.parent().variable_name())
    if x not in R._names or R._n == 1:
        return False
    if isinstance(f, MFraction) or R._names[0] != x:
        i = R._names.index(x)
        n, d = (R({tuple(k if j == i else 0 for j in range(R._n)): c for k, c in enumerate(p.list())}) for p in (o._num, o._den))
        return R.fraction_field()(f), MFraction(n, d)
    T = o.parent()[",".join(R._names[1:])]
    return _into_tower(f, T), T(o) if R._n > 2 else o


def _over_symbol_field(f, o):
    """(f, o) in the ring T of polynomials in several variables over F = Frac(SR[x]) that one of them has, or in its
    field; None if o is over F too (two rings over one field meet as any others do: F[y, z] and F[z, w] in
    F[y, z, w]) or is nothing T has, False if they have no common parent.  The x of another ring over SR is F's, its
    other variables are T's, those T lacks joining it; what isn't over SR is a constant.

    EXAMPLES::

        sage: F = 1/SR['x'].gen(); x, y, z = SR['x,y,z'].gens(); g = y*z + F
        sage: g*x - x*y*z, g - y*z == F, (y/z + g)*z == y + g*z
        (x/x, True, True)
        sage: K = F.parent(); y, z = K['y,z'].gens(); y + K['z,w'].gen(1), y + SR['x,z,w'].gen(0) + SR['z,w'].gen(1)
        (y + w, y + w + x)
        sage: y + K['w'].gen()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: ...
    """
    import _sage_mpoly as M
    from _sage_mpoly import MFraction, MPolynomial, _sa
    if not M._over_symbol_field(f):
        t = _over_symbol_field(o, f)
        return t and (t[1], t[0])
    SR = _sa().SR
    T = f._ring if isinstance(f, MPolynomial) else f._num._ring
    F = T._base
    x = str(F.ring().variable_name())
    S = o._ring if isinstance(o, MPolynomial) else o._num._ring if isinstance(o, MFraction) else None
    if S is not None and S._base == F:
        return None
    if S is not None and S._base is SR:
        names = _merge_names(T._names, [n for n in S._names if n != x or x in T._names]) if not {x, *T._names}.issuperset(S._names) else T._names
        if names is None:
            return False
        if len(names) > T._n:
            T = F[",".join(names)]
            f = M._into(T, f) if isinstance(f, MPolynomial) else T.fraction_field()(M._into(T, f._num), M._into(T, f._den))

    def into(g):
        if M._is_fraction(g):
            if g.parent() == F:
                return T(g)
            if not _over_sr(g.parent()):
                return not g.parent().characteristic() and T(F(_expression(g)))
            n, d = into(g.numerator()), into(g.denominator())
            return False if n is False or d is False else T.fraction_field()(n, d)
        P = g.parent() if callable(getattr(g, "parent", None)) else None
        if P == T or P == F.ring():
            return g if P == T else T(F(g))
        if P is None or P is SR or not hasattr(P, "variable_names"):
            return None if M._number_parent(g) is None and P is not SR else T(F(SR(g)))
        if P.characteristic() if not _over_sr(P) else P.base_ring() != F and (
                P.base_ring() is not SR or not {x, *T._names}.issuperset(map(str, P.variable_names()))):
            return False
        if P.base_ring() == F:
            y = str(P.variable_name())
            return y in T._names and T({tuple(k if n == y else 0 for n in T._names): c for k, c in enumerate(g.list())})
        if P.base_ring() is not SR:
            return T(F(_expression(g)))
        r = T.zero()
        for e, c in g.dict().items():
            m = dict(zip(map(str, P.variable_names()), e if isinstance(e, tuple) else (e,)))
            r = r + T({tuple(m.get(n, 0) for n in T._names): F(c) * F.gen() ** (0 if x in T._names else m.get(x, 0))})
        return r
    try:
        g = into(o)
    except (TypeError, NotImplementedError):
        return False
    if g is None or g is False or g is o:
        return None if g is o else g
    if isinstance(f, MFraction) or isinstance(g, MFraction):
        K = T.fraction_field()
        return K(f), K(g)
    return f, g


def _one_symbol_parent(f, o):
    """(f, o) for two polynomials or fractions in one variable each, over SR or over Frac(SR[x]) at the bottom, in
    their common parent: of two different rings, one is the other's coefficients, or both have one variable and one
    has SR where the other has Frac(SR[x]); or a ring that isn't over SR, whose elements are constants.  None if
    neither is over SR, or one is no such element; False without a common parent.

    EXAMPLES::

        sage: x = SR['x'].gen(); K = parent(1/x); y = K['y'].gen(); w = SR['w'].gen()
        sage: 1/y + x, SR['y'].gen() + 1/y, y == K['z'].gen(), 1/w == y
        ((x*y + 1)/y, (y^2 + 1)/y, False, False)
        sage: q = QQ['x']['y'].gen(); (q + y) - y == q, q + 1/y == 1/y + q, q == y, (q + w).degree()
        (True, True, False, 1)
        sage: 1/w + y
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: ...
    """
    from _sage_mpoly import _univariate_ring
    rings = []
    for g in (f, o):
        if type(g).__name__ not in ("FractionFieldElement", "_TowerPolynomial") and _univariate_ring(g) is None:
            return None
        P = g.parent()
        P = P.ring() if hasattr(P, "ring") else P
        rings.append(P if type(P).__name__ == "_TowerRing" and P._takes_symbols() else None)
    A, B = rings
    if A is None or B is None:
        P, g = (o, f) if A is None else (f, o)
        A = A or B
        if A is None or _over_sr(g.parent()):
            return None
        if g.parent().characteristic():
            return False
        g = A([A.base_ring()(_expression(g))])
        g = g if type(P).__name__ == "_TowerPolynomial" else P.parent()(g)
        return (g, P) if P is o else (P, g)
    if A != B:
        if B._field and (A == B._inner or A._symbolic and A._name == B._name):
            A = B
        elif not (A._field and (B == A._inner or B._symbolic and A._name == B._name)):
            return False
    if all(type(g).__name__ == "_TowerPolynomial" or A._field and g.parent() == A.base_ring() for g in (f, o)):
        return A(f), A(o)
    F = A.fraction_field()
    return F(f), F(o)


def _over_sr(P):
    """Whether P, a ring of polynomials or fractions, has SR as its innermost ring of coefficients."""
    from _sage_mpoly import _sa
    SR = _sa().SR
    while P is not SR:
        try:
            P = P.ring() if hasattr(P, "ring") else P.base_ring()
        except (AttributeError, TypeError):
            return False
        if P is None or not hasattr(P, "variable_names"):
            return P is SR
    return True


def _expression(x):
    """x, a polynomial or a fraction over no symbols, in SR: its variables are symbols.

    EXAMPLES::

        sage: w = QQ['x'].fraction_field()['y'].gen(); x = SR['x'].gen(); x + 1/w, (x + 1/w).degree()
        (x + 1/y, 1)
    """
    import _sage_mpoly as M
    SR = M._sa().SR
    if M._is_fraction(x):
        return _expression(x.numerator()) / _expression(x.denominator())
    if type(x).__name__ == "_TowerPolynomial":
        y = SR.var(str(x.variable_name()))
        return sum((_expression(c) * y ** k for k, c in x.dict().items()), SR(0))
    return SR(x)


def _symbol_constant(f, o):
    """(f, o), one of them a polynomial or a fraction in several variables over SR and the other over no symbols: a
    constant there, its variables symbols (as in Sage).  None in characteristic p, and for an o over symbols.

    EXAMPLES::

        sage: u, v = SR['x,y'].gens(); q, r = QQ['x,y'].gens(); u - q, u == q, u/v + q/r, q*u == u*q
        (x - x, False, (y*x + x*y)/(y*y), True)
    """
    import _sage_mpoly as M
    if not M._over_symbols(f):
        t = _symbol_constant(o, f)
        return t and (t[1], t[0])
    if o.parent().characteristic():
        return None
    if _over_sr(o.parent()):
        T, S = (P.ring() if hasattr(P, "ring") else P for P in (o.parent(), f.parent()))
        if type(T).__name__ != "_TowerRing" or not T._field or T._name not in S._names:
            return None
        if {T._name, T._inner._name}.issuperset(S._names):
            K = T.fraction_field() if M._is_fraction(f) or M._is_fraction(o) else T
            return K(f), K(o)
        t = _several_symbols(T, S, o, f)
        return t and (t[1], t[0])
    return M._symbolic(f, _expression(o))


def _equal_symbols(f, o):
    """f == o for f over Frac(SR[x])[y] and o a polynomial or a fraction in several variables: both in the ring of
    all of them over Frac(SR[x]), a variable the one of its name.

    EXAMPLES::

        sage: F = 1/SR['x'].gen(); u, v = SR['x,y'].gens(); s, t = SR['y,x'].gens(); a, b, c = SR['x,y,z'].gens()
        sage: v + F == v + 1/u, v + 1/u == v + F, v + F == s + 1/t, 1/(v + F) == 1/(b + 1/a), v + F == QQ['x,y'].gen(1)
        (True, True, True, True, False)
    """
    import _sage_mpoly as M
    if M._over_symbol_field(o):
        return o == f
    T = f.parent()
    T = T.ring() if hasattr(T, "ring") else T
    S = o.parent()
    S = S.ring() if hasattr(S, "ring") else S
    if not _over_sr(S):
        return not S.characteristic() and T.fraction_field()(f) == T.fraction_field()(o)
    t = _several_symbols(T, S, f, o)
    return t is not None and t[0] == t[1]


def _several_symbols(T, S, f, o):
    """(f, o) for f over T = Frac(SR[x])[y] and o over S, a ring in several variables over SR, in the ring of all of
    them over Frac(SR[x]); None if they don't meet."""
    x, y = str(T._inner.variable_name()), str(T.variable_name())
    names = [n for n in map(str, S.variable_names()) if n != x]
    names = names if y in names else [y] + names
    if len(names) == 1:
        names.append(next(n for n in (y + "0", y + "1") if n != x))  # (a ring in several variables)
    import _sage_mpoly as M
    one = M._sa().PolynomialRing(T.base_ring(), names).one()
    a, b = _over_symbol_field(one, f), _over_symbol_field(one, o)
    if not a or not b:
        return None
    K = one.parent().fraction_field()
    return (K(a[1]), K(b[1])) if M._is_fraction(a[1]) or M._is_fraction(b[1]) else (a[1], b[1])


def _from_symbols(R, x):
    """x, a polynomial or a fraction, in R, a ring of polynomials over SR or over Frac(SR[x]), by Sage's three rules;
    None if x is neither.  What isn't over SR maps to SR, and is a constant of R with its variables symbols.  A ring
    built on R, or on its field of fractions, gives its constants only.  Any other is read coefficient by coefficient.

    EXAMPLES::

        sage: S = SR['x']; F = S.fraction_field(); T = F['y']; x, y = S.gen(), T.gen()
        sage: T(x), T(x).degree(), S(T(x)), F(T(1/x)), S(QQ['y'].gen()).degree(), SR['z'](x)
        (x, 0, x, 1/x, 0, z)
        sage: F(y/(y + 1))
        Traceback (most recent call last):
        ...
        TypeError: y is not a constant polynomial
    """
    import _sage_mpoly as M
    SR = M._sa().SR
    fraction = M._is_fraction(x)
    if not fraction and not isinstance(x, M.MPolynomial) and type(x).__name__ != "_TowerPolynomial" and M._univariate_ring(x) is None:
        return None
    P, B = x.parent(), R.base_ring()
    if P is R:
        return None
    if not _over_sr(P):
        if P.characteristic():
            return None
        return R([B(_expression(x))])
    if P == B or P == getattr(R, "_inner", None):
        return R([B(x)])
    if fraction:
        if x.denominator() != 1:
            raise TypeError("denominator must be a unit")
        return R(x.numerator())
    if isinstance(x, M.MPolynomial):
        v = [str(R.variable_name())] + ([] if B is SR else [str(R._inner.variable_name())])
        c = {}
        for e, k in x.dict().items():
            m = dict(zip(map(str, P.variable_names()), e))
            for n, i in m.items():
                if i and n not in v:
                    raise TypeError("%s is not a constant polynomial" % n)
            c.setdefault(m.get(v[0], 0), {})[m.get(v[1], 0) if len(v) > 1 else 0] = k
        return R({i: d[0] if B is SR else B(R._inner(d)) for i, d in c.items()})
    C = P.base_ring()
    if C is not SR and (C == R or C.ring() == R):
        return R(_constant(x))
    return R([B(_constant(c)) for c in x.list()] if B is SR else [B(c) for c in x.list()])


def _into_symbol_fractions(F, x):
    """x in F, the field of fractions of a ring R as in _from_symbols; None if x is no polynomial and no fraction.

    EXAMPLES::

        sage: F = SR['x'].fraction_field(); T = F['y']; F(T.fraction_field()(1/SR['x'].gen())), F(1/SR['z'].gen())
        (1/x, 1/x)
    """
    import _sage_mpoly as M
    R = F.ring()
    P = getattr(x, "parent", lambda: None)()
    if type(x).__name__ == "_TowerPolynomial" and P.base_ring() == F:
        return _constant(x)
    if not M._is_fraction(x) or not _over_sr(P) or P == R.base_ring():
        t = _from_symbols(R, x)
        return None if t is None else F._quotient(t, R(1))
    n, d = F(x.numerator()), F(x.denominator())
    if not d:
        raise ZeroDivisionError("the denominator of %r is zero in %r" % (x, F))
    return n / d


def _beside_symbols(K, b):
    """b, a polynomial or a fraction in several variables, in K, Frac(SR[x])[y] or its field, if its ring maps there: every
    ring that maps to SR, and those over SR in x and y only; of SR[z, x], the elements without z; else None.

    EXAMPLES::

        sage: X = SR['x'].gen(); Y = X.parent().fraction_field()['y'].gen(); u, v = QQ['x,y'].gens(); s, t = SR['y,x'].gens()
        sage: u/Y, s/Y == 1, t*Y == X*Y
        (x/y, True, True)
        sage: SR['z,x'].gen(1) + 1/Y
        (x*y + 1)/y
        sage: SR['z,w'].gen(0) + 1/Y
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: ...
    """
    import _sage_mpoly as M
    P, T = b.parent(), K.ring() if hasattr(K, "ring") else K
    P = P.ring() if hasattr(P, "ring") else P
    x = str(T._inner.variable_name())
    names = {str(T.variable_name()), x}
    if _over_sr(P) and P.base_ring() is M._sa().SR and str(P.variable_names()[-1]) == x:
        # (SR[y, x] beside Frac(SR[x])[w]: Sage has both over Frac(SR[y, x]); here only what is in K meets it)
        try:
            return K(b)
        except TypeError:
            return None
    if (P.base_ring() is not M._sa().SR or not names.issuperset(map(str, P.variable_names()))) if _over_sr(P) else P.characteristic():
        return None
    return K(b)


def _constant(x):
    """The constant x is, for x a polynomial or a fraction over SR; x itself for an element of SR."""
    if type(x).__name__ == "FractionFieldElement":
        n, d = _constant(x.numerator()), _constant(x.denominator())
        return n if d == 1 else n / d
    if type(x).__name__ == "_TowerPolynomial":
        if x.degree() > 0:
            raise TypeError("%s is not a constant polynomial" % (x,))
        return x[0]
    return x


def _into_tower(f, T):
    """f, a polynomial or a fraction over SR in x and more variables, in the ring T of the others over Frac(SR[x])
    or in its field of fractions; None if T has other variables.

    EXAMPLES::

        sage: u, v = SR['x,y'].gens(); w = v + 1/SR['x'].gen(); w*u + v, w == v, 1/w + 0*u == 1/w
        ((x + 1)*y + x/x, False, True)
    """
    from _sage_mpoly import MFraction, _sa
    if isinstance(f, MFraction):
        n, d = _into_tower(f._num, T), _into_tower(f._den, T)
        return None if n is None else T.fraction_field()(n, d)
    R, F = f._ring, T.base_ring()
    X = F.ring()
    names = (str(X.variable_name()),) + tuple(map(str, T.variable_names()))
    if R._base is not _sa().SR or X.base_ring() is not R._base or R._names != names:
        return None
    r = T.zero()
    y = dict(zip(names, [T(F.gen())] + list(T.gens())))
    y = [y[n] for n in R._names]
    for e, c in f._d.items():
        m = T(F(c))
        for v, k in zip(y, e):
            if k:
                m = m * v ** k
        r = r + m
    return r


def _compare(f, g):
    """-1, 0 or 1: Sage's order of two polynomials of one ring.  The first
    term that differs decides: by the sign of its coefficient if only one of
    them has it, by the coefficients if both do.

    Sage's order of the coefficients over GF(q) and number fields looks at the
    leading one in the generator only (it has a < a + 1 and a + 1 < a); here
    the next ones decide.  Residues have signs, so 0 < 3*x < 4*x < 0 over
    GF(7), as in Sage."""
    from _sage_mpoly import _ring_kind
    R = f._ring
    dom, key = R._dom, R._key
    kind = "mod" if dom.p is not None else "QQ" if not dom.generic else _ring_kind(dom.base)
    if kind not in ("mod", "QQ", "ff", "nf"):
        a, b = f._cmp_key(), g._cmp_key()
        return (a > b) - (a < b)
    a, b = f._terms(), g._terms()
    n = 0 if kind in ("QQ", "nf") else int(R.characteristic())
    if kind == "mod" and not (dom.p is not None and dom.signed or dom.half is not None) or kind == "ff" and n.bit_length() > 29:
        n = 0  # (all residues count as positive)
    if kind in ("ff", "nf"):
        def order(c):
            v = list(c._c)
            while v and not v[-1]:
                v.pop()
            return len(v), v[::-1]
    else:
        order = int if kind == "mod" else lambda c: c

    def sign(c):
        if kind in ("ff", "nf"):
            v = c._c
            if any(v[1:]):
                return 1
            c = v[0]
        elif kind == "mod":
            c = int(c)
        return -1 if c < 0 or n and 2 * c > n else 1

    for (d, c), (e, h) in zip(a, b):
        if d != e:
            return sign(c) if key(d) > key(e) else -sign(h)
        if c != h:
            return 1 if order(c) > order(h) else -1
    if len(a) == len(b):
        return 0
    return sign(a[len(b)][1]) if len(a) > len(b) else -sign(b[len(a)][1])


def _meet_quotients(a, b):
    """(a, b) in a quotient ring that both of theirs map to, x to x; (a, None)
    if there is none.  A[x]/(f) and B[x]/(g) meet over the common ring C of A
    and B: modulo the one of f and g that divides the other, whatever the
    generators' names; else, for one name and a field C, modulo
    gcd(f, g), unless that is 1 (in the zero ring all elements are equal).

    EXAMPLES::

        sage: Q = lambda B, f, n: B['x'].quotient(B['x'](f), n).gen(); z = polygen(ZZ, 'x'); f = z^3 + 2
        sage: w = Q(ZZ, f*(z + 1), 'w'); t = Q(GF(7), f, 't'); w == t, w in t.parent(), w + t
        (True, True, 2*t)
        sage: g = z^3 + z + 1; Q(GF(4), g, 'w') == Q(GF(8), g, 'w'), Q(ZZ, f, 'w') == Q(ZZ, z^2 + 1, 'w')
        (False, False)
    """
    from _sage_frac import _exact_meet, _over
    from _sage_poly import PolynomialRing
    c = a._coerce(b) if b._S == a._S else None
    if c is not None:
        return a, c
    P, Q = a._S, b._S
    if type(P) is not QuotientRing_ or type(Q) is not QuotientRing_ or str(P._R.variable_name()) != str(Q._R.variable_name()):
        return a, None
    A, B = P._R.base_ring(), Q._R.base_ring()
    C = _exact_meet(A, B)
    if C is None or C.characteristic() == 1 or C != A and C != B and type(C).__name__ != "IntegerModRing_":
        return a, None  # (Z/6 and Z/14 meet in Z/2, GF(4) and GF(8) in no quotient that both map to by themselves)
    T = P._R if C == A else Q._R if C == B else PolynomialRing(C, str(P._R.variable_name()))
    f, g = _over(P._f, T), _over(Q._f, T)
    try:
        ends = [(S, m) for S, m, n in ((P, f, g), (Q, g, f)) if m == n or not n % m]
    except ArithmeticError:
        ends = []
    if not ends and C.is_field() and P._name == Q._name:
        ends = [(P, f.gcd(g))]
    if not ends or not ends[0][1].degree():
        return a, None
    U = next((S for S, m in ends if S._R.base_ring() == C and S._f == m), None) or QuotientRing_(T, ends[0][1], ends[0][0]._name)
    return tuple(e if e._S is U else U(_over(e._p, U._R)) for e in (a, b))


def _tower_meet(t, o):
    """(t, o) in a common parent, for a nested polynomial t of A[y] (_sage_tower)
    and a polynomial or a fraction o over another ring; TypeError if there is
    none.  A variable is the one of its name, and the base rings meet in C:

    - o in variables of A is a coefficient, over C; o in y alone is in A[y] over C;
    - t is in o's ring over C if that has t's variables (Frac(ZZ[x,y]) and
      QQ[x][y] meet in Frac(QQ[x,y])), but a polynomial in t's variables only,
      over a smaller ring than C, is in A[y] over C;
    - if o's ring has y and none of A's variables, both are in its variables over A.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; t = QQ['x']['y'].gen() + 1; x/y + t, t*(1/x), (x*t).parent() is R
        ((y^2 + x + y)/y, 1/x*y + 1/x, True)
        sage: z = ZZ['x,y'].gen(); (z + t).parent() is t.parent(), t in ZZ['x,y'], z/2*t == t*x/2
        (True, True, True)
        sage: t + 1/GF(7)['x,y'].gen()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s): 'Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Rational Field' and 'Fraction Field of Multivariate Polynomial Ring in x, y over Finite Field of size 7'
    """
    from _sage_mpoly import MPolynomial, _common_base, _is_fraction, _nested, _over_base, _univariate_ring
    from _sage_poly import PolynomialRing
    from _sage_tower import ring
    if isinstance(o, MPolynomial) and _nested(o._ring._base):
        m = _over_base(o, t)  # (x of ZZ[t][x] in ZZ[t][x, y])
        if m is not None:
            return m[1], m[0]
    R = t.parent()
    A, y = R._inner, R._name
    n, d = (o.numerator(), o.denominator()) if _is_fraction(o) else (o, None)
    S = n._ring if isinstance(n, MPolynomial) else _univariate_ring(n)
    names, own = tuple(A.variable_names()), tuple(S.variable_names())
    apart = y in own and isinstance(n, MPolynomial) and not set(names) & set(own)
    try:
        C = _common_base(A.fraction_field() if R._field else A, S.base_ring()) if apart else _common_base(A.base_ring(), S.base_ring())
    except NotImplementedError:
        C = None
    if apart and C is not None:
        # (x of ZZ[t][x] beside ZZ[x,y]: in ZZ[t][x,y])
        T, i = S if S.base_ring() == C else S.change_ring(C), own.index(y)
        u = T({tuple(k if j == i else 0 for j in range(T._n)): C(c) for k, c in enumerate(t.list())})
        if d is None:
            return u, T(n)
        F = T.fraction_field()
        return F(u), F(T(n), T(d))
    both = names + (y,)
    if C is not None and y not in names:
        over = lambda B, v: B if B.base_ring() == C else PolynomialRing(C, v if len(v) > 1 or isinstance(n, MPolynomial) and B is S else v[0])
        if set(own) <= set(both) and (y not in own or len(own) == 1 or d is None and not R._field and S.base_ring() != C):
            B = over(A, names)
            if R._field or d is not None and y not in own:
                B = B.fraction_field()
            T = ring(B, y)
            if y not in own:
                return T(t), T(B(n) if d is None else B(n) / B(d))
            u = T(n)
            if d is None:
                return T(t), u
            F = T.fraction_field()
            return F(t), F(u, T(d))
        if set(both) <= set(own) and (d is None or tuple(v for v in own if v in both) == both):
            T = over(S, own)
            if d is None:
                return T(t), T(n)
            F = T.fraction_field()
            return F(T(t)), F(T(n), T(d))
    raise TypeError("unsupported operand parent(s): '%s' and '%s'" % (R, o.parent()))


def _symbolic_compared(m, w, reverse=False, ne=False):
    """m == w (w == m when reverse; != when ne) for a fraction m in several variables and w in SR[x] or its fraction
    field.  Over SR, m is in the larger ring when that has the variable x, and nowhere otherwise.  Over another ring it
    is a constant, an element of SR; then the answer is the relation of the first coefficients, from the top, that
    aren't known to be equal, as Sage's.

    EXAMPLES::

        sage: X = QQ['x,y'].gen(0); w = SR['x'].gen(); Z = SR['x,y'].gen(0)
        sage: 1/X == 1/w, X/X == w/w, 1/X == w/(w + 1), 1/X != w/(w + 1), 1/Z == 1/w
        (False, True, x == 1, x != 1, True)
    """
    from sage_all import SR
    from _sage_mpoly import _over_symbol_field
    if _over_symbol_field(m):
        return (m.__eq__(w) is True) != ne  # (over Frac(SR[x]): the meeting ring's own comparison)
    R, whole = m._num.parent(), type(w).__name__ == "_TowerPolynomial"
    n, d = (w, None) if whole else (w._num, w._den)
    if R._base is SR:
        names = list(R.variable_names())
        if n.parent()._name not in names:
            return ne
        k = names.index(n.parent()._name)

        def product(f, p):
            # (f*p by monomials: R itself takes no symbolic coefficient)
            out = {}
            for e, c in f.dict().items():
                for i in range(p.degree() + 1 if p is not None else 1):
                    t = tuple(e[:k]) + (e[k] + i,) + tuple(e[k + 1:])
                    out[t] = out.get(t, SR(0)) + SR(c) * (p[i] if p is not None else 1)
            return out
        l, r = product(m._num, d), product(m._den, n)
        return all(l.get(t, SR(0)) == r.get(t, SR(0)) for t in {**l, **r}) != ne
    try:
        a, b = SR(m._num), SR(m._den)
    except (TypeError, ValueError):
        return ne  # (over a finite field)
    if whole:
        if n.degree() > 0:
            return ne
        l, r = a / b, SR(n[0])
        if l.is_trivial_zero() and r.is_trivial_zero():
            return not ne
        l, r = (r, l) if reverse else (l, r)
        return l != r if ne else l == r
    # (cross-multiplied: a*d == b*n; two constants give their relation even when it is known to hold)
    l, r = ([] if c.is_trivial_zero() else [p[i] * c for i in range(p.degree() + 1)] for p, c in ((n, b), (d, a)))
    if len(l) != len(r) and max(len(l), len(r)) > 1:
        return ne
    if len(l) < 2 and (l or r):
        l, r = (l or [SR(0)])[0], (r or [SR(0)])[0]
        return l != r if ne else l == r
    for x, y in zip(reversed(l), reversed(r)):
        if not x == y:
            return x != y if ne else x == y
    return not ne


def _field_ideal(K, gens):
    """The ideal of the field K that the gens make: (1), or (0)."""
    return FieldIdeal(K, K(1) if any(gens) else K(0))


class FieldIdeal(PrincipalIdeal):
    """An ideal of a field, (0) or (1).  Another ideal, or an element, is
    compared by the ideal that each makes in the ring where the two meet: in
    Frac(QQ[x, y]) every ideal of QQ[x, y] but (0) makes (1).

    EXAMPLES::

        sage: R.<x,y> = QQ[]; I = ideal(x, x/y); I == ideal(x/y, x), I == R.ideal(x), R.ideal(0) == I, I == 1
        (True, True, False, True)
        sage: R.ideal(x) <= I, I < I, x in I, ideal(1/2) == R.ideal(x), ideal(1/2) >= R.ideal(x)
        (True, False, True, False, True)
    """

    def _against(self, o):
        """(whether o's ideal is the unit ideal, whether it is zero), in the
        ring where o meets this field; None if there is none."""
        from _sage_mpoly import MPolynomial, MPolynomialIdeal, _is_fraction, _number_parent, _univariate_ring
        if isinstance(o, (PrincipalIdeal, MPolynomialIdeal)):
            gens = list(o.gens())
        elif _is_fraction(o) or isinstance(o, MPolynomial) or _univariate_ring(o) is not None or _number_parent(o) is not None:
            gens = [o]
        else:
            return None
        try:
            z = self._g - self._g
            for g in gens:
                z = z + (g - g)
            gens = [z + g for g in gens]
        except TypeError:
            return None
        zero = not any(gens)
        R = z._ring if isinstance(z, MPolynomial) else None if _is_fraction(z) else _univariate_ring(z)
        return not zero if R is None else z + 1 in R.ideal(*gens), zero

    def _compared(self, o, test):
        t = self._against(o)
        if t is None:
            raise TypeError("no common canonical parent for the ideals %s and %s" % (self, o))
        return test(*t)

    def __eq__(self, o):
        t = self._against(o)
        return t is not None and t[0 if self._g else 1]

    def __ne__(self, o):
        return not self == o

    __hash__ = PrincipalIdeal.__hash__

    def __le__(self, o):
        return self._compared(o, lambda one, zero: one or not self._g)

    def __ge__(self, o):
        return self._compared(o, lambda one, zero: zero or bool(self._g))

    def __lt__(self, o):
        return self._compared(o, lambda one, zero: not (zero or self._g))

    def __gt__(self, o):
        return self._compared(o, lambda one, zero: bool(self._g) and not one)

    def __contains__(self, f):
        return f in self._R and (bool(self._g) or not self._R(f))

    def reduce(self, f):
        """The remainder of f: 0 modulo (1), f modulo (0).

        EXAMPLES::

            sage: x, y = QQ['x,y'].gens(); ideal(x/y).reduce(1/x)
            0
        """
        f = self._R(f)
        return f - f if self._g else f
