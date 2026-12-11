"""The regression criteria, from scikit-learn 1.9.1's sklearn/tree/_criterion.pyx (RegressionCriterion, MSE, MAE
and Poisson) and sklearn/tree/_utils.pyx (WeightedFenwickTree, log). Each sum runs over the node's samples in the
order scikit-learn's does, so that impurities, values and the proxies that pick a split have its bits."""

from math import copysign, inf, isnan, log as _math_ln, nan

from ._sk_splitter import simultaneous_sort

# (Poisson's tolerance, 10 * np.finfo('double').eps)
EPSILON = 10 * 2.220446049250313e-16

def _div(a, b):
    """a / b with IEEE semantics, as C's: a zero divisor (possible with negative sample weights) gives an infinity or
    NaN, not ZeroDivisionError."""
    try:
        return a / b
    except ZeroDivisionError:
        if a != a or a == 0:
            return nan
        return copysign(inf, a) * copysign(1.0, b)


def _ln(x):
    """C's log: -inf at zero, NaN below, not ValueError."""
    try:
        return _math_ln(x)
    except ValueError:
        return -inf if x == 0 else nan


_LN2 = _ln(2.0)


def _log2(x):
    """_utils.pyx's log: ln(x) / ln(2)."""
    return _ln(x) / _LN2


def _xlogy(x, y):
    """scipy.special's xlogy for doubles."""
    if x == 0 and not isnan(y):
        return 0.0
    return x * _ln(y)


class Criterion:
    """Interface for impurity criteria."""

    def proxy_impurity_improvement(self):
        impurity_left, impurity_right = self.children_impurity()
        return - self.weighted_n_right * impurity_right - self.weighted_n_left * impurity_left

    def impurity_improvement(self, impurity_parent, impurity_left, impurity_right):
        return (_div(self.weighted_n_node_samples, self.weighted_n_samples) *
                (impurity_parent - (_div(self.weighted_n_right, self.weighted_n_node_samples) * impurity_right)
                 - (_div(self.weighted_n_left, self.weighted_n_node_samples) * impurity_left)))


class RegressionCriterion(Criterion):
    """Abstract regression criterion: running weighted sums of y on each side of the split."""

    def __init__(self, n_outputs, n_samples):
        self.start = 0
        self.pos = 0
        self.end = 0
        self.n_outputs = n_outputs
        self.n_samples = n_samples
        self.n_node_samples = 0
        self.weighted_n_node_samples = 0.0
        self.weighted_n_left = 0.0
        self.weighted_n_right = 0.0
        self.sq_sum_total = 0.0
        self.sum_total = [0.0] * n_outputs
        self.sum_left = [0.0] * n_outputs
        self.sum_right = [0.0] * n_outputs

    def init(self, y, sample_weight, weighted_n_samples, sample_indices, start, end):
        self.y = y
        self.sample_weight = sample_weight
        self.sample_indices = sample_indices
        self.start = start
        self.end = end
        self.n_node_samples = end - start
        self.weighted_n_samples = weighted_n_samples
        weighted_n_node_samples = 0.0
        n_outputs = self.n_outputs
        w = 1.0
        sq_sum_total = 0.0
        sum_total = [0.0] * n_outputs
        for p in range(start, end):
            i = sample_indices[p]
            if sample_weight is not None:
                w = sample_weight[i]
            yi = y[i]
            for k in range(n_outputs):
                y_ik = yi[k]
                w_y_ik = w * y_ik
                sum_total[k] += w_y_ik
                sq_sum_total += w_y_ik * y_ik
            weighted_n_node_samples += w
        self.sq_sum_total = sq_sum_total
        self.sum_total = sum_total
        self.weighted_n_node_samples = weighted_n_node_samples
        self.reset()

    def reset(self):
        self.pos = self.start
        self.sum_left = [0.0] * self.n_outputs
        self.sum_right = list(self.sum_total)
        self.weighted_n_left = 0.0
        self.weighted_n_right = self.weighted_n_node_samples

    def reverse_reset(self):
        self.pos = self.end
        self.sum_right = [0.0] * self.n_outputs
        self.sum_left = list(self.sum_total)
        self.weighted_n_right = 0.0
        self.weighted_n_left = self.weighted_n_node_samples

    def update(self, new_pos):
        """Move sample_indices[pos:new_pos] to the left child, from whichever end is shorter."""
        pos = self.pos
        end = self.end
        sample_indices = self.sample_indices
        sample_weight = self.sample_weight
        y = self.y
        n_outputs = self.n_outputs
        w = 1.0
        if (new_pos - pos) <= (end - new_pos):
            sum_left = self.sum_left
            weighted_n_left = self.weighted_n_left
            if n_outputs == 1:
                s = sum_left[0]
                for p in range(pos, new_pos):
                    i = sample_indices[p]
                    if sample_weight is not None:
                        w = sample_weight[i]
                    s += w * y[i][0]
                    weighted_n_left += w
                sum_left[0] = s
            else:
                for p in range(pos, new_pos):
                    i = sample_indices[p]
                    if sample_weight is not None:
                        w = sample_weight[i]
                    yi = y[i]
                    for k in range(n_outputs):
                        sum_left[k] += w * yi[k]
                    weighted_n_left += w
        else:
            self.reverse_reset()
            sum_left = self.sum_left
            weighted_n_left = self.weighted_n_left
            for p in range(end - 1, new_pos - 1, -1):
                i = sample_indices[p]
                if sample_weight is not None:
                    w = sample_weight[i]
                yi = y[i]
                for k in range(n_outputs):
                    sum_left[k] -= w * yi[k]
                weighted_n_left -= w
        self.weighted_n_left = weighted_n_left
        self.weighted_n_right = self.weighted_n_node_samples - weighted_n_left
        sum_total = self.sum_total
        self.sum_right = [sum_total[k] - sum_left[k] for k in range(n_outputs)]
        self.pos = new_pos

    def node_value(self):
        return [_div(s, self.weighted_n_node_samples) for s in self.sum_total]


class MSE(RegressionCriterion):
    """Mean squared error impurity criterion."""

    def node_impurity(self):
        impurity = _div(self.sq_sum_total, self.weighted_n_node_samples)
        for k in range(self.n_outputs):
            t = _div(self.sum_total[k], self.weighted_n_node_samples)
            impurity -= t * t
        return impurity / self.n_outputs

    def proxy_impurity_improvement(self):
        proxy_impurity_left = 0.0
        proxy_impurity_right = 0.0
        sum_left = self.sum_left
        sum_right = self.sum_right
        for k in range(self.n_outputs):
            proxy_impurity_left += sum_left[k] * sum_left[k]
            proxy_impurity_right += sum_right[k] * sum_right[k]
        try:
            return proxy_impurity_left / self.weighted_n_left + proxy_impurity_right / self.weighted_n_right
        except ZeroDivisionError:
            return _div(proxy_impurity_left, self.weighted_n_left) + _div(proxy_impurity_right, self.weighted_n_right)

    def children_impurity(self):
        sample_weight = self.sample_weight
        sample_indices = self.sample_indices
        y = self.y
        n_outputs = self.n_outputs
        sq_sum_left = 0.0
        w = 1.0
        for p in range(self.start, self.pos):
            i = sample_indices[p]
            if sample_weight is not None:
                w = sample_weight[i]
            yi = y[i]
            for k in range(n_outputs):
                y_ik = yi[k]
                sq_sum_left += w * y_ik * y_ik
        sq_sum_right = self.sq_sum_total - sq_sum_left
        impurity_left = _div(sq_sum_left, self.weighted_n_left)
        impurity_right = _div(sq_sum_right, self.weighted_n_right)
        for k in range(n_outputs):
            t = _div(self.sum_left[k], self.weighted_n_left)
            impurity_left -= t * t
            t = _div(self.sum_right[k], self.weighted_n_right)
            impurity_right -= t * t
        return impurity_left / n_outputs, impurity_right / n_outputs


class Poisson(RegressionCriterion):
    """Half Poisson deviance as impurity criterion."""

    def node_impurity(self):
        return self.poisson_loss(self.start, self.end, self.sum_total, self.weighted_n_node_samples)

    def proxy_impurity_improvement(self):
        proxy_impurity_left = 0.0
        proxy_impurity_right = 0.0
        sum_left = self.sum_left
        sum_right = self.sum_right
        for k in range(self.n_outputs):
            if sum_left[k] <= EPSILON or sum_right[k] <= EPSILON:
                # (Poisson loss forbids non-positive predictions)
                return -inf
            y_mean_left = _div(sum_left[k], self.weighted_n_left)
            y_mean_right = _div(sum_right[k], self.weighted_n_right)
            proxy_impurity_left -= sum_left[k] * _log2(y_mean_left)
            proxy_impurity_right -= sum_right[k] * _log2(y_mean_right)
        return - proxy_impurity_left - proxy_impurity_right

    def children_impurity(self):
        return (self.poisson_loss(self.start, self.pos, self.sum_left, self.weighted_n_left),
                self.poisson_loss(self.pos, self.end, self.sum_right, self.weighted_n_right))

    def poisson_loss(self, start, end, y_sum, weight_sum):
        y = self.y
        sample_weight = self.sample_weight
        sample_indices = self.sample_indices
        poisson_loss = 0.0
        w = 1.0
        n_outputs = self.n_outputs
        for k in range(n_outputs):
            if y_sum[k] <= EPSILON:
                return inf
            y_mean = _div(y_sum[k], weight_sum)
            for p in range(start, end):
                i = sample_indices[p]
                if sample_weight is not None:
                    w = sample_weight[i]
                y_ik = y[i][k]
                poisson_loss += w * _xlogy(y_ik, _div(y_ik, y_mean))
        return _div(poisson_loss, weight_sum * n_outputs)


class WeightedFenwickTree:
    """Fenwick tree of the prefix sums of weights and of weight * y (scikit-learn's, 1-based)."""

    def __init__(self, capacity):
        self.tree_w = [0.0] * (capacity + 1)
        self.tree_wy = [0.0] * (capacity + 1)
        self.size = 0
        self.max_pow2 = 0
        self.total_w = 0.0
        self.total_wy = 0.0

    def reset(self, size):
        self.size = size
        tree_w = self.tree_w
        tree_wy = self.tree_wy
        for j in range(size + 1):
            tree_w[j] = 0.0
            tree_wy[j] = 0.0
        self.total_w = 0.0
        self.total_wy = 0.0
        p = 1
        while p <= size:
            p <<= 1
        self.max_pow2 = p >> 1

    def add(self, idx, y_value, weight):
        weighted_y = weight * y_value
        fenwick_idx = idx + 1
        size = self.size
        tree_w = self.tree_w
        tree_wy = self.tree_wy
        while fenwick_idx <= size:
            tree_w[fenwick_idx] += weight
            tree_wy[fenwick_idx] += weighted_y
            fenwick_idx += fenwick_idx & -fenwick_idx
        self.total_w += weight
        self.total_wy += weighted_y

    def search(self, target_weight):
        """(index, cumulative weight, cumulative weighted y, previous index), as scikit-learn's search."""
        tree_w = self.tree_w
        tree_wy = self.tree_wy
        size = self.size
        current_idx = 0
        cumul_weight = 0.0
        cumul_weighted_y = 0.0
        search_bit = self.max_pow2
        equal_target = 0.0
        equal_bit = 0

        while search_bit != 0:
            next_idx = current_idx + search_bit
            if next_idx <= size:
                node_weight = tree_w[next_idx]
                if target_weight == node_weight:
                    equal_target = target_weight
                    equal_bit = search_bit
                    break
                elif target_weight > node_weight:
                    target_weight -= node_weight
                    current_idx = next_idx
                    cumul_weight += node_weight
                    cumul_weighted_y += tree_wy[next_idx]
            search_bit >>= 1

        if search_bit == 0:
            return current_idx, cumul_weight, cumul_weighted_y, current_idx

        prev_idx = current_idx
        while search_bit != 0:
            next_idx = prev_idx + search_bit
            if next_idx <= size:
                node_weight = tree_w[next_idx]
                if target_weight > node_weight:
                    target_weight -= node_weight
                    prev_idx = next_idx
            search_bit >>= 1

        search_bit = equal_bit
        target_weight = equal_target
        while search_bit != 0:
            next_idx = current_idx + search_bit
            if next_idx <= size:
                node_weight = tree_w[next_idx]
                if target_weight >= node_weight:
                    target_weight -= node_weight
                    current_idx = next_idx
                    cumul_weight += node_weight
                    cumul_weighted_y += tree_wy[next_idx]
            search_bit >>= 1

        return current_idx, cumul_weight, cumul_weighted_y, prev_idx


def _mae_defined(v):
    """v, a precomputed median or absolute error, refusing one scikit-learn computes past the end of its arrays."""
    if v is None:
        raise NotImplementedError("criterion='absolute_error' with sample weights of both signs whose total leaves "
                                  "no weighted median: scikit-learn's result there is undefined (it reads past its "
                                  "arrays); not supported by Sagebrush's sklearn")
    return v


def _precompute_absolute_errors(sorted_y, ranks, sample_weight, sample_indices, tree, start, end, abs_errors, medians):
    """The absolute errors and weighted medians of each prefix (start < end) or suffix (start > end)."""
    if start < end:
        step = 1
        n = end - start
    else:
        n = start - end
        step = -1
    tree.reset(n)
    w = 1.0
    p = start
    for _ in range(n):
        i = sample_indices[p]
        if sample_weight is not None:
            w = sample_weight[i]
        rank = ranks[p]
        tree.add(rank, sorted_y[rank], w)
        half_weight = 0.5 * tree.total_w
        median_rank, w_left, wy_left, median_prev_rank = tree.search(half_weight)
        if (median_rank >= len(sorted_y) or median_prev_rank >= len(sorted_y) or sorted_y[median_rank] is None
                or sorted_y[median_prev_rank] is None):
            # (signed weights whose running total leaves no median among the node's values: scikit-learn then reads
            # sorted_y past them, which is defined only where an earlier, larger node wrote it (None: never written,
            # np.empty's memory, or past the array), so this position's median and absolute error are undefined;
            # they are marked, and only a read of them refuses (a candidate split that min_weight_leaf skips never
            # reads them))
            medians[p] = None
            abs_errors[p] = None
            p += step
            continue
        if median_rank != median_prev_rank:
            median = (sorted_y[median_prev_rank] + sorted_y[median_rank]) / 2
        else:
            median = sorted_y[median_rank]
        w_right = tree.total_w - w_left
        wy_right = tree.total_wy - wy_left
        medians[p] = median
        if abs_errors[p] is not None:
            # (None: an earlier output's error here is undefined, and the outputs' errors add up)
            abs_errors[p] += (wy_right - median * w_right) + (median * w_left - wy_left)
        p += step


class MAE(Criterion):
    """Mean absolute error impurity criterion: weighted medians and absolute errors precomputed for every split
    position at each reset, with a WeightedFenwickTree."""

    def __init__(self, n_outputs, n_samples):
        self.start = 0
        self.pos = 0
        self.end = 0
        self.n_outputs = n_outputs
        self.n_samples = n_samples
        self.n_node_samples = 0
        self.weighted_n_node_samples = 0.0
        self.weighted_n_left = 0.0
        self.weighted_n_right = 0.0
        self.node_medians = [0.0] * n_outputs
        self.left_abs_errors = [0.0] * n_samples
        self.right_abs_errors = [0.0] * n_samples
        self.left_medians = [0.0] * n_samples
        self.right_medians = [0.0] * n_samples
        self.ranks = [0] * n_samples
        self.prefix_sum_tree = WeightedFenwickTree(n_samples)
        # (None: never written; scikit-learn allocates it with np.empty)
        self.sorted_y = [None] * n_samples
        self.sorted_indices = [0] * n_samples

    def init(self, y, sample_weight, weighted_n_samples, sample_indices, start, end):
        self.y = y
        self.sample_weight = sample_weight
        self.sample_indices = sample_indices
        self.start = start
        self.end = end
        self.n_node_samples = end - start
        self.weighted_n_samples = weighted_n_samples
        weighted_n_node_samples = 0.0
        w = 1.0
        for p in range(start, end):
            i = sample_indices[p]
            if sample_weight is not None:
                w = sample_weight[i]
            weighted_n_node_samples += w
        self.weighted_n_node_samples = weighted_n_node_samples
        self.reset()

    def reset(self):
        self.weighted_n_left = 0.0
        self.weighted_n_right = self.weighted_n_node_samples
        self.pos = self.start
        start = self.start
        end = self.end
        n = self.n_node_samples
        left_abs_errors = self.left_abs_errors
        right_abs_errors = self.right_abs_errors
        for p in range(start, end):
            left_abs_errors[p] = 0.0
            right_abs_errors[p] = 0.0
        sample_indices = self.sample_indices
        sorted_y = self.sorted_y
        sorted_indices = self.sorted_indices
        ranks = self.ranks
        y = self.y
        for k in range(self.n_outputs):
            # (compute_ranks: the node's y sorted in place, each position's rank)
            for p in range(start, end):
                sorted_y[p - start] = y[sample_indices[p]][k]
            for j in range(n):
                sorted_indices[j] = j
            simultaneous_sort(sorted_y, sorted_indices, 0, n)
            for j in range(n):
                ranks[start + sorted_indices[j]] = j

            _precompute_absolute_errors(sorted_y, ranks, self.sample_weight, sample_indices, self.prefix_sum_tree,
                                        start, end, left_abs_errors, self.left_medians)
            _precompute_absolute_errors(sorted_y, ranks, self.sample_weight, sample_indices, self.prefix_sum_tree,
                                        end - 1, start - 1, right_abs_errors, self.right_medians)
            self.node_medians[k] = _mae_defined(self.right_medians[start])

    def update(self, new_pos):
        sample_indices = self.sample_indices
        sample_weight = self.sample_weight
        weighted_n_left = self.weighted_n_left
        w = 1.0
        for p in range(self.pos, new_pos):
            i = sample_indices[p]
            if sample_weight is not None:
                w = sample_weight[i]
            weighted_n_left += w
        self.weighted_n_left = weighted_n_left
        self.weighted_n_right = self.weighted_n_node_samples - weighted_n_left
        self.pos = new_pos

    def node_value(self):
        return list(self.node_medians)

    def node_impurity(self):
        # (index 0, as scikit-learn's: only the root, whose start is 0, reads it)
        return _div(_mae_defined(self.right_abs_errors[0]), self.weighted_n_node_samples * self.n_outputs)

    def children_impurity(self):
        impurity_left = 0.0
        impurity_right = 0.0
        # (an undefined error is read only where that side's weight is 0 (a negative one is skipped by min_weight_leaf
        # first): scikit-learn divides it by that 0, and its proxy multiplies by 0 again, so the candidate's proxy is
        # NaN, never chosen, whatever was read; NaN stands for it here)
        if self.pos > self.start:
            v = self.left_abs_errors[self.pos - 1]
            if v is None and self.weighted_n_left == 0:
                impurity_left = nan
            else:
                impurity_left += _mae_defined(v)
        if self.pos < self.end:
            v = self.right_abs_errors[self.pos]
            if v is None and self.weighted_n_right == 0:
                impurity_right = nan
            else:
                impurity_right += _mae_defined(v)
        return (_div(impurity_left, self.weighted_n_left * self.n_outputs),
                _div(impurity_right, self.weighted_n_right * self.n_outputs))
