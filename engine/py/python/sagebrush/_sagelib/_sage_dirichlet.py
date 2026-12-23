"""Sage's Dirichlet characters: DirichletGroup, its characters and their Gauss
sums, and the Kronecker characters; loaded the first time one is used.  Their
values are _sage_modular._Cyc, elements of cyclotomic fields.
"""

from fractions import Fraction as _Fr
import sys as _sys
from _sage_modular import _Cyc, _check_list, _factor, _gcd, _is_nf, _lcm, _phi, _qfrac, _unit_gens


def _cyclotomic_value(x):
    """The power-basis value for a cyclotomic element, or a rational."""
    if isinstance(x, _Cyc):
        return x
    if _is_nf(x):
        m = getattr(x.parent(), "_cyclotomic_order", None)
        if m is not None:
            return _Cyc(m, x._c)
    return _Cyc(1, [_qfrac(x)])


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
        phase = G._root_phase()
        return [G._lam, [g for g, _ in G._gens], [phase * e % G._lam for e in self._e]]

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

    def _log(self, a):
        """The exponents of a in the generators."""
        N = self._G._N
        a %= N
        if _gcd(a, N) != 1:
            return None
        out = []
        for (g, order), (p, e) in zip(self._G._gens, self._G._gen_primes):
            q = p ** e
            # the component of a at the prime power q of this generator
            if p == 2 and e >= 3 and g % q == q - 1:
                out.append(0 if a % 4 == 1 else 1)
                continue
            target = a % q
            if p == 2 and e >= 3:
                target = target if target % 4 == 1 else (-target) % q
            x, k = 1, 0
            gq = g % q
            while x != target:
                x = x * gq % q
                k += 1
                if k > order:
                    raise ValueError("discrete log failed")
            out.append(k)
        return out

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
        return self(-1) == 1

    def is_odd(self):
        """Whether chi(-1) = -1.

        EXAMPLES::

            sage: [chi.is_odd() for chi in DirichletGroup(5)]
            [False, True, False, True]
        """
        return self(-1) == -1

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
        lam = self._G._lam
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(n, ff.IntegerMod) and n.modulus() % lam == 0:
            n = int(n)
        if not isinstance(n, int):
            from _sage_ff import _parent_name
            from sage_all import is_prime
            space = "Vector space of dimension" if is_prime(lam) else "Ambient free module of rank"
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s %d over Ring of integers modulo %d'"
                            % (_parent_name(n), space, len(self._e), lam))
        return DirichletCharacter(self._G, [a * n for a in self._e])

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
                    return a._phases() == b._phases()
                try:
                    return a._e == a._G(b)._e
                except (TypeError, ValueError):
                    return False
        return False

    def _phases(self):
        """For each generator the t with value e^(2 pi i t), 0 <= t < 1."""
        lam, phase = self._G._lam, self._G._root_phase()
        return tuple(_Fr(phase * e % lam, lam) for e in self._e)

    def __hash__(self):
        # (equal characters over different rings hash alike: a value in a finite field, equal only to
        # one in ZZ or in the same field, by its order)
        if self._G._finite:
            lam = self._G._lam
            return hash(("chi", self._G._N, tuple(_Fr(int(e != 0), lam // _gcd(lam, e)) for e in self._e)))
        return hash(("chi", self._G._N, self._phases()))

    def _values_repr(self, m=None):
        """The values on the generators, in Q(zeta_m) (the group's field
        by default)."""
        if m is None:
            return [repr(self._G._value(e)) for e in self._e]
        lam = self._G._lam
        phase = self._G._root_phase()
        return [repr(_Cyc.zeta_power(m, (phase * e % lam) * m // lam)) for e in self._e]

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
        from sage_all import ZZ
        if self._G._finite or self._G._base is ZZ:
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
        return _Cyc._reduce(m, coeffs)

    def gauss_sum_numerical(self, prec=53, a=1):
        """The Gauss sum in the complex field of precision prec."""
        from sage_all import ComplexField, QQ
        from _sage_real import ComplexField_
        if self._G._finite:
            raise NotImplementedError("complex Gauss sums of finite-field-valued Dirichlet characters")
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
    _base = _zeta = _phase = None
    _explicit_root = _finite = False

    def __init__(self, N, base_ring=None, zeta=None, zeta_order=None):
        from sage_all import Integer, QQ, ZZ
        N = int(Integer(N))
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
            from _sage_ff import IntegerModRing_, FiniteField_ext, _factor_int
            m = getattr(base_ring, "_cyclotomic_order", None)
            if base_ring is QQ or base_ring is ZZ:
                available = 2

                def root(d):
                    if d > 2:
                        name = "rational field" if base_ring is QQ else "integer ring"
                        raise ValueError("no n-th root of unity in " + name)
                    return base_ring(-1 if d == 2 else 1)
            elif m is not None:
                available = _lcm(2, m)

                def root(d):
                    if available % d:
                        raise ValueError("no root of unity of order %d in %r" % (d, base_ring))
                    if m % d == 0:
                        return base_ring.gen() ** (m // d)
                    return (-base_ring.gen() ** ((m + 1) // 2)) ** (available // d)
            elif isinstance(base_ring, (IntegerModRing_, FiniteField_ext)) and base_ring.is_field():
                self._finite = True
                available = int(base_ring.order()) - 1

                def root(d):
                    if available % d:
                        raise ValueError("no root of unity of order %d in %r" % (d, base_ring))
                    return base_ring(1) if d == 1 else base_ring.multiplicative_generator() ** (available // d)
            else:
                raise NotImplementedError("Dirichlet characters over %r" % (base_ring,))
            lam = _gcd(lam, available) if zeta_order is None else int(Integer(zeta_order))
            if lam <= 0:
                raise ValueError("zeta_order must be positive")
            if zeta is None:
                self._zeta = root(lam)
            else:
                self._zeta = base_ring(zeta)
                if self._zeta ** available != 1:
                    raise NotImplementedError("Dirichlet characters require a root of unity of finite order")
                actual = available
                for p, _ in _factor_int(available):
                    while actual % p == 0 and self._zeta ** (actual // p) == 1:
                        actual //= p
                if zeta_order is not None and lam != actual:
                    raise ValueError("zeta does not have the specified order")
                lam = actual
        self._lam = lam

    def base_ring(self):
        """The coefficient ring of the characters."""
        if self._base is not None:
            return self._base
        return _Cyc(self._lam, [1]).parent()

    def zeta_order(self):
        """The order of the chosen root of unity."""
        return self._lam

    def zeta(self):
        """The chosen root of unity."""
        return self._value(1)

    def _value(self, exp):
        if self._base is not None:
            return self._zeta ** exp
        if exp % self._lam == 0:
            return _Cyc(self._lam, [1])
        return _Cyc.zeta_power(self._lam, exp)

    def _zero(self):
        return self._base(0) if self._base is not None else _Cyc(self._lam, [0])

    def _root_phase(self):
        if not self._explicit_root or self._lam <= 2:
            return 1
        if self._phase is None:
            root = _cyclotomic_value(self._zeta)
            self._phase = next((j for j in range(1, self._lam) if root == _Cyc.zeta_power(self._lam, j)), 0)
        if self._phase:
            return self._phase
        raise NotImplementedError("embedding this character root into a cyclotomic field")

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
        if (getattr(base, "_cyclotomic_order", None) == self._lam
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
        if self._lam % other._lam:
            return False
        if self._finite or other._finite:
            return self._base == other._base or (self._finite and other._base is ZZ)
        if other._base is ZZ:
            return True
        if self._base is ZZ:
            return False
        if other._base is QQ:
            return True
        if self._base is QQ:
            return False
        m = self._lam if self._base is None else self._base._cyclotomic_order
        n = other._lam if other._base is None else other._base._cyclotomic_order
        return _lcm(2, m) % n == 0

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
            x = [x(g + D * ((1 - g) * step % avoid)) for g, _ in self._gens]
        elif x == 1:
            return DirichletCharacter(self, [0] * len(self._gens))
        if not isinstance(x, list):
            raise TypeError("cannot convert %r to an element of %r" % (x, self))
        if len(x) != len(self._gens):
            raise ValueError("wrong number of values (= %r) on generators (want %d)" % (x, len(self._gens)))

        if self._finite:
            values = [self._base(v) for v in x]
            value = self._value
        else:
            values = [_cyclotomic_value(v) for v in x]
            value = lambda j: _cyclotomic_value(self._value(j))
        exponents = []
        orders = [o for _, o in self._gens]
        for v, o in zip(values, orders):
            step = self._lam // _gcd(self._lam, o)
            exp = next((j for j in range(0, self._lam, step) if value(j) == v), None)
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

    def order(self):
        """The number of characters mod N.

        EXAMPLES::

            sage: DirichletGroup(35).order()
            24
        """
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
        order); the order of the orbits may differ from Sage's.

        EXAMPLES::

            sage: [len(o) for o in DirichletGroup(13).galois_orbits()]
            [1, 4, 2, 2, 2, 1]
            sage: sorted(len(o) for o in DirichletGroup(7).galois_orbits())
            [1, 1, 2, 2]
        """
        seen, out = set(), []
        for chi in self:
            if chi._e in seen:
                continue
            m = chi.order()
            orbit = [chi ** a for a in range(1, m + 1) if _gcd(a, m) == 1]
            for c in orbit:
                seen.add(c._e)
            out.append(chi if reps_only else orbit)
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
