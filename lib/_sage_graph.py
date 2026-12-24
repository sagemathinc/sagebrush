"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), graphs.CycleGraph(5), ...; vertices, edges with
labels, degrees, adjacency and Laplacian matrices, distances, connected
components, printed as Sage prints them.  Simple graphs (with loops and edge
labels; no multiple edges yet)."""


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


# (Sage's constructor options that change nothing here)
_IGNORED_OPTIONS = {"data_structure", "vertex_labels", "sparse"}


class _Order:
    """The order in which Sage goes through a graph's vertices, found from its
    answers: it decides relabel()'s numbers and which of two opposite edges
    gives an undirected edge its label.

    Every vertex has a place 0, 1, ...: an integer that is smaller than the
    room there is has its own number, if that is free; any other vertex has the
    first free place, and a name. The room is doubled when it is full. The
    vertices with a name come first, as they were added, then the others by
    number. After a relabeling every vertex has a name."""

    def __init__(self, vertices=(), room=10):
        self.room, self.place, self.vertex, self.named, self.free = room, {}, {}, {}, 0
        self.whole = (int, type(_sa().Integer(0)))
        for v in vertices:
            self.add(v)

    def add(self, v):
        if v in self.place:
            return
        if len(self.vertex) >= self.room:
            self.room *= 2
        if isinstance(v, self.whole) and 0 <= v < self.room and v not in self.vertex:
            k = int(v)
        else:
            while self.free in self.vertex:
                self.free += 1
            k = self.free
            self.named[v] = True
        self.place[v], self.vertex[k] = k, v

    def remove(self, v):
        k = self.place.pop(v)
        del self.vertex[k]
        self.named.pop(v, None)
        self.free = min(self.free, k)

    def relabel(self, perm):
        self.named = {perm[v]: True for v in self.vertices()}
        self.vertex = {k: perm[v] for k, v in self.vertex.items()}
        self.place = {v: k for k, v in self.vertex.items()}

    def vertices(self):
        return [*self.named, *(v for v in self.by_place() if v not in self.named)]

    def by_place(self):
        return [self.vertex[k] for k in sorted(self.vertex)]


class GenericGraph:
    """Common code of Graph and DiGraph.

    EXAMPLES::

        sage: isinstance(graphs.CycleGraph(3), Graph), isinstance(digraphs.Circuit(3), DiGraph)
        (True, True)
    """

    _directed = False
    _multi = False       # input as of a multigraph (lists of labels): edge_label() is a list, a parallel edge is refused
    _places = None       # the vertices' _Order, once it is needed
    _hash_labels = None  # whether the labels count in the hash (None: in a weighted graph)

    def __init__(self, data=None, name=None, loops=None, multiedges=None, weighted=None, format=None, **kwds):
        if multiedges:
            # one label per vertex pair is stored: refuse rather than merge
            raise NotImplementedError("multigraphs (multiedges=True) are not supported yet")
        pos, immutable = kwds.pop("pos", None), kwds.pop("immutable", False) or kwds.get("data_structure") == "static_sparse"
        self._hash_labels, no_empty = kwds.pop("hash_labels", None), kwds.pop("convert_empty_dict_labels_to_None", None)
        for k in kwds:
            if k not in _IGNORED_OPTIONS:
                raise TypeError("%s.__init__() got an unexpected keyword argument %r" % (type(self).__name__, k))
        if isinstance(name, dict) and pos is None:
            # (Sage's second argument is pos)
            name, pos = None, name
        self._adj = {}      # v -> {w: label} (out-neighbours)
        self._in = {}       # v -> {u: label} (in-neighbours, directed only)
        self._name = "" if name is None else str(name)
        self._weighted = bool(weighted)
        self._loops = bool(loops)  # whether loops are allowed
        self._immutable = False
        self._pos = None
        if isinstance(data, GenericGraph):
            if weighted is None:
                self._weighted = data._weighted
            if loops is None:
                self._loops = data._loops
            if self._hash_labels is None:
                self._hash_labels = data._hash_labels
            self._multi = data._multi and multiedges is None
            order, room = data._own_order(), max(10, len(data._adj))
            if data._directed and not self._directed:
                # (Sage makes a digraph of the undirected edges in between)
                self._places = _Order(_Order(order).vertices(), room)
            else:
                self._places = _Order(order, room if self._directed == data._directed else 10)
            # (_put, not add_edge: a vertex None stays the vertex None)
            for v in data._adj:
                self._put_vertex(v)
            if data._directed and not self._directed:
                # (of two opposite edges, the one from the vertex later in the order gives the label)
                for u in order:
                    for v, l in data._adj[u].items():
                        self._put(u, v, l)
            else:
                for u, v, l in data.edges(sort=False):
                    self._put(u, v, l)
                    if self._directed and not data._directed and u != v:
                        self._put(v, u, l)
            if not name:
                self._name = data._name
            self._pos = None if data._pos is None else dict(data._pos)
        elif data is not None or format is not None:
            from _sage_graph_more import fill
            fill(self, data, format, loops, multiedges, weighted, no_empty)
        if pos is not None and self._adj and all(v in pos for v in self._adj):
            self._pos = {v: pos[v] for v in self._adj}
        self._immutable = bool(immutable)

    def _change(self):
        if self._immutable:
            raise TypeError("this graph is immutable and so cannot be changed")

    def _like(self, cls=None, name=None):
        """An empty graph with this one's settings."""
        G = (cls or type(self))(name=self._name if name is None else name, loops=self._loops, weighted=self._weighted)
        G._multi, G._hash_labels = self._multi, self._hash_labels
        return G

    def _own_order(self, by_place=False):
        """The vertices in Sage's order (_Order), or by their places in it."""
        order = self._ordered()
        vs = order.vertices()
        if self._immutable:
            # (an immutable graph is stored anew, sorted if its vertices can be)
            try:
                return sorted(vs)
            except TypeError:
                return vs
        return order.by_place() if by_place else vs

    def _ordered(self):
        if self._places is None:
            self._places = _Order()
        if len(self._places.place) < len(self._adj):
            for v in self._adj:
                self._places.add(v)
        return self._places

    def is_immutable(self):
        """Whether the graph is immutable (and so hashable).

        EXAMPLES::

            sage: Graph(2).is_immutable(), Graph(2, immutable=True).is_immutable()
            (False, True)
        """
        return self._immutable

    def weighted(self, new=None):
        """Whether the graph is weighted: whether its labels count in == and
        in the Laplacian matrix (or set it).

        EXAMPLES::

            sage: G = Graph([(0, 1, 5)]); G.weighted(), G.weighted(True), G.weighted()
            (False, None, True)
        """
        if new is None:
            return self._weighted
        self._change()
        self._weighted = bool(new)

    def allows_loops(self):
        """Whether an edge from a vertex to itself may be added.

        EXAMPLES::

            sage: Graph().allows_loops(), Graph(loops=True).allows_loops(), Graph({0: [0]}).allows_loops()
            (False, True, True)
        """
        return self._loops

    def allow_loops(self, new, check=True):
        """Allow loops, or forbid them, which deletes those there are.

        EXAMPLES::

            sage: G = Graph(1); G.allow_loops(True); G.add_edge(0, 0); G.size()
            1
            sage: G.allow_loops(False); G.size()
            0
        """
        # (an immutable graph may be allowed loops, as in Sage: its hash does not depend on that)
        if not new:
            self._change()
            for v in self._adj:
                self._drop(v, v, None)
        self._loops = bool(new)

    def has_loops(self):
        """Whether the graph has an edge from a vertex to itself.

        EXAMPLES::

            sage: Graph({0: [0]}).has_loops(), Graph(loops=True).has_loops()
            (True, False)
        """
        return any(v in nb for v, nb in self._adj.items())

    def allows_multiple_edges(self):
        """Whether the graph was made as a multigraph: from a dictionary whose
        labels are lists, one label for each edge. A second edge between two
        vertices is refused, here.

        EXAMPLES::

            sage: Graph([(0, 1)]).allows_multiple_edges(), Graph({0: {1: ['a']}}).allows_multiple_edges()
            (False, True)
        """
        return self._multi

    def has_multiple_edges(self):
        """Whether two edges have the same ends: never, here.

        EXAMPLES::

            sage: Graph([(0, 1)]).has_multiple_edges()
            False
        """
        return False

    # ---- construction
    def add_vertex(self, v=None):
        """Add a vertex.

        EXAMPLES::

            sage: G = Graph(); G.add_vertex(3); G.vertices(sort=True)
            [3]
        """
        self._change()
        new = v is None
        if new:
            v = 0
            while v in self._adj:
                v += 1
        if v not in self._adj:
            self._adj[v] = {}
            self._in[v] = {}
        return v if new else None

    def add_vertices(self, vs):
        """Add several vertices.

        EXAMPLES::

            sage: G = Graph(); G.add_vertices([1, 2]); G.order()
            2
        """
        self._change()
        vs, new, k = list(vs), [], 0
        # (each None a new vertex, none of the others)
        taken = set(vs) if None in vs else ()
        for v in vs:
            if v is None:
                while k in self._adj or k in taken:
                    k += 1
                v = k
                new.append(v)
                taken.add(v)
            self.add_vertex(v)
        return new or None

    def _put_vertex(self, v):
        if v not in self._adj:
            self._adj[v] = {}
            self._in[v] = {}

    def _put(self, u, v, label):
        """Add the edge (u, v), None a vertex like any other."""
        if u == v and not self._loops:
            raise ValueError("cannot add edge from %s to %s in graph without loops" % (u, v))
        self._put_vertex(u)
        self._put_vertex(v)
        if self._multi and v in self._adj[u]:
            from _sage_graph_more import _parallel
            raise _parallel(u, v)
        self._adj[u][v] = label
        if self._directed:
            self._in[v][u] = label
        else:
            self._adj[v][u] = label

    def _add(self, u, v, label):
        """Add the edge (u, v), an end None a new vertex: the least integer
        >= 0 that is not a vertex yet, as in Sage."""
        if u is None and v is None:
            u, v = self.add_vertex(), self.add_vertex()
        elif u is None or v is None:
            k = 0
            while k in self._adj:
                k += 1
            u, v = (k, v) if u is None else (u, k)
            self._put_vertex(k)  # (it has the first place, before the edge's other end)
        self._put(u, v, label)

    def add_edge(self, u, v=None, label=None):
        """Add an edge (u, v) with an optional label.

        EXAMPLES::

            sage: G = Graph(); G.add_edge(1, 2); G.edges(sort=True)
            [(1, 2, None)]
        """
        self._change()
        # (one argument that is a pair, or a triple if no label is given, is an edge; else a vertex)
        if v is None and hasattr(u, "__len__"):
            if len(u) == 2:
                u, v = u
            elif len(u) == 3 and label is None:
                u, v, label = u
        self._add(u, v, label)

    def add_edges(self, edges):
        """Add several edges.

        EXAMPLES::

            sage: G = Graph(); G.add_edges([(1, 2), (2, 3)]); G.size()
            2
        """
        self._change()
        for e in edges:
            self._add(*_edge_spec(e, False))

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
        self._change()
        if v is None and label is None:
            u, v, label = _edge_spec(u, True)
        self._drop(u, v, label)

    def _drop(self, u, v, label):
        if not self._has(u) or not self._has(v):
            return
        nbrs = self._adj[u]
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
        self._change()
        for e in edges:
            self._drop(*_edge_spec(e, False))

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
        self._change()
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
        self._change()
        if not self._has(v):
            raise ValueError("vertex (%s) not in the graph" % (v,))
        for w in list(self._adj[v]):
            self._drop(v, w, None)
        for u in list(self._in.get(v, {})):
            self._drop(u, v, None)
        self._ordered().remove(v)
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
            if self._immutable:
                raise TypeError("an immutable graph does not change name")
            self._name = str(new)
            return None
        return self._name

    def __repr__(self):
        kind = "Digraph" if self._directed else "Graph"
        if self._multi:
            kind = "Multi-" + kind.lower()
        if self._loops:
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

    def vertices(self, sort=None, key=None, degree=None, vertex_property=None):
        """The vertices, in the graph's own order, that of degree() and list(G), unless sort=True.

        EXAMPLES::

            sage: graphs.CycleGraph(4).vertices(sort=True)
            [0, 1, 2, 3]
            sage: D = DiGraph([('s', 'a'), ('a', 't')]); D.vertices(), D.in_degree(), D.vertices(sort=True)
            (['s', 'a', 't'], [0, 1, 1], ['a', 's', 't'])
        """
        if not sort and key is not None:
            raise ValueError("sort keyword is False, yet a key function is given")
        vs = self._own_order()
        if degree is not None:
            vs = [v for v in vs if self.degree(v) == degree]
        if vertex_property is not None:
            vs = [v for v in vs if vertex_property(v)]
        if key is not None:
            return sorted(vs, key=key)
        return _sorted(vs) if sort else vs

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

    def edges(self, vertices=None, labels=True, sort=None, key=None, sort_vertices=True):
        """The edges (u, v, label), in the order of the vertices unless sort=True.

        EXAMPLES::

            sage: graphs.CycleGraph(4).edges(sort=True)
            [(0, 1, None), (0, 3, None), (1, 2, None), (2, 3, None)]
            sage: graphs.CycleGraph(4).edges(sort=True, labels=False)
            [(0, 1), (0, 3), (1, 2), (2, 3)]
            sage: DiGraph([(0, 1), (1, 2)]).edges(vertices=[1], sort=True)
            [(1, 2, None)]
            sage: Graph([(0, 1, 5), (1, 2, 3)]).edges(sort=True, labels=False, key=lambda e: -sum(e))
            [(1, 2), (0, 1)]

        With sort_vertices=False the ends of an undirected edge are in the
        order met: the end visited first is last, as in Sage.
        """
        if not sort and key is not None:
            raise ValueError("sort keyword is not True, yet a key function is given")
        out = []
        seen = set()
        if vertices is None:
            at = self._own_order()
        elif self._has(vertices):
            at = [vertices]
        else:
            at = [v for v in dict.fromkeys(vertices) if v in self._adj]
        as_met = not sort_vertices and not self._directed
        if as_met:
            among = set(at)
            at = [v for v in self._own_order(by_place=True) if v in among]
        rank = {v: i for i, v in enumerate(self._own_order(by_place=True))}
        for u in at:
            # (a vertex's neighbors by their places, as Sage goes through them)
            for v, l in self._adj[u].items() if sort else sorted(self._adj[u].items(), key=lambda e: rank[e[0]]):
                if not self._directed:
                    if vertices is None and rank[v] < rank[u]:
                        continue  # (met at the end with the first place)
                    # (by the pair seen from its other end: labels need not be comparable, or have distinct reprs)
                    if (v, u) in seen:
                        continue
                    seen.add((u, v))
                    a, b = (v, u) if as_met else (u, v)
                    try:
                        if not as_met and b < a:
                            a, b = b, a
                    except TypeError:
                        a, b = v, u  # (as met, as Sage)
                    out.append((a, b, l))
                else:
                    out.append((u, v, l))
        if not labels:
            # (before the sort: key is a function of what is returned)
            out = [(a, b) for a, b, _ in out]
        if key is not None:
            out.sort(key=key)
        elif sort:
            try:
                out.sort(key=lambda e: (e[0], e[1]))
            except TypeError:
                out.sort(key=lambda e: (repr(e[0]), repr(e[1])))
        return out

    edge_iterator = edges

    def size(self):
        """The number of edges.

        EXAMPLES::

            sage: graphs.PetersenGraph().size()
            15
        """
        return _sa().Integer(len(self.edges(sort=False)))

    num_edges = n_edges = size

    def has_edge(self, u, v=None, label=None):
        """Whether (u, v) is an edge.

        EXAMPLES::

            sage: graphs.CycleGraph(4).has_edge(0, 1), graphs.CycleGraph(4).has_edge(0, 2)
            (True, False)
            sage: G = Graph([(0, 1, 'x')]); G.has_edge(0, 1, 'x'), G.has_edge(0, 1, 'y'), G.has_edge((0, 1, 'y'))
            (True, False, False)
        """
        if v is None and label is None:
            u, v, label = _edge_spec(u, True)
        if u not in self._adj or v not in self._adj[u]:
            return False
        # (a label None is any label)
        return label is None or bool(self._adj[u][v] == label)

    def edge_label(self, u, v):
        """The label of the edge (u, v).

        EXAMPLES::

            sage: DiGraph({0: {1: 'a'}}).edge_label(0, 1)
            'a'

        Of a multigraph, the list of the labels:

            sage: Graph({0: {1: ['a']}}).edge_label(0, 1)
            ['a']
        """
        return [self._adj[u][v]] if self._multi else self._adj[u][v]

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
        if self._has(vertices):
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
        """{vertex: neighbours} (or {vertex: {neighbour: label}}), in the order of vertices().

        EXAMPLES::

            sage: graphs.CycleGraph(4).to_dictionary()
            {0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2]}
        """
        if edge_labels:
            out = {v: {} for v in self.vertices()}
            for u, v, l in self.edges():
                out[u][v] = l
                if not self._directed:
                    out[v][u] = l
            return out
        rank = {v: i for i, v in enumerate(self._own_order(by_place=True))}
        return {v: sorted(self._adj[v], key=rank.get) for v in self.vertices()}

    def _ends(self, *vs):
        for v in vs:
            if not self._has(v):
                raise ValueError("vertex '%s' is not in the (di)graph" % (v,))

    def distance(self, u, v, by_weight=False, weight_function=None, check_weight=True):
        """The length of a shortest path from u to v (+Infinity if none);
        with by_weight, the least total of the edge labels, or with
        weight_function, of its values at the edges (u, v, label), each as the
        path goes along it. The total is exact: of rational weights, a rational
        number. With check_weight=False only the edges that the search meets
        need a weight.

        EXAMPLES::

            sage: graphs.CycleGraph(6).distance(0, 3)
            3
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).distance(0, 1, by_weight=True)
            2
            sage: Graph([(0, 1)]).distance(0, 1, weight_function=lambda e: 1/2)
            1/2
        """
        self._ends(u, v)
        if u == v:
            return 0
        from _sage_graph_more import search
        dist, _ = search(self, u, by_weight, None, weight_function, check_weight)
        if v not in dist:
            return _sa().infinity
        d = dist[v]
        # (a Python int, as Sage's, in CPython too, where an Integer is not one)
        return int(d) if isinstance(d, (int, type(_sa().Integer(0)))) else d

    def shortest_path(self, u, v, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        """A shortest path from u to v, as a list of vertices, [] if there is
        none. algorithm='Bellman-Ford_Boost' allows negative weights.

        EXAMPLES::

            sage: graphs.CycleGraph(6).shortest_path(0, 2)
            [0, 1, 2]
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).shortest_path(0, 1, by_weight=True)
            [0, 2, 1]
            sage: D = DiGraph([(0, 1, 2), (0, 2, 1), (2, 1, -3)])
            sage: D.shortest_path(0, 1, by_weight=True, algorithm='Bellman-Ford_Boost')
            [0, 2, 1]
        """
        self._ends(u, v)
        if u == v:
            return [u]
        from _sage_graph_more import path_to, search
        return path_to(search(self, u, by_weight, algorithm, weight_function, check_weight)[1], v)

    def shortest_paths(self, u, by_weight=False, algorithm=None, weight_function=None, check_weight=True, cutoff=None):
        """{v: a shortest path from u to v} for the vertices v that u reaches
        (within cutoff edges, of a breadth-first search: the other algorithms
        ignore cutoff, as in Sage). Negative weights are allowed, unless
        algorithm='Dijkstra_Boost' or another Dijkstra; an undirected edge has
        one weight, weight_function's at (u, v, label) with u < v.

        EXAMPLES::

            sage: Graph([(0, 1), (1, 2)]).shortest_paths(0)
            {0: [0], 1: [0, 1], 2: [0, 1, 2]}
        """
        from _sage_graph_more import path_to, search
        if not self._has(u):
            raise LookupError("vertex (%s) is not a vertex of the graph" % (u,))
        prev = search(self, u, by_weight, algorithm, weight_function, check_weight, cutoff, every=True)[1]
        return {v: path_to(prev, v) for v in prev}

    def connected_components(self, sort=True):
        """The connected components (lists of vertices, the biggest first).

        EXAMPLES::

            sage: Graph({0: [1], 2: [3], 4: []}).connected_components()
            [[0, 1], [2, 3], [4]]
        """
        seen = set()
        out = []
        for v in self.vertices(sort=True):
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
        H._immutable = self._immutable if immutable is None else bool(immutable)
        return H

    def __copy__(self):
        return self.copy(immutable=False)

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
        self._pos = None if pos is None else {v: p for v, p in dict(pos).items() if self._has(v)}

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
        if self._immutable:
            raise ValueError("graph is immutable; please change a copy instead (use function copy())")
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
        # (the labels count in weighted graphs only, as in Sage)
        if not isinstance(o, GenericGraph) or (o._directed, o._loops, o._multi, o._weighted) != (self._directed, self._loops, self._multi, self._weighted):
            return False
        if self._weighted:
            return self._adj == o._adj
        return self._adj.keys() == o._adj.keys() and all(nb.keys() == o._adj[v].keys() for v, nb in self._adj.items())

    def __hash__(self):
        if not self._immutable:
            raise TypeError("This graph is mutable, and thus not hashable. Create an immutable copy by `g.copy(immutable=True)`")
        # (not the loops: allow_loops(True) may come later. Labels that count must be hashable, as Sage's)
        labels = self._weighted if self._hash_labels is None else self._hash_labels
        return hash((self._directed, self._multi, self._weighted, bool(labels),
                     frozenset((v, frozenset(nb.items() if labels else nb)) for v, nb in self._adj.items())))

    def relabel(self, perm=None, inplace=True):
        """Relabel the vertices 0..n-1 (or by a dict, a function, or the list
        of the new labels of the sorted vertices).

        EXAMPLES::

            sage: G = graphs.GridGraph([2, 2]); G.relabel(); G.vertices(sort=True)
            [0, 1, 2, 3]
        """
        if not inplace:
            H = self.copy(immutable=False)
            H.relabel(perm)
            H._immutable = self._immutable
            return H
        if self._immutable:
            raise TypeError("to relabel an immutable graph use inplace=False")
        order = self._own_order()
        vs = self.vertices(sort=True)
        if perm is None:
            perm = {v: i for i, v in enumerate(order)}
        elif isinstance(perm, dict):
            perm = dict(perm)
        elif callable(perm):
            perm = {v: perm(v) for v in vs}
        else:
            perm = dict(zip(vs, perm))
        for v in vs:
            perm.setdefault(v, v)
        if len(set(perm.values())) != len(perm):
            raise NotImplementedError("Non injective relabeling")

        def renamed(adj):
            return {perm[v]: {perm[w]: l for w, l in adj[v].items()} for v in order}
        self._places.relabel(perm)
        self._adj, self._in = renamed(self._adj), renamed(self._in)
        if self._pos is not None:
            self._pos = {perm[v]: p for v, p in self._pos.items() if v in perm}
        return None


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
    vs = G.vertices(sort=True)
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


class Graph(GenericGraph):
    """An undirected graph.

    EXAMPLES::

        sage: G = Graph({0: [1, 2], 1: [2]}); G
        Graph on 3 vertices
        sage: G.edges(sort=True), G.degree(0)
        ([(0, 1, None), (0, 2, None), (1, 2, None)], 2)
    """

    _directed = False

    def minimum_outdegree_orientation(self, by_weight=False, weight_function=None, check_weight=True, solver=None, verbose=0, use_edge_labels=False, **kwds):
        """An orientation whose largest out-degree is as small as possible
        (by reversing paths from a vertex of largest out-degree to one of
        out-degree at least 2 smaller); with by_weight or weight_function,
        whose largest total weight of the edges out of a vertex is, by
        integer programming.

        EXAMPLES::

            sage: o = graphs.ChvatalGraph().minimum_outdegree_orientation(); o
            Orientation of Chvatal graph: Digraph on 12 vertices
            sage: max(o.out_degree())
            2
            sage: G = Graph([(0, 1, 5), (1, 2, 5), (1, 3, 1), (0, 2, 1)])
            sage: o = G.minimum_outdegree_orientation(by_weight=True)
            sage: max(sum(l for u, v, l in o.edges(vertices=[w])) for w in o)
            5
        """
        by_weight = bool(use_edge_labels or by_weight)
        kwds.pop("integrality_tolerance", None)
        if kwds:
            raise TypeError("minimum_outdegree_orientation() got an unexpected keyword argument %r" % next(iter(kwds)))
        if self._loops or self._multi:
            raise ValueError("This method is not known to work on graphs with %s." % ("loops" if self._loops else "multiedges"))
        if by_weight or weight_function is not None:
            from _sage_graph_more import weighted_orientation
            return self._oriented(weighted_orientation(self, weight_function, check_weight))
        out = {v: set() for v in self.vertices(sort=False)}
        for u, v, l in self.edges(sort=True):
            out[u].add(v)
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
        return self._oriented(out)

    def _oriented(self, out):
        """The digraph of the edges from each vertex u to those of out[u]."""
        D = DiGraph(name="Orientation of %s" % self._name if self._name else "", weighted=self._weighted)
        for v in self._adj:
            D._put_vertex(v)
        for u in out:
            for w in _sorted(out[u]):
                D._put(u, w, self._adj[u][w])
        D._immutable = self._immutable
        return D

    def to_directed(self):
        """The digraph with both orientations of every edge.

        EXAMPLES::

            sage: graphs.CycleGraph(3).to_directed()
            Cycle graph: Digraph on 3 vertices
        """
        D = DiGraph(self)
        D._immutable = self._immutable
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
        # (on numbers: distinct vertices may have the same repr)
        at = {v: i for i, v in enumerate(self.vertices(sort=True))}
        return _tutte(list(range(len(at))), [(at[u], at[v]) for u, v, _ in self.edges(sort=True)])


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
        if self._has(vertices):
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
        if self._has(vertices):
            return _sa().Integer(len(self._in[vertices]))
        return [_sa().Integer(len(self._in[v])) for v in vertices]

    def to_undirected(self):
        """The underlying graph.

        EXAMPLES::

            sage: DiGraph({0: [1], 1: [0, 2]}).to_undirected().size()
            2
        """
        G = Graph(self)
        G._immutable = self._immutable
        return G

    def to_directed(self):
        return self.copy()

    def reverse(self):
        """The digraph with every edge reversed.

        EXAMPLES::

            sage: DiGraph({0: [1]}).reverse().edges(sort=True)
            [(1, 0, None)]
        """
        D = self._like()
        for v in self._adj:
            D._put_vertex(v)
        for u, v, l in self.edges(sort=False):
            D._put(v, u, l)
        D._places = _Order(self._own_order())
        D._immutable = self._immutable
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
        for v in self.vertices(sort=True):
            if v not in index:
                strong(v)
        return out


# ------------------------------------------------------------------ generators

def _circle(vs, r=1.0, start=0):
    """{vertex: (x, y)}: vs on a circle of radius r, the first at the top,
    counterclockwise (rounded, so that the top is (0.0, r), not 6e-17)."""
    import math
    n = len(vs)
    return {v: (round(r * math.cos(math.pi / 2 + 2 * math.pi * i / max(n, 1)), 12) + 0.0,
                round(r * math.sin(math.pi / 2 + 2 * math.pi * i / max(n, 1)), 12) + 0.0) for i, v in enumerate(vs)}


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

    def CycleGraph(self, n):
        """The cycle on n vertices.

        EXAMPLES::

            sage: graphs.CycleGraph(5).edges(sort=True, labels=False)
            [(0, 1), (0, 4), (1, 2), (2, 3), (3, 4)]
        """
        n = int(n)
        if n < 0:
            raise ValueError("parameter n must be a positive integer")
        return self._make("Cycle graph", n, [(i, (i + 1) % n) for i in range(n)] if n > 2 else [(i, i + 1) for i in range(n - 1)], _circle(range(n)))

    def PathGraph(self, n):
        """The path on n vertices.

        EXAMPLES::

            sage: graphs.PathGraph(4).edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 3)]
        """
        n = int(n)
        return self._make("Path graph", n, [(i, i + 1) for i in range(n - 1)])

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
        if n < 0:
            raise ValueError("parameter n must be a positive integer")
        # (the rim is CycleGraph(n - 1): no edge on one vertex, one on two)
        m = n - 1
        rim = [(1 + i, 1 + (i + 1) % m) for i in range(m)] if m > 2 else [(1, 2)] if m == 2 else []
        return self._make("Wheel graph", n, [(0, i) for i in range(1, n)] + rim,
                          {0: (0.0, 0.0), **_circle(range(1, n))} if n > 0 else None)

    def CompleteBipartiteGraph(self, p, q):
        """K_{p,q}.

        EXAMPLES::

            sage: graphs.CompleteBipartiteGraph(2, 3).size()
            6
        """
        p, q = int(p), int(q)
        if p < 0 or q < 0:
            raise ValueError("the arguments p(=%d) and q(=%d) must be positive integers" % (p, q))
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
        return self._make("House Graph", 5, [(0, 1), (0, 2), (1, 3), (2, 3), (2, 4), (3, 4)],
                          {0: (-1, 0), 1: (1, 0), 2: (-1, 1), 3: (1, 1), 4: (0, 2)})

    def HouseXGraph(self):
        """The house with an X in the square.

        EXAMPLES::

            sage: graphs.HouseXGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
        """
        return self._make("House Graph", 5, [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)],
                          {0: (-1, 0), 1: (1, 0), 2: (-1, 1), 3: (1, 1), 4: (0, 2)})

    def DiamondGraph(self):
        """The diamond: K_4 minus an edge.

        EXAMPLES::

            sage: graphs.DiamondGraph().size()
            5
        """
        return self._make("Diamond Graph", 4, [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3)],
                          {0: (0, 1), 1: (-1, 0), 2: (1, 0), 3: (0, -1)})

    def GridGraph(self, dims):
        """The grid graph with the given dimensions.

        EXAMPLES::

            sage: graphs.GridGraph([2, 3]).vertices(sort=True)
            [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2)]
        """
        import itertools
        dims = [int(d) for d in dims]
        if any(d < 1 for d in dims):
            raise ValueError("all dimensions must be positive integers")
        if len(dims) < 2:
            # (no dimension, no vertex; and one dimension's vertices are numbers)
            n = dims[0] if dims else 0
            return self._make("Grid Graph for %s" % dims, n, [(i, i + 1) for i in range(n - 1)], {i: (i, 0) for i in range(n)} if dims else None)
        verts = list(itertools.product(*[range(d) for d in dims]))
        vs = set(verts)
        edges = []
        for v in verts:
            for k in range(len(dims)):
                w = tuple(v[i] + (1 if i == k else 0) for i in range(len(dims)))
                if w in vs:
                    edges.append((v, w))
        # (in the plane, rows downwards)
        return self._make("Grid Graph for %s" % dims, verts, edges, {(i, j): (j, -i) for i, j in verts} if len(dims) == 2 else None)

    def Grid2dGraph(self, m, n):
        """The m x n grid.

        EXAMPLES::

            sage: graphs.Grid2dGraph(2, 2).size()
            4
        """
        if m < 1 or n < 1:
            raise ValueError("parameters p and q must be positive integers")
        G = self.GridGraph([m, n])
        G._name = "2D Grid Graph for [%d, %d]" % (m, n)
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
        if n < 0:
            raise ValueError("The number of nodes must be positive or null.")
        if not 0 <= p <= 1:
            raise ValueError("The probability p must be in [0..1].")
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
        if vertices not in ("strings", "integers"):
            raise ValueError("unknown type for vertices")
        n = int(n)
        if n < 0:
            raise ValueError("n = %d must be nonnegative" % n)
        # (k: a number of letters, or the letters)
        alpha = [str(i) for i in range(k)] if isinstance(k, int) else [str(a) for a in k]
        m = len(alpha)
        if n == 0 and m > 1:
            # (one vertex, the empty word, with a loop for each letter)
            raise NotImplementedError("DeBruijn(k, 0) has k loops at one vertex: multigraphs are not supported yet")
        D = DiGraph(name="De Bruijn digraph (k=%s, n=%s)" % (k, n), loops=True)
        if vertices == "integers":
            q = m ** n if m or n else 0
            D.add_vertices(range(q))
            for v in range(q):
                for a in range(m):
                    D.add_edge(v, (v * m + a) % q)
            return D
        def word(w):
            # (with commas if a letter in it has not one character, else 1,11 and 11,1 were the same word)
            return ("" if all(len(a) == 1 for a in w) else ",").join(w)
        words = list(itertools.product(alpha, repeat=n)) if m or n else []
        for w in words:
            D.add_vertex(word(w))
        for w in words:
            for a in alpha:
                D.add_edge(word(w), word((w + (a,))[1:]), a)
        return D

    def Circuit(self, n):
        """The directed cycle.

        EXAMPLES::

            sage: digraphs.Circuit(3).edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 0)]
        """
        n = int(n)
        if n < 0:
            raise ValueError("the number of vertices cannot be strictly negative")
        D = DiGraph(name="Circuit", loops=n == 1)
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
