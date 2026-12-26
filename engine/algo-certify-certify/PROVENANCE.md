# Provenance

Papers and notes read for this pack, and what was taken from each:

- D. L. Applegate, W. Cook, S. Dash, D. G. Espinoza, *Exact solutions to linear programming problems*, Oper. Res. Lett. 35
  (2007) 693-699 (authors' preprint of 26 December 2006, exact_simplex.pdf). Sections 2 and 3:
  the float solver's basis, not its numbers, is what gets tested in exact arithmetic; exact pivots as repair.
- W. Cook, D. E. Steffy, *Solving very sparse rational systems of equations*, ACM Trans. Math. Software 37 (2011) no. 4
  (authors' preprint). Section 3.2: Theorem 3.2 (rational reconstruction), the Hadamard bounds, output-sensitive
  lifting, the common-denominator ("DLCM") reconstruction of a vector.
- J. D. Dixon, *Exact solution of linear equations using p-adic expansions*, Numer. Math. 40 (1982) 137-141, is the origin
  of the lifting. The paper itself was not at hand; the method was taken from A. Storjohann, *CS 487/687 Introduction to
  Symbolic Computation, Script 8* (Winter 2023), section "Dixon's algorithm".
- R. Luce, J. Duintjer Tebbens, J. Liesen, R. Nabben, M. Groetschel, T. Koch, O. Schenk, *On the factorization of simplex
  basis matrices* (ZIB-Report 09-24, July 2009): that dynamic Markowitz pivoting, which it describes, suits LP bases.
- A. Neumaier, O. Shcherbina, *Safe bounds in linear and mixed-integer linear programming*, Math. Programming 99 (2004)
  283-296 (preprint, arnold-neumaier.at/ms/mip.pdf; its text can't be extracted, the pages have to be looked at). Section 3, formulas (6) to (10): the safe bound.
- C. Keil, C. Jansson, *Computational experience with rigorous error bounds for the Netlib linear programming library*
  (preprint, TU Hamburg, 2006). Section 2, Theorem 2: Jansson's lower bound with infinite simple bounds. The entry's C. Jansson, SIAM J. Optim. 14 (2004)
  914-935 was not accessible and is known here only through this paper.
- A. M. Gleixner, D. E. Steffy, K. Wolter, *Iterative refinement for linear programming* (ZIB Report 15-15; INFORMS J.
  Comput. 28 (2016) 449-464). Section 4.1: Farkas proofs. Their refinement method is not used.
- *Resolution of degeneracy using Bland's rule*, course notes of MS&E 310 (blandrule.pdf), after
  R. G. Bland, *New finite pivoting rules for the simplex method*, Math. Oper. Res. 2 (1977) 103-107 (not at hand). The proof of
  Theorem 5 in SPEC.md extends that proof to bounded variables and to phase 1.

Our own code: the reconstruction in `src/lift.rs` (`ratrecon`, `reconstruct`) and the inverse of p modulo 2^128 follow our
`engine/arith/src/zmat.rs` (`ratrecon`, `ratrecon_vec`, `solve`), changed. The calls used from the frozen crates are
the integers, rationals and word moduli of `bigint`, and the stop flag of `interrupt`.

num-rational 0.4.2 (`src/lib.rs`, the comparison and hash of `Ratio`; MIT or Apache-2.0): read, not adapted. Taken from it: that they recurse along
the continued fraction, which is why this pack compares by cross products.

The public documentation of MATLAB's `linprog` (page of R2026b, the exit flags and the Lagrangian of the output `lambda`) and the
answers of SciPy's `linprog` were used for the comparison of conventions in MERGE.md only.

No source code of any other LP, linear algebra or number theory program was read. No table of constants is used.

Run as programs only, for tests and timings: HiGHS as shipped in SciPy 1.18.1 (its `_highspy` module, called to solve
LPs and return bases), SymPy (`sympy.solvers.simplex.lpmin`, and `prevprime` in `check/run_lift.py`). Sage, named in the entry as a black box, isn't on this
machine and was not asked.
