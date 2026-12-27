"""Graph algorithms for dense adjacency tables and sparse graphs.

Dense zero means no edge. Stored sparse zeros are edges, including for
traversals and unweighted paths. All path algorithms use the same internal
list of outgoing edges, in CSR order.
"""
import heapq as _heapq
import math as _math
import numpy as _np
from ._arrays import issparse as _sparse, isspmatrix as _matrix, _new, _unsupported, _workspace

_inf = float("inf")
_null = -9999


class NegativeCycleError(Exception):
    """There is no shortest path around a cycle of negative total weight."""


def csgraph_from_dense(graph, null_value=0, nan_null=True, infinity_null=True):
    """Build a CSR graph from a dense table, omitting null edges."""
    if _np.iscomplexobj(graph):
        _unsupported("complex graph weights")
    a = _np.asarray(graph, dtype=float)
    if a.ndim != 2:
        raise ValueError("graph should have two dimensions")
    if a.shape[0] != a.shape[1]:
        raise ValueError("graph should be a square array")
    if null_value is not None:
        nan_null = nan_null or _math.isnan(null_value)
        infinity_null = infinity_null or _math.isinf(null_value)
    edges = []
    for i, row in enumerate(a):
        for j, x in enumerate(row):
            v = float(x)
            if nan_null and _math.isnan(v) or infinity_null and _math.isinf(v):
                continue
            if null_value is not None and (v == null_value or (_math.isfinite(null_value) and
                    abs(v - null_value) <= 1e-8 + 1e-5 * abs(null_value))):
                continue
            edges.append((i, j, v))
    return _new("csr", False, a.shape, float, edges, canonical=True)


def csgraph_to_dense(csgraph, null_value=0):
    """Convert a graph to a dense table, retaining the least parallel edge."""
    if not _sparse(csgraph):
        raise ValueError("csgraph must be sparse")
    if csgraph.format not in ("csr", "csc", "lil"):
        raise ValueError("csgraph must be lil, csr, or csc format")
    graph = _graph(csgraph)
    a = _np.full(graph.shape, null_value, dtype=float)
    for (i, j), v in _weights(graph).items():
        a[i, j] = v
    return a


def _graph(a):
    if not _sparse(a):
        return csgraph_from_dense(a)
    if a.ndim != 2 or a.shape[0] != a.shape[1]:
        raise ValueError("compressed-sparse graph must be shape (N, N)")
    if a.dtype.kind == "c":
        _unsupported("complex graph weights")
    return a.tocsr()


def _weights(graph):
    weights = {}
    for i, j, v in graph._entries():
        weights[i, j] = min(weights.get((i, j), _inf), float(v))
    return weights


def _rows(graph, directed, unweighted=False):
    _workspace("Graph adjacency lists", 96 * graph.shape[0] + (80 if directed else 160) * graph.nnz)
    rows = [[] for i in range(graph.shape[0])]
    for i, j, v in graph._entries():
        rows[i].append((j, 1.0 if unweighted else float(v)))
    if not directed:
        # For walks, visit outgoing neighbors before incoming neighbors.
        for i, j, v in graph._entries():
            rows[j].append((i, 1.0 if unweighted else float(v)))
    return rows


def _sources(n, indices):
    if indices is None:
        return range(n), (n,)
    a = _np.asarray(indices, dtype=_np.int32)
    sources = []
    for k in a.ravel():
        i = int(k)
        if i < -n or i >= n:
            raise ValueError("indices out of range 0...N")
        sources.append(i % n)
    return sources, a.shape


def _dijkstra(rows, sources, limit):
    # C++ priority_queue of (-distance, node) selects the larger node on
    # ties. Equal distances never replace an earlier predecessor.
    n = len(rows)
    distance, predecessor, origin = [_inf] * n, [_null] * n, [_null] * n
    queue = []
    for i in sources:
        distance[i], origin[i] = 0.0, i
        _heapq.heappush(queue, (0.0, -i))
    while queue:
        d, neg = _heapq.heappop(queue)
        i = -neg
        if d > distance[i]:
            continue
        for j, w in rows[i]:
            candidate = d + w
            if candidate <= limit and candidate < distance[j]:
                distance[j], predecessor[j], origin[j] = candidate, i, origin[i]
                _heapq.heappush(queue, (candidate, -j))
    return distance, predecessor, origin


def _bellman(rows, source, directed=True):
    # Johnson's extra vertex has zero length edges to every vertex.
    n = len(rows)
    d = [0.0 if source is None else _inf] * n
    p = [_null] * n
    if source is not None:
        d[source] = 0.0
    for step in range(n - 1):
        changed = False
        for i, row in enumerate(rows):
            for j, w in row:
                if d[i] + w < d[j]:
                    d[j], p[j] = d[i] + w, i
                    changed = True
                # Undirected relaxation considers both ends of each stored
                # edge before moving to the next one. This breaks path ties.
                if not directed and d[j] + w < d[i]:
                    d[i], p[i] = d[j] + w, j
                    changed = True
        if not changed:
            break
    for i, row in enumerate(rows):
        for j, w in row:
            if d[i] + w < d[j] - 1e-15 or (not directed and d[j] + w < d[i] - 1e-15):
                raise NegativeCycleError("Negative cycle detected on node %d" % (i if source is None else source))
    return d, p


def _paths(graph, method, directed, indices, predecessors, unweighted, limit=_inf, min_only=False):
    n = graph.shape[0]
    sources, shape = _sources(n, indices)
    rows = _rows(graph, directed or method == "BF", unweighted)
    if limit < 0:
        raise ValueError("limit must be >= 0")
    if method == "D" and any(w < 0 for row in rows for j, w in row):
        _unsupported("Dijkstra with negative weights")
    potential = None
    if method == "J" and not unweighted:
        potential, _ = _bellman(rows if directed else _rows(graph, True), None, directed)
        rows = [[(j, w + potential[i] - potential[j]) for j, w in row] for i, row in enumerate(rows)]
        if any(w < 0 for row in rows for j, w in row):
            _unsupported("negative reweighted edges")
    if min_only:
        d, p, origin = _dijkstra(rows, sources, limit)
        d = _np.array(d, dtype=float)
        if predecessors:
            return d, _np.array(p, dtype=_np.int32), _np.array(origin, dtype=_np.int32)
        return d
    distances = _np.empty((len(sources), n), dtype=float)
    if predecessors:
        pred = _np.empty((len(sources), n), dtype=_np.int32)
    for t, i in enumerate(sources):
        if method == "BF":
            d, p = _bellman(rows, i, directed)
        else:
            d, p, _ = _dijkstra(rows, [i], limit)
            if potential is not None:
                d = [v + potential[j] - potential[i] for j, v in enumerate(d)]
        distances[t, :] = d
        if predecessors:
            pred[t, :] = p
    distances = distances.reshape(shape + (n,))
    if predecessors:
        return distances, pred.reshape(shape + (n,))
    return distances


def dijkstra(csgraph, directed=True, indices=None, return_predecessors=False, unweighted=False,
             limit=_inf, min_only=False):
    """Shortest paths with nonnegative weights, optionally from several sources at once."""
    return _paths(_graph(csgraph), "D", directed, indices, return_predecessors, unweighted, limit, min_only)


def bellman_ford(csgraph, directed=True, indices=None, return_predecessors=False, unweighted=False):
    """Shortest paths by repeated edge relaxation, allowing negative weights."""
    return _paths(_graph(csgraph), "BF", directed, indices, return_predecessors, unweighted)


def johnson(csgraph, directed=True, indices=None, return_predecessors=False, unweighted=False):
    """Reweight edges with Bellman-Ford potentials before running Dijkstra."""
    return _paths(_graph(csgraph), "J", directed, indices, return_predecessors, unweighted)


def floyd_warshall(csgraph, directed=True, return_predecessors=False, unweighted=False, overwrite=False):
    """All-pairs shortest paths by successively admitting intermediate nodes."""
    graph = _graph(csgraph)
    n = graph.shape[0]
    d = _np.full((n, n), _inf)
    p = _np.full((n, n), _null, dtype=_np.int32) if return_predecessors else None
    for i, row in enumerate(_rows(graph, directed)):
        for j, w in row:
            if unweighted and _math.isfinite(w):
                w = 1.0
            if w < d[i, j]:
                d[i, j] = w
                if return_predecessors:
                    p[i, j] = i
        d[i, i] = 0.0
        if return_predecessors:
            p[i, i] = _null
    for k in range(n):
        for i in range(n):
            if d[i, k] == _inf:
                continue
            if d[k, k] < 0:
                # A negative cycle can update d[i, k] within this very row.
                # Preserve the in-place order for the cycle diagnostic.
                for j in range(n):
                    d[i, j] = min(d[i, j], d[i, k] + d[k, j])
                continue
            candidate = d[i, k] + d[k]
            better = candidate < d[i]
            if return_predecessors:
                p[i] = _np.where(better, p[k], p[i])
            d[i] = _np.where(better, candidate, d[i])
    cycle = _np.nonzero(d.diagonal() < 0)[0]
    if cycle.size:
        raise NegativeCycleError("Negative cycle in nodes %s" % cycle)
    if overwrite and isinstance(csgraph, _np.ndarray) and csgraph.dtype == _np.dtype(float):
        csgraph[...] = d
        d = csgraph
    return (d, p) if return_predecessors else d


def shortest_path(csgraph, method="auto", directed=True, return_predecessors=False, unweighted=False,
                  overwrite=False, indices=None):
    """Find shortest paths, choosing an algorithm by graph density and signs."""
    if method == "auto":
        n = csgraph.shape[0]
        graph = _graph(csgraph)
        if indices is not None or graph.nnz < n * n / 4:
            method = "J" if (graph.data < 0).any() else "D"
        else:
            method = "FW"
    if method == "FW":
        if indices is not None:
            raise ValueError("Cannot specify indices with method == 'FW'.")
        return floyd_warshall(csgraph, directed, return_predecessors, unweighted, overwrite)
    if method not in ("D", "BF", "J"):
        raise ValueError("unrecognized method '%s'" % method)
    return _paths(_graph(csgraph), method, directed, indices, return_predecessors, unweighted)


def _walk(graph, start, directed, depth):
    rows = _rows(graph, directed)
    n = len(rows)
    start = int(start)
    if not 0 <= start < n:
        _unsupported("out-of-range traversal start")
    seen = {start}
    order, pred = [start], [_null] * n
    if depth:
        stack = [(start, 0)]
        while stack:
            i, k = stack.pop()
            if k == len(rows[i]):
                continue
            stack.append((i, k + 1))
            j = rows[i][k][0]
            if j not in seen:
                seen.add(j)
                pred[j] = i
                order.append(j)
                stack.append((j, 0))
    else:
        head = 0
        while head < len(order):
            i = order[head]
            head += 1
            for j, w in rows[i]:
                if j not in seen:
                    seen.add(j)
                    pred[j] = i
                    order.append(j)
    return _np.array(order, dtype=_np.int32), _np.array(pred, dtype=_np.int32)


def breadth_first_order(csgraph, i_start, directed=True, return_predecessors=True):
    result = _walk(_graph(csgraph), i_start, directed, False)
    return result if return_predecessors else result[0]


def depth_first_order(csgraph, i_start, directed=True, return_predecessors=True):
    result = _walk(_graph(csgraph), i_start, directed, True)
    return result if return_predecessors else result[0]


def reconstruct_path(csgraph, predecessors, directed=True):
    """Build the sparse tree described by a vector of predecessors."""
    graph = _graph(csgraph)
    # Tree reconstruction indexes the adjacency matrix, so parallel
    # edges add. Shortest paths instead use the least edge weight.
    weights = {}
    for i, j, v in graph._entries():
        weights[i, j] = weights.get((i, j), 0.) + float(v)
    edges = []
    if len(predecessors) != graph.shape[0]:
        _unsupported("invalid predecessor vector")
    for j, parent in enumerate(predecessors):
        i = int(parent)
        if i == _null:
            continue
        if not 0 <= i < len(predecessors):
            _unsupported("invalid predecessor")
        w = weights.get((i, j), 0.)
        if not directed:
            w = min(w or _inf, weights.get((j, i)) or _inf)
        edges.append((i, j, w))
    return _new("csr", _matrix(csgraph), graph.shape, float, edges)


def breadth_first_tree(csgraph, i_start, directed=True):
    return reconstruct_path(csgraph, breadth_first_order(csgraph, i_start, directed)[1], directed)


def depth_first_tree(csgraph, i_start, directed=True):
    return reconstruct_path(csgraph, depth_first_order(csgraph, i_start, directed)[1], directed)


def connected_components(csgraph, directed=True, connection="weak", return_labels=True):
    """Label weak components or strongly connected components in DFS exit order."""
    connection = connection.lower()
    if connection not in ("weak", "strong"):
        raise ValueError("connection must be 'weak' or 'strong'")
    strong = directed and connection == "strong"
    graph = _graph(csgraph)
    if not strong and graph.nnz + graph.shape[0] >= 120_000:
        # (below, the loop here takes less than loading the kernel; where that can't be loaded or has no room, it does the whole)
        try:
            from _packs.linkage_record_linkage import components
            count, labels = components(graph.shape[0], graph.indptr, graph.indices)
            return (count, labels) if return_labels else count
        except (ImportError, MemoryError, RuntimeError):
            pass
    rows = _rows(graph, strong)
    # Iterative Tarjan. Applying it to the symmetric adjacency lists also
    # labels weak components, in order of first vertex.
    n = len(rows)
    labels, index, low = [-1] * n, [-1] * n, [-1] * n
    count, serial, active = 0, 0, []
    for start in range(n):
        if index[start] != -1:
            continue
        stack = [(start, 0)]
        while stack:
            i, t = stack.pop()
            if t == 0:
                active.append(i)
                index[i] = low[i] = serial
                serial += 1
            if t < len(rows[i]):
                stack.append((i, t + 1))
                j = rows[i][t][0]
                if index[j] == -1:
                    stack.append((j, 0))
                elif labels[j] == -1:
                    low[i] = min(low[i], index[j])
                continue
            if stack:
                parent = stack[-1][0]
                low[parent] = min(low[parent], low[i])
            if low[i] == index[i]:
                while True:
                    j = active.pop()
                    labels[j] = count
                    if j == i:
                        break
                count += 1
    return (count, _np.array(labels, dtype=_np.int32)) if return_labels else count


def minimum_spanning_tree(csgraph, overwrite=False):
    """Kruskal's minimum spanning forest in CSR format."""
    graph = _graph(csgraph)
    parent = list(range(graph.shape[0]))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    edges = []
    # NaN weights last, as NumPy sorts them.
    for i, j, w in sorted(graph._entries(), key=lambda e: (e[2] != e[2], e[2])):
        x, y = root(i), root(j)
        if x != y:
            parent[x] = y
            if w != 0:
                edges.append((i, j, w))
    if overwrite:
        _unsupported("minimum_spanning_tree(overwrite=True)")
    return _new("csr", _matrix(csgraph), graph.shape, float, edges)


def laplacian(csgraph, normed=False, return_diag=False, use_out_degree=False, *, copy=True,
              form="array", dtype=None, symmetrized=False):
    """Graph Laplacian using the in-degree by default, ignoring self-loops."""
    if csgraph.ndim != 2 or csgraph.shape[0] != csgraph.shape[1]:
        raise ValueError("csgraph must be a square matrix or array")
    if form != "array" or not copy:
        _unsupported("laplacian with this form or copy option")
    n = csgraph.shape[0]
    sparse = _sparse(csgraph)
    a = csgraph
    if a.dtype.kind == "b":
        operation, source = ("divide", "float64") if normed else ("multiply", "int64")
        raise _np._UFuncTypeError("Cannot cast ufunc '%s' output from dtype('%s') to dtype('bool') "
                                  "with casting rule 'same_kind'" % (operation, source))
    if not normed and a.dtype.kind == "u":
        raise OverflowError("Python integer -1 out of bounds for %s" % a.dtype)
    if normed and a.dtype.kind in "iu":
        a = a.astype(float)
    if symmetrized:
        a = a + a.T.conjugate() if not sparse else a + a.T
    if sparse:
        if a.dtype.kind == "c":
            _unsupported("complex sparse Laplacian")
        entries = [(i, j, v) for i, j, v in a._entries() if i != j]
        degree = _np.zeros(n, dtype=a.dtype)
        for i, j, v in entries:
            degree[i if use_out_degree else j] += v
    else:
        a = a.copy()
        for i in range(n):
            a[i, i] = 0
        degree = a.sum(axis=1 if use_out_degree else 0)
    diag = degree
    if normed:
        diag = _np.sqrt(_np.where(degree == 0, 1, degree))
        degree = (degree != 0).astype(diag.dtype)
    if sparse:
        edges = [(i, j, -v / diag[i] / diag[j] if normed else -v) for i, j, v in entries]
        edges.extend((i, i, v) for i, v in enumerate(degree))
        result = _new("coo", _matrix(a), a.shape, a.dtype if dtype is None else dtype, edges, a._index)
    else:
        result = -a / diag / diag[:, None] if normed else -a
        for i in range(n):
            result[i, i] = degree[i]
        if dtype is not None:
            result = result.astype(dtype)
    if dtype is not None:
        diag = diag.astype(dtype)
    return (result, diag) if return_diag else result


try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
