# Provenance

## Papers and handbooks
- NIST Digital Library of Mathematical Functions, release 1.2.9 (pages read Dec 24, 2026): 9.2.3-9.2.6 (values at 0), 9.2.7 (Wronskian), 9.2.10, 9.2.14 (connection formulas), 9.4.1-9.4.4 (Maclaurin series), 9.5 (integrals), 9.7.1-9.7.12 and 9.7(iii), 9.7(iv) (expansions and error bounds), 9.9.1-9.9.21 and Tables 9.9.1-9.9.4 (zeros), 9.10.1-9.10.7, 9.10.11-12 (integrals), 9.12.19-9.12.27 (Scorer functions), 5.6.4 (Gautschi's inequality), 8.7.1 (incomplete Gamma function), 4.2.19, 4.19.1-2 (exp, sin, cos).
- The entry also names Gil, Segura, Temme, *Numerical Methods for Special Functions* (2007), 9.4. It was not at hand and was not read; nothing here is taken from it.
- SciPy's and MATLAB's public documentation: argument order and scaling.

## Code taken from elsewhere
`src/dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic",
2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8).
Added by us, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square
root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
in their paper. The file is the sprint's shared one, copied unchanged.

From the sprint's pack nu.sf-faddeeva (hash 9763696f2c20b5c5, same authors' group, MIT OR Apache-2.0): most of `src/db.rs` (`Db`, `S`, `exp`, `cos_sin`), `known` and `round` in lib.rs, `to_s`, `bound` and the idea of `hold` in slow.rs, `dw` and `bits` in scripts/gen_tables.py, the layout of examples/eval.rs and of `judge` in scripts/sweep.py; in check/ `isqrt`, `dyadic`, `within` and Gauss's formula for pi. Its own provenance for these: written by its authors, series DLMF 4.2.19 and 4.19.1-2.

No source of SciPy, AMOS, Cephes, specfun, mpmath, Boost, GSL or any other library was opened. Once, while tests/fixed.txt was made, an uncaught error of mpmath's `airyaizero` (BSD licence) printed three of its source lines (its call of `findroot` with the starting point). Nothing was taken from them, and that function is not used: scripts/fixed.py finds the zeros by itself.

## Origin of each loop
| where | from |
|---|---|
| db.rs `poly`; fast.rs `maclaurin`, `terms` | Horner's rule for DLMF 9.4.1-9.4.4; stopping rule: SPEC.md, "Maclaurin series" |
| fast.rs `trapezoid` | the trapezoidal rule for the integral of SPEC.md, own derivation from DLMF 9.5.4; e^(-sigma t^2) by two recurrences from (k+1)^2 - k^2 = 2k + 1 |
| fast.rs `asymptotic` | DLMF 9.7.5, 9.7.6, 9.7.17 |
| fast.rs `off_axis` | recurrence from w'' = z w; own derivation, SPEC.md |
| fast.rs `integrals`, slow.rs `integrals_far` | DLMF 9.10.1-9.10.3; expansions of Hi and Gi with remainders: own derivation from the integrals, SPEC.md |
| slow.rs `sums`, `series`, `count` | the same series term by term |
| slow.rs `gamma_third` | DLMF 8.7.1 |
| zeros.rs `zero` | Newton's step for f/f' and f'/f; error from the Riccati equations: own derivation, SPEC.md |
| lib.rs `refine` | more bits until the bound is met |
| check/ `sums` | DLMF 9.4.1-9.4.4 in fixed point; `constants`: own derivation (comment there); `verify_zero`, `find_zero`: signs on a grid (Sturm's bound for the gaps), bisection, Newton's steps with f'' = x f, signs beside the result: own |
| scripts/ref.py | the same formulas on mpmath's numbers |
| tests `Rng` | xorshift64*, S. Vigna, *An experimental exploration of Marsaglia's xorshift generators, scrambled*, ACM TOMS 42 (2016); only spreads test points |

check/ shares no code with src/ and uses only the engine's integers; the few helper functions that both this check and nu.sf-faddeeva's check have aren't in either src/.

Both src/ and check/ use the engine's big integers (`sagebrush-bigint`) and `num-traits`, the trait crate those come with (the engine's own crates depend on it): that is all they have in common.

## Constants
src/tables.rs is written by scripts/gen_tables.py (mpmath 1.3.0 at 400 bits). 7e-26 in fast.rs: scripts/trap_bound.py. The two starting values in zeros.rs: DLMF Tables 9.9.1, 9.9.2. tests/far.txt and far_scaled.txt: scripts/far.py (mpmath's `airyai`, `airybi`). tests/fixed.txt: scripts/fixed.py (the same functions of mpmath 1.3.0, with their derivatives and integrals, at 80 and 130 digits; zeros by a Newton iteration written there). The printed digits in tests/fixed.rs: DLMF 9.2.3-9.2.6, Tables 9.9.1 and 9.9.2.

## Programs run as black boxes
mpmath 1.3.0 (arithmetic, exp, cos, sin, gamma; its airyai and airybi in scripts/far.py and ref.py's self-test), SciPy 1.18.1 (values, special values, times). MATLAB was not run.
