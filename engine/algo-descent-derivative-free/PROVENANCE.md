# Provenance

## Papers read (text by text; no wording and no code copied)
| source | sections used | for |
|---|---|---|
| M. J. D. Powell, *The BOBYQA algorithm for bound constrained optimization without derivatives*, report DAMTP 2009/NA06, 2009 | all | `quadratic.rs`, `trsbox.rs`; equation numbers in the comments are the report's |
| J. C. Lagarias, J. A. Reeds, M. H. Wright, P. E. Wright, *Convergence properties of the Nelder-Mead simplex method in low dimensions*, SIAM J. Optim. 9 (1998) 112-147 | section 2 (Algorithm NM, tie rules), from an excerpt of the pages 112, 115-117, 146-147 | `neldermead.rs`, `replay` in check/check_properties.py |
| K. I. M. McKinnon, *Convergence of the Nelder-Mead simplex method to a nonstationary point*, SIAM J. Optim. 9 (1998) 148-158 | section 3, equation (3.1) | test function, known failure |
| T. G. Kolda, R. M. Lewis, V. Torczon, *Optimization by direct search: new perspectives on some classical and modern methods*, SIAM Review 45 (2003) 385-482 | Algorithms 3.2, 8.1, 8.2; sections 3, 8.2; Theorems 3.11, 8.3, 8.10, 8.11 | `pattern.rs` (forcing, conforming directions, cut steps), the quoted convergence claim |
| C. Audet, S. Le Digabel, C. Tribes, *Dynamic scaling in the mesh adaptive direct search algorithm for blackbox optimization*, GERAD G-2014-16 | section 3.4 | poll basis from a Householder matrix of a direction, rounded to the mesh |
| T. M. Ragonneau, *Model-based derivative-free optimization methods and software*, thesis, arXiv 2210.12018 | section 3.2.2 (description of COBYLA), Algorithms 4.3 and 5.5 | `linear.rs`: penalty parameter, two-stage subproblem |
| T. M. Ragonneau, Z. Zhang, *PDFO: a cross-platform package for Powell's derivative-free optimization solvers*, arXiv 2302.13246 | description of COBYLA | background |
| C. Cartis, J. Fiala, B. Marteau, L. Roberts, *Improving the flexibility and robustness of model-based derivative-free optimization solvers*, arXiv 1804.00154 | section 2 | `least_squares`: Gauss-Newton model from linear interpolation of residuals |
| J. J. More, S. M. Wild, *Benchmarking derivative-free optimization algorithms*, ANL/MCS-P1471-1207 | section 2 (convergence test, performance and data profiles) | check/run_mgh.py |
| J. J. More, S. M. Wild, *Estimating computational noise*, ANL/MCS-P1721-0210 | section 3, Table 3.1 | `noise.rs`; the seven values of the table are in tests/options.rs |
| J. J. More, B. S. Garbow, K. E. Hillstrom, *Testing unconstrained optimization software*, ANL-AMD-TM-324 (1978) | section 3 | MGH functions, starts and minima in check/problems.py and tests/fixed.rs (data of Bard and Kowalik-Osborne included) |
| K. Schittkowski, *An updated set of 306 test problems for nonlinear programming with validated optimal solutions*, report (2009) | table of optima | Hock-Schittkowski optima |
| R. J. Vanderbei, AMPL transcriptions of the Hock-Schittkowski problems (vanderbei.princeton.edu) | problem statements | Hock-Schittkowski functions in check/problems.py, written anew |

The corrections of rounding errors in `pattern.rs` (`settle`), the generators from V = Q R, the rule for equal generators and the units (powers of two) of `trsbox`, `linear.rs` and `Ev::set_unit` are elementary linear algebra derived in the comments; no source was used.

## Papers named in the entry that could NOT be obtained
- Powell's COBYLA chapter (1994): replaced by Ragonneau's published description. The geometry constants 2.1 and 1/4 are ours, not Powell's.
- Gao and Han (2012): the four adaptive coefficients come from SciPy's file and documentation.
- Powell (1964): the method comes from SciPy's file.
- Nelder and Mead (1965), Audet and Dennis (2006), Conn, Scheinberg and Vicente (2009), Goldfarb and Idnani (1983), OrthoMADS (Abramson et al. 2009): not read. The projection in `la.rs` is of the dual active-set
  kind known under the names Goldfarb and Idnani; we have no text for it, so SPEC.md justifies its answer by the optimality conditions, not by the paper.
- The radical inverse (Halton) and the Illinois rule for roots are used from their definitions, stated in the code comments; the paper by Audet, Le Digabel and Tribes names Halton's sequence.

## Adapted code
SciPy 1.18.1, BSD-3-Clause, `LICENSE-SCIPY.txt`. The file scipy/optimize/_optimize.py starts with a notice of its own (Travis E. Oliphant), which stands in that licence file and at the head of the two source files:
- `nelder_mead` (`run`, `step`, initial simplex in src/neldermead.rs): adapted from scipy/optimize/_optimize.py, 1.18.1, `_minimize_neldermead`.
- `powell`, `run`, `line`, `brent`, `bounded` (src/powell.rs): adapted from scipy/optimize/_optimize.py, 1.18.1, `_minimize_powell`, `_linesearch_powell`, `_line_for_search`, `bracket`, `Brent.optimize`, `_minimize_scalar_bounded`. `shorten` and the rule that every direction must be tested (`line`, `run`) are ours.
  The power-of-two unit in the replacement test, `Stalled` when no other finite value was seen, and staying at x after a line search that is not lower are ours.

The collapse test, confirmation and restarts of `nelder_mead` are ours.
The three rules of `minimize_constrained` for a flat model of f and for a penalty parameter from the values (`Move::flat`, `insist` and `overshoot` in src/linear.rs), and the status when the result lies far from the end of the run
(`Ev::strays`), are ours too; no source was used.

## Documentation read for MERGE.md (conventions and defaults only)
SciPy 1.18.1: the texts of `scipy.optimize.show_options` for Nelder-Mead, Powell, COBYLA, COBYQA. MathWorks help pages `fminsearch`, "Optimizing Nonlinear Functions", `patternsearch`.
R manual page `optim` (package stats); help pages `bobyqa` (minqa 1.2.7) and `cobyla` (nloptr 2.1.1). No program of MATLAB or R was run and no source of them was read.

## Not read
- The source of COBYQA, COBYLA/PRIMA and PDFO (also the parts inside SciPy), of Py-BOBYQA and DFO-LS (GPL), of NLopt, and of any GPL or LGPL program. MATLAB: nothing used.

## Black boxes
SciPy 1.18.1 (`minimize` with Nelder-Mead, Powell, COBYLA, COBYQA, SLSQP; `linprog`, `lsq_linear`, `least_squares`, `nnls`) and NumPy 2.5.1 were run by check/. The numbers in tests/data/mod.rs were written by check/make_fixed.py; each one says whether it comes
from exact fractions, NumPy or SciPy. tests/pins.rs holds values of our own runs and says so. Neither NLopt nor MATLAB was available.
