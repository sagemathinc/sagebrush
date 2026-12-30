# Sources
- **[M]** J. J. Moré, Gradient projection techniques for large-scale optimization problems, Argonne National Laboratory (1989), OSTI 5395628, https://www.osti.gov/servlets/purl/5395628. Section 3 describes GPCG: the face (3.2), the stopping rule of conjugate gradients (3.4), the projected search, the binding set, the two stopping rules of gradient projection (3.5), (3.6), and Theorem 3.1.
- **[P2GP]** D. di Serafino, G. Toraldo, M. Viola, J. Barlow, A two-phase gradient method for quadratic programming problems with a single linear constraint and bounds on the variables, SIAM J. Optim. 28 (2018); read as arXiv 1705.01797. Section 4: sufficient decrease (4.1) to (4.3), Theorem 4.2 (quoting Calamai and Moré, Theorem 5.2), Algorithm 4.1 (directions of curvature <= 0 without a bound).
- **[ORO]** T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988, through acc.rs.
- **Not opened** (behind a paywall): J. J. Moré, G. Toraldo, SIAM J. Optim. 1 (1991) 93-113; Calamai and Moré, Math. Programming 39 (1987) 93-116; Nocedal and Wright, Section 16.7. The entry names them; everything used from them comes through [M], [P2GP] and the entry's text (the constants 0.01, 0.25, 0.1).
- No source of any solver was opened (GPCG, TAO, TRON, L-BFGS-B or another).

Taken from finished packs of this sprint: src/acc.rs from nu.qp-osqp (hash e1199d0af58f41ae; `most` removed), src/poll.rs and check/src/fixed.rs from nu.qp-ipm (hash 78d98fcbd8054248; `hit` removed in poll.rs). By their PROVENANCE.md: `two_sum`, `split`, `two_prod` are [ORO] Algorithms 3.1 to 3.3, the running sum is Algorithm 5.3 with a bound of the form of Proposition 5.5; the rest is their own. tools/mutants.py follows the runner of nu.qp-osqp.

# Routine by routine
"Own" means derived from the definitions in SPEC.md, or a number chosen by measurements.

| Routine | Follows |
|---|---|
| solver.rs `gradient_phase` | [M] (2.4), (3.5), (3.6), with the projection in the norm of D^-1, which [M] section 2 allows. Own: D, the first step length (least point along the projected gradient), the limit of 10 |
| solver.rs `search` | [M] section 2 (sufficient decrease) and section 3 (projected search). Own: the parabola with limits 0.1 and 0.5, the end at the first break point (q along the unbent part is a parabola, and any step up to its least point gives half of the slope or more), the change as s'(r + Hs/2) |
| solver.rs `face_phase` | [M] (3.2) to (3.4) and the rule of the binding set. Preconditioned conjugate gradients: derived from conjugacy in SPEC.md's notation (own). Own: which of two directions is taken at a flat one, going on with the same directions |
| solver.rs flat directions, rays | [P2GP] Algorithm 4.1, lines 6, 22 to 25. Own: 1e-13, the attempts and the waiting time between them |
| solver.rs `probe`, `set_metric`, `symmetric`, the rounds, Stalled | own |
| measure.rs `measure`, `held` | own: SPEC.md, The gradient test, Convexity and the gap. The idea to leave held variables out of the reference: the hostile review of round 1, and their load too: that of round 2 |
| measure.rs `dominant`, `margin` | Gershgorin's theorem: every eigenvalue is within sum |h_ij| of some h_jj (one line from the largest entry of an eigenvector) |
| measure.rs `from_diagonal` | own: a 2 x 2 block (the same idea as convex.rs of nu.qp-ipm, written anew) |
| measure.rs `prove`, `ray` | own: q along a line. Rounding to whole numbers: idea from nu.qp-ipm |
| measure.rs `Norm`, `capped`, `rounding` | own: scaling by the largest entry; the check review of round 2 found the overflow |
| matrix.rs | own |
| check/ | own, but fixed.rs. exact.rs: elimination on H_FF x_F = -g_F - H_FA x_A for each face |

Constants chosen here: 1e-13 (flat), 1e-14 and 1e-10 (dust), 20 (probe), 4 (patience), 1e-10 (symmetry, a function without `error`), 1e-16 (g = 0), 1e-15 (rounding of a gradient). The generator in tests and solver is linear congruential modulo 2^64 with the constants of the other packs (6364136223846793005 and 1442695040888963407, widely used ones; I did not look up their origin). No result depends on them.

# Test problems
Elastic-plastic torsion and journal bearing are named in [M] and in the entry, the obstacle problem in the entry only; the discretisations are own (five point formula, stated in tests/common/mod.rs), so iteration counts can't be compared with the paper's.

# Numbers in the tests
tests/fixed.rs: computed by tools/fixed_values.py (own; mpmath for the roots and the linear systems) from SPEC.md, or by hand. No published value is used.

# Documentation read for MERGE.md
MATLAB `quadprog` (mathworks.com/help/optim/ug/quadprog.html, R2026b), R `optim` (stat.ethz.ch/R-manual, package stats), the docstrings of SciPy 1.18.1 `minimize(method="L-BFGS-B")`, `lsq_linear`, `nnls` and of scikit-learn 1.9.1 `Ridge`. Nothing was copied.

# Black boxes (run only)
scipy 1.18.1 `scipy.optimize.minimize(method="L-BFGS-B")`; the pack nu.qp-ipm.
