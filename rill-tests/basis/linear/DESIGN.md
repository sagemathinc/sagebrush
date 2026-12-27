# Design (2026-12-24 21:05 UTC, before any code; round 11 added first)

## Round 11
* **Complex `solve()` (X1 to X6).** Doubles for real and imaginary part, the pivot with the largest |Re| + |Im|, the complex estimate; singular matrices as for real ones (S6h).
* **qr objects, `eigen()` above size 2.** `solve_qr()` and `eigen_pairs()` of the part `decomp`; whether a matrix counts as symmetric is decided here.
* **Complex `eigen()`, size 1 and 2 (Z1 to Z5).** Hermitian: a turn makes the element beside the diagonal real, then the real problem; the length is formed as LAPACK does, since its last bit decides signs at trace 0. Otherwise the quadratic equation in fractions, the root rounded once.

`linear.py`, in four layers (`symmetric.py` has the test for a symmetric or Hermitian matrix, one for this part and `decomp`; `kernels.py` calls the engine): reading arguments, triangular and LU arithmetic, the condition check, the 2 by 2 eigenproblem. The arrangement follows the definitions; nothing is arranged after R.

## Factorization and substitution (solve, det)
PA = LU is written as inner products. Each element of L and U is one sum, rounded once (`math.fsum`, S2). The multipliers use the reciprocal of the pivot unless it is below the smallest normal number.
* Up to order 128 this runs here: n^2 inner products. Above that `factor_lu` and `matmul` run in the engine, and substitution splits the triangle in half and multiplies blocks; only diagonal blocks of order 32 are treated in Python.
* Bound (own form): each product has relative error u = 2^-53, the sum and the subtraction one more each, so |PA - LU| <= 3u |L||U| (first order), without the factor n of Higham, theorem 9.3. The same argument gives (T + dT) x = b, |dT| <= 3u|T| for substitution. Together (A + dA) x = b with |dA| <= 9u P'|L||U|, so |x - x*| <= 9u |A^-1| P'|L||U| |x| to first order. In the engine 3u becomes about n u.
* Time O(n^3), memory O(n^2). Reserved before anything is built: 4 matrices of doubles for solve(), with b, a copy made of a packed b and the result until the call ends, 5 for det(), 10 of complex numbers for a complex solve(); test/rill-part-linear.test.ts measures that the peak stays below.
* A wide b is solved for in blocks of 65,536 numbers up to order 128. Its columns are lists of their own, five for each while the block is worked on; for order 2 they take some 260 bytes a number. The matrix is factorized again for each block, which gives the same factors.

## Condition check (round 16)
Norms are 1-norms; W is the inverse we computed, its columns in the order of the pivots; u = 2^-53.
* **One number decides (S9g).** r = 1 / (|A| est), est the published estimate for W: the start vector, at most four turns, and the alternating vector (S9, S9a, S9b). r < tol is the error, else there is a result. Where |A|, est or r would leave the range of the doubles, the inverse is made with 60-digit decimals, up to order 128. The class `_Estimate` gets the kind of sum from outside, so both use the same lines.
* **Bound.** est is a lower bound of |W|, so r is never below 1 / (|A||W|). W is the inverse of A + dA, |dA| <= 9u P'|L||U| (above; n u in place of the constant for the engine), so 1/|W| differs from 1/|A^-1| by at most |dA|. How LAPACK's own rounding moves its number isn't followed any more: up to round 15 that was done with some 460 lines, and where they left a decision open r decided anyway. test_condition.py gives the same decisions with and without them.
* **Exactly singular (S6d, S6i).** The determinant modulo 5 primes below 2^24, A scaled to whole numbers. Products are below 2^48, so sums of 32 are exact in doubles and `matmul` can do the blocks. One residue that isn't 0 proves A regular. All 0 is settled up to order 128 by an elimination in whole numbers, whose numbers take 4/27 n^3 times the bits of an element at the most, or, where n^4 times those bits passes 2 10^8, by ten more primes; above order 128 all 0 for the five counts as singular. After ten more primes, and above order 128, singular is overwhelmingly likely but not proven: it is wrong only if a determinant that isn't 0 is divisible by all the primes and the shortcut below doesn't show the matrix to be regular.
* **Shortcut (S10v).** min |Av|/|v| = 1/|A^-1| moves by at most |dA|. Factorization and two substitutions, LAPACK's and ours, are each within n u |L||U|, 6 of them with a few more for the divisions: 8(n + 2)u |L||U|. If r less this (over |A|) is >= tol, the matrix is solved at once; with tol = 0 this also proves it regular, which det() uses above order 128.
* **A pivot that came out as 0 (S6g).** `_zero_pivot` asks whether A is singular. If not, rounding made the zero: 2^-70 |A| takes its place, r is formed from those factors, and the answer is the error or a refusal, never a result.
* **Complex matrices (S6h)** ask the same questions of [Re, -Im; Im, Re]; `_judge_complex` turns r, the zero pivot and "singular" into the error, for both ways of factoring.

## det
Mantissas and exponents of the pivots are multiplied apart, so only the last step can overflow. If the elimination itself overflows, it is done again with the 60-digit decimals (up to order 128) or on the matrix scaled by a power of two. Bound: the result is the exact determinant of A + dA above, times (1 + n u). A determinant that is exactly 0 is found first and given as 0 (D4n); the rest is the product of our pivots, whatever rounding made of them (D4o).

## chol2inv
From W U = I, column by column: w_jj = 1/u_jj, w_ij = -(sum_{i<=k<j} w_ik u_kj) w_jj; then X = W W'. Bound |X - X*| <= (n + 3) u (B + B'), B = |U^-1||U||U^-1||U^-T|, to first order (Higham, section 14.2 and 14.4). Above order 128 by halves with `matmul`.

## Arguments (round 16)
* **Order (O1).** Every function reads its arguments in the order of the page's usage line. For each: evaluate it, check it, turn it into its number; then the next. What needs two of them comes last. An argument that a check has already ruled out the need for isn't evaluated.
* **Readers.** `_numbers` (a vector, factor, text or list as numbers, one warning of each kind: T2a), `_whole_number` (a size: O2), `_first_truth` / `_one_truth` (a flag that takes the first value, or has to be the only one).

## Missing and infinite numbers (round 16)
`_unknown` sorts the numbers of an argument: NA, else NaN, else a refusal for Inf, else nothing. solve(), det(), determinant() and chol2inv() ask it after all checks and before any elimination, so no elimination ever sees such a number. In solve() `_solved_with_unknowns` does this once for real and complex numbers: the solvers get finite numbers only, with a column of zeros in place of a column of 'b' that is unknown anyway; so a singular 'a' stays the error.

## diag, diag<-
Direct from the four uses. O(result). `diag<-` raises matrix and value to the higher of their types; a data frame goes column by column (G8b).

## Names, zeros, data frames (round 5)
* A single number as `a` is a 1 x 1 matrix whose only name can come from the vector; that name goes where a row name of `a` goes, to the column of the inverse (S20b).
* (A row or column of zeros has no rule of its own any more: S6d finds it.)
* `diag<-` on a data frame goes cell by cell (`_new_cell`): plain columns take the higher type; a factor looks the text up in its levels; dates keep their class (G8h to G8j).

## The lower end of the range (rounds 5 and 6)
LAPACK gives the estimate up, with the number 0, in two places: where an element of one of its vectors would pass L = 2^1022, and where the sum of the moduli of a vector passes 2^1024 = 4L (S7h). The vectors are W times u = (1/n, ...) and times the alternating a (elements 1 to 2), which are always formed, and W times one column or signs, which hang on the way taken.
* The error is certain if W u or W a itself passes a limit. That an element of W is above L isn't enough: the vectors may miss it (the reader's g1 to g3).
* The check goes on as described above if |W| |a| and the column sums of |W| stay below L, and the sum of |W| |a| below 4L.
* Both with a distance of 1/1000 and of the noise |W| |dA| |W| |a| (S7f, S7g). Between them we refuse. Only for a 2 x 2 matrix of powers of two, one per row and column, everything is exact and the limit itself can be decided (S7j).

**The order of the pivots (S7n).** The alternating vector stands in the order of our own pivots.

**Infinite results of `solve()` (S7k, S7l).** Given only where every order of the back substitution gives the same Inf and NaN (`_settled`).
`chol2inv()` near the end (C9b): a number, Inf or NaN is given only where every order of the sums gives the same one.

## eigen, size 1 and 2
**Symmetric.** With m = (a+d)/2, p = (a-d)/2 the values are m +- sqrt(p^2 + b^2), in exact fractions, with a square root of at least 120 correct bits, rounded once; the value nearer to zero is det/(other value). Each value is right to 1/2 ulp (+2^-100), each vector element to 3 ulp. Only the signs, and the order of values equal in all digits, come from the opened LAPACK routines.

**Not symmetric (round 3).** The opened routines are followed in doubles, step by step: rescale, exchange or balance by powers of two, negligible element, standard form, vectors, back. This replaces the exact rules of round 2: what R prints for r and -r and for double values is what these roundings make. Two places use a length that comes from BLAS and may differ in its last digits: the comparison of norms in the balancing, and which element of a complex vector is made real. Both are compared as our lengths, rounded once, come out (E21j; up to round 10 such a choice was refused).
Bound (E23): balancing and exchange are exact. Count, in units u = 2^-53 relative to |B|, B the balanced matrix, |.| the Frobenius norm: cs and sn are each off by at most 5 (a length of 3 roundings, a sum, a division), as a common factor and one own part, and the turn from both sides uses them twice; each new element has 2 products and a sum twice over. Together, with the last solve and scaling, we count at most 16. This is a first-order count and not a full proof; so it is tested: the largest |Bv - wv| in exact fractions was 0.18 of 16u |B| |v|. The values can be far less exact than that for a double value (about sqrt(u)), as in LAPACK.
O(1).

## What Rill must give
RVector, RList, NULL, RError, NotSupported, Closure, reserve, sess.warn as TASK.md lists, and
* `factor_lu(a)` -> `(lu, perm)`: columns with L (unit diagonal not stored) below U; row `perm[i]` of a (from 0) is row i of PA; the first of equally large pivots; a zero pivot is stored, not raised. `kernels.py` gives it, by the engine's LU.
* `force(v)`: the value of an argument not yet evaluated, v itself otherwise. Cases 65, 104, 110 and 117 need it; `joined.py` says which arguments come so.

Higham's book is named above for orientation, from memory; it wasn't opened and no step rests on it.

## Round 12

**Complex `eigen()`, not Hermitian.** `_complex_2` brings the matrix to a moderate size by a power of two, `_complex_triangle` or `_complex_full` give the values and a multiple of each vector, `_real_leader` does length and phase. Vectors come as pairs without a division, so a double value needs no huge number. Two decisions hang on rounding: which value is larger, which element is longer. Both are made only outside the bounds of Z5a and Z4b; inside, the call is refused.

## Round 13
**Is a complex matrix Hermitian? (Z2a, Z3d)** `looks_symmetric` compares on the matrix's own scale: OUT, see round 18. `_hermitian_2` takes the element below the diagonal as the user gave it and the factor separately, since that element can be 1e-300 of the others.

## Round 14
**Hermitian? (Z2c, Z2d)** One piece of code judges any list of pairs with a tolerance; `looks_symmetric` asks it for the whole matrix and for each row (since round 18 the class `_Apart`).

**An element taken for 0 (Z3e, Z3g).** `_working_unit` gives the scale zheev works on. Both questions that hang on the scale ask it: is e^2 below the smallest normal number, and is the matrix multiplied at all.

## Round 15
**Which value a vector belongs to (Z3h).** In `_hermitian_2` one number now decides both, the rounded trace: the sign of the rotation, and the order in which the two exact values are taken. Before, the exact trace chose the order of the values.

**Where nothing is rescaled (Z3i).** The refusal near the ends of the range asks `_working_unit` and the row sum whether LAPACK multiplies at all; our own limits 2^-400 and 2^400 no longer decide it.

## Round 17
**One test for symmetric and Hermitian (point 2 of ANSWERS.md, after round 17).** `looks_symmetric` takes the elements of a real or a complex matrix; conjugating a real number changes nothing, so nothing in it asks for the kind.


## Round 18 (from ANSWERS.md, after round 17)
**Symmetric or not, decided with exact numbers (Z2h to Z2k).** `_Apart` holds the pairs that differ as fractions: the squares of the lengths of the differences and of the elements. Its questions compare one sum of square roots with another, and `_compare_lengths` answers all of them. One root on each side: the squares. Two against one: squared twice. More: each root between two fractions 240 bits apart. No quotient, no scale and no order of steps is left that could matter.

**Beyond the largest double (Z2h).** The question whether the sizes add up beyond it is one more comparison of the same kind, asked first. No pair that differs means a sum of 0, so an exactly symmetric matrix needs no rule of its own.

**det() at the lower end (D4q).** `_in_doubt` is the one place that says when the pivots of a regular matrix can't be trusted; det() and determinant() both ask it. det() may still answer 0 if `_vanishes` shows that the exact determinant rounds to 0: first by a bound that costs n^2, then up to order 16 by elimination in whole numbers.
