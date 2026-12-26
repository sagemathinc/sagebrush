# Provenance

No code was adapted from any source, so there is no licence file. No source file of an optimisation library was read.

## Papers and reports, and what was taken from them

| Source | Read | Used in |
|---|---|---|
| J. J. Moré, D. C. Sorensen, "Newton's Method", report ANL-82-8 | Lemma 3.5, (3.9) to (3.11), Algorithm 5.2 | `solve` in src/subproblem.rs: characterisation of the minimiser, Newton's method for 1/\|p\| - 1/D, hard case |
| H. S. Dollar, N. I. M. Gould, D. P. Robinson, "On solving trust-region and other regularised subproblems in optimization", Oxford report NA-09/01 (2009) | sections 2 and 3 | the same for the cubic term; bounds for mu |
| N. I. M. Gould, S. Lucidi, M. Roma, Ph. L. Toint, "Solving the trust-region subproblem using the Lanczos method", SIAM J. Optim. 9 (1999) | Algorithms 4.1, 4.2, 5.1, 5.2, 6.1 | `lanczos` in src/subproblem.rs |
| J. B. Erway, P. E. Gill, "An interior-point subspace minimization method for the trust-region step" (authors' PDF) | section 2, description of Steihaug's method | `trs_steihaug`. Steihaug's own paper (1983) wasn't available as readable text |
| C. Cartis, N. I. M. Gould, Ph. L. Toint, "Adaptive cubic regularisation methods for unconstrained optimization. Part I", Math. Program. 127 (2011) | Algorithms 2.1 and 6.1, Lemma 6.1, rules of section 7 | `cubic` in src/trust.rs; the factors 1/2, 2 and 16 are ours |
| J. J. Moré, D. J. Thuente, "Line search algorithms with guaranteed sufficient decrease", preprint MCS-P330 | sections 2 to 4 (updating algorithms, four trial cases, 0.66, 1.1 and 4); section 5: functions (5.1) to (5.4), Tables 5.1 to 5.6 | src/linesearch.rs; tests/search.rs has the numbers of the tables |
| W. W. Hager, H. Zhang, "A new conjugate gradient method with guaranteed descent and an efficient line search", SIAM J. Optim. 16 (2005) | (1.2) to (1.6), Theorem 1.1, section 4 (conditions T1, T2, (4.1) to (4.3)) | CG in src/lines.rs, `Approximate` in src/linesearch.rs |
| R. H. Byrd, P. Lu, J. Nocedal, C. Zhu, "A limited memory algorithm for bound constrained optimization", report NAM-08 (revised May 1994) | sections 2 to 6: (3.2) to (3.6), (3.9), Algorithm CP, 5.1, (5.8) to (5.11), (6.1) | src/bounds.rs, `pg1` in src/lib.rs |
| J. L. Morales, J. Nocedal, Remark on "Algorithm 778: L-BFGS-B", preprint of March 9, 2011 | section 1.1 | the projected point in `subspace`, src/bounds.rs |
| D. P. Bertsekas, "Projected Newton methods for optimization problems with simple constraints", SIAM J. Control Optim. 20 (1982) | (32) to (37), Proposition 1 | `projected_newton` in src/bounds.rs |
| Y. Chen, lecture notes 23 on optimization | two-loop recursion | `Pairs::direction` in src/lines.rs |
| J. J. Moré, B. S. Garbow, K. E. Hillstrom, "Testing unconstrained optimization software", Argonne report | section 3: problems 1, 2, 4, 5, 7, 13, 14, 16, 21, 22, 23, 25, 26 | tests/common/mod.rs, check/problems.py: formulas, starts, least values |
| W. Hock, K. Schittkowski's problems 1, 2, 3, 4, 5, 38, 45, 110, from R. J. Vanderbei's AMPL models (hs001.mod and so on) and K. Schittkowski's "Test problems for nonlinear programming" (optimal values) | formulas, bounds, starts, f* | the same two files |

The extrapolation of the line search. For the case of a falling slope that shrinks (g_t g_l >= 0, |g_t| <= |g_l|) section 4 of
Moré and Thuente's report takes the cubic step if it is nearer to the trial than the secant step, and the secant step if the cubic has no minimiser
ahead. Our code does that inside a bracket. While there is no bracket it takes the farther one, and the longest step allowed if the cubic
has no minimiser ahead. The paper's text doesn't give this rule. It was chosen by the numbers of evaluations in the paper's Tables 5.1 to 5.6;
tried again in round 3 with the four variants: ours gives 20 of 24 counts exactly (sum of the differences 5), the nearer step 18 (7),
the secant step without a minimiser ahead 16 (24), both 13 (30). The text was read again in round 3 in the copy at ftp.mcs.anl.gov/pub/tech_reports/reports/P330.pdf. It was noted later that MINPACK-2's `dcstep`, also in SciPy 1.18.1, `optimize/_dcsrch.py`,
makes the same choices. That file is not our source: it wasn't opened in round 3, and the earlier rounds' notes say that no source of an
optimisation library was read.

The 1995 paper's test s'y > eps |y|^2, (3.9), is replaced by ours. The dogleg path, the BFGS formula and the Polak-Ribiere coefficient are standard; the first is defined in SPEC.md by its two legs and
checked against that definition, the second against the products (I - s y'/s'y) H (I - y s'/s'y) + s s'/s'y, the third is written
out in Hager and Zhang's paper.

Ours: the duality gap as stopping rule and its proof (SPEC.md), scaling by powers of two, the gradient check's tolerance, the
second-order check's rules, the search for the lowest eigenvector after a converged Krylov space and the second solution with it split off, the slope-only interpolation near rounding level, the restart rules, the test for a pair (the
size of the rounding in s'y), the unit of a run, the length of the steps of near-bound variables in `ProjectedNewton` (Bertsekas's paper leaves that diagonal free), the
answer inside the ball for a singular B, the refinement of the gradient check, the form of the cubic's minimiser in src/linesearch.rs (the root of
the derivative written out in the comment there, derived by hand), the obstacle problem of the tests
(standard five-point energy, an obstacle of two bumps), the generator of start vectors in src/vecs.rs (its one constant is
the odd number next to 2^64 divided by the golden ratio).

## Black boxes

SciPy 1.18.1 through `scipy.optimize.minimize` (check/scipy_compare.py, check/bench.py): methods trust-exact, trust-krylov,
trust-ncg, Newton-CG, BFGS, L-BFGS-B, CG, dogleg, TNC on the test problems; asked for counts of f, final values and times. Its source
was not read. The conventions in MERGE.md come from the public documentation: SciPy 1.18.1's docstrings, MathWorks' pages `fminunc` and
`checkGradients` (R2026b), and the help page of R's `optim`; nothing was run or copied for it. mpmath (eigsy, findroot) and SciPy's sparse direct solver do arithmetic in check/.

## Fixed numbers

- check/reference.py prints the constants in tests/fixed.rs, tests/runs.rs, tests/round2.rs and tests/round3.rs that aren't published.
- tests/round4.rs, tests/round5.rs: worked out by hand in the comments there.
- tests/limits.rs: by hand, but for three numbers of check/reference.py (marked "reference"); defaults and limits as SPEC.md states them.
- tests/search.rs: Tables 5.1 to 5.6 of Moré and Thuente.
- The obstacle problem's energy and its 458 contact points come from the active-set solution in check/check.py.
