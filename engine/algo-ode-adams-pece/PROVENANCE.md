# Provenance
| Part | Place | Origin |
|---|---|---|
| Method: modified divided differences, PECE, local extrapolation, update of the differences | src/step.rs `attempt` | adapted from DSTEPS, SLATEC 4.1 (public domain, LICENSE-SLATEC.txt), blocks 2 and 4. Rewritten: differences not scaled in place, times kept instead of psi, no restoring |
| Coefficients beta, sigma | src/formula.rs `step_coefficients` | adapted from DSTEPS, block 1, as direct products of the times; definitions in SPEC.md |
| Coefficients g and g_k - g_(k+1) | src/formula.rs `step_coefficients` | Own: Gauss quadrature of the product, SPEC.md, "Formulas". DSTEPS's recurrence is not used |
| Gauss points and weights | src/formula.rs `GAUSS` | computed by tools/gauss.py (Newton's method on Legendre's P_7, 40 digits) |
| Constants of the estimates | src/formula.rs `MOULTON` | computed at compile time by the recursion sum_(m<=i) gamma_m/(i+1-m) = 0 for the Adams-Moulton coefficients Own derivation: gamma_m = int_(-1)^0 (-1)^m C(-s, m) ds, so sum gamma_m t^m = int_(-1)^0 (1 - t)^(-s) ds = -t/log(1 - t) by the binomial series; times -log(1 - t)/t = sum t^i/(i + 1) it is 1, and the coefficient of t^i gives the recursion. Checked against exact integration (check/src/lib.rs, and check/reference.py, whose fractions stand in the test in src/formula.rs). DSTEPS has them as a table of 3 digits (GSTR), not copied |
| Choice of order and step, their constants 1/2, 0.9, 2^(q+1), start-up phase, halving, order 1 after 3 failures | src/step.rs `attempt`, `refused` | adapted from DSTEPS, blocks 2, 3, 4. Own: h/4 after values that aren't finite, the lower limit h/100 |
| Floor of the step, 4 spacings of t; end fitting | src/lib.rs `smallest`, `try_step` | the number 4 is DSTEPS's FOURU; "raised once" and the halving of the last two steps are own |
| First step | src/step.rs `first_step` | Own, SPEC.md; the idea of a trial Euler step to estimate y'', and the limit of 100 trial steps, are also those of `select_initial_step` in scipy/integrate/_ivp/common.py, SciPy 1.18.1, which names Hairer, Norsett, Wanner, Solving ODEs I, Sec. II.4 as its source; read after the code was written, not adapted; the book was not opened. The formula for h and the constants 0.2, 1e-3, 1e-6 are own. DHSTRT was read, not adapted |
| Compensated sum | src/step.rs `attempt` | Own arrangement of Knuth's two-sum (T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005), 1955-1988, Algorithm 3.1 TwoSum, which it ascribes to Knuth; opened at tuhh.de/ti3/paper/rump/OgRuOi05.pdf). DSTEPS's own round-off control (PHI(.,15), PHI(.,16)) serves the same end |
| Interpolant and its derivative, powers | src/formula.rs `Piece`, `products`, `integrals` | Own derivation, SPEC.md, "Between the steps". DINTP (H. A. Watts) was read, not adapted; the idea of a term that joins y_n and y' on both sides is its |
| Stiffness score | src/lib.rs `judge` | Own, constants from examples/stiffness.rs. DDES counts 50 steps of order <= 4; not used, because of its false alarms (SPEC.md, "Stiffness") |
| Raising of rtol to 100 * 2^-52 | src/lib.rs `Integrator::new` | Own choice (the same as the pack nu.ode-rosenbrock) |
| Norms | src/step.rs `weigh`, `size`, `root_sum` | from the documentation of odeset (MathWorks) and the usual root mean square; scaling by the largest entry is own |
| Shape of the interface (Options, Output, Stop, Error, Dense, bounds) | src/lib.rs | after the pack nu.ode-rosenbrock's src/lib.rs, written for this pack |
| Differences of given start values | src/step.rs `append` | Own: phi_(i+1)(new) = phi_i(new) - beta_i phi_i(old), from the definition |
| Replay of order, step, refusals and stops | check/src/rules.rs | Own, from the text of SPEC.md: D_j as the distance of f from the polynomial through the last j values. The rules themselves are DSTEPS's, as above |
| Planted faults | tools/plant.py | the list `F`: 48 own, the others from the reviews of this pack; the list `G`: own |
| Fixed numbers of tests/fixed.rs | tests/fixed/values.rs | Own: check/reference.py, from the text of SPEC.md in 50 digits (mpmath); the constants of the estimates and the coefficients of five meshes as exact fractions |
| Check of a trajectory; exact coefficients | check/src/lib.rs | Own: ordinary divided differences, integration in powers of s; integers for the exact ones |
| Kepler's equation, Bessel's series, Bernoulli's equation, RK4 with extrapolation, xorshift | tests/, examples/ | textbook mathematics; tests only |
| Arenstorf orbit's constants | tests/problems.rs, examples/compare.rs, tools/ | mass, start and period as PyMGRIT's documentation prints them (pymgrit.github.io/pymgrit/applications/arenstorf_orbit.html, opened), after M. J. Gander, E. Hairer, Nonlinear convergence analysis for the parareal algorithm, Domain Decomposition Methods in Science and Engineering XVII, Springer 2008 (not opened); the run at 1e-12 closes to 6e-11 |

Opened: SLATEC 4.1 dsteps.f, ddes.f, dintp.f, dhstrt.f (netlib.org/slatec/src), before the code was written; ddeabm.f, dhvnrm.f, d1mach.f, i1mach.f and xermsg.f were fetched, the first three to build the comparison only. They are not in the pack.
Documentation read: MathWorks' pages of ode113 and odeset (Dec 24, 2026).
Not opened: L. F. Shampine, M. K. Gordon, Computer Solution of Ordinary Differential Equations, Freeman 1975 (the book of these codes); known through the queue's entry and the comments of DSTEPS.
Opened for MERGE.md: L. F. Shampine, M. W. Reichelt, The MATLAB ODE Suite, SIAM J. Sci. Comput. 18 (1997) 1-22, sections 5 and 6 (a copy at tlakoba.w3.uvm.edu/math6737/paper_Matlab_ode_suite.pdf): ode113 is a PECE code with local extrapolation whose algorithms follow STEP closely.
Black boxes, called only: DDEABM (compiled, tools/ddeabm.f90, tools/switch.f90), SciPy 1.18 `solve_ivp` and `ode("vode")` (tools/compare.py). ode113, deSolve and Octave were not run: not on the machine.
