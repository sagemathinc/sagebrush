"""Magma's group, ring and vector space constructors, loaded on first use."""

import _magma as _m
from _magma import (Degree, GF, Generator, Integers, IsSubfield, MRange, MSeq, MagmaError,
                    MinimalPolynomial, Zero, _MExtMap, _MFFVec, _MFFVecSpace,
                    _MFinField, _MPolyRingZQ, _MSubspace, _QQ, _ZZ, _bad_types, _coerce,
                    _collect_refusal, _eq, _ff_refuse, _ffm_new, _ffsub, _fun_poly_bits, _groups,
                    _MMRefusal, _heap_admit, _int, _is_ff, _is_perm_group, _math, _mul, _multi, _num, _sa, _sfrac, _smat, _sp,
                    _vspace_admit)


def AbelianGroup(orders):
    """A direct sum of cyclic groups, in the order of the given generators."""
    if isinstance(orders, MRange) and orders.size() > _m._COLLECT_MAX:
        raise _collect_refusal()
    if not isinstance(orders, (MSeq, MRange)) or not all(map(_int, orders)):
        raise MagmaError("AbelianGroup other than of a sequence of integers is not supported yet")
    return _AbGroup(map(abs, orders), presented=True)


class _AbElt:
    """Coordinates on the cyclic summands of a finite abelian group."""

    def __init__(self, A, coords):
        self.A = A
        self.v = tuple(x % d if d else x for x, d in zip(coords, A.invs))

    def parent(self):
        return self.A

    def _lift(self):
        return _ab_combination(self.A.ambient, self.v, [y.v for y in self.A.images])

    def _key(self):
        # An element and its images under subgroup inclusions have one key.
        x = self
        while hasattr(x.A, "ambient"):
            x = x._lift()
        return x.A, x.v

    def __eq__(self, y):
        if not isinstance(y, _AbElt):
            return False
        return self.v == y.v if self.A is y.A else self._key() == y._key()

    def __hash__(self):
        return hash(self._key())

    def __repr__(self):
        self.A.show()
        out = ""
        for i, x in enumerate(self.v, 1):
            if x:
                sign = (" - " if x < 0 else " + ") if out else "-" if x < 0 else ""
                out += sign + ("%d*" % abs(x) if abs(x) > 1 else "") + self.A._gen_name(i)
        return out or "0"

    def __add__(self, y):
        x = self
        if y.A is not x.A:
            A, _ = x.A._common_ambient(y.A)
            if A is None:
                raise _incompatible_types("+", self, y, None)
            x, y = A._element(x), A._element(y)
        return _AbElt(x.A, [c + t for c, t in zip(x.v, y.v)])

    def __neg__(self):
        return self * -1

    def __sub__(self, y):
        return self + (-y)

    def __mul__(self, k):
        return _AbElt(self.A, [x * k for x in self.v])

    __rmul__ = __mul__


def _ab_combination(B, cs, rows):
    return _AbElt(B, [sum(x * row[j] for x, row in zip(cs, rows)) for j in range(len(B.invs))])


def _abelian_hom(A, B, images, pos, given=True):
    if given:
        A.show("hom< ... >")
    if len(images) != len(A.invs) or 0 in A.invs or 0 in B.invs:
        return _m._unsupported("hom", pos)
    if len(images) * len(B.invs) > _m._COLLECT_MAX:
        raise _collect_refusal()
    if not all(isinstance(y, _AbElt) and y.A is B and not any((y * d).v) for d, y in zip(A.invs, images)):
        return _m._unsupported("hom", pos)
    rows = [y.v for y in images]
    f = _m._MNaturalMap(A, B, rule=lambda x: _ab_combination(B, x.v, rows))
    f.ends = lambda: _abelian_kernel(A, B, rows), lambda: _chosen(B, images)
    return f


def _chosen(A, gens):
    """The subgroup of A that gens generate, on generators of Magma's choice."""
    H = _m._first(_abelian_constructor("sub", A, list(gens), None, whole=False))
    H.known = H._magma_card() <= 2
    return H


def _abelian_kernel(A, B, rows):
    """The x with x*R = 0 modulo B's orders: the relations between R's rows and the multiples that are 0 in B."""
    k, n = len(rows), len(B.invs)
    if not k or not n:
        return _chosen(A, [A._gen(i) for i in range(1, k + 1)])
    _heap_admit(32 * (n + k) ** 2, "the kernel of a homomorphism of abelian groups")
    _smat._shape(n + k, n + k)
    _, U, _ = _smat._smith_uv([list(r) for r in rows] + [[d if i == j else 0 for j in range(n)] for i, d in enumerate(B.invs)], n)
    return _chosen(A, [_AbElt(A, [int(c) for c in r[:k]]) for r in U._rows[n:]])


def _abelian_constructor(kind, A, gens, pos, whole=True):
    if len(gens) == 1 and isinstance(gens[0], _AbGroup):
        H = gens[0]
        gens = [A._element(H._gen(i)) for i in range(1, len(H.invs) + 1)] if 0 not in H.invs else [None]
    # (a sequence of integers is an element, by its coordinates)
    gens = [A._magma_coerce(x) if isinstance(x, MSeq) and x and len(x) == len(A.invs) and all(map(_int, x)) else x for x in gens]
    if len(gens) == 1 and isinstance(gens[0], MSeq):
        gens = gens[0]
    gens = [A._element(x) if isinstance(x, _AbElt) else None for x in gens]  # (an element of a group above or below in A)
    if None in gens:
        return _m._unsupported(kind, pos)
    n, k = len(A.invs), len(gens)
    if kind == "sub" and whole and n and {tuple(int(i == j) for j in range(n)) for i in range(n)} <= {x.v for x in gens}:
        return _multi([A, _m._MNaturalMap(A, A, rule=lambda x: x)])  # (A itself, as Magma's)
    if n == 1 and A.known:
        return _cyclic_constructor(kind, A, _math.gcd(A.invs[0], *(x.v[0] for x in gens)), pos)
    if kind == "sub":
        gens = [x for i, x in enumerate(gens) if any(x.v) and x not in gens[:i]] if k <= 100 else gens
        k = len(gens)
    # (a subgroup lies in the summands that its generators have coordinates in)
    support = [j for j in range(n) if kind == "quo" or any(x.v[j] for x in gens)]
    n = len(support)
    _heap_admit(32 * (n + k) ** 2, "%s< ... > of an abelian group" % kind)  # (the transformations U and V)
    # Smith form D = U R V. Rows of R present the quotient, so x maps
    # to x V modulo D. The last k rows of U give all dependencies among
    # the original and added relations, hence a presentation of the subgroup.
    _smat._shape(n + k, n + k)
    rows = [[A.invs[i] if i == j else 0 for j in support] for i in support]
    D, U, V = _smat._smith_uv(rows + [[x.v[j] for j in support] for x in gens], n)
    if kind == "sub":
        diagonal, change = D._rows, V._rows
        D, _, V = _smat._smith_uv([r[n:] for r in U._rows[n:]], k)
        if k == 1:
            V = V * V  # ([[1]], not [[-1]]: one generator stays as given)
    ds = [int(r[i]) for i, r in enumerate(D._rows[:V.ncols()])]
    keep = [i for i, d in enumerate(ds) if d > 1]
    B = _AbGroup(ds)
    # (one element of order 2, or none: there is nothing to choose)
    B.known = B._magma_card() <= 2
    transform = [[int(r[i]) for i in keep] for r in V._rows]
    if kind == "sub":
        inverse = V.inverse()._rows if keep else []
        # To test x in B and recover its coordinates, solve t R = x.
        # First solve s D = x V, then t = s U. Its final k entries
        # multiply the supplied generators, before their basis change.
        def from_ambient(x):
            s, v = [], [x.v[j] for j in support]
            if any(x.v) and not any(v) or sum(map(bool, x.v)) != sum(map(bool, v)):
                return None
            for j in range(n):
                c = sum(a * int(r[j]) for a, r in zip(v, change))
                d = int(diagonal[j][j])
                if c % d:
                    return None
                s.append(c // d)
            t = [sum(c * int(r[j]) for c, r in zip(s, U._rows)) for j in range(n, n + k)]
            return _ab_combination(B, t, transform)

        B.ambient, B.from_ambient = A, from_ambient
        vectors = [x.v for x in gens]
        B.images = [_ab_combination(A, [int(c) for c in inverse[i]], vectors) for i in keep]
        f = _abelian_hom(B, A, B.images, pos, given=False)
    else:
        f = _m._MNaturalMap(A, B, rule=lambda x: _ab_combination(B, x.v, transform))
        f.ends = lambda: _chosen(A, gens), lambda: B
    return _multi([B, f])


def _cyclic_constructor(kind, A, d, pos):
    """sub or quo of the cyclic group A by the multiples of d, a divisor of its order: their generators are d*A.1 and
    the image of A.1, as Magma's."""
    n = A.invs[0]
    if kind == "quo":
        Q = _AbGroup([d])
        f = _m._MNaturalMap(A, Q, rule=lambda x: _AbElt(Q, x.v if d > 1 else ()))
        f.ends = lambda: _cyclic_constructor("sub", A, d, pos)[0], lambda: Q
        return _multi([Q, f])
    H = _AbGroup([n // d])
    H.ambient, H.images = A, [_AbElt(A, [d])] if d < n else []
    H.from_ambient = lambda x: None if x.v[0] % d else _AbElt(H, [x.v[0] // d] if d < n else ())
    return _multi([H, _abelian_hom(H, A, H.images, pos, given=False)])


def _invariants(orders):
    """The orders d_1 | d_2 | ... of the same direct sum, 0 for Z last."""
    ds = sorted(d for d in orders if d)
    if any(b % a for a, b in zip(ds, ds[1:])):
        if len(ds) > 1000:
            raise MagmaError("printing an abelian group on more than 1000 generators of these orders is not supported yet")
        for i in range(len(ds)):
            for j in range(i + 1, len(ds)):
                g = _math.gcd(ds[i], ds[j])
                ds[i], ds[j] = g, ds[i] // g * ds[j]
    return [d for d in ds if d > 1] + [0 for d in orders if not d]


def abelian_question(name, A):
    """What IsCyclic, Exponent, ... say of an abelian group, from its invariants d_1 | d_2 | ..., 0 for an infinite
    cyclic factor (Magma 2.18-5, 20 groups)."""
    if name.startswith("Rep"):
        return A._magma_coerce(0)
    d = _invariants(A.invs)
    last = d[-1] if d else 1  # (the exponent, 0 for none)
    if name == "Exponent":
        return last
    if name == "IsCyclic":
        return len(d) <= 1
    if name == "IsTrivial" or name == "IsPerfect":
        return not d
    if name == "IsElementaryAbelian":
        return last == 1 or last > 1 and bool(_sa.is_prime(last))
    if name == "IsSimple":
        return len(d) == 1 and last > 1 and bool(_sa.is_prime(last))
    if name == "FactoredOrder":
        if not last:
            raise MagmaError("This group has no finite order to factor", "'FactoredOrder'")
        return _m.Factorization(_math.prod(d))
    return True  # (nilpotent, soluble)


class _AbGroupKey:
    """Use subgroup equality for set keys. Inclusion paths still need
    the identity of each group, even for two equal subgroups."""

    def __init__(self, group):
        self.group = group

    def __hash__(self):
        root = self.group
        while hasattr(root, "ambient"):
            root = root.ambient
        return hash((root, 0 in self.group.invs or self.group._magma_card()))

    def __eq__(self, other):
        return isinstance(other, _AbGroupKey) and _eq(self.group, other.group)


class _AbGroup:
    _magma_block = True  # printed on a line of its own after other values
    known = True  # whether the generators are Magma's (_abelian_constructor)

    def show(self, where=None):
        """Before anything that shows this group's generators, or coordinates on them. For a subgroup or a quotient Magma
        chooses them by no rule it documents: sub< A | A.1+A.2 > of AbelianGroup([4,6]) has H.1 = 3*A.1 + A.2."""
        if not self.known:
            raise _MMRefusal("the generators that Magma chooses for this subgroup or quotient of an abelian group, and so coordinates "
                             "in it, are not supported yet: orders, membership, equality and the maps are", where)

    def __iter__(self):
        """The elements, the first generator's multiples first: Magma's order when each order divides the next."""
        import itertools
        if 0 in self.invs:
            raise MagmaError("The group is infinite, no loop runs through all its elements", "for", True)
        for v in itertools.product(*(range(d) for d in reversed(self.invs))):
            yield _AbElt(self, v[::-1])

    def size(self):
        return self._magma_card()

    def __init__(self, invs, presented=False):
        # Keep the presentation of AbelianGroup([m,n,...]). Sorting it
        # would change the meaning of A.i. Other callers give invariants.
        self.invs = list(invs) if presented else sorted(d for d in invs if d > 1) + [0 for d in invs if d == 0]
        self.names = ()

    def _magma_names(self, names):
        if len(names) > len(self.invs):
            raise MagmaError("extra abelian group generator names are not supported yet")
        self.show("'AssignNames'")
        self.names = self.names or names  # (E<e,f> := C keeps C's own, as Magma's)

    def _gen_name(self, i):
        if i <= len(self.names):
            return self.names[i - 1]
        if _m._in_magma_function():
            raise MagmaError("printing in a function an abelian group without generator names, or its elements, is not supported yet")
        return "%s.%d" % (_m._global_name(self) or "$", i)

    def _magma_gen(self, i):
        self.show("'.'")
        return self._gen(i)

    def _gen(self, i):
        if not _int(i) or not 1 <= i <= len(self.invs):
            raise MagmaError("this abelian group generator is not supported yet", "'.'")
        return _AbElt(self, [int(j == i) for j in range(1, len(self.invs) + 1)])

    def _common_ambient(self, other):
        # The first shared ancestor, and the path back down to self.
        path = {}
        A = self
        while A is not other and hasattr(A, "ambient"):
            path[A.ambient] = A
            A = A.ambient
        while other is not self and other not in path:
            if not hasattr(other, "ambient"):
                return None, {}
            other = other.ambient
        return other, path

    def _element(self, x):
        if not isinstance(x, _AbElt):
            return None
        if x.A is self:
            return x
        common, path = self._common_ambient(x.A)
        if common is None:
            return None
        while x.A is not common:
            x = x._lift()
        while x.A is not self:
            x = path[x.A].from_ambient(x)
            if x is None:
                return None
        return x

    def _magma_contains(self, x):
        if not isinstance(x, _AbElt):
            raise MagmaError("Bad argument types", "'in'")
        if self._common_ambient(x.A)[0] is None:
            raise MagmaError("Could not find a covering group", "'in'")
        return self._element(x) is not None

    def _magma_coerce(self, x):
        y = self._element(x)
        if y is not None:
            return y
        if True:
            if x != 0 if _int(x) else isinstance(x, MSeq):
                self.show("'!'")
            if _int(x) and (x == 0 or len(self.invs) == 1):
                return _AbElt(self, [x] * len(self.invs))
            if isinstance(x, MSeq) and len(x) == len(self.invs) and all(_int(c) for c in x):
                return _AbElt(self, x)
        if isinstance(x, _AbElt):
            apart = self._common_ambient(x.A)[0] is None
            raise MagmaError("Could not find a covering module" if apart else "Result is not in the given structure", "'!'", True)
        raise MagmaError("this coercion into an abelian group is not supported yet")

    def _magma_card(self):
        if 0 in self.invs:
            raise MagmaError("the order of an infinite abelian group, Infinity, is not supported yet", None, True)
        n = 1
        for d in self.invs:
            n *= d
        return n

    def __repr__(self):
        if not self.invs:
            return "Abelian Group of order 1"
        self.show()
        one = all(d == 1 for d in self.invs)
        above = ""
        if hasattr(self, "ambient"):
            name = _m._global_name(self.ambient)
            above = " in supergroup%s:" % (" " + name if name else "")
        lines = ["Abelian Group of order 1" if one else "Abelian Group isomorphic to " + " + ".join("Z/%d" % d if d else "Z" for d in _invariants(self.invs)),
                 "Defined on %d generator%s%s" % (len(self.invs), "s" if len(self.invs) > 1 else "", above if any(self.invs) else above + " (free)")]
        if above:
            lines += ["    %s = %r" % (self._gen_name(i), y) for i, y in enumerate(self.images, 1)]
        if any(self.invs):
            lines.append("Relations:")
        lines += ["    %s%s = 0" % ("%d*" % d if d > 1 else "", self._gen_name(i + 1)) for i, d in enumerate(self.invs) if d]
        return "\n".join(lines)


def _qq_polynomials(R):
    return isinstance(R, _MPolyRingZQ) and R.base_ring() is _sp.QQ


class _MPolyQuotient(_sfrac.QuotientRing_):
    """Use the existing univariate quotient for reduction and arithmetic."""

    # (two rings made apart are two, as Magma's, though of one modulus)
    __eq__, __hash__ = object.__eq__, object.__hash__

    def __init__(self, R, f):
        self._R, self._f, self._name = R, f, "$.1"
        self._display = _MPolyRingZQ(R.base_ring(), self._name)

    def _magma_names(self, names):
        if len(names) != 1:
            raise MagmaError("multiple names for a polynomial quotient are not supported yet")
        self._name = names[0]
        self._display._shown = self._name

    def __repr__(self):
        return ("Univariate Quotient Polynomial Algebra in %s over Rational Field\nwith modulus %s"
                % (self._name, self._display(self._f.list())))

    def _magma_contains(self, x):
        if isinstance(x, _sfrac.QuotientElement) and x.parent() is not self:
            raise MagmaError("Arguments have no covering structure", "'in'")
        if not _num(x) and not isinstance(x, _sfrac.QuotientElement):
            raise MagmaError("Bad argument types", "'in'")
        return True

    def _magma_coerce(self, x):
        if isinstance(x, _sfrac.QuotientElement) and x.parent() is self:
            return x
        if isinstance(x, MSeq) and len(x) <= self._f.degree() and all(_num(c) for c in x):
            return self(self._R(list(x)))
        if _num(x) or isinstance(x, _sp.Polynomial) and x.parent() is self._R:
            return self(x)
        raise MagmaError("this coercion into a polynomial quotient is not supported yet")


def quotient_operand(op, a, b, pos):
    """The operands of op, one of them an element of a polynomial quotient, both in it; Magma's error for all others."""
    R = (a if isinstance(a, _sfrac.QuotientElement) else b).parent()
    if not all(_num(x) or isinstance(x, _sfrac.QuotientElement) for x in (a, b)):
        if op == "/" and isinstance(a, _sp.Polynomial):
            raise _incompatible_types(op, a, b, pos)
        raise _bad_types(op, (a, b), pos)
    if any(not _num(x) and x.parent() is not R for x in (a, b)):
        raise _incompatible_types(op, a, b, pos)
    return [R(x) if _num(x) else x for x in (a, b)]


def _incompatible_types(op, a, b, pos):
    return MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_m._ext_type(a), _m._ext_type(b)), "'%s'" % op, True, pos)


def binary(op, a, b, pos):
    """a op b for the elements, groups and ideals made here; op also with := at its end, or & before it (&+[a, b])."""
    o = op.removeprefix("&").removesuffix(":=")
    if any(isinstance(x, _sfrac.QuotientElement) for x in (a, b)):
        if o == "^" and not (isinstance(a, _sfrac.QuotientElement) and _int(b)):
            if type(b) is _m._Fraction:  # (Magma puts it into the quotient first)
                b = a.parent()(b)
            raise _bad_types(op, (a, b), pos)
        x, y = quotient_operand(op, a, b, pos)
        if o in ("div", "mod"):
            raise _bad_types(op, (x, y), pos)
        if o == "/" or o == "^" and b < 0:
            try:
                inverse = ~(y if o == "/" else x)
            except (ArithmeticError, ZeroDivisionError):
                raise MagmaError("Argument is not invertible", "'%s'" % op, True, pos)
            if o == "/":
                return x * inverse
            x, b = inverse, -b
        if o == "^":
            # Bound the coefficient growth from multiplying by the representative
            # b times and reducing by the monic modulus at each step.
            f, r = x.parent()._f, x.lift()
            bits = b * (_fun_poly_bits(r) + max(0, r.degree()) * _fun_poly_bits(f))
            _heap_admit(32 * f.degree() * (8 + (bits + 7) // 8), "A polynomial quotient power")
            return x ** b
        if o in ("+", "-", "*"):
            return x + y if o == "+" else x - y if o == "-" else x * y
        raise _bad_types(op, (x, y), pos)
    if any(isinstance(x, _AbElt) for x in (a, b)):
        both = isinstance(a, _AbElt) and isinstance(b, _AbElt)
        if op == "&*":
            o = "+"  # (the product of a sequence of them is their sum in Magma)
        if both and o in ("+", "-"):
            if a.A is not b.A and a.A._common_ambient(b.A)[0] is None:
                raise _incompatible_types(op, a, b, pos)
            return a + b if o == "+" else a - b
        if o == "*" and not both and (_int(a) or _int(b)):
            return a * b
        raise _bad_types(op, (a, b), pos)
    if isinstance(a, _sfrac.PrincipalIdeal) and isinstance(b, _sfrac.PrincipalIdeal) and a.ring() is b.ring() and o in ("+", "*"):
        f, g = a.gen(), b.gen()
        return _ideal(a.ring(), f * g if o == "*" else _gcd(a.ring(), f, g))
    if o == "/" and isinstance(a, _AbGroup) and isinstance(b, _AbGroup) and 0 not in a.invs:
        if a._common_ambient(b)[0] is not a:
            raise MagmaError("The second group is not inside the first", "'/'", True, pos)
        return _m._first(_abelian_constructor("quo", a, [b], pos))
    raise MagmaError("this operation with %s is not supported yet"
                     % ("an abelian group" if isinstance(a, _AbGroup) or isinstance(b, _AbGroup) else "an ideal"), "'%s'" % op, True, pos)


def _gcd(R, f, g):
    return _math.gcd(f, g) if R is _sp.ZZ else f.gcd(g)


def _ideal(ring, f):
    """The ideal f generates, the ring itself for a unit, as Magma's."""
    if ring is not _sp.ZZ and f:
        f = f.monic()
    return (_ZZ if ring is _sp.ZZ else ring) if f == 1 else _MPrincipalIdeal(ring, f)


_NUMBERS, _OTHER = object(), object()


def _over(s):
    """What the set or sequence s is over: the quotient or abelian group of its universe or elements, _NUMBERS, _OTHER, or
    None for an empty one without a universe."""
    u = getattr(s, "universe", None)
    if u is None and not isinstance(s, _m.MRange):
        x = next((x for x in (s.items if isinstance(s, _m.MSet) else s) if x is not _m._UNDEF), None)
        if x is None:
            return None
        if isinstance(x, (_sfrac.QuotientElement, _AbElt)):
            return x.parent()
        return _NUMBERS if _num(x) else _OTHER
    if isinstance(u, (_MPolyQuotient, _AbGroup)):
        return u
    return _NUMBERS if u is None or u is _ZZ or u is _QQ else _OTHER


def common_operands(a, b, op, pos):
    """The sets or sequences a and b with their elements in one structure U, and U, as Magma compares and combines them: numbers
    go into the polynomial quotient of the other's elements, elements of two abelian groups into the group both lie in; Magma's
    error for op where there is none.  U is None when neither is over a quotient or an abelian group, or one is empty and over
    nothing: a and b are then as they were."""
    A, B = _over(a), _over(b)
    if A is None or B is None or not (isinstance(A, _STRUCTURES) or isinstance(B, _STRUCTURES)):
        return a, b, None
    U = None
    if A is B or isinstance(A, _MPolyQuotient) and B is _NUMBERS:
        U = A
    elif isinstance(B, _MPolyQuotient) and A is _NUMBERS:
        U = B
    elif isinstance(A, _AbGroup) and isinstance(B, _AbGroup):
        U = A._common_ambient(B)[0]
    if U is None:
        sets = isinstance(a, _m.MSet) and a.kind == "set" and b.kind == "set"
        text = ("Incompatible sequences" if not isinstance(a, _m.MSet) else "Arguments 1 and 2 have incompatible universes" if not sets
                else "No valid universe containing all elements" if op in ("join", "meet", "diff", "sdiff")
                else "Arguments 1 and 2 have incompatible universal sets")
        raise MagmaError(text, "'%s'" % op, True, pos)
    return a if A is U else _converted(a, U), b if B is U else _converted(b, U), U


def _converted(s, U):
    """The set or sequence s with its elements in U."""
    if isinstance(s, _m.MRange) and s.size() > _m._COLLECT_MAX:
        raise _m._collect_refusal()
    f = U._element if isinstance(U, _AbGroup) else U
    items = [x if x is _m._UNDEF else f(x) for x in (_m._ff_walk(s) if isinstance(s, _m.MSet) else s)]
    return _m.MSet(items, s.kind, U) if isinstance(s, _m.MSet) else MSeq(items, U)


def member_operands(x, s):
    """x, an element of a polynomial quotient, and the set or sequence s it is looked for in: the numbers of s go into the
    quotient, and x into a polynomial ring as its representative, as Magma 2.18-5's."""
    S = _over(s)
    if S is _NUMBERS:
        return x, _converted(s, x.parent())
    if S is _OTHER:
        first = next((y for y in (s.items if isinstance(s, _m.MSet) else s) if y is not _m._UNDEF), None)
        if isinstance(first, _sp.Polynomial) and first.parent() is x.parent()._R:
            return x.lift(), s
    return x, s


def representative(R, x, pos):
    """R!x for an element x made here and a ring R that isn't: a quotient's element by the polynomial of least degree that
    stands for it, in a ring of polynomials, or one of numbers when it is constant."""
    if R is x.parent() or isinstance(R, _STRUCTURES) or not (
            R is _ZZ or R is _QQ or isinstance(R, (_sp.PolynomialRing_, _m._MFFPolyRing, _MFinField, _m.RealField_))):
        return x
    if isinstance(x, _sfrac.QuotientElement):
        f = x.lift()
        if isinstance(R, (_sp.PolynomialRing_, _m._MFFPolyRing)):
            return f
        if f.degree() <= 0:
            c = f.list()[0] if f else 0
            return _m._qelt(c) if R is _QQ else c
    if isinstance(x, (_sfrac.QuotientElement, _AbElt)):
        raise MagmaError("Illegal coercion\nLHS: %s\nRHS: %s" % (_m._ext_type(R), _m._ext_type(x)), "'!'", False)
    return x


def _subspace_of(V, gens, where, pos):
    """The subspace of V, over a finite field, that a constructor's generators
    span: vectors, sequences of entries, 0, or spaces (for their generators)."""
    if len(gens) == 1 and isinstance(gens[0], MSeq) and (not gens[0] or isinstance(gens[0][0], (_MFFVec, MSeq))):
        gens = gens[0]
    spaces = (_MSubspace, _MFFVecSpace)
    _vspace_admit(V, sum(_ngens_of_space(g) if isinstance(g, spaces) else 1 for g in gens), where)
    # Rows use the full space's coordinates, but the inclusion still targets V.
    A = V.A if isinstance(V, _MSubspace) else V
    refusal = MagmaError("%s with these generators is not supported yet" % where, where, True, pos)
    vectors = []
    for g in gens:
        if isinstance(g, spaces):
            if (g.base if isinstance(g, _MSubspace) else g.F) is not A.F or g.n != A.n:
                raise refusal
            vectors += [g._magma_gen(i) for i in range(1, _ngens_of_space(g) + 1)]
        elif isinstance(g, _MFFVec):
            if g.F is not A.F or len(g.v) != A.n:
                raise refusal
            vectors.append(g)
        else:
            try:
                vectors.append(_m._ffvec_coerce(A, g))
            except MagmaError:
                raise refusal
    gens = [g for g in vectors if any(x != 0 for x in g.v)]
    if isinstance(V, _MSubspace):
        check = [g for g in gens if _m._space_of(g) is not V]
        _m._matrix_admit(len(check) * V.d * V.n, A.F, where, where)
        if any(not V._reduce(g.v) for g in check):
            raise MagmaError("%s with generators outside the given space is not supported yet" % where, where, True, pos)
    rows = []
    if gens:
        M = _ffm_new(A.F, [g.v for g in gens])
        _m._ffm_elim(M, where)
        rows = [r for r in M.M.echelon_form()._rows if any(x != 0 for x in r)]
    return _MSubspace(A, rows, gens)


def _ngens_of_space(V):
    return V._gen_count() if isinstance(V, _MSubspace) else V.n


def _vector_subspace(V, gens, pos):
    """sub<V | ...> over a finite field, with the inclusion into V."""
    S = _subspace_of(V, gens, "sub< ... >", pos)
    return _multi([S, _m._MInclusion(S, V)])


def subset(a, b, pos):
    """a subset b for two groups of one abelian group, or two ideals of one ring."""
    if isinstance(a, _AbGroup) and isinstance(b, _AbGroup):
        if a is b:
            return True
        common, _ = a._common_ambient(b)
        if common is None:
            return False
        if 0 not in a.invs:
            return all(b._magma_contains(a._gen(i)) for i in range(1, len(a.invs) + 1))
    if isinstance(a, _sfrac.PrincipalIdeal) and isinstance(b, _sfrac.PrincipalIdeal) and a.ring() is b.ring():
        f, g = a.gen(), b.gen()
        return not f or bool(g) and not f % g
    raise MagmaError("subset of these arguments is not supported yet", "'subset'", True, pos)


def meet(a, b, pos):
    if isinstance(a, _sfrac.PrincipalIdeal) and isinstance(b, _sfrac.PrincipalIdeal) and a.ring() is b.ring():
        f, g = a.gen(), b.gen()
        return _ideal(a.ring(), f * g // _gcd(a.ring(), f, g) if f and g else f * g)
    raise MagmaError("meet of these arguments is not supported yet", "'meet'", True, pos)


def index(A, B):
    """Index(A, B), B a subgroup of A."""
    if A is B:
        return 1
    if A._common_ambient(B)[0] is not A:
        raise MagmaError("The second group is not inside the first", "'Index'", True, _m._call_pos("Index"))
    if 0 in A.invs:
        raise MagmaError("Index in an infinite abelian group is not supported yet", "'Index'", True, _m._call_pos("Index"))
    return A._magma_card() // B._magma_card()


def direct_sum(A, B):
    """A + B on the generators of its invariants; where A's and B's own go isn't modelled."""
    D = _AbGroup(_invariants(A.invs + B.invs))
    maps = _m._ValueNotModelled("DirectSum's embeddings are not supported yet", "'DirectSum'")
    maps.at_assign = True
    return _multi([D, maps, maps], show=1)


def order(a, b, op, pos):
    """a lt b and the others: Magma orders neither abelian groups' elements nor their groups."""
    if isinstance(a, _AbElt) and isinstance(b, _AbElt):
        raise MagmaError("No comparison algorithm exists for given objects", "'%s'" % op, True, pos)
    if isinstance(a, _AbElt) or isinstance(b, _AbElt):
        raise _bad_types(op, (a, b), pos)
    raise MagmaError("the order of these elements is not supported yet", "'%s'" % op, True, pos)


class _MPrincipalIdeal(_sfrac.PrincipalIdeal):
    """An ideal of the integers or of Q[x], printed as Magma's."""

    def __repr__(self):
        R = self.ring()
        return "Ideal of %s generated by %s" % (_m._inline(_ZZ if R is _sp.ZZ else R), _m._inline(self.gen()))


def _ideal_or_quotient(kind, R, gens, pos):
    ring = _sp.ZZ if R is _ZZ else R
    gens = [g.gen() if isinstance(g, _sfrac.PrincipalIdeal) and g.ring() is ring else 1 if g is R else g
            for g in (gens[0] if len(gens) == 1 and isinstance(gens[0], MSeq) else gens)]
    if R is _ZZ and all(_int(g) for g in gens):
        I = ring.ideal(*gens or [0])
    elif _qq_polynomials(R) and all(_num(g) or isinstance(g, _sp.Polynomial) and g.parent() is R for g in gens):
        I = R.ideal(*gens or [0])
    else:
        return _m._unsupported(kind, pos)
    f = I.gen()
    if kind == "ideal":
        I = _ideal(ring, f)
        # (over the integers the inclusion too, as Magma's)
        return _multi([I, _m._MNaturalMap(I, R, rule=lambda x: x)]) if R is _ZZ else I
    if R is _ZZ and f >= 2:
        Q, _ = Integers(f)
    elif R is not _ZZ and f.degree() > 0:
        Q = _MPolyQuotient(R, f.monic())
    else:
        return _m._unsupported(kind, pos)
    return _multi([Q, _m._MNaturalMap(R, Q, rule=Q._magma_coerce)])


def _vector_quotient(V, gens, pos):
    W = _subspace_of(V, gens, "quo< ... >", pos)
    # In reduced echelon form, eliminating the pivot columns gives a
    # unique representative of each coset in the remaining coordinates.
    pivots = [next(i for i, c in enumerate(r) if c != 0) for r in W.rows]
    used = set(pivots)
    free = [i for i in range(V.n) if i not in used]
    Q = _MFFVecSpace(V.F, len(free))

    def project(x):
        v = list(x.v)
        for i, row in zip(pivots, W.rows):
            if v[i] != 0:
                v = [a - v[i] * b for a, b in zip(v, row)]
        return _MFFVec(V.F, [v[i] for i in free])

    return _multi([Q, _m._MNaturalMap(V, Q, rule=project)])


def _hom_images(A, B, images, pos):
    if len(images) == 1 and isinstance(images[0], MSeq):
        images = images[0]
    if _qq_polynomials(A) and (_qq_polynomials(B) or B is _QQ) and len(images) == 1:
        image = _coerce(B, images[0], pos)

        def evaluate(x):
            f = A(x)
            if _qq_polynomials(B) and f.degree() > 0:
                degree = f.degree() * max(0, image.degree())
                bits = _fun_poly_bits(f) + f.degree() * _fun_poly_bits(image)
                _heap_admit(32 * (degree + 1) * (8 + (bits + 7) // 8), "A polynomial substitution")
            return f(image)
        return _m._MNaturalMap(A, B, rule=evaluate)
    if isinstance(A, _MFFVecSpace) and isinstance(B, _MFFVecSpace) and A.F is B.F and len(images) == A.n:
        _vspace_admit(B, A.n, "hom")
        rows = [B._magma_coerce(v).v for v in images]
        if not rows or not B.n:
            return _m._MNaturalMap(A, B, rule=lambda x: Zero(B))
        matrix = _ffm_new(A.F, rows)
        return _m._MNaturalMap(A, B, rule=lambda x: _mul(x, matrix))
    if isinstance(A, _MFinField) and isinstance(B, _MFinField) and IsSubfield(A, B) and len(images) == 1:
        # Exactly the Frobenius conjugates of the embedded generator work.
        y = B._magma_coerce(Generator(A))
        z = B._magma_coerce(images[0])
        cost = _ffsub.pow_cost(A.p, _ffsub.mn(B.p, B.n))
        _ffsub.charge([_ffsub.WORK], A.n * cost, _ff_refuse("hom", A, B, "hom< ... >", pos))
        for i in range(A.n):
            if y == z:
                power = A.p ** i
                return _m._MNaturalMap(A, B, rule=lambda x: B._magma_coerce(A._magma_coerce(x) ** power))
            y = y ** A.p
    if _is_perm_group(A) and _is_perm_group(B):
        return _groups().hom(A, B, images, pos)
    if isinstance(A, _AbGroup) and isinstance(B, _AbGroup):
        return _abelian_hom(A, B, images, pos)
    return _m._unsupported("hom", pos)


def _group_built(kind, first, gens, pos, params):
    if kind == "PermutationGroup":
        return _groups().construct(first, gens, pos)
    vectors = isinstance(_m._vector_universe_base(first), _MFinField)
    if params:
        if vectors or kind == "ideal":
            raise MagmaError("No parameters are possible", None, True, pos)
        name = params[0][0]
        # Optimize is a field option. Other parameters (e.g. Order)
        # can change the reported group order and cannot be ignored.
        if name == "Optimize" and _is_perm_group(first):
            raise MagmaError("Parameter 'Optimize' is not defined for this function", None, True, pos)
        raise MagmaError("sub< ... > with the parameter %s is not supported yet" % name, "sub< ... >", True, pos)
    if kind == "elt":
        listed = len(gens) == 1 and isinstance(gens[0], MSeq)
        if _is_perm_group(first) and (listed or len(gens) != first.n):
            raise MagmaError("Not enough images given to constructor", "elt< ... >", True, pos)
        if listed and (isinstance(first, (_MFinField, _MPolyQuotient)) or _qq_polynomials(first)):
            gens = list(gens[0])  # (vectors and abelian groups count the sequence as one entry)
        size = (first.n if isinstance(first, (_MFFVecSpace, _MSubspace)) and hasattr(first, "n") else len(first.invs) if isinstance(first, _AbGroup)
                else None)
        if size is not None and len(gens) != size:
            raise MagmaError("Rhs arity (%d) should be %d" % (len(gens), size), "elt< ... >", True, pos)
        if _qq_polynomials(first) and len(gens) == 1 and not listed and isinstance(gens[0], _sp.Polynomial):
            return _coerce(first, gens[0], pos)
        if isinstance(first, _MFinField) and len(gens) == 1 and _int(gens[0]):
            return _coerce(first, gens[0], pos)
        if _qq_polynomials(first) and not all(_num(c) for c in gens):
            k = next(i for i, c in enumerate(gens, 1) if not _num(c))
            raise MagmaError("Cannot coerce sequence element %d into the coefficient ring" % k, "elt< ... >", True, pos)
        if (isinstance(first, (_MFFVecSpace, _MFinField, _AbGroup, _MPolyQuotient)) or isinstance(first, _MSubspace) and first.ff
                or _is_perm_group(first) or _qq_polynomials(first)):
            return _coerce(first, MSeq(gens), pos)
        if first is _ZZ and listed:
            raise MagmaError("Bad arguments", "elt< ... >", True, pos)
        if first is _ZZ and len(gens) == 1 and _int(gens[0]):
            return gens[0]
        return _m._unsupported(kind, pos)
    if kind == "ideal" and isinstance(first, _m._MMRing):
        return _m._MMIdeal(first, gens)
    if kind == "ideal" or kind == "quo" and (first is _ZZ or _qq_polynomials(first)):
        return _ideal_or_quotient(kind, first, gens, pos)
    if kind == "sub" and vectors:
        return _vector_subspace(first, gens, pos)
    if kind == "quo" and isinstance(first, _MFFVecSpace) and first.F.n == 1:
        return _vector_quotient(first, gens, pos)
    if isinstance(first, _AbGroup) and 0 not in first.invs and kind != "ncl":
        return _abelian_constructor(kind, first, gens, pos)
    if kind == "sub" and isinstance(first, _MFinField):
        if len(gens) == 1 and _int(gens[0]):
            d = gens[0]
        elif gens and all(_is_ff(g) and g.parent() is first.K for g in gens):
            d = _math.lcm(*(Degree(MinimalPolynomial(g, GF(first.p))) for g in gens))
        else:
            return _m._unsupported(kind, pos)
        if d <= 0 or first.n % d:
            return _m._unsupported(kind, pos)
        # Magma's S is F itself for sub< F | n >, GF(p) for degree 1, and the
        # Conway field for a proper subfield of a Conway field.  A step of a
        # tower equals the tower's own field but has another generator, and
        # sub< F | g > has the generator g: neither is modelled.
        K = first if d == first.n else GF(first.p, d)
        if d > 1 and (K is not first and first.tower_base is not None or not _int(gens[0]) and (
                K is first or len(gens) > 1 or first._magma_coerce(Generator(K)) != gens[0])):
            return _m._unsupported(kind, pos)
        return _multi([K, _MExtMap(K, first, rule=first._magma_coerce)])
    if kind == "sub":
        return _groups().sub(first, gens, pos)
    if _is_perm_group(first) and kind in ("quo", "ncl"):
        return getattr(_groups(), "quotient" if kind == "quo" else kind)(first, gens, pos)
    return _m._unsupported(kind, pos)


# Publish the types for the prelude's isinstance checks.
_m._AbGroup = _AbGroup
_m._AbElt = _AbElt
_m._MPolyQuotient = _MPolyQuotient
_STRUCTURES = (_MPolyQuotient, _AbGroup)
_m._MADE = (_AbGroup, _AbElt, _sfrac.QuotientElement, _sfrac.PrincipalIdeal)
