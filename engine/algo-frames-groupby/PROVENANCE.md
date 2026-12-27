# Sources

Read for this pack:
- A. Neumaier, Rundungsfehleranalyse einiger Verfahren zur Summation endlicher Summen, ZAMM 54 (1974) 39-51 (scan on the
  author's site). Section 2, algorithm IV; Table 1 and (IV,12) for the bound. `num::Acc`.
- T. F. Chan, G. H. Golub, R. J. LeVeque, Algorithms for computing the sample variance: analysis and recommendations.
  Read as Yale technical report 222; the journal version, The American Statistician 37 (1983) 242-247, was not at hand. Formula
  (1.7), the corrected two-pass algorithm, and Table 2.1. `agg::moments`.
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988: named for TwoSum
  (Knuth), Split and TwoProduct (Dekker, Veltkamp). `num::two_sum`, `num::two_prod`.
- M. Thorup, High speed hashing for integers and strings, arXiv:1504.06804, section 3.3, (16) and Theorem 3.5; hash
  tables with chaining as an application of universal hashing. `group::Table`.
- J. Gray et al., Data cube, Data Mining and Knowledge Discovery 1 (1997) 29-53, read as arXiv cs/0701155: distributive,
  algebraic and holistic aggregates.
- H. Wickham, The split-apply-combine strategy for data analysis, J. Statistical Software 40 (2011) no. 1, author's copy:
  background only.
- NIST/SEMATECH e-Handbook of Statistical Methods, section 1.3.5.11: the adjusted Fisher-Pearson coefficient G1. `Agg::Skew`.
- NumPy 2.5.1, documentation of `numpy.quantile`: Hyndman and Fan's definition 7 (`linear`). The paper of Hyndman and Fan (The
  American Statistician 50 (1996) 361-365) was not at hand.

For the comparison in MERGE.md only, public documentation read on 2026-12-26: MATLAB `findgroups`, `groupsummary`, `grouptransform`,
`skewness`, `quantile`, `zscore`; R `tapply`, `aggregate`, `ave`, `rank`, `quantile`, `cumsum`.

Derived here, without a source: the pair arithmetic `num::Dd` built from TwoSum and TwoProduct, the scaling by powers of
two, the third moment about a shifted centre (binomial expansion), the product as mantissa and exponent, exact ratio of
integers, selection by a sampled pivot, merge sort in pieces.

Black boxes: SciPy 1.18.1 and NumPy 2.5.1 were run on a few cells for MERGE.md. pandas 3.1.2 was run through its public functions (check/pandas_compare.py, check/bench.py). No source code of any
library was read or adapted, so there is no licence file. R was not run. There are no tables of constants; the numbers in
tests/groupby/fixed.rs are written by check/make_fixed.py.
