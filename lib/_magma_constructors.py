"""Magma's group, ring and vector space constructors, loaded on first use."""

import _magma as _m
from _magma import (Degree, GF, Generator, Integers, IsSubfield, MMap, MRange, MSeq, MagmaError,
                    MinimalPolynomial, Zero, _CYCLE_CTX, _MExtMap, _MFFVec, _MFFVecSpace,
                    _MFinField, _MInclusion, _MPolyRingZQ, _MSubspace, _QQ, _ZZ, _bad_types, _coerce,
                    _collect_refusal, _eq, _ff_refuse, _ffm_elim, _ffm_new, _ffsub, _fun_poly_meta, _groups,
                    _heap_admit, _int, _is_ff, _is_perm_group, _math, _mul, _multi, _num, _sa, _sfrac, _smat, _sp,
                    _vspace_admit)


def AbelianGroup(orders):
    """A direct sum of cyclic groups, in the order of the given generators."""
    if isinstance(orders, MRange) and orders.size() > _m._COLLECT_MAX:
        raise _collect_refusal()
    if not isinstance(orders, (MSeq, MRange)) or not all(_int(d) and d > 1 for d in orders):
        raise MagmaError("AbelianGroup other than a sequence of finite cyclic orders greater than one is not supported yet")
    return _AbGroup(orders, presented=True)


class _AbElt:
    """Coordinates on the cyclic summands of a finite abelian group."""

    def __init__(self, A, coords):
        self.A = A
        self.v = tuple(x % d for x, d in zip(coords, A.invs))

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
        return " + ".join(("%d*" % x if x > 1 else "") + self.A._gen_name(i)
                          for i, x in enumerate(self.v, 1) if x) or "0"

    def __add__(self, y):
        if not isinstance(y, _AbElt) or y.A is not self.A:
            raise _bad_types("+", (self, y))
        return _AbElt(self.A, [x + t for x, t in zip(self.v, y.v)])

    def __neg__(self):
        return self * -1

    def __sub__(self, y):
        return self + (-y)

    def __mul__(self, k):
        if not _int(k):
            raise _bad_types("*", (self, k))
        return _AbElt(self.A, [x * k for x in self.v])

    __rmul__ = __mul__


def _ab_combination(B, cs, rows):
    return _AbElt(B, [sum(x * row[j] for x, row in zip(cs, rows)) for j in range(len(B.invs))])


def _abelian_hom(A, B, images, pos):
    if len(images) != len(A.invs) or 0 in A.invs or 0 in B.invs:
        return _m._unsupported("hom", pos)
    if len(images) * len(B.invs) > _m._COLLECT_MAX:
        raise _collect_refusal()
    if not all(isinstance(y, _AbElt) and y.A is B and not any((y * d).v) for d, y in zip(A.invs, images)):
        return _m._unsupported("hom", pos)
    rows = [y.v for y in images]
    return MMap(A, B, rule=lambda x: _ab_combination(B, x.v, rows))


def _abelian_constructor(kind, A, gens, pos):
    if len(gens) == 1 and isinstance(gens[0], _AbGroup):
        H = gens[0]
        if getattr(H, "ambient", None) is not A:
            return _m._unsupported(kind, pos)
        gens = H.images
    if len(gens) == 1 and isinstance(gens[0], MSeq):
        gens = gens[0]
    if not all(isinstance(x, _AbElt) and x.A is A for x in gens):
        return _m._unsupported(kind, pos)
    n, k = len(A.invs), len(gens)
    # Smith form D = U R V. Rows of R present the quotient, so x maps
    # to x V modulo D. The last k rows of U give all dependencies among
    # the original and added relations, hence a presentation of the subgroup.
    _smat._shape(n + k, n + k)
    rows = [[d if i == j else 0 for j in range(n)] for i, d in enumerate(A.invs)]
    D, U, V = _smat._smith_uv(rows + [x.v for x in gens], n)
    if kind == "sub":
        diagonal, change = D._rows, V._rows
        D, _, V = _smat._smith_uv([r[n:] for r in U._rows[n:]], k)
    ds = [int(r[i]) for i, r in enumerate(D._rows[:V.ncols()])]
    keep = [i for i, d in enumerate(ds) if d > 1]
    B = _AbGroup(ds)
    transform = [[int(r[i]) for i in keep] for r in V._rows]
    if kind == "sub":
        inverse = V.inverse()._rows if keep else []
        # To test x in B and recover its coordinates, solve t R = x.
        # First solve s D = x V, then t = s U. Its final k entries
        # multiply the supplied generators, before their basis change.
        def from_ambient(x):
            s = []
            for j in range(n):
                c = sum(a * int(r[j]) for a, r in zip(x.v, change))
                d = int(diagonal[j][j])
                if c % d:
                    return None
                s.append(c // d)
            t = [sum(c * int(r[j]) for c, r in zip(s, U._rows)) for j in range(n, n + k)]
            return _ab_combination(B, t, transform)

        B.ambient, B.from_ambient = A, from_ambient
        vectors = [x.v for x in gens]
        B.images = [_ab_combination(A, [int(c) for c in inverse[i]], vectors) for i in keep]
        f = _abelian_hom(B, A, B.images, pos)
    else:
        f = MMap(A, B, rule=lambda x: _ab_combination(B, x.v, transform))
    return _multi([B, f], show=1)


class _AbGroupKey:
    """Use subgroup equality for set keys. Inclusion paths still need
    the identity of each group, even for two equal subgroups."""

    def __init__(self, group):
        self.group = group

    def __hash__(self):
        root = self.group
        while hasattr(root, "ambient"):
            root = root.ambient
        return hash((root, self.group._magma_card()))

    def __eq__(self, other):
        return isinstance(other, _AbGroupKey) and _eq(self.group, other.group)


class _AbGroup:
    _magma_block = True  # printed on a line of its own after other values

    def __init__(self, invs, presented=False):
        # Keep the presentation of AbelianGroup([m,n,...]). Sorting it
        # would change the meaning of A.i. Other callers give invariants.
        self.invs = list(invs) if presented else sorted(d for d in invs if d > 1) + [0 for d in invs if d == 0]
        self.name = "$"
        self.names = ()

    def _magma_names(self, names):
        if len(names) > len(self.invs):
            raise MagmaError("extra abelian group generator names are not supported yet")
        self.names = names

    def _gen_name(self, i):
        return self.names[i - 1] if i <= len(self.names) else "%s.%d" % (self.name, i)

    def _magma_gen(self, i):
        if not _int(i) or not 1 <= i <= len(self.invs) or 0 in self.invs:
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
        return self._element(x) is not None

    def _magma_coerce(self, x):
        y = self._element(x)
        if y is not None:
            return y
        if 0 not in self.invs:
            if _int(x) and x == 0:
                return _AbElt(self, [0] * len(self.invs))
            if isinstance(x, MSeq) and len(x) == len(self.invs) and all(_int(c) for c in x):
                return _AbElt(self, x)
        raise MagmaError("this coercion into an abelian group is not supported yet")

    def _magma_assigned(self, name):
        self.name = name

    def _magma_card(self):
        if 0 in self.invs:
            return _sa.Infinity if hasattr(_sa, "Infinity") else float("inf")
        n = 1
        for d in self.invs:
            n *= d
        return n

    def __repr__(self):
        if not self.invs:
            return "Abelian Group of order 1"
        lines = ["Abelian Group isomorphic to " + " + ".join("Z/%d" % d if d else "Z" for d in self.invs),
                 "Defined on %d generator%s" % (len(self.invs), "s" if len(self.invs) > 1 else ""), "Relations:"]
        lines += ["    %d*%s = 0" % (d, self._gen_name(i + 1)) for i, d in enumerate(self.invs) if d]
        return "\n".join(lines)


def _qq_polynomials(R):
    return isinstance(R, _MPolyRingZQ) and R.base_ring() is _sp.QQ


class _MPolyQuotient(_sfrac.QuotientRing_):
    """Use the existing univariate quotient for reduction and arithmetic."""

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
        return _num(x) or isinstance(x, _sfrac.QuotientElement) and x.parent() is self

    def _magma_coerce(self, x):
        if isinstance(x, _sfrac.QuotientElement) and x.parent() is self:
            return x
        if _num(x) or isinstance(x, _sp.Polynomial) and x.parent() is self._R:
            return self(x)
        raise MagmaError("this coercion into a polynomial quotient is not supported yet")


def _ideal_or_quotient(kind, R, gens, pos):
    ring = _sp.ZZ if R is _ZZ else R
    if len(gens) == 1 and isinstance(gens[0], _sfrac.PrincipalIdeal) and gens[0].ring() is ring:
        gens = [gens[0].gen()]
    if R is _ZZ and gens and all(_int(g) for g in gens):
        I = ring.ideal(*gens)
    elif _qq_polynomials(R) and gens and all(_num(g) or isinstance(g, _sp.Polynomial) and g.parent() is R for g in gens):
        I = R.ideal(*gens)
    else:
        return _m._unsupported(kind, pos)
    if kind == "ideal":
        return I
    f = I.gen()
    if R is _ZZ and f >= 2:
        Q = Integers(f)
    elif R is not _ZZ and f.degree() > 0:
        Q = _MPolyQuotient(R, f.monic())
    else:
        return _m._unsupported(kind, pos)
    return _multi([Q, MMap(R, Q, rule=Q._magma_coerce)], show=1)


def _vector_constructor(kind, V, gens, pos):
    if len(gens) == 1 and isinstance(gens[0], _MFFVecSpace) and V._magma_eq(gens[0], "eq"):
        if kind == "sub":
            return _multi([V, _MInclusion(V, V)], show=1)
        Q = _MFFVecSpace(V.F, 0)
        return _multi([Q, MMap(V, Q, rule=lambda x: Zero(Q))], show=1)
    if len(gens) == 1 and isinstance(gens[0], _MSubspace):
        W = gens[0]
        if not W.ff or W.base is not V.F or W.n != V.n:
            return _m._unsupported(kind, pos)
    else:
        if len(gens) == 1 and isinstance(gens[0], MSeq) and (not gens[0] or isinstance(gens[0][0], (_MFFVec, MSeq))):
            gens = gens[0]
        _vspace_admit(V, len(gens), kind)
        rows = [V._magma_coerce(x).v for x in gens]
        if rows and V.n:
            A = _ffm_new(V.F, rows)
            _ffm_elim(A, kind)
            rows = [r for r in A.M.echelon_form()._rows if any(r)]
        W = _MSubspace(V, rows if V.n else [])
    if kind == "sub":
        return _multi([W, _MInclusion(W, V)], show=1)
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

    return _multi([Q, MMap(V, Q, rule=project)], show=1)


def _hom_images(A, B, images, pos):
    # The images were evaluated in the codomain's context (_ctx_enter).
    if _is_perm_group(B):
        _CYCLE_CTX.pop()
    if len(images) == 1 and isinstance(images[0], MSeq):
        images = images[0]
    if _qq_polynomials(A) and (_qq_polynomials(B) or B is _QQ) and len(images) == 1:
        image = _coerce(B, images[0], pos)

        def evaluate(x):
            f = A(x)
            if _qq_polynomials(B) and f.degree() > 0:
                degree = f.degree() * max(0, image.degree())
                bits = _fun_poly_meta(f)[3] + f.degree() * _fun_poly_meta(image)[3]
                _heap_admit(32 * (degree + 1) * (8 + (bits + 7) // 8), "A polynomial substitution")
            return f(image)
        return MMap(A, B, rule=evaluate)
    if isinstance(A, _MFFVecSpace) and isinstance(B, _MFFVecSpace) and A.F is B.F and len(images) == A.n:
        _vspace_admit(B, A.n, "hom")
        rows = [B._magma_coerce(v).v for v in images]
        if not rows or not B.n:
            return MMap(A, B, rule=lambda x: Zero(B))
        matrix = _ffm_new(A.F, rows)
        return MMap(A, B, rule=lambda x: _mul(x, matrix))
    if isinstance(A, _MFinField) and isinstance(B, _MFinField) and IsSubfield(A, B) and len(images) == 1:
        # Exactly the Frobenius conjugates of the embedded generator work.
        y = B._magma_coerce(Generator(A))
        z = B._magma_coerce(images[0])
        cost = _ffsub.pow_cost(A.p, _ffsub.mn(B.p, B.n))
        _ffsub.charge([_ffsub.WORK], A.n * cost, _ff_refuse("hom", A, B, "hom< ... >", pos))
        for i in range(A.n):
            if y == z:
                power = A.p ** i
                return MMap(A, B, rule=lambda x: B._magma_coerce(A._magma_coerce(x) ** power))
            y = y ** A.p
    if _is_perm_group(A) and _is_perm_group(B):
        return _groups().hom(A, B, images, pos)
    if isinstance(A, _AbGroup) and isinstance(B, _AbGroup):
        return _abelian_hom(A, B, images, pos)
    return _m._unsupported("hom", pos)


def _group_built(kind, first, gens, pos):
    if kind == "PermutationGroup":
        return _groups().construct(first, gens, pos)
    if kind == "elt":
        if _is_perm_group(first) and len(gens) == 1 and not _int(gens[0]):
            return _coerce(first, gens[0], pos)
        if (isinstance(first, (_MFFVecSpace, _MFinField, _AbGroup)) or isinstance(first, _MSubspace) and first.ff
                or _is_perm_group(first) or _qq_polynomials(first)):
            return _coerce(first, MSeq(gens), pos)
        if first is _ZZ and len(gens) == 1 and _int(gens[0]):
            return gens[0]
        return _m._unsupported(kind, pos)
    if kind == "ideal" or kind == "quo" and (first is _ZZ or _qq_polynomials(first)):
        return _ideal_or_quotient(kind, first, gens, pos)
    if isinstance(first, _MFFVecSpace) and first.F.n == 1:
        return _vector_constructor(kind, first, gens, pos)
    if isinstance(first, _AbGroup) and 0 not in first.invs:
        return _abelian_constructor(kind, first, gens, pos)
    if kind == "sub" and isinstance(first, _MFinField):
        if len(gens) == 1 and _int(gens[0]):
            d = gens[0]
        elif gens and all(_is_ff(g) and g.parent() is first.K for g in gens):
            d = _math.lcm(*(Degree(MinimalPolynomial(g)) for g in gens))
        else:
            return _m._unsupported(kind, pos)
        if d <= 0 or first.n % d:
            return _m._unsupported(kind, pos)
        K = GF(first.p, d)
        return _multi([K, _MExtMap(K, first, rule=first._magma_coerce)], show=1)
    if kind == "sub":
        return _groups().sub(first, gens, pos)
    if _is_perm_group(first):
        return _groups().quotient(first, gens, pos)
    return _m._unsupported(kind, pos)


# Publish the types for the prelude's isinstance checks.
_m._AbGroup = _AbGroup
_m._AbElt = _AbElt
_m._MPolyQuotient = _MPolyQuotient
