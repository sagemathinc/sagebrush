"""Mixed operands of power and Laurent series: the common coefficient ring.

A series meets another series, a polynomial in the series variable or a
number over the common ring of the two coefficient rings.  Conversion (R(f))
is more liberal and must not decide it: x over QQ plus x over RR was over
QQ, and x times the y of QQ['y'] was x^2.

(In its own module, imported at the first such operation.)
"""

import cmath
from math import gcd, isqrt, lcm

import _parents
import _sage_series as _s

_POLY_RINGS = ("PolynomialRing_", "MPolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact", "PolynomialRing_padic_",
               "_PolynomialRingOverRing")
_REAL = ("_RealField", "RealField_", "RealDoubleField_")
_INEXACT = _REAL + ("ComplexField_", "ComplexDoubleField_")


class Undecided(Exception):
    """No rule here for these rings: the caller converts, as for any other."""


def _is_poly_ring(P):
    return type(P).__name__ in _POLY_RINGS


def _is_fraction_field(P):
    return type(P).__name__ == "_FractionField"


def _polynomials(P):
    return _is_poly_ring(P) or _is_fraction_field(P)


def _vars(P):
    """The variables of a polynomial ring or its fraction field, or of a ring of series and its
    coefficients, () for other rings."""
    if _s._series_base(P):
        return (P._name,) + _vars(P._base)
    return _s._names(P._R if _is_fraction_field(P) else P) if _polynomials(P) else ()


def _kind(B):
    """What a coefficient ring is, or None."""
    sa, t = _s._sa(), type(B).__name__
    if B is sa.ZZ or B is sa.QQ:
        return "rational"
    if t in _INEXACT:
        return "inexact"
    if B is sa.AA or B is sa.QQbar:
        return "algebraic"
    if _s._number_field(B):
        return "nf"
    if _s._over_number_field(B):
        return "tower"
    if _s._is_padic(B):
        return "padic"
    if _s._finite(B):
        return "finite"
    return None


def _missing(A, B):
    return NotImplementedError("a common ring of %s and %s is not available in sagebrush yet" % (A, B))


# ---- number fields and their embeddings

def _embedded_real(K):
    """Whether the generator of the number field K is embedded as a real number; None when K has no
    embedding."""
    e = getattr(K, "_emb", None)
    if not e:
        return None
    n = getattr(K, "_cyclotomic_order", None)
    if n is not None:
        return n <= 2
    # (the text of the image can be another field's generator, named I or i)
    return "I" not in str(e) if K._embedding_key is None else K._real_embedding()


def _complexified(F):
    """The complex field of the precision of the real field F (F itself if complex)."""
    sa = _s._sa()
    if type(F).__name__ not in _REAL:
        return F
    if F is sa.RR:
        return sa.CC
    return sa.CDF if F is sa.RDF else sa.ComplexField(int(F.precision()))


def _embedding_ring(A, B):
    """The common ring of a number field or AA or QQbar with an inexact field, or of a number field
    with AA or QQbar: None when the number field has no embedding, or a complex one and B is AA."""
    sa = _s._sa()
    if _kind(A) == "inexact" or _kind(B) == "nf":
        A, B = B, A
    if _kind(A) == "nf" and _kind(B) == "inexact":
        from _sage_nf_numeric import meeting_field
        return meeting_field(A, B)
    real = _embedded_real(A) if _kind(A) == "nf" else A is sa.AA
    if real is None:
        return None
    if _kind(B) == "algebraic":
        return B if real or B is sa.QQbar else None
    return B if real else _complexified(B)


def _order(K):
    return getattr(K, "_cyclotomic_order", None)


def _quadratic(K):
    """(a, b, D, e) for a quadratic field K whose generator is embedded as (-b + e sqrt(D))/(2 a),
    e = 1 or -1, sqrt(D) positive or i times a positive number; else None."""
    if K._n != 2 or _embedded_real(K) is None:
        return None
    d = lcm(*[int(t.denominator) for t in K._uf])
    c, b, a = (int(t * d) for t in K._uf)
    D = b * b - 4 * a * c
    e = 1 if (K._embedding_key is None or K._embedding_key[1] == 1) == (a > 0) else -1
    return a, b, D, e


def _generator_image(A, T):
    """The image of the generator of the number field A in the number field T that contains it, both
    embedded in the complex numbers: None when there is none.  Cyclotomic and quadratic fields, and copies
    of a field, have a formula; for others it is the root in T of A's polynomial that is the same number.

    EXAMPLES::

        sage: x = polygen(QQ, 'x'); K.<a> = QuadraticField(2); L.<w> = NumberField(x^4 - 2, embedding=1)
        sage: L(a), a + w, L.has_coerce_map_from(K), K.has_coerce_map_from(L), QuadraticField(3).gen() in L
        (w^2, w^2 + w, True, False, False)
        sage: M.<v> = NumberField(x^4 - 2, embedding=CC(0, 1)); M(a), M.coerce(a)
        (-v^2, -v^2)
    """
    if A._into_field is not None:
        from _sage_nf_more import _changed
        return _changed(A.gen(), T)
    if _embedded_real(A) is None or _embedded_real(T) is None or T._n % A._n:
        return None
    m, n = _order(A), _order(T)
    if m in (1, 2) and not n:
        return T(A.gen()._rational_())
    if n:
        # (zeta_w, w = 2n for odd n, is -zeta_n^((n+1)/2))
        w = n if n % 2 == 0 else 2 * n
        if m:
            from _sage_nf import _cyclo_maps
            return T(A.gen()) if _cyclo_maps(A, T) else None
    if not m and not n and A._uf == T._uf and A._n > 2 and A._chosen_root() == T._chosen_root():
        return T.gen()
    p, q = _quadratic(A), _quadratic(T)
    if p is None or q is None and not n:
        from _sage_nf_more import _algebraic
        return _root_in(T, A._uf, _algebraic(A.gen()))
    a, b, D, e = p
    if q is not None:
        a2, b2, D2, e2 = q
        t = D * D2
        if t < 0 or isqrt(t) ** 2 != t:
            return None  # (another quadratic field)
        root = (2 * a2 * T.gen() + b2) * _s._sa().QQ(e2 * isqrt(t)) / abs(D2)
    else:
        # (Q(sqrt(d)), d its discriminant, is in Q(zeta_n) if d divides n: sqrt(d) is a Gauss sum)
        d = int(A.discriminant())
        if w % d:
            return None
        from _sage_nf import _cyclo_power
        from _sage_nf_more import _cyclo_fold
        m = w // abs(d)
        step, sign = (m, 1) if w == n else (m * (n + 1) // 2, (-1) ** m)
        step = step * pow(_cyclo_power(T), -1, n) % n
        root = T._from_model(_cyclo_fold([(k * step % n, int(_s._sa().kronecker(d, k)) * sign ** k) for k in range(abs(d))], n)) * isqrt(D // d)
    return (root * e - b) / (2 * a)


def _root_in(T, f, z):
    """The element of the embedded number field T that is the number z, a root of the irreducible polynomial f
    (rational coefficients, constant first); None when z is not in T."""
    from _sage_nf import _monic_model
    from _sage_nf_more import _algebraic
    h, t, n = _monic_model(f)[0], T._f, _order(T)
    # (a simple root of T's polynomial modulo p embeds T, and then z, in Q_p: h, monic and integral, has a root
    # modulo p.  For a cyclotomic field of order n, p = 1 modulo n)
    value = lambda c, x, p: sum(int(a) * pow(x, i, p) for i, a in enumerate(c)) % p
    dt, sa = [i * a for i, a in enumerate(t)][1:], _s._sa()
    if n:
        primes, p = [], 1
        while len(primes) < 10:
            p += n
            if sa.is_prime(p):
                primes.append(p)
    else:
        primes = [p for p in sa.primes(100) if any(value(t, x, p) == 0 != value(dt, x, p) for x in range(p))]
    for p in primes:
        X = sa.PolynomialRing(sa.GF(p), "x").gen()
        m = X.parent()([int(a) % p for a in h])
        if (pow(X, p, m) - X).gcd(m).degree() == 0:
            return None
    for r, _ in T["x"](list(f)).roots():
        if _algebraic(r) == z:
            return r
    return None


def _number_fields(A, B):
    """The common field of two number fields, which must contain the other."""
    try:
        # (the elements' own arithmetic: relative extensions)
        return _s._sa().parent(A(1) + B(1))
    except (TypeError, NotImplementedError):
        pass
    if B._n <= A._n:
        if _generator_image(B, A) is not None:
            return A
        return None
    return B if _generator_image(A, B) is not None else None


def _tower_field(A, B):
    """The one of the coefficient rings A and B that contains the other, where one is a relative number field: it
    contains QQ, the fields below it, and what coerces into them.  Else None.

    EXAMPLES::

        sage: x = polygen(QQ, 'x'); K.<a> = QuadraticField(2); T.<b> = K.extension(x^2 - 3); L.<c> = T.extension(x^2 - 5)
        sage: t = QQ[['t']].gen(); s = K[['t']].gen(); u = QuadraticField(8, 'u').gen()
        sage: c + t, (b/s + a).parent(), c*(b + T[['t']].gen()), u + (b + s)
        (c + t, Laurent Series Ring in t over Number Field in b with defining polynomial x^2 - 3 over its base field, b*c + c*t, b + 2*a + t)
        sage: try: b + u.parent()[['t']].gen()  # (into K only, and no field over both is made)
        ....: except TypeError: print("TypeError")
        TypeError
    """
    for S, T in ((A, B), (B, A)):
        if _kind(T) == "tower" and (_kind(S) == "rational" or _kind(S) in ("nf", "tower") and T.has_coerce_map_from(S)):
            return T
    return None


def beside_tower(R, P):
    """False where one of R and P is a relative field, or polynomials over one, that takes no series of the other: as
    Sage, a number of T extends the coefficients of series only from QQ and the fields below T, not from another field
    that is embedded there, and from none if a field above T's absolute base has a root chosen by embedding=."""
    for R, P in ((R, P), (P, R)):
        F, K = _bottom(R), _bottom(P)
        if _kind(K) == "tower" and F is not K and _s._series_base(R) and not _s._series_base(P):
            from _sage_nf_relative import _below, _placed
            if not _below(F, K) and (_placed(K) or _kind(F) == "nf" and not _below(K, F)):
                return False
    return True


def embeds(T):
    """Whether converter() has the rule for elements of number fields in T."""
    return _kind(T) in ("nf", "algebraic", "inexact")


def converter(A, T):
    """The coercion of the coefficient ring A into T, a function.  For a number field A: rational
    elements, all of them into a number field containing A (_generator_image) and into a rounded field
    that is the common one of A's and its numbers (meeting_field), and those of QQ(i) into QQbar; a
    NotImplementedError for the others (their values under the embedding)."""
    if T is A or not _s._number_field(A) or not embeds(T):
        return T
    if _kind(T) == "inexact":
        from _sage_nf_numeric import meeting_field
        if meeting_field(A, T) is T:
            return T  # (T takes A's elements by their embedding and rounds them)
    image, sign = None, None
    if not _s._number_field(T):
        q = _quadratic(A)
        sign = q[3] if q is not None and q[:3] == (1, 0, -4) else None  # (the generator is i or -i: QQbar, and complex fields not decided above, have a + b*i)
    else:
        try:
            image = _generator_image(A, T)
        except NotImplementedError:
            pass

    def f(c):
        try:
            return T(_s._sa().QQ(c))
        except (TypeError, ValueError):
            pass
        if image is not None:
            s = T(0)
            for t in reversed(c.list()):
                s = s * image + T(t)
            return s
        if sign is not None and type(T).__name__ not in _REAL and T is not _s._sa().AA:
            a, b = c.list()
            if T is _s._sa().QQbar:
                return T(a) + T(b * sign) * T.gen()
            return T(a, b * sign)
        if _s._number_field(T):
            try:
                return T(c)
            except (TypeError, ValueError):
                pass
        raise NotImplementedError("the value of %s in %s is not available in sagebrush yet" % (c, T))

    return f


def convert(c, T):
    return converter(c.parent(), T)(c)


# ---- the common ring

def common_ring(A, B):
    """The ring where the coefficient rings A and B meet by coercion, or None when there is none.  Undecided
    for the symbolic ring and kinds of rings not known here; a NotImplementedError where a
    common ring may exist that this program can't name.

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10.

    EXAMPLES::

        sage: from _sage_series_coerce import common_ring  # sagebrush only
        sage: common_ring(ZZ, GF(5)), common_ring(QQ, GF(5)), common_ring(QQ['a'], RR)  # sagebrush only
        (Finite Field of size 5, None, Univariate Polynomial Ring in a over Real Field with 53 bits of precision)
        sage: common_ring(Frac(QQ['a']), ZZ['a'])  # sagebrush only
        Fraction Field of Univariate Polynomial Ring in a over Rational Field
    """
    if _s._same_ring(A, B):
        return A
    SR = _s._sa().SR
    under = [_bottom(R) is SR for R in (A, B)]
    if A is SR or B is SR or under[0] is not under[1]:
        T, K = (A, B) if B is SR or under[0] and A is not SR else (B, A)
        if K is SR:
            return T if under[0] is under[1] else _with_symbols(T)
        if A is SR or B is SR or not any(map(_s._series_base, _under(K))):
            # (into SR['y'] and the series over it too: other variables than theirs are symbols)
            return _with_symbols(K) and T
        if not any(map(_s._series_base, _under(T))):
            return None
    elif under[0]:
        for T, K in ((A, B), (B, A)):
            if _is_fraction_field(T) and _s._same_ring(T.ring(), K):
                return T
            if _s._series_base(T) and type(K).__name__ == "_TowerRing" and K._name == T._name:
                raise _missing(A, B)  # (SR['y'] in SR[['y']])
    import _sage_common_ring as _r
    if (_r.involved(A) or _r.involved(B)) and SR not in (_bottom(A), _bottom(B)):
        try:
            return _r.common_parent(A, B)
        except _r.NoCommonRing:
            return None
    if _s._series_base(A) or _s._series_base(B):
        return _common_series_ring(A, B)
    if _r._poly(A) or _r._poly(B):
        if "_TowerRing" in (type(A).__name__, type(B).__name__) or "padic" in (_bottom_kind(A), _bottom_kind(B)):
            # (polynomials nested in one another: the order of the variables decides; beside K[x,y] nested
            # polynomials in x and y are written as elements of K[x,y], whichever comes first)
            try:
                return _r.common_parent(*(A, B) if type(B).__name__ == "_TowerRing" else (B, A))
            except _r.NoCommonRing:
                return None
        from _sage_mpoly import _common_base
        return _common_base(A, B)
    a, b = _kind(A), _kind(B)
    if a is None or b is None:
        raise Undecided
    if "tower" in (a, b):
        return _tower_field(A, B)
    if "padic" in (a, b):
        return _padic_ring(A, B) if a == "padic" else _padic_ring(B, A)
    if "finite" in (a, b):
        T = _s._residue_ring(A, B)
        return None if T is False else T
    if a == b == "rational":
        return _s._sa().QQ
    if "rational" in (a, b):
        return B if a == "rational" else A
    if a == b == "nf":
        return _number_fields(A, B)
    if a == b == "inexact":
        return _s._sa().parent(A(1) + B(1))
    if a == b:
        return _s._sa().QQbar
    return _embedding_ring(A, B)


def _with_symbols(K):
    """The common ring of the coefficient ring K and the symbolic ring: SR, where the numbers of K are symbols; the
    variables of polynomials and fractions are then symbols by their names.  None for residues, p-adic numbers, a
    number field without an embedding, and series.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: for K in (QQ, QQ['a'], Frac(QQ['a,b'])):
        ....:     x = PowerSeriesRing(K, 'x').gen(); y = PowerSeriesRing(SR, 'x').gen(); print(1 + x - y, y - x, (x + y).base_ring())
        1 0 Symbolic Ring
        1 0 Symbolic Ring
        1 0 Symbolic Ring
        sage: x = PowerSeriesRing(GF(5), 'x').gen(); y = PowerSeriesRing(SR, 'x').gen()
        sage: for f in (lambda: x + y, lambda: y + x):
        ....:     try: f()
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
    """
    if _s._series_base(K) or type(K).__name__ == "_SeriesPolynomialRing":
        return None
    N, SR = _bottom(K), _s._sa().SR
    if type(N).__name__ == "RealIntervalField_":
        return SR  # (Series._over has no symbol for an interval)
    kind = _kind(N)
    if kind is None:
        raise Undecided
    return SR if kind in ("rational", "algebraic", "inexact") or kind == "nf" and _embedded_real(N) is not None else None


def symbols(x):
    """The polynomial or fraction x as a symbolic expression, its variables as symbols.

    EXAMPLES::

        sage: a, w = Frac(QQ['a,w']).gens(); t = PowerSeriesRing(Frac(QQ['a,w']), 't').gen(); a/w*t + PowerSeriesRing(SR, 't')(1)
        1 + a/w*t
    """
    SR = _s._sa().SR
    P = _parents.parent_of(x)
    if _is_fraction_field(P):
        return symbols(x.numerator()) / symbols(x.denominator())
    if type(x) is _s.Series:
        terms, v = [(i, c) for i, c in enumerate(x._c, x._v)], SR.var(P._name)
    elif type(P).__name__ != "_TowerRing":
        return SR(x)
    else:
        terms, v = enumerate(x.list()), SR.var(P._name)
    out = SR(0)
    for i, c in terms:
        out = out + symbols(c) * v ** i
    return out


def constant_beside_symbols(B, x, poles=False):
    """x as a constant of the ring B, SR or polynomials, fractions or series over it, where its variables are symbols
    there: a polynomial or a fraction over numbers, or the known terms of a power series over such, in a variable that
    is none of the series under B (poles: of a Laurent series 1/x too).  Else None.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: h = PowerSeriesRing(QQ, 'x').gen(); R = PowerSeriesRing(QQ, 'x')['y']; f = R(h) + R.gen()
        sage: S = PowerSeriesRing(PowerSeriesRing(SR, 'y'), 'x'); [S(f)[i] for i in range(3)], S(f*R(h))[1]
        ([x, 1, 0], x)
        sage: PowerSeriesRing(SR, 'z')(1 + h + O(h^3)), LaurentSeriesRing(SR['x'], 'z')(1/h)
        (x + 1 + O(z^3), z^-1)
    """
    import _sage_common_ring as _r
    if not _s._symbolic_base(B):
        return None
    if type(x) is not _s.Series:
        if isinstance(x, (int, float)) or not hasattr(x, "parent") or type(B).__name__ == "_SymbolicRing" or not _r._of_symbols(x.parent()):
            return None
        return _r.constant_of_symbols(B, symbols(x))
    R = x._R
    if R._laurent and x._v < 0 and not poles or _s._series_base(B) or _s._series_base(R._base) or not (is_number_ring(R._base) or _r._of_symbols(R._base)):
        return None
    if type(_bottom(R._base)).__name__ == "RealIntervalField_" or _with_symbols(R._base) is None:
        return None
    return _r.constant_of_symbols(B, symbols(x))


def _padic_ring(X, B):
    """The common ring of the p-adic ring X with ZZ, QQ or another p-adic ring for the same p, else None."""
    sa = _s._sa()
    if B is sa.ZZ or B is sa.QQ and X._field:
        return X
    if B is sa.QQ:
        return X.fraction_field()
    if not _s._is_padic(B) or X.prime() != B.prime():
        return None  # (Qp has no map to or from a number field, the real numbers or a finite field)
    from _sage_padic import _series_pushout
    return _series_pushout(X, B)


def coerces(A, B):
    """Whether A is a coefficient ring that B contains, by the common ring of the two."""
    try:
        T = common_ring(A, B)
    except (Undecided, NotImplementedError):
        return False
    return T is not None and _s._same_ring(T, B)


def _series_over(P, base, laurent):
    """The series ring P with other coefficients, a Laurent series ring if asked; P when it has them."""
    if _s._same_ring(base, P._base) and laurent == P._laurent:
        return P
    return (_s.LaurentSeriesRing if laurent else _s.PowerSeriesRing)(base, P._name, P._dp, sparse=P._sparse)


def _common_series_ring(A, B):
    """common_ring where A or B is a ring of series: in the same variable, over the common ring of
    the coefficients; a ring of numbers, or one in the coefficients' own variables, meets the
    coefficients.  QQ[[s]] and RR meet in RR[[s]], QQ[[s]] and QQ['a'] nowhere.

    EXAMPLES::

        sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); f = R([s, 1], 3)
        sage: f + 0.5, f*QQ['s'].gen(), f + 1/QQ['s'].gen()
        (0.500000000000000 + 1.00000000000000*s + 1.00000000000000*y + O(y^3), s^2 + s*y + O(y^3), s^-1 + s + y + O(y^3))
        sage: for g in (QQ['a'].gen(), PowerSeriesRing(QQ['a'], 'y')([QQ['a'].gen()])):
        ....:     try: print(f + g)
        ....:     except TypeError: print('TypeError')
        TypeError
        TypeError
    """
    if _s._series_base(A) and _s._series_base(B) and A._name == B._name:
        if A._laurent == B._laurent:
            T = common_ring(A._base, B._base)
        else:
            T = _laurent_common_ring(A._base, B._base) if A._laurent else _laurent_common_ring(B._base, A._base)
        P = B if T is not None and _s._same_ring(T, B._base) else A
        return None if T is None else _series_over(P, T, A._laurent or B._laurent)
    for P, C in ((A, B), (B, A)):
        if not _s._series_base(P):
            continue
        if _polynomials(C) and _vars(C) == (P._name,) and P._name not in _vars(P._base):
            N = C._R if _is_fraction_field(C) else C
            T = common_ring(P._base, N.base_ring())
            if N is not C and T is not None:
                T = _s._frac(T)
                if _is_poly_ring(T):
                    raise NotImplementedError("the fraction field of %s is not available in sagebrush yet" % (T,))
            return None if T is None else _series_over(P, T, P._laurent or N is not C)
        if set(_vars(C)) <= set(_vars(P._base)):
            T = common_ring(P._base, C)
            return None if T is None else _series_over(P, T, P._laurent)
    return None


def _laurent_common_ring(L, W):
    """The common ring for a Laurent series ring over L and a power series ring (or polynomials in the series
    variable) over W, as printed answers of Sage 10.10 have it: it must be L, or the outermost variables of L
    and W are the same (QQ['b'] and QQ['a,b']), none in both included, but for the symbolic ring; else None."""
    import _sage_common_ring as _r
    if W is _s._sa().SR and L is not W:
        return None
    outer = lambda R: str(_r._all_names(R)[-1]) if _r._poly(R) or _s._series_base(R) else None
    try:
        T = common_ring(L, W)
    except NotImplementedError:
        if outer(L) == outer(W):
            raise
        return None
    return T if T is not None and (_s._same_ring(T, L) or outer(L) == outer(W)) else None


def target(R, o):
    """(ring of coefficients, whether of Laurent series) of the common ring of the series ring R and the
    operand o, None when there is none; Undecided where the caller has a rule of its own or converts, as for
    p-adic numbers, for the residues that act on series over QQ, and for coefficients that are polynomials
    beside a polynomial or a number.

    rewritten from public sources: Sage's reference manual (Coercion, Power Series Rings), printed answers
    of Sage 10.10.

    EXAMPLES::

        sage: from _sage_series_coerce import target  # sagebrush only
        sage: R = QQ[['t']]; target(R, LaurentSeriesRing(ZZ, 't').gen()), target(R, RR(2)), target(R, QQ['a'].gen())  # sagebrush only
        ((Rational Field, True), (Real Field with 53 bits of precision, False), None)
    """
    import _sage_common_ring as _r
    B, P = R._base, _r._parent(o)
    if P is None:
        raise Undecided
    if not beside_tower(R, P):
        return None
    symbols = _bottom(P) is _s._sa().SR
    if symbols and _bottom(B) is not _s._sa().SR and not _s._series_base(P):
        return None  # (a symbolic expression, 3 too, is no element beside other coefficients, as Sage)
    if beside_quotient(B, P):
        return None
    alone = _r.by_numbers(R, P)
    if alone == "apart":
        return None
    if alone == "quotient":
        T = _r.common_parent(R, P)
        return (T._base, T._laurent) if _s._series_base(T) else None
    N = P.ring() if _is_fraction_field(P) else P
    if B is _s._sa().SR and _r._poly(N) and N.base_ring() is B and _s._names(N) == (R._name,):
        return B, R._laurent or N is not P  # (SR['t'] and its fractions beside a series in t)
    if _s._symbolic_base(B) and not _s._series_base(P):
        raise Undecided  # (every polynomial and fraction is a symbolic constant)
    if not symbols and _bottom(B) is not _s._sa().SR and (_r.involved(R) or _r.involved(P)):
        T = common_ring(R, P)
        return None if T is None else (T._base, T._laurent) if _s._series_base(T) else _no_series(R, P)
    if _s._series_base(P):
        if _kind(B) == "padic" and _kind(P._base) == "padic" and P._name == R._name:
            if B.prime() != P._base.prime():
                return None
            raise Undecided  # (Series._target_base: of Zp and Qp with other precisions, the one that takes the other)
        T = None if _vars(P)[0] != R._name else _common_series_ring(R, P)
        return None if T is None else (T._base, T._laurent)
    if type(P).__name__ == "_SymbolicRing" or _s._symbolic_base(B):
        raise Undecided
    if not _r._poly(P):
        if _s._poly_base(B) and _kind(P) in ("rational", "finite", "nf"):
            raise Undecided  # (Series._poly_target)
        if _kind(P) == "finite" and (_bottom(B) is _s._sa().QQ or _kind(B) == "rational") or _kind(P) in ("rational", "finite") and _kind(B) == "finite":
            raise Undecided  # (Series._residue_target: QQ and GF(p) meet in products alone)
        T = common_ring(B, P)
        return None if T is None else (T, R._laurent)
    names, k = [str(n) for n in _r._all_names(P)], P.base_ring()
    inner = [str(n) for n in _r._all_names(B)] if _r._poly(B) or _s._series_base(B) else []
    if _rational_and_finite(B, P) and _s._poly_base(B) and _s._poly_base(P):
        raise Undecided  # (Series._poly_target: QQ and GF(p) meet in products alone)
    if R._name in names and R._name not in inner:
        if _s._names(P) == (R._name,):
            # (a polynomial in t is a series in t, its coefficients polynomials in others or not)
            T = _laurent_common_ring(B, k) if R._laurent else common_ring(B, k)
            if type(T).__name__ == "ResidueField" and T is not B:
                T = None  # (only another series brings its residue field in: Series._residue_target)
        elif R._laurent and names[-1] in inner:
            # (a Laurent series takes a polynomial whose outermost variable is one of its coefficients' for a
            # coefficient, one in its own variable too)
            T = common_ring(B, P)
        elif _outer_variables(R, P):
            T = common_ring(B, _bottom(P))
            return None if T is None else _no_series(R, P)
        else:
            T = None
    elif not inner:
        T = None  # (QQ[[t]] and QQ['a'])
    elif set(names) <= set(inner):
        if _s._poly_base(B) and _s._poly_base(P):
            raise Undecided  # (Series._poly_target)
        T = common_ring(B, P)
    elif _s._series_base(B):
        T = None
    else:
        # (new variables: where the rule for the order of the variables finds one place for them)
        try:
            T = _r.common_parent(R, P)._base
        except _r.NoCommonRing:
            T = None
    return None if T is None else (T, R._laurent)


def beside_quotient(B, P):
    """Whether P is a quotient of a ring of polynomials, QQ['x']/(x^2 + 1), and the series over B have no common
    ring with it: P is not the ring of numbers of B, and B has not the variable x (_sage_common_ring.by_quotient).
    Then not even series over QQ or ZZ meet it, and a constant of P is no number of B.

    EXAMPLES::

        sage: x = QQ['x'].gen(); A = QQ['x'].quotient(x^2 + 1); t = QQ[['t']].gen(); t == A(1), A[['t']].gen() + A.gen()
        (False, xbar + t)
        sage: try: t + A(1)
        ....: except TypeError: print("TypeError")
        TypeError
    """
    if type(P).__name__ != "QuotientRing_" or _s._same_ring(_bottom(B), P):
        return False
    import _sage_common_ring as _r
    if not _r.is_quotient(P) or _bottom(B) is _s._sa().SR:
        return True
    try:
        _r.with_quotient(B, P)
        return False
    except _r.NoCommonRing:
        return True


def beside_padic_extension(f, o, op):
    """The series f, over an extension of Zp or Qp or over series over one, and the fraction o of polynomials, for the
    operation op: f and o in the ring of Laurent series over the fraction field of the coefficients, where the series of
    o ends at the default precision.  None, for no common ring, when o has a variable that f has not, or a pole at 0, or
    other numbers than ZZ and QQ.

    A fraction in the variable of f's coefficients is a coefficient, and to divide by it is to multiply by 1/o.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: Z = Zq(9, 2, names='t'); z = PowerSeriesRing(Z, 'z', default_prec=2).gen(); x = QQ['z'].gen(); z*(1/(1 + x))
        (1 + O(3^2))*z + (2 + 2*3 + O(3^2))*z^2 + O(z^3)
        sage: (1/(1 + x) - z).parent()
        Laurent Series Ring in z over 3-adic Unramified Extension Field in t defined by x^2 + 2*x + 2
        sage: y = PowerSeriesRing(PowerSeriesRing(Z, 'z'), 'y').gen(); (y/(1/(1 + x)))[1]
        (1 + O(3^2)) + (1 + O(3^2))*z
        sage: for h in (1/x, 1/(1 + QQ['w'].gen()), 1/(1 + GF(3)['z'].gen())):
        ....:     try: z + h
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
        TypeError
    """
    W, R, B = o.parent().ring(), f._R, f._R._base
    if _kind(W.base_ring()) in ("finite", "nf", "algebraic", "inexact") or not set(_s._names(W)) <= _s._variables(R):
        return None

    def field(B):
        if not _s._series_base(B):
            return B.fraction_field()
        return _s.LaurentSeriesRing(field(B._base), B._name, B._dp, sparse=B._sparse)

    layered = _s._series_base(B)
    inner = layered and _s._names(W) == (B._name,) != (R._name,)
    if (_kind(W.base_ring()) != "rational" or not (inner or _s._names(W) == (R._name,))
            or _bottom(B) is not (B._base if layered else B)):
        raise _missing(R, o.parent())
    if inner and op == "/" and o != 0:
        o = 1 / o
    if not o.denominator()[0]:
        return None
    if inner:
        g = f._over(field(B))
        c = _s.Series(g._R, 0, [g._R._base(o)], None)
        return g, c.inverse() if op == "/" and o == 0 else c
    F = field(B)
    if R._laurent and layered and not B._laurent:
        return None
    g = f._over(F, laurent=True)
    if op == "/" and o != 0:
        # (over an unramified extension the inverse of the series of o, as Sage's: its coefficients are known to
        # fewer digits than those of 1/o)
        c = g._R(o).inverse() if type(F).__name__ == "UnramifiedExtensionField" else g._R(1 / o)  # (a coefficient that is 0 is known to be 0, which it is not in the inverse of a series)
        # (1/(c*z^n) is exact, as Sage's; 1 + z is the inverse of a series that ends)
        return g, c if sum(not _s._is_zero(a) for a in c._c) == 1 and c._prec is None else c.add_bigoh(c._v + R._dp)
    return g, g._R(o)


def interval_base(B, P, op):
    """The ring of coefficients where series over B meet the field P of real intervals: P for coefficients in ZZ
    and QQ; for real and complex floating-point numbers, which have no map into P, P in the product or quotient
    by one interval alone (op "*" or "/"); None when there is none, Undecided for other coefficients."""
    if B is P or _kind(B) == "rational":
        return P
    if _kind(B) == "inexact":
        if op not in ("*", "/"):
            return None
        if type(B).__name__ not in _REAL:
            raise NotImplementedError("intervals of complex numbers are not available in sagebrush yet")
        return P
    if _kind(B) in ("finite", "padic"):
        return None
    raise Undecided


def _outer_variables(R, P):
    """Whether P is a ring of polynomials in the series variable of R and, outside it, others, over numbers: they
    meet in a ring of polynomials over a ring of series (_no_series), as Sage's do.  Power series can have other
    polynomials or series as coefficients, in none of P's variables (QQ['a'][['x']] and QQ['x,y']), but for a
    variable of Laurent series; Laurent series meet nested polynomials alone, and over numbers.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = QQ[['y']][['x']].gen(); x == QQ['x,z'].gen(0), x == QQ['x,y'].gen(0), x == QQ['z,x'].gen(1)
        (True, False, False)
        sage: LaurentSeriesRing(QQ, 'y')[['x']].gen() == QQ['x,y'].gen(0)
        True
    """
    import _sage_common_ring as _r
    B = R._base
    if not _r._poly(P) or _bottom_kind(P) is None or _s._names(P) == (R._name,):
        return False
    if _kind(B) is None and (R._laurent or not (_r._poly(B) or _s._series_base(B)) or _bottom_kind(B) is None or _bound(B) & set(_vars_under(P))):
        return False
    return str(_r._all_names(P)[0]) == R._name and not (R._laurent and _s._names(P)[0] == R._name)


def _bound(B):
    """The variables of the polynomials and power series in the ring B, not those of its Laurent series."""
    out = set()
    while _s._series_base(B) or _polynomials(B) or type(B).__name__ == "_TowerRing":
        if not (_s._series_base(B) and B._laurent):
            out.update(str(n) for n in ((B._name,) if _s._series_base(B) else _s._names(B.ring() if _is_fraction_field(B) else B)))
        B = B.ring() if _is_fraction_field(B) else B.base_ring()
    return out


def _rational_and_finite(A, B):
    """Whether one of the rings is over QQ and the other over a ring of residues: they meet in no sum, but
    for some of them QQ acts on the other's elements."""
    k = _bottom(A), _bottom(B)
    return _s._sa().QQ in k and "finite" in map(_kind, k)


def _bottom(B):
    """The ring of numbers under B."""
    while _s._series_base(B) or _polynomials(B) or type(B).__name__ == "_TowerRing":
        B = B.ring() if _is_fraction_field(B) else B.base_ring()
    return B


def _bottom_kind(B):
    """The kind of the ring of numbers under B."""
    return _kind(_bottom(B))


def _no_series(R, P):
    raise NotImplementedError("%r and %r meet in a ring of polynomials over a ring of series; this is not available in sagebrush yet" % (R, P))


def scalar_kind(o, B):
    """The kind of the field or ring of numbers that o is from when that is not the base B, else
    None."""
    P = _s._inexact_parent(o)
    if P is None:
        try:
            P = _parents.parent_of(o)
        except Exception:
            return None
    k = None if P is B else _kind(P)
    return None if k == "rational" else k


def argument_base(f, x):
    """The coefficient ring of f(x), x a series over another ring than f's."""
    B, C = f._R._base, x._R._base
    if _s._is_padic(B) and _s._is_padic(C) and B.prime() == C.prime():
        # (Zp's series in one over Qp; the argument's precision cap stays when they are both of a kind)
        return C if C._field or not B._field else C.fraction_field()
    if f._R._unramified and (C is _s._sa().ZZ or C is _s._sa().QQ):
        return _s._over_numbers(B, C)
    try:
        T = common_ring(C, B)
    except Undecided:
        return C
    except NotImplementedError:
        # (two number fields: rational coefficients of the one lie in the other)
        if _kind(B) == _kind(C) == "nf":
            for g, K in ((f, C), (x, B)):
                if g._R._base._n <= K._n and all(_rational(c) is not None for c in g._c):
                    return K
        raise
    if T is None:
        if f._prec is not None:
            raise ValueError("Cannot substitute this value")
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (B, x._R))
    return T


# ---- equality

def _rational(c):
    """The rational number that an exact coefficient is, else None."""
    QQ = _s._sa().QQ
    try:
        if type(c).__name__ == "FractionFieldElement":
            return QQ(c.numerator()) / QQ(c.denominator())
        return QQ(c)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


def equal(f, o):
    """f == o in the common ring, for a series f and an operand o of another ring: False when there is no
    common ring, None where target() leaves the rule to the caller.  Where this program can't name the common
    ring the coefficients are compared one by one, and what that leaves open is a NotImplementedError.

    EXAMPLES::

        sage: R.<t> = ZZ[[]]; t == RR['t'].gen(), t == QQ['t,y'].gen(0), t/1 == LaurentSeriesRing(GF(5), 't').gen()
        (True, True, False)
    """
    P, B = _s._inexact_parent(o) or _parents.parent_of(o), f._R._base
    if type(o).__name__ == "MPolynomial" and not f._R._laurent and _s._series_base(B) and B._laurent and B._name == f._R._name and _s._series_base(B._base) and str(o) == B._name:
        # (x itself lies in Laurent series in x over Laurent series, the coefficients of these power series in x)
        return f == f._R(o)
    if _outer_variables(f._R, P):
        try:
            return _equal_polynomial(f, o)
        except NotImplementedError:
            r = _equal_residues(f, o, P)
            if r is None:
                raise
            return r
    if not isinstance(P, type) and (_rational_and_finite(f._R, P) or _coprime(f._R, P)):
        return False
    try:
        t = target(f._R, o)
    except Undecided:
        if _s._poly_base(f._R._base) and ("finite" in (_bottom_kind(f._R), _bottom_kind(P)) or _is_poly_ring(P)):
            # (in the ring where they meet: 8 over ZZ['x'] is GF(5)(3), and 1 over ZZ['x,y'] is not y/2)
            try:
                T = f._poly_target(o, "==")
            except TypeError:
                return False
            if not _s._same_ring(T, f._R._base):
                return f._over(T) == o
        return None
    except NotImplementedError:
        r = _equal_residues(f, o, P)
        if r is None:
            r = _equal_without_ring(f, o)
        if r is None:
            raise
        return r
    if t is None:
        return False
    try:
        g = f._lift_base(o)
        if g is not f:
            return g == o
        f._coerce(o)  # (whether the value of o in the ring is known)
        return None
    except NotImplementedError:
        # (the common ring is known, but not the values in it: i in CC)
        r = _equal_without_ring(f, o)
        if r is None:
            raise
        return r


def _descent(B, laurent):
    """(the ring of numbers below the series over B, whether an interval that overlaps a number is equal to it,
    whether a zero is never equal to an interval but 0): Sage compares the coefficients of a Laurent series by != and
    those of a power series, or of a polynomial in several variables, by ==."""
    strict, multi = not laurent, False
    loose = laurent
    while _kind(B) is None and B is not _s._sa().SR and type(B).__name__ != "RealIntervalField_":
        t = type(B).__name__
        if t == "QuotientRing_":
            return None, False, False
        if isinstance(B, _s.SeriesRing_):
            strict = strict or not B._laurent
            loose = not strict
        elif t == "MPolynomialRing_":
            loose, multi = False, True
        A = B.ring() if _is_fraction_field(B) else B.base_ring()
        if A is B:
            break
        B = A
    return B, loose and B is not _s._sa().SR, multi


def _constant_number(c, strict):
    """The number that c is, for a coefficient c of a series: a number, or a constant polynomial, series or fraction;
    None for another.  strict: below a power series, where an uncertain coefficient is equal to nothing."""
    t = type(c).__name__
    if t == "Expression":
        return c
    if t in ("FractionFieldElement", "MFraction"):
        n, d = _constant_number(c.numerator(), strict), _constant_number(c.denominator(), strict)
        return None if n is None or d is None else n / d
    if isinstance(c, _s.Series):
        return _constant_term(c, strict)
    if callable(getattr(c, "constant_coefficient", None)) and callable(getattr(c, "degree", None)):
        return _constant_number(c.constant_coefficient(), strict) if c.degree() <= 0 else None
    return c


def _constant_term(f, strict):
    """The number that the series f is, up to its precision, or None."""
    strict = strict or not f._R._laurent
    interval = type(f._R._base).__name__ == "RealIntervalField_"
    r = 0
    for k, c in enumerate(f._c, f._v):
        if f._prec is not None and k >= f._prec:
            break
        series = isinstance(c, _s.Series)
        nested = series and isinstance(c._R._base, _s.SeriesRing_)
        known = not series or c._prec is None
        if strict and f._prec is None and not known and not (nested and not c._R._base._laurent):
            return None  # (1 + O(u^3) as a coefficient of a power series known exactly)
        if (k or not interval) and not (c != 0 if interval and not strict else not _s._vanishes(c)):
            if series and known and _constant_term(c, strict) is None:
                return None  # (O(u^2)*w, a power series in w known exactly)
            continue
        n = _constant_number(_s._out(c), strict) if series or not k else None
        if series and c._R._laurent and not strict and (k or f._prec is not None) and type(n).__name__ == "RealIntervalElement" and not n != 0:
            continue  # (an interval with 0 in it, as the coefficient of a Laurent series)
        if k or n is None:
            return None
        r = n
    return r


def equal_interval(f, i):
    """Whether the series f and the real interval i may be equal, as Sage's comparison over the common ring:
    f is a constant whose interval overlaps i (for a power series, and over symbolic expressions, polynomials in
    several variables or power series: is i, a single number), over an exact ring that maps to the real numbers or
    over intervals.

    EXAMPLES::

        sage: R.<t> = LaurentSeriesRing(QQ); R(1) == RIF(1, 2), RIF(1) == R(1), R(3) == RIF(1, 2), 1 + t == RIF(1)
        (True, True, False, False)
        sage: 1 + O(t) == RIF(1), LaurentSeriesRing(RR, 't')(1) == RIF(1)
        (True, False)
        sage: S = QQ[['t']]; S(1) == RIF(1), S(1) == RIF(1, 2)
        (True, False)
        sage: L = LaurentSeriesRing(SR, 't'); L(1) == RIF(1), L(1) == RIF(1, 2), L(pi) == RIF(1)
        (True, False, False)
        sage: U.<u> = QQ[[]]; c = 1 + O(u^3); PowerSeriesRing(U, 't')(c) == RIF(1), LaurentSeriesRing(U, 't')(c) == RIF(1)
        (False, True)

    A constant term that is unknown may be any number::

        sage: t = S.gen(); f = 1 + O(t); (f - 1)/t, (f - 1)/t == RIF(1)
        (O(t^0), True)
    """
    B, loose, multi = _descent(f._R._base, f._R._laurent)
    if B is None or B is not _s._sa().SR and type(B).__name__ != "RealIntervalField_" and (B.characteristic() or not B.is_exact()):
        return False
    if _s._number_field(B):
        from _sage_nf import _nf_embedded
        if not _nf_embedded(B):
            return False
    c = _constant_term(f, False)
    if c is None:
        return False
    if f._prec is not None and f._prec <= 0:
        return True  # (O(t^0): nothing is known of the constant term)
    if type(c).__name__ == "Expression":
        if c.is_numeric() and (i._lo != i._hi if i._lo <= 0 <= i._hi and not f._R._laurent else not i._lo <= 0 <= i._hi):
            from _sage_expr import _call
            if _call("number", c._s)[0] not in ("q", "z"):
                # (as Sage: there is no sum of the two; an interval is not taken for a number that was rounded)
                raise TypeError("unsupported operand parent(s) for +: '%s' and '%s'" % (i.parent(), _s._sa().parent(c.pyobject())))
        return i._lo == i._hi and bool(c == _s._sa().QQ(i._lo))
    if type(c).__name__ == "NumberFieldElement" and c._is_rational():
        c = c._c[0]
    try:
        x = i.parent()(c)
        return not i != x if loose and not (multi and x == 0) else i == x
    except (TypeError, ValueError):
        return False  # (a number that is not real)


def _equal_polynomial(f, o):
    """f == o for a polynomial o in the series variable and others, which f does not have: by the terms of
    o, numbers times powers of the variables."""
    P = o.parent()
    N = _bottom(P)
    T = common_ring(f._R._base, N)
    if T is None:
        return False
    up = converter(N, T)
    d = {}
    for e, c in _number_terms(o, P):
        c = up(c)
        if _s._is_zero(c):
            continue
        if set(e) - {f._R._name}:
            return False
        d[e.get(f._R._name, 0)] = c
    if f._prec is not None:
        if d and not f:
            return False  # (in QQ[[x]][y] O(x^2) is the polynomial 0, which x^2 is not)
        d = {e: c for e, c in d.items() if e < f._prec}
    g = f if T is f._R._base else f._over(T)
    top = g._v + len(g._c)
    if any(e >= top or e < g._v for e in d):
        return False
    return g == _s.Series(g._R, 0, [d.get(e, g._R._zero()) for e in range(max(top, 0))], None)


def _number_terms(x, P):
    """The terms of the polynomial x of P: ({variable: exponent > 0}, number)."""
    import _sage_common_ring as _r
    names, K = [str(n) for n in _s._names(P)], P.base_ring()
    out = []
    for e, c in _r._terms(x, len(names)):
        here = {n: k for n, k in zip(names, e) if k}
        out += [({**d, **here}, a) for d, a in _number_terms(c, K)] if _r._poly(K) else [(here, c)]
    return out


def _coefficients(o, R):
    """(ring of coefficients, {exponent: nonzero coefficient}, precision) of a series, a
    polynomial in one variable, a number, or a fraction (one in the variable of the series ring R
    as its series over its own field); None where there is no rule."""
    if isinstance(o, _s.Series):
        return o._R._base, {o._v + i: c for i, c in enumerate(o._c) if not _s._is_zero(c)}, o._prec
    P = _s._inexact_parent(o) or _parents.parent_of(o)
    if _is_fraction_field(P):
        if R._name not in _vars(P):
            return P, {} if _s._is_zero(o) else {0: o}, None
        if len(_vars(P)) != 1 or _is_poly_ring(P._R.base_ring()):
            return None
        S = _s.LaurentSeriesRing(_s._frac(P._R.base_ring()), R._name, R._dp)
        return _coefficients(S(o.numerator()) / S(o.denominator()), R)
    if _is_poly_ring(P):
        if R._name not in _s._names(P):
            return P, {} if _s._is_zero(o) else {0: o}, None  # (a coefficient)
        if len(_s._names(P)) != 1 or not hasattr(o, "list"):
            return None
        return P.base_ring(), {i: c for i, c in enumerate(o.list()) if not _s._is_zero(c)}, None
    return P, {} if _s._is_zero(o) else {0: o}, None


def _coprime(A, B):
    """Whether the numbers under both rings are residues that no ring but the zero ring holds together."""
    a, b = _bottom(A), _bottom(B)
    return _kind(a) == _kind(b) == "finite" and _s._residue_ring(a, b) is None


def _equal_residues(f, o, P):
    """f == o when the numbers under the two rings meet in a ring of residues, by the terms of both with their
    numbers taken there: the ring of polynomials over it need not have been built.  None for fractions, series
    among the coefficients, and other numbers.

    EXAMPLES::

        sage: R = PowerSeriesRing(ZZ['x']['y'], 't'); x = ZZ['x'].gen(); t = R.gen()
        sage: R(8) == Zmod(6)(2), R(8) == Zmod(4)(2), 6*x*t + 1 == Zmod(6)(1), x*t + 1 == Zmod(6)(1)
        (True, False, True, False)
    """
    import _sage_common_ring as _r
    T = _s._residue_ring(_bottom(f._R), _bottom(P))
    if not T or f._R._name in _vars_under(f._R._base):
        return None
    sides, p = [], None
    for x, Q in ((f, f._R), (o, P)):
        series = isinstance(x, _s.Series)
        if _r.involved(Q) or _r._nested(Q) or series and Q._name != f._R._name:
            return None
        if series:
            p = _s._minp(p, x._prec)
            terms = [({Q._name: e, **d} if e else d, a) for e, c in enumerate(x._c, x._v) for d, a in _terms_of(c, Q._base)]
        else:
            terms = _terms_of(x, Q)
        sides.append([(d, T(a)) for d, a in terms])
    a, b = ({frozenset(d.items()): c for d, c in s if not _s._is_zero(c) and (p is None or d.get(f._R._name, 0) < p)} for s in sides)
    return a.keys() == b.keys() and all(a[k] == b[k] for k in a)


def _vars_under(B):
    import _sage_common_ring as _r
    return [str(n) for n in _r._all_names(B)] if _r._poly(B) or _s._series_base(B) else []


def _terms_of(x, R):
    """_number_terms for an element of a ring of polynomials or a number."""
    import _sage_common_ring as _r
    return _number_terms(R(x), R) if _r._poly(R) else [({}, x)]


def _equal_without_ring(f, o):
    """f == o for coefficient rings whose common ring isn't known here, by what holds in any of them: a
    coefficient that is 0 on one side only differs, two rational ones are compared, and others may be known
    to differ (_differ).  None when that does not decide it."""
    a, b = _coefficients(f, f._R), _coefficients(o, f._R)
    if a is None or b is None:
        return None
    p = _s._minp(a[2], b[2])
    known = True
    for e in set(a[1]) | set(b[1]):
        if p is not None and e >= p:
            continue
        if e not in a[1] or e not in b[1]:
            return False
        x, y = a[1][e], b[1][e]
        q, r = _rational(x), _rational(y)
        if q is not None and r is not None:
            if q != r:
                return False
        elif _differ(x, y):
            return False
        else:
            known = False
    return True if known else None


def _constant(c):
    """(True, c as a number) for a number, or a constant polynomial or fraction; (False, None) for
    one that has a variable; None when that is not known."""
    P = _s._inexact_parent(c) or _parents.parent_of(c)
    if _is_fraction_field(P):
        n, d = _constant(c.numerator()), _constant(c.denominator())
        if n is None or d is None or _kind(P._R.base_ring()) == "inexact":
            return None
        return (True, n[1] / d[1]) if n[0] and d[0] else (False, None)  # (in lowest terms)
    if not _is_poly_ring(P):
        return True, c
    if _is_poly_ring(P.base_ring()):
        return None
    if c.degree() > 0:
        return False, None
    return True, c.constant_coefficient()


def _differ(a, b):
    """Whether two coefficients of rings without a common one here are known to differ: one has a
    variable and the other has none, or their values are far apart."""
    try:
        a, b = _constant(a), _constant(b)
    except (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError):
        return False
    if a is None or b is None:
        return False
    return _far(a[1], b[1]) if a[0] and b[0] else a[0] != b[0]


def _value(c):
    """(a complex number near c, the size of the terms it is a sum of) for c in a real or complex
    field, AA, QQbar or an embedded cyclotomic or quadratic field; else None."""
    P = _s._inexact_parent(c) or _parents.parent_of(c)
    if _kind(P) != "nf":
        z = complex(_s._sa().CC(c))
        return z, abs(z)
    n = _order(P)
    if n:
        g = cmath.exp(2j * cmath.pi / n)
    else:
        a, b, D, e = _quadratic(P)
        g = (-b + e * cmath.sqrt(D)) / (2 * a)
    ts = [float(t) * g ** i for i, t in enumerate(c.list())]
    return sum(ts), sum(map(abs, ts))


def _far(a, b):
    """Whether two numbers differ by much more than rounding, in the complex numbers."""
    try:
        (x, r), (y, s) = _value(a), _value(b)
        return abs(x - y) > 1e-6 * (r + s)
    except (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError):
        return False


def from_symbolic(e, B):
    """The symbolic expression e as an element of B, as Sage converts it: a polynomial or series
    ring takes its own variable first and has its base convert the coefficients, so q*t in
    QQ['t'][[q]] is t*q, and a variable that no ring on the way has is refused (a TypeError; it was
    read as the ring's own). Over the symbolic ring every expression is a constant."""
    if type(B).__name__ == "_SymbolicRing":
        return B(e)
    if _is_fraction_field(B):
        P = B._R
        if _s._symbolic_base(B):
            return B(from_symbolic(e, P))
        try:
            return B(from_symbolic(e, P))
        except TypeError:
            d = e.denominator()
            if not d._names():
                raise
            return B(from_symbolic(e.numerator(), P)) / B(from_symbolic(d, P))
    series = isinstance(B, _s.SeriesRing_)
    if not (series or _is_poly_ring(B) or type(B).__name__ == "_TowerRing"):
        if not set(e._names()) <= set(_letters(B)):
            # (the x of QQ[x]/(x^2 + 1), whose elements are written in i, is not one of them)
            raise TypeError("unable to convert %s to an element of %r" % (e, B))
        try:
            return B(e)
        except TypeError:
            if e._names():
                raise
            return B(_s._sa().QQ(e))  # (GF(9)(SR(1/2)) goes by QQ)
    k = B.base_ring()
    names = _s._names(B)
    own = type(e).__name__ == "_SeriesExpr" and series and str(e._var) == names[0] and e._at.is_trivial_zero()
    if own and not (B._laurent and _s._symbolic_base(B)) or type(e).__name__ == "_SeriesExpr" and not _s._symbolic_base(B):
        # (a truncated series in the ring's variable, by its coefficients and with its precision; over
        # the symbolic ring a Laurent series ring takes it as one coefficient, as Sage does)
        if not own:
            raise TypeError("unable to convert %s to an element of %r" % (e, B))
        N, cs = e._laurent()
        if N and not B._laurent:
            raise ValueError("cannot return dense coefficient list with negative valuation")
        return _s.Series(B, -N, [from_symbolic(c, k) for c in cs], e._order)
    if len(names) > 1:
        terms = {(0,) * len(names): e}
        if not _s._symbolic_base(B):
            for i, name in enumerate(names):
                terms = {m[:i] + (j,) + m[i + 1:]: c for m, a in terms.items() for j, c in enumerate(_in_powers(a, name, B))}
        return B({m: from_symbolic(c, k) for m, c in terms.items()})
    try:
        cs = [e] if _s._symbolic_base(B) else _in_powers(e, names[0], B)
    except TypeError:
        if not series:
            raise
        # (a quotient that is a polynomial, (t^2 - 1)/(t - 1) is t + 1, or the polynomial ring's error)
        return B(_s._sa().PolynomialRing(k, names[0])(e))
    cs = [from_symbolic(c, k) for c in cs]
    return _s.Series(B, 0, cs, None) if series else B(cs)


def _letters(R):
    """The variables a ring's elements are written in, those of its coefficients included; () for a ring of numbers."""
    if not (hasattr(R, "variable_names") or hasattr(R, "variable_name")):
        return ()
    k = R.base_ring() if hasattr(R, "base_ring") else R  # (none over Zp and Qp)
    if type(k).__name__ == "_FractionField":
        k = k.ring()
    return _s._names(R) + (() if k is R else _letters(k))


def _in_powers(e, name, B):
    """The coefficients of e as a polynomial in the variable called name, a TypeError if it isn't one."""
    if name not in e._names():
        return [e]
    try:
        return e.list(name)
    except ValueError:
        raise TypeError("unable to convert %s to an element of %r" % (e, B)) from None


# rewritten from public sources (all below): printed answers of Sage 10.10; Sage's reference manual (Coercion).

def _under(B):
    """The coefficient ring B and the rings under it, the numbers last."""
    out = [B]
    while type(B).__name__ == "_FractionField" or _s._poly_base(B) or _s._series_base(B) or type(B).__name__ in ("_TowerRing", "_SeriesPolynomialRing"):
        B = B.ring() if type(B).__name__ == "_FractionField" else B.base_ring()
        out.append(B)
    return out


def base_variables(B):
    """The variables of the coefficient ring B and of the rings under it, by name, as elements of B; of two of one
    name, the outer one."""
    out = {}
    for T in _under(B)[:-1]:
        if type(T).__name__ != "_FractionField":
            for n, g in zip(_s._names(T), T.gens() if len(_s._names(T)) > 1 else (T.gen(),)):
                out.setdefault(str(n), g if T is B else B(g))
    return out


def holds_polynomials(B, names, K):
    """Whether the coefficient ring B contains the polynomials over K in the variables names by coercion: polynomials
    take their variables from anywhere among them, series only the last one, as k[x, y] is k[x][y].

    EXAMPLES::

        sage: y = QQ['x,y'].gen(1)
        sage: [PowerSeriesRing(B, 'y')(y)[0] for B in (PowerSeriesRing(QQ['x'], 'y'), PowerSeriesRing(QQ['y'], 'x'), QQ['x,y'])]
        [y, 0, y]
    """
    if not names:
        return _s._ring_coerces(K, B)
    if type(B).__name__ == "_FractionField":
        return holds_polynomials(B.ring(), names, K)
    if _s._series_base(B):
        return names[-1] == B._name and holds_polynomials(B._base, names[:-1], K) or holds_polynomials(B._base, names, K)
    if _s._poly_base(B) or type(B).__name__ in ("_TowerRing", "_SeriesPolynomialRing", "PolynomialRingInexact"):
        own = {str(n) for n in _s._names(B)}
        return holds_polynomials(B.base_ring(), [n for n in names if n not in own], K)
    return False


def constant_in_series(B, names, own, K):
    """Whether series in the variable own over B, series themselves, take the polynomials over K in the variables names,
    own among them, for constants: where one ring under B has them all, or one has own and another below it the rest.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x, y = QQ['x,y'].gens()
        sage: for B in (PowerSeriesRing(QQ['x'], 'y'), PowerSeriesRing(QQ['y'], 'x')):
        ....:     S = PowerSeriesRing(B, 'x'); print(S(x)[0], S(x)[1], S(x*y)[0], S(x*y)[1])
        0 1 0 y
        x 0 y*x 0
    """
    levels = [{str(n) for n in _s._names(T)} for T in _under(B)[:-1] if type(T).__name__ != "_FractionField"]
    if not _s._ring_coerces(K, _under(B)[-1]):
        return False
    if any(set(names) <= level for level in levels):
        return True
    at = next((i for i, level in enumerate(levels) if own in level), len(levels))
    return any(set(names) - {own} <= level for level in levels[at + 1:])


def in_one_variable(x, R, at):
    """The coefficients in R._base of the polynomial x in two variables, the one numbered at being R's own: they are
    polynomials in the other one, which the base converts by its own rules, by the name or by the place.

    EXAMPLES::

        sage: x, y = QQ['x,y'].gens(); PowerSeriesRing(PowerSeriesRing(QQ, 'z'), 'x')(5*x + y)
        z + 5*x
    """
    P = x.parent()
    T = _s._sa().PolynomialRing(P.base_ring(), str(_s._names(P)[1 - at]))
    c = {}
    for e, a in x.dict().items():
        c.setdefault(int(e[at]), {})[int(e[1 - at])] = a
    n = max(c, default=-1) + 1
    _s._admit_slots(n, "a polynomial as a series")
    out = []
    for i in range(n):
        d = c.get(i, {})
        out.append(R._base(T([d.get(j, 0) for j in range(max(d) + 1)])) if set(d) - {0} else R._coefficient(d.get(0, 0)))
    return out


def _finite_kind(K):
    """(characteristic, whether it is a prime field or Z/n) of a finite ring of numbers, else (0, True)."""
    if not _s._finite(K):
        return 0, True
    p = int(K.characteristic())
    return p, int(K.order()) == p


def _refuse_numbers(x, P, R):
    """TypeError where the numbers of the ring P have no image among those of R: GF(9) takes none of GF(5), and
    polynomials in several variables over GF(9) go to no numbers of another characteristic."""
    (p, prime), (q, simple) = _finite_kind(_under(P)[-1]), _finite_kind(_under(R)[-1])
    many = "MPolynomialRing" in type(P.ring() if type(P).__name__ == "_FractionField" else P).__name__
    if not p or p == q or not (any(x._c) if type(x) is _s.Series else x != 0):
        return
    T = _under(R)[-1]
    if (p % q and not simple if q else T is _s._sa().QQbar or T is _s._sa().AA) or (not q and not prime and many and not (_s._series_base(R._base) and R._name in map(str, _s._names(P.ring() if type(P).__name__ == "_FractionField" else P)))):
        raise TypeError("unable to convert %s to an element of %r" % (x, R))


def _holds_series(B, P):
    """Whether B is, or is built on, a ring of series that contains the ring P of series."""
    return any(_s._series_base(T) and T._name == P._name and _s._ring_coerces(P, T) for T in _under(B))


def converted(x, R, prec):
    """The series, polynomial or fraction x in the ring R of series, where the rule is one of these; else None, for
    R._element.  A power series over numbers converts as the polynomial of its known terms, by the name of the
    variable or else by its place, and keeps its precision; so does a Laurent series, by its place.

    EXAMPLES::

        sage: h = PowerSeriesRing(QQ, 'x').gen(); S = PowerSeriesRing(QQ['x'], 'z')
        sage: S(h), S(O(h^3)), S(1 + h + O(h^3)).precision_absolute(), LaurentSeriesRing(QQ['x'], 'z')(1/h)
        (x, O(z^3), 3, z^-1)
        sage: a, b = GF(5)['x,y'].gens()
        sage: try: PowerSeriesRing(Frac(GF(9, 'c')['y']), 'x')(a/b)
        ....: except TypeError: print("TypeError")
        TypeError

    A Laurent series that is cut off is a power series over the same coefficients in the same variable alone::

        sage: z = LaurentSeriesRing(QQ, 'z').gen(); f = 1 + z + O(z^3); QQ[['z']](f), QQ[['z']](f, prec=2)
        (1 + z + O(z^3), 1 + z + O(z^2))
        sage: for S, g in ((QQ[['z']], 1/z + O(z^3)), (ZZ[['z']], f), (QQ[['w']], f)):
        ....:     try: S(g)
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
        TypeError
        sage: QQ[['w']](O(z^3)), QQ[['w']](O(z^3), prec=2)
        (0, O(w^2))

    A fraction of polynomials in several variables is expanded to the precision asked for::

        sage: a, b = QQ['x,y'].gens(); PowerSeriesRing(Frac(QQ['y']), 'x', default_prec=2)(1/(1 - a*b), prec=4)
        1 + y*x + y^2*x^2 + y^3*x^3 + O(x^4)
        sage: 1/PowerSeriesRing(Zmod(6)['z'], 'y').gen()
        y^-1

    For coefficients that are series, their rings have the same default precision; prec is not negative::

        sage: B, D = (PowerSeriesRing(QQ, 'x', default_prec=n) for n in (5, 8)); z = LaurentSeriesRing(B, 'z').gen()
        sage: PowerSeriesRing(B, 'z')(1 + z + O(z^3))
        1 + z + O(z^3)
        sage: try: PowerSeriesRing(D, 'z')(1 + z + O(z^3))
        ....: except TypeError: print("TypeError")
        TypeError
        sage: try: QQ[['z']](f, prec=-1)
        ....: except ValueError: print("ValueError")
        ValueError
    """
    if _s._symbolic_base(R._base):
        r = _series_of_symbols(x, R) if type(x) is _s.Series else _polynomial_over_symbols(x, R)
        return r if r is None or prec is None else r.add_bigoh(prec)
    if type(x) is not _s.Series:
        P = x.parent()
        if type(_under(P)[-1]).__name__ != "_SymbolicRing":
            _refuse_numbers(x, P, R)
        c = _by_place(x, P, R._base) if type(x).__name__ == "FractionFieldElement" else None
        if c is not None:
            r = _s.Series(R, 0, [c], None)
            return r if prec is None else r.add_bigoh(prec)
        if prec is not None and type(x).__name__ == "MFraction" and _whole(prec) and R._dp < prec:
            T = (_s.LaurentSeriesRing if R._laurent else _s.PowerSeriesRing)(R._base, R._name, int(prec), sparse=R._sparse)
            r = T._element(x, None)
            return _s.Series(R, r._v, r._c, r._prec).add_bigoh(prec)
        return None
    P, B = x._R, R._base
    if P is B:
        return None
    if P._laurent and not R._laurent and x._prec is not None:
        if prec is not None and prec < 0:
            raise ValueError("the precision of a power series is not negative: %s" % (prec,))
        if (P._name, P._dp, P._sparse) == (R._name, R._dp, R._sparse) and P._base == B:
            # (the same coefficients, variable and default precision: the power series that it is, if it is one)
            if (x._v if x._c else x._prec) < 0:
                raise TypeError("%s is not a power series" % (x,))
            return _s.Series(R, x._v, x._c, x._prec if prec is None else _s._minp(x._prec, prec), x._unsaid)
        if not any(map(_s._series_base, _under(B))) or P._name == R._name and _s._same_ring(P._base, B):
            if not x._c:
                if x._unsaid:
                    return _with_unsaid(_s.Series(R, 0, [], max(0, x._prec if prec is None else _s._minp(x._prec, prec))), x)
                return _s.Series(R, 0, [], prec)  # (as Sage: O(z^n) alone is the constant 0 there)
            raise TypeError("unable to convert %s to an element of %r" % (x, R))
    if not is_number_ring(P._base):
        # (series in y over k[x] are constants where the coefficients hold k[x][y])
        if P._laurent or not _s._poly_base(P._base) or _s._series_base(B) or P._name in _s._names(P._base):
            return None
        from _sage_common_ring import lies_in
        try:
            Q = _s._sa().PolynomialRing(P._base, P._name)
        except NotImplementedError:
            return None  # (a ring that is not available here lies in none)
        if not lies_in(Q, B):
            return None
        r = _s.Series(R, 0, [B(Q([0] * x._v + list(x._c)))], x._prec)
        return r if prec is None else r.add_bigoh(prec)
    if P._laurent and not R._laurent:
        W = _s.PowerSeriesRing(P._base, P._name, P._dp, sparse=P._sparse)
        c = None
        if any(_s._series_base(T) and T._laurent for T in _under(B)):
            c = R._attempt(x)
        elif x._v >= 0 and _holds_series(B, W):
            c = B(_s.Series(W, x._v, x._c, x._prec, x._unsaid))  # (a power series, that B has)
        elif x._v >= 0 and x._prec is None and type(B).__name__ != "PolynomialRing_" and not _s._series_base(B) and holds_polynomials(B, [P._name], P._base):
            c = B(_s._sa().PolynomialRing(P._base, P._name)([0] * x._v + list(x._c)))
        if c is not None:
            r = _s.Series(R, 0, [c], None)
            return r if prec is None else r.add_bigoh(prec)
    _refuse_numbers(x, P, R)
    r = None
    if _holds_series(B, P) and not (P._laurent and R._laurent and R._name == P._name) and (P._laurent or R._laurent or type(B).__name__ != "_SeriesPolynomialRing"):
        c = B(x)
        r = _s.Series(R, 0, [c], None)
        if x._prec is not None and not _s._series_base(B) and _s._is_zero(c):
            r = r.add_bigoh(x._prec)  # (a polynomial over series has no O(x^3) as its 0)
    elif not P._laurent:
        if holds_polynomials(B, [P._name], P._base):
            r = _s.Series(R, 0, [B(_s._sa().PolynomialRing(P._base, P._name)([0] * x._v + list(x._c)))], x._prec)
        else:
            r = _with_unsaid(_s.Series(R, x._v, [R._coefficient(c) for c in x._c], x._prec), x)
    elif R._laurent:
        # (x^n*u, u with a constant term: z^n*S(u), u as the power series that it is; its O(x^k) is one of R,
        # but where u is an element of the coefficient ring)
        u = _unit_part(x)
        own = _s._same_ring(u._R, B) and u._R._dp == B._dp
        e = R._element(u if own else _s.Series(u._R, 0, u._c, None), None)
        r = _s.Series(R, e._v + x._v, e._c, None if own or x._prec is None else x._prec)
        r = r if own else _with_unsaid(r, x)
    elif x._prec is not None and not any(_s._series_base(T) for T in _under(B)):
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    return r if r is None or prec is None else r.add_bigoh(prec)


def _with_unsaid(r, x):
    """r, the series x as it is written in another ring, with the coefficients O(p^n) that x does not write; the first
    that the other ring doesn't have cuts r off.

    EXAMPLES::

        sage: z = PowerSeriesRing(Zq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
        sage: PowerSeriesRing(Zq(9, 4, names='a').fraction_field(), 'z')(f)[2], PowerSeriesRing(Qp(3, 4), 'z')(f)  # sagebrush only
        (O(3^4), O(z^5))
        sage: K = Qq(9, 4, names='a'); f = PowerSeriesRing(K, 'z')([1, K(0, 0), K(0, -1)], 3); f, PowerSeriesRing(Zq(9, 4, names='a'), 'z')(f)[1]  # sagebrush only
        (1 + O(3^4) + O(z^3), O(3^0))
        sage: z = LaurentSeriesRing(K, 'z').gen(); PowerSeriesRing(Zq(9, 4, names='a'), 'z')(z/81 - z/81 + z^2/243 - z^2/243 + O(z^3))  # sagebrush only
        O(z^2)
        sage: f = 1 + z - 1 + z^2 - z^2 + O(z^4); g = LaurentSeriesRing(Qq(9, 4, names='a'), 'z')(f); g[0], g[2]  # sagebrush only
        (O(3^4), O(3^4))
    """
    if not x._unsaid:
        return r
    R, unsaid = r._R, dict(r._unsaid or {})
    for e, c in sorted(x._unsaid.items()):
        if e < 0 and not R._laurent:
            continue  # (a pole O(p^n) counts as 0)
        try:
            unsaid[e] = R._coefficient(c)
        except (TypeError, ValueError):
            r = r.add_bigoh(e)
            break
    return _s.Series(R, r._v, r._c, r._prec, unsaid) if R._unramified else r


def polynomial_over_series(x, R):
    """The polynomial x over a ring of series in the ring R of series: its coefficients converted to the coefficient
    ring of R, whatever its variable is called, unless its own ring lies in that one, a constant then.  Beside SR the
    coefficients are symbolic constants.  None for R._element's rules (a constant polynomial is its coefficient).

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: P = PowerSeriesRing(QQ, 'x')['y']; y = P.gen(); x = P(P.base_ring().gen())
        sage: for B in (QQ['x'], SR['y'], PowerSeriesRing(QQ, 'z'), PowerSeriesRing(P.base_ring(), 'y')):
        ....:     S = PowerSeriesRing(B, 'x'); f = S(x*y + 1); print([f[i] for i in range(2)], S(x)[0])
        [1, x] x
        [1, x] x
        [1, z] z
        [1 + x*y, 0] x
        sage: L = LaurentSeriesRing(SR, 'x'); f = L(x + y); f[0], f[1]
        (x, 1)
        sage: try: L(x*y)
        ....: except TypeError as e: print(e)
        unable to convert x*y to an element of Laurent Series Ring in x over Symbolic Ring
    """
    P, B = x.parent(), R._base
    K, c = P.base_ring(), x.list()
    if len(c) > 0 and type(B.ring() if _is_fraction_field(B) else B).__name__.startswith("MPolynomialRing"):
        # (Sage takes no 0 into polynomials in several variables over SR that way, and nothing but numbers into those
        # over inexact fields: refused as well, for the variable is only by its place the series variable)
        if any(map(_s._is_zero, c)) if _s._symbolic_base(B) else _bottom_kind(B) == "inexact" and any(a._v or len(a._c) > 1 for a in c if not _s._is_zero(a)):
            raise TypeError("unable to convert %s to an element of %r" % (x, R))
    for T in _under(B)[:-1]:
        if (type(T).__name__ == "_SeriesPolynomialRing" or _s._series_base(T)) and _s._names(T) == _s._names(P) and _s._ring_coerces(K, T.base_ring()):
            return _s.Series(R, 0, [B(x)], None)
    if not _s._symbolic_base(B):
        def takes(T):
            """Whether the coefficients, Laurent series, lie in the ring T of series, where they are no polynomials."""
            return _s._series_base(T) and (T._laurent or T._name == K._name and _s._same_ring(T._base, K._base))

        n = not is_number_ring(K._base)
        if n and _s._series_base(B) and is_number_ring(B._base) and B._name != K._name:
            return None
        if "MPolynomialRing" in type(B).__name__ and not n and holds_polynomials(B, [K._name], K._base):
            if any(a._prec is not None or a._v < 0 for a in c):
                return None
            Q = _s._sa().PolynomialRing(K._base, K._name)
            return _s.Series(R, 0, [B(Q([0] * a._v + list(a._c))) for a in c], None)
        if K._laurent and type(B).__name__ != "_FractionField" and not any(map(takes, _under(B))):
            return None  # (polynomials over QQ((x)) go to series over QQ((y)), but to none over QQ[[y]], as in Sage)
        return None if len(c) < 2 else _s.Series(R, 0, [B(a) for a in c], None)
    out = []
    for a in c:
        if not _s._series_base(B):
            if a._prec is not None and len(c) > 1:
                raise TypeError("unable to convert %s to an element of %r" % (x, R))
            b = constant_beside_symbols(B, a, True)
            if b is None:
                return None
        else:
            b = R._symbol(a)
        out.append(b)
    if R._laurent and type(B).__name__ == "_SymbolicRing" and len(out) > 1 and _s._is_zero(out[0]):
        # (Sage converts x + y, but not y or x*y: refused as well, for y is only by its place the series variable)
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    return _s.Series(R, 0, out, None if _s._series_base(B) or not c else c[0]._prec)


def refuse_pole(x, R):
    """A TypeError for a fraction x of polynomials in y over a ring of series that has a pole at y = 0, for Laurent
    series R too, and over SR for one that is 0 there: y is only by its place the variable of R.  Not where the ring
    of coefficients of R is that of x, or has the fraction as a constant.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: F = Frac(PowerSeriesRing(QQ, 'x')['y']); y = F.gen(); L = LaurentSeriesRing(QQ['x'], 'z', default_prec=3)
        sage: L(1/(1 + y)), L(y + 1)
        (1 - z + z^2 + O(z^3), 1 + z)
        sage: try: L(1/y)
        ....: except TypeError as e: print(e)
        unable to convert 1/y to an element of Laurent Series Ring in z over Univariate Polynomial Ring in x over Rational Field
    """
    names = _s._names(x.parent())
    if any(_is_fraction_field(T) and type(T.ring()).__name__ == "_SeriesPolynomialRing" and _s._names(T.ring()) == names for T in _under(R._base)):
        return  # (a constant: y is the variable of the coefficients)
    if _s._same_ring(x.numerator().parent().base_ring(), R._base):
        return  # (the coefficients are the same: 1/y is z^-1, as for fractions of polynomials in two levels)
    n, d = (next((i for i, c in enumerate(p.list()) if not _s._is_zero(c)), None) for p in (x.numerator(), x.denominator()))
    if n is not None and (n < d or type(R._base).__name__ == "_SymbolicRing" and n > d):
        raise TypeError("unable to convert %s to an element of %r" % (x, R))


def _unit_part(x):
    """The power series u with x = t^n*u, n the valuation of the Laurent series x in t."""
    P = x._R
    return _s.Series(_s.PowerSeriesRing(P._base, P._name, P._dp, sparse=P._sparse), 0, x._c, None if x._prec is None else x._prec - x._v, x._unsaid and {e - x._v: c for e, c in x._unsaid.items()})


def _polynomial_over_symbols(x, R):
    """The element x of a ring of polynomials over SR, or of its fractions, in the ring R of series with SR below: by the
    names of the variables where its ring lies in the coefficients.  None for the rules of R._element: of the
    polynomials in one variable that is then the series variable, and of other elements.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x, y = SR['x,y'].gens(); S = PowerSeriesRing(SR['y'], 'x'); S(x*y + y), S(SR['y'].gen()), S(SR['z'].gen())
        (y + y*x, y, x)
        sage: for R in (PowerSeriesRing(SR['y'], 't'), PowerSeriesRing(SR, 'x')):
        ....:     try: R(x + y)
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
    """
    import _sage_common_ring as _r
    P = _r._parent(x)
    if not _r.over_symbols(R, P) or _r._nested(R) and _r._flat(P):
        return None  # (series over series over series: _by_variables, as over numbers)
    if _constants(P, R):
        return _s.Series(R, 0, [_r.by_names(P, R)(x)], None)
    if _is_fraction_field(P) and _constants(P.ring(), R):
        # (a fraction that the coefficients have no fractions for lies in them if its denominator divides)
        c = _r.by_names(P.ring(), R)
        c = c(x.numerator()) / c(x.denominator())
        if _is_fraction_field(c.parent()) and not _is_fraction_field(R._base) and c.denominator() == 1:
            c = c.numerator()
        if not _s._same_ring(c.parent(), R._base):
            raise TypeError("unable to convert %s to an element of %r" % (x, R))
        return _s.Series(R, 0, [c], None)
    if any(map(_s._series_base, _under(R._base))):
        return R._by_variables(x) if type(x).__name__ == "MPolynomial" else None
    if _is_fraction_field(P) and _is_fraction_field(P.ring().base_ring()) and len(x.denominator().list()) == 1:
        d = x.denominator().list()[0]
        return R(x.numerator() if d == 1 else P.ring()([a / d for a in x.numerator().list()]))
    if type(x).__name__ == "_TowerPolynomial" and _is_fraction_field(P.base_ring()):
        # (y of SR(x)[y] is the series variable, by its place, and x goes where the coefficients have SR(x), by its name; into
        # series in x over SR itself x is that variable, and then y has no image)
        c, K = x.list(), P.base_ring()
        if type(R._base).__name__ == "_SymbolicRing" and R._name in _s._names(K.ring()):
            if len(c) == 1:
                return R(c[0])
            c = c and [None]
        out = [None if a is None else _constant_number(a, False) for a in c]
        N = R._base.ring() if _is_fraction_field(R._base) else R._base
        if _constants(K, R):
            out = [R(a)[0] if b is None else b for a, b in zip(c, out)]
        elif not _r._flat(N) and _constants(K.ring(), R):
            out = [_r.by_names(K.ring(), R)(a.numerator()) if b is None and a.denominator() == 1 else b for a, b in zip(c, out)]
        elif _r._poly(N) and N.base_ring() is K.ring().base_ring() and len(_s._names(N)) == len(_s._names(K.ring())) == 1:
            # (one variable to the other, as SR['x'](SR['y'].gen()) has it)
            out = [R._base(a if N is not R._base else a.numerator()) if b is None and (N is not R._base or a.denominator() == 1) else b for a, b in zip(c, out)]
        if any(a is None for a in out):
            raise TypeError("unable to convert %s to an element of %r" % (x, R))
        return _s.Series(R, 0, [R._base(a) for a in out], None)
    return R._by_variables(x) if type(x).__name__ == "MPolynomial" else None


def _constants(P, R):
    """Whether the elements of the ring P over SR are coefficients of the ring R of series: polynomials in several
    variables at once wherever the coefficients have these variables, in any order."""
    import _sage_common_ring as _r
    B = R._base
    return _r.lies_in(P, B) or _r._flat(P) and not any(map(_s._series_base, _under(B))) and set(_r._all_names(P)) <= set(_vars_under(B.ring() if _is_fraction_field(B) else B))


def refuse_precision(x, R):
    """TypeError for a coefficient x of the Laurent series ring R, a polynomial or fraction over SR, that is
    converted together with a precision, as in Sage.

    EXAMPLES::

        sage: x, y = SR['x,y'].gens(); L = LaurentSeriesRing(Frac(SR['x,y']), 't'); L(1/(x + y)), L(1, prec=2)
        ((1/(x + y)), 1 + O(t^2))
        sage: try: L(1/(x + y), prec=2)
        ....: except TypeError: print("TypeError")
        TypeError
    """
    import _sage_common_ring as _r
    P = _r._parent(x) if _s._symbolic_base(R._base) else None
    if P is not None and _r.over_symbols(R, P) and not (_r._nested(R) and _r._flat(P)) and _constants(P.ring() if _is_fraction_field(P) else P, R):
        # (SR[x] beside Laurent series in x: refused only where it is the very ring of the coefficients)
        own = not _is_fraction_field(P) and _s._names(P) == (R._name,)
        if any(_s._same_ring(T, P) for T in ((R._base,) if own else _under(R._base))) or not (own or _is_fraction_field(P)):
            raise TypeError("unable to convert %s to an element of %r with a precision" % (x, R))


def _series_of_symbols(x, R):
    """The series x over numbers, or polynomials over such, in the ring R of series over SR, or over polynomials or
    series over it, in another variable: a constant, its variable a symbol, with the precision of x; a Laurent series
    z^n times such a constant.  None where R or a ring under it has series in the variable of x (they are the same by
    their names), and for numbers that are no symbols."""
    P = x._R
    if P._name in [T._name for T in (R, *_under(R._base)) if _s._series_base(T)] or P._laurent and not R._laurent:
        return None
    u = _unit_part(x) if P._laurent and x._c else x
    c = constant_beside_symbols(_s._sa().SR, u) if u._c else _s._sa().SR(0)
    if c is None:
        return None
    import _sage_common_ring as _r
    n = x._v if u is not x else 0
    return _s.Series(R, n, [_r.constant_of_symbols(R._base, c)] if u._c else [], x._prec)


def _by_place(x, P, B):
    """The fraction x of polynomials in one variable over GF(p) in the coefficient ring B, when that is a field of
    fractions of polynomials in one variable over other numbers, or series over one: numerator and denominator by
    their coefficients, whatever the variables are called.  Else None.

    EXAMPLES::

        sage: x = GF(5)['x'].gen(); PowerSeriesRing(Frac(QQ['y']), 'x')(1/(x + 2))
        1/(y + 2)
    """
    K, chain = P.ring().base_ring(), _under(B)
    while _s._series_base(chain[0]):
        chain = chain[1:]
    if len(chain) != 3 or type(chain[0]).__name__ != "_FractionField" or not is_number_ring(K) or len(_s._names(chain[1])) > 1 or len(_s._names(P.ring())) > 1:
        return None
    if not _finite_kind(K)[0] or not _finite_kind(K)[1] or _s._ring_coerces(P, chain[0]):
        return None
    n, d = (chain[0](chain[1]([int(c) for c in f.list()])) for f in (x.numerator(), x.denominator()))
    return None if d == 0 else B(n / d)


def _whole(n):
    """Whether the precision n is a number, not infinity."""
    try:
        return int(n) == n
    except (TypeError, ValueError, OverflowError):
        return False


def is_number_ring(K):
    """Whether K has no variable: numbers of some kind."""
    return len(_under(K)) == 1 and type(K).__name__ != "_SymbolicRing"


def _by_names(x):
    """{{(variable, exponent), ...}: number} for x, exact and with no name twice, else None."""
    if type(x) is _s.Series:
        if x._prec is not None:
            return None
        parts = [([(x._R._name, x._v + i)], c) for i, c in enumerate(x._c) if not _s._is_zero(c)]
    else:
        P = _s._parents.parent_of(x)
        if type(P).__name__ == "_FractionField":
            return _by_names(x.numerator()) if x.denominator() == 1 else None
        if len(_under(P) if not isinstance(P, type) else ()) < 2:
            return {frozenset(): x} if x != 0 else {}
        names = [str(n) for n in _s._names(P)]
        if len(names) > 1:
            parts = [([(n, int(k)) for n, k in zip(names, e)], c) for e, c in x.dict().items()]
        else:
            parts = [([(names[0], i)], c) for i, c in enumerate(x.list())]
    out = {}
    for e, c in parts:
        inner = _by_names(c)
        if inner is None:
            return None
        e = {n: k for n, k in e if k}
        for f, a in inner.items():
            if any(n in e for n, _ in f):
                return None
            out[f | frozenset(e.items())] = a
    return out


def over_series_polynomials(B):
    """Whether the coefficient ring B is, or is built on, polynomials over series, K[[y]][z]."""
    return any(type(T).__name__ == "_SeriesPolynomialRing" for T in _under(B))


def same_by_names(x, y):
    """Whether two exact elements of rings without a common ring here have the same terms by the names of their
    variables, with equal numbers.

    EXAMPLES::

        sage: s = PowerSeriesRing(QQ['y'], 'x').gen(); f = SR['z'].gen(); s == f, f != s
        (False, True)
    """
    try:
        if len({type(_under(_s._parents.parent_of(o))[-1]).__name__ == "_SymbolicRing" for o in (x, y)}) > 1:
            return False  # (the symbol x is no variable x of a ring)
        a, b = _by_names(x), _by_names(y)
        return a is not None and b is not None and a.keys() == b.keys() and all(bool(a[e] == b[e]) for e in a)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError):
        return False


def rests_on_rounding(x, y):
    """Whether x == y, by the names of the variables, would compare the rounded image of an irrational element of
    an embedded number field with a rounded number: that is left open, a NotImplementedError, where the element
    has no image among those numbers.  (In AA and QQbar the images are exact.)

    EXAMPLES::

        sage: K = QuadraticField(2, 's'); a = K.gen()*PowerSeriesRing(K, 'x').gen()
        sage: a == AA(sqrt(2))*PowerSeriesRing(AA, 'x').gen(), a == PowerSeriesRing(RR, 'x').gen()^2
        (True, False)
        sage: a == RR(sqrt(2))*PowerSeriesRing(RR, 'x').gen()  # sagebrush only
        True

    (There the field's numbers have images in RR.  Sage says False: its image of s is a neighbor of the nearest double.)
    """
    P, Q = (_s._inexact_parent(o) or _s._parents.parent_of(o) for o in (x, y))
    A, B = (_under(R)[-1] for R in (P, Q))
    A, B = (_under(R.base_ring())[-1] if type(R).__name__ == "PolynomialRingInexact" else R for R in (A, B))
    if _kind(B) == "nf":
        x, y, A, B = y, x, B, A
    if _kind(A) != "nf" or _kind(B) != "inexact" or _embedded_real(A) is None:
        return False
    precs = [(o._prec, o._R._name) for o in (x, y) if type(o) is _s.Series]
    p = min((p for p, _ in precs if p is not None), default=None)
    if p is not None and p > 0 and len({n for _, n in precs}) == 1:
        # (known terms alone can tell the two apart: 1 + a*t + O(t^3) is no number)
        x, y = (_s.Series(o._R, o._v, o._c[:max(p - o._v, 0)], None) if type(o) is _s.Series else o for o in (x, y))
    a, b = _by_names(x), _by_names(y)
    if a is None or b is None or type(y).__name__ == "PolynomialInexact":
        return True
    return a.keys() == b.keys() and any(any(c.list()[1:]) for c in a.values() if hasattr(c, "list"))


def beside_intervals(f, g, symbols):
    """f == g for two series of which one, at least, has real intervals for numbers and the other symbols, or without
    symbols one of the two a precision: there the general rule by the names would say False without knowing it.
    A rounded number among the symbols can't be compared with an interval, which may contain it: a TypeError.  None
    for other series.

    EXAMPLES::

        sage: S = PowerSeriesRing(SR, 't'); T = PowerSeriesRing(RIF, 't'); S(1) == T(1), S(1) == T(2), S(1) != T(RIF(1, 2))
        (True, False, True)
        sage: for j in (RIF(1), T(1)):
        ....:     try: S(SR(RR(1))) == j
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
        sage: PowerSeriesRing(QQ, 't')(1).add_bigoh(3) == T(1)
        True
    """
    kinds = [type(_under(x._R)[-1]).__name__ for x in (f, g)]
    if "RealIntervalField_" not in kinds or symbols is not ("_SymbolicRing" in kinds) or not symbols and (f._prec is g._prec is None or f._R._name != g._R._name):
        return None
    if symbols:
        x, y = (f, g) if kinds[0] == "_SymbolicRing" else (g, f)
        layers = iter([(T._name, T._laurent) for T in _under(x._R) if _s._series_base(T)])
        if not all(any(n == T._name and (at or not T._laurent) for n, at in layers) for T in _under(y._R)[:-1]):
            return False  # (no common ring)
    p = min((h._prec for h in (f, g) if h._prec is not None), default=None)
    if p is not None:
        f, g = (_s.Series(h._R, h._v, h._c[:max(p - h._v, 0)], None) for h in (f, g))
    if not symbols:
        return same_by_names(f, g)
    a, b = (_by_names(h) for h in ((f, g) if x._R is f._R else (g, f)))
    if a is None or b is None or any(map(_rounded, a.values())):
        raise TypeError("unsupported operand parent(s) for ==: '%r' and '%r'" % (f._R, g._R))
    same = a.keys() == b.keys() and all(b[e].lower() == b[e].upper() and bool(a[e] == b[e].lower().exact_rational()) for e in a)
    return same and not _rounded(f if x._R is f._R else g)  # (a rounded 0 is not the interval 0)


def _rounded(e):
    """Whether the symbolic expression e, or a series or polynomial over such ones, has a rounded number in it."""
    parts = e._c if type(e) is _s.Series else e.operands() if _s._is_symbolic(e) else e.list()
    if parts or not _s._is_symbolic(e):
        return any(map(_rounded, parts))
    try:
        return _s._inexact_parent(e.pyobject()) is not None
    except TypeError:
        return False


def other_order(a, b, R1, R2):
    """The operands in their common ring, one of them a Laurent series in x over a ring of power series in z, and the other
    a polynomial in z whose coefficients have a variable x of their own: k[x][z] beside k[[z]]((x)) goes into
    k[x][[z]]((x)), where the two x are different, and so do its fractions without z below.  Else None.

    EXAMPLES::

        sage: B = QQ['x']['z']; u = Frac(B)(B.gen()); x = LaurentSeriesRing(PowerSeriesRing(QQ, 'z'), 'x').gen()
        sage: u - x, u/x, (u - x).base_ring()
        (z - x, z*x^-1, Laurent Series Ring in z over Fraction Field of Univariate Polynomial Ring in x over Rational Field)
    """
    f, R, o, Q = (a, R1, b, R2) if isinstance(R1, _s.SeriesRing_) else (b, R2, a, R1)
    closed = type(Q).__name__ == "_FractionField"
    W = Q.ring() if closed else Q
    if not (type(f) is _s.Series and R._laurent and type(W).__name__ == "_TowerRing" and not W._symbolic):
        return None
    under, K = _under(R)[1:], W.base_ring()
    at = next((i for i, T in enumerate(under) if _s._series_base(T) and T._name == W._name), None)
    if at is None or under[at]._laurent or not all(map(_s._series_base, under[:at])) or not is_number_ring(under[at]._base):
        return None
    if R._name not in [str(n) for T in _under(K)[:-1] if type(T).__name__ != "_FractionField" for n in _s._names(T)] or not _s._ring_coerces(under[at]._base, K):
        return None
    n, d = (o.numerator(), o.denominator()) if closed else (o, None)
    if closed:
        if len(d.list()) > 1:
            return None
        K, d = _s._sa().FractionField(K), d.list()[0]
    T = _series_over(under[at], K, closed)
    c = _s.Series(T, 0, [K(e) / K(d) if closed else K(e) for e in n.list()], None)
    for S in under[:at][::-1] + [R]:
        T = _series_over(S, T, S._laurent)
        c = _s.Series(T, 0, [c], None)

    def lift(x, T):
        return _s.Series(T, x._v, [lift(e, T._base) for e in x._c], x._prec) if type(x) is _s.Series else T(x)

    f = lift(f, T)
    return (f, c) if R is R1 else (c, f)
