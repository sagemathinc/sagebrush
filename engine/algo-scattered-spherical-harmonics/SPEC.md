# itp.spherical-harmonics: spherical harmonic analysis and synthesis, rotation, spectra, smoothing

Colatitude q in [0, pi], longitude f, unit sphere S, area element sin q dq df. Degree l, order m, |m| <= l <= L.

## 0. What our code already has
`~/sagebrush-src/lib/scipy/special.py:1673` (`sph_harm_y`), `:1667` (`assoc_legendre_p`) and `lib/_special.py:4147` evaluate one function at one point in
scalar Python. There is no transform, grid, fit, spectrum or rotation. Nothing here replaces those functions.

## 1. Functions and conventions (`conv.rs`)
P_lm(x) = (1-x^2)^(m/2) d^m/dx^m P_l(x) for m >= 0, without the Condon-Shortley (CS) sign.
A `Convention` is a `Norm` and the flag `cs_phase`; with the flag every function of order m gets the factor (-1)^m.

Real functions, `RealCoeffs`: f = sum_l sum_{m=0..l} (C_lm cos mf + S_lm sin mf) N_lm P_lm(cos q), S_l0 = 0.

| Norm | N_lm (real) | integral of the square |
|---|---|---|
| `Orthonormal` | sqrt((2-d_m0)(2l+1)/(4 pi) (l-m)!/(l+m)!) | 1 |
| `Geodesy4Pi` | sqrt((2-d_m0)(2l+1) (l-m)!/(l+m)!) | 4 pi |
| `Schmidt` | sqrt((2-d_m0)(l-m)!/(l+m)!) | 4 pi/(2l+1) |
| `Unnormalized` | 1 | 4 pi (l+m)!/((2-d_m0)(2l+1)(l-m)!) |

Complex functions, `ComplexCoeffs`: f = sum c_lm Y_lm, Y_lm = N_lm P_l|m| e^(imf) for m >= 0 with the same N_lm but without the factor (2-d_m0).
For m < 0: Y_(l,-m) = (-1)^m conj Y_lm in the three normalised conventions, with or without the CS sign. In `Unnormalized` the function is built on
P_l^(-m) = (-1)^m (l-m)!/(l+m)! P_l^m, so Y_(l,-m) = (-1)^m (l-m)!/(l+m)! conj Y_lm.
Default: `Orthonormal` with the CS sign (DLMF 14.30.1, SciPy `sph_harm_y`). Every result carries its convention; `Convention::name` prints it.
Conversions multiply by the ratios of the N_lm. "Exact" means the formula is exact; in f64 a factor is rounded. A coefficient too large for f64 is
`Error::Range`, never infinity. A coefficient below 2^-1022 is treated according to the convention of the result:
- normalised (three conventions): it is rounded to a multiple of 2^-1074, perhaps 0, as in every f64 operation. The error of the coefficient is at most 2^-1074.
- `Unnormalized`, coming from another convention or from an analysis, a rotation, `fit`, `to_real` or `to_complex`: `Range`, because its functions can be so
  large that the lost digits matter.
- `Unnormalized`, computed by `linear_combination`, `filter`, `heat_smooth`, `gaussian_smooth`, `laplacian` or `poisson` from coefficients in the same
  convention: `Range` if digits are lost and the same coefficient in the orthonormal convention isn't 0 in f64. A result without loss (a factor 0 or 1, an exact
  difference) is returned. If the orthonormal coefficient is 0 in f64, so at most 2^-1075, the answer is rounded: the same steps in
  the orthonormal convention would lose this coefficient too, and strong smoothing gives 0 and not an error.

In `Unnormalized` `Range` comes early: an orthonormal coefficient 1 at m = l from l = 151 on, and a real unnormalised coefficient 1 at m = l can't
become complex from l = 86 on, because c_(l,-l) contains (2l)!.
**Wide numbers** (`scaled.rs`). Conversions, products and sums of coefficients and the operators of section 7 are computed as m 2^e with an integer e, and only the answer is rounded to f64.
So none of these intermediate results overflows or underflows.
An operation on two expansions of different convention (or degree) is refused: `ConventionMismatch`, `DegreeMismatch`.
Real <-> complex: for m > 0, c_lm = (C_lm - i S_lm)/sqrt 2 (normalised) or (C_lm - i S_lm)/2 (unnormalised), c_l0 = C_l0. `to_real` splits f = g + i h with g, h real.

## 2. Legendre functions (`legendre.rs`)
p_lm(q) = sqrt((2l+1)/(4 pi) (l-m)!/(l+m)!) P_lm(cos q). For fixed m, with t = 1 - cos q = 2 sin^2(q/2):

    p_mm = sqrt((1/4 pi) prod_{k<=m} (2k+1)/(2k)) sin^m q,   e_m = 0
    r = sqrt((2l+3)(l+1+m)/((2l+1)(l+1-m))),  u = r (l-m)/(l+m+1),  v = r (2l+1)/(l+m+1)
    e_(l+1) = u e_l - v t p_l,   p_(l+1) = r p_l + e_(l+1)

Proof that this is the usual recursion. With U_l = d^m P_l/dx^m, (l+1-m) U_(l+1) = (2l+1) x U_l - (l+m) U_(l-1) (the derivative form of
DLMF 14.10.3). U_l(1) = (l+m)!/(2^m m! (l-m)!), so for G_l = U_l/U_l(1): (l+m+1)(G_(l+1) - G_l) = (l-m)(G_l - G_(l-1)) - (2l+1) t G_l, because the
three coefficients satisfy l+m+1 = 2l+1 - (l-m). Put p_l = S_l G_l and e_l = S_l (G_l - G_(l-1)); r is S_(l+1)/S_l. QED.
Why: cos q rounds away the digits of small q, t doesn't. `check/recursion.py` shows the effect at L = 2000; no error bound is proved.
Southern points use p_lm(pi - q) = (-1)^(l+m) p_lm(q), so 0 <= t <= 1.
Scaling (Schaeffer 2013, section 3.5): p_mm is held as p 2^(-512 k); whenever |p| > 1 and k > 0, p and e are multiplied by 2^-512 and k drops by 1.
`legendre` gives N_lm P_lm of the complex functions (without the factor sqrt 2 of the real ones), its q-derivative and its quotient m/sin q.
The quotient is a sum of two terms of the size of the gradient, about l, that can cancel: its error is relative to l, so for small m at high degree it has
fewer correct digits than the value (1.8e-11 absolute at l = 2000, m = 1, q = pi/2).
`legendre` keeps the wide exponent until the factor of the convention is applied: an answer below 2^-1022 is rounded to 0 or a subnormal number, an
answer too large for f64 is `Range`.
A synthesis keeps the sum of an order in the same scaled form, with the largest coefficient (orthonormal) brought to 2^900. So what is lost by
underflow is below 2^-1900 times the largest orthonormal coefficient, also where the function is tiny beside its maximum.
An analysis and the matrix of `fit` take p_lm below 2^-512 as 0, an error of about 2^-512 relative to the largest value on the grid or in the matrix.

Derivatives without division by sin q, so also right at the poles (p_lk = 0 for k > l):

    dp_lm/dq   = (1/2)[sqrt((l+m)(l-m+1)) p_(l,m-1) - sqrt((l-m)(l+m+1)) p_(l,m+1)],   dp_l0/dq = -sqrt(l(l+1)) p_l1
    m p_lm/sin q = (1/2) sqrt((2l+1)/(2l-1)) [sqrt((l+m)(l+m-1)) p_(l-1,m-1) + sqrt((l-m)(l-m-1)) p_(l-1,m+1)]   (m >= 1)

The first relation used twice gives the second derivative that `legendre_at` and `legendre_table` return (`many.rs`), with a_m = sqrt((l+m)(l-m+1)) and a_k = 0 for k > l:

    d2p_lm/dq2 = (1/4)[a_m a_(m-1) p_(l,m-2) - (a_m^2 + a_(m+1)^2) p_lm + a_(m+1) a_(m+2) p_(l,m+2)]   (m >= 2)

and for m = 0, 1 the same with p_(l,-1) = -p_l1 and p_(l,-2) = p_l2. The sums are formed before the wide exponent is dropped, so tiny derivatives are right too.

## 3. Grids (`grid.rs`)
Values are stored row by row, north to south; longitudes lon0 + 2 pi k/nlon. `longitudes` returns these sums in f64, so for a huge lon0 its answers lose
digits (for lon0 = 1e300 they are all 1e300); the transforms don't use them, but turn by the angle lon0 itself. Weights w_j refer to dx, x = cos q; their sum is 2.

| Kind | n colatitudes | rule | exact for degree in x | smallest n for L |
|---|---|---|---|---|
| `GaussLegendre` | zeros of P_n | Gauss | 2n-1 | L+1 |
| `DriscollHealy` | pi j/n, j < n | Fejer's second, weight 0 at the pole | n-1 (n even), n-2 (n odd) | 2L+2 |
| `Equiangular` | pi (j+1/2)/n | Fejer's first | n-1 (n even), n (n odd) | 2L+1 |
| `ClenshawCurtis` | pi j/(n-1) | Clenshaw-Curtis | n-1 (n even), n (n odd) | 2L+1 |

`for_degree` takes 2L+2 latitudes for both equiangular kinds. The last three are interpolation rules: k nodes give degree k-1, and one more for
odd k, because the rule is symmetric. An interpolation rule is determined by its nodes, so for n = 2B `Equiangular` has the weights of Kostelec and
Rockmore's sampling theorem and `DriscollHealy` those of Driscoll and Healy (each up to the constant factor), as those are exact for degree < 2B.
**Analysis is exact** (in exact arithmetic) for functions of degree <= L if the rule has degree >= 2L and nlon >= 2L+1: f conj Y_lm summed over the
longitudes leaves only the orders that agree (their difference is at most 2L < nlon), and what is left is a polynomial in x of degree <= 2L.
A smaller grid is refused: `GridTooSmall`. Synthesis needs no smallest grid; too few longitudes only fold orders and the values stay right.
Limits: only those of the index arithmetic, which must hold with 32-bit addresses (wasm32): nlat <= 2^16 - 1 (its square is needed for the weights), nlon <= 2^30 (the padded
length of the FFT), nlat nlon <= 2^29 (as many f64 as 32-bit addresses can tell apart), L <= 2^15 - 2 (squares of 2 (L+1)). Above them `GridShape`, `TooLarge` or `Degree`. A NaN or an infinity among the values is `NonFinite` with its index (use `fit`).
`integral`, `mean`, `inner_product` are the weighted sums; `inner_product` is the integral of f g if deg f + deg g is within the exactness and < nlon.
The products are formed as wide numbers and summed in units of the largest one, so only an integral that doesn't fit f64 is `Range`; `mean` needs only the mean to fit.
The nodes of `GaussLegendre` come from Newton's method in q, started at pi (4j+3)/(4n+2), the zero of the first term of DLMF 18.15.12.

## 4. Transforms (`transform.rs`)
Real functions: FFT in longitude (two rows in one complex FFT), Legendre sums with the recursion of section 2 on the fly. No Legendre tables are stored.
Cost O(L^2 nlat + nlat nlon log nlon) operations; memory 4 (scalar) or 8 (vector) numbers for each pair of latitudes and order, besides input and output.
At P points: O(L^2) for each point. Complex functions are two real ones, so a real function has a result that is real by construction, and
`to_complex` satisfies c_(l,-m) = (-1)^m conj c_lm bit for bit in the three normalised conventions.
Coefficients are changed to orthonormal ones and scaled in one step as wide numbers, and values are scaled by the largest value in a row whose weight isn't 0.
So only an answer that doesn't fit f64 is an error (`Range`; for small coefficients see section 1). Angles outside [-2 pi, 2 pi] are first reduced
through their sine and cosine, because m times a large angle has lost its last digits; so any finite longitude is right to a few 1e-16 radians
(an f64 near pi has steps of 4.4e-16).
**FFT**, derived here (it is the form of Govindaraju et al. 2008, figure 2, with the twiddle factors before the butterfly). Let w_N = e^(-2 pi i/N) and
s | n. Put T_s[b s + k] = sum_{i<s} x[b + i n/s] w_s^(ik) for 0 <= b < n/s, 0 <= k < s; T_1 = x and T_n is the transform. For a radix r with
rs | n and M = n/(rs), split i' = j + r i in T_rs[b r s + k + q s] = sum_{i'<rs} x[b + i' M] w_rs^(i'(k + qs)). As r M = n/s, w_rs^(r i (k + qs)) = w_s^(ik)
and w_rs^(j(k + qs)) = w_rs^(jk) w_r^(jq), this is

    T_rs[b r s + k + q s] = sum_{j<r} w_r^(jq) w_rs^(jk) T_s[(b + j M) s + k],   and (b + j M) s + k = b s + k + j n/r.

The code does this step for each radix (4, 2, 3, 5, 7, 11, 13); lengths with a larger prime factor use Bluestein's algorithm with a power of 2.
**Gradient**: (df/dq, 1/sin q df/dphi). Pole rule: at q = 0 or pi the components are the limits along the meridian of the given longitude.
**Vector fields**: V = grad s + r x grad t, components V_q = ds/dq - (1/sin q) dt/dphi, V_phi = (1/sin q) ds/dphi + dt/dq; div V = Laplacian s, r . curl V =
Laplacian t. `analyze_vector` computes s_lm = (1/(l(l+1))) integral V . grad Y_lm and the same with r x grad Y_lm for t; degree 0 is 0. It is exact under the
conditions of section 3: for polynomials f, g of degree <= L on the sphere, 2 grad f . grad g = Laplacian(fg) - f Laplacian g - g Laplacian f and
r . (grad f x grad g) are polynomials of degree <= 2L.
Points: colatitude or latitude, in radians or degrees, always stated by the caller. A colatitude outside [0, pi] is an error.

## 5. Fit to scattered points (`scatter.rs`)
`fit` minimises (1/n) sum_i w_i (y_i - f(x_i))^2 + lambda J(f) over f of degree <= L, with J(f) = integral (Laplacian f)^2 = sum (l(l+1))^2 c_lm^2 in
orthonormal coefficients (Wahba 1984, equation 1.5 with m = 2, restricted to a finite basis). Weights are positive; n (L+1)^2 <= 2^29, the f64 that 32-bit addresses can tell apart.
Method: a reflection splits off the constant, the other unknowns become l(l+1) c_lm, then Householder QR and a one-sided Jacobi SVD with singular values s_i and rotated
right hand side z_i. Let K be the matrix whose s_i these are, and F the Frobenius norm of the same columns before the constant is split off. K has errors of the size of 2^-52 F, so
s_i <= 2^-52 (max(n, (L+1)^2) + 16) F is taken as 0. This gives, for every lambda, residual sum of squares = rest + sum (lambda z_i/(s_i^2+lambda))^2, trace of the influence matrix
A = 1 + sum s_i^2/(s_i^2+lambda), and V(lambda) = (1/n)|W^(1/2)(I-A)y|^2/((1/n) tr(I-A))^2 (Wahba, equation 1.6).
The Jacobi iteration rotates two rows if their cosine is above 1e-15 and ends after a sweep that met no cosine above 2^-50 sqrt(q), q = the length of the rows. (Small cosines
at the beginning of a sweep say nothing about its end if singular values are nearly equal, as they are for evenly spread points.) Not proved: that 60 sweeps are
always enough; if they aren't, the answer is `Convergence`. The largest number seen is 25 (`RESULTS.md`).
Cost, with k = (L+1)^2: O(n k^2) operations for the QR step and O(k^3) for each sweep, so for L = 40 minutes; memory n k numbers.
`Penalty::Gcv` takes the smallest V on 257 logarithmic points in [1e-16, 1e6] s_1^2, refined by golden section. `search` says whether the minimum was inside
or at an end (s_1^2 is the largest s_i^2). At the upper end the fit is nearly constant at the points; if these lie close together it can still be far from
this constant elsewhere. If V has several minima narrower than a grid step (a factor 1.22), the global one can be missed: not proved.
`condition` is that of the matrix sqrt(w_i) Y_j(x_i) without a penalty, and sqrt((F^2 + lambda)/(s_min^2 + lambda)) with one (s_min = 0 if n <= (L+1)^2 - 1).
`Undetermined { condition }`: without a penalty if n < (L+1)^2; for cross-validation if all s_i are 0 (all points at one place: every lambda gives the same
constant); and in all cases if `condition` is above 1/(2^-52 max(n, (L+1)^2)). With a fixed lambda > 0 the minimiser is unique, so points at one place
give the weighted mean.
A returned fit is not always well determined: its relative error grows like `condition`, and like `condition`^2 if the residual is large, as in
every least squares problem. No bound is proved; measured errors are in `RESULTS.md`. A cluster of points of width d gives K of the size of d F, and cross-validation can then choose coefficients of the size 1/d.
Cross-validation never goes below lambda = 1e-16 s_1^2, so data without noise are still smoothed by a relative 1e-16 (s_1/s_min)^2. For evenly
spread points s_1/s_min is about L(L+1)/2, so this is 4e-12 for L = 20; it is much more if the weights spread over many decades (errors of 4e-6 for 16 decades, `RESULTS.md`): use `Penalty::None` for such data.
`gcv` is `None` when 0/0 (n = number of coefficients) or not representable. Real values only.
The errors above are relative to the largest sqrt(w_i) |y_i|. A point whose weight is below about 2^-600 times the largest can count as nothing.
`lambda`, `rms_residual` and `gcv` are rounded as every f64, to 0 if they are too small.

## 6. Rotation (`rotate.rs`)
R = R_z(alpha) R_y(beta) R_z(gamma), active, g(x) = f(R^-1 x), g_lm = sum_k D^l_mk f_lk, D^l_mk = e^(-i m alpha) d^l_mk(beta) e^(-i k gamma) in orthonormal harmonics
with the CS sign (other conventions are converted). For |b| <= a, beta <= pi/2, t = 1 - cos beta, h = 1/sqrt(((l+1)^2-a^2)((l+1)^2-b^2)):

    d^a_ab = (-1)^(a-b) sqrt(binomial(2a, a-b)) cos^(a+b)(beta/2) sin^(a-b)(beta/2),   e_a = 0
    e_(l+1) = ((l+1)/l)(l-a)(l+b) h e_l - (l+1)(2l+1) h t d_l,   d_(l+1) = (l+1+a)(l+1-b) h d_l + e_(l+1)

(at l = a the first term is 0, because e_a = 0; so also for l = a = 0, where its factor is 0/0)

This is the recursion of Kostelec and Rockmore rewritten as in section 2: at t = 0 it needs
(2l+1)(l+1) - ab(2l+1)/l - ((l+1)/l)(l-a)(l+b) = (l+1+a)(l+1-b), which holds identically. The other orders follow from d_mk = (-1)^(m-k) d_km = d_(-k,-m), beta > pi/2 from
d_mk(pi-beta) = (-1)^(l+m) d_(m,-k)(beta). The same scaling by 2^512. O(L^3) operations, O(L^2) memory; L as in section 3, for `wigner_d` alone l <= 2^29.
`wigner_d` returns tiny values too, rounded to 0 or a subnormal number below 2^-1022. `rotated` scales each degree by itself and takes d below 2^-512 as 0: an
error of about 2^-512 relative to the largest coefficient of that degree.
Stability is shown by experiment, not proved. `after`, `inverse`, `from_matrix` handle rotations; `from_matrix` refuses a matrix that isn't a rotation to 1e-6.
It takes alpha from the last column, with an error of about 2^-52/sin beta, and then gamma from R_z(-alpha) R for this same alpha. So near beta = 0 or pi the
angles alpha and gamma are uncertain one by one, as they must be, but the rotation they describe together is right to about 1e-15.

## 7. Spectra and operators (`spectral.rs`)
S_fg(l) = sum_m f_lm conj g_lm with orthonormal coefficients (`Energy`: the sum over l is the integral of f conj g), divided by 4 pi (`Power`) and by 2l+1
(`PerCoefficient`); the values don't depend on the convention of f and g. Coherence |S_fg|^2/(S_ff S_gg), `None` where a degree is empty.
All sums of products are sums of wide numbers: also where one factor is large and the other small (f_10 = g_11 = 1e200, f_11 = g_10 = 1e-200) no product is lost.
Heat kernel exp(-l(l+1)t), t >= 0; Gaussian of standard deviation sigma: t = sigma^2/2, full width at half maximum sigma sqrt(8 ln 2) (the width of a
plane Gaussian; on the sphere the heat kernel is a Gaussian only in the limit of small sigma); any finite width is allowed. The rounding of the exponent gives
degree l a relative error of about l(l+1)t 2^-53, besides the usual few 2^-53: 9e-14 was seen where l(l+1)t = 1051. `filter`: any factor per degree. Laplacian: -l(l+1). `poisson`: Laplacian u = f - mean f, mean u = 0; the removed mean is returned.
`invariant_distance` = sqrt(sum_l (|f_l| - |g_l|)^2). It is at most |f - g o R| for each rotation R: a rotation keeps each |g_l|, and
|f - g|^2 = sum |f_l - g_l|^2 >= sum (|f_l| - |g_l|)^2 by the triangle inequality (Kazhdan et al. 2003, section 4).

## 8. General
Errors are values of `Error`; no panic is known (random calls: `examples/stress.rs`). `Expansion` has three methods; what the crate needs besides from an
expansion can't be called from outside. There is no `unsafe`, and there are no dependencies. Sizes are checked before allocation.
`Error::Memory` covers the large work arrays; copies of an input or answer (`clone`, `longitudes`) use the ordinary allocation, which ends the program if it fails.
`cancel` is asked after every few million elementary steps, in all functions with a loop that can last, grid construction, spectra and conversions too. Single thread.
Known limits: `synthesize_at`, `synthesize_at_complex`, `gradient_at` and `vector_at` can return 0, without an error, where the right value is an ordinary number, if the
expansion is `Unnormalized` and one of its coefficients, made orthonormal, is far beyond f64: what is below 2^-1900 times the largest orthonormal coefficient
is lost (section 2). Example: C_mm = 1 at l = m = 300, where the orthonormal coefficient is about 1e703. At q = 0.004525 the function is 1 and the answer is 0; `legendre`
gives 1. Such a function leaves f64 elsewhere, and `convert` and a synthesis on the usual grid answer `Range`. In the normalised conventions the loss is below 2^-876.
In the `Unnormalized` convention the functions of order m and -m differ by (l+m)!/(l-m)!, so `to_real` can lose the digits of that
factor in the smaller one, and an analysis can end in `Range` because a tiny coefficient, or rounding noise in its place, has no normal f64. Where this
begins depends on the data: for smooth data of size 1 at degrees between 130 and 150, for data of size 1e-150 below degree 100. Smoothing, `filter`, `poisson` and
`linear_combination` can end in `Range` for the same reason (an orthonormal coefficient 1 at l = m = 150, smoothed with sigma = 0.03). Work in a normalised convention there.
