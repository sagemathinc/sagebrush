# spf.legendre: associated Legendre functions of integer degree and order, spherical harmonics

**Left out** (of the entry's list): real degrees P_nu (and `lpmv` with a non-integer `v`), conical functions, complex arguments,
P_n^-m with m > n >= 0 (not zero as a function; `NotCovered`), derivatives above the second.

## The calls it serves
| Call | Here |
|---|---|
| SciPy `assoc_legendre_p(n, m, x, branch_cut=2 or 3, norm=, diff_n=0..2)`, real x | `assoc_legendre_p(n, m, x, cut3, norm)` |
| SciPy `assoc_legendre_p_all(n, m, x, branch_cut=, norm=, diff_n=0..2)` | `assoc_legendre_p_all(n, m, x, cut3, norm)` |
| SciPy `legendre_p(n, x, diff_n=)`, `legendre_p_all` | order 0 of `p`, `p_all`, both with `Branch::Auto` |
| SciPy `sph_legendre_p`, `sph_legendre_p_all` | the same names |
| SciPy `sph_harm_y(n, m, theta, phi, diff_n=0..2)`, `sph_harm_y_all`: **theta polar, phi azimuth** | the same names |
| SciPy `lpmv(m, v, x)`: **order first**, integer v | `lpmv(m, v, x)` |
| SciPy `lqmn(m, n, x)`, `lqn(n, x)`, real x: **order first** | `q_all(branch, m, n, x)`, element `[k (n+1) + j]` = (Q_j^k, first, second derivative) |
| older SciPy `lpmn(m, n, x)`; `sph_harm(m, n, azimuth, polar)` | `p_all` with `Branch::Auto` (its order and shape are the shell's); `sph_harm_y(n, m, polar, azimuth)` |
| MATLAB `legendre(n, X)`, `(n, X, 'sch')`, `(n, X, 'norm')` | `legendre(n, x, Norm::None / Schmidt / FullNoPhase)`: one column, orders 0..n |
| R | base R has none; orthopolynom's Legendre polynomials are order 0 |

## Definitions
D is d/dx, w = 1 - x^2, r = |w|^(1/2), n >= 0, 0 <= m, h = (n-m)!/(n+m)!, P_n the Legendre polynomial, Q_0 = (1/2) ln|(1+x)/(1-x)|, Q_n by DLMF 14.7.2, 14.7.7.

| | `Branch::Inside`, \|x\| <= 1 (Ferrers) | `Branch::Outside`, \|x\| >= 1 |
|---|---|---|
| P_n^m, 0 for m > n | (-1)^m r^m D^m P_n (14.7.8) | r^m D^m P_n (14.7.11) |
| P_n^-m, m <= n | (-1)^m h P_n^m (14.9.3) | h P_n^m (14.9.13) |
| Q_n^m, every m >= 0 | (-1)^m r^m D^m Q_n (14.7.9) | r^m D^m Q_n (14.7.12) |
| Q_n^-m, m <= n | (-1)^m h Q_n^m (14.9.4) | h Q_n^m (14.9.14 with 14.3.10) |

- `Auto` is `Inside` for |x| <= 1, else `Outside`. For x < -1 r is the positive root, as in SciPy's `lqmn`. DLMF 14.21 continues P_n^m from x > 1 through the
  plane instead: that is (-1)^m times the value here.
- P_(-n-1)^m = P_n^m (14.9.5, 14.9.11). Q of negative degree: `Degree`. Q_n^-m with m > n: `Undefined` (a pole of the gamma function).
- `Norm` multiplies P. With the phase and both signs of m: `None` 1; `Full` ((2n+1)/2 h)^(1/2); `Spherical` ((2n+1)/(4 pi) h)^(1/2) (h with the signed m).
  Without the phase, m >= 0 only (else `Order`): `Schmidt` ((2 - [m=0]) h)^(1/2); `FullNoPhase` ((2n+1)/2 h)^(1/2); `Geodetic` ((2 - [m=0])(2n+1) h)^(1/2).
- Y_n^m(theta, phi) = N(theta) e^(i m phi), N = `sph_legendre_p` = ((2n+1)/(4 pi) h)^(1/2) P_n^m(cos theta) (14.30.1), with the phase. 0 for |m| > n. Any real theta: P_n^m(cos theta) has
  |sin theta|^m, as SciPy, so N is even in theta, and at theta = 0 the derivatives are those from the right. `Harmonic`: value, gradient (theta, phi), Hessian (theta theta, theta phi, phi phi).
- theta and phi are the exact doubles: `sph_legendre_p(n, m, pi_as_a_double)` is the value 1.2 10^-16 before pi.

## Outputs, limits, errors
- Triples are value, first, second derivative. Overflow gives the infinity of the right sign, underflow the rounded subnormal or a zero, which keeps the sign of the value. A value that is 0 is +0.
- P at x = +-1: value and one-sided derivatives, finite or infinite with their sign, from the side of the branch. Q at x = +-1: the infinite limits from that side
  (SciPy: 1e300 without a sign). `Auto` takes the inner side.
- x = +-infinity: the limits (P: by the leading term; Q: 0). NaN gives NaN, also where m > n (SciPy: 0). Infinite angles: NaN.
- `Domain`: x outside the branch asked for (`p`, `q`, `p_all`, `q_all`, `legendre`). `assoc_legendre_p`, `assoc_legendre_p_all`, `lpmv` follow SciPy instead: order 0 has no branch and gets its value
  (`assoc_legendre_p(2, 0, 1.5)` = 2.875 with `branch_cut=2`), |m| > n gets 0 (`assoc_legendre_p...`), other orders NaN; `lpmv(m, v, x)` is NaN for |x| > 1 and m != 0.
  `Degree`: n < 0 for Q, the harmonics, the arrays, `assoc_legendre_p`; infinite v. `Order`: m not whole, or
  negative where there is none. `TooLarge`: |degree| or |order| above 2^24 - 1 (`N_MAX`): up to there 2 n + 1 times a product below 2^28 is an exact double, as `product` needs. `Memory`: no room for an array; arrays have no other limit. `Cancelled`: see below. `NotCovered`: see the top. A shell without a status returns NaN for each.
- Arrays (`Table`): rows by degree, in a row the orders 0, 1, ..., m, -m, ..., -1 (SciPy's order). Norms without the phase leave 0 at negative orders.
  Where |m| > n the entry is 0, as in SciPy. For m > n that is the value; for m < -n it is not (P_n^-m, m > n, is a function other than 0; the single `p` says `NotCovered` there).
- Every function takes `stop`, a function asked at least every 4096 steps of a loop over degrees, orders or entries, and every 2^16 elements while an array is filled; when it returns true the call ends with `Cancelled`.
  tests/stops.rs counts the questions of each kind of loop and ends at the first, the middle and the last. Not covered: a single allocation or release of an array.
- Nothing stays in memory after a call: pi/2 for large angles is a constant (src/elem.rs).

## Method
All arithmetic is double-double (src/shared/dd.rs) on numbers m 2^e with a 64-bit e (src/ext.rs). So r^m, the factorials and the recurrences never overflow or underflow, sectoral values of size
10^-100000 included, and each result is rounded once at the end, also among the subnormals. 1 - x^2 is (1-x)(1+x) with exact factors; for angles it is sin^2, and
below 2^-160 its term is left out of the recurrence of P (less than 2^-119 of the other one).
- **P, one order** (`Down`). Equation 14.10.1 written for D^k P_n, scaled so that nothing is divided: g_k = 2(k+1) x g_(k+1) - (n-k-1)(n+k+2) w g_(k+2), g_n = 1, g_(n+1) = 0,
  D^k P_n = g_k (n+k)!/((n-k)! 2^n n!). Downwards in k the derivatives are the growing solution up to where P_n^k oscillates; for x > 1 all terms are positive. One run gives D^m, D^(m+1), D^(m+2). `legendre` reads off all orders.
- **P, arrays** (`Column`). 14.10.3 upwards in the degree for p_n = D^k P_n/(2k-1)!!, from 1 at n = k: (n-k) p_n = (2n-1) x p_(n-1) - (n+k-1) p_(n-2). r^k is put in at the end, so its underflow can't reach later values.
  Near x = 1 this has almost a double root and an error made at degree j grows like n - j, in all like n^2. So for 1/2 <= x < 2 it runs on differences: with G_n = (n-k) p_n - (n+k) p_(n-1), inserting gives
  G_n = G_(n-1) - (2n-1)(1-x) p_(n-1), (n-k) p_n = (n+k) p_(n-1) + G_n, G_k = 0. 1 - x is exact to double-double. The same double root sits at x = -1, so both P arrays and all harmonics run at |x|: real x by P_n^k(-x) = (-1)^(n-k) P_n^k(x);
  angles are folded to u in [0, pi/2] with sin u = |sin theta|, cos u = |cos theta|, 1 - cos u = sin^2 u/(1 + cos u), which has full relative accuracy next to every multiple of pi because sin theta has. The value and the second derivative get (-1)^(n-k)
  where cos theta < 0; the first derivative also changes sign where du/dtheta = -1. Every column is computed once and used for the value, the first and the second derivative of three orders.
- **Q in the degree** (`degrees`). 14.10.3 at order 0: for x < 1/2 as it stands, from Q_0 and Q_1 = x Q_0 - 1. For x >= 1/2 on the same differences: G_j = j (Q_j - Q_(j-1)), G_0 = -1, G_j = G_(j-1) - (2j-1)(1-x) Q_(j-1), Q_j = Q_(j-1) + G_j/j.
  Forwards for x < 1, and for x > 1 while n (2(x-1))^(1/2) <= 3 (the error grows with P_n/Q_n, a few hundred there). Else backwards from Q_(N+1) = 0, with B = -G: B_j = B_(j+1) + (2j+1)(x-1) Q_j, Q_(j-1) = Q_j + B_j/j, all terms positive,
  N = n + 40/eta' + 2, eta' <= arcosh x, normalised by Q_0. The start leaves a relative error of about e^(-2(N-n) arcosh x) <= e^-80 < 2^-115 (an estimate, up to a small factor).
  eta' = 0.93 (2(x-1))^(1/2) for x <= 2, 1.31 beyond: arcosh(1+d)/(2d)^(1/2) falls with d and is 0.931 at d = 1; arcosh 2 = 1.3169.
  Both give z_1 = w Q_n' = n (Q_(n-1) - x Q_n) (14.10.5) as n (1-x) Q_n - G_n.
- **Q in the order** (`Up`). z_k = w^k D^k Q_n: z_(k+2) = 2(k+1) x z_(k+1) - (n-k)(n+k+1) w z_k. For m > n from z_(n+1) = 2^n n!, z_(n+2) = 2(n+1) x z_(n+1) (P_n L has the only logarithm, and D^(n+1) removes it). Q is the growing solution.
  For x > 1 and k > n the solutions grow like (x+1)^k and (x-1)^k, again almost a double root for large x. There g_k = z_(k+1) - (k+n+1) x z_k, with x^2 + w = 1, gives g_(k+1) = (k-n)(x g_k + (k+n+1) z_k) from g_(n+1) = 0: nothing is subtracted.
  w Q' needs z_(k+1) - k x z_k, which is g_k + (n+1) x z_k.
- **Derivatives**. P in x: f' = r^m (D' - m x D/w), f'' = r^m (D'' + (m/w)(-2x D' + ((m-2)x^2 - w) D/w)), where D is D^m P_n. In theta (s = sin, c = cos): f' = m s^(m-1) c D - s^(m+1) D',
  f'' = m(m-1) s^(m-2) c^2 D - m s^m D - (2m+1) s^m c D' + s^(m+2) D''. Q: f' from z_(m+1) - m x z_m, f'' from the differential equation 14.2.2, whose three terms have one sign for x > 1.
  For |x| -> 0 and Q odd these terms cancel to order x^3 if n(n+1) - m^2 = 2, that is (2n+1-2m)(2n+1+2m) = 9: only n = 1, m = 0, where Q is even, and n = m = 2. There, for x < 2^-16, f'' = 32 x^3 + (384/5) x^5, from the equation;
  the next term is below 2^-60 of it.
- **|x| < 2^-100**: x^2 is dropped against 1 and odd functions carry x as a factor. **|x| > 2^100**: 1 is dropped against x^2: P by the same recurrences, Q_n^m = (-1)^m (n+m)!/(2n+1)!! x^(-n-1). Relative errors below 2^-150.
- **Elementary functions** (src/elem.rs). atanh t by its series to t^45 for |t| <= 0.1716 (tail < 2^-117 |t|); Q_0 = that for x <= 0.17 or 1/x <= 1/6, else (1/2) ln((1+x)/|1-x|) with m = h/2^e in [2^-1/2, 2^1/2] and ln m = 2 atanh((m-1)/(m+1)).
  sin, cos: j t is an exact pair; below 2^25 k pi/2 is subtracted with pi/2 to 210 bits and error-free sums, above that in ball arithmetic with 1400 bits and a constant of 1536; Taylor's series to r^29/29!, r^30/30! on |r| <= pi/4.
  No double other than 0 is nearer to a multiple of pi/2 than 2^-60.89 (6381956970095103 2^797; tools/cosine.py, exact continued fractions), so for theta no digit is lost to cancellation that matters.

## Accuracy
The scale S of a value is the size of the terms it is a difference of. With omega = max(|w|, (n+1)^-2), L = n(n+1) + m^2/omega (1 if that is 0) and, for x, q = (L/omega)^(1/2) (1/omega if L = 0):
S0 = |f| + |f'|/q, S1 = |f'| + q|f|, S2 = |f''| + (2|x f'| + L S0)/omega. For theta: S0 = |N| + |N'|/L^(1/2), S1 = |N'| + L^(1/2)|N|, S2 = |N''| + |N' cos theta|/omega^(1/2) + L S0.

**Claims (measured, not proved)**: each of the three numbers is within 0.5 ulp + E of the true value, with E for n, |m| <= 100000 as below; for 100000 < n or |m| <= 10^6, E = 2^-80 S for all. Beyond 10^6, to `N_MAX`, nothing is claimed: three values there (n = 9999991, 16777214, 16777215 with m = 1, 2, 0) agreed with an upward recurrence in integers of 200 fraction bits to 15 digits or more. "Worst" is the largest error found
in the double-double value before its rounding, by us (tools/unrounded.py, nearpi.py: random points, points next to zeros and hill climbing from the worst; angles from 0 to pi, beyond and negative) or by a reviewer; RESULTS.md has counts and places.

| Numbers | E | worst for n, \|m\| <= 100000 | worst seen to 10^6 |
|---|---|---|---|
| P, single (all normalisations but `Spherical`) and `legendre` | 2^-86 S | 2^-88.2 S (`legendre`: 2^-89.2 S) | 2^-86.9 S |
| N, single (`sph_legendre_p`) | 2^-86 S | 2^-89.1 S | 2^-86.9 S |
| Q, single | 2^-86 S | 2^-90.3 S | 2^-88.6 S |
| P arrays (`p_all`, `assoc_legendre_p_all`) | 2^-84 S | 2^-95.7 S | 2^-96.5 S |
| N arrays (`sph_legendre_p_all`) | 2^-84 S | 2^-87.8 S (tools/nearpi.py, all distances from pi and other multiples: 2^-93.5 S) | 2^-87.0 S |
| Q arrays (`q_all`) | 2^-84 S | 2^-89.0 S | 2^-88.4 S |

Seen, not proved: the largest errors rise with n and |m|, from sizes of 3000 to 100000 by a factor of up to about 70 (rounding of cos theta to 2^-105 shifts the phase n theta; r^-m; factorials). The margin is therefore smallest at the largest sizes: a factor of 4.7 for single values and 14 for arrays at 100000,
and 120 at 10^6, on far fewer points. The searches at 100000 were short, so slightly larger errors than those in the table surely exist. The recurrences on differences removed a growth like n^2 next to x = +-1 and next to every multiple of pi. Arrays with orders above 4 were measured to n = 20000 (and one search of a reviewer to n = 60000), as far as arrays of 2^24 doubles go.
- **`sph_harm_y`, `sph_harm_y_all`**: the twelve numbers are the triple of N times cos(m phi), sin(m phi) and powers of m, multiplied in double-double before the one rounding. The factors of phi are right to about 2^-100 relative, also next to their zeros, so the claims for N hold
  with S times the size of the factor (|cos m phi| or |sin m phi|, times |m| or m^2). Reviews of round 1 found 241,200 numbers all nearest, and 24,000 points within 0.5001 ulp.
- **What this says of |f|**: where |f| >= 2^-26 S the error is below 0.51 ulp for single values with n, |m| <= 100000. Next to a zero the bound is absolute: relative errors of thousands of ulp are possible there (1634 seen, Q_106^106'' at 0.09589000991622168).
  And S is not only large at zeros: **near x = +-1 it is far above |f|**, because S0 there counts a derivative that is large: S0/|f| = 2^46.8 for Q_0(1+2^-52), 2^27.3 for Q_1(1-10^-10), 2^24.8 for P_10^1(1-10^-10). The claims are weak
  there (for Q_0(1+2^-52) about 2^-39 relative). No value there was found worse than 0.5000 ulp, but this pack doesn't claim it.
- A value that is exactly 0 at some x other than 0 can come out as noise of the size of the error (P_48^47'' at 1/4: about 2^-113 S).
- Tested (counts in RESULTS.md): n from 0 to 150 densely, to 100000 and 10^6 by samples. |m| <= n for P and N; for Q also m far above n (n = 0 with m = 10^6).
  x: both signs, 0, subnormal to 1.7 10^308, all scales of 1 - |x| down to the neighbours of 1. theta: to 10^300. Zeros of all three numbers were hunted to n = 100000, also next to both poles, theta = 0 and theta = pi, and next to -pi, 2 pi, 3 pi and 101 pi.
- Proved, given the double-double bounds of dd.rs: the truncation errors of the elementary functions, of the Q_2^2 series and of small and large x, one rounding of the final double-double, signs, the limits at +-1 and infinity, zeros by parity.
  Not proved: how rounding errors grow in the recurrences, and the error of the backward start for Q.
- Array entries equal the single values to 1 ulp in the tests for n, m <= 14 at 20 values of x; at degrees from 800 to 60000 next to zeros both are tested against true values (tests/arrays.txt). They need not be the same double: of 205,983 numbers compared (degrees to 60) 3 differed, by one unit in the last place.
- Only + - * /, sqrt and integers: the same result on every machine with IEEE arithmetic, except as dd.rs notes for targets with FMA.

Cost: about 60 ns a step on the test machine; |n - m| + n steps for P, up to 15 n for Q; an entry of an array 0.5 to 1.2 us. Arrays take as long as their size asks. The slowest call measured up to degree 10^6 and 2^24 doubles was `q_all(Auto, 4, 1000000, 1 + 4.6e-12)`: 3.6 s (a reviewer saw 4.5 s on a busy machine); `q_all`, n = m = 2363: 3.1 s.
The slowest single call known took 1.1 s (`q(Auto, 1000000, 1000000, 1 + 4.6e-12)`).

## Differences from SciPy 1.18.1 (seen by running it)
`tools/scipy_grid.py` compares 580,000 numbers (n = -3..6, |m| <= 8, 34 values of x, 17 of theta, 6 of phi, both cuts, both norms, the arrays) and fails on a difference
without a row here. It also compares each of the 236,000 numbers of P and Q with a value that owes nothing to SciPy or this crate (MPFR; at +-1 from D^k P_n(1) = (n+k)!/(2^k k! (n-k)!); leading terms at infinity), so no row hides an error here. Rows in brackets are outside that grid.
| Where | SciPy | Here |
|---|---|---|
| n < 0 | 0 (`assoc_legendre_p`, `sph_legendre_p`, `sph_harm_y`) | `Degree` |
| `legendre_p`, n < 0 | x, 1, 0 for every n (documented for n >= 0) | `p` gives P_(-n-1) |
| NaN and infinite arguments | 0 for \|m\| > n, for n < 0 and as derivatives that are constant; a constant P_0, P_1', Y_0^0 | NaN for NaN; NaN for infinite angles |
| `branch_cut=3`, x < -1, m != 0 | NaN for real x. For complex x the continuation of DLMF 14.21: `x+0j` gives (-1)^m times the value here (P_1^1: -1.1180 at -1.5), an imaginary part of -0.0 the value | \|x^2-1\|^(m/2) D^m P_n; P_1^1(-1.5) = 1.1180 |
| P at 1e300 and at infinity | NaN, also where only another derivative overflows; `lpmv(0, 1, 1e300)` = inf | the value, or infinities with their sign |
| second derivative of P at +-1 | \|m\| = 1, 3: often the other infinity; \|m\| = 2, 4: wrong sign or size, 0 for m = -4; m = 0, x = -1, n odd: wrong sign; `norm=True`: not normalised | the one-sided limit. `assoc_legendre_p(3, 2, -1)`: 90, SciPy -90; `(3, 0, -1)`: -15, SciPy 15; `(5, 4, -1)`: -7560, SciPy 7560; `(4, -4, 1)`: 1/48, SciPy 0; `(2, -2, 1, norm=True)`: -1.93649, SciPy -0.25 |
| `norm=True`, first derivative at +-1 | not normalised: `(1, 0, 1)`: 1 | normalised: 1.22474 |
| `branch_cut=3`, m = -1, first derivative at +-1 | `(1, -1, 1)`: -inf | +inf: (x^2-1)^(1/2)/2 rises from 1 |
| Q at +-1 | 1e300, no sign | the infinite limit of the side of \|x\| < 1, with its sign |
| `lqmn`, -1.1 <= x < -1 | wrong, and it depends on the calls before (Q_1^0(-1.1): 0, -0.418, 0.0455 or an infinity). Right for x < -1.1, as far as the next row | 0.674487 = Q_1(1.1) |
| `lqmn`, large x | NaN or wrong, on both sides, from an \|x\| that falls with m and n: 7.0 10^6 for `lqmn(1, 1, x)`, 1.7 10^6 for (3, 3), 2.7 10^4 for (12, 12) | the value |
| `lqn`, x < -1 | digits lost with x^(2n): relative errors of 4 10^-10 at -2 and 7 10^-5 at -5 (Q_6), Q_5'(-1000) = -8.5e-4; NaN, infinite or wrong at -1e300 and -infinity | the value; 0 at -infinity |
| `lqn`, huge x > 0 | digits lost, then 0 or NaN, from about x = 10^(312/n) on: 10^104 for `lqn(3, x)`, 10^62 for 5, 10^31 for 10; Q_0 is wrong there too. Right to about 10^-15 below | the value; 0 at infinity |
| (next to x = +-1, large n) | hundreds to 10^5 ulp (RESULTS.md) | as claimed above |
| (`lpmv(m, v, x)`, m < -v; `lpmv(200, 300, 0.5)`) | NaN; NaN | `NotCovered`; the value or its infinity |
MATLAB's documented overflow to Inf and NaN above n = 150: here infinities only where the value itself is too large, never NaN.
