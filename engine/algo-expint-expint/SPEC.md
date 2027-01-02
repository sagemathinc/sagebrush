# spf.expint: exponential, sine, cosine, hyperbolic and logarithmic integrals

## User calls served
| call | here |
|---|---|
| SciPy `exp1`, `expi`, `expn`, `sici`, `shichi` (real and complex loops) | `scipy::{exp1, exp1_c, expi, expi_c, expn, expn_f, sici, sici_c, shichi, shichi_c}` |
| MATLAB `expint(x)`; Symbolic Math Toolbox at double input: `expint(n,x)`, `ei`, `sinint`, `cosint`, `sinhint`, `coshint`, `ssinint`, `logint` | `matlab::{expint, expint_n, ei, sinint, cosint, sinhint, coshint, ssinint, logint}` |
| R has them only in packages; the documented calls of CRAN's `expint`: `expint_E1`, `expint_E2`, `expint_En`, `expint_Ei`, `scale=` | `r::{expint_e1, expint_e2, expint_en, expint_ei}` |

The arrays, broadcasting, `out=`, single precision (compute in double, round once) and warnings belong to the callers. The engine has real and complex E1 in `lib/_special.py` (Python); this pack adds the other functions, tested accuracy and compiled speed.

## Definitions (DLMF 6.2, 8.19)
- E1(z) = int_z^inf e^-t/t dt, cut (-inf, 0]. E_p(z) = z^(p-1) Gamma(1-p, z), p real, principal branch, same cut.
- Ei(x) = pv int_-inf^x e^t/t dt for real x. Complex: Ei(z) = gamma + ln z + sum z^k/(k k!), cut (-inf, 0), and ON the cut the real value (as SciPy and MATLAB; the limits from the sides are Ei(x) +- i pi).
- Si(z) = int_0^z sin t/t dt and Shi(z) = int_0^z sinh t/t dt are entire. Ci(z) = gamma + ln z + int_0^z (cos t - 1)/t dt, Chi(z) = gamma + ln z + int_0^z (cosh t - 1)/t dt, cut (-inf, 0]. ssi(z) = Si(z) - pi/2.
- li(x) = Ei(ln x), complex li(z) = Ei(ln z): cut (-inf, 0), and a jump of +-i pi off (0, 1), where the value is the real li(x).
- On a cut, except Ei's and li's on (0, 1), the sign of a zero imaginary part chooses the side: +0 is above.

## Functions
Real: `e1 e1_scaled ei ei_scaled en en_scaled ep ep_scaled si ci sici ssi shi chi shichi li`. Complex (`C64 {re, im}`): `e1_c ei_c ep_c si_c ci_c sici_c ssi_c shi_c chi_c shichi_c li_c`.
Scaled: `e1_scaled` = e^x E1(x), `ei_scaled` = e^-x Ei(x), `en_scaled`, `ep_scaled` = e^x E_p(x). Neither SciPy nor MATLAB has scaled or complex scaled forms; R's package has the real ones.
The functions are pure, allocate nothing, never panic, use only + - * / and sqrt of f64 (and fma where the build has it), and have no error values: outside the domain, and where a value was given up (E_p, below), the result is NaN. The bits don't depend on the machine. With and without fma they were the same in all 1.14 million cases of scripts/same_bits.py but 7, all of ep_c with an argument or a result part below 2^-960 (1e-289), where a product's rounding error is no longer a double.

| | value |
|---|---|
| real x < 0 | `e1 en ep li` and scaled: NaN (the complex functions continue them); `ci chi`: the real part, Ci(-x), Chi(-x); `si shi`: odd |
| 0 | e1, E_p for p <= 1: inf; E_p, p > 1: 1/(p-1); ei, ci, chi: -inf; si, shi: +-0; li: 0; li(1) = -inf |
| +inf | e1, E_p, ci, every scaled one: 0; si: pi/2; ei, shi, chi, li: inf |
| -inf | ei: -0; si: -pi/2; ci: 0; shi: -inf; chi: inf |
| overflow | from ei(716.36), shi and chi(717.05): inf. Complex: each part that overflows is the infinity of its sign, and the other part, if finite, is its value (e.g. ep_c(2, -1000 + 1e-300i) = -inf + 1.97e131i). The sign comes from the computed part: it is certain where the parts are relatively accurate (see What is claimed) or the part is above 5e-20 of the modulus |
| NaN in any part | NaN + NaN i |
| complex infinities | e1_c(+inf + iy) = e1_c(x +- i inf) = 0 (the zero imaginary part has the sign opposite to Im z's), ei_c there +-i pi (x < inf); e1_c(-inf +- 0i) = -inf -+ i pi; Si, Ci, Shi, Chi along their axis: the limits; e1_c(-inf + iy), ei_c(inf + iy): infinities with the signs of the overflow. NaN where there is no limit in this sense: Si, Ci, Shi, Chi in the other infinite directions, li_c, and ep_c, p != 1, at Re z = -inf |
| E_p | p < -10000, p = +-inf: NaN. ep_c also gives NaN, not a doubtful value, for z far out next to -p: (1) in both parts for Re z < -20000, \|z\| + Re z <= 6 and \|Re z + p - 1\| < 12 sqrt\|Re z\|; (2) in both parts for \|z\| or p above 1e60 if p > 2e-18 \|z + p\|^2 (off that parabola); (3) in the imaginary part, on the cut itself, for p > 1e12 and Re z < -20000 with \|1 + log(\|z\|/p)\| p < 1e4 or so; (4) in the imaginary part for Re z < -20000, \|Im z\| < 1e-10, if the two terms that make its sign agree to 7 digits. In all but (3) the real part or both overflow |

## Method and error, by region
Real functions: piecewise polynomials fitted to 2^-58 (scripts/gen_tables.py), the leading term of each piece kept as a pair of doubles; a piece with a zero of the function in it or next to it is expanded at that zero, so the relative error stays small there.

| function | regions |
|---|---|
| e1 | (0, 1/4) gamma + log + polynomial; [1/4, 2) 24 pieces; [2, 64) e^-x/x times 20 pieces; from 64 a polynomial in 1/x |
| ei | (0, 1/4); [1/4, 4) 32 pieces; [4, 64) e^x/x times 32 pieces; from 64 in 1/x; x < 0: -e1(-x) |
| si, ci, ssi | (0, 1/2); [1/2, 32) 96 pieces; from 32 f and g in 1/x^2 with sin and cos reduced exactly for every double; from 1e100 the leading term; within 1e-3/x of a zero (one x in 1500 or so) the pair arithmetic below |
| shi, chi | (0, 1/2); [1/2, 1) 8 pieces; then (Ei +- E1)/2 |
| li | Ei or -E1 at log x as a pair; for large or small x as x g(log x), which needs no exponential |

Complex functions and E_p are done in double-double (106 bits):
- `|z| + Re z <= 6` (E_p: with more cases below): the power series (6.6.2, 8.19.10). Its terms are at most e^(|z| + Re z) <= 400 times the result's size (up to a small power of |z|), so at least 90 of the bits remain.
- else e^-z times the even part of the continued fraction 8.19.17, 8 + 420/(|z| + Re z) levels at most 78, for a truncation error below 5e-20 for E_p and below 1e-22 for E1, so for all the functions but E_p (measured, not proved: the largest found by a search in ball arithmetic are 3.23e-20 at p = 403.64553269960777, z = -297.67178320294107 - 271.1753574238245i, and 1.0e-24 for p = 1, 7.3e-23 with the levels in f64; scripts/cf_levels.py finds less than 1e-20 because its grid of p and |z| misses the worst places. That search had p from 1e-9 to 1e9; for p from 1e9 to 2.3e18 4400 random points gave at most 1.7e-21, and for p from 1e18 to 1e60 with z next to -p, where the fraction is still used, 1500 gave at most 2.7e-20). The levels below the last 3 + 45/(|z| + Re z) are done in f64: an error there counts less than 3e-7 times.
- E1, Ei, Si, Ci, Shi, Chi with |z| >= 52 next to the negative axis of E1's argument: the asymptotic series 6.12.1 to its least term, and -+ i pi for |Im| < 1 (the Stokes term, at its value on the axis; left out elsewhere). Both errors are below 3|z| e^-|z| < 1e-20 of the result.
- within 1e-10 of an axis on which the function is real or imaginary: the real function and two Taylor terms.
- Si, Ci with |Im z| < 1e-4: 12 + 700/(|z| + Re z) levels (at most 128), all in pairs, because the two E1 cancel at the real zeros of Ci and ssi. From |z| = 1e60 on E1 is e^-z/z.
- Si, Ci: their own series if |z| - |Im z| <= 6 and |z| < 52, else from E1(+-iz). Shi, Chi: from Si, Ci at y + ix. Other quadrants by symmetry, in pairs.
- E_p with p = n + e, |e| < 1/4, n >= 1: in 8.19.10 the term k = n-1 and Gamma(1-p) z^(p-1) are both near-singular; they are joined as -(-z)^(n-1)/(n-1)! (Q - G - Z - e G Z)/(1 + e Q), with prod_(j<n) (1 + e/j) = 1 + e Q, Gamma(1-e) = 1 + e G, z^e = 1 + e Z, each of Q, G, Z computed without cancellation. So integer p, p next to an integer and other p are one formula. For the other p > 0 the two are apart, and Gamma(1-p) z^(p-1) is added at the end, part by part.
- Gamma(1-p) z^(p-1) (`power`): the modulus by exp and Stirling's series; the angle (p-1) arg z with arg z = j pi/2 + d (j the nearest axis, d relatively accurate) and e j = m + f, |f| <= 1/2, exactly: j (n-1) + m quarter turns and the rest f pi/2 + (p-1) d. So its real or imaginary part is exactly 0 where it should be (p a multiple of 1/2 on the cut, integers on every axis) and relatively accurate next to that.
- E_p, p <= 0, on the positive axis, or for |z| >= 1 - p, or for -4 <= p with |z| >= 1/2: the recurrence 8.19.12 downwards from the one of p + 1, p + 2, ... in (0, 1]. It is stable there: with a = -p, z e^z E_p = 1 + (a/z)(1 + ((a-1)/z)(...)) has terms of modulus at most 1, or all positive.
- E_p, p < 0, |z| < 1 - p = a otherwise: Gamma(a) z^-a - (e^-z/a) sum_k z^k/(a+1)_k (8.19.1 and 8.7.1). (The recurrence loses up to |z| - Re z nats here; the first version used it and was wrong from p = -72 on.) The terms of the sum fall from the first on; the two terms are subtracted part by part, each with its own exponent. At most 200 + 14 sqrt(a) <= 1600 terms.
- E_p, Re z < -800, |z| + Re z <= 6, |z| >= 1 - p. With w = -z the mean of the values on the two sides of the cut is e^w times the mean of 1/(p-1-k) over Poisson's distribution with parameter w (8.19.10 divided by e^w). For |p-1-w| >= 12 sqrt|w| that is expanded in the central moments, at most 61 terms; else, |z| <= 20000, summed over the k within 13.5 sqrt|w| of |w|, at most 3900 terms, the one at k = p - 1 joined with Gamma(1-p) as above. Then -+ i pi w^(p-1)/Gamma(p), by Stirling's series (5.11.1), so that the imaginary part is right on the cut and next to it.

Loops: at most 128 levels; 200 terms (Si), 400 terms (E1); 4|z| + 120 <= 3400 terms (E_p); 10001 steps (E_p on the positive axis, p < 0); 20000 + 3900 steps next to the cut for |z| to 20000. The slowest call measured took 1.4 ms on the busy VM (1.7 in an earlier run), which is why there is no cancel check inside.

### What is claimed
1 eps = 2^-52; for complex values the error is |v - f|/|f|. All this is measured over the points of RESULTS.md, not proved. The ranges tested:

| | range tested |
|---|---|
| real functions | the whole domain, 5e-324 to 1.7e308 |
| E1, Ei, Si, Ci, Shi, Chi, ssi, complex | each part from 5e-324 to 1e300 in modulus, any signs; infinities' signs too |
| li_c | \|z\| from 1e-300 to 1.7e308, z - 1 from 1e-15, tiny and subnormal parts |
| ep, ep_scaled | p from -10000 to 1e300, integers, their neighbours (1e-17 to 0.1 off) and others; x from 5e-324 to 740 (scaled: 3e4) |
| ep_c | the same p; \|z\| from 5e-324 to 1.9e4 at any angle; next to the cut Re z down to -4e4, Im z from 5e-324 |

Beyond those (ep_c for \|z\| > 4e4) the same formulas are used, untested but for special values in tests/. The bounds for single parts don't hold there: with \|z\| and p both near 1e18, where 1/(z + p) alone is used, ep_c(1.6958081976251e18, -283.1090781610062 - 4.5515476916803e17i) has a part 36 ulp off, 2.1e-19 \|f\|.
- Real functions: at most 4 eps everywhere in the domain, also at the doubles next to every real zero; typically 0.55 ulp.
- Complex functions and E_p (also real): at most 2 eps, and at most 3 eps within a relative distance of 1e-2 of the real zeros of Ci, ssi, Ei, Chi, li; the zeros in the next line excepted. Measured, not proved. The largest found by searches: within 1e-2, 2.10 for ci_c at 15.770349654457672 - 5.48e-11i, 2.08 for chi_c, 2.07 for ssi_c, 1.80 for ei_c, 1.79 for li_c (at 1.451369246090275 + 1.1544338466120307e-12i); farther off, 1.62 for ssi_c(13.983876643135277 - 1.5527085842725418e-16i), 1.61 for chi_c(0.4987586038701423 + 4.987586038701416e-11i), 1.60 for ci_c(6.530288494147595 + 7.391704321962145e-17i).
- Next to a zero off the axes (Si, Shi, ssi, Chi, Ei have them, and E_p for p < 0; for p > 0 two searches found none), and next to the real zeros of E_p (on the negative axis, for p = -1, -3, -5, ...), only the absolute error is bounded: below 1e-20 of the terms that cancel there (e^|Im z|/|z| for Si, e^-Re z/|z| for E_p; measured). Off the axes the relative error grows only within about 1e-4 of the zero. At the real zeros of E_p only the nearest doubles are concerned, to a relative 1.4e-15: ep_c(-101, -29.169764032920575) is 2537 eps off, ep_c(-3, -1.5960716379833215) 160; beyond 1 eps the error measured there is at most 3.9e-29 e^-z/|z|.
- Each part by itself: an error of at most 8 ulp of the part plus 5e-20 |f|, not next to the zeros of the line before (that line holds there). Measured, not proved. So a part much smaller than the other can be many of its own ulps off. The largest errors found beyond the 8 ulp: 3.23e-20 |f| for ep_c(55.31553375247878, 50.24012808958689 + 21.785739790770904i), whose imaginary part, 1.1e-13 of |f|, is 2.2e9 ulp off (the error of the continued fraction, see Method); 2.05e-20 |f| for ssi_c(4.893835952616602 + 1.0000612972612215e-10i), next to a real zero, where two methods meet; 1.03e-20 |f| for ci_c(3.3841804225511862 - 1.0044188290513444e-10i); 3.03e-21 |f| for each of E1, Ei, Si, ssi, Ci, Shi, Chi just outside |z| = 52, where the asymptotic series starts and parts above 1e-8 |f| are up to 2114 ulp off. If one part overflows, the error of the finite one is at most 8 ulp of it plus 5e-20 |f|, |f| being the exact modulus.
- ep_c, both parts by themselves, however small one is beside the other: to 1 ulp (subnormal parts: see the next line) on the cut (either sign of the zero), within a relative distance of 1e-2 of all four axes, and anywhere in |z| < 1, for |z| from 5e-324 to 900, |p| to 1500, multiples of 1/2 and 1/4 and their neighbouring doubles and p next to 0 (to 5e-324) included (scripts/cut_parts.py). Not so next to a zero of that part alone, where only the bounds above hold: such zeros exist on the cut for some p, the real zeros of E_p for p = -1, -3, ... among them.
- Subnormal results and parts: to 2 units of 2^-1074. The worst measured: 0.74 for ep_c (6000 points, `cut_parts.py ... tiny`), 1.21 for the imaginary parts of the other complex functions next to the real axis, 0.92 in 645 subnormal parts, real and imaginary, of those eight at other points (tiny arguments, or e^-z tiny).
- An imaginary part that underflows can lose the sign of its zero: ep_c(9.9858, -3.6e-249 +- 0i) has +0 on both sides of the cut, ssi_c(-1.36e259 - 6.6e-271i) has +0. ep_c(p, x +- 0i), x < 0, for the integers p <= 0, where there is no cut and the value is real, has Im = +0 for either sign, though E_p(conj z) = conj E_p(z).
- What the searches covered: scripts/climb.py looks only at the zeros named, to a relative distance of 1e-2, and just outside |z| = 52, and never at ep_c. The figures farther from the zeros, for E_p and for the continued fraction come from separate searches there.

The checker gives, per point, a proof of a bound for the value as a whole (ball arithmetic), not for its parts; there is no proof for all points.

## Differences a user can see
SciPy 1.18.1:
- More accurate: see RESULTS.md (e.g. its real `sici`, `shichi` and `expi` have absolute, not relative, accuracy next to the zeros of Ci, Chi, Ei; its complex functions lose the small part near the real axis; `exp1`, `expn` lose digits in e^-x for large x).
- `expi(x)` for 709.78 < x < 716.35 and `shichi(x)` for 710.48 < x < 717.05: SciPy gives inf; the values are finite doubles and given here.
- `sici(-0.0)[0]`, `shichi(-0.0)[0]`: -0.0 (SciPy: 0.0). `sici(-inf)[1]`: 0.0, the limit (SciPy: nan).
- `expn(n, x)` for x > 709.78: SciPy gives 0; up to x = 745 the values are subnormal doubles and given here. For n >= 2^31 SciPy's integer loop gives nan (n = 2^31) or another order's value (n = 2^40: that of n = 0); here E_n.
- Complex loops where a part overflows at a finite argument: SciPy has nan in a part (exp1(-720+0j) = -inf + nan i, exp1(-800+3j) = nan + inf i, the same for expi, sici, shichi); here each part has its value or the infinity of its sign (-inf - i pi).
- Complex loops at infinite arguments: the limits of the table above (SciPy: nan + nan i, except sici, shichi at +-inf + 0i).
- `expi_c` on the cut: the zero imaginary part has the argument's sign (SciPy: always -0).
- The sign of a zero part is not always SciPy's: scipy.special gives Im = -0 in `sici`, `shichi` at -x +- 0i (`sici` for x >= 0.8 in -x +- 0i; `shichi` there too, but -x - 0i only below x = 40, see the next line, and also x - 0i for |x| < 0.8 (for negative x only from about 2e-108 on); here +0, as a zero argument's sign is dropped), Re Si = -0 at +i.
- Next to and on the real axis SciPy's complex loops are on the wrong side for |z| from about 25 on: `expi(40+0j)` has the imaginary part 2 pi, `shichi(40+0j)` has pi in both values, `exp1(-40-0j)` has -pi (at -1-0j +pi). Here 0, 0 and +pi. `shichi(-40-0j)` has -pi and 2 pi (here 0 and pi). On the negative imaginary axis, with real part +0, `sici` is wrong from |y| = 40 on: `sici(0-50j)` has the real part pi in the first value and the imaginary part +pi/2 in the second; here 0 and -pi/2.
- Kept as SciPy has them: exp1 real NaN below 0; the sides of exp1's cut by the sign of zero; sici_c, shichi_c on the negative axis: from x = -0.8 down +i pi for either zero, for -0.8 < x < 0 the sign of i pi is the zero's; their second value -inf + nan i at 0; expn NaN for n < 0 or x < 0, `expn_f` truncates n (the caller warns).
MATLAB: real arguments go in with im = 0; a result with im = 0 is real. On cuts the upper side: for x > 0, expint(-x) = -Ei(x) - i pi, cosint(-x) = Ci(x) + i pi and logint(-x) = Ei(log(x) + i pi); ei(-x), and logint in (0, 1), are real. The page of `logint` says both 0 and 1 for logint(0); it is 0. `expint(sym(-Inf))` is documented as -Inf; here -Inf - i pi, as numeric `expint` in Octave. MATLAB itself was not available: checked against its documentation only.
R (`expint` package): order truncated; NaN where the manual excludes the argument (x = 0 for E1, Ei, E_0; x < 0 for orders above 2). `scale` for Ei: the manual's one text says e^x, for a function defined as -E1(-x); here e^-x Ei(x). The package was not available on the VM: checked against the manual only.

## Checking
`check/` encloses the value in ball arithmetic by the power series at enough bits (|z| <= 800) or the asymptotic series with the bounds of DLMF 6.12(i) and 6.12(ii), and refuses what is certainly wrong by more than the tolerance given. It judges by the modulus of the error, never a single part: it accepts ei_c(-640 + i) with the real part set to 0, so it can't see such a fault (the test `fourth_review_findings` does), nor a breach of the bound for parts. For E_p it goes to |z| = 2000 (Re z <= 1200), -20000 <= p <= 4e18, overflowed parts included. It answers Unknown beyond that, and for Ei(x), x > 720, beyond |z| = 800 (so for `ei_scaled` and `ep_scaled` there); those points were compared with mpmath only.

## Not done
- Scaled complex functions; E_p for complex p; E_p for p < -10000; E_p where it is given up (the table above).
- `gammainc` of R's package: not an integral of this family.
- Float32 kernels.
