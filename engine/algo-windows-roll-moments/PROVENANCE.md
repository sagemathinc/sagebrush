# Sources
- M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM TOMS 44(2), article 15res, 2017
  (https://hal.science/hal-01351529v3). Opened. Algorithms 1, 2 (2Sum), 6, 7, 10, 15, 17 and Theorems 3.1, 4.1, 5.1, 6.2, 7.1 are used. Its section 1 describes Dekker's
  product (1971) as the replacement of the fused multiply-add; Dekker's paper itself was not opened.
- J.-M. Muller, slides of the talk "Error bounds that are certain, sharp ... and whose proof is trustable" (https://rtca2023.github.io/pages_Lyon/muller.pdf; opened December 26).
  They show the page of the paper above with Algorithm 6 and its bound 3u^2/(1-4u), and say that the paper's proof for one product of two double words rested on a wrong lemma,
  repaired by Muller and Rideau in 2022. SPEC.md therefore derives the bound 7u^2 of our product (Algorithm 10) itself.
- K. Tangwongsan, M. Hirzel, S. Schneider, Low-latency sliding-window aggregation in worst-case constant time, DEBS 2017, 66-77
  (https://doi.org/10.1145/3093742.3093925). Opened: Figure 1 and section 1, the Two-Stacks algorithm and its amortized cost.
- T. F. Chan, G. H. Golub, R. J. LeVeque, Algorithms for computing the sample variance: analysis and recommendations, Yale TR-222
  (http://www.cs.yale.edu/publications/techreports/tr222.pdf). A scan; page 3 was read: shifting the data, equation (1.7), and the condition number of the variance (2.1).
- P. Pebay, Formulas for robust, one-pass parallel computation of covariances and arbitrary-order statistical moments, SAND2008-6212
  (https://www.osti.gov/servlets/purl/1028931). Opened, equations (1.5) and (1.6): the pairwise formulas that were considered and not used; method B in examples/compare.rs is
  its second-order case.
- D. N. Joanes, C. A. Gill, Comparing measures of sample skewness and kurtosis, The Statistician 47, 1998, 183-189. Bibliographic data only (Crossref). The formulas of g1 and G1
  were read in the help page of R's e1071::skewness (CRAN), which cites it; G2 is the formula that reproduces pandas' output.
- NIST Dataplot reference manual, WEIGHTED STANDARD DEVIATION (EQ 2-22)
  (https://www.itl.nist.gov/div898/software/dataplot/refman2/ch2/weightsd.pdf). Opened: N' counts the nonzero weights; negative weights are an error.
- pandas documentation, DataFrame.rolling (min_periods, center, closed, step, win_type). MathWorks documentation, movsum, movmean, movvar, movstd (R2026b), read as quotations
  returned by a fetching tool: even windows, [kb kf], weights 0 and 1, one element, nanflag, windows of NaN only, Endpoints. CRAN help page of zoo::rollmean (align).

Own work: the choice of a row of the window as the centre with the bound D_2 <= N, the unnormalized sums with their count of errors, the correction of the square root, the
nested forms of N3 and N4, the range argument, the extended exponents, the exact accumulator for weights of both signs (integer arithmetic on the bits; no source).

# Black boxes
- pandas 3.1.0 with NumPy 2.5.1 (Python 3.14.10): `tools/probe.py`, `tools/probe_weighted.py` (the questions that fixed the definitions), `tools/make_reference.py` (tests/pandas.txt),
  `tools/differences.py`, `tools/time_pandas.py`. No source file was opened. One failed probe printed a traceback with a few lines of argument checks (`step` with
  time windows, `step` for cov: not supported); nothing was taken from it but the messages.
- pandas 3.1.2, December 26: `tools/differences.py` again, with the two lines on windows of one value and on sem; the first gives the number SPEC.md has for 3.1.0.
- Base R 4.3.3, run on December 22: sum, mean, var, sd, cov, cor on single windows, to compare. Those numbers and their test are not part of this crate, and nothing in it depends on them.
- SciPy (from another environment on the machine) only for the window functions that pandas asks it for.
No table of constants is used in src/. tests/fixed.txt is made by `tools/make_fixed.py` (Python's Fraction; mpmath 1.3.0 for roots), which asks no other program for a value.
The conventions named in MERGE.md were looked at by calling SciPy 1.18.1, NumPy 2.5.1 and statsmodels 0.15.0 on a few small lists.

# Random numbers (test data only)
- tests/common/mod.rs: splitmix64, with the three constants of Sebastiano Vigna's splitmix64.c (2015, dedicated to the public domain,
  https://prng.di.unimi.it/splitmix64.c; opened December 23, for this note).
- examples/compare.rs, time.rs, huge.rs, limit.rs: a linear congruential generator modulo 2^64 with multiplier 6364136223846793005 and increment
  1442695040888963407. Wikipedia, "Linear congruential generator" (opened December 23, for this note), calls these Knuth's MMIX parameters; Knuth's text was not opened.
