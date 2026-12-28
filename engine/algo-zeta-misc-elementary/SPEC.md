# spf.misc-elementary: elementary helper functions that keep their digits where the obvious formula cancels

## User calls served
| call | here |
|---|---|
| SciPy `scipy.special`: `exprel`, `powm1`, `cosm1`, `xlogy`, `xlog1py`, `sindg`, `cosdg`, `tandg`, `cotdg`, `radian`, `round`, `softplus`, `huber`, `pseudo_huber`, `boxcox`, `boxcox1p`, `inv_boxcox`, `inv_boxcox1p`, `gammasgn`, `owens_t`, `diric` | the function of the same name and argument order in the crate root |
| `scipy.special.logsumexp(a)` without `b`, `axis`; `numpy.logaddexp` | `logsumexp`, `logaddexp` |
| `numpy.sinc` = `scipy.special.sinc` | `sinc` |
| log(1+x) - x and log(1 - e^x) (private in SciPy, used by its distributions) | `log1pmx`, `log1mexp` |
| MATLAB `sind`, `cosd`, `tand`, `sinc`, `diric` | module `matlab` |

Base R has `round`, which for zero digits rounds halves to the even integer as here; it has none of the others. `sinpi`, `cospi`, `tanpi` are other functions and are not in this pack. The engine has none of this in Rust: `lib/_matlab.py` has `sind`, `cosd`, `tand` in terms of the platform's sine, `lib/scipy/special.py` has `logsumexp`.

All functions take single doubles (`logsumexp` a slice). Arrays, broadcasting, `axis`, single precision and integer types are the caller's. Only `+ - * /`, `sqrt`, rounding and `%` are used, with exp, log1p, sin, cos of this pack, log and pow of the engine's `sagebrush-glibm`, and `src/dd.rs`. That file takes the tail of a product from a fused multiply-add where the build has one and by splitting elsewhere; both give the same bits for the products formed here (see Pairs), so results are the same on every machine.

## Definitions
All arguments are taken as exact. L = lambda.

| function | value |
|---|---|
| `exprel(x)` | (e^x - 1)/x, 1 at 0 |
| `powm1(x, y)` | x^y - 1 |
| `cosm1(x)` | cos x - 1 |
| `log1pmx(x)` | log(1+x) - x, x >= -1 |
| `log1mexp(x)` | log(1 - e^x), x <= 0 |
| `softplus(x)` | log(1 + e^x) |
| `logaddexp(a, b)`, `logsumexp(a)` | log(e^a + e^b), log of the sum of e^a_i |
| `xlogy(x, y)`, `xlog1py(x, y)` | x log y, x log(1+y); 0 if x = 0 |
| `boxcox(x, L)` | (x^L - 1)/L, log x if L = 0; x >= 0 |
| `boxcox1p(x, L)` | ((1+x)^L - 1)/L, log(1+x) if L = 0; x >= -1 |
| `inv_boxcox(y, L)`, `inv_boxcox1p(y, L)` | (1 + L y)^(1/L), e^y if L = 0; the same less 1; L y >= -1 |
| `huber(d, r)` | r^2/2 if abs r <= d, else d (abs r - d/2); inf if d < 0 |
| `pseudo_huber(d, r)` | d^2 (sqrt(1 + (r/d)^2) - 1); inf if d < 0, 0 if d = 0 |
| `radian(d, m, s)` | (3600 d + 60 m + s) pi/648000 |
| `round(x)` | the nearest integer, halves to the even one |
| `gammasgn(x)` | the sign of Gamma(x) |
| `sindg`, `cosdg`, `tandg`, `cotdg` | sin, cos, tan, cot of pi x/180 |
| `sinc(x)` | sin(pi x)/(pi x), 1 at 0 |
| `diric(x, n)` | sin(n x/2)/(n sin(x/2)), (-1)^(k(n-1)) at x = 2 pi k; n a positive integer |
| `owens_t(h, a)` | T(h, a) = (1/2 pi) times the integral over 0 <= x <= a of e^(-h^2 (1+x^2)/2)/(1+x^2) |

## Claims
eps = 2^-52.

1. **Every finite result is within 4 eps of the true value f, relative, plus 2^-1074** (for the subnormal numbers), on the whole domain, also next to the zeros of f. There is one exception in kind: for `logaddexp` and `logsumexp` the error is at most 4 eps max(abs f, abs m), m the largest argument. Next to their zeros (e^a + e^b near 1) this is an absolute error and the only thing claimed.
2. Exact: `round`, `gammasgn`; all zeros and poles of the degree functions, +-1/2 and +-1 where the sine or cosine of a multiple of 30 or 90 or the tangent of an odd multiple of 45 is that, at every double that is such a multiple; `sinc` at integers (0).
3. Correctly rounded: the degree functions at all multiples of 30 and 45.
4. A result is infinite only if the true value is a pole or above the largest double (less 4 eps of it), and has its sign (at a pole the sign is that of the tables below). A result that underflows is a zero or a subnormal number of the right sign, also in `matlab` (`matlab::sind(-5e-324)` is -0); only the zeros of `cosm1` and `log1pmx` are always +0. For `logaddexp` and `logsumexp` nothing is claimed about the sign of a zero.
5. No argument panics. The work is bounded and does not depend on the arguments, apart from x % 360, whose time grows with the exponent of x (below 1100 steps of one bit), and the length of the list in `logsumexp`.

**Proved** (below): the truncation errors of every series and of the reduction, the exactness in 2 and 3, and the bound for `radian`, `pseudo_huber` and `huber`: a few roundings of positive terms, and in `huber` one difference abs r - d/2 > d/2 of exact terms, rounded once. **Measured, not proved:** that all roundings together stay below 4 eps. RESULTS.md has the largest error seen in each of 171 regions of at least 100000 points each, and where it occurs; the largest seen at all is 3.65 eps, `inv_boxcox1p(5.678041926161399e+307, 1021.0405948145857)`, where L y overflows. Searches uphill found it, and also 3.36 for `boxcox1p` and 3.22 for `owens_t`.

**Range tested:** every argument over all its sizes, 10^-323 to 10^308 (y in `powm1`, L, and n in `diric` too), by itself and in the combinations that RESULTS.md lists. `logsumexp` lists of up to 10^6 numbers; its error analysis (compensated sum) holds for up to 2^24.

**What `check/` covers:** every function for all finite arguments inside its domain. It accepts or refuses a value; only one whose error is almost exactly the tolerance can be left `Undecided` (`cosm1(1e-323)` = 5e-324, where the true value is -4.9e-647). None of the pack's own values was, on all pairs of 56 awkward numbers (`tests/verified.rs`). At the poles of `tandg` and `cotdg` it accepts either infinity, as the wrappers differ; at the other poles (`xlogy`, `xlog1py`, the inverses of Box-Cox) only the one with the right sign. It doesn't cover (`NotCovered`): infinite and NaN arguments; `boxcox` and `powm1` at x = 0, `boxcox1p` and `log1pmx` at -1, `log1mexp` at 0, delta < 0, where the value is a convention that `tests/special.rs` tests; `gammasgn` below -10000. The sign of a zero is checked only where the enclosure of the true value excludes 0, and never for `cosm1`, `log1pmx` and the two sums. Where the true value is below 2^-1074 the enclosure often contains 0, and a zero of the wrong sign is then accepted: -0 for `softplus(-746)`, +0 for `log1mexp(-746)`, -0 for `owens_t(45, 1)`, +0 for `owens_t(45, -1)`. So claim 4 on the sign of an underflow rests on `tests/special.rs`, on `tools/accuracy.py`, which counts a wrong sign as an error, not on `check/`.

## Methods
u = 2^-53. "Exact pair" means head + tail = a b or a + b exactly.

**Pairs.** Where one double is not enough for an argument, it is a head and a tail; the head goes through the function and the tail enters as a first or second order factor 1 + t with abs t < 2^-8. Pairs are formed with `src/dd.rs`, the shared double-word module, copied unchanged: exact sums and products; constant times double (its Algorithm 7) for angles; pair times 2 pi (Algorithm 10) in the reduction in turns; 1 + L y (Algorithm 4) and 1/L (Algorithm 15) in the inverses of Box-Cox. No function is evaluated in pairs throughout. The module's bounds need products whose tail doesn't underflow (above about 2^-969). So below 1e-150 degrees the sine is pi/180 times d with one rounding; in the other places a smaller product or quotient occurs only where its tail doesn't show in the result (h^2 for tiny h in `owens_t`; 1/L for abs L > 2^960, where L y overflows or the power is e^0) or is exactly 0 (x/2 in `cosm1`).

- **exp(x + c).** x = (64 k + j) log(2)/64 + r, abs r < 0.0055, so e^x = 2^k 2^(j/64) e^r; 2^(j/64) is tabulated with its rounding error; Taylor's series (DLMF 4.2.19) for e^r - 1 to r^7, remainder below 2^-74. n log(2)/64 is subtracted in two parts, the first exact. The caller can take 2^k apart, so that a product is rounded once at the end, also where e^x alone would under- or overflow.
- **expm1**: Taylor's series to x^15 for abs x <= 1/2 (remainder below 2^-59 of x), else exp less 1, where at most a factor 1/(1-e^-0.5) = 2.5 of half an ulp of e^x < 1 is lost, or 1.6 of one above 1.
- **log1p**: 1 + x = u + d exactly; log(1+x) = log u + log(1 + d/u), and abs(d/u) <= u makes d/u enough.
- **sine, cosine** of abs t < 0.8 given as head and tail: Taylor (DLMF 4.19.1, 4.19.2) to t^17 and t^18, remainders below 2^-60 of the value; for the cosine what is lost in 1 - t^2/2 is added back.

**Next to a cancellation**
- `exprel`: expm1(x)/x; above 700 the division comes before the scaling by 2^k.
- `powm1`: for x^y between 1/2 and 2, expm1(y log x); elsewhere pow - 1, whose error is at most 2 times that of pow.
- `cosm1`: -2 sin^2(x/2) (DLMF 4.21.21), the sine by the reduction in turns.
- `log1pmx`: for -1/2 <= x <= 1, with s = x/(2+x), log(1+x) = 2(s + s^3/3 + s^5/5 + ...) (DLMF 4.6.4) and 2 s - x = -s x give log(1+x) - x = -s (x - 2 s^2 (1/3 + s^2/5 + ...)). abs s <= 1/3, 17 terms leave less than 2^-56 of the sum. The bracket has no cancellation for x < 0 and less than 0.08 x is taken from x for x > 0. Elsewhere log1p(x) - x, where the value is at least 0.19.
- `logaddexp`, `logsumexp`: m + log(1 + S), S the sum of e^(a_i - m) over the others; a_i - m is an exact pair, and the sum is kept with the errors of its additions. `logsumexp` adds the terms multiplied by 2^200, so that all down to e^-800 are ordinary numbers: where abs m is below 1e-308 the result is S itself, perhaps subnormal, and it is rounded once at the end. What is below e^-800 = 2^-1154 is dropped; 2^64 such terms don't show. log(1 + S) is up to twice as large as the result if m < 0, so with 1 + S = u + d exactly, m + log u is an exact pair and d/u is added to its tail. An estimate, not a proof: half an eps each for the exponentials and for log u, doubled, and the last rounding give about 2.6 eps max(abs f, abs m).
- `boxcox(x, L)`: l = log x, z = L l. If abs z <= 0.7, l (e^z - 1)/z, which is l for z = 0 and needs no case for small L. Else (x^L - 1)/L, with x^L as the square of x^(L/2), divided by L in between, where x^L overflows.
- `boxcox1p`: the same with l = log1p(x). For abs z > 0.7 the power needs 1 + x beyond a double: if abs x > 2^-20, 1 + x = s + d and (1+x)^L = s^L e^(L d/s), where abs L < 2^31 or the power is 0 or infinite, so abs(L d/s) < 2^-22 and the second order term L (d/s)^2/2 is below 2^-70. If abs x <= 2^-20, (1+x)^L = e^(L x) e^(L x (log(1+x)/x - 1)) with L x as an exact pair; the second exponent is below 1500 2^-21.
- `inv_boxcox`: with L y = p + e as an exact pair. If abs p < 2^-20, e^y e^(y (log(1+p)/p - 1)): y is exact, the second exponent small. Else 1 + L y = u + c exactly, up to a relative error of 2 u^2, abs c <= ulp(u)/2, also where L y is next to -1; 1/L = q + q' to 3 u^2; the result is u^q e^(q' log u + q c/u). As L > 2^-20/abs y and abs y < 2^10 where the result is finite and L y small, abs(q c/u) < 2^-22. If L y overflows, the powers of L and y are multiplied.
- `inv_boxcox1p`: E = log(1 + L y)/L from the same parts, expm1(E) for abs E <= 0.7, else the power less 1.
- `pseudo_huber`: with a = abs r: a^2/(1 + sqrt(1 + (a/d)^2)) for a <= d, d a/(d/a + sqrt(1 + (d/a)^2)) for a > d: only positive terms, and no intermediate result overflows that the result does not.
- `radian`: for terms of one sign, pi/180 (d + (m + s/60)/60) of their sizes, and then the sign. For mixed signs, or if that overflows, 3600 d + 60 m + s is formed exactly as an integer multiple of 2^-1074 in 35 words, and its leading 64 bits are rounded once.
- **Degrees.** r = x % 360 (exact), q = the integer nearest r/90, d = r - 90 q: exact, as r and 90 q are multiples of ulp(r) and abs d <= 45. Then sine and cosine of d pi/180 as head and tail; abs d = 30 and 45 are constants.
- `sinc`: r = x - the nearest integer, exact; sine of pi r for abs r <= 1/4, else cosine of pi (1/2 - abs r), 1/2 - abs r being exact.

**Reduction in turns** (`cosm1`, `diric`). The number of turns in t = n x/2 is N 2^e/(2 pi), N the product of the two significands: an exact integer below 2^106. With the first 2560 bits of 1/(2 pi), those bits are dropped whose product with N 2^e is an integer, the next 384 bits are multiplied by N, and the fraction is kept in 384 bits. The bits cut off are worth less than 2^-384, times N less than 2^-278 turns. The fraction less the nearest quarter is exact in integers; its leading 106 bits times 2 pi go as head and tail into the sine or cosine. So the absolute error of the reduced angle is below 2^-275 always; it is a relative error below 2^-60 unless n x/2 is within 2^-193 of a multiple of pi/2. For n = 1 no double comes closer than about 2^-60 (known from the continued fraction of pi; it isn't used beyond this remark). For the 2^128 or so pairs (n, x) one expects 2^-128 to be the closest; that is not proved.
- `diric`: both sines this way; for abs x < 1e-8 the denominator is n x/2. Multiples of 2 pi need no case: no nonzero double is one, and beside them both sines are small and relatively exact. The (-1)^(k(n-1)) comes out by itself.

**Owen's T.** For h >= 0, a > 0 (T is even in h, odd in a):
- c = min(a, 8.75/h) is how far the integral has to go: for a h > 8.75 the rest, from 8.75/h on, is below 2.1e-18 of the whole (computed for h = 5.8 to 40, `tools/gen_tables.py --nodes`).
- If c <= 3/2: Gauss and Legendre's rule with 48 nodes for the even integrand on [-c, c], that is 24 evaluations (method T5 of Patefield and Tandy with more nodes, and the cut). Its error is below 1.8e-18 relative for c <= 3/2 and h c <= 8.75: computed in 50 digits on a grid of h c = 0 to 8.75 and c = 0.01 to 3/2, largest at the corner; it is computed, not proved. All terms are positive. Where the cut applies, the exponentials are constants in the table. h^2 is an exact pair, since its rounding error would be multiplied by up to 745.
- Else a > 3/2 and h < 5.84, and with Q(t) = 1 - Phi(t), k = a h (Owen 1956, quoted as (2) by Patefield and Tandy):
  T(h, a) = [Q(h) + Q(k)]/2 - Q(h) Q(k) - T(k, 1/a), or, for h < 0.67, with P = 1/2 - Q: 1/4 - P(h) P(k) - T(k, 1/a).
  T(k, 1/a) is of the first kind. The terms that are subtracted are at most about half of the first ones. The rounding of k does no harm to first order: for fixed h and 1/a the derivative of the right side in k is 0, since that of T(k, 1/a) is -phi(k) (1/2 - Q(k/a)).
- Q(t): 1/2 - P(t) for t <= 0.8, P by DLMF 7.6.2 (15 positive terms, remainder below 2^-66); 2 T(t, inf) for t >= 5.84; else T(t, 1) = Q (1 - Q)/2 (Owen, quoted as T6 in the paper) is solved for Q = 4 T/(1 + sqrt(1 - 8 T)), whose condition there is at most 1.4.
- For h > 40, T < e^-800 is 0.

## Special values
The crate root returns what SciPy 1.18.1 returned at zeros, poles, infinities and NaN (probed on Dec 23, 2026; `tests/special.rs` has the table), except as listed under Differences. NaN in gives NaN out except where SciPy says otherwise: `powm1(1, nan)` = `powm1(nan, 0)` = 0, `huber(-1, nan)` = `pseudo_huber(-1, nan)` = inf (every delta < 0), `pseudo_huber(0, nan)` = `pseudo_huber(nan, 0)` = 0. `round` gives +0 for negative numbers that round to zero (`round(-0.5)`), as SciPy does, and -0 only for -0.

**Where SciPy and MATLAB disagree**
| | SciPy, crate root | MATLAB, module `matlab` |
|---|---|---|
| sine at 180 + 360 k, x > 0 / x < 0 | -0 / 0 | 0 |
| sine at 360 k and 0 | a zero with the sign of x | 0 |
| cosine at +-(90 + 360 k), k >= 0 | -0 | 0 |
| cosine at +-(270 + 360 k), k >= 0 | 0 | 0 |
| tangent at 180 k | a zero with the sign of x | 0 |
| tangent at odd multiples of 90 | inf | Inf for x > 0, -Inf for x < 0 |
| degree functions at +-inf | 0 | NaN |
| `diric`, n not a positive integer | nan | `Error::Order` |
| `sinc` at nonzero integers | 3.9e-17 and the like; **here 0** | exactly 0 since R2026a |

MATLAB's documentation states only sind(180) = 0, tand(90) = Inf, the definition of diric with its value at 2 pi k and that n is a positive integer, and sinc's exact zeros since R2026a. It does not say what happens at -90, 270 or an infinity, nor any sign of a zero; no MATLAB or Octave was available to ask. For those the column repeats what Sagebrush's present MATLAB layer (`lib/_matlab.py`) does, and NaN at the infinities follows from sin(Inf) = NaN there.

## Differences a user could see
- `sindg`, `cosdg`, `tandg`, `cotdg` in SciPy return 0 above 10^14 ("total loss of precision"), although 360 divides exactly at every size; here the value. sindg(30), cosdg(60) are 0.49999999999999994 in SciPy; here 0.5.
- `cotdg` beside 0: the value, or an infinity with the sign of x where that overflows (`cotdg(1e-300)` = 5.7e301, `cotdg(-5e-324)` = -inf); inf in SciPy for these two.
- `tandg` and `cotdg` beside their other poles, and `cotdg` beside 0: SciPy loses digits, near the pole nearly all. `tandg(90.00000000000001)` = -4031832051015932, SciPy -3530114321217157.5; `cotdg(1.0002046611767357e-14)` = 5728405569083644, SciPy 3530114321217157.5; at angles of two decimals the largest error is 1741 eps (`tandg(270.02)`, `cotdg(359.98)`; all of them from 0.01 to 359.99 were tried).
- `powm1` where the power overflows: inf, or -inf for x < 0 and odd y, as for `powm1(0.5, -inf)`, `powm1(0.5, -1e300)`, `powm1(1e-20, -45)`, `powm1(1e-310, -1)`, `powm1(-1e-300, -3)`; SciPy gives 0 for these (for some other overflows inf).
- `cosm1` and `diric` in SciPy have few or no right digits beside multiples of 2 pi (of 2 pi/n) and at large x; here 4 eps. `diric` there is nan at x = 1.7e308, and returns +-1 whenever sin(x/2) is below a tolerance, here the value.
- `sinc` at integers: 0, not 3.9e-17, and at 1.7e308 not nan. Beside its zeros SciPy loses digits: `sinc(18.999994)` is off by 9e-11 of its value there, and all digits can be wrong closer to an integer.
- `exprel(x)` for 709.79 <= x <= 716.35 is finite here, inf in SciPy.
- `boxcox`, `boxcox1p` and their inverses lose up to about 900 eps in SciPy where the power is large or small, and the inverses all digits where L y is next to -1 or L is next to 0 (subnormal).
- `boxcox(x, L)` where x^L overflows and x^L/L does not: finite here.
- `boxcox(0, L)` = -1/L for every L > 0 and `boxcox(inf, L)` = -1/L for every L < 0, also tiny ones: `boxcox(0, 1e-300)` = -1e300, `boxcox(inf, -1e-300)` = 1e300, and the same in `boxcox1p` at -1 and inf; infinite in SciPy.
- `inv_boxcox1p(y, L)` for tiny L is e^y - 1; SciPy returns y, also for large y (`inv_boxcox1p(1000, 1e-300)` = inf, there 1000).
- `inv_boxcox(-1, 1)` = 0 and the like are the same; for L y < -1 both give nan. The test is on the exact product here, on the rounded one in SciPy: `inv_boxcox(0.001, -1000)` is nan here, as the double 0.001 is above 1/1000, and inf there.
- `powm1(-0.0, -1)` = inf as SciPy, although (-0.0)^-1 = -inf in IEEE arithmetic.
- `pseudo_huber(inf, r)` = r^2/2, the limit, not nan; `pseudo_huber` has no overflow or underflow on the way (SciPy's (r/d)^2 has, and gives inf or nan there: `pseudo_huber(1, 1e300)`, `pseudo_huber(1e300, 1)`).
- `radian` with terms of different signs is exact before the last rounding, and 60 m may overflow (`radian(0, 1.7e308, 0)` = 4.9e304, inf in SciPy).
- `log1pmx(inf)` = -inf (SciPy's private function: nan).
- `owens_t` in SciPy: some values for h above 36 have no right digit. For h from 3 to 36, errors of hundreds of eps were seen for a from 0.001 to 100 (1019 at most in 50000 random points), and far larger ones for smaller a: `owens_t(6, 1e-15)` = 2.4239e-24 is 2.4721e-24 there (2 percent off), `owens_t(30, 1e-10)` is off by 7e7 eps, and for some smaller a no digit is right. Here at most 4 eps, at 3.5 to 5.2 times the time.

## Cost
8 to about 140 ns a call; `owens_t` one to three rules of 24 nodes, 0.4 to 0.8 microseconds. No allocation, no recursion. `logsumexp`: one exponential a term and a cancel check every 4096 terms.

## Not done
- `logsumexp` with weights `b`. Weights b >= 0 don't cancel and would be a simple addition; with signed weights and `return_sign` the sum cancels, and next to its zeros 4 eps would need the exponentials in twice the precision. Until then a caller that offers `b` and `return_sign` has to keep its own code for them.
- Relative accuracy of `logaddexp` and `logsumexp` next to their zeros: it would need e^a + e^b - 1, so the exponentials, in twice the precision.
- Complex arguments (`exprel` and `xlogy` have them in SciPy, `sind` in MATLAB), derivatives, single precision variants.
- MATLAB's `asind`, `acosd`, `atand`, `secd`, `cscd`, `cotd` (`cotdg` is there), `sinpi`, `cospi`.
- A proof of the rounding errors as a whole, and of the quadrature error of `owens_t`.
