# nu.qp-ipm: interior point method for sparse convex quadratic programs

## Problem
Given P (n x n, symmetric), q, A (m x n), rl, ru, l, u:

    minimise f(x) = (1/2) x'Px + q'x   subject to   rl <= Ax <= ru,  l <= x <= u.

Note the 1/2. Sides may be infinite; equal sides are equations. P = 0 is a linear program. Matrices are CSC (colptr, rowind, values).
P is given by its upper triangle, or in full: an entry below the diagonal must equal its mirror image, otherwise `NotSymmetric`.

Multipliers y (rows), z (columns), with r := Px + q - A'y - z the dual residual and y_i >= 0 at rl_i, y_i <= 0 at ru_i, z_j >= 0 at l_j, z_j <= 0 at u_j: the convention of
nu.lp-dual-simplex. Write v+ = max(v,0), v- = max(-v,0). c is the point of l <= x <= u nearest to 0, and dx = x - c.

## Units
A tolerance needs something to be relative to. One number for the whole problem is wrong: a time stamp 1.7e9 in one column would then excuse a row x3 - x2 >= 4 that is violated by 4.
So each condition has its own unit, made of the numbers that take part in it.
- Row i, side s: **R_i = |s - (Ac)_i| + reach_i**, with reach_i = min(max_j |a_ij|, max_j |a_ij dx_j| + min_j |a_ij|) over the entries of the row. An offset that is in l and in the sides does not count.
- Bound s of x_j: **B_j = 1 + |s - c_j|**. The 1 is the only absolute number here: the variables should be given in units in which 1 is not tiny.
  With variables that are all far below 1 the conditions below are weak: x = c can meet them far from the optimum. The solver goes on after they are met (Method 7), and with the default tolerance that gives the right objective in all problems without
  rows that were tried, but it is not part of the claim. A row can stay violated (Not claimed, "Very small variables"), and an infeasible problem can be Optimal: 1e150 x = -4 with 1e-150 <= x <= 1e-140 is, with `primal_residual` 5.
- Column j: **U_j = max_i |P_ij| + min(|q_j|, |(q + Pc)_j|)**, the second part taken as 0 when (q + Pc)_j is no more than rounding (2^-50 of its terms). The smaller of the two: where one variable of a pair has a bound at T and
  the other has none, c = (T, 0), and (q + Pc)_j alone would grow with T. A column with U_j = 0 (no cost) gets its unit from the costs it is
  linked to: breadth first from the columns with a cost, a row reached gets the unit **V_i = min U_j / |a_ij|** of a multiplier, over the columns reached before it, then a column without unit min V_i |a_ij| over the
  rows reached so far. 0 stays where no cost reaches; multipliers are 0 there.
- Stationarity in column j uses U_j, or if less |(q + Pc)_j| + reach of row j of P, when P has entries there.

Multiplying the objective by a number, or a row by one, multiplies these units by the same number (a multiplier's by the inverse). For a row nothing that is accepted changes (tested for powers of two: the same x, bit for bit).
For the objective conditions (a), (b), (d) and (f) do not change, but (g), which is the entry's own test, has a fixed 1 in it, and so have the caps in (c) and (e): in small units of the objective they ask for less.

## Statuses and what each one claims
All tests are made on the unscaled data with the vectors that are returned. t = `tol`, 1e-8 by default, between 1e-12 and 1e-2. The sums are formed in twice the working precision (Dot2) and a bound for
their error is counted against the claim. `primal_residual` and `dual_residual` are upper bounds; objective and gap are the computed values. "Rounding" below means 2^-50 times the sum of the
absolute values of the terms, the side or bound included: what it costs to write x, y, z as f64. It is excused in (b), (c) and (e) only, never in the gap, and only up to 1/1000 of the unit it is compared with. In (c) and (e) it is also capped by the tolerance.

- **Optimal.**
  (a) l <= x <= u exactly.
  (b) Each violation of a side of row i is <= t R_i + min(rounding, R_i / 1000). This allowance does not depend on t: with x near 1.7e9 the values of a row are multiples of 2.4e-7, whatever is asked for.
  (c) |r_j| <= t (unit of stationarity) + min(rounding, unit / 1000, t (1 + max |q_i|)).
  (d) No multiplier has a sign that belongs to an infinite side.
  (e) For each multiplier and its side, |multiplier| * distance <= t (unit of the multiplier + |multiplier|) (unit of the side) + min(rounding, (unit of the multiplier + |multiplier|) (unit of the side) / 1000, t (1 + |objective|)), with the units V_i, R_i for rows and U_j, B_j for columns.
  (f) |gap| <= t ((1/2) dx'P dx + sum_j |(q + Pc)_j dx_j| + the smallest U_j > 0), the first term taken as 0 if rounding in P makes it negative, where
  gap = sum(y+ (Ax-rl) + y- (ru-Ax)) + sum(z+ (x-l) + z- (u-x)) + r'dx = f(x) - `dual_objective`: the duality gap of the problem written in x - c.
  (g) **|gap| <= t (1 + |objective|)**, on the given data. In (f) and (g) the solver adds to |gap| the proven bound of the error with which it computed it, so the exact gap satisfies (g), and (f) with dx = x - c
  rounded to f64, which `check/` does too; it forms the gap exactly and allows nothing. What this rounding can do to the limit in (f), for P positive semidefinite and each r_j with a rounding error:
  with u = 2^-53, S the limit divided by t, and M = sum |dx_i P_ij dx_j|, it changes (1/2) dx'P dx by at most u sqrt(M) sqrt(2S) (Cauchy-Schwarz), up to terms in u^2. The error added to |gap| contains
  (2 * 3 * 2^-52)^2 M = 144 u^2 M, since r_j has at least three terms and |dx| <= |x|, so 144 u^2 M <= t S and the change is below sqrt(t) S / 5.

  Consequence for P positive semidefinite: every feasible w has f(w) >= f(x) - gap + r'(w - c). (Proof: f(w) >= f(x) + (Px+q)'(w-x), and Px+q = A'y + z + r; bound y'Aw and z'w below by the sides.)
  With r = 0 the gap is a proven bound. A contradiction between rows that is smaller than what (b) allows can pass as Optimal, see Not claimed. The term r'(w - c) is not in (g): where r_j points to a finite bound far away, f(x) can be above the optimum by |r_j| times that distance (RESULTS.md counts how often this matters).
  (b), (c) and (e) are local: a large number in one part of the problem does not loosen them in a part that no chain of rows and entries of P links to it. (f) and (g) are one number for all.
- **PrimalInfeasible**, **InfeasibleWithin.** `Certificate::Farkas{y, z, margin, radius}`, max |y| in (1/2, 1], no multiplier at an infinite side. Let e = A'y + z, and J the columns where e_j points to an infinite bound;
  b_j the finite bound of a column in J, or 0. A feasible x has sum(y+ rl - y- ru) + sum(z+ l - z- u) <= sum e_j x_j. Paying for e_j at the finite bounds (at b_j for J) leaves at least `margin` > 0, so
  **every feasible x has sum over J of |x_j - b_j| >= radius = margin / max_J |e_j|.** J empty: radius = infinity, there is no feasible point, status PrimalInfeasible: a complete proof.
  Otherwise the status is InfeasibleWithin: no point was found, and there is none within the radius (at least 1e8) of the points b_j, not of 0. There may be one farther out: with a finite bound of 1e8 or more on one side only it can be near 0 (x <= 1e15 and 4 x = -1 ends so). P plays no part.
- **DualInfeasible**, **NearUnbounded.** `Certificate::Ray{d, defect}`, max |d_j| in (1/2, 1], d exactly in the recession cone of l <= x <= u, q'd < 0, with a point x that satisfies (a) and (b). |(Pd)_i| <= defect * sum_j |P_ij d_j|, and
  (Ad)_i leaves the recession cone of row i by at most defect * sum_j |a_ij d_j|. Defect 0: DualInfeasible, f falls for ever along d, exactly (from a feasible point; that x meets (b) only up to the tolerance).
  Otherwise NearUnbounded: d is an exact ray of a problem whose entries differ from the given ones by at most this relative amount; the given one may have an optimum, usually very far out.
  Defect 0 needs q'd < 0 only, beyond the proven error of the sum. Otherwise |q'd| > 1e-8 S, S = sum |q_j d_j|, and defect <= 1e-8 |q'd| / S. With a defect up to 1e-14, the rounding of the data, NearUnbounded is preferred to an Optimal that passes (a) to (g). The usual case is P = B'B
  in f64: its rounding leaves a curvature of about 1e-16 where there should be none.
- **NotConvex.** `Certificate::Negative{v, value}`, value = v'Pv < 0 beyond its rounding error bound: a proof. Not claimed when |value| <= 1e-14 sum |P_ij v_i v_j|, because rounding a semidefinite matrix does this much.
  Nothing is solved. The whole matrix is tested: P is refused also when f is convex on the feasible set only.
- **Numerical, IterationLimit, Cancelled.** No claim. x, y, z are the best point found, with its true residuals (NaN if cancelled before a point was measured).
  `max_iter` (200) holds for each of at most four runs: the first one, its repetition from the last point, and the two auxiliary programs; `iterations` is their total. IterationLimit is returned only if the main run reached
  the limit: the first run, or its repetition if that is the one whose point is returned (it is when its error is smaller). An auxiliary program that does not fit into `max_factor_entries`
  ends as Numerical, not as `TooLarge`. If `cancel` says yes after a complete answer is in hand (an optimum; a proof; a ray together with a point), that answer is returned, not Cancelled.

If both programs are infeasible any of the four statuses about infeasibility may come, each with its certificate.
Errors (values, never a panic): sizes that disagree, bad colptr, index out of range, duplicate entry, NaN or infinite coefficient, **a number of the data other than 0 below 1e-150 or above 1e150 in magnitude (`Range`; infinite sides are fine)**, NaN side, l = +inf or u = -inf, crossed sides (with the index), P not symmetric,
bad options, a factorisation that needs more numbers than `max_factor_entries` (found by the symbolic analysis, before the allocation).

## Convexity test
C = S P S with s_j = 1/sqrt(P_jj), so diag(C) = 1. A negative P_jj, or P_jj = 0 with some P_ij != 0, gives v at once. Otherwise C + 1e-10 I is factored as LDL'. For a pivot k, v = S L^-T e_k has
v'Pv = d_k - 1e-10 |S^-1 v|^2; it is recomputed from P before it is claimed. If a pivot is <= 0 and rounding prevents the proof, the status is Numerical. If all are positive, the 20 smallest of those below 1e-6
are tried in the same way, because P may be provably indefinite within the shift; then P is accepted.
**Deviations from the entry.** (g) is its test of the gap, unchanged. Its tests |r| <= tol (1 + norm of the data) are replaced by (b), (c) and (e), which are relative to the numbers of the row or column, plus rounding.
Its convexity test takes P + 1e-10 norm(P) I: that accepts diag(1e12, -1) silently. The scaled test does not depend on the units of the variables.
**What can still pass:** lambda_min(C) between about -1e-10 and 0, when the 20 tries do not find it. The gap is then wrong by at most (1/2)(1e-10 + rounding) |S^-1 (x - x*)|^2.

## Method
1. Fixed columns are substituted; a column that is in no row and in no entry of P goes to its best bound; rows without entries or sides are dropped. Origin of x: c. The right-hand sides are formed from it in twice the precision.
2. Scaling by powers of two: each row and the cost by the exponent of its largest entry; up to 8 passes that divide rows and columns by the root of the geometric mean of their smallest and largest entry; then Ruiz
   equilibration of [P A'; A 0] and of the cost. x and the row values are then measured in units of the largest scaled side (at most 1e4 times).
3. Each finite side has a slack t > 0 and a multiplier; an inequality row i has its own variable s_i = (Ax)_i, eliminated by hand. Newton's equations reduce to the quasidefinite matrix
   K = [-(P + D), A'; A, E], D >= 0, E >= 0 diagonal.
4. Proximal terms: the matrix solved with is K + diag(-rho, delta), rho = 1e-10, delta = 1e-13 in scaled units. The reference point is the current iterate, so the right-hand side is unchanged and the solution of the
   program is a fixed point whatever they are. Refinement works against this matrix, not against K (the entry asked for the unregularised system: K is singular when the rows are dependent, and refinement
   against it then diverges). Both are raised together: tenfold after a step below 0.01, up to 1e4 times; a hundredfold when a factorisation
   gives a step that is not finite, as long as they are below 1e5 times. They are lowered again afterwards. rho is lowered, to 1e-14 at the least, when full steps leave the dual residual where it was.
5. LDL' in a fixed order. Order: variables with equal neighbourhoods are merged, then approximate minimum degree on the quotient graph; pivots without a diagonal entry of their own wait until a neighbour has been eliminated.
   Elimination tree, relaxed supernodes, multifrontal factorisation with a blocked dense kernel; the update of a leaf is added to its parent early, so that a few dense rows do not fill the memory. rho or
   delta is added, with the pivot's sign, to each pivot; a pivot below 1e-14 of the terms it was computed from is replaced by that bound.
6. Each solve: iterative refinement to a componentwise backward error of 1e-10; where a step gains less than a factor 2, up to 2 cycles of 5 steps of right-preconditioned GMRES. At most 8 corrections in all.
7. Mehrotra's predictor-corrector with sigma = (mu_aff/mu)^3, the residuals in the combined step multiplied by 1 - sigma, up to 5 of Gondzio's centrality correctors, one common step length, 0.99 of the way to the boundary.
   A point within 1e4 tolerances of being optimal is also tried with z = Px + q - A'y where the bounds allow that sign.
   After the tolerance is met: without inequalities up to 10 iterations go on while the error halves; with inequalities up to 20, while the sum of the absolute terms of the gap, with each r_j taken
   against the finite bound it points to, is above tol times the size of the objective's own terms or 1 + |objective|,
   whichever is less, and that sum or the products still halve. The best point is returned.
   That sum says nothing about a residual r_j while x_j is still at c_j. So a second number is formed with it: the sum over the columns with P_jj > 0 of |r_j| min(|r_j| / P_jj, distance of x_j to the bound that r_j points to), at least
   what x_j alone can still gain. If it is above tol (1 + |objective|) for the best point, it is added to the sum, and the up to 20 iterations go on whether or not anything halves or the points on the way meet the tolerance; a point
   that meets it and has a small second number replaces one that has not. This is the case of very small variables. It looks at one variable at a time and does not change what Optimal claims.
8. A run ends as Numerical after 30 iterations in which none of the primal residual, the dual residual, the products and the total error has fallen by a tenth, or after 7 steps in a row below 0.001.
   It is then repeated once from the last point as the origin, with refinement to 1e-13, up to 6 cycles, and rho = 1e-11.
9. Every iterate is tried as a Farkas vector and as a ray: as it is, a ray also without entries below 1e-9 of the largest, and rounded to small integer multiples (a complete proof for integer data). A complete proof, or one that leaves at most 1e-14 open (1/radius, or the defect), ends the run; the best weaker one is kept.
   If there is still no answer, two auxiliary linear programs, always feasible and bounded, are solved by the same code: the smallest total row violation (its multipliers are a Farkas vector if it is positive;
   left out if a feasible point is known that violates no row by more than tol / 100 in its unit) and the steepest direction q'd in the recession cone with |d_j| <= 1. Only then a weak proof is returned.
10. An optimal point is tried as a ray once more, also rounded to integers. If some r_j points to an infinite bound by more than rounding, and the problem has at most 10^4 entries or r is above tol / 100 in its unit, the second
   auxiliary program is solved: only a complete ray replaces the optimum. If it violates a row by more than tol / 100 in its unit, the first auxiliary program is solved too; a complete proof that the rows contradict each other
   replaces the optimum (x >= 1.7e9 and x <= 1.7e9 - 10 as rows of a free x: the violation of 5 is within the tolerance, the proof is exact).

## Cost
Each iteration: one factorisation, and 2 to 7 right-hand sides with at most 17 solves each (33 in the repetition). The memory for L and for the stack of update matrices is known before the numerical phase;
a caller can limit it by `max_factor_entries` (by default only the address space does). `needs(problem, options)` gives the count without solving: numbers and row indices of the factorisation for the problem itself, and for the
auxiliary programs too, in memory proportional to the entries; a solve with that many numbers allowed doesn't end as `TooLarge`. The rest is proportional to the nonzeros, except the ordering, whose time has no good bound (as for every minimum degree method).
`cancel` is asked after every 2^24 elementary steps at the latest in validation, scaling, ordering, analysis and factorisation, at every iteration and refinement step, and between the passes over the data when a point is measured or
a proof is tried; once it has said yes it is not asked again. One pass over the entries runs without a question.

## check/
(`check/exact.py` gives the reference values of tests/fixed.rs in rational arithmetic, `check/mutants.py` plants faults; what follows is the crate `qp-check`.)
A second program with the same definitions and no common code. Every sum that decides a condition above is formed exactly in integers and rounded once; the units and allowances are plain sums. The gap has no allowance and is evaluated from the definition f - g.
It also compares every number that the answer states (objective, dual objective, gap, residuals, margin, radius, defect, v'Pv) up to the rounding of twice the working precision; a residual may not be stated too small.
Limits:
- Convexity is tested in f64: Cholesky's method on each connected component of C + 1.1e-10 I. A component that needs more than 2e10 multiplications is not tested; `Numbers::convex` is then false, and examples/batch.rs says so.
- Limits on slopes and defects are taken 1.001 times as large; margin and radius may be understated by up to 4 and 8 times; numbers above 1e290 are not compared (v'Pv is: below the range of f64 it must be stated as -inf), and products below the normal range of f64 are allowed their rounding.
- It proves (a) to (g), not that x is near an optimal point.

## Not claimed
- A polynomial bound for these step rules, or success when the interior of the primal or the dual is empty: Numerical, or an answer that passed the tests above.
- Uniqueness, a vertex, or a small error of x. If P is nearly singular many x pass: a least squares line through time stamps by the normal equations has lost its information already in X'X; give the residuals as variables instead.
- An accuracy better than the unit of a free variable, or of one with 0 inside its bounds. These have c_j = 0: with q_j = -1.7e9, P_jj = 1 the residual r_j may be 17. Bounds near the solution avoid this.
- That contradictions below the tolerance are found: x1 + x2 >= 1 and x1 + x2 <= 1 - 1e-9 is Optimal, and so are rows x <= 1700000001 and x = 1700000002 in some problems. A proof is returned if one is found (Method 10), and that is all.
- That a slow fall is found: a problem without an optimum can end as Optimal when the slope of the objective is below the tolerance and Method 9 and 10 find no exact ray in f64.
- An answer for free variables, or for multipliers, next to large offsets. With x_j free near T, r_j can't be made smaller than about |P_jj| ulp(T), and the gap contains r_j x_j: if |P_jj| ulp(T) T is above tol (1 + |objective|), no x in f64
  is known to pass (g), and the status is Numerical with the residuals. Bounds near the solution, or a shifted variable, avoid this.
- **An objective near the optimum when P is singular along a direction or P = 0, q falls along it by about 1e-8 of the entries of P (for P = 0: of q) or less, and the bounds are far away.** min 2 (x1 - x2)^2 + 3e-8 x1 + 1e-8 x2 with
  -1e9 <= x1, x2 <= 1e9 is Optimal with f = -5.7e-17; the optimum is -40, at (-1e9, -1e9) (with 1e8: -4). All of (a) to (g) hold: r is below the tolerance, but r_j times the distance to the bound is not small. A caller can test this: (Px + q - A'y - z)_j times the distance to the bound it points to, against 1 + |f|.
  A linear program: min 8.999999993 x1 - 3.000000003 x2 with 3 x1 - x2 = 0 and -1e11 <= x1, x2 <= 1e11 is Optimal with f = -3.7e-9; the optimum is -1600/3, at x2 = 1e11.
- **Very small variables: a row that is met, or an objective near the optimum when `tol` is large.** The unit of a row contains its entries as if x were of size 1. Where x is so small that tol max |a_ij| is above the side itself, x = c passes (b)
  though it violates the row by the whole side, for every tolerance if x is small enough: P = [1e34], q = 4e17, 1 <= 2e17 x <= 2, 0 <= x <= 2e-17 is Optimal at x = 0 with f = 0 and
  `primal_residual` 1, for tol from 1e-12 to 1e-2; the optimum is 17/8, at 5e-18. The caller sees it: `primal_residual` is as large as the side. RESULTS.md counts how often this was met: not down to a unit of 1e-14 with tol = 1e-8, but from 1e-4 with tol = 1e-2.
  For the costs the same weakness exists in (c) and (f), and Method 7 goes on there: P = [1.3e17 -8e16; . 5e16], q = (1e8, -2e8), x <= 0 passes at x = 0 with f = 0 and ends at the optimum -1/26, at (-7.7e-10, 0). What Method 7 looks at is
  one variable at a time, so with a coarse tolerance and variables that are strongly linked by P the objective can be off by more than `tol` suggests: P = 1e4 [19 1 2; . 9 14; . . 22], q = (300, -100, -100), 0.02 <= x1 <= 0.03, x3 <= 0
  gives 43.99 with tol = 1e-2 and 39.25003 with 1e-3; the optimum is 39.25. Give the variables in units in which they are not tiny.
- Every finite bound is taken literally: write infinity for "no bound". From about 1e8 on, a finite bound that stands for "none" can cost the answer (Numerical); from about 1e14 on, a one-sided one can end a feasible problem as InfeasibleWithin.
- An answer for data beyond 1e-150 to 1e150: it is refused. Within this range no product or quotient of two numbers of the data overflows or falls below the normal range. A product of three can, and a product with x, y or z: where a sum then isn't finite the status is Numerical,
  and units and residuals below 2.2e-308 are not told apart: q = (-1e-150, 0), P = 0, rows -9e149 x1 - 1e-150 x2 = 0, -1 <= x1 - x2 <= 1, x1 + 9e149 x2 free, -1 <= x2 <= 1 is Optimal with r_2 = 1.1e-450,
  as large as its unit; both are 0 in f64.
- An answer where the terms of a row are very large against its unit. The bound for the rounding of k terms is (2k 2^-52)^2 times the sum of their absolute values, more than the rounding itself; if it is above 1e-3 units, or
  for a row with a multiplier y if |y| times it is above tol (1 + |objective|), a right answer can end as Numerical. Measured with y = 1 and a unit of 2, by powers of ten, the first terms without an answer:
  without a multiplier 1e28, 1e25, 1e22 for 10, 100, 1000 terms; with one 1e20, 1e17, 1e14.
- An answer in f64 for every range of coefficients within that: RESULTS.md counts the problems without one.
