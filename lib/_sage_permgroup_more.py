"""More of Sage's permutation groups (sage_permgroup): cosets, orbits and
stabilizers of tuples and sets, subgroups, intersections, and the memory
admission of a group's generators.

Permutations are tuples of 0-based images here, and x*y applies x first:
(x*y)[i] = y[x[i]].
"""


def admission(what):
    """admit(need) for one operation: it raises the memory guard's error when
    need (in bytes) is past what Sagebrush allows it here."""
    from _capacity import capacity, effective_guard_bytes
    from _memguard import memory_guard
    record = capacity()
    allowance = effective_guard_bytes(record)

    def admit(need):
        if allowance is None or need > allowance:
            raise memory_guard(what, need, allowance or 0, "this group operation", record=record,
                               unmeasured="no memory figure" if allowance is None else None)

    return admit


def _mul(x, y):
    return tuple([y[i] for i in x])


def _inv(x):
    out = [0] * len(x)
    for i, y in enumerate(x):
        out[y] = i
    return tuple(out)


def _pad(x, n):
    return tuple(x) + tuple(range(len(x), n))


def _gens(G, n=None):
    """The generators' images, in the order gens() lists them."""
    return [_pad(g._im, G._n if n is None else n) for g in G.gens()]


def _engine(n, gens, what, **args):
    from sage_permgroup import _call
    return _call("perm_group", n=n, gens=[list(g) for g in gens] or [list(range(n))], what=[what], **args)[what]


def _contains(n, big, small):
    """Is <small> a subgroup of <big>?"""
    return _engine(n, big, "is_subgroup", sub=[list(g) for g in small] or [list(range(n))])


def _elements(G, admit, each):
    """The elements' images, after admitting `each` bytes for every one."""
    order = int(G.order())
    admit(order * each)
    return [tuple(g) for g in G._q("elements", limit=order)]


def _need_group(H):
    from sage_permgroup import PermutationGroup
    if not isinstance(H, PermutationGroup):
        raise TypeError("expected a permutation group, not %r" % (H,))


# ------------------------------------------------------------------ cosets

def cosets(G, S, side):
    if side not in ("right", "left"):
        raise ValueError("side must be 'right' or 'left', not %r" % (side,))
    _need_group(S)
    n = max(G._n, S._n)
    if not _contains(n, _gens(G, n), _gens(S, n)):
        raise ValueError("%s is not a subgroup of %s" % (S, G))
    n = G._n
    elements = sorted(_elements(G, admission("The cosets of a permutation group"), 512 + 64 * n))
    members = sorted(_pad(h, n)[:n] for h in S._q("elements", limit=int(S.order())))
    seen, out = set(), []
    for g in elements:
        if g in seen:
            continue
        # g is the least element of its right coset; its inverse
        # represents the left coset of the inverses.
        coset = [_mul(h, g) for h in members]
        seen.update(coset)
        if side == "left":
            t = _inv(g)
            coset = [_mul(t, h) for h in members]
        out.append(coset)
    if side == "left":
        out.sort(key=lambda c: c[0])
    return [[G._elt(x) for x in c] for c in out]


# ----------------------------------------------- tuples and sets of points

def _positions(G, points):
    """The 0-based positions of points in the group's domain."""
    where = {x: i for i, x in enumerate(G.domain())}
    out = []
    for x in points:
        # (2.0 is the point 2, as in Sage)
        try:
            i = where.get(x)
        except TypeError:
            i = None
        if i is None:
            raise ValueError("%s is not part of the domain" % (x,))
        out.append(i)
    return out


def orbit(G, seed, action):
    from sage_all import GAPError
    if action not in ("OnTuples", "OnSets"):
        raise NotImplementedError("the orbit for the action %r is not supported in Sagebrush" % (action,))
    hash(seed)
    seed = tuple(_positions(G, seed))
    gens = _gens(G)
    labels = list(G.domain())
    if action == "OnSets":
        if len(set(seed)) != len(seed):
            raise GAPError("OnSets: a point is repeated in the set")
        seed = tuple(sorted(seed))
    admit = admission("An orbit on %s of points" % ("tuples" if action == "OnTuples" else "sets"))
    each = 512 + 128 * len(seed)
    seen, out = {seed}, [seed]
    for x in out:
        for g in gens:
            y = tuple([g[i] for i in x])
            if action == "OnSets":
                y = tuple(sorted(y))
            if y not in seen:
                if not len(out) % 1024:
                    admit((len(out) + 1024) * each)
                seen.add(y)
                out.append(y)
    if action == "OnTuples":
        return tuple(tuple(labels[i] for i in x) for x in out)
    from _sage_combinat import Set
    return tuple(Set([labels[i] for i in x]) for x in out)


def set_stabilizer(G, points, action):
    from sage_all import GAPError
    if action != "OnSets":
        raise ValueError("the action must be 'OnPoints' or 'OnSets', not %r" % (action,))
    points = _positions(G, points)
    if len(set(points)) != len(points):
        raise GAPError("OnSets: a point is repeated in the set")
    n = G._n
    # (the same group stabilizes the complement)
    inside = set(points) if 2 * len(points) <= n else set(range(n)) - set(points)
    if not inside:
        return G.subgroup(G.gens())

    def choose(orbits):
        moved = [b for b in inside if len(orbits[0][b]) > 1]
        return min(moved, key=lambda b: (len(orbits[0][b] & inside), b)) if moved else None

    chain, rest = _chain(n, [_gens(G)], choose)

    def images(level, state):
        (orbit,), (g,) = chain[level][1], state
        return [c for c in (g[x] for x in orbit) if c in inside]

    def accept(state):
        # (the points of the set outside the base are checked here)
        return state[0] if all(state[0][x] in inside for x in inside) else None

    gens, index = _search(n, chain, images, accept)
    # The elements fixing every point of the set are in the stabilizer.
    H = G.subgroup([G._elt(g) for g in _reduced(n, rest[0] + gens)])
    if int(H.order()) != index * _order(n, rest[0]):
        raise ArithmeticError("the set stabilizer's generators have the wrong order")
    return H


# ----------------------------------------------------- the backtrack search
#
# Subgroups of G (or of G and K) defined by a property of their elements are
# found by a depth-first search over the images of a base, which finds the
# subgroup's own stabilizer chain from the last level up: C. C. Sims,
# "Computation with permutation groups" (1971); D. F. Holt, B. Eick and
# E. A. O'Brien, Handbook of Computational Group Theory (2005), section 4.6;
# A. Seress, Permutation Group Algorithms (2003), chapter 9.  At a level, the
# elements found so far act on the images still to try, so one failure
# excludes a whole orbit of them. Below that level one element of each coset
# of the subgroup known there is enough, the one with the least base images:
# where that subgroup's stabilizer of the points before b takes b to a later
# base point, the later point's image must be the larger (Seress, section 9.1).

def _order(n, gens):
    return int(_engine(n, gens, "order"))


def _point_orbit(gens, b):
    seen, out = {b}, [b]
    for x in out:
        for g in gens:
            if g[x] not in seen:
                seen.add(g[x])
                out.append(g[x])
    return out


def _orbit_sets(n, gens):
    out = [None] * n
    for b in range(n):
        if out[b] is None:
            o = _point_orbit(gens, b)
            s = frozenset(o)
            for x in o:
                out[x] = s
    return out


def _transversal(n, gens, b):
    """{x: an element taking b to x} over the orbit of b."""
    out, todo = {b: tuple(range(n))}, [b]
    for x in todo:
        t = out[x]
        for g in gens:
            y = g[x]
            if y not in out:
                out[y] = _mul(t, g)
                todo.append(y)
    return out


def _chain(n, groups, choose):
    """Stabilizer chains of the groups along one base, whose next point is
    choose([each group's orbits, by point]), None at the end: the levels
    (point, [each group's transversal]) and the last stabilizers' generators."""
    admit = admission("The stabilizer chains of a permutation group search")
    levels, entries = [], 0
    while True:
        b = choose([_orbit_sets(n, gens) for gens in groups])
        if b is None:
            return levels, groups
        entries += sum(len(_point_orbit(gens, b)) for gens in groups)
        admit(entries * (128 + 16 * n))
        levels.append((b, [_transversal(n, gens, b) for gens in groups]))
        groups = [[tuple(g) for g in _engine(n, gens, "stabilizer", point=b)["gens"]] for gens in groups]


def _search(n, chain, images, accept):
    """Generators and the index over the last stabilizers of the subgroup
    whose elements have base images in images(level, state), the state
    holding each group's element so far, and pass accept(state) at the end
    (the element, or None)."""

    # below[j]: the earlier base points that the subgroup found takes to the
    # j-th while it fixes the points before them
    below = [[] for _ in chain]

    def descend(level, state):
        # (an explicit stack: a base can be longer than the recursion limit)
        stack = []
        while True:
            if level == len(chain):
                g = accept(state)
                if g is not None:
                    return g
            else:
                least = max((state[0][b] for b in below[level]), default=-1)
                stack.append((level, state, iter([c for c in images(level, state) if c > least])))
            while stack:
                level, state, todo = stack[-1]
                c = next(todo, None)
                if c is not None:
                    state = step(level, state, c)
                    level += 1
                    break
                stack.pop()
            else:
                return None

    def step(level, state, c):
        # the elements taking this base point to c and the earlier ones
        # where the state's elements take them
        return tuple(_mul(t[g.index(c)], g) for t, g in zip(chain[level][1], state))

    identity = tuple(tuple(range(n)) for _ in (chain[0][1] if chain else ()))
    gens, order = [], 1
    for level in range(len(chain) - 1, -1, -1):
        b = chain[level][0]
        reached, failed = {b}, set()
        for c in images(level, identity):
            if c in reached or c in failed:
                continue
            g = descend(level + 1, step(level, identity, c))
            if g is None:
                failed.update(_point_orbit(gens, c))
            else:
                gens.append(g)
                reached = set(_point_orbit(gens, b))
        for later in range(level + 1, len(chain)):
            if chain[later][0] in reached:
                below[later].append(b)
        order *= len(reached)
    return gens, order


def _reduced(n, gens):
    """The generators, in order, that the earlier ones don't generate."""
    out = []
    for g in gens:
        if any(i != x for i, x in enumerate(g)) and not (out and _contains(n, out, [g])):
            out.append(tuple(g))
    return out


# ----------------------------------------------------------- intersection

def intersection(G, K):
    from sage_permgroup import PermutationGroup
    _need_group(K)
    for H in (G, K):
        if any(x != i for i, x in enumerate(H.domain(), 1)):
            raise NotImplementedError("the intersection of groups on other points than 1, ..., n is not supported in Sagebrush")
    n = max(G._n, K._n)
    a, b = _gens(G, n), _gens(K, n)
    order = None
    if _contains(n, b, a):
        gens = a
    elif _contains(n, a, b):
        gens = b
    else:
        def choose(orbits):
            # the point with the fewest common images; a point only one
            # group moves is fixed first
            moved = [x for x in range(n) if len(orbits[0][x]) > 1 or len(orbits[1][x]) > 1]
            return min(moved, key=lambda x: min(len(orbits[0][x]), len(orbits[1][x]))) if moved else None

        chain, _ = _chain(n, [a, b], choose)

        def images(level, state):
            first, second = chain[level][1]
            other = {state[1][x] for x in second}
            return [c for c in (state[0][x] for x in first) if c in other]

        gens, order = _search(n, chain, images, lambda state: state[0] if state[0] == state[1] else None)
        gens = _reduced(n, gens)
        if _order(n, gens) != order:
            raise ArithmeticError("the intersection's generators have the wrong order")
    # (the domain ends at the last point moved, as Sage's)
    degree = max((i + 1 for g in gens for i, x in enumerate(g) if i != x), default=1)
    return PermutationGroup([list(range(1, degree + 1)) if not any(i != x for i, x in enumerate(g))
                             else [x + 1 for x in g[:degree]] for g in gens], canonicalize=False)


# --------------------------------------------------------------- subgroups

class _Table:
    """A group's elements numbered from 0 (the identity), with right
    multiplication by an element, as a list, made when first needed."""

    def __init__(self, G, what):
        self.admit = admission(what)
        n = G._n
        e = tuple(range(n))
        self.elements = _elements(G, self.admit, 512 + 32 * n)
        self.elements.remove(e)
        self.elements.insert(0, e)
        self.number = {x: i for i, x in enumerate(self.elements)}
        self.used = len(self.elements) * (512 + 32 * n)
        self.right = {}
        self.gens = [self.number[g] for g in dict.fromkeys(_gens(G)) if g != e]
        self.conjugation = []
        for g in self.gens:
            self.charge(16 * len(self.elements))
            y, t = self.elements[g], _inv(self.elements[g])
            self.conjugation.append([self.number[_mul(_mul(t, x), y)] for x in self.elements])

    def charge(self, need):
        self.used += need
        self.admit(self.used)

    def times(self, g):
        if g not in self.right:
            self.charge(16 * len(self.elements))
            y = self.elements[g]
            self.right[g] = [self.number[_mul(x, y)] for x in self.elements]
        return self.right[g]

    def closure(self, gens):
        """The subgroup generated, as a set of numbers."""
        tables = [self.times(g) for g in gens]
        seen, todo = {0}, [0]
        half = len(self.elements) // 2
        for x in todo:
            for t in tables:
                y = t[x]
                if y not in seen:
                    seen.add(y)
                    todo.append(y)
            if len(todo) > half:
                # (by Lagrange's theorem)
                return frozenset(range(len(self.elements)))
        return frozenset(seen)

    def orbit(self, x, tables):
        seen, todo = {x}, [x]
        for y in todo:
            for t in tables:
                if t[y] not in seen:
                    seen.add(t[y])
                    todo.append(t[y])
        return todo


def _prime_power_order(x):
    from math import lcm
    seen, order = set(), 1
    for i in range(len(x)):
        size = 0
        while i not in seen:
            seen.add(i)
            i = x[i]
            size += 1
        order = lcm(order, size or 1)
    if order == 1:
        return 0
    p = next((d for d in range(2, int(order ** 0.5) + 1) if order % d == 0), order)
    m = order
    while m % p == 0:
        m //= p
    return order if m == 1 else 0


def subgroups(G):
    """One subgroup of each conjugacy class is extended by the cyclic
    subgroups of prime power order, which generate every subgroup, and the
    class of each new group is entered with it (J. Neubueser, "Untersuchungen
    des Untergruppenverbandes endlicher Gruppen auf einer
    programmgesteuerten elektronischen Dualmaschine", Numer. Math. 2 (1960),
    280-292)."""
    table = _Table(G, "The subgroups of a permutation group")
    cyclic, covered = [], set()
    for i, x in enumerate(table.elements):
        if i not in covered:
            order = _prime_power_order(x)
            if order:
                powers, y = [], x
                for k in range(1, order):
                    powers.append((k, table.number[y]))
                    y = _mul(y, x)
                p = next(d for d in range(2, order + 1) if order % d == 0)
                covered.update(j for k, j in powers if k % p)
                cyclic.append(i)
    trivial = frozenset((0,))
    seen, classes = {trivial}, [[(trivial, ())]]
    for cls in classes:
        base, gens = cls[0]
        # Elements conjugate under the subgroup extend it to the same group.
        tried = set()
        acts = []
        for g in gens:
            y, t = table.elements[g], _inv(table.elements[g])
            acts.append((t, y))
        for z in cyclic:
            if z in base or z in tried:
                continue
            todo = [z]
            tried.add(z)
            for w in todo:
                for t, y in acts:
                    v = table.number[_mul(_mul(t, table.elements[w]), y)]
                    if v not in tried:
                        tried.add(v)
                        todo.append(v)
            H = table.closure(gens + (z,))
            if H in seen:
                continue
            new = [(H, gens + (z,))]
            seen.add(H)
            table.charge(512 + 80 * len(H))
            for K, kgens in new:
                for t in table.conjugation:
                    C = frozenset([t[x] for x in K])
                    if C not in seen:
                        table.charge(512 + 80 * len(C))
                        seen.add(C)
                        new.append((C, tuple([t[x] for x in kgens])))
            classes.append(new)
    classes.sort(key=lambda c: (len(c[0][0]), len(c)))
    return [_made(G, table, gens, len(H)) for cls in classes for H, gens in cls]


def _made(G, table, gens, order):
    H = G.subgroup([G._elt(table.elements[g]) for g in gens])
    H._cache["order"] = str(order)
    return H


def normal_subgroups(G):
    """The normal closures of the conjugacy classes and their joins (Handbook
    of Computational Group Theory, section 3.3)."""
    from math import factorial
    order = int(G.order())
    whole, trivial = G.subgroup(G.gens()), G.subgroup([])
    if order == 1:
        return [trivial]
    moved = sum(1 for i in range(G._n) if any(g[i] != i for g in _gens(G)))
    if getattr(G, "_simple", False) or moved >= 5 and 2 * order == factorial(moved):
        return [whole, trivial]
    if moved >= 5 and order == factorial(moved):
        # (the symmetric group on the points moved: A_m is simple)
        return [whole, G.subgroup(G.derived_subgroup().gens()), trivial]
    table = _Table(G, "The normal subgroups of a permutation group")
    representatives, covered = [], {0}
    for i in range(len(table.elements)):
        if i not in covered:
            covered.update(table.orbit(i, table.conjugation))
            representatives.append(i)
    found = {frozenset((0,)): ()}
    todo = [frozenset((0,))]
    for N in todo:
        for z in representatives:
            if z in N:
                continue
            gens = found[N] + (z,)
            H = table.closure(gens)
            queue = list(gens)
            for g in queue:
                for t in table.conjugation:
                    if t[g] not in H:
                        queue.append(t[g])
                        gens += (t[g],)
                        H = table.closure(gens)
            if H not in found:
                table.charge(512 + 80 * len(H))
                found[H] = gens
                todo.append(H)
    return [_made(G, table, found[H], len(H)) for H in sorted(todo, key=len, reverse=True)]


# ------------------------------------------------- a group's own admission

# (reading the memory available costs more than making a small group)
_FLOOR = 65536


def admit_generators(gens, domain):
    """The generators as a list, after admitting the memory their images need
    (one tuple of the domain's length for each), before any is made."""
    admit = None

    def check(need):
        nonlocal admit
        if need > _FLOOR:
            admit = admit or admission("The generators of a permutation group")
            admit(need)

    if not isinstance(gens, (list, tuple)):
        out = []
        for g in gens:
            out.append(g)
            if not len(out) % 1024:
                check(64 * len(out))
        gens = out
    largest, scratch = 0, 0
    for g in gens:
        if hasattr(g, "_im"):
            size = top = len(g._im)
        elif isinstance(g, str):
            size, top = len(g), 0
        elif isinstance(g, (list, tuple)):
            cycles = [c for c in g if isinstance(c, (list, tuple))]
            size = sum(map(len, cycles)) if cycles else len(g)
            top = max((x for c in cycles or [g] for x in c if isinstance(x, int)), default=0)
        else:
            size = top = 0
        largest, scratch = max(largest, int(top)), max(scratch, size)
    degree = largest
    if domain is not None and hasattr(domain, "__len__"):
        degree = len(domain)
    check(48 * degree * (len(gens) + 1) + 128 * scratch)
    return gens
