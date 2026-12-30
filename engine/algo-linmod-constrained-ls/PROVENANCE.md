# Provenance

No source code of any other system was read. The solver adapts nothing from a permissively licensed file.
All sources below were opened in Dec 2026 unless marked.

| Used for | Source |
|---|---|
| Dual active-set method (`src/dual.rs`): steps, step lengths, partial steps, termination | "A Dual Method for Minimax Quadratic Programming", arXiv:2511.06180, section 4 (Algorithm 2), section 5, which is inspired by D. Goldfarb, A. Idnani, *A numerically stable dual method for solving strictly convex quadratic programs*, Math. Programming 27 (1983) 1-33. **The 1983 paper itself was behind a paywall and was not read.** |
| Primal active-set method (`src/primal.rs`): ratio test, exchange, finiteness argument | P. E. Gill, E. Wong, *Methods for convex and general quadratic programming*, Math. Prog. Comp. 7 (2015) 71-112, sections 2-3. The least squares step for singular problems and its short proof in SPEC.md are ours. |
| Active sets for bounds; notes on rounding when a variable is freed | P. B. Stark, R. L. Parker, *Bounded-Variable Least-Squares: an Algorithm and Applications*, section 2 (preprint) |
| Setting, equality and nonnegativity constraints | K. H. Haskell, R. J. Hanson, Sandia report SAND77-0552 (1978), skimmed; its weighting method is not used |
| Shrinking Q R by Givens rotations, reorthogonalised Gram-Schmidt (`Factor` in `src/dual.rs`) | J. W. Daniel, W. B. Gragg, L. Kaufman, G. W. Stewart, Math. Comp. 30 (1976) 772-795: **abstract only**; the rotation steps for dropping a constraint also in arXiv:2511.06180, section 5 |
| Blocked Householder QR (`src/la.rs`) | T. Joffrain et al., *Accumulating Householder Transformations, Revisited*, ACM TOMS 32 (2006) 169-179, section 2, Theorem 1 (compact WY form of Schreiber and Van Loan) |
| QR with column pivoting, norm downdating and its danger | LAPACK Users' Guide, "QR Factorization with Column Pivoting"; Z. Drmac, Z. Bujanovic, LAPACK Working Note 176 (its account of the unsafe downdate is why ours recomputes much earlier) |
| Sums of products in doubled precision (`Sum2`) | T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005), Algorithms 3.1-3.3 (TwoSum, Dekker's Split, TwoProduct) |
| Correcting a solution by solving the shifted problem again (`shift` in `src/prep.rs`, the loop in `run`, `src/primal.rs`) | A. M. Gleixner, D. E. Steffy, K. Wolter, *Iterative Refinement for Linear Programming*, preprint ZIB-Report 15-15 (2015), section 3.1, Theorem 3.1 (journal version: INFORMS J. Comput., doi:10.1287/ijoc.2016.0692, not read). We use unscaled residuals and a least squares objective; the text was read, no code of their solver |
| The bound of the excess (`Work::dual_point`, `Work::look` in `src/primal.rs`; `excess` in `check/certcheck.py`) | ours, from convexity; the proof is in SPEC.md |
| The test of a certificate (`certificate` in `src/certify.rs`, `exact` in `src/primal.rs`; `exact_proof` in `check/certcheck.py`) | ours; what it proves is in SPEC.md, "Infeasible" |
| Exact rank modulo 2^61 - 1 (`src/exact.rs`) | ours: Gauss-Jordan elimination over a prime field, powers of two as rotations as 2^61 = 1 there, inverses by Fermat's theorem, and a random vector orthogonal to the span to test further rows |
| F distribution | `f_sf` of `engine/algo-special-tails`; its sources are named there |
| s^2, covariance | Stata manual [R] cnsreg, Methods and formulas (the formulas only; its example was once reproduced, and none of its numbers are here) |
| `EQUAL` in `tests/values.rs` | made up here; its expected values from the normal equations with one column for the sum of the two, in 50 digits (mpmath 1.3.0) |
| Fixed numbers in `tests/values.rs`, `src/tests.rs` and the last tests of `tests/repairs.rs` | `check/values.py` and `ratios` in `check/certcheck.py` (50 digits, mpmath); by hand where the comment says so |
| Random numbers in `tests/`, `src/exact.rs` | G. Marsaglia, *Xorshift RNGs*, J. Stat. Software 8 (2003), number 14 (shifts 13, 7, 17) |

Books named in the entry but not available here, so not read: Lawson and Hanson, *Solving Least Squares Problems*.

Our own code used: `engine/nd` (matrix product) and `engine/algo-special-tails` (F tail) as dependencies. `engine/nd/src/qr.rs` was opened
(its header only) and not used.

Black boxes and libraries called by the checks: numpy 2.5.1 (lstsq, svd, qr), scipy 1.18.1 (nnls, lsq_linear, linprog, minimize
with SLSQP, stats.f), scikit-learn 1.9.1 (isotonic_regression, timing only), mpmath.
R was not used.
