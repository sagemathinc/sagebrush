# Sources
All code in this pack is our own. Nothing was copied from another library, and no library's source was opened. Three files come from our own pack spf.hyp1f1 (as it stood on 2026-12-24); its sources are listed here too.

## Papers and books
- NIST Digital Library of Mathematical Functions, release 1.2.9 of 2026-12-15, read online on 2026-12-24:
  - chapter 12, Parabolic Cylinder Functions: 12.2 (12.2.1 - 12.2.23: equations, values at 0, Wronskians, connection formulas), 12.8 (recurrences and derivatives), 12.9 (expansions for large x), 12.14 (W: 12.14.1 - 12.14.7, values at 0, Wronskian, k and phi_2; 12.14.17 - 12.14.23, behaviour at infinity). 12.7 (Hermite and U functions) for the checks; 12.5 (12.5.6, integral along a vertical line) for `scripts/turnref.py`. 12.10 (expansions for large a) was looked at, not used.
  - 2.7(iii), 2.7.20 - 2.7.28: the Liouville-Green approximation with F. W. J. Olver's error bounds.
  - 5.5.1, 5.5.3, 5.11.1 and 5.11(ii): Gamma function, Stirling's series and its bound.
- A. Gil, J. Segura, N. M. Temme, Integral representations for computing real parabolic cylinder functions, arXiv:math/0401131: section 4.1, the standard solutions W(a, +-x). Its quadrature method is not used.
- T. M. Dunster, Uniform asymptotic expansions for solutions of the parabolic cylinder and Weber equations, arXiv:2010.05428: section 2. T. M. Dunster, Liouville-Green expansions of exponential form, with an application to modified Bessel functions, arXiv:1708.00548: theorems 1.1 and 1.2. The idea of the exponential form, whose coefficients are found one from another, is his. The expansion used here (in x^2/4 + a itself, good for large a and for large x at once), its coefficients and its bound are derived in SPEC.md.
- R. Vidunas, N. M. Temme, Parabolic cylinder functions: examples of error bounds for asymptotic expansions, arXiv:math/0205045: headings only, nothing used.
- M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM TOMS 44 (2017), hal-01351529v3: algorithms 4, 6, 7, 10, 17 (read for spf.hyp1f1).
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988: algorithms 1.1, 3.1, 3.2, 3.3 (read for spf.hyp1f1).
- G. L. Steele, D. Lea, C. H. Flood, Fast splittable pseudorandom number generators, OOPSLA 2014, figure 16 (read for spf.hyp1f1): the random numbers of the tests.

**Not read:** A. Gil, J. Segura, N. M. Temme, Algorithm 850, ACM TOMS 32 (2006), which the entry names. Neither the paper nor its program was opened; nothing here follows it.

## Where each function comes from
| code | origin |
|---|---|
| `pair.rs` (unchanged from spf.hyp1f1) `fast_two_sum`, `two_sum`, `split`, `two_product` | Ogita, Rump and Oishi, algorithms 1.1, 3.1, 3.2, 3.3 |
| `pair.rs` `dw_plus_fp`, `dw_plus_dw`, `dw_times_fp`, `dw_times_dw`, `dw_div_dw` | Joldes, Muller and Popescu, algorithms 4, 6, 7, 10, 17 |
| `consts.rs` (unchanged from spf.hyp1f1) | written by `scripts/gen_consts.py`: log 2, pi, log(2 pi)/2 from mpmath, Bernoulli numbers from their recurrence |
| `num.rs` (from spf.hyp1f1; psi and complex pi-functions removed; `Tab`, `sum2`, `center`, `divn`, `div_nn`, `muln`, `poly`, `is0`, `shl` new) | doubles with bounds: own; `exp`, `sincos`, `ln`, `atan`: Taylor series after reducing the argument (DLMF 4.2.19, 4.19.1, 4.19.2, 4.6.4, 4.24.3); `rgamma`: 5.5.1, 5.5.3, 5.11.1; `sqrt`, `log`: below |
| `tables.rs` | written by `scripts/gen_tables.py`: the expansion's coefficients and constants in exact fractions, SPEC.md; Bernoulli numbers from their recurrence |
| `expand.rs` | own derivation, SPEC.md "The expansion"; the scheme of proof is that of 2.7(iii) |
| `chain.rs` `step`, `steps`, `from_zero` | the Taylor recurrence of the equation; stopping rule and the transfer of errors: own, SPEC.md "Steps" |
| `chain.rs` `u0`, `v0` | 12.2.6 - 12.2.9, with 5.5.3 |
| `chain.rs` `u_reflected`, `v_reflected` | 12.2.15, 12.2.16 |
| `chain.rs` `w0`, `root_k`, `waves` | 12.14.1, 12.14.2, 12.14.5, 12.14.7, 12.14.17 - 12.14.19 |
| `chain.rs` `lgamma_c` | 5.5.1, 5.11.1 and 5.11(ii); the branch by continuity: own |
| `chain.rs` `tiny` | own, SPEC.md "Tiny x" |
| `lib.rs` `drive`, `finish` | the ladder of precisions, after spf.hyp1f1's `drive` |
| `lib.rs` `exact_zero`, `far` | own, SPEC.md "Zeros", "Far out" |
| `seq.rs` | 12.8.2, 12.8.3, 12.8.6, 12.8.7; `int_c`: the Hermite recurrence, 12.7.2 |
| `check/` | power series of the equation about 0 in integers with 12.2.6 - 12.2.9, 12.14.1, 12.14.2; Gamma by 5.5.1 and 5.11.1; Wronskians 12.2.10 and 12.14.3; D_n by 12.7.2; no code shared with src/ |
| `scripts/ref.py` (sources of tests/fixture.txt and tests/fixed.txt) | power series about 0 with 12.2.6 - 12.2.9 and 12.14.1, 12.14.2, or mpmath's `hyperu` with 12.7.14, 12.2.15, 12.2.16, 12.2.20, 12.14.4 |
| `scripts/turnref.py` (reference for large \|a\|; sources of tests/fixture_turn.txt) | contour integral 12.5.6 with 12.2.15, 12.2.16, 12.2.20, 12.14.4 - 12.14.7; path and step: own |
| `next` in tests/, `Rng` in chain.rs and examples/mass.rs | SplitMix64: Steele, Lea and Flood, figure 16 (GOLDEN_GAMMA, nextSeed, mix64variant13); tests only |

## Square root and logarithm of a pair (from spf.hyp1f1)
Square root. x = h + l > 0 with |l| <= u h, u = 2^-53. Let s = RN(sqrt h), d = (x - s^2) / (2 s) and e = sqrt x - s. Then x - s^2 = e (2 s + e), so s + d is off from sqrt x by exactly e^2 / (2 s). |sqrt h - s| <= u sqrt h and |sqrt x - sqrt h| <= u sqrt h, so |e| <= 2.01 u s and the error is at most 2.1 u^2 s; the code counts 64 u^2 s. If x is only known to r < x, the root moves by at most r / sqrt(x - r).

Logarithm. y is a double near log x, w = x e^-y - 1 in pairs, log x = y + log(1 + w). For |w| < 10^-10, |log(1 + w) - w + w^2/2| <= |w|^3 / (3 (1 - |w|)); 1.01 |w|^3 is counted. If x is only known to r < x, the logarithm moves by at most r / (x - r).

## Engine crates used
`sagebrush-ball`, `sagebrush-bigint`, `sagebrush-interrupt`. check/ uses only `sagebrush-bigint`. No other crate is named by either.

## Black boxes, run and not read
mpmath 1.3.0 (reference values, constants) and SciPy 1.18.1 (comparison). SciPy's source was not opened. In one run of `compare.py` SciPy raised an exception that our script did not catch; the traceback showed lines of our script only.
