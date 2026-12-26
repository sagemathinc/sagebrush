# Provenance

## Papers
- D. Muellner, Modern hierarchical, agglomerative clustering algorithms, 2011, https://arxiv.org/abs/1109.2378. Sections 2.2 and
  2.3 (stepwise dendrograms, node labels), 2.4 (primitive algorithm; figure 2: update formulas), 3.1 and figure 3 (generic
  algorithm), 3.2 and figures 4, 5 (nearest-neighbour chain, stable sort, union-find), 3.3 and figure 6 (single linkage).
- Z. Bar-Joseph, D. K. Gifford, T. S. Jaakkola, Fast optimal leaf ordering for hierarchical clustering, Bioinformatics 17
  Suppl. 1, 2001, S22-S29, doi:10.1093/bioinformatics/17.suppl_1.S22, https://people.csail.mit.edu/tommi/papers/BarGifJaa-ismb01.pdf.
  The section "Leaf ordering algorithm": the recursion for M(v,u,w) and the backtracking. They maximize similarities, we minimize distances.
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988,
  https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf. Section 1.1, Algorithm 1.1 (FastTwoSum, due to Dekker) with (1.1);
  Algorithm 4.1 and the remark after it; Proposition 4.5.

## The compensated sum (`Sum` in `src/stats.rs`)
Each step takes t = fl(s + x) and adds the error of this addition to `err`: with a the larger and b the smaller of s, x in absolute
value the error is fl(fl(a - t) + b), which is Algorithm 1.1 of Ogita, Rump and Oishi; it is exact for |a| >= |b| and rounding to
nearest (their (1.1)). At the end `err` is added to s. This is their Algorithm 4.1 with FastTwoSum on sorted pairs in place of TwoSum,
which section 4 of the paper calls mathematically identical. So Proposition 4.5 applies: |result - sum| <= u |sum| +
g^2 sum|x_i| with u = 2^-53 and g = (n-1)u/(1-(n-1)u). When the code was first written this paper had not been opened; it was
compared with the paper afterwards.

## Permissive source that was read
SciPy 1.18.1 (BSD-3-Clause, LICENSE-SCIPY.txt), in scipy/cluster. Its order of operations and its tie rules are the contract here, so
these functions follow its steps, rewritten in Rust:
- `chain` in `src/builder.rs`: adapted from _hierarchy.pyx (`nn_chain`), SciPy 1.18.1. Ours: the list of live clusters, polls.
- `generic` in `src/builder.rs`: adapted from _hierarchy.pyx (`fast_linkage`, `find_min_dist`), SciPy 1.18.1. Ours: the same.
- `Heap` in `src/builder.rs`: adapted from _structures.pxi (`Heap`), SciPy 1.18.1.
- `single` and `label` in `src/builder.rs`: adapted from _hierarchy.pyx (`mst_single_linkage`, `label`, `LinkageUnionFind`), SciPy 1.18.1.
  Ours: distances computed from points on demand.
- `update` in `src/builder.rs`: adapted from _hierarchy_distance_update.pxi, SciPy 1.18.1. Ours: the scaling of large and small numbers.
- `label_where` in `src/cut.rs` and `subtree_max` in `src/tree.rs`: adapted from _hierarchy.pyx (`cluster_monocrit`,
  `get_max_dist_for_each_cluster`, `get_max_Rfield_for_each_cluster`), SciPy 1.18.1.
- `inconsistent` and `as_scipy` in `src/stats.rs`: adapted from _hierarchy.pyx (`inconsistent`), SciPy 1.18.1. `centered` is ours.
- `cophenetic` in `src/stats.rs`: the double loop over the members of two children is that of _hierarchy.pyx
  (`cophenetic_distances`), SciPy 1.18.1: adapted.
- `arrange` in `src/order.rs`: _optimal_leaf_ordering.pyx was read, not adapted. Taken from it: work on places in the present leaf
  order, where every cluster is a range. The minimum in two steps and the backtracking are not from it.
scikit-learn 1.9.1 (BSD-3-Clause, LICENSE-SCIKIT-LEARN.txt):
- `cut_last_merges` in `src/cut.rs`: adapted from sklearn/cluster/_agglomerative.py (`_hc_cut`), scikit-learn 1.9.1.
Python (LICENSE-PYTHON.txt):
- `up` and the loop in `cut_last_merges` in `src/cut.rs`: adapted from Lib/heapq.py (`_siftdown`, `_siftup`), CPython 3.14.10, as the
  labels are the places in its heap. It is not known whether the file was open when the code was written; the steps were compared
  with it afterwards and are the same. Changes: written in Rust, the largest id is in front (no negated numbers), and only the steps for a
  push and for replacing the front entry are there.
`Cargo.toml` names these licences too.

## The checker (`engine/algo-linkage-check`)
Written from the definitions. One exception: `verify_cut` for `cut_last_merges` in its `src/lib.rs`: adapted from Lib/heapq.py
(`_siftdown`, `_siftup`), CPython 3.14.10 (LICENSE-PYTHON.txt), as it has to arrange a heap in
the same way. So it is not a second method for the numbering of the labels; that numbering is checked against scikit-learn itself (`tests/scipy.txt`).
`by_rules` repeats the tie rules of SPEC.md on a full matrix.

## Ours
The scaling, `centered`, the threshold in `cut_count`, the O(n^3) bound for the leaf order and the proofs in SPEC.md.

## Black boxes
SciPy 1.18.1 and scikit-learn 1.9.1 on NumPy 2.5.1: results (`tests/scipy.txt`) and times. mpmath: 60-digit arithmetic for the measured errors, and
50-digit arithmetic for `tests/fixed.txt`, from the definitions; Python's heapq (called, not copied) gives the labels of `cut_last_merges` there.
