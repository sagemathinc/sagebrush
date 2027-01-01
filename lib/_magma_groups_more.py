"""More of Magma mode's permutation groups: listing the elements, cycles, fixed points and images of sets, normal
subgroups, the derived and the lower central series, simplicity, cosets and wreath products.  Loaded at the first use.

Orders, yes/no answers and the order in which cycles and orbits are listed are those of Magma 2.18-5.  Its list of the
elements depends on the stabilizers' generators, which are Sagebrush's own here: the first elements, up to the length of
the first orbit, come in its order, and all of them for many small groups.  The generators of a
computed subgroup are Sagebrush's own, as DerivedSubgroup's are, and so is the choice of coset representatives; the
points on which CosetAction lets a group act are numbered by Magma in no way it documents, and aren't shown.

The definitions are those of J. D. Dixon and B. Mortimer, Permutation Groups (Springer 1996), and of D. F. Holt,
B. Eick and E. A. O'Brien, Handbook of Computational Group Theory (2005), chapter 4."""

import _magma as _m
import _magma_groups as _g
from _magma import MagmaError, MRange, MSeq, MSet, MTuple, _MPerm, _MSymGroup, _MDihedralGroup, _arg_error, _bad_types, _int, _math
from _magma_groups import MPermGroup, gens_of, is_group, show_points, _known, _private, _product, _used

_KINDS = {"G": is_group, "g": lambda x: isinstance(x, _MPerm), "n": _int}


def _want(name, args, *forms):
    """Magma's Bad argument types unless the arguments are of one of the forms (a letter of _KINDS each)."""
    if not any(len(f) == len(args) and all(_KINDS[k](a) for k, a in zip(f, args)) for f in forms):
        raise _bad_types(name, args, _m._call_pos(name))


def _degree(G):
    """The degree of G, for an answer that is the same whatever the names of the points: known for a group and an action
    on cosets, Magma's choice for quo< ... >."""
    q = _g.quotient_above(G)
    if q is not None and not getattr(q, "coset", False):
        show_points(G)
    return G._n


def _order(G):
    """The order of G, without G printing it from now on."""
    if not isinstance(G, MPermGroup):
        return _g.order(G)
    if G._order is not None:
        return G._order
    if getattr(G, "_quiet", None) is None:
        G._quiet = int(_g._call(["order"], G._n, G.gens)["order"])
    return G._quiet


def _made(G, r, *others):
    """The engine's subgroup r of G, with the engine's generators (shown, unless G's own aren't)."""
    H = MPermGroup(G._n, [tuple(y + 1 for y in x) for x in r["gens"]], int(r["order"]), up=G, computed=any(map(_private, (G,) + others)))
    H.plain = True
    return _m._own_gens(H)


def _closure(G, gens):
    """The normal closure in G of the subgroup the image tuples gens generate."""
    ident = G._identity().images
    gens = [x for x in dict.fromkeys(gens) if x != ident]
    if not gens:
        return {"gens": [], "order": "1"}
    return _g._engine_group(G, "normal_closure", sub=[[y - 1 for y in x] for x in gens])


def _inv(x):
    out = [0] * len(x)
    for i, y in enumerate(x, 1):
        out[y - 1] = i
    return tuple(out)


def _commutators(xs, ys):
    return [_product(_product(_inv(x), _inv(y)), _product(x, y)) for x in xs for y in ys]


def _covered(name, G, H):
    """Magma's errors for H that isn't a subgroup of G."""
    _g.same_points(G, H)
    if G._n != H._n:
        raise MagmaError("Could not find a covering group", "'%s'" % name, True, _m._call_pos(name))
    if not _g.contains_all(G, H):
        raise MagmaError("Argument is not a subgroup", "'%s'" % name, True, _m._call_pos(name))
    _used(G)


# ---- the elements

def elements(G):
    """G's elements as image tuples: h*u, h in the stabilizer of the least point x that G moves (outer, in this same
    order) and u a representative for each image of x (inner), found breadth first from x by the generators in turn, then
    their inverses.  (Magma's order for one group differs between sessions: DihedralGroup(5) gave two.)"""
    n, gens = G._n, gens_of(G)

    def walk(gens):
        x = next((x for x in range(1, n + 1) if any(g[x - 1] != x for g in gens)), None)
        if x is None:
            yield tuple(range(1, n + 1))
            return
        moves = gens + [_inv(g) for g in gens]
        reps, orbit = {x: tuple(range(1, n + 1))}, [x]
        for a in orbit:
            for g in moves:
                b = g[a - 1]
                if b not in reps:
                    _g._admit_points(_slots(len(orbit) + 1, n))
                    reps[b] = _product(reps[a], g)
                    orbit.append(b)
        us = [reps[b] for b in orbit]
        rest = _g._call(["stabilizer"], n, gens, point=x - 1)["stabilizer"]["gens"]
        for h in walk([tuple(y + 1 for y in g) for g in rest]):
            for u in us:
                yield _product(h, u)

    return walk(gens)


def iterate(G):
    """The elements of G, for `for g in G` and { ... : g in G }."""
    show_points(G)
    _known(G)
    _used(G)
    if isinstance(G, _MSymGroup):
        yield from _MSymGroup.__iter__(G)
        return
    for x in elements(G):
        yield _MPerm(G, x)


def _slots(count, n):
    """What count permutations of n points take, in elements of a collection: one has some 8n + 200 bytes, as one element up to
    n = 105."""
    return max(count, count * (n + 25) // 130)


def Set(*args):
    _want("Set", args, "G")
    G = args[0]
    size = _g.order(G)
    _g._admit_points(_slots(size, G._n))
    return MSet(iterate(G), universe=G)


def Rep(*args, name="Rep"):
    _want(name, args, "G")
    return args[0]._identity()


def Representative(*args):
    return Rep(*args, name="Representative")


def NumberOfGenerators(*args):
    _want("NumberOfGenerators", args, "G")
    return _g.ngens(args[0])


def GSet(*args):
    """The points G acts on."""
    _want("GSet", args, "G")
    show_points(args[0])
    return _g._gset(list(range(1, args[0]._n + 1)))


def _public(G):
    show_points(G)
    _g._refuse_private(G)
    return [_MPerm(G, x) for x in _used(G)]


def Generators(*args):
    """The generators as a set, the identity left out."""
    _want("Generators", args, "G")
    G = args[0]
    ident = G._identity()
    return MSet([x for x in _public(G) if x != ident], universe=G)


def GeneratorsSequence(*args):
    _want("GeneratorsSequence", args, "G")
    return MSeq(_public(args[0]), args[0])


def Exponent(*args):
    """The least common multiple of the orders of the elements, found by listing them (for Sym(n), that of 1 .. n)."""
    _want("Exponent", args, "G")
    G = args[0]
    show_points(G)
    if _m._is_sym(G):
        return _math.lcm(*range(1, G._n + 1))
    out, full = 1, _g.order(G)
    if is_abelian(G):
        return _math.lcm(*(_MPerm(G, x)._order() for x in gens_of(G)))
    parts = [_restricted(G, sorted(o)) for o in _all_orbits(G) if len(o) > 1]
    # (a direct product of what it is on its orbits has the least common multiple of their exponents)
    for H in parts if _math.prod(map(_g.order, parts)) == full else [G]:
        out = _math.lcm(out, _exponent(H))
    return out


def _restricted(G, points):
    """What G is on these points, an orbit or some."""
    at = {x: i for i, x in enumerate(points, 1)}
    return MPermGroup(len(points), list(dict.fromkeys(tuple(at[g[x - 1]] for x in points) for g in gens_of(G))))


def _exponent(G):
    """All permutations of m points, or all even ones: the prime powers up to m, for the even ones a power of 2 only with room
    for a 2-cycle beside it.  Else from the elements' orders."""
    full, kind = _g.order(G), _natural(G)
    if kind:
        m = sum(any(g[i] != i + 1 for g in gens_of(G)) for i in range(G._n))
        out = _math.lcm(*range(1, m + 1))
        if kind == 2 and (out & -out) + 2 > m:
            out //= 2
        return out
    _g._admit_points(full)
    out = 1
    for x in elements(G):
        out = _math.lcm(out, _MPerm(G, x)._order())
        if out == full:
            break
    return out


def FactoredOrder(*args):
    _want("FactoredOrder", args, "G")
    return _m.Factorization(_g.order(args[0]))


# ---- one permutation, and the points

def _all_cycles(g):
    """The cycles of g, those of length one too, each from its least point."""
    show_points(g)
    seen, out = set(), []
    for i in range(1, g.G._n + 1):
        if i not in seen:
            c = []
            while i not in seen:
                seen.add(i)
                c.append(i)
                i = g.images[i - 1]
            out.append(c)
    return out


def _points(items, kind="set"):
    return MSet(items, kind, _m._ZZ)


def CycleStructure(*args):
    """<length, how many> for each length, the longest first."""
    _want("CycleStructure", args, "g")
    lengths = [len(c) for c in _all_cycles(args[0])]
    return MSeq([MTuple((k, lengths.count(k))) for k in sorted(set(lengths), reverse=True)])


def CycleDecomposition(*args):
    _want("CycleDecomposition", args, "g")
    return MSeq([_points(c, "indexed") for c in _all_cycles(args[0])])


def Cycle(*args):
    _want("Cycle", args, "gn")
    g, i = args
    show_points(g)
    if not 1 <= i <= g.G._n:
        raise MagmaError("Argument 2 not in support of group", "'Cycle'", True, _m._call_pos("Cycle"))
    out, j = [i], g.images[i - 1]
    while j != i:
        out.append(j)
        j = g.images[j - 1]
    return _points(out, "indexed")


def _split(name, x):
    """The points moved, and those fixed, by a permutation or a group."""
    show_points(x)
    gens = [x.images] if isinstance(x, _MPerm) else _used(x)
    n = x.G._n if isinstance(x, _MPerm) else x._n
    moved = [i for i in range(1, n + 1) if any(g[i - 1] != i for g in gens)]
    return moved, sorted(set(range(1, n + 1)).difference(moved))


def Support(*args):
    _want("Support", args, "G", "g")
    return _points(_split("Support", args[0])[0])


def Fix(*args):
    _want("Fix", args, "G", "g")
    return _points(_split("Fix", args[0])[1])


def IsIdentity(*args):
    _want("IsIdentity", args, "g")
    return args[0].images == args[0].G._identity().images


def IsId(*args):
    _want("IsId", args, "g")
    return IsIdentity(*args)


def image(x, g, pos=None, where="'^'"):
    """x^g for a set, a sequence or a tuple of points, or of such, however deep."""
    show_points(g)

    def among(items, y):
        # (the images' own: conjugates lie in g's group, not in the subgroup y's elements are from; none keep y's)
        if not items:
            return _m._declared(y)
        return items[0].G if isinstance(items[0], _MPerm) else None

    def one(y):
        if _int(y) and 1 <= y <= g.G._n:
            return g.images[y - 1]
        if isinstance(y, _MPerm) and y.G._n == g.G._n:
            return y ** g
        if isinstance(y, (MSeq, MRange)):
            if any(z is _m._UNDEF for z in y):
                raise MagmaError("a sequence with undefined entries to the power of a permutation is not supported yet", "'^'", True, pos)
            items = [one(z) for z in y]
            return MSeq(items, among(items, y))
        if isinstance(y, MSet):
            items = [one(z) for z in y]
            return MSet(items, y.kind, among(items, y))
        if type(y) is MTuple:
            return MTuple(one(z) for z in y)
        raise MagmaError("Cannot apply permutation to this object", where, True, pos)

    return one(x)


def _frozen(x):
    """x, a point or a collection of such, as a dictionary key: equal for equal ones."""
    if isinstance(x, MSet):
        items = [_frozen(y) for y in x.items] if x.kind != "multi" else [_frozen(y) for y in x]
        return (x.kind, frozenset((y, items.count(y)) for y in items) if x.kind == "multi" else frozenset(items))
    if isinstance(x, (MSeq, MRange, MTuple)):
        return (type(x) is MTuple,) + tuple(_frozen(y) for y in x)
    return x.images if isinstance(x, _MPerm) else x


def orbit(G, x, where, pos=None):
    """The images of x, a point or a set, sequence or tuple of points, under G: breadth first from x, each by the
    generators in turn, as Magma lists them."""
    show_points(G)
    _g._refuse_private(G)
    gens = [_MPerm(G, g) for g in _used(G)] or [G._identity()]
    if _int(x) and 1 <= x <= G._n:
        return _g._gset(_g._orbit_points(G, x))
    out = [image(x, G._identity(), pos, where)]
    seen = {_frozen(x)}
    for y in out:
        for g in gens:
            z = image(y, g, pos, where)
            key = _frozen(z)
            if key not in seen:
                seen.add(key)
                _g._admit_points((len(out) + 1) * (len(x) + 1))
                out.append(z)
    return _g._gset(out)


def Orbit(*args):
    if len(args) != 2 or not is_group(args[0]):
        raise _bad_types("Orbit", args, _m._call_pos("Orbit"))
    if isinstance(args[1], (MSeq, MRange, MSet, MTuple)):
        return orbit(*args, "'Orbit'", _m._call_pos("Orbit"))
    if isinstance(args[1], _MPerm):
        raise MagmaError("Orbit of an element of a group is not supported yet", "'Orbit'", True, _m._call_pos("Orbit"))
    return _g.orbit(*args)


def _stabilizer(name, args):
    """The elements of G that fix a point, or each entry of a sequence or tuple of points."""
    if len(args) != 2 or not is_group(args[0]):
        raise _bad_types(name, args, _m._call_pos(name))
    G, x = args
    if type(x) is MTuple or isinstance(x, (MSeq, MRange)):
        show_points(G)
        if any(not _int(y) for y in x):
            raise MagmaError("%s of a sequence of anything but points is not supported yet" % name, "'%s'" % name, True, _m._call_pos(name))
        if any(not 1 <= y <= G._n for y in x):
            raise MagmaError("Cannot compute stabilizer of this object", "'%s'" % name, True, _m._call_pos(name))
        H = G
        for y in x:
            H = _g.stabilizer(H, y, name)
        H.up = G if H is not G else getattr(G, "up", None)
        return H
    if isinstance(x, MSet):
        raise MagmaError("%s of a set is not supported yet" % name, "'%s'" % name, True, _m._call_pos(name))
    return _g.stabilizer(G, x, name)


def Stabilizer(*args):
    return _stabilizer("Stabilizer", args)


def Stabiliser(*args):
    return _stabilizer("Stabiliser", args)


# ---- yes or no

def is_abelian(G):
    gens = gens_of(G)
    return all(_product(x, y) == _product(y, x) for i, x in enumerate(gens) for y in gens[:i])


def IsTrivial(*args):
    _want("IsTrivial", args, "G")
    G = args[0]
    ident = G._identity().images
    return all(x == ident for x in _used(G))


def IsCyclic(*args):
    """An abelian group is cyclic when its order is the least common multiple of its generators' orders."""
    _want("IsCyclic", args, "G")
    G = args[0]
    _used(G)
    return is_abelian(G) and _order(G) == _math.lcm(1, *(_MPerm(G, x)._order() for x in gens_of(G)))


def IsElementaryAbelian(*args):
    """Whether G is (Z/p)^k with k > 0: false for the trivial group, as Magma's."""
    _want("IsElementaryAbelian", args, "G")
    G = args[0]
    _used(G)
    orders = {_MPerm(G, x)._order() for x in gens_of(G)} - {1}
    return is_abelian(G) and len(orders) == 1 and _m.IsPrime(next(iter(orders)))


def IsSymmetric(*args):
    _want("IsSymmetric", args, "G")
    G = args[0]
    n = _degree(G)
    _used(G)
    return _order(G) == _math.factorial(n)


def IsAlternating(*args):
    """Whether G is Alt(n) with n > 2: false for the trivial group of degree 1 or 2, as Magma's."""
    _want("IsAlternating", args, "G")
    G = args[0]
    n = _degree(G)
    _used(G)
    return n > 2 and 2 * _order(G) == _math.factorial(n)


def IsAltsym(*args):
    _want("IsAltsym", args, "G")
    G = args[0]
    n = _degree(G)
    _used(G)
    return 2 * _order(G) >= _math.factorial(n)


def _transitive(G):
    return len(_g._orbit_of(gens_of(G), 1)) == _degree(G)


def transitivity(G):
    n = _degree(G)
    if not _transitive(G):
        return 0
    return n if _order(G) == _math.factorial(n) else int(_g._engine_group(G, "transitivity"))


def Transitivity(*args):
    _want("Transitivity", args, "G")
    _used(args[0])
    _known(args[0])
    return transitivity(args[0])


def IsTransitive(*args):
    _want("IsTransitive", args, "G", "Gn")
    G = args[0]
    if len(args) == 1:
        return _transitive(G)
    _used(G)
    _known(G)
    k = args[1]
    return k <= 0 or k <= _degree(G) and transitivity(G) >= k


def IsPrimitive(*args):
    _want("IsPrimitive", args, "G")
    G = args[0]
    _used(G)
    return _degree(G) == 1 or _transitive(G) and bool(_g._engine_group(G, "is_primitive"))


def IsRegular(*args):
    if len(args) == 1 and not is_group(args[0]):
        raise _arg_error("IsRegular", "IsRegular of a %s is not supported yet" % _m._type_of(args[0]))
    _want("IsRegular", args, "G")
    G = args[0]
    _used(G)
    return _transitive(G) and _order(G) == G._n


def IsSemiregular(*args):
    """Only the identity fixes a point: every orbit is as long as the group is large."""
    _want("IsSemiregular", args, "G")
    G = args[0]
    n = _degree(G)
    gens, left, size = _used(G), set(range(1, n + 1)), _order(G)
    while left:
        o = _g._orbit_of(gens, next(iter(left)))
        if len(o) != size:
            return False
        left.difference_update(o)
    return True


def Degree(*args):
    _want("Degree", args, "G")
    return _degree(args[0])


# ---- normal subgroups and series

def IsNormal(*args):
    _want("IsNormal", args, "GG")
    G, H = args
    _covered("IsNormal", G, H)
    _known(G)
    _known(H)
    return is_normal(G, H)


def is_normal(G, H):
    """Whether H, a subgroup of G, is normal in it."""
    gens = gens_of(H)
    return all(_g._has(H, _product(_product(_inv(g), h), g)) for g in gens_of(G) for h in gens)


def normal_closure(G, H):
    if H is G:
        N = MPermGroup(G._n, gens_of(G), _g.order(G), up=G, computed=_private(G))
        N.plain = True
        return _m._own_gens(N) if getattr(G, "own_gens", False) else N
    return _made(G, _closure(G, gens_of(H)), H)


def NormalClosure(*args):
    _want("NormalClosure", args, "GG")
    G, H = args
    _covered("NormalClosure", G, H)
    _known(G)
    _known(H)
    return normal_closure(G, H)


def CommutatorSubgroup(*args):
    """[H, K], the normal closure in < H, K > of the commutators of the generators of the two."""
    _want("CommutatorSubgroup", args, "G", "GG", "GGG")
    if len(args) == 1:
        return _g.derived_subgroup(args[0])
    H, K = args[-2:]
    if len(args) == 3:
        for X in (H, K):
            _covered("CommutatorSubgroup", args[0], X)
    _g.same_points(H, K)
    if H._n != K._n:
        raise MagmaError("Could not find a covering group", "'CommutatorSubgroup'", True, _m._call_pos("CommutatorSubgroup"))
    J = MPermGroup(H._n, gens_of(H) + gens_of(K), up=args[0] if len(args) == 3 else _g._sym_over(H, K))
    R = _made(J, _closure(J, _commutators(gens_of(H), gens_of(K))), H, K)
    R.up = J.up
    return R


def _series(G, step):
    """G, step(G), ... until the order stops falling."""
    _known(G)
    _used(G)
    out = [G]
    while _g.order(out[-1]) > 1:
        H = _made(G, step(out[-1]))
        if H._order == _g.order(out[-1]):
            break
        out.append(H)
    return out


def _derived(G):
    return _series(G, lambda H: _g._engine_group(H, "derived_subgroup"))


def _lower_central(G):
    gens = gens_of(G)
    return _series(G, lambda H: _closure(G, _commutators(gens_of(H), gens)))


def DerivedSeries(*args):
    _want("DerivedSeries", args, "G")
    return MSeq(_derived(args[0]))


def LowerCentralSeries(*args):
    _want("LowerCentralSeries", args, "G")
    return MSeq(_lower_central(args[0]))


def DerivedLength(*args):
    """How often the derived subgroup is smaller."""
    _want("DerivedLength", args, "G")
    return len(_derived(args[0])) - 1


def SolubleResidual(*args):
    _want("SolubleResidual", args, "G")
    return _derived(args[0])[-1]


def IsSoluble(*args):
    _want("IsSoluble", args, "G")
    return _g.is_solvable(args[0])


def NilpotencyClass(*args):
    _want("NilpotencyClass", args, "G")
    s = _lower_central(args[0])
    return len(s) - 1 if _g.order(s[-1]) == 1 else -1


def IsNilpotent(*args):
    _want("IsNilpotent", args, "G")
    return _g.order(_lower_central(args[0])[-1]) == 1


def _natural(G):
    """1 when G is all permutations of the points it moves, 2 when it is all even ones, more than four points moved; else 0."""
    n, size = G._n, _g.order(G)
    gens = gens_of(G)
    moved = sum(any(g[i] != i + 1 for g in gens) for i in range(n))
    full = _math.factorial(moved) if moved > 4 else 0
    return 1 if size == full else 2 if 2 * size == full else 0


def _perfect(G):
    return _g.order(G) == 1 or _natural(G) == 2 or not _natural(G) and int(_g._engine_group(G, "derived_subgroup")["order"]) == _g.order(G)


def IsPerfect(*args):
    _want("IsPerfect", args, "G")
    G = args[0]
    _known(G)
    _used(G)
    return _perfect(G)


def _prime_power(n):
    """(p, d) with n = p^d, or None."""
    f = _m._first(_m.Factorization(n))
    return (int(f[0][0]), int(f[0][1])) if len(f) == 1 else None


def _linear_orders(n):
    """The orders of the groups PSL(m, q) whose (q^m - 1)/(q - 1) points in projective space are n."""
    out = set()
    for q in range(2, n):
        s, m = 1 + q, 2
        while s < n:
            s, m = s * q + 1, m + 1
        if s == n and _prime_power(q):
            o = q ** (m * (m - 1) // 2)
            for i in range(2, m + 1):
                o *= q ** i - 1
            out.add(o // _math.gcd(m, q - 1))
    return out


def _simple_primitive(n, size):
    """Whether a perfect primitive group of degree n and this order is simple, by the theorem of O'Nan and Scott (Dixon and
    Mortimer, chapter 4).  Its socle is T^k for a simple group T.
    (1) T abelian: n is a power p^d, and d > 1 since a perfect group isn't soluble.
    (2) k = 1, T not abelian: G/T is a subgroup of Out(T), soluble; so G = T.
    (3) k > 1: G permutes the k factors as a perfect group, transitively or, with two regular normal subgroups, in two
        orbits.  With fewer than five in an orbit it fixes each: G = T x T with n = |T|, |G| = n^2.  Else k > 4, and n
        is the k-th power of a degree of T, which is 5 or more, or above |T|^(k - 1) >= 60^4.
    The simple groups with a subgroup of index p^d are known (R. Guralnick, J. Algebra 81 (1983)): Alt(n), PSL(m, q) on
    points, PSL(2, 11), M11, M23 with d = 1, and PSU(4, 2) with n = 27.  No group of (1) with d > 1 has the order of one of
    them of its degree: PSL(m, q) with d > 1 has m = 2, and then |G|/n is odd or q = 8, or n is 121; no other power
    below 10^7 is of the form (q^m - 1)/(q - 1) with m > 2 (checked)."""
    if size == _math.factorial(n) // 2:
        return True
    power = _prime_power(n)
    if power:
        return power[1] == 1 or n == 27 and size == 25920 or size in _linear_orders(n)
    # (a simple group's order is a square only for PSp(4, p), p = 7, 41, ... (Newman, Shanks and Williams, Acta Arith.
    # 38 (1980)); PSp(4, 7) has no maximal subgroup of order 11760)
    if size == n * n:
        return False
    if any(round(n ** (1 / k)) ** k == n for k in range(5, n.bit_length())) or n >= 60 ** 4:
        raise _arg_error("IsSimple", "IsSimple of a primitive group of degree %d is not supported yet" % n)
    return True


def _on_orbit(gens, o):
    """The action on the invariant list of points o, as image tuples on 1 .. #o."""
    at = {x: i for i, x in enumerate(o, 1)}
    return [tuple(at[g[x - 1]] for x in o) for g in gens]


def _on_blocks(n, gens):
    """The action on a system of blocks, or None for a primitive group."""
    if _g._call(["is_primitive"], n, gens)["is_primitive"]:
        return None
    for x in range(1, n):
        b = _g._call(["min_block"], n, gens, block=[0, x])["min_block"]
        if len(b) < n:
            break
    b = tuple(sorted(y + 1 for y in b))
    blocks = [b]
    at = {b: 1}
    for c in blocks:
        for g in gens:
            d = tuple(sorted(g[y - 1] for y in c))
            if d not in at:
                blocks.append(d)
                at[d] = len(blocks)
    return [tuple(at[tuple(sorted(g[y - 1] for y in c))] for c in blocks) for g in gens]


def IsSimple(*args):
    """A nontrivial action of a simple group has a trivial kernel: to an orbit, then to blocks, until the action is
    primitive, or one with a smaller image shows a normal subgroup."""
    _want("IsSimple", args, "G")
    G = args[0]
    _known(G)
    _used(G)
    size = _g.order(G)
    if size == 1:
        return False
    if _m.IsPrime(size):
        return True
    if _natural(G) == 2:
        return True
    if not _perfect(G):
        return False
    gens = gens_of(G)
    x = next(x for x in range(1, G._n + 1) if any(g[x - 1] != x for g in gens))
    gens = _on_orbit(gens, _g._orbit_of(gens, x))
    while True:
        n = len(gens[0])
        if int(_g._call(["order"], n, gens)["order"]) != size:
            return False
        less = _on_blocks(n, gens)
        if less is None:
            return _simple_primitive(n, size)
        gens = less


# ---- cosets

class _TransversalMap(_m._MNaturalMap):
    """x to the representative of H*x."""

    def __repr__(self):
        # (a variable holds a copy of the set, with the same elements)
        T, main = self.cod.items, vars(_m._sys.modules["__main__"])
        same = next((v for v in main.values() if isinstance(v, MSet) and v.kind == "indexed" and v.items and v.items[0] is T[0] and len(v.items) == len(T)), None)
        name = None if same is None else _m._global_name(same)
        if name is None:
            raise MagmaError("printing the map to a transversal without a name is not supported yet")
        return "Mapping from: %s to SetIndx: %s" % (_m._struct_name(self.dom), name)


class _CosetMap(_m._MNaturalMap):
    """x to its action on the cosets of H."""

    _own_intrinsics = {"Kernel": lambda f: _core(f.cosets, f.dom, f.cosets.H), "Image": lambda f: f.cod}


class _Cosets:
    """The right cosets H*x of H in G, numbered breadth first from H by G's generators.  Of each, one element is kept
    that depends on the coset alone: with a base b1, b2, ... of H and its stabilizers, the one with the least image of b1,
    among those the one with the least image of b2, and so on (Holt, Eick and O'Brien, section 4.6)."""

    def __init__(self, G, H):
        n = G._n
        _known(G)
        _known(H)
        self.G, self.H, self.index = G, H, _g.order(G) // _g.order(H)
        _g._admit_points(self.index * n)
        self.levels = []
        if _g.order(H) > 1:
            r = _g._call(["base", "strong_gens"], n, gens_of(H))
            strong = [tuple(y + 1 for y in g) for g in r["strong_gens"]]
            for b in r["base"]:
                b += 1
                reps, orbit = {b: tuple(range(1, n + 1))}, [b]
                for a in orbit:
                    for g in strong:
                        if g[a - 1] not in reps:
                            _g._admit_points((len(orbit) + 1) * n)
                            reps[g[a - 1]] = _product(reps[a], g)
                            orbit.append(g[a - 1])
                self.levels.append(reps)
                strong = [g for g in strong if g[b - 1] == b]
        gens, one = gens_of(G), G._identity().images
        self.reps, self.at = [one], {self.least(one): 0}
        self.moves = [[] for g in gens]
        for x in self.reps:
            for row, g in zip(self.moves, gens):
                y = _product(x, g)
                k = self.least(y)
                if k not in self.at:
                    self.at[k] = len(self.reps)
                    self.reps.append(y)
                row.append(self.at[k])
        if len(self.reps) != self.index:
            raise MagmaError("internal: %d cosets of a subgroup of index %d" % (len(self.reps), self.index))

    def least(self, x):
        for reps in self.levels:
            x = _product(reps[min(reps, key=lambda y: x[y - 1])], x)
        return x

    def number(self, x):
        return self.at[self.least(x)]


def _transversal(name, args):
    _want(name, args, "GG")
    G, H = args
    _covered(name, G, H)
    if G is not H:
        show_points(G)
    c = _Cosets(G, H)
    reps = [_MPerm(G, x) for x in c.reps]
    T = MSet(reps, "indexed", G)
    return _m._multi([T, _TransversalMap(G, T, rule=lambda x: reps[c.number(x.images)])], show=1)


def Transversal(*args):
    return _transversal("Transversal", args)


def RightTransversal(*args):
    return _transversal("RightTransversal", args)


def _action(name, args):
    """The map to the action of G on the cosets of H, and its image."""
    _want(name, args, "GG")
    G, H = args
    _covered(name, G, H)
    c = _Cosets(G, H)
    Q = MPermGroup(c.index, [tuple(i + 1 for i in row) for row in c.moves], computed=_private(G))
    Q.quotient, Q.coset, Q.own_gens = Q, True, getattr(G, "own_gens", False)
    f = _CosetMap(G, Q, rule=lambda x: _MPerm(Q, [c.number(_product(r, x.images)) + 1 for r in c.reps]))
    f.cosets = c
    return c, Q, f


def _core(c, G, H):
    """The elements of H that fix every coset H*r: from H, the stabilizer of one coset after another, which is the
    intersection of the conjugates r^-1*H*r.  A stabilizer in K is generated by g*u^-1 for elements g of K, u the
    representative with the same image of the coset (Schreier's lemma: Holt, Eick and O'Brien, section 4.1); random
    ones are taken until the order is right, #K divided by the length of the orbit."""
    n = G._n
    gens, size = gens_of(H), _g.order(H)
    for i, r in enumerate(c.reps):
        if size == 1:
            break
        if all(c.number(_product(r, g)) == i for g in gens):
            continue
        reps, orbit = {i: G._identity().images}, [i]
        for a in orbit:
            for g in gens:
                x = _product(reps[a], g)
                b = c.number(_product(r, x))
                if b not in reps:
                    _g._admit_points((len(orbit) + 1) * n)
                    reps[b] = x
                    orbit.append(b)
        size //= len(orbit)
        found, seed = [], 0
        while size > 1:
            seed += 1
            for g in _g._call(["random"], n, gens, count=8, seed=seed)["random"]:
                g = tuple(y + 1 for y in g)
                found.append(_product(g, _inv(reps[c.number(_product(r, g))])))
            if int(_g._call(["order"], n, found)["order"]) == size:
                break
        gens = found
    return _made(G, {"gens": [[y - 1 for y in g] for g in (gens if size > 1 else ())], "order": size}, H)


def CosetAction(*args):
    c, Q, f = _action("CosetAction", args)
    K = _core(c, *args)
    Q._quiet = _g.order(args[0]) // K._order
    return _m._multi([f, Q, K])


def CosetImage(*args):
    return _action("CosetImage", args)[1]


def CosetKernel(*args):
    c, Q, f = _action("CosetKernel", args)
    return _core(c, *args)


def Core(*args):
    """The largest normal subgroup of G in H: the elements that fix every coset."""
    _want("Core", args, "GG")
    G, H = args
    _covered("Core", G, H)
    if H is G:
        return G
    K = _core(_Cosets(G, H), G, H)
    return H if K._order == _g.order(H) else K


# ---- new groups

def AlternatingGroup(*args):
    if len(args) == 2 and isinstance(args[0], _m._Cat):
        if args[0] == "GrpFP" and _int(args[1]):
            raise _arg_error("AlternatingGroup", "AlternatingGroup of the category %s is not supported yet" % args[0])
        if args[0] not in ("GrpPerm",) or not _int(args[1]):
            raise _bad_types("AlternatingGroup", args, _m._call_pos("AlternatingGroup"))
        which, args = 2, args[1:]
    else:
        which = 1
    _want("AlternatingGroup", args, "n")
    if args[0] < 1:
        raise MagmaError("Argument %d (%d) should be >= 1" % (which, args[0]), "'AlternatingGroup'", True, _m._call_pos("AlternatingGroup"))
    return _m.Alt(args[0])


def Centre(*args):
    _want("Centre", args, "G")
    return center(args[0])


def _centralizing(gens, orbit, fixed):
    """The permutations of an orbit that commute with gens, as dictionaries: one is known by the image of the first point, a
    point that the stabilizer of the first one fixes (Dixon and Mortimer, section 4.2)."""
    b = orbit[0]
    for c in orbit:
        if c not in fixed:
            continue
        z, todo = {b: c}, [b]
        ok = True
        while todo and ok:
            a = todo.pop()
            for g in gens:
                x, y = g[a - 1], g[z[a] - 1]
                if x not in z:
                    z[x] = y
                    todo.append(x)
                elif z[x] != y:
                    ok = False
                    break
        if ok:
            yield z


def center(G):
    """On every orbit an element of the centre commutes with G.  Orbit by orbit, the permutations of the points so far that
    do, each of them kept when it is what some element of G does there."""
    _known(G)
    _used(G)
    n, gens = G._n, gens_of(G)
    if is_abelian(G):
        return G
    found, points = [{}], []
    for o in _all_orbits(G):
        if len(o) == 1:
            continue
        o = list(o)
        _g._admit_points(len(o) ** 2)
        stab = _g._call(["stabilizer"], n, gens, point=o[0] - 1)["stabilizer"]["gens"]
        here = list(_centralizing(gens, o, {c for c in o if all(g[c - 1] == c - 1 for g in stab)}))
        if len(found) * len(here) > _CENTRE_TRIES:
            return _g._SmallGroup(G).center()
        points += o
        at = {x: i for i, x in enumerate(points)}
        small = list(dict.fromkeys(tuple(at[g[x - 1]] for x in points) for g in gens))
        out = []
        for z in found:
            for w in here:
                u = {**z, **w}
                if all(x == y for x, y in u.items()) or _g._call(["contains"], len(points), [tuple(i + 1 for i in g) for g in small],
                                                                 g=[at[u[x]] for x in points])["contains"]:
                    out.append(u)
        found = out
    elements = [tuple(z.get(x, x) for x in range(1, n + 1)) for z in found]
    chosen, inside = [], {G._identity().images}
    for x in sorted(elements, key=lambda x: -_MPerm(G, x)._order()):
        if x not in inside:
            chosen.append(x)
            power, more = x, set(inside)
            while power not in inside:
                more.update(_product(y, power) for y in inside)
                power = _product(power, x)
            inside = more
    # (the generator of a centre of order 2 is no choice; those of a larger one aren't shown, as a Sylow subgroup's)
    return MPermGroup(n, chosen, len(elements), up=G, computed=len(elements) > 2 or _private(G))


def WreathProduct(*args):
    """G^m extended by H, which permutes the m blocks of G's points: H's generators on the blocks, then each of G's on the
    first block of each orbit of H (Dixon and Mortimer, section 2.6)."""
    _want("WreathProduct", args, "GG")
    G, H = args
    show_points(G)
    show_points(H)
    n, m = G._n, H._n
    firsts = [list(o)[0] for o in _g.orbits(H)] if not _private(H) else [min(o) for o in _all_orbits(H)]
    a, b = _used(G), _used(H)
    _g._admit_points(n * m * (1 + len(b) + len(a) * len(firsts)))
    one = tuple(range(1, n * m + 1))
    gens = [tuple((h[j] - 1) * n + i for j in range(m) for i in range(1, n + 1)) for h in b]
    for g in a:
        for j in firsts:
            s = (j - 1) * n
            gens.append(one[:s] + tuple(s + y for y in g) + one[s + n:])
    known = [X._order if isinstance(X, MPermGroup) else _g.order(X) for X in (G, H)]
    W = MPermGroup(n * m, gens, None if None in known else known[0] ** m * known[1], computed=_private(G) or _private(H))
    W.plain = True
    return _m._own_gens(W) if getattr(G, "own_gens", False) or getattr(H, "own_gens", False) else W


_CENTRE_TRIES = 4096  # (of a centre: how many elements one orbit may have to be tried for)


def _all_orbits(G):
    left, out = set(range(1, G._n + 1)), []
    while left:
        out.append(_g._orbit_of(gens_of(G), min(left)))
        left.difference_update(out[-1])
    return sorted(out, key=lambda o: (len(o), o[0]))
