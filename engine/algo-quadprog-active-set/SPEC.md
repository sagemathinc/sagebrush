# nu.qp-active-set: general dense quadratic programs

## What is in the engine already
Nothing: `engine/` and `lib/` of our own code have no quadratic programming (searched for active set, QP,
Goldfarb, simplex, interior point; `lib/_sage_milp.py` and `lib/_matlab_optim.py` are Python and have no QP).
This pack uses the crate `sagebrush-nd` (feature `library`) for matrix products only.

## Problem
Data: `H` (n x n), `g`, `A` (m x n), `cl <= A x <= cu`, `l <= x <= u`, optional start `x0`. Minimise

    f(x) = 1/2 x'Hx + g'x      on      F = { x : cl <= Ax <= cu, l <= x <= u }.

`H` may have any inertia. Infinite bounds are `+-inf`; `cl_i = cu_i` is an equality. Matrices are row-major.
Only the symmetric part `(H + H')/2` enters `f`, and that is what is used.

**Range.** `n >= 1`. No size is refused: memory and the callback end what is too large. The results below were measured up to n = 2000, m = 100000.
**Errors (values, never panics).** wrong lengths; NaN anywhere, or an infinite entry in `H, g, A, x0`;
`|h_ij - h_ji| > 1e-12 max|H|`; `l_j > u_j` or `cl_i > cu_i`; a lower bound `+inf` or upper bound `-inf`;
a bad option; data whose scaling leaves the double range (finite nonzero bounds or gradients that would become 0 or infinite, scaled
numbers above 1e140, those of `x0` too, which are looked at before `x0` is moved into the bounds: a start of 1e300 is an error, `Range`, also for a harmless problem); `Cancelled` (by a callback).

## Output
`x`, `y` (rows), `z` (variables). With one of the four KKT verdicts `Hx + g = A'y + z` up to the reported residual; with the others `y`, `z` and the
stationarity residual are 0 and say nothing (for `Unresolved`: whatever was left). `y_i, z_j >= 0` where the lower
bound is in the working set, `<= 0` at the upper bound, any sign on equalities, 0 outside the working set; the working set `W`
(active constraints whose normals are linearly independent up to rounding, each with its side; with nearly parallel rows they can be exactly dependent); the inertia of `Z'HZ`, `Z` a basis of the null space
of the normals in `W`; the convexity finding; the flag `strict`; iteration count; measured residuals; and one verdict. `iterations` counts the steps of both phases (and of both runs after a far start).

| verdict | meaning |
|---|---|
| `Global` | KKT point, and `H` positive semidefinite **proved** (below) |
| `NearGlobal` | KKT point, and only `H + s diag(H)` positive semidefinite is proved, `s` tiny and reported; `x` can be far from the minimiser for the `H` given |
| `StrictLocal` | KKT point satisfying the sufficient condition (S) below |
| `KktPoint` | KKT point; `Z'HZ` has no negative eigenvalue beyond rounding; nothing more is claimed |
| `Unbounded` | a feasible `x` and a ray `d`; proved if `exact = true`, otherwise judged up to rounding and possibly false (P3); never given for a `Definite` `H` |
| `Infeasible` | there is no feasible point: proved (P4), with a Farkas vector `(y, z)` |
| `IterationLimit` | the current point; `feasible`: phase 1 had finished, and the rows pass the end test |
| `Unresolved` | the final checks failed; the point and its residuals, no claim. Expected for ill-conditioned data and for numbers of very different size (RESULTS.md has counts), not excluded for others |

"KKT point" means here: the end test below was passed, so rows, working constraints and the gradient are right up to the rounding errors of their own terms,
no more, and a row is excused only as far as the rule for rows in the end test allows. For the last working set the KKT system is solved again with residuals in twice the working precision, so the error of `x` is normally far below what the residual alone would allow.
This is not proved. It is only tested: the last correction of `x`, and the one that the rounding errors of the reduced gradient could cause, have to be below `1e-6 max|x|` (or `1e-6 |g|/|H|`, if that is more), or all of `x` below `1e-10` of the largest `|x|` met on the way (a minimiser that is 0 up to rounding), otherwise the answer is
`Unresolved`. The test covers the directions in which a curvature was found; where the curvature of `Z'HZ` counts as zero (`inertia.zero`), `x` is one point of a flat set. For `NearGlobal` a small curvature can be counted as zero although it is real, and then `x` can be wrong in all digits.
At `x` near 1e9 a row may be missed by up to about 1e-4 (n small), at 1e12 by about 0.1, if this can be repaired without a change of `f` (end test); otherwise by no more than the rounding level of the data.

No verdict except `Unresolved` comes with a number that is not finite; only `radius` (P4) can be `inf`. Where one would, the answer is `Unresolved`. `rows_rel` of a violated row whose terms are all 0 is a quotient by `2^-1022`, cut to the largest double. `objective` is `f(x)` for the `x` returned, summed in twice the working precision
(Dot2): its error is a few `eps |f(x)|` and some `n^2 eps^2` times the sum of the absolute terms `|x_i h_ij x_j|` and `|g_j x_j|`. Only where a product leaves the range in which Dot2 works (factors above about 1e300) is the plain sum given, with an error of a few `n eps` times these terms. `strict` is never set beside `KktPoint`.

(S): there is a subset `P` of the active constraints with `g(x) = A_P' mu`, `mu` strictly of the right sign on the
inequalities of `P`, and `v'Hv > 0` for all `v != 0` with `A_P v = 0`. Then `x` is a strict local minimiser: this is (2.2)
of Gill, Murray, Saunders, Wright (1991), "GMSW" from here. It is weaker than asking for strict complementarity on *all* active
constraints, so `StrictLocal` can also be given at points with zero multipliers or redundant active constraints,
where it is still true. `strict` is reported next to `Global` too: there (S) means that the minimiser is unique. The program decides it, and `StrictLocal`, for the `x`, `y`, `z` returned: a multiplier
returned as 0 is not in `P`. The rest is judged with the tolerances below, not proved.

## Method
0. *Scaling.* `x = D xs`, rows times `E`, powers of two from Ruiz's iteration on the matrix `[H A'; A 0]`.
   Scaling by a power of two is exact unless the result is subnormal.
1. *Phase 1.* Minimises the sum of the violations by projected steepest descent on a working set, with a line search through
   the kinks of the piecewise linear sum. At a stationary point a constraint with a wrong multiplier leaves; if there is none and
   violations remain, the multipliers form the Farkas vector, if they prove that there is no feasible point (P4). If they do not, phase 1 goes on with tolerances at the rounding level, and ends as `Unresolved` if it stops there again
   without a proof.
2. *Phase 2* (GMSW sections 2, 4, 6.2). Orthogonal `Q = [Z Y]`, `A_W Q = [0 L]`. The start gets temporary constraints, chosen by a
   pivoted Cholesky factorisation of `Z'HZ`, so that the reduced Hessian is positive definite (GMSW 4.4).
   A constraint leaves only at a minimiser on the working set, so `Z'HZ` never has more than one nonpositive eigenvalue
   (GMSW Lemma 3.4). It is kept as `Z = [Z1 z]`, `R'R = Z1'HZ1`, `r = R^-T Z1'Hz`, `delta = z'Hz - r'r`: by Sylvester's law `Z'HZ` has the
   inertia of `diag(I, delta)`. If `delta > 0` the step is Newton's; otherwise it runs along
   `d = z - Z1 R^-1 r`, for which `d'Hd = delta` and `Z1'Hd = 0`, with the sign that makes `g'd <= 0`, to the first blocking constraint.
3. *Ratio test.* Harris's two passes: the largest pivot among the constraints reached before any violation exceeds its tolerance,
   smallest index among ties. After 30 steps without progress the bounds outside the working set are moved
   outwards by different pseudo-random amounts below the tolerance (fixed seed), and moved back at the end.
4. *Last steps* (`settle`). The tolerances of phase 2 are relative to the largest terms, and beside a penalty of 1e14 they hide numbers of size 1. So the KKT system of the working set is solved by
   iterative refinement: residuals of both its parts in twice the working precision, `x` held as a sum of two doubles. The step to that point is made as far as the constraints allow; a constraint that
   stops it joins the working set. A constraint whose refined multiplier has the wrong sign leaves, if that matters (below), and a slope along a column of `Z` without curvature is followed. This goes on until nothing is left to do.
5. *End test.* Zero-multiplier constraints are dropped together and `Z'HZ` tested again by pivoted Cholesky. If this shows a direction of
   negative curvature that can be followed in either sign, it is followed and phase 2 starts again. So saddle points such as the origin for
   `x1 x2` on a box are left. If it is positive definite, (S) holds.

## Tolerances
All in the scaled variables `xs`; `X_j = |xs_j| + 1e-5 M`, `M` the largest `|xs_k|` met on the way; `level = 32 (n+10) eps`, `eps = 2^-52`.
- While iterating, constraint `i` may be violated by `ft * sum_j |a_ij| X_j`, and a multiplier or reduced gradient counts as zero below `ot * max_j(|g_j| + sum_k |h_jk| X_k)`.
  At the start `ft` and `ot` are the options `feas_tol` and `opt_tol` (both 1e-9 by default). They are **not** the accuracy of the answer:
- End test. One of the four KKT verdicts, or `Unbounded`, is only given if in the original data every row violation is at most `level sum_j |a_ij x_j|`, and (KKT)
  every working row is active within the same bound, every working variable is exactly at its bound, and every component of `Hx + g - A'y - z` is at most `level` times the sum of the
  absolute terms *of that component*. Only rounding is excused: 1e-9 of the terms can be more than all that a constraint asks for (`x2 - x1 >= 1` with `x >= 1.7e9`).
  `l <= x <= u` holds exactly for every returned `x`.
- Rows beside a large `x`. Where the terms of a row are far larger than the data, their rounding hides what the row asks for: two rows that differ by 0.2 % seem to hold both at `x` near 1e17, and the
  nearest point where they do has another value of `f`. So one of two things is asked as well (`tied` in `src/report.rs`; the misses in twice the working precision, in scaled units). Either every violated row, and every working row at its side, is missed by at most `level`
  times its own bound (for the bound 0: times the smallest other bound of the problem that is not 0, or `|g|/|H|` if all are 0). Or the misses can be repaired beside `x`: the smallest pivot of `L`, relative to its row, is above 1e-4; a step
  of `2 sqrt(k) / pivot` times the largest miss of the `k` working constraints is less than what every other constraint has left; and `sum |y_i| miss_i` is at most 1e-9 of the sum of the absolute terms of `f`.
  If neither holds, the iteration goes on with smaller tolerances, and ends as `Unresolved` if that does not help. No start other than the one given is tried for this (but see the last point on far starts).
  This is a test, not a proof. Many problems with nearly parallel rows end as `Unresolved` for it, also some whose answer would have been right (counts in RESULTS.md).
- Unless `H` is proved definite, two more conditions guard against an `x` so large that `g` is lost in the rounding errors of `Hx`: in scaled units every component of the residual, and
  (where no variable's multiplier takes it up) `2 eps` times the sum of its terms, is at most `1e-3 max|g|`. For `g = 0` nothing is asked.
- In phase 1 a reduced gradient counts as zero below `1e-10` (`eps` times the number of violated constraints, if that is more), and in the ratio test a constraint as parallel to the step `p` below `1e-11 max|p|`. After multipliers that proved nothing the two bounds are
  `level` times the terms of the gradient, and `8 (n+10) eps max|p|`, up to the end.
- An answer that fails is sharpened: the iteration goes on from there with `ft / 100` (not below `2 (n+10) eps`) if a constraint failed, `ot / 1000` (not below 1e-15) if the gradient did, and so on until the
  test is passed or both are at their ends. So a contradiction between constraints that is larger than the rounding errors is met by phase 1 with a tolerance below it.
- Refinement: at most 14 corrections, as long as `x` or the multipliers settle by a factor of 2 each time. The sums are those of Dot2 (Ogita, Rump, Oishi), so the corrections are not limited by the size of the terms, only by `eps cond` of the
  KKT matrix, which has to be below about 1/2.
- Last steps: the constraints count as violated above `2 (n+10) eps sum_j |a_ij| X_j`. A step that a constraint stops is ignored only if it is below `32 eps L`, `L` the larger of `max|x|` and `|g|/|H|`. A multiplier `mu_i` of the wrong sign matters if it is more than `16 eps` times the
  terms of a gradient component it enters, or if the step `|mu_i| / d'Hd` along the direction `d` that leaves only this constraint is above `32 eps L`. If `d'Hd` counts as zero, it matters above `16 eps` times the terms of the slope `g'd`; the same bound decides
  whether a slope along a flat column of `Z` is followed. These terms are `|g|`, the multipliers of the rows and what is left of the gradient, each component at least `1000 eps` times the largest gradient term and `4 eps |H| max|x|`.
  For `WithinRounding` they are the terms of `Hx + g`.
- If a slope or a multiplier that matters cannot be followed, or a multiplier did not settle and could matter, the answer does not pass. If the last steps end for another reason (at most `2 (n+m) + 50` changes, and `n + 20` rounds with the test for negative curvature),
  an answer that passes is in doubt: the iteration goes on with `ot / 1000` as below, and if that ends in anything but another accepted KKT point, the first answer is given.
- If the test fails, entries of `x` (not those held at a working bound) and `y` below `level` times the largest `|xs_k|`,
  (or `|g|/|H|`), or gradient term, met on the way are set to 0 and the test is made again: where the exact value is 0, a rounding error is as large as the terms it is measured against.
  If it still fails with the smallest tolerances, the verdict is `Unresolved`.
- If `M > 1000 max|xs|` at an apparent optimum, `M` is forgotten and the iteration goes on with the tolerances of the present `x` (at most 5 times).
- Entries below `1e-10` of an earlier size become 0 if `x` still satisfies the working constraints and the reduced gradient condition at its own size.
- `delta` counts as zero below `8 (n+10) eps (sum_i |z_i| |h_i| + r'r + |d| sum_i |d_i| |h_i|)`, `|h_i|` the norm of row `i` of `H`, `d` the direction above. The first term covers the rounding errors in `z`
  itself. The last is what a change of `H` by some `eps` of its rows does to `d'Hd = delta`: for a long `d` it is far above the others.
  A `delta` below 1000 times this is computed again as `d'Hd - |R^-T Z1'Hd|^2`, with `Hd` and `d'Hd` in twice the working precision, while `d` is corrected (up to three times) to make `Z1'Hd` small. It then counts as positive (negative) above (below)
  `level |d| |Hd| + level^2 sum_i |d_i| |h_i| |d|` and 1/1000 of what was subtracted: rounding errors in `d` explain no more than that. For a `Definite` `H` the first two terms are left out.
  For `WithinRounding` the bound is at least `(n+10)/4 eps sum_i h_ii d_i^2`: `H` is taken for a matrix known up to rounding. Such a curvature is used all the same if `f` has a slope there in the last steps.
  In the last steps every column of `Z` that the pivoted Cholesky factorisation leaves over is asked in this way.
- A direction found flat (slope below `ot` times the terms times `|d|`) is released again only when its slope is 100 times that.
- A multiplier counts as zero for `strict` if it is returned as 0, if it is below `opt_tol` times the sum of the absolute terms in every gradient component it enters, below 16 times its last correction, or if in all these components it is below
  `8 (n+10) eps^2` times the largest such sum: that is the rounding error of the residual it comes from.
- For `inertia` and `strict` a curvature `r_jj^2` counts as zero below `(4 eps / pivot)^2 max_i |h_i|`, `pivot` the smallest pivot of `L` relative to its row: `Z` is known no better when the working normals are nearly parallel. Not for a `Definite` `H`.
- The options `feas_tol` and `opt_tol` near their lower ends (1e-13) can turn an answer that the defaults find into `Unresolved`.
- After a start that leaves `|xs| > 10^4` the problem is solved again from 0, within the same iteration limit, and that answer is given, if the first one was `Unresolved`, or if `H` is semidefinite but not proved definite
  and the first one was not `Unbounded`: the value does not depend on the start then, and nothing keeps `x` far out along a flat direction. In the other cases only phase 1 is run from 0, and if that
  finds a Farkas vector, `Infeasible` is the answer.

The residuals are reported, so a caller can apply a stricter rule.

## What is proved
Here "proved" means: a mathematical statement about the doubles given, under IEEE double arithmetic with rounding to nearest.

**(P1) Convexity.** `Definite`: `H` is positive definite. `Semidefinite`: `H` is positive semidefinite. `NotConvex`: `H` has a negative eigenvalue.
`WithinRounding(s)`: `H + s diag(H)` is positive semidefinite (`H` itself was not decided).
*Proof.* A negative diagonal entry, or a zero one in a nonzero row, or `h_ij^2 > h_ii h_jj`, exhibits a 2 x 2 (or 1 x 1) principal minor that is negative.
Zero rows do not matter. The others are scaled by powers of two to `S` with diagonal in `[1/2, 2)`; this is a congruence, up to underflow, which
the term `k 1e-300` below exceeds. By Rump's Theorem 2.3 with his bound I, a Cholesky factorisation of a k x k matrix `B` that runs to completion proves
`lambda_min(B) > -c`, `c = gamma_(k+1) (1 - gamma_(k+1))^-1 tr B + 3k(2k + max b_ii) eta`; by his Theorem 2.8 one that breaks down proves
`lambda_min(B) < c`. We use the larger `c = 1.01 (k+3) u tr S + k 1e-300`, `u = 2^-53`, which is larger for every `k` below 10^12. (i) `S - cI` completes: `S` is definite (his Corollary 2.4).
(ii) `S + 1.02 c I` breaks down: `S` has a negative eigenvalue (his Corollary 3.1; `sum beta''` is about `k^2 u`, far below the 1 % between the constants for every matrix that fits into memory). (iii) `S + 1.02 c I` completes:
`S + s0 I` is semidefinite with `s0` the sum of the two shifts and the rounding of the diagonal, and `I <= 2 diag(S)`, so `s = 2 s0` serves.
His lemmas allow any order of the sums. Ours are blocked, partly nested, and may use fused multiply-adds: a product then passes through at most as many inexact
additions as there are terms before it is compared with `r_ii r_ij`, as in his Lemma 2.1, additions of 0 are exact, and a fused operation has one
rounding error less. The divisions and roots are the ones he assumes. If `H` is not exactly symmetric, `5 k u` is added to the shifts:
`s_ij` is then `h_ij + h_ji`, rounded once, times a power of two. The sum of two doubles has a relative error of at most `u`, and none if it is subnormal, so entries of `S`
change by at most `u |s_ij| <= 2.1 u`, hence eigenvalues by at most `2.1 k u`. (Halves are never formed before scaling, except of numbers whose sum overflows: the half of a subnormal
number is rounded, with an error that scaling would enlarge.) Results that scaling makes subnormal are covered by `k 1e-300`, as above.
Between (i) and (ii) the question is decided in integers when `H` is exactly symmetric, `k <= 256`, no entry of `S` is subnormal and all numbers fit 127 bits: replacing
`S` by `(p S - s s') / prev` with `p, prev > 0` gives a positive multiple of a Schur complement, so definiteness and semidefiniteness are unchanged; if no diagonal
entry is positive, `S` is semidefinite only if it is zero; if all k pivots were positive, `S` is definite, and so is `H` if it has no zero row. So `Semidefinite` for such an `H`
means that it is singular; otherwise it only says that definiteness was not decided. A division that is not exact, or an overflow, gives up.

**(P2) `Global`.** For every feasible `w`, with `r = Hx + g - A'y - z`:

    f(w) - f(x) >= r'(w - x) + sum_i y_i (a_i'w - a_i'x) + sum_j z_j (w_j - x_j),

because `f(w) = f(x) + (Hx+g)'(w-x) + (w-x)'H(w-x)/2` and the last term is `>= 0`. By the signs of `y, z` each term of the two sums is at least minus `|y_i|` (`|z_j|`)
times the distance of `a_i'x` (`x_j`) from its working bound; for `z` that is 0, the bounds being met exactly. So `Global` is a proved statement about `H`, and
optimality holds up to the measured residuals, not exactly:
`f(w) - f(x)` can be negative by `|r|'|w - x|` and more. The end test bounds the residuals by the rounding level of the terms of each component, so in absolute terms they grow with `x`. In particular `Global`
is no proof that the problem is bounded below when `H` is singular: that would need a test for `d` with `Hd = 0`, `g'd < 0`, which the checker makes and the program does not. For `NearGlobal` subtract `(s/2) sum_j h_jj (w_j - x_j)^2`.

**(P3) `Unbounded` with `exact = true`.** For the doubles in `d`: `d_j >= 0` where `l_j` is finite, `d_j <= 0` where `u_j` is, `a_i'd >= 0` where `cl_i` is finite, `a_i'd <= 0` where
`cu_i` is, and `d'Hd < 0`, or `d'Hd = 0` and `(Hx+g)'d < 0`. The signs are those of exact sums (Shewchuk's expansions). Then `f(x + t d) -> -inf`, and `x + t d`
violates no constraint more than `x` does. With `exact = false` nothing is proved, and a front end should show that to its user: the signs at
the variables' bounds hold, but a row with a finite bound may be left at a rate up to `level sum_j |a_ij d_j|` plus `level` times the largest entry of `d` (in scaled units), and `d'Hd` and the slope are judged
with the same rounding level (`d'Hd > 0` by the bound for `delta` above). So the verdict itself can be false for the numbers as given: when data are that small beside the rest of
their row (example in RESULTS.md), when rows are parallel up to rounding, as short decimals easily are (an LP with a minimum near -2.4e17 can get a ray, which is right if its data are read as decimals), and when `H` was only decided `WithinRounding`: a definite `H` that a few units in the last place of its entries would make singular can get
`Unbounded` although it has a minimum, far out (counts in RESULTS.md). With `Definite` this cannot happen: a definite `H` has no ray, and none is returned.

**(P4) `Infeasible`.** With `rho = A'y + z` computed exactly, every feasible `x` has `sum(y+ cl + y- cu) + sum(z+ l + z- u) <= y'Ax + z'x = rho'x`. `margin` is a lower bound
of the left side minus the largest value of `rho_j x_j` over the coordinates where that is finite. So no feasible point has `|x_j| <= radius unit_j` for all variables that
lack a finite bound. `radius = inf` is given only if `rho_j = 0` for all of them: then there is no feasible point at all. (A quotient that overflows gives the largest double instead.)
A finite `radius`, however large, leaves room for a feasible point further out, so by itself it is not enough for the verdict: `x1 - 2^-34 x2 >= 2^-34`, `x1 <= 0` has the radius 1 for `y = 1`, and contains (0, -1).
With a finite `radius` the verdict is given only if exact multipliers `y* = y + dy`, `z* = -A'y*` with a positive value are proved to exist (`closes` in `src/report.rs`):
let `J` be the columns `j` where `z*_j` has no finite bound to use, or would be small and have one on one side only (two meanings of small are tried, 1e-6 of its terms and 0); `dy` may be nonzero on a set `I` of rows with `y_i != 0`; `M = (A_IJ)'`. We need `M dy = -(A'y)_J`.
`B` is an approximate right inverse of `M`. If `|I - M B| < 1/2` in the maximum norm, rounding errors included, then `MB` is invertible with `|(MB)^-1| < 2`, so `dy = -B (MB)^-1 (A'y)_J` solves this and `|dy_i| <= 2 max|(A'y)_J| sum_j |B_ij|`.
Then it is checked that no multiplier of an inequality in `I` can change its sign, that the columns outside `J` change by less than `|z_j|` or have two finite bounds, and that the value lost, `sum |dy_i| |b_i|` and the changes of the `z_j` outside `J` times their bounds, is below `margin`.
`J` can hold columns with a small `z_j` and a finite bound to use, whose part of `margin` is not in the value lost. They do no harm: let `J0` be the columns of `J` without a usable bound, and cancel only these, by `dy = -B (MB)^-1 t`, `t_j = (A'y)_j` on `J0`
and 0 on the rest of `J`. The bound for `|dy_i|` holds for this `dy` too, since `|t| <= max|(A'y)_J|`, and `(A'dy)_j = 0` on the rest of `J`: there `z_j` stays as it is and keeps its sign, its bound and its part of the value.
So the value of `(y*, z*)` for this `dy` is positive and there is no feasible point at all. This is done in the scaled numbers, after a check that they are the given ones times powers of two. The vectors printed are `y`, `z`, not `y*`, `z*`.

**(P5) Inertia control**, in exact arithmetic: GMSW Lemma 3.4 and their Theorem 6.1. Our update keeps `Z = [Z1 z]`: a new normal `a` is rotated in `Z1` to one column `c`,
and then in the plane of `c` and `z`. The new `Z1` is a subspace of the old one, so its reduced Hessian stays positive definite, and only `delta` is computed anew.

## What is not proved
- That an empty set is recognised. If the multipliers cannot be made exact in the way of (P4), the answer is `Unresolved`: rows that contradict each other only if their decimal coefficients are read as decimals (`0.1 x + 0.3 y >= 1` and `0.3 x + 0.9 y <= 1`; the doubles
  are not parallel, and the two half-planes meet far out) are the simplest case. A feasible set that is reached only through coefficients below about `2 level` of the others ends as `Unresolved` too, or, if the start is feasible, may do so (counts in RESULTS.md).
- That a problem whose constraints contradict each other by no more than the rounding errors of their terms, or whose objective falls along a ray by less than those of the gradient, is recognised.
- How near `x` is to the exact minimiser. The errors measured on stiff problems with known solutions are in RESULTS.md.
- That rows are met when they are missed by no more than the rounding level of the data. Rows whose contradiction, or whose demand on the other variables, comes from a difference of that size (about 1e-13 of their bounds, n small) can still get `Global` with a wrong value.
  Plain decimals can reach this: 0.1 x1 - 0.3 x2 <= -0.1 beside the same row with the next doubles and `>= -0.1`. A miss of that size moves `x` by the miss over the difference of the rows, so two rows that differ by a relative 1e-11 or less can be enough (counts in RESULTS.md).
- That a curvature or a multiplier far below `level^2` times the terms is seen: with entries from 1e-30 to 1e30 `inertia` counts such curvatures as zero, and `x` of a `KktPoint` can then be wrong (counts in RESULTS.md). For `WithinRounding` this happens much earlier, below a few `eps` of the terms.
  A negative curvature of a few `eps` can be counted as zero as well, beside the right finding `NotConvex`: `H = [1+2^-51, 1+2^-52; 1+2^-52, 1]` on `[-1, 1]^2` gives `KktPoint` at the origin with the inertia (1, 0, 1), where the exact one is (1, 1, 0).
- `StrictLocal`, `strict`, `KktPoint` and the inertia are decided with the tolerances above, not proved. A multiplier or an eigenvalue of `Z'HZ` near the tolerance can be judged either way.
- Termination. Moving bounds is a practical remedy for cycling. EXPAND, the procedure it resembles, can cycle (Hall, McKinnon). Only `max_iter` (default `50 (n+m) + 1000`) stops for certain, and it is
  reached now and then on stiff problems, with a definite `H` too (RESULTS.md); some of these go round for ever, so with a very large `max_iter` only the callback ends them.
- For indefinite `H`: a global minimum is not claimed, nor which local minimum is reached; it depends on the start. At a `KktPoint` it is not claimed that `x` is a local
  minimiser, nor that it is not: that question is NP-hard in general (Murty, Kabadi, quoted in GMSW 2.1).
- `strict` depends on the working set found. At a vertex with dependent active normals the multipliers are not unique, and a strict minimiser can be reported as `KktPoint`.
- That an `H` which is indefinite, or singular, by its last bits only gets a verdict: a computed low-rank `C'C` with the finding `NotConvex`, `Semidefinite` or `WithinRounding` can end as `Unresolved` where the
  problem without rounding errors is unbounded.

## Differences from the entry
`NearGlobal` is separate from `Global`, because a singular `H` with rounded entries (such as a computed `C'C`) usually cannot be proved semidefinite, and often is not.
A singular `C'C` of small integers is decided in integers, but these outgrow 127 bits: with entries up to 3 and rank n/2 it was `Global` up to n = 20, partly `NearGlobal` at n = 25 and always from n = 30 on (RESULTS.md). `StrictLocal` uses (S), which is weaker
than strict complementarity on all active constraints and still sufficient. `Unresolved` is an extra verdict. `x0` is moved into the bounds, and the equality rows are satisfied first.

## Cost
`O(n^2 + mn)` per iteration (some with matrix-vector products in twice the working precision), `O(n^3)` at the start of phase 2, at each end test and at each departure from a saddle point; each column of `Z` without a clear curvature, each multiplier near 0 and each change of the working set in the last steps adds `O(n^2 + mn)`, or `O(n^3)` if such columns are left; each zero multiplier of an indefinite problem adds `O(n^2)` at the end.
A Farkas vector with a finite radius costs up to six attempts at the proof of (P4), `O(n^3)` each besides the products with the rows. A refused or doubted answer costs another start of phase 2, at most about 5 times; a second run from 0 after a far start costs as much as a run without `x0`.
Memory: at most about `9.5 n^2 + mn` doubles, or `4 n^2 + mn + 3 n k + k^2 + 2 min(n, k)^2` with `k = min(2n, m)` while it is proved that nothing is feasible (derived in `engine/algos-quadprog/src/active_set.rs`).
The callback is asked at every iteration, about every million numbers of a pass over the data, and between the matrix products and block steps of the `O(n^3)` parts and every 4096 entries of the exact sums and of the search for multipliers with a small denominator (up to 10^4 passes over the `m` rows) when a Farkas vector is formed (longest gaps measured: RESULTS.md; they grow with `m n`).
