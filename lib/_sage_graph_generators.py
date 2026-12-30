"""The graphs that have names, graphs.CycleGraph(5), digraphs.DeBruijn(2, 3), ...: read on the first use of graphs or
digraphs."""
import itertools
import math
from fractions import Fraction as _Frac

import _sage_graph_search as _search
from _sage_graph import DiGraph, Graph, _circle, _guard_graph_memory, _has_iter, _is_matrix, _is_vector, _sa, _whole_entry


# rewritten from public sources: Sage 10.10 reference manual (Basic graphs, Various families of graphs, Various small graphs, Random graphs, Common digraphs) and its printed answers; V. Batagelj and U. Brandes, Efficient generation of large random networks, Phys. Rev. E 71, 036113 (2005), Alg. 1; P. L. Krapivsky and S. Redner, Network growth by copying, Phys. Rev. E 71, 036118 (2005), sections II and III; V. Chvatal, The smallest triangle-free 4-chromatic 4-regular graph, J. Combin. Theory 9 (1970)
_CHVATAL_EDGES = ((0, 1), (0, 4), (0, 6), (0, 9), (1, 2), (1, 5), (1, 7), (2, 3), (2, 6), (2, 8), (3, 4), (3, 7), (3, 9), (4, 5),
                  (4, 8), (5, 10), (5, 11), (6, 10), (6, 11), (7, 8), (7, 11), (8, 10), (9, 10), (9, 11))


_HOUSE_POS = {0: (-1, 0), 1: (1, 0), 2: (-1, 1), 3: (1, 1), 4: (0, 2)}


def _graph_count(x, what="n"):
    """x as an int, if it is an integer, a rational number with denominator 1
    or a symbolic expression that is an integer; a TypeError for anything else.

    EXAMPLES::

        sage: graphs.PathGraph(6/2)
        Path graph: Graph on 3 vertices
        sage: graphs.CycleGraph(SR(3))
        Cycle graph: Graph on 3 vertices
        sage: graphs.PathGraph(3.0)
        Traceback (most recent call last):
        ...
        TypeError: n must be an integer, not 3.00000000000000
    """
    from operator import index
    try:
        return index(x)
    except TypeError:
        pass
    parent = _sa().parent(x)
    if parent is _sa().QQ and x.denominator() == 1:
        return index(x.numerator())
    if parent is _sa().SR:
        whole = _whole_entry(x)
        if whole is not None:
            return whole
    raise TypeError("%s must be an integer, not %r" % (what, x))


def _admit_graph(n, m=0, name=0):
    """Refuse a graph with n vertices, whose names take name bytes each, and
    m edges, before it is built, if the memory isn't enough.

    EXAMPLES::

        sage: graphs.CubeGraph(3).size()
        12
    """
    _guard_graph_memory("A graph on %s vertices" % (n if n < 10**30 else "more than 10^30"), (256 + name) * n + 128 * m, "one graph")


def _power(k, n):
    """k^n, or if that is astronomic (and so far beyond any memory) 2^4096.

    EXAMPLES::

        sage: digraphs.DeBruijn(3, 2).order()
        9
    """
    return k**n if k < 2 or n * k.bit_length() < 4096 else 1 << 4096


def _finished(G, immutable, sort=False):
    """G, made immutable if asked, with its vertices in the order they have,
    or sorted.

    EXAMPLES::

        sage: graphs.HouseGraph(immutable=True).is_immutable()
        True
    """
    if immutable:
        G._freeze(list(G._adj), sort=sort)
    return G


def _generator_of(seed):
    """Where a random graph's numbers come from: with seed=None the common
    generator, which set_random_seed governs; with an integer a new one, so
    that the same seed gives the same graph and the common one isn't touched; or
    a random.Random as it stands.

    EXAMPLES::

        sage: graphs.RandomGNP(9, 1/2, seed=7) == graphs.RandomGNP(9, 1/2, seed=7)
        True
        sage: graphs.RandomGNP(9, 1/2, seed='abc')
        Traceback (most recent call last):
        ...
        ValueError: a seed must be an integer or a random.Random, not 'abc'
    """
    import random
    from operator import index
    if seed is None:
        return random
    if isinstance(seed, random.Random):
        return seed
    try:
        return random.Random(index(seed))
    except TypeError:
        raise ValueError("a seed must be an integer or a random.Random, not %r" % (seed,)) from None


def _probability(p):
    """p as a float, 0.0 or 1.0 also where only the rounding makes it so, and
    whether p is 1 itself; a ValueError if p is not between 0 and 1.

    EXAMPLES::

        sage: graphs.RandomGNP(4, 1 + 2^-80)
        Traceback (most recent call last):
        ...
        ValueError: the probability must lie between 0 and 1
        sage: graphs.RandomGNP(4, 1 - 2^-80).size()
        6
    """
    try:
        if isinstance(p, (str, bytes, bytearray)):
            raise TypeError
        x = float(p)
    except OverflowError:
        x = math.inf
    except (TypeError, ValueError):
        raise TypeError("the probability must be a real number, not %r" % (p,)) from None
    # (p itself is compared, as 1 + 2^-80 and -2^-1100 are no probabilities though their floats are)
    if not 0 <= x <= 1 or (x == 1 and bool(p > 1)) or (x == 0 and bool(p < 0)):
        raise ValueError("the probability must lie between 0 and 1")
    return x, x == 1 and bool(p == 1)


def _random_pairs(n, p, rng):
    """The edges (w, v), w < v, of a random graph on 0, ..., n - 1 in which
    each pair is an edge with probability p, 0 < p < 1, independently of the
    others (Batagelj and Brandes, Alg. 1): the pairs stand in a row, by v and
    then w, and the number of pairs passed over before the next edge is k with
    probability (1 - p)^k p, so one random number is enough for each edge.

    EXAMPLES::

        sage: all(u < v for u, v in graphs.RandomGNP(20, 1/2).edges(sort=True, labels=False))
        True
    """
    total = n * (n - 1) // 2
    q = math.log1p(-p)
    v, w = 1, -1
    while v < n:
        # (1 - r is in (0, 1]; a quotient beyond the last pair may be too large for an int)
        skip = math.log(1.0 - rng.random()) / q
        if skip >= total:
            return
        w += 1 + int(skip)
        while w >= v and v < n:
            w -= v
            v += 1
        if v < n:
            yield (w, v, None)


def _cube_positions(n, names, embedding):
    """The positions of the n-cube's vertices, whose names are given in the
    order of the binary numbers; None for an embedding that is not 1, 2 or 3
    (CubeGraph's docstring has the drawings).

    EXAMPLES::

        sage: graphs.CubeGraph(2, embedding=2).get_pos()['10']
        (1.0, 0.6666666666666666)
        sage: graphs.CubeGraph(2, embedding=0).get_pos() is None
        True
    """
    if embedding == 2:
        pos = {}
        for w in range(n + 1):
            # the words with w ones, in one column: the sets of w places, counted from the right, in lexicographic order
            column = [names[sum(1 << b for b in places)] for places in itertools.combinations(range(n), w)]
            top = (round(math.sin(math.pi * w / n), 10) + 0.0) * (2 * ((n + 1) // 2) / 3) if n else 0.0
            step = 2 * top / max(len(column) - 1, 1)
            for i, v in enumerate(column):
                pos[v] = (float(w), i * step - top if len(column) > 1 else 0.0)
        return pos
    if embedding not in (1, 3):
        return None
    # the edges of the i-th dimension all have one direction: 1: n of them over half a turn; 3: from 0 to a right angle
    parts = n if embedding == 1 else 2 * max(n - 1, 1)
    points = [(0.0, 0.0)]
    for i in range(n):
        a, b = (round(f(math.pi * i / parts), 10) + 0.0 for f in (math.cos, math.sin))
        points = [q for x, y in points for q in ((x, y), (x + a, y + b))]
    return dict(zip(names, points))


def _letters(k, strings):
    """The letters of an alphabet k for DeBruijn: as strings, those that print
    alike only once; or, if they aren't needed, their number. For an integer k
    a range: DeBruijn writes the letters out, once their number is admitted.

    A bool, and a Python int where it is another type than Integer, stands for
    the letters 1, ..., k, and not for the integers' digraph (found from
    printed answers).

    EXAMPLES::

        sage: digraphs.DeBruijn('aba', 1).order(), digraphs.DeBruijn('aba', 1, vertices='integers').order()
        (2, 3)
        sage: digraphs.DeBruijn(1, 2).vertices(sort=True), digraphs.DeBruijn(True, 2).vertices(sort=True)
        (['00'], ['11'])
    """
    try:
        count = _graph_count(k)
    except TypeError:
        pass
    else:
        if not isinstance(k, int):
            # (a residue is no number of letters)
            parent = _sa().parent(k)
            characteristic = getattr(parent, "characteristic", None)
            if callable(characteristic) and characteristic() != 0:
                raise TypeError("k must be an integer or an alphabet, not an element of %s" % parent)
        if count < 0:
            raise ValueError("an alphabet cannot have a negative number of letters")
        if not isinstance(k, int) or (not _sa()._ints_apart() if type(k) is int else
                                      not isinstance(k, bool) and isinstance(k, type(_sa().ZZ(1)))):
            return range(count)
        if not strings:
            raise TypeError("with vertices='integers' k must be an Integer or an alphabet, not the Python %s %r" % (type(k).__name__, k))
        return range(1, count + 1)
    finite = getattr(k, "cardinality", None)
    if callable(finite):
        try:
            _graph_count(finite())
        except (TypeError, ValueError, OverflowError, ArithmeticError, NotImplementedError):
            raise ValueError("the alphabet must be finite") from None
    elif _is_matrix(k) or not _has_iter(k):
        if strings and _is_matrix(k):
            raise ValueError("the alphabet must be a list, tuple, string or range of letters")
        if not _is_matrix(k):
            raise TypeError("k must be an integer or an alphabet, not %r" % (k,))
    elif strings and (_is_vector(k) or not isinstance(k, (list, tuple, str, range))):
        # (a set has no order of its own, a vector is no list of letters)
        raise ValueError("the alphabet must be a list, tuple, string or range of letters")
    return list(dict.fromkeys(map(str, k))) if strings else sum(1 for _ in k)


def _circle_layout(vs, **options):
    """The positions of a named graph's circle, as Sage's: to 10 digits, and
    a vertex alone in the middle."""
    vs = list(vs)
    return {vs[0]: (0, 0)} if len(vs) == 1 else _circle(vs, digits=10, **options)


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
        n, k = _graph_count(n), _int(k)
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
            sage: graphs.CycleGraph(5/2)
            Traceback (most recent call last):
            ...
            TypeError: n must be an integer, not 5/2
        """
        n = _graph_count(n)
        if n < 0:
            raise ValueError("parameter n must be a positive integer")
        return self._make("Cycle graph", n, [(i, (i + 1) % n) for i in range(n)] if n > 2 else [(i, i + 1) for i in range(n - 1)], _circle_layout(range(n)))

    def PathGraph(self, n, pos=None, immutable=False, name=None):
        """The path on n vertices 0, 1, ..., n - 1.

        - pos: 'circle' or 'line' (rows of ten, from left to right and back);
          with anything else a circle for 10 < n < 41 and else a line;
        - immutable: whether the graph is immutable;
        - name: another name.

        EXAMPLES::

            sage: P = graphs.PathGraph(4); P
            Path graph: Graph on 4 vertices
            sage: P.edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 3)]
            sage: P.get_pos()
            {0: (0, 0), 1: (1, 0), 2: (2, 0), 3: (3, 0)}
            sage: graphs.PathGraph(4, 'circle').get_pos()[1]
            (-1.0, 0.0)
            sage: graphs.PathGraph(12, pos='line', name='snake').get_pos()[11]
            (8, -1)
        """
        # (fewer than no vertices are none, as for StarGraph)
        n = max(_graph_count(n), 0)
        _admit_graph(n, n)
        # (a string only: a vector, say, isn't compared with one)
        pos = pos if isinstance(pos, str) else None
        if pos == "circle" or (pos != "line" and 10 < n < 41):
            at = _circle_layout(range(n))
        else:
            at = {i: (9 - i % 10 if i // 10 % 2 else i % 10, -(i // 10)) for i in range(n)}
        return _finished(self._make("Path graph" if name is None else str(name), n, [(i, i + 1) for i in range(n - 1)], at), immutable)

    def CompleteGraph(self, n):
        """The complete graph on n vertices.

        EXAMPLES::

            sage: graphs.CompleteGraph(4).size()
            6
        """
        n = _graph_count(n)
        return self._make("Complete graph", n, [(i, j) for i in range(n) for j in range(i + 1, n)], _circle_layout(range(n)))

    def StarGraph(self, n):
        """The star with n leaves.

        EXAMPLES::

            sage: graphs.StarGraph(3).edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3)]
        """
        n = max(_graph_count(n), 0)
        return self._make("Star graph", n + 1, [(0, i) for i in range(1, n + 1)], {0: (0, 0), **_circle(range(1, n + 1), digits=10)})

    def WheelGraph(self, n, immutable=False):
        """The wheel with n vertices: 0 is joined to all the others, which form
        a cycle (from n = 4 on; below that what is left of it).

        EXAMPLES::

            sage: W = graphs.WheelGraph(5); W
            Wheel graph: Graph on 5 vertices
            sage: W.edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3), (0, 4), (1, 2), (1, 4), (2, 3), (3, 4)]
            sage: W.get_pos()[0], W.get_pos()[1]
            ((0, 0), (0.0, 1.0))
            sage: [graphs.WheelGraph(n).size() for n in range(6)]
            [0, 0, 1, 3, 6, 8]
            sage: graphs.WheelGraph(20).neighbors(15)
            [16, 0, 14]
        """
        n = _graph_count(n)
        if n < 0:
            raise ValueError("a wheel cannot have a negative number of vertices")
        _admit_graph(n, 2 * n)
        # (the rim, its last edge, the spokes: the order counts where neighbors() lists a vertex's newer edge first; found from
        # the printed lists for n = 1..130)
        edges = [(i, i + 1) for i in range(1, n - 1)]
        if n > 3:
            edges.append((1, n - 1))
        edges += [(0, i) for i in range(1, n)]
        if n < 4:
            pos = _circle_layout(range(n))
        else:
            pos = {**_circle(range(1, n), digits=10), 0: (0, 0)}
        return _finished(self._make("Wheel graph", n, edges, pos), immutable)

    def CompleteBipartiteGraph(self, p, q):
        """K_{p,q}.

        EXAMPLES::

            sage: graphs.CompleteBipartiteGraph(2, 3).size()
            6
        """
        p, q = _graph_count(p, "p"), _graph_count(q, "q")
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

    def ChvatalGraph(self, immutable=False):
        """The Chvatal graph, the smallest 4-regular graph without triangles
        that needs four colours.

        EXAMPLES::

            sage: G = graphs.ChvatalGraph(); G
            Chvatal graph: Graph on 12 vertices
            sage: G.size(), set(G.degree())
            (24, {4})
            sage: G.get_pos()[1]
            (-3.8042260652, 1.2360679776)
        """
        pos = {**_circle(range(5), 4, digits=10), **_circle(range(5, 10), 2, digits=10), 10: (1.0, 0.0), 11: (-1.0, 0.0)}
        return _finished(self._make("Chvatal graph", 12, _CHVATAL_EDGES, pos), immutable)

    def PetersenGraph(self):
        """The Petersen graph.

        EXAMPLES::

            sage: graphs.PetersenGraph().degree()
            [3, 3, 3, 3, 3, 3, 3, 3, 3, 3]
        """
        e = [(i, (i + 1) % 5) for i in range(5)] + [(i, i + 5) for i in range(5)] + [(5 + i, 5 + (i + 2) % 5) for i in range(5)]
        # (the outer pentagon and the inner pentagram)
        return self._make("Petersen graph", 10, e, {**_circle(range(5), digits=10), **_circle(range(5, 10), 0.5, digits=10)})

    def HouseGraph(self, immutable=False):
        """A house: a square (0, 1 below and 2, 3 above) with a triangle, whose
        top is 4, for its roof.

        EXAMPLES::

            sage: graphs.HouseGraph()
            House Graph: Graph on 5 vertices
            sage: graphs.HouseGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
            sage: graphs.HouseGraph().get_pos()[4]
            (0, 2)
        """
        return _finished(self._make("House Graph", 5, [(0, 1), (0, 2), (1, 3), (2, 3), (2, 4), (3, 4)], dict(_HOUSE_POS)), immutable)

    def HouseXGraph(self, immutable=False):
        """The house with both diagonals of its square.

        EXAMPLES::

            sage: graphs.HouseXGraph()
            House Graph: Graph on 5 vertices
            sage: graphs.HouseXGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
        """
        edges = [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3), (2, 4), (3, 4)]
        return _finished(self._make("House Graph", 5, edges, dict(_HOUSE_POS)), immutable)

    def DiamondGraph(self, immutable=False):
        """The diamond: a square with one diagonal; 0 is at the top, 1 on the
        left, 2 on the right, 3 at the bottom.

        EXAMPLES::

            sage: graphs.DiamondGraph()
            Diamond Graph: Graph on 4 vertices
            sage: graphs.DiamondGraph().edges(sort=True, labels=False)
            [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3)]
            sage: graphs.DiamondGraph().get_pos()
            {0: (0, 1), 1: (-1, 0), 2: (1, 0), 3: (0, -1)}
        """
        return _finished(self._make("Diamond Graph", 4, [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3)],
                                    {0: (0, 1), 1: (-1, 0), 2: (1, 0), 3: (0, -1)}), immutable)

    def GridGraph(self, dim_list, immutable=False):
        """The grid with the given numbers of vertices in its dimensions: the
        vertices are tuples (integers, if there is one dimension), adjacent
        when they differ by 1 in one place and nowhere else.

        With one dimension the vertices are placed as in PathGraph, with two as
        in Grid2dGraph; with more there are no positions.

        EXAMPLES::

            sage: G = graphs.GridGraph([2, 3, 4]); G
            Grid Graph for [2, 3, 4]: Graph on 24 vertices
            sage: G.size(), G.has_edge((0, 1, 2), (0, 1, 3)), G.has_edge((0, 1, 2), (1, 1, 3))
            (46, True, False)
            sage: graphs.GridGraph([3]).edges(sort=True, labels=False)
            [(0, 1), (1, 2)]
            sage: graphs.GridGraph([12]).get_pos() == graphs.PathGraph(12).get_pos()
            True
            sage: graphs.GridGraph([2, 0])
            Traceback (most recent call last):
            ...
            ValueError: every dimension must be at least 1
        """
        if not _has_iter(dim_list):
            raise TypeError("the dimensions must be a list of integers, not %r" % (dim_list,))
        dims = []
        for d in dim_list:
            # (a real number that is an integer will do)
            if hasattr(d, "is_integer") and _sa().parent(d) is not _sa().QQ and not isinstance(d, str) and d.is_integer():
                d = int(d)
            dims.append(_graph_count(d, "a dimension"))
        if any(d < 1 for d in dims):
            raise ValueError("every dimension must be at least 1")
        name = "Grid Graph for %s" % dims
        if not dims:
            return _finished(self._make(name, 0, []), immutable)
        if len(dims) == 1:
            return self.PathGraph(*dims, immutable=immutable, name=name)
        if len(dims) == 2:
            return self.Grid2dGraph(*dims, immutable=immutable, name=name)
        n = math.prod(dims)
        _admit_graph(n, sum((d - 1) * (n // d) for d in dims), 8 * len(dims))
        # (each vertex is followed by its neighbours one step further that are new: this is the order in which they are listed)
        vertices, edges = {}, []
        for u in itertools.product(*map(range, dims)):
            vertices[u] = None
            for i, d in enumerate(dims):
                if u[i] + 1 < d:
                    v = u[:i] + (u[i] + 1,) + u[i + 1:]
                    vertices[v] = None
                    edges.append((u, v, None))
        return _finished(self._make(name, vertices, edges), immutable)

    def Grid2dGraph(self, p, q, set_positions=True, immutable=False, name=None):
        """The grid with p rows and q columns: the vertices are (row, column),
        with (0, 0) at the top left.

        - set_positions: whether the vertices get positions;
        - immutable: whether the graph is immutable;
        - name: another name.

        EXAMPLES::

            sage: G = graphs.Grid2dGraph(2, 3); G
            2D Grid Graph for [2, 3]: Graph on 6 vertices
            sage: G.size(), G.get_pos()[(1, 2)]
            (7, (2, -1))
            sage: graphs.Grid2dGraph(2, 3, set_positions=False).get_pos() is None
            True
            sage: graphs.Grid2dGraph(0, 3)
            Traceback (most recent call last):
            ...
            ValueError: a grid needs at least one row and one column
        """
        p, q = _graph_count(p, "p"), _graph_count(q, "q")
        if p < 1 or q < 1:
            raise ValueError("a grid needs at least one row and one column")
        _admit_graph(p * q, p * (q - 1) + q * (p - 1), 16)
        vertices = [(i, j) for i in range(p) for j in range(q)]
        edges = [((i, j), (i, j + 1), None) for i in range(p) for j in range(q - 1)]
        edges += [((i, j), (i + 1, j), None) for i in range(p - 1) for j in range(q)]
        return _finished(self._make("2D Grid Graph for [%d, %d]" % (p, q) if name is None else str(name), vertices, edges,
                                    {(i, j): (j, -i) for i, j in vertices} if set_positions else None), immutable)

    def CubeGraph(self, n, embedding=1, immutable=False):
        """The n-dimensional cube: its vertices are the strings of n characters
        0 and 1, adjacent when they differ in one place.

        - embedding: the drawing. 1: projected into a regular polygon with 2n
          sides; 2: a column for each number of ones, with the neighbours of a
          vertex in the columns beside its own; 3: an oblique projection; with
          0 or None there are no positions;
        - immutable: whether the graph is immutable.

        EXAMPLES::

            sage: Q = graphs.CubeGraph(3); Q
            3-Cube: Graph on 8 vertices
            sage: Q.size(), Q.has_edge('010', '011'), Q.has_edge('010', '001')
            (12, True, False)
            sage: [graphs.CubeGraph(3, embedding=e).get_pos()['011'] for e in (1, 2, 3)]
            [(0.0, 1.7320508076), (2.0, -1.1547005384), (0.7071067812, 1.7071067812)]
            sage: graphs.CubeGraph(-1)
            Traceback (most recent call last):
            ...
            ValueError: the dimension of a cube cannot be negative
        """
        n = _graph_count(n)
        if n < 0:
            raise ValueError("the dimension of a cube cannot be negative")
        order = _power(2, n)
        _admit_graph(order, n * order // 2, n)
        names = ["".join(bits) for bits in itertools.product("01", repeat=n)]
        edges = [(names[i], names[i | 1 << b], None) for i in range(order) for b in range(n) if not i >> b & 1]
        return _finished(self._make("%d-Cube" % n, names, edges, _cube_positions(n, names, embedding)), immutable)

    def RandomGNP(self, n, p, seed=None, fast=True, algorithm="Sage", immutable=False):
        """A random graph on 0, ..., n - 1, in which each pair is an edge with
        probability p, independently of the others.

        - seed: an integer, which always gives the same graph (not the same as
          in Sage), or a random.Random; by default set_random_seed counts;
        - fast: has no effect;
        - algorithm: 'Sage' or 'networkx'; both are the same here, but with
          'networkx' the graph has no name;
        - immutable: whether the graph is immutable.

        The time grows with the number of vertices and edges. The probabilities
        are those of floating-point logarithms: over all graphs on n vertices
        they are off by less than 10^-14 n^2 in total.

        EXAMPLES::

            sage: G = graphs.RandomGNP(6, 1/2, seed=1); G
            RandomGNP(6,1/2): Graph on 6 vertices
            sage: G == graphs.RandomGNP(6, 1/2, seed=1)
            True
            sage: graphs.RandomGNP(6, 0).size(), graphs.RandomGNP(6, 1)
            (0, Complete graph: Graph on 6 vertices)
            sage: graphs.RandomGNP(6, 1.5)
            Traceback (most recent call last):
            ...
            ValueError: the probability must lie between 0 and 1
        """
        n = _graph_count(n)
        if n < 0:
            raise ValueError("a graph cannot have a negative number of vertices")
        x, certain = _probability(p)
        pairs = n * (n - 1) // 2
        if x == 1:
            _admit_graph(n, pairs)
            G = self.CompleteGraph(n)
            if certain:
                return _finished(G, immutable)
            edges = G.edges(sort=False)
        if algorithm not in ("Sage", "networkx"):
            raise ValueError("algorithm must be 'Sage' or 'networkx', not %r" % (algorithm,))
        if x < 1:
            # (the number of edges is binomial: that it is more than six standard deviations above its mean hardly ever happens)
            mean, rng = int(_Frac(x) * pairs) + 1, _generator_of(seed)
            _admit_graph(n, mean + 6 * math.isqrt(mean))
            edges = _random_pairs(n, x, rng) if x else ()
        return _finished(self._make("RandomGNP(%d,%s)" % (n, p) if algorithm == "Sage" else "", n, edges), immutable)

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

    def DeBruijn(self, k, n, vertices="strings", immutable=False):
        """The De Bruijn digraph: its vertices are the words of length n over an
        alphabet, with an arc from each word to those that one gets by dropping
        its first letter and adding one at its end, which is the arc's label.

        - k: the number of letters, which then are 0, ..., k - 1 (for a Python
          int that isn't an Integer, and for True: 1, ..., k), or a list,
          tuple, string or range of letters;
        - vertices: 'strings', the words written out, with commas if a letter
          has more than one character, or 'integers', the numbers of the words
          0, ..., k^n - 1 (and no labels);
        - immutable: whether the digraph is immutable.

        EXAMPLES::

            sage: D = digraphs.DeBruijn(2, 2); D
            De Bruijn digraph (k=2, n=2): Looped digraph on 4 vertices
            sage: D.edges(sort=True)[:3]
            [('00', '00', '0'), ('00', '01', '1'), ('01', '10', '0')]
            sage: digraphs.DeBruijn(['AA', 'B'], 2).vertices(sort=False)
            ['AA,AA', 'AA,B', 'B,AA', 'BB']
            sage: digraphs.DeBruijn(2, 2, vertices='integers').edges(sort=True, labels=False)
            [(0, 0), (0, 1), (1, 2), (1, 3), (2, 0), (2, 1), (3, 2), (3, 3)]
            sage: digraphs.DeBruijn(2, 2, vertices='words')
            Traceback (most recent call last):
            ...
            ValueError: vertices must be 'strings' or 'integers', not 'words'
        """
        strings = isinstance(vertices, str) and vertices == "strings"
        if not strings and not (isinstance(vertices, str) and vertices == "integers"):
            raise ValueError("vertices must be 'strings' or 'integers', not %r" % (vertices,))
        n = _graph_count(n)
        if n < 0:
            raise ValueError("words cannot have a negative length")
        letters = _letters(k, strings)
        if isinstance(letters, range):
            # (len() has a limit; an integer for k is printed as one)
            k = size = letters.stop - letters.start
            longest = len(str(size))
        elif isinstance(letters, int):
            size, longest = letters, 0
        else:
            size, longest = len(letters), max(map(len, letters), default=0)
        # (no letters: no words, not even the empty one)
        order = _power(size, n) if size else 0
        _admit_graph(order, order * size, n * (longest + 1) if strings else 0)
        if not strings:
            names = range(order)
        else:
            letters = list(map(str, letters))
            names = [("" if all(len(a) == 1 for a in word) else ",").join(word)
                     for word in itertools.product(letters, repeat=n)] if size else []
            if len(set(names)) < order:
                raise ValueError("two words over this alphabet have the same name")
        # (the words are numbered in base k: the number without its first digit is the number mod k^(n - 1). For n = 0 the
        # arcs are parallel loops)
        D = DiGraph(name="De Bruijn digraph (k=%s, n=%d)" % (k, n), loops=True, multiedges=not strings or n == 0)
        D.add_vertices(names)
        D.add_edges((names[u], names[(u * size + j) % order], letters[j] if strings else None) for u in range(order) for j in range(size))
        # (the words of an immutable digraph are listed in the order of strings, not in the alphabet's)
        return _finished(D, immutable, sort=True)

    def Circuit(self, n):
        """The directed cycle.

        EXAMPLES::

            sage: digraphs.Circuit(3).edges(sort=True, labels=False)
            [(0, 1), (1, 2), (2, 0)]
        """
        n = _graph_count(n)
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

    def RandomDirectedGNC(self, n, seed=None, immutable=False):
        """A random network that grows by copying: each vertex 1, ..., n - 1 has
        an arc to an earlier vertex, any of them with the same probability (as
        in Krapivsky and Redner's paper), and to all to which that one has arcs.

        - seed: an integer, which always gives the same digraph (not the same as
          in Sage), or a random.Random; by default set_random_seed counts;
        - immutable: whether the digraph is immutable.

        On the average it has n (1/2 + 1/3 + ... + 1/n) arcs.

        EXAMPLES::

            sage: D = digraphs.RandomDirectedGNC(25); D
            Digraph on 25 vertices
            sage: all(u > v for u, v in D.edges(sort=True, labels=False)), D.out_degree(0), D.out_degree(1)
            (True, 0, 1)
            sage: digraphs.RandomDirectedGNC(9, seed=3) == digraphs.RandomDirectedGNC(9, seed=3)
            True
        """
        n = _graph_count(n)
        if n < 0:
            raise ValueError("a digraph cannot have a negative number of vertices")
        rng = _generator_of(seed)
        _admit_graph(n)
        # the targets first, as they tell the number of arcs: 1 more than its target's for each vertex
        targets, arcs = [], [0]
        for v in range(1, n):
            t = rng.randrange(v)
            targets.append(t)
            arcs.append(arcs[t] + 1)
        _admit_graph(n, sum(arcs))
        out = [()]
        for t in targets:
            out.append((t, *out[t]))
        D = DiGraph()
        D.add_vertices(range(n))
        D.add_edges((v, w, None) for v in range(1, n) for w in out[v])
        return _finished(D, immutable)


graphs = _GraphGenerators()
digraphs = _DiGraphGenerators()
