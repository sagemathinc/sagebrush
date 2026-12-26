"""Finitely generated abelian groups and finite matrix groups."""


def _admit(what, size):
    from _capacity import heap_figure
    from _memguard import memory_guard
    budget = heap_figure() // 4
    if size > budget:
        raise memory_guard(what, size, budget, "one group")


class AbelianGroup:
    """A product of cyclic factors, with order zero denoting an infinite factor."""

    def __init__(self, n, gens_orders=None, names="f"):
        from _sage_poly import ring_names
        from sage_all import _int_value
        if isinstance(n, (tuple, list)):
            if gens_orders is not None:
                raise TypeError("specify the generator orders only once")
            gens_orders, n = n, len(n)
        n = _int_value(n)
        orders = tuple(_int_value(x) for x in (gens_orders or ()))
        if n < len(orders) or any(x < 0 for x in orders):
            raise ValueError("invalid generator orders for AbelianGroup")
        _admit("AbelianGroup generators", n * 128)
        self._orders = (0,) * (n - len(orders)) + orders
        if isinstance(names, (list, tuple)) and len(names) < n:
            raise IndexError("list index out of range")  # (too few names given as a list, as Sage's)
        self._name_key = tuple(names) if isinstance(names, list) else names
        # A compact name splits into letters only if they are distinct.
        if isinstance(names, str) and len(names) == n and names.isalpha() and len(set(names)) < n:
            names = ["%s%d" % (names, i) for i in range(n)]  # (a repeated-letter prefix indexed: aa0, aa1)
        self._names = ring_names(names, n)
        if len(self._names) != n:
            raise ValueError("incorrect number of generator names")
        seen = set()
        for name in self._names:
            if name in seen:
                raise ValueError("variable name %r appears more than once" % name)
            seen.add(name)

    def __eq__(self, other):
        return (isinstance(other, AbelianGroup) and self._orders == other._orders
                and self._name_key == other._name_key)

    def __repr__(self):
        if not self._orders:
            return "Trivial Abelian group"
        return "Multiplicative Abelian group isomorphic to " + " x ".join(
            "C%d" % m if m else "Z" for m in self._orders)

    def order(self):
        from sage_all import Integer, Infinity
        from math import prod
        return Infinity if 0 in self._orders else Integer(prod(self._orders))

    cardinality = order

    def gen(self, i=0):
        if not 0 <= i < len(self._orders):
            raise IndexError("generator index out of range")
        return _AbelianElement(self, {i: 1})

    def gens(self):
        return tuple(self.gen(i) for i in range(len(self._orders)))

    def one(self):
        return _AbelianElement(self, {})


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

    def __repr__(self):
        return "*".join(self._group._names[i] + ("" if e == 1 else "^%d" % e)
                        for i, e in sorted(self._exponents.items())) or "1"

    def __eq__(self, other):
        return (isinstance(other, _AbelianElement) and self._group == other._group
                and self._exponents == other._exponents)

    def __mul__(self, other):
        if not isinstance(other, _AbelianElement) or other._group != self._group:
            return NotImplemented
        exps = dict(self._exponents)
        for i, e in other._exponents.items():
            exps[i] = exps.get(i, 0) + e
        return _AbelianElement(self._group, exps)

    def __pow__(self, n):
        from sage_all import _int_value
        n = _int_value(n)
        return _AbelianElement(self._group, {i: n * e for i, e in self._exponents.items()})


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
        # rewritten from public sources: Holt, Eick and O'Brien, ch. 4, Sage 10.10 printed answers.
        from sage_permgroup import PermutationGroup, PermutationGroupElement
        # The orbit union of a basis is faithful. Row vectors act on
        # the right, so products have the permutation convention too.
        n, zero = self._n, self._K(0)

        def act(v, g):
            return tuple(sum((v[i] * g[i, j] for i in range(n)), zero) for j in range(n))

        def charge(count):
            _admit("MatrixGroup action", count * (256 + 128*n + 80*len(self._gens)))

        charge(n)
        basis = [tuple(self._K(int(i == j)) for j in range(n)) for i in range(n)]
        vectors = set(basis)
        todo = list(basis)
        while todo:
            v = todo.pop()
            for g in self._gens:
                w = act(v, g)
                if w not in vectors:
                    charge(len(vectors) + 1)
                    vectors.add(w)
                    todo.append(w)
        points = sorted(vectors, key=lambda v: tuple(map(str, v)))
        index = {v: i for i, v in enumerate(points)}
        generators = [PermutationGroupElement._make([index[act(v, g)] for v in points])
                      for g in self._gens]
        group = PermutationGroup(generators, domain=range(1, len(points)+1))
        reps = group.conjugacy_classes_representatives()
        _admit("MatrixGroup conjugacy classes", len(reps) * (512 + 128*n*n))
        return tuple(_MatrixGroupElement(self, self._matrix(
            [a for v in basis for a in points[r._im[index[v]]]])) for r in reps)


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
