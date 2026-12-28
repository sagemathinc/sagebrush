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
try:
    from sys import _getframe
except ImportError:
    pass  # (a browser that has none: _asked)
from weakref import ref as _ref

# The class of symbolic expressions: _sage_expr puts it here as it defines it, so nothing is a symbolic expression while
# that module isn't loaded (Magma mode's start and Python's leave it out: some MB of heap).
_EXPRESSION = ()


def _is_expression(x):
    """Whether x is a symbolic expression (an element of Sage's SR), asked
    without loading the symbolic ring's module.  The library asks it here
    only: test/sage-expression-question.test.ts."""
    return isinstance(x, _EXPRESSION)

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
            P = p()
            # (an element of an order of a number field counts as one of the field)
            return x._K if T.__name__ == "NumberFieldElement" else P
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
_OF_POLYNOMIALS = _POLYNOMIALS + _FRACTIONS


def left_of_several(f, g):
    """f == g for a polynomial or a fraction f that has no answer of its own beside g: NotImplemented, so that g is
    asked, but where both are zero and g has several variables.  The zero of several variables is equal to every zero
    from the left only (_sage_mpoly._zero_meets_all).

    EXAMPLES::

        sage: z = RR['y,z'](0); [(z == f, f == z) for f in (QQ['x'](0), GF(7)['x'](0), Frac(QQ['x'])(0), QQ['y'](0))]
        [(True, False), (True, False), (True, False), (True, True)]
    """
    if type(g).__name__ != "MPolynomial" or g._d or f:
        return NotImplemented
    r = g._equals(f)
    return r is not NotImplemented and r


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
        return 0 if _over_symbols(R) else int(getattr(R, "characteristic", int)())
    except (TypeError, NotImplementedError):
        return 0


def _over_symbols(R):
    """Whether R is SR or a ring over it."""
    while not getattr(R, "_symbolic_ring", False):
        B = R.base_ring() if hasattr(R, "base_ring") else R
        if B is R:
            return False
        R = B
    return True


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


def _constant_number(x, python=False):
    """The number that a constant polynomial or fraction is, whatever rings are between them; any other x itself.
    A TypeError for a polynomial or fraction that is not constant (its text could be long: it isn't in the message).
    python: for float(), int(), complex(), RDF and CDF, which know no residue in a field of fractions, as Sage.

    EXAMPLES::

        sage: c = QQ['s']['x'](5/2); RR(c), AA(c), float(c), int(c), RealField(100)(Frac(QQ['x'])(1/4))
        (2.50000000000000, 5/2, 2.5, 2, 0.25000000000000000000000000000)
        sage: from _parents import _constant_number  # sagebrush only
        sage: _constant_number(c), _constant_number(7)  # sagebrush only
        (5/2, 7)
        sage: h = Frac(GF(7)['x'])(2); RR(h)
        2.00000000000000
        sage: RDF(h)
        Traceback (most recent call last):
        ...
        TypeError: a fraction over a ring of characteristic 7 is no number
        sage: RR(QQ['x'].gen())
        Traceback (most recent call last):
        ...
        TypeError: not a constant polynomial
    """
    while _is_a(x, _OF_POLYNOMIALS):
        kind, c = _layer(x)
        if kind != "constant":
            raise TypeError("not a constant polynomial")
        if python and type(x).__name__ == "FractionFieldElement" and _characteristic(x):
            raise TypeError("a fraction over a ring of characteristic %s is no number" % _characteristic(x))
        if type(c).__name__ == "_RealLiteral" and not _is_a(x, _SEVERAL):
            # (a coefficient is the rounded number, not the digits it was written with: RealField(100)(RR['x'](0.1));
            # in several variables it keeps them, as Sage)
            c = c.parent()(float(c))
        x = c
    return x


# The methods __float__, __int__ and __complex__ of polynomials and fractions: a constant converts as its number does
# when the program asks for it.  They answer no call of the library's own: much of it reads its arguments with int(n),
# and a constant 5/2 would be 2 there, where Sage refuses it (randint, random_prime, a default precision); and an
# operation or == that tries float() or complex() on its other operand would find a number where it has none in common.
# The library converts constants by _constant_number, where that is meant.
# (A conversion that is called often knows these classes by their __float__, which is faster than isinstance with Fraction.)
def _asked(x, kind, instead):
    """A TypeError unless the method of x that calls this was called by the program (map(int, ...) counts for its caller)."""
    try:
        f = _getframe(2)
        library = f.f_code.co_filename.startswith(_LIBRARY) if _LIBRARY else f.f_globals.get("__name__") != "__main__"
    except (AttributeError, RuntimeError, ValueError, NameError):
        # (Firefox and Safari can't tell who called: refused, not guessed)
        raise TypeError("%s() of a constant polynomial or fraction is not available in this browser; %s of it is" % (kind, instead)) from None
    if library:
        raise TypeError("%s() argument must be a number, not %r" % (kind, type(x).__name__))


def _constant_float(self):
    _asked(self, "float", "RDF()")
    return _float_of(self)


def _float_of(x):
    c = _constant_number(x, True)
    try:
        return float(c)
    except OverflowError:
        # (an infinity, as Sage's float() of an integer or a rational past the doubles)
        from _sage_rdf import _double
        return _double(c)


def _constant_int(self):
    _asked(self, "int", "ZZ()")
    c, x = _constant_number(self, True), self
    while _is_a(x, _OF_POLYNOMIALS):
        if _is_a(x, _FRACTIONS) and x.denominator() != 1 and x.denominator().degree() <= 0:
            # (5/2 in the fraction field of ZZ['x'], at any level, as Sage; in that of QQ['x'] it has the denominator 1 and gives 2)
            raise TypeError("the denominator is not 1")
        x = _layer(x)[1]
    if _is_a(c, _ALGEBRAIC):
        raise TypeError("int() argument must be a string, a bytes-like object or a real number, not %r" % type(self).__name__)
    return int(c)


def _constant_complex(self):
    _asked(self, "complex", "CDF()")
    c = _constant_number(self, True)
    try:
        return complex(c)
    except OverflowError:
        return complex(_float_of(self))


# (the folder of the library's modules, this one's too; "" where they have none)
_LIBRARY = _constant_int.__code__.co_filename
_LIBRARY = _LIBRARY[:max(_LIBRARY.rfind("/"), _LIBRARY.rfind("\\")) + 1]


def _proportional(n, d):
    """Whether the polynomials n and d over real or complex numbers, neither of them 0, are proportional: the products
    of each one's coefficients with the leading coefficient of the other, of the numbers as they are stored, rounded
    to the precision of the ring. Nothing over- or underflows there.

    EXAMPLES::

        sage: from _parents import _proportional  # sagebrush only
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

    EXAMPLES::

        sage: from _parents import _numbers_in  # sagebrush only
        sage: y = RR['x,z']['y'].gen(); x = y.parent()('x'); _numbers_in(3*x*y + 2)  # sagebrush only
        (Real Field with 53 bits of precision, {(0, (0, 0)): 2.00000000000000, (1, (1, 0)): 3.00000000000000})
    """
    K = f.parent().base_ring()
    if type(f).__name__ == "MPolynomial":
        terms = {tuple(int(i) for i in e): c for e, c in f.dict().items()}
    else:
        terms = {i: c for i, c in enumerate(f.list()) if c}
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

        sage: from _parents import _quotient_of_coefficients  # sagebrush only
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
            if n.degree() < d.degree() and n or n.degree() > d.degree() or n.parent().ngens() > 1 or getattr(n.parent().base_ring(), "is_exact", lambda: True)():
                return "other", None
            # (nothing cancels over inexact numbers: x/x is 1, 2*x/x is 2, 0/x is 0; in several variables
            # Sage has x/x in no ring of numbers)
            if not n:
                K = n.parent().base_ring()
                while hasattr(K(1), "constant_coefficient"):
                    K = K.base_ring()
                return "constant", K(0)  # (the zero of its numbers: that of CC is not in QQ)
            if hasattr(n.leading_coefficient(), "constant_coefficient"):
                c = _quotient_of_coefficients(n, d)
                return ("other", None) if c is None else ("constant", c)
            if not _proportional(n, d):
                return "other", None
            c = n.leading_coefficient() / d.leading_coefficient()
            return ("constant", c) if c and c - c == 0 else ("other", None)
        n, d = n.constant_coefficient(), d.constant_coefficient()
        if d == 1:
            return "constant", n
        return "constant", (_parent_QQ()(n) / d if isinstance(n, int) else n / d)
    if _is_a(x, _SERIES):
        if x._prec is None and (not x._c or x._v == 0 and len(x._c) == 1):
            return "constant", x._c[0] if x._c else x._R._base(0)
        return "other", None
    return None, None


def _has_embedding(K):
    """Whether the number field K has an embedding in the complex numbers."""
    return getattr(K, "_emb", None) is not None or getattr(K, "_cyclotomic_order", None) is not None


def _embedded(x, real):
    """Whether x, an element of a number field, has a value in the real
    (real=True) or the complex numbers: its field has an embedding, and x is
    rational or the embedding is a real one for the real numbers."""
    K = x._K  # (x may be an element of an order)
    if not _has_embedding(K):
        return False
    return not real or _rational(x) is not None or getattr(K, "_cyclotomic_order", None) is None and "I" not in str(K._emb)


def _parent_QQ():
    return _modules["_sage_poly"].QQ


def _rules():
    """lib/_sage_member.py, the rules of `x in R`, loaded at the first one
    that needs them."""
    global _member_rules
    if _member_rules is None:
        import _sage_member
        _member_rules = _sage_member
    return _member_rules


_member_rules = None


def in_no_ring(x):
    """Whether x is an element of no ring, though it may convert into one
    when that is asked for, QQ(x): a cusp, a Hecke operator, an element of
    an additive group.  It never coerces: it is in no ring, and no
    coefficient or entry.

    EXAMPLES::

        sage: import _parents
        sage: _parents.in_no_ring(Cusp(1/2)), _parents.in_no_ring(1/2), Cusp(1/2) in QQ['x'], QQ(Cusp(1/2))
        (True, False, False, 1/2)
    """
    return getattr(type(x), "_no_scalar", False)


def member(R, x):
    return _rules().member(R, x)


def number_field_member(K, x):
    return _rules().number_field_member(K, x)


def value_member(R, x):
    return _rules().value_member(R, x)


def polynomial_member(R, x, B=None):
    return not in_no_ring(x) and _rules().polynomial_member(R, x, B)


def fraction_member(F, x):
    return not in_no_ring(x) and _rules().fraction_member(F, x)


def series_member(R, x):
    return not in_no_ring(x) and _rules().series_member(R, x)


def matrix_member(M, x):
    return _rules().matrix_member(M, x)


def _in_one_parent(a, b):
    """Coerce a pair in the model, preserving both operands on an identity map."""
    P, Q = parent_of(a), parent_of(b)
    if P is Q:
        return a, b
    plan = coercion_model._plan(P, Q, _op.eq)
    if plan is not None:
        _, left, right, _ = plan
        return (left(a) if left else a, right(b) if right else b)
    return None


def _same_value(a, b):
    """Compare even identical operands by value (a NaN is unordered)."""
    return bool(a == b)


class _NotOfFactorization:
    """A list method that a factorization doesn't have."""

    def __init__(self, name):
        self._name = name

    def __get__(self, F, cls=None):
        raise AttributeError("'%s' object has no attribute '%s'" % ((cls or type(F)).__name__, self._name))


def _int_powers(pairs):
    """The pairs (p, e) with Python ints as exponents, which Sage has there too; only what factor(n) of an integer
    itself returns has Integers (under CPython, sagebrush/_integers.py)."""
    return [(p, int(e) if isinstance(e, int) else e) for p, e in pairs]


def _remake_factorization(cls, pairs, state):
    F = cls.__new__(cls)
    list.extend(F, pairs)
    F.__dict__.update(state)
    return F


def _arithmetic():
    import _sage_factorization
    return _sage_factorization


class FactorizationOrder:
    """A sequence of powers with a unit. Compare product, unit, then powers.

    EXAMPLES::

        sage: factor(-12) < factor(-2), factor(8) > factor(6)
        (True, True)
        sage: F = factor(-12/5); hash(F) == hash((F.unit(), tuple(F)))
        True
    """
    _factor_type = "factorization.Factorization"
    _unit = 1
    _scalar = False
    _ordered_product = False

    for _name in ("append", "clear", "extend", "insert", "pop", "remove", "reverse",
                  "__delitem__", "__iadd__", "__imul__"):
        locals()[_name] = _NotOfFactorization(_name)

    def __reduce__(self):
        return _remake_factorization, (type(self), list(self), self.__dict__)

    def __copy__(self):
        return _remake_factorization(type(self), _int_powers(self), self.__dict__)

    def __deepcopy__(self, memo):
        from copy import deepcopy
        return _remake_factorization(type(self), deepcopy(_int_powers(self), memo), deepcopy(self.__dict__, memo))

    def __hash__(self):
        return hash((getattr(self, "_unit", 1), tuple(self)))

    def unit(self):
        """The unit, including the sign of a rational factorization."""
        return self._unit

    def value(self):
        """Multiply the powers, taking reciprocals in QQ."""
        v = self._unit
        for p, e in self:
            if e < 0 and isinstance(p, int):
                p = _parent_QQ()(p)
            v *= p ** e
        return v

    expand = prod = value

    def __add__(self, other):
        return _arithmetic()._add(self, other)

    __radd__ = __add__

    def __mul__(self, other):
        return _arithmetic()._multiply(self, other)

    def __rmul__(self, other):
        if not self.is_commutative():
            import sage_all
            return sage_all.Factorization([(other, 1)]) * self
        return self * other

    def __pow__(self, n):
        return _arithmetic()._power(self, n)

    def __invert__(self):
        return _arithmetic()._invert(self)

    def __setitem__(self, index, item):
        raise TypeError("factorization entries cannot be assigned")

    def __neg__(self):
        return _remake_factorization(type(self), _int_powers(self), dict(self.__dict__, _unit=-self._unit))

    def __sub__(self, other):
        return self.value() - (other.value() if isinstance(other, FactorizationOrder) else other)

    def __rsub__(self, other):
        return other - self.value()

    def __truediv__(self, other):
        return _arithmetic()._multiply(self, other, -1)

    def is_integral(self):
        return all(e >= 0 for p, e in self)

    def is_commutative(self):
        return not self._ordered_product

    def universe(self):
        return parent_of(self[0][0]) if self else parent_of(self._unit)

    def radical(self):
        if not self.is_integral():
            raise ValueError("negative powers have no integral radical")
        return _remake_factorization(type(self), [(p, 1) for p, e in self], dict(self.__dict__, _unit=1))

    def base_change(self, ring):
        import sage_all
        return sage_all.Factorization([(ring(p), e) for p, e in self], ring(self._unit), sort=False)

    def _combine(self, other, choose):
        import sage_all
        if not self.is_commutative() or not other.is_commutative():
            raise NotImplementedError("Choose a commutative ring to compute a factorization gcd or lcm.")
        left, right = dict(self), dict(other)
        bases = ([p for p in left if p in right] if choose is min else dict.fromkeys(list(left) + list(right)))
        powers = [(p, choose(left.get(p, 0), right.get(p, 0))) for p in bases]
        return sage_all.Factorization(powers)

    def gcd(self, other):
        return self._combine(other, min)

    def lcm(self, other):
        return self._combine(other, max)

    def subs(self, *args, **kwds):
        import sage_all
        def sub(p):
            if (hasattr(p, "nrows") and p.base_ring() is not sage_all.SR
                    and not hasattr(p.base_ring(), "variable_names")):
                return p
            if hasattr(p, "subs"):
                return p.subs(*args, **kwds)
            if hasattr(parent_of(p), "is_abelian"):
                raise TypeError("Permutation factors do not support substitution.")
            return p

        if len(args) > 1:
            raise TypeError("Supply a single substitution mapping.")
        if self and args and _is_a(self[0][0], _POLYNOMIALS):
            if _is_a(self[0][0], _SEVERAL):
                if not isinstance(args[0], dict):
                    raise AttributeError("Use a mapping to substitute in a multivariate factorization.")
            elif not args[0]:
                args = ()
        unit = sub(self._unit)
        pairs = [(sub(p), e) for p, e in self]
        if not unit or any(not p and e > 0 for p, e in pairs):
            return self.universe()(0)
        return sage_all.Factorization(pairs, unit)

    __call__ = subs

    def _ordered(self, other, op, symbol):
        """Comparison hook for the arithmetic module."""
        return self._compare_factorization(other, op)

    def _compare_factorization(self, other, op):
        if not isinstance(other, FactorizationOrder):
            if op in SIGNS and (is_exact_number(other) or not isinstance(parent_of(other), type)):
                reverse = {_op.lt: ">", _op.le: ">=", _op.gt: "<", _op.ge: "<="}
                kind = self._factor_type
                raise TypeError("unsupported operand parent(s) for %s: '%s' and '<class 'sage.structure.%s'>'"
                                % (reverse[op], parent_of(other), kind))
            if isinstance(other, list):
                if op in (_op.eq, _op.ne):
                    return op is _op.ne
                raise TypeError("'%s' not supported between instances of '%s' and '%s'"
                                % (SIGNS[op], type(self).__name__, type(other).__name__))
            return NotImplemented
        if hasattr(self, "_order_ideals") or hasattr(other, "_order_ideals"):
            if op in (_op.eq, _op.ne):
                return op(list(self), list(other))
            return op(_arithmetic()._order(self, other, SIGNS[op]), 0)
        for a, b in ((self.value(), other.value()), (self._unit, other._unit)):
            if not _same_value(a, b):
                return op(a, b)
        for (p, e), (q, f) in zip(self, other):
            if not _same_value(p, q):
                return op(p, q)
            if e != f:
                return op(e, f)
        return op(len(self), len(other))

    def __eq__(self, other):
        return self._compare_factorization(other, _op.eq)

    def __ne__(self, other):
        return self._compare_factorization(other, _op.ne)

    def __lt__(self, other):
        return self._compare_factorization(other, _op.lt)

    def __le__(self, other):
        return self._compare_factorization(other, _op.le)

    def __gt__(self, other):
        return self._compare_factorization(other, _op.gt)

    def __ge__(self, other):
        return self._compare_factorization(other, _op.ge)

    # rewritten from public sources: Sage 10.10 printed answers, DECISIONS-10 §§7–8
    def _set_powers(self, pairs, unit, scalar, sort=True):
        pairs = _int_powers(pairs)
        if not scalar and pairs and not _is_a(pairs[0][0], _POLYNOMIALS):
            parent = parent_of(pairs[0][0])
            if hasattr(parent, "is_commutative"):
                self._ordered_product = not parent.is_commutative()
            elif hasattr(parent, "nrows") and hasattr(parent, "ncols"):
                self._ordered_product = parent.nrows() > 1
            elif hasattr(parent, "is_abelian"):
                self._ordered_product = not parent.is_abelian()
            if not self.is_commutative() or hasattr(parent, "is_abelian") or hasattr(parent, "nrows"):
                if isinstance(unit, int) and unit == 1:
                    unit = parent.one()
            if hasattr(parent, "nrows") and self.is_commutative():
                # Scalar matrices may also be mutable and hence unhashable.
                entries = {}
                for p, e in pairs:
                    k = p[0, 0] if parent.nrows() else 1
                    entries[k] = entries.get(k, 0) + e
                keys = sorted(entries) if sort else entries
                list.__init__(self, [(parent(k), entries[k]) for k in keys if entries[k]])
                self._unit, self._scalar = unit, scalar
                return
        if not self.is_commutative():
            terms = []
            for p, e in pairs:
                if terms and terms[-1][0] == p:
                    e += terms.pop()[1]
                if e:
                    terms.append((p, e))
            list.__init__(self, terms)
            self._unit, self._scalar = unit, scalar
            return
        powers = {}
        for p, e in pairs:
            powers[p] = powers.get(p, 0) + e
        terms = [(p, e) for p, e in powers.items() if e]
        list.__init__(self, terms)
        self._unit = unit
        self._scalar = scalar
        if sort:
            self.sort()

    def sort(self):
        if not self.is_commutative():
            return
        if self and all(_is_a(p, _POLYNOMIALS) or type(p).__name__ == "Polynomial_padic" for p, e in self):
            list.sort(self, key=lambda t: (t[0].degree(), t[1], t[0]))
        elif self and type(self[0][0]).__name__ == "Expression":
            list.sort(self, key=lambda t: t[0])
        elif not hasattr(self, "_order_ideals"):
            list.sort(self)

    def simplify(self):
        self._set_powers(list(self), self._unit, self._scalar, sort=False)

    def __repr__(self):
        if not self:
            return str(self._unit)
        parts = []
        if self._unit != (1 if self.is_commutative() else self.universe().one()):
            parts.append(str(self._unit) if self._scalar else "(%s)" % self._unit)
        for p, e in self:
            s = str(p)
            if (parts or len(self) > 1 or e != 1) and (" + " in s or " - " in s or "\n" in s or not self._scalar and s.startswith("-")):
                s = "(%s)" % s
            parts.append(s if e == 1 else "%s^%d" % (s, e))
        return " * ".join(parts)

    def _latex_(self):
        from _sage_poly import _latex_factorization
        from _sage_expr import latex
        if not self:
            return str(latex(self._unit))
        u = None if self._unit == 1 else str(latex(self._unit))
        return _latex_factorization([(str(latex(p)), e) for p, e in self], u, self._scalar)


# an order's operator, as it is written
SIGNS = {_op.lt: "<", _op.le: "<=", _op.gt: ">", _op.ge: ">="}


def is_exact_number(x):
    """Whether x is an exact scalar for numerical comparison."""
    return isinstance(x, (int, _Fraction)) or _is_a(x, _ALGEBRAIC) or _is_a(x, _NUMBER_FIELD)


def order_methods():
    """The four Python ordering methods of a class with _order(self, other, op)."""
    def method(op):
        return lambda self, other: self._order(other, op)
    return tuple(method(op) for op in (_op.lt, _op.le, _op.gt, _op.ge))


def coefficient_index(i):
    """An integral power, using Python's index protocol."""
    if type(i).__name__ == "Expression" and i._s.startswith("n"):
        i = i.pyobject()
    return _op.index(i)


def polynomial_order(a, b, op):
    """Compare in a common polynomial ring, highest power first.

    EXAMPLES::

        sage: x = ZZ['x'].gen()
        sage: -1 < 0*x < -x, 5*x + 1 <= GF(5)['x'](1)
        (True, True)
    """
    if b is None:
        return op(1, 0)
    if type(b).__name__ == "Expression":
        from _sage_order import symbolic
        return symbolic(a, b, op)
    if type(b).__name__ in ("_SeriesPolynomial", "FractionFieldElement"):
        return NotImplemented
    if _is_a(b, _SERIES):
        if _is_a(a, _TOWER):
            return op(*a._series_pair(b, "<"))
        return NotImplemented
    if _is_a(a, _TOWER) and not a.parent()._symbolic and _is_a(b, _ALGEBRAIC):
        if a.base_ring().base_ring() in (_ZZ[0], _parent_QQ()):
            return op(1, 0) if a.degree() > 0 else op(a[0], b)
    if _is_a(b, _SEVERAL):
        if _is_a(a, _TOWER):
            if a.parent()._symbolic:
                if _characteristic(b):
                    from _sage_order import incompatible
                    return incompatible(a, b, op)
                from sage_all import SR
                value = SR(b._num) / SR(b._den) if _is_a(b, _FRACTIONS) else SR(b)
                return op(a, a.parent()([value]))
            return op(*a._pair(b))
        # Its ring owns variable merging, also for constants and zero.
        return NotImplemented
    if type(b).__name__ == "RealIntervalElement":
        if _is_a(a, (("_sage_rpoly", "PolynomialInexact"),)):
            from _sage_order import incompatible
            return incompatible(a, b, op)
        from sage_all import AA, QQbar, QQ, ZZ
        base = a.base_ring()
        if base in (ZZ, QQ, AA):
            return op(1, 0) if a.degree() > 0 else op(b.parent()(a[0]), b)
        if a.degree() > 0 and (base is QQbar or _has_embedding(base)):
            return op(1, 0)
    if _is_a(b, _POLYNOMIALS):
        left = getattr(a.parent(), "_symbolic", False)
        if left != getattr(b.parent(), "_symbolic", False):
            symbolic_poly, ordinary = (a, b) if left else (b, a)
            base = ordinary.base_ring()
            needs_place = (type(base).__name__ == "NumberField_absolute" or
                           getattr(base, "_use_generic_polynomials", False) and
                           not type(base).__name__.startswith("_Algebraic"))
            if _characteristic(ordinary) or (needs_place and not _has_embedding(base)):
                from _sage_order import incompatible
                return incompatible(a, b, op)
            if symbolic_poly.degree() > 0:
                return op(int(left), int(not left))
            return op(symbolic_poly[0], b) if left else op(a, symbolic_poly[0])
    if type(a) is not type(b) or a.parent() is not b.parent():
        from _sage_order import polynomial_pair, mixed_polynomial
        result = mixed_polynomial(a, b, op)
        if result is not None:
            return result
        pair = polynomial_pair(a, b, op)
        if pair is None or pair is NotImplemented:
            return NotImplemented if pair is NotImplemented else op is _op.ne
        a, b = pair
    from _sage_order import coefficient_order
    return coefficient_order(a, b, op)


def complex_order(a, b, op):
    """Compare the real components first, including for mixed precisions."""
    from _sage_real import _complex_compare
    return _complex_compare(a, b, op)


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
    _only = False  # (whether there is no other ring morphism from this domain to this codomain)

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
        return (self._only or (type(self), self._kind), id(self._domain), id(self._codomain))

    def __eq__(self, other):
        return self._key() == other._key() if isinstance(other, Map) else NotImplemented

    def __hash__(self):
        return hash((id(self._domain), id(self._codomain)))  # (that of an equal finite field morphism)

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
        self._only = first._only and second._only

    def _call_(self, x):
        return self._second._call_(self._first._call_(x))

    def _repr_defn(self):
        a, b = repr(self._first).split("\n"), repr(self._second).split("\n")
        return "\n".join([a[0]] + ["        " + t for t in a[1:]] + ["        then"]
                         + ["          " + b[0]] + ["        " + t for t in b[1:]])

    def _key(self):
        return Map._key(self) if self._only else (CompositeMap, self._first._key(), self._second._key())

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
            while not hasattr(B, "is_integral_domain") and not B.is_field():
                B = B.base_ring()  # (RR['z'])
            return not hasattr(B, "is_integral_domain") or B.is_integral_domain()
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
