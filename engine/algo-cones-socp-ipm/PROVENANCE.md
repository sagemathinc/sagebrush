# Provenance

No source code of any solver or sparse matrix library was read. In particular ECOS, CVXOPT, SuiteSparse (AMD, LDL,
CHOLMOD), SCS, Clarabel and HiGHS were not opened. All code was written from the texts below. No tables of constants.

| Source | Read | Used in |
|---|---|---|
| L. Vandenberghe, *The CVXOPT linear and quadratic cone program solvers*, report, March 20, 2010 (coneprog.pdf) | Sections 1 to 4.2, 6, 7, 8.1, 8.2 | `src/ipm.rs` (`run`: starting point 7.3, steps 7.1, elimination 7.4), `src/cone.rs` (`Scaling::update` 4.1 and 4.2, `max_step` 8.1 and 8.2) |
| A. Domahidi, E. Chu, S. Boyd, *ECOS: An SOCP solver for embedded systems*, European Control Conference 2013 (web.stanford.edu/~boyd/papers/pdf/ecos_ecc.pdf) | Sections II to V | `src/cone.rs` (`mul`, `div`, `ldiv`: equations 14 to 16), `src/ipm.rs` (`Kkt`: idea of the sparse form, regularisation, refinement; the splitting used is our own, SPEC.md Section 4), `src/ldl.rs` (`PivotRule`), `check/bench.py` (`portfolio`: problem 17) |
| E. D. Andersen, C. Roos, T. Terlaky, *On implementing a primal-dual interior-point method for conic quadratic optimization*, preprint of December 18, 2000 of Math. Programming 95 (2003) 249-277 (optimization-online.org/2000/12/245) | Section 2 (weak duality, homogeneous model, Lemma 2.1), Section 6 (starting and stopping) | background of the statuses in SPEC.md |
| R. J. Vanderbei, *Symmetric quasidefinite matrices*, SIAM J. Optim. 5 (1995) 100-113 (vanderbei.princeton.edu/tex/myPapers/sqd6.pdf) | statement of Theorem 2 | existence of the LDL' in `src/ldl.rs` |
| T. A. Davis, S. Rajamanickam, W. M. Sid-Lakhdar, *A survey of direct methods for sparse linear systems*, technical report (people.engr.tamu.edu/davis/publications_files/survey_tech_report.pdf) | opening of Section 4, Section 4.1 (elimination tree), Section 4.2 (row and column counts; the simple O(\|L\|) count by row subtrees) | `src/ldl.rs` (elimination tree, column counts) |
| Y.-H. Chang, A. Buluc, J. Demmel, *Parallelizing the Approximate Minimum Degree Ordering Algorithm: Strategies and Evaluation*, arXiv:2504.17097 | Sections 2.1 to 2.4 with Algorithm 2.1, which describe the method of P. Amestoy, T. Davis, I. Duff, *An approximate minimum degree ordering algorithm*, SIAM J. Matrix Anal. Appl. 17 (1996) 886-905 (this one was not available to us and not read) | `src/order.rs` |
| D. Ruiz, *A scaling algorithm to equilibrate both rows and columns norms in matrices*, RAL-TR-2001-034 | abstract, Section 2 with Algorithm 2.1 (rows and columns divided at the same time by the square roots of their largest entries) and the test (2.3) | `src/scale.rs`. Our own: one factor for all rows of a cone, the end after 12 steps or when every norm is between 2^-0.5 and 2^0.5, the rounding to powers of two |
| T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988 (tuhh.de/ti3/paper/rump/OgRuOi05.pdf) | Algorithms 3.1 and 3.5 | `src/dd.rs` |

Our own, without a source: the splitting of W^2 and refinement on W z (SPEC.md Section 4, with proof), the supernodal
organisation of `src/ldl.rs` (merging rule, dense updates), the membership test and the statements 1 to 6 of SPEC.md
Section 5, the limit for each row and column, the stopping rules when there is no progress.

`check/trace.py`, which computes the fixed numbers of the tests, was written from SPEC.md and the CVXOPT report (Sections 4.1, 4.2, 7) and
uses mpmath; the other fixed numbers are derived by hand in the tests.

Not read although named in the entry: Y. E. Nesterov, M. J. Todd, *Primal-dual interior-point methods for self-scaled
cones*, SIAM J. Optim. 8 (1998) 324-364; its scaling was taken from the two reports above.

## Black boxes (only called)
SciPy 1.18.1: `scipy.optimize.linprog` (HiGHS, `highs`, `highs-ds`, `highs-ipm`) and `minimize(method="SLSQP")`, in
`check/compare.py`, `check/run_check.py` (part 5) and `check/bench.py`; `scipy.optimize.nnls` and `numpy.linalg.lstsq` in `check/accuracy.py`. NumPy 2.5.1 and `scipy.sparse` build the test problems. SCS, CVXR and Octave are
named in the entry but not installed here, and were not used.
