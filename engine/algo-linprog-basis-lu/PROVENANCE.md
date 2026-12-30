# Provenance

All code in this pack was written for it. No source code of any LU or simplex package was read. No table of constants is used.

## Read
- J. A. J. Hall, K. I. M. McKinnon, *Hyper-sparsity in the revised simplex method and how to exploit it*, preprint of October 8,
  2002 (published in Comput. Optim. Appl. 32 (2005) 259-283). Sections 2.1, 4.2 and 4.4: sparse forward solves, the
  Gilbert-Peierls search and its drawback when the result is dense (hence our stop after a budget), factors stored
  by rows for sparse backward solves.
- Q. Huangfu, J. A. J. Hall, *Novel update techniques for the revised simplex method*, report ERGO-13-001, 2013 (Comput. Optim.
  Appl. 60 (2015) 587-608). Section 2.1, equations (11) to (13) and figure 1: the Forrest-Tomlin update, as `src/update.rs` does it.
- R. Luce, J. Duintjer Tebbens, J. Liesen, R. Nabben, M. Groetschel, T. Koch, O. Schenk, *On the factorization of simplex basis
  matrices*, ZIB-Report 09-24, July 2009, https://opus4.kobv.de/opus4-zib/files/1139/ZR_09_24.pdf. Section 3.2: peeling singletons, the nucleus; sections 1 and 4.3: dynamic Markowitz pivoting on
  current row and column counts. Section 3.1 cites, for the least number of entries in the factors, M. Yannakakis, *Computing the minimum fill-in is NP-complete*, SIAM J. Algebraic Discrete Methods 2 (1981) 77-79, which was not read.
- M. Saunders, *Notes 7: LUSOL, a basis factorization package*, Stanford MS&E 318 / CME 338, 2018. Sections 3.1 and 3.2: search by
  increasing counts, the merit (r_i - 1)(c_j - 1), threshold partial pivoting, dependent columns. The LUSOL source was not read.
- G. Marsaglia, *Xorshift RNGs*, J. Statistical Software 8 (2003), issue 14. Section 3: the 64-bit generator with the shifts 13, 7, 17. It makes
  the signs of the probe vector (`probe` in `src/solve.rs`) and those in the second look (`look` in `src/second.rs`), and the random numbers of the tests and examples. The seeds are ours.

## Known only through others
- J. J. H. Forrest, J. A. Tomlin, Math. Programming 2 (1972) 263-278: through Huangfu and Hall, section 2.1.
- U. H. Suhl, L. M. Suhl, ORSA J. Computing 2 (1990) 325-335: the abstract, and through Luce et al. The limit of 4 searched lines is
  from the entry.
- J. R. Gilbert, T. Peierls, *Sparse partial pivoting in time proportional to arithmetic operations*, Cornell TR 86-783 (SIAM J. Sci.
  Stat. Comput. 9 (1988) 862-874): the abstract, and through Hall and McKinnon, section 4.2.
- A. Koberstein, PhD thesis, Paderborn 2005: not read. The library's site answers programs with a browser check.
  Thresholds that the entry took from it are the entry's.

## Our own
The rounding argument for the residual test (SPEC.md; gamma_k = ku/(1 - ku) is the usual notation), the magnitude g_ij in the rank
decision (first-order propagation of the uncertainties of a_ij, a_rj, a_ic and p through a_ij - (a_ic / p) a_rj, by maxima), the second look at rejected entries (SPEC.md has the argument), the magnitudes that decide `ZeroPivot`, the uncertainty of alpha_p
(SPEC.md has its proof), the probe that raises tau, `slack_repair`.

## Black boxes
SciPy 1.18.1 `scipy.sparse.linalg.splu` (SuperLU), called by `check/check.py` and `check/bench.py` for solutions, entry counts and times.
NumPy for a condition number. Not read. The numbers of `tests/fixed.rs` come from `check/fixed.py`, which uses only Python's `fractions`.

## The kernel (engine/algos-linprog/src/basis_lu.rs)
Written for Sagebrush. Its test of a solution, |r_i| beside |a_i| + sum |b_ij x_j|, with the row's sum times the largest |x_j| added where these terms are
no more than rounding, is the published one of M. Arioli, J. W. Demmel, I. S. Duff, *Solving sparse linear systems with sparse backward error*,
SIAM J. Matrix Anal. Appl. 10 (1989) 165-190; used as commonly stated, the paper was not at hand.
