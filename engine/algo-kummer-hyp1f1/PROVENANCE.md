# Sources
All code in this pack is new. Nothing was copied from another library, and no library's source was read except as listed.

## Papers and books
- NIST Digital Library of Mathematical Functions, chapter 13 (A. B. Olde Daalhuis), read online on 2026-12-22: 13.2.2 - 13.2.42 (definitions, special parameters, limits at 0, connection formulas, Wronskians), 13.3.1 - 13.3.22 (recurrences, derivatives), 13.4.1 and 13.4.4 (integrals), 13.7.3 - 13.7.9 and figure 13.7.1 (expansions for large z and their error bounds, from F. W. J. Olver, 1965). Also 5.5.3, 5.11.1 and 5.11(ii) (Gamma); 5.5.2, 5.9.15 and 5.11.2 (psi). For round 2, 13.2.9 and 13.2.40 (U for an integer b) and 13.3.10 (an identity the tests use).
- J. W. Pearson, S. Olver, M. A. Porter, Numerical methods for the computation of the confluent and Gauss hypergeometric functions, arXiv:1407.7786v2: the survey the entry names; opened for its list of methods only. The choice and the bounds here are this pack's own.
- L. N. Trefethen, J. A. C. Weideman, The exponentially convergent trapezoidal rule, SIAM Review 56 (2014): theorem 5.1, read.
- M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM TOMS 44 (2017), hal-01351529v3: algorithms 4, 6, 7, 10 and 17 and theorems 2.2, 3.1, 4.1, 5.1 and 7.1.
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988, https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf: algorithms 1.1, 3.1, 3.2 and 3.3 and theorem 3.4.

The bound for Re z >= 0 in T2, the bound for the tail in T9, the constants K in T6, T7 and T8, and the use of exact coefficients in the recurrence are derived in SPEC.md.

## Where each loop comes from
Equation numbers are the DLMF's; T1 to T9 are the sections of SPEC.md.
| code | origin |
|---|---|
| `methods.rs` `taylor` | the series 13.2.2, and 0F1's, term by term; stopping rule and bound: own derivation, T1 |
| `tricomi_series`, `olver`, `m_large`, `f01_large_*` | 13.7.3; bounds 13.7.4 - 13.7.9 and own derivation, T2; 13.2.41, T3; 10.16.5, T4 |
| `u_small` | 13.2.42, T5 |
| `psi_any`, `log_series`, `u_int` | 5.5.2; 13.2.9 and 13.2.40; step of the bracket and tail: own derivation, T9 |
| `step`, `laplace`, `laplace_c`, `m_quad` | trapezoidal rule on 13.4.4 and 13.4.1; step from theorem 5.1 of Trefethen and Weideman; constants, search for the step and tails: own derivation, T6 to T8 |
| `down` | 13.3.7, applied to the two coefficients: own derivation, T6 |
| `pair.rs` `fast_two_sum`, `two_sum`, `split`, `two_product` | Ogita, Rump and Oishi, algorithms 1.1, 3.1, 3.2, 3.3 |
| `pair.rs` `dw_plus_fp`, `dw_plus_dw`, `dw_times_fp`, `dw_times_dw`, `dw_div_dw` | Joldes, Muller and Popescu, algorithms 4, 6, 7, 10, 17 |
| `num.rs` `sqrt`, `log` | own derivation, below |
| `num.rs` `exp`, `sincos`, `tables`, `ln`, `atan`, `arg` | Taylor series after reducing the argument (4.2.19, 4.19.1, 4.19.2, 4.6.4, 4.24.3); own arrangement |
| `num.rs` `rgamma`, `psi` | 5.5.1, 5.5.3 and 5.11.1; 5.5.2 and 5.11.2 |
| `ldexp`, `ldexp_up`, `finish`, `pack_c` | own: scaling by powers of 2 with bounds rounded up |
| `lib.rs` `drive` | own: the ladder of precisions (SPEC.md, Cost) |
| `exactly_zero`, `u_zero` | the finite sums 13.2.2 and 13.7.3 in exact arithmetic; 13.2.14 |
| `check/` | 13.2.2, the Wronskian 13.2.34 and 13.3.14 in integers; pi by Machin's formula; logarithm by 4.6.4, exponential by 4.2.19, Gamma by 5.5.1 and 5.11.1 with Bernoulli numbers from their recurrence |
| `Rng` in tests/check.rs and in the tests of num.rs | SplitMix64: G. L. Steele, D. Lea, C. H. Flood, Fast splittable pseudorandom number generators, OOPSLA 2014 (https://gee.cs.oswego.edu/dl/papers/oopsla14.pdf), figure 16: GOLDEN_GAMMA, nextSeed and mix64variant13. Compared with the paper line by line on 2026-12-23; serves the tests only |

None follows Numerical Recipes or another book's program text.

`pair.rs` was written on 2026-12-23 from the text of both papers, open at the algorithms named, and compared with it line by line once more afterwards by a second author. In versions 1 and 2 of this pack these steps stood in num.rs and had been written before the papers were fetched, then compared; that code was removed, not edited. check/ works in integers and has no such steps.

## Square root of a pair
x = h + l > 0 with |l| <= u h, u = 2^-53. Let s = RN(sqrt h), d = (x - s^2) / (2 s) and e = sqrt x - s. Then x - s^2 = (s + e)^2 - s^2 = e (2 s + e), so d = e + e^2 / (2 s), and s + d is off from sqrt x = s + e by exactly e^2 / (2 s).
Size of e: |sqrt h - s| <= u sqrt h, because s is rounded to nearest; |sqrt x - sqrt h| = |l| / (sqrt x + sqrt h) <= u h / sqrt h = u sqrt h. So |e| <= 2 u sqrt h <= 2.01 u s, and the error e^2 / (2 s) is at most 2.1 u^2 s. The code counts 64 u^2 s for it. The square s^2, the difference, the quotient and the last sum are operations on pairs that count their own errors.
If x is only known to r < x, the root moves by |sqrt(x + t) - sqrt x| = |t| / (sqrt(x + t) + sqrt x) <= r / sqrt(x - r) for |t| <= r.

## Logarithm of a pair
y is a double near log x, and w = x e^-y - 1 in pairs, so log x = y + log(1 + w) for any y. For |w| < 10^-10, |log(1 + w) - w + w^2/2| <= |w|^3 / (3 (1 - |w|)) by its Taylor series; 1.01 |w|^3 is counted. If x is only known to r < x, the logarithm moves by at most r / (x - r).

## Constants
`src/consts.rs` is written by `scripts/gen_consts.py`: log 2, pi, log(2 pi)/2 from mpmath, Bernoulli numbers exactly from their recurrence. The exponential's tables are computed at run time from its Taylor series.

## Engine crates used
`sagebrush-ball` (balls, log Gamma, digamma), `sagebrush-bigint`; `num-traits`. check/ uses only `sagebrush-bigint` (integers).

## Black boxes, run and not read
- mpmath 1.3.0 (reference values, also those of tests/fields.txt and of the tests in tests/fields.rs and src/), SciPy 1.18.1 (comparison).
- python-flint, that is Arb (reference values).

SciPy, Cephes, Boost: source not opened, nothing taken from them.
