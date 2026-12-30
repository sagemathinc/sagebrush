# nu.opt-curve-fit: curve fitting with full inference

Crate `sagebrush-curve-fit`, library `curve_fit`. Plain Rust, std only, no `unsafe`.

## 0. What Sagebrush had before

(Now `scipy.optimize.curve_fit` is made of `Problem::fit`: `lib/_packs/descent_curve_fit.py`.) Partly covered, in Python: `lib/scipy/optimize.py` with `_lsq.py` (`least_squares`, method trf) and `_minpack.py`
(method lm); `lib/_matlab_optim.py` (`lsqcurvefit`). They minimise and return a point. There is no `curve_fit` and no
`scipy.odr`, and in `engine/` no curve fitting in Rust. Everything below except the bare minimisation is new.

## 1. The problem

n rows x_i of k regressors, responses y_i, a model f(x, b) with p parameters given by a callback on batches of rows
(`Model`) or on one row (`PointModel`), and optional standard deviations sy_i (1 when absent). With
r_i = (y_i - f(x_i, b))/sy_i the fit minimises

    C(b) = sum_i s^2 rho((r_i/s)^2)     subject to lower <= b <= upper.

| loss | rho(z) | tuning constant |
|---|---|---|
| `Squared` | z | 1 |
| `SoftL1` | 2 (sqrt(1+z) - 1) | 1 |
| `Huber` | z for z <= 1, else 2 sqrt(z) - 1 | 1.345 |
| `Cauchy` | ln(1+z) | 2.385 |
| `Bisquare` | (1 - (1-z)^3)/3 for z <= 1, else 1/3 | 4.685 |

C has no factor 1/2 (SciPy's `cost` has one). s is `Scale::Fixed(s)`, or `Scale::Mad(t)`:
s = t median|r| / 0.67448975, found by fitting and rescaling in turn until s changes by less than 1e-10 of itself, from
the least-squares fit. That iteration has no convergence proof; after 200 rounds the status is `IterationLimit`.

Derivatives in b and x come from the caller, or from differences: central, or by the parabola through three points on
one side where a bound or a value that is not finite is in the way.

**Difference steps.** Nobody knows beforehand on what length a model changes, nor how many digits its values have, so the step h
is found by trial, for every parameter (and for every entry of x). Steps h, h/10, h/100, ... are tried from
h = eps^(1/3) |b_j|, and longer ones if these do not suffice (in growing leaps while the values do not change at all). Every step is
compared with the longest one that is about ten times shorter. The estimated error of its derivative is

    |difference of the two derivatives| + e/h,

where e, the size of the errors of the values, is the largest of: eps |f| (or eps |b_j df/db_j| if that is larger); |difference of the
derivatives at h and at h'| times h', for every shorter step h' tried, since an error e of the values changes a derivative by about e/h';
and, if a still shorter step shows no change at all, half the least change that was seen, since such values come in jumps. If a longer step
agrees with its partner, sees almost no curvature and still contradicts this one, that difference counts as an error of this one.

A step is regular if the curvature term f(b+h) - 2 f(b) + f(b-h) shrank with h^2, or is small while the two derivatives nearly agree: a step
across a whole peak passes neither. A step that shows no change confirms nothing. The best is the regular step with the least estimated error;
the search ends at 1e-8 of the derivative, or where shorter steps only show more of the errors. A column is taken as 0 if the best
step shows no change above rounding; where longer ones show a change, up to 12 more are tried first. At most 24 steps are compared at a time. In rows that do not change at all a change could hide below
eps |f|; this counts unless it is below 1e-6 of the largest change in another row.

The steps are used again while they look as good as when they were found, and are searched anew before the end. If the estimated error of a
column is still above 0.1 % at the solution, the status is not `Converged`. **All this is a measurement, not a bound**: values with
few digits can agree by chance, and an effect that no tried step meets is not seen. With `typical` the caller fixes the steps,
h = eps^(1/3) max(|b_j|, typical_j/100); then nothing is searched, and nothing is checked but the rank (section 5).

`bands` and `function` choose the steps row by row, by the same rule. If the errors of the derivatives could change a standard error by more than 1 %
(for a band also: by more than 1e-6 of the least sy), the answer is `Error::RoughDerivative` with the row. That is also the answer where g has a kink at the
estimate, like |b0 - estimate|: there is no derivative.

## 2. Input range and error cases

Errors are values of `Error`: wrong lengths (`Shape`); no data, no parameters, or an unknown parameter number (`Empty`);
NaN in x, y or sy, or infinity in x or y, with its row (`BadData`); sy not positive and finite, or 1/sy not finite (`BadSigma`); an
option out of range (`Option`); absolute errors without sy, or in `fit_odr` without sx or, for an explicit model, without sy (`MissingErrors`); a start outside the bounds; a model that is
not finite at the start; a parameter marked linear that is not (`NotLinear`); a wrong derivative, if the check was asked
for (`WrongDerivative`); too few digits for a standard error by differences (`RoughDerivative`, section 1); a robust scale of 0 (`ZeroScale`); a question the fit cannot answer (`NotAvailable`);
`TooLarge`; `Cancelled`; an error string of the callback (`Model`).

* `Nan::Omit` drops rows with a NaN; `Fit::rows` lists those used. Infinities are never dropped.
* No limit on rows, parameters, starts, points of a profile or dimensions but the address space (`TooLarge`). The data are scaled by a power of 2, so without `linear` parameters,
  standard errors and limits come out the same for data of sizes such as 1e-200 or 1e200 (tested, not proved). **With `linear` this fails for large units**, from
  about 1e12 upwards (section 4). `rss`, `cost` and other sums of squares are
  then outside the range
  of doubles and come back as 0 or infinity. For `fit_odr` sx and sy must lie in 1e-140..1e140 (sx may be 0), and squares of the
  residuals that overflow at the start are an error (`Option`). So are data whose squares would lose digits by underflow: when the largest
  |x|/sx of a column is not 0 but below 1e-130, or when at the end the largest of all |y|/sy and |f|/sy is. (No smaller
  sx and sy are found for the caller: data of size 1e-165 need sx and sy of that order, which is outside the range, or other units.)
* Very different sy are allowed: one row with a tiny sy pulls the curve through its point, and its rounding errors are not taken for
  those of the other rows. But if the derivatives in such a row are not 0 and its 1/sy is some 1e10 times that of the others, the other
  directions fall below `rank_tol` and count as undetermined; the parameters themselves may then be off, too, with the status `Converged` (a reviewer saw a sum of 34.97 instead
  of 32.96). With difference derivatives and a redundant parameter a ratio of 1e6 was enough to lose a direction in 3 of 800 designs.
* Memory is O(n (p + k)), with a constant that is not small: at the peak several matrices of n p doubles and some tens of vectors of length n; in `fit_odr`
  around 50 such vectors, and more than 100 with values of few digits. These are observations and no bounds. Nothing here protects a machine with little memory: the caller must know what a fit needs
  (`engine/algos-descent/src/curve_fit.rs` has a bound for `fit` without x).
* The stop function is asked before every evaluation, inside the QR, Gram-Schmidt and large SVD loops, those of the certificate included, and once for every row of
  the covariance. The leverages ask it once for every parameter. Not asked: `sandwich`, which costs O(n p^2).
* Hard input can take long before it ends as `IterationLimit` or an error: a reviewer saw 7 to 14 s in `fit_odr` for at most 11 rows of wild numbers.
* Values that are not finite away from the start shorten the step to a tenth.
* No panic of our own is known; input meant to cause one is tested (`tests/hostile.rs`, `tests/steps_and_refusals.rs`). That is no
  proof. A panic of the caller's callback, or a failed allocation, passes through.
* A fit is refused (`Shape`) by every question asked of a problem that uses other rows (their numbers are compared) or, where the problem has
  bounds or typical sizes, has another number of parameters, and when its public vectors or matrices were cut. A fit of other data with the same row numbers is not recognised.
* Bounds closer together than some 80 eps |b_j| leave no room for a difference derivative: `NarrowBounds`.
* n <= p. If the certificate passes: for n < p the status `Interpolates` and no errors of any kind; for n = p with full rank `Interpolates`, no errors for relative sy
  (nothing to estimate s from), errors for absolute sy. For n < p the name says only that there are fewer rows than parameters: if rows contradict each other
  (two y at one x), the residuals are not 0. In `fit` with the squared loss, residuals within 1000 times their rounding errors are corrected by up to three more Gauss-Newton steps, with or
  without `linear`, because one linear solve can leave a little too much; in some 8000 random polynomials with n <= p, in 5 ways each, the status was then always `Interpolates`. That is
  observed, not proved. A search can also end elsewhere, with residuals that are not rounding errors. If the certificate fails there, the status is `Stalled` or `IterationLimit`. If it passes with a rank
  below n, the status for n = p is `Converged` (11 of 1000 fits of b0 exp(-b1 x) + b2 through 3 points), but for n < p it is still `Interpolates`: a peak on a background, 4 parameters, through
  (0, -1.2), (1, -0.6), (2, -1.5) can end with the residuals -0.3, 0.3, 0 and rank 2 (`tests/merge.rs`). So for n < p look at `rss`.

## 3. The search

Levenberg-Marquardt in trust-region form (More 1978): min |r + J d| with |D d| <= delta, D the largest column norms
seen so far. J D^-1 = QR, then the SVD of R by one-sided Jacobi rotations; the multiplier by Hebden's iteration.
A parameter at a bound that the gradient pushes outward is frozen; bounds the step hits are fixed there and the rest is
solved again.

The QR uses reflectors H = 1 - 2 v v'/v'v with v = x - a e_1, a = -|x| if x_1 > 0 and |x| if not, for the part x of a column from the diagonal down: v'v = 2 (|x|^2 - a x_1) = 2 v'x, so that
H x = x - v = a e_1. For x = 0, H = 1 will do; that row of R still holds what the later columns have there, so that a parameter without effect does not change the fit of the others.
 Where the search would end because the step is negligible, that step is still made if it reaches a bound; so a parameter that differs from its
bound by rounding errors only is put on it (observed, not proved). When the predicted decrease is lost in the rounding of C (tangent part squared <= 1e-13 C + 0.1 L, with L = sum |r_i| u_i, u_i = 4 eps |y_i|/sy_i), plain
Gauss-Newton steps follow as long as each shrinks the tangent part to below 0.9 of the last. `geodesic` adds half the
geodesic acceleration (Transtrum and Sethna) if 2|a| <= 0.75|v| in the scaled norm.

**Robust losses.** With J the derivative of the residual vector, z = (r/s)^2:
dC/dr = 2 rho' r and (1/2) d2C/dr2 = rho' + 2 rho'' z =: h^2. The rows are replaced by r~ = (rho'/h) r, J~ = h J. Then
J~'r~ = J' rho' r is exactly half the gradient of C, and J~'J~ = J' h^2 J is its Gauss-Newton curvature. h^2 can be zero
or negative (Cauchy, bisquare, Huber beyond 1), so it is lifted to at least 0.01 rho'. This changes the path, not the
stationary points, since the gradient stays exact. Rows with rho' = 0 are dropped.

**Certificate** at the end, recomputed from the final point (for a robust loss from r~, J~), for the parameters neither
fixed nor pressed against a bound. r_T is the part of r in the range of J, r_N the rest, q the rank:

* `relative_offset` = (|r_T|/sqrt(q)) / (|r_N|/sqrt(n-q)) (Bates and Watts); `cos_angle` = |r_T|/|r|; r_N includes what lies in the directions given up by the
  rank decision;
* `scaled_gradient` = max_j |J_j'r| / (|J_j||r|); `at_rounding_level`: rounding errors alone explain r_T, or C is 0.

"Explain" is this: every row may be wrong by u_i = 4 eps (|y_i| + |f_i| + sum_k |b_k df_i/db_k|)/sy_i at the final point; the sum stands for large terms that cancel in f.
Of all errors with the same part in the range of J as r the least one is taken (a linear problem), measured in these units; it must be at most 1 in the root mean square. So a row with a
tiny sy, or large values at the start, says nothing about the other rows. A model that loses more digits than that inside cannot pass
in this way, only by the offset.

The claim is about the Jacobian in use: with difference derivatives their own errors can leave a part of the gradient that is far larger than rounding errors, though small
in the relative offset (1e-11 for a weighted line in our check).

With rank 0 there is no direction to judge: the three numbers are NaN, and only residuals within their rounding errors pass.

`Converged` means relative offset < `offset_tol` (0.001; any finite positive number is taken, and a large one makes the word empty), or rounding level; and that the rows with weight determine as many
directions as all rows do (a bisquare loss can leave rows without weight, or all of them). Else `Stalled` or `IterationLimit`.
*The certificate shows a stationary point of the model linearised with the Jacobian in use, nothing more: not a minimum, not
the global one.* So look at `rank` beside `status`. Example: b0 exp(-b1 x) + b2 from the start (0, 0, 0), where the rate has no effect because b0 = 0. For x = 0..4 and y = 2, 1, 0, 1, 2 the fit
ends as `Converged` at a constant, with the sum 2.8 and rank 2 of 3 (infinite errors), though the sum 2 can be reached. If the caller's derivative is wrong it is wrong too; `check_derivative` compares it with differences at the
start.

Cost of one iteration: one Jacobian (by differences 2p evaluations of all n rows; at least 4p at the first and near the last
point, where the steps are searched), O(n p^2 + p^3) arithmetic, and at
least one evaluation. Memory O(n p). With 1000 parameters a linear fit takes minutes (94 s and 336 s were seen, both on busy machines).

An extreme `radius` (1e-300), or `typical` sizes that are absurd for a nonlinear model (1e300), can leave the search at its start; the status is then `Stalled`.

## 4. Linear parameters (variable projection)

The model must be f = f_0 + sum_m c_m phi_m(a). It is used only through the callback: f_0 is f at c = 0,
phi_m = f(c = e_m) - f(c = 0). Linearity is tested at the start (each c_m alone, and all together), to 1e-9; this is a test at
sample points, not a proof, and it refuses models whose values have fewer digits than that.
**The unit steps in c fix the units**: where the rest of the model (a held parameter) is some 1e12 times larger than phi_m, the 1 is lost in its rounding errors, phi_m is wrong or 0, and the fit ends as
`Stalled`, or the profile limits, for which a parameter is held, as `Edge` near the estimate. Then choose other units, or leave `linear` empty.
For given a the best c is the least-squares solution (the shortest in scaled variables if
Phi loses rank). In this section r = f - y (times 1/sy), the negative of section 1. Then r(a) = r_0 + Phi c, and with U an
orthonormal basis of range Phi, Phi = U S V' D, D_k = dPhi/da_k:

    dr/da_k = (I - UU') (df/da_k) - U S^-1 V' D^-1 (D_k' r).

*Proof.* dr = df/da_k + Phi dc. Differentiate the normal equations Phi'r = 0: D_k'r + Phi'(df/da_k + Phi dc) = 0, so
Phi dc = -UU' df/da_k - Phi (Phi'Phi)^-1 D_k'r. (Full rank of Phi is assumed.) `Full` uses both terms, `Kaufman` the first
only. As r is orthogonal to U, both give the same gradient and so the same stationary points.
Covariance, certificate and t limits come from the full Jacobian in all parameters, as without elimination.
Only for the squared loss and for linear parameters without bounds.

## 5. Covariance and rank

J = weighted Jacobian of the free parameters, scaled to unit columns, = U S V'. The rank counts singular values above
`rank_tol` (1e-10) times the largest; a `rank_tol` below max(n, p) eps counts as that, and the rank is at most n. With difference
derivatives it must also be above 3 e, where e^2 is the sum of the squares of the estimated relative errors of the columns (section 1): errors E of the scaled
matrix move a singular value by at most |E| <= e (min-max form: ||(A+E)x| - |Ax|| <= |E||x| for every x), so that a smaller one may be 0. A combination that has an effect, but a smaller one than these
errors, counts as undetermined as well; then only a derivative from the caller can show it. (Two rates of decay that differ by 0.3 % are an example.) The
errors are estimates, so this is a rule and no proof. With `typical` they are taken from the one step there is: its rounding errors, and
(2 bend/change)^2/6, the truncation error if f''' = f''^2/f'. A derivative given by the caller is taken to be right to rounding errors.
`Fit::sv_ratio` is smallest/largest.

* cov = sigma^2 (J'J)^-1. `Errors::Relative`: sigma = s = sqrt(rss/(n - rank)), t law with n - rank degrees of freedom.
  `Errors::Absolute`: sigma = 1, normal law. The choice is explicit; relative weights are never taken for absolute.
* The null directions of this J, as computed, are listed in `undetermined`: to first order the data do not determine them
  there. Elsewhere, for example from a
  better start, they may. A parameter whose unit vector has a component above 1e-6 in one of them
  has infinite standard error, limits -inf..inf and NaN covariances. The same holds for functions g(b) and bands. The
  others get their errors from the determined part: if a parameter has no effect at all (a column of zeros), these are the errors of the fit without it. If the rank is not full, these can be far too small: a component below 1e-6 in a direction with an
  enormous error is left out. (A reviewer's runaway fit, b0 = 9.7e4 and b2 = -9.7e4, gave b1 the error 5.7e-7, where the full inverse in 40 digits has 11.3.)
* A parameter pressed against a bound counts as fixed there: standard error NaN, the others conditional on it.
* Robust losses: cov = K^2 [sum psi^2/(n-p)] / [mean psi']^2 (X'X)^-1, K = 1 + (p/n) var(psi')/mean(psi')^2 (Huber's
  first form with his small-sample factor), normal law. No covariance if mean psi' <= 0. The size of the errors always comes from the
  residuals here: `Errors::Absolute` changes nothing for a robust loss.
* `sandwich`: (J'J)^-1 (sum u_i^2 J_i J_i') (J'J)^-1, u_i^2 = r_i^2 (HC0), times n/(n-p) (HC1), over 1-h_i (HC2), over (1-h_i)^2 (HC3). A row with
  leverage 1 has no u_i^2 in HC2 and HC3: all entries for the free parameters are NaN.

These are the linear approximation. For a model linear in b and independent normal errors the covariance, t limits, bands
and F tests are exact; for others they are approximate, and nothing here bounds the error. Use the profile.

## 6. Profile limits

S(v) = min of C with b_j = v, as far as it is found: a local minimum, followed from the estimate (see below). tau(v) = sign(v - b_j) sqrt((S(v) - S_min)/sigma^2); delta = (v - b_j)/se. A limit is
where |tau| reaches the two-sided critical value (t, or normal for absolute errors), solved to 1e-6 of it or better.

A point counts only if its own certificate passes with a relative offset below 0.001 (or by rounding errors), in the parameters that are left, with derivatives good to
0.1 %, and if the errors of the values, estimated as below, move tau^2 by at most 1 % of the square of the critical value. The search starts from the neighbouring point; if it ends without a certificate it is repeated with geodesic acceleration, then from the estimate and
from the prediction of the linear approximation. If the constrained fit has lost a direction that the fit had, the certificate says nothing in that direction: the search is
repeated from points moved along it by up to half the size of a parameter, both ways. How a limit ends:

* `Crossing`: |tau| at the limit is the critical value, at a certified point.
* `Open`: followed until the parameter or the step left the range of doubles, or 60 times outward, and never reached: the limit is given as infinite. Every step goes at
  least to the next double, so that `Open` is never said without a look at the profile.
* `Bound`: the parameter's own bound comes first.
* `Edge`: beyond this point no constrained minimum could be certified, or the model is not finite there, or tau jumps. |tau| is still below the critical value here, so the
  limit lies further out or does not exist. The value is where the search ended; it says nothing about the data. Example: for b0 exp(-b1 x) + b2 exp(-b3 x) with x >= 1, tau often tends
  to a constant below the critical value as b3 grows, while b2 grows like exp(b3): the end is then near b3 = 709, where doubles end.

**Data without noise have no useful profile limits.** For relative noise up to about 1e-12 almost every limit is `Edge` at or near the estimate: the next double is already beyond the
critical value, or the sums are lost in the rounding errors of the values. Without any residual, relative errors are 0 and there is no profile (`NotAvailable`).

What this does not show: the limit is the *first* crossing found going outward, so a profile that comes down again further out is not seen. **Each point is a local minimum.** If
the constrained problem has a second one with a smaller sum, found by none of the starts above, tau is too large and the limits are too narrow; nothing reports that,
unless C falls below S_min: then `better` holds the point and the limits must not be used. C counts as smaller only if the difference is larger than what errors
of the values can do to both sums: sum u_i (2|r_i| + u_i) with the u_i of section 3, and the same with the errors that the difference steps
showed. Without this, large terms that cancel (b0 = 1.6e14, b2 = -1.6e14 in b0 exp(-b1 x) + b2) pass for a better fit. A model that loses more digits than that
inside can still do so. With other options (`linear`, `geodesic`) another
branch may be followed.

How often a limit is on such another branch, for the limits of b0 in b0 exp(-b1 x) + b2 (truth 5, 0.7, 1; x evenly spaced up to 5; 1000 fits a row; `examples/branch.rs`, a scan
over b1 with the best b2 in closed form):

| noise | n | crossings | on a branch that is not the constrained minimum | limits contain the true b0 |
|---|---|---|---|---|
| 0.05 | 10 | 2000 | 0 | 965 |
| 0.1 | 10 | 2000 | 0 | 959 |
| 0.1 | 20 | 2000 | 0 | 942 |
| 0.3 | 20 | 2000 | 5 | 949 |
| 0.3 | 10 | 1970 | 130 | 954 |

In one such data set the upper limit is 6.74 where a reviewer's search for the global minimum gave 13.6. Tabulated points can have a tau that is too large for the same reason. For sums of exponentials the other branch is often the
same curve with its terms exchanged.

Cost: each point needs one constrained fit if all goes well, but up to 4 starts, with more searches along lost directions; a limit takes up to some 260 points. On a hopeless
fit a profile can take many seconds (a reviewer saw 10 for n = 8).

## 7. Bands, functions of b, tests

g = df/db at x, se = |g| in the covariance. Half widths at level 1 - a, p the rank:
curve t(a) se; curve at all x: sqrt(p F(a; p, nu)) se; new observation t(a) sqrt(se^2 + sigma^2 sy^2); m new observations
at once: min(t(a/m), sqrt(m F(a; m, nu))) sqrt(se^2 + sigma^2 sy^2).

*Proofs for linear models.* By Cauchy-Schwarz max_g (g'(b^-b))^2/(g'Cg) = (b^-b)'C^-1(b^-b), which is p F-distributed: the
second holds for all x together. The same argument in the m prediction errors, and the union bound, give the two values of the last;
the smaller may be taken because the choice does not depend on y.

After a robust fit sigma is the factor of the M-estimator (section 5), also in the bands for new observations. With outliers it is not the spread of the data, and
these bands say nothing about the chance of an outlier.

* `function`: any g(b): gradient by differences, se = sqrt(g'Cg) (delta method, first order); refused if g has too few digits (section 1).
* `lack_of_fit`: rows with equal x are replicates. F = (SS_lack/(m - p)) / (SS_pure/(n - m)), m groups.
* `criteria`: Gaussian log-likelihood, k = rank (+1 if sigma is estimated), AIC, AICc = AIC + 2k(k+1)/(n-k-1) (infinite if
  n <= k+1), BIC, R^2 about the weighted mean and adjusted R^2. `R2_WARNING` belongs beside every R^2 shown.
* `runs`: signs in data order. Exact law: 2k runs are k groups of each sign in two orders, so
  P(2k) = 2 C(n1-1,k-1) C(n2-1,k-1)/C(n,n1), and likewise for 2k+1. Exact if all orders of signs are equally likely;
  residuals of a fit satisfy that only approximately.

## 8. Errors in both variables

`fit_odr` minimises sum (e_i/sy_i)^2 + sum (d_ic/sx_ic)^2, e_i = f(x_i + d_i, b) - y_i, over b and all d. sx_ic = 0 holds
that entry exactly. An implicit model (y absent) has e_i = 0 as constraint.

**Elimination.** g_i = df/db, h_i = df/dx, S_i = diag(sx_i), v_i = sy_i^2. The damped step minimises
sum (e+g's+h't)^2/v + |S^-1(d+t)|^2 + L|S^-1 t|^2 + L|D s|^2. Put u = t + d/(1+L): apart from a constant the row is
(A + h'u)^2/v + (1+L)|S^-1 u|^2 with A = a + g's, a = e - h'd/(1+L). Its minimum over u is A^2/(v+w), w = |S h|^2/(1+L), at
u = -S^2 h m/(1+L), m = A/(v+w). So s solves a least-squares problem with n rows g_i/sqrt(v_i+w_i), a_i/sqrt(v_i+w_i),
and t_i = -(d_i + S^2 h_i m_i)/(1+L). One step costs O(n(p^2 + k)). With v = 0 the same formulas hold: that is the constrained step.

Explicit models: Levenberg-Marquardt. Implicit ones: a quadratic penalty tightened in six levels, then undamped steps on the
constraints. For those there is no descent proof. `infeasibility` (largest distance of a fitted point from the
curve, in units of the rms shift) must be below `offset_tol` for `Converged`.
Covariance: sigma^2 (G'(V + H S^2 H')^-1 G)^-1. That is the b block of the inverse of the full extended J'J (Schur complement and
Woodbury), sigma^2 = sum/(n - rank) or 1. It is first order in the errors of x.

The certificate is as in section 3, for all 2n rows in (b, d), with the rank as q and n - q degrees of freedom; for `at_rounding_level` rounding errors must explain the
reduced problem and, in every row, the shift that is still missing. The derivatives in x are searched entry by entry and count for the 0.1 %, too.
The rank is that of section 5 for the reduced problem. An undetermined parameter shows by its infinite standard error (there is no list of directions). With
redundant parameters the search often ends as `Stalled`.

When the data meet the curve to rounding errors, the status can be `Stalled` though the point is right: 11 of 1000 cubics through 8 exact points, 4 of 1000 with n = p = 4. There is no
correcting step here as in `fit`.

If all x are equal, the best line with errors in both variables is vertical, which y = b0 + b1 x cannot be: the slope grows until the status `IterationLimit`, with rank 2 and finite standard errors that mean
nothing.

Not offered here: bounds, correlated errors of x and y, robust losses, omitted rows, profiles, `GlobalModel` (its first column, the number of the set, would be varied by the
differences in x; the answer is `Error::Model`, also with sx = 0).

## 9. Laws

ln Gamma, the tails and the quantiles are the shared crate's (engine/algo-special-tails, whose SPEC.md has the formulas and the measured errors).

## 10. Many starts, shared parameters

`halton(i, dim)`: radical inverses of i in the first primes, kept below 1. `multi_start` fits from `starts` points of a box and returns the
best, the distinct minima with hits, and the number of failed starts. The list keeps the first hit of every minimum and `best` the least C, so that `minima[0].cost` can exceed `best.cost` in the last digits. Two results are one minimum if C agrees to 1e-6 of itself and every
parameter to 1e-4 of itself or 0.01 of its standard error (by the residuals), both up to rounding: errors of 1e-11 of each row, carried over to the parameters by the
linear approximation. In an
undetermined direction
every value counts as the same. This is a convention: two minima closer than that are counted once. Several minima that are the
same up to the order of terms count separately. No number of starts proves a global minimum; Halton points are
poorly spread in high dimension.

`GlobalModel` joins data sets into one problem: column 0 of x is the number of the set, `map` says which global parameter each
of its parameters is. Sets without sy count with sy = 1. Sections 1 to 7 apply, section 8 (`fit_odr`) does not; `parts` splits the rss by set.

## 11. What is proved

Proved above, in exact arithmetic: the gradient after reweighting (3), the projected derivative (4), the elimination and the
covariance of section 8, the simultaneous bands for linear models (7), the runs law (7), the even parts (9).
Not proved: that a difference derivative is as good as estimated, and so that a redundant parameter is always found, convergence from any start, a minimum or global minimum, the size of rounding errors, the coverage of any limit for a
nonlinear model. `rank_tol` is a convention, and so is every other tolerance named here.
