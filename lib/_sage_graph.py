"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), graphs.CycleGraph(5), ...; vertices, edges with
labels, degrees, adjacency and Laplacian matrices, distances, connected
components, printed as Sage prints them."""
import math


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



class _LabelKey:
    """A label of parallel edges in edges(sort=True): compared as Sage's
    labels are, None before a number (and a TypeError with anything else)."""

    __slots__ = ("label",)

    def __init__(self, label):
        self.label = label

    def __lt__(self, other):
        a, b = self.label, other.label
        if a is b or a == b:
            return False
        if a is None or b is None:
            x = b if a is None else a
            if (isinstance(x, int) and not isinstance(x, bool)) or hasattr(x, "parent"):
                return a is None
        return bool(a < b)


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


_GRAPH_ONLY, _DIGRAPH_ONLY = ("graph6", "sparse6", "seidel_adjacency_matrix", "Graph"), ("dig6", "DiGraph")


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


def _label_order(labels):
    """The labels of parallel edges in the order the graph lists them (and
    deletes them, the first one first): the edges without a label, then the
    others, the newest first."""
    if len(labels) == 1:
        return labels
    return [x for x in labels if x is None] + [x for x in reversed(labels) if x is not None]


def _negative(x):
    """Whether a matrix entry is negative (complex numbers are ordered by
    their real parts first, as in Sage)."""
    try:
        return bool(x < 0)
    except TypeError:
        if type(x).__name__ == "FiniteFieldElement":
            return False
        return bool(x.real() < 0 or (x.real() == 0 and x.imag() < 0))


def _check_storage(data_structure):
    if data_structure not in ("sparse", "static_sparse", "dense"):
        raise ValueError("data_structure must be equal to 'sparse', 'static_sparse' or 'dense'")


class GenericGraph:
    """Common code of Graph and DiGraph.

    EXAMPLES::

        sage: isinstance(graphs.CycleGraph(3), Graph), isinstance(digraphs.Circuit(3), DiGraph)
        (True, True)
    """

    _directed = False
    # {vertex: its place}, for the vertices there when the graph was last relabelled (_layout)
    _placed = None

    def __init__(self, data=None, pos=None, loops=None, format=None, weighted=None, data_structure="sparse",
                 vertex_labels=True, name=None, multiedges=None, convert_empty_dict_labels_to_None=None,
                 sparse=True, immutable=False, hash_labels=None):
        # (there is one storage: data_structure and sparse are checked, and
        # 'static_sparse' is an immutable graph)
        _check_storage(data_structure)
        if not sparse and data_structure != "sparse":
            raise ValueError("The 'sparse' argument is an alias for 'data_structure'. Please do not define both.")
        self._adj = {}      # v -> {w: list of labels} (out-neighbours)
        self._in = {}       # v -> {u: list of labels} (in-neighbours, directed only)
        self._loops = loops
        self._multiedges = bool(multiedges)
        self._name = "" if name is None else str(name)
        self._weighted = weighted
        self._immutable = False
        self._hash_labels = hash_labels
        # (what is no dictionary is refused where the positions are read, as in Sage)
        self._pos = dict(pos) if isinstance(pos, dict) else pos
        self._pos3 = None
        immutable = immutable or data_structure == "static_sparse"
        if data is not None or format is not None:
            format = self._fill(data, format, loops, multiedges, weighted, name, convert_empty_dict_labels_to_None, immutable)
        self._loops = bool(self._loops)
        if immutable:
            # (as Sage: edges and vertices given one by one as they come, other data as a graph lists it)
            come = format in ("list_of_edges", "vertices_and_edges", "rule")
            self._freeze(list(self._adj) if come else self._vertex_order(), sort=format != "vertices_and_edges")

    def _freeze(self, order, sort=True):
        """Make the graph immutable, with its vertices in the order given;
        with sort=True sorted, as far as list.sort() comes until it finds two
        that cannot be compared."""
        order = list(order)
        if sort:
            try:
                order.sort()
            except TypeError:
                pass
        self._placed = {v: i for i, v in enumerate(order)}
        self._immutable = True

    def _in_turn(self, edges):
        """The edges, with a new vertex for each end None: the least integer
        free when the ends are added one after the other (as in Sage for an
        immutable graph; add_edge has it before the other end is added)."""
        for e in edges:
            u, v, label = _edge_spec(e, False)
            if u is None or v is None:
                u, v = [self.add_vertices([x]) or x for x in (u, v)]
                u, v = [x[0] if type(x) is list else x for x in (u, v)]
            yield (u, v, label)

    def _fill(self, data, format, loops, multiedges, weighted, name, empty_to_none, in_turn=False):
        """The constructor's data, by its format (found from the data itself when none is given): the format."""
        if format is not None and (format not in _FORMATS or format in (_GRAPH_ONLY if self._directed else _DIGRAPH_ONLY)):
            raise ValueError("Unknown input format '%s'" % (format,))
        given = format is not None
        if not given:
            if data is None:
                return
            format = self._format_of(data)
        if format in ("Graph", "DiGraph"):
            if not isinstance(data, GenericGraph):
                raise AttributeError("%r object has no attribute 'allows_loops'" % type(data).__name__)
            if given and data._directed and not self._directed:
                raise ValueError("cannot obtain an undirected subgraph of a directed graph")
            self._from_graph(data, loops, multiedges, weighted, name)
        elif format == "int":
            self._from_int(data)
        elif format in ("graph6", "sparse6", "dig6", "string"):
            if not isinstance(data, str):
                raise ValueError("if input format is %s, then the data must be a string" % format)
            self._from_string(data, None if format == "string" else format, loops, multiedges)
        elif format in ("dict_of_dicts", "dict_of_lists"):
            self._from_adjacency(data, format, multiedges, empty_to_none)
        elif format.endswith("_matrix"):
            if not (hasattr(data, "nrows") and hasattr(data, "ncols")):
                raise AssertionError("format=%r needs a matrix" % format)
            if format == "incidence_matrix":
                self._from_incidence(data, multiedges)
            elif format == "seidel_adjacency_matrix":
                self._from_seidel(data)
            else:
                self._from_matrix(data, multiedges, format)
        elif format == "rule":
            rule = data[1]
            self._from_rule(list(data[0]), rule)
        elif format == "vertices_and_edges":
            vertices, edges = data[0], data[1]
            if in_turn:
                for v in vertices:
                    self.add_vertices([v])
            else:
                self.add_vertices(vertices)
            self.add_edges(self._in_turn(edges) if in_turn else edges)
        else:
            self.add_edges(self._in_turn(data) if in_turn else data)
        return format

    def _format_of(self, data):
        """The format of data given without one."""
        if isinstance(data, GenericGraph):
            return "Graph"
        if isinstance(data, int):
            return "int"
        if isinstance(data, str):
            return "string"  # (graph6, sparse6 or dig6: _from_string finds which)
        if isinstance(data, dict):
            if isinstance(next(iter(data.values()), None), dict):
                return "dict_of_dicts"
            if any(isinstance(row, str) or not hasattr(row, "__iter__") for row in data.values()):
                raise ValueError("This input cannot be turned into a graph")
            return "dict_of_lists"
        if hasattr(data, "nrows") and hasattr(data, "ncols"):
            square = data.nrows() == data.ncols()
            return "adjacency_matrix" if square and (self._directed or data.is_symmetric()) else "incidence_matrix"
        if isinstance(data, (list, tuple)) and len(data) == 2 and callable(data[1]):
            return "rule"
        if isinstance(data, list):
            # (two lists, the second one empty or starting with an edge, are vertices and edges)
            pair = len(data) == 2 and isinstance(data[0], list) and isinstance(data[1], list) \
                and (not data[1] or isinstance(data[1][0], (list, tuple, str)))
            return "vertices_and_edges" if pair else "list_of_edges"
        raise ValueError("This input cannot be turned into a graph")

    def _from_int(self, data):
        from operator import index
        if data < 0:
            raise ValueError("The number of vertices cannot be strictly negative!")
        if not isinstance(data, int) and _sa().parent(data) is _sa().QQ and data.denominator() == 1:
            data = data.numerator()
        n = index(data)
        _guard_graph_memory("A graph on %d vertices" % n, 256 * n, "one graph")
        self.add_vertices(range(n))

    def _from_graph(self, data, loops, multiedges, weighted, name):
        if loops is None:
            self._loops = data._loops
        if multiedges is None:
            self._multiedges = data._multiedges
        if weighted is None:
            self._weighted = data._weighted
        if self._hash_labels is None:
            self._hash_labels = data._hash_labels
        has_loops = any(v in row for v, row in data._adj.items())
        if self._directed and has_loops and loops is False:
            # (a Graph leaves the loops out)
            raise ValueError("the digraph was built with loops=False but input data has a loop")
        if self._directed and multiedges is False and data._has_parallel_edges():
            raise ValueError("no multiple edges but input digraph has multiple edges")
        if self._directed == data._directed and (self._multiedges or not data._has_parallel_edges()):
            self._adj, self._in = _copied(data._adj, data._in, data._directed)
            order, places = data._layout()
            if places is not None:
                # (the vertices are added as the graph lists them)
                self._adj, self._in = ({v: rows[v] for v in order} for rows in (self._adj, self._in))
            if has_loops and loops is False:
                for v in self._adj:
                    self._adj[v].pop(v, None)
        else:
            self.add_vertices(data._vertex_order())
            orient_both = self._directed and not data._directed
            for u, v, labels in data._edge_buckets(by_tail=data._directed and not self._multiedges):
                if u == v and loops is False:
                    continue
                if not self._multiedges and len(labels) > 1:
                    # (one edge is left: one without a label if there is one, else a digraph's first or a graph's last)
                    labels = [None] if any(x is None for x in labels) else labels[:1] if data._directed else labels[-1:]
                reverse = orient_both and (u != v or data._multiedges)
                if multiedges is False and u == v and reverse:
                    raise ValueError("no multiple edges but input digraph has multiple edges")
                for label in labels:
                    self._add_edge(u, v, label)
                    if reverse:
                        self._add_edge(v, u, label)
        if name is None:
            self._name = data._name
        if data._pos is not None:
            # (the graph's own positions win over pos=)
            if not isinstance(data._pos, dict):
                raise TypeError("the positions must be a dictionary {vertex: (x, y)}")
            self._pos = {v: p for v, p in data._pos.items() if v in data._adj}

    def _found_loop(self, message):
        """A loop in the constructor's data: allowed unless loops=False was given."""
        if self._loops is None:
            self._loops = True
        elif not self._loops:
            raise ValueError(message)

    def _from_rule(self, vertices, rule):
        self.add_vertices(vertices)
        if vertices and not callable(rule):
            raise TypeError("%r object is not callable" % type(rule).__name__)
        for i, u in enumerate(vertices):
            for v in vertices if self._directed else vertices[i:]:
                if u == v and self._loops is False and not self._directed:
                    continue
                if rule(u, v):
                    if u == v:
                        self._found_loop("cannot add edge from %r to %r in graph without loops" % (u, v))
                    self._add_edge(u, v, None)

    def _from_adjacency(self, data, format, multiedges, empty_to_none):
        """The rows of a dictionary: {vertex: {neighbour: label}} or
        {vertex: neighbours}. A vertex None is a new one, and so is each end
        None of an edge."""
        nested = format == "dict_of_dicts"
        if isinstance(data, GenericGraph):
            raise (ValueError if nested else TypeError)("a graph is no dictionary")
        if nested:
            if any(not isinstance(data[u], dict) for u in data):
                raise ValueError("input dict must be a consistent format")
            rows = list(data.items())
        else:
            dict(data)  # (a TypeError or ValueError for what is no mapping, nor pairs)
            data.values()
            rows = [(u, row if isinstance(row, (dict, str)) or not hasattr(row, "__iter__") else list(row)) for u, row in data.items()]
        self.add_vertices(dict.fromkeys(u for part in ((u for u, _ in rows), (v for _, row in rows for v in row)) for u in part))
        for u, row in rows:
            if u in row:
                self._found_loop("the graph was built with loops=False but input %s has a loop at %s" % ("M" if nested else "D", u))
        adj = self._adj
        if nested:
            if multiedges is None:
                multiedges = any(row for _, row in rows) and all(isinstance(labels, list) for _, row in rows for labels in row.values())

            def read(label):
                return None if empty_to_none and isinstance(label, dict) and not label else label
            for u, row in rows:
                for v, labels in row.items():
                    if multiedges:
                        if not isinstance(labels, list):
                            raise ValueError("dict of dicts for multigraph must be in the format {v: {u: list}}")
                        if labels and (self._directed or u is None or v is None or v not in adj[u]):
                            self._multiedges = True
                            for label in labels:
                                self._add_edge(u, v, read(label))
                    else:
                        self._add_edge(u, v, read(labels))
            return
        back = self._in if self._directed else adj
        for u, row in rows:
            counts = dict.fromkeys(row, 1)
            if len(counts) < len(row):
                counts = dict.fromkeys(row, 0)
                for v in row:
                    counts[v] += 1
                    if counts[v] > 1 and multiedges is False:
                        raise ValueError("non-multigraph got several edges %r" % ((u, v),))
                self._multiedges = True
            there = {} if u is None else adj[u]
            for v, count in counts.items():
                if count == 1 and u is not None and v is not None and v not in there and v != u:
                    there[v] = back[v][u] = [None]
                elif self._directed or u is None or v is None or v not in there:
                    for _ in range(count):
                        self._add_edge(u, v, None)

    def _from_matrix(self, data, multiedges, format):
        """The adjacency matrix: whole numbers count parallel edges, and other
        entries (or a negative one) are weights. The whole matrix decides,
        though an undirected graph's edges are those of the upper triangle."""
        nrows, ncols = data.nrows(), data.ncols()
        if format == "weighted_adjacency_matrix":
            if self._weighted is False:
                raise ValueError("Format was weighted_adjacency_matrix but weighted was False.")
            self._weighted = True
        if not self._loops:
            for i in range(nrows):
                if i >= ncols:
                    raise IndexError("matrix index out of range")
                if data[i, i]:
                    self._found_loop("the adjacency matrix of a non-weighted graph must have zeroes on the diagonal")
                    break
        self.add_vertices(range(nrows))
        entries = [(u, v, data[u, v]) for u in range(nrows) for v in range(ncols) if data[u, v]]
        counted = False

        def whole(w):
            if type(w).__name__ == "FiniteFieldElement" and w.is_in_prime_field():
                return int(w.to_integer())  # (2 in GF(9); its generator is a TypeError)
            return int(w)
        if not self._weighted:
            try:
                # (no complex number is a count, though it be real)
                numbers = [whole(w) for _, _, w in entries
                           if type(w).__name__ not in ("complex", "ComplexNumber", "ComplexDoubleElement")]
                if len(numbers) == len(entries) and all(c == w for c, (_, _, w) in zip(numbers, entries)):
                    entries = [(u, v, c) for (u, v, _), c in zip(entries, numbers)]
                    counted = all(c >= 0 for c in numbers)
            except (TypeError, ValueError, OverflowError, NotImplementedError, AttributeError):
                pass
            if not counted:
                if self._weighted is False:
                    raise ValueError("the adjacency matrix of a non-weighted graph must have only nonnegative integer entries")
                self._weighted = not self._directed
        if counted and multiedges is None:
            self._multiedges = any(c > 1 for _, _, c in entries)
        if not self._directed:
            entries = [e for e in entries if e[0] <= e[1]]
        if not counted:
            self.add_edges(entries)
            return
        if self._multiedges:
            _guard_graph_memory("A graph from an adjacency matrix",
                                320 * len(entries) + 16 * sum(c for _, _, c in entries), "one graph")
        for u, v, count in entries:
            for _ in range(count if self._multiedges else 1):
                self.add_edge(u, v)

    def _from_incidence(self, data, multiedges):
        """One edge per column: its two ends' rows hold 1 and 1, a loop's row 2;
        or, in every column, -1 and 1 (an orientation, tail to head)."""
        rows, columns = range(data.nrows()), range(data.ncols())
        negative = {(i, j) for i in rows for j in columns if _negative(data[i, j])}
        edges = []
        for j in columns:
            ends = [i for i in rows if data[i, j]]
            values = [data[i, j] for i in ends]
            tails = [i for i in ends if (i, j) in negative]
            if self._directed and not tails and len(ends) == 2 and values[0] == -1 and values[0] == 1:
                tails = ends[:1]  # (characteristic 2; in GF(7) nothing says which of 1 and -1 = 6 is the tail)
            arrow = len(ends) == 2 and len(tails) == 1 and all(data[i, j] == (-1 if i in tails else 1) for i in ends)
            if self._directed:
                if not ends:
                    continue  # (a directed loop's column, -1 + 1 = 0, doesn't say where it is)
                if not arrow:
                    raise ValueError("each column represents an edge: -1 goes to 1")
                edges.append((tails[0], ends[0] if ends[1] == tails[0] else ends[1]))
                continue
            if negative and len(ends) == 1:
                raise ValueError("column %s of the (oriented) incidence matrix contains only one nonzero value" % j)
            if len(ends) not in (1, 2) or (len(ends) == 2 and not (arrow if negative else values[0] == values[1] == 1)):
                raise ValueError("there must be one or two nonzero entries per column in an incidence matrix, got entries %s in column %s" % (values, j))
            if len(ends) == 1:
                if values[0] != 2:
                    raise ValueError("each column of a non-oriented incidence matrix must sum to 2, but column %s does not" % j)
                self._found_loop("cannot add edge from %s to %s in graph without loops" % (ends[0], ends[0]))
            edges.append((ends[0], ends[-1]))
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
        self._weighted = False
        self.add_vertices(range(n))
        self.add_edges((i, j) for i in range(n) for j in range(i + 1, n) if rows[i][j] == -1)

    def _from_string(self, text, format, loops, multiedges):
        """A graph6 or sparse6 string (dig6 for a digraph): its first line.
        A header is read when no format is given, and it says the format; a
        sparse6 string's first character, a colon, is skipped unread."""
        text = text.split("\n", 1)[0]
        if format is None:
            for header in ((">>dig6<<",) if self._directed else (">>graph6<<", ">>sparse6<<")):
                if text.startswith(header):
                    text, format = text[len(header):], header[2:-2]
        sparse = format == "sparse6" or (format is None and not self._directed and text[0] == ":")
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
            self._check_mutable()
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
        """Add several vertices; for each None among them a new one, after
        the others: the list of these is returned, if there are any.

        EXAMPLES::

            sage: G = Graph(); G.add_vertices([1, 2]); G.order()
            2
            sage: G.add_vertices([None, 0, None]); G.order()
            [3, 4]
            5
        """
        self._check_mutable()
        adj, inn = self._adj, self._in
        new = 0
        for v in vs:
            if v is None:
                new += 1
            elif v not in adj:
                adj[v] = {}
                inn[v] = {}
        if not new:
            return None
        added, v = [], 0
        for _ in range(new):
            while v in adj:
                v += 1
            adj[v] = {}
            inn[v] = {}
            added.append(v)
        return added

    def add_edge(self, u, v=None, label=None):
        """Add an edge (u, v) with an optional label, given as two vertices or
        as one pair or (u, v, label) triple; an end None is a new vertex, the
        least of 0, 1, 2, ... that is not in the graph yet (so that it can be
        the other end, if that is new too).

        EXAMPLES::

            sage: G = Graph(); G.add_edge(1, 2); G.edges(sort=True)
            [(1, 2, None)]
            sage: G.add_edge(None, 1); G.edges(sort=True, labels=False)
            [(0, 1), (1, 2)]
            sage: G.add_edge((1, 3), label='a'); G.edge_label(1, 3)
            'a'
            sage: G.add_edge(1, 1)
            Traceback (most recent call last):
            ...
            ValueError: cannot add edge from 1 to 1 in graph without loops
        """
        if v is None and hasattr(u, "__len__"):
            # (a pair with a label of its own is a triple; a triple has its label already)
            n = len(u)
            if n == 2 or (n == 3 and label is None):
                u, v, own = _edge_spec(u, True)
                label = own if n == 3 else label
        self._add_edge(u, v, label)

    def _add_edge(self, u, v, label):
        self._check_mutable()
        if u is None:
            u = self.add_vertex()
        if v is None:
            v = self.add_vertex()
        adj, inn = self._adj, self._in
        for x in (u, v):
            if x not in adj:
                adj[x] = {}
                inn[x] = {}
        if u == v and not self._loops:
            raise ValueError("cannot add edge from %r to %r in graph without loops" % (u, v))
        if self._multiedges and v in adj[u]:
            adj[u][v].append(label)
        else:
            # (one list for the edge, shared by both of its ends' rows)
            adj[u][v] = (inn if self._directed else adj)[v][u] = [label]

    def add_edges(self, edges):
        """Add several edges: pairs or (u, v, label) triples.

        EXAMPLES::

            sage: G = Graph(); G.add_edges([(1, 2), (2, 3)]); G.size()
            2
            sage: G = Graph(); G.add_edges([((1, 2), (3, 4), 'a')]); G.edges(sort=True)
            [((1, 2), (3, 4), 'a')]
        """
        self._check_mutable()
        adj, inn = self._adj, self._in
        back = inn if self._directed else adj
        plain = not self._multiedges
        for e in edges:
            if type(e) is tuple and len(e) == 3:
                u, v, label = e
            else:
                u, v, label = _edge_spec(e, False)
            # (_add_edge, unrolled for a new edge between two vertices there)
            if plain and u in adj and v in adj and u != v and u is not None and v is not None:
                adj[u][v] = back[v][u] = [label]
            else:
                self._add_edge(u, v, label)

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
        if v is None and label is None:
            u, v, label = _edge_spec(u, True)
        self._delete_edge(u, v, label)

    def _delete_edge(self, u, v, label):
        labels = self._adj.get(u, {}).get(v)
        if labels is None:
            return
        if label is None:
            # (of parallel edges, one without a label if there is one, else the newest)
            label = _label_order(labels)[0]
        for i in range(len(labels) - 1, -1, -1):
            if labels[i] is label or labels[i] == label:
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
            self._delete_edge(*_edge_spec(e, False))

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
        for pos in (self._pos, self._pos3):
            if isinstance(pos, dict):
                pos.pop(v, None)
        if self._placed is not None:
            self._placed.pop(v, None)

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
        vs = [v for v in self._vertex_order() if (degree is None or self.degree(v) == degree)
              and (vertex_property is None or vertex_property(v))]
        if sort:
            return _sorted(vs) if key is None else sorted(vs, key=key)
        return vs

    def __iter__(self):
        return iter(self._vertex_order())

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

    def _layout(self):
        """(the vertices in the order the graph lists them, {vertex: its
        place}, or None if the vertices are places themselves).

        A place is a number: an integer below max(10, order) is its own, if
        that is still free when it is added, and any other vertex has the
        first free one. The latter are listed first, as they were added, and
        then the integers, 0, 1, 2, ... Vertices keep their places and their
        order when they are relabelled. An immutable graph's places are the
        numbers of its vertices in the order that _freeze gave them."""
        adj, placed = self._adj, self._placed
        n = max(10, len(adj))
        if not placed and all(isinstance(v, int) and 0 <= v < n for v in adj):
            return sorted(adj), None
        ids, used, others, numbers, free = {}, set(), [], [], 0
        for v, place in (placed or {}).items():
            ids[v] = place
            used.add(place)
            others.append(v)
        for v in adj:
            if v in ids:
                continue
            if isinstance(v, int) and 0 <= v < n and v not in used:
                ids[v] = v
                numbers.append(v)
            else:
                while free in used:
                    free += 1
                ids[v] = free
                others.append(v)
            used.add(ids[v])
        return others + sorted(numbers), ids

    def _vertex_order(self):
        """The vertices in the order the graph lists them, which also chooses
        among them (the default root of a digraph's spanning trees, the label
        kept of two opposite edges)."""
        return self._layout()[0]

    def _listed(self, vertices=None, sort_vertices=True, ignore_direction=False):
        """[(u, v, labels)] in the order in which edges() lists them unsorted:
        by the vertices' order, then by the neighbours' places; vertices is
        None or a set. With ignore_direction a digraph's edges leaving the
        vertices, and then those entering them: an edge between two of them
        is there twice."""
        order, ids = self._layout()
        place = None if ids is None else ids.__getitem__
        rows = order if vertices is None else [u for u in order if u in vertices]
        adj = self._adj
        if self._directed:
            out = [(u, v, adj[u][v]) for u in rows for v in sorted(adj[u], key=place)]
            if ignore_direction:
                out += [(u, v, adj[u][v]) for v in rows for u in sorted(self._in[v], key=place)]
            return out
        out, seen = [], set()
        for u in rows:
            for v in sorted(adj[u], key=place):
                if (v in seen) if vertices is not None else (v < u if ids is None else ids[v] < ids[u]):
                    continue
                if self._immutable:
                    out.append((u, v, adj[u][v]))  # (the end listed first is first, whatever sort_vertices says)
                    continue
                if sort_vertices:
                    try:
                        if u < v:
                            out.append((u, v, adj[u][v]))
                            continue
                    except TypeError:
                        pass
                out.append((v, u, adj[u][v]))
            seen.add(u)
        return out

    def _edge_buckets(self, sort_vertices=True, by_tail=False):
        """[(u, v, labels)], the labels of all edges from u to v together (a
        digraph's with by_tail in _vertex_order of the tails)."""
        if self._directed:
            rows = [(u, self._adj[u]) for u in self._vertex_order()] if by_tail else self._adj.items()
            return [(u, v, labels) for u, row in rows for v, labels in row.items()]
        # (each edge at the first of its ends)
        out, seen = [], set()
        for u, row in self._adj.items():
            for v, labels in row.items():
                if v in seen:
                    continue
                swap = False
                if sort_vertices:
                    try:
                        swap = v < u
                    except TypeError:
                        swap = repr(v) < repr(u)
                out.append((v, u, labels) if swap else (u, v, labels))
            seen.add(u)
        return out

    def _has_parallel_edges(self):
        return self._multiedges and any(len(labels) > 1 for row in self._adj.values() for labels in row.values())

    def edges(self, vertices=None, labels=True, sort=False, key=None, ignore_direction=False, sort_vertices=True):
        """The edges (u, v, label), in the graph's own order; with sort=True
        sorted, parallel ones by their labels (a TypeError if they cannot be
        compared, as in Sage), or by a key.

        With ``vertices``, only the edges with an end among them (in a
        digraph, those leaving them). With ignore_direction=True a digraph
        lists the edges leaving the vertices and then those entering them,
        so an edge from one of them to another twice, as in Sage. An edge of
        a graph has its smaller end first, unless sort_vertices=False.

        EXAMPLES::

            sage: graphs.CycleGraph(4).edges(sort=True)
            [(0, 1, None), (0, 3, None), (1, 2, None), (2, 3, None)]
            sage: graphs.CycleGraph(4).edges(sort=True, labels=False)
            [(0, 1), (0, 3), (1, 2), (2, 3)]
            sage: G = Graph([(0, 1, 1), (0, 1, 2)], multiedges=True)
            sage: G.edges(), G.edges(sort=True)
            ([(0, 1, 2), (0, 1, 1)], [(0, 1, 1), (0, 1, 2)])
            sage: DiGraph([(0, 1)]).edges([1], ignore_direction=True)
            [(0, 1, None)]
        """
        if key is not None and not sort:
            raise ValueError("sort keyword is not True, yet a key function is given")
        if vertices is not None:
            vertices = {vertices} if self._has(vertices) else {v for v in vertices if self._has(v)}
        out = self._listed(vertices, sort_vertices, ignore_direction)
        parallel = self._multiedges or (ignore_direction and self._directed)
        if self._multiedges:
            out = [(u, v, label) for u, v, bucket in out for label in _label_order(bucket)]
        else:
            out = [(u, v, bucket[0]) for u, v, bucket in out]
        if not labels:
            out = [(a, b) for a, b, _ in out]
        if key is not None:
            out.sort(key=key)
        elif sort:
            out.sort(key=lambda e: (e[0], e[1]))
            if parallel and labels:
                at = 0
                while at < len(out):
                    end = at + 1
                    while end < len(out) and out[end][:2] == out[at][:2]:
                        end += 1
                    if end > at + 1:
                        out[at:end] = sorted(out[at:end], key=lambda e: _LabelKey(e[2]))
                    at = end
        return out

    def _sorted_edges(self):
        """The edges by their ends, parallel ones by their labels, in an order
        for every kind of vertex and label."""
        out = [(u, v, label) for u, v, bucket in self._listed() for label in (_sorted(bucket) if len(bucket) > 1 else bucket)]
        if self._immutable and not self._directed:
            for i, (u, v, label) in enumerate(out):
                try:
                    if v < u:
                        out[i] = (v, u, label)
                except TypeError:
                    pass
        try:
            out.sort(key=lambda e: (e[0], e[1]))
        except TypeError:
            out.sort(key=lambda e: (repr(e[0]), repr(e[1])))
        return out

    def edge_iterator(self, vertices=None, labels=True, ignore_direction=False, sort_vertices=True):
        """An iterator over edges(), with the same options.

        EXAMPLES::

            sage: next(graphs.CycleGraph(4).edge_iterator())
            (0, 1, None)
        """
        return iter(self.edges(vertices, labels, False, None, ignore_direction, sort_vertices))

    def size(self):
        """The number of edges.

        EXAMPLES::

            sage: graphs.PetersenGraph().size()
            15
        """
        rows = self._adj.values()
        ends = sum(sum(map(len, row.values())) for row in rows) if self._multiedges else sum(map(len, rows))
        if not self._directed:
            loops = sum(len(row[v]) for v, row in self._adj.items() if v in row)
            ends = (ends + loops) // 2
        return _sa().Integer(ends)

    num_edges = n_edges = size

    def has_edge(self, u, v=None, label=None):
        """Whether (u, v) is an edge.

        EXAMPLES::

            sage: graphs.CycleGraph(4).has_edge(0, 1), graphs.CycleGraph(4).has_edge(0, 2)
            (True, False)
        """
        if v is None and label is None:
            u, v, label = _edge_spec(u, True)
        labels = self._adj.get(u, {}).get(v)
        return labels is not None and (label is None or label in labels)

    def edge_label(self, u, v):
        """The label of the edge (u, v), or the list of the parallel edges'
        labels if the graph allows them.

        EXAMPLES::

            sage: DiGraph({0: {1: 'a'}}).edge_label(0, 1)
            'a'
            sage: Graph(2).edge_label(0, 1)
            Traceback (most recent call last):
            ...
            LookupError: (0, 1) is not an edge of the graph.
        """
        self._need_edge(u, v)
        labels = self._adj[u][v]
        return list(_label_order(labels)) if self._multiedges else labels[0]

    def _need_edge(self, u, v):
        for x in (u, v):
            if x not in self._adj:
                raise LookupError("(%s) is not a vertex of the graph." % (x,))
        if v not in self._adj[u]:
            raise LookupError("(%s, %s) is not an edge of the graph." % (u, v))

    def edges_incident(self, vertices=None, labels=True, sort=False):
        """The edges at the given vertex (or vertices): those of edges() that
        contain it (out-edges for a digraph).

        EXAMPLES::

            sage: graphs.PetersenGraph().edges_incident(5, labels=False)
            [(0, 5), (5, 7), (5, 8)]
            sage: DiGraph({0: [1, 2], 2: [0]}).edges_incident(2)
            [(2, 0, None)]
        """
        return self.edges(vertices, labels, sort)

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
        """The degree of v, or the list of the degrees of vertices (those that
        are not in the graph are left out), or {vertex: degree} with
        labels=True.

        EXAMPLES::

            sage: graphs.CycleGraph(5).degree(), graphs.CycleGraph(5).degree(0)
            ([2, 2, 2, 2, 2], 2)
            sage: graphs.PathGraph(3).degree([0, 1], labels=True)
            {0: 1, 1: 2}
        """
        Integer = _sa().Integer

        def count(row):
            return sum(map(len, row.values())) if self._multiedges else len(row)

        def deg(v):
            row = self._adj[v]
            return Integer(count(row) + (count(self._in[v]) if self._directed else len(row[v]) if v in row else 0))
        if vertices is None:
            vs = self._vertex_order()
        elif self._has(vertices):
            return {vertices: deg(vertices)} if labels else deg(vertices)
        else:
            vs = [v for v in vertices if self._has(v)]
        return {v: deg(v) for v in vs} if labels else [deg(v) for v in vs]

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
        out-trees rooted at root_vertex (default: the least of the vertices
        0, 1, 2, ..., or the first added if some are not integers), each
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
        # (an undirected graph's root_vertex is unused)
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
            index = vertices.index(self._vertex_order()[0])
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
            if not multiple_edges:
                out[v] = {w: _label_order(neighbors[w])[-1] for w in vs} if edge_labels else vs
                continue
            # (a loop has two ends at its vertex, and is there twice)
            ends = {w: [label for label in _label_order(neighbors[w]) for _ in range(1 if self._directed or w != v else 2)] for w in vs}
            out[v] = ends if edge_labels else [w for w in vs for _ in ends[w]]
        return out

    def _check_ends(self, *vertices):
        for v in vertices:
            if not self._has(v):
                raise ValueError("vertex '%s' is not in the (di)graph" % (v,))

    def _weights(self):
        """(the edges' weights by their ends, None if the labels are the
        weights as they are; whether one of them, not a loop's, is negative)."""
        plain, negative = True, False
        for x, row in self._adj.items():
            for y, labels in row.items():
                for label in labels:
                    if type(label) is not int and label is not None and not isinstance(label, (int, float)):
                        plain = False
                    elif label is not None and label < 0 and x != y:
                        negative = True
            if not plain:
                break
        if plain:
            return None, negative
        weights, negative = {}, False
        for a, b, labels in self._edge_buckets():
            # (parallel edges in the order listed, which decides about NaN: it is the least only if it comes first)
            found = [_edge_weight(a, b, label) for label in _label_order(labels)]
            weights[a, b] = found[0] if len(found) == 1 else min(found, key=_ByValue)
            negative = negative or (a != b and _less(weights[a, b], 0))
            if not self._directed:
                weights[b, a] = weights[a, b]
        return weights, negative

    def _dijkstra(self, u, target):
        """(distance, predecessor) from u, as far as the target, with the edge
        labels as weights (1 for an edge without one). Loops are on no
        shortest path; another edge of negative weight that u reaches is a
        ValueError."""
        import heapq
        weights, negative = self._weights()
        dist, prev, done = {u: 0}, {u: None}, set()
        symbolic = weights is not None and any(type(w).__name__ == "Expression" for w in weights.values())
        heap, k = [(_ByValue(0) if symbolic else 0, 0, u)], 0
        while heap:
            d, _, x = heapq.heappop(heap)
            if symbolic:
                d = d.value
            if x in done:
                continue
            if x == target and not negative:
                break
            done.add(x)
            for y, labels in self._adj[x].items():
                if y in done and not negative:
                    # (y may be settled at more than d + weight, computed: inexact
                    # addition rounds; reopening it would close a cycle in prev)
                    continue
                if weights is not None:
                    weight = weights[x, y]
                else:
                    weight = labels[0] if len(labels) == 1 else min(1 if label is None else label for label in _label_order(labels))
                    if weight is None:
                        weight = 1
                if negative and x != y and _less(weight, 0):
                    raise ValueError("the graph contains an edge with negative weight")
                if y in done:
                    continue
                try:
                    candidate = d + weight
                except OverflowError:
                    # (a float and an exact number beyond every float)
                    candidate = float("inf")
                if y not in dist or (_less(candidate, dist[y]) if symbolic else candidate < dist[y]):
                    dist[y], prev[y] = candidate, x
                    k += 1
                    heapq.heappush(heap, (_ByValue(candidate) if symbolic else candidate, k, y))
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
        if u == v:
            return _sa().Integer(0)
        if by_weight:
            dist, _ = self._dijkstra(u, v)
            if v not in dist:
                return _sa().infinity
            return float("nan") if isinstance(dist[v], float) and dist[v] != dist[v] else dist[v]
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
        if by_weight and u != v:
            dist, prev = self._dijkstra(u, v)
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

    def _new_immutable(self, data_structure, sparse, immutable, other=False):
        """Whether a new graph made from this one is immutable, by the
        arguments of copy(), to_directed() and to_undirected(): as this one
        is, unless one of them is given (other: a further one is)."""
        if data_structure is not None:
            if immutable is not None or sparse is not None:
                raise ValueError("you cannot define 'immutable' or 'sparse' when 'data_structure' has a value")
            _check_storage(data_structure)
            return data_structure == "static_sparse"
        if immutable is None and sparse is None and not other:
            return self._immutable
        return bool(immutable)

    def copy(self, weighted=None, data_structure=None, sparse=None, immutable=None, hash_labels=None):
        """A copy: immutable=True for one that cannot be changed (and has a
        hash), False for one that can; by default, as the graph itself.
        weighted=True makes the copy's labels its weights. (There is one
        storage: of data_structure only 'static_sparse', an immutable graph,
        changes anything.)

        EXAMPLES::

            sage: G = graphs.CycleGraph(4); H = G.copy(); H.add_edge(0, 2); G.size(), H.size()
            (4, 5)
            sage: Graph([(0, 1, 3)]).copy(weighted=True).spanning_trees_count()
            3
        """
        frozen = self._new_immutable(data_structure, sparse, immutable, weighted is not None or hash_labels is not None)
        H = type(self).__new__(type(self))
        GenericGraph.__init__(H, self, weighted=weighted, immutable=frozen, hash_labels=hash_labels)
        if frozen and self._immutable and weighted is None and hash_labels is None:
            H._freeze(self._placed, sort=False)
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

    def get_pos(self, dim=2):
        """The vertices' positions, {vertex: (x, y)}, or None if a vertex has
        none, or not two coordinates. With dim=3 those that set_pos(..., dim=3)
        gave, with three.

        EXAMPLES::

            sage: graphs.CycleGraph(4).get_pos()[0]
            (0.0, 1.0)
            sage: Graph([(0, 1)]).get_pos() is None
            True
            sage: G = graphs.CycleGraph(4); G.add_vertex(4); G.get_pos() is None
            True
            sage: Graph(1, pos={0: (1, 2, 3)}).get_pos() is None
            True
        """
        if dim not in (2, 3):
            raise ValueError("dim must be 2 or 3")
        pos = self._pos if dim == 2 else self._pos3
        if pos is None:
            return None
        if not isinstance(pos, dict):
            raise TypeError("the positions must be a dictionary {vertex: (x, y)}")
        pos = {v: p for v, p in pos.items() if v in self._adj}
        # (without dim coordinates for every vertex the graph has no positions)
        if len(pos) != len(self._adj) or any(len(p) != dim for p in pos.values()):
            pos = None
        if dim == 2:
            self._pos = pos
        else:
            self._pos3 = pos
        return None if pos is None else dict(pos)

    def set_pos(self, pos, dim=2):
        """Set the vertices' positions, {vertex: (x, y)}, or {vertex:
        (x, y, z)} with dim=3; None changes nothing.

        EXAMPLES::

            sage: G = Graph([(0, 1)]); G.set_pos({0: (0, 0), 1: (1, 0)}); G.get_pos()
            {0: (0, 0), 1: (1, 0)}
            sage: G = Graph(1); G.set_pos({0: (1, 2, 3)}, dim=3); G.get_pos(dim=3)
            {0: (1, 2, 3)}
        """
        if pos is None:
            return
        if not isinstance(pos, dict):
            raise ValueError("pos must be a dictionary whose keys are vertices and values the positions")
        if dim not in (2, 3):
            raise ValueError("dim must be 2 or 3")
        if dim == 2:
            self._pos = dict(pos)
        else:
            self._pos3 = dict(pos)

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
        """Set the label of the edge (u, v). Where there is no such edge, a
        graph without multiple edges is left as it is, and one that allows
        them raises LookupError, as in Sage.

        EXAMPLES::

            sage: G = Graph([(1, 2)]); G.set_edge_label(1, 2, "a"); G.edges(sort=True)
            [(1, 2, 'a')]
        """
        if self._immutable:
            raise ValueError("graph is immutable; please change a copy instead (use function copy())")
        labels = self._adj.get(u, {}).get(v)
        if labels is None:
            if self._multiedges:
                self._need_edge(u, v)
            return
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
        # (the labels are read if hash_labels says so, and by default for a
        # weighted graph, as equality reads them; those of parallel edges in any order)
        labelled = self._weighted if self._hash_labels is None else self._hash_labels

        def labels(bucket):
            counts = {}
            for label in bucket:
                counts[label] = counts.get(label, 0) + 1
            return frozenset(counts.items())
        return hash((self._directed, frozenset(self._adj), frozenset(
            ((u, v) if self._directed else frozenset((u, v)), labels(bucket) if labelled else None)
            for u, v, bucket in self._edge_buckets(False))))

    def relabel(self, perm=None, inplace=True, return_map=False, check_input=True, complete_partial_function=True,
                immutable=None):
        """Relabel the vertices 0..n-1, in the graph's order, or by a list
        (for the vertices in sorted order), a dictionary (a vertex that is not
        in it keeps its label, or is a KeyError with
        complete_partial_function=False) or a function. return_map=True gives
        the dictionary too, and immutable is that of the new graph. (Two
        vertices never get one label, whatever check_input says.)

        EXAMPLES::

            sage: G = graphs.GridGraph([2, 2]); G.relabel(); G.vertices(sort=True)
            [0, 1, 2, 3]
            sage: Graph(2).relabel({0: 1})
            Traceback (most recent call last):
            ...
            NotImplementedError: Non injective relabeling
        """
        if inplace and immutable:
            raise ValueError("To make an immutable copy use inplace=False")
        if inplace and self._immutable:
            raise TypeError("to relabel an immutable graph use inplace=False")
        # (an immutable graph is copied to a mutable one, which is relabelled)
        vs, ids = (self.copy(immutable=False) if self._immutable else self)._layout()
        if perm is None:
            perm = {v: i for i, v in enumerate(vs)}
        elif isinstance(perm, dict):
            perm = dict(perm)
        elif callable(perm):
            perm = {v: perm(v) for v in vs}
        else:
            perm = dict(zip(sorted(vs), perm))
        for v in vs:
            if v not in perm:
                if not complete_partial_function:
                    raise KeyError(v)
                perm[v] = v
        # (as in Sage, the dictionary's entries for what is no vertex count too)
        if len(set(perm.values())) != len(perm):
            raise NotImplementedError("Non injective relabeling")

        H = self if inplace else self.copy(immutable=immutable)
        adj = {perm[v]: {perm[w]: bundle for w, bundle in H._adj[v].items()} for v in vs}
        inn = {perm[v]: {perm[w]: bundle for w, bundle in H._in[v].items()} for v in vs}
        pos = H.get_pos()
        pos = None if pos is None else {perm[v]: p for v, p in pos.items()}
        pos3 = H.get_pos(dim=3)
        H._adj, H._in, H._pos = adj, inn, pos
        H._pos3 = None if pos3 is None else {perm[v]: p for v, p in pos3.items()}
        places = {perm[v]: v if ids is None else ids[v] for v in vs}
        H._placed = None if all(v == i for (v, i) in places.items()) and list(places) == sorted(places) else places
        if inplace:
            return perm if return_map else None
        if H._immutable:
            H._placed = None
            H._freeze(H._vertex_order())
        return (H, perm) if return_map else H


def _copied(adj, inn, directed):
    """Copies of a graph's two dictionaries of rows, with label lists of their
    own (one for each edge, shared by its two rows as in the graph)."""
    if directed:
        out = {v: {w: list(labels) for w, labels in row.items()} for v, row in adj.items()}
        return out, {v: {u: out[u][v] for u in row} for v, row in inn.items()}
    out = {}
    for v, row in adj.items():
        out[v] = {w: out[w][v] if w in out else list(labels) for w, labels in row.items()}
    return out, {v: {} for v in adj}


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
    try:
        return _real_number(label)
    except (TypeError, ValueError, OverflowError, NotImplementedError, AttributeError):
        raise ValueError("the weight function cannot find the weight of %r" % ((u, v, label),)) from None


def _real_number(x):
    """A label or weight as a real number of any size, exact if it is, that
    can be compared: itself, a residue's lift, an interval's midpoint, the
    number that a constant polynomial is, or NaN as a float. A TypeError or
    ValueError for all else: a string, x, I, an element of GF(9) or Qp(5)."""
    if isinstance(x, (int, float)):
        return x
    if type(x) is complex or isinstance(x, (str, bytes)) or not hasattr(x, "__add__"):
        raise TypeError("%r is no real number" % (x,))
    sa = _sa()
    if sa.parent(x) is sa.QQ:
        return x
    kind = type(x)
    if kind.__name__ in ("ComplexNumber", "ComplexDoubleElement"):
        if x.imag():
            raise TypeError("%r is no real number" % (x,))
        return _real_number(x.real())
    if kind.__name__ in ("Polynomial", "MPolynomial"):
        if x.degree() > 0 or x.parent().characteristic():
            raise TypeError("%r is no real number" % (x,))
        return _real_number(x.constant_coefficient())
    from _sage_ff import IntegerMod
    if isinstance(x, IntegerMod):
        # (as in Sage: residues have no order of their own)
        return x.lift()
    if kind.__name__ == "NumberFieldElement":
        return _field_number(x)
    ring = getattr(x, "parent", None)
    characteristic = getattr(ring() if callable(ring) else None, "characteristic", None)
    if (characteristic is not None and characteristic()) or kind.__module__ == "_sage_padic":
        raise TypeError("%r is no real number" % (x,))
    if kind.__name__ == "AlgebraicNumber":
        return sa.AA(x)
    if kind.__name__ == "RealIntervalElement":
        # (its midpoint, as in Sage)
        middle = float(x)
        return int(middle) if middle == int(middle) else middle
    if kind.__name__ == "Expression":
        # (an exact rational value; else a value there must be: x and I have none)
        near = sa.RealField(64)(x)
        if near != near:
            return float("nan")
        try:
            exact = sa.QQ(x)
            if not (exact - x):
                return exact
        except (TypeError, ValueError, OverflowError, NotImplementedError, AttributeError):
            pass
        return x
    try:
        if math.isnan(float(x)):
            return float("nan")
    except OverflowError:
        pass  # (an exact number beyond every float)
    bool(x < 0)
    return x


def _field_number(x):
    """An element of a number field as a real number: a rational one, or one
    of a real QuadraticField, whose generator is the positive root."""
    sa = _sa()
    values, field = x.list(), x.parent()
    if not any(values[1:]):
        return sa.QQ(values[0])
    if field._emb is None or len(values) != 2:
        raise TypeError("%r is no real number" % (x,))
    f = field.defining_polynomial()
    if f[1] or not f[0] < 0:
        raise TypeError("%r is no real number" % (x,))
    return sa.AA(values[0]) + sa.AA(values[1]) * sa.AA(-f[0] / f[2]).sqrt()


def _less(a, b):
    """a < b for weights and their sums. Symbolic numbers are compared by 200
    bits of each, if these differ (bool(2 < exp(1000)) is not decided)."""
    if type(a).__name__ == "Expression" or type(b).__name__ == "Expression":
        R = _sa().RealField(200)
        x, y = R(a), R(b)
        if x != y:
            return bool(x < y)
    return bool(a < b)


class _ByValue:
    """A weight as a sort key."""

    __slots__ = ("value",)

    def __init__(self, value):
        self.value = value

    def __lt__(self, other):
        return _less(self.value, other.value)

    def __eq__(self, other):
        return not _less(self.value, other.value) and not _less(other.value, self.value)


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
    edges = [(ids[u], ids[v]) for u, v, _ in G._sorted_edges() if u != v]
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
    if pos is None and layout is None:
        pos = G.get_pos()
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
    edges = G._sorted_edges()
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
    # (the edges indexed once, the parallel ones together; every item read
    # counted, HARD-856-2)
    index = {}
    for i, e in enumerate(edges):
        index.setdefault((e[0], e[1]), []).append(i)
        if not G._directed and e[0] != e[1]:
            index.setdefault((e[1], e[0]), []).append(i)

    def same(a, b):
        try:
            return a is b or bool(a == b)
        except Exception:
            return False
    budget = [sp.MAX_EDGES, 100 * sp.MAX_EDGES]
    for c, es in _bounded((options.get("edge_colors") or {}).items(), sp.MAX_EDGES, "edge_colors"):
        got = _bounded(es, budget[0], "edge_colors")
        budget[0] -= len(got)
        for e in got:
            # (a pair is every edge between its ends; a triple, among
            # parallel edges, those with its label)
            hits = index.get((e[0], e[1]), ())
            budget[1] -= len(hits)
            if budget[1] < 0:
                raise NotImplementedError("Graph.plot: edge_colors naming this many parallel edges is not supported in Sagebrush")
            for hit in hits:
                if len(hits) == 1 or len(e) < 3 or same(edges[hit][2], e[2]):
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

    # (parallel edges side by side: every edge between two vertices, either
    # way, has a lane, and its curve's middle is bend times the edge's length
    # to the left of the straight edge, the lanes at most 0.2 apart and all
    # within half its length; the curve is straight up to 0.3 of the way and
    # from 0.7 on, and a parabola with those tangents between. A pair of
    # arrows, one each way, stays straight.
    # A vertex's loops have radii growing by half of the first's at most.)
    at = {v: i for i, v in enumerate(vs)}
    between = {}
    for i, (u, v, _) in enumerate(edges):
        between.setdefault((min(at[u], at[v]), max(at[u], at[v])), []).append(i)
    bend = [0.0] * len(edges)
    for (a, b), es in between.items():
        k = len(es)
        if a == b:
            for j, i in enumerate(es):
                bend[i] = j * min(0.5, 5.0 / k)
        elif k > 2 or (k == 2 and at[edges[es[0]][0]] == at[edges[es[1]][0]]):
            for j, i in enumerate(es):
                m = (j - (k - 1) / 2.0) * min(0.2, 1.0 / k)
                bend[i] = m if at[edges[i][0]] == a else 0.0 - m

    def curve(i, t):
        (x0, y0), (x1, y1) = pos[edges[i][0]], pos[edges[i][1]]
        s = min(t, 1 - t)
        h = 2.5 * bend[i] * (s if s <= 0.3 else 0.4 - 2.5 * (0.5 - s) * (0.5 - s))
        return (x0 + (x1 - x0) * t - (y1 - y0) * h, y0 + (y1 - y0) * t + (x1 - x0) * h)

    def ends(u, v):
        if not (G._directed and (v, u) in index and len(index[(u, v)]) == len(index[(v, u)]) == 1):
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
            rr = loop * (1 + bend[i])
            cx, cy = x - rr / math.sqrt(2), y + rr / math.sqrt(2)
            g += sa.line([(cx + rr * math.cos(2 * math.pi * k / 48), cy + rr * math.sin(2 * math.pi * k / 48)) for k in range(49)],
                         color=c, thickness=thickness, linestyle=style)
        elif bend[i]:
            # (an arrow's last, straight part has its head; 0.6: an arrow's
            # line is 0.9 points wide at thickness 1, a line's 1.5)
            g += sa.line([curve(i, k / 20.0) for k in range(15 if G._directed else 21)], color=c,
                         thickness=thickness * 0.6 if G._directed else thickness, linestyle=style)
            if G._directed:
                g += sa.arrow(curve(i, 0.7), curve(i, 1.0), color=c, thickness=thickness, _head_clearance=r + 1, linestyle=style)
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
                rr = loop * (1 + bend[i])
                xy = (x - math.sqrt(2) * rr, y + math.sqrt(2) * rr)
            elif bend[i]:
                xy = curve(i, 0.5)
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
    # (a picture with options of its own (a title, a border, a size, ranges)
    # is the SVG only: the canvas draws none of them, CORR-4D6-2)
    if gopts or options.get("graph_border"):
        return g
    data = {
        "format": 1,
        "directed": bool(G._directed),
        "nodes": [{"label": vlabel.get(v), "x": pos[v][0], "y": pos[v][1],
                   "color": colour.get(v, "#fec7b8")} for v in vs],
        "edges": [dict({"s": at[u], "t": at[v], "color": to_color(colour_of.get(i, edge_color), "black"),
                        "label": elabel.get(i)}, **({"bend": bend[i]} if bend[i] else {})) for i, (u, v, l) in enumerate(edges)],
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


def _renamed(old, new):
    """A decorator: the keyword old is new's former name, still accepted (but not both)."""
    def decorate(method):
        from functools import wraps

        @wraps(method)
        def renamed(*args, **kwds):
            if old in kwds:
                if new in kwds:
                    raise TypeError("%s() got an unexpected keyword argument %r" % (method.__name__, old))
                kwds[new] = kwds.pop(old)
            return method(*args, **kwds)
        return renamed
    return decorate


class Graph(GenericGraph):
    """An undirected graph.

    EXAMPLES::

        sage: G = Graph({0: [1, 2], 1: [2]}); G
        Graph on 3 vertices
        sage: G.edges(sort=True), G.degree(0)
        ([(0, 1, None), (0, 2, None), (1, 2, None)], 2)
    """

    _directed = False

    @_renamed("use_edge_labels", "by_weight")
    def minimum_outdegree_orientation(self, by_weight=False, weight_function=None, check_weight=True, solver=None,
                                      verbose=0, *, integrality_tolerance=1e-3):
        """An orientation whose largest out-degree is as small as possible.

        With by_weight=True (whose old name is use_edge_labels) an edge counts
        by its label, 1 if it has none, and with a weight_function by that
        function of the edge (u, v, label), whatever by_weight says. A weight
        that is no real number is a ValueError. The answer is exact, so
        solver, verbose and integrality_tolerance change nothing.

        EXAMPLES::

            sage: o = graphs.ChvatalGraph().minimum_outdegree_orientation(); o
            Orientation of Chvatal graph: Digraph on 12 vertices
            sage: max(o.out_degree())
            2
            sage: G = Graph([(0, 1, 1), (0, 2, 1), (0, 3, 1), (1, 2, 1), (1, 3, 5)])
            sage: D = G.minimum_outdegree_orientation(by_weight=True)
            sage: max(sum(l for _, _, l in D.edges_incident(v)) for v in D)
            5
        """
        vertices = self.vertices(sort=False)
        edges = self._sorted_edges()
        # (as Sage: graphs that allow them, whether they have any or not)
        for allowed, what in ((self._multiedges, "multiedges"), (self._loops, "loops")):
            if allowed:
                raise ValueError("minimum_outdegree_orientation does not support graphs that allow %s" % what)
        if solver not in _SOLVERS:
            raise ValueError("'solver' should be set to %s" % ", ".join(map(repr, _SOLVERS[1:])))
        D = DiGraph(name="Orientation of " + self._name, weighted=self._weighted, immutable=False)
        D._pos = self._pos
        D.add_vertices(vertices)
        if by_weight or weight_function is not None:
            D.add_edges(_weighted_orientation(vertices, edges, weight_function, check_weight))
            if self._immutable:
                D._freeze(vertices, sort=False)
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
        if self._immutable:
            D._freeze(vertices, sort=False)
        return D

    def to_directed(self, data_structure=None, sparse=None, immutable=None):
        """The digraph with both orientations of every edge, immutable if the
        graph is, unless an argument says otherwise.

        EXAMPLES::

            sage: graphs.CycleGraph(3).to_directed()
            Cycle graph: Digraph on 3 vertices
            sage: Graph(2).to_directed(immutable=True).is_immutable()
            True
        """
        frozen = self._new_immutable(data_structure, sparse, immutable)
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos,
                    hash_labels=self._hash_labels)
        D.add_vertices(self._vertex_order())
        D.add_edges(arc for u, v, labels in self._edge_buckets() for label in labels
                    for arc in (((u, v, label), (v, u, label)) if u != v or self._multiedges else ((u, v, label),)))
        if frozen:
            D._freeze(self._vertex_order(), sort=False)
        return D

    def to_undirected(self, data_structure=None, sparse=None, immutable=None):
        return self.copy(None, data_structure, sparse, immutable)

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
        return _tutte(_sorted(self._adj), [(u, v) for u, v, _ in self._sorted_edges()])


# (the solvers Sage knows; the orientation needs none)
_SOLVERS = (None, "GLPK", "GLPK/exact", "Coin", "CPLEX", "CVXOPT", "CVXPY", "Gurobi", "HiGHS", "PPL", "SCIP", "InteractiveLP")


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


class DiGraph(GenericGraph):
    """A directed graph.

    EXAMPLES::

        sage: D = DiGraph({0: {1: 2}, 1: {2: 1}, 2: {}}); D
        Digraph on 3 vertices
        sage: D.edges(sort=True), D.out_degree(), D.in_degree()
        ([(0, 1, 2), (1, 2, 1)], [1, 1, 0], [0, 1, 1])
    """

    _directed = True

    def _half_degree(self, rows, vertices, labels):
        def deg(v):
            if not self._has(v):
                raise TypeError("%r is not a vertex of the digraph" % (v,))
            return _sa().Integer(sum(map(len, rows[v].values())))
        if self._has(vertices):
            return deg(vertices)
        vs = self._vertex_order() if vertices is None else list(vertices)
        return {v: deg(v) for v in vs} if labels else [deg(v) for v in vs]

    def out_degree(self, vertices=None, labels=False):
        """The out-degree of v, or the list of out-degrees.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).out_degree(0)
            2
        """
        return self._half_degree(self._adj, vertices, labels)

    def in_degree(self, vertices=None, labels=False):
        """The in-degree of v, or the list of in-degrees.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).in_degree(2)
            2
        """
        return self._half_degree(self._in, vertices, labels)

    def to_undirected(self, data_structure=None, sparse=None, immutable=None):
        """The underlying graph, immutable if the digraph is, unless an
        argument says otherwise.

        EXAMPLES::

            sage: DiGraph({0: [1], 1: [0, 2]}).to_undirected().size()
            2
        """
        frozen = self._new_immutable(data_structure, sparse, immutable)
        G = Graph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos,
                  hash_labels=self._hash_labels)
        G.add_vertices(self._vertex_order())
        G.add_edges((u, v, label) for u, v, labels in self._edge_buckets(by_tail=not self._multiedges) for label in labels)
        if frozen:
            G._freeze(self._vertex_order(), sort=False)
        return G

    def to_directed(self, data_structure=None, sparse=None, immutable=None):
        return self.copy(None, data_structure, sparse, immutable)

    def reverse(self, immutable=None):
        """The digraph with every edge reversed.

        EXAMPLES::

            sage: DiGraph({0: [1]}).reverse().edges(sort=True)
            [(1, 0, None)]
        """
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos,
                    hash_labels=self._hash_labels)
        D.add_vertices(self._vertex_order())
        D.add_edges((v, u, label) for u, v, labels in self._edge_buckets() for label in labels)
        if self._immutable if immutable is None else immutable:
            D._freeze(D._vertex_order())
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

def _circle(vs, r=1.0, digits=12, start=math.pi / 2):
    """{vertex: (x, y)}: vs on a circle of radius r, the first at the angle
    start (the top), counterclockwise (rounded, so that the top is (0.0, r),
    not 6e-17)."""
    n = max(len(vs), 1)
    return {v: (r * (round(math.cos(start + 2 * math.pi * i / n), digits) + 0.0),
                r * (round(math.sin(start + 2 * math.pi * i / n), digits) + 0.0)) for i, v in enumerate(vs)}


def _circle_layout(vs, **options):
    """The positions of a named graph's circle, as Sage's: to 10 digits, and
    a vertex alone in the middle."""
    vs = list(vs)
    return {vs[0]: (0, 0)} if len(vs) == 1 else _circle(vs, digits=10, **options)


_HOUSE_POS = {0: (-1, 0), 1: (1, 0), 2: (-1, 1), 3: (1, 1), 4: (0, 2)}


class _GraphGenerators:
    """graphs: constructors of common graphs.

    EXAMPLES::

        sage: graphs.CycleGraph(5)
        Cycle graph: Graph on 5 vertices
    """

    def _make(self, name, n, edges, pos=None):
        G = Graph(name=name)
        G.add_vertices(range(n) if isinstance(n, int) else n)
        G.add_edges(edges)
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
        return self._make("Cycle graph", n, [(i, (i + 1) % n) for i in range(n)] if n > 2 else [(i, i + 1) for i in range(n - 1)], _circle_layout(range(n)))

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
        return self._make("Complete graph", n, [(i, j) for i in range(n) for j in range(i + 1, n)], _circle_layout(range(n)))

    def StarGraph(self, n):
        """The star with n leaves.

        EXAMPLES::

            sage: graphs.StarGraph(3).edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3)]
        """
        n = max(int(n), 0)
        return self._make("Star graph", n + 1, [(0, i) for i in range(1, n + 1)], {0: (0, 0), **_circle(range(1, n + 1), digits=10)})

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
        pos = _circle_layout(range(n)) if n < 4 else {**_circle_layout(range(1, n)), 0: (0, 0)}
        return self._make("Wheel graph", n, [(0, i) for i in range(1, n)] + rim, pos)

    def CompleteBipartiteGraph(self, p, q):
        """K_{p,q}.

        EXAMPLES::

            sage: graphs.CompleteBipartiteGraph(2, 3).size()
            6
        """
        p, q = int(p), int(q)
        if p < 0 or q < 0:
            raise ValueError("the arguments p(=%d) and q(=%d) must be positive integers" % (p, q))
        # (the parts in two rows as wide as the larger one is long, the first
        # above; the steps are added up, as in Sage, to the last bit)
        pos = {}
        for at, count, y in ((0, p, 1), (p, q, 0)):
            if count == 1:
                pos[at] = (_sa().QQ(max(p, q)) / 2, float(y))
                continue
            x, step = 0.0, max(p, q) / max(count - 1, 1)
            for i in range(count):
                pos[at + i] = (x, float(y)) if i else (0, y)
                x += step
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
        return self._make("Petersen graph", 10, e, {**_circle(range(5), digits=10), **_circle(range(5, 10), 0.5, digits=10)})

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
        # (counterclockwise from the right; the loop has no positions)
        D._pos = None if n == 1 else _circle(range(n), digits=10, start=0.0)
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
