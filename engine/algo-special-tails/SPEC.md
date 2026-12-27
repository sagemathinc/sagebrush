# tails: normal, chi-square, gamma, beta, t and F

One set of functions for every pack that needs a p-value, a critical value or the logarithm of the gamma function.
No dependencies, no unsafe code, no table of a law.

| function | value |
|---|---|
| `norm_sf(z)`, `norm_cdf(z)`, `norm_ppf(p)`, `norm_isf(q)` | the standard normal law |
| `chi2_sf(x, df)`, `chi2_cdf`, `chi2_ppf(p, df)`, `chi2_isf(q, df)` | chi-square |
| `gamma_pq(a, x)`, `gamma_ppf(p, a)`, `gamma_isf(q, a)` | the incomplete gamma functions P and Q |
| `beta_pq(a, b, x, y)`, `beta_ppf(p, a, b)`, `beta_isf(q, a, b)` | I_x(a, b) and 1 - I_x(a, b); y = 1 - x is an argument, so that an x near 1 keeps its digits |
| `t_sf(t, df)`, `t_cdf`, `t_ppf(p, df)`, `t_isf(q, df)` | Student's t; df may be infinite |
| `t_two_sided(t, df)`, `t_two_sided_isf(p, df)` | P(\|T\| > \|t\|) and the t >= 0 that gives it |
| `f_sf(f, d1, d2)`, `f_cdf`, `f_ppf(p, d1, d2)`, `f_isf(q, d1, d2)` | F; d2 may be infinite |
| `ln_gamma(x)` | for x > 0 |

`sf` is the upper tail P(X > x), `cdf` the lower one, `ppf` the inverse of `cdf`, `isf` the inverse of `sf`.
**Take `sf` and `isf` for a small upper tail; 1 - `cdf` loses it.**

**Arguments.** Degrees of freedom and shapes are any positive floats. NaN, or a parameter or probability outside its range,
gives NaN. x below the law's support gives the tails 0 and 1; infinity gives 1 and 0. For p = 0 and p = 1 a quantile is the end of the support.
A quantile outside the floats is 0 (from 2.2e-308 down) or infinity.

**Error.** In the tests, against mpmath at 60 digits or more, the relative error of a tail is below
1e-15 (1 + |ln tail|) sqrt(largest df), the smaller tail included; that of `norm_sf` and `ln_gamma` below 1e-15. This is measured, not proved, on 2,554
values with df from 1e-8 to 2e8 and tails down to 1e-300. sqrt(df) is what the rounding of the argument alone does.
Quantiles were put back into their tail: the probability comes back to what a change of x by 4e-15 of itself makes, or 4e-13 of itself.
At df > 2e10 the chi-square law was only compared with an integral of its density (9 digits).
A tail below 1e-300 may have fewer digits.

**Work.** 0.3 to 0.7 us a tail and 4 to 6 us a quantile at usual arguments (one core of a cloud machine). The sums get longer like the
square root of the degrees of freedom: `chi2_sf` 0.8 ms at 1e10, then constant; F with both large: 16 us at 1e6, 1.5 ms at 1e10, 0.14 s at 1e14
(with one of them large: constant). There is no cancel argument: with both degrees of freedom of F, or both shapes of beta, above
about 1e13 a caller that must react within 50 ms should know this.

**How.** Header comments in src/lib.rs, with the formula numbers; quantiles: src/quantile.rs.
