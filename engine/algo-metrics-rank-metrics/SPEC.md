# Scoring metrics from ranks and probabilities

## Input
Labels are `bool` (true = positive) or class numbers 0..K-1; matrices are row-major. u = 2^-53.
- Scores: any `f64` but NaN. Only their order matters; -0 = 0; infinities are ordinary values at the ends.
- Weights (optional, one per row) and relevances: 0 or a number in [2^-200, 2^200]. A row of weight 0 counts for nothing in the results, but its contents are tested like those of any other row: a NaN score there is still `Nan(cell)`.
- Probabilities in [0, 1].

Errors: `Length` (shapes don't match, or no columns; where classes are compared, K = 0 is `Classes`), `TooMany` (more than 2^32 - 1 cells: row numbers have 32 bits), `Nan(cell)`, `Weight(row)`, `Relevance(cell)`, `Probability(cell)`,
`Class(row)` (class number >= K), `Classes` (K < 2 where classes are compared), `MaxFpr` (not in [2^-200, 1]), `K` (k = 0), `Empty` (total weight 0),
`OneClass` (detection error curve), `Cancelled`, `Memory`. Lengths are tested before contents; with several wrong
contents one of them is reported, an index being that of the first such entry.

## One ranking (`Ranking`)
Sort by falling score. All points with the same score form one threshold t: TP(t), FP(t) = weight of the positive, negative points with score >= t; P, N the totals.
Input order never enters (ties are summed in order of their weights, so the results are the same bits for any order of the points).
- `thresholds, tp, fp`: the distinct scores, falling, and the cumulated weights.
- `status`: `Defined`, `OnlyPositives`, `OnlyNegatives`.
- `roc(drop)`: (FP/N, TP/P), after a first point (0, 0) with threshold +inf. With `drop`, an interior threshold goes when the steps (weight of negatives, weight of
  positives) into it and out of it are equal (zero second differences, in double-double arithmetic: with weights of very different size the steps 1 + 2^-60 + 2^-170 and 1 + 2^-60 are equal, though not in exact arithmetic); the first and last threshold stay. A rate without its class is NaN.
  A score of +inf gives a second threshold +inf, behind that of the first point; so also in `det`.
- `auc`: sum of (FP_i - FP_{i-1})(TP_i + TP_{i-1})/2 over P N, that is P(s+ > s-) + P(s+ = s-)/2. NaN with one class.
- `partial_auc(f)`: `area` under the curve for FPR <= f, linear in between; `standardized` = (1 + (area - m)/(f - m))/2, m = f^2/2.
- `precision_recall(drop)`: precision TP/(TP+FP), recall TP/P, thresholds rising, then the point (1, 0) that has no threshold. With `drop`, an interior threshold goes
  when TP is the same at both neighbours. Without positives the recall is 1.
- `average_precision`: sum of (R_k - R_{k-1}) P_k, no interpolation. Without positives the formula gives 0 (status `OnlyNegatives`).
- `det(drop)`: (FP/N, (P-TP)/P) with rising thresholds, from the first threshold with TP = P back to the last point with FP = 0 (threshold +inf if that is (0,0)); `drop` as for precision-recall,
  except that the point (0,0) counts as a neighbour of the first threshold, which can therefore go: scores 4, 3, 2, 1 with labels 0, 0, 1, 0 keep 2, 3, +inf.

## Averages (`average`, `multiclass_auc`)
`Measure` is the AUC, the standardized partial AUC or the average precision. The result has the parts, their weights, the mean, and `flagged`, the number of parts
of positive weight whose status isn't `Defined`.
- `Macro`: columns, equal weights. `Weighted`: columns, by the weight of their positives. `Micro`: all cells as one ranking, each with its row's weight.
  `Samples`: rows, by row weight; a row's cells have weight 1.
- A part of weight 0 does not enter the mean. When all weights are 0 the mean is NaN.
- `Ovr`: column c against "class = c", with any of these averages. `Ovo`: for each pair a < b, points of these two classes only, the mean of the AUC of a against b by
  column a and of b against a by column b; `Macro` or `Prevalence` (weight of the two classes over the total weight). An absent class leaves its pairs undefined (NaN).
  Rows need not sum to 1.

## Losses
- `log_loss(y, p, K)`: -ln of p_{i,y_i} clipped to [eps, 1-eps], eps = 2^-52 (`Double`) or 2^-23 (`Single`, for data that came as 32-bit floats). Nothing is
  normalized; `off` counts the rows of positive weight whose sum is further than sqrt(eps) from 1. `binary_log_loss(y, p)`: p for true, 1-p for false, clipped alike.
- `binary_brier`: mean (p - y)^2. `brier(y, p, K, halve)`: sum over the classes of (p_c - [c = y])^2, halved for `Halve::Yes`, or `Halve::Auto` with K = 2.
- `rows_off(p, K)`: the same count as `off`, for the Brier score.
- All but `rows_off` give the weighted mean and the weighted sum.

## Rankings of rows
Each gives one value per row and the weighted mean.
- `dcg`: sum over ranks r <= k of gain/log2(r+1), the gain being the relevance itself. Ties: `Average` gives each of the tied ranks the mean gain of the tied
  documents (the mean over all orders of the tied documents, McSherry-Najork 2.6), `First` or `Last` puts the document with the smaller or larger index first.
  `ndcg`: divided by the DCG of the order by relevance, 0 when that is 0. Another base b of the logarithm: multiply by log2(b).
- `top_k`: 1 if the score of the right class is among the k largest. Ties: `Average` gives the chance under a random order of the tied classes, `First` and `Last` as above.
- `coverage`: number of labels with a score >= the least score of a true label; 0 without true labels.
- `ranking_loss`: share of the pairs (true, false label) with score(false) >= score(true); 0 if there are no pairs.
- `ranking_average_precision`: mean over the true labels l of (true labels with score >= s_l)/(labels with score >= s_l); 1 if none or all are true.

## Accuracy
- Whole weights with a sum of at most 2^53 (also no weights): TP, FP are exact, `auc` is the correctly rounded quotient of two integers, and precision, recall, fpr, tpr, fnr are
  correctly rounded quotients too. Proof for `auc`: twice the area is an integer <= 2 P N <= 2^105, computed in `u128`; the quotient is found bit by bit with a sticky bit.
- Other weights: cumulated in double-double arithmetic. Rates, `auc`, partial areas (also for whole weights) and average precision have relative error below 4u plus n 2^-95 absolute.
- Brier scores: relative error below 2u plus 2^-600 absolute. DCG, NDCG, log losses: relative error below 8u, given logarithms good to one unit in the last place (the platform's `ln`, `ln_1p`, `log2`).
- Other row values and their means: below 4u relative.
- `average`, `multiclass_auc`: parts below 4u, weights of the parts below 2u, the mean below 8u relative, each plus (cells) 2^-95 absolute.
These bounds other than the first are not proved; RESULTS.md has the largest errors seen against exact fractions and 50-digit logarithms.

## Limits
Time O(cells log cells), memory O(cells). One-vs-one: K^2 more in both, 16 bytes for each of the K(K-1)/2 pairs however few rows there are. Lists of more than 2^16 numbers are sorted by a radix sort that asks the cancel callback on the way; shorter ones in one go.
The callback is asked after 2^16 units of work (a cell in a pass) or a little later; not interrupted are, in top-k accuracy and the coverage error, the passes over
one row, and the search for the ends of a detection error curve: plain scans of an array.

## Differences to scikit-learn 1.9.1 (runs in RESULTS.md)
1. Infinite scores are refused there.
2. Weights that aren't whole: it cumulates in rounded arithmetic, so points with equal steps may stay in the ROC curve although `drop_intermediate` is set.
3. One class: `det_curve` raises an error, like `OneClass`; `average="weighted"` with no positives at all returns 0, here NaN.
4. One-vs-one: weights are refused there, and absent classes are left out silently.
5. `top_k_accuracy_score` puts the larger index first among equal scores in all cases tried, like `Ties::Last`. `dcg_score` and `ndcg_score` average over ties by default, like
   `Average`; with `ignore_ties=True` they break ties by an unstable sort, in no fixed order, and differ from `Last` in many cases. Use `First` or `Last` for a defined order.
6. Log loss of 32-bit input is computed there in 32-bit arithmetic; the binary form rounds 1-p first.
7. Top-k accuracy of two classes with one score column (a threshold at 1/2 or 0 there) is not here: give two columns.
8. `dcg_score` accepts negative relevances, `ndcg_score` and this crate don't.
9. Degenerate input: a class whose points all have weight 0 gives a curve with NaN in `det_curve` and an error in the partial area (here `OneClass` and NaN); weights that are all 0 give an error or,
   in `label_ranking_average_precision_score`, NaN (here always `Empty`); negative weights are accepted by `roc_auc_score` and `coverage_error` (here `Weight`); `ndcg_score` of one document, and
   `coverage_error` and `label_ranking_loss` of one column, are errors (here values); one-vs-one by prevalence with a single class present is a ZeroDivisionError (here NaN).
