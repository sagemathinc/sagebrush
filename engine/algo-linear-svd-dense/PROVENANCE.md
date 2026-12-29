# Sources

## Papers and books (algorithms and error bounds)
- G. H. Golub, W. Kahan, "Calculating the singular values and pseudo-inverse of a matrix", SIAM J. Numer. Anal. B 2 (1965)
  205-224: bidiagonalization by Householder reflectors.
- T. F. Chan, "An improved algorithm for computing the singular value decomposition", ACM TOMS 8 (1982) 72-83: QR first.
- G. H. Golub, C. F. Van Loan, "Matrix Computations", 4th ed., sections 5.1-5.4 and 8.6: reflectors, WY blocks, the SVD.
- P. Businger, G. H. Golub, "Linear least squares solutions by Householder transformations", Numer. Math. 7 (1965) 269-276: pivoting.
- J. J. Dongarra, D. C. Sorensen, S. J. Hammarling, "Block reduction of matrices to condensed forms for eigenvalue
  computations", J. Comput. Appl. Math. 27 (1989) 215-227: the blocked reduction.
- G. W. Howell, J. W. Demmel, C. T. Fulton, S. Hammarling, K. Marmol, "Cache efficient bidiagonalization using BLAS 2.5
  operators", ACM TOMS 34 (2008), art. 14: both products of a step in one pass over the matrix.
- J. Demmel, W. Kahan, "Accurate singular values of bidiagonal matrices", SIAM J. Sci. Stat. Comput. 11 (1990) 873-912: zero-shift
  QR, its stopping rules, the 2 x 2 SVD, and Sturm counts (used in `check/`).
- M. Gu, S. C. Eisenstat, "A divide-and-conquer algorithm for the bidiagonal SVD", SIAM J. Matrix Anal. Appl. 16 (1995) 79-92:
  the tree, deflation, the recomputed z vector.
- R.-C. Li, "Solving secular equations stably and efficiently", LAPACK Working Note 89 (1993): the fixed-weight
  iteration, the Middle Way, and switching between them after a slow step.
- Z. Drmac, K. Veselic, "New fast and accurate Jacobi SVD algorithm I, II", SIAM J. Matrix Anal. Appl. 29 (2008) 1322-1362.
- P. P. M. de Rijk, "A one-sided Jacobi algorithm for computing the singular value decomposition on a vector computer", SIAM J.
  Sci. Stat. Comput. 10 (1989) 359-371: the pivoting of the sweeps.
- H. Weyl's inequality for singular values: Golub and Van Loan, corollary 8.6.2.
- T. J. Dekker, "A floating-point technique for extending the available precision", Numer. Math. 18 (1971) 224-242: sums and products with their errors (named in `check/`).
- D. E. Knuth, "The Art of Computer Programming", vol. 2, 3rd ed.: 4.2.2, the sum of two numbers with its error (`check/`); 3.3.4, the congruential generator of
  MMIX, 6364136223846793005 z + 1442695040888963407 (the test in `bddc.rs`).
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005) 1955-1988: the sum of two numbers with its error (`check/`), a product's error by a fused multiply-add (`check/`).
- W. Kahan, "Accurate eigenvalues of a symmetric tri-diagonal matrix", Stanford report CS41 (1966): the count by signs of pivots (`check/`).
- Z. Drmac, Z. Bujanovic, "On the failure of rank revealing QR factorization software", ACM TOMS 35 (2008), art. 12 (LAPACK Working Note 176): the test for computing a
  column's norm anew, in dlaqp2.
- E. Anderson, "Algorithm 978: Safe scaling in the level 1 BLAS", ACM TOMS 44 (2017), art. 12: the source dlartg.f90 names.
- R. Schreiber, C. Van Loan, "A storage-efficient WY representation for products of Householder transformations", SIAM J. Sci. Stat. Comput. 10 (1989) 53-57: I - V T V^H.
- H. Rutishauser, "The Jacobi method for real symmetric matrices", Numer. Math. 9 (1966) 1-10: the tangent of the rotation.
- G. L. Steele, D. Lea, C. H. Flood, "Fast splittable pseudorandom number generators", OOPSLA 2014, 453-472: SplitMix64 (`tests/common`).
- G. E. P. Box, M. E. Muller, "A note on the generation of random normal deviates", Ann. Math. Stat. 29 (1958) 610-611 (`tests/common`).

Opened and compared with the code and SPEC.md while writing (from https://www.netlib.org/lapack/lawnspdf/): Demmel and Kahan
(lawn03.pdf, theorems 4, 6 and 7), Li (lawn89.pdf, section 3.2: equations 32 to 37 are `secular.rs`'s step; 2.2.3, equations 24 and 25,
the Middle Way; 3.4, the switch) and Drmac and Veselic's part I (lawn169.pdf,
section 2: propositions 2.2 to 2.4 and corollary 2.5 give SPEC.md's bound for `Jacobi`, equation 2.8 its stopping rule). Howell and
others (lawn174.pdf) was fetched, but its text layer is unreadable: the one-pass step is derived in `bidiag.rs`'s header. The
other papers and books are cited for credit, from memory, and were **not** opened: what the code takes from them comes through the LAPACK
routines below, or is common knowledge of the subject. (Ogita, Rump and Oishi's was opened later: see the checker, below.)

## LAPACK (modified BSD licence), read as Fortran source
From https://netlib.org/lapack/double/, Dec 22, 2026. The versions are those in the files' headers. Everything is rewritten in Rust, on V's columns instead of V^T's rows.

| our function | source |
|---|---|
| `bdqr.rs`: `bdsqr`, `iterate` | adapted from dbdsqr.f, LAPACK 3.2 |
| `bddc.rs`: `bdsdc`, `conquer` | adapted from dbdsdc.f, LAPACK 3.3.1. Until Dec 23, 2026 every block of one row had its sign in U; in dbdsdc.f only the last one does, and the others go by dlasd0.f and dlasdq.f to dbdsqr.f, which gives it to V. Reported by a reader who compared the signs with NumPy's; the files opened again and followed |
| `bddc.rs`: `to_other_side`, `leaf` | adapted from dlasdq.f, LAPACK 3.2 |
| `bddc.rs`: `solve`, `node` | adapted from dlasd0.f and dlasdt.f, LAPACK 3.2.2 |
| `bddc.rs`: `merge` | adapted from dlasd1.f, LAPACK 3.3.1, dlasd2.f, 3.2, and dlasd3.f, 3.2.2; the values merged at its end are the work of dlamrg.f (not adapted), and the sort after it is ours |
| `bddc.rs`: `middle` | adapted from dlasd3.f, LAPACK 3.2.2; the root finder: below; the check of z is ours |
| `rot.rs`: `lasv2`, `las2` | adapted from dlasv2.f and dlas2.f, LAPACK 3.2 |
| `bidiag.rs`: `gebd2` | adapted from dgebd2.f, LAPACK 3.3.1 (opened Dec 23, 2026), with P on V's columns; the limit of 32 columns is ours, `bidiag.rs` |
| `bidiag.rs`: `gebrd` | adapted from dgebrd.f and dlabrd.f, LAPACK 3.3.1; the one pass for both products is ours, after Howell and others |
| `house.rs`: `larfg` | adapted from dlarfg.f, LAPACK 3.3.1 |
| `svd.rs`: `svd_scaled`, `reduce` | adapted from dgesdd.f, LAPACK 3.2.1: the choice of path and the scaling; from zgesdd.f, 3.2.2 (https://netlib.org/lapack/complex16/), only the line that defines MNTHR1, the complex crossover 17/9 |

The following were **written from memory** of LAPACK, without the file open (the sweeps of `jacobi` from memory of it and of the papers together). Until Dec 23, 2026 this file didn't credit them: it called them our own or named a book. They have now been compared with the
files of LAPACK 3.12.1 (https://netlib.org/lapack/lapack-3.12.1.tar.gz, directory SRC), dlarft with that of 3.3.1:

| our function | source | what is the same, and what is not |
|---|---|---|
| `rot.rs`: `lartg` | adapted from dlartg.f90, LAPACK 3.12.1 | everything: cases, limits, formulas, names. (The older dlartg.f, which works otherwise, had been read) |
| `jacobi.rs`: `pivoted` | adapted from dlaqp2.f, LAPACK 3.12.1 | the steps, the two norms a column and the test for a new one, with 1e-8 for its sqrt(eps) = 1.05e-8; 1 - x^2 as (1 - x)(1 + x) |
| `jacobi.rs`: `jacobi`, the sweeps | adapted from dgesvj.f, LAPACK 3.12.1 | the same: row by row with de Rijk's pivoting, the tangent of the rotation, the largest cosine of a sweep, a tolerance of sqrt(dimension) u. Ours: at least 4 u, up to 40 sweeps and not 30, the stop after six idle ones, norms computed anew after each rotation, the scaling in `cosine`, the check of the vectors. Not taken: its blocks, scaled rotations and first sweeps on triangular parts |
| `secular.rs`: `root`, `quadratic`, `quadratic_far` | adapted from dlasd4.f, LAPACK 3.12.1, and Li's paper | the same: the first guesses (for the last root only the point from which dlasd4 computes its own), the choice of the nearer pole, the coefficients a, b, c, the two forms of the quadratic's root, the fixed weight and the Middle Way, the change after a step that leaves over a tenth of f (there only with a condition on f's sign), Newton's step in place of one with the wrong sign, a stop at 8 u times the sum of the terms' sizes (there with other weights). Ours: the bracket's ends, `between`, `middle`, the bound on the steps, the second stopping rule, the last root's other step. Not taken: the steps with three poles, the geometric mean and the first guess that goes with it |
| `house.rs`: `Block::load` | adapted from dlarft.f, LAPACK 3.3.1 (https://netlib.org/lapack/double/) | T column by column; V^H V is ours, one product for all. (3.12.1's dlarft halves V and T instead) |
| `house.rs`: `Block::apply` | adapted from dlarfb.f, LAPACK 3.12.1 | W = V^H C, T W, C - V W; V is written out with its zeros, so its triangle isn't treated apart |
| `house.rs`: `apply_q` | adapted from dormqr.f, LAPACK 3.12.1 | Q C from the left: the blocks from the last to the first |
| `house.rs`: `geqrf` | adapted from dgeqrf.f and dgeqr2.f, LAPACK 3.12.1 | a panel by single reflectors, then the rest by the block |
| `check/`: `count` | adapted from dlaebz.f, LAPACK 3.12.1 | the recurrence, and a pivot of zero replaced by a tiny negative one. Ours: the exponents kept apart, the use on the matrix with a zero diagonal |

The check of z (`bddc.rs`, `middle`) is ours, derived in SPEC.md.
`scalar.rs`: `dotc`, `dot4`, `cdot`, `squares` and `halves` are ours, derived in SPEC.md ("Sums along a column"): pairwise summation of blocks, which is common knowledge (T. F. Chan, G. H. Golub, R. J. LeVeque, "Algorithms for computing the sample variance", Amer. Statist. 37 (1983) 242-247;
N. J. Higham, "Accuracy and Stability of Numerical Algorithms", 2nd ed., chapter 4; both cited from memory, not opened). No library's code was opened for them. That running sums drift on constant columns was found by a review of nu.eig-rsvd, whose files began as a copy of these.
Fetched but not opened, and as far as the author knows not followed: dlasq1 to dlasq5, dgejsv.

The licence asks that its notice stay with derived source: it is in LICENSE-LAPACK.txt, whole
(the file LICENSE of LAPACK 3.12.1; that of https://netlib.org/lapack/LICENSE.txt differs only in ending its years with 2013 and not 2023).

## Small loops in the tests and the checker
- `tests/common`, `Rng`: SplitMix64, written from memory and compared with S. Vigna's splitmix64.c (https://prng.di.unimi.it/splitmix64.c, public domain): the same steps and constants.
- `tests/common`, `gauss`: Box and Muller's formula with the cosine, from memory. `bddc.rs`, `the_certificate_holds`: MMIX's generator, from memory, not compared with the book.
- `check/`, `Dd`: written from memory. No library's code for sums of two doubles (QD or any other) was opened, before or since. Compared on Dec 23, 2026 with Ogita, Rump and Oishi's paper
  (https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf), the steps are its algorithms: `add` is 3.1, TwoSum (Knuth's), with the error added to `lo` as in 4.1, Sum2s; `add_prod` is 3.5, TwoProductFMA, and with `add` 5.3, Dot2, except that the two errors go into `lo` one after the other;
  `add_prod3` is that for (a b) c, plus the error of a b times c, which is ours. The bound `most` is ours, derived in its comment.
- No source that isn't free (Numerical Recipes, GSL, ...) was opened for any loop of this pack.

## Front ends
- NumPy 2.5.1 (`numpy/linalg/_linalg.py`) and SciPy 1.18.1 (`scipy/linalg/_decomp_svd.py`), both BSD: Python source
  and docstrings **read, not adapted**. Taken from them: 0/0 as an infinite cond, and the shapes and errors for empty input. Run as black boxes for everything else.
- MATLAB documentation: https://www.mathworks.com/help/matlab/ref/ pages cond.html and double.svd.html. That
  svd gives NaN for NaN and Inf (cond was not in that session): the repository's record of a session in real MATLAB
  (`.growth/2026-11-04-matlab-svd-nonfinite.json`).
- R manual: https://stat.ethz.ch/R-manual/R-devel/library/base/html/svd.html, and .../base/html/kappa.html ("the ratio of the
  largest to the smallest non-zero singular value"). The svd page also says that missing, NaN or infinite values
  are an error. R 4.3.3 was run as a black box in earlier rounds. Three rules come from those runs only, because the help pages don't have them: an extent of zero is refused ("a dimension is zero"),
  by svd and kappa; kappa of a zero matrix is 0, with a warning; kappa of [[1e300, 1e65], [1e65, 0]] is 1. No R was run for this version, and no R source was ever read.

## Numbers
- `tests/fixed_values.txt` is written by `tools/gen_fixed.py` with mpmath 1.3.0 (60 digits; every case multiplied out again there); the numbers of the test in `src/rot.rs` by `tools/gen_two.py` (400 digits). The closed forms in `tests/fixed_values.rs` (the bidiagonal matrix of ones, min(i, j))
  are derived in the comments beside them, by the sum of two sines. The signs there were read off NumPy 2.5.1, run as a black box.
- `tests/mp_cases.txt` is written by `tools/gen_mp.py` with mpmath 1.4.1. Constants in `rot.rs` are powers of two: 2^-511, 2^510.5
  and 2^1022. The crossovers 25, 11/6 and 17/9 are LAPACK's; the block sizes were measured.
