"""Sparse group algebras of finite permutation groups.

The dictionary preserves the order of construction. Display and coefficients
use image order, while the basis family follows the group's enumeration.
"""

import operator
from fractions import Fraction
from itertools import islice

from sage_permgroup import (_Generated, _Subgroup, PermutationGroup, PermutationGroupElement, SymmetricGroup,
                            AlternatingGroup, DihedralGroup, _Int, _ParentCache, _parse_cycles)
from _sage_poly import QQ, ZZ
from _sage_matrix import CC


def _RR():
    # (sage_all builds RR; imported on use so this module loads only its DEPS)
    from sage_all import RR
    return RR


_parents = _ParentCache()


def GroupAlgebra(G, R=ZZ):
    """The group algebra of G over R.

    EXAMPLES::

        sage: G = CyclicPermutationGroup(3)
        sage: B = GroupAlgebra(G, GF(3))
        sage: (B.gen() - 1)^3
        0
    """
    from _sage_ff import IntegerModRing_
    if not isinstance(G, PermutationGroup):
        raise NotImplementedError("expected a finite permutation group")
    if G._labels is not None and type(G) not in (_Generated, _Subgroup):
        # The bases of the named groups are written in the points 1..n.
        raise NotImplementedError("group algebra of a named permutation group on a domain other than 1..n")
    if R not in (ZZ, QQ, CC, _RR()) and not (isinstance(R, IntegerModRing_) and R.is_prime_field()):
        raise NotImplementedError("unsupported coefficient ring")
    # Symmetric group algebras are distinct even when the underlying
    # permutation group is equal to an explicitly generated one.
    # Equality of permutation groups also ignores fixed points (S0 == S1)
    # and the labels of the points.
    key = (G._n if isinstance(G, SymmetricGroup) else None, G._labels, G, R)
    A = _parents.get(key)
    if A is None:
        A = _Algebra(G, R)
        _parents[key] = A
    return A


def _guard(need, what):
    import _capacity
    import _memguard
    limit = _capacity.heap_figure() // 4
    if need > limit:
        raise _memguard.memory_guard(what, need, limit, "one group algebra computation")


def _generators(G):
    n = G._n
    if isinstance(G, SymmetricGroup):
        if n < 2:
            return ()
        return tuple(dict.fromkeys((G(tuple(range(1, n+1))), G((1, 2)))))
    if isinstance(G, DihedralGroup) and G.order() > 4:
        return G.gen(0), G(list(range(n, 0, -1)))
    if isinstance(G, AlternatingGroup) and n >= 5:
        return G(tuple(range(1, n + n % 2))), G((n-2, n-1, n))
    if type(G) is _Generated or isinstance(G, DihedralGroup):
        return tuple(sorted(set(G.gens())))
    return tuple(dict.fromkeys(G.gens()))


def _transversals(G):
    """Right cosets of successive point stabilizers, without listing G."""
    H = G
    factors = []
    size = 0
    for i in range(G._n):
        if H.order() == 1:
            break
        gens = [G._elt(g) for g in H._gens]
        if all(g._im[i] == i for g in gens):
            continue
        # One representative per image of i. Generators fixing i can
        # move its other images and must also participate in the search.
        reps = [G.one()]
        seen = {i}
        for h in reps:
            for g in gens:
                point = g._im[h._im[i]]
                if point not in seen:
                    seen.add(point)
                    _guard((size + len(seen))*(128 + 16*G._n), "Group basis transversals")
                    reps.append(h*g)
        factors.append(reps)
        size += len(reps)
        H = H.stabilizer(H._point(i))
    return factors


def _prime_steps(g, d):
    """(p, x) for the powers x of g, of order d, that generate its cyclic
    group in steps of prime index. Where g has cycles of different lengths,
    x is a power of order a power of p."""
    from sage_all import factor
    seen, lengths = set(), set()
    for i, j in enumerate(g._im):
        if j != i and i not in seen:
            k = 1
            seen.add(i)
            while j != i:
                seen.add(j)
                j = g._im[j]
                k += 1
            lengths.add(k)
    step = d
    for p, e in reversed(list(factor(d))):
        p = int(p)
        for _ in range(e):
            step //= p
            x = g**-step
            if len(lengths) > 1:
                m = d // step
                q = 1
                while m % p == 0:
                    m //= p
                    q *= p
                x = x**(m*pow(m, -1, q))
            yield p, x


def _abelian_keys(G, gens):
    """The elements of an abelian group given by gens, in Sage's usual
    order: the group of the earlier generators varies first,
    then each prime step of the next one. (Sage's order also depends on the
    groups listed before.)"""
    n = G._n
    orders = [int(g.order()) for g in gens]
    if G.order() <= 5000:
        _guard(int(G.order())*(128 + 16*n), "Group basis elements")
        elements = [G.one()]
        seen = {elements[0]._im}
        for g, d in zip(gens, orders):
            earlier = elements
            for p, x in _prime_steps(g, d):
                if x._im in seen:
                    continue
                reps = [min((x**j*k for k in earlier), key=lambda h: h._im) for j in range(1, p)]
                elements = elements + [r*h for r in reps for h in elements]
                seen = {h._im for h in elements}
        return elements
    from math import prod
    if prod(orders) != G.order():
        return None
    _guard(sum(orders)*(128 + 16*n), "Group basis transversals")
    return [[x**j for j in range(p)] for g, d in zip(gens, orders) for p, x in _prime_steps(g, d)]


def _basis_keys(G):
    """Iterate coset representatives, with the smallest factor varying first."""
    n = G._n
    if isinstance(G, SymmetricGroup) and n >= 5:
        # Stabilize 1, 2, ... successively. The first transversal uses
        # (1, 2) in place of the forward rotation.
        _guard(n**3 * 16, "Symmetric group basis transversals")
        factors = []
        for i in range(1, n):
            if i <= 2:
                r = G(tuple(range(i, n+1)))
                reps = [r**-j for j in range(n-i+1)]
                if i == 1:
                    reps.insert(2, G((1, 2)))
                    reps.pop()
            else:
                reps = [G(tuple(range(i, j+1))).inverse() for j in range(i, n+1)]
            factors.append(reps)
    elif isinstance(G, (SymmetricGroup, AlternatingGroup)) and n == 4:
        # Klein four, alternating, symmetric.
        v = [G([(1, i), tuple(j for j in (2, 3, 4) if j != i)])
             for i in (2, 3, 4)]
        factors = [[G.one()] + v, [G.one(), G((2, 3, 4)), G((2, 4, 3))]]
        if isinstance(G, SymmetricGroup):
            factors[0] = [G.one(), v[1], v[2], v[0]]
            factors.append([G.one(), G((3, 4))])
    elif isinstance(G, DihedralGroup) and G.order() <= 4:
        factors = [[G.one(), g] for g in _generators(G)]
    elif isinstance(G, DihedralGroup) or (isinstance(G, SymmetricGroup) and n == 3):
        from sage_all import factor
        r = G(tuple(range(1, n+1)))
        step = n
        factors = []
        primes = list(factor(n))
        _guard(sum(int(p)*int(e) for p, e in primes)*(128 + 16*n), "Group basis transversals")
        for p, e in reversed(primes):
            for _ in range(e):
                step //= int(p)
                factors.append([r**(-j*step) for j in range(p)])
        factors.append([G.one(), G([1] + list(range(n, 1, -1)))])
    elif isinstance(G, AlternatingGroup) and n == 5:
        # Stabilizers A5 > A4 > A3 > 1.
        r, s = _generators(G)
        t = G((2, 3, 4))
        factors = [[r**-i for i in range(5)], [G.one(), t, G((2, 5, 4)), t.inverse()],
                   [G.one(), s.inverse(), s]]
    else:
        gens = _generators(G)
        if len(gens) == 1:
            g = G.one()
            for _ in range(G.order()):
                yield g
                g *= gens[0]
            return
        if (n == 4 and len(gens) == 2 and G.order() == 24
                and sorted(g.order() for g in gens) == [2, 4]):
            # S4 given by an edge swap and a square rotation. Use the
            # Klein four series in the coordinates of these generators.
            a, r = sorted(gens, key=lambda g: g.order())
            b = r**2 * a * r**2
            v, t = a*b, r*a
            factors = [[G.one(), r.inverse()*v*r, v, r**2],
                       [G.one(), t.inverse(), t], [G.one(), b]]
        elif type(G) in (_Generated, _Subgroup) and gens and G.is_abelian():
            factors = _abelian_keys(G, gens)
            if factors and not isinstance(factors[0], list):
                yield from factors
                return
            if factors is None:
                factors = _transversals(G)
        else:
            factors = _transversals(G)
    if not factors:
        yield G.one()
        return
    # pyjs itertools.product materializes every word before yielding.
    # Advance the first transversal fastest and multiply in reverse order.
    indices = [0]*len(factors)
    while True:
        g = factors[-1][indices[-1]]
        for i in range(len(factors)-2, -1, -1):
            g = g*factors[i][indices[i]]
        yield g
        for i, reps in enumerate(factors):
            indices[i] += 1
            if indices[i] < len(reps):
                break
            indices[i] = 0
        else:
            return


class _Family:
    def __init__(self, algebra, generators=None):
        self._A, self._gens = algebra, generators

    def keys(self):
        if self._gens is not None:
            return list(range(len(self._gens)))
        if isinstance(self._A, _Center):
            n = int(self._A.dimension())
            _guard(n*128, "Group algebra center basis keys")
            return set(range(n))
        return self._A.group()

    def __iter__(self):
        if self._gens is not None:
            return iter(self._gens)
        keys = range(self._A.dimension()) if isinstance(self._A, _Center) else _basis_keys(self.keys())
        return (self._A.monomial(g) for g in keys)

    def __getitem__(self, g):
        if self._gens is not None:
            return self._gens[g]
        return self._A.monomial(g)

    def cardinality(self):
        return _Int(len(self._gens)) if self._gens is not None else self._A.dimension()

    __len__ = cardinality

    def _check_size(self):
        _guard(int(self.cardinality())*(512 + 32*self._A._G._n), "Group algebra basis list")

    __sagebrush_materialize__ = _check_size

    def list(self):
        self._check_size()
        return list(self)

    def __repr__(self):
        if self._gens is not None:
            return "Family " + repr(self._gens)
        if isinstance(self._A, _Center):
            self._check_size()
            return "Finite family " + repr(dict(enumerate(self)))
        return "Lazy family (Term map from %s to %s(i))_{i in %s}" % (self.keys(), self._A, self.keys())


class _Algebra:
    def __init__(self, G, R):
        self._G, self._R = G, R
        self._basis = _Family(self)
        self._center = None
        self._classes = None

    def _element(self, d):
        return _GroupElement(self, d)

    def __repr__(self):
        if isinstance(self._G, SymmetricGroup):
            return "Symmetric group algebra of order %s over %s" % (self._G.degree(), self._R)
        return "Algebra of %s over %s" % (self._G, self._R)

    def base_ring(self):
        return self._R

    def group(self):
        return self._G

    def dimension(self):
        return self._G.order()

    rank = dimension

    def cardinality(self):
        if self._R in (ZZ, QQ, _RR(), CC):
            from sage_all import infinity
            return infinity
        q, d = int(self._R.order()), int(self.dimension())
        _guard(d*q.bit_length()//8, "Group algebra cardinality")
        return _Int(q**d)

    def is_commutative(self):
        return self._G.is_abelian()

    def basis(self):
        return self._basis

    def one_basis(self):
        return self._G.one()

    def one(self):
        return self.monomial(self.one_basis())

    def zero(self):
        return self._element({})

    def gens(self):
        return tuple(self.monomial(g) for g in _generators(self._G))

    def gen(self, i=0):
        return self.gens()[i]

    def ngens(self):
        return _Int(len(self.gens()))

    def algebra_generators(self):
        gens = self.gens()
        if isinstance(self._G, SymmetricGroup) and gens:
            gens = gens[-1], gens[0]
        return _Family(self, gens)

    def an_element(self):
        g = self.one_basis()
        gens = _generators(self._G)
        for h in gens:
            g *= h
        G = self._G
        if isinstance(G, (SymmetricGroup, AlternatingGroup)) and G._n >= 5:
            r = gens[0]
            third = gens[1] if isinstance(G, SymmetricGroup) else r**-2
            keys = [G.one(), r.inverse(), third]
        else:
            keys = islice(_basis_keys(G), 3)
        return self.sum_of_terms([(g, self._R(1))] + [(h, self._R(i+1)) for i, h in enumerate(keys)])

    def _key(self, x):
        if not isinstance(x, PermutationGroupElement):
            raise TypeError("expected a group element as basis key")
        return self._permutation(x)

    def _permutation(self, x):
        if isinstance(x, PermutationGroupElement):
            if x.parent() is self._G:
                return x
        elif isinstance(x, (list, tuple)) and x:
            if isinstance(x[0], list):
                raise TypeError("use tuples for cycles")
            if isinstance(x, list) and not isinstance(x[0], tuple) and len(x) > self._G._n:
                raise TypeError("too many permutation images")
        try:
            if isinstance(x, str) and self._G._labels is None:
                # Check singleton cycles before the permutation constructor
                # trims trailing fixed points or allocates an image vector.
                x = _parse_cycles(x)
                if any(i > self._G._n for cycle in x for i in cycle):
                    raise ValueError("cycle outside the group domain")
            return self._G(x)
        except (AssertionError, ValueError, TypeError) as e:
            raise TypeError("invalid group algebra basis key") from e

    def _scalar(self, x):
        R = self._R
        if isinstance(x, int) or (isinstance(x, Fraction) and R in (QQ, _RR(), CC)):
            return R(x)
        if (isinstance(x, float) and R in (_RR(), CC)) or (isinstance(x, complex) and R is CC):
            return R(x)
        if hasattr(x, "parent") and x.parent() == R:
            return R(x)
        raise TypeError("no scalar coercion to %s" % R)

    def __call__(self, x=0):
        if isinstance(x, _Element):
            A = x.parent()
            if self is A:
                return x
            if isinstance(A, _Center):
                return self(x.lift())
            if not A.group().is_subgroup(self._G):
                raise TypeError("incompatible groups")
            self._scalar(A.base_ring()(1))
            return self.sum_of_terms((g, self._R(c)) for g, c in x)
        if isinstance(x, (PermutationGroupElement, list, tuple, str)):
            if (isinstance(self._G, SymmetricGroup) and isinstance(x, PermutationGroupElement)
                    and len(x._im) > self._G._n and x.parent() is not None
                    and not x.parent().is_subgroup(self._G)):
                raise AssertionError("permutation domain exceeds the group domain")
            return self.monomial(self._permutation(x))
        if x is None or isinstance(x, dict) and not x:
            return self.one()
        try:
            return self.term(self.one_basis(), self._scalar(x))
        except TypeError:
            # Some foreign zeros convert explicitly even without a
            # canonical coercion. Otherwise zero denotes the empty
            # permutation (e.g. QQ(0) over a prime field).
            from _sage_ff import IntegerMod
            if not x and isinstance(x, (float, Fraction, complex, IntegerMod)):
                if ((self._R is ZZ and not isinstance(x, complex))
                        or (self._R is QQ and isinstance(x, float))
                        or (self._R is _RR() and isinstance(x, complex))):
                    return self.zero()
                return self.one()
            raise

    def term(self, g, c=None):
        # Explicit term builders preserve the supplied coefficients.
        # Scalar arithmetic and coefficient maps convert at their boundary.
        g = self._key(g)
        if c is None:
            c = self._R(1)
        return self._element({g: c} if c else {})

    def monomial(self, g):
        return self.term(g)

    def sum_of_terms(self, terms):
        d = {}
        for g, c in terms:
            g = self._key(g)
            d[g] = d[g]+c if g in d else c
        return self._element({g: c for g, c in d.items() if c})

    def sum_of_monomials(self, keys):
        return self.sum_of_terms((g, self._R(1)) for g in keys)

    def _from_dict(self, d):
        return self.sum_of_terms(d.items())

    def product_on_basis(self, g, h):
        return self.monomial(self._key(g)*self._key(h))

    def center(self):
        if self._center is None:
            self._center = _Center(self)
        return self._center

    def center_basis(self):
        if self._classes is None:
            self._classes = tuple(self.sum_of_monomials(c) for c in _classes(self._G))
        return self._classes


class _Support:
    def __init__(self, data):
        self._data = data

    def __repr__(self):
        return "SupportView(%r)" % self._data

    def __iter__(self):
        return iter(self._data)

    def __len__(self):
        return len(self._data)

    def __getitem__(self, i):
        return list(self)[i]


class _Element:
    def __init__(self, A, data):
        self._A, self._data = A, data

    def parent(self):
        return self._A

    def __repr__(self):
        terms = []
        for g in sorted(self._data):
            value = self._data[g]
            c = str(value)
            label = "B[%s]" % g if isinstance(self._A, _Center) else str(g)
            if " + " in c or " - " in c or (isinstance(value, complex) and "e-" in c):
                negative = c.startswith("-")
                if negative:
                    c = str(-value)
                c = ("-(" if negative else "(") + c.replace(" ", "") + ")"
            if c.startswith("-"):
                terms.append(" - " if terms else "-")
                c = c[1:]
            elif terms:
                terms.append(" + ")
            terms.append(label if c == "1" else c + "*" + label)
        return "".join(terms) or "0"

    def __iter__(self):
        return iter(self._data.items())

    def __bool__(self):
        return bool(self._data)

    def is_zero(self):
        return not self

    def is_one(self):
        return self == self._A.one()

    def __getitem__(self, g):
        return self._data.get(g, self._A.base_ring()(0))

    def coefficient(self, g):
        try:
            if isinstance(self._A, _Center):
                return self[self._A._key(g)]
            if g is None or isinstance(g, int) and g in (0, 1):
                g = self._A.one_basis()
            return self[self._A._permutation(g)]
        except TypeError as e:
            raise AssertionError("invalid basis key") from e

    def coefficients(self, sort=True):
        return [self._data[g] for g in sorted(self._data)] if sort else list(self._data.values())

    def monomial_coefficients(self, copy=True):
        return self._data.copy() if copy else self._data

    def support(self):
        return _Support(self._data)

    def terms(self):
        return [self._A.term(g, c) for g, c in self]

    def monomials(self):
        return [self._A.monomial(g) for g in self._data]

    def leading_term(self):
        g = max(self._data)
        return self._A.term(g, self[g])

    def trailing_term(self):
        g = min(self._data)
        return self._A.term(g, self[g])

    def map_coefficients(self, f):
        R = self._A.base_ring()
        return self._A.sum_of_terms((g, R(f(c))) for g, c in self)

    def _pair(self, other):
        # Explicit construction also accepts cycle syntax and empty
        # permutations. Arithmetic uses only canonical coercions.
        if isinstance(other, PermutationGroupElement):
            if isinstance(self._A, _Center):
                return self.lift()._pair(other)
            H = other.parent()
            if H is not None and H is not self._A.group() and not H.is_subgroup(self._A.group()):
                raise TypeError("no canonical coercion from this permutation group")
            return self, self._A.monomial(other)
        if not isinstance(other, _Element):
            if isinstance(self._A, _Center):
                return self, self._A(other)
            return self, self._A.term(self._A.one_basis(), self._A._scalar(other))
        if self._A is other._A:
            return self, other
        if isinstance(self._A, _Center):
            if isinstance(other._A, _Center):
                raise TypeError("incompatible centers")
            return self.lift()._pair(other)
        try:
            return self, self._A(other)
        except TypeError:
            return other._A(self), other

    def __eq__(self, other):
        try:
            a, b = self._pair(other)
        except TypeError:
            return False
        return a._data == b._data

    def __neg__(self):
        return self._A._element({g: -c for g, c in self})

    def __add__(self, other):
        a, b = self._pair(other)
        d = a._data.copy()
        for g, c in b:
            d[g] = d[g]+c if g in d else c
            if not d[g]:
                del d[g]
        return a._A._element(d)

    def __radd__(self, other):
        a, b = self._pair(other)
        return b + a

    def __sub__(self, other):
        a, b = self._pair(other)
        return a + (-b)

    def __rsub__(self, other):
        a, b = self._pair(other)
        return b + (-a)

    def __mul__(self, other):
        a, b = self._pair(other)
        return a._product(b)

    def __rmul__(self, other):
        a, b = self._pair(other)
        return b._product(a)

    def _product(self, other):
        A = self._A
        if isinstance(A, _Center):
            return A.retract(self.lift() * other.lift())
        # Both factors have the same domain. Accumulate on image tuples,
        # avoiding a permutation allocation and normalization per pair.
        R = A.base_ring()
        prime_field = R not in (ZZ, QQ, _RR(), CC)
        right = [(h._im, c) for h, c in other]
        d = {}
        for g, a in self:
            for h, b in right:
                k = tuple([h[i] for i in g._im])
                v = a*b
                # Explicit terms retain their supplied coefficients. Apply
                # the product to the field basis before accumulating. A sign
                # acts directly even when its parent does not coerce to R.
                if prime_field and (not hasattr(v, "parent") or v.parent() is not R):
                    v = A._scalar(1 if v == 1 else -1 if v == -1 else v)
                d[k] = d[k]+v if k in d else v
        return A._element({A._G._elt(k): v for k, v in d.items() if v})

    def __pow__(self, n):
        n = operator.index(n)
        if n < 0:
            return self.inverse()**(-n)
        if not n:
            return self._A.one()
        x, y = self, None
        while n:
            if n & 1:
                # Multiply the new power on the left. The support view
                # records the order in which convolution encounters keys.
                y = x if y is None else x*y
            n >>= 1
            if n:
                x = x*x
        return y

    def __truediv__(self, c):
        A = self._A
        if isinstance(c, (_Element, PermutationGroupElement)):
            raise TypeError("division requires a scalar")
        # Division can reduce a rational modulo p when its denominator
        # is invertible. This is not an implicit QQ -> GF(p) coercion.
        R = A.base_ring()
        if R is ZZ and isinstance(c, Fraction):
            # A rational divisor acts coefficient-wise in QQ, even
            # when the resulting coefficients are not integral.
            return A.sum_of_terms((g, QQ(x)/c) for g, x in self)
        c = R(c) if isinstance(c, Fraction) and R not in (ZZ, QQ, _RR(), CC) else A._scalar(c)
        if not c:
            raise ZeroDivisionError("division by zero")
        if A.base_ring() is ZZ:
            if any(x % c for x in self._data.values()):
                raise ValueError("nonintegral quotient")
            return self.map_coefficients(lambda x: x//c)
        return self.map_coefficients(lambda x: x/c)

    def inverse(self):
        A = self._A
        if not self:
            raise ValueError("zero is not a unit")
        if isinstance(A, _Center):
            return A.retract(self.lift().inverse())
        R = A.base_ring()
        if len(self._data) == 1:
            g, c = next(iter(self))
            # Division can leave a QQ coefficient in ZZ[G]. A scalar
            # only needs an integral reciprocal. Other terms must also
            # have integral input coefficients, as in the matrix solve.
            if R is ZZ and isinstance(c, Fraction):
                if g.is_one():
                    if abs(c.numerator) != 1:
                        raise ValueError("nonintegral inverse")
                    return A(ZZ(1/c))
                c = ZZ(c)
            return A.monomial(g.inverse()) / c
        # A unit supported on H has its inverse in R[H]: project the
        # equation a*x=1 onto H along the other right cosets.
        from sage_all import matrix, vector
        H = PermutationGroup(list(self._data), domain=A.group().domain())
        n = int(H.order())
        # Embed finite binary floats exactly in QQ. For complex inputs
        # solve the equivalent two real block equations before rounding.
        m = 2*n if R is CC else n
        _guard(m*m*128, "Group algebra inversion matrix")
        # Solve in the ambient basis order when its traversal fits
        # within the quadratic work of even writing down the matrix.
        # Never enumerate a huge ambient group for a small support.
        if A.dimension() == n:
            keys = list(_basis_keys(A._G))
        else:
            keys = [A._G._elt(g._im) for g in _basis_keys(H)]
            if A.dimension() <= 2*n*n:
                support = set(keys)
                keys = [g for g in _basis_keys(A._G) if g in support]
        index = {g: i for i, g in enumerate(keys)}
        rows = [[0]*m for _ in range(m)]
        for g, c in self:
            if R is CC:
                z = complex(c)
                c = QQ(z.real.as_integer_ratio())
                imag = QQ(z.imag.as_integer_ratio())
            elif R is _RR():
                c = _RR()(c).exact_rational()
            elif R is ZZ and isinstance(c, Fraction):
                c = ZZ(c)
            for j, h in enumerate(keys):
                i = index[g*h]
                rows[i][j] = c
                if R is CC:
                    rows[i][j+n], rows[i+n][j], rows[i+n][j+n] = -imag, imag, c
        F = QQ if R in (ZZ, _RR(), CC) else R
        rhs = [int(g.is_one()) for g in keys] + [0]*(m-n)
        sol = matrix(F, rows).solve_right(vector(F, rhs))
        if R is CC:
            sol = [CC(sol[i], sol[i+n]) for i in range(n)]
        if R is ZZ:
            if any(c != int(c) for c in sol):
                raise ValueError("nonintegral inverse")
            sol = map(int, sol)
        return A.sum_of_terms((g, R(c)) for g, c in zip(keys, sol))

    __invert__ = inverse

    def is_central(self):
        return all(self*g == g*self for g in self._A.gens())


class _GroupElement(_Element):
    def antipode(self):
        return self._A.sum_of_terms((g.inverse(), c) for g, c in self)

    def counit(self):
        return sum(self._data.values(), self._A.base_ring()(0))


def _class_order(G, orbit):
    """Order within a class, independently of the order of the classes."""
    if isinstance(G, SymmetricGroup):
        cycles = orbit[0].cycle_tuples()
        if len(cycles) == 1:
            d = len(cycles[0])
            if d == 2:
                # Traverse the pairs in alternating directions at each
                # larger endpoint, then return along the pairs through 1.
                def pair(g):
                    i, j = g.cycle_tuples()[0]
                    if G._n == 3:
                        return i == 1, j
                    if i == 1:
                        return G._n+1, -j
                    if j == 3:
                        return G._n+2, i
                    return j, i if j % 2 == 0 else -i
                return sorted(orbit, key=pair)
            if d >= G._n-1:
                def cycle(g):
                    c = g.cycle_tuples()[0]
                    return 1 in c, sorted(c), c
                return sorted(orbit, key=cycle)
    if isinstance(G, (SymmetricGroup, AlternatingGroup)) and G._n == 4:
        return orbit
    return sorted(orbit)


def _classes(G):
    """Generator conjugation orbits. Split alternating classes stay separate."""
    _guard(int(G.order())*(512 + 32*G._n), "Group algebra class sums")
    # The degree-four actions traverse each orbit by inverse generator
    # conjugation from the first cycle representative.
    four = isinstance(G, (SymmetricGroup, AlternatingGroup)) and G._n == 4
    gens = ([(g, g.inverse()) for g in _generators(G)] if four
            else [(g.inverse(), g) for g in G.gens()])
    unseen = set(_basis_keys(G))
    classes = []
    for g in sorted(unseen, key=(lambda g: g.cycle_tuples()) if four else None):
        if g not in unseen:
            continue
        unseen.remove(g)
        orbit = [g]
        for h in orbit:
            for a, b in gens:
                k = a*h*b
                if k in unseen:
                    unseen.remove(k)
                    orbit.append(k)
        classes.append(_class_order(G, orbit))
    if isinstance(G, (SymmetricGroup, AlternatingGroup)):
        def key(orbit):
            rep = min(orbit, key=lambda g: (tuple(i for i, j in enumerate(g._im) if i != j), g))
            return tuple(rep.cycle_type()), rep
        classes.sort(key=key)
    elif isinstance(G, DihedralGroup) and G.order() > 4:
        r = G.gen(0)
        rotations = {r**i: i for i in range(G._n)}
        classes.sort(key=lambda c: min(rotations[g] for g in c) if c[0] in rotations else 0)
    return classes


class _Center(_Algebra):
    def __init__(self, A):
        super().__init__(A.group(), A.base_ring())
        self._ambient = A

    def __repr__(self):
        return "Center of %s" % self._ambient

    def ambient(self):
        return self._ambient

    def dimension(self):
        if isinstance(self._G, SymmetricGroup):
            from sage_all import number_of_partitions
            return number_of_partitions(self._G._n)
        if self._G.is_abelian():
            return self._G.order()
        if isinstance(self._G, DihedralGroup):
            n = self._G._n
            return _Int(n//2 + 3 - n%2)
        return _Int(len(self._ambient.center_basis()))

    rank = dimension

    def is_commutative(self):
        return True

    one_basis = NotImplemented

    def one(self):
        return self.monomial(0)

    def _key(self, i):
        i = operator.index(i)
        if not 0 <= i < self.dimension():
            raise KeyError(i)
        return i

    def __call__(self, x=0):
        if isinstance(x, _Element):
            return x if x.parent() is self else self.retract(self._ambient(x))
        if isinstance(x, PermutationGroupElement):
            try:
                return self.retract(x)
            except ValueError as exc:
                raise TypeError("noncentral group element") from exc
        return self.term(0, self._scalar(x))

    def _element(self, d):
        return _CentralElement(self, d)

    def gens(self):
        self.basis()._check_size()
        return tuple(self.basis())

    def an_element(self):
        return self.one() + self.sum_of_terms((i, self._R(i+1)) for i in range(min(3, self.dimension())))

    def product_on_basis(self, g, h):
        return self.monomial(g)*self.monomial(h)

    def center(self):
        return self

    def center_basis(self):
        return self.gens()

    def algebra_generators(self):
        return self.basis()

    def retract(self, x):
        x = self._ambient(x)
        if x.is_one():
            return self.one()
        if not x.is_central():
            raise ValueError("element outside the center")
        d = {}
        for i, b in enumerate(self._ambient.center_basis()):
            c = x[next(iter(b._data))]
            if c:
                d[i] = c
        return _CentralElement(self, d)


class _CentralElement(_Element):
    def is_central(self):
        return True

    def lift(self):
        basis = self._A.ambient().center_basis()
        return self._A.ambient().sum_of_terms((g, c) for i, c in self for g in basis[i]._data)
