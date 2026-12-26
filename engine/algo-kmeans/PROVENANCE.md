# Sources

Opened and read for this pack:
- D. Arthur, S. Vassilvitskii, *k-means++: The Advantages of Careful Seeding*, SODA 2007, 1027-1035, https://theory.stanford.edu/~sergei/papers/kMeansPP-soda.pdf. Sections 2.1 (the k-means iteration) and 2.2 (D^2 weighting). Greedy seeding with several candidates is only
  mentioned there; the rule for the candidates and their number follows scikit-learn.
- C. Elkan, *Using the Triangle Inequality to Accelerate k-Means*, ICML 2003, 147-153, https://cdn.aaai.org/ICML/2003/ICML03-022.pdf. Lemmas 1 and 2 and steps 1 to 7. The outward rounding and the argument for equal bits are worked out in SPEC.md, Section 7.
- T. Ogita, S. M. Rump, S. Oishi, *Accurate Sum and Dot Product*, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988, https://doi.org/10.1137/030601818 (author's copy). In `src/num.rs`: `two_sum` is Algorithm 3.1 (TwoSum), `split` in `two_product` Algorithm 3.2 (Split, factor 2^27 + 1),
  `two_product` Algorithm 3.3 (TwoProduct), `Sum::add` the loop of Algorithm 4.1 (Sum2), `Sum::add_product` that of Algorithm 5.3 (Dot2), `Sum::value` their last line. Errors: Propositions 4.5 and 5.5. `Sum::over` is derived below.
- T. F. Chan, G. H. Golub, R. J. LeVeque, *Algorithms for Computing the Sample Variance: Analysis and Recommendations*, Yale Computer Science Technical Report 222, http://www.cs.yale.edu/publications/techreports/tr222.pdf (a scan; Sections 1 and 2 were read).
  `Data::mean_variance` in `src/data.rs` is (1.7), the corrected two-pass algorithm, in each column. Table 2.1 gives its relative error as N u + N^3 k^2 u^3, k the condition number (about mean / standard deviation), without small constants and for plain sums.

**Adapted from** scikit-learn 1.9.1 (BSD 3-clause, `LICENSE-scikit-learn.txt`), rewritten in Rust; no text was copied, but these functions follow the steps of its files:
| here | there |
|---|---|
| `kmeans` in `src/fit.rs`: order of the steps, stop rules, last E-step | `_kmeans.py` (single Lloyd and Elkan runs) |
| `means`, `farthest` in `src/fit.rs`: relocation of empty clusters, the heaviest cluster's centre for one that stays empty | `_k_means_common.pyx` |
| `default_trials` in `src/seed.rs`: 2 + floor(ln k) | `_kmeans.py` (`_kmeans_plusplus`, the default of `n_local_trials`) |
| `plus_plus` in `src/seed.rs`: number and choice of the candidates, the way the draws are used | `_kmeans.py` (greedy k-means++) |

Read, not adapted: `_k_means_lloyd.pyx` and `_k_means_elkan.pyx` (what is done on ties and when a bound is used). The E-steps here are not theirs: distances are summed directly, and Elkan's bounds follow his paper with the outward rounding of SPEC.md, Section 7.

**Not opened**: T. Hastie, R. Tibshirani, J. Friedman, *The Elements of Statistical Learning*, 2nd ed., Section 14.3.6, which the entry names; no copy of the text could be reached. Nothing here rests on it.

# Derivation of `Sum::over`
u = 2^-53. S = sum w_i x_i and W = sum w_i > 0 are exact sums of n terms, T = sum w_i |x_i|. The loops leave hi + lo close to S and h + l close to W.
1. TwoSum and TwoProduct make no error, so S - hi is the sum of the at most 2n error terms, whose sizes add up to at most about n u T; lo adds them up in floating point, so |hi + lo - S| <= n^2 u^2 T, and |lo| <= n u T, to leading order. In the same way |h + l - W| <= n^2 u^2 W, |l| <= n u W.
2. q = fl(fl(hi + lo) / fl(h + l)) has three roundings, so the residual R = (hi + lo) - q (h + l) has |R| <= about 3u |S|.
3. The code computes R as ((hi - p) - e) + (lo - q l), with q h = p + e exactly (TwoProduct). hi - p, its difference from e, and the last sum are each at most about |lo| + |q l| + 4u |S|, and lo - q l has two roundings of numbers of size |lo| + |q l|. Here |q l| <= n u |q| W <= n u T. So the error of
   the computed R is at most (12 n T + 20 |S|) u^2 to leading order.
4. The result is fl(q + R'/W'), R' and W' the computed values: one last rounding, u |S/W|, the error of step 3 divided by W, and errors of R'/W' of second order in u times |S/W|. The errors of hi + lo and h + l from step 1 change the quotient by at most n^2 u^2 T/W each.
Together |result - S/W| <= u |S/W| + O(u^2) |S/W| + (2 n^2 + 12 n) u^2 T/W to leading order. SPEC.md claims 2u |S/W| + (4 n^2 + 12 n) u^2 T/W, which leaves room for the neglected terms while n u < 2^-10. check/ tests the claim with exact sums (allowing 2.2u in place of 2u).
This is a hand derivation; the paper has no such quotient.

**Equal numbers.** Let all x_i = v, n <= 2^24, and let no product underflow (|v w_i| >= 2^-969: values are at least 2^-100 at their largest and weights at least 2^-501, so |v| >= 2^-350 times the largest value is enough; v = 0 is trivial). Then `over` returns v:
1. S = v W. Every partial sum hi is at most (1 + u)^(2n) |v| W < 1.0001 |v| W, so the error terms add up to at most 1.0002 (n + 1) u |v| W, and rounding while they are added costs at most (n + 1) u times that. So hi + lo = S (1 + d1), h + l = W (1 + d2) with |d1|, |d2| <= 1.001 (n + 2)^2 u^2 < 2^-57.9, and
   Q = (hi + lo)/(h + l) = v (1 + d), |d| < 2^-56.8.
2. q = Q (1 + e), |e| <= 3.01 u. Since |lo| and |q l| are below 2^-28 |S|, hi - p is exact (Sterbenz), and each of the four other operations that make R' rounds a number of size at most (3n + 8) u |S|. So R' = R + r, |r| <= (12 n + 32) u^2 |S| < 2^-78 |S|.
   R'/W' has two more roundings of a number of size about 3u |Q|. Together q + R'/W' = v (1 + d'), |d'| < 2^-56.7.
3. The nearest f64 numbers beside v are at least u |v| away, so everything within u |v|/2 = 2^-54 |v| is rounded to v.
The bound on d grows with n^2 and passes 2^-54 near n = 4.7 * 10^7; the first failure a reviewer saw was at 4.9 * 10^8.

# Shifted columns: what check/ allows with `center_columns`
u = 2^-53. In one column let m be the mean that is taken off, y_i = x_i - m rounded, c' a centre found from the y_i, c = c' + m rounded the centre returned, and R the largest |x_i - m|. Subtracting m is one rounding, relative to the *result*: |y_i - (x_i - m)| <= u R. So nothing depends on other columns, and |m| enters only through c.
The m of check/ can differ from that of the crate by 4u |m| (both are within 2u |m| of the mean, up to second order), so check/ takes R = max |x_i - m| + 4u |m|.
1. *Centres.* c' is within 2u R of the mean of its y_i (derivation of `Sum::over`, |c'| <= R), and that within u R of the mean of the x_i - m. With the last rounding |c - mean| <= u |c| + 3u R + second order. `check_fit` allows 2.2u |c| + 4u R. Two such centres (against the replay) differ by at most 2u |c| + 6u R; allowed are 4u |c| + 8u R.
2. *x - c for returned centres.* It differs from y - c' by at most u R + u |c| in this column. Over the columns these make a vector of length at most e (`shown`, with a factor 1.1). Labels: the two distances compared change by e each. Inertia: if vectors v_i change by at most e in length, sum w |v_i|^2 =: t changes by at most 2 e sqrt(t W) + W e^2, W = sum w (Cauchy-Schwarz).
3. *Inertia against the replay*, if every decision was clear. The crate and the replay have the same labels and work with y - c', each within (1 + 2 + 1) u R of x - mean plus second order. So the two differ by at most 8u R in a column; allowed are 10u R and second order, and then the bound of step 2. This is fine even where the returned centres are too coarse to give the inertia.
This is a hand derivation, tested by `shifted_columns` in `tests/checked.rs` and `check/tests/refuses.rs`.

# Random generators (tests only; no result rests on them)
- `tests/common/mod.rs`: splitmix64, the steps and constants of S. Vigna's `splitmix64.c` (2015), https://prng.di.unimi.it/splitmix64.c, dedicated to the public domain by its author (`LICENSE-splitmix64.txt`).

# Black box
scikit-learn 1.9.1 (BSD 3-clause) with NumPy 2.5.1 and SciPy 1.18.1 (both mainly BSD 3-clause): `k_means` and `kmeans_plusplus`. SciPy's `cluster.vq.kmeans2`, for the comparison in SPEC.md.
