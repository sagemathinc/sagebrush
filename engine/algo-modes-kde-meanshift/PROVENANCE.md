# PROVENANCE

## Papers and references read
- D. Comaniciu, P. Meer, "Mean Shift: A Robust Approach Toward Feature Space Analysis", IEEE Trans. PAMI 24 (2002) 603-619, sections 2.1-2.3: kernels (7)-(10), gradient and shadow (12)-(19), Theorem 1. The short proof of growth and finite termination in SPEC.md is ours.
- R. R. Curtin, W. B. March, P. Ram, D. V. Anderson, A. G. Gray, C. L. Isbell, "Tree-Independent Dual-Tree Algorithms", ICML 2013, arXiv:1304.4327, section 8, Algorithms 9 and 10: node bounds K(dmin) - K(dmax), tolerance per point. Our rule (*) and its proof are our own.
- P. Blanchard, D. J. Higham, N. J. Higham, "Accurately computing the log-sum-exp and softmax functions", arXiv:1909.03469, Algorithm 4.1 and section 3: the shift, and the style of the error accounting.
- M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", hal-01351529v3, sections 2-3: additions of double-double numbers (`two_sum`, `Dd`), written with the slower TwoSum throughout.
- NIST Digital Library of Mathematical Functions, https://dlmf.nist.gov, 8.7.1 (series used in `radius`), 5.19 (volume of the ball).
- MathWorks, documentation of `mvksdensity`, https://www.mathworks.com/help/stats/mvksdensity.html: only a search engine's summary was seen (the site refused the request): product kernel, one bandwidth per coordinate. Used in MERGE.md only.
- A. G. Gray, A. W. Moore, "Nonparametric Density Estimation: Toward Computational Tractability", SDM 2003, 203-211: **not read** (the publisher's page refused access). SPEC.md names it only as the origin that Curtin et al. give.

## Permissively licensed code
scikit-learn 1.9.1, BSD 3-Clause, licence in LICENSE-SKLEARN.txt (the BSD text of the project; the notices for libraries bundled in its binary wheel are left out, we use none of them).
- `mean_shift`, `thin`, `label` in src/meanshift.rs: adapted from sklearn/cluster/_mean_shift.py, 1.9.1 (`_mean_shift_single_seed`, `MeanShift.fit`): the rounds, the stopping rule, the order of the modes. The windows, sums and labels are computed differently.
- `estimate_bandwidth`, `bin_seeds`: definitions adapted from the same file; the algorithms are ours.
- `scott`, `silverman`, `Kde::sample`: adapted from sklearn/neighbors/_kde.py, 1.9.1.
- sklearn/neighbors/_binary_tree.pxi.tp, 1.9.1: read, not adapted, in part (kernels, constants, `_kde_single_breadthfirst`): the definitions of the kernels, and the error in the cosine constant.

## Constants
The two parts of ln 2: check/constants.py. The numbers in tests/fixed/mod.rs: check/fixed.py. The rest are factorials, powers of two and constants of Rust's std.

## Black boxes asked (check/compare.py, check/timing.py)
scikit-learn 1.9.1 KernelDensity, MeanShift, estimate_bandwidth, get_bin_seeds; SciPy 1.18.1 gaussian_kde, quad, kstest; mpmath for high precision.
No GPL or LGPL program was run or read. No engine crate is used.
