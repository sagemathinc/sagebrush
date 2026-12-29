# Sources

Written on Dec 24, 2026: src/ first, then check/, then the tests; SPEC.md and this file after the code (its plan, with the derivations, before). Round 2 (src/complete.rs, the choice among several sets, tests/complete.rs) was written on the same day by another author, from the first version of this pack and the reviews of it; no further source was opened for it. A third author finished the round on Dec 25: check/fixed.py, tests/fixed.rs, the unit tests with fixed numbers, bench/mutate.py's first run without an error, and the texts.
Round 3 (Dec 25, a fourth author): `sound` in src/refine.rs, `lacks`, `beside` and `spread` in src/driver.rs, tests/common/family.rs and examples/hunt.rs (the family is described in round 2's check review; its programs weren't at hand), from SPEC.md; no further source was opened.
Round 4 (Dec 25, a fifth author): the choice between accurate and complete sets (`misses`), `doubt` and `chord`, the family `rational` in tests/common/family.rs and examples/worse.rs, from the review's report and SPEC.md; no further source was opened.
Before the merge (Dec 26, a sixth author): tests, `apart` in tests/common/family.rs and examples/apart.rs, `dropped` in check/fixed.py, and the texts; src/ wasn't changed. Only MathWorks' page was opened again.
No GPL or LGPL source, no source of MATLAB, Octave, Sage, PARI, FLINT, GMP or R, no Numerical Recipes and no part of the QD library was opened. `quadeig`, the program of the first paper below, was not opened either, nor NLEVP.

## Opened
- **S. Hammarling, C. J. Munro, F. Tisseur**, An algorithm for the complete solution of quadratic eigenvalue problems, MIMS EPrint 2011.86 (printed in ACM Trans. Math. Software 39(3) (2013), doi 10.1145/2450153.2450156; the printed version was not opened). Section 2.1 (homogeneous backward error (3), condition number (4)), 3.1 (scaling (13), Fan, Lin and Van Dooren's (14), tropical scaling), 4 (deflation), 5 (vectors). Read as extracted text.
- **F. Tisseur, K. Meerbergen**, The quadratic eigenvalue problem, SIAM Review 43 (2001) 235-286, author's version from the MIMS EPrints: Sections 4.1 and 4.2 (condition number, backward error).
- MathWorks' documentation, polyeig (R2026b), through a summarising fetch tool: arguments, outputs, the printed example. Opened again on Dec 26 for what it says about s and about singular A_0 and A_p.
- SPEC.md and the public interfaces of the packs la.qz (round 1, submitted; its code follows LAPACK 3.12, whose notice is in that pack; none of it is copied here) and la.svd-dense; both are used as crates.

Cited through these, not opened: H.-Y. Fan, W.-W. Lin, P. Van Dooren (2004); S. Gaubert, M. Sharify (2009); J.-P. Dedieu, F. Tisseur (2003); N. J. Higham, R.-C. Li, F. Tisseur (2007).

## Where each loop comes from
| function | origin |
|---|---|
| src/pencil.rs, `Pencil::new` | the second companion form and the idea of splitting off zero and infinite eigenvalues before QZ are Hammarling, Munro and Tisseur's (Section 4, for d = 2, with pivoted QR). For any d, with singular value decompositions, and with the constraint taken out by the null space of its rows: derived in SPEC.md, "The pencil" |
| `right`, `left` | SPEC.md, "Vectors back"; the choice of the left vector's block by abs(z) is the paper's (Section 5.2) |
| src/lu.rs | LU by blocks with row exchanges, from the block equations; written here from the textbook definition, no program's text compared |
| src/refine.rs, `improve` | inverse iteration with p(t) and its adjoint, and Newton's step for y^H p(t) x = 0, derived in SPEC.md, "Refinement"; the bound on the step (`room`) by the chordal distance is derived there too |
| src/driver.rs, `groups` | the upper hull of (i, log2 of the norm of A_i), Newton's polygon, whose slopes the paper calls tropical roots (for d = 2). The loop is the usual one that drops points below a chord; written here |
| `gaps`, `common_gap`, `parts`, `Input::solve`, `Judge`, and `doubt`, `sound` in src/refine.rs | ours: SPEC.md, "Several scalings" |
| src/complete.rs, `sizes` | where the points lie: derived in SPEC.md, "The determinant test". tests/complete.rs, `counts`, uses this: if one term c_k z^k of a polynomial is larger on the circle abs(z) = r than the sum of the sizes of the others, then c_k z^k + s (the others) has no zero on the circle for 0 <= s <= 1. The number of zeros inside is a continuous function of s with whole values, so it is the same for s = 0 and s = 1: k |
| `Determinants::new` | the determinant as the product of the pivots of src/lu.rs; the norm of the inverse by the power method on (M^H M)^-1; both follow from the definitions (P M = L U gives det M = +- the product of U's diagonal; the largest eigenvalue of (M^H M)^-1 is the square of the norm of the inverse), written here, no program's text compared. The multiplier 0x9E3779B97F4A7C15 for the changed last bits is the whole part of 2^64 (sqrt 5 - 1) / 2, computed here; any odd number would do |
| `misfit`, `Probe::product`, `Product` | SPEC.md, "The determinant test". The idea (det P against the product of the eigenvalues' factors) is also that of check/, which was written before; no code is shared: check/ inverts by Gauss and Jordan's elimination, chooses circles around the eigenvalues given, and has other bounds |
| scaling by g | d = 2: Fan, Lin and Van Dooren's as given in the paper; for other d the argument in SPEC.md |
| `regularity` | SPEC.md, "Singular polynomials"; the same idea is in la.qz |
| `report` | (4) of the paper with Frobenius weights, rewritten in SPEC.md, "Condition numbers"; that these are MATLAB's weights was found from the eight printed numbers |
| src/values.rs | Horner's rule on the polynomial or its reversal; the rest by definition |
| src/scalar.rs | our own file from the pack la.schur-reorder (bit fields of a double, products through the engine's kernel); trait `Num` left out |
| check/src/dd.rs | the project's shared file, unchanged: below |
| check/src/lib.rs | written here: residuals by the definition; the power method for 2-norms; determinant and inverse by row operations on (M, I) until the left half is I: the product of the pivots, with a change of sign for each exchange, is det M, and the right half is then the inverse; no text compared; the test by determinants is derived in its comment |
| tests/common, `Rng` | x -> a x + c modulo 2^64 with a = 6364136223846793005, c = 1442695040888963407, given as Knuth's MMIX parameters on Wikipedia's page "Linear congruential generator" (opened Dec 25). The period is 2^64 by the theorem of Hull and Dobell quoted there: c is odd and a - 1 is divisible by 4. The output is mixed with a shift and the odd factor above. Only the choice of the random tests depends on it |
| check/fixed.py | written here from SPEC.md's definitions; sympy and mpmath as libraries. It made the numbers in tests/common/fixed.rs, those of `fixed_misfits` in src/complete.rs, and the roots and condition numbers of `accurate_sets_are_kept` in tests/complete.rs |
| tests/, examples/, bench/ | written here. The quadratic with the eigenvalues 1/3, 1/2, 1, i, -i and infinity is from the queue's description of this entry, which cites Tisseur and Meerbergen |

## check/src/dd.rs
`dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8).
Added by its authors, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.
src/ has no double-double arithmetic.

## Black boxes
SciPy 1.18.1 with NumPy 2.5.1 (scipy.linalg.eig on a companion pencil), mpmath (eig at 50 digits), sympy (determinants): outputs and times only. On Dec 25 LAPACK's xGGEV and xGESDD, called in the OpenBLAS library that SciPy 1.18.1 brings, stood in for la.qz and la.svd-dense in some runs (RESULTS.md); no source was read.
