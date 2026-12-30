# Sources

## Named by the entry, not obtained

S. Mehrotra, SIAM J. Optim. 2 (1992) 575-601; S. J. Wright, *Primal-Dual Interior-Point Methods* (1997); J. Nocedal, S. J. Wright, *Numerical
Optimization* (2006), Sect. 14.2. No free copy was found, so none was read. Mehrotra's method was taken from the papers below, which describe it.

## Read and used

| Source | Used for |
|---|---|
| S. Pougkakiotis, J. Gondzio, *An Interior Point-Proximal Method of Multipliers for Convex Quadratic Programming*, arXiv:1904.10369, Sect. 5.1.1-5.1.4 | starting point after Mehrotra (the 1.5 and 0.5 shifts), predictor-corrector, step factor 0.995, free variables, regularisation (`ipm.rs`: `start`, `step`) |
| Y. Cui, K. Morikuni, T. Tsuchiya, K. Hayami, *Implementation of Interior-point Methods for LP based on Krylov Subspace Iterative Solvers with Inner-iteration Preconditioning*, arXiv:1604.07491, Sect. 1-2 | the normal equations, Mehrotra's algorithm step by step, a very large number in the place of a problematic pivot (there zero or negative ones; here those below 1e-13 of their diagonal entry) (`ipm.rs`: `step`; `chol.rs`: `HUGE`) |
| J. Gondzio, *Crash Start of Interior Point Methods*, Technical Report ERGO-2015-012, Sect. 1 | the idea of Mehrotra's starting point |
| M. Saunders, *Notes 9: PDCO: Primal-Dual Interior Methods*, CME 338, Stanford, 2019, Sect. 2 | normal equations with primal and dual regularisation |
| Y.-H. Chang, A. Buluç, J. Demmel, *Parallelizing the Approximate Minimum Degree Ordering Algorithm: Strategies and Evaluation*, arXiv:2504.17097, Sect. 2 (Alg. 2.1, called Algorithm 1 in the HTML version; Sect. 2.4) | approximate minimum degree on a quotient graph, the algorithm of Amestoy, Davis and Duff (`order.rs`) |
| A. Pothen, S. Toledo, *Elimination Structures in Scientific Computing*, in D. Mehta, S. Sahni (eds.), *Handbook of Data Structures and Applications*, Chapman & Hall/CRC, 2005, pages 59-1 to 59-29, Sect. 1.1-1.2 | elimination tree, postorder, supernodes, left-looking schedule (`chol.rs`) |
| T. Ogita, S. M. Rump, S. Oishi, *Accurate Sum and Dot Product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988, Sect. 4 (Neumaier's algorithm) and Prop. 5.5 | compensated sums and the form of their error bound (`measure.rs`: `Sum`, `Entry`; the bound used and its proof are ours, SPEC.md) |

Looked at, nothing taken: Pougkakiotis and Gondzio, arXiv:1902.04834; O'Leary's course notes; Sandia report OSTI 921147; Shanno and Vanderbei, SOR-99-5;
Saunders' Notes 7 (2015).

Our own, without a source: the memory bounds, the star graph (proof in SPEC.md), the starting shifts for two-sided bounds, the certificate tests and their
proofs, the two auxiliary programs in this form, the stopping test on the scaled program, the order of the ways to factor, the second scaling with a limit, putting rows last in
the ordering when their lists have cost too much (`order.rs`: `ROW_WORK`; other minimum degree codes set dense rows apart too, by rules we didn't look up). The constants (tolerances,
block sizes, when supernodes are merged) were chosen by trials on the Netlib set and the programs in `check/` and `tests/`; so the Netlib results are
those of a tuned code.

## Code

- `base/engine/nd` (`sagebrush-nd`, ours, frozen): the matrix product `gemm`.
- No third-party source was adapted or read for `src/`. LAPACK, SciPy and the like were not read.
- `emps.c` by David M. Gay (netlib.org/lp/data): only its header was read. `check/netlib.py` fetches, compiles and runs it to expand the test files. It isn't in
  the pack.

## Data and black boxes

- The Netlib LP set and its infeasible set (netlib.org/lp/data, /infeas), with the optima of its readme. Not in the pack; `check/netlib.py` fetches them.
- The numbers in `tests/numbers/mod.rs` were computed by our own `check/fixed.py` (exact rationals, and mpmath).
- `scipy.optimize.linprog` (SciPy 1.18.1, HiGHS), methods `highs-ipm` and `highs-ds`: only run, for optimum, status and time.

## Python side

`lib/_packs/linprog_ipm.py` is written for Sagebrush from SPEC.md. HiGHS's code was not read; it was run.
