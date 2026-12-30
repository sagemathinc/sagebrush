# Sources of mk.stats-small

No code of MATLAB, Magma, R, Sage or any GPL/LGPL program was read or run. Nothing was copied from the documentation.

## Read

- MathWorks, *MATLAB function reference*, R2026b, public pages: isoutlier, rmoutliers, filloutliers, movmad, detrend, lscov, quantile. For
  what the functions are defined to give; the example values printed there are not used, not in tests either.
- NIST/SEMATECH, *e-Handbook of Statistical Methods*, sections 1.3.5.17.1 (Grubbs' test), 1.3.5.17.3 (generalized ESD
  test) and 1.3.5.6 (measures of scale), for the definitions. It cites F. E. Grubbs 1969 and B. Rosner 1983, which were not read.
- *NIST Digital Library of Mathematical Functions*, 3.10(iii) (Steed's algorithm, 3.10.16 and 3.10.17), 5.11.1
  (Stirling's series), 8.17 (incomplete beta function, 8.17.22 and 8.17.23). `src/tdist.rs`. The even part of the
  fraction was derived here, by eliminating every second step of its recurrence, and is checked against 60-digit values.
- T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988: Algorithm
  4.4 (Sum2, built on Knuth's TwoSum), Proposition 4.5, and Algorithm 3.5 (the product and its error by a fused multiply-add). `src/dd.rs`.
- A. J. Cox, N. J. Higham, *Stability of Householder QR factorization for weighted least squares problems*, 1997 preprint
  (Numerical Analysis 1997, Pitman Research Notes 380, 57-73): abstract, the sign (2.2), sorting the rows. `src/lscov.rs`, `src/linalg.rs`.

## Cited, seen only as an abstract, a listing or a reference in the above

- T. F. Chan, G. H. Golub, R. J. LeVeque, *Algorithms for computing the sample variance: analysis and recommendations*,
  Amer. Statistician 37 (1983) 242-247: the corrected two-pass and the pairwise formula. Both identities follow by
  expanding the squares.
- P. M. Fenwick, *A new data structure for cumulative frequency tables*, Software: Practice and Experience 24 (1994) 327-336.
- C. C. Paige, *Computer solution and perturbation analysis of generalized linear least squares problems*, Math. Comp. 33
  (1979) 171-183, cited by MATLAB's documentation of `lscov`, which states the problem; the steps in `src/lscov.rs` were derived here.

## Adapted

- `src/fill.rs`, `derivatives` and `pchip_end` (pchip, makima, spline): adapted from scipy/interpolate/_cubic.py, SciPy
  1.18.1 (`PchipInterpolator`, `Akima1DInterpolator`, `CubicSpline`), BSD 3-clause, text in `LICENSE-SCIPY.txt`.
  Two differences: the sample points are first divided by a power of 2, and the cubic is evaluated in the place s/h within its piece; SciPy's makima takes the mean of two slopes where the sum of the weights is at most 1e-9 of the largest such sum; ours only where it is 0.

## Our own

- `MAD_SCALE`: computed with mpmath; there are no other tables of constants.
- Cholesky factorization with diagonal pivoting (`src/linalg.rs`), the queue made of two stacks (`src/moving.rs`), the exact sum in digits of 32 bits (`Exact` in `src/dd.rs`) and the median of two
  sorted runs (`src/moving.rs`) are well-known methods, not inventions of ours. No text was read for them: the code was
  written from the identities they rest on (P C P' = L L', the pairwise moments, that every `f64` is a whole number of 2^-1074, the order of two runs), and is tested against values computed otherwise.
- The rest of the code.
- `tests/computed.rs`: made-up data; the expected values were computed with mpmath in 60 digits from the definitions, the curves with SciPy 1.18.1.
  The data of the `lscov` tests were drawn with Python's `random.Random(20261230)`, their expected values computed in exact fractions.
  `tests/hand.rs`: worked out by hand. No data and no table of anybody else's is in the tests.
