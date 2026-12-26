# Provenance

No solver source code was read, and no code was adapted. CSDP, SDPA, SDPT3 and SeDuMi were used neither as programs
nor as source; only the papers and manuals below.

| Source | Read | Used for |
|---|---|---|
| C. Helmberg, F. Rendl, R. J. Vanderbei, H. Wolkowicz, *An interior-point method for semidefinite programming*, SIAM J. Optim. 6 (1996) 342-361 (author's copy, vanderbei.princeton.edu) | sections 4-6 | the HKM direction, M_ij = <A_i, X A_j S^-1>, the backtracking by Cholesky (`solver.rs`, `schur.rs`) |
| K. C. Toh, R. H. Tütüncü, M. J. Todd, *On the implementation of SDPT3 (version 3.0)*, Optimization Online 2001/08/368 | pages 3-10, 12, 13, 20-23 (sections 2 and 3.2.1) | predictor-corrector scheme, exponent for sigma, step fraction 0.9 + 0.09 min, starting point (but the factor 10 in front of it is our own), step length by Lanczos, the three ways to form M |
| K. Fujisawa, M. Kojima, K. Nakata, *Exploiting sparsity in primal-dual interior-point methods for semidefinite programming*, Math. Prog. 79 (1997) | **not read itself**, only as described in the SDPT3 paper | the three ways to form M |
| B. Borchers, *CSDP 5.0 User's Guide* | stopping rules, infeasibility tests | the normalisation of the certificates |
| B. Borchers, J. Young, *How far can we go with primal-dual interior point methods for SDP?* | all | expectations for cost and accuracy |
| H. Mittelmann, *DIMACS error measures* (plato.asu.edu/dimacs/node3.html) and the DIMACS error report page | all | the six error measures |
| C. Jansson, D. Chaykin, C. Keil, *Rigorous error bounds for the optimal value in semidefinite programming*, SIAM J. Numer. Anal. 46 (2007) 180-200 | Lemma 3.1, Theorem 3.2, Algorithm 3.1, section 5 | `lower_bound` in `rigor.rs` |
| S. M. Rump, *Verification of positive definiteness*, BIT 46 (2006) 433-452 | Theorem 2.3, Corollary 2.4, section 3 | the eigenvalue bound in `rigor.rs` |
| T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988 (author's copy, tuhh.de) | Algorithms 3.1 (TwoSum), 3.3 (TwoProduct), 3.5 (product by FMA), 5.3 (Dot2), Proposition 5.5 | the residuals and objectives in `solver.rs` (`Sum2` in `dense.rs`); TwoSum and TwoProduct also in `Twofold` in `depend.rs` and in `check/` |
| J. R. Shewchuk, *Adaptive precision floating-point arithmetic and fast robust geometric predicates* | **not read itself**, only as cited in the paper above | the idea of an exact sum as a list of doubles (`Exact` in `check/verify.rs`) |
| Python documentation, `math.fsum` | the description | exact sums in `check/check.py` |
| S. Sremac, H. Woerdeman, H. Wolkowicz, *Error bounds and singularity degree in semidefinite programming*, arXiv 1908.04357 | first pages | why small residuals do not mean a small error |
| B. Borchers, *SDPLIB 1.2, a library of semidefinite programming test problems* (euler.nmt.edu/~brian/sdplib),  the README in its revision of September 20, 2009 (values computed with CSDP) and FORMAT | all | the file format (`sdpa.rs`), published optimal values |

The strong duality theorem used in SPEC.md section 5 (a strictly feasible point on either side excludes a gap) is
standard; it is proved there. Known values in `tests/known.rs`: the theta numbers of odd cycles and of the Petersen
graph go back to L. Lovász, *On the Shannon capacity of a graph*, IEEE Trans. Inf. Theory 25 (1979). **That paper was
not opened for this pack**; the formula is confirmed by the solver itself, by primal and dual values that enclose it.

Our own: the test for dependent A_i in `depend.rs` (rank modulo 2^61 - 1 after multiplication with powers of pseudorandom
numbers, argument in SPEC.md, section 4 and in the code; the distances from combinations in twofold precision), the refinement of dX through M, the drift correction with the Gram factor, the second run with a frozen
primal residual, the comparison of the objectives with bounds from interior points on both sides as the condition for
`Optimal`, `lower_bound_from_interior`.

`check/reference.py` is our own program on NumPy and SciPy, written from the first two papers. `check/fixed.py` (mpmath) is
our own, by the formulas of SPEC.md, section 4; its author had read `src/`, but it solves the defining equations of the
direction as one system, without M. Its output is `tests/fixed_values.rs`. The double-double operations in `check/verify.rs`
are TwoSum and TwoProduct of the paper by Ogita, Rump and Oishi, put together by us.

For the comparison of conventions in MERGE.md only documentation was read: SciPy, `scipy.optimize.linprog`; the R documentation page
of `csdp` in the package Rcsdp; MathWorks, Robust Control Toolbox, `mincx` (R2026b).

SDPLIB itself is not in the pack: its files name no licence. `check/fetch_sdplib.sh` downloads it.
