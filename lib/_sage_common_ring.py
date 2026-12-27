"""The common ring of a power or Laurent series and another operand when a fraction field of
polynomials is involved: QQ['x'] fractions as coefficients, or 1/(1 + t) beside a series in t.

The rule: the smallest ring that contains both operands by the names of their variables, with
fractions, or Laurent series, where one of the operands has them.  A ring is seen as its ring of
numbers and the list of its variables from inside to outside, each a polynomial variable, a power
series variable or a Laurent series variable, with fraction fields between them.  Two such lists
merge into one that keeps both orders; a map of a domain into a field that is injective extends to
its fractions, n/d to i(n)/i(d), and where it is not (ZZ to GF(p)) the image of d must not be 0.

rewritten from public sources: Sage's reference manual (Coercion: "Discovering new parents";
Power Series Rings and Laurent Series Rings: fraction_field; Power Series: is_unit, common_prec;
Fraction Fields: is_injective), printed answers of Sage 10.10, and the universal property of the
fraction field.

EXAMPLES::

    sage: x = QQ['x'].gen(); t = QQ['x'][['t']].gen(); 1/x + t, (1/x + t).parent()
    (1/x + t, Power Series Ring in t over Fraction Field of Univariate Polynomial Ring in x over Rational Field)
    sage: f = QQ['t'].gen(); s = PowerSeriesRing(Frac(QQ['x']), 't', default_prec=3).gen(); s + 1/(1 - f)
    1 + 2*t + t^2 + O(t^3)
    sage: s/(1/f), (s/(1/f)).parent() is (s + 1/f).parent()  # sagebrush only
    (t^2, True)

Series over series meet a fraction in the outer variable over Laurent series, and a field that one operand
has in one layer stays so over the common numbers::

    sage: s = PowerSeriesRing(QQ[['y']], 'x', default_prec=3).gen(); q = Frac(QQ['x']).gen(); s + 1/(1 + q)
    1 + x^2 + O(x^3)
    sage: (s + 1/(1 + q)).parent()
    Laurent Series Ring in x over Laurent Series Ring in y over Rational Field
    sage: (Frac(RR['a']).gen()*PowerSeriesRing(Frac(QQ['a,b']), 'x').gen()).parent()  # sagebrush only
    Power Series Ring in x over Fraction Field of Multivariate Polynomial Ring in a, b over Real Field with 53 bits of precision

A variable has one place in the common ring; where the names leave none, or a choice, there is no
common ring::

    sage: try: LaurentSeriesRing(Frac(QQ['x']), 't').gen() + QQ['t']['x'].gen()  # sagebrush only
    ....: except TypeError as e: print(str(e)[:42], str(e)[-73:])
    unsupported operand parent(s) for +: 'Laur (they nest their variables in opposite orders; convert one operand first)
"""

import _parents
import _sage_series as _s
import _sage_series_coerce as _c

P, S, L, F = "polynomial", "power", "laurent", "fractions"


class NoCommonRing(TypeError):
    """The rule finds that the two rings have no common ring: == is False."""


class NoImage(ZeroDivisionError):
    """A fraction whose denominator is zero in the common ring: == is False."""


def _unsupported(R):
    return NotImplementedError("a series beside elements of %r is not available in sagebrush yet: fractions are supported beside "
                               "numbers, polynomials and series that are no coefficients of one another" % (R,))


# ---- a ring as its numbers and its layers

def involved(R):
    """Whether a fraction field of polynomials is met on the way from R inward: R is one, or a ring of
    polynomials or series over one.  QQ is a ring of numbers here."""
    while True:
        if _c._is_fraction_field(R):
            return True
        if not (isinstance(R, _s.SeriesRing_) or _poly(R)):
            return False
        R = R.base_ring()


def _poly(R):
    return _c._is_poly_ring(R) or type(R).__name__ == "_TowerRing"


def layered(R):
    """Whether R is a ring of polynomials, over a ring of series too: K[[z]][y], which has no common ring here
    beside fractions, but can contain other rings."""
    return _poly(R) or type(R).__name__ == "_SeriesPolynomialRing"


def describe(R, poly=_poly, numbers=True):
    """(ring of numbers, layers from inside to outside) of the ring R, a layer (kind, names); a series
    variable whose name its own coefficients have already is a variable of its own, x' for x.

    EXAMPLES::

        sage: from _sage_common_ring import describe  # sagebrush only
        sage: describe(Frac(QQ['x'])[['x']])  # sagebrush only
        (Rational Field, (('polynomial', ('x',)), ('fractions', ()), ('power', ("x'",))))
    """
    out = []
    while True:
        if _c._is_fraction_field(R):
            out.append((F, ()))
            R = R.ring()
        elif isinstance(R, _s.SeriesRing_):
            if R._sparse:
                raise _unsupported(R)
            out.append((L if R._laurent else S, (str(R._name),)))
            R = R._base
        elif poly(R):
            out.append((P, tuple(str(n) for n in _s._names(R))))
            R = R.base_ring()
        else:
            break
    if numbers and _c._kind(R) is None and not is_quotient(R) and not (numbers == "symbols" and R is _s._sa().SR):
        raise _unsupported(R)
    layers, seen = [], set()
    for kind, names in reversed(out):
        if kind in (S, L) and names[0] in seen:
            names = (names[0] + "'",)
        seen.update(names)
        layers.append((kind, names))
    return R, tuple(layers)


def _describe(R):
    """describe(R), the symbolic ring a ring of numbers too: for polynomials and fractions over SR beside series over
    such (over_symbols)."""
    return describe(R, _poly, "symbols")


def over_symbols(R, Q):
    """Whether R is a ring of series and Q one of polynomials or fractions, both with SR below: they meet by the names of
    their variables, SR being the ring of numbers.  Nothing in Q is the series variable because of its place.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: y = SR['y'].gen(); v = PowerSeriesRing(Frac(SR['y']), 't').gen(); u = PowerSeriesRing(SR['x'], 't').gen()
        sage: v + y, v*y, v/y, y/(1 + y) + v, v == y, u == y, u - SR['t'].gen()
        (y + t, y*t, 1/y*t, y/(y + 1) + t, False, False, 0)
        sage: try: u + y
        ....: except TypeError: print("TypeError")
        TypeError
        sage: v.parent()(y), u.parent()(y)
        (y, t)
    """
    SR = _s._sa().SR
    return isinstance(R, _s.SeriesRing_) and _poly(Q.ring() if _c._is_fraction_field(Q) else Q) and _c._bottom(R) is SR and _c._bottom(Q) is SR


def known(R):
    """Whether describe() knows the ring R, its numbers and its layers.  Where it doesn't, as for SR or K[[z]][y],
    the rules by the names of the variables have nothing to say, and the other rules go on.

    EXAMPLES::

        sage: from _sage_common_ring import known  # sagebrush only
        sage: known(QQ['x']['y']), known(SR), known(QQ[['z']]['y'])  # sagebrush only
        (True, False, False)
        sage: x = PowerSeriesRing(SR, 'x').gen(); x + QQ['y']['x'].gen(), x == QQ['y']['x'].gen()
        (x + x, False)
    """
    try:
        describe(R)
        return True
    except NotImplementedError:
        return False


def outer_variable(R, Q):
    """Whether the outer variable of Q is the series variable of R, though the coefficients of R have a variable
    of that name: Q is a ring of polynomials A[x], or its fractions, R one of series in x, and the coefficients of R
    have the variables of A and x in another order than A[x] has, so that A[x] doesn't lie in them.  Then x is the
    series variable, and the coefficients in A go into those of R by the names of their variables.

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10.

    EXAMPLES::

        sage: from _sage_common_ring import outer_variable  # sagebrush only
        sage: S = Frac(QQ['x']['y'])[['x']]; outer_variable(S, QQ['y']['x']), outer_variable(S, QQ['x']['y'])  # sagebrush only
        (True, False)
        sage: U = QQ['y']['x']; x = S.gen(); x + U.gen(), x + U(QQ['y'].gen()), x == U.gen()
        (2*x, y + x, True)
    """
    if not isinstance(R, _s.SeriesRing_):
        return False
    known = _s._facts(R, Q)
    if "outer" not in known:
        known["outer"] = _outer_variable(R, Q)
    return known["outer"]


def _outer_variable(R, Q):
    P0 = Q.ring() if _c._is_fraction_field(Q) else Q
    if not _poly(P0) or [str(n) for n in _s._names(P0)] != [str(R._name)]:
        return False
    if _twice(P0):
        # (y over k(y): the outer y is the series variable, unless the coefficients contain the whole ring)
        return not lies_in(Q, R._base)
    if not _poly(P0.base_ring()) and not (over_symbols(R, Q) and _c._is_fraction_field(P0.base_ring()) and lies_in(P0.base_ring(), R._base)):
        return False
    if not known(R._base) and not over_symbols(R, Q):
        # (SR has no levels that an element of A[x] could lie in; K[[y]][z] has, but no common ring here)
        return _by_terms(R, P0) and not lies_in(Q, R._base)
    return _keeps_order(_describe(P0)[1], _describe(R._base)[1]) is False


def _twice(Q):
    """Whether two variables of Q have one name, as in k(y)[y]: no names tell which is which."""
    try:
        names = _names_of(_describe(Q)[1])
    except NotImplementedError:
        return False
    return len(set(names)) < len(names)


def _keeps_order(q, c):
    """Whether the layers c have the variables of the layers q in the same order, those of one layer of both in any:
    k[z,y][x] lies in k[y,z][x], k[y][x] not in k[x,y].  None when a variable is missing."""
    at = {n: (i, j) for i, (_, names) in enumerate(c) for j, n in enumerate(names)}
    before = []
    for _, names in q:
        if not set(names) <= set(at):
            return None
        for j, n in enumerate(names):
            if any(at[p] > at[n] for p in before) or any(at[p] > at[n] and at[p][0] != at[n][0] for p in names[:j]):
                return False
        before += names
    return True


def lies_in(Q, C):
    """Whether the ring of polynomials Q, or its fractions, lies in the coefficient ring C as it stands: C has the
    variables of Q in the same order, fractions where Q has them, and the numbers; polynomials lie in series too.  Another polynomial converts to a
    series over C by its coefficients.

    EXAMPLES::

        sage: from _sage_common_ring import lies_in  # sagebrush only
        sage: F = Frac(QQ['x']['y']); lies_in(QQ['x']['y'], F), lies_in(QQ['y']['x'], F), F[['t']](QQ['y']['x'](QQ['y'].gen()))  # sagebrush only
        (True, False, y)
    """
    if Q is C or _s._same_ring(Q, C):
        return True
    if _poly(Q) and _c._is_fraction_field(Q.base_ring()) and _s._series_base(C) and _s._names(Q) == (C._name,):
        # (F(x)[y] in F(x)[[y]])
        return lies_in(Q.base_ring(), C._base) or _s._ring_coerces(Q.base_ring(), C._base)
    try:
        (A, q), (B, c) = _describe(Q), describe(C, layered, "symbols")
    except NotImplementedError:
        return False
    if _twice(Q):
        # (it lies only in what is built on it)
        while _c._is_fraction_field(C) or layered(C):
            C = C.ring() if _c._is_fraction_field(C) else C.base_ring()
            if _s._same_ring(Q, C):
                return True
        return False
    if any(k in (S, L) for k, _ in c):
        # (level by level too where one of C is a ring of series: k[z][y] in k[[z]][[y]])
        kind = {n: (P, S, L).index(k) for k, names in c if k != F for n in names}
        if not _keeps_order(q, c) or any(k == F or (P, S, L).index(k) > kind[n] for k, names in q for n in names or (None,)):
            return False
    elif not _lies_in(q, c) or A is _s._sa().SR and (i := _closed(q[:len(q) - 1 - (q[-1:] == ((F, ()),))])) and q[:i] != c[:i]:
        return False  # (SR(x)[y] is no part of the fractions of SR['x,y'] in Sage)
    sa = _s._sa()
    return A is B or _closed(c) and A is sa.QQ and B is sa.ZZ or _c.coerces(A, B)


def _lies_in(q, c):
    """lies_in for two lists of layers, their numbers aside; q has no series."""
    if any(k in (S, L) for k, _ in q) or not _keeps_order(q, c):
        return False
    return not _closed(q) or bool(_closed(c)) and set(_names_of(q[:_closed(q)])) <= set(_names_of(c[:_closed(c)]))


def described(R1, R2):
    """describe() of two rings that meet; an outer variable that is the series variable of the other ring
    (outer_variable) has the name that it has there."""
    known = _s._facts(R1, R2)
    if "described" not in known:
        out = [*map(_describe if over_symbols(R1, R2) or over_symbols(R2, R1) else describe, (R1, R2))]
        for i, (R, Q) in enumerate(((R2, R1), (R1, R2))):
            if outer_variable(R, Q):
                base, layers = out[i]
                top = tuple(l for l in layers if l[0] == F and l is layers[-1])
                if top and not R._laurent and not _twice(Q):
                    raise NoCommonRing("the fractions in %s are Laurent series there" % R._name)
                out[i] = base, layers[:len(layers) - len(top) - 1] + ((P, (str(R._name) + "'",)),) + top
            elif over_symbols(R, Q) and R._laurent and R._name in _all_names(Q) and R._name not in _all_names(R._base) and _all_names(Q)[-1] != R._name:
                # (a Laurent series takes a polynomial whose outermost variable is one of its coefficients' for a
                # coefficient, its other variables too: x of SR['x,y'] beside a series in x over SR['y'])
                if _all_names(Q)[-1] not in _all_names(R._base):
                    raise NoCommonRing("the outermost variable is none of the Laurent series'")
                base, layers = out[1 - i]
                out[1 - i] = base, layers[:-1] + ((L, (R._name + "'",)),)
        known["described"] = tuple(out)
    return known["described"]


def _names_of(layers):
    return [n for _, names in layers for n in names]


def _closed(layers):
    """The number of layers in the largest fraction field: those that are coefficients of a field."""
    return max([i + 1 for i, (k, _) in enumerate(layers) if k == F], default=0)


# ---- rings that have no common ring though their numbers do, and quotient rings

def is_quotient(P):
    """Whether P is a quotient K[v]/(f) of polynomials in one variable."""
    return type(P).__name__ == "QuotientRing_" and hasattr(P, "_f")


def _goes_into(R, T):
    """Whether R lies in T by the names of the variables, their numbers aside: T has each variable of R, with
    its kind or a larger one, and R has no fractions."""
    kind = {n: k for k, names in describe(T)[1] for n in names}
    return all(k != F and all(n in kind and (P, S, L).index(k) <= (P, S, L).index(kind[n]) for n in names) for k, names in describe(R)[1])


def apart(R1, R2):
    """Whether two rings have no common ring because of their numbers, as printed answers of Sage 10.10 have it.
    The residue field k of a prime of a number field takes ZZ and Z/n, but no new ring over k is made for the two:
    one of them must be the common ring, so ZZ[[t]] and k[[t]] meet, ZZ[[t]] and a number of k don't.  So it is
    with the zero ring Z/1 and Z/n; beside ZZ there are new rings over Z/1, but none of polynomials in several
    variables at once, and no field goes into it.

    EXAMPLES::

        sage: k = NumberField(QQ['w'].gen()^2 + 1, 'i').primes_above(5)[0].residue_field()
        sage: t = ZZ['x'][['t']].gen(); 1 + 0*t == k(1), 1 + 0*GF(5)['x'][['t']].gen() == k(1), k(1) == 1 + 0*t
        (False, True, False)
        sage: 1 + 0*t == Zmod(1)(0), 1 + 0*Zmod(6)['x'][['t']].gen() == Zmod(1)(0)
        (True, False)
    """
    a, b = _c._bottom(R1), _c._bottom(R2)
    for R, k, Q, o in ((R1, a, R2, b), (R2, b, R1, a)):
        field = type(k).__name__ == "ResidueField"
        if not field and not (type(k).__name__ == "IntegerModRing_" and k.characteristic() == 1) or k is o:
            continue
        if is_quotient(o):
            # (a field with p elements goes into K[v]/(f) by K)
            K = o._R.base_ring()
            return not (K is k or field and k.order() == k.characteristic() and _s._finite(K) and K.is_field() and _s._residue_ring(K, k))
        if _s._residue_ring(k, o) in (None, False):
            return True
        if o is _s._sa().ZZ and not field:
            return any(len(names) > 1 for _, names in describe(Q)[1])
        if o is _s._sa().ZZ or type(o).__name__ == "IntegerModRing_" and not o._is_gf:
            return not _goes_into(Q, R)
    return False


def by_numbers(R1, R2):
    """What the numbers of two rings alone decide, found once for the two: "apart", "quotient" (by_quotient), or None."""
    known = _s._facts(R1, R2)
    if "numbers" not in known:
        known["numbers"] = "apart" if apart(R1, R2) else "quotient" if by_quotient(R1, R2) else None
    return known["numbers"]


def by_quotient(R1, R2):
    """Whether a quotient ring K[v]/(f) holds the numbers of one of the rings, and the rule for their common ring
    is that of with_quotient: not for two elements of one ring, integers, and numbers of the coefficients."""
    a, b = _c._bottom(R1), _c._bottom(R2)
    if not (is_quotient(a) or is_quotient(b)) or _s._sa().SR in (a, b) or any(type(k).__name__ == "QuotientRing_" and not is_quotient(k) for k in (a, b)):
        return False
    return not any(_s._same_ring(R, Q) or Q is _s._sa().ZZ or _s._series_base(R) and _s._same_ring(R._base, Q) for R, Q in ((R1, R2), (R2, R1)))


def with_quotient(R1, R2):
    """(the descriptions of two rings of which one has the numbers Q = K[v]/(f), both over the common quotient
    ring; the variable v).  The other ring goes there when it has the variable v, innermost: v goes to its class,
    QQ['x'][['t']] and QQ['x']/(x^2 + 1) meet in the series over the quotient; and when it lies, by its variables,
    in the ring over Q, which then only has its numbers extended.  A ring that has neither, QQ[['t']] beside a
    number of Q, has no common ring with it.  Fractions in v alone don't go into Q.

    rewritten from public sources: the universal property of the quotient ring, printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = QQ['x'].gen(); i = QQ['x'].quotient(x^2 + 1, 'i').gen(); t = QQ['x'][['t']].gen(); x*t + i, 0*t + x^3 == -i
        (i + i*t, True)
        sage: try: QQ[['t']].gen() + i
        ....: except TypeError: print("TypeError")
        TypeError
    """
    a, b = describe(R1), describe(R2)
    Q = a[0] if is_quotient(a[0]) else b[0]
    v, f = str(Q._R.variable_name()), Q._f
    K = Q._R.base_ring()
    layers, other = [], None
    for d, e in ((a, b), (b, a)):
        if is_quotient(d[0]):
            if v in _names_of(d[1]):
                raise NoCommonRing("the name %s stands for two variables" % v)
            if d[0] is not Q:
                other = d[0]
        elif v in _names_of(d[1]):
            i = next(i for i, (_, names) in enumerate(d[1]) if v in names)
            k, names = d[1][i]
            if k != P or names[0] != v or any(j != P for j, _ in d[1][:i]) or i + 1 < len(d[1]) and d[1][i + 1][0] == F and not _names_of(d[1][:i]) + list(names[1:]):
                raise NoCommonRing("the variable %s has no image in the quotient ring there" % v)
            d = d[0], d[1][:i] + (((P, names[1:]),) if names[1:] else ()) + d[1][i + 1:]
        elif not _goes_into(*(R1, R2) if d is a else (R2, R1)):
            raise NoCommonRing("an element of the quotient ring is no number of the other ring")
        layers.append(d[1])
    c = other._R.base_ring() if other else a[0] if Q is b[0] else b[0]
    try:
        T = K if c is Q or type(c).__name__ == "ResidueField" and _s._residue_ring(K, c) else _c.common_ring(K, c)
    except _c.Undecided:
        T = None
    if T is _s._sa().ZZ and any(k == F for d in (a, b) for k, _ in d[1]):
        T = _s._sa().QQ
    if T is None or _c._kind(T) == "inexact":
        raise NoCommonRing("no quotient ring holds the numbers of both")
    if T is not K:
        A = _s._sa().PolynomialRing(T, v)
        Q = A.quotient(A(_quotient_terms(f, K, T)), Q._name)
    if other and not (str(other._R.variable_name()) == v and Q._f == Q._R(_quotient_terms(other._f, c, T))):
        raise NoCommonRing("the quotient rings have other moduli")
    return (Q, layers[0]), (Q, layers[1]), v


def _quotient_terms(p, K, T):
    """The coefficients over K of the polynomial p, in T."""
    f = Levels((T, ()), 20)
    return [c if K is T else f.number(c, 0) for c in p.list()]


# ---- the common ring of two descriptions

def _numbers(A, B, R1, R2):
    """The common ring of two rings of numbers."""
    try:
        T = _c.common_ring(A, B)
    except _c.Undecided:
        T = None
    if T is None:
        raise NoCommonRing("no ring of numbers holds the coefficients of both")
    if (involved(R1) or involved(R2)) and _c._kind(T) != "padic" and not (T.is_field() if is_quotient(T) else T.is_integral_domain()):
        raise NoCommonRing("fractions need coefficients without zero divisors, and these meet over %r" % (T,))
    return T


def merge(a, b, R1, R2):
    """The description of the common ring of the rings R1 and R2, described by a and b."""
    if a == b:
        return a
    (A, r), (B, s) = a, b
    nr, ns = _names_of(r), _names_of(s)
    # one name, one variable: beside a series whose variable is also a coefficient's, x is the
    # coefficient, and a series in x would be a second reading of it
    for x, y, other in ((nr, ns, s), (ns, nr, r)):
        for n in x:
            if n.endswith("'") and n not in y and any(n[:-1] in names and k in (S, L) for k, names in other):
                raise NoCommonRing("the name %s stands for two variables: a coefficient and a series variable in one operand, a series variable "
                                   "in the other" % n[:-1])
    # numbers: what is over QQ brings only fractions of integers into a fraction field that has none
    # of its variables, and the field has those already
    sa = _s._sa()
    if A is sa.QQ and _closed(s) and not set(nr) & set(_names_of(s[:_closed(s)])):
        A = sa.ZZ
    if B is sa.QQ and _closed(r) and not set(ns) & set(_names_of(r[:_closed(r)])):
        B = sa.ZZ
    base = _numbers(A, B, R1, R2)
    try:
        always = base is sa.SR and not any(over_symbols(R, Q) and _flat(Q) and set(m) <= set(n) for R, Q, n, m in ((R1, R2, nr, ns), (R2, R1, ns, nr)))
        order = _order(r, s, nr, ns, always)
    except NoCommonRing:
        # (one of them lies in the other as it stands, k[x,y][z] in the fractions of k[x,y,z])
        for (K, q), (T, c) in ((b, a), (a, b)):
            if base is T and _lies_in(q, c):
                return T, c
        raise
    kind, marks, numbers = _kinds(r, s, order)
    if numbers and base is sa.ZZ:
        base = sa.QQ
    if marks and _s._is_padic(base):
        raise _unsupported(base)
    return _spelling(base, order, kind, marks, a, b)


def _flat(Q):
    """Whether Q is a ring of polynomials in several variables at once."""
    return _poly(Q) and len(_s._names(Q)) > 1


def _order(r, s, nr, ns, always=False):
    """The one list of the variables that keeps the order of both rings.  A layer of several variables
    orders them only if the other ring lacks one of them, or always (over SR): K[x,y] and K[y][x] have the same
    elements."""
    after = {n: set() for n in nr + ns}
    shared = {frozenset(names) for _, names in r if len(names) > 1} & {frozenset(names) for _, names in s}
    for mine, others, left in ((r, set(ns), True), (s, set(nr), False)):
        named = [names for _, names in mine if names]
        for i, names in enumerate(named):
            for n in names:
                after[n].update(named[i - 1] if i else ())
            if len(names) > 1 and (always or not set(names) <= others or left and frozenset(names) in shared):
                for p, q in zip(names, names[1:]):
                    after[q].add(p)
    order = []
    while len(order) < len(after):
        free = [n for n in after if n not in order and after[n] <= set(order)]
        if not free:
            raise NoCommonRing("they nest their variables in opposite orders; convert one operand first")
        if len(free) > 1:
            raise NoCommonRing("they leave open which variables are the coefficients; convert one operand first")
        order.append(free[0])
    return order


def _marks(layers, order):
    """The variables with a fraction field directly over them: the outermost of the layer it stands on."""
    return {max(layers[i - 1][1], key=order.index) for i, (k, _) in enumerate(layers) if k == F}


def _kinds(r, s, order):
    """({variable: kind}, variables with a fraction field over them, whether the numbers themselves
    have to be a field)."""
    kr, ks = ({n: k for k, names in x for n in names} for x in (r, s))
    mr, ms = _marks(r, order), _marks(s, order)
    kind = {n: max(kr.get(n, P), ks.get(n, P), key=(P, S, L).index) for n in order}
    marks, numbers = set(), False
    for i, n in enumerate(order):
        if n not in mr and n not in ms:
            continue
        j = i
        while j >= 0 and kind[order[j]] != P:
            # (fractions in t beside a series in t: Laurent series, over a field)
            kind[order[j]] = L
            j -= 1
        if j >= 0:
            marks.add(order[j])
        else:
            numbers = True
    return kind, marks, numbers


def _plain(base, order, kind, marks):
    """The same value for every spelling of one ring: in a fraction field all the polynomial variables
    are alike, and its numbers are a field."""
    top = max([i + 1 for i, n in enumerate(order) if n in marks], default=0)
    out, run = [], []
    for i, n in enumerate(order):
        if kind[n] == P:
            run.append(n)
        else:
            out += [tuple(sorted(run)), (kind[n], n)]
            run = []
        if i + 1 == top:
            out += [tuple(sorted(run)), F]
            run = []
    sa = _s._sa()
    return sa.QQ if top and base is sa.ZZ else base, [t for t in out + [tuple(sorted(run))] if t]


def _spelling(base, order, kind, marks, a, b):
    """The common ring written as one of the operands' rings where that has the same elements, over the
    common ring of numbers; else with the fraction field of the operand that has all the variables of the common
    one's; else neighbouring variables of one layer of an operand stay one layer, and the others are nested."""
    want = _plain(base, order, kind, marks)
    fit = []
    for K, layers in (a, b):
        names = _names_of(layers)
        if len(names) == len(order):
            k = {n: c for c, ns in layers for n in ns}
            if _plain(K, names, k, _marks(layers, names)) == want and (K is base or _closed(layers)):
                fit.append((K, layers))
    # (fractions that one ring has as coefficients of polynomials: Sage nests the common field there, over
    # inexact numbers too, where nothing cancels between the levels and a quotient of series outgrows all bounds)
    exact = _c._kind(base) != "inexact"
    inner = [ns for d in (a, b) for (_, ns), (k2, _), (k3, over) in zip(d[1], d[1][1:], d[1][2:])
             if k2 == F and k3 == P and any(kind[n] == P for n in over)] if exact else []
    if not inner and not (fit and exact):
        top = max([i + 1 for i, n in enumerate(order) if n in marks], default=0)
        heads = [layers[:_closed(layers)] for _, layers in (a, b)]
        heads = [h for h in heads if top and all(k in (P, F) for k, _ in h) and sorted(_names_of(h)) == sorted(order[:top])]
        if heads and all(kind[n] == P for n in order[:top]):
            head = min(heads, key=len)
            return base, head + _joined(order[top:], kind, (), a, b)
    if fit:
        best = max(fit, key=lambda d: (d[0] is base, sum(k == F for k, _ in d[1]), -len(d[1])))
        if not (_closed(a[1]) or _closed(b[1])):
            return best
        # (its fractions, and those of inner; the variables of one layer in the merged order, that of the left operand)
        order = list(order)
        marks = _marks(best[1], order) | {max(ns, key=order.index) for ns in inner}
        for k, names in best[1]:
            if len(names) > 1 and not marks & set(names[:-1]):
                at = sorted(order.index(n) for n in names)
                if marks & set(names):
                    marks = marks - set(names) | {names[-1]}
                for i, n in zip(at, names):
                    order[i] = n
    return base, _joined(order, kind, marks, a, b)


def _joined(order, kind, marks, a, b):
    """The layers of the variables in this order: neighbours of one layer of polynomials of an operand are one."""
    together = [set(names) for _, layers in (a, b) for k, names in layers if len(names) > 1]
    out = []
    for n in order:
        if kind[n] == P and out and out[-1][0] == P and any(n in g and out[-1][1][-1] in g for g in together):
            out[-1] = (P, out[-1][1] + (n,))
        else:
            out.append((kind[n], (n,)))
        if n in marks:
            out.append((F, ()))
    return tuple(out)


def closed(d):
    """The description of the ring of quotients by elements of the ring described by d: its fraction
    field, for a ring of series the Laurent series over the fraction field of the coefficients."""
    base, layers = d
    sa = _s._sa()
    if not layers:
        return (sa.QQ if base is sa.ZZ else base), layers
    k, names = layers[-1]
    if k == F:
        return d
    if k == P:
        return base, layers + ((F, ()),)
    base, inner = closed((base, layers[:-1]))
    return base, inner + ((L, names),)


# ---- the ring itself, and the operands in it

class Levels:
    """The ring of a description: the rings of its layers from inside to outside, their generators by
    name, and the maps by name into them."""

    def __init__(self, d, dp, rings=(), v=None):
        # (v: the variable that goes to its class in the quotient ring of numbers; outer: the rings
        # whose outer variable is the series variable, outer_variable)
        self.outer = [Q for R in rings for Q in rings if outer_variable(R, Q)]
        self.base, self.layers = d
        self.v = v
        self.dp = dp
        self.poles = False  # (whether 1/x of A[x] has an image over SR and any coefficients: _pole)
        R = self.base
        self.rings = [R]
        known, self.inner_dp = {}, {}
        for Q in rings:
            q = _describe(Q)
            B = Q
            while B is not q[0]:
                if isinstance(B, _s.SeriesRing_):
                    # (a series among the coefficients keeps the default precision of its own ring)
                    self.inner_dp[str(B._name)] = max(B._dp, self.inner_dp.get(str(B._name), 0))
                B = B.ring() if _c._is_fraction_field(B) else B.base_ring()
            if q[0] is self.base:
                chain = [Q]
                while len(chain) <= len(q[1]):
                    chain.append(chain[-1].ring() if _c._is_fraction_field(chain[-1]) else chain[-1].base_ring())
                for i, T in enumerate(reversed(chain)):
                    known.setdefault(q[1][:i], T)
        for i, (k, names) in enumerate(self.layers):
            T = known.get(self.layers[:i + 1])
            own = dp if i + 1 == len(self.layers) else self.inner_dp.get(names[0], dp) if k in (S, L) else None
            if T is not None and k in (S, L) and T._dp != own:
                T = None
            if T is None:
                T = self._layer(R, k, [n.rstrip("'") for n in names], own)
            self.rings.append(T)
            R = T
        self.ring = R
        self.field = _closed(self.layers)
        self.series = bool(self.layers) and self.layers[-1][0] in (S, L)
        self.name = self.layers[-1][1][0] if self.series else None
        self.gens = [{}]
        for i, (k, names) in enumerate(self.layers):
            g = {n: self.up(c, i, i + 1) for n, c in self.gens[-1].items()}
            if k != F:
                g.update(zip(names, [self.rings[i + 1].gen()] if len(names) == 1 else self.rings[i + 1].gens()))
            self.gens.append(g)
        if v is not None:
            for i, g in enumerate(self.gens):
                g[v] = self.up(self.base.gen(), 0, i)

    def _layer(self, R, k, names, dp):
        sa = _s._sa()
        if k == F:
            try:
                return R.fraction_field()
            except TypeError:
                raise NotImplementedError("the fraction field of %r is not available in sagebrush yet" % (R,)) from None
        if k == P:
            return sa.PolynomialRing(R, names[0]) if len(names) == 1 else sa.PolynomialRing(R, names)
        return (_s.LaurentSeriesRing if k == L else _s.PowerSeriesRing)(R, names[0], dp)

    def up(self, c, i, j):
        """The element c of the ring of level i in that of level j > i, a constant of the layers between."""
        while i < j:
            k, names = self.layers[i]
            T = self.rings[i + 1]
            if k in (S, L):
                c = _s.Series(T, 0, [c], None)
            elif k == P:
                # (never by the name of a variable in c, as conversion might)
                c = T({(0,) * len(names): c}) if len(names) > 1 else T([c])
            else:
                c = T(c)
            i += 1
        return c

    def level(self, names, fractions):
        """The innermost level that has these variables, and fractions if asked."""
        if not fractions and set(names) == {self.v}:
            return 0
        for i, (k, _) in enumerate(self.layers, 1):
            if set(names) - {self.v} <= set(self.gens_names(i)) and (not fractions or k == F):
                return i
        return None

    def gens_names(self, i):
        return _names_of(self.layers[:i])

    def number(self, c, j):
        """The number c at level j."""
        sa = _s._sa()
        K = self.base
        A = _parent(c)
        if is_quotient(K):
            # (the class of a polynomial, or a number of its coefficients)
            p = c._p.list() if type(c).__name__ == "QuotientElement" else [c]
            f = Levels((K._R.base_ring(), ()), self.dp)
            return self.up(K(K._R([f.number(e, 0) for e in p])), 0, j)
        if A is sa.QQ or A is sa.ZZ and not isinstance(c, int):
            c = sa.QQ(c)
            n, d = c.numerator(), c.denominator()
            if K is sa.ZZ and d != 1:
                f = self.level((), True)
                return self.up(self.up(K(n), 0, f) / self.up(K(d), 0, f), f, j)
            if d != 1 and K is not sa.QQ:
                d1 = K(d)
                if not d1:
                    raise NoImage("the denominator %s is zero in %r" % (d, K))
                return self.up(K(n) / d1, 0, j)
            c = n if d == 1 else c
        elif A is not K and not isinstance(c, int):
            c = _c.converter(A, K)(c)
        return self.up(K(c), 0, j)

    def value(self, x, R, j):
        """The element x of the ring R at level j, below the series variable: by name, numbers by the
        ring of numbers, a fraction as the quotient of the images."""
        if R is self.rings[j] or R == self.rings[j]:
            return x
        if type(x).__name__ == "FractionFieldElement" and not _c._is_fraction_field(R):
            # (the coefficients of a numerator over k[y] can be written as fractions)
            R = x.parent()
        if _c._is_fraction_field(R):
            n, d = x.numerator(), x.denominator()
            if d == 1:
                return self.value(n, R.ring(), j)
            f = self.level(_all_names(R), True) or self.level(_all_names(R), False)
            d1 = self.value(d, R.ring(), f)
            if not d1:
                raise NoImage("the denominator %s is zero in %r" % (d, self.rings[f]))
            q = self.value(n, R.ring(), f) / d1
            return self.up(self._pole(q, x, R, f) if isinstance(q, _s.Series) else q, f, j)
        if isinstance(R, _s.SeriesRing_):
            i = self.level(_all_names(R), False)
            return self.up(_s.Series(self.rings[i], x._v, [self.value(c, R._base, i - 1) for c in x._c], x._prec), i, j)
        if not _poly(R):
            return self.number(x, j)
        names = [str(n) for n in _s._names(R)]
        K = R.base_ring()
        # (in the innermost ring that has the variables: sums of polynomials there, not of fractions)
        fractions = involved(R) or self.base is _s._sa().ZZ and _c._bottom(R) is _s._sa().QQ
        i = self.level(_all_names(R), fractions)
        if i is None:
            # (the fractions are those of the coefficients alone, below the variables of R)
            i = self.level(_all_names(R), False)
        i = min(i, j)
        if i and self.layers[i - 1] == (P, tuple(names)) and not fractions:
            T = self.rings[i]
            terms = _terms(x, len(names))
            inner = {e: self.value(c, K, i - 1) for e, c in terms}
            y = T(inner) if len(names) > 1 else T({e[0]: c for e, c in inner.items()})
        else:
            g = [self.gens[i][n] for n in names]
            y = self.up(self.base(0), 0, i)
            for e, c in _terms(x, len(names)):
                c = self.value(c, K, i)
                for h, m in zip(g, e):
                    if m:
                        c = c * h ** m
                y = y + c
        return self.up(y, i, j)

    def image(self, x, R):
        """The element x of R in this ring of series: a series if R has the series variable, else a
        coefficient."""
        if R is self.ring:
            return x
        if R in self.outer:
            return self._by_powers(x, R)
        top = len(self.layers) - 1
        t = self.name
        A = self.rings[top]
        M = self.ring
        if isinstance(R, _s.SeriesRing_) and self.base is _s._sa().SR and t == R._name + "'":
            t = R._name  # (described: the x of the other ring is a coefficient)
        if type(x) is int or t not in _all_names(R):
            return self.value(x, R, top)
        if isinstance(R, _s.SeriesRing_):
            return _s.Series(M, x._v, [self.value(c, R._base, top) for c in x._c], x._prec)
        if _c._is_fraction_field(R):
            n, d = self.image(x.numerator(), R.ring()), self.image(x.denominator(), R.ring())
            if _s._is_zero(d):
                raise NoImage("the denominator %s is zero in %r" % (x.denominator(), M))
            return self._pole(n * inverse(d, self.dp), x, R)
        # a polynomial: collected by the powers of t, so that a constant coefficient keeps no trace of t
        names = [str(n) for n in _s._names(R)]
        K = R.base_ring()
        if t not in names:
            r = _s.Series(M, 0, [], None)
            for e, c in _terms(x, len(names)):
                m = self.up(self.base(1), 0, top)
                for n, k in zip(names, e):
                    m = m * self.gens[top][n] ** k if k else m
                r = r + times(self.image(c, K), m)
            return r
        i = names.index(t)
        rest = {}
        for e, c in _terms(x, len(names)):
            c = self.value(c, K, top)
            for n, k in zip(names, e):
                c = c * self.gens[top][n] ** k if k and n != t else c
            rest[e[i]] = rest[e[i]] + c if e[i] in rest else c
        n = max(rest, default=-1) + 1
        _s._admit_slots(n, "a polynomial as a series")
        zero = A(0)
        return _s.Series(M, 0, [rest.get(k, zero) for k in range(n)], None)


    def _pole(self, r, x, R, level=None):
        """r, the image of the fraction x of R: over SR one with a pole, 1/x of A[x], only where A are the coefficients."""
        if self.base is _s._sa().SR and not self.poles and r._v < 0 and any(r._c):
            k, i = _describe(R.ring().base_ring()), len(self.layers) if level is None else level
            if self.layers[:i - 1] not in (k[1], closed(k)[1]):
                raise NoCommonRing("%s has no image in %r" % (x, self.ring))
        return r

    def _by_powers(self, x, R):
        """The element x of a ring whose outer variable is the series variable (outer_variable)."""
        if _c._is_fraction_field(R):
            n, d = self._by_powers(x.numerator(), R.ring()), self._by_powers(x.denominator(), R.ring())
            if _s._is_zero(d):
                raise NoImage("the denominator %s is zero in %r" % (x.denominator(), self.ring))
            return self._pole(n * inverse(d, self.dp), x, R)
        K, top = R.base_ring(), len(self.layers) - 1
        return _s.Series(self.ring, 0, [self.value(c, K, top) for c in x.list()], None)

    def whole(self, x):
        """Whether the image x is a series of this ring, no coefficient (which may be a series too)."""
        return isinstance(x, _s.Series) and (x._R is self.ring or x._R != self.rings[-2])

    def series_of(self, x):
        """The image x as a series of this ring."""
        return x if self.whole(x) else _s.Series(self.ring, 0, [x], None)


def _all_names(R):
    return _names_of(_describe(R)[1])


def _terms(x, n):
    """The nonzero terms of a polynomial in n variables, ((exponents), coefficient)."""
    if n > 1:
        return [(tuple(int(k) for k in e), c) for e, c in x.dict().items()]
    return [((i,), c) for i, c in enumerate(x.list()) if not _s._is_zero(c)]


def _parent(o):
    """The ring of the operand o, or None: a string, a list, a vector, None are no ring elements."""
    if isinstance(o, bool):
        return _s._sa().ZZ
    if o is None or _s._is_container(o) or type(o).__name__ in ("Vector", "SeriesVector", "ndarray"):
        return None
    R = _s._inexact_parent(o)
    if R is None:
        try:
            R = _parents.parent_of(o)
        except Exception:
            return None
    return None if isinstance(R, type) else R


# ---- arithmetic in the common ring

def times(f, c):
    """The series f times its coefficient c, which has no precision of its own: 0*O(t^2) is O(t^2)."""
    return _s.Series(f._R, f._v, [a * c for a in f._c], f._prec)


def inverse(g, dp):
    """1/g for a series g over a field: exact for c*t^k, else to g's relative precision, or dp terms."""
    R = g._R if g._R._laurent else g._R.laurent_series_ring()
    if g._prec is not None or len(g._c) > 1:
        _s._admit_slots(dp if g._prec is None else g._prec - g._v, "the inverse of a series")
    return _s.Series(R, g._v, g._c, g._prec).inverse()


def _acts(Q, R):
    """Whether the elements of Q, a finite field or polynomials over one without the series variable, act on the
    series of R over QQ: a series times such an element, or divided by a number of the field, has its rational
    numbers reduced to the field (as Sage; the two have no common ring, so a sum is refused)."""
    k = _c._bottom(Q)
    return _c._bottom(R) is _s._sa().QQ and _s._finite(k) and k.is_field() and type(k).__name__ != "ResidueField" and R._name not in _all_names(Q)


def _described(R1, R2, op):
    """The descriptions of the rings of two operands; for an action of residues (_acts) the series ring over ZZ,
    whose fractions have the same images."""
    a, b = described(R1, R2)
    if op in ("*", "/") and isinstance(R1, _s.SeriesRing_) and not _s._series_base(R2) and _acts(R2, R1) and not (op == "/" and b[1]):
        a = _s._sa().ZZ, a[1]
    elif op == "*" and isinstance(R2, _s.SeriesRing_) and not _s._series_base(R1) and _acts(R1, R2):
        b = _s._sa().ZZ, b[1]
    return a, b


def _keep_laurent(r, q, d):
    """NoCommonRing where the ring d of series over SR has other coefficients than r, a ring of Laurent series, had and
    polynomials q in its variable bring them: Laurent series keep their coefficients, or take those with the same
    outermost variable."""
    outer = lambda layers, n: ([None] + [m for m in _names_of(layers) if m != n])[-1]
    for i, (k, names) in enumerate(r):
        at = next((j for j, l in enumerate(d) if l == (k, names)), None)
        below = [j for j, (_, ns) in enumerate(q) if names[-1:] == ns[-1:]]
        if k == L and at is not None and below and d[:at] != r[:i] and outer(d[:at], names[0]) == outer(q[:below[0]], names[0]) != outer(r[:i], names[0]):
            raise NoCommonRing("the coefficients of the Laurent series don't hold those of the polynomial")


def _common(R1, R2, op=None):
    """(description, default precision) of the common ring of two rings; the default precision is the
    operand's whose ring it is, the left one's first, else the larger of the series rings in its variable."""
    if by_numbers(R1, R2) == "apart":
        raise NoCommonRing("their numbers have none that both rings go into")
    a, b = with_quotient(R1, R2)[:2] if by_numbers(R1, R2) == "quotient" else _described(R1, R2, op)
    if a != b and any(len(set(_names_of(q))) < len(_names_of(q)) for _, q in (a, b)):
        # (k[y][y]: no names tell the two variables y apart, so only a ring built on it holds it)
        x, y = sorted((a, b), key=lambda q: len(q[1]))
        if by_numbers(R1, R2) == "quotient":
            raise NotImplementedError("%r and %r have two variables of one name; this is not available in sagebrush yet" % (R1, R2))
        if x[0] is y[0] and y[1][:len(x[1])] == x[1]:
            d = y
        elif any(type(R).__name__ == "_TowerRing" and _twice(R) and set(_names_of(x[1])) & set(_s._names(R)) for R in (R1, R2)) and (_closed(x[1]) or _closed(y[1])):
            raise NoCommonRing("two variables of one ring have the same name")
        else:
            try:
                d = merge(a, b, R1, R2)
            except KeyError:
                raise NoCommonRing("two variables of one ring have the same name") from None
    else:
        d = merge(a, b, R1, R2)
    names = _names_of(d[1])
    for R, Q, r, q in ((R1, R2, a[1], b[1]), (R2, R1, b[1], a[1])):
        if over_symbols(R, Q):
            _keep_laurent(r, q, d[1])
    kinds = {n: k for k, ns in d[1] for n in ns}
    first = next((i for i, (k, _) in enumerate(d[1]) if k in (S, L)), 0)
    if any(k not in (S, L) for k, _ in d[1][first + 1:]) and any(kinds[n] != P for n in names[:-1]):
        raise NotImplementedError("%r and %r meet only in a ring with a series variable inside the coefficients; this is not available in "
                                  "sagebrush yet" % (R1, R2))
    t = names[-1] if names and kinds[names[-1]] != P else None
    dp = [R._dp for R, q in ((R1, a), (R2, b)) if q == d and isinstance(R, _s.SeriesRing_)]
    if not dp:
        dp = [max([R._dp for R, q in ((R1, a), (R2, b)) if isinstance(R, _s.SeriesRing_) and q[1][-1][1] == (t,)], default=20)]
    return d, dp[0]


def _nested(R):
    """Whether R has a series variable among its coefficients."""
    R = R.base_ring() if isinstance(R, _s.SeriesRing_) else R
    while isinstance(R, _s.SeriesRing_) or _poly(R) or _c._is_fraction_field(R):
        if isinstance(R, _s.SeriesRing_):
            return True
        R = R.base_ring()
    return False


def _under(R):
    """The rings of coefficients of the ring R of series, from the outside in."""
    while isinstance(R, _s.SeriesRing_) or layered(R) or _c._is_fraction_field(R):
        R = R.ring() if _c._is_fraction_field(R) else R.base_ring()
        yield R


def _by_terms(R, Q):
    """Whether the ring R of series meets the ring Q of polynomials in two levels in no ring that is known here,
    the coefficients of R being polynomials over series, K[[y]][z], or numbers such as intervals: _equal_terms."""
    SR = _s._sa().SR
    return type(Q).__name__ == "_TowerRing" and _c._bottom(Q) is not SR and not known(R._base) and not _s._symbolic_base(R._base)


def beside_symbols(R, o):
    """Whether o is a polynomial or a fraction of such, over numbers of characteristic 0, beside series whose
    coefficients are polynomials, fractions or series over SR: a constant there, value_beside_symbols.  (Over SR
    itself every element is one symbol, by SR's own rule.)"""
    if type(R._base).__name__ == "_SymbolicRing" or not _s._symbolic_base(R._base) or isinstance(o, (int, _s.Series)) or not hasattr(o, "parent"):
        return False
    return _of_symbols(_parent(o))


def _of_symbols(Q):
    """Whether Q is a ring of polynomials or fractions whose variables are symbols beside SR."""
    if Q is None or not _poly(Q.ring() if _c._is_fraction_field(Q) else Q):
        return False
    return _c._kind(_c._bottom(Q)) not in (None, "finite", "padic")


def constant_of_symbols(B, e):
    """The symbolic expression e as a constant of the ring B of polynomials, fractions or series over SR."""
    chain = [B]
    while type(chain[-1]).__name__ != "_SymbolicRing":
        T = chain[-1]
        chain.append(T.ring() if _c._is_fraction_field(T) else T.base_ring())
    for T in reversed(chain[:-1]):
        n = len(_s._names(T)) if hasattr(T, "variable_names") else 1
        e = T(e) if _c._is_fraction_field(T) else _s.Series(T, 0, [e], None) if isinstance(T, _s.SeriesRing_) else T({(0,) * n: e}) if n > 1 else T([e])
    return e


def value_beside_symbols(R, o):
    """The polynomial or fraction o (beside_symbols) as a constant of the ring R of series: all of it is one symbolic
    expression, a variable called as one of R or of its coefficients too.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: S = PowerSeriesRing(SR['y'], 'x'); t = S.gen(); a, b = QQ['x,y'].gens()
        sage: t + QQ['y'].gen(), t - QQ['z']['x'].gen(), t == QQ['x'].gen()
        (y + x, -x + x, False)
        sage: S(a + b)[0], S(a + b)[1], (t + (a + b))[1], ((a + b) + t)[1], S(1/(1 - a*b), prec=3)[1]
        (x + y, 0, 1, 1, 0)
        sage: S(b)[0].degree(), S(SR['y'].gen())[0].degree(), S(a + b) == S(QQ['y']['x'].gen() + b)
        (0, 1, True)
    """
    return _s.Series(R, 0, [constant_of_symbols(R._base, _c.symbols(o))], None)


def _has_numbers(R, Q):
    """Whether Q is ZZ, or QQ and R, which has a fraction field, contains it."""
    return Q is _s._sa().ZZ or Q is _s._sa().QQ and involved(R) and not R.characteristic()


def padic_extension_beside_fraction(R, o):
    """Whether o is a fraction of polynomials beside series over an extension of Zp or Qp, rings that have no
    description here: the series ring converts the fraction itself.

    From printed answers of Sage 10.10.

    EXAMPLES::

        sage: z = PowerSeriesRing(Qq(9, 4, names='t'), 'z', default_prec=3).gen(); h = 1/(1 + QQ['z'].gen())
        sage: (z*h).parent() is z.parent(), (h + z)[2], (z*h)[2]
        (True, 1 + O(3^4), 2 + 2*3 + 2*3^2 + 2*3^3 + O(3^4))
    """
    return type(_c._bottom(R)).__name__.startswith(("UnramifiedExtension", "EisensteinExtension")) and _c._is_fraction_field(_parent(o))


def ours(f, o, op):
    """The ring of o when this module does the operation op of the series f with o ("r/" for o/f), else
    None.  It does when a fraction field is involved, except for the ring's own arithmetic: + - * == of
    two elements of one ring, and everything with an element of f's coefficients that are series.
    A quotient over nested polynomials by one of the coefficients is done here too, as it needs the
    fractions of the divisor's variables alone: t/x over ZZ[x][y] those of ZZ[x]."""
    R, Q = f._R, _parent(o)
    if Q is not None and not (op == "==" and type(o).__name__ == "RealIntervalElement"):
        if by_numbers(R, Q):
            return Q
    if Q is not None and over_symbols(R, Q):
        return Q
    if Q is None or _s._sa().SR in (_c._bottom(Q), _c._bottom(R)) or _c.beside_quotient(R, Q) or op == "==" and type(o).__name__ == "RealIntervalElement":
        return None  # (symbolic expressions, intervals and quotients of polynomial rings have rules of their own)
    if _by_terms(R, Q):
        return Q if op == "==" else None  # (_equal_terms; the rest by the older rules)
    if padic_extension_beside_fraction(R, o):
        return None
    if not (involved(R) or involved(Q)):
        if outer_variable(R, Q) or _s._series_base(R._base) and outer_variable(R._base, Q):
            return Q
        if type(R._base).__name__ != "_TowerRing" or _s._series_base(Q):
            return None
        return Q if op == "/" and R._name not in _all_names(Q) or op == "*" and _acts(Q, R) else None
    if _s._same_ring(R, Q):
        return None
    if _nested(R):
        if _has_numbers(R, Q):
            return None
        B = R._base
        while isinstance(B, _s.SeriesRing_):
            if _s._same_ring(B, Q):
                return None
            B = B._base
    return Q


def common_parent(R1, R2):
    """The common ring of two rings, of which one has a fraction field.

    EXAMPLES::

        sage: from _sage_common_ring import common_parent  # sagebrush only
        sage: common_parent(LaurentSeriesRing(QQ, 't'), PowerSeriesRing(Frac(QQ['x']), 't'))  # sagebrush only
        Laurent Series Ring in t over Fraction Field of Univariate Polynomial Ring in x over Rational Field
    """
    for R, Q in ((R1, R2), (R2, R1)):
        if _nested(R) and _has_numbers(R, Q):
            return R
    d, dp = _common(R1, R2)
    return _levels(d, dp, R1, R2).ring


def convert(x, R, M, poles=False):
    """The element x of R in the ring of series M that contains R, by the names of the variables."""
    ring = Levels(_describe(M), M._dp, (M, R))
    ring.poles = poles
    r = ring.image(x, R)
    return r if ring.whole(r) else _s.Series(M, 0, [r], None)


def variables(M):
    """The variables of the coefficients of the ring of series M, by name, as elements of the coefficient ring."""
    L = Levels(_describe(M), M._dp, (M,))
    return L.gens[len(L.layers) - 1]


def by_names(A, M):
    """The map of the coefficient ring A into the coefficients of the ring of series M, by the names of the
    variables."""
    L = Levels(_describe(M), M._dp, (M,))
    return lambda c: L.value(c, A, len(L.layers) - 1)


def _equal_among_polynomials(f, R, o, Q):
    """f == o for a series f in x and o in SR['x,y'], or f over SR, SR((y)) or SR[[z]] and o in SR(x)[y], which meet in
    polynomials in y over the series, a ring that is not available here: only an o without y can be equal to f.  None
    for other rings."""
    if not over_symbols(R, Q) or not _poly(Q):
        return None
    if _flat(Q) and str(_s._names(Q)[0]) == R._name and not R._laurent and not set(map(str, _s._names(Q))) & _c._bound(R._base):
        return all(not any(e[1:]) for e in o.dict()) and f == R(o)
    B, K = R._base, Q.base_ring()
    if not _c._is_fraction_field(K) or _s._names(K.ring()) != (R._name,) or _s._names(Q) == (R._name,):
        return None
    if type(B).__name__ == "_SymbolicRing" or _s._series_base(B) and not R._laurent and (B._laurent or not {R._name, _s._names(Q)[0]} & _c._bound(B)):
        return len(o.list()) < 2 and f == (o.list() or [0])[0]
    return None


def _doubled(R, Q, d, op, left):
    """Whether a op b for power series in x over SR['x,y'] and an element of Q leads into the fractions of these
    polynomials, where Sage takes the series variable for the coefficient x: refused here.  The fractions of that very
    ring keep the rule by the names, but for a quotient by the series."""
    (k, names), q = _describe(R)[1][0], _describe(Q)[1]
    if k != P or len(names) < 2 or R._name not in names or not _s._poly_base(R._base):
        return False
    if q[0] == (k, names):
        return op == "/" and not left and len(q) > 1
    return op == "/" and not left and not _closed(d[1]) or (merge(d, closed((d[0], q)), R, Q) if op == "/" and left else d)[1][:2] == ((k, names), (F, ()))


def _with_coefficients(op, a, b, R1, R2):
    """a op b when one operand is a series over a ring of series and the other lies, by the names of its
    variables, in its coefficients: the rule for the ring of coefficients and the other ring, then the
    operation of the series with a coefficient.  None for other operands."""
    for f, o, R, Q, f_left in ((a, b, R1, R2, True), (b, a, R2, R1, False)):
        if not (isinstance(R, _s.SeriesRing_) and _s._series_base(R._base)) or _nested(R._base) or outer_variable(R, Q):
            continue
        if set(_all_names(Q)) <= set(_all_names(R._base)):
            poles = op == "/"
            if op == "/" and f_left and not isinstance(o, _s.Series) and not _s._is_zero(o):
                # (the fraction 1/b, exact, before it becomes a series)
                o, op = 1 / o, "*"
                Q = _parent(o)
            T = common_parent(R._base, Q)
            if not _s._series_base(T):
                return None
            f = f._over(T)
            c = convert(o, Q, T, poles)
            if op == "*":
                return times(f, c) if _c._bottom(T) is _s._sa().SR else f * c
            # (on the left c is taken into the ring of f: c + f would be the same question again)
            c = c if f_left and T._name != f._R._name else _s.Series(f._R, 0, [c], None)
            x, y = (f, c) if f_left else (c, f)
            return x + y if op == "+" else x - y if op == "-" else x * y if op == "*" else x / y if op == "/" else x == y
    return None


def _apart(op, a, b):
    return a + b if op == "+" else a - b if op == "-" else a * b if op == "*" else a / b if op == "/" else a == b


def operate(op, a, b, R1, R2):
    """a op b for op one of + - * / ==, a in R1 and b in R2, one of them a series."""
    if isinstance(R1, _s.SeriesRing_) and isinstance(R2, _s.SeriesRing_) and R1._name == R2._name and R1 is not R2:
        for R, Q, c in ((R1, R2, b), (R2, R1, a)):
            names = _all_names(R) if _s._ring_coerces(Q._base, R._base) else []
            constant = c._prec is None and not c._v and len(c._c) < 2
            if len({n.rstrip("'") for n in names}) < len(names) and (constant or R._name + "'" not in names):
                # (a constant of Z[[y]] beside F(y)((y)); no name tells which y the variable of Z[[y]] is)
                T = R.laurent_series_ring() if Q._laurent else R
                a, b = (_s.Series(T, f._v, [T._base(e) for e in f._c], f._prec) for f in (a, b))
                return _apart(op, a, b)
    if op == "/" and _flat(R2) and over_symbols(R1, R2) and _poly(R1._base) and set(_all_names(R2)) <= set(_all_names(R1._base)) and not lies_in(R2, R1._base):
        return a / _s.Series(R1, 0, [by_names(R2, R1)(b)], None)  # (the polynomials go into SR(y)[x], their fractions don't)
    try:
        if op == "==":
            z = _equal_among_polynomials(*(a, R1, b, R2) if isinstance(R1, _s.SeriesRing_) else (b, R2, a, R1))
            if z is not None:
                return z
        if any(over_symbols(R, Q) and _nested(R) and _flat(Q.ring() if _c._is_fraction_field(Q) else Q) for R, Q in ((R1, R2), (R2, R1))):
            raise NoCommonRing("polynomials in several variables over SR have none with series over series")
        if op == "==" and any(type(Q).__name__ == "_TowerRing" and isinstance(R, _s.SeriesRing_) and _s._names(Q) == (R._name,)
                              and _twice(Q) and not involved(Q) for R, Q in ((R1, R2), (R2, R1))):
            # (k[x][x] beside a series in x: the inner x is the series variable, the outer one another)
            z = _equal_terms(a, b, R1, R2)
            if z is not None:
                return z
        if any(isinstance(R, _s.SeriesRing_) and _s._series_base(R._base) for R in (R1, R2)):
            z = _with_coefficients(op, a, b, R1, R2)
            if z is not None:
                return z
        known = _s._facts(R1, R2)
        if ("common", op) not in known:
            try:
                known["common", op] = _common(R1, R2, op)
            except NotImplementedError:
                z = _equal_known(a, b, R1, R2) if op == "==" else None
                if z is None and not (op == "==" and (over_symbols(R1, R2) or over_symbols(R2, R1))):
                    raise
                return bool(z)
        d, dp = known["common", op]
        if any(over_symbols(R, Q) and not R._laurent and _doubled(R, Q, d, op, R is R1) for R, Q in ((R1, R2), (R2, R1))):
            raise NoCommonRing("the name %s stands for two variables" % d[1][-1][1][0].rstrip("'"))
        if op == "/" and _c._is_fraction_field(R2) and over_symbols(R1, R2) and _s._series_base(R1._base) and d[1][-1][1][0] not in _names_of(described(R1, R2)[1][1]) and b:
            return operate("*", a, 1 / b, R1, R2)  # (exact, before it becomes a series over fractions that nothing reduces)
        if op == "/" and by_numbers(R1, R2) != "quotient":
            return _divide(a, b, R1, R2, d, dp)
        try:
            M = _levels(d, dp, R1, R2)
            x, y = M.image(a, R1), M.image(b, R2)
        except NotImplementedError:
            if op != "==":
                raise
            if by_numbers(R1, R2) == "quotient":
                z = _equal_fractions(a, b, R1, R2, d, dp)
                if z is None:
                    raise
                return z
            z = _equal_known(a, b, R1, R2)
            if z is None:
                raise
            return z
        if op == "/" and by_numbers(R1, R2) == "quotient" and not _describe(R2)[1] and b:
            # (a number of the quotient ring: its inverse is one, if it has any)
            c = M.number(b, 0)
            return times(M.series_of(x), M.up(1 / c, 0, len(M.layers) - 1))
    except (NoCommonRing, NoImage) as e:
        if op == "==":
            return False
        if isinstance(e, NoCommonRing):
            pair = _c.other_order(a, b, R1, R2)
            if pair is not None:
                return _apart(op, *pair)
            # (Sage's text, the parents in the order of the operands, then the reason)
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r' (%s)" % (op, R1, R2, e)) from None
        raise ZeroDivisionError(str(e)) from None
    sx, sy = M.whole(x), M.whole(y)
    if op == "*" and not (sx and sy):
        return times(x, y) if sx else times(y, x)
    x, y = M.series_of(x), M.series_of(y)
    return x + y if op == "+" else x - y if op == "-" else x * y if op == "*" else x / y if op == "/" else x == y


def _equal_flat(a, b, R1, R2):
    """a == b where this program has not the common ring itself, k[y][x][z] in three levels or k[[y]][x]: in the
    series over the fractions of the polynomials in all the other variables at once, into which that ring goes
    injectively.  None when there are series among the coefficients, or no fraction field of the numbers.

    EXAMPLES::

        sage: s = Frac(QQ['x']['z'])[['t']]; U = QQ['y']['x']; x = U.gen(); y = U(QQ['y'].gen())
        sage: s(QQ['x'].gen()) == x, 1 + s.gen() == x^2*y, s(1) != U(1)
        (True, False, False)
        sage: s = Frac(QQ['z'])[['y']]; s.gen() == y, s(1) + O(s.gen()^3) == 1 + y^5, s(1) + O(s.gen()^3) == 1 + x*y^5
        (True, True, False)
    """
    if by_numbers(R1, R2) == "quotient":
        return None
    known = _s._facts(R1, R2)
    if "flat" not in known:
        base, layers = merge(*_described(R1, R2, "=="), R1, R2)
        series = [i for i, (k, _) in enumerate(layers) if k in (S, L)]
        names = tuple(n for k, ns in layers for n in ns if k == P)
        if len(series) != 1 or not names or _s._is_padic(base) or not base.is_integral_domain():
            known["flat"] = None
        else:
            M = Levels((base, ((P, names), (F, ()), (L, layers[series[0]][1]))), 20, (R1, R2))
            known["flat"] = M, [names.index(n) for n in _names_of(layers[series[0] + 1:])], len(names)
    if known["flat"] is None:
        return None
    M, above, n = known["flat"]
    x, y = M.series_of(M.image(a, R1)), M.series_of(M.image(b, R2))
    prec = _s._minp(x._prec, y._prec)
    if above and prec is not None:
        # (a polynomial in x over series in y has a precision in each of its coefficients, and those that are 0
        # are exact: x*y^5 is not O(y^3); as Sage prints it, O(y^2) equals 0 alone, not y^2)
        zero = [all(_s._is_zero(c) for c in f._c) for f in (x, y)]
        if any(zero):
            return all(zero)
        for f in (x, y):
            for c in f._c[max(prec - f._v, 0):]:
                if any(e[i] for p in (c.numerator(), c.denominator()) for e, _ in _terms(p, n) for i in above):
                    return False
    return x == y


def _equal_known(a, b, R1, R2):
    """a == b by _equal_flat, or by _equal_terms where that has no ring either.  A polynomial in several variables at
    once beside a series over series, fractions among their coefficients, has the common ring that it has without the
    fractions (_sage_series_coerce._outer_variables), or none.

    EXAMPLES::

        sage: S = PowerSeriesRing(PowerSeriesRing(Frac(QQ['u']), 'y'), 'x'); S.gen() == QQ['x,z'].gen(0), S.gen() == QQ['u,z'].gen(0)
        (True, False)
    """
    f, R, o, Q = (a, R1, b, R2) if isinstance(R1, _s.SeriesRing_) else (b, R2, a, R1)
    if type(Q).__name__ == "MPolynomialRing_" and _s._series_base(R._base) and not involved(Q) and by_numbers(R1, R2) is None:
        return _c._outer_variables(R, Q) and _c._equal_polynomial(f, o)
    try:
        z = _equal_flat(a, b, R1, R2)
    except NotImplementedError:
        z = None
    return _equal_terms(a, b, R1, R2) if z is None else z


def _equal_terms(a, b, R1, R2):
    """a == b for a series and a polynomial whose common ring this program has not, not even a larger one
    (Frac(CC['y'])[['x']]; series over K[[y]][z]): by their terms, numbers times powers of the variables, by name.
    A Laurent series has a common ring only with a polynomial in its variable whose coefficients lie in its own, by
    the names; with another it is unequal.  None when the terms leave it open: a fraction, a name for two
    variables, terms beyond a precision.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = PowerSeriesRing(CC, 'x').gen(); p = Frac(QQ['y'])['x'].gen(); x == p, x == p + 1, p == x
        (True, False, True)
        sage: x = QQ[['y']]['z'][['x']].gen(); p = QQ['z']['x'].gen(); x == p, x + 1 == p
        (True, False)
    """
    if isinstance(R1, _s.SeriesRing_) is isinstance(R2, _s.SeriesRing_):
        return None
    f, R, o, Q = (a, R1, b, R2) if isinstance(R1, _s.SeriesRing_) else (b, R2, a, R1)
    if not _poly(Q):
        return None
    t = str(R._name)
    try:
        inner, outer = describe(R._base, layered, False), describe(Q)
    except NotImplementedError:
        return None
    (A, _), (B, _) = inner, outer
    rational = B is _s._sa().ZZ or B is _s._sa().QQ
    decided = True
    try:
        T = _c.common_ring(A, B)
    except (NotImplementedError, _c.Undecided):
        # (p-adic numbers hold the rational ones; of others, intervals say, it is not known here which numbers are
        # equal, but they hold no residues and no floating-point numbers)
        T = A if _s._is_padic(A) and rational else None
        decided = T is not None or not rational
    if T is None and decided:
        return False
    mine, theirs = _names_of(inner[1]), _names_of(outer[1])
    if R._laurent:
        if theirs[-1:] != [t] or len(outer[1][-1][1]) > 1:
            return False
        if mine[-1:] != theirs[-2:-1] and not (_holds(inner[1], outer[1][:-1]) and (T is None or _s._same_ring(T, A))):
            return False
    if t in mine or len(set(mine)) < len(mine):
        return None
    x, y = _flat_terms(f, R), _flat_terms(o, Q)
    if x is None or y is None:
        return None
    left = [dict(e) for e in set(x) | set(y) if (e not in x or e not in y if T is None else T(x.get(e, 0)) != T(y.get(e, 0)))]
    if f._prec is None:
        return False if left else None if T is None else True
    if any(e.get(t, 0) < f._prec for e in left):
        return False
    return None if T is None or any(set(e) - set(mine) - {t} for e in left) else True


def _holds(c, q):
    """Whether the layers c hold the polynomials and fractions of the layers q by their names: fractions in a
    fraction field, or in Laurent series."""
    kind = {n: (k, i < _closed(c)) for i, (k, names) in enumerate(c) for n in names}
    names = _names_of(q)
    return all(n in kind for n in names) and all(kind[n][1] or kind[n][0] == L for n in _names_of(q[:_closed(q)]))


def _flat_terms(x, R):
    """{powers of the variables, by name: number} of the element x of R; None for a fraction whose denominator has
    a variable, and for a series among the coefficients that has a precision.  The outer x of k[x][x] is x'."""
    if _c._is_fraction_field(R):
        n, d = _flat_terms(x.numerator(), R.ring()), _flat_terms(x.denominator(), R.ring())
        if n is None or d is None or set(d) != {frozenset()}:
            return None
        return {e: c / d[frozenset()] for e, c in n.items()}
    if isinstance(R, _s.SeriesRing_):
        names, terms = [str(R._name)], [((x._v + i,), c) for i, c in enumerate(x._c)]
    elif layered(R):
        names = [str(n) for n in _s._names(R)]
        terms = _terms(x, len(names))
        under = _names_of(describe(R.base_ring(), layered, False)[1])
        names = [n + "'" if n in under else n for n in names]
    else:
        return {} if _s._is_zero(x) else {frozenset(): x}
    K, out = R.base_ring(), {}
    for e, c in terms:
        if isinstance(K, _s.SeriesRing_) and c._prec is not None:
            return None
        inner = _flat_terms(c, K)
        if inner is None:
            return None
        here = frozenset((n, k) for n, k in zip(names, e) if k)
        out.update((here | d, a) for d, a in inner.items())
    return out


def _equal_fractions(a, b, R1, R2, d, dp):
    """a == b when the coefficients of one are fractions of polynomials over a quotient ring that this program does
    not compute with: n/d == m/e as n*e == m*d in the ring of polynomials.  None for fractions elsewhere."""
    v = with_quotient(R1, R2)[2]
    layers = tuple(l for l in d[1] if l[0] != F)
    if not layers or layers[-1][0] not in (S, L):
        return None
    M = Levels((d[0], layers), dp, (), v)
    top = len(layers) - 1
    sides, prec = [], None
    for x, R in ((a, R1), (b, R2)):
        series = isinstance(R, _s.SeriesRing_)
        B = R._base if series else R
        if series and str(R._name) != M.name or not series and M.name in _all_names(R) or involved(B.ring() if _c._is_fraction_field(B) else B):
            return None
        side = {}
        for e, c in enumerate(x._c, x._v) if series else [(0, x)]:
            if _c._is_fraction_field(B):
                n, m = M.value(c.numerator(), B.ring(), top), M.value(c.denominator(), B.ring(), top)
            else:
                n, m = M.value(c, B, top), M.rings[top](1)
            if not m:
                raise NoImage("a denominator is zero in the quotient ring")
            side[e] = n, m
        sides.append(side)
        prec = _s._minp(prec, x._prec) if series else prec
    zero = M.rings[top](0), M.rings[top](1)
    for e in set(sides[0]) | set(sides[1]):
        (n, m), (p, q) = (side.get(e, zero) for side in sides)
        if (prec is None or e < prec) and n * q != p * m:
            return False
    return True


def _levels(d, dp, R1, R2):
    """Levels(d, dp, (R1, R2)), made once for the two rings."""
    known = _s._facts(R1, R2)
    key = "levels", d[0], d[1], dp
    if key not in known:
        known[key] = Levels(d, dp, (), with_quotient(R1, R2)[2]) if by_numbers(R1, R2) == "quotient" else Levels(d, dp, (R1, R2))
    return known[key]


def _divide(a, b, R1, R2, d, dp):
    """a/b.  By a series, or anything in the series variable, as two elements of the common ring, by that ring's
    own rule: the quotient stays there when the first coefficient of b is a unit.  By a coefficient: in the
    common ring with the fractions of b's ring, where every divisor but 0 has an inverse."""
    k = described(R1, R2)[1]
    if d[1][-1][0] != P and d[1][-1][1][0] in _names_of(k[1]):
        M = _levels(d, dp, R1, R2)
        x, y = M.series_of(M.image(a, R1)), M.series_of(M.image(b, R2))
        return x / y
    # (an integer beside residues is one of them, not one of QQ)
    q = merge(d, k if not k[1] and _s._finite(d[0]) else closed(k), R1, R2)
    laurent = d[1][-1][0] == L
    if q[1][-1][0] == S:
        q = q[0], q[1][:-1] + ((L, q[1][-1][1]),)
    M = _levels(q, dp, R1, R2)
    x = M.series_of(M.image(a, R1))
    # (1/b as a fraction of b's own ring: the coefficients of a need not be a field)
    if _s._is_zero(b):
        raise ZeroDivisionError("the divisor is zero")
    top = len(M.layers) - 1
    f = M.level(_all_names(R2), True)
    if not k[1] and not M.level((), True):
        # (the inverse of a number among the numbers)
        c = M.number(b, 0)
        if c:
            try:
                c = M.up(M.base(1 / c), 0, top)
            except (TypeError, ValueError):
                raise NotImplementedError("the division by %s over %r is not available in sagebrush yet" % (b, R1)) from None
    elif f is None or f > top:
        c = M.value(b, R2, top)
        c = M.rings[top](1) / c if c else c
    else:
        c = M.value(b, R2, f)
        c = M.up(M.rings[f](1) / c, f, top) if c else c
    if not c:
        raise ZeroDivisionError("the divisor is zero")
    z = times(x, c)
    v = z._v if z._c or z._prec is not None else 0
    if laurent or v < 0:
        return z
    T = _levels((q[0], q[1][:-1] + ((S, q[1][-1][1]),)), dp, R1, R2).ring
    return _s.Series(T, z._v, z._c, z._prec)
