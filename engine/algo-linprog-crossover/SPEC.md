# nu.lp-crossover: from an approximate optimal pair of a linear program to an optimal basis

## The program and its bases
Minimise c'x subject to rl <= Ax <= ru, l <= x <= u; A is a sparse m x n matrix by columns, bounds may be infinite.
Column j is variable j; row i is variable n + i, with the value (Ax)_i. A *basis* is a status for each of the n + m variables,
exactly m of them `Basic`, such that fixing the others as their status says leaves one solution:

| status | value | sign of the reduced cost that optimality asks for |
|---|---|---|
| `Basic` | from the equations | z = 0 |
| `Lower` | the lower bound | z >= 0 (none if both bounds are equal) |
| `Upper` | the upper bound | z <= 0 |
| `Free` | 0; only for a variable without bounds | z = 0 |

A variable with equal bounds is `Lower` when it isn't basic. The dual y is the solution of z_j = 0 for the basic columns and
y_i = 0 for the basic rows, with z = c - A'y. The reduced cost of row i is y_i.

## `crossover(problem, x, y, options, cancel)`, in doubles
1. *Snapping.* x and Ax are moved into their bounds; z = c - A'y. If z_j > 0 and x_j - l_j <= z_j, x_j goes to l_j; if z_j < 0 and
   u_j - x_j <= |z_j|, it goes to u_j; otherwise z_j is replaced by 0. A z_j up to 0.01 `tol` (1 + |c_j|) counts as 0, and a distance up to
   0.01 `tol` (1 + |bound|) from a bound as none. Rows likewise, with y_i. Now (x, y, z) is an optimal pair of a program with changed right-hand sides and costs.
2. *Starting basis.* Variables in this order: free ones; those strictly between their bounds, by decreasing distance from the nearer one; those
   at a bound with z_j = 0; the rest by increasing |z_j|; ties by index. A left-looking sparse elimination takes each one that is independent of those taken before
   (remainder above 1e-9 of the numbers it came from). It stops after 2 10^8 multiplications or `max_entries` stored numbers, and fills
   up with the slacks of the rows without a pivot. The basis is then factored by the pack nu.lp-basis-lu, which also makes all later solves and updates.
3. *Primal pushes.* Each nonbasic variable strictly between its bounds moves to the nearer one, the nearest first, while the basic variables follow. If a basic
   variable reaches a bound first, it leaves and the pushed one enters. A basic variable with z_i != 0 may not move at all. A nonbasic free variable moves until something
   blocks it, or to 0 if nothing does in either direction.
4. *Dual pushes.* For each basic variable with z_i != 0, by increasing |z_i|, z_i moves to 0. If the reduced cost of a nonbasic variable reaches 0 first, that one enters and i leaves to the bound where it is.
5. *Clean-up.* The basic solutions of the true program are computed. If they fail the final test, simplex methods follow, in turns: if the
   basis isn't primal feasible, costs are shifted until all signs are right and the dual simplex method runs (steepest edge weights, Harris' ratio test); then the true costs come back and, if the
   basis is primal but not dual feasible, the primal simplex method runs (largest z_j^2 / (1 + |a_j|^2)). After 300 steps without progress the dual method perturbs the costs once; after 300 more, and in the
   primal method after 300, the choice goes by the smallest index. There are at most 30 turns; from the 17th on the costs are no longer perturbed, and the primal method goes by the smallest index at once.

Both push phases use Harris' test: the largest pivot among those whose step oversteps no bound by more than 0.05 `tol`. Pivots up to 1e-7, or 1e-7 times the largest entry of the row or column, are skipped.
Where that would lead a variable out of its bounds, it is held at the bound; the clean-up sees the difference.

The clean-up skips such small pivots too, but goes back to them, with fresh factors, in two cases: when no variable is left to enter (dual) or to leave (primal, for a step without end),
and when a skipped entry of the primal method would let its variable leave its bounds by more than the working tolerance. Then all entries above 2^-44 times the largest one of the row (dual; there also 2^-44 times the products that an entry is the sum of) or column (primal) take part. A pivot
found so is used only if its values by row and by column agree to 1 %, else it is struck out, at most 20 in one place; the factors are made afresh after it. If the factors refuse it in the first case, the reason is `Numerical`.

Each basic solution, primal and dual, gets one step of refinement with the residual summed in twice the working precision. If an entry of A is outside [1/16, 16], rows and
columns are scaled by powers of two, provided this is exact for all data; tolerances always refer to the original units.

### Output
`cols`, `rows` (statuses), `x`, `activity` = Ax, `y`, `z`; `objective` = c'x and `input_objective` = c'x for the x given (as it is, feasible or not). These two are summed in twice the working precision; they are never NaN,
and +-inf when c'x is beyond the doubles. Terms or partial sums beyond the doubles do no harm by themselves, but the error is only small beside the terms: an ulp of c'x plus about n^2 2^-106 sum_j |c_j x_j|, which can be more than c'x if the terms cancel.
`primal_pushes`, `dual_pushes` and how many of each changed the basis (`primal_pivots`, `dual_pivots`); `cleanup_pivots` (pivots and bound flips of step 5);
`cleanup_share`: the share of the n + m variables that violate a bound or a sign by more than about half the tolerance when step 5 begins; `far`: whether this is above `far_share`, a sign that the pair given was far from optimal; `primal_violation`, `dual_violation`.

### Options
`tol` in [1e-10, 1e-3], default 1e-7; `max_cleanup`, the most pivots of step 5, default none; `far_share` in [0, 1], default 0.1; `max_entries` >= 1, the limit
of nu.lp-basis-lu for the entries of a basis and its factors, default that pack's 10^8.

### What an `Ok` guarantees
Exactly m statuses are `Basic`. Nonbasic columns have exactly the value of their status, and basic rows have y_i = 0 exactly. With R = 2^-44:
- a column is outside its bounds by at most `tol` + R |bound|;
- (Ax)_i is outside its bounds, or for a nonbasic row away from the bound of its status, by at most `tol` + R (|bound| + sum_j |a_ij x_j|);
- z_j misses the sign its status asks for by at most `tol` + R (|c_j| + sum_i |a_ij y_i|), and y_i by at most `tol`.

This is measured on the returned x and y and the original data, just before the return; nothing found out earlier is relied on. Each (Ax)_i and z_j is summed in twice the working precision and then rounded
to the double that is returned in `activity` or `z`; the violations are those of the rounded numbers. So for the exact sums each bound above holds up to another 2^-53 |(Ax)_i| or 2^-53 |z_j|, and `primal_violation` can be 0 where the exact
violation is half an ulp of the activity (x0 + x1 <= 2^13 with x0 = 2^13, x1 = 2^-41).
The largest violations, without the allowance, are `primal_violation` and `dual_violation`. The R terms are there because at such sizes neighbouring doubles
are themselves further apart than `tol`.

*Objective.* Let p_i, d_j, d_i be the violations just listed (d of columns and of rows). For every feasible x*, with w* = Ax* and b_i the bound of a nonbasic row (0 if `Free`),

    c'x <= c'x* + sum_j d_j |x*_j - x_j| + sum_i ( d_i |w*_i - b_i| + p_i |y_i| ),   i over the nonbasic rows.

*Proof.* c'x* - c'x = sum_j z_j (x*_j - x_j) + sum_i y_i (w*_i - (Ax)_i). For a column at its lower bound x*_j - x_j >= 0 and z_j >= -d_j; at its upper bound both signs
turn; with equal bounds x*_j = x_j; for a basic or free one |z_j| <= d_j. For a nonbasic row, y_i (w*_i - b_i) >= -d_i |w*_i - b_i| in the same way, and y_i (b_i - (Ax)_i) >= -|y_i| p_i. Basic rows have y_i = 0. []
So with a feasible input x the result is worse than it by at most this amount, x* being the input. (The sums themselves are rounded, as said above.)

*Small costs.* The tolerance for signs is absolute, so reduced costs up to `tol` count as 0, and with it costs that are all that small. Minimise 2e-8 x0 + 1e-8 x1 with x0 + x1 = 10^6, x >= 0, from (10^6, 0) and y = 2e-8: the answer is that point, with the
objective 0.02 where 0.01 is the least; `dual_violation` = 1e-8 shows it, and the bound above allows it. Costs should be scaled so that the differences that matter are well above `tol`, for example to a largest cost near 1.

### Errors
| value | when |
|---|---|
| `Shape`, `IndexOutOfRange`, `RepeatedIndex` | lengths that don't fit, bad column pointers, a row outside the matrix or twice in a column |
| `NonFinite` | NaN anywhere; an infinite entry of A, c, x or y |
| `Bounds` | a lower bound above the upper one, +inf as a lower or -inf as an upper bound |
| `TooLarge` | n + m >= 2^32 - 1, or a basis whose entries or factors have more than `max_entries` numbers (the entries of A as a whole are not limited) |
| `BadOption` | an option outside its range |
| `Overflow` | a term or a partial sum of Ax or c - A'y is beyond the doubles, for the pair given (x moved into its bounds) or for each basis tried |
| `Cancelled` | the caller's function returned true |
| `NotOptimal { reason, best }` | no basis passed the test. `best` is, among the bases looked at between the turns of step 5, the one whose larger violation is least. Its other fields are as above, and `cleanup_pivots` counts all |

Reasons: `LooksInfeasible` (dual method, fresh factors: the variables that can enter, small entries included, can't together bring the leaving one back to its bound within half the tolerance, or none is left),
`LooksUnbounded` (primal method, fresh factors: no variable leaves, small entries included), `PivotLimit`, `Numerical` (all else). The first two are what the arithmetic showed, not proofs. A pair far from optimal is not refused: step 5 then does the work of an LP solver.

## `crossover_exact(problem, x, y, limit, cancel)`, in rational numbers
For an `ExactProblem`: `new` takes rational data, `from_float` each double as the fraction it is. Both multiply every row by the common denominator of its entries, whose length can be the sum of theirs, so the matrix can grow with the square of the input.
Their `limit` bounds an estimate of its bytes: 48 for each entry, the numerators, and for each entry, bound and the denominator of a row the length of that denominator. It is made while the denominators are found, before the matrix is, and ends with `TooLarge`; `cancel` is asked twice per entry. The pair must be optimal: every bound holds, z_j > 0 only at the lower
and z_j < 0 only at the upper bound, exactly; otherwise `NotFeasible` or `NotComplementary` names the first such variable. The steps are 2 to 4 above without tolerances; the pivot is the
first blocking variable, ties by smallest index. In step 3 a variable with z_i != 0 needs no special treatment (see the proof). All output is exact. The basis is kept as the integer matrix M = D B^-1.

**Theorem.** The result is an optimal basis, `primal_pivots` <= `primal_pushes` <= the number of nonbasic variables that are free or strictly between their bounds after step 2,
and `dual_pivots` <= `dual_pushes` <= the number of basic variables with z_i != 0 after step 2. (Megiddo's theorem, by the pushes of Bixby and Saltzman as Schork and Gondzio describe them.)

*Proof.* Write the program as Ax + s = 0 with one variable s_i per row, cost 0. Call a pair good if every variable is within its bounds and z has the signs x allows; this proves
optimality, and it implies z_j = 0 for every variable strictly between its bounds and every free one. Let S be the variables strictly between their bounds or free. They come first in the order of
step 2, so the basic ones among them span all columns of S.
*Primal pushes.* Let j in S be nonbasic. Moving x_j changes only the basic variables whose columns are needed to write column j; as basic columns are independent, these are in S, so
their z is 0, and the pair stays good as long as the bounds hold. Either x_j reaches its target, or a basic i in S reaches a bound and is exchanged for j. The coefficient of i was not 0, so the basic variables from S
still span the same space, and the argument holds for the next push. Each push takes one variable off the list of nonbasic ones between their bounds: x_j has reached a bound or is basic, and i is at a bound.
*Dual pushes.* Now every nonbasic variable is at a bound, or free at 0. Let i be basic with z_i != 0, so x_i is at the bound that this sign allows. Changing y along row i of B^-1 changes z_i, no other basic z, and the nonbasic ones; x doesn't change. Up to the first
z_j that would get a sign it may not have, the pair stays good. (A free nonbasic j whose coefficient isn't 0 blocks at once.) Either z_i reaches 0, or z_j is 0 and j is exchanged for i, which stays at its bound with a z_i of the old sign. In both cases there is one basic variable with z_i != 0 less.
*End.* All basic z are 0 and the pair is good, so the basis is optimal. Each push made at most one exchange. []

A `Free` status in the result means that the feasible set contains a line and so has no vertex: free variables come first, so a free column left out depends on free columns that were taken, and moving along that dependence
meets no bound. (No free variable leaves the basis: it blocks no primal push, and its z is 0.) If the feasible set contains no line, x is therefore a vertex.

*The integers.* Row i of A is multiplied by the common denominator of its entries. Then B is an integer matrix, D = +-det B and M = D B^-1 is, up to sign, its adjugate. Exchanging slot p for a column a with
M a = v: B'^-1 has the rows (M_i - (v_i / v_p) M_p) / D and, in place p, M_p / v_p. With D' = v_p this is M'_i = (v_p M_i - v_i M_p) / D and M'_p = M_p. |v_p| = |D (B^-1 a)_p| = |det B'|, so M' is an integer matrix again and the division
leaves no remainder. By Hadamard's inequality no entry of M has more bits than the m largest column lengths together; call this h.

*Memory.* `limit` bounds an estimate made before M is allocated, else `TooLarge`: m^2 numbers of h bits; m values of x with 4 h + 2 s bits, where s is the length of all numbers of the given x and of the longer bound of each variable; and n + m values of z with 4 h + 2 t bits,
where t is the length of the given y and the m longest costs; 48 bytes more for each. (The denominators of the solutions divide D times those of these numbers.) Copies during a step, and the program itself, are not counted.

*Cost.* One exchange: 2 m^2 multiplications and m^2 divisions of such integers; one solve: m times the entries of the column. There are at most m exchanges and n + m solves in step 2 and one exchange per push after it.

## `exact_vertex(problem, cols, rows, limit, cancel)`
The exact solutions of any basis given by its statuses: `x`, `activity`, `y`, `z`, `objective`, and whether all bounds hold (`primal_feasible`) and all signs are right
(`dual_feasible`). Both together prove that the basis is optimal, by the proof above with p = d = 0. So a basis from `crossover` can be checked without rounding.

Errors of the rational calls: `Shape`, `ZeroDenominator`, `Bounds`, `IndexOutOfRange`, `RepeatedIndex`, `TooLarge`, `NotFeasible`, `NotComplementary`,
`BadStatus` (a status whose bound doesn't exist, or `Free` for a variable with a bound), `Singular`, `Cancelled`.

## Not claimed
- Which optimal basis comes out, when there are several.
- A bound for step 5, in pivots or time, other than `max_cleanup`, if the caller gives it. From a start far from optimal it is a plain simplex method, slower than HiGHS (RESULTS.md).
- In doubles: that at most the pushes of the theorem are made. Rounding, a pair that isn't exact, and a repaired basis can bring more. Each push still makes at most one exchange, by construction.
- That the returned basis is optimal or feasible without any tolerance; `exact_vertex` tells. Nor that it is nonsingular in exact arithmetic: that is decided by nu.lp-basis-lu in floating point. No singular one was seen (RESULTS.md).
- That every program with an optimal basis gets one, or that `LooksInfeasible` and `LooksUnbounded` are true. This doesn't need extreme numbers: ill-conditioned bases are enough, as with nearly parallel columns or entries of very different sizes in one program. RESULTS.md has counts.
- A basis when the two bounds of a variable or row differ by a subnormal number, as 0 and 5e-324 do: such a program can end in `Numerical` though it has an optimum (`tests/fixed.rs` has one). Equal bounds in its place cure this.
- That a program which is infeasible by less than the tolerance is called one or the other: it may get a basis or `LooksInfeasible`.
- A quick answer to `cancel`: it is asked once per push or pivot, about every 10^6 multiplications in step 2, and inside the solves as nu.lp-basis-lu does; not while input is checked, copied, sorted or scaled. In rational arithmetic it is asked once per solve and per row of M in an exchange, and twice per entry when an `ExactProblem` is made.
- Speed for programs whose columns fill in: step 2 has no ordering for sparsity.

## What exists already in Sagebrush
`lib/_sage_milp.py` (exact) and `lib/_matlab_optim.py` (doubles) have two-phase simplex methods on a tableau, in Python. Nothing starts from an approximate solution, and the engine (Rust) has no linear programming.
