# Sources

## Papers and books
Opened while writing (the last entry: afterwards):
- G. Quintana-Orti, X. Sun, C. H. Bischof, "A BLAS-3 version of the QR factorization with column pivoting", SIAM J. Sci. Comput. 19 (1998) 1486-1494, as LAPACK Working Note 114 (https://www.netlib.org/lapack/lawnspdf/lawn114.pdf):
  sections 2 and 3, the block algorithm.
- Z. Drmac, Z. Bujanovic, "On the failure of rank-revealing QR factorization software - a case study", ACM TOMS 35 (2008), art. 12, as Working Note 176 (lawn176.pdf): sections 2 and 3, the failures, example 2.1 (a test here), table 3 and
  the formula with the norm since the last computation (equation 15), which `qrcp.rs`'s sum of squares follows.
- G. Quintana-Orti, E. S. Quintana-Orti, A. Petitet, "Block-partitioned algorithms for solving the linear least squares problem", Working Note 113 (lawn113.pdf), introduction: the method of xGELSY.
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005) 1955-1988, and M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", ACM Trans. Math. Softw. 44 (2017), article 15res:
  opened on Dec 23, after `Dd` in check/ was written, and **compared afterwards**, step by step (until then this file named only Dekker, Numer. Math. 18 (1971), not opened, without an algorithm; from what its author wrote `Dd` isn't recorded, and the QD library wasn't opened for the comparison). Each step is one of theirs, but for the two differences named in the last row:

  | `Dd` | the first paper | the second paper |
  |---|---|---|
  | `add`: s, b and the error of s = self.0 + x | Algorithm 3.1, TwoSum (they credit Knuth) | Algorithm 2, 2Sum (Knuth, Moller), with a and b exchanged. Not Dekker's Fast2Sum, their Algorithm 1, which needs one term no smaller than the other |
  | `add`: the errors are added up in self.1 | Algorithm 4.1 | |
  | `add_prod`: p = a b and its error by a fused multiply-add | Algorithm 3.5, TwoProductFMA | Algorithm 3, Fast2Mult |
  | `add_prod` for each pair, then `get` | Algorithm 5.3, Dot2, **with two differences:** it starts from 0 or from one number, not from the first product; and the sum's and the product's error are added to self.1 one after the other, where Dot2 adds their sum | |

Cited for credit or for a theorem, **not opened**:
- G. H. Golub, "Numerical methods for solving linear least squares problems", Numer. Math. 7 (1965) 206-216.
- P. Businger, G. H. Golub, "Linear least squares solutions by Householder transformations", Numer. Math. 7 (1965) 269-276: the pivoting.
- C. H. Bischof, "Incremental condition estimation", SIAM J. Matrix Anal. Appl. 11 (1990) 312-322: the formulas came through LAPACK's zlaic1.
- W. Kahan, "Numerical linear algebra", Canad. Math. Bull. 9 (1966) 757-801: the matrix (its form taken from Working Note 176).
- G. H. Golub, C. F. Van Loan, "Matrix Computations", 4th ed., chapter 5; A. Bjorck, "Numerical Methods for Least Squares Problems", SIAM 1996, chapter 2 (the entry's references).
- N. J. Higham, "Accuracy and Stability of Numerical Algorithms", 2nd ed., SIAM 2002, chapters 8 and 19: the backward errors SPEC.md assumes. Theorem numbers are those of this edition (8.5, 19.2, 19.3, 19.4).
- P.-A. Wedin, "Perturbation theory for pseudo-inverses", BIT 13 (1973) 217-232; C. Eckart, G. Young, Psychometrika 1 (1936) 211-218.
- A. Ben-Israel, T. N. E. Greville, "Generalized Inverses", 2nd ed., Springer 2003, section 1.6: the pseudoinverse from a full-rank factorization (tools/gen_exact.py; the test compares solutions, so an error there would show).
- M. R. Hestenes, "Inversion of matrices by biorthogonalization and related results", J. SIAM 6 (1958) 51-90 (check/, `singular_values`: one-sided Jacobi); H. Rutishauser, "The Jacobi method for real symmetric matrices", Numer. Math. 9 (1966) 1-10 (there: the tangent of the rotation).
- R. L. Smith, "Algorithm 116: Complex division", Comm. ACM 5 (1962) 435: `quotient` in src/tz.rs, the branch for a complex divisor.
- R. Schreiber, C. Van Loan, "A storage-efficient WY representation for products of Householder transformations", SIAM J. Sci. Stat. Comput. 10 (1989) 53-57: I - V T V^H, the blocks of src/house.rs, which came through LAPACK's dlarft and dlarfb (below).
- G. L. Steele, D. Lea, C. H. Flood, "Fast splittable pseudorandom number generators", OOPSLA 2014, 453-472: SplitMix64, `Rng` in tests/common. The same steps and constants as in la.svd-dense's tests/common, whose PROVENANCE.md says they were compared with S. Vigna's splitmix64.c (public domain).

## LAPACK (modified BSD licence, LICENSE-LAPACK.txt), read as Fortran source
From https://www.netlib.org/lapack/double/ and .../complex16/, Dec 22, 2026; the files say version 3.3.1. (The rows for `Block` and `apply_q` name other files: they are la.svd-dense's, below.) The licence is the file LICENSE of LAPACK 3.12.1, by way of la.svd-dense; compared on Dec 23 with https://www.netlib.org/lapack/LICENSE.txt, which differs only in the years, 2013 there and 2023 here.

| our function | |
|---|---|
| `geqp3` (`src/qrcp.rs`) | the loop over blocks adapted from dgeqp3.f, the step within a block from dlaqps.f, both LAPACK 3.3.1. Ours: the kept norms (`Norms`: Drmac and Bujanovic's sum of squares, the size of the errors, the one rule for computing anew), the norms taken ahead of a block's end, and the multiplying up of tiny remainders |
| `extend` (`src/rank.rs`) | adapted from zlaic1.f, LAPACK 3.3.1, step by step (dlaic1.f was compared) |
| `estimate` (`src/rank.rs`), `rank_by_condition`, `Cod::new`, `Cod::solve` (`src/cod.rs`) | the rank loop and the order of the steps adapted from dgelsy.f, LAPACK 3.3.1 |
| `tzrzf`, `small_factor`, `apply_block`, `Rz::apply` (`src/tz.rs`) | adapted from dtzrzf.f, dlatrz.f, dlarzt.f and dlarzb.f, LAPACK 3.3.1, on the conjugate transpose |
| `larfg` (`src/house.rs`) | adapted from dlarfg.f, LAPACK 3.3.1, by way of la.svd-dense (below) |
| `Block::load` (`src/house.rs`) | adapted from dlarft.f, LAPACK 3.3.1, by way of la.svd-dense: T column by column. V^H V by its own function (`gram` and `minus_gram`) is ours |
| `Block::apply` (`src/house.rs`) | adapted from dlarfb.f, LAPACK 3.12.1, by way of la.svd-dense: W = V^H C, T W, C - V W; V is written out with its zeros |
| `apply_q` (`src/house.rs`) | adapted from dormqr.f, LAPACK 3.12.1, by way of la.svd-dense: Q C from the left, the blocks from the last to the first; for Q^H C from the first |
| `SvdRule::cut` (`src/svdjoin.rs`), the rank rules Gelsd and Gelss | from the description of RCOND in the heads of dgelsd.f and dgelss.f, LAPACK 3.2.2 (documentation; read on Dec 23, only the comment lines): S(i) <= RCOND S(1) counts as zero, and RCOND < 0 means machine precision. That gelsd does so for 0 and for 1 and more too was observed (SPEC.md) |

Read, not adapted: dlaqp2.f (the test before a norm is computed anew, and its threshold); zlaqps.f (where it conjugates). Fetched, not read: dlarz.f, dormrz.f, zgelsy.f.

## The pack la.svd-dense (same authors and licence)
`types.rs`, `scalar.rs` and `house.rs` are taken from it with small changes (so a defect there is one here). `house.rs` is adapted from LAPACK: its PROVENANCE.md, at hash **0f9cac03fd639880**, names dlarfg, dlarft, dlarfb and dormqr for what is used here (the rows above). It says that all but
`larfg` were written from memory of LAPACK and compared with those files later; earlier texts there, and here until Dec 23, named dlarfg alone. Nobody is recorded as having opened them for this pack. Round 2 took the fixes of its hash **c059966255fe04f8**, which was still under review: `C64::recip` with scaling, `nrm2` keeping a NaN,
the matrix product in pieces with the cancel check between them, `larfg` rescaling above 1e290 too, and their unit tests. Not taken: `Ctx::fallback` (for its iterations) and its error texts. Ours: Q^H, `gram` and `greater`.

**Sums along a column** (`src/scalar.rs`: `dotc`, `dotc_long`, `dot_block`, `dot4_long`, `cdot_long`, `half`, `squares` and `nrm2`, `halves`, and the unit test `long_sums_of_equal_terms`) are taken from one file that the author of la.svd-dense wrote on Dec 23, 2026 for the packs that share `scalar.rs` (sha256 09cfa00e2ec35275...; in la.svd-dense from hash **a56747578062d9af** on), unchanged but for the name of the error type in `halves`, and, since round 7, a question to `cancel` there and more cases in the unit test (the complex product; proposed by a reviewer). What its notes say:
- *Origin.* Pairwise summation is common knowledge (T. F. Chan, G. H. Golub, R. J. LeVeque, "Algorithms for computing the sample variance: analysis and recommendations", Amer. Statist. 37 (1983) 242-247; N. J. Higham, "Accuracy and Stability of Numerical Algorithms", 2nd ed., chapter 4), cited from memory, not opened. The code was written from the bound below; no library's code was opened for it or followed. The loop over one block is the `dotc` that was here before.
- *Bound.* A term that goes through k roundings is off by at most k u, to first order. Real: 1 for the product, at most 63 in its lane, 2 to join four lanes, 3 for a remainder (then the lane has at most 62): at most 68. Pairwise: d = ceil(log2(ceil(n / 256))) more. So |error| <= (68 + d) u |a|^T |v|; for n = 10^7, 84 u.
  Complex (`cdot`: 128 terms a lane), each part: (130 + d) u times the sum of the products' sizes. A long product: about (256 + 64 + d) u, and (256 + 128 + d) u where the engine multiplies, which takes a complex product as a real one with twice as many terms.
  The sum of squares in `nrm2` (counted here in round 7): 1 for the square, 7 in its lane, 3 to join eight lanes, at most 63 for the groups of 64, then the halvings: 74 + d, d = ceil(log2(ceil(n / 4096))); 75 + d for complex entries.

`minus_gram` (`src/house.rs`) is ours: the same halving, over the groups of 32 rows that `gram` had. Since round 7 each group's product is computed in an array of its own and then subtracted, as a reviewer proposed; before, a small product subtracted its terms one by one.
*Count:* 1 for the product, 31 in the group, up to 128 groups, 1 for each halving: 160 + d, d = ceil(log2(ceil(m / 4096))). A complex term meets one more rounding in its product and, where the engine multiplies (which takes a complex product as a real one with twice as many terms), 32 more in the group: 192 + d is the bound the test uses.

`gemm_small` (`src/scalar.rs`), the plain triple loop for products of at most 2000 operations, came with la.svd-dense's scalar.rs. Its groups of 32 terms are ours, derived here in round 7: blocked summation with two levels (Higham, chapter 4, as above, not opened). *Count:* 1 for the product, 31 in the group, at most 63 groups since k <= 2000: 95; complex: 96. No other code was opened for it.
## Ours
- `solve_upper` and `solve_lower` (`src/tz.rs`), the blocked triangular solves: substitution by columns within a block of 32 or 64 rows, then one matrix product for the other rows.
- `check/`: every check is written for this pack; numbers with exponents of their own are an idea of the pack la.precond's check/, written anew; `singular_values` is Hestenes' method with de Rijk's exchanges (a pair goes in the order of its norms; P. P. M. de Rijk, SIAM J. Sci. Stat. Comput. 10 (1989) 359-371, not opened). Its stopping rule was wrong until Dec 23:
  a sweep that had exchanged two columns could count as the last. The correction, and the test on all 3 x 3 matrices of entries -1, 0, 1, are from check/ of the pack **nu.la-strong-rrqr-id** (same project), which had taken this function over and found the defect.

## R's factorization with dependent columns last: the first version was discarded
Up to hash aacd7f3dbf2ddfca, `src/limited.rs` held a function whose author said that a rule in it came partly **from memory of R's own Fortran routine, which is under the GPL**. So that function was discarded, with SPEC.md's sentences on its rule, and written anew on Dec 23, 2026 by another worker, who had not seen
it or its description, and worked from a copy of the pack in which both were left out. The new `qr_dependent_last` is made from:
- (a) the sections Description, Usage, Arguments and Value of R's manual page `qr` (the Examples were not printed);
- (b) outputs of R 4.3.3: the calls in `tools/r_rule.R` and `tools/r_norms.R`, their results in `tests/r_rule.txt` and `tests/r_norms.txt`. SPEC.md says which call shows which part of the rule, and what they can't show;
- (c) this pack's `larfg`, `Block`, `nrm2` and `greater`. `reflect`, which gives R_kk its sign, was in the copy and is kept from the first version (a few lines around `larfg`, not in question; the sign it gives is the one that `r_rule.txt` shows).
The structure is ours: three parts of the columns, a window decided on copies, a norm computed from the entries for each decision, one block for all columns not kept. That a panel is followed by a block is the common form of a blocked QR factorization (LAPACK's dgeqrf; not opened for this).
LINPACK's dqrdc was allowed as a source, and was **not opened**. No R source was opened for the new version, by any route. *Said openly:* its author knew in general terms, before starting, that R's routine is a changed dqrdc and that it carries norms along; nothing was written from that. The norms are not carried along here, and the rest is what (b) shows.
The copy's texts also held the first author's sentence about the note on R's page (SPEC.md repeats what it says) and his deviation 7; the figures of the latter were computed again.

## Front ends
- NumPy 2.5.1 and SciPy 1.18.1 (BSD): the Python source and docstrings of `numpy.linalg.lstsq` and `scipy.linalg.lstsq`: read, not adapted. Taken from them: the default tolerances, when the residuals are empty or NaN, and what is refused. The rest by running them.
- MATLAB documentation, read through a page-fetching tool that gives excerpts (the site refuses plain downloads): https://www.mathworks.com/help/matlab/ref/ pages lsqminnorm.html, double.mldivide.html, decomposition.html, qr.html. The examples' numbers are in tests/front_ends.rs.
  The tolerance of `\`, the basic solution, ties, the two spaces after "tol =" and magic(8)'s published answers, and the tolerance 1.882938e-13 (pinv's page; pointed out by a reviewer): the repository's `lib/_matlab.py` and `design/matlab.md` (our own code and notes).
- R manual: https://stat.ethz.ch/R-manual/R-devel/library/base/html/qr.html and .../stats/html/lmfit.html. **R 4.3.3 was run as a black box** (Ubuntu's r-base-core, on the VM), and its outputs are in tests/front_ends.rs and tests/r_cases.txt (`tools/gen_r_cases.R`). Which reflectors R's Q has past the rank was
  suggested by a reviewer from outputs, and confirmed by applying the reflectors in `$qr` and `$qraux`, in the form LINPACK documents, to 1843 random cases. No R source was opened. Since Dec 23 all R code here starts with `options(warn = -1)`, because R's warning printer can show a source expression of the function that warned; the recorded outputs, made without that line, hold no warning or error text, and come out the same with it. (But a rule of the first version was partly written from memory of it; that function is gone, see above.) The examples of R's page aren't used: a test on one of them (Hilbert's matrix) was replaced on Dec 23 by matrices of our own.

## Numbers
- `tests/r_cases.txt` is written by `tools/gen_r_cases.R`, `tests/r_rule.txt`, `r_norms.txt` and `r_random.txt` by the tools of the same names, all running R.
- `tests/fixed_cases.txt` is written by `tools/gen_fixed.py`: mpmath, 60 digits, nothing of the pack is called. Its reflectors follow the conventions SPEC.md states; `smax` and `smin` come from the definition of incremental condition estimation (the extreme eigenvalues of 2 x 2 matrices), not from zlaic1's formulas.
- `tests/exact_cases.txt` is written by `tools/gen_exact.py` in exact rational arithmetic. 2^-26 is ours, next to LAPACK's 2^-26.5, the square root of dlamch('Epsilon') = 2^-53; block sizes 32 and 48 were measured; 2^-700, 2^1000, 2^960 and the steps of 2^300 are ours, chosen so that norms of 2^27 entries stay in range.
