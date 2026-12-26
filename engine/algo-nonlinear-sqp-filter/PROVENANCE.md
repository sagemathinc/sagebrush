# Sources

Read for this pack (the authors' or publishers' public copies, unless said otherwise):
- R. Fletcher, S. Leyffer, P. Toint, *A brief history of filter methods*, preprint ANL/MCS-P1372-0906, 2006 (perso.unamur.be/~phtoint/pubs/TR06-04.pdf). Used: section 2 (domination, filter), 2.1 with (2.1)-(2.3),
  Definition 2.1 and Algorithm 1 (envelope with the new h, sufficient reduction, restoration phase, no entries with h = 0), 2.1.3 (the global convergence statement quoted in SPEC.md), 2.1.4 (Maratos example with its start,
  second-order correction, what is known about local convergence). `src/filter.rs`, `src/solver.rs`.
- R. Fletcher, N. I. M. Gould, S. Leyffer, Ph. L. Toint, A. Wächter, *Global convergence of a trust-region SQP-filter algorithm for general nonlinear programming*, SIAM J. Optim. 13 (2002) 635-659
  (pure.unamur.be). Used: sections 2.1 to 2.3, Algorithm 2.1, conditions (2.19) and (2.20) with psi = 2, the remarks on the radius and on the restoration procedure. `src/solver.rs`.
- R. Herzog, *Nonlinear Optimization*, lecture notes, Heidelberg, 1 July 2023: section 11 (local SQP method, Definition 11.12, Corollary 11.15). Quoted in SPEC.md.
- A. J. Joshy, J. T. Hwang, *OpenSQP*, arXiv:2512.05392, equations (2) to (4), and N. I. M. Gould, D. P. Robinson, *A second derivative SQP method: local convergence*, Oxford report NA-08/21 (2008), (2.10) to (2.12):
  Powell's damped BFGS formula, which both take from Powell (1978). `bfgs` in `src/solver.rs`.
- W. Gander, *Algorithms for the QR-decomposition*, Research Report 80-02, Seminar für Angewandte Mathematik, ETH Zürich, 1980, retyped 2003 (people.inf.ethz.ch/gander/papers/qrneu.pdf), section 7: QR decomposition
  by Householder matrices, with the sign of the diagonal of R that avoids cancellation. `Qr` in `src/linalg.rs`, with vectors of length 1 instead of sqrt 2. The programs in the appendix of the report were not used.
- N. J. Higham, *Cholesky factorization*, MIMS EPrint 2008.116, 2008, sections "Computation" (the equations for the factor, the two triangular solves) and "Semidefinite Matrices"
  (running the factorisation as the test for a positive definite matrix). `cholesky`, `cholesky_solve`, and the test in `curved`, in `src/linalg.rs`.
- M. Benzi, G. H. Golub, J. Liesen, *Numerical solution of saddle point problems*, Acta Numerica 14 (2005) 1-137 (page.math.tu-berlin.de/~liesen/Publicat/BenGolLie05.pdf), section 6: the null space method
  (particular solution, reduced system (6.1), then the multipliers) and the orthonormal null basis from the QR factorisation of the transposed constraints. `equations` and `Qr::reduced` in `src/linalg.rs`.

Not obtained, so nothing here rests on having read them: Fletcher, Leyffer, *Nonlinear programming without a penalty function* (2002); Fletcher, Leyffer, Toint, *On the global convergence of a filter-SQP algorithm* (2002);
Nocedal, Wright, *Numerical Optimization*; Powell (1978); Hock, Schittkowski (1981). The first two are known through the survey and the paper above.

Own choices, without a source and without a theorem: the constants (the entry gives 0.999, 1e-3, 0.1), the bound 10 max(1, h(x0)), first and smallest radius, the scaling `q'q/s'q` of the first BFGS matrix, the restoration subproblem with one variable for each row and
the Hessian of `-nu'c`, the allowances for rounding errors, trial steps from answers the quadratic programming solver does not vouch for, the diagonal replacement of W, the rule for `strict`.
In `src/linalg.rs` also: the thresholds for dependent columns and for pivots, leaving out dependent columns, applying the reflections to W from both sides at once. No program was followed. The first version of that file was written
without a source beside it; the three named above were looked up in round 3 and compared with the code.

# Test data
`check/hs.jsonl`: 91 problems of Hock and Schittkowski's collection: formulas, starts and bounds as in the AMPL files hs001.mod to hs119.mod at vanderbei.princeton.edu/ampl/nlmodels/hs (they name the book, with pages, and carry no licence text),
turned into our own form by a script; no text of the files is in the pack. Left out are the 24 of the 115 files that need sets, further variables, special functions or tables the script does not read. Column `best`: the objective values in the table of
K. Schittkowski, *An updated set of 306 test problems for nonlinear programming with validated optimal solutions*, user's guide, 15 April 2008 (optimization-online.org/2009/11/2460). HS15 and HS84 are scaled differently there (factors 100 and 1e5). HS2 has no usable value there.
`tests/fixed.rs`: closed forms where shown; the other digits, also those of the repeated equation, come from `check/fixed_values.py` (Newton's method in mpmath, 40 digits), and those from `restoration_by_hand` on are worked out by hand in the comments. They agree with the values in the entry: 17.0140173, 1/9, -44, 680.6300573.
The generators xorshift and splitmix in the tests are the usual public ones.

# Code
No code was adapted from any program, and no source of another nonlinear programming solver was read (one search result page mentioned a Rust crate with a BFGS file; it was not opened). The quadratic programs are solved by our pack `nu.qp-active-set` through its public functions.

# Black boxes
In `check/` only, called and not read: NumPy, SymPy, mpmath, and SciPy's `minimize` with SLSQP and trust-constr, and its `linprog` with HiGHS. Octave is not on this machine. R was not used.
