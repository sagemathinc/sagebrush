"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), graphs.CycleGraph(5), ...; vertices, edges with
labels, degrees, adjacency and Laplacian matrices, distances, connected
components, printed as Sage prints them.  Simple graphs (with loops and edge
labels; no multiple edges yet)."""


import _sage_graph_search as _search
from _sage_combinat import EmptySetError
from sage_permgroup import PermutationGroup as _PermutationGroup
from sage_permgroup import PermutationGroupElement as _PermutationGroupElement


def _sa():
    import sage_all
    return sage_all


def _vkey(v):
    """A sort key for vertices of mixed types (as Sage sorts them)."""
    return (str(type(v).__name__ != "int" and not isinstance(v, int)), v if isinstance(v, (int, tuple, str)) else repr(v))


def _sorted(vs):
    try:
        return sorted(vs)
    except TypeError:
        return sorted(vs, key=repr)



def _edge_spec(e, single):
    """(u, v, label) from an edge given as a pair or a triple; other lengths
    are Sage's errors (its messages differ between delete_edge and
    delete_edges)."""
    n = len(e)  # (TypeError "object of type 'int' has no len()")
    if n == 3:
        # unpacked, not tuple(e): an object may claim a length of 3 and
        # yield millions of items, or never stop; unpacking asks for a 4th
        # at most (the hardening review's HARD-658-1)
        u, v, label = e
        return u, v, label
    if n == 2:
        u, v = e
        return u, v, None
    if n > 3:
        raise ValueError("too many values to unpack (expected 2, got %d)" % n if single else "too many values to unpack (expected 2)")
    raise ValueError("need more than %d value%s to unpack" % (n, "" if n == 1 else "s"))


def _sq_shape(n):
    """An n x n matrix within the matrix entry cap, checked before its rows
    are allocated (daybreak2's HARD-6B4-1: Graph(10000).adjacency_matrix()
    allocated 10^8 entries first)."""
    from _sage_matrix import _shape
    _shape(n, n)


# (laplacian_matrix's default_weight when the caller gave none, distinct from an explicit None)
_NO_DEFAULT_WEIGHT = object()


class GenericGraph:
    """Common code of Graph and DiGraph.

    EXAMPLES::

        sage: isinstance(graphs.CycleGraph(3), Graph), isinstance(digraphs.Circuit(3), DiGraph)
        (True, True)
    """

    _directed = False

    def __init__(self, data=None, name=None, loops=None, multiedges=None, weighted=None, format=None, **kwds):
        if multiedges:
            # one label per vertex pair is stored: refuse rather than merge
            raise NotImplementedError("multigraphs (multiedges=True) are not supported yet")
        self._adj = {}      # v -> {w: label} (out-neighbours)
        self._in = {}       # v -> {u: label} (in-neighbours, directed only)
        # Plain nonnegative integers can occupy their own vertex slots.
        # Other labels are returned first, in insertion order. A label
        # mapped into an integer's slot also displaces that integer.
        self._mapped = {}
        self._slots = set()
        self._capacity = 10
        self._free = 0
        self._name = name or ""
        self._weighted = weighted
        self._loops = data._loops if loops is None and isinstance(data, GenericGraph) else bool(loops)
        self._pos = None
        if data is None:
            return
        if isinstance(data, GenericGraph):
            if weighted is None:
                self._weighted = data._weighted
            for v in data.vertices(sort=False):
                self.add_vertex(v)
            for u, v, l in data.edges(sort=False):
                self.add_edge(u, v, l)
            if not name:
                self._name = data._name
            self._pos = None if data._pos is None else dict(data._pos)
            return
        if isinstance(data, int):
            for v in range(data):
                self.add_vertex(v)
            return
        if isinstance(data, dict):
            for v in data:
                self.add_vertex(v)
            for v, nb in data.items():
                if isinstance(nb, dict):
                    for w, l in nb.items():
                        self.add_edge(v, w, l)
                else:
                    for w in nb:
                        self.add_edge(v, w)
            return
        if isinstance(data, (list, tuple)):
            # a list of edges
            for e in data:
                if len(e) == 3:
                    self.add_edge(e[0], e[1], e[2])
                else:
                    self.add_edge(e[0], e[1])
            return
        if hasattr(data, "nrows") and hasattr(data, "ncols"):
            n = data.nrows()
            for v in range(n):
                self.add_vertex(v)
            for i in range(n):
                for j in range(n):
                    a = data[i, j]
                    if a and (self._directed or i <= j):
                        self.add_edge(i, j, None if a == 1 and not weighted else a)
            return
        raise TypeError("cannot make a graph from %r" % (data,))

    # ---- construction
    def add_vertex(self, v=None):
        """Add a vertex.

        EXAMPLES::

            sage: G = Graph(); G.add_vertex(3); G.vertices(sort=True)
            [3]
        """
        new = v is None
        if new:
            v = 0
            while v in self._adj:
                v += 1
        if v not in self._adj:
            if len(self._slots) == self._capacity:
                self._capacity *= 2
            if isinstance(v, int) and 0 <= v < self._capacity and v not in self._slots:
                slot = v
            else:
                while self._free in self._slots:
                    self._free += 1
                slot = self._free
                self._mapped[v] = slot
            self._slots.add(slot)
            self._adj[v] = {}
            self._in[v] = {}
        return v if new else None

    def add_vertices(self, vs):
        """Add several vertices.

        EXAMPLES::

            sage: G = Graph(); G.add_vertices([1, 2]); G.order()
            2
        """
        for v in vs:
            self.add_vertex(v)

    def add_edge(self, u, v=None, label=None):
        """Add an edge (u, v) with an optional label.

        EXAMPLES::

            sage: G = Graph(); G.add_edge(1, 2); G.edges(sort=True)
            [(1, 2, None)]
        """
        if v is None:
            if len(u) == 3:
                u, v, label = u
            else:
                u, v = u
        self.add_vertex(u)
        self.add_vertex(v)
        self._adj[u][v] = label
        if u == v:
            self._loops = True
        if self._directed:
            self._in[v][u] = label
        else:
            self._adj[v][u] = label

    def add_edges(self, edges):
        """Add several edges.

        EXAMPLES::

            sage: G = Graph(); G.add_edges([(1, 2), (2, 3)]); G.size()
            2
        """
        for e in edges:
            self.add_edge(*e) if isinstance(e, tuple) and len(e) in (2, 3) else self.add_edge(e)

    def delete_edge(self, u, v=None, label=None):
        """Remove an edge (u, v), given as two vertices or as one pair or
        (u, v, label) triple; an edge or a vertex that is not in the graph
        is ignored, as in Sage.

        EXAMPLES::

            sage: G = graphs.CycleGraph(4); G.delete_edge(0, 1); G.delete_edge((1, 2, None)); G.size()
            2
            sage: G.delete_edge(0, 2); G.delete_edge(7, 8); G.size()
            2
            sage: g = Graph([(0, 1, 'red')]); g.delete_edge(0, 1, 'blue'); g.delete_edges([(0, 1, 'blue')]); g.size()
            1
            sage: g.delete_edges([(0, 1, 'red', 'extra')])
            Traceback (most recent call last):
            ...
            ValueError: too many values to unpack (expected 2)
            sage: g.delete_edges([(0, 1, 'red')]); g.size()
            0
        """
        if v is None:
            u, v, label = _edge_spec(u, True)
        nbrs = self._adj.get(u, {})
        if v not in nbrs or (label is not None and not (nbrs[v] == label)):
            # a missing edge, or one with another label (a label of None
            # matches any edge), is left alone, as in Sage
            return
        nbrs.pop(v)
        if self._directed:
            self._in.get(v, {}).pop(u, None)
        else:
            self._adj.get(v, {}).pop(u, None)

    def delete_edges(self, edges):
        """Remove several edges: pairs or (u, v, label) triples, from any
        iterable; those not in the graph are ignored.

        EXAMPLES::

            sage: g = Graph(); g.add_edges([(1, 5), (9, 2), (2, 5), (1, 9)])
            sage: g.delete_edges([(1, 5), (2, 5, None), (1, 2)]); g.edges(sort=True)
            [(1, 9, None), (2, 9, None)]
        """
        for e in edges:
            self.delete_edge(*_edge_spec(e, False))

    def delete_vertices(self, vertices):
        """Remove several vertices and their edges; if one is not in the
        graph, a ValueError and nothing removed.

        EXAMPLES::

            sage: G = graphs.CycleGraph(5); G.delete_vertices([0, 1]); G.order(), G.size()
            (3, 2)
            sage: G.delete_vertices([2, 42])
            Traceback (most recent call last):
            ...
            ValueError: vertex (42) not in the graph
        """
        vs = list(vertices)
        for v in vs:
            if not self._has(v):
                raise ValueError("vertex (%s) not in the graph" % (v,))
        for v in vs:
            if v in self._adj:
                self.delete_vertex(v)

    def _has(self, v):
        # (an unhashable vertex is not in the graph: Sage's ValueError, not
        # a TypeError)
        try:
            return v in self._adj
        except TypeError:
            return False

    def delete_vertex(self, v):
        """Remove a vertex and its edges (a ValueError if it is not in the
        graph).

        EXAMPLES::

            sage: G = graphs.CycleGraph(4); G.delete_vertex(0); G.order(), G.size()
            (3, 2)
            sage: G.delete_vertex(42)
            Traceback (most recent call last):
            ...
            ValueError: vertex (42) not in the graph
        """
        if not self._has(v):
            raise ValueError("vertex (%s) not in the graph" % (v,))
        for w in list(self._adj[v]):
            self.delete_edge(v, w)
        for u in list(self._in.get(v, {})):
            self.delete_edge(u, v)
        slot = self._mapped.pop(v, v)
        self._slots.remove(slot)
        self._free = min(self._free, slot)
        del self._adj[v]
        self._in.pop(v, None)

    # ---- data
    def name(self, new=None):
        """The name (or set it).

        EXAMPLES::

            sage: graphs.CycleGraph(5).name()
            'Cycle graph'
        """
        if new is not None:
            self._name = new
            return None
        return self._name

    def __repr__(self):
        kind = "Digraph" if self._directed else "Graph"
        if any(v in self._adj[v] for v in self._adj):
            kind = "Looped " + kind.lower()
        s = "%s on %d %s" % (kind, len(self._adj), "vertex" if len(self._adj) == 1 else "vertices")
        return (self._name + ": " + s) if self._name else s

    def __str__(self):
        return self._name if self._name else repr(self)

    def _latex_(self):
        return repr(self)

    def is_directed(self):
        """Whether the graph is directed.

        EXAMPLES::

            sage: Graph().is_directed(), DiGraph().is_directed()
            (False, True)
        """
        return self._directed

    def vertices(self, sort=False, key=None, degree=None, vertex_property=None):
        """The vertices, in graph order unless sorting is requested.

        EXAMPLES::

            sage: graphs.CycleGraph(4).vertices(sort=True)
            [0, 1, 2, 3]
        """
        if not sort and key is not None:
            raise ValueError("sort keyword is False, yet a key function is given")
        vs = list(self._mapped) + sorted(v for v in self._adj if v not in self._mapped)
        if degree is not None:
            vs = [v for v in vs if self.degree(v) == degree]
        if vertex_property is not None:
            vs = [v for v in vs if vertex_property(v)]
        return sorted(vs, key=key) if sort else vs

    def __iter__(self):
        return iter(self.vertices(sort=False))

    def __contains__(self, v):
        try:
            return v in self._adj
        except TypeError:
            return False

    def __len__(self):
        return len(self._adj)

    def order(self):
        """The number of vertices.

        EXAMPLES::

            sage: graphs.PetersenGraph().order()
            10
        """
        return _sa().Integer(len(self._adj))

    num_verts = n_vertices = order

    def edges(self, vertices=None, labels=True, sort=True, key=None, sort_vertices=True):
        """The edges (u, v, label), sorted by default.

        EXAMPLES::

            sage: graphs.CycleGraph(4).edges(sort=True)
            [(0, 1, None), (0, 3, None), (1, 2, None), (2, 3, None)]
            sage: graphs.CycleGraph(4).edges(sort=True, labels=False)
            [(0, 1), (0, 3), (1, 2), (2, 3)]
        """
        out = []
        seen = set()
        for u in self._adj:
            for v, l in self._adj[u].items():
                if not self._directed:
                    # Set-valued labels can be incomparable in both directions.
                    if (v, u) in seen:
                        continue
                    seen.add((u, v))
                    a, b = (u, v)
                    try:
                        if b < a:
                            a, b = b, a
                    except TypeError:
                        if repr(b) < repr(a):
                            a, b = b, a
                    out.append((a, b, l))
                else:
                    out.append((u, v, l))
        if sort:
            try:
                out.sort(key=lambda e: (e[0], e[1]))
            except TypeError:
                out.sort(key=lambda e: (repr(e[0]), repr(e[1])))
        if not labels:
            return [(a, b) for a, b, _ in out]
        return out

    edge_iterator = edges

    def size(self):
        """The number of edges.

        EXAMPLES::

            sage: graphs.PetersenGraph().size()
            15
        """
        count = sum(map(len, self._adj.values()))
        if not self._directed:
            count = (count + sum(v in nb for v, nb in self._adj.items())) // 2
        return _sa().Integer(count)

    num_edges = n_edges = size

    def has_edge(self, u, v=None, label=None):
        """Whether (u, v) is an edge.

        EXAMPLES::

            sage: graphs.CycleGraph(4).has_edge(0, 1), graphs.CycleGraph(4).has_edge(0, 2)
            (True, False)
        """
        if v is None:
            u, v = u[0], u[1]
        return u in self._adj and v in self._adj[u]

    def edge_label(self, u, v):
        """The label of the edge (u, v).

        EXAMPLES::

            sage: DiGraph({0: {1: 'a'}}).edge_label(0, 1)
            'a'
        """
        return self._adj[u][v]

    def edges_incident(self, vertices=None, labels=True, sort=False):
        """The edges at the given vertex (or vertices): those of edges() that
        contain it (out-edges for a digraph).

        EXAMPLES::

            sage: graphs.PetersenGraph().edges_incident(5, labels=False)
            [(0, 5), (5, 7), (5, 8)]
            sage: DiGraph({0: [1, 2], 2: [0]}).edges_incident(2)
            [(2, 0, None)]
        """
        if vertices is None:
            vs = self.vertices(sort=False)
        elif isinstance(vertices, (list, set, frozenset)) or (isinstance(vertices, tuple) and vertices not in self._adj):
            vs = list(vertices)
        else:
            vs = [vertices]
        out, seen = [], set()
        all_e = self.edges(sort=True)
        for v in vs:
            for e in all_e:
                if (e[0] == v or (not self._directed and e[1] == v)) and (e[0], e[1]) not in seen:
                    seen.add((e[0], e[1]))
                    out.append(e)
        if sort:
            out.sort(key=lambda e: (e[0], e[1]))
        return out if labels else [(a, b) for a, b, _ in out]

    def neighbors(self, v, closed=False):
        """The neighbours of v (out- and in-neighbours of a digraph).

        EXAMPLES::

            sage: graphs.CycleGraph(5).neighbors(0)
            [1, 4]
        """
        nb = list(self._adj[v])
        if self._directed:
            nb += [u for u in self._in[v] if u not in self._adj[v]]
        nb = _sorted(nb)
        return ([v] if closed else []) + nb

    neighbors_out_ = neighbors

    def neighbor_out_iterator(self, v):
        """An iterator over the out-neighbours.

        EXAMPLES::

            sage: sorted(DiGraph({0: [1, 2]}).neighbor_out_iterator(0))
            [1, 2]
        """
        return iter(self._adj[v])

    def neighbors_out(self, v):
        """The out-neighbours.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).neighbors_out(0)
            [1, 2]
        """
        return _sorted(self._adj[v])

    def neighbors_in(self, v):
        """The in-neighbours.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).neighbors_in(2)
            [0, 1]
        """
        return _sorted(self._in[v]) if self._directed else _sorted(self._adj[v])

    def degree(self, vertices=None, labels=False):
        """The degree of v, or the list of degrees.

        EXAMPLES::

            sage: graphs.CycleGraph(5).degree(), graphs.CycleGraph(5).degree(0)
            ([2, 2, 2, 2, 2], 2)
        """
        def deg(v):
            d = len(self._adj[v]) + (len(self._in[v]) if self._directed else 0)
            if not self._directed and v in self._adj[v]:
                d += 1
            return _sa().Integer(d)
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: deg(v) for v in vs}
            return [deg(v) for v in vs]
        if vertices in self._adj:
            return deg(vertices)
        return [deg(v) for v in vertices]

    def adjacency_matrix(self, sparse=None, vertices=None, **kwds):
        """The adjacency matrix (vertices in sorted order).

        EXAMPLES::

            sage: graphs.CycleGraph(4).adjacency_matrix()
            [0 1 0 1]
            [1 0 1 0]
            [0 1 0 1]
            [1 0 1 0]
        """
        vs = vertices if vertices is not None else self.vertices(sort=True)
        idx = {v: i for i, v in enumerate(vs)}
        n = len(vs)
        _sq_shape(n)
        rows = [[0] * n for _ in range(n)]
        for u in vs:
            for v in self._adj[u]:
                rows[idx[u]][idx[v]] = 1
        return _sa().matrix(_sa().ZZ, rows)

    am = adjacency_matrix

    def weighted_adjacency_matrix(self, sparse=None, vertices=None, default_weight=None):
        """The adjacency matrix with the edge labels as entries; an edge with no label (None) has default_weight,
        and without one it is a ValueError, as Sage's.

        EXAMPLES::

            sage: DiGraph({0: {1: 2}, 1: {2: 1}, 2: {}}).weighted_adjacency_matrix()
            [0 2 0]
            [0 0 1]
            [0 0 0]
        """
        vs = vertices if vertices is not None else self.vertices(sort=True)
        idx = {v: i for i, v in enumerate(vs)}
        n = len(vs)
        _sq_shape(n)
        rows = [[0] * n for _ in range(n)]
        used = False
        for u in vs:
            for v, l in self._adj[u].items():
                if l is None:
                    if default_weight is None:
                        raise ValueError("cannot find the weight of (%r, %r, None). Consider setting parameter 'default_weight'" % (u, v))
                    l = default_weight
                    used = True
                rows[idx[u]][idx[v]] = l
        M = _sa().matrix(rows)
        if used and hasattr(default_weight, "parent"):
            # (over the default weight's ring too: QQ(2) keeps QQ, as Sage's)
            R = (M.base_ring()(0) + default_weight).parent()
            if R is not M.base_ring():
                M = M.change_ring(R)
        return M

    def laplacian_matrix(self, weighted=None, vertices=None, **kwds):
        """D - A, the degrees on the diagonal: weighted by the edge labels for a
        weighted graph (weighted=None: the graph's own), and for a digraph the
        in-degrees (indegree=False: the out-degrees), as Sage's; signless=True
        gives D + A, and normalized=True scales by D^(-1/2) on both sides.

        EXAMPLES::

            sage: graphs.CycleGraph(4).laplacian_matrix()
            [ 2 -1  0 -1]
            [-1  2 -1  0]
            [ 0 -1  2 -1]
            [-1  0 -1  2]
            sage: Graph([(0, 1, 3)], weighted=True).laplacian_matrix()
            [ 3 -3]
            [-3  3]
            sage: D = DiGraph([(0, 1, 3)], weighted=True)
            sage: D.laplacian_matrix(), D.laplacian_matrix(indegree=False)
            (
            [ 0 -3]  [ 3 -3]
            [ 0  3], [ 0  0]
            )
        """
        # (indegree, normalized and signless as keywords, Sage's, so the
        # signature is unchanged)
        indegree = kwds.pop("indegree", True)
        normalized = kwds.pop("normalized", False)
        signless = kwds.pop("signless", False)
        default_weight = kwds.pop("default_weight", _NO_DEFAULT_WEIGHT)
        if weighted is None:
            weighted = bool(self._weighted)
        # (default_weight passed on only when given, None too: a subclass's weighted_adjacency_matrix keeps its
        # own default, and sees an explicit None as Sage's does)
        wkw = {} if default_weight is _NO_DEFAULT_WEIGHT else {"default_weight": default_weight}
        A = self.weighted_adjacency_matrix(vertices=vertices, **wkw) if weighted else self.adjacency_matrix(vertices=vertices)
        n = A.nrows()
        if self.is_directed() and indegree:
            deg = [sum(A[k, i] for k in range(n)) for i in range(n)]
        else:
            deg = [sum(A[i, k] for k in range(n)) for i in range(n)]
        sgn = 1 if signless else -1
        rows = [[(deg[i] if i == j else 0) + sgn * A[i, j] for j in range(n)] for i in range(n)]
        if normalized:
            # (Sage's D^(-1/2) (D -+ A) D^(-1/2), a degree 0 scaled by 1)
            sq = [_sa().QQ(1) / _sa().sqrt(d) if d else 1 for d in deg]
            rows = [[sq[i] * rows[i][j] * sq[j] for j in range(n)] for i in range(n)]
        # (over the weights' ring: a weight 1/2 makes it QQ's, even where it cancels: a loop 1/2's [0] is over QQ)
        M = _sa().matrix(rows) if normalized else _sa().matrix(A.base_ring(), rows)
        if normalized and any(deg) and M.base_ring() is _sa().ZZ:
            # (Sage's D^(-1/2) is over QQ once a degree is nonzero, though
            # every 1/sqrt(d) is rational)
            M = M.change_ring(_sa().QQ)
        return M

    kirchhoff_matrix = laplacian_matrix

    def spanning_trees_count(self, root_vertex=None):
        """The number of spanning trees (Kirchhoff's theorem): of a weighted
        graph, weighted by its edges' labels, and of a digraph the spanning
        out-trees rooted at root_vertex (default: the first vertex), each
        edge directed away from the root, as Sage's (a digraph had none: it
        was Graph's only). The empty graph has none.

        EXAMPLES::

            sage: graphs.CompleteGraph(5).spanning_trees_count()
            125
            sage: Graph([(0, 1, 3), (1, 2, 2), (0, 2, 5)], weighted=True).spanning_trees_count()
            31
            sage: D = DiGraph([(0, 1, 3), (1, 2, 2), (2, 0, 5), (0, 2, 1)], weighted=True)
            sage: [D.spanning_trees_count(r) for r in D]
            [9, 10, 15]
            sage: Graph().spanning_trees_count()
            0
        """
        # (as Sage's: the vertices in the graph's own order, the first the
        # root; an undirected graph's root_vertex is unused)
        if not self.order():
            return 0
        vertices = list(self)
        M = self.kirchhoff_matrix(vertices=vertices)
        n = M.nrows()
        if not self.is_directed():
            if n == 1:
                return M.base_ring()(1)
            return M.base_ring()(_sa().matrix(M.base_ring(), [[M[i, j] for j in range(1, n)] for i in range(1, n)]).det())
        if root_vertex is None:
            index = 0
        elif root_vertex not in vertices:
            raise ValueError("vertex (%s) not in the graph" % (root_vertex,))
        else:
            index = vertices.index(root_vertex)
        rows = [[M[i, j] + (1 if i == j == index else 0) for j in range(n)] for i in range(n)]
        return M.base_ring()(abs(_sa().matrix(M.base_ring(), rows).det()))

    def to_dictionary(self, edge_labels=False, multiple_edges=False):
        """{vertex: neighbours} (or {vertex: {neighbour: label}}).

        EXAMPLES::

            sage: graphs.CycleGraph(4).to_dictionary()
            {0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2]}
        """
        out = {}
        for v in _sorted(self._adj):
            if edge_labels:
                out[v] = {w: self._adj[v][w] for w in _sorted(self._adj[v])}
            else:
                out[v] = _sorted(self._adj[v])
        return out

    def _dijkstra(self, u, adj=None):
        """(distance, predecessor) from u with the edge labels as weights."""
        import heapq
        from math import isfinite
        if adj is None:
            adj = self._adj
        dist, prev, done = {u: 0}, {u: None}, set()
        heap, k = [(0, 0, u)], 0
        while heap:
            d, _, x = heapq.heappop(heap)
            if x in done:
                continue
            done.add(x)
            for y, w in adj[x].items():
                if w is None:
                    w = 1
                if w < 0:
                    raise ValueError("by_weight: edge weights must be nonnegative")
                candidate = d + w
                # A NaN or overflowing path cannot improve an infinite distance.
                if isinstance(candidate, float) and not isfinite(candidate):
                    continue
                if y not in dist or candidate < dist[y]:
                    dist[y], prev[y] = candidate, x
                    k += 1
                    heapq.heappush(heap, (candidate, k, y))
        return dist, prev

    def distance(self, u, v, by_weight=False):
        """The length of a shortest path from u to v (+Infinity if none);
        with by_weight, the least total of the edge labels.

        EXAMPLES::

            sage: graphs.CycleGraph(6).distance(0, 3)
            3
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).distance(0, 1, by_weight=True)
            2
        """
        if by_weight:
            dist, _ = self._dijkstra(u)
            return dist[v] if v in dist else _sa().infinity
        if u == v:
            return _sa().Integer(0)
        seen = {u: 0}
        frontier = [u]
        while frontier:
            nxt = []
            for x in frontier:
                for y in self._adj[x]:
                    if y not in seen:
                        seen[y] = seen[x] + 1
                        if y == v:
                            return _sa().Integer(seen[y])
                        nxt.append(y)
            frontier = nxt
        return _sa().infinity

    def shortest_path(self, u, v, by_weight=False):
        """A shortest path from u to v, as a list of vertices.

        EXAMPLES::

            sage: graphs.CycleGraph(6).shortest_path(0, 2)
            [0, 1, 2]
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).shortest_path(0, 1, by_weight=True)
            [0, 2, 1]
        """
        if by_weight:
            dist, prev = self._dijkstra(u)
            if v not in prev:
                return []
            path = [v]
            while prev[path[-1]] is not None:
                path.append(prev[path[-1]])
            return list(reversed(path))
        prev = {u: None}
        frontier = [u]
        while frontier and v not in prev:
            nxt = []
            for x in frontier:
                for y in _sorted(self._adj[x]):
                    if y not in prev:
                        prev[y] = x
                        nxt.append(y)
            frontier = nxt
        if v not in prev:
            return []
        path = [v]
        while prev[path[-1]] is not None:
            path.append(prev[path[-1]])
        return list(reversed(path))

    def connected_components(self, sort=True):
        """The connected components (lists of vertices, the biggest first).

        EXAMPLES::

            sage: Graph({0: [1], 2: [3], 4: []}).connected_components()
            [[0, 1], [2, 3], [4]]
        """
        seen = set()
        out = []
        for v in _sorted(self._adj):
            if v in seen:
                continue
            comp = []
            st = [v]
            seen.add(v)
            while st:
                x = st.pop()
                comp.append(x)
                nb = list(self._adj[x]) + (list(self._in[x]) if self._directed else [])
                for y in nb:
                    if y not in seen:
                        seen.add(y)
                        st.append(y)
            out.append(_sorted(comp))
        out.sort(key=lambda c: -len(c))
        return out

    def is_connected(self):
        """Whether the (underlying) graph is connected.

        EXAMPLES::

            sage: graphs.CycleGraph(4).is_connected(), Graph({0: [], 1: []}).is_connected()
            (True, False)
        """
        return len(self.connected_components()) <= 1

    def copy(self, immutable=None):
        """A copy.

        EXAMPLES::

            sage: G = graphs.CycleGraph(4); H = G.copy(); H.add_edge(0, 2); G.size(), H.size()
            (4, 5)
        """
        H = type(self).__new__(type(self))
        GenericGraph.__init__(H, self)
        return H

    def show(self, **options):
        """Show the graph's picture (plot's options, and the picture's:
        figsize, title, ...).

        EXAMPLES::

            sage: graphs.CycleGraph(4).show()  # random
        """
        from sage_plot import GRAPHICS_OPTIONS
        gopts = {k: options.pop(k) for k in list(options) if k in GRAPHICS_OPTIONS}
        self.plot(**options).show(**gopts)

    def show3d(self, *args, **kwds):
        """Show a 3d picture (not supported).

        EXAMPLES::

            sage: graphs.CycleGraph(4).show3d()
            Traceback (most recent call last):
            ...
            NotImplementedError: Graph.show3d is not supported in Sagebrush
        """
        raise NotImplementedError("Graph.show3d is not supported in Sagebrush")

    def get_pos(self):
        """The vertices' positions, {vertex: (x, y)}, or None if there are none.

        EXAMPLES::

            sage: graphs.CycleGraph(4).get_pos()[0]
            (0.0, 1.0)
            sage: Graph([(0, 1)]).get_pos() is None
            True
        """
        return None if self._pos is None else dict(self._pos)

    def set_pos(self, pos):
        """Set the vertices' positions, {vertex: (x, y)}.

        EXAMPLES::

            sage: G = Graph([(0, 1)]); G.set_pos({0: (0, 0), 1: (1, 0)}); G.get_pos()
            {0: (0, 0), 1: (1, 0)}
        """
        self._pos = None if pos is None else dict(pos)

    def plot(self, **options):
        """A picture of the graph: at its positions if it has them for every
        vertex (a named graph's), else a spring layout; edges as lines
        (arrows for a directed graph), loops as small circles.

        Options: layout ('spring' or 'circular'), pos, iterations, save_pos,
        vertex_labels, vertex_size, vertex_color, vertex_colors, partition,
        edge_color, edge_colors, edge_style, edge_thickness, edge_labels,
        edge_labels_background, color_by_label, loop_size, graph_border, and the picture's (figsize,
        title, ...).  Others are refused.  Sagebrush's spring layout is its
        own (web/graph/spring.ts), the same every time; Sage's is random, so
        the positions differ.

        EXAMPLES::

            sage: graphs.CycleGraph(4).plot()
            Graphics object consisting of 9 graphics primitives
            sage: digraphs.Circuit(3).plot(edge_labels=True)
            Graphics object consisting of 10 graphics primitives
            sage: Graph([(0, 1), (1, 2)]).plot(partition=[[0, 2], [1]])
            Graphics object consisting of 7 graphics primitives
            sage: Graph([(0, 1)]).plot(vertex_shape='s')
            Traceback (most recent call last):
            ...
            NotImplementedError: Graph.plot option 'vertex_shape' is not supported in Sagebrush
        """
        return _plot_graph(self, options)

    def set_latex_options(self, **kwds):
        """Options for LaTeX output (ignored here).

        EXAMPLES::

            sage: G = digraphs.Circuit(3); G.set_latex_options(color_by_label={1: "red"})
        """
        self._latex_options = kwds

    def set_edge_label(self, u, v, label):
        """Set the label of the edge (u, v).

        EXAMPLES::

            sage: G = Graph([(1, 2)]); G.set_edge_label(1, 2, "a"); G.edges(sort=True)
            [(1, 2, 'a')]
        """
        if v not in self._adj.get(u, {}):
            if not self._directed and u in self._adj.get(v, {}):
                u, v = v, u
            else:
                raise ValueError("%r is not an edge" % ((u, v),))
        self._adj[u][v] = label
        if self._directed:
            self._in[v][u] = label
        else:
            self._adj[v][u] = label

    def cartesian_product(self, other):
        """The graph on pairs, adjacent along one coordinate at a time."""
        if self.is_directed() != other.is_directed():
            raise TypeError("the graphs should be both directed or both undirected")
        # Admit the vertex dictionaries and the two sets of lifted edges
        # before building the adjacency tables.
        import _capacity
        m, n = int(self.order()), int(other.order())
        need = 256 * m * n + 128 * (n * int(self.size()) + m * int(other.size()))
        limit = _capacity.heap_figure() // 4
        if need > limit:
            import _memguard
            raise _memguard.memory_guard("A graph on %d vertices" % (m * n), need, limit, "one graph")
        product = DiGraph() if self.is_directed() else Graph()
        product.add_vertices((u, v) for u in self for v in other)
        for u, w in self.edges(labels=False, sort=False):
            for v in other:
                product.add_edge((u, v), (w, v))
        for v, w in other.edges(labels=False, sort=False):
            for u in self:
                product.add_edge((u, v), (u, w))
        return product

    def is_isomorphic(self, other, certificate=False, edge_labels=False):
        """Whether the graphs are isomorphic (respecting edge labels if
        asked), with an isomorphism as certificate.

        EXAMPLES::

            sage: graphs.CycleGraph(5).is_isomorphic(graphs.PetersenGraph())
            False
            sage: G = digraphs.Circuit(3); H = DiGraph([(1, 2), (2, 0), (0, 1)])
            sage: G.is_isomorphic(H, certificate=True)
            (True, {0: 0, 1: 1, 2: 2})
        """
        r = _isomorphism(self, other, edge_labels)
        if certificate:
            return (r is not None, r)
        return r is not None

    def __eq__(self, o):
        return isinstance(o, GenericGraph) and o._directed == self._directed and set(self._adj) == set(o._adj) and \
            sorted(map(repr, self.edges(sort=False))) == sorted(map(repr, o.edges(sort=False)))

    def __hash__(self):
        return hash((self._directed, len(self._adj)))

    def relabel(self, perm=None, inplace=True):
        """Relabel the vertices 0..n-1 (or by a dict).

        EXAMPLES::

            sage: G = graphs.GridGraph([2, 2]); G.relabel(); G.vertices(sort=True)
            [0, 1, 2, 3]
        """
        vs = list(self)
        if perm is None:
            perm = {v: i for i, v in enumerate(vs)}
        elif isinstance(perm, dict):
            perm = {**{v: v for v in vs}, **perm}
        else:
            perm = dict(zip(sorted(vs), perm))
        if len(set(perm.values())) != len(perm):
            raise NotImplementedError("Non injective relabeling")
        H = type(self)()
        H._loops = self._loops
        H._name = self._name
        H._weighted = self._weighted
        if self._pos is not None:
            H._pos = {perm[v]: self._pos[v] for v in vs if v in self._pos}
        for v in vs:
            H.add_vertex(perm[v])
        # Relabel the existing slots in vertex order. Even an integer
        # label can now occupy a different slot from its value.
        H._mapped = {perm[v]: self._mapped.get(v, v) for v in vs}
        H._slots = self._slots.copy()
        H._capacity, H._free = self._capacity, self._free
        for u, v, l in self.edges(sort=False):
            H.add_edge(perm[u], perm[v], l)
        if inplace:
            self._adj, self._in = H._adj, H._in
            self._mapped, self._slots = H._mapped, H._slots
            self._capacity, self._free = H._capacity, H._free
            self._pos = H._pos
            return None
        return H


_NO_EDGE = object()  # "no such edge" (never equal to a user's label)


def _isomorphism(G, H, labels):
    """An isomorphism G -> H (a dict) or None: colour refinement, then
    backtracking."""
    if G._directed != H._directed:
        return None
    VG, VH = G.vertices(sort=False), H.vertices(sort=False)
    if len(VG) != len(VH):
        return None
    EG, EH = G.edges(sort=False), H.edges(sort=False)
    if len(EG) != len(EH):
        return None

    def adj(X):
        out = {v: {} for v in X.vertices(sort=False)}
        inn = {v: {} for v in X.vertices(sort=False)}
        for u, v, l in X.edges(sort=False):
            l = l if labels else None
            out[u][v] = l
            inn[v][u] = l
            if not X._directed:
                out[v][u] = l
                inn[u][v] = l
        return out, inn

    oG, iG = adj(G)
    oH, iH = adj(H)

    # refine both in lockstep, with a shared palette
    cg = {v: () for v in VG}
    ch = {v: () for v in VH}
    for _ in range(len(VG) + 1):
        sg = {v: (cg[v], tuple(sorted((repr(l), cg[w]) for w, l in oG[v].items())), tuple(sorted((repr(l), cg[w]) for w, l in iG[v].items()))) for v in VG}
        sh = {v: (ch[v], tuple(sorted((repr(l), ch[w]) for w, l in oH[v].items())), tuple(sorted((repr(l), ch[w]) for w, l in iH[v].items()))) for v in VH}
        if sorted(map(repr, sg.values())) != sorted(map(repr, sh.values())):
            return None
        pal = sorted(set(map(repr, sg.values())))
        ng = {v: pal.index(repr(sg[v])) for v in VG}
        nh = {v: pal.index(repr(sh[v])) for v in VH}
        done = len(set(ng.values())) == len(set(cg.values())) if cg and isinstance(next(iter(cg.values())), int) else False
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


_PLOT_OPTIONS = {"layout", "pos", "iterations", "save_pos", "vertex_labels", "vertex_size",
                 "vertex_color", "vertex_colors", "partition", "edge_color", "edge_colors",
                 "edge_style", "edge_thickness", "edge_labels", "color_by_label", "loop_size",
                 "graph_border", "edge_labels_background"}


def _rainbow(n):
    """Sage's rainbow(n): n colours of evenly spaced hue, full saturation and value."""
    import colorsys
    out = []
    for i in range(n):
        r, g, b = colorsys.hsv_to_rgb(i / n, 1.0, 1.0)
        out.append("#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255)))
    return out


def _spring_pos(G, vs, iterations):
    """{vertex: (x, y)} from lib/_graph_spring.py (web/graph/spring.ts's
    layout, bit for bit): vertices as 20-unit boxes, scaled so that an edge
    is about one unit long, y up."""
    import _graph_spring as sp
    ids = {v: "v%d" % i for i, v in enumerate(vs)}
    nodes = [(ids[v], 20, 20, None) for v in vs]
    # (the edges in plot's order, sorted: the canvas view lays them out
    # again in that order, and the layout depends on it)
    edges = [(ids[u], ids[v]) for u, v, _ in G.edges(sort=True) if u != v]
    out = sp.spring_layout(nodes, edges, 0, iterations)
    if out is None:
        raise NotImplementedError("a spring layout of a graph this large is not supported in Sagebrush "
                                  "(at most %d vertices and %d edges)" % (sp.MAX_NODES, sp.MAX_EDGES))
    return {v: ((out[ids[v]][0] + 10) / 64, -(out[ids[v]][1] + 10) / 64) for v in vs}


def _bounded(items, budget, what):
    """The items, read one at a time: at most budget of them (repeats and
    ones that name nothing count too), else refused, so that an endless
    iterable is refused rather than read forever (HARD-856-2/3)."""
    import itertools
    out = list(itertools.islice(iter(items), budget + 1))
    if len(out) > budget:
        raise NotImplementedError("Graph.plot: %s of more than %d items is not supported in Sagebrush" % (what, budget))
    return out


def _sa_plot():
    import sage_plot
    return sage_plot


def _plot_graph(G, options):
    import math
    import _graph_spring as sp
    sa = _sa()
    # (one admission for every layout, given positions too: a primitive per
    # edge, a loop a 49-point line, a text per label, HARD-856-1)
    if G.order() > sp.MAX_NODES or G.size() > sp.MAX_EDGES:
        raise NotImplementedError("a picture of a graph this large is not supported in Sagebrush "
                                  "(at most %d vertices and %d edges)" % (sp.MAX_NODES, sp.MAX_EDGES))
    from sage_plot import GRAPHICS_OPTIONS
    options = dict(options)
    gopts = {k: options.pop(k) for k in list(options) if k in GRAPHICS_OPTIONS}
    for k in options:
        if k not in _PLOT_OPTIONS:
            raise NotImplementedError("Graph.plot option %r is not supported in Sagebrush" % k)
    vs = _sorted(G._adj)
    n = len(vs)
    layout = options.get("layout")
    pos = options.get("pos")
    if layout not in (None, "spring", "circular"):
        raise NotImplementedError("Graph.plot layout %r is not supported in Sagebrush (only 'spring' and 'circular')" % (layout,))
    if pos is None and layout is None and G._pos is not None and all(v in G._pos for v in vs):
        pos = G._pos
    pos_from_spring = False
    if pos is None or layout is not None:
        if layout == "circular":
            pos = _circle(vs)
        else:
            pos = _spring_pos(G, vs, options.get("iterations"))
            pos_from_spring = True
    missing = [v for v in vs if v not in pos]
    if missing:
        raise ValueError("vertex %r has no position" % (missing[0],))
    pos = {v: (float(pos[v][0]), float(pos[v][1])) for v in vs}
    if options.get("save_pos"):
        G._pos = dict(pos)
    edge_color = options.get("edge_color", "black")
    thickness = options.get("edge_thickness", 1)
    style = {"solid": "-", "dashed": "--", "dotted": ":", "dashdot": "-."}.get(options.get("edge_style", "solid"))
    if style is None:
        raise ValueError("edge_style must be 'solid', 'dashed', 'dotted' or 'dashdot', not %r" % (options.get("edge_style"),))
    edges = G.edges(sort=True)
    # (colours by the edge's index in edges: a label need not be hashable,
    # CORR-896-3)
    colour_of = {}
    cbl = options.get("color_by_label")
    if cbl:
        if isinstance(cbl, dict):
            for i, (_, _, l) in enumerate(edges):
                try:
                    if l in cbl:
                        colour_of[i] = cbl[l]
                except TypeError:
                    pass
        elif callable(cbl):
            # (a function of the label, as Sage's, CORR-896-1)
            for i, (_, _, l) in enumerate(edges):
                colour_of[i] = cbl(l)
        else:
            try:
                distinct = {l for _, _, l in edges}
            except TypeError:
                raise NotImplementedError("Graph.plot color_by_label=True with unhashable edge labels is not supported in Sagebrush "
                                          "(give a dict or a function of the label)")
            pal = dict(zip(_sorted(distinct), _rainbow(len(distinct))))
            colour_of = {i: pal[l] for i, (_, _, l) in enumerate(edges)}
    # (the edges indexed once; every item read counted, HARD-856-2)
    index = {}
    for i, e in enumerate(edges):
        index[(e[0], e[1])] = i
        if not G._directed:
            index[(e[1], e[0])] = i
    budget = [sp.MAX_EDGES]
    for c, es in _bounded((options.get("edge_colors") or {}).items(), sp.MAX_EDGES, "edge_colors"):
        got = _bounded(es, budget[0], "edge_colors")
        budget[0] -= len(got)
        for e in got:
            hit = index.get((e[0], e[1]))
            if hit is not None:
                colour_of[hit] = c
    size = options.get("vertex_size", 200)
    r = math.sqrt(float(size)) * 0.9
    loop = float(options.get("loop_size", 0.075))
    g = sa.Graphics()
    # (a directed edge whose reverse is an edge too: each drawn a little to
    # its left, so that the two arrows and their labels are apart; by 1.2%
    # of the layout's extent, within a vertex's marker at the default size)
    xs, ys = [p[0] for p in pos.values()] or [0.0], [p[1] for p in pos.values()] or [0.0]
    off = 0.012 * max(max(xs) - min(xs), max(ys) - min(ys), 1e-9)

    def ends(u, v):
        if not (G._directed and (v, u) in index):
            return pos[u], pos[v]
        (x0, y0), (x1, y1) = pos[u], pos[v]
        L = math.hypot(x1 - x0, y1 - y0) or 1.0
        nx, ny = -(y1 - y0) / L * off, (x1 - x0) / L * off
        return (x0 + nx, y0 + ny), (x1 + nx, y1 + ny)
    for i, e in enumerate(edges):
        u, v, _ = e
        c = colour_of.get(i, edge_color)
        if u == v:
            # (a circle of radius loop_size through the vertex, up and to
            # its left, CORR-896-4)
            x, y = pos[u]
            cx, cy, rr = x - loop / math.sqrt(2), y + loop / math.sqrt(2), loop
            g += sa.line([(cx + rr * math.cos(2 * math.pi * k / 48), cy + rr * math.sin(2 * math.pi * k / 48)) for k in range(49)],
                         color=c, thickness=thickness, linestyle=style)
        elif G._directed:
            a, b = ends(u, v)
            g += sa.arrow(a, b, color=c, thickness=thickness, _head_clearance=r + 1, linestyle=style)
        else:
            g += sa.line([pos[u], pos[v]], color=c, thickness=thickness, linestyle=style)
    # (every member read counted, repeats and others too, HARD-856-3)
    left = [sp.MAX_NODES]

    def members(p, what):
        got = _bounded(p, left[0], what)
        left[0] -= len(got)
        return got
    groups = []
    # (explicit vertex_colors win over partition, as in Sage, CORR-896-2)
    if options.get("vertex_colors") is not None:
        groups = [(c, members(p, "vertex_colors")) for c, p in _bounded(options["vertex_colors"].items(), sp.MAX_NODES, "vertex_colors")]
    elif options.get("partition") is not None:
        parts = [members(p, "partition") for p in _bounded(options["partition"], sp.MAX_NODES, "partition")]
        groups = list(zip(_rainbow(len(parts)), parts))
    coloured = {v for _, p in groups for v in p}
    rest = [v for v in vs if v not in coloured]
    if rest or not groups:
        groups = [(options.get("vertex_color", "#fec7b8"), rest)] + groups
    for c, p in groups:
        if p:
            g += sa.points([pos[v] for v in p], size=size, color=c, zorder=2)
    labels = options.get("vertex_labels", True)
    # (each label found once, a function called once per vertex, and the
    # picture and its data given the same text, CORR-4D6-1)
    vlabel = {}
    if labels:
        for v in vs:
            # (a dict, a function of the vertex, CORR-896-1, or True)
            t = labels.get(v) if isinstance(labels, dict) else labels(v) if callable(labels) else str(v)
            if t is not None:
                vlabel[v] = str(t)
                g += sa.text(vlabel[v], pos[v], color="black", zorder=3)
    # (on Sage's white, so that the line under a label does not cross it)
    background = options.get("edge_labels_background", "white")
    if background == "transparent":
        background = None
    elabel = {}
    if options.get("edge_labels"):
        for i, (u, v, l) in enumerate(edges):
            elabel[i] = str(l)
            if u == v:
                x, y = pos[u]
                xy = (x - math.sqrt(2) * loop, y + math.sqrt(2) * loop)
            else:
                a, b = ends(u, v)
                xy = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            g += sa.text(elabel[i], xy, color="black", zorder=3, background_color=background)
    g.axes(False)
    g.set_aspect_ratio(1)
    # (a margin, so that the vertices at the edge are whole)
    mm = g.get_minmax_data()
    pad = 0.1 * max(mm["xmax"] - mm["xmin"], mm["ymax"] - mm["ymin"], 1)
    g.set_axes_range(mm["xmin"] - pad, mm["xmax"] + pad, mm["ymin"] - pad, mm["ymax"] + pad)
    if options.get("graph_border"):
        g._set({"frame": True})
    g._set(gopts)
    # (the same picture as data, for the notebook's canvas view of it,
    # web/graph/view.ts: vertices by index, positions with y up)
    from _graphics import to_color
    colour = {}
    for c, p in groups:
        for v in p:
            colour[v] = to_color(c, "#fec7b8")
    at = {v: i for i, v in enumerate(vs)}
    # (a picture with options of its own (a title, a border, a size, ranges)
    # is the SVG only: the canvas draws none of them, CORR-4D6-2)
    if gopts or options.get("graph_border"):
        return g
    data = {
        "format": 1,
        "directed": bool(G._directed),
        "nodes": [{"label": vlabel.get(v), "x": pos[v][0], "y": pos[v][1],
                   "color": colour.get(v, "#fec7b8")} for v in vs],
        "edges": [{"s": at[u], "t": at[v], "color": to_color(colour_of.get(i, edge_color), "black"),
                   "label": elabel.get(i)} for i, (u, v, l) in enumerate(edges)],
        "radius": r, "thickness": float(thickness), "dash": style, "loop": loop, "offset": off,
        "label_background": to_color(background) if background else None,
        "spring": pos_from_spring,
        # (the layout's options, for the canvas's "Lay out again", CORR-4D6-4)
        "iterations": None if options.get("iterations") is None else float(options["iterations"]),
        "range": [mm["xmin"] - pad, mm["xmax"] + pad, mm["ymin"] - pad, mm["ymax"] + pad],
    }
    return GraphPlot(g, data)


GRAPH_MIME = "application/vnd.sagebrush.graph+json"


class GraphPlot(_sa_plot().Graphics):
    """A graph's picture (Graph.plot): Graphics, and the graph as data, which
    the notebook draws on a canvas whose vertices can be dragged and laid
    out again (web/graph/view.ts); the SVG stays for saving and agents.
    Added to other graphics, it is plain Graphics.

    EXAMPLES::

        sage: P = graphs.CycleGraph(3).plot(); type(P).__name__, len(P._graph["nodes"])
        ('GraphPlot', 3)
    """

    def __init__(self, g, data):
        super().__init__(g._primitives)
        self._options = dict(g._options)
        self._getters = dict(g._getters)
        # (the margin's range, set_axes_range: kept apart from the options)
        self._axes_range = dict(g.__dict__.get("_axes_range", {}))
        self._graph = data
        self._drawn = (dict(g._options), dict(self._axes_range))

    def _repr_mimebundle_(self, include=None, exclude=None):
        import json
        out = {"image/svg+xml": self._svg(), "text/plain": repr(self)}
        # (options or the range changed since it was drawn, set_axes_range,
        # xmin(v) or axes(): the SVG only, CORR-4D6-2)
        if (self._options, self._axes_range) == self._drawn:
            out[GRAPH_MIME] = json.dumps(self._graph, separators=(",", ":"))
        return out


def _union(graphs, labels, name, weighted=False):
    g = Graph(name=name, weighted=weighted, loops=any(part._loops for part in graphs))
    for i, part in enumerate(graphs):
        offset = len(g)
        image = {v: (i, v) if labels == "pairs" else offset + j for j, v in enumerate(part)}
        g.add_vertices(image.values())
        for u, v, label in part.edges(sort=False):
            g.add_edge(image[u], image[v], label)
    return g


def _classes(groups, hex_colors):
    if not hex_colors:
        return groups
    import colorsys
    result = {}
    for i, group in enumerate(groups):
        r, g, b = colorsys.hsv_to_rgb(i / len(groups), 1.0, 1.0)
        result["#%02x%02x%02x" % (int(255 * r), int(255 * g), int(255 * b))] = group
    return result


def edge_coloring(g, value_only=False, vizing=False, hex_colors=False):
    """Minimum edge colouring, as a list of matchings."""
    if vizing:
        raise NotImplementedError("Vizing heuristic")
    groups = _search.edge_classes(g)
    return _sa().Integer(len(groups)) if value_only else _classes(groups, hex_colors)


class _GraphAutomorphisms(_PermutationGroup):
    """A permutation group with graph vertices for its point labels."""

    def __init__(self, domain, generators, order=None, orbits=None):
        super().__init__(domain=range(1, len(domain) + 1))
        self._labels = domain
        self._positions = {v: i for i, v in enumerate(domain)}
        self._gens = generators
        if order is not None:
            self._cache["order"] = order
        self._orbits = None
        if orbits is not None:
            self._cache["is_transitive"] = len(orbits) <= 1
            self._orbits = tuple(tuple(part) for part in orbits)

    def __eq__(self, other):
        # Graph groups compare their actions on vertex positions, even
        # when those positions carry different labels.
        if isinstance(other, _GraphAutomorphisms):
            return self is other or (self.order() == other.order()
                                     and self._subgroup_query(other, "is_subgroup"))
        return super().__eq__(other)

    __hash__ = _PermutationGroup.__hash__

    def __contains__(self, g):
        # Equal actions on the same vertex set can use the coordinates
        # directly. Otherwise translate moved vertices by their labels.
        if isinstance(g, _PermutationGroupElement):
            parent = g.parent()
            if (isinstance(parent, _GraphAutomorphisms)
                    and self._positions.keys() == parent._positions.keys() and self == parent):
                return self._contains_images(g._im)
        return super().__contains__(g)

    def gen(self, i=None):
        if i is None:
            if len(self._gens) > 1:
                raise ValueError("you must specify which generator you want")
            i = 0
        return super().gen(i)

    def _sub(self, gens):
        return _GraphAutomorphisms(self._labels, gens)

    def stabilizer(self, point):
        if point not in self._positions:
            raise ValueError("%r does not belong to the domain" % (point,))
        return super().stabilizer(point)

    def orbits(self):
        if self._orbits is None:
            self._orbits = tuple(tuple(self._labels[i] for i in part) for part in self._q("orbits"))
        return self._orbits

    def orbit(self, point):
        for part in self.orbits():
            if point in part:
                return (point,) + tuple(v for v in part if v != point)
        raise ValueError("%s is not part of the domain" % (point,))


class Graph(GenericGraph):
    """An undirected graph.

    EXAMPLES::

        sage: G = Graph({0: [1, 2], 1: [2]}); G
        Graph on 3 vertices
        sage: G.edges(sort=True), G.degree(0)
        ([(0, 1, None), (0, 2, None), (1, 2, None)], 2)
    """

    _directed = False

    def degree_sequence(self):
        """Degrees in nonincreasing order."""
        return sorted(self.degree(), reverse=True)

    def degree_histogram(self):
        """Number of vertices of each degree, starting at zero."""
        degrees = self.degree()
        counts = [0] * (1 + max(degrees, default=-1))
        for d in degrees:
            counts[d] += 1
        return counts

    def average_degree(self):
        if not self:
            raise ZeroDivisionError("rational division by zero")
        return _sa().QQ(2 * self.size()) / len(self)

    def is_hamiltonian(self, solver=None, constraint_generation=None, verbose=0,
                       verbose_constraints=False, *, integrality_tolerance=0.001):
        """Whether a spanning cycle exists."""
        if solver is not None:
            raise NotImplementedError("Hamiltonian cycle solver selection")
        _search.guard(2048 * len(self))
        return len(self) >= 3 and _search.hamiltonian(self) is not None

    def vertex_connectivity(self, value_only=True, sets=False, k=None, solver=None,
                            verbose=0, *, integrality_tolerance=0.001):
        """Minimum vertex cut size, or test connectivity at least k."""
        if k is not None and k <= 0:
            raise ValueError("parameter k must be strictly positive")
        if solver is not None:
            raise NotImplementedError("vertex connectivity solver selection")
        value, cut, sides = _search.vertex_cut(self, k)
        if k is not None:
            return k == 1 if not self else value >= k
        value = _sa().Integer(value)
        if sets:
            return value, cut, sides
        return value if value_only else (value, cut)

    def automorphism_group(self, partition=None, verbosity=0, edge_labels=False,
                           order=False, return_group=True, orbits=False, algorithm=None):
        """Order and vertex orbits of the partition-preserving automorphisms."""
        if algorithm not in (None, "sage", "bliss"):
            raise ValueError("'algorithm' must be equal to 'bliss', 'sage', or None")
        if algorithm == "bliss":
            raise NotImplementedError("bliss automorphism backend is unavailable")
        size, parts, generators = _search.automorphisms(self, partition, edge_labels, return_group)
        result = []
        if return_group:
            result.append(_GraphAutomorphisms(list(self), generators, size, parts))
        if order:
            result.append(_sa().Integer(size))
        if orbits:
            result.append(parts)
        if len(result) > 1:
            return tuple(result)
        return result[0] if result else None

    def is_bipartite(self, certificate=False):
        """Two-colour each component. A conflict gives an odd cycle."""
        _search.guard(2048 * len(self))
        colour, parent = {}, {}
        for root in self:
            if root in colour:
                continue
            colour[root] = 1
            queue = [root]
            for u in queue:
                for v in self._adj[u]:
                    if v not in colour:
                        parent[v] = u
                        colour[v] = 1 - colour[u]
                        queue.append(v)
                    elif colour[u] == colour[v]:
                        if not certificate:
                            return False
                        # The endpoints are at equal BFS depth.
                        a, b = [], []
                        while u != v:
                            a.append(u)
                            b.append(v)
                            u, v = parent[u], parent[v]
                        return False, a + [u] + b[::-1]
        return (True, colour) if certificate else True

    def bipartite_sets(self):
        ok, colour = self.is_bipartite(certificate=True)
        if not ok:
            raise RuntimeError("Graph is not bipartite.")
        return {v for v in self if colour[v]}, {v for v in self if not colour[v]}

    def is_eulerian(self, path=False):
        """Ignore singleton components. An open trail has two odd ends."""
        _search.guard(2048 * len(self))
        if sum(len(c) > 1 for c in self.connected_components()) > 1:
            return False
        odd = tuple(v for v in self if self.degree(v) % 2)
        if path:
            return odd if len(odd) == 2 else False
        return not odd

    def is_forest(self, certificate=False, output="vertex"):
        _search.guard(2048 * len(self))
        acyclic = self.size() == len(self) - len(self.connected_components())
        if not certificate:
            return acyclic
        if acyclic:
            return True, None
        if output not in ("vertex", "edge"):
            raise ValueError("output must be either vertex or edge")
        _, cycle = self.girth(certificate=True)
        if output == "edge":
            cycle = [(u, v, self._adj[u][v]) for u, v in zip(cycle, cycle[1:] + cycle[:1])]
        return False, cycle

    def is_cycle(self, directed_cycle=True):
        return bool(self) and self.is_regular(2) and self.is_connected()

    def is_path(self):
        return self.is_tree() and all(d <= 2 for d in self.degree())

    def is_clique(self, vertices=None, directed_clique=False, induced=True, loops=False):
        """Check every pair in the specified vertex set."""
        _search.guard(1024 * len(self))
        if loops and not self._loops:
            return False
        if vertices is None:
            vs = set(self)
        elif vertices in self:
            vs = {vertices}
        else:
            vs = set()
            for v in vertices:
                if v not in self:
                    return False
                vs.add(v)
        for u in vs:
            if (u in self._adj[u]) != loops and (loops or induced):
                return False
            if any(v is not u and v not in self._adj[u] for v in vs):
                return False
        return True

    def is_triangle_free(self, algorithm="dense_graph", certificate=False):
        _search.simple(self)
        if algorithm not in ("dense_graph", "bitset", "matrix"):
            raise ValueError("Algorithm '%s' not yet implemented. Please contribute." % algorithm)
        if algorithm == "matrix":
            certificate = False
        for u, row in self._adj.items():
            for v in row:
                for w in self._adj[v]:
                    if w in row:
                        return (False, [u, v, w]) if certificate else False
        return (True, []) if certificate else True

    def is_strongly_regular(self, parameters=False):
        """Check the common-neighbour counts on edges and nonedges."""
        _search.simple(self)
        _search.guard(1024 * len(self))
        vs = list(self)
        if not vs or not self.is_regular():
            return False
        k = len(self._adj[vs[0]])
        if not k or k == len(vs) - 1:
            return False
        counts = {}
        for i, u in enumerate(vs):
            row = self._adj[u]
            for v in vs[:i]:
                adjacent = v in row
                common = sum(w in row for w in self._adj[v])
                if counts.setdefault(adjacent, common) != common:
                    return False
        return (len(vs), k, counts[True], counts[False]) if parameters else True

    def has_perfect_matching(self, algorithm="Edmonds", solver=None, verbose=0,
                             *, integrality_tolerance=0.001):
        if algorithm not in ("Edmonds", "LP_matching", "LP"):
            raise ValueError('algorithm must be set to "Edmonds", "LP_matching" or "LP"')
        if solver is not None:
            raise NotImplementedError("matching solver selection")
        return len(self) % 2 == 0 and 2 * len(_search.matching(self)) == len(self)

    def clique_number(self, algorithm="Cliquer", cliques=None, solver=None, verbose=0,
                      *, integrality_tolerance=0.001):
        # Neither of these backends uses the optional clique list.
        if algorithm not in ("Cliquer", "MILP") or solver is not None:
            raise NotImplementedError("clique number algorithm or solver")
        return _sa().Integer(len(_search.independent(self, clique=True)))

    def vertex_cover(self, algorithm="Cliquer", value_only=False, reduction_rules=True,
                     solver=None, verbose=0, *, integrality_tolerance=0.001):
        """A smallest vertex cover, by complementing an independent set."""
        if solver is not None:
            raise NotImplementedError("vertex cover solver selection")
        independent = set(self.independent_set(algorithm=algorithm))
        return self.order() - len(independent) if value_only else _sorted(set(self) - independent)

    def _distance_search(self, by_weight, algorithm, weight_function, check_weight, operation):
        """Prepare one source search, sharing edge conversions across sources."""
        _search.guard(2048 * len(self))
        weighted = by_weight or weight_function is not None
        if algorithm == "BFS" and weighted:
            if operation == "lengths":
                raise ValueError("the 'BFS' algorithm does not work on weighted graphs")
            raise ValueError("algorithm 'BFS' does not work with weights")
        # A disconnected Wiener sum still validates the weights, but
        # does not need to select an all-pairs algorithm.
        disconnected = operation == "wiener" and len(self._bfs_lengths(next(iter(self)))) < len(self)
        if disconnected:
            if not weighted:
                return None
            if algorithm != "Dijkstra_Boost":
                algorithm = None
        if algorithm == "DHV" and operation != "eccentricity":
            raise ValueError('unknown algorithm "DHV"')
        floyd = algorithm == "Floyd-Warshall-Python"
        if algorithm == "iFUB" or (floyd and operation == "lengths"):
            raise ValueError('unknown algorithm "%s"' % algorithm)
        if not floyd and algorithm not in (None, "BFS", "Dijkstra_Boost", "DHV"):
            raise NotImplementedError("distance algorithm %r" % algorithm)
        if not weighted and not floyd:
            return self._bfs_lengths

        _search.guard(4096 * len(self) + 1024 * sum(map(len, self._adj.values())))
        adj = {v: {} for v in self}
        first = None
        negative = False

        # Visit vertices in iteration order. Each edge is emitted at its
        # lower slot, which need not be its earlier vertex. Neighbours
        # are visited by sparse adjacency bucket (16 for a sparse graph).
        rank = {v: i for i, v in enumerate(self)}

        def edge_order(edge):
            u, v, _ = edge
            i, j = self._mapped.get(u, u), self._mapped.get(v, v)
            return (rank[u], j % 16) if i <= j else (rank[v], i % 16)

        for edge in sorted(self.edges(sort=False), key=edge_order):
            x, y, label = edge
            if not weighted:
                adj[x][y] = adj[y][x] = 1
                continue
            try:
                w = weight_function(edge) if weight_function is not None else (1 if label is None else label)
                if check_weight and isinstance(w, (str, bytes)):
                    raise TypeError
                d = float(w)
            except MemoryError:
                raise
            except Exception:
                if not check_weight:
                    raise
                raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
            if first is None:
                first = w
                unit_default = weight_function is None and label is None
            negative = negative or d < 0
            adj[x][y] = adj[y][x] = w if floyd else d
        if negative and algorithm == "Dijkstra_Boost":
            raise RuntimeError("Dijkstra requires nonnegative weights")
        if disconnected:
            return None
        if negative:
            if operation == "lengths":
                raise NotImplementedError("single-source distances with negative undirected edge weights")
            if algorithm == "DHV":
                raise ValueError("negative edge weights are unsupported by DHV")
            raise ValueError("the graph contains a negative cycle")

        if floyd:
            # Floyd-Warshall keeps the original weights, including exact
            # rationals. Admit the full table before filling missing pairs.
            _search.guard(4096 * len(self) + 1024 * len(self) ** 2)
            for u in adj:
                # Keep an explicit loop, and visit the diagonal first so
                # a tied False edge cannot replace the integer zero.
                adj[u] = {u: 0, **adj[u]}
            for k, via in adj.items():
                for row in adj.values():
                    if k in row and row is not via:
                        for v, d in via.items():
                            candidate = row[k] + d
                            if v not in row or candidate < row[v]:
                                if row is adj[v]:
                                    raise ValueError("the graph contains a negative cycle")
                                row[v] = candidate
            return adj.__getitem__

        def distances(u):
            if u not in adj:
                raise ValueError("the starting vertex %s is not in the graph" % u)
            dist = self._dijkstra(u, adj)[0]
            # DHV and the Wiener sum use double distances directly. The
            # single-source interface converts back to the first weight's type.
            if first is None or algorithm == "DHV" or operation == "wiener":
                return dist
            if isinstance(first, bool):
                return {v: bool(d) for v, d in dist.items()}
            if isinstance(first, int):
                # In the CLI Sage integers share the built-in int type.
                if unit_default or (type(first) is int and type(_sa().Integer(0)) is not int):
                    return {v: int(d) for v, d in dist.items()}
                if any(int(d) != d for d in dist.values()):
                    raise TypeError("cannot convert non-integral float to integer")
                return {v: _sa().Integer(d) for v, d in dist.items()}
            if isinstance(first, _sa().Rational):
                return {v: _sa().QQ(d) for v, d in dist.items()}
            if _sa()._real_kind(first) == "rr":
                if type(first).__name__ in ("_RealLiteral", "_RealLiteralMP"):
                    raise TypeError("cannot convert a distance to the real edge label type")
                return {v: _sa().RR(d) for v, d in dist.items()}
            if isinstance(first, float):
                return {v: float(d) for v, d in dist.items()}
            raise TypeError("cannot convert float to the edge weight type")

        return distances

    def _bfs_lengths(self, u):
        if u not in self._adj:
            label = "(%s)" % u if isinstance(u, int) else repr(u)
            raise LookupError("vertex %s is not a vertex of the graph" % label)
        dist = {u: 0}
        queue = [u]
        for x in queue:
            for y in self._adj[x]:
                if y not in dist:
                    dist[y] = dist[x] + 1
                    queue.append(y)
        return dist

    def shortest_path_lengths(self, u, by_weight=False, algorithm=None,
                              weight_function=None, check_weight=True):
        """Distances from u to the vertices reachable from it."""
        search = self._distance_search(by_weight, algorithm, weight_function, check_weight, "lengths")
        return search(u)

    def eccentricity(self, v=None, by_weight=False, algorithm=None, weight_function=None,
                     check_weight=True, dist_dict=None, with_labels=False):
        """Farthest distance from each requested vertex, one search at a time."""
        _search.guard(2048 * len(self))
        vs = list(self) if v is None else (v if isinstance(v, list) else [v])
        _search.guard(2048 * len(self) + 256 * len(vs))
        full = set(vs).issuperset(self)
        if algorithm in ("DHV", "Floyd-Warshall-Python") and not full:
            raise ValueError("algorithm '%s' works only if all eccentricities are needed" % algorithm)
        if algorithm is not None or dist_dict is None:
            search = self._distance_search(by_weight, algorithm, weight_function, check_weight, "eccentricity")
        else:
            search = dist_dict.__getitem__
        # The all-vertices algorithms return a list even for one vertex.
        # A proper subset with just one distinct vertex returns a scalar.
        unweighted = not by_weight and weight_function is None
        all_vertices = algorithm == "DHV" or (unweighted and (
            algorithm == "BFS" or (algorithm is None and dist_dict is None)))
        if all_vertices and not self:
            return {} if with_labels else []
        if algorithm == "DHV" and not unweighted and len(self) == 1:
            return {next(iter(self)): 0} if with_labels else [0]
        if all_vertices and full and len(vs) != len(self):
            if unweighted and not self.is_connected():
                if with_labels:
                    return {u: _sa().infinity for u in vs if u in self}
                return [_sa().infinity] * len(self)
            raise ValueError("parameter vertex_list is incorrect for this graph")
        values = {}
        for u in vs:
            if u not in values:
                row = search(u)
                values[u] = max(row.values()) if len(row) == len(self) else _sa().infinity
        if with_labels:
            return values
        if len(values) == 1 and not (all_vertices and full):
            return values[vs[0]]
        return [values[u] for u in vs]

    def _extreme_distance(self, which, vertices, by_weight, algorithm, weight_function, check_weight):
        if not self:
            if vertices:
                return []
            name = "diameter" if which is max else "radius"
            raise ValueError("%s is not defined for the empty graph" % name)
        if not vertices and algorithm == "Floyd-Warshall-Python" and len(self) == 1:
            raise TypeError("'int' object is not iterable")
        if not vertices and algorithm is None and (by_weight or weight_function is not None):
            algorithm = "DHV"
        ecc = self.eccentricity(by_weight=by_weight, algorithm=algorithm,
                                weight_function=weight_function, check_weight=check_weight,
                                with_labels=True)
        value = which(ecc.values())
        if vertices:
            return [u for u in ecc if ecc[u] == value]
        return value

    def diameter(self, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        if algorithm == "iFUB" and self:
            if by_weight or weight_function is not None:
                raise ValueError("algorithm 'iFUB' does not work on weighted graphs")
            # Process the BFS fringe from outside in. Unprocessed pairs
            # are at most twice the current layer's distance apart.
            _search.guard(4096 * len(self))
            layers = self._bfs_lengths(next(iter(self)))
            if len(layers) != len(self):
                return _sa().infinity
            best = max(layers.values())
            for v in reversed(list(layers)):
                if 2 * layers[v] <= best:
                    break
                best = max(best, max(self._bfs_lengths(v).values()))
            return best
        return self._extreme_distance(max, False, by_weight, algorithm, weight_function, check_weight)

    def radius(self, by_weight=False, algorithm="DHV", weight_function=None, check_weight=True):
        return self._extreme_distance(min, False, by_weight, algorithm, weight_function, check_weight)

    def center(self, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        return self._extreme_distance(min, True, by_weight, algorithm, weight_function, check_weight)

    def periphery(self, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        return self._extreme_distance(max, True, by_weight, algorithm, weight_function, check_weight)

    def wiener_index(self, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        """Sum over unordered pairs, counting each pair once."""
        if not self:
            raise ValueError("Wiener index is not defined for the empty graph")
        if len(self) == 1:
            return _sa().Integer(0)
        search = self._distance_search(by_weight, algorithm, weight_function, check_weight, "wiener")
        if search is None:
            return _sa().infinity
        # Accumulate the upper triangle in order. Grouping floating-point
        # terms by row can change whether the final sum is integral.
        vs = list(self)
        total = 0
        for i, u in enumerate(vs):
            row = search(u)
            if len(row) != len(self):
                return _sa().infinity
            for v in vs[i + 1:]:
                total += row[v]
        if isinstance(total, float) and not total.is_integer():
            return total
        return _sa().Integer(total) if int(total) == total else total

    def average_distance(self, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        if len(self) < 2:
            raise ValueError("average distance is not defined for empty or one-element graph")
        total = self.wiener_index(by_weight, algorithm, weight_function, check_weight)
        if total == _sa().infinity:
            return total
        if isinstance(total, int):
            total = _sa().QQ(total)
        return total / (len(self) * (len(self) - 1) // 2)

    def complement(self):
        """The simple complement, retaining the vertices."""
        _search.simple(self)
        n = len(self)
        _search.guard(1024 * (n + n * (n - 1) // 2 - int(self.size())))
        g = Graph(name="complement(%s)" % self._name if self._name else "", weighted=self._weighted)
        g._pos = self.get_pos()
        vs = list(self)
        g.add_vertices(vs)
        for i, v in enumerate(vs):
            for u in vs[:i]:
                if u not in self._adj[v]:
                    g.add_edge(u, v)
        return g

    def subgraph(self, vertices=None, edges=None, inplace=False, vertex_property=None, edge_property=None):
        """Restrict to the selected vertices and edges. A pair selects
        any label, a triple only the specified label."""
        g = Graph(name="Subgraph of (%s)" % self._name, weighted=self._weighted, loops=self._loops)
        if vertices in self:
            vertices = [vertices]
        for v in self if vertices is None else vertices:
            if v in self and (vertex_property is None or vertex_property(v)):
                g.add_vertex(v)
        # Visit each selected edge once in graph order, even for reversed
        # selectors. In place, the predicate sees the whole induced graph
        # before the edge selection takes effect.
        selected = set()
        for e in self.edges(sort=False) if edges is None else edges:
            u, v, label = _edge_spec(e, False)
            if u not in g or v not in g or v not in self._adj[u]:
                continue
            actual = self._adj[u][v]
            if len(e) == 3 and not actual == label:
                continue
            if edges is not None and edge_property is not None:
                selected.add((u, v))
            elif edge_property is None or edge_property((u, v, actual)):
                g.add_edge(u, v, actual)
        if edges is not None and edge_property is not None:
            for u, v, label in self.edges(sort=False):
                if u not in g or v not in g:
                    continue
                keep = (u, v) in selected or (v, u) in selected
                if not keep and not inplace:
                    continue
                if edge_property((u, v, label)) and keep:
                    g.add_edge(u, v, label)
        if self._pos is not None:
            g._pos = {v: self._pos[v] for v in g if v in self._pos}
        if inplace:
            GenericGraph.__init__(self, g, weighted=self._weighted)
        else:
            return g

    def subgraph_search(self, G, induced=False):
        """Find a copy of G, requiring nonedges as well when induced."""
        if not isinstance(G, Graph):
            raise ValueError("the two graphs must be undirected")
        _search.simple(self)
        _search.simple(G)
        _search.guard(1024 * (len(self) + len(G) + int(G.size())))
        image = _search.embedding(self, G, induced)
        if image is None:
            return None
        if len(G) < 2:
            g = Graph()
            g.add_vertices(image.values())
            return g
        return self.subgraph(image.values(), [(image[u], image[v]) for u, v in G.edges(labels=False)])

    def connected_components_subgraphs(self):
        return [self.subgraph(c) for c in self.connected_components()]

    def disjoint_union(self, other, labels="pairs"):
        """Disjoint union, tagging the original labels by component."""
        if not isinstance(other, Graph):
            raise TypeError("both arguments must be of the same class")
        if labels not in ("pairs", "integers"):
            raise ValueError("labels must be 'pairs' or 'integers'")
        _search.guard(1024 * (len(self) + len(other) + int(self.size()) + int(other.size())))
        return _union([self, other], labels, "%s disjoint_union %s" % (self, other),
                      self._weighted and other._weighted)

    def __add__(self, other):
        if not isinstance(other, Graph):
            return NotImplemented
        return self.disjoint_union(other, labels="integers")

    def __mul__(self, n):
        if not isinstance(n, int):
            return NotImplemented
        if n <= 0:
            raise TypeError("multiplication of a graph and a nonpositive integer is not defined")
        if n == 1:
            return self.copy()
        _search.guard(1024 * int(n) * (1 + len(self) + int(self.size())))
        return _union([self] * int(n), "integers", "Disjoint union of %s copies of %s" % (n, self))

    __rmul__ = __mul__

    def is_regular(self, k=None):
        degrees = self.degree()
        if not degrees:
            return True
        if k is None:
            k = degrees[0]
        return all(d == k for d in degrees)

    def girth(self, certificate=False):
        """Shortest cycle length, or infinity for a forest."""
        best, cycle = len(self) + 1, None
        for v in self:
            if v in self._adj[v]:
                return (1, [v]) if certificate else _sa().Integer(1)
        for root in self:
            parent = {root: None}
            depth = {root: 0}
            queue = [root]
            for u in queue:
                if 2 * depth[u] >= best:
                    break
                for v in self._adj[u]:
                    if v not in parent:
                        parent[v] = u
                        depth[v] = depth[u] + 1
                        queue.append(v)
                    elif v != parent[u] and depth[v] + depth[u] + 1 < best:
                        a, b = [u], [v]
                        while a[-1] != root:
                            a.append(parent[a[-1]])
                        while b[-1] != root:
                            b.append(parent[b[-1]])
                        while len(a) > 1 and len(b) > 1 and a[-2] == b[-2]:
                            a.pop()
                            b.pop()
                        cycle = a + b[-2::-1] if len(b) > 1 else a
                        best = len(cycle)
                if best == 3:
                    break
            if best == 3:
                break
        value = _sa().oo if cycle is None else _sa().Integer(best)
        return (value, cycle) if certificate else value

    def is_planar(self):
        """Test planarity by the DFS left-right criterion."""
        return _search.planar(self)

    def is_vertex_transitive(self, *, edge_labels=False):
        """Test membership in the orbit of a fixed vertex."""
        return bool(len(self)) and self.is_regular() and all(
            _search.embedding(self, self, True, root=v, edge_labels=edge_labels) is not None
            for v in self)

    def coloring(self, algorithm="DLX", hex_colors=False):
        """A minimum partition into independent sets."""
        if algorithm not in ("DLX", "MILP"):
            raise ValueError("The 'algorithm' keyword must be set to either 'DLX' or 'MILP'.")
        groups = _search.vertex_classes(self)
        return _classes(groups, hex_colors) if groups else None

    def chromatic_number(self, algorithm="DLX"):
        if algorithm not in ("DLX", "MILP", "CP", "parallel"):
            raise ValueError("unknown chromatic number algorithm")
        return _sa().Integer(_search.chromatic(self))

    def independent_set(self, algorithm="Cliquer", value_only=False):
        """A maximum independent set or its cardinality."""
        if algorithm not in ("Cliquer", "MILP"):
            raise ValueError("unknown independent set algorithm")
        result = _search.independent(self)
        return _sa().Integer(len(result)) if value_only else _sorted(result)

    def matching(self, value_only=False, algorithm="Edmonds", by_weight=False):
        """Maximum cardinality matching."""
        if by_weight:
            raise NotImplementedError("weighted matching")
        if algorithm not in ("Edmonds", "LP"):
            raise ValueError("unknown matching algorithm")
        result = _search.matching(self)
        return _sa().Integer(len(result)) if value_only else result

    def minor(self, H, *, induced=False):
        """A model of H by pairwise disjoint connected branch sets."""
        return _search.minor(self, H, induced)

    def hamiltonian_cycle(self):
        """A spanning cycle as a graph with the original edge labels."""
        if len(self) <= 1:
            raise ValueError("the traveling salesman problem is not defined for empty or one-element graph")
        _search.guard(2048 * len(self))
        path = _search.hamiltonian(self)
        if path is None:
            raise EmptySetError("the given graph is not Hamiltonian")
        g = self.subgraph(edges=zip(path, path[1:]))
        # Above density 0.7 the tour is a fresh simple, unweighted graph.
        # Otherwise the restriction keeps both flags. Removing actual loops
        # also removes the diagonal from the available edge slots.
        if self._loops or self._weighted:
            loops = sum(v in row for v, row in self._adj.items())
            n = len(self)
            slots = n * (n + 1 if self._loops and not loops else n - 1) // 2
            if 10 * (self.size() - loops) > 7 * slots:
                g._loops = False
                g._weighted = False
        g.name("TSP from %s" % self._name)
        return g

    def edge_boundary(self, vertices1, vertices2=None, labels=True, sort=False, key=None):
        """Edges joining the given sets, defaulting to a cut."""
        a = {v for v in vertices1 if v in self}
        b = set(self) - a if vertices2 is None else {v for v in vertices2 if v in self}
        seen = set()
        out = []
        for u in self:
            if u not in a:
                continue
            for v in self.neighbors(u):
                if v in b and (v, u) not in seen:
                    seen.add((u, v))
                    edge = tuple(_sorted([u, v]))
                    out.append(edge + (self._adj[u][v],) if labels else edge)
        if key is not None and not sort:
            raise ValueError("sort keyword is False, yet a key function is given")
        return sorted(out, key=key) if sort else out

    def edge_connectivity(self, value_only=True, algorithm=None, by_weight=False, *, vertices=False):
        """Minimum number of edges disconnecting the graph."""
        if by_weight:
            raise NotImplementedError("weighted edge connectivity")
        if algorithm is not None:
            raise NotImplementedError("explicit edge connectivity algorithm")
        edges, side = _search.mincut(self)
        value = _sa().Integer(len(edges))
        if vertices:
            if not side:
                return [value, [], [{}, {}]]
            rest = set(self) - side
            if len(self) == 2 or not edges:
                side, rest = rest, side
            return [value, edges, [rest, side]]
        return value if value_only else [value, edges]

    def min_spanning_tree(self, weight_function=None, *, starting_vertex=None, by_weight=False):
        """Prim's algorithm. Return an empty list if disconnected."""
        import heapq
        if not len(self):
            return []
        _search.guard(1024 * (len(self) + int(self.size())))
        weights = {}
        if weight_function is not None or by_weight or self._weighted:
            # Check every edge, even in components Prim won't reach. Call
            # the user's function in graph orientation, not traversal order.
            for edge in self.edges(sort=False):
                u, v, label = edge
                try:
                    weight = 1 if label is None else label
                    if weight_function is not None:
                        weight = weight_function(edge)
                    if isinstance(weight, (str, bytes)):
                        raise ValueError
                    float(weight)
                except MemoryError:
                    raise
                except Exception:
                    raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
                if weight < 0:
                    raise RuntimeError("negative edge weight")
                weights[u, v] = weights[v, u] = weight
        order = {v: i for i, v in enumerate(self)}
        v = starting_vertex if starting_vertex in self else next(iter(order))
        used = set()
        result = []
        heap = []
        serial = 0
        while True:
            used.add(v)
            for w, label in self._adj[v].items():
                if w not in used:
                    weight = weights.get((v, w), 1)
                    serial += 1
                    heapq.heappush(heap, (weight, serial, w, v, label))
            while heap:
                _, _, v, u, label = heapq.heappop(heap)
                if v not in used:
                    result.append((v, u, label))
                    break
            else:
                return sorted(result, key=lambda e: order[e[0]]) if len(used) == len(self) else []

    def depth_first_search(self, start, ignore_direction=False, neighbors=None, edges=False, forbidden_vertices=None):
        return self._traverse(start, True, neighbors, edges, forbidden_vertices, None, False)

    def breadth_first_search(self, start, ignore_direction=False, distance=None, neighbors=None,
                             report_distance=False, edges=False, forbidden_vertices=None):
        return self._traverse(start, False, neighbors, edges, forbidden_vertices, distance, report_distance)

    def _traverse(self, start, dfs, neighbors, edges, forbidden, distance, report):
        if report and edges:
            raise ValueError("parameters edges and report_distance cannot be ``True`` simultaneously")
        if distance is not None:
            from _sage_combinat import _nonneg
            try:
                distance = _nonneg(distance)
            except (TypeError, ValueError, OverflowError):
                raise ValueError("distance must be a nonnegative integer, not %s" % (distance,)) from None
        starts = start if isinstance(start, list) else [start]
        seen = set(forbidden or ())
        todo = []
        for v in starts:
            if v not in self:
                # Sage's vertex iterator reports an unused integer slot
                # as None. An occupied slot under another label is absent.
                if (not isinstance(start, list) and (not dfs or not edges)
                        and isinstance(v, int) and 0 <= v < self._capacity and v not in self._slots):
                    if not edges:
                        yield (None, 0) if report else None
                    continue
                raise LookupError("vertex (%r) is not a vertex of the graph" % (v,))
            if v in seen:
                raise ValueError("the start vertex is in the set of forbidden vertices")
            todo.append((v, None, 0))
        if dfs:
            todo.reverse()
        i = 0
        while i < len(todo):
            if dfs:
                v, parent, d = todo.pop()
            else:
                v, parent, d = todo[i]
                i += 1
            if v in seen:
                # BFS reports every supplied root, but expands each only once.
                if not dfs and d == 0 and not edges:
                    yield (v, d) if report else v
                continue
            seen.add(v)
            if edges:
                if parent is not None:
                    yield parent, v
            else:
                yield (v, d) if report else v
            if distance is None or d < distance:
                # Traversal uses vertex slots, including for mapped labels.
                adjacent = (sorted(self._adj[v], key=lambda w: self._mapped.get(w, w))
                            if neighbors is None else neighbors(v))
                for w in adjacent:
                    if w not in seen:
                        todo.append((w, v, d + 1))

    def lex_BFS(self, reverse=False, tree=False, initial_vertex=None, algorithm="fast"):
        """Lexicographic breadth first search, using ordered partition refinement."""
        if algorithm not in ("fast", "slow"):
            raise ValueError("unknown algorithm '%s'" % algorithm)
        vs = list(self)
        if initial_vertex is not None:
            if initial_vertex not in self:
                raise ValueError("'%s' is not a graph vertex" % initial_vertex)
            vs.remove(initial_vertex)
            vs.insert(0, initial_vertex)
        blocks = [vs] if vs else []
        order = []
        parent = {}
        while blocks:
            v = blocks[0].pop(0)
            order.append(v)
            refined = []
            for block in blocks:
                yes, no = [], []
                for w in block:
                    if w in self._adj[v]:
                        yes.append(w)
                        parent[w] = v
                    else:
                        no.append(w)
                if yes:
                    refined.append(yes)
                if no:
                    refined.append(no)
            blocks = refined
        if reverse:
            order.reverse()
        if tree:
            t = DiGraph()
            t.add_vertices(vs)
            t.add_edges(parent.items())
            return order, t
        return order

    def minimum_outdegree_orientation(self, use_edge_labels=False, solver=None, verbose=0, **kwds):
        """An orientation whose largest out-degree is as small as possible
        (by reversing paths from a vertex of largest out-degree to one of
        out-degree at least 2 smaller).

        EXAMPLES::

            sage: o = graphs.ChvatalGraph().minimum_outdegree_orientation(); o
            Orientation of Chvatal graph: Digraph on 12 vertices
            sage: max(o.out_degree())
            2
        """
        out = {v: set() for v in self.vertices(sort=False)}
        lab = {}
        for u, v, l in self.edges(sort=True):
            out[u].add(v)
            lab[(u, v)] = lab[(v, u)] = l
        while True:
            hi = max(len(out[v]) for v in out) if out else 0
            done = True
            for s in _sorted([v for v in out if len(out[v]) == hi]):
                # a directed path s -> ... -> t with outdeg(t) <= hi - 2
                prev, queue, t = {s: None}, [s], None
                while queue and t is None:
                    u = queue.pop(0)
                    for w in _sorted(out[u]):
                        if w not in prev:
                            prev[w] = u
                            if len(out[w]) <= hi - 2:
                                t = w
                                break
                            queue.append(w)
                if t is not None:
                    w = t
                    while prev[w] is not None:
                        u = prev[w]
                        out[u].discard(w)
                        out[w].add(u)
                        w = u
                    done = False
                    break
            if done:
                break
        D = DiGraph(name="Orientation of %s" % self._name if self._name else "")
        for v in self.vertices(sort=False):
            D.add_vertex(v)
        for u in out:
            for w in _sorted(out[u]):
                D.add_edge(u, w, lab.get((u, w)))
        return D

    def to_directed(self):
        """The digraph with both orientations of every edge.

        EXAMPLES::

            sage: graphs.CycleGraph(3).to_directed()
            Cycle graph: Digraph on 3 vertices
        """
        D = DiGraph(name=self._name, loops=self._loops, weighted=self._weighted)
        for v in self.vertices(sort=False):
            D.add_vertex(v)
        for u, v, l in self.edges(sort=False):
            D.add_edge(u, v, l)
            D.add_edge(v, u, l)
        return D

    def to_undirected(self):
        return self.copy()

    def is_tree(self):
        """Whether the graph is a tree.

        EXAMPLES::

            sage: graphs.PathGraph(4).is_tree(), graphs.CycleGraph(4).is_tree()
            (True, False)
        """
        return self.is_connected() and self.size() == self.order() - 1

    def tutte_polynomial(self):
        """The Tutte polynomial (deletion-contraction).

        EXAMPLES::

            sage: graphs.CycleGraph(3).tutte_polynomial()
            x^2 + x + y
        """
        return _tutte(list(self), self.edges(sort=False, labels=False))


def _tutte(verts, edges):
    """The Tutte polynomial of the multigraph (verts, edges) (an edge list
    with repetitions for parallel edges), by deletion-contraction."""
    R = _sa().PolynomialRing(_sa().ZZ, "x,y")
    x, y = R.gens()
    memo = {}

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
        key = (tuple(sorted(map(repr, vs))), tuple(sorted(repr(tuple(sorted(map(repr, e)))) for e in es)))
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


class DiGraph(GenericGraph):
    """A directed graph.

    EXAMPLES::

        sage: D = DiGraph({0: {1: 2}, 1: {2: 1}, 2: {}}); D
        Digraph on 3 vertices
        sage: D.edges(sort=True), D.out_degree(), D.in_degree()
        ([(0, 1, 2), (1, 2, 1)], [1, 1, 0], [0, 1, 1])
    """

    _directed = True

    def out_degree(self, vertices=None, labels=False):
        """The out-degree of v, or the list of out-degrees.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).out_degree(0)
            2
        """
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: _sa().Integer(len(self._adj[v])) for v in vs}
            return [_sa().Integer(len(self._adj[v])) for v in vs]
        if vertices in self._adj:
            return _sa().Integer(len(self._adj[vertices]))
        return [_sa().Integer(len(self._adj[v])) for v in vertices]

    def in_degree(self, vertices=None, labels=False):
        """The in-degree of v, or the list of in-degrees.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).in_degree(2)
            2
        """
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: _sa().Integer(len(self._in[v])) for v in vs}
            return [_sa().Integer(len(self._in[v])) for v in vs]
        if vertices in self._adj:
            return _sa().Integer(len(self._in[vertices]))
        return [_sa().Integer(len(self._in[v])) for v in vertices]

    def to_undirected(self):
        """The underlying graph.

        EXAMPLES::

            sage: DiGraph({0: [1], 1: [0, 2]}).to_undirected().size()
            2
        """
        return Graph(self)

    def to_directed(self):
        return self.copy()

    def reverse(self):
        """The digraph with every edge reversed.

        EXAMPLES::

            sage: DiGraph({0: [1]}).reverse().edges(sort=True)
            [(1, 0, None)]
        """
        D = DiGraph(name=self._name)
        for v in self.vertices(sort=False):
            D.add_vertex(v)
        for u, v, l in self.edges(sort=False):
            D.add_edge(v, u, l)
        return D

    def strongly_connected_components(self):
        """The strongly connected components.

        EXAMPLES::

            sage: DiGraph({0: [1], 1: [0, 2], 2: []}).strongly_connected_components()
            [[2], [0, 1]]
        """
        index = {}
        low = {}
        stack = []
        on = set()
        out = []
        counter = [0]

        def strong(v):
            index[v] = low[v] = counter[0]
            counter[0] += 1
            stack.append(v)
            on.add(v)
            for w in self._adj[v]:
                if w not in index:
                    strong(w)
                    low[v] = min(low[v], low[w])
                elif w in on:
                    low[v] = min(low[v], index[w])
            if low[v] == index[v]:
                comp = []
                while True:
                    w = stack.pop()
                    on.discard(w)
                    comp.append(w)
                    if w == v:
                        break
                out.append(_sorted(comp))
        for v in _sorted(self._adj):
            if v not in index:
                strong(v)
        return out


# ------------------------------------------------------------------ generators

def _circle(vs, r=1.0, start=0):
    """{vertex: (x, y)}: vs on a circle of radius r, the first at the top,
    counterclockwise (rounded, so that the top is (0.0, r), not 6e-17)."""
    import math
    n = len(vs)
    return {v: (round(r * math.cos(math.pi / 2 + 2 * math.pi * i / max(n, 1)), 10) + 0.0,
                round(r * math.sin(math.pi / 2 + 2 * math.pi * i / max(n, 1)), 10) + 0.0) for i, v in enumerate(vs)}


class _GraphGenerators:
    """graphs: constructors of common graphs.

    EXAMPLES::

        sage: graphs.CycleGraph(5)
        Cycle graph: Graph on 5 vertices
    """

    def _make(self, name, n, edges, pos=None):
        G = Graph(name=name)
        for v in (range(n) if isinstance(n, int) else n):
            G.add_vertex(v)
        for e in edges:
            G.add_edge(*e)
        G._pos = pos
        return G

    def __call__(self, vertices, property=None):
        """Simple graphs up to isomorphism. A property must be inherited
        under edge deletion."""
        from _sage_combinat import _nonneg
        yield from _search.unlabelled(_nonneg(vertices), Graph, property)

    def ClawGraph(self):
        """The three-leaf star."""
        g = self.StarGraph(3)
        g.name("Claw graph")
        return g

    def HoffmanSingletonGraph(self):
        """Five pentagrams joined to five pentagons over the field of five elements."""
        g = Graph(name="Hoffman-Singleton graph")
        for start, step in ((25, 1), (0, 2)):
            for i in range(5):
                base = start + 5 * i
                for j in range(5):
                    g.add_edge(base + step * j % 5, base + step * (j + 1) % 5)
        for i in range(5):
            for j in range(5):
                for x in range(5):
                    g.add_edge(5 * i + x, 25 + 5 * j + (x + i * j) % 5)
        # Alternate the pentagons and pentagrams around the circle.
        g._pos = _circle([start + 5 * i + j for i in range(5)
                          for start in (25, 0) for j in range(5)])
        return g

    def KneserGraph(self, n, k):
        """Disjointness graph of the k-subsets of 1 through n."""
        from _sage_combinat import _int, Set
        from itertools import combinations
        n, k = _int(n), _int(k)
        if n <= 0:
            raise ValueError("Parameter n should be a strictly positive integer")
        if not 0 < k <= n:
            raise ValueError("Parameter k should be a strictly positive integer inferior to n")

        def count(m):
            if m < k:
                return 0
            c = 1
            for i in range(1, min(k, m - k) + 1):
                c = c * (m - i + 1) // i
                _search.guard(1024 * c)
            return c

        _search.guard(1024 * (n + count(n) * (k + 1 + count(n - k))))
        g = Graph(name="Kneser graph with parameters %d,%d" % (n, k))
        ground = range(1, n + 1)
        g.add_vertices(Set(s) for s in combinations(ground, k))
        for v in g:
            for s in combinations([x for x in ground if x not in v], k):
                u = Set(s)
                if u not in g._adj[v]:
                    g.add_edge(v, u)
        return g

    def CycleGraph(self, n):
        """The cycle on n vertices.

        EXAMPLES::

            sage: graphs.CycleGraph(5).edges(sort=True, labels=False)
            [(0, 1), (0, 4), (1, 2), (2, 3), (3, 4)]
        """
        n = int(n)
        return self._make("Cycle graph", n, [(i, (i + 1) % n) for i in range(n)] if n > 2 else [(i, i + 1) for i in range(n - 1)], _circle(range(n)))

    def PathGraph(self, n):
        """The path on n vertices.

        EXAMPLES::

            sage: graphs.PathGraph(4).edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 3)]
        """
        n = int(n)
        if 10 < n <= 40:
            pos = _circle(range(n))
        else:
            # A straight row, folding back every ten vertices on long paths.
            pos = {i: (9 - i % 10 if i // 10 % 2 else i % 10, -(i // 10)) for i in range(n)}
        return self._make("Path graph", n, [(i, i + 1) for i in range(n - 1)], pos)

    def CompleteGraph(self, n):
        """The complete graph on n vertices.

        EXAMPLES::

            sage: graphs.CompleteGraph(4).size()
            6
        """
        n = int(n)
        return self._make("Complete graph", n, [(i, j) for i in range(n) for j in range(i + 1, n)], _circle(range(n)))

    def StarGraph(self, n):
        """The star with n leaves.

        EXAMPLES::

            sage: graphs.StarGraph(3).edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3)]
        """
        n = int(n)
        return self._make("Star graph", n + 1, [(0, i) for i in range(1, n + 1)], {0: (0.0, 0.0), **_circle(range(1, n + 1))})

    def WheelGraph(self, n):
        """The wheel: a hub joined to a cycle on n - 1 vertices.

        EXAMPLES::

            sage: graphs.WheelGraph(5).edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3), (0, 4), (1, 2), (1, 4), (2, 3), (3, 4)]
        """
        n = int(n)
        m = n - 1
        return self._make("Wheel graph", n, [(0, i) for i in range(1, n)] + [(1 + i, 1 + (i + 1) % m) for i in range(m)],
                          {0: (0.0, 0.0), **_circle(range(1, n))} if n > 0 else None)

    def CompleteBipartiteGraph(self, p, q):
        """K_{p,q}.

        EXAMPLES::

            sage: graphs.CompleteBipartiteGraph(2, 3).size()
            6
        """
        p, q = int(p), int(q)
        # (the parts in two rows, the first above)
        pos = {i: (float(i - (p - 1) / 2), 1.0) for i in range(p)}
        pos.update({p + j: (float(j - (q - 1) / 2), 0.0) for j in range(q)})
        return self._make("Complete bipartite graph of order %d+%d" % (p, q), p + q, [(i, p + j) for i in range(p) for j in range(q)], pos)

    def ChvatalGraph(self):
        """The Chvatal graph: 4-regular, triangle-free, chromatic number 4.

        EXAMPLES::

            sage: g = graphs.ChvatalGraph(); g.order(), g.size(), g.degree()[0]
            (12, 24, 4)
        """
        e = [(0, 1), (0, 4), (0, 6), (0, 9), (1, 2), (1, 5), (1, 7), (2, 3), (2, 6), (2, 8), (3, 4), (3, 7), (3, 9), (4, 5), (4, 8), (5, 10), (5, 11), (6, 10), (6, 11), (7, 8), (7, 11), (8, 10), (9, 10), (9, 11)]
        return self._make("Chvatal graph", 12, e)

    def PetersenGraph(self):
        """The Petersen graph.

        EXAMPLES::

            sage: graphs.PetersenGraph().degree()
            [3, 3, 3, 3, 3, 3, 3, 3, 3, 3]
        """
        e = [(i, (i + 1) % 5) for i in range(5)] + [(i, i + 5) for i in range(5)] + [(5 + i, 5 + (i + 2) % 5) for i in range(5)]
        # (the outer pentagon and the inner pentagram)
        return self._make("Petersen graph", 10, e, {**_circle(range(5)), **_circle(range(5, 10), 0.5)})

    def HouseGraph(self):
        """The house: a square with a roof.

        EXAMPLES::

            sage: graphs.HouseGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
        """
        return self._make("House Graph", 5, [(0, 1), (0, 2), (1, 3), (2, 3), (2, 4), (3, 4)])

    def HouseXGraph(self):
        """The house with an X in the square.

        EXAMPLES::

            sage: graphs.HouseXGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
        """
        return self._make("House Graph", 5, [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)])

    def DiamondGraph(self):
        """The diamond: K_4 minus an edge.

        EXAMPLES::

            sage: graphs.DiamondGraph().size()
            5
        """
        return self._make("Diamond Graph", 4, [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3)])

    def GridGraph(self, dims):
        """The grid graph with the given dimensions.

        EXAMPLES::

            sage: graphs.GridGraph([2, 3]).vertices(sort=True)
            [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2)]
        """
        import itertools
        dims = [int(d) for d in dims]
        verts = list(itertools.product(*[range(d) for d in dims]))
        vs = set(verts)
        edges = []
        for v in verts:
            for k in range(len(dims)):
                w = tuple(v[i] + (1 if i == k else 0) for i in range(len(dims)))
                if w in vs:
                    edges.append((v, w))
        return self._make("Grid Graph for %s" % dims, verts, edges)

    def Grid2dGraph(self, m, n):
        """The m x n grid.

        EXAMPLES::

            sage: graphs.Grid2dGraph(2, 2).size()
            4
        """
        G = self.GridGraph([m, n])
        G._name = "2D Grid Graph"
        return G

    def CubeGraph(self, n):
        """The n-dimensional cube on the binary strings of length n.

        EXAMPLES::

            sage: graphs.CubeGraph(3).order(), graphs.CubeGraph(3).size()
            (8, 12)
        """
        n = int(n)
        verts = [format(i, "0%db" % n) if n else "" for i in range(2 ** n)]
        edges = [(a, b) for a in verts for b in verts if a < b and sum(x != y for x, y in zip(a, b)) == 1]
        return self._make("%d-Cube" % n, verts, edges)

    def RandomGNP(self, n, p, seed=None):
        """A random graph G(n, p).

        EXAMPLES::

            sage: graphs.RandomGNP(10, 0.5).order()
            10
        """
        import random as _r
        n = int(n)
        return self._make("Random graph", n, [(i, j) for i in range(n) for j in range(i + 1, n) if _r.random() < float(p)])

    def EmptyGraph(self):
        """The graph with no vertices.

        EXAMPLES::

            sage: graphs.EmptyGraph()
            Graph on 0 vertices
        """
        return Graph()


class _DiGraphGenerators:
    """digraphs: constructors of common digraphs.

    EXAMPLES::

        sage: digraphs.DeBruijn(2, 2)
        De Bruijn digraph (k=2, n=2): Looped digraph on 4 vertices
    """

    def DeBruijn(self, k, n, vertices="strings"):
        """The De Bruijn digraph B(k, n).

        EXAMPLES::

            sage: digraphs.DeBruijn(2, 2).edges(sort=True)
            [('00', '00', '0'), ('00', '01', '1'), ('01', '10', '0'), ('01', '11', '1'), ('10', '00', '0'), ('10', '01', '1'), ('11', '10', '0'), ('11', '11', '1')]
        """
        import itertools
        k, n = int(k), int(n)
        alpha = [str(i) for i in range(k)]
        words = ["".join(w) for w in itertools.product(alpha, repeat=n)]
        D = DiGraph(name="De Bruijn digraph (k=%d, n=%d)" % (k, n))
        for w in words:
            D.add_vertex(w)
        for w in words:
            for a in alpha:
                D.add_edge(w, w[1:] + a, a)
        return D

    def Circuit(self, n):
        """The directed cycle.

        EXAMPLES::

            sage: digraphs.Circuit(3).edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 0)]
        """
        n = int(n)
        D = DiGraph(name="Circuit")
        for i in range(n):
            D.add_vertex(i)
        for i in range(n):
            D.add_edge(i, (i + 1) % n)
        return D

    def RandomDirectedGNC(self, n, seed=None):
        """A random growing network with copying (a random tree-like digraph
        whose vertex 0 is reachable from all others).

        EXAMPLES::

            sage: digraphs.RandomDirectedGNC(6).order()
            6
        """
        import random as _r
        n = int(n)
        D = DiGraph(name="Random directed GNC")
        D.add_vertex(0)
        if n > 1:
            D.add_edge(1, 0)
        for v in range(2, n):
            t = _r.randrange(v)
            D.add_edge(v, t)
            for w in list(D._adj[t]):
                D.add_edge(v, w)
        return D


graphs = _GraphGenerators()
digraphs = _DiGraphGenerators()


Graph.__module__ = "sage.graphs.graph"
DiGraph.__module__ = "sage.graphs.digraph"
