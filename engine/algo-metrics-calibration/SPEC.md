# Probability calibration of classifiers

Turns classifier scores into probabilities: Platt's sigmoid, isotonic regression, temperature scaling, one-vs-rest for several classes; and measures calibration: calibration curves, expected and maximum calibration error. Nothing is random.

u = 2^-53. "ln" is natural. Every function that loops over data takes a callback `cancel`; if it returns true the result is `Cancelled`.

## Input common to all
n rows, 1 <= n < 2^40 (`BadShape`, `TooLarge`; predictions also take 0 rows). Data must be finite (`NotFinite`). Weights are optional; each is 0 or in [1e-100, 1e100], and not all are 0 (`BadWeight`).
Rows of weight 0 have no influence, except on the direction `Auto`, but their data must be finite too. Labels of classes are 0..K-1 (`BadLabel`).

## Sigmoid
`Sigmoid::fit(f, positive, w)`: P(positive | f) = 1/(1 + e^m), m = A f + B. (A, B) minimises the sum of -w (t ln p + (1 - t) ln(1 - p)) with Platt's targets t = (N1 + 1)/(N1 + 2) for positive rows and 1/(N0 + 2) for the others;
N1, N0 are the sums of the weights of the two classes (as in scikit-learn; not numbers of rows).
The targets are inside (0, 1), so there is a minimum, unique if two rows of positive weight have different scores. If all such scores are equal, or only one class has positive weight, then A = 0 and B = ln((1 - t')/t') with t' the weighted mean target.
(With one class all targets are equal, so this is the minimum; with one score it is the minimum with A = 0.)

- `log_odds_against(f)` = m(f), computed from a centred and scaled form of the line. `probabilities(f)` = (P(negative), P(positive)); both have full relative accuracy for the computed m. `predict` gives P(positive).
- `a()`, `b()`: A and B, rounded. A f + B loses digits if scores are far from 0 compared with their differences; the functions above do not use it. If scores are extremely small or large, `a()` can be infinite or 0.
- `parts()`, `from_parts(parts)`: the centred form as five numbers, and the same function again from them, to the last bit, without its bound.
- `error()`: a number e < 1e-5 such that m(f) differs from the exact minimum's margin by at most e max(1, |m(f)|) for every f between the least and the largest score of positive weight. `None`: no bound was found, and the fit is not to be trusted.
  This happens if the contributions of the rows differ by very many powers of ten (12 can be enough with a few rows): with such weights, or with equal but very large weights, where the targets are extreme (counts in RESULTS.md). It is not an error value: the caller must look.

**Why the bound holds.** Let F be the loss as a function of z = (slope, offset), r_i = (x_i, 1) the row of a score. F'' = sum of w_i p_i (1 - p_i) r_i r_i^T, and |d/dm ln(p (1 - p))| <= 1. Take the exact minimum z*, d = z* - z, and let H be the part of F''(z) from any subset S of the rows
(here those with |m| <= 40 - ln(smallest 1 - t or t of the other class), so that nothing vanishes). With |v|_H the norm of H, k = max over S of |r_i|_(H^-1) and D = |d|_H: |r_i d| <= k D, so along the segment
the part of the second derivative from S is at least D^2 e^(-k D s) at z + s d; the part from the other rows is at least 0. Integrating from 0 to 1, and as the derivative at z* is 0, -F'(z) d >= D (1 - e^(-k D))/k. The left side is at most L D with L = |F'(z)|_(H^-1).
So k L >= 1 - e^(-k D), and if k L < 1 then D <= -ln(1 - k L)/k. A margin moves by |r_i d| <= |r_i|_(H^-1) D. In coordinates centred at the mean c of the scores weighted by H, H is diagonal with entries sum h = T and sum h (x - c)^2 = V, so |r|_(H^-1) <= 1/sqrt(T) + |x - c|/sqrt(V).
For a relative bound |x - c| <= (|m(x)| + |m(c)|)/|slope| is used where that is smaller.

*Rounding.* The computed gradient differs from the exact one at the stored z by at most 8 u sum w (1 - t' + q (1 + |m| + |offset|)) (times |x| for the slope), q the probability of the wrong side; this is added to L. It counts, to first order: the margin, off by u (3 |m| + 2 |offset|) (score minus centre has the relative error 2 u, the product and the sum one u each); `exp`, assumed good to one unit in the last place
(2 u), which Rust does not promise; sums, quotients, products and the targets, together less than 8 u. Sums are in double-double.
T, c, V come from ordinary sums and are good to 3000 (n + 20) u if V > sum h x^2 / 1000 (required, after moving the centre if necessary). Besides, each h has the relative error u (3 |m| + 2 |offset|) of its margin: in S |m| <= 40 + ln(N + 2) < 300,
and |offset| < 1e-5/(8 u), about 1.13e10, as e < 1e-5 and e >= 8 u (1 + |offset|); so that is below 2.8e-6, and below 2.8e-3 in V. Two factors 1.01 stand for both, enough for n <= 2^34. For larger n the bound is not proved.
The bound also covers the rounding of `log_odds_against`, at most u (3 |m| + 2 |offset|): e >= 8 u (1 + |offset|).
*Underflow.* Scores are scaled to at most 2 in size, so they are at most 4 from a centre: each term of the sums is off by at most 2^-1071 more, and a sum by n 2^-1071. A bound is given only if T and V are above 1e-270. Then T, V and c keep their digits; what is added to k L is at most n 2^-1071 (1 + |c|) k (1/T + 1/V)^(1/2) with k <= 4 (1/T + 1/V)^(1/2),
below 1e-50 n; and L is computed from quotients, with no square of a derivative. (The probabilities themselves lose nothing: they are compared with 1 - t or t of the other class.) So for scores or weights that differ by more than about 135 powers of ten `error()` can be `None`.
*Centre.* It is the sum of two doubles, as between scores that are neighbouring doubles there is no double. The first difference, score minus first part, is exact near the centre (Sterbenz) and elsewhere off by u of itself; the second part is subtracted then.

**Method.** Newton's method with backtracking (Lin, Lin and Weng, Algorithm 1, without their sigma) from A = 0, B = ln((N0 + 1)/(N1 + 1)), at most 400 passes. When k L <= 1/4 full steps are taken without comparing losses. In exact arithmetic and if S is all rows they converge quadratically: with r = k L, second derivatives change by at most
a factor e^r in the step, the new L is at most e^(r/2) L (e^r - 1 - r)/r and the new k at most e^(r/2) k, so the new k L is at most e^r (e^r - 1 - r), below 0.18 r for r <= 1/4. It ends when the bound e no longer halves; the point with the least e is returned. Whether a bound is reached is not proved, only measured.

## Isotonic regression
`Isotonic::fit(x, y, w, params)`: rows of weight 0 are dropped, rows with equal x (-0 = 0) become one point with the weighted mean of y and the sum of the weights; then the nondecreasing (or nonincreasing) values with the least weighted sum of squares, and these clamped to [`low`, `high`] if given (low <= high, finite, else `BadParameter`).
Clamping the free fit gives the least squares fit under the bounds. The fit is unique. The order of the rows does not matter, to the last bit.
- `Direction::Auto`: increasing if Spearman's rank correlation (mean ranks for ties) of all rows, weights ignored, those of weight 0 included, is >= 0 or undefined. Its sign is computed exactly in integers. `increases(x, y)` gives it alone.
- `thresholds()`: strictly increasing x and their values. A point is left out if both its neighbours have its value.
- `from_thresholds(x, y, outside)`: the function again from its thresholds; `BadParameter` if x does not increase strictly or y is not monotone.
- Prediction: linear between thresholds, monotone also as computed, and exactly the value at a threshold. Outside: NaN, `Clip` (value at the nearer end), or `Refuse` (`Error::Outside` with the first such row). A single threshold is a constant for all finite x. `value(x)`: None outside the thresholds or if x is not finite.

`isotonic_regression(y, w, increasing)`: the values for y in the given order. Here a weight 0 is `BadWeight`.
Both bring the largest |y| to about 2^640 before they add, so w y neither overflows nor, unless |y| is about 1e350 times smaller than that or more, underflows.

*Accuracy.* Block sums are in double-double, of y scaled to largest |y| in [1, 2). The value of a block of j rows is its weighted mean up to (1/2 unit in the last place, a relative 2^-100, and) j 2^-103 max |y|. A block of one row keeps y itself.
Blocks are joined by comparing rounded means, so blocks whose means agree nearly to the last place can be joined or not. No bound is proved for the sum of such decisions; check/ certifies results to a relative 2^-51 plus 2^-90 max |y|, and measured errors are in RESULTS.md. Interpolation is good to 2^-49 of the larger of the two values: the quotient has the relative error 3 u, the rise u, their product u, and the rise is at most twice that value, so 10 u, and the last sum 1 u: 11 u to first order, less than 2^-49 = 16 u. For subnormal values add 2^-1074: the product can underflow, and is then off by at most half of that (a line from 0 to 2^-1074 has only these two values).

## Temperature
`Temperature::fit(z, K, labels, w, kind, (lo, hi))`: beta in [lo, hi] that minimises sum of -w ln softmax(beta z)_label. beta is the inverse temperature. The loss is convex in beta. 1e-100 <= lo <= hi <= 1e100; `default_range()` is (e^-10, e^10), scikit-learn's.
- `Kind::Logits`: K >= 2 columns. `Scores`: one column z, meaning the logits (-z, z). `Probabilities`: K >= 2 columns, or one column p meaning (1 - p, p); the logits are ln(p + 1e-12), 1e-12 the double next to it, without any other rounding: `minimum` and `bracket` hold for the exact logits of the numbers p as given.
  Entries must be in [0, 1] (`OutOfRange`), sums of rows are not tested.
  scikit-learn guesses from the numbers whether they are probabilities; here the caller says it. A kind that does not fit the number of columns (`Logits` with one, `Scores` with more than one) is `BadParameter`, in `fit` and in `predict`.
- |z| <= 1e200; the largest difference between two logits of a row, over all rows of positive weight, must be 0 or >= 1e-200, whatever the labels are (`OutOfRange`).
- `minimum`: `Lower` or `Upper`: the loss is monotone on the range and that end is its exact minimum; `Upper` also if every label has the largest logit of its row, where the minimum without a range is infinite. `Flat`: all logits of each row are equal, beta is the number in the range nearest to 1.
  `Inside`: otherwise; the exact minimum on the range lies in `bracket`, which holds `beta` (the minimum can still be an end, if the sign of the derivative there is lost in rounding). For `Lower` and `Upper` the bracket is (beta, beta), for `Flat` the range.
- `predict(z, K, kind)`: softmax(beta z). The class of the largest logit has the largest probability. beta outside [1e-100, 1e100]: `BadParameter`.

*Why the bracket is right.* An end of the bracket is moved only to a point where the computed derivative is larger than a bound for its error. For one row, with t = beta (max z - z_j), the derivative is the difference between the label's gap and the mean g of the gaps to the largest logit under the probabilities.
A term e^-t has relative error u (2 t + 2) (`exp` as above), a term with the gap u (2 t + 4), sums of K terms (K - 1) u, so g has the absolute error u ((2 K + 5) g + 2 mean(g t) + 2 g mean(t)); the bound in the code is u ((2 K + 16)(g + gap/4) + 4 (mean(g t) + g mean(t))), summed over the rows with weights, and 1e-190 for underflow (for logits scaled to a largest gap in [1, 2); so with very small weights the bracket can be wide where the loss is flat).
*Logits of probabilities.* They are not computed; the gap between the largest probability q of a row and another one p is ln((q + c)/(p + c)) = ln(1 + (q - p)/(p + c)), c = 1e-12. In doubles q - p, p + c and the quotient have relative errors u each. ln(1 + x) changes relatively by no more than x does, for x > 0.
The function `ln_1p` is assumed good to one unit in the last place, 2 u, which Rust does not promise. With one column q - p is 2 max(p, 1 - p) - 1 and the smaller number can be 1 - p, rounded: one u more. So a gap has a relative error of at most 6 u, to first order, also if p and q are neighbouring doubles.
It is 0 if and only if p = q, so `Flat` and "every label has the largest logit" are decided for the exact logits.
Such an error adds 6 u to the coefficient of g, 6 u (mean(g t) + g mean(t)) through the exponents, and 6 u to the label's gap; the subtraction from the largest logit is then exact and gives u back in each. The sum is u ((2 K + 10) g + 7 (mean(g t) + g mean(t)) + 8 gap); the code has u ((2 K + 16)(g + gap/2) + 8 (mean(g t) + g mean(t))).
Gaps that are subnormal numbers have an absolute error instead, at most 4 times the least double, added per row with its weight.

The width of a bracket is not bounded in advance: it is large where the loss is flat. Method: Newton's method on the derivative, with bisection in ln beta where a step leaves the known interval or is not half as long as the one before; then the search for the two ends.

## Several classes
`OneVsRest::fit(scores, K, labels, w, method)`: for each column j a sigmoid, or an increasing isotonic fit with `Clip`, for "label = j". Prediction: the K values of a row divided by their sum, 1/K each if all are 0. With one column: two classes, scores of class 1, probabilities (1 - p, p).
A class without rows is allowed. The user of `Method::Sigmoid` should look at `sigmoid(j).error()` for each column. Pairwise coupling is not here.

## Calibration curve
`calibration_curve(p, positive, bins, convention)`, p in [0, 1] (`OutOfRange`), m bins, 1 <= m <= 2^53 (`BadParameter`, `TooLarge`: beyond it a bin's number is no double; memory ends before). Inner edges e_1 <= ... <= e_(m-1); a score belongs to the bin whose number is the count of edges below it, so an edge belongs to the lower bin.
`Uniform(m)`: e_i = i/m. `Quantile(m)`: e_i is the quantile i/m of the scores, linear between order statistics (rank (n - 1) i/m from 0).
- `Exact`: compared with the exact edges. `ScikitLearn`: with the edges as scikit-learn 1.9.1 computes them in doubles with NumPy 2.5.1.
- Bins that are not empty, with number, count, positives, mean score, share of positives. `expected_error` = sum over the bins of count/n |share - mean score|; `maximum_error` = the largest |share - mean score|. Means and errors are rounded from double-double sums.

These are the errors of Guo et al. for the event "positive"; they define them for the confidence of the predicted class: give that as p, and whether the prediction was right as `positive`.

## Cost
Sigmoid: O(n) per pass, usually 5 to 20 passes (separated classes about 20, over many powers of ten up to 32 seen). Isotonic: a sort, then O(n). Temperature: O(n K) per pass. Curve: O(n log m), for quantiles a sort. Extra memory, by the sizes of the lists, for n rows, K columns, m bins (results included): isotonic fit at most about 110 bytes per row, plain `isotonic_regression` 56; sigmoid 8 per row; one-vs-rest the same for one column at a time, 8 more per row for the scores of that column and, for sigmoids, 1 for its labels (so 17 in all); temperature nothing for logits, 16 per row for a single column, 8 K per row for K columns of probabilities, and the same again for the result of `predict`;
curve 40 per bin and 40 per bin that can be filled (min(m, n)), and 16 per row for quantiles. The thresholds of the isotonic fits are kept, up to 16 bytes per row and column. All memory is asked for in one function and refused with an error value, `OutOfMemory`.
Cancel is asked after about 2^20 counted elementary steps; the longest times without a question are in RESULTS.md.

## Differences from scikit-learn 1.9.1
1. Sigmoid: the minimum itself, where scikit-learn stops at a tolerance; for scores far from 0 with small differences it can return its start.
2. Isotonic: it merges x that differ by less than 1e-15; here only equal x are merged.
3. `Auto` with an undefined correlation: `increasing` is false there. The fitted function is the same, a constant or a single point.
4. Temperature: if all labels are right it returns a beta near where the loss is lost in rounding; here the end of the range, with a status.
5. Curves: `ScikitLearn` has its bins, `Exact` those of the definition.
6. Weights outside [1e-100, 1e100], also negative ones, are refused.
