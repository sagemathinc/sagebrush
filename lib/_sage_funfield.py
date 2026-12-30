"""Function fields as in Sage: the rational function field k(x) with its places, divisors and Riemann-Roch spaces, and
elliptic curves over it with their reduction (Tate's algorithm in engine/ec-local, over engine/funfield's places).

The statements used, with their proofs, are in engine/funfield/SPEC.md (F1 to F12)."""

from _sage_ec_ff import _FieldCurve
from _sage_ec_qq import KodairaSymbol_class


def _sa():
    import sage_all
    return sage_all


def _is_integers_mod(P):
    """Whether P is the ring Z/n, n > 0 its characteristic (a unique parent, as in Sage)."""
    n = P.characteristic()
    return n > 0 and P is _sa().IntegerModRing(n)


def _whole(n):
    """Whether n is a whole number (a Python int or a Sage Integer, not a bool, a float or a rational)."""
    if isinstance(n, bool):
        return False
    if isinstance(n, int):
        return True
    try:
        return n.parent() is _sa().ZZ
    except AttributeError:
        return False


def _Z(n):
    return _sa().Integer(n)


_FIELDS = {}


def FunctionField(k, names=None):
    """The rational function field over the field k.

    EXAMPLES::

        sage: K.<x> = FunctionField(GF(5)); K
        Rational function field in x over Finite Field of size 5
        sage: f = (x^2 + 1)/(x^3 - x); f, f.factor()
        ((x^2 + 1)/(x^3 + 4*x), x^-1 * (x + 1)^-1 * (x + 4)^-1 * (x + 2) * (x + 3))
        sage: f.divisor()
        Place (1/x)
         - Place (x)
         - Place (x + 1)
         + Place (x + 2)
         + Place (x + 3)
         - Place (x + 4)
        sage: FunctionField(GF(5), 'x') is K, K.genus(), K.constant_field()
        (True, 0, Finite Field of size 5)
    """
    if names is None:
        raise TypeError("FunctionField() needs the name of its variable: K.<x> = FunctionField(k), or FunctionField(k, 'x')")
    if isinstance(names, (tuple, list)):
        names, = names
    if not (hasattr(k, "is_field") and k.is_field()):
        raise TypeError("constant_field must be a field")
    R = _sa().PolynomialRing(k, str(names))
    for K in _FIELDS.get(str(names), ()):
        if K._k is k or K._k == k:
            return K
    K = RationalFunctionField(k, R)
    _FIELDS.setdefault(str(names), []).append(K)
    return K


class RationalFunctionField:
    """k(x), made by FunctionField."""

    def __init__(self, k, R):
        self._k, self._ring, self._F = k, R, R.fraction_field()
        self._x = FunctionFieldElement(self, self._F(R.gen()))

    def __repr__(self):
        return "Rational function field in %s over %s" % (self._ring.variable_name(), self._k)

    def _latex_(self):
        return "%s(%s)" % (_sa().latex(self._k), self._ring.variable_name())

    def __eq__(self, o):
        return self is o or isinstance(o, RationalFunctionField) and self._ring == o._ring

    def __hash__(self):
        return hash(("FunctionField", repr(self)))

    def __reduce__(self):
        return FunctionField, (self._k, str(self._ring.variable_name()))

    def _read(self, x):
        """x in Frac(k[x]), or None if it isn't of this field, of its polynomials or of its constants."""
        if isinstance(x, FunctionFieldElement):
            return x._x if x._K == self else None
        if isinstance(x, (str, list, tuple, dict)) or type(x).__name__ == "Expression":
            return None
        P = x.parent() if hasattr(x, "parent") else None
        if self._foreign(P):
            return None
        if self._through_p(P):
            return self._F(int(x.lift()))
        if P is not None and P not in (self._ring, self._F) and hasattr(P, "variable_name") and P is not self._k and (hasattr(P, "ngens") and hasattr(x, "derivative")):
            return None  # (a polynomial of another ring)
        try:
            return self._F(x)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return None

    def _foreign(self, P):
        """Whether P has a positive characteristic n that no map from it to this field allows: a ring map from P sends 1 to 1,
        so p divides n, where p is this field's characteristic."""
        n = P.characteristic() if hasattr(P, "characteristic") else 0
        p = self.characteristic()
        return bool(n) and (not p or n % p != 0 or (n != p and not self._through_p(P)))

    def _through_p(self, P):
        """Whether P is Z/n with n a multiple of p other than p: its elements come here through their integer (the map Z/n -> Z/p)."""
        n = P.characteristic() if hasattr(P, "characteristic") else 0
        p = self.characteristic()
        return bool(n) and bool(p) and n != p and n % p == 0 and _is_integers_mod(P)

    def __call__(self, x=0):
        """
            sage: K.<x> = FunctionField(GF(5)); K(7), K(GF(5)['x'].gen()), K('x^2 + 1')
            (2, x, x^2 + 1)
            sage: K(GF(7)(3))
            Traceback (most recent call last):
            ...
            TypeError: 3 is of characteristic 7, not 5
            sage: K(Mod(3, 25)), x + Mod(8, 25)
            (3, x + 3)
        """
        P = x.parent() if hasattr(x, "parent") else None
        if self._foreign(P):
            raise TypeError("%s is of characteristic %s, not %s" % (x, P.characteristic(), self.characteristic()))
        if isinstance(x, str):
            return FunctionFieldElement(self, self._F(_sa().sage_eval(x, {self._ring.variable_name(): self._ring.gen()})))
        r = self._read(x)
        if r is None:
            r = self._F(x)  # (which says what is wrong)
        return FunctionFieldElement(self, r)

    def __contains__(self, x):
        return self._read(x) is not None

    def __getitem__(self, names):
        raise NotImplementedError("polynomials over a function field, and so its extensions, are not available in Sagebrush yet")

    def gen(self, n=0):
        if n:
            raise IndexError("Only one generator.")
        return self._x

    def gens(self):
        return (self._x,)

    def _first_ngens(self, n):
        return self.gens()[:n]

    def ngens(self):
        return _Z(1)

    degree = ngens

    def variable_name(self):
        return self._ring.variable_name()

    def variable_names(self):
        return (self.variable_name(),)

    def constant_field(self):
        return self._k

    constant_base_field = exact_constant_field = constant_field

    def base_field(self):
        return self

    base_ring = rational_function_field = base_field

    def field(self):
        return self._F

    def characteristic(self):
        return self._k.characteristic()

    def genus(self):
        return _Z(0)

    def is_field(self, proof=True):
        return True

    def is_finite(self):
        return False

    def is_global(self):
        return bool(self._k.is_finite())

    def is_perfect(self):
        return not self.characteristic()

    def one(self):
        return self(1)

    def zero(self):
        return self(0)

    def random_element(self, *args, **kwds):
        d = 0
        while not d:
            d = self._ring.random_element(*args, **kwds)
        return FunctionFieldElement(self, self._F(self._ring.random_element(*args, **kwds)) / self._F(d))

    # ---- places

    def _perfect(self):
        """Refuse a constant field whose residue fields need not be perfect."""
        if self.characteristic() and not self._k.is_finite():
            raise NotImplementedError("places over %s, which isn't perfect, are not available in Sagebrush" % self._k)

    def _place(self, pi):
        return FunctionFieldPlace(self, pi)

    def place_infinite(self):
        """The pole of x.

            sage: K.<x> = FunctionField(GF(5)); P = K.place_infinite(); P, P.degree(), (x^2/(x^5 + 1)).valuation(P)
            (Place (1/x), 1, 3)
        """
        self._perfect()
        return self._place(None)

    def places_infinite(self, degree=1):
        return [self.place_infinite()] if degree == 1 else []

    def _finite_places(self, d):
        from _packs.funfield import fits, places
        k = self._k
        if not k.is_finite():
            raise NotImplementedError("%s has infinitely many places of each degree; the place of an irreducible polynomial p is K.maximal_order().ideal(p).place()" % self)
        if not fits(k):
            raise NotImplementedError("listing places over a constant field with 2^64 or more elements is not available in Sagebrush")
        if k.is_prime_field():
            return (self._place(self._ring(low + [1])) for low in places(k, d))
        # (Sage's order: that of the field's elements, coefficient after coefficient from the top)
        at = {c: i for i, c in enumerate(k)}
        rows = sorted(places(k, d), key=lambda low: [at[c] for c in reversed(low)])
        return (self._place(self._ring(low + [1])) for low in rows)

    def places_finite(self, degree=1):
        """All finite places of a degree, over a finite field, by trying each monic polynomial.  None is missing: x^(q^d) - x
        is the product of the monic irreducible polynomials whose degree divides d, so their degrees add up to q^d.

            sage: K.<x> = FunctionField(GF(3)); sum(e*len(K.places_finite(e)) for e in divisors(6)) == 3^6
            True
            sage: K.<x> = FunctionField(GF(9, 'a')); K.places_finite(2)[:3], len(K.places(2))
            ([Place (x^2 + a), Place (x^2 + 2*a + 1), Place (x^2 + 2*a)], 36)
        """
        degree = int(degree)
        return list(self._finite_places(degree)) if degree > 0 else []

    def places(self, degree=1):
        """
            sage: K.<x> = FunctionField(GF(3)); K.places(), K.places(2)
            ([Place (1/x), Place (x), Place (x + 1), Place (x + 2)], [Place (x^2 + 1), Place (x^2 + x + 2), Place (x^2 + 2*x + 2)])
        """
        return self.places_infinite(degree) + self.places_finite(degree)

    def get_place(self, degree):
        """The first finite place of the degree.

            sage: K.<x> = FunctionField(GF(2^16, 'a')); K.get_place(1), K.get_place(3) in K.places_infinite()
            (Place (x), False)
            sage: all(K.get_place(d) == K.places_finite(d)[0] for K in (FunctionField(GF(q, 'a'), 'x') for q in (4, 8, 16, 9)) for d in (2, 3, 4))
            True
        """
        d, k = int(degree), self._k
        if d < 1:
            raise ValueError("the degree of a place is at least 1")
        if not k.is_finite() or k.is_prime_field():
            return next(iter(self._finite_places(d)))

        q = k.order()
        # Shapes that are never irreducible, skipped without a test (the order of the list stays):
        # (a) x^d + c when a prime l of d doesn't divide q - 1.  Then y -> y^l is a bijection of F_q (it is one on F_q^*, whose
        #     order is prime to l), so -c = b^l, and x^(d/l) - b divides (x^(d/l))^l - b^l = x^d + c, of smaller degree.
        # (b) x^4 + b x + c with b != 0 in characteristic 2, q a power of 4.  L = x^4 + b x is additive and separable (L' = b),
        #     so its roots V = {0, r, w r, w^2 r} (r^3 = b, w^2 + w + 1 = 0, w in F_4, in F_q) are an F_2-space and the
        #     roots of f = L + c are beta + V.  The Frobenius s(y) = y^q gives s(r)^3 = b, so s(r) = w^i r and s acts on V
        #     as multiplication by w^i.  With s(beta) = beta + v0: if i = 0, s^2(beta) = beta + 2 v0 = beta; otherwise
        #     v0 + w^i v = v has the solution v = v0 / (1 - w^i), a root that s fixes.  Either way s has no orbit of 4 roots,
        #     so f isn't irreducible.
        odd = [l for l in _sa().ZZ(d).prime_divisors() if (q - 1) % l]
        four = d == 4 and k.characteristic() == 2 and k.degree() % 2 == 0

        def never(low):
            rest = low[1:]
            return (odd and not any(rest)) or (four and not any(rest[1:]))

        def polynomials(n):  # (in the order of the list, without making it)
            if n == 0:
                yield []
            else:
                for c in k:
                    for low in polynomials(n - 1):
                        yield low + [c]
        return self._place(next(f for f in (self._ring(low + [1]) for low in polynomials(d) if not never(low)) if f.is_irreducible()))

    def maximal_order(self):
        return MaximalOrder(self, False)

    def maximal_order_infinite(self):
        return MaximalOrder(self, True)

    def divisor_group(self):
        return _Named("Divisor group of %s" % self)

    def place_set(self):
        return _Named("Set of places of %s" % self)


class _Named:
    """A set that is only printed and compared."""
    def __init__(self, name):
        self._name = name

    def __repr__(self):
        return self._name

    def __eq__(self, o):
        return isinstance(o, _Named) and self._name == o._name

    def __hash__(self):
        return hash(self._name)


def _operator(op):
    def f(self, o):
        r = self._K._read(o)
        return NotImplemented if r is None else FunctionFieldElement(self._K, op(self._x, r))

    def g(self, o):
        r = self._K._read(o)
        return NotImplemented if r is None else FunctionFieldElement(self._K, op(r, self._x))
    return f, g


class FunctionFieldElement:
    """An element of k(x), a quotient of polynomials in lowest terms.

    EXAMPLES::

        sage: K.<x> = FunctionField(QQ); f = (x^2 + 1)^3/(x - 1); f.valuation(x^2 + 1)
        3
        sage: f.divisor()
        -5*Place (1/x)
         - Place (x - 1)
         + 3*Place (x^2 + 1)
        sage: x + 1/2, 2*x == x + x, K(0).valuation(K.place_infinite())
        (x + 1/2, True, +Infinity)
    """
    __slots__ = ("_K", "_x")

    def __init__(self, K, x):
        self._K, self._x = K, x

    def __repr__(self):
        return repr(self._x)

    def _latex_(self):
        return _sa().latex(self._x)

    def __reduce__(self):
        return FunctionFieldElement, (self._K, self._x)

    def __hash__(self):
        return hash(self._x)

    def __bool__(self):
        return bool(self._x)

    def __eq__(self, o):
        r = self._K._read(o)
        return NotImplemented if r is None else self._x == r

    __add__, __radd__ = _operator(lambda a, b: a + b)
    __sub__, __rsub__ = _operator(lambda a, b: a - b)
    __mul__, __rmul__ = _operator(lambda a, b: a * b)
    __truediv__, __rtruediv__ = _operator(lambda a, b: a / b)

    def __neg__(self):
        return FunctionFieldElement(self._K, -self._x)

    def __pos__(self):
        return self

    def __pow__(self, n):
        return FunctionFieldElement(self._K, self._K._F(self._x ** n))

    def __invert__(self):
        return FunctionFieldElement(self._K, 1 / self._x)

    inverse = __invert__

    def __call__(self, *args, **kwds):
        return self._x(*args, **kwds)

    def parent(self):
        return self._K

    def element(self):
        return self._x

    def numerator(self):
        return self._x.numerator()

    def denominator(self):
        return self._x.denominator()

    def factor(self):
        return self._x.factor()

    def degree(self):
        """The larger degree of numerator and denominator: [K : k(f)] for f not constant."""
        return max(self.numerator().degree(), self.denominator().degree())

    def is_zero(self):
        return not self._x

    def is_one(self):
        return self._x == 1

    def is_unit(self):
        return bool(self._x)

    def is_constant(self):
        return self.numerator().degree() <= 0 and self.denominator().degree() == 0

    def derivative(self, *args):
        return FunctionFieldElement(self._K, self._K._F(self._x.derivative(*args)))

    def higher_derivative(self, i):
        """The i-th Hasse derivative, D_i(x^n) = binomial(n, i) x^(n-i).

            sage: K.<x> = FunctionField(GF(2)); (x^5).higher_derivative(4), (1/x).higher_derivative(3), (x^2).derivative()
            (x, 1/x^4, 0)
        """
        i = int(i)
        if i < 0:
            raise ValueError("order must be non-negative")
        # D_i(a) = the sum of D_j(b) D_(i-j)(a/b), solved for D_i(a/b)
        binomial, ring = _sa().binomial, self._K._ring
        def hasse(f, j):
            return self._K(ring([binomial(n, j) * c for n, c in enumerate(f.list())][j:]))
        a, b = self.numerator(), self.denominator()
        bs, out = [hasse(b, j) for j in range(i + 1)], []
        for m in range(i + 1):
            r = hasse(a, m)
            for j in range(1, m + 1):
                r -= bs[j] * out[m - j]
            out.append(r / bs[0])
        return out[i]

    def differential(self):
        """
            sage: K.<x> = FunctionField(GF(5)); x.differential(), (x^2).differential(), x.differential().divisor()
            (d(x), (2*x) d(x), -2*Place (1/x))
        """
        return Differential(self.derivative())

    def nth_root(self, n):
        """
            sage: K.<x> = FunctionField(GF(5)); (4*x^2/(x + 1)^4).sqrt(), x.is_square(), (3*x^5).is_nth_power(5)
            (2*x/(x^2 + 2*x + 1), False, True)
        """
        n = int(n)
        if n <= 0:
            raise ValueError("n must be a positive integer")
        r = self._nth_root(n)
        if r is None:
            raise ValueError("%s is not a %s-th power" % (self, n))
        return r

    def _nth_root(self, n):
        """f = c prod p^e with p monic is an n-th power just if n divides each e and c is one: k[x] is factorial, its units k*."""
        if not self._x or n == 1:
            return self
        a, b = self.numerator(), self.denominator()
        c = a.leading_coefficient() / b.leading_coefficient()
        try:
            c = c.nth_root(n)
        except ValueError:
            return None
        r = self._K(c)
        for f, sign in ((a, 1), (b, -1)):
            if f.degree() > 0:
                for p, e in f.factor():
                    if int(e) % n:
                        return None
                    r *= self._K(p.monic()) ** (sign * (int(e) // n))
        return r

    def is_nth_power(self, n):
        n = int(n)
        if n == 0:
            return self.is_one()
        return bool(n > 0 or self._x) and self._nth_root(abs(n)) is not None

    def is_square(self):
        return self.is_nth_power(2)

    def sqrt(self):
        return self.nth_root(2)

    def norm(self):
        return self

    trace = norm

    def list(self):
        return [self]

    def valuation(self, place):
        """At a place, or at an irreducible polynomial.

            sage: K.<x> = FunctionField(GF(5)); [(x^3/(x + 1)).valuation(P) for P in K.places()], x.valuation(x^2 + 2)
            ([-2, 3, -1, 0, 0, 0], 0)
        """
        if not isinstance(place, FunctionFieldPlace):
            r = self._K._read(place)
            if r is None or r.denominator() != 1:
                raise TypeError("a valuation is at a place, or at a polynomial")
            p = r.numerator()
            if p.degree() < 1:
                raise ValueError("a constant polynomial has no valuation")
        else:
            self._K._same(place)
            p = place._pi
        if not self._x:
            return _sa().Infinity
        a, b = self.numerator(), self.denominator()
        return _Z(b.degree() - a.degree() if p is None else a.valuation(p) - b.valuation(p))

    def _divisor(self, zeros=True, poles=True):
        if not self._x:
            raise ValueError("divisor not defined for zero")
        self._K._perfect()
        d = {}
        a, b = self.numerator(), self.denominator()
        n = b.degree() - a.degree()
        if n > 0 and zeros or n < 0 and poles:
            d[self._K._place(None)] = n
        for f, sign, wanted in ((a, 1, zeros), (b, -1, poles)):
            if wanted and f.degree() > 0:
                for p, e in f.factor():
                    d[self._K._place(p.monic())] = sign * int(e)
        return FunctionFieldDivisor(self._K, d)

    def divisor(self):
        """Zeros less poles.

            sage: K.<x> = FunctionField(GF(5)); D = ((x^2 + 2)^3/(x - 1)).divisor(); D.degree(), K(3).divisor()
            (0, 0)
        """
        return self._divisor()

    def divisor_of_zeros(self):
        return self._divisor(poles=False)

    def divisor_of_poles(self):
        return -self._divisor(zeros=False)

    def zeros(self):
        return self.divisor_of_zeros().support()

    def poles(self):
        return self.divisor_of_poles().support()

    def evaluate(self, place):
        """The residue at a place that isn't a pole.

            sage: K.<x> = FunctionField(GF(5)); [(1/(x + 1)).evaluate(P) for P in K.places() if P not in (1/(x + 1)).poles()]
            [0, 1, 4, 2, 3]
        """
        return place.residue_field()[2](self)


def _same(K, place):
    if place._K != K:
        raise TypeError("%s is a place of another field, %s" % (place, place._K))


RationalFunctionField._same = _same


class _Map:
    def __init__(self, source, target, f):
        self._source, self._target, self._f = source, target, f

    def __call__(self, x):
        return self._f(x)

    def domain(self):
        return self._source

    def codomain(self):
        return self._target

    def __repr__(self):
        return "Ring morphism:\n  From: %s\n  To:   %s" % (self._source, self._target)


class FunctionFieldPlace:
    """A place of k(x): a monic irreducible polynomial, or the pole of x.

    EXAMPLES::

        sage: K.<x> = FunctionField(GF(5)); P = K.places_finite(2)[0]; P, P.degree(), P.local_uniformizer()
        (Place (x^2 + 2), 2, x^2 + 2)
        sage: 2*P - K.place_infinite()
        - Place (1/x)
         + 2*Place (x^2 + 2)
    """

    def __init__(self, K, pi):
        self._K, self._pi, self._res = K, pi, None

    def __repr__(self):
        return "Place (%s)" % self.local_uniformizer()

    def _latex_(self):
        return r"\left(%s\right)" % _sa().latex(self.local_uniformizer())

    def _key(self):
        if self._pi is None:
            return (0,)
        c = self._pi.list()
        k = self._K._k
        if k.is_finite() and not k.is_prime_field():
            c = [int(a.to_integer()) for a in c]
        return (self._pi.degree(), c)

    def __eq__(self, o):
        return isinstance(o, FunctionFieldPlace) and self._K == o._K and self._pi == o._pi

    def __hash__(self):
        return hash((self._K, repr(self._pi)))

    def __lt__(self, o):
        return self._key() < o._key() if isinstance(o, FunctionFieldPlace) and self._K == o._K else NotImplemented

    def __gt__(self, o):
        return o < self if isinstance(o, FunctionFieldPlace) else NotImplemented

    def __le__(self, o):
        return self == o or self < o

    def __ge__(self, o):
        return self == o or self > o

    def function_field(self):
        return self._K

    def parent(self):
        return self._K.place_set()

    def degree(self):
        return _Z(1 if self._pi is None else self._pi.degree())

    def is_infinite_place(self):
        return self._pi is None

    def local_uniformizer(self):
        return 1 / self._K.gen() if self._pi is None else self._K(self._pi)

    def prime_ideal(self):
        return FunctionFieldIdeal(MaximalOrder(self._K, self._pi is None), self.local_uniformizer())

    def divisor(self, multiplicity=1):
        return FunctionFieldDivisor(self._K, {self: int(multiplicity)})

    def __add__(self, o):
        return self.divisor() + o

    __radd__ = __add__

    def __sub__(self, o):
        return self.divisor() - o

    def __neg__(self):
        return self.divisor(-1)

    def __mul__(self, n):
        return self.divisor() * n

    __rmul__ = __mul__

    def residue_field(self, name=None):
        """The residue field, the map lifting its elements, and the reduction of what has no pole here.

            sage: K.<x> = FunctionField(GF(5)); P = K.places_finite(2)[0]; k, lift, red = P.residue_field(); k
            Finite Field in z2 of size 5^2
            sage: a = red(1/x); a^2, lift(a), (lift(a) - 1/x).valuation(P) > 0
            (2, 2*x, True)
            sage: red(1/(x^2 + 2))
            Traceback (most recent call last):
            ...
            ValueError: has a pole at the place
        """
        if name is not None:
            return self._make_residue_field(name)
        if self._res is None:
            self._res = self._make_residue_field(None)
        return self._res

    def _make_residue_field(self, name):
        K, k, pi = self._K, self._K._k, self._pi
        if pi is None or pi.degree() == 1:
            field, at, lift = k, None if pi is None else -pi[0], K
        elif k.is_finite():
            d = int(k.degree() * pi.degree())
            field = _finite_field(k.characteristic(), d, name or "z%d" % d, pi if k.is_prime_field() else None)
            # x goes to a root of pi, and u = c_0 + c_1 x + ... is read off by linear algebra over GF(p)
            into = (lambda c: field(c)) if k.is_prime_field() else _embedding(k, field)
            at = field[K.variable_name()]([into(c) for c in pi.list()]).roots(multiplicities=False)[0]
            lift = _lifting(K, field, into, at, pi.degree())
            return self._maps(field, lift, lambda f: _horner([into(c) for c in f.list()], at, field))
        else:
            if k is not _sa().QQ:
                raise NotImplementedError("the residue field of a place of degree %s over %s is not available in Sagebrush yet" % (pi.degree(), k))
            field = _sa().NumberField(pi, name or "a")
            at, lift = field.gen(), lambda c: K(K._ring(field(c).list()))
        return self._maps(field, lift, lambda f: _horner(f.list(), at, field))

    def _maps(self, field, lift, value):
        ring = _Named("Valuation ring at %s" % self)

        def reduce(f):
            f = self._K(f)
            v = f.valuation(self)
            if v < 0:
                raise ValueError("has a pole at the place")
            if v > 0:
                return field(0)
            a, b = f.numerator(), f.denominator()
            if self._pi is None:
                return field(a.leading_coefficient() / b.leading_coefficient())
            return field(value(a) / value(b))
        return field, _Map(field, ring, lambda c: self._K(lift(field(c)))), _Map(ring, field, reduce)


def _finite_field(p, d, name, modulus):
    """GF(p^d) as GF makes it, or by the modulus (else the first irreducible T^d + a T + b) if its own is out of reach."""
    from _sage_ff import ConwaySearchBeyond
    try:
        return _sa().GF(p ** d, name)
    except ConwaySearchBeyond:
        if modulus is None:
            T, s = _sa().GF(p)["T"].gen(), 0
            while modulus is None:
                s += 1
                modulus = next((f for f in (T ** d + a * T + s - a for a in range(s)) if f.is_irreducible()), None)
        return _sa().GF(p ** d, name, modulus=modulus)


def _horner(c, at, field):
    r = field(0)
    for a in reversed(c):
        r = r * at + a
    return r


def _embedding(k, L):
    """k -> L, finite fields: the generator goes to a root of its polynomial."""
    r = L["T"]([L(int(c)) for c in k.modulus().list()]).roots(multiplicities=False)[0]
    return lambda c: _horner([int(a) for a in k(c).list()], r, L)


def _lifting(K, L, into, at, d):
    """The inverse of k[x] -> L, x -> at, on the polynomials of degree < d."""
    k = K._k
    basis = [k(1)]
    while len(basis) < k.degree():
        basis.append(basis[-1] * k.gen())
    p, columns, power = L.characteristic(), [], L(1)
    for _ in range(d):
        columns += [(into(b) * power).list() for b in basis]
        power *= at
    inverse = _sa().matrix(_sa().GF(p), columns).inverse()

    def lift(c):
        v = _sa().vector(_sa().GF(p), c.list()) * inverse
        n = len(basis)
        return K(K._ring([sum((v[i * n + j] * basis[j] for j in range(n)), k(0)) for i in range(d)]))
    return lift


class FunctionFieldDivisor:
    """A formal sum of places.

    EXAMPLES::

        sage: K.<x> = FunctionField(GF(5)); D = 2*K.place_infinite() - K.places_finite(2)[0] + 3*K.places_finite()[1]; D
        2*Place (1/x)
         + 3*Place (x + 1)
         - Place (x^2 + 2)
        sage: D.degree(), D.dimension(), D.basis_function_space()[-1]
        (3, 4, (x^2 + 2)/(x^3 + 3*x^2 + 3*x + 1))
        sage: (3*K.place_infinite()).basis_function_space()
        [x^3, x^2, x, 1]
    """

    def __init__(self, K, data):
        self._K = K
        self._d = {P: n for P, n in sorted(data.items(), key=lambda t: t[0]._key()) if n}

    def __repr__(self):
        out = ""
        for P, n in self._d.items():
            sign, m = "-" if n < 0 else "+", abs(n)
            if not out:
                out = ("%s*%s" % (n, P) if m > 1 else "- %s" % P if n < 0 else "%s" % P)
            else:
                out += "\n %s %s%s" % (sign, "%s*" % m if m > 1 else "", P)
        return out or "0"

    def function_field(self):
        return self._K

    def parent(self):
        return self._K.divisor_group()

    def _other(self, o):
        if isinstance(o, FunctionFieldPlace):
            o = o.divisor()
        if isinstance(o, FunctionFieldDivisor) and o._K == self._K:
            return o
        return FunctionFieldDivisor(self._K, {}) if _whole(o) and o == 0 else None

    def __add__(self, o):
        o = self._other(o)
        if o is None:
            return NotImplemented
        d = dict(self._d)
        for P, n in o._d.items():
            d[P] = d.get(P, 0) + n
        return FunctionFieldDivisor(self._K, d)

    __radd__ = __add__

    def __neg__(self):
        return self * -1

    def __sub__(self, o):
        o = self._other(o)
        return NotImplemented if o is None else self + -o

    def __rsub__(self, o):
        return -self + o

    def __mul__(self, n):
        if not _whole(n):
            return NotImplemented
        return FunctionFieldDivisor(self._K, {P: int(n) * m for P, m in self._d.items()})

    __rmul__ = __mul__

    def __eq__(self, o):
        o = self._other(o)
        return NotImplemented if o is None else self._d == o._d

    def __hash__(self):
        return hash(tuple(self._d.items()))

    def __bool__(self):
        return bool(self._d)

    def __le__(self, o):
        o = self._other(o)
        return NotImplemented if o is None else (o - self).is_effective()

    def __ge__(self, o):
        o = self._other(o)
        return NotImplemented if o is None else (self - o).is_effective()

    def degree(self):
        return _Z(sum(n * int(P.degree()) for P, n in self._d.items()))

    def support(self):
        return list(self._d)

    def list(self):
        return [(P, _Z(n)) for P, n in self._d.items()]

    def dict(self):
        return dict(self.list())

    def multiplicity(self, P):
        return _Z(self._d.get(P, 0))

    valuation = multiplicity

    def is_effective(self):
        return all(n > 0 for n in self._d.values())

    def numerator(self):
        return FunctionFieldDivisor(self._K, {P: n for P, n in self._d.items() if n > 0})

    def denominator(self):
        return FunctionFieldDivisor(self._K, {P: -n for P, n in self._d.items() if n < 0})

    def dimension(self):
        """The dimension of L(D) over the constant field: deg D + 1, or 0 for a negative degree (F7)."""
        return max(self.degree() + 1, _Z(0))

    def basis_function_space(self):
        """L(D), the f with div(f) + D >= 0: x^i/h, h the product of the finite places' polynomials (F7)."""
        h = self._K(1)
        for P, n in self._d.items():
            if P._pi is not None:
                h *= self._K(P._pi) ** n
        x = self._K.gen()
        return [x ** i / h for i in range(int(self.degree()), -1, -1)]

    def is_principal(self):
        """Whether D = div(f) for some f: exactly those of degree 0, the genus being 0 (F6)."""
        return self.degree() == 0


class Differential:
    """f d(x)."""

    def __init__(self, f):
        self._f = f

    def __repr__(self):
        x = self._f.parent().variable_name()
        if not self._f:
            return "0"
        if self._f == 1:
            return "d(%s)" % x
        return "(%s) d(%s)" % (self._f, x)

    def __eq__(self, o):
        return isinstance(o, Differential) and self._f == o._f

    def __hash__(self):
        return hash(("d", self._f))

    def __add__(self, o):
        return Differential(self._f + o._f) if isinstance(o, Differential) else NotImplemented

    def __sub__(self, o):
        return Differential(self._f - o._f) if isinstance(o, Differential) else NotImplemented

    def __neg__(self):
        return Differential(-self._f)

    def __rmul__(self, g):
        return Differential(self._f * g)

    __mul__ = __rmul__

    def __bool__(self):
        return bool(self._f)

    def parent(self):
        return _Named("Space of differentials of %s" % self._f.parent())

    def divisor(self):
        """div(f) - 2 oo (F8)."""
        return self._f.divisor() - 2 * self._f.parent().place_infinite()


class MaximalOrder:
    """The integral closure of k[x] in k(x), k[x] itself, or that of the ring of the infinite place.

    EXAMPLES::

        sage: K.<x> = FunctionField(GF(5)); O = K.maximal_order(); O.ideal(x^2 + 2, x^3), 1/x in O
        (Ideal (1) of Maximal order of Rational function field in x over Finite Field of size 5, False)
        sage: K.maximal_order_infinite().ideal(x^2, 1/x)
        Ideal (x^2) of Maximal infinite order of Rational function field in x over Finite Field of size 5
        sage: QQx.<x> = FunctionField(QQ); P = QQx.maximal_order().ideal(x^2 + 1).place(); P, P.residue_field()[0]
        (Place (x^2 + 1), Number Field in a with defining polynomial x^2 + 1)
    """

    def __init__(self, K, infinite):
        self._K, self._infinite = K, infinite

    def __repr__(self):
        return "Maximal %sorder of %s" % ("infinite " if self._infinite else "", self._K)

    def __eq__(self, o):
        return isinstance(o, MaximalOrder) and (self._K, self._infinite) == (o._K, o._infinite)

    def __hash__(self):
        return hash(repr(self))

    def function_field(self):
        return self._K

    fraction_field = function_field

    def basis(self):
        return (self._K(1),)

    def __contains__(self, f):
        if self._K._read(f) is None:
            return False
        f = self._K(f)
        return f.denominator().degree() >= f.numerator().degree() if self._infinite else f.denominator().degree() == 0

    def ideal(self, *gens):
        if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
            gens = gens[0]
        gens = [g for g in map(self._K, gens) if g]
        if not gens:
            return FunctionFieldIdeal(self, self._K(0))
        if self._infinite:
            n = min(g.denominator().degree() - g.numerator().degree() for g in gens)
            return FunctionFieldIdeal(self, self._K.gen() ** -n)
        # (g_i/d) = (gcd(g_i)/d)
        d = gens[0].denominator()
        for g in gens[1:]:
            d = d * (g.denominator() // d.gcd(g.denominator()))
        h = self._K._ring(0)
        for g in gens:
            h = h.gcd((g * d).numerator())
        return FunctionFieldIdeal(self, self._K(h.monic()) / self._K(d.monic()))

    def prime_ideal(self):
        if not self._infinite:
            raise AttributeError("the finite maximal order has many prime ideals")
        return self.ideal(1 / self._K.gen())


class FunctionFieldIdeal:
    """A fractional ideal of a maximal order: principal, given by its generator (F9)."""

    def __init__(self, O, g):
        self._O, self._g = O, g

    def __repr__(self):
        return "Ideal (%s) of %s" % (self._g, self._O)

    def ring(self):
        return self._O

    def gen(self, i=0):
        return self._g

    def gens(self):
        return (self._g,)

    def __eq__(self, o):
        return isinstance(o, FunctionFieldIdeal) and (self._O, self._g) == (o._O, o._g)

    def __hash__(self):
        return hash((self._O, self._g))

    def __contains__(self, f):
        return self._O._K(f) / self._g in self._O if self._g else not self._O._K(f)

    def __mul__(self, o):
        g = o._g if isinstance(o, FunctionFieldIdeal) and o._O == self._O else self._O._K._read(o)
        return NotImplemented if g is None else self._O.ideal(self._g * g)

    __rmul__ = __mul__

    def __truediv__(self, o):
        return self * o ** -1 if isinstance(o, FunctionFieldIdeal) else NotImplemented

    def __add__(self, o):
        return self._O.ideal(self._g, o._g) if isinstance(o, FunctionFieldIdeal) and o._O == self._O else NotImplemented

    def __pow__(self, n):
        return self._O.ideal(self._g ** n)

    def divisor(self):
        """The divisor of the generator at the places of this order."""
        d = self._g.divisor()._d
        return FunctionFieldDivisor(self._O._K, {P: n for P, n in d.items() if (P._pi is None) == self._O._infinite})

    def is_prime(self):
        if not self._g:
            return True
        d = self.divisor()._d
        return list(d.values()) == [1]

    def place(self):
        """The place of a prime ideal."""
        if self._g:
            d = self.divisor()._d
            if list(d.values()) == [1]:
                return next(iter(d))
        raise TypeError("not a prime ideal")

    def factor(self):
        """
            sage: K.<x> = FunctionField(GF(5)); F = K.maximal_order().ideal((x^2 - 1)/x).factor()
            sage: [(p.gen(), e) for p, e in F], F.value().gen()
            ([(x, -1), (x + 1, 1), (x + 4, 1)], (x^2 + 4)/x)
        """
        return IdealFactorization((P.prime_ideal(), _Z(n)) for P, n in self.divisor()._d.items())


class IdealFactorization(list):
    """Prime ideals with their exponents, in the places' order."""

    def __repr__(self):
        return " * \n".join("(%s)" % p + ("^%s" % e if e != 1 else "") for p, e in self) or "1"

    def unit(self):
        return _Z(1)

    def value(self):
        r = _Z(1)
        for p, e in self:
            r = p ** e * r
        return r


# ---- elliptic curves over k(x)

class LocalReduction:
    """What Tate's algorithm finds at a place of an elliptic curve over a function field."""

    def __init__(self, place, kind, f, c, split, v):
        self._place, self._kind, self._f, self._c, self._split, self._v = place, kind, f, c, split, v

    def __repr__(self):
        if self._kind == "I0":
            return "Local data at %s: good reduction" % self._place
        return "Local data at %s: Kodaira type %s, conductor exponent %s, Tamagawa number %s, minimal discriminant valuation %s" % (
            self._place, self._kind, self._f, self._c, self._v)

    def __eq__(self, o):
        return isinstance(o, LocalReduction) and self.__dict__ == o.__dict__

    def __hash__(self):
        return hash((self._place, self._kind, self._f))

    def place(self):
        return self._place

    def kodaira_symbol(self):
        return KodairaSymbol_class(self._kind)

    def conductor_valuation(self):
        return _Z(self._f)

    def tamagawa_number(self):
        return _Z(self._c)

    def discriminant_valuation(self):
        return _Z(self._v)

    def has_good_reduction(self):
        return self._kind == "I0"

    def has_bad_reduction(self):
        return self._kind != "I0"

    def has_multiplicative_reduction(self):
        return self._split is not None

    def has_split_multiplicative_reduction(self):
        return self._split is True

    def has_nonsplit_multiplicative_reduction(self):
        return self._split is False

    def has_additive_reduction(self):
        return self._kind != "I0" and self._split is None

    def bad_reduction_type(self):
        """1 split, -1 nonsplit, 0 additive, None good."""
        return None if self._kind == "I0" else _Z({True: 1, False: -1, None: 0}[self._split])


class EllipticCurve_function_field(_FieldCurve):
    """An elliptic curve over k(x).  Over a finite k its reduction at every place is there.

    EXAMPLES::

        sage: K.<t> = FunctionField(GF(5)); E = EllipticCurve([t, 1]); E
        Elliptic Curve defined by y^2 = x^3 + t*x + 1 over Rational function field in t over Finite Field of size 5
        sage: E.discriminant(), E.j_invariant()
        (t^3 + 3, 3*t^3/(t^3 + 3))
        sage: E.conductor()
        2*Place (1/t)
         + Place (t + 2)
         + Place (t^2 + 3*t + 4)
        sage: E.local_data(K.place_infinite())
        Local data at Place (1/t): Kodaira type III*, conductor exponent 2, Tamagawa number 2, minimal discriminant valuation 9

    Over the fractions of k[t] the same::

        sage: R.<t> = GF(5)[]; E = EllipticCurve(Frac(R), [t, 1]); E.base_field(), E.conductor().degree()
        (Fraction Field of Univariate Polynomial Ring in t over Finite Field of size 5, 5)

    In characteristic 2 and 3 the conductor's exponents have no bound::

        sage: K.<t> = FunctionField(GF(2)); EllipticCurve([1, 0, 0, 0, 1/t^7]).conductor()
        Place (1/t)
         + 9*Place (t)
    """

    def __init__(self, K, a, R=None):
        self._K, self._bad = K, None
        super().__init__(K if R is None else R, a)  # (R: Frac(k[x]), where the coefficients are then)

    def __reduce__(self):
        return EllipticCurve_function_field, (self._K, self._a, self._R)

    def __call__(self, *args):
        raise NotImplementedError("points on elliptic curves over %s are not available in Sagebrush yet" % self._R)

    def _reductions(self):
        if self._bad is None:
            self._bad, = elliptic_curve_reductions([self])
        return self._bad

    def bad_reduction(self):
        """The local data at each place of bad reduction.  None is missing: the infinite place and every irreducible factor of the
        discriminant of a model with polynomial coefficients are looked at."""
        return list(self._reductions())

    def local_data(self, place=None):
        """At a place, or at an irreducible polynomial; without one, at each place of bad reduction."""
        if place is None:
            return self.bad_reduction()
        if not isinstance(place, FunctionFieldPlace):
            place = self._K.maximal_order().ideal(place).place()
        self._K._same(place)
        for d in self._reductions():
            if d.place() == place:
                return d
        return LocalReduction(place, "I0", 0, 1, None, 0)

    def conductor(self):
        """A divisor."""
        return FunctionFieldDivisor(self._K, {d.place(): d._f for d in self._reductions()})

    def minimal_discriminant(self):
        """The divisor of the minimal discriminant: at each place that of a model minimal there. 12 divides its degree."""
        return FunctionFieldDivisor(self._K, {d.place(): d._v for d in self._reductions()})

    def kodaira_symbol(self, place):
        return self.local_data(place).kodaira_symbol()

    def tamagawa_number(self, place):
        return self.local_data(place).tamagawa_number()

    def tamagawa_numbers(self):
        return [d.tamagawa_number() for d in self._reductions()]

    def tamagawa_product(self):
        n = _Z(1)
        for d in self._reductions():
            n *= d.tamagawa_number()
        return n

    def has_good_reduction(self, place):
        return self.local_data(place).has_good_reduction()

    def has_bad_reduction(self, place):
        return self.local_data(place).has_bad_reduction()


def elliptic_curve_reductions(curves, threads=None):
    """The local data at the bad places of many curves over one function field over a finite field, in one call: a list for each
    curve, in the curves' order.  Uses all processors where there are threads; threads=N or SAGEBRUSH_THREADS=N limits it.

        sage: from _sage_funfield import elliptic_curve_reductions
        sage: K.<t> = FunctionField(GF(7)); [len(r) for r in elliptic_curve_reductions([EllipticCurve([t, a]) for a in (1, 2)], threads=1)]
        [2, 4]
    """
    if threads is not None and not (_whole(threads) and threads >= 1):
        raise ValueError("threads must be a positive integer")
    curves = list(curves)
    if not curves:
        return []
    K = curves[0]._K
    if any(E._K != K for E in curves):
        raise ValueError("the curves aren't over one field")
    from _packs.funfield import bad_places, fits
    k = K._k
    K._perfect()
    if not k.is_finite():
        raise NotImplementedError("the reduction of elliptic curves over %s is not available in Sagebrush yet" % K)
    if not fits(k):
        raise NotImplementedError("the reduction of elliptic curves over a constant field with 2^64 or more elements is not available in Sagebrush")
    rows = bad_places(k, [[f.list() for a in E.a_invariants() for f in (a.numerator(), a.denominator())] for E in curves])
    made = lambda low: K._place(None if low is None else K._ring(low + [1]))
    out = [[LocalReduction(made(low), *rest) for low, *rest in row] for row in rows]
    for row in out:
        row.sort(key=lambda d: d.place()._key())
    return out
