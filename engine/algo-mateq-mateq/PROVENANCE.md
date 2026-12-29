# Sources

No source of SLICOT, Octave, R, Sage or any clean-room black box was read. No safety filter stopped any part of the work.

## Opened before or while src/ was written (Dec 23, 2026)

Papers:
- P. Benner, A. J. Laub, V. Mehrmann, "A collection of benchmark examples for the numerical solution of algebraic Riccati equations I: continuous-time case" (SPC 95-22) and
  "II: discrete-time case" (SPC 95-23), TU Chemnitz-Zwickau 1995: the examples' formulas and printed norms, used in bench/arex.py. The pages were read as images. The start (the prolog) of the Fortran
  in the appendix of 95-23 was displayed for a moment; no code of it was used. Example 4 of 95-22 prints a "9" at (3,7) of Q without a partner; it is read as 0, and the printed ||X|| then agrees.
- A. J. Laub, "A Schur method for solving algebraic Riccati equations", IEEE Trans. Automat. Control 24 (1979) 913-921: sections II to IV, a scan with a poor text layer. CARE's start.
- Z. Bai, J. W. Demmel, "On swapping diagonal blocks in real Schur form", LAPACK Working Note 54: the direct swap (poor text layer).
- T. Li, E. K.-W. Chu, W.-W. Lin, P. C.-Y. Weng, "Solving large-scale continuous-time algebraic Riccati equations by doubling", section 2, equation (2): the recursion of the doubling algorithm (SDA), which they cite from Chu, Fan, Lin and Wang.
- E. Elmroth, F. Gustavson, I. Jonsson, B. Kagstrom, "Recursive blocked algorithms and hybrid data structures for dense matrix library software", SIAM Review 46 (2004) 3-45, sections 5.1 and 5.2: recursive splitting of triangular Sylvester equations.
- E. Carson, Y. Ma, "Adaptive accuracy-driven splitting in Ozaki matrix multiplication and application to block LU factorization", arXiv:2611.03158 (2026), section 2.1 only: Ozaki's splitting of a product into products without rounding errors.
- N. J. Higham, "Perturbation theory and backward error for AX - XB = C", BIT 33 (1993) 124-136: searched for the definition of the residual and sep, not read through.

Downloaded, not read (nothing used): arXiv 2005.08288, 1509.02015, 1905.10574, 2503.03456, 2409.13313, LAPACK Working Note 75; I. Jonsson's thesis was only searched for a few words.

Source code under the modified BSD licence:
- SciPy 1.18.1, `scipy/linalg/_solvers.py`, from the wheel, read whole. LICENSE-SCIPY.txt.
- LAPACK, https://netlib.org/lapack/double/dtrsyl.f, the part for two matrices that are not transposed. LICENSE-LAPACK.txt.
- `la.eig-dense` (this project): `small.rs`, `blas.rs`, `zutil.rs`, `types.rs`; parts of it are adapted from LAPACK 3.12.0, as its PROVENANCE.md says.

## Opened after the code was written, to compare it (same day)

A first version of the loops marked (*) below was written without a source open. Each was then compared with the source named. The comparison changed no executable line; it corrected this file and comments.

- LAPACK 3.12.0, SRC/ of https://distfiles.macports.org/lapack/lapack-3.12.0.tar.gz (sha256 ba4ffbf6551b4a2cb9c82cd87f74e7c4c91cb02f9e9062bf3a94d470cda587df; netlib.org had no such file under the address tried): dlasy2.f, dlaexc.f, dtrexc.f (part), dtrsen.f (the loop that collects the blocks), dtrsyl.f (no-transpose case), dgetrf.f, dgetf2.f, dgetrf2.f, dgetrs.f, dgetc2.f, dgesc2.f, dpotf2.f, dlange.f, dlassq.f90. LICENSE-LAPACK.txt is its LICENSE.
- T. J. Dekker, "A floating-point technique for extending the available precision", Numer. Math. 18 (1971) 224-242 (gdz.sub.uni-goettingen.de, PPN362160546_0018, LOG_0023; page images): sections 7 and 8.
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005) 1955-1988: algorithms 3.1 (Knuth's two-sum), 3.2 (split), 3.3 (Veltkamp's product).
- M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", ACM TOMS 44 (2017) no. 2: algorithms 1, 2, 5, 10, 17.
- Y. Hida, X. S. Li, D. H. Bailey, the paper on the QD library: section 3.5 (long division).
- K. Ozaki, T. Ogita, S. Oishi, S. M. Rump, "Error-free transformations of matrix multiplication by using fast routines of matrix multiplication and its applications", Numer. Algorithms 59 (2012) 95-118 (Rump's page at tuhh.de; page images): equations (9) to (12).
- V. Simoncini, "Computational methods for linear matrix equations", SIAM Review 58 (2016) 377-441: algorithm 2 (Bartels and Stewart) and section 5.1 (one Schur form for the Lyapunov equation).
- F. Poloni, "Iterative and doubling algorithms for Riccati-type matrix equations: a comparative introduction", arXiv:2005.08903: equations (9) (repeated squaring), (33) (SDA), (46) (Newton's method for CARE), and Lemma 1 (Cayley transform). Opened again on Dec 25 (arXiv's HTML) for (43) to (45): the sign function method for CARE and its scaling, which he credits to Roberts, Denman and Beavers, and Byers.
- M. M. Konstantinov, P. H. Petkov, N. D. Christov, "Perturbation analysis of the discrete Riccati equation", Kybernetika 29 (1993) 18-29: equation (8), the derivative of the DARE, and equation (20), the norm of the inverse Lyapunov operator, with credit to Gahinet and others.
- C.-H. Guo, A. J. Laub, "On a Newton-like method for solving algebraic Riccati equations": algorithm 1.1.
- P. Arbenz, "Lecture notes on solving large scale eigenvalue problems": section 7.6, algorithm 7.3 (inverse iteration).
- G. Marsaglia, "Xorshift RNGs", J. Stat. Softw. 8 (2003) no. 14: `xor64`. S. Vigna, arXiv:1402.6246: figure 1 (algorithm A0) and table IV (the multiplier M32).
- G. Steele, S. Vigna, arXiv:2001.05304: names 6364136223846793005 as the multiplier of Knuth's MMIX generator.

## Cited for credit, not opened

No freely available copy was opened of these, so nothing was compared with them. Their bibliographic data were checked against crossref.org, except for Knuth's book.

R. H. Bartels, G. W. Stewart, "Algorithm 432", CACM 15 (1972) 820-826 (the method for AX + XB = C); G. Kitagawa, Int. J. Control 25 (1977) 745-753 (X = F X F^T + S); S. J. Hammarling, IMA J. Numer. Anal. 2 (1982) 303-323 (not implemented);
E. K.-W. Chu, H.-Y. Fan, W.-W. Lin, C.-S. Wang, Int. J. Control 77 (2004) 767-788 (SDA for DARE); D. L. Kleinman, IEEE TAC 13 (1968) 114-115 (Newton's method);
G. Hewer, C. Kenney, SIAM J. Control Optim. 26 (1988) 321-344 and P. Gahinet, A. Laub, C. Kenney, G. Hewer, IEEE TAC 35 (1990) 1209-1217 (sensitivity of the stable Lyapunov equations; SPEC.md proves the fact it uses); D. E. Knuth, TAOCP vol. 2 (two-sum) and its MMIX supplement (the multiplier).

## Where each loop comes from

(*): first written without a source open, then compared with the one named. "Adapted from" is said wherever the steps are those of the file, whether or not it was open at the time.

| code | origin |
|---|---|
| src/trisyl.rs, `rec` | the splitting of Elmroth and others, section 5; the Stein case by the same argument, ours |
| src/trisyl.rs, `leaf` | **adapted from dtrsyl.f, LAPACK 3.12.0**, no-transpose case: columns of S from the left, rows of R from the bottom, the pivot floor SMIN = eps max. The small Kronecker systems are set up as in **dlasy2.f**. Ours: the Stein case, blocks that are not standardized, scaling by powers of 2 with an integer exponent instead of SCALE |
| src/trisyl.rs, `small_solve` (*) | **adapted from dlasy2.f, LAPACK 3.12.0** (its 4 x 4 case): complete pivoting, a pivot below SMIN replaced by SMIN, back substitution, the columns' permutation undone. Different: one loop for orders 1, 2 and 4, the first of equal pivots instead of the last, a pivot equal to SMIN counts as small, no SCALE, the least pivot is returned |
| src/trisyl.rs, `sep`, `mixed` (*) | inverse iteration, algorithm 7.3 of Arbenz's notes with shift 0, on M M*. Ours: the estimate taken after each half step, the stopping rule, `adjoint` by reversal. The start is a linear congruential sequence: multiplier of Knuth's MMIX generator (Steele and Vigna), increment 1442695040888963407 (Wikipedia, "Linear congruential generator", gives it with that multiplier; any odd number would do), seed floor(2^64 / golden ratio), computed |
| src/linear.rs (*) | the steps of algorithm 2 in Simoncini's survey (Bartels and Stewart), with A = U R U^H instead of A^H, so rows are solved from the bottom; one Schur form for A and A^H as in her section 5.1. The reversal that does it, balancing, the choice between two solutions, and refinement: put together here |
| src/reorder.rs, `swap` | Bai and Demmel's direct swap, following `swap` in la.eig-dense's small.rs, **adapted from dlaexc.f, LAPACK 3.12.0**: the small Sylvester system, the test 10 eps max on a copy. Ours: one code for real and complex, Gram-Schmidt instead of reflections; blocks of order 1 are tested too (dlaexc rotates them without a test); no floor for the test and no standardization afterwards |
| src/reorder.rs, `to_front` (*) | **adapted from dtrsen.f, LAPACK 3.12.0**, the loop that collects the selected blocks, with the moves of dtrexc.f |
| src/care.rs | Laub's method, sections II to IV of his paper; elimination of E and S by substitution |
| src/dare.rs, `doubling` | the recursion (2) of Li, Chu, Lin and Weng; the same as (33) in Poloni's paper. The shift tau and its values: derived here |
| src/riccati.rs, `balanced`, `hermitian_enough` | **adapted from `_solve_continuous_are`/`solve_continuous_are` and `_are_validate_args` in scipy/linalg/_solvers.py, SciPy 1.18.1**: the matrix that is balanced, the symmetrized exponents, the test 100 ulp. Ours: E eliminated first, the scaling of inputs and of the cost |
| src/riccati.rs, `newton`, `evaluate`, `refine` (*) | Newton's method: CARE as (46) in Poloni's paper and algorithm 1.1 of Guo and Laub; DARE with the derivative (8) of Konstantinov and others. Derived here: the residual that is stationary in K, the certificate and its proof (SPEC.md), the coordinates of P, the numbers measured in them (`Loop::inverse_norm`), X as a sum of two, the rounding estimates, `finish` (errors in the given coordinates), the error of the gain and `Checked` (SPEC.md, "The gain") |
| src/riccati.rs, `plain`, `inputs`, `invert_e` | derived here: the scaling from the scalar equation's solution; Newton's iteration for the inverse, with the residual in twice the working precision |
| src/acc.rs | slices as in arXiv:2611.03158, section 2.1; the number of bits is (11) of Ozaki and others, and the sum of three exact and three rounded products is their (10) with k = 3 (an earlier version of this file called that shape ours). `two_sum` (*): algorithm 3.1 of Ogita, Rump and Oishi. `plus`: Dekker's `add2`, with two-sum. Ours: the factor 1.5 in sigma, the error bound carried along (SPEC.md, "Rounding") |
| src/dense.rs, products | `dsub_mul` and `zsub_mul` follow the GEMM wrappers in la.eig-dense's blas.rs and zutil.rs; `exponent` and `ldexp` its types.rs |
| src/dense.rs, `Lu` (*) | **adapted from dgetrf.f (blocks), dgetf2.f (the panel) and dgetrs.f, LAPACK 3.12.0**. Different: rows are swapped at once in all columns, the pivot divides instead of its reciprocal multiplying, no recursion in the panel, the solves are blocked here |
| src/dense.rs, `cholesky` (*) | **adapted from dpotf2.f, LAPACK 3.12.0**, UPLO = 'L' |
| src/dense.rs, `fro`, `norm1` (*) | written here; the norms of dlange.f, but scaled by the exponent of the largest entry, not as dlassq.f90 does |
| src/types.rs | written for this pack; `balance_powers` calls la.eig-dense's `gebal` |
| check/src/lib.rs, `Dd` (*) | Dekker's `add2` (with two-sum: algorithm 5 of Joldes and others), `mul12` and `mul2`; division with three quotients as in section 3.5 of the QD paper, on two words |
| check/src/lib.rs, `eliminate` (*) | **adapted from dgetf2.f and dgetrs.f, LAPACK 3.12.0**, in double-double |
| check/src/lib.rs, `riccati` (*) | stability: Lemma 1 (with tau = 1/h) and the squaring (9a) of Poloni's paper. The estimate of the rounding errors of the loop, and how it is carried through the squarings: derived here. Nothing taken from src/ |
| check/fixed_values.py, check/round3_values.py, check/round4_values.py, bench/scales.py | references by mpmath: Kronecker systems; the sign function method, (43) to (45) of Poloni's paper, scaled by norms (any positive factor gives the same limit; the results are checked by the residual and the closed loop, in scales.py only by agreement with SciPy); the doubling algorithm as in src/dare.rs's row. round4_values.py: scalar equations by the formula for quadratic equations. The formulas for the error fields are those of SPEC.md, written again |
| bench/unstable.py, bench/scalar.py | our own; the families of the first are a reviewer's, built again. References: bench/exact.py for the first; for scalar equations, by mpmath, the formula for quadratic equations in 3,500 digits |
| check/fields_values.py | the numbers of tests/fields.rs, by the methods of check/fixed_values.py in 150 digits |
| bench/points.py, examples/refusals.rs | our own. References: the formula for quadratic equations in 120 digits, the doubling algorithm of src/dare.rs's row in 60 digits, a linear system in 60 digits (mpmath). The normal numbers of the second are made by Box and Muller's formula from the generator of tests/common/mod.rs |
| bench/refused.py | our own; its reference is the doubling algorithm of src/dare.rs's row, written again with mpmath |
| tests/fixed.rs, `published_examples` | closed forms of CAREX 1, 2, 9, 11 and DAREX 1, 3, 5, 12 in the two reports by Benner, Laub and Mehrmann |
| check/examples/fuzz.rs | our own; the generator is Marsaglia's `xor64` |
| tests/common/mod.rs (*) | Marsaglia's `xor64` (shifts 13, 7, 17), its output multiplied by Vigna's M32. This is not the generator xorshift64* that Vigna recommends (12, 25, 27) |
| bench/exact.py | our own: refinement in fixed-point integers of 400 bits, with SciPy's Schur forms as the approximate inverse |

## Black boxes

SciPy 1.18.1 and NumPy 2.5.1 were run for comparison: bench/stress.py, large.py, run_arex.py, times.py, rcond.py, points.py, and bench/probe_scipy.py for singular and empty input.
mpmath 1.3.0 does the arithmetic of the reference in bench/extreme.py, scalar.py and refused.py, and of the reviewers' scripts, which are not part of the pack; Newton's method in it is ours.
