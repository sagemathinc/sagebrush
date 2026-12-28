# spf.airy: Airy functions Ai, Bi, Ai', Bi' for real and complex arguments, scaled forms, real zeros, integrals, with error bounds

**Left out:** the complex zeros of Bi and Bi'; integrals to a complex point; arrays; single precision; Scorer's functions Gi and Hi as functions of their own (used inside only). Slower than SciPy (RESULTS.md): this is the accurate version, not a fast one.

**Stands alone.** The entry names spf.bessel-complex as a dependency. Nothing of it is used or needed: the methods below are the power series, the asymptotic expansions of DLMF 9.7 and one integral. That Airy functions are Bessel functions of order 1/3 is only used by RESULTS.md, as a comparison with black boxes (SciPy's `kv`, `iv`, `jv`).

## User calls served
| call | here |
|---|---|
| SciPy `airy(z)`, `airye(z)`, real or complex; `ai_zeros(nt)`, `bi_zeros(nt)`; `itairy(x)` | `users::scipy` (the zeros take a `stop` as well) |
| MATLAB `airy(k, z)`, `airy(k, z, 1)` | `users::matlab::airy` |
| the same with a bound for every part and a status | `airy_real`, `airy`, `zero`, `zeros`, `integrals` |

## Definitions
z = x + iy, zeta = (2/3) z sqrt(z) with the principal square root; on the negative axis the sign of the zero y chooses the side, so zeta(x + 0i) = -(2/3)|x|^(3/2) i.
- Ai, Bi: the solutions of w'' = z w of DLMF 9.2, entire functions.
- `Scale::Exp`: e^zeta Ai, e^zeta Ai', e^(-|Re zeta|) Bi, e^(-|Re zeta|) Bi': the scaling of SciPy's `airye` and MATLAB's `airy(k, z, 1)`. For real x < 0 the first two aren't real: `airy_real` gives NaN with `Undefined`, `airy` the complex value.
- `integrals(x)`: int_0^x Ai(t) dt, int_0^x Bi(t) dt, int_0^x Ai(-t) dt, int_0^x Bi(-t) dt, for either sign of x.
- `zero(of, k)`: the k-th real zero a_k, a'_k, b_k or b'_k (all negative, k = 1, 2, ..., counted from 0 to the left, as in DLMF 9.9), and Ai'(a_k), Ai(a'_k), Bi'(b_k), Bi(b'_k). k <= 2^39. `zeros(of, n, stop)`: the first n; `stop()` is asked before each one and ends the call with `Error::Stopped`.

## What is claimed
The error is relative to **each real or imaginary part by itself**, not to the modulus: next to a zero on the negative axis, next to a complex zero of Bi, on the Stokes and anti-Stokes lines, next to the real axis. This is possible because a double is an exact number: if the first calculation leaves too few digits, more bits are taken. It is stronger than the entry asks (4 eps relative, absolute near zeros).

For every finite argument:
1. |value - exact| <= err, the bound that is returned with it.
2. With `Status::Ok` the error is at most 0.502 ulp of that part (ulp: the distance of doubles there; 2^-1074 for a subnormal part). The returned bound err is at most 0.502 ulp too, but as a double it is a multiple of 2^-1074, and for a part below 2^-968 or so it is rounded up to one. This shows only for tiny parts: **for a part below 2^-1021 = 4.45e-308 in modulus, normal or subnormal, err is 2^-1074, a whole ulp.**
3. A part beyond the largest double is the infinity of its sign, err = inf, `Overflow`. A part too small for a double is a zero of its sign, or a subnormal number.
4. err is 0 only where the value is exact: Im = 0 on the real axis, the integrals at 0, and limits at infinity.
5. The values at conj(z) are the conjugates of those at z, bit for bit.
6. `Uncertain` would say that claim 2 failed at 6000 bits, or that a zero could not be proved. No such argument is known, and none came up in RESULTS.md; nothing here proves that there is none. `users` returns NaN for such a part.

This holds for huge arguments too. For |z| near 10^300 all digits of the phase Im zeta (about 10^450) would be lost in doubles; here they are calculated (up to about 0.1 s a call). No value is refused for the size of z.

**Proved** (by hand, not by machine): the bound err is computed at run time by operations that enclose the exact result, plus the truncation bounds below. This rests on the double-double theorems named in PROVENANCE.md, IEEE doubles rounded to nearest, the engine's ball arithmetic, the remainder bounds of DLMF 9.7(iii)-(iv) as printed there, and three `exp`, `cos` or `powi` calls of the standard library, used only for sizes with a margin of a factor. **Measured** (RESULTS.md): agreement with series summed by another program, with mpmath and with check/. The number 0.502 is no estimate: a part is accepted only once its radius is below 2^-62 of it (0.5 ulp for the last rounding and at most 2^-9 ulp of radius).

## Special arguments
| argument | result of `airy_real`, `airy`, `integrals` |
|---|---|
| NaN in x or y | NaN, `Undefined` (both parts) |
| +inf | Ai = 0, Ai' = -0, Bi = Bi' = inf; scaled 0, -inf, 0, inf |
| -inf | Ai = Bi = 0 (their limit, reached from both sides); Ai', Bi' NaN (no limit); scaled Ai, Ai' NaN (for the scaled Ai' there is no limit; the scaled complex Ai tends to 0, but `airy` gives NaN for both all the same) |
| y infinite, or x infinite with y != 0 | NaN, `Undefined` |
| y = +-0 | the real values; the zero has the sign of the limit from that side: that of y f'(x), and for Ai' and Bi' at x = 0 that of -y f'(0); this holds where f'(x) itself is too small for a double, and at x = +inf. At x = -inf, where there is no limit, it only follows y |
| integrals at +inf | 1/3, inf, 2/3, 0 (DLMF 9.10.11-12); at -inf by int_0^(-x) f(t) dt = -int_0^x f(-t) dt |
| integrals at +-0 | the argument itself |
| k = 0, k > 2^39 (the largest index for which the proof of the index was tried) | `Error::Range` |
| `stop` says true during a list of zeros | `Error::Stopped` |
| no memory for a list of zeros | `Error::Memory` |

## Where SciPy 1.18.1 differs
Found by scripts/special.py, scripts/sweep.py and scripts/bulk.py, SciPy run as a black box. These are the kinds seen; others may exist.
- **Infinite arguments:** SciPy has NaN for all of `airy` and `airye`; `itairy(inf)` = 1/3, nan, nan, nan. `users::scipy` does the same; `airy` and the others above give the limits.
- **Large x > 0:** SciPy's real `airy` has Ai = Ai' = 0 from x = 103.0969 on and NaN for Bi, Bi' from x = 103.2828 on (seen on a grid of step 1e-5 from 102 to 120). For x + iy with a tiny y its Ai is 0 even earlier: from 101.11 on for y = 1e-10. Here Ai(103.5) = 1.2e-306, Bi(103.5) = 1.3e304, and beyond the largest double Bi = inf.
- **|z| near 2^20 and beyond:** NaN in SciPy for `airy` and `airye`, from |z| = 1048575.9996745 on (found by bisection) along the directions tried (both real ones, 57 degrees; `airye` also 90 and 115 degrees). Here the values.
- **Complex z where Bi overflows** (-200 + 200i): all NaN in SciPy; here infinities with their signs, and the parts that are doubles.
- **Digits:** on the negative axis SciPy's error grows with |x| (RESULTS.md). Imaginary parts beside the axis: Im Ai(-6 + 1e-20 i) = -1.5e-15 in SciPy, 3.46e-21 here.
- **Signs of zeros and tiny parts on the axis:** SciPy's zeros don't follow the side (Im Ai(-1 +- 0i) = +0 both times), and Im Ai(-60000 + 0i) = 0 while Im Ai'(-60000 + 0i) = 2.4e-15 there; here all are zeros with the sign of the limit.
- **itairy** has about 7 digits at x = 1 (0.2363173285 for 0.2363173419). Its first value gets worse with x > 0 up to 9.25: on a grid of step 0.005 the relative error first passes 1e-6 at 2.6 and 0.1 at 7.575, and is 14 at 9.105; itairy(9.25)[0] = -2.29, true 0.33333333. Beyond 9.25 it is good again (1.4e-16 at worst on a grid from 12 to 30). `users::scipy::itairy` gives the right values, not SciPy's.
- **ai_zeros, bi_zeros:** about 11 to 12 good digits there for the first few zeros (RESULTS.md). `nt = 0` is an error in both. nt is an integer here; SciPy also takes 2.0.

MATLAB (from its documentation; not run): `airy(k, z)` and `airy(k, z, 1)` have the same definitions as SciPy's. What it does at infinite z isn't documented; `users::matlab` gives the limits above.

## Method
Values are pairs (double-double midpoint, radius), times a power of two where the size may leave the doubles (src/db.rs). Only y >= 0 is calculated.

**Reduction to one function.** For |arg w| < pi let Ai(w) = e^(-zeta(w)) G(sigma), Ai'(w) = e^(-zeta(w)) G1(sigma), sigma = sqrt w. Write A- = Ai(z e^(-2 pi i/3)), A+ = Ai(z e^(2 pi i/3)). For 0 <= arg z <= pi: zeta(z e^(-2 pi i/3)) = -zeta(z), and for arg z >= 2 pi/3 zeta(z e^(2 pi i/3)) = zeta(z) (the arguments 3/2 (arg z - 2 pi/3) and 3/2 (arg z - 4 pi/3)). So one phase zeta serves all. DLMF 9.2.10 and 9.2.14:
Ai(z) = e^(pi i/3) A- + e^(-pi i/3) A+, Bi(z) = e^(-pi i/6) A- + e^(pi i/6) A+; without A+: Bi(z) = i Ai(z) + 2 e^(-pi i/6) A-.
The last is used while arg z <= 2 pi/3 (Ai(z) directly), the first two beyond. Then every argument of G lies in |arg| <= 2 pi/3 and nothing of size e^|zeta| cancels: next to a zero the two terms cancel, as they must, and the radius shows it. Recessive Ai is e^(-zeta) times a number near 1; no step integrates the differential equation in the unstable direction.

| region (y >= 0) | Ai, Ai' | Bi, Bi' |
|---|---|---|
| 0 < y max(1, sqrt abs(x)) <= 2^-8 | Taylor in y from the real values; for x >= 12 the expansion | Taylor in y |
| abs(z) < 5.5 | Maclaurin | Maclaurin |
| 5.5 to 12, arg z <= 75 deg | trapezoidal rule | up to 45 deg Maclaurin, then the rule for A- |
| 5.5 to 12, 75 to 165 deg | Maclaurin | Maclaurin |
| 5.5 to 12, above 165 deg, and x < 0 real | trapezoidal rule for A-, A+ | the same |
| abs(z) >= 12 | expansions | expansions |

Both methods with a limited region also refuse any sigma outside it ("nothing known", which leads to the ball path). The angles and radii are compared in doubles; near each switch both methods are inside their proofs, so rounding there doesn't matter. A method never hands on to another one whose error isn't in the bound: if any part isn't known to 2^-62 after that, the ball path calculates all of them.

**Maclaurin series** (DLMF 9.4.1-9.4.4). f = sum f_k z^(3k), g = z sum g_k z^(3k), f_k = prod 1/((3j-1)(3j)), g_k = prod 1/((3j)(3j+1)), by Horner's rule in w = z^3/1024 (so that no coefficient is near the smallest double). The coefficients of f, f'/z^2, g/z, g' and of the integrals are all at most prod_(j<=k) 1/((3j)(3j-2)). (For f'/z^2: f_k/(3k+2); for g': (3k+1) g_k = prod 1/((3j)(3j-2)), the largest.) The terms of that series with r = |z|^3 have quotients r/((3k)(3k-2)), which fall; the sum stops at n terms when the quotient is below 1/2 and the term t below 1e-37 (1e-26 for int Bi beyond 12, which is above 9e10), and leaves out at most 2t. Lost by cancellation: e^(|zeta| + Re zeta) at most for Ai, so at most 25 bits up to 5.5, and in the sectors of the table up to 12 at most 0.62 * 27.8 * 1.443 = 25 bits, of about 100.

**The trapezoidal rule.** With (old variable) = i sigma + (new variable t) in Ai(w) = (1/2 pi) int e^(i(t^3/3 + w t)) dt (DLMF 9.5.4, turned): G(sigma) = (1/2 pi) int_R e^(-sigma t^2 + i t^3/3) dt, G1 = -(1/2 pi) int_R (sigma - i t) e^(-sigma t^2 + i t^3/3) dt, for Re sigma > 0. Hence with t_k = k h, h = 1/8, by symmetry
G = (h/pi) (1/2 + sum_(k>=1) cos(t_k^3/3) e^(-sigma t_k^2)), G1 = -(sigma G + (h/pi) sum t_k sin(t_k^3/3) e^(-sigma t_k^2)).
*Discretisation.* By Poisson's formula the error is the sum over m != 0 of the integrals with the factor e^(2 pi i m t/h). Move the contour to Im t = a for m > 0 and to -b for m < 0, 0 < b < Re sigma. With sigma = p + iq the modulus of the integrand on Im t = a is e^(-(p+a) t^2 + 2aqt + p a^2 + a^3/3 - 2 pi m a/h), so its integral is at most sqrt(pi/(p+a)) exp(p a^2 + a^3/3 + a^2 q^2/(p+a) - 2 pi m a/h); for -b replace a by -b. The factor sigma - it of G1 adds at most |sigma| + a + a|q|/(p+a) + 1/sqrt(pi (p+a)). The exponent is linear plus a "square over linear" function of (p, q), so convex, and its largest value over the region (|arg w| <= 75.1 deg, 5.49 <= |w| <= 12.01) is at a corner of any polygon around it. scripts/trap_bound.py evaluates it at the corners of one with a = 4.42, b = 1.47: 6.2e-26 in all; 7e-26 is used.
*Cut-off.* After the node t the rest is below 4 (1 + t) e^(-p t^2), by a geometric series; the sum stops when that is below 1e-25, or at t = 5.625, and it is added.

**The expansions** (DLMF 9.7.5, 9.7.6): G = (1/(2 sqrt(pi) sqrt(sigma))) (sum_(k<n) (-1)^k u_k/zeta^k + R), G1 = -(sqrt(sigma)/(2 sqrt pi)) (sum (-1)^k v_k/zeta^k + S). By DLMF 9.7.17 |R| and |S| are at most the first term left out times chi(n + 1/6) + 1 for |arg w| <= 2 pi/3. chi(x) <= sqrt(pi (x/2 + 1)) by Gautschi's inequality (DLMF 5.6.4). At arg z = 2 pi/3 rounding may send an argument past 2 pi/3 by some 1e-16: then sqrt(2 pi (n + 1)) * 1.02 is added, which is the first term of the third line of 9.7.17 for |arg w| <= 2 pi/3 + 1e-6. It is always added, and 1.4 >= |v_n|/u_n covers S. n is taken where the bound falls below 1e-30, or at the smallest term. At |z| = 12 that is about 2^-78.
*Small imaginary parts.* For w = x + iy next to the positive axis R is analytic, real on the axis and bounded by K |zeta|^(-n). Cauchy's formula on discs of radius x/(3n) gives |R'| <= 3n/x (1 - 1/(3n))^(-3n/2) K |zeta(x)|^(-n), so |Im R| <= 5.6 n (y/x) times the bound at z, if 10 n y/x < 1; 10 n y/x is used, and at most 1. This keeps Im Ai to its own last digit however small y is.

**Next to the axis.** For y mu <= 2^-8, mu = max(1, sqrt|x|): f(x + iy) = sum a_n (iy)^n, a_0 = f(x), a_1 = f'(x), (n+2)(n+1) a_(n+2) = x a_n + a_(n-1), to n = 11. With B = max(|f|, |f'|/mu), |a_n| <= c_n mu^n B, where c_0 = c_1 = 1, c_2 = 1/2, (n+2)(n+1) c_(n+2) = c_n + c_(n-1) (since mu >= 1 and |x| <= mu^2); c_11 < 1.2e-5 and they fall from there. So with t = y mu the real part leaves out at most 1.4e-5 B t^12, the imaginary part t^13; for f' 13 mu t^12 and 13 mu t^11 times that. For the scaled Bi beyond 12, Re zeta(z) = zeta(x) - (y^2/(4 sqrt x)) (1 - h^2/16 + e), h = y/x, 0 <= e <= h^4, from the binomial series of (1 + ih)^(3/2).

**Phases.** e^(i t) is reduced by a multiple of pi/2 in double-double while |t| < 2^42; the error of t itself, about t 2^-103, is in the radius. The remainder is below pi/4 + 0.0016 and a remainder above 0.79 is refused. Above, or where the phase leaves less than 62 good bits, the ball path takes over with as many more bits as the phase has.

**Rounding.** src/db.rs is that of the pack nu.sf-faddeeva, shortened: relative errors of 4 u^2 for sums and square roots, 8 u^2 for products, 12 u^2 for quotients, u^2 = 2^-106 (proved: 3.01, 3.13, 7 (5 by a later paper), 9.8), the propagated radii of the operands, and a factor 1 + 2^-48 for the rounding of the radius itself. Products below 2^-900 get 2^-899 more. New here: sqrt(a +- r) is within r/sqrt(a) of sqrt(a). **One fault of that file is repaired here:** a midpoint 0 with the radius NaN (0 times an unknown value) became an exact 0 in `S::norm`; it is "nothing known" now (test `nothing_stays_nothing`). In the same file unknown values could be lost in other rare ways, none of which any argument is known to have reached: beside a term more than 2^300 larger, with a small exponent, as a NaN midpoint with radius 0, or in `exp` when only the sign of a large exponent was certain. Every operation now asks first whether an operand is unknown (tests `unknown_stays_unknown`, `small_terms_stay_in_the_radius`, `exp_needs_the_size`).

**Zeros.** Start: DLMF 9.9.6-9.9.12 to t^-4 (for a'_1 and b_1 the first digits of the tables in DLMF 9.9). At a double x0 near the zero, X = |x0|:
- Ai, Bi: r = f/f' satisfies r' = 1 - x r^2 >= 1 for x < 0. So going from x0 towards smaller |r| the zero is met within |r(x0)|, and x0 - r(x0) differs from it by at most |r|^3 (X + |r|). If that is below 1.3e-20 X or so it is the result, with the error in the radius; else the iteration goes on from the double next to x0 - r. The derivative there: (f'^2 - x f^2)' = -f^2, so f'(root)^2 = f'^2 (1 - x0 r^2 + e), |e| <= |r|^3.
- Ai', Bi': s = f'/f satisfies s' = x - s^2 <= x < 0, so the zero is within |s|/min|x|, and x0^2 - root^2 = 2 s + 2 int s^2. By the same identity f(root)^2 = f^2 (1 - s^2/x0) (1 + e), |e| <= 17 (|s|/X)^3.
- The index. On the negative axis Ai(-x) = M cos(theta) with a monotonic phase, and by DLMF 9.7.9-9.7.12 the zeros have (2/3)|x|^(3/2) = pi (k - 1/4) + d or pi (k - 3/4) + d with d = +-5/(72 ...), +-7/(72 ...), |d| < 0.15 (largest for a'_1). They are about pi apart in this variable, and each is accepted only within 0.2 of its place. The numbering of the first few is that of DLMF Tables 9.9.1 and 9.9.2, which check/ counts again by sign changes.

The values at x0 come from the double path; if the result isn't known to 2^-62 (the largest indices), from the ball path in a second try. A result is bracketed by the proof (the zero lies within err of the value), and tests/values.rs also finds the sign change between the two neighbouring doubles.

**Integrals.** Up to |x| = 12 (Bi, x > 0: 19) the Maclaurin series integrated term by term. Beyond, DLMF 9.10.1-9.10.3:
int_0^x Ai = 1/3 - pi (Ai Gi' - Ai' Gi)(x), int_0^x Bi = pi (Bi' Gi - Bi Gi')(x) for x > 0; int_0^(-x) Ai = pi (Ai Hi' - Ai' Hi)(-x) - 2/3, int_0^(-x) Bi = pi (Bi Hi' - Bi' Hi)(-x).
Hi(-x) = (1/pi) int_0^inf e^(-t^3/3 - xt) dt (DLMF 9.12.20). Expanding e^(-t^3/3) gives pi x Hi(-x) = sum_(k<n) (-1)^k T_k + R, T_k = (3k)!/(k! 3^k x^(3k)), |R| <= T_n, since a Taylor remainder of e^(-u), u >= 0, is at most its first term. For Gi: Ai(x) + i Gi(x) = (1/pi) int_0^inf e^(i(t^3/3 + xt)) dt (DLMF 9.5.1, 9.12.19). On the ray t = e^(pi i/3) s the first factor is e^(-i s^3/3), whose Taylor remainder is at most its first term in modulus, and the second has the modulus e^(-(sqrt 3/2) x s). So pi x Gi(x) = sum T_k + R, |R| <= (2/sqrt 3)^(3n+1) T_n. The derivatives have (3k+1) T_k and (2/sqrt 3)^(3n+2). Between 12 and 19 on the negative side these leave too few digits, and the ball path sums the series; so it does for int Bi between 19 and 20.05, where 57 to 62 bits are left.

**Ball path** (src/slow.rs, `sagebrush-ball`), at 160, 320, 640, 1500, 3000 and 6000 bits until every part is known to 2^-62: the expansions if their bound (as above) reaches 2^-p, else the Maclaurin series with p + 60 + 2.9 * 2^b bits, where 2^b > |zeta|. Phases get 1.5 log2|z| more bits. Where |Re zeta| >= 2^30 the modulus is taken as e^(+-2^30): the right infinities, zeros and signs in doubles. Ai(0) and Ai'(0) come from Gamma(1/3), by the series of the incomplete Gamma function (DLMF 8.7.1): Gamma(1/3) = N^(1/3) e^(-N) sum N^k/((1/3)(4/3)...(1/3+k)) + e, 0 < e < N^(-2/3) e^(-N).

## Cost
Double path: at most 102 terms in each of up to four series, 45 nodes, 59 terms of an expansion, each for at most two arguments, and at most three exponentials with sine and cosine; no loop depends on the size of z. Zeros: at most 12 steps, usually one or two. Ball path: O(p) terms at up to 40000 bits; the slowest calls are those at a double next to a zero on the negative axis, x from about -60 to -90, with |y| below 10^-150 or so: up to about 0.3 s of wall time on a loaded machine (0.15 to 0.19 s otherwise), because the small part needs more than 1000 bits there. For |z| from 10^200 on with a tiny y it is up to about 0.1 s (64 and 73 ms measured at z = -2.19e242 + 2.07e-308 i). Such a call can be stopped by the engine's interrupt question and by the caller's function given to `set_stop`, both asked in the loops of the ball path; a value given up is `Uncertain`, and the caller, who asks `stop` again after the call, drops it. `zeros` asks the caller's `stop` and the engine's interrupt question before every zero (some 4 to 7 microseconds apart; 10^7 of them take most of a minute), and the loops of the ball path ask at each term; only that for Gamma(1/3) asks at every 64th, and the one that counts the terms of an expansion (at most 40,000 steps in doubles) doesn't ask. Memory: a few numbers, and the list of zeros: 48 bytes an entry of `zeros`; `ai_zeros` and `bi_zeros` keep only their four vectors, 32 bytes an index. The length of a list has no limit but the memory. Nothing is reserved before `stop` was asked and the first zero is found; if the memory isn't there the call ends with `Error::Memory`. No `unsafe`; no panic on any argument (the engine's interrupt unwinds by a panic of its own when the user asks for it).

## Check
check/ sums the power series in fixed point with integers only, for |z| <= 60, and gets Ai(0) and Ai'(0) without a Gamma function, from the Wronskian and the quotient g/f far out. It compares every value and bound, and has the Wronskian for larger z. For a zero (down to -60) it does not start from the claim: it finds the k-th zero itself, by counting sign changes from 0, bisection and Newton's steps, proves it by the signs 2^-1000 beside it, and then compares the claimed zero, its bound, the value there and its bound in fixed point. It does not look at the sign of a zero, on the real axis or where a part has underflowed (Im Ai(0.5 + 1e-323 i) = -0), and allows 2^-1090 for its own rounding, so it takes a bound 0 for an underflowed part whose true value is smaller than that; tests/fixed.rs, tests/values.rs and scripts/sweep.py look at the signs. It shares no code with src/.
