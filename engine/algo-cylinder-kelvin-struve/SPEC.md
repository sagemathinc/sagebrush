# spf.kelvin-struve: Kelvin and Struve functions, their zeros and integrals

## The calls it serves
| `scipy.special` | here |
|---|---|
| `ber bei ker kei berp beip kerp keip (x)` | the same names; `kelvin(x)` returns all eight |
| `ber_zeros bei_zeros ker_zeros kei_zeros berp_zeros beip_zeros kerp_zeros keip_zeros (nt)`, `kelvin_zeros(nt)` | `zero(which, m)`, `zeros(which, nt, stop)`, `kelvin_zeros(nt, stop)` |
| `struve(v, x)`, `modstruve(v, x)` | the same names |
| `itstruve0 it2struve0 itmodstruve0 (x)` | the same names |

Each function of x returns a `Value`: a double and a `Status`. Arrays are the caller's.

**Home**: `lib/scipy/special.py`, over the kernels in `engine/algos-cylinder/src/kelvin_struve.rs` and `lib/_packs/cylinder_kelvin_struve.py`. `struve` by the power series alone (`lib/scipy/_special_kernels.py`, small x) stays for a page without a connection.

## Definitions
Real x, real order nu. w = x e^(i pi/4).
- ber x + i bei x = I_0(w), ker x + i kei x = K_0(w) (DLMF 10.61.1-2, order 0 only); `berp` .. `keip` are the derivatives in x.
- Zeros: the m-th positive zero, m = 1, 2, .. in increasing order. The zero of ber', bei and bei' at x = 0 is not counted.
- H_nu(x) = sum_n (-1)^n (x/2)^(2n + nu + 1)/(Gamma(n + 3/2) Gamma(n + nu + 3/2)); L_nu(x) the same without (-1)^n (DLMF 11.2.1-2).
- itstruve0(x) = int_0^x H_0(t) dt; it2struve0(x) = int_x^oo H_0(t)/t dt; itmodstruve0(x) = int_0^x L_0(t) dt.

`Status`: `Ok`; `Overflow` (an infinity of the right sign, the true value being finite); `Underflow` (the true value is not 0, the double is 0 or subnormal; a 0 has the sign of the true value, except that ker, kei, ker', kei' beyond x = 2^40 are always +0); `Pole` (the limit at x = 0 is infinite); `Limit` (x infinite); `Undefined` (NaN); `OutOfRange` (NaN; it would also stand for a sum that did not converge within its bounds: never seen for arguments in range).

## Range, special arguments
- Orders |nu| <= 2^30, beyond: `OutOfRange`, but for the limits at x = 0 and at infinity. Every finite x, but for ber, bei, ber', bei' only |x| <= 2^40, beyond: `OutOfRange` (they are infinities as doubles there, and only their sign is lost). ker, kei, ker', kei' are 0 (`Underflow`) there.
- NaN: `Undefined`. So are infinite orders, ker, kei, ker', kei' for x < 0, H_nu and L_nu for x < 0 and nu not an integer (they are not real), ber, bei, ber', bei' at +-infinity (no limit).
- x < 0: ber, bei even, ber', bei' odd; H_n(-x) = (-1)^(n+1) H_n(x), L_n the same (DLMF 11.4.16-17); itstruve0, itmodstruve0 even; it2struve0(-x) = pi - it2struve0(x) (H_0(t)/t is even, and its integral over (0, oo) is pi/2, DLMF 11.7.8).
- x = 0: the limits from above. -0.0 is taken as 0: also the odd functions ber', bei', H_n, L_n (n = 0, 2, ..) give +0 there, not -0 (SciPy's `berp`, `beip` do too). H_nu, L_nu: 0 for nu > -1; 2/pi for nu = -1; infinite below, with the sign of Gamma(nu + 3/2); but 0 for nu = -3/2, -5/2, .. (H is +-J, L is I there: DLMF 11.4.3-4).
- x = +infinity: H_nu -> 0, 2/pi, +oo for nu <, =, > 1 (Y_nu -> 0, and H_nu - Y_nu is (x/2)^(nu - 1)/(sqrt(pi) Gamma(nu + 1/2)) (1 + O(x^-2)), DLMF 11.6.1); L_nu -> oo; ker .. keip -> 0; it2struve0 -> 0; the other two integrals -> oo.
- Zeros: m from 1 to 2^36, else `NotPositive`, `TooMany`; a list has no other bound; `NoMemory` if it cannot be allocated (8 bytes a zero); `stop` is asked before every 64th zero (`Stopped`).

**Different from SciPy 1.18.1**: `struve(1, inf)` is inf there, the limit is 2/pi; `struve(-1.5, 0)` is inf, `struve(-2.5, 0)` NaN, the limits are 0; at x = +-inf the Kelvin functions and the integrals are NaN there. `itstruve0(x)` is wrong in SciPy for x > 30 (6.30 at x = 50, the value being 3.2445: check/quadrature.py).

## Claimed
eps = 2^-52; an ulp is the distance of doubles at the true value (2^-1074 for subnormal ones). True value v. For x < 0 read |x| for x below; it2struve0(-x) is rounded once too.

| | the error is at most |
|---|---|
| Kelvin functions, \|x\| < 1 | 0.5 ulp + 2^-57 \|v\| |
| Kelvin functions, \|x\| >= 1 | 0.5 ulp + 2^-57 S, S = \|ber + i bei\|, \|ker + i kei\|, \|ber' + i bei'\| or \|ker' + i kei'\| |
| Struve functions, nu not one of -1/2, -3/2, .. | 0.5 ulp + 2^-52 (\|v\|/256 + 0.52 S) |
| Struve functions, nu = -1/2, -3/2, .. | 0.5 ulp + 2^-57 (\|v\| + S) |
| the three integrals | 0.5 ulp + 2^-60 \|v\| |
| zeros | 0.51 ulp |

For nu = -1/2, -3/2, .. S is |J_-nu(x)| + |Y_-nu(x)| for H and |x| > |nu|, else 0: H is a value of J there, and next to its zeros the error is an absolute one **at every x**. For the other orders S = 0 where only the power series is used (|x| < 30 or x^2 < 120 |nu|, x^2 as rounded to a double: the code compares that one), and for H_nu with nu > |x|. Elsewhere S = |J_|nu|(x)| + c |Y_|nu|(x)| for H, with c = |cos(pi nu)| for x < |nu| and c = 1 for x >= |nu|, and S = I_|nu|(x) for L: a Bessel function that is a rounded double is added there, or, beyond the doubles, I from its own expansion (Y_nu = cos(pi nu) Y_|nu| + sin(pi nu) J_|nu| up to signs, for nu < 0).
Where S > 0 and v is subnormal, the error is up to 1 ulp + the terms above: J, Y or I was rounded before.
- So the relative error is below 2.6 eps wherever S <= 4 |v| (the entry's target: 4 eps). **Close to zeros there is no bound of the relative error, only the absolute one**, for the Kelvin functions with x >= 1 and for H and L where S > 0. Where S = 0 the relative error is small at the zeros of H too (check/near_zeros.py). For H_nu with x >= 30 this also concerns the minima of H_nu for nu a little above 1/2: H_(1/2) = sqrt(2/(pi x)) (1 - cos x) has double zeros (`struve(0.5, 43.982297150257104)` gives 2.5e-19, the value being 1.8e-31). (Next to nu = -1/2, -3/2, .. and for x < |nu| the factor c keeps S near |v|, except where the two parts of Y_nu cancel.)
- **This is measured, not proved** (RESULTS.md: counts, worst points). For |nu| > 3000 few normal values were compared: 81 of H and 3 of L up to |nu| = 12000 (regions `.big`), 7 at orders from -6000.3 to 20000.5 that are fixed in tests/ref.txt (3 of H, 4 of L), beyond that only H_nu with x < nu (check/integral.py) and L_nu at -13000 < nu < -12300 (check/edge.py).

Proved, or bounded in the sources: the truncation of the ascending series (positive or alternating terms that fall by 1/2 or more at the end); that of Stirling's series (DLMF 5.11(ii)); that of 11.6.1 once its number of terms is >= nu - 1/2 (DLMF 11.6(i): smaller than the first term left out, of its sign), (for H and nu <= x the sum goes on that far, or to a term below 1e-22 of the sum: from there on the terms were summed for nu = x, where they fall most slowly, at a grid of 49555 x from 60 to 2^30: at most 3.4e-21 of the sum (3.332e-21 at x = 166.75), computed in doubles, not proved), and by integration that of 11.6.3 and of the first sum in Derivation 3; the rounding of the ball arithmetic; the double-double operations (papers named in `src/dd.rs`). Not proved: the sum of the rounding errors, the remainders of the expansions 11.6.1-2 in the other cases and of Hankel's expansions, and the numbering of the zeros (checked: RESULTS.md).
- No `unsafe`; no value depends on the platform's libm (`engine/ball` contains calls of it, only to choose how to multiply numbers longer than those used here). Loops are bounded (3000 steps at most, 4000 in the ball sums, whose precision is at most 1536 bits), so only the lists of zeros take a cancel check.

## Method
Everything but the Bessel functions named below is in pairs of doubles (106 bits) with separate exponents, rounded once at the end.

**Kelvin functions.** |x| < 1e-70: the leading terms. Below 25 ber, bei and derivatives by the ascending series 10.65.2 (it loses at most e^(0.3 x)). ker, kei and derivatives: below 8.25 by 10.65.5 (loses e^(1.71 x), 20 bits); up to 25 by the backward recurrence for Tricomi's U with a normalising sum, at the complex argument x e^(i pi/4) (function `middle` of spf.bessel-complex, order 0; derivation there). From 25 on Hankel's expansions 10.40.2 and 10.40.5: smallest term about e^(-2x), 2^-72 at 25; in 10.40.5 the recessive term, 2^-51 of the value at x = 25, is included.
Termwise: with a_k = (i x^2/4)^k/k!^2, h_k = 1 + .. + 1/k: I_0(w) = sum a_k, K_0(w) = -(ln(x/2) + gamma + i pi/4) I_0(w) + sum h_k a_k, and x d/dx a_k = 2k a_k gives the derivatives.

**Zeros.** From sqrt(2) (t + 1/(16 t)) for the functions, sqrt(2) (t - 3/(16 t)) for the derivatives, t = (m + d) pi (DLMF 10.70 with nu = 0, and the same step for the derivatives from 10.67.5-8), Newton's method; second derivatives from w'' = i w - w'/x. The last step is added in pairs of doubles.

**H_nu, L_nu.** nu = -1/2, -3/2, ..: (-1)^n J_(n+1/2), I_(n+1/2) (DLMF 11.4.3-4) by the pack spf.bessel-complex. Else
| region | method |
|---|---|
| x >= 30 and x^2 >= 120 \|nu\|, if the terms fall below 2^-60 of the larger part (below 2^-60/(1 + \|nu\|) of it for L and for nu > x) | the expansions 11.6.1, 11.6.2; plus Y_nu(x) for H (not for nu > x, and then only if the terms are small before k = nu/2: Derivation 1), plus I_\|nu\|(x) for L, from spf.bessel-complex. (If I_nu(x) is 0 as a double and nu > 0, so is L_nu(x): 0 < L_nu < I_nu by DLMF 11.5.4). Where Y or I is beyond the doubles: Derivation 4. For H and nu <= x the terms never grow before k = nu - 1/2: their ratio is at most nu^2/x^2 there. At nu = x an odd integer it is 1 at k = (nu - 1)/2, and next to it it may round to 1; the sum doesn't stop there |
| else, and next to the overflow of Y_nu | the series 11.2.1-2 in pairs of doubles, if its largest term is at most 2^36 of the sum |
| else | the same series in ball arithmetic (`engine/ball`), at 192 bits or more, until the sum is enclosed to 2^-70 |

1/Gamma by Stirling's series after shifting to >= 25, and 5.5.3 for arguments below 1/2.

**Integrals.** The same three steps: series (integrated term by term); from 30 on 11.6.3 with int_0^x Y_0, and 11.6.1 integrated with int_x^oo Y_0(t)/t dt (Derivation 3); balls between. itmodstruve0 by its series of positive terms alone; it overflows from x = 713.9863 on.

## Derivations
**1. H_nu(x) for 0 < x < nu.** With a = nu - 1/2, c = 2 (x/2)^nu/(sqrt(pi) Gamma(nu + 1/2)), DLMF 11.5.1 is H = c Im int_0^1 (1 - t^2)^a e^(ixt) dt. The saddle point is t = iT, T = (a - sqrt(a^2 - x^2))/x. Going from 0 to iT and then to 1: H = c int_0^T (1 + s^2)^a e^(-xs) ds + c Im int_(iT)^1. The first integrand falls from 1 to f = (1 + T^2)^a e^(-xT), about e^(-x^2/(4 nu)); expanding (1 + s^2)^a gives the terms of 11.6.1. The second integral is of the size f, and so is the smallest term of the expansion (estimated, confirmed by the measurements). Up to about nu terms near the smallest are of similar size, hence the factor 1/(1 + nu) in the table. The terms are smallest before k = nu/2 (their ratio is largest there, and above 1 for x < nu); for x just below nu they may get small only later, and then the sum is that of the full expansion, wrong without Y_nu. So the method is taken only if the terms are small enough before k = nu/2. Y_nu, exponentially large there, belongs to the full expansion (up to k > nu - 1/2), whose later terms it cancels.
For nu = -p < 0 and for L the same estimate e^(-x^2/(4 |nu|)) holds for the smallest term, with Y_nu and I_|nu| present.

**2. Where the series may stop for nu = -p.** Beyond n = p - 3/2 the terms grow once more, by 1/(distance of p from a half-odd number), at most 2^53. Up to there they have fallen by (x/2)^(2p)/(p!)^2. For x^2 < 400 p that is at most (100 p)^p (e/p)^(2p) = (739/p)^p, below 2^-430 for p > 1000; what follows them adds at most a factor e^(x^2/(4p)) < 2^145. So for p > 1000 and x^2 < 400 p the sum may stop where the terms are small; otherwise it goes beyond n = p.

**3. int Y_0 and int Y_0/t.** H1_0(t) = sqrt(2/(pi t)) e^(i(t - pi/4)) sum_k i^k a_k/t^k (10.17.5, a_k = a_k(0)). An antiderivative of H1_0(t) t^-j, j = 0 or 1, is sqrt(2/(pi t)) e^(i(t - pi/4)) t^-j sum_k i^(k-1) c_k/t^k: comparing coefficients, c_0 = 1, c_k = a_k - (k - 1/2 + j) c_(k-1). It vanishes at infinity, and int_0^oo Y_0 = 0 (DLMF 10.22.42), so int_0^x Y_0 is its imaginary part for j = 0, and int_x^oo Y_0(t)/t dt minus that for j = 1. The c_k grow like k!, so the smallest term is about e^-x.

**4. Where Y_nu or I_|nu| is beyond the doubles.** Rounds 1 and 2 returned that infinity as H or L. This was wrong in two places, both with nu = -p < 0 and x < p. (The sizes here are leading terms, not bounds.)
- H = Y_nu + K_nu, where K_nu has the opposite sign and up to about 1e-14 of the size (measured, p near 950; by Derivation 1 it falls like e^(-x^2/(4p))). So |H| can be a finite double where |Y_nu| is not. By 10.6.1 the neighbour Y_(nu+1) is smaller than Y_nu by a factor of about x/(2p); if it is infinite too, H is. If not, the series decides. For p > 1000 and x^2 >= 400 p, K_nu is below e^-100 of Y_nu, and Y_nu is returned.
- L = I_p + M_nu. With c = x/p and eta = sqrt(1 + c^2) + ln(c/(1 + sqrt(1 + c^2))), ln I_p is about p eta (10.41.3) and ln |M_nu| about -p (1 + ln(c/2)) (the first term of 11.6.2, Stirling), with the sign of 1/Gamma(nu + 1/2) reversed. For c < 0.695 M_nu is the larger one, and where it is negative too, L has a zero near c = 0.695. There I_p overflows from p = 12400 or so on. So for p > 5000 and x < p an infinite I_p is replaced by 10.41.3 with U_1, U_2, U_3, kept with a separate exponent, and added to M_nu. The next term is below 4e-17 (|U_4| <= 0.0202 for x < p). For p <= 5000, or x >= p, 1 + ln(c/2) > 0 where I_p overflows, so |M_nu| is below about e^-709 I_p. For nu > 0, |M_nu| is below e^-260 I_nu there. In both cases I is returned.

## Cost
Measured on the test machine, a loaded one (RESULTS.md has the times; they are not bounds):
- Outside the ball region 2 to 25 microseconds a call, itmodstruve0 up to 40.
- **In the ball region 0.1 to about 4 milliseconds a call** (the slowest met: `modstruve(-999.9999999999999, 427.190452138145)`, 2.9 to 3.7 ms). The time goes with the number of terms, about 2.5 microseconds each. H_nu and the integrals of H_0 take about 100 terms for small |nu|. H_nu takes up to about 1 ms at larger orders, L_nu with nu < -100 up to about 3.7 ms: for -1000 <= nu < 0 the sum must go beyond n = -nu (Derivation 2), so orders just above -1000 are the slowest. An array of 10^6 such points takes up to three quarters of an hour.
- An H that overflows next to the edge of Derivation 4 takes the ball region's time as well.
- Where the ball region was met (a scan of 11 values of |nu|): for small |nu| x from 24 to 43, only H; for larger ones x^2/(4 |nu|) from about 25 to 63, for some orders between -20 and -1000 already from 15 or less. L_nu met it only for nu < -100.
Slower than SciPy for most calls.

## Copies
`src/dd.rs`, `src/elem.rs`, `src/complex.rs` and most of `src/tables.rs` are copies from spf.bessel-complex (their modules are private there): at the merge there should be one.

## check/
Python; shares no code, table or method of rounding with `src/`. `reference.py`: the ascending series in exact integers with the error carried along, the precision raised until 130 bits are right; Kelvin functions from the same kind of sums. `check.py`: `judge` accepts a double if it is within the claimed error, its status is the right one, and a 0 has the right sign. `test_check.py`: the pack's values pass, 2143 broken ones (an infinity where the largest double is right, sign, factor 2, 0, NaN, infinity, shifted by 2^-40, three times the allowed error, a wrong status, another function, order or argument) are refused, and the reference agrees with mpmath's Bessel functions and closed forms. `near_zeros.py`: the doubles around zeros of H_nu. `edge.py`: points aimed at Derivation 4. `integral.py`, `quadrature.py`: quadrature of integral representations. `zeros.py`: sign changes and counting. `measure.py`, `run_all.sh`, `summary.py`: the measurements (what they printed: measured.txt, measured2.txt). `gen_ref.py`: tests/ref.txt.
(mpmath's own `struvel` is not used: at nu = -1471.540701879494, x = 1075.860913033238 it returns -1.198 at 50 digits, the value being 2.728e74.)

## Not done
Kelvin functions of other orders and of complex argument; Struve functions of complex argument or order; derivatives and zeros of Struve functions; scaled forms (values beyond 1.8e308); a proof of the error bounds; relative accuracy at the zeros named under "Claimed".
