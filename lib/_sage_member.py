"""Which elements are in a ring: `x in R` for Sage mode's rings.

lib/_parents.py loads this at the first question that needs it; the rings call
its member, value_member, polynomial_member and so on, which lead here.
"""

from fractions import Fraction as _Fraction
from sys import modules as _modules

from _parents import (parent_of, _ZZ, _ALGEBRAIC, _FRACTIONS, _INTERVAL, _NUMBER_FIELD, _POLYNOMIALS,
                      _POLYNOMIALS_SERIES, _SERIES, _SEVERAL, _TOWER, _characteristic, _embedded, _finite,
                      _has_embedding, _is_a, _is_real, _layer, _over_symbols, _parent_QQ, _rational, _ring_characteristic,
                      _series_value)

# (classes for _is_a, which keeps its answers by the tuple's id: no tuple made on the way)
_POLYNOMIALS_FRACTIONS = _POLYNOMIALS + _FRACTIONS
_OF_VARIABLES = _POLYNOMIALS_SERIES + _FRACTIONS
_SERIES_FRACTIONS_SEVERAL = _SERIES + _FRACTIONS + _SEVERAL
_ALGEBRAIC_FIELDS = _NUMBER_FIELD + _ALGEBRAIC


def _number_field(B):
    nf = _modules.get("_sage_nf")
    return nf is not None and (isinstance(B, nf.NumberField_absolute) or nf._is_tower_field(B))


def _apart(R, x):
    """Whether x, an element of a ring over another one, has no ring in common
    with R: a polynomial in several variables over a field of characteristic
    0, or a fraction of such, against a ring of positive characteristic
    (ZZ['x,y'] maps to GF(5)['x,y'], QQ['x,y'] doesn't), and a fraction
    against a ring over Zmod(6), which is no domain."""
    p = _ring_characteristic(R)
    if not p:
        return False
    if _is_a(x, _SEVERAL) and x.parent().base_ring() is not _ZZ[0] and not _characteristic(x):
        return True
    return _is_a(x, _FRACTIONS) and not _prime(p)


def _prime(p):
    import _sage_ff
    return _sage_ff._is_prime(p)


_EXTENSIONS = ("UnramifiedExtensionElement", "EisensteinExtensionElement")


def _ground_member(R, x):
    """Whether x, of an extension of Qp or Zp, is in R, that is ZZ or QQ: by its value in Qp.

    Sage finds no number of positive valuation of a ramified extension there::

        sage: W.<w> = Qp(3, 2).extension(QQ['y'].gen()^2 - 3); K.<t> = Qq(9, 2)
        sage: [c in ZZ for c in (W(1), W(0), W(3), w^2, w, K(3), t)], W(1/3) in QQ
        ([True, True, False, False, False, True, False], True)
    """
    if type(x).__name__ == _EXTENSIONS[1] and x and x.valuation() > 0:
        return False
    c = x._ground()
    return c is not None and c in R


def member(R, x):
    """Whether x is in the ring R: x converts into R and the result equals x
    (Sage's rule for `x in R`).

    EXAMPLES::

        sage: 1/2 in GF(5), 7 in GF(5), GF(3)(1) in GF(5), 4/2 in ZZ
        (False, True, False, True)
        sage: 2 in GF(9, 'b'), [1] in GF(9, 'b'), "1" in QQ, QQ['x'](3) in ZZ
        (True, False, False, True)
        sage: K.<a> = QuadraticField(2); 1/2 in K, a in K, a in QQ, K(3) in QQ
        (True, True, False, True)
        sage: QQ['x,y'](2) in GF(5), ZZ['x,y'](2) in GF(5), QQ['x'].fraction_field()(1) in QQ
        (False, True, True)
    """
    if type(x) is not int:
        # (a string or a sequence converts into some rings, but is no number)
        if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
            return False
        if parent_of(x) is R:
            return True
        if type(x).__name__ == "QuotientRingElement" and (R is _ZZ[0] or R is _parent_QQ()):
            return member(R, x._f)  # (a constant of QQ[x,y]/I)
        kind, c = (None, None) if isinstance(x, _Fraction) else _layer(x)
        if kind == "constant" and not _is_a(x, _SERIES):
            return not _apart(R, x) and c in R
        if kind == "other" and not _is_a(x, _SERIES):
            return False
        if type(x).__name__ == "Polynomial_padic":
            if type(R).__name__.startswith(("Unramified", "Eisenstein")):
                from _sage_padic_ext import constant_value
                c = constant_value(x, R)
                return c is not None and c in R
            return x.degree() <= 0 and x[0] in R
        if R is _ZZ[0] and type(x).__name__ in _EXTENSIONS:
            return _ground_member(R, x)
    try:
        return bool(R(x) == x)
    except (TypeError, ValueError, ArithmeticError):
        return False


def number_field_member(K, x):
    """Whether x is in the number field K: an element of K, a rational number
    (of any ring), a real number (rational at its precision, as in QQ), or an
    algebraic number that K's embedding gives.

    EXAMPLES::

        sage: K.<a> = QuadraticField(5); 1.5 in K, AA(1/2) in K, SR(1/2) in K, sqrt(5) in K, sqrt(2) in K
        (True, True, True, True, False)
        sage: K['y'](a) in K, QQ['y'].gen() in K, GF(7)(1) in K, SR.var('t') in K
        (True, False, False, False)
        sage: N.<b> = NumberField(QQ['x']('x^2 - 5')); 1/2 in N, 0.5 in N, SR(2) in N, N(1/2) in RR
        (True, False, False, False)
    """
    if type(x) is int or parent_of(x) is K:
        return True
    if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
        return False
    kind, c = _layer(x)
    if kind is not None:
        if kind == "constant" and _is_a(x, _FRACTIONS) and _is_a(c, _NUMBER_FIELD) and c._is_rational():
            return True
        return kind == "constant" and not _is_a(x, _SERIES) and c in K
    if _is_a(x, _NUMBER_FIELD):
        P = x._K  # (x may be an element of an order)
        if P == K or not (_has_embedding(P) and _has_embedding(K)):
            return P == K
        # (one of the two fields contains the other, and the value is in K)
        import _sage_nf_more
        image = _sage_nf_more._embedded_image
        return image(x, K) is not None or image(K.gen(), P) is not None and _sage_nf_more._embedded_convert(x, K) is not None
    if _is_real(x) or _is_a(x, _ALGEBRAIC) or getattr(parent_of(x), "_symbolic_ring", False):
        # (these have no ring in common with a field that isn't embedded in the complex numbers)
        if not _has_embedding(K):
            return False
    if _is_real(x):
        return _finite(x)
    if _rational(x) is not None:
        return True
    try:
        K(x)  # (exact, for a number of AA, QQbar or SR)
        return _is_a(x, _ALGEBRAIC) or bool(getattr(parent_of(x), "_symbolic_ring", False)) or bool(K(x) == x)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return False


def value_member(R, x):
    """Whether x is in R, a ring of inexact numbers or the symbolic ring: x
    converts, rounded or not (1/3 and pi are in RR), unless it is a residue,
    an interval or NaN.

    EXAMPLES::

        sage: 1/3 in RR, pi in RR, I in RR, GF(5)(1) in RR, "1" in RR, RIF(1) in RDF
        (True, True, False, False, False, False)
        sage: float('nan') in RR, RR('nan') in RR, 1/3 in RealField(100)
        (False, True, True)
        sage: float('nan') in CDF, RDF('nan') in SR, complex(1, 0) in RR, complex(1, 1) in RR
        (True, False, True, False)
        sage: sqrt(2) in SR, QQbar(2).sqrt() in SR, GF(5)(1) in SR, [1] in SR
        (True, True, False, False)
        sage: a = QuadraticField(5).gen(); a in RR, a in SR, NumberField(QQ['x']('x^2 - 5'), 'b').gen() in RR
        (True, True, False)
    """
    if type(x) is not int and not isinstance(x, _Fraction):
        symbolic = getattr(R, "_symbolic_ring", False)
        if R is _parent_QQ() and type(x).__name__ in _EXTENSIONS:
            return _ground_member(R, x)
        if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
            return False
        if parent_of(x) is R:
            return True
        if symbolic and _over_series(x):
            return False
        kind, c = _layer(x)
        if kind is not None and _characteristic(x):
            return False
        if kind is not None and not symbolic:
            if _is_a(x, _SERIES):
                # (Sage has a series that is an integer in RR and CC, and none in RDF)
                return not getattr(R, "_machine_double", False) and not _is_a(c := _series_value(x), _SERIES) and c in _ZZ[0]
            return kind == "constant" and c in R
        if _characteristic(x):
            return False
        if symbolic:
            if _is_a(x, _POLYNOMIALS) and _is_a(_one(x.base_ring()), _NUMBER_FIELD) and not _has_embedding(x.base_ring()):
                return False
            if _is_a(x, _TOWER) and x.parent()._symbolic and x.degree() > 0:
                return False
            if hasattr(x, "nrows"):
                return x.nrows() == x.ncols() and _all_in(x.list(), R)
            if _is_a(x, _INTERVAL):
                return bool(x.lower() == x.upper())
            if _is_a(x, _ALGEBRAIC) or _is_a(x, _FRACTIONS) or _is_a(x, _INTERVAL) or _is_a(x, _POLYNOMIALS):
                return True
            if isinstance(x, float) and x - x != 0 and (x == x or not hasattr(x, "exact_rational") and type(x) is not float):
                return False
        elif _is_a(x, _INTERVAL):
            return False
        if _is_a(x, _NUMBER_FIELD):
            return _embedded(x, not (symbolic or hasattr(R, "_complex_member")))
        if not symbolic and _is_real(x):
            return x == x or hasattr(R, "_complex_member")
        if isinstance(x, complex) and not x.imag and not hasattr(x, "parent"):
            return not getattr(R, "_machine_double", False) or hasattr(R, "_complex_member")
    try:
        R(x)
        return True
    except (TypeError, ValueError, ArithmeticError):
        return False


def rounded_layer(n, d):
    """_parents._layer of the fraction n/d in one variable, n and d of one degree or n = 0, over a ring of rounded numbers,
    where no common factor is cancelled.

    EXAMPLES::

        sage: x = RR['x'].gen(); y = RR['x']['y'].gen(); [f in RR for f in (2*x/x, 2*y/y, 0/y, y/(y + 1), x*y/y)]
        [True, True, True, False, False]
        sage: y = Frac(QQ['x'])['y'].gen(); x = y.parent()('x'); f = (x + y)/(RR(1/3)*x + y); f in RR, f in ZZ, f in QQ['x']
        (False, False, False)
        sage: g = 0.1*(x + 3*y)/(x + 3*y); g in RR, (g + 1/x) in RR, ((y + 0.1/x)/(y + 0.2/x)) in CC
        (True, False, False)
    """
    if not n:
        K = n.parent().base_ring()
        while hasattr(K(1), "constant_coefficient"):
            K = K.base_ring()
        return "constant", K(0)  # (the zero of its numbers: that of CC is not in QQ)
    try:
        if hasattr(n.leading_coefficient(), "constant_coefficient") or _is_a(n.leading_coefficient(), _FRACTIONS):
            c = _quotient_of_coefficients(n, d)
            return ("other", None) if c is None else ("constant", c)
        if not _proportional(n, d):
            return "other", None
    except ValueError:
        return "other", None  # (over a field of fractions a common factor is cancelled, up to rounding)
    c = n.leading_coefficient() / d.leading_coefficient()
    return ("constant", c) if c and c - c == 0 else ("other", None)


def _proportional(n, d):
    """Whether the polynomials n and d over real or complex numbers, neither of them 0, are proportional: the products
    of each one's coefficients with the leading coefficient of the other, of the numbers as they are stored, rounded
    to the precision of the ring. Nothing over- or underflows there.

    EXAMPLES::

        sage: from _sage_member import _proportional  # sagebrush only
        sage: x = RR['x'].gen(); c = 1e-200; _proportional(7*x + 7, 10*x + 10), _proportional(c*x + c, c*x + 2*c)  # sagebrush only
        (True, False)
    """
    (K, f), (_, g) = _numbers_in(n), _numbers_in(d)
    if f.keys() != g.keys():
        return False
    e = max(f)
    a, b = [f.pop(e)], [g.pop(e)]  # (the leading ones first)
    a, b = a + list(f.values()), b + [g[k] for k in f]
    p = int(K.precision()) if hasattr(K, "precision") else 53

    def stored(c):
        """(m, e): the real number c is m*2^e."""
        if hasattr(c, "_m"):
            if c._special:
                raise ValueError
            return int(c._m), int(c._e)
        m, d = float(c).as_integer_ratio()
        return m, 1 - d.bit_length()

    def plus(x, y):
        (m, e), (k, f) = x, y
        if not m or not k:
            return x if m else y
        if abs(m).bit_length() + e < abs(k).bit_length() + f:
            m, e, k, f = k, f, m, e
        if abs(m).bit_length() + e - abs(k).bit_length() - f > 5 * p:
            k, f = (1 if k > 0 else -1), e - 3 * p  # (it decides a half at most)
        g = min(e, f)
        return (m << e - g) + (k << f - g), g

    def rounded(x):
        m, e = abs(x[0]), x[1]
        if not m:
            return 0, 0
        b = m.bit_length() - p
        if b > 0:
            r = m & (1 << b) - 1
            m, e = m >> b, e + b
            m += r > 1 << b - 1 or r == 1 << b - 1 and m & 1
        b = (m & -m).bit_length() - 1
        return (m >> b if x[0] > 0 else -(m >> b)), e + b

    def times(x, y):
        product = lambda u, v: (u[0] * v[0], u[1] + v[1])
        m, e = product(x[1], y[1])
        return rounded(plus(product(x[0], y[0]), (-m, e))), rounded(plus(product(x[0], y[1]), product(x[1], y[0])))
    try:
        a, b = [[(stored(c.real()), stored(c.imag())) for c in f] for f in (a, b)]
    except (ValueError, OverflowError):
        return False  # (infinite or undefined)
    return all(times(x, b[0]) == times(a[0], y) for x, y in zip(a, b))


def _numbers_in(f):
    """(K, {exponents: number}): the numbers in the polynomial f, whatever layers of polynomials it has, and their ring.
    Coefficients in a field of fractions are read as polynomials; a ValueError where one has another denominator than 1.

    EXAMPLES::

        sage: from _sage_member import _numbers_in  # sagebrush only
        sage: y = RR['x,z']['y'].gen(); x = y.parent()('x'); _numbers_in(3*x*y + 2)  # sagebrush only
        (Real Field with 53 bits of precision, {(0, (0, 0)): 2.00000000000000, (1, (1, 0)): 3.00000000000000})
    """
    K = f.parent().base_ring()
    if type(f).__name__ == "MPolynomial":
        terms = {tuple(int(i) for i in e): c for e, c in f.dict().items()}
    else:
        terms = {i: c for i, c in enumerate(f.list()) if c}
    if any(_is_a(c, _FRACTIONS) for c in terms.values()):
        if any(c.denominator() != 1 for c in terms.values()):
            raise ValueError("a fraction among the coefficients")
        K, terms = K.ring(), {e: c.numerator() for e, c in terms.items()}
    if not hasattr(K, "gens") or not hasattr(K(1), "constant_coefficient"):
        return K, terms
    out = {}
    for e, c in terms.items():
        K, inner = _numbers_in(c)
        for i, v in inner.items():
            out[e, i] = v
    return K, out


def _quotient_of_coefficients(n, d):
    """n/d where it is in the field of fractions of the coefficients, for nested polynomials n and d of one degree with
    real or complex coefficients: the quotient of their leading coefficients; None where n/d has the variable.  A
    number where the two are proportional (_proportional); otherwise decided by the numbers as they are stored.

    EXAMPLES::

        sage: from _sage_member import _quotient_of_coefficients  # sagebrush only
        sage: y = RR['x,z']['y'].gen(); x = y.parent()('x')
        sage: [_quotient_of_coefficients(*f) for f in ((0.5*y, y), (x*y, y), (x*y + x, 2*y + 2), (x*y + 1, y + 1))]  # sagebrush only
        [0.500000000000000, x, 0.500000000000000*x, None]
    """
    if _proportional(n, d):
        (_, f), (_, g) = _numbers_in(n), _numbers_in(d)
        e = max(f)
        c = f[e] / g[e]
        return c if c and c - c == 0 else None
    u, v = n.leading_coefficient(), d.leading_coefficient()
    from _sage_nthroot import _exact_numbers
    terms = [_numbers_in(f)[1] for f in (n, d)]
    try:
        F, cs, _ = _exact_numbers([c for f in terms for c in f.values()])
    except (ValueError, OverflowError, TypeError):
        return None  # (infinite or undefined)
    k = len(terms[0])
    f, g = dict(zip(terms[0], cs)), dict(zip(terms[1], cs[k:]))
    top = n.degree()

    def times(p, q):
        """p times the leading coefficient of q, by the exponents of the variable and of the coefficients."""
        out = {}
        for (i, e), c in p.items():
            for (j, h), a in q.items():
                if j == top:
                    m = i, _sum_of(e, h)
                    out[m] = out.get(m, 0) + c * a
        return {m: c for m, c in out.items() if c}
    if times(f, g) != times(g, f):
        return None
    if not getattr(v, "is_constant", bool)():
        return u / v
    return u * (1 / _numbers_in(v)[1].popitem()[1])


def _sum_of(a, b):
    """The sum of the exponents a and b of _numbers_in."""
    return tuple(map(_sum_of, a, b)) if isinstance(a, tuple) else a + b


def _names(R):
    """The names of a polynomial ring's variables, as a set."""
    return {str(n) for n in (R.variable_names() if hasattr(R, "variable_names") else (R.variable_name(),))}


def _all_in(cs, B):
    return all(c in B for c in cs)


def _residues_meet(A, B):
    """Whether series over A and polynomials over B, rings of positive characteristic, can be compared: the characteristics
    have a common factor, and two extension fields a common field (a larger one of another prefix is none for Sage).

    EXAMPLES::

        sage: def t(q, **kwds): return PowerSeriesRing(GF(q, **kwds), 'x').gen()
        sage: O(t(4)^2) in GF(8)['x'], 1 + O(t(4)^2) in GF(8)['x'], O(t(4)^2) in GF(16, prefix='w')['x'], O(t(5)^2) in Zmod(1)['x']
        (True, False, False, False)
    """
    import math
    if math.gcd(int(A.characteristic()), int(B.characteristic())) == 1:
        return False
    from _sage_ff import FiniteField_ext, _ff_common
    from _sage_ffmat import _other_prefix
    if isinstance(A, FiniteField_ext) and isinstance(B, FiniteField_ext):
        return not _other_prefix(A, B) and _ff_common(A, B) is not None
    return True


def _over_series(x):
    return type(getattr(x, "_num", x)).__name__ == "_SeriesPolynomial"


def _over_series_member(R, x):
    """Whether x, a polynomial over a ring of series or a fraction of such,
    is in R: a ring in one variable has the zero alone (one over the reals
    every number), a ring of Laurent series the constants, any other ring
    what it converts to an equal element.

    EXAMPLES::

        sage: T = QQ['x']['y']; y = T.gen(); t = QQ[['x']].gen(); u = y + t; c = u - u + 3
        sage: [z in R for z in (u, c, 1/u, u + O(t^2)) for R in (T, QQ['x,y'], QQ['x,y,z'], T.fraction_field(), QQ['x'], QQ[['x']])]
        [True, True, True, True, False, False, True, True, True, True, False, False, False, False, False, True, False, False, True, True, True, True, False, False]
    """
    f = getattr(x, "_num", x)
    if hasattr(R, "_laurent"):
        if f is not x or not R._laurent or not x.is_constant():
            return False
    elif len(_names(getattr(R, "_R", R))) == 1 and not hasattr(getattr(R, "_R", R), "_inner"):
        if f is not x or not x.is_constant() or _names(getattr(R, "_R", R)).isdisjoint((x._ring._name, x._ring._base._name)):
            return False
        return not x or _inexact(R.base_ring()) and _over_series_member(R.base_ring(), x)
    if f is not x and x._den == 1:
        return _over_series_member(R, f)
    try:
        r = R(x)
        if type(R).__name__ == "MPolynomialRing_" and len(_names(R)) > 2:
            # (QQ['x,y,z'] has what QQ['x,y'] has)
            from _sage_poly import PolynomialRing
            S = PolynomialRing(R.base_ring(), [x._ring._base._name, x._ring._name])
            return set(S.variable_names()) <= _names(R) and not x._ring._base._laurent and _over_series_member(S, f)
        return bool(r == x)
    except (TypeError, ValueError, ArithmeticError):
        return False


def polynomial_member(R, x, B=None):
    """Whether x is in the polynomial ring R: a polynomial in R's variables
    with its coefficients in R's base ring, or an element of the base ring.
    (B: the ring for the coefficients, if not R's.)

    EXAMPLES::

        sage: R = GF(5)['x']; 1/2 in R, 7 in R, GF(3)(1) in R, [1, 2] in R, "x" in R
        (False, True, False, False, False)
        sage: ZZ['x'].gen() in R, QQ['x'].gen() in R, GF(5)['y'].gen() in R, GF(5)['y'](3) in R
        (True, False, False, False)
        sage: 1/2 in ZZ['x'], 1/2 in QQ['x'], 2 in RR['x'], x^2 + 1 in QQ['x'], sqrt(2)*x in QQ['x']
        (False, True, True, True, False)
        sage: QQ['x'].gen() in QQ['x,y'], QQ['x,y'].gen(1) in QQ['x'], QQ['x,y'].gen(0) in QQ['x']
        (True, False, True)
        sage: QQ[['x']].gen() in QQ['x'], QQ['x,y'](2) in GF(5)['x,y'], ZZ['x,y'](2) in GF(5)['x,y']
        (True, False, True)
        sage: u = QQ[['x']].gen(); u + O(u^2) in QQ['x'], u/2 + O(u^2) in ZZ['x'], u + O(u^2) in QQ['x,y']
        (True, False, False)
        sage: O(u^2) in GF(5)['x'], O(ZZ[['x']].gen()^2) in GF(5)['x'], O(GF(5)[['x']].gen()^2) in GF(7)['x']
        (False, True, False)
        sage: t = GF(5)[['x']].gen(); O(t^2) in GF(5)['x'], 1 + t + O(t^3) in ZZ['x'], O(t^2) in GF(7)['x'], O(t^2) in GF(5)['y']
        (True, True, False, False)
        sage: x = SR.var('x'); x in QQ['x,y'], (x == 1) in QQ['x,y'], (x == 1) in QQ['x']['y']
        (True, False, False)

    An exact power series over an extension of Zp or Qp is in none but 0; one that is cut off is where its terms are::

        sage: x = PowerSeriesRing(Qq(9, 4, names='a'), 'x').gen(); f = x + O(x^3)
        sage: x in ZZ['x'], x in QQ['x'], f in ZZ['x'], f in QQ['x'], x - x in ZZ['x'], 0*x in ZZ['x'], ZZ['x'].gen() in x.parent()
        (False, False, False, True, False, True, True)
    """
    if B is None:
        B = R.base_ring()
    if type(x) is int:
        return x in B
    if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
        return False
    if parent_of(x) is R:
        return True
    if _over_series(x):
        return _over_series_member(R, x)
    if _is_a(x, _SERIES) and not x._R._laurent and x._c:
        E = type(x._R._base).__name__
        if E.startswith("Unramified") and B is _ZZ[0] or x._prec is None and E.startswith(("Unramified", "Eisenstein")):
            return False  # (Sage has no polynomial over ZZ for the first; of the others, it finds no exact one equal but 0)
    if _apart(R, x):
        return False
    if type(x).__name__ == "QuotientRingElement":
        # (a constant of QQ[x,y]/I is in QQ[x], not in QQ[t], as in Sage)
        return x._f.is_constant() and not _names(R).isdisjoint(_names(x._f.parent())) and (
            not x._f or not _is_a(_one(B), _POLYNOMIALS + _FRACTIONS)) and polynomial_member(R, x._f, B)
    if hasattr(R, "_symbolic") and hasattr(R, "_inner"):
        return _tower_member(R, _over_one(x), B)
    if _is_a(x, _TOWER):
        return _tower_in(x, R)
    several = hasattr(R, "ngens") and R.ngens() > 1
    if several and _is_a(_one(B), _POLYNOMIALS_FRACTIONS) and x in B:
        return True  # (t is in QQ['t']['x,y'])
    if _is_a(x, _SEVERAL) and _is_a(x, _POLYNOMIALS) and x.is_constant() and _is_a(c := x.constant_coefficient(), _POLYNOMIALS_FRACTIONS):
        return c in R
    nf = _modules.get("_sage_nf")
    if several and nf is not None and nf._is_tower_field(B):
        if _is_a(x, _SERIES):
            return False
        if _rational(x) == 0:
            return True
    if several and _is_a(x, _INTERVAL) and _is_a(_one(B), _NUMBER_FIELD):
        return x._lo == x._hi and x._lo.denominator == 1 and _has_embedding(B)
    if several and _inexact(B):
        # (Sage's RR['x,y'] has the zero of every ring, and no fraction or series that isn't constant)
        if not isinstance(parent_of(x), type) and not hasattr(x, "nrows") and x == 0:
            return True
        if _layer(x)[0] == "other" and _is_a(x, _FRACTIONS) or _is_a(x, _SERIES) and (
                _layer(x)[0] != "constant" or x._R._laurent or x._R._name not in _names(R) or _is_a(x._R._base(0), _POLYNOMIALS_SERIES)):
            return False
    if _is_a(x, _FRACTIONS):
        x = _over_one(x)
        n, d = (x, 1) if _is_a(x, _TOWER) else (x.numerator(), x.denominator())
        if B is _ZZ[0] and _characteristic(x):
            return False
        if d == 1 or several and not n and not _inexact(B) and _is_a(x, _SEVERAL):
            return polynomial_member(R, n, B)  # (0/x over RR keeps its denominator)
        if d.degree() > 0 and _is_a(n, _TOWER):
            # (nothing is cancelled over rounded numbers: 0.5*y/y)
            kind, c = _layer(x)
            return kind == "constant" and c in R
        if d.degree() > 0 or not several and B is R.base_ring() and not hasattr(R, "_laurent"):
            return False
        d = d.constant_coefficient()
        if isinstance(d, int):
            d = _parent_QQ()(d)
        return _names(n.parent()) <= _names(R) and _all_in([c / d for c in n.coefficients()], B)
    if _is_a(x, _SERIES):
        c = _series_value(x)
        if not x._R._laurent and _names_of(c) == _names(R):
            return polynomial_member(R, c, B)
        if x._prec is not None and not several and not x._R._laurent and _names(R) == {x._R._name} and not _over_symbols(B) and (
                not _is_a(_one(B), _POLYNOMIALS_SERIES) and not _is_a(x._R._base(0), _POLYNOMIALS_SERIES)):
            # (the polynomial of its known coefficients equals it as far as it is known, as Sage: O(x^2) is in QQ['x'])
            b, c = _ring_characteristic(B), _characteristic(x)
            if c and b and not _residues_meet(x._R._base, B):
                return False
            if c and b and not any(x._c) and _residues_meet(B, x._R._base):
                return True  # (GF(4)'s O(x^2) is in GF(8)['x'], its 1 + O(x^2) is not, as Sage)
            return (not c or bool(b) or B is _ZZ[0]) and _all_in(x._c or [x._R._base(0)], B)
        if x._R is B or x._R._laurent or x._prec is not None or x._R._name not in _names(R) or _is_a(x._R._base(0), _POLYNOMIALS_SERIES):
            return x in B
        if _characteristic(x) and B is not _ZZ[0] and not _ring_characteristic(B):
            return False
        if (x._prec is not None or not any(x._c)) and B is not _ZZ[0] and x._R._base is not _ZZ[0] and _ring_characteristic(B) != _ring_characteristic(x._R._base):
            return False  # (O(x^2) of QQ[[x]] is not in GF(5)['x'])
        return _all_in(x._c, B)
    if _is_a(x, _POLYNOMIALS):
        P, C = x.parent(), x.base_ring()
        # (a coefficient 1 of QQ is in GF(5) and x is in ZZ['x'] and GF(5)['x'] alike, but QQ['x'] and GF(5)['x']
        # have no common ring for their variable)
        if x.degree() > 0 and B is not _ZZ[0] and C is not _ZZ[0]:
            b, c = _ring_characteristic(B), _ring_characteristic(C)
            if b != c and not (b and c):
                return False
        theirs, ours = _names(P), _names(R)
        if not (theirs <= ours or ours <= theirs):
            return False  # (a constant of QQ['y'] equals no element of QQ['x'])
        used = {str(v) for v in x.variables()} if _is_a(x, _SEVERAL) else theirs if x.degree() > 0 else set()
        return used <= ours and _all_in(x.coefficients() or [x.constant_coefficient()], B)
    if getattr(parent_of(x), "_symbolic_ring", False):
        if getattr(x, "_gaussian", False) and _is_a(_one(B), _NUMBER_FIELD):
            return x in B
        if x in B:
            return True
        if x.is_relational():
            return False  # (x == 1 converts, to x - 1)
        p = _ring_characteristic(B)
        if _number_field(B) and not _has_embedding(B):
            return False
        if p:
            q = _rational(x) if several else None
            return q is not None and q.denominator() == 1 and q.numerator() % p == 0
        try:
            if several or R.ngens() != 1:
                f = R(x)
                return _all_in(f.coefficients(), B) and (_is_a(_one(B), _NUMBER_FIELD) or bool(f == x))
            R(x)
            return True
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False
    if type(x).__name__ == "Polynomial_padic":
        if x.parent().variable_name() not in _names(R):
            return False
        if x.degree() > 0 and not several:
            return not _ring_characteristic(B) and _all_in(x.list(), B)
    if _characteristic(x) == 1 and _ring_characteristic(B) > 1:
        return False  # (the zero ring's 0)
    return x in B


def _over_one(x):
    """The polynomial that a fraction x of nested polynomials over rounded numbers is, where its denominator is a number
    or x is 0: such a fraction keeps its denominator, 2.0/4.0.  Any other x as it is.

    EXAMPLES::

        sage: from _sage_member import _over_one  # sagebrush only
        sage: y = RR['x']['y'].gen(); _over_one(y/2), _over_one(1/y), _over_one(5)  # sagebrush only
        (0.500000000000000*y, 1.00000000000000/y, 5)
    """
    if _is_a(x, _FRACTIONS) and _is_a(n := x.numerator(), _TOWER) and _modules["_sage_frac"]._rounded_ring(n.parent()):
        f = _modules["_sage_frac"]._over_number(n, x.denominator()) if n else n
        return x if f is None else f
    return x


def _tower_in(x, R):
    """Whether x, a polynomial over a polynomial ring, a field of fractions
    or SR, is in the ring R: its variable and each of its coefficients are."""
    if x.degree() <= 0:
        c, P = _number(x), x.parent()
        names = _names(P) if P._symbolic else _names(P) | _names(P._inner)
        return c in R and (x.parent()._symbolic or _is_a(c, _POLYNOMIALS_FRACTIONS) or bool(names & _names(R)))
    if x.parent()._symbolic and not getattr(R, "_symbolic", False) and not getattr(R, "_symbolic_ring", False):
        return False
    p, q = _characteristic(x), _ring_characteristic(R)
    if p != q and (p or x.parent()._symbolic or x.parent()._inner.base_ring() is not _ZZ[0]) and not (
            p and _over_integers(R)):
        return False
    return _modules["_sage_poly"].PolynomialRing(_ZZ[0], x.parent().variable_name()).gen() in R and _all_in([_number(c) for c in x.list()], R)


def _number(c):
    """c, or its value when it is a constant of a ring over a ring; a
    polynomial in several variables as one in those it has."""
    while _is_a(c, _POLYNOMIALS_FRACTIONS):
        if _is_a(c, _FRACTIONS) and c.denominator() == 1:
            c = c.numerator()
        elif _layer(c)[0] == "constant":
            c = _layer(c)[1]
        else:
            break
    if _is_a(c, _SEVERAL) and _is_a(c, _POLYNOMIALS):
        names, used = [str(v) for v in c.parent().variable_names()], {str(v) for v in c.variables()}
        if len(used) < len(names):
            keep = [i for i, v in enumerate(names) if v in used]
            return _modules["_sage_poly"].PolynomialRing(c.base_ring(), [names[i] for i in keep])(
                {tuple(e[i] for i in keep) if len(keep) > 1 else e[keep[0]]: k for e, k in c.dict().items()})
    return c


def _over_integers(R):
    """Whether the numbers under the ring R are the integers."""
    while hasattr(R, "base_ring") and R.base_ring() is not R and R is not _ZZ[0]:
        R = R.base_ring()
    return R is _ZZ[0]


def _one_order(a, b):
    """Whether the variables a and b of two rings, each in its ring's order,
    have one common order: t, u and s, t have s, t, u; s, u and s, t have two."""
    a, b = list(a), list(b)
    while a and b:
        if a[0] == b[0]:
            del a[0], b[0]
        elif (a[0] in b) == (b[0] in a):
            return False  # (either one first, or neither)
        else:
            del (b if a[0] in b else a)[0]
    return True


def _order(P):
    """The variables of a polynomial ring, those of its coefficients first."""
    A = getattr(P, "_inner", None)
    names = P.variable_names() if hasattr(P, "variable_names") else (P.variable_name(),)
    return [str(v) for v in (A.variable_names() if A is not None else ())] + [str(v) for v in names]


def _same_blocks(P, R):
    """Whether P and R are polynomials in one variable over polynomials in the same variables: the order inside
    QQ['s,u'] is no order of a tower."""
    p, r = getattr(P, "_inner", None), getattr(R, "_inner", None)
    return p is not None and r is not None and P.variable_name() == R.variable_name() and _names(p) == _names(r)


def _is_field_of_fractions(B):
    """Whether the ring B is the field of fractions of a polynomial ring."""
    return type(B).__name__ == "_FractionField" or _is_a(_one(B), _FRACTIONS)


def _numbers(P):
    """The ring of the numbers under P, polynomials or fractions over others."""
    while _is_a(_one(P), _OF_VARIABLES) or _is_field_of_fractions(P):
        P = P.base_ring()
    return P


def _no_map(P, R):
    """Whether the numbers under P and R are in fields of numbers without a map: QQ(i) and AA, or a number field
    without an embedding and the reals."""
    K, L = _numbers(P), _numbers(R)
    if not _is_a(_one(K), _NUMBER_FIELD):
        return _is_a(_one(L), _NUMBER_FIELD) and not _has_embedding(L) and (
            _is_a(_one(K), _ALGEBRAIC) or not getattr(K, "is_exact", lambda: True)())
    if not _is_a(_one(L), _ALGEBRAIC_FIELDS):
        return not _has_embedding(K) and not getattr(L, "is_exact", lambda: True)()
    try:
        return not _modules["_sage_mpoly"]._base_coerces(K, L)
    except NotImplementedError:
        return True


def _generic(P):
    """Whether P is a ring in several variables over AA or an inexact field: Sage's answers for these follow no
    order of the variables, and the coefficients decide here."""
    return hasattr(P, "variable_names") and not hasattr(P, "_inner") and (
        _is_a(_one(P.base_ring()), _ALGEBRAIC) or not getattr(P.base_ring(), "is_exact", lambda: True)())


_DECIDED = ("IntegerRing_class", "RationalField", "_RealField", "RealField_", "RealDoubleField_", "ComplexField_",
            "ComplexDoubleField_", "_AlgebraicRealField", "_AlgebraicField", "NumberField_absolute", "FiniteField_ext", "_SymbolicRing")


def _by_variables(R, x):
    """Whether _tower_variables decides about x in R: R has one coefficient
    variable, and the numbers under R and x are in ZZ, QQ, a number field, AA,
    QQbar, a finite field, SR, or real or complex ones.  (Sage's answers for other
    rings, and beside QQ['s,u']['t'], follow no rule that is known here.)"""
    if not R._symbolic and len(_order(R)) > 2:
        return False
    P = x._R._base if _is_a(x, _SERIES) else parent_of(x.numerator() if _is_a(x, _FRACTIONS) else x)
    return all(type(N).__name__ in _DECIDED or type(N).__name__ == "IntegerModRing_" and _prime(_ring_characteristic(N))
               for N in ([_numbers(P)] if R._symbolic else [_numbers(P), _numbers(R)]))


def _tower_variables(R, x, B):
    """What the variables of x, a polynomial or a power series, say about x in
    R, a ring over a polynomial ring or its fractions: whether x is in R, or
    None if the coefficients decide.  Sage compares the two in a ring that
    both map to, and there is one if the variables have one common order."""
    t = R.variable_name()
    if _is_a(x, _FRACTIONS) and not R._symbolic:
        P, K = parent_of(x.numerator()), _numbers(R)
        N = _numbers(P)
        if getattr(N, "_symbolic_ring", False) and _is_a(x.numerator(), _SEVERAL):
            # (x of the fractions of SR['x,y'] is no x elsewhere, and SR has no map from a field without an embedding)
            if _is_a(_number(x), _POLYNOMIALS_FRACTIONS) or _is_a(_one(K), _NUMBER_FIELD) and not _has_embedding(K):
                return False
        elif type(N).__name__ == "_AlgebraicRealField" and _is_a(_one(K), _NUMBER_FIELD) and K.gen() not in N:
            return False  # (QQ(i) has no map to AA)
    if _is_a(x, _SERIES) and R._symbolic:
        return None if _over_symbols(x._R._base) and x._R._name == t else False
    if not R._symbolic and _is_a(x, _SERIES_FRACTIONS_SEVERAL) and _over_symbols(
            x._R._base if _is_a(x, _SERIES) else parent_of(x.numerator() if _is_a(x, _FRACTIONS) else x)):
        return None
    if not _is_a(x, _SERIES) and hasattr(P := parent_of(x.numerator() if _is_a(x, _FRACTIONS) else x), "variable_names") \
            and not hasattr(P, "_inner") and _is_a(_one(P.base_ring()), _OF_VARIABLES):
        # (QQ['s']['t,u'], no tower here)
        if not _is_a(x, _FRACTIONS):
            return None
        return True if x in B else None if x.denominator() in B and _tower_member(R, x.numerator(), B) else False
    if _is_a(x, _SERIES) and not x._R._laurent and not _is_a(_one(x._R._base), _OF_VARIABLES):
        v = x._R._name
        if v != t and v != _order(R)[0]:
            return False  # (its coefficients go to the powers of the first variable)
        P = _modules["_sage_poly"].PolynomialRing(x._R._base, v)
        return _tower_member(R, P([0] * min(x._v, 1) + list(x._c)), B)  # (t^(10^9) as t: the coefficients decide)
    if _is_a(x, _FRACTIONS) and not R._symbolic and x.denominator() == 1:
        n = x.numerator()
        if not _is_a(n, _POLYNOMIALS):
            return _tower_member(R, n, B)
        P, t = n.parent(), R.variable_name()
        mine, ours = _order(P), _order(R)
        if set(mine) <= set(ours[:-1]) and _is_field_of_fractions(R.base_ring()):
            return n in B and x.denominator() in B
        if len(ours) > 2 and mine[0] in ours[:-1] and len(mine) == 1 and _characteristic(x) and _over_integers(R):
            return _all_in(n.list(), _ZZ[0])  # (Sage maps GF(5)(s) to the fractions of GF(5)['s,u'])
        if not _tower_member(R, n, B) or _generic(P) and not _tower_member(R, x.denominator(), B):
            return False
        if not _one_order(mine, ours) and not _same_blocks(P, R):
            return (_generic(P) or _generic(getattr(P, "_inner", P))) and x.denominator() in B
        if _no_map(P, R) and (n == 0 or _is_a(n, _SEVERAL)):
            return False
        if t not in mine or hasattr(P, "_inner"):
            return True
        if _is_a(n, _SEVERAL):
            # (s and u of QQ(s,u,t) are in QQ['s,u']['t'], u of QQ(u,t) is not: the first variables of R that P has)
            lead = ours[:next((i for i, name in enumerate(ours) if name == t or name not in mine), 0)]
            return all(n.degree(v) <= 0 for v, name in zip(P.gens(), mine) if name not in lead)
        K, L = P.base_ring(), R._inner.base_ring()
        if _characteristic(x):
            return n.degree() <= 0 and (L is K or _over_integers(R) or x.denominator() in B)
        # (3 as a fraction of QQ(i)(t) is in QQ['s']['t'], and not in AA['s']['t'], which has no map from QQ(i))
        return not _no_map(K, L)
    if not _is_a(x, _POLYNOMIALS):
        return None
    P = x.parent()
    if getattr(P, "_symbolic", False) or R._symbolic:
        # (a variable over SR is no number, and equals no other one)
        if not getattr(P, "_symbolic", False):
            return _is_a(x, _SEVERAL) and x == 0 and not (_is_a(_one(P.base_ring()), _NUMBER_FIELD) and not _has_embedding(P.base_ring())) or None
        return False if (x.degree() > 0 if not R._symbolic else P.variable_name() != t) else None
    A = R._inner
    if hasattr(A, "_inner") or hasattr(getattr(P, "_inner", None), "_inner"):
        return None
    mine, ours = _order(P), _order(R)
    p, q = _characteristic(x), _ring_characteristic(R)
    if p != q and not (p and _over_integers(R)) and not (q and _over_integers(P)):
        return None
    multi = _modules["_sage_mpoly"]
    try:
        if _is_a(x, _SEVERAL):
            if set(mine) <= set(ours) and multi._base_coerces(P.base_ring(), A.base_ring()):
                return None
            return x == 0 and not _no_map(P, R) or None if _one_order(mine, ours) else None if _generic(P) else False
        inside = set(mine) <= set(ours[:-1]) and multi._coerces_into(P, A)
    except NotImplementedError:
        return None
    if mine == ours or _same_blocks(P, R):
        return None
    number = _number(x)
    if not inside and not _one_order(mine, ours):
        if len(set(ours)) > 1 and set(ours) <= set(mine[:-1]) and _generic(P._inner):
            return None if x.degree() <= 0 and not _is_a(number, _POLYNOMIALS) else False  # (the numbers of RR['s,t']['u'])
        # (Sage maps ZZ['u']['s'] to AA['s,u'], the variables in any order, and not to QQ['s,u'])
        if not (len(ours) > 2 and set(mine) <= set(ours[:-1]) and _generic(A)):
            return False
        try:
            if not multi._base_coerces(P.base_ring().base_ring(), A.base_ring()):
                return False
        except NotImplementedError:
            return None
        return None if x.degree() > 0 or not _is_a(number, _POLYNOMIALS) else False
    if P.variable_name() == t and (len(ours) > 2 or t != ours[0]):
        return None
    if x.degree() > 0:
        # (s of a number field's K['s'] is in Frac(QQ['s'])['s'], and not in QQ['s']['s'])
        return (inside or t in ours[:-1] and _is_field_of_fractions(R.base_ring()) and _is_a(_one(P.base_ring()), _NUMBER_FIELD)) and x in B
    return (x == 0 or number in B) and not _no_map(P, R)


def _tower_member(R, x, B):
    """polynomial_member for a polynomial ring over a polynomial ring, a field
    of fractions or SR: x is in the base ring, or its coefficients by the
    variable of R are.

    EXAMPLES::

        sage: T = QQ['s']['t']; u = QQ['u'].gen()
        sage: T(u), u in T, QQ['u'](3) in T, QQ['s'].gen() in T, 1/2 in ZZ['s']['t']
        (t, False, False, True, False)
        sage: QQ['s']['u'].gen() in QQ['s,u']['t'], QQ['t']['s'](1) in T, QQ['u']['s'](1) in T
        (True, False, True)
    """
    by = _is_a(x, _SERIES_FRACTIONS_SEVERAL) or _is_a(x, _POLYNOMIALS)
    by = by and _by_variables(R, x)
    own = _tower_variables(R, x, B) if by else None
    if by and own is None and _is_a(x, _FRACTIONS) and not R._symbolic:
        d = x.denominator()
        if _is_a(d, _SEVERAL) and R.variable_name() in _names(d.parent()) and _is_a(_number(d), _POLYNOMIALS):
            return False  # (1/s of QQ(s,t) is not in Frac(QQ['s'])['t'])
    if own is not None:
        return own
    if not hasattr(x, "nrows") and not (_ring_characteristic(R) and getattr(parent_of(x), "_symbolic_ring", False)) and x in B:
        return True
    name = R.variable_name()
    if _is_a(x, _TOWER) and x.parent().variable_name() != name:
        return _tower_in(x, R)
    if _is_a(x, _POLYNOMIALS):
        p, q = _characteristic(x), _ring_characteristic(R)
        if p != q and not (p and _over_integers(R)) and not (q and _over_integers(x.parent())):
            return False
        if not _is_a(x, _SEVERAL):
            return x.parent().variable_name() == name and _all_in(x.list(), B)
        names = [str(v) for v in x.parent().variable_names()]
        if name not in names:
            return False
        i, parts = names.index(name), {}
        rest = _modules["_sage_poly"].PolynomialRing(x.base_ring(), names[:i] + names[i + 1:])
        for e, c in x.dict().items():
            e = tuple(e)
            parts.setdefault(e[i], {})[e[:i] + e[i + 1:] if len(e) > 2 else e[1 - i]] = c
        return _all_in([_number(rest(d)) for d in parts.values()], B)
    if _is_a(x, _FRACTIONS):
        n, d = x.numerator(), x.denominator()
        if not _tower_member(R, n, B) or not by and d not in B and not (d == 1 and not _is_a(d, _SEVERAL)):
            return False
        d = _number(d)
        if by and (d not in B or d != 1 and _over_integers(n.parent() if _is_a(n, _POLYNOMIALS) else R) and not _is_a(d, _POLYNOMIALS)):
            return False
        if d == 1:
            return True
        d = _parent_QQ()(d) if isinstance(d, int) else d
        own = not _is_a(n, _SEVERAL) and n.parent().variable_name() == name
        try:
            return _all_in([_number(c) / d for c in (n if own else R(n)).list()], B)
        except TypeError:
            return False
    if _is_a(x, _SERIES):
        return not x._R._laurent and x._prec is None and x._R._name == name and _all_in(x._c, B)
    if getattr(parent_of(x), "_symbolic_ring", False) and not _ring_characteristic(R) and not x.is_relational():
        try:
            return bool(R(x) == x)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False
    return False


def fraction_member(F, x):
    """Whether x is in F, the field of fractions of a polynomial ring: a
    fraction whose numerator and denominator are in the ring.

    EXAMPLES::

        sage: F = QQ['x'].fraction_field(); G = GF(5)['x'].fraction_field()
        sage: 1/2 in F, 1/QQ['x'].gen() in F, ZZ['x'].gen() in F, QQ['y'].gen() in F
        (True, True, True, False)
        sage: GF(3)(1) in G, 1/2 in G, 1/5 in G, QQ['x'].gen() in G, "x" in G
        (False, True, False, False, False)
        sage: QQ['x'].gen()/2 in ZZ['x'].fraction_field(), Zmod(6)(1) in ZZ['x'].fraction_field()
        (True, False)
        sage: x = SR.var('x'); 1/x in F, 1/x in G, (1/x == 2) in F, 1/SR.var('y') in F
        (True, False, False, False)
        sage: pi in RR['x,y'].fraction_field(), sqrt(2) in AA['x,y'].fraction_field(), pi in QQ['x,y'].fraction_field()
        (True, True, False)
    """
    R = F.ring()
    if type(x) is int:
        return True
    if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
        return False
    if parent_of(x) is F:
        return True
    if type(R).__name__ == "_SeriesPolynomialRing":
        try:
            return bool(F(x) == x)
        except (TypeError, ValueError, ArithmeticError):
            return False
    if _over_series(x):
        return _over_series_member(F, x)
    if type(x).__name__ == "QuotientRingElement":
        return False  # (Q(3) of Q = QQ[x,y]/I is in QQ[x,y], not in its field of fractions, as in Sage)
    p = _characteristic(x)
    q = _ring_characteristic(R)
    if _apart(F, x) or p and not _prime(p) and (not q or p % q):
        return False
    B = R.base_ring()
    if B is _ZZ[0] and not p and not _is_real(x) and getattr(getattr(parent_of(x), "base_ring", None), "__self__", None) is not None:
        # (coefficients in QQ: a common denominator divides out)
        P = parent_of(x)
        exact = getattr(P.base_ring(), "is_exact", lambda: True)()
        B = _parent_QQ() if exact else B
    if _is_a(x, _FRACTIONS):
        d = x.denominator()
        if q and not p and all(int(_ZZ[0](c)) % q == 0 if c in _ZZ[0] else False for c in d.coefficients()):
            return False  # (1/(5*x) is not in GF(5)(x))
        return polynomial_member(R, x.numerator(), B) and polynomial_member(R, d, B)
    if _is_a(x, _SERIES):
        if _number_field(B):
            if x._R._laurent or x._R._name not in _names(R):
                return False
            if R.ngens() > 1:
                return polynomial_member(R, x, B)
        if x._prec is None and x._R._name in _names(R) and x._c and (x._v or len(x._c) > 1):
            return _all_in(x._c, B)
        c = _series_value(x)
        return not _is_a(c, _SERIES) and fraction_member(F, c)
    if parent_of(x) is _parent_QQ():
        return x.numerator() in R and x.denominator() in R and bool(R(x.denominator()))
    if _number_field(B):
        if _is_a(x, _ALGEBRAIC):
            return x in B
        if getattr(parent_of(x), "_symbolic_ring", False) and not getattr(x, "_gaussian", False) and not _has_embedding(B):
            return False
    r = _rational(x)
    if r is not None:
        # (Sage maps no number of the reals or of SR to a ring of positive characteristic; a rational number of an
        # embedded number field reaches GF(5)(x,y) only)
        if q and not (_is_a(x, _NUMBER_FIELD) and _has_embedding(x._K) and R.ngens() > 1):
            return False
        return fraction_member(F, r)
    if getattr(parent_of(x), "_symbolic_ring", False) and not q and not x.is_relational() and not (
            _is_a(_one(B), _NUMBER_FIELD) and not _has_embedding(B)):
        try:
            F(x)  # (the symbolic 1/x is in QQ(x))
            return True
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            pass  # (or a number of the ring: pi in Frac(RR['x,y']))
    return polynomial_member(R, x, B)


def _maps_to(P, B):
    """Whether the ring P has a canonical map to B, for the rings under the
    exact power series rings: ZZ and QQ, residues, and polynomials over them."""
    if P is B or P is _ZZ[0] or P is int or P is bool:
        return True
    Q = _parent_QQ()
    p, b = _ring_characteristic(P), _ring_characteristic(B)
    C = B
    while hasattr(C, "variable_name") and hasattr(C, "base_ring") and C.base_ring() is not C and not b and C is not Q:
        C = C.base_ring()
    if P is Q:
        return not b and C is not _ZZ[0]
    if _is_a(_one(P), _POLYNOMIALS) and hasattr(B, "base_ring") and _is_a(_one(B), _POLYNOMIALS):
        return _names(P) <= _names(B) and _maps_to(P.base_ring(), B.base_ring())
    if p and p == b and type(P).__name__ == "IntegerModRing_":
        return True
    try:
        return bool(B.has_coerce_map_from(P))
    except (TypeError, NotImplementedError, AttributeError):
        return False


def _inexact(B):
    """Whether the numbers under B, a ring over rings, are inexact."""
    while hasattr(B, "_base") and hasattr(B, "_laurent"):
        B = B._base
    try:
        return not getattr(B, "is_exact", lambda: True)()
    except NotImplementedError:
        return False


def _one(R):
    try:
        return R.one()
    except (AttributeError, TypeError, NotImplementedError):
        return None


def series_member(R, x):
    """Whether x is in R, a ring of power series or Laurent series.  Over an
    exact ring, a power series ring has the elements of the rings that map to
    it, as in Sage: ZZ['x'].gen() is in ZZ[['x']], and QQ(1) is not.

    EXAMPLES::

        sage: S = QQ[['x']]; 1/2 in S, ZZ['x'].gen() in S, 1.5 in S, QQ['y'].gen() in S, GF(5)(1) in S
        (True, True, False, False, False)
        sage: L = LaurentSeriesRing(QQ, 'x'); 1/QQ['x'].gen() in L, 1.5 in L, S.gen() in L, QQ['x,y'](1) in L
        (True, True, True, False)
        sage: T = PowerSeriesRing(QQ['x'], 'y'); QQ['x'].gen() in T, 1/2 in T, AA(1) in T
        (True, True, False)
    """
    B, name = R._base, R._name
    if type(x) is int:
        return True
    if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
        return False
    if type(x).__name__ == "QuotientRingElement":
        return False
    if _over_series(x):
        return _over_series_member(R, x)
    if _is_a(x, _SERIES):
        if _number_field(B) and (x._R._name != name or x._R._laurent and not R._laurent):
            return False
        if x._R._name == name and type(x._R._base).__name__ == "SeriesRing_" and type(B).__name__.startswith("PolynomialRing_"):
            return False  # (a conversion takes them, no coercion does)
        if x._R is R or x._R._name == name:
            return member(R, x)
        kind, c = _layer(x)
        while kind == "constant" and not x._c:
            x = c  # (the zero of a ring over a ring)
            if not _is_a(x, _SERIES):
                return x in B
            kind, c = _layer(x)
        if kind == "constant" and not _is_a(c, _SERIES):
            x = c
        return _in_base(B, x)
    if _inexact(B):
        return polynomial_member(R, x)
    P = parent_of(x)
    if _over_symbols(B) and (getattr(P, "_symbolic_ring", False) or not R._laurent and not (
            _is_a(x, _POLYNOMIALS) and name in _names(P)) and not _is_a(x, _FRACTIONS) and x in B):
        return x in B  # (a variable is a coefficient)
    if _number_field(B):
        if getattr(P, "_symbolic_ring", False):
            return getattr(x, "_gaussian", False) and x in B
        if _is_a(x, _FRACTIONS) and name not in _names(x.numerator().parent()):
            return False
    if not R._laurent:
        if _is_a(x, _FRACTIONS):
            return False
        if _is_a(x, _POLYNOMIALS) and _names(P) == {name} and not _is_a(x, _SEVERAL):
            return _maps_to(P.base_ring(), B) and _all_in(x.list(), B)
        return _maps_to(P, B) and x in B
    if getattr(P, "_symbolic_ring", False):
        q = _rational(x)
        return q is not None and q in B
    if _apart(R, x) or _is_a(x, _SEVERAL) and (_is_a(x, _FRACTIONS) or not _maps_to(P, B)):
        return False
    if _is_a(x, _FRACTIONS) and _names(x.numerator().parent()) == {name}:
        try:
            return bool(R(x).parent() is R) and _all_in(x.numerator().list() + x.denominator().list(), B)
        except (TypeError, ValueError, ArithmeticError):
            return False
    return polynomial_member(R, x) if _names_of(x) == {name} else _in_base(B, x)


def _names_of(x):
    return _names(x.parent()) if _is_a(x, _POLYNOMIALS) else set()


def _in_base(B, x):
    """Whether x is in B by its value, B a power series ring too."""
    if isinstance(B, getattr(_modules["_sage_series"], "SeriesRing_")):
        if _is_a(x, _SERIES) and x._R._name == B._name:
            return x._v >= 0 and _all_in(x._c, B._base)
        return polynomial_member(B, x)
    return x in B


def matrix_member(M, x):
    """Whether x is in M, the matrices of one shape over a ring: a matrix of
    the shape with its entries there, or, for square ones, a scalar (the
    matrix with it on the diagonal, as Sage's equality has it).

    EXAMPLES::

        sage: M = MatrixSpace(GF(5), 2); 1 in M, ZZ['x'](1) in M, 1/2 in M, matrix(2, [1, 2, 3, 4]) in M
        (True, True, False, True)
        sage: 0 in MatrixSpace(QQ, 2, 3), 0 in MatrixSpace(QQ, 2)
        (True, True)
    """
    if hasattr(x, "nrows") and not isinstance(x, type):
        if parent_of(x) is M:
            return True
        return (x.nrows(), x.ncols()) == (M._nrows, M._ncols) and _all_in(x.list(), M._base)
    if _is_a(x, _FRACTIONS) and _number_field(M._base):
        kind, c = _layer(x)
        return M._nrows == M._ncols and kind == "constant" and c in M._base
    # (a scalar on the diagonal needs a square; the integer 0 is every zero matrix)
    return x in M._base if M._nrows == M._ncols else (type(x) is int or parent_of(x) is _ZZ[0]) and x == 0
