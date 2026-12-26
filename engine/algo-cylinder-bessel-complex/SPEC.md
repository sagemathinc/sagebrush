# spf.bessel-complex: J, Y, I, K, H1, H2 of real order and complex argument

## The calls it serves
| system | calls | here |
|---|---|---|
| SciPy `scipy.special`, complex z | `jv yv iv kv hankel1 hankel2`, `jve yve ive kve hankel1e hankel2e` | `scipy::*`, the same names and argument order |
| MATLAB, complex Z | `besselj bessely besseli besselk (nu, Z, scale)`, `besselh(nu, K, Z, scale)` | `matlab::*`; `besselh` gives None for a kind other than 1, 2 |

The functions under these, `j y i k h1 h2` and the same with `_scaled`, take (nu, z) and return a `Value`: the complex number and a `Status`: `Ok`; `Overflow` (a part is +-infinity, its true value being finite); `Underflow` (no part overflows, and a part that is not 0 is returned as 0 or subnormal: it is that small, or it was lost beside the other part: J_0(1e-101 (1 + i)) is (1, 0) with `Underflow`, the true imaginary part being -5e-203); `Pole` (z = 0); `Infinite`, `Nan`, `NoPrecision` (NaN + NaN i). Arrays are the caller's.

**Where it is called**: `engine/algos-cylinder/src/bessel_complex.rs` binds it for `lib/_packs/cylinder_bessel_complex.py`, which `scipy.special` uses for complex z and for the Hankel functions of every z, and MATLAB for complex Z and for every `besseli`, `besselk` and `besselh`. For real x the pack `spf.bessel-int` is the better one for J, Y, I and K (faster, 0.54 ulp).

## Definitions
DLMF 10.2.2-6, 10.25.2, 10.27.4 for every real order nu, on the principal branches, -pi < arg z <= pi. On the cut z < 0 the value is that for arg z = pi, **whatever the sign of a zero imaginary part** (SciPy does the same). For nu < 0: J_-n = (-1)^n J_n, K_-nu = K_nu, and so on (10.4, 10.27).
The factor of the scaled forms: e^(-|Im z|) for J, Y; e^(-|Re z|) for I; e^z for K; e^(-iz) for H1; e^(iz) for H2.

**Input range**: |nu| <= 2^44, any finite z (up to 1.8e308 and down to 5e-324 in each part). `NoPrecision` for |nu| > 2^44, `Infinite` if nu or z is infinite (SciPy: NaN too), `Nan` for a NaN.
**z = 0**: each part is its limit for z -> 0 along the positive real axis: J_0 = 1, J_nu = 0, J_nu = +-inf for nu < 0 not an integer; Y = -inf (nu >= 0); K = +inf; H1 = J + iY part by part. SciPy gives NaN at many of these points (`jv(-0.3, 0j)`, `kv(0, 0j)`, `hankel1(0, 0j)`).
**A part that overflows** is an infinity by itself, the other part stays. SciPy returns NaN + NaN i for the whole value in several of these cases (`yv(0, 1+800j)`, `hankel2(0, 1+800j)`), and for I and K already at |z| = 3e9, where this pack has values.
**Exact zeros**: where the function is real or imaginary by its definition (J, Y, I, K on the positive real axis, J_n and I_n of integer order on both axes), the other part is exactly 0.

## Claimed
eps = 2^-52; an ulp is the distance of doubles at the true part (2^-1074 below 2^-1022).

**Each part has an error of at most 0.5 ulp + 2^-57 S for |nu| <= 2^40, and 0.5 ulp + 2^-55 S from there to 2^44** (there nu times a logarithm good to 2^-100 is in the exponent). S is the size of what is computed. In it w = the smaller of |H1_nu(z)|, |H2_nu(z)| for |z| > |nu|, else 0: next to the real axis the size of the oscillation; and v = |K_nu(z)|, or |K_nu(-z)| if Re z < 0, for |z| > |nu|, else 0: the same next to the imaginary axis, for I.

| function | S |
|---|---|
| J, nu >= 0 or an integer | \|J\| + w |
| J, nu < 0 not an integer | \|J_nu\| + \|J_\|nu\|\| + w |
| Y | \|Y_nu\| + \|J_\|nu\|\| + w |
| H1 | \|H1\| for Im z >= 0, \|H1\| + \|H2\| below |
| H2 | \|H2\| for Im z < 0 and for z > 0, \|H1\| + \|H2\| otherwise |
| I, nu >= 0 or an integer | \|I\| + v |
| I, nu < 0 not an integer | \|I_nu\| + \|I_\|nu\|\| + v |
| K | \|K\| for Re z >= 0, \|K(z)\| + \|K(-z)\| for Re z < 0 |

(times the factor for the scaled forms). **For small |z| > |nu| this S is larger than it need be**: w and v are meant for large |z|, but |z| > |nu| alone switches them on. For I_0(4.3e-203 i) = 1, v = |K_0| = 466, so S = 467 and the claim allows some 15 eps. The values are better than that: at 6000 random points with 0 <= nu <= |z| < 1, half of them down to 1e-200, J and I were within 0.50 eps of |f| (RESULTS.md).

What follows from the claim:
- The relative error |computed - true|/|true| is below 0.75 eps wherever S <= 4 |true|, |nu| <= 2^40 and the parts are normal doubles (1.3 eps up to 2^44). The entry's target is 4 eps.
- **Around the zeros of a function S <= 4 |true| does not hold, and there is no bound of the relative error**: the error is an absolute one, 2^-57 S. That is so for every order. For example Y_-(n + 1/2) = +-J_(n + 1/2) and J_nu next to a negative integer nu vanish together with J_|nu|, but not with w: `y(-25.5, 48.04094246923271)` = -1.8419e-16 has three right digits; its S is 0.125.
- **A part far smaller than the other** has that absolute error too: below 2^-57 S it can have no right digit, and a wrong sign (then also a wrong sign of an infinity), or be returned as 0.

**This bound is measured, not proved**: RESULTS.md has the counts and the worst points. For orders above 2500 fewer points were compared, and with an expansion instead of an enclosure as the reference. Proved in the papers named in `src/dd.rs`: the errors of the double-double operations.
- No panic on any input; no `unsafe`; no call into the platform's libm (the elementary functions are own).
- The bits are the same on every machine, with one exception: a build with FMA instructions can differ in the last bit of a part near the lower end of the doubles, as products below about 2^-970 are not split exactly (`src/dd.rs`). Example: the imaginary part of `j(5.347123084e-315, 1.3086802819600499e-231 - 4.706685124162234e-178i)` is one subnormal unit off without FMA, and right with it. Both are within the claim.
- Loops are bounded: at most about 200 steps in any of them, so no cancel check is called. A call takes about 4 to 17 microseconds on average, depending on the region; the slowest single places take 20 to 30 (y(-16.03, z), |z| = 7.28), measured on loaded machines.

## Method
Amos's plan (his report, PROVENANCE.md): the functions in one closed quadrant or half-plane, with the power series, Miller's backward recurrence, forward recurrence for the dominant function, and uniform asymptotic expansions for large order; everything else by analytic continuation. What differs: double-double arithmetic for everything that can cancel or is multiplied by a large number; J is never found from a Wronskian (the series or an expansion gives it directly in each region); constant cost in nu and |z|.

**One quadrant.** With a = |nu| and V = X + iY, X, Y >= 0, two functions are computed: J_a(V) and H1_a(V). With u = -iV (Re u >= 0): J_a(V) = i^a I_a(u), H1_a(V) = (2/(pi i)) i^-a K_a(u) (DLMF 10.27.6, 10.27.8). Values are kept as m i^(t a) with an integer t, so that powers of i that cancel do so exactly. The other functions and quadrants are sums of at most two terms r i^(m a + n) J_a(V), r i^(m a + n) H1_a(V) or their conjugates (Derivations 5), rounded once at the end. Exponents are integers apart from the mantissas; all factors e^(..), those of the scaled forms too, go into one exponent.

| region (R = \|V\|) | J_a | H1_a |
|---|---|---|
| a < 25, R < 25 + a^2/125 | ascending series 10.2.2; it loses at most e^(R - Y) | by K of the orders mu, mu + 1 (mu = a - round(a)) and upward recurrence 10.29.1, at most 25 steps, stable as K is dominant for Re u >= 0. The pair: for R + Y < 14 the ascending series of the orders +-mu combined (Derivation 1, loses e^(R + Y)); else for R < 25 Miller's backward recurrence with a normalising sum (Derivation 2); else Hankel's expansion |
| a < 25, R beyond | Hankel's expansions 10.17.5-6, J = (H1 + H2)/2 | the same |
| a >= 25, max(X, Y) >= 4a | Debye's expansion with V itself split off the exponent (Derivation 3), so that X is reduced modulo pi/2 exactly | the same |
| a >= 25, 2 a \|theta\| >= 78 | Debye's expansion 10.41.3-4; plus half of H1 beyond the Stokes line (Derivation 4) | Debye |
| a >= 25, else (around V = a) | Olver's expansion 10.20.4 | 10.20.6 |

theta = tau - atanh(tau), tau = sqrt(1 - (V/a)^2) (Im tau <= 0); 2 a |theta| is the distance of the exponents of the two saddles that meet at V = a.
Where to switch: E means an estimate, confirmed by the measurements. 78 and 25: the late terms of Debye's sums behave like (k - 1)!/(2 pi F^k) with F the distance to the nearest other saddle, F >= 78; below 2^-68 at k = 20, the last one used (E). With 2 a |theta| < 78 the next saddle is at least 2 pi a - 78 >= 79 away: Olver's sums, A_k to k = 9, B_k to k = 9, leave the same (E). 25 + a^2/125: Hankel's least term is e^(-2R + a^2/2R) of the value (E), below 2^-68. **Next to the imaginary axis of V more is left out of J**: the axis is the Stokes line, where half of H1 is switched on at once (Derivation 4 has the same for Debye), and this jump is |K_a(R)|/(pi I_a(R)) of J. At R = 25 + a^2/125 that is 2^-72 for a = 0, 2^-68.9 for a = 10, 2^-61.7 for a = 20 and 2^-57.97 for a -> 25 (values from mpmath). It is the largest error known, and leaves a factor of 2 below the claimed 2^-57 S.

## Derivations
**1. K of the orders mu, mu + 1 by the ascending series.** It is Derivation 1 of the pack `spf.bessel-int`, with complex x = u. With q = u^2/4, s = pi/(2 sin pi mu) and u_k, v_k the terms of I_-mu, I_mu (10.25.2), the two sequences d_k = s (u_k - v_k), l_k = s mu u_k stay finite at mu = 0 and satisfy, with r = q/(k (k - mu)(k + mu)),

    d_k = ((k - mu) d_(k-1) + 2 l_(k-1)) r,   l_k = (k + mu) r l_(k-1),
    K_mu = sum d_k,   u K_(mu+1) = 2 sum (l_k - k d_k).

They are algebraic identities between terms analytic in u, so they hold for complex u. Start: L = ln(2/u), t = mu L, 1/Gamma(1 -+ mu) = G2 +- mu G1: d_0 = Gamma(1 + mu) Gamma(1 - mu)(L G2 sinh(t)/t + G1 cosh t), l_0 = Gamma(1 + mu) e^t/2.

**2. Miller's recurrence for K** is Derivation 2 there. U_n = U(mu + 1/2 + n, 2 mu + 1, 2u), c_n = (n + 1/2)^2 - mu^2, r_n = U_n/U_(n-1) = 1/(2(n + u) - c_n r_(n+1)); sum_n c_0 .. c_(n-1)/n! U_n = (2u)^-(mu + 1/2), nested as S_(n-1) = 1 + (c_(n-1)/n) r_n S_n; K_mu e^u = sqrt(pi/(2u))/S_0, K_(mu+1)/K_mu = 1 + (mu + 1/2 - c_0 r_1)/u. The proof there is for u > 0; both sides are analytic in Re u > 0, and the values on the boundary are limits. For complex u the terms are not positive any more: |term_n| is about exp(Re u - 2 sqrt(2n) Re sqrt(u)) of the sum (E), and (Re sqrt(2u))^2 = |u| + Re u, which gives the start n = (Re u + 52)^2/(4 (|u| + Re u)), at most 64 here.

**3. Debye's expansion for |V| >= 4a.** s = a/V, r = sqrt(1 - s^2). In 10.41.4 at u = a (-i/s): tau = -i r/s, p = 1/tau = i s/r, and -a theta = a (atanh(tau) - tau) with -a tau = i r V. As V r = V - a s/(1 + r) and atanh(tau) = i (asin(s) - pi/2) (from atanh(tau) = ln((1 + tau) a/V), (1 + tau) s = s - i r = -i (r + i s), and asin s = -i ln(r + i s)),

    -a theta = i V - i a pi/2 + i a (asin s - s/(1 + r)),
    H1_a(V) ~ sqrt(2/(pi V r)) exp(i (V - a pi/2 - pi/4 + a (asin s - s/(1 + r)))) sum (-1)^k U_k(p)/a^k,   p/a = i/(V r).

The bracket is about s/2, so no large numbers cancel, and the scaled forms only change the multiple of V.

**4. The second term of J.** By 10.34.2, for Im u < 0: I_a(u) = (e^(-a pi i) K_a(u) - K_a(u e^(pi i)))/(pi i); Debye's expansion of K_a(u e^(pi i)) (valid there, 10.41(iv)) is the usual one of I, e^(a eta)(..), and the other term is H1_a(V)/2 in the form J = H1/2 + (H2/2). It is recessive on the Stokes line that leaves V = a, where theta is real and positive, i.e. Im theta = 0 (|V| > a), and at most e^-78 = 1.4e-34 of the sum there (2 a |theta| >= 78). It is added where Im theta < 0. That never happens for |V| < a, where it would be the large one: with Z = V/a, d theta/d Z = tau/Z, so on the arc Z = e^(i phi) d(Im theta)/d phi = Re tau > 0 from theta = 0 on; Im theta is 0 on (0, 1), pi/2 on the imaginary axis and tends to phi at 0; it is harmonic inside, so positive.

**5. The other functions and quadrants**, a = |nu|, all from DLMF 10.4.6-7, 10.11.1-9, 10.27.2-8, 10.34.1-2 with the formulas multiplied out so that nothing cancels but at zeros:
- Upper half-plane, nu = a: J, H1; H2 = 2J - H1; Y = i (J - H1). nu = -a: H1_-a = i^(2a) H1_a, H2_-a = i^(-2a) H2_a, J_-a = i^(-2a) J_a + i sin(pi a) H1_a, Y_-a = i (J_-a - H1_-a) = i^(-2a + 1) J_a - i cos(pi a) H1_a.
- Second quadrant: z = e^(pi i) conj(V): J_a(z) = i^(2a) conj J_a(V), H1_a(z) = -i^(-2a) conj H1_a(V). Lower half-plane: conjugates, H1 and H2 exchanged.
- I, K for Im z <= 0 (above: conjugates), V = iz or its conjugate. Re z >= 0: I_a = i^-a J_a(V), K_a = (pi/2) i^(a+1) H1_a(V). Re z < 0: I_a = i^-a conj J_a(V), K_a = (pi/2) i^(a+1) conj(2 J_a - H1_a)(V). I_-a = I_a + (2/pi) sin(pi a) K_a; for Re z < 0, as 1 + 2i sin(pi a) i^(2a) = i^(4a), it is i^(3a) conj J_a(V) - i^(a+1) sin(pi a) conj H1_a(V).

**6. Elementary functions**: `src/elem.rs` is that of `spf.bessel-int` (its SPEC.md, Derivations 3, 4, 7). Complex: sqrt from (|w| + |Re w|)/2, no cancellation; ln from |w|^2 and atan, an absolute error, which is what an exponent needs; cube root by one Newton step from a value good to 2^-74; Airy's Ai, Ai' by Taylor's series at the nearest Gaussian integer (|r| <= 0.71, 38 terms), whose values are in a table; the arguments e^(2 pi i/3) w for H1 use the same table.

## Cost
Constant cost in nu and z: slower than SciPy by a factor of 3 to about 20.

## check/
A crate that shares no code, table or arithmetic with the pack. `enclose(nu, z)` gives all six functions as balls (`engine/ball`: rigorous rounding): the ascending series, 10.2.2, 10.25.2, 10.8.1, 10.31.1, with a bound of the tail, precision raised until the error is below 2^-90; for large |z| Hankel's expansion with the error bounds 10.17.14-15, 10.40.11-12. It uses other continuation formulas than the pack (10.11.3-4).

Range: |nu| <= 4000, |z| <= 1.1e6, **but for a gap**: for |nu| > 1300 and 0.75 |nu| < |z| < 1.45 |nu| there is often no answer (None), as Hankel's bound is too weak there and the series need more than the 4096 bits that `lgamma` of `engine/ball` has. That no point outside the gap is without an answer is tested at random points (RESULTS.md), not proved. An answer takes milliseconds for small orders and up to some 10 s for orders in the thousands.

`check(..)` accepts a value whose parts are each within `ulps` ulp or 2^-bits S of the true one. This is asked of the whole enclosure of the part. An infinity stands for all numbers that round to it, |x| >= 2^1024 - 2^970: it is accepted if such a number is within that distance. So beside a part of 1e373 a part far below 2^-57 S may be 0 or an infinity of either sign, as the claim says. Where a part is 0 by the formulas (J, Y, I, K on the real axis, J_n, I_n, and H1_n or H2_n on the imaginary axis: `exact` in its source) only 0 is accepted; this is more than the pack claims for Y, K, J, I of half-integer order on the cut and for H1_n, H2_n. `check` does not see the status; `status` tells what that should be. `wronskian` works at any size. Its tests: the pack's values pass, next to zeros too, their statuses are right, beside overflows and at the edge of the doubles too, and more than 1200 broken ones (a part off by 2^-45 S, wrong sign, conjugate, parts exchanged, other order, other argument, other scale, 0, NaN, infinity) are refused.

## Not done
- Complex orders, derivatives, zeros, Airy functions of complex argument as a public call.
- An interface that keeps what depends on nu for many z.
- Correct rounding; small parts to full relative accuracy.
- Orders beyond 2^44.
- A proof of the error bound.
