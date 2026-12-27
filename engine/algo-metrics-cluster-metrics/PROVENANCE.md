# Provenance

## Opened and used
- P. J. Rousseeuw, Silhouettes: a graphical aid to the interpretation and validation of cluster analysis, J. Comput. Appl. Math. 20 (1987) 53-65 (opened: the open
  archive copy at https://wis.kuleuven.be/stat/robust/papers/publications-1987/rousseeuw-silhouettes-jcam-sciencedirectopenarchiv.pdf): section 2, pages 55-56,
  a(i), b(i), s(i), and s(i) = 0 for a cluster of one object.
- N. X. Vinh, J. Epps, J. Bailey, Information Theoretic Measures for Clusterings Comparison, JMLR 11 (2010) 2837-2854: section 4.1, equation (2) for the
  expected mutual information, (3) for the adjusted measure.
- A. Rosenberg, J. Hirschberg, V-Measure, EMNLP-CoNLL 2007, 410-420: section 2, equations (1) and (2), V, and the values 1 where an entropy vanishes.
- M. J. Warrens, H. van der Hoef, Understanding partition comparison indices based on counting object pairs, arXiv 1901.01777: equation (25), the adjusted Rand index
  of Hubert and Arabie from the four pair counts; equation (17), the Rand index (a+d)/(a+b+c+d); Table 2, the index of Ochiai and of Fowlkes and Mallows, a/sqrt((a+b)(a+c)).
  Equation (17) and Table 2 were read in the HTML version at https://ar5iv.labs.arxiv.org/html/1901.01777.
- scikit-learn 1.9.1 (BSD-3): sklearn/metrics/cluster/_supervised.py, _unsupervised.py, _expected_mutual_info_fast.pyx, read for conventions in degenerate
  cases and for the definitions of the Calinski-Harabasz and Davies-Bouldin indices. No code was taken over. `fowlkes_mallows` is the formula of Table 2 above written as a product
  of two roots, sqrt(TP/(TP+FP)) sqrt(TP/(TP+FN)); `fowlkes_mallows_score` in _supervised.py has the same product.

- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988 (https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf): Algorithms 1.1, 3.1, 3.2, 3.3, 4.1 and
  Proposition 4.5, see "Arithmetic" below.

## Not opened
L. Hubert, P. Arabie, Comparing partitions, J. Classification 2 (1985) 193-218, the paper named in the queue entry. The publisher asks for an account, and the only other
copy found was an upload by a reader on a document-sharing site, which was not used. Nothing here rests on having read it. The formula comes from two papers that were read and cite it:
Warrens and van der Hoef, equation (25), and Vinh, Epps and Bailey, equation (3), (index - expected)/(maximum - expected), which is what check/judge.py computes.

## Arithmetic (src/num.rs, src/emi.rs, src/exact.rs)
No library for double-double arithmetic was opened for this. The code was written first and compared with the paper afterwards. u = 2^-53.
- `two_sum`: Ogita-Rump-Oishi, Algorithm 3.1 (TwoSum, credited there to Knuth).
- `halves`: Algorithm 3.2 (Split, credited to Dekker). `two_prod`: Algorithm 3.3 (TwoProduct), the exact corrections taken off in another order.
- `Dd::renorm`: Algorithm 1.1 (FastTwoSum, Dekker), which needs the larger number first.
- `Dd::mul`, own derivation. For x = a + a', y = b + b' with |a'| <= u|a|, |b'| <= u|b|: xy = ab + (ab' + a'b) + a'b'. ab is split exactly. Left out: a'b', at most
  u^2 |ab|. Rounded: the two products (u^2 each), their sum (2u^2) and the sum with the error of ab (3u^2). Together about 8u^2 relative.
- `Dd::div`, own derivation. q = a/b rounded; then a - qb is itself a double (the remainder of a correctly rounded quotient, without underflow), and it is got
  exactly: qb = p + e, a - p is exact because p is within a factor 2 of a, and subtracting e gives that double. So x - qy = (a - qb) + a' - qb', three terms
  of at most u|a| each, summed with an error of at most about 6u^2 |a|, and x/y = q + (x - qy)/y. Dividing by b in place of y and rounding cost 3u^2 each: about 12u^2.
- `Sum`: Algorithm 4.1 (Sum2s); error at most u|s| + O(n^2 u^2) sum |x_i| by Proposition 4.5. `Blocks::sum` runs eight such sums side by side and adds their parts by a ninth.
- `Big`, `BigSum`, `length`: own. A number is m 2^(512 e); a sum keeps the two highest exponents met, each with a `Sum`. A term left out is below 2^-512 of the largest.
- `ratio`: own; long division bit by bit to 54 bits and a sticky bit, then one rounding to even. Written for our pack al.l-rank-metrics.
- `Exact`: own; a sum of doubles as one long integer in limbs of 32 bits, divided by long division. `Exact::over` takes three doubles from the quotient, each the nearest to
  what is left, and subtracts each exactly in the long integer; so with parts c, c', c'' of a mean: |c'| <= u|c|, |c''| <= u|c'|, and what is missing is at most u|c''| (or below 2^-1075).
- `from_mean`, p - mean as (p - c) - c', own derivation. If p = c the result is -c', off by c'' and less, that is u relative. Otherwise c is the double nearest to the mean,
  so p, another double, is at least as far from the mean as c is, |p - c| <= |p - mean| + |c'| and |p - mean| >= |c'| up to c''. Hence |p - mean| >= |p - c|/2, and the errors, u|p - c| for the first
  difference, u|c'| for c'' and u for the last one, add up to at most 4u relative.
- `gap`, the difference of two means a, a', a'' and b, b', b'', own derivation. First r = (a - b) + (a' - b'): when |r| > 2^-45 max(|a|, |b|), either a - b is exact, and the rest left out or
  rounded is at most 4u^2 max(|a|, |b|) <= 2^-6 u |r|, or a and b are not within a factor 2 of each other, a - b is off by u relative, and nothing cancels. Otherwise a - b is exact (Sterbenz: two
  doubles within a factor 2). a' - b' = s + e and (a - b) + s = t + f exactly by TwoSum, and r = t + (f + (e + (a'' - b''))): rounded or left out are terms
  of at most 6u^2 (|a'| + |b'|) together, less than u/1000 of r when |r| > 2^-40 (|a'| + |b'|). If not, the exact sums decide.

check/ has no error-free transformations: it uses Python's integers and fractions and mpmath with 50 digits. In check/judge.py the only rounded quotient of integers is
Python's own `/` (lines with `w.numerator / w.denominator`), and `AMI` has its bound from DERIVATION.md, section 5. No step is shared with src/.

## Our own
MI and E[MI] as sums of nonnegative terms phi(t) (derived in SPEC.md), hypergeometric weights by ratios from the mode with a bound on the tail, the exact
test for coinciding centroids, the rule for vanishing MI - E, and all error bounds (DERIVATION.md).

## Black boxes
scikit-learn 1.9.1: outputs and times only. MATLAB's functions were not available.

## Documentation read for MERGE.md (conventions only, nothing copied)
R, package cluster, page of `silhouette` (stat.ethz.ch/R-manual/R-devel/library/cluster/html/silhouette.html). MATLAB, Statistics and Machine Learning Toolbox: pages of `silhouette`, `evalclusters`,
`CalinskiHarabaszEvaluation` and `DaviesBouldinEvaluation` (mathworks.com/help/stats).
