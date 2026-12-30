# nu.opt-evolutionary: CMA-ES, particle swarm, genetic algorithm, simulated annealing

Minimisation of a black-box `f` over a box, evaluated in whole generations. Nothing here claims a
global optimum. The kernels are in `engine/algos-evolution/src/evolutionary.rs`, their
Python side is `lib/_packs/evolution_evolutionary.py`.

## 1. Common contract

- **Objective.** `f(points, values)`: `points` holds `values.len()` rows of `n` numbers; the caller fills
  `values` (pre-filled with NaN). The caller may use threads inside; the pack itself is single threaded and
  sees only the values, so a run cannot depend on the number of threads if `f` itself does not.
- **Points.** Every point given to `f` is finite and inside the bounds (all four methods, both bound
  modes of CMA-ES, polish included). Marked integer coordinates (GA) are integers.
- **Non-finite values** (NaN, +inf, -inf) rank last. Equal ranks keep the order of the sample index.
  If no finite value was ever seen, the result has `f = +inf` and `x` = the first point evaluated (GA: the best in the order of section 5).
- **Result** (`Solution`): `x`, `f`, `violation` (GA, else 0), `evals`, `constraint_evals`, `generations`,
  `stops` (see below), `runs` (CMA-ES restarts; the evaluation of the start belongs to no run, so the `evals` of the runs add up to one less than `evals` without polish), `table`, `table_truncated`, `mean` (CMA-ES:
  the final mean mapped into the box; else empty), `polish` (name, evals, value before; `polish.evals` counts the points tried: with constraints `f` is called only at the feasible ones, so it can be larger than the part of `evals` that belongs to the polish, and than `evals` itself). `f` is a value the objective returned at
  exactly `x`, and it is the smallest finite one of the whole run. With a start point, the start is in the
  first evaluated batch, so the result is never worse than it (GA: in the order of section 5). Only a run that is cancelled, or whose draws run out, before that
  batch evaluates nothing (`evals = 0`, `f = +inf`, `x` = the start or the lower bounds).
- **Stops.** All reasons that hold after the last generation, in the order: rules of the method (table of section 3), Target, Stall, MaxEvals, MaxGenerations, Cancelled (annealing: a reason found while its acceptance or re-annealing runs comes first).
  CMA-ES with restarts: those of the last run, and `MaxRestarts`, `PopulationLimit`, `DrawsExhausted` or `NumericalFailure` if that is why no further run was started. A reason that ends a run inside a generation
  (Cancelled, DrawsExhausted, NumericalFailure) may stand without others that hold too. The polish does not report why it ended, except for `Cancelled`.
- **Cancel.** `cancel()` is asked at least once per generation; inside a generation after about every 2^20 random draws or products (the first population, informants, tournaments, breeding, sampling, sorting, the update of C),
  once per column / QL sweep of an eigen-decomposition (more often above n = 1024), before every re-annealing and every step of the polish, and between two of their blocks. The first `true` ends the call, though `cancel` may be asked once more after it: nothing more is evaluated, no polish is started
  (`polish` = `None`), a running polish stops, and the best point so far is returned with the stop `Cancelled`. One call of `f` is never interrupted. If the update of a CMA-ES generation is
  cancelled, that generation is counted and has its table row, but sigma and `mean` are those before the update.
- **Budget.** `evals <= max_evals` always (polish has its own budget, and adds to `evals`). A generation that would exceed it is not started (for the GA: could exceed it).
  PSO and GA refuse a `max_evals` below one population (`BadOption`); without `max_evals` they have only the generation limit.
- **Errors** (values, before anything is evaluated): `Empty` (n = 0), `TooLarge`, `BadBounds(i)` (NaN, lower > upper,
  2(u-l) not finite, an infinite bound where a finite one is needed, no integer inside), `StartOutside(i)`,
  `NonFinite(what)`, `BadLength(what)`, `BadOption(what)`; `Cancelled` comes only from `Cma::tell`. A NaN tolerance is refused; a negative one is accepted and switches its rule off (`tol` of Stall, `tol_fun`, `tol_x`).
- **Sizes.** Only memory and the address space bound n, the population, the swarm, the chains, the full matrix, the table and the tournaments: `TooLarge` (`sym_eig`: `BadSize`) says
  that one array would pass 2^63 bytes (2^31 with 32-bit addresses). Integer coordinates have |bound| <= 2^53, up to which every integer is a double. A `stall` that the run cannot reach keeps no history; the largest `usize` stands for no limit and keeps none either.
  The trial points of a polish step and of a re-annealing are given to `f` in blocks of at most max(1, floor(2^22/n)) rows, so they need no n x n array; the best of all blocks counts.
- **Units.** Lengths of any size the errors above allow are used without overflow: with finite bounds, a box, start and `sigma0` (and `tol_x`, `scale`, if given) times 2^k give the same run for `f(x/2^k)`, bit for bit, as long as no length that matters falls below the normal range
  of f64 (tested for k = -900 and for sides up to 1.97 2^1022; CMA-ES for k = -900 and 1000, since a sample beyond the range of f64 is a NumericalFailure). Values of `f` have no such care: where a difference of two finite values overflows it counts as infinite
  (annealing: never accepted, and left out of the automatic temperature; CMA-ES: an interquartile range can be infinite, and if the median delta is, the penalty weights start at their cap).
- **Table rows**: `run` (from 0; the restarts of CMA-ES count up, the other methods have only 0)`, generation, evals, best` (best f so far), `gen_best, gen_median` (over the raw values of the
  generation, non-finite counted as +inf; median of an even count = mean of the middle two), `spread, aux`:
  CMA-ES sigma and the axis ratio sqrt(lmax/lmin); PSO the mean of |v_d|/(u_d-l_d) over all particles and coordinates with u>l,
  and the neighbourhood size; GA the mean over coordinates with u>l of (max-min)/(u-l) in the population, and the number of feasible
  members (permutations: 0, and the number of finite values); SA the acceptance temperature and the largest step temperature (chain 0). The first swarm or population is generation 1, so `max_generations = 1` evaluates only it; the generations of CMA-ES are counted on over restarts.
  `gen_best` and `gen_median` of the GA include the elites. The neighbourhood size is the one the next iteration uses. An SA row is written before the re-annealing of its generation, so its `evals` leaves those evaluations out (they are in the next row and in the result). At most `table_rows` rows are kept
  (the first ones); `table_truncated` says if some are missing.

## 2. Random numbers

`Draws::Seed(s)`: xoshiro256++ (Blackman, Vigna), state filled by four SplitMix64 outputs from `s`.
Uniform: top 53 bits times 2^-53, in [0,1). Normal: polar rejection (Thomas et al., Algorithm 3): x = 2U-1, y = 2U-1 until
0 < d = x^2+y^2 < 1, then x*sqrt(-2 ln d / d) is returned and y*sqrt(..) is kept for the next request. Index below k: floor(k U), at most k-1
(bias below k 2^-53). `Draws::Supplied { uniforms, normals }`: two lists, used from the front; uniforms must be in [0,1), normals finite;
when one runs out while points are being made, those points are not evaluated and the run ends with `DrawsExhausted`. Annealing draws its acceptance uniforms after the evaluation (section 6): if they run out, the generation is evaluated and counted.
`ln` and powers come from the engine's own `sagebrush-glibm` (exp(x) is computed as pow(e, x)); everything else is + - * / sqrt, so the result bits do not depend
on the platform's math library.

## 3. CMA-ES (Hansen's tutorial, Fig. 6 and Table 1, numbers in brackets are its equations)

lambda = 4 + floor(3 ln n) (48), mu = floor(lambda/2), w'_i = ln((lambda+1)/2) - ln i (49), weights (50)-(53), c_m = 1, c_sigma, d_sigma (55), c_c (56), c_1 (57), c_mu (58),
chi_n = sqrt n (1 - 1/(4n) + 1/(21 n^2)). With `active = false` the negative weights are 0.

Per generation g = 1, 2, ...: z_k ~ N(0,I) (n normals for k = 1, then k = 2, ...), y_k = C^(1/2) z_k, x_k = m + sigma y_k; rank; (41)-(47),
h_sigma with exponent 2g. C is computed on one triangle and mirrored.

**Difference from the tutorial**: y = B D B^T z (symmetric root) and not B D z (39). Both have the law N(0, C). The symmetric root does not depend on the signs and the order of the
eigenvectors, so the path is a function of the draws alone, and without bounds it is rotation-equivariant: for orthogonal Q the
run on f(Q^T x) from Qm with draws Qz is Q times the run on f (in exact arithmetic: C -> QCQ^T gives C^(1/2) -> Q C^(1/2) Q^T).
Also C^(-1/2) y_k = z_k.

**Eigen-decomposition** at the start of a generation if at least max(1, floor(1/(10 n (c_1+c_mu)))) generations passed since the last. Householder tridiagonalisation, then implicit QL.

**Diagonal variant** (`diagonal`: default n > 200): only the diagonal of C is kept; c_1 and c_mu are multiplied by (n+3/2)/3 (Ros 2009; c_mu capped at 1-c_1), weights computed
from the new rates. O(n) time per sample and memory O(lambda n).

**Start**: `x0`, `sigma0`, optional `scales` s: C_0 = diag(s_i^2). Defaults: active, penalty mode, no restarts.

**Bounds.** *Reflect*: f is evaluated at the reflected point: both bounds finite: the even 2(u-l)-periodic folding (one mirror at the nearer bound if x is at most u-l outside); one bound: mirror; the update uses the unreflected x. With `sigma0` large for the box a run can lose its step size: sigma drifts upwards and the run ends by Stagnation or another rule far from the optimum (measured in the records of the pack, not analysed). "Large" counts per coordinate: one side much thinner than `sigma0` is enough. `scales` in proportion to the sides helps on some functions and harms on others; the penalty mode missed none of these cases.
*Penalty* (Hansen et al. 2009 as given by Bouzarkouna et al., eq. 6-8 with one coordinate per constraint): f is evaluated at the clipped point; ranking uses f + (1/n) sum_j gamma_j (clip_j - x_j)^2/xi_j,
xi_j = exp(0.9 (ln C_jj - mean ln C_ii)). In each generation after the raw values are known: append their interquartile range (finite values only, at least 2; linear interpolation at
(N-1)q) to a list of the last max(1, ceil((20+3n)/lambda)); delta = median of the list. If g >= 2, no weights are set, m is outside and delta > 0: all gamma_j = 2 delta/(sigma^2 mean C_ii). Then, if set (also just now), for each j
with dist_j > sigma sqrt(C_jj) max(1, sqrt(n)/mu_eff): gamma_j *= 1.1^max(1, mu_eff/(10n)), at most 1e300. The set value too is at most 1e300. m, sigma, C are those the generation was sampled from.
The cap 1e300 is for gamma_j s^2, where s is the largest power of two <= sigma (at least 2^-1022) when the weights are set: lengths are squared in units of s, so no square over- or underflows.

**Stopping rules** (B.3 of the tutorial), checked after each generation, all that hold are reported:
| name | rule |
|---|---|
| TolFun | range of the best ranking values of the last H = 10+ceil(30n/lambda) generations and all values of the last one < `tol_fun` (1e-12) |
| TolX | sigma sqrt(C_ii) < `tol_x` and sigma abs(p_c,i) < `tol_x` for all i (default 1e-12 sigma0) |
| TolXUp | sigma sqrt(lmax) > 1e4 times its value at the start |
| NoEffectAxis | m + 0.1 sigma d_i b_i = m, i = g mod n + 1, eigenvalues ascending (diagonal variant: axis i) |
| NoEffectCoord | m_i + 0.2 sigma sqrt(C_ii) = m_i for some i |
| ConditionCov | lmax/lmin > 1e14 (or lmin <= 0) |
| EqualFunValues | the range of the best values of the last H generations is 0 (non-finite values count as +inf, and a range of equal values is 0: an f that is never finite ends with TolFun and EqualFunValues) |
| Stagnation | L = clamp(ceil(0.2 g), ceil(120+30n/lambda), 20000) generations exist, and for both best and median values the median of the last floor(0.3L) is not smaller than that of the first floor(0.3L) of these L |

lmax, lmin and b_i are those of the last decomposition. Also: Target (best <= `target`; if the start meets it, only the start is evaluated: no generation, an empty table), MaxEvals (another generation of this population would exceed `max_evals`, default 10^4 n), MaxGenerations, Cancelled, DrawsExhausted, PopulationLimit (a restart would pass the address space), MaxRestarts,
NumericalFailure (mean, sigma, a variance C_ii or a sample is not finite, or sigma = 0, or QL did not converge).

**Restarts** when a run stops by a rule of the table or NumericalFailure, and neither Target, MaxGenerations nor Cancelled holds (MaxEvals is looked at again with the new population: if it does not fit, the last run has no evaluations and the stop MaxEvals): `Ipop { max_restarts }`: lambda doubles each time. `Bipop { max_restarts }`: large regime
lambda = 2^i lambda_0 (i = number of large restarts so far, this one included), sigma0; small regime lambda = floor(lambda_0 (lambda_large/(2 lambda_0))^(U1^2)), sigma = sigma0 10^(-2 U2)
(U1 drawn first); next is the regime that has used fewer evaluations, large on ties; the first run counts for neither. A restart starts at a uniform point of the box if all
bounds are finite (n uniforms, drawn after U1, U2), else at x0 again. `max_evals` and the target are for the whole call. A run that ends without any evaluation ends the call.

`Cma` (ask/tell) gives the bare iteration with `mean, sigma, cov, p_sigma, p_c`. Its parameters can only be read after `Cma::new`, which refuses (`BadLength("weights")` for sizes that do not fit, else `BadOption` with the name) all but:
0 < c_sigma <= 1; 0 < d_sigma < inf; 0 < c_c <= 1; 0 <= c_1 <= 1; 0 <= c_mu <= 1-c_1; the first mu weights > 0 with sum 1; the others finite, <= 0, and n c_mu sum abs(w_i) over them <= 1-c_1-c_mu (the limit (53));
mu_eff = 1/sum w_i^2 over i <= mu; chi_n within 1 % of the formula above; 1 <= eig_gap <= max(1, floor(1/(10 n (c_1+c_mu)))). The equalities and the limit have a slack of 1e-9. The order of the weights is not checked. Whoever changes a rate has to change what follows from it.
 A cancelled `tell` changes nothing and can be repeated.
`sym_eig` refuses (`NotFinite`) entries that are not finite and eigenvalues beyond the range of f64.

## 4. Particle swarm (finite bounds)

v <- w v + c1 u1 (p-x) + c2 u2 (g-x), x <- x+v, defaults w = 0.7298, c1 = c2 = 1.49618; `constriction(phi)` = 2/|2-phi-sqrt(phi^2-4phi)|, phi > 4. A coordinate that
leaves [l,u] is set to the bound and its velocity to 0. Swarm 40. Start: per particle x = l+U(u-l) for all d (particle 0 = x0 without draws if given), then v = (l-x)+U(u-l) for all d (SPSO 2011, 3.4).
Iteration (synchronous): per particle first the informants, then u1, u2 for each d. g = the best personal best among informants and itself (ties: lowest index).
Topologies: `Global`; `Ring` {i-1, i, i+1}; `Adaptive` (default): N indices drawn below S with replacement; N = N0 = min(S, max(2, floor(S/4))) at the start and after an iteration that improved the best value, else min(N+N0, S).
Personal bests change only by strict improvement. `w`, `c1`, `c2` at most 1000 in size. Stops: Stall (best improved by <= `tol` max(1,|best|) over `stall` = 20 iterations, tol 1e-6; this needs a finite best at both ends), MaxGenerations (200 n), Target, MaxEvals.

## 5. Genetic algorithm (finite bounds)

Constraints: optional `g(points, violations)`; > 0 is infeasible, <= 0 feasible. `f` is called only at feasible points. **Order** (Deb): feasible with finite f by f; then infeasible by violation; then feasible with non-finite f and points with
non-finite violation. Ties by index (elites first). An infeasible result has `violation > 0` and `f = +inf`.

Population default min(200, max(50, 10n)); member 0 = x0 if given. Start: x = l+U(u-l), integers lo+floor(U (hi-lo+1)). Per generation: the E best (default ceil(0.05 P), 1 <= E < P; `elite = 0` is refused) survive with their values; P-E children, made in pairs (the last may lose its second).
*Selection* of all parents (2 ceil((P-E)/2)) first: `Tournament(k)` (default, k = 2; at least 1): k positions of the ranked population (0 = best) with replacement, the smallest wins; `StochasticUniform`: expectation 1/sqrt(rank), one uniform U, pointers (j+U)/N of the total, then a Fisher-Yates shuffle (i = N-1..1, swap with index below i+1).
*Crossover* of a pair if U < `crossover_fraction` (0.8), else copies: (default `Sbx(15)`) `Scattered`: per coordinate U < 1/2 keeps, else swaps; `Blend(alpha)`: per coordinate two values uniform in [min-alpha d, max+alpha d], clipped;
`Sbx(eta)`: per coordinate if U < 1/2 the bounded SBX of Deb and Agrawal (eq. 11, one more U), each child on the side of its parent.
*Mutation* per child and coordinate if U < `mutation_probability` (default 1/n): `Polynomial(eta)` (their eq. 12; default, eta = 20) or `Power(p)`; integers always power mutation, exponent `integer_power` (4). Power mutation: s = U^p, r = U,
x - s(x-l) if (x-l)/(u-l) < r, else x + s(u-x); from x = l always x + s(u-l), from x = u always x - s(u-l) (both uniforms are drawn there too). `Polynomial` at a bound: with d = its draw, the length (u-l)(1 - min(2d, 2-2d)^(1/(eta+1))), inwards. Ranges: eta in [0, 1000], alpha in [0, 10], p and `integer_power` in (0, 1000].
An integer coordinate that is not an integer then becomes floor or floor+1 (U < 1/2: floor); this is done, with its own uniform, right after the mutation of this coordinate and before the draws of the next one.
The public functions `sbx`, `blend`, `polynomial_mutation`, `power_mutation` and `reflect` are meant for boxes as in section 1 (2(u-l) finite), and all but `reflect` for values inside; nothing is promised otherwise except that they do not panic.
*Draws at a coordinate with l = u*: its value stays, but the start and the crossover use the uniforms they would use for l < u (`Scattered` one, `Blend` two, `Sbx` the decision and, if U < 1/2, one more; the same when the parents are equal). Only the mutation stops after its decision U: no further draws there. The second child of the last pair, if it is lost, is not mutated and uses no draws. The other methods treat a coordinate with l = u as any other when they draw.
**Difference 1**: in both sources the step at a bound is 0, so a coordinate there never leaves it by mutation. For an integer in [0,1] that is every value, and `Blend` clips real coordinates to the bounds. With the rule above a 0/1 variable that is mutated flips with probability 1/2 (one that the crossover made a fraction gets a random bit anyway), up to rounding (truncation decides);
a mutated integer inside its range moves by at least 1 with probability about 1/2 too, unless the step is lost in rounding (large `integer_power`, or values near 2^53). A real coordinate very near a bound, but not on it, still makes small steps mostly.
`Sbx` contracts a pair at a coordinate where the two differ and one lies on a bound: the room is 0, so beta = 1 in eq. (11), which is the largest spread and not the spread itself; the spread is U^(1/(eta+1)) < 1 (up to rounding), and both children lie strictly between the parents.
For 0/1 variables the truncation then makes each child's bit a fair coin. So where the parents differ, a crossed pair gets, with probability 1/2 (the decision U < 1/2 of the coordinate), a random bit in each child, also with `mutation_probability` 0; where they agree, nothing changes. `Scattered` only swaps the two bits. Both are measured in the records of the pack.
**Difference 2**: the source of the power mutation prints t = (x-l)/(u-x); with that, every x above the middle moves up only. With (x-l)/(u-l) the mean of the step is s(-(1-t)(x-l) + t(u-x)) = 0 for l < x < u; on a bound it is not 0, since every step goes inwards.
Proved (exact arithmetic; clipping covers rounding): SBX children and both mutations stay in [l,u].
Stops: Stall (50 generations, rule of section 4 on feasible best), MaxGenerations (100 n), Target, MaxEvals.

**Permutations** (`ga_permutation`): members are permutations of 0..n-1; order crossover (two indices below n, sorted, the region kept, the rest filled after the region cyclically in the other parent's order, read from the front),
mutation `Swap` or `Inversion` (default) of two indices with probability `mutation_probability` per child (default 0.2). Start: member 0 = the identity or the given start, others Fisher-Yates.

## 6. Simulated annealing

`chains` chains (default 1), one generation = one candidate each. Steps in units of `scale` (default (u-l)/2, or max(1,|x0|) if a bound is infinite). Index k starts at 1. T(k) = T0/k (`Fast`, default) or T0 ln 2/ln(k+1) (`Boltzmann`).
Candidate: Fast: x + scale T_i z_i/|z_0| (z_0 drawn first): for equal T_i this is Ingber's D-dimensional Cauchy (15); Boltzmann: x + scale sqrt(T_i) z_i; reflected into the box. A coordinate whose step is beyond the range of f64 stays where it is (sides longer than 1e300 are computed in smaller units, so there this needs a step 1e100 times the side or more). Step temperature T0 = `step_temperature` (1).
Acceptance: Metropolis, delta <= 0 or U < exp(-delta/T_a) (U is always drawn, after all candidates of the generation are evaluated); a non-finite value is accepted only from a non-finite one.
T_a0 = `temperature`, or automatically from 20 candidates around x0: median of the increases (finite, positive) / ln(1/0.8), at most the largest f64, and 1 if there is none. Own choice: not their mean, because a Cauchy step has none, and one long step among the 20 would set a temperature that the whole run cannot cool. The start and these 20 points are evaluated before the first generation and have no table row; with `max_evals` below 21 only the start is evaluated, and the stop is MaxEvals. Every chain starts from the best of these points, x0 if none is better. Own choice: a chain from x0 can improve for long and still be above a lucky one of the 20, and Stall, which looks at the best value of all, would end it on its way down. A start that meets `target` is the only evaluation (stop Target, no generation).
Re-annealing after `reanneal` (100, 0 = never) accepted moves of a chain: s_i = scale_i |f(b+h e_i)-f(b)|/h at the chain's best b, h = 1e-6 scale_i (negative at the upper bound), n evaluations, which belong to the generation; if they do not fit into `max_evals` the run ends;
T_i <- min(T0, T_i s_max/s_i) (T0 if s_i is 0 or not finite; nothing if s_max = 0); the indices k_i follow from the inverse schedule.
Then a chain whose f is above its best value f_b goes back to b, and its acceptance temperature, too high for the region if it exceeds that height, is lowered to it: T_a0 <- T_a0 min(1, (f - f_b)/T_a(k)), the index k unchanged. Ingber (2.2.1) lowers it at the same moments and for the same reason, but to the least of |f|, |f_b| and the last minimum, and resets the index. Own choice, because f - f_b does not change when a constant is added to f, and the kept index keeps the rate of cooling; going back to b, because the s_i and so the new T_i are those at b.
Stops: Stall (best over 500 n generations; it compares generations only, the start and the 20 trial points are not counted as one). Own choice: it ends the run only if every chain has f - f_b <= `tol` max(1,|f_b|). A hot chain far above its best point improves nothing either, but has not settled. Each chain that has not goes back to b with T_a0 <- T_a0 min(1/2, (f - f_b)/T_a(k)), and the 500 n generations are counted anew. This halving ends: once T_a is far below `tol`, a chain cannot climb by more. Other stops: MaxEvals (3000 n), Target, MaxGenerations.

## 7. Polish

`Polish { step, tol, max_evals }`, name "compass search" (Kolda, Lewis, Torczon 2003, Alg. 3.1): the at most 2n points x +- step_i e_i clipped to the box are one batch (points equal to x, and integer moves of a length that already failed at x, are left out; two lengths that the bounds clip to the same points are both tried); move to the best if strictly better, else halve; stop below `tol`, when `max_evals` (of the polish) would be exceeded, or when no step moves x any more (integers: moves by 1 failed; reals: the step is lost in rounding). Defaults: off; step 0.01, tol 1e-9, 100000 evaluations.
step_i = step (u-l), or, if a bound is infinite, step max(1,|x_i|) with the x at the start of the polish (it does not follow x). Integer coordinates move by max(1, round(step_i)). Uses the GA's order with constraints. It never returns a worse point.

## 8. What is proved and what is not

By construction and tested, not proved: the contract of section 1. Proved: weights sum to 1 over i <= mu; the path (m, sigma, C) depends on f only through the ranking (reflect mode, or penalty mode while every sample is inside), so strictly increasing transforms of f that keep distinct values distinct change
only the stopping rules that read values. C symmetric (by construction, bit for bit). C positive definite in exact arithmetic when the decomposition is done every
generation and c_1+c_mu < 1: z_k = C^(-1/2) y_k, so y_k y_k^T <= |z_k|^2 C, and by (52) the negative weights take away at most (1-c_1-c_mu) C. The old C is kept with the factor 1-c_1-c_mu sum w,
which is larger: with negative weights sum w < 1. (With `active = false` nothing is taken away, and the factor 1-c_1-c_mu is positive.) With a lazy decomposition (gap > 1) this argument fails; the next decomposition reports a loss as ConditionCov.
The formulas for C, m, sigma are checked, not proved, against two independent programs (in the records of the pack, which are not in this repository).
Not proved: convergence of any method, global optimality, success rates (the records of the pack have them).

Cost per generation besides f: CMA-ES O(lambda n^2) + O(n^3) per decomposition, diagonal O(lambda n); PSO O(S n + S N), where N of the random topology is between S/4 and S, so O(S n + S^2); GA O(P n + P log P), with tournaments also O(P k); SA O(chains n).
