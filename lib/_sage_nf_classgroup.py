"""Ideal class groups, narrow groups, units and S-units of number fields."""

from fractions import Fraction as _F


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
        from _sage_nf import _sa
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
        from _sage_nf import _exact_int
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
    from _sage_nf import _sa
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
        from _sage_nf import _sa
        from math import prod
        n = prod(self.gens_orders())
        return n or _sa().Infinity

    cardinality = order

    def one(self):
        return self._element(self, [0] * self.ngens())

    def gen(self, i=0):
        from _sage_nf import _exact_int
        i = _exact_int(i, "generator index")
        if not 0 <= i < self.ngens():
            raise IndexError("generator index out of range")
        return self._element(self, [int(j == i) for j in range(self.ngens())])

    def gens(self):
        return tuple(self.gen(i) for i in range(self.ngens()))


def _prime_form_middle(P):
    """Middle coefficient of the norm form for a quadratic degree-one prime."""
    from _sage_nf import _exact_int
    K, a = P._K, P._p
    D = K.discriminant()
    # Write pi = c + r omega, omega = (D mod 2 + sqrt(D))/2.
    # Since (p, pi) has norm p, r is invertible modulo p. Replace
    # pi modulo p by omega + c/r to get the primitive norm form.
    r = _exact_int(P._pi._c[1] * K._nfdata()["index"], "integral coordinate")
    c = _exact_int(_F(P._pi.trace() - r * (D % 2), 2), "integral coordinate")
    return (D % 2) + 2 * (c * pow(r, -1, a) % a)


def _quadratic_form(I):
    """Primitive norm form of a quadratic fractional ideal in an oriented basis."""
    from _sage_nf_ideal import PrimeIdeal
    from _sage_nf import _exact_int
    D = I._K.discriminant()
    if isinstance(I, PrimeIdeal) and I._f == 1:
        a, b = I._p, _prime_form_middle(I)
    else:
        # The lower triangular basis (u,v) has u rational and positive
        # orientation. N(ux+vy)/N(I) is primitive, even for fractional I.
        u, v = I.basis()
        scale = u._c[0] / _F(I.norm())
        a = _exact_int(scale * u._c[0], "leading coefficient")
        b = _exact_int(scale * _F(v.trace()), "middle coefficient")
    return a, b, (b*b - D) // (4*a)


def _imaginary_key(I):
    """Reduced positive form of an imaginary quadratic fractional ideal."""
    D = I._K.discriminant()
    a, b, _ = _quadratic_form(I)
    while True:
        b = a - (a - b) % (2 * a)
        c = (b*b - D) // (4*a)
        if a <= c:
            return (a, abs(b) if a == c else b)
        a, b = c, -b


def _nonprincipal_norm(p, ramified, other=0):
    # At each odd ramified q the norm of an integer is a square mod q.
    # Both possible signs of a generator's norm must be excluded.
    # A primitive norm form is a scalar times a square mod q. Use its
    # other diagonal coefficient if the first vanishes at this prime.
    return all(any(pow(sign * (p if p % q else other), (q-1)//2, q) == q-1
                   for q in ramified) for sign in (1, -1))


def _class_representatives(C):
    """Certified prime representatives for small quadratic groups."""
    from _sage_nf import _sa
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
        return "Fractional ideal class (%s)" % ", ".join(repr(g) for g in self.ideal().gens_reduced())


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
        from _sage_nf_ideal import NumberFieldIdeal
        from _sage_nf import _sa
        if isinstance(ideal, _IdealClass) and ideal.parent() == self:
            return ideal
        if not isinstance(ideal, NumberFieldIdeal):
            ideal = self._K.ideal(ideal)
        if ideal.number_field() is not self._K or not ideal.norm():
            raise TypeError("expected a nonzero ideal of this field")
        zero = [0] * self.ngens()
        # A single stored generator certifies a principal ideal, including
        # an inert prime (p). A general lattice need not be principal.
        if self.is_trivial() or len(ideal._gens) == 1:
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
                a, _, c = _quadratic_form(ideal)
                if _nonprincipal_norm(a, qs, c):
                    return _IdealClass(self, (1,), ideal)
                # The square characters of represented norms, modulo a
                # common sign, are constant on each ordinary class. Our
                # representative for the only other class is certified by
                # a nontrivial character. Require that certificate here.
                self._representatives()
                return _IdealClass(self, zero, ideal)
        if ideal._generator() is not None:
            return _IdealClass(self, zero, ideal)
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
    def __eq__(self, other):
        from _sage_nf import NumberFieldElement
        if isinstance(other, NumberFieldElement):
            return other.parent() is self._group._K and self.value() == other
        return super().__eq__(other)

    def __hash__(self):
        # (a unit equals its value, so it hashes as its value)
        return hash(self.value())

    def value(self):
        return self._group.exp(self._e)


def _quartic_cyclotomic_unit(K):
    """A fundamental unit in each degree-four cyclotomic presentation."""
    from _sage_nf import _cyclotomic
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
    # Pickles written before proof options stored only the field.
    _proof = None
    _unconditional = False
    _prefix = "u"
    _element = _UnitElement

    def __init__(self, K, proof=None, unconditional=False):
        self._K = K
        self._proof = proof
        self._unconditional = unconditional

    def __eq__(self, other):
        return type(other) is type(self) and self._K is other._K

    def __contains__(self, x):
        from _sage_nf import NumberFieldElement
        if isinstance(x, _UnitElement):
            return x.parent() == self
        if not isinstance(x, NumberFieldElement) or x.parent() is not self._K:
            return False
        if x.is_integral() and abs(x.norm()) == 1:
            return True
        if not getattr(self, "_primes", ()):
            return False
        try:
            self.log(x)
            return True
        except ValueError:
            return False

    def gens_orders(self):
        """Torsion order followed by one zero for each free generator."""
        return (self.torsion_generator_order(),) + (0,) * self.rank()

    invariants = gens_orders
    elementary_divisors = gens_orders

    def torsion_generator(self):
        """Generator of the roots of unity, as a group element."""
        return self.gen(0)

    def _torsion_value(self):
        from _sage_nf import _sa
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
        from _sage_nf import _exact_int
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
    from _sage_nf import _sa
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
        if not self._primes:
            return repr(self._units)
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


def _S_unit_group(self, proof, S):
    from _sage_nf_ideal import NumberFieldIdeal, PrimeIdeal, _as_prime_ideal
    U = self.unit_group(proof=proof)
    if S is None:
        S = []
    if not isinstance(S, (list, tuple)):
        S = [S]
    primes = []
    for P in S:
        if not isinstance(P, (PrimeIdeal, NumberFieldIdeal)):
            P = self.ideal(P)
        if P.number_field() is not self or not P.is_prime():
            raise ValueError("expected prime ideals of this field")
        P = _as_prime_ideal(self, P)
        if P in primes:
            raise NotImplementedError("repeated S-primes are unsupported")
        primes.append(P)
    return _SUnitGroup(U, tuple(primes))


def _narrow_class_group(self):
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


# Keep the original pickle paths. The doctest collector uses _defined_in.
for _cls in (_AbelianElement, _AbelianGroup, _IdealClass, ClassGroup, _UnitElement, UnitGroup,
             _SUnitGroup):
    _cls.__module__ = "_sage_nf"
    _cls._defined_in = __name__
del _cls
