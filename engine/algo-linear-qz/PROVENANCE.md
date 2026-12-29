# Sources

## Code read and adapted
LAPACK 3.12.1 (modified BSD licence, LICENSE-LAPACK.txt), SRC/: dhgeqz.f, zhgeqz.f, dlag2.f, dtgex2.f, ztgex2.f, open while src/ was written (Dec 24, 2026), and dlahqr.f (from memory, compared afterwards).
Read, not adapted: dlagv2.f, dlasv2.f, dtgevc.f, dggbal.f (what they do; our loops are written anew, see below), dgghrd.f, dtgsen.f and dgges.f were at hand.
SciPy 1.18.1 (BSD), scipy/linalg/_decomp_qz.py and _decomp.py: read, not adapted: the conventions of SPEC.md, section 2 (regions, quotients, normalization, error messages).

## Code taken over from the pack la.eig-dense (its lines come along)
- src/blas.rs: its src/blas.rs without the vector norms. `gemm` calls engine/nd's blocked product.
- src/c64.rs: `C64` from its src/types.rs. `div`: Smith's division after scaling by powers of 2. `sqrt`: scaled. Two constants are written as decimal numbers here.
- src/types.rs: `exponent`, `ldexp` (the factors are now built from their bits), the cancel check.
- src/scalar.rs, `rotation` for f64: its src/house.rs `lartg`, dlartg's definition (LAPACK 3.10).

## Papers and pages
Opened:
- B. Kagstrom, P. Poromaa, "Computing eigenspaces with specified eigenvalues of a regular matrix pair (A, B) and condition estimation: theory, algorithms and software", LAPACK Working Note 87 (1994), sections 2 and 3: opened after the code was written, to compare.
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005): algorithms 3.1, 3.5, 5.3, used in check/.
- SciPy 1.18.1's documentation of `scipy.linalg.qz` and `scipy.linalg.eigvals`: the examples, whose printed results are fixed numbers in tests/fixed.rs.
- MathWorks' pages for eig, qz, ordqz and ordeig (R2026b): conventions. No MATLAB code was seen.
- R package geigen, manual pages geigen and gqz: the sections Description, Usage, Arguments and Value only.

Named, not opened:
- C. B. Moler, G. W. Stewart, "An algorithm for generalized matrix eigenvalue problems", SIAM J. Numer. Anal. 10 (1973): the method; ours comes through LAPACK's files, which credit it.
- G. H. Golub, C. F. Van Loan, "Matrix Computations", sections 5.1 and 7.7; G. W. Stewart, J. Sun, "Matrix Perturbation Theory", chapter VI (chordal distance; the bound is derived in SPEC.md); G. L. Steele, D. Lea, C. H. Flood, SplitMix64 (tests).

## Where each loop comes from
| loop | origin |
|---|---|
| qz.rs `iterate`, `infinite` | adapted from dhgeqz.f and zhgeqz.f, LAPACK 3.12.1: splitting, zeros on T's diagonal, counters. Ours: the window's norms, the test after 20 steps, one driver for both |
| qz.rs `sweep` | adapted from zhgeqz.f, LAPACK 3.12.1 (its sweep; dhgeqz.f has the same with real numbers) |
| cplx.rs `step`, `near` | adapted from zhgeqz.f, LAPACK 3.12.1 (the shift); the exceptional shifts are ours |
| real.rs `two` | adapted from dlag2.f, LAPACK 3.12.1, without its scale factors; the scaled square root is ours |
| real.rs `step` | the double shift as in dhgeqz.f in structure; the first column is the formula for (M - w1)(M - w2) e1 with M = H T^-1, multiplied out here, in the scaled form adapted from dlahqr.f, LAPACK 3.12.1 (its H21S, V(1) to V(3)); the constants 0.75 and -0.4375 of the exceptional shifts are its DAT1 and DAT2, our s and x are others |
| types.rs `LIFT`, front.rs `settle`, `report`, `pairs_back`; the powers of 2 in the windows (qz.rs, real.rs, cplx.rs, vecs.rs) | ours, round 2; derived in SPEC.md, sections 2 and 5 |
| real.rs `null3`, `standardize`, `split_real`, `block_pairs`, `first_beta` | derived in SPEC.md, sections 2 and 5; dlagv2.f, dlasv2.f and dhgeqz.f do the same tasks in other ways |
| hess.rs `isolate` | the task of dggbal.f; the loop with counts is ours |
| hess.rs `reflector`, `reflect` | derived in SPEC.md, section 5 |
| hess.rs `hessenberg_triangular` | Moler and Stewart's reduction, as in dgghrd.f; the order of the rotations is ours (SPEC.md, section 5) |
| regular.rs | derived in SPEC.md, section 4; QR of a Hessenberg matrix by rotations and substitution, plain loops |
| vecs.rs | substitution as in dtgevc.f and ztgevc.f (small pivots replaced, overflow avoided), written anew for both cases |
| reorder.rs `swap_single` | adapted from dtgex2.f and ztgex2.f, LAPACK 3.12.1; the refusal of (0, 0) is ours |
| reorder.rs `swap_real_blocks`, `solve`, `basis` | the direct method of Kagstrom and Poromaa, written from the equations in SPEC.md, section 5; compared afterwards with their section 3: the same steps with the signs of L and R changed, their weak stability test, and QR of [-R; I] instead of RQ of [I, R]. The 20 ulp are dtgex2.f's |
| reorder.rs `sort` | insertion by exchanges of neighbours, ours |
| front.rs, pencil.rs, scalar.rs | plain loops, written here |
| tests/values/mod.rs | computed by tools/fixed.py (mpmath) from the definitions in SPEC.md |
| tests/fixed.rs `finite_elements` | the closed form is derived there: sin(i t) is an eigenvector of every matrix tridiag(b, a, b), with the eigenvalue a + 2 b cos t |
| check/ | written for this pack: compensated sums by the algorithms named above, Gauss and Jordan's elimination, plain loops |

`LICENSE-LAPACK.txt` belongs to LAPACK. Constants: none but those named above.

## Black boxes
SciPy 1.18.1 with its OpenBLAS (outputs and times), mpmath 1.4.1 (eigenvalues with 70 digits), mpmath 1.3.0 (the fixed numbers, 60 digits).
