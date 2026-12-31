"""Operations on large graphs given by arrays.

    from sagebrush import graphcore
    square = graphcore.EdgeList(4, [[0, 1], [1, 2], [2, 3], [3, 0]])
    graphcore.complement(square).edges          # [[0, 2], [1, 3]]
    graphcore.product(square, square, "cartesian").n     # 16

A graph is the number n of its vertices 0, 1, ..., n - 1 and an array of its edges, one row [u, v] for each: from u to v if the
graph is directed; otherwise the two are kept as smaller, larger.  Loops and parallel edges are allowed.  An edge may have a
weight, a real number kept as float64.  A graph isn't changed: every operation gives a new one.  Only memory limits the sizes, and 2^31 - 1 vertices or edges.
"""

import numpy as _np

__all__ = ["EdgeList", "line_graph", "complement", "induced_subgraph", "permute", "disjoint_union", "join", "product"]

_MOST = 2 ** 31 - 1
_KINDS = {"cartesian": 0, "tensor": 1, "strong": 2, "lexicographic": 3}
_FAULTS = {-10: "a vertex is not one of 0, ..., n - 1", -11: "a vertex is given twice",
           -12: "the result would have more than 2^31 - 1 vertices", -13: "the result would have more than 2^31 - 1 edges"}


def _call(kernel, arrays, numbers):
    import _algos  # (which a page fetches: an ImportError without a connection)
    got = _algos.call("graphcore", kernel, arrays, numbers)
    if type(got) is int:
        raise (OverflowError if got in (-12, -13) else ValueError)(_FAULTS[got])
    return got


def _whole(values, what):
    a = _np.asarray(values)
    if a.size == 0:
        return _np.zeros(a.shape, dtype=_np.int64)
    if a.dtype.kind not in "iu":
        raise TypeError("%s must be whole numbers" % what)
    if a.dtype.kind == "u" and a.max() > _MOST:
        raise ValueError("a vertex is not one of 0, ..., n - 1")
    return a.astype(_np.int64)


def _real(values):
    """the weights as float64: a complex number, or an integer that float64 would change, is refused"""
    a = _np.asarray(values) if hasattr(values, "__array__") else _np.array(values, dtype=object)
    if a.dtype.kind == "f":
        return a.astype(_np.float64)
    if a.dtype.kind not in "biuO":
        raise TypeError("the weights must be real numbers")
    # (one by one: numpy itself would round the integers of a mixed list, and drop an imaginary part)
    out = _np.empty(a.shape)
    for i, x in enumerate(a.reshape(-1).tolist()):
        if isinstance(x, (str, bytes, complex)) or getattr(getattr(x, "dtype", None), "kind", "") == "c":
            raise TypeError("the weights must be real numbers")
        try:
            y = float(x)
        except OverflowError:
            y = None
        except (TypeError, ValueError):
            raise TypeError("the weights must be real numbers") from None
        if y is None or hasattr(x, "__index__") and int(y) != int(x):
            raise ValueError("a weight is kept as float64, which can't hold the integer %s exactly" % (x if abs(x) < 10 ** 40 else "given"))
        out.flat[i] = y
    return out


class EdgeList:
    """The graph on 0, ..., n - 1 with these edges; `weights`: a real number for each edge, kept as float64."""

    def __init__(self, n, edges=(), directed=False, weights=None):
        import operator
        n = operator.index(n)
        if not 0 <= n <= _MOST:
            raise ValueError("the number of vertices must be from 0 to 2^31 - 1")
        e = _whole(edges, "the ends of the edges")
        if e.shape == (0,):
            e = e.reshape(0, 2)
        if e.ndim != 2 or e.shape[1] != 2:
            raise ValueError("the edges must be rows [u, v]")
        if len(e) > _MOST:
            raise ValueError("a graph has at most 2^31 - 1 edges")
        if len(e) and (e.min() < 0 or e.max() >= n):
            raise ValueError("a vertex is not one of 0, ..., n - 1")
        if not directed:
            e = _np.stack([_np.minimum(e[:, 0], e[:, 1]), _np.maximum(e[:, 0], e[:, 1])], axis=1)
        if weights is not None:
            weights = _real(weights)
            if weights.shape != (len(e),):
                raise ValueError("there must be one weight for each edge")
        self.n, self.edges, self.directed, self.weights = n, e, bool(directed), weights

    def __repr__(self):
        return "%s graph with %d vertices and %d edges" % ("Directed" if self.directed else "Undirected", self.n, len(self.edges))

    def _flat(self):
        return self.edges.astype(_np.uint32).reshape(-1)


def _graph(g):
    if not isinstance(g, EdgeList):
        raise TypeError("a graph is needed, like EdgeList(3, [[0, 1], [1, 2]])")
    return g


def _pair(g, h):
    if _graph(g).directed != _graph(h).directed:
        raise ValueError("one graph is directed and the other is not")
    return g, h


def _made(n, edges, directed, weights=None):
    g = EdgeList.__new__(EdgeList)
    g.n, g.edges, g.directed, g.weights = n, edges.astype(_np.int64).reshape(-1, 2), directed, weights
    return g


def _weights(g, h, more=0):
    """the weights of the edges of g, then of h, then of `more` new ones; an edge without a weight counts 1"""
    if g.weights is None and h.weights is None:
        return None
    ones = [_np.ones(len(x.edges)) if x.weights is None else x.weights for x in (g, h)]
    return _np.concatenate(ones + [_np.ones(more)])


def line_graph(g):
    """The graph whose vertices are the edges of g (by their numbers), two joined by one edge if they share an end.  Of a directed
    graph: an edge from a to b if a ends where b begins."""
    edges, = _call("line-graph", [_graph(g)._flat()], [g.n, g.directed])
    return _made(len(g.edges), edges, g.directed)


def complement(g):
    """The graph that joins the pairs of different vertices that g doesn't join.  Loops, parallel edges and weights of g are
    left aside."""
    edges, = _call("complement", [_graph(g)._flat()], [g.n, g.directed])
    return _made(g.n, edges, g.directed)


def _vertices(values, n):
    v = _whole(values, "the vertices")
    if v.ndim != 1:
        raise ValueError("the vertices must be one list of numbers")
    if v.size and (v.min() < 0 or v.max() >= n):
        raise ValueError("a vertex is not one of 0, ..., n - 1")
    return v


def induced_subgraph(g, vertices):
    """(the graph on these vertices of g with all edges among them, the numbers these edges have in g).  The new vertex i is
    vertices[i]; the edges keep their order and their weights."""
    v = _vertices(vertices, _graph(g).n)
    edges, ids = _call("subgraph", [g._flat(), v.astype(_np.uint32)], [g.n, g.directed])
    ids = ids.astype(_np.int64)
    return _made(len(v), edges, g.directed, None if g.weights is None else g.weights[ids]), ids


def permute(g, new):
    """g with the vertex v called new[v]; the edges keep their order and their weights."""
    v = _vertices(new, _graph(g).n)
    if len(v) != g.n or not _np.array_equal(_np.sort(v), _np.arange(g.n)):
        raise ValueError("the new names must be 0, ..., n - 1, each once")
    return EdgeList(g.n, v[g.edges], g.directed, g.weights)


def disjoint_union(g, h):
    """g and h side by side: the vertex v of h becomes n(g) + v, and its edges come after those of g."""
    g, h = _pair(g, h)
    if g.n + h.n > _MOST or len(g.edges) + len(h.edges) > _MOST:
        raise OverflowError("the result would have more than 2^31 - 1 vertices or edges")
    return _made(g.n + h.n, _np.concatenate([g.edges, h.edges + g.n]), g.directed, _weights(g, h))


def join(g, h):
    """The disjoint union, and after its edges one from every vertex of g to every one of h; directed: both ways."""
    g, h = _pair(g, h)
    edges, = _call("join", [g._flat(), h._flat()], [g.n, h.n, g.directed])
    return _made(g.n + h.n, edges, g.directed, _weights(g, h, len(edges) - len(g.edges) - len(h.edges)))


def product(g, h, kind="cartesian"):
    """The "cartesian", "tensor", "strong" or "lexicographic" product of g and h.  Its vertex (x, y) has the number x n(h) + y.
    Of graphs with loops or parallel edges the numbers of edges multiply and add; weights are left aside."""
    g, h = _pair(g, h)
    if kind not in _KINDS:
        raise ValueError("the kind must be 'cartesian', 'tensor', 'strong' or 'lexicographic'")
    edges, = _call("product", [g._flat(), h._flat()], [g.n, h.n, g.directed, _KINDS[kind]])
    return _made(g.n * h.n, edges, g.directed)
