# Provenance

Never opened: Ipopt, MA27, MA57, SNOPT, KNITRO, GSL, MATLAB's files, Numerical Recipes, any .m or .R file of Octave or R. No code from another pack or library is in here; no crates.

## Sources
- **[WB]** A. Wächter, L. T. Biegler, On the implementation of an interior-point filter line-search algorithm for large-scale nonlinear programming, Math. Programming 106 (2006) 25-57, doi:10.1007/s10107-004-0559-y. Read in the authors' preprint of March 2004 (Optimization Online 836). Sections and equation numbers are the preprint's; the journal text was not compared.
- **[DR]** I. S. Duff, J. K. Reid, The multifrontal solution of indefinite sparse symmetric linear equations, ACM TOMS 9 (1983) 302-325.
- **[ADD]** P. Amestoy, T. Davis, I. Duff, An approximate minimum degree ordering algorithm, SIAM J. Matrix Anal. Appl. 17 (1996) 886-905.
- **[OP]** W. Oettli, W. Prager, Numer. Math. 6 (1964) 405-409, doi:10.1007/BF01386090.
- **[H]** E. V. Haynsworth, Determination of the inertia of a partitioned Hermitian matrix, Linear Algebra Appl. 1 (1968) 73-81. Also N. Gould, Math. Programming 32 (1985) 90-99.
- **[BNS]** R. Byrd, J. Nocedal, R. Schnabel, Representations of quasi-Newton matrices and their use in limited memory methods, Math. Programming 63 (1994) 129-156. **[NW]** J. Nocedal, S. Wright, Numerical Optimization, 2nd ed., 2006, Procedure 18.2, (7.24). **[DS]** J. Dennis, R. Schnabel, Numerical Methods for Unconstrained Optimization and Nonlinear Equations (SIAM 1996), product form of BFGS.
- **[CPR]** A. Curtis, M. Powell, J. Reid, On the estimation of sparse Jacobian matrices, J. Inst. Math. Appl. 13 (1974) 117-119.
- **[Ruiz]** D. Ruiz, A scaling algorithm to equilibrate both rows and columns norms in matrices, report RAL-TR-2001-034.
- **[S]** K. Schittkowski, An updated set of 306 test problems for nonlinear programming, user's guide (Optimization Online 2460): the column FEX of its appendix gives the best values in tests/common/hs.rs. W. Hock, K. Schittkowski, Test Examples for Nonlinear Programming Codes, 1981: the origin of the problems.
- Public documentation of fmincon and of the first-order optimality measure (MathWorks; pages read on Dec 23, 2026) and trust-constr (SciPy): outputs, flags, defaults, signs.

**What was read and what wasn't.** Read in full text: [WB] and [S]. [Ruiz]'s iteration is one line and only a congruence: no result rests on it. The bibliographic data of the others (except [Ruiz]) were checked with Crossref, but their text was not at hand: where the code uses them, the formula was recalled as general knowledge and is derived again in SPEC.md ("Method"), so nothing rests on the recollection. The equation number in [NW] is not re-checked. The formulas of the Hock-Schittkowski problems were typed in without the book; a problem was kept only because its solution reproduces the value of [S].

## Origin of each loop
| Loop | Where | Origin |
|---|---|---|
| Constants | ipm.rs, top | [WB] end of Section 2.5 (kappa_eps to theta_max), 2.2 (kappa_Sigma), 3.1 (delta), 3.3.1 (rho, kappa_resto), 3.3.2 (kappa_F), 3.6, 3.7, 3.8. K_SOC, OMEGA_MAX, REACH, SHARE, BLUR, DEPENDENT: own, SPEC.md (BLUR by the measurement in RESULTS.md). PATIENCE: own measurement, RESULTS.md "Patience" |
| Main loop `run` | ipm.rs | [WB] Algorithm A, (7), (8), (18) to (23); Section 3.9. The last test, short steps only count while mu stands: own, SPEC.md "Choices" |
| `error`, `scales` | ipm.rs | [WB] (5) |
| `factor_kkt` | ipm.rs | delta_w: [WB] Algorithm IC. delta_c: own derivation from [H], SPEC.md "Rank of the Jacobian" |
| `residual`, `over`, `reduced`, `solve` | ipm.rs | systems: [WB] (9), (12), (13). Error, level and stopping: [OP] and own derivation, SPEC.md "Backward error". Larger pivot threshold: the rule max(1e-2, u^(3/4)) is [WB] 3.10. We start at that rule's own lower end, u = 1e-2; the paper starts at 1e-8 |
| Second-order corrections | ipm.rs, `run` | [WB] (24) to (28), A-5.5 to A-5.9 |
| `Filter` | ipm.rs | [WB] (21), (22); rounding 3.10; dropping dominated pairs: own (they change nothing) |
| `update_z`, `to_boundary`, `dual_step` | ipm.rs | [WB] (14) to (16) |
| `nudge` | ipm.rs | idea [WB] 3.5; own rule for when |
| `soft_step` | ipm.rs | [WB] 3.3.2, steps R-2 to R-4 |
| `restore`, `Resto`, `split` | ipm.rs, problem.rs | [WB] 3.3.1, (30), (31), (33); start values from the same section; the root without cancellation is own algebra |
| Bound multipliers after restoration "as if one step" | ipm.rs, `restore` | [WB] 3.3.1, last part: the whole restoration is treated as one step and z follows from (12), (14c), (15b) |
| `multipliers` | ipm.rs | [WB] (36) |
| `second_order` | ipm.rs | own derivation, SPEC.md "Output"; inertia of the bordered matrix from [H] |
| `report`, `rounding`, `over_tol` | ipm.rs | own, SPEC.md "Output" |
| `rescale`, `scales_here` | problem.rs | factors [WB] 3.8; doing it again: own, SPEC.md "Scaling again" |
| `push`, scaling | problem.rs | [WB] 3.6, 3.8 |
| `groups` | problem.rs | [CPR], greedy; own code |
| `points`, `slope`, `first`, `jac_differences`, `hess_user` | problem.rs | own: derivative at 0 of the parabola through three points; `hess_user`: forward differences, two quotients of an entry weighted by their steps (derived in SPEC.md, "Derivatives") |
| `Symbolic::new` | ldl.rs | [ADD] for the degree bound, derived in SPEC.md; tree, merging rule and numbers: own |
| `union`, `scatter`, brothers in one front, memory bound | ldl.rs | own, SPEC.md "Cost" |
| `Symbolic::factor`, scaling | ldl.rs | method of [DR]; [Ruiz]; zero test own, SPEC.md |
| `eliminate`, `swap`, `Factor::solve` | ldl.rs | own code; pivot conditions derived in SPEC.md |
| `Qn` | qn.rs | idea of the compact form [BNS], of the damping [NW], of the product form [DS]; none of the texts was at hand. All identities are proved in SPEC.md "Quasi-Newton matrices". `product`: own derivation there; the orthonormal columns by Householder's reflections, written from their definition I - 2 h h', the sign chosen so that nothing cancels. PAIRS: own measurement |
| `fmincon` | fmincon.rs | own, from the public documentation |
| check/ | check/src/lib.rs | own: Lagrange's interpolation formula, Jacobi's eigenvalue method, Gram-Schmidt |
| Fixed iterates | check/trace.py, tests/common/trace_data.rs (its output) | [WB]'s equations and SPEC.md's choices, written a second time in mpmath, not from src/ |
| Fixed solution of problem 71 | check/fixed.py | the problem as in tests/common/hs.rs; mpmath's `findroot` on its first-order conditions |

## Written from memory first, and replaced
The audit of Dec 23 found two loops in the first draft that resembled Ipopt's code: the refinement's stopping ratio, and a permanent delta_c after three degenerate cases. Its author had not opened Ipopt, but could not name another source for them. Both were deleted and written afresh from the derivations in SPEC.md. Going through the rest for the same reason, the author replaced two more constants without a source: kappa_soc (was 0.99, now 1/2) and a floor of 1e-8 for the scale factors (removed).
The first reviews (Dec 23) found three more things:
- **qn.rs, limits [1e-8, 1e8] on the initial scale, and 6 pairs.** The author wrote both from memory and recorded no source. The reviewers point out that they equal documented defaults of Ipopt; most likely they were recalled from its public documentation without the author noticing. Its source was not opened. The preprint gives neither (it doesn't treat quasi-Newton matrices). Now: no limits (removing them changed no result, RESULTS.md) and 10 pairs, chosen by the measurement recorded there. One guard of the same kind stayed and wasn't mentioned until the third version: s'y > 1e-8 |s| |y| before the first dense scaling. It has a reason of its own (SPEC.md, "Start"); without it the stored ends lose no claim and the Hock-Schittkowski iterations are the same.
- **dual_tol = 1, viol_tol = compl_tol = 1e-4.** They came from the queue entry; as the reviewers note they also equal Ipopt's documented defaults. The preprint has only tol = 1e-8. Now 1e-6 for all three, the value MathWorks documents for fmincon's OptimalityTolerance and ConstraintTolerance.
- **The compact BFGS form** was stated, not derived. It is proved in SPEC.md now.

The second reviews (Dec 23) found:
- **PATIENCE = 15** (iterations without progress of the last test) was a guess of the author, without a source or a measurement, and called "own". The reviewer notes that Ipopt's documented default for a similar count is 15 too; the author can't rule out having remembered it from the public documentation. Now 20: the smallest value tried that loses nothing is 10, doubled (RESULTS.md, "Patience").
- **`diverge` = 1e20** also equals a documented default of Ipopt. Its source here is the size of MathWorks' documented ObjectiveLimit, -1e20.
- The unit-dependent limits 1e4 (`second_order`) and 1e3 (check/, `reduced_hessian`) had no derivation. Both are replaced by the derivation in SPEC.md, "Output"; check/ has its own form of it, without the notion of a held side.

Still equal to Ipopt's defaults and from [WB]: everything the first row of the table names; the limit of 3000 iterations is in [WB], Section 4.

## Black boxes asked
SciPy 1.18.1 (SLSQP, trust-constr), Octave 8.4 `sqp`, R nloptr 2.0.3 and `constrOptim`: only run, by tests/reference/. Octave and R weren't run again for the merge, and their two scripts aren't to be merged (MERGE.md).
