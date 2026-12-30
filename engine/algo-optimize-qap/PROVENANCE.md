# Provenance

## Adapted (BSD 3-clause, full text in LICENSE-SCIPY.txt)
- `src/faq.rs`, functions `faq`, `balanced` and `first`: adapted from SciPy 1.18.1, scipy/optimize/_qap.py (`_quadratic_assignment_faq`,
  `_doubly_stochastic`): the order of the steps, the rule for the step length, the end test, the check of a given start.
  SciPy says of `_doubly_stochastic` that it is itself adapted from the implementation by GitHub user btaba (github.com/btaba/sinkhorn_knopp) of the
  Sinkhorn-Knopp algorithm; that one wasn't opened.
  Ours: the carried products, the products of the barycenter, the line search from them, the scaling.
- `src/two_opt.rs`, function `two_opt`: the order of the exchanges, the restart and the count `nit` are adapted from the same file
  (`_quadratic_assignment_2opt`). Ours: the change of f, its error bound and exact sign, the treatment of guesses.
- `src/assign.rs`, `Assigner::assign`: adapted from SciPy 1.18.1, scipy/optimize/rectangular_lsap/rectangular_lsap.cpp (PM Larsen), for
  square matrices, with the order of its loops kept.

## Opened and used
- J. T. Vogelstein, J. M. Conroy, V. Lyzinski et al., Fast Approximate Quadratic Programming for Graph Matching, PLoS ONE 10(4), 2015,
  e0121002, Section 3, Algorithm 1: the method, the start (J + K)/2 for restarts. (The web page; its formulas are images, so they were
  taken from the next paper and SciPy.)
- D. E. Fishkind, S. Adali, H. G. Patsolic et al., Seeded Graph Matching, arXiv 1209.0367: Section 2.1, (1)-(4); Section 2.2,
  the gradient (6), the line search g(alpha), the projection.
- R. E. Burkard, E. Cela, P. M. Pardalos, L. S. Pitsoulis, The Quadratic Assignment Problem (report version of the chapter in the Handbook of
  Combinatorial Optimization): Section 6.1, (36)-(41) and Proposition 6.1, the Gilmore-Lawler bound; Section 3, the pair-exchange
  neighbourhood and its PLS-completeness.

## Numbers in the tests
- tests/fixed.rs, `examples_of_the_documentation`: the examples in SciPy 1.18.1's documentation of `quadratic_assignment`, and two problems with
  their optima from its scipy/optimize/tests/test_quadratic_assignment.py (BSD 3-clause; it names S. Umeyama's paper on weighted graph matching as their source).
- `chr12c_of_qaplib`: matrices, permutation and optimum 11156 of QAPLIB's problem chr12c, copied from the same SciPy file.
- The tables FAQ, TWO and EXACT there: computed by check/fixed.py, which is our own and shares no code with src/ or SciPy.
- The other numbers there and in the unit tests of src/ are worked out by hand, beside them.

## Not opened
- S. Umeyama's paper and QAPLIB itself: named by the SciPy file above.
- D. F. Crouse, On implementing 2D rectangular assignment algorithms, IEEE Transactions on Aerospace and Electronic Systems 52(4), 2016,
  1679-1696: named by the SciPy file above as its source.
- P. C. Gilmore (1962) and E. L. Lawler (1963): cited by the survey for the bound.

## Our own
The change of f by an exchange (SPEC.md; the sum is written out from the definition), its error bound (the standard model of floating-point
arithmetic: relative error at most 2^-53 for each operation), `ExactSum` (integers in base 2^32, no floating-point steps), the dual form of the
bound with its margin, and everything in check/.

## Black box
SciPy 1.18.1 with NumPy 2.5.1 (`quadratic_assignment`, `linear_sum_assignment`): results and times. Its source was also read, as said above.
