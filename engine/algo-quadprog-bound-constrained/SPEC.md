# nu.qp-bound-constrained: large quadratic programs with bounds only

    minimise q(x) = (1/2) x'Hx + g'x   subject to   l <= x <= u,      H symmetric, n x n, n < 2^32 - 1.

H is a sparse matrix (CSC: upper triangle, or all entries; if no entry is below the diagonal it is read as the upper triangle, so [1 5; 0 1] given as "all entries" means [1 5; 5 1] and is not refused), a dense square, or a function v -> Hv. Bounds may be infinite. The start x0 (default 0) is projected onto the box first.
Method: gradient projection chooses a face of the box, conjugate gradients explore it (Moré and Toraldo, GPCG).

**Left out:** a preconditioner other than the diagonal; products restricted to the free variables; several right-hand sides; a proof of convexity beyond diagonal dominance; a search for a better local minimum when H is indefinite.

## Which pack to take
- **This one:** bounds only, and n large, or H known only as a function, or many solves from good starts. Memory beside H is at most about 21 vectors (Cost). The work grows with the root of the condition number of H on the free variables.
- **nu.qp-ipm:** there are rows Ax; or H is badly conditioned (above about 1e8); or nobody knows whether H is convex and it matters: it tests that by a factorisation, and its optimality test does not depend on a promise. It needs a factorisation of H.
- **nu.qp-osqp:** rows, moderate accuracy, many problems with the same matrices.

## Notation
r = Hx + g. The projected gradient pg: pg_j = r_j where l_j < x_j < u_j, min(r_j, 0) at l_j, max(r_j, 0) at u_j, 0 where l_j = u_j. x is a KKT point if and only if pg = 0.
The unit of variable j is s_j = h_jj if that is above 0, otherwise the largest |h_ij| in the column. |v|_s is the 2-norm of v_j / sqrt(s_j) over the variables with s_j > 0: the norm of a gradient after a change of variables that makes every h_jj = 1.
For a function, s_j is the given diagonal where it is above 0; without a diagonal |v|_s = 0 and nothing is tested in it.

## What each status claims
x is inside the bounds exactly, and `objective` <= `start_objective`, whatever the status (for Cancelled and NotFinite the second is not checked again at the end). These two are the values of q at x and at the projected start s = P(x0), with the following errors:
- **Matrix:** sums in twice the working precision. The error is about 1e-16 |q| and at worst some n^2 1e-31 of the sum of the sizes of all terms |x_i h_ij x_j| / 2 and |g_j x_j|. So q(x) <= q(s) holds up to that. Usually it is nothing; where x is so far out that the terms cancel almost completely (some Stalled answers), even leading digits of `objective` can be wrong. No bound for this error is returned.
- **Function:** the values with the products that the function returned. **For the true H, q(x) can be above q(s)**, by at most (e/2) (|x|_1 |x|_inf + |s|_1 |s|_inf) if `error: Some(e)` holds, besides rounding as for a matrix.

**The gradient test** (Optimal, Converged, KktPoint):

    |pg| <= tol R   and   |pg|_s <= tol R_s,      or   |pg| <= tol_abs.        tol = 1e-8, tol_abs = 0 by default
    R = min(size of the whole problem, max(size of the problem that is left, 1e-15 T / tol));                R_s the same in |.|_s

- A variable is **held** if l_j = u_j, or if it is at a bound and r_j has the right sign or is only rounding: |r_j| <= 1e-15 (|g_j| + sum_i |h_ij x_i|), plus the error of a function if given. **The problem that is left** is the one for the other variables, with the held ones substituted.
- The size of the problem that is left is max(|b|, |H (x - y)|) over its variables, y = x where held and 0 elsewhere, b = g + Hy its linear term: neither the cost nor the load of the held variables is in it, only what remains of the load in b.
- The size of the whole problem is max(|b|, |Hx|) over the variables with l_j < u_j, b = g + H (x where l_j = u_j, else 0). It is only an upper limit for R, and Hx has the load of the fixed variables in it.
- T is the norm of |g_j| + sum_i |h_ij x_i| over the variables that are left and those whose multiplier is only rounding (tol counts as at least 2.2e-308). For a function the h_ij are not known: in T the sum is replaced by |(Hy)_j|, and for r_j above by max |x_i| times the largest max |Hv| / max |v| seen. Below 1e-15 T a gradient is only rounding. This matters where the problem that is left has size 0, or is small beside the loads on it.
- A sum that is above the largest f64 never lets anything pass: it counts as the largest f64, which is less than its true value (R, T, the size of q in the gap test, the test of symmetry, the defect of a ray), or the claim is not made (negative curvature, the slope of a ray).

So neither the cost nor a balanced load of a held variable hides the others, for a matrix and for a function, down to rounding (see below). H = [[2, 1], [1, 2]], g = (0, -1e9 - 1), x_1 fixed at 1e9: at x_2 = 0 the problem that is left has b = -1, and |pg| = 1 does not pass, although |Hx| = 1e9.
The limit of this is rounding: with loads of size L the gradient is only asked to be below about 1e-15 L (for a held variable whose multiplier is only rounding its own terms h_jj x_j and g_j count in L too), so x_2 above is right to about 1e-6, and with x_1 = 1e12 to 1e-3.
The same for a cost: H = [[2, 1, 1, 0], [1, 2, 1, 0], [1, 1, 2, 0], [0, 0, 0, 1]], g = (-4, -4, -4, 1e9), l = 0: at x = 0 the whole problem has size 1e9, but the one that is left has 6.9, and |pg| = 6.9 does not pass.
`pg_norm` and `scaled_pg_norm` are upper bounds that include all rounding. If all variables are held, R = 1e-15 T / tol, which is 0 if every multiplier is more than rounding. A size with b = 0 counts as at least 1e-16 |pg(x0)|, except that of the problem that is left if all variables are held: the best point can be 0 then, and nothing else gives a size.
**Deviation from the entry,** which asks for |pg| <= tol |pg(x0)|. That depends on the start: a start 1e10 away would allow a pg 1e10 times larger, and a start that is already right could never pass. `start_pg_norm` is returned, so a caller can make the entry's test.
The test in |.|_s is an addition. Without it a variable in large units hides the others: H = diag(1e14, 1), g = (-1e14, -1), x = (1, 0) has |pg| = 1e-14 R and x_2 is wrong by all of its size.

**What a small pg does not say.** With H nearly singular x can be far from the best point and q(x) far above the least value. h_11 = h_22 = 1, h_12 = 1 - 1e-12, g = (1 + 1e-9, 1 - 1e-9): at
x = (-1/2, -1/2) |pg| is about 1e-9 R, but the best point is near (-1000, 1000), and q is above the least value by 1e-6 (relative: 2e-6). The second cause is ordinary relative accuracy: pg is small beside the size of all variables that are left **together**. If some of them have a gradient or a product of 1e9, others with one of 1 are not resolved at tol = 1e-8. A smaller `tol`, or `tol_abs`, helps.
**If H is convex, say so with `curvature: Some(0.0)`:** where the bounds needed are finite the gap is then finite and has to be small too, and the iteration goes on.
That is why there are three statuses:

- **Optimal.** The gradient test, q is known to be convex (`convexity` is `Proved` or `Promised`), and `gap` is finite and <= gap_rel (|x'Hx|/2 + sum |g_j x_j|) + gap_abs. **No point of the box has a value below q(x) - gap** (if a promise was made: if it is true). It says that the value of q as a whole is right, the part of the held variables included: beside a held variable that contributes 1e18, a gap of 1e9 is within gap_rel = 1e-8. For the others the gradient test and `gap` itself speak. x can still be off, see Gap.
- **Converged.** The gradient test only. Read `gap`: it is the proven error of the value if it is finite, but it was larger than asked; infinite means that nothing is known, and then both causes above are possible. If `convexity` is `Unknown`, x may be no more than a KKT point.
- **KktPoint.** The gradient test, and `convexity` holds a vector v with v'Hv < 0. x is a KKT point up to the tolerance and nothing more; it is **not claimed to be a local minimum, and never a global one**.
- **Unbounded.** `ray` holds d with x + t d in the box for all t >= 0 (d_j > 0 only where u_j is infinite, d_j < 0 only where l_j is: a bound that is finite but far away is a bound), and q(x + t d) = q(x) + t slope + t^2 curvature / 2, slope = d'(Hx + g), curvature = d'Hd.
  Either curvature < 0 beyond its rounding error, or curvature = 0 exactly (nothing was rounded in its sum) and slope < 0 beyond its rounding error. A proof, for a matrix or with a true `error`; never for a function without `error`. No convexity is needed.
- **NearlyUnbounded.** The same with |d'Hd| <= defect * sum |d_i h_ij d_j|, defect <= 1e-14, slope below -1e-8 times the sum of the sizes of its terms: a ray for a matrix whose entries differ from the given ones by at most this relative amount. The given problem may have a solution, for a matrix usually very far out. Normal for a singular B'B in f64.
- **IterationLimit, Stalled.** Nothing beyond the first sentence. Stalled: rounding, or the given `error` of a function, prevents progress; pg and all numbers are those of x. Normal when |x| is so large that rounding in Hx is above tol R (condition number near 1e8 and above for the default tol), and for a function whose `error` times max |x_i| is above tol R: a tol below the error can't be met.
- **NotFinite.** A product, or a sum, was not a finite number. **Cancelled.** In these two the numbers can be NaN and `projected_gradient` empty: x was not measured.

If the limit is reached, or no progress is possible, at a point that passes the gradient test, the status is Converged or KktPoint (or Optimal), not IterationLimit or Stalled.

## Convexity and the gap
One rule. Let c >= 0 be a vector such that H - diag(c) is positive semidefinite. For w in the box, with t = x - w:

    q(x) - q(w) = r't - t'Ht/2 <= sum_j (r_j t_j - c_j t_j^2 / 2),   x_j - u_j <= t_j <= x_j - l_j

    gap = sum_j min( |r_j| * (distance from x_j to the bound that r_j points away from),  r_j^2 / (2 c_j) )

Each term of the first line is at most both numbers of the second, so gap bounds q(x) - q(w) for all w. With c = 0 this is the bound of the entry. It is infinite if c_j = 0, that bound is infinite and r_j is not exactly 0: for convex H without curvature bound and with infinite bounds that is the normal case, and the status is Converged.
c comes from
- **Proved:** H is diagonally dominant with h_jj >= 0; c_j = h_jj - sum |h_ij| (Gershgorin's theorem for H - diag(c)), as a lower bound that includes rounding. Entries such as 0.1 can miss dominance by a rounding error; then it is not claimed. Never for a function.
- **Promised:** `curvature: Some(c)`: the caller says that H - c I is positive semidefinite. Not checked, except that c is cut to the least h_jj (for a function if the diagonal is given), which a true promise can't exceed. Some(0.0) says "convex". Both bounds are formed if both are known, the smaller one counts; so a false promise can make the gap false although `convexity` is `Proved` (that speaks of H only); `gap_promised` says whether the gap rests on the promise. A promise also switches off the search for negative curvature: with a false one a saddle point can be called Optimal.

If a vector with v'Hv < 0 is found, a promise is dropped, the gap is infinite and the best status is KktPoint.
**Error of x:** sum c_j (x_j - x*_j)^2 <= 2 gap for the best point x* (from q(x) - q(x*) >= (x-x*)'H(x-x*)/2). With c = 0 nothing is known about x.
**Rounding:** for a matrix each r_j is formed in twice the working precision with a bound e_j for its error, |r_j| + e_j takes the place of |r_j|, and the sum is rounded up. So gap and `pg_norm` stay bounds in f64.

## Negative curvature
- For a matrix negative curvature is claimed below -1e-14 sum |v_i h_ij v_j|, because rounding a semidefinite matrix does that much. For a function: see there.
- A matrix with some h_jj < 0, or h_jj = 0 beside an entry h_ij, is recognised at the start.
- A point that passes the gradient test with convexity unknown or refuted is not returned at once: up to 20 steps of conjugate gradients on the free variables, from a fixed pseudo-random direction, look for d'Hd < 0. If found, x moves along d to the first bound, which lowers q, or d is a ray. So a maximum or saddle inside the box is usually left.
- Not claimed: that negative curvature is found if it is there (it can lie in the variables at a bound, or need more than 20 steps), and that Converged with `Unknown` is a local minimum.

## H as a function
`error: Some(e)` is a promise that each entry of a product is within e * max |v_j| of the true one. It enters pg_norm, the gap, curvatures and slopes, and the claims about these hold for the true H (not `objective` <= `start_objective`, see above). Some(0.0) says that nothing is rounded: for a function that rounds this is a false promise, and a singular H can then be Unbounded or KktPoint wrongly.
**Without it** pg_norm and the gap are those of the values that the function returned. For curvatures, slopes of rays and symmetry the function is taken as right to e = 1e-10 S, S the largest max |Hv| / max |v| seen; if it is less accurate (single precision, say), give `error`. As e is only assumed, it proves nothing:
- **A function without `error` is never Unbounded.** A ray is then NearlyUnbounded with defect 1e-10: d'Hd is below -e sum |d_i| max |d_j|, or it is 0 up to 1e-14 of S sum |d_i| max |d_j| and the slope is negative beyond e sum |x_i| max |d_j| and beyond 1e-8 of its terms.
  **It can be wrong where the curvatures of H differ by more than about 1e10** in the units of the caller: H = diag(5e8, 1e-8) is strictly convex, but 1e-8 is below 1e-10 of 5e8, and the least point need not be far out. The same with least squares in units that differ by 1e4 or more. The other way round a true ray with so small a curvature is not found: diag(1, -1e-11), g = (0, -1) is Stalled. What helps:
  - **`diagonal`, first of all.** The iteration then works in units with h_jj = 1, where such an H is harmless if only the units of its variables differ, and the gradient test is made in these units too. A ray is then only tried where the curvature is small in these units as well, or before Stalled. It is no guarantee: H can be nearly singular in these units too, and with a given e above the small curvature the example is NearlyUnbounded with the diagonal as well (e = 5e-8).
  - The same by hand: scale the variables, or give H as a matrix.
  - `error: Some(e)`, if it is true and small. A NearlyUnbounded then needs |d'Hd| within the error that e allows, about e sum |d_i| max |d_j|. So a curvature above that is never taken for a ray; one below it can be: with e = 6e-8 the example is NearlyUnbounded, with e = 1e-11 not. It does not make every answer right: with g = (-1, -5e-9) and the start (2e-9, 0) the answer is Converged at the start, though the best x_2 is 1/2, because a gradient of 5e-9 is small beside g_1. With the diagonal x_2 is 1/2, but with e = 1e-11 the status is Stalled: in the units of x_2 that error is above the tolerance.
- A true ray can also be missed where a matrix shows it: H = bb', b = (2, 2, 1, -3, 3), g = (-0.7786, -0.1594, -0.1847, -0.4832, 0.1728), l = (-1, -1, -1, -1, -inf), u = (inf, 1, 1, 1, 1) falls along (3, 0, 0, 0, -2). As a matrix it is Unbounded; as a function with `diagonal` NearlyUnbounded; as a function without it, also with `error: Some(1e-14)`, the run uses all products (IterationLimit). With a very large `max_products` it ends only by `cancel`.
- KktPoint and `Convexity::Negative` then mean v'Hv < -e sum |v_i| max |v_j|.

With Some(e), Unbounded needs curvature + e sum |d_i| max |d_j| < 0 (a curvature of exactly 0 only with e = 0): a proof if the promise is true.
- A given diagonal with a negative entry is tried as negative curvature, so it can refute a promise of convexity.
- Symmetry: for one pair of pseudo-random vectors |a'Hb - b'Ha| <= 1e-10 of the terms + e (max |b_j| sum |a_i| + max |a_j| sum |b_i|), the last part only with Some(e); otherwise `ProductNotSymmetric`. One small asymmetric entry among many passes. Matrices are compared entry by entry.
- `out` comes filled with NaN, so an entry that is not set ends as NotFinite; a function that adds to `out` does too.
- With Some(e) a NearlyUnbounded has |d'Hd| <= 1e-14 S sum |d_i| max |d_j| and within the error (above). Its defect is relative to S sum |d_i| max |d_j|.

## Input
Errors, never a panic: sizes that disagree, a bad CSC structure, duplicate entries, h_ij != h_ji (with the place), l > u with its index, NaN anywhere, l = +inf or u = -inf, an infinite x0 without a bound to project to, options out of range (0 <= tol <= 0.1, the others finite and >= 0, max_products >= 1).
Numbers of H and g other than 0 must be between 1e-150 and 1e150 in magnitude (`Range`). The value must fit too: where g^2 / h is outside the range of f64 (h = 1e-150 and g = 1e80, say) expect Stalled or NotFinite; for a function without `diagonal` also where g^2 h is outside it (H = 1e100 I, g = (-1e110, -1e110) is Stalled at the start, but solved as a matrix or with `diagonal`). The same where x itself would have to be near the largest f64 (a cost without curvature and a bound there). Products below about 1e-290 lose their relative accuracy, also inside sums: where an entry of x, x0 or a bound is that small, or a stated number is, it is right only to an absolute error of about 1e-290 times the largest |x_j| (at least 1). Any finite bound is allowed and taken literally: write infinity for "none".
n = 0, all variables fixed, H = 0, g = 0 are ordinary input.

## Method
1. r is computed afresh; the gradient test on it; if passed, the point is measured (as above). If q is known to be convex and the gap is finite but too large, the iteration goes on with a tolerance ten times smaller, at most 9 times; the last point that passed is kept.
2. **Gradient projection** in the metric D = diag(1 / s_j): y = P(x - a D pg), first a = the least point along -D pg (without curvature: the last bound on the way), then smaller until q(y) - q(x) <= 0.01 r'(y - x): the least point of the parabola, kept between 0.1 a and 0.5 a, and in the end the first break point, where the condition holds in exact arithmetic.
   Until the active set stays the same, or a step gains at most 0.25 of the best one, or 10 steps.
3. **Conjugate gradients** on the free variables, preconditioned with D, until a step gains at most 0.1 of the best one or both norms are below half of their tolerance; then the same projected search along the whole step, from a = 1. If all active variables have multipliers of the right sign (or 0), it goes on: with the same directions if no bound was met, otherwise anew in the smaller face. If not, back to 1.
4. A direction whose curvature is at most 1e-13 of the largest one seen, relative to D, counts as flat: it is tried as a ray if no bound is in the way; otherwise x moves to the first bound (or to the least point if that is nearer). Where the step already made by conjugate gradients gains more, that one is taken.
   A ray is tried without its components towards finite bounds, as it is and rounded to whole multiples of 1/k, k <= 100, which gives an exact proof for data in whole numbers; first from the projected start (x is then the start: far out the slope is lost in rounding), then from x.
   Before Stalled the way from the start to x is tried too.
   A variable that is in no entry of a matrix H goes at once to the bound its cost points to, or is a ray.
5. The change of q is computed from the step, s'(r + Hs/2), not as a difference of two values; a step with a change above 0 is refused. At the end q(x) and q(projected x0) are compared; if q(x) is larger, the start is returned. For a function this comparison has the rounding of its products: beside a fixed variable with a contribution of 1e16 or more to q an improvement of size 1 can be lost, and the answer is then Stalled at the start. Substitute such a variable by hand, or give H as a matrix.
6. Stalled: no step was possible; or the projected gradient was not halved in 4 rounds and is below the rounding error of Hx (for a function with `error`: or below that error), or q fell by less than 1e-14 of its terms per round.

In exact arithmetic, for strictly convex q: the iterates converge to the solution, because infinitely many steps are gradient projection steps with sufficient decrease (Calamai and Moré, as quoted in [P2GP] Theorem 4.2), and Moré and Toraldo prove for GPCG that it ends after finitely many steps if no multiplier is 0 ([M] Theorem 3.1).
The method here differs from GPCG in the metric, the limit of 10 gradient steps and the restarts; that their proof of the finite end carries over was not worked out. In f64 neither is claimed.

## Cost
One product per step of conjugate gradients, 1 per gradient step, 1 for each trial of a projected search that meets a bound, 1 or 2 per round, 1 to 3 per measurement (the second and third where held variables are not 0). `products` counts them all, one per attempt at a ray and direction too; for a function it is the number of calls; after `max_products` at most 20 more are made (the last measurements and attempts at a ray).
Memory beside H: at most about 21 vectors of n f64, most of them only while a point is measured or a ray is tried. Measured where no ray was tried: 1.43 GB for n = 10^7 with H as a function, g, l and u included (about 18 vectors). A sparse H is copied with both triangles, 12 bytes per entry, 28 while it is built (on 32 bits at most 2^27 entries, otherwise `TooLarge`).
`cancel` is asked before and after every product, and inside a product with a matrix after 2^24 elementary steps. Loops over n between two products are not divided (some 0.1 s each at n = 10^7). A slow function should watch the same signal and return at once: its values are then not used.

## check/
A second program without common code. Every sum that decides something is formed exactly in integers and rounded once. `Data::optimal`, `converged`, `point`, `ray`, `negative` test the claims above and these numbers: both objectives, both pg norms and references, `start_pg_norm`, the projected gradient, the gap, and curvature, slope and defect of a ray. Bounds may be neither too small nor too large: the pg norms by at most 1e-6 (relative), and the gap must lie between the exact maximum of the concave function in Convexity and the sum of the two simple bounds given there (at most twice as much), up to rounding. Not tested: the counts of products, steps and rounds (the pack's tests compare `products` with the calls of a function).
The ray's slope must be below -1e-8 of its terms if the defect isn't 0. Allowed for rounding in the answer: 1e-26 of the sum of the sizes of the terms. `exact::least` is the exact optimum of small problems by all 3^n faces in fractions; `Data::sor` is projected SOR.
It does not test a promise of convexity, nor a function H.

## Proved and measured
- Proved (above, up to errors in the code): the gap, the error of x, the statuses Optimal, Unbounded, KktPoint for matrices, x in the box, `objective` <= `start_objective`, with the errors of both as given there.
- Measured only (RESULTS.md): how often and how fast it converges, and how far Converged is from the best value.
