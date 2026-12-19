"""The best splitter on dense data, from scikit-learn 1.9.1's sklearn/tree/_splitter.pyx (node_split_best,
BestSplitter), sklearn/tree/_partitioner.pyx (DensePartitioner, without missing values), sklearn/utils/_sorting.pyx
(simultaneous_sort, its 3-way introsort), sklearn/utils/_random.pxd (our_rand_r, the 32-bit XorShift) and
sklearn/tree/_utils.pyx (rand_int). Ported line by line, in the same order of operations, so that a tree has the same
bits as scikit-learn's for the same random_state: the feature draws, the order samples are left in, the float32
tie rule and the threshold midpoints all decide which split wins a tie.

Feature values are float32 numbers held as Python floats (exactly); the tie rule `a <= b + FEATURE_THRESHOLD` is
scikit-learn's float32 sum, read from a precomputed float32 column of x + 1e-7."""

from math import inf

import numpy as np

RAND_R_MAX = 2147483647
_MASK32 = 0xFFFFFFFF


def rand_int(low, high, state):
    """low + our_rand_r(state) % (high - low), state a one-element list holding the uint32 seed."""
    seed = state[0]
    if seed == 0:
        seed = 1
    seed ^= (seed << 13) & _MASK32
    seed ^= seed >> 17
    seed ^= (seed << 5) & _MASK32
    state[0] = seed
    return low + (seed % (RAND_R_MAX + 1)) % (high - low)


# ---- simultaneous_sort(values, indices, n, use_three_way_partition=True), on lists, from `base` ----

def simultaneous_sort(values, indices, base, n):
    """Sort values[base:base + n] and indices alike, as scikit-learn's introsort_3way (not stable)."""
    if n == 0:
        return
    # (2 * <intp_t>log2(n): the floor of log2 for these sizes)
    _introsort_3way(values, indices, base, n, 2 * (n.bit_length() - 1))


def _introsort_3way(values, indices, base, n, maxd):
    while n > 15:
        if maxd <= 0:
            _heapsort(values, indices, base, n)
            return
        maxd -= 1

        # (median3, after Bentley and McIlroy)
        a = values[base]
        b = values[base + n // 2]
        c = values[base + n - 1]
        if a < b:
            if b < c:
                pivot = b
            elif a < c:
                pivot = c
            else:
                pivot = a
        elif b < c:
            if a < c:
                pivot = a
            else:
                pivot = c
        else:
            pivot = b

        i = l = base
        r = base + n
        while i < r:
            v = values[i]
            if v < pivot:
                values[i], values[l] = values[l], v
                indices[i], indices[l] = indices[l], indices[i]
                i += 1
                l += 1
            elif v > pivot:
                r -= 1
                values[i], values[r] = values[r], v
                indices[i], indices[r] = indices[r], indices[i]
            else:
                i += 1

        _introsort_3way(values, indices, base, l - base, maxd)

        n -= r - base
        base = r

    # (insertion sort for the small case)
    for i in range(base + 1, base + n):
        temp_val = values[i]
        temp_idx = indices[i]
        j = i
        while j > base and values[j - 1] > temp_val:
            values[j] = values[j - 1]
            indices[j] = indices[j - 1]
            j -= 1
        values[j] = temp_val
        indices[j] = temp_idx


def _sift_down(values, indices, base, start, end):
    root = start
    while True:
        child = root * 2 + 1
        maxind = root
        if child < end and values[base + maxind] < values[base + child]:
            maxind = child
        if child + 1 < end and values[base + maxind] < values[base + child + 1]:
            maxind = child + 1
        if maxind == root:
            break
        a, b = base + root, base + maxind
        values[a], values[b] = values[b], values[a]
        indices[a], indices[b] = indices[b], indices[a]
        root = maxind


def _heapsort(values, indices, base, n):
    start = (n - 2) // 2
    while True:
        _sift_down(values, indices, base, start, n)
        if start == 0:
            break
        start -= 1
    end = n - 1
    while end > 0:
        a, b = base, base + end
        values[a], values[b] = values[b], values[a]
        indices[a], indices[b] = indices[b], indices[a]
        _sift_down(values, indices, base, 0, end)
        end -= 1


# ---- the splitter ----

class SplitRecord:
    """A candidate or chosen split (scikit-learn's SplitRecord, _init_split's values)."""

    __slots__ = ("feature", "pos", "threshold", "improvement", "impurity_left", "impurity_right", "missing_go_to_left")

    def __init__(self, start_pos):
        self.impurity_left = inf
        self.impurity_right = inf
        self.pos = start_pos
        self.feature = 0
        self.threshold = 0.0
        self.improvement = -inf
        self.missing_go_to_left = False


class BestSplitter:
    """Splitter for finding the best split on dense data (scikit-learn's BestSplitter and DensePartitioner)."""

    def __init__(self, criterion, max_features, min_samples_leaf, min_weight_leaf, random_state):
        self.criterion = criterion
        self.n_samples = 0
        self.n_features = 0
        self.max_features = max_features
        self.min_samples_leaf = min_samples_leaf
        self.min_weight_leaf = min_weight_leaf
        self.random_state = random_state

    def init(self, X, y, sample_weight):
        """X: C or F float32 array; y: list of per-sample lists of floats; sample_weight: list of floats or None."""
        self.rand_r_state = [int(self.random_state.randint(0, RAND_R_MAX)) & _MASK32]
        n_samples = X.shape[0]

        samples = []
        weighted_n_samples = 0.0
        for i in range(n_samples):
            # (only positively weighted samples)
            if sample_weight is None or sample_weight[i] != 0.0:
                samples.append(i)
            if sample_weight is not None:
                weighted_n_samples += sample_weight[i]
            else:
                weighted_n_samples += 1.0
        self.n_samples = len(samples)
        # (np.empty(n_samples) in scikit-learn: only samples[:self.n_samples] is ever read)
        self.samples = samples + [0] * (n_samples - len(samples))
        self.weighted_n_samples = weighted_n_samples

        n_features = X.shape[1]
        self.features = list(range(n_features))
        self.n_features = n_features
        self.feature_values = [0.0] * n_samples
        self.constant_features = [0] * n_features

        # (each column as Python floats, and as the float32 x + FEATURE_THRESHOLD of the tie rule)
        Xt = np.ascontiguousarray(np.asarray(X, dtype=np.float32).T)
        self.columns = Xt.tolist()
        self.columns_plus = (Xt + np.float32(1e-7)).tolist()

        self.y = y
        self.sample_weight = sample_weight

    def node_reset(self, start, end):
        """Reset the splitter on node samples[start:end]; return the node's weighted number of samples."""
        self.start = start
        self.end = end
        self.criterion.init(self.y, self.sample_weight, self.weighted_n_samples, self.samples, start, end)
        return self.criterion.weighted_n_node_samples

    def node_value(self):
        return self.criterion.node_value()

    def node_impurity(self):
        return self.criterion.node_impurity()

    def node_split(self, impurity, n_constant_features):
        """node_split_best: the best split of samples[start:end], and the node's number of constant features."""
        criterion = self.criterion
        start = self.start
        end = self.end

        features = self.features
        constant_features = self.constant_features
        n_features = self.n_features
        feature_values = self.feature_values
        samples = self.samples
        max_features = self.max_features
        min_samples_leaf = self.min_samples_leaf
        min_weight_leaf = self.min_weight_leaf
        random_state = self.rand_r_state
        columns = self.columns
        columns_plus = self.columns_plus

        best_proxy_improvement = -inf

        f_i = n_features
        n_visited_features = 0
        n_found_constants = 0
        n_drawn_constants = 0
        n_known_constants = n_constant_features
        n_total_constants = n_known_constants

        best_split = SplitRecord(end)
        best_feature = 0
        best_pos = end
        best_threshold = 0.0
        best_missing_go_to_left = False

        # (Fisher-Yates sampling of up to max_features features, skipping the ones known to be constant)
        while (f_i > n_total_constants and
               (n_visited_features < max_features or
                n_visited_features <= n_found_constants + n_drawn_constants)):

            n_visited_features += 1

            f_j = rand_int(n_drawn_constants, f_i - n_found_constants, random_state)

            if f_j < n_known_constants:
                features[n_drawn_constants], features[f_j] = features[f_j], features[n_drawn_constants]
                n_drawn_constants += 1
                continue

            f_j += n_found_constants
            current_feature = features[f_j]

            # (sort_samples_and_feature_values, no missing values)
            column = columns[current_feature]
            for i in range(start, end):
                feature_values[i] = column[samples[i]]
            simultaneous_sort(feature_values, samples, start, end - start)

            plus = columns_plus[current_feature]
            if feature_values[end - 1] <= plus[samples[start]]:
                # (a constant feature: max - min <= FEATURE_THRESHOLD)
                features[f_j], features[n_total_constants] = features[n_total_constants], features[f_j]
                n_found_constants += 1
                n_total_constants += 1
                continue

            f_i -= 1
            features[f_i], features[f_j] = features[f_j], features[f_i]

            criterion.reset()
            p = start
            while p < end:
                # (next_p: skip ties up to FEATURE_THRESHOLD)
                p += 1
                while p < end and feature_values[p] <= plus[samples[p - 1]]:
                    p += 1
                if p == end:
                    continue
                p_prev = p - 1

                n_left = p - start
                n_right = end - p
                if n_left < min_samples_leaf or n_right < min_samples_leaf:
                    continue

                criterion.update(p)

                if criterion.weighted_n_left < min_weight_leaf or criterion.weighted_n_right < min_weight_leaf:
                    continue

                current_proxy_improvement = criterion.proxy_impurity_improvement()

                if current_proxy_improvement > best_proxy_improvement:
                    best_proxy_improvement = current_proxy_improvement
                    # (the sum of halves, in double, as scikit-learn's)
                    best_threshold = feature_values[p_prev] / 2.0 + feature_values[p] / 2.0
                    best_missing_go_to_left = n_left > n_right
                    best_feature = current_feature
                    best_pos = p

        best_split.feature = best_feature
        best_split.pos = best_pos
        best_split.threshold = best_threshold
        best_split.missing_go_to_left = best_missing_go_to_left

        if best_pos < end:
            # (partition_samples_final, no missing values)
            column = columns[best_feature]
            partition_start = start
            partition_end = end
            while partition_start < partition_end:
                if column[samples[partition_start]] <= best_threshold:
                    partition_start += 1
                else:
                    partition_end -= 1
                    samples[partition_start], samples[partition_end] = samples[partition_end], samples[partition_start]

            criterion.reset()
            criterion.update(best_pos)
            best_split.impurity_left, best_split.impurity_right = criterion.children_impurity()
            best_split.improvement = criterion.impurity_improvement(
                impurity, best_split.impurity_left, best_split.impurity_right)

        # (the known constant features keep their order for siblings and children; the newly found ones are kept)
        features[:n_known_constants] = constant_features[:n_known_constants]
        constant_features[n_known_constants:n_known_constants + n_found_constants] = \
            features[n_known_constants:n_known_constants + n_found_constants]

        return best_split, n_total_constants
