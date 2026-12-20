"""Number fields as in Sage: NumberField, QuadraticField, their elements,
prime ideals, class groups, unit groups, regulators and integral bases,
computed by the Rust engine (sagebrush.nf: engine/classgroup, clean-room,
MIT/Apache). Class groups, regulators and unit groups use the fast
analytic certificate by default (see lib/_erh.py). With proof=True,
unconditional=True selects the independent class group certificate.
Both require proofs of the primes used to compute the order.

Vocabulary: h is the class number, cyc the cyclic invariants (largest first),
w the roots-of-unity count, and regulator a decimal string from the engine.
The low-level wrappers live in sagebrush.nf; this module selects proof policy,
caches results, and presents Sage-style field objects."""

# Algorithm crossover for the existing quadratic shortcut; not a proof bound.
_QUADRATIC_SHORTCUT_DISCRIMINANT = 1000
# Keep independent reduced-form enumeration within its existing work limit.
_QUADRATIC_FORMS_CHECK_LIMIT = 10**5

from fractions import Fraction as _F
import functools as _ft
from _erh import unproven as _unproven
import sys as _sys


def _is_nf_polynomial(x):
    """Whether x is a polynomial over a number field (_sage_nfpoly, loaded on demand)."""
    m = _sys.modules.get("_sage_nfpoly")
    return m is not None and isinstance(x, m.Polynomial_nf)


def _sa():
    import sage_all
    return sage_all


def _nf():
    from _sagebrush_lib import nf
    return nf


# See lib/_erh.py. Only proof=False accepts the stopping estimate or
# probable primes. Keep those quadratic results in a separate cache.
def _proof_required(proof):
    return _sa().proof.number_field() if proof is None else proof


def _count_reduced_forms(D):
    """h(D) for a fundamental discriminant D < 0: the number of reduced forms
    (a, b, c), b^2 - 4ac = D, |b| <= a <= c, b >= 0 if |b| = a or a = c
    (all primitive, D being fundamental)."""
    h = 0
    a = 1
    while 3 * a * a <= -D:
        for b in range(-a + 1, a + 1):
            if (b - D) % 2 or (b * b - D) % (4 * a):
                continue
            c = (b * b - D) // (4 * a)
            if c >= a and not (a == c and b < 0):
                h += 1
        a += 1
    return h


def _count_real_classes(D):
    """h(D) for a fundamental discriminant D > 0, by reduced indefinite
    forms: (a, b, c) with b^2 - 4ac = D, 0 < b < sqrt D and
    sqrt D - b < 2|a| < sqrt D + b, in orbits of the cycle step
    rho(a, b, c) = (c, b', (b'^2 - D)/(4c)) (b' = -b mod 2|c|,
    sqrt D - 2|c| < b' < sqrt D) together with (a, b, c) -> (-a, b, -c),
    which identifies the narrow classes of I and lambda I, N(lambda) < 0
    (Cohen, GTM 138, 5.6).  Exact integer comparisons; checked against Sage
    for the 909 fundamental D < 3000."""
    from math import isqrt
    k = isqrt(D)
    lt = lambda x: x < 0 or x * x < D      # x < sqrt D
    gt = lambda x: x > 0 and x * x > D     # x > sqrt D
    forms = set()
    for b in range(1, k + 1):
        if (b - D) % 2 or not lt(b):
            continue
        n = (D - b * b) // 4               # -ac > 0
        for a in range(1, n + 1):
            if n % a == 0 and gt(2 * a + b) and lt(2 * a - b):
                forms.add((a, b, -(n // a)))
                forms.add((-a, b, n // a))
    seen, h = set(), 0
    for f in forms:
        if f in seen:
            continue
        h += 1
        stack = [f]
        while stack:
            g = stack.pop()
            if g in seen:
                continue
            seen.add(g)
            a, b, c = g
            bp = k - ((k + b) % (2 * abs(c)))
            stack.append((c, bp, (bp * bp - D) // (4 * c)))
            stack.append((-a, b, -c))
    return h


def _q(c):
    """A coefficient for printing: int or a Sage Rational."""
    f = _F(c)
    if f.denominator == 1:
        return int(f.numerator)
    return _sa().Rational._from_coprime_ints(f.numerator, f.denominator)


def _repr_poly(coeffs, name):
    from _sage_modular import _poly_repr
    c = [_q(x) for x in coeffs]
    while c and c[-1] == 0:
        c.pop()
    return _poly_repr(c, name) if c else "0"


def _int_coeffs(f):
    """The integer coefficients (constant first) of a polynomial given as a
    Sage-style Polynomial, a list, or a symbolic expression in x."""
    from _sage_poly import Polynomial
    if isinstance(f, Polynomial):
        c = [_F(a) for a in f.list()]
        name = f.variable_name()
    elif isinstance(f, (list, tuple)):
        c = [_F(a) for a in f]
        name = "x"
    else:
        # a symbolic expression: as a polynomial in its variable
        try:
            p = f.polynomial(_sa().QQ) if hasattr(f, "polynomial") else _sa().QQ["x"](f)
            c = [_F(a) for a in p.list()]
            name = p.variable_name()
        except Exception:
            raise TypeError("cannot make a number field from %r" % (f,))
    while c and c[-1] == 0:
        c.pop()
    return c, name


def _monic_model(c):
    """For f (rational coefficients, constant first): the integral monic
    model h(y) = d^n g(y/d) of g = f / lc(f), with d the least common
    denominator of g's coefficients, and d. The field's generator alpha, a
    root of f, is y/d: alpha^i = y^i / d^i.  (d is 1 for a monic integral f,
    whose h is f itself.)"""
    n = len(c) - 1
    g = [_F(a) / c[-1] for a in c]
    d = 1
    for a in g:
        d = d * a.denominator // _gcd_int(d, a.denominator)
    h = [g[i] * d ** (n - i) for i in range(n + 1)]
    assert all(a.denominator == 1 for a in h)
    return [int(a) for a in h], d



def _exact_int(x, what):
    """Convert exactly: refuse fractional coefficients and exponents."""
    q = _F(x)
    if q.denominator != 1:
        raise TypeError("%s must be an integer, not %s" % (what, x))
    return int(q.numerator)

from _parents import ParentMethods as _ParentMethods  # Sage's generic parent methods (defaults)
class NumberField_absolute(_ParentMethods):
    """K = Q[x]/(f), f irreducible over Q; the arithmetic on the integral
    monic model h of f (_monic_model), the generator a = y/d for h's root y.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K = NumberField(x^2 - 2, 'a'); K
        Number Field in a with defining polynomial x^2 - 2
        sage: type(K).__name__  # sagebrush only
        'NumberField_absolute'
    """

    _element_class = None  # NumberFieldElement (set below; subclasses override)
    # matrices over K by exact Gaussian elimination, as over QQbar
    _is_generic_field = True

    def __init__(self, f, name, embedding_repr=None, irreducible=False):
        # (irreducible: known to be, not factored again, a cyclotomic
        # polynomial in Magma mode)
        # (f as given, rational and perhaps not monic, is the user's; the
        # arithmetic and the engine work on the integral monic model h of it,
        # _f, whose root y is d times the generator: _monic_model)
        uf, self._var = _int_coeffs(f)
        if len(uf) < 2:
            raise ValueError("the defining polynomial must have degree at least 1")
        self._uf = tuple(uf)
        self._f, self._d = _monic_model(uf)
        if not irreducible and not _nf_irreducible(tuple(self._f)):
            raise ValueError("defining polynomial (%s) must be irreducible" % _repr_poly(self._uf, self._var))
        self._name = name
        self._n = len(self._f) - 1
        self._emb = embedding_repr
        self._data = None
        self._bnf = None
        self._bnf_uncertified = None

    # ---- naming and printing
    def __repr__(self):
        n = getattr(self, "_cyclotomic_order", None)
        if n is not None:
            return "Cyclotomic Field of order %d and degree %d" % (n, len(self._f) - 1)
        s = "Number Field in %s with defining polynomial %s" % (self._name, _repr_poly(self._uf, self._var))
        return s + (" with %s = %s" % (self._name, self._emb) if self._emb else "")

    def _first_ngens(self, k):
        return (self.gen(),)[:k]

    def __getitem__(self, names):
        """A polynomial ring over the number field: K['x,y'], K.<...>[].

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<u,v> = K[]; (u + a*v)^2
            u^2 + (2*a)*u*v + 2*v^2
        """
        import _sage_poly
        return _sage_poly.PolynomialRing(self, names)

    def gen(self, i=0):
        """The generator (the class of x).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').gen()
            a
        """
        if i != 0:
            raise IndexError("only one generator")
        return self([0, 1])

    def gens(self):
        """The generators (a 1-tuple).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').gens()
            (a,)
        """
        return (self.gen(),)

    def variable_name(self):
        """The name of the generator.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').variable_name()
            'a'
        """
        return self._name

    def __call__(self, x):
        """Convert a number, a list of coefficients or a polynomial into the field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: K(3), K([1, 2]), K(x^2 + x)
            (3, 2*a + 1, a + 2)

        A real number converts through QQ, as in Sage (the simplest rational at its precision);
        QQ's refusals stand, past its precision bound and for a decimal literal after x + 0 or
        x * 1 whose two readings (as a literal, and as RR) differ::

            sage: K.<a> = QuadraticField(2)
            sage: K(0.1 + 0), K([0.5 * 1, 1])
            (1/10, a + 1/2)

        Where the two readings differ, QQ's refusal stands.  In Sage, x + int(0) (and sum([x]),
        which starts from int 0) keeps x a RealLiteral, whose QQ is its literal reading, while
        x + 0 with an Integer 0 is a RealNumber, whose QQ is its RR reading: for x = 1.23456789,
        Sage 10.10 gives K(sum([x])) = 111246778/90109891 but K(x + 0) = 123456789/100000000.
        Here an int and an Integer are one type, so the two cases are the same object::

            sage: K(sum([1.23456789]))  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: QQ of x + 0 or x * 1 for a decimal literal x is not implemented: Sage keeps x a literal when 0 or 1 is a Python int and not when it is an Integer, which are one type here; use QQ(x) itself, QQ(float(x)), or QQ('decimal string')
            sage: K(RealField(16385)(1/3))  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: QQ of a real number of more than 16384 bits of precision is not implemented
        """
        if isinstance(x, NumberFieldElement):
            if x._K is not self:
                # (a conversion, not a coercion, as Sage: an element of another
                # field converts when it is rational, through Q's inclusion in
                # every field; otherwise no natural embedding is chosen.  The
                # coercions between unrelated fields stay refused)
                if all(c == 0 for c in x._c[1:]):
                    return self(x._c[0])
                raise TypeError("No compatible natural embeddings found for %s and %s" % (self, x._K))
            return x
        if isinstance(x, (list, tuple)):
            c = self._from_user([_real_to_q(a) for a in x])
            c += [_F(0)] * (self._n - len(c))
            return self._element_class(self, _reduce(c, self._f))
        from _sage_poly import Polynomial
        if isinstance(x, Polynomial):
            return self(x.list())
        if _is_nf_polynomial(x):
            # (a polynomial over a number field converts when it is a
            # constant, as Sage's K(R(2)); a polynomial over QQ above is read
            # in the generator)
            if x.degree() > 0:
                raise TypeError("%s is not a constant polynomial" % (x,))
            c = x[0]
            # (from another field, through QQ: Sage's message names the rational)
            return c if c._K is self else self(c._rational_())
        return self._element_class(self, [_real_to_q(x)] + [_F(0)] * (self._n - 1))

    def has_coerce_map_from(self, S):
        """Whether there is a canonical map from S: the field itself, ZZ and QQ
        (and their Python types); not another number field, whose elements
        convert (K(x), when rational) but don't coerce, as in Sage.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2); L.<b> = NumberField(x^3 - 3)
            sage: K.has_coerce_map_from(QQ), K.has_coerce_map_from(L)
            (True, False)
        """
        sa = _sa()
        if S is self or S is sa.ZZ or S is sa.QQ or S is int:
            return True
        if isinstance(S, NumberField_absolute) or S in (bool, float, complex, _F):
            return False
        # (no inexact parent, real or complex, and neither QQbar nor AA, maps
        # into a number field, embedded or not)
        if getattr(S, "is_exact", None) is not None and not S.is_exact():
            return False
        if type(S).__name__.startswith(("RealField", "ComplexField", "RealDoubleField", "ComplexDoubleField", "RealBallField", "ComplexBallField", "RealIntervalField", "ComplexIntervalField")):
            return False
        if S is getattr(sa, "QQbar", None) or S is getattr(sa, "AA", None):
            return False
        raise NotImplementedError("has_coerce_map_from: a number field knows its maps from itself, ZZ, QQ and other number fields")

    def coerce(self, x):
        """x by the canonical map into this field: an element of the field, an
        integer or a rational; an element of another number field is refused
        (K(x) converts it when it is rational), as in Sage."""
        if isinstance(x, NumberFieldElement):
            if x._K is self:
                return x
            raise TypeError("no canonical coercion from %s to %s" % (x._K, self))
        sa = _sa()
        par = None
        if hasattr(x, "parent"):
            try:
                par = x.parent()
            except TypeError:
                par = None
        # (a Python int, or an element of ZZ or QQ: a plain fractions.Fraction
        # has no canonical map, as in Sage)
        if (isinstance(x, int) and not isinstance(x, bool)) or par is sa.ZZ or par is sa.QQ:
            return self(x)
        if isinstance(x, (_F, bool, float, complex)):
            raise TypeError("no canonical coercion from %s to %s" % (type(x), self))
        raise NotImplementedError("coerce: a number field coerces its own elements, integers and rationals")

    # ---- the user's coordinates (on 1, alpha, alpha^2, ...) and the model's (on 1, y, y^2, ..., y = d alpha)
    def _from_user(self, c):
        d = self._d
        return list(c) if d == 1 else [_F(a) / d ** i for i, a in enumerate(c)]

    def _to_user(self, c):
        d = self._d
        return list(c) if d == 1 else [_F(a) * d ** i for i, a in enumerate(c)]

    def _from_model(self, c):
        """The element with the model's coordinates c (y basis, reduced)."""
        c = [_F(a) for a in c]
        c += [_F(0)] * (self._n - len(c))
        return self._element_class(self, _reduce(c, self._f))

    def __eq__(self, other):
        # the embedding is part of the field, as in Sage (QuadraticField(2)
        # differs from NumberField(x^2 - 2)), so that equal fields are the
        # same object (_unique) and their elements, ideals and coercions agree
        # (a cyclotomic field, with its canonical embedding, is likewise not
        # NumberField of the cyclotomic polynomial)
        return (isinstance(other, NumberField_absolute) and other._uf == self._uf and other._name == self._name
                and getattr(other, "_emb", None) == getattr(self, "_emb", None)
                and getattr(other, "_cyclotomic_order", None) == getattr(self, "_cyclotomic_order", None))

    def __hash__(self):
        return hash((self._uf, self._name, getattr(self, "_emb", None), getattr(self, "_cyclotomic_order", None)))

    def __contains__(self, x):
        return isinstance(x, NumberFieldElement) and x._K is self

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: latex(NumberField(x^2 - 5, 'a')), latex(QuadraticField(2)), latex(CyclotomicField(5))
            (\\Bold{Q}[a]/(a^{2} - 5), \\Bold{Q}(\\sqrt{2}), \\Bold{Q}(\\zeta_{5}))
        """
        v = _latex_name(self)
        n = getattr(self, "_cyclotomic_order", None)
        if v.startswith("\\sqrt") or (n is not None and self._name == "zeta%d" % n):
            # QuadraticField, and a cyclotomic field under its default name
            return "\\Bold{Q}(%s)" % v
        terms = []
        f = self._uf
        for i in range(len(f) - 1, -1, -1):
            c = _F(f[i])
            if c == 0:
                continue
            mono = "" if i == 0 else v if i == 1 else "%s^{%d}" % (v, i)
            a = abs(c)
            num = str(a.numerator) if a.denominator == 1 else "\\frac{%d}{%d}" % (a.numerator, a.denominator)
            t = num if not mono else (mono if a == 1 else "%s %s" % (num, mono))
            terms.append(("-" if c < 0 else "+", t))
        s = ("-" if terms[0][0] == "-" else "") + terms[0][1]
        for sign, t in terms[1:]:
            s += " %s %s" % (sign, t)
        return "\\Bold{Q}[%s]/(%s)" % (v, s)

    # ---- invariants
    def zero(self):
        """0 and 1 of K (as the matrices over K, which run Gaussian
        elimination over the field, ask for them).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K = NumberField(x^2 - 2, 'a'); K.zero(), K.one()
            (0, 1)
        """
        return self(0)

    def one(self):
        """1.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'b').one()
            1
        """
        return self(1)

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 1, 'i').characteristic()
            0
        """
        return _sa().Integer(0)

    def base_ring(self):
        """QQ: an absolute number field is a vector space over QQ.

        EXAMPLES::

            sage: QuadraticField(2, 'a').base_ring()
            Rational Field
        """
        return _sa().QQ

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K = NumberField(x^2 - 2, 'a'); K.is_field(), K.is_exact(), K.is_finite()
            (True, True, False)
        """
        return True

    def is_exact(self):
        """True.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').is_exact()
            True
        """
        return True

    def is_finite(self):
        """False.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').is_finite()
            False
        """
        return False

    def order(self):
        """+Infinity.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').order()
            +Infinity
        """
        return _sa().infinity

    def degree(self):
        """The degree over QQ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^5 - x - 1, 'a').degree()
            5
        """
        return self._n

    absolute_degree = degree

    def polynomial(self):
        """The defining polynomial.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').polynomial()
            x^3 - 2
        """
        return _sa().QQ[self._var]([_q(c) for c in self._uf])

    defining_polynomial = polynomial
    absolute_polynomial = polynomial

    def _nfdata(self):
        if self._data is None:
            self._data = _nf().nf_data(self._f)
        return self._data

    def discriminant(self):
        """The discriminant of the field (of its maximal order).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').discriminant(), NumberField(x^3 - 2, 'a').discriminant()
            (5, -108)
            sage: CyclotomicField(12).discriminant(), CyclotomicField(9).discriminant()
            (144, -19683)
        """
        n = getattr(self, "_cyclotomic_order", None)
        if n is not None and n >= 1:
            return _cyclotomic_disc(n)
        return self._nfdata()["disc"]

    disc = discriminant
    absolute_discriminant = discriminant

    def signature(self):
        """(r1, r2): the numbers of real and of pairs of complex embeddings.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').signature(), NumberField(x^4 - 2, 'a').signature()
            ((1, 1), (2, 1))
        """
        d = self._nfdata()
        return (d["r1"], d["r2"])

    def is_totally_real(self):
        """Whether every embedding is real.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').is_totally_real(), NumberField(x^3 - 2, 'a').is_totally_real()
            (True, False)
        """
        return self.signature()[1] == 0

    def is_totally_imaginary(self):
        """Whether no embedding is real.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 1, 'a').is_totally_imaginary(), NumberField(x^3 - 2, 'a').is_totally_imaginary()
            (True, False)
        """
        return self.signature()[0] == 0

    def galois_group(self, type=None, algorithm=None, names=None, proof=None):
        """The Galois group of the Galois closure (degree <= 13, or 17, 19, 23), computed by
        Sagebrush's engine/galois, as the transitive group nTk.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').galois_group()
            Galois group 3T2 (S3) with order 6 of x^3 - 2
        """
        if getattr(self, "_galois", None) is None or (proof and not self._galois.proven):
            from sage_permgroup import galois_group
            G = galois_group(self._f, proof=proof)
            G._text = "Galois group %s (%s) with order %s of %s" % (G.transitive_label(), G.name(), G._order_str, _repr_poly(self._f, self._var))
            self._galois = G
        return self._galois

    def is_galois(self):
        """Whether the field is Galois over QQ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').is_galois(), NumberField(x^3 - 3*x - 1, 'a').is_galois()
            (False, True)
        """
        return int(self.galois_group()._order_str) == self._n

    def integral_basis(self):
        """A basis of the ring of integers (Sage's HNF basis).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').integral_basis()
            [1/2*a + 1/2, a]
            sage: NumberField(x^3 - 19, 'a').integral_basis()
            [1/3*a^2 + 1/3*a + 1/3, a, a^2]
        """
        d = self._nfdata()
        return [self._from_model([_F(c, d["den"]) for c in row]) for row in d["basis"]]

    def maximal_order(self):
        """The ring of integers.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: O = NumberField(x^2 - 5, 'a').maximal_order(); O
            Maximal Order generated by 1/2*a + 1/2 in Number Field in a with defining polynomial x^2 - 5
            sage: O.basis()
            [1/2*a + 1/2, a]
        """
        return Order(self)

    ring_of_integers = maximal_order

    def number_of_roots_of_unity(self):
        """The number of roots of unity in the field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 3, 'a').number_of_roots_of_unity(), NumberField(x^2 + 1, 'a').number_of_roots_of_unity()
            (6, 4)
        """
        return self._nfdata()["w"]

    def unit_group(self, proof=None, *, unconditional=False):
        """The unit rank and torsion order. With proof enabled, require
        both completeness of the roots of unity and the class_group
        certificate (see lib/_erh.py). Use unconditional=True for the
        independent certificate.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: U = NumberField(x^3 - 2, 'a').unit_group(); U
            Unit group with structure C2 x Z of Number Field in a with defining polynomial x^3 - 2
            sage: U.rank()
            1
            sage: NumberField(x^4 - 10*x^2 + 1, 'a').unit_group(proof=True)
            Unit group with structure C2 x Z x Z x Z of Number Field in a with defining polynomial x^4 - 10*x^2 + 1
        """
        proof = _proof_required(proof)
        if proof and not self._nfdata().get("w_proven"):
            raise NotImplementedError("unit_group with proof=True: the number of roots of unity found is not proven complete")
        if proof:
            self._bnf_checked(proof, "unit_group", unconditional)
        return UnitGroup(self, proof, unconditional)

    def S_unit_group(self, proof=None, S=None):
        """Units with valuations allowed at the specified prime ideals."""
        U = self.unit_group(proof=proof)
        if S is None:
            return U
        if not isinstance(S, (list, tuple)):
            S = [S]
        primes = []
        for P in S:
            if not isinstance(P, (PrimeIdeal, NumberFieldIdeal)):
                P = self.ideal(P)
            if P.number_field() is not self or not P.is_prime():
                raise ValueError("expected prime ideals of this field")
            if isinstance(P, NumberFieldIdeal):
                P = self.prime_above(P._n)
            if P in primes:
                raise NotImplementedError("repeated S-primes are unsupported")
            primes.append(P)
        return _SUnitGroup(U, tuple(primes)) if primes else U

    def S_units(self, S, proof=True):
        """Generators as field elements, with S-prime generators first."""
        U = self.S_unit_group(proof=proof, S=S)
        values = U.gens_values()
        i = 1 + self.unit_rank()
        return values[i:] + values[:i]

    def units(self, proof=None, *, unconditional=False):
        """The tuple of fundamental units, with the unit_group proof policy.

        proof=True relies on ERH, which is a theorem: the proofs and their Lean
        formalization are at https://www.math.uwaterloo.ca/~mrubinst/openai_erh/.

        See lib/_erh.py for the default certificate.
        In rank zero the tuple is empty. In real quadratic fields choose
        the generator greater than one at the positive square root. As in
        Sage, the generator is determined only up to sign and inversion.
        """
        U = self.unit_group(proof=proof, unconditional=unconditional)
        if not U.rank():
            return ()
        if self._n == 4 and U.rank() == 1:
            return (_quartic_cyclotomic_unit(self),)
        if self._n != 2:
            raise NotImplementedError("explicit fundamental units of higher degree are not available yet")
        # log(epsilon) = R. Allow two bits per nat and room for the
        # convergents and temporary integers before expanding the unit.
        import _capacity, _memguard
        from math import isqrt
        D = self.discriminant()
        R = self.regulator(proof=proof, unconditional=unconditional)
        need = 16 * ((2 * int(R) + D.bit_length() + 9) // 8)
        allowance = _capacity.heap_figure() // 4
        if need > allowance:
            raise _memguard.memory_guard("A real quadratic fundamental unit", need, allowance, "one unit")

        # Convergents p/q of omega = (t + sqrt(D))/2, O_K = Z[omega].
        # |Norm(p - q omega)| is the next complete denominator divided
        # by two. The first unit gives the fundamental solution of
        # X^2 - D q^2 = +/-4, X = 2p - tq.
        t, root = D % 2, isqrt(D)
        m, den = t, 2
        p0, p, q0, q = 0, 1, 1, 0
        while True:
            a = (root + m) // den
            p0, p = p, a * p + p0
            q0, q = q, a * q + q0
            m = a * den - m
            den = (D - m * m) // den
            if den == 2:
                break
        # In the integral monic model, sqrt(D) = (2y + f[1]) / index.
        index = self._nfdata()["index"]
        sqrt_D = (2 * self._d * self.gen() + self._f[1]) / index
        return ((2 * p - t * q + q * sqrt_D) / 2,)

    def _bnfdata(self):
        if self._bnf is None:
            self._bnf = None
            if self._n == 2 and abs(self.discriminant()) >= _QUADRATIC_SHORTCUT_DISCRIMINANT:
                # Prefer the faster quadratic algorithms, retaining their
                # certificate status. Fall back to the general algorithm on error.
                try:
                    self._bnf = self._quadratic_bnfdata()
                except (ValueError, RuntimeError):
                    self._bnf = None
            if self._bnf is None:
                self._bnf = _nf().bnf(self._f)
        return self._bnf

    def _quadratic_bnfdata(self, certify=True):
        d = _nf().quadratic_class_group_data(self.discriminant(), certify=certify)
        # Include the maximal order's probable-prime assumptions as well.
        return {"h": d["h"], "cyc": d["cyc"], "regulator": d["regulator"] if d["regulator"] is not None else "1",
                "certified": d.get("certified", False),
                "assumes": list(d.get("assumes", ["GRH"])) + list(self._nfdata().get("assumes", []))}

    def _bnf_conditional(self):
        """The class group data for proof=False, which accepts results
        based on the stopping rule's estimate (like PARI's
        quadclassunit, and Sage with proof=False). The default data if it is
        already there (certified or not, it serves any call). Otherwise, for
        a quadratic field with |d| >= 1000, the quadratic algorithms without
        their analytic certificate (sagebrush.nf.quadratic_class_group_data
        with certify=False, much faster for small |d|), cached apart: that
        result never answers a call without proof=False. It says what it
        is: certified False, the estimate among its assumptions (unless h
        is proven without the certificate)."""
        if self._bnf is not None:
            return self._bnf
        if self._n == 2 and abs(self.discriminant()) >= _QUADRATIC_SHORTCUT_DISCRIMINANT:
            if getattr(self, "_bnf_uncertified", None) is None:
                try:
                    self._bnf_uncertified = self._quadratic_bnfdata(certify=False)
                except (ValueError, RuntimeError):
                    pass
            if getattr(self, "_bnf_uncertified", None) is not None:
                return self._bnf_uncertified
        return self._bnfdata()

    def _bnf_checked(self, proof, what="class_group", unconditional=False):
        """Apply the proof policy once, including on cache hits (see lib/_erh.py)."""
        if not _proof_required(proof):
            return self._bnf_conditional()
        # (a probable prime the maximal order assumes is proven by Miller's test under ERH where it can be: _erh.unproven)
        order = _unproven(self._nfdata().get("assumes", []))
        if order:
            raise NotImplementedError("%s with proof=True needs more than ERH.\nThe maximal order assumes %s" % (what, "; ".join(order)))
        if unconditional:
            return self._proven_bnf(what)
        d = self._bnfdata()
        extra = _unproven(d.get("assumes", []))
        if d.get("certified") is not True or extra:
            reason = "; ".join(extra) or "uncertified stopping estimate"
            raise NotImplementedError("this class group assumes more than ERH: %s (call with proof=False to accept it)" % reason)
        return d

    def _proven_bnf(self, what):
        """The class group and regulator from the engine's independent
        certificate (sagebrush.nf.bnf_certify), cached with its refusal or
        failure: NotImplementedError, saying why, when there is none.

        For quadratic fields it is also checked by algorithms independent
        of the one certified, never against a cached general result:
          * |d| >= 1000: the class number and invariants against the
            quadratic algorithms (sagebrush.nf.quadratic_class_group_data);
          * 0 < d < 1000 (or up to 10^5 when the quadratic algorithms
            fail): the class number against the classes of reduced
            indefinite forms (_count_real_classes);
          * -10^5 <= d < 0: the class number against the number of reduced
            forms.
        A disagreement is a RuntimeError. self._bnf_proof_check records which checks
        ran.  The regulator is not cross-checked.  (Tests of this routing,
        the refusals and the cross-checks: test/sage-proof.test.ts.)
        """
        result = self._unconditional_bnf_data(what)
        self._check_quadratic_bnf(result)
        return result

    def _unconditional_bnf_data(self, what):
        """Cache the unconditional result or its refusal message, not a GRH result."""
        p = getattr(self, "_bnf_proof", None)
        if p is None:
            try:
                p = _nf().bnf_certify(self._f)
            except ValueError as e:
                p = str(e)
            self._bnf_proof = p
        if isinstance(p, str):
            raise NotImplementedError("%s with proof=True: %s" % (what, p))
        return p

    def _check_quadratic_bnf(self, p):
        """Record independent class-number checks once; the regulator is not checked."""
        if getattr(self, "_bnf_proof_check", None) is None:
            done = []
            if self._n == 2:
                D = self.discriminant()
                g = None
                if abs(D) >= _QUADRATIC_SHORTCUT_DISCRIMINANT:
                    try:
                        g = self._quadratic_bnfdata()
                    except (ValueError, RuntimeError):
                        # (the quadratic algorithms failed: the proof stands
                        # on the certificate; forms check it where cheap)
                        g = None
                if g is not None:
                    cyc = [int(c) for c in g["cyc"]]
                    if int(g["h"]) != p["h"] or cyc != p["cyc"]:
                        raise RuntimeError("the proven class group %s disagrees with the quadratic algorithms' %s" % (p["cyc"], cyc))
                    done.append("quadratic")
                elif 0 < D <= _QUADRATIC_FORMS_CHECK_LIMIT:
                    if _count_real_classes(D) != p["h"]:
                        raise RuntimeError("the proven class number %d is not the number of classes of reduced forms" % p["h"])
                    done.append("real forms")
                if D < 0 and -D <= _QUADRATIC_FORMS_CHECK_LIMIT:
                    if _count_reduced_forms(D) != p["h"]:
                        raise RuntimeError("the proven class number %d is not the number of reduced forms" % p["h"])
                    done.append("reduced forms")
            self._bnf_proof_check = tuple(done)

    def narrow_class_group(self):
        """Abstract narrow group where the signatures determine its structure."""
        orders = self.class_group().invariants()
        r = self.signature()[0]
        # With at most one real place, -1 realizes every required sign.
        if r <= 1:
            return _AbelianGroup(orders)
        if r == 2:
            if self.degree() == 2:
                if self.units()[0].norm() == -1:
                    return _AbelianGroup(orders)
                return _AbelianGroup(_narrow_quadratic(self.discriminant(), orders))
            # A negative norm unit together with -1 generates all four
            # signatures. Check simple units without assuming a unit basis.
            a = self.gen()
            for u in (a, a+1, a-1):
                if u.norm() == -1 and u.is_integral():
                    return _AbelianGroup(orders)
        if r == self.degree() and r > 2:
            # If translates by consecutive integers are units and their
            # norms alternate starting at -1, there is a root between
            # each pair and one beyond each end. Their sign vectors
            # together with -1 then span all signatures.
            a = self._d * self.gen()
            if all((a-i).norm() == (-1)**(i+1) for i in range(r-1)):
                return _AbelianGroup(orders)
        raise NotImplementedError("narrow class group needs the unit signatures")

    @property
    def hilbert_class_field(self):
        """Only quadratic fields expose this relative construction."""
        if self.degree() != 2:
            raise AttributeError("hilbert_class_field")
        return self._hilbert_class_field

    def _hilbert_class_field(self, names):
        raise NotImplementedError("Hilbert class fields are unavailable")

    def class_group(self, proof=None, names="c", *, unconditional=False):
        """The class group, proven by default (see lib/_erh.py).

        proof=True relies on ERH, which is a theorem: the proofs and their Lean
        formalization are at https://www.math.uwaterloo.ca/~mrubinst/openai_erh/.

        proof=None follows proof.number_field(). With proof=True, require
        a certified result with no assumptions beyond ERH. Otherwise raise
        NotImplementedError. proof=False also accepts a stopping estimate
        or factors left unproven for lack of work or memory. The order
        computation uses Miller's test under GRH for large primes. By
        default poly.work places no bound on the work for these proofs.

        With proof=True and unconditional=True the independent certificate
        (engine/classgroup/src/nf/proof.rs, sagebrush.nf.bnf_certify) shows
        three things:
          * the prime ideals of norm at most M, the smaller of Minkowski's
            bound and Zimmert's (Invent. Math. 62 (1981), Satz 2), lie in
            the subgroup generated by the factor base;
          * the units found are all of them: Zimmert's lower bound for the
            regulator (Satz 3) bounds their index, and each prime up to that
            bound is excluded by power-residue characters;
          * no relation is missing: the same test at each prime dividing h
            (Elsenhans and Voight, arXiv:2510.05501).
        By default it has no limit on M or that index bound; the opt-in
        session limits nf.certify_norm_max and nf.certify_index_max make it
        refuse beyond them, saying which bound and by how much.  M is about
        0.64 sqrt|d| for imaginary quadratic fields and sqrt|d|/188 for
        totally real sextic ones (for x^2 + 3*10^12 + 1, M = 2205315: about
        14 s in the wasm engine).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 23, 'a').class_group()
            Class group of order 3 with structure C3 of Number Field in a with defining polynomial x^2 + 23
            sage: NumberField(x^3 - 11, 'a').class_group().invariants()
            (2,)
            sage: NumberField(x^2 + 23, 'a').class_group(proof=True)
            Class group of order 3 with structure C3 of Number Field in a with defining polynomial x^2 + 23
            sage: NumberField(x^3 - 11, 'a').class_group(proof=True)
            Class group of order 2 with structure C2 of Number Field in a with defining polynomial x^3 - 11
            sage: NumberField(x^2 + 2184, 'a').class_group(proof=True).invariants()
            (6, 2, 2)
        """
        d = self._bnf_checked(proof, "class_group", unconditional)
        return ClassGroup(self, d["h"], d["cyc"])

    def class_number(self, proof=None, *, unconditional=False):
        """The class number, with the class_group proof options (see lib/_erh.py).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').class_number(), NumberField(x^2 + 163, 'a').class_number()
            (2, 1)
            sage: NumberField(x^2 + 5, 'a').class_number(proof=True)
            2
            sage: NumberField(x^2 - 10, 'a').class_number(proof=True)
            2
            sage: NumberField(x^5 - 11, 'a').class_number(proof=True)
            5
            sage: NumberField(x^4 - 18*x - 1, 'a').class_number(proof=True)
            4
        """
        return self._bnf_checked(proof, "class_number", unconditional)["h"]

    def regulator(self, proof=None, *, unconditional=False):
        """The regulator, with the class_group proof options (see lib/_erh.py).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').regulator()  # abs tol 1e-12
            0.881373587019543
            sage: NumberField(x^3 - 11, 'a').regulator()  # abs tol 1e-10
            5.58720662606091
            sage: NumberField(x^2 + 1, 'a').regulator(proof=True)
            1.00000000000000
            sage: NumberField(x^3 - 11, 'a').regulator(proof=True)  # abs tol 1e-10
            5.58720662606091
            sage: NumberField(x^2 - 1000000007, 'a').regulator(proof=True)  # rel tol 1e-12
            14693.6218553639
        """
        if self.unit_rank() == 0:
            # (no fundamental units: the regulator is 1 exactly, in every
            # proof mode, without the class group, whose relation search a
            # low nf.relation_rounds stops; only the maximal order's own
            # assumptions still apply to a proof)
            order = _unproven(self._nfdata().get("assumes", []))
            if _proof_required(proof) and order:
                raise NotImplementedError("regulator with proof=True needs more than ERH.\nThe maximal order assumes %s" % "; ".join(order))
            return _sa().RR(1)
        return _sa().RR(self._bnf_checked(proof, "regulator", unconditional)["regulator"])

    def unit_rank(self):
        """The rank of the unit group: r1 + r2 - 1.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^4 - 2, 'a').unit_rank()  # sagebrush only
            2
        """
        r1, r2 = self.signature()
        return r1 + r2 - 1

    # ---- ideals
    def ideal(self, *gens):
        """The ideal generated by the given elements.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: I = K.ideal(6); I
            Fractional ideal (6)
            sage: I.norm()
            36
        """
        if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
            gens = tuple(gens[0])
        if len(gens) == 1 and not isinstance(gens[0], NumberFieldElement):
            n = _F(gens[0])
            if n.denominator == 1:
                return NumberFieldIdeal(self, int(n))
        raise NotImplementedError("only ideals generated by an integer are supported so far (and the prime ideals from primes_above)")

    fractional_ideal = ideal

    def primes_above(self, p, degree=None):
        """The prime ideals above p.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.primes_above(2), K.primes_above(3)
            ([Fractional ideal (2, a + 1)], [Fractional ideal (3, a + 1), Fractional ideal (3, a + 2)])
        """
        p = _exact_int(p, "p")
        def pi(q):
            # in quadratic fields Sage reduces the second generator into
            # [0, p): (3, a + 2); in higher degree it keeps PARI's (5, a - 1)
            cs = [_F(c, q["pi_den"]) for c in q["pi"]]
            # (the reduction is in the model's coordinates, which are the user's when d is 1; with d > 1 the
            # generator may not be integral, and multiples of p times its powers aren't in the ideal)
            if self.degree() == 2 and self._d == 1 and all(c.denominator == 1 for c in cs):
                cs = [c % q["p"] for c in cs]
            return self._from_model(cs)
        out = [PrimeIdeal(self, q["p"], q["e"], q["f"], pi(q)) for q in _primes_above(tuple(self._f), p)]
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

    def prime_above(self, p, degree=None):
        """A prime ideal above p.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(7)
            Fractional ideal (7, a + 3)
        """
        return self.primes_above(p, degree)[0]

    def factor(self, n):
        """The factorization of the ideal (n).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').factor(6)
            (Fractional ideal (2, a + 1))^2 * (Fractional ideal (3, a + 1)) * (Fractional ideal (3, a + 2))
        """
        return self.ideal(n).factor()

    def prime_factors(self, n):
        """The prime ideals dividing (n).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_factors(6)
            [Fractional ideal (2, a + 1), Fractional ideal (3, a + 1), Fractional ideal (3, a + 2)]
        """
        return [P for P, _ in self.factor(n)]


@_ft.lru_cache(maxsize=256)
def _primes_above(f, p):
    return _nf().primes_above(list(f), p)


@_ft.lru_cache(maxsize=256)
def _nf_irreducible(f):
    from _sagebrush_lib import poly
    _, fs = poly.factor(list(f))
    return len(fs) == 1 and fs[0][1] == 1


def _sort_primes(ps):
    # Sage (PARI's idealprimedec) lists the primes above p by residue degree
    return sorted(ps, key=lambda P: (P._f, P._e))


def _reduce(c, f):
    """c (Fractions, constant first) modulo the monic f."""
    c = list(c)
    n = len(f) - 1
    for k in range(len(c) - 1, n - 1, -1):
        t = c[k]
        if t:
            for i in range(n):
                c[k - n + i] -= t * f[i]
        c[k] = _F(0)
    c = c[:n] + [_F(0)] * (n - len(c))
    return c


def _polmul(a, b):
    out = [_F(0)] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                if y:
                    out[i + j] += x * y
    return out


def _poly_divmod(a, b):
    a = list(a)
    while a and a[-1] == 0:
        a.pop()
    b = list(b)
    while b and b[-1] == 0:
        b.pop()
    q = [_F(0)] * max(len(a) - len(b) + 1, 1)
    while len(a) >= len(b) and a:
        t = a[-1] / b[-1]
        k = len(a) - len(b)
        q[k] = t
        for i, y in enumerate(b):
            a[k + i] -= t * y
        while a and a[-1] == 0:
            a.pop()
    return q, a


def _latex_name(K):
    """The generator's name in LaTeX, as Sage writes it."""
    f = K._f
    emb = getattr(K, "_emb", None)
    if emb and len(f) == 3 and f[1] == 0 and f[2] == 1 and not str(emb).lstrip().startswith("-"):
        # QuadraticField(D), embedded at the positive (or upper) root; a
        # field embedded at -sqrt(D) (QQ[-sqrt(2)], QQ[-I]) keeps its name
        return "\\sqrt{%d}" % (-f[0])
    from _sage_poly import _latex_variable_name
    return _latex_variable_name(K._name)


def _real_to_q(a):
    """a as a Fraction; a real number (a Python float, or an element of RR, RDF or a RealField)
    through QQ, as Sage converts it: the simplest rational at its precision (QQ(0.1) is 1/10),
    not its binary value.  QQ's refusals stand (a precision past its bound), except for a decimal
    literal after x + 0 or x * 1, which Sage may read as the literal or as RR: when the two readings
    agree (0.5 * 1 is 1/2 either way) that is the value, and otherwise QQ's refusal stands.

    (Examples: NumberField_absolute.__call__.)
    """
    if isinstance(a, float) or (not isinstance(a, (int, _F)) and _inexact_number(a)):
        sa = _sa()
        try:
            return _F(sa.QQ(a))
        except (TypeError, ValueError):
            pass
        except NotImplementedError:
            lit = getattr(a, "_lit_ambiguous", None)
            if lit is None:
                raise
            # (QQ's two readings, each as QQ gives it: of the literal itself, a fresh one from its
            # digits, and of the plain RR number; QQ of a literal is not its exact decimal value,
            # QQ(1.23456789) is 111246778/90109891)
            from _sage_lang import RealNumber
            try:
                q = _F(sa.QQ(RealNumber(str(lit).lstrip("+"))))
                r = _F(sa.QQ(sa.RR(float(a))))
            except (TypeError, ValueError, NotImplementedError):
                q = r = None
            if q is None or q != r:
                raise
            return q
    return _F(a)


def _refuse_inexact(a, b, op, rev=False):
    """_sage_ff.refuse_inexact: an RR, CC, ... number or a Python float with this
    number field (its element or polynomial) is refused as Sage refuses it."""
    import _sage_ff
    return _sage_ff.refuse_inexact(a, b, op, rev)


def _inexact_number(b):
    import _sage_ff
    return _sage_ff._inexact(b) is not None


class NumberFieldElement:
    """An element of a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^3 - 2)
        sage: b = 1 + a + a^2/2; b
        1/2*a^2 + a + 1
        sage: b.norm(), b.trace(), b.minpoly()
        (1/2, 3, x^3 - 3*x^2 - 1/2)
    """
    __slots__ = ("_K", "_c")

    def __init__(self, K, c):
        self._K = K
        self._c = [_F(x) for x in c]

    def parent(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^3 - 2)
            sage: (a + 1).parent()
            Number Field in a with defining polynomial x^3 - 2
        """
        return self._K

    def _rational_(self):
        """The element as a rational, for QQ(self) (refused unless it is one)."""
        if any(c != 0 for c in self._c[1:]):
            raise TypeError("Unable to coerce %s to a rational" % (self,))
        return self._c[0]

    def _integer_(self):
        """The element as an integer, for ZZ(self) (refused unless it is one).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: ZZ(K(3)), ZZ(K['y'](-2))
            (3, -2)
        """
        if any(c != 0 for c in self._c[1:]) or _F(self._c[0]).denominator != 1:
            raise TypeError("Unable to coerce %s to an integer" % (self,))
        return _sa().Integer(int(self._c[0]))

    def list(self):
        """The coordinates on the power basis 1, a, a^2, ...

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^3 - 2)
            sage: (1 + 3*a^2).list()
            [1, 0, 3]
        """
        return [_q(x) for x in self._K._to_user(self._c)]

    def __repr__(self):
        return _repr_poly(self._K._to_user(self._c), self._K._name)

    def _latex_(self):
        """LaTeX, as Sage writes it: the generator as Sage names it
        (QuadraticField's sqrt, zeta_n, a subscript for trailing digits).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = QuadraticField(2); L.<b> = NumberField(x^3 - 2)
            sage: latex(2*a + 1), latex(b^2/2 - 3*b)
            (2 \\sqrt{2} + 1, \\frac{1}{2} b^{2} - 3 b)
            sage: latex(CyclotomicField(5).gen()^2 + 1)
            \\zeta_{5}^{2} + 1
        """
        v = _latex_name(self._K)
        out = []
        c = self._K._to_user(self._c)
        for i in range(len(c) - 1, -1, -1):
            q = _F(c[i])
            if q == 0:
                continue
            neg = q < 0
            q = -q if neg else q
            num = str(q.numerator) if q.denominator == 1 else "\\frac{%d}{%d}" % (q.numerator, q.denominator)
            mono = "" if i == 0 else v if i == 1 else "%s^{%d}" % (v, i)
            t = num if not mono else (mono if q == 1 else num + " " + mono)
            out.append(("-" if neg else "+", t))
        if not out:
            return "0"
        s = ("-" if out[0][0] == "-" else "") + out[0][1]
        for sign, t in out[1:]:
            s += " %s %s" % (sign, t)
        return s

    def __hash__(self):
        if all(x == 0 for x in self._c[1:]):
            return hash(self._c[0])
        return hash(tuple(self._c))

    def __eq__(self, other):
        if getattr(other, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: a == A as A == a)
        # elements of equal fields compare by coordinates; a nonconstant
        # polynomial is not implicitly a field element. Explicit K(x^2)
        # conversion is allowed, but equality must preserve matching hashes.
        if isinstance(other, NumberFieldElement):
            if other._K is self._K or other._K == self._K:
                return other._c == self._c
            # in different fields only rational numbers compare, as the
            # rationals they are (K(1) == 1 == L(1); hashes agree)
            if all(c == 0 for c in self._c[1:]) and all(c == 0 for c in other._c[1:]):
                return self._c[0] == other._c[0]
            return False
        from _sage_poly import Polynomial
        if isinstance(other, Polynomial):
            if other.degree() > 0:
                return False
            other = other[0]
        if _inexact_number(other):
            return _refuse_inexact(self, other, "==")
        try:
            o = self._coerce(other)
        except TypeError:
            return False
        return o._c == self._c

    def __ne__(self, other):
        return not self == other

    def _coerce(self, other):
        if isinstance(other, NumberFieldElement):
            if other._K is not self._K:
                raise TypeError("no coercion between different number fields")
            return other
        if _is_nf_polynomial(other):
            # (K(f) converts a constant f, but arithmetic with f is in f's ring)
            raise TypeError("cannot coerce %r into %r" % (other, self._K))
        try:
            return self._K(other)
        except Exception:
            raise TypeError("cannot coerce %r into %r" % (other, self._K))

    def __add__(self, other):
        _refuse_inexact(self, other, "+")
        try:
            o = self._coerce(other)
        except TypeError:
            return NotImplemented
        return type(self)(self._K, [a + b for a, b in zip(self._c, o._c)])

    def __radd__(self, other):
        _refuse_inexact(self, other, "+", True)
        return self.__add__(other)

    def __neg__(self):
        return type(self)(self._K, [-a for a in self._c])

    def __sub__(self, other):
        _refuse_inexact(self, other, "-")
        try:
            o = self._coerce(other)
        except TypeError:
            return NotImplemented
        return type(self)(self._K, [a - b for a, b in zip(self._c, o._c)])

    def __rsub__(self, other):
        _refuse_inexact(self, other, "-", True)
        return (-self) + other

    def __mul__(self, other):
        _refuse_inexact(self, other, "*")
        try:
            o = self._coerce(other)
        except TypeError:
            return NotImplemented
        return type(self)(self._K, _reduce(_polmul(self._c, o._c), self._K._f))

    def __rmul__(self, other):
        _refuse_inexact(self, other, "*", True)
        return self.__mul__(other)

    def __invert__(self):
        # extended Euclid in Q[x]: s self + t f = 1
        """The inverse (also inverse()).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^3 - 2)
            sage: (1 + a).inverse(), ~(1 + a) * (1 + a)
            (1/3*a^2 - 1/3*a + 1/3, 1)
        """
        f = [_F(a) for a in self._K._f]
        r0, r1 = f, list(self._c)
        s0, s1 = [_F(0)], [_F(1)]
        while any(r1):
            q, r = _poly_divmod(r0, r1)
            r0, r1 = r1, r
            s0, s1 = s1, [a - b for a, b in _zip_pad(s0, _polmul(q, s1))]
        while r0 and r0[-1] == 0:
            r0.pop()
        if len(r0) != 1:
            raise ZeroDivisionError("division by zero in %r" % self._K)
        return type(self)(self._K, _reduce([c / r0[0] for c in s0], self._K._f))

    inverse = __invert__

    def __truediv__(self, other):
        _refuse_inexact(self, other, "/")
        try:
            o = self._coerce(other)
        except TypeError:
            return NotImplemented
        return self * ~o

    def __rtruediv__(self, other):
        _refuse_inexact(self, other, "/", True)
        # (by coercion, as the other operations: another field's element is
        # refused, though K(x) converts a rational one)
        try:
            o = self._coerce(other)
        except TypeError:
            return NotImplemented
        return o * ~self

    def __xor__(self, other):
        # plain Python (sagebrush.sage under CPython): ^ is xor, with the
        # wrong precedence; the Sage preparser (and pyjs) make it a power
        raise RuntimeError("Use ** for exponentiation, not '^', which means xor\nin Python, and has the wrong precedence.")

    def __pow__(self, e):
        e = _exact_int(e, "an exponent")
        if e < 0:
            return (~self) ** (-e)
        r = self._K(1)
        b = self
        while e:
            if e & 1:
                r = r * b
            b = b * b
            e >>= 1
        return r

    def __bool__(self):
        return any(self._c)

    def is_zero(self):
        """Whether the element is 0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^3 - 2)
            sage: (a - a).is_zero(), a.is_zero()
            (True, False)
        """
        return not any(self._c)

    def matrix(self, public=True):
        """The matrix of multiplication by self on the power basis (rows: self*a^i).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: (1 + a).matrix()
            [1 1]
            [2 1]
        """
        K = self._K
        rows = []
        x = self
        g = K.gen()
        for _ in range(K._n):
            # (on the user's basis, as the rows are self * a^i)
            rows.append(K._to_user(x._c))
            x = x * g
        from _sage_matrix import matrix as _matrix
        from sage_all import QQ
        return _matrix(QQ, rows) if public else rows

    def _matrix_rows(self):
        return self.matrix(public=False)

    def charpoly(self, var="x"):
        """The characteristic polynomial.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: (1 + a).charpoly()
            x^2 - 2*x - 1
        """
        m = self._matrix_rows()
        n = len(m)
        # Faddeev-LeVerrier over Q
        import itertools
        c = [_F(0)] * (n + 1)
        c[n] = _F(1)
        M = [[_F(0)] * n for _ in range(n)]
        for k in range(1, n + 1):
            # M = A (M + c_{n-k+1} I)
            Mi = [[M[i][j] + (c[n - k + 1] if i == j else 0) for j in range(n)] for i in range(n)]
            M = [[sum(m[j][i] * Mi[j][l] for j in range(n)) for l in range(n)] for i in range(n)]
            c[n - k] = -sum(M[i][i] for i in range(n)) / k
        return _sa().QQ[var](c)

    def minpoly(self, var="x"):
        """The minimal polynomial.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^4 - 2)
            sage: (a^2).minpoly(), K(3).minpoly()
            (x^2 - 2, x - 3)
        """
        # the first linear dependence among 1, self, self^2, ... over QQ (Krylov): the powers'
        # coordinates are reduced against the earlier ones, and the combination that reaches
        # zero is the monic minimal polynomial (no characteristic polynomial, no factoring)
        n = self._K._n
        rows = []       # (pivot, reduced coordinates, the combination of powers giving them)
        x = NumberFieldElement(self._K, [1] + [0] * (n - 1))
        for k in range(n + 1):
            v = list(x._c) + [_F(0)] * (n - len(x._c))
            comb = [_F(0)] * k + [_F(1)]
            for piv, r, rc in rows:
                f = v[piv]
                if f:
                    v = [vi - f * ri for vi, ri in zip(v, r)]
                    for i, ci in enumerate(rc):
                        comb[i] -= f * ci
            piv = next((i for i, vi in enumerate(v) if vi), None)
            if piv is None:
                return _sa().QQ[var](comb)
            f = v[piv]
            rows.append((piv, [vi / f for vi in v], [ci / f for ci in comb]))
            x = x * self
        return self.charpoly(var)   # (unreachable: n + 1 vectors in dimension n are dependent)

    def norm(self):
        """The norm to QQ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: (1 + a).norm()
            6
        """
        m = self._matrix_rows()
        return _q(_det(m))

    def trace(self):
        """The trace to QQ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: (1 + a).trace()
            2
        """
        m = self._matrix_rows()
        return _q(sum(m[i][i] for i in range(len(m))))

    def is_integral(self):
        """Whether the element is an algebraic integer.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: ((1 + a)/2).is_integral(), (a/2).is_integral()
            (True, False)
        """
        return all(_F(a).denominator == 1 for a in self.charpoly().list())


NumberField_absolute._element_class = NumberFieldElement


def _zip_pad(a, b):
    n = max(len(a), len(b))
    return zip(list(a) + [_F(0)] * (n - len(a)), list(b) + [_F(0)] * (n - len(b)))


def _det(m):
    m = [[_F(x) for x in row] for row in m]
    n = len(m)
    d = _F(1)
    for c in range(n):
        p = next((i for i in range(c, n) if m[i][c] != 0), None)
        if p is None:
            return _F(0)
        if p != c:
            m[c], m[p] = m[p], m[c]
            d = -d
        d *= m[c][c]
        for i in range(c + 1, n):
            f = m[i][c] / m[c][c]
            if f:
                for j in range(c, n):
                    m[i][j] -= f * m[c][j]
    return d


class Order:
    """An order of a number field (Sagebrush: the maximal order).

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: NumberField(x^2 - 5, 'a').ring_of_integers()
        Maximal Order generated by 1/2*a + 1/2 in Number Field in a with defining polynomial x^2 - 5
    """
    def __init__(self, K):
        self._K = K

    def __repr__(self):
        # (named by the field, as Sage names it: Gaussian Integers for the field of discriminant -4, Eisenstein
        # Integers for -3, whatever the polynomial; generated by the model's root y when it generates the order,
        # 2*a for x^2 - 1/2, else by the order's ring generators)
        K = self._K
        name = "Maximal Order"
        if K.degree() == 2:
            name = {-4: "Gaussian Integers", -3: "Eisenstein Integers"}.get(int(K.discriminant()), name)
        if K._nfdata()["index"] == 1:
            gens = [K._from_model([0, 1])]
        else:
            gens = _ring_generators(K, K.integral_basis())
        return "%s generated by %s in %r" % (name, repr(gens[0]) if len(gens) == 1 else "[%s]" % ", ".join(repr(x) for x in gens), K)

    def basis(self):
        """A Z-basis.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').maximal_order().basis()
            [1/2*a + 1/2, a]
        """
        return self._K.integral_basis()

    def discriminant(self):
        """The discriminant.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').maximal_order().discriminant()
            5
        """
        return self._K.discriminant()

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
        return self._K.class_number(proof=proof, unconditional=unconditional)


class NumberFieldIdeal:
    """The ideal generated by an integer.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 + 5)
        sage: K.ideal(6)
        Fractional ideal (6)
    """

    def __init__(self, K, n):
        self._K = K
        self._n = abs(int(n))

    def __repr__(self):
        return "Fractional ideal (%d)" % self._n

    def number_field(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).number_field()
            Number Field in a with defining polynomial x^2 + 5
        """
        return self._K

    def norm(self):
        """The absolute norm.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).norm(), K.ideal(7).norm()
            (9, 49)
        """
        return self._n ** self._K.degree()

    def gens(self):
        """Generators of the ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(3).gens()
            (3,)
        """
        return (self._K(self._n),)

    def is_prime(self):
        """Whether the ideal is prime.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(2).is_prime(), K.ideal(3).is_prime(), K.ideal(7).is_prime()
            (False, False, False)
        """
        ps = self._K.primes_above(self._n) if self._n > 1 and _sa().is_prime(self._n) else []
        return len(ps) == 1 and ps[0]._e == 1

    def factor(self):
        """The factorization into prime ideals.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.ideal(6).factor()
            (Fractional ideal (2, a + 1))^2 * (Fractional ideal (3, a + 1)) * (Fractional ideal (3, a + 2))
        """
        K = self._K
        if self._n == 0:
            raise ArithmeticError("factorization of 0 is not defined")
        out = []
        for p, e in _sa().factor(self._n):
            # Sage's factorizations list the primes above p by residue
            # degree, the larger first
            for P in sorted(K.primes_above(p), key=lambda P: (-P._f, -P._e)):
                out.append((P, P._e * e))
        return IdealFactorization(out)

    def __eq__(self, other):
        if isinstance(other, PrimeIdeal):
            return other == self
        if not isinstance(other, NumberFieldIdeal):
            return NotImplemented
        return other._K is self._K and other._n == self._n

    def __hash__(self):
        return hash(("ideal", self.norm()))


class PrimeIdeal:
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

    def __repr__(self):
        if self._f == self._K.degree():
            return "Fractional ideal (%d)" % self._p
        return "Fractional ideal (%d, %r)" % (self._p, self._pi)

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

    absolute_norm = norm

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

    def is_principal(self, proof=None, *, unconditional=False):
        """Whether the prime ideal is principal.

        The class number test uses the field's proof options (see lib/_erh.py).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K = NumberField(x^2 + 1, 'a')
            sage: K.prime_above(5).is_principal()
            True
        """
        if self._K.class_number(proof=proof, unconditional=unconditional) == 1:
            return True
        raise NotImplementedError("principal ideal testing is not implemented yet")

    def gens_two(self):
        """Two generators (p, pi).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(3).gens_two()
            (3, a + 1)
        """
        if self._f == self._K.degree():
            return (self._K(self._p), self._K(0))
        return (self._K(self._p), self._pi)

    def gens(self):
        """Generators of the ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(3).gens()
            (3, a + 1)
        """
        return self.gens_two() if self._f != self._K.degree() else (self._K(self._p),)

    def __eq__(self, other):
        # Ideals compare only in the same field.
        if isinstance(other, NumberFieldIdeal):
            return other._K is self._K and self._f == self._K.degree() and self._e == 1 and other._n == self._p
        if not isinstance(other, PrimeIdeal):
            return NotImplemented
        return other._K is self._K and (other._p, other._e, other._f, other._pi) == (self._p, self._e, self._f, self._pi)

    def __hash__(self):
        return hash(("ideal", self.norm()))

    def __pow__(self, e):
        return IdealFactorization([(self, _exact_int(e, "an exponent"))])


class IdealFactorization(list):
    """A factorization of an ideal into prime ideals.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: F = NumberField(x^2 + 5, 'a').ideal(6).factor(); F
        (Fractional ideal (2, a + 1))^2 * (Fractional ideal (3, a + 1)) * (Fractional ideal (3, a + 2))
        sage: len(F)
        3
    """
    _latex_container = True  # (latex() writes it as a list, as before; not yet as Sage writes it)
    def __repr__(self):
        if not self:
            return "1"
        if len(self) == 1 and self[0][1] == 1:
            return repr(self[0][0])
        return " * ".join("(%r)" % P + ("^%d" % e if e != 1 else "") for P, e in self)


def _cyc_repr(cyc):
    return " x ".join("C%d" % c for c in cyc)


class _AbelianElement:
    """Coordinates in a product of cyclic groups, with 0 denoting Z."""

    def __init__(self, group, exps):
        self._group = group
        self._e = tuple(e % n if n else e for e, n in zip(exps, group.gens_orders()))

    def parent(self):
        return self._group

    def exponents(self):
        return self._e

    def list(self):
        return list(self._e)

    def is_one(self):
        return not any(self._e)

    def order(self):
        from math import gcd, lcm
        order = 1
        for e, n in zip(self._e, self._group.gens_orders()):
            if e:
                if not n:
                    return _sa().Infinity
                order = lcm(order, n // gcd(e, n))
        return order

    multiplicative_order = order

    def __repr__(self):
        name = self._group._prefix
        parts = []
        for i, e in enumerate(self._e):
            if e:
                g = name if len(self._e) == 1 else name + str(i)
                parts.append(g if e == 1 else "%s^%d" % (g, e))
        return "*".join(parts) or "1"

    def __eq__(self, other):
        if isinstance(other, _AbelianElement):
            return self._group == other._group and self._e == other._e
        return NotImplemented

    def __mul__(self, other):
        if not isinstance(other, _AbelianElement) or self._group != other._group:
            return NotImplemented
        return type(self)(self._group, [a+b for a, b in zip(self._e, other._e)])

    def __pow__(self, e):
        e = _exact_int(e, "an exponent")
        return type(self)(self._group, [a*e for a in self._e])

    def __invert__(self):
        return self ** -1

    def __truediv__(self, other):
        if not isinstance(other, _AbelianElement):
            return NotImplemented
        return self * ~other


def _narrow_quadratic(D, orders):
    """Real quadratic, no unit of norm -1. The kernel has order two."""
    # Genus theory gives the narrow 2-rank: one less than the number
    # of distinct ramified primes. In passing to the ordinary group one
    # cyclic 2-factor was halved. Undo that only when unambiguous.
    rank = len(list(_sa().factor(D, proof=True))) - 1
    even = [n for n in orders if n % 2 == 0]
    if rank == len(even) + 1:
        if len(even) < len(orders):
            i = len(even)
            return orders[:i] + (2 * orders[i],) + orders[i+1:]
        return orders + (2,)
    if rank == len(even) and even and len({n & -n for n in even}) == 1:
        return (2 * orders[0],) + orders[1:]
    raise NotImplementedError("the genus rank does not determine the narrow invariants")


class _AbelianGroup:
    """Abstract group, also used for the narrow class group."""
    _prefix = "f"
    _element = _AbelianElement

    def __init__(self, orders):
        self._orders = tuple(orders)

    def __repr__(self):
        if not self._orders:
            return "Trivial Abelian group"
        return "Multiplicative Abelian group isomorphic to " + _cyc_repr(self._orders)

    def __eq__(self, other):
        return type(self) is type(other) and self._orders == other._orders

    def gens_orders(self):
        return self._orders

    invariants = gens_orders

    def elementary_divisors(self):
        return self.gens_orders()[::-1]

    def ngens(self):
        return len(self.gens_orders())

    def order(self):
        from math import prod
        n = prod(self.gens_orders())
        return n or _sa().Infinity

    cardinality = order

    def one(self):
        return self._element(self, [0] * self.ngens())

    def gen(self, i=0):
        i = _exact_int(i, "generator index")
        if not 0 <= i < self.ngens():
            raise IndexError("generator index out of range")
        return self._element(self, [int(j == i) for j in range(self.ngens())])

    def gens(self):
        return tuple(self.gen(i) for i in range(self.ngens()))


def _prime_form_middle(P):
    """Middle coefficient of the norm form for a quadratic degree-one prime."""
    K, a = P._K, P._p
    D = K.discriminant()
    # Write pi = c + r omega, omega = (D mod 2 + sqrt(D))/2.
    # Since (p, pi) has norm p, r is invertible modulo p. Replace
    # pi modulo p by omega + c/r to get the primitive norm form.
    r = _exact_int(P._pi._c[1] * K._nfdata()["index"], "integral coordinate")
    c = _exact_int(_F(P._pi.trace() - r * (D % 2), 2), "integral coordinate")
    return (D % 2) + 2 * (c * pow(r, -1, a) % a)


def _imaginary_key(P):
    """Reduced positive form of a degree-one prime in an imaginary quadratic field."""
    D, a = P._K.discriminant(), P._p
    b = _prime_form_middle(P)
    while True:
        b = a - (a - b) % (2 * a)
        c = (b*b - D) // (4*a)
        if a <= c:
            return (a, abs(b) if a == c else b)
        a, b = c, -b


def _nonprincipal_norm(p, ramified):
    # At each odd ramified q the norm of an integer is a square mod q.
    # Both possible signs of a generator's norm must be excluded.
    return all(any(pow(n, (q-1)//2, q) == q-1 for q in ramified) for n in (p, -p))


def _class_representatives(C):
    """Certified prime representatives for small quadratic groups."""
    from math import isqrt
    K = C.number_field()
    orders = C.invariants()
    if K.degree() != 2 or orders not in ((2,), (3,), (2, 2)):
        raise NotImplementedError("ideal representatives for these class invariants are unavailable")
    D = K.discriminant()
    if D > 0:
        if orders != (2,):
            raise NotImplementedError("real quadratic representatives need class relations")
        ramified = [int(q) for q, _ in _sa().factor(D, proof=True) if q != 2]
        if not any(q % 4 == 1 for q in ramified) and len(ramified) < 2:
            raise NotImplementedError("no separating odd norm characters")
    # Look among primes up to the quadratic Minkowski bound, rounded
    # outwards using 2/pi < 2/3. Inert primes are principal. Prefer split
    # representatives, then the ramified ones in increasing norm.
    bound = isqrt(D) // 2 if D > 0 else isqrt(-4*D) // 3
    split, ram = {}, {}
    p = 2
    while p <= bound:
        primes = K.primes_above(p, degree=1)
        if primes:
            P = primes[-1] if D > 0 else primes[0]
            if D > 0:
                if _nonprincipal_norm(p, ramified):
                    if len(primes) == 2:
                        return {(1,): P}
                    ram.setdefault(1, P)
            else:
                key = _imaginary_key(P)
                if key[0] != 1:
                    if orders == (3,):
                        # A nonidentity element generates a group of
                        # prime order, and its conjugate is the inverse.
                        if len(primes) != 2:
                            raise ArithmeticError("inconsistent ramified class of odd order")
                        return {(1,): P, (2,): primes[1]}
                    (split if len(primes) == 2 else ram).setdefault(key, P)
        p = int(_sa().next_prime(p))
    reps = list(split.values()) + [P for key, P in ram.items() if key not in split]
    if orders == (2,) and reps:
        return {(1,): reps[0]}
    if orders == (2, 2) and len(reps) >= 2:
        # Distinct nonzero elements in C2 x C2 form a basis.
        return dict(zip([(1, 0), (0, 1), (1, 1)], reps))
    raise NotImplementedError("no certified prime basis found for this class group")


class _IdealClass(_AbelianElement):
    def __init__(self, group, exps, ideal=None):
        super().__init__(group, exps)
        self._ideal = ideal

    def ideal(self):
        """An ideal representing the class, retaining an input ideal."""
        if self._ideal is not None:
            return self._ideal
        if self.is_one():
            return self._group.number_field().ideal(1)
        P = self._group._representatives().get(self._e)
        if P is None:
            raise NotImplementedError("no prime representative for this product")
        return P

    def __repr__(self):
        if self.is_one():
            return "Trivial principal fractional ideal class"
        return "Fractional ideal class (%s)" % ", ".join(repr(g) for g in self.ideal().gens())


class ClassGroup(_AbelianGroup):
    """The class group of a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: C = NumberField(x^2 + 23, 'a').class_group(); C
        Class group of order 3 with structure C3 of Number Field in a with defining polynomial x^2 + 23
        sage: C.order(), C.is_cyclic()
        (3, True)
    """
    def __init__(self, K, h=None, cyc=None):
        # Use the exact data chosen by class_group.
        self._K = K
        if cyc is None:
            d = K._bnfdata()
            h, cyc = d["h"], d["cyc"]
        self._h = int(h)
        self._cyc = tuple(int(c) for c in cyc)

    _element = _IdealClass

    def __eq__(self, other):
        return isinstance(other, ClassGroup) and self._K is other._K and self._cyc == other._cyc

    def _representatives(self):
        if not hasattr(self, "_reps"):
            self._reps = _class_representatives(self)
        return self._reps

    def gen(self, i=0):
        """A generator with a verified ideal representative."""
        g = super().gen(i)
        g.ideal()
        return g

    def __call__(self, ideal):
        if isinstance(ideal, _IdealClass) and ideal.parent() == self:
            return ideal
        if not isinstance(ideal, (NumberFieldIdeal, PrimeIdeal)):
            ideal = self._K.ideal(ideal)
        if ideal.number_field() is not self._K or not ideal.norm():
            raise TypeError("expected a nonzero ideal of this field")
        zero = [0] * self.ngens()
        if self.is_trivial() or isinstance(ideal, NumberFieldIdeal) or ideal._f == self._K.degree():
            return _IdealClass(self, zero, ideal)
        if self._K.degree() == 2:
            D = self._K.discriminant()
            if D < 0:
                key = _imaginary_key(ideal)
                if key[0] == 1:
                    return _IdealClass(self, zero, ideal)
                for e, P in self._representatives().items():
                    if key == _imaginary_key(P):
                        return _IdealClass(self, e, ideal)
                if self._cyc == (2, 2):
                    return _IdealClass(self, (1, 1), ideal)
            elif self._cyc == (2,):
                qs = [int(q) for q, _ in _sa().factor(D, proof=True) if q != 2]
                if _nonprincipal_norm(ideal._p, qs):
                    return _IdealClass(self, (1,), ideal)
        raise NotImplementedError("the ideal class of this prime is undetermined")

    def __repr__(self):
        h = self.order()
        if h == 1:
            return "Class group of order 1 of %r" % self._K
        return "Class group of order %d with structure %s of %r" % (h, _cyc_repr(self._cyc), self._K)

    def order(self):
        """The class number.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 23, 'a').class_group().order()
            3
        """
        return self._h

    cardinality = order

    def invariants(self):
        """The orders of the cyclic factors.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 84, 'a').class_group().invariants()
            (2, 2)
        """
        return self._cyc

    gens_orders = invariants

    def elementary_divisors(self):
        """Cyclic factors in divisibility order."""
        return self._cyc[::-1]

    def exponent(self):
        """Least positive integer killing every class."""
        return self._cyc[0] if self._cyc else 1

    def ngens(self):
        """The number of cyclic factors.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 84, 'a').class_group().ngens()
            2
        """
        return len(self._cyc)

    def is_trivial(self):
        """Whether the class number is 1.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 163, 'a').class_group().is_trivial()
            True
        """
        return self.order() == 1

    def is_cyclic(self):
        """Whether the class group is cyclic.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 84, 'a').class_group().is_cyclic()
            False
        """
        return len(self._cyc) <= 1

    def number_field(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 23, 'a').class_group().number_field()
            Number Field in a with defining polynomial x^2 + 23
        """
        return self._K

    def __len__(self):
        return self.order()


class _UnitElement(_AbelianElement):
    def value(self):
        return self._group.exp(self._e)


def _quartic_cyclotomic_unit(K):
    """A fundamental unit in each degree-four cyclotomic presentation."""
    # The relative norm to the real quadratic subfield has kernel the
    # roots of unity (Kronecker) and image in the totally positive units.
    # For Phi_5 and Phi_10 the norms below are (3 +/- sqrt(5))/2,
    # for Phi_8 they are 3 +/- 2 sqrt(2), and for Phi_12, 2 +/- sqrt(3).
    # Each generates the totally positive units: it or its inverse is
    # the least such unit above 1, by the quadratic norm equation.
    z = K._d * K.gen()
    if K._f == _cyclotomic(5):
        return z + 1
    if K._f == _cyclotomic(10):
        return 1 - z
    if K._f == _cyclotomic(8):
        return z*z + z + 1
    if K._f == _cyclotomic(12):
        return z - 1
    raise NotImplementedError("a fundamental unit in this quartic field is unavailable")


def _cyclotomic_real_norm(u):
    """u times its conjugate for a cyclotomic integral model."""
    K = u.parent()
    zbar = ~(K._d * K.gen())
    v = K(0)
    for c in reversed(u._c):
        v = v*zbar + K(c)
    return u*v


def _quadratic_log(u, v):
    """Write the real quadratic unit u as (-1)^s v^k, v fundamental."""
    # For n >= 1, |Tr(v^n)| is strictly increasing. With r the larger
    # absolute embedding of v, the traces have magnitudes r^n +/- r^-n.
    # Even for norm -1 and r as small as the golden ratio they increase.
    # Ignore n=0 (the caller handles +/-1). Check both signs and both
    # directions exactly, including for a very small real embedding.
    target = abs(u.trace())
    powers = [v]
    while abs(powers[-1].trace()) < target:
        powers.append(powers[-1] ** 2)
    k, value = 0, u.parent()(1)
    for p in reversed(powers):
        k *= 2
        trial = value * p
        if abs(trial.trace()) <= target:
            value = trial
            k += 1
    for e, x in ((k, value), (-k, ~value)):
        if u == x or u == -x:
            return (int(u != x), e)
    raise ValueError("not a unit of this group")


def _unit_power(v, e):
    """Account for the size of a free generator raised to an integer power."""
    import _capacity, _memguard
    if e < 0:
        v, e = ~v, -e
    # Bound the growth per multiplication by the bit size of the
    # multiplication matrix after clearing its common denominator.
    from math import lcm
    entries = [c for row in v._matrix_rows() for c in row]
    den = lcm(*[int(c.denominator) for c in entries])
    n = v.parent().degree()
    bits = max([den.bit_length()] + [int(c * den).bit_length() for c in entries])
    need = 16 * n * ((e * (bits + n.bit_length()) + 7) // 8)
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        raise _memguard.memory_guard("A power of a unit", need, allowance, "one power")
    return v ** e


class UnitGroup(_AbelianGroup):
    """The unit group of a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: NumberField(x^2 - 2, 'a').unit_group()
        Unit group with structure C2 x Z of Number Field in a with defining polynomial x^2 - 2
    """
    _prefix = "u"
    _element = _UnitElement

    def __init__(self, K, proof=None, unconditional=False):
        self._K = K
        self._proof = proof
        self._unconditional = unconditional

    def __eq__(self, other):
        return type(other) is type(self) and self._K is other._K

    def gens_orders(self):
        """Torsion order followed by one zero for each free generator."""
        return (self.torsion_generator_order(),) + (0,) * self.rank()

    invariants = gens_orders
    elementary_divisors = gens_orders

    def torsion_generator(self):
        """Generator of the roots of unity, as a group element."""
        return self.gen(0)

    def _torsion_value(self):
        K = self._K
        w = self.torsion_generator_order()
        if w == 2:
            return K(-1)
        a = K.gen()
        if K.degree() == 2:
            # Work on the integral model, also for nonintegral generators.
            root = (2 * K._d * a + K._f[1]) / K._nfdata()["index"]
            if w == 4:
                return root / 2
            if w == 6:
                return (1 + (root if K._f[1] % 2 else -root)) / 2
        # For a primitive n-th root with n odd, -a has order 2n.
        # Verify the order also for fields given by a polynomial.
        a = K._d * a
        if a ** w == 1:
            for z in (a, -a):
                if all(z ** (w // p) != 1 for p, _ in _sa().factor(w)):
                    return z
        raise NotImplementedError("a primitive root of unity in this field is unavailable")

    def roots_of_unity(self):
        """All roots of unity in successive powers of the torsion generator."""
        z = self._torsion_value()
        out, v = [], self._K(1)
        for _ in range(self.torsion_generator_order()):
            v = v * z
            out.append(v)
        return out

    def fundamental_units(self):
        """The free part of the unit basis, as field elements."""
        return list(self._K.units(proof=self._proof, unconditional=self._unconditional))

    def gens_values(self):
        """Values of the generators in the number field."""
        return [self._torsion_value()] + self.fundamental_units()

    def _free_value(self, i):
        return self.fundamental_units()[i]

    def exp(self, exponents):
        """Evaluate a product in generator order, omitting missing powers."""
        result = self._K(1)
        for i, e in zip(range(self.ngens()), exponents):
            e = _exact_int(e, "an exponent")
            if not i:
                e %= self.torsion_generator_order()
                if e:
                    result = self._torsion_value() ** e
            elif e:
                result *= _unit_power(self._free_value(i-1), e)
        return result

    def log(self, u):
        """Coordinates of a unit, with torsion exponent reduced modulo w."""
        if isinstance(u, _UnitElement) and u.parent() == self:
            return u.exponents()
        u = self._K(u)
        w = self.torsion_generator_order()
        if u == 1 or u == -1:
            return (0 if u == 1 else w // 2,) + (0,) * self.rank()
        if abs(u.norm()) != 1 or not u.is_integral():
            raise ValueError("not a unit of this group")
        if w > 2:
            for i, z in enumerate(self.roots_of_unity(), 1):
                if z == u:
                    return (i % w,) + (0,) * self.rank()
        if self._K.degree() == 2 and self.rank() == 1:
            return _quadratic_log(u, self.fundamental_units()[0])
        if self._K.degree() == 4 and self.rank() == 1:
            v = _quartic_cyclotomic_unit(self._K)
            _, e = _quadratic_log(_cyclotomic_real_norm(u), _cyclotomic_real_norm(v))
            torsion = u / _unit_power(v, e)
            for i, z in enumerate(self.roots_of_unity(), 1):
                if z == torsion:
                    return (i % w, e)
        raise NotImplementedError("free unit coordinates in this field are unavailable")

    def __call__(self, u):
        if isinstance(u, _UnitElement) and u.parent() == self:
            return u
        if isinstance(u, (list, tuple)):
            raise ValueError("expected a unit in the number field")
        return self._element(self, self.log(u))

    def __repr__(self):
        w = self._K.number_of_roots_of_unity()
        r = self._K.unit_rank()
        return "Unit group with structure %s of %r" % (" x ".join(["C%d" % w] + ["Z"] * r), self._K)

    def rank(self):
        """The rank (number of fundamental units).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^4 - 2, 'a').unit_group().rank()
            2
        """
        return self._K.unit_rank()

    def torsion_generator_order(self):
        """The number of roots of unity.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 3, 'a').unit_group().torsion_generator_order()  # sagebrush only
            6
        """
        return self._K.number_of_roots_of_unity()

    def ngens(self):
        """The number of generators: the rank plus 1 (torsion).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^4 - 2, 'a').unit_group().ngens()
            3
        """
        return 1 + self.rank()

    def number_field(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').unit_group().number_field()
            Number Field in a with defining polynomial x^2 - 2
        """
        return self._K


def _split_s_generator(P, single, proof):
    """Generate the first principal power of a split imaginary quadratic prime."""
    K, p = P._K, P._p
    e = K.class_group(proof=proof)(P).order()
    if e != 1 and not single:
        raise NotImplementedError("mixed S-prime relations are unavailable")
    # Lift the residue of omega to Z/p^e. Its polynomial has simple
    # roots because p splits. The kernel of evaluation is P^e.
    D = K.discriminant()
    t = D % 2
    b = _prime_form_middle(P)
    r = ((t-b)//2) % p
    m = p
    for _ in range(1, e):
        m *= p
        r = (r - (r*r - t*r + (t-D)//4) * pow(2*r-t, -1, m)) % m
    root = (2*K._d*K.gen() + K._f[1]) / K._nfdata()["index"]
    v, w = K(m), (t+root)/2 - r
    # Gauss reduction for the positive norm form. Since the lattice
    # is principal, a shortest vector has norm exactly its index.
    while True:
        if v.norm() > w.norm():
            v, w = w, v
        n = int(v.norm())
        dot2 = int((v+w).norm()) - n - int(w.norm())
        if abs(dot2) <= n:
            break
        w -= ((dot2+n)//(2*n))*v
    if n != m:
        raise ArithmeticError("incorrect norm for a principal prime power")
    return -v if v._c[1] > 0 else v


def _s_generator(P, single, proof):
    """An element of minimal positive valuation supported on P."""
    K, p = P._K, P._p
    if P._e * P._f != K.degree():
        if K.degree() == 2 and K.discriminant() < 0:
            return _split_s_generator(P, single, proof)
        raise NotImplementedError("S-units at split primes need ideal relations")
    if P._e == 1:
        return K(p)
    # There is only one prime over p. An integral element with absolute
    # norm p^f generates it. Try the model generator and its translates.
    y = K._d * K.gen()
    if K.degree() == 2:
        candidates = (-y, y-1, y+1) if K.discriminant() < 0 else (-y, y+1, y-1)
    else:
        candidates = (y, y-1, y+1)
    for u in candidates:
        if abs(u.norm()) == P.norm():
            return u
    # If P is nonprincipal but P^2 = (p), then p realizes the smallest
    # possible valuation at a single S-prime. With more primes, mixed
    # relations may exist so this argument would not give a basis.
    if single and K.degree() == 2:
        D = K.discriminant()
        if D < 0:
            if _imaginary_key(P)[0] != 1:
                return K(p)
        elif _nonprincipal_norm(p, [int(q) for q, _ in _sa().factor(D, proof=True) if q != 2]):
            return K(p)
    raise NotImplementedError("no certified S-unit generator for this prime")


class _SUnitGroup(UnitGroup):
    def __init__(self, units, primes):
        super().__init__(units._K, units._proof, units._unconditional)
        self._units = units
        self._primes = primes
        if len({P._p for P in primes}) != len(primes):
            raise NotImplementedError("separate valuations over a common prime are unavailable")
        self._extra = tuple(_s_generator(P, len(primes) == 1, self._proof) for P in primes)

    def __eq__(self, other):
        return isinstance(other, _SUnitGroup) and self._units == other._units and self._primes == other._primes

    def __repr__(self):
        labels = []
        for P, v in zip(self._primes, self._extra):
            if abs(v.norm()) == P.norm():
                labels.append("Fractional ideal (%r)" % v)
            else:
                labels.append(repr(P))
        s = ", ".join(labels) + ("," if len(labels) == 1 else "")
        return "S-unit group with structure C%d%s of %r with S = (%s)" % (
            self.torsion_generator_order(), " x Z" * self.rank(), self._K, s)

    def rank(self):
        return self._units.rank() + len(self._primes)

    def fundamental_units(self):
        return self._units.fundamental_units() + list(self._extra)

    def _free_value(self, i):
        r = self._units.rank()
        return self._units._free_value(i) if i < r else self._extra[i-r]

    def log(self, u):
        # Each prime lies over a different rational prime. The norm
        # recovers the extra coordinates, then test actual membership
        # (including integrality) in the ordinary unit group.
        if isinstance(u, _UnitElement) and u.parent() == self:
            return u.exponents()
        u = self._K(u)
        if not u:
            raise ValueError("zero is not an S-unit")
        n = _F(abs(u.norm()))
        extra = []
        for v in self._extra:
            b = int(abs(v.norm()))
            num, den = n.numerator, n.denominator
            e = 0
            while num % b == 0:
                num //= b
                e += 1
            while den % b == 0:
                den //= b
                e -= 1
            if e:
                u /= _unit_power(v, e)
            extra.append(e)
        return self._units.log(u) + tuple(extra)


def NumberField(polynomial, name=None, names=None, **kwds):
    """K.<a> = NumberField(x^3 - 2): the number field defined by an
    irreducible polynomial over Q, a its root (class groups and units by
    Buchmann's algorithm, proven by default, see lib/_erh.py). A non-monic or
    rational polynomial is worked on through an integral monic model.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^3 - 2); K
        Number Field in a with defining polynomial x^3 - 2
        sage: a^3, (a + 1)^2
        (2, a^2 + 2*a + 1)
        sage: L.<b> = NumberField(3*x^2 + 1); L
        Number Field in b with defining polynomial 3*x^2 + 1
        sage: b^2, L.integral_basis(), L.discriminant()
        (-1/3, [3/2*b + 1/2, 3*b], -3)
        sage: NumberField(x^2 + 5, 'b')
        Number Field in b with defining polynomial x^2 + 5
        sage: NumberField([x^2 - 2, x^2 - 3], 'a')  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: relative number fields (a tower, NumberField([f, g], ...)) are not available in Sagebrush yet; the absolute field is NumberField(h, 'c') for the minimal polynomial h of a primitive element, e.g. (sqrt(2) + sqrt(3)).minpoly()
    """
    if isinstance(polynomial, (list, tuple)):
        # (Sage builds a relative field, a tower; Sagebrush has absolute fields only)
        raise NotImplementedError("relative number fields (a tower, NumberField([f, g], ...)) are not available in Sagebrush yet; "
                                  "the absolute field is NumberField(h, 'c') for the minimal polynomial h of a primitive element, "
                                  "e.g. (sqrt(2) + sqrt(3)).minpoly()")
    if names is not None:
        name = names[0] if isinstance(names, (list, tuple)) else names
    if name is None:
        raise TypeError("you must specify the name of the generator")
    return _unique(NumberField_absolute(polynomial, str(name)))


# one field per (defining polynomial, name, embedding), as in Sage: two calls
# with the same data give the same object, so their ideals, elements and
# coercions agree (equal but distinct fields refused K(L.gen()): R2-NFD-F3)
_FIELDS = {}


def _unique(K):
    key = (type(K).__name__, K._uf, K._name, repr(getattr(K, "_emb", None)), getattr(K, "_cyclotomic_order", None))
    old = _FIELDS.get(key)
    if old is not None:
        return old
    _FIELDS[key] = K
    return K


def QuadraticField(D, name="a", names=None, **kwds):
    """K.<a> = QuadraticField(D): Q(sqrt(D)), printed with Sage's embedding.

    EXAMPLES::

        sage: K.<a> = QuadraticField(-5); K
        Number Field in a with defining polynomial x^2 + 5 with a = 2.236067977499790?*I
        sage: a^2, K.class_number()
        (-5, 2)
        sage: QuadraticField(-1, 'b')
        Number Field in b with defining polynomial x^2 + 1 with b = 1*I
        sage: QuadraticField(5/2)  # sagebrush only (Sage: Q(sqrt(5/2)))
        Traceback (most recent call last):
        ...
        NotImplementedError: QuadraticField(5/2) is not available in sagebrush yet: only integers
    """
    if names is not None:
        name = names[0] if isinstance(names, (list, tuple)) else names
    if isinstance(D, str) or _F(D).denominator != 1:
        # (int(5/2) made QuadraticField(5/2) Q(sqrt(2)))
        raise NotImplementedError("QuadraticField(%s) is not available in sagebrush yet: only integers" % (D,))
    D = int(D)
    if D == 1 or _sa().is_square(D):
        raise ValueError("D must not be a square")
    import math
    # Sage prints the double nearest sqrt|D| to 16 significant digits, and
    # an exact root as it is (QuadraticField(-1): b = 1*I)
    r = math.isqrt(abs(D))
    root = str(r) if r * r == abs(D) else _interval_repr_sqrt(abs(D))
    emb = root if D > 0 else root + "*I"
    return _unique(NumberField_absolute([-D, 0, 1], str(name), emb))


def _interval_repr_sqrt(n):
    """sqrt(n) as Sage prints the embedding of QuadraticField ("question
    style"): [lo, hi] the doubles around sqrt(n), printed with the most
    significant digits k such that, in units of the last digit, ceil(hi) -
    floor(lo) <= 2 (the upper candidate on a tie); scientific from 10^6.
    Checked against Sage for n up to 2^129 (beyond, Sage's real embedding
    interval is sometimes a digit wider)."""
    import math

    def ulp(f):
        return 2.0 ** (math.frexp(f)[1] - 53)

    def down(q):  # the largest double <= q > 0
        f = float(q)
        if _F(f) > q:
            f -= ulp(f) / 2 if math.frexp(f)[0] == 0.5 else ulp(f)
        return f

    def up(q):
        f = float(q)
        if _F(f) < q:
            f += ulp(f)
        return f

    s = 256
    v = math.isqrt(n * 4 ** s)  # floor(sqrt(n) 2^s)
    lo, hi = down(_F(v, 2 ** s)), up(_F(v + 1, 2 ** s))
    if _F(lo) ** 2 == n:
        hi = lo
    elif _F(hi) ** 2 == n:
        lo = hi
    lo, hi = _F(lo), _F(hi)
    nint = len(str(math.floor(lo)))
    m, t = 0, 0
    for k in range(20, 0, -1):
        t = k - nint
        u = _F(10) ** t
        L, U = math.floor(lo * u), math.ceil(hi * u)
        if U - L <= 2:
            m = L + 1 if U - L == 2 else U
            break
    d = str(m)
    nint = len(d) - t
    if nint >= 7:
        return d[0] + "." + d[1:] + "?e%d" % (nint - 1)
    return d[:nint] + "." + d[nint:] + "?"


def CyclotomicField(n, name="zeta", names=None):
    """The cyclotomic field Q(zeta_n).

    EXAMPLES::

        sage: K.<z> = CyclotomicField(5); K
        Cyclotomic Field of order 5 and degree 4
        sage: z^5, K.degree(), K.discriminant()
        (1, 4, 125)
    """
    # (Sage's conversion: a TypeError for an order that is not an integer, as 7/2 or 3.5; and its
    # refusal of a negative one; Sage's order 0, its universal cyclotomic field, is not this field)
    n = int(_sa().ZZ(n))
    if n < 0:
        raise ValueError("n (=%s) must be a positive integer" % n)
    if names is not None:
        name = names[0] if isinstance(names, (list, tuple)) else names
    K = NumberField_absolute(_cyclotomic(int(n)), str(name) + ("%d" % n if name == "zeta" else ""))
    K._cyclotomic_order = int(n)
    return _unique(K)


def _cyclotomic_disc(n):
    """The discriminant of Q(zeta_n), by its closed form: for m = n (or n/2 when n is 2 mod 4,
    the same field) and phi = phi(m), (-1)^(phi/2) * m^phi / prod_{p | m} p^(phi/(p-1));
    1 when phi is 1 (Washington, Introduction to Cyclotomic Fields, Proposition 2.7)."""
    m = n // 2 if n % 4 == 2 else n
    ps, k, p = [], m, 2
    while p * p <= k:
        if k % p == 0:
            ps.append(p)
            while k % p == 0:
                k //= p
        p += 1
    if k > 1:
        ps.append(k)
    phi = m
    for p in ps:
        phi = phi // p * (p - 1)
    if phi == 1:
        return 1
    d = m ** phi
    for p in ps:
        d //= p ** (phi // (p - 1))
    return -d if (phi // 2) % 2 else d


def _cyclotomic(n):
    """Phi_n, integer coefficients constant first: (x^n - 1) / prod_{d | n, d < n} Phi_d."""
    f = [_F(-1)] + [_F(0)] * (n - 1) + [_F(1)]
    for d in range(1, n):
        if n % d == 0:
            f, _ = _poly_divmod(f, [_F(c) for c in _cyclotomic(d)])
    return [int(c) for c in f]


def _hnf_rows(rows):
    """The nonzero rows of the Hermite normal form of an integer matrix."""
    rows = [list(r) for r in rows if any(r)]
    out, col, n = [], 0, len(rows[0]) if rows else 0
    while rows and col < n:
        piv = [r for r in rows if r[col]]
        if not piv:
            col += 1
            continue
        while len([r for r in rows if r[col]]) > 1:
            piv = sorted([r for r in rows if r[col]], key=lambda r: abs(r[col]))
            m = piv[0]
            for r in piv[1:]:
                q = r[col] // m[col]
                for j in range(n):
                    r[j] -= q * m[j]
            rows = [r for r in rows if any(r)]
        m = [r for r in rows if r[col]][0]
        if m[col] < 0:
            m[:] = [-v for v in m]
        rows = [r for r in rows if r is not m]
        out.append(m)
        col += 1
    return out


def _ring_generators(K, basis):
    """Ring generators of the maximal order as Sage lists them: the integral
    basis, without 1 and without the elements already in the ring the
    earlier ones generate."""
    n = K.degree()
    den = 1
    for b in basis:
        for c in b._c:
            den = den * _F(c).denominator // _gcd_int(den, _F(c).denominator)

    def vec(x):
        return [int(_F(c) * den) for c in (list(x._c) + [0] * n)[:n]]

    def span(gens):
        # the Z-module Z[gens]: products until stable
        mods = _hnf_rows([vec(K(1))])
        while True:
            elts = [K._from_model([_F(c, den) for c in r]) for r in mods]
            new = _hnf_rows(mods + [vec(e * g) for e in elts for g in gens])
            if new == mods:
                return mods
            mods = new

    def contains(mods, x):
        return _hnf_rows(mods + [vec(x)]) == mods

    gens = []
    for b in basis:
        if b == K(1):
            continue
        if not gens or not contains(span(gens), b):
            gens.append(b)
    return gens


def _gcd_int(a, b):
    while b:
        a, b = b, a % b
    return abs(a)

