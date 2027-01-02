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

    _kind = "AbelianGroup"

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

    def _first_ngens(self, k):
        """The first k generators, for the notation G.<a,b> = AbelianGroup([4, 6])."""
        return self.gens()[:k]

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

    def subgroup(self, gens, names="f"):
        """The subgroup generated by the given elements.

        EXAMPLES::

            sage: A = AbelianGroup([4,6]); f0, f1 = A.gens()
            sage: H = A.subgroup([f0*f1^2]); H
            Multiplicative Abelian subgroup isomorphic to C3 x C4 generated by {f0*f1^2}
            sage: H.order(), f1^2 in H, f1 in H
            (12, True, False)
        """
        return _AbelianSubgroup(self, gens, names)

    def is_subgroup(self, other):
        """Whether this group is contained in other: an abelian group, or anything that
        can be asked for its members, such as a list or a group of another kind.

        EXAMPLES::

            sage: A = AbelianGroup([4]); a = A.gen()
            sage: A.is_subgroup([a, a^2]), A.is_subgroup([a^2]), A.subgroup([a^2]).is_subgroup(A)
            (True, False, True)
            sage: A.is_subgroup(CyclicPermutationGroup(4))
            False
        """
        if self is other:
            return True
        if not isinstance(other, AbelianGroup):
            return all(g in other for g in self.gens())  # (a TypeError for what has no members)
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
        matrices = isinstance(other, _MatrixParent)
        if not matrices and not isinstance(other, PermutationGroup):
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
        if not matrices:
            return self.permutation_group().is_isomorphic(other)
        # A finite abelian group is determined by its number of elements of
        # each order.
        count = {}
        for g in other:
            m = int(g.order())
            count[m] = count.get(m, 0) + 1
        for g in self:
            m = int(g.order())
            count[m] = count.get(m, 0) - 1
        return not any(count.values())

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
            if type(x._group) is type(self) and x._group == self:
                return x
            y = x._in_ambient()
            if y._group == self:
                return y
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
        return isinstance(x, _AbelianElement) and x._in_ambient()._group == self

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
        return _watched(self._elements(), "Keeping the elements of this " + self._kind,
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

    def _relations(self):
        return [self.coordinates([m * (i == j) for j in range(len(self.orders))])
                for i, m in enumerate(self.orders) if m]

    def adapted_basis(self):
        """Pairs (d, v): the v are a basis of the lattice, and the d v with
        d != 0 one of the relations."""
        from sage_all import ZZ, matrix
        r, relations = len(self.rows), self._relations()
        if not relations or not r:
            return [(0, v) for v in self.rows]
        D, _, V = matrix(ZZ, relations).smith_form()
        # U R V = D, so the rows of V^-1 times those of the basis are adapted.
        change = [[int(x) for x in row] for row in (~V).rows()]
        return [(abs(int(D[i, i])) if i < len(relations) else 0,
                 [sum(c * v[j] for c, v in zip(row, self.rows)) for j in range(len(self.orders))])
                for i, row in enumerate(change)]

    def divisors(self):
        """The invariant factors of the lattice modulo the relations."""
        from sage_all import ZZ, matrix
        r = len(self.rows)
        relations = self._relations()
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

    The supplied generators stay elements of the ambient group.  The elements
    listed, and those made from exponent vectors, have exponents of the
    subgroup's own primary cyclic factors; _factors() says which element of
    the ambient group generates each of these."""
    _factors_ = None
    _kind = "subgroup"

    def __new__(cls, ambient, gens, names="f"):
        ambient, lattice = ambient._ambient_lattice()[0], ambient
        gens = tuple(gens)
        for g in gens:
            if not isinstance(g, _AbelianElement) or g not in lattice:
                raise TypeError("subgroup generators must belong to the given group")
        gens = tuple(g._in_ambient() for g in gens if not g.is_one())
        H = object.__new__(cls)
        H._ambient, H._given = ambient, gens
        H._lattice = _Lattice(ambient._orders, [g._vector() for g in gens])
        H._divisors = H._lattice.divisors()
        H._orders = _prime_power_orders(H._divisors)
        H._name_key, H._names = names, _generator_names(names, len(H._orders))
        return H

    def _ambient_lattice(self):
        return self._ambient, self._lattice

    def _factors(self):
        """Exponent vectors in the ambient group of generators of the primary
        cyclic factors, in the order of _orders.

        They are taken from the given generators when these are independent,
        and otherwise from a basis adapted to the relations (Smith normal
        form; H. Cohen, A Course in Computational Algebraic Number Theory,
        2.4.4)."""
        if self._factors_ is None:
            from sage_all import factor

            def primary(pairs):
                out = []
                for m, v in pairs:
                    if not m:
                        out.append((0, v))
                    elif m > 1:
                        for q in (int(p)**int(e) for p, e in factor(m)):
                            out.append((q, [m // q * x for x in v]))
                return sorted(out, key=lambda t: (not t[0], t[0]))

            def reduced(v):
                return [x % m if m else x for x, m in zip(v, self._ambient._orders)]

            found = primary([(int(g.order()) if g._is_torsion() else 0, g._vector()) for g in self._given])
            # As many elements of the right orders that generate the group are
            # independent: a surjective endomorphism of a finitely generated
            # abelian group is injective.
            if tuple(m for m, _ in found) != self._orders:
                found = primary(self._lattice.adapted_basis())
                if tuple(m for m, _ in found) != self._orders:
                    raise ArithmeticError("the cyclic factors of this subgroup don't fit its order")
            self._factors_ = [reduced(v) for _, v in found]
        return self._factors_

    def __reduce__(self):
        return _AbelianSubgroup, (self._ambient, self._given, self._name_key)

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

    def gen(self, i=0):
        return self._given[_position(i)]

    def gens_dict(self):
        return {str(g): g for g in self._given}

    def an_element(self):
        x = self._ambient.one()
        for g in self._given:
            x = x * g
        return x

    def __contains__(self, x):
        return x in self._ambient and x._in_ambient()._vector() in self._lattice

    def __call__(self, x):
        if isinstance(x, _AbelianElement) and x in self:
            return x if x._group is self else x._in_ambient()
        if not isinstance(x, (list, tuple, range, str)) and not hasattr(x, "dot_product"):
            if x == 1:
                return self.one()
            raise TypeError("expected a vector of subgroup exponents")
        return super().__call__(x)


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
        from _sage_padic import pAdicCappedRelativeElement
        if isinstance(e, pAdicCappedRelativeElement):
            return _int_value(e % m)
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

    def _is_torsion(self):
        return all(self._group._orders[i] for i in self._exponents)

    def _in_ambient(self):
        """The same element, with exponents of the ambient group's generators."""
        G = self._group
        if not isinstance(G, _AbelianSubgroup):
            return self
        exps = {}
        if self._exponents:
            factors = G._factors()
            for i, e in self._exponents.items():
                for j, c in enumerate(factors[i]):
                    if c:
                        exps[j] = exps.get(j, 0) + e * c
        return _AbelianElement(G._ambient, exps)

    def _same_coordinates(self, other):
        # Equal subgroups with other generators can have other coordinates, and
        # so can a subgroup that is the whole ambient group.
        if not isinstance(other, _AbelianElement):
            return False
        G, H = self._group, other._group
        if G is H:
            return True
        if type(G) is not type(H) or G != H:
            return False
        return not isinstance(G, _AbelianSubgroup) or G._factors() == H._factors()

    def _common(self, other):
        """The two elements in the same coordinates, or None."""
        if self._same_coordinates(other):
            return self, other
        if not isinstance(other, _AbelianElement):
            return None
        a, b = self._in_ambient(), other._in_ambient()
        return (a, b) if a._group == b._group else None

    def __eq__(self, other):
        pair = self._common(other)
        return pair is not None and pair[0]._exponents == pair[1]._exponents

    def __hash__(self):
        return hash(frozenset(self._in_ambient()._exponents.items()))

    def _compare(self, other, test):
        # Lexicographic on exponent vectors.
        if not self._same_coordinates(other):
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
        pair = self._common(other)
        if pair is None:
            return NotImplemented
        a, b = pair
        exps = dict(a._exponents)
        for i, e in b._exponents.items():
            exps[i] = exps.get(i, 0) + e
        return _AbelianElement(a._group, exps)

    def __truediv__(self, other):
        if not isinstance(other, _AbelianElement):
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


def _field(K, name="a"):
    from sage_all import GF, _int_value, is_prime, is_prime_power
    try:
        K.is_field
    except AttributeError:
        try:
            K = _int_value(K)
        except TypeError:
            if isinstance(K, str):
                raise
            K = 0
        if K < 2 or not is_prime_power(K):
            raise AssertionError("the order of a finite field must be a prime power") from None
        if isinstance(name, int) and name > 0 and is_prime(K):
            K, name = K ** int(name), None  # (Sage's GF(p, k), the name z<k>)
        if name is not None and not (isinstance(name, str) and name[:1].isalpha()
                                     and name.replace("_", "").isalnum() and name.isascii()):
            raise AssertionError("the name of a generator must be a letter followed by letters and digits") from None
        K = GF(K, name) if name is not None else GF(K)
    if not K.is_finite() or not K.is_field():
        raise NotImplementedError("matrix groups require a finite field")
    return K


# rewritten from public sources: Sage 10.10 printed answers, Dummit and Foote,
# Abstract Algebra, 3rd ed., §14.3.
def _member_entries(a, K, group_element):
    """Matrix entries in K, or None if they cannot belong to it."""
    from _sage_ff import FiniteField_ext, IntegerModRing_, _ff_embeds
    from math import gcd
    from sage_all import GF
    L = a.base_ring()
    if L == K:
        return a.list()
    if not isinstance(L, (IntegerModRing_, FiniteField_ext)) or not L.is_field():
        return None
    if L.characteristic() != K.characteristic():
        return None
    # Raw matrices test descent only. A matrix group element can also
    # move up into an extension or between named Conway presentations.
    if not group_element and (not getattr(L, "_is_gf", True) or not _ff_embeds(K, L)):
        return None
    entries = a.list()
    if _ff_embeds(L, K):
        return [K(e) for e in entries]
    p = int(K.characteristic())
    q = p ** gcd(int(K.degree()), int(L.degree()))
    if any(e**q != e for e in entries):
        return None
    if _ff_embeds(K, L):
        return [K(e) for e in entries]
    if all(e**p == e for e in entries):
        return [K(int(e.polynomial()[0])) for e in entries]
    if not L.is_conway() or not K.is_conway():
        raise NotImplementedError("matrix membership needs compatible finite field embeddings")
    source, common, target = GF(L.order()), GF(q), GF(K.order())

    def transport(e):
        x = source(e.polynomial().list())
        return K(target(common(x)).polynomial().list())
    return [transport(e) for e in entries]


def _reduces(R, K):
    """Whether R, the parent of a scalar, is ZZ or a ring Z/m mapping to K."""
    from sage_all import ZZ
    return (R is ZZ or bool(getattr(R, "is_finite", bool)()) and int(R.characteristic()) % int(K.characteristic()) == 0
            and (not R.is_field() or R.degree() == 1))


# --- arithmetic of matrices over GF(p), as tuples of tuples of ints.  A matrix
# over GF(p^k) = GF(p)[a] acts on rows of GF(p)-coordinates, so each entry e
# becomes the k x k block whose rows are the coordinates of a^i e.

def _times(A, B, p):
    columns = tuple(zip(*B))
    return tuple([tuple([sum(map(_operator.mul, r, c)) % p for c in columns]) for r in A])


def _row_times(v, B, p):
    return tuple([sum(map(_operator.mul, v, c)) % p for c in zip(*B)])


class _Coordinates:
    """The isomorphism of GL(n, p^k) with its image in GL(nk, p)."""

    def __init__(self, K, n):
        self.K, self.n = K, n
        self.p, self.k = int(K.characteristic()), int(K.degree())
        self.size = n * self.k
        self.one = tuple(tuple(int(i == j) for j in range(self.size)) for i in range(self.size))
        if self.k > 1:
            a = K.gen()
            self.powers = [a**i for i in range(self.k)]

    def row(self, x):
        c = [int(y) for y in x.polynomial().list()] if self.k > 1 else [int(x)]
        return c + [0] * (self.k - len(c))

    def flat(self, matrix):
        entries = matrix.list()
        n = self.n
        if self.k == 1:
            return tuple(tuple(int(x) for x in entries[i*n:i*n + n]) for i in range(n))
        rows = []
        for i in range(n):
            for a in self.powers:
                rows.append(tuple(c for x in entries[i*n:i*n + n] for c in self.row(a * x)))
        return tuple(rows)

    def entries(self, A):
        """The entries over K of the matrix with coordinates A."""
        K, k = self.K, self.k
        if k == 1:
            return [x for r in A for x in r]
        return [sum((K(c) * a for c, a in zip(r[j:j + k], self.powers) if c), K(0))
                for r in A[::k] for j in range(0, self.size, k)]


class _Chain:
    """Ordered Schreier-Sims transversals on the rows of a matrix group.

    See Holt, Eick and O'Brien, Handbook of Computational Group Theory
    (2005), section 4.4, for the algorithm.  As in the projective groups of
    sage_permgroup, edges follow inverse generators and Schreier generators
    are sifted in reverse order of discovery.  The base is e_n, ..., e_1:
    an element fixing a row fixes its multiples, by linearity.  With a known
    order the sifting stops at that order, when every residue is trivial.
    """

    def __init__(self, coordinates, gens, order=None):
        self.c = c = coordinates
        self.target = order
        self.levels = []  # (row index, generators, inverses, {image row: (u, u^-1)}, [size])
        # Measured: about 2000 bytes for 2 x 2 matrices over GF(p), 3700 for size 6.
        self.cost = 1300 + 420 * c.size + 16 * c.size ** 2
        if order is not None and c.n > 1:
            # GL, SL and Sp are transitive on the nonzero rows.
            _admit("Matrix group transversals", (c.p ** c.size - 1) * self.cost)
        self.count = 0
        gens = [(g, h) for g, h in gens if g != c.one]
        self._extend(0, gens)

    def order(self):
        from math import prod
        return prod(len(level[3]) for level in self.levels)

    def _done(self):
        return self.target is not None and self.order() == self.target

    def _extend(self, i, new):
        if not new:
            return
        c, p, levels = self.c, self.c.p, self.levels
        one, k = c.one, c.k
        first = max(b for b in range(0, c.size, k) if any(g[b] != one[b] for g, _ in new))
        if i == len(levels) or first > levels[i][0]:
            # Inserting an earlier base row leaves all old generators in its
            # stabilizer.  They still act on newly reached rows.
            old = [] if i == len(levels) else list(levels[i][1])
            levels.insert(i, (first, old, {}, {one[first]: (one, one)}))
        b, strong, _, trans = levels[i]
        start = len(strong)
        strong.extend(new)
        self._extend(i + 1, [g for g in new if g[0][b] == one[b]])

        points = list(trans)
        before = len(points)
        for j, v in enumerate(points):
            for g, h in strong[start if j < before else 0:]:
                w = _row_times(v, h, p)
                if w not in trans:
                    self.count += 1
                    _admit("Matrix group transversals", self.count * self.cost)
                    u, back = trans[v]
                    trans[w] = (_times(u, h, p), _times(g, back, p))
                    points.append(w)

        for j in reversed(range(len(points))):
            v = points[j]
            for g, h in strong[start if j < before else 0:]:
                if self._done():
                    return
                w = _row_times(v, h, p)
                u, u_back = trans[v]
                r = _times(_times(u, h, p), trans[w][1], p)
                if r == one:
                    continue
                r = self._sift(r, i + 1)
                if r != one:
                    self._extend(i + 1, [(r, _inverse(r, p))])

    def _sift(self, r, i=0):
        one, p = self.c.one, self.c.p
        for b, _, _, trans in self.levels[i:]:
            if r[b] == one[b]:
                continue
            u = trans.get(r[b])
            if u is None:
                return r
            r = _times(r, u[1], p)
        return r

    def __contains__(self, A):
        return self._sift(A) == self.c.one

    def __iter__(self):
        """Every element once, the first level varying fastest."""
        p, one = self.c.p, self.c.one

        def words(i):
            if i == len(self.levels):
                yield one
                return
            reps = [u for u, _ in self.levels[i][3].values()]
            for s in words(i + 1):
                for u in reps:
                    yield u if s is one else s if u is one else _times(s, u, p)

        return words(0)

    def random(self):
        from sage_all import randint
        r = self.c.one
        for level in reversed(self.levels):
            reps = list(level[3].values())
            r = _times(r, reps[int(randint(0, len(reps) - 1))][0], self.c.p)
        return r


def _inverse(A, p):
    n = len(A)
    M = [list(r) + [int(i == j) for j in range(n)] for i, r in enumerate(A)]
    for i in range(n):
        j = next((j for j in range(i, n) if M[j][i]), None)
        if j is None:
            raise ZeroDivisionError("matrix must be nonsingular")
        M[i], M[j] = M[j], M[i]
        d = pow(M[i][i], -1, p)
        M[i] = [x * d % p for x in M[i]]
        for j in range(n):
            if j != i and M[j][i]:
                e = M[j][i]
                M[j] = [(x - e * y) % p for x, y in zip(M[j], M[i])]
    return tuple(tuple(r[n:]) for r in M)


class _MatrixGroupElement:
    """An immutable matrix together with its group parent."""

    def __init__(self, group, matrix):
        matrix.set_immutable()
        self._group = group
        self._matrix = matrix

    def parent(self):
        return self._group

    def base_ring(self):
        return self._group.base_ring()

    def matrix(self):
        return self._matrix

    def _latex_(self):
        from sage_all import latex
        return str(latex(self._matrix))

    def list(self):
        """The rows, as lists."""
        entries, n = self._matrix.list(), int(self._matrix.ncols())
        return [entries[i:i + n] for i in range(0, len(entries), n)]

    def order(self):
        return self._matrix.multiplicative_order()

    multiplicative_order = order

    def is_one(self):
        return self == self._group.one()

    def __repr__(self):
        return repr(self._matrix)

    def __eq__(self, other):
        if isinstance(other, _MatrixGroupElement):
            return _comparable(self._group, other._group) and self._matrix == other._matrix
        # A matrix group element coerces into a compatible matrix space.
        # Scalars do not lift to group elements, even for the identity.
        pair = _aligned(self, other) if hasattr(other, "nrows") else None
        return pair is not None and pair[0] == pair[1]

    def __hash__(self):
        # A group element and its underlying immutable matrix compare equal.
        return hash(self._matrix)

    def _compare(self, other, test):
        if isinstance(other, _MatrixGroupElement):
            if _common_group(self._group, other._group) is None:
                return NotImplemented
            mine, other = self._matrix, other._matrix
        else:
            pair = _aligned(self, other) if hasattr(other, "nrows") else None
            if pair is None or other.dimensions() != self._matrix.dimensions():
                return NotImplemented
            mine, other = pair
        K = mine.base_ring()
        # Row by row, as Sage 10.10: by the leftmost different entries, but in
        # characteristic 2 by the rightmost ones of the row.  Larger residues,
        # larger extensions and rows of more than 64 bits have another order
        # there, or none.
        k, n = int(K.degree()), int(mine.ncols())
        even = K.characteristic() == 2
        if int(K.order()) >= (1 << 31 if k == 1 else 65537) \
                or even and n * next((w for w in (1, 2, 4, 8) if k <= w), 16) > 64:
            raise NotImplementedError("ordering matrices of this size over this finite field")
        key = int if k == 1 else K

        def rows(a):
            entries = [key(x) for x in a.list()]
            return [entries[i:i + n][::-1] if even else entries[i:i + n] for i in range(0, len(entries), n)]
        return test(rows(mine), rows(other))

    def __lt__(self, other):
        return self._compare(other, _operator.lt)

    def __le__(self, other):
        return self._compare(other, _operator.le)

    def __gt__(self, other):
        return self._compare(other, _operator.gt)

    def __ge__(self, other):
        return self._compare(other, _operator.ge)

    def __mul__(self, other):
        if not isinstance(other, _MatrixGroupElement):
            # The matrix acts on a matrix or a vector; scalars do not act.
            return self._with(other, _operator.mul, True)
        group = _common_group(self._group, other._group)
        if group is None:
            return NotImplemented
        return _MatrixGroupElement(group, self._matrix * other._matrix)

    def __rmul__(self, other):
        return self._with(other, lambda a, x: x * a, True)

    def _with(self, other, op, product=False):
        """op of the matrix and a matrix or vector, over the field where the two meet."""
        pair = _aligned(self, other, product) if _is_array(other) else None
        return NotImplemented if pair is None else op(*pair)

    def __add__(self, other):
        return self._with(other, _operator.add)

    __radd__ = __add__

    def __sub__(self, other):
        return self._with(other, _operator.sub)

    def __rsub__(self, other):
        return self._with(other, lambda a, x: x - a)

    def __truediv__(self, other):
        if isinstance(other, _MatrixGroupElement):
            return NotImplemented if _common_group(self._group, other._group) is None else self * ~other
        if not hasattr(other, "nrows") or other.nrows() != other.ncols():
            return NotImplemented
        return self._with(other, lambda a, x: a * ~x)

    def __rtruediv__(self, other):
        return self._with(other, lambda a, x: x * ~a, True) if hasattr(other, "nrows") else NotImplemented

    def __pow__(self, n):
        from sage_all import _int_value
        if n is None or isinstance(n, (str, _MatrixGroupElement)):
            raise TypeError("exponent must be an integer")
        return _MatrixGroupElement(self._group, self._matrix ** _int_value(n))

    def __invert__(self):
        return self ** -1

    inverse = __invert__

    def powers(self, n):
        n = _position(n)
        if n < 0:
            raise ValueError("the number of powers must not be negative")
        return [self ** i for i in range(n)]


def _comparable(G, H):
    """Whether elements of G and H can be equal: one group is the other or
    contains it, or both are subgroups of the same group."""
    def outer(G):
        yield G
        while isinstance(G, _MatrixSubgroup):
            G = G._ambient
            yield G
    others = list(outer(H))
    return any(g == h for g in outer(G) for h in others)


def _common_group(G, H):
    """The left one of two equal groups, or the group containing the other
    one as a subgroup (Sage's coercion of a subgroup into its ambient, not
    into another group with the same generators)."""
    if G == H:
        return G
    for big, small in ((G, H), (H, G)):
        while isinstance(small, _MatrixSubgroup):
            small = small._ambient
            if small is big or isinstance(big, _ClassicalGroup) and type(small) is type(big) and small == big:
                return big
    return None


def _aligned(g, x, product=False):
    """The matrix of g and the array x over one field, or None.

    As in Sage 10.10, the field of g goes up into the field of x.  Only a
    product also reads x over the field of g (from ZZ, Z/m or a subfield), or
    both over the least field with GF(q)'s own names that contains them.
    """
    from _sage_ff import _ff_common, _ff_embeds, _is_finite_field
    K, L = g._group._K, x.base_ring()
    field = _is_finite_field(L) and getattr(L, "_is_gf", True)  # (Z/3 is no GF(3) here, but K may be Z/3)
    if K is L or field and _ff_embeds(K, L):
        return _over(g._matrix, L), x
    if product:
        if not field and _reduces(L, K) or field and _ff_embeds(L, K):
            return g._matrix, _over(x, K)
        M = _ff_common(K, L) if field and K.characteristic() == L.characteristic() else None
        if M is not None:
            return _over(g._matrix, M), _over(x, M)
    return None


def _over(x, K):
    """The matrix or vector x with its entries in K."""
    if x.base_ring() is K:
        return x
    if hasattr(x, "nrows"):
        return x.change_ring(K)
    from sage_all import vector
    return vector(K, [K(e) for e in x])


def _is_array(x):
    return hasattr(x, "nrows") or (hasattr(x, "base_ring") and hasattr(x, "dot_product"))


class _MatrixParent:
    """What a group of invertible n x n matrices over a finite field K does.

    _generators() gives the matrices generating it, in order; the groups
    with equal ordered generators are equal, as in Sage.
    """
    _chain_ = None
    _gens = None
    _as_permutations = None

    def __getattr__(self, name):
        # (only for a name found nowhere else)
        if name.startswith("_"):
            raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name), name=name, obj=self)
        from _sage_permgroup_more import missing_name
        raise missing_name(self, name)

    def _generators(self):
        if self._gens is None:
            self._gens = tuple(self._matrix(rows) for rows in self._generator_rows())
        return self._gens

    def __eq__(self, other):
        if self is other:
            return True
        if not isinstance(other, _MatrixParent) or self._n != other._n or self._K != other._K:
            return False
        return self._generators() == other._generators()

    def __hash__(self):
        return hash((self._n, int(self._K.order())))

    def _matrix(self, entries):
        from sage_all import matrix
        a = matrix(self._K, self._n, self._n, entries)
        a.set_immutable()
        return a

    def degree(self):
        from sage_all import Integer
        return Integer(self._n)

    def base_ring(self):
        return self._K

    def matrix_space(self):
        from sage_all import MatrixSpace
        return MatrixSpace(self._K, self._n, self._n)

    def is_finite(self):
        return True

    def gens(self):
        return tuple(_MatrixGroupElement(self, g) for g in self._generators())

    def ngens(self):
        from sage_all import Integer
        return Integer(len(self._generators()))

    def gen(self, i=0):
        if not 0 <= i < len(self._generators()):
            raise ValueError("i must be in range(ngens)")
        return _MatrixGroupElement(self, self._generators()[_position(i)])

    def one(self):
        from sage_all import identity_matrix
        return _MatrixGroupElement(self, identity_matrix(self._K, self._n))

    def is_abelian(self):
        gens = self._generators()
        return all(a * b == b * a for i, a in enumerate(gens) for b in gens[:i])

    is_commutative = is_abelian

    def ambient(self):
        return self

    def gens_dict(self):
        """The generators by their printed text."""
        return {str(g): g for g in self.gens()}

    def an_element(self):
        """The product of the generators."""
        a = self.one()
        for g in self.gens():
            a = a * g
        return a

    def some_elements(self):
        from sage_all import Family
        return Family(self.gens())

    # --- the group up to isomorphism
    def is_trivial(self):
        return self.order() == 1

    def _row_action(self):
        """What the group does to the images of the unit rows, which tells its elements apart: the coordinates,
        the rows (the unit rows first) and each row's number, from 1."""
        c = _Coordinates(self._K, self._n)
        gens = [c.flat(g) for g in self._generators()] or [c.one]
        place = {v: i for i, v in enumerate(c.one, 1)}
        points = list(place)
        for v in points:
            for g in gens:
                w = _row_times(v, g, c.p)
                if w not in place:
                    _admit("The action of a matrix group", (len(points) + 1) * (300 + 16 * c.size + 80 * len(gens)))
                    points.append(w)
                    place[w] = len(points)
        return c, points, place

    def _permutations(self, action=None):
        """That action as a permutation group."""
        from sage_all import PermutationGroup
        c, points, place = action or self._row_action()
        gens = [c.flat(g) for g in self._generators()] or [c.one]
        return PermutationGroup([[place[_row_times(v, g, c.p)] for v in points] for g in gens])

    def as_permutation_group(self, algorithm=None):
        """A permutation group isomorphic to this group.

        It is the action, from the right, on the row vectors that the group
        takes the multiples b*e of the unit vectors e to, b running over the
        powers of the field's generator that are a basis over GF(p): over
        GF(p) itself, the images of the unit vectors.
        Its generators are what the generators of this group do, sorted as
        PermutationGroup sorts them. A smaller number of points is not
        looked for: Sage's algorithm='smaller' is refused.

        EXAMPLES::

            sage: P = GL(2, 3).as_permutation_group()
            sage: P.degree(), P.order(), GL(2, 3).is_isomorphic(P)
            (8, 48, True)
        """
        if algorithm is not None:
            raise NotImplementedError(f"as_permutation_group: algorithm must be None, not {algorithm!r}: a smaller number of points is not looked for")
        if self._as_permutations is None:
            self._as_permutations = self._permutations()
        return self._as_permutations

    def sylow_subgroup(self, p):
        """A Sylow p-subgroup: its order is the largest power of p dividing the group's.

        EXAMPLES::

            sage: P = GL(2, 5).sylow_subgroup(2)
            sage: P.order(), all(g in GL(2, 5) for g in P.gens())
            (32, True)
        """
        action = self._row_action()
        c, points, _ = action
        gens = []
        for g in self._permutations(action).sylow_subgroup(p).gens():
            # (the rows of a matrix are where it takes the unit rows, the first points)
            gens.append(self._matrix(c.entries(tuple(points[int(g(i)) - 1] for i in range(1, c.size + 1)))))
        return _MatrixSubgroup(self, gens)

    def quotient(self, N):
        """The quotient by a normal subgroup, as a permutation group.

        The points are Sagebrush's choice, as for the quotient of a
        permutation group: compare quotients by is_isomorphic. G/N is the
        same.

        EXAMPLES::

            sage: G = SL(2, 5); Q = G.quotient(G.center())
            sage: Q.order(), Q.is_isomorphic(AlternatingGroup(5))
            (60, True)
        """
        if not isinstance(N, _MatrixParent):
            raise TypeError("expected a matrix group, not %r" % (N,))
        if N._n != self._n or N._K != self._K or not all(g in self for g in N._generators()):
            raise ValueError("%s is not a subgroup of %s" % (N, self))
        action = self._row_action()
        c, points, place = action
        P = self._permutations(action)
        S = P.subgroup([P([place[_row_times(v, c.flat(g), c.p)] for v in points]) for g in N._generators()])
        if not S.is_normal(P):
            raise ValueError("%s is not a normal subgroup of %s" % (N, self))
        return P.quotient(S)

    def abelian_invariants(self):
        """The orders of the cyclic groups of prime power order whose product is G/G', increasing.

        EXAMPLES::

            sage: GL(2, 7).abelian_invariants(), SL(2, 5).abelian_invariants()
            ((2, 3), ())
        """
        return self._permutations().abelian_invariants()

    def abelianization(self):
        """The largest abelian quotient G/G', as an AbelianGroup with the orders of abelian_invariants().

        EXAMPLES::

            sage: GL(2, 3).abelianization().order()
            2
        """
        return self._permutations().abelianization()

    def __truediv__(self, N):
        if not isinstance(N, _MatrixParent):
            return NotImplemented
        return self.quotient(N)

    def is_isomorphic(self, other):
        """Whether the group is isomorphic to a matrix or permutation group.

        EXAMPLES::

            sage: SL(2,2).is_isomorphic(SymmetricGroup(3)), SL(2,3).is_isomorphic(SymmetricGroup(4))
            (True, False)
        """
        from sage_all import PermutationGroup
        if not isinstance(other, (_MatrixParent, PermutationGroup)):
            raise TypeError("the other group must be a matrix group or a permutation group")
        if self is other or isinstance(other, _MatrixParent) and self == other:
            return True
        if self.order() != other.order() or self.is_abelian() != other.is_abelian():
            return False
        if self.is_abelian():
            # (cyclic where the exponent, from the generators, is the order)
            from math import lcm
            e, f = (lcm(*[int(g.order()) for g in G.gens()]) for G in (self, other))
            if e != f or e == self.order():
                return e == f
        from sage_permgroup import _isomorphic
        return _isomorphic(self._tables(), other._tables(), self.is_abelian())

    def _tables(self):
        """The elements and their products, for is_isomorphic."""
        from sage_permgroup import _ElementTables
        c, p = self._chain().c, self._chain().c.p

        class Tables(_ElementTables):
            def times(self, x, g):
                return _times(x, g, p)

            def invert(self, g):
                return _inverse(g, p)

            def image(self, i):
                return self.elements[i]

        gens, chain = [], _Chain(c, [])
        for g, h in self._pairs():
            if g not in chain:
                gens.append(g)
                chain._extend(0, [(g, h)])
        _admit("Isomorphism of matrix groups", int(self.order()) * (500 + 80 * len(gens) + 16 * c.size ** 2))
        return Tables(c.one, gens)

    def _all_of(self):
        """GL or SL of this degree and field where the group is all of it, or None."""
        order = self.order()
        for G in (SL(self._n, self._K), GL(self._n, self._K)):
            if order == G.order() and (isinstance(G, GL) or all(g.matrix().det() == 1 for g in self.gens())):
                return G
        return None

    def _normal_closure(self, elements, gens):
        """(Generators, chain) of the least group with the elements that gens normalize."""
        c, p = self._chain().c, self._chain().c.p
        chain, found = _Chain(c, []), []

        def add(x):
            if x not in chain:
                found.append((x, _inverse(x, p)))
                chain._extend(0, found[-1:])

        for x in elements:
            add(x)
        for x, _ in found:
            for g, h in gens:
                add(_times(_times(h, x, p), g, p))
        return found, chain

    def _derived(self, gens):
        """The commutator subgroup of the group with these generators."""
        p = self._chain().c.p
        return self._normal_closure([_times(_times(h, k, p), _times(g, l, p), p)
                                     for i, (g, h) in enumerate(gens) for l, k in gens[:i]], gens)

    def _pairs(self):
        flat = self._chain().c.flat
        return [(flat(g), flat(~g)) for g in self._generators()]

    def is_solvable(self):
        if self.is_abelian():
            return True
        G = self._all_of()
        if G is not None:
            return G.is_solvable()
        gens, order = self._pairs(), int(self.order())
        while order > 1:
            gens, chain = self._derived(gens)
            if chain.order() == order:
                return False
            order = chain.order()
        return True

    def is_perfect(self):
        if self.is_abelian():
            return self.order() == 1
        G = self._all_of()
        if G is not None:
            return G.is_perfect()
        return (all(g.det() == 1 for g in self._generators())
                and self._derived(self._pairs())[1].order() == self.order())

    def _has_center(self):
        """Whether an element but the identity commutes with a group that isn't abelian."""
        from sage_all import matrix, prime_divisors
        n, K, chain = self._n, self._K, self._chain()
        q, z = int(K.order()), K.multiplicative_generator()
        for l in prime_divisors(q - 1):
            a = z ** ((q - 1) // int(l))
            if chain.c.flat(self._matrix([a if i == j else 0 for i in range(n) for j in range(n)])) in chain:
                return True
        # Where only scalars commute with the generators, that was all of the center.
        rows = [[(g[i, k] if j == l else K(0)) - (g[l, j] if i == k else K(0)) for k in range(n) for l in range(n)]
                for g in self._generators() for i in range(n) for j in range(n)]
        return matrix(K, rows).rank() < n * n - 1 and self.center().order() > 1

    def is_simple(self):
        if self.is_abelian():
            from sage_all import is_prime
            return bool(is_prime(self.order()))
        G = self._all_of()
        if G is not None:
            return G.is_simple()
        if not self.is_perfect() or self._has_center():
            return False
        try:
            return self._permutations().is_simple()
        except NotImplementedError:
            # Simple means: every element but the identity generates the group with its conjugates.
            flat, order = self._chain().c.flat, self.order()
            return all(c.representative().is_one()
                       or self._normal_closure([flat(c.representative().matrix())], self._pairs())[1].order() == order
                       for c in self.conjugacy_classes())

    def exponent(self):
        """The least e > 0 with g^e = 1 for all g, from all elements if the group isn't all of GL or SL.

        EXAMPLES::

            sage: SL(2,3).exponent(), GL(2,3).exponent()
            (12, 24)
        """
        from sage_all import Integer
        G = self._all_of()
        if G is not None:
            return G.exponent()
        chain = self._chain()
        e, one, p = 1, chain.c.one, chain.c.p
        for A in chain:
            B, k = one, e
            while k:
                if k & 1:
                    B = _times(B, A, p)
                A, k = _times(A, A, p), k >> 1
            power, m = B, 1
            while power != one:
                power, m = _times(power, B, p), m + 1
            e *= m
        return Integer(e)

    # --- enumeration
    def _known_order(self):
        return None

    def _chain(self):
        if self._chain_ is None:
            c = _Coordinates(self._K, self._n)
            gens = [(c.flat(g), c.flat(~g)) for g in self._generators()]
            self._chain_ = _Chain(c, gens, self._known_order())
        return self._chain_

    def order(self):
        from sage_all import Integer
        gens = self._generators()
        if self._n == 1 or len(gens) == 1:
            # A cyclic group: the multiplicative group of a field is cyclic.
            from math import lcm
            return Integer(lcm(*[int(g.multiplicative_order()) for g in gens]))
        return Integer(self._chain().order())

    def cardinality(self):
        return self.order()

    def __len__(self):
        return int(self.order())

    def __bool__(self):
        return True

    def __iter__(self):
        chain = self._chain()
        return _watched((_MatrixGroupElement(self, self._matrix(chain.c.entries(A))) for A in chain),
                        "Keeping the elements of this matrix group", 512 + 64 * self._n ** 2, chain.order())

    def list(self):
        _admit("Matrix group enumeration", int(self.order()) * (512 + 64 * self._n ** 2))
        return tuple(self)

    def __getitem__(self, i):
        return self.list()[i]

    def random_element(self):
        chain = self._chain()
        return _MatrixGroupElement(self, self._matrix(chain.c.entries(chain.random())))

    # --- conversion and membership
    def _check(self, a):
        """Raise TypeError unless the matrix a over K belongs to the group."""
        if not a.is_invertible() or self._chain().c.flat(a) not in self._chain():
            raise TypeError("matrix is not in the finitely generated group")

    def __call__(self, x):
        """The element with matrix x: a matrix, its entries, or a scalar.

        EXAMPLES::

            sage: SL(2,3)([[1,1],[0,1]]).order(), SL(2,3)(-1).parent()
            (3, Special Linear Group of degree 2 over Finite Field of size 3)
        """
        if isinstance(x, _MatrixGroupElement):
            if x._group is self:
                return x
            x = x.matrix()
        a = self._convert(x)
        self._check(a)
        return _MatrixGroupElement(self, a)

    def _convert(self, x):
        n, K = self._n, self._K
        if isinstance(x, (str, dict, set, frozenset)):
            raise TypeError("unable to convert %r to a matrix" % x)
        if hasattr(x, "nrows"):
            if x.nrows() != n or x.ncols() != n:
                raise ValueError("inconsistent matrix size: should be %d x %d but got %d x %d"
                                 % (n, n, x.nrows(), x.ncols()))
            return self._matrix([K(e) for e in x.list()])
        if x is None:
            return self._matrix([0] * (n * n))
        try:
            rows = list(x)
        except TypeError:
            c = K(x)
            return self._matrix([c if i == j else 0 for i in range(n) for j in range(n)])

        def sized(v, size):
            if len(v) != size:
                raise ValueError("sequence too %s (expected length %d, got %d)"
                                 % ("short" if len(v) < size else "long", size, len(v)))
            return v

        if rows and all(isinstance(r, (list, tuple)) or hasattr(r, "dot_product") for r in rows):
            rows = [e for r in sized(rows, n) for e in sized(list(r), n)]
        elif len(rows) == n > 1:
            raise TypeError("a row of the matrix must be a list")
        return self._matrix([K(e) for e in sized(rows, n * n)])

    def __contains__(self, a):
        try:
            return self._member_matrix(a) is not None
        except NotImplementedError:
            if not isinstance(self, _ClassicalGroup) or not isinstance(a, _MatrixGroupElement):
                raise
            # The entries are in K, by an embedding that isn't known here.  The
            # determinant and the form are over the prime field, so any will do.
            try:
                type(self)(self._n, a.base_ring())._check(a.matrix())
            except TypeError:
                return False
            return True

    def _member_matrix(self, a):
        # Sage also distinguishes the storage of a matrix here: it finds no
        # sparse matrix in a group.  A matrix and its dense copy are equal,
        # so membership looks at the entries only.
        group = isinstance(a, _MatrixGroupElement)
        if group:
            if a.parent() is self:
                return a.matrix()
            a = a.matrix()
        if not hasattr(a, "nrows") or a.nrows() != self._n or a.ncols() != self._n:
            return None
        entries = _member_entries(a, self._K, group)
        if entries is None:
            return None
        a = self._matrix(entries)
        try:
            self._check(a)
        except TypeError:
            return None
        return a

    # --- subgroups
    def subgroup(self, gens):
        """The subgroup generated by the given elements."""
        return _MatrixSubgroup(self, [self(g).matrix() for g in gens])

    def _central_scalars(self):
        """The order of the center when it consists of scalars, else None."""
        return None

    def center(self):
        """The subgroup commuting with every generator.

        EXAMPLES::

            sage: SL(2,5).center().order(), GL(3,4).center().order()
            (2, 3)
        """
        if self.is_abelian():
            return _MatrixSubgroup(self, self._generators() or [self.one().matrix()])
        d = self._central_scalars()
        if d is not None:
            z = self._K.multiplicative_generator() ** ((int(self._K.order()) - 1) // d)
            return _MatrixSubgroup(self, [self._matrix([z if i == j else 0 for i in range(self._n)
                                                        for j in range(self._n)])])
        chain = self._chain()
        c, p = chain.c, chain.c.p
        gens = [c.flat(g) for g in self._generators()]
        central = []
        for A in chain:
            if all(_times(A, g, p) == _times(g, A, p) for g in gens):
                _admit("Matrix group center", (len(central) + 1) * chain.cost)
                central.append(A)

        # Generators of the center: elements of largest order first, each
        # kept only if it is new.
        def order(A):
            m, B = 1, A
            while B != c.one:
                m, B = m + 1, _times(B, A, p)
            return m

        kept, seen = [], {c.one}
        for A in sorted(central, key=order, reverse=True):
            if A in seen:
                continue
            kept.append(self._matrix(c.entries(A)))
            powers, B = [c.one], A
            while B not in seen:
                powers.append(B)
                B = _times(B, A, p)
            seen = {_times(x, y, p) for x in seen for y in powers}
            if len(seen) == len(central):
                break
        return _MatrixSubgroup(self, kept or [self.one().matrix()])

    def conjugacy_classes_representatives(self):
        return tuple(c.representative() for c in self.conjugacy_classes())

    def conjugacy_classes(self):
        """The conjugacy classes with their representatives and sizes."""
        if self._n == 2:
            K = self._K
            gens = self._generators()
            p = int(K.characteristic())
            if K.degree() > 1 and all(a**p == a for g in gens for a in g.list()):
                from sage_all import GF
                K = GF(p)
            q = int(K.order())
            size = int(self.order())
            sl = q * (q*q - 1)
            if size == sl * (q-1):
                return self._linear_classes(K, q, False)
            if size == sl and all(g.det() == 1 for g in gens):
                return self._linear_classes(K, q, True)
            if size == q*(q-1) and all(g[1,0] == 0 and g[1,1] == 1 for g in gens):
                z = K.multiplicative_generator()
                _admit("Affine conjugacy classes", (q+1)*1024)
                return (self._class([1,0,0,1], 1), self._class([1,1,0,1], q-1)) + tuple(
                    self._class([z**i,0,0,1], q) for i in range(1, q-1))
            if len(gens) == 2 and size % 4 == 2 and size > 2:
                x, y = gens
                if x*x == y*y == self.one().matrix():
                    m = size // 2
                    h = m // 2
                    _admit("Dihedral conjugacy classes", (h+2)*1024)
                    r = (x*y)**h
                    return (self._class([1,0,0,1], 1), self._class(r, 2), self._class(r*x, m)) + tuple(
                        self._class(r**i, 2) for i in range(2, h+1))
        return self._action_classes()

    def conjugacy_class(self, g):
        """The conjugacy class of an element.

        EXAMPLES::

            sage: G = GL(2,2); [len(G.conjugacy_class(g)) for g in G.gens()]
            [3, 3]
        """
        g = self(g)
        size = next(c._size for c in self.conjugacy_classes() if g in c)
        return _MatrixClass(g, size)

    def _class(self, entries, size):
        a = entries if hasattr(entries, "nrows") else self._matrix(entries)
        return _MatrixClass(_MatrixGroupElement(self, a), size)

    # rewritten from public sources: Dummit and Foote, Abstract Algebra, 3rd ed.,
    # §§4.3, 12.2 and 14.3, Sage 10.10 printed answers.
    def _linear_classes(self, K, q, special):
        """Degree two, by the factorization of the characteristic polynomial."""
        _admit("Linear conjugacy classes", (q+4 if special else q*q-1)*1024)
        z = K.multiplicative_generator()
        units = [z**i for i in range(q-1)]
        classes = []
        split = special and q % 2
        for a in units:
            d = a*a
            if special and d != 1:
                continue
            # The identity leads the scalars. A repeated root -a gives
            # one companion orbit per square class in the special group.
            b = a if d == 1 else -a
            classes.append(self._class([b,0,0,b], 1))
            size = (q*q-1) // (2 if split else 1)
            classes.append(self._class([0,-d,1,-a-a], size))
            if split:
                classes.append(self._class([0,-d*z,1/z,-a-a], size))

        for d in units[:1] if special else units:
            # T^2 + c*T + d has a root iff c = -x-d/x.
            reducible = {-x-d/x for x in units}
            for c in [K(0)] + units:
                if c not in reducible:
                    classes.append(self._class([0,-d,1,-c], q*(q-1)))

        for i, x in enumerate(units):
            # In SL the second factor has exponent -i modulo q-1.
            partners = [(-i) % (q-1)] if special else range(i+1, q-1)
            for j in partners:
                if i < j:
                    classes.append(self._class([-x,0,0,-units[j]], q*(q+1)))
        return tuple(classes)

    def _action_classes(self):
        # rewritten from public sources: Holt, Eick and O'Brien, ch. 4, Sage 10.10 printed answers.
        from sage_permgroup import PermutationGroup, PermutationGroupElement
        # The orbit union of a basis is faithful. Row vectors act on
        # the right, so products have the permutation convention too.
        n, zero = self._n, self._K(0)
        gens = self._generators()

        def act(v, g):
            return tuple(sum((v[i] * g[i, j] for i in range(n)), zero) for j in range(n))

        def charge(count):
            _admit("MatrixGroup action", count * (256 + 128*n + 80*len(gens)))

        charge(n)
        basis = [tuple(self._K(int(i == j)) for j in range(n)) for i in range(n)]
        vectors = set(basis)
        todo = list(basis)
        while todo:
            v = todo.pop()
            for g in gens:
                w = act(v, g)
                if w not in vectors:
                    charge(len(vectors) + 1)
                    vectors.add(w)
                    todo.append(w)
        points = sorted(vectors, key=lambda v: tuple(map(str, v)))
        index = {v: i for i, v in enumerate(points)}
        generators = [PermutationGroupElement._make([index[act(v, g)] for v in points])
                      for g in gens]
        group = PermutationGroup(generators, domain=range(1, len(points)+1))
        classes = group._classes()
        _admit("MatrixGroup conjugacy classes", len(classes) * (512 + 128*n*n))
        return tuple(self._class([a for v in basis for a in points[r._im[index[v]]]], size)
                     for r, size in classes)


class _MatrixClass:
    def __init__(self, representative, size):
        self._rep = representative
        self._size = size

    def __repr__(self):
        return "Conjugacy class of %s in %s" % (self._rep, self._rep.parent())

    def representative(self):
        return self._rep

    def cardinality(self):
        from sage_all import Integer
        return Integer(self._size)

    def __len__(self):
        return int(self._size)

    def __iter__(self):
        """The elements, in an order of our own: the representative first, then the others as conjugating by the
        generators of the group finds them, each time from the matrix found last.

        EXAMPLES::

            sage: C = GL(2,2).conjugacy_class(GL(2,2).gen(0))
            sage: len(list(C)), len(set(C)), all(g in C for g in C), list(C) == C.list()
            (3, 3, True, True)
        """
        G = self._rep.parent()
        c = _Coordinates(G._K, G._n)
        for a in self._orbit():
            yield _MatrixGroupElement(G, G._matrix(c.entries(a)))

    def list(self):
        """The elements in the order of the iteration."""
        return [*self]

    def set(self):
        from sage_all import Set
        return Set(self.list())

    def an_element(self):
        return self._rep

    def is_finite(self):
        return True

    def is_real(self):
        """Whether the class contains the inverses of its elements."""
        return ~self._rep in self

    def is_rational(self):
        """Whether the class contains the generators of the cyclic groups its elements generate."""
        from math import gcd
        m = int(self._rep.order())
        return all(self._rep**i in self for i in range(2, m) if gcd(i, m) == 1)

    def __eq__(self, other):
        """Whether the two are the same set of elements."""
        if not isinstance(other, _MatrixClass) or self._size != other._size:
            return False
        G, H = self._rep.parent(), other._rep.parent()
        if not _comparable(G, H):
            return False
        if self._size == 1 or self._rep == other._rep and G == H:
            return self._rep == other._rep
        big = _common_group(G, H)
        if big is None:
            # Two subgroups of a group: neither class need contain the other.
            mine = set(self._orbit())
            return all(y in mine for y in other._orbit())
        # The class in the smaller group lies in one class of the larger one.
        return other._rep in self if big == G else self._rep in other

    def _given_matrix(self, x):
        """x as an element of the group, or None.  Integers and fractions are
        read in the field, also as the entries of a matrix or of its rows."""
        from _sage_ff import IntegerModRing_
        from sage_all import QQ, ZZ, matrix
        G = self._rep.parent()
        a = G._member_matrix(x)
        if a is not None or isinstance(x, (str, _MatrixGroupElement)) or x is None:
            return a
        try:
            if not hasattr(x, "nrows"):
                if hasattr(x, "dot_product"):
                    x = G(x).matrix().list()  # (a vector: the entries, row by row)
                if isinstance(x, (list, tuple)):
                    x = [r.list() if hasattr(r, "dot_product") else r for r in x]
                    x = matrix(list(x) if any(isinstance(r, (list, tuple)) for r in x) else
                               [x[i:i + G._n] for i in range(0, len(x), G._n)])
                else:
                    x = matrix(1, 1, [x])[0, 0] * matrix(ZZ, G._n, G._n, 1)
            L = x.base_ring()
            if L is ZZ or L is QQ or (isinstance(L, IntegerModRing_)
                                      and int(L.characteristic()) % int(G._K.characteristic()) == 0):
                a = G._convert(x)
                G._check(a)
                return a
            return G._member_matrix(x)
        except (TypeError, ValueError, ArithmeticError, AttributeError):
            return None

    def __contains__(self, x):
        # rewritten from public sources: Dummit and Foote, Abstract Algebra,
        # 3rd ed., §4.3, Sage 10.10 printed answers.
        G = self._rep.parent()
        a = self._given_matrix(x)
        if a is None:
            return False
        r = self._rep.matrix()
        if a == r:
            return True
        if self._size == 1 or a.trace() != r.trace() or a.det() != r.det():
            return False
        goal = _Coordinates(G._K, G._n).flat(a)
        return any(y == goal for y in self._orbit())

    def _orbit(self):
        """The matrices of the class, over the prime field."""
        G = self._rep.parent()
        c = _Coordinates(G._K, G._n)
        start = c.flat(self._rep.matrix())
        generators = [(c.flat(g), c.flat(~g)) for g in G._generators()]
        seen, todo = {start}, [start]
        yield start
        while todo:
            b = todo.pop()
            for g, inverse in generators:
                y = _times(_times(inverse, b, c.p), g, c.p)
                if y not in seen:
                    _admit("Matrix conjugacy orbit", (len(seen)+1) * (256 + 64*c.size**2))
                    seen.add(y)
                    todo.append(y)
                    yield y


def _given_entries(g):
    """A list, tuple or vector of entries, or list of rows, as the list of entries; anything else as it is."""
    if not isinstance(g, (list, tuple, range)) and not hasattr(g, "dot_product"):
        return g
    rows = list(g)
    if any(hasattr(r, "dot_product") for r in rows):
        raise ValueError("a generator must be a matrix or the list of its entries")
    if rows and all(isinstance(r, (list, tuple)) for r in rows):
        if any(len(r) != len(rows) for r in rows):
            raise ValueError("a generator must have as many columns as rows")
        rows = [x for r in rows for x in r]
    return rows


def _generator_display(gens):
    # Sage leaves out more than five matrices.
    if len(gens) > 5:
        return ""
    from sage_all import _side_by_side
    display = _side_by_side(gens)
    return " (\n%s\n)" % display[2:-2] if display else " " + repr(tuple(gens))


class MatrixGroup(_MatrixParent):
    """Subgroup generated by invertible matrices over a finite field.

    Generators over ZZ or Z/m are reduced into the field of the others.

    EXAMPLES::

        sage: M = matrix(GF(5), [[1,1],[0,1]])
        sage: MatrixGroup(M, identity_matrix(ZZ,2)).order()
        5
    """

    def __init__(self, *gens):
        empty = len(gens) == 1  # (MatrixGroup([]) and MatrixGroup() differ in Sage)
        if len(gens) == 1 and not hasattr(gens[0], "nrows") and not isinstance(gens[0], _MatrixGroupElement) \
                and not hasattr(gens[0], "dot_product"):
            try:
                gens = tuple(gens[0])
            except TypeError:
                raise TypeError("all generators must be matrices") from None
        if not gens:
            raise (ValueError if empty else IndexError)("need at least one generator")
        gens = [g.matrix() if isinstance(g, _MatrixGroupElement) else g for g in gens]
        gens = [_given_entries(g) for g in gens]
        matrices = [g for g in gens if hasattr(g, "nrows")]
        if any(isinstance(g, str) for g in gens):
            raise TypeError("all generators must be matrices")
        if not matrices:
            from math import isqrt
            size = next((len(g) for g in gens if isinstance(g, list)), None)
            if size is None or isqrt(size) ** 2 != size:
                raise ValueError("at least one generator must be a matrix or the list of its entries")
            if not size:
                raise IndexError("a matrix needs entries")
            self._n = isqrt(size)
        for g in matrices:
            if g.nrows() != g.ncols():
                raise TypeError("matrix must be square")
        if matrices:
            self._n = int(matrices[0].nrows())
        if any(g.nrows() != self._n for g in matrices) or any(
                len(g) != self._n ** 2 for g in gens if isinstance(g, list)):
            raise ValueError("not all matrices have the same size")
        if not self._n:
            raise ValueError("the matrices must have at least one row")
        from sage_all import QQ, ZZ, parent
        rings, scalars = [g.base_ring() for g in matrices], []
        for g in gens:
            if isinstance(g, list):
                rings.extend(ZZ if isinstance(x, int) else parent(x) for x in g)
            elif not hasattr(g, "nrows"):
                scalars.append(ZZ if isinstance(g, int) else parent(g))
        if not all(hasattr(R, "is_finite") and hasattr(R, "is_field") for R in rings):
            raise TypeError("the generators have no common base field")
        fields = [R for R in rings if R is not ZZ]
        residues = [R for R in fields if R.is_finite() and not R.is_field()]
        fields = [R for R in fields if R not in residues] or residues
        if any(R.is_finite() for R in fields) and not all(R.is_finite() for R in fields):
            raise TypeError("the generators have no common base field")
        from _sage_ff import _ff_common
        K = _field(fields[0] if fields else ZZ)
        for R in map(_field, fields[1:]):
            if getattr(K, "_is_gf", True) is False and getattr(R, "_is_gf", True):
                K, R = R, K
            K = _ff_common(K, R)
            if K is None:
                raise TypeError("the generators have no common base field")
        if not all(_reduces(R, K) for R in residues):
            raise TypeError("the generators have no common base field")
        for R in scalars:
            if not _reduces(R, K):
                # (QQ or a field of characteristic p: Sage's ValueError)
                raise (ValueError if R is QQ or hasattr(R, "is_field") and R.is_field()
                       and R.characteristic() == K.characteristic() else TypeError)("a scalar generator must be an integer")
        self._K = K
        self._gens = tuple(self._convert(g) for g in gens)
        if not all(g.is_invertible() for g in self._gens):
            raise ValueError("each generator must be an invertible matrix")

    def __repr__(self):
        return "Matrix group over %s with %d generators%s" % (
            self._K, len(self._gens), _generator_display(self._gens))

    def _latex_(self):
        from sage_all import latex
        return "\\left\\langle %s \\right\\rangle" % ", ".join(str(latex(g)) for g in self._gens)


class _MatrixSubgroup(MatrixGroup):
    """The subgroup of a matrix group generated by some of its elements."""

    def __init__(self, ambient, gens):
        self._ambient = ambient
        self._n, self._K = ambient._n, ambient._K
        self._gens = tuple(gens)

    def ambient(self):
        return self._ambient

    def __repr__(self):
        return "Subgroup with %d generators%s of %s" % (
            len(self._gens), _generator_display(self._gens), self._ambient)


_classical_groups = _Recent(1 << 23)
_classical_chains = _Recent(1 << 26)


class _ClassicalGroup(_MatrixParent):
    def __new__(cls, n, K, var="a"):
        from sage_all import _int_value
        n = _int_value(n)
        if n < 1:
            raise ValueError("the degree must be at least 1")
        if cls is Sp and n % 2:
            raise ValueError("the degree must be even")
        # In Sage 10.10 the name var reaches the field in Sp only.
        K = _field(K, var) if cls is Sp else _field(K)
        # One parent for each type, degree and presentation of the field.
        key = (cls, n, repr(K), str(K.modulus()) if K.degree() > 1 else "")
        G = _classical_groups.get(key)
        if G is None or G._K != K:
            G = object.__new__(cls)
            G._n, G._K, G._key = n, K, key
            _classical_groups.put(key, G, 4000)
        return G

    def __reduce__(self):
        return type(self), (self._n, self._K)

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __repr__(self):
        return "%s Group of degree %d over %s" % (self._name, self._n, self._K)

    def _latex_(self):
        from sage_all import latex
        return "%s(%d, %s)" % (type(self).__name__, self._n, latex(self._K))

    def _known_order(self):
        return int(self.order())

    def _chain(self):
        # The tables can be large, and the group is kept for later calls.
        chain = _classical_chains.get(self._key)
        if chain is None or chain.c.K != self._K:
            c = _Coordinates(self._K, self._n)
            chain = _Chain(c, [(c.flat(g), c.flat(~g)) for g in self._generators()], self._known_order())
            size = chain.count * chain.cost
            if size <= _classical_chains.limit:
                _classical_chains.put(self._key, chain, size + 4000)
        return chain

    an_element = _MatrixParent.one

    # Which groups are solvable, perfect and simple: D. E. Taylor, The Geometry of
    # the Classical Groups (1992).  SL(2,2), SL(2,3) and Sp(4,2) are the exceptions.
    def is_solvable(self):
        return self._n == 1 or self._n == 2 and self._K.order() <= 3

    def is_perfect(self):
        q = int(self._K.order())
        if isinstance(self, GL) and q > 2:
            return False
        return self._n == 1 or not (self._n == 2 and q <= 3 or isinstance(self, Sp) and (self._n, q) == (4, 2))

    def is_simple(self):
        if self._n == 1:
            return super().is_simple()
        return self.is_perfect() and self.center().order() == 1

    def exponent(self):
        """The least e > 0 with g^e = 1 for all g, from n and q.

        EXAMPLES::

            sage: SL(2,3).exponent(), GL(2,3).exponent(), Sp(4,3).exponent()
            (12, 24, 360)
        """
        from math import lcm
        from sage_all import Integer
        q, n, p = int(self._K.order()), self._n, int(self._K.characteristic())
        _admit("Group exponent", n * n * q.bit_length())
        # Elements of order prime to p lie in maximal tori: products of the groups of
        # orders q^i - 1, for Sp also q^i + 1 (Malle and Testerman, Linear Algebraic
        # Groups and Finite Groups of Lie Type, 2011, ch. 25).  In SL the torus of
        # degree n has norm 1.  A unipotent block of size n has the least order p^k >= n.
        if isinstance(self, Sp):
            e = lcm(*[q ** (2 * i) - 1 if q % 2 == 0 else lcm(q ** i - 1, q ** i + 1) for i in range(1, n // 2 + 1)])
        elif isinstance(self, SL):
            e = lcm((q ** n - 1) // (q - 1), *[q ** i - 1 for i in range(1, n)])
        else:
            e = lcm(*[q ** i - 1 for i in range(1, n + 1)])
        block = 1
        while block < n:
            block *= p
        return Integer(e * block)

    def is_abelian(self):
        # GL and SL contain all transvections, Sp(n) contains SL(2): these do
        # not commute as soon as n > 1.
        return self._n == 1

    is_commutative = is_abelian


class GL(_ClassicalGroup):
    """General linear group over a finite field.

    EXAMPLES::

        sage: GL(2,3).order(), GL(2,3).gens()[0].order()
        (48, 2)
    """
    _name = "General Linear"

    def order(self):
        from math import prod
        from sage_all import Integer
        q, n = int(self._K.order()), self._n
        _admit("GL order", n * n * q.bit_length())
        return Integer(q**(n*(n-1)//2) * prod(q**i - 1 for i in range(1, n+1)))

    def _generator_rows(self):
        """Steinberg's two generators (Generators for simple groups, Canad.
        J. Math. 14 (1962) 277-283), as tabulated by D. E. Taylor, Pairs of
        generators for matrix groups I, The Cayley Bulletin 3 (1987) 76-85."""
        n, q = self._n, int(self._K.order())
        z = self._K.multiplicative_generator()
        if n == 1:
            return [[z], [1]]
        a = [[int(i == j) for j in range(n)] for i in range(n)]
        w = [[-int(i == j + 1) for j in range(n)] for i in range(n)]
        w[0][n - 1] = 1
        if q == 2:
            a[0][1] = 1
        else:
            a[0][0], w[0][0] = z, -1
        return [a, w]

    def _central_scalars(self):
        return int(self._K.order()) - 1

    def _check(self, a):
        if not a.is_invertible():
            raise TypeError("matrix must have nonzero determinant")

    def _random_matrix(self):
        K, n = self._K, self._n
        _admit("Random matrix", n * n * 128)
        while True:
            a = self._matrix([K.random_element() for _ in range(n * n)])
            if a.is_invertible():
                return a

    def random_element(self):
        return _MatrixGroupElement(self, self._random_matrix())


class SL(_ClassicalGroup):
    """Special linear group over a finite field.

    EXAMPLES::

        sage: SL(2,3)
        Special Linear Group of degree 2 over Finite Field of size 3
        sage: SL(2,3).order(), SL(2,3).center().order()
        (24, 2)
        sage: SL(2,3).gens()[0].matrix().det()
        1
    """
    _name = "Special Linear"

    def order(self):
        from sage_all import Integer
        return Integer(int(GL.order(self)) // (int(self._K.order()) - 1))

    def _generator_rows(self):
        """The generators of GL's reference, for SL."""
        n, q = self._n, int(self._K.order())
        if n == 1:
            return [[1]]
        a, w = GL._generator_rows(self)
        if q == 3:
            a[0][0], a[0][1], w[0][0] = 1, 1, 0
        elif q > 3:
            a[1][1] = a[0][0] ** -1
        return [a, w]

    def _central_scalars(self):
        # The scalars x with x^n = 1.
        from math import gcd
        return gcd(self._n, int(self._K.order()) - 1)

    def _check(self, a):
        if a.det() != 1:
            raise TypeError("matrix must have determinant one")

    def random_element(self):
        # Dividing the first row by the determinant maps each fibre of
        # GL -> SL to one element, all fibres having q - 1 matrices.
        a = GL._random_matrix(self)
        d, entries, n = a.det(), a.list(), self._n
        return _MatrixGroupElement(self, self._matrix([x / d for x in entries[:n]] + entries[n:]))


class Sp(_ClassicalGroup):
    """Group preserving the standard alternating form."""
    _name = "Symplectic"

    def _latex_(self):
        from sage_all import latex
        return "\\text{Sp}_{%d}(%s)" % (self._n, latex(self._K))

    def order(self):
        from math import prod
        from sage_all import Integer
        q, m = int(self._K.order()), self._n // 2
        _admit("Sp order", self._n ** 2 * q.bit_length())
        return Integer(q**(m*m) * prod(q**(2*i) - 1 for i in range(1, m+1)))

    def invariant_form(self):
        """The matrix J with g J g^T = J for every g in the group."""
        n = self._n
        return self._matrix([(1 if i < n // 2 else -1) if i + j == n - 1 else 0
                             for i in range(n) for j in range(n)])

    def _generator_rows(self):
        """Taylor's two generators (see GL), for the standard form."""
        n, q = self._n, int(self._K.order())
        if n == 2:
            return SL._generator_rows(self)
        m = n // 2
        z = self._K.multiplicative_generator()

        def rows(*columns):
            # Each row a list of (column, entry), the columns from 1.
            out = []
            for row in columns:
                r = [0] * n
                for j, e in row:
                    r[j - 1] = e
                out.append(r)
            return out

        if q == 2 and n == 4:
            return [[[1,0,1,1], [1,0,0,1], [0,1,0,1], [1,1,1,1]],
                    [[0,0,1,0], [1,0,0,0], [0,0,0,1], [0,1,0,0]]]
        a = [[(i, 1)] for i in range(1, n + 1)]
        # w permutes the basis cyclically, up to sign and the added entries.
        w = [[(m + 1, 1)]] + [[(i - 1, 1)] for i in range(2, m + 1)] \
            + [[(i + 1, 1)] for i in range(m + 1, n)] + [[(m, 1)]]
        if q == 2:
            a[0] += [(m, 1), (n, 1)]
            a[m] += [(n, 1)]
        elif q % 2:
            a[0], a[n - 1] = [(1, z)], [(n, z**-1)]
            w[0] += [(1, 1)]
            w[n - 2] += [(m, 1)]
            w[n - 1] = [(m, -1)]
        else:
            a[0], a[m - 1], a[m], a[n - 1] = [(1, z)], [(m, z)], [(m + 1, z**-1)], [(n, z**-1)]
            w[0] += [(m - 1, 1), (m, 1)]
            w[m] += [(m, 1)]
        return [rows(*a), rows(*w)]

    def _central_scalars(self):
        return 2 if int(self._K.order()) % 2 else 1

    def _check(self, a):
        J = self.invariant_form()
        if a * J * a.transpose() != J:
            raise TypeError("matrix must be symplectic with respect to the alternating form\n%s" % J)

    def random_element(self):
        """Choose successive hyperbolic pairs in their orthogonal complement."""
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
        rows = [u for u, v in pairs] + [v for u, v in reversed(pairs)]
        return _MatrixGroupElement(self, self._matrix([x for r in rows for x in r]))
