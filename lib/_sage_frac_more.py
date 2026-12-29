"""Fraction-field work loaded on first use rather than at Sage's start:
partial fraction decomposition in a univariate fraction field
(FractionFieldElement.partial_fraction_decomposition) and the hash of a
multivariate fraction (MFraction.__hash__) and its normal form (MFraction's
reduction), as Sage; and what the polynomial rings ask for rarely: inverses
modulo a polynomial over Z/n, a modulus given by a constant or a list, and the
common ring of an evaluation's values and of two lists of variables, and the
order of polynomials in several variables; the ring where the elements of two
quotients of R[x] meet, the ideals of a field, the roots of a polynomial
for its fractional powers, and the value of a constant polynomial or fraction."""

import math as _math
from fractions import Fraction as _F

from _sage_frac import FractionFieldElement, PrincipalIdeal, QuotientRing_, _over_zz, _inverse_mod, _sa
from _sage_poly import _RING_ELEMENTS


def partial_fraction_decomposition(self):
    R = self._num.parent()
    n, d = self._num, self._den
    if _over_zz(R):
        q, parts, monic = _pfd_zz(n, d, R)
        if monic:
            return q, parts
        # (division in ZZ[x] by a factor such as 2*x + 7 keeps terms above the
        # factor's degree in the remainders, so the quotient of n by d isn't
        # the polynomial part: that is what the parts leave of the fraction)
        q = self
        for p in parts:
            q = q - p
        return q.numerator(), parts
    if type(d).__name__ == "PolynomialInexact":
        # (what n and d have in common first: a pole that isn't there leaves a rounding error for a part)
        import _sage_rpoly
        n, d = _sage_rpoly.cancelled(n, d)
        if d is not self._den:
            self = FractionFieldElement(n, d)
        f = -(-self)  # (with a monic denominator)
        q, r = f._num._quo_rem(f._den)
        if d.degree() < 2:
            return q, [FractionFieldElement(r, f._den)] if r else []
        # (the factors are those of the denominator as given: a multiple root of (3*y - 1)^3 is lost when 1/27 is rounded)
    else:
        q, r = n.quo_rem(d)
    P = d.parent()
    parts = []
    facs = list(d.factor())
    if type(d).__name__ == "_TowerPolynomial":
        # (3*y is 3 times its factor y: what the factors leave of d goes to the numerator)
        u = d.leading_coefficient()
        for g, e in facs:
            u = u / g.leading_coefficient() ** e
        if u != 1:
            r = P([P.base_ring()(c / u) for c in r.list()])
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
    if abs(d.content()) != 1:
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
        a = ((r % pk) * R(inv)) % pk
        parts += _by_powers(a, g, e, lambda c, den: FractionFieldElement(c, den))
    return q, parts, all(g.leading_coefficient() == 1 for g, _ in facs)


def symbolic_denominators(coefficients):
    """Common denominator and exact cofactors, keyed by denominator."""
    sa = _sa()
    ds = {}
    for c in coefficients:
        if c.is_numeric() and c._s.startswith(("f", "d", "m")):
            value = c.pyobject()
            if value != value:
                raise ValueError("a NaN coefficient has no common denominator")
        d = c.denominator()
        ds[d._s] = d
    one = sa.SR(1)
    ds.pop(one._s, None)
    if not ds:
        return one, {}
    # Treat nonpolynomial subexpressions as independent indeterminates.
    from _sage_expr import _py_number
    from _sage_mpoly import _exact_div
    atoms = {}

    def polynomial(t, ring=None):
        op = t._op()
        if op[0] == "rational":
            return None if ring is None else ring(_py_number(t._s))
        if op[0] in ("add", "mul"):
            terms = iter(t.operands())
            value = polynomial(next(terms), ring)
            for term in terms:
                v = polynomial(term, ring)
                if ring is not None:
                    value = value + v if op[0] == "add" else value * v
            return value
        if op[0] == "pow":
            k = _py_number(op[2])
            if isinstance(k, int) and k >= 0:
                base = polynomial(t.operands()[0], ring)
                return base ** k if ring is not None else None
        if ring is None:
            atoms[t._s] = t
        else:
            return generators[t._s]

    for d in ds.values():
        polynomial(d)
    if not atoms:
        import math
        common = math.lcm(*(int(sa.ZZ(d)) for d in ds.values()))
        return sa.SR(common), {k: sa.SR(common // int(sa.ZZ(d))) for k, d in ds.items()}

    R = sa.PolynomialRing(sa.QQ, len(atoms), names="d")
    generators = dict(zip(atoms, R.gens()))
    factors = {key: polynomial(d, R) for key, d in ds.items()}

    def restore(p):
        return sa.SR(p(*atoms.values()))

    common, value = R.change_ring(sa.ZZ).one(), one
    for key, f in factors.items():
        p = f.numerator()
        if p._leading()[1] < 0:
            p = -p
        # Proportional sums use the last sum as the common denominator.
        if len(p._d) > 1 and p * common._leading()[1] == common * p._leading()[1]:
            common = p
        else:
            extra = _exact_div(p, common.gcd(p))
            common *= extra
            if common != p:
                value *= restore(extra)
                continue
        value = restore(p) if f.denominator() != 1 else (ds[key] if p == f.numerator() else -ds[key])
    return value, {key: restore(_exact_div(R(common), f)) for key, f in factors.items()}


def _hash_terms(f):
    """The coefficients of a polynomial in one or more variables by monomial, the variables sorted by name."""
    if type(f).__name__ == "MPolynomial":
        names, out = f._ring._names, f._ring._dom._out
        return {tuple(sorted((names[i], e) for i, e in enumerate(m) if e)): out(c) for m, c in f._d.items()}
    n = f.parent()._name
    return {((n, i),) if i else (): c for i, c in enumerate(f._c) if c}


def _inexact(v):
    return isinstance(v, (float, complex)) or type(v).__name__ in ("RealNumberMP", "_RealLiteralMP", "RealDoubleElement",
                                                                   "ComplexNumberMP", "ComplexDoubleElement")


def _exact_real(v):
    """The rational value of a real number, or of a complex one with imaginary part 0, in the range of a double;
    None for any other."""
    if isinstance(v, complex) or type(v).__name__.startswith("Complex"):
        z = complex(v)
        if z.imag or z.imag != z.imag or type(v).__name__ == "ComplexNumberMP" and v.imag() != 0:
            return None
        v = v.real() if callable(v.real) else v.real
    f = float(v)
    if f != f or f in (float("inf"), float("-inf")) or not f and v:
        return None
    return _F(_sa()._real_qq(v))


def _exact_values(terms):
    """The dictionaries of terms with real coefficients made rational; as they are if one of these isn't real."""
    out = []
    for t in terms:
        if not any(_inexact(v) for v in t.values()):
            out.append(t)
            continue
        t = {m: _exact_real(v) if _inexact(v) else v for m, v in t.items()}
        if None in t.values():
            return terms
        out.append(t)
    return out


def exact_fraction(n, d):
    """The fraction n/d of polynomials over a real or complex field as one over QQ in lowest terms, by the exact
    values of the coefficients: two lists of them; None if one isn't real, or is outside the doubles' range.

    EXAMPLES::

        sage: from _sage_frac_more import exact_fraction  # sagebrush only
        sage: r = RR['r'].gen(); exact_fraction(2*r^2 - 2, 4*r - 4), exact_fraction(1/2*r, r + I)  # sagebrush only
        (([2, 2], [4]), None)
        sage: exact_fraction(r^3 + r, 2*r^2)  # sagebrush only
        ([1, 0, 1], [0, 2])
    """
    cs = [[_exact_real(c) for c in f._c] for f in (n, d)]
    if any(None in c for c in cs):
        return None
    k = min(next(i for i, c in enumerate(t) if c) for t in cs)
    m = 1
    for t in cs:
        for c in t:
            m = _math.lcm(m, c.denominator)
    a, b = ([c.numerator * (m // c.denominator) for c in t[k:]] for t in cs)
    # (one of them has a constant term now, so a single term has no factor in common with the other)
    if len(a) > 1 and len(b) > 1 and all(sum(c != 0 for c in t) > 1 for t in (a, b)):
        from _sagebrush_lib import poly
        g = poly.gcd(a, b)
        if len(g) > 1:
            c = _math.gcd(*g)
            g = [v // c for v in g]
            a, b = _quotient_exact(a, g), _quotient_exact(b, g)
    return a, b


def _quotient_exact(f, g):
    """The coefficients of f/g for a primitive polynomial g over ZZ that divides f."""
    f, q = list(f), [0] * (len(f) - len(g) + 1)
    for i in reversed(range(len(q))):
        c = q[i] = f[i + len(g) - 1] // g[-1]
        if c:
            for j, v in enumerate(g):
                f[i + j] -= c * v
    return q


def _ratio_hash(v):
    """The hash of a coefficient over a nonconstant denominator: of a real number by its value, whatever its parent;
    of the others in a fraction with a complex coefficient by their first digits, which rounding leaves alone."""
    if hasattr(v, "_is_rational") and v._is_rational():
        v = v._c[0]
    elif type(v).__name__.startswith("IntegerMod"):
        # (a residue as its integer 0, ..., n - 1: x/y over ZZ and over GF(5) are equal)
        v = int(v)
    elif type(v).__name__ == "FiniteFieldElement" and v.is_in_prime_field():
        v = int(v._c[0])
    elif type(v).__name__ == "Expression" and v.is_numeric():
        # (x/y over ZZ and over SR are equal here)
        from _sage_expr import _py_number
        v = _py_number(v._s) if v._s.startswith("n") else complex(v)
    if isinstance(v, (int, _F)) or type(v).__name__ in ("Integer", "Rational"):
        return hash(_F(v))
    if isinstance(v, complex) and not v.imag:
        v = v.real
    if type(v) is float and v - v == 0:
        return hash(_F(v))
    if _inexact(v):
        v = complex(v)
        return hash("%.10e %.10e" % (v.real + 0.0, v.imag + 0.0))
    return hash(v)


def inexact_fraction_hash(n, d):
    """The hash of the fraction n/d over a real field, by its exact value (1/(3*y) and RR(1/3)/y are equal by rounding
    only, and two keys, as in Sage); None where exact_fraction has none."""
    exact = exact_fraction(n, d)
    if exact is None:
        return None
    a, b = exact
    if len(b) == 1:
        return hash(n.parent()([_F(v, b[0]) for v in a]))
    name = n.parent()._name
    return fraction_hash(n, d, [{((name, i),) if i else (): c for i, c in enumerate(t) if c} for t in exact])


def fraction_hash(n, d, terms=None):
    """One hash for equal fractions, whatever ring (one or more variables, ZZ, QQ or RR) and whatever unit n and d,
    which have no common factor, carry: both are divided by the coefficient of the denominator's last monomial."""
    from _sage_poly import poly_hash
    a, b = terms or _exact_values((_hash_terms(n), _hash_terms(d)))
    c = b[max(b, key=lambda m: (sum(e for _, e in m), m))]
    if c != 1:
        if isinstance(c, (int, _F)) or type(c).__name__ in ("Integer", "Rational"):
            c = _F(c)
        try:
            a, b = ({m: v / c for m, v in t.items()} for t in (a, b))
        except (TypeError, ArithmeticError, NotImplementedError):
            # (coefficients that cannot be divided: units may differ, the monomials do not)
            return hash((frozenset(a), frozenset(b)))
    if list(b) == [()]:
        # (as Sage: hash(F(x)) == hash(x))
        if c == 1:
            return hash(n)
        if list(a) == [()] and type(a[()]) is _F:
            # (a rational constant hashes as the equal Rational: F(1)/F(2) == 1/2)
            return hash(_sa().Rational(a[()]))
        return poly_hash(a)
    return hash(tuple(frozenset((m, _ratio_hash(v)) for m, v in t.items()) for t in (a, b)))


def mfraction_hash(self):
    n, d = self._num, self._den
    R = n._ring
    if not n:
        return hash(n)
    if R._base is _sa().SR:
        if d == 1:
            return hash(n)
        # An exact polynomial quotient must share the polynomial's hash.
        # Other presentations may have arbitrary common factors.
        from _sage_mpoly import _exact_div
        if not R._order.is_global():
            P = _sa().PolynomialRing(R._base, R._names, order="degrevlex")
            n, d = P(n), P(d)
        q = _exact_div(n, d)
        return hash(q) if q is not None else 0
    return fraction_hash(n, d)


def mfraction_reduce(num, den):
    from _sage_mpoly import _exact_div, _flat_element, _flat_ring, _gcd_shown, _is_poly_ring, _ring_kind, _unflat_element
    ring = num._ring
    # rewritten from public sources: Sage 10.10 printed answers
    if ring._base is _sa().SR:
        return num, den
    if not num._d:
        # (over RR and RealField(p) a zero over a single term keeps its denominator: 0*x/y is no integer, as in Sage; any
        # other is a number, as x/(x + 1) - x/(x + 1) is)
        keep = _ring_kind(ring._base) == "real" and ring._base is not _sa().RDF and len(den._d) == 1 and not den.is_constant()
        return num, den if keep else ring.one()
    if den == 1:
        return num, den
    if _is_poly_ring(ring._base):
        # (over QQ[t] and the like t is one more variable: (x + 1/t*y)/y is (t*x + y)/(t*y))
        flat = _flat_ring(ring)
        return tuple(_unflat_element(f, ring) for f in mfraction_reduce(_flat_element(num, flat), _flat_element(den, flat)))
    # (a real or complex field: rounded remainders have no gcd, x*y/(2.0*x) stays)
    common = ring.one() if _ring_kind(ring._base) in ("real", "complex") else _gcd_shown(num, den)
    exact = ring._base is _sa().ZZ
    if not exact and common.is_constant():
        common = ring.one()
    if common != 1:
        num, den = _exact_div(num, common), _exact_div(den, common)
        if num is None or den is None:
            raise ArithmeticError("polynomial gcd did not divide both terms")
    # rewritten from public sources: Sage 10.10 printed answers. Signs and,
    # over a field, constants stay as written: u/(-v), 2*u/(4*v). A common
    # factor is taken out as gcd() prints it, over QQ with whole
    # coefficients without a common divisor: ((3*v+1)*u)/((3*v+1)*v) is
    # u/v, not 3*u/(3*v). Only a constant denominator is made 1.
    if not exact and den.is_constant():
        return _times_constant(num, ring._dom._inv(den._leading()[1])), ring.one()
    if exact and den == -1:
        return -num, ring.one()
    return num, den


def _times_constant(f, c):
    mul = f._ring._dom._mul
    return f._new({e: mul(x, c) for e, x in f._d.items()})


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
        for (d, c), (e, h) in zip(a, b):
            if d != e or c != h:
                if type(c).__name__ == type(h).__name__ == "FractionFieldElement":
                    # (over GF(5)(s) by the products, which is not that field's own order, as Sage)
                    a, b = (d, c._num * h._den), (e, h._num * c._den)
                break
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
    from _sage_mpoly import MPolynomial, _common_base, _is_fraction, _nested, _over_base, _ring_kind, _univariate_ring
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
    if C is not None and not apart and {*names, y} & set(getattr(C, "variable_names", tuple)()) and _ring_kind(C.base_ring()) in ("real", "complex"):
        C = None  # (o is nested too, over variables of t: no ring over the real numbers has x twice)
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


def _merged(a, b):
    """The one order of the variables in which both lists a and b are in theirs; None if there is none, or two.

    EXAMPLES::

        sage: from _sage_frac_more import _merged  # sagebrush only
        sage: _merged("st", "us"), _merged("st", "tu"), _merged("st", "ut"), _merged("st", "ts")  # sagebrush only
        (['u', 's', 't'], ['s', 't', 'u'], None, None)
    """
    a, b, out = list(a), list(b), []
    while a and b:
        if a[0] == b[0]:
            out.append(a.pop(0))
            del b[0]
        elif (a[0] in b) == (b[0] in a):
            return None
        else:
            out.append((b if a[0] in b else a).pop(0))
    return out + a + b


def _tower_order(P):
    """The variables of a ring of polynomials, those of its coefficients first; None for deeper towers."""
    from _sage_mpoly import _nested, _is_fraction
    A = getattr(P, "_inner", None)
    own = [str(v) for v in P.variable_names()] if hasattr(P, "variable_names") else [str(P.variable_name())]
    if A is None:
        return None if _nested(P.base_ring()) else own
    return None if hasattr(A, "_inner") or _nested(A.base_ring()) else [str(v) for v in A.variable_names()] + own


def _ordered_meet(t, o, equal=False):
    """(t, o) in a common parent for a nested polynomial t of A[y] and a polynomial o, by the order of the variables:
    t of QQ[s][t] and u of QQ[u,s] meet in QQ[u,s][t], s of QQ[s,t] is in QQ[s,u][t].  None if there is no such ring,
    or none with two levels; for equal both in the variables of all levels then.

    EXAMPLES::

        sage: t = QQ['s']['t'].gen(); u = QQ['u,s'].gen(0); M = QQ['s,u']['t']; s = QQ['s,t'].gen(0)
        sage: (t + u)*t, parent(t + u), s*M.gen() + 1, M.gen() == QQ['s,t'].gen(1)
        (t^2 + u*t, Univariate Polynomial Ring in t over Multivariate Polynomial Ring in u, s over Rational Field, s*t + 1, True)
        sage: QQ['t']['u'].gen() == t, QQ['t']['u'](QQ['t'].gen()) == t
        (False, True)
    """
    from _sage_mpoly import MPolynomial, _common_base, _univariate_ring
    from _sage_poly import PolynomialRing
    from _sage_tower import ring
    if not isinstance(o, MPolynomial) and _univariate_ring(o) is None:
        return None
    R, S = t.parent(), o.parent()
    if R._symbolic or getattr(S, "_symbolic", False):
        return None
    A, y = R._inner, R._name
    mine, own = _tower_order(R), _tower_order(S)
    if not mine or not own or len(set(mine)) < len(mine) or len(set(own)) < len(own):
        return None
    D = getattr(S, "_inner", None)
    if D is not None and set(mine) <= set(own[:-1]):
        m = _ordered_meet(o, t, equal)
        return m and m[::-1]
    try:
        C = _common_base(A.base_ring(), (S if D is None else D).base_ring())
    except NotImplementedError:
        C = None
    if C is None:
        return None
    field = R._field or getattr(S, "_field", False)
    names = _merged(mine, own)
    if len(mine) > 2 and (D is not None or C == A.base_ring()) and (D is None and set(own) < set(mine) or names is not None and set(own) <= set(mine[:-1])):
        names, inner = mine, mine[:-1]
    elif names is None:
        return None
    elif D is None and y not in own or D is not None and S._name == y:
        inner = names[:-1]
        if names[-1] != y or D is not None and not (len(inner) == 1 or len(A.variable_names()) > 1 or len(D.variable_names()) > 1):
            inner = None
    elif D is None and not field and len(own) > 1:
        F = PolynomialRing(C, names)
        return F(t), F(o)
    else:
        inner = None
    if inner is not None:
        B = PolynomialRing(C, inner if len(inner) > 1 else inner[0])
        T = ring(B.fraction_field() if field else B, y)
        return T(t), T(o) if y in own else T([T._base(B(o))])
    if not equal:
        return None
    F = PolynomialRing(C, names)

    def flat(f):
        if type(f).__name__ != "_TowerPolynomial":
            return F(f), F(1)
        g, d = f._clear_denominators()
        return g._flatten(F), F(d)
    (a, d), (b, e) = flat(t), flat(o)
    return a * e, b * d


def _by_names(a, b, rounded=False):
    """(a, b) in a common parent for two polynomials or fractions of which one is over a ring with variables of its
    own, by the names of the variables; None if there is none.  This is the last step, for operands that no rule
    above has a ring for.  It is the ring of one of them if that has all the variables, and in its fractions those
    of the other's; else the one over the fractions in the variables that either has there, in all the others.
    (A fraction in the first variables alone has them there, beside a polynomial.)
    None if the two have no variable in common, or if their orders do not fix one of all of them (_merge_names).
    Over real and complex fields only where rounded is True.

    EXAMPLES::

        sage: s, x, y, z = QQ['s,x,y,z'].gens(); X, Y = QQ['s']['x,y'].gens(); h = QQ['s,x'].gen(1)
        sage: f = 1/X + z; f*z, f - z, f + X - s, (f/(z + 1) - 1/X).parent().ring() is f.parent()
        (z^2 + 1/x*z, 1/x, z + (-s*x + x^2 + 1)/x, True)
        sage: g = 1/h + Y; g - 1/X, g + z, (g + z).parent()
        (y, y + z + 1/x, Multivariate Polynomial Ring in y, z over Fraction Field of Multivariate Polynomial Ring in s, x over Rational Field)
        sage: P = Frac(QQ['s'])['x,y'].gens(); N = QQ['s','x']['y','z']; P[0] + N.gen(0) - N(N.base_ring().gen(1)) - P[1]
        0
        sage: t = QQ['s']['x'].gen(); y/t, 1/t + 1/x, (1/t - y)*t
        (y/x, 2/x, -x*y + 1)
    """
    from _sage_mpoly import MPolynomial, _exact_div, _is_fraction, _nested, _own_names, _univariate_ring
    parts = []
    for v in (a, b):
        n = v.numerator() if _is_fraction(v) else v
        parts.append(n._ring if isinstance(n, MPolynomial) else _univariate_ring(n))
    R, S = parts
    if R is None or S is None:
        return None
    known = R.__dict__.setdefault("_by_names", {})
    key = id(S), _is_fraction(a), _is_fraction(b), rounded
    if key not in known or known[key][0] is not S:
        if len(known) >= 8:
            known.clear()
        known[key] = S, _named_ring(R, S, *key[1:])
    known = known[key][1]
    if known is None:
        return None
    T, G, place, whole = known
    one = G.one()

    def flat(v):
        """(n, d) in G with v = n/d."""
        if _is_fraction(v):
            (n, d), (m, e) = flat(v.numerator()), flat(v.denominator())
            return n * e, d * m
        S = v._ring if isinstance(v, MPolynomial) else _univariate_ring(v)
        at, k = [place[n] for n in _own_names(S)], len(place)
        terms = []
        for e, c in v.dict().items() if hasattr(v, "dict") else ((i, c) for i, c in enumerate(v.list()) if c):
            t = [0] * k
            for i, j in zip(at, e if hasattr(e, "__len__") else (e,)):
                t[i] = int(j)
            terms.append((tuple(t), c))
        C = G.base_ring()
        if not _nested(S.base_ring()):
            return G({t: C(c) for t, c in terms}), one
        terms = [(t, flat(c)) for t, c in terms]
        L = one
        for t, (n, d) in terms:
            if d != one and d != L:
                L = L.lcm(d)
        r = {}
        for t, (n, d) in terms:
            for e, c in (n if d == L else n * _exact_div(L, d)).dict().items():
                e = tuple(i + j for i, j in zip(e, t))
                r[e] = r[e] + c if e in r else c
        return G(r), L

    def made(P, t):
        """The polynomial in P with the terms t, {exponents in G: number}."""
        at, B = [place[n] for n in _own_names(P)], P.base_ring()
        p, groups = _nested(B), {}
        for e, c in t.items():
            groups.setdefault(tuple(e[i] for i in at), {})[tuple(0 if i in at else k for i, k in enumerate(e))] = c
        groups = {e: B(made(p[0], g)) if p else B(next(iter(g.values()))) for e, g in groups.items()}
        if isinstance(P, type(G)):
            return P(groups)
        return P([groups.get((i,), B(0)) for i in range(max(groups, default=(-1,))[0] + 1)])

    r = []
    for v, P in zip((a, b), parts):
        if P is T and _is_fraction(v) != whole:
            r.append(v)  # (as it is)
            continue
        if P is T and not whole:
            r.append(T.fraction_field()(v, T(1)))
            continue
        n, d = flat(v)
        n, d = made(T, n.dict()), None if d == one else made(T, d.dict())
        if whole:
            r.append(n if d is None else n * T(1 / T.base_ring()(d.constant_coefficient() if hasattr(d, "constant_coefficient") else d[0])))
        else:
            r.append(T.fraction_field()(n, T(1) if d is None else d))
    return tuple(r)


def _named_ring(R, S, left, right, rounded=False):
    """For _by_names the ring of the result for operands over R and S (fractions when left, right), the ring of all the
    variables over its numbers, their places there, and whether the operands are in that ring, not in its fraction
    field; None if there is none."""
    from _sage_mpoly import _common_base, _float_base, _nested, _own_names, _ring_kind
    from _sage_poly import PolynomialRing
    rings = []
    for P in (R, S):
        if getattr(P, "_symbolic", False):
            return None
        # its variables, the innermost first, how many of them are in fractions, and its ring of numbers
        names, inner, B = _own_names(P), 0, P.base_ring()
        p = _nested(B)
        while p:
            more = _own_names(p[0])
            names, inner, B = tuple(more) + tuple(names), inner + len(more) if inner or p[1] else 0, p[0].base_ring()
            p = _nested(B)
        if len(set(names)) < len(names):
            return None
        rings.append((P, tuple(names), set(names[:inner]), B))
    (R, own, low, A), (S, names, under, B) = rings
    if not _nested(R.base_ring()) and not _nested(S.base_ring()) or not set(own) & set(names):
        return None
    both = _merge_names(own, names)
    if both is None:
        return None
    both = list(both)
    try:
        C = _common_base(A, B)
    except NotImplementedError:
        return None
    if C is not None and rounded and _ring_kind(C) in ("real", "complex"):
        C = _float_base(A, B, C, own, names)
    elif C is None or not getattr(C, "is_exact", bool)() or not C.is_integral_domain():
        return None
    low = low | under
    if left != right:
        n = own if left else names
        if len(n) < len(both) and both[:len(n)] == list(n):
            low = low | set(n)  # (1/x of QQ[s][x] beside y of QQ[s, x, y] is in QQ(s, x), as in Sage)
    pick = lambda names: names if len(names) > 1 else names[0]
    order = rings if left or not right else rings[::-1]
    T = next((P for P, n, k, D in order if D == C and len(n) == len(both) and low <= k), None)
    if T is None:
        outer = [v for v in both if v not in low]
        T = PolynomialRing(C, pick([v for v in both if v in low] or both))
        if low and outer:
            T = PolynomialRing(T.fraction_field(), pick(outer))
    top, field = set(_own_names(T)), _nested(T.base_ring())
    field = field and field[1]
    # (a fraction in the variables of the coefficients alone is one, another is in the fraction field, as in Sage)
    whole = field and all(not f or not top & set(n) for f, (P, n, k, D) in ((left, rings[0]), (right, rings[1]))) or not (
        left or right or low and not field)
    return T, PolynomialRing(C, both), {v: i for i, v in enumerate(both)}, bool(whole)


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


def _not_a_power(q):
    return ValueError("not a %d%s power" % (q, "th" if q % 100 in (11, 12, 13) else {1: "st", 2: "nd", 3: "rd"}.get(q % 10, "th")))


def _polynomial_root(f, q):
    """The q-th root of a polynomial over ZZ or QQ (its own nth_root over
    another ring), ValueError when it is not a q-th power.

    EXAMPLES::

        sage: from _sage_frac_more import _polynomial_root  # sagebrush only
        sage: R.<x> = QQ[]; _polynomial_root(4*x^2 + 8*x + 4, 2)  # sagebrush only
        2*x + 2
    """
    from _sage_poly import Polynomial
    if not isinstance(f, Polynomial) or not f:
        return f.nth_root(q) if f else f
    QQ = _sa().QQ
    # (cheap refusals first: the degree and the valuation of a q-th power)
    c = f.list()
    low = next(i for i, x in enumerate(c) if x)
    if (len(c) - 1) % q or low % q:
        raise _not_a_power(q)
    a = QQ(c[low])
    if abs(a) != 1 and q > max(abs(a.numerator()), a.denominator()).bit_length():
        raise _not_a_power(q)
    try:
        root = a.nth_root(q)
    except ValueError:
        raise _not_a_power(q) from None
    P = f.parent().change_ring(QQ)
    g = P(1)
    if len(c) - 1 > low:
        # (x^low apart: the decomposition of a high power of x is slow)
        for p, e in P(c[low:]).squarefree_decomposition():
            if e % q:
                raise _not_a_power(q)
            g *= p ** (e // q)
    # (f is the unit c/g^q times g^q.  The lowest coefficient of the root is
    # the root of f's, the positive one of two, as Sage; its q-th power has
    # f's lowest coefficient, so it is f)
    return f.parent()([0] * (low // q) + (g * (root / g[0])).list())


def _constant_value(R, x, lift=False):
    """What ZZ(x) or QQ(x) converts in place of x, an element of one of
    _RING_ELEMENTS: the value of a constant polynomial or fraction, the lift
    of a residue into ZZ (into QQ only when lift is true, for a coefficient:
    QQ(GF(5)(4)) is refused by ruling), an element of GF(q) into ZZ only;
    Sage's TypeError where there is none."""
    name = type(x).__name__
    if name.startswith("IntegerMod"):
        if R._field and not lift:
            raise TypeError("unable to convert %s to a rational" % (x,))
        return int(x._v)
    if name == "FiniteFieldElement":
        if R._field:
            raise TypeError("unable to convert %s to a rational" % (x,))
        c = list(x._c)
        if any(c[1:]):
            raise TypeError("not in prime subfield")
        return int(c[0]) if c else 0
    if name == "FractionFieldElement" and x._den.degree() > 0 and type(x._den).__name__ in ("_TowerPolynomial", "PolynomialInexact"):
        # (nothing is cancelled over rounded numbers: 0.5*y/y)
        from _parents import _layer
        kind, c = _layer(x)
        if kind == "constant":
            return _constant_value(R, c, lift) if type(c).__name__ in _RING_ELEMENTS else R(c)
    if name in ("FractionFieldElement", "MFraction"):
        n, d = x._num, x._den
        for f in (d, n):
            if (f.degree() if not hasattr(f, "is_constant") else 0 if f.is_constant() else 1) > 0:
                raise TypeError("%s is not a constant polynomial" % (f,))
        n, d = (f.constant_coefficient() if hasattr(f, "is_constant") else f[0] for f in (n, d))
        c = n / d if type(d).__name__ in _RING_ELEMENTS else _sa().QQ(n) / _sa().QQ(d)
        return _constant_value(R, c, lift and name == "MFraction") if type(c).__name__ in _RING_ELEMENTS else c
    if name == "MPolynomial":
        if not x.is_constant():
            raise TypeError("%s is not a constant polynomial" % (x,))
        c = x.constant_coefficient()
    elif x.degree() > 0:
        raise TypeError("%s is not a constant polynomial" % (x,))
    else:
        c = x[0]
    return _constant_value(R, c, lift) if type(c).__name__ in _RING_ELEMENTS else c


# ------------------------------------------------------------------ powers and inverses modulo a polynomial

def polynomial_power_mod(a, k, m):
    """a^k modulo m in the common ring of a and m, one of them a polynomial in
    one variable, for power_mod; None where that ring is another kind.

    EXAMPLES::

        sage: x = polygen(QQ); power_mod(x + 1, 5, x^2 + 1), power_mod(x, 0, 2*x)  # indirect doctest
        (-4*x - 4, 1)
        sage: u = polygen(AA, 'u'); power_mod(u, -1, QQ['u'].gen()^2 + 1/2)
        -2*u
        sage: power_mod(u^0*3, 1, 7*u^0), power_mod(u^0*3, 1, u + 1), pow(u^0*3, 1, 7*u^0)
        (0, 3, 3)
    """
    import sage_all as sa
    if not m:
        raise ZeroDivisionError("modulus must be nonzero")
    R = (a + m).parent() if a is not m else a.parent()
    one = R(1)
    if type(one).__name__ not in sa._UNIVARIATE:
        return None
    trivial = m == 1  # (before it is converted: 7 is 1 over GF(9), and a^0 is 1 there)
    a, m = R(a), R(m)
    if not m:
        raise ZeroDivisionError("modulus must be nonzero")
    if trivial:
        return R(0)
    if type(one).__name__ == "Polynomial_ff":
        pow(one, 1, m)  # (a leading coefficient that is no unit: refused for every exponent)
    k = int(sa.Integer(k))
    if k < 0:
        a, k = a.inverse_mod(m), -k
    if k > 1:
        from _sage_nt_more import _admit_power_mod
        a = a % m
        if type(one).__name__ != "PolynomialInexact":
            _admit_power_mod(a, k, m)  # (the memory the powers can take)
    elif k and type(one).__name__ == "Polynomial_ff":
        a = a % m  # (pow(a, 1, m) of a constant a over AA is a itself)
    if type(one).__name__ not in ("Polynomial", "PolynomialInexact"):
        return pow(a, k, m) if k else one
    r, a = one, a % m
    while k:
        if k & 1:
            r = r * a % m
        k >>= 1
        if k:
            a = a * a % m
    return r


def polynomial_inverse_mod(self, m):
    """Polynomial.inverse_mod, over QQ and ZZ."""
    from math import gcd
    import sage_all as sa
    R = self._ring
    try:
        # (a list is refused: Sage gives 0 for [1, 0, 1])
        P = getattr(m, "_ring", R)
        if isinstance(m, (list, tuple)) or P is not R and (type(m).__name__ not in sa._UNIVARIATE or type(m).__name__ == "PolynomialInexact" or P._name != R._name):
            raise TypeError
        m = R(m if P is R else [R._base(c) for c in m.list()])
    except (TypeError, ValueError):
        raise TypeError("Could not find a mapping of the passed element to this ring.") from None
    refusal = ArithmeticError("element is non-invertible")
    if not _over_zz(R):
        if self.degree() == 0 and not m:
            return R(1 / _F(self[0]))
        g, s, t = self.xgcd(m)
        if g.degree() != 0:
            raise refusal
        return s % m if m.degree() else R(0)
    if len(self._c) == 1 and abs(self._c[0]) == 1:
        return self
    if not self or not m:
        if len(m._c) == 1 and abs(m._c[0]) == 1:
            return R(0)
        raise refusal
    from _sage_poly import PolynomialRing, QQ
    name = R.variable_name()
    if m.degree() == 0:
        n = abs(m._c[0])
        if n == 1:
            return R(0)
        from _sage_nt_more import _poly_inverse_mod_integer
        try:
            return _poly_inverse_mod_integer(self, n)
        except ZeroDivisionError:
            raise refusal from None  # (a constant that is no unit)
    S = PolynomialRing(QQ, name, _internal=True)
    g, s, t = S(self).xgcd(S(m))
    if g.degree() != 0:
        raise refusal
    s = s % S(m)
    d = 1
    for c in s._c:
        c = _F(c).denominator
        d = d * c // gcd(d, c)
    if d == 1 and not (R(s) * self - 1) % m:
        return R(s)
    # (modulo a prime p that doesn't divide m's leading coefficient the reduced
    # inverse is unique: there is none if p divides the denominator of s.  For
    # the others there is one unless self and m have a factor in common modulo p)
    lc = abs(m._c[-1])
    e = gcd(d, lc)
    while e > 1:
        d //= e
        e = gcd(d, lc)
    if d > 1:
        raise refusal
    for p, _ in sa.factor(sa.ZZ(lc)):
        T = PolynomialRing(sa.GF(p), name)
        if T(self).gcd(T(m)).degree() != 0:
            raise refusal
    if self.degree() == 0:
        k = abs(self._c[0])
        if all(c % k == 0 for c in m._c[1:]):
            # (m is a unit c modulo k: 1 - m/c is a multiple of k)
            return R([c // self._c[0] for c in (1 - m * pow(m._c[0], -1, k))._c])
    # (another lift of the inverse over QQ, by a multiple of m, where one is found)
    from _sage_nt_more import _poly_inverse_mod
    return _poly_inverse_mod(self, m)


def _nested_text(B, terms, latex=False, single=False):
    """A polynomial in several variables over a ring B with variables of its own, from its (monomial, coefficient)
    pairs, as Sage prints it.  `single`: LaTeX of a polynomial in one variable, where 2 s has no parentheses.

    EXAMPLES::

        sage: s = QQ['s'].gen(); t, u = QQ['s']['t,u'].gens(); t - 1, -t, (1 - s)*t - s*u - s
        (t - 1, -t, (-s + 1)*t + (-s)*u - s)
        sage: a, b = Frac(QQ['s'])['t,u'].gens(); a - b/s, a*(s + 1)/(2*s) - s^2, latex(a - b/s)
        (t - 1/s*u, (s + 1)/(2*s)*t + (-s^2), t + \\left(\\frac{-1}{s}\\right) u)
    """
    k = B.ring().base_ring() if type(B).__name__ == "_FractionField" else None
    # (the fractions over QQ and GF(p) have a form of their own there: integers, (s + 1)/(2*s))
    cleared = k is not None and (k is _sa().QQ or type(k).__name__ == "IntegerModRing_")
    if latex:
        text, times = (lambda c: str(_sa().latex(c))), " "
    else:
        text, times = _cleared_text if cleared else repr, "*"
    residues = getattr(B, "characteristic", int)() and (latex or not cleared)  # (4 is -1 over GF(5))
    out = ""
    for m, c in terms:
        t, neg = text(c), False
        if not m:
            neg = t.startswith("-")
            t = t[neg:]
        elif t == "1" or t.startswith("1.") and c == 1:
            t = m
        elif (t == "-1" or (residues or t.startswith("-1.")) and c == -1) and not (single and residues):
            t, neg = m, True
        elif cleared or single:
            neg = t.startswith("-") and not (latex and ("+" in t or "-" in t[1:]))
            t = t[neg:]
            t = ("\\left(%s\\right)" % t if latex and ("+" in t or "-" in t) else t) + times + m
        elif "+" in t or "-" in t or latex and " " in t:
            t = ("\\left(%s\\right) " if latex else "(%s)*") % t + m
        else:
            t += times + m
        out += (" - " if neg else " + ") + t if out else "-" * neg + t
    return out


def _cleared_text(c):
    """The fraction c over QQ or GF(p) with integers for coefficients, as Sage's multivariate polynomials print it:
    a numerator or denominator that is not a number or a variable has parentheses."""
    from math import gcd, lcm
    n, d = c.numerator(), c.denominator()
    R = n.parent()
    if R.base_ring() is _sa().QQ:
        cs = [x for f in (n, d) for x in f.coefficients()]
        k = lcm(*(int(x.denominator()) for x in cs))
        k = _sa().QQ(k) / gcd(*(int(x.numerator()) * (k // int(x.denominator())) for x in cs))
        if k != 1:
            n, d = n * k, d * k
    else:
        p = R.characteristic()
        Q = R.change_ring(_sa().ZZ)
        signed = lambda x: int(x) - p if 2 * int(x) > p else int(x)
        n, d = (Q([signed(x) for x in f.list()] if hasattr(f, "list") else {e: signed(x) for e, x in f.dict().items()}) for f in (n, d))
    n, d = (t if t.lstrip("-").isdigit() or t in R.variable_names() else "(%s)" % t for t in (str(n), str(d)))
    return n if d == "1" else n + "/" + d
