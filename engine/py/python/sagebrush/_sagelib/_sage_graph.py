"""Graphs and directed graphs, as in Sage (a first part): Graph({0: [1, 2]}),
DiGraph({0: {1: 2}}), graphs.CycleGraph(5), ...; vertices, edges with
labels, degrees, adjacency and Laplacian matrices, distances, connected
components, printed as Sage prints them."""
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
        self._dense = not sparse or data_structure == "dense"
        # (what is no dictionary is refused where the positions are read, as in Sage)
        self._pos = dict(pos) if isinstance(pos, dict) else pos
        self._pos3 = None
        immutable = immutable or data_structure == "static_sparse"
        if data is not None or format is not None:
            format = self._fill(data, format, loops, multiedges, weighted, name, convert_empty_dict_labels_to_None, immutable)
        self._loops = bool(self._loops)
        if self._directed and weighted is None:
            self._weight_open = format in ("dict_of_lists", "dict_of_dicts", "vertices_and_edges") or format in ("adjacency_matrix", "incidence_matrix")
        if immutable:
            # (as Sage: edges and vertices given one by one as they come, but not with
            # multiedges=True; other data as a graph lists it)
            come = format == "rule" or format in ("list_of_edges", "vertices_and_edges") and not multiedges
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
        if loops is None:
            self._loops = data._loops
        if multiedges is None:
            self._multiedges = data._multiedges
        if weighted is None:
            self._weighted = data._weighted
        if self._hash_labels is None:
            self._hash_labels = data._hash_labels
        given = data
        if self._directed != data._directed:
            # (Sage has the other kind of graph in between; there the opposite arcs of a simple digraph would be one edge)
            if data._directed and self._multiedges and not data._multiedges and any(
                    u != v and u in data._adj[v] for u, row in data._adj.items() for v in row):
                data = DiGraph(data, multiedges=True)
            data = data.to_directed() if self._directed else data.to_undirected()
        has_loops = any(v in row for v, row in data._adj.items())
        if self._directed and has_loops and loops is False:
            # (a Graph leaves the loops out)
            raise ValueError("the digraph was built with loops=False but input data has a loop")
        if self._directed and multiedges is False and data._has_parallel_edges():
            raise ValueError("no multiple edges but input digraph has multiple edges")
        if self._multiedges or not data._has_parallel_edges():
            self._adj, self._in = data._stored_anew()
            order, places = data._layout()
            self._room = room = max(10, len(order))
            if places is not None or order and order[-1] >= room:
                # (the vertices are added as the graph lists them, with room for all)
                self._adj, self._in = ({v: rows[v] for v in order} for rows in (self._adj, self._in))
                self._places = _Order(order, room)
            if has_loops and loops is False:
                for v in self._adj:
                    self._adj[v].pop(v, None)
        else:
            order = data._vertex_order()
            self._places = _Order(order, max(10, len(order)))
            self._from_vertices = True
            self.add_vertices(order)
            for u, v, labels in data._edge_buckets(by_tail=True) if data._directed else data._listed():
                if u != v or loops is not False:
                    # (one edge is left: one without a label if there is one, else a digraph's first or a graph's last)
                    self._add_edge(u, v, None if any(x is None for x in labels) else labels[0 if data._directed else -1])
            self._from_vertices = False
        data = given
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
            read_rows = {}
            for u, row in rows:
                for v, labels in row.items():
                    if multiedges:
                        if not isinstance(labels, list):
                            raise ValueError("dict of dicts for multigraph must be in the format {v: {u: list}}")
                        # (an undirected edge listed at both ends has the labels of the
                        # first list, which may be empty)
                        if labels and (self._directed or v is None or u not in read_rows.get(v, ())):
                            self._multiedges = True
                            for label in labels:
                                self._add_edge(u, v, read(label))
                    else:
                        self._add_edge(u, v, read(labels))
                if u is not None:
                    read_rows[u] = row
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
        entries (or a negative one) are weights."""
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
        if not self._directed and nrows == ncols and any(data[v, u] != w for u, v, w in entries):
            raise ValueError("the adjacency matrix of an undirected graph must be symmetric")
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
                self._changes += 1
                break
        if not labels:
            self._delete_edge_pair(u, v)

    def _delete_edge_pair(self, u, v):
        self._drop(self._adj, u, v)
        self._drop(self._in if self._directed else self._adj, v, u)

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
        self._ordered().remove(v)
        del self._adj[v]
        self._in.pop(v, None)
        for pos in (self._pos, self._pos3):
            if isinstance(pos, dict):
                pos.pop(v, None)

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
        """The vertices in the graph's own order, that of degree(), edges()
        and list(G); sorted with sort=True (a TypeError if they cannot be
        compared, as in Sage).

        Filter by an exact degree or a vertex predicate before sorting.

        EXAMPLES::

            sage: graphs.CycleGraph(4).vertices(sort=True)
            [0, 1, 2, 3]
            sage: D = DiGraph([('s', 'a'), ('a', 't')]); D.vertices(), D.in_degree(), D.vertices(sort=True)
            (['s', 'a', 't'], [0, 1, 1], ['a', 's', 't'])
        """
        if key is not None and not sort:
            raise ValueError("sort keyword is False, yet a key function is given")
        if sort and key is None:
            key = _itself
        vs = [v for v in self._vertex_order() if (degree is None or self.degree([v])[0] == degree)
              and (vertex_property is None or vertex_property(v))]
        return sorted(vs, key=key) if sort else vs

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
        """[(u, v, labels)] in the order in which edges() lists them unsorted:
        by the vertices' order, or the places of the given vertices (as they
        are given, in an immutable graph), then as _near() has the neighbours. With ignore_direction a digraph's edges leaving the
        vertices, and then those entering them: an edge between two of them
        is there twice."""
        order, ids = self._layout()
        place = None if ids is None else ids.__getitem__
        rows = order if vertices is None else list(vertices) if self._immutable else sorted(vertices, key=place)
        adj = self._adj
        if self._directed:
            out = [(u, v, adj[u][v]) for u in rows for v in self._near(adj[u], ids)]
            if ignore_direction:
                out += [(u, v, adj[u][v]) for v in rows for u in self._near(self._in[v], ids)]
            return out
        out, seen = [], set()
        for u in rows:
            for v in self._near(adj[u], ids):
                if (v in seen) if vertices is not None and not self._immutable else (
                        (vertices is None or v in vertices) and (v < u if ids is None else ids[v] < ids[u])):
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

    def _arcs(self, tails):
        """[(u, v, labels)], every edge from the vertices given (a graph's at
        both of its ends), as the graph lists them."""
        places = self._spots()
        return [(u, v, self._adj[u][v]) for u in tails for v in self._near(self._adj[u], places)]

    def _edge_buckets(self, sort_vertices=True, by_tail=False):
        """[(u, v, labels)], the labels of all edges from u to v together (a
        digraph's with by_tail in _vertex_order of the tails)."""
        if self._directed:
            return self._arcs(self._vertex_order() if by_tail else self._adj)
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
            vertices = [vertices] if self._has(vertices) else list(vertices)
            if not self._immutable:
                vertices = dict.fromkeys(self._among(vertices))
            elif any(not self._has(v) for v in vertices):
                raise LookupError("one of the vertices does not belong to the graph")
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

    def connected_components(self, sort=False, key=None, forbidden_vertices=None):
        """The connected components (lists of vertices, the biggest first),
        each in the order of a search from its first vertex, or sorted (by a
        key, if there is one), of the graph without the forbidden vertices.

        EXAMPLES::

            sage: Graph({0: [1], 2: [3], 4: []}).connected_components()
            [[0, 1], [2, 3], [4]]
            sage: Graph([(0, 2), (1, 2), (3, 4)]).connected_components(forbidden_vertices=[2])
            [[3, 4], [0], [1]]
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
        out = self._components(neighbors, () if forbidden_vertices is None else forbidden_vertices)
        if key is not None:
            return [sorted(c, key=key) for c in out]
        return [_sorted(c) for c in out] if sort else out

    def connected_components_number(self, forbidden_vertices=None):
        """The number of connected components, of the graph without the forbidden vertices.

        EXAMPLES::

            sage: G = Graph(matrix(ZZ, 3, 3, [0,1,0, 1,0,0, 0,0,0])); G.connected_components_number(), Graph().connected_components_number()
            (2, 0)
            sage: DiGraph({0: [1], 2: [1], 3: []}).connected_components_number(forbidden_vertices=[1])
            3
        """
        return len(self._components(None, () if forbidden_vertices is None else forbidden_vertices))

    number_of_connected_components = connected_components_number

    def connected_components_sizes(self, forbidden_vertices=None):
        """The numbers of vertices of the connected components, the greatest first.

        EXAMPLES::

            sage: Graph([(0, 2), (1, 2), (3, 4)]).connected_components_sizes()
            [3, 2]
        """
        return [len(c) for c in self._components(None, () if forbidden_vertices is None else forbidden_vertices)]

    def _components(self, neighbors=None, forbidden=()):
        """connected_components(), or if neighbors isn't given, with the
        vertices of each in no particular order."""
        if neighbors is None:
            if self._directed:
                def neighbors(v):
                    return [*self._adj[v], *self._in[v]]
            else:
                neighbors = self._adj.__getitem__
        seen = set(forbidden)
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
        H = type(self).__new__(type(self))
        GenericGraph.__init__(H, self, weighted=weighted, sparse=frozen or not self._new_dense(data_structure, sparse), immutable=frozen, hash_labels=hash_labels)
        return H

    def __copy__(self):
        return self.copy(immutable=False)

    def __deepcopy__(self, memo):
        from copy import deepcopy
        H = object.__new__(type(self))
        memo[id(self)] = H
        H.__dict__.update(deepcopy(self.__dict__, memo))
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
        # (deleted and added again)
        self._delete_edge_pair(u, v)
        self._adj[u][v] = (self._in if self._directed else self._adj)[v][u] = [label]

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
        # (as in Sage a mutable copy is relabelled, by the order of its own vertices: a copy
        # gives them new places, so it can list them in another order than the graph)
        H = self if inplace else self.copy(immutable=False)
        order = H._ordered()
        vs = order.vertices()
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

        def renamed(row):
            names = _tree_order(row, order.place) if type(row) is _Row else row
            return {perm[w]: row[w] for w in names}
        adj, inn = ({perm[v]: renamed(rows[v]) for v in vs} for rows in (H._adj, H._in))
        pos = H.get_pos()
        pos = None if pos is None else {perm[v]: p for v, p in pos.items()}
        pos3 = H.get_pos(dim=3)
        H._adj, H._in, H._pos = adj, inn, pos
        H._pos3 = None if pos3 is None else {perm[v]: p for v, p in pos3.items()}
        order.relabel(perm)
        if inplace:
            return perm if return_map else None
        if self._immutable if immutable is None else immutable:
            H._places = None  # (stored anew)
            if H._multiedges:
                H._adj, H._in = _copied(H._adj, H._in, H._directed)
            H._freeze(H._vertex_order())
        return (H, perm) if return_map else H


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
    """An edge's label as a weight: 1 for none, and an ordered number
    otherwise. (NaN is neither less nor greater than another weight, so it
    is refused like a label that is no number.)"""
    if label is None:
        return 1
    try:
        weight = _real_number(label)
        if weight == weight:
            return weight
        raise ValueError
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
        """Ignore singleton components. An open trail has two odd ends."""
        _search.guard(2048 * len(self))
        if sum(len(c) > 1 for c in self._components()) > 1:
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
        exact: keep integer and rational weights, if all are, instead of doubles."""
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
        rational = {v: {} for v in self} if exact else None

        for edge in self.edges(sort=False):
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
            if d < 0:
                negative.add(x)
            if d != d or d == float("inf"):
                continue  # (an edge of weight NaN, or of infinite weight, is as if it weren't there)
            if rational is not None:
                if not isinstance(w, (int, type(_sa().Integer(0)), _sa().Rational)):
                    rational = None
                elif y not in rational[x] or w < rational[x][y]:
                    rational[x][y] = rational[y][x] = w
            w = w if floyd else d
            # (of parallel edges the lightest)
            if y not in adj[x] or w < adj[x][y]:
                adj[x][y] = adj[y][x] = w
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
            dist = self._dijkstra(u, adj if rational is None else rational)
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
        g = Graph(name="Subgraph of (%s)" % self._name, weighted=self._weighted, loops=self._loops, multiedges=self._multiedges)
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
            if u not in g or v not in g:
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
            from _sage_graph_more import _weighted_orientation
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
        G = Graph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos,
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
        D = DiGraph(name=self._name, weighted=self._weighted, multiedges=self._multiedges, loops=self._loops, pos=self._pos,
                    hash_labels=self._hash_labels)
        # (as Sage: the vertices of an immutable digraph in the order of a mutable copy)
        D._from_vertices = True
        D.add_vertices((self.copy(immutable=False) if self._immutable else self)._vertex_order())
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

    def __call__(self, vertices, property=None, *, size=None):
        """Simple graphs up to isomorphism. A property must be inherited
        under edge deletion."""
        from _sage_combinat import _nonneg
        if size is not None:
            raise NotImplementedError("the graphs of a given size are not available in sagebrush yet")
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
                          for start in (25, 0) for j in range(5)], digits=10)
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
        if 10 < n <= 40:
            pos = _circle(range(n), digits=10)
        else:
            # (a straight row, folding back every ten vertices on long paths)
            pos = {i: (9 - i % 10 if i // 10 % 2 else i % 10, -(i // 10)) for i in range(n)}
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
        return self._make("Wheel graph", n, rim + [(0, i) for i in range(1, n)], pos)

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
        G._name = "2D Grid Graph for [%d, %d]" % (m, n)
        return G

    def CubeGraph(self, n):
        """The n-dimensional cube on the binary strings of length n.

        EXAMPLES::

            sage: graphs.CubeGraph(3).order(), graphs.CubeGraph(3).size()
            (8, 12)
        """
        n = int(n)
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
        letters = None
        if not isinstance(k, int) and hasattr(k, "__iter__"):  # (the letters, or their number)
            letters, python_int = [str(a) for a in k], False
        title, k, n = k, int(k) if letters is None else len(letters), int(n)
        if n < 0 and not integers:
            raise ValueError("n = %d must be nonnegative" % n)
        if n < 0 and k > 1:
            raise ValueError("order must be greater than or equal to one")
        D = DiGraph(name="De Bruijn digraph (k=%s, n=%s)" % (title, n),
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
            alphabet = tuple(str(i) for i in range(start, start + k)) if letters is None else tuple(letters)

            def vertex(word):
                return ("," if any(len(a) != 1 for a in word) else "").join(word)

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
