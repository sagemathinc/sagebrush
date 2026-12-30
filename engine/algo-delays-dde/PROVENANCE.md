# Provenance

## Papers and documentation
- Opened: L. F. Shampine, S. Thompson, Solving Delay Differential Equations with dde23 (tutorial, March 23, 2000;
  people.whitman.edu/~hundledr/courses/M467F02/tutorial.pdf): the idea of the method (the (2,3) pair, Hermite
  interpolation, points where a low derivative jumps, iteration for long steps), what the options, events and
  restarts mean. Its examples were run while the solver was written; the tests in this repository have problems of our own.
- Opened: MathWorks' documentation pages dde23, ddeset, deval and "DDE with Constant Delays"; the CRAN manual of
  deSolve, pages dede and timelags.
- Opened: L. F. Shampine, M. W. Reichelt, The MATLAB ODE Suite (tlakoba.w3.uvm.edu/math6737/paper_Matlab_ode_suite.pdf):
  only its remark that the Hermite cubic is the free interpolant of the (2,3) pair.
- Opened later by a colleague who traced every step of the code to its source (Dec 23), read by the author only through that report: M. Al-Sayed Ali and
  others, Mixed-Precision in adaptive Runge-Kutta method for large ODE systems, arXiv 2605.23727, section 2.2, Table 1 (the pair's numbers); L. F. Shampine, Error
  Estimation and Control for ODEs, eqs. (7) and (8) (error per step, prediction of h); L. F. Shampine, H. A. Watts, Global Error Estimation for Ordinary
  Differential Equations, ACM Trans. Math. Software 2 (1976) 172-186, section 4 (growth at most 5 times and none after a failure, p. 178; a smallest step of 26 units
  of roundoff "so that the various arguments in the Fehlberg formulas can be distinguished", p. 179).
- NOT opened, because no free copy could be reached; named as the origin of the ideas only: P. Bogacki,
  L. F. Shampine, A 3(2) pair of Runge-Kutta formulas, Appl. Math. Lett. 2 (1989) 321-325,
  doi:10.1016/0893-9659(89)90079-7; L. F. Shampine, S. Thompson, Solving DDEs in Matlab, Appl. Numer. Math. 37 (2001)
  441-458; Hairer, Norsett, Wanner, Solving Ordinary Differential Equations I, II.4 and II.17; Bellen, Zennaro,
  Numerical Methods for Delay Differential Equations.

## Every loop
| Place | Origin |
|---|---|
| src/tableau.rs, scripts/tableau.py | The pair of Bogacki and Shampine 1989; adapted from SciPy integrate/_ivp/rk.py (class RK23), version 1.18.1, LICENSE-SCIPY.txt. The author first wrote the numbers from memory, then compared them with that file; the script derives them again from the nodes and two weights, and a unit test checks the order conditions. Both times are kept apart: the numbers stood in the code on Dec 22, SciPy's file was opened on Dec 23 |
| src/tableau.rs `E2`; src/solver.rs, the second estimate | Own derivation, SPEC.md, Method 5 (Dec 24). No publication was searched for or read on it |
| src/solver.rs, first step | Adapted from SciPy integrate/_ivp/common.py (select_initial_step), version 1.18.1, LICENSE-SCIPY.txt, which cites Hairer, Norsett, Wanner I, II.4. Changed: the norm; a zero or non-finite scale falls back to 1e-6; h0 is cut to the first break and the largest step before the second call of f; the result falls back to h0 if it isn't finite. The constants 1e-15, 1e-3 and 100 were written a day before that part of the file was opened |
| src/solver.rs, next step after a test | 0.9, 0.2 and no growth after a rejection: adapted from SciPy integrate/_ivp/rk.py (lines 8, 10, 149-164), version 1.18.1, LICENSE-SCIPY.txt; there a step needs an estimate < 1, here <= 1. The largest growth 5: chosen while writing; Shampine and Watts 1976 have it too. The halving of a short rest, and that the length planned before a cut still counts, are our choices |
| src/solver.rs, rtol raised to 100 eps | The number is that of SciPy integrate/_ivp/common.py (validate_tol, lines 47-51), version 1.18.1, LICENSE-SCIPY.txt; written before the file was opened. SciPy raises rtol = 0 too, this code doesn't |
| src/solver.rs, smallest step 8 eps | Derived in SPEC.md, Method 5; the purpose is that of Shampine and Watts 1976, p. 179. Rounds 1 to 5 had 16 eps, chosen while writing without a reason. SciPy's rk.py has 10 spacings of doubles. 100 eps for the shortest lag is our choice |
| src/solver.rs, the bound 1e300 (`HUGE`) | Own: keeps the sums in `cubic` below the largest double |
| src/solver.rs, continuing, counting what is stored | Own, SPEC.md, Output |
| src/solver.rs, implicit sweeps | Iterating is the tutorial's (section 3). The bound with 4/27 and the limit 1/8 are derived in SPEC.md, Method 4 (from the pair's estimate only), but for the rounding down to 1/8; 4 sweeps are our choice, with the measurements in RESULTS.md. The derivations were made after the values had been proposed by the colleague's report. Halving h when the sweeps don't settle: as in SciPy's bdf.py (line 383) and radau.py (line 478); starting from the last step's interpolant: as in radau.py (line 454). Rounds 1 to 5 had 5 sweeps, from the queue entry, and a limit of 0.1 |
| src/solver.rs, error norms | Max and Two: the ddeset page. The larger of the step's two ends, and the root mean square: adapted from SciPy integrate/_ivp/rk.py (line 146) and common.py (line 65), version 1.18.1, LICENSE-SCIPY.txt. `two`: own, divide by the largest magnitude, then sum squares (a first version, which had the scale and sum form of BLAS dnrm2, was removed) |
| src/solver.rs, pieces and one-sided values; src/past.rs | Own derivation, SPEC.md, Method 3 |
| src/tree.rs | The rule "one order higher after each lag" is the tutorial's (section 2); the code, merging and ranks are own, SPEC.md, Method 1; the distance 8 eps is derived in "Times that count as one" (rounds 1 to 5: 10, from the queue entry) |
| src/solver.rs, pausing and going on; src/lib.rs, `into_parts`, `from_parts` | Own, SPEC.md, "Pausing" |
| src/tree.rs, `sort` | Own: a merge sort of sorted runs, so that it can be stopped |
| src/dense.rs, cubic | Own: the cubic in powers of x fixed by two values and two slopes. Search: own use of binary search |
| src/events.rs | Bisection on a change of sign (intermediate value theorem). The width of the last bracket, 4 eps: as in SciPy integrate/_ivp/ivp.py (line 77). A zero at t0 with a direction: our decision. A first version (regula falsi with Illinois' weights and a clamp at the ends) was written from memory and was removed |
| check/src/lib.rs | Own. The 5-point Gauss-Legendre rule in closed form (roots of the Legendre polynomial of degree 5); a unit test checks it up to degree 9 |
| check/src/taylor.rs | Own: products and shifts of power series |
| tests/stress.rs, check/tests/verify.rs, random numbers | Test data only, written from memory: a linear congruential generator with Knuth's MMIX multiplier, and SplitMix64 (Steele, Lea, Flood 2014) |
| scripts/times.py | Own random search |
| scripts/reference.py, tests/fixed.rs | Own: SPEC.md, Method 1 to 6, written a second time in 40-digit arithmetic (mpmath); it prints the constants of tests/fixed.rs. The first step's rule and the controller are the SciPy rules named above |
| scripts/plant.py | Own: plants the faults of RESULTS.md, "Ready for the merge" |
| examples/settled.rs | Own measurement for SPEC.md, Method 4; the cubic through given values in Lagrange's form. The same generator as in tests/stress.rs |
| scripts/marriott.py | Classical Runge-Kutta 4 with cubic interpolation at half steps |

Three reviews of this pack (Dec 23) are the origin of tests/review.rs, a fourth that of tests/decay.rs. Two of the sixth version (Dec 24) found the false bound for the second estimate and the
other points of RESULTS.md, "The seventh version"; the equation in tests/numbers.rs, `the_second_estimate_can_move_much_more_than_the_step`, is from one of them.

## Black boxes
- deSolve's dede (scripts/dede.R and one-off runs on the Marriott-DeLisle problem). A failed first call printed R's
  one-line error messages; no source of deSolve was read. Printing args() of dede and lagvalue showed their argument
  lists, which the manual has too. The runs before Dec 23, 08:30Z were made without `options(warn = -1)`: no R warning
  appeared in the output that was read. Two errors were printed with R's usual text: the call in them was the author's own
  (`lagvalue(t - 1)`, `lagvalue(t - 12)`), once with a list of the names of the calling functions; no expression from
  a deSolve function was shown, and nothing of it was used.
- SciPy 1.18.1's solve_ivp(method="RK23") (scripts/rk23.py).
- MATLAB was not available, and none of its files was read.
