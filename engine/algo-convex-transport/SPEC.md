# nu.opt-transport: optimal transport between finite measures

Crate `sagebrush-algos-convex-transport`, std only, no engine crate used.

## 0. What our own code already has

Nothing for transport: no hit for sinkhorn, wasserstein, transportation, earth mover, energy distance or
Bures in `engine/` or `lib/`. The nearest relative is `lib/scipy/optimize.py: linear_sum_assignment` (Python):
the special case of `assignment` below, uniform weights and n = m, without dual variables.

## 1. Conventions

* A measure is a vector of finite weights >= 0. A matrix is a row-major slice of length n*m. A point set is a
  row-major slice of length n*d. |.| is the Euclidean norm.
* U(a,b) = { P >= 0 : P 1 = a, P^T 1 = b }. `value` or `cost` always means a sum <P, C>.
  `distance` always means **(cost / M)^(1/p)**, where M = sum a is the total mass: the root is taken once, and
  the distance is the one between the measures normalised to mass 1. For M = 1 it is cost^(1/p).
* Balance: |sum a - sum b| <= 1e-9 max(sum a, sum b), otherwise `Error::Unbalanced`. If the sums differ within
  that tolerance, b is rescaled to the sum of a. The total mass of every measure must be a finite f64 (else `Overflow`), also where
  only normalised numbers are returned. Subnormal weights and costs are taken as the numbers they are.
* `distance` is right also when `value` or `cost` leaves the f64 range below (large p, or very small lengths): then `value` and
  `cost` round to 0 or to a subnormal number, and `distance` is computed with the largest length in use taken out.
* Data without weight does not change the value, the distance or the duals of the other lines (among several optimal plans it may change which one is
  returned): points, rows and columns of weight 0 and measures with lambda = 0 are left out before anything is scaled, however large their numbers are. They must still
  be valid (finite, a covariance positive semidefinite). Exception: the duals of `transport`, `transport_points` and `partial_transport` cover the lines of weight 0 too, so if such a dual leaves
  the range of f64 the answer is `Overflow`: `transport([1, 0], [1], [1e300, -f64::MAX])`. In `transport_points` that includes every power |x_i - y_j|^p above the range.
* An entry or an atom whose mass rounds to 0 in f64 is left out. That needs a total mass below about 1e-293; the marginals can then be off by such roundings.
* `max_iter` = 0 is `BadParameter("max_iter")` in the entropic functions (`sinkhorn`, `sinkhorn_points`, the divergences, `sinkhorn_unbalanced`, `barycenter_fixed`).
  `barycenter_free`, `gromov_wasserstein` and `gaussian_barycenter` accept it and report on their start.
* Long loops call the caller's `Cancel` hook; when it answers true the result is `Error::Cancelled`. The loops over the cells of a matrix
  that evaluate costs, exponentials or integers, and the rounds of the iterations, ask about once in 2^14 cells, or once per row if
  rows are longer. A sort is done in runs of 2^15 numbers, which are then merged; it asks before each run and once in 2^15 merged
  numbers, and a walk along the line once in 2^16 steps. Products of d x d matrices and the rotations ask about once in 2^14 steps too, or once per row.
  Not asked inside: single plain passes that only test, copy, scale, add up, compare or search entries; the heap of
  one row at the start of the simplex. `sliced` asks once per direction besides. `barycenter_1d` also asks once per atom.
  A pivot of the simplex moves up to n + m nodes, and the hook is asked every 32 pivots. `certify` alone has no hook: it is one pass over its input.

### Errors (values, never panics)

`Shape` (a length does not fit), `Empty` (no points, or no measures), `NotFinite`, `Negative` (weight), `ZeroMass`,
`Unbalanced`, `BadParameter(name)`, `TooLarge` (bounds below, checked before anything is allocated),
`NotPsd` (covariance not symmetric or with a negative eigenvalue; for a barycentre also: none is positive
definite to working precision, that is with all eigenvalues above d 2^-52 of the largest), `Overflow` (a result or an intermediate value leaves the f64 range), `Cancelled`, `Room` (below, "Memory").

### Bounds

There is no limit on size but those of the arithmetic:
* `MAX_ROWS` = 2^24 - 1 rows of an exact matrix problem (section 2): the masses are below 2^102 (2^101, and twice that with the dummies of section 7), the perturbed
  ones 2n + 1 times as large, and (2n + 1) 2^102 < 2^127 for n < 2^24.
* `MAX_SHORT` = 2^21 - 1 lines on the shorter side: a potential is a sum of at most 2 min(n, m) costs with signs, so a reduced cost is
  below 4 min(n, m) + 1 < 2^23 times the largest cost, and the integers have 23 bits to spare.
* `MAX_LEN` = 2^32 - 1 points of one measure on the line, which are numbered in 32 bits. The n + m lines of an exact problem are too.

Everything else is a matter of memory, which the caller plans for, and of time, which the hook ends.

### Memory

The exact solver needs O(n + m) beside the costs in nearly all problems. It copies the costs, up to five times, or calculates in integers of up to 272 bytes, only if
a line has no weight, if the costs need more than 100 bits (claim 4), if forbidden costs would spoil the duals (claim 5), or if the costs are outside 2^-900 to 2^900 or their mean below 1e-280.
A caller with `Cancel::lean` gets `Error::Room` before any of that, and can ask again with more memory. All other answers of a lean call are those of a plain one.

## 2. Exact plans (`exact`)

`transport(a, b, c)`, `transport_points(x, y, d, p, a, b)`, `transport_int(a, b, c)` (weights u64, costs i64, all
results integers), `assignment(n, c)`, `certify(...)`, `cost_matrix(x, y, d, p)`.

    min <P, C>, P in U(a,b)          max <a,u> + <b,v>,  u_i + v_j <= C_ij

**Weights and costs as integers.** a_i -> round(a_i 2^k), where 2^k puts the total mass in [2^98, 2^101). A weight of at least
2^-45 M is represented without error (an f64 has 53 bits); every weight moves by at most 2^-99 M, and one below about that
becomes 0. When b has to be rescaled, the difference is spread in proportion to the b_j until less than one unit per
weight is left, and that goes to the largest b_j. So equal b_j stay equal if their number divides the total. `exact_data` is true
when no weight was rounded and b was not rescaled: then the plan is optimal for the f64 input as it stands.

*Costs are never rounded.* They are multiples of 2^l for the lowest bit l in use, and enter as the integers C_ij 2^-l: in i128 if they
have at most 100 bits, else by claim 4 below, else in integers of 256 or 2176 bits (all of f64 needs 1024 + 1074, and the
potentials 23 more). The integer problem is solved exactly. So `assignment`, which has no weights, returns an optimal
permutation for the f64 costs as they are, or `Overflow` if its value, its duals or their violations leave the range of f64: [-1e308, 1e308; 0, 0] does that,
although the value -1e308 of the best permutation is a number of f64.

**Algorithm.** Primal network simplex on the bipartite graph; block pricing ("block search", Kiraly and Kovacs).
Lines of weight 0 are taken out first and get their duals at the end.

*No cycling.* With n rows, m columns and K = 2n + 1 the masses are replaced by A_i = K a_i + 1 (rows),
B_j = K b_j (columns), B_last = K b_last + n. This perturbation takes the place of strongly feasible bases, and
the leaving arc needs no tie rule.

*Claim 1: every basis of the perturbed problem is nondegenerate.* A tree arc's flow is, up to sign, the difference
of the masses on one side of the arc. If it vanished for a set S of rows and T of columns, then
K(a(S) - b(T)) + |S| - n[last in T] = 0. As ||S| - n[..]| <= n < K, both parts vanish: a(S) = b(T), and |S| = 0 or
(|S| = n and last in T). In the first case b(T) = 0, so T is empty (all weights are positive now); in the second
b(T) is the full mass, so T has all columns. But both sides of a tree arc are nonempty. []

*Claim 2: the method stops.* Every pivot enters an arc whose reduced cost is negative **in exact integer
arithmetic** and moves a flow > 0 (claim 1). So the objective strictly decreases and no basis comes back. There are
finitely many bases. (No polynomial bound on the number of pivots is claimed.)

*Claim 3: the rounded-back flow is optimal.* A tree flow of the perturbed problem is K f + delta with |delta| <= n
and f the tree flow of the unperturbed problem. It is > 0, so f > -1, and f is an integer, so f >= 0. f is computed as
(flow + n) div K, exactly. The potentials satisfy u_i + v_j <= C_ij everywhere and equality on the tree, which
contains the support of f; complementary slackness gives optimality for the unperturbed integer problem. []

*Claim 4: huge costs.* If the costs need more than 100 bits (for instance beside entries of 1e30 or 1e300 that mean "forbidden"), the
problem is first solved for C' = min(C, cap), cap = 2^(l+99), which i128 holds without rounding (not if there is a cost <= -cap). A plan
optimal for C' that uses no entry above cap is optimal for C: its cost is the same for both, and <Q, C> >= <Q, C'> for every
plan Q. Its duals satisfy u_i + v_j <= C'_ij <= C_ij. If the plan does use such an entry, the wide integers decide. []

*Claim 5: duals of the size of the costs in use.* An optimal basis may hold a "forbidden" cell with flow 0, and then its
duals are huge and lose the ordinary costs when they are rounded to f64. Let P be the optimal plan, used = max |C_ij| over its support,
neg = max(0, -min C), z = min(n, m) (all of this over the lines of positive weight only), and cap > z used + (z - 1) neg. *Then P is optimal for C' = min(C, cap) too, and no
optimal plan for C' uses an entry with C_ij > cap.* Proof: Q - P splits into alternating cycles, each with k <= z cells taken from Q and k from P.
A cycle without an entry above cap costs the same for C and C', so >= 0. A cycle with one costs at least cap - (k - 1) neg - k used > 0. []
So if a dual is larger than 4 cap for cap = the power of 2 above max(2 z (used + neg), least nonzero |C_ij|), the problem is
solved again for C'. For the lines of positive weight every dual that belongs to C' has |u_i| <= cap + used and |v_j| <= cap + 2 used:
i and the first row r each have a partner in the support, u_r = 0, and u_i + v_j <= cap for all pairs. []

f64 arithmetic only proposes entering arcs. The end of the search is a full pass over all arcs in integers, so
optimality does not depend on rounding.

*Consequences.* At most n + m - 1 positive entries (n' + m' - 1 with n', m' the numbers of positive weights).
For equal weights and n = m, f is a multiple of a permutation matrix (tree flows are integer combinations of
the masses, and an entry of mass w fills its row): `permutation` holds it.

**Output `Plan`**: `entries` (i, j, mass) sorted by (i, j), mass > 0, each mass rounded once from its integer;
`u`, `v` each rounded once from its integer; `value` (compensated sum of mass * original cost); `dual_value`;
`dual_violation` = max(0, max(u_i + v_j - C_ij)) and `slack_violation` = max |u_i + v_j - C_ij| over the
support, both recomputed in f64 from the original matrix; `mass`; `pivots`; `exact_data`; `permutation`.
The duals are normalised by u_r = 0 for the first row r of positive weight. For a row of weight 0,
u_i = min_j(C_ij - v_j), for a column of weight 0, v_j = min over the rows of positive weight; so the
certificate covers all rows and columns.
`transport_points` adds `distance`. If the mean cost of its plan is below 1e-280, the powers that decide are lost in f64. Then the largest
distance r that the plan uses is taken out and the problem solved again for the costs min((|x_i-y_j|/r)^p, 1e300), if need be several times
(more than 64: `Overflow`). The best plan costs at most r^p M, and a unit of mass is more than 2^-102 M, so it uses no entry
at 1e300. The plan is then optimal for these costs; `value`, the duals and the violations refer to |x_i-y_j|^p as f64 holds it. So `value` is 0
when these powers are, also if a large mass would bring the product back into the range (points 0 and 1e-165, p = 2, mass 1e100), and a power above the range is `Overflow`.
`wasserstein_1d` has no such limit.

In f64 the duals carry one rounding each, so `dual_violation` and `slack_violation` are of the size
2^-52 (|u| + |v|), not zero; by claim 5, on the lines of positive weight they are at
most 16 min(n, m) (used + neg), or 8 times the least nonzero |C_ij| if that is more, however large the forbidden costs are. `transport_int` has no rounding at all: its certificate is exact.

`transport_int`: sums must be equal and at most 2^63 - 1; |C| <= 2^62. Values and duals are i128.

**Cost.** O(n + m) memory beside the costs, but for the cases in section 1. The start takes O(nm + (n + m) log m) steps. A pivot prices at least one block of about sqrt(nm) arcs and updates the moved subtree.

## 3. One dimension (`line`), cost |x - y|^p, p >= 1

* `wasserstein_1d(x, a, y, b, p)` -> `cost`, `distance`; `None` for weights means equal weights, with the total mass of the other measure (1 if neither has weights). The monotone coupling of
  the sorted points (Peyre-Cuturi Remark 2.30, formula 2.36). O(N log N), N = n + m. The masses are the same integers as
  in section 2, so the breakpoints of the two quantile functions are compared exactly; if no measure has weights, the masses are
  integers with the least common multiple of the lengths as total. (Decimal weights are taken as the f64 numbers they
  are: 0.1 + 0.2 and 0.3 differ, which can give an entry or an atom of mass about 1e-17.)
  Where the powers leave the f64 range, both numbers are computed with the largest gap factored out and the powers of 2 kept apart. So `cost` rounds to infinity or 0
  only when mass * distance^p itself leaves the range; `distance` does not.
  Accuracy, measured and not proved: 8000 random problems with up to 8 points against 50 digits gave `distance` to 3e-16 relatively for p = 1, 1.5, 2, 3, 7.5 at lengths near 1,
  and to 2.1e-14 at lengths near 1e-160 and 1e150 (that largest error is for p = 1.5: the powers t^p and t^(1/p) of numbers with large exponents lose digits).
* `quantile_coupling(x, a, y, b)`: that coupling, as (i, j, mass) with the caller's indices, at most n + m - 1
  entries, in increasing order along the line. It is optimal for every p >= 1.
* `wasserstein1_cdf`: W_1 as the integral of |F - G| (formula 2.37), divided by M. A second way to the same number.
* `distance_by_shares(x, a, y, b, energy)`: W_1 or the energy distance of measures whose weights may have different sums; each counts by its
  shares of its own sum, which are compared by cross multiplication in double-double. So equal measures have distance 0 wherever they lie.
* `energy_distance` -> `squared` = 2E|X-Y| - E|X-X'| - E|Y-Y'| and `distance` = its square root (the convention of
  SciPy). Computed as 2 * integral of (F - G)^2 for the normalised measures. Proof of the identity: |x - y| is the
  integral over t of [x <= t < y] + [y <= t < x]; expectations give 2(F(1-G) + G(1-F)) - 2F(1-F) - 2G(1-G) = 2(F-G)^2. []
* `circular_w1(x, a, y, b, period)`: points on a circle of the given length, cost = arc length. cost = min over
  alpha of the integral of |F - G - alpha|; the minimiser is a weighted median of F - G with the lengths of the arcs
  as weights (Rabin, Delon, Gousseau, formulas 15 and 16). Output `cost`, `distance` = cost/M, `shift` = the lower
  weighted median alpha, in units of mass, with F and G counted from 0.
* `sliced(x, a, y, b, d, directions, p)`: O(k (nd + n log n)). Directions are supplied (k rows, not zero, normalised here);
  `per_direction` = W_p^p of the projections (mass 1), `cost` = their mean, `distance` = cost^(1/p). With finitely many
  directions this is a pseudo-distance: it can vanish for different measures.
* `barycenter_1d(measures, lambda)`: the W_2 barycentre: average of the quantile functions with weights lambda (made
  to sum to 1); at most sum n_s - S + 1 atoms, equal neighbouring positions merged. Exact up to rounding (Remark 9.6
  there). All measures must have the same total mass (section 1), one without weights takes that of the others. O(N log N + N S), N = sum n_s. `objective` = sum lambda_s W_2^2(result, measure s), masses normalised.

## 4. Entropic transport (`sinkhorn`)

    L_e(a,b) = min <P, C> + e sum P_ij (ln P_ij - 1),   P in U(a,b),  e > 0, 0 ln 0 = 0

`sinkhorn(a, b, c, opts)` for a matrix, `sinkhorn_points(x, y, d, p, a, b, opts)` computing the costs as it goes
(memory O(n + m), no plan returned).

**Iteration** (Peyre-Cuturi 4.40, 4.41): f_i = e ln a_i - e ln sum_j exp((g_j - C_ij)/e), and the same for g. The
matrix form also runs the multiplicative iteration on the absorbed kernel exp((f + g - C)/e) (Schmitzer, stabilised
scaling), and goes back to logarithms when a sum vanishes or a factor leaves [1e-43, 1e43]. The stopping
test is always made in logarithms. The kernel leaves out entries below 1e-200, so it is used only for a total mass of 1e-100 or more; below that all
rounds are made in logarithms (a tiny mass would otherwise lose entries that count: at a mass near 1e-199 the rounds would not settle). e-scaling: e starts at
the range of C and is divided by 4 down to the target; `scaling = false` turns it off.

**Stop** when the l1 marginal error is <= max(tol, 2^-50) M, or after `max_iter` iterations over all stages (`iterations` is never larger): then
`converged` is false and everything below still holds for what is returned. `max_iter` counts the rounds of all
values of e; the last one is always done at the e that was asked for. `converged` is exactly this statement about the returned
numbers: `marginal_error` <= max(tol, 2^-50) M. (2^-50 M is what adding up the sums in f64 can leave.)
**Slow cases.** The number of rounds grows as e falls, and it is large when a and b are nearly the same point set
at small e (100000 rounds were not enough for 20 random points against themselves, e = 0.1, tol = 1e-10: check/timing.py slow).

**Rounding** (Altschuler, Weed, Rigollet, Algorithm 2): G = F'' + err_r err_c^T / |err_r|_1. G is in U(a,b) up to
rounding (their Lemma 7).

**Output**: `f`, `g` (minus infinity at weight 0), `marginal_error` (l1, before the rounding), `iterations`, `converged`,
`plan` (G; `None` from `sinkhorn_points`), `cost` = <G, C>, `objective` = <G, C> + e sum G(ln G - 1),
`dual_objective` = <f,a> + <g,b> - e sum P, `lower_bound` = <f~,a> + <g~,b> with f~ = min_j(C - g), g~ = min_i(C - f~).

*What holds, converged or not, up to rounding* (of size 2^-52 (max|C| + e) M, because the potentials have the size of the larger of C and e: for e = 1e200 and costs
near 1, `lower_bound` can be 2e183 above `cost`)*:*
  dual_objective <= L_e(a,b) <= objective (weak duality; G is feasible), and
  lower_bound <= OT(a,b) <= cost (f~ + g~ <= C; G is feasible).
*For the exact optimum P_e of the regularised problem and M = 1:* 0 <= <P_e, C> - OT <= e ln min(n, m). Proof: with the
Shannon entropy h, optimality of P_e against an exact plan P* gives <P_e,C> - OT <= e(h(P_e) - h(P*)); h(P_e) <= h(a) + h(b) and
h(P*) >= max(h(a), h(b)), so the difference is at most min(h(a), h(b)) <= ln min(n, m). [] (n, m count positive weights.)

**Limit of f64.** C/e enters an exponent, so a relative error of about 2^-52 max|C|/e in the entries of P can't be
avoided; a `tol` below that is not reached and shows as `converged = false`. For extreme e (1e-50 max|C|, say) f + g - C can be off by so many e that
the sums of P leave the range: then the answer is `Overflow`. e below 1e-290 max|C| is refused.

**Divergence** `sinkhorn_divergence(a, b, c_ab, c_aa, c_bb, opts)` and `sinkhorn_divergence_points(...)`:
S = L_e(a,b) - (L_e(a,a) + L_e(b,b))/2 from the dual objectives. With e KL(P | a b^T) in place of the entropy each term
changes by e(sum a ln a + sum b ln b - M), which cancels in S when the masses are equal: S is the divergence of
Feydy et al. (3). So b is first rescaled to the mass of a (within the 1e-9 of section 1), for all three terms. The two self terms use the symmetric update f <- (f + step(f))/2 (their formula 25), so c_aa and c_bb must be
exactly symmetric (`BadParameter` otherwise). Equal inputs give exactly 0. Output `value` and the three terms `ab`, `aa`,
`bb`, `converged`. The sign S >= 0 is their Theorem 1, for costs
whose kernel exp(-C/e) is positive definite (|x-y| and |x-y|^2 are such); for other costs S may be negative.

**Unbalanced** `sinkhorn_unbalanced(a, b, c, tau1, tau2, opts)`:

    min over P >= 0 of <P,C> + e sum P(ln P - 1) + tau1 KL(P1 | a) + tau2 KL(P^T 1 | b),  KL(p|q) = sum p ln(p/q) - p + q

f = tau1/(tau1+e) (e ln a - e ln sum_j exp((g_j - C_ij)/e)), and the same for g (Peyre-Cuturi 10.9). The map is a
contraction in the sup norm with factor k = tau1 tau2/((tau1+e)(tau2+e)) < 1 per round, because the soft minimum is
1-Lipschitz; so in exact arithmetic it converges for all data. **Stop** when (k |g_new - g_old|_sup + r)/(1-k) <= tol e, where r allows for the rounding of one round:
r = 2^-52 (4 (|f|/k1 + |g|/k2) + e (4 (max |ln a| + max |ln b|) + 2 (n + m) + 20)), k1 = tau1/(tau1+e), k2 = tau2/(tau2+e), sup norms, positive weights. If one computed round is off by at most r, then
|g - g*|_sup <= tol e (Banach); f comes from g_old, so |f - f*|_sup <= tol e (1 + e/tau2). r counts the roundings to first order with library exp and ln good to one unit in the last place;
that is an estimate, not a proof for every library. `converged` = true means exactly this test. Otherwise the rounds end after `max_iter`, or when a round leaves g
as it is (`converged` = false in both cases). **Large tau/e**: 1-k is about e/tau1 + e/tau2 and |g| can grow with tau, so for large tau/e no number of
rounds reaches the test: the cell a = 1, b = 2, C = 0 with e = 1, tau1 = tau2 = tau and tol = 1e-9 does at tau = 1000, not at 10^4, where g is off by 1.9e-9
(it depends on the data: a = b = 1, C = 1 still does at 10^4). Then `f` and `g` can be far off, by the same
amount with opposite signs, while the plan depends on f + g only. For a nearly balanced problem use `sinkhorn`. Output `plan` (not rounded: there is no constraint),
`f`, `g`, `transport_cost` = <P,C>, `objective` (all terms), `dual_objective`
= -tau1 sum a(e^(-f/tau1) - 1) - tau2 sum b(e^(-g/tau2) - 1) - e sum P, `mass` = sum P, `iterations`, `converged`.
KL is evaluated by the series of (1+x) ln(1+x) - x where p and q are within 10 %, because its three terms cancel there and a large tau would show it.
Up to rounding, dual_objective <= minimum <= objective. The masses of a and b may differ. No e-scaling here.

## 5. Gaussians (`gauss`)

* `gaussian_w2(m1, S1, m2, S2)` -> `mean_part` = |m1-m2|^2, `bures_squared`, `squared` (their sum), `distance`.
  tr(S1 + S2 - 2 (S1^(1/2) S2 S1^(1/2))^(1/2)) = min over orthogonal U of |S1^(1/2) - S2^(1/2) U|_F^2, attained at the polar
  factor of S2^(1/2) S1^(1/2) (Bhatia, Jain, Lim, Theorem 1). We evaluate the right-hand side: it is a sum of
  squares, while the trace formula loses all digits by cancellation when S1 and S2 are close.
* The covariances are scaled by a common power of 2 first: to size 1 for the distance; for the barycentre such that sum lambda_j |S_j|^(1/2), the size of
  the root of the answer, is about 1.
* Symmetry is checked to 1e-12 max|S|. Eigenvalues below -1e-12 max are refused (`NotPsd`); those within
  d 2^-52 max of zero or below count as 0: diag(1e10, 1e-6) and diag(1e10, 4e-6) have distance 0 here, not 1e-3. The distance is only Hoelder-1/2 at singular matrices, so there a change of S
  in its last digit can move `distance` by about 1e-8 |S|^(1/2). Equal covariances give exactly 0.
* `gaussian_barycenter(means, covs, lambda, tol, max_iter)`: mean = weighted mean; S <- S^(-1/2) (sum lambda_j (S^(1/2) S_j
  S^(1/2))^(1/2))^2 S^(-1/2) (Alvarez-Esteban et al., Theorem 4.2, converging from every positive definite start when one
  S_j is positive definite), start = (sum lambda_j S_j^(1/2))^2, which is already the answer if the S_j commute.
  *It is computed without that inverse and without the inner root.* With R_j = S_j^(1/2), any F with S = F F^T, and U_j the orthogonal polar factor of R_j F, the next S is X X^T for
  X = sum lambda_j R_j U_j, so F <- X. Proof: let H = S^(1/2), F = H O with O orthogonal, T_j = (H S_j H)^(1/2). As (R_j H)^T (R_j H) = T_j^2, R_j H = V_j T_j with V_j orthogonal, and
  R_j F = (V_j O)(O^T T_j O), so U_j = V_j O. T_j is symmetric: T_j = H R_j V_j, so H^(-1) T_j O = R_j U_j, and X = H^(-1) (sum lambda_j T_j) O. [] In the same way F^T (F - X) = O^T (S - sum lambda_j T_j) O
  and F^T F = O^T S O, which gives the residual. This matters for nearly singular covariances: the eigenvalues of S^(1/2) S_j S^(1/2) are products, and a ratio of 1e-8 in the
  data is 1e-16 there. Output `mean`, `cov`, `iterations`,
  `residual` = |S - sum lambda_j (S^(1/2) S_j S^(1/2))^(1/2)|_F / |S|_F, `converged` (residual <= tol),
  `objective` = sum lambda_j W_2^2. The residual is relative to the *largest* eigenvalue: an eigenvalue mu of S much smaller than |S| can still be off by a multiple of residual |S| / mu, relatively
  (standard deviations 1 and 1e-3, first rounds of one example: residual 8.5e-10, det S off by 2.3e-3). If small eigenvalues matter, choose tol far below mu/|S|, or 0 with a `max_iter`.
  Measured, not proved: after up to 1000 rounds, with ratios of eigenvalues down to 1e-14, the least eigenvalue was right to 2^-52 |S| in 120 problems (check/check.py flat).
  In those problems all covariances are flat to a similar degree. Otherwise the condition of the problem decides: with one flat covariance (eigenvalues 1 and 4e-9) beside
  diag(1, 1/2) the least eigenvalue is off by about 200 units of 2^-52 |S|, that is 4e-14 |S|, while a change of one entry of the data in its last digit moves the exact answer by more than that.

## 6. Barycentres of discrete measures (`bary`)

* `barycenter_fixed(costs, measures, lambda, opts)`: min over a of sum lambda_s L_e(a, b_s) on a fixed support of n points,
  C_s of size n x m_s, by iterative Bregman projections (Benamou et al. section 3.2; Peyre-Cuturi 9.18 to 9.20) in
  logarithms with e-scaling. Output `weights` (rescaled to the common mass), `marginal_error` = sum_s lambda_s
  |P_s 1 - a|_1 before the rescaling, `dual_objective` = sum lambda_s(<g_s, b_s> - e sum P_s), a lower bound for the
  minimum because sum lambda_s f_s = 0 (Prop. 9.1 there), `iterations`, `converged` (marginal_error <= tol M).
  **This barycentre is blurred.** With a single measure b it is K(b / K^T 1), K = exp(-C/e), and not b.
* `barycenter_free(x0, a, measures, lambda, d, tol, max_iter)`: k points with given weights a, cost |x-y|^2. In turn: exact
  plans P_s (section 2, with the care of `transport_points` for squares that leave the range), then x_i = sum_s lambda_s sum_j P_s,ij y_s,j / a_i (Cuturi-Doucet, formula 8). The
  objective sum lambda_s W_2^2 never goes up in exact arithmetic: each half step minimises over one block. The result
  is a **local** answer that depends on x0. The measures must have the mass of a (section 1). A point of weight 0 stays where it is. Stop when the objective falls by <= tol times itself. Output `points`, `objective`
  (of the returned points, with new exact plans), `iterations`, `converged`.

## 7. Partial transport and Gromov-Wasserstein (`partial`, `gromov`)

* `partial_transport(a, b, c, s)`: min <P,C>, P1 <= a, P^T1 <= b, sum P = s, 0 <= s <= min(sum a, sum b); sums may differ. A dummy
  row of mass sum b' - s and a dummy column of mass sum a' - s, cost 0 to them, cost A between them (Chapel, Alaya, Gasso,
  Prop. 1, with xi = 0). Here a' = min(a, 2s), b' = min(b, 2s): no line carries more than s, so nothing changes, and a
  cut line is never used up, so its dual is 0. s may exceed the smaller sum by 1e-9 of it (then it is lowered). *Our condition on A:* A > max(0, -min C). Proof: a plan that puts t > 0 on the dummy pair carries
  real mass s + t; lowering real entries by t in total and moving that mass to the dummies changes the cost by at
  most t max(0, -min C) - tA < 0, so it was not optimal. [] We take A = -2 min C if min C < 0, else the least positive cost (1 if there is none), over the lines of positive weight, so large costs that mean "forbidden" do no harm.
  A line of weight 0 gets the largest dual <= 0 that the costs allow, first the rows, then the columns.
  The weights are put on the grid of section 2; the gap between `value` and `dual_value` shows what that and f64 cost.
  Output `entries`, `value`, `mass` = s, and the certificate `alpha` <= 0, `beta` <= 0, `lambda` with
  alpha_i + beta_j + lambda <= C_ij and `dual_value` = <a,alpha> + <b,beta> + s lambda = value.
* `gromov_wasserstein(c1, c2, a, b, start, tol, max_iter)`: E(T) = sum |C1_ik - C2_jl|^2 T_ij T_kl over T in U(a,b)
  (**no factor 1/2**; Peyre-Cuturi-Solomon have one), by conditional gradient with exact plans and exact line
  search (Vayer et al., Algorithms 1 and 2), C1, C2 any finite square matrices. Start: a b^T/M, or the caller's coupling.
  Output `plan`, `value` = E(T), `distance` = sqrt(value)/M, `gap` = <grad E(T), T - T'>, T' the minimiser of the linear
  problem at T, `iterations`, `converged` (gap <= tol * scale, scale = sum |C1_ik|^2 a_i a_k + sum |C2_jl|^2 b_j b_l).
  The iteration goes on while the step to T' lowers E by more than tol * scale, also when gap = 0: so it often leaves
  the saddle a b^T of two symmetric spaces, but not always: the step to T' may gain nothing where another step would. (The 8 corners of a cube, numbered in binary, with their graph distance against the same cube with
  its corners in the order 5 6 2 1 0 3 7 4 stay at a b^T: value 1.5, gap 0, `converged`, although the spaces are isometric.) It can end slowly: on some small random problems 2000 rounds did not reach tol = 1e-10; then `converged` is false and `gap`
  says how much is left.
  Lines of weight 0 are left out and get zeros in the plan, also if `start` had up to 1e-9 M there.
  **A stationary point, not the global minimum**: the problem is not convex. gap = 0 says exactly that no direction
  inside U(a,b) decreases E to first order. Other starts can give better points. The work is done for mass 1 and for costs scaled by a power of 2 to size 1. E is summed directly over the support
  when that has at most 2^13 entries, so an isometry gives exactly 0, and small differences beside huge costs that match are not lost; else it comes from the expansion, with
  an error of rounding size relative to scale. `converged` is relative to scale in any case: huge costs with mass make it a weak statement about the small ones.

## 8. What is not claimed

No speed bound for the simplex, no error bound in f64 for the entropic sums beyond the reported errors, no global
optimality for `barycenter_free` and `gromov_wasserstein`, no rate for `gaussian_barycenter`. The pivots of `transport` can be many
on built examples (network simplex); the cancel hook is the way out.
