"""The tree and its builders, from scikit-learn 1.9.1's sklearn/tree/_tree.pyx: Tree (the node arrays, apply,
predict, compute_feature_importances), DepthFirstTreeBuilder and BestFirstTreeBuilder. The best-first frontier is a
binary heap kept as libstdc++'s push_heap and pop_heap keep it (scikit-learn's is a C++ vector), so that nodes of
equal improvement are expanded in the same order."""

from math import inf

import numpy as np

from ._sk_criterion import _div

TREE_LEAF = -1
TREE_UNDEFINED = -2
# (np.finfo('double').eps: an impurity this small is zero)
EPSILON = 2.220446049250313e-16


class Tree:
    """Array-based representation of a binary decision tree (regression: one value per output and node)."""

    def __init__(self, n_features, n_classes, n_outputs):
        self.n_features = int(n_features)
        self.n_outputs = int(n_outputs)
        self._sk_n_classes = [int(c) for c in n_classes]
        self.max_n_classes = max(self._sk_n_classes)
        self.max_depth = 0
        self.node_count = 0
        self._sk_left = []
        self._sk_right = []
        self._sk_feature = []
        self._sk_threshold = []
        self._sk_impurity = []
        self._sk_n_node_samples = []
        self._sk_weighted = []
        self._sk_missing_left = []
        self._sk_value = []
        self._sk_frozen = False
        self._sk_arrays = {}
        # (the node lists by name, the same list objects the builders fill)
        self._sk_lists = {"_sk_left": self._sk_left, "_sk_right": self._sk_right, "_sk_feature": self._sk_feature,
                          "_sk_threshold": self._sk_threshold, "_sk_impurity": self._sk_impurity,
                          "_sk_n_node_samples": self._sk_n_node_samples, "_sk_weighted": self._sk_weighted,
                          "_sk_missing_left": self._sk_missing_left}

    @property
    def capacity(self):
        # (the builders resize the arrays to node_count when they finish)
        return self.node_count

    @property
    def n_classes(self):
        return np.array(self._sk_n_classes, dtype=np.intp)

    @property
    def children_left(self):
        return self._sk_array("_sk_left", np.intp)

    @property
    def children_right(self):
        return self._sk_array("_sk_right", np.intp)

    @property
    def n_leaves(self):
        return np.sum(np.logical_and(self.children_left == -1, self.children_right == -1))

    @property
    def feature(self):
        return self._sk_array("_sk_feature", np.intp)

    @property
    def threshold(self):
        return self._sk_array("_sk_threshold", np.float64)

    @property
    def impurity(self):
        return self._sk_array("_sk_impurity", np.float64)

    @property
    def n_node_samples(self):
        return self._sk_array("_sk_n_node_samples", np.intp)

    @property
    def weighted_n_node_samples(self):
        return self._sk_array("_sk_weighted", np.float64)

    @property
    def missing_go_to_left(self):
        return self._sk_array("_sk_missing_left", np.uint8)

    @property
    def value(self):
        a = self._sk_arrays.get("value")
        if a is None:
            a = np.array(self._sk_value, dtype=np.float64).reshape(self.node_count, self.n_outputs, self.max_n_classes)
            if self._sk_frozen:
                self._sk_arrays["value"] = a
            else:
                return a
        # (a view of the kept array in the tree's own shape: see _sk_array)
        return a.reshape(self.node_count, self.n_outputs, self.max_n_classes).view()

    def _sk_array(self, name, dtype):
        """the node array: once the tree is built, a view of the one array kept, so that writes to it change the
        model, as scikit-learn's arrays are views of the tree's own storage"""
        a = self._sk_arrays.get(name)
        if a is None:
            a = np.array(self._sk_lists[name], dtype=dtype)
            if self._sk_frozen:
                self._sk_arrays[name] = a
            else:
                return a
        # (a new view of the kept array each time, in the node arrays' shape, as scikit-learn's properties: its data
        # is the model's, its shape the caller's; and the kept array's own shape (a view's base here, where
        # scikit-learn's base is a wrapper made per read) never reaches the model or a later read)
        return a.reshape(a.size).view()

    def _sk_freeze(self):
        """the tree is built: its arrays from now on the ones read and written"""
        self._sk_frozen = True
        self._sk_arrays = {}

    def _sk_add_node(self, parent, is_left, is_leaf, feature, threshold, impurity, n_node_samples,
                  weighted_n_node_samples, missing_go_to_left):
        """Add a node; it registers itself as its parent's child. Its value is set by the builder."""
        node_id = self.node_count
        self._sk_impurity.append(impurity)
        self._sk_n_node_samples.append(n_node_samples)
        self._sk_weighted.append(weighted_n_node_samples)
        if parent != TREE_UNDEFINED:
            if is_left:
                self._sk_left[parent] = node_id
            else:
                self._sk_right[parent] = node_id
        if is_leaf:
            self._sk_left.append(TREE_LEAF)
            self._sk_right.append(TREE_LEAF)
            self._sk_feature.append(TREE_UNDEFINED)
            self._sk_threshold.append(float(TREE_UNDEFINED))
            self._sk_missing_left.append(0)
        else:
            # (the children are set when they are added)
            self._sk_left.append(0)
            self._sk_right.append(0)
            self._sk_feature.append(feature)
            self._sk_threshold.append(threshold)
            self._sk_missing_left.append(1 if missing_go_to_left else 0)
        self._sk_value.append(None)
        self.node_count += 1
        return node_id

    def _sk_set_leaf(self, node_id):
        self._sk_left[node_id] = TREE_LEAF
        self._sk_right[node_id] = TREE_LEAF
        self._sk_feature[node_id] = TREE_UNDEFINED
        self._sk_threshold[node_id] = float(TREE_UNDEFINED)

    def predict(self, X):
        """Predict target for X."""
        out = self.value.take(self.apply(X), axis=0, mode="clip")
        if self.n_outputs == 1:
            out = out.reshape(X.shape[0], self.max_n_classes)
        return out

    def apply(self, X):
        """Finds the terminal region (=leaf node) for each sample in X."""
        if not isinstance(X, np.ndarray):
            raise ValueError("X should be in np.ndarray format, got %s" % type(X))
        if X.dtype != np.float32:
            raise ValueError("X.dtype should be np.float32, got %s" % X.dtype)
        rows = X.tolist()
        # (the arrays as they are now: a write to tree_.threshold changes where samples go, as scikit-learn's)
        left = self.children_left.tolist()
        right = self.children_right.tolist()
        feature = self.feature.tolist()
        threshold = self.threshold.tolist()
        missing_left = self.missing_go_to_left.tolist()
        out = []
        for row in rows:
            node = 0
            while left[node] != TREE_LEAF:
                x = row[feature[node]]
                if x != x:
                    node = left[node] if missing_left[node] else right[node]
                elif x <= threshold[node]:
                    node = left[node]
                else:
                    node = right[node]
            out.append(node)
        return np.array(out, dtype=np.intp)

    def compute_feature_importances(self, normalize=True):
        """Computes the importance of each feature (aka variable)."""
        importances = [0.0] * self.n_features
        left = self.children_left.tolist()
        right = self.children_right.tolist()
        weighted = self.weighted_n_node_samples.tolist()
        impurity = self.impurity.tolist()
        features = self.feature.tolist()
        for node in range(self.node_count):
            if left[node] != TREE_LEAF:
                lc = left[node]
                rc = right[node]
                importances[features[node]] += (
                    weighted[node] * impurity[node] -
                    weighted[lc] * impurity[lc] -
                    weighted[rc] * impurity[rc])
        for i in range(self.n_features):
            importances[i] = _div(importances[i], weighted[0])
        importances = np.array(importances, dtype=np.float64)
        if normalize:
            normalizer = np.sum(importances)
            if normalizer > 0.0:
                importances = np.array([_div(v, float(normalizer)) for v in importances.tolist()], dtype=np.float64)
        return importances


def _record(**kw):
    return kw


class DepthFirstTreeBuilder:
    """Build a decision tree in depth-first fashion."""

    def __init__(self, splitter, min_samples_split, min_samples_leaf, min_weight_leaf, max_depth,
                 min_impurity_decrease):
        self.splitter = splitter
        self.min_samples_split = min_samples_split
        self.min_samples_leaf = min_samples_leaf
        self.min_weight_leaf = min_weight_leaf
        self.max_depth = max_depth
        self.min_impurity_decrease = min_impurity_decrease

    def build(self, tree, X, y, sample_weight=None):
        splitter = self.splitter
        max_depth = self.max_depth
        min_samples_leaf = self.min_samples_leaf
        min_weight_leaf = self.min_weight_leaf
        min_samples_split = self.min_samples_split
        min_impurity_decrease = self.min_impurity_decrease

        splitter.init(X, y, sample_weight)

        first = True
        max_depth_seen = -1
        split = None

        # (records: start, end, depth, parent, is_left, impurity, n_constant_features)
        stack = [(0, splitter.n_samples, 0, TREE_UNDEFINED, False, inf, 0)]
        while stack:
            start, end, depth, parent, is_left, impurity, n_constant_features = stack.pop()

            n_node_samples = end - start
            weighted_n_node_samples = splitter.node_reset(start, end)

            is_leaf = (depth >= max_depth or
                       n_node_samples < min_samples_split or
                       n_node_samples < 2 * min_samples_leaf or
                       weighted_n_node_samples < 2 * min_weight_leaf)

            if first:
                impurity = splitter.node_impurity()
                first = False

            # (impurity == 0, with a tolerance for rounding errors)
            is_leaf = is_leaf or impurity <= EPSILON

            if not is_leaf:
                split, n_constant_features = splitter.node_split(impurity, n_constant_features)
                is_leaf = (is_leaf or split.pos >= end or
                           (split.improvement + EPSILON < min_impurity_decrease))

            if is_leaf:
                node_id = tree._sk_add_node(parent, is_left, True, 0, 0.0, impurity, n_node_samples,
                                         weighted_n_node_samples, False)
            else:
                node_id = tree._sk_add_node(parent, is_left, False, split.feature, split.threshold, impurity,
                                         n_node_samples, weighted_n_node_samples, split.missing_go_to_left)

            tree._sk_value[node_id] = splitter.node_value()

            if not is_leaf:
                # (the right child is pushed first, so the left is grown first)
                stack.append((split.pos, end, depth + 1, node_id, False, split.impurity_right, n_constant_features))
                stack.append((start, split.pos, depth + 1, node_id, True, split.impurity_left, n_constant_features))

            if depth > max_depth_seen:
                max_depth_seen = depth

        tree.max_depth = max_depth_seen
        tree._sk_freeze()


# ---- libstdc++'s push_heap and pop_heap, ordered by improvement (a max-heap) ----

def _push_heap_hole(heap, hole, top, value):
    imp = value["improvement"]
    parent = (hole - 1) // 2
    while hole > top and heap[parent]["improvement"] < imp:
        heap[hole] = heap[parent]
        hole = parent
        parent = (hole - 1) // 2
    heap[hole] = value


def _push_heap(heap, rec):
    heap.append(rec)
    _push_heap_hole(heap, len(heap) - 1, 0, rec)


def _pop_heap(heap):
    n = len(heap)
    if n > 1:
        last = n - 1
        value = heap[last]
        heap[last] = heap[0]
        # (__adjust_heap(first, 0, last, value))
        length = last
        hole = 0
        top = 0
        second = 0
        while second < (length - 1) // 2:
            second = 2 * (second + 1)
            if heap[second]["improvement"] < heap[second - 1]["improvement"]:
                second -= 1
            heap[hole] = heap[second]
            hole = second
        if (length & 1) == 0 and second == (length - 2) // 2:
            second = 2 * (second + 1)
            heap[hole] = heap[second - 1]
            hole = second - 1
        _push_heap_hole(heap, hole, top, value)
    return heap.pop()


class BestFirstTreeBuilder:
    """Build a decision tree in best-first fashion: the frontier node with the largest impurity improvement is
    expanded next."""

    def __init__(self, splitter, min_samples_split, min_samples_leaf, min_weight_leaf, max_depth, max_leaf_nodes,
                 min_impurity_decrease):
        self.splitter = splitter
        self.min_samples_split = min_samples_split
        self.min_samples_leaf = min_samples_leaf
        self.min_weight_leaf = min_weight_leaf
        self.max_depth = max_depth
        self.max_leaf_nodes = max_leaf_nodes
        self.min_impurity_decrease = min_impurity_decrease

    def build(self, tree, X, y, sample_weight=None):
        splitter = self.splitter
        splitter.init(X, y, sample_weight)

        frontier = []
        max_split_nodes = self.max_leaf_nodes - 1
        max_depth_seen = -1

        _push_heap(frontier, self._add_split_node(splitter, tree, 0, splitter.n_samples, True, True, TREE_UNDEFINED,
                                                  0, inf))

        while frontier:
            record = _pop_heap(frontier)
            node_id = record["node_id"]
            is_leaf = record["is_leaf"] or max_split_nodes <= 0

            if is_leaf:
                tree._sk_set_leaf(node_id)
            else:
                max_split_nodes -= 1
                left = self._add_split_node(splitter, tree, record["start"], record["pos"], False, True, node_id,
                                            record["depth"] + 1, record["impurity_left"])
                right = self._add_split_node(splitter, tree, record["pos"], record["end"], False, False, node_id,
                                             record["depth"] + 1, record["impurity_right"])
                _push_heap(frontier, left)
                _push_heap(frontier, right)

            if record["depth"] > max_depth_seen:
                max_depth_seen = record["depth"]

        tree.max_depth = max_depth_seen
        tree._sk_freeze()

    def _add_split_node(self, splitter, tree, start, end, is_first, is_left, parent, depth, impurity):
        """Adds node w/ partition [start, end) to the frontier."""
        weighted_n_node_samples = splitter.node_reset(start, end)

        if is_first:
            impurity = splitter.node_impurity()

        n_node_samples = end - start
        is_leaf = (depth >= self.max_depth or
                   n_node_samples < self.min_samples_split or
                   n_node_samples < 2 * self.min_samples_leaf or
                   weighted_n_node_samples < 2 * self.min_weight_leaf or
                   impurity <= EPSILON)

        split = None
        if not is_leaf:
            # (the number of constant features restarts at 0 for each node)
            split, _ = splitter.node_split(impurity, 0)
            is_leaf = (is_leaf or split.pos >= end or
                       split.improvement + EPSILON < self.min_impurity_decrease)

        if is_leaf:
            node_id = tree._sk_add_node(parent, is_left, True, 0, 0.0, impurity, n_node_samples,
                                     weighted_n_node_samples, False)
        else:
            node_id = tree._sk_add_node(parent, is_left, False, split.feature, split.threshold, impurity,
                                     n_node_samples, weighted_n_node_samples, split.missing_go_to_left)
        tree._sk_value[node_id] = splitter.node_value()

        if not is_leaf:
            return _record(node_id=node_id, start=start, end=end, depth=depth, impurity=impurity, pos=split.pos,
                           is_leaf=False, improvement=split.improvement, impurity_left=split.impurity_left,
                           impurity_right=split.impurity_right)
        # (a leaf: no improvement)
        return _record(node_id=node_id, start=start, end=end, depth=depth, impurity=impurity, pos=end, is_leaf=True,
                       improvement=0.0, impurity_left=impurity, impurity_right=impurity)
