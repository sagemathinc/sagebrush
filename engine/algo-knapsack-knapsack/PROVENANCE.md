# Provenance

## Opened and used
- D. Pisinger, Algorithms for Knapsack Problems, Ph.D. thesis, DIKU report 95/1, 1995 (the web archive's copy of
  diku.dk/hjemmesider/ansatte/pisinger/95-1.pdf). Its chapters are the author's papers in preprint form.
  - Chapter 4, "A Minimal Algorithm for the 0-1 Knapsack Problem", sections 4.3 (recursion 4.11, ordered states), 4.4 (weak bound 4.15) and the
    state bound (4.13): this is the article Operations Research 45(5), 1997, 758-767 of the entry, which itself was not accessible.
  - Chapter 8, "A Minimal Algorithm for the Bounded Knapsack Problem": (8.2) binary splitting, (8.13) recursion, (8.18) bound, (8.22)-(8.24) the
    number of copies that can change.
  - Chapter 9, "Dominance Relations in Unbounded Knapsack Problems": Definitions 9.1 and 9.2 and section 9.3 (sweep by weight).
- D. Pisinger, Where are the hard knapsack problems?, DIKU technical report 03/08, 2003: section 2 (overview of the exact methods, among them Combo's
  merging of items with states) and section 3 (instance classes, used in the tests and benchmarks).
- H. Becker, L. S. Buriol, An empirical analysis of exact algorithms for the unbounded knapsack problem, arXiv 1903.08936, 2019: section 1.2.1
  (dominance), 1.2.2 (periodicity).
- R. F. F. da Silva, T. A. de Queiroz, R. C. S. Schouery, Solving Hard Instances from Knapsack and Bounded Knapsack Problems, arXiv 2604.05232, 2026: the
  account of the core recursion with buckets, 4.2 (weak bound of Dembo and Hammer), 4.3 (state bound).
- V. V. Vazirani, Approximation Algorithms, chapter 8: section 8.1 (table by profit), 8.2, Algorithm 8.2 and Lemma 8.3 (scaling).

## Not opened
- H. Kellerer, U. Pferschy, D. Pisinger, Knapsack Problems, Springer 2004: only its table of contents (d-nb.info/968516912/04). The sections named in
  the entry exist with these subjects; what they contain was taken from the sources above, mostly by one of its authors.
- The programs minknap, bouknap and combo (their licence allows academic use only): neither read nor run.

## Documentation read for MERGE.md only
SciPy 1.18.1, docstring of `scipy.optimize.milp`; MathWorks, documentation page of `intlinprog` (R2026b); CRAN, reference page of `knapsack` in the package adagio 0.9.2.
No code was read, and neither intlinprog nor adagio was run.

## Our own
The search for the least weight, the canonical pass with exact costs, the periodicity bound with (w-1) w_max by the pigeonhole principle and its
condition for the canonical solution, the number range, and the bookkeeping of the limits. Proofs are in SPEC.md.

## Black boxes
OR-Tools 9.15.6755 (its DP and branch-and-bound knapsack solvers) and HiGHS through scipy 1.18.1 `milp`: optimal values and times only.

## Fixed numbers in tests/fixed.rs
Not published values. They are computed by `check/fixed_values.py` (full tables, all x, the linear bound in fractions, the formulas of SPEC.md); the tests named `recorded_...` also hold numbers read off this solver.
