# Sources
Each paper below was opened and the code compared with it, step by step.

- H.-T. Lin, C.-J. Lin, R. C. Weng, A Note on Platt's Probabilistic Outputs for Support Vector Machines, Machine Learning 68 (2007) 267-276, authors' version, https://www.csie.ntu.edu.tw/~cjlin/papers/plattprob.pdf.
  Problem (2) with Platt's targets; section 2.2, Algorithm 1 and its condition (3) with the factor 0.0001 and halving: `minimum` in src/sigmoid.rs. Theorem 1 (convexity). Section 3.2, formulas (5) and (6), log1p (its footnote 1), and the two forms of p by the sign of the margin: `pass` and `probabilities`.
  Not from it: the choice of a centre, the bound and the end by the bound, steps without a comparison near the minimum, sigma left out. Appendix C (its code) was not followed.
- F. M. T. A. Busing, Monotone Regression: A Simple and Fast O(n) PAVA Implementation, J. Stat. Software 102 (2022), Code Snippet 1, doi:10.18637/jss.v102.c01. Section 2: pooling; blocks kept apart and expanded at the end (its point 1, "postponed"); one value up, then all violations down (its variant 2(b), attributed there to Kruskal 1964).
  `push` in src/isotonic.rs is that variant, not Busing's own Algorithm 1 (k-up-k-down). It carries sums instead of means, in double-double, and pools equal means too. The package named in the paper was not read.
- B. Zadrozny, C. Elkan, Transforming Classifier Scores into Accurate Multiclass Probability Estimates, KDD 2002, 694-699, doi:10.1145/775047.775151 (read as a course handout at cs.columbia.edu). Isotonic regression by PAV for scores of two classes; one-against-all with normalisation: src/multi.rs.
- C. Guo, G. Pleiss, Y. Sun, K. Q. Weinberger, On Calibration of Modern Neural Networks, ICML 2017, https://arxiv.org/abs/1706.04599. Section 2, equations (3) and (5): expected and maximum calibration error, `calibration_curve`. Section 4: equation (9), temperature scaling, and that the predicted class does not change.
- M. Joldes, J.-M. Muller, V. Popescu, Tight and Rigorous Error Bounds for Basic Building Blocks of Double-Word Arithmetic, ACM TOMS 44 (2017), article 15res, read as HAL hal-01351529v3 (numbers of that version).

| Function in src/util.rs | Source there |
|---|---|
| `fast_two_sum` | Algorithm 1 (Fast2Sum) |
| `two_sum` | Algorithm 2 (2Sum) |
| `two_product` | Algorithm 3 (Fast2Mult), with the standard library's fused multiply-add |
| `Two::plus` | Algorithm 4 (DWPlusFP), Theorem 2.2 |
| `Two::add` | Algorithm 6 (AccurateDWPlusDW), Theorem 3.1 |
| `Two::times` | Algorithm 7 (DWTimesFP1), Theorem 4.1 |
| `Two::over` | Algorithm 17 (DWDivDW2), Theorem 7.1; its high part is returned |

An earlier draft had a shorter quotient without a source; it was replaced by Algorithm 17.
check/ uses none of these: it adds exactly, in fixed point integers.

# Permissively licensed source
- NumPy 2.5.1 (BSD-3-Clause). **`percentile` in src/curve.rs: adapted from numpy/lib/_function_base_impl.py, NumPy 2.5.1**, `percentile`, `_quantile`, `_get_indexes` and `_lerp`: the division by 100, the virtual index (n - 1) q, and the interpolation from the nearer end.
  The edges i (1/m) in src/curve.rs follow `linspace` in numpy/_core/function_base.py. check/src/lib.rs, `check_curve`, repeats both formulas, for they define the convention `ScikitLearn`; so check/Cargo.toml names BSD-3-Clause too. Licence: LICENSE-NUMPY.txt.
- scikit-learn 1.9.1 (BSD-3-Clause): sklearn/calibration.py, sklearn/isotonic.py, sklearn/_isotonic.pyx, read, not adapted. Taken from them are conventions: weight sums in Platt's targets and the start; weights 0 dropped, order by x then y, clipping after the fit, thresholds left out between equal values, one threshold as a constant, the direction by Spearman's correlation;
  logits (-z, z) and ln(p + 1e-12) (here gaps between them by ln(1 + x), our own form), the range e^-10 to e^10 for beta; normalisation and 1/K for rows of zeros; the bins by `searchsorted`. The computations are others: it fits the sigmoid by SciPy's L-BFGS-B, the temperature by SciPy's bounded scalar minimiser, and calls SciPy for the isotonic regression.

# Own derivations
In SPEC.md: the bound for the sigmoid and its rounding, the bounds for the derivative of the temperature, with those for the logits of probabilities. In check/src/lib.rs, in comments: the certificate of the isotonic fit. The proof style for the sigmoid (the third derivative bounded by the second) is known for logistic regression; no paper on it was opened.
The exact comparison with i/m through the exact product, exact edges at quantiles without computing them, and the integer ranks are explained where they stand.
Merge sort in pieces, the cancel clock and the scaling by powers of two are plain code; the notes name no source for them, and none is known to the present author.

# Test data
tests/fixed/numbers.rs and the numbers in the tests `fixed_*` of src/ are written by tools/fixed.py, with mpmath at 60 digits or Python's fractions, from the definitions in SPEC.md. Published numbers in tests/fixed/main.rs: the examples in the documentation of `scipy.optimize.isotonic_regression` (SciPy 1.18.1), of `sklearn.isotonic.isotonic_regression` and `check_increasing`, and of `sklearn.calibration.calibration_curve` (scikit-learn 1.9.1).
`Rng` in tests/util/mod.rs is splitmix64; it agrees with S. Vigna's public domain file https://prng.di.unimi.it/splitmix64.c, which was opened. The multiplier and increment of the linear congruential generators in other tests and in examples/polls.rs are those of Knuth's MMIX, checked in the article "Linear congruential generator" of the English Wikipedia; Knuth's book was not opened.

# Black boxes
scikit-learn 1.9.1: `_sigmoid_calibration`, `_TemperatureScaling`, `CalibratedClassifierCV` with `FrozenEstimator`, `IsotonicRegression`, `calibration_curve`. SciPy 1.18.1: `scipy.optimize.isotonic_regression`. NumPy 2.5.1: `interp`. mpmath for 200 digits, Python's fractions.
MATLAB's `fitSVMPosterior`, named in the task, was not available and not run. MERGE.md compares conventions with its documentation page (Statistics and Machine Learning Toolbox, R2026b), and with that of R's `isoreg` (package stats 4.7.0); nothing was run and no text copied.
