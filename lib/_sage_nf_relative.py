"""Relative number fields K[b] over an absolute number field K, as in Sage:
NumberField(...).extension(...) builds them. Kept apart from _sage_nf so
that only users of extension() load this code."""

from fractions import Fraction as _F
import sys as _sys

from _sage_frac import QuotientRing_, QuotientElement
from _sage_poly import hash_key
from _sage_nf import (_NumberFieldMap, NumberField_absolute, NumberFieldElement, _ParentMethods, _RationalValue, _inexact_number, _is_algebraic,
                      _is_expression,
                      _is_nf_polynomial, _more, _sa)


class NumberField_relative(QuotientRing_, _ParentMethods):
    """A simple extension K[b] of an absolute number field K."""

    _is_generic_field = True
    _use_generic_polynomials = True
    _place = None  # the field of the top equation with the root that embedding= chose
    _source = None  # the field that change_names renamed

    def _field_key(self):
        return self.base_field(), tuple(self._f.list()), self._f.variable_name(), self._name, self._place, self._source

    def __eq__(self, other):
        return self is other or isinstance(other, NumberField_relative) and self._field_key() == other._field_key()

    def __hash__(self):
        # (kept: a tower's hash goes through every field below it)
        h = self.__dict__.get("_hash_value")
        if h is None:
            h = self._hash_value = hash(self._field_key())
        return h

    def __repr__(self):
        return "Number Field in %s with defining polynomial %s over its base field" % (self._name, self._f)

    def __reduce__(self):
        if self._source is not None:
            return _renamed, (self._source, self.variable_names())
        return _restore_tower, (self.base_field(), tuple(self._f.list()), self._f.variable_name(), self._name, self._place)

    def __contains__(self, x):
        if x is None or isinstance(x, (str, list, tuple)) or type(x).__name__ == "Series":
            return False
        if isinstance(x, (int, _F)):
            return True
        if isinstance(x, (_RelativeElement, NumberFieldElement)):
            S = x._K if isinstance(x, NumberFieldElement) else x.parent()
            if S is self or _below(self, S):
                return True
            if isinstance(x, NumberFieldElement) and (self.has_coerce_map_from(S) or x._is_rational() and x in self.base_field()):
                return True
            from _sage_nf_convert import _descends
            return isinstance(x, _RelativeElement) and _descends(x, self)
        from _sage_nf import _layer, _is_a, _FRACTIONS
        kind, c = _layer(x)
        if kind == "constant" and _is_a(x, _FRACTIONS) and isinstance(c, _RationalValue) and c._is_rational():
            return True
        return kind == "constant" and c in self

    def variable_name(self):
        return self._name

    __getitem__ = NumberField_absolute.__getitem__

    def __call__(self, x=0):
        if isinstance(x, _RelativeElement):
            if x.parent() is self:
                return x
            if x.parent() != self:
                y = _between(self, x)
                if y is not None:
                    return y
                if _below(x.parent(), self):
                    from _sage_nf_convert import _descend
                    try:
                        return _descend(x, self)
                    except ValueError as e:
                        raise TypeError(str(e)) from None
                if not x._is_rational():
                    raise TypeError("no natural map between relative fields")
                return self(x._rational_())
        if getattr(x, "_is_ffmatrix", False) or type(x).__name__ in ("Polynomial_ff", "Series"):
            raise TypeError("not a scalar in this number field")
        from _sage_nf import _is_vector
        if _is_vector(x):
            # (its entries are coordinates in the base field, residues lifted, as Sage)
            from _sage_ff import IntegerMod
            x = [self.base_ring()(int(c) if isinstance(c, IntegerMod) else c) for c in x]
        if type(x) is NumberFieldElement and x._K._source is self:
            return x._K.structure()[0](x)  # (the absolute_field of this one)
        if type(x) is NumberFieldElement and _original(self, x._K) and not x._is_rational():
            raise TypeError("%s is only converted into the base field, not coerced" % x._K)
        if isinstance(x, (list, tuple)):
            if len(x) != self.relative_degree():
                raise ValueError("Length must be equal to the degree of this number field")
            try:
                x = self._R(x)
            except TypeError as e:
                raise ValueError("coordinates must be in the base field") from e
        if _is_expression(x):
            # (a variable was read as a polynomial in the generator: L(x) was r)
            x = _sa().QQ(x)
        if type(x).__name__ == "MPolynomial" and x.is_constant():
            return self(x.constant_coefficient())
        if type(x).__name__ == "FractionFieldElement" and x._num.variable_name() != self._name:
            # (a foreign variable is never replaced by the generator)
            from _sage_nf import _layer, _residue_operand
            kind, c = _layer(x)
            if kind != "constant" or _residue_operand(x):
                raise TypeError("%s is not a constant fraction" % x)
            return self(c)
        if type(x).__name__ == "_TowerPolynomial" and _tower_over(x, self):
            c = _tower_constant(x)
            if c is None:
                raise TypeError("%s is not a constant polynomial" % x)
            return self(c)
        if type(x).__name__ == "MPolynomial" and _is_algebraic(x.base_ring()(1)):
            raise TypeError("no conversion of a polynomial over %s into this field" % x.base_ring())
        return self._element(self, super().__call__(x).lift())

    def gen(self, i=0):
        if i == 0:
            return super().gen()
        if i == 1:
            return self(self.base_ring().gen())
        raise IndexError("generator index out of range")

    def gens(self):
        return (self.gen(), self.gen(1))

    def _first_ngens(self, k):
        return self.gens()[:k]

    def zero(self):
        return self(0)

    def one(self):
        return self(1)

    def is_exact(self):
        return True

    def is_absolute(self):
        return False

    def is_field(self, proof=True):
        return True

    is_integral_domain = is_field

    def degree(self):
        raise NotImplementedError("For a relative number field you must use relative_degree or absolute_degree as appropriate")

    relative_degree = QuotientRing_.degree
    relative_polynomial = defining_polynomial = QuotientRing_.modulus
    base_field = QuotientRing_.base_ring

    def absolute_degree(self):
        return self.relative_degree() * self.base_field().degree()

    def extension(self, polynomial, name=None, names=None):
        raise NotImplementedError("extensions of a relative field whose polynomial has irrational coefficients")

    def _split_eigenvalues(self, f):
        # Factor over K if the characteristic polynomial descends to K.
        if any(c.lift().degree() > 0 for c in f.list()):
            raise NotImplementedError("eigenvalues over a relative number field outside the base field")
        roots = self._R([c.lift()[0] for c in f.list()]).roots()
        if sum(m for _, m in roots) != f.degree():
            raise NotImplementedError("eigenvalues over a relative number field outside the base field")
        return [(self(a), m) for a, m in roots]


def _own_i(x, o):
    """The built-in I as the square root of -1 in the field of x where it has one, else o itself."""
    from _sage_ffmat_nf import _i_scalar
    return _i_scalar(x._S, o)


def _tower_over(x, S):
    """Whether x is in a polynomial ring over a polynomial ring over S."""
    B = x.parent()
    while hasattr(B, "variable_name") and B is not S:
        B = B.base_ring()
    return B is S


def _tower_constant(x):
    """The coefficient of x, a polynomial over polynomial rings, or None if x has a variable."""
    while hasattr(x, "degree") and hasattr(x, "variable_name"):
        if x.degree() > 0:
            return None
        x = x[0]
    return x


def _relative_op(method, reflected):
    """In mixed arithmetic extend the coefficient field, keeping the variable."""
    def op(self, other):
        from _sage_poly import Polynomial
        if _is_expression(other):
            other = _own_i(self, other)
        from _sage_nf import _is_container, _is_vector
        # (a vector or matrix scales itself; its entries are not coordinates)
        if other is None or isinstance(other, (str, dict)) or _is_container(other) or _is_vector(other) or _is_expression(other):
            return NotImplemented
        if _inexact_number(other):
            raise TypeError("no embedding of this relative field into the inexact field")
        if _is_algebraic(other):
            # (the base field may be embedded; the extension is not)
            raise TypeError("no embedding of this relative field into %s" % other.parent())
        if isinstance(other, Polynomial) or _is_nf_polynomial(other):
            f = self._S[other.variable_name()](other.list())
            return getattr(f, reflected)(self) if hasattr(f, reflected) else NotImplemented
        m = _sys.modules.get("_sage_mpoly")
        if m is not None and isinstance(other, m.MPolynomial):
            if other.base_ring() in (_sa().ZZ, _sa().QQ, self._S.base_field()):
                return getattr(other.change_ring(self._S), reflected)(self)
            return NotImplemented
        if isinstance(other, _RelativeElement) and _below(other._S, self._S):
            # (same element type, so no reflected call: lift self up the tower)
            return method(other._S(self), other)
        if type(other) is NumberFieldElement and _original(self._S, other._K):
            return NotImplemented
        return method(self, _lifted(self._S, other))
    return op


def _below(L, F):
    """Whether F is a base field of L, at any depth."""
    while isinstance(L, NumberField_relative) and L is not F:
        L = L.base_field()
        if L is F:
            return True
    return False


def _placed(K):
    """Whether embedding= chose a root for the relative field K or for one below it."""
    while isinstance(K, NumberField_relative):
        if K._place is not None:
            return True
        K = K.base_field()
    return False


def _between(S, x):
    """x in S by the structure maps, where one of S and x's field is the other renamed; else None."""
    F = x._K if isinstance(x, NumberFieldElement) else x.parent()
    return S.structure()[1](x) if S._source is F else F.structure()[0](x) if F._source is S else None


def _original(S, F):
    """Whether the absolute field under the tower S was made from F by change_names or by change_generator: F
    converts into it, but does not coerce, so that a tower over it takes no elements of F, as in Sage."""
    B = S
    while isinstance(B, NumberField_relative):
        B = B.base_field()
    return B._source is F or B._into_field is not None and B._into_field[0] is F


def _lifted(S, x):
    """x in S when it is an element of a base field of S, at any depth, or coerces there by a chain of changed
    generators; else x itself."""
    F = x._S if isinstance(x, _RelativeElement) else x._K if type(x) is NumberFieldElement else None
    return S(x) if F is not None and (_below(S, F) or F.is_absolute() and _more()._chained(F, S)) else x


def _rational_above(x, F):
    from _sage_nf_convert import _descend
    if not _below(x.parent(), F):
        return False
    try:
        _descend(x, F)._rational_()
        return True
    except (ValueError, TypeError):
        return False


def _exact_floor(division):
    # (as in every field, but no approximate operand)
    from _sage_nf import _inexact_number
    return lambda self, other: NotImplemented if _inexact_number(other) else division(self, other)


class _RelativeElement(_RationalValue, QuotientElement):
    """Use quotient arithmetic, but coerce as a number field element."""

    __slots__ = ()

    __add__ = __radd__ = _relative_op(QuotientElement.__add__, "__radd__")
    __sub__ = _relative_op(QuotientElement.__sub__, "__rsub__")
    __rsub__ = _relative_op(QuotientElement.__rsub__, "__sub__")
    __mul__ = __rmul__ = _relative_op(QuotientElement.__mul__, "__rmul__")
    __truediv__ = _relative_op(QuotientElement.__truediv__, "__rtruediv__")
    __rtruediv__ = _relative_op(QuotientElement.__rtruediv__, "__truediv__")

    __floordiv__ = _relative_op(_exact_floor(QuotientElement.__truediv__), "__rfloordiv__")
    __rfloordiv__ = _relative_op(_exact_floor(QuotientElement.__rtruediv__), "__floordiv__")

    def __divmod__(self, other):
        from _sage_nf import _residue_operand
        if _residue_operand(other):
            return NotImplemented
        if isinstance(other, _RelativeElement) and _below(other._S, self._S):
            other = other._rational_()  # (Sage converts other into self's field)
        return self / self._S(other), self._S(0)

    def __rdivmod__(self, other):
        if isinstance(other, _F) or type(other) is NumberFieldElement and _below(self._S, other._K):
            q = self._rational_()
            if not q:
                raise ZeroDivisionError("division by zero in %s" % (self._S,))
            return other / _sa().QQ(q), 0
        if not isinstance(other, int) or isinstance(other, bool):
            return NotImplemented
        return self._S(other) / self, self._S(0)

    def _coerce(self, other):
        # (v of M['u']['v'] was read as M's generator d, and d*v was d^2)
        if type(other).__name__ == "_TowerPolynomial" and (_tower_over(other, self._S) or _tower_constant(other) is None):
            return None
        return super()._coerce(other)

    def __eq__(self, other):
        if getattr(other, "_is_ffmatrix", False) or type(other).__name__ in ("Polynomial_ff", "Series"):
            return NotImplemented
        if _is_expression(other):
            other = _own_i(self, other)
        # (no common parent, as Sage: L(2) == RR(2) is False)
        if other is None or isinstance(other, (str, list, tuple, dict)) or _is_expression(other) or _inexact_number(other):
            return False
        if type(other).__name__ == "FractionFieldElement" and self._is_rational():
            return not other._num.parent().characteristic() and other == _sa().QQ(self)
        import _sage_ff
        if _sage_ff._inexact(other) is not None or _sage_ff._inexact_polynomial(other):
            return False
        from _sage_poly import Polynomial
        if isinstance(other, Polynomial) or _is_nf_polynomial(other) or type(other).__name__ == "_TowerPolynomial":
            return other.degree() <= 0 and self == other[0]
        m = _sys.modules.get("_sage_mpoly")
        if m is not None and isinstance(other, m.MPolynomial):
            # (a multivariate polynomial equals an element only as a constant, (v + p) - p == v)
            return other.is_constant() and self == other.constant_coefficient()
        if isinstance(other, _RelativeElement) and _below(other._S, self._S):
            return other._S(self) == other
        return super().__eq__(_lifted(self._S, other))

    def __hash__(self):
        # The reduced polynomial hashes a constant as its coefficient.
        return hash(self._p)

    def __reduce__(self):
        return self._S, (self.list(),)

    def vector(self):
        return _sa().vector(self._S.base_field(), self.list())

    def matrix(self):
        # Row i gives the image of the ith basis vector under multiplication.
        from _sage_ffmat import _admit_size
        K = self._S.base_field()
        n = self._S.relative_degree()
        _admit_size(K, n, n)

        def rows():
            y = self
            b = self._S.gen()
            for _ in range(n):
                yield y.list()
                y *= b

        return _sa().matrix(K, rows())

    def _rational_(self):
        if self._p.degree() > 0:
            raise TypeError("not a rational number")
        return self._p[0]._rational_()

    def _integer_(self, Z=None):
        return _sa().ZZ(self._rational_())

    def __pow__(self, n, mod=None):
        e = _F(n)
        if e.denominator == 1:
            return super().__pow__(e.numerator, mod)
        if not isinstance(n, _F):
            raise TypeError("expected an exact rational exponent")
        # Only rationals have a canonical embedding here.
        try:
            q = self._rational_()
        except TypeError:
            raise TypeError("an embedding into RR or CC must be specified") from None
        if q < 0 and e.denominator == 2:
            from _sage_qqbar import _rational_sqrt
            if _rational_sqrt(-q) is not None:
                raise TypeError("Cannot coerce element into this number field")
        r = _sa().QQ(q) ** _sa().QQ(e)
        return self._S(r) if isinstance(r, (int, _F)) else r

    def is_zero(self):
        return not self

    def _coordinates(self):
        # (rational coordinates, through every level of the tower)
        return [q for a in self.list() for q in (a._coordinates() if isinstance(a, _RelativeElement) else a._c)]

    def minpoly(self, var="x"):
        return self._S.base_field()[var](_power_relation(self, False)[0])

    def absolute_minpoly(self, var="x"):
        from _sage_nf import _sa
        return _sa().QQ[var](_power_relation(self, True)[0])

    def charpoly(self, var="x"):
        f = self.minpoly(var)
        return f ** (self._S.relative_degree() // f.degree())

    def absolute_charpoly(self, var="x"):
        f = self.absolute_minpoly(var)
        return f ** (self._S.absolute_degree() // f.degree())

    def relative_norm(self):
        return (-1) ** self._S.relative_degree() * self.charpoly()[0]

    def absolute_norm(self):
        return self.relative_norm().norm()

    def norm(self, K=None):
        from _sage_nf import _sa
        if K is None or K is _sa().QQ:
            return self.absolute_norm()
        if K is self._S:
            return self
        if K is self._S.base_field():
            return self.relative_norm()
        if isinstance(self._S.base_field(), _TowerField):
            # (a field further down the tower, one step at a time)
            return self.relative_norm().norm(K)
        raise ValueError("expected a base field")

    def trace(self, K=None):
        from _sage_nf import _sa
        if K is self._S:
            return self
        t = -self.charpoly()[self._S.relative_degree() - 1]
        if K is self._S.base_field():
            return t
        if K is None or K is _sa().QQ:
            return t.trace()
        if isinstance(self._S.base_field(), _TowerField):
            return t.trace(K)
        raise ValueError("expected a base field")



NumberField_relative._element = _RelativeElement


def _tower(polynomials, names, embedding=None):
    from _sage_nf import NumberField, _sa
    from _sage_poly import ring_names
    if not polynomials:
        return _sa().QQ
    names = ring_names(names, len(polynomials))
    if len(names) != len(polynomials):
        raise IndexError("wrong number of generator names")
    if embedding is not None and not isinstance(embedding, (list, tuple)):
        raise TypeError("expected one embedding per generator")
    if embedding is not None and len(embedding) < len(polynomials):
        raise IndexError("expected one embedding per generator")
    place = None if embedding is None else embedding[0]
    if len(polynomials) == 1:
        return NumberField(polynomials[0], names[0], embedding=place)
    if len(set(names)) != len(names):
        raise ValueError("the generator names must be distinct")
    # The last polynomial defines the base. Each other one must stay
    # irreducible over the fields after it, not just over QQ.
    K = _tower(polynomials[1:], names[1:], None if embedding is None else embedding[1:])
    return K.extension(polynomials[0], names[0], embedding=place)


def _place_of(f, name, embedding):
    """The field of the equation f with the root nearest to embedding.  A tower keeps it: with other roots it is
    another field, as in Sage, and as there it gives the elements of the tower no numerical value::

        sage: x = polygen(QQ, 'x'); F = lambda s: NumberField([x^2 - 3, x^2 - 2], names='v,u', embedding=[s, 1])
        sage: F(-2) == F(2), F(-2).gen() == F(2).gen(), F(2) is F(1.7), F(2).gen_embedding() is None
        (False, False, True, True)
        sage: F(-2).gen() - F(2).gen()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for -: 'Number Field in v with defining polynomial x^2 - 3 over its base field' and 'Number Field in v with defining polynomial x^2 - 3 over its base field'
    """
    if embedding is None:
        return None
    try:
        c = [a._rational_() for a in f.list()]
    except TypeError:
        raise TypeError("an embedded generator needs an equation with rational coefficients") from None
    from _sage_nf import NumberField
    return NumberField(_sa().QQ[f.variable_name()](c), name, embedding=embedding)


def _interned(S, irreducible):
    """The one field equal to S; a new one if its equation is irreducible, a function."""
    from _sage_nf import _FIELDS
    key = "tower", S
    if key not in _FIELDS:
        if not irreducible():
            raise ValueError("defining polynomial (%s) must be irreducible" % S._f)
        _FIELDS[key] = S
    return _FIELDS[key]


def _extension(K, f, name, place=None):
    S = _TowerField(f.parent(), f, name)
    S._place = place
    return _interned(S, f.is_irreducible)


def _renamed(T, names):
    """The tower T under other names; its structure maps go to T and come from T::

        sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 - 2); T.<b> = K.extension(x^2 - 3); L.<c> = T.extension(x^2 - 5)
        sage: S = T.change_names('v,u'); S.structure()[0](S.gen()), S.structure()[1](a + b), S(b), T(S.gen())
        (b, v + u, v, b)
        sage: M = L.change_names('w,v,u'); M.gens(), M.base_field() is S, M.structure()[1](a + b*c)
        ((w, v, u), True, v*w + u)
    """
    B = T.base_field().change_names(names[1:])
    if names[0] in names[1:]:
        raise ValueError("the generator names must be distinct")
    to_B = B.structure()[1]
    f = B["x"]([to_B(c) for c in T._f.list()])
    S = type(T)(f.parent(), f, names[0])
    S._source = T
    return _interned(S, lambda: True)


def _restore_tower(base, coeffs, var, name, place=None):
    return _extension(base, base[var](coeffs), name, place)


class _RelativeMaximalOrder:
    # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra VII §1
    def __init__(self, field):
        self._field = field

    def __repr__(self):
        return "Maximal Relative Order in %s" % self._field

    def __contains__(self, x):
        if isinstance(x, (int, _F)):
            return _F(x).denominator == 1
        if not isinstance(x, _RelativeElement):
            return False
        if x.parent() is not self._field:
            return _rational_above(x, self._field) and x._rational_().denominator == 1
        return all(_F(c).denominator == 1 for c in x.absolute_minpoly().list())


class _TowerField(NumberField_relative):
    """A relative field with a certified absolute power basis."""

    _basis = None
    _is_generic_field = True

    def variable_names(self):
        return (self._name, self.base_field().variable_name())

    def polynomial(self):
        raise NotImplementedError("specify relative or absolute polynomial")

    def discriminant(self):
        raise NotImplementedError("specify relative or absolute discriminant")

    def has_coerce_map_from(self, S):
        """Whether there is a canonical map from S: for number fields, from the fields below this one and what
        coerces into them; not from a tower with another embedding."""
        if isinstance(S, _TowerField):
            return S is self or _below(self, S)
        if isinstance(S, NumberField_absolute):
            return self.base_field().has_coerce_map_from(S)
        return super().has_coerce_map_from(S)

    def __call__(self, x=0):
        if isinstance(x, str):
            from _sage_nf import _read_element
            return _read_element(self, x)
        if isinstance(x, dict):
            raise TypeError("expected a scalar or coordinates")
        if _is_expression(x):
            B = self.base_field()
            while isinstance(B, NumberField_relative):
                B = B.base_field()
            return self(B(x))
        return super().__call__(x)

    def maximal_order(self):
        return _RelativeMaximalOrder(self)

    def hom(self, im_gens, codomain=None, check=True, base_map=None):
        if im_gens is self or isinstance(im_gens, _TowerField) and _below(im_gens, self):
            return _FieldMap(self, im_gens, im_gens, "Coercion")
        if not isinstance(im_gens, (tuple, list)):
            if codomain is None:
                raise ValueError("supply a generator image in a list")
            im_gens = [im_gens]
        if len(im_gens) != 1:
            raise ValueError("expected one image for the top generator")
        y = im_gens[0]
        if codomain is None:
            codomain = _sa().parent(y)
        from _sage_nf import _nf_embedded
        from itertools import chain
        B = self.base_field()

        def others():
            # (the other maps of the base field, looked for when the canonical one does not fit)
            try:
                yield from B.embeddings(codomain)
            except (AttributeError, TypeError, NotImplementedError):
                raise ValueError("no base map to the codomain") from None
        if base_map is not None:
            if base_map.domain() is not B or not (base_map.codomain() is codomain or _below(codomain, base_map.codomain())):
                raise ValueError("the base map must map the base field into the codomain")
            bases = [lambda c: codomain(base_map(c))]
        elif codomain is self or _below(codomain, B) or codomain is B:
            bases = chain([codomain], others())
        elif isinstance(codomain, NumberField_absolute) and codomain._source is self:
            bases = [lambda c: codomain.structure()[1](self(c))]
        elif _nf_embedded(B) and codomain in (_sa().AA, _sa().QQbar):
            bases = [codomain]
        else:
            bases = others()
        y = codomain(y)
        for base in bases:
            def evaluate(coeffs):
                return _evaluate_user([base(c) for c in coeffs], y, codomain)
            if not check or not evaluate(self._f.list()):
                return _RelativeMap(self, codomain, lambda x: evaluate(x.list()))
        raise ValueError("the proposed image does not satisfy the equation over any available base map")

    def embeddings(self, K):
        if isinstance(K, (NumberField_absolute, _TowerField)):
            def key(phi):
                image = phi(self._primitive())
                if K is self or _below(K, self):
                    c = image.polynomial().list()
                    return (image != K(self._primitive()), len(c), tuple(-v for v in reversed(c)))
                return image._coordinates() if isinstance(K, _TowerField) else image.list()
            return _MapList(sorted(_NumberFieldHomset(self, K), key=key))
        A = self.absolute_field("z")
        to_A = A.structure()[1]
        return _MapList(_RelativeMap(self, K, lambda x, h=h: h(to_A(x))) for h in A.embeddings(K))

    # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §§1–2
    def gen_embedding(self):
        return None

    coerce_embedding = specified_complex_embedding = gen_embedding
    real_embeddings = NumberField_absolute.real_embeddings
    real_places = NumberField_absolute.real_places
    construction = NumberField_absolute.construction
    composite_fields = NumberField_absolute.composite_fields

    def places(self, all_complex=False, prec=None):
        A = self.absolute_field("z")
        to_A = A.structure()[1]
        return [_RelativeMap(self, h.codomain(), lambda x, h=h: h(to_A(x)))
                for h in A.places(all_complex, prec)]

    def change_names(self, names):
        from _sage_poly import ring_names
        names = ring_names(names)
        if len(names) != len(self.gens()):
            raise IndexError("supply one name per generator")
        return _renamed(self, names)

    def change_generator(self, alpha, name=None, names=None):
        raise NotImplementedError("change generators in the absolute field of a tower")

    def subfields(self, degree=0, name=None):
        from _sage_nfgalois import _Hom, _Maps
        A = self.absolute_field(self._name)
        to_self, to_A = A.structure()
        return _Maps((L, _Hom(L, to_self(i(L.gen()))),
                      None if j is None else _RelativeMap(self, L, lambda x, j=j: j(to_A(x))))
                     for L, i, j in A.subfields(degree, name))

    def automorphisms(self):
        lower = self.gens()[1:]
        return _MapList(h for h in self.embeddings(self) if all(h(g) == g for g in lower))

    def extension(self, polynomial, name=None, names=None, embedding=None):
        # rewritten from public sources: Lang V §§1–4, Cohen, Advanced Topics ch. 2
        from _sage_nf import _generator_name, _int_coeffs
        name = names if names is not None else name
        name = _generator_name(name[0] if isinstance(name, (tuple, list)) else name)
        if name in self.variable_names():
            raise ValueError("the generator names must be distinct")
        if isinstance(polynomial, (list, tuple)):
            coeffs, var = polynomial, "x"
        elif hasattr(polynomial, "variable_name") and hasattr(polynomial, "list"):
            coeffs, var = polynomial.list(), polynomial.variable_name()
        else:
            coeffs, var = _int_coeffs(polynomial)
        f = self[var]([self(c) for c in coeffs])

        def irreducible():
            A = self.absolute_field("z")
            to_A = A.structure()[1]
            return f.degree() >= 1 and A[var]([to_A(c) for c in f.list()]).is_irreducible()
        from _sage_nf_convert import _Extension
        S = _Extension(f.parent(), f, name)
        S._place = _place_of(f, name, embedding)
        return _interned(S, irreducible)

    def relative_discriminant(self):
        from _sage_nf import NumberField_absolute, _gcd_int
        from math import isqrt
        K = self.base_field()
        if K.degree() == 1:
            return K.ideal(abs(self.absolute_discriminant()))
        # For coprime discriminants the products of integral bases
        # form an integral basis of the compositum.
        E = NumberField_absolute([c._rational_() for c in self._f.list()], self._name, irreducible=True)
        D = abs(E.discriminant())
        if _gcd_int(D, abs(K.discriminant())) == 1:
            return K.ideal(D)
        if K.degree() == 2:
            # Conjugation of K extends by fixing b (its equation is
            # rational). Thus the relative discriminant is invariant.
            # At split primes the two exponents agree. At ramified
            # primes a square norm forces even exponent. Consequently
            # for square norm N the ideal is exactly (sqrt(N)).
            N, rem = divmod(abs(self.absolute_discriminant()),
                            abs(K.discriminant()) ** self.relative_degree())
            if not rem and isqrt(N) ** 2 == N:
                return K.ideal(isqrt(N))
        return _relative_discriminant(self)

    def _primitive(self):
        if hasattr(self, "_generator"):
            return self._generator
        B = self.base_field()
        top = self.gen() * self._top_scale()
        if isinstance(B, _TowerField):
            lower = B._primitive()
        else:
            # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra VII §1
            # For integral f with leading coefficient c, c^(n-1) f(X/c) is monic integral.
            scale = B._d
            if (self._f.leading_coefficient() == 1 and all(q.denominator == 1 for q in B._uf)
                    and all(c._is_rational() and c._c[0].denominator == 1 for c in self._f.list())):
                scale = B._uf[-1]
            lower = scale * B.gen()
        step = self(lower) if B.absolute_degree() > 1 else self.zero()
        # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §§1–4
        g = top if isinstance(B, NumberField_absolute) and any(not c._is_rational() for c in self._f.list()) else top - step
        while True:
            f, rows = _power_relation(g, True)
            if len(rows) == self.absolute_degree():
                self._generator, self._basis = g, (f, rows)
                return g
            g -= step

    absolute_generator = _primitive

    def _top_scale(self):
        from math import lcm
        coeffs = self._f.list()
        d = 1
        for c in coeffs[:-1]:
            a = c / coeffs[-1]
            coords = a.absolute_minpoly().list() if isinstance(a, _TowerElement) else a._c
            for q in coords:
                d = lcm(d, _F(q).denominator)
        return d

    def _absolute_basis(self):
        if self._basis is None:
            f, rows = _power_relation(self._primitive(), True)
            if len(rows) != self.absolute_degree():
                raise NotImplementedError("the generator difference is not primitive")
            self._basis = (f, rows)
        return self._basis

    def absolute_polynomial(self):
        """The minimal polynomial of the generator of absolute_field.  Where the top equation is not monic,
        that is another generator than Sage's, so another polynomial of the same field::

            sage: x = polygen(QQ, 'x'); L.<a,b> = NumberField([2*x^2 + 1, x^2 - 5])
            sage: L.absolute_polynomial()  # sagebrush only (Sage: x^4 + 6*x^2 + 4)
            x^4 - 6*x^2 + 49
            sage: NumberField(L.absolute_polynomial(), 'c').is_isomorphic(NumberField(x^4 + 6*x^2 + 4, 'e'))
            True
        """
        from _sage_nf import _sa
        return _sa().QQ["x"](self._absolute_basis()[0])

    def absolute_field(self, names):
        return _absolute_copy(self, names)

    def absolute_discriminant(self):
        return self.absolute_field("z").discriminant()

    def structure(self):
        T = self._source
        if T is None:
            return _identities(self)
        down, up = self.base_field().structure()
        label = "Isomorphism given by variable name change"
        return (_FieldMap(self, T, lambda x: T([down(c) for c in x.list()]), label),
                _FieldMap(T, self, lambda x: self([up(c) for c in x.list()]), label))

    def is_isomorphic(self, other):
        from _sage_nf import NumberField_absolute
        if self is other:
            return True
        if not isinstance(other, (NumberField_absolute, _TowerField)):
            raise ValueError("expected a number field")
        if self.absolute_degree() != other.absolute_degree():
            return False
        if isinstance(other, _TowerField):
            other = other.absolute_field("z")
        return self.absolute_field("z").is_isomorphic(other)


def _different(K):
    """The different of an absolute field: the inverse of the trace dual of
    its maximal order (Neukirch, Algebraic Number Theory, III.2)."""
    from _sage_nf_ideal import NumberFieldIdeal
    from _sage_nf import _sa
    B = K._integers_basis()
    T = _sa().matrix(_sa().QQ, [[(b * c).trace() for c in B] for b in B]).inverse()
    dual = [sum((T[i][j] * B[j] for j in range(len(B))), K(0)) for i in range(len(B))]
    return ~NumberFieldIdeal._from_basis(K, dual)


def _relative_discriminant(T):
    """d(L/K) = N_{L/K}(D_{L/K}), D_{L/K} = D_L / D_K O_L (the tower formula for
    differents), the norm taken on each prime P of L as p^f(P/p) for the prime
    p of K below it. Certified by |d_L| = |d_K|^[L:K] N(d(L/K))."""
    from _sage_nf import _monic_model
    K = T.base_field()
    if not T._f.is_monic() or any(c._rational_().denominator != 1 for c in T._f.list()):
        # (the same field, by the integral monic model of the top equation)
        h, _ = _monic_model([c._rational_() for c in T._f.list()])
        return _extension(K, K[T._f.variable_name()](h), T._name).relative_discriminant()
    A = T.absolute_field("z")
    to_A = A.structure()[1]
    phi = lambda c: to_A(T(c))
    D = _different(A) / A.ideal([phi(g) for g in _different(K).gens()])
    d = K.ideal(1)
    for P, e in D.factor():
        below = [p for p in K.primes_above(P._p) if all(phi(g) in P for g in p.gens())]
        if len(below) != 1 or P._f % below[0]._f:
            raise ArithmeticError("no unique prime below a prime of the relative different")
        d *= below[0] ** (e * (P._f // below[0]._f))
    if abs(A.discriminant()) != abs(K.discriminant()) ** T.relative_degree() * d.norm():
        raise ArithmeticError("the relative discriminant fails the discriminant tower formula")
    return d


def _reduce_coordinates(v, combination, rows):
    # Each row records both a normalized vector in the tower basis
    # and the polynomial in the chosen element giving that vector.
    for pivot, row, coeffs in rows:
        scale = v[pivot]
        if scale:
            v = [a - scale * b for a, b in zip(v, row)]
            for i, b in enumerate(coeffs):
                combination[i] -= scale * b
    return v


def _power_relation(u, absolute):
    """First relation among powers over QQ or the base number field."""
    from _sage_matrix import _allocation_allowance, _check_allocation
    T = u.parent()
    n = T.absolute_degree() if absolute else T.relative_degree()
    F = _F if absolute else T.base_field()
    rows = []
    power = T.one()
    for k in range(n + 1):
        # Two work arrays, including the rational coordinates
        # of every base-field coefficient. Charge only rows actually used.
        _check_allocation("Number field power basis", 256 * (k + 1) * T.absolute_degree(),
                          _allocation_allowance(), "one basis")
        c = [F(0)] * k + [F(1)]
        if isinstance(T, NumberField_absolute):
            v = list(power._c)
        else:
            v = power._coordinates() if absolute else power.list()
        v = _reduce_coordinates(v, c, rows)
        pivot = next((i for i, x in enumerate(v) if x), None)
        if pivot is None:
            return c, rows
        d = v[pivot]
        rows.append((pivot, [x / d for x in v], [x / d for x in c]))
        power *= u
    raise ArithmeticError("dependent powers expected")


class _TowerElement(_RelativeElement):
    __slots__ = ()

    def __hash__(self):
        # Sage hashes rational constants as rationals, but the image
        # of a nonrational base element in the tower as a relative element.
        if self._p.degree() <= 0:
            try:
                return hash(hash_key(self._p[0]._rational_()))
            except TypeError:
                pass
        return hash((self._S, tuple(self.list())))

    def __abs__(self):
        """The absolute value at the field's first embedding into CC."""
        return self.abs()

    def abs(self, prec=None, i=None):
        A = self._S.absolute_field("z")
        return A.structure()[1](self).abs(prec, i)

    def _coerce(self, other):
        from _sage_nf import _is_nf_polynomial
        from _sage_poly import Polynomial
        if isinstance(other, (list, tuple, Polynomial)) or _is_nf_polynomial(other):
            return None
        if isinstance(other, _RelativeElement) and _below(self._S, other._S):
            return self._S(other)
        return super()._coerce(other)

    def lift(self, var="x"):
        return self._S.base_field()[var](self.list())

    def polynomial(self, var="x"):
        from _sage_nf import _sa
        # Express this element on powers of the absolute generator.
        rows = self._S._absolute_basis()[1]
        c = [_F(0)] * len(rows)
        if any(_reduce_coordinates(self._coordinates(), c, rows)):
            raise ArithmeticError("incomplete power basis")
        return _sa().QQ[var]([-x for x in c])


_TowerField._element = _TowerElement


class _TowerOverTower(_TowerField):
    """A rational top equation over a tower: three or more fields."""

    def __call__(self, x=0):
        from _sage_nf import NumberFieldElement
        if type(x) is NumberFieldElement and x._K._source is self:
            return x._K.structure()[0](x)  # (the absolute_field of this one)
        if isinstance(x, (_RelativeElement, NumberFieldElement)) and x.parent() is not self:
            y = _between(self, x)
            if y is not None:
                return y
            # (an element lower in the tower: through the base field)
            x = self._R([self.base_field()(x)])
        if type(x).__name__ == "Polynomial_ff" and x.parent() is self._R:
            return self._element(self, super(NumberField_relative, self).__call__(x).lift())
        return super().__call__(x)

    def variable_names(self):
        return (self._name,) + tuple(self.base_field().variable_names())

    def gens(self):
        return (self.gen(),) + tuple(self(g) for g in self.base_field().gens())

    def gen(self, i=0):
        if i == 0:
            return super().gen()
        if not 0 < i < len(self.gens()):
            raise IndexError("generator index out of range")
        return self.gens()[i]

    def _first_ngens(self, k):
        return self.gens()[:k]

    def absolute_degree(self):
        return self.relative_degree() * self.base_field().absolute_degree()

    def relative_discriminant(self):
        raise NotImplementedError("relative discriminants over a relative base field")

    def __reduce__(self):
        from _sage_nf import _sa
        return _TowerField.extension, (self.base_field(), _sa().QQ[self._f.variable_name()]([c._rational_() for c in self._f.list()]), self._name)


def _evaluate_user(coeffs, image, target):
    # Coordinates here are on the user's basis, even on a nonmonic model.
    y = target(0)
    for c in reversed(coeffs):
        y = y * image + c
    return y


def _absolute_copy(K, names):
    from _sage_nf import NumberField_absolute, _FIELDS
    from _sage_poly import ring_names
    names = ring_names(names)
    if len(names) != 1:
        raise ValueError("expected one absolute generator")
    key = ("absolute", K, names[0])
    if key not in _FIELDS:
        # A structure map belongs to this presentation only. Do not mutate
        # the cached NumberField with the same polynomial and name.
        A = NumberField_absolute(K.absolute_polynomial(), names[0], irreducible=True)
        A._source = K
        _FIELDS[key] = A
    return _FIELDS[key]


class _FieldMap(_NumberFieldMap):
    def __init__(self, K, L, fn, label="Isomorphism"):
        self._K, self._L, self._fn, self._label = K, L, fn, label

    def domain(self):
        return self._K

    def codomain(self):
        return self._L

    def __call__(self, x):
        return self._fn(self._argument(x))

    def __repr__(self):
        if self._K is self._L:
            return "%s endomorphism of %s" % (self._label, self._K)
        return "%s map:\n  From: %s\n  To:   %s" % (self._label, self._K, self._L)

    def is_injective(self):
        return True

    def is_surjective(self):
        if not self._K.is_absolute() or not self._L.is_absolute():
            raise NotImplementedError("surjectivity queries for relative maps")
        return self._K.degree() == self._L.degree()


def _identities(K):
    f = _FieldMap(K, K, lambda x: x, "Identity")
    return (f, f)


class _Embedding(_FieldMap):
    def __init__(self, K, L, image):
        super().__init__(K, L, lambda x: _evaluate_user(x.list(), image, L))
        self._image = image

    def is_identity(self):
        return self._K is self._L and self._image == self._K.gen()

    def __repr__(self):
        if self._K is self._L:
            head = "Ring endomorphism of %s" % self._K
        else:
            head = "Ring morphism:\n  From: %s\n  To:   %s" % (self._K, self._L)
        return "%s\n  Defn: %s |--> %s" % (head, self._K.gen(), self._image)

    def parent(self):
        return _NumberFieldHomset(self._K, self._L)

    def im_gens(self):
        return [self._image]


def _images(K, L):
    from _sage_nf import _gcd_int
    if isinstance(L, _TowerField):
        A = L.absolute_field("z")
        to_L = A.structure()[0]
        return [to_L(r) for r in _images(K, A)]
    if L.degree() % K.degree():
        return []
    m = getattr(K, "_cyclotomic_order", None)
    if m and m == getattr(L, "_cyclotomic_order", None):
        return [L.gen() ** i for i in range(1, m + 1) if _gcd_int(i, m) == 1]
    return L["x"](K.polynomial()).roots(multiplicities=False)


class _RelativeMap(_FieldMap):
    # rewritten from public sources: Sage 10.10 printed answers
    _images = None

    def im_gens(self):
        if self._images is None:
            self._images = super().im_gens()
        return list(self._images)

    def parent(self):
        return _NumberFieldHomset(self._K, self._L)

    def __repr__(self):
        if self._K is self._L:
            head = "Relative number field endomorphism of %s" % self._K
        else:
            head = "Relative number field morphism:\n  From: %s\n  To:   %s" % (self._K, self._L)
        lines = ["%s |--> %s" % pair for pair in zip(self._K.gens(), self.im_gens())]
        return head + "\n  Defn: " + "\n        ".join(lines)


class _MapList(list):
    def __repr__(self):
        return "[\n" + ",\n".join(map(repr, self)) + "\n]" if self else "[]"


class _NumberFieldHomset:
    """The maps of one number field into another, from a relative field too::

        sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 - 2); E.<e> = K.extension(K['y'].gen()^2 - a)
        sage: H = E.hom([e]).parent(); H.order(), H([-e])(e + a), [h(e) for h in H]
        (2, -e + a, [e, -e])
        sage: T.<b> = K.extension(x^2 - 3); L.<c> = T.extension(x^2 - 5); H = Hom(L, L)
        sage: H.order(), H[0] == L.hom([c]), H([-c], base_map=T.hom([-b]))(a + b + c)
        (8, True, -c - b + a)
    """

    def __init__(self, K, L):
        from _sage_nf import NumberField_absolute
        if not isinstance(L, (NumberField_absolute, _TowerField)):
            raise NotImplementedError("only number field targets are supported")
        self._K, self._L = K, L

    def __repr__(self):
        if self._K is self._L:
            return "Automorphism group of %s" % self._K
        return "Set of field embeddings from %s to %s" % (self._K, self._L)

    def domain(self):
        return self._K

    def codomain(self):
        return self._L

    def __eq__(self, other):
        return isinstance(other, _NumberFieldHomset) and self._K is other._K and self._L is other._L

    def __call__(self, image, check=True, base_map=None):
        if isinstance(image, _NumberFieldMap):
            if image.domain() is self._K and image.codomain() is self._L:
                return image
            raise TypeError("the map belongs to another set of maps")
        if isinstance(image, (list, tuple)):
            if len(image) != 1:
                raise ValueError("expected one generator image")
            image = image[0]
        if isinstance(self._K, _TowerField):
            return self._K.hom([image], self._L, check, base_map)
        if base_map is not None:
            raise TypeError("only a relative field has a base map")
        y = self._L(image)
        if check and _evaluate_user(self._K._uf, y, self._L):
            raise ValueError("the image does not satisfy the defining polynomial")
        return _Embedding(self._K, self._L, y)

    def _maps(self, embeddings=False):
        K, L = self._K, self._L
        if isinstance(K, _TowerField):
            # (kept with the field: the roots of its absolute polynomial in L take seconds in degree 8)
            known = K.__dict__.setdefault("_maps_into", {})
            if L in known:
                return _MapList(known[L])
            A = K.absolute_field("z")
            to_A = A.structure()[1]
            maps = known[L] = _MapList(_RelativeMap(K, L, lambda x, h=h: h(to_A(x))) for h in _NumberFieldHomset(A, L))
            return _MapList(maps)
        roots = _images(K, L)
        if embeddings and not getattr(K, "_cyclotomic_order", None):
            if K is L:
                # Automorphisms start with the identity. The remaining
                # images are ordered on their coordinate polynomials.
                roots.sort(key=lambda r: (r != K.gen(), r.lift().degree(), list(reversed(r.list()))))
            elif isinstance(L, _TowerField):
                if K is L.base_field():
                    roots.sort(key=lambda r: r != L.gen(1))
            elif L.degree() == 2:
                roots.reverse()
        return _MapList(self(y) for y in roots)

    def list(self):
        return self._maps()

    def __iter__(self):
        return iter(self.list())

    def __getitem__(self, i):
        found = self.list()[i]
        return _MapList(found) if isinstance(i, slice) else found

    def order(self):
        from _sage_nf import _sa
        return _sa().Integer(len(self.list()))

    cardinality = order


def _structure(self):
    if self._source is None:
        return _identities(self)
    K = self._source
    if K.is_absolute():
        label = "Isomorphism given by variable name change"
        return (_FieldMap(self, K, lambda x: K(x.list()), label),
                _FieldMap(K, self, lambda x: self(x.list()), label))
    # A polynomial can have fewer coefficients than a full coordinate vector.
    return (_FieldMap(self, K, lambda x: _evaluate_user(x.list(), K._primitive(), K)),
            _FieldMap(K, self, lambda x: self(x.polynomial())))


def _hom(self, im_gens, codomain, check):
    from _sage_nf import NumberField_absolute
    if codomain is None:
        if im_gens is self:
            return _identities(self)[0]
        if isinstance(im_gens, _TowerField) and im_gens.base_field() is self:
            return _FieldMap(self, im_gens, im_gens, "Coercion")
        if isinstance(im_gens, (NumberField_absolute, _TowerField)):
            raise TypeError("no canonical map between these fields")
        if not isinstance(im_gens, (list, tuple)):
            raise ValueError("specify the image in a list or supply the codomain")
        if not im_gens:
            raise TypeError("cannot infer the codomain")
        codomain = im_gens[0].parent()
    return _NumberFieldHomset(self, codomain)(im_gens, check=check)


def _is_isomorphic(self, other):
    from _sage_nf import NumberField_absolute
    if isinstance(other, _TowerField):
        return other.is_isomorphic(self)
    if not isinstance(other, NumberField_absolute):
        raise ValueError("expected a number field")
    if self.degree() != other.degree():
        return False
    return self._uf == other._uf or bool(_images(self, other))


# rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §§1–2
def _composite_factors(K, L, embedded):
    """Separate all pairs of conjugates by a single power basis."""
    import _sage_qqbar as q

    # Work in K[X]/g_L, a product of fields in general. Only quotient
    # arithmetic and elimination over QQ are needed. For distinct pairs
    # (a,b), the values b-k*a collide for at most one k per pair of pairs.
    R = K["x"]
    T = _TowerField(R, R(L._uf).monic(), "b")
    b, a = T.gens()
    k = 1
    while True:
        f, rows = _power_relation(b - k*a, True)
        if len(rows) == T.absolute_degree():
            break
        k += 1
    T._basis = (f, rows)
    image = a.polynomial()
    fs = q._factor(q._primitive(f))
    if embedded:
        u, v = q.QQbar(K.gen_embedding()), q.QQbar(L.gen_embedding())

        # Exactly one root equals v-k*u. Its disk survives every refinement.
        choices = [(g, z) for g, _ in fs for z in q._roots_of(g)]
        d = 40
        while len(choices) > 1:
            x, y, r = u._ball(d)
            z, w, s = v._ball(d)
            ball = (z - k*x, w - k*y, s + k*r)
            choices = [(g, t) for g, t in choices if q._meets(ball, t._ball(d))]
            d *= 2
        if not choices:
            raise ArithmeticError("no root matches the two specified embeddings")
        g, root = choices[0]
        if K._real_embedding() and L._real_embedding():
            root = q.AA(root)
        yield g, image, k, root
    else:
        for g, _ in sorted(fs, key=lambda p: (len(p[0]), p[0][::-1])):
            yield g, image, k, None


def _composite_map(source, absolute, M, image):
    phi = absolute.hom([image], M)
    if source is absolute:
        return phi
    to_absolute = absolute.structure()[1]
    return _RelativeMap(source, M, lambda x: phi(to_absolute(x)))


def _composite_fields(self, other, names, both_maps, preserve_embedding):
    from _sage_nf import _generator_name, _nf_embedded, _unique
    from _sage_nf_embed import _in_power_basis, _set_embedding
    if not isinstance(other, (NumberField_absolute, _TowerField)):
        raise TypeError("the second argument must be a number field")
    A = self if self.is_absolute() else self.absolute_field(self._name)
    B = other if other.is_absolute() else other.absolute_field(other._name)
    embedded = preserve_embedding and _nf_embedded(A) and _nf_embedded(B)
    if embedded and A is B:
        if not both_maps:
            return [A]
        identity = _Embedding(A, A, A.gen())
        return [(A, identity, identity, _sa().oo)]
    if names is None:
        names = A._name if A._name == B._name else A._name + B._name
    name = _generator_name(names)
    if name == B._name or (self is A and name == A._name):
        name += "0"

    seen, out = [], []
    for g, image, k, root in _composite_factors(A, B, embedded):
        M = NumberField_absolute(_sa().QQ[A._var](g), name, irreducible=True)
        if root is not None:
            _set_embedding(M, root)
            if all(F._embedding_key and F._embedding_key[0] in ("AlgebraicReal", "AlgebraicNumber")
                   for F in (A, B)):
                M._embedding_key = (type(root).__name__, M._embedding_key[1])
        M = _unique(M)
        if any(M.is_isomorphic(F) for F in seen):
            continue
        seen.append(M)
        a = M(image)
        b = M.gen() + k*a
        if M.degree() == A.degree():
            M, a, b, n = A, A.gen(), A(_in_power_basis(b, a)), _sa().oo
        elif M.degree() == B.degree():
            M, a, b, n = B, B(_in_power_basis(a, b)), B.gen(), _sa().Integer(0)
        else:
            n = _sa().Integer(-k)
        if embedded and (_sa().QQbar(a) != A.gen_embedding() or _sa().QQbar(b) != B.gen_embedding()):
            raise ArithmeticError("the composite maps do not preserve the selected roots")
        if M is A and self is not A:
            to_self = A.structure()[0]
            M, a, b = self, to_self(a), to_self(b)
        elif other is not B and M is A:
            n = None
        elif other is not B and M is B:
            to_other = B.structure()[0]
            M, a, b, n = other, to_other(a), to_other(b), None
        if not both_maps:
            out.append(M)
            continue
        f = _composite_map(self, A, M, a)
        h = _composite_map(other, B, M, b)
        out.append((M, f, h, n) if self is A else [M, f, h, None])
    return out


# Keep the original pickle paths. The doctest collector uses _defined_in.
for _cls in (_TowerField, _TowerElement, _FieldMap, _Embedding, _MapList,
             _NumberFieldHomset):
    _cls.__module__ = "_sage_nf"
    _cls._defined_in = __name__
del _cls


# (QuotientElement has methods of its own by some of these names: a relative element has the number field's from the start)
_more()
