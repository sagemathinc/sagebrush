# Differential evolution

`minimize(problem, lo, hi, options, source)` looks for a small value of $f:\mathbb R^n\to\mathbb R$ on the box $lo_i\le x_i\le hi_i$, some variables
possibly integers, possibly under constraints. It is a random search: nothing is promised about how close `fun` is to the minimum.
What is promised: the result is a function of $f$, the options and the numbers drawn from `source`, by the rules below. With NumPy's `Generator` as the source they
give the numbers of `scipy.optimize.differential_evolution` 1.18.1 with `polish=False`, except in the cases listed at the end.

## The population
S members, each a vector t with coordinates in [0, 1] (rounding in `LatinHypercube` can give 1 + 2^-52), standing for the point x with x_i = (lo_i + hi_i)/2 + (t_i - 1/2)(hi_i - lo_i), evaluated in that order in f64;
an integer variable is rounded to the nearest integer (the even one of two); then x_i is moved into [lo_i, hi_i], an integer variable into [ceil(lo_i), floor(hi_i)].
So the first and last value of an integer variable with whole bounds get half the share of the others at the start and in redrawing.

S = max(5, popsize * max(1, k)), with k the number of variables that are integers or have lo < hi; for a given population, S is its number of members, at least 5. `Rand2` needs 6.

The first population:
- `Random`: S n uniforms, member by member.
- `LatinHypercube`: the same uniforms u; member i gets t = u/S + i/S (as u * (1/S) + i * (1/S)); then for every variable in turn its column is permuted by a shuffle.
- `Points`: given points, t = (x - middle) * (1/width) + 1/2, clipped to [0, 1] (1/2 where lo = hi; divided by the width where 1/width overflows). `Unit`: given t. (Sobol or Halton points can be passed so.)
- `x0` then takes the place of member 0. (The point evaluated is x of its t, which may differ from `x0` by the rounding error of the width hi - lo: in [0, 1e300], x0 = 1 is evaluated at 0.)

All members are evaluated, and the best is exchanged with member 0.

**A shuffle** of m numbers: for i = m-1 down to 1, draw j from 0..i (`below_in_shuffle(i + 1)`) and exchange numbers i and j.

## Values
f isn't evaluated where a constraint is violated; the energy is infinity there. A NaN of f counts as infinity. A violation of 0 or less means that the constraint is met; NaN counts as an
infinite violation. `nfev` counts evaluations of f, never more than `maxfun`, and at most S more than those of the trials for each time all members are evaluated.
`Problem::values` is also called for no points, where none of a population or of a generation of `Deferred` is feasible.

**The best member** is the first one of least energy among those without violation; if there is none, the first with the least sum of violations, added in NumPy's order.
It is member 0 whenever it has just been chosen. With `Immediate` and no feasible member it is chosen again only after a trial that could replace member 0, and at the start of a generation, so `x` can then be a member with a larger sum than another.

**A trial replaces a member** if: both are feasible and its energy is at most the member's; or only it is feasible; or it isn't, and none of its violations is larger (Lampinen's rule).

## A generation
If all energies are infinite, all members are evaluated again, as at the start (not if f has been NaN), and the best member is chosen again. Then F is drawn: `Dither(a, b)` gives min + (max - min) u. With r0 ... r4 different members other than the target i,
and 0 the best member, the mutants, coordinate by coordinate and summed from left to right, are

| | |
|---|---|
| `Best1` | x0 + F (r0 - r1) |
| `Best2` | x0 + F (r0 + r1 - r2 - r3) |
| `Rand1` | r0 + F (r1 - r2) |
| `Rand2` | r0 + F (r1 + r2 - r3 - r4) |
| `CurrentToBest1` | xi + F (x0 - xi + r0 - r1) |
| `RandToBest1` | v + F (r1 - r2), v = r0 + F (x0 - r0) |

- *Selection.* One list of the numbers 0..S-1, in order at the start of the run, is shuffled anew for every target from the order it is in. r0, r1, ... are its first six entries
  without the target, at most five.
- *Crossover.* A coordinate c is drawn (`below(n)`), then n uniforms u_0 ... u_(n-1). `Binomial`: coordinate j comes from the mutant if j = c or u_j < recombination. `Exponential`:
  coordinates c, c+1, ... (cyclically) come from the mutant, c always, c + j as long as u_1, ..., u_j are all below recombination. The others are the target's.
- *Bounds.* Coordinates outside [0, 1] are replaced by new uniforms, in order.

`Immediate`: for each target in turn: c, shuffle, crossover, bounds, evaluation; an accepted trial takes part at once, and if it could also replace member 0 the best member is chosen again.
`Deferred`: the shuffles of all targets, then c for all, then the uniforms of all crossovers, then the redrawing for all, then all evaluations (`Problem::values`, in one call), then the replacements, then the
best member is chosen again.

## The end
After each generation, in this order: `Problem::generation` may stop the run (`Stopped`); it is `Converged` if all energies are finite and std <= atol + tol |mean|, with std the square root of the mean
squared deviation. Without convergence it ends after `maxiter` generations (`MaxIterations`), or with `MaxEvaluations` once nfev = maxfun.
- `Immediate` looks at the limit before each trial: the generation is left there, and `Problem::generation` isn't called for it.
- `Deferred` looks at it before each generation. A generation that reaches the limit in its middle is finished and given to `Problem::generation`; a trial that isn't evaluated for it counts as feasible with energy infinity.
- `nit` counts the generation begun, so with either one nothing may have been evaluated in the last. With maxiter = 0 the status is `MaxIterations`, also if `maxfun` cut the first population.

Negative tolerances are allowed. The rule holds with them, too: with tol = -1 and atol = 0 a run converges only when all energies are 0; with atol < 0 and tol <= 0 never.
The rule is decided in f64. With |tol| above about 1e98 both of its terms can overflow after the scaling, with opposite signs; then the run goes on, also where the rule would end it (tol = -1e300 and atol = 1e300 with energies near 1e-130).
`Progress::convergence` is tol / (std / (|mean| + 2^-52) + 2^-52), as in SciPy, and 0 while an energy is infinite.
Mean and deviation are summed in NumPy's order, after a scaling by a power of two where squares would over- or underflow; if all energies are equal the deviation is 0.

Without constraints the best energy never increases from one generation to the next.

## Differences from SciPy 1.18.1
Each was seen by running it.
1. **Bounds.** For an integer variable with bounds that are not integers SciPy can return an integer outside of them: bounds (0.3, 2.6) and f(x) = x give x = 0. Here x = 1. Otherwise too, its
   points can be outside by a rounding error, when t is 0 or 1; here never.
2. **Equal energies.** If all energies are equal but their mean is rounded (45 times 0.1), SciPy's deviation isn't 0, and with tol = atol = 0 it goes on.
3. **NaN.** SciPy doesn't replace a member whose value is NaN, may choose it as the best, and doesn't converge. A NaN violation counts as met there.
4. **`maxfun`** isn't an argument of SciPy's function, only of the class behind it, where `immediate` ends after maxfun + 1 evaluations. Here maxfun is the limit in both ways.
5. **Very small or large energies.** Where the squares of the deviations underflow (energies below about 1e-162) or overflow (above about 1e154), SciPy's deviation is 0 or infinite; here it is scaled and right.
   So SciPy can stop much too early: for minus the likelihood of 300 normal numbers, a value near -1e-278, it reports success after one generation, far from the minimum; here the run goes on. With
   large energies SciPy goes on longer: for 1e300 (1 + x^2) on [-1, 1] to `maxiter`, here for 2 to 5 generations. Or, where the sum of the energies overflows too, it stops at once, because its mean and its deviation are
   both infinite: for f(x) = x on [-8e307, 8e307] it reports success after 1 generation; here 5 to 16 are needed.
6. **Bounds whose sum overflows**, as (1e308, 1.5e308): SciPy returns x = inf. Here the points are in the box.
7. **Refused here, not there:** `x0` with NaN, or away from the value of a variable with lo = hi; NaN or infinity in a given population; a recombination outside [0, 1]; tolerances that are NaN or infinite; lo > hi;
   hi - lo beyond the largest f64; `Rand2` with 5 members also when maxiter = 0; sizes above the limits below. An `x0` outside of the
   bounds by a rounding error is always refused here and often accepted there: x0 = 2.756856902451936 for the bounds (-2.7479281000940814, 2.7568569024519354). **Refused there, not here:** some `x0` equal to a bound, by a
   rounding error.
8. **Not here:** the polishing (minimize from `x` with another method), Sobol and Halton starts (pass `Unit`), strategies given as functions, `workers`. The message on constraints is `feasible = false`.

## Errors, limits, cost
See `Error`. The population times n, and times the number of constraints, is at most 1/8 of the largest usize; memory is the caller's to bound: about (2 n + 4) S numbers without constraints, (4 n + 11) S with `Deferred`, and for m constraints
m S more, 2 m S with `Deferred`. Apart from the evaluations, a generation costs O(S^2) for the shuffles and O(S (n + m)). While no member is feasible, every trial that could replace member 0 adds up the
violations of all members: up to O(S^2 m) (S = 300, m = 100,000: 6.7 s).
`Problem::cancelled` is polled for every member drawn, every column shuffled, every member of the first evaluation, every target, with `Deferred` once more for every crossover and trial, after every 2^20 numbers in a shuffle,
in the filling of the Latin hypercube, in the moving of a column after its shuffle and in the making of the points. Not polled: the allocation of the arrays, the reading of given `Points` or `Unit`, a single choice of the best
member, the redrawing and replacements of `Deferred`, the end test; each is one pass over the population (2 s for 2^26 numbers). Nor is the work for one member between two polls, O(n + m) besides the shuffle.
A `value` that returns `None` also ends the run. There is no recursion but in the sums (depth log2 S), and no panic.
