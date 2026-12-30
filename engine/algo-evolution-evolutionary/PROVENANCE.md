# Provenance

## Papers and reports read (what was taken)
| source | used for |
|---|---|
| N. Hansen, *The CMA Evolution Strategy: A Tutorial*, arXiv:1604.00772; Fig. 6, Table 1, App. B.2, B.3, B.5 (the source listing in App. C was not used) | `CmaParams::new`, `Cma::ask`, `Cma::tell`, `Cma::stops` |
| A. Auger, N. Hansen, *A Restart CMA Evolution Strategy With Increasing Population Size*, CEC 2005, 1769-1776, sect. 2, 3 | doubling, uniform restart points, 10^4 n evaluations |
| I. Loshchilov, M. Schoenauer, M. Sebag, *Alternative Restart Strategies for CMA-ES*, arXiv:1207.0206, eq. (3) and the text around it | bi-population rule (the original, Hansen, GECCO 2009, could not be downloaded) |
| R. Ros, *Benchmarking sep-CMA-ES on the BBOB-2009 Noisy Testbed*, GECCO 2009, sect. 2 | diagonal variant, factor (n+3/2)/3 (Ros and Hansen, PPSN 2008, could not be downloaded; Ros's footnote says that paper's factor is larger) |
| Z. Bouzarkouna, D. Y. Ding, A. Auger, *Using Evolution Strategy with Meta-models for Well Placement Optimization*, arXiv:1011.5481, eq. (6)-(8) | boundary penalty of Hansen, Niederberger, Guzzella, Koumoutsakos, IEEE TEC 13 (2009) 180-197, which could not be downloaded |
| M. Clerc, *Standard Particle Swarm Optimisation*, HAL hal-00764996 (2012), sect. 3.2-3.5, 3.6 | ring, random informants, velocity start (3.4), velocity 0 at a bound (3.14), synchronous update |
| M. Clerc, J. Kennedy, IEEE TEC 6 (2002) 58-73 | constriction coefficient; not downloadable, taken from the next row |
| S. Sengupta, S. Basak, R. A. Peters II, *Particle Swarm Optimization: A survey of historical and recent developments with hybridization perspectives*, arXiv:1804.05319, sect. 4.2, eq. (7), (8) with nu = 1 | `constriction` (quotes Clerc and Kennedy). The default numbers 0.7298 and 1.49618 are the entry's; the first is `constriction(4.1)`, the second 2.05 times it |
| MathWorks public documentation, "Particle Swarm Optimization Algorithm" (only as quoted by a web search; the site refused the download) | the neighbourhood that grows by max(2, floor(S/4)) without improvement |
| K. Deb, S. Agrawal, *A Niched-Penalty Approach for Constraint Handling in Genetic Algorithms*, ICANNGA 1999, sect. 2, app. A eq. (11), (12) | `rank`, `sbx`, `polynomial_mutation` (changed on the bounds: SPEC.md section 5) (Deb, CMAME 186 (2000), could not be downloaded; it is the same rule) |
| K. Deb, R. B. Agrawal, *Simulated Binary Crossover for Continuous Search Space*, Complex Systems 9 (1995) 115-148 | background of `sbx` |
| E. Bedeer, *Optimal Link Adaptation for Multicarrier Communication Systems* (thesis), arXiv:1603.02344, sect. 2.3.2, eq. (2.11), citing Deep, Singh, Kansal, Mohan, AMC 212 (2009) 505-518 | `power_mutation` (changed: SPEC.md section 5), random truncation of integers |
| T. Biekötter, *evortran*, arXiv:2507.06082, eq. (4) (paper only) | `blend` (BLX-alpha of Eshelman and Schaffer 1993) |
| K. Sarkar, S. P. Bhattacharyya, *Pure and Hybrid Evolutionary Computing in Global Optimization of Chemical Structures*, arXiv:1509.00028, 4.1.4 | stochastic universal sampling (Baker) |
| V. A. Cicirello, *A Survey and Analysis of Evolutionary Operators for Permutations*, arXiv:2311.14595, "Order Crossover" | `order_crossover` and its published example, swap, inversion |
| L. Ingber, *Adaptive simulated annealing (ASA): Lessons learned*, arXiv:cs/0001018, eq. (12), (15), (16), (26), (27) | both schedules, the Cauchy step, re-annealing (Kirkpatrick, Gelatt, Vecchi 1983 is its source for the acceptance rule) |
| T. G. Kolda, R. M. Lewis, V. Torczon, *Optimization by Direct Search*, SIAM Review 45 (2003) 385-482, Alg. 3.1, sect. 8 | `Polish` |
| D. Blackman, S. Vigna, *Scrambled Linear Pseudorandom Number Generators*, arXiv:1805.01407 | generator |
| D. B. Thomas, W. Luk, P. H. W. Leong, J. D. Villasenor, *Gaussian Random Number Generators*, ACM Comput. Surv. 39 (2007) art. 11, Alg. 3 | normals |
| S. Finck, N. Hansen, R. Ros, A. Auger, *Real-Parameter Black-Box Optimization Benchmarking 2010: Presentation of the Noiseless Functions*, report 2009/20, version of February 18, 2019 | `examples/bbob.rs`, `check/check_bbob.py` |

Our own choices, not from a paper: the inward step of both mutations on a bound, the automatic acceptance temperature, how it is lowered at a re-annealing and at a stall (SPEC.md section 6), `1/sqrt(rank)` in the stochastic uniform selection (as the entry's rank scaling is commonly defined), Stall, all population defaults of PSO/GA/SA, the symmetric root, the ranges that `Cma::new` accepts, and the smaller units (powers of two) in which wide boxes and the penalty are computed.

## Permissively licensed code
- `sym_eig`, `ql` in `src/eig.rs`: adapted from `dsytd2.f` (UPLO = 'L') and `dsteqr.f` (the QL branch), LAPACK 3.3.1 (netlib.org), BSD-3-Clause: `LICENSE-LAPACK.txt` is the file LICENSE of lapack-3.3.1.tgz.
- `Draws` in `src/rng.rs`: adapted from `xoshiro256plusplus.c` (2019) and `splitmix64.c` (2015), prng.di.unimi.it, D. Blackman and S. Vigna, dedicated to the public domain.
- `ln`, `pow`: the engine crate `sagebrush-glibm`.

## Black boxes
SciPy 1.18.1 (`differential_evolution`, `dual_annealing`) and NumPy 2.5.1 were run by `check/reference.py`; their source was not read. pycma, MATLAB, R, DEAP were not run (not installed; R is excluded). A web search for polynomial mutation and
BLX-alpha returned summaries that quote Optuna (MIT) and R manual pages; nothing was taken from them.

## Tables of constants
None. `tests/fixed/mod.rs` is written by `check/fixed.py`; the runs of annealing in it (`SA_*`) by another program in 40 digits, written from SPEC.md sections 1, 2 and 6 alone, which with the mean increase and without `back` gave the former values of all nine to 1e-15. The two knapsack instances of the tests are not from the literature: they come from the pack's own seeded generator (weights, then values, 10 + `index(90)`; capacity half the total weight, rounded down), the one with 10 items (also in `bench knapsack`) from seed 9000, the one with 8 items from seed 5022. `check/fixed.py` generates them a second time and finds the optima, 354 and 262, by enumeration; so do the tests. An instance from the literature that stood here before was removed.

## Documentation read for MERGE.md
Only defaults and calling conventions were compared, nothing was taken into the code: the docstrings of SciPy 1.18.1 (`differential_evolution`, `dual_annealing`, `linalg.eigh`); the MathWorks pages `ga`, `particleswarm`, `simulannealbnd` and the option pages of the three; the R manual page of `optim` (method "SANN").
