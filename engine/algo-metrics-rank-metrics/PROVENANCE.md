# Provenance

## Papers opened
- T. Fawcett, An introduction to ROC analysis, Pattern Recognition Letters 27 (2006) 861-874 (https://people.inf.elte.hu/kiss/11dwhdm/roc.pdf): section 5 and Algorithm 1 (one
  point per distinct score), section 7 and Algorithm 2 (area by trapezoids, equal to the probability that a positive outranks a negative).
- F. McSherry, M. Najork, Computing Information Retrieval Performance Measures Efficiently in the Presence of Tied Scores, ECIR 2008, 414-421
  (https://marc.najork.org/papers/ecir2008.pdf): section 2.6, the DCG with ties as mean gain of the tied documents times the sum of their discounts, cut at k. The authors' program was not opened.
- Y. Wang et al., A Theoretical Analysis of NDCG Type Ranking Measures, 2013, arXiv 1304.6480: section 2, Definition 1 (DCG, ideal DCG, NDCG, equations (1), (2)).
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988 (https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf): Algorithms 1.1, 3.1, 3.2, 3.3.
- J.-M. Muller, slides of a talk at CSNC 2023 (https://perso.ens-lyon.fr/jean-michel.muller/CSNC2023.pdf), only for the pages they reproduce from M. Joldes, J.-M. Muller,
  V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM Trans. Math. Softw. 44 (2017), article 15res: Algorithm 6 and Theorem 3.1. The article itself was not opened.

These were opened when this file was written, after the code, and the code was compared with them. Whether the first author of the code had them open while writing isn't recorded.

## Not opened
D. K. McClish, Analyzing a portion of the ROC curve, Medical Decision Making 9 (1989) 190-195. The rescaling of the partial area is the formula in the queue entry; it also stands in
scikit-learn's file below. R's pROC, run as a black box, gives the same numbers.

## Permissively licensed source
scikit-learn 1.9.1 (BSD-3), sklearn/metrics/_ranking.py: parts read (`confusion_matrix_at_thresholds`, `roc_curve`, `det_curve`, `_binary_roc_auc_score`, `_tie_averaged_dcg`) for conventions: the first
point with threshold +inf, NaN for an absent class, where the detection error curve starts and ends. Read, not adapted: the code here sorts the two classes apart, merges them, and
works on integers or double-doubles, with no function following one of theirs step by step.
The test `published` in tests/values.rs takes its inputs and the printed digits from the examples in the documentation of `roc_curve`, `precision_recall_curve`, `det_curve`,
`average_precision_score`, `dcg_score`, `ndcg_score`, `coverage_error`, `label_ranking_loss`, `label_ranking_average_precision_score`, `top_k_accuracy_score` (_ranking.py), `log_loss` and
`brier_score_loss` (_classification.py), same version. The licence is in LICENSE-SCIKIT-LEARN.txt.

## Arithmetic (src/num.rs)
No library for double-double arithmetic was opened for this. The code was written first and compared with the paper afterwards. u = 2^-53.
- `two_sum`: Ogita-Rump-Oishi, Algorithm 3.1 (TwoSum, credited there to Knuth).
- `halves`: Algorithm 3.2 (Split, credited to Dekker). `two_prod`: Algorithm 3.3 (TwoProduct), the exact corrections taken off in another order.
- `Dd::renorm`: Algorithm 1.1 (FastTwoSum, Dekker), which needs the larger number first.
- `Dd::plus`, own derivation. For x = a + a' and a double b: a + b = s + e exactly, and only the sum e + a' is rounded, by at most u(|e| + |a'|) <= u^2 (|s| + |a|). `renorm` may be
  used: if |s| >= |a|/2 the second number is at most 3u|s| or so; if not, b is within a factor 2 of -a, so e = 0, and s is 0 or at least half a unit in the last
  place of a, which |a'| does not exceed.
- `Dd::add`: Algorithm 6 of Joldes, Muller and Popescu (AccurateDWPlusDW), relative error at most 3u^2/(1 - 4u) by their Theorem 3.1.
- `Dd::mul`, own derivation. For x = a + a', y = b + b' with |a'| <= u|a|, |b'| <= u|b|: xy = ab + (ab' + a'b) + a'b'. ab is split exactly. Left out: a'b', at most
  u^2 |ab|. Rounded: the two products (u^2 each), their sum (2u^2) and the sum with the error of ab (3u^2). Together about 8u^2 relative.
- `Dd::div`, own derivation. q = a/b rounded; then a - qb is itself a double (the remainder of a correctly rounded quotient, without underflow), and it is got
  exactly: qb = p + e, a - p is exact because p is within a factor 2 of a, and subtracting e gives that double. So x - qy = (a - qb) + a' - qb', three terms
  of at most u|a| each, summed with an error of at most about 6u^2 |a|, and x/y = q + (x - qy)/y. Dividing by b in place of y and rounding cost 3u^2 each: about 12u^2.
- `ratio`: own; long division bit by bit with a sticky bit.

## Fixed values of the tests
tests/fixed/mod.rs is written by check/fixed.py from the definitions in check/judge.py: fractions, and logarithms with 50 digits (mpmath), rounded once. The crate is not asked.

## Our own
Exact areas in 128-bit integers, summing ties in order of weight, the cancellable radix sort (the textbook byte-by-byte counting sort), and all of check/.

## Black boxes
scikit-learn 1.9.1 and R 4.3.3 with its package pROC 1.19.1: outputs and times only. MATLAB's perfcurve was not available.
What MERGE.md says of `perfcurve` and `rocmetrics` comes from extracts of MathWorks' public documentation in a web search; the pages themselves could not be opened.
