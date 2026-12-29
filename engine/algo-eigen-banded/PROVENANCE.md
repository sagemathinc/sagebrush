# Sources

## Read
- N. J. Higham, Accuracy and Stability of Numerical Algorithms, 2nd ed., SIAM 2002: section 9.5 (Thm 9.11 and after), 9.6
  (Thm 9.12 to 9.14), 11.1.4 (Alg. 11.6, Thm 11.7), 12.1 (Thm 12.1), 13.1 (Alg. 13.3), 15.3 (Alg. 15.4, (15.6)). Read in a PDF copy
  found at pages.stat.wisc.edu; only these sections.
- N. J. Higham, Bounding the error in Gaussian elimination for tridiagonal systems, SIAM J. Matrix Anal. Appl. 11 (1990) 521-530
  (author's eprint): sections 1, 2.
- H.-r. Fang, D. P. O'Leary, Stable factorizations of symmetric tridiagonal and triadic matrices, SIAM J. Matrix Anal. Appl. 28 (2006)
  576-595: section 4.1 (growth of Bunch's strategy).
- W.-C. Yueh, Eigenvalues of several tridiagonal matrices, Applied Mathematics E-Notes 5 (2005) 66-74: Thms 1 to 5 and (12).
- MATLAB documentation, page `spdiags` (R2026b), read only through a summary with its examples (the site refused a
  direct download on 2026-12-25), so the two MATLAB rows of SPEC.md rest on that summary and on the page's three example matrices, which are tests; SciPy documentation of
  `spdiags`, `solve_banded`, `solveh_banded` (layouts and examples).
- For the table in MERGE.md only, through a fetch tool on 2026-12-26: MATLAB documentation, pages `spdiags`, `mldivide`, `condest`; documentation pages of the R
  packages limSolve (`Solve.tridiag`, `Solve.banded`, `Solve.block`) and Matrix (`bandSparse`). No code was read, nothing was run.
- Opening comment of SOLVEBLOK (netlib pppack `slvblktext.f`): the block description (rows, columns, elimination steps).
  Its code was **not** read, since the file names no licence.

## Named by the entry, not read
The text could not be obtained or wasn't needed; nothing here relies on it beyond the name of a method.
- M. F. Hutchinson, F. R. de Hoog, Numer. Math. 47 (1985) 99-106: only the abstract was seen (central bands of the inverse of a
  banded matrix). The recursion is derived below.
- C. de Boor, R. Weiss, ACM TOMS 6 (1980) 80-87; J. R. Bunch, L. Kaufman, Math. Comp. 31 (1977) 163-179 (Bunch's
  tridiagonal strategy was taken from Higham instead); G. H. Golub, C. F. Van Loan, Matrix Computations; LAPACK Users' Guide.

Inverse band: with A = LL', M = L diag(L)^-1 and D = diag(L)^2, Z = A^-1 satisfies Z M = M^-T D^-1, which is upper
triangular with diagonal 1/D. Column j of that, rows i >= j: Z[i,j] = [i = j]/D[j] - sum_{k > j} Z[i,k] M[k,j]. For i <= j + w all Z[i,k] needed
have |i - k| <= w, so the band is closed under the recursion from the last column to the first.

## Adapted code (LAPACK from netlib.org/lapack/double, version as each file states it; licence: LICENSE-LAPACK.txt)
| our function | file |
|---|---|
| `lu.rs` `BandLu::factor`, `solve` | adapted from dgbtf2.f 3.2, dgbtrs.f 3.2 |
| `chol.rs` `BandChol::new` | adapted from dpbtf2.f 3.3.1 |
| `chol.rs` `BandChol::solve` | the two band substitutions that dpbtrs.f 3.3.1 does by dtbsv.f (reference BLAS, netlib.org/blas); see below |
| `tri.rs` `TriLu`, `batch_solve` | adapted from dgttrf.f 3.2, dgtts2.f 3.2 |
| `tri.rs` `SpdTri` | adapted from dpttrf.f 3.3.1; `solve` has the steps of dptts2.f 3.3.1, see below |
| `num.rs` `norm1_estimate` | adapted from dlacn2.f 3.2, with Higham's test for parallel sign vectors |
| `num.rs` `refine` (used by `solve_refined`, `solve_checked`) | stopping rule adapted from dgbrfs.f 3.2; the residual is ours (doubled precision) |
| `eig.rs` `Scaled::count` | adapted from dlaebz.f 3.3.1 (the count loop) |

dptts2.f, dpbtrs.f, dpttrs.f and dtbsv.f were compared with our code in round 4, after it was written: `SpdTri::solve` does the same operations in the same order as
dptts2.f, `BandChol::solve` those of dtbsv.f but for the order of one sum. The earlier rounds left no note whether these files had been read, so they are named here.

Read, not adapted: dgtsv.f, dgbcon.f, dgtcon.f, dstebz.f (calling conventions; (lo, hi] as interval).

## Own derivations
Boosted pivots and the checked solves in `bordered.rs` and `block.rs`, `tridiag_inverse_band`, the folded order of `cyclic.rs`, the test
1/||S^-1|W| of the small matrix, the shape test and storage of `abd.rs`: arguments in SPEC.md. TwoSum and the product error by fused multiply-add
are standard; the loss when a product underflows is in SPEC.md.

## Black boxes
SciPy 1.18.1 (dia_matrix, dgtsv, dptsv, solve_banded, solveh_banded, eigvalsh_tridiagonal) and NumPy 2.5.1 (FFT, eigvalsh), called
from check/. mpmath for logarithms and eigenvalues in 40 digits. No GPL or LGPL program was used.
