"""Orientations of least outdegree, isomorphism and the Tutte polynomial of graphs, read on their first use by
_sage_graph."""

from _sage_graph import GenericGraph, _NO_EDGE, _real_number, _sa


def _isomorphism(G, H, labels):
    """An isomorphism G -> H (a dict) or None: colour refinement, then
    backtracking."""
    if not isinstance(H, GenericGraph) or G._directed != H._directed:
        return None
    VG, VH = G.vertices(sort=False), H.vertices(sort=False)
    if len(VG) != len(VH):
        return None
    if G.size() != H.size():
        return None

    # Use one palette for both graphs, including labels that cannot be hashed.
    colors, unhashable, representatives = {}, [], []

    def color(label):
        try:
            c = colors.get(label)
        except TypeError:
            candidates = range(len(representatives))
        else:
            if c is not None:
                return c
            candidates = unhashable
        for c in candidates:
            if representatives[c] == label:
                return c
        c = len(representatives)
        representatives.append(label)
        try:
            colors[label] = c
        except TypeError:
            unhashable.append(c)
        return c

    def adj(X):
        out = {v: {} for v in X.vertices(sort=False)}
        inn = {v: {} for v in X.vertices(sort=False)}
        for u, v, bucket in X._edge_buckets():
            l = tuple(sorted(color(label) for label in bucket)) if labels else len(bucket)
            out[u][v] = l
            inn[v][u] = l
            if not X._directed:
                out[v][u] = l
                inn[u][v] = l
        return out, inn

    oG, iG = adj(G)
    oH, iH = adj(H)

    # refine both in lockstep, with a shared palette
    cg, ch = dict.fromkeys(VG, 0), dict.fromkeys(VH, 0)

    def signatures(out, inn, colors):
        return {v: (colors[v], tuple(sorted((l, colors[w]) for w, l in out[v].items())),
                    tuple(sorted((l, colors[w]) for w, l in inn[v].items()))) for v in out}

    for _ in range(len(VG) + 1):
        sg, sh = signatures(oG, iG, cg), signatures(oH, iH, ch)
        if sorted(sg.values()) != sorted(sh.values()):
            return None
        pal = {s: i for i, s in enumerate(sorted(set(sg.values())))}
        ng = {v: pal[s] for v, s in sg.items()}
        nh = {v: pal[s] for v, s in sh.items()}
        done = len(pal) == len(set(cg.values()))
        cg, ch = ng, nh
        if done:
            break
    byc = {}
    try:
        VH = sorted(VH)
    except Exception:
        pass
    for v in VH:
        byc.setdefault(ch[v], []).append(v)
    order = sorted(VG, key=lambda v: (len(byc.get(cg[v], [])), cg[v]))
    m, used = {}, set()

    def ok(v, w):
        # (a loop at v must map to a loop at w: v itself is not in m yet)
        for x, l in oG[v].items():
            if (x == v or x in m) and oH[w].get(w if x == v else m[x], _NO_EDGE) != l:
                return False
        for x, l in iG[v].items():
            if (x == v or x in m) and iH[w].get(w if x == v else m[x], _NO_EDGE) != l:
                return False
        if v not in oG[v] and w in oH[w]:
            return False
        return True

    def bt(k):
        if k == len(order):
            return True
        v = order[k]
        for w in byc.get(cg[v], []):
            if w not in used and ok(v, w):
                m[v] = w
                used.add(w)
                if bt(k + 1):
                    return True
                del m[v]
                used.discard(w)
        return False

    if not bt(0):
        return None
    # the certificate is checked: every edge maps to an edge with its label
    if any(oH[m[a]].get(m[b], _NO_EDGE) != l for a in oG for b, l in oG[a].items()):
        raise RuntimeError("is_isomorphic: internal error, the map found is not an isomorphism")
    try:
        return {v: m[v] for v in sorted(m)}
    except Exception:
        return dict(m)


def _weighted_orientation(vertices, edges, weight_function, check_weight):
    """The edges, directed so that the largest total weight leaving a vertex is as small as possible.

    Every answer is optimal for rational and floating-point weights of any
    size. Other real weights (sqrt(2)) are read to 200 bits after the point
    first, so the largest load is then within len(edges) / 2^199 of the
    least. check_weight=False reads a string by float()."""
    from math import gcd

    weights = []
    for edge in edges:
        try:
            weight = weight_function(edge) if weight_function is not None else 1 if edge[2] is None else edge[2]
            if not check_weight and isinstance(weight, (str, bytes)):
                weight = float(weight)
            infinite = _infinite(weight)
            weights.append(infinite * _INF if infinite else _rational_weight(weight))
        except MemoryError:
            raise
        except Exception:
            if not check_weight:
                raise
            raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
    if _INF in weights and -_INF in weights:
        raise ValueError("the weights cannot be both +Infinity and -Infinity")
    # (an infinite weight is more than twice all the finite ones together,
    # which orders any two largest loads as infinity does; with +Infinity
    # every orientation has the same, infinite one)
    huge = 2 * sum(abs(w) for w in weights if abs(w) != _INF) + 1
    weights = [w if abs(w) != _INF else huge if w > 0 else -huge for w in weights]
    index = {v: i for i, v in enumerate(vertices)}
    ends = [(index[u], index[v]) for u, v, _ in edges]
    scale = 1
    for w in weights:
        scale = scale // gcd(scale, w.denominator) * w.denominator
    tails = _balanced_orientation(len(vertices), ends, [int(w * scale) for w in weights])
    return [(u, v, label) if t == index[u] else (v, u, label) for t, (u, v, label) in zip(tails, edges)]


_INF = float("inf")


def _infinite(weight):
    """1 for +Infinity (of any ring), -1 for -Infinity, else 0 (10^400 too,
    whose float is infinite)."""
    try:
        value = float(weight)
    except (TypeError, ValueError, OverflowError, NotImplementedError, AttributeError):
        return 0
    if value not in (_INF, -_INF) or repr(weight).lower().strip("+-") not in ("inf", "infinity"):
        return 0
    return 1 if value > 0 else -1


def _rational_weight(weight):
    """A weight as a Fraction: its value if it is rational or a float, else
    that of a real number to 200 bits after the point."""
    from fractions import Fraction
    from _sage_milp import _frac
    weight = _real_number(weight)
    if weight != weight and isinstance(weight, float):
        raise ValueError("NaN is no weight")
    try:
        exact = Fraction(_frac(weight))
        if weight == exact:
            return exact
    except (TypeError, ValueError, OverflowError):
        pass

    def near(bits):
        value = _sa().RealField(bits)(weight).exact_rational()
        return Fraction(int(value.numerator()), int(value.denominator()))
    size = int(abs(near(64))).bit_length()
    return Fraction(round(near(size + 220) * 2 ** 200), 2 ** 200)


def _balanced_orientation(n, ends, weights):
    """The tail of each edge (ends[e] = (u, v)) in an orientation whose
    largest outgoing load is least; the weights are integers.

    Every answer is optimal: from an orientation found by local moves on, one
    of a smaller largest load is looked for (_orient_within) until there is
    none. The problem is NP-hard: K_10 takes under a second, K_12 seconds
    with small weights and minutes or longer with large ones. The limit
    graphs.orientation_work (lib/_limits.py) stops it, if it is set.

    An edge of weight -w is one of weight w the other way, both of its ends
    having -w to begin with: these are the bases of the loads.
    """
    incident, base, heavy = [[] for _ in range(n)], [0] * n, [abs(w) for w in weights]
    for e, (u, v) in enumerate(ends):
        incident[u].append(e)
        incident[v].append(e)
        if weights[e] < 0:
            base[u] += weights[e]
            base[v] += weights[e]
    work = [_orientation_work()]
    tails, seen = [None] * len(ends), [False] * n
    for start in range(n):
        if seen[start] or not incident[start]:
            continue
        # one component at a time
        seen[start], component = True, [start]
        for x in component:
            for e in incident[x]:
                for y in ends[e]:
                    if not seen[y]:
                        seen[y] = True
                        component.append(y)
        edges = {e for x in component for e in incident[x]}
        order = sorted(edges, key=lambda e: (-heavy[e], e))
        total = sum(heavy[e] for e in edges) + sum(base[x] for x in component)
        low = max([-(-total // len(component))] + [heavy[e] + min(base[x] for x in ends[e]) for e in edges])
        best, load = _light_orientation(component, order, incident, ends, heavy, base, low)
        while max(load.values()) > low:
            found = _orient_within(component, order, incident, ends, heavy, base, max(load.values()) - 1, work)
            if found is None:
                break
            best, load = found
        for e, t in best.items():
            u, v = ends[e]
            tails[e] = t if weights[e] >= 0 else u + v - t
    return tails


def _orientation_work():
    """The steps a search for an orientation may take: the session's
    graphs.orientation_work, unlimited unless it is set."""
    import _limits
    return _limits.finalize()["graphs.orientation_work"]


def _light_orientation(vertices, order, incident, ends, weights, base, low):
    """({edge: tail}, loads) with a small largest load, by local moves: the
    search's starting point (it stops at the lower bound low)."""
    import random
    rng = random.Random(1)
    load, tail = {x: base[x] for x in vertices}, {}

    def flip(e):
        u, v = ends[e]
        t = tail[e]
        tail[e] = v if t == u else u
        load[t] -= weights[e]
        load[tail[e]] += weights[e]

    for e in order:
        u, v = ends[e]
        tail[e] = u if load[u] <= load[v] else v
        load[tail[e]] += weights[e]
    best, least = dict(tail), max(load.values())
    for _ in range(40 * len(vertices)):
        # from a heaviest vertex, pass weight on along a path while the
        # largest load it leaves is smaller than the one it started from
        x = max(vertices, key=load.get)
        top = load[x]
        if top <= low:
            break
        came, reach = {x: None}, [(x, top)]
        path = None
        for y, carried in reach:
            for e in incident[y]:
                z = ends[e][1] if ends[e][0] == y else ends[e][0]
                if tail[e] == y and z not in came and carried - weights[e] < top:
                    came[z] = (y, e)
                    if load[z] + weights[e] < top:
                        path = z
                        break
                    reach.append((z, load[z] + weights[e]))
            if path is not None:
                break
        if path is not None:
            while came[path] is not None:
                path, e = came[path]
                flip(e)
        else:
            # a local minimum: move on from it at random
            for e in rng.sample(order, min(3, len(order))):
                flip(e)
        now = max(load.values())
        if now < least:
            best, least = dict(tail), now
    load = {x: base[x] for x in vertices}
    for e, t in best.items():
        load[t] += weights[e]
    return best, load


def _orient_within(vertices, order, incident, ends, weights, base, bound, work):
    """({edge: tail}, loads) with every load at most bound, or None if there
    is none: every edge is tried both ways, except where one way is over the
    bound, or where a vertex has room for all its open edges (it then takes
    them: that only lowers the other loads). work: [the steps left]."""
    load = {x: base[x] for x in vertices}
    open_weight = {x: sum(weights[e] for e in incident[x]) for x in vertices}
    tail, trail, stack = {}, [], []
    left = sum(weights[e] for e in order)

    def assign(e, t):
        nonlocal left
        u, v = ends[e]
        tail[e] = t
        trail.append(e)
        load[t] += weights[e]
        open_weight[u] -= weights[e]
        open_weight[v] -= weights[e]
        left -= weights[e]

    def settle(queue):
        while queue:
            x = queue.pop()
            room = bound - load[x]
            if room < 0:
                return False
            takes_all = open_weight[x] <= room
            for e in incident[x]:
                if e not in tail and (takes_all or weights[e] > room):
                    u, v = ends[e]
                    y = v if x == u else u
                    assign(e, x if takes_all else y)
                    queue.append(y)
        return left <= sum(min(bound - load[x], open_weight[x]) for x in vertices)

    good, at = settle(list(vertices)), 0
    while True:
        work[0] -= 1
        if work[0] < 0:
            raise NotImplementedError("this weighted orientation takes more than the limit graphs.orientation_work")
        if good:
            while at < len(order) and order[at] in tail:
                at += 1
            if at == len(order):
                return tail, load
            e = order[at]
            u, v = ends[e]
            first, second = (u, v) if load[u] <= load[v] else (v, u)
            stack.append((len(trail), at, second))
            assign(e, first)
        else:
            if not stack:
                return None
            size, at, second = stack.pop()
            while len(trail) > size:
                e = trail.pop()
                u, v = ends[e]
                load[tail.pop(e)] -= weights[e]
                open_weight[u] += weights[e]
                open_weight[v] += weights[e]
                left += weights[e]
            e = order[at]
            assign(e, second)
        good = settle(list(ends[e]))


def _tutte(verts, edges):
    """The Tutte polynomial of the multigraph (verts, edges) (an edge list
    with repetitions for parallel edges), by deletion-contraction."""
    R = _sa().PolynomialRing(_sa().ZZ, "x,y")
    x, y = R.gens()
    memo = {}
    # (vertices by number: distinct ones may print alike, or have no order)
    index = {v: i for i, v in enumerate(verts)}
    verts, edges = list(range(len(verts))), [(index[u], index[v]) for u, v in edges]

    def comps(vs, es):
        parent = {v: v for v in vs}

        def f(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a
        for a, b in es:
            ra, rb = f(a), f(b)
            if ra != rb:
                parent[ra] = rb
        return len({f(v) for v in vs})

    def T(vs, es):
        key = (tuple(vs), tuple(sorted((min(a, b), max(a, b)) for a, b in es)))
        if key in memo:
            return memo[key]
        if not es:
            r = R(1)
        else:
            (a, b), rest = es[0], es[1:]
            if a == b:
                r = y * T(vs, rest)
            elif comps(vs, rest) > comps(vs, es):
                # a bridge: contract
                r = x * T(*_contract(vs, rest, a, b))
            else:
                r = T(vs, rest) + T(*_contract(vs, rest, a, b))
        memo[key] = r
        return r
    return T(verts, edges)


def _contract(vs, es, a, b):
    """Contract the edge (a, b): b becomes a."""
    nv = [v for v in vs if v != b]
    ne = [(a if u == b else u, a if v == b else v) for u, v in es]
    return nv, ne
