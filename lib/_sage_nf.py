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
from _sage_poly import hash_key
import sys as _sys


def _is_quotient_element(x):
    """Whether x is an element of a quotient ring R/(f) or of a relative extension."""
    m = _sys.modules.get("_sage_frac")
    return m is not None and isinstance(x, m.QuotientElement) or type(x).__name__ == "QuotientRingElement"


class _NumberFieldMap:
    """Field maps agree exactly when all their generator images agree."""

    def _argument(self, x):
        if _is_expression(x) and x._names():
            raise TypeError("a free variable does not specify an element of the map's domain")
        return self.domain()(x)

    def im_gens(self):
        return [self(g) for g in self.domain().gens()]

    def __eq__(self, other):
        return (isinstance(other, _NumberFieldMap) and self.domain() == other.domain()
                and self.codomain() == other.codomain() and self.im_gens() == other.im_gens())

    def __hash__(self):
        return hash((self.domain(), self.codomain(), tuple(self.im_gens())))


def _is_unit(x):
    groups = _sys.modules.get("_sage_nf_classgroup")
    return groups is not None and isinstance(x, groups._UnitElement)


def _is_vector(x):
    mat = _sys.modules.get("_sage_matrix")
    ff = _sys.modules.get("_sage_ffmat")
    return ((mat is not None and isinstance(x, mat.Vector)) or
            (ff is not None and isinstance(x, ff.FFVector)))


def _is_container(x):
    # Explicit conversion may read coordinates. Arithmetic must leave
    # vectors and matrices to their own scalar actions.
    mat = _sys.modules.get("_sage_matrix")
    ff = _sys.modules.get("_sage_ffmat")
    return (isinstance(x, (list, tuple)) or
            (mat is not None and isinstance(x, mat.Matrix)) or
            (ff is not None and isinstance(x, (ff.FFMatrix, ff.FFVector))))


def _is_nf_polynomial(x):
    """Whether x is a polynomial over a number field (_sage_nfpoly, loaded on demand)."""
    m = _sys.modules.get("_sage_nfpoly")
    return m is not None and isinstance(x, m.Polynomial_nf)


def _is_residue(x):
    """Whether x is an element of a finite field or of a ring Zmod(n) (_sage_ff, loaded on demand)."""
    m = _sys.modules.get("_sage_ff")
    return m is not None and isinstance(x, (m.IntegerMod, m.FiniteFieldElement))


def _over_residues(x):
    """Whether x is a residue, or a polynomial, a fraction or a series over a ring of residues: K(x) converts a
    constant one, but no operation mixes them."""
    if isinstance(x, (int, NumberFieldElement)) or _sys.modules.get("_sage_ff") is None or _is_nf_polynomial(x):
        return False
    if _is_residue(x):
        return True
    try:
        return _residue_ring(x.parent().base_ring())
    except (AttributeError, TypeError, NotImplementedError):
        return False


def _residue_ring(R):
    """Whether R is a ring of residues, or a ring of polynomials, a quotient, ... over one."""
    ff = _sys.modules.get("_sage_ff")
    if ff is None:
        return False
    try:
        while not isinstance(R, (ff.IntegerModRing_, ff.FiniteField_ext)):
            R, S = R.base_ring(), R
            if R is S:
                return False
        return True
    except (AttributeError, TypeError, NotImplementedError):
        return False


def _alien_residue(x, B):
    """Whether x is over residues and the coefficient ring B isn't, so that no operation mixes the two."""
    return _over_residues(x) and not _residue_ring(B)


def _residue_lift(x):
    """The integer representative of a residue modulo n."""
    if not isinstance(x, _sys.modules["_sage_ff"].IntegerMod):
        raise TypeError("unable to convert %s, in %s, to a rational number" % (x, x.parent()))
    return int(x)


from _parents import _is_expression  # (whether x is an element of the symbolic ring, _sage_expr, loaded on demand)


def _is_mpolynomial(x):
    """Whether x is a polynomial in several variables or a quotient of two (_sage_mpoly, loaded on demand)."""
    m = _sys.modules.get("_sage_mpoly")
    return m is not None and isinstance(x, (m.MPolynomial, m.MFraction))


# Arithmetic on absolute fields must not load the tower machinery.
def _is_tower_element(x):
    m = _sys.modules.get("_sage_nf_relative")
    return m is not None and isinstance(x, m._RelativeElement)


def _residue_operand(x):
    # rewritten from public sources: Sage 10.10 printed answers
    ff = _sys.modules.get("_sage_ff")
    if ff is None or isinstance(x, (int, _F, NumberFieldElement)):
        return False
    if isinstance(x, (ff.IntegerMod, ff.FiniteFieldElement)):
        return True
    if _is_vector(x) or isinstance(x, (list, tuple)):
        return any(_residue_operand(c) for c in x)
    from _parents import _characteristic, _SERIES
    return (_is_a(x, _SERIES) or _is_polynomial(x) or _is_a(x, _FRACTIONS)) and bool(_characteristic(x))


def _is_tower_field(K):
    m = _sys.modules.get("_sage_nf_relative")
    return m is not None and isinstance(K, m.NumberField_relative)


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
    from _sage_poly import _poly_repr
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
        if _is_nf_polynomial(f) or _coefficient_ring(f) is not None:
            raise TypeError("polynomial must be defined over rational field")
        try:
            p = f.polynomial(_sa().QQ) if hasattr(f, "polynomial") else _sa().QQ["x"](f)
            c = [_F(a) for a in p.list()]
            name = p.variable_name()
        except Exception:
            raise TypeError("cannot make a number field from %r" % (f,))
    while c and c[-1] == 0:
        c.pop()
    return c, name


def _coefficient_ring(f):
    """The ring of a polynomial's coefficients; None for what is no polynomial (an expression, a string)
    and for a polynomial over the integers or the rational numbers.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: NumberField(GF(5)['t']([-2, 0, 1]), 'b')
        Traceback (most recent call last):
        ...
        TypeError: polynomial must be defined over rational field
    """
    from _sage_poly import Polynomial
    if isinstance(f, (Polynomial, str, int, list, tuple)) or _is_expression(f) or not hasattr(f, "parent"):
        return None
    ring = getattr(f.parent(), "base_ring", None)
    if ring is None or not hasattr(f, "list"):
        return None
    ring = ring()
    return None if ring is _sa().QQ or ring is _sa().ZZ else ring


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


_DEFAULT_ORDER = object()


def _generator_name(name, names=None):
    """The single name for a simple extension."""
    if names is None:
        names = name
    if names is None:
        raise TypeError("You must specify the name of the generator.")
    if isinstance(names, (list, tuple)):
        if len(names) != 1:
            raise IndexError("the number of names must equal the number of generators")
        names = names[0]
    if "," in str(names):
        raise IndexError("the number of names must equal the number of generators")
    return _sa()._poly_var_name(names)


from _parents import ParentMethods as _ParentMethods, number_field_member as _number_field_member, _ALGEBRAIC, _FRACTIONS, _POLYNOMIALS, _is_a, _layer, _rational  # Sage's generic parent methods (defaults)


def _affine_part(x):
    """Write x = q + r*u with rational q, r and a normalized symbolic u.
    Keep I in u when a product has a purely imaginary coefficient."""
    q, r = 0, 1
    if x._op()[0] == "add":
        for term in x.operands():
            if term._op()[0] == "rational":
                q = term.pyobject()
                x = x - q
                break
    if x._op()[0] == "mul":
        for term in x.operands():
            op = term._op()[0]
            if op == "rational":
                r = term.pyobject()
            elif op == "complex" and term.real().is_trivial_zero():
                r = term.imag().pyobject()
    return q, r, (x / r)._s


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

    _source = None
    _options = (False, None)
    _into_field = None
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
        self._embedding_key = None
        self._latex = None
        self._root_cache = None
        self._data = None
        self._residue_fields = {}
        self._bnf = None
        self._bnf_uncertified = None

    def __reduce__(self):
        if type(self) is not NumberField_absolute:
            return super().__reduce__()
        if self._source is not None:
            from _sage_nf_relative import _absolute_copy
            return _absolute_copy, (self._source, self._name)
        return _restore_field, self._field_key()[:-1]

    def __getstate__(self):
        # Derived groups and residue fields can contain local classes
        # and functions. Recompute them on demand after unpickling.
        return {k: v for k, v in self.__dict__.items() if k not in ("_galois", "_residue_fields", "_root_cache", "_unit_arith", "_units_found", "_class_log", "_root_side")}

    def __setstate__(self, state):
        self._latex = self._embedding_key = self._root_cache = None
        self._residue_fields = {}
        self.__dict__.update(state)
        if self._emb is None and "_cyclotomic_order" in state:
            self._emb = True  # (saved before a cyclotomic field named its standard embedding)
        # Older QuadraticField stored only the printed embedding.
        if "_embedding_key" not in state and self._emb and self._n == 2 and self._uf[1:] == (0, 1):
            Q = QuadraticField(-self._uf[0], self._name)
            if self._emb == Q._emb:
                self._embedding_key, self._latex = Q._embedding_key, Q._latex

    # ---- naming and printing
    def __repr__(self):
        n = getattr(self, "_cyclotomic_order", None)
        if n is not None:
            return "Cyclotomic Field of order %d and degree %d" % (n, len(self._f) - 1)
        s = "Number Field in %s with defining polynomial %s" % (self._name, _repr_poly(self._uf, self._var))
        if self._into_field is not None:
            return s + " with %s = %s" % (self._name, self.gen_embedding())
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
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def gen_embedding(self):
        """The generator image under the specified map, or None without one.

        EXAMPLES::

            sage: QuadraticField(5).gen_embedding(), QuadraticField(-5, embedding=CC(0, -1)).gen_embedding()
            (2.236067977499790?, -2.236067977499790?*I)
            sage: QuadraticField(5, embedding=None).gen_embedding() is None
            True
        """
        if self._into_field is not None:
            K, coords = self._into_field
            return K._from_model(coords)
        if not _nf_embedded(self):
            return None
        if self._embedding_key == ("rational", 0):
            return _sa().QQ(-self._uf[0] / self._uf[1])
        z = self._chosen_root()
        return _sa().AA(z) if self._real_embedding() else _sa().QQbar(z)

    def coerce_embedding(self):
        """The specified map, with exact algebraic targets for numerical places."""
        from _sage_nf_embed import _SpecifiedEmbedding
        z = self.gen_embedding()
        return None if z is None else _SpecifiedEmbedding(self, z.parent(), z)

    def specified_complex_embedding(self):
        return self.coerce_embedding() if _nf_embedded(self) else None

    def gen(self, i=0):
        """The generator (the class of x).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').gen()
            a
        """
        if i != 0:
            raise IndexError("only one generator")
        return self._from_model(self._from_user([0, 1]))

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
        # rewritten from public sources: Sage 10.10 printed answers, Cohen ch. 4
        if isinstance(x, (int, _F)):
            return self._element_class(self, [x] + [0] * (self._n - 1))
        if isinstance(x, NumberFieldElement):
            if x._K is self and type(x) is self._element_class:
                return x
            if x._K == self:
                return self._from_model(x._c)
            if x._is_rational():
                return self(x._c[0])
            if self._source is x._K or x._K._source is self:
                return self._from_model(x._c)
            y = _more()._changed(x, self)
            if y is not None:
                return y
            if self._into_field is not None and self._into_field[0] is x._K:
                from _sage_nf_embed import _in_power_basis
                return self(_in_power_basis(x, self.gen_embedding()))
            if _cyclo_order(x._K) and _cyclo_order(self):
                y = _more()._cyclo_convert(x, self)
                if y is None:
                    if _cyclo_order(x._K) % _cyclo_order(self) == 0 and _nf_embedded(self) and _nf_embedded(x._K):
                        raise ValueError("the element lies outside the cyclotomic subfield")
                    raise TypeError("no image of this root of unity combination")
                return y
            if not (_nf_embedded(x._K) and _nf_embedded(self)):
                raise TypeError("no common embedding of these number fields")
            y = _more()._embedded_convert(x, self)
            if y is not None:
                return y
            try:
                return _algebraic_preimage(self, _more()._algebraic(x))
            except TypeError:
                raise ValueError("the embedded value does not lie in this field") from None
        if x is None:
            return self(0)
        if _is_tower_element(x):
            if self._source is x.parent():
                return self.structure()[1](x)
            from _sage_nf_relative import _below
            from _sage_nf_convert import _descend
            if _below(x.parent(), self):
                return _descend(x, self)
            return self(x._rational_())
        if _is_unit(x):
            return self(x.value())
        if isinstance(x, str):
            return _read_element(self, x)
        if _is_expression(x) or _is_algebraic(x):
            if _is_expression(x) and x._names():
                raise NotImplementedError("a free variable has no specified value")
            if _is_expression(x) and x._op()[0] == "complex" and not _nf_embedded(self):
                raise TypeError("no embedding for a nonreal symbolic constant")
            try:
                return _algebraic_preimage(self, x)
            except TypeError:
                if _is_expression(x) and getattr(x, "_gaussian", False) and _nf_embedded(self):
                    raise ValueError("the embedded value does not lie in this field") from None
                raise
        if _is_rational_polynomial(x) or type(x).__name__ == "PolynomialInexact":
            return self._from_model(self._from_user([_real_to_q(c) for c in x.list()]))
        from _sage_ff import IntegerMod, Polynomial_ff, IntegerModRing_
        if isinstance(x, IntegerMod):
            return self(int(x))
        if isinstance(x, Polynomial_ff) and isinstance(x.base_ring(), IntegerModRing_):
            return self._from_model(self._from_user([int(c) for c in x.list()]))
        if type(x).__name__ == "Series":
            raise TypeError("a series is not a number field element")
        if _is_a(x, _FRACTIONS) and _residue_operand(x):
            raise TypeError("a rational function in positive characteristic has no number field image")
        if type(x).__name__ == "pAdicCappedRelativeElement":
            return self(x._rational_())
        kind, c = _layer(x)
        if kind == "constant":
            while _is_polynomial(c):
                kind, c = _layer(c)
                if kind != "constant":
                    raise TypeError("a coefficient variable has no image in this field")
            return self(c)
        if kind is not None:
            raise TypeError("%s is not a constant polynomial" % x)
        if type(x).__name__ == "_ContinuedFraction":
            return x._element_of(self)
        if _is_vector(x) or isinstance(x, (tuple, list)):
            if _cyclo_order(self):
                if isinstance(x, tuple) and len(x) == 2 and all(isinstance(t, (int, IntegerMod)) for t in x) and x[1]:
                    return self(_F(int(x[0]), int(x[1])))
                if _is_vector(x) or not isinstance(x, list):
                    raise TypeError("unable to convert %s to %s" % (x, self))
            elif len(x) != self._n:
                raise ValueError("Length must be equal to the degree of this number field")
            return self._from_model(self._from_user([_coordinate(c) for c in x]))
        convert = _sys.modules.get("_sage_nf_convert")
        if convert is not None and isinstance(x, convert._PolynomialMod):
            if x.modulus.list() != self.polynomial().list():
                raise TypeError("the polynomial modulus differs from the defining equation")
            return self(x.value)
        if _is_quotient_element(x):
            from _sage_frac import QuotientRing_
            S = x.parent()
            if (type(S) is not QuotientRing_ or S.base_ring() not in (_sa().QQ, _sa().ZZ)
                    or S.modulus().variable_name() != self._var or self(S.modulus())):
                raise TypeError("the quotient does not define this number field")
            return self(x.lift())
        return self._from_model([_real_to_q(x)])

    def _as_expression(self, x):
        """Evaluate power-basis coordinates at the chosen symbolic root."""
        root = getattr(self, "_generator_expr", None)
        if root is None:
            if not self._emb or self._n != 2 or self._uf[1] or self._uf[2] != 1:
                raise TypeError("no symbolic embedding of %r" % self)
            root = _sa().sqrt(-_q(self._uf[0]))
            if self._emb.startswith("-"):
                root = -root
        r = _sa().SR(0)
        for c in reversed(x.list()):
            r = r * root + c
        return r

    def _gen_value(self):
        """The generator as a complex number, by the field's embedding."""
        return complex(self._chosen_root())

    def _from_algebraic(self, x):
        """The element equal to x, a number of AA, QQbar or the symbolic ring:
        a rational one, or, when the field has an embedding, an algebraic one
        that it gives.

        EXAMPLES::

            sage: K.<a> = QuadraticField(5); K((1 + sqrt(5))/2), K(-AA(20).sqrt()), K(SR(1/2))
            (1/2*a + 1/2, -2*a, 1/2)
            sage: C.<z> = CyclotomicField(5); C(QQbar.zeta(5)^2 - 3), QuadraticField(-1, 'i')(I)
            (z^2 - 3, i)
            sage: NumberField(QQ['x']('x^2 - 5'), 'b')(sqrt(5))
            Traceback (most recent call last):
            ...
            ValueError: need a real or complex embedding to convert a non rational element of a different ring into a number field
            sage: K(sqrt(2))
            Traceback (most recent call last):
            ...
            TypeError: unable to convert sqrt(2) to Number Field in a with defining polynomial x^2 - 5 with a = 2.236067977499790?
        """
        q = _rational(x)
        if q is None and _is_expression(x) and x._op()[0] not in ("add", "mul", "pow"):
            # (a real decimal is the rational that QQ takes it for, as Sage)
            try:
                q = x.pyobject()
                q = _sa().QQ(q) if _sa()._real_kind(q) else None
            except (TypeError, ValueError, OverflowError):
                q = None
        if q is not None:
            return self(q)
        if _is_expression(x) and x._names():
            raise TypeError("unable to convert %s to %r" % (x, self))
        no = TypeError("unable to convert %s to %r" % (x, self))
        embedded = _nf_embedded(self)
        if embedded and _is_expression(x) and (self._n == 2 or _cyclo_order(self)):
            y = _more()._from_expression(x, self)
            if y is not None:
                return y
            if self._n == 2:
                raise no
        try:
            v = _sa().QQbar(x)
        except (TypeError, ValueError):
            raise no from None
        f = v.minpoly()
        if self._n % f.degree():
            raise no
        roots = self[str(f.variable_name())](f.list()).roots(multiplicities=False)
        if not roots:
            raise no
        if not embedded:
            raise ValueError("need a real or complex embedding to convert a non rational element of a different ring into a number field")
        coordinates = [self._to_user(r._c) for r in roots]
        size = max(_F(c).numerator.bit_length() + _F(c).denominator.bit_length() for cs in coordinates for c in cs)
        prec = 64 + 2 * size
        while prec <= 1 << 20:
            # (each root of f in the field, by the embedding, against x: those within the error of both values)
            C = _sa().ComplexField(prec)
            g, z = self._gen_value_mp(C), C(v)
            near = []
            for r, cs in zip(roots, coordinates):
                w, bound = C(0), abs(z) + 1
                for c in reversed(cs):
                    w, bound = w * g + C(c), bound * (abs(g) + 1) + abs(C(c))
                if abs(w - z) <= bound * _sa().RealField(prec)(2) ** (16 - prec):
                    near.append(r)
            if not near:
                raise no
            if len(near) == 1:
                return near[0]
            prec *= 2
        raise NotImplementedError("the conjugates of %s are too close to tell apart in sagebrush" % (x,))

    def _gen_value_mp(self, C):
        """The generator in C, a ComplexField(p), by the field's embedding."""
        return C(self._chosen_root())

    def has_coerce_map_from(self, S):
        """Whether there is a canonical map from S: the field itself, ZZ and QQ
        (and their Python types); for a cyclotomic field, the cyclotomic
        fields inside it; not another number field, whose elements convert
        (K(x), when rational) but don't coerce, as in Sage.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2); L.<b> = NumberField(x^3 - 3)
            sage: K.has_coerce_map_from(QQ), K.has_coerce_map_from(L)
            (True, False)
            sage: CyclotomicField(12).has_coerce_map_from(CyclotomicField(3))
            True
        """
        sa = _sa()
        if S is self or S is sa.ZZ or S is sa.QQ or S is int:
            return True
        ideal = _sys.modules.get("_sage_nf_ideal")
        if ideal is not None and isinstance(S, ideal.Order):
            return self.has_coerce_map_from(S._K)
        if isinstance(S, NumberField_absolute):
            return _cyclo_maps(S, self) or _more()._embedded_image(S.gen(), self) is not None
        from _parents import _ring_characteristic
        if _is_tower_field(S) or S in (bool, float, complex, _F) or _ring_characteristic(S):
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
                return self(x)
            if _cyclo_maps(x._K, self):
                return _more()._cyclo_convert(x, self)
            y = _more()._embedded_image(x, self)
            if y is not None:
                return y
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
        if _is_residue(x):
            raise TypeError("no canonical coercion from %s to %s" % (par, self))
        if isinstance(x, (_F, bool, float, complex)) or _residue_operand(x):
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

    def _field_key(self):
        # The printed approximation alone need not distinguish close roots.
        return _field_identity(self._uf, self._var, self._name, self._latex, self._emb,
                               self._embedding_key, getattr(self, "_cyclotomic_order", None),
                               self._options, self._into_field, self._source)

    def __eq__(self, other):
        return isinstance(other, NumberField_absolute) and self._field_key() == other._field_key()

    def __hash__(self):
        return hash(self._field_key())

    def __contains__(self, x):
        if x is None or isinstance(x, (str, list, tuple)):
            return False
        from _sage_ff import IntegerMod
        if isinstance(x, IntegerMod):
            return False
        if _is_tower_element(x):
            from _sage_nf_convert import _descends
            return _descends(x, self)
        elif _is_expression(x) and getattr(x, "_gaussian", False):
            return x._gaussian_value() in self
        elif self._into_field is not None and (_is_algebraic(x) or _is_expression(x)):
            # A map into an abstract field supplies no numerical coercion.
            # Explicit conversion can still detect a missing choice of root.
            try:
                self(x)
            except (TypeError, ValueError):
                pass
            return False
        elif _is_algebraic(x):
            if not _nf_embedded(self) or (type(x).__name__ == "AlgebraicReal" and not _more()._nf_real(self)):
                return False
        elif isinstance(x, NumberFieldElement) and x._K is not self:
            if x._K._embedding_key == ("rational", 0) or self._embedding_key == ("rational", 0):
                return x._is_rational()
            if not (_nf_embedded(x._K) and _nf_embedded(self)):
                return (x._K == self or self._into_field is not None and self._into_field[0] is x._K
                        or _more()._changed(x, self) is not None)
            if x._is_rational() and not (_cyclo_order(self) and _cyclo_order(x._K)):
                from _sage_order import field_pair
                return field_pair(self.gen(), x._K.gen()) is not None
        elif _is_expression(x) or _inexact_number(x):
            if not _nf_embedded(self):
                return False
            if getattr(x, "_lit_ambiguous", None) is not None:
                return True  # (a rational number by either reading, though the conversion is refused)
        else:
            return _number_field_member(self, x)
        try:
            self(x)
            return True
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False

    def _algebraic_roots(self):
        """All possible generator images, with exact algebraic coordinates."""
        if self._root_cache is None:
            import _sage_qqbar as q
            self._root_cache = q._roots_of(q._primitive(self._uf))
        return self._root_cache

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: latex(NumberField(x^2 - 5, 'a')), latex(QuadraticField(2)), latex(CyclotomicField(5))
            (\\Bold{Q}[a]/(a^{2} - 5), \\Bold{Q}(\\sqrt{2}), \\Bold{Q}(\\zeta_{5}))
        """
        v = _latex_name(self)
        n = getattr(self, "_cyclotomic_order", None)
        if v.startswith("\\sqrt") or (n is not None and self._name in ("zeta", "zeta%d" % n)):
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

    def order(self, *gens):
        """Cardinality, or the order generated over ZZ by gens.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 2, 'a').order()
            +Infinity
        """
        if not gens:
            return _sa().infinity
        if len(gens) == 1 and isinstance(gens[0], (tuple, list)):
            gens = gens[0]
        elements = [self(g) for g in gens]
        if not all(g.is_integral() for g in elements):
            raise ValueError("an order requires integral generators")
        from _sage_nf_ideal import Order, _ring_span
        basis = _ring_span(self, elements)
        if len(basis) != self.degree():
            raise ValueError("the generators do not span the field")
        return Order(self, basis)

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
    relative_degree = degree
    relative_polynomial = polynomial
    base_field = base_ring

    def is_absolute(self):
        return True

    def variable_names(self):
        return (self._name,)

    def change_names(self, names):
        return self.absolute_field(_generator_name(names))

    def change_generator(self, alpha, name=None, names=None):
        from _sage_nf_embed import _change_generator
        if name is None:
            name = self._name + "0"
        return _change_generator(self, self(alpha), _generator_name(name, names))

    def construction(self):
        from _sage_nf_embed import AlgebraicExtensionFunctor
        return AlgebraicExtensionFunctor(self), _sa().QQ

    def absolute_field(self, names):
        from _sage_nf_relative import _absolute_copy
        return _absolute_copy(self, names)

    def structure(self):
        from _sage_nf_relative import _structure
        return _structure(self)

    def hom(self, im_gens, codomain=None, check=True):
        from _sage_nf_relative import _hom
        return _hom(self, im_gens, codomain, check)

    def is_isomorphic(self, other):
        from _sage_nf_relative import _is_isomorphic
        return _is_isomorphic(self, other)

    def composite_fields(self, other, names=None, both_maps=False, preserve_embedding=True):
        from _sage_nf_relative import _composite_fields
        return _composite_fields(self, other, names, both_maps, preserve_embedding)

    def polynomial_quotient_ring(self):
        """The presentation QQ[x]/(f), with the field's generator name."""
        f = self.polynomial()
        return f.parent().quotient(f, self._name)

    def extension(self, polynomial, name=None, names=None, embedding=None):
        """Adjoin a root of a polynomial irreducible over this field."""
        if names is not None:
            name = names
        # For an extension the first name is the new generator.
        name = _generator_name(name[0] if isinstance(name, (list, tuple)) else name)
        if name == self._name:
            raise ValueError("base field and extension cannot have the same name '%s'" % name)
        if _is_nf_polynomial(polynomial):
            f = self[polynomial.variable_name()](polynomial)
        else:
            c, var = _int_coeffs(polynomial)
            f = self[var](c)
        from _sage_nf_relative import _extension, _place_of
        return _extension(self, f, name, _place_of(f, name, embedding))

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
    relative_discriminant = discriminant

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

    def _chosen_root(self):
        from _sage_nf_embed import _image_text
        if self._emb is None:
            raise TypeError("a numerical image requires a specified embedding")
        if self._emb is True and _cyclo_order(self):
            if "_zeta" not in self.__dict__:
                self._zeta = _sa().QQbar.zeta(self._cyclotomic_order)
            return self._zeta
        roots = self._algebraic_roots()
        if self._embedding_key is not None:
            return roots[self._embedding_key[1]]
        # QQ[algebraic] supplies a display value only. Never guess a
        # root when two images have the same printed approximation.
        matches = [z for z in roots if _image_text(z) == self._emb]
        if len(matches) != 1:
            raise NotImplementedError("cannot distinguish the embedded root")
        return matches[0]

    def _real_embedding(self):
        if self._emb is None or self._emb is True:  # standard cyclotomic place is complex
            return False
        if self._embedding_key is not None and self._embedding_key[0] in ("complex", "AlgebraicNumber"):
            return False
        return self._chosen_root()._is_real()

    def embeddings(self, K):
        """Embeddings into a number field, a real or complex field, or AA or QQbar."""
        if isinstance(K, NumberField_absolute) or _is_tower_field(K):
            from _sage_nf_relative import _NumberFieldHomset
            return _NumberFieldHomset(self, K)._maps(embeddings=True)
        from _sage_nf_embed import _embeddings
        return _embeddings(self, K)

    def real_embeddings(self, prec=53):
        return self.embeddings(_sa().RealField(prec))

    def real_places(self, prec=None):
        """Real embeddings, at 106 bits by default."""
        sa = _sa()
        target = sa.AA if prec is sa.Infinity else sa.RDF if prec == 53 else sa.RealField(106 if prec is None else prec)
        return list(self.embeddings(target))

    def places(self, all_complex=False, prec=None):
        """Real places followed by one representative of each complex pair."""
        from _sage_nf_embed import _places
        return _places(self, all_complex, prec)

    def is_CM(self):
        """Whether this is a totally imaginary quadratic extension of a totally real field."""
        if self._n % 2:
            return False
        if hasattr(self, "_cyclotomic_order"):
            return True
        if self._n == 2:
            return self._f[1]**2 < 4*self._f[0]
        if not self.is_totally_imaginary():
            return False
        # Complex conjugation must send the generator to another root b
        # in K. Conversely, if a+b and ab are totally real, in every
        # embedding the quadratic with roots a,b has real coefficients
        # and nonreal roots. Thus K is quadratic over Q(a+b, ab).
        a = self.gen()
        for b in a.galois_conjugates(self):
            if a != b and (a+b)._totally_real() and (a*b)._totally_real():
                return True
        return False

    def galois_group(self, algorithm=None, names=None, proof=None):
        """The Galois group of the Galois closure (degree <= 13, or 17, 19, 23), computed by
        Sagebrush's engine/galois, acting on the embeddings of the closure.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').galois_group()
            Galois group 3T2 (S3) with order 6 of x^3 - 2
        """
        if algorithm not in (None, "pari", "gap", "magma", "kash"):
            raise ValueError("unknown Galois group algorithm")
        from _sage_nfgalois import FieldGroup
        if names is not None:
            return FieldGroup(self, names, proof)
        if getattr(self, "_galois", None) is None or (proof and not self._galois.proven):
            self._galois = FieldGroup(self, names, proof)
        return self._galois

    def automorphisms(self):
        """The maps from this field to itself, identity first.

        EXAMPLES::

            sage: K = QuadraticField(2, 'a')
            sage: [s(K.gen()) for s in K.automorphisms()]
            [a, -a]
        """
        from _sage_nfgalois import automorphisms
        if not hasattr(self, "_autos"):
            self._autos = automorphisms(self)
        return self._autos

    def galois_closure(self, names, map=False):
        """A normal closure, optionally with the embedding of this field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3-2, 'a').galois_closure('b')
            Number Field in b with defining polynomial x^6 + 108
        """
        from _sage_nfgalois import closure
        L, i = closure(self, names)
        return (L, i) if map else L

    def optimized_representation(self, name=None, both_maps=True):
        """The reduced field and mutually inverse maps for a quadratic field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').optimized_representation()[0]
            Number Field in a1 with defining polynomial x^2 - x - 1
        """
        from _sage_nfgalois import optimized
        data = optimized(self, name)
        return data if both_maps else data[:2]

    def subfields(self, degree=0, name=None):
        """Subfields of a specified degree, or all degrees, with maps.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K = NumberField(x^4-10*x^2+1, 'a')
            sage: [L.degree() for L,i,j in K.subfields()]
            [1, 2, 2, 2, 4]
        """
        from _sage_nfgalois import subfields
        return subfields(self, degree, name)

    def is_galois(self):
        """Whether the field is Galois over QQ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^3 - 2, 'a').is_galois(), NumberField(x^3 - 3*x - 1, 'a').is_galois()
            (False, True)
        """
        return self.galois_group().is_galois()

    def integral_basis(self):
        """A basis of the ring of integers (Sage's HNF basis).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 - 5, 'a').integral_basis()
            [1/2*a + 1/2, a]
            sage: NumberField(x^3 - 19, 'a').integral_basis()
            [1/3*a^2 + 1/3*a + 1/3, a, a^2]
        """
        return self.maximal_order().basis()

    def _integers_basis(self):
        """The integral basis, as elements of the field."""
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
        O = self.__dict__.get("_maximal_order")
        if O is None:
            from _sage_nf_ideal import Order
            O = self._maximal_order = Order(self)
        return O

    ring_of_integers = maximal_order

    def number_of_roots_of_unity(self):
        """The number of roots of unity in the field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 3, 'a').number_of_roots_of_unity(), NumberField(x^2 + 1, 'a').number_of_roots_of_unity()
            (6, 4)
        """
        return self._nfdata()["w"]

    def zeta_order(self):
        """The order of the group of roots of unity in this field."""
        n = getattr(self, "_cyclotomic_order", None)
        if n is not None:
            return n if n % 2 == 0 else 2*n
        if self._n % 2:
            return 2
        data = self._nfdata()
        if not data["w_proven"]:
            raise NotImplementedError("the order of the roots of unity was not certified")
        return data["w"]

    def _primitive_root(self, w):
        from _sage_nf_embed import _primitive_root
        return _primitive_root(self, w)

    def zeta(self, n=_DEFAULT_ORDER, all=False):
        """A primitive n-th root, or all of them in power order."""
        from _sage_nf_embed import _zeta
        return _zeta(self, n, all)

    def _check_root_list(self, n):
        from _sage_nf_embed import _check_root_list
        return _check_root_list(self, n)

    def roots_of_unity(self):
        """All roots of unity, in the order of the field presentation."""
        from _sage_nf_embed import _roots_of_unity
        return _roots_of_unity(self)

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
        from _sage_nf_classgroup import UnitGroup
        proof = _proof_required(proof)
        if proof and not self._nfdata().get("w_proven"):
            raise NotImplementedError("unit_group with proof=True: the number of roots of unity found is not proven complete")
        if proof:
            self._bnf_checked(proof, "unit_group", unconditional)
        return UnitGroup(self, proof, unconditional)

    def S_unit_group(self, proof=None, S=None):
        """Units with valuations allowed at the specified prime ideals."""
        from _sage_nf_classgroup import _S_unit_group
        return _S_unit_group(self, proof, S)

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
        the generator greater than one at the positive square root. For a
        cubic with one real place choose the unit in (0, 1) there. As in
        Sage, the generator is determined only up to sign and inversion.
        Other fields get a basis whose index is proven to be 1: its
        regulator, enclosed by interval arithmetic, is less than twice the
        field's (lib/_sage_nf_classgroup.py, _general_units). It is reduced
        in log space and may differ from Sage's by a change of basis of
        determinant +-1. Fields with large regulators (thousands) may be
        refused.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^5 - x - 1, 'a').units()  # sagebrush only
            (a, a^2 + 1)
        """
        from _sage_nf_classgroup import _quartic_cyclotomic_unit
        U = self.unit_group(proof=proof, unconditional=unconditional)
        if not U.rank():
            return ()
        if self._n == 4 and U.rank() == 1:
            try:
                return (_quartic_cyclotomic_unit(self),)
            except NotImplementedError:
                pass
        if self._n == 3 and U.rank() == 1:
            R = self.regulator(proof=proof, unconditional=unconditional)
            try:
                return (self._cubic_unit(float(R)),)
            except (ArithmeticError, ValueError):
                pass
        if self._n != 2:
            return self._general_units(proof, unconditional)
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

    def _general_units(self, proof, unconditional):
        # Proven of index 1 against the regulator of the same proof policy;
        # cached per regulator string.
        from _sage_nf_classgroup import _general_units
        R = (self._bnf_checked(proof, "units", unconditional) if _proof_required(proof) else self._bnf_conditional())["regulator"]
        cache = self.__dict__.setdefault("_units_found", {})
        if R not in cache:
            A, units = _general_units(self, R)
            out = tuple(self._from_model(A.y(u)) for u in units)
            if any(not u.is_integral() or abs(u.norm()) != 1 for u in out):
                raise RuntimeError("a computed fundamental unit is not a unit")
            cache[R] = out
        return cache[R]

    def _cubic_unit(self, R):
        # In signature (1,1), a fundamental unit has absolute values
        # exp(-R), exp(R/2) up to inversion. Balance these embeddings
        # before LLL, appending the identity to recover integral coordinates.
        import math, _capacity, _memguard
        from _sage_qqbar import _separated_roots, _Gen, AlgebraicNumber
        shift = round(1.5 * R / math.log(2))
        height = max(abs(c).bit_length() for c in self._f)
        digits = shift + 3 * height + 20
        allowance = _capacity.heap_figure() // 4
        need = 128 * digits
        if need > allowance:
            raise _memguard.memory_guard("A cubic fundamental unit", need, allowance, "one unit")
        roots, prec = _separated_roots(self._f, digits)
        real = _Gen(self._f, next(z for z in roots if not z[1]), prec)
        pair = _Gen(self._f, next(z for z in roots if z[1] > 0), prec)
        basis = self._integers_basis()
        scale = 1 << (3 * height + 16)
        weight = round(scale * math.exp(1.5 * R - shift * math.log(2))) << shift
        rows = []
        for i, b in enumerate(basis):
            x = AlgebraicNumber(real, b._c)._ball(prec)[0]
            y, z, _ = AlgebraicNumber(pair, b._c)._ball(prec)
            # (y+z)^2 + (y-z)^2 counts the two complex places.
            rows.append([round(x * weight), round((y + z) * scale), round((y - z) * scale)]
                        + [int(i == j) for j in range(3)])
        for row in _nf().lll(rows):
            u = sum(a * b for a, b in zip(row[3:], basis))
            norm = u.norm()
            if abs(norm) != 1:
                continue
            # The log of a unit is an integer multiple of the regulator.
            # Check both ends of the real enclosure to exclude torsion
            # and proper powers. Choose the sign giving positive norm.
            x, _, err = AlgebraicNumber(real, u._c)._ball(prec)
            if abs(x) > err and all(abs(math.log(t.numerator) - math.log(t.denominator) + R) < R / 4
                                    for t in (abs(x) - err, abs(x) + err)):
                return u if norm == 1 else -u
        raise NotImplementedError("could not recover a fundamental cubic unit from the regulator")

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
        from _sage_nf_classgroup import _narrow_class_group
        return _narrow_class_group(self)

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
        from _sage_nf_classgroup import ClassGroup
        if self._cyclotomic_class_number_one():
            return ClassGroup(self, 1, [])
        d = self._bnf_checked(proof, "class_group", unconditional)
        return ClassGroup(self, d["h"], d["cyc"], unconditional=bool(unconditional and _proof_required(proof)))

    def S_class_group(self, S, proof=None, names="c"):
        """The class group modulo the classes of the primes in S: the class group of the ring of S-integers.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 17)
            sage: K.S_class_group([])
            S-class group of order 4 with structure C4 of Number Field in a with defining polynomial x^2 + 17
            sage: CS = K.S_class_group(K.primes_above(2)); CS
            S-class group of order 2 with structure C2 of Number Field in a with defining polynomial x^2 + 17
            sage: CS(K.prime_above(2)).is_one(), CS(K.prime_above(3)).is_one()
            (True, False)
        """
        from _sage_nf_selmer import _s_class_group
        return _s_class_group(self, S, proof)

    def selmer_generators(self, S, m, proof=None, orders=False):
        """Generators of the finite group K(S, m): the nonzero elements whose valuation at every prime outside S is a
        multiple of m, modulo m-th powers. It is the direct sum of the cyclic groups they generate. With orders=True,
        the pair of the generators and their orders.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 6)
            sage: K.selmer_generators([], 2, orders=True)[1]
            [2, 2]
            sage: gens = K.selmer_generators(K.primes_above(5), 4)
            sage: all(e % 4 == 0 for g in gens for P, e in K.ideal(g).factor() if P.smallest_integer() != 5)
            True
        """
        from _sage_nf_selmer import _selmer_generators
        return _selmer_generators(self, S, m, proof, orders)

    selmer_group = selmer_generators

    def selmer_group_iterator(self, S, m, proof=None):
        """One element for each class in K(S, m), starting with 1.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 6)
            sage: sorted(abs(g.norm()) for g in K.selmer_group_iterator([], 2))
            [1, 1, 4, 4]
        """
        from _sage_nf_selmer import _selmer_elements
        return _selmer_elements(self, S, m, proof)

    def _cyclotomic_class_number_one(self):
        # Masley and Montgomery (J. reine angew. Math. 286/287 (1976); L. C.
        # Washington, Introduction to Cyclotomic Fields, Theorem 11.1): the
        # m-th cyclotomic field, m not 2 mod 4, has class number 1 exactly
        # for these m. The theorem is unconditional; the ring of integers is
        # Z[zeta] (Washington, Theorem 2.6), so no assumption remains.
        m = getattr(self, "_cyclotomic_order", None)
        if m is None or m < 1:
            return False
        if m % 4 == 2:
            m //= 2
        return m in (1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15, 16, 17, 19, 20, 21, 24, 25, 27, 28,
                     32, 33, 35, 36, 40, 44, 45, 48, 60, 84)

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
        if self._cyclotomic_class_number_one():
            return 1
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
        from _sage_nf_ideal import NumberFieldIdeal
        # Vector subclasses list, but represents one element in the power basis.
        outer = []
        while len(gens) == 1 and isinstance(gens[0], (list, tuple)) and not _is_vector(gens[0]):
            # (ideal([[2, 4]]) too is generated by 2 and 4, as in Sage)
            if any(g is gens[0] for g in outer):
                raise ValueError("a list that contains itself has no generators of an ideal")
            outer.append(gens[0])
            gens = tuple(gens[0])
        if len(gens) == 1 and _is_vector(gens[0]):
            # A vector of the wrong dimension supplies no generators.
            if len(gens[0]) != self._n and not hasattr(self, "_cyclotomic_order"):
                gens = ()
        if len(gens) == 1 and isinstance(gens[0], NumberFieldIdeal):
            if gens[0]._K is not self:
                raise TypeError("ideal belongs to another field")
            return gens[0]
        return NumberFieldIdeal._generated(self, [self(g) for g in gens])

    def fractional_ideal(self, *gens):
        """The nonzero fractional ideal generated by the given elements.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.fractional_ideal(3, a + 1)
            Fractional ideal (3, a + 1)
            sage: K.fractional_ideal(0)
            Traceback (most recent call last):
            ...
            ValueError: a fractional ideal must be nonzero; ideal(0) is the zero ideal
        """
        I = self.ideal(*gens)
        if not I:
            raise ValueError("a fractional ideal must be nonzero; ideal(0) is the zero ideal")
        return I

    def zero_ideal(self):
        """The zero ideal."""
        return self.ideal(0)

    def completion(self, p, prec, extras=None):
        """Finite-prime completions of number fields are unavailable."""
        raise NotImplementedError("number field completion at this place is unavailable")

    def hilbert_symbol(self, a, b, P=None):
        """Local Hilbert symbol of rational entries at a finite prime.

        Restriction to a finite extension multiplies the local invariant
        of the quaternion algebra by the local degree e*f. Thus a rational
        symbol becomes trivial in even local degree.
        """
        from _sage_nf_ideal import _hilbert_symbol
        return _hilbert_symbol(self, a, b, P)

    def primes_above(self, p, degree=None):
        """The prime ideals above p.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.primes_above(2), K.primes_above(3)
            ([Fractional ideal (2, a + 1)], [Fractional ideal (3, a + 1), Fractional ideal (3, a + 2)])
        """
        from _sage_nf_ideal import _primes_above
        return _primes_above(self, p, degree)

    def prime_above(self, p, degree=None):
        """A prime ideal above p.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: NumberField(x^2 + 5, 'a').prime_above(7)
            Fractional ideal (7, a + 3)
        """
        primes = self.primes_above(p, degree)
        if not primes:
            raise ValueError("no prime above the argument with this degree")
        return primes[0]

    def uniformizer(self, P, others="positive"):
        """An element with valuation 1 at the prime ideal P. Its valuations at the other primes are at least 0 (it is
        integral), or with others="negative" at most 0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 6)
            sage: P, Q = K.primes_above(5)
            sage: u = K.uniformizer(P); u.valuation(P), u.is_integral()
            (1, True)
            sage: v = K.uniformizer(P, others="negative"); [e for _, e in K.ideal(v).factor() if e > 0]
            [1]
        """
        from _sage_nf_selmer import _uniformizer
        return _uniformizer(self, P, others)

    def residue_field(self, prime, names=None):
        """The residue field at a prime ideal.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.residue_field(K.prime_above(2))
            Residue field of Fractional ideal (2, a + 1)
        """
        P = self.ideal(prime)
        if not P:
            raise ValueError("the zero ideal has no residue field")
        return P.residue_field(names=names)

    def solve_CRT(self, residues, ideals):
        """Solve simultaneous integral congruences for coprime ideals.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: K.solve_CRT([1,2], K.primes_above(3))
            -a
        """
        from _sage_nf_ideal import _solve_CRT
        return _solve_CRT(self, residues, ideals)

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
def _nf_irreducible(f):
    from _sagebrush_lib import poly
    _, fs = poly.factor(list(f))
    return len(fs) == 1 and fs[0][1] == 1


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
    if K._latex is not None:
        return K._latex
    f = K._f
    emb = getattr(K, "_emb", None)
    if K._embedding_key is None and emb and not _cyclo_order(K) and len(f) == 3 and f[1] == 0 and f[2] == 1 and not str(emb).lstrip().startswith("-"):
        # QuadraticField(D), embedded at the positive (or upper) root; a
        # field embedded at -sqrt(D) (QQ[-sqrt(2)], QQ[-I]) keeps its name
        return "\\sqrt{%d}" % (-f[0])
    if K._name == "zeta" and _cyclo_order(K):
        return "\\zeta_{%d}" % _cyclo_order(K)  # (as under the default name: Sage)
    from _sage_poly import _latex_variable_name
    return _latex_variable_name(K._name)


def _algebraic_preimage(K, x):
    """Select a root by equality at the specified place."""
    from _sage_order import field_order, operator
    q = _rational(x)
    if q is not None:
        return K(q)
    if _is_expression(x):
        try:
            v = x.pyobject()
        except (TypeError, ValueError):
            v = None
        if _sa()._real_kind(v):
            return K(v)
        if _nf_embedded(K) and (_cyclo_order(K) or K._n == 2):
            y = _more()._from_expression(x, K)
            if y is not None:
                return y
    try:
        z = _sa().QQbar(x)
    except (TypeError, ValueError):
        raise TypeError("expected an algebraic constant") from None
    f = z.minpoly()
    if f.degree() == 1:
        return K(-f[0])
    if K._n % f.degree() == 0:
        for r in K["x"](f.list()).roots(multiplicities=False):
            if K._into_field is not None:
                raise AttributeError("the target number field has no numerical place to select this root")
            if not _nf_embedded(K):
                raise ValueError("choose a real or complex embedding for this algebraic value")
            if field_order(r, z, operator.eq):
                return r
    raise TypeError("the algebraic value is outside this field")


def _read_element(K, text):
    """Read arithmetic expressions without evaluating arbitrary Python."""
    import ast
    import operator
    import re
    src = re.sub(r"(?<![\w.])0+(?=\d)", "", text.strip().replace("^", "**"))  # (007 is 7)
    ops = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
           ast.Div: operator.truediv}

    def read(node):
        if isinstance(node, ast.Name):
            F = K
            while _is_tower_field(F):
                if node.id == F.variable_name():
                    return K(F.gen())
                F = F.base_field()
            if node.id == F.variable_name() and F.degree() > 1:
                return K(F.gen())
            raise NameError("unknown field generator %s" % node.id)
        if isinstance(node, ast.Constant) and type(node.value) is int:
            return K(node.value)
        if isinstance(node, ast.Constant) and type(node.value) is float:
            return K(_exact_decimal(ast.get_source_segment(src, node)))
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            x = read(node.operand)
            return -x if isinstance(node.op, ast.USub) else x
        if isinstance(node, ast.BinOp):
            if isinstance(node.op, ast.Pow):
                return read(node.left) ** _exact_int(read(node.right)._rational_(), "an exponent")
            if type(node.op) in ops:
                return ops[type(node.op)](read(node.left), read(node.right))
        raise SyntaxError("expected arithmetic in the field generator")

    return read(ast.parse(src, mode="eval").body)


def _exact_decimal(text):
    """The rational number that a decimal without a sign writes."""
    from _sage_ff import _eval_str
    return _eval_str(text.replace("_", ""), "", None, _sa().QQ, decimals="exact")


def _coordinate(c):
    """A rational coordinate; a string is read as by QQ, or is a decimal.

    EXAMPLES::

        sage: x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 - 2)
        sage: K(['1/2', '2/3']), K('9007199254740993.0'), K('1e-400') == 0
        (2/3*a + 1/2, 9007199254740993, False)
        sage: K(['-0.1', '9007199254740993.0'])  # sagebrush only (Sage: TypeError)
        9007199254740993*a - 1/10
    """
    if isinstance(c, str):
        import re
        m = re.fullmatch(r"\s*([+-]?)((?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)\s*", c)
        if m is None:
            return _F(_sa().QQ(c))
        return _F(_exact_decimal(m[2])) * (-1 if m[1] == "-" else 1)
    return _residue_lift(c) if _is_residue(c) else _real_to_q(c)


def _real_to_q(a):
    """The rational number that a real coefficient is converted to, as by QQ.

    EXAMPLES::

        sage: K.<a> = QuadraticField(2)
        sage: K(1.23456789), K(0.1 + 0), K([0.5 * 1, 1])
        (111246778/90109891, 1/10, a + 1/2)

    The two readings of a literal after x + 0 can differ, as in QQ; Sage gives the first of the values above::

        sage: K(sum([1.23456789]))  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: QQ of x + 0 or x * 1 for a decimal literal x is not implemented: Sage keeps x a literal when 0 or 1 is a Python int and not when it is an Integer, which are one type here; use QQ(x) itself, QQ(float(x)), or QQ('decimal string')
    """
    if isinstance(a, (int, _F)):
        return _F(a)
    if _sa()._real_kind(a) is not None:
        try:
            lit = getattr(a, "_lit_ambiguous", None)
            if lit is not None:
                # (x + 0 or x * 1 of a decimal literal x: the answer where its readings as a number of RR and as
                # a literal agree, and QQ's refusal where they differ)
                from _sage_lang import RealNumber
                q = _F(_sa()._simplest_rational(a, "number field coefficient"))
                return q if _F(_sa().QQ(RealNumber(str(lit).lstrip("+")))) == q else _F(_sa().QQ(a))
            return _F(_sa().QQ(a))
        except (ArithmeticError, ValueError):
            pass
    q = _rational(a)
    if q is not None:
        return _F(q)
    raise TypeError("expected a finite real or rational coefficient")


def _refuse_inexact(a, b, op, rev=False):
    """_sage_ff.refuse_inexact: an RR, CC, ... number or a Python float with this
    number field (its element or polynomial) is refused as Sage refuses it."""
    import _sage_ff
    return _sage_ff.refuse_inexact(a, b, op, rev)


def _inexact_number(b):
    import _sage_ff
    return _sage_ff._inexact(b) is not None


_NO_BASE = object()


def _is_rational_polynomial(f):
    from _sage_poly import Polynomial
    return isinstance(f, Polynomial)


def _symbolic_side(x, K):
    """Whether != of an element of K and x is a relation in Sage: x has a variable, a function, or a constant such
    as pi or sqrt(2) (variables, functions, derivatives, sums, products, powers, and pi, e, euler_gamma), or is
    infinite beside a field that is not real.  With anything else != is True or False: a number (I and 2*I + 1 are
    elements of QQ[I] in Sage), an infinity beside a real quadratic field, a relation (y == 1)."""
    if not _is_expression(x):
        return False
    s = x._s
    if s[:1] in ("s", "F", "D", "A", "M", "P") or s in ("cp", "ce", "cg"):
        return True
    return s in ("c+", "c-", "cu") and bool(_cyclo_order(K) or not _more()._nf_real(K))


def _is_algebraic(x):
    m = _sys.modules.get("_sage_qqbar")
    return m is not None and isinstance(x, m.AlgebraicNumber)


def _is_number_beside(x):
    """Whether x is an inexact number, or in SR, AA or QQbar: a field meets it by its embedding only."""
    return _inexact_number(x) or _is_expression(x) or _is_algebraic(x)


def _is_polynomial(x):
    return _is_a(x, _POLYNOMIALS)


def _real_order(K):
    """Whether the chosen root certifies a real embedding."""
    return getattr(K, "_embedding_key", None) is not None and K._real_embedding()


def _nf_embedded(K):
    """Whether K comes with an embedding in the complex numbers, as Sage's QuadraticField(D), QQ[sqrt(2)] and
    CyclotomicField(n) (Magma mode's fields, subclasses, do not)."""
    return type(K) is NumberField_absolute and K._emb is not None


def _more():
    """lib/_sage_nf_more.py, loaded on first use: what a first element and its +, -, * and / do not need, an
    element as the number it is (float, order, rounding, gcd, ...), mixed operands and the maps between
    cyclotomic fields.  The first use copies its methods onto the element classes.

    EXAMPLES::

        sage: import _sage_nf  # sagebrush only
        sage: _sage_nf._more().__name__, _sage_nf._MORE_ELEMENT <= set(dir(CyclotomicField(5).gen()))  # sagebrush only
        ('_sage_nf_more', True)
    """
    import _sage_nf_more as m
    if "gcd" not in _RationalValue.__dict__:
        for cls, more in ((NumberFieldElement, m.ElementMethods), (_RationalValue, m.RationalValueMethods)):
            for k, f in vars(more).items():
                if k in _MORE_ELEMENT or k in _LATE:
                    setattr(cls, k, f)
    return m


_MORE = frozenset((
    "_common", "_in_field", "_number", "_order", "_polynomial_op", "_sign", "abs", "ceil", "conjugate", "divides", "factor", "floor",
    "gcd", "is_integer", "is_one", "is_prime", "is_square", "is_unit", "lcm", "n", "numerical_approx", "round", "sign", "xgcd"))
_MORE_ELEMENT = _MORE | {"_prime_powers", "_principal", "_symbolic_", "denominator", "numerator", "sqrt"}  # (an absolute field's elements only)
_LATE = frozenset(("__float__", "__complex__", "__int__", "__round__", "__abs__", "__floordiv__", "__rfloordiv__", "__rpow__", "__lt__",
                   "__le__", "__gt__", "__ge__"))


def _late(name):
    def f(self, *args):
        _more()
        # (an absolute field's element may have its own, by the embedding: float(sqrt2), also on first use)
        own = NumberFieldElement.__dict__.get(name) if isinstance(self, NumberFieldElement) else None
        return (own or _RationalValue.__dict__[name])(self, *args)
    f.__name__ = name
    return f


class _RationalValue:
    """What a rational element of a number field does as that number: vector([sqrt2, 3])[1] is 3 in the
    field, and its float, int, round, abs, order and numerical value are 3's, as in Sage."""
    __slots__ = ()
    _more_names = _MORE
    _is_ffmatrix = False  # (asked by every ==: found here, not through __getattr__)

    def _is_rational(self):
        try:
            self._rational_()
            return True
        except TypeError:
            return False

    def __getattr__(self, name):
        if name in self._more_names:
            _more()
            return getattr(self, name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    def __dir__(self):
        return sorted(set(object.__dir__(self)) | self._more_names)

    __float__ = _late("__float__")
    __complex__ = _late("__complex__")
    __int__ = _late("__int__")
    __round__ = _late("__round__")
    __abs__ = _late("__abs__")
    __floordiv__ = _late("__floordiv__")
    __rfloordiv__ = _late("__rfloordiv__")
    __rpow__ = _late("__rpow__")
    __lt__ = _late("__lt__")
    __le__ = _late("__le__")
    __gt__ = _late("__gt__")
    __ge__ = _late("__ge__")


class NumberFieldElement(_RationalValue):
    """An element of a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^3 - 2)
        sage: b = 1 + a + a^2/2; b
        1/2*a^2 + a + 1
        sage: b.norm(), b.trace(), b.minpoly()
        (1/2, 3, x^3 - 3*x^2 - 1/2)

    In an imaginary quadratic field abs() takes the square root of the
    norm. This is the value at both embeddings, so none has to be chosen::

        sage: K.<a> = NumberField(x^2 + 5); L.<r> = NumberField(x^3 - 2)
        sage: abs(QuadraticField(-5).gen() + 1)
        sqrt(6)
        sage: abs(r + 1), abs(NumberField(x^3 - 2, 's', embedding=1.26).gen())
        (1.15216318378662, s)
        sage: T.<p,q> = NumberField([x^2 - 2, x^2 - 3]); abs(p + q)  # sagebrush only (Sage: 0.317837245195778)
        0.317837245195782
    """
    __slots__ = ("_K", "_c")
    _more_names = _MORE_ELEMENT

    def __init__(self, K, c):
        self._K = K
        self._c = [_F(x) for x in c]

    def __setstate__(self, state):
        # The legacy slot state is (None, slots). Keep the shared parent.
        slots = state[1] if isinstance(state, tuple) else state
        self._K, self._c = slots["_K"], slots["_c"]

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

    def _is_rational(self):
        return not any(self._c[1:])

    def _integer_(self, Z=None):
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

    # (iterable, but one entry of a matrix, never a row of coordinates)
    _sb_ring_element = True

    def __iter__(self):
        return iter(self.list())

    def vector(self):
        """Coordinates on the defining generator's power basis, over QQ."""
        return _sa().vector(_sa().QQ, self.list())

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
            return hash(hash_key(self._c[0]))
        if self._K._into_field is not None:
            return hash(self._K.coerce_embedding()(self))
        return _more()._hash(self)

    def __eq__(self, other):
        if type(other) is NumberFieldElement and type(self) is NumberFieldElement and other._K is self._K:
            return self._c == other._c
        if type(other).__name__ == "ndarray" or getattr(type(other), "_no_scalar", False):
            return NotImplemented  # (the array answers for each of its values)
        if type(other).__name__ in ("AlgebraicNumber", "AlgebraicReal") or type(other).__name__ == "Series" and _is_tower_field(other.base_ring()):
            return NotImplemented  # (compared in QQbar, through the field's embedding; without one, unequal; or in the series' ring)
        ideals = _sys.modules.get("_sage_nf_ideal")
        if ideals is not None and isinstance(other, ideals.NumberFieldIdeal):
            return NotImplemented
        if _is_container(other) or _is_nf_polynomial(other):
            return NotImplemented  # let the larger parent compare scalars
        if type(other).__name__ == "PolynomialInexact" or type(other).__name__ == "Polynomial_ff" and _nf_embedded(self._K) and type(other.base_ring()).__name__ == "_AlgebraicField":
            return NotImplemented  # (CC['x'] and QQbar['x'] compare their constants)
        if _is_unit(other):
            return NotImplemented
        if _is_quotient_element(other):
            return NotImplemented  # compare in the extension, or in the quotient ring
        if _is_mpolynomial(other):
            # (a constant polynomial, or a quotient that is one, is its constant)
            if hasattr(other, "numerator") and hasattr(other, "_den"):
                if not other._den.is_one():
                    return NotImplemented
                other = other._num
            if not other.is_constant():
                return False
            other = other.constant_coefficient()
            if type(other).__name__ in ("_RelativeElement", "_TowerElement") or not isinstance(other, NumberFieldElement) and _is_quotient_element(other):
                return NotImplemented  # (compare in the extension)
            if isinstance(other, NumberFieldElement) and other._K is not self._K and other._K != self._K:
                return NotImplemented  # (another field's: the polynomial compares, the same answer in both orders)
        # elements of equal fields compare by coordinates; a nonconstant
        # polynomial is not implicitly a field element. Explicit K(x^2)
        # conversion is allowed, but equality must preserve matching hashes.
        if isinstance(other, NumberFieldElement):
            if other._K is self._K or other._K == self._K:
                return other._c == self._c
            from _sage_order import field_order, operator
            return field_order(self, other, operator.eq)
        from _sage_poly import Polynomial
        if isinstance(other, Polynomial):
            if other.degree() > 0:
                return False
            other = other[0]
        if type(other).__name__ in ("FractionFieldElement", "RealIntervalElement"):
            return NotImplemented  # (N(3) == 3*x/x in Frac(N[x]))
        if other is _sa().I and _nf_embedded(self._K):
            # (the built-in I is an element of its own field, not of SR: b == I is True or False)
            from _sage_ffmat_nf import _i_of
            i = _i_of(self._K)
            return i is not None and self._c == i._c
        if _is_expression(other) or _inexact_number(other):
            from _sage_order import field_order, operator
            return field_order(self, other, operator.eq)
        try:
            o = self._coerce(other)
        except TypeError:
            return False
        return o._c == self._c

    def _cmp_scalar_left(self, scalar):
        return self._K(scalar)._compare(self)

    def _compare(self, other):
        if not isinstance(other, (int, NumberFieldElement, _sa().Rational)):
            raise TypeError("cannot order these elements")
        try:
            other = self._coerce(other)
        except TypeError:
            return _more()._compare_numbers(self, other)
        if self._c[1:] == other._c[1:]:
            # Every embedding preserves rational differences.
            return (self._c[0] > other._c[0]) - (self._c[0] < other._c[0])
        if _cyclo_order(self._K) and not _nf_embedded(self._K):
            raise TypeError("ordering requires a specified cyclotomic embedding")
        if self._K._n == 2:
            from _sage_nfpoly import _element_key
            return _element_key(self._K)(self, other)
        if self._K._real_embedding():
            import _sage_qqbar as q
            diff = self - other
            c = self._K._to_user(diff._c)
            return q._embed_nf(c, self._K._chosen_root())._cmp(0)
        if _nf_embedded(self._K):
            return _more()._algebraic(self)._cmp(_more()._algebraic(other))
        from _sage_nf_embed import _ordered_roots
        from _sage_qqbar import _embed_nf
        root = _ordered_roots(self._K)[0]
        return _embed_nf(self._K._to_user((self - other)._c), root)._cmp(0)

    def __lt__(self, other):
        import operator
        from _sage_order import field_order
        return field_order(self, other, operator.lt)

    def __le__(self, other):
        import operator
        from _sage_order import field_order
        return field_order(self, other, operator.le)

    def __gt__(self, other):
        import operator
        from _sage_order import field_order
        return field_order(self, other, operator.gt)

    def __ge__(self, other):
        import operator
        from _sage_order import field_order
        return field_order(self, other, operator.ge)

    def __ne__(self, other):
        if _is_expression(other):
            from _sage_order import field_order, operator
            return field_order(self, other, operator.ne)
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def _coerce(self, other):
        # K(v) reads coordinates and K(f) evaluates at the generator.
        # Neither is a canonical map for mixed arithmetic.
        from _sage_poly import Polynomial
        if (other is None or isinstance(other, (str, Polynomial)) or _is_container(other)
                or _residue_operand(other) or type(other).__name__ in ("_PolynomialMod", "pAdicCappedRelativeElement")):
            raise TypeError("explicit conversion required")
        if isinstance(other, NumberFieldElement):
            if other._K is not self._K:
                if _cyclo_maps(other._K, self._K):
                    return _more()._cyclo_convert(other, self._K)
                y = _more()._embedded_image(other, self._K)
                if y is not None:
                    return y
                raise TypeError("no coercion between different number fields")
            return other
        if _is_tower_element(other):
            raise TypeError("arithmetic belongs to the extension")
        if _is_polynomial(other) or _is_a(other, _FRACTIONS):
            # (K(f) converts a constant f, but arithmetic with f is in f's ring)
            raise TypeError("cannot coerce %r into %r" % (other, self._K))
        if _is_expression(other) or _is_algebraic(other):
            # (the two meet in SR, AA or QQbar, or nowhere)
            raise TypeError("cannot coerce %r into %r" % (other, self._K))
        if isinstance(other, (list, tuple)):
            # (a list, or a vector, is no element of K in arithmetic, though
            # K(list) converts coefficients: a * vector([1, 0]) was a, and
            # a + [1, 0] was a + 1; the vector's own operation runs instead)
            raise TypeError("cannot coerce %r into %r" % (other, self._K))
        if _is_quotient_element(other):
            # (K(w) converts, but arithmetic is the quotient's or the extension's)
            raise TypeError("cannot coerce %r into %r" % (other, self._K))
        if _over_residues(other):
            raise TypeError("cannot coerce %r into %r" % (other, self._K))
        try:
            return self._K(other)
        except Exception:
            raise TypeError("cannot coerce %r into %r" % (other, self._K))

    def __add__(self, other):
        if type(other) is NumberFieldElement and type(self) is NumberFieldElement and other._K is self._K:
            return NumberFieldElement(self._K, [a + b for a, b in zip(self._c, other._c)])
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "+")
        try:
            o = self._coerce(other)
        except TypeError:
            return _more()._mixed(self, other, "+")
        return type(self)(self._K, [a + b for a, b in zip(self._c, o._c)])

    def __radd__(self, other):
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "+", True)
        return self.__add__(other)

    def __pos__(self):
        return self

    def __neg__(self):
        return type(self)(self._K, [-a for a in self._c])

    def __sub__(self, other):
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "-")
        try:
            o = self._coerce(other)
        except TypeError:
            return _more()._mixed(self, other, "-")
        return type(self)(self._K, [a - b for a, b in zip(self._c, o._c)])

    def __rsub__(self, other):
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "-", True)
        return (-self) + other

    def _gaussian_product(self, other):
        if self._K._uf == (1, 0, 1) and self._K._emb == "1*I" and _sa()._real_kind(other) in ("rr", "rdf"):
            from _sage_rpoly import _field, _info
            double, _, p = _info(other.parent())
            return _field(double, True, p)(*self._c) * other

    def __mul__(self, other):
        z = self._gaussian_product(other)
        if z is not None:
            return z
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "*")
        try:
            o = self._coerce(other)
        except TypeError:
            return _more()._mixed(self, other, "*")
        return type(self)(self._K, _reduce(_polmul(self._c, o._c), self._K._f))

    def __rmul__(self, other):
        z = self._gaussian_product(other)
        if z is not None:
            return z
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "*", True)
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
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "/")
        try:
            o = self._coerce(other)
        except TypeError:
            return _more()._mixed(self, other, "/")
        if other and isinstance(other, NumberFieldElement):
            return self * ~other  # (likewise: other's field may be the smaller)
        return self * ~o

    def __rtruediv__(self, other):
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "/", True)
        # (by coercion, as the other operations: another field's element is
        # refused, though K(x) converts a rational one)
        try:
            o = self._coerce(other)
        except TypeError:
            return _more()._mixed(self, other, "/", True)
        return o * ~self

    def __xor__(self, other):
        # plain Python (sagebrush.sage under CPython): ^ is xor, with the
        # wrong precedence; the Sage preparser (and pyjs) make it a power
        raise RuntimeError("Use ** for exponentiation, not '^', which means xor\nin Python, and has the wrong precedence.")

    def __mod__(self, other):
        return _more()._with_inexact(self, other, "%") if _inexact_number(other) else NotImplemented

    def __rmod__(self, other):
        if _inexact_number(other):
            return _more()._with_inexact(self, other, "%", True)
        # QQ vectors and matrices reduce entries modulo an integer,
        # including an integer represented in a number field.
        mat = _sys.modules.get("_sage_matrix")
        if mat is None or not isinstance(other, (mat.Vector, mat.Matrix)):
            return NotImplemented
        QQ = _sa().QQ
        if other.base_ring() is not QQ:
            return NotImplemented
        n = self._integer_()
        entries = [QQ(c) % n for c in other.list()]
        if isinstance(other, mat.Vector):
            return _sa().vector(QQ, entries)
        return _sa().matrix(QQ, other.nrows(), other.ncols(), entries)

    def __divmod__(self, other):
        # Unlike // and %, divmod converts: power-basis coordinates, or a
        # polynomial read in the generator.
        if _is_tower_element(other) or hasattr(other, "constant_coefficient") and hasattr(other, "monomials"):
            return NotImplemented  # (their __rdivmod__)
        if _residue_operand(other):
            return NotImplemented
        return self / self._K(other), self._K(0)

    def __rdivmod__(self, other):
        if not isinstance(other, int) or isinstance(other, bool):
            return NotImplemented
        return self._K(other) / self, self._K(0)

    def __rpow__(self, b):
        mat = _sys.modules.get("_sage_matrix")
        ff = _sys.modules.get("_sage_ffmat")
        if ((mat is not None and isinstance(b, mat.Vector)) or
                (ff is not None and isinstance(b, ff.FFVector))):
            raise NotImplementedError("vector exponentiation is unavailable")
        return super().__rpow__(b)  # (by the field's embedding)

    def __pow__(self, e):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); a^K(0), K(4)^K(1/2)
            (1, 2)
            sage: a^K(3)  # sagebrush only (Sage: NotImplementedError)
            2*a
        """
        mat = _sys.modules.get("_sage_matrix")
        if getattr(e, "_is_ffmatrix", False) or (mat is not None and isinstance(e, mat.Matrix)):
            if not e.is_square():
                raise TypeError("expected a square matrix")
            if e.base_ring().characteristic():
                return NotImplemented
            raise NotImplementedError("matrix exponents are unavailable")
        if _is_expression(e):
            try:
                e = e._integer_()  # (the power is in the field, as in Sage)
            except TypeError:
                pass
        if isinstance(e, _F) and type(e) is not _F and e.denominator != 1 or _is_expression(e):
            r = _more()._power(self, e)
            if r is not None:
                return r
        if isinstance(e, NumberFieldElement):
            if e._is_rational():
                t = _F(e._c[0])
                if t.denominator != 1 and e._K is not self._K:
                    # (in the field where the two meet, as a sum; a TypeError where there is none)
                    self = self + e._K(0)
                if (t.denominator == 2 and self._is_rational() and self._c[0] < 0 and not _nf_embedded(self._K)
                        and _more()._rational_root(-_F(self._c[0])) is not None):
                    # (I times a rational number has no place in a field without an embedding, as Sage)
                    raise TypeError("No compatible natural embeddings found for %s and the field of I" % (self._K,))
                return self ** _sa().QQ(e._c[0])
            if not (_nf_embedded(self._K) and _nf_embedded(e._K)):
                raise TypeError("an embedding into RR or CC must be specified")
            return _sa().SR(self._K(self)) ** _sa().SR(e._K(e))
        if type(e) is not int:
            if type(e) is _F or isinstance(e, str):
                raise TypeError("no common canonical parent for objects with parents: '%r' and '%s'" % (self._K, type(e)))
            if _inexact_number(e):
                from _sage_nf_numeric import power
                return power(self, e)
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

    def charpoly(self, var="x", algorithm=None):
        """The characteristic polynomial.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: (1 + a).charpoly()
            x^2 - 2*x - 1
        """
        # In absolute degree other than two Sage returns None on an
        # unrecognized algorithm. Quadratic elements ignore the argument.
        if self._K._n != 2 and algorithm not in (None, "pari", "sage"):
            return None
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

    def minpoly(self, var="x", algorithm=None):
        """The minimal polynomial.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^4 - 2)
            sage: (a^2).minpoly(), K(3).minpoly()
            (x^2 - 2, x - 3)
        """
        if self._K._n != 2 and algorithm not in (None, "pari", "sage"):
            raise AttributeError("no characteristic polynomial for this algorithm")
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

    def complex_embeddings(self, prec=53):
        """Images of this element under the complex embeddings of its field."""
        return [s(self) for s in self._K.embeddings(_sa().ComplexField(prec))]

    def n(self, prec=None, digits=None, algorithm=None):
        """Approximate this element in its specified embedding.

        A rational element needs no embedding, in a field or in an order.

        EXAMPLES::

            sage: K.<a> = NumberField(polygen(QQ)^2 + 5); O = K.maximal_order()
            sage: O(-3).n(80), O(0).n()  # sagebrush only (Sage: RecursionError)
            (-3.0000000000000000000000, 0.000000000000000)
            sage: O(a).n(80)  # sagebrush only (Sage: RecursionError)
            Traceback (most recent call last):
            ...
            TypeError: a numerical image requires a specified embedding
        """
        from _sage_nf_embed import _numerical_approx
        return _numerical_approx(self, prec, digits, algorithm)

    numerical_approx = N = n

    def __abs__(self):
        """The exact absolute value in a real quadratic field or at a chosen
        real embedding. In an imaginary quadratic field, take the square
        root of the norm in the corresponding real field. Else use the
        numerical absolute value.

        EXAMPLES::

            sage: K.<r> = QuadraticField(2, embedding=-1.4)
            sage: v = K.maximal_order()(r + 1); abs(v), abs(v).parent() is v.parent()
            (-r - 1, True)
            sage: L.<a> = QuadraticField(-5); abs(a), abs(1 - a)
            (sqrt5, sqrt(6))
            sage: x = polygen(QQ, 'x'); M.<b> = NumberField(x^2 + 5); abs(b), abs(b).parent()
            (sqrt5, Number Field in sqrt5 with defining polynomial x^2 - 5)
            sage: N.<c> = NumberField(x^2 + 4); abs(N(2)), abs(c + 1)  # sagebrush only (Sage: ValueError)
            (2, sqrt(5))
        """
        K = self._K
        if K._n == 2 and K._f[1] ** 2 < 4 * K._f[0]:
            # Q(sqrt(-d)) has the same positive radicand d for every
            # choice of generator. An order uses the positive embedding.
            d = _sa().squarefree_part(4 * K._f[0] - K._f[1] ** 2)
            embedded = _nf_embedded(K) or self.parent() is not K
            if d == 1:
                return _sa().QQ(self.norm()).sqrt()
            # Both embeddings give the same value, so none has to be chosen:
            # a root outside Q(sqrt(d)) is the exact positive radical.
            N = _sa().QQ(self.norm())
            if not embedded and not (N.is_square() or (N * d).is_square()):
                raise ValueError("the norm has no square root in this real quadratic field")
            F = QuadraticField(d, "sqrt%s" % d, embedding=embedded)
            return F(N).sqrt()
        if K._n == 2 or K._real_embedding():
            return -self if self._compare(0) < 0 else self
        return self.abs(prec=53)

    def _totally_real(self):
        if not any(self._c[1:]):
            return True
        f, _ = _monic_model(self.minpoly().list())
        return _nf().nf_data(f)["r2"] == 0

    def galois_conjugates(self, K):
        """The distinct roots of the minimal polynomial that lie in K."""
        f = self.minpoly()
        if isinstance(K, NumberField_absolute):
            return K["t"](f.list()).roots(multiplicities=False)
        if K is _sa().QQ:
            return [-f[0]] if f.degree() == 1 else []
        if K is _sa().QQbar or K is _sa().AA:
            import _sage_qqbar as q
            roots = q._roots_of(q._primitive(f.list()))
            return [K(z) for z in roots if K is q.QQbar or z._is_real()]
        raise NotImplementedError("conjugates in this target field are unavailable")

    absolute_minpoly = minpoly
    absolute_charpoly = charpoly

    def polynomial(self, var="x"):
        return _sa().QQ[var](self.list())

    lift = polynomial

    def norm(self, K=None):
        """The norm to QQ or to the field itself.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: (1 + a).norm()
            6
        """
        if K is self._K:
            return self
        if K is not None and K is not _sa().QQ:
            raise NotImplementedError("norm to an intermediate field is unavailable")
        m = self._matrix_rows()
        return _q(_det(m))

    def conjugate(self):
        """Complex conjugation fixes a totally real field.

        EXAMPLES::

            sage: K.<j> = QuadraticField(-2)
            sage: (j + 2).conjugate()
            -j + 2
            sage: h = QuadraticField(3, 'h').gen()
            sage: h.conjugate() == h
            True
            sage: z = CyclotomicField(5).gen()
            sage: z.conjugate() * z
            1
        """
        K = self._K
        if not any(self._c[1:]):
            return K(self)  # (a rational number, in any field)
        if _cyclo_order(K) is not None:
            # Complex conjugation sends a root of unity to its inverse.
            z = K.gen() ** (_cyclo_order(K) - 1)
            value = K(0)
            for c in reversed(self._c):
                value = value*z + c
            return value
        if K.degree() == 2:
            if K._f[1]**2 > 4*K._f[0]:
                return K(self)
        elif K.is_totally_real():
            return self
        elif K.signature()[0]:
            raise ValueError("Complex conjugation is only well-defined for fields contained in CM fields.")
        else:
            raise NotImplementedError("conjugate requires a quadratic number field")
        return self._K(self.trace()) - self

    def absolute_norm(self):
        """The norm to QQ."""
        return self.norm()

    relative_norm = absolute_norm

    def trace(self, K=_NO_BASE):
        """The trace to QQ.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: (1 + a).trace()
            2
        """
        if K is not _NO_BASE:
            if self._K._n == 2:
                raise TypeError("quadratic trace takes no arguments")
            if K is self._K:
                return self
            if K is not None and K is not _sa().QQ:
                raise NotImplementedError("trace to an intermediate field is unavailable")
        m = self._matrix_rows()
        return _q(sum(m[i][i] for i in range(len(m))))

    def valuation(self, P):
        """The normalized valuation at a prime ideal P of the field, or at an
        element that generates one.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 5)
            sage: (a/2).valuation(K.prime_above(2)), K(50).valuation(a)
            (-2, 4)
            sage: K(1/2).valuation(2)
            Traceback (most recent call last):
            ...
            TypeError: P must be an ideal
        """
        from _sage_nf_ideal import NumberFieldIdeal
        if not isinstance(P, (NumberFieldIdeal, NumberFieldElement)):
            # (an integer too: the prime 2 need not generate a prime ideal)
            raise TypeError("P must be an ideal")
        if P._K != self._K:
            raise ValueError("P must be an ideal in the same number field")
        return self._K.ideal(self).valuation(P)

    def support(self):
        """The prime ideals at which the valuation of a nonzero element isn't 0, those of its denominator too.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 + 6)
            sage: (a/5).support()
            [Fractional ideal (2, a), Fractional ideal (3, a), Fractional ideal (5, a + 2), Fractional ideal (5, a + 3)]
            sage: K(0).support()
            Traceback (most recent call last):
            ...
            ArithmeticError: Support of 0 is not defined.
        """
        if not self:
            raise ArithmeticError("Support of 0 is not defined.")
        return self._K.ideal(self).prime_factors()

    def multiplicative_order(self):
        """The order of a root of unity, and +Infinity for any other element
        (0 included, as in Sage).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^6 - 3*x^3 + 3)
            sage: (2 - a^3).multiplicative_order(), K(-1).multiplicative_order(), a.multiplicative_order()
            (6, 2, +Infinity)
        """
        K = self._K
        if self == 1:
            return _sa().Integer(1)
        if self == -1:
            return _sa().Integer(2)
        # A root of unity is integral of norm +-1 and its order divides the
        # number of roots of unity w (the group they form is cyclic of order w).
        if not self or not self.is_integral() or abs(self.norm()) != 1:
            return _sa().infinity
        from _sage_modular import _lcm, _factor
        n = getattr(K, "_cyclotomic_order", None)
        w = _lcm(n, 2) if n else int(K.number_of_roots_of_unity())
        if self ** w != 1:
            return _sa().infinity
        for p, _ in _factor(w):
            while w % p == 0 and self ** (w // p) == 1:
                w //= p
        return _sa().Integer(w)

    def __floor__(self):
        return self.floor()

    def __ceil__(self):
        return self.ceil()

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


def _named_field(K, latex_name, embedding, kwds):
    # rewritten from public sources: Sage 10.10 printed answers
    if kwds.get("structure") is not None:
        raise NotImplementedError("use change_names to specify a name change")
    primes = kwds.get("maximize_at_primes")
    K._options = (kwds.get("assume_disc_small", False), None if primes is None else tuple(primes))
    if latex_name is not None:
        from _sage_poly import _latex_variable_name
        if not isinstance(latex_name, str):
            raise TypeError("expected a LaTeX name")
        if latex_name != _latex_variable_name(K._name):
            K._latex = latex_name
    if embedding is not None:
        from _sage_nf_embed import _set_embedding
        _set_embedding(K, embedding)
        # Keep the declared exact target alongside the certified root index.
        if _is_algebraic(embedding) and embedding == K._chosen_root():
            K._embedding_key = (type(embedding).__name__, K._embedding_key[1])
        elif (K._n == 1 and isinstance(embedding, (int, _F))
              and _F(embedding) * K._uf[1] == -K._uf[0]):
            K._embedding_key = ("rational", 0)
    return _unique(K)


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
        sage: NumberField([x^2 - 2, x^2 - 3], 'a')
        Number Field in a0 with defining polynomial x^2 - 2 over its base field

    A polynomial over a number field K defines an extension of K::

        sage: K.<a> = QuadraticField(2); y = polygen(K, 'y')
        sage: L.<b> = NumberField(y^2 - 3); L, L.absolute_degree(), b.norm()
        (Number Field in b with defining polynomial y^2 - 3 over its base field, 4, 9)
        sage: NumberField(y^2 - a, 'c').absolute_degree(), NumberField([x^2 - 5, y^2 - 3], 'c, d').absolute_degree()
        (4, 8)
        sage: NumberField(y^2 - 2, 'b')
        Traceback (most recent call last):
        ...
        ValueError: defining polynomial (y^2 - 2) must be irreducible

    With embedding=z the generator stands for the root nearest to the number z (among the real roots for a z
    of a real field; an expression z must be a root), so its elements have numerical values, an order (of real
    numbers) and coerce into RR or CC::

        sage: K.<c> = NumberField(x^3 - 2, embedding=1.2); K, RR(c), c^2 > 3/2
        (Number Field in c with defining polynomial x^3 - 2 with c = 1.259921049894873?, 1.25992104989487, True)
        sage: L.<c> = NumberField(x^3 - 2, embedding=CC(-1, -1)); c.n(), c + 1.5
        (-0.629960524947437 - 1.09112363597172*I, 0.870039475052563 - 1.09112363597172*I)
        sage: NumberField(x^2 + x + 1, 'c', embedding=1)
        Traceback (most recent call last):
        ...
        ValueError: no real root for this embedding
        sage: NumberField(x^2 - 2, 'c', embedding=SR(1))
        Traceback (most recent call last):
        ...
        ValueError: 1 is not a root of x^2 - 2
    """
    _check_keywords(kwds)
    if isinstance(polynomial, (list, tuple)):
        from _sage_nf_relative import _tower
        return _tower(polynomial, name if names is None else names, kwds.get("embedding"))
    mpoly = _sys.modules.get("_sage_mpoly")
    if mpoly is not None and isinstance(polynomial, mpoly.MPolynomial):
        raise ValueError("var must be one of the generators of the parent polynomial ring")
    name = _generator_name(name, names)
    base = _coefficient_ring(polynomial)
    if base is not None:
        return _extension_field(base, polynomial, name, kwds)
    if not kwds:
        from _sage_poly import Polynomial
        if isinstance(polynomial, Polynomial):
            key = _field_identity(tuple(polynomial.list()), polynomial.variable_name(), name)
            known = _FIELDS.get(("NumberField_absolute", key))
            if known is not None:
                return known
    K = NumberField_absolute(polynomial, name)
    return _named_field(K, kwds.get("latex_name"), kwds.get("embedding"), kwds)


def _extension_field(base, f, name, kwds):
    """The field defined by the polynomial f over base, a number field or an order of one."""
    if getattr(base, "_K", None) is not None and hasattr(base, "number_field"):
        base = base.number_field()
    if not isinstance(base, NumberField_absolute) and not _is_tower_field(base):
        raise TypeError("polynomial must be defined over rational field")
    if f.degree() < 1:
        raise ValueError("the defining polynomial must have degree at least 1")
    # (Sage drops both keywords without a word: the field would not be the one asked for)
    if kwds.get("embedding") is not None:
        raise NotImplementedError("embedding the generator of a relative field")
    if kwds.get("latex_name") is not None:
        raise NotImplementedError("a LaTeX name for the generator of a relative field")
    return base.extension(f, name)


def _check_keywords(kwds):
    """A TypeError for a keyword that NumberField does not have (embeding=1 chose no root, without a word)."""
    for k in kwds:
        if k not in ("embedding", "latex_name", "latex_names", "check", "assume_disc_small", "maximize_at_primes", "structure", "implementation"):
            raise TypeError("NumberField() got an unexpected keyword argument %r" % k)


# one field per (defining polynomial, its variable, name, embedding), as in Sage: two calls
# with the same data give the same object, so their ideals, elements and
# coercions agree (equal but distinct fields refused K(L.gen()): R2-NFD-F3)
_FIELDS = {}


def _field_identity(coeffs, var, name, latex=None, emb=None, embedding_key=None, order=None,
                    options=NumberField_absolute._options, into_field=None, source=None):
    return coeffs, var, name, latex, emb, embedding_key, order, options, into_field, source


def _restore_field(coeffs, var, name, latex, emb, embedding_key, order, options=None, into_field=None):
    if options is None and order is not None and emb is None:
        emb = True
    K = NumberField_absolute(coeffs, name, emb)
    K._var, K._latex, K._embedding_key = var, latex, embedding_key
    if options is not None:
        K._options = options
    K._into_field = into_field
    if order is not None:
        K._cyclotomic_order = order
    return _unique(K)


def _unique(K):
    key = (type(K).__name__, K._field_key())
    old = _FIELDS.get(key)
    if old is not None:
        return old
    _FIELDS[key] = K
    return K


def QuadraticField(D, name="a", names=None, embedding=True, **kwds):
    """K.<a> = QuadraticField(D): Q(sqrt(D)), printed with Sage's embedding: a is the positive square root, or
    the positive one of -D times I; with embedding=z the root nearest to the number z; with embedding=None a
    has no value.

    EXAMPLES::

        sage: K.<a> = QuadraticField(-5); K
        Number Field in a with defining polynomial x^2 + 5 with a = 2.236067977499790?*I
        sage: a^2, K.class_number()
        (-5, 2)
        sage: QuadraticField(-1, 'b')
        Number Field in b with defining polynomial x^2 + 1 with b = 1*I
        sage: K.<a> = QuadraticField(5, embedding=-2); K, a < 0, RR(a)
        (Number Field in a with defining polynomial x^2 - 5 with a = -2.236067977499790?, True, -2.23606797749979)
        sage: QuadraticField(5, embedding=None)
        Number Field in a with defining polynomial x^2 - 5
        sage: QuadraticField(5/2).gen()^2
        5/2
    """
    _check_keywords(kwds)
    name = _generator_name(name, names)
    if isinstance(D, str):
        raise TypeError("expected a rational radicand")
    D = _real_to_q(D)
    import math
    m = D.numerator * D.denominator
    if m >= 0 and math.isqrt(m)**2 == m:
        raise ValueError("D must not be a square")
    K = NumberField_absolute([-D, 0, 1], name)
    if embedding is True:
        if D.denominator == 1:
            r = math.isqrt(abs(m))
            root = str(r) if r * r == abs(m) else _interval_repr_sqrt(abs(m))
            K._emb = root if m > 0 else root + "*I"
        else:
            K._emb = str(K._algebraic_roots()[-1])
        K._embedding_key = ("complex" if m < 0 else "real", 1)
        embedding = None
    elif embedding is False:
        embedding = None
    latex = kwds.get("latex_name")
    if latex is None:
        latex = r"\sqrt{%s}" % _q(D)
    return _named_field(K, latex, embedding, kwds)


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


def _cyclo_order(K):
    """n for Sage's CyclotomicField(n), else None (Magma mode's cyclotomic fields, a subclass, have
    their own rules)."""
    return getattr(K, "_cyclotomic_order", None) if type(K) is NumberField_absolute else None


def _cyclo_maps(S, K):
    """Whether Sage's cyclotomic field S maps into the cyclotomic field K: Q(zeta_m) into Q(zeta_n) when
    zeta_m is in it, m | n for even orders (Q(zeta_n) is Q(zeta_2n) for an odd n), so Q(zeta_3) into
    Q(zeta_6) and back (audit B1356)."""
    m, n = _cyclo_order(S), _cyclo_order(K)
    if not (m and n):
        return False
    if S is K:
        return True
    if not (_nf_embedded(S) and _nf_embedded(K)) or (2 * n if n % 2 else n) % m:
        return False
    # A numerical place accepts an exact one. The reverse need not
    # be a canonical map, even when explicit conversion succeeds.
    if K._embedding_key is None or len(K._embedding_key) == 2:
        return True
    if S._embedding_key is None or len(S._embedding_key) == 2:
        return False
    source, target = S._embedding_key[2], K._embedding_key[2]
    return target == source or target == "QQbar" or (source != "QQbar" and target.has_coerce_map_from(source))


def _cyclo_power(K):
    """The unit j modulo n for which the chosen generator is exp(2 pi i j/n)."""
    if not _nf_embedded(K):
        raise TypeError("a cyclotomic embedding is required")
    if K._embedding_key is None or K._n == 1:
        return 1
    phase = K._chosen_root()._gen.phase
    if phase is None or phase.denominator != K._cyclotomic_order:
        raise ArithmeticError("cannot certify the exponent of this primitive root")
    return phase.numerator % phase.denominator


def CyclotomicField(n=0, name=None, names=None, embedding=True):
    """The cyclotomic field Q(zeta_n).

    With no keyword the generator has image exp(2*pi*I/n). With
    embedding=None the field has no specified image. A supplied complex
    number selects the nearest primitive root.

    EXAMPLES::

        sage: K.<z> = CyclotomicField(5); K
        Cyclotomic Field of order 5 and degree 4
        sage: z^5, K.degree(), K.discriminant()
        (1, 4, 125)

    Q(zeta_m) maps into Q(zeta_n) when zeta_m lies in it, as in Sage, and
    elements of different cyclotomic fields compare through that map. Known
    difference from Sage, under the correctness-over-bug-compatibility rule
    (#9716): equal elements of different cyclotomic fields hash alike here,
    so a set holds one of them. Sage's zeta9^3 == zeta3 is True but their
    hashes differ, so a Sage set holds both:

        sage: A.<z3> = CyclotomicField(3); B.<z6> = CyclotomicField(6); D.<z9> = CyclotomicField(9)
        sage: B.coerce(z3), z6^2 == z3, z9^3 == z3
        (z6 - 1, True, True)
        sage: len({z9^3, z3})  # sagebrush only
        1
        sage: A(z9^3), CyclotomicField(5, 'zeta').gen()
        (z3, zeta)
    """
    # (Sage's conversion: a TypeError for an order that is not an integer, as 7/2 or 3.5; and its
    # refusal of a negative one)
    n = int(_sa().ZZ(n))
    if n < 0:
        raise ValueError("n (=%s) must be a positive integer" % n)
    if n == 0:
        raise NotImplementedError("CyclotomicField(0), Sage's universal cyclotomic field, is not available in sagebrush yet")
    name = "zeta%d" % n if name is None and names is None else _generator_name(name, names)
    # (Phi_n is irreducible: not factored)
    K = NumberField_absolute(_cyclotomic(n), name, irreducible=True)
    K._cyclotomic_order = n
    if embedding is True:
        K._emb = True  # standard primitive root, evaluated only on demand
    elif embedding is not None:
        from _sage_nf_embed import _set_embedding
        if type(embedding) is complex:
            raise AttributeError("a complex embedding must have a parent")
        if getattr(embedding, "_gaussian", False):
            embedding = embedding._gaussian_value()
        _set_embedding(K, embedding)
        if isinstance(embedding, NumberFieldElement) or _is_algebraic(embedding):
            if K._chosen_root() == _sa().QQbar(embedding):
                K._embedding_key += ("QQbar" if _is_algebraic(embedding) else embedding.parent(),)
    return _unique(K)


def _prime_divisors(m):
    """The primes dividing m > 0, increasing, by trial division (m is a cyclotomic field's order)."""
    ps, k, p = [], m, 2
    while p * p <= k:
        if k % p == 0:
            ps.append(p)
            while k % p == 0:
                k //= p
        p += 1
    if k > 1:
        ps.append(k)
    return ps


def _cyclotomic_coordinates(x):
    """Coefficients in a root-of-unity basis at the smallest conductor.

    In each prime-power factor omit one exponent from each p-term
    relation. Use the centered omitted interval at odd primes and
    the upper half at 2. CRT keeps the reductions independent.
    """
    if not any(x._c[1:]):
        return (x._c[0],)
    n = x._K._cyclotomic_order
    c = [0] * n
    power = _cyclo_power(x._K) if _nf_embedded(x._K) else 1
    for k, a in enumerate(x._c):
        c[k * power % n] = a
    primes = _prime_divisors(n)
    for p in primes:
        q = p
        while n % (p*q) == 0:
            q *= p
        step = n//p
        unit = pow(n//q, -1, q)
        for i in range(n):
            r = i*unit % q
            omit = r >= q//2 if p == 2 else min(r, q-r) <= (q//p)//2
            if omit and c[i]:
                a = c[i]
                for j in range(i % step, n, step):
                    c[j] -= a

    # For p^2 | n the smaller field uses just the multiples of p.
    # For p exactly dividing n, all p-1 nonzero residues must have
    # equal coefficients. Their roots sum to minus the omitted one.
    for p in primes:
        while n % p == 0:
            m = n//p
            if m % p == 0:
                if any(a for i, a in enumerate(c) if i % p):
                    break
                c = c[::p]
            elif p == 2:
                c = c[::2]
            else:
                if any(c[(i*p+j*m)%n] != c[(i*p+m)%n] for i in range(m) for j in range(2,p)):
                    break
                c = [-c[(i*p+m)%n] for i in range(m)]
            n = m
    return tuple(c)


def _cyclotomic_disc(n):
    """The discriminant of Q(zeta_n), by its closed form: for m = n (or n/2 when n is 2 mod 4,
    the same field) and phi = phi(m), (-1)^(phi/2) * m^phi / prod_{p | m} p^(phi/(p-1));
    1 when phi is 1 (Washington, Introduction to Cyclotomic Fields, Proposition 2.7)."""
    m = n // 2 if n % 4 == 2 else n
    ps = _prime_divisors(m)
    phi = m
    for p in ps:
        phi = phi // p * (p - 1)
    if phi == 1:
        return 1
    d = m ** phi
    for p in ps:
        d //= p ** (phi // (p - 1))
    return -d if (phi // 2) % 2 else d


_CYCLOTOMIC = {}  # (the last few cyclotomic polynomials: mixed arithmetic reduces by them)


def _cyclotomic(n):
    """Phi_n, integer coefficients constant first: the product of (1 - x^(n/m))^mu(m) over the squarefree
    m | n, as power series to its degree (Phi_1 is x - 1), a pass over the coefficients each."""
    if n == 1:
        return [-1, 1]
    f = _CYCLOTOMIC.get(n)
    if f is not None:
        return f
    from _sage_poly import _admit_terms
    _admit_terms(n + 1, "Forming a cyclotomic polynomial")
    ps = _prime_divisors(n)
    d = n
    for p in ps:
        d = d // p * (p - 1)
    f = [1] + [0] * d
    ms = [(1, 1)]
    for p in ps:
        ms += [(m * p, -mu) for m, mu in ms]
    for m, mu in ms:
        e = n // m
        if mu > 0:
            for i in range(d, e - 1, -1):
                f[i] -= f[i - e]
        else:
            for i in range(e, d + 1):
                f[i] += f[i - e]
    if len(_CYCLOTOMIC) >= 16:
        _CYCLOTOMIC.clear()
    _CYCLOTOMIC[n] = f
    return f


def _gcd_int(a, b):
    while b:
        a, b = b, a % b
    return abs(a)


# Star imports still expose the original classes, including the quotient types.
__all__ = ["ClassGroup", "CyclotomicField", "IdealFactorization", "NumberField",
           "NumberFieldElement", "NumberFieldIdeal", "NumberField_absolute", "Order",
           "PrimeIdeal", "QuadraticField", "QuotientElement", "QuotientRing_", "UnitGroup"]


def __getattr__(name):
    """Resolve existing imports and pickle paths without preloading the classes."""
    if name in ("Order", "NumberFieldIdeal", "PrimeIdeal", "_ResidueField", "IdealFactorization"):
        import _sage_nf_ideal
        return getattr(_sage_nf_ideal, name)
    if name in ("_AbelianElement", "_AbelianGroup", "_IdealClass", "ClassGroup", "_UnitElement",
                "UnitGroup", "_SUnitGroup"):
        import _sage_nf_classgroup
        return getattr(_sage_nf_classgroup, name)
    if name in ("_TowerField", "_TowerElement", "_FieldMap", "_Embedding",
                "_MapList", "_NumberFieldHomset", "QuotientRing_", "QuotientElement"):
        import _sage_nf_relative
        return getattr(_sage_nf_relative, name)
    if name == "_FieldEmbedding":
        import _sage_nf_embed
        return getattr(_sage_nf_embed, name)
    raise AttributeError("module '_sage_nf' has no attribute '%s'" % name)
