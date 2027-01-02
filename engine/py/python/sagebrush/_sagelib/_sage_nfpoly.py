"""Univariate polynomials over number fields, as in Sage: K['x'],
R.<y> = K[], PolynomialRing(K, 'y'); arithmetic, evaluation, gcd, roots and
factorization, printed as Sage prints them.

Factoring and gcds run in the engine (engine/poly/src/nf.rs): gcds over K
multimodularly, verified exactly; the square-free decomposition (Yun); and
Trager's norm method for the factors (Cohen, A Course in Computational
Algebraic Number Theory, GTM 138, section 3.6, Algorithm 3.6.4), checked by
multiplying back.  Sage served only as a black-box oracle (for the printing
and for the order of the factors).

The factors are listed as Sage lists them: by degree, then exponent, then
coefficients from the top, compared as Sage compares elements of the
field: numerically for a real quadratic field (at the larger root of its
defining polynomial, the embedding QuadraticField uses), by real and then
imaginary part for an imaginary quadratic field (the root in the upper
half-plane), and otherwise by the degree of the coordinate polynomial and
its coordinates from the top (which is what Sage's factoring backend
returns).  All of these are on Sage's model of the field, whose root is the
field's model's negated when the defining polynomial's leading coefficient
is negative (_element_key).
"""

from fractions import Fraction as _F
from _parents import polynomial_member as _member
from _parents import FactorizationOrder as _FactorizationOrder
from functools import cmp_to_key as _cmp_to_key
import sys as _sys
import _parents


def _inexact_polynomial(x):
    """Whether x is a polynomial over RR, CC, ... (_sage_rpoly, loaded on demand)."""
    m = _sys.modules.get("_sage_rpoly")
    return m is not None and m.is_inexact_polynomial(x)


def _sa():
    import sage_all
    return sage_all


def _call(name, **kw):
    from _sagebrush_lib._engine import call
    return call(name, **kw)


def _nfe():
    import _sage_nf
    return _sage_nf.NumberFieldElement


def is_number_field(base):
    """Whether base is a number field (an absolute one: what K[x] supports).

    EXAMPLES::

        sage: from _sage_nfpoly import is_number_field  # sagebrush only
        sage: x = polygen(QQ, 'x')
        sage: is_number_field(NumberField(x^2 - 5, 'a')), is_number_field(QQ)  # sagebrush only
        (True, False)
    """
    import _sage_nf
    return isinstance(base, _sage_nf.NumberField_absolute)


_RINGS = {}


def PolynomialRing_nf(K, name="x", sparse=False):
    """The univariate polynomial ring over the number field K (what
    PolynomialRing(K, name) and K[name] return).

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 - 5)
        sage: PolynomialRing(K, 'y')  # indirect doctest
        Univariate Polynomial Ring in y over Number Field in a with defining polynomial x^2 - 5
    """
    key = (K, name, sparse)
    if key not in _RINGS:
        _RINGS[key] = PolynomialRing_nf_(K, name, sparse)
    return _RINGS[key]


class PolynomialRing_nf_:
    """Univariate polynomials over a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 - 5)
        sage: R.<y> = K[]; R
        Univariate Polynomial Ring in y over Number Field in a with defining polynomial x^2 - 5
    """

    def __init__(self, K, name, sparse=False):
        self._base = K
        self._name = name
        self._sparse = sparse

    def is_sparse(self):
        """Whether this parent was requested as sparse.

        EXAMPLES::

            sage: PolynomialRing(QuadraticField(2), 'v', sparse=True).is_sparse()
            True
        """
        return self._sparse

    def __repr__(self):
        prefix = "Sparse " if self._sparse else ""
        return "%sUnivariate Polynomial Ring in %s over %r" % (prefix, self._name, self._base)

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: latex(NumberField(x^2 - 5, 'a')['y']), latex(QuadraticField(2, 'b')['t'])
            (\\Bold{Q}[a]/(a^{2} - 5)[y], \\Bold{Q}(\\sqrt{2})[t])
        """
        from _sage_poly import _latex_variable_name
        return "%s[%s]" % (self._base._latex_(), _latex_variable_name(self._name))

    def __eq__(self, other):
        return (isinstance(other, PolynomialRing_nf_) and other._base == self._base
                and other._name == self._name and other._sparse == self._sparse)

    def __hash__(self):
        return hash((self._name, self._base, self._sparse))

    def zero(self):
        """The polynomial 0.

        EXAMPLES::

            sage: P = QuadraticField(2)['t']; P.zero(), P.one()
            (0, 1)
        """
        return self(0)

    def one(self):
        """The polynomial 1."""
        return self(1)

    def base_ring(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['y'].base_ring()
            Number Field in a with defining polynomial x^2 - 5
        """
        return self._base

    def change_ring(self, R):
        """The polynomial ring over R in the same variable.

        EXAMPLES::

            sage: QuadraticField(2, 'a')['t'].change_ring(CC)
            Univariate Polynomial Ring in t over Complex Field with 53 bits of precision
        """
        return _sa().PolynomialRing(R, self._name)

    base = base_ring

    def lagrange_polynomial(self, points, algorithm="divided_difference", previous_row=None):
        """The polynomial of degree less than n through n points ((x, y)
        pairs), by divided differences; algorithm='neville' gives Neville's
        last row instead (continuing previous_row).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R = K['x']
            sage: R.lagrange_polynomial([(0, 1), (1, 2)]), R.lagrange_polynomial([(a, 1), (1, 2)])
            (x + 1, (-a - 1)*x + a + 3)
            sage: R.lagrange_polynomial([(0, 1), (0, 2)])
            Traceback (most recent call last):
            ...
            ZeroDivisionError: number field element division by zero
        """
        from _sage_polyops import _lagrange
        return _lagrange(self, points, algorithm, previous_row, "number field element division by zero",
                         lambda y: "impossible inverse in gdiv: 0")

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['y'].characteristic()
            0
        """
        return _sa().Integer(0)

    def variable_name(self):
        """The name of the variable.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].variable_name()
            't'
        """
        return self._name

    def variable_names(self):
        """(name,).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].variable_names()
            ('t',)
        """
        return (self._name,)

    def gen(self, i=0):
        """The variable.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].gen()
            t
        """
        if i != 0:
            raise IndexError("generator n not defined")
        return Polynomial_nf(self, [0, 1])

    def gens(self):
        """(variable,).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].gens()
            (t,)
        """
        return (self.gen(),)

    def _first_ngens(self, k):
        return self.gens()[:k]

    def ngens(self):
        """1.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].ngens()
            1
        """
        return 1

    def is_field(self, proof=True):
        """False.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].is_field()
            False
        """
        return False

    def is_finite(self):
        """False.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['t'].is_finite()
            False
        """
        return False

    def __call__(self, x=0):
        """Convert a list of coefficients (constant first), an element of
        the field, a number or a polynomial (by its coefficients).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]
            sage: R([1, a, 2]), R(a + 1), R(x^2 - 3), R('y^2 + a')
            (2*y^2 + a*y + 1, a + 1, y^2 - 3, y^2 + a)

        A symbolic expression converts when its variable is the ring's::

            sage: w = SR.var('w'); R(SR.var('y')^2 + 1/2)
            y^2 + 1/2
            sage: R(w)  # sagebrush only (Sage: NotImplementedError: symbol)
            Traceback (most recent call last):
            ...
            NotImplementedError: w is not a variable of Univariate Polynomial Ring in y over Number Field in a with defining polynomial x^2 - 5
        """
        if isinstance(x, dict):
            from _sage_poly import _dict_coeffs
            return Polynomial_nf(self, _dict_coeffs(self._base, x, indexed=True))
        if isinstance(x, Polynomial_nf):
            if x._ring is self:
                return x
            return Polynomial_nf(self, x._c)
        if type(x).__name__ == "Series":
            from _sage_poly import _series_list
            return self(_series_list(x, self))
        if type(x).__name__ in ("Vector", "FFVector"):
            # (the coordinates of a constant, as Sage: they were the polynomial's coefficients)
            return Polynomial_nf(self, [self._base(x)])
        if isinstance(x, (list, tuple, range)):
            from _sage_poly import _coefficients
            return Polynomial_nf(self, _coefficients(self._base, x))
        if isinstance(x, str):
            # (integer literals are field elements, so that '1/10' is exact,
            # not a float; the ring's variable wins over the field's
            # generator when they share a name, as in Sage)
            import _sage_ff
            K = self._base
            return self(_sage_ff._eval_str(x, self._name, self.gen(), K, {K._name: K.gen()}, decimals="exact", implied=True))
        from _sage_poly import _symbolic_poly
        p = _symbolic_poly(x, self)
        if p is not None:
            return p
        if type(x).__name__ == "MPolynomial":
            from _sage_poly import _dict_coeffs, _mpoly_coeffs
            return Polynomial_nf(self, _dict_coeffs(self._base, _mpoly_coeffs(x, self._name), indexed=True))
        if type(x).__name__ == "FractionFieldElement" and (type(x._num).__name__ != "Polynomial_nf" or x._num._ring._base is self._base):
            import _sage_frac
            return _sage_frac._fraction_polynomial(self, x)
        if hasattr(x, "list") and hasattr(x, "degree") and not isinstance(x, _nfe()):
            return Polynomial_nf(self, x.list())
        return self([x])

    def __iter__(self):
        raise NotImplementedError("object does not support iteration")

    def __contains__(self, x):
        """Whether x equals an element of the ring.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); R.<y> = K[]
            sage: a in R, 1/2 in R, y^2 in R, QQ['z'].gen() in R, "y" in R
            (True, True, True, False, False)
            sage: K.<a> = NumberField(polygen(QQ, 'x')^2 - 5); R = K['x']
            sage: QQ['x'].gen() in R, QQ['y'].gen() in R, a in R, QQ['x']['y'].gen() in R, 1/R.gen() in R, K['x,y'].gen() + a in R
            (True, False, True, False, False, True)
        """
        return _member(self, x)

    def is_integral_domain(self, proof=None):
        """A polynomial ring over a number field is a domain.

        EXAMPLES::

            sage: QuadraticField(2, 'a')['s'].is_integral_domain()
            True
        """
        return True

    def fraction_field(self):
        from _sage_frac import FractionField_
        return FractionField_(self)

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: QuadraticField(5)['z'][['y']].base_ring()
            Univariate Polynomial Ring in z over Number Field in a with defining polynomial x^2 - 5 with a = 2.236067977499790?
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def random_element(self, degree=2):
        """A random polynomial of the given degree (random coefficients from
        the field).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: K['y'].random_element(3).degree() <= 3
            True
        """
        import random
        K = self._base
        return Polynomial_nf(self, [K([random.randint(-2, 2) for _ in range(K.degree())]) for _ in range(int(degree) + 1)])


class _PolynomialRingOverRing(PolynomialRing_nf_):
    """Reuse the dense coefficient arithmetic for a quotient ring. Coefficients
    are scalars here even when they expose a polynomial list themselves.
    """

    def __call__(self, x=0):
        if isinstance(x, Polynomial_nf) and x._ring is self:
            return x
        from _sage_mpoly import MPolynomial
        from _sage_poly import Polynomial, PolynomialRing_, _dict_coeffs
        from _sage_ff import Polynomial_ff
        if isinstance(x, dict):
            return Polynomial_nf(self, _dict_coeffs(self._base, x, indexed=True))
        if isinstance(x, MPolynomial) and self._name in x._ring._names and x.parent() != self._base:
            x = x.polynomial(x._ring.gen(x._ring._names.index(self._name))).list()
        if isinstance(x, (Polynomial, Polynomial_ff, Polynomial_nf)):
            # A polynomial from the cover of the quotient is a scalar.
            # Other univariates map by degree.
            if x.parent() != getattr(self._base, "_R", None):
                x = x.list()
                if isinstance(self._base, PolynomialRing_) and self._base.base_ring() is _sa().QQ:
                    from _sage_ff import IntegerMod
                    x = [int(c) if isinstance(c, IntegerMod) else c for c in x]
        return Polynomial_nf(self, x if isinstance(x, (list, tuple)) else [x])

    def has_coerce_map_from(self, S):
        from _sage_mpoly import _base_coerces, _coerces_into, MPolynomialRing_
        if S == self or S == self._base:
            return True
        if isinstance(S, MPolynomialRing_):
            return False
        if getattr(S, "_name", None) == self._name and hasattr(S, "base_ring"):
            return _base_coerces(S.base_ring(), self._base.base_ring())
        return _coerces_into(S, self._base)

    def is_integral_domain(self, proof=True):
        if self._base.base_ring() is _sa().ZZ:
            return self._base.modulus().is_irreducible()
        return self._base.is_field()

    def characteristic(self):
        return self._base.characteristic()

    def random_element(self, degree=(-1, 2), monic=False, *args, **kwds):
        from _sage_poly import _random_polynomial
        return _random_polynomial(self, degree, monic, args, kwds)


def _over_ring(B, name):
    if name in (B._names if hasattr(B, "_names") else (B._name,)):
        raise ValueError("variable name already occurs in the coefficient ring")
    key = (B, name)
    if key not in _RINGS:
        _RINGS[key] = _PolynomialRingOverRing(B, name)
    return _RINGS[key]


def _refuse_inexact(a, b, op, rev=False):
    """_sage_ff.refuse_inexact: an RR, CC, ... number or a Python float with this
    number field's polynomial: the result by the field's embedding, or a refusal as
    Sage's; None for any other b."""
    import _sage_ff
    return _sage_ff.refuse_inexact(a, b, op, rev)


def _inexact_number(b):
    import _sage_ff
    return _sage_ff._inexact(b) is not None


def _by_place(f, b, op, rev=False):
    """f OP b (b OP f when rev), OP //, % or divmod, for the inexact number b, over the
    inexact field where the number field's embedding takes f; Sage's TypeError where
    the two do not meet.

    TESTS::

        sage: K.<w> = QuadraticField(2); u = K['t'].gen()
        sage: RR(1.5) % u, RR(1.5) // (w*u), u % RR(1.5), u // RR(1.5), (u // RR(1.5)).parent() is K['t']
        (1.50000000000000, 0, 0, 2/3*t, True)
        sage: divmod(u, RR(2)), u.quo_rem(RR(2))
        ((0.500000000000000*t, 0), (0.500000000000000*t, 0))
        sage: divmod(RR(2), u)  # sagebrush only (Sage: (2.00000000000000/t, 0.000000000000000))
        (0, 2.00000000000000)
        sage: RR(2) % QuadraticField(2, embedding=None)['t'].gen()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for %: 'Real Field with 53 bits of precision' and 'Univariate Polynomial Ring in t over Number Field in a with defining polynomial x^2 - 2'
    """
    import operator, _sage_rpoly
    g = _sage_rpoly.at_place(f, _sage_rpoly._inexact_parent(b))
    if g is f:
        if rev:
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, _sa().parent(b), f._ring))
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (f._ring, _sa().parent(b)))
    o = {"//": operator.floordiv, "%": operator.mod, "divmod": divmod}[op]
    return o(b, g) if rev else o(g, b)


def _is_zero_elt(b):
    """Whether b is a zero series or polynomial (it converts, as on master:
    S(0) / P.gen() over another field is 0); not a vector or anything else,
    whose zero is no scalar (a vector has degree and list too, but no
    variable)."""
    if type(b).__name__ != "Series" and not (hasattr(b, "degree") and hasattr(b, "list") and hasattr(b, "variable_name")):
        return False
    try:
        return bool(b.is_zero())
    except Exception:
        return False


def _parent_of(b):
    """b's parent for a message (its type when it has none)."""
    try:
        return b.parent()
    except Exception:
        return type(b)


def _from_cover(B, x):
    """x in B, for B = R/(f) and a value x of a ring with a map to R that has a variable (t of QQ['t'] is b in
    QQ['t']/(t^2 - 2)); else x itself.

    EXAMPLES::

        sage: t = QQ['t'].gen(); S = QQ['t'].quotient(t^2 - 2, 'b'); z = S['z'].gen()
        sage: (z^2 - 2)(t), z(t), (z + 1)(ZZ['t'].gen()^2), z*t + 1, (z^2 - 2)(QQ['z'].gen())
        (0, b, 3, b*z + 1, z^2 - 2)
    """
    R = getattr(B, "_R", None)
    if R is None or type(B).__name__ != "QuotientRing_" or not hasattr(R, "variable_name") or type(x).__name__ not in _COVER_VALUES:
        return x
    P = x.parent()
    return B(R(x)) if P is R or P == R or R.has_coerce_map_from(P) else x


_COVER_VALUES = ("Polynomial", "Polynomial_ff", "MPolynomial")


class Polynomial_nf:
    """A polynomial over a number field.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 - 5)
        sage: R.<y> = K[]
        sage: f = y^2 + (a + 1)*y - a; f
        y^2 + (a + 1)*y - a
        sage: f(a), f.degree(), f.parent()
        (10, 2, Univariate Polynomial Ring in y over Number Field in a with defining polynomial x^2 - 5)
        sage: (y^3 + a*y + 1)[:2]
        a*y + 1
    """

    __slots__ = ("_ring", "_c")

    def __init__(self, ring, coeffs):
        K = ring._base
        zero = K(0)
        c = [K(a) if type(a) is not int or a else zero for a in coeffs]
        while c and not c[-1]:
            c.pop()
        self._ring = ring
        self._c = c

    # ---- basic data
    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def parent(self):
        """The polynomial ring.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y + a).parent()
            Univariate Polynomial Ring in y over Number Field in a with defining polynomial x^2 - 5
        """
        return self._ring

    def base_ring(self):
        """The number field.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y + a).base_ring()
            Number Field in a with defining polynomial x^2 - 5
        """
        return self._ring._base

    def degree(self):
        """The degree (-1 for 0).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (a*y^3 + 1).degree(), R(0).degree()
            (3, -1)
        """
        return _sa().Integer(len(self._c) - 1)

    def list(self):
        """The coefficients, constant term first.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 + a).list()
            [a, 0, 1]
        """
        return list(self._c)

    def coefficients(self, sparse=True):
        """The nonzero coefficients (all of them with sparse=False),
        constant term first.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^3 + a).coefficients(), (y^3 + a).coefficients(sparse=False)
            ([a, 1], [a, 0, 0, 1])
        """
        if sparse:
            return [c for c in self._c if c]
        return list(self._c)

    def map_coefficients(self, f, new_base_ring=None):
        """Apply f to the nonzero coefficients, optionally changing base.

        EXAMPLES::

            sage: K.<a> = QuadraticField(-3)
            sage: v = K['v'].gen()
            sage: (v^2 + a).map_coefficients(lambda c: c.conjugate())
            v^2 - a
            sage: (v^2 + 2).map_coefficients(lambda c: c + 1, QQ)
            2*v^2 + 3
            sage: (a*v).map_coefficients(K.embeddings(CDF)[1])
            1.7320508075688772*I*v
        """
        from _sage_poly import PolynomialRing
        if new_base_ring is None and callable(getattr(f, "codomain", None)):
            new_base_ring = f.codomain()  # (a homomorphism of the coefficients, over its codomain)
        R = self._ring if new_base_ring is None else PolynomialRing(new_base_ring, self._ring._name)
        B = R.base_ring()
        return R([B(f(c)) if c else 0 for c in self._c])

    def dict(self):
        """{exponent: coefficient} for the nonzero coefficients.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^3 + a).dict()
            {0: a, 3: 1}
        """
        return {i: c for i, c in enumerate(self._c) if c}

    def exponents(self):
        """The exponents of the nonzero terms.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^3 + a).exponents()
            [0, 3]
        """
        return [i for i, c in enumerate(self._c) if c]

    def leading_coefficient(self):
        """The leading coefficient.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (a*y^3 + 1).leading_coefficient()
            a
        """
        return self._c[-1] if self._c else self._ring._base(0)

    lc = leading_coefficient

    def constant_coefficient(self):
        """The constant term.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^3 + a - 1).constant_coefficient()
            a - 1
        """
        return self._c[0] if self._c else self._ring._base(0)

    def __getitem__(self, i):
        if isinstance(i, slice):
            from _sage_poly import _polynomial_slice
            return _polynomial_slice(self, i)
        i = _parents.coefficient_index(i)
        return self._c[i] if 0 <= i < len(self._c) else self._ring._base(0)

    def __iter__(self):
        return iter(self._c)

    def __len__(self):
        return len(self._c)

    def variable_name(self):
        """The name of the variable.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y + a).variable_name()
            'y'
        """
        return self._ring._name

    def variables(self):
        """(variable,) for a nonconstant polynomial, () for a constant.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y + a).variables(), R(a).variables()
            ((y,), ())
        """
        return (self._ring.gen(),) if len(self._c) > 1 else ()

    def is_zero(self):
        """Whether the polynomial is 0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; R(0).is_zero(), (y - a).is_zero()
            (True, False)
        """
        return not self._c

    def __bool__(self):
        return bool(self._c)

    def is_unit(self):
        """Units in a polynomial ring over an integral domain are constant."""
        if isinstance(self._ring, _PolynomialRingOverRing):
            if not self or self == 1 or self == -1:
                return bool(self)
            if self.is_constant() and self.base_ring().base_ring() is _sa().ZZ:
                raise NotImplementedError("The base ring (=Integer Ring) is not a field")
            if not self._ring.is_integral_domain():
                raise NotImplementedError("unit test over a ring with zero divisors")
        return len(self._c) == 1

    def is_monic(self):
        """Whether the leading coefficient is 1.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y + a).is_monic(), (a*y).is_monic()
            (True, False)
        """
        return bool(self._c) and self._c[-1] == 1

    def is_square(self, root=False):
        """Whether the polynomial is a square in its ring; with root=True also a square root, or None.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); R.<x> = K[]; (-(x + i)^2).is_square(), (i*x^2).is_square()
            (True, False)
        """
        import _sage_nt_more
        return _sage_nt_more.polynomial_is_square(self, root)

    def is_constant(self):
        """Whether the degree is at most 0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; R(a).is_constant(), y.is_constant()
            (True, False)
        """
        return len(self._c) <= 1

    def is_gen(self):
        """Whether this is the variable.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; y.is_gen(), (y + 1).is_gen()
            (True, False)
        """
        return len(self._c) == 2 and not self._c[0] and self._c[1] == 1

    # ---- printing
    def __repr__(self):
        from _sage_poly import _poly_repr
        return _poly_repr([repr(c) if c else 0 for c in self._c], self._ring._name, atomic=False)

    __str__ = __repr__

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; latex((a + 1)*y^2 - a*y + 1/3)
            \\left(a + 1\\right) y^{2} - a y + \\frac{1}{3}
        """
        from _sage_poly import _latex_variable_name
        name = _latex_variable_name(self._ring._name)
        out = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if not c:
                continue
            s = _coeff_latex(c)
            neg = s.startswith("-")
            body = s[1:] if neg else s
            if i > 0:
                mon = name if i == 1 else "%s^{%d}" % (name, i)
                if "+" in body or "-" in body:
                    body = "\\left(%s\\right) %s" % (s, mon)
                    neg = False
                elif body == "1":
                    body = mon
                else:
                    body = "%s %s" % (body, mon)
            if not out:
                out.append(("-" if neg else "") + body)
            else:
                out.append((" - " if neg else " + ") + body)
        return "".join(out) if out else "0"

    def __hash__(self):
        from _sage_poly import poly_hash
        n = self._ring._name
        return poly_hash({((n, i),) if i else (): c for i, c in enumerate(self._c)})

    # ---- arithmetic
    def _common_ring(self, b):
        if self._ring is b._ring:
            return self._ring
        return b._ring if self._ring._sparse else self._ring

    def _coerce(self, b):
        R = self._ring
        import _sage_nf
        from _sage_frac import _only_converts
        if (_only_converts(b, R) or _sage_nf._is_container(b) or _sage_nf._alien_residue(b, R._base)
                or isinstance(R._base, _sage_nf.NumberField_absolute) and _sage_nf._residue_operand(b)):
            return None
        if _inexact_polynomial(b):
            # (the polynomial over RR, CC, ... decides, refusing the pair as Sage)
            return None
        if type(b).__name__ == "Expression":
            return None  # (symbolic: the expression takes the polynomial)
        if isinstance(b, (list, tuple)) or type(b).__name__ in ("Vector", "FFVector"):
            # (the field converts a list or a vector as an element's coordinates: x*vector([1, 1]) was (s + 1)*x)
            return None
        if isinstance(R, _PolynomialRingOverRing):
            b = _from_cover(R._base, b)
            from _sage_mpoly import MPolynomial
            from _sage_ff import Polynomial_ff
            if isinstance(b, MPolynomial) and b.parent() != R._base:
                # Let the multivariate ring collect all variables.
                return None
            if isinstance(b, Polynomial_ff) and b.parent() != R._base and b.variable_name() == R._name:
                return Polynomial_nf(R, b.list())
        if isinstance(b, Polynomial_nf):
            if b._ring._base is R._base and b._ring._name == R._name:
                return b
            raise TypeError("unsupported operand parent(s) for polynomials: '%r' and '%r'" % (R, b._ring))
        from _sage_poly import Polynomial, _dense_beside
        if isinstance(b, Polynomial) and b.parent() is not R._base:
            if b.degree() > 0 and b.variable_name() != R._name:
                return None
            return Polynomial_nf(R if b.variable_name() != R._name or isinstance(R, _PolynomialRingOverRing) else _dense_beside(R, b), b.list())
        # (an element of another number field doesn't coerce, though K(x)
        # converts a rational one: mixed arithmetic is coercion, as Sage;
        # an element of a cyclotomic field inside R's does, and one of an
        # embedded field inside R's embedded one)
        if (isinstance(b, _sage_nf.NumberFieldElement) and b._K is not R._base and not _sage_nf._cyclo_maps(b._K, R._base)
                and (not isinstance(R._base, _sage_nf.NumberField_absolute) or _sage_nf._more()._embedded_image(b, R._base) is None)
                or _sage_nf._is_quotient_element(b) and b.parent() != R._base):
            return None
        try:
            return Polynomial_nf(R, [R._base(b)])
        except (TypeError, ValueError, ZeroDivisionError):
            return None

    def _coerce_strict(self, b, op):
        """b coerced into this ring, for the named methods (gcd, xgcd, quo_rem,
        ...): a TypeError, as Sage's, where the operators return NotImplemented."""
        c = self._coerce(b)
        if c is None:
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, self._ring, _parent_of(b)))
        return c

    def __add__(self, b):
        r = _refuse_inexact(self, b, "+")
        if r is not None:
            return r
        if type(b).__name__ == "FractionFieldElement" and not isinstance(self._ring, _PolynomialRingOverRing):
            return b.__radd__(self)  # (x + x/x is in the field of fractions, as over QQ)
        b = self._coerce(b)
        if b is None:
            return NotImplemented
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self) + R(b)
        n = max(len(self._c), len(b._c))
        return Polynomial_nf(self._ring, [self[i] + b[i] for i in range(n)])

    def __radd__(self, b):
        r = _refuse_inexact(self, b, "+", True)
        if r is not None:
            return r
        return self.__add__(b)

    def __neg__(self):
        return Polynomial_nf(self._ring, [-c for c in self._c])

    def __pos__(self):
        return self

    def __sub__(self, b):
        r = _refuse_inexact(self, b, "-")
        if r is not None:
            return r
        if type(b).__name__ == "FractionFieldElement" and not isinstance(self._ring, _PolynomialRingOverRing):
            return b.__rsub__(self)
        b = self._coerce(b)
        if b is None:
            return NotImplemented
        return self + (-b)

    def __rsub__(self, b):
        r = _refuse_inexact(self, b, "-", True)
        if r is not None:
            return r
        b = self._coerce(b)
        if b is None:
            return NotImplemented
        return b + (-self)

    def _residue_product(self, b, divide=False):
        if isinstance(b, (int, _F, Polynomial_nf)):
            return None
        from _sage_nf_more import _residue_action
        action = _residue_action(self._ring._base, b, divide)
        if action is not None:
            Q, scale = action
            return Q[self.variable_name()]([scale(c) for c in self._c])

    def __mul__(self, b):
        product = self._residue_product(b)
        if product is not None:
            return product
        r = _refuse_inexact(self, b, "*")
        if r is not None:
            return r
        b = self._coerce(b)
        if b is None:
            return NotImplemented
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self) * R(b)
        if not self._c or not b._c:
            return Polynomial_nf(self._ring, [])
        K = self._ring._base
        prod = [K(0)] * (len(self._c) + len(b._c) - 1)
        for i, x in enumerate(self._c):
            if x:
                for j, y in enumerate(b._c):
                    if y:
                        prod[i + j] = prod[i + j] + x * y
        return Polynomial_nf(self._ring, prod)

    def __rmul__(self, b):
        r = _refuse_inexact(self, b, "*", True)
        if r is not None:
            return r
        return self.__mul__(b)

    def __pow__(self, e, mod=None):
        """EXAMPLES::

            sage: K.<a> = QuadraticField(2); R.<y> = K[]
            sage: pow(y, 0, R(1)), pow(y, 0, y), y^-2, R(a)^-1, y^-1 * y
            (0, 1, 1/y^2, 1/2*a, 1)
            sage: pow(y, -1, y^2 + 1)  # sagebrush only (Sage: 1/y)
            -y
        """
        if type(e) is _F:
            raise TypeError("non-integral exponents not supported")
        e = _exact_int(e)
        if e < 0 and not self:
            raise ZeroDivisionError("number field element division by zero")
        if e < 0 and mod is None:
            # (in the fraction field; the power of a constant stays in the ring, as Sage)
            if self.degree() == 0:
                return Polynomial_nf(self._ring, [self._c[0] ** e])
            return 1 / self ** -e
        r = Polynomial_nf(self._ring, [1])
        b = self
        if mod is not None:
            mod = self._coerce_strict(mod, "pow")
            b, r = b % mod, r % mod
            if e < 0:
                # (the inverse modulo mod; Sage 10.10 ignores the modulus of a negative power)
                g, s, _ = b.xgcd(mod)
                if g.degree() > 0:
                    raise ZeroDivisionError("%s is not invertible modulo %s" % (b, mod))
                b, e = (s * (1 / g[0])) % mod, -e
        elif e > 1 and len(self._c) > 1:
            from _sage_poly import _EACH_MADE, _admit_terms
            d = (len(self._c) - 1) * e
            _admit_terms(d + 1, "A power of degree %d of a polynomial" % d, _EACH_MADE)
            if not any(self._c[:-1]):
                # (c x^k: no product of long lists of zeros)
                return Polynomial_nf(self._ring, [0] * d + [self._c[-1] ** e])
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

    def quo_rem(self, b):
        """(q, r) with self = q b + r and deg r < deg b.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 - 5).quo_rem(y + 1)
            (y - 1, -4)
        """
        if _inexact_polynomial(b):
            return divmod(self, b)
        if _inexact_number(b):
            return _by_place(self, b, "divmod")
        b = self._coerce_strict(b, "quo_rem")
        if b is None:
            raise TypeError("cannot divide by %r" % (b,))
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self).quo_rem(R(b))
        if not b._c:
            raise ZeroDivisionError("division by zero polynomial")
        inv = 1 / b._c[-1]
        a = list(self._c)
        db = len(b._c) - 1
        K = self._ring._base
        q = [K(0)] * max(len(a) - db, 0)
        for i in range(len(a) - 1, db - 1, -1):
            c = a[i] * inv
            if c:
                q[i - db] = c
                for j in range(db + 1):
                    a[i - db + j] = a[i - db + j] - c * b._c[j]
        return Polynomial_nf(self._ring, q), Polynomial_nf(self._ring, a[:db])

    def __floordiv__(self, b):
        # (Sage's t // L(3) converts a rational element of another number
        # field, unlike +, -, *, / and %; as Sage)
        import _sage_nf
        if isinstance(b, _sage_nf.NumberFieldElement) and b._K is not self._ring._base:
            b = self._ring._base(b)
        if isinstance(b, Polynomial_nf) and b._ring._sparse != self._ring._sparse:
            b = self._ring._base(b)
        # (a real number converts into the field, and the quotient by it needs no rounding: t // RR(1.5) is 2/3*t)
        b = self._coerce(b)
        return NotImplemented if b is None else self.quo_rem(b)[0]

    def __rfloordiv__(self, b):
        if _inexact_number(b):
            return _by_place(self, b, "//", True)
        b2 = self._coerce(b)
        if b2 is None:
            return NotImplemented
        return b2.quo_rem(self)[0]

    def __mod__(self, b):
        if _inexact_number(b):
            return _by_place(self, b, "%")
        if self._coerce(b) is None:
            return NotImplemented
        return self.quo_rem(b)[1]

    def __divmod__(self, b):
        if _inexact_number(b):
            return _by_place(self, b, "divmod")
        b = self._coerce(b)
        return NotImplemented if b is None else self.quo_rem(b)

    def __rdivmod__(self, b):
        from _sage_poly import Polynomial
        if _inexact_number(b):
            return _by_place(self, b, "divmod", True)
        if not isinstance(b, (int, Polynomial)):
            return NotImplemented
        b = self._coerce(b)
        return NotImplemented if b is None else b.quo_rem(self)

    def __rmod__(self, b):
        if _inexact_number(b):
            return _by_place(self, b, "%", True)
        b2 = self._coerce(b)
        if b2 is None:
            return NotImplemented
        return b2.quo_rem(self)[1]

    def __truediv__(self, b):
        product = self._residue_product(b, True)
        if product is not None:
            return product
        r = _refuse_inexact(self, b, "/")
        if r is not None:
            return r
        b2 = self._coerce(b)
        if b2 is None:
            return NotImplemented
        from _sage_poly import Polynomial
        if not isinstance(b, (Polynomial_nf, Polynomial)) and b2.degree() == 0:
            return self * (1 / b2._c[0])
        # a polynomial: an element of the fraction field, even when the
        # division is exact (x/x is 1 in Frac(K[x]), as Sage)
        if not b2:
            raise ZeroDivisionError("fraction field element division by zero")
        import _sage_frac
        R = self._common_ring(b2)
        return _sage_frac.FractionFieldElement(R(self), R(b2))

    def __rtruediv__(self, b):
        r = _refuse_inexact(self, b, "/", True)
        if r is not None:
            return r
        # (another number field's element is refused, as the other operations;
        # anything else by the ring's conversion, as before: u / L['u'].gen()
        # with u a series over QQ is 1, in the fraction field)
        import _sage_nf
        from _sage_frac import _only_converts
        if (_only_converts(b, self._ring) or _sage_nf._is_container(b) or _sage_nf._alien_residue(b, self._ring._base)
                or isinstance(self._ring._base, _sage_nf.NumberField_absolute) and _sage_nf._residue_operand(b)):
            return NotImplemented
        from _sage_poly import Polynomial
        if isinstance(b, _sage_nf.NumberFieldElement) and b._K is not self._ring._base or isinstance(b, Polynomial) and self._coerce(b) is None:
            return NotImplemented  # (y/(a*x), for y of QQ['y']: the conversion renames y)
        # (nor anything over another number field, a series over K say: its
        # rational coefficients would convert, as master never did)
        try:
            k = b.parent().base_ring()
        except Exception:
            k = None
        if k is not None and k is not self._ring._base and type(k).__name__.startswith("NumberField") and not _is_zero_elt(b):
            return NotImplemented
        import _sage_frac
        return _sage_frac.FractionFieldElement(self._ring(b), self)

    def _order(self, b, op):
        return _parents.polynomial_order(self, b, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, b):
        if type(b).__name__ in ("_TowerPolynomial", "Polynomial_nf") and b._ring is not self._ring and b.base_ring() == self._ring:
            return b.degree() <= 0 and self == b[0]  # (a constant of K['x']['y'])
        if isinstance(self._ring, _PolynomialRingOverRing):
            b = _from_cover(self._ring._base, b)
        if (type(b).__name__ == "MFraction" and _sys.modules["_sage_mpoly"]._nested(b._num._ring._base)
                or type(b).__name__ == "FractionFieldElement" and type(b._num).__name__ == "_TowerPolynomial" and not b._num._ring._symbolic):
            return b.__eq__(self)  # (a constant beside one of the fractions in y and z: as from the other side)
        if (_parents._is_a(b, _parents._POLYNOMIALS) and b.parent() is not self._ring
                or _inexact_number(b) or _parents._is_a(b, _parents._ALGEBRAIC)):
            r = self._order(b, _parents._op.eq)
            return _parents.left_of_several(self, b) if r is NotImplemented else r
        if isinstance(b, (str, bytes)):
            return False  # (no number, though the field reads '2')
        if not isinstance(b, Polynomial_nf):
            b = self._coerce(b)
            if b is None:
                return NotImplemented
        elif b._ring._name != self._ring._name or b._ring._base != self._ring._base:
            if self.variable_name() != b.variable_name() or len(self._c) > 1 or len(b._c) > 1:
                return False
            if not (self._ring._base == b._ring._base):
                return NotImplemented
        return self._c == b._c

    def __ne__(self, b):
        r = self.__eq__(b)
        return r if r is NotImplemented else not r

    def __call__(self, *args, **kwds):
        """Evaluate at an element (Horner).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 + a*y + 1)(a), (y + a)(y^2), (y + a)(QQ['t'].gen() + 1/2)
            (11, y^2 + a, t + a + 1/2)
            sage: y(0, y=1)
            Traceback (most recent call last):
            ...
            TypeError: unsupported mix of keyword and positional arguments
            sage: (y^2 + 10)(GF(7)['t'].gen())
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Number Field in a with defining polynomial x^2 - 5' and 'Univariate Polynomial Ring in t over Finite Field of size 7'
        """
        if not args and not kwds:
            return self
        if args:
            # (f(2, x=None) is f(2), as Sage)
            if len(args) > 1:
                raise TypeError("Wrong number of arguments")
            if kwds.get(self._ring._name) is not None:
                raise TypeError("unsupported mix of keyword and positional arguments")
            (x,) = args
        elif kwds:
            x = kwds.get(self._ring._name, self._ring.gen())
        if x is None:
            # (Sage: f(None) is f, a constant or not)
            return self
        B = self._ring._base
        x = _from_cover(B, x)
        from _sage_poly import _common_value
        r = _common_value(self, x)
        if r is not None:
            return r
        r = _refuse_inexact(self, x, "call")
        if r is not None:
            return r
        if _inexact_polynomial(x):
            return _sys.modules["_sage_rpoly"].refuse_value(self, x)
        if type(x) is not int and not (isinstance(x, Polynomial_nf) and x._ring is self._ring):
            # (x + 1/2 in QQ[x]: its x is not the generator of the field)
            import _sage_mpoly
            x = _sage_mpoly._value_over(B, x)[0]
        if len(self._c) <= 1:
            # (a constant: c0 x^0, in the common parent of the field and the
            # argument's ring, as Sage's: R(1)(x) is R's one, not a field
            # element)
            return (self._c[0] if self._c else self._ring._base(0)) * x ** 0
        r = self._c[-1]
        for c in reversed(self._c[:-1]):
            r = r * x + c
        return r

    def subs(self, *args, **kwds):
        """Substitute for the variable.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 + 1).subs(y=a), (y^2 + 1).subs(a + 1)
            (6, 2*a + 7)
        """
        from _sage_poly import _univariate_subs
        return _univariate_subs(self, args, kwds)

    substitute = subs

    def monic(self):
        """self divided by its leading coefficient.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (2*y^2 - 5*a).monic()
            y^2 - 5/2*a
        """
        if not self._c:
            raise ZeroDivisionError("number field element division by zero")
        return self * (1 / self._c[-1])

    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^3 + a*y).derivative(), (y^3).derivative(y, 2)
            (3*y^2 + a, 6*y)
            sage: a,b,c = QQ['a,b,c'].gens()
            sage: f = (a*b^2+b*c+a).polynomial(b)
            sage: f.derivative(f.base_ring().gen(), f.parent().gen())
            2*b
        """
        from _sage_poly import _derivative_count
        c = list(self._c)
        for _ in range(_derivative_count(args, self._ring.gen(), self._ring._name)):
            if not c:
                break
            c = [x * i for i, x in enumerate(c)][1:]
        return Polynomial_nf(self._ring, c)

    diff = derivative
    differentiate = derivative

    def integral(self, var=None):
        """The antiderivative with constant term 0.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (3*y^2 + a).integral()
            y^3 + a*y
        """
        from _sage_polyops import _check_integral_variable
        _check_integral_variable(self, var)
        return Polynomial_nf(self._ring, [0] + [c / (i + 1) for i, c in enumerate(self._c)])

    def pseudo_quo_rem(self, other):
        """(Q, R) with d^e self = Q other + R, d the leading coefficient of
        other and e = deg self - deg other + 1 (Sage's pseudo-division).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<x> = K[]
            sage: (2 + 4*x + 6*x^2).pseudo_quo_rem(2*x + 1), (x^2 + 1).pseudo_quo_rem(a*x)
            ((12*x + 2, 6), (a*x, 2))
        """
        from _sage_polyops import _pseudo_quo_rem
        return _pseudo_quo_rem(self, other)

    def valuation(self, p=None):
        """The exponent of the lowest term; with a polynomial p of this ring,
        the largest k with p^k dividing self.  The zero polynomial's is
        +Infinity.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<x> = K[]
            sage: ((x - a)^3*(x + 1)).valuation(x - a), (x^2*(x + a)).valuation(), R(0).valuation()
            (3, 2, +Infinity)
        """
        from _sage_polyops import _valuation

        def quotient(g, h):
            q, r = g.quo_rem(h)
            return None if r._c else q
        return _valuation(self, p, "division by zero polynomial", quotient)

    def newton_slopes(self, p, lengths=False):
        """The p-adic valuations of the roots, from the Newton polygon of the
        coefficients' valuations, as Sage's (PARI's newtonpoly on the field's
        PARI polynomial in y: a coefficient's valuation is the least of its
        coordinates', and the polynomial's variable must be x, which alone
        precedes y in PARI's order).  For a field of a monic integral
        defining polynomial (the coordinates are PARI's then).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<x> = K[]
            sage: (25 + 5*x + x^2).newton_slopes(5), (x^2 + 3*a*x + a + 5).newton_slopes(3)
            ([1, 1], [0, 0])
        """
        if lengths:
            raise TypeError("P must be an ideal")
        import _sage_polyops
        from _sage_numfun import PariError
        name = self._ring._name
        if name != "x":
            raise PariError("incorrect priority in gtopoly: variable y <= %s" % name)
        if len(self._c) <= 1:
            return []
        q = _sage_polyops._pari_prime(p)
        K = self._ring._base
        f = [_F(t) for t in K._f]
        if f[-1] != 1 or any(t.denominator != 1 for t in f):
            raise NotImplementedError("newton_slopes over a number field whose defining polynomial is not monic and integral is not available in sagebrush yet")

        def v(c):
            return min(_sage_polyops._vq(t, q) for t in c._c if t) if c else None
        return _sage_polyops._newton_slopes([v(c) for c in self._c], False)

    def _raw(self, c):
        # (a polynomial of this ring from coefficients already in the field
        # and trimmed: a shift's million zeros are not converted one by one)
        p = Polynomial_nf.__new__(Polynomial_nf)
        p._ring, p._c = self._ring, c
        return p

    def reverse(self, degree=None):
        """x^d self(1/x) for d the degree (or the given one; the terms above
        x^d dropped).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<y> = K[]; f = 2 + 4*y + a*y^2
            sage: f.reverse(), f.reverse(4), f.reverse(1)
            (2*y^2 + 4*y + a, 2*y^4 + 4*y^3 + a*y^2, 2*y + 4)
        """
        from _sage_polyops import _reverse_degree, _reversed_coeffs
        d = _reverse_degree(degree, len(self._c) - 1)
        return self._raw(_reversed_coeffs(self._c, d, self._ring._base(0), "The reverse of degree %d of a polynomial" % d))

    def truncate(self, n):
        """The terms of degree less than n; for n < 0, as Sage's over a number
        field, the coefficients' list without its last -n.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<y> = K[]; f = 2 + 4*y + a*y^2
            sage: f.truncate(2), f.truncate(0), f.truncate(-1), f.truncate(-3)
            (4*y + 2, 0, 4*y + 2, 0)
        """
        c = self._c[:int(n)]
        while c and not c[-1]:
            c.pop()
        return self._raw(c)

    def shift(self, n):
        """self y^n (n < 0: the terms of degree at least -n, divided by
        y^-n).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<y> = K[]; f = 2 + 4*y + a*y^2
            sage: f.shift(2), f.shift(-1), f.shift(-5)
            (a*y^4 + 4*y^3 + 2*y^2, a*y + 4, 0)
            sage: try:
            ....:     f.shift(10^12)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one polynomial
        """
        from _sage_polyops import _shifted_coeffs
        if isinstance(n, _F) and n.denominator != 1:
            raise TypeError("unable to convert rational %s to an integer" % (n,))
        n = int(n)
        return self._raw(_shifted_coeffs(self._c, n, self._ring._base(0), "%s^%d times a polynomial of degree %d" % (self._ring._name, n, len(self._c) - 1)))

    def resultant(self, other):
        """The resultant, in the number field (0 when one of them is 0), by
        the Euclidean algorithm.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<y> = K[]; (2 + 4*y + 6*y^2).resultant(y + 1), (y^2 - a).resultant(y^2 + a*y + 1)
            (4, 3)
        """
        from _sage_polyops import _field_resultant, _pair
        self, b = _pair(self, other)
        K = self._ring._base
        return _field_resultant(self, b, K(0), K(1))

    def discriminant(self):
        """The discriminant (-1)^(n(n-1)/2) res(f, f')/lc(f), in the number
        field: 0 for a nonzero constant; the zero polynomial's is the zero
        polynomial, as Sage's.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 2)
            sage: R.<y> = K[]; (2 + 4*y + 6*y^2).discriminant(), (y^2 - a).discriminant(), R(3).discriminant()
            (-32, 4*a, 0)
        """
        from _sage_polyops import _field_resultant
        K = self._ring._base
        n = len(self._c) - 1
        if n < 1:
            return self if n < 0 else K(0)
        r = _field_resultant(self, self.derivative(), K(0), K(1)) / self._c[-1]
        return -r if n * (n - 1) // 2 % 2 else r

    def change_ring(self, R):
        """The polynomial in the same variable, with its coefficients converted into the ring R.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 + 3).change_ring(QQ)
            y^2 + 3
            sage: (y^2 + a).change_ring(K['z']), (y^2 + 3).change_ring(GF(5)), (y^2 + 1).change_ring(K['y,z']).parent()
            (y^2 + a, y^2 + 3, Univariate Polynomial Ring in y over Multivariate Polynomial Ring in y, z over Number Field in a with defining polynomial x^2 - 5)
        """
        sa = _sa()
        if R is sa.QQ or R is sa.ZZ:
            return sa.PolynomialRing(R, self._ring._name, sparse=self._ring._sparse, _internal=True)([R(_rational(c)) for c in self._c])
        if is_number_field(R):
            return PolynomialRing_nf(R, self._ring._name, self._ring._sparse)(self._c)
        # (AA, QQbar, RR, ...: by the field's embedding)
        return sa.PolynomialRing(R, self._ring._name, sparse=self._ring._sparse, _internal=True)([R(c) for c in self._c])

    # ---- engine-backed operations
    def _engine(self):
        """{"num": ..., "den": ...}: integer coordinates over one denominator."""
        from math import lcm
        den = 1
        cs = []
        for c in self._c:
            co = [_F(x) for x in c._c]
            cs.append(co)
            for x in co:
                den = lcm(den, x.denominator)
        return {"num": [[str(int(x * den)) for x in co] for co in cs], "den": str(den)}

    def _from_engine(self, d):
        K = self._ring._base
        den = int(d["den"])
        # (the engine's coordinates are the field's model's, as _engine sends them: K._from_model, not K(list))
        return Polynomial_nf(self._ring, [K._from_model([_F(int(x), den) for x in c]) for c in d["num"]])

    def _field_t(self):
        if isinstance(self._ring, _PolynomialRingOverRing):
            raise NotImplementedError("number field algorithms require a number field base")
        return [str(c) for c in self._ring._base._f]

    def gcd(self, b):
        """The monic greatest common divisor (0 for gcd(0, 0)).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; gcd(y^2 - 5, y^2 - 2*a*y + 5), (y^2 - 5).gcd(y + 1)
            (y - a, 1)
            sage: s = PolynomialRing(K, 'y', sparse=True).gen()
            sage: (s^2 - 5).gcd(y - a).parent() == R
            True
        """
        b = self._coerce_strict(b, "gcd")
        if b._ring is not self._ring:
            R = self._common_ring(b)
            return R(self).gcd(R(b))
        if not self._c and not b._c:
            return self
        r = _call("nf_gcd", t=self._field_t(), f=self._engine(), g=b._engine())
        return self._from_engine(r["gcd"])

    def xgcd(self, b):
        """(g, s, t) with g = s self + t b, g the monic gcd.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 - 5).xgcd(y - 1)
            (1, -1/4, 1/4*y + 1/4)
            sage: R(0).xgcd(R(0))
            (0, 0, 0)
        """
        from _sage_polyops import _pair
        r0, r1 = _pair(self, b)
        R = r0._ring
        if not r0._c and not r1._c:
            # (two zeros: (0, 0, 0), as Sage's)
            return R(0), R(0), R(0)
        s0, s1 = R(1), R(0)
        t0, t1 = R(0), R(1)
        while r1:
            q, r = r0.quo_rem(r1)
            r0, r1 = r1, r
            s0, s1 = s1, s0 - q * s1
            t0, t1 = t1, t0 - q * t1
        if r0:
            inv = 1 / r0._c[-1]
            r0, s0, t0 = r0 * inv, s0 * inv, t0 * inv
        return r0, s0, t0

    def lcm(self, b):
        """The monic least common multiple.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y - a).lcm(y^2 - 5)
            y^2 - 5
        """
        b = self._coerce_strict(b, "lcm")
        if not self._c or not b._c:
            return self._common_ring(b)(0)
        return (self * b // self.gcd(b)).monic()

    def inverse_mod(self, m):
        """self^-1 modulo m.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y + 1).inverse_mod(y^2 - a)
            (1/4*a + 1/4)*y - 1/4*a - 1/4
        """
        # (Sage converts a rational element of another number field here,
        # t.inverse_mod(L(3)) = 0, unlike gcd and xgcd)
        import _sage_nf
        if isinstance(m, _sage_nf.NumberFieldElement) and m._K is not self._ring._base:
            m = self._ring._base(m)
        if isinstance(m, str):
            m = self._ring(m)
        m = self._coerce_strict(m, "inverse_mod")
        if self.degree() == 0 and not m:
            return self._ring(1 / self._c[0])
        g, s, t = self.xgcd(m)
        if g.degree() != 0:
            raise ArithmeticError("element is non-invertible")
        return s % m

    def divides(self, b):
        """Whether self divides b.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y - a).divides(y^2 - 5), (y - 2).divides(y^2 - 5)
            (True, False)
        """
        b = self._coerce_strict(b, "divides")
        if not self._c:
            return not b._c
        return not (b % self)

    def is_squarefree(self):
        """Whether self has no repeated factor.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 - 5).is_squarefree(), ((y - a)^2).is_squarefree()
            (True, False)
            sage: R(0).is_squarefree(), R(a).is_squarefree()
            (True, True)
        """
        if len(self._c) <= 1:
            # (a constant is squarefree, zero included, as Sage's over a field)
            return True
        return self.gcd(self.derivative()).degree() == 0

    def factor(self):
        """The factorization into monic irreducible polynomials over the field,
        with the leading coefficient as the unit: Trager's norm method in the
        engine (Cohen, GTM 138, section 3.6), checked by multiplying back;
        the factors in Sage's order.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]
            sage: (y^4 - 5).factor()
            (y^2 - a) * (y^2 + a)
            sage: factor(-3*(y - a)^3*(y + a))
            (-3) * (y + a) * (y - a)^3
            sage: ((2/3*a - 1/2)*y^2 - 3*y + a).factor()
            (2/3*a - 1/2) * (y^2 + (-72/71*a - 54/71)*y + 18/71*a + 120/71)
            sage: L.<b> = NumberField(x^3 - 2); S.<t> = L[]
            sage: (t^6 - 4).factor()
            (t - b) * (t + b) * (t^2 - b*t + b^2) * (t^2 + b*t + b^2)
            sage: (-y^3 + a*y - 1).factor(), R(a).factor(), (2*y).factor()
            ((-1) * (y^3 - a*y + 1), a, (2) * y)

        The order of the factors follows Sage's order on the field: numerical
        in a real quadratic field, by real and then imaginary part in an
        imaginary one::

            sage: F.<w> = NumberField(x^2 - x - 1); P.<z> = F[]
            sage: ((z - w)*(z + w)*(z - 1)*(z + 2*w - 3)).factor()
            (z - w) * (z - 1) * (z + 2*w - 3) * (z + w)
            sage: M.<c> = NumberField(x^2 + 1); Q.<u> = M[]
            sage: ((u - c)*(u + c)*(u - 2)*(u + 1 - c)*(u - 2*c)).factor()
            (u - 2) * (u - 2*c) * (u - c) * (u + c) * (u - c + 1)
        """
        if not self._c:
            raise ArithmeticError("factorization of 0 is not defined")
        unit = self._c[-1]
        items = []
        if len(self._c) > 1:
            r = _call("nf_factor", t=self._field_t(), f=self._engine())
            items = [(self._from_engine(g), int(e)) for g, e in r["factors"]]
        from _sage_nf import _real_order
        if _real_order(self.base_ring()):
            items.sort(key=lambda t: (t[0].degree(), t[1], t[0]))
        else:
            key = _element_key(self._ring._base)
            items.sort(key=_cmp_to_key(lambda s, t: _cmp_factor(s, t, key)))
        return NFFactorization(items, unit, self._ring)

    def roots(self, ring=None, multiplicities=True):
        """The roots in the field, with multiplicities (in the order of the
        factorization).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 - 5).roots(), (y^2 - 5).roots(multiplicities=False), (y^2 - 2).roots()
            ([(a, 1), (-a, 1)], [a, -a], [])

        In another ring: those of the polynomial over QQ when the
        coefficients are rational; otherwise Sage's refusals (QQbar needs an
        embedding of the field)::

            sage: (y^2 - 1).roots(ring=QQbar), (y^2 - 1).roots(GF(5), multiplicities=False)
            ([(-1, 1), (1, 1)], [4, 1])
            sage: (y^2 - a).roots(ring=QQbar)
            Traceback (most recent call last):
            ...
            ValueError: need a real or complex embedding to convert a non rational element of a number field into an algebraic number
        """
        K = self._ring._base
        if ring is not None and ring is not K and ring != K:
            return self._roots_elsewhere(ring, multiplicities)
        if not self._c:
            raise NotImplementedError("root finding for this polynomial not implemented")
        out = []
        for g, e in self.factor():
            if g.degree() == 1:
                out.append((-g._c[0] / g._c[1], _sa().Integer(e)))
        if multiplicities:
            return out
        return [r for r, e in out]

    def _roots_elsewhere(self, ring, multiplicities):
        """roots(ring) for a ring other than the field, as Sage: with
        rational coefficients (integral ones for ZZ), those of the polynomial
        over QQ; otherwise ZZ and QQ have no section of the field's
        embedding, QQbar and AA need
        an embedding, and a finite prime field, RR and CC refuse the first
        coefficient (from the constant term) that is not rational."""
        import _sage_poly
        import _sage_ff
        import _sage_qqbar
        sa = _sa()
        K = self._ring._base
        if not self._c and ring is _sage_qqbar.AA:
            raise ValueError("square-free decomposition not defined for zero polynomial")
        bad = next((c for c in self._c if any(t for t in c._c[1:])), None)
        if bad is None and ring is _sage_poly.ZZ and any(c._c[0].denominator != 1 for c in self._c):
            raise NotImplementedError('embedding of {} into {} has no implemented section', ring, K)
        if bad is None:
            Q = _sage_poly.PolynomialRing(_sage_poly.QQ, self._ring._name, _internal=True)
            if _sage_ff._is_ff_base(ring) and not isinstance(ring, _sage_ff.IntegerModRing_):
                raise NotImplementedError("roots of a polynomial over a number field in %r are not available in sagebrush yet" % (ring,))
            return Q([c._c[0] for c in self._c]).roots(ring=ring, multiplicities=multiplicities)
        if ring is _sage_poly.ZZ or ring is _sage_poly.QQ:
            raise NotImplementedError('embedding of {} into {} has no implemented section', ring, K)
        if (ring is _sage_qqbar.QQbar or ring is _sage_qqbar.AA) and K._emb is None:
            raise ValueError("need a real or complex embedding to convert a non rational element of a number field into an algebraic number")
        if isinstance(ring, _sage_ff.IntegerModRing_) or ring is sa.RR or ring is getattr(sa, "CC", None):
            raise TypeError("Unable to coerce %r to a rational" % (bad,))
        raise NotImplementedError("roots of a polynomial over a number field in %r are not available in sagebrush yet" % (ring,))

    def is_irreducible(self):
        """Whether irreducible over the field (degree at least 1).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^3 - a).is_irreducible(), (y^2 - 5).is_irreducible()
            (True, False)
        """
        if len(self._c) <= 1:
            return False
        if len(self._c) == 2:
            return True
        f = self.factor()
        return len(f) == 1 and f[0][1] == 1

    def __invert__(self):
        """1/self, in the field of fractions.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); R.<y> = K[]; ~y, ~(y + a)
            (1/y, 1/(y + a))
        """
        return self.parent().fraction_field()(1) / self

    def nth_root(self, n):
        """The n-th root, a ValueError where there is none.  Its lowest
        coefficient is 1 when self's is, else the root that the ring of coefficients gives.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); R.<y> = K[]
            sage: (2*y^2).nth_root(2), ((y - a)^3).nth_root(3)
            (a*y, y - a)
        """
        import _sage_nthroot
        return _sage_nthroot.dense_root(self, n)

    def radical(self):
        """The product of the distinct irreducible factors, with the leading
        coefficient over a field of characteristic 0.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); R.<y> = K[]
            sage: (a*y^2*(y + 1)^3).radical(), R(3).radical()
            (a*y^2 + a*y, 3)
        """
        import _sage_nthroot
        return _sage_nthroot.dense_radical(self)

    def squarefree_decomposition(self):
        """The square-free decomposition (as a Factorization).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; ((y - a)^2*(y + a)).squarefree_decomposition()
            (y + a) * (y - a)^2
            sage: (a*(y - a)*(y + a)^2).squarefree_decomposition(), (3*(y - 1)^2).squarefree_decomposition()
            ((a*y - 5) * (y + a)^2, (3) * (y - 1)^2)
        """
        if not self._c:
            raise ArithmeticError("square-free decomposition of 0 is not defined")
        groups = {}
        for g, e in self.factor():
            groups[e] = groups.get(e, self._ring(1)) * g
        unit = self._c[-1]
        if 1 in groups:
            # (Sage keeps the leading coefficient in the part of exponent 1)
            groups[1] = groups[1] * unit
            unit = self._ring._base(1)
        items = sorted(groups.items())
        return NFFactorization([(g, e) for e, g in items], self._ring(unit) if items else unit, self._ring)


def _exact_int(e):
    f = _F(e)
    if f.denominator != 1:
        raise TypeError("non-integral exponent %s" % e)
    return int(f.numerator)


def _rational(c):
    """A field element in Q, as a Fraction (TypeError otherwise)."""
    if any(x != 0 for x in c._c[1:]):
        raise TypeError("%r is not rational" % (c,))
    return _F(c._c[0])


def _coeff_latex(c):
    return c._latex_()


# ---- Sage's order on field elements, for the order of the factors

def _sign_p_q_sqrt(p, q, d):
    """The sign of p + q sqrt(d) (p, q rational, d > 0 not a square)."""
    sp = (p > 0) - (p < 0)
    sq = (q > 0) - (q < 0)
    if sp == 0 or sp == sq:
        return sq if sp == 0 else sp
    if sq == 0:
        return sp
    # opposite signs: compare p^2 with q^2 d
    lhs, rhs = p * p, q * q * d
    if lhs == rhs:
        return 0
    return sp if lhs > rhs else sq


def _element_key(K):
    """A comparison function on elements of K, as Sage orders them."""
    # (Sage orders on its own model, whose root carries the sign of the
    # leading coefficient of the polynomial given: -x^3 + 2's is x^3 + 2, with
    # root -a.  The field's model has root |d| a, so for a negative leading
    # coefficient compare on y -> -y: coordinates c_i (-1)^i, the model's
    # coefficients h_i (-1)^(n - i).)
    s = -1 if K._uf[-1] < 0 else 1
    n = len(K._f) - 1
    if n == 2:
        # The chosen image supersedes the default root.
        from _sage_nf_more import _side
        s = _side(K)
    f = [_F(t) * s ** (n - i) for i, t in enumerate(K._f)]

    def co(x):
        return [_F(t) * s ** i for i, t in enumerate(x._c)]
    if len(f) == 3:
        c0, c1 = f[0], f[1]  # x^2 + c1 x + c0
        disc = c1 * c1 - 4 * c0
        if disc > 0:
            # the larger root (-c1 + sqrt(disc)) / 2: u + v root = (u - v c1/2) + (v/2) sqrt(disc)
            num, den = disc.numerator * disc.denominator, disc.denominator ** 2
            d = _F(num)
            scale = _F(1, disc.denominator)

            def cmp(x, y):
                cx, cy = co(x), co(y)
                u, v = cx[0] - cy[0], cx[1] - cy[1]
                return _sign_p_q_sqrt(u - v * c1 / 2, v / 2 * scale, d)
            return cmp

        def cmp(x, y):
            # (real part, imaginary part) with the root in the upper half-plane
            cx, cy = co(x), co(y)
            u, v = cx[0] - cy[0], cx[1] - cy[1]
            re = u - v * c1 / 2
            if re:
                return 1 if re > 0 else -1
            return (v > 0) - (v < 0)
        return cmp

    def k(x):
        c = co(x)
        while c and c[-1] == 0:
            c.pop()
        return (len(c) - 1, list(reversed(c)))

    def cmp(x, y):
        a, b = k(x), k(y)
        return (a > b) - (a < b)
    return cmp


def _cmp_factor(s, t, cmp):
    (g, e), (h, d) = s, t
    if g.degree() != h.degree():
        return -1 if g.degree() < h.degree() else 1
    if e != d:
        return -1 if e < d else 1
    for a, b in zip(reversed(g._c), reversed(h._c)):
        r = cmp(a, b)
        if r:
            return r
    return 0


class NFFactorization(_FactorizationOrder, list):
    """A factorization of a polynomial over a number field: (factor,
    exponent) pairs and a unit, printed as Sage prints it.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 - 5)
        sage: R.<y> = K[]; F = (a*y^2 - 5*a).factor(); F
        (a) * (y - a) * (y + a)
        sage: list(F), len(F)
        ([(y - a, 1), (y + a, 1)], 2)
    """

    def __init__(self, items, unit, ring):
        list.__init__(self, items)
        self._unit = unit
        self._ring = ring

    def unit(self):
        """The unit (the leading coefficient).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (a*y + a).factor().unit()
            a
        """
        return self._unit

    def __repr__(self):
        parts = []
        for g, e in self:
            s = repr(g)
            if len(self) > 1 or e > 1 or self._unit != 1:
                if " " in s:
                    s = "(" + s + ")"
            parts.append(s if e == 1 else "%s^%d" % (s, e))
        out = " * ".join(parts)
        if self._unit != 1 or not parts:
            out = "(%r) * " % (self._unit,) + out if parts else repr(self._unit)
        return out

    def _latex_(self):
        """LaTeX, as Sage writes it (plain parentheses around the factors).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; latex((-3*(y - a)^3*(y + a)).factor())
            \\left(-3\\right) \\cdot (y + a) \\cdot (y - a)^{3}
        """
        from _sage_expr import latex
        parts = []
        for g, e in self:
            s = str(latex(g))
            if " " in repr(g):
                s = "(%s)" % s
            parts.append(s if e == 1 else "%s^{%d}" % (s, e))
        out = " \\cdot ".join(parts)
        if self._unit != 1:
            u = _coeff_latex(self._unit)
            out = "\\left(%s\\right) \\cdot %s" % (u, out) if parts else u
        return out

    def prod(self):
        """The product of the factorization: value() (as Sage's prod(F)).

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; f = a*y^2 - 5*a; f.factor().prod() == f, prod(f.factor()) == f
            (True, True)
        """
        return self.value()

    def value(self):
        """The product.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; f = a*y^2 - 5*a; f.factor().value() == f
            True
        """
        if not self:
            return self._unit
        r = Polynomial_nf(self._ring, [self._unit])
        for g, e in self:
            r = r * g ** e
        return r

    expand = value

    def universe(self):
        """The polynomial ring.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: K.<a> = NumberField(x^2 - 5)
            sage: R.<y> = K[]; (y^2 - 5).factor().universe()
            Univariate Polynomial Ring in y over Number Field in a with defining polynomial x^2 - 5
        """
        return self._ring
