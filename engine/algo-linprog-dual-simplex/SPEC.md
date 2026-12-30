# nu.lp-dual-simplex: bounded dual simplex method for sparse linear programs

## The problem and the sign convention
Minimise c'x subject to rl <= Ax <= ru, l <= x <= u. A is m x n by columns (colptr, rowind, values); bounds may be
infinite; rl_i = ru_i is an equation. With row multipliers y put z = c - A'y. At an optimum y_i > 0 only where row i is
at rl_i, y_i < 0 only at ru_i, z_j > 0 only at l_j, z_j < 0 only at u_j. So y is d optimum / d row side, the sign of
SciPy's marginals. Dual objective: sum(y+ rl - y- ru) + sum(z+ l - z- u).

## Interface
`solve(&Problem, &Options, Option<&Basis>, &mut dyn FnMut() -> bool) -> Result<Solution, LpError>`; the closure is the
cancel check, called at least once per iteration and inside factorisations (see Cost), and returning true to stop.
`Solution` has the status, x, y, z, the objective, the basis (each column and row basic, at lower, at upper, or free at
0), the iterations, the residuals and the proof. `iterations`, and with it `max_iterations`, counts the basis changes of
all phases and strategies, failed ones too, and the bound flips of the primal clean-up; flips of the dual ratio test, or
when boxed variables are placed at the start, are not counted: 100 columns can change sides in one iteration. A basis of
an earlier solve is accepted as a warm start; when it leads to no answer the solve starts again without it.

## What is claimed
All claims are about the data as given, not the scaled copy, and are tested by the solver itself before it answers. Sums
that decide a claim are formed without rounding error (Shewchuk expansions, `src/exact.rs`) and rounded once, with a
relative error below 2^-52 and the exact sign. A product of two numbers is exact unless it is nonzero and below 2^-968
(about 3e-292) in magnitude. A proof (Farkas or ray) that would need such a product, or a sum that overflows, is not
given. In the test of an OPTIMAL answer such a product counts with an error of at most 2^-1075, and a sum that overflows
fails the test.
- OPTIMAL: every column bound and every row bound holds within `primal_tol` (default 1e-7, absolute); every wrong-signed
  y_i, or component of the exact c - A'y, is at most `dual_tol` (default 1e-7) times min(1, max |c_j|), or `dual_tol`
  when c = 0. Here any nonzero multiplier of a basic or free variable is wrong-signed, but none of a variable with two
  equal bounds is. The basis has m members; nonbasic columns sit exactly on the bound that it names (or at 0 when
  free), nonbasic rows on theirs up to `primal_tol`. The basis was factored, so it is not singular up to rounding;
  that is not proved.
- INFEASIBLE with `Proof::Farkas`, radius infinite: a complete proof over the real numbers. y_i has no component on an
  infinite side, no z_j of the exact z = -A'y that is not 0 meets an infinite bound, and sum(y+ rl - y- ru) + sum(z+ l -
  z- u) >= margin > 0, the sum bounded below with all rounding counted. INFEASIBLE with `CrossedRow(i)` or
  `CrossedCol(j)`: that lower bound exceeds its upper bound.
- INFEASIBLE WITHIN (`InfeasibleWithin`), radius finite: the same, but some exact z_j that should be 0 is rounding dust
  and meets an infinite bound. Proved is only that no feasible x has |x_j| <= radius on those columns; there may be
  feasible points farther out. Radii below 1e7 are not given. The radius is at most `f64::MAX`: 1e-160 x >= 1e160 has
  the solution 1e320, which is not an f64, and gets this status.
- UNBOUNDED with `Proof::Ray`, defect 0: x is feasible within `primal_tol`, c'd < 0, and d and Ad lie in the recession
  cone of the bounds, all exactly. So c'x has no lower bound over the feasible set if that set is not empty. That it is
  not empty is known within `primal_tol` only, as for OPTIMAL.
- NEAR UNBOUNDED (`NearUnbounded`), 0 < defect <= 1e-9: x and c'd < 0 as before, but d or Ad leaves the cone by up to
  defect * max |d_j|. This does not prove that the problem is unbounded: min -x with 1e-10 x <= 1, x >= 0 has the
  optimum -1e10, and without scaling it gets this status. What holds: x + t d for t >= 0 violates each row by at most
  `primal_tol` + t * defect * max |d_j|, while c'x falls by t |c'd|. The defect depends on the units of the rows.
- The two weaker statuses, and NUMERICAL below, are additions to the entry, whose INFEASIBLE and UNBOUNDED are the
  complete proofs only.
- Both primal and dual infeasible: INFEASIBLE, INFEASIBLE WITHIN or NUMERICAL. A ray is only reported with a point that
  is feasible within `primal_tol`; when such a point exists the other statuses are possible, within their tolerances.
- LIMIT, CANCELLED: the basis reached, no claim about the problem. When a factorisation is cancelled this is the last
  basis that was factored; at first the logical one. NUMERICAL: no basis passed the tests above. It is an honest failure
  and never replaced by a guess. A stop, or the iteration limit, during the last clean-up (Method, 6) returns the
  OPTIMAL answer found before, also when the clean-up would have found the problem unbounded. The basis of a LIMIT,
  CANCELLED or NUMERICAL answer has m members, but may be singular (it was seen on data over 9 orders of magnitude, after pivots that were rounding
  noise); as a warm start it is repaired.
- The numbers of every answer, whatever its status: z = c - A'y and the objective c'x are rounded once from exact sums
  (relative error at most 2^-52, plus 2^-1074 for each product); `primal` is the largest violation of a bound or row, or
  distance of a nonbasic row from its named side; `dual` the largest multiplier, as reported, that is wrong for the
  named side (both signs are right when the two bounds are equal); `gap` is |c'x - dual objective| for the reported x, y
  and z, leaving out multipliers on infinite sides, and infinite when a sum on the way overflows. When x, y, z, an
  activity or the objective overflows, partial sums included, or bounds are crossed, all three are infinite and x, y, z
  and the objective mean nothing (they are never NaN). A violation that alone is above the largest double makes only
  `primal` infinite.
- Errors, never panics: sizes that disagree, bad column pointers or row indices, a duplicate entry, NaN or infinite c or
  A, a NaN bound, l = +inf, u = -inf, a starting basis of the wrong shape, tolerances outside [1e-10, 1e-3].
  `Room`: the factors of a basis need more than `Options::room` bytes (default: no limit). `Stopped`: the cancel check said
  stop in a pass over all the data, where there is no answer to give back; elsewhere a stop ends with CANCELLED.
- Every call ends, also without a limit: a run of either simplex method gives up after 10000 + 100 (m + n) iterations,
  and there are at most 8 strategies (16 with a start), each with a bounded number of runs. What then remains is
  NUMERICAL. This is no useful bound of the time: for 10^5 rows and 2 10^5 columns it is 3 10^7 iterations a run. Use
  the cancel check.
- The same input, options and seed give the same run.

## Not claimed
An answer. The tolerances are absolute and tested on the given data, so data that spread over many orders of magnitude
often end as NUMERICAL. With coefficients, costs and bounds up to 10^+-4 (`check/scaled.py`) that is 0.7 percent of the
problems up to 6 x 8 and 23 percent of those from 10 x 10 to 59 x 79. Causes: the basic solution is so large that its
rounding errors exceed 1e-7; or a ray is known, but not a point that is feasible to 1e-7. Each strategy looks for two
feasible points at most, so that there may be others: NUMERICAL does not say that a problem has no good answer. HiGHS
answers most of them, not always within these tolerances (RESULTS.md).
Unix times: near 1.7e12 (milliseconds) doubles are 2.4e-4 apart. Schedules, whose rows only subtract one time from
another, were solved exactly in all tests. A row that does more with raw times, also in seconds and also with small
integers as coefficients, often has no double solution within 1e-7 and ends as NUMERICAL: 545 of 800 random problems in
seconds. So does a line fit with raw milliseconds as a coefficient. Subtract the first time, and choose a unit near the
spread of the data. The solver cannot do this itself, as the answer is about the data as given. Also not claimed: that a
warm start gives the status of a cold one on such data (an OPTIMAL problem may become INFEASIBLE WITHIN on nearly
parallel rows); polynomial time; which optimal vertex is returned; exact feasibility (nu.lp-certify); that a problem
within the tolerance of the border between two statuses gets one rather than the other (a problem that is infeasible by
less than `primal_tol` may be reported OPTIMAL). The gap |c'x - dual objective| is reported, not bounded: a z_j of 1e-9
at an x_j of 1e9 is within the claim. Nor is the error of the objective of an OPTIMAL answer bounded: a wrong-signed
multiplier within the tolerance matters when nothing stops the variable. The last clean-up (Method, 6) is there to
remove these. It leaves multipliers below 1e-11 (scaled), so OPTIMAL still occurs on unbounded problems, mostly when one
cost is large and another tiny: min 2 x1 + 1e-12 x2, -4 x1 = -24, 0 <= x1 <= 9, x2 free gets OPTIMAL 12. In the 8800
small problems of `check/offsets.py` an exact simplex method found two such answers, both from ties in decimals that are
none in binary. The rate depends on the data: with integer costs times 1e-6 to 1e-13 a review found 66 in 3000, and 5 in
1800 with one cost up to 10^12 times smaller than another.
Nearly parallel rows: a multiplier near 1e-9 may be taken for rounding dust. x1 - x2 >= 1, (1 + 9e-10) x2 >= x1, x >= 0
has feasible points from x2 = 1.11e9 on, and gets INFEASIBLE WITHIN with that radius; a bounded problem can get NEAR
UNBOUNDED in the same way. So the two weaker statuses do not say that the problem is infeasible or unbounded. The seed can decide between a
complete proof and its weaker status (27 of 18000 problems, most of them small, in a review; 6000 had nearly equal rows and gave most of the 27), and on nearly parallel rows
between OPTIMAL and NEAR UNBOUNDED (1 of them).

## Method
Logicals r = Ax turn the problem into [A, -I](x, r) = 0 with bounds on all n + m variables; the reduced cost of the
logical of row i is y_i. Powers of two scale rows and columns, which is exact short of overflow and underflow; the tests
of the answer use the data as given in any case.
1. Dual feasibility: boxed variables are put on the right bound. If other variables are dual infeasible, the box problem
   (4.7) of Koberstein's thesis is solved by the same dual code, free variables with bounds +-1000. A negative optimum
   there gives a recession direction with c'd < 0; the problem with c = 0 then decides between UNBOUNDED and INFEASIBLE.
2. Dual simplex: leaving row by dual steepest edge (largest infeasibility^2 / weight), weights by Forrest and Goldfarb's
   dual algorithm I; entering column by the bound flipping ratio test in groups with Harris bounds (6.20) to (6.24); a
   step that would go backwards is made 0 by a cost shift (6.2.2.3). Ties of the leaving row are broken by a random
   order of the rows, fixed by the seed. This departs from the entry, which asks for the smallest index: on a chain x_i
   + x_(i+1) >= 1 that takes the rows one after the other, the rows of the inverse get long, and the time grows with m^2
   (16 s against 1 s for 40000 rows).
3. Costs are perturbed (6.3.1) at a cold start or when the method stalls, with weight 1 also for columns of 1 and 2
   entries. With `perturb: false` a problem with many ties can cycle and end as NUMERICAL, also a small one with entries 0
   and 1 (2 of 8400 in a review; none with the default). At the end the true costs return and a primal simplex (Devex weights, Harris ratio test, bound flips)
   removes the dual infeasibilities that show up.
4. The basis is factored by singletons and Markowitz pivots and updated by Forrest and Tomlin's rule; it is factored
   again after min(100 + m/200, 2000) updates (6.26), when the fill exceeds three times the fresh factors, or when the
   row and column values of the pivot differ relatively by more than 1e-7.
5. The answer is recomputed from a fresh factorisation with refinement, unscaled and tested. If a test fails the solve
   goes on from that basis with tolerances tightened variable by variable, then without scaling.
6. An OPTIMAL answer that has a multiplier of the wrong sign above 1e-11 (scaled data) on a side without a bound is
   worked on by the primal simplex with that tolerance, and replaced if the result passes
   the same tests and its largest wrong multiplier is no larger than before, or by a ray.
   When all costs are below 1 they are scaled up by a power of two first.
7. When there is a ray but the point found for it is not feasible within the tolerance, a second one is looked for from
   the logical basis with zero costs.

`src/lu.rs` is the small basis LU of this pack; the full one is the entry nu.lp-basis-lu.

## What check/ tests
`check/` recomputes all of the above from the problem with a fixed-point accumulator that holds every sum of products of
doubles exactly, and compares every number of the answer, with the tolerances of the solve. Data, tolerances, answers or
sums that are not finite are refused; a sum counts as finite when it rounds to a double. Exceptions: an infinite
`primal` is right when the violation is not below the largest double, an infinite `gap` when the terms of c'x and of the
dual objective add up to half the largest double or more. When all three residuals are infinite, only this
is tested: the lengths, a basis of m members on sides that exist, no NaN, and that there is a reason (crossed bounds, an
infinite number, or a sum whose terms add up to half the largest double or more); the values of x, y, z and the
objective are not. The relative dual tolerance, `dual_tol` times min(1, max |c_j|), or `dual_tol` when c = 0, is applied
by `check/` itself, in exact arithmetic. It also tests whether the basis is singular, by elimination modulo 2^61 - 1,
and refuses an OPTIMAL, UNBOUNDED or NEAR UNBOUNDED answer with a singular one. It says "untested" instead when more
than 1200 rows are left as a dense part, or after 4 10^8 steps, which sparse bases without singletons reach from about
20000 rows on; the answer is then accepted, and the output says so. That a status goes with its kind of proof, and a
radius of at least 1e7, is tested in `tests/common/judge.rs`, which the tests and `examples/run.rs` share.
`check/mutants.py` plants faults in `src/` and `check/` and demands that the tests find each. `check/fixed.py` computes the
exact solutions of `tests/fixed.rs` in rational arithmetic.

## Cost
One iteration costs up to four sparse triangular solves, one product with the rows of A, scans of length m or of the
number of infeasible rows, and the ratio test: at most 8 passes over its k candidates and a sort, O(k log k). Memory O(m
+ n + nonzeros + fill), all of it proportional to input that was handed over, except the fill of the factors (at most
the order of m^2). A factorisation takes time up to the order of m^3: 120 s for 9000 random columns of 9 entries.

The cancel check is called once per iteration, once per BTRAN when the weights are computed, and after every 4 10^6
entries that a factorisation touches. Between two calls lies work proportional to m + n, the entries of A and those of
the factors, but for the sorting in a ratio test: reading and scaling the problem, building the lists of new factors, a few
triangular solves, the exact tests of the answer. Measured: 0.05 to 0.1 s for a ratio test with 400000 candidates, 0.03 s
inside a factorisation, 0.8 s after the one for m = 9000 (1.3 GB of factors), and 3 s for the exact tests on a
triangular matrix with 8 10^6 entries.
