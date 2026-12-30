# Provenance

All code in this pack was written for it. No source code of any LP solver was read. No table of constants is used.

## Read
- N. Megiddo, *On finding primal- and dual-optimal bases*, ORSA J. Computing 3 (1991) 63-65 (author's copy: theory.stanford.edu/~megiddo/pdf/bases.pdf). Section 1, proof of
  Theorem 0.2: from an optimal pair to an optimal basis by removing dependent columns, then moving the dual. The idea of the theorem in SPEC.md.
- L. Schork, J. Gondzio, *Implementation of an interior point method with basis preconditioning*, Technical Report ERGO 18-014, 2018, section "Crossover": the
  conditions (14), the primal and the dual push, dropping a pair to complementarity before the pushes, holding variables at their bounds, the ratio test in the pushes. `src/push.rs`, snapping in `src/work.rs`.
- A. Koberstein, *The dual simplex method, techniques for a fast and stable implementation*, PhD thesis, Paderborn 2005. Section 3.3 (steepest edge weights, equations
  3.45 to 3.47, and the lower limit 1e-4 in 8.2.2.1), 4.4 ("Cost modification", equations 4.36 and 4.37: shifting the costs until the start is dual feasible, then the primal method with the true costs; credited there to Wunderling's SoPlex. Not section 4.5, Pan's method), 6.2.2.2 and 6.2.2.3 (Harris' ratio test, shifting), 6.3.1 (perturbation of costs). `src/simplex.rs`.
- E. Rothberg, *Backing PDHG into a corner*, arXiv 2511.13894, and D. Ge, C. Wang, Z. Xiong, Y. Ye, *From an interior point to a corner point: smart crossover*,
  arXiv 2102.09420: only their short descriptions of the usual crossover.
- Q. Huangfu, J. A. J. Hall, *Parallelizing the dual revised simplex method*, arXiv 1503.01889, section 2: the steps of an iteration.
- T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988: algorithms 3.1 (TwoSum, given there to D. E. Knuth, *The Art of Computer Programming*, volume 2, 1969) and 3.5
  (the error of a product by a fused multiply-add); for WebAssembly, which has none, 3.2 and 3.3 (the same by splitting, given there to Veltkamp and Dekker). `Acc` and `error_by_parts` in `src/certify.rs`.
- G. Marsaglia, *Xorshift RNGs*, J. Statistical Software 8 (2003), issue 14, as cited by nu.lp-basis-lu: the generator with the shifts 13, 7, 17, for the amounts of the perturbation and the data of the tests.

- The MathWorks, documentation pages of `linprog` and "Linear Programming Algorithms" (Optimization Toolbox, mathworks.com/help/optim/ug), read December 2026, for the comparison in MERGE.md only.

## Known only through others
- R. E. Bixby, M. J. Saltzman, *Recovering an optimal LP basis from an interior point solution*, Oper. Res. Lett. 15 (1994) 169-178: no free copy was found. Known through Schork and Gondzio.
- P. M. J. Harris, Math. Programming 5 (1973) 1-28, and R. G. Bland's smallest-index rule, Math. Oper. Res. 2 (1977) 103-107: the first through Koberstein; the second is named in our own `lib/_matlab_optim.py`.
- S. Mehrotra's predictor-corrector method (SIAM J. Optim. 2 (1992) 575-601), used only in `check/bench.py` to make approximate pairs.

## Our own
The starting basis by left-looking elimination in the order of preference, the final test with its allowance and the bound for the objective, the scaling (powers of two near the geometric mean of the least and the largest entry),
the proof in SPEC.md that the pushes keep to the span of the first columns, the integer form of the inverse and its proof, going back to skipped small pivots and the test of how far they reach, the scaled sum for objectives beyond the doubles, the estimates of memory.

## Black boxes
SciPy 1.18.1 `scipy.optimize.linprog` (HiGHS), called by `check/bench.py` for optima and times. Not read. Its documentation (docstrings of `linprog` and of the method `highs-ipm`) and one call for the signs of the duals: MERGE.md. NumPy for the linear algebra of the interior point method there.

## Dependencies
`../nu.lp-basis-lu` (ours) and the frozen engine crate `sagebrush-bigint`.
