"""Ideal class groups, narrow groups, units and S-units of number fields."""

from fractions import Fraction as _F
import math as _math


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

    def __contains__(self, x):
        return isinstance(x, _AbelianElement) and x.parent() == self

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


def _smith(rows, k, h):
    """The Smith form of Z^k modulo L, the lattice of the rows plus h Z^k:
    invariants d_t and V unimodular with inverse Vi such that x -> (x V)_t
    mod d_t is an isomorphism of Z^k / L onto the sum of the Z/d_t. Entries
    are reduced modulo h, as h Z^k lies in L and is fixed by V."""
    from _sage_nf import _nf
    H = _nf().hermite_form(list(rows) + [[h * int(i == j) for j in range(k)] for i in range(k)])

    def red(a):
        a %= h
        return a - h if 2 * a > h else a
    A = [[red(t) for t in r] for r in H]
    V = [[int(i == j) for j in range(k)] for i in range(k)]
    Vi = [row[:] for row in V]
    d = []
    for t in range(k):
        while True:
            nz = [(abs(A[i][j]), i, j) for i in range(t, len(A)) for j in range(t, k) if A[i][j]]
            if not nz:
                d.extend([h] * (k - t))
                return d, V, Vi
            _, i, j = min(nz)
            A[t], A[i] = A[i], A[t]
            if j != t:
                for r in A + V:
                    r[t], r[j] = r[j], r[t]
                Vi[t], Vi[j] = Vi[j], Vi[t]
            p = A[t][t]
            if h % p:
                # add u row_t + v h e_t, where u p + v h = gcd(p, h)
                g = _math.gcd(p, h)
                u = pow(p // g, -1, h // g)
                A.append([red(u * a) for a in A[t]])
                continue
            done = True
            for i in range(t + 1, len(A)):
                if A[i][t]:
                    q = A[i][t] // p
                    A[i] = [red(a - q * b) for a, b in zip(A[i], A[t])]
                    done = done and not A[i][t]
            for j in range(t + 1, k):
                if A[t][j]:
                    q = A[t][j] // p
                    for r in A:
                        r[j] = red(r[j] - q * r[t])
                    for r in V:
                        r[j] -= q * r[t]
                    Vi[t] = [a + q * b for a, b in zip(Vi[t], Vi[j])]
                    done = done and not A[t][j]
            if not done:
                continue
            bad = next((i for i in range(t + 1, len(A)) for j in range(t + 1, k) if A[i][j] % p), None)
            if bad is None:
                break
            A[t] = [red(a + b) for a, b in zip(A[t], A[bad])]
        d.append(abs(A[t][t]))
    return d, V, Vi


def _class_bound(K, unconditional=False):
    """(B, kind): the prime ideals of norm at most B generate the class group.
    Minkowski's bound always; Bach's 12 log^2 |d| when smaller, but only when
    ERH may be assumed (E. Bach, Math. Comp. 55 (1990)), never for
    unconditional=True."""
    n, r2 = K.degree(), K.signature()[1]
    D = abs(K.discriminant())
    mink = int(_math.sqrt(D) * (4 / _math.pi) ** r2 * _math.factorial(n) / n ** n) + 1
    bach = int(12 * _math.log(D) ** 2) if D > 1 else 0
    if unconditional or mink <= bach:
        return mink, "Minkowski"
    return bach, "Bach"


class _ClassLog:
    """Generators of the class group and discrete logarithms: relations among
    the prime ideals up to the bound of _class_bound, from elements whose norms
    factor over them. Their lattice is the full relation lattice once its
    determinant equals the class number."""

    def __init__(self, K, h, cyc, unconditional=False):
        from _sage_nf import _sa
        self.K, self.h, self.cyc, self.unconditional = K, h, tuple(cyc), unconditional
        A = self.A = _arith(K)
        if not A.prec:
            A._set_prec(256)
        bound, kind = _class_bound(K, unconditional)
        if bound > 3000:
            raise NotImplementedError("class group generators: the factor base bound %d (%s) is too large" % (bound, kind))
        self.fb = []
        p = 2
        while p <= bound:
            for P in K.primes_above(p):
                if P.norm() <= bound:
                    self.fb.append(P)
            p = int(_sa().next_prime(p))
        self.beta = [self._beta(P) for P in self.fb]
        self._relations()

    def _beta(self, P):
        # beta in p P^-1, not in p O: x beta / p is integral iff x is in P.
        p = P._p
        for b in (p * ~P).basis():
            c = self.A.exact(b._c)
            if any(t % p for t in c):
                return c
        raise ArithmeticError("no uniformizing element")

    def valuations(self, c, norm, rest=1):
        """Exponents of (c) at the factor base, or None unless the other
        primes dividing (c) have norm product rest."""
        A, out, left = self.A, [], abs(norm)
        for P, b in zip(self.fb, self.beta):
            p, k = P._p, 0
            if left % p == 0:
                x = c
                while True:
                    y = A.mul(x, b)
                    if any(t % p for t in y):
                        break
                    x, k = [t // p for t in y], k + 1
                left //= P.norm() ** k
            out.append(k)
        return out if left == rest else None

    def _ideal_rows(self, I):
        return [self.A.exact(b._c) for b in I.basis()]

    def _search(self, M, rng, tries):
        """Elements of the lattice of rows M (O_K coordinates) found by LLL
        under random weights, with their norms."""
        A, n = self.A, self.A.n
        if not hasattr(self, "work"):
            self.work = _Work(self.K, "class group: the relation search reached its work bound")
        for _ in range(tries):
            self.work.spend(n * (n + 1) // 2)
            v = [rng.uniform(-1.5, 1.5) for _ in range(A.r1 + A.r2)]
            R = A.rows(v)
            m = len(R[0]) - n
            rows = [[sum(a * R[j][col] for j, a in enumerate(row)) for col in range(m)] + [int(i == j) for j in range(n)] for i, row in enumerate(M)]
            red = [r[-n:] for r in _nf_lll(rows)]
            for x in red + [[a + b for a, b in zip(p, q)] for i, p in enumerate(red) for q in red[i + 1:]]:
                c = [sum(a * M[i][j] for i, a in enumerate(x)) for j in range(n)]
                if any(c):
                    yield c, A.norm(c)

    def _relations(self):
        import random
        k, rng = len(self.fb), random.Random(7)
        rels = []
        sources = [[[int(i == j) for j in range(self.A.n)] for i in range(self.A.n)]] + [self._ideal_rows(P) for P in self.fb]
        for rnd in range(60):
            for M in sources:
                for c, N in self._search(M, rng, 1):
                    v = self.valuations(c, N)
                    if v is not None and any(v):
                        rels.append(v)
            if len(rels) >= k and self.h:
                d, V, Vi = _smith(rels, k, self.h)
                inv = sorted((t for t in d if t > 1), reverse=True)
                if _math.prod(d) == self.h:
                    if tuple(inv) != self.cyc:
                        raise RuntimeError("class group relations give %s, not %s" % (inv, self.cyc))
                    # order the cyclic factors as the invariants (largest first)
                    self.idx = sorted((t for t in range(k) if d[t] > 1), key=lambda t: -d[t])
                    self.d, self.V, self.Vi = d, V, Vi
                    self.fb_logs = [self.log_vector([int(i == j) for j in range(k)]) for i in range(k)]
                    return
        raise NotImplementedError("class group generators: the relations found do not determine the class group")

    def log_vector(self, x):
        return tuple(sum(a * self.V[i][t] for i, a in enumerate(x)) % self.d[t] for t in self.idx)

    def log(self, I):
        """Coordinates of the class of the fractional ideal I."""
        import random
        K = self.K
        if I in self.fb:
            return self.log_vector([int(P == I) for P in self.fb])
        num, den = I.integral_split()
        rng = random.Random(11)
        self.work = _Work(K, "could not find the class of this ideal within the search's work bound")
        N_I = int(num.norm())
        vI = [num.valuation(P) for P in self.fb]
        # the part of num outside the factor base
        rest = N_I
        for P, e in zip(self.fb, vI):
            rest //= P.norm() ** e
        for c, N in self._search(self._ideal_rows(num), rng, 200):
            if N % N_I:
                continue
            # (c) = num J, J integral and smooth over the factor base: c is in
            # num, so the primes outside it divide (c) at least as often as
            # num, and exactly when their norms agree.
            vc = self.valuations(c, N, rest)
            if vc is None:
                continue
            vJ = [a - b for a, b in zip(vc, vI)]
            norm_J = 1
            for P, e in zip(self.fb, vJ):
                if e < 0:
                    break
                norm_J *= P.norm() ** e
            else:
                if norm_J * N_I == abs(N):
                    return tuple((-a) % dt for a, dt in zip(self.log_vector(vJ), (self.d[t] for t in self.idx)))
        raise NotImplementedError("could not find the class of this ideal")

    def ideal(self, e):
        """An ideal in the class with coordinates e: a factor base prime if
        one is, else a product of them."""
        e = tuple(e)
        for P, l in zip(self.fb, self.fb_logs):
            if l == e:
                return P
        I = self.K.ideal(1)
        # (modulo the group's exponent: the order of a generator need not kill
        # the primes that make it up)
        for j, P in enumerate(self.fb):
            k = sum(a * self.Vi[t][j] for a, t in zip(e, self.idx)) % self.d[self.idx[0]]
            if k:
                I = I * P ** k
        # Twice J -> (c)/J for a short c in J: the same class, a small norm.
        for _ in range(2):
            c = _nf_lll(self._ideal_rows(I))[0]
            I = self.K.ideal(self.K._from_model(self.A.y(c))) / I
        return I


def _class_log(C):
    # (cached per invariants and proof policy; an unconditional one also
    # serves the default policy, never the converse)
    K = C.number_field()
    cache = K.__dict__.setdefault("_class_log", {})
    key = (tuple(C.invariants()), bool(C._unconditional))
    L = cache.get(key) or cache.get((key[0], True))
    if L is None:
        L = cache[key] = _ClassLog(K, C.order(), C.invariants(), key[1])
    return L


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
        if self._group._by_relations():
            return _class_log(self._group).ideal(self._e)
        P = self._group._representatives().get(self._e)
        if P is None:
            P = self._group.number_field().ideal(1)
            for i, k in enumerate(self._e):
                if k:
                    g = self._group._representatives().get(tuple(int(i == j) for j in range(len(self._e))))
                    if g is None:
                        raise NotImplementedError("no prime representative for this product")
                    P = P * g ** k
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
    # (unconditional: the class group was proven without ERH, and so must be
    # every class computed in it; pickles from before have the default)
    _unconditional = False

    def __init__(self, K, h=None, cyc=None, unconditional=False):
        # Use the exact data chosen by class_group.
        self._K = K
        self._unconditional = bool(unconditional)
        if cyc is None:
            d = K._bnfdata()
            h, cyc = d["h"], d["cyc"]
        self._h = int(h)
        self._cyc = tuple(int(c) for c in cyc)

    _element = _IdealClass

    def __eq__(self, other):
        return isinstance(other, ClassGroup) and self._K is other._K and self._cyc == other._cyc

    def __contains__(self, x):
        from _sage_nf_ideal import NumberFieldIdeal
        if isinstance(x, NumberFieldIdeal):
            return bool(x) and x.number_field() is self._K
        if isinstance(x, str) and x.isidentifier() and x != self._K._name:
            # (Sage reads a name in the field: only the generator's is known)
            raise NameError(x)
        return super().__contains__(x)

    def _representatives(self):
        if not hasattr(self, "_reps"):
            self._reps = _class_representatives(self)
        return self._reps

    def _by_relations(self):
        # Quadratic groups of order 2, 3 and 4 = 2 x 2 keep their prime
        # representatives and characters; the others use relations.
        if not hasattr(self, "_relational"):
            try:
                self._representatives()
                self._relational = False
            except NotImplementedError:
                self._relational = True
        return self._relational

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
        # The reduced form tells a principal ideal of an imaginary quadratic
        # field exactly, whatever the class group's size.
        if self._K.degree() == 2 and self._K.discriminant() < 0 and _imaginary_key(ideal)[0] == 1:
            return _IdealClass(self, zero, ideal)
        if self._by_relations():
            try:
                return _IdealClass(self, _class_log(self).log(ideal), ideal)
            except NotImplementedError:
                # (a generator, exactly checked, needs no relations)
                if ideal._generator() is None:
                    raise
                return _IdealClass(self, zero, ideal)
        if self._K.degree() == 2:
            D = self._K.discriminant()
            if D < 0:
                key = _imaginary_key(ideal)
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


def _quartic_unit_or_none(K):
    try:
        return _quartic_cyclotomic_unit(K)
    except NotImplementedError:
        return None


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


# ---- fundamental units of a general field
#
# Units are quotients a/b of elements of equal small norm generating the same
# principal ideal. The elements are rows of LLL-reduced bases of O_K, with the
# places weighted at random as in Buchmann's relation search (H. Cohen, A Course
# in Computational Algebraic Number Theory, 6.5). They are kept as a basis of
# the lattice they span in log space. A basis is returned only once its
# regulator, enclosed by interval arithmetic, is below twice the field's
# regulator: Reg(basis) = [U : <basis, torsion>] R, so the index is 1.

_LN2 = 0.6931471805599453

# The searches below are randomized; each stops after a fixed amount of work,
# counted in elements examined, weighted by n^2/36 for degree n (about 15 s
# for a sextic in the wasm engine): a refusal is deterministic and prompt.
_SEARCH_WORK = 12000


class _Work:
    def __init__(self, K, what):
        self.left, self.cost, self.what = _SEARCH_WORK * 36, K.degree() ** 2, what

    def spend(self, k=1):
        self.left -= k * self.cost
        if self.left < 0:
            raise NotImplementedError(self.what)


def _qsolve(M, b):
    """x with x M = b, exactly over Q (M square and invertible)."""
    n = len(M)
    A = [[_F(M[j][i]) for j in range(n)] + [_F(b[i])] for i in range(n)]
    for c in range(n):
        p = next(i for i in range(c, n) if A[i][c])
        A[c], A[p] = A[p], A[c]
        for i in range(n):
            if i != c and A[i][c]:
                t = A[i][c] / A[c][c]
                A[i] = [x - t * y for x, y in zip(A[i], A[c])]
    return [A[i][n] / A[i][i] for i in range(n)]


def _zdet(M):
    """The determinant of an integer matrix (Bareiss)."""
    A = [list(r) for r in M]
    n, sign, prev = len(A), 1, 1
    for k in range(n - 1):
        if not A[k][k]:
            p = next((i for i in range(k + 1, n) if A[i][k]), None)
            if p is None:
                return 0
            A[k], A[p], sign = A[p], A[k], -sign
        for i in range(k + 1, n):
            for j in range(k + 1, n):
                A[i][j] = (A[i][j] * A[k][k] - A[i][k] * A[k][j]) // prev
        prev = A[k][k]
    return sign * A[n - 1][n - 1]


def _fdet(M):
    """The determinant of a small real or rational matrix."""
    A = [list(r) for r in M]
    n, d = len(A), 1
    for c in range(n):
        p = max(range(c, n), key=lambda i: abs(A[i][c]))
        if not A[p][c]:
            return 0 * d
        if p != c:
            A[c], A[p], d = A[p], A[c], -d
        d *= A[c][c]
        for i in range(c + 1, n):
            t = A[i][c] / A[c][c]
            A[i] = [x - t * y for x, y in zip(A[i], A[c])]
    return d


class _Arith:
    """O_K in its integral basis: exact products and fixed-point embeddings."""

    def __init__(self, K):
        d = K._nfdata()
        self.K, self.n = K, K._n
        self.g = [int(c) for c in K._f]
        self.B, self.den = d["basis"], d["den"]
        self.r1, self.r2 = K.signature()
        self.e = [1] * self.r1 + [2] * self.r2
        n = self.n
        self._Bq = [[_F(x, self.den) for x in row] for row in self.B]
        unit = [[int(i == j) for j in range(n)] for i in range(n)]
        self.T = [[self.exact(self._ymul(self.y(a), self.y(b))) for b in unit] for a in unit]
        self.one = self.exact([1] + [0] * (n - 1))
        self.prec = 0

    def y(self, c):
        """Model (power basis of y) coordinates of basis coordinates c."""
        return [_F(sum(a * row[i] for a, row in zip(c, self.B)), self.den) for i in range(self.n)]

    def exact(self, yc):
        """Basis coordinates of an integral element given in the model."""
        c = _qsolve(self._Bq, yc)
        if any(x.denominator != 1 for x in c):
            raise ValueError("not integral")
        return [int(x) for x in c]

    def _ymul(self, a, b):
        n, g = self.n, self.g
        p = [0] * (2 * n - 1)
        for i, x in enumerate(a):
            for j, z in enumerate(b):
                p[i + j] += x * z
        for k in range(2 * n - 2, n - 1, -1):
            t = p[k]
            if t:
                for i in range(n):
                    p[k - n + i] -= t * g[i]
        return p[:n]

    def mul(self, a, b):
        out = [0] * self.n
        for i, x in enumerate(a):
            if x:
                Ti = self.T[i]
                for j, z in enumerate(b):
                    if z:
                        t = x * z
                        for k, w in enumerate(Ti[j]):
                            if w:
                                out[k] += t * w
        return out

    def matrix(self, a):
        n = self.n
        return [[sum(a[j] * self.T[j][i][k] for j in range(n)) for k in range(n)] for i in range(n)]

    def norm(self, a):
        return _zdet(self.matrix(a))

    def adjoint(self, a, N):
        """Basis coordinates of N/a for N the norm of a."""
        return [int(t) for t in _qsolve(self.matrix(a), [N * c for c in self.one])]

    def power(self, a, e):
        if e < 0:
            N = self.norm(a)
            a, e = [N * t for t in self.adjoint(a, N)], -e
        out = self.one
        while e:
            if e & 1:
                out = self.mul(out, a)
            e >>= 1
            if e:
                a = self.mul(a, a)
        return out

    def _set_prec(self, P):
        # Root approximations to 2^-P (with margin), then each basis element
        # at each place as fixed-point integers (real, imaginary) * 2^P.
        from _sage_nf import _nf
        roots = [(_F(re), _F(im)) for re, im, _ in _nf().complex_roots(self.g, int(P * 0.302) + 12)]
        places = roots[:self.r1] + [z for z in roots[self.r1:] if z[1] > 0]
        if len(places) != self.r1 + self.r2:
            raise ArithmeticError("could not order the places")
        S = 1 << P
        self.phi = []
        for x, yy in places:
            pw, rows = [(_F(1), _F(0))], []
            for _ in range(self.n - 1):
                a, b = pw[-1]
                pw.append((a * x - b * yy, a * yy + b * x))
            for row in self.B:
                re = sum(c * p[0] for c, p in zip(row, pw)) / self.den
                im = sum(c * p[1] for c, p in zip(row, pw)) / self.den
                rows.append((round(re * S), round(im * S)))
            self.phi.append(rows)
        self.prec = P

    def logs(self, c):
        """Approximate log |sigma(c)| at each place (None for zero)."""
        if not any(c):
            return None
        size = sum(abs(t) for t in c) + 1
        while True:
            if self.prec < size.bit_length() + 120:
                self._set_prec(max(2 * self.prec, size.bit_length() + 240))
            out = []
            for rows in self.phi:
                re = sum(a * r[0] for a, r in zip(c, rows))
                im = sum(a * r[1] for a, r in zip(c, rows))
                s = re * re + im * im
                if s <= (size * size) << 60:
                    break
                out.append(0.5 * _math.log(s) - self.prec * _LN2)
            else:
                return out
            if self.prec > 1 << 16:
                raise ArithmeticError("an embedding is too close to zero")
            self._set_prec(2 * self.prec)

    def rows(self, v, bits=40):
        """The basis embedded with weights exp(v) at the places (relative
        weights: the least is 1), each entry about 2^bits times its value,
        then the coordinates."""
        n, lo = self.n, min(v)
        spread = int((max(v) - lo) / _LN2) + 1
        if self.prec < bits + spread + 64:
            self._set_prec(bits + spread + 128)
        P, cols = self.prec, []
        for k, rows in enumerate(self.phi):
            t = int((v[k] - lo) / _LN2)
            w = round(_math.exp(v[k] - lo - t * _LN2) * (1 << 30)) << t
            cols.append([(r[0] * w) >> (P + 30 - bits) for r in rows])
            if k >= self.r1:
                cols.append([(r[1] * w) >> (P + 30 - bits) for r in rows])
        return [[col[j] for col in cols] + [int(i == j) for i in range(n)] for j in range(n)]

    def product(self, units, exps):
        w = self.one
        for u, e in zip(units, exps):
            if e:
                w = self.mul(w, self.power(u, e))
        return w


def _projective_points(p, r):
    """One nonzero vector of F_p^r (entries in [0, p)) per line."""
    for i in range(r):
        for tail in range(p ** (r - i - 1)):
            v = [0] * i + [1]
            for _ in range(r - i - 1):
                v.append(tail % p)
                tail //= p
            yield v


def _complement(k):
    """Rows completing the primitive part of the integer vector k to a basis
    of Z^m: Euclid's algorithm on k, applying the inverse steps to the rows."""
    m = len(k)
    g = _math.gcd(*k)
    k = [t // g for t in k]
    W = [[int(i == j) for j in range(m)] for i in range(m)]
    while True:
        nz = [i for i in range(m) if k[i]]
        i = min(nz, key=lambda j: abs(k[j]))
        if len(nz) == 1:
            return [W[j] for j in range(m) if j != i]
        for j in nz:
            if j != i:
                q = k[j] // k[i]
                k[j] -= q * k[i]
                W[i] = [a + q * b for a, b in zip(W[i], W[j])]


def _nf_lll(rows):
    from _sage_nf import _nf
    return _nf().lll(rows)


def _log_regulator(A, logs):
    r = len(logs)
    return abs(_fdet([[A.e[k] * l[k] for k in range(r)] for l in logs]))


def _enclose_log(m2lo, m2hi, prec=40):
    """Bounds for log(t)/2 given rationals 0 < m2lo <= t <= m2hi."""
    import decimal
    out = []
    for q, mode, sgn in ((m2lo, decimal.ROUND_FLOOR, -1), (m2hi, decimal.ROUND_CEILING, 1)):
        ctx = decimal.Context(prec=prec, rounding=mode)
        x = ctx.divide(decimal.Decimal(q.numerator), decimal.Decimal(q.denominator))
        # ln is correctly rounded to nearest: one unit in the last place covers it.
        y = x.ln(ctx)
        ulp = decimal.Decimal(1).scaleb(y.adjusted() - prec + 1)
        out.append(_F(y) / 2 + sgn * _F(ulp))
    return out


def _regulator_bounds(R_str):
    """The field's regulator from its decimal string, widened by two units in
    the last place."""
    s = R_str.strip().lower()
    mant, _, ex = s.partition("e")
    ulp = _F(1, 10 ** len(mant.split(".")[1])) if "." in mant else _F(1)
    if ex:
        ulp *= _F(10) ** int(ex)
    R = _F(s)
    return R - 2 * ulp, R + 2 * ulp


def _certify_units(A, units, R_str, digits):
    """Bounds for [U : <units, torsion>] = Reg(units)/R, or None when the
    precision does not separate the embeddings from zero."""
    from _sage_qqbar import _separated_roots
    disks, _ = _separated_roots(A.g, digits)
    real = [z for z in disks if not z[1]]
    cplx = [z for z in disks if z[1] > z[2]]
    if len(real) != A.r1 or len(cplx) != A.r2:
        return None
    places = real + cplx
    r = len(units)
    mids, rads = [], []
    for u in units:
        yc = A.y(u)
        row_m, row_r = [], []
        for k, (x, yy, delta) in enumerate(places[:r]):
            # The value at the disk's center, and a bound for the change
            # to any point of the disk (the derivative's bound times delta).
            re, im = _F(0), _F(0)
            for c in reversed(yc):
                re, im = re * x - im * yy + c, re * yy + im * x
            rad = abs(x) + abs(yy) + delta
            err, rk = _F(0), _F(1)
            for i in range(1, len(yc)):
                err += i * abs(yc[i]) * delta * rk
                rk *= rad
            m2, mag = re * re + im * im, abs(re) + abs(im)
            lo2, hi2 = m2 - 2 * err * mag, m2 + 2 * err * mag + err * err
            if lo2 <= 0:
                return None
            lo, hi = _enclose_log(lo2, hi2)
            row_m.append(A.e[k] * (lo + hi) / 2)
            row_r.append(A.e[k] * (hi - lo) / 2)
        mids.append(row_m)
        rads.append(row_r)

    def upper_norm(v):
        s = sum(t * t for t in v)
        return _F(_math.isqrt(s.numerator * (1 << 200) // s.denominator) + 1, 1 << 100)
    # det(M + E) - det(M) expands into products of rows of M and E; by
    # Hadamard's inequality its size is at most prod(|m_i| + |e_i|) - prod |m_i|.
    pa, pab = _F(1), _F(1)
    for m, e in zip(mids, rads):
        x, y = upper_norm(m), upper_norm(e)
        pa, pab = pa * x, pab * (x + y)
    D, slack = abs(_fdet(mids)), pab - pa
    Rlo, Rhi = _regulator_bounds(R_str)
    if D <= slack or Rlo <= 0:
        return None
    return (D - slack) / Rhi, (D + slack) / Rlo


def _normalize_units(A, basis):
    """Reduce the basis in log space; per unit the smaller of u and 1/u, with
    a positive leading coefficient in the power basis."""
    r = len(basis)
    rows = [[round(t * (1 << 40)) for t in l] + [int(i == j) for j in range(r)] for i, (_, l) in enumerate(basis)]
    out = []
    for row in _nf_lll(rows):
        w = A.product([u for u, _ in basis], row[-r:])
        wi = A.power(w, -1)
        if sum(abs(t) for t in wi) < sum(abs(t) for t in w):
            w = wi
        if next(t for t in reversed(A.y(w)) if t) < 0:
            w = [-t for t in w]
        out.append(w)
    return out


def _general_units(K, R_str, rounds=None):
    """A basis of the units modulo torsion (basis coordinates), proven of
    index 1 against the regulator R_str."""
    import random
    A = _Arith(K)
    r = A.r1 + A.r2 - 1
    Rf = float(R_str)
    rng = random.Random(20261222)
    rounds = rounds or 300 * r
    A._set_prec(256)
    basis, buckets = [], {}
    work = _Work(K, "fundamental units of this field: no basis of index 1 was proven within the search's work bound")

    def add(u):
        l = A.logs(u)
        if max(abs(t) for t in l) < 1e-6:
            return
        cand = basis + [(u, l)]
        if len(basis) < r:
            # independent: the Gram determinant is not small against the lengths
            vs = [x[1] for x in cand]
            G = [[sum(a * b for a, b in zip(p, q)) for q in vs] for p in vs]
            size = 1.0
            for i in range(len(vs)):
                size *= G[i][i]
            if _fdet(G) > 1e-12 * size:
                basis.append((u, l))
            return
        # One relation among r + 1 units: LLL on (scaled logs | identity)
        # puts it first and leaves a basis of the lattice they span.
        k = len(l)
        rows = [[round(t * (1 << 40)) for t in x[1]] + [int(i == j) for j in range(r + 1)] for i, x in enumerate(cand)]
        red = _nf_lll(rows)
        small = [row[k:] for row in red if all(abs(t) < (1 << 20) for t in row[:k])]
        if len(small) != 1:
            return
        # The exponent vectors modulo the relation, LLL-reduced in log space.
        W = _complement(small[0])
        logs = [[sum(e * x[1][t] for e, x in zip(w, cand)) for t in range(k)] for w in W]
        new = []
        for row in _nf_lll([[round(t * (1 << 40)) for t in l] + w for l, w in zip(logs, W)]):
            if max(abs(t) for t in row[k:]) > 1000:
                return
            w = A.product([x[0] for x in cand], row[k:])
            new.append((w, A.logs(w)))
        if _log_regulator(A, [x[1] for x in new]) < 0.999 * _log_regulator(A, [x[1] for x in basis]):
            basis[:] = new

    torsion = []

    def saturate():
        # At index k = Reg/R > 1, for each prime p | k some product of the
        # basis with exponents in [0, p) is a p-th power times a root of
        # unity. Its root has |sigma_k| = exp(target_k): look among the
        # short vectors under the weights exp(-target).
        reg = _log_regulator(A, [x[1] for x in basis])
        k = round(reg / Rf)
        if k < 2 or abs(reg / Rf - k) > 0.05:
            return
        if not torsion:
            w = K.number_of_roots_of_unity()
            torsion.extend(c for c in _short_vectors(A, A.n) if A.power(c, w) == A.one)
        for p in range(2, min(k, 50) + 1):
            if k % p or any(p % q == 0 for q in range(2, p)) or p ** r > 3000:
                continue
            for a in _projective_points(p, r):
                work.spend(A.n)
                target = [sum(e * x[1][t] for e, x in zip(a, basis)) / p for t in range(r + 1)]
                eta = A.product([x[0] for x in basis], a)
                for c in _short_vectors(A, A.n, [-t for t in target]):
                    cp = A.power(c, p)
                    if any(A.mul(cp, z) == eta for z in torsion):
                        add(c)
                        return

    # Weights at log scales from 1/4 up to beyond a typical unit's size
    # (R^(1/r)), and to log R for bases of very unequal units.
    top = 3 * max(1.0, Rf ** (1.0 / r)) + 2 * _math.log(1 + Rf)
    tried = None
    for it in range(rounds):
        scale = _math.exp(rng.uniform(_math.log(0.25), _math.log(top))) if it else 0
        v = [rng.uniform(-scale, scale) for _ in range(r + 1)]
        mean = sum(e * t for e, t in zip(A.e, v)) / A.n
        red = [row[-A.n:] for row in _nf_lll(A.rows([t - mean for t in v]))]
        # (the rows and their sums and differences in pairs)
        elts = red + [[x + s * y for x, y in zip(p, q)] for i, p in enumerate(red) for q in red[i + 1:] for s in (1, -1)]
        work.spend(len(elts))
        for c in elts:
            l = A.logs(c)
            if l is None or sum(e * t for e, t in zip(A.e, l)) > 40:
                continue
            N = A.norm(c)
            m = abs(N)
            if m == 1:
                add(c)
                continue
            bucket = buckets.setdefault(m, [])
            for c2, adj2, N2 in bucket:
                q = A.mul(c, adj2)
                if all(t % m == 0 for t in q):
                    add([t // N2 for t in q])
                    break
            else:
                if len(bucket) < 24:
                    bucket.append((c, A.adjoint(c, N), N))
        if len(basis) == r and _log_regulator(A, [x[1] for x in basis]) >= 1.5 * Rf and it % 4 == 3:
            saturate()
        if len(basis) == r and _log_regulator(A, [x[1] for x in basis]) < 1.5 * Rf:
            units = _normalize_units(A, basis)
            if units == tried:
                continue
            tried = units
            digits = 40
            while digits <= 2560:
                box = _certify_units(A, units, R_str, digits)
                if box is not None and box[1] - box[0] < _F(1, 4):
                    if box[1] < 1:
                        raise RuntimeError("units of regulator below the field's regulator %s" % R_str)
                    if box[1] < 2:
                        return A, units
                    break
                digits *= 2
    raise NotImplementedError("fundamental units of this field: no basis of index 1 was proven within %d rounds" % rounds)


def _arith(K):
    A = K.__dict__.get("_unit_arith")
    if A is None:
        A = K.__dict__["_unit_arith"] = _Arith(K)
    return A


def _general_log(U, u):
    """(torsion exponent, free exponents) of a unit u in U's generators."""
    K = U._K
    A = _arith(K)
    try:
        c = A.exact(u._c)
    except ValueError:
        raise ValueError("not a unit of this group") from None
    if abs(A.norm(c)) != 1:
        raise ValueError("not a unit of this group")
    eps = [A.exact(v._c) for v in U.fundamental_units()]
    r = len(eps)
    L = [A.logs(v)[:r] for v in eps]
    lu = A.logs(c)[:r]
    # x L = lu over the reals, then exactly: u / prod eps^x is torsion.
    x = [float(t) for t in _qsolve([[_F(t) for t in row] for row in L], [_F(t) for t in lu])]
    if any(abs(t - round(t)) > 0.1 for t in x):
        raise ArithmeticError("unit coordinates were not resolved")
    x = [-round(t) for t in x]
    t = K._from_model(A.y(A.mul(c, A.product(eps, x))))
    for i, z in enumerate(U.roots_of_unity(), 1):
        if z == t:
            return (i % U.torsion_generator_order(),) + tuple(-e for e in x)
    raise ArithmeticError("unit coordinates were not resolved")


def _short_vectors(A, bound, v=None):
    """Basis coordinates of the nonzero x with sum e_k |exp(v_k) sigma_k(x)|^2
    at most bound (Fincke and Pohst, on an LLL-reduced basis; floating point
    with a small margin: callers check what they use)."""
    n, bits = A.n, 40
    if v is None:
        v = [0.0] * (A.r1 + A.r2)
    if not A.prec:
        A._set_prec(256)
    red = _nf_lll(A.rows(v, bits))
    m = len(red[0]) - n
    wt = [1] * A.r1 + [2] * (m - A.r1)
    # (the rows carry relative weights, the least being 1, times 2^bits)
    shift = 2 * min(v) - 2 * bits * _LN2

    def real(g):
        return _math.copysign(_math.exp(_math.log(abs(g)) + shift), g) if g else 0.0
    G = [[real(sum(w * a[k] * b[k] for k, w in enumerate(wt))) for b in red] for a in red]
    # G = sum_i q_ii (x_i + sum_{j>i} q_ij x_j)^2
    q = [row[:] for row in G]
    for i in range(n):
        for j in range(i + 1, n):
            q[j][i] = q[i][j]
            q[i][j] /= q[i][i]
        for k in range(i + 1, n):
            for l in range(k, n):
                q[k][l] -= q[k][i] * q[i][l]
    out, x = [], [0] * n
    bound *= 1 + 1e-6

    def rec(i, left):
        c = -sum(q[i][j] * x[j] for j in range(i + 1, n))
        t = (max(left, 0) / q[i][i]) ** 0.5
        for y in range(_math.ceil(c - t - 1e-9), _math.floor(c + t + 1e-9) + 1):
            x[i] = y
            rest = left - q[i][i] * (y - c) ** 2
            if i:
                rec(i - 1, rest)
            elif any(x):
                out.append([sum(a * b[m + k] for a, b in zip(x, red)) for k in range(n)])
        x[i] = 0
    rec(n - 1, bound)
    return out


def _short_root_of_unity(K, w):
    """A primitive w-th root of unity: an element with T2 equal to the degree
    (Kronecker), among the short vectors."""
    from _sage_nf import _sa
    A = _arith(K)
    for c in _short_vectors(A, A.n):
        if A.power(c, w) == A.one and all(A.power(c, w // p) != A.one for p, _ in _sa().factor(w)):
            return K._from_model(A.y(c))
    return None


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
        z = _short_root_of_unity(K, w)
        if z is not None:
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
        if self._K.degree() == 4 and self.rank() == 1 and self.fundamental_units()[0] == _quartic_unit_or_none(self._K):
            v = _quartic_cyclotomic_unit(self._K)
            _, e = _quadratic_log(_cyclotomic_real_norm(u), _cyclotomic_real_norm(v))
            torsion = u / _unit_power(v, e)
            for i, z in enumerate(self.roots_of_unity(), 1):
                if z == torsion:
                    return (i % w, e)
        return _general_log(self, u)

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
    # (pickles from before the general S-unit groups have the default)
    _basis = None

    def __init__(self, units, primes):
        super().__init__(units._K, units._proof, units._unconditional)
        self._units = units
        self._primes = primes
        self._basis = None
        try:
            if len({P._p for P in primes}) != len(primes):
                raise NotImplementedError("separate valuations over a common prime are unavailable")
            self._extra = tuple(_s_generator(P, len(primes) == 1, self._proof) for P in primes)
        except NotImplementedError:
            self._extra, self._basis = _s_generators(self._K, primes, self._proof)

    def __eq__(self, other):
        return isinstance(other, _SUnitGroup) and self._units == other._units and self._primes == other._primes

    def __repr__(self):
        if not self._primes:
            return repr(self._units)
        labels = []
        for P, v in zip(self._primes, self._extra):
            if self._basis is None and abs(v.norm()) == P.norm():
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
        if self._basis is not None:
            return _s_log(self, u)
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


def _s_generators(K, primes, proof):
    """Generators of the principal ideals in a basis of the exponent vectors
    e with prod P_i^e_i principal (the kernel of Z^S -> Cl, from the class
    logs), and that basis (rows)."""
    from _sage_nf import _nf
    k = len(primes)
    C = K.class_group(proof=proof)
    cyc = list(C.invariants())
    g = len(cyc)
    logs = [list(C(P).exponents()) if g else [] for P in primes]
    rows = [l + [int(i == j) for j in range(k)] for i, l in enumerate(logs)]
    rows += [[d * int(t == s) for s in range(g)] + [0] * k for t, d in enumerate(cyc)]
    H = _nf().hermite_form(rows)
    E = [r[g:] for r in H if not any(r[:g])]
    if len(E) != k:
        raise ArithmeticError("the S-unit exponent lattice is not of full rank")
    gens = []
    for e in E:
        I = K.ideal(1)
        for P, a in zip(primes, e):
            if a:
                I = I * P ** a
        gens.append(_principal_generator(K, I))
    return tuple(gens), E


def _principal_generator(K, I, rounds=2000, top=None):
    """A generator of the principal fractional ideal I: an element of its
    numerator whose norm has the numerator's absolute norm, found by LLL
    under random weights. The generator is checked exactly, and the
    regulator only sets the weights' range, so no proof of it is needed."""
    import random
    num, den = I.integral_split()
    A = _arith(K)
    if not A.prec:
        A._set_prec(256)
    N = int(num.norm())
    M = [A.exact(b._c) for b in num.basis()]
    n = A.n
    rng = random.Random(3)
    r = A.r1 + A.r2 - 1
    if top is None:
        top = 3 + 2 * _math.log(2 + abs(float(K.regulator(proof=False)))) if r else 1
    work = _Work(K, "no generator of this principal ideal was found within the search's work bound")
    for it in range(rounds):
        work.spend(n * (n + 1) // 2)
        scale = _math.exp(rng.uniform(_math.log(0.25), _math.log(top))) if it else 0
        v = [rng.uniform(-scale, scale) for _ in range(r + 1)]
        R = A.rows(v)
        m = len(R[0]) - n
        rows = [[sum(a * R[j][col] for j, a in enumerate(row)) for col in range(m)] + [int(i == j) for j in range(n)] for i, row in enumerate(M)]
        red = [x[-n:] for x in _nf_lll(rows)]
        for x in red + [[a + b for a, b in zip(p, q)] for i, p in enumerate(red) for q in red[i + 1:]]:
            c = [sum(a * M[i][j] for i, a in enumerate(x)) for j in range(n)]
            if any(c) and abs(A.norm(c)) == N:
                return K._from_model(A.y(c)) / den
    raise NotImplementedError("no generator of this principal ideal was found")


def _s_log(G, u):
    """Coordinates of an S-unit: valuations at S in the basis of exponent
    vectors, then the unit left over."""
    K = G._K
    J = K.ideal(u)
    w = [J.valuation(P) for P in G._primes]
    x = _qsolve(G._basis, w)
    if any(t.denominator != 1 for t in x):
        raise ValueError("not an S-unit")
    v = u
    for gen, a in zip(G._extra, x):
        if a:
            v = v / _unit_power(gen, int(a))
    if not v.is_integral() or abs(v.norm()) != 1:
        raise ValueError("not an S-unit")
    return G._units.log(v) + tuple(int(t) for t in x)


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
