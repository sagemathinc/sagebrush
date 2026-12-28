# Sources
Papers read, in parts, from the authors' or arXiv copies:
- **[OOQP]** E. M. Gertz, S. J. Wright, Object-Oriented Software for Quadratic Programming, ACM Trans. Math. Software 29 (2003) 58-81: the primal-dual method, the number of correctors.
- **[G25]** J. Gondzio, Interior point methods 25 years later, European J. Oper. Res. 218 (2012) 587-601: centrality correctors; primal-dual regularisation, equations (25), (26).
- **[ZG]** F. Zanetti, J. Gondzio, A factorisation-based regularised interior point method using the augmented system, arXiv 2508.04370: sections 4.5 and 4.6.
- **[MF]** J. Gondzio, Matrix-free interior point method, Comput. Optim. Appl. 51 (2012) 457-480: read for the regularisation; no step is taken from it.
- **[V]** L. Vandenberghe, The CVXOPT linear and quadratic cone program solvers, 2010: sections 5.1 and 5.3.
- **[OSQP]** B. Stellato and others, OSQP: an operator splitting solver for quadratic programs, Math. Prog. Comp. 12 (2020): Algorithm 2.
- **[ADD]** P. R. Amestoy, T. A. Davis, I. S. Duff, An approximate minimum degree ordering algorithm, SIAM J. Matrix Anal. Appl. 17 (1996) 886-905.
- **[AMD]** P. R. Amestoy, T. A. Davis, I. S. Duff, User guide for AMD (PDF, documentation): the documented default for dense rows. No AMD source was opened.
- **[DRS]** T. A. Davis, S. Rajamanickam, W. M. Sid-Lakhdar, A survey of direct methods for sparse linear systems, Acta Numerica 25 (2016) 383-566: elimination tree, counts, supernodes, multifrontal method.
- **[VDB]** R. J. Vanderbei, Symmetric quasidefinite matrices, SIAM J. Optim. 5 (1995) 100-113: LDL' in every order; the tiers of pivots.
- **[S]** Y. Saad, A flexible inner-outer preconditioned GMRES algorithm, report UMSI 91-279 (SIAM J. Sci. Comput. 14 (1993) 461-469): Algorithm 2.1.
- **[ORO]** T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988, through the shared file dw.rs, written from this paper; its author's record: https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf, sections 1 to 5.

- **[HiPO]** HiGHS 1.16.1 (MIT, Copyright (c) 2026 HiGHS; licence text in LICENSE-HIGHS.txt), source distribution from PyPI, folder highs/ipm/hipo: ipm/Parameters.h, the constants of
  FactorHighsSettings.h, and lines 944 to 1035 of ipm/Solver.cpp. No other file of HiGHS was opened.

Gondzio's own papers on the correctors could not be downloaded (404); [G25], [ZG] and [OOQP] describe the method, and [HiPO] shows one form of it.
No source of QD or of any other solver or library was opened. Black box: HiGHS 1.16.1 with highspy-extras 1.16.1 through its Python interface; it also reads the QPS files (tools/convert.py). R was not used.

**An accident.** During round 2 a `cd` failed, and a recursive text search meant for the test data ran over the home folder of the build machine, where a Sage installation lies. It was stopped and its output deleted unread. What was
on the screen by then: names of packages, addresses, and "binary file matches" lines; no line of source code. Nothing here comes from it.

# Routine by routine
"Own" means derived here from the definitions in SPEC.md, or a number chosen by the measurements in RESULTS.md.

| Routine | Follows |
|---|---|
| ipm.rs `run`: start | [V] section 5.3 |
| ipm.rs `run`: predictor, corrector | [V] section 5.1: sigma = (mu_aff/mu)^3, step 0.99, residuals multiplied by 1 - sigma (step 4 with eta = sigma) |
| ipm.rs `run`: correctors | **adapted from HiGHS 1.16.1, highs/ipm/hipo/ipm/Solver.cpp and Parameters.h (MIT)**: gamma = 0.1, the cut of a corrector term at -target/gamma, the trial at a longer step (there a + 0.1), the acceptance at a tenth of the hoped-for gain. The method, products sent into [gamma mu, mu/gamma]: [G25]. At most 5, more when a factorisation costs more solves: the idea of [OOQP]. Own: the thresholds 5, 20, 50, 100 of that ratio, the trial step 1.1 a + 0.1, none from a step of 0.95 on |
| ipm.rs `run`: proximal terms | [G25] equations (25), (26); [ZG] sections 4.5 and 4.6 (their range is 1e-10 to 1e-12). Own: 1e-10 and 1e-13, raising and lowering them, the lower rho after full steps without effect (`EASE`), the higher limit after a step that is not finite, the test for stagnation, the second run from the last point, the additional iterations after the tolerance is met (`POLISH`, `finish`) |
| ipm.rs `reduced_costs` | own: SPEC.md, Method 7 |
| ipm.rs `direction`, `residuals`, `weights` | own elimination of the slacks and of the row variables: SPEC.md, Method 3 |
| ipm.rs `measure`, `solve` | refinement judged by the componentwise backward error: [ZG] section 4.5. Own: the floor 1e-6 for rows of tiny terms, when to change to GMRES |
| ipm.rs `gmres` | [S] Algorithm 2.1, Gram-Schmidt twice, Givens rotations, residuals weighted by row |
| ipm.rs `drive`, `elastic`, `steepest`, `swept`, `Found`; certs.rs `farkas`, `ray`, `snap` | own: SPEC.md, Method 9 and 10, and the statuses |
| certs.rs `Units`, `reach`, `Measure` | own: SPEC.md, Units and (a) to (f). (g) is the test of the entry; that it was missing, and the examples in the tests `weak_cost_along_a_null_direction`, `slow_rays` and `answers_with_a_large_gap`, are from the hostile review of round 2 |
| poll.rs | own |
| acc.rs `two_sum`, `split`, `two_prod` | copied from dw.rs: [ORO] Algorithms 3.1, 3.2, 3.3 |
| acc.rs `large`, `minus`, `top`, `drift` | own: scaling by powers of two before Algorithm 3.3; Algorithm 3.1; own bounds for underflow |
| acc.rs `Acc` | [ORO] Algorithm 5.3 (Dot2), as a running sum; the bound has the form of Proposition 5.5 with larger constants |
| scale.rs `ruiz` | [OSQP] Algorithm 2. Own: powers of two, at most 15 rounds, the units of the right-hand side (ipm.rs `Reduced::new`), and before it the units of rows and cost and up to 8 passes with the geometric mean of the smallest and largest entry |
| order.rs `amd` | [ADD] Algorithms 1 and 2, equations (4) and (5), with aggressive absorption; dense rows above max(16, 10 sqrt n) last: the default documented in [AMD]. Waiting pivots: after the tiers of [VDB]; own: deciding it during the elimination, merging variables with equal neighbourhoods first, and the limit for many dense rows |
| ldl.rs `Symbolic::new` | [DRS]: elimination tree with path compression, column counts from the row subtrees, relaxed supernodes. Own, from measurements: the limits for padding (0.6, 0.25, 0.05 for widths up to 8, 32, more). Their form, a limit for each class of widths, is like the documented parameters nrelax and zrelax of CHOLMOD, whose source was not opened |
| ldl.rs `factor`, `solve` | [DRS], multifrontal method; regularised pivots [ZG] section 4.5. Own: the test of a pivot against its rounding error, 1e-14; adding the updates of many children early (`gather`) |
| ldl.rs `negative_direction`, convex.rs | own: SPEC.md, Convexity test |
| kernel.rs | own blocked update; block sizes own |
| check/ | own. fixed.rs: integers, from the layout of f64. convex.rs: Cholesky's method row by row, derived from C = LL'; a row of L starts where the row of C starts, so breadth-first order keeps rows short |

Tests: the generator in tests/common/mod.rs is a linear congruential one modulo 2^64. Its two constants, known as those of Knuth's MMIX, were written down without opening a source; only the period matters here, and it is full because the increment is odd and the multiplier is 1 modulo 4 (checked).
The examples of tests/known.rs are those named in the entry; tests/fixed.rs adds Example 16.2 of J. Nocedal, S. J. Wright, Numerical Optimization, 2nd ed., Springer, 2006, section 16.1. Hock-Schittkowski 21, 35 and 76: W. Hock, K. Schittkowski,
Test Examples for Nonlinear Programming Codes, Springer, 1981. Their multipliers, and all other reference values there, are from check/exact.py (own: one linear system in rational arithmetic, then every condition of optimality checked exactly).

Test problems with offsets, units and one heavy row follow the examples of the reviews of round 1 (their numbers were typed in anew).

Read, not adapted, in [HiPO]: the other constants of Parameters.h and FactorHighsSettings.h (regularisation, limits for merging supernodes), to compare; none was taken over.

# Test data
The Maros-Meszaros and Netlib collections from https://bitbucket.org/optrove/ (repositories maros-meszaros and netlib-lp), not included.
