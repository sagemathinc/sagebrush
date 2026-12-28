# al.l-gmm-em: Gaussian mixtures by EM

## Model
`n` points `x_i` in R^d (row major), `K <= n` components, `p(x) = sum_k pi_k N(x; mu_k, S_k)`.

| kind | S_k | stored covariances | stored precision factor P |
|---|---|---|---|
| Full | any positive definite matrix | K x d x d | K upper triangular d x d matrices, P P^T = S^-1 |
| Tied | one matrix for all k | d x d | one upper triangular matrix |
| Diag | diagonal | K x d | K x d, 1/sqrt |
| Spherical | s_k I | K | K, 1/sqrt |

All logarithms are natural.

## Start
`Init` holds an optional responsibility matrix `R` (n x K) and optional weights, means and precisions. Without `R` all three must be given.
With `R`, the M-step below is applied to it, and any parameter given explicitly replaces the one from `R`.
k-means or random starts are the caller's: hard labels are 0/1 rows of `R`.
`R`: finite entries >= 0, every row sum within 1e-8 of 1, used as given. Weights: in [0, 1], sum within 1e-8 of 1, used as given; 0 is allowed.
Precisions have the shapes of the covariances. Matrices must satisfy |a_ij - a_ji| <= 1e-8 sqrt(a_ii a_jj) (the mean of the two is used) and be positive definite.

## M-step
With `f = mass_floor` (default 10 * 2^-52, as scikit-learn; 0 <= f <= 1) and 0 <= `reg` <= 1e140 (anything else is `Error::Option`):

    N_k  = sum_i R_ik + f            pi_k = N_k / sum_j N_j            mu_k = sum_i R_ik x_i / N_k
    C_k  = sum_i R_ik (x_i - mu_k)(x_i - mu_k)^T / N_k
    Full: S_k = C_k + reg I          Tied: S = sum_k N_k C_k / sum_k N_k + reg I
    Diag: the diagonal of Full       Spherical: the mean of the diagonal of Full

The divisor is N_k, not N_k - 1. A component without mass gets mean 0 and covariance reg I, as in scikit-learn; with `mass_floor = 0`, which is EM as in
the papers, it is `Error::Empty`.

## E-step
    l_ik = ln pi_k + ln N(x_i; mu_k, S_k)      ln p(x_i) = ln sum_k exp(l_ik)      R_ik = exp(l_ik - ln p(x_i))

computed through P: `ln N = -(d ln 2pi + |(x - mu)^T P|^2)/2 + sum_j ln P_jj`.
The label of a point is the k with the largest computed `l_ik`, the smallest k when computed values are equal.

## Loop
For t = 1, 2, ..., `max_iter`: E-step, M-step, `history[t-1]` = mean of ln p(x_i) from this E-step. Stop with `converged = true` when
|history[t-1] - history[t-2]| < tol; the first iteration never stops. After the loop one more E-step gives `labels` and `final_bound`.
So `lower_bound` (the last history entry, scikit-learn's `lower_bound_`) belongs to the parameters before the last M-step, and `final_bound` to the returned ones.
**Going on.** `Init::factors` takes the precision factors of an earlier fit in place of precisions, and `Init::last` its last bound, with which the first iteration is then compared.
A fit continued so has the same iterations, to the bit, as one without the break. It needs `max_iter > 0`, and no `R`.

`max_iter = 0`: the start is returned, `history` is empty, `lower_bound` is -inf. `tol = 0` never converges.

**Sample weights** (extension, off by default): 0 <= w_i <= 1e100, not all 0, W their sum. The M-step uses w_i R_ik, bounds are sum w_i ln p(x_i) / W, and W replaces
n in the total log-likelihood and in BIC. Integer weights mean repeated rows, and a row of weight 0 has no influence on the model and the bounds, wherever it lies; if every density underflows there, its label is 0. (Such rows are validated like the others, and they count in `K <= n`.) `mass_floor` is not scaled with the weights, so weights should not be tiny as a whole.

## Other functions
`score_samples` (ln p per point), `posterior` (R, ln p, labels), `n_parameters`, `aic = -2L + 2p`, `bic = -2L + p ln n`, L the total log-likelihood.
p = K - 1 + K d + c with c = K d(d+1)/2 (Full), d(d+1)/2 (Tied), K d (Diag), K (Spherical). `Model::new` makes a model from weights, means and precisions. Given precisions are only refused by the lax rule below, whatever `strict_singular` says.
`Model::from_factors` takes the factors P themselves (upper triangular, positive diagonal, entries up to 1e150), so that a stored model gives the digits of its fit; its weights are not asked to sum to 1, and it has no covariances.

## Errors
Values of `Error`: `Shape`, `NotFinite`, `OutOfRange` (|x| or |mu| above 1e140, a precision outside the usable range, weights beyond 1e100), `Negative`, `Sum` (row of R, weights),
`Asymmetric`, `Singular { component, pivot }` (component `None` for Tied), `Empty { component }` (no mass, or a share of the total below 2^-1022), `FarPoint { row }` (every density
is 0 even as a logarithm in f64, so there is no posterior; `score_samples` returns -inf there), `Option`, `TooLarge`, `Cancelled`.

**When a covariance counts as singular.** With `strict_singular` (default): a Cholesky pivot <= 4(d+1)u times its diagonal entry, or with reg = 0 a
variance <= mu_j^2 (4u + mass_floor/N_k)^2, u = 2^-53 (Tied, Spherical: the weighted mean of these over the components or coordinates); also a variance below 1e-280. At that size the pivot is rounding noise, or the trace that the floor leaves by moving the mean. Without the option only pivots <= 0 or below 1e-280
fail, close to LAPACK's rule. The likelihood is unbounded for reg = 0 and K >= 2 (Bishop, (9.15)), so collapse is a normal event there and not a defect of the start only.
An exactly singular covariance whose accumulated rounding error exceeds the threshold is not detected.

## Range and cost
Time O(n K d^2) per iteration (O(n K d) for Diag and Spherical) plus O(K d^3); memory O(n K + K d^2), and 8 bytes per iteration for `history`.
There is no limit on the work. Sizes are refused only where an array would have more bytes than an address space can give one: each of n d, n K and K d^2 (K d for Diag and Spherical)
is at most `isize::MAX` / 8, K d at most half of that. `max_iter` is any u32.
`cancel` (an argument of `fit`, `Model::new`, `score_samples`, `posterior`) is asked at the start and then again and again while the call works, also while the input is validated. It is a courtesy, not a bound on the time between two questions:
work is mostly cut into pieces of about 2^20 operations. Among what is not cut or not counted, these are the longest known.
- One row of a Cholesky factorization, d^2 / 2 operations.
- In `score_samples` and `posterior`, the K components of one point. For K up to 10^6 this took at most 0.014 s; with K = 2 * 10^8, about 2 s.
- In `fit`, skipping rows of sample weight 0 in one pass per M-step: about 0.1 s for 2 * 10^8 such rows.
- Allocating, filling with zeros and releasing arrays. With arrays of several hundred MB up to 0.55 s was measured in `fit`.
Measured times for some sizes are in RESULTS.md (`examples/polls.rs`).
`Data::new` has no cancel argument; it reads x once (0.1 s for 10^8 numbers).
The code uses one thread and no hash order, so equal input gives equal output on one platform; bit equality between platforms is not promised (`exp`, `ln`).

## What is proved
1. **Monotone likelihood.** With reg = 0 and mass_floor = 0, in exact arithmetic, the mean log-likelihood does not decrease: Dempster-Laird-Rubin, Theorem 1, needs only that the M-step does not decrease Q.
   It maximizes Q: the weights and means as in Bishop (9.17), (9.22), and for given means the covariance part of -2Q is `sum_k N_k (ln det S_k + tr(S_k^-1 C_k))`.
   For one matrix `ln det S + tr(S^-1 C)` is minimal exactly at S = C (with the eigenvalues m of S^-1 C the expression is ln det C + sum(m - ln m), minimal at m = 1).
   Tied: the sum is `N (ln det S + tr(S^-1 sum N_k C_k / N))`, the same with the pooled matrix. Diag and Spherical: with S diagonal only the diagonal of C enters,
   coordinate by coordinate; with S = sI it is `d ln s + tr(C)/s`, minimal at s = tr(C)/d.
   One exception: given start weights are used as they are, and if they sum to 1 + h (|h| <= 1e-8 is admitted), the first step can lose ln(1 + h). In f64 the history can also fall by its rounding error.
2. **reg > 0.** The likelihood may decrease (a case is in the tests). For Tied something still increases: `sum_i ln p(x_i) - (n reg / 2) tr(S^-1)`, because S = C + reg I minimizes
   `ln det S + tr(S^-1 (C + reg I))` and the penalty does not depend on the responsibilities. For the other kinds the weight N_k of the penalty changes from step to step, and this argument fails.
3. Only a stationary point can be expected, not the global maximum. Components are not reordered.

## Accuracy
- The returned parameters are exactly the ones used in the last E-step: the means are rounded to f64 first, and every `x_i - mu_k` then has one rounding.
  Shifting all data by c costs no more than the rounding of the shifted input itself and of the means.
- M-step: sums are taken about a first approximation m of the mean and corrected for `mu_k - m` (the corrected two-pass method, Chan-Golub-LeVeque (1.4), in matrix form). The variances are sums of
  nonnegative terms. Relative to the scatter about the RETURNED mean, for given R and w, a variance (before reg) has a relative error of at most about (n/128 + 140 + d)u (1 + (t/s)^2), s the standard deviation and
  t the distance between the first approximation and the returned mean (a few u times a_k, where a_k = sum_i R_ik |x_i| / N_k; that is a few units in the last place of the mean unless positive and negative data cancel in it). Each component is computed in its own power-of-two unit, so neither small responsibilities
  nor large weights over- or underflow; what remains is an absolute error of n 5e-324 max|x_i - mu_k|^2 / (N_k / max_i w_i R_ik), which matters only if some point is more than 1e150 standard deviations away.
- The returned mean m differs from the exact mu_k by e, |e| at most a few u a_k. So the variance differs from the one about the exact mean by at most e^2 + 2 |e| f |mu_k| / N_k more, because
  sum_i R_ik (x_i - m)^2 = sum_i R_ik (x_i - mu_k)^2 - 2 (m - mu_k) f mu_k + (m - mu_k)^2 sum_i R_ik. With the default floor the middle term can dominate when N_k is small and the data are far from the origin.
- The bounds are finite whenever the values ln p(x_i) are: the terms are scaled before they are added.
- E-step: with y = (x - mu)^T P the error of ln N is at most about (d + 4)u (|y| . (|x - mu|^T |P|) + T), T the sum of the absolute values of the terms added. It is an error relative to P, the factor returned.
  P belongs to a matrix that differs from S by about d u |L||L^T|, so for a covariance of condition c the value for S itself can differ by about c u |y|^2.

## Differences from scikit-learn 1.9.1, with reasons
- Diag and Spherical: scikit-learn computes the variance as `mean(x^2) - mu^2` and the squared distance as `x^2 - 2 x mu + mu^2`; Tied: `X^T X - sum N_k mu mu^T`. These lose
  about (mu/sigma)^2 u. For data at 1e8 with spread 1 no digit is left (RESULTS.md). Here all four kinds use differences.
- With f > 0 the expressions are not even equal algebraically: `sum R x^2 / N - mu^2 = C + f mu^2 / N`. That term is an artefact of the floor (not translation invariant); it is left out. It is below 1e-14 mu^2 / N_k.
- The weights from R are divided by their sum, not by n; the relative difference is at most 1e-8 (the allowance for the row sums).
- `strict_singular`; `mass_floor` can be set to 0; `final_bound`; sample weights. n = 1 is accepted. Data are f64 only.

## What check/ covers
`start` (R admissible, first M-step), `verify` (every field of `Fit`, AIC, BIC and the parameter count: parameters, factors, history, bounds, stop, `n_iter`, `total_weight`, labels, ln p, responsibilities), `verify_scores`
(`score_samples`, `posterior`). Labels: if the claimed responsibilities of the label and of an earlier component are equal, the label is refused, unless the checker's own terms differ in its favour.
The caller gives a tolerance `tol` (the tests use 1e-9). What it is applied to:
- ln p and the bounds: relative to max(1, |value|); AIC and BIC: 4 `tol`, relative to max(W, 1 + 2|L| + p |ln W|);
- responsibility r_c: `tol` (1 + r_c sum_{j != c} r_j (|l_c| + |l_j|)). That is `tol` plus what relative errors `tol` of the terms l do to r_c in first order. A far component has r_j = 0 and adds nothing, whatever |l_j|;
- a label: its l is at most `tol` (1 + the larger |l|) below the largest, no claimed responsibility is larger, and the tie rule above;
- P^T S P: absolute, against the identity. A right factor misses it by about condition * u, so a right fit with a condition above about `tol` / u is refused (seen for Tied with one row at 1e5 among 60);
- replayed (history, weights, means, covariances): `tol` + 64 u max |mu| / (conditional standard deviation), because stored means cannot be better than that. History relative to max(1, |value|), weights relative, means to the standard deviation,
  covariances to the product of two. At offset 1e8 and spread 1 the addition is about 1e-6, at 1e12 1e-2; the checker is that blunt there;
- whatever `tol` is: sums of the weights and of each row of responsibilities within 1e-14 K of 1 (given weights without an iteration: 1e-8), total weight within 1e-14.
Which error is returned for refused input is tested in tests/ only.

## Not offered
Random or k-means starts, several starts (`n_init`), sampling, Bayesian mixtures.
