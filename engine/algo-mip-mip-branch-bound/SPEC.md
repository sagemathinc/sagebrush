# nu.lp-mip-branch-bound: mixed-integer linear programming by branch and bound

## The problem
Minimise c'x subject to rl <= Ax <= ru, l <= x <= u, and x_j an integer for j in I. A is m x n by columns, as in `nu.lp-dual-simplex` (`Problem` is its type). Rows and columns may have infinite sides; rl_i = ru_i is an equation. All data are doubles and are meant exactly: 0.1 is the double 0.1, and an integer variable with l = 1.0000001 starts at 2. "Feasible" without an addition means exactly feasible.

What our code had before: `lib/_sage_milp.py` (Python) has a branch and bound over the rationals for small models. There was none in Rust.

## Interface
`solve(&Problem, integer: &[bool], &Options, &mut dyn FnMut() -> bool) -> Result<Solution, MipError>`; the closure is the cancel check and returns true to stop.

Options (default): `gap_rel` (1e-4), `gap_abs` (0), `safe` (off), `tree` (off), `start`, `node_limit`, `time_limit`, `memory_limit` (2^30 bytes for the tree and the open nodes, by the solver's own count, see "Cost": the memory really used was up to 4 times as much), `reliability` (8), `strong_pivots` (100), `lookahead` (8).

`Solution`: `status`, `x`, `objective`, `violation`, `bound`, `gap` = (objective - bound) / max(1e-10, |objective|), `proved`, `nodes` (nodes whose LP was solved, without strong branching), `iterations`, `ray`, `tree`.

Errors, never panics: everything that `nu.lp-dual-simplex` rejects (sizes, pointers, row indices, repeated entries, NaN, infinite A or c, l = +inf, u = -inf), a wrong length of `integer` or `start`, l > u, rl > ru, no integer between the bounds of an integer variable, a start entry that is not finite, `gap_rel` outside [0, 1), `gap_abs` negative or not finite, and any `time_limit` on wasm32-unknown-unknown, which has no clock (use the cancel check there).

## What is claimed
**Incumbent.** `x` has exact integers on I. `violation` is at least the largest violation of a bound or row, computed from exact sums; it is at most 1e-7, and 0 only if x is exactly feasible. `objective` is c'x with an error below one unit in the last place. A point whose c'x, or sum |c_j x_j|, is beyond the range of f64 is never taken. The incumbent is feasible to 1e-7 only, so when `violation` > 0 its objective may be below the true optimum.

**Bound.** No feasible point has c'x < `bound`. When `proved` is true this is a theorem (next section), with or without `safe`, and `tree` contains the proof. When `proved` is false the bound rests on the LP solver's tolerances at one leaf or more; OPTIMAL can then be wrong by any amount on badly scaled data, as the LP pack does not bound the error of its objective. Use `safe` for such data. Example: min 3e9 a + 8.2e9 b - 2.8e-5 x, a + b >= 1, 620000 x >= 3100000, 0.001 x <= 1e9, x >= 0, a and b integers in [0, 2] has the optimum 2972000000 at x = 1e12; the fast mode says OPTIMAL 3000000000, `safe` says UNPROVED with the bound 2971899169. A review saw this only on data over 14 or more orders of magnitude. In the same way an unbounded problem can get OPTIMAL when c'x falls by very little per unit (below 1e-12 in nearly all cases seen): min 2 x + 1e-12 t, -4 x = -24, 0 <= x <= 9, t free gives OPTIMAL 12, and UNPROVED with `safe`. `bound` is never above `objective`.

**Statuses.**
- OPTIMAL: objective - bound <= max(gap_rel max(1e-10, |objective|), gap_abs). Large terms c_j x_j that cancel change nothing in this. There is one departure from the entry:
  - On the grid, that is, when all costs are on integer variables and are multiples of a common number g 2^-e (see "Bounds"), and |objective| + g 2^-e < 2^(52 - e), there is no other allowance. With `gap_rel` = `gap_abs` = 0 OPTIMAL then means objective = bound.
  - Otherwise 1e-9 |objective| is allowed as well. The bound is rounded down and y is rounded, so that a gap of 0 is out of reach in general.
- INFEASIBLE: every leaf is infeasible. With `proved` a theorem; otherwise, only without `safe`, some leaf rests on the LP's INFEASIBLE WITHIN, which excludes points only inside a radius of at least 1e7.
- UNBOUNDED RELAXATION: `ray` has d with c'd < 0, and d and Ad in the recession cone of the bounds, exactly. The LP solver had a point that is feasible to 1e-7; the relaxation can still be infeasible by less than that. If there is a feasible integer point x, the problem itself is unbounded: d is rational, as all doubles are, so some multiple N d is integral, and x + k N d is feasible for k = 0, 1, 2, ... Whether there is one is not examined.
- NEAR UNBOUNDED: the same with a ray that leaves the cone by up to `defect` <= 1e-9. Nothing is proved.
- LIMIT (nodes, time, memory, cancelled): incumbent, if any, and bound hold as above.
- UNPROVED: the search ended without any of the above. Either some leaf has too weak a bound, or no incumbent was found, for example because the LP solver gave no answer (NUMERICAL) at a leaf. Incumbent, if any, and bound hold. `proved` is about the bound only: UNPROVED with `proved` and the bound minus infinity is possible and says nothing.

With `safe` only theorems count: OPTIMAL and INFEASIBLE then always have `proved`; what cannot be proved ends as UNPROVED. Without `safe`, the LP value is used where the safe bound is weaker than it by more than about 1e-9 relative.

## Bounds
For any y put z = c - A'y. For every feasible x of a node with box l, u:
c'x = y'(Ax) + z'x >= S(y) = sum(y+ rl - y- ru) + sum(z+ l - z- u).
This is the bound of Neumaier and Shcherbina; y need not be dual feasible. A y_i that would meet an infinite side is replaced by 0. S is minus infinity if a z_j is on the side of an infinite bound. Where they use directed rounding, this pack forms z and S by sums without rounding error and rounds once, downwards. A product below 2^-968 in magnitude is not exact; the error is at most 2^-1075 each and is subtracted, or the bound is given up when it occurs in z. With c = 0, S(y) > 0 proves that the node is empty.

If all costs are on integer variables and all are multiples of g 2^-e (integers g < 2^53, 0 <= e <= 20), so is c'x at every feasible point, and S is rounded up to a multiple, by exact comparisons.

*Reduced costs.* If z_j > 0 for j in I, all points of the node with x_j >= l_j + t have c'x >= S + z_j t. When that reaches the cutoff the upper bound becomes l_j + t - 1; likewise from the other side. The value for the part cut off enters the global bound.

*Global bound.* The leaves, open nodes included, and the parts cut off by reduced costs cover all feasible points: an inner node splits x_j <= k and x_j >= k + 1 with k and k + 1 exact. The minimum of their bounds and of the incumbent's objective is `bound`. When all variables that have costs are fixed and the bound is below the LP value, y = 0 is tried as well: it gives c'x, rounded down.

*Repair.* y from the LP has rounding errors, so z_j can be a tiny number on the side of an infinite bound. Tried in turn: y with entries near multiples of 2^-20 rounded to them; with free variables, y rounded to a grid and z_j moved into the multiplier of a row whose entry in column j is a power of two; and y moved slightly towards a w whose z_j is well inside. w is the dual solution of the relaxation with the costs of the columns that have one infinite (or beyond 1e6) bound shifted. Infeasible nodes without a clean Farkas vector y can get a high bound from w + s y. Any of these is only a choice of y, so the bound stays a theorem.

## Method
- LP relaxation by `nu.lp-dual-simplex`, warm started from the basis of the parent (or of strong branching). Its dual tolerance is absolute for costs above 1, so costs above 2^20 are divided by a power of two for the LP, unless a quotient would be rounded, and y is multiplied back.
- In the fast mode the LP value v counts where the safe bound fails. Its error is estimated to first order as e = gap + (primal residual) sum |y_i| + (dual residual) sum |x_j|, and v - e is used, or on the grid the multiple above v - max(e, 1e-9 |v|, min(1e-6, 1e-6 |v|)).
- A node is closed when its bound meets the gap targets and, off the grid, also when it is below the incumbent by no more than the estimated rounding noise of the bound (2^-46 of the sizes of its terms; e or 1e-9 |v| where the LP value is used; at most 1e-9 (sum |c_j x_j| + sum |c_j|)). In the second case the answer is UNPROVED unless the final gap meets the targets.
- Node choice: dive into a child while there is one; otherwise, or when the node's bound has used more than a quarter of the gap, or after 100 + |I| steps, the open node with the least bound. The child first taken moves the variable away from its value at the root.
- Branching variable: reliability branching among the variables more than 1e-6 from an integer. Candidates in the order of their pseudocost scores; strong branching (at most 100 iterations for each side) until each side was tried 8 times; it ends after 8 candidates in a row without a better score, or when it has used 100000 iterations plus half of those of the nodes. Score max(down, 1e-6) max(up, 1e-6), smallest index on ties. A side that is infeasible or reaches the cutoff decides at once.
- When all integer variables are within 1e-6 of integers they are rounded and fixed, and the LP for the continuous ones is solved again. If the result is not feasible to 1e-7 the search goes on by splitting any integer variable that is not fixed. At every other node the nearest integers are tried without an LP.
- Departures from the entry: the look-ahead of 8 and the budget for strong branching (both from the papers) are added; the statuses NEAR UNBOUNDED and UNPROVED are added; off the grid a gap up to 1e-9 |objective| counts as closed (see "Statuses"); crossed row bounds are an error, like crossed column bounds.

## The tree
`tree.nodes[0]` is the root. A node has optional `fixing` (index of a vector and the bounds it proves on the node as it was before) and is a split or a leaf. A leaf has the index of its vector and its bound, or is infeasible with a Farkas vector. A leaf without a vector has no proof; then `proved` is false or its bound is minus infinity. Nodes that were still open when the search stopped are leaves with the vector they inherited.

`check/` shares no code with `src/`. It refuses a split or fixing at k when k + 1 (or k - 1) is not a double, and a fixing in a tree that claims infeasibility unless the part cut off is empty. It recomputes S for every leaf and fixing in fixed-point numbers that hold sums of products of three doubles exactly, walks the tree, and tests that each node is reached at most once and that leaves and cut-off parts reach the claim. It tests the incumbent and rays in the same arithmetic.

## Not claimed
- Polynomial time. The tree can have 2^|I| leaves and more; there are no cutting planes and no presolve, so problems that need them are out of reach (RESULTS.md).
- Termination with unbounded integer variables: 2x + 2y = 3 without bounds runs until a limit when the relaxation is bounded, for example with costs 0 or x + y. (With cost x it is not, and the answer is UNBOUNDED RELAXATION at once.) With finite bounds on I every node is split into smaller ones and the search ends, but this can take longer than anyone waits. Set a limit or use the cancel check.
- All optimal solutions, or which one is returned.
- A proof in safe mode for every problem. With free continuous variables it fails often, as z_j has to be exactly 0 (the repair is meant for columns of small integers with an entry that is a power of two). On random problems with such variables and decimal data about 4 of 10 answers were UNPROVED (first hostile review: 502 of 1321). A common model fails every time: least absolute deviations with free coefficients and a limit on how many are not 0. All 200 such problems tried here, and all 700 in a review, ended UNPROVED with `safe`, with the bound minus infinity in all of ours; the incumbent was the optimum of HiGHS in all 200, as in the fast mode, which does not prove it. It can also fail on badly scaled data. Finite bounds on such variables help.
- OPTIMAL when the optimum is 0, or tiny against the terms of the bound, and the costs are off the grid. A relative target allows next to nothing there, so rounding errors as small as 1e-15 can leave UNPROVED, mostly with `gap_rel` near 0. The incumbent and the bound show how close it is; set `gap_abs` to accept it.
- A useful answer when c'x leaves the range of f64: such points are never taken, and the search goes on splitting. min 1e300 x over integers 1e10 <= x <= 1e12 runs until a limit.
- An end of the search with integers from about 2^47 on, where one unit is lost in the tolerances of the LP. min x, 4 x >= 2^51 + 1, x >= 0 runs until a limit without a point, with the right bound 2^49 + 1. Of 100 such problems with one row each, 100 were solved at 2^46, 94 at 2^47, 79 at 2^48.
- Integers beyond 2^52: such a variable is not split there, and the answer is UNPROVED if that matters.
- That a problem within the tolerances of the border between two statuses gets one rather than the other.

## Cost
One LP for each node, plus those of strong branching. Each LP call copies, scales and factors the matrix anew, as the LP pack has no way to keep a factorisation between calls. A safe bound costs O(nonzeros) exact additions; the repair about ten times that. Memory: each open node holds a basis of n + m bytes and, with `tree`, m doubles; each node about 200 bytes. `memory_limit` compares with a count of these; allocation overhead, growing arrays and the copy into `tree` come on top. Peaks of the heap, both copies of a growing array included, were up to 4.0 times the limit with one row, 2 integer variables and `tree` on, 3.1 times with 40 binaries and `tree` on, and 2.5 times with `tree` off (limits from 64 kB to 30 MB; no bound is proved). So set it to a quarter of what may be used. The cancel check is called in every simplex iteration (see the LP pack for the time between two calls) and once per node.
