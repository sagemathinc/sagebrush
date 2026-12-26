# nu.lp-ranging: sensitivity analysis and ranging for an optimal LP basis

What existed before: nothing on ranging. Our code has plain simplex solvers in Python (`lib/_matlab_optim.py`,
`_sage_milp.py`); none returns intervals, one-sided prices or a parametric curve, and none is in Rust.

## 1. The problem and the sign conventions

    minimise c'x   subject to   rl <= Ax <= ru,   l <= x <= u          (A is m x n)

Bounds may be infinite. Write r = Ax and z = (x, r), N = n + m variables, `Var::Col(j)` and `Var::Row(i)`, with lower
bounds L = (l, rl), upper bounds U = (u, ru), cost (c, 0) and the m equations M z = 0, M = [A, -I]. "Smallest index"
always means this order: columns first, then rows.

A **basis** gives every variable a status: exactly m are `Basic`; the others are `Lower` (value L_k), `Upper` (value U_k)
or `Free` (value 0, allowed only if both bounds are infinite). z_B solves the equations. The multipliers are
y = c_B' M_B^-1 and the reduced costs d_k = c_k - y' M_k; for row i this is d = y_i. Hence for rows and columns alike
d_k is the slope of the optimum with respect to the active bound of variable k (the sign of SciPy's `marginals`).

The basis is **optimal** if L_B <= z_B <= U_B, and for nonbasic k: d_k >= 0 at `Lower`, d_k <= 0 at `Upper`, d_k = 0 if
`Free`; no condition if L_k = U_k. For a nonbasic variable with L_k = U_k the given status is replaced by `Lower` if
d_k > 0 and `Upper` if d_k < 0, so that it says which of the two sides carries the price.

## 2. What is returned

f is the optimal value as a function of the datum that moves; everything else is fixed.

**`cost(j)`**: the set of all values of c_j for which this basis stays optimal, a closed interval. For a
nonbasic j: one side is infinite at `Lower` or `Upper` with l_j < u_j, the interval is the single point c_j if j is `Free`, and
the whole line if l_j = u_j. Slope x_j.

**`side(v, Lower | Upper)`**: the interval of values of that single bound of v, the other bound fixed.
- Active side (v nonbasic at it): v moves with it, the interval is where z_B stays within its bounds, slope d_v. It also
  ends at the opposite bound of v (`Block::Crossing`, also when a basic variable
  blocks at the same place): beyond it the LP is infeasible.
- Inactive side: it may move outwards for ever and inwards up to the current value of v, slope 0. The inward end is
  `Block::Var(v)` if v is basic or `Free`; if v is nonbasic at its other bound, the two bounds meet there and it is `Crossing`. An
  infinite bound is treated as an inactive side at infinity.

**`side(v, Both)`**, only if L_v = U_v (an equation or a fixed variable): both bounds move together, slope d_v.

Each end carries: the value (or infinity); the objective there; what blocks (`Block::Var(k)`: the condition of variable k
fails first, ties by smallest index; `Crossing`; `Nothing` at an infinite end); and the exchange (`enter`, `leave`)
that gives the next basis. For a cost end `enter` is the blocking variable; for a side end `leave` is. `enter = leave = k`
is a move of k from one bound to the other; it is also what is named if another variable blocks at the same place. A missing partner means that beyond this end the LP is unbounded (cost) or
infeasible (side). One exception: a `Free` nonbasic v blocks its own (infinite) side at 0 and no exchange is given.

**These intervals belong to this basis.** At a degenerate vertex they can be shorter than the interval on which the slope
is right, and `slope` need not be a derivative on both sides. Therefore

**`derivatives(p)`**: left and right derivative of f at the current datum, by continuing the simplex method inside the
optimal face (section 3); `two_sided` says whether they are equal, which is so exactly if neither side needed a step of
positive length. They can be infinite: +inf on the right (-inf on the left) if
f = +inf at once (infeasible) on that side; -inf on the right (+inf on the left) if f = -inf (unbounded).
For an infinite bound, which has no changes, both are given as 0.

**`unique()`**: is the optimal z unique, is the optimal (y, d) unique. (With L_v = U_v the pair of multipliers of the two
sides is never unique; the flag is about their sum d_v.)

**`param_cost(dc, t0, t1)`**, **`param_sides(dL, dU, t0, t1)`**: f(t) for the cost c + t dc, or for bounds L + t dL,
U + t dU, on finite t0 <= t1, as breakpoints t_0 < ... < t_p, values f(t_i) and slopes s_1..s_p. Neighbouring pieces of
equal slope are merged, so in exact mode every inner t_i is a true breakpoint (f64 mode: section 5). The basis must be optimal at t = 0; 0 need not lie in
[t0, t1]. If f is infinite on a part of [t0, t1], the curve covers the rest and `left`/`right` say `Infeasible` or
`Unbounded`; if nothing is left the curve is empty and both say so. On request the bases used are returned (`legs`): one for each piece of the walk,
or a single one if the curve is a single point. Every bound that is named in the request must be finite, also one with rate 0 and
both of them for `Both`: an infinite one is refused with `BadRequest`.

**`hundred_percent(changes)`**: section 4. A change of an infinite bound is refused with `BadRequest`, also the change 0.

## 3. Method

Each range is one ratio test. Cost of a basic j in position r: rho = e_r' M_B^-1 (one BTRAN), alpha_k = rho M_k, and
d_k(t) = d_k - t alpha_k. Active side of v: w = M_B^-1 M_v (one FTRAN) and z_B(t) = z_B - t w. Finding the
partner of an exchange costs one further FTRAN (cost end) or BTRAN (side end), and is left out with
`Options::exchange = false`.

Curves: walk from t = 0 upwards, and downwards on the mirrored problem. At the current t*:
1. *Face step.* Costs: among nonbasic k with d_k(t*) = 0, L_k < U_k, whose rate d_k' has the wrong sign, the smallest
   index enters; the usual ratio test, smallest index on ties, says which variable leaves or that k goes to its other
   bound. Sides: among basic k at a bound at t* whose rate leaves the bound, the smallest index leaves to that bound; the
   dual ratio test, smallest index on ties, says which variable enters. Repeat until there is none.
2. Go to the first t > t* where a condition fails, and record the piece.

The derivatives are step 1 alone at t* = 0. `unique` is step 1 with a direction that rewards leaving the current solution.

Arithmetic: `Rat` (exact, any size, with a fast path for 64-bit fractions) or, for `f64` programs, double-double numbers inside
(sums of two f64, about 106 bits): the data are taken as they are, everything is computed in double-double, and the
answers are rounded to f64 at the end. LU of the basis by Markowitz order (with threshold pivoting in f64 mode), with
product form updates after pivots in exact mode; the f64 mode factors afresh at every pivot.

## 4. What is proved (exact mode, `Rat`)

**P1. Intervals.** With the statuses fixed, optimality is a finite set of linear inequalities in the moving datum,
listed in section 1; the ratio test returns exactly its solution set. On it the basis is optimal, so f is given by the
basis: f = c'x changes by x_j per unit of c_j, and by d_v per unit of an active side since f = sum of d_k z_k over
nonbasic k (as M z = 0). Sagnol 16.1 has the standard form case.

**P2. Shape.** f is concave in cost changes and convex in side changes, piecewise linear where finite (Sagnol 16.2; Istace
et al., Theorems 1 and 8). At an end where the exchange has a positive step
length (its partner is not at zero slack or zero price) the slope does change, by P5a.

**P3. The face steps end.** A face step with a positive step length strictly decreases (costs) or increases (sides) the
slope and there are finitely many bases with statuses, so an endless run contains a cycle of zero steps. Suppose there
is one; call a variable *fickle* if it enters and leaves in it and let q be the largest fickle index.

*Costs.* z is constant in the cycle, so each fickle variable sits at one fixed bound. Let D* be a basis where q
enters, with rates d*, and D one where q leaves while p enters, h the direction of that step: M h = 0 and
d'h < 0 for the rates of D, i.e. dc'h < 0; also dc'h = sum d*_k h_k. Every term is >= 0: variables that are never moved
have h_k = 0 or d*_k = 0. For a fickle k < q, d*_k has the right sign (q was the smallest wrong one) and h_k points
inwards (for k = p by construction; for a basic k since otherwise k would tie at step 0 and leave in place of q). For q,
d*_q has the wrong sign and h_q points outwards, so the term is positive. Contradiction. A `Free` variable enters once
and never leaves; a variable with L = U never enters.

*Sides.* d is constant in the cycle and zero on fickle nonbasic variables. Write delta for the rates of z. q leaves to
some bound, say its lower one, in basis D (so delta_q(D) < dL_q), and enters again in a later basis D*; take for D the last basis before D* in which q
leaves, so that q is nonbasic in between and enters from that same bound (also if its two bounds are equal), while
r leaves, say with delta_r(D*) < dL_r. In row r of D*,
delta_r(D) - delta_r(D*) = -sum alpha_k (delta_k(D) - delta_k(D*)) over k nonbasic in D*. The left side is > 0: r leaves,
so it is fickle and r < q, and D selected q as the smallest index out of bounds, so r is within its bounds in D. On the right a k that never moves gives 0. A fickle k < q is within its bounds in D
and was not eligible in D* (it would tie at ratio 0 with a smaller index), so its term is <= 0. q was eligible,
so its term is positive only if delta_q(D) > dL_q, which is false. Contradiction. The upper bound is the mirror image.

This is Bland's argument (Math. Oper. Res. 2, 1977; we read the proof for the standard form in Davis, Lecture 14)
written out for two-sided bounds.

**P4. Curves.** After step 1 the basis is optimal on [t*, t* + e] for some e > 0, so step 2 moves strictly. Each basis
with statuses is optimal on a closed interval of t, so none returns after it was left, and the walk ends. If step 1
finds no partner, there is a ray in the optimal face along which the cost decreases for every t > t* (unbounded), or a row
that no point within the bounds can satisfy for t > t* (infeasible). If a lower bound passes an upper one the LP is
infeasible from there; this is the first such t.

**P5. Derivatives.** After step 1 the basis is optimal on [0, e], so its slope is the right derivative; the left one is
the same with the direction reversed.

**P6. Uniqueness.** Two optimal z differ in some nonbasic k with d_k = 0 and L_k < U_k, else all nonbasic values, so all
values, agree. First every `Free` nonbasic k is moved into the basis; if that is possible with a nonzero step, z is not
unique. Then the cost direction sum of -(inward sign) z_k over the remaining nonbasic k with d_k = 0, L_k < U_k is minimised
over the optimal face: the present z is optimal for it if and only if z is unique. The dual flag is the same argument for d:
first the basic variables with L = U are moved out, then the bounds of the basic variables that sit at a bound are tightened
at unit rate; the slope stays at 0 if and only if d is unique.

**P7. 100 percent rule.** Let changes delta_i be given, r_i the distance from the current value to the end of the interval on
the side of delta_i, and s the sum of |delta_i| / r_i, separately for costs and for sides (0/0 = 0, delta/0 = inf). If
both sums are <= 1, this basis is optimal after all changes together. *Proof.* Costs enter only the sign conditions on d,
sides only those on z_B and L <= U. With the statuses fixed, each set of admissible data is convex and contains the current
data and each single change stretched to length r_i (any length if r_i = inf); the joint change is a limit of convex combinations
of these, and the set is closed. The converse is false: `within = false` says nothing. The two groups do not interact,
with one exception: a nonbasic variable with L = U has no sign condition, but gets one when only one of its bounds moves,
and a cost change may have turned that sign. Such a mixture is refused (`BadRequest`).

**P5a. Equal slopes.** A face step of positive length changes the slope strictly and a zero step not at all (the slope is a
rate times values that do not change), so two neighbouring pieces have equal slopes exactly if all steps between them were
zero. `two_sided` and the merging of pieces use this test. In f64 mode two different neighbouring slopes can round to the same f64.

## 5. The f64 mode: what is not proved

In f64 mode the same steps run in double-double arithmetic with tolerances, and **nothing in section 4 is guaranteed**. Every
basic value, every reduced cost, every rate of a curve, every entry of the tableau and every objective and slope gets two sizes.
- Its *scale*: the solution of the same equations with a right-hand side of the size of the terms in each equation (those met
  inside the LU solve included), with irregular signs and factors; for a sum, its largest term. The rounding error is taken as
  1e-30 times the scale, about 80 units of the last place. This is an estimate, not a bound: signs can cancel in the one extra solve, and then it is too small.
- Its *smallest term*: the smallest nonzero term of its own equation or sum; for a basic column or a row multiplier, the least
  change that makes up for the smallest term of an equation it occurs in.

A value below 1e-30 of its scale is noise and becomes zero. A slack or price is taken as zero if it is below `primal_tol` (`dual_tol`),
default 1e-9, times its scale. The scale grows with the condition of the basis, so for nearly parallel columns a price that
double-double resolves well can still fall under the tolerance; it is returned as 0, with a mark. A row or column entry below 1e-11 of
the largest is ignored in ratio tests. Places that agree to a relative 1e-12 count as a tie.

On a curve this holds for all places: breakpoints, the ends of the part where f is finite, and t0 and t1. Two places that agree to 1e-12 are one, with
a mark if they differ by more than a relative 1e-24 (for some even closer ones see the list below). So a piece between them is left out; a breakpoint so near to t0 or t1 is not listed; and if f
stops being finite so near to the end of [t0, t1] that is nearer to 0, the curve is that single point. If t0 and t1 themselves are so close, but
different, the curve has one piece from t0 to t1. For the given f64 data a piece that was left out may exist: 1/3 as a request is not the breakpoint 1/3.

A result has `doubtful = true` if one of these holds for a basis used for it (for curves, derivatives and `unique`: for any basis on
the way). `Ranging::doubtful()`, which every other result inherits, covers the first three for the values, prices and objective, and the last two.
- a slack, value, price or rate that is not noise but was taken as zero, or lies below the tolerance;
- a zero whose estimated rounding error is above 1e-20 of its smallest term, so that a term may have been lost;
- a number that is not zero, with an estimated rounding error above 1e-12 of its size (1e-18 for an entry of the tableau that is used);
- an ignored entry that would have ended the interval no later than the one used, or at a place that counts as the same;
- a blocking entry below 1e-7 of the largest;
- a tie between places that differ by more than a relative 1e-24;
- for curves, derivatives and `unique`, a violated condition above the noise, however close the tie or wide the tolerance that led to it: a basis on
  the way with a basic value outside its bounds (cost changes) or a price of the wrong sign (side changes); a curve that goes on to the end of the walk
  although a breakpoint lies just before that end, if the basis violates a condition there; a piece longer than a relative 1e-30 that is left out at an end of the request; and a curve that has a point at a place where the bounds
  have already crossed, or f has already stopped being finite, by more than a relative 1e-30;
- in the 100 percent rule, a sum within 1e-12 of 1;
- a nonzero number in the data or the request outside 1e-60 .. 1e60;
- a product or quotient of nonzero numbers below 1e-270, anywhere in the computation (the LU factors, the solves and the estimates of the
  scale included), where the second part of a double-double number comes near the smallest f64. Long chains of equations get there with
  ordinary data. If this happens while the basis is checked and the verdict is `PrimalInfeasible`, `DualInfeasible` or `Singular`, the
  error is `Overflow` instead, because that verdict says nothing.

What this means for the user:
- The question answered is that for **the given f64 data**. 1/3 or 0.1 is not a binary fraction, and a vertex that is degenerate for the
  intended data is usually not for the rounded ones. The tolerances then give the answer for the intended data in our tests, but it is marked,
  because it is not the answer for the given data. So on degenerate programs with such data practically everything is marked.
- `doubtful = false` is a heuristic, not a proof. To get the proof, `Lp::<f64>::to_exact()` gives the same LP over `Rat` (every finite f64
  is a rational number); the same basis can then be analysed exactly, if it is exactly optimal there.
- A basis that is not optimal can be accepted, with a mark, if it violates a condition by less than the tolerance. An optimal one can be
  refused; an error carries no mark.
- **What lies below 1e-30 of its scale is dropped without a mark**, because it cannot be told from rounding noise. Known cases, seen with
  columns that are parallel up to a few units of the last place, with similar cancellation, and in long chains of equations with entries spread over
  many powers of ten:
  - a basis that is not optimal is accepted. Example, e = 2^-52: minimise (1+e) x0 + (1+2e) x1, x0 + (1+e) x1 = 1, 0 <= x0 <= 5,
    0 <= x1 <= 1/4, x0 basic, x1 at 0; the price of x1 is -2^-104 and is taken as 0. With x1 at 1/4 the basis is optimal, but x is called
    not unique and the derivatives for c1 are given as 1/4 and 0 instead of 1/4 twice. If the column is `Free`, the program is in truth unbounded;
  - an entry of the tableau is dropped, so that a condition or the partner of an exchange is missing. In f64 mode a missing partner
    is therefore no proof of "unbounded" or "infeasible beyond this end";
  - an end or an objective that is tiny against its terms is returned as 0, and another blocking variable can then be named;
  - a slack or price that is not zero, but below 1e-30 of its scale, counts as 0, so a one-sided derivative can be that of the other side of a
    vertex, or infinite. Example: minimise -3 x0 - x1, -x0 - x1 = 3, -2 <= -x0 <= 3, x0 free, x1 = -2e-44 fixed, x0 and row 1 basic. The slack of
    row 1 is 2e-44 beside 3. Both derivatives for row 0 (`Both`) are 3; f64 mode gives 3 and +inf;
  - a slope that is tiny against its terms is returned as 0: for (1+e) x0 - x1 with x0 and x1 fixed, x0 moving at the rate 1-e and x1 at the
    rate 1, the slope is -2^-104 and is taken as 0;
  - a piece of a curve shorter than a relative 1e-30 is left out, and the change of f on it with it: if it is steep, the value given at the end
    of the curve can be wrong by its whole size. Example: minimise -1e13 x, x free, 1e6 x <= 1e-14, 0 <= 1e-6 x <= 1e4 - 1e14 t. At the last
    point, t = 1e-10, f is 0; f64 mode gives -1e-7, the value at the start of a last piece of relative length 1e-30.
  In `cost` and `side`, places that differ by less than a relative 1e-24 are a tie without a mark, so another variable than in exact mode may be
  named, and the basis after the exchange that is named need not be optimal: with a tableau entry of 1e24 a price can be wrong by 1 there. Check that basis
  with the changed data (`Ranging::new`) before using it.

## 6. Input range and errors

Sizes: anything that fits; every allocation is proportional to the input (and the pieces of a curve), except the LU factors
and kept bases, which are bounded by `Options::max_fill` entries (updates included; and, counted apart, all kept bases of one curve, one entry per status). Neither this nor `Options::max_pivots` has a limit unless the caller sets one.
`Options::max_pivots` bounds one whole call: both directions of a curve, both derivatives, the primal and the dual part of `unique`. Errors are values: `Dimension`, `BadIndex`, `BadNumber` (NaN or infinite f64),
`BadBounds` (L > U, L = +inf, U = -inf), `BasisSize`, `BadStatus` (a status at an infinite bound, or `Free` with a finite one),
`Singular` (f64: also a pivot below 1e-28 of the largest entry of its column, which a regular but badly scaled basis can have), `PrimalInfeasible(var, side)`, `DualInfeasible(var)` (the violated condition, bounds before prices, smallest index; in f64 mode the first one that is violated by more than the tolerance), `BadRequest` (also for a tolerance outside [0, 1), in exact mode too, where the tolerances are not used; for t0 > t1; for `Both` where the bounds differ; for an infinite bound in a request, section 2; and for the mixture of P7),
`Overflow` (an f64 result, or a difference of bounds, a sum or a rate needed for it, is not finite; also a factor of 2^997 (1 - 2^-27), about 1.339e300, or more in a product; or underflow in the check of the basis, section 5), `TooLarge`, `PivotLimit` (f64: also
when a curve cannot go on because rounding hides which condition blocks), `Cancelled`. In exact mode the engine's big integers poll
the engine's own interrupt flag: if a host raises it, they unwind, as everywhere in the engine. The cancel function is called at
least once per elimination step of the LU, per solve and per pivot. In exact mode numbers can grow; a single operation
on huge numbers is not interrupted.

## 7. Cost

One LU, then per range one BTRAN with a row product (basic cost), one FTRAN (active side), or O(1) (nonbasic cost, inactive
side), plus one solve per finite end for the exchange. A step of a curve recomputes values and prices, four or five
solves and two row products per pivot; in f64 mode also one LU per pivot. In f64 mode every solve is done twice, the second time for the scale, and every
operation is a double-double one; every BTRAN and FTRAN goes with a pass over all of A.
The search for a pivot of the LU goes over all remaining columns when no row or column has a single entry left, so the LU is at least
quadratic in m then: 1.7 s was measured for a tridiagonal basis with m = 20,000, and no end within 40 s for m = 200,000.
The number of pieces of a curve can be exponential in the size (Istace et al., Theorem 6, after Murty 1980).

## 8. Not claimed

Changes of A; joint changes beyond the 100 percent rule; the interval on which a slope stays right at a degenerate basis
(use the curves); finding an optimal basis (the caller has one).
