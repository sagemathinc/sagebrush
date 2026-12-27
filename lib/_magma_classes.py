"""Magma mode's conjugacy classes of Sym(n) (ConjugacyClasses) and its
elliptic curves over finite fields (ChangeRing(E, GF(q))): lib/_magma.py's
signatures call into this module, loaded the first time one is used, so
that Magma mode's start doesn't carry it."""

import math as _math
import sys as _sys

import _magma as _m
from _magma import (MSeq, MTuple, MagmaError, _MPerm, _MSymGroup, _MDihedralGroup, _wrap, _global_name,
                    _bad_types, _gf_name)


def _term(c, mono):
    """c*mono as Magma prints a term: mono alone for c = 1, c alone for a
    constant."""
    return "%d" % c if not mono else mono if c == 1 else "%d*%s" % (c, mono)


def _curve_ff_refusals(cls, what):
    """The methods the elliptic curve intrinsics call (Conductor(E) is
    E.conductor()), each refusing in words for a curve ChangeRing made over
    a finite field."""
    for meth, name in (("a_invariants", "aInvariants"), ("b_invariants", "bInvariants"),
                       ("j_invariant", "jInvariant"), ("discriminant", "Discriminant"),
                       ("conductor", "Conductor"), ("cremona_label", "CremonaReference"),
                       ("torsion_order", "TorsionSubgroup"), ("ap", "TraceOfFrobenius"), ("rank", "Rank")):
        def refuse(self, *args, _name=name):
            raise MagmaError("%s of %s is not supported yet" % (_name, what), "'%s'" % _name)
        setattr(cls, meth, refuse)
    return cls


class _MEllFF:
    """An elliptic curve over GF(q) with a-invariants in the prime field
    (CrvEll[FldFin]), printed and counted as Magma's."""

    _lazy_magma_type = "CrvEll"

    def __init__(self, F, a):
        self.F, self.a = F, tuple(a)

    def __repr__(self):
        a1, a2, a3, a4, a6 = self.a
        lhs = "y^2" + "".join(" + " + _term(c, m) for c, m in ((a1, "x*y"), (a3, "y")) if c)
        rhs = "x^3" + "".join(" + " + _term(c, m) for c, m in ((a2, "x^2"), (a4, "x"), (a6, "")) if c)
        # (wrapped at 80 columns where it is printed, as any value)
        return "Elliptic Curve defined by %s = %s over %s" % (lhs, rhs, _gf_name(self.F))

    def __eq__(self, other):
        return isinstance(other, _MEllFF) and other.F is self.F and other.a == self.a

    def __hash__(self):
        return hash(("CrvEll", self.F.q, self.a))

    def _magma_card(self):
        # (over GF(p), counted by Sage mode's point counting; over GF(p^k)
        # from it: q + 1 - (alpha^k + beta^k), with alpha + beta = t and
        # alpha*beta = p, t = p + 1 - #E(GF(p)))
        import _sage_ec_ff as _ecff
        p, k = self.F.p, self.F.n
        N = _ecff._count(_ecff._Curve(self.a, p))
        t = p + 1 - N
        s0, s1 = 2, t
        for _ in range(k - 1):
            s0, s1 = s1, t * s1 - p * s0
        return self.F.q + 1 - s1


class _MPlaneCubic:
    """What ChangeRing makes of an elliptic curve over GF(q) whose
    reduction is singular (the model's discriminant is 0 there): as
    Magma's, a plane curve (CrvPln[FldFin]), the projective Weierstrass
    cubic in $.1, $.2, $.3; # of it is Bad argument types, as in Magma.
    Each is a curve in a projective plane of its own, so two are equal only
    when they are the same curve: two ChangeRings of one curve are two
    (C eq D is false, #{C, D} is 2), as Magma's."""

    _lazy_magma_type = "CrvPln"

    def __init__(self, F, a):
        self.F, self.a = F, tuple(a)

    def __repr__(self):
        a1, a2, a3, a4, a6 = self.a
        p = self.F.p
        # x^3 + a2 x^2 z - a1 xyz - y^2 z + a4 x z^2 - a3 y z^2 + a6 z^3, its
        # terms in Magma's (graded reverse lexicographic) order
        terms = ((1, "$.1^3"), (a2, "$.1^2*$.3"), (-a1, "$.1*$.2*$.3"), (-1, "$.2^2*$.3"),
                 (a4, "$.1*$.3^2"), (-a3, "$.2*$.3^2"), (a6, "$.3^3"))
        f = " + ".join(_term(c % p, m) for c, m in terms if c % p)
        return "Curve over %s defined by\n%s" % (_gf_name(self.F), _wrap(f, 0, 4))

    def __eq__(self, other):
        return other is self

    def __hash__(self):
        return id(self)

    def _magma_card(self):
        raise _bad_types("#", (self,))


_curve_ff_refusals(_MEllFF, "an elliptic curve over a finite field")
_curve_ff_refusals(_MPlaneCubic, "a plane curve")


def finite_curve(F, coeffs):
    """Only prime-field coefficients admit the trace recurrence above."""
    import _sage_ec_ff as _ecff
    a = [_m._ffsub.prime_value(F._magma_coerce(c)) for c in coeffs]
    if None in a:
        raise MagmaError("EllipticCurve with coefficients outside the prime field is not supported yet", "'EllipticCurve'")
    if len(a) == 2:
        a = [0, 0, 0] + a
    if not _ecff._Curve(a, F.p).discriminant():
        raise MagmaError("EllipticCurve of a singular model is not supported yet", "'EllipticCurve'")
    return _MEllFF(F, a)


def change_ring_curve(E, F):
    """Extend from a subfield, or reduce an integral model over the
    rationals (a plane cubic when the discriminant vanishes)."""
    if isinstance(E, _MEllFF):
        if E.F.p == F.p and F.n % E.F.n == 0:
            return _MEllFF(F, E.a)
        raise MagmaError("ChangeRing of an elliptic curve over a finite field is not supported yet", "'ChangeRing'")
    p = F.p
    a = [int(c) % p for c in E.a_invariants()]
    return _MPlaneCubic(F, a) if int(E.discriminant()) % p == 0 else _MEllFF(F, a)


# a class's share of the heap while ConjugacyClasses makes Sym(n)'s classes,
# at its peak (the partitions, the sort keys and the result together),
# conservatively: measured on node 24.21.0 at 763 to 975 bytes a class for n
# from 25 to 40 (less as n grows), so 2048, two collection elements' allowance
# (LIMIT-2209-1)
_CLASS_BYTES = 2048


def _classes_refusal(n, count, allow, group=None, each=_CLASS_BYTES):
    """The collection memory guard's refusal, for more classes than the
    allowance holds (count, or more than count)."""
    import _capacity
    e = _m._memory_error(_m._memguard.memory_guard("A list of more than %d conjugacy classes of %s" % (allow // each, group or "Sym(%d)" % n),
                                                   count * each, allow, "one collection",
                                                   fixed=_m._COLLECT_MAX == 10 ** 6))
    e.capacity = _capacity.capacity()
    return e


def _partition_count(n, stop):
    """The number of partitions of n (Sym(n)'s classes), counted, not
    listed; once more than stop, a number more than stop."""
    p = [1] + [0] * n
    for k in range(1, n + 1):
        for m in range(k, n + 1):
            p[m] += p[m - k]
        if p[n] > stop:
            break
    return p[n]


def _partitions(n):
    """The partitions of n, each a list of parts from the largest, one at a
    time (none kept)."""
    stack = [(n, n, [])]
    while stack:
        rest, top, parts = stack.pop()
        if rest == 0:
            yield parts
            continue
        for k in range(1, min(rest, top) + 1):
            stack.append((rest - k, k, parts + [k]))


class _MClasses(MSeq):
    """ConjugacyClasses(G): the sequence of tuples <order, length, rep>,
    printed as Magma prints it, as a table under a heading, until it is
    changed (C[1] := x, Append, Remove: then a sequence as any other, as in
    Magma; a copy, D := C, keeps the table)."""

    __slots__ = ("_G", "_classes_table")

    def _plain(self):
        self._classes_table = False

    def __setitem__(self, i, x):
        self._plain()
        MSeq.__setitem__(self, i, x)

    def __delitem__(self, i):
        self._plain()
        MSeq.__delitem__(self, i)

    def __iadd__(self, other):
        self._plain()
        return MSeq.__iadd__(self, other)

    def append(self, x):
        self._plain()
        MSeq.append(self, x)

    def extend(self, xs):
        self._plain()
        MSeq.extend(self, xs)

    def insert(self, i, x):
        self._plain()
        MSeq.insert(self, i, x)

    def pop(self, *i):
        self._plain()
        return MSeq.pop(self, *i)

    def remove(self, x):
        self._plain()
        MSeq.remove(self, x)

    def sort(self, **k):
        self._plain()
        MSeq.sort(self, **k)

    def reverse(self):
        self._plain()
        MSeq.reverse(self)

    def clear(self):
        self._plain()
        MSeq.clear(self)

    def _table_copy(self, t):
        """The copy _own made of it, t, as such a sequence (D := C keeps the
        table)."""
        c = _MClasses(t, t.universe, t.sample)
        for a in ("_inf", "_wit", "_null"):
            if hasattr(t, a):
                setattr(c, a, getattr(t, a))
        c._G, c._classes_table = self._G, self._classes_table
        return c

    def _table(self):
        """The table (Magma 2.18's layout): a heading naming the group if a
        variable holds it, then each class's order and length on one line
        and its representative on the next, a line wrapped at 80 columns
        indented by 12."""
        name = _global_name(self._G)
        head = "Conjugacy Classes" + (" of group %s" % name if name else "")
        blocks = []
        for i, (o, n, r) in enumerate(self, 1):
            blocks.append(("[%d]" % i).ljust(8) + "Order %-7d Length %-7d\n" % (o, n) + " " * 8 + _wrap("Rep " + repr(r), 8, 12) + "\n")
        return head + "\n" + "-" * len(head) + "\n" + "\n".join(blocks) + "\n"


class _ClassCount(_m._ValueNotModelled):
    """ConjugacyClasses(G) of an abelian group G whose classes Magma lists in an order, or with generators, not known
    here: a sequence of which only the length, G's order (each element is its own class), is known.  Whatever shows an
    entry, or depends on their order, is refused."""

    _lazy_magma_type = _lazy_ext_type = "SeqEnum"
    _count_only = True

    def __init__(self, count, group):
        _m._ValueNotModelled.__init__(self, "the order in which Magma lists the %d conjugacy classes of %s is not supported yet (their number is)"
                                      % (count, group), "'ConjugacyClasses'")
        self._count = count

    def __len__(self):
        return self._count

    _magma_index = _magma_contains = __iter__ = __contains__ = __getitem__ = __setitem__ = __delitem__ = __reversed__ = \
        __eq__ = __ne__ = __lt__ = __le__ = __gt__ = __ge__ = __hash__ = __add__ = __radd__ = __iadd__ = __copy__ = \
        __deepcopy__ = _m._ValueNotModelled._refuse


def _known(G, order):
    """What Magma knows of G once it has its classes: the order, and whether G is all of Sym(n), of degree 1 or 2 too
    (#G alone doesn't tell Magma that there)."""
    G._order, G._symmetric = order, order == _math.factorial(G.n)


def _is_abelian(gens):
    """Whether the generators (images) commute with one another."""
    return all(g[y - 1] == h[x - 1] for i, g in enumerate(gens) for h in gens[:i] for x, y in zip(g, h))


def number_of_classes(G):
    """The number of G's conjugacy classes: of Sym(n) the number of partitions of n (Dummit and Foote, 4.3), by
    Euler's recurrence with the pentagonal numbers; of an abelian group its order."""
    if not _m._is_sym(G):
        C = conjugacy_classes(G, True)
        if C is not None:
            return C
    p = [1]
    for m in range(1, G.n + 1):
        s, k = 0, 1
        while (j := k * (3 * k - 1) // 2) <= m:
            t = p[m - j] + (p[m - j - k] if j + k <= m else 0)
            s, k = s + t if k % 2 else s - t, k + 1
        p.append(s)
    return p[G.n]


def _classes_group(G):
    """The group the classes' representatives are in: the first variable's
    that holds a group equal to G (Magma's Sym(n) is one object: after G :=
    Sym(5), Sym(5)'s classes are of group G, their identity Id(G))."""
    main = _sys.modules.get("__main__")
    for k, v in (vars(main).items() if main is not None else ()):
        if not k.startswith("_") and isinstance(v, (_MSymGroup, _MDihedralGroup)) and v == G:
            return v
    return G


# ---- the classes of a cyclic permutation group (rewritten from public
# sources: Magma 2.18's printed answers).  Each element
# is its own class (D. S. Dummit and R. M. Foote, Abstract Algebra, 3rd ed.,
# sections 2.3 and 4.3).  Which generator of each subgroup Magma lists first,
# as its printed ConjugacyClasses, Base, StrongGenerators and element lists
# [x : x in G] show: it goes through the group's elements in the order of its
# stabilizer chain, and the first element of an order not yet met gives that
# order, and each divisor of it not yet met, its first class (itself, or its
# power).  The chain is the textbook's deterministic one (D. F. Holt, Handbook of
# Computational Group Theory, section 4.4.2); the elements here are exponents
# of one generator c, and a point stands for its place in its cycle of c, so
# that an exponent moves the points of a cycle of length L by itself mod L.

# (above this degree Magma's chain has random generators too, which one
# generator's powers don't depend on, and several generators' choice does;
# above this order its classes follow another rule, not found: the last
# order that agrees is 5000, the first that doesn't 5001)
_CHAIN_DEGREE = 100
_WALK_ORDER = 5000


def _cycles_of(images):
    """A permutation's cycles longer than 1, by their least points."""
    seen, out = set(), []
    for i in range(1, len(images) + 1):
        if i not in seen and images[i - 1] != i:
            z = []
            while i not in seen:
                seen.add(i)
                z.append(i)
                i = images[i - 1]
            out.append(z)
    return out


def _power(n, cycles, e):
    """The images of c^e, c of degree n given by its cycles."""
    p = list(range(1, n + 1))
    for z in cycles:
        k = e % len(z)
        for x, y in zip(z, z[k:] + z[:k]):
            p[x - 1] = y
    return p


def _exponent(g, cycles):
    """e with g = c^e, c given by its cycles (all the points c moves; g
    fixes the others), or None when there is none."""
    e, m = 0, 1
    for z in cycles:
        L, place = len(z), {x: i for i, x in enumerate(z)}
        k = place.get(g[z[0] - 1])
        if k is None or any(g[x - 1] != y for x, y in zip(z, z[k:] + z[:k])):
            return None
        d = _math.gcd(m, L)
        if (k - e) % d:
            return None
        e += m * ((k - e) // d * pow(m // d, -1, L // d) % (L // d))
        m = m // d * L
    return e


def _as_cyclic(n, gens):
    """(m, the cycles of c, the generators as exponents of c) for the group
    of order m that c generates, if these generators give one; else None."""
    c, m = tuple(range(1, n + 1)), 1
    for g in gens:
        o = _math.lcm(*(len(z) for z in _cycles_of(g)))
        if m % o:
            # an element of order lcm(m, o), if c and g commute: c^(m/a) g^(o/b),
            # a and b coprime divisors of m and o with a*b = lcm(m, o)
            a, b = m, o // _math.gcd(m, o)
            while (d := _math.gcd(a, b)) > 1:
                a, b = a // d, b * d
            b = _math.gcd(b, o)
            h, k = _power(n, _cycles_of(c), m // a), _power(n, _cycles_of(g), o // b)
            c, m = tuple(k[x - 1] for x in h), a * b
    cycles = _cycles_of(c)
    if _math.lcm(*(len(z) for z in cycles)) != m:
        return None
    moved, exps = {x for z in cycles for x in z}, []
    for g in gens:
        e = _exponent(g, cycles)
        if e is None or any(y != x and x not in moved for x, y in enumerate(g, 1)):
            return None
        exps.append(e)
    return m, cycles, exps


def _transversal(m, L, S):
    """{place: exponent} for the orbit of place 0 of a cycle of length L
    under S, breadth first: at each place every generator, then every
    generator's inverse."""
    rep = {0: 0}
    todo, moves = [0], S + [-s for s in S]
    for a in todo:
        for y in moves:
            b = (a + y) % L
            if b not in rep:
                rep[b] = (rep[a] + y) % m
                todo.append(b)
    return rep


def _chain(m, gens, orbits):
    """The transversals (lists of exponents) of the stabilizer chain of the
    cyclic group of order m the exponents gens give (distinct, none 0),
    orbits its cycles as (length, least point)."""
    def longest(s):
        # the first point of the longest cycles of s
        return min((z for z in orbits if s % z[0]), key=lambda z: (-(z[0] // _math.gcd(z[0], s)), z[1]))[0]

    def fixing(S, base):
        return [s for s in S if not any(s % L for L in base)]

    base, S = [], gens
    while S:
        # a point of one generator's longest cycle; of several generators,
        # the first of the points the fewest of them move
        base.append(longest(S[0]) if len(S) == 1 else min(
            (k, x, L) for L, x in orbits for k in (sum(s % L != 0 for s in S),) if k)[2])
        S = fixing(S, base)
    level = [fixing(gens, base[:i]) for i in range(len(base))]
    reps = [_transversal(m, L, T) for L, T in zip(base, level)]

    def residue(i):
        # the first Schreier generator of level i that the levels after it
        # don't hold, divided by what they do, and the level it stops at
        L, r = base[i], reps[i]
        for a, u in r.items():
            for x in level[i]:
                h, j = (u + x - r[(a + x) % L]) % m, i + 1
                while h and j < len(base) and h % base[j] in reps[j]:
                    h, j = (h - reps[j][h % base[j]]) % m, j + 1
                if h:
                    return h, j
        return None

    i = len(base) - 1
    while i >= 0:
        found = residue(i)
        if found is None:
            i -= 1
            continue
        h, j = found
        if j == len(base):
            base.append(longest(h))
            level.append([])
            reps.append({0: 0})
        for k in range(i + 1, j + 1):
            # (a generator added later extends an orbit: the old places by
            # it alone, the new ones by every generator)
            level[k].append(h)
            r, L = reps[k], base[k]
            old, todo = len(r), list(r)
            for t, a in enumerate(todo):
                for y in (h,) if t < old else level[k]:
                    b = (a + y) % L
                    if b not in r:
                        r[b] = (r[a] + y) % m
                        todo.append(b)
        i = j
    return [list(r.values()) for r in reps]


def _elements(m, levels, i=0):
    """The exponents in Magma's order: the stabilizer's elements, each
    times the transversal's in turn."""
    if i == len(levels):
        yield 0
        return
    for h in _elements(m, levels, i + 1):
        for u in levels[i]:
            yield (h + u) % m


def _first_of_order(m, elements):
    """{d: the exponent of the first class of order d}, d every divisor of m."""
    first, divisors = {}, [d for d in range(1, m + 1) if m % d == 0]
    for a in elements:
        o = m // _math.gcd(m, a)
        if o not in first:
            for d in divisors:
                if o % d == 0:
                    first.setdefault(d, a * (o // d) % m)
            if o == m:
                break
    return first


def _other_classes(G, count):
    """The classes of a permutation group G that isn't given as Sym(n) or as a dihedral group: an _MClasses,
    a _ClassCount where only their number is known, or None when G is all of Sym(n) (its classes follow below).
    With count, their number instead."""
    import _magma_groups as _g
    _g.show_points(G)
    n = G.n
    ident = tuple(range(1, n + 1))
    gens = [g for g in dict.fromkeys(tuple(g) for g in G.gens) if g != ident]
    cyclic = _as_cyclic(n, gens)
    if cyclic is None:
        # (Sym(n), n > 2, isn't abelian, and has odd permutations)
        if any(_MPerm(G, g)._sign() < 0 for g in gens) and _g.order(G) == _math.factorial(n):
            _known(G, G._order)
            return None
        if _is_abelian(gens):
            _known(G, _g.order(G))
            return G._order if count else _ClassCount(G._order, "an abelian group that is not cyclic")
        name = "NumberOfClasses" if count else "ConjugacyClasses"
        raise MagmaError("%s of a permutation group other than Sym(n) or an abelian group is not supported yet" % name, "'%s'" % name)
    m, cycles, exps = cyclic
    _known(G, m)
    if m > 1 and n == 2:
        return None
    if count:
        return m
    what = None
    if n == 3 and m == 3:
        # (Alt(3), whatever generates it: (1, 2, 3) first)
        cycles, exps = [[1, 2, 3]], [1]
    elif m > 2:
        # (whose choice depends on the generators)
        if _g._private(G) or getattr(G, "own_gens", False):
            what = "whose generators are Sagebrush's own choice"
    if m > _WALK_ORDER:
        what = "of order more than %d" % _WALK_ORDER
    elif n > _CHAIN_DEGREE and len(exps) > 1:
        what = "of degree more than %d with several generators" % _CHAIN_DEGREE
    if what:
        return _ClassCount(m, "a cyclic group " + what)
    # (admitted before any class is made: measured in a Node heap, a class of n points keeps about 10 n + 3200
    # bytes, and as much again is in use while they are made)
    allow, each = _m._COLLECT_MAX * _m._COLLECT_COST, 2 * _CLASS_BYTES + 24 * n
    if m * each > allow:
        raise _classes_refusal(n, m, allow, "a cyclic group of order %d" % m, each)
    if m * each >= _m._HEAP_CHECK_BYTES:
        _m._heap_admit(m * each, "A list of %d conjugacy classes of a cyclic group of order %d" % (m, m))
    if len(exps) == 1:
        elements = exps  # (its powers)
    else:
        elements = _elements(m, _chain(m, exps, [(len(z), z[0]) for z in cycles])) if exps else [0]
    first = _first_of_order(m, elements)
    C = _MClasses([MTuple([d, 1, _MPerm(G, _power(n, cycles, first[d] * j))])
                   for d in sorted(first) for j in range(1, d + 1) if _math.gcd(j, d) == 1])
    C._G, C._classes_table = G, True
    return C


def conjugacy_classes(G, count=False):
    """Sym(n)'s conjugacy classes, one for each cycle type, as Magma 2.18
    lists them: by the order of their elements, then by their length, then
    with the representative whose sequence of images is the larger first;
    each representative is the type's cycles from the longest, on 1, 2, ...
    in turn.  (Checked against Magma for every n up to 30; the same rule
    for any n.)  A dihedral
    group's representatives are those of Magma's own algorithm, not
    modelled (DihedralGroup(3) is Sym(3)).  With count, the number of a
    group's classes that isn't Sym(n) (None when it is after all)."""
    if isinstance(G, _MDihedralGroup) and G.n != 3:
        name = "NumberOfClasses" if count else "ConjugacyClasses"
        raise MagmaError("%s of a dihedral group is not supported yet" % name, "'%s'" % name)
    if not isinstance(G, (_MSymGroup, _MDihedralGroup)):
        C = _other_classes(G, count)
        if C is not None or count:
            return C
    n = G.n
    # (the classes are one collection, admitted before any is made by their
    # peak while they are made: _CLASS_BYTES each against the collection
    # allowance; whatever n, memory is the only bound)
    allow = _m._COLLECT_MAX * _m._COLLECT_COST
    count = _partition_count(n, allow // _CLASS_BYTES)
    if count * _CLASS_BYTES > allow:
        raise _classes_refusal(n, count, allow)
    H = _classes_group(G)
    # (each class's permutation made once, the one the result holds, and no
    # other copy of its images: the rows are sorted by the permutations'
    # own images, larger first, then (stably) by order and length, and
    # each row becomes its class's tuple in place, so the peak is about the
    # result itself; LIMIT-2209-1)
    rows = []
    for lam in _partitions(n):
        img, a, o = list(range(1, n + 1)), 1, 1
        size = _math.factorial(n)
        for k in lam:
            if k > 1:
                for j in range(k):
                    img[a + j - 1] = a + (j + 1) % k
                a += k
                o = o * k // _math.gcd(o, k)
        for k in set(lam):
            m = lam.count(k)
            size //= k ** m * _math.factorial(m)
        rows.append((o, size, _MPerm(H, img)))
    rows.sort(key=lambda t: t[2].images, reverse=True)
    rows.sort(key=lambda t: (t[0], t[1]))
    for i, (o, size, p) in enumerate(rows):
        rows[i] = MTuple([o, size, p])
    C = _MClasses(rows)
    del rows
    C._G, C._classes_table = H, True
    return C
