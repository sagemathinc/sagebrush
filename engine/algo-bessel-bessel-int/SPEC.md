# spf.bessel-int: J, Y, I, K of real order and real argument

## The calls it serves
| system | calls | here |
|---|---|---|
| SciPy `scipy.special` | `jv yv iv kv jve yve ive kve jn yn kn`, `j0 j1 y0 y1 i0 i1 k0 k1 i0e i1e k0e k1e` | `scipy::*`, the same names and argument order; `ive` = I e^-\|x\|, `kve` = K e^x, `jve` = `jv` and `yve` = `yv` for real x. `yn`, `kn` take an i64: NaN for an n that is no double (only beyond 2^53), as the nearest double is another order, often of the other parity. SciPy cuts n to 32 bits |
| MATLAB | `besselj bessely besseli besselk (nu, Z, scale)`, real Z | `matlab::*`: a complex pair, because MATLAB's result is complex for Z < 0 and non-integer nu, and for `bessely`, `besselk` at every Z < 0 (the branch arg Z = pi). `scale`: e^-\|Im Z\| = 1 for J and Y, e^-\|Z\| for I, e^Z for K |
| R | `besselJ(x, nu) besselY(x, nu) besselI(x, nu, expon.scaled) besselK(x, nu, expon.scaled)` | `r::*`, the argument first |

The functions under these, `j y i k i_scaled k_scaled` (nu, x), return a `Value`: the double and a `Status`: `Ok`; `Overflow` (+-inf, the true value being finite); `Underflow` (the true value is not 0, the returned one is 0 or subnormal); `Pole` (the limit from the right, +-inf); `Domain`, `Nan`, `NoPrecision` (NaN). A caller that must warn (R's "NaNs produced", "value out of range") reads the status. Arrays and broadcasting are the caller's.

## Definitions
DLMF 10.2.2-3, 10.25.2, 10.27.4, for every real order: J_-n = (-1)^n J_n, I_-n = I_n for integers, K_-nu = K_nu. x < 0: J and I of integer order are (-1)^n times the value at -x; everything else is not real there: `Domain`, or the complex value from `matlab::*`.

### Special values, where the systems differ
Asked of SciPy 1.18.1, R and Octave 8.4 (for MATLAB's calls; MATLAB itself was not available) as black boxes.

| point | the core and `r::` (limits) | SciPy | R | Octave | what is done |
|---|---|---|---|---|---|
| J, Y at x = +inf | 0 | NaN | 0 | NaN | `scipy::` gives NaN at every infinite x where SciPy does; `matlab::` and `r::` give the limit |
| I at +inf | inf | NaN | inf | Inf for nu >= 0; NaN for negative non-integer nu | the same |
| I e^-x, K e^x at +inf | 0, 0 | NaN; `i0e i1e k0e k1e`: 0 | 0, 0 | NaN | the same |
| K at +inf | 0 | 0 | 0 | NaN | 0 everywhere |
| Y_nu(0), nu = -1/2, -3/2, .. | 0, for Y_-1/2 = J_1/2 | -+inf | 0 | (not compared) | 0 everywhere: the limit |
| Y_nu(0), other nu < 0 | -+inf by the sign of cos(pi nu) | the same at -0.75 | the same at -1, -2 | | the limit |
| I_nu(0), nu in (-2, -1), (-4, -3), .. | -inf | +inf | -inf | -inf | -inf: 1/Gamma(nu + 1) < 0 there |
| `jve(-0.5, 0)`, `yve(0, 0)` | inf, -inf | NaN | - | - | as `jv`, `yv`, whose equal they are |
| `yve(0, 5e-324)` | -474 | +inf | - | - | the value |
| `kv(nan, 0)` | NaN | inf | | | NaN |
| x = 1e308 | the value | `jv` of order 0, 1: right; `yv(1, .)`: 3.6e-155 for 2.5e-155; `jv(2.5, .)`, `yv(2.5, .)`: 0; `ive`, `kve` of order 0, 1: NaN | at order 1: J and I e^-x: 0; K e^x: right | NaN | the value |
| order 1e10 | the value | `jv`, `yv` right at x = 1e10, 0 at 2e10; `ive`, `kve`: NaN at x = 1e20, where they are 2.4e-11 and 2.1e-10; `kv`: NaN at 6.627434e9 (1.48e147) | | NaN | the value |
| x = 5e-324 | the value | `iv`, `k1`: NaN; `ive`: right for nu = 0 and nu >= 1, 0 for 0 < nu < 1 (`ive(0.5, 5e-324)` is 1.77e-162), NaN for negative non-integer nu; `yv`, `kv`, `k0`, `jv(-0.5, .)`: infinite where the value is finite | K_1 = 0 | | the value (K_1: +inf, overflow) |
| x = 710 | K_0 = 2.1e-310 (subnormal), I_0, I_1 = 3.3e306 | `kv`: 0; `i0`, `i1`: inf | | | the value |
| an infinite order, finite x > 0 | J, I: 0, Y: -inf, K: inf (limits) | `jv`: 0 up to x = 2, NaN from x = 2.1 on; `yv`: -inf or NaN; `iv`: 0; `kv`: NaN | J, Y: NaN; I and K, scaled or not, crash R (segmentation fault) at `(1, Inf)` | J, I: 0; Y, K: NaN | the limit; `r::` NaN |
| J, Y, I of order -inf; infinite order and argument | NaN | mixed | NaN (J, Y) | NaN | NaN: no limit |
| MATLAB's calls at Z = -inf | J, Y, scaled I and K: 0; I: cos, sin (pi nu) inf; K: (0, -inf) | - | - | (not compared) | the limit, part by part |

J_n(-0) and I_n(-0) of odd n are -0, as `j1` has it (`jv(1, -0.0)` is +0 in SciPy). R crashed (a segmentation fault) also in `besselI(0, 1e7)` or one of the points next to it, so its I and K were asked at orders up to 1.5 only. In `matlab::` a part that is exactly 0, because sin or cos of pi nu is, is +0; one that underflows has the sign of the true value.

## Claimed
ulp = the distance of doubles at the true value (2^-1074 for subnormal ones). M = sqrt(J^2 + Y^2).
**|error| <= 0.5 ulp + d S**, where 0.5 ulp is the one rounding at the end, d the relative error before it, and S the size of what is computed:

| function | S | so, for orders up to 2^40 |
|---|---|---|
| I, K, I e^-\|x\|, K e^x; nu >= 0 or an integer (K: any nu) | the value | below 0.54 ulp |
| J, Y; nu >= 0, x <= nu | the value (no zeros there) | below 0.54 ulp |
| J, Y; nu >= 0, x > nu, and every negative order | M at (\|nu\|, x) | below 0.57 ulp where \|value\| >= M/2, below 1.5 ulp where >= M/32; next to a zero an absolute error, 1/64 of 2^-52 M |
| I_nu, nu < 0 not an integer | \|I_\|nu\|\| + (2/pi) \|sin(pi nu)\| K_\|nu\| | the same, next to the zeros of I_nu |
| `matlab::` at Z < 0, each part | M for J, Y; K + pi I for K; as above for I; all at (\|nu\|, \|Z\|) | |

- **d = 2^-58 for |nu| <= 2^40, d = 2^-56 for 2^40 < |nu| <= 2^44**, for every finite x where the function is real.
- **For |nu| > 2^44, d = 2^-55** wherever a value is returned.
- **`NoPrecision` and NaN** only in these cases (a = |nu|, r = x/a), none of them below a = 2^44:
  - J and Y, x > a: a product of a that enters the phase is 2^46 or more: a (t - atan t), t = sqrt(r^2 - 1), for r < 4; a (asin s - s/(1 + sqrt(1 - s^2))), s = 1/r, for r >= 4 (there x itself is reduced exactly, so the phase may be far larger).
  - I and K: with a b = sqrt(a^2 + x^2) - x - a asinh(a/x), the exponent of I e^-x, |a b| is 2^46 or more and cancels against x to 2000 + 2^-90 |a b| or less. For the unscaled I and K the sum is a b + x (its zero is at r = 0.66274). It is a b + 2 x (zero at r = 0.44774) for K e^-x, which is a term of the scaled I of a negative order that is not an integer, and of the scaled `matlab::besselk` at Z < 0. A part of a complex value is NaN only if a term that isn't multiplied by an exact 0 is.
  - So never for J and Y at x <= a, nor for K e^x, nor for I e^-x with nu >= 0 or an integer.
- **An infinity has the sign of the true value, and so has a 0 that stands for a value too small** (Derivations 4 to 6).
- Overflow only if the value, within the error above, rounds to an infinity (each part of a complex value by itself); gradual underflow is rounded once.
- The same bits on every IEEE machine, with or without FMA instructions: no libm call, no FMA whose absence would change a bit, no threads.
- No panic, no allocation, and the loops below are bounded: at most about 200 steps in any call.

**d is a measured bound, not a proved one.** (Proved in the papers named in `src/dd.rs`: the errors of the double-double operations. Derived below: that no exponential comes out negative or with a wrong exponent, and when digits are given up.) It was measured directly, by a copy of the pack that also prints the double-double before the last rounding (`tools/unrounded.sh`, `tools/accuracy.py --raw`); the table under Method has the largest value found in each region, by random points and, where the bound is weakest, by climbing from the worst of them.
- Up to order 2^40 the claim is 2.4 times the largest known, 2^-59.24, for `j(25.34123195042296, 4.1656285523471706)`: Olver's expansion next to where Debye's takes over. (The former version had 2^-58.62 at a point nearby, found by review; the double-doubles were changed since, and Airy's sum.)
- From there to order 2^44 it is 4.2 times the largest known, 2^-58.06 for `y(17520367149393.623, 69292832877399.07)`.
- Above order 2^44 it is 6.8 times the largest known for I and K, 2^-57.77 (K at nu = 105635676962102.84, x = 70009349755143.49), and for J and Y 2.4 times the largest that a former version had, 2^-56.28 (nu = 1.2948452095334908e16, x = 1.336840275130846e16, found by review among several million points at phases next to 2^46; there it is 2^-57.2 now, and this version was searched with fewer points: 2^-56.94, found by review for `y(4456759191745134, 4736378205690550)`).
The estimates beside it (cancellation, truncation) say why no region should do worse.

## Method
Arithmetic: double-double by the module `src/dd.rs`, whose operations have proved relative errors (u = 2^-53): 3 u^2 for a sum, 5 u^2 for a product, 9.8 u^2 for a quotient, 3.125 u^2 for a square root, less where one operand is a double (theorems named in the file); own exp, ln, sin, cos, atan, cube root (tables + short series: Derivations 3, 4, 7) and Payne-Hanek reduction with 1408 bits of 2/pi. Results carry a separate exponent until the last rounding. Series switch from double-double to double once the remaining terms are below 2^-10 of the result, so that what double rounding adds is about 2^-62.
nu >= 0 here; negative orders by DLMF 10.2.3, 10.27.2, 10.27.4 on the unrounded values, with sin and cos of pi nu exact at multiples of 1/2.

| region | method | largest measured error before the last rounding, over S |
|---|---|---|
| nu = 0, 1; x < 2 | ascending series with the logarithm (DLMF 10.8.1, 10.25.2, 10.31.1), z = x^2/4 <= 1; no cancellation beyond 2^3 | 2^-60.4 (nu = 0, 1, all x) |
| nu = 0, 1; J, Y: 2 <= x < 25; I e^-x, K e^x: 2 <= x < 32 | polynomials on pieces (own Chebyshev fits, cut at 2^-61), leading coefficients in double-double; J, Y below 1/64 go to the general kernel | the same |
| nu < 25; J: x < 25 + nu^2/125; I: x < 30 + nu^2/125 | ascending series DLMF 10.2.2, 10.25.2; 1/Gamma(1 + mu) by its Taylor series. J loses at most e^x/M = 2^40 of 2^104 | 2^-60.9 (small, mid) |
| nu < 25; Y: x < 25, K: x < 6 | the ascending series of the orders +-mu combined term by term (Derivation 1), mu = nu - round(nu), then upward recurrence. Loses at most 2^36 (Y), e^(2x) = 2^17 (K) of 2^100 | the same |
| nu < 25; K: 6 <= x < 25 + nu^2/125 | backward recurrence with a sum of positive terms at mu (Derivation 2), then upward recurrence. No cancellation | the same |
| nu < 25, x beyond those | Hankel's expansions 10.17.3-4, 10.40.1-2; Y with 25 <= x < 25 + nu^2/125 from orders mu, mu + 1 upward. The least term is below e^(-2x + nu^2/2x) | 2^-60.9 (I), 2^-62.4 (K), 2^-69.7 (J, Y) |
| nu >= 25; I, K | Debye's expansion 10.41.3-4, up to 18 terms, the first in double-double. The saddles are at least pi nu >= 78 apart: the terms fall below 1e-19 (the sum stops only at two such terms in a row: one alone can be next to a zero of u_k) | 2^-63.1; more where the unscaled exponent is large, see the last row |
| nu >= 25; J, Y, 2 nu eta >= 85 (eta = (2/3)\|zeta\|^(3/2)) | Debye's expansions 10.19.3, 10.19.6. The phase nu (t - atan t), t^2 = (x/nu)^2 - 1, without cancellation: t^2 < 1/16 by the series, up to x = 4 nu by atan t = atan c + atan r with a table of c - atan c, from there on from x mod 2 pi exactly | 2^-62.8 |
| nu >= 25; J, Y between (\|x - nu\| up to about 8 to 13 nu^(1/3)) | Olver's uniform expansion 10.20.4-5: zeta from a series in 1 - (x/nu)^2 with no cancellation at x = nu; Ai, Bi and derivatives by Taylor's series at multiples of 1/4; A_1..A_6, B_0..B_5 as polynomials in zeta | 2^-59.24 (nu = 25.3, x = 4.2) |
| both sides of every boundary above | | 2^-59.24 |
| 2^38 < nu < 2^44, x > nu | the last two; the phase loses with its size | 2^-58.06 |
| nu > 2^44, phase or exponent below 2^46 | the same | J, Y 2^-56.28 (former version), 2^-56.94 (this one); I, K 2^-57.77; scaled 2^-77.9 |

Loop bounds: the ascending series 110 terms (at x <= 35 a term is less than half the one before from k = 25 on), Derivation 1's 100 (x <= 25: from k = 19 on), the backward recurrence 71, Hankel's 70, recurrence 25 steps. No cancel check is called: a call takes microseconds.

## Derivations
1 and 2 start from formulas of the DLMF; the steps below are ours, and the loops in `src/kernel.rs` follow them. 3 to 8 are the elementary functions (`src/elem.rs`), the ends of the range, and the constants.

**1. `small_x_pair`: Y and K of the orders mu, mu + 1, |mu| <= 1/2, from the ascending series.** With q = x^2/4 for K and -x^2/4 for Y,

    u_k = q^k (x/2)^-mu / (k! Gamma(k + 1 - mu)),   v_k = q^k (x/2)^mu / (k! Gamma(k + 1 + mu))

have the sums I_-mu, I_mu (DLMF 10.25.2) or J_-mu, J_mu (10.2.2). K_mu = s (sum u - sum v) with s = pi/(2 sin pi mu) (10.27.4), and s has a pole at mu = 0 where the sums agree. So carry two quantities that stay finite:

    diff_k = s (u_k - v_k),   lead_k = s mu u_k.

From u_k = u_(k-1) q/(k(k - mu)) and v_k = v_(k-1) q/(k(k + mu)), with r = q/(k (k - mu)(k + mu)): u_k = (k + mu) r u_(k-1), v_k = (k - mu) r v_(k-1), and (k + mu) u - (k - mu) v = (k - mu)(u - v) + 2 mu u, hence

    diff_k = ((k - mu) diff_(k-1) + 2 lead_(k-1)) r,   lead_k = (k + mu) r lead_(k-1).

Start: let L = ln(2/x), t = mu L, 1/Gamma(1 -+ mu) = G2 +- mu G1 (G1, G2 even in mu, tables of their Taylor series), and s mu = Gamma(1 + mu) Gamma(1 - mu)/2. Then u_0 - v_0 = 2 G2 sinh t + 2 mu G1 cosh t, so

    diff_0 = Gamma(1 + mu) Gamma(1 - mu) (L G2 sinh(t)/t + G1 cosh t),   lead_0 = Gamma(1 + mu) e^t/2.

(e^t is computed as such: as cosh t + sinh t it cancels for t < 0.) K_mu = sum diff_k. For the next order use K_(mu+1) = (mu/x) K_mu - K_mu' (10.29.2) term by term; x d/dx multiplies u_k by 2k - mu and v_k by 2k + mu:

    x K_(mu+1) = sum [mu s (u - v) - 2k s (u - v) + mu s (u + v)] = 2 sum (lead_k - k diff_k).

For Y: Y_mu = (J_mu cos pi mu - J_-mu)/sin pi mu (10.2.3) = -sum [(u - v)/sin pi mu + v tan(pi mu/2)], as (1 - cos)/sin = tan of the half. The first part is (2/pi) diff_k; and v = (2 sin(pi mu)/pi)(lead/mu - diff). With h = 2 tan(pi mu/2) sin(pi mu)/(pi mu) = 4 sin^2(pi mu/2)/(pi mu) (0 at mu = 0):

    g_k = (2/pi) diff_k + h (lead_k - mu diff_k),   Y_mu = -sum g_k,   x Y_(mu+1) = -2 sum ((2/pi) lead_k - k g_k),

the last again from Y_(mu+1) = (mu/x) Y_mu - Y_mu' (10.6.2).
Once k^2 > 2|q| the terms fall by about 1/2 or more, except that diff_k can grow once after a change of its sign; so the loop looks at k |diff_k| + |lead_k|, which bounds the rest (at most 1.9 times it in the check review's 4000 cases). The cancellation is that of the series: e^(2x) for K, e^x/M for Y.

**2. `k_middle`: K e^x of the orders mu, mu + 1, |mu| <= 1/2, x >= 6.** Let a = mu + 1/2, b = 2 mu + 1, z = 2x and U_n = U(a + n, b, z), Tricomi's function. K_mu(x) = sqrt(pi) (2x)^mu e^-x U_0 (DLMF 10.39.6).
*Recurrence.* DLMF 13.3.7 at a + n: U_(n-1) = 2(n + x) U_n - c_n U_(n+1), c_n = (n + 1/2)^2 - mu^2 >= 0. U_n is its minimal solution as n grows, so the ratios r_n = U_n/U_(n-1) come from any start far out by

    r_n = 1/(2(n + x) - c_n r_(n+1)).

*Normalisation.* By 13.4.4, U_n = 1/Gamma(a + n) int_0^inf e^(-zt) t^(a+n-1) (1 + t)^(b-a-n-1) dt. Multiply by (a)_n (a - b + 1)_n/n! and sum under the integral: the binomial series of (1 - t/(1 + t))^-(a-b+1) = (1 + t)^(a-b+1) cancels the power of 1 + t, and what remains is Gamma's integral:

    sum_n (a)_n (a - b + 1)_n/n! U_n = z^-a,   where (a)_n (a - b + 1)_n = c_0 c_1 .. c_(n-1).

(Written for a > 0; at mu = -1/2 both sides are continuous.) All terms are >= 0, so nothing cancels. Divided by U_0 and nested, S_(n-1) = 1 + (c_(n-1)/n) r_n S_n, the sum is S_0 = z^-a/U_0, and K_mu e^x = sqrt(pi/(2x))/S_0.
*The next order.* z U'(a, b, z): write -zt e^(-zt) as t d/dt e^(-zt) in the integral and integrate by parts: z U' = -a U + a (a - b + 1) U(a + 1, b, z). With K_(mu+1) = (mu/x) K_mu - K_mu':

    K_(mu+1)/K_mu = 1 - 2 U'/U = 1 + (mu + 1/2 - c_0 r_1)/x.

*Where to start.* The n-th term of the sum is about e^(x - 2 sqrt(2xn)) of it (Laplace's method on the integral: an estimate; the start was tested by the error it leaves). This is e^-52 at n = (x + 52)^2/(8x), at most 71 for x >= 6; the terms below e^-20 are done in double, the rest in double-double.

**3. `cbrt`.** Written x = 2^E (1 + f), the bits of x as an integer are (E + 1023 + f) 2^52. A third of them, plus 682 2^52 (2/3 of the bias), less 148 2^40 = 0.0361 2^52, are the bits of a y with log2 y = (E + f)/3 - 0.0361 + s, where s = log2(1 + F) - F for the fraction F of y; log2 x^(1/3) = (E + f + log2(1 + f) - f)/3. As 0 <= log2(1 + F) - F <= 0.0862, the difference is between -0.0649 and 0.0501: y is within 4.4 %. Halley's step for y^3 = 1 (x scaled away) is y (y^3 + 2)/(2 y^3 + 1), and

    y (y^3 + 2) - (2 y^3 + 1) = (y - 1)^3 (y + 1),

so an error e becomes about (2/3) e^3: 4.4e-2, 7e-5, 3e-13, 1e-37, and what remains is the rounding of the last step, at most 5 u (2 u in y^3, of which a third counts; the two sums, the quotient, the product u each). Newton's step y + (x - y^3)/(3 y^2) leaves e^2 <= 25 u^2; the residue, with y^2 exact, has an error of 1.5 u^2 x (0.5 u^2 in the result) and is rounded to a double and divided in doubles (5 u^2, 15 u^2). Together below 50 u^2 < 2^-100.

**4. `exp`: the sign and the exponent are right at every size.** e^x = 2^(k + j/64) e^r. For |x| >= 2^20 first x' = x - k1 ln 2, k1 the multiple of 2^20 next to x/ln 2: for |x| < 2^60, k1/2^20 is an integer below 2^41, so `nearest` is exact and so is k1, and |x'| < 2^19. Then n = nearest(64 x'/ln 2) (x' = x if |x| < 2^20), below 2^27, r = x' - n ln2/64, k = k1 + floor(n/64), j = n mod 64. As n is off by at most 1/2 + 2^-24, |r| < 0.00542 < 2^-7.5. So the series, cut after r^11/11! (the rest is below 2^-118), is between 0.994 and 1.006, and times 2^(j/64) between 0.99 and 2.01: **positive for every x**. The stored ln 2 and its product with k1 have a relative error below 2^-104: that times |x| is the error of r. For |x| >= 2^60, k = +-2^61, beyond every k above (|x|/ln 2 < 2^60.6). All other powers of two in a result come to less than 2^16 (x >= 2^-1074 to a power of at most 25; h^(-1/2)), so there the result is out of range, as is the true value; and sums of exponents stay below 2^63. No result has two exponentials with large arguments: factors e^(+-x) go into the one exponent (`t` in `k` and `ik_debye`). (Before this round n was rounded for all |x| < 2^60 at once; above 2^53/92 it was off by more than 1/2, r reached -5, and the cut series is negative there.)

**5. The exponents of I and K for nu >= 25.** a b as under "Claimed". For s = a/x < 1, b is formed as s/(1 + sqrt(1 + s^2)) - ln(1 + s + s^2/(1 + sqrt(1 + s^2))), whose second part is at most twice the difference; for r = x/a <= 1 as (sqrt(1 + r^2) - r) - ln((1 + sqrt(1 + r^2))/r), whose second part is at most 1.9 times it. With relative errors of 2^-97 or less in the parts, a b is good to 2^-90 of itself with room to spare. Adding c x (c = 0, 1, 2) is where digits go. Beyond |a b| = 2^46 they are not enough for the claim. But I and K are the exponential times a factor between e^-360 and 2 (h^(-1/2), h < 2^1025, and Debye's sum): an exponent above 2000 or below -2000 is out of range whatever its digits, and its sign is right if it is above the error 2^-90 |a b|. That is the rule for NaN. For orders above 1e270 the exponent is computed in units of 2^60, as a b (|b| < 1500) would overflow above 1.2e305. It need not be scaled back: |a b| >= (a/4) min(1, a/x) > 1e230 there, and with c x, unless `NoPrecision` is returned, at least 2^-90 |a b|; both are beyond 2^60 in these units too.

**6. The sign of sums of I and K** (I_-nu, 10.27.2; `matlab::besselk` at Z < 0), where both terms are too small. Their mantissas and exponents are right (4), so the larger decides, unless both exponents are cut off at -2^61. That can't be: it would need a b <= -2^60 and a b + 2 x >= 2^60. Only orders that are not integers have both terms, so a < 2^52, hence |b| >= 2^8; as |b| < 1 + ln(2 a/x) for x < a, x < a e^-254, and 2 x is not above 2^60. For unscaled ones the exponents have opposite signs.

**7. ln, sin, cos, atan, t - atan t and x mod pi/2.** Tables of the function at c = j/128 or j/32 and a short series; errors are relative unless said.
- `ln`: x = m 2^e, 0.707 <= m < 1.415, i = nearest(128 m), c = 128/i rounded to 10 bits. |m c - 1| <= 1/(2 i) + 2^-11 m < 0.0063; ln(m c) = 2 (s + s^3/3 + ..), s = (m c - 1)/(m c + 1), |s| < 2^-8.2. 7 terms: the rest is below 2^-118; from the 4th on in doubles: 2^-104. c = 1 next to m = 1, so nothing cancels there.
- sin(pi a), cos(pi a) for a < 2^-300 are taken as pi a, with a power of two of its own, and 1 (relative errors below 2^-590): in a product with a tiny double the low word would be cut off, and differently with and without FMA. Above, all products are far inside the range where `two_product` is exact.
- `sincos_small`: |t| < 0.802, c = j/32 with |t - c| <= 1/64, 8 terms of each series: rest below 2^-139; from the 3rd on in doubles: about 2^-80.
- `atan`: for y > 1 from 1/y; |r| <= 1/64 for r = (y - c)/(1 + y c); 10 terms: rest below 2^-124; from the 6th on in doubles: 2^-116.
- `t_minus_atan` (1/4 <= t < 4): with c = 32nds of t rounded down, r = (t - c)/(1 + t c) <= 1/32, atan t = atan c + atan r, so t - atan t = (c - atan c) + r t c + (r - atan r), all >= 0. 11 terms: rest below 2^-114 r^3. Below t^2 = 1/16 the series sum (-1)^k t^(2k)/(2k + 3) is used, 27 terms, rest below 2^-113.
- `quarter_turns`: x = m 2^e with an integer m of 53 bits. Bits of 2/pi of weight 2^(2 - e) and more give multiples of 4 and are dropped, 320 bits from there on (rounded down to a multiple of 64) are multiplied exactly by m; the bits left out are worth less than 2^-202. x < 2^1024 needs bits up to 64 (15 + 5) = 1280 of the 1408 stored. The fraction is taken with 192 bits, normalised, and cut to 106: error below 2^-190 + 2^-105 |f|.

**8. The other constants in `kernel.rs` and `low.rs`.** Estimates (E) are of the size of a left-out term, not proofs; what they leave is in the measured table.
- 25 (`NU0`), 85 (`SING`), 18 terms: E: the late terms of these expansions behave like (k - 1)!/(2 pi F^k), F the difference of the exponents at the two saddles nearest to each other: at least 25 pi = 78.5 for I and K, 2 nu eta >= 85 for J and Y. At k = 19 that is 2^-69 and 2^-72.
- 25 + nu^2/125, 30 + nu^2/125: E: from there on the least terms of Hankel's sums, below e^(-2x + nu^2/2x) (J, Y, K) and, relative to I ~ e^(-nu^2/2x), e^(-2x + nu^2/x), are below 2^-68.
- 6 (`K_MIDDLE`): the ascending series for K loses e^(2x) = 2^17 of 2^100. x <= 35 for the series of I and J: bounds the number of terms.
- 1.9: zeta where Olver's expansion is used: 2 nu eta < 85 and nu >= 25 give eta < 1.7, zeta = (1.5 eta)^(2/3) < 1.87; and z = nu^(2/3) zeta < 63.75^(2/3) < 16, inside Airy's nodes to 16.25.
- `airy`: 18 terms at |r| <= 1/8: E: (sqrt(16) r)^18/18! = 2^-70. a_2 to a_5 in double-double, as in doubles a_4 r^4 <= 2^-8.6 would leave 2^-60.
- 1/64 (`CUT`): below it orders 0 and 1 of J and Y go to the kernels, whose error is relative to more than the polynomial's. 1e-3, 1e-5: where sums go on in doubles; 1e-19 to 1e-21: where they stop. 1e-100 (x^2/4 is then 0 against 1), 1e-20 (Y_1, K_1 are +-1/x-like to 2^-120), 1e30 (Hankel's sum has one term), 1e-280 (x/2 v rounded by `X` where it may be subnormal).

## What this adds to the engine
The library's own J and Y are in Python (`besselj`, `bessely` of `lib/_special.py`: series, recurrences of up to 500000 steps, Hankel's expansion), I and K in `lib/scipy/_special_kernels.py`; J and Y refuse some orders and arguments. This pack has all four functions, all real orders, both signs of nu and x, scaled forms, a cost that doesn't grow with nu and x, and a stated error. `engine/ball` has no Bessel function; `check/` uses it.

## check/
A separate crate with no code or table of the pack. `check(f, nu, x, scaled, value, ulps)` encloses the true value by the ascending series in ball arithmetic (`engine/ball`: rigorous rounding, proved tail bound, precision doubled until the ball is tight), for 0 < x <= 400 and |nu| <= 400: integer orders of Y and K by the logarithmic series, others by the connection formulas. **At some points of that range it can't tell** and returns the error "outside this check's range" for every value, the right one too: Y at a negative order that is half an odd number, where the value is below the normal doubles, e.g. nu = -170.5 at x = 1 and 1.9131931577048407, -45.5 at 1.68e-299, -142.5 at 0.00287, -399.5 at 1. J_-nu cos(pi nu) - J_nu cancels to thousands of bits there, more than `lgamma` of `engine/ball` gives. Nothing wrong is accepted; other points of this kind aren't known, nor excluded. `ulps` is the tolerance; where the function has zeros it is at least 2^-52 S, S as under "Claimed" (J and Y for x > |nu|, and J, Y, I of a negative order that is not an integer at every x): next to a zero no routine in this arithmetic can do better. The difference and both tolerances are formed as balls, so S is a finite number also where J or Y overflows, and only what is certainly within the tolerance is accepted. The tests show that with 2 ulps it accepts the pack's values, also next to zeros, and refuses values wrong by 300 ulps or, where 300 ulps are less, by 4 times 2^-52 S; a wrong sign, scale, function or reflection; and false overflows. `wronskian_jy`, `wronskian_ik`, `recurrence` give the relative error of a relation between finite doubles of any size: they are formed in balls too, so no product, sum or pi x overflows. The error is relative to the sum of the moduli of the three terms, in `wronskian_ik` to the largest of 1/x and the two products. Infinite and NaN numbers, an x that is not > 0, and a recurrence between zeros give an infinite error; zeros in a Wronskian give 1, as all of 2/(pi x) or 1/x is missing. Values that are subnormal have few digits, and right ones can then show a large error.

## Not done
- Complex arguments and complex orders; the Hankel functions; `jvp` and the other derivatives; zeros (`jn_zeros`).
- An interface that keeps what depends only on nu for arrays x.
- Correct rounding always (the bound is 0.54, not 0.5 ulp).
- Digits where `NoPrecision` is returned: they would need more than a double-double in the phase or the exponent.
- A proof of the error bounds by machine or by hand: they are measured.
