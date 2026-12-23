"""The coercion model (design/coercion.md): parents, elements, maps, the
discovery of coercions, actions and pushouts, as Sage defines them.

Mode-neutral: imported by the Sage layer (ZZ and QQ are its first parents)
and by nothing mode-specific in reverse.  Family code implements only
`_element_constructor_` (conversion), `_coerce_map_from_` (which parents
coerce in), `construction()` and the same-parent operations (`_add_`, ...);
the model decides everything between two parents:

- for `*`, `/` and `^` an action of either operand on the other;
- then a coercion in one direction (both: the left operand's parent wins);
- otherwise the pushout of the two parents, which both must coerce into;
- otherwise Sage's `TypeError: unsupported operand parent(s) for +: ...`.

An operand of a family not yet on Parent keeps its own code: the model calls
its `__radd__` (the compatibility hook, guarded against re-entry).

Python numbers: an `int` is an element of ZZ (in pyjs ZZ's elements are
ints: X6, known wrong until M1b's Integer type); every other Python or NumPy scalar type is
its own parent, as in Sage (`parent(1.5r)` is `<class 'float'>`), and the
integer types (bool, NumPy's) coerce into ZZ.

EXAMPLES::

    sage: QQ.has_coerce_map_from(ZZ), ZZ.has_coerce_map_from(QQ)
    (True, False)
    sage: QQ.coerce_map_from(ZZ)
    Natural morphism:
      From: Integer Ring
      To:   Rational Field
    sage: ZZ.coerce(4/2)
    Traceback (most recent call last):
    ...
    TypeError: no canonical coercion from Rational Field to Integer Ring
    sage: QQ.construction()
    (FractionField, Integer Ring)
    sage: from sage.categories.pushout import pushout
    sage: pushout(ZZ, QQ), pushout(QQ, int)
    (Rational Field, Rational Field)
    sage: QQ(1/2) + 'a'
    Traceback (most recent call last):
    ...
    TypeError: unsupported operand parent(s) for +: 'Rational Field' and '<class 'str'>'
"""

import operator as _op
from fractions import Fraction as _Fraction
from sys import modules as _modules
from weakref import ref as _ref

__all__ = ["CoercionException", "Parent", "Element", "Map", "IdentityMorphism", "CompositeMap",
           "Action", "ConstructionFunctor", "FractionField", "SetPythonType", "parent_of",
           "pushout", "coercion_model"]


class CoercionException(TypeError):
    """A refusal of the coercion model (Sage's: a TypeError), such as an
    ambiguous pushout, or a search refused before it answered (too deep, a
    re-entry, a parent still being constructed), which is never cached.

    EXAMPLES::

        sage: from sage.structure.coerce_exceptions import CoercionException
        sage: issubclass(CoercionException, TypeError)
        True
    """


class _SearchRefused(CoercionException):
    """A search refused before it answered (too deep, or a parent still
    being constructed): a fact about this moment, not about the pair, so it
    propagates and nothing caches it."""


# ------------------------------------------------------------------ caches

class _Cache:
    """A memo of (owner, key) -> value, bounded: at most `per_owner` entries
    an owner, `total` in all, the least recently used evicted first.  (pyjs
    never clears a weak reference, so the caches can't be weakly keyed; they
    hold their parents, and maps hold theirs, up to these bounds, design
    section 4, E1.)  The caches only memoise: an evicted entry is computed
    again to the same answer.  Keys are identities: an entry keeps its owner
    and key alive, so an id is never reused under it."""

    def __init__(self, per_owner=256, total=65536):
        self.per_owner = per_owner
        self.total = total
        self._entries = {}   # (id(owner), id(key), kind) -> (owner, key, value), least recent first
        self._owners = {}    # id(owner) -> {entry key: None}, least recent first

    def get(self, owner, key, kind, miss=None):
        k = (id(owner), id(key), kind)
        e = self._entries.pop(k, None)
        if e is None:
            return miss
        self._entries[k] = e
        o = self._owners[k[0]]
        del o[k]
        o[k] = None
        return e[2]

    def put(self, owner, key, kind, value):
        k = (id(owner), id(key), kind)
        if self._entries.pop(k, None) is not None:
            del self._owners[k[0]][k]
        self._entries[k] = (owner, key, value)
        o = self._owners.setdefault(k[0], {})
        o[k] = None
        if len(o) > self.per_owner:
            self._drop(next(iter(o)))
        if len(self._entries) > self.total:
            self._drop(next(iter(self._entries)))

    def _drop(self, k):
        del self._entries[k]
        o = self._owners[k[0]]
        del o[k]
        if not o:
            del self._owners[k[0]]

    def __len__(self):
        return len(self._entries)

    def owner_count(self, owner):
        return len(self._owners.get(id(owner), ()))

    def clear(self):
        self._entries.clear()
        self._owners.clear()


_MAPS = _Cache()       # (R, S): R's coercion from S (a Map), or None
_PLANS = _Cache()      # (P, Q): {op: how bin_op combines P and Q}
_PUSHOUTS = _Cache()   # (R, S): the pushout, or the CoercionException it raised


def clear_caches():
    """Forget every memoised answer (they are computed again, to the same
    answers: the tests' cold lookups)."""
    for c in (_MAPS, _PLANS, _PUSHOUTS):
        c.clear()


# ------------------------------------------------------------------ Python types

# ZZ, QQ: set by the Sage layer when it makes them (so this module imports
# nothing of it)
_ZZ = [None]


def _numpy_kind(T):
    """'int', 'float', 'complex' or 'bool' for a NumPy scalar type, else
    None (decided by the type's module, never by importing NumPy)."""
    if getattr(T, "__module__", None) != "numpy":
        return None
    name = T.__name__
    if name in ("bool", "bool_"):
        return "bool"
    for kind in ("complex", "float", "int"):
        if kind in name:
            return kind
    return None


def parent_of(x):
    """The parent of x for the model: its parent() for an element, ZZ for an
    int (X6: in pyjs an int is ZZ's element, known wrong until M1b), its type for any other Python
    object (float, complex, str, NumPy's scalars, ...), as Sage's parent()
    gives it.

    EXAMPLES::

        sage: import _parents
        sage: _parents.parent_of(2), _parents.parent_of(1/2), _parents.parent_of(float(1))
        (Integer Ring, Rational Field, <class 'float'>)
    """
    T = type(x)
    if T is int:
        return _ZZ[0]
    if T is bool or T is float or T is complex or T is str:
        return T
    if T.__module__ == "numpy":
        return T
    p = getattr(x, "parent", None)
    if p is not None and callable(p) and not isinstance(x, type):
        try:
            return p()
        except TypeError:
            pass
    return T


_POLYNOMIALS = (("_sage_poly", "Polynomial"), ("_sage_ff", "Polynomial_ff"), ("_sage_nfpoly", "Polynomial_nf"),
                ("_sage_rpoly", "PolynomialInexact"), ("_sage_mpoly", "MPolynomial"), ("_sage_tower", "_TowerPolynomial"))
_TOWER = (("_sage_tower", "_TowerPolynomial"),)
_FRACTIONS = (("_sage_frac", "FractionFieldElement"), ("_sage_mpoly", "MFraction"))
_SERIES = (("_sage_series", "Series"),)
_SEVERAL = (("_sage_mpoly", "MPolynomial"), ("_sage_mpoly", "MFraction"))
_NUMBER_FIELD = (("_sage_nf", "NumberFieldElement"),)
_ALGEBRAIC = (("_sage_qqbar", "AlgebraicNumber"),)
_INTERVAL = (("_sage_real", "RealIntervalElement"),)
_BIG_FLOAT = (("_sage_real", "RealNumberMP"),)
_POLYNOMIALS_SERIES = _POLYNOMIALS + _SERIES

_KINDS = {}  # (a type, id of one of the tuples above): whether it is one of the classes


def _is_a(x, classes):
    """Whether x is of one of the classes (module, name; one of the tuples
    above), a module not yet imported having no elements."""
    T = type(x)
    r = _KINDS.get((T, id(classes)))
    if r is None:
        # (a type of a module that isn't imported yet has no elements, so the answer for a type is final)
        r = _KINDS[T, id(classes)] = any(
            c is not None and issubclass(T, c) for c in (getattr(_modules.get(mod), name, None) for mod, name in classes))
    return r


def _series_value(x):
    """x, or the constant that a series over other rings is, exactly."""
    while _is_a(x, _SERIES) and x._prec is None and (not x._c or x._v == 0 and len(x._c) == 1):
        x = x._c[0] if x._c else x._R._base(0)
    return x


def _characteristic(x):
    """The characteristic of x's parent, 0 when it has none."""
    return _ring_characteristic(parent_of(x))


def _ring_characteristic(R):
    try:
        if not hasattr(R, "characteristic") and hasattr(R, "ring"):
            R = R.ring()  # (a field of fractions)
        return int(getattr(R, "characteristic", int)())
    except (TypeError, NotImplementedError):
        return 0


def _is_real(x):
    """Whether x is a real number of a limited precision (a float, an element
    of RR, RDF or RealField(p); not an interval)."""
    return isinstance(x, float) or _is_a(x, _BIG_FLOAT)


def _finite(x):
    return bool(x - x == 0)


def _rational(x):
    """x as an element of QQ when x is a rational number of a number field,
    of AA or QQbar, or of the symbolic ring, else None."""
    if _is_a(x, _NUMBER_FIELD) or _is_a(x, _ALGEBRAIC) or getattr(parent_of(x), "_symbolic_ring", False):
        try:
            return _parent_QQ()(x._rational_())
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            pass
    return None


def _layer(x):
    """(kind, constant): what x is among the elements of rings over another
    ring: "constant" with its value there, "other" for a polynomial, a
    fraction or a series that is not constant, and None for a number."""
    if type(x) is int:
        return None, None
    if _is_a(x, _POLYNOMIALS):
        return ("constant", x.constant_coefficient()) if x.degree() <= 0 else ("other", None)
    if _is_a(x, _FRACTIONS):
        n, d = x.numerator(), x.denominator()
        if n.degree() > 0 or d.degree() > 0:
            return "other", None
        n, d = n.constant_coefficient(), d.constant_coefficient()
        if d == 1:
            return "constant", n
        return "constant", (_parent_QQ()(n) / d if isinstance(n, int) else n / d)
    if _is_a(x, _SERIES):
        if x._prec is None and (not x._c or x._v == 0 and len(x._c) == 1):
            return "constant", x._c[0] if x._c else x._R._base(0)
        return "other", None
    return None, None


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
        kind, c = (None, None) if isinstance(x, _Fraction) else _layer(x)
        if kind == "constant" and not _is_a(x, _SERIES):
            return not _apart(R, x) and c in R
        if kind == "other" and not _is_a(x, _SERIES):
            return False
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
        return kind == "constant" and not _is_a(x, _SERIES) and c in K
    if _is_a(x, _NUMBER_FIELD):
        return x.parent() == K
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


def _has_embedding(K):
    """Whether the number field K has an embedding in the complex numbers."""
    return getattr(K, "_emb", None) is not None or getattr(K, "_cyclotomic_order", None) is not None


def _embedded(x, real):
    """Whether x, an element of a number field, has a value in the real
    (real=True) or the complex numbers: its field has an embedding, and x is
    rational or the embedding is a real one for the real numbers."""
    K = x.parent()
    if not _has_embedding(K):
        return False
    return not real or _rational(x) is not None or getattr(K, "_cyclotomic_order", None) is None and "I" not in str(K._emb)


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
        if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
            return False
        if parent_of(x) is R:
            return True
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


def _names(R):
    """The names of a polynomial ring's variables, as a set."""
    return {str(n) for n in (R.variable_names() if hasattr(R, "variable_names") else (R.variable_name(),))}


def _all_in(cs, B):
    return all(c in B for c in cs)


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
    """
    if B is None:
        B = R.base_ring()
    if type(x) is int:
        return x in B
    if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
        return False
    if parent_of(x) is R:
        return True
    if _apart(R, x):
        return False
    if hasattr(R, "_symbolic") and hasattr(R, "_inner"):
        return _tower_member(R, x, B)
    if _is_a(x, _TOWER):
        return _tower_in(x, R)
    several = hasattr(R, "ngens") and R.ngens() > 1
    if several and _inexact(B):
        # (Sage's RR['x,y'] has the zero of every ring, and no fraction or series that isn't constant)
        if not isinstance(parent_of(x), type) and not hasattr(x, "nrows") and x == 0:
            return True
        if _layer(x)[0] == "other" and _is_a(x, _FRACTIONS) or _is_a(x, _SERIES) and (
                _layer(x)[0] != "constant" or x._R._laurent or x._R._name not in _names(R) or _is_a(x._R._base(0), _POLYNOMIALS_SERIES)):
            return False
    if _is_a(x, _FRACTIONS):
        n, d = x.numerator(), x.denominator()
        if B is _ZZ[0] and _characteristic(x):
            return False
        if d == 1:
            return polynomial_member(R, n, B)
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
        if x._R is B or x._R._laurent or x._prec is not None or x._R._name not in _names(R) or _is_a(x._R._base(0), _POLYNOMIALS_SERIES):
            return x in B
        if _characteristic(x) and B is not _ZZ[0] and not _characteristic(B.one()):
            return False
        return _all_in(x._c, B)
    if _is_a(x, _POLYNOMIALS):
        P, C = x.parent(), x.base_ring()
        # (a coefficient 1 of QQ is in GF(5) and x is in ZZ['x'] and GF(5)['x'] alike, but QQ['x'] and GF(5)['x']
        # have no common ring for their variable)
        if x.degree() > 0 and B is not _ZZ[0] and C is not _ZZ[0]:
            b, c = _characteristic(B.one()), _characteristic(C.one())
            if b != c and not (b and c):
                return False
        theirs, ours = _names(P), _names(R)
        if not (theirs <= ours or ours <= theirs):
            return False  # (a constant of QQ['y'] equals no element of QQ['x'])
        used = {str(v) for v in x.variables()} if hasattr(x, "variables") else theirs if x.degree() > 0 else set()
        return used <= ours and _all_in(x.coefficients() or [x.constant_coefficient()], B)
    if getattr(parent_of(x), "_symbolic_ring", False):
        if x in B:
            return True
        p = _characteristic(B.one())
        if _is_a(B.one(), _NUMBER_FIELD) and not _has_embedding(B):
            return False
        if p:
            q = _rational(x) if several else None
            return q is not None and q.denominator() == 1 and q.numerator() % p == 0
        try:
            # (the coefficients are those of x, exactly; each is asked)
            if several or R.ngens() != 1:
                return _all_in(R(x).coefficients(), B) and bool(R(x) == x)
            return _all_in(x._coefficients_in(R), B)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False
    if _characteristic(x) == 1 and _characteristic(B.one()) > 1:
        return False  # (the zero ring's 0)
    return x in B


def _tower_in(x, R):
    """Whether x, a polynomial over a polynomial ring, a field of fractions
    or SR, is in the ring R: its variable and each of its coefficients are."""
    if x.degree() <= 0:
        c, P = _number(x), x.parent()
        names = _names(P) if P._symbolic else _names(P) | _names(P._inner)
        return c in R and (x.parent()._symbolic or _is_a(c, _POLYNOMIALS + _FRACTIONS) or bool(names & _names(R)))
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
    while _is_a(c, _POLYNOMIALS + _FRACTIONS):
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


def _tower_member(R, x, B):
    """polynomial_member for a polynomial ring over a polynomial ring, a field
    of fractions or SR: x is in the base ring, or its coefficients by the
    variable of R are."""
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
        return _all_in([rest(d) for d in parts.values()], B)
    if _is_a(x, _FRACTIONS):
        n, d = x.numerator(), x.denominator()
        if not _tower_member(R, n, B) or not d in B:
            return False
        d = _number(d)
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
    if getattr(parent_of(x), "_symbolic_ring", False) and not _ring_characteristic(R):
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
    """
    R = F.ring()
    if type(x) is int:
        return True
    if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
        return False
    if parent_of(x) is F:
        return True
    p = _characteristic(x)
    q = _characteristic(R.one())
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
        if x._prec is None and x._R._name in _names(R) and x._c and (x._v or len(x._c) > 1):
            return _all_in(x._c, B)
        c = _series_value(x)
        return not _is_a(c, _SERIES) and fraction_member(F, c)
    if parent_of(x) is _parent_QQ():
        return x.numerator() in R and x.denominator() in R and bool(R(x.denominator()))
    r = _rational(x)
    if r is not None:
        # (Sage maps no number of the reals or of SR to a ring of positive characteristic; a rational number of an
        # embedded number field reaches GF(5)(x,y) only)
        if q and not (_is_a(x, _NUMBER_FIELD) and _has_embedding(parent_of(x)) and R.ngens() > 1):
            return False
        return fraction_member(F, r)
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
    return not getattr(B, "is_exact", lambda: True)()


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
    if _is_a(x, _SERIES):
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
    # (a scalar on the diagonal needs a square; the integer 0 is every zero matrix)
    return x in M._base if M._nrows == M._ncols else (type(x) is int or parent_of(x) is _ZZ[0]) and x == 0


def _parent_QQ():
    return _modules["_sage_poly"].QQ


class SetPythonType:
    """The objects of a Python type, as a map's domain (Sage's
    Set_PythonType): one per type.

    EXAMPLES::

        sage: QQ.coerce_map_from(int).domain()
        Set of Python objects of class 'int'
    """

    _ALL = {}

    def __new__(cls, T):
        key = id(T)
        r = cls._ALL.get(key)
        s = None if r is None else r()
        if s is None:
            s = object.__new__(cls)
            s._type = T

            # A map keeps its domain alive. Interning must not keep that domain
            # or its Python type alive after the last map lets go of it.
            def forget(dead):
                if cls._ALL.get(key) is dead:
                    del cls._ALL[key]

            cls._ALL[key] = _ref(s, forget)
        return s

    def __repr__(self):
        return "Set of Python objects of class '%s'" % self._type.__name__

    def __call__(self, x):
        return self._type(x)

    def object(self):
        """The Python type."""
        return self._type


def _as_parent(S):
    """S as the model takes a parent: a Python type for the objects of a
    type (SetPythonType included), else S."""
    if isinstance(S, SetPythonType):
        return S._type
    return S


def _is_model_parent(P):
    """Whether the model decides for P: a Parent, or a Python type (whose
    objects are its elements)."""
    return isinstance(P, (Parent, type))


def _name(P):
    """P's name in an error text: a parent's, or a type's (<class 'str'>)."""
    return str(P)


# ------------------------------------------------------------------ maps

class Map:
    """A map between parents (a coercion, or a composite of them).

    Applied to an element of another parent it first converts it into the
    domain, as Sage does: a Python type's constructor (int(1/2) is 0), or the
    domain's conversion, whose refusal is Sage's TypeError.

    EXAMPLES::

        sage: f = QQ.coerce_map_from(ZZ); f(3), f(3).parent(), f.domain(), f.codomain()
        (3, Rational Field, Integer Ring, Rational Field)
        sage: f(1/2)
        Traceback (most recent call last):
        ...
        TypeError: 1/2 fails to convert into the map's domain Integer Ring, but a `pushforward` method is not properly implemented
    """

    _kind = "Coercion map"

    def __init__(self, domain, codomain, fn=None, kind=None, injective=None, surjective=None):
        self._domain = SetPythonType(domain) if isinstance(domain, type) else domain
        self._codomain = codomain
        self._fn = fn
        if kind is not None:
            self._kind = kind
        self._injective = injective
        self._surjective = surjective

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def _in_domain(self, x):
        D = self._domain
        if isinstance(D, SetPythonType):
            return type(x) is D._type
        return parent_of(x) is D

    def __call__(self, x):
        if not self._in_domain(x):
            D = self._domain
            if isinstance(D, SetPythonType):
                x = D._type(x)
            else:
                try:
                    x = D(x)
                except _SearchRefused:
                    raise
                except (TypeError, ValueError, ArithmeticError):
                    raise TypeError("%s fails to convert into the map's domain %r, but a `pushforward` method is not properly implemented" % (x, D)) from None
        return self._call_(x)

    def _call_(self, x):
        return self._fn(x) if self._fn is not None else self._codomain(x)

    def _repr_defn(self):
        return None

    def __repr__(self):
        s = "%s:\n  From: %r\n  To:   %r" % (self._kind, self._domain, self._codomain)
        d = self._repr_defn()
        return s if d is None else s + "\n  Defn:   " + d

    def _key(self):
        return (type(self), self._kind, id(self._domain), id(self._codomain))

    def __eq__(self, other):
        return isinstance(other, Map) and self._key() == other._key()

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(self._key())

    def is_injective(self):
        if self._injective is None:
            raise NotImplementedError("is_injective of %s is not available in sagebrush yet" % self._kind.lower())
        return self._injective

    def is_surjective(self):
        if self._surjective is None:
            raise NotImplementedError("is_surjective of %s is not available in sagebrush yet" % self._kind.lower())
        return self._surjective

    def __mul__(self, other):
        """self * other: other, then self."""
        if not isinstance(other, Map):
            return NotImplemented
        if other._codomain is not self._domain:
            raise TypeError("the codomain of %r is not the domain of %r" % (other, self))
        return CompositeMap(other, self)


class IdentityMorphism(Map):
    """The identity of a parent.

    EXAMPLES::

        sage: ZZ.coerce_map_from(ZZ)
        Identity endomorphism of Integer Ring
    """

    _kind = "Identity endomorphism"

    def __init__(self, P):
        Map.__init__(self, P, P, injective=True, surjective=True)

    def _call_(self, x):
        return x

    def __repr__(self):
        return "Identity endomorphism of %r" % (self._domain,)


class CompositeMap(Map):
    """first, then second.

    EXAMPLES::

        sage: QQ.coerce_map_from(bool)
        Composite map:
          From: Set of Python objects of class 'bool'
          To:   Rational Field
          Defn:   Coercion map:
                  From: Set of Python objects of class 'bool'
                  To:   Integer Ring
                then
                  Natural morphism:
                  From: Integer Ring
                  To:   Rational Field
    """

    _kind = "Composite map"

    def __init__(self, first, second):
        Map.__init__(self, first._domain, second._codomain)
        self._first, self._second = first, second

    def _call_(self, x):
        return self._second._call_(self._first._call_(x))

    def _repr_defn(self):
        a, b = repr(self._first).split("\n"), repr(self._second).split("\n")
        return "\n".join([a[0]] + ["        " + t for t in a[1:]] + ["        then"]
                         + ["          " + b[0]] + ["        " + t for t in b[1:]])

    def _key(self):
        return (CompositeMap, self._first._key(), self._second._key())

    def first(self):
        return self._first

    def then(self):
        return self._second


def _as_map(m, S, R):
    """A _coerce_map_from_ answer True as the default coercion S -> R."""
    if m is True:
        return Map(S, R)
    return m


# ------------------------------------------------------------------ actions

class Action:
    """An action of one parent on another, for `*`, `/` or `^` (a scalar
    multiplication, a power): act(x, y) is x op y, with x on the left.

    A family's `_get_action_(S, op, self_on_left)` gives one; the model asks
    it before any coercion (design section 6)."""

    def __init__(self, left, right, op, fn):
        self._left, self._right, self._op, self._fn = left, right, op, fn

    def act(self, x, y):
        return self._fn(x, y)

    def left_domain(self):
        return self._left

    def right_domain(self):
        return self._right

    def operation(self):
        return self._op


# ------------------------------------------------------------------ parents

class ParentMethods:
    """Sage's generic parent methods, as defaults for every parent: Parent
    and the families not yet migrated onto the model (design section 9) take
    them as their last base class, so a family's own method always wins.

    Each default is derived from what a family already has: its conversion
    (`self(x)`), `characteristic()`, `is_field()`, `order()`, `gen()`,
    `base_ring()`, `prec()`.  Coercion between parents not yet on the model is
    read from their arithmetic: S coerces into self when an element of self
    plus one of S lands in self, the legacy cross-family rule.

    EXAMPLES::

        sage: [(R.is_exact(), R.zero(), R.one(), R.cardinality()) for R in [GF(5), RDF]]
        [(True, 0, 1, 5), (False, 0.0, 1.0, +Infinity)]
        sage: GF(5)['x'].is_integral_domain(), Zmod(6)['x'].is_integral_domain()
        (True, False)
        sage: RDF.has_coerce_map_from(QQ), QQ['x'].has_coerce_map_from(RDF)
        (True, False)
    """

    def _own_(self, name):
        """Whether the family itself (not these defaults) defines name."""
        for k in type(self).__mro__:
            if k is ParentMethods:
                return False
            if name in k.__dict__:
                return True
        return False

    def is_exact(self):
        """Whether elements are exact: a floating-point field isn't, and a ring over a base
        ring (RR['x,y'], CC['x']) is exact when its base ring is.

        EXAMPLES::

            sage: RR['x,y'].is_exact(), CC['x'].is_exact(), QQ['x,y'].is_exact()
            (False, False, True)
        """
        if self._own_("prec") or self._own_("precision"):
            return False
        B = self.base_ring()
        if B is not self and B != self:
            f = getattr(B, "is_exact", None)
            if f is None:
                raise NotImplementedError("whether %s is exact is not known in sagebrush yet" % (self,))
            return f()
        return True

    def zero(self):
        return self(0)

    def one(self):
        return self(1)

    def cardinality(self):
        if self._own_("order"):
            return self.order()
        from _sage_expr import Infinity
        if self.characteristic() == 0:
            return Infinity
        B = self.base_ring() if self._own_("base_ring") else self
        if B is not self and B != self:
            return Infinity   # a polynomial, series or fraction ring over a finite ring
        raise NotImplementedError("the cardinality of %s is not available in sagebrush yet" % (self,))

    def order(self):
        return self.cardinality()

    def is_finite(self):
        if self.characteristic() == 0:
            return False
        B = self.base_ring()
        if B is not self and B != self and not self.is_field():
            return False   # a polynomial or series ring over a nonzero ring
        from _sage_expr import Infinity
        return self.cardinality() is not Infinity

    def _real_or_complex_(self):
        """'real' or 'complex' for a family of floating-point fields (RR,
        RealField(p), CC, ComplexField(p), RDF, CDF), else None: until M3 puts
        them on the model, not all of them say their characteristic."""
        if not (self._own_("prec") or self._own_("precision")):
            return None
        s = str(self)
        if s.startswith(("Real Field", "Real Double Field")):
            return "real"
        if s.startswith(("Complex Field", "Complex Double Field")):
            return "complex"
        return None

    def characteristic(self):
        if self._real_or_complex_():
            return 0
        B = self.base_ring()
        if B is not self and B != self:
            return B.characteristic()
        raise NotImplementedError("the characteristic of %s is not available in sagebrush yet" % (self,))

    def is_field(self, proof=True):
        if self._real_or_complex_():
            return True
        raise NotImplementedError("whether %s is a field is not available in sagebrush yet" % (self,))

    def gens(self):
        if self._own_("gen"):
            return (self.gen(),)
        return (self.one(),)

    def ngens(self):
        return len(self.gens())

    def base_ring(self):
        if self._own_("prime_subfield"):
            try:
                return self.prime_subfield()   # GF(p^n) is a vector space over GF(p)
            except Exception:
                pass
        if self._real_or_complex_() == "complex" and str(self).startswith("Complex Field"):
            from _sage_real import RealField
            return RealField(self.prec())      # ComplexField(p) over RealField(p); CDF is its own
        return self

    def is_integral_domain(self, proof=True):
        if self.is_field():
            return True
        if self.is_finite():
            return False   # a finite domain is a field
        B = self.base_ring()
        if B is not self and B != self:
            return B.is_integral_domain()
        return True

    def _all_names_(self):
        """The generator names a parent gives itself (its variables, or a field's generator)."""
        for m in ("variable_names", "variable_name"):
            if self._own_(m):
                try:
                    v = getattr(self, m)()
                    return tuple(v) if isinstance(v, (tuple, list)) else (v,)
                except Exception:
                    pass
        return ()

    def _floating_prec_(self):
        """The precision of a floating-point field (RR, RealField(p), CC, ComplexField(p), RDF, CDF), else None."""
        if not self._real_or_complex_():
            return None
        for m in ("prec", "precision"):
            try:
                return int(getattr(self, m)())
            except Exception:
                pass
        return None

    def _variable_names_(self):
        """The names of a ring in variables: a polynomial, series, Laurent series or fraction ring
        (not a field whose generator is algebraic: GF(9, 'a'), a number field, CC's I)."""
        if type(self).__name__ in ("FiniteField_ext", "NumberField_absolute") or self._real_or_complex_():
            return ()
        return self._all_names_()

    def has_coerce_map_from(self, S):
        """Whether S coerces into this parent, by rules that hold for every
        ring until its family is on the model (design section 9): each rule
        either decides or passes, and what no rule decides is refused, never
        guessed (an error saying so).

        EXAMPLES::

            sage: GF(5)['x'].has_coerce_map_from(ZZ['x']), GF(5)['x'].has_coerce_map_from(GF(3))
            (True, False)
            sage: RR.has_coerce_map_from(float), RealField(100).has_coerce_map_from(float)
            (True, False)

        Where Sage 10.10 is wrong, this differs on purpose: QQ has no ring map into
        characteristic 5, so it doesn't coerce into GF(5)(x) (Sage says True)::

            sage: GF(5)['x'].fraction_field().has_coerce_map_from(QQ)  # sagebrush only
            False
        """
        S = _as_parent(S)
        if S is self:
            return True
        try:
            if type(S) is type(self) and S == self and repr(S) == repr(self):
                return True
        except Exception:
            pass
        # Python's types: int and bool into every ring; float and complex only into the
        # floating-point fields of at most 53 bits (complex into the complex ones)
        if isinstance(S, type):
            if S is int or S is bool:
                return True
            if S is float or S is complex:
                p = self._floating_prec_()
                if p is not None:
                    return p <= 53 and (S is float or self._real_or_complex_() == "complex")
                if any(isinstance(B, ParentMethods) and B._floating_prec_() is not None for B in _base_chain_(self)):
                    raise NotImplementedError("whether %s coerces into %s is not known in sagebrush yet" % (_name(S), _name(self)))
                return False
            return False
        if S is _ZZ[0]:
            return True
        # characteristic c > 0 only into a characteristic d dividing it (Zmod(10) into GF(5)['x'],
        # not GF(3) into GF(5)); characteristic 0 into d > 0 only when built on ZZ (ZZ['x'] into
        # GF(5)['x']; QQ has no ring map into GF(5)(x), where Sage 10.10 says it coerces: a
        # documented divergence); inexact never into exact
        try:
            c, d = S.characteristic(), self.characteristic()
            if c != 0 and (d == 0 or c % d != 0):
                return False
            if c == 0 and d != 0 and not _on_zz_(S):
                return False
        except Exception:
            pass
        try:
            if self.is_exact() and not S.is_exact():
                return False
        except Exception:
            pass
        # a power or Laurent series ring goes only into series rings: its elements are not
        # polynomials or fractions, whatever the variable names
        if isinstance(S, ParentMethods) and S._own_("default_prec") and not self._own_("default_prec"):
            return False
        # a ring's base ring, or a fraction field's ring, is inside it
        B = self.base_ring()
        if B is not self and B != self and _decides_(B, S):
            return True
        if self._own_("ring"):
            if _decides_(self.ring(), S):
                return True
        # an exact algebraic field into the floating-point fields: AA, or a number field
        # embedded in the reals, into real and complex ones; QQbar, or one embedded off the
        # real line, into complex ones; a number field without an embedding into none
        if self._floating_prec_() is not None:
            # another floating-point field: one of at least this precision, a real one into a
            # real or complex one, a complex one only into a complex one; an interval field
            # into none (its elements are intervals, not numbers)
            if isinstance(S, ParentMethods) and S._floating_prec_() is not None:
                return S._floating_prec_() >= self._floating_prec_() and (
                    S._real_or_complex_() == "real" or self._real_or_complex_() == "complex")
            if str(S).startswith(("Real Interval Field", "Complex Interval Field")):
                return False
            t = type(S).__name__
            real = None
            if t == "_AlgebraicRealField":
                real = True
            elif t == "_AlgebraicField":
                real = False
            elif t == "NumberField_absolute":
                emb, n = getattr(S, "_emb", None), getattr(S, "_cyclotomic_order", None)
                if emb is None and n is None:
                    return False
                real = (n is not None and n <= 2) or (n is None and "I" not in str(emb))
            if real is not None:
                return real or self._real_or_complex_() == "complex"
            # a ring in variables (polynomials, series, rational functions) or the symbolic
            # ring: its elements are not numbers, so it goes into no floating-point field
            if str(S) == "Symbolic Ring" or _in_variables_(S):
                return False
        if isinstance(S, Parent):
            # QQ: into a field of characteristic 0 (a ring that isn't a field took it through its base)
            return self.is_field() and self.characteristic() == 0
        # a field goes into a ring that isn't one only through its base ring (declined above)
        try:
            if S.is_field() and not self.is_field():
                return False
        except Exception:
            pass
        # rings in variables: S's variables among ours and S's base ring into ours
        theirs, mine = _variable_names_(S), _variable_names_(self)
        if theirs:
            if not mine or not set(theirs) <= set(mine):
                return False
            return bool(_decides_(B, S.base_ring()))
        names_s, names_self = _all_names_(S), _all_names_(self)
        if names_s and names_self and not set(names_s) <= set(names_self):
            return False
        raise NotImplementedError("whether %s coerces into %s is not known in sagebrush yet" % (_name(S), _name(self)))

    def coerce(self, x):
        """x as an element of this parent, when its parent coerces in (else TypeError).

        Where Sage 10.10 raises, this differs: GF(5) and Zmod(5) are one parent in
        sagebrush until their family is on the model (M5), and the value is right::

            sage: Zmod(5).coerce(GF(5)(2))  # sagebrush only
            2
        """
        S = parent_of(x)
        if S is self:
            return x
        if not self.has_coerce_map_from(S):
            raise TypeError("no canonical coercion from %s to %s" % (_name(S), _name(self)))
        return self(x)

    def convert_map_from(self, S):
        return Map(_as_parent(S), self, lambda x: self(x), kind="Conversion map")


def _all_names_(P):
    return P._all_names_() if isinstance(P, ParentMethods) else ()


def _variable_names_(P):
    return P._variable_names_() if isinstance(P, ParentMethods) else ()


def _in_variables_(P):
    """Whether P is a ring in variables: a polynomial, series, Laurent series or fraction ring,
    by its parent defaults or, for a family not yet on them, by the names it gives itself (a
    field with a named algebraic generator was decided before this is asked)."""
    if isinstance(P, ParentMethods) and P._variable_names_():
        return True
    # a fraction field is in its ring's variables (the multivariate one names none itself)
    f = getattr(P, "ring", None)
    if callable(f):
        try:
            R = f()
            if R is not P and _in_variables_(R):
                return True
        except Exception:
            pass
    if isinstance(P, ParentMethods):
        return False
    for m in ("variable_names", "variable_name"):
        f = getattr(P, m, None)
        if callable(f):
            try:
                if f():
                    return True
            except Exception:
                pass
    return False


def _base_chain_(P):
    """P's base rings, innermost last (a polynomial or series ring over a ring over ...)."""
    out = []
    while True:
        try:
            B = P.base_ring()
        except Exception:
            return out
        if B is P or B == P or len(out) > 20:
            return out
        out.append(B)
        P = B


def _decides_(R, S):
    """R.has_coerce_map_from(S) as True or False, an undecided answer as False (for a rule that
    only needs a sufficient condition)."""
    try:
        return bool(R.has_coerce_map_from(S))
    except NotImplementedError:
        return False


def _on_zz_(S):
    """Whether S is ZZ or a polynomial-like ring built on ZZ (it then goes into every characteristic)."""
    if S is _ZZ[0]:
        return True
    try:
        if S.is_field():
            return False
        B = S.base_ring()
    except Exception:
        return False
    return B is not S and B != S and _on_zz_(B)


class Parent(ParentMethods):
    """A set with structure, whose elements know it (design section 3).

    The coercion data, everything discovery reads (`_coerce_map_from_`, the
    registered embeddings, the declared coercion sources), is given while the
    parent is constructed, then frozen by `_freeze_coercion_()`: a lookup that
    involves a parent not yet frozen is refused (a CoercionException, never
    cached), and a registration after the freeze raises (section 4, the
    lifecycle), so no cached answer is ever stale.

    A family overrides `_coerce_map_from_(S)`: a Map or True (a coercion
    from S), False (none, and discovery looks no further: a terminal
    negative), or None (no rule: discovery goes on through S's embeddings and
    this parent's declared sources)."""

    _coercion_frozen = False
    _coerce_sources = ()   # parents this one coerces from, in declaration order
    _coerce_targets = ()   # parents this one coerces into (pushout's common bases)
    _embeddings = ()       # maps from this parent into others

    # ---- the family's hooks
    def _coerce_map_from_(self, S):
        return None

    def _get_action_(self, S, op, self_on_left):
        return None

    def construction(self):
        """(F, B) with this parent F(B), or None (a parent of its own)."""
        return None

    # ---- the lifecycle
    def _check_unfrozen(self, what):
        if self._coercion_frozen:
            raise RuntimeError("coercion data of %r is frozen" % (self,))

    def register_embedding(self, mor):
        """A coercion from this parent into mor.codomain(), given while the
        parent is constructed (after its freeze: RuntimeError)."""
        self._check_unfrozen("register_embedding")
        if mor.domain() is not self:
            raise ValueError("the embedding's domain is not %r" % (self,))
        self._embeddings = tuple(self._embeddings) + (mor,)

    def _declare_coercion_source(self, S):
        self._check_unfrozen("a coercion source")
        self._coerce_sources = tuple(self._coerce_sources) + (S,)

    def _declare_coercion_target(self, T):
        self._check_unfrozen("a coercion target")
        self._coerce_targets = tuple(self._coerce_targets) + (T,)

    def _freeze_coercion_(self):
        self._coercion_frozen = True

    # ---- the API
    def coerce_map_from(self, S):
        """The coercion from S into this parent, or None.

        EXAMPLES::

            sage: QQ.coerce_map_from(int)
            Native morphism:
              From: Set of Python objects of class 'int'
              To:   Rational Field
            sage: ZZ.coerce_map_from(QQ) is None, ZZ.coerce_map_from(float) is None
            (True, True)
        """
        return coercion_model.coerce_map(self, _as_parent(S))

    def has_coerce_map_from(self, S):
        """Whether S coerces into this parent.

        EXAMPLES::

            sage: import numpy
            sage: ZZ.has_coerce_map_from(int), ZZ.has_coerce_map_from(numpy.int64), ZZ.has_coerce_map_from(numpy.bool_)
            (True, True, False)
        """
        return self.coerce_map_from(S) is not None

    def coerce(self, x):
        """x in this parent by its coercion (none: Sage's TypeError).

        EXAMPLES::

            sage: QQ.coerce(2).parent(), ZZ.coerce(True)
            (Rational Field, 1)
            sage: QQ.coerce(float(0.5))
            Traceback (most recent call last):
            ...
            TypeError: no canonical coercion from <class 'float'> to Rational Field
        """
        S = parent_of(x)
        if S is self:
            return x
        m = self.coerce_map_from(S)
        if m is None:
            raise TypeError("no canonical coercion from %s to %s" % (_name(S), _name(self)))
        return m(x)

    def _repr_(self):
        return repr(self)


class Element:
    """An element of a Parent: the model's operators (design section 3).

    Two elements of one parent take the fast path, the family's `_add_`
    (`_sub_`, `_mul_`, `_div_`, `_floordiv_`, `_mod_`, `_pow_`) and `_cmp_`;
    any other pair goes through `coercion_model`.  A subclass gives
    `_parent` (a slot or an attribute)."""

    __slots__ = ()

    def parent(self):
        return self._parent

    def __add__(self, other):
        if parent_of(other) is self._parent:
            return self._add_(other)
        return coercion_model.bin_op(self, other, _op.add)

    def __radd__(self, other):
        return coercion_model.bin_op(other, self, _op.add, reflected=True)

    def __sub__(self, other):
        if parent_of(other) is self._parent:
            return self._sub_(other)
        return coercion_model.bin_op(self, other, _op.sub)

    def __rsub__(self, other):
        return coercion_model.bin_op(other, self, _op.sub, reflected=True)

    def __mul__(self, other):
        if parent_of(other) is self._parent:
            return self._mul_(other)
        return coercion_model.bin_op(self, other, _op.mul)

    def __rmul__(self, other):
        return coercion_model.bin_op(other, self, _op.mul, reflected=True)

    def __truediv__(self, other):
        if parent_of(other) is self._parent:
            return self._div_(other)
        return coercion_model.bin_op(self, other, _op.truediv)

    def __rtruediv__(self, other):
        return coercion_model.bin_op(other, self, _op.truediv, reflected=True)

    def __floordiv__(self, other):
        if parent_of(other) is self._parent:
            return self._floordiv_(other)
        return coercion_model.bin_op(self, other, _op.floordiv)

    def __rfloordiv__(self, other):
        return coercion_model.bin_op(other, self, _op.floordiv, reflected=True)

    def __mod__(self, other):
        if parent_of(other) is self._parent:
            return self._mod_(other)
        return coercion_model.bin_op(self, other, _op.mod)

    def __rmod__(self, other):
        return coercion_model.bin_op(other, self, _op.mod, reflected=True)

    def __pow__(self, other):
        # (an exponent is never coerced into the base: an action, section 6)
        return coercion_model.bin_op(self, other, _op.pow)

    def __rpow__(self, other):
        return coercion_model.bin_op(other, self, _op.pow, reflected=True)

    def __eq__(self, other):
        if parent_of(other) is self._parent:
            return self._cmp_(other, _op.eq)
        return coercion_model.richcmp(self, other, _op.eq)

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __lt__(self, other):
        if parent_of(other) is self._parent:
            return self._cmp_(other, _op.lt)
        return coercion_model.richcmp(self, other, _op.lt)

    def __le__(self, other):
        if parent_of(other) is self._parent:
            return self._cmp_(other, _op.le)
        return coercion_model.richcmp(self, other, _op.le)

    def __gt__(self, other):
        if parent_of(other) is self._parent:
            return self._cmp_(other, _op.gt)
        return coercion_model.richcmp(self, other, _op.gt)

    def __ge__(self, other):
        if parent_of(other) is self._parent:
            return self._cmp_(other, _op.ge)
        return coercion_model.richcmp(self, other, _op.ge)

    __hash__ = object.__hash__


# ------------------------------------------------------------------ construction functors

class ConstructionFunctor:
    """A construction F, with this parent F(B): its rank orders it in a
    pushout's merge of two towers (section 5); `merge(other)` is the functor
    both merge to, or None.

    EXAMPLES::

        sage: F = QQ.construction()[0]; F, F.rank, F(ZZ), F.merge(F)
        (FractionField, 5, Rational Field, FractionField)
    """

    rank = 10

    def __call__(self, R):
        raise NotImplementedError

    def merge(self, other):
        return self if self == other else None

    def _key(self):
        return (type(self),)

    def __eq__(self, other):
        return isinstance(other, ConstructionFunctor) and self._key() == other._key()

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(self._key())

    def __repr__(self):
        return type(self).__name__


class FractionField(ConstructionFunctor):
    """R -> its fraction field (rank 5): QQ is FractionField(ZZ)."""

    rank = 5

    def __call__(self, R):
        return R.fraction_field()


# ------------------------------------------------------------------ the model

_OP_SYMBOLS = {_op.add: "+", _op.sub: "-", _op.mul: "*", _op.truediv: "/", _op.floordiv: "//",
               _op.mod: "%", _op.pow: "^", _op.lt: "<", _op.le: "<=", _op.eq: "==", _op.ne: "!=",
               _op.gt: ">", _op.ge: ">="}
_REFLECTED = {_op.add: "__radd__", _op.sub: "__rsub__", _op.mul: "__rmul__", _op.truediv: "__rtruediv__",
              _op.floordiv: "__rfloordiv__", _op.mod: "__rmod__", _op.pow: "__rpow__",
              _op.lt: "__gt__", _op.le: "__ge__", _op.eq: "__eq__", _op.ne: "__ne__",
              _op.gt: "__lt__", _op.ge: "__le__"}
_SWAPPED = {_op.lt: _op.gt, _op.le: _op.ge, _op.eq: _op.eq, _op.ne: _op.ne, _op.gt: _op.lt, _op.ge: _op.le}
_ACTION_OPS = (_op.mul, _op.truediv, _op.pow)
_SEQUENCES = (str, bytes, list, tuple)


def _bound(y, name):
    """y's special method name as Python binds it: the type's attribute, through its descriptor
    (a function, a staticmethod or a classmethod), never y's own instance attribute."""
    T = type(y)
    for k in T.__mro__:
        if name in k.__dict__:
            d = k.__dict__[name]
            get = getattr(type(d), "__get__", None)
            return d if get is None else get(d, y, T)
    raise AttributeError(name)


class CoercionModel:
    """Discovery of coercions, actions and pushouts, and the operations
    between elements of different parents (sections 4 to 6)."""

    def __init__(self):
        self.search_depth = 4      # a composite's length, through declared sources
        self.max_depth = 64        # nested entries (a hook that calls back in)
        self._depth = 0
        self._active = set()       # (id(type), id(type), op) of the hooks running (ids: a type's own
                                   # __hash__ may raise, and the types are alive while it runs)
        self.debug = False         # check composites against each other (tests)

    # ---- the entry guard
    def _enter(self, R, S):
        if self._depth >= self.max_depth:
            raise _SearchRefused("coercion search too deep: %r, %r" % (R, S))
        self._depth += 1

    def _leave(self):
        self._depth -= 1

    @staticmethod
    def _check_frozen(*ps):
        for P in ps:
            if isinstance(P, Parent) and not P._coercion_frozen:
                raise _SearchRefused("%r is still being constructed" % (P,))

    # ---- discovery
    def coerce_map(self, R, S):
        """R's coercion from S (a Map), or None, memoised; discovery uses the
        declared rules only (never another pair's memo), so the answer never
        depends on what was asked before."""
        S = _as_parent(S)
        if S is R:
            return IdentityMorphism(R)
        self._check_frozen(R, S)
        miss = self
        m = _MAPS.get(R, S, "map", miss)
        if m is not miss:
            return m
        self._enter(R, S)
        try:
            m = self._discover(R, S, 0, (R,))
        finally:
            self._leave()
        _MAPS.put(R, S, "map", m)
        return m

    def _rule(self, R, S):
        """R's own answer for S: a Map, False (terminal) or None."""
        if not isinstance(R, Parent):
            return None
        self._check_frozen(R)
        m = R._coerce_map_from_(S)
        if m is False:
            return False
        return _as_map(m, S, R) if m else None

    def _discover(self, R, S, depth, path):
        r = self._rule(R, S)
        if r is False or r is not None:
            return r or None
        found = []
        # S's registered embeddings: S -> T, and R from T
        if isinstance(S, Parent):
            for e in S._embeddings:
                T = e.codomain()
                if T is R:
                    found.append(e)
                elif depth + 1 < self.search_depth and T not in path:
                    m = self._discover(R, T, depth + 1, path + (T,))
                    if m is not None:
                        found.append(CompositeMap(e, m))
                if found and not self.debug:
                    return found[0]
        # composites through R's declared sources: S -> T (searched), T -> R (its rule)
        if depth + 1 < self.search_depth and isinstance(R, Parent):
            for T in R._coerce_sources:
                if T is S or T in path:
                    continue
                self._check_frozen(T)
                if self._rule(T, S) is False:
                    continue  # (a terminal negative on the path: no composite through T)
                step = self._rule(R, T) or Map(T, R)
                m = self._discover(T, S, depth + 1, path + (T,))
                if m is not None:
                    found.append(CompositeMap(m, step))
                    if not self.debug:
                        break
        if not found:
            return None
        if self.debug and len(found) > 1:
            self._check_agree(found)
        return found[0]

    def _check_agree(self, maps):
        """(debug) The candidates agree on a fixed sample of the domain."""
        D = maps[0].domain()
        sample = getattr(D, "_coercion_sample", None)
        if sample is None:
            return
        for x in sample():
            vals = [m(x) for m in maps]
            if any(v != vals[0] for v in vals[1:]):
                raise AssertionError("composite coercions disagree on %r: %r" % (x, vals))

    # ---- actions
    def get_action(self, R, S, op):
        """The action for x op y with x in R and y in S, or None: R's, then
        S's (as an action on the right of op)."""
        self._check_frozen(R, S)
        self._enter(R, S)
        try:
            if not (_is_model_parent(R) and _is_model_parent(S)):
                return None
            a = R._get_action_(S, op, True) if isinstance(R, Parent) else None
            if a is None and isinstance(S, Parent):
                a = S._get_action_(R, op, False)
            return a
        finally:
            self._leave()

    # ---- pushout
    def pushout(self, R, S):
        miss = self
        r = _PUSHOUTS.get(R, S, "pushout", miss)
        if r is miss:
            self._check_frozen(R, S)
            self._enter(R, S)
            try:
                r = self._pushout(R, S)
            except CoercionException as e:
                if e.args and e.args[0] == "Ambiguous Base Extension":
                    r = e
                else:
                    raise
            finally:
                self._leave()
            _PUSHOUTS.put(R, S, "pushout", r)
        if isinstance(r, CoercionException):
            raise CoercionException(*r.args)
        return r

    def _pushout(self, R, S):
        if R is S:
            return R
        if R.has_coerce_map_from(S):
            return R
        if S.has_coerce_map_from(R):
            return S
        tr, br = _tower(R)
        ts, bs = _tower(S)
        B = self._common_base(br, bs)
        if B is None:
            raise CoercionException("Ambiguous Base Extension", R, S)
        P = B
        for F in _merge_towers(tr, ts, R, S):
            P = F(P)
        return P

    def _common_base(self, a, b):
        cands = []
        for c in (a, b) + tuple(getattr(a, "_coerce_targets", ())) + tuple(getattr(b, "_coerce_targets", ())):
            if c not in cands:
                cands.append(c)
        for c in cands[:8]:
            if isinstance(c, Parent) and c.has_coerce_map_from(a) and c.has_coerce_map_from(b):
                return c
        return None

    # ---- binary operations
    def _plan(self, P, Q, op):
        """How x op y combines, x in P, y in Q (memoised per (P, Q, op)):
        ('action', A), ('coerce', mx, my, C) or None."""
        miss = self
        plans = _PLANS.get(P, Q, "plan", miss)
        if plans is miss:
            plans = {}
            _PLANS.put(P, Q, "plan", plans)
        if op in plans:
            return plans[op]
        self._check_frozen(P, Q)
        self._enter(P, Q)
        try:
            plan = self._make_plan(P, Q, op)
        finally:
            self._leave()
        plans[op] = plan
        return plan

    def _make_plan(self, P, Q, op):
        if op in _ACTION_OPS:
            a = self.get_action(P, Q, op)
            if a is not None:
                return ("action", a)
        my = P.coerce_map_from(Q) if isinstance(P, Parent) else None
        mx = Q.coerce_map_from(P) if isinstance(Q, Parent) else None
        if my is not None:
            # (both ways: the left operand's parent wins, section 5)
            return ("coerce", None, my, P)
        if mx is not None:
            return ("coerce", mx, None, Q)
        if isinstance(P, Parent) and isinstance(Q, Parent):
            try:
                C = self.pushout(P, Q)
            except _SearchRefused:
                # (a transient refusal: no plan is cached from it)
                raise
            except (CoercionException, NotImplementedError):
                return None
            # (the pushout must take both: pushout(GF(5), QQ) is GF(5), which
            # QQ doesn't coerce into)
            mx, my = C.coerce_map_from(P), C.coerce_map_from(Q)
            if mx is not None and my is not None:
                return ("coerce", mx, my, C)
        return None

    def bin_op(self, x, y, op, reflected=False):
        """x op y, between parents (design section 6).  reflected: Python
        called y's reflected method, after x's own gave up."""
        P, Q = parent_of(x), parent_of(y)
        if _is_model_parent(P) and _is_model_parent(Q):
            plan = self._plan(P, Q, op)
            if plan is not None:
                if plan[0] == "action":
                    return plan[1].act(x, y)
                _, mx, my, C = plan
                return op(x if mx is None else mx(x), y if my is None else my(y))
        # (two parents of the model: its answer is final; otherwise the
        # other operand's own code may still answer)
        if not (isinstance(P, Parent) and isinstance(Q, Parent)):
            r = self._hook(x, y, P, Q, op, reflected)
            if r is not NotImplemented:
                return r
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (_OP_SYMBOLS[op], _name(P), _name(Q)))

    def _hook(self, x, y, P, Q, op, reflected):
        """The compatibility hook: the other operand's own method, for an
        operand the model can't decide (a family not on Parent yet, NumPy's
        arrays, a user's class); NotImplemented if it gives up.  A re-entry
        for the same types and operator gives up at once, never recursing."""
        # (reflected: x's own method already gave up, Python said so)
        key = (id(type(x)), id(type(y)), op)
        if reflected or key in self._active:
            return NotImplemented
        self._check_frozen(P, Q)
        self._enter(P, Q)
        self._active.add(key)
        try:
            f = getattr(y, _REFLECTED[op], None)
            return NotImplemented if f is None else f(x)
        finally:
            self._active.discard(key)
            self._leave()

    def richcmp(self, x, y, op):
        """x op y for a comparison: in a parent both coerce into; with none,
        == is False and != True (X5), None is below everything, and any other
        order is Sage's TypeError."""
        P, Q = parent_of(x), parent_of(y)
        if _is_model_parent(P) and _is_model_parent(Q):
            plan = self._plan(P, Q, _op.eq)
            if plan is not None and plan[0] == "coerce":
                _, mx, my, C = plan
                return op(x if mx is None else mx(x), y if my is None else my(y))
        if not (isinstance(P, Parent) and isinstance(Q, Parent)):
            r = self._hook(x, y, P, Q, op, False)
            if r is not NotImplemented:
                return r
        if op is _op.eq:
            return False
        if op is _op.ne:
            return True
        if y is None:
            return op in (_op.gt, _op.ge)
        if x is None:
            return op in (_op.lt, _op.le)
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (_OP_SYMBOLS[op], _name(P), _name(Q)))

    def sequence_action(self, R, S, op, self_on_left):
        """Sage's action of an integral element on a Python sequence (on its
        left, for `*`): n * [1] is [1]*n; a non-integral one is the
        element's TypeError (its __index__)."""
        if op is _op.mul and self_on_left and isinstance(S, type):
            for base in _SEQUENCES:
                if issubclass(S, base) and S.__rmul__ is base.__rmul__:
                    def act(x, y, base=base):
                        # (the action is cached with the plan: a __rmul__ given to the type later
                        # gets the element itself, as Sage gives it)
                        f = type(y).__rmul__
                        if f is not base.__rmul__:
                            r = _bound(y, "__rmul__")(x)
                            if r is NotImplemented:
                                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'"
                                                % (_name(R), _name(type(y))))
                            return r
                        return _op.index(x) * y
                    return Action(R, S, op, act)
        return None


coercion_model = CoercionModel()


def _tower(R):
    """([F1, ..., Fk], B) with R = Fk(...F1(B)) (B has no construction)."""
    fs = []
    c = R.construction() if isinstance(R, Parent) else None
    while c is not None:
        F, R = c
        fs.append(F)
        c = R.construction() if isinstance(R, Parent) else None
    fs.reverse()
    return fs, R


def _merge_towers(a, b, R, S):
    """The two towers merged from the base up, as two sorted lists merge
    (K1): each keeps its own order; at each step the next functors are equal
    (taken once), merge (their merge taken), or the smaller rank goes first;
    unmergeable functors of equal rank are ambiguous."""
    out, i, j = [], 0, 0
    while i < len(a) or j < len(b):
        if i == len(a):
            out.append(b[j]); j += 1
        elif j == len(b):
            out.append(a[i]); i += 1
        else:
            f, g = a[i], b[j]
            if f == g:
                out.append(f); i += 1; j += 1
                continue
            m = f.merge(g)
            if m is None:
                m = g.merge(f)
            if m is not None:
                out.append(m); i += 1; j += 1
            elif f.rank < g.rank:
                out.append(f); i += 1
            elif g.rank < f.rank:
                out.append(g); j += 1
            else:
                raise CoercionException("Ambiguous Base Extension", R, S)
    return out


# Python scalar types: the parent Sage's pushout takes for them
def _scalar_parent(T):
    k = "int" if T in (int, bool) else "float" if T is float else "complex" if T is complex else _numpy_kind(T)
    if k in ("int", "bool"):
        return _ZZ[0]
    if k == "float":
        raise NotImplementedError("pushout with %r (into RDF) is not available in sagebrush yet" % (T,))
    if k == "complex":
        raise NotImplementedError("pushout with %r (into CDF) is not available in sagebrush yet" % (T,))
    raise TypeError("not a scalar type")


def pushout(R, S):
    """The smallest parent R and S both map into, from their constructions
    (Sage's sage.categories.pushout.pushout); Python scalar types count as
    ZZ.  It need not take both by coercions: arithmetic requires that too.

    EXAMPLES::

        sage: from sage.categories.pushout import pushout
        sage: pushout(QQ, ZZ), pushout(int, int), pushout(ZZ, int)
        (Rational Field, <class 'int'>, Integer Ring)
        sage: pushout(QQ, str)
        Traceback (most recent call last):
        ...
        TypeError: not a scalar type
    """
    R, S = _as_parent(R), _as_parent(S)
    if R is S:
        return R
    if isinstance(R, type):
        R = _scalar_parent(R)
    if isinstance(S, type):
        S = _scalar_parent(S)
    for P in (R, S):
        if not isinstance(P, Parent):
            raise NotImplementedError("pushout with %r is not available in sagebrush yet" % (P,))
    return coercion_model.pushout(R, S)
