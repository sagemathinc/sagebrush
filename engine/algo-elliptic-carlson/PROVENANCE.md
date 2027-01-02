# Provenance

No program source was adapted, and no source of SciPy, Boost, mpmath, SLATEC, Numerical Recipes or any GPL or LGPL program was opened for this pack. (Numerical Recipes has versions of these routines; Carlson's paper cites it. Nothing here comes from it: the iteration here is on the square roots, in a form derived below.)

## Papers
- C95 = B. C. Carlson, Numerical computation of real or complex elliptic integrals, Numer. Algorithms 10 (1995) 13-26, read as arXiv:math/9409227v1; equation numbers are that version's.
- DLMF = NIST Digital Library of Mathematical Functions, dlmf.nist.gov, chapter 19, sections 4.24, 19.2, 19.16, 19.18, 19.19, 19.20, 19.21, 19.25, 19.26, 19.27, 19.36, read Dec 24, 2026.
- J = F. Johansson, Numerical evaluation of elliptic functions, elliptic integrals and modular forms, arXiv:1806.06725, section 1.6: read. Taken: that RC(1,1+t) is better computed by the inverse tangent or, for small t, by its Taylor series (here always the series), and that an order growing with the precision pays. Its remainder bound (1.36) is not used; ours is derived in SPEC.md, "Series". Arb, which it describes, was not looked at.
- TW = L. N. Trefethen, J. A. C. Weideman, The exponentially convergent trapezoidal rule, SIAM Review 56 (2014) 385-458, Theorem 5.1: used in check/. See "Not opened".
- The entry's other reference, Carlson 1979 (Numer. Math. 33), was not opened; C95 restates what is needed.

## Not opened
TW's theorem is quoted without the paper open. The statement used (for w analytic in |Im z| < a, tending to 0 uniformly, with integral of |w| on each line at most M, the trapezoidal sum is within 2M/(e^(2 pi a/h) - 1)) is therefore proved here: the difference is the contour integral of w(z)/(1 - e^(-+2 pi i z/h)) along the two lines Im z = -+a' for a' < a (residues at the grid points), and on each line the factor is at most 1/(e^(2 pi a'/h) - 1) in modulus; let a' tend to a.

## Each loop
"Own" = derived for this pack, in SPEC.md at the place named.

`src/core.rs`
- `step`: C95 eq. 10, 11 (duplication), rewritten for square roots by a^2 + lambda = (a+b)(a+c): own, "Roots".
- `rf_rd`: C95, algorithms for RF and RD, eq. 34 for RD's sum. When to stop: own ("Series").
- `max_steps`, turning the points by -1: own ("Loops", "Turning").
- `series`: the coefficients' definition is DLMF 19.19.4 to 19.19.7; the recurrence and the remainder are own ("Series").
- `sym3`, `sym5`: C95 eq. 13, 30, 31.
- `rc`: the same iteration with y = z, one root a step: own ("RC"). `atan_series`: the series of arctan(x)/x (DLMF 4.24.3).
- `rj`: C95 eq. 22, 23, 26 to 28; 1+e without cancellation, and the proof of the domain, own ("RJ").
- `far_p`: the expansion about equal x, y, z for large p, its recurrence and remainders: own ("Large p"); its first term is DLMF 19.20.6.
- The bounds for the imaginary part alone: own ("Series"). `known_real` for conjugate pairs: own ("RJ").
- `Far`, `Stop`: own; they choose when to try the series and don't enter a bound.

`src/dw.rs`: the same iteration in double-double. `series_f`, `series_j`: DLMF 19.36.1, 19.36.2, their coefficients recomputed by `tools/series.py` from the generating function. `rj_pv`: C95 eq. 33. `rg2`: DLMF 19.21.10 (C95 eq. 7). `prepare`, `finish`: scaling by homogeneity, DLMF 19.20.1, .4, .6, .18. The error bound is own ("Rounding, double-double").

`src/ball.rs`: `rc_pv_at` C95 eq. 21; `rj_pv_at` C95 eq. 33 (DLMF 19.20.14); `rg_at` DLMF 19.21.10; `at_ends`: the functions are monotone, seen from their integrals; `mean_value`, `variation`: own ("Wide complex balls"); `near_real`, `turned`: own ("Small parts"); `adapt`, `adapt_c`: raising the precision, own.
`src/legendre.rs`: DLMF 19.25.1, 19.25.2, 19.25.5, 19.25.9, 19.25.14, 19.2.10; large n: 19.21.12, 19.21.13, its use for the principal value own ("Large n"); reduction of phi and the bits made up next to pi/2: own.
`src/num.rs`: root of a rectangle, own ("Rounding, balls"). `tests/`, `examples/`, `tools/`: own. `tools/accuracy.py`, `pv_pi`: the integral over a path past the pole (Cauchy's theorem), own. `src/double.rs`: `nearest`, `up`, own. `src/scipy.rs`: conventions from the black box below.

`src/dd.rs`: copied unchanged from the sprint's shared file.
> `dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
> from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
> 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
> multiplication and division from Joldes, Muller, Popescu, "Tight and
> rigorous error bounds for basic building blocks of double-word arithmetic",
> 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as
> proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
> and comments on [that paper]", 2022, doi 10.1145/3484514;
> square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
> calculation of Euclidean norms using double-word arithmetic", 2023, doi
> 10.1145/3568672 (Algorithm 8).
> Added by us, with derivations: scaling near the ends of the range, the
> division and square root without a fused multiply-add, and an integer square
> root for builds without `std`. No library source was read. Joldes, Muller and
> Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
> in their paper.


`check/src/lib.rs`: trapezoidal rule (above), the bound's constants own, in its header. Tanh-sinh quadrature, x = b/(1 + e^(-2 sinh u)): H. Takahasi, M. Mori, Double exponential formulas for numerical integration, Publ. RIMS 9 (1974) 721-741, not opened; the rule is only the trapezoidal rule after that substitution, and dx/du is worked out in the comment.

## Constants
The double-doubles in `src/dw.rs`: `tools/series.py`. The table in `check/tests/refuses.rs`: own points, mpmath at 50 digits and quadrature of the integrals.

## Fixed numbers of tests/fixed.rs
`tests/fixed/values.rs`: `tools/fixed.py`, own: the defining integrals of DLMF 19.16 and 19.2 by quadrature with 80 digits (the trapezoidal rule after t = e^v on a ray between the singular points; mpmath's tanh-sinh rule for Legendre's), agreed with mpmath's own functions to 61 digits where these have the value.

MATLAB: names, arguments and convention of `ellipticF`, `ellipticE`, `ellipticPi` from its public documentation (mathworks.com/help/symbolic, by search extracts, Dec 26, 2026); no text or code copied.

## Black boxes (Dec 24, 2026)
- SciPy 1.18.1: `elliprf`, `elliprc`, `elliprd`, `elliprj`, `elliprg`, `ellipkinc`, `ellipeinc`: values at special arguments, errors and times.
- mpmath 1.3.0: `elliprf`, ..., `ellipf`, `ellipe`, `ellippi`: reference values in `tools/accuracy.py` and `tools/scipy_grid.py`.
- Arb through Sage 10.9 (a review's scripts, rerun on this version; the constants of `both_sides_of_the_cut_at_high_precision` in tests/special.rs): values of the double and ball versions; no source looked at.
- The engine's crates `sagebrush-ball`, `sagebrush-bigint` (src/) and `sagebrush-mp` (check/, whose arithmetic is a port of mpmath's, BSD, by the engine) are used as libraries. `sagebrush-ball` and `sagebrush-mp` both stand on `sagebrush-bigint`.
