# Provenance

**NIST Digital Library of Mathematical Functions** (dlmf.nist.gov), pages read for this pack:
- Chapter 28 (G. Wolf): 28.1, 28.2, 28.4, 28.5, 28.6, 28.8, 28.20, 28.22, 28.23, 28.24 (definitions, recurrences, normalisation, symmetries, joining factors, the series of Bessel functions and of their products). Also opened, nothing taken: 28.14, 28.15, 28.25, 28.28, 28.34.
- Chapter 10 (F. W. J. Olver, L. C. Maximon): 10.5, 10.12, 10.17, 10.23, 10.28, 10.35, 10.39, 10.40, 10.44; read in round 2 and compared with the code: 10.6.1-2 and 10.29.1-2 (recurrences and derivatives, `src/bessel.rs`), and for `check/mathref.py` 10.8.1-2, 10.31.1-2 (ascending series) and 10.10.1, 10.33.1 (continued fractions).
- Chapter 3: 3.6(iii), Miller's algorithm (`backward` in `src/bessel.rs`); 3.11(ii), 3.11.15, Clenshaw's algorithm (`clenshaw` in `src/angular.rs`; its last step is written for the four families of cosines and sines).
- 13.3, 13.4 (A. B. Olde Daalhuis): 13.3.7.

**M. Abramowitz, I. A. Stegun, Handbook of Mathematical Functions**, chapter 20 (G. Blanch), Table 20.1, pages 748-750 (public domain): the values typed into `tests/values.rs`.

**J. W. Demmel, I. Dhillon, H. Ren, On the correctness of parallel bisection in floating point**, Report UCB/CSD-94-805 (Berkeley 1994), section 1, Algorithm 1: the number of negative pivots is the number of eigenvalues below x. `Mat::count` in `src/eigen.rs`. (That a pivot of exactly 0 is replaced by a tiny negative number is our choice.)

**B. N. Parlett, I. S. Dhillon, Fernando's solution to Wilkinson's problem: an application of double factorization**, Linear Algebra Appl. 267 (1997), 247-279, section 3: Theorem 2 (gamma_k = D+(k) + D-(k) - J_kk is the residual of the vector z with z(k) = 1 that satisfies all other rows) and Corollary 5 (that vector by products). `pivots` and `solve` in `src/eigen.rs`. The next value l + gamma_r/|y|^2 is the Rayleigh quotient of that vector (SPEC.md).

**R. P. Brent, P. Zimmermann, Modern Computer Arithmetic**, version 0.5.1 (arXiv 1004.4710), section 3.3.2, "Payne and Hanek Argument Reduction"; and **K. C. Ng and the FP group of SunPro, Argument reduction for huge arguments: good to the last bit** (1992), introduction, also for sin 1e22 = -0.852200849.. in tests/special.rs. `quarters` in `src/elem.rs`. The original, M. Payne, R. Hanek, SIGNUM Newsletter 18 (1983), 19-24, was not found on the web and not opened.

**From the pack spf.bessel-int** (our own):
- `src/dd.rs`, unchanged: double-double arithmetic, MIT OR Apache-2.0 (our own code; the pack carries no licence text of its own, the project's files cover it at the merge), written from the papers named at its head (Joldes, Muller, Popescu 2017; Muller, Rideau 2022; Ogita, Rump, Oishi 2005; Lefevre and others 2023).
- `quarters` in `src/elem.rs`: adapted from its `quarter_turns`. `mid_k` in `src/bessel.rs`: its Derivation 2 at mu = 0, written anew.

**Derived here** (SPEC.md, Method): the truncation bound, the continuation to z < 0, the term-by-term derivative of 10.23.16, the choice of the divisor row, the Taylor steps. The methods for which chapter 3 of DLMF and the four texts above are named were written in round 1 without a text at hand; the texts were read in round 2 and compared with the code, which did not change. No code of others was opened.

**Named in the entry and not opened:** J. J. Stamnes, B. Spjelkavik, Pure Appl. Opt. 4 (1995); S. Zhang, J. Jin, Computation of Special Functions (Wiley 1996). Nothing here comes from them.

**Constants:** `src/tables.rs` is written by `tools/gen_tables.py` with mpmath.

**SciPy 1.18.1**, `scipy/special/_basic.py` (BSD 3-Clause): the number of coefficients that `mathieu_even_coef` and `mathieu_odd_coef` return, for the Python side `lib/_packs/mathieu_mathieu.py`. Nothing of it is in this crate.

**Black boxes asked** (results only; for this crate no source read): SciPy 1.18.1 `mathieu_*`, for conventions and for `tools/compare.py`, and `kve`, for one measurement in RESULTS.md; LAPACK through `scipy.linalg.eigh_tridiagonal`, as a witness; mpmath, for constants and big numbers.
