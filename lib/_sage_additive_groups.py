"""Additive finitely generated abelian groups: AdditiveAbelianGroup, its submodules and their elements."""

import operator as _operator

from _sage_groups import _admit, _invariant_factors, _Lattice, _position, _random_integer, _watched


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
            if hasattr(x, "parent") and not hasattr(x, "dot_product"):
                raise TypeError("a scalar")  # (it may iterate over its coefficients)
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
