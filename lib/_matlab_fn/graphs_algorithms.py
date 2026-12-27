"""Algorithms on graph and digraph objects (graphs_graph.py): paths, searches, components, trees, cycles, flow, matrices,
centrality and isomorphism.

Written from the functions' documentation and from textbook algorithms: breadth-first and depth-first search, Dijkstra,
Bellman-Ford with Johnson's reweighting, Tarjan's strong components, Hopcroft and Tarjan's biconnected components, Prim,
Kruskal, Dinic's maximum flow, Brandes' betweenness, power iteration, colour refinement.  Where the documentation leaves
a choice open (which of several shortest paths, say), a comment says what the published outputs show, or that the
choice is ours.

Nodes and edges are 0-based here.  An adjacency list holds for each node its (neighbour, edge) pairs, by neighbour, then
by edge: the order in which the documented searches look at them.
"""

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, _dims, _err, np
from _matlab_fn import bi, bs
from _matlab_fn._graphs_table import make, rows_of


class _Later:
    """graphs_graph.py, imported when a function here first needs something of it: its functions are that file's to register"""

    def __getattr__(self, name):
        from _matlab_fn import graphs_graph
        v = getattr(graphs_graph, name)
        setattr(self, name, v)
        return v


_g = _Later()
INF = float("inf")
NAN = float("nan")


# ------------------------------------------------------------------ arguments and results

def _row(a, dtype=np.float64):
    a = np.asarray(a, dtype=dtype)
    return _m._box(a.reshape((a.size, 1)))


def _none():
    """[]"""
    return np.zeros((0, 0))


def _cells(items, row=False):
    """a column (or row) of cells; without any, {}"""
    n = len(items)
    return Cell(list(items), (0, 0) if not n else (1, n) if row else (n, 1))


def _options(name, args, known):
    """the pairs of an option's name and its value, as {lower-case name: value}"""
    out = {}
    if len(args) % 2:
        raise _err("%s: every option needs a value." % name)
    for k in range(0, len(args), 2):
        o = _m._text(args[k]).lower() if type(args[k]) in (Char, Str) else None
        if o not in known:
            raise _err("%s: %s is no option of it here." % (name, "'%s'" % _m._text(args[k]) if o is not None else "argument %d" % (k + 1)))
        out[o] = args[k + 1]
    return out


def _choice(name, option, v, values):
    x = _m._text(v).lower() if type(v) in (Char, Str) else None
    if x not in values:
        raise _err("%s: %s must be one of %s." % (name, option, ", ".join("'%s'" % y for y in values)))
    return x


def _real(name, what, v):
    """a real number, not NaN"""
    if type(v) in (Char, bool) or not _m._isnumlike(v) or _m._numel(v) != 1 or _m._arr(v).dtype.kind not in "fiu":
        raise _err("%s: %s must be a real number." % (name, what))
    x = _m._scalar(v)
    if x != x:
        raise _err("%s: %s must not be NaN." % (name, what))
    return x


def _whole_option(name, opts, key, low, default):
    if key not in opts:
        return default
    x = _real(name, "this count or length", opts[key])
    if x < low or x != INF and x != int(x):
        raise _err("%s: a count or length must be a whole number, at least %d." % (name, low))
    return x


def _flag(name, v):
    if _m._isnumlike(v) and type(v) is not Char and _m._numel(v) == 1:
        x = _m._scalar(v)
        if x in (0.0, 1.0):
            return x == 1.0
    raise _err("%s: the value must be true or false." % name)


def _named(name, *nodes):
    """how the nodes on a path are given back: "number", "cell" or "string", as the end nodes were given"""
    kinds = {"string" if type(v) in (Str, StrArr) else "cell" if _g._isnames(v) else "number" for v in nodes}
    if len(kinds) == 1:
        return kinds.pop()
    if "number" in kinds:
        raise _err("%s: node numbers and node names together are not supported in Sagebrush: give one kind." % name)
    return "cell"


def _path(G, nodes, kind):
    """a path's nodes as a row"""
    if kind == "number":
        return _row([k + 1.0 for k in nodes])
    names = G.names()
    out = [names[k] for k in nodes]
    return _m._strarr(out, (1, len(out))) if kind == "string" else Cell([Char(x) for x in out], (1, len(out)))


# ------------------------------------------------------------------ adjacency and weights

def _adjacent(G, back=False):
    """each node's (neighbour, edge) pairs along the edges (back: against them); an undirected edge goes both ways, a
    self-loop once"""
    m = len(G.s)
    e = np.arange(m, dtype=np.int64)
    if G.directed:
        a, b = (G.t, G.s) if back else (G.s, G.t)
    else:
        two = G.s != G.t
        a, b, e = np.concatenate([G.s, G.t[two]]), np.concatenate([G.t, G.s[two]]), np.concatenate([e, e[two]])
    out = [[] for _ in range(G.n)]
    if m:
        order = np.lexsort((e, b, a))
        for u, v, k in zip(a[order].tolist(), b[order].tolist(), e[order].tolist()):
            out[u].append((v, k))
    return out


def _is_single(c):
    return c is not None and _m._arr(c).dtype.itemsize == 4


def _as(a, single):
    """an array of results in the class of the weights it was computed from"""
    return a.astype(np.float32) if single else a


def _exact(w):
    """finite doubles as whole numbers over one power of 2: (numbers, that power)"""
    q = [x.as_integer_ratio() for x in w]
    den = max([d for _, d in q], default=1)
    return [n * (den // d) for n, d in q], den


class _Costs:
    """the edges' lengths, and the algorithm for them: kind and w (None: 1 each)"""

    def __init__(self, name, G, method, methods):
        c = G.col("Weight")
        w = None if c is None else _m._arr(c).reshape(-1).astype(np.float64)
        if w is not None and bool(np.any(np.isnan(w))):
            if method != "unweighted":
                raise _err("%s: edge weights must not be NaN." % name)
        negative = w is not None and bool(np.any(w < 0))
        if method == "auto":
            method = "unweighted" if w is None else "mixed" if negative and G.directed else "positive"
        if method not in methods or not G.directed and method in ("mixed", "acyclic"):
            raise _err("%s: Method '%s' is not for this function or for an undirected graph." % (name, method))
        self.kind, self.single, self.name = method, False, name
        if method == "unweighted" or w is None:
            self.w = None
            self.whole = True
            return
        if method == "positive" and negative:
            raise _err("%s: %s" % (name, "the edge weights must be nonnegative for Method 'positive'." if G.directed else
                                   "an undirected graph with negative edge weights has no shortest paths."))
        if bool(np.any(np.isinf(w))):
            raise _err("%s: infinite edge weights are not supported in Sagebrush: remove these edges with rmedge." % name)
        self.w = w.tolist()
        self.whole = bool(np.all(w == np.floor(w))) and float(np.sum(np.abs(w))) < 2.0 ** 53
        self.single = _is_single(c)

    def prepare(self, G):
        """what the kind needs once for all sources"""
        if self.kind == "acyclic":
            self.order = _sorted_nodes(G)
            if self.order is None:
                raise _err("%s: Method 'acyclic' needs a directed graph without cycles." % self.name)
            self.back = False
        elif self.kind == "mixed" and self.w is not None:
            # Johnson 1977: with h the distances from a new node with an edge of length 0 to each, w + h(s) - h(t) >= 0.
            # In exact arithmetic, so that a cycle of length 0 is never taken for a negative one.
            q, _ = _exact(self.w)
            h = [0] * G.n
            edges = list(zip(G.s.tolist(), G.t.tolist(), q))
            for _ in range(G.n + 1):
                changed = False
                for a, b, x in edges:
                    if h[a] + x < h[b]:
                        h[b] = h[a] + x
                        changed = True
                if not changed:
                    break
            else:
                raise _err("%s: the graph has a cycle of negative length, so that there are no shortest paths." % self.name)
            self.lengths = [x + h[a] - h[b] for a, b, x in edges]
        return self

    def tree(self, adj, n, s, back=False):
        """the shortest paths from s: the distances, and each node's predecessor and edge from it (-1: none).  Of several
        shortest paths any may be returned (the documentation); the breadth-first ones here are the published ones"""
        dist, pred, via = [INF] * n, [-1] * n, [-1] * n
        dist[s] = 0.0
        if self.w is None and self.kind != "acyclic":
            queue = [s]
            for u in queue:
                d = dist[u] + 1.0
                for v, e in adj[u]:
                    if dist[v] == INF:
                        dist[v], pred[v], via[v] = d, u, e
                        queue.append(v)
            return dist, pred, via
        w = self.w
        if self.kind == "acyclic":
            for u in reversed(self.order) if back else self.order:
                d = dist[u]
                if d == INF:
                    continue
                for v, e in adj[u]:
                    x = d + (1.0 if w is None else w[e])
                    if x < dist[v]:
                        dist[v], pred[v], via[v] = x, u, e
            return dist, pred, via
        import heapq
        mixed = self.kind == "mixed"
        x = self.lengths if mixed else w
        best = {s: 0}
        done = [False] * n
        heap = [(0, s)]
        while heap:
            d, u = heapq.heappop(heap)
            if done[u]:
                continue
            done[u] = True
            if pred[u] >= 0:
                dist[u] = dist[pred[u]] + w[via[u]]
            for v, e in adj[u]:
                if not done[v]:
                    y = d + x[e]
                    if v not in best or y < best[v]:
                        best[v] = y
                        pred[v], via[v] = u, e
                        heapq.heappush(heap, (y, v))
        return dist, pred, via


_METHODS = ("auto", "unweighted", "positive", "mixed")


def _trace(pred, via, s, t):
    """the path from s to t in a tree of predecessors: its nodes and edges"""
    nodes, edges = [t], []
    while t != s:
        edges.append(via[t])
        t = pred[t]
        nodes.append(t)
    return nodes[::-1], edges[::-1]


def _sorted_nodes(G):
    """a directed graph's nodes in topological order, or None when it has a cycle (Kahn 1962)"""
    adj = _adjacent(G)
    into = np.bincount(G.t, minlength=G.n).tolist() if len(G.t) else [0] * G.n
    out = [k for k in range(G.n) if not into[k]]
    for u in out:
        for v, _ in adj[u]:
            into[v] -= 1
            if not into[v]:
                out.append(v)
    return out if len(out) == G.n else None


# ------------------------------------------------------------------ shortest paths

def _split_options(args):
    """positional arguments, and the options from 'Method', 'OutputForm' on (the pages: no node may have such a name)"""
    for k, a in enumerate(args):
        if type(a) in (Char, Str) and _m._text(a).lower() in ("method", "outputform"):
            return list(args[:k]), list(args[k:])
    return list(args), []


def _some(G, v):
    """nodes, or 'all'"""
    if type(v) in (Char, Str) and _m._text(v) == "all":
        return np.arange(G.n, dtype=np.int64)
    return _g.ids(G, v)


@bs("distances")
def distances_(G, *args):
    """the lengths of the shortest paths from nodes s (or all) to nodes t (or all)"""
    _g._need("distances", G)
    pos, opts = _split_options(args)
    _g._most("distances", pos, 2)
    opts = _options("distances", opts, ("method",))
    s = _some(G, pos[0]).tolist() if pos else list(range(G.n))
    t = _some(G, pos[1]).tolist() if len(pos) > 1 else list(range(G.n))
    method = _choice("distances", "Method", opts["method"], _METHODS) if opts else "auto"
    costs = _Costs("distances", G, method, _METHODS).prepare(G)
    # (from the fewer nodes, when the sums are exact in either direction)
    turn = len(set(t)) < len(set(s)) and costs.whole
    a, b = (t, s) if turn else (s, t)
    adj = _adjacent(G, turn)
    have = {}
    for k in a:
        if k not in have:
            d = costs.tree(adj, G.n, k)[0]
            have[k] = np.array([d[j] for j in b], dtype=np.float64)
    d = np.array([have[k] for k in a], dtype=np.float64).reshape((len(a), len(b)))
    return _m._box(np.ascontiguousarray(_as(d if turn else d.T, costs.single)))


@bi("shortestpath")
def shortestpath_(nargout, G, s, t, *args):
    """[P, d, edges]: a shortest path from s to t, its length and its edges"""
    _g._need("shortestpath", G)
    methods = _METHODS + ("acyclic",)
    opts = _options("shortestpath", args, ("method",))
    kind = _named("shortestpath", s, t)
    s, t = _g._one(G, s), _g._one(G, t)
    costs = _Costs("shortestpath", G, _choice("shortestpath", "Method", opts["method"], methods) if opts else "auto", methods).prepare(G)
    dist, pred, via = costs.tree(_adjacent(G), G.n, s)
    d = _m._box(_as(np.array([[dist[t]]]), costs.single))
    if dist[t] == INF:
        return _g._outputs(nargout, _none() if kind == "number" else _cells([]), d, _none())
    nodes, edges = _trace(pred, via, s, t)
    return _g._outputs(nargout, _path(G, nodes, kind), d, _row([e + 1.0 for e in edges]))


@bi("shortestpathtree")
def shortestpathtree_(nargout, G, s, *args):
    """[TR, D, E]: the shortest paths from a node to all or some, or from some to one node, as a directed graph, a cell array or a
    vector of predecessors; their lengths and their edges"""
    _g._need("shortestpathtree", G)
    methods = _METHODS + ("acyclic",)
    pos, opts = _split_options(args)
    _g._most("shortestpathtree", pos, 1)
    opts = _options("shortestpathtree", opts, ("method", "outputform"))
    form = _choice("shortestpathtree", "OutputForm", opts.get("outputform", Char("tree")), ("tree", "cell", "vector"))
    given = [v for v in [s] + pos if not (type(v) in (Char, Str) and _m._text(v) == "all")]
    a = _some(G, s).tolist()
    b = _some(G, pos[0]).tolist() if pos else list(range(G.n))
    if len(a) != 1 and (len(b) != 1 or not pos):
        raise _err("shortestpathtree: either the source or the target must be a single node.")
    costs = _Costs("shortestpathtree", G, _choice("shortestpathtree", "Method", opts.get("method", Char("auto")), methods), methods).prepare(G)
    back = len(a) != 1
    root, ends = (b[0], a) if back else (a[0], b)
    dist, pred, via = costs.tree(_adjacent(G, back), G.n, root, back)
    D = _m._box(_as(np.array([dist[k] for k in ends], dtype=np.float64).reshape((len(ends), 1)), costs.single))
    if form == "cell":
        kind = "number" if not given or not _g._isnames(given[0]) else "cell"
        if len(given) > 1 and _g._isnames(given[0]) != _g._isnames(given[1]):
            raise _err("shortestpathtree: node numbers and node names together are not supported in Sagebrush: give one kind.")
        paths, edges = [], []
        for k in ends:
            if dist[k] == INF:
                paths.append(_none() if kind == "number" else _cells([]))
                edges.append(_none())
                continue
            p, e = _trace(pred, via, root, k)
            paths.append(_path(G, p[::-1] if back else p, kind))
            edges.append(_row([x + 1.0 for x in (e[::-1] if back else e)]))
        return _g._outputs(nargout, _cells(paths), D, _cells(edges))
    keep = [False] * G.n
    for k in ends:
        while dist[k] != INF and not keep[k]:
            keep[k] = True
            if k != root:
                k = pred[k]
    if form == "vector":
        if nargout > 2:
            raise _err("shortestpathtree: the edges of a tree given as a vector are not supported in Sagebrush yet: use 'OutputForm','cell' or 'tree'.")
        return _g._outputs(nargout, _row([0.0 if k == root else pred[k] + 1.0 if keep[k] else NAN for k in range(G.n)]), D)
    nodes = [k for k in range(G.n) if keep[k] and k != root]
    e = np.array([via[k] for k in nodes], dtype=np.int64)
    p, q = np.array([pred[k] for k in nodes], dtype=np.int64), np.array(nodes, dtype=np.int64)
    c = G.col("Weight")
    evars = [] if c is None or costs.kind == "unweighted" else [("Weight", rows_of(c, e.tolist()))]
    TR = _g._build(_g.Digraph, G.n, *((q, p) if back else (p, q)), evars, G.nvars)[0]
    TR.nmeta = G.nmeta
    used = np.zeros(len(G.s), dtype=bool)
    used[e] = True
    return _g._outputs(nargout, TR, D, _g._col(used, bool))


@bi("nearest")
def nearest_(nargout, G, s, d, *args):
    """[nodes, dist]: the nodes within a distance of node s, the nearest first, and their distances"""
    _g._need("nearest", G)
    opts = _options("nearest", args, ("method", "direction"))
    k = _g._one(G, s)
    r = _real("nearest", "the distance", d)
    back = False
    if "direction" in opts:
        if not G.directed:
            raise _err("nearest: 'Direction' is for directed graphs only.")
        back = _choice("nearest", "Direction", opts["direction"], ("outgoing", "incoming")) == "incoming"
    costs = _Costs("nearest", G, _choice("nearest", "Method", opts.get("method", Char("auto")), _METHODS), _METHODS).prepare(_turned(G) if back else G)
    dist = costs.tree(_adjacent(G, back), G.n, k)[0]
    # (nodes equally far: by number, as the published output shows)
    near = sorted((x, j) for j, x in enumerate(dist) if x <= r and x != INF and j != k)
    return _g._outputs(nargout, _g._same_kind(G, s, np.array([j for _, j in near], dtype=np.int64)),
                    _m._box(_as(np.array([x for x, _ in near], dtype=np.float64).reshape((1, len(near))), costs.single)))


def _turned(G):
    """a directed graph with its edges reversed in place (their numbers stay: no graph object to show)"""
    return _g.kept(_g.Digraph(G.n, G.t, G.s, G.evars, G.nvars), G)


# ------------------------------------------------------------------ all paths and cycles

def _sequences(succ, pred, s, t, low, cycle, undirected, twice, shortest, longest):
    """the simple paths from s to t, as lists of nodes, in lexicographic order; cycle: t is s, the path closes there and
    its other nodes are greater.  Before each step a search back from t, around the path, finds the nodes from which the
    path can still end in time, so that no step but a cycle's first leads nowhere."""
    path, on = [s], {s}

    def closes(v):
        # (an undirected cycle is given once, in the direction in which its second node is less than its last)
        if undirected and cycle:
            return v in twice if v == path[1] else v > path[1]
        return True

    def steps():
        v, size = path[-1], len(path) - 1
        if undirected and cycle and not size:
            return [w for w in succ[v] if w > low]
        dist, queue = {}, []
        for b in pred[t]:
            if b > low and b not in on and closes(b):
                dist[b] = 1
                queue.append(b)
        for u in queue:
            if size + 1 + dist[u] >= longest:
                break
            for b in pred[u]:
                if b > low and b not in on and b not in dist and b != t:
                    dist[b] = dist[u] + 1
                    queue.append(b)
        out = []
        for w in succ[v]:
            if w == t:
                if (size or not cycle) and closes(v) and shortest <= size + 1 <= longest:
                    out.append(w)
            elif w in dist and size + 1 + dist[w] <= longest and size + 1 + len(queue) >= shortest:
                out.append(w)
        return out

    todo = [iter(steps())]
    while todo:
        w = next(todo[-1], None)
        if w is None:
            todo.pop()
            on.discard(path.pop())
        elif w == t:
            yield path + [t]
        else:
            path.append(w)
            on.add(w)
            todo.append(iter(steps()))


def _simple(adj):
    """each node's neighbours, each once, ascending, without itself; and the edges to each"""
    nodes, edges = [], []
    for u, pairs in enumerate(adj):
        to = {}
        for v, e in pairs:
            to.setdefault(v, []).append(e)
        edges.append(to)
        nodes.append([v for v in to if v != u])
    return nodes, edges


def _with_edges(seqs, edges):
    """(nodes, edges) for every choice among parallel edges, the first edges first"""
    import itertools
    for p in seqs:
        for e in itertools.product(*[edges[a][b] for a, b in zip(p, p[1:])]):
            yield p, list(e)


def _lengths(name, opts, what, low):
    lo = _whole_option(name, opts, "min%slength" % what, low, low)
    hi = _whole_option(name, opts, "max%slength" % what, low, INF)
    return lo, hi, _whole_option(name, opts, "maxnum%ss" % what, 0, INF)


def _first(items, count):
    out = []
    if count > 0:
        for x in items:
            out.append(x)
            if len(out) >= count:
                break
    return out


@bi("allpaths")
def allpaths_(nargout, G, s, t, *args):
    """[paths, edges]: all paths between two nodes, in lexicographic order"""
    _g._need("allpaths", G)
    lo, hi, count = _lengths("allpaths", _options("allpaths", args, ("maxnumpaths", "maxpathlength", "minpathlength")), "path", 0)
    kind = _named("allpaths", s, t)
    s, t = _g._one(G, s), _g._one(G, t)
    if s == t:
        found = [([s], [])] if lo == 0 and count > 0 else []
    else:
        succ, edges = _simple(_adjacent(G))
        pred = _simple(_adjacent(G, True))[0]
        found = _first(_with_edges(_sequences(succ, pred, s, t, -1, False, not G.directed, (), lo, hi), edges), count)
    return _g._outputs(nargout, _cells([_path(G, p, kind) for p, _ in found]), _cells([_row([x + 1.0 for x in e]) for _, e in found]))


def _cycles(G, lo, hi):
    succ, edges = _simple(_adjacent(G))
    pred = succ if not G.directed else _simple(_adjacent(G, True))[0]
    for s in range(G.n):
        if lo <= 1 <= hi:
            for e in edges[s].get(s, ()):
                yield [s], [e]
        twice = () if G.directed else {v for v in succ[s] if len(edges[s][v]) > 1}
        for p, e in _with_edges(_sequences(succ, pred, s, s, s, True, not G.directed, twice, lo, hi), edges):
            # (between two nodes an undirected cycle needs two edges, and is the same in both directions)
            if G.directed or len(p) != 3 or e[0] < e[1]:
                yield p[:-1], e


def _given_cycles(G, nargout, found):
    kind = "number" if G.names() is None else "cell"
    return _g._outputs(nargout, _cells([_path(G, p, kind) for p, _ in found]), _cells([_row([x + 1.0 for x in e]) for _, e in found]))


@bi("allcycles")
def allcycles_(nargout, G, *args):
    """[cycles, edges]: all cycles, each from its smallest node, in lexicographic order"""
    _g._need("allcycles", G)
    lo, hi, count = _lengths("allcycles", _options("allcycles", args, ("maxnumcycles", "maxcyclelength", "mincyclelength")), "cycle", 1)
    return _given_cycles(G, nargout, _first(_cycles(G, lo, hi), count))


@bi("cyclebasis")
def cyclebasis_(nargout, G):
    """[cycles, edges]: a fundamental cycle basis of an undirected graph, from a spanning tree"""
    _g._need("cyclebasis", G, _g.Graph)
    adj = _adjacent(G)
    deg = [sum(1 for v, _ in a if v != u) for u, a in enumerate(adj)]
    # The spanning tree is ours (the page: one with short cycles, not further described): breadth first from a node of
    # largest degree, neighbours of larger degree first.  It gives the published bases.
    up, via, depth = [-1] * G.n, [-1] * G.n, [-1] * G.n
    for r in sorted(range(G.n), key=lambda u: (-deg[u], u)):
        if depth[r] >= 0:
            continue
        depth[r] = 0
        queue = [r]
        for u in queue:
            for v, e in sorted(adj[u], key=lambda p: (-deg[p[0]], p)):
                if depth[v] < 0:
                    depth[v], up[v], via[v] = depth[u] + 1, u, e
                    queue.append(v)
    tree = {e for e in via if e >= 0}
    found = []
    for e, (a, b) in enumerate(zip(G.s.tolist(), G.t.tolist())):
        if e in tree:
            continue
        left, right, le, re = [a], [b], [], []
        while a != b:
            if depth[a] >= depth[b]:
                le.append(via[a])
                a = up[a]
                left.append(a)
            else:
                re.append(via[b])
                b = up[b]
                right.append(b)
        # around the cycle: from the common node down to the edge's one end, over the edge and up again
        nodes = left[::-1] + right[:-1]
        edges = le[::-1] + [e] + re
        n = len(nodes)
        k = nodes.index(min(nodes))
        nodes, edges = nodes[k:] + nodes[:k], edges[k:] + edges[:k]
        if n > 2 and nodes[1] > nodes[-1]:
            nodes, edges = [nodes[0]] + nodes[:0:-1], edges[::-1]
        elif n == 2:
            edges.sort()
        found.append((nodes, edges))
    found.sort()
    return _given_cycles(G, nargout, found)


@bs("hascycles")
def hascycles_(G):
    """whether a graph has a cycle"""
    _g._need("hascycles", G)
    if G.directed:
        return _sorted_nodes(G) is None
    return len(G.s) > G.n - (max(_pieces(G), default=-1) + 1)


@bs("isdag")
def isdag_(G):
    """whether a directed graph has no cycle"""
    _g._need("isdag", G, _g.Digraph)
    return _sorted_nodes(G) is not None


# ------------------------------------------------------------------ searches

_EVENTS = ("discovernode", "finishnode", "startnode", "edgetonew", "edgetodiscovered", "edgetofinished")


def _search(G, s, restart, deep):
    """the events of a breadth-first or (deep) depth-first search as the pages' pseudo-code gives them: (event, node) or
    (event, node, other node, edge)"""
    adj = _adjacent(G)
    state = [0] * G.n  # (1: discovered, 2: finished)
    names = ("edgetonew", "edgetodiscovered", "edgetofinished")
    after = 0
    while True:
        yield "startnode", s
        yield "discovernode", s
        state[s] = 1
        if deep:
            stack = [(s, iter(adj[s]))]
            while stack:
                u, rest = stack[-1]
                for v, e in rest:
                    yield names[state[v]], u, v, e
                    if not state[v]:
                        yield "discovernode", v
                        state[v] = 1
                        stack.append((v, iter(adj[v])))
                        break
                else:
                    state[u] = 2
                    yield "finishnode", u
                    stack.pop()
        else:
            queue = [s]
            for u in queue:
                for v, e in adj[u]:
                    yield names[state[v]], u, v, e
                    if not state[v]:
                        yield "discovernode", v
                        state[v] = 1
                        queue.append(v)
                state[u] = 2
                yield "finishnode", u
        while after < G.n and state[after]:
            after += 1
        if not restart or after == G.n:
            return
        s = after


def _searched(name, nargout, G, s, args, deep):
    _g._need(name, G)
    args = list(args)
    events = ["discovernode"]
    if args and not (type(args[0]) in (Char, Str) and _m._text(args[0]).lower() == "restart"):
        v = args.pop(0)
        if not _g._isnames(v):
            raise _err("%s: the events must be text." % name)
        several = type(v) in (Cell, StrArr)
        events = [x.lower() for x in _g._texts(v)]
        if "allevents" in events:
            events, several = list(_EVENTS), True
        for x in events:
            if x not in _EVENTS:
                raise _err("%s: there is no event '%s'." % (name, x))
        if several:
            events = set(events)
    opts = _options(name, args, ("restart",))
    k = _g._one(G, s)
    log = _search(G, k, _flag(name, opts["restart"]) if opts else False, deep)
    if type(events) is set:
        if nargout > 1:
            raise _err("%s: a second output goes with a single kind of edge event." % name)
        return _event_table(name, G, s, [x for x in log if x[0] in events])
    event = events[0]
    log = [x for x in log if x[0] == event]
    if not event.startswith("edge"):
        if nargout > 1:
            raise _err("%s: a second output goes with a single kind of edge event." % name)
        return _g._same_kind(G, s, np.array([x[1] for x in log], dtype=np.int64))
    m = len(log)
    ends = [x[1] for x in log] + [x[2] for x in log]
    if _g._isnames(s):
        names = G.names()
        T = Cell([Char(names[j]) for j in ends], (m, 2))
    else:
        T = _m._box(np.array(ends, dtype=np.float64).reshape((2, m)) + 1.0)
    return _g._outputs(nargout, T, _g._col([x[3] + 1.0 for x in log]))


def _event_table(name, G, s, log):
    """the table of several kinds of events: its Event is a categorical vector, which MATLAB mode must have"""
    if "categorical" not in _m._B:
        raise _err("%s: a table of events needs categorical arrays, which are not supported in Sagebrush yet: ask for one kind of event at a time." % name)
    if _g._isnames(s):
        raise _err("%s: a table of events with node names is not supported in Sagebrush yet: give the node's number, findnode(G,name)." % name)
    m = len(log)
    edge = [len(x) == 4 for x in log]
    event = _m._B["categorical"].call(1, [Cell([Char(x[0]) for x in log], (m, 1))])
    ends = [x[j] + 1.0 if e else NAN for j in (1, 2) for x, e in zip(log, edge)]
    return make(m, ["Event", "Node", "Edge", "EdgeIndex"], [
        event, _g._col([NAN if e else x[1] + 1.0 for x, e in zip(log, edge)]), _m._box(np.array(ends, dtype=np.float64).reshape((2, m))),
        _g._col([x[3] + 1.0 if e else NAN for x, e in zip(log, edge)])])


@bi("bfsearch")
def bfsearch_(nargout, G, s, *args):
    """[T, E]: breadth-first search from node s: the nodes in the order found, or other events"""
    return _searched("bfsearch", nargout, G, s, args, False)


@bi("dfsearch")
def dfsearch_(nargout, G, s, *args):
    """[T, E]: depth-first search from node s: the nodes in the order found, or other events"""
    return _searched("dfsearch", nargout, G, s, args, True)


# ------------------------------------------------------------------ components

def _pieces(G, edges=None):
    """the component of each node, directions ignored, numbered by their smallest nodes (edges: those that count)"""
    up = list(range(G.n))
    s, t = (G.s, G.t) if edges is None else (G.s[edges], G.t[edges])
    for a, b in zip(s.tolist(), t.tolist()):
        while up[a] != a:
            up[a] = a = up[up[a]]
        while up[b] != b:
            up[b] = b = up[up[b]]
        if a != b:
            up[max(a, b)] = min(a, b)
    out, count = [0] * G.n, 0
    for k in range(G.n):
        # (a root is the smallest node of its component)
        if up[k] == k:
            out[k] = count
            count += 1
        else:
            r = up[k]
            while up[r] != r:
                r = up[r]
            up[k] = r
            out[k] = out[r]
    return out


def _strong(G):
    """the strong component of each node (Tarjan 1972), numbered so that edges between components go from a smaller to a larger
    number: against the order in which the search finishes them, as the published output shows"""
    adj = _adjacent(G)
    num, low, comp = [-1] * G.n, [0] * G.n, [-1] * G.n
    count = found = 0
    path = []
    for r in range(G.n):
        if num[r] >= 0:
            continue
        num[r] = low[r] = count
        count += 1
        path.append(r)
        stack = [(r, iter(adj[r]))]
        while stack:
            u, rest = stack[-1]
            for v, _ in rest:
                if num[v] < 0:
                    num[v] = low[v] = count
                    count += 1
                    path.append(v)
                    stack.append((v, iter(adj[v])))
                    break
                if comp[v] < 0 and num[v] < low[u]:
                    low[u] = num[v]
            else:
                stack.pop()
                if stack and low[u] < low[stack[-1][0]]:
                    low[stack[-1][0]] = low[u]
                if low[u] == num[u]:
                    while True:
                        v = path.pop()
                        comp[v] = found
                        if v == u:
                            break
                    found += 1
    return [found - 1 - c for c in comp]


def _groups_of(bins, k):
    out = [[] for _ in range(k)]
    for j, b in enumerate(bins):
        out[b].append(j)
    return out


def _no_names(name, G):
    if G.names() is not None:
        raise _err("%s: 'OutputForm','cell' of a graph with node names is not supported in Sagebrush: use the vector of bins." % name)


@bi("conncomp")
def conncomp_(nargout, G, *args):
    """[bins, sizes]: the connected component of each node, for a directed graph strong or weak ones, and their sizes"""
    _g._need("conncomp", G)
    opts = _options("conncomp", args, ("outputform", "type"))
    weak = not G.directed
    if "type" in opts:
        if not G.directed:
            raise _err("conncomp: 'Type' is for directed graphs only.")
        weak = _choice("conncomp", "Type", opts["type"], ("strong", "weak")) == "weak"
    cell = _choice("conncomp", "OutputForm", opts.get("outputform", Char("vector")), ("vector", "cell")) == "cell"
    if cell:
        _no_names("conncomp", G)
    bins = _pieces(G) if weak else _strong(G)
    groups = _groups_of(bins, max(bins, default=-1) + 1)
    sizes = _row([float(len(g)) for g in groups])
    if cell:
        return _g._outputs(nargout, _cells([_path(G, g, "number") for g in groups], True), sizes)
    return _g._outputs(nargout, _row([b + 1.0 for b in bins]), sizes)


@bs("condensation")
def condensation_(G):
    """the directed graph of a directed graph's strong components"""
    _g._need("condensation", G, _g.Digraph)
    bins = np.array(_strong(G), dtype=np.int64)
    n = int(bins.max()) + 1 if G.n else 0
    pairs = sorted({(a, b) for a, b in zip(bins[G.s].tolist(), bins[G.t].tolist()) if a != b}) if len(G.s) else []
    return _plain(n, pairs, [])


def _plain(n, pairs, nvars):
    """a directed graph with these edges, sorted pairs of nodes"""
    return _g.Digraph(n, np.array([p[0] for p in pairs], dtype=np.int64), np.array([p[1] for p in pairs], dtype=np.int64), (), nvars)


def _blocks(G):
    """the biconnected component of each edge (Hopcroft and Tarjan 1973), in the order the search finishes them (-1 for a self-loop),
    their nodes, and the cut vertices"""
    adj = _adjacent(G)
    num, low = [-1] * G.n, [0] * G.n
    of, count, found, held = [-1] * len(G.s), 0, 0, []
    for r in range(G.n):
        if num[r] >= 0:
            continue
        num[r] = low[r] = count
        count += 1
        stack = [(r, -1, iter(adj[r]))]
        while stack:
            u, came, rest = stack[-1]
            for v, e in rest:
                if e == came or v == u:
                    continue
                if num[v] < 0:
                    held.append(e)
                    num[v] = low[v] = count
                    count += 1
                    stack.append((v, e, iter(adj[v])))
                    break
                if num[v] < num[u]:
                    held.append(e)
                    low[u] = min(low[u], num[v])
            else:
                stack.pop()
                if stack:
                    p = stack[-1][0]
                    low[p] = min(low[p], low[u])
                    if low[u] >= num[p]:
                        while True:
                            e = held.pop()
                            of[e] = found
                            if e == came:
                                break
                        found += 1
    nodes = [set() for _ in range(found)]
    for b, s, t in zip(of, G.s.tolist(), G.t.tolist()):
        if b >= 0:
            nodes[b].update((s, t))
    nodes = [sorted(x) for x in nodes]
    often = [0] * G.n
    for x in nodes:
        for v in x:
            often[v] += 1
    return of, nodes, [v for v in range(G.n) if often[v] > 1]


@bi("biconncomp")
def biconncomp_(nargout, G, *args):
    """[bins, cut]: the biconnected component of each edge of an undirected graph, and the cut vertices"""
    _g._need("biconncomp", G, _g.Graph)
    opts = _options("biconncomp", args, ("outputform",))
    cell = bool(opts) and _choice("biconncomp", "OutputForm", opts["outputform"], ("vector", "cell")) == "cell"
    if cell:
        _no_names("biconncomp", G)
    of, nodes, cut = _blocks(G)
    return _g._outputs(nargout, _cells([_path(G, x, "number") for x in nodes], True) if cell else _row([b + 1.0 for b in of]),
                    _row([v + 1.0 for v in cut]))


@bi("bctree")
def bctree_(nargout, G):
    """[tree, ind]: the block-cut tree of an undirected graph, and the node of the tree for each node"""
    _g._need("bctree", G, _g.Graph)
    _, nodes, cut = _blocks(G)
    k, c = len(nodes), len(cut)
    ind = [0] * G.n
    for b, x in enumerate(nodes):
        for v in x:
            ind[v] = b + 1
    for j, v in enumerate(cut):
        ind[v] = k + j + 1
    pairs = [(b, ind[v] - 1) for b, x in enumerate(nodes) for v in x if ind[v] > k]
    s, t = [np.array([p[j] for p in pairs], dtype=np.int64) for j in (0, 1)]
    nvars = [("IsComponent", _g._col([j < k for j in range(k + c)], bool)),
             ("ComponentIndex", _g._col([j + 1.0 if j < k else 0.0 for j in range(k + c)])),
             ("CutVertexIndex", _g._col([0.0] * k + [v + 1.0 for v in cut]))]
    return _g._outputs(nargout, _g._build(_g.Graph, k + c, s, t, [], nvars)[0], _row([float(x) for x in ind]))


@bs("subgraph")
def subgraph_(G, nodes):
    """the graph of some nodes, in the order given (or where a logical vector is true), and the edges among them"""
    _g._need("subgraph", G)
    if not _g._isnames(nodes) and _m._isnumlike(nodes) and _m._arr(nodes).dtype.kind == "b":
        on = _m._arr(nodes).reshape(-1)
        if on.size != G.n:
            raise _err("subgraph: a logical vector must have an element for each node.")
        k = np.nonzero(on)[0].astype(np.int64)
    else:
        k = _g.ids(G, nodes)
    if len(set(k.tolist())) != k.size:
        raise _err("subgraph: the nodes must be different.")
    number = np.full(G.n, -1, dtype=np.int64)
    number[k] = np.arange(k.size, dtype=np.int64)
    H = _g._subset(G, np.nonzero((number[G.s] >= 0) & (number[G.t] >= 0))[0])
    rows = k.tolist()
    return _g._build(type(G), k.size, number[H.s], number[H.t], H.evars, [(x, rows_of(c, rows)) for x, c in G.nvars], like=G)[0]


# ------------------------------------------------------------------ order and closure of directed graphs

@bi("toposort")
def toposort_(nargout, G, *args):
    """[n, H]: the nodes of a directed graph without cycles, each before those it has edges to, and the graph in that order"""
    _g._need("toposort", G, _g.Digraph)
    opts = _options("toposort", args, ("order",))
    stable = bool(opts) and _choice("toposort", "Order", opts["order"], ("fast", "stable")) == "stable"
    if _sorted_nodes(G) is None:
        raise _err("toposort: the graph has a cycle.")
    adj = _adjacent(G)
    out = []
    if stable:
        import heapq
        into = np.bincount(G.t, minlength=G.n).tolist() if len(G.t) else [0] * G.n
        ready = [k for k in range(G.n) if not into[k]]
        while ready:
            u = heapq.heappop(ready)
            out.append(u)
            for v, _ in adj[u]:
                into[v] -= 1
                if not into[v]:
                    heapq.heappush(ready, v)
    else:
        # (each node goes before the list once its descendants are in it; the searches start from node 1, 2, ...)
        seen = [False] * G.n
        for r in range(G.n):
            if seen[r]:
                continue
            seen[r] = True
            stack = [(r, iter(adj[r]))]
            while stack:
                u, rest = stack[-1]
                for v, _ in rest:
                    if not seen[v]:
                        seen[v] = True
                        stack.append((v, iter(adj[v])))
                        break
                else:
                    stack.pop()
                    out.append(u)
        out.reverse()
    n = _row([k + 1.0 for k in out])
    return n if nargout < 2 else [n, _g.reordernodes_(1, G, n)]


def _reach(G):
    """the strong components' nodes, whether each has a cycle, the components that an edge leads to from each (ascending), and,
    in a logical matrix, those that a path leads to from each"""
    bins = _strong(G)
    k = max(bins, default=-1) + 1
    groups = _groups_of(bins, k)
    cyclic = [len(g) > 1 for g in groups]
    succ = [set() for _ in range(k)]
    for s, t in zip(G.s.tolist(), G.t.tolist()):
        a, b = bins[s], bins[t]
        if s == t:
            cyclic[a] = True
        if a != b:
            succ[a].add(b)
    succ = [sorted(x) for x in succ]
    reach = np.zeros((k, k), dtype=bool)
    for a in range(k - 1, -1, -1):
        for b in succ[a]:
            if not reach[a, b]:
                reach[a] |= reach[b]
                reach[a, b] = True
        reach[a, a] = cyclic[a]
    return groups, cyclic, succ, reach


@bs("transclosure")
def transclosure_(G):
    """the directed graph with an edge wherever G has a path; so a node on a cycle has an edge to itself"""
    _g._need("transclosure", G, _g.Digraph)
    groups, _, _, reach = _reach(G)
    pairs = []
    for a, g in enumerate(groups):
        to = sorted(v for b in np.nonzero(reach[a])[0].tolist() for v in groups[b])
        pairs.extend((u, v) for u in g for v in to)
    pairs.sort()
    H = _plain(G.n, pairs, G.nvars)
    H.nmeta = G.nmeta
    return H


@bs("transreduction")
def transreduction_(G):
    """the directed graph with the fewest edges that has a path wherever G has one"""
    _g._need("transreduction", G, _g.Digraph)
    groups, cyclic, succ, reach = _reach(G)
    pairs = []
    for a, g in enumerate(groups):
        # (a component becomes the cycle through its nodes by number; its smallest node has the edges to other components
        # and from them: that choice is ours, the page only says that graphs of the same reachability give the same)
        if cyclic[a]:
            pairs.extend(zip(g, g[1:] + g[:1]))
        have = np.zeros(len(groups), dtype=bool)
        for b in succ[a]:
            if not have[b]:
                pairs.append((g[0], groups[b][0]))
                have |= reach[b]
    pairs.sort()
    H = _plain(G.n, pairs, G.nvars)
    H.nmeta = G.nmeta
    return H


# ------------------------------------------------------------------ spanning trees

@bi("minspantree")
def minspantree_(nargout, G, *args):
    """[T, pred]: a minimum spanning tree of an undirected graph, or a forest of them, and each node's predecessor in it"""
    _g._need("minspantree", G, _g.Graph)
    opts = _options("minspantree", args, ("method", "root", "type"))
    dense = _choice("minspantree", "Method", opts.get("method", Char("dense")), ("dense", "sparse")) == "dense"
    forest = _choice("minspantree", "Type", opts.get("type", Char("tree")), ("tree", "forest")) == "forest"
    root = _g._one(G, opts["root"]) if "root" in opts else 0
    c = G.col("Weight")
    m = len(G.s)
    w = [1.0] * m if c is None else _m._arr(c).reshape(-1).astype(np.float64).tolist()
    if any(x != x for x in w):
        raise _err("minspantree: edge weights must not be NaN.")
    roots = [root] + [k for k in range(G.n) if k != root] if G.n else []
    kept = []
    if dense:
        import heapq
        adj = _adjacent(G)
        seen = [False] * G.n
        for r in roots if forest else roots[:1]:
            if seen[r]:
                continue
            seen[r] = True
            heap = [(w[e], e, v) for v, e in adj[r]]
            heapq.heapify(heap)
            while heap:
                _, e, u = heapq.heappop(heap)
                if seen[u]:
                    continue
                seen[u] = True
                kept.append(e)
                for v, f in adj[u]:
                    if not seen[v]:
                        heapq.heappush(heap, (w[f], f, v))
    else:
        up = list(range(G.n))

        def top(a):
            while up[a] != a:
                up[a] = a = up[up[a]]
            return a
        s, t = G.s.tolist(), G.t.tolist()
        for e in sorted(range(m), key=lambda k: w[k]):
            a, b = top(s[e]), top(t[e])
            if a != b:
                up[a] = b
                kept.append(e)
        if not forest and G.n:
            r = top(root)
            kept = [e for e in kept if top(s[e]) == r]
    T = _g._subset(G, np.array(sorted(kept), dtype=np.int64))
    adj = _adjacent(T)
    pred = [NAN] * G.n
    for r in roots if forest else roots[:1]:
        if pred[r] == pred[r]:
            continue
        pred[r] = 0.0
        queue = [r]
        for u in queue:
            for v, _ in adj[u]:
                if pred[v] != pred[v]:
                    pred[v] = u + 1.0
                    queue.append(v)
    return _g._outputs(nargout, T, _row(pred))


# ------------------------------------------------------------------ flow

@bi("maxflow")
def maxflow_(nargout, G, s, t, *args):
    """[mf, GF, cs, ct]: the maximum flow from s to t, the edges it goes through, and a minimum cut"""
    _g._need("maxflow", G)
    _g._most("maxflow", args, 1)
    how = _choice("maxflow", "the algorithm", args[0], ("searchtrees", "augmentpath", "pushrelabel")) if args else "searchtrees"
    if not G.directed and how != "searchtrees":
        raise _err("maxflow: an algorithm can be chosen for a directed graph only.")
    if _g._isnames(s) != _g._isnames(t):
        raise _err("maxflow: node numbers and node names together are not supported in Sagebrush: give one kind.")
    like = s
    s, t = _g._one(G, s), _g._one(G, t)
    if s == t:
        raise _err("maxflow: the source and the target must be different nodes.")
    c = G.col("Weight")
    w = np.ones(len(G.s)) if c is None else _m._arr(c).reshape(-1).astype(np.float64)
    if bool(np.any(np.isnan(w))) or bool(np.any(w < 0)):
        raise _err("maxflow: the edge weights are capacities: they must be nonnegative.")
    # (whole numbers over a power of 2: the flow is exact, and rounded once)
    w = w.tolist()
    q, den = _exact([0.0 if x == INF else x for x in w])
    endless = sum(q) + 1
    room = {}
    for a, b, x, y in zip(G.s.tolist(), G.t.tolist(), q, w):
        if a != b and y > 0:
            room[a, b] = room.get((a, b), 0) + (endless if y == INF else x)
    if how != "searchtrees" and any((b, a) in room for a, b in room):
        raise _err("maxflow: '%s' takes no graph with edges in both directions between two nodes: use 'searchtrees'." % how)
    # arcs k and k + 1 are each other's reverse
    to, left, at = [], [], [[] for _ in range(G.n)]
    for (a, b), x in room.items():
        at[a].append(len(to))
        at[b].append(len(to) + 1)
        to += [b, a]
        left += [x, 0 if G.directed else x]
    total = 0
    while True:
        # Dinic 1970: shortest augmenting paths, a whole level graph at a time
        level = [-1] * G.n
        level[s] = 0
        queue = [s]
        for u in queue:
            for k in at[u]:
                if left[k] and level[to[k]] < 0:
                    level[to[k]] = level[u] + 1
                    queue.append(to[k])
        if level[t] < 0:
            break
        turn = [0] * G.n
        path, u = [], s
        while True:
            if u == t:
                x = min(left[k] for k in path)
                total += x
                for k in path:
                    left[k] -= x
                    left[k ^ 1] += x
                j = next(i for i, k in enumerate(path) if not left[k])
                u = to[path[j] ^ 1]
                del path[j:]
            while turn[u] < len(at[u]):
                k = at[u][turn[u]]
                if left[k] and level[to[k]] == level[u] + 1:
                    break
                turn[u] += 1
            if turn[u] < len(at[u]):
                path.append(k)
                u = to[k]
            elif path:
                u = to[path.pop() ^ 1]
                turn[u] += 1
            else:
                break
    single = _is_single(c)
    if total >= endless:
        if nargout > 1:
            raise _err("maxflow: the flow is infinite: its edges and the cut are not supported in Sagebrush.")
        return _m._box(_as(np.array([[INF]]), single))
    mf = _m._box(_as(np.array([[total / den]]), single))
    if nargout < 2:
        return mf
    net = {}
    for k, (a, b) in enumerate(room):
        f = room[a, b] - left[2 * k]
        if f:
            # (what goes both ways between two nodes cancels)
            net[a, b] = net.get((a, b), 0) + f
    flow = [(a, b, f - net.get((b, a), 0)) for (a, b), f in net.items()]
    flow = [(b, a, -f) if f < 0 and (b, a) not in net else (a, b, f) for a, b, f in flow]
    flow = sorted(x for x in flow if x[2] > 0)
    weight = np.array([x[2] / den for x in flow], dtype=np.float64).reshape((1, len(flow)))
    GF = _plain(G.n, flow, G.nvars)
    GF.nmeta = G.nmeta
    GF.evars = [("Weight", _m._box(_as(weight, single)))]
    side = np.array(level) >= 0
    return _g._outputs(nargout, mf, GF, *[_g._same_kind(G, like, np.nonzero(x)[0].astype(np.int64)) for x in (side, ~side)])


# ------------------------------------------------------------------ matrices

def _symmetric(G, vals):
    """rows, columns and values of a matrix with vals at (s, t), and for an undirected graph at (t, s)"""
    if G.directed:
        return G.s, G.t, vals
    two = G.s != G.t
    return np.concatenate([G.s, G.t[two]]), np.concatenate([G.t, G.s[two]]), np.concatenate([vals, vals[two]])


def _sparse(m, n, rows, cols, vals):
    import _matlab_sparse as sp
    return sp.make(m, n, rows, cols, vals)


@bs("adjacency")
def adjacency_(G, *args):
    """the sparse adjacency matrix: 1 for each edge, or its weight ('weighted'), or the element of a vector"""
    _g._need("adjacency", G)
    _g._most("adjacency", args, 1)
    if _g.ismultigraph_(G):
        raise _err("adjacency: of a graph with parallel edges is not supported in Sagebrush: use simplify first, or edgecount.")
    m = len(G.s)
    vals = np.ones(m)
    if args and type(args[0]) in (Char, Str):
        _choice("adjacency", "the option", args[0], ("weighted",))
        c = G.col("Weight")
        vals = vals if c is None else _m._arr(c).reshape(-1)
    elif args:
        if not _m._isnumlike(args[0]) or type(args[0]) is Char or _m._arr(args[0]).dtype.kind not in "fcb":
            raise _err("adjacency: the weights must be double, single or logical.")
        vals = _m._arr(args[0]).reshape(-1)
        if vals.size != m:
            raise _err("adjacency: there must be a weight for each edge.")
    return _sparse(G.n, G.n, *_symmetric(G, vals))


def _no_loops(name, G):
    if bool(np.any(G.s == G.t)):
        raise _err("%s: the matrix is not defined for a graph with self-loops: remove them, rmedge(G,1:numnodes(G),1:numnodes(G))." % name)


@bs("incidence")
def incidence_(G):
    """the sparse incidence matrix: -1 at the source and 1 at the target of each edge, a column"""
    _g._need("incidence", G)
    _no_loops("incidence", G)
    m = len(G.s)
    e = np.arange(m, dtype=np.int64)
    return _sparse(G.n, m, np.concatenate([G.s, G.t]), np.concatenate([e, e]), np.concatenate([-np.ones(m), np.ones(m)]))


@bs("laplacian")
def laplacian_(G):
    """the sparse Laplacian matrix of an undirected graph: the degrees less the adjacency matrix"""
    _g._need("laplacian", G, _g.Graph)
    _no_loops("laplacian", G)
    if _g.ismultigraph_(G):
        raise _err("laplacian: the matrix is not defined for a graph with parallel edges.")
    one = np.ones(len(G.s))
    return _sparse(G.n, G.n, np.concatenate([G.s, G.t, G.s, G.t]), np.concatenate([G.s, G.t, G.t, G.s]), np.concatenate([one, one, -one, -one]))


# ------------------------------------------------------------------ centrality

_CENTRAL = {"degree": "graph", "indegree": "digraph", "outdegree": "digraph", "closeness": "graph", "incloseness": "digraph",
            "outcloseness": "digraph", "betweenness": "graph digraph", "pagerank": "graph digraph", "eigenvector": "graph",
            "hubs": "digraph", "authorities": "digraph"}


def _edge_values(G, opts, key):
    """the option Cost or Importance: a number for each edge, not negative, and whether they are single"""
    if key not in opts:
        return None, False
    v = opts[key]
    if type(v) in (Char, bool) or not _m._isnumlike(v) or _m._arr(v).dtype.kind != "f":
        raise _err("centrality: the edge weights must be a vector of real numbers.")
    a = _m._arr(v)
    x = a.reshape(-1).astype(np.float64)
    if x.size != len(G.s):
        raise _err("centrality: there must be a weight for each edge.")
    if not bool(np.all((x >= 0) & (x < INF))):
        raise _err("centrality: the edge weights must be finite and not negative.")
    return x, a.dtype.itemsize == 4


@bs("centrality")
def centrality_(G, kind, *args):
    """how central each node is, by degree, closeness, betweenness, page rank, eigenvector, or as a hub or an authority"""
    _g._need("centrality", G)
    kind = _choice("centrality", "the type", kind, tuple(_CENTRAL))
    if G.mclass not in _CENTRAL[kind].split():
        raise _err("centrality: '%s' is not for a %s." % (kind, G.mclass))
    cost = "closeness" in kind or kind == "betweenness"
    known = ("cost",) if cost else ("importance",) if "degree" in kind else ("importance", "tolerance", "maxiterations")
    opts = _options("centrality", args, known + (("followprobability",) if kind == "pagerank" else ()))
    x, single = _edge_values(G, opts, "cost" if cost else "importance")
    if "degree" in kind:
        out = np.zeros(G.n)
        for ends in ((G.s, G.t) if kind == "degree" else (G.s,) if kind == "outdegree" else (G.t,)):
            if len(ends):
                out = out + np.bincount(ends, weights=x if x is not None else np.ones(len(ends)), minlength=G.n)
    elif "closeness" in kind:
        out = _closeness(G, x, kind == "incloseness")
    elif kind == "betweenness":
        out = _betweenness(G, x)
    else:
        tol = _real("centrality", "Tolerance", opts["tolerance"]) if "tolerance" in opts else 1e-4
        most = _whole_option("centrality", opts, "maxiterations", 0, 100)
        if x is not None:
            # (an edge of importance 0 is none)
            G = _g._subset(_g.Digraph(G.n, G.s, G.t) if G.directed else _g.Graph(G.n, G.s, G.t), np.nonzero(x > 0)[0])
            x = x[x > 0]
        else:
            x = np.ones(len(G.s))
        if kind == "pagerank":
            out = _pagerank(G, x, opts, tol, most)
        elif kind == "eigenvector":
            if most < 100:
                raise _err("centrality: fewer than 100 iterations for 'eigenvector' are not supported in Sagebrush: it always finds the eigenvector itself.")
            out = _eigenvector(G, x)
        else:
            out = _hits(G, x, kind == "hubs", tol, most)
    return _m._box(_as(np.asarray(out, dtype=np.float64).reshape((1, G.n)), single))


def _closeness(G, x, into):
    """c(i) = (A/(n-1))^2/C, for A nodes that can be reached, whose distances add up to C"""
    H = type(G)(G.n, G.s, G.t, [] if x is None else [("Weight", _m._box(x.reshape((1, x.size))))])
    costs = _Costs("centrality", H, "auto", _METHODS)
    adj = _adjacent(G, into)
    out = []
    for k in range(G.n):
        d = [y for y in costs.tree(adj, G.n, k)[0] if y != INF]
        a, c = float(len(d) - 1), sum(d)
        out.append(0.0 if not a else INF if not c else a * a / ((G.n - 1.0) * (G.n - 1.0) * c))
    return out


def _betweenness(G, x):
    """Brandes 2001: the shares of the shortest paths through each node, summed from the farthest nodes back"""
    import heapq
    from fractions import Fraction
    H = _g._subset(G, np.nonzero(G.s != G.t)[0])
    if _g.ismultigraph_(H):
        raise _err("centrality: 'betweenness' of a graph with parallel edges is not supported in Sagebrush: use simplify first.")
    if x is not None and bool(np.any(x == 0)):
        raise _err("centrality: for 'betweenness' the costs must be positive.")
    # (exact lengths, so that equally long paths are found equal)
    w = [1] * len(G.s) if x is None else _exact(x.tolist())[0]
    adj = _adjacent(G)
    # (exact shares too, where that takes no time; else in doubles)
    one = Fraction(1) if G.n * len(G.s) <= 100000 else 1.0
    out = [0 * one] * G.n
    for s in range(G.n):
        dist, paths, before = {s: 0}, [0] * G.n, [[] for _ in range(G.n)]
        paths[s] = 1
        order, done, heap = [], [False] * G.n, [(0, s)]
        while heap:
            d, u = heapq.heappop(heap)
            if done[u]:
                continue
            done[u] = True
            order.append(u)
            for v, e in adj[u]:
                y = d + w[e]
                if v not in dist or y < dist[v]:
                    dist[v] = y
                    paths[v], before[v] = paths[u], [u]
                    heapq.heappush(heap, (y, v))
                elif y == dist[v] and not done[v]:
                    paths[v] += paths[u]
                    before[v].append(u)
        share = [0 * one] * G.n
        for v in reversed(order):
            if v != s:
                out[v] += share[v]
                for u in before[v]:
                    share[u] += (one + share[v]) * paths[u] / paths[v]
    return [float(y if G.directed else y / 2) for y in out]


def _pagerank(G, x, opts, tol, most):
    """The power method for the page's random walk.  Its start (all nodes alike) and its end (no score changes by the tolerance
    or more) are those that give the published scores to all their digits."""
    follow = _real("centrality", "FollowProbability", opts["followprobability"]) if "followprobability" in opts else 0.85
    if not 0 <= follow <= 1:
        raise _err("centrality: FollowProbability must be between 0 and 1.")
    if not G.directed and bool(np.any(G.s == G.t)):
        raise _err("centrality: 'pagerank' of an undirected graph with self-loops is not supported in Sagebrush.")
    n = G.n
    if not n:
        return []
    a, b, x = _symmetric(G, x)
    away = np.bincount(a, weights=x, minlength=n) if len(a) else np.zeros(n)
    share = x / away[a] if len(a) else x
    ends = away == 0
    r = np.full(n, 1.0 / n)
    k = 0
    while k < most:
        k += 1
        new = np.full(n, (1 - follow) / n + follow * float(np.sum(r[ends])) / n)
        if len(a):
            new = new + follow * np.bincount(b, weights=share * r[a], minlength=n)
        off = float(np.max(np.abs(new - r)))
        r = new
        if off < tol:
            break
    return r


def _hits(G, x, hubs, tol, most):
    """Kleinberg's hubs and authorities, by the power method in each weak component.  Hubs start alike and stop when none changes by the
    tolerance or more, the authorities follow from the last hubs: so the published scores come out to all their digits."""
    out = np.zeros(G.n)
    for nodes, edges in _by_piece(G):
        n = len(nodes)
        if not len(edges):
            out[nodes] = n / G.n
            continue
        number = np.zeros(G.n, dtype=np.int64)
        number[nodes] = np.arange(n)
        a, b, w = number[G.s[edges]], number[G.t[edges]], x[edges]

        def by(v):
            y = np.bincount(b, weights=w * v[a], minlength=n)
            return y / np.sum(y)
        h = np.full(n, 1.0 / n)
        k = 0
        while k < most:
            k += 1
            new = np.bincount(a, weights=w * by(h)[b], minlength=n)
            new = new / np.sum(new)
            off = float(np.max(np.abs(new - h)))
            h = new
            if off < tol:
                break
        out[nodes] = (h if hubs else by(h)) * (n / G.n)
    return out


def _by_piece(G):
    """the nodes and the edges of each component, directions ignored"""
    bins = _pieces(G)
    groups = _groups_of(bins, max(bins, default=-1) + 1)
    edges = [[] for _ in groups]
    for e, s in enumerate(G.s.tolist()):
        edges[bins[s]].append(e)
    return [(np.array(g, dtype=np.int64), np.array(e, dtype=np.int64)) for g, e in zip(groups, edges)]


def _eigenvector(G, x):
    """in each component the eigenvector of the largest eigenvalue of the adjacency matrix, positive by Perron and Frobenius's theorem;
    computed to full accuracy, whatever the tolerance"""
    out = np.zeros(G.n)
    for nodes, edges in _by_piece(G):
        n = len(nodes)
        if n == 1:
            out[nodes] = 1.0 / G.n
            continue
        number = np.zeros(G.n, dtype=np.int64)
        number[nodes] = np.arange(n)
        s, t, w = _symmetric(_g.Graph(n, number[G.s[edges]], number[G.t[edges]]), x[edges])
        v = None
        if n > 200:
            v, _, failed = _m._B["eigs"].call(3, [_sparse(n, n, s, t, w), 1.0, Char("largestreal")])[:3]
            v = None if _m._scalar(failed) else _m._arr(v).reshape(-1)
        if v is None:
            A = np.zeros((n, n))
            np.add.at(A, (s, t), w)
            v = np.linalg.eigh(A)[1][:, -1]
        v = np.abs(v)
        out[nodes] = v / np.sum(v) * (n / G.n)
    return out


# ------------------------------------------------------------------ isomorphism

def _row_keys(name, var, c, n):
    """each row of a variable as something to compare"""
    if type(c) in (Str, StrArr) or type(c) is Cell and all(type(x) is Char for x in c.a):
        a = [c.s] if type(c) is Str else [_m._text(x) for x in c.a] if type(c) is Cell else list(c.a)
        if any(x is None for x in a):
            raise _err("%s: the variable %s has missing values." % (name, var))
        return [("t",) + tuple(a[k::n]) for k in range(n)]
    if type(c) is Char or not _m._isnumlike(c) or len(_dims(c)) != 2 or _m._arr(c).dtype.kind == "c":
        raise _err("%s: comparing the variable %s, of class %s, is not supported in Sagebrush." % (name, var, _m.class_(c)))
    a = _m._arr(c).astype(np.float64)
    if bool(np.any(np.isnan(a))):
        raise _err("%s: the variable %s has NaN values, which equal nothing." % (name, var))
    return [("n",) + tuple(r) for r in a.T.tolist()]


def _keys_of(name, G, vars_, wanted, n):
    out = [()] * n
    for x in wanted:
        c = next((c for y, c in vars_ if y == x), None)
        if c is None:
            raise _err("%s: there is no variable %s in both graphs." % (name, x))
        out = [p + (q,) for p, q in zip(out, _row_keys(name, x, c, n))]
    return out


def _isomorphism(name, G, H, args):
    """for each node of G the node of H, or None; and the keys of both graphs' edges"""
    _g._need(name, G)
    if type(H) is not type(G):
        raise _err("%s: the inputs must be two graphs or two digraphs." % name)
    opts = _options(name, args, ("nodevariables", "edgevariables"))
    nodevars, edgevars = [_g._texts(opts[k]) if k in opts else [] for k in ("nodevariables", "edgevariables")]
    keys = [_keys_of(name, K, K.evars, edgevars, len(K.s)) for K in (G, H)]
    first = [_keys_of(name, K, K.nvars, nodevars, K.n) for K in (G, H)]
    if G.n != H.n or len(G.s) != len(H.s):
        return None, keys
    # each graph as the edges between two nodes taken together: a label for their number and variables
    labels = {}
    out, into = [], []
    for K, key in zip((G, H), keys):
        pairs = {}
        for s, t, x in zip(K.s.tolist(), K.t.tolist(), key):
            pairs.setdefault((s, t), []).append(x)
        o, i = [[] for _ in range(K.n)], [[] for _ in range(K.n)]
        for (s, t), x in pairs.items():
            x = labels.setdefault((s == t,) + tuple(sorted(x)), len(labels))
            o[s].append((x, t))
            (i if K.directed else o)[t].append((x, s))
        out.append(o)
        into.append(i)

    def refine(colors):
        """colours split by the neighbours' colours until nothing changes; None when the graphs differ"""
        count = len(set(colors[0]))
        while True:
            names, new = {}, []
            for c, o, i in zip(colors, out, into):
                new.append([names.setdefault((c[v], tuple(sorted((x, c[u]) for x, u in o[v])), tuple(sorted((x, c[u]) for x, u in i[v]))), len(names))
                            for v in range(len(c))])
            if sorted(new[0]) != sorted(new[1]):
                return None
            colors = new
            if len(names) == count:
                return colors
            count = len(names)

    names = {}
    colors = [[names.setdefault(x, len(names)) for x in key] for key in first]
    colors = refine(colors) if sorted(colors[0]) == sorted(colors[1]) else None
    if colors is None:
        return None, keys
    # node by node the smallest node of H that can still be completed: so the published permutations come out, and of several
    # the first in lexicographic order
    stack = [(colors, 0, None)]
    while stack:
        colors, v, rest = stack.pop()
        c, d = colors
        if rest is None:
            size, places = {}, {}
            for x in c:
                size[x] = size.get(x, 0) + 1
            for u in range(H.n - 1, -1, -1):
                places.setdefault(d[u], []).append(u)
            c, d = list(c), list(d)
            fresh = -2
            while v < G.n:
                x = c[v]
                if size[x] > 1:
                    if any(size[c[u]] > 1 for o in (out[0][v], into[0][v]) for _, u in o):
                        break
                    # (every neighbour is settled: the nodes of this colour are interchangeable, and the first will do)
                    size[x] -= 1
                    c[v] = d[places[x].pop()] = fresh
                    size[fresh] = 1
                    fresh -= 1
                v += 1
            if v == G.n:
                place = {x: k for k, x in enumerate(d)}
                return [place[x] for x in c], keys
            colors = [c, d]
            rest = places[c[v]][::-1]
        u = rest[0]
        if len(rest) > 1:
            stack.append((colors, v, rest[1:]))
        c, d = list(c), list(d)
        c[v] = d[u] = -1
        new = refine([c, d])
        if new is not None:
            stack.append((new, v + 1, None))
    return None, keys


@bs("isisomorphic")
def isisomorphic_(G1, G2, *args):
    """whether two graphs are the same but for the order of their nodes"""
    return _isomorphism("isisomorphic", G1, G2, args)[0] is not None


@bi("isomorphism")
def isomorphism_(nargout, G1, G2, *args):
    """[P, edgeperm]: an order of the second graph's nodes that makes it the first, [] without one, and the order of its edges"""
    p, keys = _isomorphism("isomorphism", G1, G2, args)
    if p is None:
        return _g._outputs(nargout, _none(), _none())
    P = _g._col([k + 1.0 for k in p])
    if nargout < 2:
        return P
    H, idx = _g.reordernodes_(2, G2, P)
    was = (_m._arr(idx).reshape(-1) - 1).astype(np.int64).tolist()
    free = {}
    for k in range(len(was) - 1, -1, -1):
        free.setdefault((int(H.s[k]), int(H.t[k]), keys[1][was[k]]), []).append(k)
    return [P, _g._col([free[s, t, x].pop() + 1.0 for s, t, x in zip(G1.s.tolist(), G1.t.tolist(), keys[0])])]
