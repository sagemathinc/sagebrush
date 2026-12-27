# Sources

Clean room: no source of Sage, PARI, Magma, GAP, FLINT, GMP, Singular, M4RI, R or any GPL/LGPL program was read or run. No
MATLAB code was read; its documentation was.

## Read and used

| source | used for |
|---|---|
| J. J. More, *The Levenberg-Marquardt algorithm: implementation and theory*, Argonne report 1977 (OSTI 7256021; the text of Lecture Notes in Math. 630), sections 3-6 | `lm.rs`: scaling, trust radius, Hebden iteration with its safeguards |
| M. K. Transtrum, J. P. Sethna, *Improvements to the Levenberg-Marquardt algorithm for nonlinear least-squares minimization*, arXiv 1201.5885, geodesic acceleration | `lm.rs::acceleration`, the bound 2 abs(a)/abs(v) <= 0.75, the step h = 0.1 |
| D. P. O'Leary, B. W. Rust, *Variable projection for nonlinear least squares problems* (authors' version, cs.umd.edu) | `fit.rs::Projected`: Golub-Pereyra derivative and Kaufman's approximation |
| P. T. Boggs, J. E. Rogers, *Orthogonal distance regression*, NISTIR 89-4197 | `odr.rs`: the problem and the elimination of the shifts; our closed form is derived in SPEC.md, 8 |
| P. T. Boggs, R. H. Byrd, J. E. Rogers, R. B. Schnabel, *User's reference guide for ODRPACK version 2.01*, NISTIR 4834, sections 1.B and 2.C | the penalty for implicit models; the ellipse data and result |
| C. A. Cantrell, *Technical note: Review of methods for linear least-squares fitting of data ...*, Atmos. Chem. Phys. 8 (2008) 5477, tables 1 and 2 | Pearson's data with York's weights, and the published slope, intercept and errors |
| J. J. More, B. S. Garbow, K. E. Hillstrom, *Testing unconstrained optimization software*, Argonne report (OSTI 6650344), problems 17 and 19 | Osborne 1 and 2: data, starts, minima. Typed from a scan: y_5 = 0.925 of Osborne 1 is damaged there; the published minimum is reproduced with it |
| J. Demmel, K. Veselic, *Jacobi's method is more accurate than QR*, LAPACK Working Note 15 | `linalg.rs::svd`, one-sided Jacobi |
| A. B. Owen, *A randomized Halton algorithm in R*, arXiv 1706.02808, text only, the definition of the sequence | `multi.rs::halton`; the R code in the paper was not used |
| F. O. de Franca, G. Kronberger, *Prediction intervals and confidence regions for symbolic regression models based on likelihood profiles*, arXiv 2209.06454 | the profile t function (they give Bates and Watts' definition) |
| NIST/SEMATECH e-Handbook, 1.3.5.13 (runs test), 4.4.4.6 (lack of fit) | `infer.rs::runs`, `lack_of_fit` |
| NIST Statistical Reference Datasets, Nonlinear Regression, the 27 files | `tests/common/strd_data.rs`, written by `check/make_strd.py` |
| SAS/STAT and SAS/ETS documentation (NLIN, MODEL: convergence criteria), Minitab, *Methods and formulas for nonlinear regression* | the relative offset of Bates and Watts and its usual tolerance |
| MathWorks documentation pages `robustfit`, `nlpredci` | tuning constants 1.345, 2.385, 4.685 and 0.6745; which kinds of band users expect (that page gives no critical values: ours are derived in SPEC.md, 7) |

The exact law of the number of runs, the simultaneous bounds, the reflectors of the QR (`linalg.rs::qr`), the reweighting of robust rows and the even parts of the
continued fractions are derived in SPEC.md. The search for the difference steps with its estimate of the errors of the values (`model.rs`), the test whether rounding
errors explain a gradient (`lm.rs::explained`), the use of the estimated errors in the rank decision (`lm.rs::rank`), the search for constrained minima with their certificates in the profile (`infer.rs`) and the
test for equal minima (`multi.rs`) are our own, described in SPEC.md, 1, 3, 5, 6 and 10; no source was used for them.

## Permissively licensed code

* statsmodels 0.15.0 (BSD 3-clause, `LICENSE-STATSMODELS.txt`):
  * `fit.rs::m_estimator` is adapted from `statsmodels/robust/robust_linear_model.py` (covariance `H1`); `fit.rs::mad`
    follows its scale about zero.
  * `statsmodels/regression/linear_model.py` (definitions HC0 to HC3) and `statsmodels/tools/eval_measures.py`
    (`aicc`, infinite without room): read, not adapted; the definitions were taken.
* SciPy 1.18.1: called in `check/`, its source was not read for this pack. The names and formulas of the losses soft L1, Huber and
  Cauchy are those of the documentation of `scipy.optimize.least_squares`.

## Our own code

`lib/scipy/_lsq.py`, `_minpack.py` and `lib/_matlab_optim.py` were looked at to see what exists. Nothing was taken.

## Named in the entry, not obtained

Bates and Watts 1988; Seber and Wild 1989; Golub and Pereyra 2003; York 1966; Boggs, Byrd and Schnabel 1987. Their
content was used only as far as the sources above give it. Of Spiess and Neumeyer, *An evaluation of R2 as an inadequate
measure for nonlinear models*, BMC Pharmacology 10:6 (2010), only search excerpts were seen; it stands behind `R2_WARNING`.

## Black boxes asked

SciPy 1.18.1 (`scipy.stats`, `curve_fit`, `odr`, `optimize`), statsmodels 0.15.0 (`RLM`), mpmath. See `check/`. `check/make_merge.py` uses mpmath alone, for the numbers of `tests/merge.rs`.

For the comparison in MERGE.md the public documentation of R (`nls`, `confint`, `profile.nls`) and MATLAB (`nlparci`, `nlpredci`, `runstest`, `MultiStart`, `robustfit`) was read, no code.
