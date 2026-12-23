"""What Graph(...) and DiGraph(...) accept (dictionaries, edge lists,
matrices, rules, graph6/sparse6/dig6 strings), and exact weighted shortest
paths: _sage_graph.py's less used half, imported when needed.

One edge per pair of vertices is stored, so input with parallel edges is
refused (NotImplementedError) rather than merged.
"""


def _sa():
    import sage_all
    return sage_all


FORMATS = ("adjacency_matrix", "weighted_adjacency_matrix", "seidel_adjacency_matrix", "incidence_matrix",
           "dict_of_lists", "dict_of_dicts", "list_of_edges", "vertices_and_edges", "rule", "int", "Graph",
           "graph6", "sparse6", "dig6", "NX", "igraph")

_NOT_A_GRAPH = "This input cannot be turned into a graph"


def _parallel(u, v):
    return NotImplementedError("this input has parallel edges between %r and %r: multigraphs are not supported yet "
                               "(multiedges=False keeps one edge)" % (u, v))


def admit(n):
    """Refuse n vertices that don't fit in memory, before making them."""
    import _capacity
    need, allowance = 200 * int(n), _capacity.heap_figure() // 2
    if need > allowance:
        import _memguard
        raise _memguard.memory_guard("A graph on %d vertices" % n, need, allowance, "one graph")


def _is_matrix(data):
    return hasattr(data, "nrows") and hasattr(data, "ncols")


def _is_vertices_and(data):
    """Whether data is [vertices, edges] (not a list of two edges)."""
    return (isinstance(data, list) and len(data) == 2 and isinstance(data[0], list) and isinstance(data[1], list)
            and (not data[1] or isinstance(data[1][0], (list, tuple))))


def _guess(G, data):
    if _is_matrix(data):
        n = data.nrows()
        if n != data.ncols():
            return "incidence_matrix"
        if G._directed or all(data[i, j] == data[j, i] for i in range(n) for j in range(i)):
            return "adjacency_matrix"
        return "incidence_matrix"
    if isinstance(data, dict):
        return "dict_of_dicts" if data and all(isinstance(nb, dict) for nb in data.values()) else "dict_of_lists"
    if isinstance(data, str):
        if G._directed:
            return "dig6"
        return "sparse6" if data.startswith((":", ">>sparse6<<")) else "graph6"
    if isinstance(data, int):
        return "int"
    if isinstance(data, list):
        if len(data) == 2 and callable(data[1]) and not isinstance(data[1], (list, tuple)):
            return "rule"
        return "vertices_and_edges" if _is_vertices_and(data) else "list_of_edges"
    raise ValueError(_NOT_A_GRAPH)


def fill(G, data, format, loops, multiedges, weighted, no_empty=None):
    """Put data's vertices and edges into the empty graph G; loops,
    multiedges and weighted are the constructor's arguments, None where the
    input decides; no_empty: a label {} in a dict_of_dicts is None."""
    guessed = format is None
    if format is not None and format not in FORMATS:
        raise ValueError("Unknown input format %r" % (format,))
    if format is None:
        format = _guess(G, data)
    elif format in ("NX", "igraph", "Graph"):
        raise NotImplementedError("Graph(..., format=%r) is not supported yet" % format)
    elif format == "seidel_adjacency_matrix" and G._directed:
        raise ValueError("unknown input format %r" % format)
    elif format.endswith("_matrix") and not _is_matrix(data):
        raise ValueError(_NOT_A_GRAPH)
    if format == "int":
        if data < 0:
            raise ValueError("The number of vertices cannot be strictly negative!")
        admit(data)
        G.add_vertices(range(data))
    elif format in ("dict_of_lists", "dict_of_dicts"):
        _dictionary(G, data, format, loops, multiedges, guessed, no_empty)
    elif format == "list_of_edges":
        for e in data:
            G._add(*_edge(e))
    elif format == "vertices_and_edges":
        vertices, edges = data
        G.add_vertices(vertices)
        for e in edges:
            G._add(*_edge(e))
    elif format == "rule":
        _rule(G, data, loops)
    elif format == "incidence_matrix":
        _incidence(G, data, loops, multiedges)
    elif format == "seidel_adjacency_matrix":
        _seidel(G, data)
    elif format.endswith("adjacency_matrix"):
        _adjacency(G, data, loops, multiedges, weighted, format.startswith("weighted"))
    else:
        _string(G, data, format, loops, multiedges)


def _edge(e):
    from _sage_graph import _edge_spec
    return _edge_spec(e, False)


def _dictionary(G, data, format, loops, multiedges, guessed, no_empty):
    values = list(data.values())
    dicts = [isinstance(nb, dict) for nb in values]
    if format == "dict_of_dicts" and not all(dicts):
        raise ValueError("input dict must be a consistent format")
    if format == "dict_of_dicts":
        # (labels that are all lists give parallel edges, one for each label)
        lists = multiedges is None and values and any(values) and all(isinstance(l, list) for nb in values for l in nb.values())
        _ends_first(G, data)
        seen = set()
        for v, nb in data.items():
            for w, l in nb.items():
                if v == w and not _loop_ok(G, loops):
                    raise ValueError("the graph was built with loops=False but input M has a loop at %s" % (v,))
                if lists:
                    # (an undirected edge given from both ends: the first list counts, an empty one too)
                    if not G._directed and (w, v) in seen:
                        continue
                    seen.add((v, w))
                    if not l:
                        continue
                    if len(l) > 1:
                        raise _parallel(v, w)
                    l = l[0]
                if no_empty and isinstance(l, dict) and not l:
                    l = None
                G._add(v, w, l)
        G._multi = bool(lists) and any(G._adj.values())
        return
    # (a dictionary of neighbours, some of them perhaps with labels, which are
    # not read, as Sage's; but labels in the first ones are, so a mixture is refused there,
    # unless the format is given)
    if guessed and dicts and dicts[0] and values[0]:
        raise ValueError("input dict must be a consistent format")
    if not all(isinstance(nb, (list, dict, tuple, set, frozenset, range)) for nb in values):
        raise ValueError(_NOT_A_GRAPH)
    _ends_first(G, data)
    for v, nb in data.items():
        seen = set()
        for w in nb:
            if v == w and not _loop_ok(G, loops):
                raise ValueError("the graph was built with loops=False but input D has a loop at %s" % (v,))
            if w in seen:
                if multiedges is None:
                    raise _parallel(v, w)
                raise ValueError("non-multigraph got several edges (%s, %s)" % (v, w))
            seen.add(w)
            G._add(v, w, None)


def _ends_first(G, data):
    """Add the dictionary's vertices and then their neighbours, before any
    edge: a None among them is a new vertex."""
    G.add_vertices(dict.fromkeys([*data, *(w for nb in data.values() for w in nb)]))


def _loop_ok(G, loops):
    """Allow loops in G if the caller left that to the input."""
    if loops is None:
        G._loops = True
    return G._loops


def _rule(G, data, loops):
    vertices, f = data
    vertices = list(vertices)
    G.add_vertices(vertices)
    for i, u in enumerate(vertices):
        for v in vertices if G._directed else vertices[i:]:
            if not G._directed and u == v and loops is not None and not loops:
                continue
            if f(u, v):
                if u == v:
                    _loop_ok(G, loops)
                G.add_edge(u, v)


def _count(a):
    """The nonnegative integer a (an entry of a matrix over any ring), or
    None if it isn't one."""
    try:
        n = int(a)
        return n if n >= 0 and a == n else None
    except (TypeError, ValueError, ArithmeticError):
        return None


def _adjacency(G, M, loops, multiedges, weighted, weights_only):
    n = min(M.nrows(), M.ncols())
    if M.nrows() != M.ncols():
        raise ValueError("an adjacency matrix must be a square matrix")
    G.add_vertices(range(n))
    entries = []
    for i in range(n):
        for j in range(n):
            if M[i, j]:
                entries.append((i, j, M[i, j]))
    if not G._directed:
        for i, j, a in entries:
            # (given by format only: one of the two halves would be lost)
            if M[j, i] != a:
                raise ValueError("the adjacency matrix of a non-directed graph must be symmetric")
        entries = [e for e in entries if e[0] <= e[1]]
    counts = [_count(a) for _, _, a in entries]
    if weights_only and weighted is not None and not weighted:
        raise ValueError("Format was weighted_adjacency_matrix but weighted was False.")
    if weights_only or weighted:
        labelled = True
    elif None in counts:
        if weighted is not None:
            raise ValueError("the adjacency matrix of a non-weighted graph must have only nonnegative integer entries")
        labelled = True
    else:
        labelled = False
    if labelled and (weights_only or not G._directed):
        G._weighted = True
    for (i, j, a), m in zip(entries, counts):
        if i == j and not _loop_ok(G, loops):
            raise ValueError("the adjacency matrix of a non-weighted graph must have zeroes on the diagonal")
        if labelled:
            G.add_edge(i, j, a)
        elif m > 1 and (multiedges is None or multiedges):
            raise _parallel(i, j)
        else:
            G.add_edge(i, j)


def _seidel(G, M):
    n = M.nrows()
    if M.ncols() != n or any(M[i, j] != M[j, i] for i in range(n) for j in range(i)):
        raise ValueError("the adjacency matrix of a Seidel graph must be symmetric")
    if any(M[i, i] for i in range(n)):
        raise ValueError("the adjacency matrix of a Seidel graph must have 0s on the main diagonal")
    if any(M[i, j] not in (0, 1, -1) for i in range(n) for j in range(i)):
        raise ValueError("the adjacency matrix of a Seidel graph must have only 0,1,-1 integer entries")
    G.add_vertices(range(n))
    for i in range(n):
        for j in range(i + 1, n):
            if M[i, j] == -1:
                G.add_edge(i, j)


def _negative(a):
    try:
        return bool(a < 0)
    except TypeError:
        return False  # (an entry of a ring with no order)


def _incidence(G, M, loops, multiedges):
    n = M.nrows()
    edges = []
    # (one negative entry, and every column is of an oriented edge)
    oriented = not G._directed and any(_negative(M[i, k]) for i in range(n) for k in range(M.ncols()))
    for k in range(M.ncols()):
        at = [i for i in range(n) if M[i, k]]
        got = [M[i, k] for i in at]
        if G._directed:
            if not at:
                continue
            if len(at) != 2:
                raise ValueError("there must be two nonzero entries (-1 & 1) per column")
            if sorted(got) != [-1, 1]:
                raise ValueError("each column represents an edge: -1 goes to 1")
            edges.append((at[0], at[1]) if got[0] == -1 else (at[1], at[0]))
            continue
        if len(at) == 1 and oriented:
            raise ValueError("column %s of the (oriented) incidence matrix contains only one nonzero value" % k)
        if len(at) == 1:
            if got != [2]:
                raise ValueError("each column of a non-oriented incidence matrix must sum to 2, but column %s does not" % k)
            edges.append((at[0], at[0]))
        elif len(at) == 2 and (sorted(got) == [-1, 1] if oriented else got == [1, 1]):
            edges.append((at[0], at[1]))
        else:
            raise ValueError("there must be one or two nonzero entries per column in an incidence matrix, got entries %s in column %s" % (got, k))
    G.add_vertices(range(n))
    seen = set()
    for u, v in edges:
        if (u, v) in seen and multiedges is None:
            raise _parallel(u, v)
        seen.add((u, v))
        if u == v:
            _loop_ok(G, loops)
        G.add_edge(u, v)


def _bits(text):
    """The bits of a graph6 body: six for each character, the high one first."""
    for c in text:
        x = ord(c) - 63
        if not 0 <= x < 64:
            raise RuntimeError("the string seems corrupt: %r is not a graph6 character" % c)
        for k in range(5, -1, -1):
            yield x >> k & 1


def _order(s):
    """(n, rest) from a string that begins with an encoded order n."""
    def number(t, k):
        if len(t) < k:
            raise RuntimeError("the string seems corrupt: it is too short")
        n = 0
        for b in _bits(t[:k]):
            n = 2 * n + b
        return n, t[k:]
    if s.startswith("~~"):
        return number(s[2:], 6)
    if s.startswith("~"):
        return number(s[1:], 3)
    return number(s, 1)


def _string(G, s, format, loops, multiedges):
    if not isinstance(s, str):
        raise ValueError(_NOT_A_GRAPH)
    if G._directed != (format == "dig6"):
        raise ValueError("Unknown input format %r" % format)
    s = s.split("\n", 1)[0]
    head = ">>%s<<" % format
    if s.startswith(head):
        s = s[len(head):]
    if format == "sparse6":
        if not s.startswith(":"):
            raise RuntimeError("the string seems corrupt: a sparse6 string begins with ':'")
        s = s[1:]
    n, body = _order(s)
    admit(n)
    edges = []
    if format == "sparse6":
        # (Brendan McKay's formats.txt: pairs of a bit b and a k-bit number x)
        k = max(n - 1, 0).bit_length()
        bits = list(_bits(body))
        v, seen = 0, set()
        for at in range(0, len(bits) - k, k + 1):
            v += bits[at]
            x = 0
            for b in bits[at + 1:at + 1 + k]:
                x = 2 * x + b
            if v >= n:
                break
            if x > v:
                v = x
            else:
                if (x, v) in seen and multiedges is None:
                    raise _parallel(x, v)
                seen.add((x, v))
                edges.append((x, v))
        if loops is None:
            G._loops = True
    else:
        need = n * n if format == "dig6" else n * (n - 1) // 2
        size = (need + 5) // 6
        if len(body) != size:
            raise RuntimeError("the string (%s) seems corrupt: for n = %d, the string is too %s" % (s, n, "short" if len(body) < size else "long"))
        bits = _bits(body)
        pairs = ((u, v) for u in range(n) for v in range(n)) if format == "dig6" else ((u, v) for v in range(n) for u in range(v))
        edges = [e for e, b in zip(pairs, bits) if b]
    G.add_vertices(range(n))
    for u, v in edges:
        if u == v:
            _loop_ok(G, loops)
        G.add_edge(u, v)


# ---------------------------------------------------------------- weights

_START = object()  # the predecessor of a search's first vertex (None may be a vertex)


class _BadWeight:
    """The error of an edge whose weight can't be used, raised when it is."""

    def __init__(self, error):
        self.error = error


def _weight(e, weight_function):
    w = e[2] if weight_function is None else weight_function(e)
    if w is None and weight_function is None:
        return 1
    parent = getattr(w, "parent", None)
    if callable(parent):
        try:
            finite = parent().characteristic() != 0
        except (AttributeError, NotImplementedError, TypeError):
            finite = False
        if finite:
            return _BadWeight(TypeError("the weight %r of %r is in %s, which has no order" % (w, e, parent())))
    try:
        if isinstance(w, str):
            raise TypeError
        x = float(w)
    except OverflowError:
        return w  # (an integer or a rational larger than a float)
    except (TypeError, ValueError):
        return _BadWeight(ValueError("the weight function cannot find the weight of %r" % (e,)))
    if x != x:
        return _BadWeight(ValueError("the weight of %r is not a number" % (e,)))
    return w


_UNUSABLE = (ValueError, TypeError, LookupError, ArithmeticError, AttributeError)


def _checked(e, weight_function):
    """e's weight, an error of any kind a ValueError that names e."""
    try:
        w = _weight(e, weight_function)
    except _UNUSABLE as error:
        raise ValueError("the weight function cannot find the weight of %r" % (e,)) from error
    if isinstance(w, _BadWeight):
        raise w.error
    return w


def weights(G, weight_function=None, check_weight=True):
    """{u: {v: weight}}, the out-neighbours of every vertex: the labels, or
    weight_function's values, one for an undirected edge. With check_weight an
    unusable weight anywhere is an error, else only one that a search meets."""
    adj = {v: {} for v in G._adj}
    for e in G.edges(sort=False):
        w = _checked(e, weight_function) if check_weight else _weight(e, weight_function)
        adj[e[0]][e[1]] = w
        if not G._directed:
            adj[e[1]][e[0]] = w
    return adj


class _Along:
    """weights()'s value with each weight found when a search meets its edge,
    weight_function called with (u, v, label) for a step from u to v."""

    def __init__(self, G, weight_function):
        self.G, self.f, self.known = G, weight_function, {}

    def __len__(self):
        return len(self.G._adj)

    def __getitem__(self, u):
        if u not in self.known:
            self.known[u] = {v: _weight((u, v, l), self.f) for v, l in self.G._adj[u].items()}
        return self.known[u]


def dijkstra(u, adj):
    """(distance, predecessor) from u, exact in the weights' own ring."""
    import heapq
    dist, prev, done = {u: 0}, {u: _START}, set()
    heap, k = [(0, 0, u)], 0
    while heap:
        d, _, x = heapq.heappop(heap)
        if x in done:
            continue
        done.add(x)
        for y, w in adj[x].items():
            if isinstance(w, _BadWeight):
                raise w.error
            if w < 0:
                raise ValueError("the graph contains an edge with negative weight (algorithm='Bellman-Ford_Boost' allows them)")
            t = d + w
            if y not in dist or t < dist[y]:
                dist[y], prev[y] = t, x
                k += 1
                heapq.heappush(heap, (t, k, y))
    return dist, prev


def bellman_ford(u, adj):
    """(distance, predecessor) from u, negative weights allowed; a negative
    cycle that u reaches is an error, since then there is no shortest path."""
    dist, prev, rounds, active = {u: 0}, {u: _START}, 0, [u]
    while active:
        if rounds >= len(adj):
            # (a path of least weight has fewer edges than there are vertices)
            raise ValueError("the graph contains a negative cycle")
        rounds += 1
        changed = {}
        for x in active:
            for y, w in adj[x].items():
                if isinstance(w, _BadWeight):
                    raise w.error
                t = dist[x] + w
                if y not in dist or t < dist[y]:
                    dist[y], prev[y] = t, x
                    changed[y] = True
        active = list(changed)
    return dist, prev


def bfs(G, u, cutoff=None):
    """(distance, predecessor) from u, every edge of length 1."""
    from _sage_graph import _sorted
    dist, prev, frontier, d = {u: 0}, {u: _START}, [u], 0
    while frontier and (cutoff is None or d < cutoff):
        d += 1
        found = []
        for x in frontier:
            for y in _sorted(G._adj[x]):
                if y not in dist:
                    dist[y], prev[y] = d, x
                    found.append(y)
        frontier = found
    return dist, prev


_UNWEIGHTED = ("BFS", "BFS_Bid")
_NEGATIVE = "Bellman-Ford_Boost"
_ONE = _UNWEIGHTED + ("Dijkstra_Bid", "Dijkstra_NetworkX", "Dijkstra_Bid_NetworkX", _NEGATIVE)
_EVERY = ("BFS", "Dijkstra_Boost", "Dijkstra_NetworkX", _NEGATIVE)


def search(G, u, by_weight=False, algorithm=None, weight_function=None, check_weight=True, cutoff=None, every=False):
    """(distance, predecessor) from u by the algorithm named, as Sage names
    them (the ones of a name agree on the distances): for one path, or every
    one (shortest_paths), whose algorithms, weights and default differ."""
    if algorithm is not None and algorithm not in (_EVERY if every else _ONE):
        raise ValueError("unknown algorithm %r" % (algorithm,))
    by_weight = by_weight or weight_function is not None
    if by_weight and algorithm in _UNWEIGHTED:
        raise ValueError("the %r algorithm does not work on weighted graphs" % algorithm)
    if not by_weight:
        return bfs(G, u, cutoff if algorithm in (None, "BFS") else None)
    if every:
        adj = weights(G, weight_function, check_weight)
        if algorithm is None and any(not isinstance(w, _BadWeight) and w < 0 for nb in adj.values() for w in nb.values()):
            algorithm = _NEGATIVE
    else:
        if check_weight:
            for e in G.edges(sort=False):
                _checked(e, weight_function)
        adj = _Along(G, weight_function)
    return (bellman_ford if algorithm == _NEGATIVE else dijkstra)(u, adj)


def path_to(prev, v):
    """The path to v in a tree of predecessors, [] if v isn't in it."""
    if v not in prev:
        return []
    path = [v]
    while prev[path[-1]] is not _START:
        path.append(prev[path[-1]])
    path.reverse()
    return path


def weighted_orientation(G, weight_function=None, check_weight=True):
    """{v: [w, ...]}: an orientation of G whose largest total weight of the
    edges out of a vertex is least, by integer programming."""
    from sage_all import MixedIntegerLinearProgram
    adj = weights(G, weight_function, True)
    p = MixedIntegerLinearProgram(maximization=False)
    b, top = p.new_variable(binary=True), p.new_variable()
    edges = [(u, v) for u, v, _ in G.edges(sort=True)]
    leaving = {v: [] for v in G._adj}
    for i, (u, v) in enumerate(edges):
        # (b[i] is 1 when the edge goes from u to v)
        leaving[u].append((adj[u][v], b[i]))
        leaving[v].append((adj[u][v], 1 - b[i]))
    for terms in leaving.values():
        if terms:
            p.add_constraint(sum(w * x for w, x in terms) - top[0] <= 0)
    out = {v: [] for v in G._adj}
    if edges:
        p.set_objective(top[0])
        p.solve()
        chosen = p.get_values(b)
        for i, (u, v) in enumerate(edges):
            if chosen[i] > 0.5:
                out[u].append(v)
            else:
                out[v].append(u)
    return out
