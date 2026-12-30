# spf.bessel-deriv-zeros: derivatives and zeros of Bessel functions, spherical and Riccati-Bessel functions

Real order, real argument. The values of J, Y, I, K come from the pack `spf.bessel-int` (path dependency); no other crate is used.

## What exists already
Nothing in `engine/` (Rust). In `lib/scipy/special.py`, in Python: `spherical_jn`, `spherical_yn` and `jn_zeros`, `jnp_zeros`, `yn_zeros` (integer orders, brackets by steps of 2 from x = n on, then Newton and bisection). Missing there: every derivative function (`jvp yvp ivp kvp h1vp h2vp`), `ynp_zeros`, `jnyn_zeros`, `spherical_in`, `spherical_kn`, `riccati_jn`, `riccati_yn`, real orders and single indices of zeros. At the merge `scipy::*` goes under `lib/scipy/special.py`; arrays and broadcasting are the caller's.

## Calls
| function | result |
|---|---|
| `derivative(kind, nu, x, k)` | the k-th derivative in x of J, Y, I or K of order nu; k = 0 is the function |
| `hankel_derivative(second, nu, x, k)` | the same for H1 = J + iY, H2 = J - iY: two `Value`s. For x < 0 on the side arg x = pi (principal branch) |
| `spherical(kind, n, x, derivative)` | j_n, y_n, i_n = i^(1)_n, k_n (DLMF 10.47.3, .4, .7, .9: k_n has the factor pi/2) or the first derivative |
| `riccati(second, n, x, stop)` | S_k = x j_k(x) or C_k = x y_k(x), k = 0..n, and their derivatives. SciPy's sign; DLMF's C has the other |
| `zero(function, nu, m)`, `zeros(function, nu, count, stop)` | the m-th, or the first `count`, positive zeros of J_nu, Y_nu, J_nu', Y_nu' (`Function::J, Y, DJ, DY`), nu >= 0: `x` and an enclosure `lo < zero < hi` |
| `scipy::*` | `jvp yvp ivp kvp h1vp h2vp jn_zeros jnp_zeros yn_zeros ynp_zeros jnyn_zeros spherical_jn spherical_yn spherical_in spherical_kn riccati_jn riccati_yn`, SciPy's argument order, plain doubles; integer orders of zeros, a negative one means its absolute value, as in SciPy |

A `Value` is the double, `error` (an estimate of its absolute error, see Errors) and a `Status`: `Ok`; `Overflow` (an infinity with the sign of the true value); `Underflow` (true value not 0; the result and its error are below the normal doubles); `Pole` (the limit from the right at x = 0, infinite); NaN with `Domain` (not real, or an infinite order), `Nan`, `TooLarge`, `NoPrecision`.

**Range.** |nu| <= 2^40, k <= 1000, n <= 2^39 (spherical), any x; zeros: 0 <= nu <= 2^40, 1 <= m <= 2^40; a Riccati list n <= 2^39. These are the bounds of the arithmetic (phases and shifted orders keep their digits; k: (D) below); the length of a list has no other (`Error::OutOfMemory` if there is no room for it). Beyond: `Status::TooLarge` or `Error::TooLarge`. `Error::Argument`: nu < 0 or NaN, m = 0; in `scipy::` a negative k or n, or nt <= 0. `Error::Cancelled` when `stop` returns true; it is asked once per zero or per k (in a Riccati list at x = 0, +-infinity or NaN, where nothing is computed, once in 2^16). `derivative_or_stop`, `hankel_derivative_or_stop`, `spherical_or_stop` ask inside a single value where that takes long. `Error::NoConvergence` if a zero could not be enclosed (not seen).

**Special points.** x < 0: J and I of integer order by parity, otherwise `Domain`; spherical functions by parity, k_n(-t) = -pi i_n(t) - (-1)^n k_n(t) (10.47.17 with 10.47.11). x = 0 (either sign of the zero): limits from the right. x = +infinity: the limit of J, Y, K, I and of their derivatives; x = -infinity: the same by parity for J and I of integer order, otherwise `Domain`, as for every x < 0 (so always for Y and K); `riccati` at both: `Domain`. The zero x = 0 of J_0' is not counted (as in SciPy; DLMF counts it).

**Differences from SciPy 1.18.1** in `scipy::*` (SciPy asked as a black box; `check/special.py` prints every point that differs on a grid of special arguments: x = +-0, +-inf, NaN, -1.5, 5e-324, 1e-310, 1e300; orders -1.5 to 3, inf, NaN; k to 3; degrees to 4). `scipy::*` returns the values and limits defined above, with one exception, made to agree with SciPy: `jvp`, `yvp`, `ivp`, `h1vp`, `h2vp` are NaN at x = +-infinity, and `h1vp`, `h2vp` at x = 0, where `derivative` and `hankel_derivative` return the limit (`scipy::jvp(1, inf, 1)` is NaN, `derivative(J, 1, inf, 1)` is 0). An entry of the table is a kind of point where SciPy's answer is another one. The points outside the grid (orders that round to an integer, J far below Y, large finite x) and the Riccati lists are asked by the same script.

| call | here | SciPy |
|---|---|---|
| `jvp(1e-17, 1e-10, 1)`, orders so close to an integer that nu - 1 rounds; the same in `ivp` | 9.995e-8 (two terms of the series: nu/x - x/2) | -5e-11 |
| `jvp(nu, x, k)`, `ivp(nu, x, k)`, k >= 1, x < 0, the same orders: `jvp(1e-17, -0.7, 1)` | NaN: not real, as the order is no integer | a number (0.329) for k = 1, NaN for k = 0 |
| `h1vp`, `h2vp` where J is far below Y: `h1vp(17, 0.7, 0)` | the real part 4.956e-23 = J_17(0.7) | 13355.7 |
| `jvp`, `yvp` at x = 0 where the limit is infinite and the terms of 10.6.7 have both signs: `jvp(0.5, 0, 3)`, `jvp(-1.3, 0, 1)`, `yvp(1, 0, 1)`, `yvp(3, 0, 3)` | the infinite limit | NaN |
| `yvp(nu, 0, 0)`, nu = -1/2, -3/2, .. | 0 | -inf, inf |
| `yvp(-1.5, 0, 1)` | 0 | NaN |
| `ivp` at x = 0 where the leading coefficient is negative: `ivp(-1.3, 0, 0)`, `ivp(0.5, 0, 2)` | -inf | inf |
| `h2vp(0, 0, 0)` | (NaN, NaN), as at every other order and in `h1vp`; `hankel_derivative` has the limits | (NaN, inf) |
| `spherical_yn(n, 0, True)`, n >= 1 | inf, the limit from the right, for both zeros | NaN at +0, -inf at -0 |
| `spherical_in(n, x, True)`, n >= 1, where i_n is beyond the doubles: x = 1e4, 1e300, +-inf | inf with the sign of the value or limit | NaN |
| `spherical_kn(n, -0.0, True)`, `spherical_kn(n, -inf, True)`, n >= 1 | -inf; inf | NaN |
| `riccati_yn` at x = 0 | infinite limits | -1e300, 1e300 |
| `riccati_yn` at x < 0 | the values | -1e300, 1e300 |
| `riccati_jn(n, x)` at x = +-inf, NaN | NaN in the whole list | NaN in the first entries, then undefined numbers, others in each run |
| `riccati_jn(n, 1e300)` | the values | undefined numbers from entry 2 on |
| `riccati_yn(n, -inf)` | NaN in the whole list | -1, then -1e300; derivatives 0, then 1e300 |
| an infinite order | NaN | `jvp`, `ivp`: 0; `yvp(inf, 0, 0)` = -inf; `kvp(inf, 0, k)` = +-inf |
| `kvp(nan, 0, k)` | NaN | +-inf |
| x = 5e-324, 1e-310 | the values, e.g. `yvp(0, 1e-310, 0)` = -454.49 | often 0, NaN or an infinity |
| x = 1e300 | the values | `jvp`, `yvp`: right at some points of orders 0 and +-1 (`jvp(0, 1e300, 0)` = -7.86e-151), other numbers or 0 at most others; `h1vp`, `h2vp`: NaN |

An order, degree or k beyond the limits under Range gives NaN or `TooLarge`; SciPy has no such limits. n not an integer raises in SciPy for zeros; the types exclude it here. Complex z is not covered.

## Method
**Orders nu + s.** Derivatives need C_(nu+s) for integers s. When nu + s is no double, the rounded order a = nu + s - eps is corrected by two terms of Taylor's series in the order (central differences). For negative orders the reflection DLMF 10.2.3, 10.27.2 is applied with sin and cos of pi (nu + s) formed from nu, so that J_(-1+1e-17), whose small part x^(-1+1e-17) counts, is right. A value beyond the largest double gets an exponent of its own, by recurrence in the order (10.6.1, 10.29.1; in the direction of growth) from orders where it is a double, at most 2^15 steps away: derivatives and spherical functions may be finite where a term is not. For K and I that is far enough (Derivatives, below). For Y at an order a > 2^15 it is not: at a = 1e12 and x a little below a, one step changes Y by a factor of only 1 + 1/750. There Y comes from Debye's expansion. At the lower end the first step comes from the Wronskians 10.5.2, 10.28.2, or from C_a(x) = 2^(64a) C_a(2^64 x), 0.9 < a < 1, x < 1e-300.

**Y beyond the doubles at orders a > 2^15.** Then x < a, and with t = sqrt(a^2 - x^2), w = (t/a)^2 DLMF 10.19.3 is

    Y_a(x) ~ -sqrt(2/(pi t)) e^L sum (-1)^k U_k(a/t)/a^k,   L = a (alpha - tanh alpha) = t w (1/3 + w/5 + w^2/7 + ..),   tanh alpha = t/a.

L is formed in pairs of doubles, so that its size doesn't cost digits; the U_k come from the recurrence 10.41.9 at each call. Seven terms: as Y is beyond the doubles, L > 700, and the last one is below 2^-58; it is added to the error (an estimate of the rest, not a proof).
Above L = 8192 nothing is computed and Y^(k) counts as infinite. **(D)** That is right for all k <= 1000 and a <= 2^40. Let D_j = |Y^(j)|, x < a. The equation under Derivatives, with signs (-1)^j taken out, is x^2 D_(j+2) = (2j+1) x D_(j+1) + (t^2 - j^2) D_j + 2j x D_(j-1) - j(j-1) D_(j-2), all D_j > 0. If x^2 D_j >= (t^2/4) D_(j-2), the last term is at most (4 j^2 x^2/t^2) D_j; so for j <= t/2 and j^2 <= t^4/(8 x^2) the terms with t^2, j^2 and D_(j-2) leave at least (t^2/4) D_j, and with s = t/x by induction D_(j+2) >= (s/2)^2 D_j and D_(j+2) > D_(j+1)/x. Y is concave and increasing for x < a, so D_1 >= (D_0 - |Y_a(a)|)/a. For L >= 8192, a > 2^15 the two conditions hold up to j = 1000 (t >= 25 a^(2/3) or t > 0.7 a), and s >= 25 a^(-1/3) >= 2^-8.7: D_k >= 2^-9720 D_0, while D_0 > 2^11790. What multiplies Y elsewhere (sin or cos of pi nu, sqrt(pi/(2x))) is far above 2^-1000.

**Derivatives.** C^(k) = 2^-k sum (-1)^i binom(k, i) C_(nu-k+2i) (10.6.7); without the signs for I, and times (-1)^k for K (10.29.5): for K, and for I with nu >= k or integer nu, all terms have one sign. For J and Y the sum cancels when nu is large and x near it. So there is a second way: C' in the best of three forms (10.6.1, 10.6.2) and then Bessel's equation differentiated j times by Leibniz's rule,

    x^2 C^(j+2) + (2j+1) x C^(j+1) + (j^2 + x^2 - nu^2) C^(j) + 2j x C^(j-1) + j(j-1) C^(j-2) = 0.

Both carry a running error estimate; the result with the smaller one is returned. Cost: k + 1 to k + 4 orders, each one to three values of `spf.bessel-int`; for k = 1000 some tenths of a second ; `derivative_or_stop` asks its `stop` once in 16 orders.

In the sum over orders a term beyond the doubles is followed by recurrence over at most 2k + 64 orders; if that isn't enough the sum counts as infinite. For K this is right: K is a convex function of the order, so |K^(k)| = 2^-k sum binom(k, i) K_(nu-k+2i) >= K_nu (Jensen), and a finite derivative has all its terms within 2k steps of a finite value. For J and Y the second way, Bessel's equation, is then taken; it starts from Y at the orders nu, nu +- 1 by the recurrence of up to 2^15 steps or Debye's expansion, one of which always gives a value, up to (D). For I it is an estimate, not a proof: I^(k) isn't much smaller than I_nu, and I falls below the last double within a few orders.

**Spherical functions.** sqrt(pi/(2x)) C_(n+1/2)(x); where that is below 1e-290 and x^2 <= 2n + 3 (J, I), the series 10.53.1, 10.53.3, whose terms then fall by at least 1/2 from the start. Derivatives: j' = (n/x) j_n - j_(n+1), i' = (n/x) i_n + i_(n+1), y' = y_(n-1) - ((n+1)/x) y_n, k' = -k_(n-1) - ((n+1)/x) k_n (10.51.2, 10.51.5): the forms that do not cancel for small x.

**Riccati lists.** Every value is computed by itself, with one exception. Once k >= |x| + 1, |y_k| > |y_(k-1)|, and both y_k and x y_k are beyond the doubles, the rest of the list for y is filled with infinities of the right sign: by y_(k+1) = ((2k+1)/x) y_k - y_(k-1) with (2k+1)/|x| > 2, |y| goes on increasing, and |C_k'| = |x y_(k-1) - k y_k| >= (k - |x|) |y_k| >= |y_k|.

**Zeros.** Starting value: the leading Debye phase with one correction (10.19.6-7) solved for x; for the first zero of J_nu', nu < 1/2, 2 sqrt(nu (nu+1)/(nu+2)) from two terms of the series. Then Newton's method on the phase: theta(x) = arg(J + iY) and phi(x) = arg(J' + iY') have the values below at the zeros and known derivatives theta' = 2/(pi x M^2), phi' = 2 (x^2 - nu^2)/(pi x^3 N^2) (10.18.8), so a step is (phase - target)/phase'. A bracket of points proved left and right is kept; a step that leaves it is replaced by bisection. At the end the doubles 1, 2, 4, .. units away on both sides are tested until one is proved left and one proved right: `lo`, `hi`.

## Why the index and the enclosure are right
Let M^2 = J^2 + Y^2, J = M cos theta, Y = M sin theta, theta(0+) = -pi/2 (10.18.3-7). Then theta increases, theta = (m - 1/2) pi at j_(nu,m), (m - 1) pi at y_(nu,m) (10.21.12), and theta(x) - (x - (nu/2 + 1/4) pi) -> 0 for x -> infinity (10.18.18).

**(A) For nu >= 0, x > nu, with t = sqrt(x^2 - nu^2), F = t - nu atan(t/nu): F - pi/2 < theta < F - pi/4.**
Nicholson's integral (10.9.30) is M^2 = (8/pi^2) int_0^inf cosh(2 nu u) K_0(2x sinh u) du. K_0 decreases and sinh u > u, so M^2 < (8/pi^2) int_0^inf cosh(2 nu u) K_0(2xu) du = (2/pi)/sqrt(x^2 - nu^2), by 10.43.20 with a = i nu/x. **(B)** Hence theta' = 2/(pi x M^2) > sqrt(x^2 - nu^2)/x = F'. So theta - F increases for x > nu. Its limit at infinity is -pi/4, as F = x - nu pi/2 + o(1); at x = nu it is theta(nu) > -pi/2. (B) also bounds M in the error estimates.

**(C) For 0 <= nu < 1/2, x > 0: x - pi/2 < theta < x - (nu/2 + 1/4) pi.**
With v = x sinh u in Nicholson's integral, x M^2 = (8/pi^2) int_0^inf K_0(2v) g(asinh(v/x)) dv, g(u) = cosh(2 nu u)/cosh u. For 2 nu < 1, g decreases in u (its logarithmic derivative is 2 nu tanh(2 nu u) - tanh u < 0), so x M^2 increases with x, to its limit 2/pi. So theta' = 2/(pi x M^2) > 1, theta - x increases, from -pi/2 at 0 to -(nu/2 + 1/4) pi.

So theta is known to within an interval no longer than pi/4, while the signs and sizes of J and Y give it modulo 2 pi: together they give theta itself. The rounding error of F is a few units of the last place of x or nu, below 2^-6 as both stay below 2^43 here; it does not matter against 2 pi.

**J, Y.** x is left of the m-th zero if theta(x) is below its value there. Within one unit of phase the sign of J (or Y) decides, taken as certain only if its size is above the error estimate.

**J', Y'.** J' > 0 on (0, nu] for nu > 0 (10.21.3); where J' = 0 at x > nu, J'' = -(1 - nu^2/x^2) J has the sign opposite to J. So between two neighbouring zeros of J (and before the first) J' has exactly one zero; it is the m-th one between j_(m-1) and j_m. M decreases (K_0 does, in Nicholson's integral), and J' = 0 means tan theta = M'/(M theta') < 0: the zero is at theta in ((m - 3/2) pi, (m - 1) pi). There J' has the sign (-1)^(m-1) before the zero and the other after. In the same way Y' = 0 means cot theta = -M'/(M theta') > 0, and the m-th zero of Y' is the only one with theta in ((m - 1) pi, (m - 1/2) pi). The phase decides outside these intervals, the certain sign of J' or Y' inside. This also gives the interlacing 10.21.3.

**What this rests on.** The proof is of the mathematics; the numbers in it are doubles. A sign counts as certain by the error estimate of `error`, and that rests on the bound d = 2^-58 of `spf.bessel-int`, which its SPEC.md states as measured, not proved. Granted that, `lo < zero < hi` and the index m hold.

## Errors
`error` = the rounding errors of the steps, to first order, added up as absolute values, plus for each value of `spf.bessel-int` its stated bound 2^-53 |C| + 2^-58 S + 2^-1074 (S = M for x > |order|, |C| otherwise; for negative non-integer orders the size of the two reflected terms, also where Y or K in one of them is beyond the doubles). It is an estimate and not a proof: d is measured; sqrt, sin, cos, exp2 of the standard library are taken as good to 1 to 2 units; what the Taylor series in the order and the recurrence to large values leave is estimated by its first omitted term and by the ratio of two neighbouring values. In all runs of the pack's check (`check/`) the true error was below it.

**The recurrence for Y.** An error d made in Y_i (order a) stays a solution e of the recurrence with e_(i-1) = 0. The Casoratian of e and Y is constant, so e_n/Y_n = d/Y_i + d Y_(i-1) sum_(m >= i) 1/(Y_m Y_(m+1)); with Y_(m-1)/Y_m <= r for all m >= i this is at most (d/Y_i)/(1 - r^2). The ratios fall: if q + 1/q <= 2a/x for one of them, the next is 1/(2a/x - q) <= q, and a grows. The factor 1/(1 - r^2), r the first ratio, is in the estimate. (That the first ratio satisfies the condition is not proved here.) For K and I all terms of the recurrence are positive and no factor is needed.

**`Ok` doesn't say that a digit is right: compare `error` with the value.** A high derivative of J or Y at a large order can be far smaller than the terms it is the sum of: `derivative(J, 200, 190, 300)` = 3.18e-20 with `error` 9.7e-16 and the status `Ok`; the true value is 3.98e-22. `scipy::jvp`, `yvp`, `h1vp`, `h2vp` return the double alone, so there the caller can't see it.

What to expect of it, with u = 2^-53:
- K^(k), and I^(k) with nu >= k or integer nu: relative to the value, a few u for small k, and up to about 2k u more, because each addition of the sum counts one unit of the partial sum, and the first term may be the largest (I_94^(59)(0.14): 62 u stated).
- k_n for x > 0 and i_n: a few u relative to the value.
- For every kind: from k = 129 on the binomial weights are products of k rounded quotients, and k u more count in `error` (K_40^(129)(30): 133 u; k = 128: 5 u).
- For every kind: where the recurrence for values beyond the doubles is used, 4 u per step count in `error`, for Y times the factor above (y_20000(17813.4): 59 u, k_20000(12862.7): 19 u).
- J^(k), Y^(k), and I^(k) of negative non-integer orders: a few u times the size of the terms of the sum above, for a negative order that of its two reflected terms; much less than that for large nu and x near nu, where the second way is taken: relative to the value, for x < nu and s = sqrt(nu^2/x^2 - 1), below (10/s + 5k) u in the cases tried (Y, nu = 1e6, 1e9, 1e12, k <= 512). Next to a zero of the function an absolute error remains.
- j_n', y_n' for large n and x near n: the two terms, (n/x) j_n and j_(n+1), or y_(n-1) and ((n+1)/x) y_n, nearly cancel, and the error is that of the terms: `spherical(J, 161553701425, 161553690694.63528, true)` = 4.4972e-15 from terms of 1.2e-11 has a true relative error of 2.2e3 u, stated 4.2e4 u.
- A derivative that is a small difference by nature (S_0' = cos x near its zeros, k_n(-t) near its zeros) has an absolute error.
- Results below the normal doubles have an absolute error of some 2^-1074; for j_n, i_n derivatives with x^2 > 2n + 3 up to (n/x + 1) times that.
- `Zero::x`: within hi - lo of the zero.
- Orders above 2^36 that aren't doubles after the shift by s (nu + 1, for example): the Taylor series in the order adds up to about 2^-41 relative near 2^40. It is in `error`.
- j_n, i_n below 1e-290: the product of n quotients adds 2u per degree.

## Not done
Complex arguments; negative orders of zeros; complex zeros; `jnjnp_zeros`, `y0_zeros`, `y1_zeros`, `y1p_zeros`; higher derivatives of spherical functions; an interface that shares work between neighbouring orders (every value is computed by itself).

## check/
`check/check.py` (mpmath; nothing of `src/`), in seven parts: derivatives by central differences of mpmath's functions at up to some hundred digits; derivatives in a wider range (orders to 400, x from 10^-60 on, orders next to integers) by the ascending series differentiated term by term, after a comparison of the two references with each other; Y^(k), and J^(k) of negative orders, at orders to 1e12 where Y itself is beyond the doubles, by Olver's uniform expansion 10.20.5, which is first compared with the exact recurrence for half-integers; Hankel functions on both half-axes; spherical functions by their finite sums; Riccati lists from those, every entry; zeros by a sign change in (lo, hi) at 50 digits and an index from mpmath's `besseljzero`, McMahon's expansion or Airy zeros. A result is accepted only if it is within its stated error, that error is itself small (for a Hankel function: against the terms of the real and of the imaginary part, each by itself), and the status is the one that belongs to the true value; every part also makes broken outputs, all of which must be refused. `check/gen_ref.py` writes `tests/ref.txt` with the same functions; `check/compare.py` compares with SciPy. `examples/extremes.rs` looks for impossible results over the whole range, without a reference.
