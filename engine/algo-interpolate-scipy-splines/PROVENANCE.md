# Sources

## Read
- C. de Boor, "B(asic)-Spline Basics", author's copy, https://ftp.cs.wisc.edu/Approx/bsplbasic.pdf: definition, recurrence, derivative and integral of a B-spline series.
- C. H. Reinsch, "Smoothing by spline functions", Numer. Math. 10 (1967) 177-183, sections 3 and 4, equations (4)-(18) (copy: https://www.stat.cmu.edu/~brian/valerie/617-2022/617-2021/0%20-%20nonparametric%20methods/splines/Reinsch1967_Article_SmoothingBySplineFunctions.pdf): the band system of `Problem::solve_band`. The weights
  and lambda are arranged as in SPEC.md, section 5; the trace is derived there.
- D. Zorin, Geometric Modeling (NYU), lecture 2, "Bezier Curves and B-splines, Blossoming", https://cs.nyu.edu/~dzorin/geom04/lectures/lect02.pdf, and M. Vaitkus, arXiv:1809.07287, section 2.2: polar forms, their
  uniqueness, Bezier coefficients as polar form values. Used in `basis_integrals` and for the coefficients of `make_smoothing_spline`.
- NAG Library documentation, routine E02BEF (sections 3 and 8.3), https://extras.csc.fi/math/nag/mark21/pdf/E02/: the criterion of the smoothing fits, the strategy for the knots in words, the tolerance 0.001. Documentation only.
- C. P. H. Salas, arXiv:2007.11312, section 3, statement of the Schoenberg-Whitney theorem (as in sp.bspline's PROVENANCE.md).
- D. Bianchi, A. Buccini, M. Donatelli, S. Serra-Capizzano, "Iterated fractional Tikhonov regularization", arXiv:1412.6540, section 5: the stationary iterated Tikhonov method and its filter ((sigma^2+alpha)^n - alpha^n)/(sigma^2+alpha)^n. `damped` in bivariate.rs is this method with
  n = 5 and alpha = eps T^2; the bound for fp in SPEC.md, section 7, and the order of the rows in the QR factorization are derived there, not taken from the paper.
- SciPy's documentation of all the functions named in SPEC.md.

- M. R. Osborne, T. Prvan, "On algorithms for generalised smoothing splines", J. Austral. Math. Soc. Ser. B 29 (1988) 322-341, sections 4 and 5: a smoothing spline as a least-squares problem over the states (f, f') that orthogonal
  transformations bring to triangular form site by site (after Paige and Saunders 1977, not read), smoothing by back substitution. `Problem::solve_orthogonal` is a method of this kind. The equations of SPEC.md, section 5, were written down
  from the integral of f''^2 before this paper was compared; the backward recursion for the covariance and the trace are derived there.

- M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", ACM Trans. Math. Software 44 (2017), article 15res (copy: https://hal.science/hal-01351529v3): `dd.rs`. The sum of two doubles with its error is Algorithm 2 (Knuth, Moller), `quick` Algorithm 1 (Dekker),
  the product of two doubles Algorithm 3, the sum of two long numbers Algorithm 6, their product Algorithm 10 (relative error below 7u^2, u = 2^-53). The quotient begins like Algorithm 16 (a first quotient in doubles, its remainder) and takes two corrections instead of one. The square root is one step of Newton's method from the root in doubles, derived here.

Derived in SPEC.md, no source: joining the data at one site or point into one row (section 3), the tests that end in `Singular` with their tolerances (sections 3 and 7), the estimate for the rounding errors of the trace (section 5), the second computation for very uneven sites, its limits and the test of the values at the sites (section 5; the limits were chosen by measurement, `tools/uneven_spline.py`), the order of the rows by weight and the bound for pivots that are only rounding (section 7,
`BandQr::skip_noise`; a choice made by measurement, `tools/weights.py`), the comparison of a surface with the polynomial, the bound for the damped solution and the choice of 4 corrections (section 7), the rule for zeros that only touch at a breakpoint, when a search in doubles counts, and the fixed-point numbers of `fixed.rs` with their error count (section 6), the choice among several minima of the score (section 5), the integral formula from the polar form, the band formula for tr(I-S), the bound for large lambda, the treatment of least-squares problems without a unique solution (section 4).

## Adapted code
SciPy 1.18.1 (BSD 3-clause, LICENSE-SCIPY.txt), source distribution from PyPI. `scipy/interpolate/src/dfitpack.c` is SciPy's C translation of P. Dierckx's FITPACK.

| here | adapted from |
|---|---|
| `qr.rs`: `givens`; `BandQr::add`; `BandQr::solve`; `jumps`; `find_p`; `more_knots` | dfitpack.c, 1.18.1: fpgivs; the rotation loops of fpcurf, fppara, fpperi, fpclos; fpback, fpbacp; fpdisc; part 2 of fpcurf and fprati; part 1 of fpcurf |
| `curve.rs`: `Problem::fit`, `least_squares`, `by_interval`, `smooth`, `constant` | dfitpack.c, 1.18.1: fpcurf, fppara, fpperi, fpclos |
| `curve.rs`: `split_worst`, `add_knots`; `periodic_support`; `chord_lengths` | dfitpack.c, 1.18.1: fpknot (`middle`, for repeated sites, is not from there); fpchep; parcur |
| `curve.rs`: default s and knot limits; `univariate` | scipy/interpolate/_fitpack_impl.py and _fitpack2.py, 1.18.1 |
| `bivariate.rs`: `Bivariate::derivative`; `Axis`, `grid_*`, `rect_bivariate` | dfitpack.c, 1.18.1: pardtc; regrid, fpregr, fpgrre |
| `bivariate.rs`: `Scattered`, `surface`; `count_rank` | dfitpack.c, 1.18.1: surfit, fpsurf, fporde; the first part of fprank. Default knot limits: _fitpack_impl.py |
| `interp.rs`: `not_a_knot`, `periodic_knots`, the conditions of `Boundary` | scipy/interpolate/_bsplines.py, 1.18.1: _not_a_knot, _periodic_knots, _augknt, make_interp_spline |
| `spline.rs`: `derivative`, `antiderivative` | dfitpack.c/_fitpack_impl.py, 1.18.1: splder, splantider |
| `smooth.rs`: `bounded_minimum` | scipy/optimize/_optimize.py, 1.18.1: _minimize_scalar_bounded |
| `ppoly.rs`: `PPoly::from_spline`; layout of the coefficients, what `solve` returns | scipy/interpolate/_interpolate.py and _ppoly.pyx, 1.18.1; the root finder is not theirs |

Read, not adapted: the rest of `_bsplines.py` (BSpline.integrate, make_lsq_spline, make_smoothing_spline and its GCV: what is computed, for the comparison), dfitpack.c splev, splder, sproot, bispev, dblint, fpchec (what is returned at the ends and outside).

## Tables and fixed numbers
No tables of constants in src/. tests/values/mod.rs is written by check/make_values.py: REF_* by check/reference.py (mpmath, 50 digits), SCIPY_* by SciPy 1.18.1; for continued fits (SCIPY_ON*) by the function parcur of its compiled module `_fitpack`, called with iopt = 0 and then 1.

## Asked as black boxes
SciPy 1.18.1 with NumPy 2.5.1 (tools/, check/make_values.py), and its file dfitpack.c compiled with gcc, for continued fits and, with one test added, for the knots on grids (tools/grid_knots.py). mpmath in check/. No GPL or LGPL program was run and none of
their sources was seen; R was not used.

## Known by title or abstract only; nothing rests on having read them
- P. Dierckx, "An algorithm for smoothing, differentiation and integration of experimental data using spline functions", J. Comput. Appl. Math. 1 (1975) 165-184; "A fast algorithm for smoothing data on a rectangular grid while using spline functions",
  SIAM J. Numer. Anal. 19 (1982) 1286-1304; "An algorithm for surface-fitting with spline functions", IMA J. Numer. Anal. 1 (1981) 267-283; "Curve and Surface Fitting with Splines", Oxford 1993.
- M. F. Hutchinson, F. R. de Hoog, "Smoothing noisy data with spline functions", Numer. Math. 47 (1985) 99-106; F. R. de Hoog, M. F. Hutchinson, "An efficient method for calculating smoothing splines using orthogonal transformations", Numer. Math. 50 (1987) 311-319.
- C. de Boor, "Total positivity of the spline collocation matrix", Indiana Univ. Math. J. 25 (1976) 541-551; C. de Boor, R. DeVore, "A geometric proof of total positivity for spline interpolation", Math. Comp. 45 (1985) 497-504.
- G. Wahba, "Spline Models for Observational Data", SIAM 1990.
- I. J. Schoenberg, A. Whitney, "On Polya frequency functions III", Trans. AMS 74 (1953) 246-259.
