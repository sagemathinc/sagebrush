# quad.hankel-abel: Hankel, spherical Bessel, radial Fourier and Abel transforms

One Rust crate, std only, no `unsafe`, no dependency (`#![forbid(unsafe_code)]`).
All numbers are `f64`. Errors are values (`Error`). Long loops poll `Cancel = &dyn Fn() -> bool`
(true = stop, gives `Error::Cancelled`).

It carries its own Bessel function: no other crate of the engine has one of real order in `f64`.

## 1. Conventions (`Transform`)
Every continuous transform here has the form `F(k) = c k^a int_0^inf f(r) r^p J_v(k r) dr`:

| `Transform` | definition | v | p | a | c |
|---|---|---|---|---|---|
| `Hankel{order}` | `int f(r) J_v(kr) r dr` | order | 1 | 0 | 1 |
| `HankelSqrt{order}` | `int f(r) J_v(kr) sqrt(kr) dr` | order | 1/2 | 1/2 | 1 |
| `Spherical{l}` | `int f(r) j_l(kr) r^2 dr` | l+1/2 | 3/2 | -1/2 | sqrt(pi/2) |
| `Radial{dim: d, norm, inverse}` | `d`-dimensional Fourier transform of `f(abs x)` | d/2-1 | d/2 | 1-d/2 | (2 pi)^(d/2) times the constant below |

`Hankel` and `HankelSqrt` are their own inverses. The inverse of `Spherical` is `(2/pi)` times the same
transform. `Radial`, d = 1, 2, 3, with `Norm`:
- `Angular`: `F(k) = int f e^(-i k.x) d^d x`; `inverse: true` multiplies by `(2 pi)^(-d)`.
  So forward: d=1 `2 int f cos(kr) dr`; d=2 `2 pi int f J_0(kr) r dr`; d=3 `4 pi int f sin(kr)/(kr) r^2 dr`.
- `Unitary`: `(2 pi)^(-d/2)` in both directions.
- `Ordinary`: `e^(-2 pi i s.x)`; the argument is the frequency s, `k = 2 pi s`; both directions are equal.

Orders: real, `-1/2 <= v <= 1000` (`NU_MAX`). At `k = 0` the kernel's limit is used: if `a + v = 0` (order 0,
cosine, l = 0, all `Radial`) the plain integral; if `a + v > 0` the value is 0; if `a + v < 0`, `Error::Domain`.

## 2. Bessel function and zeros (`bessel_j`, `bessel_zeros`)
`bessel_j(v, x)`, `-1/2 <= v <= 1000`, `x >= 0` finite. Power series for `x^2 <= 4(v+1)`; Hankel's expansion
for `x >= max(25, v^2/2)`; otherwise recurrence: upward from Hankel's expansion when `v <= x`, else
Miller's backward recurrence, normalised by Neumann's series (`x < 25`) or by Hankel's expansion.
`bessel_zeros(v, n)`: the first n positive zeros.
**No zero is skipped**, given correct signs of the computed J: `u = sqrt(x) J_v(x)` satisfies `u'' = -A u`,
`A = 1 - (v^2 - 1/4)/x^2`. For `abs v > 1/2`, `A < 1`, so by Sturm's comparison two zeros are more than pi apart;
for `abs v <= 1/2` and `x >= pi/2`, `A <= 1 + 1/pi^2`, so they are more than 2.99 apart. The search walks in steps
of 1.5 from the last zero + 3.1 (or + 2.99). The margin below pi matters: high zeros are apart by pi plus less than one unit in
the last place. The start is below the next zero, a step holds at most one zero, and the first sign change is the next zero. It starts at `max(v, 1.5)`: `j_(v,1) > v`, and `j_(v,1)` increases with v from `pi/2` at `v = -1/2`
(DLMF 10.21).

## 3. Functions by callback (`Quadrature`)
`Quadrature::new(transform, options)`; then
(all take a cancel check; `1e-150 <= k <= 1e150`, `R` in the same range; `eval` and `eval_finite` also take `k = 0`, for
`eval_ogata` that is `Error::Domain`)
- `eval(f, k)`: `[0, inf)`, integration between zeros with Wynn's epsilon algorithm on the partial integrals;
- `eval_finite(f, k, R)`: `[0, R]`, no acceleration;
- `eval_ogata(f, k)`: Ogata's formula (5.2) with `psi(t) = t tanh(pi/2 sinh t)`, `h` halved until two levels agree.

`f` is never called at `r = 0`. With m = `max_panels` it must be finite at every r up to `max(2 pi max(m, 14), j_(v,m)) / k` for `eval`, because of the
look ahead described below, and up to `max(20000, 2 pi m) / k` for `eval_ogata`; for k = 0 (and `plain_integral` with an infinite limit) up to where its integral ends, at least r = 2^40.
`eval_finite`, `plain_integral` and `abel_transform_fn` never call it beyond R. So use `eval_finite` for a table that ends. Result `Estimate { value, error, evals, panels, converged }`.
Interval 1 is cut into dyadic pieces towards 0, so that `f` may be singular at 0 (as long as the integral
exists) and may live on a scale much smaller than `1/k`. All these pieces are evaluated once before any is refined, so that a
piece on which f is only rounding noise (`g(r) - 1` far out) is not refined relative to itself. Each piece is done by Gauss-Legendre with 20 points,
compared with Gauss-Lobatto with 13, and bisected when they differ. The Lobatto rule has the ends and the middle as nodes, so
the two rules differ on every step function with one step inside the piece, by at least 0.0047 of its height on a piece scaled to [-1, 1],
that is 0.0024 L times the height on a piece of length L (`check/rules_check.py`); such pieces are bisected. For jumps between other functions this is a strong test, not a proof.
**A corner or a square-root edge inside the range** (`abs(r-a)`, `sqrt(a^2-r^2)` up to a and then 0): the two rules can agree by accident on the piece that holds it. Then `converged` is true and the value wrong, by up to about 1.5e-3
of the integral at rtol = 1e-6 and by about 1e-9 at the default, about once in a thousand places; `error` does not show it, and `max_piece` is no certain cure. **So split the integral at the corner** (the examples at `plain_integral` and `abel_transform_fn` do it), or let the range end there.
- With a kernel (`eval` and `eval_finite`, k > 0) this can happen. Worst seen in a scan of 100000 places at each rtol for one such edge at k = 1: 1.1e-3 at rtol = 1e-5, 1.6e-4 at 1e-6, 3.1e-6 at 1e-8, 1.3e-9 at the default, at most 1 place in 1087.
- Without a kernel (`plain_integral`, `abel_transform_fn`, k = 0) one look had the same fault (up to 3.5e-3 at rtol = 1e-5, 1.6e-3 at 1e-6, 1.4e-4 at 1e-8, 3.6e-9 at the default). There a range whose first integration converged is therefore integrated **twice**, the second time with other seams between
  the pieces, as the look ahead below does; when the two values differ, their difference goes into `error`, and `converged` is false if it is too large. None of 3720000 values in the scans was then wrong and called converged. Both looks can still be deceived at the same place, so this is no proof.
  The price is twice the calls of f, and 1 to 4 of 1000 places of a corner where a value, mostly a right one, has `converged = false`.

Rings much narrower than their radius need `max_piece`.
The rules must agree on `f(r) r^p` alone as well: the kernel is 0 at the ends of a half wave and would hide a jump there.
NaN from the callback is `Error::NonFinite` wherever it is met, the look ahead included. Infinity is an error, too, except at a node of the Lobatto rule: the piece is then
bisected, and the Gauss nodes never fall on the ends of a piece. So f may be infinite at R in `eval_finite`, `plain_integral` and `abel_transform_fn`.
At a singularity between the ends of the range a node can fall on the point itself: let f return any finite value there, or the call often ends with `NonFinite` (427 of 600 random positions in one review; without a kernel the second look has other nodes and can meet the point, too).
**A singularity of f at r = c > 0,** like `abs(r-c)^m` with -1 < m < 0: the radii next to c are a unit in the last place apart, so about `(2e-16)^(1+m)` of the
integral cannot be seen by any rule with nodes in `f64` (1e-8 for m = -1/2, 2 % for m = -0.9). A piece is not cut below 8 such steps. What a piece at this limit, or one on which
the rules differ, may miss is estimated from how fast the integral of `abs(f r^p)` shrinks towards c (`h^e/e`, e from two wider pieces) and goes into `error`; so `converged` is
false when it matters at the wanted tolerance. For m = -1/2 `rtol = 1e-6` converges, the default does not. `error` is often 100 times too large, for m near -1 sometimes infinite. This is an estimate: with one look 1 of 9086 values was
wrong and called converged, with two none (RESULTS.md), and in one review 2 of 200 for `1/(x ln^2 x)`, x = r - c, at rtol = 1e-3. It is weakest where the missing part is about as large as the tolerance: another review found 12 of 72000
such values, the worst off by 7.6e-10 at rtol = 1e-11, and for m = -0.2 to -0.4 at rtol = 1e-13 to 1e-11 most of the few values called converged can be wrong (2.2e-10 relative for m = -0.3 at the default). Better: substitute the singularity away, as `abel_transform_fn` does for its own kernel. The dyadic pieces go down until they no longer matter, for an integral that nearly diverges at 0 as far as r = 1e-300: an f that overflows
on the way gives `NonFinite` although the integral exists (`r^-1.781` at order -0.2).
**Before the partial integrals are extrapolated, and before the sum is ended because the half waves vanished,** `eval` looks at `f(r) r^p` alone from the
first partial integral in use up to `max_panels` half waves, on pieces of doubling length (33 points each), **twice**: in the second look the first piece is 0.65 times as long, so that
the seams between pieces lie elsewhere. Both looks must find f smooth. (A function that ends exactly on a seam is smooth on both sides of it, and one look misses its end. With k = n pi/a and an f that ends at a this is
not rare: up to round 5 such values were wrong by up to 100 %.) No place of a corner is missed by both looks in a numerical scan of the places (`check/rules_check.py`); at tolerances that are loose against the height of the corner both can still pass it. Reason for the look: the
partial integrals of a rising or a level f have an antilimit; it is the integral only if f is smooth on the scale of the kernel up
to infinity, and an edge, a ring or a gap further out is not in them. A piece on which the two rules differ is cut (at 0.45 of its length, so that the
parts have different lengths) down to fewer than 28 half waves; if they still differ, neither stopping nor extrapolation is allowed before the end of that piece, and
then a new series of partial integrals starts. A singularity of f at distance d adds about `e^(-k d)`, and at 14 half waves the rules
notice d < 40/k. This is a heuristic, not a proof. Its price: f that oscillates at more than about a quarter of k and
decays only like a power (`cos(r/2)/r` at k = 1) is extrapolated only once what is left of it is below the tolerance, or not at all: with rtol = 1e-6 or less none of
252 such cases converged, with 1e-3 some did (RESULTS.md). Usually the result is `converged = false`.
`error` is an **estimate**, not a bound: the sum of the differences of the two rules, rounding, and the spread of the
last accelerated values (`eval`) or the difference of two levels, enlarged when the levels converge slowly (`eval_ogata`).
`max_evals` limits the calls of f: no new piece is begun after so many, and at most 100 more calls follow. An integral not finished by then, or without a kernel not confirmed by the second look, has
`converged = false`.
With `max_panels` half waves (default 10000) the default options reach `k L` of about 3e4 for a function that grows or stays level
up to r = L, because half waves that do not shrink are never extrapolated.
**Underflow of the kernel** (k > 0, tiny k or a high order). Where `J_v(kr)` lies below 2.2e-308 it is rounded to a subnormal number or to 0, the same for both rules, so their difference does not show it. `eval` and `eval_finite`
therefore add up a bound for the lost part, `2^-1022 int abs(f r^p) dr` over such nodes, and `2^-1074` in place of `2^-1022 abs(f r^p)` where only the product with f, or the integral over a piece, is that small. It goes into `error`, and `converged` is false when it is
above ten times the tolerance. Near r = 0 every high order underflows; that does not matter and is not refused. The bound is often far above the value and above the true loss, so some right values are refused, too: 39 of 1202 values of `eval` in a sweep aimed at this region, where before 18 wrong ones were
called converged (RESULTS.md). For the kernel alone it needs an integral of `abs(f r^p J_v)` below about 1e-290 times that of `abs(f r^p)` at the default rtol, and still less at a looser one. The nodes of `eval_ogata` do not reach that far down (at its first node `J_v` is above 1e-241 for all integer orders).
A result that is itself subnormal has few digits; without a kernel, or when only the last factor `c k^a` makes it so, `error` does not show that.
**Overflow.** The tolerances are relative to integrals of absolute values. When such an integral (or the scale of the look ahead made from it) overflows (over the range integrated, with or without the kernel, times the constant in `eval_ogata`), the call ends with
`NonFinite`, also where the value itself would fit. The smallest amplitude at which a reviewer met it was 2.5e306.
`error` is **infinite** when a limit was hit, or the integral did not end, before every part of the range was integrated at least once.
When `max_evals` is met later, while pieces are being refined, it is the finite sum of the differences of the two rules; at `max_panels` it is the size of
the last half wave and the spread of the extrapolated values; `eval_ogata` always gives a finite estimate.
`converged` is false when the wanted tolerance, relative to the integral of the absolute value of the integrand and not to the result, was not reached or a limit was hit. **Divergence, `eval` with k > 0.** `J_v(kr)` falls like `r^(-1/2)`, so where `f(r) r^(p-1/2)` is monotone far out
the integral converges in the ordinary sense only if it falls to 0. `eval` therefore extrapolates only when the mean of `abs(f r^p)` over a half wave, divided by `sqrt(r)`, fell faster than
`r^(-0.02)` over the last 7 half waves, and accepts only when it also fell so between the last two pieces of the look ahead, or is there below the tolerance. The half waves themselves are no measure: just above
`kr = v` they shrink whatever f does. This is a test at finite radii, not a proof: with the default options `1/r` + 1e-3 is refused at order 0, `1/r` + 1e-6 is not, and the value is then the Abel sum. An integral that
converges more slowly than `r^(-0.02)` is refused. For orders above about `3 max_panels` the look ahead (up to `pi max_panels / k`) is empty: raise `max_panels`.
**`eval_ogata` makes no such test:** for divergent integrals like f = 1 or f = r it returns the Abel sum (the limit of the integral with `e^(-er)` for e to 0), and `converged` may be true.
Without a kernel (`plain_integral`, `abel_transform_fn`, k = 0) an integrand that does not fade over 100 doublings of r and is then exactly 0
is taken for an overflow in the callback (f = `1/(1+r^2)` in the Hankel integral at k = 0, integrand `r/(1+r^2)`: f is 0 from r = 1.3e154 on), not for the end of the integral: `converged` is false.
A true edge beyond r = 1e30 is refused as well.
**Not detected by any quadrature from values:** a feature of `f` that no node meets. If `f` has structure far
out that is narrow against its distance (a bump of width 1 at r = 50 has only a few of the 33 points), set `Options::tail_from` beyond it: neither
stopping nor acceleration starts before. If f has narrow structure (a shell of width w), set `Options::max_piece` to about `10 w`.
An f that oscillates much faster than the kernel can deceive both rules in the same way; `max_piece` helps there, too.
If f was 0 at every node, the value is 0 and `converged` is false; `error` can be 0, too, and says nothing then. For a function that ends at R use `eval_finite`, which needs no such assumption.
Ogata's formula needs `r^p` with integer p (`Hankel`, `Radial` with dim 2); for `HankelSqrt`, `Spherical`, dim 1 and 3 the transformed
integrand is `abs t` to an odd power times an even function, not analytic at 0, and the convergence is slow (use `eval`).
It is good for entire f and poor for f with singularities near the axis; the paper says so. Its nodes with t above 1 run into the zeros of J. A level whose first node `h j_(v,1)/pi` is above 1 sees nothing of f
and is skipped; for high orders the first level used is therefore finer (h = 1/512 for order 1000). For the same reason
two levels can agree without having seen an edge, and for small k both can miss the core of f, which lies below their first nodes. So before a value is accepted
(from h = 1/8 on) f alone is looked at: up to the seventh node `f r^p` must agree with one polynomial of degree 19, compared on pieces that halve towards 0 and weighted with `abs(J_v)`;
from 0.8 times that radius on the look ahead of `eval` is used (from below it, because f may end exactly there), its shortest pieces being 14 nodes instead of 14 half waves.
The tolerance is relative to the integral of the absolute value over the first 20 half waves. This is a heuristic, not a proof: of 80763 values accepted in a sweep 11 were wrong, all at
rtol from 1e-4 to 1e-6 (RESULTS.md). For small k it does not converge (default rtol: `e^-r` for k below about 0.12, `e^(-r^2/2)` below about 0.8, `1/sqrt(1+r^2)` mostly not below about 1.6). Use `eval` there, and for f that is not smooth. When `converged` is false, `error` gives only the order of size (0 when the value is 0 because no node saw anything).
When it is true, `error` is the last difference of two levels and can be too small. At a loose rtol that happens for smooth f as well: at rtol = 1e-3 the true error was more than 10 times `error` in 17 of 7097 converged values,
once 134 times, at 1e-6 in 1 of 6100 (31 times), at 1e-9 and 1e-13 in none (`examples/ogata_error`); all these values were right to 30 rtol. Trust rtol there, not `error`. For f that falls slowly: `r^-0.6` at order 10 and the default rtol has relative errors up to 1.5e-11, more than twice `error`.

`plain_integral(f, R)` = `int_0^R f(r) dr` and `abel_transform_fn(f, y, R)` (`F(y) = 2 int_0^S f(sqrt(y^2+s^2)) ds`,
`S = sqrt(R^2-y^2)`, R may be infinite) use the same pieces.
`structure_factor`: `S(k) = 1 + rho int (g-1) e^(-ik.x) d^d x`; `pair_correlation`: its inverse.

## 4. Quasi-discrete transform (`Qdht`)
Zeros `j_1..j_(N+1)`, `S = j_(N+1)`, `r_n = R j_n/S`, `k_m = j_m/R`, `K = S/R`.
`T_mn = 2 J_v(j_m j_n/S) / (|J_(v+1)(j_m)| |J_(v+1)(j_n)| S)`.
`forward`: `F(k_m) = (2/K^2) sum_n f(r_n) J_v(j_m j_n/S)/J_(v+1)(j_n)^2` (the paper's (5a) without its `2 pi`),
through the symmetric T; `inverse` the same with R and K exchanged. O(N^2). The nodes, `weights` and the matrix make the plan again (`from_parts`).
`defect`: largest and Frobenius norm of `T T - I`, O(N^3). T is **not** exactly orthogonal; the defect is measured, not bounded.
`sample`: from samples at 4 or more increasing points to the nodes by local cubics (exact for cubics), 0 beyond the last sample.
`eval_at`: the Fourier-Bessel series from node values, at any r in [0, R]; for negative order `r > 0`, and `Error::Domain` where `k_1 r` underflows to 0. `R` lies in [1e-150, 1e150].

## 5. Logarithmic grids (`Fftlog`, `log_transform`, `log_inverse`)
`Fftlog::new(n, dln, mu, offset, bias)`: `A(k) = int a(r) J_mu(kr) k dr` (Hamilton (155), (158)), same discretisation,
grid and arguments as `scipy.fft.fht`: `r_j = r_c e^((j-jc) dln)`, `k_j = e^offset/r_(n-1-j)`, `jc = (n-1)/2`.
`forward`, `inverse`: an inverse pair on periodic samples in exact arithmetic (rounding: see below): the inverse divides by the same
multiplier `u_m` (Hermitian in m, so that real data give real results). `low_ringing_offset`: Hamilton (186).
A pole of `Gamma((mu+1+q)/2)` is `Error::Singular`; a zero multiplier is `Error::Singular` in `inverse`, which divides by it without forming a square that is out of range. `Fftlog::without_the_mean` leaves that frequency (0) out in both cases, as SciPy does with a warning.
For a whole order mu < 0 use `(-1)^mu` times the transform of order -mu: the poles of both gamma functions cancel, but `Fftlog` does not take that limit. For even n an offset very near the
worst one makes the multiplier of the highest frequency nearly 0, and the round trip loses digits (about 1e-8 at a distance of 1e-10 dln); the low-ringing offset avoids it.
`log_transform(transform, r0, dln, f, options)` does any row of the table in section 1; `log_inverse` undoes it when `pad = 0`, **with an error that is not relative to f**.
Rounding is relative to the largest value of the sequence that is transformed, `f r^(p-q)`. So the f that comes back has an error of about
`eps max(f r^(p-q)) / r^(p-q)`, times a factor (up to 14 in the cases measured with this measure; a bias adds the spread of the sizes of the multipliers), and at small r, for p > q, no digit may be left: `e^-r` in
3 dimensions, 1024 points, comes back with errors up to 2e-9 on [1e-5, 1e5], 7e-5 on [1e-8, 1e8], and there with q = -1/2 up to 4.3. One transform alone has the same
kind of error on its output side. The method has it (SciPy's pair gives errors of the same size), and `aliasing` does not show it. A positive bias (q < 1/2, section 9) makes the weight flatter. With `Fftlog` the sequence is `a r^-q`. With padding the transform is cut back to n points, that part is lost, and f comes back only approximately
(`e^-r` on 64 points, dln = 0.1, pad = 16, default options: for order 0 errors of 0.37 and 0.059 on grids from r = 0.01 and 0.1, in 3 dimensions 1.0 and 0.0023; from r = 0.001 more than 1000 in both). It can be far worse: where the last two samples are only rounding noise, the power law through them can grow
without meaning, and a review met errors of 1e45 with `pad = 100` (`r e^(-r^2/2)`, order 1, 512 points, dln = 0.05, bias 0.3); `aliasing` was set each time. Do not use `log_inverse` to get f back from a padded transform.
Options: bias q, wanted offset, low ringing, `pad` points at each end filled by power laws (or zeros when the two
end samples do not have the same sign). Result: grid, values, the ratio of the biased end values to the largest one
on both sides, and `aliasing` = either ratio above `alias_tol`. The flag is a heuristic and
looks at the ends only: a grid too coarse for f does not set it. `e^(-r^2/2)` on 64 points with dln = 1, centred at r = 1, self-reciprocal with `Unitary`: largest error 0.02, 0.08, 0.93 in 1, 2, 3 dimensions for k > 1e-3 (0.02, 0.07, 0.12 for k > 0.1).
At least 2 points (`Fftlog` alone: 1).
`log_grid(r)` returns `(r0, dln)`, or `Error::NotLogarithmic` when the points do not increase or `ln r` of a point is off the straight line from the first to the last point by more than 1e-6 of the mean step plus rounding.

## 6. Abel transforms
`abel_forward(r, f, y, inner)`: `F(y) = 2 int_y^R f(r) r/sqrt(r^2-y^2) dr`, f piecewise linear through the samples
(any increasing `r_i >= 0` up to 1e150; no squares of radii are formed, so tiny units are safe), 0 beyond the last sample, below the first sample constant or 0 (`Inner`). At least 2 samples. Each cell is integrated by the
closed form, or, where that would lose digits by cancellation (cells thinner than 1/32 of their radius), by 8-point Gauss quadrature of a positive integrand in
`s = sqrt(r^2-y^2)`, whose own error was not seen above rounding (tested on cells of 1e-6 and 1e-10 of their radius); O(samples x y).
`AbelInverse::new(method, n, dr)`: matrix D with `f_i = sum_j D_ij F_j`, samples at `i dr`, `i = 0..n-1`, `n >= 3`, dr in [1e-150, 1e150]:
- `OnionPeeling`: f constant on rings `(j-1/2, j+1/2) dr`; the inverse of the triangular matrix
  `W_ij = dr (sqrt((2j+1)^2-4i^2) - sqrt((2j-1)^2-4i^2))`, `W_ii = dr sqrt(4i+1)`.
- `ThreePoint`: `f(r) = -(1/pi) int_r^inf F'(y)/sqrt(y^2-r^2) dy`, F on each cell `(j-1/2, j+1/2) dr` the parabola through
  three neighbours, F even, F = 0 from sample n on; integrated exactly.
- `Basex { sigma, count, q2, correct }`: functions `rho_k(r) = (e/k^2)^(k^2) (r/sigma)^(2k^2) e^(-(r/sigma)^2)`, k < count, and the
  Tikhonov solution (paper (8)) `D = Rho^T (X X^T + q2 I)^-1 X`, `X_kj = chi_k(j dr)`. `q2` has the unit of `X X^T`.
  The functions must cover the samples: `count * sigma` should reach the last one, nothing checks it.
  With q2 = 0 take `count <= n`: X has n columns, so beyond that `X X^T` is singular in exact arithmetic. For sigma = dr `count = n` works and `n + 1` to `n + 5` are
  `Error::Singular` (n = 3 to 59, 100, 150, 200, all tried). For other sigma `count = n` is mostly refused as well; for sigma = 0.5 dr rounding let 6 of 300 calls with `count > n` pass, with useless matrices.
  `sigma` lies in [0.1 dr, 1000 dr].
  A matrix that is not positive definite numerically is `Error::Singular`; one that just passes this test can still be useless (n = 60, sigma = 1.7 dr, count = 40, q2 = 0:
  errors above the height of f). `noise` shows it (above 100 there): look at it, or take q2 > 0. The published method (`correct: false`) has an
  error that does **not** go to 0 with `dr`: about 1 % ripple, and 11 % at r = 0 for `sigma = dr` (62 % with `q2 = 5 dr^2`), measured;
  PyAbel's uncorrected BASEX gives the same errors. `correct: true` multiplies row i by `f_i/(D F)_i` for the Abel pair
  `f = (1-(r/R)^2)^2`, `F = (16/15) R (1-(y/R)^2)^(5/2)`, `R = n dr` (a row whose factor lies outside [0.1, 10] is left alone).
  D stays a matrix and `noise` includes the factor.
  **`correct` has no default; use `false` unless the values near R do not matter, and a wrapper with a default must take `false`.** The reference is nearly 0 in the
  outer rows, so a small absolute error of D there becomes a factor far from 1. When the last function is centred at or beyond R, `(count - 1) sigma >= n dr`, values in about the last tenth of
  the radius (in some settings with q2 = 0 from 0.72 R on) are often 2 to 7 (at most 9) times too large, **and nothing warns**: the settings are inside the limits, and `noise` there can be smaller than at r = 0.
  Exact data of `f = 1 - r^2` on [0, 1], dr = 1/n (`check/basex_edge.py`):

  | n | sigma | count | q2 | r | f | `correct: true` | `correct: false` | `noise * dr` there | at r = 0 |
  |---|---|---|---|---|---|---|---|---|---|
  | 100 | dr | 101 | 5 dr^2 | 0.97 | 0.0591 | **0.1409** | 0.0553 | 0.145 | 0.418 |
  | 100 | dr | 101 | dr^2 | 0.97 | 0.0591 | **0.1702** | 0.0549 | 0.183 | 0.770 |
  | 100 | 2 dr | 52 | 5 dr^2 | 0.96 | 0.0784 | **0.1811** | 0.0733 | 0.077 | 0.342 |
  | 100 | 2 dr | 54 | 5 dr^2 | 0.94 | 0.1164 | **0.4112** | 0.1014 | 0.131 | 0.342 |
  | 200 | 2 dr | 104 | dr^2 | 0.96 | 0.0784 | **0.4381** | 0.0705 | 0.188 | 0.530 |

  With `(count - 1) sigma < n dr` this did not happen for `1 - r^2` (0 of 78 settings; 64 of 106 otherwise). That is no guarantee: for `sqrt(1 - r^2)`, steep at R, the correction
  was still worse than the plain method at the last samples (r >= 0.96) in 26 of 78 settings, by up to 0.09 of the height of f.

`noise[i] = sqrt(sum_j D_ij^2)`: the standard deviation of `f_i` when the F_j have independent errors of standard deviation 1
(exact for a linear operator).

## 7. Centre (`find_center_1d`, `find_center_2d`)
`find_center_2d` gives the row centre and the column centre: for the column centre C and E are summed over all rows (one common mirror point), for the row centre over all columns.
For n samples p padded with zeros to M points, M the smallest power of two >= 2n, `C(s) = sum_m P_m^2 e^(2 pi i m s/M)` is the autoconvolution, and
`sum (p(x) - p(s-x))^2 = 2(E - C(s))` for band-limited shifts. The centre is `s/2` at the highest hill of C whose top on the grid lies in `0 <= s <= 2n-2`. The last steps may leave this range, by at most 5/8 in s:
for signals with their weight at the edge the centre can lie up to 0.32 samples outside (`[1, -0.3, 0, 0, 0]`: -0.068).
C is computed at all multiples of 1/8; the height of every hill whose grid value is within `1.25 E/64` of the largest is found from the
polynomial through 13 grid points; the hills within `1e-8 E` of the highest (at most 32) are compared by the full sum with Newton's method.
**Proved,** in exact arithmetic: `C(s) <= sum |P_m|^2 = E` for all s, with equality at `s = 2c` when the padded samples are
symmetric about c in that sense; so for such data the true centre is a global maximum. Its hill is among those looked at: all frequencies of C are at most
pi, so `C(2c + t) = sum |P_m|^2 cos(w_m t)` falls for abs t from 0 to 1, the nearest grid point is a local maximum of the grid values, and it lies at most
`E pi^2 / (2 * 16^2) < 1.25 E/64` below E.
**Not proved:** the choice among hills of nearly the same height. The error of the interpolation, about `1e-10 E`, is an estimate; more than 32 hills
may tie (signals of 10^5 samples and more with fringes all along); hills that differ by rounding only cannot be told apart. For data without symmetry the result is
the highest hill in all 300 random signals tested.
"Symmetric in that sense" needs a signal that falls to 0 at both ends and has its spectrum below pi per sample. Otherwise the samples of a symmetric
function are not symmetric about c: a Gaussian one or two samples wide is off by some thousandths of a sample, and fringes of 2.5 to 2.9 radians per sample
under an envelope of width 4 are off by up to 1.
At least 3 samples along each side.
`asymmetry = (E - C)/E` in [0, 2]. The data must fall to about 0 at the edges; a background pulls the result to the middle
(measured: a background of 0.1 under `e^(-(x-50.3)^2/20)` moves 50.3 to 50.318 in 121 samples).

## 8. Limits and errors
`Error`: `NonFinite` (NaN or infinity in the input or from the callback; section 3 names the exception), `Domain`, `Length`, `TooLarge`, `NotLogarithmic`,
`Singular`, `Cancelled`. There is no limit on sizes; `TooLarge` is an index or a product that `usize` can't hold, or `k R/pi` above 2^44 half waves.
Bounds of the arithmetic: orders of the Bessel function up to 1000 (above, its error grows past the 1e-13 the quadratures promise); on logarithmic grids orders up to 1e6 in size (there about 1e-9 of a
multiplier is lost with a bias, as in SciPy), bias up to 1000 in size, `1e-8 <= dln <= 1e150` (the phases are multiples of 1/dln: at 1e-9 errors of 1e-5 were seen, in SciPy too).
Every long loop has cancel checks: at 4 million samples the longest time between two was about 0.1 s.
`max_evals` 4000000 by default.

## 9. Proved and not proved
Proved (above, or by the cited papers), in exact arithmetic: the constants of section 1; no skipped zero; the formulas of the piecewise linear forward
transform, the onion-peeling and three-point operators for their models; the inverse pair of FFTLog; noise; the centre as a global maximum, on a hill that the search looks at.
The integrals of the continuous transform need `-v - 1 < q < 1/2` for a periodic sequence; outside this strip the multiplier is
its analytic continuation (as in SciPy) and no flag is raised.
Not proved, only measured (RESULTS.md): the accuracy of `bessel_j`, of the quadratures, the size of `T T - I`, the error of the
inverse Abel operators on smooth data, and that `(count - 1) sigma < n dr` keeps the corrected BASEX operator safe at the edge.
