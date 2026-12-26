# Sources

## Papers read
- D. R. Jones, C. D. Perttunen, B. E. Stuckman, *Lipschitzian optimization without the Lipschitz constant*, J. Optimization Theory and Applications 79 (1993) 157-181. Sections 3 and 4 (Definition 4.1, the procedure for dividing, the algorithm); tables 1, 2 and 5 (the published counts in `tests/direct.rs`). Used for `direct`, `potentially_optimal`.
- D. R. Jones, J. R. R. A. Martins, *The DIRECT algorithm: 25 years later*, J. Global Optimization (2021), doi 10.1007/s10898-020-00952-6. Section 2.1; section 3.2 for the locally biased form.
- J. M. Gablonsky, C. T. Kelley, *A locally-biased form of the DIRECT algorithm*, J. Global Optimization 21 (2001) 27-37. **Not read** (no copy could be opened); known through section 3.2 of the review above. The same holds for Gablonsky's thesis (2001).
- L. Stripinis, R. Paulavicius, *DIRECTGO: a new DIRECT-type MATLAB toolbox for derivative-free global optimization*, arXiv:2107.02205. Section 2.3 for the neighbourhood rule for failed points. The paper only, not the toolbox.
- A. H. G. Rinnooy Kan, G. T. Timmer, *Stochastic global optimization methods, part I: clustering methods*, Econometric Institute report 8539/A (published in Mathematical Programming 39 (1987) 27-56). Theorem 2 with (15), (16); section 3.2 with (39) and Theorem 8. Used for `multistart`, `critical_distance`, `expected_minima`, `unseen_share`. Part II was opened; nothing was taken from it.
- A. B. Owen, *A randomized Halton algorithm in R*, arXiv:1706.02808, the section on radical inverse sequences, (4), for `halton`. The program listing at its end was not read (a search for the words "radical inverse" showed one comment line of it).
- D. P. Bertsekas, *Projected Newton methods for optimization problems with simple constraints*, SIAM J. Control and Optimization 20, no. 2 (1982). Section 2: the active set and the projected line search in `polish`.
- K. J. Dzahini, F. Rinaldi, C. W. Royer, D. Zeffiro, *Direct-search methods in the year 2025*, arXiv:2403.05322. Algorithm 1: polling in `polish`.
- R. B. Kearfott, *Interval analysis: unconstrained and constrained optimization*, Encyclopedia of Optimization (author's preprint KEARFO04). The branch and bound scheme, midpoint and monotonicity tests in `certified`.
- T. Csendes, *Interval analysis: subdivision directions in interval branch and bound methods*, Encyclopedia of Optimization (author's preprint csende1), and D. Ratz, T. Csendes, *On the selection of subdivision directions in interval branch-and-bound methods for global optimization*, J. Global Optimization 7 (1995) 183-207. Rule C.
- M. Schnurr, *A second-order pruning step for verified global optimization* (preprint 07/10, Universitaet Karlsruhe), introduction: the concavity test and the mean value form.
- D. Lera, Ya. D. Sergeyev, *Acceleration of univariate global optimization algorithms working with Lipschitz functions and Lipschitz first derivatives*, arXiv:1307.3522. Section 2, (2.2) and (2.4), for `piyavskii`.
- M. Jamil, X.-S. Yang, *A literature survey of benchmark functions for global optimization problems*, arXiv:1308.4008. Functions 22, 30, 58, 62, 63, 130-133: the constants in `tests/common/mod.rs` and `check/check.py`.

The entry also names Hansen and Walster (2004), Shubert (1972) and Piyavskii (1972). They were not read; the proofs in SPEC.md stand on their own.

## Standard formulas, and where they were read
- **BFGS** (`update` in `src/local.rs`): D. C. Liu, J. Nocedal, *On the limited memory BFGS method for large scale optimization*, Mathematical Programming 45 (1989) 503-528, read in the authors' version. Section 2, (2.1): the update of the inverse Hessian, multiplied out here. Section 4, (4.1): the factor y's/|y|^2 of the first matrix. Only the full update is used, not the limited memory method.
- **TwoSum** (`two_sum` in `src/iv.rs`): J. R. Shewchuk, *Adaptive precision floating-point arithmetic and fast robust geometric predicates*, Discrete & Computational Geometry 18 (1997) 305-363. Section 2, Theorem 7 (there credited to Knuth), with its proof. The paper only; its program was not opened.
- **Argument reduction** with the constant split into parts (`exp_kernel`, `trig_kernel`): S. Boldo, M. Daumas, R.-C. Li, *Formally verified argument reduction with a fused-multiply-add*, arXiv:0708.3722, introduction, (I.2), (I.3): the technique of Cody and Waite. N. Brisebarre, D. Defour, P. Kornerup, J.-M. Muller, N. Revol, *A new range-reduction algorithm*, IEEE Transactions on Computers 54 (2005) 331-339, section 1: why it is needed near multiples of pi/2. The numbers of bits and the exact sums are our own choice.
- **Series:** NIST Digital Library of Mathematical Functions, 4.2.19 (exp), 4.6.4 (log z in powers of (z - 1)/(z + 1)), 4.19.1 and 4.19.2 (sin, cos). The coefficients are written as quotients. For `critical_distance`: 5.5.1 (Gamma(z + 1) = z Gamma(z)), 5.4.1 and 5.4.6 (Gamma(1), Gamma(1/2)).
- **Differentiation** (`gradient_into`, `curvature_from` in `src/tape.rs`): A. G. Baydin, B. A. Pearlmutter, A. A. Radul, J. M. Siskind, *Automatic differentiation in machine learning: a survey*, arXiv:1502.05767, sections 3.1 (forward mode) and 3.2 (reverse mode).

## Own work
The error bounds of the kernels, the use of these methods on intervals and the proof of the theorem are our own; they are written out in SPEC.md. The splitting of ln 2 and pi/2 is computed by `check/constants.py`.

## Programs
No source of any program was adapted. `scipy/optimize/_direct_py.py` of SciPy 1.18.1 (BSD) was read, not adapted: the meaning of its options, for the comparison in SPEC.md. SciPy's `direct` and `shgo` were run as black boxes by `check/compare.py`. Dependency: `sagebrush-ball` of the frozen engine (sin and cos beyond 2^20, and in tests).

Documentation read for the comparison in MERGE.md, nothing copied: the docstrings of SciPy 1.18.1 (`direct`, `shgo`, `qmc.Halton`); MATLAB's public pages on MultiStart, GlobalSearch (also "How GlobalSearch and MultiStart Work"), haltonset and patternsearch; the reference page of `direct` and `directL` in the documentation of the R package nloptr.

## Expected values in `tests/`
- **Published:** the counts in `published_counts` (`tests/direct.rs`) are printed in Jones et al., tables 2 and 5; the number of minima of the Shekel functions and Branin in their table 1.
- **Computed by second programs**, all in `tests/fixtures.rs`, written by `check/fixtures.py`: interval ranges, derivatives, critical distances and minima (mpmath, 50 digits); DIRECT, also with failed points in a strip and outside a small square (replay in exact rationals, `check/check.py`); Piyavskii-Shubert (replay at 50 digits, `check/check.py`); branch and bound on three polynomials, with every count, box and bound, and Halton coordinates for very large indices (exact rationals, `check/replay.py`); multistart (`check/replay.py`, with SciPy's L-BFGS-B, run as a black box, for the local searches).
- **mpmath, 60 digits**, written in `tests/fixed.rs` itself: x^(-2^31) at x = 1 + 3/2^30 and its first two derivatives.
- **By hand:** values marked so in the tests, the defaults, the limits and the messages.
- **This pack's own**, as regression values only: the counts of evaluations of `polish` (`polish_counts`, `local_descent_from_the_edges`), of the locally biased form to 0.01 percent and in 64 variables (11243), and "417" in `piyavskii_shubert`.
