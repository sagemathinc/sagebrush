# nu.sf-faddeeva: the Faddeeva function, complex error functions, Dawson's integral, the Voigt profile, with error bounds

**Left out:** Fresnel integrals of complex argument (real only here), derivatives of the Voigt density beyond the first, arrays, single precision. Slower than SciPy by a wide margin (RESULTS.md): this is the accurate version, not a fast one.

## User calls served
| call | here |
|---|---|
| SciPy `wofz`, `erf`, `erfc`, `erfcx`, `erfi`, `dawsn` (real and complex), `fresnel` (real), `voigt_profile` | `users::scipy` |
| MATLAB `erf`, `erfc`, `erfcx`; Symbolic Math Toolbox `erfi`, `dawson`, `fresnelc`, `fresnels` at real double input (`dawson` also complex) | `users::matlab` |
| the same with a bound for every part and a status | `eval`, `eval_real`, `fresnel`, `voigt`, `voigt_partials` |
| enclosures at 2 to 4096 bits | `ball::w`, `ball::eval` |

## Definitions
z = x + iy.
- w(z) = e^(-z^2) erfc(-iz), entire; w(x) = e^(-x^2) + (2i/sqrt(pi)) D(x) on the real line. `WPrime`: w'(z) = -2z w(z) + 2i/sqrt(pi).
- erf, erfc = 1 - erf, erfcx(z) = e^(z^2) erfc(z) = w(iz), erfi(z) = -i erf(iz), D(z) = e^(-z^2) int_0^z e^(t^2) dt.
- C(x) = int_0^x cos(pi t^2/2) dt, S(x) = int_0^x sin(pi t^2/2) dt.
- V(x; s, g) = Re w((x + ig)/(s sqrt 2))/(s sqrt(2 pi)): the density of a normal variable with standard deviation s plus a Cauchy variable with half width g. s = 0: g/(pi (x^2 + g^2)). g = 0: the normal density. `voigt_partials` gives dV/dx, dV/ds, dV/dg, at s = 0 or g = 0 the derivatives from the right (dV/ds = 0 at s = 0).

## What is claimed
For every finite double argument, and for **each part (real, imaginary) by itself**:
1. |value - exact| <= err, the bound that is returned with it.
2. With `Status::Ok`, err <= 0.502 ulp of that part + 2^-1074. (Subnormal results are off by at most 0.502 * 2^-1074 too, but the bound returned with them is 2^-1074.) A part that is much smaller than the other, next to an axis, next to a zero of w or of one part, or where erf and erfc cancel, is no exception. This is stronger than the entry's "2^-50 |w|", and than its "NOT claimed: componentwise accuracy".
3. A part beyond the largest double is the infinity of its sign, with err = inf and `Status::Overflow`; the other part keeps its value and bound. A part too small for a double is a zero of its sign, or a subnormal number.
4. err is 0 only where the value is exact: at 0, for parts that vanish by symmetry, Re erfc(iy) = 1, the limits at infinity, and dV/ds at g = 0, x = +-s and dV/dg at s = 0, x = +-g. It never underflows to 0.
5. `Status::Uncertain` would say that claim 2 failed at 10000 bits: the bound is then larger, but still valid. No such argument is known; none came up in RESULTS.md. Nothing here proves that there is none. The plain functions (`w`, `erf`, ..., `users`) return NaN for such a part.

How far this is **proved**: the bound err is computed at run time by operations that enclose the exact result, plus the truncation bounds derived below. The proof rests on the theorems for double-double arithmetic named in PROVENANCE.md, on IEEE doubles rounded to nearest, on the engine's ball arithmetic for the ball path, and on the derivations on this page, which were done by hand and not checked by a machine. **Measured** (RESULTS.md): agreement with mpmath and with check/. The number 0.502 is not an estimate: a result is only accepted once its radius is below 2^-62 of the part (0.5 ulp of the last rounding, and at most 2^-9 ulp of radius).

`ball::w(z, p)`: an enclosure for every point of the ball z. For exact z with midpoints of at most 2^20 bits and Im z >= 0 its radius is at most 2^(4-p) |w(z)| (designed for by the working precision, measured in tests/values.rs, `balls`; the enclosure itself is what is proved). Longer midpoints are rounded first ("Cost"), and for huge |z| the answer may then be no more than |w| <= 1: w(2^1048577 + 1 + i) at 60 bits. For Im z < 0 the radius is compared with |2 e^(-z^2)| + |w(-z)|, since w has zeros there, and up to about 2 log2 |z| bits are lost: ask for that many more. (Seen at p = 53, for the radius times 2^p over that sum: 2^10.4 at |z| = 7002, 2^45 at |z| = 2^30.5, where 8 good bits are left. The double functions raise the precision by themselves.) `ball::eval` for the other functions encloses too, but its radius can be large beside the value where terms cancel (erf and D near 0, w' for large |z|): look at it, and ask for more bits.

## Errors and special values
| input | result |
|---|---|
| s < 0 or g < 0; s = g = 0; NaN in `voigt`, `voigt_partials` | `Error::Negative`, `BothZero`, `Nan` |
| s = -0 or g = -0 | as 0 |
| any argument of `voigt` infinite | 0, with bound 0: V <= min(1/(pi g), 1/(s sqrt(2 pi))) and V -> 0 for x -> +-inf; also when several are infinite. The partial derivatives likewise |
| precision outside 2..=4096 | `Error::Precision` |
| `ball`: infinite radius; e^(-z^2) needed with abs(Re z^2) above about 2^30 (the bound compared with 2^30 is rounded up, so z = (2^15 - 2^-20) - 2^-30 i is refused at 60 bits, although Re z^2 = 2^30 - 0.0625) or with abs(2xy) of 2^65536 or more, somewhere in the ball (the second is the limit of the engine's sine: w(2^50000 (1 - i)) is refused though abs(w) <= 3 there); a ball whose radii in x and y add up to more than 1/4 and that crosses the real axis (w, w', D, erfi) or the imaginary axis (erfcx, erf, erfc); abs(z) from about 2^(2^39) on, or parts of z other than 0 below about 2^-(2^38), because squares, and for tiny z fourth powers, leave the engine's exponents of +-2^40 (some tiny arguments still get an answer, for example on the axes) | `Error::Range`, although a finite enclosure may exist |
| NaN in a part of z | NaN + NaN i, `Undefined`; but a part that vanishes by symmetry stays 0 (Im w(0 + i NaN)), and Re erfc(0 + i NaN) = 1 |

Zeros by symmetry have the sign of the limit: Im w(+-0 + iy) = +-0; Re erf, Re erfi, Re D at x = +-0 have the sign of x, Im erf, Im erfi at y = +-0 that of y, Im erfc and Im erfcx the opposite one; Re w'(+-0 + iy) = -+0; Im D(x +- 0i) has the sign of y for |x| < 0.92413887300459177 (the maximum of D) and the opposite one beyond.

Infinite arguments: the limit where there is one, `Undefined` (NaN + NaN i) where there is none.
| | finite limits | infinite |
|---|---|---|
| w, erfcx(z) = w(iz), w' | 0 if Im z > -inf (w), signs from i/(sqrt(pi) z) and -i/(sqrt(pi) z^2) | w(+-0 - i inf) = inf +- 0i, w' there = -+0 + i inf; other z with Im z = -inf: none |
| erf, erfc | Re z = +-inf, y finite: +-1; 0 or 2. The imaginary zero oscillates; it gets the sign of y (erfc: -y) | erf(+-0 +- i inf) = +-0 +- i inf, erfc there 1 -+ i inf; other z with Im z infinite: none |
| erfi(z) = -i erf(iz) | as erf | as erf |
| D | Re z = +-inf, y finite: 0 with the signs of 1/(2z) | D(+-0 +- i inf) = +-0 +- i inf; other: none |

Differences from SciPy 1.18.1, run as a black box over all pairs of 0, 5e-324, 1e-300, 0.5, 1, 1.5, 30, 1e10, 1e154, 1e308, inf with both signs, and NaN (all triples with widths >= 0 for the Voigt density) by scripts/special.py, which prints every kind of difference with examples. These are all the kinds it found; other arguments may show more:
- **Digits:** SciPy's small parts can be wrong where claim 2 holds here, and it loses digits near the diagonals for large |z| and near the zeros of w (RESULTS.md).
- **Overflow of e^(-z^2):** each part here is its value or the infinity of its sign. SciPy gives NaN for one or both parts of w, erf, erfc, erfcx, erfi and dawsn at many such points (erf(1 + 1e308i): here -inf + inf i, there nan + nan i; erfc(1 + 30i): nan + inf i), sometimes the other infinity (the real part of w(1.5 - 1e308i): here -inf), and an infinity where the part is a double (the real part of erf(1e-300 + 30i): here 8.27e90).
- **On the diagonals with |z| about 1e154 or more** w (lower half-plane), erf, erfc, erfcx, erfi and dawsn are ordinary numbers here, NaN in SciPy.
- **Tiny parts:** some subnormal results (w(1e308 + 1e308i) = 2.8e-309 (1 + i)) are 0 in SciPy.
- **Signs of zeros:** here every zero has the sign of the limit or of the underflowed value (above). SciPy has +0 for -0 in one or both parts of all six functions: exact zeros (Im erf(x - 0i), Im erfc(x + 0i)), underflowed parts (Re w(30 - 5e-324i), Im w(-5e-324 + i)) and limits at infinity. dawsn(0 + 0i) is 0 - 0i there, 0 + 0i here.
- **dawsn(x +- i inf), x != 0:** nan + nan i here, since there is no limit; nan +- inf i in SciPy.
- **Fresnel:** at 1e200 SciPy has nan, here 1/2, 1/2. At -0.0 it has +0, like `users::scipy::fresnel`; `fresnel` gives -0.
- **voigt_profile:** a negative width gives a number in SciPy, NaN in `users::scipy`. s = 0 with x^2 + g^2 outside the doubles: SciPy 0, inf or nan, here the value. Values that are subnormal or need a tiny or huge scale: 0 or inf there in some cases. Several infinite arguments, or s = 0 with g infinite: nan there, 0 here. s = g = 0: inf at x = 0 and 0 elsewhere in both.

## Method
### The rule
Al Azah and Chandler-Wilde (PROVENANCE.md), their (12) to (15) with h fixed at 91/256, so that the nodes t = (k + 1/2) h or k h and their squares are exact doubles. With S = x^2 + y^2 and d = (x-t)(x+t) + y^2:

(2h/pi) sum e^(-t^2) i z/(z^2 - t^2) = y F1 + i x F2, F1 = (2h/pi) sum e^(-t^2) (d + 2t^2)/(d^2 + 4 t^2 y^2), F2 = (2h/pi) sum e^(-t^2) d/(d^2 + 4 t^2 y^2),

because S - t^2 = d, S + t^2 = d + 2t^2 and |z^2 - t^2|^2 = d^2 + 4 t^2 y^2. All terms of F1 are positive. **x and y stand outside**, so parts that vanish with x or y keep their relative accuracy.

For 0 <= y <= 9 the pole term is added. With r = x minus the nearest point c half way between two nodes, |r| <= h/4 (midpoints as nodes and c = kh if x is within h/4 of a kh, else nodes kh and c = (k + 1/2)h), p = 2 pi r/h, K = e^(-2 pi y/h), Q = K^2 + 2K cos p + 1 >= 1:

pole term = 2 e^(-z^2) K (K + e^(ip))/Q.

Unlike (10) in the paper, this choice by x alone is used for every x while y <= 9, and no pole term for y >= 9.

For Dawson's integral and erf, t(z) = e^(-z^2) - w(z) = -(2i/sqrt(pi)) D(z) = e^(-z^2) (1 - K^2 - 2iK sin p)/Q - y F1 - i x F2. Its real part vanishes with y and its imaginary part with x, and every piece does so by itself (1 - K^2 by its own series). So nothing is lost near 0 and no Taylor series is needed there.

- erf(z) = e^(-z^2) t(iz) if x^2 - y^2 <= 1 and x <= 8, else 1 - e^(-z^2) w(iz); erfc(z) = e^(-z^2) w(iz) for x >= 0, else 2 - erfc(-z); erfi(z) = -i erf(iz).
- Im z < 0: w(z) = 2 e^(-z^2) - w(-z), w'(z) = -4z e^(-z^2) + w'(-z).
- Fresnel: x <= 1 power series (18 terms); else C + iS = ((1+i)/2)(1 - e^(i pi x^2/2) w((1+i) sqrt(pi) x/2)), x^2 taken modulo 4 exactly.
- dV/dx = Re w'/(2 sqrt(pi) s^2), dV/dg = -Im w'/(2 sqrt(pi) s^2), dV/ds = -Re(w + z w')/(sqrt(2 pi) s^2). At g = 0 the last is V (x - s)(x + s)/s^3, which is exactly 0 at x = +-s.

For |z| >= 32: w(z) = (i/(sqrt(pi) z)) sum_(m<n) (1/2)_m z^(-2m) + R_n, n = 18, or 8 for |z| >= 1024. The sum is kept as A + ibB with b = Im z^-2 = -2xy/|z|^4, again with x and y outside. w' and w + z w' have the series multiplied by 2m+1 and 2m.

### Two paths
*Double path* (src/fast.rs): double-double midpoints with a radius in f64, times a separate power of two, so that no intermediate result overflows or underflows. *Ball path* (src/slow.rs): the same formulas in `sagebrush-ball`. A part whose radius is above 2^-62 of itself after the double path is computed again by the ball path with 192 bits, doubled until it is enough (at most 10000 bits; the first try has as many more as the phase 2xy needs, and for the Voigt functions 4 log2 |z| more). That happens within about 2^-30 (relative) of a zero of a part, and where e^(-z^2) matters and the phase 2xy is large: with |x| = a 2^i, |y| = b 2^j, 1 <= a, b < 2, if i + j >= 50. So never for 2|xy| < 2^51 and always from 2^52 on.
Where |Re z^2| >= 2^30, e^(-z^2) is replaced by e^(+-2^30) times its phase. This changes no double: the term is then either far above every other one and above 2^1024, or below 2^-1074 and every other one.

### Bounds of the double path
**Rule.** Proposition 2.1 of the paper with f(t) = e^(-t^2) iz/(pi(z^2 - t^2)) and the contours Im t = +-A, |y| != A:
|error| <= 2 sqrt(pi) M e^(A^2 - 2 pi A/h)/(1 - e^(-2 pi A/h)), M = sup |z|/(pi |z^2 - t^2|) on them, with the pole term if |y| < A and without it if |y| > A.
Now z^2 - t^2 = (z-t)(z+t), and the two factors add up to 2z, so one is at least |z|, and each is at least |A - |y||. Hence M <= 1/(pi |A - |y||), and |error| <= (2/sqrt(pi)) e^(A^2 - 2 pi A/h)/(|A - |y|| (1 - e^(-2 pi A/h))), for every x. (On the real line the poles of f lie on the path; the error is an entire function of z, so the bound holds there by continuity.)
- y <= 9: A = 10. On discs of radius 1/2, |A - |y|| >= 1/2. By Cauchy's estimate |E'| <= 2 sup |E|.
- y >= 9: A = 8, the same.
The error E satisfies E(-conj z) = conj E(z) and, with the pole term, Re E(x) = 0, because the real part of the approximation at real x is e^(-x^2) exactly. So |Re E(x+iy)| <= y sup|E'| (y <= 9) and |Im E| <= |x| sup|E'|. For y >= 9, |Re E| <= sup |E| <= y sup |E|. These bounds go into F1 and F2.
**Nodes left out.** |x -+ t| >= h/4 for every node (or y >= 9), so (d + 2t^2)/(d^2 + 4t^2y^2) = (1/|z-t|^2 + 1/|z+t|^2)/2 <= 16/h^2, and |d| <= d + 2t^2. With the 25 nodes used the rest is at most (32/(pi h)) e^(-(25h)^2)/(1 - e^(-50 h^2)).
Together: 3.54e-33 (y <= 9) and 2.54e-33 (y >= 9), computed in scripts/gen_tables.py. F1 is at least about 1/(sqrt(pi) |z|^2) >= 5e-4.

**Asymptotic series.** For Im z > -A, w(z) = (i/pi) int e^(-t^2)/(z-t) dt over Im t = -A: the contour may go down from the real line, away from z, and both sides are analytic. Take A = 1 and 1/(z-t) = sum_(m<2n) t^m/z^(m+1) + t^(2n)/(z^(2n)(z-t)); the moments give the series. |t|^2 = u^2 + 1 for t = u - i, so for Im z >= 0
|R_n| <= (e/(pi |z|^(2n))) int (u^2+1)^n e^(-u^2) du, and the integral is sum_j C(n,j) Gamma(j+1/2) <= e sqrt(pi) sqrt(n+1) Gamma(n+1/2):
C(n,m) Gamma(n-m+1/2)/Gamma(n+1/2) = (1/m!) prod_(l=n-m+1..n) l/(l-1/2) <= (1/m!) sqrt(pi) Gamma(n+1)/Gamma(n+1/2) < (1/m!) sqrt(pi) sqrt(n+1) (Gautschi's inequality, DLMF 5.6.4). So
**|R_n| <= e^2 sqrt(n+1) (1/2)_n |z|^(-2n)** for Im z >= 0, twice that for Im z >= -1/2. This needs no condition on arg z.
Cauchy's estimate on discs of radius 1/2 bounds R' and R'' (|z| - 1/2 >= (63/64)|z| there). Im R = 0 on the imaginary axis, and Re R(x) = e^(-x^2). Going along the arc |z| = const, of length at most (pi/2) y from the real and (pi/2) x from the imaginary axis: |Im R| <= (pi/2) x sup|R'|, |Re R| <= e^(-|z|^2) + (pi/2) y sup|R'|, with e^(-|z|^2) < 2^-1477 and for larger |z| correspondingly less (`far` in the code). For t(z) and y <= 1 the function e^(-z^2) - R has real part 0 on the real axis, and the derivative of e^(-z^2) on the arc is at most 2|z| e^(2-|z|^2), so |Re| <= y ((pi/2) sup|R'| + pi |z| e^(2-|z|^2)). On y = 0 itself Re w = e^(-x^2), Re w' = -2x e^(-x^2) and Re(w + zw') = (1 - 2x^2) e^(-x^2) are used.

**Reduction by pi/2** (`reduce_large`, 2^11 <= t = 2|xy| < 2^52; t = p + p', p = RN(t), exactly). Let tau = 2t/pi < 2.87e15 and pi/2 = P0 + P1 + P2 + P3 with doubles P0, P1, P2, where |pi/2 - P0| < 6.2e-17 and |P3| < 2^-160 (asserted by scripts/gen_tables.py). The first k is the integer nearest to Q = RN(p/P0). Q < 2^52, so rounding it costs at most 1/4; p differs from t and P0 from pi/2 by at most 2^-53 and 3.95e-17 of themselves, which changes the quotient by at most 2.87e15 * 1.51e-16 < 0.44. Hence |Q - tau| < 0.69 and |k - tau| < 1.19: k need not be the nearest integer. (Round 1 took it for that. The bound then failed for |r| up to 1.19, where the first Taylor term left out is 7e-31 and not 6e-36.)
|t - k pi/2| < 1.87, so p and the leading part of k P0 differ by less than 1.87 + 1/4 + 1/4 + 0.18 < 2.6 with p >= 2^11: their difference is exact (Sterbenz). The other parts are added with radii; k P3 and the last low part are below 2^-108 and 2^-110 and are in the radius 2.6e-32. So r + k pi/2 = t holds within the radius, whatever k is. That radius is below 1e-30, so r/(pi/2) is tau - k within 2^-50 and its nearest integer j is that of tau - k, up to 2^-50 at a tie. k + j <= 2^52 is an exact double, and with it, by the same argument, **|r| <= (pi/2)(1/2 + 2^-50) + 2^-52 < pi/4 + 2^-48** over the whole range.
The other reductions: t < 2^20 (`cos_sin`): the quotient is wrong by less than 2^-30, so |r| < pi/4 + 0.001 with the largest radius allowed. e^x with |x| < 2^30: wrong by less than 2^-21, so |s| <= ((log 2)/2 + 0.0101)/16 < 0.0225. Fresnel: x^2 modulo 4 by exact remainders, then `cos_sin`. Pole term: r = x - c with c an exact double and |r| <= h/4 up to rounding; |x|/h < 91, and only the node distance h/4 depends on it, with a relative change below 2^-48; the bound for the nodes left out has a factor of nearly 2 in reserve, since it takes h/4 also for |z + t|, which is at least 25 h.
None of the Taylor bounds rests on this argument alone: the code compares |r| with 0.79 (plus radius 0.001: r^30/30! < 3.5e-36 < 6e-36) and |s| with 0.0225, and gives up (the ball path takes over) where that fails.

**Rounding.** Every operation outside the inner loop carries a radius (src/db.rs) from the theorems of PROVENANCE.md: 4 u^2 for sums, 8 u^2 for products and 12 u^2 for quotients, u^2 = 2^-106, each at least a fifth above the proved constant. The inner loop has a bound found beforehand. Let q = |z^2 - t^2| = |z-t||z+t|. Then |x^2 - t^2| <= q and, for y >= 0, y^2 <= q, because |x -+ t| and y are each at most |z -+ t|. So d has an absolute error of at most 17 u^2 q, d^2 + 4t^2y^2 = q^2 a relative one of 49 u^2, and the quotient one of 61. As S + t^2 >= q, the factor d + 2t^2 has the relative error 19 u^2. So a term of F1 has at most 85 u^2 of itself, and the term of F2 at most the same absolute error, since |d| <= S + t^2. The sums add 75 u^2 F1. Total 160; 256 u^2 F1 is used for both. Nodes above t = 4.9 (weights below 2^-34) are summed in doubles: the same argument gives 35 u of their share, and 64 u is used. A change dz of the argument (a radius of x and y, for V and C, S) changes 1/(z^2-t^2) by at most 2|z| dz/q^2 <= 22.5 dz/q, and a term of F1 by at most 68 dz of itself; 128 (dx + dy) is used.

### Bounds of the ball path
n = N + 1 nodes, h within 2^-21 of sqrt(pi/n), L = pi/h, the pole term for y < L. With A = L + 1/2 for y < L and A = L - 1/2 for y >= L the bound above is (2/sqrt(pi)) 2 e^(1/4) e^(-L^2)/(1 - ...) <= 2.95 e^(-L^2). Left out: |z|/|z^2-t^2| <= 1/min|z-+t| <= 4/h, so at most (8/pi) e^(-s^2)/(1 - e^(-2sh)), s the first node left out. For large |z| the asymptotic series is used as soon as its bound suffices. n is chosen from the precision and |w(z)| >= 1/(1 + sqrt(pi)|z|) (paper, (32)). A ball with midpoint m and radius r <= 1/4, Im m >= 0: |w(z) - w(m)| <= r |w'(m)| + 4 r^2, since |w''| <= 2e/(sqrt(pi) (3/4)^3) < 7.3 for Im z >= -1/4 by the contour above. A wider ball in Im z >= 0 gets |w| <= 1.

## Cost
Double path: at most 25 nodes, at most three exponentials and two sine-cosine pairs for w, a few more for the others; no loop depends on the size of the argument. Ball path: about 0.22 p nodes at p bits, each a complex reciprocal, or the asymptotic series with fewer terms than |z|^2 and at most 6000. The rule is only reached for |z|^2 < 2^13: from there on the series suffices at 10000 bits (6000 terms gain n (13 - log2 n + 1.44) > 11000 bits). More than 2500 nodes, or an |z|^2 outside the engine's range, end in `Error::Range`. Midpoints of over 2^20 bits are rounded to 2^20 first, outward; the frozen engine multiplies some integers of over about 4 million bits wrongly. p <= 4104 for the public calls; inside `eval` it begins at 192 to 4592 bits and may double as long as it stays at most 10000 (a call that uses all of them took 0.15 s). Both loops of the ball path call the engine's interrupt check at every node and term. The engine finds pi to as many bits as the phase 2xy needs and keeps it, so the first `ball` call with 2xy just below 2^65536 is slow at any precision: w(181 * 2^32760 (1 - i)) at 60 bits took 7 to 9 s, and 0.2 s when called again. Nothing is allocated that grows beyond that.
No panic on any argument (the engine's interrupt unwinds by a panic of its own when the user asks for it), no `unsafe`.
