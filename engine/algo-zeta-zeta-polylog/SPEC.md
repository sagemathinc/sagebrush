# spf.zeta-polylog: zeta(s), zeta(s) - 1, the Hurwitz zeta function, the polylogarithm and Lerch's Phi in simple cases

## User calls served
| call | here | notes |
|---|---|---|
| SciPy `zeta(x)`, `zeta(x, q)` | `scipy::zeta(x, None)`, `scipy::zeta(x, Some(q))` | real x only: SciPy's complex x is not done |
| SciPy `zetac(x)` | `scipy::zetac` = `zetac` | |
| MATLAB `zeta(z)`, `hurwitzZeta(s, a)` | `matlab::zeta`, `matlab::hurwitz_zeta` | real arguments; no derivatives (`zeta(n, z)`, `hurwitzZeta(n, s, a)`) |
| MATLAB `polylog(n, x)` | `matlab::polylog(n, x)` for real x, `polylog(s, z)` for complex z | real order n, integer or not |
| mpmath-style `polylog(s, z)` | `polylog(s, C64)`, `polylog_real(s, x)` | |
| mpmath-style `lerchphi(z, s, a)`, real s, a > 0 | `lerch_phi(z, s, a)` | an `Option`: `None` outside the cases below |
| R: zeta and Hurwitz zeta of packages, the zeta distribution | `zeta`, `zetac`, `hurwitz_zeta` | base R has no such function |

Bose-Einstein and Fermi-Dirac integrals are polylogarithms (DLMF 25.12.14 to 25.12.16): G_j(x) = Li_(j+1)(e^x), F_j(x) = -Li_(j+1)(-e^x).

Arrays, broadcasting and single precision are the caller's. Results are the same on every machine: only + - * / and sqrt of doubles are used.

What this adds to the engine, by the docstrings of `lib/_special.py` in our source of Dec 24, 2026: `zeta` there takes real and complex s, `hurwitz_zeta` q > 0 and s > -1 or an integer s >= -200, `polylog` integer orders from -20 to 100, `zetac` real s; the largest relative errors stated there are 2.2e-14 (4e-13 near s = -260), 2.4e-14 and 2e-14 (1e-13 at order -20), more next to zeros. `lib/scipy/special.py` has a native kernel for real zeta(x) and zeta(x, q). `ball` has Li_2 of a real argument. New here: Li_s for real orders and for integer orders beyond that range, zeta(s, q) for every real s and, at integer s, for q < 0, Lerch's Phi, and the error bounds below. Complex s is only there.

## Definitions
- zeta(s) = sum over n >= 1 of n^-s for s > 1, continued to real s != 1.
- zeta(s, q) = sum over k >= 0 of (q+k)^-s for s > 1, continued in s. For q > 0 all real s != 1 are covered. For q < 0 the terms with q + k < 0 are kept as they are, which is real only for an integer s: `NaN` for any other s. For integers s <= 0 this is -B_(1-s)(q)/(1-s), a polynomial in q. At q = 0 and s < 0 the term 0^-s is 0.
- Li_s(z) = sum over k >= 1 of z^k k^-s for |z| < 1, continued to the plane cut along [1, oo). For x > 1, `polylog(s, x + 0i)` is the limit from above and `x - 0i` (a negative zero) the one from below; they are conjugates, with the imaginary parts +-pi (log x)^(s-1)/Gamma(s).
- Lerch's Phi(z, s, a) = sum over k >= 0 of z^k (k+a)^-s for |z| < 1, continued in z as Li_s is. `lerch_phi` has real s, a > 0, and these z:
  - |z| <= 1/2, a other than 1. `None` if the terms cancel so far that the estimate of the error (Rounding) exceeds 2^-54 |Phi|: from about s = -20 on, for z not near the positive axis, where the terms are some 2^35 to 2^42 times the value. Also `None` if 5000 terms are not enough: the ratio of two terms, |z| (1 + 1/(k+a))^-s, must have fallen below 3/4 by then (s below about -2000, and a not large against |s|).
  - z = -1, any a: s >= -1000, and below that only a so large that Boole's formula holds at a: a > 1.81 |s| for s near -1000, and the factor grows slowly, like log |s| (1.85 at -10^4, 2.02 at -10^6, 2.52 at -10^12, 9.84 at -10^100).
  - z = 1: zeta(s, a) for s > 1, and inf for s <= 1, the limit as z -> 1 (mpmath continues zeta there).
  - a = 1, any z: for |z| <= 1/2 the same series where it does not give `None`; everywhere else Li_s(z)/z, with the sides of the cut as for Li_s. So there is always a value; s >= -2^40.
  - `None` otherwise: a <= 0, other a with |z| > 1/2, and arguments that are not finite. The rest of Phi is not done.

## Claims
Arguments are exact doubles. u is one unit in the last place of the exact value of the part (real or imaginary) spoken of; f is the function's value; |f| its modulus. Every bound is the rounding to a double plus what the double-double arithmetic may lose.

| function, domain | claimed error of each part |
|---|---|
| 1. zeta(s), zetac(s), all finite s != 1 | 0.51 u, also next to the zeros -2, -4, ... of zeta. zetac next to a point where zeta(s) = 1, s < 0: 0.51 u + 2^-88 |
| 2. zeta(s, q), s > 1, q > 0 | 0.51 u |
| 3. zeta(s, q), -9 < s < 1, q > 0 | 0.51 u + 2^-68 max(1, q^-s, \|f\|) |
| 3a. zeta(s, q), -15 < s <= -9, q > 0 | 0.51 u + 2^-88 max(1, q^-s, \|f\|) |
| 4. zeta(s, q), s <= -15, q > 0 | 0.51 u + 2^-88 M, M = max(\|f\|, q^-s, 2 Gamma(1-s) (2 pi)^(s-1)) |
| 5. zeta(s, q), q < 0, s an integer | s > 1: 0.51 u + 2^-88 M, M = max(\|f\|, r^-s, (1-r)^-s), r = q - floor(q); s <= 0: as 3, 3a and 4 with 1-q for q |
| 6. Li_s(z), outside row 7 | s >= -15: 0.51 u + 2^-85 M. s < -15: 0.51 u + 2^-96 (16 + \|s\|) M. M = max(\|f\|, Z), and for s < 1 also Gamma(1-s) \|log z\|^(s-1). Z = \|z\|, but for \|z\| > 1: 1/\|z\| if s <= 0, and \|log z\|^s/s! if s is an integer, 0 < s <= \|log z\| |
| 7. Li_s(z), s > 0 no integer, \|log z\| >= 6 or (\|z\| >= 4 and s < 16), both limits taken 2^-50 of themselves earlier, as the code compares rounded numbers | 0.51 u + 2^-51 \|f\|; the largest seen is in RESULTS.md (below 2^-57) |
| 8. Phi(z, s, a), \|z\| <= 1/2, a other than 1 | 0.51 u + 2^-54 \|f\|, or `None`: the code adds up an error for each term, with a factor \|s log(k+a)\| (Rounding), and gives a value only if the total is below 2^-54 \|f\| |
| 9. Phi(-1, s, a) | s >= 0: 0.51 u + 2^-88 \|f\|. s <= -9: 0.51 u + 2^-88 M, M = max(\|f\|, a^-s, 2 Gamma(1-s) pi^(s-1)). -9 < s < 0: 0.51 u + 2^-64 M |
| 10. Phi(1, s, a); Phi(z, s, 1), every z, also \|z\| <= 1/2 | row 2; rows 6 and 7, the second term divided by \|z\|, and times sqrt 2 where z is not real; for \|z\| <= 1/2 the second term is the larger of this and row 8's 2^-54 \|f\|. **For \|z\| <= 1/2 this is weaker than row 8 next to zeros**: `lerch_phi(-0.06184002609577732, -12, 1)` is -2.922969725123463e-17, right is -2.92296972501918e-17, where row 8 gives `None` for a one ulp off 1 |

- So the modulus of Li_s(z) has an error below 4 eps = 2^-50 of itself except next to a zero of the function, where the bound is absolute in the sense of rows 3 to 6 and 9. How near, by the claims (the second term is above (4 - 0.51) 2^-52 |f| there, and a complex value has it in both parts): zeta(s, q) can have more than 4 eps only where |f| < 2^-17.8 max(1, q^-s) for -9 < s < 1, Phi(-1, s, a) only where |f| < 2^-13.8 M for -9 < s < 0, Li_s for s < -15 only where |f| < 2^-45.3 (16 + |s|) M, and everything else only where |f| < 2^-34.3 M. For Phi(z, s, 1) it is as for Li_s, with |z f| for |f| and limits sqrt 2 times as large.
- **A part of Li_s(z) or Phi(z, s, a) that is far smaller than the other can have no right digit and the wrong sign**, and nothing in the result shows it. `polylog(90.5, 500i)` returns the real part +2.2001e-16; right is -1.42799e-22. The imaginary part is 500, so the error is 2^-61 of the modulus and inside row 7. `polylog(60.5, 1000 + 1e-20i)` returns the imaginary part -1.5171e-15 for +1e-20. The doc comments of `polylog`, `lerch_phi` and `matlab::polylog` say this too. So no bound in ulps is claimed for such a part: among parts above 2^-30 |f| the largest error seen is 6.5 million of the part's own ulps (row 7, 2^-58 |f|), while the modulus was right to 0.51 of 2^-52 |f| at the same points. Better than that are the parts that vanish on the real axis: for |y| < 2^-120 |x|, and for x < 0 as soon as |y| < 2^-37 |x|/(1 + |s|), the imaginary part is computed as y Li_(s-1)(x)/x, and its second term is |y/x| times that of Li_(s-1)(x), plus 2^-70 |y/x| M' for x < 0, M' being the M of row 6 for s-1 (proof: Beside the negative axis; there also what is added for s < -2^12 where s-1 is no double). Next to a zero of Li_(s-1), where the part is far smaller than |y/x| M', that is again no bound relative to the part: the imaginary part of `polylog(-8, -1.6447439048503116 - 1.7716914491360633e-12i)` is returned as 3.0015387e-27, and 3.0015538e-27 is right (there |y| is just above the limit just named, and the general method gives the part, with row 6). So are the parts of the term Gamma(1-s) (-log z)^(s-1), which is nearly all of the value next to z = 1 and for s far below 0: where one of them vanishes on the cut (half-integer s) or straight above z = 1 (integer s), it is relatively accurate next to it, with an exponent of its own, so that it neither underflows nor is lost beside a part that overflows (both happened before round 1, RESULTS.md). On the cut at half-integer s < 0 the real part, which has nothing of that term, was measured right to 2^-53 of itself however large the imaginary part is.
- `NaN` is returned for a finite argument only as the domain says: Hurwitz's zeta function for q < 0 and s no integer; `polylog_real` for x > 1; `polylog` for s < -2^40 unless 0 < x < 1, y = 0 (the value overflows or its phase is lost), or the limits z = 0, z infinite; and in row 7 if the error estimate exceeds 2^-51 |f| (never seen).
- A part that overflows is an infinity, of the right sign if the part is above the second term of its claim. **Where that term itself overflows, so M above about 2^1110 (s < -250), the claim says nothing about a part that is smaller than it: such a part may come back infinite, of either sign, where the exact one is finite or 0, and finite or 0 where the exact one is infinite.** Up to round 2 this happened for whole s < 0 on two lines, z = -1 + iy and z = x +- i for tiny x and y, where a part vanishes; there it is now computed from its leading term or with exact angles (Beside -1; (I)). Next to the other zeros of a part the value at a double is typically 2^-53 M or more, far above the second term. Up to round 3 it also happened for Phi(-1, s, a), s <= -9, where the first term of the sum for s <= -9 vanishes (z = -1). No case is known now; RESULTS.md says what was compared.
- On the negative axis only Li_s(-1) has zeros at doubles, for even s < 0, and they are returned as 0. A part that underflows is a zero or a subnormal (0.51 of the subnormal spacing).
- Beyond the ranges tested for the values (below) almost every value is an infinity or 0, and its sign is decided apart: for zeta(s, q) see Odd s and q < 0, and The sign for s < -10^11; for Phi with |z| <= 1/2 see (S) in Lerch's Phi.
- No argument panics, and the work is bounded (Cost).

**Proved:** the remainders after the series are cut off (Remainders). **Measured, not proved:** the rounding errors, that is the second terms and the 0.51. The second terms come from a model of the double-double steps (Rounding), whose constants are estimates, and were tested by hill climbing on the double-double before its last rounding (RESULTS.md).

**Ranges tested** (at least 10^5 points each in rounds 1 and 2 together, unless RESULTS.md says otherwise): zeta, zetac: -270 <= s <= 1100. Hurwitz: -1200 <= s <= 10^13 (beyond that only signs and zeros), q from the subnormals to 10^300, and -10^4 <= q < 0. Li_s: -160 <= s <= 140, |z| from 10^-308 to 10^300; more thinly -10^4 <= s <= 3200. Phi: |z| <= 1/2, -250 <= s <= 200, a from 10^-300 to 10^18; z = -1, -900 <= s <= 10^6, a from 10^-300 to 10^17. Larger |s| rests on the formulas and on single values in `tests/special.rs`.

## Regions and methods
All in double-double (hi + lo, 106 bits), with an exponent kept apart where a factor may leave the range.

| region | method |
|---|---|
| zeta, s >= -1 | 1 + zeta(s, 2), the next rows |
| zeta, s < -1 | reflection, DLMF 25.4.2: 2 (2 pi)^(s-1) sin(pi s/2) Gamma(1-s) zeta(1-s), with s/4 reduced exactly; overflows for s < -10^4 |
| zeta(s, q), q > 0, s > -15 | the sum to N terms, then Euler and Maclaurin's formula (E) at w = q + N, N the least with w as Remainders asks; for s > 1 the sum alone once the rest is below 2^-110 of it |
| zeta(s, q), s <= -15, q >= 0.8 \|s\| and w = q as Remainders asks | (E) at q |
| zeta(s, q), s <= -15, smaller q; and -15 < s <= -9 where the row before gives less than max(1, q^-s)/2, which is next to its zeros in q | with q = q0 + m, 0 < q0 <= 1: Hurwitz's formula (DLMF 25.11.9) at q0, less the powers (q-1)^-s, (q-2)^-s, ..., q0^-s |
| zeta(s, 1/2), s < 1 | (2^s - 1) zeta(s) |
| zeta(s, q), 0 < \|q\| < 2^-60, s <= -1/2 | q^-s + zeta(s) - s q zeta(s+1) |
| zeta(s, q), q < 0, integer s | s <= 0: (-1)^(1-s) zeta(s, 1-q). s > 1, m = ceil(-q), r = q + m: zeta(s, r) + (-1)^s (zeta(s, 1-r) - zeta(s, 1-q)); for r = 1/2 and odd s the first two cancel exactly and are left out; for other q and odd s > 2^43 an infinity with the sign of 1/2 - r |
| Li_s, s = 1, 0, -1 | -log(1-z), z/(1-z), z/(1-z)^2; for s = 0, -1 at z = 1 + iy: -1 + i/y, -1/y^2 - i/y |
| Li_s, s >= 110 + 3 max(0, L), L = floor(log2 max(\|x\|, \|y\|)) + 3/2 | z + z^2 2^-s |
| Li_s, p = 1 - s >= 16, mu = log z, m = \|Re mu\|: p log(\|mu\|/m) > 3 for \|z\| < 1, p/2 log(1 + pi^2/m^2) > 3 for \|z\| >= 1; or p/2 log(1 + 4 pi^2/m^2) > 120 | images (I) |
| other Li_s, p > 2, with mu = log z, m = \|Re mu\|: \|mu\| + m < 2 pi and p log(\|mu\|/m) > 4 | the series about z = 1 (A) |
| other Li_s, \|z\| <= 1/4 | the defining series |
| other Li_s, \|mu\| < 6, but not (\|z\| >= 4 and s < 16); mu = log z | the series about z = 1 (A) |
| the rest | inversion (V) |
| on the cut | the imaginary part is pi (log x)^(s-1)/Gamma(s) itself |
| \|y\| < 2^-120 \|x\|; for x < 0: \|y\| < 2^-36 2^e/(1 + \|s\|), 2^e <= \|x\| < 2^(e+1) | f(x) + i y f'(x), f'(x) = Li_(s-1)(x)/x. For 0 < x < 1 the imaginary part is taken at y 2^k near 2^-120 \|x\| and divided by 2^k. For x < 0, if s - 1 is no double, Li_(s-1)(x) comes from the nearest double and a central difference in s |
| z = -1 + iy, whole s < 0, \|y\| < 2^-36/(1 + \|s\|) | even s: the real part is y^2/2 Li_(s-1)(-1); odd s: the imaginary part is -y^3/2 Li_(s-2)(-1); the other part as in the row before |

Li_s is computed for y >= 0; the lower half plane is the conjugate.

**(E) Euler and Maclaurin's formula** (DLMF 25.11.7 and 25.11.28, 2.10.1; Johansson 2015, section 2). For w > 0
zeta(s, w) = w^(1-s)/(s-1) + w^-s/2 + sum over k = 1..24 of B_2k/(2k)! (s)_(2k-1) w^(1-s-2k) + R.

**Hurwitz's formula.** For p = 1 - s >= 10 and 0 < q <= 1: zeta(s, q) = 2 Gamma(p) (2 pi)^-p sum over n >= 1 of n^-p cos(pi p/2 - 2 pi n q); terms until n^-p < 2^-112 of the sum for p >= 16 (at most 128), until n^-p < 2^-100 for 10 <= p < 16 (at most 1024; the rest is below n/(p-1) times that).

**(I)** Li_s(e^mu) = Gamma(1-s) sum over all integers k of (2 pi i k - mu)^(s-1), s < 0: DLMF 25.12.13 with the sums for zeta written out. The terms k and -k are added together; the sum stops when they are below 2^-110 of the first, k = 0, which is the largest because 0 <= Im mu <= pi, and of the one for k = 1, which matters where a part of the first vanishes. For x > 1 on the cut the terms k and -k are conjugate. For |z| = 1 every 2 pi i k - mu is imaginary, so for a whole s the same part of every term is 0: the real one for even s, the imaginary one for odd s. For whole s and |log|z|| < 2^-20 every term therefore has its angle reduced as the next paragraph says, and that part is 0 at z = +-i, and next to |z| = 1, where it is proportional to log|z|, about as accurate as log|z| is: that has an error of some 2^-104, so for z next to the circle but not on it the part can be off by 2^-104/|log|z|| of itself (the most seen is 2^-47, RESULTS.md). At z = x +- i with |x| < 10^-120, log|z| = x^2/2 is kept with an exponent of its own, as it may underflow.

**The first term's angle.** In (I) and (A), arg(-mu) = -c pi/2 - d with c = 2 for Re mu >= Im mu, 0 for -Re mu >= Im mu, 1 between, and d = +-atan of the smaller part of mu over the larger, relatively accurate. For the other terms of (I) the same is done with mu - 2 pi i k, or its conjugate, for mu. The angle c pi (s-1)/2 is reduced exactly, and the sine of d (s-1) is relatively accurate as long as it is small. At z = 1 + iy with y < 2^-400, d = y/2 is used, where Re mu = y^2/2 underflows.

**Why three methods for s < -1.** Next to the negative axis the series in z and, for |z| > 1, inversion with it lose the factor (|mu|/m)^p to cancellation: their sums have the size Gamma(p) m^-p, the value Gamma(p) |mu|^-p. (A) loses (|mu|/(2 pi - |mu|))^p. (I) loses nothing but is too slow for small p. For |z| < 1 the rule asks for the loss at the angle of z, because beside the positive axis, where nothing is lost, only the series give the small imaginary part relatively accurately; for |z| > 1 it asks for the loss at the negative axis, because beside the cut only the images give a small real part so. The rules above keep the loss below e^3 for p >= 16 and, for p < 16, (5/3)^16 = 2^12 or e^4.

**(A)** DLMF 25.12.12: Li_s(e^mu) = Gamma(1-s) (-mu)^(s-1) + sum over n >= 0 of zeta(s-n) mu^n/n!, |mu| < 2 pi. The zetas share their powers: for s - n > -1 all are (E) at w = 14 from the same j^-(s-n), and from there on the reflection formula (25.4.1) turns them into zeta(m), m = 1 - s + n >= 2, with a factor that changes by m/(2 pi) from term to term.

*s next to a positive integer k, |e| <= 1/2 with s = k + e.* Gamma(1-s) (-mu)^(s-1) and zeta(1+e) mu^(k-1)/(k-1)! have poles at e = 0 that cancel. Since Gamma(1-s) = (-1)^k Gamma(1-e)/(e prod over 0 < j < k of (j+e)), their sum is mu^(k-1)/(k-1)! times
[zeta(1+e) - 1/e] - (exp(e h) - 1)/e, h = log(-mu) + (log Gamma(1-e) - sum over 0 < j < k of log(1 + e/j))/e.
The first bracket is computed by (E) with the pole taken out: sum over j < 14 of j^(-1-e) + (14^-e - 1)/e + 14^(-1-e) (1/2 + ...). exp - 1 and log(1 + .) are relatively accurate, so nothing is lost for any e, also e = 2^-52 or e = 0, where h = log(-mu) + gamma - H_(k-1). This is used for every s >= 1/2.

**(V)** For an integer s >= 1 (from DLMF 25.12.13 and 25.11.14): Li_s(z) + (-1)^s Li_s(1/z) = -2 sum over 0 <= 2k <= s of eta(2k) log(-z)^(s-2k)/(s-2k)!, eta(0) = 1/2; for an integer s <= 0 the right side is 0 (s = 0 apart). For other s: Li_s(z) = e^(i pi s/2) H/Gamma(s+1) - e^(i pi s) Li_s(1/z), H = s (2 pi)^s zeta(1-s, mu/(2 pi i)), the last by (E) at v + 2 pi n, v = -i mu, in powers of v so that no 2 pi appears: H = 2 pi s sum over j < n of (v + 2 pi j)^(s-1) - V^s + s (pi V^(s-1) + sum of 2 (-1)^(k+1) zeta(2k) (1-s)_(2k-1) V^(s-2k)), V = v + 2 pi n. For s < 0, n is as Remainders asks. For s > 0 the series is asymptotic only, and a large n makes the terms cancel: |V|^s/Gamma(s+1) can be e^(|V| - Re mu) times the value. So n <= 12 and the number of terms are chosen for the least value of max(remainder bound, 2^-98 times the largest term). Bound and loss balance near |V| = 35, which leaves about 2^-57 at the worst, |mu| = 6: that is claim 7.

**Lerch's Phi.** |z| <= 1/2: the series; the terms from k = 1 on are summed apart, so that the imaginary part is accurate next to a large first term.

(S) For s < 0 and a^-s > e^(10^12) the terms are taken relative to a^-s, as z^k exp(-s log(1 + k/a)), and the result is multiplied by a power of two that overflows. A power with |s log w| > 10^13 has no order any more (`exp_times` returns 2^(+-2^46) for all of them), and this keeps it: a value is given only if the ratio |z| (1 + 1/w)^p, p = -s, is below 3/4 at some w <= a + 5001, so p log(1 + 1/w) < log(3/4) - log|z| < 745, p < 745 (w + 1) <= 745 (a + 5002), and then p log(1 + k/a) <= p k/a is below 10^7 for all terms if a > 10^6; for a <= 10^6 already p |log(a+k)| < 10^12. The same estimate shows that where the terms are not taken so, none of a value's powers for s < 0 is beyond 10^13. For s > 0 such a power is an infinity (a < 1, the first term alone, the others being below 1) or a zero, and nothing depends on the order of the zeros.

a = 1, where the series gives `None`: Li_s(z)/z. If the two parts of Li_s(z), which are not rounded before, have errors of at most E, the second term of row 6 or 7, then those of (d1 + i d2) conj(z)/|z|^2 are at most E (|x| + |y|)/|z|^2 <= sqrt 2 E/|z|, and E/|z| if y = 0. The quotient itself adds some 2^-100 of |Li_s(z)/z| <= M/|z|, for which row 6 has room. For |z| <= 1/2 a value that the series does give has the error of row 8, 2^-54 |f|, which can be more: for s < -15 and next to a zero of one part, where |f| is the size of the other. `lerch_phi(-0.2214104496052093 + 0.009790088316171426i, -16, 1)` has the imaginary part -1.0312936950257276e-11, and -1.0312936953193882e-11 is right. So row 10 has the larger of the two there. Row 8 alone can't hold for these points: next to a zero |f| is small, and M/|z| is not.

z = -1: with p = 1 - s,
- (B) Boole's formula (DLMF 24.17.1 and 24.17.2 for x^-s, with 24.4.26): Phi(-1, s, w) = w^-s (1/2 + sum over k = 1..24 of (4^k - 1) B_2k/(2k)! (s)_(2k-1) w^(1-2k)) + R, after the terms (-1)^k (a+k)^-s below w. w/2 is as Remainders asks for (E).
- s <= -9 and a below that range: Phi(-1, s, a0) = 2 Gamma(p) sum over odd n of (pi n)^-p cos(pi p/2 - pi n a0), 0 < a0 <= 1, a = a0 + m, less the powers between. It is 2^-s (zeta(s, a0/2) - zeta(s, (a0+1)/2)) with Hurwitz's formula, where the even n cancel and the odd ones double. At most 600 terms. With x = s/2 + n a0 the cosine is sin(pi x); s/4 less a whole number is exact and a0 is one double or, for a > 1, the exact a - m, so the sine is 0 where it should be and relatively accurate next to such a point. The sum stops when n^-p is below 2^-101 times its value for the first n whose sine is not 0. Where the sine of n = 1 is tiny but not 0 the count is still from n = 1, so for p from about 64 on the term n = 3 can be left out although it is up to some 2^-47 of the value: at s = -64.000244140625, a = 0.00012207031249999999 the result is off by 1.8e-15 of itself. That is 2^-113 M, and claim 9 has 2^-88 M. If n = 1 vanishes, that is n = 3: 3^-p is all there is of `lerch_phi(-1, -300.5, 0.25)`, 1.9 10^322. If both vanish, 2 a0 is whole, all terms are 0, and only the powers are left.
- a < 2^-60, s <= -1/2: a^-s - eta(s) + s a eta(s+1), eta(s) = (1 - 2^(1-s)) zeta(s). a = 1, s < 0: eta(s). a = 1/2 and odd s < 0: 0, as Phi(-1, -n, a) = E_n(a)/2 is there (24.4.28).

### Odd s and q < 0
For odd s > 1, q < 0 no integer, m = ceil(-q) and r = q + m, zeta(s, q) = sum over k >= 0 of (r+k)^-s - sum over j < m of (1-r+j)^-s. Let g < G be r and 1 - r in order. As q is a double and not in Z + 1/2, |r - 1/2| >= 2^-54, so g/G < 1 - 2^-53, and for s > 2^43 the difference g^-s - G^-s is at least g^-s (1 - e^(-2^-10)) > 2^(s-11). All other terms are at most 2 (1 + 2^-s + 3^-s + ...) < 4 together. So the value is an infinity, positive if r < 1/2 and negative if r > 1/2. For s <= 2^43 the code adds the powers: G^-s has s log(1/G) <= s log 2 < 6.2 10^12, below the limit of `exp_times`, so at most g^-s is beyond it, and the order is right. For even s all terms are positive. (Every double from 2^53 on is an even integer.)

### The sign for s < -10^11
With p = -s, q = q0 + m, 0 < q0 <= 1: zeta(s, q) = H - S, H = 2 Gamma(p+1) (2 pi)^(-p-1) f, f = sum of n^(-p-1) sin(pi s/2 + 2 pi n q0), S = (q-1)^p + ... + q0^p. All are beyond the doubles or below them, and the first n whose sine is not 0 decides the sign of f: n = 1, or n = 2 where s/2 + 2 q0 is whole, as for odd s and q0 = 1/4 or 3/4, or for s = -10^11 - 1/2 and q0 = 1/8; if n = 1 and n = 2 both vanish, s is even, q0 is 1/2 or 1, f = 0 and only -S is left. For f < 0 the value is -inf. For f > 0 the code compares logarithms: with phi the sine,
log(H/S) = p (log p - 1 - log(2 pi n) - log(q-1)) + log(2 pi p)/2 - log(2 pi n) + log 2 + log phi + 1/(12p) + log(1 - e^(-p/(q-1))),
from Stirling's formula and S = (q-1)^p/(1 - e^(-p/(q-1))) but for a factor 1 + O(1/p). What follows the first product is below 1500 in size (phi >= 2^-1074 or so, p < 2^1024), so where the first bracket is above 10^-6 in size, it decides, as p > 10^11. Otherwise q-1 is about p/(2 pi e n), and the sum is evaluated in double-double. There p < 2^58, as for larger p such a q is a whole number and f = 0, so p times the error of the bracket, some 2^-100, is below 2^-42. A tie closer than about 10^-11 is not resolved. (Up to round 2 the terms after the first product were left out, which gave the wrong sign for q within about 1 of that place.)

### Beside the negative axis
x < 0, |y| < 2^-36 2^e/(1 + |s|) with 2^e <= |x| < 2^(e+1), as the code asks (every y below 2^-37 |x|/(1 + |s|) is such), so t = |y/x| <= 2^-36/(1 + |s|); f = Li_s. By Taylor's formula with the remainder as an integral, Im f(x + iy) = y f'(x) - R, |R| <= |y|^3/6 max |f'''| on the segment from x to x + iy, and with z d/dz Li_s = Li_(s-1): z^3 f''' = Li_(s-3) - 3 Li_(s-2) + 2 Li_(s-1). Let s' = s - 1, p = 1 - s', a = |log x| (with the pi i), G = Gamma(p) a^-p, and M' as in row 6 for s', so that M' >= |Li_(s')(x)|, and M' >= G if s' < 1. The bounds below are for z = x; on the segment they change by factors 1 + 2^-35 only.
- (I) has 2 Gamma(P) times the sum over k >= 0 of |log|x| + (2k+1) pi i|^-P as a bound for order 1 - P, and for P >= 2 the sum is at most a^-P (1 + integral over k >= 0 of dk/(1 + 4 pi^2 k^2/a^2)) = a^-P (1 + a/4). With P = p + 1 and p + 2 and a >= pi: |Li_(s-2)| <= 2 p (1/pi + 1/4) G < 1.14 p G for p >= 1, and |Li_(s-3)| <= 2 p (p+1) (1/pi^2 + 1/(4 pi)) G < 0.37 p (p+1) G.
- For order o > 0, -Li_o(x) = 1/Gamma(o) times the integral over v > 0 of v^(o-1)/(e^v/|x| + 1) (DLMF 25.12.11), so |Li_o(x)| <= |x|; by one derivative the same holds for o > -1, and at o = -1 it is |x|/(1-x)^2.
- s <= 0, p = 2 + |s|: |z^3 f'''| <= (0.37 p (p+1) + 3.42 p + 2) M' <= 11.1 (1 + |s|)^2 M' (the quotient is largest at s = 0).
- 0 < s < 2, 0 < p < 2: |Li_(s-3)| < 2.3 G; |Li_(s-2)| < 2.3 G for p >= 1, and for p < 1, where s' > 0 is no integer and so Z = |x|, |Li_(s-2)| <= |x| <= M'. In all at most 11.2 M'.
- s >= 2 and Z = |x|: at most 6 M'. s >= 2 with Z = a^n/n!, n = s' <= a a whole number, |x| > 1: the integral, split at v = log|x|, gives |Li_o(x)| <= sum over j <= o of a^j/j! <= (o+1) a^o/o! for whole 0 <= o <= a, so |Li_(n-1)| and |Li_(n-2)| are at most n Z (and |Li_(-1)| <= 1/4), in all (4n + 2) M' < 11 (1 + |s|)^2 M'.

So |R| <= 11.2/6 t^3 (1 + |s|)^2 M' <= 2^-71 t M'. For whole s, and whenever s-1 is a double, that is all. Where it is not, Li_(s-1)(x) = Li_c(x) + (s-1-c) (Li_(c+h)(x) - Li_(c-h)(x))/(2h), c the nearest double, h = max(2^-20, 2^-45 |c|). What this leaves out is an estimate, not a proof: |s-1-c| h^2/6 times the third derivative in the order, which is about (|log(p/a)| + pi)^3 M'. For |s| <= 2^12 it is below 2^-71 M'. For s < -2^12 the case exists only for -2^k < s < 1 - 2^k; there |s-1-c| is up to 2^(k-53), the estimate grows to some 2^-63 M' at k = 20 and 2^-11 M' at k = 40, and it is to be added to the 2^-70 of the claim. No finite value depends on it, only signs: for s < -2^12 the imaginary part there overflows, but for a cosine that is almost 0 (Gamma(1-s') |log z|^(s'-1) |y/x| > e^1400). The signs were compared at 1409 random points (RESULTS.md, Before the merge).

**Beside -1.** Whole s < 0, z = -1 + iy. For even s, Li_s(-1) = Li_(s-2)(-1) = Li_(s-4)(-1) = 0, so f''(-1) = Li_(s-2)(-1) - Li_(s-1)(-1) = -Li_(s-1)(-1) and Re f = y^2/2 Li_(s-1)(-1) + y^4/24 f''''(-1) - ..., f''''(-1) = -6 (Li_(s-3)(-1) + Li_(s-1)(-1)). For odd s, Li_(s-1)(-1) = Li_(s-3)(-1) = 0, so f'(-1) = 0, f'''(-1) = 3 Li_(s-2)(-1) and Im f = -y^3/2 Li_(s-2)(-1) + y^5/120 f^(5)(-1) - ..., f^(5)(-1) = 10 Li_(s-4)(-1) + 50 Li_(s-2)(-1). As |Li_(-n-2)(-1)/Li_(-n)(-1)| < (n+1)(n+2)/pi^2 (n odd; from Li_(-n)(-1) = -(1 - 2^(1+n)) zeta(-n) and 25.4.1), the second terms are below y^2 (1+|s|)^2 <= 2^-72 of the first, and what follows is smaller still. So both parts are relatively accurate there.

### Remainders
For real s with s + 47 > 0 the remainder of (E) after k = 24 is minus the integral of B_48({t})/48! (s)_48 (w+t)^(-s-48) over t >= 0 (2.10.1). As |B_48({t})| <= |B_48| and |B_48|/48! < 2.01 (2 pi)^-48, |R| <= 2.01 (2 pi)^-48 |(s)_48| w^(-s-47)/(s+47). The code asks w^47 >= 2^108 prod over j < 48 of |s+j|/(2 pi), so |R| < 2.01 2^-108 w^-s/(s+47): below 2^-107 w^-s for s > -45, and for s > -15 below 2^-111 w^-s. Between, 2.01/(s+47) is not bounded, but there the code uses (E) only for w = q >= 0.8 |s| > 36, where w^47 is 2^40 times what the condition asks. For s <= -47 more terms are needed for a convergent remainder: take K' terms with 2K' > 2 - s. While |s+j| <= |s| each pair of factors is at most (|s|/(2 pi w))^2 <= 4.92^-2 of the one before for |s| > 900 (there the code asks w >= 4.92 (1 + 0.016 log2 t) t, t = (|s|+24)/(2 pi)), and for 47 < |s| <= 900 the condition on w^47 gives the same with a smaller ratio, as |s+j| falls with j; so the terms left out add up to less than 1.1 of the first of them, which is below 2^-110 w^-s, and the remainder after K' terms is far below. For s > 900 the same count holds with the factor (1 + 0.016 log2 t) for the growth of s + j.

In (B) the periodic function is Euler's, |E_47|/47! < 4.01 pi^-48 (DLMF 24.8.5), so |R| <= 2.01 pi^-48 |(s)_48| w^(-s-47)/(s+47), and the condition on w/2 gives below 4.02 2^-108 w^-s/(s+47). For s <= -47 and |s| > 900 the count of (E) holds with w/2 for w.

In (V), V = b - i m with b, m >= 0, so |V + t|^2 >= |V|^2 + t^2, and with J = 2K - s >= 1 the remainder is at most 2 J I(J+1) <= 3.2 sqrt(J) times the K-th term, I(a) = int_0^oo (1+t^2)^(-a/2) dt = sqrt(pi)/2 Gamma((a-1)/2)/Gamma(a/2).

In (A), (E) at w = 14 is used for zeta(x), x > -1, and leaves less than 2^-109 (the bound above, evaluated; the largest is at x about 4). The terms with n so large that m = 1 - s + n >= 2 fall by the ratio |mu|/(2 pi) max(1, m/(n+1)), and the sum stops when the rest, as a geometric series, is below 2^-110 of the sum. It may take 1700 terms at |mu| = 6.

The defining series stops when the term is below 2^-112 of the sum and the ratio of the next ones, at most |z| (1 + 1/k)^max(-s, 0), is below 3/4.

z + z^2 2^-s: the third term is below |z|^2 3^-s |z| <= 2^-110 |z| for the s asked.

### Rounding
Not a proof: the constants are the bounds of the steps in `src/dd.rs`, and estimates for exp and log.
- A power w^-s is exp(-s log w). The product s log w is known to about 2^-103 of itself (log, the product and the reduction in exp), and that is an absolute error in the exponent. So **the power has a relative error of 2^-101 + 2^-102 |s log w|**: it grows with |s|. Gamma(p) is exp(p log p - ...), with p log p in the place of s log w. A product in z^k adds 2^-102, an addition 2^-104 of the partial sum.
- A sum has the errors of its terms, so what counts is the size of the terms, not of the value.

Li_s, p = 1 - s > 16. In the images the first term is the largest, so with M >= Gamma(p) |mu|^-p the error is at most 2^-102 (p log p + |p log |mu||) M and small terms. Where the value is finite, p < 2300 and |p log |mu|| is below 710 for |mu| < 1 and below 6.7 p otherwise. In the series and in inversion the terms add up to at most e^3 Gamma(p) |mu|^-p by the rule for the images, and those that count have k near p/m, m = |Re mu|, where p log k < 4 p. Evaluated for 15 <= |s| <= 2200 both stay below 2^-96 (16 + |s|) M, which is row 6. (Before, the rule let e^8 cancel, and the claim had no factor |s|: it broke from s = -314 on.)

Phi, |z| <= 1/2. `series` adds up these errors of its own terms, |t_k| (2^-101 + 2^-102 (|s log(k+a)| + k)) + 2^-104 |partial sum|, and gives `None` if that exceeds 2^-54 |f|. So row 8 holds whatever cancels and for every s, as far as the constants do.

zeta(s, q) and Phi(-1, s, a), s > -9. The sum goes on to w = 9 to 15 for zeta(s, q), twice that for Phi, and its terms and those of (E) or (B) reach w^p/p <= 2^29, or w^-s/2 <= 2^33 times M. With |s log w| <= 26 that is 2^-68 and 2^-64 M: rows 3 and 9. For s <= -9 Hurwitz's formula has no such loss, p log p < 1500 for finite values of zeta(s, q), and 2^-88 M has room for it. For -15 < s <= -9 a value of (E) is kept only where w = q or |f| >= max(1, q^-s)/4, otherwise Hurwitz's formula is used, so nothing cancels in row 3a either. (It had 2^-57 |f| for no reason.)

Li_s, s >= -15. What cancels in the series, in (A) and in inversion is at most (5/3)^16 = 2^12 (Why three methods), next to the negative axis with |mu| + m = 2 pi and s near -15. The terms that count have k near 7, so an error of 2^-97 each: 2^-85 M in all. For s > 0 the terms of (A) reach e^|mu| < 2^9, and the powers that count have |s log w| < 750. There is no factor |s| because it is bounded.

Li_s, row 7. The choice of n in (V) takes 2^-98 for the error of a power, where this model has up to 2^-93.4 (s near 110, |V| near 35). So what it holds to be 2^-57 may be 2^-52.4, which row 7, 2^-51 |f|, still has room for.

zetac next to zeta(s) = 1: finite values of zeta have s > -270, so p log p + p log(2 pi) < 2100 in the reflection formula and an error of 2^-90.7: row 1 has 2^-88.

## Special values
SciPy's column was run on 1.18.1. mpmath's was run on 1.3.0. MATLAB's documentation gives no value at the poles.

| | here | SciPy | other |
|---|---|---|---|
| zeta(1), zetac(1) | inf | inf | mpmath: ValueError |
| zeta(inf), zeta(-inf) | 1, nan | 1, nan | |
| zeta(s) where it overflows (from about s = -260 on) | +-inf, the sign of sin(pi s/2); 0 at even s | the same | |
| zeta(1, q), any q, also nan | inf (nan for q = nan or -inf, or for q < 0 no integer: inf) ; `scipy::zeta`: inf always | inf | |
| zeta(x, q), x < 1 | the continuation; `scipy::zeta`: nan | nan | |
| q = 0, -1, -2, ..., s > 0 an integer | inf | inf | |
| q = -1, -2, ..., s > 1 no integer | nan; `scipy::zeta`: inf | inf | |
| other q < 0, s no integer | nan | nan | |
| zeta(inf, q) | 0 for q > 1, 1 at 1, inf for 0 <= q < 1, nan for q < 0; `scipy::zeta(inf, -n)`: inf | nan at q = 2, 0 at q = inf, 1 at 1, inf at 0.5, -0.5 and -1 | |
| zeta(s, inf) | 0 for s > 1, -inf for s < 1 | 0 for s > 1 | |
| zeta(s, -inf) | nan; `scipy::zeta`: inf | inf | |
| Li_s(0) | z itself, with its signs | | |
| Li_s(1) | zeta(s) for s > 1, inf for s <= 1; the imaginary part is z's zero | | mpmath: -0.5 for s = 0, zeta(s) for s < 0, ValueError for s = 1. The limit is infinite |
| Li_s(x), x > 1 | the side by the sign of the zero; `matlab::polylog`: from below | | mpmath: from below. MATLAB's documentation has polylog(-0.2i, 2.5) = -2.5030 + 0.3958i, which is the value from below |
| z infinite, 0 < s < oo | -inf, and the limit (pi - arg z) log\|z\|^(s-1)/Gamma(s) for the imaginary part: inf for s > 1, pi - arg z for s = 1, 0 for s < 1 | | mpmath: -inf + nan i for s = 2 |
| z infinite, s = 0, s < 0 | -1, 0; the zeros for no integer s < 0 have the signs of -1/Gamma(s+1) and 1/Gamma(s) | | |
| s = inf, s = -inf | z for finite z; inf for 0 < x < 1, y = 0, nan otherwise | | |
| any other nan | nan (both parts) | nan; inf for `zeta(nan, q)` at q = 0, -1, -2, ... | |

On the real axis below 1 the imaginary part is a zero with the sign of Im z. The limit has that sign for s >= 1; for s < 1 and x < 0 it can have the other, as the sign of Li_(s-1)(x)/x.

## Differences a user could see
- Accuracy: SciPy's zeta and zetac lose digits for s < 0 (all of them next to -2, -4, ...), and its zetac is 0 from s = 127 on, where the value is still 6e-39 (RESULTS.md).
- SciPy's zeta(s, q) is nan for q > 1 and s so large that q^-s is 0 and s q is huge (seen from s = 1e16, and at s = inf), here 0; its zeta(inf, q) is inf for q < 0 no integer, here nan. zeta(nan, -1) is inf there, nan here.
- SciPy's zeta(s, q) for s next to 1 and tiny q leaves out the part 1/(s-1): zeta(1 + 2^-52, 1e-20) = 1.000045e20, SciPy has 1.0e20. For odd s and q next to -n - 1/2 the large terms cancel and SciPy keeps their rounding error: zeta(23, -1.5) = 7.04e-10, SciPy has 2.73e-10.
- `hurwitz_zeta` is the continuation for s < 1, where SciPy has nan.

## Cost
zeta: at most 25 powers and a series of 24 terms. zeta(s, q): for |s| <= 900 at most about 30 powers for s near 0, 0.8 |s| + 80 at most in general, and for s > 900 at most 76 q/s + 2; in Hurwitz's formula at most 128 terms for s <= -15 and 1024 for -15 < s <= -9, where only values next to a zero in q use it. Li_s: at most 1700 terms of about 14 double-double products (|mu| near 6), usually 50 to 200; the series and images at most 10^5 and 10^4 terms by a cap that gives NaN. Phi: 5000 terms by a cap that gives `None`; for z = -1 twice the count of zeta(s, a), or 600 terms and |s| powers. 64 terms between cancel checks where a loop can be long. No allocation. The times are in RESULTS.md: usually 1 to 100 microseconds, much more than SciPy's zeta. The slowest found: zeta(s, q) 1 ms (s near -9), Li_s 0.7 ms for |s| < 3000 and 4 ms for s near -10^6 with |log z| near 650, Phi 10 ms on a busy machine for a = 1 and s near -10^7, where the series gives `None` after 5000 terms and Li_s follows.

## Not done
- Lerch's Phi for a other than 1 with 1/2 < |z|, z not +-1; for a <= 0; and its derivatives.
- Complex s (SciPy's zeta takes it), derivatives in s, and matrices.
- Bose-Einstein and Fermi-Dirac integrals as functions of x = log|z| (e^x must be a double here).
- A fast path in plain doubles.
- A bound relative to each part of Li_s(z), and a proof of the rounding errors.
