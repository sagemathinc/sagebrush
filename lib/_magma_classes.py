"""Magma mode's characters and conjugacy classes of permutation groups and its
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


_curve_ff_refusals(_MPlaneCubic, "a plane curve")


def change_ring_curve(E, F):
    """Extend from a subfield, or reduce an integral model over the
    rationals (a plane cubic when the discriminant vanishes)."""
    import _magma_curves
    if isinstance(E, _magma_curves.MCurveFF):
        return _magma_curves.change_ring(E, F)
    p = F.p
    a = [int(c) % p for c in E.a_invariants()]
    return _MPlaneCubic(F, a) if int(E.discriminant()) % p == 0 else _magma_curves.MCurveFF(F, a)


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

    __slots__ = ("_G", "_classes_table", "_own_order")
    _table_what = "the conjugacy classes"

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
        c = type(self)(t, t.universe, t.sample)
        for a in ("_inf", "_wit", "_null"):
            if hasattr(t, a):
                setattr(c, a, getattr(t, a))
        c._G, c._classes_table, c._own_order = self._G, self._classes_table, getattr(self, "_own_order", False)
        return c

    def _table(self):
        """The table (Magma 2.18's layout): a heading naming the group if a
        variable holds it, then each class's order and length on one line
        and its representative on the next, a line wrapped at 80 columns
        indented by 12.  A list in an order of our own says so under the
        heading."""
        name = _global_name(self._G)
        head = "Conjugacy Classes" + (" of group %s" % name if name else "")
        blocks = []
        for i, (o, n, r) in enumerate(self, 1):
            blocks.append(("[%d]" % i).ljust(8) + "Order %-7d Length %-7d\n" % (o, n) + " " * 8 + _wrap("Rep " + repr(r), 8, 12) + "\n")
        own = "(Sagebrush's own order and representatives, not Magma's)\n" if getattr(self, "_own_order", False) else ""
        return head + "\n" + "-" * len(head) + "\n" + own + "\n".join(blocks) + "\n"


class _ClassCount(_m._ValueNotModelled):
    """ConjugacyClasses(G) of an abelian group G whose classes Magma lists in an order, or with representatives, not known
    here, or of a group whose list (why) needs too much memory: a sequence of which only the length is known.  Whatever shows an
    entry, or depends on their order, is refused."""

    _lazy_magma_type = _lazy_ext_type = "SeqEnum"
    _count_only = True

    def __init__(self, count, group, why=None):
        _m._ValueNotModelled.__init__(self, why or "the order in which Magma lists the %d conjugacy classes of %s is not supported yet (their number is)"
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
    return _partition_numbers(G.n)[G.n]


def _partition_numbers(n):
    """The numbers of partitions of 0, 1, ..., n."""
    p = [1]
    for m in range(1, n + 1):
        s, k = 0, 1
        while (j := k * (3 * k - 1) // 2) <= m:
            t = p[m - j] + (p[m - j - k] if j + k <= m else 0)
            s, k = s + t if k % 2 else s - t, k + 1
        p.append(s)
    return p


# ---- the classes of Alt(n), n > 3.  A class of Sym(n) whose elements are even is one class of Alt(n), or two of the same
# size: two exactly when its cycles have odd lengths, all different (then only even permutations commute with its elements;
# Dummit and Foote, 4.3, exercises on Alt(n); James and Kerber, The Representation Theory of the Symmetric Group, 1.2).
# An odd permutation carries one of the two to the other.

def _alternating_count(n):
    """The number of classes of Alt(n).  Let p be the number of partitions of n and d that of its partitions into
    different odd parts.  p = even + odd types, and even - odd = d, so that the classes are (p + d)/2 + d.  And
    (-1)^n d is the sum of (-1)^k p(n - k^2) over all integers k: the product over m of (1 - x^(2m-1)) is that of
    1/(1 - x^m) times Gauss's sum of (-1)^k x^(k^2) (G. E. Andrews, The Theory of Partitions, corollary 2.10)."""
    p = _partition_numbers(n)
    d = p[n] + 2 * sum((-1) ** k * p[n - k * k] for k in range(1, _math.isqrt(n) + 1))
    return (p[n] + 3 * abs(d)) // 2


def _alternating_classes(G):
    """The classes of G = Alt(n), n > 3, in Sagebrush's own order: as Sym(n)'s, by the order of their elements, then by
    length, then with the larger sequence of images first; of a cycle type's two classes that of the type's own
    representative, 1, 2, ... in turn, comes first, and the other's is the same with 1 and 2 exchanged."""
    n = G.n
    allow = _m._COLLECT_MAX * _m._COLLECT_COST
    # (at least half of Sym(n)'s: refused without listing any)
    least = _partition_count(n, 2 * (allow // _CLASS_BYTES) + 1) // 2
    count = least if least * _CLASS_BYTES > allow else _alternating_count(n)
    if count * _CLASS_BYTES > allow:
        raise _classes_refusal(n, count, allow, "Alt(%d)" % n)
    rows = []
    for o, size, img, lam in _cycle_types(n):
        if (n - len(lam)) % 2 == 0:
            split = all(k % 2 for k in lam) and len(set(lam)) == len(lam)
            rows.append((o, size // 2 if split else size, _MPerm(G, img), split))
    rows.sort(key=lambda t: t[2].images, reverse=True)
    rows.sort(key=lambda t: (t[0], t[1]))
    out = []
    for o, size, p, split in rows:
        out.append(MTuple([o, size, p]))
        if split:
            swap = {1: 2, 2: 1}
            img = [swap.get(y, y) for y in p.images]
            img[0], img[1] = img[1], img[0]
            out.append(MTuple([o, size, _MPerm(G, img)]))
    C = _own_list(G, out)
    C._own_order = n > _ALTERNATING_CHECKED
    return C


# (up to this n the list is the one a recorded run of Magma 2.18-5 gives; for a larger n the same rule, not compared)
_ALTERNATING_CHECKED = 9


def _own_list(G, rows):
    """The classes rows of G, in an order of our own."""
    C = _MClasses(rows)
    C._G, C._classes_table, C._own_order = G, True, True
    return C


def _own_row(images, size):
    return _math.lcm(*(len(z) for z in _cycles_of(images))), size, images


def _own_classes(G, count, rows):
    """The count classes of G, each the order of its elements, its length and an element's images, in an order of our own:
    by the order of their elements, then by length, then as they come."""
    allow, each = _m._COLLECT_MAX * _m._COLLECT_COST, 2 * _CLASS_BYTES + 24 * G.n
    if count * each > allow:
        return _ClassCount(count, None, "a list of the %d conjugacy classes of a group of degree %d needs about %d MB, more than the %d MB Sagebrush "
                                        "allows for one collection here (their number is known)" % (count, G.n, count * each >> 20, allow >> 20))
    if count * each >= _m._HEAP_CHECK_BYTES:
        _m._heap_admit(count * each, "A list of %d conjugacy classes of a group of degree %d" % (count, G.n))
    out = [MTuple([o, size, _MPerm(G, g)]) for o, size, g in rows]
    out.sort(key=lambda t: (t[0], t[1]))
    return _own_list(G, out)


def _dihedral_classes(G):
    """The classes of DihedralGroup(n), n > 3, r and s its generators: of r^k and r^-k for k up to n/2, and of the
    reflections s, and for n even r*s (Dummit and Foote, 4.3)."""
    n = G.n
    r, s = (p.images for p in G._gens())
    points = tuple(range(1, n + 1))
    for k in range(n // 2 + 1):
        # (r = (1, 2, ..., n))
        yield n // _math.gcd(n, k), 1 if k == 0 or 2 * k == n else 2, points[k:] + points[:k]
    if n % 2:
        yield 2, n, s
    else:
        yield 2, n // 2, s
        yield 2, n // 2, tuple(s[x - 1] for x in r)


def _cycle_types(n):
    """For each partition of n: the order of Sym(n)'s elements with these cycle lengths, their number, the images of
    the one whose cycles are, from the longest, on 1, 2, ... in turn, and the partition."""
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
        yield o, size, img, lam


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
        if all(_MPerm(G, g)._sign() > 0 for g in gens) and 2 * _g.order(G) == _math.factorial(n):
            _known(G, G._order)
            return _alternating_count(n) if count else _alternating_classes(G)
        classes = _g._call(["classes"], n, gens)["classes"]
        _known(G, _g.order(G))
        return len(classes) if count else _own_classes(G, len(classes), (_own_row([x + 1 for x in g], int(size)) for g, size in classes))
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
    for any n.)  Alt(n)'s are in an order of our own (_alternating_classes), and so are
    those of a dihedral group (DihedralGroup(3) is Sym(3)) and of any other
    that isn't abelian (_own_classes).  With count, the number of a
    group's classes that isn't Sym(n) (None when it is after all)."""
    if isinstance(G, _MDihedralGroup) and G.n != 3:
        # (the identity, for n even the half turn, the other rotations in pairs, and the reflections in one class or two)
        classes = (G.n + 3) // 2 if G.n % 2 else G.n // 2 + 3
        return classes if count else _own_classes(G, classes, _dihedral_classes(G))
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
    for o, size, img, _ in _cycle_types(n):
        rows.append((o, size, _MPerm(H, img)))
    rows.sort(key=lambda t: t[2].images, reverse=True)
    rows.sort(key=lambda t: (t[0], t[1]))
    for i, (o, size, p) in enumerate(rows):
        rows[i] = MTuple([o, size, p])
    C = _MClasses(rows)
    del rows
    C._G, C._classes_table = H, True
    return C


def _character_index(i, size):
    if not _m._int_index(i) or not 1 <= i <= size:
        if _m._int_index(i):
            raise _m._Fault("The index of a character's value must be from 1 to %d, not %d" % (size, i), "'[]'", True)
        raise _m._Refusal("an index of a character that is no integer is not supported yet; use one from 1 to %d" % size, "'[]'")
    return i - 1


class _Character:
    """A class function in the shared library's order of classes, shown in the table's order; its values are in the
    cyclotomic field of order n, the table's (_order)."""

    _lazy_magma_type = _lazy_ext_type = "AlgChtrElt"
    _applies = True  # (x(g), lib/_magma.py _magma_callable)

    def __init__(self, chi, columns, n):
        self.chi, self.columns, self.n, self._field = chi, columns, n, 0

    def _order(self):
        """The order of the values' field: the table's, or where Magma mode has no cyclotomic field of that degree, the
        least that has this character's values; None where it has none of that degree either (each value is then in the
        least field that has it)."""
        from _sage_characters import _cyclotomic_coordinates
        from _sage_nf import _prime_divisors
        if self._field == 0:
            for n in (self.n, None):
                if n is None:
                    n = _math.lcm(*(len(_cyclotomic_coordinates(x)) for x in self.chi._entries))
                degree = n
                for p in _prime_divisors(n):
                    degree = degree // p * (p - 1)
                if degree <= _m._CYCLO_DEGREE_MAX:
                    self._field = n
                    break
            else:
                self._field = None
        return self._field

    def _value(self, j):
        from _sage_characters import _cyclotomic_coordinates, _embed
        c = _cyclotomic_coordinates(self.chi._entries[j])
        n = self._order() or len(c)
        return _m.CyclotomicField(n)._from_model(_embed(c, n))

    def __repr__(self):
        # (values in a field too large for Magma mode's arithmetic can still be shown)
        known = self._order() is not None
        return "( " + ", ".join(str(self._value(j)) if known else str(self.chi._entries[j]).replace("zeta", "zeta_") for j in self.columns) + " )"

    def _require_same_group(self, other, name):
        if self.chi.domain() != other.chi.domain():
            raise _m._Fault("The two characters must be of the same group", "'%s'" % name, True)

    def __add__(self, other):
        if not isinstance(other, _Character):
            raise _m._Refusal("the sum of a character and something else is not supported yet; add a character of the same group", "'+'")
        self._require_same_group(other, "+")
        return _Character(self.chi + other.chi, self.columns, _math.lcm(self.n, other.n))

    def __pow__(self, exponent):
        if _m._int(exponent) and exponent < 0 and not all(self.chi):
            raise _m._Fault("Argument 1, a character with a value 0, has no negative powers", "'^'", True)
        if not _m._int(exponent) or exponent < 0:
            raise _m._Refusal("this power of a character is not supported yet; use an integer exponent, not negative", "'^'")
        return _Character(self.chi ** exponent, self.columns, self.n)

    def __neg__(self):
        return self._times(-1)

    def __sub__(self, other):
        if not isinstance(other, _Character):
            raise _m._Refusal("the difference of a character and something else is not supported yet; subtract a character of the same group", "'-'")
        self._require_same_group(other, "-")
        return self + other._times(-1)

    def __radd__(self, other):
        raise _m._Refusal("the sum of something else and a character is not supported yet; add a character of the same group", "'+'")

    def __rsub__(self, other):
        raise _m._Refusal("the difference of something else and a character is not supported yet; subtract a character of the same group", "'-'")

    def _times(self, k):
        return _Character(self.chi * k, self.columns, self.n)

    def __rmul__(self, k):
        if not _m._int(k):
            raise _m._Refusal("the product of something else and a character is not supported yet; multiply by an integer or a character", "'*'")
        return self._times(int(k))

    def __truediv__(self, other):
        raise _m._Refusal("Division of a character is not supported yet.", "'/'")

    def __mul__(self, other):
        if _m._int(other):
            return self._times(int(other))
        if not isinstance(other, _Character):
            raise _m._Refusal("this product of a character is not supported yet; multiply by an integer or a character of the same group", "'*'")
        self._require_same_group(other, "*")
        return _Character(self.chi * other.chi, self.columns, _math.lcm(self.n, other.n))

    def __call__(self, g):
        S = self.chi.domain()
        if not isinstance(g, _MPerm) or len(g.images) != S.degree():
            if isinstance(g, _MPerm):
                raise _m._Fault("The permutation must be an element of the character's group", "character application")
            raise _m._Refusal("a character of something that is no permutation is not supported yet; use an element of its group, of degree %d" % S.degree(), "'( ... )'")
        try:
            return self._value(S._class_index(S(list(g.images))))
        except ValueError:
            raise _m._Fault("The permutation must be an element of the character's group", "character application") from None

    def _magma_degree(self):
        return int(self.chi.degree())

    def _magma_index(self, i):
        return self._value(self.columns[_character_index(i, len(self.columns))])

    def __eq__(self, other):
        return isinstance(other, _Character) and self.chi == other.chi

    def __hash__(self):
        return hash(self.chi)


class _CharacterTable(_MClasses):
    """CharacterTable(G): the sequence of the characters, printed as a table in a layout of our own (one row a line) until it
    is changed."""

    _table_what = "a character table"

    def __init__(self, rows, universe=None, sample=None):
        MSeq.__init__(self, rows, universe, sample)
        self._G, self._classes_table, self._own_order = None, True, True

    def _table(self):
        return "\n".join(map(repr, self))


def character_table(G):
    """The irreducible characters of a permutation group, in an order of our own: by degree, the trivial one first, then as the
    shared library has them (of Sym(n), from the partition (n) down).  The columns are ConjugacyClasses' where that lists
    the classes; else they go by the order of their elements, then by length."""
    if getattr(G, "_marked", False):
        raise MagmaError("CharacterTable of a quotient group is not supported yet", "'CharacterTable'")
    from sage_permgroup import AlternatingGroup, PermutationGroup, SymmetricGroup
    import _magma_groups as _g
    listed = conjugacy_classes(G)
    if _m._is_sym(G) or getattr(G, "_symmetric", False):
        S = SymmetricGroup(G.n)
    elif G.n > 3 and 2 * _g.order(G) == _math.factorial(G.n):
        S = AlternatingGroup(G.n)
    else:
        S = PermutationGroup([list(g) for g in _g.gens_of(G)], domain=list(range(1, G.n + 1)))
    if isinstance(listed, _ClassCount):
        classes = S._classes()
        columns = sorted(range(len(classes)), key=lambda j: (int(classes[j][0].order()), int(classes[j][1])))
    else:
        # (the class of each representative, not its order and size alone: those need not tell two classes apart)
        columns = [S._class_index(S(list(c[2].images))) for c in listed]
    n = S._character_data()[0]._cyclotomic_order
    chars = S.irreducible_characters()
    if isinstance(S, SymmetricGroup):
        # (the library's run from the sign's partition to the trivial one's)
        chars.reverse()
    chars.sort(key=lambda c: (int(c.degree()), any(x != 1 for x in c)))
    return _CharacterTable([_Character(c, columns, n) for c in chars])


def inner_product(x, y):
    x._require_same_group(y, "InnerProduct")
    return _m._qelt(int(x.chi.scalar_product(y.chi)))  # (an element of the rational field, whole as it is)
