# Sources

- A. P. Dempster, N. M. Laird, D. B. Rubin, Maximum Likelihood from Incomplete Data via the EM Algorithm, JRSS B 39 (1977) 1-22,
  https://web.mit.edu/6.435/www/Dempster77.pdf. Read: section 3, Theorem 1 with (3.5)-(3.10) (the likelihood does not decrease when Q does not), section 4.3 (finite mixtures:
  the E-step estimates the indicators, the M-step weights the complete-data problem with them).
- C. M. Bishop, Pattern Recognition and Machine Learning, Springer 2006, https://www.microsoft.com/en-us/research/people/cmbishop/prml-book/ (free PDF). Read: 9.2.1 (singularities,
  (9.15)) and 9.2.2, pp. 435-439: (9.16)-(9.25), responsibilities, means, covariances, weights, the stopping rule.
- T. F. Chan, G. H. Golub, R. J. LeVeque, Updating Formulae and a Pairwise Algorithm for Computing Sample Variances, Stanford STAN-CS-79-773, 1979 (archived copy of the report).
  Read: section 1, the corrected two-pass formula (1.4) and its error bound.
- T. Ogita, S. M. Rump, S. Oishi, Accurate Sum and Dot Product, SIAM J. Sci. Comput. 26(6) (2005) 1955-1988, https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf.
  Read: section 4 up to (4.2), with Algorithm 4.1 and the paragraph after it, and Proposition 4.5 (error bound). `Sum` in `src/linalg.rs` is the sum described there as Neumaier's
  Algorithm IV: the larger of the two numbers comes first in the error term, the errors are added up in a second number, which is added at the end. The paper calls it mathematically
  identical to its Algorithm 4.1. Neumaier's own paper was not opened. Test: `compensated_sum`.
- scikit-learn 1.9.1 (BSD-3-Clause), sklearn/mixture/_base.py and _gaussian_mixture.py: read for the conventions (mass floor, order of the loop, which bound is reported, shapes, parameter
  count, checks of the start). No code was copied; the differences are listed in SPEC.md. One function follows its steps:
  `from_precisions` in `src/linalg.rs` (matrix kinds) is adapted from `_compute_precision_cholesky_from_precisions` in sklearn/mixture/_gaussian_mixture.py, 1.9.1: reverse the rows and columns of the precision,
  take the lower Cholesky factor, reverse again. Symmetry check, errors, and the covariance from the same factor are own work. Licence: LICENSE-SCIKIT-LEARN.txt.

- The Python side, lib/_packs/mixtures_gmm_em.py: the starts and the order of their draws, the checks of given parameters with their messages, the choice among several starts and
  the printed progress are adapted from the same two files; the draws of k-means and k-means++ follow sklearn/cluster/_kmeans.py, 1.9.1. The same licence.

Own work: the maximization proof for the four covariance kinds and the penalized likelihood for Tied (SPEC.md), the rules for numerically singular covariances, the error statements.
The random generator in the tests is splitmix64, written from its public description. The one constant, ln(2 pi), is 1.8378770664093454836 (mpmath).

# Black boxes
- scikit-learn 1.9.1 GaussianMixture on numpy 2.5.1, scipy 1.18.1: iterations, bounds, parameters, scores, labels.
- mpmath 1.4.1 and Python's fractions: exact M-step and ln p with 50 digits; whole fits with 50 digits for `tests/fixed/values.rs` (`tools/fixed.py`, mpmath 1.3.0).

The double-double type `D` in `check/src/lib.rs` (sum, product, quotient): written from memory; no paper or code for these steps was opened, and it was not compared with any text. Checker only: it never ships with the crate.
