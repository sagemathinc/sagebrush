# Sources

Read:
- C. de Boor, "B(asic)-Spline Basics" (1986/87), the author's copy, https://ftp.cs.wisc.edu/Approx/bsplbasic.pdf. Section 2 (definition and
  recurrence (2.1)-(2.4)), (4.6) (partition of unity), (6.3) (the right end point), section 10 (derivative).
- C. P. H. Salas, "Solving Schroedinger's equation by B-spline collocation", arXiv:2007.11312, section 3: the statement of the Schoenberg-Whitney theorem used here
  (B_i(x_i) non-zero for all i).
- LAPACK Users' Guide, "Band Storage", https://www.netlib.org/lapack/lug/node124.html.
- NIST Digital Library of Mathematical Functions, https://dlmf.nist.gov: 3.5(vi), (3.5.30)-(3.5.32) (Gauss points and weights from the Jacobi matrix, after Golub and Welsch 1969, which was not
  opened), and Table 18.9.1 (recurrence of the Legendre polynomials; monic form beta_j = j^2/(4j^2-1)). `tools/make_gauss.py`, `rule`, is written from these; mpmath's `eigsy` does the computation.
  It replaces a Newton iteration of round 1, for which no source had been recorded; the table is the same, byte for byte.

- L. Grigori, "Dense LU factorization and its error analysis", lecture slides (UPMC, 2016), https://who.rocq.inria.fr/Laura.Grigori/TeachingDocs/UPMC_Master2/Slides_Spr2016/DenseLU.pdf, slides 22 and 23:
  (A + dA) x = b with |dA| <= g(3n) |L| |U| for the computed factors, with its proof; the bound SPEC.md, point 6, quotes. The slides give it as Theorem 9.4 of N. J. Higham, "Accuracy and Stability of Numerical Algorithms",
  2nd ed., SIAM 2002 (not opened).

## Adapted code
From SciPy 1.18.0 (BSD 3-clause, full text in LICENSE-SCIPY.txt), source distribution on PyPI:
- `Knots::fill`, and the same recurrence inside `Knots::gram`: adapted from `_deBoor_D` in `scipy/interpolate/src/__fitpack.cc`, 1.18.0.
- `Design::normal`: adapted from `norm_eq_lsq` in the same file, 1.18.0 (order of the products).
- Read, not adapted: `_find_interval`, `data_matrix`, `_coloc_matrix` of that file and `scipy/interpolate/_bsplines.py`: what is returned for which arguments, for the comparison.

From LAPACK 3.12.0 (modified BSD, full text in LICENSE-LAPACK.txt), https://github.com/Reference-LAPACK/lapack:
- `Band::factor`: adapted from `SRC/dgbtf2.f`, 3.12.0. The scaling of the rows before it (row equilibration by powers of 2, SPEC.md, "Scaled rows") was written here from its definition; the check review of round 2 proposed it. `BandLu::solve`: adapted from `SRC/dgbtrs.f` and, for the triangular loop, `BLAS/SRC/dtbsv.f`, 3.12.0.
- `SymBand::cholesky`: adapted from `SRC/dpbtf2.f`, 3.12.0. `BandChol::solve`: adapted from `SRC/dpbtrs.f` and `BLAS/SRC/dtbsv.f`, 3.12.0.
- How this came about: round 1 said "written from the definitions". Its author had opened only the page on band storage, not these files. Compared afterwards, the four routines follow
  the steps of LAPACK's, in part with its names, so they are treated as adapted. Different here: one division per entry instead of a product with the reciprocal, errors for a zero or non-finite pivot,
  no transposed solve, one right-hand side at a time.

Known by title only; the full texts were not available and nothing here rests on having read them:
- C. de Boor, "On calculating with B-splines", J. Approximation Theory 6 (1972) 50-62.
- M. G. Cox, "The numerical evaluation of B-splines", J. Inst. Maths Applics 10 (1972) 134-149.
- C. de Boor, "A Practical Guide to Splines", Springer (1978; revised 2001) (BSPLVB, BSPLVD, BANFAC, BCHFAC).
- I. J. Schoenberg, A. Whitney, "On Polya frequency functions III", Trans. AMS 74 (1953) 246-259.
- C. de Boor, "Total positivity of the spline collocation matrix", Indiana Univ. Math. J. 25 (1976) 541-551.

Asked as black boxes: SciPy 1.18.0, later 1.18.1, with NumPy 2.5.1 (`BSpline.design_matrix`, `make_interp_spline`, `BSpline.integrate` and the
compiled `_dierckx` functions) for the recorded results in `tests/data/scipy.txt` (made by `tools/make_scipy.py`) and the comparisons `tools/compare_scipy.py` and `tools/end_conditions.py` (the latter computes its exact splines from the definitions in SPEC.md);
mpmath as said above.

`tests/data/exact.txt` is written by `tools/make_exact.py`: rational arithmetic (Python's `fractions`) on the definitions in SPEC.md, no library asked. The integrals of the cubic B-spline with
equal knots in `tests/values.rs` (151/315, 397/1680, 1/42, 1/5040) follow from the same definition.

`tools/` and the twin in Python belong to the pack as it was developed; they are not in this folder.
