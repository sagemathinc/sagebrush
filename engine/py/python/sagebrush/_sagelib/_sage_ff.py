"""Finite fields and the integers modulo n, as in Sage: GF(p), GF(p^n, 'a'),
Integers(n) (= IntegerModRing(n) = Zmod(n)), Mod(a, n), and univariate
polynomials over them (arithmetic, gcd, factorization, roots).

GF(p^n) uses the Conway polynomial, as Sage does, computed from its
definition: the least primitive polynomial of degree n (in Conway's order:
compare the coefficients of x^(n-1), x^(n-2), ... with signs (-1)^i) whose
root's norm to each subfield GF(p^m) is a root of the Conway polynomial of
degree m.  Its root generates the multiplicative group, and the field
iterates as Sage's: 0, then the powers of the generator.

Elements: residues as Python ints in [0, n), field elements of GF(p^n) as
coefficient tuples over the power basis of the generator.  Polynomials over
GF(p) with p < 2^32 factor in the Rust engine (Berlekamp-free
Cantor-Zassenhaus, sagebrush.poly); the others by Cantor-Zassenhaus here.
"""

import array as _array
import math as _m
import collections as _collections
from fractions import Fraction as _F
from _parents import FactorizationOrder as _FactorizationOrder, _is_expression
import sys as _sys
import struct as _struct


def _inexact_polynomial(x):
    """Whether x is a polynomial over RR, CC, ... (_sage_rpoly, loaded on demand)."""
    m = _sys.modules.get("_sage_rpoly")
    return m is not None and m.is_inexact_polynomial(x)


def _meets_inexact(f, x):
    """Whether x is a polynomial over RR, CC, ... and f one over AA or QQbar."""
    return _inexact_polynomial(x) and _sys.modules["_sage_rpoly"]._algebraic_base(f) is not None


def _sa():
    import sage_all
    return sage_all


def _frac_more():
    # (loaded on first use, not at Sage's start)
    import _sage_frac_more
    return _sage_frac_more


def _Integer(n):
    return _sa().Integer(n)


def _is_proved(x):
    try:
        x._integer_()
        return True
    except TypeError:
        return False


def _has_decimal(e):
    """Whether a decimal is in the constant e of SR."""
    if e._s.startswith("f"):
        return True
    return any(_has_decimal(type(e)(a)) for a in e._op()[1:] if isinstance(a, str)) if e._op()[0] in ("add", "mul", "pow") else False


def _whole(n):
    """Integer(n), and of a symbolic constant the integer that its decimal is
    (SR(5.0)) or that it is by its form (a floor), by its double: Integer
    refuses these."""
    try:
        return _Integer(n)
    except TypeError:
        if _is_expression(n) and not n.variables():
            try:
                v = n.pyobject()
            except TypeError:
                v = None
            if _inexact(v):
                return _Integer(v)  # (a decimal by its exact value: SR(2.0000000000001) is no integer)
            if _has_decimal(n):
                raise  # (0.3183098861838*pi is near 1)
            from _sage_constants import _from_double
            k = _from_double(n)
            if k is not None and abs(float(n) - k) <= 2.0 ** -40 * max(1, abs(k)):
                return _Integer(k)
        raise


def _factor_int(n):
    """[(p, e)] for n > 1."""
    if n == 1:
        return []
    return [(int(p), int(e)) for p, e in _sa().factor(n)]


# ---- inexact numbers (RR, RDF, CC, CDF, RealField(p), ComplexField(p), a Python float
# or complex) with Zmod(n), finite fields and number fields, their elements and
# polynomials: Sage has no common parent and refuses (the refusal, with Sage's class
# families, in the lazy _sage_ff_inexact), except with a number field that has an
# embedding, where it computes, and so does _sage_ff_inexact (L33).  Probed in Sage 10.10.

_INEXACT_FIELDS = ("_RealField", "RealField_", "RealDoubleField_", "ComplexField_", "ComplexDoubleField_")


def _inexact(b):
    """"py" for a Python float or complex, "sage" for an element of RR, RDF, CC, CDF,
    RealField(p) or ComplexField(p), else None."""
    if type(b) in (float, complex):
        return "py"
    parent = getattr(type(b), "parent", None)
    if parent is None or not callable(parent):
        return None
    try:
        P = b.parent()
    except Exception:
        return None
    return "sage" if type(P).__name__ in _INEXACT_FIELDS else None


def _number_field(B):
    nf = _sys.modules.get("_sage_nf")
    return nf is not None and isinstance(B, nf.NumberField_absolute)


def _exact_base(B):
    """Whether B is Zmod(n), a finite field or a number field (Polynomial_ff also
    serves inexact bases internally: the characteristic polynomial over RealField(p))."""
    return isinstance(B, (IntegerModRing_, FiniteField_ext)) or _number_field(B)


def refuse_inexact(a, b, op, rev=False):
    """For a OP b (b OP a when rev; op "call" for a(b)), a a polynomial over or an
    element of Zmod(n), a finite field or a number field: if b is an inexact number,
    raise as Sage, or give False for ==; None if b is not one."""
    k = _inexact(b)
    if k is None:
        return None
    is_poly = isinstance(a, Polynomial_ff) or type(a).__name__ == "Polynomial_nf"
    B = a.parent().base_ring() if is_poly else a.parent()
    if not is_poly:
        B = getattr(a, "_K", B)  # (an element of an order: its field)
    if not _exact_base(B):
        return None
    import _sage_ff_inexact
    return _sage_ff_inexact.refuse(a, b, k, B, is_poly, op, rev)


def is_generic_polynomial(o):
    """Whether o is a polynomial over AA, QQbar or a relative number field: it
    compares itself with a number of, or a polynomial over, an inexact field."""
    return isinstance(o, Polynomial_ff) and getattr(o._ring._base, "_use_generic_polynomials", False)


def equals_inexact(a, b):
    """a == b for a polynomial a over AA, QQbar or a relative number field, and b a
    number of, or a polynomial over, RR, CC, ...: over AA and QQbar as exact numbers,
    each coefficient of b by its binary value; False over a relative number field,
    which has no embedding here (as Sage, for all of these)."""
    if "AlgebraicField" not in type(a._ring._base).__name__ and "AlgebraicRealField" not in type(a._ring._base).__name__:
        return False
    import _sage_qqbar
    if _inexact_polynomial(b):
        if b.parent().variable_name() != a._ring._name:
            return False
        c = b.list()
    else:
        c = [b]
        if not a._c:
            return bool(b == 0)
    return len(c) == len(a._c) and all(_sage_qqbar.equals_inexact(x, y) for x, y in zip(a._c, c))


def is_exact_algebraic(o):
    """Whether o is an element of Zmod(n), a finite field or a number field, or a
    polynomial over one (CC and CDF hand those back, so that refuse_inexact decides)."""
    if isinstance(o, (IntegerMod, FiniteFieldElement)):
        return True
    if isinstance(o, Polynomial_ff):
        return _exact_base(o.parent().base_ring())
    nf, nfp = _sys.modules.get("_sage_nf"), _sys.modules.get("_sage_nfpoly")
    return (nf is not None and isinstance(o, nf.NumberFieldElement)) or (nfp is not None and isinstance(o, nfp.Polynomial_nf))


def _is_prime(n):
    return bool(_sa().is_prime(n))


def _is_prime_power(q):
    """(p, n) with q = p^n, or None."""
    if q < 2:
        return None
    f = _factor_int(q)
    return (f[0][0], f[0][1]) if len(f) == 1 else None


# ------------------------------------------------------------------ Z/n

_RINGS = {}


def _parent_name(x):
    if isinstance(x, bool) or isinstance(x, int):
        return "Integer Ring"
    if isinstance(x, _F):
        return "Rational Field"
    if isinstance(x, float):
        return "Real Field with 53 bits of precision"
    p = getattr(x, "parent", None)
    try:
        return repr(p()) if p else type(x).__name__
    except Exception:
        return type(x).__name__


def _no_coercion(op, a, b):
    raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, _parent_name(a), _parent_name(b)))



def _of_order(F, b):
    """Whether b is an element of the order that the residue field F reduces."""
    return hasattr(b, "_ring") and hasattr(b, "_K") and F.has_coerce_map_from(b._ring)


def _is_symbolic(x):
    """Whether x is Sagebrush's own symbolic Expression (_sage_expr's), not a user's class of that name (by type(),
    which a class can't misreport, as it can its __class__)."""
    try:
        from _sage_expr import Expression
    except ImportError:
        return False
    return issubclass(type(x), Expression)


# Sagebrush's own polynomials, vectors and series, which GF(p^n) reads by their coefficients (module, class); a
# class's module is loaded once it has an instance, so none is imported here
_COEFFICIENT_TYPES = (("_sage_poly", "Polynomial"), ("_sage_rpoly", "PolynomialInexact"), ("_sage_nfpoly", "Polynomial_nf"),
                      ("_sage_padic_ext", "Polynomial_padic"), ("_sage_modular", "Polynomial"), ("_sage_ffmat", "FFVector"),
                      ("_sage_series", "Series"))


def _has_coefficients(x):
    """Whether x is one of Sagebrush's polynomials, vectors or series, never any other object that merely has list()
    and degree(), which Sage refuses (a parent such as Integers(9) too).  By isinstance(), as Sage's conversion
    checks it: a proxy whose __class__ is a polynomial's converts as that polynomial (Codex, #10592)."""
    if isinstance(x, Polynomial_ff):
        return True
    for mod, name in _COEFFICIENT_TYPES:
        cls = getattr(_sys.modules.get(mod), name, None)
        if cls is not None and isinstance(x, cls):
            return True
    return False

def _ring_exponent_error(e):
    """The TypeError for an exponent that is an element of Z/nZ or of a
    finite field: such an exponent has no well-defined integer value
    (exponents of a unit act modulo its order, not modulo n), so the power
    is refused rather than taken at one lift. A deviation from Sage 10.10,
    which lifts it (GF(5)(3)^GF(5)(3) is 2 there)."""
    if isinstance(e, RingExtensionElement_ff):
        e = e.backend()
    P = e.parent()
    if isinstance(e, IntegerMod):
        name = ("GF(%d)" % P._n) if P._is_gf else ("Integers(%d)" % P._n)
    else:
        q = P._q
        name = "GF(%d)" % q
    return TypeError("exponent in %s is not a well-defined integer; use an integer exponent, e.g. a^ZZ(e) or a^e.lift()" % name)


def _exponent(e):
    """The exponent e as an int, as Sage's Integer(e) reads one: an integral
    rational or real number (2.0) is its integer, any other is a TypeError
    (int(e) truncated it: a^(1/2) was a^0 and a^1.5 was a), and so are None and a
    Python Fraction, integral or not."""
    if type(e) is int:
        return e
    if e is None or type(e) is _F:
        raise TypeError("unable to coerce %s to an integer" % type(e))
    if _parents._is_a(e, _parents._OF_POLYNOMIALS) and _parents._characteristic(e):
        raise TypeError("a constant over a ring of characteristic %s is no exponent" % _parents._characteristic(e))  # (as a residue is none)
    return int(_whole(e))


import _parents
from _parents import ParentMethods as _ParentMethods, member as _member  # Sage's generic parent methods (defaults)
class IntegerModRing_(_ParentMethods):
    """The ring Z/nZ: Integers(n), IntegerModRing(n), Zmod(n); GF(p) is the
    prime field (printed as a finite field).

    EXAMPLES::

        sage: R = Integers(12); R
        Ring of integers modulo 12
        sage: R(17), R(17) * R(5), R.order()
        (5, 1, 12)
        sage: GF(7)
        Finite Field of size 7
    """

    _impl = "modn"
    _root = 1  # (a prime field's generator: the root of the modulus it was given)

    def __init__(self, n, field_repr=False):
        self._n = int(n)
        self._is_gf = field_repr
        self._prime = None

    def __pow__(self, n):
        """The vector space F^n (for a field).

        EXAMPLES::

            sage: GF(7)^3
            Vector space of dimension 3 over Finite Field of size 7
        """
        import _sage_ffmat
        return _sage_ffmat.VectorSpace(self, n)

    def __repr__(self):
        if self._is_gf:
            return "Finite Field of size %d" % self._n
        return "Ring of integers modulo %d" % self._n

    def __eq__(self, other):
        # (Zmod(-3) == Zmod(3); a subclass, as the residue field of a prime ideal, equals only itself)
        if type(self) is not IntegerModRing_ or type(other) is not IntegerModRing_:
            return self is other
        return (self._n, self._is_gf, self._impl, self._root) == (other._n, other._is_gf, other._impl, other._root)

    def __hash__(self):
        return hash((self._n, self._is_gf) if self._root == 1 else (self._n, self._is_gf, self._root))

    def _latex_(self):
        return "\\Bold{F}_{%d}" % self._n if self._is_gf else "\\ZZ/%d\\ZZ" % self._n

    def __reduce__(self):
        if self._impl != "modn" or self._root != 1:
            return (GF, (self._n, None, None if self._root == 1 else [-self._root, 1], None, self._impl))
        return (GF if self._is_gf else IntegerModRing, (self._n,))

    # ---- the unit group, roots of unity, squares (fields only here)
    def _units_field(self, what):
        if not self.is_field():
            raise NotImplementedError("%s of %r (not a field) is not supported yet" % (what, self))

    def factored_order(self):
        """The order q, factored.

        EXAMPLES::

            sage: GF(101).factored_order(), GF(9, 'a').factored_order()
            (101, 3^2)
        """
        self._units_field("factored_order")
        return _sa().factor(self.order())

    def factored_unit_order(self):
        """(q - 1, factored,): the order of the unit group, in a tuple.

        EXAMPLES::

            sage: GF(101).factored_unit_order()
            (2^2 * 5^2,)
        """
        self._units_field("factored_unit_order")
        return (_sa().factor(self.order() - 1),)

    def unit_group_exponent(self):
        """q - 1 (the unit group is cyclic).

        EXAMPLES::

            sage: GF(101).unit_group_exponent()
            100
        """
        self._units_field("unit_group_exponent")
        return _Integer(int(self.order()) - 1)

    def zeta_order(self):
        """q - 1: the order of the largest group of roots of unity.

        EXAMPLES::

            sage: GF(101).zeta_order(), GF(2).zeta_order()
            (100, 1)
        """
        self._units_field("zeta_order")
        return _Integer(int(self.order()) - 1)

    def zeta(self, n=None):
        """A primitive n-th root of unity: g^((q - 1)/n) for the
        multiplicative generator g (n = q - 1 by default: g itself).

        EXAMPLES::

            sage: GF(101).zeta(5), GF(101).zeta(4), GF(101).zeta()
            (95, 10, 2)
            sage: GF(101).zeta(3)
            Traceback (most recent call last):
            ...
            ValueError: no 3th root of unity in Finite Field of size 101
        """
        self._units_field("zeta")
        N = int(self.order()) - 1
        n = N if n is None else int(n)
        if n <= 0 or N % n:
            raise ValueError("no %dth root of unity in %r" % (n, self))
        return self.multiplicative_generator() ** (N // n)

    def quadratic_nonresidue(self):
        """The first element, in the field's order, that is not a square
        (None in characteristic 2, where every element is).

        EXAMPLES::

            sage: GF(101).quadratic_nonresidue(), GF(9, 'a').quadratic_nonresidue(), GF(2).quadratic_nonresidue()
            (2, a, None)
        """
        self._units_field("quadratic_nonresidue")
        if int(self.characteristic()) == 2:
            return None
        for x in self:
            if x and not x.is_square():
                return x

    def is_conway(self):
        """False: a prime field has no Conway modulus to be defined by.

        EXAMPLES::

            sage: GF(101).is_conway()
            False
        """
        if not self._is_gf:
            raise AttributeError("'IntegerModRing_generic_with_category' object has no attribute 'is_conway'")
        return False

    # ---- structure
    def order(self):
        """The number of elements.

        EXAMPLES::

            sage: Integers(12).order(), GF(7).cardinality()
            (12, 7)
        """
        return _Integer(self._n)

    cardinality = order

    def characteristic(self):
        """The characteristic n.

        EXAMPLES::

            sage: GF(7).characteristic(), Integers(12).characteristic()
            (7, 12)
        """
        return _Integer(self._n)

    def is_field(self, proof=None):
        """Whether n is prime (proven with proof=True: see is_prime).

        EXAMPLES::

            sage: GF(7).is_field(), Integers(12).is_field(), Integers(13).is_field()
            (True, False, True)
        """
        if self._prime is None:
            self._prime = _is_prime(self._n)
        if proof and self._prime:
            _sa().is_prime(self._n, proof=True)
        return self._prime

    is_integral_domain = is_field

    def is_finite(self):
        """True.

        EXAMPLES::

            sage: Integers(5).is_finite()
            True
        """
        return True

    def is_prime_field(self):
        """Whether this is a prime field.

        EXAMPLES::

            sage: GF(5).is_prime_field(), Integers(6).is_prime_field()
            (True, False)
        """
        return self.is_field()

    def degree(self):
        """The degree over the prime field: 1.

        EXAMPLES::

            sage: GF(7).degree()
            1
        """
        return _Integer(1)

    def prime_subfield(self):
        """The prime field itself (GF(p) for a GF(p) with a modulus).

        EXAMPLES::

            sage: GF(7).prime_subfield()
            Finite Field of size 7
            sage: K = GF(7, modulus='primitive'); K.prime_subfield() is GF(7), K.gen().parent() is GF(7), K.gen() in K
            (True, True, True)
        """
        return self if self._impl == "modn" and self._root == 1 else GF(self._n)

    def modulus(self):
        """For GF(p): the defining polynomial over GF(p), x - 1 unless
        another was given.

        EXAMPLES::

            sage: GF(7).modulus(), GF(7, modulus='primitive').modulus()
            (x + 6, x + 4)
        """
        return PolynomialRing_ff(self if self._root == 1 else GF(self._n), "x")([-self._root, 1])

    # ---- elements
    def __call__(self, x=0, *args):
        """Convert an integer, a rational or a residue.

        EXAMPLES::

            sage: R = Integers(12); R(17), R(1/5), R(Mod(5, 24))
            (5, 5, 5)
        """
        if isinstance(x, UnitGroupElement_):
            # a unit group's element: its generators' product in this ring
            return _elt(self, x._value() % self._n)
        if isinstance(x, IntegerMod):
            if x._parent is self:
                return x
            # a conversion, not a coercion: by the integer lift, whatever
            # the moduli (GF(5)(GF(2)(1)) is 1, Integers(12)(Mod(5, 7)) is
            # 5, as in Sage; arithmetic between them is still refused)
            return _elt(self, x._v % self._n)
        if isinstance(x, (bool, int)):
            return _elt(self, int(x) % self._n)
        if isinstance(x, _F):
            n = self._n
            d = x.denominator % n
            g = _m.gcd(d, n)
            if g != 1:
                raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (d, n))
            return _elt(self, x.numerator * pow(d, -1, n) % n)
        if isinstance(x, str):
            # (read as an integer, as Sage's ZZ reads a string: a fraction
            # or a decimal is its TypeError, never a quotient in the ring,
            # so GF(3)("1/2") and matrix(GF(3), [["1/2"]]) are refused)
            return self(int(_sa().ZZ(_mod_int_str(x))))
        if isinstance(x, FiniteFieldElement) and x._parent._p != self._n:
            # Explicit conversion can lift a prime-subfield coefficient.
            v = _ffsub().prime_value(x)
            if v is None:
                raise TypeError("unable to convert %r to a rational" % x)
            return _elt(self, v % self._n)
        if isinstance(x, FiniteFieldElement):
            # (by value, the shared core's prime-field test; else Sage's
            # error, naming the prime field's embedding)
            v = _ffsub().prime_value(x)
            if v is None:
                raise ValueError("%s is not in the image of (map internal to coercion system -- copy before use)\nRing morphism:\n  From: %r\n  To:   %r" % (x, self, x._parent))
            return _elt(self, v)
        tn = type(x).__name__
        if tn == "_Cusp":
            return self(_sa().QQ(x))
        _sa()._refuse_decimal(x)
        if tn in ("AlgebraicNumber", "AlgebraicReal"):
            # (an algebraic number converts when it is rational; otherwise
            # Sage's ValueError, not "unable to convert")
            if x._gen is None:
                return self(x._q())
            if not x._is_real():
                raise ValueError("Cannot coerce algebraic number with nonzero imaginary part to algebraic real")
            raise ValueError("Cannot coerce irrational Algebraic Real %r to Rational" % (x,))
        if tn == "NumberFieldElement":
            # (a rational element of a number field converts, as in Sage:
            # GF(7)(K(3)) is 3; an irrational one is Sage's TypeError)
            if all(v == 0 for v in x._c[1:]):
                return self(x._c[0] if x._c else _F(0))
            raise TypeError("Unable to coerce %r to a rational" % (x,))
        if tn == "Expression" and _is_symbolic(x):
            # (a symbolic constant converts by its value, as in Sage: GF(3)(SR(1/2)) is 2, never int()'s
            # truncation to 0; a non-numeric one, SR(pi), is Sage's TypeError; a user's own class of that name
            # converts as any other object, by its _integer_ even if it has a pyobject())
            try:
                v = x.pyobject()
            except TypeError:
                raise TypeError("unable to convert %r to an element of %r" % (x, self))
            return self(v)
        if hasattr(x, "lift") and not isinstance(x, (list, tuple)):
            return self(x.lift())
        if isinstance(x, float) or type(x).__name__ in ("RealNumberMP", "_RealLiteralMP"):
            # (a real converts only when it is an integer, as in Sage:
            # GF(7)(1.25) was 1, and matrix(GF(7), [[1.25]]) [1], the correctness review's
            # CORR-A1D-1)
            # (int()'s own ValueError for a float or RDF element, a NaN's
            # included, as Sage's Integer conversion gives it:
            # GF(7)(SR(RDF('NaN'))) is a ValueError in Sage 10.10, issue
            # #5390; an RR or RealField element, by its class and not a
            # user class's name, stays a TypeError, as ZZ(RR('NaN')) is,
            # and so does a NumPy scalar other than float64, which in Sage
            # is no float: GF(7)(np.float32('nan')), a subclass's too, by
            # its first NumPy class)
            try:
                i = int(x)
            except ValueError:
                rr = tuple(getattr(_sys.modules.get(m), c, None) for m, c in (("_sage_lang", "RealNumber"), ("_sage_real", "RealNumberMP"), ("_sage_real", "_RealLiteralMP")))
                npc = next((c for c in type(x).__mro__ if c.__module__ == "numpy"), None)
                if isinstance(x, tuple(c for c in rr if isinstance(c, type))) or (npc is not None and npc.__name__ != "float64"):
                    raise TypeError("unable to convert %r to an element of %r" % (x, self))
                raise
            except OverflowError:
                raise TypeError("unable to convert %r to an element of %r" % (x, self))
            # (compared on the real's side: int == RR is not symmetric past
            # the doubles, and RR("1e400") was taken as non-integral, the correctness review's
            # CORR-ADD-1)
            if not (x == i):
                if type(x).__name__ in ("RealNumber", "RealNumberMP", "_RealLiteralMP", "RealLiteral"):
                    raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
                raise TypeError("cannot convert non-integral float to integer")
            return self(i)
        if _has_coefficients(x) and type(x).__name__ != "Series" and x.degree() <= 0:
            return self(x.list()[0] if x else 0)  # (a constant polynomial)
        try:
            return self(int(x))
        except Exception:
            raise TypeError("unable to convert %r to an element of %r" % (x, self))

    def zero(self):
        """0.

        EXAMPLES::

            sage: GF(5).zero(), Integers(8).one()
            (0, 1)
        """
        return _elt(self, 0)

    def one(self):
        """1.

        EXAMPLES::

            sage: GF(5).one()
            1
        """
        return _elt(self, 1 % self._n)

    def gen(self, i=0):
        """The generator 1 (as Sage, for Z/nZ), or the root of the modulus
        that GF(p) was given, an element of GF(p) itself.

        EXAMPLES::

            sage: GF(7).gen(), Integers(12).gen(), GF(7, modulus=[-3, 1]).gen()
            (1, 1, 3)
            sage: GF(7).gen(1)
            Traceback (most recent call last):
            ...
            IndexError: only one generator
        """
        if i != 0:
            raise IndexError("only one generator" if self._is_gf else "n must be 0")
        return self.one() if self._root == 1 else _elt(GF(self._n), self._root)

    def gens(self):
        """(1,).

        EXAMPLES::

            sage: GF(7).gens()
            (1,)
        """
        return (self.gen(),)

    def _first_ngens(self, k):
        return self.gens()[:k]

    def __iter__(self):
        for v in range(self._n):
            yield _elt(self, v)

    def list(self):
        """All the elements, 0, 1, ..., n - 1.

        EXAMPLES::

            sage: GF(5).list()
            [0, 1, 2, 3, 4]
        """
        return list(self)

    def __contains__(self, x):
        """Whether x equals an element of this ring, as Sage: 1/3 converts
        into GF(5), but only an element of a ring with a common parent can
        equal one of its elements.

        EXAMPLES::

            sage: 7 in GF(5), 1/3 in GF(5), Mod(1, 10) in GF(5), Mod(1, 7) in GF(5), '1' in GF(5)
            (True, False, True, False, False)
        """
        if isinstance(x, (IntegerMod, FiniteFieldElement)) and x._parent is not self:
            # (an integer's residue is in every ring whose characteristic meets its own, as in Sage)
            v = x if isinstance(x, IntegerMod) else _ffsub().prime_value(x)
            if v is not None:
                m, n = x._parent.characteristic(), self.characteristic()
                # (Zmod(1) is the zero ring: every residue is 0 there; its 0 is in Zmod(n), not in a field GF(p))
                return _m.gcd(m, n) != 1 or isinstance(x, IntegerMod) and (n == 1 or m == 1 and not self._is_gf)
        return _member(self, x)

    def random_element(self, *args, **kwds):
        """A random element.

        EXAMPLES::

            sage: GF(7).random_element() in GF(7)
            True
        """
        import random as _random  # (on use: its import draws entropy)
        return _elt(self, _random.randrange(self._n))

    def unit_group_order(self):
        """The number of units, euler_phi(n).

        EXAMPLES::

            sage: Integers(12).unit_group_order()
            4
        """
        return _sa().euler_phi(self._n)

    def unit_gens(self):
        """Generators of (Z/n)^*, as Sage chooses them.

        EXAMPLES::

            sage: Integers(12).unit_gens()
            (7, 5)
            sage: GF(23).unit_gens()
            (5,)
        """
        from _sage_modular import _unit_gens
        return tuple(_elt(self, int(g) % self._n) for g, order in _unit_gens(self._n))

    def unit_group(self, algorithm="sage"):
        """The group of units as an abstract abelian group on unit_gens(), as
        Sage's: generators f (or f0, f1, ...), elements as products of them;
        R(x) maps an element back to the unit of R.

        EXAMPLES::

            sage: Z5 = Zmod(5); Z5.unit_group()
            Multiplicative Abelian group isomorphic to C4
            sage: list(Z5.unit_group()), sorted(Z5(x) for x in Z5.unit_group())
            ([1, f, f^2, f^3], [1, 2, 3, 4])
            sage: Z24 = Zmod(24); Z24.unit_group(), Z24.unit_group().gens()
            (Multiplicative Abelian group isomorphic to C2 x C2 x C2, (f0, f1, f2))
            sage: list(Z24.unit_group())
            [1, f2, f1, f1*f2, f0, f0*f2, f0*f1, f0*f1*f2]
            sage: Zmod(2).unit_group()
            Trivial Abelian group
        """
        from _sage_modular import _unit_gens
        pairs = [(int(g) % self._n, int(o)) for g, o in _unit_gens(self._n)]
        return UnitGroup_(self, pairs)

    def multiplicative_generator(self):
        """A generator of the cyclic group of units (the least one).

        EXAMPLES::

            sage: GF(23).multiplicative_generator(), Integers(18).multiplicative_generator()
            (5, 11)
        """
        if self._n == 1:
            raise ArithmeticError
        try:
            return _elt(self, int(primitive_root(self._n)))
        except ValueError:
            raise ValueError("multiplicative group of this ring is not cyclic") from None

    def primitive_element(self):
        """A generator of the multiplicative group of the prime field GF(p) (the least one, as
        Sage's); Zmod(n) has no primitive_element in Sage, nor here.

        EXAMPLES::

            sage: GF(331).primitive_element(), GF(7).primitive_element(), GF(2).primitive_element()
            (3, 3, 1)
        """
        if not self._is_gf:
            raise AttributeError("'IntegerModRing_generic_with_category' object has no attribute 'primitive_element'")
        return self.multiplicative_generator()

    def __getitem__(self, names):
        return _poly_ring_from_names(self, names)

    def square_roots_of_one(self):
        """The x with x^2 = 1.

        EXAMPLES::

            sage: Integers(8).square_roots_of_one()
            (1, 3, 5, 7)
        """
        return tuple(_elt(self, v) for v in range(self._n) if v * v % self._n == 1 % self._n)

    def krull_dimension(self):
        """0.

        EXAMPLES::

            sage: GF(5).krull_dimension()
            0
        """
        return _Integer(0)


def _is_number(x):
    # (Sage's Integer refuses an object that only has __int__ or __index__)
    return isinstance(x, (int, float, _F)) or hasattr(x, "parent") or hasattr(x, "dtype")


def _proved_order(order):
    # (int() alone truncates; a symbolic constant is compared by its proof)
    try:
        if not _is_number(order):
            raise TypeError
        q = int(_whole(order))
        if _is_expression(order) and q != order:
            # (the floor of a double, say)
            raise TypeError
        return q
    except TypeError:
        raise TypeError("the order of a finite field must be an integer, not %s" % (order,)) from None


def IntegerModRing(n=0, is_field=False, category=None):
    """The ring of integers modulo n.

    EXAMPLES::

        sage: IntegerModRing(15), Zmod(15) is Integers(15)
        (Ring of integers modulo 15, True)
    """
    if type(n) is not int:
        # (int() truncates a real number or a symbolic constant)
        if not (n is None or isinstance(n, str) or _is_number(n) or hasattr(n, "_mpf_")):
            raise TypeError("unable to coerce %s to an integer" % type(n))
        if hasattr(n, "_mpf_") and int(n) != n:
            raise TypeError("unable to coerce %s to an integer" % type(n))
        n = int(n if n is None or isinstance(n, str) else _whole(n))
    if n == 0:
        return _sa().ZZ
    key = ("Z", n)
    if key not in _RINGS:
        _RINGS[key] = IntegerModRing_(abs(n))
    return _RINGS[key]


Integers = IntegerModRing
Zmod = IntegerModRing


class UnitGroup_:
    """(Z/nZ)^* as an abstract multiplicative abelian group on the ring's
    unit_gens() (IntegerModRing_.unit_group), printed as Sage prints it.

    EXAMPLES::

        sage: G = Zmod(100).unit_group(); G, G.gens_orders()
        (Multiplicative Abelian group isomorphic to C2 x C20, (2, 20))
        sage: [Zmod(100)(g) for g in G.gens()]
        [51, 77]
    """

    def __init__(self, ring, pairs):
        self._ring = ring
        self._g = [g for g, _ in pairs]
        self._o = [o for _, o in pairs]
        self._names = ["f"] if len(pairs) == 1 else ["f%d" % i for i in range(len(pairs))]

    def __repr__(self):
        if not self._o:
            return "Trivial Abelian group"
        return "Multiplicative Abelian group isomorphic to " + " x ".join("C%d" % o for o in self._o)

    def __eq__(self, other):
        return isinstance(other, UnitGroup_) and other._ring._n == self._ring._n and other._g == self._g

    def __hash__(self):
        return hash(("unitgroup", self._ring._n, tuple(self._g)))

    def _el(self, exps):
        return UnitGroupElement_(self, tuple(e % o for e, o in zip(exps, self._o)))

    def one(self):
        return self._el([0] * len(self._o))

    def gens(self):
        return tuple(self._el([int(i == j) for j in range(len(self._o))]) for i in range(len(self._o)))

    def gen(self, i=0):
        return self.gens()[i]

    def ngens(self):
        return len(self._o)

    def gens_orders(self):
        return tuple(_Integer(o) for o in self._o)

    def order(self):
        r = 1
        for o in self._o:
            r *= o
        return _Integer(r)

    cardinality = order

    def __len__(self):
        return int(self.order())

    def is_cyclic(self):
        return len(self._o) <= 1

    def is_finite(self):
        return True

    def __iter__(self):
        import itertools
        for exps in itertools.product(*[range(o) for o in self._o]):
            yield UnitGroupElement_(self, exps)

    def list(self):
        return list(self)

    def __contains__(self, x):
        return isinstance(x, UnitGroupElement_) and x._group == self


class UnitGroupElement_:
    """An element of a UnitGroup_: exponents of its generators."""

    __slots__ = ("_group", "_e")

    def __init__(self, group, exps):
        self._group = group
        self._e = tuple(exps)

    def __repr__(self):
        parts = [n if e == 1 else "%s^%d" % (n, e) for n, e in zip(self._group._names, self._e) if e]
        return "*".join(parts) if parts else "1"

    def _value(self):
        n = self._group._ring._n
        v = 1 % n
        for g, e in zip(self._group._g, self._e):
            v = v * pow(g, e, n) % n
        return v

    def parent(self):
        return self._group

    def __mul__(self, other):
        if not isinstance(other, UnitGroupElement_) or other._group != self._group:
            return NotImplemented
        return self._group._el([a + b for a, b in zip(self._e, other._e)])

    def __pow__(self, k):
        if k is None or isinstance(k, str):
            raise TypeError("argument n (= %s) must be an integer." % (k,))
        k = _exponent(k)
        return self._group._el([a * k for a in self._e])

    def __invert__(self):
        return self ** -1

    def __truediv__(self, other):
        return self * ~other

    def __eq__(self, other):
        if isinstance(other, UnitGroupElement_):
            return other._group == self._group and other._e == self._e
        if isinstance(other, int) and other == 1:
            return not any(self._e)
        return False

    def __hash__(self):
        return hash(("unitgroupelement", self._e))

    def order(self):
        r = 1
        for e, o in zip(self._e, self._group._o):
            k = o // _m.gcd(e, o)
            r = r * k // _m.gcd(r, k)
        return _Integer(r)

    def exponents(self):
        return self._e


_lift_type = None


def _integer_lift(n):
    """Reuse the package's Integer type for explicit conversion to ZZ.
    The Sage-mode runtime normally extends int in place, losing the
    distinct class and the exact division of a converted integer.
    """
    global _lift_type
    if _lift_type is None:
        sa = _sa()
        if isinstance(sa.Integer, type):
            _lift_type = sa.Integer
        else:
            import _sage_integer
            from _sage_lang import _integer_class
            _lift_type = _integer_class(sa, _sage_integer.METHODS)
            _lift_type.__module__ = "sage.rings.integer"
    return _lift_type(n)


class IntegerMod:
    """An element of Z/nZ.

    EXAMPLES::

        sage: a = Mod(2, 11); a, a^10, a^-1, a.parent()
        (2, 1, 6, Ring of integers modulo 11)
        sage: GF(7)(3) / 2
        5
    """

    __slots__ = ("_parent", "_v")

    def __init__(self, parent, v):
        self._parent = parent
        self._v = v

    def __reduce__(self):
        # (pickled as its ring and value: the class carries Sage's module name, which the Python package doesn't have)
        return _elt, (self._parent, self._v)

    def __repr__(self):
        return str(self._v)

    def _latex_(self):
        return str(self._v)

    def parent(self):
        """The ring.

        EXAMPLES::

            sage: Mod(3, 7).parent()
            Ring of integers modulo 7
        """
        return self._parent

    def base_ring(self):
        """The ring (as parent()).

        EXAMPLES::

            sage: Mod(3, 7).base_ring()
            Ring of integers modulo 7
        """
        return self._parent

    def modulus(self):
        """n.

        EXAMPLES::

            sage: Mod(3, 7).modulus()
            7
        """
        return _Integer(self._parent._n)

    def rational_reconstruction(self):
        """Recover a small fraction representing this residue."""
        return _sa().rational_reconstruction(self.lift(), self.modulus())

    def lift(self):
        """The representative in [0, n), an Integer.

        EXAMPLES::

            sage: Mod(-1, 7).lift()
            6
        """
        return _Integer(self._v)

    def _reduce_modulo(self, n):
        if self._parent._n % n:
            raise ArithmeticError("reduction modulo %s not defined" % n)
        return self._v % n

    def lift_centered(self):
        """The representative in (-n/2, n/2].

        EXAMPLES::

            sage: Mod(6, 7).lift_centered(), Mod(3, 6).lift_centered()
            (-1, 3)
        """
        n = self._parent._n
        v = self._v
        return _Integer(v - n if v > n // 2 else v)

    centerlift = lift_centered

    def __int__(self):
        return self._v

    def __index__(self):
        return self._v

    def __float__(self):
        return float(self._v)

    def __hash__(self):
        return hash(self._v)

    def __bool__(self):
        return self._v != 0

    def is_zero(self):
        """Whether 0.

        EXAMPLES::

            sage: Mod(7, 7).is_zero()
            True
        """
        return self._v == 0

    def is_one(self):
        """Whether 1.

        EXAMPLES::

            sage: Mod(8, 7).is_one()
            True
        """
        return self._v == 1 % self._parent._n

    def is_unit(self):
        """Whether invertible.

        EXAMPLES::

            sage: Mod(3, 12).is_unit(), Mod(5, 12).is_unit()
            (False, True)
        """
        return _m.gcd(self._v, self._parent._n) == 1

    # ---- coercion
    def _coerce_pair(self, b, op, rev=False):
        """(ring, a, b) in the common quotient for a binary operation."""
        if isinstance(b, IntegerMod):
            A, B = self._parent, b._parent
            if A is B:
                return A, self._v, b._v
            n = _m.gcd(A._n, B._n)
            if A._is_gf and n == A._n:
                R = A
            elif B._is_gf and n == B._n:
                R = B
            elif A._is_gf or B._is_gf or (n == 1 and A._n != 1 and B._n != 1):
                _no_coercion(op, b, self) if rev else _no_coercion(op, self, b)
            else:
                # (an operand's own ring where it is the quotient: Zmod(-3) is not Zmod(3))
                R = A if n == A._n else B if n == B._n else IntegerModRing(n)
            return R, self._v % n, b._v % n
        if isinstance(b, int):
            return self._parent, self._v, int(b) % self._parent._n
        if hasattr(self._parent, "_P") and _of_order(self._parent, b):
            return self._parent, self._v, self._parent(b)._v
        if op in _parents.SIGNS.values():
            if _parents._is_a(b, _parents._ALGEBRAIC) or _parents._is_a(b, _parents._NUMBER_FIELD):
                _no_coercion(op, self, b)
            if _parents._is_a(b, _parents._POLYNOMIALS) and b.base_ring() is _sa().QQ:
                _no_coercion(op, self, b)
        refuse_inexact(self, b, op, rev)
        if isinstance(b, _F):
            _no_coercion(op, b, self) if rev else _no_coercion(op, self, b)
        return None

    def _reduce_mod(self, modulus):
        if isinstance(modulus, (str, bytes)):
            raise TypeError("unsupported modulus: %s" % type(modulus).__name__)
        from _sage_nt_more import _proved_integer
        n = abs(_proved_integer(modulus))
        if n == 0:
            raise TypeError("unsupported operand parent(s) for %: 'The Infinity Ring' and 'The Infinity Ring'")
        if self._parent._n % n:
            raise ArithmeticError("reduction modulo %s not defined" % n)
        return IntegerModRing(n)(self._v)

    def __add__(self, b):
        t = self._coerce_pair(b, "+")
        if t is None:
            return NotImplemented
        R, x, y = t
        return _elt(R, (x + y) % R._n)

    def __radd__(self, b):
        refuse_inexact(self, b, "+", True)
        return self.__add__(b)

    def __sub__(self, b):
        t = self._coerce_pair(b, "-")
        if t is None:
            return NotImplemented
        R, x, y = t
        return _elt(R, (x - y) % R._n)

    def __rsub__(self, b):
        t = self._coerce_pair(b, "-", True)
        if t is None:
            return NotImplemented
        R, x, y = t
        return _elt(R, (y - x) % R._n)

    def __mul__(self, b):
        t = self._coerce_pair(b, "*")
        if t is None:
            return NotImplemented
        R, x, y = t
        return _elt(R, x * y % R._n)

    def __rmul__(self, b):
        refuse_inexact(self, b, "*", True)
        if isinstance(b, _F):
            _no_coercion("*", b, self)
        return self.__mul__(b)

    def _inverse_value(self, v, n):
        if _m.gcd(v, n) != 1:
            raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (v, n))
        return pow(v, -1, n)

    def __truediv__(self, b):
        t = self._coerce_pair(b, "/")
        if t is None:
            return NotImplemented
        R, x, y = t
        return _elt(R, x * self._inverse_value(y, R._n) % R._n)

    def __rtruediv__(self, b):
        t = self._coerce_pair(b, "/", True)
        if t is None:
            return NotImplemented
        R, x, y = t
        return _elt(R, y * self._inverse_value(x, R._n) % R._n)

    __floordiv__ = __truediv__
    __rfloordiv__ = __rtruediv__

    def __neg__(self):
        return _elt(self._parent, -self._v % self._parent._n)

    def __pos__(self):
        return self

    def __rpow__(self, b):
        """b ** self for an integer, rational or real b: the power by the
        exponent's lift, as Sage's (2^Mod(-1, 7) is 2^6).

        EXAMPLES::

            sage: 2^Mod(3, 7), 2^Mod(-1, 7), (1/2)^GF(3)(2), 3^GF(2)(0)
            (8, 64, 1/4, 1)
            sage: parent(2^Mod(3, 7)), 2.0^GF(5)(3)
            (Integer Ring, 8.00000000000000)
        """
        if isinstance(b, IntegerMod) or getattr(b, "_is_ffmatrix", False):
            return NotImplemented
        if isinstance(b, (int, float, _F)) or type(b).__name__ in ("Rational", "Integer"):
            return b ** self._v
        return NotImplemented

    def __pow__(self, e, mod=None):
        """A power with an integer exponent. An exponent in Z/nZ or a finite
        field is refused: it has no well-defined integer value (a
        deviation; Sage 10.10 gives GF(5)(3)^GF(5)(3) = 2).

        EXAMPLES::

            sage: GF(5)(3)^3, Mod(3, 7)^-1, GF(7)(3)^2.0
            (2, 5, 2)
            sage: GF(7)(3)^1.5
            Traceback (most recent call last):
            ...
            TypeError: Attempt to coerce non-integral RealNumber to Integer
            sage: GF(5)(3)^GF(5)(3)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: exponent in GF(5) is not a well-defined integer; use an integer exponent, e.g. a^ZZ(e) or a^e.lift()
            sage: GF(7)(2)^GF(5)(2)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: exponent in GF(5) is not a well-defined integer; use an integer exponent, e.g. a^ZZ(e) or a^e.lift()
            sage: Mod(3, 7)^Mod(2, 5)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: exponent in Integers(5) is not a well-defined integer; use an integer exponent, e.g. a^ZZ(e) or a^e.lift()
        """
        if isinstance(e, (IntegerMod, FiniteFieldElement, RingExtensionElement_ff)):
            raise _ring_exponent_error(e)
        e = 0 if e is None else _exponent(e)
        n = self._parent._n
        if e < 0:
            return _elt(self._parent, pow(self._inverse_value(self._v, n), -e, n))
        return _elt(self._parent, pow(self._v, e, n))

    def __mod__(self, modulus):
        # (a polynomial modulus is the polynomial's __rmod__: GF(7)(3) % x is 3)
        if hasattr(modulus, "monomials"):
            return NotImplemented
        return self._reduce_mod(modulus)

    def inverse_of_unit(self):
        """The inverse of a unit.

        EXAMPLES::

            sage: Mod(5, 12).inverse_of_unit()
            5
        """
        if not self._parent._is_gf and _m.gcd(self._v, self._parent._n) != 1:
            raise ArithmeticError("element is not a unit")
        return self ** -1

    def crt(self, other):
        """Combine this residue and another with coprime moduli.

        EXAMPLES::

            sage: Mod(0, 2).crt(Mod(1, 3))
            4
        """
        if not isinstance(other, IntegerMod):
            raise TypeError("Argument 'other' has incorrect type (expected sage.rings.finite_rings.integer_mod.IntegerMod_abstract, got %s)" % type(other).__name__)
        n, m = self._parent._n, other._parent._n
        if _m.gcd(n, m) != 1:
            raise ZeroDivisionError("moduli must be coprime")
        return Mod(_sa().crt(self._v, other._v, n, m), n * m)

    def __invert__(self):
        return self ** -1

    def __eq__(self, b):
        if isinstance(b, IntegerMod) and b._parent is self._parent:
            return self._v == b._v
        if type(b) is int:
            return self._v == b % self._parent._n
        if getattr(b, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: a == A as A == a)
        if type(b) in (float, complex):
            # (a Python float or complex is in no ring with a residue: only the zeros are equal, as in Sage)
            return b == 0 and not self
        if _inexact(b) is not None:
            return refuse_inexact(self, b, "==")
        try:
            t = self._coerce_pair(b, "==")
        except TypeError:
            return False
        return NotImplemented if t is None else t[1] == t[2]

    def __ne__(self, b):
        r = self.__eq__(b)
        return r if r is NotImplemented else not r

    def __lt__(self, b):
        if b is None:
            return False
        t = self._coerce_pair(b, "<")
        return NotImplemented if t is None else t[1] < t[2]

    def __le__(self, b):
        if b is None:
            return False
        t = self._coerce_pair(b, "<=")
        return NotImplemented if t is None else t[1] <= t[2]

    def __gt__(self, b):
        if b is None:
            return True
        t = self._coerce_pair(b, ">")
        return NotImplemented if t is None else t[1] > t[2]

    def __ge__(self, b):
        if b is None:
            return True
        t = self._coerce_pair(b, ">=")
        return NotImplemented if t is None else t[1] >= t[2]

    # ---- arithmetic functions
    def additive_order(self):
        """The order in the additive group.

        EXAMPLES::

            sage: Mod(4, 12).additive_order()
            3
        """
        n = self._parent._n
        return _Integer(n // _m.gcd(self._v, n))

    # Sage's IntegerMod.order() is the ADDITIVE order (Mod(3, 11).order() = 11)
    order = additive_order

    def multiplicative_order(self):
        """The order in the group of units.

        EXAMPLES::

            sage: Mod(2, 11).multiplicative_order(), Mod(5, 12).multiplicative_order()
            (10, 2)
        """
        n = self._parent._n
        if _m.gcd(self._v, n) != 1:
            raise ArithmeticError("multiplicative order of %s not defined since it is not a unit modulo %d" % (self, n))
        return _Integer(_order_mod(self._v, n))

    def is_square(self):
        """Whether self is a square.

        EXAMPLES::

            sage: GF(7)(2).is_square(), GF(7)(3).is_square(), Mod(4, 15).is_square()
            (True, False, True)
        """
        return not self or _ff_roots()._sqrt_mod_local(self._v, self._parent._n) is not None

    def sqrt(self, extend=True, all=False):
        """A square root, Sage's choice where it is known (modulo odd prime
        powers), else the least; a nonsquare gets one in an extension if
        extend=True. all=True: all the roots in this ring, sorted.

        EXAMPLES::

            sage: GF(7)(2).sqrt(), GF(13)(10).sqrt(all=True), Mod(4, 15).sqrt()
            (3, [6, 7], 2)
        """
        return _ff_roots()._IntegerMod_sqrt(self, extend, all)

    def square_root(self, extend=True, all=False):
        """A square root, as sqrt gives it (all=True: all of them).

        EXAMPLES::

            sage: Mod(4, 7).square_root(), Mod(-1, 5).square_root(all=True)
            (2, [2, 3])
            sage: Mod(3, 7).square_root(extend=False)
            Traceback (most recent call last):
            ...
            ValueError: self must be a square
        """
        return _ff_roots()._IntegerMod_square_root(self, extend, all)

    def nth_root(self, n, extend=False, all=False, algorithm=None, cunningham=False):
        """A k-th root in this ring (all=True: all of them).

        EXAMPLES::

            sage: Mod(8, 11).nth_root(3), Mod(2, 7).nth_root(3, all=True)
            (2, [])
            sage: Mod(1, 9).nth_root(3, all=True)
            [1, 4, 7]
            sage: Mod(8, (2^61 - 1)^2).nth_root(3)^3, Mod(8, 3^16).nth_root(3, all=True)
            (8, [2, 28697816, 14348909])
        """
        return _ff_roots()._IntegerMod_nth_root(self, n, extend, all, algorithm, cunningham)

    def log(self, b=None, order=None, check=False):
        """The discrete logarithm: k with b^k = self (b default: the
        multiplicative generator).  Pohlig-Hellman over the factorization of
        b's order: a part of prime order q is searched by baby-step
        giant-step, with a table of about sqrt(q) entries, or, for a prime
        modulus of at most 1024 bits and q from 2^28 up, by Pollard's rho in
        the engine (sagebrush.nf.dlog), which takes about as many
        multiplications and a small table whatever q is.

        If check=True, verify that order is the order of b.

        EXAMPLES::

            sage: a = Mod(3, 23); a.log(Mod(5, 23)), Mod(5, 23)^16
            (16, 3)
            sage: p = 2000000000123; g = Mod(4, p); g.multiplicative_order(), (g^123456789012).log(g)
            (1000000000061, 123456789012)
            sage: Mod(3, 7).log(Mod(6, 7))
            Traceback (most recent call last):
            ...
            ValueError: no logarithm of 3 found to base 6 modulo 7

        Both must be units::

            sage: Mod(0, 7).log(Mod(0, 7))
            Traceback (most recent call last):
            ...
            ValueError: logarithm of 0 is not defined since it is not a unit modulo 7
            sage: Mod(1, 8).log(Mod(2, 8))
            Traceback (most recent call last):
            ...
            ValueError: logarithm with base 2 is not defined since it is not a unit modulo 8
        """
        return _ff_roots()._IntegerMod_log(self, b, order, check)

    def minimal_polynomial(self, var="x"):
        """x - self over the prime field.

        EXAMPLES::

            sage: GF(7)(3).minpoly()
            x + 4
        """
        K = self._parent
        return PolynomialRing_ff(K if K._root == 1 else GF(K._n), var)([-self._v % K._n, 1])

    minpoly = minimal_polynomial
    charpoly = minimal_polynomial

    def norm(self):
        """self (over the prime field).

        EXAMPLES::

            sage: GF(7)(3).norm()
            3
        """
        return self

    def trace(self):
        """self (over the prime field).

        EXAMPLES::

            sage: GF(7)(3).trace()
            3
        """
        return self

    def is_nilpotent(self):
        """Whether some power is 0.

        EXAMPLES::

            sage: Mod(6, 12).is_nilpotent(), Mod(2, 12).is_nilpotent()
            (True, False)
        """
        n = self._parent._n
        rad = 1
        for p, e in _factor_int(n):
            rad *= p
        return self._v % rad == 0

    def is_primitive_root(self):
        """Whether self generates the group of units.

        EXAMPLES::

            sage: Mod(5, 23).is_primitive_root(), Mod(2, 23).is_primitive_root()
            (True, False)
        """
        n = self._parent._n
        return _m.gcd(self._v, n) == 1 and _order_mod(self._v, n) == int(_sa().euler_phi(n))


class IntegerMod_int(IntegerMod):
    __slots__ = ()


class IntegerMod_int64(IntegerMod):
    __slots__ = ()


class IntegerMod_gmp(IntegerMod):
    __slots__ = ()


for _c in (IntegerMod_int, IntegerMod_int64, IntegerMod_gmp):
    _c.__module__ = "sage.rings.finite_rings.integer_mod"


def _elt(R, v):
    n = R._n
    cls = IntegerMod_int if n < 46341 else IntegerMod_int64 if n < 2 ** 31 else IntegerMod_gmp
    return cls(R, v)


def _engine_prime(base):
    """p when base is the prime field GF(p) with p < 2^63 (the engine's
    word-size arithmetic), else None."""
    is_prime_field = getattr(base, "is_prime_field", None)
    if is_prime_field is None or not is_prime_field():
        return None
    p = int(base.characteristic())
    return p if p < 1 << 63 else None


# engine/web's GF(p)[x] ops (nmod_ops.rs MUL_MAX_LEN, DIV_MAX_LEN,
# GCD_MAX_LEN): longer polynomials keep the Python paths, and so do small
# products (below _ENGINE_POLY_MIN_WORK coefficient products, where one
# engine call costs more than the arithmetic)
_ENGINE_POLY_MUL_MAX = 1 << 15
_ENGINE_POLY_DIV_MAX = 1 << 15
_ENGINE_POLY_GCD_MAX = 1 << 14
_ENGINE_POLY_MIN_WORK = 256
# The bytes of the longest integer that _packed_product makes.
_PACKED_BYTES = 1 << 24
# SBW1 frame less 100 bytes (header, longest name, p, counts and
# lengths), split between the two vectors as in bin_ops.rs.
_ENGINE_RESULTANT_MAX = ((1 << 28) - 100) // 16


def _engine_poly(f, p, a, b):
    """The engine's nmod_poly_<f> of coefficient lists a and b (IntegerMod
    elements, no trailing zeros, both nonzero) modulo p."""
    from _sagebrush_lib._engine import call
    return call("nmod_poly_" + f, p=str(p), a=",".join(str(c._v) for c in a), b=",".join(str(c._v) for c in b))


def _engine_coeffs(B, text):
    return [_elt(B, int(t)) for t in text.split(",")] if text else []


# The engine's binary entry point (SBW1, engine/wire; engine/web bin_ops.rs):
# coefficients travel as little-endian u64 words, packed and unpacked by
# array('Q') (C loops), and a result keeps its words, its coefficient
# objects made only when something asks for them (Polynomial_ff._raw).
_SBW1_LE = _sys.byteorder == "little"


def _sbw1_u641(words):
    """A U641 payload of an array('Q'), with its u32 length prefix."""
    n = len(words)
    return _struct.pack("<I4sQ", 12 + 8 * n, b"U641", n) + words.tobytes()


def _sbw1_reply(r):
    """The U641 results of an SBW1 reply, as arrays('Q'); an error record
    raises (RuntimeError for a failed engine invariant, else ValueError).
    Every field is checked against the bytes present, each result must be
    exactly its declared words, and nothing may follow the last result: a
    truncated or padded reply is an error, never a value."""
    # (the common case, a well-formed ok reply, read with one unpack per
    # result; anything else, an error record or a reply that fails any of
    # the same checks, goes to _sbw1_parse, which raises as before)
    n = len(r)
    if n >= 10 and r[:6] == b"SBW1ok":
        # (the payloads are read through a view: no copy of the reply's words
        # before the array's own)
        mv = memoryview(r)
        count = int.from_bytes(r[6:10], "little")
        if count <= 8:
            out, i = [], 10
            for _ in range(count):
                if i + 16 > n:
                    break
                m, tag, words = _struct.unpack_from("<I4sQ", r, i)
                if tag != b"U641" or m != 12 + 8 * words or i + 4 + m > n:
                    break
                a = _array.array("Q")
                a.frombytes(mv[i + 16:i + 4 + m])
                out.append(a)
                i += 4 + m
            else:
                if i == n:
                    return out
    return _sbw1_parse(r, raising=True)[1]


def _sbw1_error(code, text):
    """The exception of an SBW1 error record: RuntimeError for a failed
    proved invariant (code 8, an engine bug), MemoryError where the engine
    could not reserve the memory of the call (one of code 7's records), else
    ValueError."""
    if code == 7 and text == "the call's memory reservation was refused":
        return MemoryError("Not enough memory for this computation: the engine could not have what it needs.")
    return (RuntimeError if code == 8 else ValueError)(text)


def _sbw1_parse(r, raising=False):
    """(error, results) of an SBW1 reply: error None and the U641 results
    as arrays('Q'), or error (code, offset, text) and results None (with
    raising, an error record raises as _sbw1_reply's do).  A malformed
    reply raises RuntimeError either way."""
    r = memoryview(r)
    n = len(r)

    def bad(why):
        return RuntimeError("Sagebrush engine: a malformed SBW1 reply (%s)" % why)

    def u(i, k):
        if i + k > n:
            raise bad("truncated")
        return int.from_bytes(r[i:i + k], "little")

    if n < 6 or bytes(r[:4]) != b"SBW1":
        raise bad("no SBW1 header")
    kind = bytes(r[4:6])
    if kind == b"er":
        code, tl = u(6, 2), u(16, 2)
        if tl > 256 or 18 + tl != n:
            raise bad("an error record of the wrong length")
        text = bytes(r[18:18 + tl]).decode("ascii", "replace")
        if not raising:
            return (code, u(8, 8), text), None
        raise _sbw1_error(code, text)
    if kind != b"ok":
        raise bad("an unknown reply kind")
    count = u(6, 4)
    if count > 8:
        raise bad("more results than any op has")
    out, i = [], 10
    for _ in range(count):
        m = u(i, 4)
        i += 4
        if m < 12 or i + m > n or bytes(r[i:i + 4]) != b"U641" or m != 12 + 8 * u(i + 4, 8):
            raise bad("a result that is not exactly its U641 words")
        a = _array.array("Q")
        a.frombytes(r[i + 12:i + m])
        out.append(a)
        i += m
    if i != n:
        raise bad("trailing bytes")
    return None, out


_SBW1_HEAD = {}


def _engine_bin(op, p, *polys):
    """The engine's binary op on polynomials over GF(p) (Polynomial_ff,
    nonzero): its results as arrays('Q') of words, or None when the engine
    predates the binary entry point (the caller keeps its JSON path)."""
    if not _SBW1_LE:
        return None
    from _sagebrush_lib._engine import call_bin
    # (the header, the op's name, the argument count and the scalar p are the
    # same for every call of an op over one field: made once)
    # (keyed by op, then the argument count, then p: nested dicts of str and
    # int keys, each level exact, so no two requests share an entry; a tuple
    # key's hash costs more than the rest of the request)
    by_count = _SBW1_HEAD.get(op)
    if by_count is None:
        by_count = _SBW1_HEAD[op] = {}
    by_p = by_count.get(len(polys))
    if by_p is None:
        by_p = by_count[len(polys)] = {}
    head = by_p.get(p)
    if head is None:
        o = op.encode()
        head = b"".join([b"SBW1", len(o).to_bytes(4, "little"), o, (1 + len(polys)).to_bytes(4, "little"),
                         _sbw1_u641(_array.array("Q", (p,)))])
        if len(by_p) < 64:
            by_p[p] = head
    parts = [head]
    for f in polys:
        parts.append(_sbw1_u641(_words(f)))
    r = call_bin(b"".join(parts))
    return None if r is None else _sbw1_reply(r)


# engine/web bin_ops.rs caps of the composite ops (longer inputs keep the
# Python paths)
_ENGINE_POWMOD_MAX_LEN = 1 << 14
_ENGINE_POWMOD_MAX_EXP = 64
_ENGINE_IRRED_MAX_LEN = 1 << 12


def _engine_bin_op(op, p, *args):
    """The engine's binary op over GF(p) on polynomials (Polynomial_ff,
    nonzero) or raw word arrays (array('Q')): its results as arrays('Q'), or
    None when the engine lacks it: no binary entry point, or an engine
    older than the op, whose reply is the wire's unknown-op error (code 3).
    Any other error record raises as _sbw1_reply's do."""
    if not _SBW1_LE:
        return None
    from _sagebrush_lib._engine import call_bin
    o = op.encode()
    parts = [b"SBW1", len(o).to_bytes(4, "little"), o, (1 + len(args)).to_bytes(4, "little"),
             _sbw1_u641(_array.array("Q", (p,)))]
    for a in args:
        parts.append(_sbw1_u641(a if isinstance(a, _array.array) else _words(a)))
    r = call_bin(b"".join(parts))
    if r is None:
        return None
    err, out = _sbw1_parse(r)
    if err is None:
        return out
    if err[0] == 3:
        return None
    if err[0] == 7 and op in ("nmod_poly_resultant", "nmod_poly_subresultants", "nmod_poly_xgcd"):
        raise MemoryError(err[2])
    raise _sbw1_error(err[0], err[2])


def _words(f):
    """A Polynomial_ff's coefficients over GF(p) as an array('Q')."""
    raw = f._raw
    return raw if raw is not None else _array.array("Q", [int(c._v) for c in f._c])


def _flen(f):
    """A Polynomial_ff's coefficient count, without making its coefficients."""
    raw = f._raw
    return len(raw) if raw is not None else len(f._c)


def _packed_product(n, u, v):
    """The coefficients modulo n of the product of the polynomials with coefficients u and v in 0, ..., n - 1.

    Each list becomes one integer with a slot of k bytes for a coefficient, k so large that a coefficient of the product
    over ZZ, at most min(len(u), len(v)) (n - 1)^2, stays in its slot."""
    if len(u) < len(v):
        u, v = v, u
    if len(v) - v.count(0) < 24:
        out = [0] * (len(u) + len(v) - 1)
        for j, y in enumerate(v):
            if y:
                for i, x in enumerate(u, j):
                    out[i] += x * y
        return [c % n for c in out]
    k = (len(v) * (n - 1) ** 2).bit_length() // 8 + 1
    if k * (len(u) + len(v)) > _PACKED_BYTES and len(u) > 48:
        # (more than one integer may hold: in halves)
        h = len(u) // 2
        lo, hi = _packed_product(n, u[:h], v), _packed_product(n, u[h:], v)
        m = len(lo) - h
        return lo[:h] + [(x + y) % n for x, y in zip(lo[h:], hi)] + (hi[m:] if m <= len(hi) else lo[h + len(hi):])
    word = int.from_bytes
    a = word(b"".join([c.to_bytes(k, "little") for c in u]), "little")
    b = a if u is v or u == v else word(b"".join([c.to_bytes(k, "little") for c in v]), "little")
    size = k * (len(u) + len(v) - 1)
    from _sage_poly import _long_product
    r = _long_product(a, b).to_bytes(size, "little")
    return [word(r[i:i + k], "little") % n for i in range(0, size, k)]


def _from_words(ring, words):
    """A Polynomial_ff over GF(p) holding the engine's words (trimmed): its
    coefficient objects are made on first use."""
    f = Polynomial_ff.__new__(Polynomial_ff)
    f._ring = ring
    f._raw = words
    return f


def Mod(a, n, parent=None):
    """a modulo n.

    EXAMPLES::

        sage: Mod(23, 5), mod(-1, 7), mod(1/3, 7)
        (3, 6, 5)
    """
    if type(n) is int and n > 0 and type(a) is int and parent is None:
        return (_RINGS.get(("Z", n)) or IntegerModRing(n))(a)
    if _is_expression(n):
        given, n = n, _whole(n)
        if n < 0 and not _is_proved(given):
            raise NotImplementedError("a negative modulus that only a double shows is not available here")
    if n < 0:
        n = -n
    n = _whole(n)
    if n == 0:
        return a
    if parent is not None and not isinstance(parent, IntegerModRing_):
        raise TypeError("Mod: parent must be a residue ring or prime finite field")
    R = IntegerModRing(n) if parent is None else parent
    return R(0 if a is None else a)


mod = Mod


# ------------------------------------------------------------------ number theory helpers

def _order_mod(a, n):
    """The multiplicative order of a unit a modulo n."""
    phi = int(_sa().euler_phi(n))
    o = phi
    for p, e in _factor_int(phi):
        for _ in range(e):
            if pow(a, o // p, n) == 1:
                o //= p
            else:
                break
    return o


# In the units modulo an odd prime of at most _RHO_MODULUS_BITS bits (the
# engine's Montgomery limit), a subgroup of prime order >= _RHO_FROM goes to
# sagebrush.nf.dlog (index calculus or Pollard's rho) instead of _bsgs, which
# would build a table of sqrt(order) entries.  Below _RHO_FROM that table has
# at most 2^14 entries and _bsgs takes a few milliseconds, about the cost of
# an engine call.
_RHO_FROM = 1 << 28
_RHO_MODULUS_BITS = 1024


def _rho_applies(q, n):
    """Whether the engine searches a subgroup of prime order q of the units
    modulo the prime n (n's primality is the caller's to know)."""
    return q >= _RHO_FROM and n % 2 == 1 and n.bit_length() <= _RHO_MODULUS_BITS


def _rho_digit(g, h, q, n):
    """The d in [0, q) with g^d = h modulo the odd prime n, for g of prime
    order q (_rho_applies(q, n); the caller has checked the order), by the
    engine; None if h is not a power of g.  (The units modulo a prime are
    cyclic, so the powers of g are the h with h^q = 1.)

    EXAMPLES::

        sage: from _sage_ff import _rho_digit  # sagebrush only
        sage: q = 1000000000061; p = 2 * q + 1
        sage: _rho_digit(4, pow(4, 987654321, p), q, p), _rho_digit(4, p - 1, q, p)
        (987654321, None)
    """
    if pow(h, q, n) != 1:
        return None
    from _sagebrush_lib import nf as _nf
    try:
        return _nf.dlog(h, g, n, q)
    except ValueError as e:
        # (everything the engine refuses was checked before the call: this
        # is its own failure, which a caller's "no logarithm" must not hide)
        raise RuntimeError(str(e)) from None


def _dlog(a, b, mod_n, order, mul, one, prime_modulus=False):
    """k in [0, order) with b^k = a (Pohlig-Hellman with baby-step giant-step
    on the prime-power parts), for a group given by mul; None if none.  With
    prime_modulus (a, b and one integers modulo the prime mod_n, mul their
    product), a part of large prime order is the engine's (_rho_digit)."""
    def power(x, e):
        r = one
        while e:
            if e & 1:
                r = mul(r, x)
            x = mul(x, x)
            e >>= 1
        return r
    res, mods = [], []
    for p, e in _factor_int(order):
        pe = p ** e
        g = power(b, order // pe)
        h = power(a, order // pe)
        # solve g^x = h in a group of order p^e, digit by digit
        gamma = power(g, p ** (e - 1))
        # (the engine needs gamma of order p.  A base that is no unit, 0
        # modulo a prime, has none, and the table answers for it)
        rho = prime_modulus and _rho_applies(p, mod_n) and gamma != one and power(gamma, p) == one
        x = 0
        for k in range(e):
            hk = power(mul(power(_inv_by_power(g, pe, power), x), h), p ** (e - 1 - k))
            if rho:
                d = _rho_digit(gamma, hk, p, mod_n)
            else:
                d = _bsgs(gamma, hk, p, mul, one, power)
            if d is None:
                return None
            x += d * p ** k
        res.append(x)
        mods.append(pe)
    k = 0
    M = 1
    for r, m_ in zip(res, mods):
        # CRT
        t = (r - k) * pow(M, -1, m_) % m_
        k += M * t
        M *= m_
    return k % order if power(b, k % order) == a else None


def _inv_by_power(g, order, power):
    return power(g, order - 1)


def _bsgs(g, h, n, mul, one, power):
    """d in [0, n) with g^d = h."""
    m = _m.isqrt(n) + 1
    table = {}
    x = one
    for j in range(m):
        table.setdefault(_key(x), j)
        x = mul(x, g)
    ginv_m = power(g, (n - 1) * m % n) if n > 1 else one
    y = h
    for i in range(m + 1):
        k = _key(y)
        if k in table:
            d = (i * m + table[k]) % n
            return d
        y = mul(y, ginv_m)
    return None


def _key(x):
    return x if isinstance(x, int) else getattr(x, "_c", x)


def _sqrt_mod_prime(a, p):
    """The square roots of a modulo the prime p (sorted)."""
    a %= p
    if a == 0:
        return [0]
    if p == 2:
        return [a]
    if pow(a, (p - 1) // 2, p) != 1:
        return []
    if p % 4 == 3:
        r = pow(a, (p + 1) // 4, p)
    else:
        q, s = p - 1, 0
        while q % 2 == 0:
            q //= 2
            s += 1
        z = 2
        while pow(z, (p - 1) // 2, p) != p - 1:
            z += 1
        m_, c, t, r = s, pow(z, q, p), pow(a, q, p), pow(a, (q + 1) // 2, p)
        while t != 1:
            i, t2 = 0, t
            while t2 != 1:
                t2 = t2 * t2 % p
                i += 1
            b = pow(c, 1 << (m_ - i - 1), p)
            m_, c, t, r = i, b * b % p, t * b * b % p, r * b % p
    return sorted({r, p - r})


def _ff_roots():
    """The rarely used roots, logarithms and factoring of this module,
    imported on first use (_sage_ff_roots) to keep this import small."""
    import _sage_ff_roots
    return _sage_ff_roots


def _guard_residue_list(count, n, what, degree=1):
    """Admit a result and its working copies against the process heap."""
    import _capacity
    import _memguard
    cap = _capacity.heap_figure() // 4
    entry = 150 + 2 * n.bit_length() // 5
    if degree > 1:
        entry += 300 + 32 * degree
    need = count * entry
    if need > cap:
        raise _memguard.memory_guard(what, need, cap, "this result")




def _check_residue_list(n, count, what):
    from _sage_matrix import _allocation_allowance, _check_allocation
    # Include Python objects, their integer digits, and working lists.
    need = count * (128 + 2 * ((n.bit_length() + 7) // 8))
    _check_allocation(what, need, _allocation_allowance(), "one list")


def primitive_root(n, check=True):
    """A primitive root modulo n (n = 1, 2, 4, p^k or 2 p^k), as Sage
    chooses it: the least one modulo p^k; for 2 p^k that one if odd, else
    plus p^k.

    EXAMPLES::

        sage: primitive_root(23), primitive_root(18), primitive_root(2), primitive_root(40487^2)
        (5, 11, 1, 10)
    """
    n = abs(int(_Integer(n)))
    if n in (1, 2):
        return _Integer(n - 1 if n == 2 else 0)
    if n == 4:
        return _Integer(3)
    f = _factor_int(n) if n else []
    odd = [(p, e) for p, e in f if p != 2]
    twos = [e for p, e in f if p == 2]
    if len(odd) != 1 or (twos and twos[0] > 1):
        if not check:
            from _sage_numfun import PariError
            detail = "n = %d" % n if n else "argument = 0"
            raise PariError("domain error in znprimroot: " + detail)
        raise ValueError("no primitive root")
    p, e = odd[0]
    pk = p ** e
    phi = pk // p * (p - 1)
    ps = [r for r, _ in _factor_int(phi)]
    for g in range(2, pk):
        if g % p and all(pow(g, phi // r, pk) != 1 for r in ps):
            break
    if twos:
        g = g if g % 2 else g + pk
    return _Integer(g)


_ASCII_SPACE = " \t\n\v\f\r"


def _mod_int_str(x):
    """x, a string for Integers(n) to read as ZZ reads it, refused (Sage's
    TypeError) where Sage's residue conversion is stricter than ZZ: a
    non-ASCII space anywhere ('1\\xa02'), a space inside a radix prefix
    ('0 x10') and a sign after one ('0x-10')."""
    bad = any(c.isspace() and c not in _ASCII_SPACE for c in x)
    t = x.strip(_ASCII_SPACE)
    if t[:1] in ("+", "-"):
        t = t[1:].lstrip(_ASCII_SPACE)
    if t[:1] == "0" and len(t) > 1:
        u = t[1:].lstrip(_ASCII_SPACE)
        if u[:1] in ("x", "X", "b", "B", "o", "O"):
            bad = bad or len(u) < len(t) - 1 or u[1:].lstrip(_ASCII_SPACE)[:1] in ("+", "-")
    if bad:
        raise TypeError("unable to convert %r to an integer" % (x,))
    return x


# ------------------------------------------------------------------ polynomials over F_p (ints)

# The largest decimal exponent a polynomial string's literal may carry (1e-1000000: a
# denominator of about 3.3 million bits, 415 KB).
_DEC_EXP_MAX = 10**6


def _implied_products(x, toks, known):
    """The tokens of the string x with a * between a number or a closing parenthesis and one of the known names: 2x is
    2*x, (x+1)x is x^2+x (as Sage reads a polynomial's own string; (x+1)(x+2) is no product there, and 2e no number)."""
    import re
    out, last = [], None  # (the last token that is no space)
    for kind, t in toks:
        m = re.fullmatch(r"((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([^\W\d]\w*)", t) if kind == "num" and not t.isdigit() else None
        if m and m.group(2) in known and m.group(2)[0] not in "eE":
            out += [("num", m.group(1)), ("op", "*")]
            kind, t = "name", m.group(2)
        elif kind == "name" and t in known and last and (last[0] == "num" or last[1] == ")" or last[1] in known):
            out.append(("op", "*"))
        elif t == "(" and last and (last[0] != "op" or last[1] == ")"):
            raise (TypeError if last[0] == "name" else SyntaxError)("unable to convert %r: a value is no function" % (x,))
        elif t == "%" or t == "/" and out and out[-1] == ("op", "/"):
            raise SyntaxError("unable to convert %r: no // and %% in the string of a polynomial" % (x,))  # (as Sage)
        out.append((kind, t))
        if kind != "sp":
            last = kind, t
    return out


def _eval_str(x, name, gen, const, names=None, decimals=False, modn=False, python=False, implied=False, fractions=False, negative=False):
    """Evaluate a string in the generator `name`, with its integer literals
    made constants of the target ring by `const` (exponents excepted): plain
    eval returned Python ints and floats for '5' and '1/2' (the second
    review's R2-POL-F4).  A small tokenizer of its own: the browser runtime
    has no tokenize module (Astra's review).  `names` adds other names (the
    base field's generator); `name` wins over them when they share one.
    With `modn` the values are _ModnTerm's, exponents too; with `python`
    1_000 and 0x10 are numbers too, as Python writes them.  With `implied` a
    number before a name multiplies it, and no value is called; with
    `fractions` a quotient stays one; with `negative` x^-1 is a quotient too.

    EXAMPLES::

        sage: R = QQ['x']; R('3x^2 + 1/2x'), R('2 x'), RR['x']('2.5x'), QQ['s']['t']('2s*t'), GF(9, 'a')['x']('a*x + 1')
        (3*x^2 + 1/2*x, 2*x, 2.50000000000000*x, 2*s*t, a*x + 1)
        sage: for t in ('(x+1)(x+2)', 'x(x+1)', '2(x+1)', '2y'):
        ....:     try: R(t)
        ....:     except (SyntaxError, TypeError) as e: print(type(e).__name__)
        SyntaxError
        TypeError
        SyntaxError
        TypeError
    """
    src = x.replace("^", "**")
    toks = []  # (kind, text): "num", "name", "op", "sp"
    k = 0
    while k < len(src):
        ch = src[k]
        if ch.isspace():
            toks.append(("sp", ch))
            k += 1
        elif ch.isdigit() or (ch == "." and k + 1 < len(src) and src[k + 1].isdigit()):
            m = k
            while m < len(src) and (src[m].isalnum() or src[m] in "._" or
                                    (src[m] in "+-" and src[m - 1] in "eE" and not src[k:m].lower().startswith("0x"))):
                # (a decimal exponent's sign is the literal's: 1e-3)
                m += 1
            toks.append(("num", src[k:m]))
            k = m
        elif ch.isalpha() or ch == "_":
            m = k
            while m < len(src) and (src[m].isalnum() or src[m] == "_"):
                m += 1
            toks.append(("name", src[k:m]))
            k = m
        elif src.startswith("**", k):
            toks.append(("op", "**"))
            k += 2
        else:
            toks.append(("op", ch))
            k += 1
    if implied:
        toks = _implied_products(x, toks, {name, *(names or ())})

    def dec(t):
        # (a decimal literal, '0.1' or '1e23', as Sage reads one in a
        # polynomial string: its 53-bit value, then the simplest rational
        # rounding to it, so 1e23 is 99999999999999991611392 and 0.1 is 1/10
        # (Codex's final round on #11295). A decimal exponent past
        # _DEC_EXP_MAX is refused before any number is made: 1e-999999999
        # built a 3.3-Gbit power (ENGINE review))
        import re
        m = re.fullmatch(r"(\d*\.?\d*)(?:[eE]([+-]?\d+))?", t)
        if m is None or not any(ch.isdigit() for ch in m.group(1)):
            raise TypeError("unable to convert %r: %r is not a number" % (x, t))
        if m.group(2) is not None and len(m.group(2).lstrip("+-")) > 12 or (
                m.group(2) is not None and abs(int(m.group(2))) > _DEC_EXP_MAX):
            import _memguard
            raise _memguard.memory_guard("Reading the decimal %s exactly" % t[:40], 1 << 40,
                                         _DEC_EXP_MAX // 2, "a decimal in a polynomial string", fixed=True)
        S = _sa()
        if decimals == "real":
            return S.RR(t)  # (over SR)
        if decimals == "exact":
            # (over RealField(100): 0.1 and 1.5e30 as written, for the base to round)
            from fractions import Fraction
            return S.QQ(Fraction(t))
        return S.QQ(S.RR(t))

    def plain(t):
        # (Python's other literals: 0x10 is an int, 1_0.5 is '10.5'; any other t is itself)
        if python and (t[0] == "0" and t[1:2].isalpha() or "_" in t):
            try:
                return int(t, 0)
            except ValueError:
                pass
            try:
                float(t)
                return t.replace("_", "")
            except ValueError:
                pass
        return t

    def lit(t):
        # (a literal's value, as Sage reads it: '001' is 1 (Codex's review of
        # #11295); an integer is a Python int, which every constant maker
        # takes; a decimal where the caller reads decimals (over a number
        # field, as Sage), else Sage's TypeError (QQ['x']('x+0.25'))
        if t.isdigit():
            return int(t)
        t = plain(t)
        if type(t) is int:
            return t
        if decimals:
            return dec(t)
        raise TypeError("unable to convert %r: %r is not an integer" % (x, t))

    def rat(t):
        # (an exponent's literal: a rational, so that 4/2 is exact; a decimal
        # one as above, so that x^2.0 is x^2 and x^1e1 is x^10, as Sage)
        if t.isdigit():
            return _sa().Rational(int(t))
        t = plain(t)
        return _sa().Rational(t) if type(t) is int else dec(t)

    def conv(kind, t, exponent):
        if kind != "num":
            return t
        return "__r(%r)" % t if exponent else "__c(__q(%r))" % t

    n = len(toks)

    def group_end(j):
        depth, k = 0, j
        while k < n:
            if toks[k][1] == "(":
                depth += 1
            elif toks[k][1] == ")":
                depth -= 1
                if depth == 0:
                    return k
            k += 1
        return n - 1

    def exponent(j):
        # (the operand of **: unary signs, a number, a name or a parenthesized
        # group, then any further ** to its right, as Python and Sage bind
        # them: 2^-2^2 is 2^(-(2^2)), 1/16 (Codex's final round on #11295))
        pre = []
        while j < n and (toks[j][0] == "sp" or toks[j][1] in ("+", "-")):
            pre.append(toks[j][1])
            j += 1
        if j >= n:
            raise SyntaxError("unable to convert %r: an exponent is missing" % (x,))
        k = group_end(j) if toks[j][1] == "(" else j
        text = "".join(pre) + "".join(conv(kd, tt, True) for kd, tt in toks[j:k + 1])
        j = k + 1
        k = j
        while k < n and toks[k][0] == "sp":
            k += 1
        if k < n and toks[k][1] == "**":
            t2, j = exponent(k + 1)
            text = "%s**(%s)" % (text, t2)
        return text, j

    def pop_atom(out):
        # (the left operand of **: a number, a name or an earlier power, or a
        # parenthesized group, with a function name before it)
        while out and out[-1].isspace():
            out.pop()
        if not out:
            raise SyntaxError("unable to convert %r: a power has no base" % (x,))
        if out[-1] != ")":
            return out.pop()
        depth, parts = 0, []
        while out:
            u = out.pop()
            parts.append(u)
            if u == ")":
                depth += 1
            elif u == "(":
                depth -= 1
                if depth == 0:
                    break
        if out and (out[-1][:1].isalpha() or out[-1][:1] == "_"):
            parts.append(out.pop())
        return "".join(reversed(parts))

    # a power x^e is __p(x, e), its exponent computed exactly with its literals
    # as rationals: x^(4/2) is x^2 and 2^(1/10+2/10-3/10) is 1, as Sage; a
    # fractional exponent is an exact root of a constant (4^(1/2) is 2 and
    # GF(7)'s 1^(1/2) is 1) or Sage's refusal (the correctness review; Codex's reviews
    # of #11295)
    out = []
    i = 0
    while i < n:
        kind, t = toks[i]
        if kind == "op" and t == "**":
            base = pop_atom(out)
            e, i = exponent(i + 1)
            out.append("__p(%s, %s)" % (base, e))
            continue
        out.append(conv(kind, t, False))
        i += 1

    def degree(b):
        if isinstance(b, int) or getattr(b, "degree", None) is None:
            return None
        try:
            return b.degree()
        except Exception:
            return None

    def power(b, v):
        if isinstance(v, _F) and v.denominator == 1:
            v = int(v.numerator)
        d = degree(b)
        if isinstance(v, int):
            if v < 0 and d is not None and d > 0 and not negative:
                # (Sage's TypeError: x^-1 is not in the polynomial ring)
                raise TypeError("unable to convert %r: a negative power of a polynomial" % (x,))
            return b ** int(v)
        if not isinstance(v, _F):
            raise TypeError("unable to convert %r: the exponent %r is not a number" % (x, v))
        if d is not None and d > 0:
            # (no such power in the ring: Sage's ValueError for QQ['x'] and
            # ZZ['x']'s x^(3/2), its TypeError over a number field)
            raise (TypeError if decimals else ValueError)("unable to convert %r: the exponent %s is not an integer" % (x, v))
        if d is not None and d <= 0 and hasattr(b, "__getitem__"):
            # (a constant polynomial: its coefficient's root, GF(7)'s 4^(1/2) is 2)
            b = b[0]
        if b == 1:
            return b
        root = getattr(b, "nth_root", None)
        if root is not None:
            try:
                r = root(int(v.denominator))
            except NotImplementedError:
                # (a square root with two roots: the one sqrt() gives, as Sage's
                # GF(7) 4^(1/2) is 2)
                r = None
                if v.denominator == 2 and hasattr(b, "sqrt"):
                    try:
                        r = b.sqrt()
                    except (ValueError, ArithmeticError, TypeError, NotImplementedError):
                        r = None
                    if r is not None and getattr(r, "parent", None) is not None and getattr(b, "parent", None) is not None and r.parent() is not b.parent():
                        r = None
            except (ValueError, ArithmeticError, TypeError):
                r = None
            if r is not None:
                return r ** int(v.numerator)
        raise TypeError("unable to convert %r: %s has no exact power %s" % (x, b, v))

    env = dict(names or {})
    env.update({name: gen, "__c": const, "__q": lit, "__r": rat, "__p": power, "__builtins__": {}})
    if modn:
        env.update({"__r": lambda t: const(lit(t), True), "__p": lambda b, e: b ** e})
    elif python and ("//" in x or "%" in x or python == "/" and "/" in x):
        # (7//2 and 7%4 are 3, of integers; const(7)//const(2) is 7/2 over a field)
        def whole(t):
            v = rat(t)
            return v if set(".eE") & set(t) and t[:2] not in ("0x", "0X") else _Whole(int(v), _sa().Rational)

        def raised(b, e):
            e = e._out() if type(e) is _Whole else e
            if type(b) is _Whole and e.denominator == 1 and e >= 0:
                return b ** int(e)
            return power(b._out() if type(b) is _Whole else b, e)
        env.update({"__c": lambda c: _Whole(c, const) if type(c) is int else const(c), "__r": whole, "__p": raised})
    r = eval("".join(out), env)
    if type(r) is _Whole:
        r = r._out()
    if type(r).__name__ == "FractionFieldElement" and not fractions:
        # (an exact quotient is the polynomial, as Sage reads it:
        # '(x^2-1)/(x-1)' is x + 1; another quotient is refused (Codex's
        # review of #11295))
        den = r._den
        if getattr(den, "degree", lambda: 1)() != 0:
            raise TypeError("unable to convert %r: not a polynomial" % (x,))
        return r._num if den == 1 else r._num * (1 / den[0])
    return r


class _Whole:
    """An integer met while a string with // or % is read: + - * // % of two are the integers', any other
    operation is that of const(v), and in a field of fractions 0/5 is 0 over GF(5) too.

    EXAMPLES::

        sage: R = QQ['x,y']; R('7//2*x + 7%4'), R('-7//2'), R('x^(7//2)'), R('7/2*x//1'), GF(5)['x,y']('100//3')
        (3*x + 3, -4, x^3, 7/2*x, -2)
        sage: F = Frac(ZZ['x,y']); F('x/2//y'), F('x//2'), F('+7//2/x')
        (x/(2*y), 0, 3/x)
    """

    __slots__ = ("_v", "_const")

    def __init__(self, v, const):
        self._v, self._const = v, const

    def _out(self):
        return self._const(self._v)

    def __neg__(self):
        return _Whole(-self._v, self._const)

    def __pos__(self):
        return self

    def __pow__(self, e):
        e = e._out() if type(e) is _Whole else e
        if e.denominator != 1 or e < 0:
            return self._out() ** e
        return _Whole(self._v ** int(e), self._const)

    def _operator(op, whole=True):
        def left(self, o):
            if type(o) is not _Whole:
                return op(self._out(), o)
            if whole:
                return _Whole(op(self._v, o._v), self._const)
            a, b = self._out(), o._out()
            if type(a).__name__ == "MFraction" and o._v:
                q = _F(self._v, o._v)
                a, b = self._const(q.numerator), self._const(q.denominator)
            return op(a, b)
        return left, lambda self, o: op(o, self._out())

    import operator as _o
    __add__, __radd__ = _operator(_o.add)
    __sub__, __rsub__ = _operator(_o.sub)
    __mul__, __rmul__ = _operator(_o.mul)
    __floordiv__, __rfloordiv__ = _operator(_o.floordiv)
    __mod__, __rmod__ = _operator(_o.mod)
    __truediv__, __rtruediv__ = _operator(_o.truediv, False)
    del _o, _operator


class _ModnTerm:
    """A value met while a string is read over Zmod(n), n composite, where
    polynomials have no fractions: an integer (an int), a quotient of integers
    (a Fraction, also when it is whole) or a polynomial over Zmod(n).

    As in Sage, a polynomial takes an integer beside it but no quotient, and
    is divided only by an integer invertible modulo n::

        sage: R = Zmod(8)['s']; R('s/3'), R('4/2'), R('1/2 + 1/2'), R('3^-1'), R('(s + 1)^(4/2)/3')
        (3*s, 2, 1, 3, 3*s^2 + 6*s + 3)
        sage: for t in ('s + 1/3', '4/2*s', 's/s', '2*s/2', 's/2 - s/2', '1/2', '2^(4/2)*s', 'None'):
        ....:     try: R(t)
        ....:     except (TypeError, ZeroDivisionError) as e: print(type(e).__name__)
        TypeError
        TypeError
        TypeError
        ZeroDivisionError
        ZeroDivisionError
        ZeroDivisionError
        TypeError
        TypeError
    """

    __slots__ = ("_R", "_v")
    _exact = False  # (_ModnExact: numbers are not taken modulo n)

    def __init__(self, R, v):
        self._R, self._v = R, v

    def _pair(self, o):
        if not isinstance(o, _ModnTerm):
            raise TypeError("no operation of a polynomial with %r" % (o,))
        a, b = self._v, o._v
        if isinstance(a, (int, _F)) and isinstance(b, (int, _F)):
            return a, b
        if isinstance(a, _F) or isinstance(b, _F):
            raise TypeError("no common parent for a rational number and an element of %r" % (self._R,))
        return self._R(a), self._R(b)

    def __add__(self, o):
        a, b = self._pair(o)
        return type(self)(self._R, a + b)

    def __sub__(self, o):
        a, b = self._pair(o)
        return type(self)(self._R, a - b)

    def __mul__(self, o):
        a, b = self._pair(o)
        return type(self)(self._R, a * b)

    def __truediv__(self, o):
        a, b = self._pair(o)
        if isinstance(a, (int, _F)):
            return type(self)(self._R, _F(a) / b)
        if not isinstance(o._v, int):
            raise TypeError("%r has no fraction field" % (self._R,))
        return type(self)(self._R, a * self._R._base(_F(1, o._v)))

    def __floordiv__(self, o):
        raise SyntaxError("unable to read // or % in a polynomial")

    __mod__ = __floordiv__

    def __neg__(self):
        return type(self)(self._R, -self._v)

    def __pos__(self):
        return self

    def __eq__(self, o):
        if isinstance(o, _ModnTerm) and isinstance(self._v, (int, _F)) != isinstance(o._v, (int, _F)) and (
                isinstance(self._v, _F) or isinstance(o._v, _F)):
            return False  # (a quotient of integers is no polynomial)
        a, b = self._pair(o)
        return a == b

    __hash__ = None

    def __lt__(self, o):
        a, b = self._pair(o)
        return a < b

    def __le__(self, o):
        a, b = self._pair(o)
        return a <= b

    def __gt__(self, o):
        a, b = self._pair(o)
        return a > b

    def __ge__(self, o):
        a, b = self._pair(o)
        return a >= b

    def __pow__(self, e):
        a, R = self._v, self._R
        n = e._v if isinstance(e, _ModnTerm) else None
        if not isinstance(n, (int, _F)):
            raise TypeError("the exponent of a power must be a number")
        k = int(n) if n == int(n) else None
        if not isinstance(a, (int, _F)):
            small = R._base._n.bit_length() <= 64
            if k is not None and -1 << 63 <= k < 0 and not a and small:
                return self  # (as Sage: 0^-1 is 0 there)
            if k is not None and k < -1 << 63 and a.degree() <= 0 and small:
                # (past a machine integer Sage inverts a constant, and finds no inverse of 0)
                return type(self)(R, R(R._base(_F(1, int(a[0].lift()) if a else 0)) ** -k))
            if k is None or k < 0:
                raise TypeError("no power %s of a polynomial over %r" % (n, R._base))
            return type(self)(R, a ** k)
        if k is None:
            # (an exact root, or none: 4^(1/2) is 2)
            q = _sa().QQ(a)
            if q < 0:
                raise TypeError("%s has no exact power %s" % (a, n))
            try:
                a, k = _F(q.nth_root(n.denominator)), n.numerator
            except ValueError:
                raise TypeError("%s has no exact power %s" % (a, n)) from None
        if a == 0 and k < 0:
            raise ZeroDivisionError("rational division by zero")
        a = _F(a) if k < 0 or isinstance(n, _F) else a
        bits = abs(k) * max(int(a.numerator).bit_length(), int(a.denominator).bit_length())
        if self._exact and bits > 1 << 28 and abs(a) != 1:
            import _memguard
            raise _memguard.memory_guard("Comparing the power %s^%s exactly" % (str(a)[:20], str(k)[:20]), bits // 8, 1 << 25,
                                         "a number in a comparison", fixed=True)
        if not self._exact and bits > 1 << 22 and abs(a) != 1:
            # (too large to write out: its residue, which divides nothing)
            return type(self)(R, R(R._base(_F(1) / a if k < 0 else a) ** abs(k)))
        return type(self)(R, a ** k)


class _ModnExact(_ModnTerm):
    """A value on one side of a comparison: its numbers stay exact (examples: _comparison_modn)."""

    __slots__ = ()
    _exact = True


class _FieldExact(_ModnExact):
    """The same over a field, where a quotient of polynomials is one too (a
    fraction, and beside one a rational number is an element of the field),
    and in characteristic 0 a rational number is a constant.

    EXAMPLES::

        sage: R = GF(5)['x']; R('1/x == 1/x'), R('x^-1*x == 1'), R('1/x < 1'), R('1/2 == 3')
        (1, 1, 1, 0)
        sage: AA['x']('x^2 == x*x'), QQbar['x']('x/2 == 1/2*x'), GF(9, 'a')['x']('x^2.0 == x*x')
        (1, 1, 1)
    """

    __slots__ = ()

    def _pair(self, o):
        if not isinstance(o, _ModnTerm):
            raise TypeError("no operation of a polynomial with %r" % (o,))
        a, b = self._v, o._v
        if isinstance(a, (int, _F)) and isinstance(b, (int, _F)):
            return a, b
        B = self._R._base
        if (isinstance(a, _F) or isinstance(b, _F)) and B.characteristic() and not any(type(v).__name__ == "FractionFieldElement" for v in (a, b)):
            raise TypeError("no common parent for a rational number and an element of %r" % (self._R,))
        return tuple(self._R(B(v)) if isinstance(v, (int, _F)) else v for v in (a, b))

    def __truediv__(self, o):
        B = self._R._base
        if isinstance(o, _ModnTerm) and type(o._v) is int and isinstance(self._v, Polynomial_ff):
            return type(self)(self._R, self._v * B(_F(1, o._v)))  # (a polynomial still)
        a, b = self._pair(o)
        if isinstance(a, (int, _F)):
            return type(self)(self._R, _F(a) / b)
        if isinstance(B, FiniteField_ext) and isinstance(a, Polynomial_ff) and isinstance(b, Polynomial_ff) and a.degree() <= 0 == b.degree():
            return type(self)(self._R, self._R(a[0] / b[0]))  # (1/a is an element of the field)
        return type(self)(self._R, a / b)

    def __eq__(self, o):
        try:
            a, b = self._pair(o)
        except TypeError:
            return False  # (in characteristic p a quotient of integers is no polynomial)
        return a == b

    __hash__ = None

    def __pow__(self, e):
        a, n = self._v, e._v if isinstance(e, _ModnTerm) else None
        if isinstance(a, (int, _F)) or not isinstance(n, (int, _F)):
            return _ModnExact.__pow__(self, e)
        if n != int(n):
            raise TypeError("no power %s of a polynomial over %r" % (n, self._R._base))
        n = int(n)
        if n < 0 and not a and _is_ff_base(self._R._base):
            return self  # (as Sage: 0^-1 is 0 for a polynomial over GF(q))
        return type(self)(self._R, a ** n if n >= 0 else self._R.one() / a ** -n)


class _FieldTerm(_FieldExact):
    """A value met while a string is read over a finite field, or over
    polynomials with coefficients in one: as Sage, a rational number (1/2,
    4/2, 2^-1) is no factor and no term beside a polynomial, and a
    polynomial is divided by an integer.

    EXAMPLES::

        sage: R = GF(5)['x']; R('x/2'), R('1/2'), R('x/2x'), R('x^-1*x'), GF(5)['s']['x']('s*x/2')
        (3*x, 3, 3*x^2, 1, 3*s*x)
        sage: for t in ('1/2x', '(1/2)*x', '4/2x', '2^-1x', 'x + 1/2'):
        ....:     try: R(t)
        ....:     except TypeError as e: print(type(e).__name__)
        TypeError
        TypeError
        TypeError
        TypeError
        TypeError
    """

    __slots__ = ()
    _exact = False

    def __truediv__(self, o):
        if isinstance(o, _ModnTerm) and type(o._v) is int and not isinstance(self._v, (int, _F)):
            return type(self)(self._R, self._v * _residue(_F(1, o._v), self._R))
        return _FieldExact.__truediv__(self, o)


class _NestedTerm(_FieldTerm):
    """The same over a ring A of polynomials over a finite field, each value in its own ring, A or A[x], as Sage's.

    Where A has one variable, a polynomial in x divided by an integer is over the fractions of A, and these are a field
    of characteristic p: a rational number beside one of its elements, or of a polynomial over it, is one too.  An
    element of A divided by an integer stays in A, and so does every coefficient where A has several variables.

    EXAMPLES::

        sage: R = GF(5)['s']['x']; R('x/2 + 1/3'), R('1/2*(x/2)'), R('(x/2 + 1/3)^2*s'), R('x/2 - 4/2'), R('x*x^-1/2 + 1/3')
        (3*x + 2, 4*x, 4*s*x^2 + 2*s*x + 4*s, 3*x + 3, 0)
        sage: for T, t in ((R, 'x + 1/3'), (R, 's/2 + 1/3'), (GF(5)['s,t']['x'], 'x/2 + 1/3'), (R, 'x/2 + 1/5'), (R, 'x/5')):
        ....:     try: T(t)
        ....:     except (TypeError, ZeroDivisionError) as e: print(type(e).__name__)
        TypeError
        TypeError
        TypeError
        ZeroDivisionError
        ZeroDivisionError
    """

    __slots__ = ()

    def _pair(self, o):
        if not isinstance(o, _ModnTerm):
            raise TypeError("no operation of a polynomial with %r" % (o,))
        a, b = self._v, o._v
        number = [isinstance(v, (int, _F)) for v in (a, b)]
        if number[0] == number[1]:
            return a, b
        q, v = (a, b) if number[0] else (b, a)
        P = v.parent()
        if isinstance(q, _F) and not (type(v).__name__ in ("FractionFieldElement", "MFraction") or getattr(P, "_field", False)):
            raise TypeError("no common parent for a rational number and an element of %r" % (P,))
        q = P(_residue(_F(q), self._R))
        return (q, v) if number[0] else (v, q)

    def __truediv__(self, o):
        R, v = self._R, self._v
        if isinstance(o, _ModnTerm) and type(o._v) is int and not isinstance(v, (int, _F)):
            v = v * _residue(_F(1, o._v), R)
            if v.parent() == R and hasattr(R._inner, "gen") and R._inner.ngens() == 1:
                from _sage_tower import ring
                v = ring(R._base.fraction_field(), R._name)(v)
            return type(self)(R, v)
        a, b = self._pair(o)
        return type(self)(R, (_F(a) if isinstance(a, int) else a) / b)

    def __pow__(self, e):
        a, n = self._v, e._v if isinstance(e, _ModnTerm) else None
        if isinstance(a, (int, _F)) or not isinstance(n, (int, _F)) or n != int(n) or n >= 0:
            return _FieldTerm.__pow__(self, e)
        return type(self)(self._R, a.parent()(1) / a ** -int(n))


def _residue(q, R):
    """The integer that the rational number q is modulo R's characteristic, or q itself in characteristic 0."""
    p = int(R.characteristic())
    if not p:
        return _sa().QQ(q)
    if q.denominator % p == 0:
        raise ZeroDivisionError("inverse of Mod(0, %d) does not exist" % p)
    return q.numerator * pow(q.denominator, -1, p) % p


def _eval_str_field(x, R, names):
    """The string x in the polynomial ring R over a finite field, or over
    polynomials with coefficients in one (examples: _FieldTerm, _NestedTerm)."""
    nested = type(R).__name__ == "_TowerRing"
    kind = _NestedTerm if nested else _FieldTerm

    def const(n, exponent=False):
        if not exponent and not isinstance(n, int):
            raise TypeError("unable to convert %r to an element of %r" % (x, R))
        return kind(R, int(n) if isinstance(n, int) else _F(n))
    B = R.base_ring()
    while hasattr(B, "ngens") and not isinstance(B, (FiniteField_ext, IntegerModRing_)) and B.base_ring() is not B:
        B = B.base_ring()
    r = _eval_str(x, R._name, kind(R, R.gen()), const, {k: kind(R, v if nested else R(v)) for k, v in (names or {}).items()},
                  decimals=isinstance(B, FiniteField_ext), modn=True, implied=True)  # (x^2.0 is x^2 over GF(p^n))
    if isinstance(r, bool):
        return R(int(r))
    if not isinstance(r, _ModnTerm):
        raise (TypeError if r is None else SyntaxError)("unable to convert %r to an element of %r" % (x, R))
    if isinstance(r._v, (int, _F)):
        return R(_residue(_F(r._v), R))
    try:
        return R(r._v)
    except ValueError:
        if isinstance(R._base, IntegerModRing_):
            raise
        raise TypeError("unable to convert %r to an element of %r" % (x, R)) from None


def _python_words(x):
    """Whether the string x has a word of Python's that is no part of an expression in a ring."""
    import re
    return re.search(r"(?<![\w.])(and|or|not|True|False|None|if|else|in|is|lambda|for)(?!\w)", x) is not None


def _eval_str_modn(x, R):
    """The string x in the polynomial ring R over Zmod(n), n composite (examples: _ModnTerm)."""
    if _python_words(x):
        raise TypeError("unable to convert %r to an element of %r" % (x, R))
    r = _comparison_modn(x, R)
    if r is None:
        r = _side_modn(x, R, _ModnTerm)._v
    return R(R._base(r)) if isinstance(r, (int, _F)) else r


def _side_modn(x, R, kind):
    # (an exponent over GF(p^n) may be a decimal, x^2.0, as in Sage; one over Z/n, AA or QQbar may not)
    B, names = R._base, None
    if isinstance(B, FiniteField_ext):
        names = {B._name: kind(R, R(B.gen()))}

    def const(n, exponent=False):
        if not exponent and not isinstance(n, int):
            raise TypeError("unable to convert %r to an element of %r" % (x, R))
        return kind(R, int(n) if isinstance(n, int) else _F(n))
    r = _eval_str(x.strip(), R._name, kind(R, R.gen()), const, names, decimals=names is not None, modn=True, implied=True)
    if not isinstance(r, _ModnTerm):
        raise (TypeError if r is None else SyntaxError)("unable to convert %r to an element of %r" % (x, R))
    return r


def _comparison_modn(x, R):
    """1 or 0 for a string x with a comparison, None for one without. As in
    Sage, there may be one, of two whole expressions (= is ==), and it
    compares integers and quotients of integers as such, not modulo n::

        sage: R = Zmod(8)['s']; R('8 < 7'), R('-1 == 7'), R('2^2200000 < 1'), R('s = s'), R('8*s == 0')
        (0, 0, 0, 1, 1)
        sage: GF(2)["x"]("1 < 2"), GF(5)["x"]("8 == 3"), GF(5)["x"]("x < x^2"), GF(9, "a")["x"]("a = 2*a")
        (1, 0, 1, 0)
        sage: for t in ('0 < s < 2*s', '(1 < 2)', 's*(1 < 2)', '1 <> 2'):
        ....:     try: R(t)
        ....:     except SyntaxError: print("SyntaxError")
        SyntaxError
        SyntaxError
        SyntaxError
        SyntaxError
        sage: try: R('2^(10^12) < 1')  # sagebrush only
        ....: except MemoryError: print("MemoryError")
        MemoryError
    """
    import operator
    import re
    found = list(re.finditer(r"[<>=!]+", x))
    if not found:
        return None
    ops = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge, "==": operator.eq, "=": operator.eq, "!=": operator.ne}
    i, j = found[0].span()
    if len(found) > 1 or found[0].group() not in ops or x[:i].count("(") != x[:i].count(")"):
        raise SyntaxError("unable to convert %r to an element of %r" % (x, R))
    kind = _ModnExact if isinstance(R._base, IntegerModRing_) and not R._base.is_field() else _FieldExact
    try:
        a, b = (_side_modn(t, R, kind) for t in (x[:i], x[j:]))
    except NameError as e:
        raise TypeError("unable to convert %r to an element of %r: %s" % (x, R, e)) from None
    return int(ops[found[0].group()](a, b))


def _derivative_count(args, gen, name):
    """How many derivatives f.derivative(*args) asks for, in the generator
    gen named name: x, 2 is two, x, 0 none, 2 alone two (the second review's
    R2-POL-F2: the variable and the orders were discarded)."""
    if not args:
        return 1
    k = 0
    seen = False
    for idx, a in enumerate(args):
        if isinstance(a, int) and not isinstance(a, bool):
            if a < 0:
                raise ValueError("derivative counts must be nonnegative")
            if seen:
                k += a - 1
            elif idx == 0:
                k += a  # derivative(2): the generator twice
            elif a:
                # a count with no variable just before it (x, 2, 3), as Sage
                raise ValueError("a derivative count must follow a variable")
            seen = False
        elif a is None or (isinstance(a, str) and a == name) or (not isinstance(a, str) and (a == gen or repr(a) == name)):
            k += 1
            seen = True
        else:
            raise ValueError("cannot differentiate with respect to %r" % (a,))
    return k


def _ptrim(a):
    while a and a[-1] == 0:
        a.pop()
    return a


def _pmul(a, b, p):
    if not a or not b:
        return []
    out = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                out[i + j] += x * y
    return _ptrim([c % p for c in out])


def _pdivmod(a, b, p):
    a = list(a)
    inv = pow(b[-1], -1, p)
    q = [0] * max(len(a) - len(b) + 1, 0)
    db = len(b) - 1
    for i in range(len(a) - 1, db - 1, -1):
        c = a[i] * inv % p
        if c:
            q[i - db] = c
            for j in range(db + 1):
                a[i - db + j] = (a[i - db + j] - c * b[j]) % p
    return _ptrim(q), _ptrim(a[:db])


def _pmod(a, b, p):
    return _pdivmod(a, b, p)[1]


def _ppowmod(base, e, m, p):
    """base^e mod m in F_p[x] (e >= 0), right to left: bits(e) - 1 squarings
    and popcount(e) - 1 products, nothing more (no product by 1, no square
    after the last bit), each a _pmul and a _pmod: the count that
    _sage_ffsub.pow_cost charges (astra CORR-FF2-2)."""
    b = _pmod(base, m, p)
    r = None
    while e:
        if e & 1:
            r = b if r is None else _pmod(_pmul(r, b, p), m, p)
        e >>= 1
        if e:
            b = _pmod(_pmul(b, b, p), m, p)
    return [1] if r is None else r


def _pgcd(a, b, p):
    a, b = _ptrim(list(a)), _ptrim(list(b))
    while b:
        a, b = b, _pmod(a, b, p)
    if a:
        inv = pow(a[-1], -1, p)
        a = [c * inv % p for c in a]
    return a


def _pxgcd_inverse(a, m, p):
    """a^-1 modulo m in F_p[x] (m irreducible or gcd 1)."""
    r0, r1 = list(m), _pmod(a, m, p)
    s0, s1 = [], [1]
    while r1:
        q, r = _pdivmod(r0, r1, p)
        r0, r1 = r1, r
        qs = _pmul(q, s1, p)
        n = max(len(s0), len(qs))
        s0, s1 = s1, _ptrim([((s0[i] if i < len(s0) else 0) - (qs[i] if i < len(qs) else 0)) % p for i in range(n)])
    if len(r0) != 1:
        raise ZeroDivisionError("not invertible")
    inv = pow(r0[0], -1, p)
    return [c * inv % p for c in s0]


def _is_primitive_poly(f, p, n, primes):
    """Whether x generates (F_p[x]/f)^* of order p^n - 1 (so f is irreducible
    and primitive); primes: the prime factors of p^n - 1."""
    q1 = p ** n - 1
    if _ppowmod([0, 1], q1, f, p) != [1]:
        return False
    return all(_ppowmod([0, 1], q1 // r, f, p) != [1] for r in primes)


def _is_irreducible_poly(f, p, n):
    """Whether f (monic, degree n >= 1) is irreducible over F_p (Rabin: f
    divides x^(p^n) - x, and gcd(x^(p^(n/r)) - x, f) = 1 for each prime r
    dividing n)."""
    def frob(k):
        # x^(p^k) mod f, minus x
        t = [0, 1]
        for _ in range(k):
            t = _ppowmod(t, p, f, p)
        t = t + [0] * max(0, 2 - len(t))
        t[1] = (t[1] - 1) % p
        return _ptrim(t)
    if frob(n):
        return False
    return all(_pgcd(f, frob(n // r), p) == [1] for r, _ in _factor_int(n))


_CONWAY = {}


def conway_polynomial(p, n):
    """The Conway polynomial of degree n over GF(p), computed from the
    definition (an exhaustive search: practical for small p^n).

    EXAMPLES::

        sage: conway_polynomial(5, 3), conway_polynomial(2, 10)
        (x^3 + 3*x + 3, x^10 + x^6 + x^5 + x^3 + x^2 + x + 1)
    """
    p, n = int(p), int(n)
    if n < 1 or not _is_prime(p):
        raise RuntimeError("requested Conway polynomial not in database.")
    R = PolynomialRing_ff(GF(p), "x")
    return R(_conway(p, n))


class ConwayBudgetExceeded(NotImplementedError):
    """A cold Conway search that would pass its work budget (see _conway)."""


class ConwaySearchBeyond(NotImplementedError):
    """A cold Conway search stopped in a session with no work limit: past
    CONWAY_CAP, or not started when plainly out of reach (see _conway)."""


def _conway_beyond(p, n):
    return ConwaySearchBeyond("the Conway polynomial for %d^%d is beyond the exhaustive search here (give modulus=...)" % (p, n))


class _CappedWork(list):
    """An unlimited budget, [UNLIMITED], with the stop's remaining work in
    left and the field searched for in target."""
    __slots__ = ("left", "target")


def _conway_charge(budget, cops, p, n):
    if budget is not None:
        if cops > budget[0]:
            raise ConwayBudgetExceeded("the Conway polynomial for %d^%d is beyond the bounded search here" % (p, n))
        budget[0] -= cops
        if type(budget) is _CappedWork:
            if cops > budget.left:
                raise _conway_beyond(*budget.target)
            budget.left -= cops


# a cold search for one Conway polynomial (GF, conway_polynomial, in Sage and
# Magma modes alike) does at most this much work, counted by _conway's budget
# (prime-field coefficient operations).  Measured cold over every p^n <= 10^7
# (all 555 with n >= 2), the most was C_max = 594,117,177, for GF(11^6) (now
# 594,100,799: the search for a cubic skips candidates); the bound is
# ceil(1.1 * 594,117,177) (the hardening review's ruling), so every field
# admitted before is admitted still.  A common field made inside an
# embedding (_sage_ffsub) has that operation's budget instead.  It is the
# session's ff.conway_work (lib/_limits.py): unlimited by default (plan-c0
# r2), with a finite bound when a policy sets it.
import _limits
CONWAY_WORK = _limits.finalize()["ff.conway_work"]

# With no work limit (the default) a cold search still stops, with
# ConwaySearchBeyond and master's words asking for modulus=: after CONWAY_CAP
# of the same work, or at once when the field is plainly out of reach
# (_conway_out_of_reach).  Such a search tries fewer candidates (the
# constant term fixed, _conway_search): measured cold over every p^n <= 10^7
# with n >= 2, the most is 322,624,270, for GF(3^14), and the cap is
# ceil(1.1 times) that, so every field admitted before is admitted still.  A
# finite ff.conway_work is the session's own limit, and the only one then.
CONWAY_CAP = 354886697


def _conway(p, n, budget=None):
    """Coefficients (constant first) of the Conway polynomial C_{p,n}.

    budget: None (a fresh CONWAY_WORK), or a
    one-element list holding the caller's remaining work in prime-field
    coefficient operations, charged before each step of a cold search (the
    factoring of p^n - 1, each primitive-root candidate, each polynomial
    candidate, with M(n) = 2 n^2 w(p) per product) and shared by the
    recursive construction of the subfields; ConwayBudgetExceeded when it
    would pass.  Cache hits are free."""
    key = (p, n)
    if key in _CONWAY:
        return _CONWAY[key]
    if budget is None:
        budget = [CONWAY_WORK]
    if budget[0] == _limits.UNLIMITED and type(budget) is not _CappedWork:
        budget = _CappedWork(budget)
        budget.left = CONWAY_CAP
        budget.target = (p, n)
    # (transactional: every polynomial the search finds, the subfields'
    # too, is staged and committed only once the target is found, so a
    # refusal, an error or an interrupt leaves _CONWAY as it was;
    # the hardening review LIMIT-PR48-1)
    stage = {}
    c = _conway_search(p, n, budget, stage)
    _CONWAY.update(stage)
    return c


def _conway_search(p, n, budget, stage):
    """_conway's search, reading _CONWAY and the operation's stage and
    writing found polynomials into the stage only."""
    key = (p, n)
    if key in _CONWAY:
        return _CONWAY[key]
    if key in stage:
        return stage[key]
    w = max(1, -(-p.bit_length() // 30)) ** 2
    if n == 1:
        if p == 2:
            g = 1
        else:
            if type(budget) is _CappedWork and p >= 2 ** 128:
                raise _conway_beyond(*budget.target)
            _conway_charge(budget, 3163 * w, p, n)
            fs = [r for r, e in _factor_int(p - 1)]
            g = 1
            while True:
                g += 1
                _conway_charge(budget, (len(fs) + 1) * 2 * p.bit_length() * w, p, n)
                if all(pow(g, (p - 1) // r, p) != 1 for r in fs):
                    break
        c = [(-g) % p, 1]
        stage[key] = c
        return c
    q1 = p ** n - 1
    mn = 2 * n * n * w                  # one product mod the candidate, M(n)
    expo = 2 * q1.bit_length() * mn     # one power x^e, e < p^n
    if type(budget) is _CappedWork and _conway_out_of_reach(p, n, expo):
        raise _conway_beyond(*budget.target)
    unlimited = budget is None or budget[0] == _limits.UNLIMITED
    # (the factoring of q1: a limited search is charged for trial division)
    _conway_charge(budget, (3163 if unlimited else max(3163, _m.isqrt(q1) + 1)) * w, p, n)
    primes = [r for r, e in _factor_int(q1)]
    subs = [m_ for m_ in range(1, n) if n % m_ == 0]
    sub_polys = [(m_, _conway_search(p, m_, budget, stage)) for m_ in subs]
    # enumerate (c_{n-1}, ..., c_0) lexicographically; the coefficient of
    # x^(n-i) is (-1)^i c_{n-i}.  The norm of a root to GF(p), (-1)^n times
    # the constant coefficient, is the root g of C_{p,1} = x - g, so c_0 = g:
    # an unlimited search, and any search for a cubic, tries those candidates
    # only, in the same order, and finds the same polynomial (a limited one
    # of another degree tries them all, the work its limits were measured
    # with)
    g = (-sub_polys[0][1][0]) % p
    for idx in (range(g, p ** n, p) if n == 3 or unlimited and p != 2 else range(p ** n)):
        _conway_charge(budget, n, p, n)
        if p == 2:
            # Constant term 1 and no factor x+1. In characteristic two,
            # repeated squaring tests x^(2^n) = x with one squaring per bit.
            if not idx & 1:
                continue
            _conway_charge(budget, expo, p, n)
            modulus = (1 << n) | idx
            # Some reducible candidates pass Frobenius and reach the charged
            # order checks, so the parity shortcut is for unlimited searches.
            if unlimited and not modulus.bit_count() % 2:
                continue
            if not _binary_frobenius_is_identity(modulus, n):
                continue
        digits = []
        t = idx
        for _ in range(n):
            digits.append(t % p)
            t //= p
        digits.reverse()                 # c_{n-1}, ..., c_0 (most significant first)
        coeffs = [0] * (n + 1)
        coeffs[n] = 1
        for i in range(1, n + 1):
            c = digits[i - 1]
            coeffs[n - i] = c if i % 2 == 0 else (-c) % p
        if coeffs[0] == 0:
            continue
        if p != 2:
            _conway_charge(budget, expo, p, n)
            if _ppowmod([0, 1], q1, coeffs, p) != [1]:
                continue
        _conway_charge(budget, len(primes) * expo, p, n)
        if any(_ppowmod([0, 1], q1 // r, coeffs, p) == [1] for r in primes):
            continue
        ok = True
        for m_, cm in sub_polys:
            e = q1 // (p ** m_ - 1)
            _conway_charge(budget, expo + len(cm) * (mn + m_), p, n)
            # the norm of x to GF(p^m) is x^e: a root of C_{p,m}
            xe = _ppowmod([0, 1], e, coeffs, p)
            val = []
            pw = [1]
            for cc in cm:
                val = _padd(val, [cc * v % p for v in pw], p)
                pw = _pmod(_pmul(pw, xe, p), coeffs, p)
            if val:
                ok = False
                break
        if ok:
            stage[key] = coeffs
            return coeffs
    raise ArithmeticError("no Conway polynomial found")


def _conway_out_of_reach(p, n, expo):
    """Whether a search of degree n > 1 with no work limit is refused
    before it starts: p^n past 2^128 (p^n - 1 is factored first, its work
    not counted; for n = 1 the only rule), or an
    expected work past 100 CONWAY_CAP.  The expectation: the first
    candidate that is also compatible with C_{p,m}, m the largest proper
    divisor of n, comes after about n phi(p^m - 1) / m tried, each a power
    x^e at least (m = 1: the constant term is fixed, which is all that
    C_{p,1} asks for, so about n are tried: never refused); phi bounded below (Rosser and Schoenfeld 1962, Theorem
    15: phi(N) > N / (e^gamma ln ln N + 2.50637 / ln ln N) for N >= 3), so
    the estimate is low rather than high."""
    import math
    if p ** n >= 2 ** 128:
        return True
    m = max(d for d in range(1, n) if n % d == 0)
    if m == 1:
        return False
    N = p ** m - 1
    ll = math.log(math.log(N))
    phi = N / (math.exp(0.5772156649015329) * ll + 2.50637 / ll)
    return n * phi / m * max(expo, 1) > 100 * CONWAY_CAP


# Squaring in F_2[x] doubles each monomial exponent. Spread four bits at
# a time, then reduce by the candidate using polynomial long division.
_BINARY_SQUARE = tuple(sum(((c >> j) & 1) << (2 * j) for j in range(4)) for c in range(16))


def _binary_frobenius_is_identity(modulus, n):
    x = 2
    for _ in range(n):
        square = 0
        for shift in range(0, x.bit_length(), 4):
            square |= _BINARY_SQUARE[(x >> shift) & 15] << (2 * shift)
        while square.bit_length() > n:
            square ^= modulus << (square.bit_length() - n - 1)
        x = square
    return x == 2


def _padd(a, b, p):
    n = max(len(a), len(b))
    return _ptrim([((a[i] if i < len(a) else 0) + (b[i] if i < len(b) else 0)) % p for i in range(n)])


# ------------------------------------------------------------------ GF(p^n)

class FiniteField_ext(_ParentMethods):
    """The finite field GF(p^n) = F_p[x]/(f), with f the Conway polynomial
    (or modulus=...), generated by the root of f.

    EXAMPLES::

        sage: k.<a> = GF(9); k
        Finite Field in a of size 3^2
        sage: k.modulus(), list(k)
        (x^2 + 2*x + 2, [0, a, a + 1, 2*a + 1, 2, 2*a, 2*a + 2, a + 2, 1])
    """

    _given_prefix = None
    _impl = None
    _key_impl = None  # (as given: "pari" is not "pari_ffelt" in Sage's cache)
    _prefix = None

    def __init__(self, p, n, name, modulus):
        self._p, self._n, self._name = p, n, name
        self._f = list(modulus)            # monic, constant first, length n + 1
        self._q = p ** n
        self._prime_field = GF(p)
        self._primitive = self._generator = self._root_unit = None
        self._logs = None                  # (generator, log table), _log_table

    def __pow__(self, n):
        """The vector space F^n (for a field).

        EXAMPLES::

            sage: GF(7)^3
            Vector space of dimension 3 over Finite Field of size 7
        """
        import _sage_ffmat
        return _sage_ffmat.VectorSpace(self, n)

    def __repr__(self):
        return "Finite Field in %s of size %d^%d" % (self._name, self._p, self._n)

    def _latex_(self):
        return "\\Bold{F}_{%d^{%d}}" % (self._p, self._n)

    def order(self):
        """p^n.

        EXAMPLES::

            sage: GF(2^8, 'a').order()
            256
        """
        return _Integer(self._q)

    cardinality = order

    def characteristic(self):
        """p.

        EXAMPLES::

            sage: GF(2^8, 'a').characteristic()
            2
        """
        return _Integer(self._p)

    def degree(self):
        """n.

        EXAMPLES::

            sage: GF(2^8, 'a').degree()
            8
        """
        return _Integer(self._n)

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: GF(9, 'a').is_field()
            True
        """
        return True

    # ---- the unit group, roots of unity, squares (fields only here)
    def _units_field(self, what):
        pass  # (always a field)

    def factored_order(self):
        """The order q, factored.

        EXAMPLES::

            sage: GF(9, 'a').factored_order()
            3^2
        """
        self._units_field("factored_order")
        return _sa().factor(self.order())

    def factored_unit_order(self):
        """(q - 1, factored,): the order of the unit group, in a tuple.

        EXAMPLES::

            sage: GF(9, 'a').factored_unit_order()
            (2^3,)
        """
        self._units_field("factored_unit_order")
        return (_sa().factor(self.order() - 1),)

    def unit_group_exponent(self):
        """q - 1 (the unit group is cyclic).

        EXAMPLES::

            sage: GF(9, 'a').unit_group_exponent()
            8
        """
        self._units_field("unit_group_exponent")
        return _Integer(int(self.order()) - 1)

    def zeta_order(self):
        """q - 1: the order of the largest group of roots of unity.

        EXAMPLES::

            sage: GF(9, 'a').zeta_order()
            8
        """
        self._units_field("zeta_order")
        return _Integer(int(self.order()) - 1)

    def zeta(self, n=None):
        """A primitive n-th root of unity: g^((q - 1)/n) for the
        multiplicative generator g (n = q - 1 by default: g itself).

        EXAMPLES::

            sage: GF(9, 'a').zeta(4), GF(9, 'a').zeta()
            (a + 1, a)
        """
        self._units_field("zeta")
        N = int(self.order()) - 1
        n = N if n is None else int(n)
        if n <= 0 or N % n:
            raise ValueError("no %dth root of unity in %r" % (n, self))
        return self.multiplicative_generator() ** (N // n)

    def quadratic_nonresidue(self):
        """The first element, in the field's order, that is not a square
        (in characteristic 2 every element is: Sage's ValueError).

        EXAMPLES::

            sage: GF(9, 'a').quadratic_nonresidue()
            a
            sage: GF(4, 'b').quadratic_nonresidue()
            Traceback (most recent call last):
            ...
            ValueError: there are no non-squares in finite fields of even order
        """
        if self._p == 2:
            raise ValueError("there are no non-squares in finite fields of even order")
        for x in self:
            if x and not x.is_square():
                return x

    def is_conway(self):
        """Whether the modulus is the Conway polynomial.

        EXAMPLES::

            sage: GF(9, 'a').is_conway(), GF(9, 'b', modulus=GF(3)['t']([1, 0, 1])).is_conway()
            (True, False)
        """
        return list(self._f) == list(_conway(self._p, self._n))

    def is_finite(self):
        """True.

        EXAMPLES::

            sage: GF(9, 'a').is_finite()
            True
        """
        return True

    def is_prime_field(self):
        """False.

        EXAMPLES::

            sage: GF(9, 'a').is_prime_field()
            False
        """
        return False

    def prime_subfield(self):
        """GF(p).

        EXAMPLES::

            sage: GF(9, 'a').prime_subfield()
            Finite Field of size 3
        """
        return self._prime_field

    def variable_name(self):
        """The name of the generator.

        EXAMPLES::

            sage: GF(9, 'a').variable_name()
            'a'
        """
        return self._name

    def modulus(self):
        """The defining polynomial, over GF(p) in x.

        EXAMPLES::

            sage: GF(2^8, 'a').modulus()
            x^8 + x^4 + x^3 + x^2 + 1
        """
        return PolynomialRing_ff(self._prime_field, "x")(self._f)

    def polynomial(self, name=None):
        """The defining polynomial in the generator's name.

        EXAMPLES::

            sage: GF(9, 'a').polynomial()
            a^2 + 2*a + 2
        """
        return PolynomialRing_ff(self._prime_field, name or self._name)(self._f)

    def gen(self, i=0):
        """The generator (a root of the modulus).

        EXAMPLES::

            sage: GF(4).gen()
            z2
        """
        if i != 0:
            raise IndexError("only one generator")
        return self._make([0, 1] + [0] * (self._n - 2) if self._n > 1 else [0])

    def gens(self):
        """(gen,).

        EXAMPLES::

            sage: GF(9, 'a').gens()
            (a,)
        """
        return (self.gen(),)

    def _first_ngens(self, k):
        return self.gens()[:k]

    def objgen(self):
        """(field, generator).

        EXAMPLES::

            sage: k, a = GF(2^8, 'a').objgen(); a^8
            a^4 + a^3 + a^2 + 1
        """
        return self, self.gen()

    def _make(self, coeffs):
        c = [int(x) % self._p for x in coeffs]
        c = c + [0] * (self._n - len(c))
        return FiniteFieldElement(self, tuple(c))

    def zero(self):
        """0.

        EXAMPLES::

            sage: GF(9, 'a').zero()
            0
        """
        return self._make([])

    def one(self):
        """1.

        EXAMPLES::

            sage: GF(9, 'a').one()
            1
        """
        return self._make([1])

    def __call__(self, x=0, *args):
        """Convert an integer, a rational, a coefficient list or a polynomial.

        EXAMPLES::

            sage: k.<a> = GF(9); k(5), k([1, 2]), k(1/2)
            (2, 2*a + 1, 2)
            sage: k('5'), k('a^(-1)'), k('a^(2+1)')
            (2, a + 2, 2*a + 1)

        Unlike Sage, which gives 0 here, a quotient in a string is the
        field's quotient (1/2 = 2 in characteristic 3)::

            sage: k('1/2')  # sagebrush only
            2

        A polynomial converts by its coefficients, but no other object with
        list() and degree() (a power series), nor a parent::

            sage: k(ZZ['x']([1, 2]))
            2*a + 1
            sage: class Coefficients:
            ....:     def degree(self): return 1
            ....:     def list(self): return [1, 2]
            sage: for v in (Coefficients(), Integers(9), GF(27, 'b'), ZZ[['x']].gen()):
            ....:     try:
            ....:         k(v)
            ....:     except TypeError:
            ....:         print("TypeError")
            TypeError
            TypeError
            TypeError
            TypeError

        A proxy whose ``__class__`` is a polynomial's converts as that
        polynomial::

            sage: class Proxy:
            ....:     def __init__(self, f): self.f = f
            ....:     @property
            ....:     def __class__(self): return type(self.f)
            ....:     def __getattr__(self, name): return getattr(self.f, name)
            sage: k(Proxy(ZZ['x']([1, 2]))), k(Proxy(GF(3)['x']([1, 2])))
            (2*a + 1, 2*a + 1)
        """
        if isinstance(x, FiniteFieldElement):
            if x._parent is self:
                return x
            # (as Sage's: up along a coercion, down by value along one into
            # x's field, else no conversion, even of a prime-field value;
            # the shared bounded core does the work)
            return _ff_convert(x, self)
        if isinstance(x, IntegerMod):
            # (Z/n maps onto the prime field when p divides n, as Sage's
            # coercion and conversion do: the lift reduced mod p)
            if x._parent._n % self._p == 0:
                return self._make([x._v % self._p])
            raise TypeError("unable to coerce %r into %r" % (x, self))
        if isinstance(x, (bool, int)):
            return self._make([int(x)])
        if isinstance(x, _F):
            return self._make([int(self._prime_field(x))])
        if getattr(type(x), "_is_vector", False):
            # (a vector is its coordinates over the prime field: Sage's
            # conversion takes one of GF(p)^n only, not a vector over ZZ, of
            # another length or of a proper subspace; audit B1903 #10)
            S = x._space
            if S is not None and S.dimension() < len(x) or x.base_ring() is not self._prime_field or len(x) != self._n:
                raise TypeError("unable to convert %r to %r" % (x, self))
            return self._reduce([int(c) for c in x])
        if isinstance(x, (list, tuple)):
            if type(x).__name__ == "_ContinuedFraction":
                return x._element_of(self)
            if isinstance(x, list) and len(x) > self._n:
                if self._impl != "pari_ffelt":
                    raise ValueError("list is too long")
                _guard_residue_list(len(x), self._p, "The finite field coefficients")
                S = _ffsub()
                width = (self._p.bit_length() + 29) // 30
                S.charge([S.WORK], len(x) * self._n * width ** 2,
                         lambda: NotImplementedError("coefficient list reduction exceeds the finite field work budget"))
            # (a field with fewer than 2^16 elements refuses a string coefficient, '1' too, as Sage's givaro
            # fields do; larger fields read it as the prime field does.  As Sage 10.10, a tuple holding a symbolic
            # value is a TypeError in odd characteristic, (SR(1/5), 1) too; a list converts it by value, as GF(p)
            # does, and so does a tuple in characteristic 2, where an ntl field, by default GF(2^n) for
            # 2^n >= 2^16 or any with impl='ntl', accepts it.  One pass, in order: x's iterator may not restart,
            # and the first bad coefficient's error is the one raised)
            refuse = isinstance(x, tuple) and self._p != 2
            F, cs = GF(self._p), []
            for c in x:
                if isinstance(c, str) and self._q < 2 ** 16:
                    raise TypeError("unable to convert %r to %r" % (x, self))
                if refuse and _is_symbolic(c):
                    raise TypeError("unable to convert %r to %r" % (x, self))
                cs.append(int(F(c)))
            return self._reduce(cs)
        if type(x).__name__ == "Expression" and _is_symbolic(x):
            # (Sage refuses every symbolic value here, SR(2) too; an Expression's list() and degree() made it
            # look like a polynomial, and SR(1/2) became 2)
            raise TypeError("unable to convert %r to %r" % (x, self))
        if type(x).__name__ == "Series" and hasattr(x, "prec"):
            raise TypeError("unable to convert %r to %r" % (x, self))
        if _has_coefficients(x):
            # (coefficients in ZZ, QQ or Z/n with p | n, as Sage: the power basis; over this field itself a constant
            # only; the generator t of GF(4)['t'], GF(5)['t'] or RR['t'] became the field's own)
            B = x.parent().base_ring()
            if B is self and x.degree() <= 0:
                return self(x.list()[0]) if x else self.zero()
            if type(x).__name__ == "Series" or not (B is _sa().ZZ or B is _sa().QQ or isinstance(B, IntegerModRing_) and B._n % self._p == 0):
                raise TypeError("unable to convert %r to %r" % (x, self))
            return self._reduce([int(GF(self._p)(c)) for c in x.list()])
        if isinstance(x, str):
            # (a comparison is 1 or 0, and its numbers are compared as such: GF(4)('1 < 2') is 1)
            exact = "<" in x or ">" in x or "=" in x
            r = _eval_str(x, self._name, self.gen(), _Integer if exact else lambda n: self._make([n]))
            return r if isinstance(r, FiniteFieldElement) and r._parent is self else self(r)
        raise TypeError("unable to convert %r to %r" % (x, self))

    def _reduce(self, coeffs):
        return self._make(_pmod(_ptrim([c % self._p for c in coeffs]), self._f, self._p))

    def multiplicative_generator(self):
        """A generator of the multiplicative group (the generator itself when
        the modulus is primitive, as the Conway polynomial is).

        EXAMPLES::

            sage: GF(9, 'a').multiplicative_generator()
            a

        For another modulus, the first generator in the order of to_integer::

            sage: R.<t> = GF(1000003)[]; K.<a> = GF(1000003^2, modulus=t^2 + 1); K.multiplicative_generator()
            a + 2
        """
        if self._primitive is None:
            primes = [r for r, e in _factor_int(self._q - 1)]
            self._primitive = _is_primitive_poly(self._f, self._p, self._n, primes)
        if self._primitive:
            return self.gen()
        if self._generator is None:
            N = self._q - 1
            powers = [N // r for r, e in _factor_int(N)]
            # (from p on: the constants before it have order at most p - 1)
            for k in range(self._p if self._n > 1 else 1, self._q):
                e = self._at(k)
                if not any((e ** m).is_one() for m in powers):
                    self._generator = e
                    break
        return self._generator

    def _at(self, k):
        """The element with to_integer() k."""
        c = []
        for _ in range(self._n):
            k, r = divmod(k, self._p)
            c.append(r)
        return self._make(c)

    # discrete logarithms by table lookup up to this size; BSGS beyond.
    # The table is a packed array of 32-bit ints: 4 bytes per element,
    # 256 KiB at 2^16, kept with the field (and fields are kept by _RINGS).
    _LOG_TABLE_MAX = 2 ** 16

    def _index(self, x):
        """The element x as an integer in [0, q): its coefficients as base-p
        digits."""
        k = 0
        for c in reversed(x._c):
            k = k * self._p + c
        return k

    def _log_table(self):
        """(g, logs) for q <= 2^16, built on first use: g is the
        multiplicative generator and logs[self._index(g^k)] = k for
        0 <= k < q - 1.  None for larger fields.

        EXAMPLES::

            sage: F.<z> = GF(2^4)
            sage: g, logs = F._log_table()  # sagebrush only
            sage: g == z, logs[F._index(z^7)], len(logs)  # sagebrush only
            (True, 7, 16)
            sage: GF(2^17, 'a')._log_table() is None  # sagebrush only
            True
        """
        if self._q > self._LOG_TABLE_MAX:
            return None
        if self._logs is None:
            p, n, f = self._p, self._n, self._f
            g = self.multiplicative_generator()
            logs = _array.array("i", [-1]) * self._q
            if self._primitive:
                # g is the root of f: multiplying by it shifts the
                # coefficients up and reduces x^n by f (monic)
                c = [1] + [0] * (n - 1)
                for k in range(self._q - 1):
                    idx = 0
                    for d in reversed(c):
                        idx = idx * p + d
                    logs[idx] = k
                    top = c[-1]
                    c = [0] + c[:-1]
                    if top:
                        c = [(c[i] - top * f[i]) % p for i in range(n)]
            else:
                x = self.one()
                for k in range(self._q - 1):
                    logs[self._index(x)] = k
                    x = x * g
            self._logs = (g, logs)
        return self._logs

    def _small_generator(self):
        """The generator Sage's fields below 2^16 elements work with (their
        square roots are its powers): the generator itself when the modulus is
        primitive; else the first primitive one of a^k + c (k = 1, ..., n - 1),
        then of a^2 + b*a + c, with b and c running through the powers g, g^2,
        ..., g^(p-1) of the least primitive root g of GF(p) (c from 0 in the
        second). None beyond those, or for larger fields.

        EXAMPLES::

            sage: R.<t> = GF(3)[]; K.<a> = GF(9, modulus=t^2 + 1)
            sage: K._small_generator(), GF(9, 'b')._small_generator()  # sagebrush only
            (a + 2, b)
        """
        table = self._log_table()
        if table is None:
            return None
        if self._primitive:
            return self.gen()
        if not hasattr(self, "_small_gen"):
            logs, N = table[1], self._q - 1
            a = self.gen()
            g = int(primitive_root(self._p))
            cs = [pow(g, i, self._p) for i in range(1, self._p)]

            def first(cands):
                for x in cands:
                    if _m.gcd(logs[self._index(x)], N) == 1:
                        return x

            self._small_gen = first(a ** k + c for k in range(1, self._n) for c in cs)
            if self._small_gen is None:
                self._small_gen = first(a * a + b * a + c for b in cs for c in [0] + cs)
        return self._small_gen

    def __iter__(self):
        """0, then the powers of the generator (Sage's order below 2^16
        elements, its givaro fields), or all polynomials in the order of
        to_integer (Sage's generic order, its fields of 2^16 elements or more,
        and here a modulus that is not primitive).

        EXAMPLES::

            sage: from itertools import islice
            sage: [x.to_integer() for x in islice(GF(2^16, 'b'), 4)]
            [0, 1, 2, 3]
        """
        yield self.zero()
        if self._primitive is None and self._q < 2 ** 16:
            self.multiplicative_generator()
        if self._primitive and self._q < 2 ** 16:
            g = self.gen()
            x = g
            for _ in range(self._q - 1):
                yield x
                x = x * g
        else:
            for idx in range(1, self._q):
                yield self._at(idx)

    def list(self):
        """All elements, in Sage's order.

        EXAMPLES::

            sage: list(GF(4, 'b'))
            [0, b, b + 1, 1]
        """
        return list(self)

    def __contains__(self, x):
        """Whether x equals an element of this field, as Sage: 1/3 converts
        into the field but is no element of it, and no coercion makes them
        equal.

        EXAMPLES::

            sage: 5 in GF(4), QQ(1) in GF(4), GF(2)(1) in GF(4), Mod(3, 4) in GF(4), GF(16).gen() in GF(4)
            (True, False, True, True, False)
        """
        if isinstance(x, IntegerMod):
            # (an integer's residue is in every ring whose characteristic meets its own, as in Sage)
            return _m.gcd(x._parent.characteristic(), self.characteristic()) != 1
        if type(x).__name__ in ("FractionFieldElement", "MFraction"):
            return False  # (in GF(p), but in no larger field, as in Sage)
        return _member(self, x)

    def random_element(self, *args, **kwds):
        """A random element.

        EXAMPLES::

            sage: k.<a> = GF(9); k.random_element() in k
            True
        """
        import random as _random  # (on use: its import draws entropy)
        return self._make([_random.randrange(self._p) for _ in range(self._n)])

    def __getitem__(self, names):
        return _poly_ring_from_names(self, names)

    def __reduce__(self):
        # (its modulus, prefix and implementation too: a field of another
        # modulus, or the named GF(4, 'z2') for GF(4), would be another field)
        return (_restore_field, (self._p, self._n, self._name, tuple(self._f), self._given_prefix, self._key_impl))


class FiniteFieldElement:
    """An element of GF(p^n), a polynomial in the generator.

    EXAMPLES::

        sage: F.<z> = GF(3^4)
        sage: z^10, (z^2 + 1)/(z + 2), z.multiplicative_order()
        (2*z^3 + 2*z^2 + 1, 2*z^3 + z + 1, 80)
    """

    __slots__ = ("_parent", "_c")

    def __init__(self, parent, c):
        self._parent = parent
        self._c = c

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        from _sage_ff_inexact import _sage_element_class
        cls = _sage_element_class(self)
        raise AttributeError("'%s' object has no attribute '%s'" % (cls, name))

    def parent(self):
        """The field.

        EXAMPLES::

            sage: k.<a> = GF(9); a.parent()
            Finite Field in a of size 3^2
        """
        return self._parent

    def __repr__(self):
        name = self._parent._name
        terms = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if not c:
                continue
            if i == 0:
                terms.append(str(c))
            else:
                mon = name if i == 1 else "%s^%d" % (name, i)
                terms.append(mon if c == 1 else "%d*%s" % (c, mon))
        return " + ".join(terms) if terms else "0"

    def _latex_(self):
        """LaTeX, as Sage writes it: every exponent braced.

        EXAMPLES::

            sage: F.<b> = GF(2^12); latex(b^11 + b^10)
            b^{11} + b^{10}
            sage: K.<a> = GF(49); latex(3*a + 2), latex(a^0)
            (3 a + 2, 1)
        """
        from _sage_poly import _latex_univariate
        return _latex_univariate(self._latex_terms(), self._parent._name)

    def _latex_terms(self):
        """The (LaTeX, False, exponent) of each nonzero term, highest first, in
        one pass over the coefficients (none for 0)."""
        c = self._c
        out = []
        for i in range(len(c) - 1, -1, -1):
            t = c[i]
            if t:
                out.append((str(t), False, i))
        return out

    def __hash__(self):
        if self.is_in_prime_field():
            return hash(self._c[0])
        # Small extension fields use the base-p encoding. Put it on the
        # element so tuple and frozenset hashes use it too.
        if self._parent._q < 2 ** 16:
            return int(self.to_integer())
        return hash(self._c)

    def __bool__(self):
        return any(self._c)

    def is_zero(self):
        """Whether 0.

        EXAMPLES::

            sage: k.<a> = GF(9); k(0).is_zero(), a.is_zero()
            (True, False)
        """
        return not any(self._c)

    def is_one(self):
        """Whether 1.

        EXAMPLES::

            sage: k.<a> = GF(9); (a^8).is_one()
            True
        """
        return self._c[0] == 1 and not any(self._c[1:])

    def is_unit(self):
        """Whether nonzero.

        EXAMPLES::

            sage: k.<a> = GF(9); a.is_unit(), k(0).is_unit()
            (True, False)
        """
        return bool(self)

    def is_in_prime_field(self):
        """Whether self lies in GF(p).

        EXAMPLES::

            sage: k.<a> = GF(9); (a^4).is_in_prime_field(), a.is_in_prime_field()  # sagebrush only
            (True, False)
        """
        return not any(self._c[1:])

    def _coerce(self, b, op, rev=False):
        refuse_inexact(self, b, op, rev)
        if isinstance(b, FiniteFieldElement):
            if b._parent is self._parent:
                return b
            _no_coercion(op, self, b)
        if isinstance(b, IntegerMod):
            # (Z/m maps onto the prime field when p divides m)
            if b._parent._n % self._parent._p == 0:
                return self._parent._make([b._v % self._parent._p])
            _no_coercion(op, self, b)
        if isinstance(b, (bool, int)):
            return self._parent._make([int(b)])
        if hasattr(self._parent, "_P") and _of_order(self._parent, b):
            return self._parent(b)
        if isinstance(b, _F):
            _no_coercion(op, self, b)
        return None

    def __add__(self, b):
        if isinstance(b, FiniteFieldElement) and b._parent is not self._parent:
            a, b = _ff_pair(self, b, "+")
            return a.__add__(b)
        b = self._coerce(b, "+")
        if b is None:
            return NotImplemented
        p = self._parent._p
        return FiniteFieldElement(self._parent, tuple((x + y) % p for x, y in zip(self._c, b._c)))

    def __radd__(self, b):
        refuse_inexact(self, b, "+", True)
        return self.__add__(b)

    def __sub__(self, b):
        if isinstance(b, FiniteFieldElement) and b._parent is not self._parent:
            a, b = _ff_pair(self, b, "-")
            return a.__sub__(b)
        b = self._coerce(b, "-")
        if b is None:
            return NotImplemented
        p = self._parent._p
        return FiniteFieldElement(self._parent, tuple((x - y) % p for x, y in zip(self._c, b._c)))

    def __rsub__(self, b):
        b = self._coerce(b, "-", True)
        if b is None:
            return NotImplemented
        return b - self

    def __neg__(self):
        p = self._parent._p
        return FiniteFieldElement(self._parent, tuple(-x % p for x in self._c))

    def __pos__(self):
        return self

    def __mul__(self, b):
        if isinstance(b, FiniteFieldElement) and b._parent is not self._parent:
            a, b = _ff_pair(self, b, "*")
            return a.__mul__(b)
        b = self._coerce(b, "*")
        if b is None:
            return NotImplemented
        K = self._parent
        prod = _pmul(_ptrim(list(self._c)), _ptrim(list(b._c)), K._p)
        return K._make(_pmod(prod, K._f, K._p))

    def __rmul__(self, b):
        refuse_inexact(self, b, "*", True)
        return self.__mul__(b)

    def _inverse(self):
        if not self:
            raise ZeroDivisionError("division by zero in finite field")
        K = self._parent
        return K._make(_pxgcd_inverse(_ptrim(list(self._c)), K._f, K._p))

    def __truediv__(self, b):
        if isinstance(b, FiniteFieldElement) and b._parent is not self._parent:
            a, b = _ff_pair(self, b, "/")
            return a.__truediv__(b)
        b = self._coerce(b, "/")
        if b is None:
            return NotImplemented
        return self * b._inverse()

    def __rtruediv__(self, b):
        b = self._coerce(b, "/", True)
        if b is None:
            return NotImplemented
        return b * self._inverse()

    __floordiv__ = __truediv__

    def __invert__(self):
        return self._inverse()

    def __rpow__(self, base):
        if not isinstance(base, int):
            return NotImplemented
        if any(self._c[1:]):
            raise TypeError("not in prime subfield")
        return self._parent(base) ** self._c[0]

    def __pow__(self, e, mod=None):
        if isinstance(e, (IntegerMod, FiniteFieldElement, RingExtensionElement_ff)):
            raise _ring_exponent_error(e)
        if e is None or isinstance(e, str):
            _Integer(e)  # (a TypeError for no integer)
            raise ValueError("exponent must be an integer")
        e = _exponent(e)
        K = self._parent
        if e < 0:
            return self._inverse() ** (-e)
        if not self:
            return K.one() if e == 0 else self
        e %= K._q - 1
        if e == 0:
            return K.one()
        return K._make(_ppowmod(_ptrim(list(self._c)), e, K._f, K._p))

    def _order(self, b, op):
        """Compare the reduced digits of the common extension.

        EXAMPLES::

            sage: a = GF(9, 'a').gen(); a + 2 < 2*a
            True
            sage: v = GF(3^11, 'v').gen(); 2*v < v + 2 < v^2
            True
        """
        a = self
        if isinstance(b, FiniteFieldElement):
            if b._parent is not self._parent:
                a, b = _ff_pair(a, b, _parents.SIGNS[op])
        else:
            if b is None:
                return op(1, 0)
            if _parents._is_a(b, _parents._ALGEBRAIC) or _parents._is_a(b, _parents._NUMBER_FIELD):
                _no_coercion(_parents.SIGNS[op], a, b)
            b = self._coerce(b, _parents.SIGNS[op])
            if b is None:
                return NotImplemented
        return op(_extension_key(a), _extension_key(b))

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, b):
        if getattr(b, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: a == A as A == a)
        if isinstance(b, FiniteFieldElement) and b._parent is not self._parent:
            try:
                a, b = _ff_pair(self, b, "==")
            except TypeError:
                return False
            return a._c == b._c
        if type(b) in (float, complex):
            # (a Python float or complex is in no ring with a residue: only the zeros are equal, as in Sage)
            return b == 0 and not self
        if _inexact(b) is not None:
            return refuse_inexact(self, b, "==")
        try:
            b = self._coerce(b, "==")
        except TypeError:
            return False
        if b is None:
            return NotImplemented
        return self._c == b._c

    def __ne__(self, b):
        r = self.__eq__(b)
        return r if r is NotImplemented else not r

    # ---- field functions
    def polynomial(self, name=None):
        """self as a polynomial over GF(p) in the generator's name.

        EXAMPLES::

            sage: k.<a> = GF(9); (a^3).polynomial()
            2*a + 1
        """
        K = self._parent
        return PolynomialRing_ff(K._prime_field, name or K._name)(list(self._c))

    def list(self):
        """The coefficients over the power basis, constant first.

        EXAMPLES::

            sage: k.<a> = GF(9); (a^3).list()
            [1, 2]
        """
        F = self._parent._prime_field
        return [F(c) for c in self._c]

    _vector_ = list

    def to_integer(self):
        """sum c_i p^i.

        EXAMPLES::

            sage: k.<a> = GF(9); (2*a + 1).to_integer()
            7
        """
        p = self._parent._p
        return _Integer(sum(c * p ** i for i, c in enumerate(self._c)))

    def frobenius(self, k=1):
        """self^(p^k).

        EXAMPLES::

            sage: k.<a> = GF(9); a.frobenius(), a^3
            (2*a + 1, 2*a + 1)
            sage: F.<b> = GF(16); b.frobenius(2147483644), b.frobenius(-1)
            (b, b^2 + 1)
        """
        # x -> x^(p^k) is an automorphism of GF(p^n) of order n: k is k mod n
        # (the inverse Frobenius for k = -1), before p^k is computed
        # (an integer, as Sage: '1' and 1/2 are refused)
        if isinstance(k, str):
            raise TypeError("an integer is required")
        k = int(k if type(k) is int else _Integer(k)) % self._parent.degree()
        return self ** (self._parent._p ** k)

    def _conjugates(self):
        out = [self]
        x = self
        p = self._parent._p
        while True:
            x = x ** p
            if x == self:
                return out
            out.append(x)

    def minimal_polynomial(self, var="x", algorithm="pari"):
        """The minimal polynomial over GF(p).  (Sage's algorithm names are
        accepted; one algorithm serves them.)

        EXAMPLES::

            sage: F.<z> = GF(3^4); (z^5).minimal_polynomial()
            x^4 + 2*x^2 + 2
            sage: z.minpoly('')
            Traceback (most recent call last):
            ...
            ValueError: variable name must be nonempty
        """
        _check_poly_args(var, algorithm)
        S = _ffsub()
        return PolynomialRing_ff(self._parent._prime_field, var)(S.minpoly(self, [S.WORK], _ff_work("minpoly", self)))

    minpoly = minimal_polynomial

    def charpoly(self, var="x", algorithm="pari"):
        """The characteristic polynomial over GF(p) (degree n).

        EXAMPLES::

            sage: k.<a> = GF(9); k(2).charpoly()
            x^2 + 2*x + 1
        """
        _check_poly_args(var, algorithm)
        S = _ffsub()
        return PolynomialRing_ff(self._parent._prime_field, var)(S.charpoly(self, [S.WORK], _ff_work("charpoly", self)))

    def trace(self):
        """The trace to GF(p).

        EXAMPLES::

            sage: k.<a> = GF(9); a.trace(), a.norm()
            (1, 2)
        """
        S = _ffsub()
        return self._parent._prime_field(S.trace(self, [S.WORK], _ff_work("trace", self)))

    def norm(self):
        """The norm to GF(p).

        EXAMPLES::

            sage: k.<a> = GF(9); (a + 1).norm()
            1
        """
        S = _ffsub()
        return self._parent._prime_field(S.norm(self, [S.WORK], _ff_work("norm", self)))

    def multiplicative_order(self):
        """The order in the multiplicative group.

        EXAMPLES::

            sage: k.<a> = GF(9); a.multiplicative_order(), (a^2).multiplicative_order()
            (8, 4)
        """
        if not self:
            raise ArithmeticError("Multiplicative order of 0 not defined.")
        K = self._parent
        o = K._q - 1
        for r, e in _factor_int(o):
            for _ in range(e):
                if (self ** (o // r)).is_one():
                    o //= r
                else:
                    break
        return _Integer(o)

    def is_square(self):
        """Whether self is a square.

        EXAMPLES::

            sage: k.<a> = GF(9); a.is_square(), (a^2).is_square()
            (False, True)
        """
        K = self._parent
        if not self or K._p == 2:
            return True
        return (self ** ((K._q - 1) // 2)).is_one()

    def sqrt(self, extend=False, all=False):
        """A square root (all=True: both).

        EXAMPLES::

            sage: k.<a> = GF(9); (a^2).sqrt() in [a, -a]
            True
            sage: (a + 1).sqrt(), k(2).sqrt(), (2*a + 2).sqrt()
            (a, a + 1, 2*a + 1)
        """
        return _ff_roots()._FiniteFieldElement_sqrt(self, extend, all)

    square_root = sqrt

    def log(self, base, order=None, check=False):
        """The least nonnegative k with base^k = self. Small fields use a
        table of generator powers, larger fields use Pohlig-Hellman.

        EXAMPLES::

            sage: F.<z> = GF(3^4); (z^7).log(z)
            7
            sage: (z^6).log(z^2), (z^79).log(z), (z^20).log(z^60)
            (3, 79, 3)
            sage: z.log(z^2)
            Traceback (most recent call last):
            ...
            ValueError: no logarithm exists
            sage: K.<a> = GF(2^20); (a^1000).log(a)
            1000
            sage: GF(9, 'a')(0).log(GF(9, 'a').gen()), GF(9, 'a')(0).log(1)
            (0, 0)
            sage: GF(9, 'a')(0).log(GF(9, 'a')(0))
            Traceback (most recent call last):
            ...
            ValueError
            sage: GF(9, 'a')(0).log(GF(25, 'b').gen())  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: no natural map from Finite Field in b of size 5^2 to Finite Field in a of size 3^2
            sage: GF(9, 'a')(0).log("bogus")
            Traceback (most recent call last):
            ...
            NameError: name 'bogus' is not defined
            sage: F.<c> = GF(2^16); F(0).log(c)
            Traceback (most recent call last):
            ...
            ArithmeticError: Multiplicative order of 0 not defined.
        """
        return _ff_roots()._FiniteFieldElement_log(self, base, order, check)

    def nth_root(self, n, extend=False, all=False, algorithm=None, cunningham=False):
        """A k-th root (all=True: all of them), by the shared core (see
        _ff_nth_root).

        EXAMPLES::

            sage: k.<a> = GF(9); (a^3).nth_root(3), a.nth_root(2, all=True)
            (a, [])
            sage: GF(13)(12).nth_root(6), GF(13)(12).nth_root(6, all=True)
            (8, [8, 6, 11, 5, 7, 2])
        """
        return _ff_roots()._FiniteFieldElement_nth_root(self, n, extend, all, algorithm, cunningham)


def _check_poly_args(var, algorithm):
    if algorithm not in ("pari", "matrix"):
        raise ValueError("unknown algorithm %r" % (algorithm,))
    _ff_var_name(var)


def _gf_name(q, names):
    if names is None:
        return None
    if isinstance(names, (tuple, list)):
        return str(names[0])
    return str(names)


def GF(order, name=None, modulus=None, names=None, impl=None, proof=None, **kwds):
    """The finite field with order elements.

    EXAMPLES::

        sage: GF(7), GF(4), GF(2^8, 'a')
        (Finite Field of size 7, Finite Field in z2 of size 2^2, Finite Field in a of size 2^8)
        sage: F.<z> = GF(3^4); z^80
        1

    A list of integers is the coefficients, each reduced mod p. Known
    difference from Sage, by ruling (audit B1903): Sage's NTL fields
    GF(2^n), n >= 16, pack the entries as bits, so there GF(2^16)([2]) is
    the generator; here it is 0, as in Sage's smaller fields::

        sage: N = GF(2^16, 'b'); N([2]), N([2, 1]), GF(4, 'a')([2])  # sagebrush only
        (0, b, 0)

    A given modulus must be irreducible of the right degree (it is made
    monic)::

        sage: R.<x> = GF(3)[]
        sage: GF(9, 'b', modulus=2*x^2 + 2).modulus()
        x^2 + 1
        sage: GF(4, 'a', modulus=[0, 0, 1])
        Traceback (most recent call last):
        ...
        ValueError: finite field modulus must be irreducible but it is not
        sage: GF(4, 'a', modulus=[1, 1, 0, 1])
        Traceback (most recent call last):
        ...
        ValueError: the degree of the modulus does not equal the degree of the field

    Without a name the generator is prefix + degree, z by default. Such
    fields coerce into one another when the degrees divide, and so does a
    named field that is given a prefix::

        sage: GF(3, 2), GF(16, prefix='w'), GF(4, 'a', prefix='w')
        (Finite Field in z2 of size 3^2, Finite Field in w4 of size 2^4, Finite Field in a of size 2^2)
        sage: GF(16)(GF(4).gen()), GF(16)(GF(4, 'a', prefix='w').gen())
        (z4^2 + z4, z4^2 + z4)
        sage: GF(16).has_coerce_map_from(GF(4, 'a')), GF(4, 'z2') == GF(4)
        (False, False)

    A modulus needs a name. A prefix has no effect beside a modulus that is
    not the Conway polynomial::

        sage: GF(4, modulus=[1, 1, 1])  # sagebrush only
        Traceback (most recent call last):
        ...
        ValueError: give the field a name to choose its modulus: GF(q, 'a', modulus=...)
        sage: K = GF(16, 'b', prefix='w', modulus=[1, 0, 0, 1, 1])
        sage: K.has_coerce_map_from(GF(4))  # sagebrush only
        False
    """
    if isinstance(name, int) and not isinstance(name, bool):
        order, name = (order, name), None  # (GF(p, n))
    unknown = set(kwds) - {"prefix", "check_irreducible", "check_prime", "elem_cache", "repr"}
    if unknown:
        raise TypeError("GF() got an unexpected keyword argument %r" % min(unknown))
    if isinstance(order, tuple):
        # (GF((p, n)), as Sage)
        if len(order) != 2:
            raise ValueError("wrong input for finite field constructor")
        p, n = (int(_Integer(v)) for v in order)
        if n < 1 or not _is_prime(p):
            raise ValueError("the order of a finite field must be a prime power")
        order = p ** n
    q = order if type(order) is int else _proved_order(order)
    pn = _is_prime_power(q)
    if pn is None:
        raise ValueError("the order of a finite field must be a prime power")
    p, n = pn
    if proof:
        # an explicit proof request: p proven prime, or NotImplementedError
        # (the systematic review's ASR-F1)
        _sa().is_prime(p, proof=True)
    if impl is None:
        impl = _default_impl(p, n)
    key_impl = impl
    if impl == "pari":
        impl = "pari_ffelt"
    if impl == "modn" and n != 1:
        raise ValueError("the 'modn' implementation requires a prime order")
    if impl == "givaro" and q >= 2 ** 16:
        raise ValueError("q must be < 2^16")
    if impl == "ntl" and p != 2:
        raise ValueError("q must be a 2-power")
    if impl == "pari_ffelt" and n == 1:
        raise ValueError("the degree must be at least 2")
    if impl not in ("modn", "givaro", "ntl", "pari_ffelt"):
        raise ValueError("no such finite field implementation: %r" % impl)
    given = name if names is None else names
    if n == 1:
        if isinstance(given, str):
            _ff_var_name(given)
        # (a modulus x - r: the field whose generator is r, as Sage's; it
        # is GF(p) itself for r = 1)
        r = 1 if modulus is None else _prime_field_generator(p, modulus)
        key = ("GF", p, impl) if r == 1 else ("GF", p, impl, r)
        if key not in _RINGS:
            K = IntegerModRing_(p, field_repr=True)
            K._prime = True
            K._impl = impl
            if r != 1:
                K._root = r
            _RINGS[key] = K
        return _RINGS[key]
    prefix = kwds.get("prefix")
    if prefix is not None and not isinstance(prefix, str):
        raise TypeError("prefix must be a string")
    if given is not None:
        given = given.split(",") if isinstance(given, str) else given if isinstance(given, (tuple, list)) else [given]
        if len(given) != 1:
            raise IndexError("a finite field has one generator, so it takes one name")
        name = _ff_var_name(given[0])
        prefix = None if prefix is None else (prefix,)
    elif modulus is not None:
        raise ValueError("give the field a name to choose its modulus: GF(q, 'a', modulus=...)")
    else:
        prefix = "z" if prefix is None else prefix
        name = _ff_var_name(prefix + str(n))
    if modulus is not None:
        if isinstance(modulus, str):
            import _sage_ff_more
            modulus = _sage_ff_more.named_modulus(p, n, modulus)
        f = _modulus_coeffs(p, modulus)
        if len(f) - 1 != n:
            raise ValueError("the degree of the modulus does not equal the degree of the field")
        if ("GF", p, n, name, tuple(f), prefix, key_impl) not in _RINGS and not _is_irreducible_poly(f, p, n):
            raise ValueError("finite field modulus must be irreducible but it is not")
    else:
        f = _conway(p, n)
    # (the modulus is in the key whether it was given or not: GF(4, 'a',
    # modulus=[1, 1, 1]) is GF(4, 'a'), as in Sage)
    return _restore_field(p, n, name, f, prefix, key_impl)


def _default_impl(p, n):
    return "modn" if n == 1 else "givaro" if p ** n < 2 ** 16 else "ntl" if p == 2 else "pari_ffelt"


def _restore_field(p, n, name, f, prefix, impl=None):
    """The one extension field of these data. prefix: None (a name, no
    prefix), the text (no name was given), or (text,) (both; (None,) for a
    prefix without effect)."""
    impl = impl or _default_impl(p, n)
    key = ("GF", p, n, name, tuple(f), prefix, impl)
    K = _RINGS.get(key)
    if K is None:
        K = FiniteField_ext(p, n, name, f)
        K._given_prefix, K._key_impl = prefix, impl
        K._impl = "pari_ffelt" if impl == "pari" else impl
        text = prefix[0] if isinstance(prefix, tuple) else prefix
        if text is not None:
            # (the embeddings are those of Conway polynomials. One that isn't
            # known yet is searched for, so that the answer doesn't depend on
            # the fields made before; past CONWAY_MAX it isn't, and only a
            # field without a given name is taken to have it)
            c = _CONWAY.get((p, n))
            if (c == K._f if c is not None else _ffsub().conway_ok(K, K._q)
                    or K._q > _ffsub().CONWAY_MAX and prefix is text):
                K._prefix = text
        _RINGS[key] = K
    return K


def _modulus_coeffs(p, modulus):
    """A modulus given as a polynomial or a list, made monic mod p."""
    # exact reduction of each coefficient mod p (3/2 -> 0 in characteristic
    # 3; a denominator divisible by p is an error), never int() truncation
    f = _ptrim([int(GF(p)(c)) if not isinstance(c, int) else c % p
                for c in (modulus.list() if hasattr(modulus, "list") else modulus)])
    if not f:
        return f
    inv = pow(f[-1], -1, p)
    return [c * inv % p for c in f]


def _prime_field_generator(p, modulus):
    """The root r of a prime field's modulus x - r."""
    if isinstance(modulus, str):
        import _sage_ff_more
        f = _sage_ff_more.named_modulus(p, 1, modulus)
    else:
        f = _modulus_coeffs(p, modulus)
    if len(f) != 2:
        raise ValueError("the degree of the modulus does not equal the degree of the field")
    return -f[0] % p


def _unpickle_field(order, name, modulus, impl, prefix):
    return GF(order, name, modulus=modulus, impl=impl, prefix=prefix)


_unpickle_pari_field = _unpickle_field  # (the name in earlier pickles)


FiniteField = GF


# ---- coercions and embeddings between finite fields: Sage's surface on the
# shared core, lib/_sage_ffsub.py (its budgets, its 2^20 bound, its one
# image cache; plan-ff1-shared-core).  Checked with Sage 10.9: prefix fields
# (GF(4) is z2) coerce Conway-compatibly into prefix fields of a multiple
# degree, whatever their prefixes; named fields have only their prime
# field's coercion, and explicit maps (Hom, hom, subfields).

def _ffsub():
    import _sage_ffsub
    return _sage_ffsub


def _ff_work(what, x):
    """The refusal past the shared core's one-call budget, in words."""
    return lambda: NotImplementedError("%s of an element of a finite field of degree %d is not supported yet (work)"
                                       % (what, _ffsub().pnq(x.parent())[1]))


def _prime_field_constant(x):
    v = _ffsub().prime_value(x)
    if v is None:
        raise TypeError("unable to convert %s to a rational" % x)
    return v


def _ff_extension(self, modulus, name=None, names=None, map=False, **kwds):
    """The extension of this finite field of degree modulus: GF(p^(n k)),
    named name (else the prefix field z(nk), or of the given prefix, as
    Sage's), its construction bounded as GF's (the shared Conway budget).
    With map=True, (that field, the embedding of this one into it).  An
    extension of a prime field by an irreducible polynomial is the field of
    that modulus; other polynomials are refused.

    EXAMPLES::

        sage: GF(3).extension(4, 'h'), GF(4, 'a').extension(2), GF(4).extension(2, prefix='w')
        (Finite Field in h of size 3^4, Finite Field in z4 of size 2^4, Finite Field in w4 of size 2^4)
        sage: K, f = GF(4, 'a').extension(2, 'b', map=True); f
        Ring morphism:
          From: Finite Field in a of size 2^2
          To:   Finite Field in b of size 2^4
          Defn: a |--> b^2 + b
    """
    given = _gf_name(0, name if name is not None else names)
    if hasattr(modulus, "degree") and hasattr(modulus, "list") and not isinstance(modulus, int):
        if _ff_degree(self) > 1 or given is None:
            raise NotImplementedError("extension of a finite field by a polynomial is not supported yet")
        try:
            K = GF(self._n ** int(modulus.degree()), given, modulus=[self(c) for c in modulus.list()], **kwds)
        except ValueError as e:
            if "irreducible" not in str(e):
                raise
            raise NotImplementedError("extension of a finite field by a reducible polynomial is not supported yet")
    else:
        if isinstance(modulus, bool) or not isinstance(modulus, int):
            raise NotImplementedError("extension of a finite field by a polynomial is not supported yet")
        p, n, _ = _ffsub().pnq(self)
        k = int(modulus)
        if k < 1:
            raise ValueError("the order of a finite field must be a prime power")
        # (the size admitted on small integers before p^(n k) is formed:
        # p^(n k) has at least n k (bits(p) - 1) + 1 bits; the correctness review CORR-FF2-1)
        if n * k > _FF_EXT_BITS or n * k * (p.bit_length() - 1) >= _FF_EXT_BITS:
            raise NotImplementedError("extension of a finite field to more than %d bits is not supported yet" % _FF_EXT_BITS)
        q = p ** (n * k)
        if q.bit_length() > _FF_EXT_BITS:
            raise NotImplementedError("extension of a finite field to more than %d bits is not supported yet" % _FF_EXT_BITS)
        K = GF(q, given, **kwds) if given else GF(q, **kwds)
    if not map:
        return K
    if _ff_embeds(self, K):
        return K, K.coerce_map_from(self)
    return K, Hom(self, K)[0]


_FF_EXT_BITS = 1024  # (as Magma mode's GF and ext< >: _magma._FF_BITS)


# Relative extensions, K.over(F): Sage's RingExtension (its reference
# manual: sage.rings.ring_extension, ring_extension_element), for finite
# fields only, over the shared core (_sage_ffsub.relative, coordinates):
# the relative Trace, Norm, MinimalPolynomial and CharacteristicPolynomial
# that Magma mode has (William's rule: Magma AND Sage).  Printing as Sage
# 10.9 prints (black-box): the extension "Field in z4 with defining
# polynomial ... over its base"; an element in the basis 1, z4, z4^2, ...
# over the base, a coefficient -1 as "-", 1 omitted, one of several terms
# parenthesized.  A proper non-prime base needs K of at most 2^20 elements
# (F1's bound); minpoly and charpoly over the extension itself, and other
# bases, are refused.

# K.over(F) is K.over(F), as Sage's parents are unique: a small LRU of the
# extensions made (the hardening review LIMIT-FF2-4), each entry holding its fields
# themselves and checked by identity (an id() reused after a field is
# collected never returns a stale extension); at most _OVER_MAX entries,
# evicted least recently used first; a generator name of more than
# _OVER_NAME characters is never cached (its extension is made afresh).
_OVER = _collections.OrderedDict()
_OVER_MAX = 32
_OVER_NAME = 64


def _ff_over(self, base=None, names=None, **kwds):
    """This finite field as an extension of its subfield base (default: the
    prime field), Sage's RingExtension.

    EXAMPLES::

        sage: L = GF(5^4).over(GF(5^2)); L
        Field in z4 with defining polynomial x^2 + (4*z2 + 3)*x + z2 over its base
        sage: z = L.gen(); z^10
        (z2 + 2) + (3*z2 + 1)*z4
        sage: z.trace(), z.norm(), (z^10).minpoly()
        (z2 + 2, z2, x^2 + 3*z2*x + 4*z2 + 4)

    A generator other than the field's own is refused (its coordinates were
    silently those over the field's generator)::

        sage: A.<z> = GF(4); A.over(GF(2), gen=z + 1, names='v')  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: a generator of Finite Field in z of size 2^2 over Finite Field of size 2 other than z is not supported yet
        sage: A.over(GF(2), gen=z, names='v')(z + 1).vector()
        (1, 1)
    """
    S = _ffsub()
    p = S.pnq(self)[0]
    F = GF(p) if base is None else base
    if isinstance(F, FiniteFieldHomomorphism):
        # (a map: the field it comes from, when the map is the coercion)
        if F._codomain is not self:
            raise ValueError("%r is not a map into %r" % (F, self))
        if not _ff_embeds(F._domain, self) or F != self.coerce_map_from(F._domain):
            raise NotImplementedError("%r over a field embedded by a map other than the coercion is not supported yet" % self)
        F = F._domain
    if not (F is self or (_is_finite_field(F) and _ff_embeds(F, self))):
        raise ValueError("No coercion map from %r to %r" % (F, self))
    # (the extension is computed in the basis of the powers of self.gen():
    # another generator, Sage's gen= or gens=, is refused, not ignored;
    # audit B1903 #2)
    for key, given in (("gen", kwds.get("gen")), ("gens", kwds.get("gens"))):
        if given is None:
            continue
        if key == "gens":
            given = list(given) if isinstance(given, (list, tuple)) else [given]
            ok = len(given) == 1
            given = given[0] if ok else None
        try:
            ok = given is not None and self(given) == self.gen()
        except (TypeError, ValueError, ZeroDivisionError):
            ok = False
        if not ok:
            raise NotImplementedError("a generator of %r over %r other than %r is not supported yet" % (self, F, self.gen()))
    name = _gf_name(0, names) or _gf_name(0, kwds.get("name"))
    if name is not None:
        name = _ff_var_name(name)
    key = (id(self), id(F), name)
    ent = _OVER.get(key)
    if ent is not None and ent[0] is self and ent[1] is F:
        _OVER.move_to_end(key)
        return ent[2]
    m = S.pnq(F)[1]
    if 1 < m < S.pnq(self)[1] and not S.descendable(self, F):
        raise NotImplementedError("%r over %r is not supported yet (relative extensions are computed here only in fields of at most %s elements)" % (self, F, S.embed_max_text()))
    L = RingExtension_ff(self, F, name)
    if name is None or len(name) <= _OVER_NAME:
        _OVER[key] = (self, F, L)
        _OVER.move_to_end(key)
        while len(_OVER) > _OVER_MAX:
            _OVER.popitem(last=False)
    return L


class RingExtension_ff:
    """K.over(F) for finite fields F <= K (see _ff_over)."""

    def __init__(self, K, F, name):
        self._K, self._F = K, F
        self._name = name or (getattr(K, "_name", None) if K is not F else None)
        self._r = _ffsub().pnq(K)[1] // _ffsub().pnq(F)[1]

    def _refuse(self):
        return NotImplementedError("coordinates of elements of %r over its base are not supported yet (work)" % self._K)

    def __repr__(self):
        if self._K is self._F:
            return "%r over its base" % self._K
        return "Field in %s with defining polynomial %r over its base" % (self._name, self.modulus())

    def modulus(self, var="x"):
        """The minimal polynomial of the generator over the base."""
        S = _ffsub()
        f = S.relative("minpoly", self._K.gen(), self._F, [S.WORK], self._refuse)
        return PolynomialRing_ff(self._F, var)(f)

    def gen(self, i=0):
        if self._K is self._F or i != 0:
            raise IndexError("tuple index out of range")
        return RingExtensionElement_ff(self, self._K.gen())

    def gens(self):
        return () if self._K is self._F else (self.gen(),)

    def base(self):
        return self._F

    base_ring = base

    def bases(self):
        return [self, self._F]

    def backend(self):
        return self._K

    def _check_base(self, base):
        if base is None or base is self._F:
            return self._F
        if base is self or base is self._K:
            return self
        raise ValueError("not (explicitly) defined over %r" % (base,))

    def degree(self, base):
        return self._r if self._check_base(base) is self._F else 1

    def relative_degree(self):
        return self._r

    def absolute_degree(self):
        # (over the bottom of the tower, the base itself: 2 for
        # GF(5^4).over(GF(5^2)), as Sage 10.9's)
        return self._r

    def is_field(self, proof=True):
        return True

    def characteristic(self):
        return self._K.characteristic()

    def cardinality(self):
        return self._K.order()

    order = cardinality

    def random_element(self):
        return RingExtensionElement_ff(self, self._K.random_element())

    def _lift(self, x):
        """x as an element of the backend K, or None."""
        if isinstance(x, RingExtensionElement_ff):
            return x._x if x._L is self else None
        if isinstance(x, (FiniteFieldElement, IntegerMod)) and _is_finite_field(x.parent()):
            if x.parent() is self._K:
                return x
            if _ff_embeds(x.parent(), self._K):
                return self._K(x)
            return None
        if isinstance(x, int) and not isinstance(x, bool):
            return self._K(x)
        return None

    def __call__(self, x):
        y = self._lift(x)
        if y is None:
            raise TypeError("unable to convert %r to an element of %r" % (x, self))
        return RingExtensionElement_ff(self, y)

    def __contains__(self, x):
        return self._lift(x) is not None


class RingExtensionElement_ff:
    """An element of K.over(F): an element of K, printed and measured over F."""

    __slots__ = ("_L", "_x")

    def __init__(self, L, x):
        self._L, self._x = L, x

    def parent(self):
        return self._L

    def backend(self, force=False):
        return self._x

    def vector(self, base=None):
        """The coordinates over base (default: the extension's base), a
        vector of its VectorSpace, as Sage's; over the extension itself (a
        vector of dimension 1 over L, in Sage) refused (the correctness review CORR-FF2-4)."""
        L = self._L
        if L._check_base(base) is not L._F:
            raise NotImplementedError("the vector of an element over the extension itself is not supported yet")
        S = _ffsub()
        cs = S.coordinates(self._x, L._F, [S.WORK], L._refuse)
        import _sage_ffmat
        return _sage_ffmat.VectorSpace(L._F, len(cs))(cs)

    def __repr__(self):
        L = self._L
        if L._K is L._F:
            return repr(self._x)
        S = _ffsub()
        cs = S.coordinates(self._x, L._F, [S.WORK], L._refuse)
        one = L._F(1)
        terms = []
        for i, c in enumerate(cs):
            if not c:
                continue
            mono = "" if i == 0 else (L._name if i == 1 else "%s^%d" % (L._name, i))
            if c == -one:
                terms.append(("-", mono or "1"))
            elif c == one:
                terms.append(("+", mono or "1"))
            else:
                t = repr(c)
                several = " + " in t or " - " in t
                terms.append(("+", t if i == 0 else ("(%s)" % t if several else t) + "*" + mono))
        if not terms:
            return "0"
        if len(terms) > 1 and terms[0][0] == "+" and cs[0] and (" + " in terms[0][1] or " - " in terms[0][1]):
            terms[0] = ("+", "(%s)" % terms[0][1])
        out = ("-" if terms[0][0] == "-" else "") + terms[0][1]
        for sg, b in terms[1:]:
            out += (" - " if sg == "-" else " + ") + b
        return out

    def _other(self, o, op):
        y = self._L._lift(o)
        if y is None:
            raise TypeError("unsupported operand parent(s) for %s: %r and %r" % (op, self._L, getattr(o, "parent", lambda: type(o))()))
        return y

    def __add__(self, o):
        return RingExtensionElement_ff(self._L, self._x + self._other(o, "+"))

    def __radd__(self, o):
        return RingExtensionElement_ff(self._L, self._other(o, "+") + self._x)

    def __sub__(self, o):
        return RingExtensionElement_ff(self._L, self._x - self._other(o, "-"))

    def __rsub__(self, o):
        return RingExtensionElement_ff(self._L, self._other(o, "-") - self._x)

    def __mul__(self, o):
        return RingExtensionElement_ff(self._L, self._x * self._other(o, "*"))

    def __rmul__(self, o):
        return RingExtensionElement_ff(self._L, self._other(o, "*") * self._x)

    def __truediv__(self, o):
        return RingExtensionElement_ff(self._L, self._x / self._other(o, "/"))

    def __rtruediv__(self, o):
        return RingExtensionElement_ff(self._L, self._other(o, "/") / self._x)

    def __neg__(self):
        return RingExtensionElement_ff(self._L, -self._x)

    def __pow__(self, e):
        return RingExtensionElement_ff(self._L, self._x ** e)

    def __eq__(self, o):
        if type(o) in (float, complex):
            return self._x == o  # (the zeros alone, as for the field's own elements)
        y = self._L._lift(o)
        return y is not None and self._x == y

    def __ne__(self, o):
        return not self.__eq__(o)

    def __hash__(self):
        return hash(self._x)

    def __bool__(self):
        return bool(self._x)

    def _relative(self, what, base, var=None):
        L = self._L
        b = L._check_base(base)
        S = _ffsub()
        if b is L:
            if what in ("trace", "norm"):
                return self
            raise NotImplementedError("%s over the extension itself is not supported yet" % what)
        r = S.relative(what, self._x, L._F, [S.WORK], _ff_work(what, self._x))
        return PolynomialRing_ff(L._F, var)(r) if isinstance(r, list) else r

    def trace(self, base=None):
        """The trace over base (default: the extension's base)."""
        return self._relative("trace", base)

    def norm(self, base=None):
        """The norm over base (default: the extension's base)."""
        return self._relative("norm", base)

    def minpoly(self, base=None, var="x"):
        """The minimal polynomial over base (default: the extension's base),
        in x (Sage 10.9 prints it in x whatever var is: black-box)."""
        return self._relative("minpoly", base, "x")

    minimal_polynomial = minpoly

    def charpoly(self, base=None, var="x"):
        """The characteristic polynomial over base (default: the extension's base)."""
        return self._relative("charpoly", base, var)


def _is_finite_field(K):
    return isinstance(K, FiniteField_ext) or (isinstance(K, IntegerModRing_) and getattr(K, "_prime", False))


def _ff_char(K):
    return K._n if isinstance(K, IntegerModRing_) else K._p


def _ff_degree(K):
    return 1 if isinstance(K, IntegerModRing_) else K._n


def _ff_embeds(S, K):
    """Whether Sage coerces the finite field S into K: S is K, or S is the
    prime field of K's characteristic, or both are prefix fields (made with
    no name) with deg S | deg K (GF(4) into GF(16, prefix='w'), but not
    GF(4, 'z2') into GF(16))."""
    if S is K:
        return True
    if not (_is_finite_field(S) and _is_finite_field(K)) or _ff_char(S) != _ff_char(K):
        return False
    if _ff_degree(S) == 1:
        return True
    return S._prefix is not None and getattr(K, "_prefix", None) is not None and K._n % S._n == 0


def _ff_common(A, B):
    """The field where the extension fields A and B meet, as Sage finds it: the one the other coerces
    into, or, for prefix fields of one prefix, the prefix field of the lcm degree; else None.

    EXAMPLES::

        sage: from _sage_ff import _ff_common
        sage: _ff_common(GF(4), GF(16)), _ff_common(GF(4), GF(8)), _ff_common(GF(4, 'a'), GF(16))
        (Finite Field in z4 of size 2^4, Finite Field in z6 of size 2^6, None)
    """
    if _ff_embeds(B, A):
        return A
    if _ff_embeds(A, B):
        return B
    if _ff_char(A) != _ff_char(B) or A._prefix is None or A._prefix != B._prefix:
        return None
    return GF(_ff_char(A) ** _m.lcm(A._n, B._n), prefix=A._prefix)


def _ff_bounded(what, A, B):
    """The refusal (a function making it) past the shared core's bounds."""
    return lambda: NotImplementedError("%s of elements of %r and %r is not supported yet (subfields are computed here only in fields of at most %s elements%s)" % (what, A, B, _ffsub().embed_max_text(), _ffsub().work_clause()))


def _ff_convert(x, K):
    """K(x) for x in another finite field: along the coercion into K, or
    back along the one from K, else refused, even for 0 and 1."""
    A = x._parent
    if A._impl == "pari_ffelt" and K._impl != "pari_ffelt" and (A._p, A._n) == (K._p, K._n):
        # (as Sage: by its coordinates in the generator's powers, whatever
        # the target's name or modulus; Sage 10.9 refuses the other way)
        return K._make(x._c)
    S, refuse = _ffsub(), _ff_bounded("a conversion", A, K)
    if _ff_embeds(A, K):
        return S.up(x, K, [S.WORK], refuse)
    if not _ff_embeds(K, A):
        raise TypeError("no natural map from %r to %r" % (A, K))
    y = S.down(x, K, [S.WORK], refuse)
    if y is None:
        raise ValueError("%s does not lie in the subfield %r" % (x, K))
    return y


def _ff_pair(a, b, op):
    """a and b, elements of two finite fields, in their common parent as
    Sage's coercion model finds it: the field the other coerces into, or,
    for prefix fields of one prefix neither in the other, the prefix field
    of the lcm degree (GF(4) + GF(8) in GF(64)); else Sage's error.  One
    budget, admitted before anything is made (_ffsub.admit)."""
    A, B = a._parent, b._parent
    if _ff_char(A) != _ff_char(B):
        _no_coercion(op, a, b)
    if _ff_embeds(B, A) or _ff_embeds(A, B):
        prefix = None
    elif A._prefix is not None and A._prefix == B._prefix:
        prefix = A._prefix
    else:
        _no_coercion(op, a, b)
    S = _ffsub()
    refuse = _ff_bounded("a comparison" if op == "==" else "arithmetic", A, B)
    U, paid = S.admit({id(A): 1, id(B): 1}, [A, B], [S.WORK], refuse, prefix)
    return S.up(a, U, paid, refuse), S.up(b, U, paid, refuse)


class FiniteFieldHomomorphism:
    """A ring morphism between finite fields, as Sage prints it (from Hom,
    hom, subfields, coerce_map_from), applied by the shared core.  Without
    img: the one morphism there is from a prime field, its generator to
    itself (3 to 3 in GF(7) with a primitive modulus).

    EXAMPLES::

        sage: G = GF(7, modulus='primitive'); G.hom(G) == G.coerce_map_from(G) == G.hom([G.gen()], G) == Hom(G, G)[0]
        True
        sage: F.<a> = GF(4); K.<b> = GF(16)
        sage: f = F.hom([b^2 + b], K); f
        Ring morphism:
          From: Finite Field in a of size 2^2
          To:   Finite Field in b of size 2^4
          Defn: a |--> b^2 + b
        sage: f(a + 1), f.im_gens()
        (b^2 + b + 1, [b^2 + b])
    """

    def __init__(self, domain, codomain, img=None, identity=False):
        self._domain, self._codomain, self._identity = domain, codomain, identity
        self._img = codomain(domain._root) if img is None else img

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def im_gens(self):
        return [self._img]

    def is_injective(self):
        return True

    def is_surjective(self):
        return _ff_degree(self._domain) == _ff_degree(self._codomain)

    def section(self):
        """The inverse map, on the image of this one."""
        import _sage_ff_more
        return _sage_ff_more.Section(self)

    def __call__(self, x):
        x = self._domain(x)
        S = _ffsub()
        return S.apply(x, self._codomain, self._img, [S.WORK], _ff_bounded("a map", self._domain, self._codomain))

    def __eq__(self, other):
        if isinstance(other, _parents.Map):
            if not other._only or other._domain is not self._domain:
                return False
            other = FiniteFieldHomomorphism(self._domain, other._codomain)
        if not isinstance(other, FiniteFieldHomomorphism):
            return NotImplemented  # (a Frobenius endomorphism compares)
        return self._domain is other._domain and self._codomain is other._codomain and self._img == other._img

    def __hash__(self):
        return hash((id(self._domain), id(self._codomain)))

    def __repr__(self):
        D, C = self._domain, self._codomain
        if self._identity:
            return "Identity endomorphism of %r" % D
        g = repr(D.gen()) if _ff_degree(D) == 1 else D._name
        if D is C:
            return "Ring endomorphism of %r\n  Defn: %s |--> %r" % (D, g, self._img)
        return "Ring morphism:\n  From: %r\n  To:   %r\n  Defn: %s |--> %r" % (D, C, g, self._img)


class FiniteFieldHomset:
    """Hom(F, K) for finite fields F and K: the field embeddings, Sage's
    order (by the integer representations of the images' negatives),
    computed by the shared core (bounded).

    EXAMPLES::

        sage: F.<a> = GF(4); K.<b> = GF(16)
        sage: H = Hom(F, K); H
        Set of field embeddings from Finite Field in a of size 2^2 to Finite Field in b of size 2^4
        sage: len(H), [f.im_gens()[0] for f in H]
        (2, [b^2 + b, b^2 + b + 1])
        sage: Hom(F, F)
        Automorphism group of Finite Field in a of size 2^2
    """

    def __init__(self, domain, codomain):
        self._domain, self._codomain = domain, codomain

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def __repr__(self):
        if self._domain is self._codomain:
            return "Automorphism group of %r" % self._domain
        return "Set of field embeddings from %r to %r" % (self._domain, self._codomain)

    def list(self):
        D, C = self._domain, self._codomain
        if _ff_char(D) != _ff_char(C) or _ff_degree(C) % _ff_degree(D):
            return []
        if _ff_degree(D) == 1:
            return [FiniteFieldHomomorphism(D, C)]
        S = _ffsub()
        if S.conway_ok(D) and S.conway_ok(C):
            roots = S.conjugates(D, C, [S.WORK], _ff_bounded("embeddings", D, C))
        else:
            import _sage_ff_more
            roots = _sage_ff_more.roots_of_modulus(D, C)
        return [FiniteFieldHomomorphism(D, C, r) for r in roots]

    def __iter__(self):
        return iter(self.list())

    def __len__(self):
        return len(self.list())

    def __getitem__(self, i):
        return self.list()[i]


def Hom(X, Y, category=None):
    """The set of homomorphisms from X to Y (finite fields, number fields or combinatorial free modules).

    EXAMPLES::

        sage: list(Hom(GF(4, 'a'), GF(8, 'c')))
        []
    """
    if _is_finite_field(X) and _is_finite_field(Y):
        return FiniteFieldHomset(X, Y)
    from _sage_nf import NumberField_absolute
    from _sage_nf_relative import _TowerField, _NumberFieldHomset
    fields = (NumberField_absolute, _TowerField)
    if isinstance(X, fields) and isinstance(Y, fields):
        return _NumberFieldHomset(X, Y)
    from _sage_free_module import CombinatorialFreeModule
    if isinstance(X, CombinatorialFreeModule):
        return X._hom(Y, category)
    raise NotImplementedError("Hom of %r and %r is not supported yet" % (X, Y))


def _ff_has_coerce_map_from(self, S):
    """Whether there is a coercion from S into this field (Sage's rule,
    _ff_embeds; the integers coerce into every field)."""
    if _is_finite_field(S):
        return _ff_embeds(S, self)
    if isinstance(S, IntegerModRing_):
        return S._n % self._p == 0
    return S is int or S is _sa().ZZ


def _ff_coerce_map_from(self, S):
    """The coercion from the finite field S, ZZ or Z/nZ into this field, as
    a morphism, or None."""
    if not _is_finite_field(S) or isinstance(S, IntegerModRing_) and not S._is_gf:
        return _natural_map(self, S)  # (Z/p too: is_field() has no part in the answer)
    if not (_is_finite_field(S) and _ff_embeds(S, self)):
        return None
    if S is self:
        return FiniteFieldHomomorphism(self, self, self.gen(), identity=True)
    if _ff_degree(S) == 1:
        return FiniteFieldHomomorphism(S, self)
    Sub = _ffsub()
    return FiniteFieldHomomorphism(S, self, Sub.up(S.gen(), self, [Sub.WORK], _ff_bounded("coercion", S, self)))


def _ff_hom(self, im_gens, codomain=None, check=True):
    """The homomorphism from this field sending its generator to the one
    image in im_gens (a root of its defining polynomial, checked), or, for
    a field, the coercion into it (Sage's errors otherwise)."""
    if _is_finite_field(im_gens):
        if not _ff_embeds(self, im_gens):
            raise TypeError("natural coercion morphism from %r to %r not defined" % (self, im_gens))
        return _ff_coerce_map_from(im_gens, self)
    imgs = list(im_gens)
    if len(imgs) != 1:
        raise ValueError("number of images must equal number of generators")
    C = codomain if codomain is not None else imgs[0].parent()
    # (no field map unless C has a subfield of this degree, check or not:
    # the correctness review CORR-PR53-1; a Horner check alone would admit GF(4) -> GF(9))
    if not _is_finite_field(C) or _ff_char(C) != self._p or _ff_degree(C) % self._n:
        raise ValueError("No embedding of %r into %r" % (self, C))
    img = C(imgs[0])
    if check:
        S = _ffsub()
        p, cn, _ = S.pnq(C)
        S.charge([S.WORK], len(self._f) * (S.mn(p, cn) + cn), _ff_bounded("a map", self, C))
        r = C(0)
        for c in reversed(self._f):
            r = r * img + c
        if r:
            raise ValueError("relations do not all (canonically) map to 0 under map determined by images of generators")
    return FiniteFieldHomomorphism(self, C, img)


def _ff_var_name(name):
    """name as a variable name, or Sage's ValueError."""
    s = str(name)
    if not s:
        raise ValueError("variable name must be nonempty")
    if not s.replace("_", "").isalnum():
        raise ValueError("variable name %r is not alphanumeric" % s)
    if not s[0].isalpha():
        raise ValueError("variable name %r does not start with a letter" % s)
    return s


def _ff_subfields(self, degree=0, name=None):
    """The subfields of this field with their embeddings, by degree (Sage's
    list): the prime field, each proper subfield by its Conway embedding,
    and this field by the identity; computed by the shared core, for fields
    of at most 2^20 elements, admitted as a whole before anything is made
    (the limits review LIMIT-PR53-1).  A proper subfield is named as Sage names it
    (the correctness review CORR-PR53-2): for one degree, name itself; else name with its
    degree appended, or name[degree] for a dict (which must have every
    degree); with no name, the prefix field of a prefix field, else this
    field's name with the degree appended.

    EXAMPLES::

        sage: K.<b> = GF(16)
        sage: [S for S, f in K.subfields()]
        [Finite Field of size 2, Finite Field in b2 of size 2^2, Finite Field in b of size 2^4]
        sage: K.subfields(2, name='v')[0][1]
        Ring morphism:
          From: Finite Field in v of size 2^2
          To:   Finite Field in b of size 2^4
          Defn: v |--> b^2 + b
        sage: [S for S, f in GF(16).subfields(name={1: 'p', 2: 'u', 4: 'v'})]
        [Finite Field of size 2, Finite Field in u of size 2^2, Finite Field in z4 of size 2^4]
    """
    S, n, degree = _ffsub(), self._n, int(degree)
    if degree < 0:
        raise KeyError(degree)
    if degree:
        degrees = [degree] if n % degree == 0 else []
    else:
        degrees = [m for m in range(1, n + 1) if n % m == 0]
    # (the names first: pure, and Sage's errors before anything is made)
    names = {}
    for m in degrees:
        if degree and name is not None:
            given = name
        elif isinstance(name, dict):
            given = name[m]
        elif name is not None:
            given = str(name) + str(m)
        else:
            given = None if self._prefix is not None else self._name + str(m)
        if 1 < m < n:
            names[m] = None if given is None else _ff_var_name(given)
    if not degrees:
        return []
    if not S.conway_ok(self):
        import _sage_ff_more
        return [_sage_ff_more.subfield(self, m, names.get(m)) for m in degrees]
    refuse = lambda: NotImplementedError("subfields of %r are not supported yet (computed here only for fields of at most %s elements%s)" % (self, S.embed_max_text(), S.work_clause()))
    budget = S.subfields_admit(self, degrees, [S.WORK], refuse)
    out = []
    for m in degrees:
        if m == 1:
            P = self._prime_field
            out.append((P, FiniteFieldHomomorphism(P, self)))
        elif m == n:
            out.append((self, FiniteFieldHomomorphism(self, self, self.gen(), identity=True)))
        else:
            sub = GF(self._p ** m, prefix=self._prefix) if names[m] is None else GF(self._p ** m, names[m])
            out.append((sub, FiniteFieldHomomorphism(sub, self, S.up(sub.gen(), self, budget, refuse))))
    return out


def _zmod_has_coerce_map_from(self, S):
    """Whether there is a coercion from S into Z/nZ: from itself, the
    integers, and Z/mZ with n | m; from no extension field (GF(2) has
    none from GF(16), as in Sage)."""
    if S is self or S is int or repr(S) == "Integer Ring":
        return True
    if isinstance(S, IntegerModRing_):
        return S._n % self._n == 0
    return False


class _ResidueMap(_parents.Map):
    """A coercion from residues, whose arguments are first reduced: 1/2 has no residue modulo 6."""

    _only = True  # (Z/nZ has one morphism to a ring at most)

    def __call__(self, x):
        return self._call_(x if self._in_domain(x) else self._domain(x))

    def __repr__(self):
        return _parents.Map.__repr__(self) + ("\n  Defn: 1 |--> 1" if self._kind == "Ring morphism" else "")


def _natural_map(K, S):
    """The coercion from ZZ, int, Z/mZ or GF(p) into the residue ring or finite field K, or None.

    EXAMPLES::

        sage: Zmod(7).coerce_map_from(GF(7)) is None, Zmod(1).coerce_map_from(GF(5)) is None
        (True, True)
        sage: GF(7).coerce_map_from(int).is_injective(), Zmod(6).coerce_map_from(Zmod(6))
        (False, Identity endomorphism of Ring of integers modulo 6)
        sage: try: GF(9).coerce_map_from(Zmod(6))(1/2)
        ....: except ZeroDivisionError: print("ZeroDivisionError")
        ZeroDivisionError
    """
    if S is K:
        return _parents.IdentityMorphism(K)
    if not K.has_coerce_map_from(S):
        return None
    if isinstance(S, IntegerModRing_) and S._is_gf and isinstance(K, IntegerModRing_) and (not K._is_gf or S._impl != "modn"):
        return None  # (in Sage GF(p) has a map from Z/n with p | n, but none to it, nor to GF(p) from its givaro and ntl kinds)
    residues, extension = isinstance(S, IntegerModRing_), isinstance(K, FiniteField_ext)
    if S is int:
        return _parents.Map(int, K, kind="Coercion map" if extension else "Native morphism", injective=False)
    kind = "Natural morphism" if not extension else "Ring morphism" if residues else "Coercion map"
    return (_ResidueMap if residues else _parents.Map)(S, K, kind=kind, injective=residues and S._n == int(K.characteristic()),
                        surjective=isinstance(K, IntegerModRing_))


def _zmod_coerce_map_from(self, S):
    """The coercion from S into this ring, or None.

    EXAMPLES::

        sage: f = GF(5).coerce_map_from(ZZ); f
        Natural morphism:
          From: Integer Ring
          To:   Finite Field of size 5
        sage: f(7)
        2
        sage: GF(9).coerce_map_from(Zmod(6))(5), GF(5).coerce_map_from(QQ) is None
        (2, True)
    """
    if S is self and self._is_gf:
        return FiniteFieldHomomorphism(self, self, identity=True)
    return _natural_map(self, S)


def _zmod_hom(self, im_gens, codomain=None, check=True):
    """The homomorphism from this prime field sending its generator (1, or the
    root of its modulus) to the one image in im_gens (that residue, checked), or, for a field, the coercion into it; Sage's
    errors otherwise (No embedding into another characteristic, check or
    not).  O(1): no budget.

    EXAMPLES::

        sage: B.<b> = GF(16)
        sage: GF(2).hom([B(1)], B)
        Ring morphism:
          From: Finite Field of size 2
          To:   Finite Field in b of size 2^4
          Defn: 1 |--> 1
        sage: K = GF(7, modulus='primitive'); f = K.hom([K.gen()], K); f
        Ring endomorphism of Finite Field of size 7
          Defn: 3 |--> 3
        sage: f(K(2))
        2
    """
    if not getattr(self, "_prime", False):
        raise NotImplementedError("hom from %r is not supported yet" % self)
    if _is_finite_field(im_gens):
        if _ff_char(im_gens) != self._n:
            raise TypeError("natural coercion morphism from %r to %r not defined" % (self, im_gens))
        return FiniteFieldHomomorphism(self, im_gens, identity=im_gens is self)
    imgs = list(im_gens)
    if len(imgs) != 1:
        raise ValueError("number of images must equal number of generators")
    C = codomain if codomain is not None else (imgs[0].parent() if hasattr(imgs[0], "parent") else self)
    if not _is_finite_field(C) or _ff_char(C) != self._n:
        raise ValueError("No embedding of %r into %r" % (self, C))
    img = C(imgs[0])
    if check and img != C(self._root):
        raise ValueError("relations do not all (canonically) map to 0 under map determined by images of generators")
    return FiniteFieldHomomorphism(self, C, img)


def _zmod_subfields(self, degree=0, name=None):
    """The subfields of this prime field: GF(p), itself by the identity (Sage's
    list; KeyError for a negative degree).  O(1), any size.

    EXAMPLES::

        sage: G = GF(7, modulus='primitive'); P, f = G.subfields()[0]; P is GF(7), f == G.coerce_map_from(P)
        (True, True)
    """
    if not getattr(self, "_prime", False):
        raise AttributeError("'IntegerModRing_' object has no attribute 'subfields'")
    degree = int(degree)
    if degree < 0:
        raise KeyError(degree)
    if degree > 1:
        return []
    P = self.prime_subfield()
    return [(P, self.coerce_map_from(P) if self._impl == "modn" else FiniteFieldHomomorphism(P, self))]


IntegerModRing_.hom = _zmod_hom
IntegerModRing_.subfields = _zmod_subfields
IntegerModRing_.has_coerce_map_from = _zmod_has_coerce_map_from
IntegerModRing_.coerce_map_from = _zmod_coerce_map_from
FiniteField_ext.has_coerce_map_from = _ff_has_coerce_map_from
FiniteField_ext.coerce_map_from = _ff_coerce_map_from
FiniteField_ext.hom = _ff_hom
FiniteField_ext.subfields = _ff_subfields
FiniteField_ext.extension = _ff_extension
IntegerModRing_.extension = _ff_extension
FiniteField_ext.over = _ff_over


def _ff_frobenius_endomorphism(self, n=1):
    """The automorphism x |--> x^(p^n) of this field.

    EXAMPLES::

        sage: K.<a> = GF(4); K.frobenius_endomorphism()
        Frobenius endomorphism a |--> a^2 on Finite Field in a of size 2^2
    """
    import _sage_ff_more
    return _sage_ff_more.frobenius_endomorphism(self, n)


def _ff_embeddings(self, K):
    """The field embeddings of this field into K, the coercion first when
    there is one, then in Hom's order.

    EXAMPLES::

        sage: len(GF(4).embeddings(GF(16))), GF(4).embeddings(GF(8))
        (2, [])
        sage: B.<b> = GF(9); [f(b) for f in B.embeddings(B)]
        [b, 2*b + 1]
    """
    if not _is_finite_field(K):
        return []
    fs = Hom(self, K).list()
    if len(fs) > 1 and _ff_embeds(self, K):
        c = _ff_coerce_map_from(K, self)
        fs.sort(key=lambda f: f != c)
    return fs


def _ff_subfield(self, degree, name=None, map=False):
    """The subfield of the given degree (map=True: with its embedding).

    EXAMPLES::

        sage: GF(16).subfield(2), GF(16, 'b').subfield(2, 'c')
        (Finite Field in z2 of size 2^2, Finite Field in c of size 2^2)
    """
    if not _is_finite_field(self):
        raise AttributeError("'IntegerModRing_' object has no attribute 'subfield'")
    k = int(_Integer(degree))
    if k < 1 or _ff_degree(self) % k:
        raise ValueError("no subfield of order %d^%d" % (_ff_char(self), k))
    pair = self.subfields(k, name)[0]
    return pair if map else pair[0]


def _zmod_frobenius_endomorphism(self, n=1):
    """The identity of this prime field."""
    if not getattr(self, "_prime", False):
        raise AttributeError("%s object has no attribute %s" % ("'IntegerModRing_'", "'frobenius_endomorphism'"))
    return _ff_frobenius_endomorphism(self, n)


IntegerModRing_.frobenius_endomorphism = _zmod_frobenius_endomorphism
FiniteField_ext.frobenius_endomorphism = _ff_frobenius_endomorphism
FiniteField_ext.embeddings = _ff_embeddings
IntegerModRing_.embeddings = _ff_embeddings
FiniteField_ext.subfield = _ff_subfield
IntegerModRing_.subfield = _ff_subfield


# ------------------------------------------------------------------ polynomials over finite fields

_POLY_RINGS = {}


def _poly_ring_from_names(base, names):
    if isinstance(names, list):
        # GF(7)[['T']]: power series
        import _sage_series
        return _sage_series._series_ring_from_list(base, names)
    # (each name as given is checked as Sage checks it: GF(5)[('a{b',)] and
    # Zmod(6)['x', '_y'] are refused)
    import _sage_poly
    names = _sage_poly.ring_names(names.strip() if isinstance(names, str) else names)
    if len(names) != 1:
        import _sage_mpoly
        return _sage_mpoly.MPolynomialRing(base, None, names)
    return PolynomialRing_ff(base, names[0])


class PolynomialRing_ff_(_ParentMethods):
    """Univariate polynomials over GF(q) or Z/nZ.

    EXAMPLES::

        sage: R.<x> = GF(7)[]; R
        Univariate Polynomial Ring in x over Finite Field of size 7
    """

    def __init__(self, base, name, sparse=False, implementation=None):
        self._base = base
        self._name = name
        self._sparse = sparse
        self._implementation = implementation

    def _gcd_is_monic(self):
        """Whether gcd and xgcd with a zero operand are monic: not in the
        default dense rings over a finite field or Z/n, except over a prime
        field past a machine word."""
        B = self._base
        return (self._sparse or self._implementation is not None or not isinstance(B, (IntegerModRing_, FiniteField_ext))
                or isinstance(B, IntegerModRing_) and B._n >> 64 != 0 and B.is_field())

    def _refuse_gcd(self, what):
        """Refuse what (a gcd or an xgcd) over Z/n, n composite, in sparse and NTL rings, as Sage; a gcd with 1 is 1 there
        and isn't refused.

        EXAMPLES::

            sage: x = PolynomialRing(Zmod(12), 'x', sparse=True).gen(); (2*x + 3).gcd(x - x)
            Traceback (most recent call last):
            ...
            NotImplementedError: Ring of integers modulo 12 does not provide a gcd implementation for univariate polynomials
            sage: x = PolynomialRing(Zmod(12), 'x', sparse=True).gen(); (2*x + 3).gcd(1), (x + 1).inverse_mod(x^2)
            (1, 11*x + 1)
        """
        if (self._sparse or self._implementation == "NTL") and not self._base.is_field():
            raise NotImplementedError("%r does not provide %s implementation for univariate polynomials" % (self._base, what))

    def is_sparse(self):
        """Whether this parent was requested as sparse.

        EXAMPLES::

            sage: PolynomialRing(GF(7), 'v', sparse=True).is_sparse()
            True
        """
        return self._sparse

    def __repr__(self):
        prefix = "Sparse " if self._sparse else ""
        suffix = ""
        if not self._sparse:
            if self._implementation == "NTL":
                suffix = " (using NTL)"
            elif self._implementation is None and _is_ff_base(self._base) and self._base.order() == 2:
                suffix = " (using GF2X)"
        return "%sUnivariate Polynomial Ring in %s over %r%s" % (prefix, self._name, self._base, suffix)

    def base_ring(self):
        """The coefficient field.

        EXAMPLES::

            sage: GF(7)['x'].base_ring()
            Finite Field of size 7
        """
        return self._base

    def characteristic(self):
        """The characteristic.

        EXAMPLES::

            sage: GF(7)['x'].characteristic()
            7
        """
        return self._base.characteristic()

    def change_ring(self, R):
        """The polynomial ring over R in the same variable.

        EXAMPLES::

            sage: GF(4, 'a')['t'].change_ring(GF(2))
            Univariate Polynomial Ring in t over Finite Field of size 2 (using GF2X)
        """
        return _sa().PolynomialRing(R, self._name, sparse=self._sparse, _internal=True)

    @property
    def lagrange_polynomial(self):
        """The polynomial of degree less than n through n points (over a
        field: Z/nZ[x] for composite n has no such method, as in Sage).

        EXAMPLES::

            sage: R = GF(5)['x']
            sage: R.lagrange_polynomial([(0, 1), (1, 2), (2, 7)]), R.lagrange_polynomial([])
            (2*x^2 + 4*x + 1, 0)
            sage: R.lagrange_polynomial([(0, 1), (0, 2)])
            Traceback (most recent call last):
            ...
            ZeroDivisionError: inverse of Mod(0, 5) does not exist
        """
        B = self._base
        if not B.is_field():
            raise AttributeError("'PolynomialRing_dense_mod_n_with_category' object has no attribute 'lagrange_polynomial'")
        if isinstance(B, IntegerModRing_):
            p = int(B._n)
            zero = "inverse of Mod(0, %d) does not exist" % p
            pari = "impossible inverse in Fl_inv: Mod(0, %d)" % p if p < 1 << 63 else "impossible inverse in Fp_inv: Mod(%d, %d)" % (p, p)
        else:
            zero, pari = "division by zero in finite field", "impossible inverse in Flxq_inv: 0"

        def lagrange_polynomial(points, algorithm="divided_difference", previous_row=None):
            from _sage_polyops import _lagrange
            return _lagrange(self, points, algorithm, previous_row, zero, lambda y: pari)
        return lagrange_polynomial

    def variable_name(self):
        """The variable name.

        EXAMPLES::

            sage: GF(7)['t'].variable_name()
            't' 
        """
        return self._name

    def variable_names(self):
        return (self._name,)

    def gen(self, i=0):
        """The variable.

        EXAMPLES::

            sage: GF(7)['t'].gen()
            t
            sage: GF(7)['t'].gen(1)
            Traceback (most recent call last):
            ...
            IndexError: generator n not defined
        """
        if i != 0:
            raise IndexError("generator n not defined")
        if isinstance(self._base, IntegerModRing_) and self._base._n == 1:
            # The distinguished generator prints by name, even though
            # its coefficient list is empty and it equals zero.
            if not hasattr(self, "_zero_gen"):
                self._zero_gen = Polynomial_ff(self, [])
            return self._zero_gen
        return Polynomial_ff(self, [self._base.zero(), self._base.one()])

    def gens(self):
        """(variable,).

        EXAMPLES::

            sage: GF(7)['t'].gens()
            (t,)
        """
        return (self.gen(),)

    def _first_ngens(self, k):
        return self.gens()[:k]

    def ngens(self):
        """1.

        EXAMPLES::

            sage: GF(7)['t'].ngens()
            1
        """
        return 1

    def is_field(self, proof=True):
        """False.

        EXAMPLES::

            sage: GF(7)['t'].is_field()
            False
        """
        return False

    def __call__(self, x=0):
        """Convert a coefficient list (constant first), a constant or a polynomial.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; R([1, 2, 3]), R(9)
            (3*x^2 + 2*x + 1, 2)

        Another object with list() and degree() is not a polynomial::

            sage: class Coefficients:
            ....:     def degree(self): return 1
            ....:     def list(self): return [1, 2]
            sage: for v in (Coefficients(), Integers(9)):
            ....:     try:
            ....:         R(v)
            ....:     except TypeError:
            ....:         print("TypeError")
            TypeError
            TypeError

        ... unless it converts as an integer by its ``_integer_``; never by
        ``int()`` or ``lift()``::

            sage: class Four:
            ....:     def degree(self): return 0
            ....:     def list(self): return [4]
            ....:     def _integer_(self, ring): return ring(4)
            sage: R(Four())
            4
            sage: class Int(Coefficients):
            ....:     def __int__(self): return 4
            sage: class Lift(Coefficients):
            ....:     def lift(self): return self
            sage: for v in (Int(), Lift()):
            ....:     try:
            ....:         R(v)
            ....:     except TypeError:
            ....:         print("TypeError")
            TypeError
            TypeError

        An integer by ``__index__``, or an int or float subclass, is its
        number::

            sage: class Indexed:
            ....:     def degree(self): return 0
            ....:     def list(self): return [4]
            ....:     def __index__(self): return 4
            sage: class TaggedInt(int):
            ....:     def degree(self): return 0
            ....:     def list(self): return [int(self)]
            sage: class TaggedFloat(float):
            ....:     def degree(self): return 0
            ....:     def list(self): return [float(self)]
            sage: R(Indexed()), R(TaggedInt(4)), R(TaggedFloat(4.0))
            (4, 4, 4)
        """
        B = self._base
        if isinstance(x, dict):
            from _sage_poly import _dict_coeffs
            # Moduli beyond an unsigned word use the list-indexed
            # constructor, with scalar coefficients rather than blocks.
            indexed = isinstance(B, IntegerModRing_) and B._n.bit_length() > 64
            return Polynomial_ff(self, _dict_coeffs(B, x, indexed=indexed))
        if isinstance(x, Polynomial_ff):
            if x._ring is self:
                return x
            return Polynomial_ff(self, [B(c) for c in x._c])
        if type(x).__name__ == "Series":
            from _sage_poly import _series_list
            return self(_series_list(x, self))
        if type(x).__name__ in ("Vector", "FFVector"):
            nf = _sys.modules.get("_sage_nf")
            if nf is not None and nf._is_tower_field(B):
                return Polynomial_ff(self, [B(x)])
            raise TypeError("unable to convert %r to an element of %r" % (x, self))
        if isinstance(x, (list, tuple, range)):
            if type(x).__name__ == "_ContinuedFraction":
                return x._element_of(self)
            from _sage_poly import _coefficients
            return Polynomial_ff(self, [B(c) for c in _coefficients(B, x)])
        if x is None:
            return self([x])
        if type(x).__name__ == "MPolynomial":
            from _sage_poly import _dict_coeffs, _mpoly_coeffs
            if isinstance(B, FiniteField_ext) and x.parent().base_ring() is _sa().SR:
                raise TypeError("unable to convert %s to %r" % (x, B))
            return Polynomial_ff(self, _dict_coeffs(B, _mpoly_coeffs(x, self._name)))
        if type(x).__name__ == "FractionFieldElement":
            return _frac._fraction_polynomial(self, x)
        if isinstance(x, str):
            if isinstance(B, IntegerModRing_) and not B.is_field():
                return _eval_str_modn(x, self)
            # (None is Sage's zero over an extension field)
            if _python_words(x) and (isinstance(B, IntegerModRing_) or x.strip() != "None"):
                raise TypeError("unable to convert %r to an element of %r" % (x, self))
            r = _comparison_modn(x, self)
            if r is not None:
                return Polynomial_ff(self, [B(r)])
            if x.strip() == "None":
                return self(None)
            nf = _sys.modules.get("_sage_nf")
            if nf is not None and nf._is_tower_field(B):
                r = _eval_str(x, self._name, self.gen(), lambda n: Polynomial_ff(self, [B(n)]), decimals="exact", implied=True, negative=True)
                if isinstance(r, (list, tuple, set, dict)):
                    raise SyntaxError("unable to convert %r to an element of %r" % (x, self))
                return r if isinstance(r, Polynomial_ff) and r._ring is self else self(r)
            names = {B.variable_name(): Polynomial_ff(self, [B.gen()])} if type(B).__name__ == "FiniteField_ext" else None
            return _eval_str_field(x, self, names)
        from _sage_poly import _symbolic_poly
        p = _symbolic_poly(x, self)
        if p is not None:
            return p
        if _has_coefficients(x):
            return Polynomial_ff(self, [B(c) for c in x.list()])
        if hasattr(x, "list") and hasattr(x, "degree") and not isinstance(x, (FiniteFieldElement, IntegerMod, int, float)):
            # (another object that only looks like a polynomial converts as an integer by its __index__ or _integer_,
            # as in Sage, and is refused otherwise: never by its list(), int() or lift(); an int or float subclass is
            # its number (Codex, #10592))
            if hasattr(x, "__index__"):
                return Polynomial_ff(self, [B(x.__index__())])
            if not hasattr(x, "_integer_"):
                raise TypeError("unable to convert %r to %r" % (x, self))
            return Polynomial_ff(self, [B(x._integer_(_sa().ZZ))])
        if type(x).__name__ == "FractionFieldElement":
            # (a quotient of this ring, or of integer polynomials, with a unit for its denominator, as Sage)
            S = x.parent().ring()
            if S is self or S.base_ring() is _sa().ZZ and S.variable_names() == (self._name,):
                n, d = x.numerator(), x.denominator()
                if d == 1:
                    return self(n)
                if S is self and d.degree() == 0:
                    return self(n) * ~d[0]
            raise TypeError("unable to convert %r to %r" % (x, self))
        return Polynomial_ff(self, [B(x)])

    def __eq__(self, other):
        return (isinstance(other, PolynomialRing_ff_) and other._base is self._base
                and other._name == self._name and other._sparse == self._sparse
                and other._implementation == self._implementation)

    def __hash__(self):
        return hash((self._name, repr(self._base), self._sparse, self._implementation))

    def random_element(self, degree=(-1, 2), monic=False, *args, **kwds):
        """A random polynomial of the given degree.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; R.random_element(3).degree() <= 3
            True
        """
        from _sage_poly import _random_polynomial
        return _random_polynomial(self, degree, monic, args, kwds)

    def polynomials(self, of_degree=None, max_degree=None):
        """Enumerate by degree and then by coefficients, constant fastest.

        EXAMPLES::

            sage: list(GF(2)['v'].polynomials(max_degree=1))
            [0, 1, v, v + 1]
        """
        if (of_degree is None) == (max_degree is None):
            raise ValueError("you should pass exactly one of of_degree and max_degree")
        from _sage_poly import _degree_index
        if max_degree is not None:
            return self._polynomials(range(_degree_index(max_degree) + 1), True)
        return self._polynomials((max(0, _degree_index(of_degree)),), False)

    def _polynomials(self, degrees, include_zero):
        from _sage_poly import _EACH_MADE, _admit_terms
        if include_zero:
            yield self(0)
        for d in degrees:
            _admit_terms(d + 1, "Enumerating polynomials of degree %d" % d, _EACH_MADE)
            for lead in self._base:
                if not lead:
                    continue
                # Carry in field iteration order, without listing the field.
                digits = [iter(self._base) for _ in range(d)]
                c = [next(it) for it in digits] + [lead]
                while True:
                    yield Polynomial_ff(self, c)
                    for i, it in enumerate(digits):
                        v = next(it, None)
                        if v is not None:
                            c[i] = v
                            break
                        digits[i] = iter(self._base)
                        c[i] = next(digits[i])
                    else:
                        break

    def irreducible_element(self, n, algorithm=None):
        """An irreducible polynomial of degree n (the Conway polynomial over a
        prime field when available, else the least irreducible one; with
        algorithm='first_lexicographic', the first in monics() order).

        EXAMPLES::

            sage: GF(5)['x'].irreducible_element(3)
            x^3 + 3*x + 3
            sage: GF(5)['x'].irreducible_element(3, algorithm='first_lexicographic')
            x^3 + x + 1
        """
        B = self._base
        if int(n) < 1:
            raise ValueError("degree must be at least 1")
        if algorithm not in (None, "first_lexicographic"):
            raise NotImplementedError("irreducible_element with algorithm=%r is not supported yet (only 'first_lexicographic')" % algorithm)
        if algorithm is None and isinstance(B, IntegerModRing_) and B.is_field():
            try:
                return self(_conway(B._n, int(n)))
            except NotImplementedError:
                pass
        for f in self._monic_polys(int(n)):
            if f.is_irreducible():
                return f
        raise ArithmeticError("no irreducible polynomial")

    def monics(self, of_degree=None, max_degree=None):
        """The monic polynomials of one degree, or of every degree up to a
        bound, in Sage's order (by degree; then the coefficients from x^(n-1)
        down, each in the field's own order).

        EXAMPLES::

            sage: T.<z> = GF(2)[]; list(T.monics(of_degree=2))
            [z^2, z^2 + 1, z^2 + z, z^2 + z + 1]
            sage: list(GF(3)['u'].monics(max_degree=1))
            [1, u, u + 1, u + 2]
        """
        if (of_degree is None) == (max_degree is None):
            raise ValueError("you should pass exactly one of of_degree and max_degree")
        lo, hi = (int(of_degree), int(of_degree)) if of_degree is not None else (0, int(max_degree))
        for d in range(lo, hi + 1):
            for f in self._monic_polys(d):
                yield f

    def cyclotomic_polynomial(self, n):
        """The n-th cyclotomic polynomial, prod over d | n of (x^d - 1)^mu(n/d),
        in this ring.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; R.cyclotomic_polynomial(12), R.cyclotomic_polynomial(1)
            (x^4 + 100*x^2 + 1, x + 100)
            sage: GF(2)['z'].cyclotomic_polynomial(12)
            z^4 + z^2 + 1
        """
        from _sage_nt_more import _cyclotomic_coeffs
        return self(_cyclotomic_coeffs(n))

    def _monic_polys(self, n):
        els = list(self._base)
        q = len(els)
        for idx in range(q ** n):
            c = []
            t = idx
            for _ in range(n):
                c.append(els[t % q])
                t //= q
            yield Polynomial_ff(self, c + [self._base.one()])

    def __iter__(self):
        raise NotImplementedError("object does not support iteration")

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: GF(5)['x'][['y']]
            Power Series Ring in y over Univariate Polynomial Ring in x over Finite Field of size 5
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)


def PolynomialRing_ff(base, name="x", sparse=False, implementation=None):
    """The univariate polynomial ring over a finite field or Z/nZ (what
    PolynomialRing(GF(q), name) and GF(q)[name] return).

    EXAMPLES::

        sage: PolynomialRing(GF(5), 'z')  # indirect doctest
        Univariate Polynomial Ring in z over Finite Field of size 5
    """
    if sparse or implementation in ("GF2X", "singular"):
        implementation = None
    elif implementation == "NTL" and (isinstance(base, FiniteField_ext) or base._n == 2):
        implementation = None
    elif implementation == "FLINT" and base._n != 2:
        implementation = None
    key = (id(base), name, sparse, implementation)
    if key not in _POLY_RINGS:
        _POLY_RINGS[key] = (base, PolynomialRing_ff_(base, name, sparse, implementation))
    return _POLY_RINGS[key][1]


def _is_ff_base(base):
    return isinstance(base, (IntegerModRing_, FiniteField_ext))


def _both_algebraic(f, g):
    return all(type(p.base_ring()).__name__ in ("_AlgebraicField", "_AlgebraicRealField") for p in (f, g))


def _foreign_series(s, name):
    """Whether s is a series in a variable other than name whose coefficients
    are numbers, residues or p-adic numbers: it meets no polynomial in name,
    where a series over GF(5)['y'] does.  Refused here, as the reflected
    operators of the series would read the polynomial in their own variable.

    EXAMPLES::

        sage: y = GF(5)['y'].gen(); t = GF(5)[['t']].gen()
        sage: y == t, y*GF(5)['y'][['t']].gen()
        (False, y*t)
        sage: y + t
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Univariate Polynomial Ring in y over Finite Field of size 5' and 'Power Series Ring in t over Finite Field of size 5'
    """
    if type(s).__name__ != "Series" or s.parent().variable_name() == name:
        return False
    from _sage_poly import QQ, ZZ
    B = s.parent().base_ring()
    return B is ZZ or B is QQ or _is_ff_base(B) or type(B).__name__.startswith("pAdic")


def _acts_on_residues(b, B, op, name):
    """Whether b, neither a residue, a fraction nor a polynomial, may meet a
    polynomial over B, a finite field or ZZ/n: integers do, and a series in the polynomial's variable, name. B(b) also reads an
    algebraic number, a p-adic number, a power series or a list, which no
    coercion takes to B. A p-adic integer still multiplies: ZZ_p maps onto
    ZZ/p^k.

    EXAMPLES::

        sage: y = GF(5)['y'].gen()
        sage: for c in (AA(2), Qp(5)(3), GF(5)[['t']].gen()):
        ....:     try: print(y + c)
        ....:     except TypeError: print('TypeError')
        TypeError
        TypeError
        TypeError
        sage: y == Zp(5)['y'].gen(), y + 7
        (False, y + 2)
        sage: y*Zp(5)(3)  # sagebrush only (Sage: over Zp(5)/(5), a copy of GF(5))
        3*y
    """
    parent = getattr(b, "parent", None)
    if not callable(parent):
        return hasattr(type(b), "__index__")
    P = parent()
    if type(b).__name__ == "Series":
        return P.variable_name() == name
    from _sage_poly import ZZ
    if P is ZZ:
        return True
    if op != "*" or type(P).__name__ != "pAdicRingCappedRelative":
        return False
    n, p = B.characteristic(), P.prime()
    while n % p == 0:
        n //= p
    return n == 1


def _not_invertible(B):
    """inverse_mod's error over the field B, as Sage's."""
    return ArithmeticError("element is non-invertible") if _is_ff_base(B) else ValueError("Impossible inverse modulo")


def _apart_towers(A, B):
    """Whether A and B are relative number fields of which neither coerces into the other."""
    nf = _sys.modules.get("_sage_nf")
    return (nf is not None and nf._is_tower_field(A) and nf._is_tower_field(B)
            and not A.has_coerce_map_from(B) and not B.has_coerce_map_from(A))


class Polynomial_ff:
    """A polynomial over GF(q) or Z/nZ.

    EXAMPLES::

        sage: R.<x> = GF(7)[]
        sage: pow(x, -2, x)
        0
        sage: pow(Zmod(8)['x'].gen(), 0, GF(2)['x'](1))
        0
        sage: pow(GF(9)['x'].gen(), 2, QQ(0))
        Traceback (most recent call last):
        ...
        ZeroDivisionError: modulus must be nonzero
        sage: GF(3)['x'](1) == GF(3)['y'](1)
        False
        sage: pow(x, -2, x^2)
        Traceback (most recent call last):
        ...
        ZeroDivisionError: fraction has denominator 0
        sage: x + GF(7)(1/2)
        x + 4
        sage: x + 1/2
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Univariate Polynomial Ring in x over Finite Field of size 7' and 'Rational Field'
        sage: x^(3/2)
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
        sage: f = x^6 + 3*x + 5; f.factor(), f.roots()
        ((x + 2)^2 * (x^4 + 3*x^3 + 5*x^2 + 3*x + 3), [(5, 2)])
    """

    # (an element of a ring: iterable, as Sage's, but an entry, never a matrix or vector row)
    _sb_ring_element = True

    # _raw: the coefficients as an array('Q') of words, when the engine made
    # the polynomial; _c is then unset until something asks for it
    # (__getattr__), so a chain of engine operations makes no coefficient
    # objects
    __slots__ = ("_ring", "_c", "_raw")

    def __init__(self, ring, coeffs):
        c = list(coeffs)
        while c and not c[-1]:
            c.pop()
        self._ring = ring
        self._c = c
        self._raw = None

    def __getattr__(self, name):
        # (only for a slot not yet set: _c of a polynomial the engine made)
        if name != "_c":
            raise AttributeError(name)
        B = self._ring._base
        c = self._c = [_elt(B, v) for v in self._raw]
        return c

    # ---- data
    def __invert__(self):
        """1/self, in the field of fractions.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; ~(2*x), ~R(2)
            (3/x, 3)
        """
        return self.parent().fraction_field()(1) / self

    def is_unit(self):
        """Whether the polynomial has an inverse in its ring.

        EXAMPLES::

            sage: R.<x> = Zmod(8)[]; (4*x + 3).is_unit(), (x + 1).is_unit(), GF(5)['x'](2).is_unit(), R(2).is_unit()
            (True, False, True, False)
        """
        from _sage_polyops import _is_unit
        return _is_unit(self)

    def is_constant(self):
        """Whether the degree is at most 0.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; x.is_constant(), R(3).is_constant(), R(0).is_constant()
            (False, True, True)
        """
        return self.degree() <= 0

    def parent(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x + 1).parent()
            Univariate Polynomial Ring in x over Finite Field of size 7
        """
        return self._ring

    def base_ring(self):
        """The coefficient field.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x + 1).base_ring()
            Finite Field of size 7
        """
        return self._ring._base

    def degree(self):
        """The degree (-1 for 0).

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (x^3 + 1).degree()
            3
        """
        return _flen(self) - 1

    def list(self):
        """Coefficients, constant first.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (2*x^2 + 3).list(), R(0).list()
            ([3, 0, 2], [])
        """
        # (the zero polynomial's list is empty, as Sage's)
        return list(self._c)

    def coefficients(self, sparse=True):
        """The nonzero coefficients (sparse=False: all), constant first.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^3 + 2).coefficients(), (x^3 + 2).coefficients(sparse=False)
            ([2, 1], [2, 0, 0, 1])
        """
        return [c for c in self._c if c] if sparse else self.list()

    def leading_coefficient(self):
        """The leading coefficient.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (3*x^2 + 1).leading_coefficient(), (3*x^2 + 1).lc()
            (3, 3)
        """
        return self._c[-1] if self._c else self._ring._base.zero()

    lc = leading_coefficient

    def constant_coefficient(self):
        """The constant term.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (3*x^2 + 1).constant_coefficient()
            1
        """
        return self._c[0] if self._c else self._ring._base.zero()

    def __iter__(self):
        """The coefficients, constant first, as list() (iteration by index
        alone would never end: a coefficient past the degree is 0).

        EXAMPLES::

            sage: list(Zmod(2)['a'].gen()), [c for c in GF(5)['x']([4, 0, 2])]
            ([0, 1], [4, 0, 2])
        """
        return iter(self.list())

    def variables(self):
        """The generator if it occurs."""
        return (self._ring.gen(),) if self.degree() > 0 else ()

    def items(self):
        """Pairs of exponents and nonzero coefficients."""
        return {i: c for i, c in enumerate(self._c) if c}.items()

    def __getitem__(self, i):
        if isinstance(i, slice):
            from _sage_poly import _polynomial_slice
            return _polynomial_slice(self, i)
        i = _parents.coefficient_index(i)
        return self._c[i] if 0 <= i < len(self._c) else self._ring._base.zero()

    def variable_name(self):
        """The variable name.

        EXAMPLES::

            sage: R.<t> = GF(7)[]; (t + 1).variable_name()
            't' 
        """
        return self._ring._name

    def is_zero(self):
        """Whether 0.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; R(7).is_zero(), x.is_zero()
            (True, False)
        """
        return not self._c

    def __bool__(self):
        return bool(self._c)

    def is_monic(self):
        """Whether the leading coefficient is 1.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x + 3).is_monic(), (2*x).is_monic()
            (True, False)
        """
        return bool(self._c) and self._c[-1] == 1

    def __repr__(self):
        name = self._ring._name
        if not self._c:
            return name if getattr(self._ring, "_zero_gen", None) is self else "0"
        terms = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if not c:
                continue
            s = repr(c)
            if i == 0:
                terms.append(s)
                continue
            mon = name if i == 1 else "%s^%d" % (name, i)
            if s == "1" or (s == "1.0" and self._ring._base is _sa().RDF):
                terms.append(mon)
            elif s == "-1":
                terms.append("-" + mon)
            elif s == "-1.0" and self._ring._base is _sa().RDF:
                terms.append("-" + mon)
            else:
                if " " in s:
                    s = "(" + s + ")"
                terms.append("%s*%s" % (s, mon))
        out = " + ".join(terms)
        return out.replace("+ -", "- ")

    def _latex_(self):
        """LaTeX, as Sage writes it: every exponent braced (x^{10}, not
        x^10), a coefficient of several terms in \\left( \\right).

        EXAMPLES::

            sage: R.<x> = GF(7)[]; latex(x^15 + 3*x^10 + 1)
            x^{15} + 3 x^{10} + 1
            sage: K.<a> = GF(49); S.<y> = K[]; latex(3*a*y^2 + (a + 1)*y + a)
            3 a y^{2} + \\left(a + 1\\right) y + a
        """
        from _sage_poly import _latex_univariate
        from _sage_expr import latex
        terms = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if isinstance(c, FiniteFieldElement):
                # (one pass over an element of GF(q) gives its terms: none for 0, and a
                # coefficient of several terms goes in \left( \right))
                t = c._latex_terms()
                if t:
                    terms.append((_latex_univariate(t, c._parent._name), len(t) > 1, i))
            elif c:
                terms.append((str(latex(c)), False, i))
        return _latex_univariate(terms, self._ring._name)

    def __hash__(self):
        # the canonical polynomial hash, as for a multivariate polynomial it
        # equals (R2-API-F1)
        from _sage_poly import poly_hash
        n = self._ring._name
        return poly_hash({((n, i),) if i else (): c for i, c in enumerate(self._c)})

    # ---- arithmetic
    def _common_ring(self, b):
        if self._ring is b._ring:
            return self._ring
        # Dense wins over sparse. Between two dense implementations
        # (default and NTL), both coercions exist and the left wins.
        return b._ring if self._ring._sparse else self._ring

    def _coerce(self, b):
        if b is None or isinstance(b, (str, bytes, dict, set, frozenset)):
            return None  # (R(None) is 0 when asked for; no operand becomes a number)
        R = self._ring
        nf = _sys.modules.get("_sage_nf")
        if nf is not None and nf._is_tower_field(R._base) and nf._residue_operand(b):
            return None
        if _inexact_polynomial(b):
            # (the polynomial over RR, CC, ... decides, refusing the pair as Sage)
            return None
        if isinstance(b, Polynomial_ff):
            if b._ring._base is R._base and b._ring._name == R._name:
                return b
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, b._ring))
        if isinstance(b, (list, tuple)) or _has_coefficients(b):
            # (never R._base(b) of these: an extension field converts a list or a polynomial to one element, its value
            # at the generator, which made f % g zero; only a polynomial over ZZ in this variable has a coercion)
            if not hasattr(b, "variable_name") or b.variable_name() != R._name:
                return None
            import _sage_poly
            if not R._base.characteristic() or _sage_poly._is_polynomial(b) and b.base_ring() is _sage_poly.ZZ:
                # (over a number field, one over QQ too)
                return _sage_poly._dense_beside(R, b)(b)
            return None
        if not _is_ff_base(R._base) and _parents._is_a(b, _parents._OF_POLYNOMIALS):
            return None  # (over AA and QQbar: a constant polynomial of another ring converts, but doesn't coerce)
        try:
            return Polynomial_ff(R, [R._base(b)])
        except (TypeError, ValueError, ZeroDivisionError):
            return None

    def _common(self, b, resultant=False):
        """self and b in their canonical common parent, for the methods
        (gcd, resultant, ...) where Sage coerces both arguments; no such
        parent is Sage's TypeError, never a polynomial taken for zero.

        EXAMPLES::

            sage: x = GF(7)['x'].gen(); f = x^2 + 3; g = ZZ['x'].gen() + 1
            sage: f.gcd(g), f.lcm(g), f.xgcd(g)[0], f.resultant(g), f.subresultants(g)
            (1, x^3 + x^2 + 3*x + 3, 1, 4, [4])
            sage: x.subresultants(ZZ['x'](3)), x.subresultants(g)
            ([], [1])
            sage: f.resultant(QQ['x'].gen())
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Univariate Polynomial Ring in x over Finite Field of size 7' and 'Univariate Polynomial Ring in x over Rational Field'

        A polynomial over AA or QQbar meets one over a real or complex field there::

            sage: x = AA['x'].gen(); y = RR['x'].gen(); (x^2 - 1).gcd(2*y - 2), (x^2 - 4).lcm(y + 2)
            (x - 1.00000000000000, x^2 - 4.00000000000000)
            sage: x.inverse_mod(y^2 + 1), pow(x, 3, y^2 + 1), (x^2).quo_rem(y - 1)
            (-x, -x, (x + 1.00000000000000, 1.00000000000000))
        """
        if _meets_inexact(self, b):
            c, a = b._meeting(self, "+")
            return a, c
        try:
            a, c = self._pair(b, "+")
        except TypeError:
            c = None
        if resultant and c is not None and a._ring is not self._ring and isinstance(self._ring._base, FiniteField_ext):
            # (over an extension field Sage only coerces into self's own ring)
            c = None
        if c is None:
            if not resultant and self._outer_parent(b) is not None:
                raise NotImplementedError("this operation on a polynomial and a %s" % type(b).__name__)
            theirs = _parent_name(b) if hasattr(b, "parent") or isinstance(b, (int, float, _F)) else repr(type(b))
            if resultant and isinstance(self._ring._base, FiniteField_ext):
                raise TypeError("no canonical coercion from %s to %r" % (theirs, self._ring))
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%s'" % (self._ring, theirs))
        return a, c

    def _outer_parent(self, b):
        """The series ring or fraction field, over the common coefficient
        ring, that holds self and b, for b a series or a fraction in the same
        variable; None for anything else, and without such a ring.

        EXAMPLES::

            sage: f = PolynomialRing(GF(7), 'x', sparse=True).gen(); g = PolynomialRing(GF(7), 'x', implementation='NTL').gen()
            sage: h = GF(7)['x'].gen(); f._outer_parent(1/h) is h._outer_parent(1/f) is g._outer_parent(1/h)
            True
            sage: h._outer_parent(1/g)
            Fraction Field of Univariate Polynomial Ring in x over Finite Field of size 7 (using NTL)
        """
        import _sage_frac, _sage_series
        if isinstance(b, _sage_series.Series):
            S = b.parent()
            A, name, T = S._base, S._name, None
        elif isinstance(b, _sage_frac.FractionFieldElement):
            S = None
            T = b.parent().ring()
            A, name = T.base_ring(), T.variable_name()
        else:
            return None
        if name != self._ring._name or not _is_ff_base(self._ring._base):
            return None
        import sage_all
        try:
            # (the ring where a polynomial over b's coefficients meets self)
            f, g = self._common((T or sage_all.PolynomialRing(A, name))(0))
            # (a fraction field's ring first, as Sage: dense wins over sparse, of two dense ones the fraction's)
            C = f._common_ring(g) if T is None else g._common_ring(f)
        except TypeError:
            return None
        if not C.is_integral_domain():
            return None
        if S is None:
            return _sage_frac._FractionField(C)
        make = sage_all.LaurentSeriesRing if S._laurent else sage_all.PowerSeriesRing
        return make(C._base, name, default_prec=S._dp, sparse=S._sparse)

    def _over_residues(self):
        """Whether the coefficients are in a finite field or ZZ/n."""
        return _is_ff_base(self._ring._base)

    def _pair(self, b, op, rev=False):
        """Find a common parent before converting a scalar. Explicit
        conversion into the base can also reduce rationals and lift
        residues of unrelated characteristic, neither a coercion."""
        if isinstance(b, str):
            # Only explicit conversion parses strings in the coefficient ring.
            if op == "==":
                return self, None
            from _sage_ff_inexact import sage_polynomial_class
            cls = sage_polynomial_class(self.base_ring()) or "sage.rings.polynomial.polynomial_element.Polynomial_generic_dense"
            if op == "*":
                raise TypeError("can't multiply sequence by non-int of type '%s'" % cls)
            left, right = ("str", cls) if rev else (cls, "str")
            raise TypeError("unsupported operand type(s) for %s: '%s' and '%s'" % (op, left, right))
        if type(b).__name__ == "Series":
            # (a power series: its own reflected operation, in the series ring; its list() and
            # degree() made it look like a scalar or a polynomial)
            return self, None
        if op != "==":
            refuse_inexact(self, b, op, rev)
        B = self._ring._base
        if not _is_ff_base(B):
            # (over AA or QQbar: an element of QQbar, real or not, and a
            # polynomial of the other ring meet self over QQbar)
            poly = isinstance(b, Polynomial_ff)
            if poly and b._ring is self._ring:
                return self, b
            if poly and b._ring._name == self._ring._name or type(b).__name__ == "AlgebraicNumber":
                A = b._ring._base if poly else b.parent()
                kinds = type(B).__name__, type(A).__name__
                if kinds == ("_AlgebraicRealField", "_AlgebraicField"):
                    self = self.change_ring(A)
                elif poly and kinds == ("_AlgebraicField", "_AlgebraicRealField"):
                    b = b.change_ring(B)
            return self, self._coerce(b)
        if isinstance(b, int):
            return self, self._coerce(b)
        poly = isinstance(b, Polynomial_ff)
        if poly:
            if b._ring is self._ring:
                return self, b
            A = b.base_ring()
            if b._ring._name != self._ring._name or not _is_ff_base(A):
                return self, self._coerce(b)
        elif isinstance(b, (IntegerMod, FiniteFieldElement)):
            A = b.parent()
        elif isinstance(b, _F):
            A = None
        else:
            import _sage_poly
            if not _sage_poly._is_polynomial(b):
                if op != "==" and _foreign_series(b, self._ring._name):
                    left, right = (b.parent(), self._ring) if rev else (self._ring, b.parent())
                    raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, left, right))
                return self, (self._coerce(b) if _acts_on_residues(b, B, op, self._ring._name) else None)
            if b.base_ring() is _sage_poly.ZZ and b.parent().variable_name() == self._ring._name:
                return self, _sage_poly._dense_beside(self._ring, b)(b)
            A = None
        C = None
        if A is B or (isinstance(A, IntegerModRing_) and isinstance(B, IntegerModRing_) and (A._n, A._is_gf, A._impl) == (B._n, B._is_gf, B._impl)):
            C = B  # (also GF(p) with another generator: the polynomial's own ring)
        elif isinstance(A, FiniteField_ext) and isinstance(B, FiniteField_ext):
            try:
                _, z = _ff_pair(B.zero(), A.zero() if poly else b, op)
                C = z.parent()
                if not poly:
                    b = z
            except TypeError:
                pass
        elif A is not None:
            # Two polynomial rings can meet over Z/1. A scalar from
            # Z/1 cannot act on a polynomial over a nonzero ring.
            if poly or not (isinstance(A, IntegerModRing_) and A._n == 1):
                from _sage_ffmat import _mod_pushout
                C = _mod_pushout(A, B)
        if C is None:
            if op == "==":
                return self, None
            if rev:
                _no_coercion(op, b, self)
            _no_coercion(op, self, b)
        if C is not B:
            self = self.change_ring(C)
        if poly and C is not A:
            b = b.change_ring(C)
        return self, self._coerce(b)

    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def __add__(self, b):
        self, b = self._pair(b, "+")
        if b is None:
            return NotImplemented
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self) + R(b)
        n = max(len(self._c), len(b._c))
        z = self._ring._base.zero()
        return Polynomial_ff(self._ring, [(self._c[i] if i < len(self._c) else z) + (b._c[i] if i < len(b._c) else z) for i in range(n)])

    def __radd__(self, b):
        a, b = self._pair(b, "+", True)
        return NotImplemented if b is None else a + b

    def __pos__(self):
        return self

    def __neg__(self):
        return Polynomial_ff(self._ring, [-c for c in self._c])

    def __sub__(self, b):
        self, b = self._pair(b, "-")
        if b is None:
            return NotImplemented
        return self + (-b)

    def __rsub__(self, b):
        self, b = self._pair(b, "-", True)
        if b is None:
            return NotImplemented
        return b + (-self)

    def __mul__(self, b):
        scalar = isinstance(b, (int, IntegerMod))
        self, b = self._pair(b, "*")
        if scalar and getattr(self._ring, "_zero_gen", None) is self:
            return self
        if b is None:
            return NotImplemented
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self) * R(b)
        la, lb = _flen(self), _flen(b)
        if not la or not lb:
            return Polynomial_ff(self._ring, [])
        B = self._ring._base
        if isinstance(B, IntegerModRing_):
            p = _engine_prime(B)
            if p and la <= _ENGINE_POLY_MUL_MAX and lb <= _ENGINE_POLY_MUL_MAX and la * lb >= _ENGINE_POLY_MIN_WORK:
                # in Rust (engine/arith nmod_poly: schoolbook or NTT)
                r = _engine_bin("nmod_poly_mul", p, self, b)
                if r is not None:
                    return _from_words(self._ring, r[0])
                return Polynomial_ff(self._ring, _engine_coeffs(B, _engine_poly("mul", p, self._c, b._c)))
            if self._raw is None and b._raw is None and (len(self._c) < 24 or len(b._c) < 24):
                n = B._n
                prod = [0] * (len(self._c) + len(b._c) - 1)
                bv = [int(y._v) for y in b._c]
                for i, x in enumerate(self._c):
                    xv = x._v
                    if xv:
                        for j, y in enumerate(bv):
                            prod[i + j] += xv * y
                return Polynomial_ff(self._ring, [_elt(B, v % n) for v in prod])
            u, v = ([int(c._v) for c in f._c] if f._raw is None else f._raw for f in (self, b))
            if p and p < 1 << 63:
                return _from_words(self._ring, _array.array("Q", _packed_product(B._n, u, v)))
            return Polynomial_ff(self._ring, [_elt(B, c) for c in _packed_product(B._n, u, v)])
        z = B.zero()
        prod = [z] * (len(self._c) + len(b._c) - 1)
        for i, x in enumerate(self._c):
            if x:
                for j, y in enumerate(b._c):
                    prod[i + j] = prod[i + j] + x * y
        return Polynomial_ff(self._ring, prod)

    def __rmul__(self, b):
        if isinstance(b, (int, IntegerMod)) and getattr(self._ring, "_zero_gen", None) is self:
            return self * b
        a, b = self._pair(b, "*", True)
        return NotImplemented if b is None else a * b

    def _power_modulus(self, mod, binary):
        """Coerce both operands of a modular power, or just the modulus
        for GF2X, which works in the original polynomial ring."""
        try:
            if not isinstance(mod, str):
                a, m = self._pair(mod, "%")
                if m is not None and (not binary or a._ring is self._ring):
                    return a, m
        except TypeError:
            pass
        if binary:
            raise TypeError("no canonical coercion from %s to %r" % (_parent_name(mod), self._ring))
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%s'" %
                        (self._ring, _parent_name(mod)))

    def __pow__(self, e, mod=None):
        """self^e, modulo mod with three arguments.

        Over AA, QQbar and a relative number field a negative power modulo a polynomial is the power of
        the inverse modulo it, or an error where there is none::

            sage: t = AA['t'].gen(); m = t^2 + 1
            sage: pow(t, -1, m), pow(t + 1, -2, m)  # sagebrush only
            (-t, -1/2*t)
            sage: pow(t - 1, -1, t^2 - 1)  # sagebrush only
            Traceback (most recent call last):
            ...
            ZeroDivisionError: t - 1 is not invertible modulo t^2 - 1

        The zero polynomial has none, whatever the modulus::

            sage: pow(t - t, -1, AA['t'](1))
            Traceback (most recent call last):
            ...
            ZeroDivisionError: division by zero in algebraic field
        """
        B = self._ring._base
        binary = isinstance(B, IntegerModRing_) and B._n == 2
        if binary and isinstance(e, str):
            raise TypeError("an integer is required")
        try:
            e = 0 if e is None else _exponent(e)
        except TypeError:
            if binary:
                raise TypeError("Only integral powers defined.") from None
            raise
        if binary and not self:
            return self._ring(1) if e == 0 else self
        if isinstance(B, IntegerModRing_) and B._n == 1:
            return self._ring(0)
        b = self
        if _meets_inexact(self, mod):
            a, m = self._common(mod)
            if m and self.degree() < 1:
                # (the power of a constant is one, in its own ring)
                return _sys.modules["_sage_rpoly"]._constant_power(self, e)
            return pow(a, e, m)
        if mod is not None:
            # Extension polynomials reject a zero even in an unrelated parent.
            if isinstance(B, FiniteField_ext) and not mod:
                raise ZeroDivisionError("modulus must be nonzero")
            a, mod = self._power_modulus(mod, binary)
            if mod and (self or e >= 0) and self.degree() < 1 and type(B).__name__ in ("_AlgebraicRealField", "_AlgebraicField"):
                # (the power of a constant is one, in its own ring)
                return self._ring([self[0] ** e])
            if a._ring is not self._ring:
                # Both operands now have the same parent. Apply its zero
                # ring and GF2X rules, including a base that became zero.
                return pow(a, e, mod)
            if not mod:
                if binary:
                    raise ZeroDivisionError("modulus must be nonzero")
                raise ZeroDivisionError
            if isinstance(B, IntegerModRing_) and not mod.leading_coefficient().is_unit():
                raise ValueError("Leading coefficient of a must be invertible.")
            if binary and mod.degree() == 0:
                return self._ring(0)
            b = self % mod
        # A zero base after initial reduction stays zero (except in
        # GF2X). A nonzero base whose power vanishes has no reciprocal.
        if e < 0:
            if getattr(B, "_use_generic_polynomials", False):
                if not self:
                    # (over a field such as AA or QQbar a zero polynomial has no reciprocal, whatever the modulus, as Sage's)
                    raise ZeroDivisionError("division by zero in algebraic field")
                if mod is not None:
                    # (the inverse modulo mod, or an error where there is none. Known difference: Sage 10.10
                    # ignores the modulus of a negative power and gives 1/t for pow(t, -1, t^2 + 1), not -t)
                    g, s, _ = b.xgcd(mod)
                    if g.degree() > 0:
                        raise ZeroDivisionError("%s is not invertible modulo %s" % (b, mod))
                    return ((s * (1 / g[0])) % mod)._nonnegative_power(-e, mod)
            if not b and not binary:
                return b
            if not self._ring.is_integral_domain():
                raise TypeError("self must be an integral domain")
            return 1 / b._nonnegative_power(-e, mod)
        return b._nonnegative_power(e, mod)

    def _nonnegative_power(self, e, mod):
        """Nonnegative power, with the base already reduced modulo mod."""
        B = self._ring._base
        r = Polynomial_ff(self._ring, [B.one()])
        b = self
        if e == 0 and mod is not None and getattr(B, "_use_generic_polynomials", False):
            return r % mod  # (0 modulo a constant)
        if mod is not None:
            # in Rust (engine/web nmod_poly_powmod: one call for the whole
            # power) over a prime field within its caps; an engine without the
            # op, e = 0, a constant modulus or b = 0 keep the loop below
            p = _engine_prime(B) if isinstance(B, IntegerModRing_) else None
            lf, lb = _flen(mod), _flen(b)
            if p and e > 0 and lb and 2 <= lf <= _ENGINE_POWMOD_MAX_LEN and lb <= _ENGINE_POWMOD_MAX_LEN \
                    and e.bit_length() <= 64 * _ENGINE_POWMOD_MAX_EXP:
                ew = _array.array("Q")
                t = e
                while t:
                    ew.append(t & 0xFFFFFFFFFFFFFFFF)
                    t >>= 64
                w = _engine_bin_op("nmod_poly_powmod", p, b, ew, mod)
                if w is not None:
                    return _from_words(self._ring, w[0])
        elif e > 1 and _flen(b) > 1:
            j = self._power_degree(e)
            if j:
                from _sage_poly import _EACH_MADE, _admit_terms
                _admit_terms(j * e + 1, "A power of degree %d of a polynomial" % (j * e), _EACH_MADE)
            raw = self._raw
            if j == _flen(self) - 1 and not any((self._c if raw is None else raw)[:-1]):
                # (c x^j with c^e != 0: no product of long lists of zeros)
                if raw is None:
                    return Polynomial_ff(self._ring, [B.zero()] * (j * e) + [self._c[-1] ** e])
                return _from_words(self._ring, _array.array("Q", bytes(8 * j * e)) + _array.array("Q", [pow(raw[-1], e, _engine_prime(B))]))
        while e:
            if e & 1:
                r = r * b
                if mod is not None:
                    r = r % mod
            e >>= 1
            if e:
                b = b * b
                if mod is not None:
                    b = b % mod
        return r

    def _power_degree(self, e):
        """A j with deg self^e >= j e: the degree over a domain; over Z/nZ
        the degree too when the leading coefficient's e-th power is not 0,
        else the largest index of a coefficient not nilpotent (modulo the
        nilpotents Z/nZ has none: the highest such term's powers stay)."""
        B = self._ring._base
        if isinstance(B, IntegerModRing_) and not B._is_gf:
            if self._c[-1] ** e:
                return _flen(self) - 1
            k = B._n.bit_length()
            return next((j for j in range(len(self._c) - 1, 0, -1) if self._c[j] ** k), 0)
        return _flen(self) - 1 if self._ring.is_integral_domain() else 0

    def quo_rem(self, b):
        """(q, r) with self = q b + r, deg r < deg b.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^3 + 1).quo_rem(x + 2)
            (x^2 + 5*x + 4, 0)

        A divisor over ZZ is reduced into this ring::

            sage: K.<a> = GF(49); S.<x> = K[]; f = x^3 + a*x + 1; g = ZZ['x'].gen()^2 + 3
            sage: f.quo_rem(g), f % g, f.inverse_mod(g)
            ((x, (a + 4)*x + 1), (a + 4)*x + 1, (6*a + 4)*x + 4*a + 2)

        Over different residue rings both move to their common one, and a
        power series in x divides as in the ring of series::

            sage: g.parent(), (x^2 + 1).quo_rem(GF(7)['x'].gen())
            (Univariate Polynomial Ring in x over Integer Ring, (x, 1))
            sage: s = K[['x']].gen(); (x^2 + 1).quo_rem(s), (x^2 + 1) % s
            ((0, 1 + x^2), 1 + x^2)
            sage: (x^2 + 1).quo_rem(1/x), (x % (1/x)) + 7
            ((x^3 + x, 0), 7)
        """
        if _meets_inexact(self, b):
            a, b = self._common(b)
            return a.quo_rem(b)
        if not (isinstance(b, Polynomial_ff) and b._ring is self._ring):
            P = self._outer_parent(b)
            if P is not None:
                f, g = P(self), P(b)
                if not g:
                    raise ZeroDivisionError("Euclidean division by the zero element not defined")
                power = getattr(P, "_laurent", None) is False
                if power and f.valuation() < g.valuation():
                    return P(0), f
                q = f / g
                if hasattr(P, "_laurent"):
                    return (P(q) if power else q), P(0)
                # (the integer 0, as Sage's: 7 added to it is 7, not the field's 0)
                return q, 0
            self, b = self._common(b)
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self).quo_rem(R(b))
        la, lb = _flen(self), _flen(b)
        if not lb:
            raise ZeroDivisionError("division by zero polynomial")
        B = self._ring._base
        p = _engine_prime(B) if isinstance(B, IntegerModRing_) else None
        if p and lb <= la <= _ENGINE_POLY_DIV_MAX and (la - lb + 1) * lb >= _ENGINE_POLY_MIN_WORK:
            # in Rust (engine/arith nmod_poly: classical or Newton division)
            w = _engine_bin("nmod_poly_divrem", p, self, b)
            if w is not None:
                return _from_words(self._ring, w[0]), _from_words(self._ring, w[1])
            r = _engine_poly("divrem", p, self._c, b._c)
            return Polynomial_ff(self._ring, _engine_coeffs(B, r["q"])), Polynomial_ff(self._ring, _engine_coeffs(B, r["r"]))
        inv = 1 / b._c[-1]
        a = list(self._c)
        db = len(b._c) - 1
        z = self._ring._base.zero()
        q = [z] * max(len(a) - db, 0)
        for i in range(len(a) - 1, db - 1, -1):
            c = a[i] * inv
            if c:
                q[i - db] = c
                for j in range(db + 1):
                    a[i - db + j] = a[i - db + j] - c * b._c[j]
        return Polynomial_ff(self._ring, q), Polynomial_ff(self._ring, a[:db])

    def _constant_divisor(self, b):
        """The divisor b of a polynomial over AA or QQbar: the number that a
        constant polynomial or fraction of another exact ring is, as Sage's
        // converts it, and b itself when it is neither."""
        from _parents import _OF_POLYNOMIALS, _characteristic, _is_a
        import _sage_member
        if not _is_a(b, _OF_POLYNOMIALS):
            return b
        c, R = _sage_member._number(b), b.parent()
        while type(R).__name__ == "_FractionField" or _is_a(_sage_member._one(R), _OF_POLYNOMIALS):
            R = R.base_ring()
        if _is_a(c, _OF_POLYNOMIALS) or _characteristic(b) or not (
                getattr(R, "_symbolic_ring", False) or getattr(R, "is_exact", lambda: True)()):
            raise TypeError("unsupported operand parent(s) for //: '%r' and '%r'" % (self._ring, b.parent()))
        return self._ring._base(c)

    def __floordiv__(self, b):
        import _sage_series
        if isinstance(b, _sage_series.Series):
            # (Sage's series have no //, though quo_rem and % take them)
            P = self._outer_parent(b)
            raise TypeError("unsupported operand parent(s) for //: '%r' and '%r'" % ((P, P) if P is not None else (self._ring, b.parent())))
        if self._ring._sparse and isinstance(b, Polynomial_ff) and b._ring is not self._ring:
            if b.degree() > 0:
                raise TypeError("%s is not a constant polynomial" % b)
            b = b[0]
        if type(self._ring._base).__name__ in ("_AlgebraicRealField", "_AlgebraicField"):
            if _parents.parent_of(b) is not self._ring:
                # (// converts the divisor into AA, as Sage's)
                b = self._ring._base(b) if type(b).__name__ == "AlgebraicNumber" else self._constant_divisor(b)
                if not self:
                    try:
                        return self.quo_rem(b)[0]
                    except ZeroDivisionError:
                        return self  # (Sage's zero over AA has the quotient 0 by the zero of another ring)
        elif not _is_ff_base(self._ring._base):
            import _sage_poly
            if (isinstance(b, Polynomial_ff) or _sage_poly._is_polynomial(b)) and b.parent() is not self._ring:
                # (nor has it a common ring for two polynomials, as Sage's)
                raise TypeError("unsupported operand parent(s) for //: '%r' and '%r'" % (self._ring, b.parent()))
        return self.quo_rem(b)[0]

    def __mod__(self, b):
        return self.quo_rem(b)[1]

    def _zero_denominator(self):
        """The error for a zero denominator below this polynomial. Sage words
        it by the fraction's class: its own for the default dense ring over a
        prime field of odd order, else the generic one.

        EXAMPLES::

            sage: def message(R):
            ....:     try: R.gen()/R(0)
            ....:     except ZeroDivisionError as e: print(e)
            sage: message(GF(5)['x'])
            fraction has denominator 0
            sage: message(PolynomialRing(GF(5), 'x', sparse=True))
            fraction field element division by zero
            sage: message(GF(4, 'a')['x']); message(GF(2)['x'])
            fraction field element division by zero
            fraction field element division by zero
        """
        R = self._ring
        own = isinstance(R._base, IntegerModRing_) and R._base._n != 2 and not R._sparse and R._implementation is None
        return ZeroDivisionError("fraction has denominator 0" if own else "fraction field element division by zero")

    def _fraction(self, den):
        if not self._ring.is_integral_domain():
            raise TypeError("self must be an integral domain")
        if not den:
            raise self._zero_denominator()
        import _sage_frac
        return _sage_frac.FractionFieldElement(self, den)

    def __truediv__(self, b):
        B = self._ring._base
        if isinstance(b, Polynomial_ff) and B is not b.base_ring():
            A = b.base_ring()
            if not B.is_field() and not A.is_field():
                _no_coercion("/", self, b)
            # Polynomial division requires an embedding in one direction.
            # Addition and scalar actions can use a larger common extension.
            if (isinstance(A, FiniteField_ext) and isinstance(B, FiniteField_ext)
                    and not (_ff_embeds(A, B) or _ff_embeds(B, A))):
                from _sage_ff_inexact import sage_polynomial_class
                raise TypeError("unsupported operand type(s) for /: '%s' and '%s'" %
                                (sage_polynomial_class(B), sage_polynomial_class(A)))
        self, b2 = self._pair(b, "/")
        if b2 is None:
            return NotImplemented
        # Scalar division stays in the polynomial ring when the scalar
        # acts there. A pushout with a composite residue ring, or a
        # prime field with a prefix extension, uses polynomial division.
        if B is not self._ring._base:
            if isinstance(b, IntegerMod) and not b.parent().is_field():
                return self._fraction(b2)
            if isinstance(b, FiniteFieldElement) and b.parent()._prefix is not None and getattr(B, "_is_gf", False):
                return self._fraction(b2)
        import _sage_poly
        if not isinstance(b, Polynomial_ff) and not _sage_poly._is_polynomial(b) and b2.degree() <= 0:
            return self * (1 / b2[0])
        # Coercion to a fraction field starts with the divisor (dense wins
        # over sparse between two implementations of one ring).
        R = b2._common_ring(self)
        return R(self)._fraction(R(b2))

    def __rtruediv__(self, b):
        if _inexact(b) is None and not self._ring.is_integral_domain():
            raise TypeError("self must be an integral domain")
        self, b = self._pair(b, "/", True)
        if b is None:
            return NotImplemented
        return b._fraction(self)

    def _order(self, b, op):
        return _parents.polynomial_order(self, b, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, b):
        if type(b) in (float, complex) and _is_ff_base(self._ring._base):
            # (a Python float or complex is in no ring with these polynomials: only the zeros are equal, as in Sage)
            return b == 0 and not self
        if _inexact(b) is not None:
            r = refuse_inexact(self, b, "==")
            return self._order(b, _parents._op.eq) if r is None else r
        if is_generic_polynomial(self) and (_inexact_polynomial(b) or type(b).__name__ == "Polynomial_nf"):
            return self._order(b, _parents._op.eq)
        if isinstance(b, Polynomial_ff) and (b._ring._name != self._ring._name or
                                             _is_ff_base(b.base_ring()) != _is_ff_base(self.base_ring())):
            return False
        if isinstance(b, Polynomial_ff) and _both_algebraic(self, b):
            # (AA[t] and QQbar[t]: one coerces into the other, so compare coefficients, as Sage's)
            return len(self._c) == len(b._c) and all(x == y for x, y in zip(self._c, b._c))
        if _is_ff_base(self._ring._base) and (type(b).__name__ == "Expression" or _foreign_series(b, self._ring._name)):
            return False
        if isinstance(b, Polynomial_ff) and _apart_towers(self._ring._base, b._ring._base):
            return False
        f, g = self._pair(b, "==")
        if g is None:
            return _parents.left_of_several(self, b)
        return f._c == g._c

    def __ne__(self, b):
        r = self.__eq__(b)
        return r if r is NotImplemented else not r

    def __call__(self, *args, **kwds):
        """Evaluate at x.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 + 1)(3), (x^2 + 1)(x + 1)
            (3, x^2 + 2*x + 2)
            sage: A = matrix(GF(7), [[1, 2], [3, 4]]); R(0)(A)
            [0 0]
            [0 0]
            sage: L.<w> = LaurentSeriesRing(GF(7)); (x^2 + 1)(w^-2 + O(w^-1))
            w^-4 + O(w^-3)
            sage: R(3)(1/2)
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Finite Field of size 7' and 'Rational Field'
        """
        if not args:
            return self(kwds[self._ring._name]) if self._ring._name in kwds else self
        if len(args) > 1:
            raise TypeError("Wrong number of arguments")
        if kwds.get(self._ring._name) is not None:
            raise TypeError("unsupported mix of keyword and positional arguments")
        x, = args
        if x is None:
            # (Sage: f(None) is f, a constant or not)
            return self
        if not self._c or getattr(self._ring._base, "_use_generic_polynomials", False) or type(x).__name__ == "Polynomial_padic":
            # (0 in the ring of the value, the zero matrix too; AA and QQbar meet every other field)
            from _sage_poly import _common_value
            r = _common_value(self, x)
            if r is not None:
                return r
        refuse_inexact(self, x, "call")
        if not self._c and getattr(x, "nrows", None) is not None:
            # (the zero polynomial at a matrix is the zero matrix, not the scalar)
            if x.nrows() != x.ncols() or x.base_ring() is _sa().QQ:
                raise TypeError("no canonical coercion from %r to %r" % (self._ring._base, x.parent()))
            return x * self._ring._base.zero()
        if _inexact_polynomial(x):
            _sys.modules["_sage_rpoly"].refuse_value(self, x)
        r = None
        S = _sys.modules.get("_sage_series")
        if S is not None and isinstance(x, S.Series):
            S._check_point(self._ring._base, x)
        elif type(x) is not int and not (isinstance(x, Polynomial_ff) and x._ring is self._ring):
            # (also for a constant, which meets no power of x)
            import _sage_mpoly
            x, r = _sage_mpoly._value_over(self._ring._base, x)
        if r is None:
            r = self._ring._base.zero() if not isinstance(x, Polynomial_ff) else Polynomial_ff(x._ring, [])
        cs = list(self._c)
        if type(x).__name__ == "Series":
            if len(cs) < 2:
                return (cs or [self._ring._base.zero()])[0] * x ** 0  # (a constant, in the series ring)
            r = cs.pop()  # (0*(w^-2 + O(w^-1)) is O(w^-1), not 0)
        for c in reversed(cs):
            r = r * x + c
        return r

    def monic(self):
        """self divided by its leading coefficient.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (3*x + 1).monic()
            x + 5
        """
        if not self._c:
            raise ZeroDivisionError("division by zero in %s" % ("algebraic field" if getattr(self._ring._base, "_use_generic_polynomials", False) else "finite field"))
        return self * (1 / self._c[-1])

    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^7 + 3*x^2).derivative(), (x^3).derivative(x, 2)
            (6*x, 6*x)
        """
        c = list(self._c)
        for _ in range(_derivative_count(args, self._ring.gen(), self._ring._name)):
            if not c:
                break
            c = [x * i for i, x in enumerate(c)][1:]
        return Polynomial_ff(self._ring, c)

    diff = derivative
    differentiate = derivative

    def integral(self, var=None):
        """The antiderivative with constant term 0: each nonzero coefficient
        divided by its new exponent, refused as Sage refuses it when that is
        not a unit.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; x.integral(), (x^5 + 2).integral()
            (3*x^2, x^6 + 2*x)
            sage: (x^4).integral()
            Traceback (most recent call last):
            ...
            ZeroDivisionError: inverse of Mod(0, 5) does not exist
        """
        from _sage_polyops import _check_integral_variable
        _check_integral_variable(self, var)
        B = self._ring._base
        z = B.zero()
        return Polynomial_ff(self._ring, [z] + [c / B(i + 1) if c else z for i, c in enumerate(self._c)])

    def pseudo_quo_rem(self, other):
        """(Q, R) with d^e self = Q other + R, d the leading coefficient of
        other and e = deg self - deg other + 1 (Sage's pseudo-division).

        EXAMPLES::

            sage: R.<x> = GF(5)[]
            sage: (2 + 4*x + 6*x^2).pseudo_quo_rem(2*x + 1), x.pseudo_quo_rem(2*x^3 + 1)
            ((2*x + 2, 1), (0, 3*x))
        """
        if _meets_inexact(self, other):
            a, b = self._common(other)
            return a.pseudo_quo_rem(b)
        from _sage_polyops import _pseudo_quo_rem
        return _pseudo_quo_rem(self, other)

    def valuation(self, p=None):
        """The exponent of the lowest term; with a polynomial p of this ring,
        the largest k with p^k dividing self.  The zero polynomial's is
        +Infinity.

        EXAMPLES::

            sage: R.<x> = GF(5)[]
            sage: ((x + 1)^3).valuation(x + 1), (x^2*(x + 1)).valuation(), R(0).valuation()
            (3, 2, +Infinity)
        """
        from _sage_polyops import _valuation

        def quotient(g, h):
            q, r = g.quo_rem(h)
            return None if r._c else q
        return _valuation(self, p, "", quotient)

    def newton_slopes(self, p, lengths=False):
        """The slopes of the Newton polygon of the coefficients' valuations
        at p, as Sage's (PARI's newtonpoly on residues): over GF(q) for q
        prime and p = q or -q, a coefficient's valuation is 0, or 1 for a
        zero one (Mod(0, q)); any other p is refused as PARI refuses it.

        EXAMPLES::

            sage: R.<x> = GF(5)[]
            sage: (25 + 5*x + x^2).newton_slopes(5), (x^2 - 6*x + 5).newton_slopes(5)
            ([1/2, 1/2], [1, 0])
        """
        if lengths:
            raise NotImplementedError("newton_slopes with lengths over %r is not available in sagebrush yet" % (self._ring._base,))
        if len(self._c) <= 1:
            return []
        import _sage_polyops
        from _sage_numfun import PariError
        q = _sage_polyops._pari_prime(p)
        B = self._ring._base
        if not isinstance(B, IntegerModRing_):
            raise PariError("inconsistent valuation t_FFELT , t_INT")
        if not B.is_field():
            raise NotImplementedError("newton_slopes over %r is not available in sagebrush yet" % (B,))
        if q != int(B._n):
            raise PariError("inconsistent valuation t_INTMOD , t_INT")
        return _sage_polyops._newton_slopes([0 if c else 1 for c in self._c], False)

    def reverse(self, degree=None):
        """x^d self(1/x) for d the degree (or the given one; the terms above
        x^d dropped).

        EXAMPLES::

            sage: R.<x> = GF(5)[]; f = 2 + 4*x + x^2
            sage: f.reverse(), f.reverse(4), f.reverse(1), R(0).reverse()
            (2*x^2 + 4*x + 1, 2*x^4 + 4*x^3 + x^2, 2*x + 4, 0)
        """
        import _sage_polyops as P
        d = P._reverse_degree(degree, self.degree())
        return Polynomial_ff(self._ring, P._reversed_coeffs(self._c, d, self._ring._base.zero(),
                                                            "The reverse of degree %d of a polynomial" % d))

    def truncate(self, n):
        """The terms of degree less than n.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; f = 2 + 4*x + x^2
            sage: f.truncate(2), f.truncate(0), f.truncate(-1)
            (4*x + 2, 0, 0)
        """
        n = int(n)
        return Polynomial_ff(self._ring, self._c[:n] if n > 0 else [])

    def shift(self, n):
        """self x^n (n < 0: the terms of degree at least -n, divided by
        x^-n), admitted by the memory guard first.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; f = 2 + 4*x + x^2
            sage: f.shift(2), f.shift(-1), f.shift(-5)
            (x^4 + 4*x^3 + 2*x^2, x + 4, 0)
            sage: try:  # sagebrush only
            ....:     f.shift(10^12)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one polynomial
        """
        import _sage_polyops as P
        n = int(n)
        return Polynomial_ff(self._ring, P._shifted_coeffs(self._c, n, self._ring._base.zero(),
                                                           "%s^%d times a polynomial of degree %d" % (self._ring._name, n, self.degree())))

    def resultant(self, other):
        """The resultant, in the base ring: over a field by the Euclidean
        algorithm; over Z/nZ for a composite n the determinant of the
        Sylvester matrix (the integers' resultant of the lifts, reduced),
        undefined, as Sage's, for a zero polynomial.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (2 + 4*x + 6*x^2).resultant(x + 1), R(0).resultant(x)
            (4, 0)
            sage: S.<y> = Zmod(6)[]; (2 + 4*y).resultant(y + 1)
            2
            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).resultant(x^2 + 2), R(5).resultant(x^5 + 3*x + 1)
            (99, 95)
            sage: (x^2 - 1).resultant(x - 1), R(0).resultant(x)
            (0, 0)
            sage: f, g = 2*x^5 + 3*x + 1, 3*x^3 - 5
            sage: f.resultant(g), g.resultant(f), f.discriminant()
            (10, 91, 42)
            sage: f = R([i*i + 7*i + 2 for i in range(4098)])
            sage: f.resultant(5*x^4095 + x + 7), f.discriminant()
            (91, 73)
            sage: K.<a> = GF(9); T.<z> = K[]
            sage: (z^4 + a*z + 1).resultant(z^2 + z + a)
            a
        """
        import _sage_polyops as P
        self, b = self._common(other, resultant=True)
        if type(self) is not Polynomial_ff:
            return self.resultant(b)
        B = self._ring._base
        if B.is_field():
            if not self or not b:
                return B.zero()
            p = _engine_prime(B) if isinstance(B, IntegerModRing_) else None
            if p and max(_flen(self), _flen(b)) <= _ENGINE_RESULTANT_MAX:
                # Admit packing before _words builds an int list, arrays
                # and byte copies. The engine reserves frames and transforms
                # separately, at the actual lengths, before decoding.
                import _capacity
                import _memguard
                need = 4096 + 160 * (_flen(self) + _flen(b))
                limit = _capacity.heap_figure() // 4
                if need > limit:
                    raise _memguard.memory_guard("Packing a polynomial resultant", need, limit, "one polynomial computation")
                w = _engine_bin_op("nmod_poly_resultant", p, self, b)
                if w is not None:
                    return B(w[0][0])
            return P._field_resultant(self, b, B.zero(), B.one())
        if not self._c or not b._c:
            raise ValueError("The Sylvester matrix is not defined for zero polynomials")
        return B(self._lift().resultant(b._lift()))

    def _lift(self):
        # (over Z/nZ: the polynomial over ZZ of the coefficients' lifts)
        sa = _sa()
        return sa.PolynomialRing(sa.ZZ, self._ring._name, _internal=True)([int(c) for c in self._c])

    def discriminant(self):
        """The discriminant, in the base ring: (-1)^(n(n-1)/2) res(f, f')/lc(f)
        over a field, f' taken at its formal degree n - 1; over Z/nZ for a
        composite n the integers' discriminant of the lift, reduced (the
        discriminant is an integer polynomial in the coefficients; Sage's
        formula is wrong when f' drops in degree: b^2 - 4ac = 1 for
        3x^2 + x + 1 mod 6, where it answers 5).  A nonzero constant's is 0
        over a field, undefined over Z/nZ, as Sage's; the zero polynomial's
        is the zero polynomial, as Sage's.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (2 + 4*x + 6*x^2).discriminant(), R(2).discriminant()
            (3, 0)
            sage: (2*x^5 + x^4 + 1).discriminant(), (x^5 + 1).discriminant()
            (1, 0)
            sage: T.<z> = Zmod(6)[]; (3*z^2 + z + 1).discriminant()  # sagebrush only
            1
            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).discriminant(), (x^2 + 1).discriminant(), (x + 3).discriminant()
            (87, 97, 1)
            sage: T.<z> = GF(3)[]; (z^3 + 2).discriminant(), (z^4 + z + 2).discriminant()
            (0, 2)
        """
        B = self._ring._base
        n = self.degree()
        if not B.is_field():
            if n < 1 and self._c:
                raise ValueError("The Sylvester matrix is not defined for zero polynomials")
            return self if n < 0 else B(self._lift().discriminant())
        if n < 1:
            return self if n < 0 else B.zero()
        d = self.derivative()
        if not d:
            return B.zero()
        # (res(f, f') with f' at its true degree k; the Sylvester matrix at
        # the formal degree n - 1 has the extra factor lc^(n - 1 - k))
        lc = self._c[-1]
        r = self.resultant(d) * lc ** (n - 1 - d.degree()) / lc
        return -r if n * (n - 1) // 2 % 2 else r

    def gcd(self, b):
        """The monic gcd, except that the default dense implementation
        returns the other operand unchanged when one is zero.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 - 1).gcd(x^2 + 3*x + 2)
            x + 1

        With a zero operand it is the other one as it is, as Sage's (monic over
        a prime field past a machine word, over AA and QQbar, and in sparse and NTL rings)::

            sage: R(0).gcd(3*x + 3), R(3).gcd(7*x), (2*x + 1).gcd(R(0))
            (3*x + 3, 3, 2*x + 1)
            sage: (3*x + 1).gcd(R(0)), R(0).gcd(R(3)), R(3).gcd(R(3))
            (3*x + 1, 3, 1)
            sage: S.<y> = GF(10^20 + 39)[]; (3*y + 6).gcd(S(0))
            y + 2
            sage: S.<v> = QQbar[]; S(0).gcd(2*v + 2)
            v + 1
        """
        a, b = self._common(b)
        if type(a) is not Polynomial_ff:
            return a.gcd(b)
        if b._ring is not a._ring:
            R = a._common_ring(b)
            return R(a).gcd(R(b))
        R = a._ring
        B = R._base
        if not B.is_field() and any(len(v._c) == 1 and v._c[0] == 1 for v in (a, b)):
            return R(1)  # (in every ring, as Sage's; 5, a unit too, only in the default dense ones)
        R._refuse_gcd("a gcd")
        if not a or not b:
            g = a or b
            return g.monic() if g and R._gcd_is_monic() else g
        if not B.is_field() and any(len(v._c) == 1 and v._c[0].is_unit() for v in (a, b)):
            return R(1)
        if len(a._c) < len(b._c):
            a, b = b, a
        p = _engine_prime(B) if isinstance(B, IntegerModRing_) else None
        la, lb = (_flen(a), _flen(b)) if p else (0, 0)
        if la and lb:
            if la <= _ENGINE_POLY_GCD_MAX and lb <= _ENGINE_POLY_GCD_MAX and la * lb >= _ENGINE_POLY_MIN_WORK:
                # in Rust (engine/arith nmod_poly: Euclid's algorithm or the half-gcd)
                r = _engine_bin("nmod_poly_gcd", p, a, b)
                if r is not None:
                    return _from_words(a._ring, r[0])
                return Polynomial_ff(a._ring, _engine_coeffs(B, _engine_poly("gcd", p, a._c, b._c)))
        while b:
            a, b = b, a % b
        return a.monic()

    def xgcd(self, b):
        """(g, s, t) with g = s self + t b, g the monic gcd: the cofactors of
        least degree, as Euclid's algorithm gives them.  With a zero argument
        g is gcd's: over GF(p), p < 2^64, and over extension fields the other
        argument unchanged, over larger prime fields made monic.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; g, s, t = (x^2 + 1).xgcd(x + 3); g, s*(x^2 + 1) + t*(x + 3) == g
            (1, True)
            sage: (x^2 + 1).xgcd(x + 3), (x^2 - 1).xgcd(2*x + 2), R(3).xgcd(x), R(0).xgcd(3*x)
            ((1, 5, 2*x + 1), (x + 1, 0, 4), (1, 5, 0), (3*x, 0, 1))
            sage: (3*x + 1).xgcd(R(0)), R(0).xgcd(R(0))
            ((3*x + 1, 1, 0), (0, 0, 1))
            sage: F.<z> = GF(2^61 - 1)[]
            sage: f, g = F([i^3 + 5 for i in range(1500)]), F([7*i^2 + 1 for i in range(1400)])
            sage: d, s, t = f.xgcd(g); d == f.gcd(g) == s*f + t*g, s.degree() < g.degree() - d.degree()
            (True, True)

        Over GF(p), p < 2^63, in the engine: Euclid's algorithm or the half-gcd.
        """
        r0, r1 = self._common(b)
        if type(r0) is not Polynomial_ff:
            return r0.xgcd(r1)
        R = r0._ring
        B = R._base
        if r1._ring is not R:
            R = r0._common_ring(r1)
            return R(r0).xgcd(R(r1))
        R._refuse_gcd("an xgcd")
        if not r0 and not r1 and (R._sparse or not isinstance(B, (IntegerModRing_, FiniteField_ext))):
            return R(0), R(0), R(0)
        if not R._gcd_is_monic():
            # (over Z/nZ, n composite, too, as Sage's: not made monic; (0, 0, 1) for two zeros)
            if not r0:
                return r1, R(0), R(1)
            if not r1:
                return r0, R(1), R(0)
        p = _engine_prime(B) if r0 and r1 and isinstance(B, IntegerModRing_) else None
        if p and max(_flen(r0), _flen(r1)) <= _ENGINE_RESULTANT_MAX:
            # Admit packing first, as for the resultant: the word arrays,
            # the request and the reply, as many words again
            import _capacity
            import _memguard
            need = 4096 + 192 * (_flen(r0) + _flen(r1))
            limit = _capacity.heap_figure() // 4
            if need > limit:
                raise _memguard.memory_guard("Packing a polynomial xgcd", need, limit, "one polynomial computation")
            w = _engine_bin_op("nmod_poly_xgcd", p, r0, r1)
            if w is not None:
                return tuple([_from_words(R, x) for x in w])
        s0, s1 = R(1), R(0)
        t0, t1 = R(0), R(1)
        try:
            while r1:
                q, r = r0.quo_rem(r1)
                r0, r1 = r1, r
                s0, s1 = s1, s0 - q * s1
                t0, t1 = t1, t0 - q * t1
            if not r0:
                return r0, s0, t0
            inv = 1 / r0._c[-1]
        except ZeroDivisionError:
            # (over Z/nZ, n composite: a remainder's leading coefficient is
            # not a unit)
            raise ValueError("non-invertible elements encountered during XGCD") from None
        return r0 * inv, s0 * inv, t0 * inv

    def lcm(self, b):
        """The monic least common multiple.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 - 1).lcm(x + 1)
            x^2 + 6
        """
        a, b = self._common(b)
        if type(a) is not Polynomial_ff:
            return a.lcm(b)
        if not a or not b:
            return a._common_ring(b)(0)
        return (a * b // a.gcd(b)).monic()

    def inverse_mod(self, m):
        """self^-1 modulo m.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x + 1).inverse_mod(x^2 + 1)
            3*x + 4

        The modulus is converted into this ring, and the inverse is in it::

            sage: r = (x + 1).inverse_mod(GF(49)['x'].gen()); r, r.parent() is R
            (1, True)
            sage: z = Zmod(14)['x'].gen(); z.inverse_mod(x + 1), (z + 1).inverse_mod(2*z + 1)
            (13, 2)
            sage: R(3).inverse_mod(7*x)
            5
            sage: w = PolynomialRing(Zmod(8), 'w', implementation='NTL').gen(); (w + 1).inverse_mod(w^2 + w + 1)
            7*w

        Over Z/n the modulus needs no unit as its leading coefficient. An
        inverse is then not unique; f times it is 1 plus a multiple of m::

            sage: v = Zmod(8)['v'].gen(); f = 2*v + 1; m = 2*v^2 + v
            sage: d = f*f.inverse_mod(m) - 1; d in [m*c for c in (0, 2, 4, 6, 4*v, 4*v + 4)]
            True

        Modulo a unit everything is 0, which has no inverse otherwise::

            sage: T = Zmod(12)['x']; T(0).inverse_mod(6*T.gen() + 5)
            0
            sage: Zmod(4)['x'](0).inverse_mod(Zmod(4)['x'](2))
            Traceback (most recent call last):
            ...
            ArithmeticError: element is non-invertible

        Over an extension field a modulus with denominators is reduced too.
        (Sage 10.10 gives 0 for the last one, which is no inverse: 5*f = 1
        modulo x/3 + 1 = 5*x + 1)::

            sage: K.<a> = GF(49); S.<x> = K[]; f = x^3 + 2*x + 1; q = QQ['x'].gen()
            sage: f.inverse_mod(q^2 + 3), f.inverse_mod(q + 1)
            (2*x + 2, 3)
            sage: f.inverse_mod(q/3 + 1)  # sagebrush only
            5
            sage: (5*f) % S([1, 5])
            1
        """
        f = self
        if _is_ff_base(self._ring._base):
            m = self._modulus(m)
        else:
            # (over AA and QQbar in the common ring, as Sage's)
            f, m = self._common(m)
            if type(f) is not Polynomial_ff:
                return f.inverse_mod(m)
        R, B = f._ring, f._ring._base
        if len(f._c) == 1 and (not m or not B.is_field()):
            # (a unit is one modulo anything)
            try:
                return R(1 / f._c[0])
            except ZeroDivisionError:
                pass
        if not m:
            if B.is_field():
                raise _not_invertible(B)
            # (2*x + 1 is a unit of Z/4[x])
            return _frac_more()._inverse_mod_composite(self, m)
        if (R._implementation == "NTL" or R._sparse) and not B.is_field():
            # (xgcd is refused there, inverse_mod is not)
            return _frac_more()._inverse_mod_composite(self, m)
        try:
            g, s, t = f.xgcd(m)
        except (ZeroDivisionError, ValueError):  # (ValueError: xgcd over Z/n met a coefficient that is no unit)
            if not isinstance(B, IntegerModRing_) or B.is_field():
                raise
            return _frac_more()._inverse_mod_composite(self, m)
        if isinstance(B, IntegerModRing_) and not (len(g._c) == 1 and g._c[0] == 1) and not B.is_field():
            # (xgcd gives the modulus itself for f = 0, a unit of Z/n[x] or not)
            return _frac_more()._inverse_mod_composite(self, m)
        if len(g._c) != 1:
            raise _not_invertible(B)
        return s if len(s._c) < len(m._c) else s % m

    def _modulus(self, m):
        """m converted into this ring, for inverse_mod. Sage converts here,
        and doesn't coerce: a polynomial over another ring too, if it has an
        image."""
        R = self._ring
        if isinstance(m, Polynomial_ff) and m._ring is R:
            return m
        import _sage_poly
        c = _frac_more()._constant_modulus(self, m)
        if c is not None:
            return c
        try:
            if isinstance(m, str):
                return R(m)
            if isinstance(m, Polynomial_ff) or _sage_poly._is_polynomial(m):
                P = m.parent()
                fractional = (P.base_ring() is _sage_poly.QQ and m.degree() > 0 and not isinstance(R._base, FiniteField_ext)
                              and any(c.denominator() != 1 for c in m.list()))
                if P.variable_name() == R._name and not fractional:
                    return R(m)
                if isinstance(R._base, FiniteField_ext) and type(m).__name__ == "Polynomial" and P.variable_name() != R._name:
                    # (Sage reads it as a constant: its value at the field's generator)
                    return R(R._base(m))
                if P.base_ring() is _sage_poly.QQ and isinstance(R._base, FiniteField_ext):
                    for c in m.list():
                        R._base(c)
            else:
                c = self._coerce(m)
                if c is not None:
                    return c
                if isinstance(m, _F):
                    R._base(m)
        except (TypeError, ValueError):
            # (a ZeroDivisionError goes on: a denominator that the characteristic divides)
            pass
        raise TypeError("Could not find a mapping of the passed element to this ring.")

    def divides(self, b):
        """Whether self divides b.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x + 1).divides(x^2 - 1), (x + 2).divides(x^2 - 1)
            (True, False)
            sage: R(0).divides(x), R(0).divides(0), x.divides(GF(49)(0))
            (False, True, True)
        """
        if isinstance(b, FiniteFieldElement):
            from _sage_ffmat import _other_prefix
            if _other_prefix(self._ring._base, b._parent):
                raise TypeError("no common parent for %r and %r" % (self._ring, b._parent))
        a, b = self._pair(b, "%") if _is_ff_base(self._ring._base) else self._common(b)
        if b is None:
            raise TypeError("no common canonical parent for the two polynomials")
        return not b % a if a else not b

    def is_one(self):
        """Whether 1.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; R(8).is_one(), x.is_one()
            (True, False)
        """
        return self == 1

    def is_squarefree(self):
        """Whether self has no repeated factor.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 + 1).is_squarefree(), ((x + 1)^2).is_squarefree()
            (True, False)
            sage: R(0).is_squarefree()
            True
        """
        if not self:
            # (the zero polynomial over a field is squarefree, as Sage)
            return True
        return self.gcd(self.derivative()).degree() == 0

    def _need_field(self, what):
        B = self._ring._base
        if not B.is_field():
            raise NotImplementedError("%s over %r, which is not a field" % (what, B))

    def _finite_order(self):
        B = self._ring._base
        if not _is_ff_base(B):
            raise NotImplementedError("this polynomial algorithm requires a finite field")
        return int(B.order())

    def squarefree_decomposition(self):
        """The squarefree decomposition: f = u prod g_i^i with each g_i
        squarefree and the g_i pairwise coprime, in Sage's order: the
        exponents prime to the characteristic p increasing, then those of
        the p-th power part, found from its p-th root.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; ((x + 1)^2 * (x + 2)^3).squarefree_decomposition()
            (x + 1)^2 * (x + 2)^3
            sage: T.<z> = GF(2)[]; (z^4 + 1).squarefree_decomposition()
            (z + 1)^4
            sage: (3*(x + 1)^2).squarefree_decomposition(), (z^3*(z + 1)^2).squarefree_decomposition()
            ((3) * (x + 1)^2, z^3 * (z + 1)^2)
        """
        if not self._c:
            raise ArithmeticError("square-free decomposition of 0 is not defined")
        self._need_field("the squarefree decomposition")
        unit, items = self._c[-1], _sqf_items(self.monic())
        if not _is_ff_base(self._ring._base):
            if items and items[0][1] == 1 and not self._ring._base.characteristic():
                # (Sage keeps the leading coefficient in the part of exponent 1: 2*u over AA)
                items, unit = [(items[0][0] * unit, 1)] + list(items[1:]), self._ring._base(1)
            if items:
                unit = self._ring(unit)
        return _ff_roots()._FFFactorization(items, unit, self._ring)


    def radical(self):
        """The product of the distinct irreducible factors: monic, with the
        leading coefficient when the degree is less than the characteristic.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (2*x^2*(x + 3)).radical(), (2*x^10*(x + 3)).radical()
            (2*x^2 + x, x^2 + 3*x)
        """
        import _sage_nthroot
        return _sage_nthroot.poly_radical(self)

    def nth_root(self, n):
        """The n-th root, a ValueError where there is none.  Its lowest
        coefficient is 1 when self's is, else the root that
        the field gives.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; ((x + 2)^2).nth_root(2), ((3*x + 2)^10).nth_root(10)
            (x + 2, 3*x + 2)
        """
        import _sage_nthroot
        return _sage_nthroot.poly_root(self, n)

    def is_square(self, root=False):
        """Whether self is a square (with root=True: (True, a square root)
        or (False, None)).

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^2 + 2*x + 1).is_square(), (x^2 + 2*x + 2).is_square(), (3*x^2).is_square()
            (True, False, False)
            sage: (4*x^2 + 8*x + 4).is_square(root=True), R(0).is_square()
            ((True, 2*x + 2), True)
        """
        self._need_field("is_square")
        if not self._c:
            return (True, self) if root else True
        F = self.factor()
        u = F.unit()
        ok = u.is_square() and all(e % 2 == 0 for _, e in F)
        if not root:
            return ok
        if not ok:
            return False, None
        r = self._ring(u.sqrt())
        for g, e in F:
            r = r * g ** (e // 2)
        return True, r

    def sqrt(self):
        """A square root (TypeError when self is not a square).

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^2 + 2*x + 1).sqrt(), (4*x^2).sqrt()
            (x + 1, 2*x)
        """
        ok, r = self.is_square(root=True)
        if not ok:
            raise TypeError("Polynomial is not a square. You must specify the name of the square root when using the default extend = True")
        return r

    def padded_list(self, n=None):
        """The coefficients, constant first, cut or padded with zeros to
        length n.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).padded_list(7), (x^5 + 3*x + 1).padded_list(2)
            ([1, 3, 0, 0, 0, 1, 0], [1, 3])
        """
        c = list(self._c)
        if n is None:
            return c
        n = int(n)
        return (c + [self._ring._base.zero()] * (n - len(c)))[:n]

    def number_of_terms(self):
        """The number of nonzero coefficients.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).number_of_terms()
            3
        """
        return _Integer(sum(1 for c in self._c if c))

    def exponents(self):
        """The exponents of the nonzero terms, ascending.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).exponents()
            [0, 1, 5]
        """
        return [i for i, c in enumerate(self._c) if c]

    def is_monomial(self):
        """Whether self is x^n (coefficient 1).

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (5*x^3).is_monomial(), x.is_monomial(), R(1).is_monomial()
            (False, True, True)
        """
        return bool(self._c) and self._c[-1] == 1 and sum(1 for c in self._c if c) == 1

    def is_term(self):
        """Whether self is a nonzero multiple of a power of x.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (5*x^3).is_term(), R(0).is_term()
            (True, False)
        """
        return sum(1 for c in self._c if c) == 1

    def is_gen(self):
        """Whether self is the generator x.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; x.is_gen(), (x + 1).is_gen()
            (True, False)
        """
        return len(self._c) == 2 and not self._c[0] and self._c[1] == 1

    def trailing_coefficient(self):
        """The coefficient of the lowest nonzero term.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^3 + 2*x).trailing_coefficient()
            2
        """
        for c in self._c:
            if c:
                return c
        raise ValueError("min() iterable argument is empty")

    def monomial_coefficient(self, m):
        """The coefficient of the monomial m in self.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).monomial_coefficient(x^5), (x^2 + 1).monomial_coefficient(x)
            (1, 0)
        """
        m = self._coerce(m)
        if m is None:
            raise TypeError("m must be a polynomial")
        # (as Sage: the coefficient at m's degree, whatever m's other terms)
        return self[max(m.degree(), 0)] if m else self._ring._base.zero()

    def compose_mod(self, other, modulus):
        """self(other) modulo modulus, by Horner's rule reducing as it goes.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; f = x^5 + 3*x + 1; (x^3 + 1).compose_mod(x + 2, f)
            x^3 + 6*x^2 + 12*x + 9
            sage: f.compose_mod(x^2, x^3 + x + 1), (x^3 + 1).compose_mod(x + 2, x^2)
            (x^2 + 3*x + 4, 12*x + 9)
        """
        g, m = self._coerce(other), self._coerce(modulus)
        if g is None or m is None:
            raise TypeError("compose_mod needs polynomials over the same ring")
        g = g % m
        r = Polynomial_ff(self._ring, [])
        for c in reversed(self._c):
            r = (r * g + self._ring(c)) % m
        return r

    def modular_composition(self, other, modulus):
        """self(other) modulo modulus: the same as compose_mod.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^3 + 1).modular_composition(x + 2, x^5 + 3*x + 1)
            x^3 + 6*x^2 + 12*x + 9
        """
        return self.compose_mod(other, modulus)

    def minpoly_mod(self, other):
        """The minimal polynomial of self modulo other (of its image in
        R/(other)): the first linear relation among its powers.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; f = x^5 + 3*x + 1; (x^2).minpoly_mod(f)
            x^5 + 6*x^3 + 9*x + 100
            sage: R(5).minpoly_mod(f), (x^2 + 1).minpoly_mod(x^2 + 1)
            (x + 96, x)
        """
        self._need_field("minpoly_mod")
        m = self._coerce(other)
        n = m.degree()
        B = self._ring._base
        a = self % m
        # (reduced rows: each power's coordinates, eliminated against the
        # ones before, with the combination of powers that produced it)
        basis = []  # (pivot, row, combo)
        p = self._ring(1)
        for k in range(n + 1):
            row = p.padded_list(n)
            combo = [B.zero()] * k + [B.one()]
            for piv, brow, bcombo in basis:
                c = row[piv]
                if c:
                    row = [x - c * y for x, y in zip(row, brow)]
                    combo = [x - c * y for x, y in zip(combo, bcombo + [B.zero()] * (len(combo) - len(bcombo)))]
            piv = next((i for i, x in enumerate(row) if x), None)
            if piv is None:
                return Polynomial_ff(self._ring, combo)
            inv = 1 / row[piv]
            basis.append((piv, [x * inv for x in row], [x * inv for x in combo]))
            p = (p * a) % m
        raise ArithmeticError("no relation among the powers")

    def any_root(self):
        """A root in the base field (ValueError when there is none); Sage
        picks one at random, so only membership is guaranteed.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^2 - 4).any_root() in [2, 99], x.any_root()
            (True, 0)
        """
        rs = self.roots(multiplicities=False) if self.degree() > 0 else []
        if not rs:
            raise ValueError("no root of polynomial %s can be computed" % self)
        return rs[0]

    def any_irreducible_factor(self, degree=None):
        """An irreducible factor (of the given degree); Sage picks one at
        random among them, so only membership is guaranteed.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^4 + 1).any_irreducible_factor(degree=2).degree()
            2
            sage: ((x + 1)*(x^2 + 2)).any_irreducible_factor()
            x + 1
        """
        if self.degree() <= 0:
            raise ValueError("there are no irreducible factors of %s" % self)
        fs = [g for g, _ in self.factor()]
        if degree is not None:
            fs = [g for g in fs if g.degree() == int(degree)]
            if not fs:
                raise ValueError("polynomial %s has no irreducible factor of degree %d" % (self, int(degree)))
        return min(fs, key=lambda g: g.degree())


    def is_primitive(self):
        """Whether self is irreducible and x generates the multiplicative
        group of GF(q)[x]/(self).

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x + 3).is_primitive(), (x^2 + 1).is_primitive(), R(5).is_primitive()
            (True, False, False)
            sage: T.<z> = GF(2)[]; (z^3 + z + 1).is_primitive(), (z^4 + z^3 + z^2 + z + 1).is_primitive()
            (True, False)
        """
        self._need_field("is_primitive")
        n = self.degree()
        if n <= 0 or not self.is_irreducible():
            return False
        q = self._finite_order()
        N = q ** n - 1
        x = self._ring.gen()
        if n == 1 and not self._c[0]:
            # (Sage asks for the order of x mod x, which is 0)
            raise ValueError("The order of P(=0) does not divide %d" % N)
        for r, _ in _factor_int(N):
            # (x^(N/r) mod self by repeated squaring, reducing as it goes)
            if pow(x, N // r, self) == self._ring(1):
                return False
        return True

    def sylvester_matrix(self, other, variable=None):
        """The Sylvester matrix of self and other: deg(other) rows of self's
        coefficients, then deg(self) rows of other's, highest first.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^2 + 1).sylvester_matrix(x + 2)
            [1 0 1]
            [1 2 0]
            [0 1 2]
            sage: x = RR['x'].gen(); AA['x']([1, 1]).sylvester_matrix(x^2 - 5*x + 6, x).det()
            12.0000000000000
        """
        if _meets_inexact(self, other):
            a, b = self._common(other)
            return a.sylvester_matrix(b)
        g = self._coerce(other)
        m, n = self.degree(), g.degree()
        N = m + n
        rows = []
        for k in range(n - 1, -1, -1):
            rows.append(list(reversed(self.shift(k).padded_list(N))))
        for k in range(m - 1, -1, -1):
            rows.append(list(reversed(g.shift(k).padded_list(N))))
        from _sage_ffmat import matrix
        return matrix(self._ring._base, N, N, [c for r in rows for c in r])

    def subresultants(self, other):
        """The nonzero subresultants S_0, ..., S_{d-1} of self and other (d
        the smaller degree), by a subresultant remainder sequence.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^3 + 2*x + 1).subresultants(x^2 + 1)
            [2, x + 1]
            sage: (x^2 + 1).subresultants(x^2 + 1)
            []

        A zero polynomial in either place is Sage's pseudo-division error (it
        silently returned [])::

            sage: x.subresultants(R(0))
            Traceback (most recent call last):
            ...
            ZeroDivisionError: Pseudo-division by zero is not possible
            sage: R(0).subresultants(x)
            Traceback (most recent call last):
            ...
            ZeroDivisionError: Pseudo-division by zero is not possible
            sage: x.subresultants(R(3))
            []
        """
        self._need_field("subresultants")
        f, g = self._common(other)
        if not f or not g:
            raise ZeroDivisionError("Pseudo-division by zero is not possible")
        if f.degree() < g.degree():
            f, g = g, f
        m, n = f.degree(), g.degree()
        if not n:
            return []
        import _capacity
        import _memguard
        B = f._ring._base
        p = _engine_prime(B) if isinstance(B, IntegerModRing_) else None
        count = n * (n + 1) // 2
        limit = _capacity.heap_figure() // 4
        if p and m + 1 <= _ENGINE_RESULTANT_MAX:
            need = 4096 + 160 * (m + n) + 48 * count
            if need > limit:
                raise _memguard.memory_guard("Polynomial subresultants", need, limit, "one polynomial computation")
            words = _engine_bin_op("nmod_poly_subresultants", p, f, g)
            if words is not None:
                lengths, coeffs = words
                out, start = [], 0
                for length in lengths:
                    out.append(_from_words(f._ring, coeffs[start:start + length]))
                    start += length
                return out

        # Field form of the Ducos recurrence (engine/arith zpoly).
        # For a drop from n to k, retain S_(n-1) and, across a gap,
        # S_k. Only the intervening indices vanish.
        # (a finite or number field's element has its degree's worth of coefficients; AA's and QQbar's fields have none)
        try:
            d = int(B.absolute_degree() if hasattr(B, "absolute_degree") else B.degree())
        except (AttributeError, NotImplementedError):
            d = 1
        need = 4096 + (m + n + count) * (256 + 64 * d)
        if need > limit:
            raise _memguard.memory_guard("Polynomial subresultants", need, limit, "one polynomial computation")
        l = g.leading_coefficient()
        s = l ** (m - n)
        r = (f % g) * ((-l) ** (m - n + 1))
        out = []
        while r:
            k = r.degree()
            d = g.degree() - k
            out.append(r)
            ratio = r.leading_coefficient() / s
            if d > 1:
                out.append(r * (ratio ** (d - 1)))
            if not k:
                break
            s = out[-1].leading_coefficient()
            factor = ratio * s / g.leading_coefficient()
            g, r = r, (g % r) * (factor if d % 2 else -factor)
        out.reverse()
        return out

    def inverse_series_trunc(self, prec):
        """self^-1 as a power series, modulo x^prec (Newton's iteration).

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (1 + x).inverse_series_trunc(6)
            100*x^5 + x^4 + 100*x^3 + x^2 + 100*x + 1
        """
        prec = int(prec)
        if prec <= 0:
            raise ValueError("the precision must be positive, got %d" % prec)
        c0 = self[0]
        if not c0 or not c0.is_unit():
            raise ValueError("constant term %s is not a unit" % c0)
        r = self._ring(1 / c0)
        k = 1
        while k < prec:
            k = min(2 * k, prec)
            r = (r * (self._ring(2) - self.truncate(k) * r)).truncate(k)
        return r

    def power_trunc(self, n, prec):
        """self^n modulo x^prec.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).power_trunc(3, 4)
            27*x^3 + 27*x^2 + 9*x + 1
        """
        n, prec = int(n), int(prec)
        if n < 0:
            raise ValueError("n must be nonnegative")
        r = self._ring(1).truncate(prec)
        b = self.truncate(prec)
        while n:
            if n & 1:
                r = (r * b).truncate(prec)
            b = (b * b).truncate(prec)
            n >>= 1
        return r

    def multiplication_trunc(self, other, n):
        """self * other modulo x^n.

        EXAMPLES::

            sage: R.<x> = GF(101)[]; (x^5 + 3*x + 1).multiplication_trunc(x^2 + 1, 4)
            3*x^3 + x^2 + 3*x + 1
        """
        n = int(n)
        B = self._ring._base
        if n <= 0:
            # (Sage's classes differ here: over GF(p), p odd, and Z/n a
            # ValueError; over GF(2) and GF(p^k), k > 1, 0 for n = 0 and the
            # whole product for n < 0)
            if isinstance(B, IntegerModRing_) and B._n != 2:
                raise ValueError("length must be > 0")
            return self * self._coerce(other) if n < 0 else Polynomial_ff(self._ring, [])
        return (self.truncate(n) * self._coerce(other).truncate(n)).truncate(n)

    def root_field(self, names=...):
        """The field obtained by adjoining a root of this polynomial.

        EXAMPLES::

            sage: v = GF(5)['v'].gen()
            sage: (v^2 + 2).root_field('a').gen()^2
            3
        """
        if names is ...:
            raise TypeError("root_field() takes at least 1 positional argument (0 given)")
        if not self.is_irreducible():
            raise ValueError("polynomial must be irreducible")
        if self.degree() == 1:
            return self.base_ring()
        return self._ring.quo(self.monic(), names)

    def is_irreducible(self):
        """Whether irreducible (Ben-Or / Rabin test over GF(q)).

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 + 1).is_irreducible(), (x^2 - 1).is_irreducible()
            (True, False)
        """
        B = self._ring._base
        if not B.is_field():
            # (2x + 2 = 2 (x + 1) over Z/4: the criterion is for fields, the
            # second review's R2-POL-F7; factor() refuses these rings too)
            raise NotImplementedError("irreducibility over %r, which is not a field" % B)
        n = self.degree()
        if n <= 0:
            return False
        if n == 1:
            return True
        # in Rust (engine/web nmod_poly_is_irreducible: Rabin's test in one
        # call) over a prime field within its cap; an engine without the op
        # keeps the Ben-Or loop below
        p = _engine_prime(B) if isinstance(B, IntegerModRing_) else None
        if p and _flen(self) <= _ENGINE_IRRED_MAX_LEN:
            w = _engine_bin_op("nmod_poly_is_irreducible", p, self)
            if w is not None:
                return bool(w[0][0])
        f = self.monic()
        q = self._finite_order()
        x = self._ring.gen()
        h = x
        for i in range(1, n // 2 + 1):
            h = pow(h, q, f)
            if (h - x).gcd(f).degree() > 0:
                return False
        return True

    def change_ring(self, R):
        """The polynomial with coefficients mapped into R.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x + 3).change_ring(GF(7)).parent()
            Univariate Polynomial Ring in x over Finite Field of size 7
            sage: (x^2 + 3).change_ring(ZZ)
            x^2 + 3
            sage: S.<t> = GF(4)[]; (t^2 + t + 1).change_ring(GF(16))
            t^2 + t + 1
            sage: matrix(RR, [[1.5, 2], [3, 4]]).charpoly().change_ring(QQ)
            x^2 - 11/2*x

        As Sage's: the integers and the rationals take a prime field's
        elements (by their lifts), the integers also an element of a larger
        field lying in its prime field; another finite field takes them as
        Sage coerces between the two fields (the shared core's embedding and
        descent, one budget for all the coefficients, admitted before any
        is moved), else Sage's error.  A zero polynomial goes anywhere.
        """
        sa, S = _sa(), _ffsub()
        P = self._ring.change_ring(R)
        # (the polynomial's own coefficient list: not copied, converted or
        # visited before its work is charged; the hardening review LIMIT-F3-2)
        cs, B = self._c, self._ring._base
        if not cs:
            return P(0)
        budget = [S.WORK]
        refuse = lambda: NotImplementedError("change_ring of a polynomial of degree %d to %r is not supported yet (work)" % (len(cs) - 1, R))
        if R is sa.ZZ or R is sa.QQ:
            if isinstance(B, FiniteField_ext):
                if R is sa.QQ:
                    raise TypeError("unable to convert %r to a rational" % cs[0])
                S.charge(budget, len(cs) * B._n, refuse)
                vs = [S.prime_value(c) for c in cs]
                if any(v is None for v in vs):
                    raise TypeError("not in prime subfield")
                return P(vs)
            S.charge(budget, len(cs), refuse)
            if not isinstance(B, IntegerModRing_):
                # No integer lifts outside Z/n: int() of a coefficient in
                # AA, RR or CC would silently drop its fractional part (the
                # characteristic polynomial of a real matrix is one).
                return P([R(c) for c in cs])
            return P([int(c) for c in cs])
        if _is_finite_field(B) and _is_finite_field(R) and (_ff_embeds(B, R) or _ff_embeds(R, B)):
            fail = lambda x: ValueError("%s is not in the image of (map internal to coercion system -- copy before use)\nRing morphism:\n  From: %r\n  To:   %r" % (x, R, B))
            return P(S.change(cs, R, budget, _ff_bounded("change_ring", B, R), fail, B))
        if isinstance(B, FiniteField_ext) and int(R.characteristic()) != _ff_char(B):
            # (another characteristic: Sage converts an element of the prime
            # field by its integer, and refuses any other, as a rational)
            S.charge(budget, len(cs) * B._n, refuse)
            vs = [S.prime_value(c) for c in cs]
            for c, v in zip(cs, vs):
                if v is None:
                    raise TypeError("unable to convert %r to a rational" % c)
            return P([R(v) for v in vs])
        # (other rings: each coefficient converted as Sage converts it, its
        # errors Sage's; the conversions are by value, a word each)
        S.charge(budget, len(cs) * max(_ff_degree(B) if _is_finite_field(B) else 1, int(R.degree()) if hasattr(R, "degree") else 1), refuse)
        return P([R(c) for c in cs])

    def map_coefficients(self, f, new_base_ring=None):
        """The polynomial with f applied to each nonzero coefficient (as
        Sage's: a zero stays zero): over f's codomain for a homomorphism of
        finite fields (by the shared core: its work for all the
        coefficients admitted before any is mapped) or a coercion, else over
        new_base_ring, or this base ring.

        EXAMPLES::

            sage: F.<a> = GF(4); K.<b> = GF(16); R.<t> = F[]
            sage: (t^2 + a*t + 1).map_coefficients(Hom(F, K)[0])
            t^2 + (b^2 + b)*t + 1
            sage: (t + a).map_coefficients(lambda c: c^2)
            t + a + 1
        """
        name = self._ring._name
        if isinstance(f, FiniteFieldHomomorphism):
            D, U, S = f.domain(), f.codomain(), _ffsub()
            p, un, _ = S.pnq(U)
            sn = _ff_degree(D)
            # (charged from the number of coefficients before any is
            # converted or mapped; the hardening review LIMIT-F3-2)
            each = 1 + (un if sn == 1 else sn * (S.mn(p, un) + un))
            refuse = _ff_bounded("map_coefficients", D, U)
            paid = [len(self._c) * each]
            S.charge([S.WORK], paid[0], refuse)
            cs = [D(c) for c in self._c]
            ys = [S.apply(c, U, f._img, paid, refuse) for c in cs]
            T = U if new_base_ring is None else new_base_ring
            return _sa().PolynomialRing(T, name, _internal=True)([T(y) for y in ys] if T is not U else ys)
        T = new_base_ring if new_base_ring is not None else f.codomain() if isinstance(f, _parents.Map) else self._ring._base
        # (a function's own work is the caller's; the copy, a word each)
        _ffsub().charge([_ffsub().WORK], len(self._c), lambda: NotImplementedError("map_coefficients of a polynomial of degree %d is not supported yet (work)" % self.degree()))
        return _sa().PolynomialRing(T, name, _internal=True)([T(f(c)) if c else T(0) for c in self._c])

    def factor(self, **kwds):
        """The factorization into monic irreducibles (Sage's order: by degree,
        then coefficients).

        EXAMPLES::

            sage: R.<x> = GF(2)[]; (x^4 + 1).factor()
            (x + 1)^4
            sage: S.<y> = GF(9, 'a')[]; a = S.base_ring().gen()
            sage: (y^2 + a*y + a + 1).factor()
            (y + 2*a)^2
        """
        if isinstance(self.base_ring(), IntegerModRing_) and not self.base_ring().is_field():
            raise NotImplementedError("factorization of polynomials over rings with composite characteristic is not implemented")
        if not _is_ff_base(self.base_ring()):
            if _both_algebraic(self, self):
                from _sage_order import split_polynomial
                return split_polynomial(self, self.base_ring() is _sa().AA)
            K = self.base_ring()
            if hasattr(K, "absolute_field"):
                from _sage_nfpoly import NFFactorization
                A = K.absolute_field("a")
                back, forward = A.structure()
                F = A[self.variable_name()]([forward(c) for c in self.list()]).factor()
                items = [(self.parent()([back(c) for c in h.list()]), e) for h, e in F]
                return NFFactorization(items, back(F.unit()), self.parent())
            raise NotImplementedError("Cannot factor polynomials over %s. Convert the coefficients to an absolute number field first." % K)
        F = _ff_roots()._Polynomial_ff_factor(self, **kwds)
        if not F:
            from _sage_poly import PolyFactorization
            return PolyFactorization([], F.unit(), field=True)
        return F

    def roots(self, ring=None, multiplicities=True, algorithm=None):
        """The roots in the base field, with multiplicities.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 - 1).roots(), (x^2 - 1).roots(multiplicities=False)
            ([(6, 1), (1, 1)], [6, 1])

        Modulo a composite integer there are no multiplicities, as in Sage::

            sage: S.<y> = Zmod(12)[]; (y^2 - 1).roots(multiplicities=False)
            [5, 1, 11, 7]
        """
        return _ff_roots()._Polynomial_ff_roots(self, ring, multiplicities, algorithm)

    def _roots_in(self, L, multiplicities):
        """The roots in L, a finite field this base field coerces into (its
        overfield), by the shared core (plan-finite-fields F3, Magma's
        RootsInSplittingField): the factorization's work charged first,
        then the roots' (split_cost: each irreducible factor whose degree
        divides [L : K] gives one root by equal-degree splitting over L and
        its conjugates), before any root is found; in Sage's order (by
        multiplicity, then the integer representation of -r, as its
        factors x - r are ordered)."""
        S, B = _ffsub(), self._ring._base
        if not self._c:
            raise ArithmeticError("factorization of 0 is not defined")
        n = self.degree()
        if n < 1:
            return []
        p, kn, _ = S.pnq(B)
        ln = S.pnq(L)[1]
        refuse = lambda: NotImplementedError("roots of a polynomial of degree %d in %r are not supported yet (work)" % (n, L))
        budget = [S.WORK]
        S.charge(budget, S.factor_cost(n, B), refuse)
        factors = [(g, int(e)) for g, e in self.factor() if (ln // kn) % g.degree() == 0]
        cost, hits = S.split_cost(B, ln, [(g.degree(), e) for g, e in factors], False)
        S.charge(budget, cost, refuse)
        S.keep(hits)
        rs = S.split_roots([(list(g._c), e) for g, e in factors], B, L, [cost], refuse, False)
        rs.sort(key=lambda t: (t[1], _sort_key(-t[0])))
        return [(r, e) for r, e, _ in rs] if multiplicities else [r for r, e, _ in rs]

    def splitting_field(self, names, map=False):
        """The splitting field over the base field K, GF(p^n) named names,
        n = deg K times the lcm of the degrees of the irreducible factors
        (K itself when they are linear), and with map=True the embedding of
        K (Conway's: its generator to g^((q_L - 1)/(q_K - 1))), by the
        shared core: the factorization's work charged first, the field of at
        most EMBED_MAX elements (ff.embed_max, unlimited by default) checked on
        the degrees, its Conway search within
        the budget left (plan-finite-fields F3).

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (x^2 + 2).splitting_field('b')
            Finite Field in b of size 5^2
            sage: K.<b> = (x^2 + 2).splitting_field(); (x^2 + 2).roots(K)
            [(3*b + 1, 1), (2*b + 4, 1)]
        """
        S, B = _ffsub(), self._ring._base
        if not self._c:
            # (Sage 10.9 crashes here; a ValueError in words instead)
            raise ValueError("the splitting field of the zero polynomial is not defined")
        n = self.degree()
        refuse = lambda: NotImplementedError("splitting_field of a polynomial of degree %d over %r is not supported yet (splitting field or work)" % (n, B))
        budget = [S.WORK]
        nl = S.pnq(B)[1]
        if n >= 1:
            S.charge(budget, S.factor_cost(n, B), refuse)
            nl = S.split_degree([g.degree() for g, _ in self.factor()], B, refuse)
        name = names[0] if isinstance(names, (list, tuple)) else names
        L = S.split_field(B, nl, budget, refuse, name)
        if L is B and _ff_degree(B) == 1 and B._impl == "modn":
            L = B.prime_subfield()
        if not map:
            return L
        if L is B:
            return L, FiniteFieldHomomorphism(B, B, B.gen() if _ff_degree(B) > 1 else None, identity=True)
        p, ln, _ = S.pnq(L)
        if _ff_degree(B) == 1:
            return L, FiniteFieldHomomorphism(B, L) if ln > 1 else L.coerce_map_from(B)
        S.charge(budget, S.degree_cost(_ff_degree(B), p, ln, set()), refuse)
        return L, FiniteFieldHomomorphism(B, L, S.image(B, L))

    def subs(self, *args, **kwds):
        """Substitute for the variable.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (x^2 + 1).subs(x=2), (x^2 + 1).subs(3)
            (5, 3)
            sage: (x^2 + 1).subs(x=zero_matrix(GF(7), 2))
            [1 0]
            [0 1]
            sage: (x+1).subs({x:ZZ['z'].gen()}).base_ring()
            Finite Field of size 7
        """
        from _sage_poly import _univariate_subs
        return _univariate_subs(self, args, kwds)

    substitute = subs




def _extension_key(a):
    # GF selects pari_ffelt by default for odd extensions of size >= 65536.
    K = a._parent
    if K._impl == "pari_ffelt":
        digits = _ptrim(list(a._c))
        return len(digits), digits
    if K._impl in ("givaro", "ntl"):
        return a._c[::-1]
    raise NotImplementedError("Cannot compare elements in this representation of %s. Construct the field with its default implementation." % K)


def _sort_key(c):
    if isinstance(c, IntegerMod):
        return c._v
    if isinstance(c, FiniteFieldElement):
        return _extension_key(c)
    return 0


def _ordinal(n):
    """'1st', '2nd', '3rd', '4th', ... as Sage writes them."""
    if 10 <= n % 100 <= 20:
        return "%dth" % n
    return "%d%s" % (n, {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th"))


def _moebius(n):
    """The Moebius function of n >= 1."""
    r = 1
    for p, e in _factor_int(n):
        if e > 1:
            return 0
        r = -r
    return r


def _sqf_items(f):
    """The squarefree decomposition of the monic f over GF(q) as (g, e)
    pairs: Yun's steps for the exponents prime to p, then the p-th root of
    what remains, recursively, its exponents times p."""
    R = f._ring
    out = []
    if f.degree() <= 0:
        return out
    c = f.gcd(f.derivative())
    w = f // c
    i = 1
    while w.degree() > 0:
        y = w.gcd(c)
        z = w // y
        if z.degree() > 0:
            out.append((z.monic(), i))
        i += 1
        w, c = y, c // y
    if c.degree() > 0:
        B = R._base
        p = int(B.characteristic())
        q = int(B.order())
        # (c is a polynomial in x^p: its p-th root takes every p-th
        # coefficient to the power q / p, the inverse of Frobenius)
        root = Polynomial_ff(R, [a ** (q // p) for a in c._c[::p]])
        out.extend((g, e * p) for g, e in _sqf_items(root.monic()))
    return out




def _cz_factor(f):
    """Cantor-Zassenhaus over GF(q) for a monic f: [(g, e)]."""
    R = f._ring
    K = R._base
    q = int(K.order())
    p = int(K.characteristic())
    out = []
    for g, e in _sqf(f, p, q):
        for h, d in _ddf(g, q):
            for factor in _edf(h, d, q):
                out.append((factor, e))
    return out


def _pth_root(c, p, q):
    # in GF(q), the p-th root of c is c^(q/p)
    return c ** (q // p)


def _sqf(f, p, q):
    """Squarefree decomposition [(g, e)] in characteristic p."""
    R = f._ring
    out = []
    df = f.derivative()
    if not df:
        # f = g(x^p): take p-th roots
        g = Polynomial_ff(R, [_pth_root(c, p, q) for c in f._c[::p]])
        return [(h, e * p) for h, e in _sqf(g.monic(), p, q)]
    c = f.gcd(df)
    w = f // c
    i = 1
    while w.degree() > 0:
        y = w.gcd(c)
        z = w // y
        if z.degree() > 0:
            out.append((z.monic(), i))
        i += 1
        w, c = y, c // y
    if c.degree() > 0:
        g = Polynomial_ff(R, [_pth_root(cc, p, q) for cc in c._c[::p]])
        out += [(h, e * p) for h, e in _sqf(g.monic(), p, q)]
    return out


def _ddf(f, q):
    """Distinct-degree factorization: [(product of the irreducible factors of
    degree d, d)]."""
    R = f._ring
    x = R.gen()
    out = []
    h = x
    d = 0
    g = f
    while g.degree() >= 2 * (d + 1):
        d += 1
        h = pow(h, q, g)
        a = (h - x).gcd(g)
        if a.degree() > 0:
            out.append((a, d))
            g = g // a
            h = h % g
    if g.degree() > 0:
        out.append((g, g.degree()))
    return out


def _edf(f, d, q):
    """Equal-degree splitting of f (product of irreducibles of degree d)."""
    n = f.degree()
    if n == d:
        return [f.monic()]
    R = f._ring
    K = R._base
    p = int(K.characteristic())
    import random as _random  # (on use: its import draws entropy)
    rng = _random.Random(n * 1000003 + d)
    while True:
        a = Polynomial_ff(R, [K(rng.randrange(p)) if isinstance(K, IntegerModRing_) else K._make([rng.randrange(p) for _ in range(K._n)]) for _ in range(n)])
        if a.degree() < 1:
            continue
        if q % 2:
            b = pow(a, (q ** d - 1) // 2, f) - 1
        else:
            # the trace map a + a^2 + ... + a^(2^(k d - 1)), q = 2^k
            k = int(K.degree()) if isinstance(K, FiniteField_ext) else 1
            b = a
            t = a
            for _ in range(k * d - 1):
                t = pow(t, 2, f)
                b = b + t
        g = f.gcd(b)
        if 0 < g.degree() < n:
            return _edf(g, d, q) + _edf(f // g, d, q)


import _sage_frac as _frac
_frac._install_ring_extras(PolynomialRing_ff_)
