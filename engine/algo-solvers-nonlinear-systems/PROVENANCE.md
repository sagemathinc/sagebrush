# Sources

No code was adapted, so there is no licence file. The source of no other program was read. Everything in `src/`, `tests/`, `check/` and `examples/` was written for this pack.

## Papers and reports that were read
| used for | source |
|---|---|
| test systems, starts, starts x10 and x100 (`tests/common/mod.rs`, `check/systems.py`) | J. J. Moré, B. S. Garbow, K. E. Hillstrom, *Testing unconstrained optimization software*, Argonne report ANL-AMD-TM-324, section 3 (published in ACM TOMS 7, 1981) |
| hybrid method: scaling by column norms, trust radius, the cosine test GTOL (`newton.rs`, `dogleg`, `gradient`) | J. J. Moré, B. S. Garbow, K. E. Hillstrom, *User guide for MINPACK-1*, ANL-80-74; the text, not the program listings |
| line searches and trust regions in general (none of our formulas) | J. J. Moré, D. C. Sorensen, *Newton's method*, ANL-82-8; the NEOS guide's page on line-search and trust-region methods |
| forcing terms, choice 2 and its safeguard, Algorithm INB (`krylov.rs`) | S. C. Eisenstat, H. F. Walker, *Choosing the forcing terms in an inexact Newton method*, SIAM J. Sci. Comput. 17 (1996), sections 2, 2.1, 3.1 |
| what is known about convergence (SPEC.md) | S. C. Eisenstat, H. F. Walker, *Globally convergent inexact Newton methods*, SIAM J. Optim. 4 (1994), section 6: Theorem 6.1, Corollary 6.2 |
| Broyden's good update and its inverse form (`broyden.rs`) | C. G. Broyden, *A class of methods for solving nonlinear simultaneous equations*, Math. Comp. 19 (1965), equations 4.4 and 4.5 |
| Anderson acceleration, equivalence with GMRES (`fixed.rs`) | H. F. Walker, P. Ni, *Anderson acceleration for fixed-point iterations*, SIAM J. Numer. Anal. 49 (2011), 1715-1735, Assumption 2.1 and Theorem 2.2 (read again in the paper for round 2) |
| updating the QR factors, dropping the oldest column by condition, mixing | H. F. Walker, *Anderson acceleration: algorithms and implementations*, WPI report MS-6-15-50 (2011). Its MATLAB appendix was not read |
| deflation operator M = 1/\|x - r\|^p + sigma | P. E. Farrell, Á. Birkisson, S. W. Funke, *Deflation techniques for finding distinct solutions of nonlinear partial differential equations*, arXiv 1410.5620, Definitions 2.1 and 2.5 (a review found the shifted operator of the HTML page of version 2 as Definition 5, equation 12) |
| projected Newton step, then a safeguard step, for bounds | C. Kanzow, A. Klug, *An interior-point affine-scaling trust-region method for semismooth equations with box constraints*, Comput. Optim. Appl. 37 (2007) 329-353, read as Preprint 261 (Würzburg, 2005): equations 11 and 12 (the projected Newton step; we do not shorten it by their sigma of equation 13, so our iterates may lie on the bounds), the test 14 and Algorithm 2.1, step S.2 |
| greedy colouring of the columns (`sparse.rs`) | A. H. Gebremedhin, F. Manne, A. Pothen, *What color is your Jacobian? Graph coloring for computing derivatives*, SIAM Review 47 (2005), Algorithm 3.2, Lemmas 3.13 and 3.14 |
| reverse Cuthill-McKee order; GMRES, restarts, right preconditioning | Y. Saad, *Iterative methods for sparse linear systems*, 2nd edition, Algorithms 3.3, 6.9, 6.11 and 9.5 |
| estimate of the 1-norm of the inverse (`la.rs`) | N. J. Higham, F. Tisseur, *A block algorithm for matrix 1-norm estimation, with an application to 1-norm pseudospectra* SIAM J. Matrix Anal. Appl. 21 (2000) 1185-1201, read as MIMS EPrint 2006.145: Algorithm 2.1 (the 1-norm power method) with the changes named after it: at least two iterations, the vector of equation 2.1, an end when the signs repeat |
| one-sided Jacobi rotations for `condition2` and `eigen` | J. Demmel, K. Veselić, *Jacobi's method is more accurate than QR*, LAPACK Working Note 15, the section "One-sided Jacobi" |

## Derived in SPEC.md
- The step of the backtracking (`newton.rs`, `backtrack` and `model_minimum`): section "The step of the backtracking". Round 1 had this step as a list of cases without a
  named source; that code was removed, and the present one was written from the derivation. No program was opened for it.
- Blocked Householder QR (`la.rs`, `block_apply`), the update of the QR factors in Broyden's method (`broyden.rs`, `Qr::update`), the Levenberg step as a stacked
  least-squares problem (`newton.rs`, `levenberg`): section "Formulas of the linear algebra".

## Second-hand
- Wegstein's formula: the documentation page of `polykin` (fixpoint_wegstein), which quotes J. H. Wegstein, CACM 1 (1958) 9-13. The paper itself was not seen.
- Steffensen's formula: as written in arXiv 2306.01219 and 2507.11746.
- Complex-step derivative: MathWorld and the abstract of W. Squire, G. Trapp, *Using complex variables to estimate derivatives of real functions*, SIAM Review 40 (1998). The paper itself was not seen.

## Not found, so not used
The books of Dennis and Schnabel and of Kelley, and Kanzow's 2001 paper on active-set Newton methods for bounds. What we decided ourselves and support only by experiment:
the Levenberg fallback with its values of mu and the order in which its steps are shortened, the interval [0.1, 0.5] for the factors of the line search, the forcing term's lower limit 0.5 tol_f/|F| (the linear residual
need not be smaller than half of what the stopping test asks), the limits 0.999 and 1e-3, the form of the local-minimum test with its directions, its moves of 1e-3 to 1 and 1e-4 to 1, the limit 1e-14, the second-order part with its limits of 20 variables and 1e-6, the condition number
from which J counts as singular (with 0.1/eps for all n three runs of the suite at n = 100 that converge now did not), the order of the three steps with bounds, the trial factors 1, 0.5, 0.1 of Broyden's method,
the restart rules of the limited-memory form, the duplicate rule of `find_solutions` with its limits 10, 1e-5 and 1e-3.

## Documentation read for MERGE.md
The docstrings of SciPy 1.18.1 (`optimize.root`, `newton_krylov`, `anderson`, `broyden1`, `fixed_point`); MATLAB's page of `fsolve` (R2026b); the manual page of the R package nleqslv 3.3.5. No code.

## Black boxes that were run
SciPy 1.18.1 (`optimize.root`: hybr, lm, broyden1, krylov, anderson) with NumPy 2.5.1, for the comparison in RESULTS.md. The checks use mpmath and NumPy. No value in `tests/` comes from SciPy.

## Numbers in the tests
- `tests/common/values.rs`: written by `check/second.py`, a second implementation in 40-digit arithmetic with other linear algebra.
- `tests/pins.rs`: the condition estimates and the Levenberg step in a permuted band from `check/pins.py` (exact fractions; 40 digits); the inputs of the known limits are written from the tables of the reviews; the rest by hand.
- The Hilbert-matrix condition numbers in `src/la.rs`: `check/hilbert.py`, 40 digits.
- The least |F|^2 of Chebyquad with n = 8 in `tests/behaviour.rs`: `check/chebyquad8.py`, 40 digits.
- 19.58383155375 = ln 3.2e8 in `tests/behaviour.rs`: mpmath, 20 digits.
- The other expected values follow by hand from the problem; the comment beside each says how.
