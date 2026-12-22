"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), graphs.CycleGraph(5), ...; vertices, edges with
labels, degrees, adjacency and Laplacian matrices, distances, connected
components, printed as Sage prints them."""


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


def _guard_graph_memory(what, need, operation):
    from _capacity import heap_figure
    from _memguard import memory_guard

    memory_limit = heap_figure() // 4
    if need > memory_limit:
        raise memory_guard(what, need, memory_limit, operation)


# (the constructor's format= names)
_FORMATS = ("graph6", "sparse6", "dig6", "rule", "list_of_edges", "vertices_and_edges", "adjacency_matrix",
            "weighted_adjacency_matrix", "seidel_adjacency_matrix", "incidence_matrix", "dict_of_dicts",
            "dict_of_lists", "Graph", "DiGraph", "int")


def _graph_string(text, what):
    """(n, the bits that follow) of a graph6-family string: each character is
    six bits plus 63; n is one character, or ~ and 3, or ~~ and 6."""
    if any(not 63 <= ord(c) <= 126 for c in text):
        raise RuntimeError("the string seems corrupt: valid characters are \n" + "".join(map(chr, range(63, 127))))
    skip, size = (0, 1) if text[0] != "~" else (2, 6) if text[1:2] == "~" else (1, 3)
    if len(text) < skip + size:
        raise RuntimeError("the %s seems corrupt: it ends within its number of vertices" % what)

    def bits(s):
        return "".join(format(ord(c) - 63, "06b") for c in s)
    return int(bits(text[skip:skip + size]), 2), bits(text[skip + size:])


def _itself(v):
    return v


class GenericGraph:
    """Common code of Graph and DiGraph.

    EXAMPLES::

        sage: isinstance(graphs.CycleGraph(3), Graph), isinstance(digraphs.Circuit(3), DiGraph)
        (True, True)
    """

    _directed = False

    def __init__(self, data=None, name=None, loops=None, multiedges=None, weighted=None, format=None, **kwds):
        self._adj = {}      # v -> {w: list of labels} (out-neighbours)
        self._in = {}       # v -> {u: list of labels} (in-neighbours, directed only)
        self._loops = loops
        self._multiedges = bool(multiedges)
        self._name = "" if name is None else str(name)
        self._weighted = weighted
        self._immutable = False
        self._pos = dict(kwds["pos"]) if kwds.get("pos") else None
        self._fill(data, format, loops, multiedges, weighted, name)
        self._loops = bool(self._loops)
        self._immutable = bool(kwds.get("immutable"))

    def _fill(self, data, format, loops, multiedges, weighted, name):
        """The constructor's data, by its format (found from the data itself when none is given)."""
        if format is not None and format not in _FORMATS:
            raise ValueError("Unknown input format '%s'" % (format,))
        if data is None:
            return
        if isinstance(data, GenericGraph):
            self._from_graph(data, loops, multiedges, weighted, name)
            return
        if isinstance(data, int):
            if data < 0:
                raise ValueError("The number of vertices cannot be strictly negative!")
            _guard_graph_memory("A graph on %d vertices" % data, 256 * int(data), "one graph")
            self.add_vertices(range(data))
            return
        if isinstance(data, str):
            self._from_string(data, format, loops, multiedges)
            return
        if isinstance(data, dict):
            self._from_adjacency(data, multiedges)
            return
        if hasattr(data, "nrows") and hasattr(data, "ncols"):
            if format is None:
                square = data.nrows() == data.ncols()
                format = "adjacency_matrix" if square and (self._directed or data.is_symmetric()) else "incidence_matrix"
            if format == "incidence_matrix":
                self._from_incidence(data, multiedges)
            elif format == "seidel_adjacency_matrix":
                self._from_seidel(data)
            else:
                self._from_matrix(data, multiedges, format)
            return
        if format is None and isinstance(data, (list, tuple)) and len(data) == 2 and callable(data[1]):
            format = "rule"
        if format is None and isinstance(data, list):
            # (two lists, the second one empty or starting with an edge, are vertices and edges)
            pair = len(data) == 2 and isinstance(data[0], list) and isinstance(data[1], list) \
                and (not data[1] or isinstance(data[1][0], (list, tuple, str)))
            format = "vertices_and_edges" if pair else "list_of_edges"
        if format == "rule":
            vertices, rule = data
            self._from_rule(list(vertices), rule)
        elif format == "vertices_and_edges":
            vertices, edges = data
            self.add_vertices(vertices)
            self.add_edges(edges)
        elif format == "list_of_edges":
            self.add_edges(data)
        else:
            raise ValueError("This input cannot be turned into a graph")

    def _from_graph(self, data, loops, multiedges, weighted, name):
        if loops is None:
            self._loops = data._loops
        if multiedges is None:
            self._multiedges = data._multiedges
        if weighted is None:
            self._weighted = data._weighted
        self.add_vertices(data.vertices(sort=False))
        orient_both = self._directed and not data._directed
        for u, v, labels in data._edge_buckets():
            if u == v and loops is False:
                continue
            reverse = orient_both and (u != v or data._multiedges)
            if orient_both and multiedges is False and (len(labels) > 1 or (u == v and reverse)):
                raise ValueError("no multiple edges but input digraph has multiple edges")
            for label in labels:
                self.add_edge(u, v, label)
                if reverse:
                    self.add_edge(v, u, label)
        if name is None:
            self._name = data._name
        if data._pos is not None and self._pos is None:
            self._pos = dict(data._pos)

    def _found_loop(self, message):
        """A loop in the constructor's data: allowed unless loops=False was given."""
        if self._loops is None:
            self._loops = True
        elif not self._loops:
            raise ValueError(message)

    def _from_rule(self, vertices, rule):
        self.add_vertices(vertices)
        for i, u in enumerate(vertices):
            for v in vertices if self._directed else vertices[i:]:
                if u == v and self._loops is False:
                    continue
                if rule(u, v):
                    if u == v:
                        self._found_loop("")
                    self.add_edge(u, v)

    def _from_adjacency(self, data, multiedges):
        nested = isinstance(next(iter(data.values()), None), dict)
        for row in data.values():
            if nested and not isinstance(row, dict):
                raise ValueError("input dict must be a consistent format")
            if isinstance(row, str) or not hasattr(row, "__iter__"):
                raise ValueError("This input cannot be turned into a graph")
        if not nested:
            data = {u: list(row) for u, row in data.items()}
        self.add_vertices(data)
        for u, row in data.items():
            if u in row:
                self._found_loop("the graph was built with loops=False but input %s has a loop at %s" % ("M" if nested else "D", u))
        if nested:
            if multiedges is None:
                multiedges = any(data.values()) and all(isinstance(labels, list) for row in data.values() for labels in row.values())
            for u, row in data.items():
                for v, labels in row.items():
                    self.add_vertex(v)
                    if multiedges:
                        if not isinstance(labels, list):
                            raise ValueError("dict of dicts for multigraph must be in the format {v: {u: list}}")
                        if labels and (self._directed or not self.has_edge(u, v)):
                            self._multiedges = True
                            for label in labels:
                                self.add_edge(u, v, label)
                    else:
                        self.add_edge(u, v, labels)
        else:
            for u, row in data.items():
                counts = {}
                for v in row:
                    counts[v] = counts.get(v, 0) + 1
                    if counts[v] > 1:
                        if multiedges is False:
                            raise ValueError("non-multigraph got several edges %r" % ((u, v),))
                        self._multiedges = True
                for v, count in counts.items():
                    if self._directed or not self.has_edge(u, v):
                        for _ in range(count):
                            self.add_edge(u, v)

    def _from_matrix(self, data, multiedges, format):
        nrows, ncols = data.nrows(), data.ncols()
        if ncols < nrows:
            raise IndexError("matrix index out of range")
        self.add_vertices(range(nrows))
        entries = []
        for u in range(nrows):
            for v in range(0 if self._directed else u, ncols):
                weight = data[u, v]
                if weight:
                    if u == v:
                        self._found_loop("the adjacency matrix of a non-weighted graph must have zeroes on the diagonal")
                    entries.append((u, v, weight))
        if format == "weighted_adjacency_matrix":
            if self._weighted is False:
                raise ValueError("Format was weighted_adjacency_matrix but weighted was False.")
            self._weighted = True
        if not self._weighted:
            try:
                counts = [int(w) for _, _, w in entries]
                integral = all(c >= 0 and c == w for c, (_, _, w) in zip(counts, entries))
            except (TypeError, ValueError, OverflowError):
                integral = False
            if integral:
                if multiedges is None:
                    self._multiedges = any(c > 1 for c in counts)
                if self._multiedges:
                    _guard_graph_memory("A graph from an adjacency matrix",
                                        320 * len(entries) + 16 * sum(counts), "one graph")
                for (u, v, _), count in zip(entries, counts):
                    for _ in range(count if self._multiedges else 1):
                        self.add_edge(u, v)
                return
            if self._weighted is False:
                raise ValueError("the adjacency matrix of a non-weighted graph must have only nonnegative integer entries")
            self._weighted = not self._directed
        self.add_edges(entries)

    def _from_incidence(self, data, multiedges):
        """One edge per column: its two ends' rows hold 1 and 1 (or -1 and 1:
        an orientation, tail to head), a loop's row 2."""
        edges = []
        for j in range(data.ncols()):
            ends = [(i, data[i, j]) for i in range(data.nrows()) if data[i, j]]
            values = [c for _, c in ends]
            if self._directed:
                if not ends:
                    continue  # (a directed loop's column, -1 + 1 = 0, doesn't say where it is)
                if len(ends) != 2 or sorted(values) != [-1, 1]:
                    raise ValueError("each column represents an edge: -1 goes to 1")
                edges.append(tuple(i for i, _ in sorted(ends, key=lambda end: end[1])))
                continue
            if len(ends) not in (1, 2) or any(c not in (-1, 1, 2) for c in values):
                raise ValueError("there must be one or two nonzero entries per column in an incidence matrix, got entries %s in column %s" % (values, j))
            if len(ends) == 2 and values[0] == -values[1]:
                pass
            elif sum(values) != 2:
                raise ValueError("each column of a non-oriented incidence matrix must sum to 2, but column %s does not" % j)
            if len(ends) == 1:
                self._found_loop("cannot add edge from %s to %s in graph without loops" % (ends[0][0], ends[0][0]))
            edges.append((ends[0][0], ends[-1][0]))
        self.add_vertices(range(data.nrows()))
        if multiedges is None:
            self._multiedges = len(set(edges)) < len(edges)
        self.add_edges(edges)

    def _from_seidel(self, data):
        """The Seidel matrix: -1 where two vertices are adjacent, 1 where they are not, 0 on the diagonal."""
        if self._directed:
            raise ValueError("a Seidel adjacency matrix is an undirected graph's")
        n = data.nrows()
        if n != data.ncols():
            raise ValueError("the adjacency matrix of a Seidel graph must be a square matrix")
        rows = [[data[i, j] for j in range(n)] for i in range(n)]
        if any(c not in (0, 1, -1) for row in rows for c in row):
            raise ValueError("the adjacency matrix of a Seidel graph must have only 0,1,-1 integer entries")
        if any(rows[i][i] != 0 for i in range(n)):
            raise ValueError("the adjacency matrix of a Seidel graph must have 0s on the main diagonal")
        if any(rows[i][j] != rows[j][i] for i in range(n) for j in range(i)):
            raise ValueError("the adjacency matrix of a Seidel graph must be symmetric")
        self.add_vertices(range(n))
        self.add_edges((i, j) for i in range(n) for j in range(i + 1, n) if rows[i][j] == -1)

    def _from_string(self, text, format, loops, multiedges):
        """A graph6 or sparse6 string (dig6 for a digraph): its first line."""
        text = text.split("\n", 1)[0]
        for header in (">>graph6<<", ">>sparse6<<"):
            if text.startswith(header):
                text = text[len(header):]
        sparse = not self._directed and format != "graph6" and text[0] == ":"
        n, bits = _graph_string(text[1:] if sparse else text, "string (%s)" % text)
        if sparse:
            _guard_graph_memory("A graph on %d vertices" % n, 256 * n, "one graph")
            if loops is None:
                self._loops = True
            if multiedges is None:
                self._multiedges = True
            self.add_vertices(range(n))
            k = (n - 1).bit_length() if n else 0
            v = at = 0
            while at + 1 + k <= len(bits):
                v += bits[at] == "1"
                x = int(bits[at + 1:at + 1 + k] or "0", 2)
                at += 1 + k
                if v >= n or x >= n:
                    break  # (the padding)
                if x > v:
                    v = x
                else:
                    self.add_edge(x, v)
            return
        need = n * n if self._directed else n * (n - 1) // 2
        chars = (need + 5) // 6 * 6
        if len(bits) != chars:
            raise RuntimeError("the string (%s) seems corrupt: for n = %d, the string is too %s" % (text, n, "long" if len(bits) > chars else "short"))
        self.add_vertices(range(n))
        pairs = ((i, j) for i in range(n) for j in range(n)) if self._directed else ((i, j) for j in range(n) for i in range(j))
        for (i, j), bit in zip(pairs, bits):
            if bit == "1":
                if i == j:
                    self._found_loop("cannot add edge from %s to %s in graph without loops" % (i, i))
                self.add_edge(i, j)

    def _check_mutable(self):
        if self._immutable:
            raise TypeError("this graph is immutable and so cannot be changed")

    def is_immutable(self):
        """Whether the graph can no longer be changed (and so can be hashed).

        EXAMPLES::

            sage: Graph(2, immutable=True).is_immutable(), Graph(2).is_immutable()
            (True, False)
        """
        return self._immutable

    def allows_loops(self):
        """Whether loops can be added.

        EXAMPLES::

            sage: Graph(1).allows_loops(), Graph(1, loops=True).allows_loops()
            (False, True)
        """
        return self._loops

    def allows_multiple_edges(self):
        """Whether two vertices can have several edges between them.

        EXAMPLES::

            sage: Graph(2).allows_multiple_edges(), Graph({0: [1, 1]}).allows_multiple_edges()
            (False, True)
        """
        return self._multiedges

    def weighted(self):
        """Whether the edge labels are the graph's weights.

        EXAMPLES::

            sage: Graph([(0, 1, 2)]).weighted(), Graph([(0, 1, 2)], weighted=True).weighted()
            (False, True)
        """
        return bool(self._weighted)

    def allow_loops(self, new, check=True):
        """Set whether loops can be added; refusing them removes those there are.

        EXAMPLES::

            sage: G = Graph(1); G.allow_loops(True); G.add_edge(0, 0); G.size()
            1
        """
        if check and not new:
            for v in list(self._adj):
                if v in self._adj[v]:
                    self._delete_edge_pair(v, v)
        self._loops = bool(new)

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

    def add_edge(self, u, v=None, label=None):
        """Add an edge (u, v) with an optional label; an end None is a new vertex.

        EXAMPLES::

            sage: G = Graph(); G.add_edge(1, 2); G.edges(sort=True)
            [(1, 2, None)]
            sage: G.add_edge(None, 1); G.edges(sort=True, labels=False)
            [(0, 1), (1, 2)]
            sage: G.add_edge(1, 1)
            Traceback (most recent call last):
            ...
            ValueError: cannot add edge from 1 to 1 in graph without loops
        """
        if v is None and label is None and hasattr(u, "__len__") and len(u) in (2, 3):
            u, v, label = _edge_spec(u, True)
        self._add_edge(u, v, label)

    def _add_edge(self, u, v, label):
        self._check_mutable()
        if u is None:
            u = self.add_vertex()
        if v is None:
            self.add_vertex(u)
            v = self.add_vertex()
        if u == v and not self._loops:
            raise ValueError("cannot add edge from %r to %r in graph without loops" % (u, v))
        self.add_vertex(u)
        self.add_vertex(v)
        labels = self._adj[u].setdefault(v, [])
        if not self._multiedges:
            labels.clear()
        labels.append(label)
        if self._directed:
            self._in[v][u] = labels
        else:
            self._adj[v][u] = labels

    def add_edges(self, edges):
        """Add several edges: pairs or (u, v, label) triples.

        EXAMPLES::

            sage: G = Graph(); G.add_edges([(1, 2), (2, 3)]); G.size()
            2
            sage: G = Graph(); G.add_edges([((1, 2), (3, 4), 'a')]); G.edges(sort=True)
            [((1, 2), (3, 4), 'a')]
        """
        self._check_mutable()
        for e in edges:
            self._add_edge(*_edge_spec(e, False))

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
        labels = self._adj.get(u, {}).get(v)
        if labels is None:
            return
        for i in range(len(labels) - 1, -1, -1):
            if label is None or labels[i] == label:
                labels.pop(i)
                break
        if not labels:
            self._delete_edge_pair(u, v)

    def _delete_edge_pair(self, u, v):
        self._adj[u].pop(v)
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
            self._delete_edge_pair(v, w)
        for u in list(self._in.get(v, {})):
            self._delete_edge_pair(u, v)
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
        kind = "digraph" if self._directed else "graph"
        if self._multiedges:
            kind = "multi-" + kind
        if self._loops:
            kind = "looped " + kind
        kind = kind.capitalize()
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
        """The vertices, sorted by default (sort=True: a TypeError if they
        cannot be compared, as in Sage).

        Filter by an exact degree or a vertex predicate before sorting.

        EXAMPLES::

            sage: graphs.CycleGraph(4).vertices(sort=True)
            [0, 1, 2, 3]
        """
        if sort is None:
            sort = True
        elif not sort and key is not None:
            raise ValueError("sort keyword is False, yet a key function is given")
        elif sort and key is None:
            key = _itself
        vs = [v for v in self._adj if (degree is None or self.degree(v) == degree)
              and (vertex_property is None or vertex_property(v))]
        if sort:
            return _sorted(vs) if key is None else sorted(vs, key=key)
        return vs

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

    def _edge_buckets(self, sort_vertices=True):
        seen = set()
        for u, neighbors in self._adj.items():
            for v, labels in neighbors.items():
                if self._directed:
                    yield u, v, labels
                    continue
                pair = frozenset((u, v))
                if pair in seen:
                    continue
                seen.add(pair)
                swap = False
                if sort_vertices:
                    try:
                        swap = v < u
                    except TypeError:
                        swap = repr(v) < repr(u)
                yield (v, u, labels) if swap else (u, v, labels)

    def _has_parallel_edges(self):
        return self._multiedges and any(len(labels) > 1 for row in self._adj.values() for labels in row.values())

    def edges(self, vertices=None, labels=True, sort=True, key=None, sort_vertices=True, *, ignore_direction=False):
        """The edges (u, v, label), sorted by default.

        With ``vertices``, only the edges with an end among them (in a
        digraph, those leaving them, and with ignore_direction=True those
        entering them too).

        EXAMPLES::

            sage: graphs.CycleGraph(4).edges(sort=True)
            [(0, 1, None), (0, 3, None), (1, 2, None), (2, 3, None)]
            sage: graphs.CycleGraph(4).edges(sort=True, labels=False)
            [(0, 1), (0, 3), (1, 2), (2, 3)]
        """
        if key is not None and not sort:
            raise ValueError("sort keyword is not True, yet a key function is given")
        if vertices is not None:
            vertices = {vertices} if self._has(vertices) else set(vertices)
        out = [(u, v, label) for u, v, bucket in self._edge_buckets(sort_vertices)
               if vertices is None or u in vertices or ((ignore_direction or not self._directed) and v in vertices)
               for label in (_sorted(bucket) if sort and key is None and len(bucket) > 1 else reversed(bucket))]
        if not labels:
            out = [(a, b) for a, b, _ in out]
        if key is not None:
            out.sort(key=key)
        elif sort:
            try:
                out.sort(key=lambda e: (e[0], e[1]))
            except TypeError:
                out.sort(key=lambda e: (repr(e[0]), repr(e[1])))
        return out

    def edge_iterator(self, vertices=None, labels=True, sort=True, key=None, sort_vertices=True):
        """An iterator over edges(), with the same options.

        EXAMPLES::

            sage: next(graphs.CycleGraph(4).edge_iterator())
            (0, 1, None)
        """
        return iter(self.edges(vertices, labels, sort, key, sort_vertices))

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
        """
        if v is None:
            u, v, label = _edge_spec(u, True)
        labels = self._adj.get(u, {}).get(v)
        return labels is not None and (label is None or label in labels)

    def edge_label(self, u, v):
        """The label of the edge (u, v).

        EXAMPLES::

            sage: DiGraph({0: {1: 'a'}}).edge_label(0, 1)
            'a'
        """
        labels = self._adj[u][v]
        return list(reversed(labels)) if self._multiedges else labels[0]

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
        all_e = self.edges(sort=not self._multiedges)
        for v in vs:
            if v in seen:
                continue
            for e in all_e:
                if e[0] == v or (not self._directed and e[1] == v and e[0] not in seen):
                    if not self._directed and e[1] in seen:
                        continue
                    out.append(e)
            seen.add(v)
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
            d = sum(map(len, self._adj[v].values()))
            d += sum(map(len, self._in[v].values())) if self._directed else len(self._adj[v].get(v, ()))
            return _sa().Integer(d)
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: deg(v) for v in vs}
            return [deg(v) for v in vs]
        if self._has(vertices):
            return deg(vertices)
        return [deg(v) for v in vertices]

    def _matrix_vertices(self, vertices):
        """The order of a matrix's rows: the vertices given, every one once, or all of them sorted."""
        if vertices is None:
            try:
                return sorted(self._adj)
            except TypeError:
                raise TypeError("Vertex labels are not comparable. You must specify an ordering using parameter 'vertices'") from None
        vs = list(vertices)
        if len(vs) != len(self._adj) or len(set(vs)) != len(vs) or any(v not in self._adj for v in vs):
            raise ValueError("parameter 'vertices' must be a permutation of the vertices")
        return vs

    def adjacency_matrix(self, sparse=None, vertices=None, **kwds):
        """The adjacency matrix (vertices in sorted order).

        EXAMPLES::

            sage: graphs.CycleGraph(4).adjacency_matrix()
            [0 1 0 1]
            [1 0 1 0]
            [0 1 0 1]
            [1 0 1 0]
        """
        vs = self._matrix_vertices(vertices)
        idx = {v: i for i, v in enumerate(vs)}
        n = len(vs)
        _sq_shape(n)
        rows = [[0] * n for _ in range(n)]
        for u in vs:
            for v, labels in self._adj[u].items():
                rows[idx[u]][idx[v]] = len(labels)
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
        if self._has_parallel_edges():
            raise NotImplementedError("don't know how to represent weights for a multigraph")
        sa = _sa()
        vs = self._matrix_vertices(vertices)
        idx = {v: i for i, v in enumerate(vs)}
        n = len(vs)
        _sq_shape(n)
        rows = [[0] * n for _ in range(n)]
        used = rational = False
        for u in vs:
            for v, (l,) in self._adj[u].items():
                if l is None:
                    if default_weight is None:
                        raise ValueError("cannot find the weight of (%r, %r, None). Consider setting parameter 'default_weight'" % (u, v))
                    l = default_weight
                    used = True
                rational |= _sa().parent(l) is _sa().QQ
                rows[idx[u]][idx[v]] = l
        M = _sa().matrix(rows)
        if rational and M.base_ring() is _sa().ZZ:
            # (weights QQ(2): over QQ, though each is an integer)
            M = M.change_ring(_sa().QQ)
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
            exact = A.base_ring() in (_sa().ZZ, _sa().QQ, _sa().SR)
            sq = [1 if not d else _sa().QQ(1) / _sa().sqrt(d) if exact else 1 / _sa().sqrt(d) for d in deg]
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
        if not self._directed and not self._weighted and not self.is_connected():
            return _sa().Integer(0)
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
            neighbors = self._adj[v]
            vs = _sorted(neighbors)
            if edge_labels:
                if multiple_edges:
                    out[v] = {w: list(reversed(neighbors[w])) for w in vs}
                else:
                    out[v] = {w: neighbors[w][-1] for w in vs}
            else:
                out[v] = [w for w in vs for _ in neighbors[w]] if multiple_edges else vs
        return out

    def _check_ends(self, *vertices):
        for v in vertices:
            if not self._has(v):
                raise ValueError("vertex '%s' is not in the (di)graph" % (v,))

    def _dijkstra(self, u):
        """(distance, predecessor) from u with the edge labels as weights
        (1 for an edge without one)."""
        import heapq
        weights = {}
        for a, b, labels in self._edge_buckets():
            found = [_edge_weight(a, b, label) for label in labels]
            weights[a, b] = found[0] if len(found) == 1 else min(found)
            if not self._directed:
                weights[b, a] = weights[a, b]
        dist, prev, done = {u: 0}, {u: None}, set()
        heap, k = [(0, 0, u)], 0
        while heap:
            d, _, x = heapq.heappop(heap)
            if x in done:
                continue
            done.add(x)
            for y in self._adj[x]:
                weight = weights[x, y]
                if weight < 0:
                    raise ValueError("the graph contains an edge with negative weight")
                # (y may be settled at more than d + weight, computed: inexact
                # addition rounds; reopening it would close a cycle in prev)
                if y in done:
                    continue
                candidate = d + weight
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
        self._check_ends(u, v)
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
        self._check_ends(u, v)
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
        """A copy: immutable=True for one that cannot be changed (and has a
        hash), False for one that can; by default, as the graph itself.

        EXAMPLES::

            sage: G = graphs.CycleGraph(4); H = G.copy(); H.add_edge(0, 2); G.size(), H.size()
            (4, 5)
        """
        H = type(self).__new__(type(self))
        GenericGraph.__init__(H, self, immutable=self._immutable if immutable is None else immutable)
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
        if self._immutable:
            raise ValueError("graph is immutable; please change a copy instead (use function copy())")
        if v not in self._adj.get(u, {}):
            if not self._directed and u in self._adj.get(v, {}):
                u, v = v, u
            else:
                raise ValueError("%r is not an edge" % ((u, v),))
        labels = self._adj[u][v]
        if len(labels) > 1:
            raise RuntimeError("cannot set edge label, since there are multiple edges from %s to %s" % (u, v))
        labels[0] = label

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
        if not isinstance(o, GenericGraph) or self._directed != o._directed:
            return False
        if (bool(self._weighted), bool(self._loops), self._multiedges) != (
                bool(o._weighted), bool(o._loops), o._multiedges):
            return False
        if self._adj.keys() != o._adj.keys():
            return False
        for v, neighbors in self._adj.items():
            other = o._adj[v]
            if neighbors.keys() != other.keys():
                return False
            for w, bundle in neighbors.items():
                if len(bundle) != len(other[w]):
                    return False
                if self._weighted and not _equal_labels(bundle, other[w]):
                    return False
        return True

    def __hash__(self):
        if not self._immutable:
            raise TypeError("This graph is mutable, and thus not hashable. Create an immutable copy by `g.copy(immutable=True)`")
        # (edge labels, which equality reads only for a weighted graph, are left out)
        return hash((self._directed, frozenset(self._adj), frozenset(
            (u, v) if self._directed else frozenset((u, v)) for u, v, _ in self._edge_buckets(False))))

    def relabel(self, perm=None, inplace=True):
        """Relabel the vertices 0..n-1 (or by a mapping or function).

        EXAMPLES::

            sage: G = graphs.GridGraph([2, 2]); G.relabel(); G.vertices(sort=True)
            [0, 1, 2, 3]
        """
        if inplace and self._immutable:
            raise TypeError("to relabel an immutable graph use inplace=False")
        vs = _sorted(self._adj) if perm is None or (not callable(perm) and not hasattr(perm, "get")) else list(self._adj)
        if perm is None:
            perm = {v: i for i, v in enumerate(vs)}
        elif callable(perm):
            perm = {v: perm(v) for v in vs}
        elif not hasattr(perm, "get"):
            perm = dict(zip(vs, perm))
        mapping = {v: perm.get(v, v) for v in vs}
        if len(set(mapping.values())) != len(mapping):
            raise NotImplementedError("Non injective relabeling")

        H = self if inplace else self.copy()
        adj = {mapping[v]: {mapping[w]: bundle for w, bundle in row.items()} for v, row in H._adj.items()}
        inn = {mapping[v]: {mapping[w]: bundle for w, bundle in row.items()} for v, row in H._in.items()}
        pos = None if H._pos is None else {mapping[v]: p for v, p in H._pos.items() if v in mapping}
        H._adj, H._in, H._pos = adj, inn, pos
        if not inplace:
            return H


def _equal_labels(left, right):
    """Compare equal-sized multisets of labels, including unhashable labels."""
    if len(left) == 1:
        return left[0] is right[0] or left[0] == right[0]
    remaining = list(right)
    for label in left:
        try:
            remaining.remove(label)
        except ValueError:
            return False
    return True


def _edge_weight(u, v, label):
    """An edge's label as a weight: 1 for none, and an ordered number otherwise."""
    if label is None:
        return 1
    if isinstance(label, (int, float)):
        return label
    if isinstance(label, (str, bytes)) or not hasattr(label, "__add__") or not hasattr(label, "__lt__"):
        raise ValueError("the weight function cannot find the weight of %r" % ((u, v, label),))
    ring = getattr(label, "parent", None)
    characteristic = getattr(ring() if callable(ring) else None, "characteristic", None)
    if characteristic is not None and characteristic():
        raise TypeError("the weight %s of the edge from %s to %s is in %s, which has no order" % (label, u, v, ring()))
    try:
        bool(label < 0)
    except TypeError:
        raise ValueError("the weight function cannot find the weight of %r" % ((u, v, label),)) from None
    return label


_NO_EDGE = object()  # "no such edge" (never equal to a user's label)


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


class Graph(GenericGraph):
    """An undirected graph.

    EXAMPLES::

        sage: G = Graph({0: [1, 2], 1: [2]}); G
        Graph on 3 vertices
        sage: G.edges(sort=True), G.degree(0)
        ([(0, 1, None), (0, 2, None), (1, 2, None)], 2)
    """

    _directed = False

    def minimum_outdegree_orientation(self, use_edge_labels=False, solver=None, verbose=0, **kwds):
        """An orientation whose largest out-degree is as small as possible
        (weighted out-degree with by_weight=True or a weight_function).

        EXAMPLES::

            sage: o = graphs.ChvatalGraph().minimum_outdegree_orientation(); o
            Orientation of Chvatal graph: Digraph on 12 vertices
            sage: max(o.out_degree())
            2
        """
        vertices = self.vertices(sort=False)
        edges = self.edges(sort=True)
        if self._has_parallel_edges():
            raise ValueError("minimum_outdegree_orientation does not support graphs with multiedges")
        if any(u == v for u, v, _ in edges):
            raise ValueError("minimum_outdegree_orientation does not support graphs with loops")
        D = DiGraph(name="Orientation of " + self._name, weighted=self._weighted)
        D.set_pos(self._pos)
        D.add_vertices(vertices)
        weight_function = kwds.get("weight_function")
        if kwds.get("by_weight", use_edge_labels) or weight_function is not None:
            D.add_edges(_weighted_orientation(vertices, edges, weight_function, kwds.get("check_weight", True), solver))
            return D

        # Reverse paths from a vertex of highest out-degree to one whose
        # out-degree is at least two smaller.
        out = {v: set() for v in vertices}
        lab = {}
        for u, v, l in edges:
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
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos)
        for v in self.vertices(sort=False):
            D.add_vertex(v)
        for u, v, labels in self._edge_buckets():
            for label in labels:
                D._add_edge(u, v, label)
                if u != v or self._multiedges:
                    D._add_edge(v, u, label)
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
        return bool(self._adj) and self.is_connected() and self.size() == self.order() - 1

    def tutte_polynomial(self):
        """The Tutte polynomial (deletion-contraction).

        EXAMPLES::

            sage: graphs.CycleGraph(3).tutte_polynomial()
            x^2 + x + y
        """
        return _tutte(_sorted(self._adj), self.edges(sort=True, labels=False))


def _weighted_orientation(vertices, edges, weight_function, check_weight, solver):
    """The edges, directed so that the largest total weight leaving a vertex is as small as possible."""
    from fractions import Fraction
    from math import gcd
    from _sage_milp import _frac

    if solver not in (None, "GLPK", "GLPK/exact"):
        raise NotImplementedError("minimum_outdegree_orientation does not support solver %r" % (solver,))
    weights = []
    for edge in edges:
        label = edge[2]
        weight = weight_function(edge) if weight_function is not None else (1 if label is None else label)
        try:
            if isinstance(weight, (str, bytes)):
                if check_weight:
                    raise TypeError("an edge weight must be numeric")
                weight = float(weight)
            exact = Fraction(_frac(weight))
        except (TypeError, ValueError, OverflowError):
            if not check_weight:
                raise
            raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
        if not weight == exact:
            raise NotImplementedError("minimum_outdegree_orientation needs rational or floating-point weights, not %s" % (weight,))
        weights.append(exact)
    index = {v: i for i, v in enumerate(vertices)}
    ends = [(index[u], index[v]) for u, v, _ in edges]
    if any(w < 0 for w in weights):
        tails = _signed_orientation(len(vertices), ends, weights)
    else:
        scale = 1
        for w in weights:
            scale = scale // gcd(scale, w.denominator) * w.denominator
        tails = _balanced_orientation(len(vertices), ends, [int(w * scale) for w in weights])
    return [(u, v, label) if t == index[u] else (v, u, label) for t, (u, v, label) in zip(tails, edges)]


def _signed_orientation(n, ends, weights):
    """The tails for weights of either sign, by integer programming: one binary variable for each edge."""
    # (the dense simplex tableau: one load row per vertex and one bound row
    # per binary variable, plus slack and possible artificial columns)
    rows = n + len(ends)
    _guard_graph_memory("A weighted graph orientation", 128 * (rows + 1) * (len(ends) + 2 * rows + 2), "one orientation")
    p = _sa().MixedIntegerLinearProgram(maximization=False)
    flip = p.new_variable(binary=True)
    bound = p.new_variable(nonnegative=True)[0]
    load = [0] * n
    for e, ((u, v), weight) in enumerate(zip(ends, weights)):
        term = flip[e] * weight
        load[u] += weight - term
        load[v] += term
    for total in load:
        p.add_constraint(total - bound, max=0)
    p.set_objective(bound)
    p.solve()
    values = p.get_values(flip)
    return [v if values[e] else u for e, (u, v) in enumerate(ends)]


def _balanced_orientation(n, ends, weights):
    """The tail of each edge (ends[e] = (u, v)) in an orientation whose
    largest outgoing load is least; the weights are nonnegative integers.

    A search over the loads allowed. Every answer is optimal: a bound T is
    given up only when no orientation keeps every load within T (_orient_within).
    """
    incident = [[] for _ in range(n)]
    for e, (u, v) in enumerate(ends):
        incident[u].append(e)
        incident[v].append(e)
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
        order = sorted(edges, key=lambda e: (-weights[e], e))
        total = sum(weights[e] for e in edges)
        low = max(weights[order[0]], -(-total // len(component)))
        best, load = _light_orientation(component, order, incident, ends, weights, low)
        high = max(load.values())
        bound = low
        while low < high:
            found = _orient_within(component, order, incident, ends, weights, bound)
            if found is None:
                low = bound + 1
            else:
                best, load = found
                high = max(load.values())
            bound = (low + high) // 2
        for e, t in best.items():
            tails[e] = t
    return tails


def _light_orientation(vertices, order, incident, ends, weights, low):
    """({edge: tail}, loads) with a small largest load, by local moves: the
    search's starting point (it stops at the lower bound low)."""
    import random
    rng = random.Random(1)
    load, tail = dict.fromkeys(vertices, 0), {}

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
    load = dict.fromkeys(vertices, 0)
    for e, t in best.items():
        load[t] += weights[e]
    return best, load


def _orient_within(vertices, order, incident, ends, weights, bound):
    """({edge: tail}, loads) with every load at most bound, or None if there
    is none: every edge is tried both ways, except where one way is over the
    bound, or where a vertex has room for all its open edges (it then takes
    them: that only lowers the other loads)."""
    load = dict.fromkeys(vertices, 0)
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
        def deg(v):
            return _sa().Integer(sum(map(len, self._adj[v].values())))
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: deg(v) for v in vs}
            return [deg(v) for v in vs]
        if self._has(vertices):
            return deg(vertices)
        return [deg(v) for v in vertices]

    def in_degree(self, vertices=None, labels=False):
        """The in-degree of v, or the list of in-degrees.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).in_degree(2)
            2
        """
        def deg(v):
            return _sa().Integer(sum(map(len, self._in[v].values())))
        if vertices is None:
            vs = self.vertices(sort=False)
            if labels:
                return {v: deg(v) for v in vs}
            return [deg(v) for v in vs]
        if self._has(vertices):
            return deg(vertices)
        return [deg(v) for v in vertices]

    def to_undirected(self):
        """The underlying graph.

        EXAMPLES::

            sage: DiGraph({0: [1], 1: [0, 2]}).to_undirected().size()
            2
        """
        G = Graph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos)
        for v in self.vertices(sort=False):
            G.add_vertex(v)
        for u, v, labels in self._edge_buckets():
            for label in labels:
                G._add_edge(u, v, label)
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
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos)
        for v in self.vertices(sort=False):
            D.add_vertex(v)
        for u, v, labels in self._edge_buckets():
            for label in labels:
                D._add_edge(v, u, label)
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
        for v in _sorted(self._adj):
            if v not in index:
                strong(v)
        return out


# ------------------------------------------------------------------ generators

def _circle(vs, r=1.0, start=0, digits=12):
    """{vertex: (x, y)}: vs on a circle of radius r, the first at the top,
    counterclockwise (rounded, so that the top is (0.0, r), not 6e-17)."""
    import math
    n = len(vs)
    return {v: (round(r * math.cos(math.pi / 2 + 2 * math.pi * i / max(n, 1)), digits) + 0.0,
                round(r * math.sin(math.pi / 2 + 2 * math.pi * i / max(n, 1)), digits) + 0.0) for i, v in enumerate(vs)}


_HOUSE_POS = {0: (-1, 0), 1: (1, 0), 2: (-1, 1), 3: (1, 1), 4: (0, 2)}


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
        pos = {i: (i, 0) for i in range(n)} if n <= 10 else _circle(range(n), digits=10)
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
        n = max(int(n), 0)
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
        m = n - 1
        rim = [(1 + i, 1 + (i + 1) % m) for i in range(m)] if m > 1 else []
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
        unit = _circle(range(5), digits=10)
        pos = {v + offset: (r * x, r * y)
               for offset, r in ((0, 4.0), (5, 2.0)) for v, (x, y) in unit.items()}
        pos.update({10: (1.0, 0.0), 11: (-1.0, 0.0)})
        return self._make("Chvatal graph", 12, e, pos)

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
        return self._make("House Graph", 5, [(0, 1), (0, 2), (1, 3), (2, 3), (2, 4), (3, 4)], dict(_HOUSE_POS))

    def HouseXGraph(self):
        """The house with an X in the square.

        EXAMPLES::

            sage: graphs.HouseXGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
        """
        return self._make("House Graph", 5, [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)], dict(_HOUSE_POS))

    def DiamondGraph(self):
        """The diamond: K_4 minus an edge.

        EXAMPLES::

            sage: graphs.DiamondGraph().size()
            5
        """
        pos = {0: (0, 1), 1: (-1, 0), 2: (1, 0), 3: (0, -1)}
        return self._make("Diamond Graph", 4, [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3)], pos)

    def GridGraph(self, dims):
        """The grid graph with the given dimensions.

        EXAMPLES::

            sage: graphs.GridGraph([2, 3]).vertices(sort=True)
            [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2)]
        """
        import itertools
        dims = [int(d) for d in dims]
        name = "Grid Graph for %s" % dims
        if any(d <= 0 for d in dims):
            raise ValueError("all dimensions must be positive integers")
        if not dims:
            return Graph(name=name)
        if len(dims) == 1:
            G = self.PathGraph(dims[0])
            G.name(name)
            return G
        verts = list(itertools.product(*[range(d) for d in dims]))
        vs = set(verts)
        edges = []
        for v in verts:
            for k in range(len(dims)):
                w = tuple(v[i] + (1 if i == k else 0) for i in range(len(dims)))
                if w in vs:
                    edges.append((v, w))
        pos = {(i, j): (j, -i) for i, j in verts} if len(dims) == 2 else None
        return self._make(name, verts, edges, pos)

    def Grid2dGraph(self, m, n):
        """The m x n grid.

        EXAMPLES::

            sage: graphs.Grid2dGraph(2, 2).size()
            4
        """
        if m <= 0 or n <= 0:
            raise ValueError("parameters p and q must be positive integers")
        G = self.GridGraph([m, n])
        G._name = "2D Grid Graph"
        return G

    def CubeGraph(self, n):
        """The n-dimensional cube on the binary strings of length n.

        EXAMPLES::

            sage: graphs.CubeGraph(3).order(), graphs.CubeGraph(3).size()
            (8, 12)
        """
        import math
        n = int(n)
        if n == 0:
            raise ZeroDivisionError("division by zero")
        # Project the coordinate axes to evenly spaced unit vectors in a
        # half-circle. Add their contributions in bit order.
        axes = [(round(math.cos(math.pi * i / n), 10), round(math.sin(math.pi * i / n), 10)) for i in range(n)]
        pos = {"": (0.0, 0.0)}
        for dx, dy in axes:
            pos = {p + bit: (x + a, y + b) for p, (x, y) in pos.items()
                   for bit, a, b in (("0", 0.0, 0.0), ("1", dx, dy))}
        edges = ((v, v[:i] + "1" + v[i + 1:]) for v in pos for i, bit in enumerate(v) if bit == "0")
        return self._make("%d-Cube" % n, pos, edges, pos)

    def RandomGNP(self, n, p, seed=None):
        """A random graph G(n, p).

        An explicit seed is repeatable using Python's random stream.

        EXAMPLES::

            sage: graphs.RandomGNP(10, 0.5).order()
            10
        """
        import random as _r
        n = int(n)
        rng = _r if seed is None else _r.Random(int(seed))
        p = float(p)
        if n < 0:
            raise ValueError("The number of nodes must be positive or null.")
        if not 0 <= p <= 1:
            raise ValueError("The probability p must be in [0..1].")
        return self._make("Random graph", n, ((i, j) for i in range(n) for j in range(i + 1, n) if rng.random() < p))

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
        from _capacity import heap_figure

        if vertices not in ("strings", "integers"):
            raise ValueError("unknown type for vertices")
        # Python integers and Sage integers select different string alphabets.
        python_int = type(k) is int and isinstance(_sa().Integer, type)
        integers = vertices == "integers"
        if integers and python_int:
            raise TypeError("'int' object is not iterable")
        k, n = int(k), int(n)
        if n < 0 and not integers:
            raise ValueError("n = %d must be nonnegative" % n)
        if n < 0 and k > 1:
            raise ValueError("order must be greater than or equal to one")
        D = DiGraph(name="De Bruijn digraph (k=%d, n=%d)" % (k, n),
                    loops=True, multiedges=integers or n == 0)
        if k <= 0:
            return D
        n = max(n, 0)
        # Bound the power before computing it, then budget the actual graph.
        operation = "A De Bruijn digraph"
        lower_bits = n * (k.bit_length() - 1)
        allowance_bits = (heap_figure() // 4).bit_length()
        if lower_bits >= allowance_bits:
            _guard_graph_memory(operation, 1 << allowance_bits, "one graph")
        order = k ** n
        words = 32 * order * n if not integers else 0
        _guard_graph_memory(operation, 512 * order + 512 * order * k + words, "one graph")
        if integers:
            D.add_vertices(range(order))
            for v in range(order):
                for a in range(k):
                    D.add_edge(v, (v * k + a) % order)
        else:
            start = int(python_int)
            alphabet = tuple(str(i) for i in range(start, start + k))

            def vertex(word):
                return ("," if any(len(a) > 1 for a in word) else "").join(word)

            for word in itertools.product(alphabet, repeat=n):
                u = vertex(word)
                for a in alphabet:
                    D.add_edge(u, vertex(word[1:] + (a,)) if n else u, a)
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

        An explicit seed is repeatable using Python's random stream.

        EXAMPLES::

            sage: digraphs.RandomDirectedGNC(6).order()
            6
        """
        import random as _r
        n = int(n)
        rng = _r if seed is None else _r.Random(int(seed))
        D = DiGraph(name="Random directed GNC")
        D.add_vertex(0)
        if n > 1:
            D.add_edge(1, 0)
        for v in range(2, n):
            t = rng.randrange(v)
            D.add_edge(v, t)
            for w in list(D._adj[t]):
                D.add_edge(v, w)
        return D


graphs = _GraphGenerators()
digraphs = _DiGraphGenerators()


Graph.__module__ = "sage.graphs.graph"
DiGraph.__module__ = "sage.graphs.digraph"
