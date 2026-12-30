"""Sliding midpoint and median k-d trees.

Construction, best-first search and rectangle tests follow SciPy 1.18.1
spatial/ckdtree (see NOTICE.md). Both the median partition and the two
priority queues affect the indices returned for equidistant neighbours.
_kdtree.py and _ckdtree.pyx: Copyright Anne M. Archibald 2008,
released under the SciPy license. _ckdtree.pyx also says: "Additional
contributions by Patrick Varilly and Sturla Molden 2012", "Revision by Sturla
Molden 2015", "Balanced kd-tree construction written by Jake Vanderplas for
scikit-learn".
(BSD 3-Clause, see NOTICE.md.)
"""

import math
import numpy as np


def _select(ids, key):
    """Partition at the median using median-of-three quickselect.

    Reproduce the tie permutation of nth_element in the Linux wheels.
    Only the final range of up to three elements is stably sorted.
    """
    lo, hi, target = 0, len(ids), len(ids) // 2
    while hi - lo > 3:
        a, b, c = lo + 1, (lo + hi) // 2, hi - 1
        x, y, z = key(ids[a]), key(ids[b]), key(ids[c])
        if x < y:
            pivot = b if y < z else (c if x < z else a)
        else:
            pivot = a if x < z else (c if y < z else b)
        ids[lo], ids[pivot] = ids[pivot], ids[lo]
        value = key(ids[lo])
        i, j = lo + 1, hi - 1
        while True:
            while key(ids[i]) < value:
                i += 1
            while key(ids[j]) > value:
                j -= 1
            if i >= j:
                break
            ids[i], ids[j] = ids[j], ids[i]
            i += 1
            j -= 1
        if i <= target:
            lo = i
        else:
            hi = i
    ids[lo:hi] = sorted(ids[lo:hi], key=key)
    return key(ids[target])


def _partition(ids, stop, key, split):
    i, j = 0, stop - 1
    while i <= j:
        if key(ids[i]) < split:
            i += 1
        elif key(ids[j]) >= split:
            j -= 1
        else:
            ids[i], ids[j] = ids[j], ids[i]
            i += 1
            j -= 1
    return i


class _Node:
    def __init__(self, ids, lo, hi):
        self.ids = ids
        self.lo, self.hi = lo, hi
        self.children = ()


def _build(tree, data, ids, lo, hi, compact, balanced):
    # Search rectangles inherit the split planes. Compact bounds are
    # used only to choose the next split.
    tree.size += 1
    node = _Node(ids, lo, hi)
    if len(ids) <= tree.leafsize:
        return node
    if compact:
        lo = [min(data[i][d] for i in ids) for d in range(tree.m)]
        hi = [max(data[i][d] for i in ids) for d in range(tree.m)]
    while True:
        d = max(range(tree.m), key=lambda k: hi[k] - lo[k])
        if hi[d] == lo[d]:
            return node

        def key(i):
            return data[i][d]

        if balanced:
            split = _select(ids, key)
            k = _partition(ids, len(ids) // 2, key, split)
        else:
            split = (hi[d] + lo[d]) / 2
            k = _partition(ids, len(ids), key, split)
        if k == 0 or k == len(ids):
            split = (math.nextafter(key(min(ids, key=key)), math.inf)
                     if k == 0 else key(max(ids, key=key)))
            k = _partition(ids, len(ids), key, split)
        if 0 < k < len(ids):
            break
        lo, hi = lo[:], hi[:]
        lo[d] = hi[d] = key(ids[0])

    node.dim, node.split = d, split
    left_hi, right_lo = node.hi[:], node.lo[:]
    left_hi[d] = right_lo[d] = split
    left = _build(tree, data, ids[:k], node.lo, left_hi, compact, balanced)
    right = _build(tree, data, ids[k:], right_lo, node.hi, compact, balanced)
    node.ids = None
    node.children = (left, right)
    return node


def _indices(node):
    if node.children:
        for child in node.children:
            yield from _indices(child)
    else:
        yield from node.ids


def _push(heap, item):
    i = len(heap)
    heap.append(item)
    while i:
        parent = (i - 1) // 2
        if heap[parent][0] <= item[0]:
            break
        heap[i] = heap[parent]
        i = parent
    heap[i] = item


def _pop(heap):
    first, last = heap[0], heap.pop()
    if heap:
        i = 0
        while 2 * i + 1 < len(heap):
            j = 2 * i + 1
            if j + 1 < len(heap) and heap[j][0] > heap[j+1][0]:
                j += 1
            if last[0] <= heap[j][0]:
                break
            heap[i] = heap[j]
            i = j
        heap[i] = last
    return first


def _power(d, p):
    if p == 2:
        return d * d
    return d if p == 1 or p == math.inf else d ** p


def _root(d, p):
    if p == 2:
        return math.sqrt(d)
    return d if p == 1 or p == math.inf else d ** (1 / p)


def _distance(x, y, p, box, cutoff=math.inf):
    total = 0.
    start = 0
    if p == 2 and box is None and len(x) >= 4:
        # SciPy's non-periodic Euclidean kernel has four accumulators.
        lanes = [0.] * 4
        start = len(x) // 4 * 4
        for k in range(start):
            diff = x[k] - y[k]
            lanes[k % 4] += diff * diff
        total = lanes[0] + lanes[1] + lanes[2] + lanes[3]
    for k in range(start, len(x)):
        d = abs(x[k] - y[k])
        if box and box[k] > 0:
            d = min(d, box[k] - d)
        if p == math.inf:
            total = max(total, d)
        else:
            total += _power(d, p)
        if total > cutoff:
            break
    return total


def _interval(lo, hi, length):
    # [lo, hi] contains all signed differences of two coordinate intervals.
    near, far = max(0., lo, -hi), max(abs(lo), abs(hi))
    if length > 0:
        half = length / 2
        if near >= half:
            near, far = length - far, length - near
        elif far >= half:
            near, far = min(near, length - far), half
    return near, far


def _bounds(a, b, p, box):
    low, high = 0., 0.
    for k in range(len(a.lo)):
        near, far = _interval(a.lo[k] - b.hi[k], a.hi[k] - b.lo[k], box[k] if box else 0.)
        if p == math.inf:
            low, high = max(low, near), max(high, far)
        else:
            low += _power(near, p)
            high += _power(far, p)
    return low, high


def _nearest(tree, x, count, p, eps, limit):
    limit = _power(limit, p)
    factor = 1 / _power(1 + eps, p)
    pending, found = [], []
    box, node = tree._box, tree._tree

    def side(cell, k):
        near, _ = _interval(cell.lo[k] - x[k], cell.hi[k] - x[k], box[k] if box else 0.)
        return _power(near, p)

    sides = [side(node, k) for k in range(tree.m)]
    low = 0.
    for value in sides:
        low = max(low, value) if p == math.inf else low + value
    while True:
        if node.children:
            if low > limit * factor:
                break
            d = node.dim
            left, right = node.children
            if box is None and x[d] >= node.split:
                left, right = right, left
            choices = []
            for child in (left, right):
                updated = sides[:]
                updated[d] = side(child, d)
                bound = max(updated) if p == math.inf else low + (updated[d] - sides[d])
                choices.append((bound, child, updated))
            near, far = choices
            if near[0] > far[0]:
                near, far = far, near
            if far[0] <= limit * factor:
                _push(pending, far)
            low, node, sides = near
        else:
            for i in node.ids:
                dist = _distance(tree._points[i], x, p, box)
                if dist < limit:
                    if len(found) == count:
                        _pop(found)
                    _push(found, (-dist, i))
                    if len(found) == count:
                        limit = -found[0][0]
            if not pending:
                break
            low, node, sides = _pop(pending)
    result = []
    while found:
        dist, i = _pop(found)
        result.append((_root(-dist, p), i))
    result.reverse()
    return result


def _workers(n):
    if n is not None and n != -1 and n < 1:
        raise ValueError(f"Invalid number of workers {n}, must be -1 or > 0")


def _ball(tree, point, node, p, limit, factor):
    near, far = _bounds(point, node, p, tree._box)
    if near > limit * factor:
        return
    if far < limit / factor:
        yield from _indices(node)
    elif node.children:
        for child in node.children:
            yield from _ball(tree, point, child, p, limit, factor)
    else:
        for i in node.ids:
            if _distance(point.lo, tree._points[i], p, tree._box) <= limit:
                yield i


def _pairs(tree, other, radius, p, eps=0., unique=False):
    """Dual-tree traversal in leaf order. Visit the diagonal only once for pairs."""
    limit = _power(radius, p)
    factor = 1 / _power(1 + eps, p)
    # With eps, query_pairs compares against the expanded radius after
    # a coordinate loop that stops at the original radius. The unrolled
    # non-periodic 2-norm kernel always computes the full distance.
    cutoff = limit if unique and (tree._box or p != 2) else math.inf
    stack = [(tree._tree, other._tree, False)]
    while stack:
        a, b, inside = stack.pop()
        if not inside:
            near, far = _bounds(a, b, p, tree._box)
            if near > limit * factor:
                continue
            inside = far < limit / factor
        if unique and inside and a is not b and a.children:
            # Bulk collection walks the first subtree to leaves before
            # splitting the second. This order is visible in ndarray output.
            for child in reversed(a.children):
                stack.append((child, b, True))
        elif a.children or b.children:
            for left in reversed(a.children or (a,)):
                for right in reversed(b.children or (b,)):
                    if unique and a is b and left is a.children[1] and right is a.children[0]:
                        continue
                    stack.append((left, right, inside))
        else:
            for k, i in enumerate(a.ids):
                start = k + 1 if unique and a is b else 0
                for l in range(start, len(b.ids)):
                    j = b.ids[l]
                    d = _distance(tree._points[i], other._points[j], p, tree._box, cutoff)
                    if inside or d <= (limit / factor if unique else limit):
                        yield i, j, d


class cKDTree:
    """A binary space partition for nearest-neighbour and radius searches."""

    def __init__(self, data, leafsize=16, compact_nodes=True, copy_data=False,
                 balanced_tree=True, boxsize=None):
        data = np.ascontiguousarray(data, dtype=float)
        if data.ndim != 2:
            raise ValueError("data must be of shape (n, m), where there are n points of dimension m")
        if not np.isfinite(data).all():
            raise ValueError("data must be finite, check for nan or inf values")
        self.n, self.m = data.shape
        self.leafsize = int(leafsize)
        if self.leafsize < 1:
            raise ValueError("leafsize must be at least 1")
        self.data = data.copy() if copy_data else data.view()
        self.data.flags.writeable = False
        self._points = self.data.tolist()
        self.boxsize = None
        self._box = None
        if boxsize is not None:
            self.boxsize = np.broadcast_to(np.asarray(boxsize, dtype=float), (self.m,)).copy()
            self._box = self.boxsize.tolist()
            for k, length in enumerate(self._box):
                if length > 0:
                    if any(row[k] >= length for row in self._points):
                        raise ValueError("Some input data are greater than the size of the periodic box.")
                    if any(row[k] < 0 for row in self._points):
                        raise ValueError("Negative input data are outside of the periodic box.")
        self.mins = data.min(axis=0) if self.n else np.zeros(self.m)
        self.maxes = data.max(axis=0) if self.n else np.zeros(self.m)
        self.size = 0
        self._tree = _build(self, self._points, list(range(self.n)), self.mins.tolist(),
                            self.maxes.tolist(), compact_nodes, balanced_tree)
        self.indices = np.array(list(_indices(self._tree)), dtype=np.intp)

    def _queries(self, x, workers):
        _workers(workers)
        x = np.asarray(x, dtype=float)
        if not x.ndim or x.shape[-1] != self.m:
            raise ValueError(f"x must consist of vectors of length {self.m} but has shape {x.shape}")
        if not np.isfinite(x).all():
            raise ValueError("'x' must be finite, check for nan or inf values")
        points = x.reshape(-1, self.m).tolist()
        if self._box:
            for point in points:
                for k, length in enumerate(self._box):
                    if length > 0 and not 0 <= point[k] < length:
                        # Subtract whole boxes before correcting roundoff.
                        # A remainder can land on the other side of a tie.
                        value = point[k] - math.floor(point[k] / length) * length
                        if value < 0:
                            value += length
                        if value >= length:
                            value -= length
                        point[k] = value
        return x.shape[:-1], points

    def query(self, x, k=1, eps=0., p=2., distance_upper_bound=np.inf, workers=1):
        """Distances and indices for selected neighbour ranks. Workers run serially."""
        if p < 1:
            raise ValueError("Only p-norms with 1<=p<=infinity permitted")
        shape, points = self._queries(x, workers)
        if k is None:
            raise ValueError("k must be an integer or a sequence of integers")
        if np.isscalar(k):
            ranks = range(1, int(k) + 1)
            squeeze = k == 1
        else:
            ranks = [int(i) for i in k]
            squeeze = False
        if not ranks:
            raise ValueError("zero-size array to reduction operation maximum which has no identity")
        count = ranks.stop - 1 if isinstance(ranks, range) else max(ranks)
        if not isinstance(ranks, range) and min(ranks) < 1:
            raise NotImplementedError("KDTree.query requires positive neighbour ranks")
        distances = np.full((len(points), len(ranks)), np.inf)
        indices = np.full(distances.shape, self.n, dtype=np.intp)
        for i, point in enumerate(points):
            result = _nearest(self, point, count, p, eps, distance_upper_bound)
            for j, rank in enumerate(ranks):
                if rank <= len(result):
                    distances[i, j], indices[i, j] = result[rank-1]
        if squeeze and not shape:
            return float(distances[0, 0]), int(indices[0, 0])
        if not squeeze:
            shape = shape + (len(ranks),)
        return distances.reshape(shape), indices.reshape(shape)

    def query_ball_point(self, x, r, p=2., eps=0., workers=1, return_sorted=None, return_length=False):
        """Indices or counts of neighbours inside each query ball."""
        shape, points = self._queries(x, workers)
        # Assignment also accepts excess leading singleton axes on arrays.
        radii = np.empty(shape)
        radii[...] = np.asarray(r)
        radii = radii.ravel().tolist()
        result = np.empty(len(points), dtype=np.intp if return_length else object)
        factor = 1 / _power(1 + eps, p)
        for i, point in enumerate(points):
            found = list(_ball(self, _Node(None, point, point), self._tree, p, _power(radii[i], p), factor))
            if return_length:
                result[i] = len(found)
            else:
                if return_sorted or (return_sorted is None and shape):
                    found.sort()
                result[i] = found
        return result.reshape(shape) if shape else result[0]

    def _check(self, other, method):
        if self.m != other.m:
            raise ValueError(f"Trees passed to {method} have different dimensionality")

    def query_ball_tree(self, other, r, p=2., eps=0.):
        """For each input point, indices within radius r in the other tree."""
        self._check(other, "query_ball_tree")
        result = [[] for i in range(self.n)]
        for i, j, d in _pairs(self, other, r, p, eps):
            result[i].append(j)
        for row in result:
            row.sort()
        return result

    def query_pairs(self, r, p=2., eps=0., output_type="set"):
        """Pairs of indices i < j within r of one another."""
        if output_type not in ("set", "ndarray"):
            raise ValueError("Invalid output type")
        pairs = ((min(i, j), max(i, j)) for i, j, d in _pairs(self, self, r, p, eps, True))
        if output_type == "set":
            return set(pairs)
        return np.asarray(list(pairs), dtype=np.intp).reshape(-1, 2)

    def sparse_distance_matrix(self, other, max_distance, p=2., output_type="dok_matrix"):
        """Dictionary of distances up to max_distance, keyed by index pair."""
        self._check(other, "sparse_distance_matrix")
        if output_type in ("dok_matrix", "dok_array", "coo_matrix", "coo_array", "ndarray"):
            raise NotImplementedError(f"sparse_distance_matrix output_type={output_type!r} "
                                      "requires sparse or structured arrays; use output_type='dict'")
        if output_type != "dict":
            raise ValueError("Invalid output type")
        return {(i, j): _root(d, p) for i, j, d in _pairs(self, other, max_distance, p)}

    def count_neighbors(self, other, r, p=2., weights=None, cumulative=True):
        """Count (optionally weighted) point pairs within radii or successive bins."""
        self._check(other, "count_neighbors")
        radii = np.asarray(r, dtype=float)
        if radii.ndim > 1:
            raise ValueError("r must be either a single value or a one-dimensional array of values")
        edges = radii.ravel().tolist()
        if not cumulative and edges != sorted(edges):
            raise ValueError("r must be non-decreasing for non-cumulative counting.")
        if isinstance(weights, tuple):
            a, b = weights
        else:
            if weights is not None and self is not other:
                raise ValueError("Two different trees are used. Specify weights for both in a tuple.")
            a = b = weights
        # Products of the weights are double, whatever integer type they came in.
        a, b = [None if w is None else np.asarray(w, dtype=float).tolist() for w in (a, b)]
        weighted = a is not None or b is not None
        if (a is not None and len(a) != self.n) or (b is not None and len(b) != other.n):
            raise ValueError("Number of weights differ from the number of data points")
        counts = [0.] * len(edges) if weighted else [0] * len(edges)
        limits = [_power(x, p) for x in edges]
        if edges:
            for i, j, d in _pairs(self, other, max(edges), p):
                value = (1 if a is None else a[i]) * (1 if b is None else b[j])
                for k, limit in enumerate(limits):
                    if d <= limit:
                        counts[k] += value
                        if not cumulative:
                            break
        if not radii.ndim:
            return np.float64(counts[0]) if weighted else int(counts[0])
        return np.asarray(counts, dtype=float if weighted else np.intp)


class KDTree(cKDTree):
    """A k-d tree with a default leaf size of ten and NumPy scalar indices."""

    def __init__(self, data, leafsize=10, compact_nodes=True, copy_data=False,
                 balanced_tree=True, boxsize=None):
        if np.iscomplexobj(data):
            raise TypeError("KDTree does not work with complex data")
        super().__init__(data, leafsize, compact_nodes, copy_data, balanced_tree, boxsize)

    def _queries(self, x, workers):
        if np.iscomplexobj(x):
            raise TypeError("KDTree does not work with complex data")
        return super()._queries(x, workers)

    def query(self, x, k=1, eps=0., p=2., distance_upper_bound=np.inf, workers=1):
        """Distances and indices for selected neighbour ranks."""
        d, i = super().query(x, k, eps, p, distance_upper_bound, workers)
        return d, np.intp(i) if isinstance(i, int) else i
