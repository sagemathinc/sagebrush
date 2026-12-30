# Wright omega and Wright Bessel functions

All arguments are doubles and stand for the exact numbers they are. eps = 2^-52.

## 1. Functions
- `wright_omega(re, im)`: `omega(z) = W_K(z)(e^z)`, `K(z) = ceil((Im z - pi)/(2 pi))` (Corless and Jeffrey, (1)), as two doubles. It solves w + log w = z, principal logarithm, everywhere but on the lines z = t - i pi, t <= -1. omega jumps across the half lines z = t +- i pi, t <= -1. No double has the imaginary part +-pi, so none lies on them: the double nearest pi is below pi and the next one above it, and the values there belong to different sides. A real value has an imaginary part 0 with the sign of `im`; omega(conj z) = conj omega(z) bit for bit.
- `wright_bessel(a, b, x, cancel)`: `Phi(a, b; x) = sum_(k>=0) x^k/(k! Gamma(a k + b))` for a, b, x >= 0, with 1/Gamma(0) = 0. So Phi = 0 if b = 0 and a x = 0. Above the largest double the answer is infinity; below 2^-1022 it is a subnormal number or 0.
- `log_wright_bessel(a, b, x, cancel)`: log Phi, -infinity where Phi = 0 or where log Phi is below the doubles.
- `wright_omega_ball`, `wright_bessel_ball`, `log_wright_bessel_ball` (arguments as above, then `prec` from 53 to 4064 for Phi, to `MAX_PREC_OMEGA`, 999,992, for omega: what the engine's `lgamma` and Lambert W allow): balls of the engine that contain the value, with a radius of at most 2^-prec times the value (for omega: times the larger part's modulus).

Errors: `NotFinite` (NaN or infinity in the input; SciPy gives limits there), `Negative`, `Precision`, `Range` and `Limit` (sections 5 and 6), `Cancelled`. -0.0 counts as 0 for a, b, x.

## 2. omega in doubles (`omega.rs`)
Im z >= 0 may be assumed. Then:
- |Im z| < 2^-60: omega(x) from the real equation, and Im omega = y omega/(1 + omega) with a relative error of the order y^2.
- Im z < pi, Re z < -40: q = e^z, omega = q - q^2 + O(q^3), |q| < 2^-57.
- a part above 2^900 (and not the case before): omega = z - log z, off by about |log z/z|.
- else a trial value and Newton steps with the second order term, `w <- w + w s (1 + t/2)`, s = r/(1 + w), t = r/(1 + w)^2, where the residual r = z - w - log w is formed in double-double. For Re w < 0 its imaginary part is written (Im z - pi) - Im w + atan(Im w/|Re w|), with pi to three doubles, so that nothing is lost beside the cuts. The steps end when |t| < 10^-9. The next term of omega's Taylor series is r^3 omega'''/6 with omega''' = w (1 - 2w)/(1 + w)^5, so about |t|^3 |w (1 - 2w)(1 + w)|/6 is left. That is small only if |t| |w| is small too; for Re z > 0, Re z < -2 or Im z > 4 (so for every large w) plain Newton steps in doubles come first and stop at a relative step below 10^-9, after which r is of the size of the rounding errors of z.

Trial values: the series at the branch point, 1 + w = p - p^2/3 + p^3/36 + ..., p^2 = -2 (z + 1 - i pi) with Im p > 0 (put 1 + w = e into w + log w = z: e^2/2 + e^3/3 + e^4/4 + ... = p^2/2); e^z; z - log z; the real root of u + log(-u) = Re z beside the cut; (z + 1)/2 near 1. If the steps leave the upper half plane or don't settle, section 5 computes the value. That happens: at 0.4% of random points with |Re z| < 5 and |Im z| < 7. All points seen had -1 < Re z < 0 and 3.1 < |Im z| < 4.2; a call takes some milliseconds there (RESULTS.md).

Off the half lines the equation has only one solution (Corless and Jeffrey, Section 2.1), so a w that solves it is omega, whatever the trial value was.

## 3. Phi by Hankel's integral (`quad.rs`)
For b >= 1. `Phi = (1/(2 pi i)) int e^(s + x s^-a) s^-b ds` along a path around the negative axis (Paris, Consiglio, Mainardi, (1.2); Wright 1935). On the parabola s = s0 (1 + i u)^2, u real, with any s0 > 0 and P = x s0^-a,

    Phi = (s0/pi) e^f0 int G(u) du,   f0 = s0 + P - b log s0,                                       (1)
    G(u) = (1 + i u) exp( s0 ((1 + i u)^2 - 1) + P ((1 + i u)^(-2a) - 1) - 2 b log(1 + i u) ).       (2)

s0 is a double near the root of s = b + a x s^-a, the saddle, found by Newton's method in log(s - b). With L = 2 log(1 + i u) = l + i phi and rho = s0 - b - a P (tiny), the exponent in (2) is

    s0 (2 i u - u^2 - L) + P (e^(-a L) - 1 + a L) + rho L.                                           (3)

Each part of (3) is formed without cancellation (`exp_rest`, `sin_rest`, `atan_rest`), so G is a matter of doubles, and only f0 needs double-double. (P and s0 can be 10^20 while (3) is of moderate size at every node that counts, so a 1 taken from a number next to 1 would cost P 2^-53.) The same holds for the double-double contour of section 4, and for the exponent of (7), where c E - 1 is formed as c (E - 1) - (1 - c). G(-u) = conj G(u).

**The error of the trapezoidal rule.** G is analytic but for the cut u = i y, y >= 1. For w = u + i (1 - q), q > 0, u real: |1 + i w|^2 = q^2 + u^2 and

    |G(w)| <= (q^2 + u^2)^(1/2 - b) exp( s0 (q^2 - 1) - s0 u^2 + P (q^(-2a) - 1) ),                  (4)

as |(1 + i w)^(-2a)| = (q^2 + u^2)^-a <= q^(-2a). Since b >= 1, (q^2 + u^2)^(1/2 - b) <= q^(1 - 2b), so

    int |G| du <= sqrt(pi/s0) e^H(q),   H(q) = s0 (q^2 - 1) + P (q^(-2a) - 1) - (2b - 1) log q.      (5)

By Poisson's formula h sum_j G(jh) - int G = sum_(m != 0) int G(u) e^(-2 pi i m u/h) du. For m > 0 the path is moved down to Im w = 1 - q1, q1 > 1, for m < 0 up to 1 - q2, q2 < 1 (G falls like e^(-s0 u^2) in the strip). Hence for all q2 < 1 < q1

    |error| <= sqrt(pi/s0) ( e^H(q1)/(e^(2 pi (q1 - 1)/h) - 1) + e^H(q2)/(e^(2 pi (1 - q2)/h) - 1) ). (6)

This is Theorem 5.1 of Trefethen and Weideman with the two sides taken apart. The step h is chosen from (6); after the sum is formed the bound is computed again and compared with 2^-57 times the sum, and h is reduced if it is larger.

**What is left out.** (4) with q = 1 gives, for |u| >= U and with P (Re (1 + i u)^(-2a) - 1) <= P (c E - 1), E = (1 + U^2)^-a,

    int_U^oo |G| du <= (1 + U^2)^(1/2 - b) exp( -s0 U^2 + P (c E - 1) )/(2 s0 U),                    (7)

with c = 1, or, from U up to the u where a phi = 2 pi - a phi(U), with c = max(cos(a phi(U)), 0). |G|'s bound in (7) falls, so h times the sum left out is below it. The sum ends when both parts are below 2^-59 of sqrt(pi/(2K)), K = s0 + a^2 P, the size of the integral at a saddle.

**b < 1:** `Phi(a, b; x) = b Phi(a, b + 1; x) + a x Phi(a, a + b + 1; x)`, because (a k + b)/Gamma(a k + b + 1) = 1/Gamma(a k + b) and k x^k/k! = x x^(k-1)/(k-1)!. Both terms are >= 0. b + 1 and a + b + 1 are kept in double-double.

## 4. The series, and which method (`series.rs`, `phi.rs`)
log t_k = k log x - log k! - log Gamma(a k + b) is concave in k. The sum starts at the top, found from P upwards or downwards, and runs both ways. The quotients of neighbours fall with the distance from the top, so the tail after a term t with quotient q < 1 is below t q/(1 - q); the sum ends when that is below 2^-57 (for the logarithm 2^-100) of the largest term. All in double-double, a k + b too: a k is exact for a <= 2^900 (for a < 2^-900 it is formed with 2^200 a, as the product of doubles would lose its lower half there). Above 2^900 it is rounded to a double, without effect: only the terms k = 0 and k = 1 count there. log Gamma(z) by DLMF 5.11.1 at z >= 24, where the terms used leave a remainder below 2^-118 (5.11(ii)), and z (z + 1) ... below that.

The contour is used if a > 0, P > 0.004 and (a <= 5 or s0 >= 2 a^2): for larger a other saddles count too, and the series has few terms, about 12 sqrt(P) + 5 (P <= 2a). a = 0 is e^x/Gamma(b).

- `log Phi` = f0 + log(c). If its modulus is below 1 it needs more than doubles: for b >= 1, P > 100 and s0 <= 2^80 the same contour in double-double (`integral_dd`), with the bound (6) below 2^-98, and f0, P and rho from balls; else the series, as log t + log(1 + r). Each comes with an estimate of its error, and is taken only if that is below 2^-58 of the result. For the contour the estimate is 2^-98 (3 + |f0| + |log c| + M), M = sum_j (1 + u_j) e^(Re_j) (1 + S_j) / sum_j Re G(u_j) over the nodes u_j >= 0 (half the term at 0), Re_j the real part of (3) and S_j the sum of the moduli of its parts. It is no proved bound: it takes the double-double functions to be good to about 2^-98, which is measured (RESULTS.md). If not (log t and r cancel, or b next to 1 or 2), the balls of section 5.
- If the parts of f0 are so large that double-double doesn't give f0 to 2^-60, f0 comes from the engine's balls. The contour has rho in (3), so it doesn't matter there that s0 isn't the saddle itself.
- **0 and infinity.** For every s > 0: 1/Gamma(z) <= sqrt(z/(2 pi)) e^z z^-z (Stirling's lower bound of Gamma, DLMF 5.6.1) and e^z z^-z <= e^s s^-z; so with z_k = a k + b and Jensen's inequality for the root under the weights P^k/k! e^-P,

      Phi <= e^s s^-b sum_k sqrt(z_k/(2 pi)) P^k/k! <= sqrt((a P + b)/(2 pi)) e^(s + P) s^-b.          (8)

  So Phi is 0 as a double if f0 < -8192 (with 10^-10 of the parts of f0 added for rounding). Infinity is returned early if f0 > 8192 and the contour applies or P > 10^6; this rests on (9), not on a proof.
- **Laplace's estimate.** At the saddle s* itself (s* = b + a P, P = x s*^-a, K = s* + a^2 P)

      log Phi = s* + P - b log s* + (1/2) log(s*^2/(2 pi K)) + d.                                    (9)

  This is formed in balls, s* by Newton's method from s0 (`laplace` in `ball.rs`). The double s0 is not near enough: with rho = s0 - b - a P the first three terms are too large by about rho^2/(2K) there, and that has no bound as b grows. How large d is, is not proved. Its first term, from the expansion of the exponent in log(s/s*), is B/(8 K^2) - 5 A^2/(24 K^3) + A/(2 K^2) - 1/(2K) with A = s* - a^3 P, B = s* + a^4 P; that is of the order 1/min(P, s*), but what follows is not bounded here. In the test `second_term_of_far` (P from 10^3 to 10^11, seven a, five b) |d| was at most 0.19/min(P, s0). (9) without d is used
  - for log Phi if s0 > 2^80 or P > 2^24, and the logarithm is so large that 2/min(P, s0) would be 2^-59 of it (or beyond 2^60; 2^64 if s0 < 10^6);
  - for Phi if the contour applies and min(P, s0) > 2^55.

## 5. Balls (`ball.rs`)
- omega: e^z in balls, K(z) from an enclosure of (Im z - pi)/(2 pi) that lies between two integers, W_K by the pack `nu.sf-lambertw`, more bits until the radius is small enough. Every step is a ball operation and the radius is looked at in the end, so nothing here depends on how many bits are asked for. Above 4096 bits e^z is Lambert W's own exponential, because the engine's can't be stopped: `cancel` is then asked many times a second (at 999,992 bits a call takes about 90 s, and the longest time between two questions was 0.13 s). |Re z| <= 2^35 and |Im z| <= 2^61, else `Range`. (More bits also settle a ball e^z that meets a cut or -1/e, as z is on neither.)
- Phi: the series with the engine's `log`, `lgamma`, `exp`, and the geometric bound of section 4 added to the radius, its quotients computed as balls. A term below 2^-(144 10^9) of the first one is taken as 0 with a radius of that size (as a can be 10^300, its exponent may be beyond the engine's). There are about 2 sqrt(1.38 P (prec + 32)) terms, and no limit but that P is at most 2^62, so that the index of the largest term is a whole number of 64 bits: else `Limit`. How long it may take is `cancel`'s business. x = 0 and a = 0 are taken as e^x/Gamma(b). log Phi is the logarithm of that ball, with more bits if it is near 0. The working precision ends at 4096 bits (the engine's limit for `lgamma`): `Limit`. `Range` if Phi itself passes the engine's exponents (2^40), and from `log_wright_bessel_ball` where Phi = 0, as -infinity is no ball.

## 6. When the double functions give up
They return `Limit` (or `Range`) where no method's estimate of its error is small enough. The estimates are not proved, so this is no guarantee for the values that are returned.
- `wright_omega` and `wright_bessel` returned no error at any valid input tried.
- `log_wright_bessel` next to the zero of log Phi, for P above 6000: the double-double contour doesn't reach the relative accuracy there. At all points tried (RESULTS of the pack) it was

      |log Phi| < 2^-40 (8 + log s0),

  that is about 10^-11 for b = 10^3 and 3 10^-11 for b = 10^10. The balls have the value, with some 3000 terms for P = 7800 and more in proportion to sqrt(P), so this can take from a second to very long (test `next_to_zero_by_the_balls`). Beyond s0 = 2^80 there is no contour, and beyond P = 2^62 there are no balls: `Limit` is possible for |log Phi| <= 2^60/min(P, s0); no such point was met, as two neighbouring x are much further apart there. The test `log_phi_through_zero_for_large_b` goes there.
- For x from 2^62 to 2^64 with 0 < b < 10^-294 and a < 3 10^-13 the logarithms of the two integrals for b < 1 have leading doubles with steps of 1024 or 2048, which can tie. They are put in order by both parts of the double-double numbers; by the leading ones alone the smaller integral could be taken for the larger one, and nothing came out. The test `tiny_b_and_large_x` has such points.

Cost: omega one or two residuals (but see section 2 for the points where the balls give it; `wright_omega` has no `cancel`). Phi: 14 to 136 nodes a contour were counted (RESULTS.md), the median in each region 14 to 36; two contours for b < 1. A series: one or two log Gamma a term. The balls: about half a millisecond a term at 100 bits, nearly all in the engine's `lgamma`, and some 20 times that at 2000 bits, so a ball of 2000 bits and 20000 terms runs for minutes. A pass that ends too wide is repeated with twice the bits. `cancel` is asked every 64 nodes or terms (16 in double-double), and by the ball functions before every term.

## 7. The check (`check/`)
Its own 320-bit floating point on the engine's integers. omega: Newton's method from the claimed value to a root of w + log w = z; by the uniqueness quoted in section 2 the root is omega. Phi: the series, x^k/k! by multiplication, Gamma(z) from the incomplete gamma function with N = 200 (what is left out is below 2 N e^-N < 2^-279) and products; a k + b <= 6000, at most 5000 terms, else `Undecided`. For omega it is also `Undecided` at many points far to the left just above the cut, so it is no evidence there. Its rounding errors are not bounded by a proof; it compares at tolerances of at least 2^-200. The tolerance for Phi and log Phi is relative only: a correctly rounded Phi that is subnormal or 0 is `Wrong` to it if the rounding was larger than that. `Undecided` can take long: `check_phi(1e-300, 6000, 1e308, ..)` took 11 to 17 s on a busy machine.

`check/reference.py` is a second one, for b too large for that: with mpmath, Lambert W and Newton's method for omega; for Phi the series, or Hankel's integral over the parabola through the exact saddle, repeated with more digits and nodes until two values agree to 26 digits. It made the fixed numbers of `tests/fixed.rs` (through `check/make_fixed.py`), and `check/survey.py` and `check/zero.py` (aimed at the zero of log Phi) compare with it. `check/estimate.py` gives the M of section 4 at three points for a test. cargo doesn't run these programs.

## 8. Proved and measured
Proved, if the engine's balls and the pack `nu.sf-lambertw` are right:
- the balls contain the values and have the radii promised;
- (4) to (8): the errors of the rule, of the nodes and of the terms left out. (The bounds are evaluated in doubles, not with directed rounding.)

Only measured:
- the accuracy of all doubles, that is the rounding errors. Target: 4 eps relative for Phi and log Phi and for omega (|error|/|omega|). RESULTS.md has the largest errors found, all below that. Where the value itself is below 2^-1022 (Phi, log Phi or a part of omega) the target is the larger of 4 eps and one unit of 2^-1074 (just below 2^-1022 a unit is only 1 to 2 eps, and errors of 1.43 units were seen);
- the estimates of error by which a method for log Phi is chosen;
- (9), the double-double functions, that Newton's method for omega settles.

The doubles use the platform's exp, log, sin, cos, tan, atan, so their last bits can differ between platforms. On wasm32 a reviewer ran round 1 (16,947 calls: the same errors, values within 2 eps of the native ones); this round was not run there.

## 9. Differences from the entry and from SciPy
- One contour in place of the regions of series, asymptotic expansion and quadrature; (9) is the only asymptotic formula.
- omega in doubles solves w + log w = z itself; only the ball version goes through Lambert W.
- log Phi is meant to keep its relative accuracy where it is near 0 (measured, see section 8; slow very near 0, section 6).
- Infinite arguments are an error here; SciPy returns limits or NaN.
