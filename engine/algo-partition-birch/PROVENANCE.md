# Provenance

## Papers
- T. Zhang, R. Ramakrishnan, M. Livny: *BIRCH: An Efficient Data Clustering Method for Very
  Large Databases*, SIGMOD 1996, 103–114, doi:10.1145/233269.233324. Read as the PDF that
  scikit-learn's documentation links to (www.cs.sfu.ca, zhang96.pdf); its text layer is
  imperfect and the displayed formulas are damaged, so formulas come from the next paper.
  Used: section 3 (radius, diameter), 4.2 (insertion, splits, refinement, copies in different
  entries), 5.1.1 (rebuild), 5.1.2 (threshold heuristic; described, not used).
- A. Lang, E. Schubert: *BETULA: Numerically Stable CF-Trees for BIRCH Clustering*, SISAP
  2020, arXiv:2006.12881, read in the ar5iv HTML version. Used: 3.1–3.6 (features, tree,
  equations 1–4, 10, 25, cancellation).
- D. Müllner: *Modern hierarchical, agglomerative clustering algorithms*, 2011,
  arXiv:1109.2378 (ar5iv HTML), section 3.2. It shows that reducibility alone is **not** enough for
  the nearest-neighbour chain (counterexample to a claim it quotes from Murtagh). Theorem 1
  also needs that the distance of `I∪J` and `K∪L` does not depend on which pair is merged first;
  Proposition 2 shows that Ward meets both. `src/ward.rs` was written first and this section consulted
  afterwards; it stores centres instead of a distance matrix.
- J. R. Shewchuk: *Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric
  Predicates*, Discrete & Computational Geometry 18 (1997) 305–363, author's PDF (CMU-CS-96-140R),
  section 2: Theorem 6 (Fast-Two-Sum) and Theorem 7 (Two-Sum), used in `add_low`
  (`src/cf.rs`). Only the paper was used, not the program that goes with it.

## Permissively licensed source
scikit-learn 1.9.1, `sklearn/cluster/_birch.py`, BSD-3-Clause, licence text in
`LICENSE-SCIKIT-LEARN.txt` (the BSD text of the file in the wheel; its second part, on the
`libgomp` library bundled there, is left out, because the pack contains nothing of it). Our functions that follow it:
- `src/tree.rs`, `Tree::insert_cf`: adapted from `_birch.py`, 1.9.1 (`insert_cf_subcluster`,
  `_fit`), rewritten with an explicit path instead of recursion.
- `src/tree.rs`, `Tree::split_node`: adapted from `_birch.py`, 1.9.1 (`_split_node`).
- `src/cf.rs`, the `Classic` branches of `point`, `merged_sq_radius`, `merge`, `merge_all`,
  `radius`: adapted from `_birch.py`, 1.9.1 (`_CFSubcluster`).

- `lib/_packs/partition_birch.py`, `_cut`: adapted from `sklearn/cluster/_agglomerative.py`, 1.9.1 (`_hc_cut`), the
  numbering of the final clusters.

No other scikit-learn file was opened. How its `euclidean_distances` rounds is inferred from
its documented formula and from running it (`check/compare_sklearn.py`).

## Black boxes run
scikit-learn 1.9.1 `Birch` and `euclidean_distances`: trees, centres, labels, timings.
Its leaf centroids, radii and labels for 45 points are fixed numbers in
`tests/fixed_values/mod.rs` (tables `SKLEARN_*`).
SciPy 1.18.1 `linkage`, `fcluster` and scikit-learn `AgglomerativeClustering`: Ward partitions of 22
means, equal to ours for 2, 3 and 5 classes (MERGE.md).

## Our own
The low part of the mean and the step from the heavier side, the memory count, the next-threshold
rule, the ids and their forwarding, the checks and all test data (generated). The other tables of `tests/fixed_values/mod.rs` are
computed by `check/fixed_values.py`, in rational arithmetic or by the second program of the check.
No tables of constants. The test data generator (tests, `examples/scale.rs`) is splitmix64; its
three constants agree with S. Vigna's public domain `splitmix64.c` (prng.di.unimi.it).

No GPL or LGPL source was read, and R was not used.
