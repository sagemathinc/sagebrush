# Provenance
| Part | Place | Origin |
|---|---|---|
| Step: predictor, Newton iteration and its constants, error estimates, order and step selection, retries | src/step.rs `Stepper::step`, `corrector`, `weigh`, `size` (Rms) | adapted from DDASTP, DDAWTS, DDANRM (the Rms norm) and DDASSL, SLATEC 4.1 (public domain, LICENSE-SLATEC.txt). Rewritten: differences are not scaled in place, coefficients come from the points, kept F_y and F_y' |
| Coefficients | src/step.rs `coefficients` | adapted from DDASTP, SLATEC 4.1, as direct formulas in the points; definitions in SPEC.md; checked in rational arithmetic by check/ |
| Difference Jacobian, dense and by groups of a band | src/step.rs `differences` | adapted from DDAJAC, SLATEC 4.1; the increment's last term and the retry with the other sign are own |
| Interpolation | src/step.rs `Piece::eval` | Own: Newton's form and the product rule, SPEC.md. DDATRP was read; it computes the same polynomial |
| First step | src/lib.rs `drive` | the rule of DDASSL (0.001 of the interval, 0.5/norm of y'), adapted from DDASSL, SLATEC 4.1; the lower bound of 32 rounding units of t0 was proposed by a reviewer |
| LU, dense and banded | src/lu.rs | Own derivation, SPEC.md. DDASLV and DDAJAC call LINPACK's DGEFA and DGBFA; those were not opened |
| Event location | src/lib.rs `root`, `drive` | Own: two secant steps, then one bisection, in turn, ends kept on either side |
| Test of the start, central differences | src/start.rs | From the pack nu.implicit-consistent-ic (same author); SPEC.md |
| Second look at small unknowns, plateau rule | src/start.rs `small`, src/step.rs `plateau` | Own, SPEC.md, "Small unknowns" |
| Level below which entries of the kernels are 0 | src/index.rs `kernel`, src/qr.rs `last_pivot` | Own derivation, SPEC.md, "Rounding in T and U" |
| F_y' from the user's F_y + a F_y' | src/start.rs `separate` | The fault (a = 1) was found by an outside reviewer (Dec 23), who tried a = 2^66 and a division. The error bound, a = 2^300, the rule for entries that can't be seen, the second a and the test of linearity are own, SPEC.md, "F_y' from `Combined`" |
| Slopes of y'_j that F doesn't contain, after a first step fails | src/step.rs `Stepper::step`, `absent` | Own, SPEC.md, "The start" |
| Count of steps held at the smallest size | src/step.rs `held` | Own, SPEC.md, "Order and step"; equal steps compared to 1e-9 as a reviewer proposed (DASSL compares its variables exactly) |
| Larger increments after a Newton failure | src/step.rs `increment`, `boost` | Own, SPEC.md, "Newton" |
| Index test | src/index.rs | Own derivation from Kronecker's normal form, SPEC.md, "The index test"; the same file as in nu.implicit-consistent-ic. The first version scaled the rows of the two matrices apart and was wrong (reviews of Dec 23) |
| Blocks of F_y', kernels block by block | src/index.rs `blocks`, `scaled`, `coupling` | Own: a depth-first search from rows to columns and back (textbook), and the reason for it derived in SPEC.md, "Blocks". The fault it cures (circuits in pF called `Higher`) was found by an outside reviewer, whose own repair (rows of zeros scaled up) was in the version before and is gone |
| First scaling, sweeps | src/index.rs `sweep` | Own: divide by the largest entry of rows and columns in turn (common practice) |
| Second, fitted scaling; it is part of the index test, which is made with both | src/index.rs `balance`, `log`, `power` | The idea, least squares for the logarithms of the entries, is known (A. R. Curtis, J. K. Reid, On the automatic scaling of matrices for Gaussian elimination, J. Inst. Math. Appl. 10 (1972) 118-124; recalled, not opened; they solve it by conjugate gradients). The iteration here, means of rows and columns in turn, is derived from the least squares condition in SPEC.md, "Scaling"; removing entries of rounding size before it, and the rule that `Higher` in either scaling wins, are own |
| S formed twice with an exact Jacobian | src/index.rs `scaled`, `coupling` | Own, SPEC.md, "Rounding in T and U" |
| Steps for F_y' that F feels | src/index.rs `feel`, `first_steps` | Proposed by an outside reviewer (Dec 23), who estimated the size of y' from F_y and F_y'; written afresh from the description, that file was not read. The formula, the two rounds, the smaller steps outside the domain and the guard for F curved in y' are derived in SPEC.md, "The step for y'" |
| Rank modulo 2^61 - 1 | tests/circuits.rs `rank` | Own, plain elimination; the criterion with [B, 0; C, B] is derived in SPEC.md of nu.implicit-consistent-ic |
| Test of the user's Jacobian, at many scales, undecided means kept; F standing still counts against an entry (asked for by a reviewer, rule own) | src/step.rs `agrees` | Own, SPEC.md, "The user's Jacobian" |
| QR with column pivoting | src/qr.rs | Copied from the pack nu.implicit-consistent-ic; Householder's method first written from memory, then derived again, SPEC.md; "Remaining norms" own derivation |
| m-th root | src/step.rs `root` | Own: Newton's method for y^m = x from above |
| Fixed step and order | src/lib.rs `fixed_step` | Own; backward differences |
| Residual check, `trajectory`, rational arithmetic | check/src/lib.rs | Own, from the definitions; interpolation by Neville's scheme and its derivative (textbook, written from memory of the recursion; it follows from uniqueness of the interpolating polynomial) |
| Numbers in tests/numbers.rs | check/reference.py | Own: the formulas of SPEC.md in 40 digits (mpmath) and in fractions; it follows the same definitions as src/, not its recursions |
| Random numbers of the tests | tests/common/mod.rs | xorshift64* (S. Vigna 2016), recalled, its numbers later compared with the preprint arXiv 1402.6246; tests only |

Opened: SLATEC's ddastp.f, ddajac.f and ddatrp.f before the code was written. The weights, the Rms norm, the first step and the test for too much accuracy (DDAWTS, DDANRM, DDASSL)
were written from memory of DASSL; ddawts.f, ddanrm.f and the lines of ddassl.f on the first step and the accuracy test were read only after the first review, and agree. Also opened: the library's guide, at https://netlib.org/slatec/.
Not opened, known through the queue's entry and general knowledge of the field:
- K. E. Brenan, S. L. Campbell, L. R. Petzold, Numerical Solution of Initial-Value Problems in Differential-Algebraic Equations, SIAM 1996 (DASSL, convergence for index 1).
- L. F. Shampine, Solving 0 = F(t, y(t), y'(t)) in Matlab, J. Numer. Math. 10 (2002) 291-310.
- R. Lamour, R. Maerz, C. Tischendorf, Differential-Algebraic Equations: A Projector Based Analysis, Springer 2013 (index matrix of the first version; no longer used).
Documentation read: MATLAB's pages of ode15i and decic (R2026b), the R help page of deSolve's daspk, Octave's help of ode15i.
Black boxes, called only: deSolve `daspk` (tools/daspk.R), GNU Octave 8.4 `ode15i` (tools/ode15i.m). None of their source was opened or shown.
Robertson's reactions in the tests: H. H. Robertson, "The solution of a set of reaction rate equations", in Numerical Analysis: An Introduction, 1966, and E. Hairer, G. Wanner, Solving ODEs II (neither opened; the three rates recalled).
The entry's Robertson values at t = 40 were reproduced to the accuracy given in RESULTS.md.
