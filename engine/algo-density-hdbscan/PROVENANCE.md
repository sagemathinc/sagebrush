# Sources

- L. McInnes, J. Healy, Accelerated Hierarchical Density Clustering, 2017, https://arxiv.org/abs/1705.07321 (sections 2.1 and 2.2 read). 2.1: pruning with a minimum cluster size, the value at which a point leaves
  a cluster, excess of mass, the persistence score and the choice of disjoint clusters. 2.2: DBSCAN*, core distance, mutual reachability distance, single linkage, lambda = 1/eps.
- C. Malzer, M. Baum, A Hybrid Approach To Hierarchical Density-based Cluster Selection, 2019, https://arxiv.org/abs/1911.02282 (sections III and IV read). III-C: the optimization problem (2) and its bottom-up
  solution; IV-B, definitions 1 and 2, and Algorithm 1: selection with an epsilon.
- R. J. G. B. Campello, D. Moulavi, J. Sander, Density-Based Clustering Based on Hierarchical Density Estimates, PAKDD 2013, LNCS 7819, 160-172, doi:10.1007/978-3-642-37456-2_14: the origin of the method.
  **Its text could not be opened (only the abstract);** the definitions are taken from the two papers above, which restate them.
- scikit-learn 1.9.1, BSD-3-Clause: `sklearn/cluster/_hdbscan/_linkage.pyx`, `_tree.pyx`, `_reachability.pyx`, `hdbscan.py` were read, for the conventions that `ScikitLearn` follows (order of edges and children, numbering, the rules
  for the root, epsilon and special rows). Its results were compared with `tools/compare.py`. No text was copied, but these functions follow its steps and count as adapted (licence: LICENSE-SCIKIT-LEARN.txt):
  - `hierarchy::build`, branch `ScikitLearn`: adapted from `make_single_linkage` in `_linkage.pyx`, scikit-learn 1.9.1; the previously added point as the tree end (`Path::Brute`) from `mst_from_mutual_reachability` in the same file.
  - `condense::condense`: the walk and its cases adapted from `_condense_tree` in `_tree.pyx`, 1.9.1; here for any number of children.
  - `select::clusters`: adapted from `_compute_stability` and `max_lambdas` in `_tree.pyx`, 1.9.1; the summation of equal lambdas in `Merged` is the author's own.
  - `select::select`: the size of the root, the epsilon rules and the labels adapted from `_get_clusters`, `epsilon_search`, `traverse_upwards` and `_do_labelling` in `_tree.pyx`, 1.9.1; the memberships from `get_probabilities` there.
  - `prim::spanning_tree`: the order in which edges are found is that of `mst_from_data_matrix` in `_linkage.pyx`, 1.9.1; the algorithm is Prim's, over places that are swapped, which is not in that file.
  `_reachability.pyx` and `hdbscan.py` were read, not adapted; taken from them: which core distances alpha divides, and the marks of special rows.
  - `lib/_packs/density_hdbscan.py`, the Python side: the checks, their messages, the marks of special rows and the cluster centres
    adapted from `HDBSCAN` in `hdbscan.py`, 1.9.1; `dbscan_clustering` from `labelling_at_cut` and `TreeUnionFind` in `_tree.pyx`.
- Prim's, Kruskal's and Boruvka's algorithms are standard; the proofs needed for equal weights are given in SPEC.md, so no source is relied on for them.
- The k-d tree, the scaled distances and the merged hierarchy were written for these packs; no other source is recorded for them. `src/util.rs` is shared with the pack al.l-dbscan, by the same author. Random numbers in the tests: SplitMix64, a public-domain generator.

- The fixed numbers of `tests/fixed_values/mod.rs` are calculated by `check/fixed.py` with mpmath (50 digits) from the definitions in SPEC.md; none is copied from a publication.

No tables of constants. No GPL source was opened; the Python package hdbscan was not read.
