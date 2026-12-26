# Provenance

## Adapted (BSD 3-clause, full text in LICENSE-SCIPY.txt)
- `src/evolve.rs`: the functions `start`, `energies_of`, `promote`, `accepts`, `select`, `mutate`, `choose`, `redraw`, `immediate`, `deferred`, `run` and `Scale` follow SciPy 1.18.1,
  scipy/optimize/_differentialevolution.py (class `DifferentialEvolutionSolver`, by Andrew Nelson): the rules, the order of the random draws and of the floating-point operations.
  Ours: the bounds kept exactly, the treatment of NaN and of violations, the evaluation limit, the polls, the refusals, one evaluation of each point.
- `src/stats.rs`, `converged` and `convergence`: the rules of the same class (`converged`, `convergence` and the measure in `solve`). Ours: the scaling, the case of equal energies.

- `src/stats.rs`, `sum`: NumPy 2.5.1, numpy/_core/src/umath/loops_utils.h.src, `pairwise_sum` (BSD 3-clause, LICENSE-NUMPY.txt).

## Opened and used
- SciPy 1.18 manual, scipy.optimize.differential_evolution: Parameters and Notes (the formulas of the strategies, both crossovers, the stopping rule).

## Not opened
- R. Storn, K. Price, Differential Evolution - A Simple and Efficient Heuristic for Global Optimization over Continuous Spaces, J. Global Optim. 11(4), 1997, 341-359: the method's source. (The report version did not load.)
- J. Lampinen, A constraint handling approach for the differential evolution algorithm, CEC 2002, 1468-1473: named by SciPy as the source of the replacement rule; the rule is taken from SciPy.

## Our own
Everything in `engine/algo-diffevol-check`: it repeats a run from SPEC.md, in its own structure. The numbers marked
`exact` in tests/fixed.txt come from runs repeated from SPEC.md with 60 digits (mpmath). The generators in the tests (xorshift64*, splitmix64) are only for the tests.

## Black box
SciPy 1.18.1 with NumPy 2.5.1: results, random states and times; also the numbers marked `scipy`, `default` and `order` in tests/fixed.txt. Its source was also read, as said above.
