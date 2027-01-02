# Provenance

The pack was begun by one author (Dec 23, stopped before anything was compiled), continued by a second, who read those files, closed `src/dd.rs` and wrote its arithmetic afresh, and corrected and tested the rest, and finished by a third, who compared each step of `src/dd.rs` with the listings of the two papers, line by line, added `src/lerch.rs`, and corrected and measured the rest again; a fourth finished the measurements, widened three claims, repaired the small parts of `minus_mu_power`, `images` and the closed forms at z = 1 + iy, and answered the first two reviews (RESULTS.md, Round 2). A fifth answered the review of round 2 (RESULTS.md, Round 3): the signs far out, the lines z = -1 + iy and z = x +- i, and four sentences of SPEC.md. No source of SciPy, Cephes, Boost, mpmath, FLINT, Octave or R was read. No Numerical Recipes.

## Sources opened
- DLMF, dlmf.nist.gov: 2.10.1; 25.4.1, 25.4.2; 25.11.1, 25.11.7, 25.11.9, 25.11.14, 25.11.28; 25.12.10 to 25.12.16 (25.12.11 for the bound of Li_s beside the negative axis); 25.14.1 to 25.14.3; for Boole's formula 24.17.1, 24.17.2, 24.4.26, 24.4.28, 24.8.5; and for Gamma 5.5, 5.7.3, 5.11.1.
- JMP = M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM TOMS 44(2), 2017, in the open copy hal-01351529v3.
- ORO = T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005), in the authors' copy at tuhh.de.
- F. Johansson, Rigorous high-precision computation of the Hurwitz zeta function and its derivatives, Numer. Algorithms 69 (2015), arXiv:1309.2877: section 2, the form of Euler and Maclaurin's formula. Its bound (Theorem 1) is not used: the ones here are for real s and derived in SPEC.md.
- L. Vepstas, An efficient algorithm for accelerating the convergence of oscillatory series, Numer. Algorithms 47 (2008), arXiv:math/0702243: the idea of `check/`.

## Each loop and algorithm
"Own derivation" means worked out for this pack from the formula named; the place is given.

`src/dd.rs`
- JMP Algorithm 1 (`fast_2sum`), 2 (`two_sum`, `Dd::sum`), 4 (`add_d`), 6 (`add`), 7 (`mul_d`), 10 (`mul`), 17 (`div`, whose product is Algorithm 7). The paper says that 4 and 10, and for the quotient 16, are what the QD library uses; 17 is the paper's own shorter form of 16. Nothing was taken from that library.
- ORO Algorithm 3.2 (`split`), 3.3 (`two_prod`).
- `pow2`, `ldexp`, `round`, `ilogb`, `scale_exact`, `Cd`, `Num`, `Scaled`: taken from the pack spf.gamma-complex (`src/dd.rs`), where they are own derivations, in the comments. Complex product and inverse: the definitions.

`src/elem.rs`, `src/gam.rs`: taken from the pack spf.gamma-complex (`src/elem.rs`, `src/core.rs`), with its provenance:
- exp: x = n log(2)/64 + r, |r| <= log(2)/128, so e^x = 2^(n/64) e^r, with 2^(j/64) tabulated and Taylor's series for e^r. log(2)/64 is held in three doubles, whose products with n are exact pairs. expm1: Taylor's series below 2^-7, otherwise exp less 1.
- log: x = 2^e m, 3/4 <= m < 3/2; c is a tabulated double near 1/m, so f = c m - 1 has |f| <= 1/64 and log m = log(1+f) - log c; log(1+f) = 2 atanh(f/(2+f)) by its series (DLMF 4.6.4).
- atan2: the smaller coordinate over the larger, q; j = round(64 q); atan q = atan(j/64) + atan((q - j/64)/(1 + q j/64)) (DLMF 4.24.15), the last by its series (4.24.3).
- sin, cos: x = k pi/2 + r, r = j/32 + d, the addition formulas (DLMF 4.21.2, 4.21.3) with sin and cos of j/32 tabulated and Taylor's series in d. sin(pi r), cos(pi r): r or 1/2 - r times pi.
- `poly`, `horner`: Horner's rule, the terms that are small enough in doubles. Complex log(1+w): log|1+w|^2 = log(1 + 2 Re w + |w|^2).
- log Gamma and Gamma: DLMF 5.5.1 repeated, with factors paired as (z+k)(z+n-1-k) = z(z+n-1) + k(n-1-k); Stirling's series DLMF 5.11.1, the number of terms from the bound in `tools/gen_tables.py`; DLMF 5.7.3 about 2.

`src/hurwitz.rs`
- `zeta_pos`, `em`, `em_sum`, `Far`: the sum's definition (25.11.1) and Euler and Maclaurin's formula (25.11.28); where to stop is an own derivation (SPEC.md, Remainders).
- `next_factor`: the quotient of two terms of (E), in an order that cannot overflow.
- `negative`, `hurwitz_formula`: DLMF 25.11.9, and 25.11.1 for the powers between. `huge`: own derivation from the same and Stirling's formula (DLMF 5.11.1) (SPEC.md, The sign for s < -10^11). `riemann`, `riemann_dd`: 25.4.2, 25.11.28.
- `hurwitz`: q < 0 from the definition, with the terms sorted by sign; odd s > 2^43: own derivation (SPEC.md, Odd s and q < 0); s <= 0 from 25.11.14 and B_n(1-x) = (-1)^n B_n(x) (DLMF 24.4.3); q = 1/2 from the sum over odd numbers; `beyond_one`: Taylor's formula with d/dq zeta(s, q) = -s zeta(s+1, q) (25.11.17).
- `regular_at_one`: own derivation from 25.11.28 (SPEC.md, s next to a positive integer).

`src/polylog.rs`
- `series`: 25.12.10. `minus_log1m` and s = 0, -1: closed forms (z d/dz of -log(1-z)).
- `images`: 25.12.13 with both zetas written as sums (SPEC.md, I). `minus_mu_power`: the definition of the power, its angle reduced as SPEC.md says (own derivation), and for whole s next to |z| = 1 used for every term. `about_one`, `zeta_shared`: 25.12.12 with 25.4.1 and 25.11.28 (SPEC.md, A). `pole_pair`: own derivation (SPEC.md).
- `inversion`, `polynomial`: 25.12.13 and 25.11.14. `hurwitz_side`, `plan`: own derivation from 25.12.13 and 25.11.28 (SPEC.md, V and Remainders).
- `on_cut`: the term Gamma(1-s) (-mu)^(s-1) of 25.12.12. `polylog`, `slope`: Taylor's formula with z d/dz Li_s = Li_(s-1); at z = -1 + iy its first term that is not 0 (SPEC.md, Beside -1).
- `negative` at z = -1, s <= 1/2: Li_s(-1) = -eta(s), from the definitions (25.12.10 and the alternating sum), with `eta` of `src/lerch.rs`.

`src/lerch.rs`
- `series`: 25.14.1; its estimate of its own rounding error, `Total` and `power_error`, is an own derivation (SPEC.md, Rounding), as is taking the terms relative to a^-s, `log_ratio` (SPEC.md, (S)). `boole`: 24.17.1 with x^-s. `fourier`: own derivation from 25.11.9 (SPEC.md, Lerch's Phi). `alternating`, `eta`: the definitions, and Taylor's formula in a. `lerch`: 25.14.3.

`src/api.rs`: special values, SPEC.md.

## check/
One accelerated series, derived in the head of `check/src/lib.rs` after Vepstas's paper (which uses other polynomials); the bounds of the derivatives of Chebyshev's polynomials are own derivations there. Ball arithmetic: the engine's `sagebrush-ball`.

## Constants
All of `src/tables.rs` is written by `tools/gen_tables.py` with mpmath at 400 bits.

## Fixed numbers in tests/
`tests/data/fixed.rs` is written by `tools/fixed_values.py`: two calculations with mpmath 1.3.0 at 500 bits or more, by different formulas (its head names them), that agree to 22 digits in each part. The formulas are DLMF 2.10.1, 25.11.9, 25.11.14, 25.12.10, 25.12.12, 25.12.13 and 25.14.1. The published numbers in `tests/fixed.rs` are from DLMF 25.6.1, 25.6.3, 25.12.6 and 25.12.7, and the On-Line Encyclopedia of Integer Sequences, A002117 (zeta(3)), A059750 (zeta(1/2)) and A006752 (Catalan's constant). The older tests name the source of their numbers beside them.

## Programs asked as black boxes (Dec 23 to 26, 2026)
- FLINT through python-flint 0.9.0: enclosures of zeta(s), zeta(s, q), digamma and Li_s(z), the reference of `tools/accuracy.py`. Only called; no source read.
- mpmath 1.3.0: zeta, polylog and lerchphi as second values; polylog at special points. A traceback during the runs showed a few lines of its `findroot` error message; nothing from them was used.
- SciPy 1.18.1: zeta and zetac, special values, errors and times.
- MATLAB: its online documentation of polylog (domain, the side on the cut; no number of it is used).
