"""Sage's Dirichlet characters: DirichletGroup, its characters and their Gauss
sums, and the Kronecker characters; loaded the first time one is used.  Their
values are elements of the group's base ring.
"""

from fractions import Fraction as _Fr
import sys as _sys
from _sage_modular import _check_list, _factor, _gcd, _lcm, _phi, _qfrac, _unit_gens


def _cyclotomic_sum(m, terms):
    """The sum of c zeta_m^k over the terms (k, c), an element of CyclotomicField(m)."""
    from sage_all import CyclotomicField
    from _sage_nf_more import _cyclo_fold
    K = CyclotomicField(m)
    return K._element_class(K, [_Fr(c) for c in _cyclo_fold([(k % m, c) for k, c in terms], m)])


def _orbit_exponents(m, lam, p=None):
    """Units modulo m, or the powers of p modulo m (the Galois group of a field of
    characteristic p), in the integer set traversal order seen in Sage 10.10.

    The JS runtime visits sets in insertion order. For these small positive
    hashes use CPython's set slots, including its linear and perturbed probes.
    """
    from _sage_modsym import _Charge, _reserve
    count = _phi(m)
    _reserve(_Charge("Dirichlet character orbit"), count * 8, m.bit_length())
    # Reduce the group's automorphisms modulo the character order.
    # The first lift of a residue need not be the residue itself.
    mask, slots, seen = 7, {}, set()

    def insert(a):
        i, h = a & mask, a
        while i in slots:
            if i + 9 <= mask:
                free = next((j for j in range(i + 1, i + 10) if j not in slots), None)
                if free is not None:
                    i = free
                    break
            h >>= 5
            i = (5 * i + 1 + h) & mask
        slots[i] = a

    u = 0
    while u < lam:
        u += 1
        a = u % m if p is None else pow(p, u - 1, m)
        if a in seen:
            if p is None:
                continue
            break
        if p is None and _gcd(u, lam) != 1:
            continue
        seen.add(a)
        insert(a)
        if len(slots) * 5 >= mask * 3:
            # Reinsert in slot order on growth, as for a CPython set.
            old, slots = slots, {}
            mask = (4 if len(old) <= 50000 else 2) * (mask + 1) - 1
            for i in sorted(old):
                insert(old[i])
        if len(seen) == count:
            break
    return [slots[i] for i in sorted(slots)]


class DirichletCharacter:
    """A Dirichlet character mod N, by its values zeta_lambda^e_i on Sage's
    generators of (Z/N)^* (lambda the exponent of the group).

    EXAMPLES::

        sage: chi = DirichletGroup(7).gen(); chi
        Dirichlet character modulo 7 of conductor 7 mapping 3 |--> zeta6
        sage: chi.order(), chi.conductor(), chi.is_odd()
        (6, 7, True)
    """

    def __init__(self, group, exps):
        self._G = group
        self._e = tuple(int(x) % group._lam for x in exps)
        self._known = {}  # values computed before

    def __getstate__(self):
        return {"_G": self._G, "_e": self._e}

    def __setstate__(self, state):
        self.__dict__.update(state, _known={})
        G = self._G
        if G._pickled_exponent:
            # (exponents then were those of e^(2 pi i/lambda), not of the group's own root)
            step = pow(G._root_phase(), -1, G._lam) if G._lam > 1 else 0
            self._e = tuple(e * G._lam // G._pickled_exponent * step % G._lam for e in self._e)

    def parent(self):
        """The Dirichlet group of the character.

        EXAMPLES::

            sage: DirichletGroup(7).gen().parent()
            Group of Dirichlet characters modulo 7 with values in Cyclotomic Field of order 6 and degree 2
        """
        return self._G

    def modulus(self):
        """The modulus.

        EXAMPLES::

            sage: DirichletGroup(7).gen().modulus()
            7
        """
        return self._G._N

    def _sagebrush_chi(self):
        G = self._G
        if G._finite:
            raise NotImplementedError("modular forms with finite-field-valued Dirichlet characters")
        # (over the exponent of the units, as the engine expects: a given root can have a larger order)
        lam = 1
        for _, o in G._gens:
            lam = _lcm(lam, o)
        return [lam, [g for g, _ in G._gens], [int(t * lam) for t in self._phases()]]

    def order(self):
        """The order of the character.

        EXAMPLES::

            sage: [chi.order() for chi in DirichletGroup(7)]
            [1, 6, 3, 2, 3, 6]
        """
        lam = self._G._lam
        g = lam
        for e in self._e:
            g = _gcd(g, e)
        return lam // g

    def conductor(self):
        """The conductor: the least modulus the character is induced from.

        EXAMPLES::

            sage: [chi.conductor() for chi in DirichletGroup(12)]
            [1, 4, 3, 12]
        """
        # The conductor is the product of the local conductors. A local
        # character factors through the least quotient whose kernel it kills.
        conductor = 1
        for exp, (p, e), (g, _) in zip(self._e, self._G._gen_primes, self._G._gens):
            if not exp:
                continue
            order = self._G._lam // _gcd(self._G._lam, exp)
            if p == 2:
                local = 4 if g % (p ** e) == p ** e - 1 else 4 * order
                conductor = conductor * local // _gcd(conductor, local)
            else:
                local = p
                while order % p == 0:
                    order //= p
                    local *= p
                conductor *= local
        return conductor

    def is_trivial(self):
        """Whether the character is trivial.

        EXAMPLES::

            sage: [chi.is_trivial() for chi in DirichletGroup(5)]
            [True, False, False, False]
        """
        return self.order() == 1

    def base_ring(self):
        """The ring the values are in, that of the character's group.

        EXAMPLES::

            sage: DirichletGroup(5).gen().base_ring(), kronecker_character(5).base_ring()
            (Cyclotomic Field of order 4 and degree 2, Rational Field)
        """
        return self._G.base_ring()

    def __call__(self, a):
        """The value chi(a), an element of a cyclotomic field (0 if gcd(a, N) > 1).

        EXAMPLES::

            sage: chi = DirichletGroup(5).gen()
            sage: [chi(a) for a in range(5)]
            [0, 1, zeta4, -zeta4, -1]
        """
        n = self._G._N
        if isinstance(a, int):
            v = self._known.get(a % n)
            if v is not None:
                return v
        from fractions import Fraction
        from operator import index
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(a, ff.IntegerMod):
            a = a._reduce_modulo(n)
        elif isinstance(a, Fraction):
            from _sage_ff import Zmod
            a = int(Zmod(n)(a))
        else:
            a = index(a % n)
        v = self._known.get(a)
        if v is None:
            exponent = self._value_exponent(a)
            v = self._G._zero() if exponent is None else self._G._value(exponent)
            if len(self._known) < 4096:
                self._known[a] = v
        return v

    def _value_exponent(self, a):
        """k with self(a) = zeta^k, zeta the group's root of unity; None if a is not a unit. In each
        cyclic factor the logarithm is found modulo the order r of the character there, by steps in
        the subgroup of order r (one or two for a quadratic character of any modulus)."""
        N, lam = self._G._N, self._G._lam
        a %= N
        if _gcd(a, N) != 1:
            return None
        total = 0
        for (g, order), (p, e), ei in zip(self._G._gens, self._G._gen_primes, self._e):
            if not ei:
                continue
            q = p ** e
            if p == 2 and (e == 2 or g % q == q - 1):
                total += 0 if a % 4 == 1 else ei
                continue
            r = lam // _gcd(lam, ei)
            x = a % q
            if p == 2 and x % 4 == 3:
                x = q - x
            x, h = pow(x, order // r, q), pow(g % q, order // r, q)
            t = 1 % q
            for k in range(r):
                if t == x:
                    break
                t = t * h % q
            else:
                raise ValueError("discrete log failed")
            total += ei * k
        return total % lam

    def _space_root(self):
        """The engine's primitive root e^(2 pi i/m), m the order, in the coefficient field of the
        character's spaces."""
        from _sage_modular import _character_ring, _field_order
        m, G = self.order(), self._G
        if G._custom_field() or _field_order(self) == G._field():
            if getattr(G._base, "_cyclotomic_order", None):
                from _sage_nf import CyclotomicField
                return G._base(CyclotomicField(m).gen())
            return G._root(m)
        return _character_ring(self).gen()

    def _space_value(self, a):
        """The value at a in the coefficient field of the character's spaces."""
        e = self._value_exponent(a)
        if e is None:
            return 0
        m, lam = self.order(), self._G._lam
        j = e * self._G._root_phase() % lam * m // lam
        return (-1) ** j if m <= 2 else self._space_root() ** j

    def values(self):
        """The values chi(0), ..., chi(N - 1).

        EXAMPLES::

            sage: DirichletGroup(5).gen().values()
            [0, 1, zeta4, -zeta4, -1]
        """
        n = self.modulus()
        _check_list(n, n, "The values of a character")
        return [self(a) for a in range(n)]

    def is_even(self):
        """Whether chi(-1) = 1.

        EXAMPLES::

            sage: [chi.is_even() for chi in DirichletGroup(5)]
            [True, False, True, False]
        """
        return self._value_exponent(-1) == 0

    def is_odd(self):
        """Whether chi(-1) = -1.

        EXAMPLES::

            sage: [chi.is_odd() for chi in DirichletGroup(5)]
            [False, True, False, True]
        """
        # (in characteristic 2 -1 is 1, and every character is both)
        return not self.is_even() or self._G._finite and self._G._base.characteristic() == 2

    def __mul__(self, other):
        if not isinstance(other, DirichletCharacter):
            return NotImplemented
        if self._G == other._G:
            return DirichletCharacter(self._G, [a + b for a, b in zip(self._e, other._e)])
        if self.modulus() == other.modulus():
            for left, right in ((self, other), (other, self)):
                if left._G._has_coercion_from(right._G):
                    return left * left._G(right)
        from _sage_ff import _no_coercion
        _no_coercion("*", self, other)

    def __pow__(self, n):
        from _sage_ff import IntegerMod
        import sage_all as sa
        modulus = self._G._lam
        if isinstance(n, IntegerMod):
            modulus = _gcd(modulus, int(n.parent().characteristic()))
        if isinstance(n, int) or (isinstance(n, IntegerMod) and modulus > 1):
            power = int(n) % modulus
            return DirichletCharacter(self._G, [(power * e) % modulus for e in self._e])
        if type(n).__name__ == "Expression":
            raise TypeError("Unable to coerce entries (=%s) to coefficients in Symbolic Ring" % list(self._e))
        modulus = self._G._lam
        kind = "Vector space of dimension" if sa.is_prime(modulus) else "Ambient free module of rank"
        module = "%s %d over Ring of integers modulo %d" % (kind, len(self._e), modulus)
        raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (sa.parent(n), module))

    def __invert__(self):
        return self ** -1

    def __eq__(self, other):
        """Whether the characters are the same function, their values compared in the group that the
        other group coerces into (never equal without such a coercion, as in Sage).

        EXAMPLES::

            sage: chi = DirichletGroup(3).gen(); chi == kronecker_character(-3), len({chi, kronecker_character(-3)})
            (True, 1)
            sage: DirichletGroup(5).gen() == DirichletGroup(5, CyclotomicField(8)).gen()
            True
        """
        if not isinstance(other, DirichletCharacter):
            return False
        G, H = self._G, other._G
        if G is H or G == H:
            return self._e == other._e
        if G._N != H._N:
            return False
        for a, b in ((self, other), (other, self)):
            if a._G._has_coercion_from(b._G):
                if not a._G._finite and not b._G._finite:
                    return a._embedded_phases() == b._embedded_phases()
                try:
                    return a._e == a._G(b)._e
                except (TypeError, ValueError):
                    return False
        return False

    def _phases(self):
        """For each generator the t with value e^(2 pi i t), 0 <= t < 1."""
        lam, phase = self._G._lam, self._G._root_phase()
        return tuple(_Fr(phase * e % lam, lam) for e in self._e)

    def _embedded_phases(self):
        """The same with the values as complex numbers, by the embedding of a number field."""
        return tuple(self._embedded_phase(e) for e in self._e)

    def _embedded_phase(self, e):
        """The t in [0, 1) with the group's root to the power e equal to e^(2 pi i t)."""
        G = self._G
        return _Fr(G._embedded_root_phase() * e % G._lam, G._lam)

    def __hash__(self):
        # (equal characters over different rings hash alike: a value in a finite field, equal only to
        # one in ZZ or in the same field, by its order)
        if self._G._finite:
            lam = self._G._lam
            return hash(("chi", self._G._N, tuple(_Fr(int(e != 0), lam // _gcd(lam, e)) for e in self._e)))
        return hash(("chi", self._G._N, self._embedded_phases()))

    def galois_orbit(self, sort=True):
        """The conjugates of the character by the automorphisms of its field of values, in Sage's order.

        EXAMPLES::

            sage: [c(3) for c in DirichletGroup(7).gen().galois_orbit()], [c(2) for c in DirichletGroup(5).gen().galois_orbit()]
            ([-zeta6 + 1, zeta6], [-zeta4, zeta4])
        """
        G = self._G
        p = int(G._base.characteristic()) if G._finite else None
        orbit = ([self] if p and G._base.order() == p else
                 [self ** a for a in _orbit_exponents(self.order(), G._lam, p)])
        if sort:
            orbit.sort(key=self._G._orbit_key)
        return orbit

    def _values_repr(self, m=None):
        """The values on the generators, in Q(zeta_m) (the group's field
        by default)."""
        G = self._G
        if m is None or m > 2 and (G._custom_field() or m == G._field()):
            return [repr(self._G._value(e)) for e in self._e]
        lam = self._G._lam
        phase = self._G._root_phase()
        if m <= 2:
            return [repr((-1) ** ((phase * e % lam) * 2 // lam)) for e in self._e]
        return [repr(_cyclotomic_sum(m, [((phase * e % lam) * m // lam, 1)])) for e in self._e]

    def primitive_character(self):
        """The character of conductor modulus which induces this character."""
        return self.restrict(self.conductor())

    def extend(self, M):
        """Induce the character to a multiple of its modulus."""
        from sage_all import Integer
        M = Integer(M)
        if M % self.modulus():
            raise ArithmeticError("M(=%s) must be a multiple of the modulus(=%s)" % (M, self.modulus()))
        return DirichletGroup(M, self._G.base_ring())(self)

    def restrict(self, M):
        """Descend to a divisor of the modulus which is a multiple of the conductor."""
        from sage_all import Integer
        M = Integer(M)
        if self.modulus() % M:
            raise ValueError("M(=%s) must divide the modulus(=%s)" % (M, self.modulus()))
        D = self.conductor()
        if M % D:
            raise ValueError("conductor(=%s) must divide M(=%s)" % (D, M))
        return DirichletGroup(M, self._G.base_ring())(self)

    def gauss_sum(self, a=1):
        """The exact sum of chi(r) times zeta_N^(a*r) over residues r modulo N."""
        from sage_all import ZZ, _refuse_decimal
        _refuse_decimal(a)
        if self._G._finite or self._G._base is ZZ or self._G._custom_field():
            raise NotImplementedError("Gauss sums only currently implemented when the base ring is a cyclotomic field, QQ, QQbar, or a complex field")
        a, n, lam = _qfrac(a), self.modulus(), self._G._lam
        if a.denominator != 1 and n > 1:
            from fractions import Fraction
            from sage_all import I, QQ, SR, exp, pi
            # Each term needs one rational phase, even for large denominators.
            _check_list(lam * n * a.denominator, n, "The terms of a symbolic Gauss sum")
            phase = self._G._root_phase()
            turn = 2 * pi * I
            total = SR(0)
            for r in range(n):
                exponent = self._value_exponent(r)
                if exponent is not None:
                    angle = (Fraction(exponent * phase, lam) + a * r / n) % 1
                    total += exp(turn * QQ(angle))
            return total
        m = _lcm(lam, n)
        additive_step = a.numerator * (m // n)
        _check_list(m, m, "The coefficients of a Gauss sum")
        coeffs = [0] * m
        phase = self._G._root_phase()
        for r in range(n):
            exp = self._value_exponent(r)
            if exp is not None:
                coeffs[(exp * phase * (m // lam) + additive_step * r) % m] += 1
        return _cyclotomic_sum(m, ((k, c) for k, c in enumerate(coeffs) if c))

    def gauss_sum_numerical(self, prec=53, a=1):
        """The Gauss sum in the complex field of precision prec."""
        from sage_all import ComplexField, QQ, _refuse_decimal
        from _sage_real import ComplexField_
        _refuse_decimal(a)
        if self._G._finite or self._G._custom_field():
            raise NotImplementedError("complex Gauss sums of Dirichlet characters with values in %r" % self._G._base)
        C = ComplexField(prec)
        a, n, lam = _qfrac(a), self.modulus(), self._G._lam
        if not a:
            return C(0 if any(self._e) else _phi(n))
        work = ComplexField_(int(C.precision()) + 12)
        phase = self._G._root_phase()
        turn = 2 * work.pi() * work.gen()
        total = work(0)
        for r in range(n):
            exp = self._value_exponent(r)
            if exp is not None:
                angle = QQ((exp * phase % lam, lam)) + QQ((a * r / n) % 1)
                total += (turn * angle).exp()
        return C(total.real(), total.imag())

    def __repr__(self):
        vals = self._values_repr()
        maps = ", ".join("%d |--> %s" % (g, v) for (g, _), v in zip(self._G._gens, vals))
        if not maps:  # (modulus 1 or 2: no generators, and Sage says no "mapping")
            return "Dirichlet character modulo %d of conductor %d" % (self._G._N, self.conductor())
        return "Dirichlet character modulo %d of conductor %d mapping %s" % (self._G._N, self.conductor(), maps)


_SUBFIELDS = {}  # (L, K): whether K lies in L


def _image(K, x):
    """The element x of the embedded number field K as an algebraic number."""
    import _sage_qqbar as q
    return q._embed_nf(K._to_user(x._c), K._chosen_root())


def _lies_in(K, L, normal):
    """Whether the embedded number field K lies in L, as fields of complex numbers (normal: one of them is
    a normal field, so any map of K into L shows it)."""
    return any(normal or _image(L, f(K.gen())) == K._chosen_root() for f in K.embeddings(L))


class DirichletGroup:
    """The Dirichlet characters modulo N with values in the given base ring.

    The default is Q(zeta_lambda), where lambda is the exponent of the group
    of units modulo N.

    EXAMPLES::

        sage: G = DirichletGroup(12); G
        Group of Dirichlet characters modulo 12 with values in Cyclotomic Field of order 2 and degree 1
        sage: G.order(), G.ngens()
        (4, 2)
    """

    # (a group pickled before the base ring was an argument has only its modulus and generators)
    _base = _zeta = _phase = _embedded_phase = None
    _explicit_root = _finite = False
    _pickled_exponent = None

    def __getstate__(self):
        return {k: v for k, v in self.__dict__.items() if k != "_pickled_exponent"}

    def __setstate__(self, state):
        if "_orders" in state:
            # (a group pickled when _sage_modular had the class)
            self.__init__(state["_N"], state["_base"], state["_zeta"] if state["_explicit"] else None)
            self._pickled_exponent = state["_lam"]
        else:
            self.__dict__.update(state)

    def __init__(self, N, base_ring=None, zeta=None, zeta_order=None):
        from sage_all import Integer, QQ, ZZ
        N = int(ZZ(N))
        if N <= 0:
            raise ValueError("modulus should be positive")
        self._N = N
        self._gens = _unit_gens(N) if N > 2 else []
        self._gen_primes = []
        for p, e in _factor(N):
            k = 0 if (p == 2 and e == 1) else (1 if (p != 2 or e == 2) else 2)
            self._gen_primes += [(p, e)] * k
        lam = 1
        for _, o in self._gens:
            lam = _lcm(lam, o)
        self._base = base_ring
        self._explicit_root = zeta is not None or zeta_order is not None
        self._finite = False
        self._zeta = None
        if base_ring is None:
            if self._explicit_root:
                raise ValueError("zeta and zeta_order must be None if base_ring not specified")
        else:
            available = self._roots()
            lam = _gcd(lam, available) if zeta_order is None else int(Integer(zeta_order))
            if lam <= 0:
                raise ValueError("zeta_order must be positive")
            if zeta is None:
                self._zeta = self._root(lam)
            else:
                from _sage_ff import _factor_int
                self._zeta = base_ring(zeta)
                if self._zeta ** available == 1:
                    actual = available
                    for p, _ in _factor_int(available):
                        while actual % p == 0 and self._zeta ** (actual // p) == 1:
                            actual //= p
                else:
                    # (Sage makes the group, but cannot count or list its characters)
                    from sage_all import infinity as actual
                if zeta_order is not None and lam != actual:
                    raise ValueError("zeta does not have the specified order")
                lam = actual
        self._lam = lam

    def _roots(self):
        """The number of roots of unity in the base ring."""
        from _sage_ff import IntegerModRing_, FiniteField_ext
        from _sage_nf import NumberField_absolute
        from sage_all import QQ, ZZ
        K = self._base
        self._finite = False
        if K is QQ or K is ZZ:
            return 2
        if isinstance(K, (IntegerModRing_, FiniteField_ext)) and K.is_field():
            self._finite = True
            return int(K.order()) - 1
        if isinstance(K, NumberField_absolute):
            m = getattr(K, "_cyclotomic_order", None)
            return _lcm(2, m) if m else K.number_of_roots_of_unity()
        raise NotImplementedError("Dirichlet characters over %r" % (K,))

    def _root(self, d):
        """The root of unity of order d in the base ring that Sage chooses: e^(2 pi i/d) in a
        cyclotomic field."""
        from sage_all import QQ, ZZ
        K, w = self._base, None
        if K is None:
            return self._value(self._lam // d)
        w = self._roots()
        if w % d:
            if K is QQ or K is ZZ:
                raise ValueError("no n-th root of unity in " + ("rational field" if K is QQ else "integer ring"))
            raise ValueError("no root of unity of order %d in %r" % (d, K))
        if d <= 2:
            return K(-1 if d == 2 else 1)
        if self._finite:
            return K.multiplicative_generator() ** (w // d)
        n = getattr(K, "_cyclotomic_order", None)
        a = K.gen()
        if n:
            return a ** (n // d) if n % d == 0 else (-a ** ((n + 1) // 2)) ** (w // d)
        # A cyclotomic defining polynomial can have an arbitrary generator
        # name. For the trace-zero quadratic model of Q(sqrt(-3)), Sage
        # chooses the sixth root with negative generator coefficient.
        if a ** w == 1 and all(a ** (w // p) != 1 for p, _ in _factor(w)):
            return a ** (w // d)
        if w == 6 and K.degree() == 2:
            if a ** 2 + a + 1 == 0:
                return (a + 1) ** (w // d)
            from _sage_modular import _cyclotomic
            roots = K["t"](_cyclotomic(w)).roots(multiplicities=False)
            return min(roots, key=lambda r: r.list()[1]) ** (w // d)
        raise NotImplementedError("choice of a primitive root of unity in %r" % K)

    def _custom_field(self):
        """Whether the values are in a number field that is no CyclotomicField."""
        from sage_all import QQ, ZZ
        K = self._base
        return not (K is None or K is QQ or K is ZZ or self._finite or hasattr(K, "_cyclotomic_order"))

    def _embedded(self):
        """Whether the values are in a number field that is no CyclotomicField and has an embedding in the
        complex numbers (in QQbar, AA, CC or RR alike: equal values are equal, as elements of the fields are)."""
        from _sage_nf import _nf_embedded
        K = self._base
        return self._custom_field() and _nf_embedded(K)

    def _cyclotomic(self):
        """The n of the cyclotomic field of the values, None in another field."""
        return None if self._custom_field() else self._lam if self._base is None else getattr(self._base, "_cyclotomic_order", None)

    def _contains_field(self, other):
        """Whether the field of the other group's values lies in this one's, both in the complex numbers."""
        if any(G._custom_field() and not G._embedded() for G in (self, other)):
            return False
        m, n = self._cyclotomic(), other._cyclotomic()
        if m and n:
            if any(G._base is not None and G._base._emb is None for G in (self, other)):
                return self._base is other._base
            return _lcm(2, m) % n == 0
        a, b = [(_phi(k) if k else G._base.degree()) for G, k in ((self, m), (other, n))]
        if a % b or b <= 1:
            return b <= 1
        if b == 2 and (m or a == 2):
            d, e = [int(G._base.discriminant()) if k is None else {3: -3, 4: -4, 6: -3}.get(k) for G, k in ((other, n), (self, m))]
            return _lcm(2, m) % abs(d) == 0 if m else d == e
        L, K = self.base_ring(), other.base_ring()
        if (L, K) not in _SUBFIELDS:
            if len(_SUBFIELDS) > 256:
                _SUBFIELDS.clear()
            _SUBFIELDS[L, K] = _lies_in(K, L, bool(m or n))
        return _SUBFIELDS[L, K]

    def _embedded_root_phase(self):
        """_root_phase, by the embedding of a number field: the k with zeta = e^(2 pi i k/lambda)."""
        if self._embedded_phase is None:
            self._embedded_phase = self._root_phase()
            if self._lam > 2 and self._embedded():
                from cmath import phase, pi
                self._embedded_phase = round(phase(complex(_image(self._base, self._zeta))) * self._lam / (2 * pi)) % self._lam
        return self._embedded_phase

    def _exponent(self, t):
        """The k with the group's root to the power k equal to e^(2 pi i t)."""
        k = t * self._lam
        if k.denominator != 1:
            raise ValueError("no root of unity of order %d in %r" % (t.denominator, self._base))
        return int(k) * pow(self._embedded_root_phase(), -1, self._lam) % self._lam if self._lam > 1 else 0

    def _field(self):
        """The n of the cyclotomic field Q(zeta_n) of the values."""
        if self._base is None:
            return self._lam
        if self._finite:
            raise NotImplementedError("modular forms with finite-field-valued Dirichlet characters")
        return getattr(self._base, "_cyclotomic_order", None) or self._roots()

    def _orbit_key(self, chi):
        """Sage's order of characters by their values on the generators, in QQ and in quadratic fields
        (the real parts in increasing order, then the imaginary ones), in embedded real fields and in finite fields (the
        coordinates as digits). Others keep the order found."""
        from sage_all import QQ, ZZ
        K = self._base
        if K is QQ or K is ZZ:
            return tuple(0 if e else 1 for e in chi._e)
        if self._finite:
            values = [self._value(e) for e in chi._e]
            return tuple(int(v) if K.degree() == 1 else tuple(int(c) for c in reversed(v.polynomial().padded_list(K.degree())))
                         for v in values)
        if self._custom_field():
            if K.degree() != 2 and not K._real_embedding():
                return ()
            from functools import cmp_to_key
            key = cmp_to_key(lambda a, b: a._compare(b))
            return tuple(key(self._value(e)) for e in chi._e)
        if (_phi(self._lam) if K is None else K.degree()) != 2:
            return ()
        return tuple((abs(2 * t - 1), -t) for t in chi._phases())

    def base_ring(self):
        """The coefficient ring of the characters."""
        if self._base is not None:
            return self._base
        self._admit()
        from sage_all import CyclotomicField
        return CyclotomicField(self._lam)

    def _admit(self):
        """Charge the memory for the cyclotomic field of the values before it is made."""
        if self._lam > 4096:
            from _sage_modsym import _Charge, _reserve
            _reserve(_Charge("Dirichlet group root of unity"), 4 * self._lam, self._lam.bit_length(), False)

    def zeta_order(self):
        """The order of the chosen root of unity."""
        return self._lam

    def zeta(self):
        """The chosen root of unity."""
        return self._value(1)

    def _value(self, exp):
        if self._base is not None:
            return self._zeta ** exp
        self._admit()
        return _cyclotomic_sum(self._lam, [(exp, 1)])

    def _zero(self):
        return self.base_ring()(0)

    def _root_phase(self):
        if self._lam <= 2:
            return 1
        n = getattr(self._base, "_cyclotomic_order", None)
        power = 1
        if n:
            from _sage_nf import _cyclo_power
            power = _cyclo_power(self._base)
            # For odd n the full group has order 2n. Lift the exponent to an odd unit.
            if n % 2 and not power % 2:
                power += n
        if not self._explicit_root:
            return power % self._lam
        if self._phase is None:
            root, z = self._root(self._lam), 1
            for j in range(1, self._lam + 1):
                z = z * root
                if z == self._zeta:
                    break
            self._phase = j
        return self._phase * power % self._lam

    def __repr__(self):
        if self._base is None:
            values = "Cyclotomic Field of order %d and degree %d" % (self._lam, _phi(self._lam))
        elif self._explicit_root:
            values = "the group of order %s generated by %s in %r" % (self._lam, self._zeta, self._base)
        else:
            values = repr(self._base)
        return "Group of Dirichlet characters modulo %d with values in %s" % (self._N, values)

    def __eq__(self, other):
        return isinstance(other, DirichletGroup) and self._key() == other._key()

    def __hash__(self):
        return hash(self._key())

    def _key(self):
        base = self._base
        if (getattr(base, "_cyclotomic_order", None) == self._lam and base._emb is True
                and base._name == "zeta%d" % self._lam and not self._explicit_root):
            base = None
        if base is None:
            return self._N, None, self._lam, None
        return self._N, base, self._lam, self._zeta

    def __contains__(self, x):
        if not isinstance(x, DirichletCharacter) or x._G._N != self._N:
            return False
        try:
            return self(x) == x
        except (TypeError, ValueError):
            return False

    def _has_coercion_from(self, other):
        from sage_all import QQ, ZZ
        # (a group with a given root: only from another such group whose order divides its own; one
        # without: from any over a ring that coerces into its ring)
        if self._explicit_root and (not other._explicit_root or self._lam % other._lam):
            return False
        if self._finite or other._finite:
            if self._base == other._base or self._finite and other._base is ZZ:
                return True
            # (the prime field, or Z/pZ, is in every field of its characteristic)
            return self._finite and other._finite and other._base.order() == other._base.characteristic() == self._base.characteristic()
        if other._base is ZZ:
            return True
        if self._base is ZZ:
            return False
        if other._base is QQ:
            return True
        if self._base is QQ:
            return False
        return self._custom_field() and self._base == other._base or self._contains_field(other)

    def __call__(self, x):
        """Construct a character from 1, generator values, or another character."""
        if isinstance(x, DirichletCharacter):
            if x.parent() is self:
                return x
            if x.parent() == self:
                return DirichletCharacter(self, x._e)
            D = x.conductor()
            if self._N % D:
                raise TypeError("conductor must divide modulus")
            # Lift a unit modulo D to a unit modulo the old modulus. The
            # value is independent of the lift, since x factors through D.
            avoid = 1
            for p, _ in _factor(x.modulus()):
                if D % p:
                    avoid *= p
            step = pow(D, -1, avoid) if avoid > 1 else 0
            lifts = [g + D * ((1 - g) * step % avoid) for g, _ in self._gens]
            into = self._has_coercion_from(x._G)
            if any(G._embedded() for G in (self, x._G)) and all(G._embedded() or G._cyclotomic() for G in (self, x._G)):
                return DirichletCharacter(self, [self._exponent(x._embedded_phase(x._value_exponent(a))) for a in lifts])
            from sage_all import QQ, ZZ
            if x._G._finite or self._finite or self._custom_field() or x._G._base is QQ or x._G._base is ZZ:
                refused = False
            elif self._base is QQ or self._base is ZZ or x._G._custom_field() and not x._G._embedded():
                refused = x.order() > 2
            else:
                refused = not (x._G._custom_field() or self._contains_field(x._G) or x._G._contains_field(self))
            if refused:
                raise TypeError("cannot convert %r to an element of %r" % (x, self))
            from _sage_nf import NumberFieldElement
            values = [x(a) for a in lifts]
            x = [QQ(v._rational_()) if isinstance(v, NumberFieldElement) and v._is_rational() else v
                 for v in values]
        elif x == 1:
            return DirichletCharacter(self, [0] * len(self._gens))
        if not isinstance(x, list):
            raise TypeError("cannot convert %r to an element of %r" % (x, self))
        if len(x) != len(self._gens):
            raise ValueError("wrong number of values (= %r) on generators (want %d)" % (x, len(self._gens)))

        if self._finite or self._custom_field():
            x = [self._base(v) for v in x]
        exponents = []
        orders = [o for _, o in self._gens]
        for v, o in zip(x, orders):
            step = self._lam // _gcd(self._lam, o)
            exp = next((j for j in range(0, self._lam, step) if self._value(j) == v), None)
            if exp is None:
                raise ValueError("values (= %r) must have multiplicative orders dividing %r, respectively" %
                                 (tuple(x), tuple(orders)))
            exponents.append(exp)
        return DirichletCharacter(self, exponents)

    def modulus(self):
        """The modulus N.

        EXAMPLES::

            sage: DirichletGroup(35).modulus()
            35
        """
        return self._N

    def unit_gens(self):
        """The generators of the units modulo N on which characters are given.

        EXAMPLES::

            sage: DirichletGroup(20).unit_gens(), DirichletGroup(2).unit_gens()
            ((11, 17), ())
        """
        from _sage_ff import Mod
        return tuple(Mod(g, self._N) for g, _ in self._gens)

    def decomposition(self):
        """The groups modulo the prime powers of N, over the same ring.

        EXAMPLES::

            sage: print(DirichletGroup(20).decomposition())
            [
            Group of Dirichlet characters modulo 4 with values in Cyclotomic Field of order 4 and degree 2,
            Group of Dirichlet characters modulo 5 with values in Cyclotomic Field of order 4 and degree 2
            ]
        """
        from _sage_modular import _Basis
        return _Basis(DirichletGroup(p ** e, self.base_ring()) for p, e in _factor(self._N))

    def _finite_root(self):
        if not isinstance(self._lam, int):
            raise TypeError("unable to coerce <class 'sage.rings.infinity.PlusInfinity'> to an integer")

    def order(self):
        """The number of characters mod N.

        EXAMPLES::

            sage: DirichletGroup(35).order()
            24
        """
        self._finite_root()
        from math import prod
        return prod(_gcd(self._lam, o) for _, o in self._gens)

    def __len__(self):
        return self.order()

    def ngens(self):
        """The number of generators.

        EXAMPLES::

            sage: DirichletGroup(35).ngens()
            2
        """
        return len(self._gens)

    def gen(self, i=0):
        """The i-th generator (Sage's choice: one per cyclic factor of (Z/N)^*).

        EXAMPLES::

            sage: DirichletGroup(35).gen(0)
            Dirichlet character modulo 35 of conductor 5 mapping 22 |--> zeta12^3, 31 |--> 1
            sage: DirichletGroup(35).gen(1)
            Dirichlet character modulo 35 of conductor 7 mapping 22 |--> 1, 31 |--> zeta12^2
        """
        i = int(i)
        if not 0 <= i < len(self._gens):
            raise IndexError("n(=%d) must be between 0 and %d" % (i, len(self._gens) - 1))
        self._finite_root()
        e = [0] * len(self._gens)
        e[i] = self._lam // _gcd(self._lam, self._gens[i][1])
        return DirichletCharacter(self, e)

    def gens(self):
        """The generators.

        EXAMPLES::

            sage: DirichletGroup(12).gens()
            (Dirichlet character modulo 12 of conductor 4 mapping 7 |--> -1, 5 |--> 1, Dirichlet character modulo 12 of conductor 3 mapping 7 |--> 1, 5 |--> -1)
        """
        return tuple(self.gen(i) for i in range(len(self._gens)))

    def __iter__(self):
        # the first generator varies fastest, as Sage lists them
        self._finite_root()
        orders = [_gcd(self._lam, o) for _, o in self._gens]
        idx = [0] * len(orders)
        while True:
            yield DirichletCharacter(self, [i * (self._lam // o) for i, o in zip(idx, orders)])
            d = 0
            while d < len(idx):
                idx[d] += 1
                if idx[d] < orders[d]:
                    break
                idx[d] = 0
                d += 1
            if d == len(idx):
                return

    def list(self):
        """All the characters, in Sage's order.

        EXAMPLES::

            sage: DirichletGroup(5).list()
            [Dirichlet character modulo 5 of conductor 1 mapping 2 |--> 1, Dirichlet character modulo 5 of conductor 5 mapping 2 |--> zeta4, Dirichlet character modulo 5 of conductor 5 mapping 2 |--> -1, Dirichlet character modulo 5 of conductor 5 mapping 2 |--> -zeta4]
        """
        return list(self)

    def __getitem__(self, i):
        return self.list()[i]

    def galois_orbits(self, reps_only=False):
        """Orbits under Galois conjugation (chi -> chi^a, a prime to the
        order), sorted as in Sage where values in QQ or a quadratic field are compared.

        EXAMPLES::

            sage: [len(o) for o in DirichletGroup(13).galois_orbits()]
            [1, 4, 2, 2, 2, 1]
            sage: G = DirichletGroup(7); [G.list().index(c) for c in G.galois_orbits(reps_only=True)]
            [3, 2, 1, 0]
            sage: sorted(len(o) for o in DirichletGroup(7).galois_orbits())
            [1, 1, 2, 2]
        """
        seen, out = set(), []
        for chi in self:
            if chi._e in seen:
                continue
            orbit = chi.galois_orbit()
            for c in orbit:
                seen.add(c._e)
            out.append(chi if reps_only else orbit)
        out.sort(key=self._orbit_key if reps_only else lambda o: self._orbit_key(o[0]))
        return out


def kronecker_character(d):
    """The primitive quadratic Dirichlet character of the signed square class of d."""
    from sage_all import Integer, kronecker_symbol
    from _sage_ff import _factor_int
    from math import prod
    d = int(Integer(d))
    if not d:
        raise ValueError("d must be nonzero")
    D = (-1 if d < 0 else 1) * prod(p for p, e in _factor_int(abs(d)) if e % 2)
    if D % 4 != 1:
        D *= 4
    return _quadratic_character(abs(D), lambda a: kronecker_symbol(D, a))


def kronecker_character_upside_down(d):
    """The Dirichlet character modulo d with value (a/d) at a."""
    from sage_all import Integer, kronecker_symbol
    d = int(Integer(d))
    if d <= 0:
        raise ValueError("d must be positive")
    return _quadratic_character(d, lambda a: kronecker_symbol(a, d))


def _quadratic_character(n, value):
    from sage_all import QQ
    G = DirichletGroup(n, QQ)
    return DirichletCharacter(G, [int(value(g) == -1) for g, _ in G._gens])
