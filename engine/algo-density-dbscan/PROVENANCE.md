# Sources

- M. Ester, H.-P. Kriegel, J. Sander, X. Xu, A Density-Based Algorithm for Discovering Clusters in Large Spatial Databases with Noise, KDD-96, 226-231
  (https://cdn.aaai.org/KDD/1996/KDD96-037.pdf, read). Section 3: definition 1 (closed Eps-neighbourhood), 2 (core point condition), 5 (cluster), 6 (noise),
  Lemmas 1 and 2 (a cluster is what is density-reachable from any of its core points). Section 4.1: the scan, and that a border point of two clusters goes to the one found first.
- E. Schubert, J. Sander, M. Ester, H.-P. Kriegel, X. Xu, DBSCAN Revisited, Revisited, ACM TODS 42(3), article 19, 2017, doi:10.1145/3068335 (read in a course copy at
  khoury.northeastern.edu). Section 2.1 (model), 2.2 with Algorithm 1 (sequential) and Algorithm 2 (abstract), section 3 (the lower bound for d >= 3 of Gan and Tao, quoted from here;
  their paper was not read).
- scikit-learn 1.9.1, BSD-3-Clause: `sklearn/cluster/_dbscan.py` and `_dbscan_inner.pyx`: read, not adapted. Taken from them: how the labels are numbered, how weights are summed, which metrics there are. No code was copied.
  Everything SPEC.md says about its results was run. `lib/_packs/density_dbscan.py` has the parameter rules and messages of that function, and distances by scikit-learn's formulas as its runs show them.
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988 (https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf, the authors' copy, section 3 read). `src/exact.rs`:
  `two_sum` is Algorithm 3.1 (TwoSum, by Knuth), `split` Algorithm 3.2 (Split, by Dekker), `square` Algorithm 3.3 (TwoProduct, by Veltkamp) with both factors equal, so that one split serves for both.
  The steps and their order are the paper's; Theorem 3.4 says that the sum is always exact and the product when nothing underflows (`square` states why nothing does).
  History: in the first version (Dec 22) these steps had been written without a text. On Dec 23 they were compared with the paper. `two_sum` and the splitting were the same step by step. `square` added the four partial products in another order,
  `((a1 a1 - x) + 2 a1 a2) + a2 a2`; it was rewritten in the order of Algorithm 3.3. They only decide a comparison when they report no error (and for eps^2), and are tested against the integer arithmetic beside them.
- The grid, the k-d tree, the monotone box bounds and the exact accumulator are the author's own; the proofs are in SPEC.md. Random numbers in the tests: SplitMix64, a public-domain generator.
- Fixed numbers in `tests/fixed.rs`: `published_example` is the example in the documentation of `sklearn.cluster.DBSCAN` 1.9.1. The strings come from a Python program, which works from the definitions
  in rational numbers (real exponents in 50 digits with mpmath) and, where no tie depends on rounding, compares with scikit-learn 1.9.1 too. The errors of squares in `src/exact.rs` are from Python's fractions.

No tables of constants. No GPL source was opened.
- MATLAB: only the documentation page of `dbscan` (R2026b, https://www.mathworks.com/help/stats/dbscan.html). MATLAB was not run.
