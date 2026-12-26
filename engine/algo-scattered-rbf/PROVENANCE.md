# Provenance of nu.int-rbf

The theorem numbers in the rows of Micchelli and of Buhmann could not be confirmed a second time before the merge (one publisher's server failed, the other wants payment); nothing in SPEC.md rests on them.

Nothing below was used from memory; the documents were read as PDF on Dec 24, 2026. No text and no code was copied.

| Used for | Source |
|---|---|
| Conditional positive definiteness (Definition 2.1, Theorem 2.1, Remark 3.3, section 4): the idea of Theorem 1. The proof in SPEC.md stands by itself and uses no numbered result of the paper | C. A. Micchelli, *Interpolation of scattered data: distance matrices and conditionally positive definite functions*, Constr. Approx. 2 (1986) 11-22 |
| The list of kernels with their orders, unisolvent sets, unique solvability of the bordered system (chapter 3: Definitions 8 and 10, Theorem 12, the examples after Proposition 3); the formula of Franke's function (exercises of chapter 2) | S. De Marchi, E. Perracchione, *Lectures on Radial Basis Functions*, math.unipd.it/~demarchi/RBF |
| Wendland's C2 function (1-r)^4 (4r+1) and its positive definiteness for d <= 3 (section 3.1, Theorem 9 and the example after it, l = 3). SPEC.md proves it by the Fourier transform, worked out here | M. D. Buhmann, *Radial basis functions*, Acta Numerica (2000) 1-38 |
| The same function a second time: phi_(3,1) = psi_(3,1), equations (2) and (3): int_x^1 r (1-r)^3 dr = (1-x)^4 (4x+1)/20 | R. Schaback, *The missing Wendland functions*, preprint, num.math.uni-goettingen.de/schaback/research/papers/TMWF.pdf |
| The null space method (section 6) | M. Benzi, G. H. Golub, J. Liesen, *Numerical solution of saddle point problems*, Acta Numerica (2005) |
| TwoSum, Split, TwoProduct, Dot2 (Algorithms 3.1, 3.2, 3.3, 5.3) | T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) |
| QR with column pivoting | G. Quintana-Orti, X. Sun, C. H. Bischof, *A BLAS-3 version of the QR factorization with column pivoting*, LAPACK Working Note 114, introduction and the algorithm in it (we recompute the norms instead of updating them) |
| Refinement with residuals in twice the precision, and stopping when the size no longer halves (section 2) | J. Demmel, Y. Hida, W. Kahan, X. S. Li, S. Mukherjee, E. J. Riedy, *Error bounds from extra precise iterative refinement*, LAPACK Working Note 165 (2005) |
| When Cholesky succeeds in floating point, backward error ("Numerical stability") | N. J. Higham, *Cholesky factorization*, WIREs Comput. Stat. (2009) |
| The k-d tree search | J. H. Friedman, J. L. Bentley, R. A. Finkel, *An algorithm for finding best matches in logarithmic expected time* (SLAC-PUB-1549, 1975; ACM TOMS 3, 1977). Ours stores a box per node; the bound and its proof are in SPEC.md |

The entry also names the books of Wendland, Fasshauer and Buhmann; they were not at hand. What the entry takes from them is
supported by the sources above.

Derived here, not taken from a source: the integral formulas in the proof of Theorem 1 (each is checked by the derivation written there), the
positivity of the Gaussian and of Wendland's function, the extension to equal points, Theorem 2 and the tolerance for the rank, the block reflector I - V T V^T with its recursion for T and the two-sided block update K - W V^T - V W^T (derivation at `Qr::two_sided` in `src/dense.rs`), the derivatives psi, the bound in the report with its table (SPEC.md).
The products and the square root of pairs in `src/eft.rs` (`dd_add`, `dd_mul`, `dd_sqrt`) are built from TwoSum and TwoProduct above, the root by one Newton step; derived here.

## Code
- `base/engine/nd` (our own, frozen): `gemm`, `potrf`, `pocon` are called.
- `LocalRbf::run` in `src/lib.rs`: **adapted from** `scipy/interpolate/_rbfinterp.py`, SciPy 1.18.1 (BSD-3-Clause; the licence text is `LICENSE-SCIPY.txt`): the order of its steps
  for neighbours (sort each list of neighbours, group equal lists, solve once per group). Also from that file: a half length of 0 is replaced by 1 (`shift_scale` in `src/poly.rs`), the kernel names, the signs, and
  the meaning of epsilon, degree, smoothing and neighbors, so that results can be compared. The code is written anew.
- The numbers in `tests/data/fixed.rs` are computed by `check/fixed.py` (50 digits, from the definitions, without the pack).
- No tables of constants from elsewhere. The four solutions in `check/check.py` (`FLAT`) are outputs of this pack's own first version. The numbers 2^27 + 1 (Split) and the limits in `src/lib.rs` and `src/system.rs` are explained where they stand.

## Black boxes asked (only their results)
- SciPy 1.18.1: `RBFInterpolator`, `CubicSpline(bc_type="natural")`, in `check/compare.py`, `check/bench.py` and `check/flat.py`.
- Halton points (digits of i in a prime base mirrored at the point) in `check/`: only test data; the definition as in the encyclopedia article "Halton sequence".
- mpmath (60 digits, also for the exact solutions in `check/flat.py`, and its interval arithmetic) and NumPy 2.5.1 long double as arithmetic for `check/`.
