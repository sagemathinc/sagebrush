"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), ...; vertices, edges with labels, degrees,
adjacency and Laplacian matrices, distances, connected components, printed as
Sage prints them. Read on their first use: the graphs with names
(graphs.CycleGraph(5), ...) in _sage_graph_generators, orientations of least
outdegree in _sage_graph_orientation."""
import cmath
import itertools
import math
from fractions import Fraction as _Frac

import _sage_graph_search as _search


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


# What a graph needs at its peak, while it is built, in bytes: measured in our system as the growth of the process for
# up to 3 million vertices, 2 million edges and 60 million parallel edges, and rounded up.
_VERTEX_BYTES, _EDGE_BYTES, _PARALLEL_BYTES = 640, 192, 40

def _whole_entry(x):
    """A matrix entry as an int if it is an integer, else None. A residue or
    a constant of a finite field goes by its least representative; complex
    floating point numbers and power series are never integers."""
    if type(x) is int:
        return x
    kind = type(x).__name__
    if kind in ("ComplexNumber", "ComplexDoubleElement", "Series"):
        return None
    try:
        if kind == "RealIntervalElement":
            # (an integer if it is a single point)
            if x.lower() != x.upper():
                return None
            x = x.lower()
        n = _sa().ZZ(x)
        return int(n) if bool(n == x) else None
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError):
        # (NaN, an infinity, 1/2, pi, a polynomial that is not constant, ...)
        return None

def _is_weight(x):
    """Whether a label can be an entry of a matrix over some ring."""
    from numbers import Number
    if isinstance(x, Number):
        return True
    return hasattr(x, "parent") and hasattr(x, "__add__") and not isinstance(x, (str, bytes, list, tuple, dict)) and not _is_vector(x) and not _is_matrix(x)

def _minus_one(x):
    """Whether a matrix entry is -1, as a number: residues and p-adic numbers
    have no signs (x < 0 is true of a p-adic 1 too). Where -1 and 1 are the same 1 will do."""
    return bool(x == -1 and (x == 1 or _negative(x) and not _negative(-x)))

def _read_once(v, neighbours):
    """The list of what an iterator over the neighbours of v gives. A
    MemoryError if it gives more than a graph can have (it may never end).

    EXAMPLES::

        sage: from itertools import count
        sage: Graph({0: count()})
        Traceback (most recent call last):
        ...
        MemoryError: ...
    """
    row = []
    while True:
        more = list(itertools.islice(neighbours, 65536))
        if not more:
            return row
        row += more
        _guard_graph_memory("A graph with at least %d neighbours of %r" % (len(row), v), _EDGE_BYTES * len(row), "one graph")

def _no_dictionary(data, format):
    """The error for data that is no dictionary, of the kind that Python has
    for such data: for lists dict(data)'s, for dictionaries the one of data[x]
    for an x in it, or a ValueError if data[x] is no dictionary. An
    AttributeError if nothing is wrong with that (data is empty, or a list of
    pairs)."""
    kind = AttributeError
    try:
        if format == "dict_of_lists":
            dict(data)
        else:
            for x in data:
                if isinstance(data, GenericGraph) or not isinstance(data[x], dict):
                    kind = ValueError
                    break
    except (TypeError, ValueError, LookupError, ArithmeticError, NotImplementedError, AttributeError) as e:
        kind = IndexError if isinstance(e, IndexError) else ValueError if isinstance(e, ValueError) else TypeError
    return kind("format %r needs a dictionary, not %r" % (format, type(data).__name__))

def _check_ring(ring):
    if not hasattr(ring, "characteristic"):
        raise TypeError("base_ring must be a ring, not %r" % (ring,))

def _graph_matrix(ring, n, entries, immutable):
    """The n x n matrix with the entries {(i, j): value}, over the ring or,
    if it is None, over the one that they have in common."""
    if ring is None:
        rows = [[0] * n for _ in range(n)]
        for (i, j), x in entries.items():
            rows[i][j] = x
        M = _sa().matrix(rows)
    else:
        _check_ring(ring)
        try:
            M = _filled(ring, n, entries)
        except NotImplementedError:
            # (matrix() has no matrices over polynomials by the ring's name, but it has them by their entries)
            if not n:
                raise
            zero = ring(0)
            rows = [[zero] * n for _ in range(n)]
            for (i, j), x in entries.items():
                rows[i][j] = ring(x)
            M = _sa().matrix(rows)
            if M.base_ring() != ring:
                raise
    if immutable:
        M.set_immutable()
    return M

def _is_iterable(x):
    """Whether iter(x) works.

    EXAMPLES::

        sage: from _sage_graph import _is_iterable
        sage: _is_iterable('ab'), _is_iterable(3)
        (True, False)
    """
    # (some objects have __iter__ only to refuse: symbolic functions do)
    try:
        iter(x)
    except TypeError:
        return False
    return True

def _is_permutation(x):
    """Whether x is an element of a permutation group.

    EXAMPLES::

        sage: from _sage_graph import _is_permutation
        sage: _is_permutation(SymmetricGroup(3).an_element()), _is_permutation([2, 1])
        (True, False)
    """
    from sage_permgroup import PermutationGroupElement
    return isinstance(x, PermutationGroupElement)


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


_NO_DEFAULT_WEIGHT = object()


def _guard_graph_memory(what, need, operation):
    """A MemoryError before a graph is built that would need more than a
    quarter of the heap: need is an estimate in bytes (_VERTEX_BYTES,
    _EDGE_BYTES, and _PARALLEL_BYTES for one more parallel edge), what names the object and
    operation the thing that was asked for.

    EXAMPLES::

        sage: Graph(10^12)
        Traceback (most recent call last):
        ...
        MemoryError: ...
        sage: Graph({0: range(10^12)})
        Traceback (most recent call last):
        ...
        MemoryError: ...
    """
    import _capacity
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard(what, need, limit, operation)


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


class _Edges(list):
    """What edges() gives: a list that follows its graph. After a change of
    the graph it is found again, as soon as anything is asked of it, and "in"
    asks the graph, for which the edge between 0 and 1 is (0, 1) and (1, 0).
    Changing the list itself (which has no meaning for the graph) makes it a
    plain list that follows nothing any more."""

    def __init__(self, graph, find, options):
        list.__init__(self)
        self._graph, self._find, self._options = graph, find, options
        self._seen = self._rows = None
        try:
            self._now()
        except TypeError:
            if not options["sort"]:
                raise
            # (labels that can't be compared: an error for what needs the order, not for len(E) or "in")

    def _now(self):
        graph = self._graph
        # (what a graph is changed by counts up, or gives it other rows)
        if graph is not None and (self._seen != graph._changes or self._rows is not graph._adj):
            seen, rows = graph._changes, graph._adj
            list.__setitem__(self, slice(None), self._find(graph, **self._options))
            self._seen, self._rows = seen, rows
        return self

    def _each(self, step):
        # (over the edges there are when the first one is asked for; a loop may change the graph, and doesn't meet the
        # edges between other vertices that it adds)
        graph = self._graph
        edges = list.__getitem__(self._now(), slice(None, None, step))
        if graph is None or self._options["sort"]:
            yield from edges  # (a sorted list keeps its order and what is in it, as in Sage)
            return
        seen, rows = graph._changes, graph._adj
        left = iter(edges)
        for edge in left:
            if seen != graph._changes or rows is not graph._adj:
                break
            yield edge
        else:
            return
        yield from self._still(edges, len(edges) - len(list(left)) - 1, step)

    def _still(self, edges, at, step):
        """What a loop over the edges, that has met the first at of them, meets after a change of the graph: each pair
        of ends that is still to come with the labels that the graph has there when its turn comes, one edge for each;
        of the parallel edges in whose midst it is those that are still there."""
        graph, options = self._graph, self._options
        if graph is None:
            yield from edges[at:]  # (a list by itself since then)
            return
        labelled, count = options["labels"], len(edges)
        if len({edge[:2] for edge in edges}) == count:
            # (no parallel edges, unless the loop makes some)
            for edge in edges[at:]:
                u, v = edge[:2]
                row = graph._adj.get(u)
                labels = row.get(v) if row is not None else None
                if labels is None:
                    continue
                if len(labels) == 1:
                    yield edge if not labelled or labels[0] is edge[2] else (u, v, labels[0])
                else:
                    yield from [(u, v, x) if labelled else edge for x in _label_order(labels)[::step]]
            return
        many = {}
        for edge in edges:
            many[edge[:2]] = many.get(edge[:2], 0) + 1
        vertices, start = options["vertices"], 0
        while start < count:
            u, v = ends = edges[start][:2]
            end = start + many[ends]
            if graph._directed and options["ignore_direction"]:
                # (an edge that leaves and enters the vertices asked for is listed twice)
                end = start + many[ends] // (2 if vertices is None else (u in vertices) + (v in vertices))
            if end > at:
                labels = _label_order(graph._adj.get(u, {}).get(v, ()))[::step]
                if start < at:
                    have, labels = labels, []
                    for edge in edges[at:end]:
                        k = next((k for k, x in enumerate(have) if not labelled or x is edge[2] or x == edge[2]), None)
                        if k is not None:
                            labels.append(have.pop(k))
                for label in labels:
                    yield (u, v, label) if labelled else ends
            start = end

    def __iter__(self):
        return self._each(1)

    def __reversed__(self):
        return self._each(-1)

    def __len__(self):
        graph = self._graph
        if graph is None or self._seen == graph._changes and self._rows is graph._adj:
            return list.__len__(self)
        # (how many there are needs no order)
        return len(self._find(graph, **dict(self._options, sort=False, key=None)))

    def __contains__(self, edge):
        graph, options = self._graph, self._options
        if graph is None:
            return list.__contains__(self, edge)
        try:
            # (anything with the two vertices in it, and the label: a set, an iterator)
            edge = tuple(edge)
            if len(edge) != (3 if options["labels"] else 2):
                return False
            u, v = edge[0], edge[1]
            labels = graph._adj[u][v] if u in graph._adj and v in graph._adj[u] else None
            back = None
            if graph._directed and options["ignore_direction"] and v in graph._adj and u in graph._adj[v]:
                back = graph._adj[v][u]
        except TypeError:
            return False  # (nothing with a length, or an end that cannot be a vertex)
        at = options["vertices"]
        if at is not None:
            both = not graph._directed or options["ignore_direction"]
            if not any(w is x or w == x for w in ((u, v) if both else (u,)) for x in at):
                return False
        if not options["labels"]:
            return labels is not None or back is not None
        label = edge[2]
        # (None stands for any label, as in has_edge)
        return any(found is not None and (label is None or label in found) for found in (labels, back))

    def __reduce_ex__(self, protocol):
        return list, (list(self),)


def _edges_method(name, changes):
    plain = getattr(list, name)

    def method(self, *args, **kwds):
        self._now()
        for other in args:
            if type(other) is _Edges:
                other._now()
        if changes:
            self._graph = None
        return plain(self, *args, **kwds)
    method.__name__ = name
    return method


for _name in ("__getitem__", "__repr__", "__str__", "__eq__", "__ne__", "__lt__", "__le__", "__gt__",
              "__ge__", "__add__", "__mul__", "__rmul__", "index", "count", "copy"):
    setattr(_Edges, _name, _edges_method(_name, False))
for _name in ("__setitem__", "__delitem__", "__iadd__", "__imul__", "append", "extend", "insert", "pop", "remove",
              "clear", "reverse", "sort"):
    setattr(_Edges, _name, _edges_method(_name, True))
del _name
_Edges.__radd__ = lambda self, other: other + list(self) if isinstance(other, list) else NotImplemented
_Edges.__hash__ = None


def _followed(find):
    """edges(), that finds a graph's edges, giving _Edges."""
    from functools import wraps

    @wraps(find)
    def edges(self, vertices=None, labels=True, sort=False, key=None, ignore_direction=False, sort_vertices=True):
        if vertices is not None:
            # (kept: what an iterator gives only once, a list that is changed later)
            vertices = [vertices] if self._has(vertices) else list(vertices)
        return _Edges(self, find, dict(vertices=vertices, labels=labels, sort=sort, key=key,
                                       ignore_direction=ignore_direction, sort_vertices=sort_vertices))
    return edges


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


class _Order:
    """The order in which Sage goes through a graph's vertices, found from its
    answers: it decides relabel()'s numbers and which of two opposite edges
    gives an undirected edge its label.

    Every vertex has a place 0, 1, ...: an integer (also one of QQ) that is
    smaller than the room there is has its own number, if that is free; any other vertex has the
    first free place, and a name. The room is doubled when it is full. The
    vertices with a name come first, as they were added, then the others by
    number. After a relabeling every vertex has a name.

    An immutable graph's vertices all have names, and their numbers are 0, 1,
    ... in the order given (fixed)."""

    def __init__(self, vertices=(), room=10):
        self.room, self.place, self.vertex, self.named, self.free = room, {}, {}, {}, 0
        self.whole = (int, type(_sa().Integer(0)))
        for v in vertices:
            self.add(v)

    @classmethod
    def fixed(cls, vertices):
        o = cls()
        o.vertex = dict(enumerate(vertices))
        o.place = {v: k for k, v in o.vertex.items()}
        o.named = dict.fromkeys(o.place, True)
        return o

    def add(self, v):
        if v in self.place:
            return
        if len(self.vertex) >= self.room:
            self.room *= 2
        if (isinstance(v, self.whole) or isinstance(v, _sa().Rational) and v.denominator() == 1) \
                and 0 <= v < self.room and v not in self.vertex:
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


# rewritten from public sources: Sage 10.10 reference manual (Graph Theory: Graph, DiGraph, kirchhoff_matrix, number_of_spanning_trees) and its printed answers; F. R. K. Chung, Spectral Graph Theory, ch. 1, sections 1.2 and 1.4; P. De Leenheer, An elementary proof of a matrix tree theorem for directed graphs, arXiv:1904.12221, Theorems 1 and 3
# Plain functions for graph input, Laplacian matrices and counting spanning
# trees. A graph is given by its vertices in order and its edges (u, v, w), an
# undirected edge once. tick, if given, is called at least once every 65536
# steps and may raise.

_TICK_STEPS = 65536
_TRIAL_LIMIT = 65536


class _Clock:
    """Calls ``tick`` at least once every 65536 counted steps."""

    __slots__ = ("tick", "left")

    def __init__(self, tick):
        self.tick = tick
        self.left = _TICK_STEPS

    def __call__(self, steps=1):
        self.left -= steps
        if self.left <= 0:
            self.left = _TICK_STEPS
            if self.tick is not None:
                self.tick()


# ---- input

def _has_iter(x):
    # looks at the type only: nothing is started, nothing consumed
    return getattr(type(x), "__iter__", None) is not None


def _is_neighbours(x):
    """Whether x, no list, is taken as the neighbours of a vertex."""
    return (isinstance(x, (tuple, set, frozenset, range))
            or hasattr(type(x), "__next__"))


def _kind_of(data, directed, is_matrix, is_graph, is_networkx, is_igraph,
             is_integer=None, is_vector=None, is_rule=callable):
    """Name of the form in which ``data`` describes a graph.

    The result is a value of ``format=``, or 'empty' for None, or 'graph' for
    a graph of our own.  Anything unknown raises ValueError.  ``is_integer``
    recognises integers that are not Python ints, ``is_vector`` lists that
    are vectors, which are no lists here, and ``is_rule`` what counts as a
    function.  A dictionary goes by its first value: a dict, or neighbours in
    a list, tuple, set, frozenset, range or iterator, which stays unread.
    """
    if data is None:
        return "empty"
    if isinstance(data, str):
        if directed:
            return "dig6"
        if data.startswith((":", ">>sparse6<<")):
            return "sparse6"
        return "graph6"
    if is_matrix(data):
        square = data.nrows() == data.ncols()
        if square and (directed or data.is_symmetric()):
            return "adjacency_matrix"
        return "incidence_matrix"
    if is_graph(data):
        return "graph"

    def is_list(x):
        return isinstance(x, list) and not (is_vector is not None and is_vector(x))
    if is_list(data):
        if len(data) >= 2 and is_rule(data[1]):
            return "rule"
        if (len(data) == 2 and is_list(data[0]) and is_list(data[1])
                and (not data[1] or _has_iter(data[1][0])
                     and not (is_vector is not None and is_vector(data[1][0])))):
            return "vertices_and_edges"
        return "list_of_edges"
    if isinstance(data, dict):
        if not data:
            return "dict_of_lists"
        first = next(iter(data.values()))
        if isinstance(first, dict):
            return "dict_of_dicts"
        if directed or is_list(first) or _is_neighbours(first):
            return "dict_of_lists"
    elif is_networkx(data):
        return "NX"
    elif is_igraph(data):
        return "igraph"
    elif isinstance(data, int) or (is_integer is not None and is_integer(data)):
        return "int"
    raise ValueError("This input cannot be turned into a graph")


# ---- Laplacian

def _positions(order):
    index = {v: i for i, v in enumerate(order)}
    if len(index) != len(order):
        raise ValueError(
            "parameter 'vertices' must be a permutation of the vertices")
    return index


def _position(index, v):
    try:
        return index[v]
    except KeyError:
        raise ValueError(
            "parameter 'vertices' must be a permutation of the vertices"
        ) from None


def _laplacian_entries(order, edges, directed, indegree=True, signless=False,
                       tick=None):
    """D and D - M, or D + M if ``signless``.

    Returns the list D[0..n-1] and a dict {(i, j): value} without zeros.  A
    loop counts once in M and once in D.  The weights may lie in any ring;
    a vertex without edges gets the Python integer 0.
    """
    index = _positions(order)
    clock = _Clock(tick)
    diagonal = [0] * len(order)
    adjacency = {}

    def add(i, j, w):
        adjacency[i, j] = adjacency[i, j] + w if (i, j) in adjacency else w
        k = j if directed and indegree else i
        diagonal[k] = diagonal[k] + w

    for u, v, w in edges:
        clock()
        i, j = _position(index, u), _position(index, v)
        add(i, j, w)
        if not directed and i != j:
            add(j, i, w)

    entries = {}
    for i, d in enumerate(diagonal):
        clock()
        if (i, i) in adjacency:
            m = adjacency[i, i]
            d = d + m if signless else d - m
        if not d == 0:
            entries[i, i] = d
    for (i, j), m in adjacency.items():
        clock()
        if i != j and not m == 0:
            entries[i, j] = m if signless else -m
    return diagonal, entries


def _square_part(n, clock):
    """(s, r) with n = s^2 r, for n >= 1.

    Primes up to 65536 are divided out; what remains is split only if it is a
    square itself.  So r is square-free if n has at most one larger prime
    factor or n < 2^48; n = s^2 r holds always.
    """
    s = r = 1
    p = 2
    while p <= _TRIAL_LIMIT and p * p <= n:
        clock()
        e = 0
        while n % p == 0:
            n //= p
            e += 1
        if e:
            s *= p ** (e // 2)
            if e & 1:
                r *= p
        p += 1 if p == 2 else 2
    t = math.isqrt(n)
    if t * t == n:
        return s * t, r
    return s, r * n


def _inverse_root(d, clock):
    """(c, p) with 1/sqrt(d) = c*sqrt(p), square factors taken out of p."""
    a, x = _square_part(abs(d.numerator), clock)
    b, y = _square_part(d.denominator, clock)
    if d < 0:
        x = -x
    return _Frac(a, b) / d, _Frac(x, y)


def _normalized_entries(diagonal, entries, bits=None, lowest=None, tick=None):
    """S (D -+ M) S from the result of _laplacian_entries.

    S[i] is 1/sqrt(D[i]), and 1 where D[i] is 0.  All numbers must be exact:
    ints and Fractions.

    Without ``bits``: returns ({(i, j): (c, p, q)}, rational).  The entry is
    c*sqrt(p)*sqrt(q) with principal roots, p > q, a radicand 1 last, and
    p = q = 1 for a rational entry.  ``rational`` says whether every nonzero
    D[i] is the square of a rational number.

    With ``bits``, where no D[i] is negative: returns {(i, j): Fraction}, each
    the true value rounded once, to nearest with ties to even, to ``bits``
    binary digits; the last digit is not below 2^lowest if ``lowest`` is given
    (-1074 for doubles).
    """
    clock = _Clock(tick)
    diagonal = [_Frac(*_ratio(d)) for d in diagonal]
    result = {}
    if bits is not None:
        for d in diagonal:
            clock()
            if d < 0:
                raise ValueError("a negative degree needs complex numbers")
        for (i, j), m in entries.items():
            clock()
            m = _Frac(*_ratio(m))
            x, y = diagonal[i] or 1, diagonal[j] or 1
            value = _round_root(m * m / (x * y), bits, lowest)
            result[i, j] = -value if m < 0 else value
        return result

    roots = {}
    rational = True
    for d in diagonal:
        clock()
        if d not in roots:
            roots[d] = _inverse_root(d, clock) if d else (_Frac(1),) * 2
            rational = rational and roots[d][1] == 1
    for (i, j), m in entries.items():
        clock()
        (a, p), (b, q) = roots[diagonal[i]], roots[diagonal[j]]
        c = a * b * _Frac(*_ratio(m))
        if p == q:
            c, p, q = c * p, _Frac(1), _Frac(1)
        elif p == 1 or (q != 1 and p < q):
            p, q = q, p
        result[i, j] = (c, p, q)
    return result, rational


def _round_root(square, bits, lowest):
    """sqrt(square) >= 0 rounded once to ``bits`` binary digits."""
    a, b = square.numerator, square.denominator
    if a == 0:
        return _Frac(0)
    # r = floor(2^s sqrt(a/b)) gets at least bits + 2 digits
    s = bits + 3 - (a.bit_length() - b.bit_length()) // 2
    if s >= 0:
        a <<= 2 * s
    else:
        b <<= -2 * s
    r = math.isqrt(a // b)
    exact = r * r * b == a
    drop = r.bit_length() - bits
    if lowest is not None:
        drop = max(drop, lowest + s)
    # drop >= 2: the result is k * 2^(drop - s)
    k, rest = r >> drop, r & ((1 << drop) - 1)
    half = 1 << (drop - 1)
    if rest > half or (rest == half and (not exact or k & 1)):
        k += 1
    e = drop - s
    return _Frac(k << e) if e >= 0 else _Frac(k, 1 << -e)


def _normalized_parts(diagonal, entries, bits, lowest=None, tick=None):
    """S (D -+ M) S as in _normalized_entries, over the complex numbers.

    A number is a pair (real part, imaginary part) of ints or Fractions; S[i]
    has the principal root of D[i].  Both parts of the result are the true
    values rounded once.
    """
    clock = _Clock(tick)
    one = (_Frac(1), _Frac(0))
    pairs, result = [], {}
    for x, y in diagonal:
        clock()
        pairs.append((_Frac(x), _Frac(y)) if x or y else one)
    for (i, j), (x, y) in entries.items():
        clock()
        if (j, i) in result and entries[j, i] == (x, y):
            result[i, j] = result[j, i]
            continue
        m, a, b = (_Frac(x), _Frac(y)), pairs[i], pairs[j]
        if a == b:
            result[i, j] = tuple(_round(x, bits, lowest) for x in _over(m, a))
            continue
        # the entry e = m / (sqrt(a) sqrt(b)) is one of the two roots of
        # m^2 / (a b), and which of them is seen from approximate numbers
        square = _over(_times(m, m), _times(a, b))
        x, y = _principal_root(square, bits, lowest)
        e = _direction(m) / (cmath.sqrt(_direction(a)) * cmath.sqrt(_direction(b)))
        if (e * cmath.sqrt(_direction(square)).conjugate()).real < 0:
            x, y = -x, -y
        result[i, j] = x, y
    return result


def _times(a, b):
    return a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]


def _over(a, b):
    x, y = _times(a, (b[0], -b[1]))
    size = _Frac(b[0] * b[0] + b[1] * b[1])
    return x / size, y / size


def _direction(z):
    """z divided by its larger part: a complex float, the sign of a part that
    is too small for a float kept."""
    size = max(abs(z[0]), abs(z[1])) or 1
    x, y = (math.copysign(float(abs(t) / size), 1 if t >= 0 else -1) for t in z)
    return complex(x, y)


def _round(x, bits, lowest):
    size = _round_root(x * x, bits, lowest)
    return -size if x < 0 else size


def _principal_root(z, bits, lowest):
    """The root of z with real part > 0, or 0 and imaginary part >= 0; each
    part rounded once.

    The squares of the parts are (h + x) / 2 and (h - x) / 2, h = abs(z).  If
    h is not rational, neither are these, so no part is halfway between two
    numbers, and close enough bounds of h decide.
    """
    x, y = z
    a, b = (x * x + y * y).as_integer_ratio()
    p, q = math.isqrt(a), math.isqrt(b)
    if p * p == a and q * q == b:
        h = _Frac(p, q)
        u, v = _round_root((h + x) / 2, bits, lowest), _round_root((h - x) / 2, bits, lowest)
    else:
        more = 2 * bits + 64
        while True:
            # low <= h < low + step, step being h / 2^more or less
            s = max(more - (a.bit_length() - b.bit_length()) // 2 + 1, 0)
            low, step = _Frac(math.isqrt((a << 2 * s) // b), 1 << s), _Frac(1, 1 << s)
            bounds = [[_round_root(max((h + t) / 2, 0), bits, lowest) for h in (low, low + step)] for t in (x, -x)]
            if all(low == high for low, high in bounds):
                (u, _), (v, _) = bounds
                break
            more *= 2
    return u, -v if y < 0 else v


def _complex_determinant(rows, tick=None):
    """The determinant of a square matrix of pairs (real part, imaginary
    part) of integers, as such a pair: elimination without fractions, where
    the division by the last pivot leaves no remainder."""
    rows = [list(row) for row in rows]
    n = len(rows)
    clock = _Clock(tick)
    sign, (p, q) = 1, (1, 0)
    for k in range(n):
        at = next((i for i in range(k, n) if rows[i][k] != (0, 0)), None)
        if at is None:
            return 0, 0
        if at != k:
            rows[k], rows[at] = rows[at], rows[k]
            sign = -sign
        top, size = rows[k], p * p + q * q
        a, b = top[k]
        for row in rows[k + 1:]:
            clock(n - k)
            c, d = row[k]
            for j in range(k + 1, n):
                (x, y), (u, v) = row[j], top[j]
                s = a * x - b * y - c * u + d * v
                t = a * y + b * x - c * v - d * u
                row[j] = (s * p + t * q) // size, (t * p - s * q) // size
        p, q = a, b
    return sign * p, sign * q


# ---- spanning trees

def _ratio(x):
    """Numerator and positive denominator of an integer, fraction or float."""
    if isinstance(x, int):
        return int(x), 1
    f = getattr(x, "as_integer_ratio", None)
    if f is None:
        raise TypeError("%r is not an integer or a fraction" % (x,))
    try:
        a, b = f()
    except (OverflowError, ValueError):
        raise ValueError("a weight must be finite, got %r" % (x,)) from None
    return int(a), int(b)


def _product(factors, clock):
    """Product by halves, so that large numbers meet large numbers."""
    factors = list(factors) or [1]
    while len(factors) > 1:
        clock(len(factors))
        odd = factors[-1:] if len(factors) & 1 else []
        factors = [x * y for x, y in zip(factors[::2], factors[1::2])] + odd
    return factors[0]


def _tree_matrix(order, edges, directed, root=None, tick=None):
    """The matrix whose determinant counts spanning trees.

    Returns None if there is no spanning tree (also for no vertices), else
    (size, entries, bound, divisor): the number of trees, or the sum of the
    products of their weights, is det / divisor, where det is the determinant
    of the size x size integer matrix ``entries``, a dict {(i, j): int}
    without zeros, and abs(det) <= bound.

    Digraph: out-trees from ``root``, which must be in ``order``.  Graph:
    ``root`` is not looked at.  Weights are integers, fractions or finite
    floats, taken exactly.  Sage's absolute value for digraphs is left to the
    caller.

    Why: with D the in-degrees, L = D - M without the row and column of the
    root has this determinant (De Leenheer, Theorem 3, stated for positive
    weights; both sides are polynomials in the weights, so it holds for all).
    Column v is multiplied by a common denominator of the weights into v.  A
    tree has exactly one edge into every other vertex, so the product over v
    of the sums of abs(w) into v bounds the determinant.  An undirected edge
    is two arcs, and there any root will do.
    """
    index = _positions(order)
    n = len(order)
    clock = _Clock(tick)
    into = [{} for _ in range(n)]       # into[v][u]: scaled weight u to v
    common = [1] * n
    arcs = []
    for u, v, w in edges:
        clock()
        i, j = _position(index, u), _position(index, v)
        a, b = _ratio(w)
        if i == j:
            continue
        arcs.append((i, j, a, b))
        common[j] = math.lcm(common[j], b)
        if not directed:
            arcs.append((j, i, a, b))
            common[i] = math.lcm(common[i], b)
    if n == 0:
        return None
    if directed:
        try:
            r = index[root]
        except (KeyError, TypeError):
            raise ValueError("vertex (%s) not in the graph" % (root,)) from None

    size = [0] * n                      # sum of abs(w) into v, scaled
    after = [[] for _ in range(n)]
    for i, j, a, b in arcs:
        clock()
        a *= common[j] // b
        into[j][i] = into[j].get(i, 0) + a
        size[j] += abs(a)
        after[i].append(j)
    if not directed:
        # the deleted vertex saves the largest factor of the bound
        r = max(range(n), key=size.__getitem__)

    seen = [False] * n
    seen[r] = True
    reached = 1
    todo = [r]
    while todo:
        for j in after[todo.pop()]:
            clock()
            if not seen[j]:
                seen[j] = True
                reached += 1
                todo.append(j)
        clock()
    if reached < n:
        return None

    entries = {}
    for j in range(n):
        clock()
        if j == r:
            continue
        column = j - (j > r)
        total = 0
        for i, a in into[j].items():
            clock()
            total += a
            if a and i != r:
                entries[i - (i > r), column] = -a
        if total:
            entries[column, column] = total
    others = [j for j in range(n) if j != r]
    bound = _product((size[j] for j in others), clock)
    divisor = _product((common[j] for j in others), clock)
    return n - 1, entries, bound, divisor


def _is_matrix(x):
    # (a space of matrices has rows and columns too, but no determinant)
    return all(hasattr(x, name) for name in ("nrows", "ncols", "determinant"))


def _is_from(package):
    """A function: whether x is an object of that package's graph classes."""
    def test(x):
        return any(c.__module__.partition(".")[0] == package and c.__name__.endswith("Graph") for c in type(x).__mro__)
    return test


_is_networkx, _is_igraph = _is_from("networkx"), _is_from("igraph")


def _real_bits(R):
    """(binary digits, exponent of the last one possible or None) of the ring
    R of floating-point real numbers; None for any other ring."""
    sa = _sa()
    if R is sa.RDF:
        return 53, -1074
    try:
        bits = int(R.precision())
        return (bits, None) if R == sa.RealField(bits) else None
    except (AttributeError, TypeError, ValueError, OverflowError, NotImplementedError):
        return None


def _kind(x):
    """The name of x's class; polynomials have several."""
    name = type(x).__name__
    return next((kind for kind in ("Polynomial", "MPolynomial") if name.startswith(kind)), name)


def _is_vector(x):
    return hasattr(x, "dot_product") and hasattr(x, "base_ring")


def _is_rule(x):
    """Whether x counts as a function. In Sage most vectors do, though they
    can't be called with two vertices; not those over ZZ, QQ, RDF, CDF and
    the integers modulo a small number."""
    if not _is_vector(x):
        return callable(x)
    sa, R = _sa(), x.base_ring()
    if any(R is getattr(sa, name, _NO_DEFAULT_WEIGHT) for name in ("ZZ", "QQ", "RDF", "CDF")):
        return False
    n = _characteristic(R)
    return not (0 < n < 2 ** 31 - 1 and R.order() == n)


def _characteristic(R):
    # (a ring that doesn't say has none: symbolic numbers)
    ask = getattr(R, "characteristic", None)
    return ask() if ask is not None else 0


def _exact(x):
    """An element of ZZ, QQ or a ring of real numbers as an int or Fraction;
    a ValueError for NaN and the infinities."""
    sa = _sa()
    if isinstance(x, (int, type(sa.Integer(0)))):
        return int(x)
    if sa.parent(x) is sa.QQ:
        return _Frac(int(x.numerator()), int(x.denominator()))
    exact = getattr(x, "exact_rational", None)
    if exact is not None and not hasattr(x, "as_integer_ratio"):
        if x.is_NaN() or x.is_infinity():
            raise ValueError("a weight must be finite, got %r" % (x,))
        return _exact(exact())
    return _Frac(*_ratio(x))


def _rational(x):
    """An int or Fraction as an element of QQ."""
    return _sa().QQ(x.numerator) / x.denominator


def _into_real(R, x, bits):
    """An int or Fraction rounded once into R, whose _real_bits are given."""
    size = _round_root(_Frac(x) ** 2, *bits)
    if R is _sa().RDF:
        try:
            size = float(size)
        except OverflowError:
            size = math.inf
        return R(-size if x < 0 else size)
    # (both exact: at most that many digits, and a power of 2)
    return R(-size.numerator if x < 0 else size.numerator) / R(size.denominator)


def _parts(x):
    """The two parts of an element of a field of complex numbers, exactly."""
    return _exact(x.real()), _exact(x.imag())


def _into_complex(C, z, bits):
    """A pair of ints or Fractions rounded once into C, a field of complex
    numbers whose parts have the _real_bits given."""
    sa = _sa()
    R = sa.RDF if C is sa.CDF else sa.RealField(bits[0])
    return C(*(_into_real(R, x, bits) for x in z))


def _converted(ring, w):
    """w as an element of ring. An integer modulo n goes by its least
    representative, if the ring has characteristic 0; so does a constant of
    another finite field, into RealField() and ComplexField()."""
    try:
        return ring(w)
    except TypeError:
        sa, source = _sa(), _sa().parent(w)
        if (not _characteristic(source) or _characteristic(ring) or _kind(w) in ("Polynomial", "MPolynomial")
                or ring in (sa.SR, getattr(sa, "AA", None), getattr(sa, "QQbar", None))):
            raise
        if source.order() != _characteristic(source) and (_real_bits(ring) or _complex_bits(ring) or (0, 0))[1] is not None:
            raise
        return ring(sa.ZZ(w))


def _weight_in(ring, w):
    """A weight as an element of ring: ring(w), and a residue as _converted()
    has it (but not in p-adic numbers, which take none of another modulus). A
    text that the ring can't read is a TypeError, but a ValueError over RDF and
    the fields of complex numbers.

    EXAMPLES::

        sage: from _sage_graph import _weight_in
        sage: _weight_in(QQ, '1/2'), _weight_in(QQ, GF(7)(3)), _weight_in(ZZ['x'], '3').parent()
        (1/2, 3, Univariate Polynomial Ring in x over Integer Ring)
        sage: _weight_in(RR, 'x')
        Traceback (most recent call last):
        ...
        TypeError: 'x' is no element of Real Field with 53 bits of precision
    """
    sa = _sa()
    try:
        return ring(w) if hasattr(ring, "prime") else _converted(ring, w)
    except (NameError, ValueError):
        if not isinstance(w, str) or ring is sa.RDF or _complex_bits(ring) is not None:
            raise
        raise TypeError("%r is no element of %s" % (w, ring)) from None


def _weighted_edges(graph, order, weighted, base_ring=None, **given):
    """(ring, number of rows, whether they are arcs, [(i, j, weight)]), i and
    j being places in order: an undirected edge once, parallel edges together.
    An unweighted edge counts 1.

    The numbers are those of the graph's own adjacency_matrix() or
    weighted_adjacency_matrix(), to which the keywords given go. If a
    subclass has another one, all that its matrix says is taken."""
    name = "weighted_adjacency_matrix" if weighted else "adjacency_matrix"
    method = getattr(graph, name)
    ours = getattr(method, "__func__", None) is getattr(GenericGraph, name)
    index, weights = {v: i for i, v in enumerate(order)}, None
    if weighted or not ours:
        try:
            weights = method(vertices=order, **given)
        except TypeError:
            raise TypeError("the edge labels are not weights with a common parent") from None
    ring = base_ring if base_ring is not None else _sa().ZZ if weights is None else weights.base_ring()
    n, arcs = len(order), graph._directed
    if ours:
        places = ((i, index[v], labels) for i, u in enumerate(order) for v, labels in graph._adj[u].items())
        edges = [(i, j, len(labels) if weights is None else weights[i, j]) for i, j, labels in places if arcs or i <= j]
    else:
        n, arcs = weights.nrows(), True
        edges = [(i, j, weights[i, j]) for i in range(n) for j in range(n) if weights[i, j]]
    if base_ring is not None:
        edges = [(i, j, _converted(base_ring, w)) for i, j, w in edges]
    return ring, n, arcs, edges


def _filled(ring, n, entries):
    """The n x n matrix over ring with the entries {(i, j): value}."""
    _sq_shape(n)
    rows = [[0] * n for _ in range(n)]
    for (i, j), x in entries.items():
        rows[i][j] = x
    return _sa().matrix(ring, rows)


def _is_prime(n):
    # (trial division as far as it is quick)
    if n < 2 ** 32:
        return n > 1 and all(n % p for p in range(2, math.isqrt(n) + 1))
    return bool(_sa().is_prime(n))


def _residue_root(d, n):
    """The least r >= 0 with r^2 = d modulo n, or None: for a prime n by the
    method of Tonelli and Shanks, else by trying."""
    d %= n
    r = math.isqrt(d)
    if r * r == d:
        return r  # (a lesser one would have a square less than d)
    if not _is_prime(n):
        if n > 10 ** 6:
            raise NotImplementedError("square roots modulo %d, which is no prime" % n)
        return next((r for r in range(n // 2 + 1) if (r * r - d) % n == 0), None)
    if d == 0 or n == 2:
        return d
    if pow(d, (n - 1) // 2, n) != 1:
        return None
    odd, twos = n - 1, 0
    while odd % 2 == 0:
        odd, twos = odd // 2, twos + 1
    z = next(z for z in range(2, n) if pow(z, (n - 1) // 2, n) != 1) if twos > 1 else n - 1
    c, r, t = pow(z, odd, n), pow(d, (odd + 1) // 2, n), pow(d, odd, n)
    # (always r^2 = d t, and the order of t is a power of 2, less each time)
    while t != 1:
        k, power = 0, t
        while power != 1:
            k, power = k + 1, power * power % n
        b = pow(c, 1 << (twos - k - 1), n)
        twos, c = k, b * b % n
        r, t = r * b % n, t * c % n
    return min(r, n - r)


def _root_generator(field):
    """A generator of the multiplicative group of a field with p^k elements:
    z, the field's generator, if it is one, else the first of z^e + c z^j, by
    j, e and c, and then of z^e + c z + c'. The numbers c go through the
    powers of the least primitive root modulo p. (Found from Sage's printed
    square roots.) None if there is none among them."""
    p, q, z = int(field.characteristic()), int(field.order()), field.gen()

    def generates(x, order):
        return all(not x ** (order // l) == 1 for l in range(2, order + 1) if order % l == 0 and _is_prime(l))
    if generates(z, q - 1):
        return z
    k = next(k for k in range(1, q) if p ** k == q)
    c = next(c for c in range(1, p) if generates(field(c), p - 1))
    c = [field(pow(c, i, p)) for i in range(1, p)]
    candidates = itertools.chain(
        (z ** e + a * z ** j for j in range(k - 1) for e in range(j + 1, k) for a in c),
        (z ** e + a * z + b for e in range(2, k) for a in c for b in c))
    return next((x for x in candidates if not x == 0 and generates(x, q - 1)), None)


def _field_roots(field, numbers):
    """The square roots of the numbers in a finite field that is not a prime
    field: of the two, the lower power of _root_generator(field)."""
    q = int(field.order())
    if q % 2 == 0:
        return [d ** (q // 2) for d in numbers]
    for d in numbers:
        if not d == 0 and not d ** ((q - 1) // 2) == 1:
            raise ValueError("%s must be a perfect square" % (d,))
    g = _root_generator(field) if q < 65536 else None
    if g is None:
        return [d.sqrt() for d in numbers]
    roots = {d: d for d in numbers if d == 0}
    r, square, step, missing = field(1), field(1), g * g, {d for d in numbers if not d == 0}
    while missing:
        if square in missing:
            missing.remove(square)
            roots[square] = r
        r, square = r * g, square * step
    return [roots[d] for d in numbers]


def _number_root(field, d):
    """The square root of d in a number field, or None if there is none. Of
    the two: in a field embedded in the real numbers the positive one; in a
    quadratic field the one that is positive (without an embedding: if the
    generator is the larger root), or has a positive real part; else the one
    with a positive first coefficient."""
    values, f = [_exact(x) for x in d.list()], field.defining_polynomial()
    degree = f.degree()
    values += [0] * (degree - len(values))
    if not any(values[1:]):
        r = _rational_root(values[0])
        if r is not None:
            return field(_rational(r))
        if degree % 2:
            return None
    t = field.gen()
    try:
        place = float(t) if field.gen_embedding() is not None else None
    except (TypeError, ValueError):
        place = None  # (not real)
    if degree != 2:
        square, r = d.is_square(root=True)
        if not square:
            return None
        if place is None:
            less = next(x for x in reversed([_exact(x) for x in r.list()]) if x) < 0
        else:
            less = float(r) < 0
        return -r if less else r
    # t = s - h, where s^2 = e and h is rational; d = u + v s
    h = _Frac(_exact(f[1])) / (2 * _exact(f[2]))
    e = h * h - _Frac(_exact(f[0])) / _exact(f[2])
    u, v = values[0] - h * values[1], values[1]
    sign = -1 if e > 0 and place is not None and place < -h else 1
    # (a + b s)^2 = u + v s: a^2 + e b^2 = u and 2 a b = v, so a^2 is (u + n) / 2 or (u - n) / 2, n^2 = u^2 - e v^2
    a = 0
    if not v:
        b = _rational_root(u / e)
    else:
        n = _rational_root(u * u - e * v * v)
        a = None if n is None else _rational_root(_Frac(u + n) / 2) or _rational_root(_Frac(u - n) / 2)
        b = _Frac(v) / (2 * a) if a else None
    if b is None:
        return None
    if sign * b < 0 and (not a or e > 0 and e * b * b > a * a):
        a, b = -a, -b
    return field(_rational(_Frac(a + b * h))) + field(_rational(b)) * t


def _rational_root(x):
    """The square root of an int or Fraction, if it is one and rational."""
    if x < 0:
        return None
    a, b = math.isqrt(x.numerator), math.isqrt(x.denominator)
    return _Frac(a, b) if a * a == x.numerator and b * b == x.denominator else None


def _polynomial_root(ring, d):
    """The square root of a polynomial in one variable, from its first
    coefficient on, whose root is taken in the ring of the coefficients; or
    None."""
    c = d.list()
    base, n = ring.base_ring(), len(c) - 1
    if n % 2:
        return None
    if n and (_real_bits(base) or _complex_bits(base)):
        raise NotImplementedError("square roots of polynomials over %s" % (base,))
    first = _ring_root(base, c[n])
    if first is None:
        return None
    if n and _characteristic(ring) == 2:
        raise NotImplementedError("square roots of polynomials over %s" % (base,))
    m = n // 2
    r = [0] * m + [first]
    for k in range(m - 1, -1, -1):
        r[k] = (c[m + k] - sum((r[i] * r[m + k - i] for i in range(k + 1, m)), 0)) / (2 * first)
    for k in range(m):
        if not c[k] - sum((r[i] * r[k - i] for i in range(k + 1)), 0) == 0:
            return None
    return ring(r)


def _ring_root(ring, d):
    """The square root of d in an exact ring that is no field of algebraic
    numbers (or in its field of fractions), or None if there is none."""
    sa, kind = _sa(), _kind(d)
    if ring is sa.ZZ or ring is sa.QQ:
        r = _rational_root(_exact(d))
        return None if r is None else _rational(r)
    if _characteristic(ring) and kind not in ("Polynomial", "MPolynomial"):
        n = int(_characteristic(ring))
        if ring.order() != n:
            return _field_roots(ring, [d])[0]
        r = _residue_root(int(d), n)
        return None if r is None else ring(r)
    if kind == "NumberFieldElement":
        return _number_root(ring, d)
    if kind == "Polynomial":
        return _polynomial_root(ring, d)
    if kind == "MPolynomial":
        if d.degree() <= 0:
            r = _ring_root(ring.base_ring(), d.constant_coefficient())
            return None if r is None else ring(r)
        if d.degree() % 2:
            return None
        square, r = d.is_square(root=True)
        return r if square else None
    if _is_fraction(d):
        a, b = d.numerator(), d.denominator()
        r = _ring_root(a.parent(), a * b)
        return None if r is None else ring(r) / ring(b)
    bits = _real_bits(ring)
    if bits is not None:
        return None if d < 0 else _into_real(ring, _round_root(_Frac(_exact(d)), *bits), bits)
    if ring is getattr(sa, "AA", None) and d < 0:
        return None
    if ring in (sa.SR, getattr(sa, "AA", None), getattr(sa, "QQbar", None)) or _complex_bits(ring):
        return d.sqrt()
    raise NotImplementedError("square roots in %s" % (ring,))


def _is_fraction(x):
    """Whether x is a quotient of polynomials."""
    try:
        return _kind(x.denominator()) in ("Polynomial", "MPolynomial")
    except (AttributeError, TypeError, ValueError, NotImplementedError):
        return False


def _constant(x):
    """The rational number that x is, if it is one in ZZ, QQ, a number field
    or among polynomials or their fractions; else None."""
    kind = _kind(x)
    if kind == "Expression":
        return None
    if kind in ("Polynomial", "MPolynomial"):
        return None if x.degree() > 0 else _constant(x.constant_coefficient())
    if kind == "NumberFieldElement":
        return None if any(x.list()[1:]) else _exact(x.list()[0])
    if isinstance(x, (int, _Frac, type(_sa().Integer(0)))) or _sa().parent(x) is _sa().QQ:
        return x if isinstance(x, _Frac) else _exact(x)
    if _is_fraction(x):
        a, b = _constant(x.numerator()), _constant(x.denominator())
        return None if a is None or b is None else _Frac(a) / b
    return None


def _symbolic(diagonal, entries):
    """The entries of the normalized Laplacian matrix as symbolic numbers."""
    SR = _sa().SR
    constants = [_constant(d) for d in diagonal], {at: _constant(x) for at, x in entries.items()}
    if None not in constants[0] and None not in constants[1].values():
        out = {}
        for at, (c, p, q) in _normalized_entries(*constants)[0].items():
            out[at] = SR(_rational(c))
            for r in (p, q):
                if r != 1:
                    out[at] = out[at] * SR(_rational(r)).sqrt()
        return out
    degrees = [None if d == 0 else SR(d) for d in diagonal]
    roots = [SR(1) if d is None else d.sqrt() for d in degrees]
    out = {}
    for (i, j), x in entries.items():
        x = SR(x)
        if i != j:
            x = x / (roots[i] * roots[j])
        elif degrees[i] is not None:
            x = x / degrees[i]
        out[i, j] = x
    return out


def _divided(ring, roots, entries, degrees=None):
    """The entries over ring, x at (i, j) divided by the roots i and j, or if
    the degrees are given and these two are the same, by that."""
    out = {}
    for (i, j), x in entries.items():
        same = degrees is not None and degrees[i] == degrees[j] and not degrees[i] == 0
        out[i, j] = ring(x) / (ring(degrees[i]) if same else ring(roots[i]) * ring(roots[j]))
    return out


def _complex_bits(R):
    """The _real_bits of the parts, if R is a field of floating-point complex
    numbers; else None."""
    sa = _sa()
    if R is getattr(sa, "CDF", _NO_DEFAULT_WEIGHT):
        return 53, -1074
    try:
        bits = int(R.precision())
        return (bits, None) if R == sa.ComplexField(bits) else None
    except (AttributeError, TypeError, ValueError, OverflowError, NotImplementedError):
        return None


def _laplacian_parts(n, edges, arcs, indegree=True, signless=False):
    """_laplacian_entries() for weights that are _parts()."""
    (x, a), (y, b) = (_laplacian_entries(range(n), [(i, j, w[k]) for i, j, w in edges], arcs, indegree, signless) for k in (0, 1))
    return list(zip(x, y)), {at: (a.get(at, 0), b.get(at, 0)) for at in dict.fromkeys([*a, *b])}


def _determinant(ring, n, entries, size):
    """The determinant of the n x n matrix over ring with the entries
    {(i, j): x}, or if size is true its absolute value; rounded once over
    real and complex numbers."""
    sa = _sa()
    bits, parts = _real_bits(ring), _complex_bits(ring)
    if parts is None and bits is None and ring is not sa.ZZ and ring is not sa.QQ:
        total = _filled(ring, n, entries).determinant() if n else ring(1)
        order = ring.order() if _characteristic(ring) and _kind(total) not in ("Polynomial", "MPolynomial") else 0
        if n and order == _characteristic(ring) != 0 and not _is_prime(int(order)):
            raise TypeError("spanning trees with weights in %s" % (ring,))  # (as in Sage)
        if not size:
            return total
        message = "the trees of a weighted digraph are counted by an absolute value, and %s has none" % (ring,)
        if _kind(total) in ("Polynomial", "MPolynomial") or _is_fraction(total):
            raise TypeError(message)
        if _characteristic(ring):
            raise (ArithmeticError if order == _characteristic(ring) and _is_prime(int(order)) else TypeError)(message)
        try:
            return abs(total)
        except AttributeError:
            raise TypeError(message) from None
    # (each row times a common denominator)
    common, rows = [1] * n, [[(0, 0)] * n for _ in range(n)]
    for (i, j), x in entries.items():
        x = (_exact(x), 0) if parts is None else x if isinstance(x, tuple) else _parts(x)
        rows[i][j] = x
        common[i] = math.lcm(common[i], *(_Frac(t).denominator for t in x))
    divisor = math.prod(common)
    if divisor.bit_length() > 10 ** 7:
        raise NotImplementedError("the weights' denominators are too large")
    rows = [[(int(x * c), int(y * c)) for x, y in row] for c, row in zip(common, rows)]
    if parts is not None and size:
        # (the square of the absolute value is the determinant of the real
        # matrix that acts on the two parts)
        double = [[x for x, _ in row] + [-y for _, y in row] for row in rows] + [[y for _, y in row] + [x for x, _ in row] for row in rows]
        square = int(sa.matrix(sa.ZZ, double).determinant()) if n else 1
        R = sa.RDF if ring is sa.CDF else sa.RealField(parts[0])
        return _into_real(R, _round_root(_Frac(square, divisor ** 2), *parts), parts)
    if parts is not None:
        return _into_complex(ring, [_Frac(x, divisor) for x in _complex_determinant(rows)], parts)
    total = _Frac(int(sa.matrix(sa.ZZ, [[x for x, _ in row] for row in rows]).determinant()) if n else 1, divisor)
    total = abs(total) if size else total
    if bits is not None:
        return _into_real(ring, total, bits)
    return sa.Integer(int(total)) if ring is sa.ZZ else _rational(total)


def _normalized_residues(ring, diagonal, entries):
    """_normalized() over the integers modulo n. One number that is no square
    has a root in a field with n^2 elements, if n is a prime."""
    n = int(_characteristic(ring))
    degrees, roots, others = [int(d) % n for d in diagonal], [], set()
    for d in degrees:
        if n > 10 ** 6 and math.gcd(d, n) not in (1, n) and math.isqrt(d) ** 2 != d:
            raise ArithmeticError("%d has no inverse modulo %d" % (d, n))
        r = _residue_root(d, n) if d else 1
        if r is None:
            if math.gcd(d, n) > 1:
                raise ArithmeticError("%d has no inverse modulo %d" % (d, n))
            others.add(d)
        elif math.gcd(r, n) > 1:
            raise ZeroDivisionError("%d has no inverse modulo %d" % (r, n))
        roots.append(r)
    if not others:
        return ring, _divided(ring, roots, entries)
    if len(others) > 1:
        raise TypeError("the square roots of %s modulo %d are in no common ring" % (sorted(others), n))
    d, = others
    if not _is_prime(n):
        raise NotImplementedError("%d has no square root modulo %d" % (d, n))
    try:
        x = _sa().PolynomialRing(ring, "x").gen()
        field = _sa().GF(n * n, "sqrt%d" % d, modulus=x * x - d)
        entries = {at: int(x) for at, x in entries.items()}
        return field, _divided(field, [field.gen() if r is None else r for r in roots], entries)
    except (TypeError, ValueError, AttributeError) as e:
        raise NotImplementedError("the square root of %d modulo %d: no field for it (%s)" % (d, n, e)) from None


def _normalized(ring, bits, diagonal, entries):
    """(ring, entries) of the normalized Laplacian matrix, from the result of
    _laplacian_entries; the ring is the one in which the square roots are."""
    sa = _sa()
    if _complex_bits(ring):
        entries = _normalized_parts(diagonal, entries, *bits)
        return ring, {at: _into_complex(ring, x, bits) for at, x in entries.items()}
    some = next((d for d in diagonal if not d == 0), None)
    if bits is not None:
        if any(d < 0 for d in diagonal):
            ring = sa.CDF if ring is sa.RDF else sa.ComplexField(bits[0])
            return _normalized(ring, bits, [(d, 0) for d in diagonal], {at: (x, 0) for at, x in entries.items()})
        entries = _normalized_entries(diagonal, entries, *bits)
        return ring, {at: _into_real(ring, x, bits) for at, x in entries.items()}
    if some is None:
        return ring, entries
    if ring is sa.ZZ or ring is sa.QQ:
        out, rational = _normalized_entries(diagonal, entries)
        if rational:
            return sa.QQ, {at: _rational(c) for at, (c, _, _) in out.items()}
        return sa.SR, _symbolic(diagonal, entries)
    if ring is sa.SR:
        return ring, _symbolic(diagonal, entries)
    kind, n = _kind(some), _characteristic(ring)
    polynomials = kind in ("Polynomial", "MPolynomial")
    if n and not polynomials and ring.order() == n:
        return _normalized_residues(ring, diagonal, entries)
    try:
        if n or polynomials or _is_fraction(some) or kind == "NumberFieldElement":
            degrees = [ring(1) if d == 0 else d for d in diagonal]
            roots = _field_roots(ring, degrees) if n and not polynomials else [_ring_root(ring, d) for d in degrees]
            if any(r is None for r in roots):
                if n:
                    raise TypeError("no symbolic square roots over %s" % (ring,))
                if kind == "NumberFieldElement" and ring.gen_embedding() is None:
                    raise ValueError("a vertex has a degree that is not a square in %s" % (ring,))
                return sa.SR, _symbolic(diagonal, entries)
            if kind == "Polynomial" or kind == "MPolynomial" and any(r.degree() > 0 for r in roots):
                ring = ring.fraction_field()
            return ring, _divided(ring, roots, entries)
        if ring is sa.AA and any(d < 0 for d in diagonal):
            ring = sa.QQbar
        scale = [ring(1) if d == 0 else 1 / ring(d).sqrt() for d in diagonal]
        return ring, {(i, j): scale[i] * ring(x) * scale[j] for (i, j), x in entries.items()}
    except AttributeError as e:
        raise NotImplementedError("the normalized Laplacian matrix over %s (%s)" % (ring, e)) from None


class GenericGraph:
    """Common code of Graph and DiGraph.

    EXAMPLES::

        sage: isinstance(graphs.CycleGraph(3), Graph), isinstance(digraphs.Circuit(3), DiGraph)
        (True, True)
    """

    _directed = False
    # the vertices' _Order, once it is needed
    _places = None
    _weight_open = False  # (a digraph from data that leaves open whether it is weighted: Sage's None)
    # how many of the first vertices are known to be their own places (_spots)
    _seen = 0
    # whether it was asked for with sparse=False, which only decides how a vertex's neighbours are listed (the labels, which
    # Sage's dense graphs lose, are kept)
    _dense = False
    # and the room that _Order starts with: a copy has it for just its own vertices
    _room = 10

    def __init__(self, data=None, pos=None, loops=None, format=None, weighted=None, data_structure='sparse', vertex_labels=True, name=None, multiedges=None, convert_empty_dict_labels_to_None=None, sparse=True, immutable=False, hash_labels=None):
        """A graph from data:

        - None or an integer n: no edges, the vertices 0, ..., n - 1;
        - [vertices, edges], a list of edges (u, v) or (u, v, label), or
          [vertices, f] with an edge wherever f(u, v) is true;
        - a dictionary {u: [neighbours]} or {u: {v: label}}, with lists of
          labels for parallel edges;
        - a matrix: a square one (for a Graph a symmetric one) is an adjacency
          matrix, any other an incidence matrix;
        - a graph6 or sparse6 string, for a DiGraph a dig6 string;
        - another graph or digraph.

        The options, all by keyword or in this order:

        - pos: {vertex: (x, y)}, used if data has no positions of its own;
        - loops, multiedges, weighted: whether loops and parallel edges are
          allowed and whether the labels are weights; None leaves it to data;
        - format: the name of data's form, instead of guessing it;
        - immutable=True, or data_structure='static_sparse': a graph that
          cannot be changed and has a hash; hash_labels says whether that
          reads the labels (None: if the graph is weighted). It lists its
          vertices sorted if they can be, but those of [vertices, edges] in
          the order given (with multiedges=True as a graph that can be
          changed does);
        - sparse=False, or data_structure='dense', changes nothing about the
          graph's edges, labels and settings: there is one storage;
        - name: the graph's name;
        - convert_empty_dict_labels_to_None: a label {} becomes None;
        - vertex_labels changes nothing: any hashable object is a vertex.

        EXAMPLES::

            sage: Graph(3).size(), Graph({0: [1, 2]}).size(), DiGraph([(0, 1), (1, 0)]).size()
            (0, 2, 2)
            sage: G = Graph([(0, 1, 'a')], name='G', immutable=True); G
            G: Graph on 2 vertices
            sage: list(Graph([[9, 4], [(4, 9)]], immutable=True)), list(Graph([(9, 4)], immutable=True))
            ([9, 4], [4, 9])
            sage: Graph({0: [1, 1]}).allows_multiple_edges(), Graph(G, loops=True).allows_loops()
            (True, True)
            sage: Graph([(0, 1), (0, 1)], multiedges=True, data_structure='dense').size()
            2
        """
        from collections.abc import Mapping
        # The storage options come first, before data is looked at (the printed answers).
        dense = False
        if sparse is not None and not sparse:
            if data_structure != "sparse":
                raise ValueError("sparse=False is another name for data_structure='dense': give only one of the two options")
            dense = True
        elif isinstance(data_structure, str) and data_structure == "dense":
            dense = True
        if not immutable:
            _check_storage(data_structure)
        frozen = bool(immutable) or data_structure == "static_sparse"
        self._dense = dense and not frozen
        # (a Graph has empty rows in _in, where a DiGraph has the edges that enter a vertex)
        self._adj, self._in = {}, {}
        self._immutable, self._multiedges = False, bool(multiedges)
        self._name = self._pos = self._pos3 = self._hash_labels = None
        self._loops, self._weighted = None, None if weighted is None else bool(weighted)
        self._weight_open = False
        form = "int"
        if data is not None or format is not None:
            form = self._fill(data, format, loops, multiedges, weighted, name, convert_empty_dict_labels_to_None, frozen)
        elif loops is not None:
            self._loops = bool(loops)
        if self._weighted is None:
            # (for these the manual's weighted=None stays undecided in a digraph; copy() asks for it)
            self._weight_open = self._directed and form in (
                "dict_of_lists", "dict_of_dicts", "adjacency_matrix", "incidence_matrix", "dig6", "vertices_and_edges")
        self._loops, self._multiedges, self._weighted = bool(self._loops), bool(self._multiedges), bool(self._weighted)
        # What data gives (_from_graph) and what the arguments say: a name given wins, positions given don't.
        if name is not None:
            self._name = str(name)
        elif self._name is None:
            self._name = ""
        if self._pos is None and pos is not None:
            # (no dictionary, but not empty: get_pos() and a copy have the TypeError)
            self._pos = dict(pos) if isinstance(pos, Mapping) else {} if hasattr(pos, "__len__") and not len(pos) else pos
        if hash_labels is not None:
            self._hash_labels = bool(hash_labels)
        if frozen:
            # [vertices, edges] stay in the order of the graph read, all others are sorted as far as they can be; that
            # is the order given, or with multiedges=True (but not for a rule) the one of a mutable graph
            turn = form == "rule" or form in ("list_of_edges", "vertices_and_edges") and not multiedges
            self._freeze(self._adj if turn else self._vertex_order(), sort=form != "vertices_and_edges")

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
        self._places = _Order.fixed(order)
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

    def _format_of(self, data):
        """The name of the form in which data describes a graph: one of
        format='s, or 'graph' for a graph. A ValueError for anything else.

        EXAMPLES::

            sage: Graph([[1, 2], [3, 4]]).edges(sort=True, labels=False)
            [(1, 2), (3, 4)]
            sage: Graph([[1, 2], [(1, 2)]]).edges(sort=True, labels=False)
            [(1, 2)]
            sage: Graph(5.0)
            Traceback (most recent call last):
            ...
            ValueError: This input cannot be turned into a graph
        """
        integer = type(_sa().Integer(0))
        if type(data).__module__.partition(".")[0] == "numpy" and not isinstance(data, (str, list, dict)):
            raise ValueError("This input cannot be turned into a graph")  # (its integers too, though they may be ints)
        return _kind_of(data, self._directed, _is_matrix, lambda x: isinstance(x, GenericGraph), _is_networkx, _is_igraph,
                        lambda x: isinstance(x, integer), _is_vector, _is_rule)

    def _fill(self, data, format, loops, multiedges, weighted, name, empty_to_none, immutable=False):
        """Read data into the new graph, in the form that format names or,
        if it is None, in the form that data has; the form's name.

        EXAMPLES::

            sage: Graph({0: [1, 1]}).size(), DiGraph([[0, 1, 2], lambda u, v: u > v]).size()
            (2, 3)
            sage: Graph(([1, 2], [(1, 2)]), format='vertices_and_edges').edges(sort=True)
            [(1, 2, None)]
            sage: Graph(5, format='bogus')
            Traceback (most recent call last):
            ...
            ValueError: Unknown input format 'bogus'
        """
        # (any object may be a flag: its truth value counts)
        loops, multiedges, weighted = [None if flag is None else bool(flag) for flag in (loops, multiedges, weighted)]
        self._loops, self._weighted = loops, weighted
        given = format
        if format is None:
            format = self._format_of(data)
        elif format not in ("NX", "igraph") and (format not in _FORMATS
                                                 or format in (_GRAPH_ONLY if self._directed else _DIGRAPH_ONLY)):
            raise ValueError("%s input format '%s'" % ("unknown" if self._directed else "Unknown", format))
        # (an immutable graph's vertices and edges are added one by one, unless multiedges=True)
        in_turn = immutable and not multiedges

        def add_edges(edges):
            self.add_edges(self._in_turn(edges) if in_turn else edges)
        if format in ("graph", "Graph", "DiGraph"):
            if not isinstance(data, GenericGraph):
                raise AttributeError("format '%s' needs a graph, not %r" % (format, type(data).__name__))
            if format == "Graph" and data._directed:
                raise ValueError("format 'Graph' needs a graph, not a digraph")
            if format == "DiGraph" and not data._directed and data._multiedges:
                # (a loop is one arc here, but two for to_directed() and without a format)
                D = DiGraph(name=data._name, weighted=data._weighted, multiedges=True, loops=data._loops, pos=data._pos,
                            hash_labels=data._hash_labels)
                D.add_vertices(data._vertex_order())
                D.add_edges(arc for u, v, labels in data._listed() for label in reversed(_label_order(labels))
                            for arc in ([(u, v, label), (v, u, label)] if u != v else [(u, v, label)]))
                data = D
            self._from_graph(data, loops, multiedges, weighted, name)
        elif format == "int":
            if _is_matrix(data):
                # (compared with 0 by its first entry that isn't 0, and then no integer)
                first = next((x for x in (data[i, j] for i in range(data.nrows()) for j in range(data.ncols())) if x), 0)
                if first and not _negative(first):
                    raise TypeError("a matrix is no integer")
                data = -1 if first else 0
            self._from_int(data)
        elif format == "rule":
            rule, vertices = data[1], data[0]
            if _is_vector(rule):
                def rule(*_):
                    raise TypeError("a vector is no function of two vertices")
            if hasattr(type(vertices), "__next__"):
                # (it can be read only once: for the loops, if nothing says whether there are any, and what
                # that leaves are the vertices; as in Sage there are no edges)
                if loops is None:
                    self._loops = any(rule(v, v) for v in vertices)
                if immutable and not self._directed:
                    # (an immutable graph has its edges, and the vertices that are their ends)
                    add_edges([(u, v) for u, v in itertools.combinations(vertices, 2) if rule(u, v)])
                else:
                    self.add_vertices(vertices)
            else:
                self._from_rule(list(vertices), rule, immutable)
        elif format == "vertices_and_edges":
            for vs in ([v] for v in data[0]) if in_turn else [data[0]]:
                self.add_vertices(vs)
            add_edges(data[1])
        elif format == "list_of_edges":
            add_edges(data)
        elif format in ("dict_of_dicts", "dict_of_lists"):
            self._from_adjacency(data, format, multiedges, empty_to_none)
        elif format in ("graph6", "sparse6", "dig6"):
            if not isinstance(data, str):
                kind = "dig6" if self._directed else "graph6"
                raise ValueError("if input format is %s, then %s_string must be a string" % (kind, "dig6" if self._directed else "g6"))
            self._from_string(data, given, loops, multiedges)
        elif format in ("NX", "igraph"):
            if format == "NX" and not _is_networkx(data):
                raise ValueError("the second parameter must be a NetworkX (Multi)(Di)Graph")
            raise NotImplementedError("graphs of the package %s cannot be read" % ("NetworkX" if format == "NX" else format))
        else:
            if format == "weighted_adjacency_matrix" and weighted is False:
                raise ValueError("format 'weighted_adjacency_matrix' with weighted=False")
            if not _is_matrix(data):
                raise AssertionError("format '%s' needs a matrix" % format)
            if format == "incidence_matrix":
                self._from_incidence(data, multiedges)
            elif format == "seidel_adjacency_matrix":
                self._from_seidel(data)
            else:
                # (on purpose not as in Sage: a square matrix that isn't symmetric is no Graph's, a ValueError there)
                self._from_matrix(data, multiedges, format)
        return format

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
        """Make the empty graph a copy of a graph or digraph, with its
        settings where loops, multiedges and weighted are None, its name (not
        a digraph's for a Graph), its positions, if every vertex has one (a
        TypeError if they are no dictionary), and its hash_labels. An option name is __init__'s business.

        A Graph is made from a digraph by to_undirected() and the other way
        round by to_directed(). If loops are refused a Graph leaves them out,
        and of parallel edges, if these are refused, it keeps the first that
        is listed; a DiGraph raises a ValueError. But loops that the digraph
        itself no longer allows (allow_loops(False, check=False)) are left out.
        With multiedges=True a Graph keeps both of two opposite edges; without
        it, of a digraph that has no parallel edges, only one.

        EXAMPLES::

            sage: G = Graph([(0, 1, 'a'), (0, 1, 'b'), (1, 1, 'c')], loops=True, multiedges=True)
            sage: Graph(G).size(), DiGraph(G).size()
            (3, 6)
            sage: H = Graph(G, loops=False, multiedges=False); H.edges(sort=True)
            [(0, 1, 'b')]
            sage: DiGraph(G, loops=False)
            Traceback (most recent call last):
            ...
            ValueError: loops=False, but the graph has loops
            sage: Graph(DiGraph([(0, 1, 'a'), (1, 0, 'b')]), multiedges=True).edges(sort=True)
            [(0, 1, 'a'), (0, 1, 'b')]
            sage: D = DiGraph([(0, 0), (0, 1)], loops=True)
            sage: D.allow_loops(False, check=False); D.copy().edges(sort=True, labels=False), D.copy().in_degree()
            ([(0, 1)], [0, 1])
        """
        self._loops = data._loops if loops is None else loops
        self._multiedges = data._multiedges if multiedges is None else multiedges
        self._weighted = bool(data._weighted) if weighted is None else weighted
        if self._directed or not data._directed:
            self._name = data._name
        self._hash_labels = data._hash_labels
        self._pos = data.get_pos()
        given = data
        if data._directed != self._directed:
            data = data.to_directed() if self._directed else data.to_undirected()
        order, places = data._layout()
        adj, inn = data._stored_anew()
        if self._multiedges and not self._directed and given._directed and not given._multiedges:
            # (to_undirected() has kept one of two opposite edges: here both, in the order in which it would add them)
            for u, v, labels in given._edge_buckets(by_tail=True):
                back = given._adj[v].get(u) if u != v else None
                if back and len(adj[u][v]) == 1:
                    adj[u][v][:] = _label_order(labels + back)  # (the one list of both rows)
        if not self._loops:
            for v, row in adj.items():
                if v in row:
                    if self._directed and data._loops:
                        raise ValueError("loops=False, but the graph has loops")
                    del row[v]
                    if self._directed:
                        del inn[v][v]
        if not self._multiedges and data._multiedges:
            for row in adj.values():
                for labels in row.values():
                    if len(labels) > 1:
                        if self._directed:
                            raise ValueError("multiedges=False, but the graph has multiple edges")
                        del labels[1:]  # (the one list of both rows)
        self._adj, self._in = adj, inn
        # A copy has room for its own vertices (printed answers on the order in which it lists more of them).
        self._room = max(10, len(order))
        if places is not None or order and order[-1] >= self._room:
            self._places = _Order(order, self._room)

    def _found_loop(self, message):
        """data has a loop: loops are allowed from now on, or a ValueError
        with this message if they were refused (loops=False).

        EXAMPLES::

            sage: Graph({0: [0]}).allows_loops(), Graph({0: [1]}).allows_loops()
            (True, False)
            sage: Graph({0: [0]}, loops=False)
            Traceback (most recent call last):
            ...
            ValueError: loops=False, but the vertex 0 is its own neighbour
        """
        if self._loops is None:
            self._loops = True
        elif not self._loops:
            raise ValueError(message)

    def _from_rule(self, vertices, rule, in_turn=False):
        for vs in [[v] for v in vertices] if in_turn else [vertices]:
            self.add_vertices(vs)
        if vertices and not callable(rule):
            raise TypeError("%r object is not callable" % type(rule).__name__)
        loops = []
        for i, u in enumerate(vertices):
            for j, v in enumerate(vertices if self._directed else vertices[i:]):
                # (a vertex and itself, but not one that is given twice)
                if j == 0 and self._loops is False and not self._directed:
                    continue
                if rule(u, v):
                    if u == v:
                        self._found_loop("cannot add edge from %r to %r in graph without loops" % (u, v))
                        if not self._directed:
                            loops.append((u, v, None))  # (after the other edges)
                            continue
                    self._add_edge(u, v, None)
        for e in loops:
            self._add_edge(*e)

    def _from_adjacency(self, data, format, multiedges, empty_to_none):
        """Read {u: neighbours} (format 'dict_of_lists') or {u: {v: label}}
        ('dict_of_dicts').

        The vertices are the keys, and then the neighbours. Neighbours come in
        anything that has a length (a string's are its characters), or in an
        iterator, which is read once. If multiedges is None parallel edges are
        allowed if a neighbour is repeated, or if all labels are lists, which
        are then the labels of parallel edges, and one of them isn't empty.
        multiedges=True needs such lists, and for False a list is one label.

        A Graph may have an edge in the rows of both of its ends. Of single
        labels the later one is kept; parallel edges are read from the row of
        the end that comes first.

        EXAMPLES::

            sage: Graph({0: [1, 2], 1: [0]}).edges(sort=True, labels=False)
            [(0, 1), (0, 2)]
            sage: Graph({0: {1: 'a'}, 1: {0: 'b'}}).edges(sort=True)
            [(0, 1, 'b')]
            sage: Graph({0: {1: ['a', 'b']}, 1: {0: ['c']}}).edges(sort=True)
            [(0, 1, 'a'), (0, 1, 'b')]
            sage: Graph({0: {1: ['a', 'b']}}, multiedges=False).edges(sort=True)
            [(0, 1, ['a', 'b'])]
            sage: Graph({0: iter([1, 2])}).edges(sort=True, labels=False)
            [(0, 1), (0, 2)]
            sage: DiGraph({'a': 'bc'}).edges(sort=True, labels=False)
            [('a', 'b'), ('a', 'c')]
            sage: DiGraph({0: [1, 1]}, multiedges=False)
            Traceback (most recent call last):
            ...
            ValueError: multiedges=False, but the edge from 0 to 1 is given more than once
        """
        from collections.abc import Mapping
        if not isinstance(data, Mapping):
            raise _no_dictionary(data, format)
        lists = format == "dict_of_lists"
        rows = list(data.values())
        if not lists:
            for v, row in zip(data, rows):
                if not isinstance(row, dict):
                    raise ValueError("format 'dict_of_dicts' needs a dictionary of the neighbours of %r, not %r" % (v, type(row).__name__))
        else:
            # (a string is read by its characters; but if loops aren't allowed yet, a vertex that is none can't be looked
            # for in it, and so it is a TypeError)
            for v, row in zip(data, rows):
                kind = str if isinstance(row, str) else (int, bytes) if isinstance(row, bytes) else object
                if not (self._loops or isinstance(v, kind)) or not hasattr(row, "__len__") and not hasattr(type(row), "__next__") or not _has_iter(row):
                    raise TypeError("the neighbours of %r must be in a list, not %r" % (v, type(row).__name__))
            rows = [_read_once(v, row) if hasattr(type(row), "__next__") else row for v, row in zip(data, rows)]
        # (counted by their lengths, before anything as long as they are is made)
        entries = sum(map(len, rows))
        what = "A graph from a dictionary with %d keys and %d neighbours" % (len(rows), entries)
        _guard_graph_memory(what, _VERTEX_BYTES * len(rows) + _EDGE_BYTES * entries, "one graph")
        keys = list(data)
        labels = None
        if lists:
            rows = [list(row) for row in rows]
        else:
            labels = [list(row.values()) for row in rows]
            rows = [list(row) for row in rows]
            if empty_to_none:
                def plain(x):
                    return None if isinstance(x, dict) and not x else x
                labels = [[[plain(y) for y in x] if isinstance(x, list) and not _is_vector(x) else plain(x) for x in given] for given in labels]
        for v, row in zip(keys, rows):
            if v in row:
                self._found_loop("loops=False, but the vertex %r is its own neighbour" % (v,))
        # A Graph with parallel edges reads a pair of vertices only where it comes first; the rows are looked at as sets.
        turn = {} if self._directed else {v: i for i, v in enumerate(keys)}
        found = {}

        def counted(i, w):
            j = turn.get(w, i)
            if j < i and j not in found:
                found[j] = set(rows[j])
            return j >= i or keys[i] not in found[j]
        several = False  # (whether labels are lists of parallel edges' labels)
        if lists:
            repeated = next(((v, row) for v, row in zip(keys, rows) if len(set(row)) < len(row)), None)
            if repeated and multiedges is False:
                v, row = repeated
                seen = set()
                w = next(w for w in row if w in seen or seen.add(w))
                raise ValueError("multiedges=False, but the edge from %r to %r is given more than once" % (v, w))
            self._multiedges = bool(repeated) if multiedges is None else multiedges
        else:
            wrong = None
            if multiedges is not False:
                wrong = next(((v, w) for v, row, given in zip(keys, rows, labels) for w, x in zip(row, given)
                              if not isinstance(x, list) or _is_vector(x)), None)
                several = wrong is None
            if multiedges and wrong:
                raise ValueError("multiedges=True needs a list of labels for every edge, which %r to %r has not" % wrong)
            self._multiedges = bool(multiedges) or several and any(
                x and counted(i, w) for i, (row, given) in enumerate(zip(rows, labels)) for w, x in zip(row, given))
        # (each vertex once; so one new vertex for all the Nones, before each of them is an edge's new end)
        vertices = dict.fromkeys(keys)
        for row in rows:
            vertices.update(dict.fromkeys(row))
        further = sum(max(0, len(x) - 1) for given in labels for x in given) if several else 0
        _guard_graph_memory(what, _VERTEX_BYTES * len(vertices) + _EDGE_BYTES * entries + _PARALLEL_BYTES * further, "one graph")
        self.add_vertices(vertices)
        if lists and not self._multiedges:
            self.add_edges((v, w, None) for v, row in zip(keys, rows) for w in row)
        elif lists:
            self.add_edges((v, w, None) for i, (v, row) in enumerate(zip(keys, rows)) for w in row if counted(i, w))
        elif several:
            self.add_edges((v, w, x) for i, (v, row, given) in enumerate(zip(keys, rows, labels))
                           for w, xs in zip(row, given) if counted(i, w) for x in xs)
        else:
            self.add_edges((v, w, x) for v, row, given in zip(keys, rows, labels) for w, x in zip(row, given))

    def _from_matrix(self, data, multiedges, format):
        """Read an adjacency matrix: the entry in row i and column j is about
        the edge from i to j. A square matrix must be symmetric for a Graph.
        With a format named it needn't be square: it has a vertex for each
        row, and for a column past the last row if there is an edge to it; a
        Graph reads the entries with j >= i. Unless loops=True the diagonal is
        looked through for a loop, down to the first; an IndexError if it
        ends before the rows do.

        If the graph isn't weighted an entry k stands for k parallel edges (on
        the diagonal, k loops), and for one edge if multiedges is False. In a
        weighted graph an entry that isn't 0 is the label of one edge. With
        weighted=None the graph is weighted if an entry is negative or no
        integer; a DiGraph then has the labels, but doesn't call itself
        weighted.

        EXAMPLES::

            sage: Graph(matrix([[0, 2], [2, 1]])).edges(sort=True, labels=False)
            [(0, 1), (0, 1), (1, 1)]
            sage: Graph(matrix([[0, 2], [2, 1]]), weighted=True).edges(sort=True)
            [(0, 1, 2), (1, 1, 1)]
            sage: Graph(matrix([[0, 1/2], [1/2, 0]])).weighted(), DiGraph(matrix([[0, -1], [0, 0]])).weighted()
            (True, False)
            sage: DiGraph(matrix([[0, 2, 1]]), format='adjacency_matrix').edges(sort=True, labels=False)
            [(0, 1), (0, 1), (0, 2)]
            sage: Graph(matrix([[0, 1], [2, 0]]), format='adjacency_matrix')
            Traceback (most recent call last):
            ...
            ValueError: the adjacency matrix of a Graph must be symmetric
        """
        n, m = int(data.nrows()), int(data.ncols())
        directed, given = self._directed, data.list()
        # (is_symmetric() finds two infinities or two NaNs different, but they may be labels; floating point numbers that
        # differ in their last digits are the same to it)
        if not directed and n == m and not all(
                x == y or x != x and y != y for i in range(n) for x, y in zip(given[i * n:i * n + i], given[i:i * n:n])
                ) and not data.is_symmetric():
            raise ValueError("the adjacency matrix of a Graph must be symmetric")
        entries = [(at // m, at % m, x) for at, x in enumerate(given) if x and (directed or at // m <= at % m)]
        counts = [_whole_entry(x) for _, _, x in entries]
        # (what isn't read has its say on the settings all the same: weighted, parallel edges)
        others = [_whole_entry(x) for at, x in enumerate(given) if x and at // m > at % m] if n != m and not directed else []
        # (zeros too, for one of them: over CC there are no integers)
        integral = None not in counts and None not in others and (not given or _whole_entry(given[0]) is not None)
        counting = integral and all(k > 0 for k in counts + others)
        open_ = self._weighted is None and format != "weighted_adjacency_matrix"
        if self._weighted is False and not counting:
            raise ValueError("weighted=False, but the matrix has an entry that is no nonnegative integer")
        if open_:
            labelled = not counting
            if labelled and not directed:
                self._weighted = True
            elif not labelled:
                self._weighted = None if directed else False
        else:
            self._weighted = self._weighted is not False
            labelled = self._weighted
        loop = None if self._loops else next((i for i in range(n) if i >= m or given[i * m + i]), None)
        if loop is not None:
            if loop >= m:
                raise IndexError("the diagonal of the %d x %d matrix ends before its row %d" % (n, m, loop))
            self._found_loop("loops=False, but the matrix has the entry %r on its diagonal" % (data[loop, loop],))
        if multiedges is None:
            multiedges = not labelled and any(k > 1 for k in counts + others)
        self._multiedges = multiedges
        further = sum(counts) - len(counts) if multiedges and not labelled else 0
        _guard_graph_memory("A graph on %d vertices with %d edges" % (n, len(entries) + further),
                            _VERTEX_BYTES * max(n, m) + _EDGE_BYTES * len(entries) + _PARALLEL_BYTES * further, "one graph")
        self.add_vertices(range(n))
        if labelled:
            if open_ and integral or data.base_ring() is _sa().ZZ:
                ZZ = _sa().Integer
                self.add_edges((i, j, ZZ(k)) for (i, j, _), k in zip(entries, counts))
            else:
                self.add_edges(entries)
            return
        self.add_edges((i, j, None) for i, j, _ in entries)
        if further:
            for (i, j, _), k in zip(entries, counts):
                self._adj[i][j] *= k  # (in place: the other row has the same list)

    def _from_incidence(self, data, multiedges):
        """Read an incidence matrix: a row for each vertex, a column for each
        edge, as incidence_matrix() gives it. A Graph's column has 1 at the
        edge's two ends, or 2 for a loop, or, if the matrix has a negative
        entry, 1 and -1 at the ends; a DiGraph's has -1 where the edge starts
        and 1 where it ends, and a column of zeros (a loop, whose vertex isn't
        known) is left out. -1 is a negative number: in GF(5), where it is 4,
        no edge starts, but where -1 is 1 it does, in the first of two rows.

        EXAMPLES::

            sage: M = matrix([[1, 0, 1], [1, 2, 0], [0, 0, 1]])
            sage: Graph(M, format='incidence_matrix').edges(sort=True, labels=False)
            [(0, 1), (0, 2), (1, 1)]
            sage: DiGraph(matrix([[-1, 1], [1, 0], [0, -1]])).edges(sort=True, labels=False)
            [(0, 1), (2, 0)]
            sage: DiGraph(matrix(GF(2), [[1, 1], [1, 0], [0, 1]])).edges(sort=True, labels=False)
            [(0, 1), (0, 2)]
            sage: Graph(matrix([[1, 1], [1, 0], [0, 0]]))
            Traceback (most recent call last):
            ...
            ValueError: column 1 of the incidence matrix is no edge: its entries must be 1 and 1, or one 2, and else 0
        """
        n, m = int(data.nrows()), int(data.ncols())
        columns = [[] for _ in range(m)]
        negative = False
        for at, x in enumerate(data.list()):
            if x:
                columns[at % m].append((at // m, x))
                negative = negative or _negative(x)
        edges = []
        for j, column in enumerate(columns):
            if self._directed:
                if not column:
                    continue
                if len(column) != 2:
                    raise ValueError("column %d of the incidence matrix is no edge: it must have two entries that aren't 0, -1 and 1" % j)
                (u, x), (v, y) = column
                if not (_minus_one(x) and y == 1):
                    if not (x == 1 and _minus_one(y)):
                        raise ValueError("column %d of the incidence matrix is no edge: it goes from the entry -1 to the entry 1" % j)
                    u, v = v, u
            elif negative:
                if len(column) == 1:
                    raise ValueError("column %d of the oriented incidence matrix has only one entry that isn't 0" % j)
                if len(column) != 2 or not any(x == a and y == -a for (_, x), (_, y) in [column] for a in (1, -1)):
                    raise ValueError("column %d of the oriented incidence matrix is no edge: its entries must be 1 and -1, and else 0" % j)
                u, v = column[0][0], column[1][0]
            elif len(column) == 2 and column[0][1] == 1 and column[1][1] == 1:
                u, v = column[0][0], column[1][0]
            elif len(column) == 1 and column[0][1] == 2:
                u = v = column[0][0]
                self._found_loop("loops=False, but column %d of the incidence matrix is a loop" % j)
            else:
                raise ValueError("column %d of the incidence matrix is no edge: its entries must be 1 and 1, or one 2, and else 0" % j)
            edges.append((u, v, None))
        self._multiedges = len(set(edges)) < len(edges) if multiedges is None else multiedges
        _guard_graph_memory("A graph on %d vertices with %d edges" % (n, len(edges)), _VERTEX_BYTES * n + _EDGE_BYTES * len(edges), "one graph")
        self.add_vertices(range(n))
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
        """Read a graph6 or sparse6 string, for a DiGraph a dig6 string, up to
        the end of its first line. format is the one that was asked for, or
        None; then a header >>graph6<< or >>sparse6<<, or >>dig6<<, is allowed.

        The formats are McKay's: n, and then the bits of the adjacency matrix,
        a graph6 string's by the columns of its upper triangle, a dig6
        string's by rows (it is digraph6 without the '&' in front); a sparse6
        string has ':' in front and lists the edges. If a header or format
        says sparse6, any first character counts as the ':'. A string that
        ends within n is an IndexError, any other mistake a RuntimeError.

        EXAMPLES::

            sage: Graph('DQc').edges(sort=True, labels=False)
            [(0, 2), (0, 4), (1, 3), (3, 4)]
            sage: Graph(':Fa@x^').edges(sort=True, labels=False)
            [(0, 1), (0, 2), (1, 2), (5, 6)]
            sage: DiGraph('DI?AO?').edges(sort=True, labels=False)
            [(0, 2), (0, 4), (3, 1), (3, 4)]
            sage: DiGraph('>>dig6<<AO').edges(labels=False), Graph('DQc', format='sparse6').order()
            ([(0, 1)], 18)
            sage: Graph('DQ')
            Traceback (most recent call last):
            ...
            RuntimeError: the string seems corrupt: it is too short for a graph on 5 vertices
            sage: DiGraph('A_').edges(labels=False), DiGraph('A_').allows_loops(), DiGraph('AO').allows_loops()
            ([(0, 0)], True, False)
            sage: Graph('~?')
            Traceback (most recent call last):
            ...
            IndexError: the string seems corrupt: it ends within its number of vertices
        """
        text = text.partition("\n")[0]
        kind = "dig6" if self._directed else format
        if kind is None:
            kind = "sparse6" if text.startswith(":") else "graph6"
        if format is None:
            for name in ("dig6",) if self._directed else ("graph6", "sparse6"):
                if text.startswith(">>%s<<" % name):
                    text, kind = text[len(name) + 4:], name
        if kind == "sparse6":
            text = text[1:]
        # (n takes McKay's 1, 4 or 8 characters; wrong characters are _graph_string's business)
        size = 1 if text[:1] != "~" else 4 if text[1:2] != "~" else 8
        if len(text) < size and all("?" <= c <= "~" for c in text):
            raise IndexError("the string seems corrupt: it %s" % ("ends within its number of vertices" if text else "is empty"))
        n, bits = _graph_string(text, "string")
        if kind == "sparse6":
            return self._from_sparse6(n, bits, multiedges)
        self._multiedges = bool(multiedges)
        size = n * n if kind == "dig6" else n * (n - 1) // 2
        # (McKay's R(x) has as many characters as size bits need; a longer dig6 string is read as Sage reads it)
        if len(bits) < size:
            raise RuntimeError("the string seems corrupt: it is too short for a graph on %d vertices" % n)
        if kind == "graph6" and len(bits) >= size + 6:
            raise RuntimeError("the string seems corrupt: it is too long for a graph on %d vertices" % n)
        _guard_graph_memory("A graph on %d vertices" % n, _VERTEX_BYTES * n + _EDGE_BYTES * bits.count("1", 0, size), "one graph")
        rows = [[] for _ in range(n)]
        at = bits.find("1", 0, size)
        if kind == "dig6":
            while at >= 0:
                rows[at // n].append(at % n)
                at = bits.find("1", at + 1, size)
        else:
            # column j has the bits j(j-1)/2 to j(j+1)/2 - 1
            j = start = 0
            while at >= 0:
                while at >= start + j:
                    start += j
                    j += 1
                rows[at - start].append(j)
                at = bits.find("1", at + 1, size)
        for i, row in enumerate(rows):
            if i in row:
                self._found_loop("loops=False, but the string has a loop at %d" % i)
        self.add_vertices(range(n))
        self.add_edges((i, j, None) for i, row in enumerate(rows) for j in row)

    def _check_mutable(self):
        if self._immutable:
            raise TypeError("this graph is immutable and so cannot be changed")
        self._changes += 1

    _changes = 0  # (for the lists of edges, _Edges: it grows with every change)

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

    def weighted(self, new=None):
        """Whether the edge labels are the graph's weights: they count in ==
        and in the Laplacian matrix. Given new, set it.

        EXAMPLES::

            sage: Graph([(0, 1, 2)]).weighted(), Graph([(0, 1, 2)], weighted=True).weighted()
            (False, True)
            sage: G = Graph([(0, 1, 5)]); G.weighted(), G.weighted(True), G.weighted()
            (False, None, True)
        """
        if new is None:
            return bool(self._weighted)
        self._check_mutable()
        if new not in (True, False):
            raise ValueError("'new' must be a boolean, not %r" % (new,))
        self._weighted = bool(new)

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

    # Whether what is added are another graph's vertices and edges, where None
    # (a vertex after relabel({1: None})) is that vertex, and not a new one.
    _from_vertices = False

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
            if v is None and not self._from_vertices:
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
        if not self._from_vertices:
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
            if v in adj[u]:
                if label is None and adj[u][v] == [None]:
                    return
                self._delete_edge_pair(u, v)  # (and added again)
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
            if plain and u in adj and v in adj and v not in adj[u] and u != v and u is not None and v is not None:
                adj[u][v] = back[v][u] = [label]
                self._changes += 1  # (for every edge: the edges may come from G.edges())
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

    # ---- deleting
    def _delete_edge(self, u, v, label):
        """Delete the first edge from u to v in the order of the list, or the
        first with that label; nothing if there is none.

        EXAMPLES::

            sage: G = Graph([(0, 1, 3), (0, 1, 4), (0, 1, 5)], multiedges=True)
            sage: G.delete_edge(0, 1); G.delete_edge(1, 0, 3); G.edges()
            [(0, 1, 4)]
        """
        hash(v)
        labels = self._adj.get(u, {}).get(v)
        if labels is None:
            return
        if label is not None:
            at = next((i for i in range(len(labels) - 1, -1, -1) if labels[i] == label), None)
            if at is None:
                return
        else:
            # (those without a label come first, then the newest)
            at = next((i for i, x in enumerate(labels) if x is None), len(labels) - 1)
        if len(labels) == 1:
            self._delete_edge_pair(u, v)
        else:
            del labels[at]
            self._changes += 1

    def _delete_edge_pair(self, u, v):
        """Delete all edges from u to v (of a graph: between them).

        EXAMPLES::

            sage: G = Graph([(0, 1), (0, 1), (1, 2)], multiedges=True); G._delete_edge_pair(1, 0); G.edges(labels=False)
            [(1, 2)]
        """
        self._drop(self._adj, u, v)
        if self._directed:
            self._drop(self._in, v, u)
        elif u != v:
            self._drop(self._adj, v, u)

    def _drop(self, rows, u, v):
        """Take v out of the row of u. A row that is left with several
        neighbours keeps what was added and deleted, for _tree_order()."""
        row = rows.get(u)
        if row is None or v not in row:
            return
        self._changes += 1
        if type(row) is not _Row and len(row) > 2:
            rows[u] = row = _Row(row)
        if type(row) is not _Row:
            del row[v]
            return
        places = self._spots()
        row.lose(v, v if places is None else places[v])
        if len(row.events) > 3 * len(row) + 50:
            _tree_order(row, places)  # (which shortens them)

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

    def delete_vertex(self, vertex, in_order=False):
        """Delete a vertex and its edges, or with in_order=True the vertex of
        that number in vertices(sort=True). A ValueError if it isn't there.

        Its position is kept for the case that the vertex is added again, as
        long as nobody asks for the positions in between.

        EXAMPLES::

            sage: G = Graph([(0, 1), (1, 2), (2, 0)]); G.delete_vertex(1); G.vertices(), G.edges(labels=False)
            ([0, 2], [(0, 2)])
            sage: G.delete_vertex(1)
            Traceback (most recent call last):
            ...
            ValueError: vertex (1) not in the graph
            sage: G = Graph([('a', 'c'), ('b', 'c')]); G.delete_vertex(0, in_order=True); G.vertices(sort=True)
            ['b', 'c']
        """
        self._check_mutable()
        if in_order:
            vertex = self.vertices(sort=True)[vertex]
        elif not self._has(vertex):
            raise ValueError("vertex (%s) not in the graph" % (vertex,))
        order = self._ordered()  # (the others keep their places)
        for w in list(self._adj[vertex]):
            if w != vertex:
                self._drop(self._in if self._directed else self._adj, w, vertex)
        for w in list(self._in[vertex]):
            if w != vertex:
                self._drop(self._adj, w, vertex)
        del self._adj[vertex], self._in[vertex]
        order.remove(vertex)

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
        """The name, if there is one, the kind and the number of vertices.

        EXAMPLES::

            sage: Graph([(0, 1)]), DiGraph(1, loops=True, multiedges=True)
            (Graph on 2 vertices, Looped multi-digraph on 1 vertex)
        """
        words = ["Looped"] if self._loops else []
        words.append(("multi-" if self._multiedges else "") + ("digraph" if self._directed else "graph"))
        kind = " ".join(words)
        n = len(self._adj)
        return "%s%s on %d %s" % (self._name + ": " if self._name else "", kind[0].upper() + kind[1:], n,
                                  "vertex" if n == 1 else "vertices")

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
        """The list of the vertices, in the graph's own order, or sorted with
        sort=True, by the values of the function key if it is given. Vertices
        that cannot be compared are a TypeError then.

        With degree, only the vertices of that degree; with vertex_property, a
        function, only those for which it is true (of those of the degree).

        EXAMPLES::

            sage: G = Graph([(3, 1), (1, 2)]); G.vertices(sort=True), G.vertices(sort=True, key=lambda v: -v)
            ([1, 2, 3], [3, 2, 1])
            sage: G.vertices(sort=True, degree=1), G.vertices(degree=1, vertex_property=lambda v: v > 2)
            ([2, 3], [3])
            sage: G.vertices(key=lambda v: -v)
            Traceback (most recent call last):
            ...
            ValueError: a key needs sort=True
        """
        if key is not None and not sort:
            raise ValueError("a key needs sort=True")
        vs = list(self._vertex_order())
        if degree is not None:
            vs = [v for v, d in zip(vs, self.degree(vs)) if d == degree]
        if vertex_property is not None:
            vs = [v for v in vs if vertex_property(v)]
        if sort:
            vs.sort(key=key)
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
        place}, or None if the vertices are places themselves): _Order."""
        places = self._spots()
        return sorted(self._adj) if places is None else self._places.vertices(), places

    def _spots(self):
        """{vertex: its place}, or None if the vertices are places themselves."""
        n = len(self._adj)
        if self._places is None and n > self._seen:
            for i, v in zip(range(n - 1, self._seen - 1, -1), reversed(self._adj)):
                # (the room there is when v is added)
                room = self._room
                while room <= i:
                    room *= 2
                if not isinstance(v, int) or not 0 <= v < room:
                    break
            else:
                self._seen = n
                return None
        return None if self._places is None and n == self._seen else self._ordered().place

    def _ordered(self):
        """The _Order, with the vertices added since it was last used."""
        if self._places is None:
            self._places = _Order(room=self._room)
        if len(self._places.place) < len(self._adj):
            for v in self._adj:
                self._places.add(v)
        return self._places

    def _vertex_order(self):
        """The vertices in the order the graph lists them, which also chooses
        among them (the default root of a digraph's spanning trees, the label
        kept of two opposite edges)."""
        return self._layout()[0]

    def _near(self, neighbors, places):
        """Some neighbours of one vertex, given as they were added, in the
        order the graph lists them: by their places in an immutable or a dense
        graph, else as _tree_order() has them."""
        if self._immutable or self._dense:
            return sorted(neighbors, key=None if places is None else places.__getitem__)
        return _tree_order(neighbors, places)

    def _stored_anew(self, edges=None):
        """A copy's two dictionaries of rows. As in Sage each vertex's edges
        are added by their other ends' places modulo 16, then by _place_key
        (from an immutable or dense graph by their places); or the
        edges are given, [(u, v, labels)]."""
        out, inn = ({v: {} for v in self._adj} for _ in range(2))
        back = inn if self._directed else out

        def own(labels):
            return list(labels) if len(labels) == 1 else _label_order(labels)
        if edges is not None:
            for u, v, labels in edges:
                out[u][v] = back[v][u] = own(labels)
            return out, inn
        order, places = self._layout()
        if places is not None:
            order = sorted(order, key=places.__getitem__)

        fixed = self._immutable or self._dense

        def turn(v):
            p = v if places is None else places[v]
            return p if fixed else (p & 15, _place_key(p))
        for u in order:
            row, new = self._adj[u], out[u]
            for v in sorted(row, key=turn) if len(row) > 1 else row:
                if v not in new:
                    labels = row[v]
                    new[v] = back[v][u] = own(labels)
        return out, inn

    def _listed(self, vertices=None, sort_vertices=True, ignore_direction=False):
        """[(u, v, labels)]: the edges at the vertices given (a vertex or
        several; None: all), parallel ones together, in the order in which
        edges() has them. The lists of labels are the graph's own.

        EXAMPLES::

            sage: Graph([(2, 1, 'a'), (0, 2, 'b')])._listed()
            [(0, 2, ['b']), (1, 2, ['a'])]
        """
        adj, fixed, places = self._adj, self._immutable, self._spots()
        chosen = None
        if vertices is None:
            order = self._vertex_order()
        elif self._has(vertices):
            order = chosen = [vertices]
        else:
            order = [v for v in vertices if v in adj]
            if not fixed:
                order = sorted(dict.fromkeys(order), key=None if places is None else places.__getitem__)
            chosen = set(order)
        near = self._row_order
        if self._directed:
            out = [(v, w, adj[v][w]) for v in order for w in near(adj[v], places)]
            if ignore_direction:
                # the edges that lead into the vertices too; one between two of them is there twice
                into = self._in
                out += [(w, v, into[v][w]) for v in order for w in near(into[v], places)]
            return out
        # an edge between two of the vertices is listed at the end of the smaller
        # place; it leads there, or starts there if the graph is immutable
        out = []
        for v in order:
            row = adj[v]
            here = v if places is None else places[v]
            for w in near(row, places):
                if (w if places is None else places[w]) >= here or chosen is not None and w not in chosen:
                    a, b = (v, w) if fixed else (w, v)
                    if sort_vertices and not fixed:
                        try:
                            if b < a:
                                a, b = b, a
                        except TypeError:
                            pass  # (they stay as they are)
                    out.append((a, b, row[w]))
        return out

    def _arcs(self, tails):
        """[(u, v, labels)], every edge from the vertices given (a graph's at
        both of its ends), as the graph lists them."""
        places = self._spots()
        return [(u, v, self._adj[u][v]) for u in tails for v in self._near(self._adj[u], places)]

    def _edge_buckets(self, sort_vertices=True, by_tail=False):
        """[(u, v, labels)], all edges, parallel ones together, with the ends
        that edges() gives them: with by_tail in the order of edges() too,
        else in any that is the same each time.

        EXAMPLES::

            sage: DiGraph([(1, 0, 'a'), (0, 1, 'b')])._edge_buckets(by_tail=True)
            [(0, 1, ['b']), (1, 0, ['a'])]
            sage: Graph([(2, 1, 'a')])._edge_buckets(), Graph([(2, 1, 'a')])._edge_buckets(sort_vertices=False)
            ([(1, 2, ['a'])], [(2, 1, ['a'])])
        """
        if self._directed and not by_tail:
            return [(u, v, labels) for u, row in self._adj.items() for v, labels in row.items()]
        return self._listed(None, sort_vertices)

    def has_loops(self):
        """Whether the graph has an edge from a vertex to itself.

        EXAMPLES::

            sage: Graph({0: [0]}).has_loops(), Graph(loops=True).has_loops()
            (True, False)
        """
        return any(v in row for v, row in self._adj.items())

    def has_multiple_edges(self):
        """Whether two edges have the same ends (in a digraph, and the same
        direction).

        EXAMPLES::

            sage: Graph({0: [1, 1]}).has_multiple_edges(), Graph(multiedges=True).has_multiple_edges()
            (True, False)
        """
        return self._has_parallel_edges()

    def _has_parallel_edges(self):
        """Whether two edges have the same ends, and in a digraph the same
        direction.

        EXAMPLES::

            sage: DiGraph([(0, 1), (0, 1)], multiedges=True)._has_parallel_edges(), DiGraph([(0, 1), (1, 0)])._has_parallel_edges()
            (True, False)
        """
        if not self._multiedges:
            return False
        return any(len(labels) > 1 for row in self._adj.values() for labels in row.values())

    def edges(self, vertices=None, labels=True, sort=False, key=None, ignore_direction=False, sort_vertices=True):
        """The list of the edges (u, v, label), or (u, v) with labels=False.

        Of a graph with vertices, a vertex or several, only the edges at them;
        of a digraph those that leave them, and with ignore_direction=True
        those that lead to them too (an edge between two of them twice).

        With sort=True they are sorted, by the values of the function key if
        it is given; ends or labels that cannot be compared are a TypeError
        then. An undirected edge has its smaller end first, if the two can be
        compared, unless sort_vertices=False or the graph is immutable.

        Vertices given that the graph doesn't have are left out, but of an
        immutable graph they are a LookupError.

        EXAMPLES::

            sage: G = Graph([(2, 1, 'a'), (0, 2, 'b')]); G.edges(sort=True), G.edges(vertices=1, labels=False)
            ([(0, 2, 'b'), (1, 2, 'a')], [(1, 2)])
            sage: G.edges(sort=True, key=lambda e: e[2]), G.edges(labels=False, sort_vertices=False)
            ([(1, 2, 'a'), (0, 2, 'b')], [(2, 0), (2, 1)])
            sage: D = DiGraph([(1, 0), (2, 0)]); D.edges(vertices=0), D.edges(vertices=0, labels=False, ignore_direction=True)
            ([], [(1, 0), (2, 0)])
            sage: G.edges(vertices=[1, 7], labels=False)
            [(1, 2)]
            sage: G.copy(immutable=True).edges(vertices=[1, 7])
            Traceback (most recent call last):
            ...
            LookupError: the graph has no vertex 7
        """
        if key is not None and not sort:
            raise ValueError("a key needs sort=True")
        if self._immutable and vertices is not None and not self._has(vertices):
            vertices = list(vertices)
            for v in vertices:
                if v not in self._adj:
                    raise LookupError("the graph has no vertex %r" % (v,))
        found = self._listed(vertices, sort_vertices, ignore_direction)
        parallel = self._multiedges and any(len(bucket) > 1 for _, _, bucket in found)
        if not labels:
            out = [(u, v) for u, v, bucket in found for _ in bucket] if parallel else [(u, v) for u, v, _ in found]
        elif parallel:
            out = [(u, v, label) for u, v, bucket in found for label in _label_order(bucket)]
        else:
            out = [(u, v, bucket[0]) for u, v, bucket in found]
        if sort:
            if key is None and labels and parallel:
                out.sort(key=lambda e: (e[0], e[1], _LabelKey(e[2])))
            else:
                out.sort(key=key)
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
        found = self.edges(self._among(vertices), labels, False, None, ignore_direction, sort_vertices)

        def edges():
            yield from found  # (which are looked at when the first one is asked for)
        return edges()

    edges = _followed(edges)  # (from here on: _Edges, that follow the graph)

    def _among(self, vertices):
        """Those of the vertices given that the graph has (None: None)."""
        if vertices is None or self._has(vertices):
            return vertices
        return [v for v in vertices if self._has(v)]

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
        """Whether the graph has an edge (u, v), given as two vertices or as
        one pair or (u, v, label) triple; with a label, one that has it.

        EXAMPLES::

            sage: G = Graph([(0, 1, 'a')]); G.has_edge(1, 0), G.has_edge((0, 1, 'a')), G.has_edge(0, 1, 'b')
            (True, True, False)
            sage: G.has_edge(0, 5), DiGraph([(0, 1)]).has_edge(1, 0)
            (False, False)
        """
        if v is None and label is None:
            u, v, label = _edge_spec(u, True)
        row = self._adj.get(u)
        labels = None if row is None else row.get(v)
        if labels is None:
            hash(v)  # (a TypeError, whether or not u is there)
            return False
        return label is None or any(bool(x == label) for x in labels)

    def edge_label(self, u, v):
        """The label of the edge (u, v); if the graph allows parallel edges,
        the list of all their labels. A LookupError if there is no such edge.

        EXAMPLES::

            sage: Graph([(0, 1, 'a')]).edge_label(1, 0)
            'a'
            sage: Graph([(0, 1, 'a'), (0, 1, 'b')], multiedges=True).edge_label(0, 1)
            ['b', 'a']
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
        return list(self.edges(self._among(vertices), labels, sort))

    def neighbors(self, v, closed=False):
        """The neighbours of v (of a digraph the in-neighbours, then the
        others), in the graph's own order.

        EXAMPLES::

            sage: graphs.CycleGraph(5).neighbors(0)
            [1, 4]
        """
        places = self._spots()
        nb = self._near(self._adj[v], places)
        if self._directed:
            into = self._in[v]
            near = self._near(into, places)
            nb = nb + [u for u in near if u not in self._adj[v]] if self._immutable else near + [u for u in nb if u not in into]
        return [v] + nb if closed and v not in nb else nb  # (a loop has v among them)

    neighbors_out_ = neighbors

    def neighbor_out_iterator(self, v):
        """An iterator over the out-neighbours.

        EXAMPLES::

            sage: sorted(DiGraph({0: [1, 2]}).neighbor_out_iterator(0))
            [1, 2]
        """
        return iter(self.neighbors_out(v))

    def neighbors_out(self, v):
        """The out-neighbours.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).neighbors_out(0)
            [1, 2]
        """
        return self._near(self._adj[v], self._spots())

    def neighbors_in(self, v):
        """The in-neighbours.

        EXAMPLES::

            sage: DiGraph({0: [1, 2], 1: [2]}).neighbors_in(2)
            [0, 1]
        """
        return self._near(self._in[v] if self._directed else self._adj[v], self._spots())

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
        """The matrix that has in row u and column v the number of edges from
        u to v; a loop counts once.

        The rows are the sorted vertices, or the vertices in the order given.
        Other keywords: base_ring (by default ZZ), immutable=True for a matrix
        that cannot be changed. sparse and implementation change nothing:
        there is one storage.

        EXAMPLES::

            sage: Graph({0: [1, 1, 2], 2: [2]}).adjacency_matrix()
            [0 2 1]
            [2 0 0]
            [1 0 1]
            sage: DiGraph([(0, 1), (2, 1)]).adjacency_matrix(vertices=[1, 0, 2], base_ring=QQ)
            [0 0 0]
            [1 0 0]
            [1 0 0]
            sage: Graph([(0, 'a')]).adjacency_matrix()
            Traceback (most recent call last):
            ...
            TypeError: Vertex labels are not comparable. You must specify an ordering using parameter 'vertices'
        """
        ring = kwds.pop("base_ring", None)
        order, immutable = self._matrix_places(vertices, kwds, "adjacency_matrix")
        index = {v: i for i, v in enumerate(order)}
        entries = {(i, index[v]): len(labels) for i, u in enumerate(order) for v, labels in self._adj[u].items()}
        return _graph_matrix(ring if ring is not None else _sa().ZZ, len(order), entries, immutable)

    am = adjacency_matrix

    def weighted_adjacency_matrix(self, sparse=True, vertices=None, default_weight=None, base_ring=None, **kwds):
        """The matrix that has in row u and column v the label of the edge
        from u to v, and 0 if there is none. A NotImplementedError if there
        are parallel edges.

        An edge without a label counts as default_weight; if that is None too
        it is a ValueError. The matrix is over base_ring, into which every
        weight is converted (the error is the ring's if that can't be done),
        by default over the ring that the weights have in common. The other
        arguments are adjacency_matrix()'s.

        EXAMPLES::

            sage: G = Graph([(0, 1, 5), (1, 2, 1/2)]); G.weighted_adjacency_matrix()
            [  0   5   0]
            [  5   0 1/2]
            [  0 1/2   0]
            sage: DiGraph([(0, 1), (1, 1, 3)], loops=True).weighted_adjacency_matrix(default_weight=2)
            [0 2]
            [0 3]
            sage: Graph([(0, 1, '3'), (1, 2, 1/2)]).weighted_adjacency_matrix(base_ring=GF(5))
            [0 3 0]
            [3 0 3]
            [0 3 0]
            sage: Graph([(0, 1, sqrt(2))]).weighted_adjacency_matrix(base_ring=QQ)
            Traceback (most recent call last):
            ...
            TypeError: ...
            sage: Graph([(0, 1)]).weighted_adjacency_matrix()
            Traceback (most recent call last):
            ...
            ValueError: the edge (0, 1, None) has no label: give its weight as default_weight
        """
        if self._multiedges and self.has_multiple_edges():
            raise NotImplementedError("the weighted adjacency matrix of a graph with multiple edges")
        order, immutable = self._matrix_places(vertices, kwds, "weighted_adjacency_matrix")
        index = {v: i for i, v in enumerate(order)}
        entries = {}
        for i, u in enumerate(order):
            for v, labels in self._adj[u].items():
                x = labels[0]
                if x is None:
                    x = default_weight
                    if x is None:
                        raise ValueError("the edge %r has no label: give its weight as default_weight" % ((u, v, None),))
                if base_ring is None and not _is_weight(x):
                    raise TypeError("%r cannot be the weight of the edge from %r to %r: it is in no ring" % (x, u, v))
                entries[i, index[v]] = x
        if base_ring is None and not entries:
            base_ring = _sa().ZZ
        elif base_ring is not None:
            _check_ring(base_ring)
            parent, plain = _sa().parent, (int, type(_sa().Integer(0)))
            for (i, j), x in entries.items():
                if type(x) in plain or parent(x) is base_ring:
                    continue  # (every ring has the integers: the matrix converts them itself)
                # (an undirected edge's weight only once)
                entries[i, j] = entries[j, i] if i > j and not self._directed else _weight_in(base_ring, x)
        return _graph_matrix(base_ring, len(order), entries, immutable)

    def laplacian_matrix(self, weighted=None, vertices=None, **kwds):
        """The Laplacian matrix D - M: M counts the edges from one vertex to
        another (a loop once), and D has its row sums on the diagonal, for a
        digraph its column sums. The rows are the sorted vertices, or the
        vertices in the order given.

        With weighted=True an edge counts by its label (None: if the graph is
        weighted), one without a label by default_weight. Other keywords:

        - indegree=False: D has the row sums of a digraph too;
        - signless=True: D + M;
        - normalized=True: each row and column is divided by the square root
          of its entry in D, if that is not 0;
        - base_ring: the ring in which M and D are formed;
        - immutable=True: the matrix can't be changed;
        - sparse and implementation change nothing: there is one storage.

        EXAMPLES::

            sage: G = Graph([(0, 1, 1), (1, 2, 2), (0, 2, 3), (0, 3, 4)])
            sage: G.laplacian_matrix()
            [ 3 -1 -1 -1]
            [-1  2 -1  0]
            [-1 -1  2  0]
            [-1  0  0  1]
            sage: G.laplacian_matrix(weighted=True)
            [ 8 -1 -3 -4]
            [-1  3 -2  0]
            [-3 -2  5  0]
            [-4  0  0  4]
            sage: G.laplacian_matrix(normalized=True)
            [                   1 -1/6*sqrt(3)*sqrt(2) -1/6*sqrt(3)*sqrt(2)         -1/3*sqrt(3)]
            [-1/6*sqrt(3)*sqrt(2)                    1                 -1/2                    0]
            [-1/6*sqrt(3)*sqrt(2)                 -1/2                    1                    0]
            [        -1/3*sqrt(3)                    0                    0                    1]
            sage: DiGraph([(0, 1), (1, 2)]).laplacian_matrix(normalized=True)
            [ 0 -1  0]
            [ 0  1 -1]
            [ 0  0  1]
            sage: Graph([(0, 1)]).laplacian_matrix(vertices=(1, 0), signless=True)
            [1 1]
            [1 1]
            sage: Graph([(0, 1)]).laplacian_matrix(weighted=True, default_weight=3)
            [ 3 -3]
            [-3  3]
        """
        indegree, normalized = kwds.pop("indegree", True), kwds.pop("normalized", False)
        signless, base_ring = kwds.pop("signless", False), kwds.pop("base_ring", None)
        immutable = kwds.pop("immutable", False)
        kwds.pop("implementation", None)
        weighted = bool(self._weighted if weighted is None else weighted)
        given = {name: kwds.pop(name) for name in ("sparse", "default_weight") if name in kwds and (weighted or name == "sparse")}
        if kwds:
            raise TypeError("laplacian_matrix() got an unexpected keyword argument %r" % next(iter(kwds)))
        if vertices is True:
            raise NotImplementedError("the Laplacian as an endomorphism (vertices=True)")
        if vertices is not None:
            len(vertices)  # (an iterator is a TypeError, as in Sage)
        order = self._matrix_vertices(vertices)
        sa = _sa()
        ring, n, arcs, edges = _weighted_edges(self, order, weighted, base_ring, **given)
        bits, parts = _real_bits(ring), _complex_bits(ring)
        if bits is not None or parts is not None or normalized and (ring is sa.ZZ or ring is sa.QQ):
            try:
                edges = [(i, j, _exact(w) if parts is None else _parts(w)) for i, j, w in edges]
                bits = parts or bits
            except ValueError:
                if normalized:
                    raise
                bits = parts = None  # (an infinity or NaN: summed in the ring)
        if parts is None:
            diagonal, entries = _laplacian_entries(range(n), edges, arcs, indegree, signless)
        else:
            diagonal, entries = _laplacian_parts(n, edges, arcs, indegree, signless)
        if normalized:
            ring, entries = _normalized(ring, bits, diagonal, entries)
        elif bits is not None:
            into = _into_real if parts is None else _into_complex
            entries = {at: into(ring, x, bits) for at, x in entries.items()}
        M = _filled(ring, n, entries)
        if immutable:
            M.set_immutable()
        return M

    kirchhoff_matrix = laplacian_matrix

    def spanning_trees_count(self, root_vertex=None):
        """The number of spanning trees; of a digraph those whose edges all
        lead away from the root, by default the first vertex of list(G).
        Parallel edges are different, and loops are in no tree. In a weighted
        graph every tree counts by the product of its edges' labels (and the
        sum for a digraph is given by its absolute value).

        EXAMPLES::

            sage: graphs.PetersenGraph().spanning_trees_count()
            2000
            sage: D = DiGraph(matrix(3, [0, 1, 0, 0, 0, 1, 1, 1, 0]))
            sage: [D.number_of_spanning_trees(v) for v in [0, 1, 2]]
            [1, 1, 2]
            sage: Graph([(0, 1, 1/2), (1, 2, 3)], weighted=True).spanning_trees_count()
            3/2
            sage: DiGraph(1).spanning_trees_count(5)
            Traceback (most recent call last):
            ...
            ValueError: vertex (5) not in the graph
        """
        if not self._adj:
            return 0  # (an int, as in Sage)
        order = self._vertex_order()
        root = 0
        if self._directed and root_vertex is not None:
            if not self._has(root_vertex):
                raise ValueError("vertex (%s) not in the graph" % (root_vertex,))
            root = order.index(root_vertex)
        sa = _sa()
        if self._weighted:
            infinite = (sa.infinity, -sa.infinity)
            for label in (x for row in self._adj.values() for labels in row.values() for x in labels):
                if type(label) in map(type, infinite) and label in infinite:
                    raise ValueError("a weight must be finite, got %r" % (label,))
        method = self.kirchhoff_matrix
        if getattr(method, "__func__", None) is not GenericGraph.kirchhoff_matrix:
            # (a subclass has another matrix: the determinant without the first row and column; for a
            # digraph that of the whole matrix with 1 more at the root, which is the same for our matrix)
            M = method(vertices=order)
            n, ring = M.nrows(), M.base_ring()
            if n != M.ncols():
                raise ValueError("the Laplacian matrix must be square")
            entries = {(i, j): M[i, j] for i in range(n) for j in range(n)}
            if self._directed:
                if root >= n:
                    raise IndexError("the Laplacian matrix has no row %d" % root)
                entries[root, root] = entries[root, root] + 1
            else:
                n, entries = n - 1, {(i - 1, j - 1): x for (i, j), x in entries.items() if i and j}
            return _determinant(ring, n, entries, self._directed)
        ring, n, arcs, edges = _weighted_edges(self, order, bool(self._weighted))
        bits = _real_bits(ring)
        if bits is not None or ring is sa.ZZ or ring is sa.QQ:
            found = _tree_matrix(range(n), [(i, j, _exact(w)) for i, j, w in edges], arcs, root)
            total = 0
            if found is not None:
                size, entries, _, divisor = found
                if divisor.bit_length() > 10 ** 7:
                    raise NotImplementedError("the weights' denominators are too large")
                total = _Frac(int(_filled(sa.ZZ, size, entries).determinant()) if size else 1, divisor)
            if self._directed:
                total = abs(total)
            if bits is not None:
                return _into_real(ring, total, bits)
            return sa.Integer(int(total)) if ring is sa.ZZ else _rational(total)
        if _complex_bits(ring):
            entries = _laplacian_parts(n, [(i, j, _parts(w)) for i, j, w in edges], arcs)[1]
        else:
            entries = _laplacian_entries(range(n), [e for e in edges if e[0] != e[1]], arcs)[1]
        entries = {(i - (i > root), j - (j > root)): x for (i, j), x in entries.items() if i != root and j != root}
        return _determinant(ring, n - 1, entries, self._directed)

    number_of_spanning_trees = spanning_trees_count

    def to_dictionary(self, edge_labels=False, multiple_edges=False):
        """{vertex: neighbours} (or {vertex: {neighbour: label}}), in the graph's own order.

        EXAMPLES::

            sage: graphs.CycleGraph(4).to_dictionary()
            {0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2]}
        """
        order, places = self._layout()
        if not edge_labels and not multiple_edges:
            return {v: self._near(self._adj[v], places) for v in order}
        # (as edges() has them)
        out = {v: {} for v in order}
        for u, v, labels in self._listed():
            labels = _label_order(labels)
            if u == v and not self._directed:
                labels = [label for label in labels for _ in range(2)]  # (a loop has two ends at its vertex)
            out[u][v] = list(labels) if multiple_edges else labels[-1]
            if not self._directed and u != v:
                out[v][u] = list(labels) if multiple_edges else labels[-1]
        return out if edge_labels else {v: [w for w, labels in row.items() for _ in labels] for v, row in out.items()}

    def _check_ends(self, *vertices):
        for v in vertices:
            if not self._has(v):
                raise ValueError("vertex '%s' is not in the (di)graph" % (v,))

    def distance(self, u, v, by_weight=False, weight_function=None, check_weight=True):
        """The length of a shortest path from u to v (+Infinity if none);
        with by_weight, the least total of the edge labels, or with
        weight_function, of its values at the edges (u, v, label), each as the
        path goes along it. With check_weight=False only the edges that the
        search meets need a weight.

        EXAMPLES::

            sage: graphs.CycleGraph(6).distance(0, 3)
            3
            sage: Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).distance(0, 1, by_weight=True)
            2
            sage: Graph([(0, 1)]).distance(0, 1, weight_function=lambda e: 1/2)
            1/2
        """
        self._check_ends(u, v)
        if u == v:
            return 0
        d = self._search(u, by_weight, None, weight_function, check_weight, target=v)[0].get(v, _sa().infinity)
        if isinstance(d, float) and d != d:
            return float("nan")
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
        self._check_ends(u, v)
        if u == v:
            return [u]
        return _path_to(self._search(u, by_weight, algorithm, weight_function, check_weight, target=v)[1], v)

    def shortest_paths(self, u, by_weight=False, algorithm=None, weight_function=None, check_weight=True, cutoff=None):
        """{v: a shortest path from u to v} for the vertices v that u reaches
        (within cutoff edges, of a breadth-first search: the other algorithms
        ignore cutoff, as in Sage). Negative weights are allowed, unless
        algorithm is one of Dijkstra's; an undirected edge has one weight.

        EXAMPLES::

            sage: Graph([(0, 1), (1, 2)]).shortest_paths(0)
            {0: [0], 1: [0, 1], 2: [0, 1, 2]}
        """
        if not self._has(u):
            raise LookupError("vertex (%s) is not a vertex of the graph" % (u,))
        prev = self._search(u, by_weight, algorithm, weight_function, check_weight, cutoff, every=True)[1]
        return {v: _path_to(prev, v) for v in prev}

    def _search(self, u, by_weight, algorithm, weight_function, check_weight, cutoff=None, every=False, target=None):
        """(distance, predecessor) from u, as far as the target, if one is given."""
        if by_weight or algorithm is not None or weight_function is not None:
            from _sage_graph_more import search
            return search(self, u, by_weight, algorithm, weight_function, check_weight, cutoff, every, target)
        dist, prev, frontier, d = {u: 0}, {u: _START}, [u], 0
        while frontier and (cutoff is None or d < cutoff) and (target is None or target not in dist):
            d += 1
            found = []
            for x in frontier:
                for y in _sorted(self._adj[x]):
                    if y not in dist:
                        dist[y], prev[y] = d, x
                        found.append(y)
            frontier = found
        return dist, prev

    def connected_components(self, sort=False, key=None):
        """The connected components (lists of vertices, the biggest first),
        each in the order of a search from its first vertex, or sorted (by a
        key, if there is one).

        EXAMPLES::

            sage: Graph({0: [1], 2: [3], 4: []}).connected_components()
            [[0, 1], [2, 3], [4]]
            sage: G = Graph([(0, 2), (1, 2)]); G.connected_components(), G.connected_components(sort=True)
            ([[0, 2, 1]], [[0, 1, 2]])
        """
        if key is not None and not sort:
            raise ValueError("a key needs sort=True")
        places, near = self._spots(), self._near

        def neighbors(v):
            row = self._adj[v]
            if not self._directed:
                return near(row, places)
            return near(row, places) + near(self._in[v], places)
        out = self._components(neighbors)
        if key is not None:
            return [sorted(c, key=key) for c in out]
        return [_sorted(c) for c in out] if sort else out

    def _components(self, neighbors=None):
        """connected_components(), or if neighbors isn't given, with the
        vertices of each in no particular order."""
        if neighbors is None:
            if self._directed:
                def neighbors(v):
                    return [*self._adj[v], *self._in[v]]
            else:
                neighbors = self._adj.__getitem__
        seen = set()
        out = []
        for v in self:
            if v in seen:
                continue
            comp = []
            st = [v]
            while st:
                x = st.pop()
                if x in seen:
                    continue
                seen.add(x)
                comp.append(x)
                st.extend([y for y in neighbors(x) if y not in seen])
            out.append(comp)
        out.sort(key=lambda c: -len(c))
        return out

    def is_connected(self):
        """Whether the (underlying) graph is connected.

        EXAMPLES::

            sage: graphs.CycleGraph(4).is_connected(), Graph({0: [], 1: []}).is_connected()
            (True, False)
        """
        return len(self._components()) <= 1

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

    def _new_dense(self, data_structure, sparse):
        """As _new_immutable(): whether it is dense."""
        if data_structure is None and sparse is None:
            return self._dense
        return data_structure == "dense" or sparse is not None and not sparse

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
        # (an immutable graph's weighted or hash_labels as it is already: no change, as in Sage)
        if self._immutable and weighted is not None and bool(weighted) == bool(self._weighted) and not self._weight_open:
            weighted = None
        if self._immutable and hash_labels is not None and hash_labels == self._hash_labels:
            hash_labels = None
        frozen = self._new_immutable(data_structure, sparse, immutable, weighted is not None or hash_labels is not None)
        if frozen and self._immutable and weighted is None and hash_labels is None:
            return self  # (nothing changes, and neither does the graph)
        pos = self._pos
        H = type(self).__new__(type(self))
        GenericGraph.__init__(H, self, weighted=weighted, sparse=frozen or not self._new_dense(data_structure, sparse), immutable=frozen, hash_labels=hash_labels)
        if isinstance(pos, dict):
            # (those of its vertices; also when a vertex has none: get_pos() gives them once that vertex is deleted)
            pos = {v: p for v, p in pos.items() if v in self._adj}
            self._pos, H._pos = pos, dict(pos)
        return H

    def __copy__(self):
        return self.copy(immutable=False)

    def __getstate__(self):
        """What pickle and deepcopy() store: as copy() without the loops that
        are no longer allowed.

        EXAMPLES::

            sage: from copy import deepcopy
            sage: D = DiGraph([(0, 0), (0, 1)], loops=True); D.allow_loops(False, check=False)
            sage: deepcopy(D).edges(sort=True, labels=False), deepcopy(D).in_degree()
            ([(0, 1)], [0, 1])
        """
        state = self.__dict__
        if self._loops or not any(v in row for v, row in self._adj.items()):
            return state
        places = self._spots()
        # (the lists of labels stay the ones that both ends' rows share)
        rows = ({v: {w: row[w] for w in self._near(row, places) if w != v} if v in row else row for v, row in side.items()}
                for side in (self._adj, self._in))
        return dict(state, **dict(zip(("_adj", "_in"), rows)))

    def __deepcopy__(self, memo):
        from copy import deepcopy
        H = object.__new__(type(self))
        memo[id(self)] = H
        H.__dict__.update(deepcopy(self.__getstate__(), memo))
        # (parallel edges are turned round, as in any other copy)
        H._adj, H._in = H._stored_anew(H._listed(sort_vertices=False))
        if not H._immutable:
            # (the vertices are added again, in the order H lists them, to a graph with the usual room: copy() has room for
            # just its own vertices)
            H._room, H._places = 10, _Order(H._vertex_order())
        elif H._multiedges:
            # (and an immutable one with parallel edges is frozen from such a graph)
            H._freeze(_Order(H._vertex_order()).vertices(), sort=False)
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
        from _sage_graph_plot import _plot_graph
        return _plot_graph(self, options)

    def set_latex_options(self, **kwds):
        """Options for LaTeX output (ignored here).

        EXAMPLES::

            sage: G = digraphs.Circuit(3); G.set_latex_options(color_by_label={1: "red"})
        """
        self._latex_options = kwds

    def set_edge_label(self, u, v, l):
        """Give the edge (u, v) the label l. There must be only one such edge.
        In a graph without parallel edges nothing happens if there is none.

        The edge counts as added anew, also if it had this label already: this
        shows in the order in which the graph lists its ends' neighbours.

        EXAMPLES::

            sage: G = Graph([(0, 1, 'a')]); G.set_edge_label(1, 0, 'b'); G.edges()
            [(0, 1, 'b')]
            sage: G = Graph([(0, 1), (0, 1)], multiedges=True); G.set_edge_label(0, 1, 'b')
            Traceback (most recent call last):
            ...
            RuntimeError: there are several edges from 0 to 1, so none of them gets the label
        """
        if self._immutable:
            raise ValueError("this graph is immutable, so its labels cannot be changed; change a copy(immutable=False)")
        if self._multiedges:
            self._need_edge(u, v)
            labels = self._adj[u][v]
            if len(labels) > 1:
                raise RuntimeError("there are several edges from %s to %s, so none of them gets the label" % (u, v))
        else:
            hash(v)
            labels = self._adj.get(u, {}).get(v)
            if labels is None:
                return
        self._delete_edge_pair(u, v)
        self._adj[u][v] = (self._in if self._directed else self._adj)[v][u] = [l]  # (one list for both ends)

    def cartesian_product(self, other):
        """The graph on pairs, adjacent along one coordinate at a time; refused for a graph that allows multiple edges,
        as in Sage, and for another one that has them.

        EXAMPLES::

            sage: P = Graph([(0, 1)]); P.cartesian_product(P).size()
            4
            sage: P.cartesian_product(Graph([(0, 1), (0, 1)], multiedges=True))
            Traceback (most recent call last):
            ...
            ValueError: cartesian_product does not support graphs that allow multiedges
        """
        if self.allows_multiple_edges() or other.has_multiple_edges():
            raise ValueError("cartesian_product does not support graphs that allow multiedges")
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
        product = (DiGraph if self.is_directed() else Graph)(loops=self.has_loops() or other.has_loops())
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
        from _sage_graph_more import _isomorphism
        r = _isomorphism(self, other, edge_labels)
        if certificate:
            return (r is not None, r)
        return r is not None

    def __eq__(self, o):
        """Whether the graphs are the same, by the manual's rule: both directed
        or both not, the same settings for loops, parallel edges and weights,
        the same vertices and the same edges; the labels of the edges only
        count if the graphs are weighted.

        EXAMPLES::

            sage: Graph([(0, 1, 'a')]) == Graph([(1, 0, 'b')]), DiGraph([(0, 1)]) == DiGraph([(1, 0)])
            (True, False)
            sage: Graph([(0, 1, 'a')], weighted=True) == Graph([(1, 0, 'b')], weighted=True)
            False
            sage: Graph(2) == Graph(2, loops=True), Graph(2) == Graph(2, immutable=True)
            (False, True)
        """
        if self is not o:
            if not isinstance(o, GenericGraph) or self._directed != o._directed:
                return False
            if any(bool(getattr(self, x)) != bool(getattr(o, x)) for x in ("_loops", "_multiedges", "_weighted")):
                return False
            if len(self._adj) != len(o._adj):
                return False
        weighted, seen = self._weighted, set()
        for u, row in self._adj.items():
            other = o._adj.get(u)
            if other is None or len(row) != len(other):
                return False
            for v, labels in row.items():
                bucket = other.get(v)
                if bucket is None or len(bucket) != len(labels):
                    return False
                # (an undirected edge is in two rows, its labels are compared once)
                if weighted and v not in seen and not _equal_labels(labels, bucket):
                    return False
            if not self._directed:
                seen.add(u)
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
        """Give the vertices new names.

        perm is a dictionary {old: new}, a function, a permutation, a list or
        any iterable of the new names of vertices(sort=True), or None for the
        numbers 0, 1, 2, ... in the graph's own order (with inplace=False in
        the order of a mutable copy, which can be another). Vertices without a new
        name keep theirs, or are a KeyError with
        complete_partial_function=False. The new names must be different: a
        NotImplementedError if not; with check_input=False only the last of
        the vertices of one name is kept, with its edges.

        With inplace=False the graph stays as it is and the result is a new
        one, immutable if immutable is true, or if it is None and the graph
        is. With return_map=True the map is returned (too), as a dictionary.
        The labels of the edges and the name stay, and so do the positions if
        every vertex has one; if not, they are all lost.

        EXAMPLES::

            sage: G = Graph([(0, 1), (1, 2)]); G.relabel({0: 'a'}); G.edges(labels=False)
            [(1, 'a'), (1, 2)]
            sage: G = Graph([(0, 1), (1, 2)]); G.relabel(lambda v: v + 10, return_map=True) == {0: 10, 1: 11, 2: 12}
            True
            sage: G.relabel([5, 6, 4], inplace=False).edges(sort=True, labels=False), G.vertices(sort=True)
            ([(4, 6), (5, 6)], [10, 11, 12])
            sage: G.relabel(); G.vertices(sort=True)
            [0, 1, 2]
            sage: G.relabel({0: 1})
            Traceback (most recent call last):
            ...
            NotImplementedError: two vertices would get the same name
        """
        if inplace:
            if immutable:
                raise ValueError("only a new graph can be made immutable: use inplace=False")
            if self._immutable:
                raise TypeError("an immutable graph can only be relabelled with inplace=False")
        G = self if inplace else self.copy(immutable=False)
        names = G._new_names(perm, complete_partial_function)
        merged = len(set(names.values())) != len(names)
        if merged and check_input:
            raise NotImplementedError("two vertices would get the same name")
        if merged:
            last = {names[v]: v for v in G._vertex_order()}
            G.delete_vertices([v for v in G._vertex_order() if last[names[v]] is not v])
        G._rename(names)
        if not inplace and (self._immutable if immutable is None else immutable):
            G = G.copy(immutable=True)
        if inplace:
            return names if return_map else None
        return (G, names) if return_map else G

    def _from_sparse6(self, n, bits, multiedges):
        """The edges of a sparse6 string: pairs of a bit b and a number x of as
        many bits as n - 1 has. A Graph allows loops and parallel edges
        unless they are refused."""
        k = (n - 1).bit_length() if n > 1 else 0
        self._multiedges = multiedges is not False
        if self._loops is None:
            self._loops = True
        _guard_graph_memory("A graph on %d vertices" % n, _VERTEX_BYTES * n + _EDGE_BYTES * (len(bits) // (k + 1)), "one graph")
        edges = []
        v = 0
        for at in range(0, len(bits) - k, k + 1):
            if bits[at] == "1":
                v += 1
            x = int(bits[at + 1:at + 1 + k], 2) if k else 0
            if x > v:
                v = x
            elif v < n:
                edges.append((x, v, None))
            if v >= n:
                break  # (what is left only fills the last character)
        self.add_vertices(range(n))
        for x, v, _ in edges:
            if x == v:
                self._found_loop("loops=False, but the string has a loop at %d" % v)
        self.add_edges(edges)

    def _matrix_places(self, vertices, kwds, method):
        """(the vertices in the order of a matrix's rows, whether it is to be
        immutable): the options that the two adjacency matrices share."""
        immutable = kwds.pop("immutable", False)
        kwds.pop("implementation", None)
        if kwds:
            raise TypeError("%s() got an unexpected keyword argument %r" % (method, next(iter(kwds))))
        if vertices is True:
            raise NotImplementedError("the adjacency matrix as an endomorphism (vertices=True)")
        if vertices is not None:
            len(vertices)  # (an iterator is a TypeError, as in Sage)
        order = self._matrix_vertices(vertices)
        _sq_shape(len(order))
        return order, immutable

    # ---- listing
    def _row_order(self, row, places):
        """The vertices of a row in the order in which the graph lists them.

        EXAMPLES::

            sage: G = Graph([(0, 1), (0, 2)]); sorted(G._row_order(G._adj[0], G._spots()))
            [1, 2]
        """
        return self._near(row, places)

    def has_multiple_edges(self, to_undirected=False):
        """Whether two edges have the same ends (in a digraph, and the same
        direction; with to_undirected=True, in either direction).

        EXAMPLES::

            sage: Graph([(0, 1), (0, 1)], multiedges=True).has_multiple_edges(), Graph(multiedges=True).has_multiple_edges()
            (True, False)
            sage: D = DiGraph([(0, 1), (1, 0)]); D.has_multiple_edges(), D.has_multiple_edges(to_undirected=True)
            (False, True)
        """
        if self._has_parallel_edges():
            return True
        return bool(to_undirected and self._directed
                    and any(v != u and u in self._adj[v] for u, row in self._adj.items() for v in row))

    # ---- relabelling
    def _new_names(self, perm, complete):
        """relabel's map as a dictionary of its own.

        EXAMPLES::

            sage: Graph([(0, 1)])._new_names(['a', 'b'], True) == {0: 'a', 1: 'b'}
            True
        """
        if perm is None:
            return {v: i for i, v in enumerate(self._vertex_order())}
        if isinstance(perm, dict):
            names = dict(perm.items())
        elif _is_iterable(perm):
            names = dict(zip(self.vertices(sort=True), perm))
        elif _is_permutation(perm):
            names = {}
            for v in self._vertex_order():
                try:
                    names[v] = perm(v)
                except (TypeError, ValueError):
                    names[v] = v  # (not one of the permutation's points)
        elif callable(perm):
            names = {v: perm(v) for v in self._vertex_order()}
        else:
            raise TypeError("the new names must be a dictionary, a function, a permutation or a list, not %r" % (perm,))
        for v in self._vertex_order():
            if v not in names:
                if not complete:
                    raise KeyError(v)
                names[v] = v
        return names

    def _rename(self, names):
        """Give each vertex v the name names[v], all different. Everything
        stays where it is; the lists of labels stay shared by an edge's ends.

        What a row remembers of neighbours that it lost (_Row) may name
        vertices that are gone, and whose names others get now. So the row
        starts anew, with the neighbours it has in the order in which it lists
        them: added one after the other in that order they are listed so again,
        and later changes find the row as it was.

        EXAMPLES::

            sage: G = Graph([(0, 1, 'x')]); G._rename({0: 1, 1: 0}); G.edges(sort=True)
            [(0, 1, 'x')]
        """
        order = self._ordered()
        for name in ("_pos", "_pos3"):
            pos = getattr(self, name)
            if isinstance(pos, dict):
                # (positions that aren't those of all vertices are no positions)
                setattr(self, name, {names[v]: p for v, p in pos.items() if v in self._adj}
                        if all(v in pos for v in self._adj) else None)

        def renamed(row):
            new = {names[v]: labels for v, labels in row.items()}
            return _Row(new, [(names[v], None) for v in _tree_order(row, order.place)]) if type(row) is _Row else new
        self._adj, self._in = ({names[u]: renamed(row) for u, row in rows.items()} for rows in (self._adj, self._in))
        order.relabel(names)


def _place_key(p):
    """What orders two neighbours whose places agree modulo 16 (_tree_order)."""
    return p * 145533211 & 0xffffffff


class _Row(dict):
    """The neighbours of a vertex that lost some: a dictionary that keeps in
    .events what was added, (v, None), and deleted, (v, its place), in turn."""

    __slots__ = ("events",)

    def __init__(self, row, events=None):
        dict.__init__(self, row)
        self.events = [(v, None) for v in row] if events is None else events

    def __setitem__(self, v, labels):
        if v not in self:
            self.events.append((v, None))
        dict.__setitem__(self, v, labels)

    def lose(self, v, place):
        dict.__delitem__(self, v)
        self.events.append((v, place))

    def __reduce__(self):
        return _Row, (dict(self), self.events)


def _tree_order(row, places):
    """A vertex's neighbours, given as they were added, in the order Sage
    lists them, found from its answers: by their places modulo 16, and those
    with one residue as the levels of a binary search tree have them, from
    left to right (the first one is the root), ordered by _place_key."""
    if len(row) < 2:
        return list(row)
    if len(row) == 2 and type(row) is dict:
        u, v = row
        p, q = (u, v) if places is None else (places[u], places[v])
        return [u, v] if p & 15 <= q & 15 else [v, u]
    turns = [[] for _ in range(16)]
    if type(row) is _Row:
        # (a neighbour that was lost had the place it was lost with)
        had = {}
        for v, lost in reversed(row.events):
            if lost is None:
                p = had[v] if v in had else v if places is None else places[v]
            else:
                p = had[v] = lost
            turns[p & 15].append((v, p, lost is not None))
        for turn in turns:
            turn.reverse()
    else:
        for v in row:
            p = v if places is None else places[v]
            turns[p & 15].append((v, p, False))
    out = []
    for turn in turns:
        if len(turn) < 3:
            left = {v for v, _, lost in turn if lost}
            out += [v for v, _, _ in turn if v not in left]
            continue
        tree = _Tree()
        for v, p, lost in turn:
            (tree.lose if lost else tree.add)(_place_key(p), v)
        out += tree.levels()
    if type(row) is _Row:
        row.events = [(v, None) for v in out]
    return out


class _Tree:
    """The binary search tree of _tree_order(): {key: [left key, right key,
    vertex]}. A key deleted with two subtrees is replaced by the next one or
    the one before, whichever is further down (the next one if both are as
    far)."""

    def __init__(self):
        self.nodes, self.root = {}, None

    def _hang(self, above, side, key):
        if above is None:
            self.root = key
        else:
            self.nodes[above][side] = key

    def add(self, key, v):
        nodes, above, side, at = self.nodes, None, 0, self.root
        while at is not None:
            above, side = at, int(key > at)
            at = nodes[at][side]
        self._hang(above, side, key)
        nodes[key] = [None, None, v]

    def _end(self, key, side):
        """The last key from this one on to the given side, the one above it, and how far down it is."""
        above, far = None, 0
        while self.nodes[key][side] is not None:
            above, key, far = key, self.nodes[key][side], far + 1
        return key, above, far

    def lose(self, key, v):
        nodes, above, side, at = self.nodes, None, 0, self.root
        while at != key:
            above, side = at, int(key > at)
            at = nodes[at][side]
        left, right, _ = nodes.pop(key)
        if left is None or right is None:
            return self._hang(above, side, right if left is None else left)
        before, after = self._end(left, 1), self._end(right, 0)
        other = int(before[2] <= after[2])  # (the side the new key comes from)
        new, over, _ = (before, after)[other]
        if over is not None:
            nodes[over][1 - other] = nodes[new][other]
            nodes[new][other] = (left, right)[other]
        nodes[new][1 - other] = (left, right)[1 - other]
        self._hang(above, side, new)

    def levels(self):
        level = [] if self.root is None else [self.root]
        for key in level:  # (it grows)
            level += [k for k in self.nodes[key][:2] if k is not None]
        return [self.nodes[key][2] for key in level]


def _copied(adj, inn, directed):
    """Copies of a graph's two dictionaries of rows, with label lists of their
    own (one for each edge, shared by its two rows as in the graph). Parallel
    edges are added in the order the graph lists them, which turns it round."""
    def own(labels):
        return list(labels) if len(labels) == 1 else _label_order(labels)

    if directed:
        out = {v: {w: own(labels) for w, labels in row.items()} for v, row in adj.items()}
        return out, {v: {u: out[u][v] for u in row} for v, row in inn.items()}
    out = {}
    for v, row in adj.items():
        out[v] = {w: out[w][v] if w in out else own(labels) for w, labels in row.items()}
    return out, {v: {} for v in adj}


def _equal_labels(left, right):
    """Whether two lists of labels are the same, each as often, in any order.

    One label of each: equal by ==, so that NaN is not equal to itself; of
    several, a label also equals itself. They need no hash and no order.

    EXAMPLES::

        sage: from _sage_graph import _equal_labels
        sage: _equal_labels([1, [2], 'a'], ['a', 1, [2]]), _equal_labels([1, 1, 2], [1, 2, 2])
        (True, False)
        sage: _equal_labels([None], [0]), _equal_labels([1], [1, 1])
        (False, False)
    """
    if len(left) != len(right):
        return False
    if len(left) == 1:
        return bool(left[0] == right[0])
    if all(x is None or type(x) in (str, int) for labels in (left, right) for x in labels):
        counts = {}
        for x in left:
            counts[x] = counts.get(x, 0) + 1
        for x in right:
            counts[x] = counts.get(x, 0) - 1
        return not any(counts.values())
    rest = []
    others = []
    for a, b in zip(left, right):
        if not (a is b or a == b):
            rest.append(a)
            others.append(b)
    for a in rest:
        for i, b in enumerate(others):
            if a is b or a == b:
                del others[i]
                break
        else:
            return False
    return True


def _double(n):
    """The whole number n as a double if that is the same number, else n."""
    try:
        d = float(n)
    except OverflowError:
        return n
    return d if d == n and n else n


def _edge_weight(u, v, label):
    """The weight of the edge from u to v with this label, where labels are
    lengths (by_weight=True): 1 without a label, as the manual says ("the edge
    label l as a weight, if l is not None, else 1"). A ValueError if the label
    is no real number, or NaN: that has no order, so there is no least total.
    Infinity is a weight.

    EXAMPLES::

        sage: Graph([(0, 1), (1, 2, 5/2)]).distance(0, 2, by_weight=True)
        7/2
        sage: Graph([(0, 1, 'a')]).distance(0, 1, by_weight=True)
        Traceback (most recent call last):
        ...
        ValueError: the label of the edge (0, 1, 'a') is no real number, so it cannot be a weight
        sage: Graph([(0, 1, float('nan')), (0, 2, 4)]).distance(0, 2, by_weight=True)
        Traceback (most recent call last):
        ...
        ValueError: the label of the edge (0, 1, nan) is no real number, so it cannot be a weight
    """
    if label is None:
        return 1
    try:
        weight = _real_number(label)
        # (every kind of NaN is a float by now)
        if isinstance(weight, float) and weight != weight:
            raise ValueError("NaN")
        return weight
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError):
        raise ValueError("the label of the edge %r is no real number, so it cannot be a weight" % ((u, v, label),)) from None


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
        from _sage_expr import _ball_signs
        if x._names() or _ball_signs(x, 128)[1] != 0:
            # (not simply a number whose imaginary part is 0)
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


_START = object()  # the predecessor of a search's first vertex (None may be a vertex)


def _path_to(prev, v):
    """The path to v in a tree of predecessors, [] if v isn't in it."""
    if v not in prev:
        return []
    path = [v]
    while prev[path[-1]] is not _START:
        path.append(prev[path[-1]])
    path.reverse()
    return path


_NO_EDGE = object()  # "no such edge" (never equal to a user's label)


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


def _as_parts(g, *parts):
    """g, immutable if every graph it is made of is, as in Sage."""
    return g.copy(immutable=True) if all(p._immutable for p in parts) else g


def _union(graphs, labels, name, weighted=False):
    g = Graph(name=name, weighted=weighted, loops=any(p._loops for p in graphs), multiedges=any(p._multiedges for p in graphs))
    for i, part in enumerate(graphs):
        offset = len(g)
        image = {v: (i, v) if labels == "pairs" else offset + j for j, v in enumerate(part)}
        g.add_vertices(image.values())
        for u, v, label in part.edges(sort=False):
            g.add_edge(image[u], image[v], label)
    return _as_parts(g, *graphs)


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
    g._single_edges()
    groups = _search.edge_classes(g)
    return _sa().Integer(len(groups)) if value_only else _classes(groups, hex_colors)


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
        _search.solver(solver, "Hamiltonian cycle")
        _search.guard(2048 * len(self))
        if len(self) == 2:  # (there and back needs two edges)
            u, v = self
            return len(self._adj[u].get(v, ())) > 1
        return len(self) >= 3 and _search.hamiltonian(self) is not None

    def vertex_connectivity(self, value_only=True, sets=False, k=None, solver=None,
                            verbose=0, *, integrality_tolerance=0.001):
        """Minimum vertex cut size, or test connectivity at least k."""
        if k is not None and k < 1:
            raise ValueError("parameter k must be strictly positive")
        _search.solver(solver, "vertex connectivity")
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
            from sage_permgroup import PermutationGroup
            group = PermutationGroup([], domain=list(self))
            group._gens = generators or group._gens
            group._cache.update(order=size, is_transitive=len(parts) <= 1)
            result.append(group)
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
        """Whether a closed trail runs through every edge once: every degree is
        even, and the vertices that have an edge are connected (Diestel, Graph
        Theory, section 1.8). With path=True, the ends of an open such trail,
        the two vertices of odd degree, or False if there is none.

        A loop is an edge, and counts twice in the degree of its vertex::

            sage: G = Graph([("p", "q"), ("q", "p"), ("r", "r")], loops=True, multiedges=True)
            sage: G.is_eulerian()
            False
            sage: G.add_edge("q", "r"); G.is_eulerian(path=True)
            ('q', 'r')
        """
        _search.guard(2048 * len(self))
        if sum(len(c) > 1 or c[0] in self._adj[c[0]] for c in self._components()) > 1:
            return False
        odd = tuple(v for v, d in self.degree(labels=True).items() if d % 2)
        if path:
            return odd if len(odd) == 2 else False
        return not odd

    def is_forest(self, certificate=False, output="vertex"):
        _search.guard(2048 * len(self))
        acyclic = self.size() == len(self) - len(self._components())
        if not certificate:
            return acyclic
        if acyclic:
            return True, None
        if output not in ("vertex", "edge"):
            raise ValueError("output must be either vertex or edge")
        _, cycle = self.girth(certificate=True)
        if output == "edge":
            if len(cycle) == 2:  # (two parallel edges, there and back)
                u, v = cycle
                a, b = _label_order(self._adj[u][v])[:2]
                return False, [(u, v, a), (v, u, b)]
            cycle = [(u, v, self._adj[u][v][0]) for u, v in zip(cycle, cycle[1:] + cycle[:1])]
        return False, cycle

    def is_cycle(self, directed_cycle=True):
        return bool(self) and self.is_regular(2) and self.is_connected()

    def is_path(self):
        return self.is_tree() and all(d <= 2 for d in self.degree())

    def is_clique(self, vertices=None, directed_clique=False, induced=True, loops=False):
        """Check every pair in the specified vertex set.

        A set with parallel edges induces no clique, as in Sage::

            sage: G = Graph([(0, 1), (0, 1), (1, 2), (0, 2)], multiedges=True)
            sage: G.is_clique(), G.is_clique(induced=False), G.is_clique([1, 2])
            (False, True, True)
        """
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
        if induced and self._has_parallel_edges():
            return not any(len(labels) > 1 for u in vs for v, labels in self._adj[u].items() if v in vs)
        return True

    def is_triangle_free(self, algorithm="dense_graph", certificate=False):
        if algorithm not in ("dense_graph", "bitset", "matrix"):
            _search.single(self)
            _search.simple(self)
            raise ValueError("Algorithm '%s' not yet implemented. Please contribute." % algorithm)
        if algorithm == "dense_graph":
            _search.single(self)
            _search.simple(self)
        if algorithm == "matrix":
            certificate = False
        for u, row in self._adj.items():
            for v in row:
                if v == u:
                    continue
                for w in self._adj[v]:
                    if w in row and w != u and w != v:
                        return (False, [u, v, w]) if certificate else False
        return (True, []) if certificate else True

    def is_strongly_regular(self, parameters=False):
        """Check the common-neighbour counts on edges and nonedges."""
        _search.single(self)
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
        _search.solver(solver, "matching")
        return len(self) % 2 == 0 and 2 * len(_search.matching(self)) == len(self)

    def clique_number(self, algorithm="Cliquer", cliques=None, solver=None, verbose=0,
                      *, integrality_tolerance=0.001):
        # Neither of these backends uses the optional clique list.
        if algorithm not in ("Cliquer", "MILP"):
            raise NotImplementedError("clique number algorithm")
        _search.solver(solver, "clique number")
        _search.single(self)
        return _sa().Integer(len(_search.independent(self, clique=True)))

    def vertex_cover(self, algorithm="Cliquer", value_only=False, reduction_rules=True,
                     solver=None, verbose=0, *, integrality_tolerance=0.001):
        """A smallest vertex cover, by complementing an independent set."""
        _search.solver(solver, "vertex cover")
        independent = set(self.independent_set(algorithm=algorithm))
        return self.order() - len(independent) if value_only else _sorted(set(self) - independent)

    def _distance_search(self, by_weight, algorithm, weight_function, check_weight, operation, exact=False):
        """Prepare one source search, sharing edge conversions across sources.
        Distances of whole weights are whole numbers, never rounded; with DHV
        doubles where a double is the same number. Rational weights are kept
        as they are too, but for DHV and Wiener sums, which use doubles unless
        exact is set (the search's attribute exact finds those sums)."""
        _search.guard(2048 * len(self))
        weighted = by_weight or weight_function is not None
        if algorithm == "BFS" and weighted:
            if operation == "lengths":
                raise ValueError("the 'BFS' algorithm does not work on weighted graphs")
            raise ValueError("algorithm 'BFS' does not work with weights")
        if algorithm == "Floyd-Warshall-Cython" and weighted and operation != "lengths":
            raise ValueError("algorithm 'Floyd-Warshall-Cython' does not work with weights")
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
        table = algorithm == "Floyd-Warshall-Cython"  # (hops only: the same numbers as a search in breadth)
        if algorithm == "iFUB" or ((floyd or table) and operation == "lengths"):
            raise ValueError('unknown algorithm "%s"' % algorithm)
        if table:
            return self._bfs_lengths
        if not floyd and algorithm not in (None, "BFS", "Dijkstra_Boost", "DHV"):
            raise NotImplementedError("distance algorithm %r" % algorithm)
        if not weighted and not floyd:
            if algorithm != "Dijkstra_Boost" or operation != "lengths":
                return self._bfs_lengths

            def hops(u):
                if u not in self._adj:
                    raise ValueError("the starting vertex %s is not in the graph" % (u,))
                return self._bfs_lengths(u)
            return hops

        _search.guard(4096 * len(self) + 1024 * sum(map(len, self._adj.values())))
        adj = {v: {} for v in self}
        first = None
        negative = set()  # (a vertex of every edge of negative weight)
        rational = {v: {} for v in self} if weighted else None  # (the weights as they are, if all are exact)
        whole, beyond = True, None  # (beyond: an edge whose exact weight is beyond every double)

        for edge in self.edges(sort=False):
            x, y, label = edge
            if not weighted:
                adj[x][y] = adj[y][x] = 1
                continue
            try:
                w = weight_function(edge) if weight_function is not None else (1 if label is None else label)
                if check_weight and isinstance(w, (str, bytes)):
                    raise TypeError
                try:
                    d = float(w)
                except OverflowError:
                    if not isinstance(w, (int, type(_sa().Integer(0)), _sa().Rational)):
                        raise
                    d, beyond = w, edge
            except MemoryError:
                raise
            except Exception:
                if not check_weight:
                    raise
                raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
            if first is None:
                first = w
                unit_default = weight_function is None and label is None
            if d < 0:
                negative.add(x)
            if d != d or d == float("inf"):
                continue  # (an edge of weight NaN, or of infinite weight, is as if it weren't there)
            if rational is not None:
                if not isinstance(w, (int, type(_sa().Integer(0)))):
                    whole = False
                    if not isinstance(w, _sa().Rational):
                        rational = None
                if rational is not None and (y not in rational[x] or w < rational[x][y]):
                    rational[x][y] = rational[y][x] = w
            w = w if floyd else d
            # (of parallel edges the lightest)
            if y not in adj[x] or w < adj[x][y]:
                adj[x][y] = adj[y][x] = w
        # (which of the two tables the searches use)
        exact = rational is not None and (exact or whole or algorithm != "DHV" and operation != "wiener")
        if beyond is not None and (rational is None if floyd else not exact):
            raise ValueError("the weight function cannot find the weight of %r" % (beyond,))
        if negative and algorithm == "Dijkstra_Boost" and operation != "lengths":
            raise RuntimeError("Dijkstra requires nonnegative weights")
        if disconnected:
            return None
        if negative and operation != "lengths":
            if operation == "wiener" and len(self._bfs_lengths(next(iter(self)), adj)) < len(self):
                return None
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
                raise ValueError("the starting vertex %s is not in the graph" % (u,))
            # (there and back along an edge of negative weight there is no shortest walk)
            if negative and not negative.isdisjoint(self._bfs_lengths(u, adj)):
                if algorithm == "Dijkstra_Boost":
                    raise RuntimeError("Dijkstra requires nonnegative weights")
                raise ValueError("the graph contains a negative cycle")
            dist = self._dijkstra(u, rational if exact else adj)
            # DHV gives doubles, and the Wiener sum adds the distances as they
            # are. The single-source interface converts back to the first
            # weight's type, but for whole numbers beside fractions.
            if first is None or operation == "wiener":
                return dist
            if algorithm == "DHV":
                return {v: _double(d) for v, d in dist.items()} if whole and rational is not None else dist
            if exact and not whole:
                return {v: _sa().QQ(d) for v, d in dist.items()}
            if isinstance(first, bool):
                return {v: bool(d) for v, d in dist.items()}
            if isinstance(first, int):
                # In the CLI Sage integers share the built-in int type.
                if unit_default or (type(first) is int and _sa()._ints_apart()):
                    n = {v: int(d) for v, d in dist.items()}
                    return n if n == dist else {v: float(d) for v, d in dist.items()}
                if any(int(d) != d for d in dist.values()):
                    raise TypeError("cannot convert non-integral float to integer")
                return {v: _sa().Integer(d) for v, d in dist.items()}
            if isinstance(first, _sa().Rational):
                # (beside weights that aren't exact: sums of doubles, no fractions)
                return {v: float(d) for v, d in dist.items()}
            if _sa()._real_kind(first) == "rr":
                if type(first).__name__ in ("_RealLiteral", "_RealLiteralMP"):
                    raise TypeError("cannot convert a distance to the real edge label type")
                return {v: _sa().RR(d) for v, d in dist.items()}
            if isinstance(first, float):
                return {v: float(d) for v, d in dist.items()}
            raise TypeError("cannot convert float to the edge weight type")

        distances.exact = None if rational is None or whole else lambda u: self._dijkstra(u, rational)
        return distances

    def _dijkstra(self, u, adj):
        """The distances from u, adj being {vertex: {neighbour: weight}}."""
        import heapq
        from math import isfinite
        dist, done = {u: 0}, set()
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
                    dist[y] = candidate
                    k += 1
                    heapq.heappush(heap, (candidate, k, y))
        return dist

    def _bfs_lengths(self, u, adj=None):
        """The numbers of edges from u to the vertices it reaches, along the edges of adj ({vertex: neighbours}) or all."""
        adj = self._adj if adj is None else adj
        if u not in adj:
            label = "(%s)" % u if isinstance(u, int) else repr(u)
            raise LookupError("vertex %s is not a vertex of the graph" % label)
        dist = {u: 0}
        queue = [u]
        for x in queue:
            for y in adj[x]:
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
        return self._eccentricity(v, by_weight, algorithm, weight_function, check_weight, dist_dict, with_labels)

    def _eccentricity(self, v, by_weight, algorithm, weight_function, check_weight, dist_dict, with_labels, exact=False):
        _search.guard(2048 * len(self))
        vs = list(self) if v is None else (v if isinstance(v, list) else [v])
        _search.guard(2048 * len(self) + 256 * len(vs))
        full = set(vs).issuperset(self)
        if algorithm in ("DHV", "Floyd-Warshall-Python", "Floyd-Warshall-Cython") and not full:
            raise ValueError("algorithm '%s' works only if all eccentricities are needed" % algorithm)
        if algorithm is not None or dist_dict is None:
            search = self._distance_search(by_weight, algorithm, weight_function, check_weight, "eccentricity", exact)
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
        if algorithm in ("BFS", "Floyd-Warshall-Cython") and (by_weight or weight_function is not None):
            raise ValueError("algorithm %r does not work with weights" % algorithm)
        if not self:
            if vertices:
                return []
            name = "diameter" if which is max else "radius"
            raise ValueError("%s is not defined for the empty graph" % name)
        if not vertices and algorithm in ("Floyd-Warshall-Python", "Floyd-Warshall-Cython") and len(self) == 1:
            raise TypeError("'int' object is not iterable")
        if not vertices and algorithm is None and (by_weight or weight_function is not None):
            algorithm = "DHV"
        # (which vertices are the farthest is decided with rational weights as they are: their sums as doubles tell
        # equal distances apart)
        ecc = self._eccentricity(None, by_weight, algorithm, weight_function, check_weight, None, True,
                                 exact=vertices and algorithm == "DHV")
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
        """Add up how far apart any two vertices are; u, v and v, u count as one.
        Whole weights are added as whole numbers, however large::

            sage: G = Graph([(4, 7, 3^40), (4, 9, 5), (4, 2, 1)])
            sage: G.wiener_index(by_weight=True) - 3^41
            18
            sage: G.diameter(by_weight=True) - 3^40
            5
        """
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
        if isinstance(total, float):
            if not total.is_integer():
                return total
            if getattr(search, "exact", None) is not None:
                # (a sum of rational numbers that rounding made whole)
                exact = 0
                for i, u in enumerate(vs):
                    row = search.exact(u)
                    for v in vs[i + 1:]:
                        exact += row[v]
                if int(exact) != exact:
                    return total
                total = int(exact)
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
        _search.single(self)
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
        return _as_parts(g, self)

    def subgraph(self, vertices=None, edges=None, inplace=False, vertex_property=None, edge_property=None):
        """Restrict to the selected vertices and edges. A pair selects
        any label, a triple only the specified label."""
        if inplace:
            self._check_mutable()
        # Loops that are no longer allowed (allow_loops(False, check=False))
        # stay in a graph changed in place; a copy leaves them out, unless
        # edges or edge_property pick them: then it is a ValueError.
        dropped = not self._loops and not inplace and edges is None and edge_property is None
        g = Graph(name="Subgraph of (%s)" % self._name, weighted=self._weighted, loops=self._loops or inplace,
                  multiedges=self._multiedges)
        g._from_vertices = True  # (a vertex None is that vertex, not a new one)
        if vertices is not None and vertices in self:
            vertices = [vertices]
        for v in self if vertices is None else vertices:
            if v in self or self._immutable:
                if vertex_property is None or vertex_property(v):
                    if v not in self:
                        raise LookupError("the graph has no vertex %r" % (v,))
                    g.add_vertices([v])
        # Which of the edges between each pair the selectors pick.
        picked = {}
        for e in () if edges is None else edges:
            u, v, label = _edge_spec(e, False)
            if u not in g or v not in g or v not in self._adj[u]:
                continue
            labels = self._adj[u][v]
            mine = picked.setdefault((v, u) if (v, u) in picked else (u, v), [False] * len(labels))
            for i, own in enumerate(labels):
                mine[i] = mine[i] or len(e) == 2 or own == label
        if edges is not None and edge_property is None:
            found = [(u, v, self._adj[u][v]) for u, v in picked]
        else:
            # The predicate of a copy goes by the vertices' places, that of
            # a graph changed in place sees the entire induced graph.
            places = None if edge_property is None or inplace else dict.fromkeys(self)
            found = self._listed(places, sort_vertices=places is None or edges is not None)
        for u, v, labels in found:
            if u not in g or v not in g or dropped and u == v:
                continue
            mine = [edges is None] * len(labels)
            mine = picked.get((u, v), picked.get((v, u), mine))
            for label, keep in zip(labels, mine):
                if (keep or inplace) and (edge_property is None or edge_property((u, v, label))) and keep:
                    g.add_edges([(u, v, label)])
        g._from_vertices = False
        if not inplace:
            # (only if the graph has them for every vertex)
            pos = [self.get_pos(dim) if isinstance(p, dict) else None for dim, p in ((2, self._pos), (3, self._pos3))]
        else:
            pos = [p if isinstance(p, dict) else None for p in (self._pos, self._pos3)]
        g._pos, g._pos3 = (None if p is None else {v: p[v] for v in g if v in p} for p in pos)
        if not inplace:
            return _as_parts(g, self)
        g._loops = self._loops
        self.__dict__.clear()
        self.__dict__.update(g.__dict__)

    def _single_edges(self):
        """Refuse a graph with parallel edges."""
        if self._has_parallel_edges():
            raise NotImplementedError("this method does not support multiple edges yet")

    def subgraph_search(self, G, induced=False):
        """Find a copy of G, requiring nonedges as well when induced."""
        self._single_edges()
        if not isinstance(G, Graph):
            raise ValueError("the two graphs must be undirected")
        _search.simple(self)
        _search.simple(G)
        G._single_edges()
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
            return self.copy(immutable=False)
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
        """Shortest cycle length, or infinity for a forest. A loop is a cycle,
        and so are two parallel edges."""
        best, cycle = len(self) + 1, None
        for v in self:
            if v in self._adj[v]:
                return (1, [v]) if certificate else _sa().Integer(1)
        if self._multiedges:
            for u in self:
                for v, labels in self._adj[u].items():
                    if len(labels) > 1:
                        return (2, _sorted([u, v])) if certificate else _sa().Integer(2)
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

    def is_planar(self, *, kuratowski=False):
        """Test planarity by the DFS left-right criterion."""
        if kuratowski:
            raise NotImplementedError("a Kuratowski subgraph is not available in sagebrush yet")
        return _search.planar(self)

    def is_vertex_transitive(self, *, edge_labels=False):
        """Test membership in the orbit of a fixed vertex."""
        return bool(len(self)) and self.is_regular() and all(
            _search.embedding(self, self, True, root=v, edge_labels=edge_labels) is not None
            for v in self)

    def coloring(self, algorithm="DLX", hex_colors=False, solver=None, verbose=0, *, integrality_tolerance=0.001):
        """A minimum partition into independent sets."""
        _search.solver(solver, "coloring")
        if algorithm not in ("DLX", "MILP"):
            raise ValueError("The 'algorithm' keyword must be set to either 'DLX' or 'MILP'.")
        groups = _search.vertex_classes(self)
        return _classes(groups, hex_colors) if groups else None

    def chromatic_number(self, algorithm="DLX", solver=None, verbose=0, *, integrality_tolerance=0.001):
        _search.solver(solver, "chromatic number")
        if algorithm not in ("DLX", "MILP", "CP", "parallel"):
            raise ValueError("unknown chromatic number algorithm")
        return _sa().Integer(_search.chromatic(self))

    def independent_set(self, algorithm="Cliquer", value_only=False, reduction_rules=True,
                        solver=None, verbose=0, *, integrality_tolerance=0.001):
        """A maximum independent set or its cardinality."""
        _search.solver(solver, "independent set")
        if algorithm not in ("Cliquer", "MILP"):
            raise ValueError("unknown independent set algorithm")
        result = _search.independent(self)
        return _sa().Integer(len(result)) if value_only else _sorted(result)

    def _no_weights(self, by_weight, weight_function, check_weight, what):
        """Refuse weights where the weighted problem isn't written; a weight function without a value, as Sage does."""
        if weight_function is not None and check_weight:
            for edge in self.edges(sort=False):
                try:
                    float(weight_function(edge))
                except MemoryError:
                    raise
                except Exception:
                    raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
        if by_weight or weight_function is not None:
            raise NotImplementedError("weighted %s" % what)

    def matching(self, value_only=False, algorithm="Edmonds", by_weight=False, weight_function=None, check_weight=True,
                 solver=None, verbose=0, *, integrality_tolerance=0.001):
        """Maximum cardinality matching."""
        _search.solver(solver, "matching")
        self._no_weights(by_weight, weight_function, check_weight, "matching")
        if algorithm not in ("Edmonds", "LP"):
            raise ValueError("unknown matching algorithm")
        result = _search.matching(self)
        return _sa().Integer(len(result)) if value_only else result

    def minor(self, H, solver=None, verbose=0, induced=False, *, integrality_tolerance=0.001):
        """A model of H by pairwise disjoint connected branch sets. Of a directed H: this graph joins its vertices in
        both directions, so an induced minor needs both edges between two vertices, or none."""
        _search.solver(solver, "minor")
        self._single_edges()
        _search.simple(H)
        _search.single(H)
        if H.is_directed():
            pairs = {frozenset(e): e for e in H.edges(labels=False, sort=False)}
            if induced and H.size() != 2 * len(pairs):
                raise ValueError("This graph has no minor isomorphic to H !")
            H = Graph([list(H), list(pairs.values())])
        return _search.minor(self, H, induced)

    def hamiltonian_cycle(self, algorithm="tsp", solver=None, constraint_generation=None, verbose=0,
                          verbose_constraints=False, *, integrality_tolerance=0.001):
        """A spanning cycle as a graph with the original edge labels."""
        _search.solver(solver, "Hamiltonian cycle")
        if algorithm != "tsp":
            raise NotImplementedError("the Hamiltonian cycle algorithm %r is not available in sagebrush yet" % (algorithm,))
        self._single_edges()
        if len(self) <= 1:
            raise ValueError("the traveling salesman problem is not defined for empty or one-element graph")
        _search.guard(2048 * len(self))
        path = _search.hamiltonian(self)
        if path is None:
            from _sage_combinat import EmptySetError
            raise EmptySetError("the given graph is not Hamiltonian")
        g = self.subgraph(edges=zip(path, path[1:]))
        # Above density 0.7 the tour is a fresh simple, unweighted graph.
        # Otherwise the restriction keeps the flags. Removing actual loops
        # also removes the diagonal from the available edge slots.
        if self._loops or self._weighted or self._multiedges or self._immutable:
            loops = sum(v in row for v, row in self._adj.items())
            n = len(self)
            slots = n * (n + 1 if self._loops and not loops else n - 1) // 2
            if 10 * (self.size() - loops) > 7 * slots:
                g = g.copy(immutable=False)
                g._loops = False
                g._weighted = False
                g._multiedges = False
        g._name = "TSP from %s" % self._name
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
                    out += [edge + (label,) if labels else edge for label in self._adj[u][v]]
        if key is not None and not sort:
            raise ValueError("sort keyword is False, yet a key function is given")
        return sorted(out, key=key) if sort else out

    def edge_connectivity(self, value_only=True, algorithm=None, by_weight=False, weight_function=None, check_weight=True,
                          vertices=False, solver=None, verbose=0, *, integrality_tolerance=0.001):
        """Minimum number of edges disconnecting the graph, parallel ones
        counted each. vertices=True gives [the number, the edges, the sets of
        vertices of the components without them]."""
        _search.solver(solver, "edge connectivity")
        self._no_weights(by_weight, weight_function, check_weight, "edge connectivity")
        if algorithm is not None:
            raise NotImplementedError("explicit edge connectivity algorithm")
        edges, side = _search.mincut(self)
        value = _sa().Integer(len(edges))
        if vertices:
            if not side:
                return [value, [], [{}, {}]]
            if not edges:
                return [value, [], [set(_sorted(c)) for c in self._components()]]
            rest = set(self) - side
            if len(self) == 2:
                side, rest = rest, side
            return [value, edges, [rest, side]]
        return value if value_only else [value, edges]

    def min_spanning_tree(self, weight_function=None, algorithm="Prim_Boost", starting_vertex=None, *, by_weight=False):
        """Prim's algorithm from the first vertex (starting_vertex has no part in it, as in Sage). Return an empty list
        if disconnected. Of parallel edges it takes the lightest; an edge of infinite weight, or of weight NaN, is as if it
        weren't there."""
        if algorithm != "Prim_Boost":
            raise NotImplementedError("the spanning tree algorithm %r is not available in sagebrush yet" % (algorithm,))
        import heapq
        if not len(self):
            return []
        _search.guard(1024 * (len(self) + int(self.size())))
        weights = {}
        weighted = weight_function is not None or by_weight or self._weighted
        if weighted:
            negative = set()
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
                    double = float(weight)
                except MemoryError:
                    raise
                except Exception:
                    raise ValueError("the weight function cannot find the weight of %r" % (edge,)) from None
                if u == v or double != double or double == float("inf"):
                    continue
                if weight < 0:
                    negative.add(u)
                if (u, v) not in weights or not weights[u, v][0] < weight:
                    weights[u, v] = weights[v, u] = weight, label
            # (one in the first vertex's component, also behind an edge of infinite weight)
            if not negative.isdisjoint(self._bfs_lengths(next(iter(self)))):
                raise RuntimeError("negative edge weight")
        order = {v: i for i, v in enumerate(self)}
        v = next(iter(order))
        used = set()
        result = []
        heap = []
        serial = 0
        while True:
            used.add(v)
            for w, labels in self._adj[v].items():
                if w not in used:
                    if not weighted:
                        weight, label = 1, None if None in labels else labels[0]
                    elif (v, w) in weights:
                        weight, label = weights[v, w]
                    else:
                        continue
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
            # (depth first with neighbors= goes by that function alone)
            if v not in self and (neighbors is None or not dfs):
                # Sage's vertex iterator reports an unused integer slot
                # as None. An occupied slot under another label is absent.
                if (neighbors is None and not isinstance(start, list) and (not dfs or not edges) and not self._immutable
                        and isinstance(v, int) and 0 <= v < self._ordered().room and v not in self._ordered().vertex):
                    if not edges:
                        yield (None, 0) if report else None
                    continue
                raise LookupError("vertex (%r) is not a vertex of the graph" % (v,))
            if v in seen:
                raise ValueError("the start vertex is in the set of forbidden vertices")
            todo.append((v, None, 0))
        if dfs:
            todo.reverse()
        places = self._spots()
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
                adjacent = (sorted(self._adj[v], key=None if places is None else places.__getitem__)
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
        blocks = [vs[:]] if vs else []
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

    @_renamed('use_edge_labels', 'by_weight')
    def minimum_outdegree_orientation(self, by_weight=False, weight_function=None, check_weight=True, solver=None, verbose=0,
                                      *, integrality_tolerance=0.001):
        """A digraph with one direction for each edge, whose largest outdegree
        is as small as possible.

        With by_weight=True the largest sum of the labels (None counts 1) that
        leave a vertex is made as small as possible, or with weight_function
        that of its values at the edges (u, v, label). The result is proved
        least; this is NP-hard, so it can take very long. Weights are exact
        numbers, floats, +Infinity or -Infinity (not both in one graph), with
        check_weight=False also strings like '2'. No solver is used, so solver, verbose and
        integrality_tolerance change nothing.

        EXAMPLES::

            sage: o = graphs.CompleteBipartiteGraph(3, 4).minimum_outdegree_orientation(); max(o.out_degree())
            2
            sage: G = Graph([(0, 1, 5), (1, 2, 1), (0, 2, 1)])
            sage: o = G.minimum_outdegree_orientation(by_weight=True)
            sage: max(sum(w for u, v, w in o.edges() if u == x) for x in o)
            5
            sage: G = Graph([(0, 1, '2'), (1, 2, 1), (0, 2, 1)])
            sage: G.minimum_outdegree_orientation(by_weight=True, check_weight=False).size()
            3
            sage: Graph([(0, 0)], loops=True).minimum_outdegree_orientation()
            Traceback (most recent call last):
            ...
            ValueError: an orientation needs a graph that doesn't allow loops
        """
        from _sage_graph_orientation import _finite_weights, _infinite, _least_load, _least_outdegree, _work_clock
        if self._loops:
            raise ValueError("an orientation needs a graph that doesn't allow loops")
        if self._multiedges:
            raise ValueError("an orientation needs a graph that doesn't allow parallel edges")
        if not callable(solver) and (str(solver).lower() if isinstance(solver, str) else solver) not in [
                name and name.lower() for name in _SOLVERS]:
            raise ValueError("solver must be None or one of %s" % ", ".join(map(repr, _SOLVERS[1:])))
        if not integrality_tolerance > 0:
            raise ValueError("integrality_tolerance must be positive")
        order, edges = self._vertex_order(), self.edges()
        place = {v: i for i, v in enumerate(order)}
        ends = [(place[u], place[v]) for u, v, _ in edges]
        if by_weight or weight_function is not None:
            weights = []
            for e in edges:
                try:
                    w = weight_function(e) if weight_function is not None else 1 if e[2] is None else e[2]
                    # (a string only if the user wants no check: the number that it is)
                    w = _real_number(_Frac(w) if isinstance(w, str) and not check_weight else w)
                except Exception as error:
                    raise ValueError("the edge %r has no weight that is a real number" % (e,)) from error
                if _infinite(w) is None:
                    raise ValueError("the weight of the edge %r is NaN" % (e,))
                weights.append(w)
            weights = _finite_weights(weights)
            if weights is None:
                tails = _least_outdegree(len(order), ends, clock=_work_clock(None))
            else:
                tails = _least_load(len(order), ends, weights)
        else:
            tails = _least_outdegree(len(order), ends)
        D = DiGraph(name="Orientation of " + (self._name or ""), weighted=self._weighted, pos=self._pos,
                    hash_labels=self._hash_labels)
        D._from_vertices = True  # (None may be one)
        D.add_vertices(order)
        D.add_edges((u, v, label) if place[u] == t else (v, u, label) for (u, v, label), t in zip(edges, tails))
        D._from_vertices = False
        if self._immutable:
            D._freeze(order, sort=False)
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
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self.get_pos(),
                    hash_labels=self._hash_labels)
        D._from_vertices, D._dense = True, self._new_dense(data_structure, sparse)
        D.add_vertices(self._vertex_order())
        # (a loop's labels all once, and then again)
        edges = [(u, v, label) for u, v, labels in self._listed() for label in _label_order(labels)]
        # (all edges, and then all of them reversed; so a loop, if parallel edges are allowed, is there twice)
        D.add_edges(edges)
        D.add_edges((v, u, label) for u, v, label in edges)
        D._from_vertices = False
        if frozen:
            D._freeze((D if D._multiedges else self)._vertex_order(), sort=False)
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
        from _sage_graph_more import _tutte
        return _tutte(_sorted(self._adj), [(u, v) for u, v, _ in self._sorted_edges()])


# (the solvers Sage knows; the orientation needs none)
_SOLVERS = (None, "GLPK", "GLPK/exact", "Coin", "CPLEX", "CVXOPT", "CVXPY", "Gurobi", "HiGHS", "PPL", "SCIP", "InteractiveLP")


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
        G = Graph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self.get_pos(),
                  hash_labels=self._hash_labels)
        G._from_vertices, G._dense = True, self._new_dense(data_structure, sparse)
        G.add_vertices(self._vertex_order())
        G.add_edges((u, v, label) for u, v, labels in self._edge_buckets(by_tail=True) for label in _label_order(labels))
        G._from_vertices = False
        if frozen:
            G._freeze((G if G._multiedges else self)._vertex_order(), sort=False)
        return G

    def to_directed(self, data_structure=None, sparse=None, immutable=None):
        return self.copy(None, data_structure, sparse, immutable)

    def reverse(self, immutable=None):
        """The digraph with every edge reversed.

        EXAMPLES::

            sage: DiGraph({0: [1]}).reverse().edges(sort=True)
            [(1, 0, None)]
        """
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self.get_pos(),
                    hash_labels=self._hash_labels)
        # (as Sage: the vertices of an immutable digraph in the order of a mutable copy, for an immutable result)
        D._from_vertices = True
        D.add_vertices((self.copy(immutable=False) if self._immutable and immutable is not False else self)._vertex_order())
        D.add_edges((v, u, label) for u, v, labels in self._edge_buckets(by_tail=True) for label in _label_order(labels))
        D._from_vertices = False
        if self._immutable if immutable is None else immutable:
            if D._multiedges:
                D._adj, D._in = _copied(D._adj, D._in, True)  # (stored anew)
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


def _circle(vs, r=1.0, digits=12, start=math.pi / 2):
    """{vertex: (x, y)}: vs on a circle of radius r, the first at the angle
    start (the top), counterclockwise (rounded, so that the top is (0.0, r),
    not 6e-17)."""
    n = max(len(vs), 1)
    return {v: (r * (round(math.cos(start + 2 * math.pi * i / n), digits) + 0.0),
                r * (round(math.sin(start + 2 * math.pi * i / n), digits) + 0.0)) for i, v in enumerate(vs)}


Graph.__module__ = "sage.graphs.graph"
DiGraph.__module__ = "sage.graphs.digraph"
