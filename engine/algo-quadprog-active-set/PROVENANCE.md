# Sources

Papers and reports read for this pack (text extracted from the authors' or publishers' public copies):
- P. E. Gill, W. Murray, M. A. Saunders, M. H. Wright, *Inertia-controlling methods for general quadratic programming*, SIAM Review 33 (1991) 1-36
  (authors' copy). Used: 2.1 (conditions (2.1), (2.2)), 2.2-2.5 (iteration, deletion and addition of constraints, strategy Z2), 3.3 (Lemma 3.4), 4.1, 4.4
  (temporary constraints), 4.5, 6.1 and 6.2 (updates, Theorems 6.1, 6.2). `src/fact.rs`, `src/solver.rs`.
- P. E. Gill, W. Murray, M. A. Saunders, *User's guide for QPOPT 1.0* (documentation; not its source), sections 3.2 and 3.3: temporary constraints by a
  partial Cholesky factorisation with interchanges; what the EXPAND procedure does.
- J. A. J. Hall, K. I. M. McKinnon, *The simplest examples where the simplex method cycles and conditions where EXPAND fails to prevent cycling*,
  arXiv:math/0012242, introduction and section 5: Harris's two passes and EXPAND described; EXPAND can cycle, so no such guarantee is claimed here.
- S. M. Rump, *Verification of positive definiteness*, BIT 46 (2006) 433-452: Lemmas 2.1 and 2.2, Theorems 2.3 and 2.8, Corollaries 2.4 and 3.1.
  `convexity` in `src/dense.rs`.
- D. Ruiz, *A scaling algorithm to equilibrate both rows and columns norms in matrices*, RAL-TR-2001-034, Algorithm 2.1. `scale` in `src/solver.rs`.
- J. R. Shewchuk, *Adaptive precision floating-point arithmetic and fast robust geometric predicates* (1997), Theorem 7 (TWO-SUM) and
  Theorem 10 (GROW-EXPANSION): `ExactSum` in `src/exact.rs`; Theorem 17 (SPLIT) and Theorem 18 (TWO-PRODUCT): `split_prod` there.
- T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988 (authors' copy): Algorithm 5.3 (Dot2) with Algorithm 3.5
  (TwoProductFMA), Proposition 5.5. `dot2` and `dot2_sum` in `src/exact.rs`, `objective` in `src/report.rs`.

Not obtained, so nothing here rests on having read them: Gill, Murray, Saunders, Wright, *A practical anti-cycling procedure for linearly constrained
optimization* (1989; known through the two documents above); Murty, Kabadi (1987; the hardness statement in SPEC.md is quoted from GMSW 2.1);
Nocedal, Wright, *Numerical Optimization* (the book was not seen).

Test data: the two-variable problem called `nocedal_wright_16_4` / `nw16.4`, after the entry, has the objective and the five constraints given in D. Bindel, *CS 4220: Numerical
Analysis*, lecture notes of 29 April 2026, "Methods for inequality constraints" (course CS 4220, spring 2026), who quotes them
from Nocedal and Wright and numbers the example 16.3, not 16.4. The notes were read through a summary of the page; they do not state the solution. The start (2, 0) is our choice. The solution (1.4, 1.7) is
confirmed by the KKT conditions: gradient (0.8, -1.6) = 0.8 (1, -2), the normal of the only active constraint, and H is positive definite.

Own derivations, proved in SPEC.md: the fraction-free semidefiniteness test, the Farkas radius, the proof that exact Farkas multipliers exist near rounded ones (an approximate inverse and the geometric series), the form of the update with one free column.
The last steps (`refine`, `settle` and `line` in `src/solver.rs`), the test of rows beside a large `x` (`tied` in `src/report.rs`) and the threshold for curvatures beside nearly parallel rows (`firm`) are our own; the first is an arrangement of iterative refinement with residuals in twice the working precision; no paper was read for them, and SPEC.md claims no theorem about them.
The splitmix64 and xorshift generators in the tests and in `loosen` are the usual public ones, for pseudo-random numbers only.

Documentation used for the comparison in MERGE.md only: the docstrings of `minimize`, `linprog`, `lsq_linear` and `nnls` in SciPy 1.18.1; the manual page of `solve.QP` in the R package quadprog
(rdrr.io/cran/quadprog/man/solve.QP.html); for MATLAB's `quadprog` a search engine's summary of MathWorks' help pages, as the pages themselves refuse automated access. That summary also paraphrased exit codes from a file of Octave's optim
package; the file was not opened and nothing of it was used.

# Code
No code was adapted from any program, and no source of another QP solver was read. The frozen crate `sagebrush-nd` is used through its
public `gemm_update`.

# Black boxes
In `check/` only: NumPy and SciPy (LAPACK `qr`, `eigvalsh`, `cholesky`, `svd`; `scipy.optimize.linprog`, `scipy.optimize.nnls`), and HiGHS through the binding
inside SciPy. They were called, not read. Octave is not on this machine. R was not used.
