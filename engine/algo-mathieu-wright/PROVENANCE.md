# Provenance
No program source was read or adapted, apart from this project's own crates (`engine/ball`, `engine/bigint`, the pack `nu.sf-lambertw`), which are used as libraries. No licence files are needed.

## Papers and references read
- CJ = R. M. Corless, D. J. Jeffrey, The Wright omega function, AISC-Calculemus 2002, LNAI 2385, 76-89 (authors' copy, uwo.ca): Sections 1 and 2 (definition (1), uniqueness, discontinuities, closure of the cuts, derivative).
- TW = L. N. Trefethen, J. A. C. Weideman, The exponentially convergent trapezoidal rule, SIAM Review 56 (2014) 385-458 (Trefethen's copy): Theorem 5.1, Section 15 (Hankel contours, the parabola (15.8), which goes back to Butcher).
- PCM = R. B. Paris, A. Consiglio, F. Mainardi, On the asymptotic of Wright functions of the second kind, arXiv:2103.04284: Section 1, (1.1) and (1.2), the integral representation, there credited to Wright.
- S = J. R. Shewchuk, Adaptive precision floating-point arithmetic and fast robust geometric predicates (author's copy, berkeley.edu): Two-Sum, Fast-Two-Sum, Split (Theorem 17), Two-Product (Theorem 18).
- DLMF = NIST Digital Library of Mathematical Functions, dlmf.nist.gov: 5.11.1 and 5.11(ii), Stirling's series and the bound of its remainder for real z; 5.6.1, Stirling's lower bound of Gamma; 4.45(i), computing exp, log, sin, cos and atan by reduction and power series; the power series 4.2.19 (exp), 4.6.4 (log, in (z - 1)/(z + 1)), 4.19.1 and 4.19.2 (sin, cos), 4.24.3 (atan); 4.24.15, the difference of two arctangents; 3.8.4, Newton's method.

E. M. Wright, The asymptotic expansion of the generalized Bessel function, Proc. London Math. Soc. (2) 38 (1935) 257-270, was found only as a citation and not read; nor was Lawrence, Corless, Jeffrey, Algorithm 917 (2012), whose program wasn't opened either.

## Each part
- `dd.rs`: sums and products from S; exp: reduction by log 2 as in DLMF 4.45(i), then by 2^9, the series 4.2.19 and repeated squaring of e^r - 1; log: one Newton step (3.8.4) for e^y = x from the platform's log; log(1 + x): the series 4.6.4; sin and cos: reduction by pi/2 as in 4.45(i), the series 4.19.1 and 4.19.2; atan: the platform's value corrected by 4.24.15; root: one Newton step; quotient: long division, three digits of a double each. The code is own.
- `exp_rest_dd`, `sin_rest_dd`, `atan_rest_dd` in `quad.rs`, and the same in doubles: the series DLMF 4.2.19, 4.19.1 and 4.24.3 without their first terms; own.
- Constants: log 2 and pi in three doubles were computed with mpmath; the Bernoulli numbers are B_2 to B_32, printed by mpmath. `src/dd_tests.rs` compares all with the engine's values.
- `omega.rs`: own; the series at the branch point is derived in SPEC.md, section 2 (CJ has one too; its coefficients were not copied).
- `quad.rs`: the parabola of TW; vertex at the saddle, (3), the bounds (4) to (7) and the choice of the step: own.
- `series.rs`, `phi.rs`: own. (8) and (9) own; (9) is Laplace's method, worked out here; its first correction was compared with values of `check/reference.py` at seven points.
- `ball.rs`: own, on the engine and `nu.sf-lambertw`.
- `check/`: own. Its formula for Gamma is the series of the lower incomplete gamma function, derived by repeated integration by parts. `check/reference.py`, own, works with mpmath's elementary functions, `loggamma` and `lambertw`; above 10^60 it takes DLMF 5.11.1.
- `tests/fixed_table.in` is written by `check/make_fixed.py` from `check/reference.py`; no published table was used.

## Black boxes
SciPy 1.18.1 (`wrightomega`, `wright_bessel`, `log_wright_bessel`) and mpmath 1.3.0: only values and times, through `tools/compare.py` and, for mpmath, `check/reference.py`. SciPy's source was not opened.
