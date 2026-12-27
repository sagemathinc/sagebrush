"""Class functions of finite permutation groups, with exact cyclotomic values."""

from fractions import Fraction as _Fraction
from functools import lru_cache
from math import factorial, gcd, lcm

from _sage_nf import _cyclotomic_coordinates, _prime_divisors


def admit(what, size):
    from _capacity import heap_figure
    from _memguard import memory_guard
    budget = heap_figure() // 4
    if size > budget:
        raise memory_guard(what, size, budget, "one character calculation")


def _partitions(n):
    # Descending lexicographic order on descending partitions.
    if n == 0:
        yield ()
        return
    a = [n]
    while True:
        yield tuple(a)
        rem = 1
        while a and a[-1] == 1:
            a.pop()
            rem += 1
        if not a:
            return
        a[-1] -= 1
        q, r = divmod(rem, a[-1])
        a.extend([a[-1]] * q)
        if r:
            a.append(r)


def _admit_partitions(n, table):
    # Count partitions first. Stop as soon as even the partial count
    # for parts of size at most m exceeds the session's budget.
    counts = [1] + [0]*n
    for m in range(1, n+1):
        for j in range(m, n+1):
            counts[j] += counts[j-m]
        if table:
            admit("Character table", counts[n]**2*256)
        else:
            admit("Symmetric group classes", counts[n]*(256+40*n))


def _symmetric_rows(n, types):
    # Murnaghan–Nakayama in beta numbers. Lowering a bead through h
    # other beads removes a border strip of height h.
    @lru_cache(None)
    def value(beads, cycles):
        if not cycles:
            return 1
        total = 0
        for i, b in enumerate(beads):
            c = b - cycles[0]
            if c < 0 or c in beads:
                continue
            j = i+1
            while j < len(beads) and beads[j] > c:
                j += 1
            moved = beads[:i] + beads[i+1:j] + (c,) + beads[j:]
            total += (-1)**(j-i-1) * value(moved, cycles[1:])
        return total
    result = []
    for part in _partitions(n):
        beads = tuple(x+len(part)-i-1 for i, x in enumerate(part))
        result.append(tuple(value(beads, t) for t in types))
    return result[::-1]


def _trace(m, spectrum):
    # Write the sum of roots in a smaller field whenever the spectrum
    # is invariant under the relative Galois group. For p^2 | m the
    # non-fixed orbits sum to zero. Otherwise use CRT and sum of the
    # nontrivial p-th roots = -1.
    c = [0]*m
    for x in spectrum:
        c[x] += 1
    for p in _prime_divisors(m):
        while m % p == 0:
            q = m//p
            if q % p == 0:
                if any(c[j] != c[(j+q)%m] for j in range(m) if j%p):
                    break
                c = c[::p]
            else:
                if any(c[(i*p+j*q)%m] != c[(i*p+q)%m] for i in range(q) for j in range(2,p)):
                    break
                c = [c[i*p] - c[(i*p+q)%m] for i in range(q)]
            m = q
    return tuple(c)


def _embed(c, n):
    if n % len(c):
        raise ValueError("incompatible cyclotomic orders")
    a = [0]*n
    a[::n//len(c)] = c
    return a


def _values(rows, n):
    from sage_all import CyclotomicField
    admit("Cyclotomic character values", len(rows)*len(rows[0])*(96+32*n))
    K = CyclotomicField(n)
    cache = {}

    def element(c):
        if c not in cache:
            cache[c] = K(c[0]) if len(c) == 1 else K(_embed(c, n))
        return cache[c]
    return K, [tuple(element(c) for c in row) for row in rows]


def _linear_order(m):
    # Dual of a cyclic group: extend by one prime-order layer at a time.
    indices, parts = [0], list(_prime_divisors(m))
    power = 0
    while len(indices) < m:
        power += 1
        for p in parts:
            q = p**power
            if m % q:
                continue
            u = m
            while u % p == 0:
                u //= p
            step = (m//q)*pow(u, -1, q)
            indices = [(a+j*step)%m for j in range(p) for a in indices]
    return {e: i for i, e in enumerate(indices)}


def _row_order(group, orders, spectra, rows):
    from sage_permgroup import DihedralGroup, PermutationGroupElement, _Generated
    # Sort first by degree. For linear characters order by the dual
    # coordinates on the generators, keeping the trivial row first.
    axes = []
    gens = group.gens()
    if type(group) is _Generated or (isinstance(group, DihedralGroup) and group.is_abelian()):
        gens = sorted(gens, key=lambda g: g._im)
    elif isinstance(group, DihedralGroup):
        # (the rotation and the reflection that fixes 1, by which Sage orders the rows; gens() has 1, ..., n reversed)
        gens = [gens[0], PermutationGroupElement._make((0,) + tuple(range(group._n - 1, 0, -1)))]
    if sum(len(row[0]) == 1 for row in spectra) == 1:
        gens = []
    for g in gens:
        j = group._class_index(g)
        if j and j not in axes:
            axes.append(j)
    ranks = {j: _linear_order(orders[j]) for j in axes}

    def key(i):
        s = spectra[i]
        d = len(s[0])
        if d == 1:
            return d, tuple(ranks[j][s[j][0]] for j in axes)
        if isinstance(group, DihedralGroup) or getattr(group, "_dicyclic", False):
            j = axes[0]
            e = min(s[j])
            return d, -gcd(e, orders[j]), e
        return d, tuple(rows[i])
    return sorted(range(len(rows)), key=key)


def character_data(group):
    from sage_permgroup import SymmetricGroup, AlternatingGroup, _Generated
    if isinstance(group, SymmetricGroup):
        _admit_partitions(group._n, True)
    reps = group.conjugacy_classes_representatives()
    k = len(reps)
    admit("Character table", k*k*256)
    types = [tuple(int(t) for t in g.cycle_type()) for g in reps]
    n = group._n
    size = int(group.order())
    full = factorial(n) if n <= 2*size else None
    if isinstance(group, SymmetricGroup) or size == full:
        raw = _symmetric_rows(n, types)
        K, rows = _values([[(x,) for x in r] for r in raw], 1)
        irr = rows
        if type(group) is _Generated:
            irr = sorted(rows, key=lambda row: (int(row[0]._integer_()), tuple(-x._integer_() for x in row)))
        # Transpositions generate S_n. Their -1 eigenspace has dimension
        # (degree - trace)/2, determining the determinant on every class.
        if n >= 2:
            j = types.index((2,) + (1,)*(n-2))
            parity = [(n-len(t)) % 2 for t in types]
            signs = [int((r[0]-r[j])._integer_())//2 % 2 for r in irr]
            group._cache["determinants"] = [[(2, a*b) for a in parity] for b in signs]
        return K, rows, irr
    orders = [int(g.order()) for g in reps]
    spectra = group._q("characters", natural=group._natural_action())
    cache = {}

    def trace(m, s):
        key = (m, tuple(s))
        if key not in cache:
            cache[key] = _trace(m, s)
        return cache[key]
    raw = [[trace(m, s) for m, s in zip(orders, row)] for row in spectra]
    fields = [lcm(*(len(c) for c in row)) for row in raw]
    conductor = lcm(*fields)
    K, rows = _values(raw, conductor)
    irr = [row if f == conductor else _values([r], f)[1][0] for f, r, row in zip(fields, raw, rows)]
    order = _row_order(group, orders, spectra, raw)
    table = order
    # In the natural action the A_n rows come from restrictions of
    # S_n irreducibles. Self-conjugate partitions split into a pair.
    if n >= 3 and 2*size == full and all(g.sign() == 1 for g in group.gens()):
        restricted = _symmetric_rows(n, types)
        positions = {r: i for i, r in reversed(list(enumerate(restricted)))}
        # Conjugation by an odd permutation swaps exactly the classes
        # with repeated cycle types. Adding the two conjugate characters
        # recovers their S_n row even for a rational split (e.g. A_9).
        partner = [next((j for j, u in enumerate(types) if u == t and j != i), i) for i, t in enumerate(types)]

        def alt_key(i):
            r = irr[i]
            j = next((j for j, h in enumerate(partner) if r[j] != r[h]), None)
            if j is None:
                return positions[tuple(x._integer_() for x in r)], 0
            parent = tuple((x+r[h])._integer_() for x, h in zip(r, partner))
            leading = next((c for c in reversed(r[j].list()) if c), 0)
            return positions[parent], -leading if fields[i] > 1 else leading
        table = sorted(order, key=alt_key)
        if isinstance(group, AlternatingGroup):
            order = table
    # Retain determinants as exponents, so a high-dimensional
    # determinant needs no further class searches or exterior powers.
    group._cache["determinants"] = [
        [(m, sum(s)%m) for m, s in zip(orders, spectra[i])] for i in order]
    return K, [rows[i] for i in table], [irr[i] for i in order]


def _twice_trace(x, d):
    """Twice the trace of x/(1-zeta_d) over the primitive roots."""
    from sage_all import GAPError
    c = _cyclotomic_coordinates(x)
    if d % len(c):
        raise GAPError("value outside the cyclic restriction field")
    # Inclusion-exclusion removes the nonprimitive roots. Over all
    # nonidentity k-th roots u, sum u^i/(1-u) starts at (k-1)/2
    # and its first difference is 1 - k*[k divides i].
    terms = [(d, 1)]
    for p in _prime_divisors(d):
        terms += [(k//p, -sign) for k, sign in terms]
    total = 0
    for i, a in enumerate(c):
        if a:
            e = i*(d//len(c))
            total += a*sum(sign*(k-1 + 2*e - 2*k*((e+k-1)//k)) for k, sign in terms)
    return total


def _need_group(G):
    # The kinds of error Sage raises for other arguments.
    from sage_permgroup import PermutationGroup
    if G is None:
        raise AttributeError("expected a permutation group, not None")
    if not isinstance(G, PermutationGroup):
        from sage_all import GAPError
        raise GAPError("expected a permutation group")


def _within(H, G):
    # By points, not by places in the domains. (is_subgroup would also record a membership test on a projective group.)
    return bool(H._subgroup_query(G, "is_subgroup"))


def _placed(g, G):
    """The permutation g, known to lie in G, as an element of G. (G(g) would build the stabilizer chain of g's parent.)"""
    return g if g._parent is G else G._elt(G._images(g))


def _foreign(x):
    """Whether x is one of Python's or NumPy's objects that Sage doesn't pass on to GAP: an AttributeError there."""
    module = type(x).__module__.split(".")[0]
    return (type(x) is _Fraction or module == "numpy"
            or module == "builtins" and not isinstance(x, (int, str, list, tuple, dict)))


def _class_values(values, n):
    """The first n of a sequence of values, as exact numbers."""
    from _sage_poly import Polynomial, QQ
    from _sage_qqbar import AlgebraicNumber
    from sage_all import GAPError
    for x in values:
        if _foreign(x):
            raise AttributeError("%r is not a character value" % (x,))
    if len(values) < n:
        raise GAPError("one value per conjugacy class is required")
    result = []
    for x in values[:n]:
        if isinstance(x, (AlgebraicNumber, Polynomial)):
            try:
                x = QQ(x)
            except (TypeError, ValueError):
                raise GAPError("%s is not a character value" % (x,)) from None
        elif isinstance(x, (bool, ClassFunction)) or not (isinstance(x, (int, _Fraction))
                                         or hasattr(getattr(x, "_K", None), "_cyclotomic_order")):
            raise GAPError("%s is not a character value" % (x,))
        result.append(x)
    return result


class ClassFunction:
    """A function specified by its values in conjugacy class order."""
    def __init__(self, group, values):
        from sage_all import CyclotomicField
        self._group = group
        values = tuple(values)
        if len(values) != len(group._classes()):
            from sage_all import GAPError
            raise GAPError("one value per conjugacy class is required")
        if any(isinstance(v, bool) for v in values):
            from sage_all import GAPError
            raise GAPError("boolean character value")
        # Arithmetic can lower the conductor of an entire row. Keep a
        # single field for its values, even for entries in subfields.
        n = lcm(*(len(_cyclotomic_coordinates(v)) if hasattr(getattr(v, "_K", None), "_cyclotomic_order")
                  else 1 for v in values))
        self._K = next((v._K for v in values if getattr(getattr(v, "_K", None), "_cyclotomic_order", None) == n), None)
        if self._K is None:
            admit("Class function", len(values)*128*n)
            self._K = CyclotomicField(n)
        self._v = self._convert(values, self._K)

    @staticmethod
    def _convert(values, K):
        def convert(x):
            if hasattr(x, "_K") and x._K is not K:
                c = _cyclotomic_coordinates(x)
                return K(c[0]) if len(c) == 1 else K(_embed(c, K._cyclotomic_order))
            return K(x)
        return tuple(convert(x) for x in values)

    def __repr__(self):
        return "Character of %s" % self._group

    def domain(self):
        return self._group

    def __iter__(self):
        return iter(self._v)

    def values(self):
        return list(self._v)

    def __call__(self, g):
        from sage_permgroup import PermutationGroupElement
        if not isinstance(g, PermutationGroupElement):
            raise AttributeError("expected a permutation group element")
        try:
            return self._v[self._group._class_index(g)]
        except (ValueError, KeyError):
            from sage_all import GAPError
            raise GAPError("argument outside the character domain") from None

    @staticmethod
    def _scalar(v):
        from sage_all import ZZ
        if any(v._c[1:]):
            return v
        return v.list()[0] if v._c[0].denominator != 1 else ZZ(v)

    def degree(self):
        return self._scalar(self._v[0])

    def __eq__(self, other):
        if not isinstance(other, ClassFunction) or self._group != other._group:
            return False
        return all(x == y for x, y in self._pairs(other, places=True))

    def __hash__(self):
        # Equal domains need not list their conjugacy classes in the
        # same order. Hash the multiset of values independently of it.
        return hash((self._group, tuple(sorted(map(hash, self._v)))))

    def _pairs(self, other, places=False):
        """The values of both on self's classes. places: groups that are == are matched by the places of their points."""
        from sage_all import CyclotomicField
        a, b = self._v, other._v
        G, H = self._group, other._group
        if G is not H:
            # The same permutations, whatever ambient groups the domains record:
            # == distinguishes those, and only on its left side.
            if G.order() == H.order() and _within(H, G):
                place = _placed
            elif places and (G == H or H == G):
                from sage_permgroup import _same_positions as place
            else:
                from sage_all import GAPError
                raise GAPError("different character domains")
            reps = G.conjugacy_classes_representatives()
            if reps != H.conjugacy_classes_representatives():
                b = [other(place(g, H)) for g in reps]
        if self._K is not other._K:
            n = lcm(self._K._cyclotomic_order, other._K._cyclotomic_order)
            admit("Class function arithmetic", len(a)*256*n)
            K = CyclotomicField(n)
            a, b = self._convert(a, K), self._convert(b, K)
        return zip(a, b)

    def __add__(self, other):
        if not isinstance(other, ClassFunction):
            raise NotImplementedError("addition requires a class function")
        return ClassFunction(self._group, [x+y for x, y in self._pairs(other, places=True)])

    def __neg__(self):
        return ClassFunction(self._group, [-x for x in self])

    def __sub__(self, other):
        if not isinstance(other, ClassFunction):
            raise NotImplementedError("subtraction requires a class function")
        return self + (-other)

    def __mul__(self, other):
        if isinstance(other, ClassFunction):
            return ClassFunction(self._group, [x*y for x, y in self._pairs(other)])
        if hasattr(getattr(other, "_K", None), "_cyclotomic_order"):
            from sage_all import CyclotomicField
            n = lcm(self._K._cyclotomic_order, other._K._cyclotomic_order)
            admit("Class function arithmetic", len(self._v)*256*n)
            K = CyclotomicField(n)
            a, = self._convert([other], K)
            return ClassFunction(self._group, [x*a for x in self._convert(self, K)])
        if other is None or isinstance(other, (str, list, tuple)):
            self._class_function(other)
        return ClassFunction(self._group, [x*other for x in self])

    __rmul__ = __mul__

    def __pow__(self, k):
        if not isinstance(k, int):
            raise NotImplementedError("expected an integer exponent")
        if k < 0 and not all(self._v):
            raise TypeError("a zero character value cannot be inverted")
        return ClassFunction(self._group, [x**k for x in self])

    @staticmethod
    def _class_function(other):
        # The kinds of error Sage raises for other arguments.
        if _foreign(other):
            raise AttributeError("expected a class function, not %r" % (other,))
        if not isinstance(other, ClassFunction):
            from sage_all import GAPError
            raise GAPError("expected a class function on the same group")
        return other

    @staticmethod
    def _fusion(H, G):
        """The class of G that contains each class of its subgroup H, by position."""
        if not _within(H, G):
            from sage_all import GAPError
            raise GAPError("%s is not a subgroup of %s" % (H, G))
        return [G._class_index(_placed(h, G)) for h, _ in H._classes()]

    def restrict(self, H):
        """The restriction to a subgroup H of the domain.

        EXAMPLES::

            sage: chi = SymmetricGroup(4).character([3, 1, -1, 0, -1])
            sage: chi.restrict(AlternatingGroup(4)).values()
            [3, -1, 0, 0]
        """
        _need_group(H)
        return ClassFunction(H, [self._v[i] for i in self._fusion(H, self._group)])

    def induct(self, G):
        """The class function induced to a group G that contains the domain.

        EXAMPLES::

            sage: AlternatingGroup(4).trivial_character().induct(SymmetricGroup(4)).values()
            [2, 0, 2, 2, 0]
        """
        # I. M. Isaacs, Character Theory of Finite Groups, chapter 5: at g the value is
        # |C_G(g)| * sum f(h)/|C_H(h)|, over representatives h of the classes of H inside the class of g.
        _need_group(G)
        H = self._group
        from sage_permgroup import AlternatingGroup
        if isinstance(G, AlternatingGroup):
            # (at least half as many classes as the symmetric group has: refused before a stabilizer chain is built)
            _admit_partitions(G._n, False)
        sums = {}
        for i, x, (_, size) in zip(self._fusion(H, G), self._v, H._classes()):
            sums[i] = sums.get(i, 0) + x*size
        classes, index = G._classes(), G.order()//H.order()
        # (most classes of a large G can miss H)
        values = [self._K.zero()]*len(classes)
        for i, x in sums.items():
            values[i] = x*index/classes[i][1]
        return ClassFunction(G, values)

    def tensor_product(self, other):
        """The product of two class functions on the same group.

        other can also be a sequence of values in the order of the classes; as in Sage, more values than classes are
        passed over.

        EXAMPLES::

            sage: chi = SymmetricGroup(3).character([2, 0, -1])
            sage: chi.tensor_product(chi).values(), chi.tensor_product([1, 2, 3]).values()
            ([4, 0, 1], [2, 0, -3])
        """
        from _sage_combinat import Composition, Partition, Permutation
        if isinstance(other, (list, tuple, Partition, Composition, Permutation)):
            other = ClassFunction(self._group, _class_values(list(other), len(self._v)))
        return self * self._class_function(other)

    def adams_operation(self, k):
        """The class function g -> self(g^k), for any integer k.

        EXAMPLES::

            sage: SymmetricGroup(4).character([3, 1, -1, 0, -1]).adams_operation(2).values()
            [3, 3, 3, 0, -1]
        """
        from operator import index
        if type(k) is _Fraction and k.denominator == 1:
            k = k.numerator
        elif isinstance(k, _Fraction):
            raise TypeError("an Adams operation needs an integer, not the rational number %s" % k)  # (2/1 too, as in Sage)
        k = int(k) if isinstance(k, int) else index(k)
        # (k can be far larger than the order of g)
        return ClassFunction(self._group, [self(g**(k % int(g.order()))) for g, _ in self._group._classes()])

    def scalar_product(self, other):
        from sage_all import ZZ
        self._class_function(other)
        total = 0
        for (_, size), (x,y) in zip(self._group._classes(), self._pairs(other)):
            m = y._K._cyclotomic_order
            if m > 1:
                c = y.list() + [0]*(m-len(y._c))
                y = y._K(c[:1]+c[:0:-1])
            total += x*y*size
        return self._scalar(total/self._group.order())

    def norm(self):
        return self.scalar_product(self)

    def is_irreducible(self):
        return any(self == x for x in self._group.irreducible_characters())

    def decompose(self):
        pairs = [(self.scalar_product(c), c) for c in self._group.irreducible_characters()]
        # Lexicographic order in the root basis at each value's conductor.
        def key(x):
            c = _cyclotomic_coordinates(x)
            return (len(c), *c)
        return tuple(sorted(((m,c) for m, c in pairs if m),
                            key=lambda pair: tuple(key(x) for x in pair[1])))

    def irreducible_constituents(self):
        return tuple(c for m, c in self.decompose())

    def central_character(self):
        from sage_all import GAPError
        if not self._v[0]:
            raise GAPError("a central character requires a nonzero degree")
        return ClassFunction(self._group, [x*s/self._v[0] for x, (_,s) in zip(self, self._group._classes())])

    def _power(self, k, exterior):
        # Newton identities for the complete and elementary symmetric
        # functions of the eigenvalues, with power sums chi(g^j).
        from sage_all import GAPError, _index_value
        if (isinstance(k, (list, tuple)) or type(k) is _Fraction
                or type(k).__module__.split(".")[0] == "numpy" and not isinstance(k, int) and type(k).__name__ != "float64"):
            # (ZZ would read a list as digits; Sage reads 2/1 but not Python's Fraction(2) or a NumPy array of one number)
            raise TypeError("unable to convert %r to an integer" % (k,))
        # (2.0 and '2' are read as 2, as in Sage; None is 0)
        k = _index_value(k)
        if k <= 0:
            raise GAPError("a character power requires a positive integer")
        admit("Character power", (k+1)*128*self._K._cyclotomic_order)
        result = []
        for g, _ in self._group._classes():
            a = [self._K.one()]
            sums = []
            for i in range(1, k+1):
                x = self(g**i)
                sums.append(-x if exterior and i%2 == 0 else x)
                a.append(sum(x*y for x, y in zip(sums, reversed(a)))/i)
            result.append(a[-1])
        return ClassFunction(self._group, result)

    def symmetric_power(self, n):
        return self._power(n, False)

    def exterior_power(self, n):
        return self._power(n, True)

    def determinant_character(self):
        if hasattr(self, "_det"):
            r = [_trace(m, [a]) for m, a in self._det]
            _, rows = _values([r], lcm(*(len(c) for c in r)))
            return ClassFunction(self._group, rows[0])
        if self.degree() == 1:
            return self
        # Determinants multiply on direct sums, including formal
        # differences. An exterior power of the net degree can be wrong.
        from sage_all import ZZ
        result = self._group.trivial_character()
        for m, chi in self.decompose():
            try:
                power = ZZ(m)
            except (TypeError, ValueError):
                return self._cyclic_determinant()
            result = result * (chi.determinant_character() ** power)
        return result

    def _cyclic_determinant(self):
        # A class function may have fractional multiplicities but an
        # integral determinant exponent on every cyclic restriction.
        # Weighting the inverse Fourier transform by -j gives the
        # identity term -(n-1)*degree/2 and one trace per divisor d>1.
        from sage_all import GAPError
        try:
            degree = self._v[0]._rational_()
        except TypeError:
            raise GAPError("determinant requires a rational degree") from None
        row = []
        for g, _ in self._group._classes():
            n = int(g.order())
            admit("Cyclic determinant", 128*n)
            twice = -(n-1)*degree
            for d in range(2, n+1):
                if n % d == 0:
                    twice += _twice_trace(self(g**(n//d)), d)
            exponent = twice/2
            if exponent.denominator != 1:
                raise GAPError("nonintegral determinant exponent")
            row.append(_trace(n, [int(exponent)%n]))
        _, rows = _values([row], lcm(*(len(c) for c in row)))
        return ClassFunction(self._group, rows[0])
