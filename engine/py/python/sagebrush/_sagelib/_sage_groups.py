"""Finitely generated abelian groups and finite matrix groups."""

import operator as _operator
import sys as _sys
from fractions import Fraction as _Fraction


def _admit(what, size):
    from _capacity import heap_figure
    from _memguard import memory_guard
    budget = heap_figure() // 4
    if size > budget:
        raise memory_guard(what, size, budget, "one group")


def _watched(elements, what, size, count=None):
    """The elements, one at a time, stopping while memory is left when the
    caller keeps them all.  size is about the bytes one element takes, count
    their number when it is known and finite.

    Listing a group that cannot fit must end in a MemoryError, but a loop
    that drops each element needs no memory.  So with less than a quarter of
    the memory left, the memory in use must not go on growing.  Near the limit
    the figure counts garbage that is not yet collected, which comes and goes,
    so what counts is the growth over the least figure seen.
    """
    from _capacity import capacity, heap_figure
    total = heap_figure()
    if count is not None and count * size <= total // 4:
        yield from elements
        return
    collected = getattr(_sys, "_sagebrush_heap_used", None)
    step = max(1, (total >> 7) // size)
    held = None
    for i, x in enumerate(elements):
        if i % step == 0:
            free = capacity()["bytes"]
            if free is None or free >= total // 4:
                held = None
            else:
                used = collected() if collected else total - free
                held = used if held is None else min(held, used)
                if used - held > total // 12:
                    from _memguard import memory_guard
                    limit = total // 4 * 3
                    raise memory_guard(what, max((count or 0) * size, used + step * size, limit + 1), limit, "one group")
        yield x


class _Recent:
    """The values used most recently, by key: at least the last `limit`
    bytes of them, and at most about twice that.

    Weak references would not bound this: in JavaScript a weak reference
    keeps its target alive until the running program returns.  Two
    generations make both steps independent of the number of values.
    """

    def __init__(self, limit):
        self.limit, self.total, self.new, self.old = limit, 0, {}, {}

    def get(self, key):
        found = self.new.get(key)
        if found is None:
            found = self.old.get(key)
            if found is None:
                return None
            self.put(key, *found)
        return found[0]

    def put(self, key, value, size):
        self.new[key] = value, size
        self.total += size
        if self.total > self.limit:
            self.old, self.new, self.total = self.new, {}, 0


def _position(i):
    """The integer i as an index; real numbers are refused, as in Sage."""
    if isinstance(i, _Fraction) and i.denominator == 1:
        return int(i.numerator)
    return _operator.index(i)


def _random_integer():
    """An integer, of any size but usually small, with a random sign."""
    from sage_all import randint
    n = 0
    while randint(0, 5):
        n += 1
    return n if randint(0, 1) else -n


def _generator_names(names, n):
    """The n names given as 'x' (x0, x1, ...), 'xy', 'x,y', a list or a tuple."""
    if not isinstance(names, (str, list, tuple)):
        raise AssertionError("names must be a string, a list or a tuple")
    if isinstance(names, str):
        if "," in names:
            out = names.split(",")
        elif n == 0:
            return ()
        elif n == 1:
            out = [names]
        elif len(names) == n and names.isalpha() and len(set(names)) == n:
            # A compact name splits into letters only if they are distinct.
            out = list(names)
        else:
            out = [names + str(i) for i in range(n)]
    else:
        out = names
    if isinstance(names, str) and "," not in names:
        out = [str(x) for x in out]
    else:
        out = [str(x).strip() for x in out]
    seen = set()
    for x in out:
        if not x:
            raise ValueError("variable name must be nonempty")
        if not x.replace("_", "").isalnum():
            raise ValueError("variable name %r is not alphanumeric" % x)
        if not x[0].isalpha():
            raise ValueError("variable name %r does not start with a letter" % x)
        if x in seen:
            raise ValueError("variable name %r appears more than once" % x)
        seen.add(x)
    if len(out) != n:
        raise IndexError("the number of names must equal the number of generators")
    return tuple(out)


def _invariant_factors(orders):
    """The d_1 | d_2 | ... (none 1) of a product of cyclic groups, 0 for Z.

    Z/a x Z/b is Z/gcd(a,b) x Z/lcm(a,b), by the Chinese remainder theorem.
    """
    from math import gcd
    chain = []  # each entry divides the next one
    for m in orders:
        if m < 2:
            continue
        # Insert m from the top: the lcm stays and the gcd moves down.
        for i in reversed(range(len(chain))):
            g = gcd(chain[i], m)
            chain[i], m = chain[i] // g * m, g
            if m == 1:
                break
        if m > 1:
            chain.insert(0, m)
    return tuple(chain) + (0,) * sum(m == 0 for m in orders)


_abelian_groups = _Recent(1 << 25)


class AbelianGroup:
    """A product of cyclic factors, with order zero denoting an infinite factor.

    EXAMPLES::

        sage: A = AbelianGroup([4,6], names='ab'); A
        Multiplicative Abelian group isomorphic to C4 x C6
        sage: A.elementary_divisors(), A([5,-3]).order()
        ((2, 12), 4)
        sage: A is AbelianGroup(2, [4,6], names='ab')
        True
    """

    def __new__(cls, n, gens_orders=None, names="f"):
        from sage_all import _int_value
        if isinstance(n, (tuple, list)):
            if gens_orders is not None:
                raise TypeError("specify the generator orders only once")
            gens_orders, n = n, len(n)
        n = _int_value(n)
        orders = tuple(_int_value(x) for x in (gens_orders or ()))
        if n < len(orders):
            raise ValueError("%d generator orders given for %d generators" % (len(orders), n))
        if any(x < 0 for x in orders):
            raise ValueError("generator orders must be nonnegative")
        _admit("AbelianGroup generators", n * 128)
        orders = (0,) * (n - len(orders)) + orders
        key = tuple(names) if isinstance(names, list) else names
        checked = _generator_names(names, n)
        # One parent for each presentation: factors in order, names as given.
        try:
            found = _abelian_groups.get((orders, key))
        except TypeError:  # (an unhashable name)
            key = checked
            found = _abelian_groups.get((orders, key))
        if found is None:
            found = object.__new__(cls)
            found._orders, found._name_key, found._names = orders, key, checked
            _abelian_groups.put((orders, key), found, 1000 + 200 * n + sum(m.bit_length() for m in orders) // 8)
        return found

    def __eq__(self, other):
        if isinstance(other, _AbelianSubgroup):
            return other == self
        return self is other or (isinstance(other, AbelianGroup) and self._orders == other._orders
                                 and self._name_key == other._name_key)

    def __hash__(self):
        return hash((self._orders, self._name_key))

    def __reduce__(self):
        names = self._name_key
        return AbelianGroup, (len(self._orders), self._orders, names)

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __repr__(self):
        if not self._orders:
            return "Trivial Abelian group"
        return "Multiplicative Abelian group isomorphic to " + " x ".join(
            "C%d" % m if m else "Z" for m in self._orders)

    def _latex_(self):
        return "$\\mathrm{AbelianGroup}( %d, %r )$" % (len(self._orders), self._orders)

    def order(self):
        from sage_all import Integer, Infinity
        from math import prod
        return Infinity if 0 in self._orders else Integer(prod(self._orders))

    cardinality = order

    def __len__(self):
        if 0 in self._orders:
            raise NotImplementedError("group must be finite")
        return int(self.order())

    def __bool__(self):
        return not self.is_trivial()

    def ngens(self):
        from sage_all import Integer
        return Integer(len(self._orders))

    def gen(self, i=0):
        if not 0 <= i < len(self._orders):
            raise IndexError("generator index out of range")
        return _AbelianElement(self, {_position(i): 1})

    def gens(self):
        return tuple(self.gen(i) for i in range(len(self._orders)))

    def variable_names(self):
        return self._names

    def variable_name(self):
        return self._names[0]

    def gens_dict(self):
        return dict(zip(self._names, self.gens()))

    def one(self):
        return _AbelianElement(self, {})

    identity = one

    def an_element(self):
        return _AbelianElement(self, {i: 1 for i in range(len(self._orders))})

    def random_element(self):
        from sage_all import randint
        return _AbelianElement(self, {i: int(randint(0, m - 1)) if m else _random_integer()
                                      for i, m in enumerate(self._orders)})

    def gens_orders(self):
        from sage_all import Integer
        return tuple(Integer(m) for m in self._orders)

    invariants = gens_orders

    def elementary_divisors(self):
        """The invariant factors, each dividing the next, then 0 for each Z.

        EXAMPLES::

            sage: AbelianGroup([12,18,20]).elementary_divisors()
            (2, 12, 180)
        """
        from sage_all import Integer
        return tuple(Integer(d) for d in _invariant_factors(self._orders))

    def exponent(self):
        from math import lcm
        from sage_all import Integer
        return Integer(0 if 0 in self._orders else lcm(*self._orders))

    def is_finite(self):
        return 0 not in self._orders

    def is_trivial(self):
        return all(m == 1 for m in self._orders)

    def is_cyclic(self):
        return len(_invariant_factors(self._orders)) <= 1

    def is_abelian(self):
        return True

    is_commutative = is_abelian

    # --- subgroups
    def _ambient_lattice(self):
        """(the ambient group, the lattice of exponent vectors of the elements)."""
        one = [[int(i == j) for j in range(len(self._orders))] for i in range(len(self._orders))]
        return self, _Lattice(self._orders, one)

    def subgroup(self, gens):
        """The subgroup generated by the given elements.

        EXAMPLES::

            sage: A = AbelianGroup([4,6]); f0, f1 = A.gens()
            sage: H = A.subgroup([f0*f1^2]); H
            Multiplicative Abelian subgroup isomorphic to C3 x C4 generated by {f0*f1^2}
            sage: H.order(), f1^2 in H, f1 in H
            (12, True, False)
        """
        return _AbelianSubgroup(self, gens)

    def is_subgroup(self, other):
        """Whether this group is contained in other."""
        if self is other:
            return True
        if not isinstance(other, AbelianGroup):
            return False
        if not self.gens():
            return True  # (without generators: in every group, as in Sage)
        G, L = self._ambient_lattice()
        H, M = other._ambient_lattice()
        return G == H and all(v in M for v in L.rows)

    def __le__(self, other):
        return self.is_subgroup(other) if isinstance(other, AbelianGroup) else NotImplemented

    def __ge__(self, other):
        return other.is_subgroup(self) if isinstance(other, AbelianGroup) else NotImplemented

    def __lt__(self, other):
        return self != other and self.is_subgroup(other) if isinstance(other, AbelianGroup) else NotImplemented

    def __gt__(self, other):
        return self != other and other.is_subgroup(self) if isinstance(other, AbelianGroup) else NotImplemented

    def torsion_subgroup(self, n=None):
        """The elements of finite order, or those of order dividing n."""
        from math import gcd
        if n is not None:
            from sage_all import _int_value
            n = _int_value(n)
            if n < 1:
                raise ValueError("n must be a positive integer")
        return self.subgroup([_AbelianElement(self, {i: 1 if n is None else m // gcd(m, n)})
                              for i, m in enumerate(self._orders) if m])

    def subgroups(self):
        """All the subgroups of a finite group.

        They correspond to the lattices between the relation lattice and
        Z^n, listed by Hermite normal form, one column after the other.
        """
        if 0 in self._orders:
            raise ValueError("group must be finite")
        if self.is_trivial():
            return [self]
        n = len(self._orders)
        _admit("Subgroups of an AbelianGroup", int(self.number_of_subgroups()) * (1500 + 200 * n * n))
        out = []
        for rows in _intermediate_lattices(self._orders):
            # A row in the span of the later ones, or of the others, is redundant.
            kept = [v for v in rows if any(e % m for e, m in zip(v, self._orders))]
            for v in list(reversed(kept)):
                others = [w for w in kept if w is not v]
                if v in _Lattice(self._orders, others):
                    kept = others
            out.append(self.subgroup([_AbelianElement(self, dict(enumerate(v))) for v in kept]))
        return out

    def number_of_subgroups(self, order=None):
        """The number of subgroups, or of those of the given order.

        For a p-group of type lam the subgroups of type mu number
        prod_j p^(mu'_(j+1) (lam'_j - mu'_j)) [lam'_j - mu'_(j+1), mu'_j - mu'_(j+1)]_p
        with conjugate partitions (L. M. Butler, Subgroup lattices and
        symmetric functions, Mem. Amer. Math. Soc. 539 (1994), section 1).

        EXAMPLES::

            sage: AbelianGroup([4,6]).number_of_subgroups(), AbelianGroup([2,4]).number_of_subgroups(order=2)
            (16, 3)
        """
        from sage_all import Integer, Infinity, _int_value, factor
        if order is not None:
            order = _int_value(order)
            if order < 1:
                raise ValueError("subgroups order must be positive or None")
        elif 0 in self._orders:
            return Infinity
        types = {}
        for m in self._orders:
            if m > 1:
                for q, e in factor(m):
                    types.setdefault(int(q), []).append(int(e))
        total = 1
        for q, lam in types.items():
            counts = _p_subgroup_counts(q, lam)
            if order is None:
                total *= sum(counts)
            else:
                v = 0
                while order % q == 0:
                    order, v = order // q, v + 1
                total *= counts[v] if v < len(counts) else 0
        return Integer(total if order in (None, 1) else 0)

    def quotient(self, other):
        raise NotImplementedError("quotients of an AbelianGroup")

    def is_isomorphic(self, other):
        """Whether other is a group isomorphic to this one."""
        if isinstance(other, AbelianGroup):
            return _invariant_factors(self._orders) == _invariant_factors(other._orders)
        from sage_permgroup import PermutationGroup
        if isinstance(other, _MatrixParent):
            raise NotImplementedError("isomorphism of an AbelianGroup with a matrix group")
        if not isinstance(other, PermutationGroup):
            return False
        if not self.is_finite() or not other.is_abelian() or self.order() != other.order():
            return False
        # In an abelian group the exponent is the least common multiple of
        # the orders of the generators, and the group is cyclic when that is
        # its order.
        from math import lcm
        exponent = lcm(*[int(g.order()) for g in other.gens()])
        if exponent != self.exponent():
            return False
        if exponent == self.order():
            return True
        return self.permutation_group().is_isomorphic(other)

    def permutation_group(self):
        """An isomorphic permutation group: a disjoint cycle for each
        primary cyclic factor, the shortest first.

        EXAMPLES::

            sage: AbelianGroup([4,6]).permutation_group()
            Permutation Group with generators [(1,2), (3,4,5), (6,7,8,9)]
        """
        from sage_permgroup import PermutationGroup
        if 0 in self._orders:
            raise TypeError("Abelian group must be finite")
        orders = _prime_power_orders(self._orders)
        _admit("Permutation group of an AbelianGroup", sum(orders) * (len(orders) + 1) * 64)
        gens, start = [], 1
        for m in orders:
            gens.append(tuple(range(start, start + m)))
            start += m
        return PermutationGroup([[g] for g in gens] or [()], canonicalize=False)

    def __call__(self, x):
        """The element with the given exponents, one for each generator.

        EXAMPLES::

            sage: A = AbelianGroup([4,6], names='ab')
            sage: A([5,-3]), A(1)
            (a*b^3, 1)
        """
        if isinstance(x, _AbelianElement):
            if x._group == self:
                return x
            raise TypeError("the element belongs to another group")
        try:
            n = len(x)
        except TypeError:
            try:
                if x == 1:
                    return self.one()
            except Exception:
                pass
            raise TypeError("no conversion of %r to an element of this group" % (x,)) from None
        if n != len(self._orders):
            raise IndexError("argument length (= %d) must be %d" % (n, len(self._orders)))
        return _AbelianElement(self, {i: _exponent(e, m) for i, (e, m) in enumerate(zip(x, self._orders))})

    def __contains__(self, x):
        return isinstance(x, _AbelianElement) and x._group == self

    def list(self):
        if 0 in self._orders:
            raise NotImplementedError("group must be finite")
        _admit("AbelianGroup enumeration", int(self.order()) * (256 + 64 * len(self._orders)))
        return tuple(self)

    def __getitem__(self, i):
        """An element of the list, or the list of those in a slice."""
        elements = self.list()
        if isinstance(i, slice):
            return list(elements[i])
        i = _position(i)
        if i >= len(elements):
            raise ValueError("the index is not below the order of the group")
        return elements[i]

    def __iter__(self):
        """The elements: exponent vectors in lexicographic order, or for an
        infinite group by total index, each infinite factor being indexed as
        0, 1, -1, 2, -2, ..."""
        return _watched(self._elements(), "Keeping the elements of this AbelianGroup",
                        256 + 64 * len(self._orders), None if 0 in self._orders else int(self.order()))

    def _elements(self):
        orders = self._orders
        n = len(orders)
        if 0 not in orders:
            exps = [0] * n
            while True:
                yield _AbelianElement(self, {i: e for i, e in enumerate(exps) if e})
                i = n - 1
                while i >= 0 and exps[i] == orders[i] - 1:
                    exps[i] = 0
                    i -= 1
                if i < 0:
                    return
                exps[i] += 1
        # room[i]: the largest total index of the factors from i on.
        room = [0] * (n + 1)
        for i in reversed(range(n)):
            room[i] = None if not orders[i] or room[i + 1] is None else room[i + 1] + orders[i] - 1

        def vectors(i, total):
            if i == n:
                yield ()
                return
            m, rest = orders[i], room[i + 1]
            for k in range(min(total, m - 1) if m else total, -1, -1):
                if rest is not None and total - k > rest:
                    break
                for v in vectors(i + 1, total - k):
                    yield (k,) + v

        total = 0
        while True:
            for v in vectors(0, total):
                yield _AbelianElement(self, {i: k if orders[i] else ((k + 1) // 2 if k % 2 else -(k // 2))
                                             for i, k in enumerate(v) if k})
            total += 1


class _Lattice:
    """The lattice in Z^n spanned by some vectors and by m_i e_i, for the
    orders m_i: the exponent vectors of a subgroup of prod Z/m_i.  rows is
    its Hermite normal form (H. Cohen, A Course in Computational Algebraic
    Number Theory, 2.4.2)."""

    def __init__(self, orders, vectors):
        self.orders = orders
        n = len(orders)
        work = [list(v) for v in vectors] + [[m * (i == j) for j in range(n)] for i, m in enumerate(orders) if m]
        self.rows, self.pivots = [], []
        for j in range(n):
            pivot = None
            rest = []
            for v in work:
                if not v[j]:
                    rest.append(v)
                    continue
                while pivot is not None and v[j]:
                    q = pivot[j] // v[j]
                    pivot, v = v, [x - q * y for x, y in zip(pivot, v)]
                if pivot is None:
                    pivot = v
                elif any(v):
                    rest.append(v)
            # Coordinates to the right may be kept modulo their orders.
            work = [[x % m if m and i > j else x for i, (x, m) in enumerate(zip(v, orders))] for v in rest]
            work = [v for v in work if any(v)] + [[m * (i == k) for k in range(n)]
                                                  for i, m in enumerate(orders) if m and i > j]
            if pivot is None:
                continue
            if pivot[j] < 0:
                pivot = [-x for x in pivot]
            self.rows.append(pivot)
            self.pivots.append(j)
        for k, j in enumerate(self.pivots):
            for i in range(k):
                q = self.rows[i][j] // self.rows[k][j]
                if q:
                    self.rows[i] = [x - q * y for x, y in zip(self.rows[i], self.rows[k])]

    def coordinates(self, v):
        """The coefficients of v on the rows, or None when v is not in the lattice."""
        v, out = list(v), []
        for row, j in zip(self.rows, self.pivots):
            q, rest = divmod(v[j], row[j])
            if rest:
                return None
            v = [x - q * y for x, y in zip(v, row)]
            out.append(q)
        return None if any(v) else out

    def __contains__(self, v):
        return self.coordinates(v) is not None

    def divisors(self):
        """The invariant factors of the lattice modulo the relations."""
        from sage_all import ZZ, matrix
        r = len(self.rows)
        relations = [self.coordinates([m * (i == j) for j in range(len(self.orders))])
                     for i, m in enumerate(self.orders) if m]
        if not relations or not r:
            return (0,) * r
        d = [abs(int(x)) for x in matrix(ZZ, relations).elementary_divisors()]
        d = [x for x in d if x]
        return tuple(x for x in sorted(d) if x > 1) + (0,) * (r - len(d))


def _intermediate_lattices(orders):
    """The Hermite normal forms of the lattices containing prod m_i Z."""
    from math import gcd
    from sage_all import divisors
    n = len(orders)

    def grow(rows):
        k = len(rows)
        if k == n:
            yield [tuple(v) for v in rows]
            return
        m = orders[k]
        for d in map(int, divisors(m)):
            for column in fill(rows, k, d):
                yield from grow([v + [c] for v, c in zip(rows, column)] + [[0] * k + [d]])

    def fill(rows, k, d):
        # Entries above the pivot d, from the top; each relation m_i e_i must
        # stay in the lattice.  m_i e_i involves only the rows from i on, so
        # the entries are solved for from the bottom, one congruence each.
        columns = [()]
        for i in reversed(range(k)):
            v = [orders[i] * (i == j) for j in range(k)]
            c = []
            for j in range(k):
                q = v[j] // rows[j][j]
                v = [x - q * y for x, y in zip(v, rows[j])]
                c.append(q)
            g = gcd(c[i], d)
            unit = pow(c[i] // g, -1, d // g)
            found = []
            for column in columns:
                b = -sum(q * x for q, x in zip(c[i + 1:], column))
                if b % g == 0:
                    x = b // g * unit % (d // g)
                    found.extend((y,) + column for y in range(x, d, d // g))
            columns = found
        return sorted(columns)

    return grow([])


def _p_subgroup_counts(p, lam):
    """The numbers of subgroups of order p^0, p^1, ... in the abelian p-group of type lam."""
    lam = [sum(e > j for e in lam) for j in range(max(lam))]  # conjugate

    def binomial(n, k):
        a = b = 1
        for i in range(k):
            a, b = a * (p**(n - i) - 1), b * (p**(i + 1) - 1)
        return a // b

    # table[c]: counts by size, summed over the columns after j, when
    # column j of mu has c boxes.
    table = {0: {0: 1}}
    for h in reversed(lam):
        new = {}
        for c in range(h + 1):
            row = {}
            for below, sizes in table.items():
                if below <= c:
                    f = p**(below * (h - c)) * binomial(h - below, c - below)
                    for size, count in sizes.items():
                        row[size + c] = row.get(size + c, 0) + f * count
            new[c] = row
        table = new
    out = [0] * (sum(lam) + 1)
    for sizes in table.values():
        for size, count in sizes.items():
            out[size] += count
    return out


class _AbelianSubgroup(AbelianGroup):
    """The subgroup of an AbelianGroup generated by some of its elements.

    Its elements are elements of the ambient group."""

    def __new__(cls, ambient, gens):
        ambient, lattice = ambient._ambient_lattice()[0], ambient
        gens = tuple(gens)
        for g in gens:
            if not isinstance(g, _AbelianElement) or g not in lattice:
                raise TypeError("subgroup generators must belong to the given group")
        gens = tuple(g for g in gens if not g.is_one())
        H = object.__new__(cls)
        H._ambient, H._given = ambient, gens
        H._lattice = _Lattice(ambient._orders, [g._vector() for g in gens])
        H._divisors = H._lattice.divisors()
        H._orders = _prime_power_orders(H._divisors)
        H._name_key, H._names = "f", _generator_names("f", len(H._orders))
        return H

    def _ambient_lattice(self):
        return self._ambient, self._lattice

    def __reduce__(self):
        return _AbelianSubgroup, (self._ambient, self._given)

    def __eq__(self, other):
        if not isinstance(other, AbelianGroup):
            return False
        G, L = other._ambient_lattice()
        return self is other or (G == self._ambient and L.rows == self._lattice.rows)

    def __hash__(self):
        # (the whole ambient group is equal to it as a subgroup)
        if self._ambient.is_subgroup(self):
            return hash(self._ambient)
        return hash((self._ambient, tuple(map(tuple, self._lattice.rows))))

    equals = __eq__

    def ambient_group(self):
        return self._ambient

    def __repr__(self):
        if not self._given:
            return "Trivial Abelian subgroup"
        return "Multiplicative Abelian subgroup isomorphic to %s generated by {%s}" % (
            " x ".join("C%d" % m if m else "Z" for m in self._orders), ", ".join(map(str, self._given)))

    def gens(self):
        return self._given

    # The inherited methods number the cyclic factors of the subgroup, not
    # those of the ambient group.
    def torsion_subgroup(self, n=None):
        if self == self._ambient:
            return self._ambient.torsion_subgroup(n)
        raise NotImplementedError("torsion_subgroup of a proper subgroup")

    def subgroups(self):
        if 0 in self._orders:
            raise ValueError("group must be finite")
        if 0 in self._ambient._orders:
            raise NotImplementedError("subgroups of a finite subgroup of an infinite group")
        return [H for H in self._ambient.subgroups() if H <= self]

    def ngens(self):
        from sage_all import Integer
        return Integer(len(self._given))

    def gen(self, i=0):
        return self._given[_position(i)]

    def gens_dict(self):
        return {str(g): g for g in self._given}

    def one(self):
        return self._ambient.one()

    identity = one

    def an_element(self):
        x = self.one()
        for g in self._given:
            x = x * g
        return x

    def random_element(self):
        from sage_all import randint
        x = self.one()
        for row, j in zip(self._lattice.rows, self._lattice.pivots):
            m = self._ambient._orders[j]
            e = int(randint(0, m // row[j] - 1)) if m else _random_integer()
            x = x * _AbelianElement(self._ambient, {i: e * c for i, c in enumerate(row)})
        return x

    def __contains__(self, x):
        return x in self._ambient and x._vector() in self._lattice

    def __call__(self, x):
        x = self._ambient(x)
        if x not in self:
            raise TypeError("%s is not in the subgroup" % x)
        return x

    def __iter__(self):
        """The elements, in the order of the ambient group."""
        if 0 in self._orders:
            return (x for x in self._ambient if x in self)
        return _watched(self._elements(), "Keeping the elements of this subgroup",
                        256 + 64 * len(self._ambient._orders), int(self.order()))

    def _elements(self):
        # The pivot coordinates are chosen in turn, each increasing through
        # its residue class modulo the pivot.  A row whose pivot is the order
        # of its factor leaves no choice.  (A finite subgroup has no row with
        # a pivot at an infinite factor.)
        orders = self._ambient._orders
        rows = [(row, j, orders[j] // row[j]) for row, j in zip(self._lattice.rows, self._lattice.pivots)
                if row[j] != orders[j]]

        def add(v, c, row):
            return [(x + c * y) % m if m else x + c * y for x, y, m in zip(v, row, orders)]

        chosen, counts = [], []  # the partial sum after each row
        while True:
            for row, j, _ in rows[len(chosen):]:
                v = chosen[-1] if chosen else [0] * len(orders)
                chosen.append(add(v, -(v[j] // row[j]), row))
                counts.append(1)
            yield _AbelianElement(self._ambient, dict(enumerate(chosen[-1])) if chosen else {})
            while chosen and counts[-1] == rows[len(chosen) - 1][2]:
                chosen.pop()
                counts.pop()
            if not chosen:
                return
            chosen[-1] = add(chosen[-1], 1, rows[len(chosen) - 1][0])
            counts[-1] += 1


def _prime_power_orders(divisors):
    """The orders of the primary cyclic factors, increasing, then 0 for each Z."""
    from sage_all import factor
    return tuple(sorted(int(p)**int(e) for d in divisors if d for p, e in factor(d))
                 ) + (0,) * sum(d == 0 for d in divisors)


def _exponent(e, m):
    """The integer e, or the rational e modulo m when its denominator is a
    unit, or the residue e when m divides its modulus."""
    from sage_all import _int_value
    if e is None or m and isinstance(e, str):
        raise TypeError("%r is not an integer" % (e,))
    if m:
        P = getattr(e, "parent", None)
        P = P() if callable(P) else None
        n = P.characteristic() if hasattr(P, "characteristic") else 0
        if n:
            if P.order() != n:
                raise TypeError("%s has no exponent modulo %d" % (e, m))
            if n % m:
                raise ArithmeticError("a residue modulo %d is not one modulo %d" % (n, m))
            return int(e)
        d = getattr(e, "denominator", None)
        d = d() if callable(d) else d
        if d is not None and d != 1 and hasattr(e, "numerator") and not isinstance(e, float):
            num = e.numerator
            num = int(num() if callable(num) else num)
            try:
                return num * pow(int(d), -1, m)
            except ValueError:
                raise ZeroDivisionError("%d is not invertible modulo %d" % (int(d), m)) from None
    return _int_value(e)


class _AbelianElement:
    def __init__(self, group, exponents):
        self._group = group
        self._exponents = {}
        for i, e in exponents.items():
            m = group._orders[i]
            if m:
                e %= m
            if e:
                self._exponents[i] = e

    def parent(self):
        return self._group

    def _vector(self):
        return [self._exponents.get(i, 0) for i in range(len(self._group._orders))]

    def exponents(self):
        from sage_all import Integer
        return tuple(Integer(self._exponents.get(i, 0)) for i in range(len(self._group._orders)))

    def list(self):
        return list(self.exponents())

    def order(self):
        from math import gcd, lcm
        from sage_all import Integer, Infinity
        m = 1
        for i, e in self._exponents.items():
            n = self._group._orders[i]
            if not n:
                return Infinity
            m = lcm(m, n // gcd(n, e))
        return Integer(m)

    multiplicative_order = order

    def is_one(self):
        return not self._exponents

    is_trivial = is_one

    def __repr__(self):
        return "*".join(self._group._names[i] + ("" if e == 1 else "^%d" % e)
                        for i, e in sorted(self._exponents.items())) or "1"

    def __eq__(self, other):
        return (isinstance(other, _AbelianElement) and self._group == other._group
                and self._exponents == other._exponents)

    def __hash__(self):
        return hash(frozenset(self._exponents.items()))

    def _compare(self, other, test):
        # Lexicographic on exponent vectors.
        if not isinstance(other, _AbelianElement) or self._group != other._group:
            return NotImplemented
        for i in sorted(set(self._exponents) | set(other._exponents)):
            a, b = self._exponents.get(i, 0), other._exponents.get(i, 0)
            if a != b:
                return test(a, b)
        return test(0, 0)

    def __lt__(self, other):
        return self._compare(other, lambda a, b: a < b)

    def __le__(self, other):
        return self._compare(other, lambda a, b: a <= b)

    def __gt__(self, other):
        return self._compare(other, lambda a, b: a > b)

    def __ge__(self, other):
        return self._compare(other, lambda a, b: a >= b)

    def __mul__(self, other):
        if not isinstance(other, _AbelianElement) or other._group != self._group:
            return NotImplemented
        exps = dict(self._exponents)
        for i, e in other._exponents.items():
            exps[i] = exps.get(i, 0) + e
        return _AbelianElement(self._group, exps)

    def __truediv__(self, other):
        if not isinstance(other, _AbelianElement) or other._group != self._group:
            return NotImplemented
        return self * ~other

    def __invert__(self):
        return self ** -1

    inverse = __invert__

    def __pow__(self, n):
        from sage_all import _int_value
        if n is None or isinstance(n, (str, _AbelianElement)):
            raise TypeError("the exponent must be an integer")
        n = _int_value(n)
        return _AbelianElement(self._group, {i: n * e for i, e in self._exponents.items()})

    def powers(self, n):
        """The powers with exponents 0, ..., n - 1."""
        n = _position(n)
        if n < 0:
            raise ValueError("the number of powers must not be negative")
        return [self ** i for i in range(n)]


class AdditiveAbelianGroup:
    """The additive group prod Z/m_i, with m_i = 0 for a factor Z.

    An element is printed by a representative in Z^n; x[i] and list(x) are
    its coordinates on smith_form_gens(), as in Sage.

    EXAMPLES::

        sage: A = AdditiveAbelianGroup([4,6]); A
        Additive abelian group isomorphic to Z/4 + Z/6
        sage: 3*A([1,0]) - A([0,1]), A.invariants(), A.smith_form_gens()
        ((3, 5), (2, 12), ((2, 3), (3, 5)))
        sage: x = A([1,0]); x, list(x), x == 1*A.gen(0)
        ((1, 0), [1, 9], True)
    """
    # The group is V/W, with W = prod m_i Z.  _lattice is V, None for all of Z^n.
    _lattice = None
    _factors_ = None
    _ambient = True  # (not made as a submodule)

    def __init__(self, invs, remember_generators=True):
        from sage_all import _int_value
        self._orders = tuple(_int_value(m) for m in invs)
        if any(m < 0 for m in self._orders):
            raise ValueError("Invariants must be nonnegative")
        self._remember = bool(remember_generators)

    def _factors(self):
        """[(v, d, f), ...]: the group is the direct sum of the cyclic groups
        of orders d_1 | d_2 | ... (0 for Z last, none 1) that the vectors v
        generate, and f gives the coordinate there of an element."""
        if self._factors_ is None:
            if self._lattice is None:
                self._factors_ = _invariant_basis(_unit_factors(self._orders))
            else:
                rows = self._lattice.rows
                relations = [self._lattice.coordinates([m * (i == j) for j in range(len(self._orders))])
                             for i, m in enumerate(self._orders) if m]
                self._factors_ = [([sum(c * r[j] for c, r in zip(v, rows)) for j in range(len(self._orders))], d, f)
                                  for v, d, f in _invariant_basis(_diagonal_factors(relations, len(rows)))]
        return self._factors_

    def _divisors(self):
        if self._lattice is None:
            return _invariant_factors(self._orders)
        return tuple(d for _, d, _ in self._factors())

    def _rows(self):
        """What tells the subgroups of one group apart: a basis of V."""
        return None if self._lattice is None else tuple(map(tuple, self._lattice.rows))

    def __eq__(self, other):
        # (the generators that gens() shows do not matter, as in Sage)
        return isinstance(other, AdditiveAbelianGroup) and self._orders == other._orders and self._rows() == other._rows()

    def __hash__(self):
        return hash((self._orders, self._rows()))

    def is_submodule(self, other):
        """Whether this group is contained in other."""
        return (isinstance(other, AdditiveAbelianGroup) and self._orders == other._orders
                and (other._lattice is None or self._lattice is not None
                     and all(v in other._lattice for v in self._lattice.rows)))

    def __le__(self, other):
        return self.is_submodule(other) if isinstance(other, AdditiveAbelianGroup) else NotImplemented

    def __lt__(self, other):
        return self.is_submodule(other) and self != other if isinstance(other, AdditiveAbelianGroup) else NotImplemented

    def __ge__(self, other):
        return other.is_submodule(self) if isinstance(other, AdditiveAbelianGroup) else NotImplemented

    def __gt__(self, other):
        return other.is_submodule(self) and self != other if isinstance(other, AdditiveAbelianGroup) else NotImplemented

    def short_name(self):
        orders = self._orders if self._remember else self._divisors()
        return " + ".join("Z/%d" % m if m else "Z" for m in orders) or "Trivial group"

    def __repr__(self):
        # (Sage shortens this only when V is zero)
        zero = not (self._orders if self._lattice is None else self._lattice.rows)
        return "Trivial group" if zero else "Additive abelian group isomorphic to " + self.short_name()

    def gens(self):
        if not self._remember:
            return self.smith_form_gens()
        n = len(self._orders)
        return tuple(_AdditiveElement(self, [int(i == j) for j in range(n)]) for i in range(n))

    def smith_form_gens(self):
        """Generators of cyclic groups with direct sum the group, whose
        orders are invariants()."""
        return tuple(_AdditiveElement(self, v) for v, _, _ in self._factors())

    def ngens(self):
        from sage_all import Integer
        return Integer(len(self._orders) if self._remember else len(self._divisors()))

    def gen(self, i):
        if not 0 <= i < self.ngens():
            raise ValueError("Generator %s not defined" % i)
        i = _position(i)
        return _AdditiveElement(self, [int(i == j) for j in range(len(self._orders))] if self._remember
                                else self._factors()[i][0])

    def zero(self):
        return _AdditiveElement(self, [0] * len(self._orders))

    def order(self):
        from math import prod
        from sage_all import Integer, Infinity
        divisors = self._orders if self._lattice is None else self._divisors()
        return Infinity if 0 in divisors else Integer(prod(divisors))

    cardinality = order

    def exponent(self):
        from math import lcm
        from sage_all import Integer
        divisors = self._orders if self._lattice is None else self._divisors()
        return Integer(0 if 0 in divisors else lcm(*divisors))

    def invariants(self):
        """The invariant factors, each dividing the next, then 0 for each Z."""
        from sage_all import Integer
        return tuple(Integer(m) for m in self._divisors())

    def is_finite(self):
        return 0 not in (self._orders if self._lattice is None else self._divisors())

    def is_cyclic(self):
        return len(self._divisors()) <= 1

    def is_multiplicative(self):
        return False

    def __call__(self, x):
        if isinstance(x, _AdditiveElement):
            if x._group is self:
                return x
            x = x._v
        elif isinstance(x, (str, range, dict, set, frozenset)):
            raise TypeError("unable to convert %r to an element of this group" % (x,))
        try:
            x = list(x)
        except TypeError:
            if x == 0:
                return self.zero()
            raise TypeError("cannot make an element from the nonzero number %s" % x) from None
        if len(x) != len(self._orders):
            raise TypeError("x must be a list of the right length")
        from sage_all import _int_value
        x = [e if type(e) is int else _int_value(e) for e in x]
        if self._lattice is not None and x not in self._lattice:
            raise TypeError("the element is not in this group")
        return _AdditiveElement(self, x)

    def __contains__(self, x):
        try:
            self(x)
        except (TypeError, ValueError):
            return False
        return True

    def __iter__(self):
        """The combinations of smith_form_gens(), the last fastest."""
        if not self.is_finite():
            raise NotImplementedError("the group must be finite to iterate over it")
        return _watched(self._elements(), "Keeping the elements of this AdditiveAbelianGroup",
                        512 + 64 * len(self._orders), int(self.order()))

    def _elements(self):
        basis = self._factors()
        counts = [0] * len(basis)
        partial = [_AdditiveElement(self, [0] * len(self._orders))] * (len(basis) + 1)
        steps = [_AdditiveElement(self, v) for v, _, _ in basis]
        while True:
            yield partial[-1]
            i = len(basis) - 1
            while i >= 0 and counts[i] == basis[i][1] - 1:
                i -= 1
            if i < 0:
                return
            counts[i] += 1
            counts[i + 1:] = [0] * (len(basis) - i - 1)
            partial[i + 1:] = [partial[i + 1] + steps[i]] * (len(basis) - i)

    def list(self):
        if not self.is_finite():
            raise NotImplementedError("the group must be finite to iterate over it")
        _admit("AdditiveAbelianGroup enumeration", int(self.order()) * (512 + 64 * len(self._orders)))
        return list(self)

    def __getitem__(self, i):
        return self.list()[i if isinstance(i, slice) else _position(i)]

    def random_element(self):
        from sage_all import randint
        x = [0] * len(self._orders)
        for v, d, _ in self._factors():
            c = int(randint(0, d - 1)) if d else _random_integer()
            x = [a + c * b for a, b in zip(x, v)]
        return _AdditiveElement(self, x)

    def submodule(self, gens):
        """The subgroup generated by the given elements.

        EXAMPLES::

            sage: C = AdditiveAbelianGroup([4,6]); x, y = C.gens()
            sage: H = C.submodule([2*x, 3*y]); H, H.gens(), x in H, H <= C
            (Additive abelian group isomorphic to Z/2 + Z/2, ((2, 0), (0, 3)), False, True)
            sage: C.submodule([x, y]) == C
            True
        """
        vectors = []
        for g in gens:
            try:
                vectors.append(self(g)._v)
            except TypeError:
                if isinstance(g, (list, tuple)) and self._lattice is not None:
                    raise ArithmeticError("%s is not in this group" % (g,)) from None
                raise
        return self._submodule_class(self._orders, vectors)

    def _common(self, other):
        """The group where elements of both are compared and added, or None:
        (V + V')/(W + W').  There the generators of Z^n have the greatest
        common divisors as orders."""
        from math import gcd
        if len(self._orders) != len(other._orders):
            return None
        orders = tuple(map(gcd, self._orders, other._orders))
        for G, H in ((self, other), (other, self)):
            if orders == G._orders and (G._lattice is None or H._lattice is not None
                                        and all(v in G._lattice for v in H._lattice.rows)):
                return G
        if self._ambient != other._ambient:
            return None  # (Sage has no common parent for a group and a submodule of another one)
        full = self._lattice is None or other._lattice is None
        return _AdditiveModule(orders, None if full else self._lattice.rows + other._lattice.rows, self._ambient)


class _AdditiveSubgroup(AdditiveAbelianGroup):
    """A subgroup of an AdditiveAbelianGroup; its elements have it as parent."""
    _remember = False

    def __init__(self, orders, vectors, ambient=False):
        self._orders, self._ambient = orders, ambient
        if vectors is not None:
            lattice = _Lattice(orders, vectors)
            if len(lattice.rows) != len(orders) or any(r[j] != 1 for r, j in zip(lattice.rows, lattice.pivots)):
                self._lattice = lattice


AdditiveAbelianGroup._submodule_class = _AdditiveSubgroup


class _AdditiveModule(_AdditiveSubgroup):
    """The parent of a sum when the two groups have no parent in common. Sage
    prints its elements by their coordinates."""

    def __repr__(self):
        return "Finitely generated module V/W over Integer Ring with invariants (%s)" % ", ".join(map(str, self._divisors()))


_AdditiveModule._submodule_class = _AdditiveModule


def _unit_factors(orders):
    n = len(orders)
    units = [[int(i == j) for j in range(n)] for i in range(n)]
    return [(units[i], m, units[i]) for i, m in enumerate(orders)]


def _diagonal_factors(relations, n):
    """[(v, d, f), ...] as in _factors for Z^n modulo the relations, but with
    orders d in any order.

    Row operations change the relations only; subtracting q times column j
    from column k replaces the generator v_j by v_j + q v_k and the
    coordinate f_k by f_k - q f_j.
    """
    if all(sum(map(bool, r)) <= 1 for r in relations) and all(sum(map(bool, c)) <= 1 for c in zip(*relations)):
        return _unit_factors([abs(sum(c)) for c in zip(*relations)] if relations else [0] * n)
    v = [[int(i == j) for j in range(n)] for i in range(n)]
    f = [list(r) for r in v]
    work, orders = [list(r) for r in relations if any(r)], [0] * n
    while work:
        _, p, j = min((abs(x), i, j) for i, r in enumerate(work) for j, x in enumerate(r) if x)
        pivot = work[p]
        for k in range(n):
            q = pivot[k] // pivot[j] if k != j else 0
            if q:
                for r in work:
                    r[k] -= q * r[j]
                v[j] = [a + q * b for a, b in zip(v[j], v[k])]
                f[k] = [a - q * b for a, b in zip(f[k], f[j])]
        for i, r in enumerate(work):
            q = r[j] // pivot[j] if i != p else 0
            if q:
                work[i] = [a - q * b for a, b in zip(r, pivot)]
        if sum(map(bool, pivot)) == 1 and not any(r[j] for i, r in enumerate(work) if i != p):
            orders[j] = abs(pivot[j])
            del work[p]
        work = [r for r in work if any(r)]
    return list(zip(v, orders, f))


def _invariant_basis(factors):
    """The factors (v, d, f) of _factors, from factors of any orders d.

    If s a + t b = g = gcd(a, b), then x of order a and y of order b may be
    replaced by (a/g) x + (b/g) y and -t x + s y, of orders g and lcm(a, b):
    the determinant s a/g + t b/g is 1.  The coordinates c, c' on x and y
    become s c + t c' and -(b/g) c + (a/g) c'.

    There are many such bases.  The order of the steps and the signs are
    those that give the coordinates Sage prints, found from its answers for
    3052 groups with two to six factors.
    """
    finite = [x for x in factors if x[1]]
    infinite = [x for x in factors if not x[1]]
    if infinite:
        finite.reverse()
    negative = [False] * len(finite)
    for i in range(len(finite)):
        for j in reversed(range(i + 1, len(finite))):
            (x, a, c), (y, b, e) = finite[i], finite[j]
            if b % a == 0:
                continue
            g, s, t = _xgcd(a, b)
            p, q = a // g, b // g
            u, h = [p * k + q * m for k, m in zip(x, y)], [s * k + t * m for k, m in zip(c, e)]
            if a % b == 0:
                if negative[j]:
                    u, h = [-k for k in u], [-k for k in h]
                negative[j] = True
            finite[i] = u, g, h
            finite[j] = [s * m - t * k for k, m in zip(x, y)], p * b, [p * m - q * k for k, m in zip(c, e)]
    return [x for x in finite if x[1] > 1] + infinite


def _xgcd(a, b):
    r, s, t = (a, b), (1, 0), (0, 1)
    while r[1]:
        q = r[0] // r[1]
        r, s, t = [(x[1], x[0] - q * x[1]) for x in (r, s, t)]
    return r[0], s[0], t[0]


class _AdditiveElement:
    _no_scalar = True  # (not a factor for the entries of a vector or matrix)

    def __init__(self, group, v):
        # The representative is kept as it was given: converted to another
        # group, it can be another element than its reduced form.
        self._group = group
        self._v = tuple(v)

    def _reduced(self):
        return tuple([e % m if m else e for e, m in zip(self._v, self._group._orders)])

    def _coordinates(self):
        G, v = self._group, self._v
        if G._lattice is not None:
            v = G._lattice.coordinates(v)
        out = [(sum(map(_operator.mul, f, v)), d) for _, d, f in G._factors()]
        return [c % d if d else c for c, d in out]

    def parent(self):
        return self._group

    def __repr__(self):
        shown = self._coordinates() if isinstance(self._group, _AdditiveModule) else self._reduced()
        return "(%s)" % ", ".join(map(str, shown))

    def lift(self):
        """The representative in Z^n that the element was made from."""
        from sage_all import ZZ, vector
        return vector(ZZ, list(self._v))

    def __getitem__(self, i):
        """The coordinates on the smith_form_gens() of the group."""
        from sage_all import Integer, ZZ, vector
        if isinstance(i, slice):
            return vector(ZZ, self._coordinates()[i])
        return Integer(self._coordinates()[_position(i)])

    def __iter__(self):
        from sage_all import Integer
        return iter([Integer(c) for c in self._coordinates()])

    def order(self):
        from math import gcd, lcm
        from sage_all import Integer, Infinity
        out = 1
        for e, m in zip(self._reduced(), self._group._orders):
            if e:
                if not m:
                    return Infinity
                out = lcm(out, m // gcd(m, e))
        return Integer(out)

    additive_order = order

    def is_zero(self):
        return not any(self._reduced())

    def __bool__(self):
        return any(self._reduced())

    def _together(self, other):
        """self and other in a common group, or None.  The integer 0 belongs
        to every group, and vectors over ZZ to those with V = Z^n."""
        group = self._group
        if isinstance(other, _AdditiveElement):
            if other._group is not group:
                group = group._common(other._group)
                if group is None:
                    return None
            v = other._v
        elif isinstance(other, int):
            if other != 0:
                return None
            v = (0,) * len(self._v)
        else:
            from sage_all import ZZ
            if not hasattr(other, "dot_product") or other.base_ring() is not ZZ or len(other) != len(self._v):
                return None
            v = tuple(int(x) for x in other)
            if group._lattice is not None:
                group = _AdditiveModule(group._orders, None, True)
        return _AdditiveElement(group, self._v), _AdditiveElement(group, v)

    def __eq__(self, other):
        pair = self._together(other)
        return pair is not None and pair[0]._reduced() == pair[1]._reduced()

    def __hash__(self):
        return hash(self._reduced())

    def _compare(self, other, test):
        # Lexicographic on coordinates, as in Sage.
        pair = self._together(other)
        return NotImplemented if pair is None else test(pair[0]._coordinates(), pair[1]._coordinates())

    def __lt__(self, other):
        return self._compare(other, _operator.lt)

    def __le__(self, other):
        return self._compare(other, _operator.le)

    def __gt__(self, other):
        return self._compare(other, _operator.gt)

    def __ge__(self, other):
        return self._compare(other, _operator.ge)

    def __add__(self, other):
        pair = self._together(other)
        if pair is None:
            return NotImplemented
        a, b = pair
        return _AdditiveElement(a._group, map(_operator.add, a._v, b._v))

    __radd__ = __add__

    def __pos__(self):
        return self

    def __neg__(self):
        return _AdditiveElement(self._group, [-a for a in self._v])

    def __sub__(self, other):
        pair = self._together(other)
        return NotImplemented if pair is None else pair[0] + -pair[1]

    def __rsub__(self, other):
        pair = self._together(other)
        return NotImplemented if pair is None else pair[1] + -pair[0]

    def __mul__(self, n):
        if not isinstance(n, int):
            return NotImplemented
        return _AdditiveElement(self._group, [int(n) * a for a in self._v])

    __rmul__ = __mul__


def _field(K):
    from sage_all import GF
    if isinstance(K, int):
        K = GF(K, 'a')
    if not K.is_finite() or not K.is_field():
        raise NotImplementedError("matrix groups require a finite field")
    return K


class _MatrixGroupElement:
    """An immutable matrix together with its group parent."""

    def __init__(self, group, matrix):
        matrix.set_immutable()
        self._group = group
        self._matrix = matrix

    def parent(self):
        return self._group

    def matrix(self):
        return self._matrix

    def order(self):
        return self._matrix.multiplicative_order()

    multiplicative_order = order

    def __repr__(self):
        return repr(self._matrix)

    def __eq__(self, other):
        if isinstance(other, _MatrixGroupElement):
            return self._group == other._group and self._matrix == other._matrix
        # A matrix group element coerces into a compatible matrix space.
        # Scalars do not lift to group elements, even for the identity.
        if not getattr(other, "_is_ffmatrix", False):
            return False
        K = other.base_ring()
        return (getattr(K, "_is_gf", True) and K.is_finite() and K.is_field()
                and self._matrix == other)

    def __hash__(self):
        # A group element and its underlying immutable matrix compare equal.
        return hash(self._matrix)

    def __mul__(self, other):
        if not isinstance(other, _MatrixGroupElement) or self._group != other._group:
            return NotImplemented
        return _MatrixGroupElement(self._group, self._matrix * other._matrix)

    def __pow__(self, n):
        return _MatrixGroupElement(self._group, self._matrix ** n)

    def __invert__(self):
        return self ** -1


class _MatrixParent:
    def __eq__(self, other):
        if self is other:
            return True
        if not isinstance(other, _MatrixParent) or self._n != other._n or self._K != other._K:
            return False
        if type(self) is type(other):
            return not isinstance(self, MatrixGroup) or self._gens == other._gens
        if not isinstance(self, MatrixGroup) and not isinstance(other, MatrixGroup):
            # GL(2,2) and Sp(2,2) have the same ordered generators.
            return self._n == 2 and self._K.order() == 2
        group, classical = (self, other) if isinstance(self, MatrixGroup) else (other, self)
        if len(group._gens) != 2:
            return False
        if self._n == 2:
            # Compare the defining matrices directly. Comparing elements
            # would recurse through their parents.
            q = self._K.order()
            if q == 2 or (isinstance(classical, Sp) and q == 3):
                a, b = [1, 1, 0, 1], [0, 1, -1, 0]
            else:
                z = self._K.multiplicative_generator()
                a = [z, 0, 0, 1 if isinstance(classical, GL) else z**-1]
                b = [-1, 1, -1, 0]
            return group._gens == (group._matrix(a), group._matrix(b))
        raise NotImplementedError("comparison with classical matrix group generators")

    def gen(self, i=0):
        return self.gens()[i]

    def one(self):
        from sage_all import identity_matrix
        return _MatrixGroupElement(self, identity_matrix(self._K, self._n))


class MatrixGroup(_MatrixParent):
    """Subgroup generated by invertible matrices over a finite field."""

    def __init__(self, *gens):
        if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
            gens = gens[0]
        if not gens:
            raise ValueError("need at least one generator")
        gens = [g.matrix() if isinstance(g, _MatrixGroupElement) else g for g in gens]
        self._n = int(gens[0].nrows())
        self._K = _field(gens[0].base_ring())
        for g in gens:
            if g.nrows() != self._n or g.ncols() != self._n or g.base_ring() != self._K:
                raise ValueError("generators must belong to the same square matrix space")
            if not g.is_invertible():
                raise ValueError("each generator must be invertible")
        self._gens = tuple(self._matrix(g.list()) for g in gens)
        self._elements = None

    def _matrix(self, entries):
        from sage_all import matrix
        a = matrix(self._K, self._n, self._n, entries)
        a.set_immutable()
        return a

    def gens(self):
        return tuple(_MatrixGroupElement(self, g) for g in self._gens)

    def __repr__(self):
        from sage_all import _side_by_side
        display = _side_by_side(self._gens)
        body = display[2:-2] if display else ", ".join(map(str, self._gens))
        return "Matrix group over %s with %d generators (\n%s\n)" % (self._K, len(self._gens), body)

    def _closure(self):
        if self._elements is None:
            # Positive words suffice in a finite group. Freeze matrices
            # before using them as keys and charge each new element.
            seen = {self.one().matrix()}
            stack = list(seen)
            while stack:
                a = stack.pop()
                for g in self._gens:
                    b = a * g
                    b.set_immutable()
                    if b not in seen:
                        _admit("MatrixGroup enumeration", (len(seen) + 1) * (512 + 64 * self._n ** 2))
                        seen.add(b)
                        stack.append(b)
            self._elements = seen
        return self._elements

    def order(self):
        from sage_all import Integer
        return Integer(len(self._closure()))

    cardinality = order

    def __contains__(self, a):
        if isinstance(a, _MatrixGroupElement):
            a = a.matrix()
        return (hasattr(a, "nrows") and a.nrows() == a.ncols() == self._n
                and a.base_ring() == self._K and self._matrix(a.list()) in self._closure())

    def conjugacy_classes_representatives(self):
        """Representatives in SL(2,p), for odd primes p."""
        p = int(self._K.order())
        if (self._n != 2 or self._K.degree() != 1 or p == 2
                or any(a.det() != 1 for a in self._gens) or self.order() != p*(p*p-1)):
            raise NotImplementedError("MatrixGroup.conjugacy_classes_representatives for these generators")

        def companion(trace, scale=1):
            return self._matrix([0, -scale, pow(scale, -1, p), trace])

        # Two central elements and two noncentral classes at each
        # repeated root, distinguished by the square class of the scale.
        z = int(self._K.multiplicative_generator())
        reps = []
        for sign in (1, -1):
            reps.extend([self._matrix([sign, 0, 0, sign]),
                         companion(-2*sign), companion(-2*sign, z)])
        # Irreducible X^2 + b X + 1, b in finite field order (0, 1, z, ...).
        for b in [0] + [pow(z, i, p) for i in range(p-1)]:
            if pow(b*b - 4, (p-1)//2, p) == p-1:
                reps.append(companion(-b))
        # Split semisimple classes identify eigenvalues a and a^-1.
        for i in range((p+1)//2, p-1):
            a = pow(z, i, p)
            reps.append(self._matrix([a, 0, 0, pow(a, -1, p)]))
        return tuple(_MatrixGroupElement(self, g) for g in reps)


class _ClassicalGroup(_MatrixParent):
    def __init__(self, n, K):
        from sage_all import _int_value
        self._n = _int_value(n)
        if self._n < 1:
            raise ValueError("degree must be positive")
        self._K = _field(K)

    def __repr__(self):
        return "%s Group of degree %d over %s" % (self._name, self._n, self._K)

    def cardinality(self):
        return self.order()


class GL(_ClassicalGroup):
    """General linear group over a finite field."""
    _name = "General Linear"

    def order(self):
        from math import prod
        from sage_all import Integer
        q, n = int(self._K.order()), self._n
        _admit("GL order", n * n * q.bit_length())
        return Integer(q**(n*(n-1)//2) * prod(q**i - 1 for i in range(1, n+1)))

    def gens(self):
        from sage_all import matrix
        if self._n != 2 or self._K.order() != 2:
            raise NotImplementedError("GL.gens outside GL(2,2)")
        return tuple(_MatrixGroupElement(self, matrix(self._K, rows))
                     for rows in ([[1, 1], [0, 1]], [[0, 1], [1, 0]]))

    def __iter__(self):
        a, b = self.gens()
        one = self.one()
        for t in (one, a):
            for r in (one, b, b*a):
                yield t*r


class Sp(_ClassicalGroup):
    """Group preserving the standard alternating form."""
    _name = "Symplectic"

    def __init__(self, n, K):
        super().__init__(n, K)
        if self._n % 2:
            raise ValueError("the degree must be even")

    def order(self):
        from math import prod
        from sage_all import Integer
        q, m = int(self._K.order()), self._n // 2
        _admit("Sp order", self._n ** 2 * q.bit_length())
        return Integer(q**(m*m) * prod(q**(2*i) - 1 for i in range(1, m+1)))

    def gens(self):
        if self._n == 2 and self._K.order() == 2:
            return GL.gens(self)
        raise NotImplementedError("Sp.gens outside Sp(2,2)")

    def random_element(self):
        """Choose successive hyperbolic pairs in their orthogonal complement."""
        from sage_all import matrix
        n, K = self._n, self._K
        _admit("Sp random element", n*n*128)

        def form(u, v):
            return sum(u[i]*v[-1-i] - v[i]*u[-1-i] for i in range(n//2))

        pairs = []

        def sample():
            w = [K.random_element() for _ in range(n)]
            for u, v in pairs:
                a, b = form(w, v), form(u, w)
                w = [z - a*x - b*y for x, y, z in zip(u, v, w)]
            return w

        for _ in range(n//2):
            u = sample()
            while not any(u):
                u = sample()
            v = sample()
            while not form(u, v):
                v = sample()
            c = form(u, v)
            pairs.append((u, [x/c for x in v]))
        return _MatrixGroupElement(self, matrix(K, [u for u, v in pairs] + [v for u, v in reversed(pairs)]))
