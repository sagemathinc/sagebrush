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


def describe(R):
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
        elif _poly(R):
            out.append((P, tuple(str(n) for n in _s._names(R))))
            R = R.base_ring()
        else:
            break
    if _c._kind(R) is None:
        raise _unsupported(R)
    layers, seen = [], set()
    for kind, names in reversed(out):
        if kind in (S, L) and names[0] in seen:
            names = (names[0] + "'",)
        seen.update(names)
        layers.append((kind, names))
    return R, tuple(layers)


def _names_of(layers):
    return [n for _, names in layers for n in names]


def _closed(layers):
    """The number of layers in the largest fraction field: those that are coefficients of a field."""
    return max([i + 1 for i, (k, _) in enumerate(layers) if k == F], default=0)


# ---- the common ring of two descriptions

def _numbers(A, B, R1, R2):
    """The common ring of two rings of numbers."""
    try:
        T = _c.common_ring(A, B)
    except _c.Undecided:
        T = None
    if T is None:
        raise NoCommonRing("no ring of numbers holds the coefficients of both")
    if (involved(R1) or involved(R2)) and _c._kind(T) != "padic" and not T.is_integral_domain():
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
    order = _order(r, s, nr, ns)
    kind, marks, numbers = _kinds(r, s, order)
    if numbers and base is sa.ZZ:
        base = sa.QQ
    if marks and _s._is_padic(base):
        raise _unsupported(base)
    return _spelling(base, order, kind, marks, a, b)


def _order(r, s, nr, ns):
    """The one list of the variables that keeps the order of both rings.  A layer of several variables
    orders them only if the other ring lacks one of them: K[x,y] and K[y][x] have the same elements."""
    after = {n: set() for n in nr + ns}
    shared = {frozenset(names) for _, names in r if len(names) > 1} & {frozenset(names) for _, names in s}
    for mine, others, left in ((r, set(ns), True), (s, set(nr), False)):
        named = [names for _, names in mine if names]
        for i, names in enumerate(named):
            for n in names:
                after[n].update(named[i - 1] if i else ())
            if len(names) > 1 and (not set(names) <= others or left and frozenset(names) in shared):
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

    def __init__(self, d, dp, rings=()):
        self.base, self.layers = d
        self.dp = dp
        R = self.base
        self.rings = [R]
        known, self.inner_dp = {}, {}
        for Q in rings:
            q = describe(Q)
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
        for i, (k, _) in enumerate(self.layers, 1):
            if set(names) <= set(self.gens_names(i)) and (not fractions or k == F):
                return i
        return None

    def gens_names(self, i):
        return _names_of(self.layers[:i])

    def number(self, c, j):
        """The number c at level j."""
        sa = _s._sa()
        K = self.base
        A = _parent(c)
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
        if _c._is_fraction_field(R):
            n, d = x.numerator(), x.denominator()
            if d == 1:
                return self.value(n, R.ring(), j)
            f = self.level(_all_names(R), True) or self.level(_all_names(R), False)
            d1 = self.value(d, R.ring(), f)
            if not d1:
                raise NoImage("the denominator %s is zero in %r" % (d, self.rings[f]))
            return self.up(self.value(n, R.ring(), f) / d1, f, j)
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
        if self.layers[i - 1] == (P, tuple(names)) and not fractions:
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
        top = len(self.layers) - 1
        t = self.name
        A = self.rings[top]
        M = self.ring
        if type(x) is int or t not in _all_names(R):
            return self.value(x, R, top)
        if isinstance(R, _s.SeriesRing_):
            return _s.Series(M, x._v, [self.value(c, R._base, top) for c in x._c], x._prec)
        if _c._is_fraction_field(R):
            n, d = self.image(x.numerator(), R.ring()), self.image(x.denominator(), R.ring())
            if _s._is_zero(d):
                raise NoImage("the denominator %s is zero in %r" % (x.denominator(), M))
            return n * inverse(d, self.dp)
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


    def whole(self, x):
        """Whether the image x is a series of this ring, no coefficient (which may be a series too)."""
        return isinstance(x, _s.Series) and (x._R is self.ring or x._R != self.rings[-2])

    def series_of(self, x):
        """The image x as a series of this ring."""
        return x if self.whole(x) else _s.Series(self.ring, 0, [x], None)


def _all_names(R):
    return _names_of(describe(R)[1])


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
    a, b = describe(R1), describe(R2)
    if op in ("*", "/") and isinstance(R1, _s.SeriesRing_) and not _s._series_base(R2) and _acts(R2, R1) and not (op == "/" and b[1]):
        a = _s._sa().ZZ, a[1]
    elif op == "*" and isinstance(R2, _s.SeriesRing_) and not _s._series_base(R1) and _acts(R1, R2):
        b = _s._sa().ZZ, b[1]
    return a, b


def _common(R1, R2, op=None):
    """(description, default precision) of the common ring of two rings; the default precision is the
    operand's whose ring it is, the left one's first, else the larger of the series rings in its variable."""
    a, b = _described(R1, R2, op)
    d = merge(a, b, R1, R2)
    names = _names_of(d[1])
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


def _has_numbers(R, Q):
    """Whether Q is ZZ, or QQ and R, which has a fraction field, contains it."""
    return Q is _s._sa().ZZ or Q is _s._sa().QQ and involved(R) and not R.characteristic()


def ours(f, o, op):
    """The ring of o when this module does the operation op of the series f with o ("r/" for o/f), else
    None.  It does when a fraction field is involved, except for the ring's own arithmetic: + - * == of
    two elements of one ring, and everything with an element of f's coefficients that are series.
    A quotient over nested polynomials by one of the coefficients is done here too, as it needs the
    fractions of the divisor's variables alone: t/x over ZZ[x][y] those of ZZ[x]."""
    R, Q = f._R, _parent(o)
    if Q is None or Q is _s._sa().SR or _c._bottom(R) is _s._sa().SR or _c.beside_quotient(R, Q) or op == "==" and type(o).__name__ == "RealIntervalElement":
        return None  # (symbolic expressions, intervals and quotients of polynomial rings have rules of their own)
    if not (involved(R) or involved(Q)):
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
    return Levels(d, dp, (R1, R2)).ring


def convert(x, R, M):
    """The element x of R in the ring of series M that contains R, by the names of the variables."""
    ring = Levels(describe(M), M._dp, (M, R))
    r = ring.image(x, R)
    return r if ring.whole(r) else _s.Series(M, 0, [r], None)


def by_names(A, M):
    """The map of the coefficient ring A into the coefficients of the ring of series M, by the names of the
    variables."""
    L = Levels(describe(M), M._dp, (M,))
    return lambda c: L.value(c, A, len(L.layers) - 1)


def _with_coefficients(op, a, b, R1, R2):
    """a op b when one operand is a series over a ring of series and the other lies, by the names of its
    variables, in its coefficients: the rule for the ring of coefficients and the other ring, then the
    operation of the series with a coefficient.  None for other operands."""
    for f, o, R, Q, f_left in ((a, b, R1, R2, True), (b, a, R2, R1, False)):
        if not (isinstance(R, _s.SeriesRing_) and _s._series_base(R._base)) or _nested(R._base):
            continue
        if set(_all_names(Q)) <= set(_all_names(R._base)):
            if op == "/" and f_left and not isinstance(o, _s.Series) and not _s._is_zero(o):
                # (the fraction 1/b, exact, before it becomes a series)
                o, op = 1 / o, "*"
                Q = _parent(o)
            T = common_parent(R._base, Q)
            if not _s._series_base(T):
                return None
            f = f._over(T)
            c = convert(o, Q, T)
            x, y = (f, c) if f_left else (c, f)
            return x + y if op == "+" else x - y if op == "-" else x * y if op == "*" else x / y if op == "/" else x == y
    return None


def operate(op, a, b, R1, R2):
    """a op b for op one of + - * / ==, a in R1 and b in R2, one of them a series."""
    try:
        if any(isinstance(R, _s.SeriesRing_) and _s._series_base(R._base) for R in (R1, R2)):
            z = _with_coefficients(op, a, b, R1, R2)
            if z is not None:
                return z
        known = _s._facts(R1, R2)
        if ("common", op) not in known:
            known["common", op] = _common(R1, R2, op)
        d, dp = known["common", op]
        if op == "/":
            return _divide(a, b, R1, R2, d, dp)
        M = _levels(d, dp, R1, R2)
        x, y = M.image(a, R1), M.image(b, R2)
    except (NoCommonRing, NoImage) as e:
        if op == "==":
            return False
        if isinstance(e, NoCommonRing):
            # (Sage's text, the parents in the order of the operands, then the reason)
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r' (%s)" % (op, R1, R2, e)) from None
        raise ZeroDivisionError(str(e)) from None
    sx, sy = M.whole(x), M.whole(y)
    if op == "*" and not (sx and sy):
        return times(x, y) if sx else times(y, x)
    x, y = M.series_of(x), M.series_of(y)
    return x + y if op == "+" else x - y if op == "-" else x * y if op == "*" else x == y


def _levels(d, dp, R1, R2):
    """Levels(d, dp, (R1, R2)), made once for the two rings."""
    known = _s._facts(R1, R2)
    key = "levels", d[0], d[1], dp
    if key not in known:
        known[key] = Levels(d, dp, (R1, R2))
    return known[key]


def _divide(a, b, R1, R2, d, dp):
    """a/b.  By a series, or anything in the series variable, as two elements of the common ring, by that ring's
    own rule: the quotient stays there when the first coefficient of b is a unit.  By a coefficient: in the
    common ring with the fractions of b's ring, where every divisor but 0 has an inverse."""
    if d[1][-1][0] != P and d[1][-1][1][0] in _all_names(R2):
        M = _levels(d, dp, R1, R2)
        x, y = M.series_of(M.image(a, R1)), M.series_of(M.image(b, R2))
        return x / y
    k = describe(R2)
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
