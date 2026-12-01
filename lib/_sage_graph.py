"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), graphs.CycleGraph(5), ...; vertices, edges with
labels, degrees, adjacency and Laplacian matrices, distances, connected
components, printed as Sage prints them.  Graphs (with loops, edge
labels and multiple edges)."""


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
        # at most (daybreak2's HARD-658-1)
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


def _parallel_labels(values):
    # Unlabelled copies come first, then labelled edges from newest to oldest.
    for label in values:
        if label is None:
            yield label
    for label in reversed(values):
        if label is not None:
            yield label


def _symmetric(matrix):
    return all(matrix[i, j] == matrix[j, i] for i in range(matrix.nrows()) for j in range(i))


def _graph_memory(need, what):
    from _capacity import heap_figure
    from _memguard import memory_guard
    allowance = heap_figure() // 4
    if need > allowance:
        raise memory_guard(what, need, allowance, "one graph")


_MISSING = object()


def _prune_undirected_path_detours(weights, source, target, candidates):
    # In DFS order, a subtree that cannot reach above its parent is
    # attached to the graph only at that parent. Keep it if it has the target.
    order, low = {source: 0}, {source: 0}
    kept = [source]
    stack = [(source, iter(weights[source]), 0)]
    while stack:
        x, neighbors, start = stack[-1]
        y = next(neighbors, _MISSING)
        if y is _MISSING:
            stack.pop()
            if stack:
                parent = stack[-1][0]
                low[parent] = min(low[parent], low[x])
                if low[x] >= order[parent] and order.get(target, -1) < order[x]:
                    for z in kept[start:]:
                        candidates.remove(z)
                    del kept[start:]
        elif y in candidates:
            if y in order:
                low[x] = min(low[x], order[y])
            else:
                low[y] = order[y] = len(order)
                stack.append((y, iter(weights[y]), len(kept)))
                kept.append(y)


class GenericGraph:
    """Common code of Graph and DiGraph.

    EXAMPLES::

        sage: isinstance(graphs.CycleGraph(3), Graph), isinstance(digraphs.Circuit(3), DiGraph)
        (True, True)
    """

    _directed = False

    def __init__(self, data=None, name=None, loops=None, multiedges=None, weighted=None, format=None,
                 pos=None, immutable=False, **kwds):
        self._adj = {}      # vertex -> {out-neighbour: list of edge labels}
        self._in = {}       # in-neighbours share the same lists as _adj
        self._name = "" if name is None else str(name)
        self._weighted = bool(weighted)
        self._loops = bool(loops)
        self._multi = bool(multiedges)
        self._immutable = False
        self._float_vertices = set()
        self._pos = None if pos is None else dict(pos)
        self._load(data, format, loops, multiedges, weighted)
        self._immutable = bool(immutable or kwds.get("data_structure") == "static_sparse")

    def _load(self, data, fmt, loops, multiedges, weighted):
        if fmt is None:
            if data is None:
                return
            if isinstance(data, GenericGraph):
                fmt = "graph"
            elif isinstance(data, int):
                fmt = "int"
            elif isinstance(data, dict):
                fmt = "dict_of_dicts" if isinstance(next(iter(data.values()), []), dict) else "dict_of_lists"
            elif isinstance(data, (list, tuple)):
                fmt = "rule" if len(data) == 2 and callable(data[1]) else "list_of_edges"
            elif isinstance(data, str):
                if self._directed:
                    fmt = "dig6"
                else:
                    fmt = "sparse6" if data.startswith((":", ">>sparse6<<")) else "graph6"
            elif hasattr(data, "nrows") and hasattr(data, "ncols"):
                square = data.nrows() == data.ncols()
                fmt = "adjacency_matrix" if square and (self._directed or _symmetric(data)) else "incidence_matrix"
            else:
                raise ValueError("This input cannot be turned into a graph")
        if fmt == "graph" and isinstance(data, GenericGraph):
            self._weighted = data._weighted if weighted is None else bool(weighted)
            self._loops = data._loops if loops is None else bool(loops)
            self._multi = data._multi if multiedges is None else bool(multiedges)
            self.add_vertices(data)
            for u, v, label in data.edges(sort=False):
                if u == v and not self._loops and not self._directed:
                    continue
                self.add_edge(u, v, label)
                if self._directed and not data._directed and u != v:
                    self.add_edge(v, u, label)
            if not self._name:
                self._name = data._name
            if self._pos is None:
                self.set_pos(data._pos)
        elif fmt == "int":
            if data < 0:
                raise ValueError("The number of vertices cannot be strictly negative!")
            self.add_vertices(range(data))
        elif fmt in ("dict_of_lists", "dict_of_dicts"):
            self._load_dict(data, fmt, loops, multiedges)
        elif fmt in ("list_of_edges", "vertices_and_edges"):
            if fmt == "vertices_and_edges":
                vertices, data = data
                self.add_vertices(vertices)
            for edge in data:
                self._add_edge_from_endpoints(*_edge_spec(edge, False))
        elif fmt == "rule":
            vertices, rule = data
            self.add_vertices(vertices)
            vs = list(self)
            for i, u in enumerate(vs):
                for j in range(0 if self._directed else i, len(vs)):
                    v = vs[j]
                    if (loops is not False or u != v) and rule(u, v):
                        if u == v and loops is None:
                            self._loops = True
                        self.add_edge(u, v)
        elif fmt in ("adjacency_matrix", "weighted_adjacency_matrix", "incidence_matrix", "seidel_adjacency_matrix"):
            self._load_matrix(data, fmt, loops, multiedges, weighted)
        elif fmt in ("graph6", "sparse6", "dig6"):
            self._load_graph6(data, fmt, loops, multiedges)
        else:
            raise ValueError("Unknown input format %r" % fmt)

    def _load_dict(self, data, fmt, loops, multiedges):
        self.add_vertices(data)
        if fmt == "dict_of_dicts":
            if any(not isinstance(row, dict) for row in data.values()):
                raise ValueError("input dict must be a consistent format")
            if multiedges is None:
                self._multi = any(data.values()) and all(isinstance(labels, list)
                    for row in data.values() for labels in row.values())
        # Read each row once: a row may be an iterator. Populate the vertex
        # set before assigning fresh names to unspecified edge endpoints.
        rows = {}
        for u, row in data.items():
            counts = {}
            for v in row:
                counts[v] = counts.get(v, 0) + 1
            for v in counts:
                if not self._has(v):
                    self.add_vertex(v)
            rows[u] = counts
        seen = set()
        for u, counts in rows.items():
            row = data[u]
            for v, count in counts.items():
                if u == v and loops is None:
                    self._loops = True
                if fmt == "dict_of_dicts":
                    labels = row[v]
                    if self._multi:
                        if not isinstance(labels, list):
                            raise ValueError("dict of dicts for multigraph must be in the format {v: {u: list}}")
                    else:
                        labels = [labels]
                else:
                    if count > 1:
                        if multiedges is False:
                            raise ValueError("non-multigraph got several edges %r" % ((u, v),))
                        self._multi = True
                    labels = [None] * count
                if not self._directed and v in seen and (self._multi or fmt == "dict_of_lists") and self.has_edge(u, v):
                    continue
                for label in labels:
                    self._add_edge_from_endpoints(u, v, label)
            seen.add(u)

    def _load_matrix(self, matrix, fmt, loops, multiedges, weighted):
        if fmt == "weighted_adjacency_matrix" and weighted is False:
            raise ValueError("Format was weighted_adjacency_matrix but weighted was False.")
        n, m = matrix.nrows(), matrix.ncols()
        self.add_vertices(range(n))
        if fmt == "incidence_matrix":
            oriented = self._directed or any(x < 0 for x in matrix.list())
            for j in range(m):
                entries = [(i, matrix[i, j]) for i in range(n) if matrix[i, j]]
                if not entries and self._directed:
                    continue
                if len(entries) == 1 and not oriented and entries[0][1] == 2:
                    u = v = entries[0][0]
                elif len(entries) == 2:
                    (u, a), (v, b) = entries
                    if oriented and (a, b) == (1, -1):
                        u, v, a, b = v, u, b, a
                    if (a, b) != ((-1, 1) if oriented else (1, 1)):
                        raise ValueError("invalid incidence matrix column %s" % j)
                else:
                    raise ValueError("invalid incidence matrix column %s" % j)
                if u == v and loops is None:
                    self._loops = True
                if self.has_edge(u, v) and multiedges is None:
                    self._multi = True
                self.add_edge(u, v)
            return
        if fmt == "seidel_adjacency_matrix":
            if self._directed or n != m or not _symmetric(matrix):
                raise ValueError("expected a symmetric Seidel adjacency matrix")
            for i in range(n):
                if matrix[i, i]:
                    raise ValueError("expected zero Seidel diagonal")
                for j in range(i + 1, n):
                    x = matrix[i, j]
                    if x == -1:
                        self.add_edge(i, j)
                    elif x not in (0, 1):
                        raise ValueError("invalid Seidel entry")
            return
        try:
            is_count = all(int(x) >= 0 and x == int(x) for x in matrix.list())
        except (TypeError, ValueError, OverflowError):
            is_count = False
        self._weighted = fmt == "weighted_adjacency_matrix" or bool(weighted) or not is_count
        if not is_count and weighted is False:
            raise ValueError("expected nonnegative integer adjacency entries")
        total = 0
        for i in range(n):
            for j in range(0 if self._directed else i, m):
                x = matrix[i, j]
                if not x:
                    continue
                if i == j and loops is None:
                    self._loops = True
                if self._weighted:
                    self.add_edge(i, j, x)
                else:
                    count = int(x)
                    if count > 1:
                        if multiedges is False:
                            self.add_edge(i, j)
                            continue
                        self._multi = True
                        total += count
                        _graph_memory(total * 16, "Adjacency matrix edge labels")
                    self.add_edge(i, j)
                    if count > 1:
                        self._adj[i][j].extend([None] * (count - 1))

    def _load_graph6(self, data, fmt, loops, multiedges):
        # The graph6 bit order is the strict upper triangle, column by column.
        header = ">>%s<<" % fmt
        data = data.strip()
        if data.startswith(header):
            data = data[len(header):]
        if fmt == "sparse6":
            data = data[1:]
        if self._directed != (fmt == "dig6"):
            raise ValueError("encoding does not match graph direction")
        codes = [ord(c) - 63 for c in data]
        if not codes or any(c < 0 or c > 63 for c in codes):
            raise ValueError("invalid graph encoding")
        n, start = codes[0], 1
        if n == 63:
            start = 8 if codes[1:2] == [63] else 4
            if len(codes) < start:
                raise ValueError("truncated graph order")
            n = 0
            for c in codes[2 if start == 8 else 1:start]:
                n = (n << 6) + c
        if fmt == "sparse6":
            self._loops = loops is not False
            self._multi = multiedges is not False
            _graph_memory(n * 256, "Sparse graph vertices")
            self.add_vertices(range(n))
            # Sparse6 stores (advance, endpoint) records, padded to six bits.
            width = max(1, (n - 1).bit_length())
            end = 6 * len(codes)
            bit, v = 6 * start, 0
            while bit + width < end:
                v += (codes[bit // 6] >> (5 - bit % 6)) & 1
                bit += 1
                u = 0
                for _ in range(width):
                    u = (u << 1) | ((codes[bit // 6] >> (5 - bit % 6)) & 1)
                    bit += 1
                if max(u, v) >= n:
                    break
                if u > v:
                    v = u
                else:
                    self.add_edge(u, v)
            return
        bits = n * n if self._directed else n * (n - 1) // 2
        if len(codes) - start != (bits + 5) // 6:
            raise ValueError("incorrect graph encoding length")
        self.add_vertices(range(n))
        bit = 0
        for j in range(n):
            for i in range(n if self._directed else j):
                if codes[start + bit // 6] & (32 >> (bit % 6)):
                    if self._directed:
                        self.add_edge(j, i)
                    else:
                        self.add_edge(i, j)
                bit += 1

    def allows_loops(self):
        """Whether loops are permitted.

        EXAMPLES::

            sage: Graph(loops=True).allows_loops()
            True
        """
        return self._loops

    def allows_multiple_edges(self):
        """Whether parallel edges are permitted.

        EXAMPLES::

            sage: Graph({0: [1, 1]}).allows_multiple_edges()
            True
        """
        return self._multi

    def weighted(self):
        """Whether the edge labels serve as weights.

        EXAMPLES::

            sage: Graph(weighted=True).weighted()
            True
        """
        return self._weighted

    def is_immutable(self):
        """Whether the graph structure is frozen.

        EXAMPLES::

            sage: Graph(immutable=True).is_immutable()
            True
        """
        return self._immutable

    def _check_mutable(self):
        if self._immutable:
            raise TypeError("this graph is immutable and so cannot be changed")

    # ---- construction
    def add_vertex(self, v=None):
        """Add a vertex.

        EXAMPLES::

            sage: G = Graph(); G.add_vertex(3); G.vertices(sort=True)
            [3]
        """
        self._check_mutable()
        new = v is None
        if new:
            v = 0
            while v in self._adj:
                v += 1
        if isinstance(v, float):
            if v >= 0 and v in self._adj and v not in self._float_vertices and any(
                    isinstance(w, int) and w == v for w in self._adj):
                raise NotImplementedError("equal integer and floating-point vertex labels")
            self._float_vertices.add(v)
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
        self._check_mutable()
        for v in vs:
            self.add_vertex(v)

    def add_edge(self, u, v=_MISSING, label=None):
        """Add an edge (u, v) with an optional label.

        EXAMPLES::

            sage: G = Graph(); G.add_edge(1, 2); G.edges(sort=True)
            [(1, 2, None)]
        """
        self._check_mutable()
        if v is _MISSING or v is None:
            if label is None and v is _MISSING:
                u, v, label = _edge_spec(u, True)
            else:
                try:
                    size = len(u)
                except TypeError:
                    size = 0
                if size == 3 and label is None:
                    u, v, label = u
                elif size == 2:
                    u, v = u
                else:
                    v = None
        if u is None:
            u = self.add_vertex()
        if v is None:
            v = self.add_vertex()
        if u == v and not self._loops:
            raise ValueError("cannot add edge from %s to %s in graph without loops" % (u, v))
        self.add_vertex(u)
        self.add_vertex(v)
        if self._multi and v in self._adj[u]:
            self._adj[u][v].append(label)
        else:
            labels = [label]
            self._adj[u][v] = labels
            (self._in if self._directed else self._adj)[v][u] = labels

    def _add_edge_from_endpoints(self, u, v, label=None):
        if v is None and label is None:
            try:
                triple = len(u) == 3
            except TypeError:
                triple = False
            if triple:
                # u is already a vertex. Pack the whole edge to keep it intact.
                self.add_edge((u, v, label))
                return
        self.add_edge(u, v, label)

    def add_edges(self, edges):
        """Add several edges.

        EXAMPLES::

            sage: G = Graph(); G.add_edges([(1, 2), (2, 3)]); G.size()
            2
        """
        self._check_mutable()
        for e in edges:
            self._add_edge_from_endpoints(*e) if isinstance(e, tuple) and len(e) in (2, 3) else self.add_edge(e)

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
        self._check_mutable()
        if v is None:
            u, v, label = _edge_spec(u, True)
        nbrs = self._adj.get(u, {})
        if v not in nbrs:
            return
        labels = nbrs[v]
        if label is None:
            index = next((i for i, value in enumerate(labels) if value is None), -1)
            labels.pop(index)
        else:
            for i in reversed(range(len(labels))):
                if labels[i] == label:
                    labels.pop(i)
                    break
        if labels:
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
        self._check_mutable()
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
        self._check_mutable()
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
        self._check_mutable()
        if not self._has(v):
            raise ValueError("vertex (%s) not in the graph" % (v,))
        for w in list(self._adj[v]):
            (self._in if self._directed else self._adj)[w].pop(v, None)
        for u in list(self._in.get(v, {})):
            self._adj[u].pop(v, None)
        self._float_vertices.discard(v)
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

    def vertices(self, sort=True, key=None, degree=None, vertex_property=None):
        """The vertices (sorted by default).

        EXAMPLES::

            sage: graphs.CycleGraph(4).vertices(sort=True)
            [0, 1, 2, 3]
        """
        vs = list(self._adj)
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

    def edges(self, vertices=None, labels=True, sort=True, key=None, sort_vertices=True):
        """The edges (u, v, label), sorted by default.

        EXAMPLES::

            sage: graphs.CycleGraph(4).edges(sort=True)
            [(0, 1, None), (0, 3, None), (1, 2, None), (2, 3, None)]
            sage: graphs.CycleGraph(4).edges(sort=True, labels=False)
            [(0, 1), (0, 3), (1, 2), (2, 3)]
        """
        selected = None
        if vertices is not None:
            if self._has(vertices):
                selected = {vertices}
            else:
                selected = set(vertices)
        out, seen = [], set()
        for u, row in self._adj.items():
            for v, values in row.items():
                if not self._directed and v in seen:
                    continue
                if selected is not None and u not in selected and (self._directed or v not in selected):
                    continue
                a, b = u, v
                if not self._directed and sort_vertices:
                    a, b = _sorted((u, v))
                for label in (_parallel_labels(values) if self._multi else values):
                    out.append((a, b, label) if labels else (a, b))
            seen.add(u)
        if sort:
            if key is not None:
                out.sort(key=key)
            else:
                out = _sorted(out)
        return out

    edge_iterator = edges

    def size(self):
        """The number of edges.

        EXAMPLES::

            sage: graphs.PetersenGraph().size()
            15
        """
        arcs = sum(len(labels) for row in self._adj.values() for labels in row.values())
        if not self._directed:
            loops = sum(len(row.get(v, ())) for v, row in self._adj.items())
            arcs = (arcs + loops) // 2
        return _sa().Integer(arcs)

    num_edges = n_edges = size

    def has_edge(self, u, v=None, label=None):
        """Whether (u, v) is an edge.

        EXAMPLES::

            sage: graphs.CycleGraph(4).has_edge(0, 1), graphs.CycleGraph(4).has_edge(0, 2)
            (True, False)
        """
        if v is None and label is None:
            u, v, label = _edge_spec(u, True)
        values = self._adj.get(u, {}).get(v, [])
        return bool(values) and (label is None or any(x == label for x in values))

    def edge_label(self, u, v):
        """The label of the edge (u, v).

        EXAMPLES::

            sage: DiGraph({0: {1: 'a'}}).edge_label(0, 1)
            'a'
        """
        values = self._adj[u][v]
        return list(_parallel_labels(values)) if self._multi else values[0]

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
        if self._multi:
            return self.edges(vertices=vs, labels=labels, sort=sort)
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
            d = sum(map(len, self._adj[v].values())) + (sum(map(len, self._in[v].values())) if self._directed else 0)
            if not self._directed and v in self._adj[v]:
                d += len(self._adj[v][v])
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
        vs = self.vertices(sort=True) if vertices is None else list(vertices)
        if vertices is not None and (len(vs) != len(self) or set(vs) != set(self)):
            raise ValueError("parameter 'vertices' must be a permutation of the vertices")
        idx = {v: i for i, v in enumerate(vs)}
        n = len(vs)
        _sq_shape(n)
        rows = [[0] * n for _ in range(n)]
        for u in vs:
            for v in self._adj[u]:
                rows[idx[u]][idx[v]] = len(self._adj[u][v])
        return _sa().matrix(_sa().ZZ, rows)

    am = adjacency_matrix

    def weighted_adjacency_matrix(self, sparse=None, vertices=None, default_weight=None):
        """The adjacency matrix with the edge labels as entries.

        EXAMPLES::

            sage: DiGraph({0: {1: 2}, 1: {2: 1}, 2: {}}).weighted_adjacency_matrix()
            [0 2 0]
            [0 0 1]
            [0 0 0]
        """
        if self._multi and any(len(values) > 1 for row in self._adj.values() for values in row.values()):
            raise NotImplementedError("don't know how to represent weights for a multigraph")
        vs = self.vertices(sort=True) if vertices is None else list(vertices)
        if vertices is not None and (len(vs) != len(self) or set(vs) != set(self)):
            raise ValueError("parameter 'vertices' must be a permutation of the vertices")
        idx = {v: i for i, v in enumerate(vs)}
        n = len(vs)
        _sq_shape(n)
        rows = [[0] * n for _ in range(n)]
        for u in vs:
            for v, values in self._adj[u].items():
                if default_weight is None and any(label is None for label in values):
                    raise ValueError("cannot find the weight of %r. Consider setting parameter 'default_weight'" % ((u, v, None),))
                rows[idx[u]][idx[v]] = sum(default_weight if label is None else label for label in values)
        return _sa().matrix(rows)

    def laplacian_matrix(self, weighted=None, vertices=None, **kwds):
        """D - A, using incoming degrees by default.

        EXAMPLES::

            sage: graphs.CycleGraph(4).laplacian_matrix()
            [ 2 -1  0 -1]
            [-1  2 -1  0]
            [ 0 -1  2 -1]
            [-1  0 -1  2]
        """
        # The second positional argument in Sage selects the degree direction.
        # Continue accepting a vertex ordering in that position as well.
        # (indegree is read from **kwds, which has always received it: a named
        # parameter would rebind an existing keyword call)
        indegree = kwds.pop("indegree", True)
        if isinstance(vertices, bool):
            indegree, vertices = vertices, None
        if weighted is None:
            weighted = self._weighted
        A = self.weighted_adjacency_matrix(vertices=vertices) if weighted else self.adjacency_matrix(vertices=vertices)
        n = A.nrows()
        degrees = [sum(A[k, i] if indegree else A[i, k] for k in range(n)) for i in range(n)]
        rows = [[(degrees[i] if i == j else 0) - A[i, j] for j in range(n)] for i in range(n)]
        return _sa().matrix(A.base_ring(), rows)

    kirchhoff_matrix = laplacian_matrix

    def to_dictionary(self, edge_labels=False, multiple_edges=False):
        """{vertex: neighbours} (or {vertex: {neighbour: label}}).

        EXAMPLES::

            sage: graphs.CycleGraph(4).to_dictionary()
            {0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2]}
        """
        out = {}
        for v in self.vertices(sort=True):
            row = {} if edge_labels else []
            for w in _sorted(self._adj[v]):
                labels = self._adj[v][w]
                if multiple_edges:
                    labels = list(_parallel_labels(labels))
                    if not self._directed and w == v:
                        labels = labels + labels
                if edge_labels:
                    if multiple_edges:
                        row[w] = labels
                    else:
                        row[w] = next((value for value in labels if value is not None), None)
                else:
                    row.extend([w] * (len(labels) if multiple_edges else 1))
            out[v] = row
        return out

    def _path_weights(self, weight_function, check_weight, exact):
        from _sage_ff import FiniteFieldElement, IntegerMod
        weights = {v: {} for v in self}
        modular = set()
        for u, v, label in self.edges(sort=False):
            edge = (u, v, label)
            try:
                value = weight_function(edge) if weight_function is not None else (1 if label is None else label)
                if isinstance(value, (str, bytes)):
                    raise TypeError("expected a real weight")
                w = value if isinstance(value, int) else float(value)
            except (ValueError, TypeError, ArithmeticError):
                if check_weight:
                    raise ValueError("the weight function cannot find the weight of %r" % (edge,))
                raise
            if exact:
                if isinstance(value, (IntegerMod, FiniteFieldElement)):
                    raise TypeError("finite-ring weights do not define an ordered path sum")
                # Bellman-Ford cannot relax a NaN arc.
                if w != w:
                    continue
                w = value
            if v in weights[u]:
                old = weights[u][v]
                if old != old or old <= w:
                    continue
            weights[u][v] = w
            if not self._directed:
                weights[v][u] = w
            directions = [(u, v)] if self._directed else [(u, v), (v, u)]
            for arc in directions:
                if isinstance(value, (IntegerMod, FiniteFieldElement)):
                    modular.add(arc)
                else:
                    modular.discard(arc)
        return weights, modular

    def _paths(self, u, target, by_weight, algorithm, weight_function, check_weight, cutoff=None):
        weighted = by_weight or weight_function is not None
        if (algorithm is None and not weighted) or algorithm in ("BFS", "BFS_Bid"):
            if weighted:
                raise ValueError("the 'BFS' algorithm does not work on weighted graphs")
            prev, dist, queue = {u: None}, {u: 0}, [u]
            for x in queue:
                if x == target or cutoff is not None and dist[x] >= cutoff:
                    break
                for y in _sorted(self._adj[x]):
                    if y not in prev:
                        dist[y], prev[y] = dist[x] + 1, x
                        queue.append(y)
            return dist, prev, set()
        if algorithm not in (None, "Dijkstra_Boost", "Bellman-Ford_Boost", "Dijkstra_Bid"):
            raise ValueError("unknown shortest path algorithm %r" % algorithm)
        if weighted:
            weights, modular = self._path_weights(weight_function, check_weight, algorithm == "Bellman-Ford_Boost")
        else:
            weights = {v: {w: 1 for w in self._adj[v]} for v in self}
            modular = set()
        prev, dist = {u: None}, {u: 0}
        # Type validation covers all edges. Only reachable weights can affect a path.
        reachable = [u]
        seen = {u}
        has_negative = has_nan = False
        for x in reachable:
            for y, w in weights[x].items():
                has_negative = has_negative or w < 0
                has_nan = has_nan or w != w
                if y not in seen:
                    seen.add(y)
                    reachable.append(y)
        if target is not _MISSING and target not in seen and not has_negative:
            return dist, prev, modular
        if has_nan:
            if target is _MISSING:
                raise ValueError("NaN edge weights have no shortest-path ordering")
            # Only edges on a route from u to target can affect this query.
            # Stop at either endpoint, so an undirected spur beyond one of
            # them does not make an otherwise finite distance ambiguous.
            _graph_memory(len(seen) * 256, "Weighted path reachability")
            incoming = self._in if self._directed else self._adj
            backwards, towards_target = [target], {target}
            for y in backwards:
                if y == u:
                    continue
                for x in incoming[y]:
                    if x in seen and x not in towards_target:
                        towards_target.add(x)
                        backwards.append(x)
            del backwards
            if not self._directed and u in towards_target:
                _prune_undirected_path_detours(weights, u, target, towards_target)
            relevant, visited = [u], {u, target}
            for x in relevant:
                for y, w in weights[x].items():
                    if y == u or y == x or y not in towards_target:
                        continue
                    if w != w:
                        if x == u and y == target and not has_negative and not any(
                                z not in (u, target) and z in towards_target for z in weights[u]):
                            return {u: 0.0, target: w}, {u: None, target: u}, modular
                        raise ValueError("NaN edge weights have no shortest-path ordering")
                    if y not in visited:
                        visited.add(y)
                        relevant.append(y)
        if algorithm == "Bellman-Ford_Boost" or (algorithm is None and target is _MISSING and has_negative):
            # Bellman-Ford: improvement on the nth pass detects a reachable negative cycle.
            for step in range(len(self)):
                changed = False
                for x in reachable:
                    if x not in dist:
                        continue
                    for y, w in weights[x].items():
                        d = dist[x] + w
                        if d == d and (y not in dist or d < dist[y]):
                            dist[y], changed = d, True
                            # A -inf distance can stop improving on a cycle.
                            # The source still roots every reconstructed path.
                            if y != u:
                                prev[y] = x
                if not changed:
                    break
                if step + 1 == len(self):
                    raise ValueError("the graph contains a negative cycle")
        else:
            if has_negative:
                raise ValueError("the graph contains an edge with negative weight")
            import heapq
            heap, serial = [(0, 0, u)], 0
            while heap:
                d, _, x = heapq.heappop(heap)
                if d != dist[x]:
                    continue
                if x == target:
                    break
                for y, w in weights[x].items():
                    trial = d + w
                    if trial == trial and (y not in dist or trial < dist[y]):
                        dist[y], prev[y] = trial, x
                        serial += 1
                        heapq.heappush(heap, (trial, serial, y))
        return dist, prev, modular

    def _require_vertex(self, v):
        if not self._has(v):
            raise ValueError("vertex '%s' is not in the (di)graph" % (v,))

    @staticmethod
    def _path(prev, v, modular):
        if v not in prev:
            return []
        path = [v]
        for _ in prev:
            if prev[v] is None:
                break
            v = prev[v]
            path.append(v)
        else:
            raise ValueError("the graph contains a negative cycle")
        path.reverse()
        if len(path) > 2 and modular and any((x, y) in modular for x, y in zip(path, path[1:])):
            raise TypeError("cannot add a finite-ring weight to a floating-point path distance")
        return path

    def distance(self, u, v, by_weight=False, weight_function=None, check_weight=True):
        """The length of a shortest path from u to v (+Infinity if none).

        EXAMPLES::

            sage: graphs.CycleGraph(6).distance(0, 3)
            3
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).distance(0, 1, by_weight=True)
            2
        """
        return self.shortest_path_length(u, v, by_weight, weight_function=weight_function, check_weight=check_weight)

    def shortest_path_length(self, u, v, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        """The distance using the requested shortest-path algorithm.

        EXAMPLES::

            sage: DiGraph([(0, 1, -1)]).shortest_path_length(0, 1, by_weight=True, algorithm='Bellman-Ford_Boost')
            -1
        """
        self._require_vertex(u)
        self._require_vertex(v)
        if u == v:
            return 0
        dist, prev, modular = self._paths(u, v, by_weight, algorithm, weight_function, check_weight)
        if v not in dist:
            return _sa().infinity
        if modular:
            self._path(prev, v, modular)
        d = dist[v]
        if algorithm == "Bellman-Ford_Boost":
            return d
        if by_weight or weight_function is not None:
            d = float(d)
            return int(d) if d.is_integer() else d
        return int(d)

    def shortest_path(self, u, v, by_weight=False, algorithm=None, weight_function=None, check_weight=True):
        """A shortest path from u to v, as a list of vertices.

        EXAMPLES::

            sage: graphs.CycleGraph(6).shortest_path(0, 2)
            [0, 1, 2]
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).shortest_path(0, 1, by_weight=True)
            [0, 2, 1]
        """
        self._require_vertex(u)
        self._require_vertex(v)
        if u == v:
            return [u]
        _, prev, modular = self._paths(u, v, by_weight, algorithm, weight_function, check_weight)
        return self._path(prev, v, modular)

    def shortest_paths(self, u, by_weight=False, algorithm=None, weight_function=None, check_weight=True, cutoff=None):
        """Shortest paths starting at u, keyed by reachable vertex.

        EXAMPLES::

            sage: Graph(1).shortest_paths(0)
            {0: [0]}
        """
        if not self._has(u):
            raise LookupError("vertex (%s) is not a vertex of the graph" % (u,))
        _, prev, modular = self._paths(u, _MISSING, by_weight, algorithm, weight_function, check_weight, cutoff)
        # The predecessor tree is linear, but its list of paths can be quadratic.
        lengths = {u: 1}
        for v in prev:
            chain = []
            while v not in lengths:
                if len(chain) == len(prev):
                    raise ValueError("the graph contains a negative cycle")
                chain.append(v)
                v = prev[v]
            length = lengths[v]
            for child in reversed(chain):
                length += 1
                lengths[child] = length
        _graph_memory(sum(lengths.values()) * 8 + len(prev) * 128, "Single-source path lists")
        return {v: self._path(prev, v, modular) for v in prev}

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
        GenericGraph.__init__(H, self, immutable=self._immutable if immutable is None else immutable)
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
        self._check_mutable()
        if v not in self._adj.get(u, {}):
            if not self._directed and u in self._adj.get(v, {}):
                u, v = v, u
            else:
                raise ValueError("%r is not an edge" % ((u, v),))
        if len(self._adj[u][v]) != 1:
            raise RuntimeError("cannot set a single label on parallel edges")
        self._adj[u][v][0] = label

    def automorphism_group(self, *, order=False, return_group=True, orbits=False, edge_labels=False):
        """The permutation group preserving adjacency and edge multiplicities,
        and optionally edge labels.

        EXAMPLES::

            sage: graphs.CycleGraph(5).automorphism_group().order()
            10
        """
        group = _GraphAutomorphisms(self, edge_labels)
        result = [group] if return_group else []
        if order:
            result.append(group.order())
        if orbits:
            result.append([list(orbit) for orbit in group.orbits()])
        return result[0] if len(result) == 1 else tuple(result)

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
        if not isinstance(o, GenericGraph) or (self._directed, self._weighted, self._loops, self._multi) != (
                o._directed, o._weighted, o._loops, o._multi) or self._adj.keys() != o._adj.keys():
            return False
        for u, row in self._adj.items():
            if row.keys() != o._adj[u].keys():
                return False
            for v, values in row.items():
                other = o._adj[u][v]
                if len(values) != len(other):
                    return False
                if self._weighted:
                    remaining = list(other)
                    for label in values:
                        if label not in remaining:
                            return False
                        remaining.remove(label)
        return True

    def __hash__(self):
        return hash((self._directed, len(self._adj)))

    def relabel(self, perm=None, inplace=True):
        """Relabel the vertices 0..n-1 (or by a dict).

        EXAMPLES::

            sage: G = graphs.GridGraph([2, 2]); G.relabel(); G.vertices(sort=True)
            [0, 1, 2, 3]
        """
        if inplace:
            self._check_mutable()
        vs = self.vertices(sort=True)
        if perm is None:
            perm = {v: i for i, v in enumerate(vs)}
        elif not isinstance(perm, dict):
            perm = dict(zip(vs, perm))
        H = type(self)(loops=self._loops, multiedges=self._multi, weighted=self._weighted, name=self._name)
        for v in vs:
            H.add_vertex(perm[v])
        for u, v, l in self.edges(sort=False):
            H.add_edge(perm[u], perm[v], l)
        if inplace:
            self._adj, self._in, self._float_vertices = H._adj, H._in, H._float_vertices
            return None
        return H


class _GraphAutomorphisms:
    """A permutation group acting on the original graph vertices.

    The backend computes with permutations of 1..n. Store the bijection
    with the vertex set so that generators act on the user's labels.
    """

    def __init__(self, graph, edge_labels):
        from sage_permgroup import PermutationGroup
        self.vertices = tuple(graph.vertices(sort=False))
        self.index = {v: i for i, v in enumerate(self.vertices, 1)}
        generators = []
        fixed = {}
        # Orbit-stabilizer: one transporter per nontrivial orbit point at
        # each level, together with the point stabilizer, generates the group.
        for i, u in enumerate(self.vertices):
            for j in range(i + 1, len(self.vertices)):
                fixed[u] = self.vertices[j]
                mapping = _isomorphism(graph, graph, edge_labels, fixed)
                if mapping is not None:
                    _graph_memory((len(generators) + 1) * len(self.vertices) * 32, "Graph automorphism generators")
                    generators.append([self.index[mapping[v]] for v in self.vertices])
            fixed[u] = u
        self.group = PermutationGroup(generators, domain=range(1, len(self.vertices) + 1))

    def order(self):
        return self.group.order()

    cardinality = order

    def degree(self):
        return self.group.degree()

    def domain(self):
        return _sa().Set(self.vertices)

    def orbits(self):
        return tuple(tuple(self.vertices[i - 1] for i in orbit) for orbit in self.group.orbits())

    def gens(self):
        return tuple(_VertexPermutation(self, g) for g in self.group.gens())

    def __iter__(self):
        return (_VertexPermutation(self, g) for g in self.group)

    def __repr__(self):
        return "Permutation Group with generators [%s]" % ", ".join(map(str, self.gens()))


class _VertexPermutation:
    """A permutation transported from the indexed group to graph vertices."""

    def __init__(self, parent, permutation):
        self._parent = parent
        self._permutation = permutation

    def __call__(self, v):
        return self._parent.vertices[self._permutation(self._parent.index[v]) - 1]

    def __mul__(self, other):
        if not isinstance(other, _VertexPermutation) or self._parent is not other._parent:
            return NotImplemented
        return _VertexPermutation(self._parent, self._permutation * other._permutation)

    def __invert__(self):
        return _VertexPermutation(self._parent, ~self._permutation)

    def __eq__(self, other):
        return isinstance(other, _VertexPermutation) and self._parent is other._parent and self._permutation == other._permutation

    def __hash__(self):
        return hash((id(self._parent), self._permutation))

    def __repr__(self):
        vertices = self._parent.vertices
        return "".join("(" + ",".join(str(vertices[i - 1]) for i in cycle) + ")"
                       for cycle in self._permutation.cycle_tuples()) or "()"


_NO_EDGE = object()  # "no such edge" (never equal to a user's label)


def _isomorphism(G, H, labels, fixed=None):
    """An isomorphism G -> H (a dict) or None: colour refinement, then
    backtracking."""
    if G._directed != H._directed:
        return None
    VG, VH = G.vertices(sort=False), H.vertices(sort=False)
    if len(VG) != len(VH):
        return None
    size = G.size()
    if size != H.size():
        return None

    if labels:
        _graph_memory(int(size) * 256, "Graph isomorphism labels")
    hashed, unhashable = {}, []

    def label_id(label, nan_namespace):
        # The JS runtime uses one dictionary key for all float NaNs.
        # Keep those keys graph-local while preserving self-comparisons.
        if type(label) is float and label != label:
            label = (nan_namespace, label)
        try:
            color = hashed.get(label)
        except TypeError:
            hashable = False
            for other, color in hashed.items():
                if other == label:
                    return color
        else:
            if color is not None:
                return color
            hashable = True
        for other, color in unhashable:
            if other == label:
                return color
        color = len(hashed) + len(unhashable)
        if hashable:
            hashed[label] = color
        else:
            unhashable.append((label, color))
        return color

    def adj(X, nan_namespace):
        out = {u: {v: (tuple(sorted(label_id(label, nan_namespace) for label in ls)) if labels else len(ls))
                   for v, ls in row.items()} for u, row in X._adj.items()}
        inn = {v: {} for v in out}
        for u, row in out.items():
            for v, value in row.items():
                inn[v][u] = value
        return out, inn

    nan_namespace = object()
    oG, iG = adj(G, nan_namespace)
    oH, iH = adj(H, nan_namespace if G is H else object())

    # refine both in lockstep, with a shared palette
    cg = {v: 0 for v in VG}
    ch = {v: 0 for v in VH}
    if fixed:
        for color, (v, w) in enumerate(fixed.items(), 1):
            cg[v] = ch[w] = color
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

    def clique_number(self):
        """Size of a largest clique, by branching on the next adjacent vertex.

        EXAMPLES::

            sage: graphs.CycleGraph(5).clique_number()
            2
        """
        if self._loops or self._multi:
            raise ValueError("clique_number requires a simple graph")
        best = 0

        def extend(size, candidates):
            nonlocal best
            best = max(best, size)
            while size + len(candidates) > best:
                v = candidates.pop()
                extend(size + 1, [w for w in candidates if w in self._adj[v]])

        extend(0, sorted(self, key=lambda v: len(self._adj[v])))
        return _sa().Integer(best)

    def chromatic_number(self):
        """Least number of colors in a proper vertex coloring.

        EXAMPLES::

            sage: graphs.CycleGraph(5).chromatic_number()
            3
        """
        if self._loops:
            raise ValueError("chromatic_number requires a graph without loops")
        _graph_memory(len(self) * 256, "Graph coloring search")
        vs = sorted(self, key=lambda v: -len(self._adj[v]))
        if not vs:
            return _sa().Integer(0)

        def color(k):
            colors = {}
            # Each frame stores the colors used by the prefix and the next
            # choice to try for this vertex when a later vertex backtracks.
            stack = [(0, 0)]
            while stack:
                i = len(stack) - 1
                if i == len(vs):
                    return True
                v = vs[i]
                used, start = stack[-1]
                forbidden = {colors[w] for w in self._adj[v] if w in colors}
                for c in range(start, min(used + 1, k)):
                    if c not in forbidden:
                        colors[v] = c
                        stack[-1] = (used, c + 1)
                        stack.append((max(used, c + 1), 0))
                        break
                else:
                    colors.pop(v, None)
                    stack.pop()
            return False

        for k in range(1, len(vs)):
            if color(k):
                return _sa().Integer(k)
        return _sa().Integer(len(vs))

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
        if self._multi:
            raise NotImplementedError("multigraph minimum outdegree orientation")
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
        return DiGraph(self)

    def to_undirected(self):
        return self.copy()

    def is_tree(self):
        """Whether the graph is a tree.

        EXAMPLES::

            sage: graphs.PathGraph(4).is_tree(), graphs.CycleGraph(4).is_tree()
            (True, False)
        """
        return self.is_connected() and self.size() == self.order() - 1

    def spanning_trees_count(self):
        """The number of spanning trees (Kirchhoff's theorem).

        EXAMPLES::

            sage: graphs.CompleteGraph(5).spanning_trees_count()
            125
        """
        L = self.laplacian_matrix()
        n = L.nrows()
        if n <= 1:
            return _sa().Integer(1)
        return _sa().Integer(_sa().matrix(_sa().ZZ, [[L[i, j] for j in range(1, n)] for i in range(1, n)]).det())

    def tutte_polynomial(self):
        """The Tutte polynomial (deletion-contraction).

        EXAMPLES::

            sage: graphs.CycleGraph(3).tutte_polynomial()
            x^2 + x + y
        """
        return _tutte(self.vertices(sort=True), [(u, v) for u, v, _ in self.edges(sort=True)])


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
                return {v: _sa().Integer(sum(map(len, self._adj[v].values()))) for v in vs}
            return [_sa().Integer(sum(map(len, self._adj[v].values()))) for v in vs]
        if self._has(vertices):
            return _sa().Integer(sum(map(len, self._adj[vertices].values())))
        return [_sa().Integer(sum(map(len, self._adj[v].values()))) for v in vertices]

    def in_degree(self, vertices=None, labels=False):
        """The in-degree of v, or the list of in-degrees.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).in_degree(2)
            2
        """
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: _sa().Integer(sum(map(len, self._in[v].values()))) for v in vs}
            return [_sa().Integer(sum(map(len, self._in[v].values()))) for v in vs]
        if self._has(vertices):
            return _sa().Integer(sum(map(len, self._in[vertices].values())))
        return [_sa().Integer(sum(map(len, self._in[v].values()))) for v in vertices]

    def to_undirected(self):
        """The underlying graph.

        EXAMPLES::

            sage: DiGraph({0: [1], 1: [0, 2]}).to_undirected().size()
            2
        """
        G = Graph(name=self._name, loops=self._loops, multiedges=self._multi, weighted=self._weighted)
        for v in self.vertices(sort=False):
            G.add_vertex(v)
        for u, v, l in self.edges(sort=False):
            G.add_edge(u, v, l)
        return G

    def to_directed(self):
        return self.copy()

    def reverse(self):
        """The digraph with every edge reversed.

        EXAMPLES::

            sage: DiGraph({0: [1]}).reverse().edges(sort=True)
            [(1, 0, None)]
        """
        D = DiGraph(name=self._name, loops=self._loops, multiedges=self._multi, weighted=self._weighted)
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
        m = n - 1
        return self._make("Wheel graph", n, [(0, i) for i in range(1, n)] + [(1 + i, 1 + (i + 1) % m) for i in range(m) if m > 1],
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
        if not dims:
            return Graph()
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
        k, n = int(k), int(n)
        if k < 0 or n < 0 or vertices not in ("strings", "integers"):
            raise ValueError("invalid de Bruijn parameters")
        D = DiGraph(name="De Bruijn digraph (k=%d, n=%d)" % (k, n), loops=True, multiedges=(n == 0 and k > 1))
        if not k:
            return D
        # Bound the exponent before computing k**n or allocating word labels.
        if k > 1:
            from _capacity import heap_figure
            allowance = heap_figure() // 4
            if n * (k.bit_length() - 1) >= allowance.bit_length():
                from _memguard import memory_guard
                raise memory_guard("De Bruijn graph (lower bound)", 1 << allowance.bit_length(), allowance, "one graph")
        order = k ** n
        _graph_memory(order * (256 + 128 * k + (n * (24 + len(str(k))) if vertices == "strings" else 0)), "De Bruijn graph")
        words = []
        for i in range(order):
            if vertices == "integers":
                words.append(i)
            else:
                digits = []
                for _ in range(n):
                    i, digit = divmod(i, k)
                    digits.append(str(digit))
                sep = "," if any(len(digit) > 1 for digit in digits) else ""
                words.append(sep.join(reversed(digits)))
        for i, w in enumerate(words):
            for digit in range(k):
                D.add_edge(w, words[(i * k + digit) % order], str(digit) if vertices == "strings" else None)
        return D

    def Circuit(self, n):
        """The directed cycle.

        EXAMPLES::

            sage: digraphs.Circuit(3).edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 0)]
        """
        n = int(n)
        D = DiGraph(name="Circuit", loops=(n == 1))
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
