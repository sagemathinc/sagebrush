"""Orientations of a graph with the least largest outdegree, or weight of a vertex's outgoing edges: read on the first use
of Graph.minimum_outdegree_orientation."""
import math

from _sage_graph import _Clock, _ratio, _sa


def _work_clock(tick):
    """What counts the steps of a weighted search: a _Clock, or, if the
    session sets graphs.orientation_work (lib/_limits.py; it is unlimited
    unless it is set), one that also stops the search past that many."""
    import _limits
    most, clock = _limits.finalize()["graphs.orientation_work"], _Clock(tick)
    if most == math.inf:
        return clock
    done = 0

    def count(steps=1):
        nonlocal done
        done += steps
        if done > most:
            raise NotImplementedError("this weighted orientation takes more than the limit graphs.orientation_work")
        clock(steps)
    return count


def _exact_weight(w):
    """A finite real weight as a rational number if it is one, as every float
    of any precision is; else (a symbolic or an algebraic number) itself.

    EXAMPLES::

        sage: from _sage_graph_orientation import _exact_weight
        sage: _exact_weight(0.5), _exact_weight(RealField(200)(3)), _exact_weight(sqrt(2))
        (1/2, 3, sqrt(2))
    """
    if hasattr(w, "exact_rational"):
        w = w.exact_rational()
    try:
        p, q = _ratio(w)
    except TypeError:
        return w
    return _sa().QQ(p) / q


def _infinite(w):
    """1 or -1 for a real number that is +Infinity or -Infinity, None for NaN,
    else 0. No number is turned into a float for this: a finite one can be
    larger than every float, and would be infinite then.

    EXAMPLES::

        sage: from _sage_graph_orientation import _infinite
        sage: _infinite(10^400/3), _infinite(-RealField(200)(10)^400), _infinite(sqrt(2)*10^400)
        (0, 0, 0)
        sage: _infinite(oo), _infinite(float('-inf')), _infinite(RealField(200)(oo)), _infinite(float('nan'))
        (1, -1, 1, None)
    """
    if type(w).__name__ == "Expression":
        infinity = _sa().infinity
        return 1 if bool(w == infinity) else -1 if bool(w == -infinity) else 0
    if bool(w != w):
        return None
    if w and w + w == w:  # (no finite number but 0)
        return 1 if w > 0 else -1
    return 0


def _finite_weights(weights):
    """Weights for the search in place of real ones, of which some may be
    infinite; None if one is +Infinity: its edge leaves some vertex, whose
    load is +Infinity then, so that all orientations are equally good.

    A vertex with an edge of weight -Infinity has the load -Infinity. In its
    place comes -m, where m is more than twice the sum s of the sizes of all
    others: the load of such a vertex is then less than -s, and so less than
    that of any vertex without such an edge, as it has to be. So the largest
    load is a true one unless every vertex has such an edge, and the least of
    the largest ones belongs to an orientation that is best for -Infinity too.

    EXAMPLES::

        sage: from _sage_graph_orientation import _finite_weights
        sage: _finite_weights([1, -oo, -3]), _finite_weights([1, oo])
        ([1, -13, -3], None)
        sage: _finite_weights([oo, -oo])
        Traceback (most recent call last):
        ...
        ValueError: weights +Infinity and -Infinity have no sum
    """
    sizes = [_infinite(w) for w in weights]
    if 1 in sizes:
        if -1 in sizes:
            raise ValueError("weights +Infinity and -Infinity have no sum")
        return None
    if -1 not in sizes:
        return weights
    R, m = _sa().RealField(300), 0
    for w, size in zip(weights, sizes):
        if not size:
            v = abs(R(w))
            if _infinite(v):
                raise NotImplementedError("weights that are too large for our real numbers cannot be compared")
            m += int(v.ceil()) + 1
    return [-1 - 2 * m if size else w for w, size in zip(weights, sizes)]


def _sums_as_ints(weights):
    """Integers that stand for real weights without exact fractions, and less
    for their sums and differences (with fewer than 2^60 terms).

    Each integer holds an approximation, 200 bits long for the largest weight,
    and below it, 64 bits for each weight, how often each occurs (weights that
    are equal, as far as our rings can tell, are counted together).
    These add up like the weights, fast and without error. The approximations
    decide which of two sums is less, unless they are very close. Then the
    difference itself decides, a sum of the weights: by its sign, or, of a
    symbolic one, whose sign our symbolic ring may not know, by its value to
    1300 bits after the point, or after the first bit of the smallest weight
    if that is less than 1 (0 if the first 1200 are 0). Weights beyond the
    range of our real numbers, like exp(exp(100)), are a NotImplementedError.

    EXAMPLES::

        sage: from _sage_graph_orientation import _sums_as_ints
        sage: (a, b, c), less = _sums_as_ints([sqrt(2), sqrt(8), sqrt(2) + 10^-90])
        sage: less(a, b), less(a + a, b), less(b, a + a), less(a, c), less(c + c, b)
        (True, False, False, True, False)
    """
    sa = _sa()
    R = sa.RealField(300)
    values = [R(w) for w in weights]
    top = max(abs(v) for v in values)
    if _infinite(top) != 0 or not top:
        raise NotImplementedError("weights that are too large or too small for our real numbers cannot be compared")
    kinds, near, alike, which = [], [], {}, []
    for w, v in zip(weights, values):
        v = int((v / top * R(2) ** 200).round())
        for i in alike.setdefault(v >> 100, []):
            if bool(w - kinds[i] == 0):
                break
        else:
            i = len(kinds)
            kinds.append(w)
            near.append(v)
            alike[v >> 100].append(i)
        which.append(i)
    low = 64 * len(kinds)
    # (the logarithms to the base 2 of the smallest and the largest number that count)
    small, large = [float(v.log() / R(2).log()) for v in (min([R(1)] + [abs(v) for v in values if v]), max(R(1), top))]
    F = sa.RealField(int(large - small) + 1300)
    known = {}

    def sign(rest):
        total = 0
        for w in kinds:
            c = ((rest + (1 << 63)) & ((1 << 64) - 1)) - (1 << 63)
            rest = (rest - c) >> 64
            if c:
                total = total + sa.Integer(c) * w
        if type(total).__name__ != "Expression":
            return bool(total < 0)
        if bool(total == 0):
            return False
        return bool(F(total) < -F(2) ** (int(small) - 1200))

    def less(a, b):
        d = a - b
        about = d >> low
        if about >> 80 not in (0, -1):
            return about < 0
        rest = d - (about << low)
        if not rest:
            return False
        if rest not in known:
            known[rest] = sign(rest)
        return known[rest]
    return [(near[i] << low) + (1 << 64 * i) for i in which], less


def _least_outdegree(n, ends, tick=None):
    """An orientation whose largest outdegree is as small as possible.

    Paths are reversed that lead from a vertex of the largest outdegree k to
    one of at most k - 2 (Venkateswaran, Minimizing maximum indegree, Discrete
    Appl. Math. 143, 2004; Borradaile and others, Egalitarian graph
    orientations, arXiv:1212.2178). If there is none, let R be all that the
    vertices of outdegree k reach: no edge leaves R, so there are more than
    (k - 1)|R| edges inside R, and some vertex of R has outdegree k or more in
    every orientation.

    EXAMPLES::

        sage: from _sage_graph_orientation import _least_outdegree
        sage: tails = _least_outdegree(4, [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)])
        sage: max(tails.count(v) for v in range(4))
        2
    """
    clock = _Clock(tick)
    tails, leaving = [], [[] for _ in range(n)]
    for e, (a, b) in enumerate(ends):
        tail = a if len(leaving[a]) <= len(leaving[b]) else b
        tails.append(tail)
        leaving[tail].append(e)
    k = max(map(len, leaving), default=0)
    while k > 1:
        sources = [v for v in range(n) if len(leaving[v]) == k]
        if not sources:
            k -= 1
            continue
        # how far each vertex is from them, up to the first ones that can take an edge
        level, layer, near = [0] * n, sources, False
        for s in sources:
            level[s] = 1
        while layer and not near:
            following = []
            for v in layer:
                clock()
                for e in leaving[v]:
                    a, b = ends[e]
                    w = b if tails[e] == a else a
                    if not level[w]:
                        level[w] = level[v] + 1
                        following.append(w)
                        near = near or len(leaving[w]) <= k - 2
            layer = following
        if not near:
            break
        # shortest paths, as many as there are until each is blocked (Dinitz):
        # a reversed edge leads back one level, so none is taken twice
        at = [0] * n  # leaving[v][at[v]] is the next edge to try
        for s in sources:
            path = [s]
            while path:
                clock()
                v = path[-1]
                row, i = leaving[v], at[v]
                if len(row) <= k - 2:
                    for x, y in zip(path, path[1:]):
                        row, i = leaving[x], at[x]
                        e, row[i] = row[i], row[-1]
                        row.pop()
                        leaving[y].append(e)
                        tails[e] = y
                    break
                w = -1
                while i < len(row):
                    e = row[i]
                    a, b = ends[e]
                    w = b if tails[e] == a else a
                    if level[w] == level[v] + 1:
                        break
                    i += 1
                at[v] = i
                if i < len(row):
                    path.append(w)
                else:
                    path.pop()
                    if path:
                        at[path[-1]] += 1
    return tails


class _Loads:
    """The search for an orientation of weighted edges, one component of a
    graph at a time, in which the largest load, the sum of the weights that
    leave a vertex, is less than a bound. less compares two weights.

    EXAMPLES::

        sage: from _sage_graph import _Clock; from _sage_graph_orientation import _Loads
        sage: search = _Loads(3, [(0, 1), (1, 2)], [3, 2], lambda x, y: x < y, True, _Clock(None))
        sage: search.loads(search.below(4)), search.below(3) is None
        ([3, 2, 0], True)
    """

    def __init__(self, n, ends, weights, less, whole, clock):
        self.n, self.ends, self.weights, self.less = n, ends, weights, less
        self.whole, self.clock = whole, clock
        self.at = [[] for _ in range(n)]
        for e, (a, b) in enumerate(ends):
            self.at[a].append(e)
            self.at[b].append(e)

    def largest(self, values):
        values = iter(values)
        top = next(values)
        for x in values:
            if self.less(top, x):
                top = x
        return top

    def loads(self, tails):
        load = [0] * self.n
        for e, v in enumerate(tails):
            load[v] = load[v] + self.weights[e]
        return load

    def first(self):
        """A good orientation: each edge, the heaviest first, leaves the end
        with the smaller load; then single edges are turned round as long as
        the larger load of their two ends falls."""
        load, tails = [0] * self.n, []
        for e, (a, b) in enumerate(self.ends):
            v = b if self.less(load[b], load[a]) else a
            tails.append(v)
            load[v] = load[v] + self.weights[e]
        for _ in range(20):
            changed = False
            for e, (a, b) in enumerate(self.ends):
                self.clock()
                v, w = (a, b) if tails[e] == a else (b, a)
                x, y = load[v] - self.weights[e], load[w] + self.weights[e]
                if self.less(self.largest((x, y)), self.largest((load[v], load[w]))):
                    tails[e], load[v], load[w], changed = w, x, y, True
            if not changed:
                break
        return tails

    def below(self, bound):
        """An orientation with every load less than bound, or None if there is
        none.

        low[v] is the load that v has at least: the weights already sure to
        leave it, and all negative ones of its open edges. It never falls
        along a branch of the search, so a vertex that reaches the bound ends
        the branch, and an edge that would take it there leaves its other end.
        """
        less, weights, ends = self.less, self.weights, self.ends
        m = len(ends)
        tails, low, positive = [None] * m, [0] * self.n, [0] * self.n
        for e, (a, b) in enumerate(ends):
            into = low if less(weights[e], 0) else positive
            into[a] = into[a] + weights[e]
            into[b] = into[b] + weights[e]
        if any(not less(x, bound) for x in low):
            return None
        done = []  # (edge, its first choice?, what low, positive and spare were before)

        def share(v):
            """Twice what v can take of its open edges, less their sum."""
            gap = bound - low[v]
            if self.whole:
                gap -= 1
            return 2 * gap - positive[v] if less(gap, positive[v]) else positive[v]

        # The open edges fit only if the sum of what the vertices can take is
        # not less than theirs, that is, if spare, the sum of the shares, is
        # not negative (each open weight is in positive twice).
        spare = 0
        for v in range(self.n):
            spare = spare + share(v)

        def settle(e, v, free):
            """Let e leave v, and then every edge that has no choice left."""
            nonlocal spare
            todo = [(e, v, free)]
            while todo:
                e, v, free = todo.pop()
                if tails[e] is not None:
                    if tails[e] != v:
                        return False
                    continue
                self.clock()
                (a, b), w = ends[e], weights[e]
                done.append((e, free, low[a], low[b], positive[a], positive[b], spare))
                tails[e] = v
                spare = spare - share(a) - share(b)
                if less(w, 0):
                    # the other end cannot count on it any longer
                    x = b if v == a else a
                    low[x] = low[x] - w
                else:
                    x = v
                    low[v] = low[v] + w
                    positive[a], positive[b] = positive[a] - w, positive[b] - w
                spare = spare + share(a) + share(b)
                if not less(low[x], bound):
                    return False
                for f in self.at[x]:
                    if tails[f] is None:
                        a, b = ends[f]
                        other, w = b if a == x else a, weights[f]
                        if less(w, 0):
                            if not less(low[x] - w, bound):
                                todo.append((f, x, False))
                        elif not less(low[x] + w, bound):
                            todo.append((f, other, False))
            return True

        def back():
            """Undo down to the last free choice, and take the other end."""
            nonlocal spare
            while done:
                e, free, x, y, p, q, spare = done.pop()
                (a, b), v = ends[e], tails[e]
                tails[e], low[a], low[b], positive[a], positive[b] = None, x, y, p, q
                if free:
                    return e, (b if v == a else a), False
            return None

        # what is forced from the start
        step = None
        for e, (a, b) in enumerate(ends):
            w = weights[e]
            for x, other in ((a, b), (b, a)):
                if tails[e] is None:  # (the first end may have settled it)
                    if less(w, 0):
                        if not less(low[x] - w, bound) and not settle(e, x, False):
                            return None
                    elif not less(low[x] + w, bound) and not settle(e, other, False):
                        return None
        e = 0  # (the edges before the last free choice are settled)
        while True:
            self.clock()
            if step is None:
                if less(spare, 0):
                    step = back()
                    if step is None:
                        return None
                    e = step[0]
                else:
                    while e < m and tails[e] is not None:
                        e += 1
                    if e == m:
                        return tails
                    a, b = ends[e]
                    v = b if less(low[b], low[a]) else a
                    if less(weights[e], 0):
                        v = a if v == b else b
                    step = (e, v, True)
            if settle(*step):
                step = None
            else:
                step = back()
                if step is None:
                    return None
                e = step[0]


def _least_load(n, ends, weights, tick=None):
    """An orientation in which the largest sum of the weights that leave a
    vertex, over all vertices, is as small as possible: for each component
    one is found and then made better until the search shows that nothing
    better is left. NP-hard (Asahiro, Miyano, Ono and Zenmyo, Graph
    orientation algorithms to minimize the maximum outdegree, 2006), so the
    search can take very long.

    EXAMPLES::

        sage: from _sage_graph_orientation import _least_load
        sage: _least_load(3, [(0, 1), (1, 2), (0, 2)], [5, 1, 1])
        [0, 1, 2]
    """
    from functools import cmp_to_key
    import operator
    if not ends:
        return []
    clock = _work_clock(tick)
    weights = [_exact_weight(w) for w in weights]
    try:
        # numbers with exact fractions: whole multiples of one of them
        ratios = [_ratio(w) for w in weights]
        common = math.lcm(*(q for _, q in ratios))
        weights = [p * (common // q) for p, q in ratios]
        unit = math.gcd(*weights) or 1
        weights, less, whole = [w // unit for w in weights], operator.lt, True
    except TypeError:
        whole = False
        weights, less = _sums_as_ints(weights)
    same = all(not less(w, weights[0]) and not less(weights[0], w) for w in weights)
    if same and less(0, weights[0]):
        return _least_outdegree(n, ends, tick)

    # the components, each with its edges, the heaviest first
    top = list(range(n))

    def head(v):
        while top[v] != v:
            top[v] = v = top[top[v]]
        return v
    for a, b in ends:
        top[head(a)] = head(b)

    def size(e):
        return -weights[e] if less(weights[e], 0) else weights[e]
    heavy = cmp_to_key(lambda e, f: -1 if less(size(f), size(e)) else 1 if less(size(e), size(f)) else 0)
    parts = {}
    for e in sorted(range(len(ends)), key=heavy):
        parts.setdefault(head(ends[e][0]), []).append(e)
    tails, tasks = [None] * len(ends), []
    for part in parts.values():
        number = {}
        for e in part:
            for v in ends[e]:
                number.setdefault(v, len(number))
        search = _Loads(len(number), [(number[a], number[b]) for a, b in (ends[e] for e in part)],
                        [weights[e] for e in part], less, whole, clock)
        found = search.first()
        tasks.append((search.largest(search.loads(found)), len(tasks), part, list(number), search, found))
    # the worst component first: the others need not be better than it is
    needed = 0 if len({v for pair in ends for v in pair}) < n else None  # (a vertex without edges has load 0)
    tasks.sort(key=cmp_to_key(lambda s, t: -1 if less(t[0], s[0]) else 1 if less(s[0], t[0]) else s[1] - t[1]))
    for value, _, part, names, search, found in tasks:
        total, weight = 0, search.weights
        for w in weight:
            total = total + w
        plain = not any(less(w, 0) for w in weight)
        while True:
            # no orientation is better than the mean load, the heaviest edge
            # or what another component needs
            if needed is not None and not less(needed, value):
                break
            if plain and not less(weight[0], value):
                break
            if less((value - 1) * search.n, total) if whole else not less(total, value * search.n):
                break
            better = search.below(value)
            if better is None:
                break
            found, value = better, search.largest(search.loads(better))
        if needed is None or less(needed, value):
            needed = value
        for e, v in zip(part, found):
            tails[e] = names[v]
    return tails
