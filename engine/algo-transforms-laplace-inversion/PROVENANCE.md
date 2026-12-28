# Sources

No code was read or adapted from any program. Papers and documentation used, with what came from each:

- [AW] J. Abate, W. Whitt, A unified framework for numerically inverting Laplace transforms, INFORMS J. Computing 18 (2006) 408-421:
  Gaver functionals (28), Stehfest weights (31)-(32), Euler (36)-(38), fixed Talbot (42)-(43). `stehfest*`, `euler*`, `ContourKind::FixedTalbot`.
- [DW] B. Dingfelder, J. A. C. Weideman, An improved Talbot method for numerical Laplace transform inversion, arXiv:1304.2505:
  equations (14)-(15), the constants 0.5017, 0.6407, 0.6122, 0.2645 (which it attributes to [TWS]) and the
  exponent 1.3580, e^1.3580 = 3.89. `ContourKind::Cotangent`.
- [TW] L. N. Trefethen, J. A. C. Weideman, The exponentially convergent trapezoidal rule (SIAM Review 56, 2014), section 16, Table 16.1:
  the parabola and hyperbola for one time (used as a check of our parameters).
- [WT] J. A. C. Weideman, L. N. Trefethen, Parabolic and hyperbolic contours for computing the Bromwich integral, Math. Comp. 76 (2007)
  1341-1356 (Trefethen's page, 2007_121.pdf; opened for round 2): section 3, the parabola on an interval, (3.11)-(3.13); section 4, the
  hyperbola, (4.1)-(4.12), and Table 1: B = 2.3157 and 0.7152 for L = 1 and 50, alpha = 1.1721, h = 1.0818/N, mu = 4.4921 N/t.
  `ContourKind::Parabola`, `ContourKind::Hyperbola`, `talbot_interval`.
- [TWS] L. N. Trefethen, J. A. C. Weideman, T. Schmelzer, Talbot quadratures and rational approximations, BIT 46 (2006) 653-670
  (Trefethen's page, talbot.pdf; opened for round 2): the cotangent contour (3.3) and its rate 3.89^-N (1.6).
- [WF] J. A. C. Weideman, B. Fornberg, Fully numerical Laplace transform methods, Numerical Algorithms (2023), author's version, section 2.1:
  the Weeks expansion (3)-(5) and the published coefficients (7) of a test. `weeks_*`.
- [Kano] P. O. Kano, "Weeks' Method for the Matrix Exponential", web page: the choice of sigma and b by minimising
  the total error, with the truncation estimated from twice as many coefficients. `weeks_search`.
- [BL] S. Boyarchenko, S. Levendorskii, Efficient evaluation of joint pdf of a Levy process, its extremum, and hitting time of the
  extremum, arXiv:2312.05222, appendix A.3: the rho algorithm on the Gaver functionals. `wynn_rho`.
- [DLMF] NIST Digital Library of Mathematical Functions: 3.10(ii) quotient-difference scheme (`dehoog`), 18.14.8 bound of Laguerre functions.

Named in entry.json but not read: Weideman 2006, Talbot 1979, de Hoog, Knight, Stokes 1982, Stehfest 1970. `dehoog` is therefore built from the entry's description of the method and DLMF 3.10; its tail is derived in SPEC.md.

Building blocks:
- `dd.rs`: Y. Hida, X. S. Li, D. H. Bailey, Library for double-double and quad-double arithmetic (paper only, not the QD code):
  two-sum, splitting, product, division, argument reduction of exp and sin/cos. For exp the paper divides by 256 and sums e^r. That we divide by
  2^9 and square e^r - 1 nine times as 2s + s^2, from (1 + s)^2 = 1 + (2s + s^2), is our own choice: it keeps the digits of e^r - 1.
- `rational.rs`: Aberth's iteration and Fujiwara's root bound from the Wikipedia articles "Aberth method" and "Geometrical properties of
  polynomial roots"; these name D. A. Bini, Numerical computation of polynomial zeros by means of Aberth's method, Numerical Algorithms 13
  (1996) 179-200 for starting values (not read; our starting radii come from the convex hull of the points (k, ln|d_k|)).
- `forward.rs`: [TW] section 15 for trapezoidal rules after exponential and double exponential substitutions; the substitution
  t = c exp(x - e^(-x)) is chosen by us: double exponential decay at 0, and at infinity from e^(-t).
- The radix-2 FFT of `weeks.rs` and the Neville extrapolation of `auto.rs` are written from their definitions; no source was opened.

Constants: LN2, PI, PI_2 of `dd.rs` are printed by check/gen_constants.py; all numbers of tests/values/mod.rs by check/gen_values.py. The few numbers of tests/merge.rs that are counted by hand say so there.

The tests of the terms that rise, the 40 heights above the long series and its uneven stops, the cut end of `forward`, the scaling of factors above 1e290 in
`two_prod`, the choice of 3n/4 and 7n/8, the limits 1e-4 and 1e-6 from which on tolerances of the contours count as coarse, the factors in the estimates (1/100, 1/10, 0.3; the halving factors and the least N of the Gaver estimate), the stretched and the slow tail of Weeks, the ratio
test of the limits (0.75, 1/1000, a tenth) and the second node set of de Hoog are our own; SPEC.md says what is derived and what is a heuristic.

Black boxes: mpmath 1.3.0 `invertlaplace` (check/compare_mpmath.py), run only. The mpmath and sympy arithmetic behind check/ is
used as a calculator. No MATLAB, Sage, PARI or R was run.
