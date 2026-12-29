"""Orders, ideal lattices and residue fields of absolute number fields."""

import functools as _ft
import math as _m
from fractions import Fraction as _F

from _parents import FactorizationOrder as _FactorizationOrder
from _sage_nf import NumberFieldElement, _sa


class _OrderElement(NumberFieldElement):
    """A field element with a specified integral parent."""
    __slots__ = ("_ring",)

    def __init__(self, K, c, order):
        super().__init__(K, c)
        self._ring = order

    def parent(self):
        return self._ring

    def __invert__(self):
        return ~self._K(self)

    inverse = __invert__

    def __reduce__(self):
        return self.parent(), (self._K._from_model(self._c),)

    def _binary(self, op, other):
        r = self._residue(other)
        if r is not None:
            return getattr(r, op.__name__)(other)
        x = op(self._K(self), other)
        if x is NotImplemented:
            return x
        if isinstance(other, int) or isinstance(other, _OrderElement) and other.parent() == self._ring:
            return self._ring(x)
        return x

    def __add__(self, other):
        return self._binary(NumberFieldElement.__add__, other)

    def __sub__(self, other):
        return self._binary(NumberFieldElement.__sub__, other)

    def __mul__(self, other):
        return self._binary(NumberFieldElement.__mul__, other)

    def __neg__(self):
        return self.parent()(-self._K(self))

    def __pow__(self, e):
        result = self._K(self) ** e
        whole = isinstance(e, int) or isinstance(e, _F) and type(e) is not _F and e.denominator == 1
        return self._ring(result) if whole and e >= 0 else result

    # ---- with a class of a residue field of the maximal order: in the residue field, as Sage
    def _residue(self, other):
        """The class of self in the residue field that has other, where the order maps to it; else None."""
        F = getattr(other, "_parent", None)
        return F(self) if isinstance(F, _ResidueField) and F.has_coerce_map_from(self._ring) else None

    def __eq__(self, other):
        r = self._residue(other)
        return NumberFieldElement.__eq__(self, other) if r is None else r == other

    __hash__ = NumberFieldElement.__hash__

    def __radd__(self, other):
        r = self._residue(other)
        return NumberFieldElement.__radd__(self, other) if r is None else other + r

    def __rsub__(self, other):
        r = self._residue(other)
        return NumberFieldElement.__rsub__(self, other) if r is None else other - r

    def __rmul__(self, other):
        r = self._residue(other)
        return NumberFieldElement.__rmul__(self, other) if r is None else other * r

    def __truediv__(self, other):
        r = self._residue(other)
        return NumberFieldElement.__truediv__(self, other) if r is None else r / other

    def __rtruediv__(self, other):
        r = self._residue(other)
        return NumberFieldElement.__rtruediv__(self, other) if r is None else other / r

    # ---- divisibility in the order (in the field every element but 0 is a unit)
    def is_unit(self):
        """Whether the inverse is in the order too: whether the norm is 1 or -1.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); O = K.maximal_order()
            sage: O(2).is_unit(), O(1 + a).is_unit(), K.order(5*a)(1 + 5*a).is_unit(), K(O(2)).is_unit()
            (False, True, False, True)
        """
        return abs(self.norm()) == 1

    def _beside(self, other):
        """other in the order, for an integer or an element of the order; None for an element of the field."""
        if isinstance(other, _OrderElement):
            if other._ring != self._ring:
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (self._ring, other._ring))
            return other
        return self._ring(other) if isinstance(other, int) else None

    def _integers(self, b, name):
        """Whether self and b are integers; refuses other elements of an order that is not maximal."""
        if self.is_integer() and b.is_integer():
            return True
        if not self._ring.is_maximal():
            raise NotImplementedError("the %s of %s and %s in %s" % (name, self, b, self._ring))
        return False

    def gcd(self, other):
        """A generator of the ideal of the two elements.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); O = K.maximal_order(); O(4).gcd(O(6)), gcd(O(4), 6), abs(O(a).gcd(2))
            (2, 2, a)
            sage: K.<a> = QuadraticField(-5); O = K.maximal_order(); O(2).gcd(O(1 + a))
            Traceback (most recent call last):
            ...
            ArithmeticError: ideal (2, a + 1) is not principal, gcd is not defined
        """
        b = self._beside(other)
        if b is None:
            return self._K(self).gcd(other)
        O = self._ring
        if self._integers(b, "gcd"):
            return O(_sa().gcd(int(self), int(b)))
        if not self or not b:
            return self or b
        I = self._K.ideal(self._K(self), self._K(b))
        # (the ideal of a rational integer m: the least one in the ideal, when the norm is m^n)
        m = _denominator([_coordinates(self._K(1), I.basis())])
        if m ** self._K.degree() == I.norm():
            return O(m)
        g = I._generator()
        if g is None:
            if not I.is_principal():
                raise ArithmeticError("ideal (%s, %s) is not principal, gcd is not defined" % (self, b))
            raise NotImplementedError("a generator of the ideal (%s, %s) is not found" % (self, b))
        return O(g)

    def lcm(self, other):
        """The least common multiple: the product over the gcd.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); O = K.maximal_order(); O(4).lcm(6), abs(O(a).lcm(3))  # sagebrush only
            (12, 3*a)
        """
        b = self._beside(other)
        if b is None:
            return self._K(self).lcm(other)
        if self._integers(b, "lcm"):
            return self._ring(_sa().lcm(int(self), int(b)))
        return self._ring(self * b / self.gcd(b)) if self and b else self._ring(0)

    def xgcd(self, other):
        """(g, s, t) with g = s*self + t*other for two integers."""
        b = self._beside(other)
        if b is None:
            return self._K(self).xgcd(other)
        if not (self.is_integer() and b.is_integer()):
            raise NotImplementedError("the extended gcd of %s and %s in %s" % (self, b, self._ring))
        return tuple(self._ring(c) for c in _sa().xgcd(int(self), int(b)))

    def divides(self, other):
        """Whether other is a multiple of self in the order.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); O = K.maximal_order(); O(a).divides(O(2)), O(0).divides(0)
            (True, True)
            sage: O(2).divides(O(a))  # sagebrush only (Sage: True)
            False
        """
        b = self._beside(other)
        if b is None:
            if isinstance(other, _F):
                return self.divides(self._ring(other))
            return self._K(self).divides(other)
        return self._K(b) / self._K(self) in self._ring if self else not b


# (the modules that don't load the number fields know their elements by this name)
_OrderElement.__name__ = "NumberFieldElement"


class Order:
    """An order of a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: NumberField(x^2 - 5, 'a').ring_of_integers()
        Maximal Order generated by 1/2*a + 1/2 in Number Field in a with defining polynomial x^2 - 5
    """
    def __getitem__(self, names):
        """A ring over this one: O['w'] and O[['w']].

        EXAMPLES::

            sage: A = QuadraticField(2).ring_of_integers(); T.<w> = A[[]]; 1/(1 - w) + O(w^3)
            1 + w + w^2 + O(w^3)
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, K, basis=None):
        from _sage_nf import _exact_int
        self._K = K
        self._basis = basis
        index = 1
        if basis is not None:
            index = _F(K._nfdata()["index"])
            for i, b in enumerate(basis):
                index *= b._c[i]
        self._index = _exact_int(index, "order index")

    def __setstate__(self, state):
        # Before generated orders, only the ambient field was stored.
        self._basis, self._index = None, 1
        self.__dict__.update(state)

    def is_maximal(self):
        """Whether this order is the full ring of integers.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.order(2*a).is_maximal(), K.maximal_order().is_maximal()
            (False, True)
        """
        return self._index == 1

    def index_in(self, other):
        """Relative index (a rational even for incomparable orders).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.order(6*a).index_in(K.order(2*a))
            3
        """
        from _sage_nf import _q
        if not isinstance(other, Order) or other._K is not self._K:
            raise ValueError("orders must belong to the same number field")
        return _q(_F(self._index, other._index))

    def __eq__(self, other):
        if not isinstance(other, Order):
            return NotImplemented
        return self._K is other._K and self._zbasis() == other._zbasis()

    def __hash__(self):
        return hash((self._K, tuple(self._zbasis())))

    def __call__(self, x=0):
        """x as an element of the order; TypeError when it is none. A list is
        the coordinates on the order's basis, as in Sage.

        EXAMPLES::

            sage: K.<s> = QuadraticField(5); O = K.ring_of_integers(); O(2), O((1 + s)/2), O([1, 1]), O(vector([1, 1]))
            (2, 1/2*s + 1/2, 3/2*s + 1/2, s + 1)
            sage: O(1/2)
            Traceback (most recent call last):
            ...
            TypeError: Not an element of the order.
        """
        from _sage_nf import _is_vector, _sa
        if isinstance(x, (list, tuple)) and not _is_vector(x):  # (a vector has the field's coordinates, as in Sage)
            B, ZZ = self._zbasis(), _sa().ZZ
            if len(x) > len(B):
                raise TypeError("%d coordinates for an order of rank %d" % (len(x), len(B)))
            x = sum((ZZ(c) * b for c, b in zip(x, B)), self._K(0))
        x = self._K(x)
        if _denominator([_coordinates(x, self._zbasis())]) != 1:
            raise TypeError("Not an element of the order.")
        return _OrderElement(self._K, x._c, self)

    def has_coerce_map_from(self, S):
        """Whether there is a canonical map from S: ZZ and the order itself.

        EXAMPLES::

            sage: O = QuadraticField(-5).maximal_order()
            sage: O.has_coerce_map_from(ZZ), O.has_coerce_map_from(O), O.has_coerce_map_from(QQ)
            (True, True, False)
            sage: matrix(ZZ, [[1]]).base_extend(O).base_ring() is O
            True
        """
        from _sage_nf import _sa
        return S is int or S is _sa().ZZ or S == self

    def __contains__(self, x):
        """Whether x is in the order.

        EXAMPLES::

            sage: K.<s> = QuadraticField(5); O = K.ring_of_integers()
            sage: s in O, (1 + s)/2 in O, s/2 in O, 3 in O, 1/2 in O
            (True, True, False, True, False)
            sage: (1 + s)/2 in K.order(s)
            False
            sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 - 5); O = K.maximal_order()
            sage: t = K.change_generator(a + 1)[0].gen(); t in K, t in O, O(t)
            (True, False, a + 1)
        """
        if type(x) is int:
            return True
        from _sage_nf import _is_unit
        from _sage_ff import IntegerMod, FiniteFieldElement
        if isinstance(x, (IntegerMod, FiniteFieldElement)):
            return x.parent().has_coerce_map_from(self)
        F = getattr(getattr(x, "_K", None), "_into_field", None)
        if F is not None and F[0] is self._K:
            return False  # (as Sage: a field made from this one by change_generator converts, but holds no element of the order)
        if _is_unit(x) or x not in self._K:
            return False
        try:
            self(x)
            return True
        except NotImplementedError:
            return x.is_integer()  # (a decimal number whose two readings differ, neither an integer)
        except (TypeError, ValueError):
            return False

    def gens(self):
        """The additive generators.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.order(2*a).gens()
            (1, 2*a)
        """
        return tuple(self.basis())

    def __repr__(self):
        # (named by the field, as Sage names it: Gaussian Integers for the field of discriminant -4, Eisenstein
        # Integers for -3, whatever the polynomial; generated by the model's root y when it generates the order,
        # 2*a for x^2 - 1/2, else by the order's ring generators)
        K = self._K
        name = "Maximal Order"
        if K.degree() == 2:
            name = {-4: "Gaussian Integers", -3: "Eisenstein Integers"}.get(int(K.discriminant()), name)
        if not self.is_maximal():
            name = "Order of conductor %d" % self._index if K.degree() == 2 else "Order"
        if self.is_maximal() and K._nfdata()["index"] == 1:
            gens = [K._from_model([0, 1])]
        else:
            gens = _ring_generators(K, self._zbasis())
        return "%s generated by %s in %r" % (name, repr(gens[0]) if len(gens) == 1 else "[%s]" % ", ".join(repr(x) for x in gens), K)

    def basis(self):
        """A Z-basis.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').maximal_order().basis()
            [1/2*a + 1/2, a]
            sage: O = QuadraticField(2).order(2*QuadraticField(2).gen()); O.basis()[1].parent() == O
            True
        """
        return [_OrderElement(self._K, b._c, self) for b in self._zbasis()]

    def _zbasis(self):
        """The basis, as elements of the field."""
        return self._K._integers_basis() if self.is_maximal() else list(self._basis)

    def ngens(self):
        """The rank over ZZ, the number of additive generators."""
        return self._K.degree()

    def gen(self, i):
        """The i-th element of the basis.

        EXAMPLES::

            sage: O = QuadraticField(2).maximal_order(); O.gen(1), O.gen(1).parent() is O, O.ngens()
            (a, True, 2)
            sage: O.gen(2)
            Traceback (most recent call last):
            ...
            IndexError: no 2th generator
        """
        i = _sa().ZZ(i)
        if not 0 <= i < self.ngens():
            raise IndexError("no %sth generator" % i)
        return self.basis()[i]

    def zero(self):
        return self(0)

    def one(self):
        return self(1)

    def coerce(self, x):
        """An integer or an element of the order; TypeError for another."""
        if isinstance(x, int) and not isinstance(x, bool) or isinstance(x, _OrderElement) and x._ring == self:
            return self(x)
        raise TypeError("no canonical coercion from %s to %s" % (_sa().parent(x), self))

    def discriminant(self):
        """The discriminant.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').maximal_order().discriminant()
            5
        """
        return self._K.discriminant() * self._index ** 2

    def number_field(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').maximal_order().number_field()
            Number Field in a with defining polynomial x^2 - 5
        """
        return self._K

    def degree(self):
        """The rank over ZZ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').maximal_order().degree()
            3
        """
        return self._K.degree()

    def class_number(self, proof=None, *, unconditional=False):
        """The class number of the maximal order.

        Proof options follow the field (see lib/_erh.py).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').maximal_order().class_number()
            2
        """
        if not self.is_maximal():
            raise NotImplementedError("class numbers of nonmaximal orders are unavailable")
        return self._K.class_number(proof=proof, unconditional=unconditional)

    def ideal(self, gens):
        """The ideal of this order that an element, or a list of elements, generates.

        EXAMPLES::

            sage: K.<s> = QuadraticField(-5); O = K.maximal_order(); I = O.ideal([3, s + 1]); I.gens(), I.norm(), I.is_principal()
            ((s + 1, 3*s), 3, False)
            sage: P = K.order(3*s); J = P.ideal([3, 3*s]); J.norm(), (J*J).norm(), J*J == J*3, 3*s in J, s in J
            (3, 27, True, True, False)
            sage: P.ideal(s)
            Traceback (most recent call last):
            ...
            TypeError: unable to convert s to an element of Order of conductor 3 generated by 3*s in Number Field in s with defining polynomial x^2 + 5 with s = 2.236067977499790?*I
        """
        return OrderIdeal(self, gens)

    def fractional_ideal(self, *gens):
        """The fractional ideal of the field that these elements generate."""
        return self._K.ideal(*gens)

    def __mul__(self, x):
        return self.ideal(x) if self._scalar(x) else NotImplemented

    __rmul__ = __mul__

    @staticmethod
    def _scalar(x):
        from _sage_nf import NumberFieldElement
        return isinstance(x, (int, NumberFieldElement, _F, _sa().Rational))


class OrderIdeal:
    """An ideal of an order, maximal or not: a lattice, given by the Hermite form of its coordinates on the
    powers of the field's generator.

    EXAMPLES::

        sage: x = polygen(QQ, 'x'); K.<w> = NumberField(x^3 + x^2 - 2*x - 1); O = K.maximal_order(); O.ideal(7)
        Ideal (7, 7*w, 7*w^2) of Maximal Order generated by w in Number Field in w with defining polynomial x^3 + x^2 - 2*x - 1
        sage: I = O.ideal(w^2 + 1); I.norm(), I.is_prime(), I*I == I^2, I + 7 == O.ideal(1), I == K.ideal(w^2 + 1)
        (13, True, True, True, True)
    """

    def __init__(self, order, gens):
        from _sage_nf import _is_vector
        self._O = order
        if isinstance(gens, (OrderIdeal, NumberFieldIdeal)):
            raise TypeError("unable to convert %r to an element of %r" % (gens, order))
        elements = []
        for g in gens if isinstance(gens, (list, tuple)) and not _is_vector(gens) else [gens]:
            try:
                elements.append(order(g))
            except (TypeError, ValueError):
                raise TypeError("unable to convert %s to an element of %r" % (g, order)) from None
        self._set([g * b for g in elements if g for b in order._zbasis()])

    def _set(self, elements):
        """The lattice that these elements of the order span."""
        self._rows = self._hermite(elements)

    @staticmethod
    def _hermite(elements):
        sa = _sa()
        rows = [[_F(c) for c in x.list()] for x in elements]
        d = _m.lcm(*(c.denominator for r in rows for c in r))
        rows = [[int(c * d) for c in r] for r in rows]
        return tuple(tuple(_F(int(c), d) for c in r) for r in sa.matrix(sa.ZZ, rows).hermite_form().rows() if any(r)) if rows else ()

    def _spanned(self, elements):
        I = OrderIdeal(self._O, [])
        I._set(elements)
        return I

    def _elements(self):
        return [self._O._K([_sa().QQ(c) for c in r]) for r in self._rows]

    def gens(self):
        """Generators over ZZ, a basis of the lattice; (0,) for the zero ideal."""
        return tuple(self._O(x) for x in self._elements()) or (self._O(0),)

    def gen(self, i):
        """The i-th of gens()."""
        return self.gens()[i]

    def ngens(self):
        """How many gens() has."""
        return len(self.gens())

    def ring(self):
        """The order.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); O = K.order(3*i); O.ideal(3).ring() is O, O.ideal(3).gen(1), O.ideal(0).ngens()
            (True, 9*i, 1)
        """
        return self._O

    def base_ring(self):
        """ZZ, the ring that the order is over."""
        return _sa().ZZ

    def norm(self):
        """The index in the order; infinite for the zero ideal.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); O = K.order(3*i); O.ideal(3).norm(), O.ideal([3, 3*i]).norm(), O.ideal(0).norm()
            (9, 3, +Infinity)
        """
        sa = _sa()
        if not self._rows:
            return sa.infinity
        n = _F(1)
        for i, (r, b) in enumerate(zip(self._rows, self._hermite(self._O._zbasis()))):
            n *= r[i] / b[i]
        return sa.QQ(n)

    def __repr__(self):
        return "Ideal (%s) of %r" % (", ".join(repr(g) for g in self.gens()), self._O)

    def _other(self, x):
        """x as an ideal of the same order, or None: a fractional ideal of the field only for the maximal order (an ideal
        of the field has many sets of generators, and in a smaller order each gives an ideal of its own)."""
        if isinstance(x, OrderIdeal):
            return x if x._O == self._O else None
        if isinstance(x, NumberFieldIdeal):
            if x._K is not self._O._K or not self._O.is_maximal() or not x.is_integral():
                return None
            return self._spanned(x._rows())
        return OrderIdeal(self._O, x) if Order._scalar(x) and x in self._O else None

    def _extended(self):
        """The fractional ideal of the field that this ideal generates."""
        return self._O._K.ideal(self._elements() or 0)

    def _pair(self, x):
        """Two ideals to compare self with x by: both of the order, or both of the field; None if x is neither an ideal
        there nor an element of the order itself."""
        if isinstance(x, NumberFieldIdeal):
            return (self._extended(), x) if x._K is self._O._K else None
        if isinstance(x, OrderIdeal):
            return (self, x) if x._O == self._O else None
        if isinstance(x, int) or isinstance(x, _OrderElement) and x.parent() == self._O:
            return self, OrderIdeal(self._O, x)
        return None

    def __eq__(self, other):
        p = self._pair(other)
        if p is None:
            return False
        return p[0]._rows == p[1]._rows if p[0] is self else p[0] == p[1]

    def __hash__(self):
        return hash(self._extended())

    def _within(self, other, swap=False, strict=False):
        # whether self is contained in other (swap: other in self)
        p = self._pair(other)
        if p is None:
            return NotImplemented
        a, b = p[::-1] if swap else p
        return a + b == b and not (strict and a == b)

    def __le__(self, other):
        return self._within(other)

    def __ge__(self, other):
        return self._within(other, True)

    def __lt__(self, other):
        return self._within(other, False, True)

    def __gt__(self, other):
        return self._within(other, True, True)

    def __bool__(self):
        return bool(self._rows)

    def __contains__(self, x):
        if x not in self._O:
            return False
        x = self._O(x)
        return not x or bool(self._rows) and _denominator([_coordinates(x, self._elements())]) == 1

    def __add__(self, other):
        """The sum; with an ideal of another order of the field, the ideal of the first one's order that both generate.

        EXAMPLES::

            sage: K.<s> = QuadraticField(5); A = K.maximal_order(); B = K.order(s); J, T = A.ideal(2), B.ideal(2)
            sage: (J + T).norm(), (T + J).norm(), (T + K.ideal(4)).norm(), T + K.ideal(2) == K.ideal(2)
            (4, 2, 4, True)
        """
        x = self._other(other)
        if x is None and isinstance(other, OrderIdeal) and other._O._K is self._O._K:
            if not all(e in self._O for e in other._elements()):
                raise TypeError("unable to convert the ideal's generators to elements of %r" % (self._O,))
            x = OrderIdeal(self._O, other._elements())
        return NotImplemented if x is None else self._spanned(self._elements() + x._elements())

    __radd__ = __add__

    def __truediv__(self, other):
        return self._extended() / other if isinstance(other, NumberFieldIdeal) else NotImplemented

    def __sub__(self, other):
        raise TypeError("unsupported operand type(s) for -: ideals have sums, no differences")

    __rsub__ = __sub__

    def __mul__(self, other):
        if Order._scalar(other):
            K = self._O._K
            other = K(other)
            if other not in self._O:
                raise TypeError("unable to convert %s to an element of %r" % (other, self._O))
            return self._spanned([other * a for a in self._elements()] if other else [])
        x = self._other(other)
        return NotImplemented if x is None else self._spanned([a * b for a in self._elements() for b in x._elements()])

    __rmul__ = __mul__

    def __pow__(self, e):
        from _sage_nf import _exact_int
        e = _exact_int(e, "an exponent")
        if e < 0:
            raise ValueError("an ideal of an order has no negative powers here; use the field's fractional ideals")
        out, base = OrderIdeal(self._O, 1), self
        while e:
            if e & 1:
                out = out * base
            e >>= 1
            if e:
                base = base * base
        return out

    def is_zero(self):
        """Whether this is the zero ideal."""
        return not self._rows

    def is_one(self):
        """Whether this is the whole order."""
        return self == 1

    def is_trivial(self):
        """Whether this is the zero ideal or the whole order.

        EXAMPLES::

            sage: O = QuadraticField(5).order(QuadraticField(5).gen()); [O.ideal(n).is_trivial() for n in (0, 1, 2)]
            [True, True, False]
        """
        return self.is_zero() or self.is_one()

    def _in_field(self, what):
        """The same ideal among the fractional ideals of the field, for a maximal order."""
        if not self._O.is_maximal():
            raise NotImplementedError("%s of an ideal of an order that isn't maximal is not available in Sagebrush yet" % what)
        return self._extended()

    def is_prime(self):
        """Whether this is a prime ideal (of a maximal order)."""
        return self._in_field("is_prime()").is_prime()

    is_maximal = is_prime

    def is_principal(self, *args, **kwds):
        """Whether one element generates it (ideals of a maximal order)."""
        return self._in_field("is_principal()").is_principal(*args, **kwds)

    def gens_reduced(self):
        """Few small generators (ideals of a maximal order)."""
        return tuple(self._O(g) for g in self._in_field("gens_reduced()").gens_reduced())

    def factor(self):
        """The factorization into prime ideals (of a maximal order).

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); K.maximal_order().ideal(5).factor()
            (Fractional ideal (2*i - 1)) * (Fractional ideal (-2*i - 1))
        """
        return self._in_field("factor()").factor()


class NumberFieldIdeal:
    """A fractional ideal represented by generators and a lazy lattice basis.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 + 5)
        sage: K.ideal(6)
        Fractional ideal (6)
    """

    def __init__(self, K, n):
        self._K = K
        self._gens = (K(n),)
        self._basis = None

    def __setstate__(self, state):
        if "_gens" in state:
            self.__dict__.update(state)
        elif "_p" in state:
            # PrimeIdeal used to be independent of NumberFieldIdeal.
            self.__init__(state["_K"], state["_p"], state["_e"], state["_f"], state["_pi"])
        else:
            self.__init__(state["_K"], state["_n"])

    @classmethod
    def _generated(cls, K, gens):
        obj = cls(K, 0)
        if any(gens):
            obj._gens = tuple(gens)
        return obj

    @classmethod
    def _from_basis(cls, K, elements):
        basis = _lattice(K, elements)
        obj = cls._generated(K, basis)
        obj._basis = basis
        return obj

    def _rows(self):
        if self._basis is None:
            B = self._K._integers_basis()
            self._basis = _lattice(self._K, [g * b for g in self._gens for b in B])
        return self._basis

    def basis(self):
        """A Z-basis of this fractional ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3,a+1).basis()
            [3, a + 1]
        """
        K = self._K
        B = _lattice(K, self._rows(), lower=True)
        if B and K.degree() == 2 and not K._f[1] and K.discriminant() % 2:
            # In a square-root presentation the second integral coordinate
            # is on (sqrt(D)-1)/2. Reduce the *first* coordinate modulo
            # the rational pivot in that basis, not in the power basis.
            u, v = B
            c = v._c[0] + v._c[1] * K._nfdata()["index"] / 2
            B[1] = v - (c // u._c[0]) * u
        return B

    integral_basis = basis

    def __repr__(self):
        if not any(self._gens):
            return "Ideal (0) of %r" % self._K
        if len(self._gens) == 1 and not any(self._gens[0]._c[1:]):
            return "Fractional ideal (%r)" % self._gens[0]
        # Sage switches to two-generator display at large defining
        # discriminant. This is only a formatting choice.
        data = self._K._nfdata()
        if abs(data["disc"]) * data["index"] ** 2 >= 10**6:
            pair = self._pair()
            gens = self.gens() if pair is None else (pair if pair[1] else pair[:1])
        else:
            gens = self.gens_reduced()
        return "Fractional ideal (%s)" % ", ".join(map(repr, gens))

    def __eq__(self, other):
        if not isinstance(other, NumberFieldIdeal):
            from _sage_nf import NumberFieldElement, _sa
            if isinstance(other, NumberFieldElement):
                if other._K is not self._K:
                    return False
            elif not isinstance(other, (int, _F, _sa().Rational)):
                return NotImplemented
            other = self._K.ideal(other)
        return self._K is other._K and self._rows() == other._rows()

    def __hash__(self):
        return hash(("ideal", self.norm()))

    def __bool__(self):
        return any(self._gens)

    def is_zero(self):
        """Whether this is the zero ideal."""
        return not self

    def is_integral(self):
        """Whether the ideal lies in the maximal order.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3, a+1).is_integral(), K.ideal((a+1)/3).is_integral()
            (True, False)
        """
        return self._den() == 1

    def is_trivial(self):
        """Whether this is the zero ideal or the whole maximal order."""
        return not self or self.is_integral() and self.norm() == 1

    is_idempotent = is_trivial

    def is_maximal(self):
        """Whether this ideal is a nonzero prime."""
        return self.is_prime()

    def ring(self):
        """The field whose fractional ideal this is."""
        return self._K

    def divides(self, other):
        """Whether other/self is integral.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3, a+1).divides(6), K.ideal(6).divides(3)
            (True, False)
        """
        other = self._other(other)
        if not self:
            raise AttributeError("the zero ideal has no quotients")
        return all(g in self for g in other._gens)

    def numerator(self):
        """The integral ideal N, for this ideal N/D in lowest terms.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: J = K.ideal((a+1)/3); J.numerator(), J.denominator()
            (Fractional ideal (2, a + 1), Fractional ideal (3, a + 2))
        """
        return self * self.denominator()

    def denominator(self):
        """The integral ideal D, for this ideal N/D in lowest terms."""
        if not self:
            raise AttributeError("the zero ideal has no denominator")
        return ~(self + 1)

    def is_coprime(self, other):
        """Whether no prime divides both ideals: every prime divides the
        zero ideal, so only the unit ideal is coprime to it."""
        a, b = self, self._other(other)
        if not a or not b:
            return (a or b) == self._K.ideal(1)
        a, b = a.numerator() * a.denominator(), b.numerator() * b.denominator()
        return (a + b).norm() == 1

    def __contains__(self, x):
        # Unlike parent membership, ideal containment tests the converted
        # element against the ideal lattice.
        from _sage_ff import IntegerMod
        if isinstance(x, IntegerMod):
            x = int(x)
        try:
            x = self._K(x)
        except TypeError:
            return False
        except ValueError:
            if isinstance(x, (list, tuple)):
                raise
            return False
        return not x or bool(self._rows()) and _denominator([_coordinates(x, self._rows())]) == 1

    def _other(self, other):
        if isinstance(other, NumberFieldIdeal):
            if self._K is not other._K:
                raise TypeError("ideals belong to different number fields")
            return other
        if isinstance(other, OrderIdeal):
            if self._K is not other._O._K:
                raise TypeError("ideals belong to different number fields")
            return other._extended()
        return self._K.ideal(other)

    def __add__(self, other):
        other = self._other(other)
        return NumberFieldIdeal._from_basis(self._K, self._rows() + other._rows())

    __radd__ = __add__

    def __mul__(self, other):
        other = self._other(other)
        # A basis times generators spans the product over ZZ.
        a, b = sorted((self, other), key=lambda I: len(I._gens))
        return NumberFieldIdeal._from_basis(self._K, [g * x for g in a._gens for x in b._rows()])

    __rmul__ = __mul__

    def __invert__(self):
        """I^-1 = {x : x*g lies in O for every generator g of I}."""
        if not self:
            raise TypeError("cannot invert the zero ideal")
        K = self._K
        if len(self._gens) == 1:
            return K.ideal(~self._gens[0])
        # For each g the columns of multiplication by g (power basis
        # to integral basis) give linear forms integral on the inverse.
        # Take their row HNF and solve H*x = e_i by back substitution.
        B = K._integers_basis()
        n = K.degree()
        forms = []
        for g in self._gens:
            cols = [_coordinates(K._from_model([0] * j + [1]) * g, B) for j in range(n)]
            forms.extend(K._from_model(r) for r in zip(*cols))
        h = _lattice(K, forms)
        out = []
        for i in range(n):
            x = [_F(0)] * n
            for j in reversed(range(i + 1)):
                r = h[j]._c
                x[j] = (int(i == j) - sum(r[k] * x[k] for k in range(j + 1, i + 1))) / r[j]
            out.append(K._from_model(x))
        return NumberFieldIdeal._from_basis(K, out)

    def __truediv__(self, other):
        other = self._other(other)
        if not other:
            raise ZeroDivisionError("division by the zero ideal")
        return self * ~other

    def __rtruediv__(self, other):
        return self._other(other) / self

    def intersection(self, other):
        """Intersection of fractional ideals.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2).intersection(K.ideal(3))
            Fractional ideal (6)
        """
        other = self._other(other)
        if not self._rows() or not other._rows():
            return self._K.ideal(0)
        return self * other / (self + other)

    def __pow__(self, e):
        from _sage_nf import _exact_int
        e = _exact_int(e, "an exponent")
        if not e:
            return self._K.ideal(1)
        if not any(self._gens):
            if e < 0:
                raise TypeError("cannot invert the zero ideal")
            return self
        if e == 1 or self == self._K.ideal(1):
            return self
        import _capacity, _memguard
        n = self._K.degree()
        bits = max(max(c.numerator.bit_length(), c.denominator.bit_length())
                   for b in self._rows() for c in b._c)
        need = n * n * ((bits * abs(e) + 7) // 8)
        allowance = _capacity.heap_figure() // 4
        if need > allowance:
            raise _memguard.memory_guard("A fractional ideal power", need, allowance, "one basis")
        base = ~self if e < 0 else self
        e = abs(e)
        result = None
        while e:
            if e & 1:
                result = base if result is None else result * base
            e >>= 1
            if e:
                base = base * base
        return result

    def number_field(self):
        """Ambient number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).number_field()
            Number Field in a with defining polynomial x^2 + 5
        """
        return self._K

    def norm(self):
        """Absolute lattice determinant relative to the ring of integers.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).norm(), K.ideal((a+1)/3).absolute_norm()
            (9, 2/3)
        """
        from _sage_nf import _q
        if len(self._gens) == 1:
            x = self._gens[0]
            if not any(x._c[1:]):
                return _q(abs(x._c[0]) ** self._K.degree())
            return abs(x.norm())
        if not self._rows():
            return 0
        det = _F(self._K._nfdata()["index"])
        for i, b in enumerate(self._rows()):
            det *= b._c[i]
        return _q(det)

    absolute_norm = relative_norm = norm

    def gens(self):
        """Generators as supplied at construction.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).gens()
            (3,)
        """
        return self._gens

    def gens_two(self):
        """A rational generator and a second generator, when available.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3,a+1).gens_two()
            (3, a + 1)
        """
        pair = self._pair()
        if pair is None:
            raise NotImplementedError("two generators were not found in this ideal basis")
        return pair

    def _pair(self):
        I, d = self.integral_split()
        a = self._K(_F(I.smallest_integer(), d))
        if self._K.ideal(a) == self:
            return a, self._K(0)
        for b in self._gens + tuple(self.basis()):
            if self._K.ideal(a, b) == self:
                return a, b
        return None

    def _den(self):
        B = self._K._integers_basis()
        return _denominator([_coordinates(g, B) for g in self._gens])

    def integral_split(self):
        """The integral ideal d*I and least positive integer d clearing I.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal((a+1)/3).integral_split()
            (Fractional ideal (a + 1), 3)
        """
        d = self._den()
        return (self if d == 1 else self._K.ideal([g * d for g in self._gens]), d)

    def smallest_integer(self):
        """Positive generator of I intersect ZZ (zero for the zero ideal).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3,a+1).smallest_integer()
            3
        """
        if not self._rows():
            return 0
        return _denominator([_coordinates(self._K(1), self._rows())])

    def _prime(self):
        if isinstance(self, PrimeIdeal):
            return self
        factors = self.factor()
        if len(factors) != 1 or factors[0][1] != 1:
            raise ValueError("expected a prime ideal")
        return factors[0][0]

    def is_prime(self):
        """Whether this ideal is a nonzero prime.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2).is_prime(), K.ideal(3).is_prime(), K.ideal(11).is_prime()
            (False, False, True)
        """
        from _sage_nf import _sa
        if not any(self._gens):
            return False
        if len(self._gens) == 1 and not any(self._gens[0]._c[1:]):
            q = abs(self._gens[0]._c[0])
            if q.denominator != 1 or not _sa().is_prime(q.numerator):
                return False
            return self._K.prime_above(q.numerator)._f == self._K.degree()
        factors = self.factor()
        return len(factors) == 1 and factors[0][1] == 1

    def ramification_index(self):
        """Ramification index of a prime ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2,a+1).ramification_index()
            2
        """
        return self._prime()._e

    def residue_class_degree(self):
        """Residue degree of a prime ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(11).residue_class_degree()
            2
        """
        return self._prime()._f

    def valuation(self, P):
        """Exponent of the prime P, with infinity for the zero ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(6).valuation(K.prime_above(2))
            2
        """
        from _sage_nf import _sa
        P = self._other(P)
        if not P:
            raise ValueError("expected a nonzero prime ideal")
        P = P._prime()
        if not any(self._gens):
            return _sa().infinity
        if isinstance(self, PrimeIdeal):
            return int(self == P)
        I, d = self.integral_split()
        return I._integral_valuation(P, I.norm()) - P._e * _vp(d, P._p)

    def _integral_valuation(self, P, norm):
        # Norm gives a bound, sharp if P is the only prime above p.
        bound = _vp(norm, P._p) // P._f
        if not bound or P._e * P._f == self._K.degree():
            return bound
        if len(self._gens) == 1 and not any(self._gens[0]._c[1:]):
            return P._e * _vp(abs(int(self._gens[0]._c[0])), P._p)
        lo, hi = 0, bound + 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            power = P ** mid
            if all(g in power for g in self._gens):
                lo = mid
            else:
                hi = mid
        return lo

    def factor(self):
        """Prime decomposition, including negative exponents.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(6).factor()
            (Fractional ideal (2, a + 1))^2 * (Fractional ideal (3, a + 1)) * (Fractional ideal (3, a + 2))
        """
        from _sage_nf import _sa
        if not any(self._gens):
            raise AttributeError("the zero ideal has no factorization")
        if isinstance(self, PrimeIdeal):
            return IdealFactorization([(self, 1)])
        I, d = self.integral_split()
        norm = int(I.norm())
        # Avoid factoring n^degree when factoring the principal ideal (n).
        support = norm
        if len(I._gens) == 1 and not any(I._gens[0]._c[1:]):
            support = abs(int(I._gens[0]._c[0]))
        out = []
        for p, _ in _sa().factor(support * d):
            primes = self._K.primes_above(p)
            for P in sorted(primes, key=lambda P: (-P._f, -P._e)):
                e = I._integral_valuation(P, norm) - P._e * _vp(d, p)
                if e:
                    out.append((P, e))
        return IdealFactorization(out)

    def prime_factors(self):
        """Prime ideals in the support.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(6).prime_factors()
            [Fractional ideal (2, a + 1), Fractional ideal (3, a + 1), Fractional ideal (3, a + 2)]
        """
        return [P for P, e in self.factor()]

    def reduce(self, x):
        """Centered remainder in an upper triangular ideal basis.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).reduce(14+a)
            a - 1
        """
        x = self._K(x)
        if self._den() != 1:
            raise ValueError("reduction requires an integral ideal")
        if not x.is_integral():
            raise TypeError("reduction requires an integral element")
        for i, b in enumerate(self._rows()):
            q = x._c[i] / b._c[i]
            x -= ((2 * q.numerator + q.denominator - 1) // (2 * q.denominator)) * b
        return x

    def small_residue(self, x):
        """Subtract the rounded coordinates in the lower triangular basis.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).small_residue(14+a)
            a - 1
        """
        if not self._rows():
            raise AttributeError("no small residue for the zero ideal")
        x = self._K(x)
        v = list(x._c)
        for i, b in reversed(list(enumerate(self.basis()))):
            q = v[i] / b._c[i]
            for j in range(i):
                v[j] -= q * b._c[j]
            x -= ((2 * q.numerator + q.denominator) // (2 * q.denominator)) * b
        return x

    def residue_field(self, names=None):
        """The field of residues modulo this prime ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3,a+1).residue_field()(a)
            2

        Its reduction maps are equal when their values are::

            sage: F, G = K.prime_above(3).residue_field(), K.prime_above(5).residue_field()
            sage: F.reduction_map() == F.reduction_map()  # sagebrush only (Sage: False)
            True
            sage: F.reduction_map() == G.reduction_map()
            False
        """
        P = self._prime()
        if isinstance(names, (tuple, list)):
            names, = names
        fields = self._K._residue_fields
        key = (P, names)
        if key not in fields:
            fields[key] = _residue_type(P._f == 1)(P, names)
        return fields[key]

    def _gauss_basis(self):
        # Minimize the Euclidean length in the two embeddings, independent
        # of the chosen power basis. In the real case this is Tr(x^2).
        real = self._K.discriminant() > 0
        def length(x):
            return x.trace()**2 - 2*x.norm() if real else x.norm()
        u, v = self.basis()
        while True:
            if length(u) > length(v):
                u, v = v, u
            a = length(u)
            b = length(u + v) - a - length(v)
            if abs(b) <= a:
                return u, v
            q = _F(b + a) / _F(2 * a)
            v -= (q.numerator // q.denominator) * u

    def _generator(self):
        from _sage_nf import _nf
        if len(self._gens) == 1:
            return self._gens[0]
        K = self._K
        norm = self.norm()
        if K.degree() == 2 and K.discriminant() < 0:
            g = self._gauss_basis()[0]
            if g.norm() != norm:
                return None
            if K._f == [1, 0, 1] and g._c[0] and g._c[1]:
                # Choose among the four Gaussian associates.
                if abs(g._c[0]) >= abs(g._c[1]):
                    g *= K.gen()
                return -g if g._c[0] > 0 else g
            if not g._c[0] and g._c[1] > 0:
                return -g
            return g
        if K.degree() == 2:
            g = self._gauss_basis()[0]
            if abs(g.norm()) == norm:
                # Orient by the irrational coordinate. For a trace-zero
                # generator use the negative associate when 1+g (or
                # (1+g)/2 on the half-integral basis) has norm -1.
                if not g._c[1]:
                    return -g if g._c[0] < 0 else g
                den = 2 if K.discriminant() % 4 == 1 else 1
                negative = not g.trace() and (1 - norm) == -den**2
                return -g if (g._c[1] < 0) != negative else g
        # A short basis vector is only a candidate. Containment and
        # equality of absolute norms certify that it generates the ideal.
        B = self.basis()
        d = _denominator([b._c for b in B])
        rows = _nf().lll([[int(c * d) for c in b._c] for b in B])
        for row in rows:
            g = K._from_model([_F(c, d) for c in row])
            if abs(g.norm()) == norm:
                if K.degree() == 2 and not g._c[0] and g._c[1] > 0:
                    return -g
                return g
        # Then a short search under random weights at the places, at log
        # scales up to log |d| (no regulator, no class group): in degree at
        # most 4 it is cheap, and an element of the ideal of its norm
        # generates it (exactly checked). None means not found, not "not
        # principal".
        if K.degree() <= 4:
            import math
            from _sage_nf_classgroup import _principal_generator
            try:
                g = _principal_generator(K, self, rounds=40 if K.degree() == 2 else 12, top=3 + math.log(abs(int(K.discriminant())) + 2))
            except NotImplementedError:
                return None
            if K.degree() == 2 and (g._c[1] < 0 or (not g._c[1] and g._c[0] < 0)):
                g = -g
            return g
        return None

    def gens_reduced(self):
        """Try to replace the generators by one of the same norm.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2,a+1).gens_reduced()
            (2, a + 1)
        """
        g = self._generator()
        if g is not None:
            return (g,)
        if self._K.degree() == 2:
            return tuple(self.basis())
        if isinstance(self, PrimeIdeal) and self._K._nfdata()["index"] != 1:
            # Balance the last HNF generator modulo p in an integral
            # basis. Verify the pair still spans the ideal at index primes.
            B = _lattice(self._K, self._K._integers_basis(), lower=True)
            b = self.basis()[-1]
            for i in reversed(range(len(B))):
                c = b._c[i] / B[i]._c[i]
                b -= ((int(c) + (self._p - 1) // 2) // self._p * self._p) * B[i]
            if self._K.ideal(self._p, b) == self:
                return self._K(self._p), b
        return self.gens()

    def is_principal(self, proof=None, *, unconditional=False):
        """Test principality, retaining the field's proof policy.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2,a+1).is_principal()
            False
        """
        if len(self._gens) == 1 and not isinstance(self, PrimeIdeal):
            return True
        if self._K.class_number(proof=proof, unconditional=unconditional) == 1:
            return True
        if self._K.degree() == 2 and self._K.discriminant() < 0:
            # Exact, by the reduced form: no relations needed.
            from _sage_nf_classgroup import _imaginary_key
            return _imaginary_key(self)[0] == 1
        C = self._K.class_group(proof=proof, unconditional=unconditional)
        if C._by_relations():
            try:
                return C(self).is_one()
            except NotImplementedError:
                pass
        if self._generator() is not None:
            return True
        return self._K.class_group(proof=proof, unconditional=unconditional)(self).is_one()

    def ideal_class_log(self, proof=None):
        """Coordinates for principal ideals and class groups of order two.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2,a+1).ideal_class_log()
            [1]
        """
        if not self:
            raise ValueError("the zero ideal has no class")
        group = self._K.class_group(proof=proof)
        if group._by_relations():
            return list(group(self).exponents())
        if self.is_principal(proof=proof):
            return [0] * len(group.invariants())
        if group.order() == 2:
            return [1]
        return list(group(self).exponents())


def _vp(n, p):
    e = 0
    n = int(n)
    while n and n % p == 0:
        n //= p
        e += 1
    return e


def _as_prime_ideal(K, P):
    """The PrimeIdeal (with its e, f and uniformizer) equal to the prime ideal P of K."""
    if isinstance(P, PrimeIdeal):
        return P
    for Q in K.primes_above(P.smallest_integer()):
        if Q == P:
            return Q
    raise ValueError("expected a prime ideal")


class PrimeIdeal(NumberFieldIdeal):
    """A prime ideal P = (p, pi) of the maximal order.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: P = NumberField(x^2 + 5, 'a').prime_above(3); P
        Fractional ideal (3, a + 1)
        sage: P.norm(), P.ramification_index(), P.residue_class_degree()
        (3, 1, 1)
    """

    def __init__(self, K, p, e, f, pi):
        self._K, self._p, self._e, self._f, self._pi = K, p, e, f, pi
        self._basis = None
        self._gens = (K(p),) if f == K.degree() else (K(p), pi)

    def number_field(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(3).number_field()
            Number Field in a with defining polynomial x^2 + 5
        """
        return self._K

    def norm(self):
        """The absolute norm p^f.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(7).norm()
            7
        """
        return self._p ** self._f

    absolute_norm = relative_norm = norm

    def smallest_integer(self):
        """The prime p below the ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(7).smallest_integer()
            7
        """
        return self._p

    def ramification_index(self):
        """The ramification index e.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K = NumberField(x^2 + 5, 'a')
            sage: K.prime_above(2).ramification_index(), K.prime_above(3).ramification_index()
            (2, 1)
        """
        return self._e

    def residue_class_degree(self):
        """The residue class degree f.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K = NumberField(x^2 + 5, 'a')
            sage: K.prime_above(3).residue_class_degree(), K.prime_above(13).residue_class_degree()
            (1, 2)
        """
        return self._f

    def is_prime(self):
        """True.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(3).is_prime()
            True
        """
        return True

    def gens_two(self):
        """Two generators (p, pi).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(3).gens_two()
            (3, a + 1)
        """
        if self._f == self._K.degree():
            return self._K(self._p), self._K(0)
        if self._K.degree() == 2:
            return tuple(self.basis())
        return self.gens()

    _pair = gens_two

    def gens(self):
        """Generators of the ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(3).gens()
            (3, a + 1)
        """
        return self._K(self._p), self._pi


@_ft.lru_cache()
def _residue_type(prime):
    # Reuse the finite field arithmetic, with a distinct parent for
    # each prime ideal (even when their residue fields are isomorphic).
    from _sage_ff import IntegerModRing_, FiniteField_ext
    base = IntegerModRing_ if prime else FiniteField_ext

    class ResidueField(_ResidueField, base):
        pass

    ResidueField.__module__ = "_sage_nf"
    return ResidueField


class _ResidueField:
    """Identify O/P with a finite field in a power basis.

    For x in O, p*x in coordinates of P, taken modulo p, has kernel
    exactly P. This works also at primes dividing the index of Z[a].
    """
    def __init__(self, P, names):
        self._P = P
        K, p, f = P._K, P._p, P._f
        self._name = names or K.variable_name() + "bar"
        for g in [K(1) if f == 1 else K.gen()] + K._integers_basis():
            if not g.is_integral():
                continue
            self._pivots = []
            x = K(1)
            for i in range(f + 1):
                v, c = self._eliminate(x)
                pivot = next((j for j, a in enumerate(v) if a), None)
                if pivot is None:
                    if i == f:
                        self._gen_lift = g
                        if f == 1:
                            super().__init__(p, field_repr=True)
                            self._prime = True
                        else:
                            # The first dependency of the powers in O/P
                            # gives the monic irreducible polynomial.
                            super().__init__(p, f, self._name, [-a % p for a in c] + [1])
                        return
                    break
                inv = pow(v[pivot], -1, p)
                c[i] -= 1
                self._pivots.append((pivot, [a * inv % p for a in v], [-a * inv % p for a in c]))
                x *= g
        raise NotImplementedError("no residue power basis found among the integral generators")

    def _eliminate(self, x):
        P = self._P
        p = P._p
        v = [int(t * p) % p for t in _coordinates(x, P._rows())]
        c = [0] * P._f
        for j, u, b in self._pivots:
            t = v[j]
            c = [(a + t * d) % p for a, d in zip(c, b)]
            v = [(a - t * d) % p for a, d in zip(v, u)]
        return v, c

    def __repr__(self):
        name = "" if self._P._f == 1 else " in %s" % self._name
        return "Residue field%s of %r" % (name, self._P)

    def cardinality(self):
        """The number of residue classes.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(11).residue_field().cardinality()
            121
        """
        return self._P.norm()

    order = cardinality

    def degree(self):
        """Degree over the prime field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(11).residue_field().degree()
            2
        """
        return self._P._f

    def characteristic(self):
        """The rational prime below this ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(11).residue_field().characteristic()
            11
        """
        return self._P._p

    def gen(self, i=0):
        """The chosen finite field generator.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(11).residue_field().gen()
            abar
        """
        if i != 0:
            raise IndexError("only one generator")
        return super().gen(i)

    def __call__(self, x=0):
        """Reduce a field element integral at this prime.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(3).residue_field()((a+1)/3)
            1
        """
        K = self._P._K
        if not isinstance(x, NumberFieldElement):
            return super().__call__(x)
        x = K(x)
        if not x.is_integral():
            # Find an integral denominator outside P. A rational
            # denominator alone can introduce a spurious pole at P.
            D = ~K.ideal(1, x)
            for b in D._rows():
                if b not in self._P:
                    return self(x * b) / self(b)
            raise ZeroDivisionError("element has a pole at this prime")
        v, c = self._eliminate(x)
        if any(v):
            raise ArithmeticError("element outside the computed residue basis")
        return super().__call__(c[0] if self.degree() == 1 else c)

    def has_coerce_map_from(self, S):
        from _sage_nf import _sa
        if isinstance(S, Order):  # (the maximal order alone, as Sage)
            return S.number_field() is self._P._K and S.is_maximal()
        from _sage_ff import IntegerModRing_
        if isinstance(S, IntegerModRing_) and not isinstance(S, _ResidueField):
            return S.characteristic() % self._P._p == 0
        return S is self or S is int or S is _sa().ZZ

    def __contains__(self, x):
        from _sage_ff import IntegerMod, FiniteFieldElement
        if isinstance(x, str) and x.isidentifier():
            # The prime field has no residue generator of its own.
            name = self._P._K.variable_name() if self.degree() == 1 else self._name
            if x != name:
                raise NameError(x)
        if isinstance(x, (_OrderElement, IntegerMod, FiniteFieldElement)):
            return self.has_coerce_map_from(x.parent())
        return isinstance(x, int)

    def reduction_map(self):
        """The map sending an element to its residue.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(3).residue_field().reduction_map()(a)
            2
        """
        return _ReductionMap(self._P._K, self)

    def ideal(self):
        """The prime ideal this field is the quotient by."""
        return self._P

    def lift(self, x):
        """A representative of x in the maximal order.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: F = K.ideal(11).residue_field(); F.lift(3*F.gen() + 1)
            3*a + 1
        """
        return self._lift(x)

    def lift_map(self):
        """A section of the reduction map.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.prime_above(11).residue_field().lift_map()(2)
            2
        """
        return _LiftingMap(self, self._P._K.maximal_order())

    def _lift(self, x):
        y = self(x)
        O = self._P._K.maximal_order()
        if self.degree() == 1:
            return O(int(y))
        return O(sum((int(c) * self._gen_lift ** i for i, c in enumerate(y.list())), self._P._K(0)))


class _ResidueMap:
    """A map between a number field, or its maximal order, and a residue field."""

    def __init__(self, domain, codomain):
        self._domain, self._codomain = domain, codomain

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def __call__(self, x):
        return self._codomain(self._image(x))

    def __eq__(self, other):
        return (type(other) is type(self) and self._domain == other._domain
                and self._codomain == other._codomain)

    def __hash__(self):
        return hash((self._label, repr(self)))

    def __repr__(self):
        return "%s:\n  From: %s\n  To:   %s" % (self._label, self._domain, self._codomain)


class _ReductionMap(_ResidueMap):
    _label = "Partially defined reduction map"

    def _image(self, x):
        return self._domain(x)

    def section(self):
        """The lifting map, with values in the number field."""
        return _LiftingMap(self._codomain, self._domain)


class _LiftingMap(_ResidueMap):
    _label = "Lifting map"

    def _image(self, x):
        return self._domain._lift(x)


class IdealFactorization(_FactorizationOrder, list):
    """A factorization of an ideal into prime ideals.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: F = NumberField(x^2 + 5, 'a').ideal(6).factor(); F
        (Fractional ideal (2, a + 1))^2 * (Fractional ideal (3, a + 1)) * (Fractional ideal (3, a + 2))
        sage: len(F)
        3

    They are ordered as the Hermite forms of the ideals::

        sage: K.<i> = QuadraticField(-1); K.ideal(2 - i).factor() < K.ideal(5).factor()
        False
        sage: L.<b> = NumberField(polygen(QQ, 'x')^3 - 2); F, G = L.ideal(2).factor(), L.ideal(b).factor(); F == G
        False
        sage: F < G, G < F
        (False, True)
    """
    def value(self):
        """Multiply the prime ideal powers.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).factor().value()
            Fractional ideal (3)
        """
        value = 1
        for P, e in self:
            value *= P ** e
        return value

    def _latex_(self):
        from _sage_poly import _latex_factorization
        from _sage_expr import latex
        powers = []
        for ideal, exponent in self:
            generators = ", ".join(str(latex(v)) for v in ideal.gens_reduced())
            base = r"\left(%s\right)" % generators
            if generators.startswith("-") and " + " not in generators and " - " not in generators:
                base = "(%s)" % base
            powers.append((base, exponent))
        return _latex_factorization(powers) if powers else "1"

    def _order_ideals(self, other):
        """-1, 0 or 1: Sage 10.10 compares the ideals' Hermite forms row by row.
        The first entry is the least positive integer in the ideal. The next ones
        depend on the integral basis: see _hermite_rest.
        """
        if self and other and self[0][0]._K != other[0][0]._K:
            raise TypeError("unsupported operand parent(s): ideals of two number fields")
        if list(self) == list(other):
            return 0
        if any(e < 0 for F in (self, other) for _, e in F):
            import math
            a, b = self.value(), other.value()
            d = math.lcm(*(_denominator([x._c for x in I._rows()]) for I in (a, b) if hasattr(I, "_rows")))
            K = (self or other)[0][0]._K
            return K.ideal(d * a).factor()._order_ideals(K.ideal(d * b).factor())

        def key(F):
            least, m = {}, 1
            for P, e in F:
                least[P._p] = max(least.get(P._p, 0), -(-e // P._e))
            for p, e in least.items():
                m *= p ** e
            return m
        a, b = key(self), key(other)
        if a == b:
            a, b = _hermite_rest(self.value(), a), _hermite_rest(other.value(), a)
        return 1 if a > b else -1

    def __repr__(self):
        if not self:
            return "1"
        if len(self) == 1 and self[0][1] == 1:
            return repr(self[0][0])
        return " * ".join("(%r)" % P + ("^%d" % e if e != 1 else "") for P, e in self)


def _hermite_rest(I, m):
    """The entries after the first one, m, of the Hermite form [m, b; 0, d] of an
    integral ideal of a quadratic field, on the integral basis 1, w of Sage
    10.10. For x^2 - c, w is (sqrt(D)-1)/2 when the discriminant D is odd, else the
    generator divided by the index; for x^2 + x + c and x^2 - x + c of index 1, it
    is the generator. Other fields are refused."""
    K = I._K
    index = K._nfdata()["index"]
    if K.degree() != 2 and index == 1:
        return tuple(tuple(x._c) for x in _lattice(K, I._rows(), lower=True))
    if K.degree() != 2 or K._f[1] and (index != 1 or abs(K._f[1]) != 1):
        raise NotImplementedError("Cannot order ideals with the same least integer over %r. Compare their lattice bases explicitly." % K)
    x, y = _lattice(K, I._rows(), lower=True)[1]._c
    b = x + y * index / 2 if not K._f[1] and K.discriminant() % 2 else x
    return b % m, I.norm() / m


def _denominator(rows):
    from math import lcm
    d = 1
    for row in rows:
        for c in row:
            d = lcm(d, _F(c).denominator)
    return d


def _lattice(K, elements, lower=False):
    """Canonical basis in model coordinates. Orders pivot from the left,
    ideal bases from the right. Clear denominators *before* taking HNF."""
    from _sage_nf import _nf
    rows = [x._c for x in elements if x]
    if not rows:
        return []
    d = _denominator(rows)
    matrix = [[int(c * d) for c in (r[::-1] if lower else r)] for r in rows]
    h = _nf().hermite_form(matrix)
    if lower:
        h = [r[::-1] for r in h[::-1]]
    return [K._from_model([_F(c, d) for c in r]) for r in h]


def _coordinates(x, basis):
    """Coordinates in a full upper triangular basis."""
    v = list(x._c)
    out = []
    for i, b in enumerate(basis):
        q = v[i] / b._c[i]
        out.append(q)
        if q:
            for j in range(i + 1, len(v)):
                v[j] -= q * b._c[j]
    return out


def _ring_span(K, gens):
    # Each strict enlargement increases the rank or decreases a finite
    # index. Integrality puts every step inside the same finite Z-module.
    basis = _lattice(K, [K(1)] + gens)
    while True:
        new = _lattice(K, basis + [b * g for b in basis for g in gens])
        if new == basis:
            return basis
        basis = new


def _ring_generators(K, basis):
    gens = []
    span = [K(1)]
    for b in basis:
        if _lattice(K, span + [b]) != span:
            gens.append(b)
            span = _ring_span(K, gens)
    return gens


@_ft.lru_cache(maxsize=256)
def _prime_data(f, p):
    from _sage_nf import _nf
    return _nf().primes_above(list(f), p)


def _prime_data_large(K, p):
    """[(e, f, pi), ...]: the primes (p, pi) of K above a prime p of 2^32 or more, which the engine doesn't take. By
    Dedekind's theorem they are the (p, g(t)) for the factors g^e modulo p of the minimal polynomial of an integral t
    with p not dividing the index of Z[t]: the generator, or in a quadratic field the second element of an integral
    basis 1, t. In the order of the engine's (and PARI's): by the coefficients of g in 0, ..., p - 1.

    TESTS::

        sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^3 - 2); p = 10^10 + 19
        sage: [(P.gens(), P.residue_class_degree()) for P in K.primes_above(p)]
        [((10000000019, a - 1194152191), 1), ((10000000019, a^2 + 1194152191*a - 4231366076), 2)]
        sage: K.<a> = QuadraticField(2); [P.gens() for P in K.primes_above(2^32 + 15)], K.primes_above(p)
        ([(4294967311, a + 1946282673), (4294967311, a - 1946282673)], [Fractional ideal (10000000019)])
        sage: p = 2^32 + 15; K.<s> = NumberField(x^2 - 2*p^2); [P.norm() for P in K.primes_above(p)]
        [4294967311, 4294967311]
    """
    from _sage_nf import _sa
    t, f = K.gen() * K._d, K._f
    if K._nfdata()["index"] % p == 0:
        t = next((b for b in K.integral_basis() if b._c[1]), None) if K.degree() == 2 else None
        if t is None:
            return None
        f = t.minpoly().list()
    F = _sa().GF(p)
    out = []
    for g, e in _sa().PolynomialRing(F, "x")([F(int(c)) for c in f]).factor():
        c = [int(a) for a in g.list()]
        out.append((c[::-1], int(e)))
    data = []
    for c, e in sorted(out):
        pi = K(0)
        for a in c if len(c) <= K.degree() else ():
            pi = pi * t + (a - p if 2 * a > p else a)
        data.append((e, len(c) - 1, pi or K(p)))  # (an inert one is (p))
    return data


def _sort_primes(ps):
    # Sage (PARI's idealprimedec) lists the primes above p by residue degree
    return sorted(ps, key=lambda P: (P._f, -P._e))


def _hilbert_symbol(self, a, b, P):
    from _sage_nf import _sa
    a, b = self(a), self(b)
    if a == 0 or b == 0:
        return _sa().Integer(0)
    if P is None:
        raise NotImplementedError("global number field Hilbert symbols are unavailable")
    if isinstance(P, (PrimeIdeal, NumberFieldIdeal)):
        if P.number_field() != self:
            raise ValueError("the prime must belong to this number field")
    elif isinstance(P, int):
        P = self.ideal(P)
    else:
        raise NotImplementedError("a finite prime ideal is required")
    if not P.is_prime():
        raise ValueError("the ideal is not prime")
    P = _as_prime_ideal(self, P)
    try:
        u, v = a._rational_(), b._rational_()
    except TypeError:
        raise NotImplementedError("local Hilbert symbols require rational entries")
    symbol = _sa().hilbert_symbol(u, v, P.smallest_integer())
    return symbol ** (P.ramification_index() * P.residue_class_degree())


def _primes_above(self, p, degree):
    from _sage_nf import NumberFieldElement, _sa
    if not isinstance(p, (NumberFieldElement, NumberFieldIdeal)):
        q = abs(_F(p._rational_() if type(p).__name__ == "Expression" else p))
        if q.denominator == 1:
            p = int(q)
    if not isinstance(p, int) or not _sa().is_prime(p):
        primes = self.ideal(p).prime_factors()
        return [P for P in primes if degree is None or P._f == degree]

    def pi(q):
        return self._from_model([_F(c, q["pi_den"]) for c in q["pi"]])

    large = _prime_data_large(self, p) if p >> 32 else None
    if large is not None:
        out = [PrimeIdeal(self, p, e, f, g) for e, f, g in large]
    else:
        out = [PrimeIdeal(self, q["p"], q["e"], q["f"], pi(q)) for q in _prime_data(tuple(self._f), p)]
    # In the square-root presentation with odd discriminant, the
    # primes dividing Norm((y-1)/2) split as (p, (y-1)/2) and
    # (p, (y+1)/2), distinct since the second generators differ by 1.
    if (self._n == 2 and len(out) == 2 and self._f[1] == 0
            and (self._f[0]+1) % (4*p) == 0 and self._nfdata()["index"] == 2):
        y = self._d * self.gen()
        out = [PrimeIdeal(self, p, 1, 1, (y+s)/2) for s in (-1, 1)]
    out = _sort_primes(out)
    if degree is not None:
        out = [P for P in out if P.residue_class_degree() == degree]
    return out


def _solve_CRT(self, residues, ideals):
    from _sage_nf import _nf
    if len(residues) != len(ideals) or not ideals:
        raise ValueError("expected one residue for each ideal")
    B = self._integers_basis()
    n = self.degree()
    I, x = self.ideal(1), self(0)
    for r, J in zip(residues, ideals):
        J = self.ideal(J)
        r = self(r)
        if J._den() != 1 or not r.is_integral():
            raise ValueError("expected integral residues and moduli")
        # Track the I component of elements of I+J. The first n
        # columns of the HNF contain an identity block iff I+J=O.
        rows = []
        for L in (I, J):
            for b in L._rows():
                v = [int(c) for c in _coordinates(b, B)]
                rows.append(v + (v if L is I else [0] * n))
        h = _nf().hermite_form(rows)
        if len(h) < n or any(h[i][i] != 1 for i in range(n)):
            raise ArithmeticError("CRT requires pairwise coprime ideals")
        delta = _coordinates(r - x, B)
        for i in range(n):
            x += sum(int(delta[i]) * h[i][n + j] * B[j] for j in range(n))
        I *= J
        x = I.reduce(x)
    return x


# Keep the original pickle paths. The doctest collector uses _defined_in.
for _cls in (Order, NumberFieldIdeal, PrimeIdeal, _ResidueField, IdealFactorization):
    _cls.__module__ = "_sage_nf"
    _cls._defined_in = __name__
del _cls
