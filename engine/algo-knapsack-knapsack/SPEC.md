# Knapsack: 0/1, bounded and unbounded, with an optimal solution

## Problem
Input: n items with profit p_j and weight w_j (u64) and a bound b_j (`Bound::Finite(u64)`, or `Bound::Unbounded`), and a capacity C (u64).
The kinds may be mixed. Maximize sum p_j x_j subject to sum w_j x_j <= C, 0 <= x_j <= b_j, x integer.

`solve` returns `Solution { value: u128, x: Vec<u64>, weight: u64, status, upper_bound: u128, canonical, method, work }`.
`fptas` returns the same with the guarantee described below. Floats are not accepted: the caller scales.

## Conventions
1. Weight 0 and positive profit: x_j = b_j. With `Unbounded` this is `Error::Unbounded` with the first such index.
2. p_j = 0 or w_j > C: x_j = 0 ("never taken"), also when w_j = 0 and p_j = 0. Among the optimal solutions we therefore only look at those
   with x_j = 0 for such items. This matters for the lexicographic rule: without it an item with p = w = 0 would be set to its bound.
3. Canonical solution (`Options::canonical`): among the optimal x of rule 2, least total weight, then the lexicographically largest x.
   It is unique. `Solution::canonical` is true exactly when the returned x is proved to be this one.
   Without the option x is one of the optimal solutions (the algorithm has no random part), and `canonical` is false.
4. `status`:
   - `Optimal`: value is the optimum, and upper_bound = value.
   - `Limit`: the work or memory limit came first. x is feasible, and value <= OPT <= upper_bound. It is never reported as optimal.
     An upper bound of 2^128 - 1 means that no smaller bound is known; only then OPT itself may be larger.
     When the optimum is proved but the search for the canonical solution runs into the limit, the status is `Optimal` with canonical = false.
   - `Approximate`: only from `fptas`: value >= (1-eps) OPT, OPT <= upper_bound.

Errors are values: `Length` (the slices differ in length), `TooManyItems` (n > 2^26: a piece of an item's copies has a 32-bit number, and an item can have 64), `Unbounded`, `Overflow` (the optimum itself is not
below 2^128; only weight-0 items can do that, see below), `Epsilon` (eps not in (0,1)), `Cancelled` (the callback returned true),
`Memory` (one of the allocations for the reduction failed). Checks are made in this order: length, count, epsilon, then items by index for `Unbounded`,
then `Overflow`. An allocation of a table or list that fails counts as the memory limit.

Overflow: a solution over items with w_j >= 1 has sum x_j <= C < 2^64, so its value is at most (2^64-1)^2 < 2^128.

## Reductions before the search (all exact)
- u_j = min(b_j, floor(C/w_j)).
- Dominance by an unbounded item i: if some a >= 1 has a w_i <= w_j and a p_i >= p_j, item j is dropped. If both are equalities the two are
  interchangeable, and j is dropped only if i < j (moving j's copies to i makes x lexicographically larger). So the canonical solution
  survives: a strict dominance contradicts optimality or least weight. Tested: i = the unbounded item of best ratio with every a, and all
  unbounded i with a = 1.
- Periodicity: let i be unbounded of best ratio among all items, and w = w_i. Among any w copies of other items some nonempty subset has weight
  divisible by w (pigeonhole on prefix sums mod w). Replacing it by copies of i keeps the weight and doesn't lower the profit. So some optimal
  solution has at most w-1 copies of other items, whose weight is at most (w-1) w_max, and floor((C - (w-1) w_max)/w) copies of i can
  be fixed when that is positive. For the canonical solution this holds when every item of the same ratio has a larger index than i: if the subset
  has an item of lower ratio the profit rises, a contradiction, otherwise x becomes lexicographically larger. When that
  condition fails, the canonical search skips this step.
- Common factors: all live profits are divided by their gcd, and all live weights and C (rounded down) by theirs. Solutions stay the same, and
  the bounds, which are rounded down to integers, can only get smaller.
- Items with equal (p,w) form one group for the search for the value. Copies are given to members by increasing index.

## The search
Groups are sorted by p/w, compared by cross-multiplication in u128, and filled greedily. This gives the break group b, the greedy
solution (P,W), and the Dantzig bound P + floor((C-W) p_b/w_b). Simple heuristics (greedy completion, one added group, one more copy of b for some
removed copies of one group) give a first incumbent z.

**Core** (Pisinger's minknap idea). States are (weight, profit) differences to the greedy solution. The core grows from b, in turns by a group to
the left (removing copies) and to the right (adding copies); copies are split in 1, 2, 4, ..., rest. Per step the old list and the shifted
list are merged, both sorted by weight, and only states with strictly rising profit are kept.
A state is dropped when no completion can beat z: with next ratios r (right) and l (left), a state of weight <= C is bounded by
p + floor((C-w) r), one of weight > C by p - ceil((w-C) l). A group whose e-fold change costs too much against the Dantzig bound
(the weak bound of Dembo and Hammer) is limited to fewer copies or skipped. When the list is empty, z is optimal.
Now and then all states are combined with one copy of the best fitting undecided group (an idea from Combo), in one pass over both lists; this
only improves z. Groups of equal ratio are taken in a fixed mixed order, because neighbours of similar weight fill a capacity badly.
In canonical mode a state is also kept if it could still reach profit z with a weight below the incumbent's, that is, if the same bound with
capacity W_z - 1 is >= z. So the search ends with the optimum V and the least weight W* of an optimal solution.

**Weight table**: g[c] = best profit with weight <= c, one bit per piece and capacity for the solution. **Profit table**: h[q] = least weight with
profit exactly q, q <= Dantzig bound. Both work in the reduced capacity.

`Method::Auto` first builds the greedy solution and stops if the bounds meet. Otherwise it takes a table when that has at most 2^18 cells, and
the core in all other cases. A method can be forced; without a limit the result has the same value, and in canonical mode the same x. `Solution::method` is `Greedy` when no
search was made for the value: always when all copies fit, with `Auto` and `Core` also when the bounds meet, and with status `Limit` when a limit
stopped the core before its first merge.

**Canonical solution.** Let (p_b, w_b) be the break group. Given V and W*, every item has the exact cost d_j = |p_j w_b - w_j p_b| >= 0 per copy that differs from the greedy solution,
and a solution of value V and weight W* has total cost exactly G = (W*-W) p_b - (V-P) w_b. Items are processed from the last to the first, with
states (weight, cost), at most floor(G/d_j) changes, and the larger x_j preferred when states are equal. A state that is dominated can't lead to
(V, W*), or V or W* could be improved. Backtracking gives the lexicographically largest x.

Number range: all state differences are below 2^127 in absolute value. Proof: if w_b = 1 the greedy solution fills C or takes all, and there's
no search. Otherwise w_b >= 2, a kept state has weight difference D with |D| <= C and cost L <= (C-W) p_b <= (w_b-1) p_b, and its profit
difference is (D p_b - L)/w_b, at most (2^64-1)^2/2 + 2^63 < 2^127. When C and this bound are below 2^61 the search uses 64-bit states.
A sum that leaves the range is a state that would be dropped anyway.

## FPTAS
eps = num/den with 0 < num < den. z is the best of the heuristics. They include the greedy solution, of profit P, and one copy of the break group
alone, of profit p_b; OPT <= P + p_b by the Dantzig bound, so z >= OPT/2. If z >= (1-eps) U for the
Dantzig bound U, it is returned. Otherwise the copies are split in N pieces 1, 2, 4, ..., rest, each a 0/1 item; K = floor(eps' z/N) with eps' <= eps
(rounded down to a multiple of 2^-32 when den > 2^32); profits become floor(p/K), and that instance is solved exactly.
Every piece loses less than K, so the value is >= OPT - N K >= OPT - eps z >= (1-eps) OPT. If K <= 1 the instance is solved exactly.
The scaled problem is begun if `memory_limit` has room for 512 bytes a piece, which is all it takes beside its tables and lists; else the status is `Limit`.
Weight-0 items are added at their bound to both sides. If the limit stops the inner search the status is `Limit` and the ratio isn't claimed.
`canonical` is ignored.

## Limits, cost, cancellation
A table with s cells per row and N pieces needs 8 N ceil(s/64) + 2 s e + 32 N bytes, with e = 8, or 16 when profits reach 2^64 - 1 (by weight) or
the reduced capacity is 2^64 - 1 (by profit).
`Options { canonical, method, work_limit, memory_limit }`. Work is counted in table cells or merged states (compactions and the search for
better solutions are not counted; a compaction is linear in the nodes, a search in the groups and states); the limit is tested before each step,
so it isn't exceeded. `memory_limit` (bytes, default 1.25 * 2^30, that is 1e10 bits) covers tables, state lists and history (its pieces too: 32 bytes each),
not the O(n) arrays, nor the scratch space of a compaction of the history (4 bytes per node and 8 per state). The lists of states are reserved
exactly; the history grows by half, and its old and new copy exist together while it is moved. The whole process was measured at up to about twice
`memory_limit`; RESULTS.md has figures. A table with more entries than the target's sizes can count (32-bit targets) is refused as the memory limit,
whatever `memory_limit` says. A table refused by `memory_limit` or by this count of entries is not counted as work; one that only the allocator refuses is counted.
If the allocator fails for the small arrays the process aborts, as usual in Rust.
In the merges and table rows the callback is asked at least once per 2^17 units of counted work. Lists of more than 2^17 entries are sorted by halving
at the median, with a call after each halving and after each part of at most 2^17 entries. The passes over the items, the groups and the states have a call per 2^17 of them, a compaction one per 2^20 nodes.
The longest phases between two calls are therefore linear in n (the first halving, writing x), or linear in the
memory in use: the allocation of a table or list, the copied start of a row. RESULTS.md has the longest gaps measured.

Cost: O(n log n) plus, with N <= sum ceil(log2(u_j+1)) pieces, O(N C) cells for the weight table, O(N U) for the profit table. The core has at most
min(2C+1, number of different profits) states per piece, so O(N C) as well, usually far less. In the FPTAS z >= OPT/2 and
K >= (2/3) eps' z/N (as K >= 2), so the scaled optimum is at most 3N/eps', a state has at most 4 times that profit (weight at most 2C), and
there are O(N^2/eps') merged states in all, with `Method::Auto` or `Core`. With K <= 1 already OPT <= 2z < 4N/eps', with the same result.
The canonical pass has no such practical shortcut: on instances with many equal ratios (subset sum)
it is a table-like O(n C) pass, and large ones end with canonical = false.

## Not claimed
- Polynomial time: the exact problem is NP-hard. Strongly correlated and similar classes with large coefficients reach the limits.
- The cardinality bounds and divisibility tests of Combo are not implemented.

## Differences to the entry
- "Lexicographically largest" is restricted by rule 2, because the entry also says x_j = 0 for p_j = 0.
- Everything else is as in the entry. The book it cites could not be opened; the sources used instead are in PROVENANCE.md.
