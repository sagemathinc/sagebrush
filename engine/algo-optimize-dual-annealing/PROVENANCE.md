# Provenance

## Adapted (BSD 3-clause, full text in LICENSE-SCIPY.txt, with the notice of 2018 that _dual_annealing.py carries)
- `src/anneal.rs`: SciPy 1.18.1, scipy/optimize/_dual_annealing.py (Sylvain Gubian and Yang Xiang): the classes `VisitingDistribution`, `EnergyState`, `StrategyChain`, `LocalSearchWrapper` and the loop of `dual_annealing`. All rules and the order of
  the draws. Ours: the values that aren't finite, the best point of a restart and its report, the distance from the lower bound in narrow boxes, the exact limit on evaluations, the clamp to the box, the refusals.
- `src/visit.rs`, `Visiting`, `temperature`, `acceptance`: the formulas of the same file (`visit_fn`, `dual_annealing`, `accept_reject`), rewritten in logarithms.
- `src/hop.rs`: SciPy 1.18.1, scipy/optimize/_basinhopping.py (`BasinHoppingRunner`, `AdaptiveStepsize`, `RandomDisplacement`, `Metropolis`, `Storage` and the loop of `basinhopping`).

## Our own
- $\Gamma(1/(q-1)-1/2)$ in place of SciPy's `factor6`: with $z=1-(1/(q-1)-1/2)$ that is $\pi z/(\sin(\pi z)\,|\Gamma(1+z)|)$, and by the reflection formula $\Gamma(1+z)\Gamma(1-z)=\pi z/\sin(\pi z)$ it is $\Gamma(1-z)$ wherever $\Gamma(1+z)>0$.
- `ln_gamma`: Stirling's series, NIST DLMF 5.11.1, $(x-\frac12)\ln x-x+\frac12\ln 2\pi+\sum_k B_{2k}/(2k(2k-1)x^{2k-1})$ to k = 6, after moving x to 12 or more by the recurrence 5.5.1. By 5.11(ii) the error is at most the first term left out,
  below 1e-16 there. The reflection formula above is 5.5.3 with 5.5.1. (Pages opened: dlmf.nist.gov/5.5 and 5.11.) `check/src/lib.rs` uses the same series with three terms above 100.
- Everything in check/.

## Not opened
- C. Tsallis, D. A. Stariolo, Generalized simulated annealing, Physica A 233, 1996, 395-406; Y. Xiang, D. Y. Sun, W. Fan, X. G. Gong, Generalized simulated annealing algorithm and its application to the Thomson model, Phys. Lett. A 233, 1997, 216-220:
  named by SciPy as its sources.
- D. J. Wales, J. P. K. Doye, Global Optimization by Basin-Hopping and the Lowest Energy Structures of Lennard-Jones Clusters Containing up to 110 Atoms, J. Phys. Chem. A 101, 1997, 5111-5116: the source of basin hopping.

## Black box
SciPy 1.18.1 with NumPy 2.5.1 (results; its source was also read, as said above) and mpmath. The numbers in tests/fixed/values.rs come from these two, by check/fixed.py.

## Documentation, for the comparison in MERGE.md only
- GenSA 1.1.14, reference manual, page `GenSA` (search.r-project.org). The program was neither run nor read.
- MATLAB, Global Optimization Toolbox, pages "How Simulated Annealing Works", "simulannealbnd" and "Simulated Annealing Options": known from a search engine's summary, since the site refused to be opened.
