# spf.fresnel: Fresnel integrals in the complex plane, f and g, the modified Fresnel integrals, and complex zeros, with error bounds

**Left out:** f and g of complex argument, F+- and K+- of complex argument, arrays, single precision. For complex arguments and for f, g, F+-, K+- a call takes 0.06 to 0.45 ms on average, depending on the region, about 50 to 700 times as long as in SciPy. Single calls take longer: up to 1.7 ms seen for 5 < |z| < 8, over 1000 times as long as SciPy's average, and at the hardest argument known, 34 + 5e-324 i, 0.10 s on a quiet machine and up to 0.26 s on a loaded one (RESULTS.md, "Times"). This is the accurate version, not a fast one. C and S at real arguments come from the double path of `nu.sf-faddeeva` and take 1 to 8 microseconds, 40 to 140 times as long as in SciPy.

## User calls served
| call | here |
|---|---|
| SciPy `fresnel` (real, complex), `modfresnelp`, `modfresnelm`, `fresnel_zeros` | `users::scipy` |
| MATLAB (Symbolic Math Toolbox) `fresnelc`, `fresnels` at real and complex double input | `users::matlab` |
| the same with a bound for every part and a status | `fresnel`, `modified_plus`, `modified_minus`, `zeros` |
| f and g for every real x; any single zero up to number 2^52 | `auxiliary`, `zero` |

## Definitions
z = x + iy.
- C(z) = int_0^z cos(pi t^2/2) dt, S(z) = int_0^z sin(pi t^2/2) dt (DLMF 7.2.7, 7.2.8); both are entire. MATLAB's `fresnelc` and `fresnels` are the same functions. SciPy's `fresnel` returns (S, C), `fresnel` here (C, S).
- f(x) = (1/2 - S) cos(pi x^2/2) - (1/2 - C) sin(pi x^2/2), g(x) = (1/2 - C) cos(pi x^2/2) + (1/2 - S) sin(pi x^2/2) (DLMF 7.2.10, 7.2.11).
- F+(x) = int_x^inf e^(i t^2) dt, K+(x) = e^(-i(x^2 + pi/4)) F+(x)/sqrt(pi); F-(x) = int_x^inf e^(-i t^2) dt, K-(x) = e^(i(x^2 + pi/4)) F-(x)/sqrt(pi) (SciPy's documentation). F- and K- are the conjugates of F+ and K+. With t = x sqrt(2/pi): F+ = sqrt(pi/2) ((1/2 - C(t)) + i (1/2 - S(t))), K+ = ((f(t) + g(t)) + i (f(t) - g(t)))/2.
- Zeros: `zero(kind, n)`, n = 1, 2, ..., is the n-th zero by modulus with 0 < y < x of C (`Kind::C`) or of S (`Kind::S`), as in DLMF 7.13(iii) and in SciPy's `fresnel_zeros`, which returns (zeros of S, zeros of C). `Kind::Sum`: the n-th zero of C + iS with 0 < -y < x; its conjugate is a zero of C - iS.

## What is claimed
For every finite double argument and **each part (real, imaginary) by itself**, also where the other part is far larger, next to the axes and diagonals and next to zeros:
1. |value - exact| <= err, the bound returned with it.
2. With `Status::Ok`, err <= 0.502 units in the last place of that part + 2^-1074 (the bound itself is a double, rounded up). So for parts above 1e-300 the relative error is at most 0.503 * 2^-52: below the entry's 4 eps, and no exception is made near zeros.
3. A part of modulus 2^1024 - 2^970 or more is the infinity of its sign, with err = inf and `Status::Overflow`; the other part keeps its value and bound. Between the largest double, 2^1024 - 2^971, and 2^1024 - 2^970 a part is rounded to the largest double, as in IEEE arithmetic, with a finite bound and `Status::Ok`. A part too small for a double is a zero of its sign, with err = 2^-1074.
4. err = 0 only where the value is exact: C(0), S(0), f(0) = g(0) = 1/2, Im K+-(0) = 0, the parts of C and S that vanish on an axis, and the limits at infinity that are doubles.
5. `Status::Uncertain` would say that 2560 bits were not enough for claim 2. No such argument is known and none came up in RESULTS.md; nothing here proves that there is none. The functions in `users` return NaN for such a part. They keep the other part if it is infinite or its bound is at most 0.502 units in the last place; a bound that is a double can't show this for parts below about 1e-304, so a right part of that size beside an uncertain one becomes NaN too (an exact 0 stays).
6. Every zero is certified when it is computed: the rectangle value +- err holds exactly one zero (the exact enclosure from which value and err are rounded does). The numbering is proved below: no zero of C, S or C + iS is skipped or counted twice, for any n.
7. C(-z) = -C(z), S(-z) = -S(z), C(conj z) = conj C(z), S(conj z) = conj S(z), C(iz) = i C(z), S(iz) = -i S(z) hold to the last bit, bounds and signs of zeros included.
8. The code uses integers and IEEE doubles without exp, log or sin of the platform, so results don't depend on the machine, as long as `nu.sf-faddeeva` is built with the same choice about fused multiply-add (this concerns C and S at real arguments only: their last digit in rare cases, and the bounds).

**Proved** are 1, 3, 4, 6 and the derivations on this page, done by hand and not by a machine; they rest on the ball arithmetic of the engine, and for real C and S on nu.sf-faddeeva. **Measured** (RESULTS.md): agreement with mpmath, with quadrature and with check/. In claim 2, 0.502 is no estimate: a part is accepted only when its ball has a radius below 2^-63 of its midpoint.

f and g are bounded for x >= 0 and fall like 1/(pi x) and 1/(pi^2 x^3). For x < 0 they don't grow either, but oscillate for ever: f(-x) = cos(pi x^2/2) - sin(pi x^2/2) - f(x), g(-x) = cos(pi x^2/2) + sin(pi x^2/2) - g(x), so |f|, |g| < sqrt(2) + 1/2 there.

## Errors and special values
| input | result |
|---|---|
| n = 0 or n > 2^52, or a range that goes beyond 2^52 | `Error::Index` |
| no zeros asked for in `users::scipy::fresnel_zeros` (SciPy: ValueError); there is no limit on how many | `Error::Count` |
| `stop` returned true (asked before each zero of a range) | `Error::Stopped`; no zeros are returned |
| a zero whose certificate failed | `Error::Uncertain`; no such case is known |
| C, S: NaN in a part, or an infinite part beside one that is not 0 (there is no limit) | NaN + NaN i, `Undefined` |
| C, S at +-inf +- 0i and +-0 +- inf i | the limits: C(inf) = S(inf) = 1/2 and those that the symmetries give |
| f, g at +inf; at -inf and NaN | 0, 0; NaN |
| F+ at +inf and -inf; K+ at +inf and -inf | 0 and sqrt(pi/2) (1 + i); 0 and NaN (no limit). NaN gives NaN |

**Signs of zeros.** Parts that vanish on an axis have the sign that the part has just beside it: Im C(x +- 0i) that of y cos(pi x^2/2), Im S that of y sin(pi x^2/2). Where x is an odd integer the cosine is 0 and Im C = pi y^3/6 + ..., where it is even the sine is 0 and Im S = -pi y^3/6 + ... (the third derivatives are -pi and pi). On the imaginary axis: by claim 7. At x = +-inf, where the sign would oscillate, the zero has the sign of y for C and S. Im K+(+-0) = +-0. C(-0) = -0; `users::scipy::fresnel` gives +0 there, like SciPy.

**Differences from SciPy 1.18.1**, run as a black box over all pairs of 0, 5e-324, 1e-300, 0.5, 1, 2, 30, 1e10, 1e154, 1e308, inf with both signs, and NaN (scripts/special.py prints each kind with an example):
- *modfresnelp and modfresnelm for x < 0:* the imaginary part of F+- is wrong in SciPy. Im F+(-0.5) = 0.6681380929262976 (quadrature, mpmath and check/ agree); SciPy has 0.12977303944295548. Its K+- is right there.
- *Digits:* RESULTS.md. SciPy's K+ keeps no digit at x = 1e10, and Im K+ has an absolute error of 3e-17 at small x.
- *Overflow:* SciPy has nan where a part here is infinite or a number (fresnel(1e-300 + 1e308i)), and infinities of the wrong sign: Im C(0.5 + 1e10 i) = -inf, there +inf.
- *|z| from about 1e154 on:* nan there also on the axes (C(1e308), and F+(1e308) is nan, F+(1e154) is 0).
- *Tiny parts* near integers: Im C(1 + 1e-300 i) = 5e-901 is 0 here, 1.1e-316 there; Im C(2 + 5e-324 i) = 5e-324 here, -2.1e-322 there.
- *Infinite arguments:* SciPy's `fresnel` of a real argument gives the limits +-0.5, as here. Its `fresnel` of a complex argument gives nan, also at inf + 0i, and so do modfresnelp and modfresnelm; here the limits where there are any. *Signs of zeros:* +0 there for every vanishing part of a complex result.
- *fresnel_zeros* returns nan from number 332 on in SciPy.

## Method
**Symmetry** reduces every z to the sector 0 <= y <= x. On the real axis C and S come from `sf_faddeeva::fresnel`. Everything else is computed in the engine's ball arithmetic with 80 bits, doubled up to 2560 until every part is known to 2^-63 of itself. Each part keeps the first result that is good enough.

**Exact reduction.** theta = pi z^2/2 has the real part (pi/2)(x - y)(x + y). (x - y)(x + y) and 2xy are exact integers times powers of 2 (at most about 4300 bits for doubles). The first is split exactly into k + s with an integer k and |s| <= 1/2; cos and sin of (pi/2) s and k mod 4 give those of Re theta. For F+- and K+- theta = x^2 exactly, and the engine reduces it modulo pi/2 with as many bits of pi as x^2 needs. Im theta = pi x y = q >= 0. sinh q is summed as a series for q <= 1, so that it keeps its relative accuracy.

**Power series** (DLMF 7.6.4, 7.6.6; used where the asymptotic series can't give the bits): with W = -theta^2, C = z sum W^n/((2n)! (4n+1)), S = z theta sum W^n/((2n+1)! (4n+3)). The largest term is below e^|theta|, so 1.45 |theta| + 40 more bits are used. Tail from term n on: let b = |W|^n/(2n)! and |W| <= (2n+1)(2n+2)/4; then successive terms fall by 4 and the tail is below 2b. For the imaginary parts |Im W^n| <= n |W|^(n-1) |Im W|, whose quotients are at most (1/4)(1 + 1/n) <= 1/2, so the tail is below 4 n |W|^(n-1) |Im W|/(2n)!. **It is proportional to Im W, thus to y**; so are all roundings, because Im is only formed by products and by sums of terms that contain y. Tiny parts beside an axis therefore need no extra bits.

**Asymptotic series** (DLMF 7.12.2 to 7.12.5): f(z) = (1/(pi z)) sum_(m<M) (-1)^m (1/2)_(2m) theta^(-2m) + R_f, g(z) = (1/(pi z)) sum_(m<M) (-1)^m (1/2)_(2m+1) theta^(-2m-1) + R_g; then C = 1/2 + f sin theta - g cos theta, S = 1/2 - f cos theta - g sin theta (7.5.3, 7.5.4). DLMF's bounds for the remainder (7.12(ii)) fail at the diagonal arg z = pi/4, so these are used:
- g + if = ((1+i)/2) w(a) and g - if = ((1-i)/2) w(b) with a = sqrt(pi)(1+i)z/2, b = sqrt(pi)(i-1)z/2 (7.5.9, 7.5.10). In the sector Im a >= 0 and Im b >= 0, and |a|^2 = |b|^2 = |theta|.
- For Im a >= 0, w(a) = (i/(sqrt(pi) a)) sum_(m<N) (1/2)_m a^(-2m) + R_N with |R_N| <= e^2 sqrt(N+1) (1/2)_N |a|^(-2N), and twice that for Im a >= -1/2. This is derived in SPEC.md of nu.sf-faddeeva ("Asymptotic series"): w(a) = (i/pi) int e^(-t^2)/(a - t) dt over Im t = -1, 1/(a-t) expanded to 2N terms, |a - t| >= 1 (or 1/2), |t|^2 = u^2 + 1 and int (u^2+1)^N e^(-u^2) du <= e sqrt(pi) sqrt(N+1) Gamma(N+1/2).
- With N = 2M: **|R_f|, |R_g| <= (e^2/sqrt 2) sqrt(N+1) (1/2)_N |theta|^(-N)**. The code uses 5.23 (N+1) (1/2)_N |theta|^(-N); e^2/sqrt 2 < 5.225.
- Imaginary parts: R_f and R_g are real on the positive real axis. So |Im R(x+iy)| <= y sup |R'| on the segment from x to x + iy, and by Cauchy's estimate on discs of radius 3/8, |R'| <= (8/3) sup |R|. On these discs |z'| >= x - 3/8, and Im a, Im b >= -(3/8) sqrt(pi/2) > -1/2. So **|Im R| <= y (8/3) 2 * 5.23 (N+1) (1/2)_N ((pi/2)(x - 3/8)^2)^(-N)** (27.9 for (16/3) * 5.23 = 27.894). The smaller of both bounds is used.
- N is the first even number for which the bounds are 2^-(bits + 4)/(|z||theta|) for both parts (times y/|z| for the imaginary ones). If the terms begin to grow first, the power series takes over; that only happens while |theta| is below twice the number of bits (tested, `who_takes_over`), so the power series is never summed for large |theta|; its own limit is |theta| = 12000.

For F+-, K+-, f, g with x >= 0: 1/2 - C = g cos - f sin, 1/2 - S = f cos + g sin from the asymptotic series, else by the definitions from C and S. f - g = (C - S) cos - (1 - C - S) sin, which is small like t near 0, is formed in this way there and not as a difference of f and g. For x < 0: 1/2 - C(-t) = 1/2 + C(t), the formulas for f(-x), g(-x) above, and K+(-x) = e^(-i x^2) - K+(x).

**Overflow.** For q above 2^20, e^q is replaced by e^(2^19). A part of C or S is 1/2 + e^q A + e^(-q) B where A and B don't depend on q otherwise, |B| <= 1. If the part computed with the smaller exponent H is above 2^1025 in modulus, e^H |A| is above 2^1024, so A has the sign found and the true part e^q A is larger still. An infinity is returned as soon as the whole ball lies beyond 2^1025 on one side of 0, however wide it is; that is this case. **With the smaller exponent nothing else is ever accepted:** a finite value would need a radius below 2^-63 of the part and a part of at most 2^1025, a zero that comes from underflow a ball within 2^-1080, and the radius alone is larger than that. C and S come from f and g here (the power series is not used beyond |theta| = 12000). In each part the ball of the real or imaginary part of f or g is multiplied by cosh or sinh of H, above e^H/3, and by cos or sin of Re theta, one of which is at least 0.7. The radius of that ball is at least the remainder that was added to it, and this is above 2^-20000: the sum stops at the first even N with a remainder below 2^-(bits + 4)/(|z||theta|), times y/|z| for imaginary parts, one step makes it smaller by at most about |theta|^2, and bits < 2700, |z| < 2^1025, |theta| < 2^2050, y/|z| > 2^-2100. Radii only add up, and e^H = 2^756388 or more, so the radius of the part is above 2^730000.

**Rounding.** The midpoint of the last ball is rounded once to 53 bits, or to a multiple of 2^-1074, ties to even; err = |midpoint - value| + radius, computed exactly and rounded up.

### Zeros
C(z) = 0 in the sector means, with 7.5.9 and w(b) = ((1-i)/(pi z)) (1 + eta) (b as above),
e^(-i theta) (-i/(pi z)) (1 + eta) = 1 - delta, delta = ((1+i)/2) e^(i theta) w(a).
For S the factor -i is 1 and delta has (1-i)/2; for C - iS it is 1 - i and delta = 0. Taking logarithms, for one integer n,

(*) z^2 = 4n - c + (2i/pi) (log(pi z/k) - eps(z)), eps = Log(1 + eta) - Log(1 - delta), (c, k) = (1, 1) for C, (0, 1) for S, (1/2, sqrt 2) for C - iS.

(The leading terms agree with DLMF 7.13.5 to 7.13.7.) `zero` starts from (*) without eps, takes Newton steps, and certifies the result: with y about 1/F'(z), r > |y F(z)| + 2 r |1 - y F'(Z)| on the square Z of half width r about z. Then u -> u - y F(u) maps Z into its interior and contracts, so Z has exactly one zero (Krawczyk's test; for complex Z the mean value lies in the convex hull of F'(Z), which the rectangle of balls contains). It also certifies |Re z^2 - (4n - c)| < 1.

**All zeros, numbered rightly.** Let 0 <= y <= x, s = z^2 and |s| >= 35, rho = |a| = |b| = sqrt(pi/2)|z| >= 7.41.
1. By the remainder above with N = 2, |eta| <= 1/(2 rho^2) + sqrt(pi) e^2 sqrt(3) (3/4)/rho^3 < 0.0092 + 0.0419 < 0.052, and |delta| <= |w(a)|/sqrt 2 < 1.052/(sqrt(2 pi) rho) < 0.057. So |eps| < 0.054 + 0.059 = 0.113. As 0 <= arg z <= pi/4, (*) gives -0.573 < Re s - (4n - c) < 0.073.
2. The right side of (*) as a function of s has a derivative of modulus at most (2/pi)(1/(2|s|) + |eps'(z)|/(2|z|)). From C + iS = ((1+i)/2)(1 - e^(i theta) w(a)) and (C + iS)' = e^(i theta): |delta'| <= 1. With w' = -2bw + 2i/sqrt(pi) and N = 3, |d eta/db| <= 1/rho^3 + 0.75/rho^5 + 98.6/rho^4 + 49.4/rho^6 < 0.036, so |eta'(z)| < 0.046. Hence |eps'| < 0.049 + 1.061 = 1.11, and the derivative is below 0.07.
3. Uniqueness: two zeros with the same n and |s| >= 36 have Re s > 35.9 (Im s < 2 at |s| = 36 and grows like a logarithm), so |s| >= 35 on the segment between them, which stays in the quadrant 0 <= arg s <= pi/2; by 2. they are equal.
4. Existence for n >= 10: the right side of (*) maps the convex compact set {-0.573 <= Re s - (4n - c) <= 0.073, 0 <= Im s <= Re s} into itself: its imaginary part (2/pi)(log(pi|z|/k) - Re eps) is positive and below Re s. By Brouwer's theorem there is a solution, and it is a zero.
5. The first ten: check/ counts the zeros in the squares |x|, |y| < sqrt(4N - c + 2), N = 0, ..., 10, by the argument principle, with enclosures of the function on every piece of the path: 1 + 8N for C, 3 + 8N for S, 1 + 4N for C - iS. The zeros at 0 (simple; triple for S) and the images of the N certified ones are that many: +-z, +-conj z, +-iz, +-i conj z for C and S; +-z, +-i conj z for H = C - iS, for which H(-z) = -H(z) and H(iz) = i conj H(conj z). So there are no others in these squares, on the axes and diagonals included. Zeros outside the square for N = 10 have n >= 11 in (*).

Hence the zeros with 0 < y < x are z_1, z_2, ..., one for each n >= 1, and Re z_n^2 lies within 1 of 4n - c, which is what `zero` certifies. |z_n| grows with n. For C - iS, 1. shows that e^(-i theta) w(b) has a modulus below 0.08 for -x <= y < 0, |s| >= 35, so there are none in that sector.
**Real zeros:** only 0. For x > 0, C(x) > 0 and S(x) > 0: with u = t^2 the integrands are cos(pi u/2)/(2 sqrt u) and sin(pi u/2)/(2 sqrt u), whose lobes alternate in sign and shrink; the first lobe of S is positive, and the first minimum of C is C(sqrt 3) = 0.321.

## Cost
Per call at most six precisions. Asymptotic series: N <= |theta| terms; power series: fewer than 2|theta| + bits/2 terms. Neither is used where it needs more than a few thousand terms of a few thousand bits. Hardest known arguments: x an integer and y tiny, where Im C or Im S is about y^3 and 2560 bits are used: RESULTS.md has the times. A zero costs about 1 to 6 ms, the most for small n (up to 10 ms on a machine under heavy load).
Nothing allocated grows with an argument beyond numbers of a few thousand bits, except the list of zeros, 40 bytes each, which grows as they are found. The three loops over terms ask the engine's interrupt check at every step; it unwinds with the engine's own payload when a stop was requested. (The series of sinh, a few hundred terms at most, doesn't ask.) `zeros` also asks `stop` before each zero. No panic otherwise, no `unsafe`.

## check/
A crate of its own; it shares no code with src/. It gets w(z) from the ball path of nu.sf-faddeeva and uses 7.5.9, at 160 to 4090 bits: no power series, no f and g. Two symmetries are used for values: C(-z) = -C(z), S(-z) = -S(z) for x up to about -512 (the engine's bound of |x| has 32 bits and is rounded up: -511.9999999 is turned, -511.9999 is not), and for every x < 0 where the exponent is held (below); and for |y| > |x|, |y| > 1000 first the exchange of x and y, C(z) = i conj C(y + ix), S(z) = -i conj S(y + ix), after which y takes the part of x in the first rule. Everywhere else the check works at z itself. So claim 7 is used, not checked, in these regions; it follows from the power series (DLMF 7.4.5, 7.4.6). (src/ takes only C and S at real arguments from that pack, from its double path, so the check of these is independent only as far as the two paths are.) For given values and bounds it decides |value - exact| <= err, err <= 0.502 units + 2^-1074, the infinities, and the sign of every part that is not exactly 0. **Not checked: the sign of a zero that is exact**, that is of the parts that vanish on an axis: +0 and -0 are both accepted there. tests/values.rs (`on_the_axes`) compares these signs with those of the values just beside the axis. Next to 2^-1074 the criterion lets a neighbour pass that is one smallest double away. For zeros it counts, by the argument principle, exactly one zero in the rectangle of the bounds (enlarged by 2^-16 of itself), and counts the zeros in squares (`count_square`, for r > 0; r = 30 takes about 15 s). An edge of the rectangle is halved at most 40 + |log2(width/height)| times: at number 2^52 the rectangle is about 2^51 times as wide as high, the zero can be as near to a long edge as 2^-16 of the height, so 67 halvings are needed and the rest is reserve. `fresnel_check::zero` isn't told the number of the zero, so it would not notice a right zero under a wrong number; the numbers rest on the proof above, on `zero`'s own test of Re z^2, and on the comparison in order with mpmath.

**The held exponent in check/.** Let q = pi |xy|. From about |xy| = 1304 on (q > 4096), check/ writes e^4096 for e^q and e^-4096 for e^-q in the two waves e^(-i theta) w(b) and e^(i theta) w(a) (the bound that is compared with 1304 is rounded up to 32 bits, so 1303.9999999 is held and 1303.999999 is not; 1304 pi = 4096.64 leaves room for that), but takes w at the true a and b, and decides only signs: a part is accepted if it is the infinity of the sign found, and only where the part found is above 2^1099. This is right **for x > 0**, whatever y is:
- The growing wave is e^q w(b) for y > 0 and e^q w(a) for y < 0, times a number of modulus 1. For |y| <= x that argument of w has an imaginary part >= 0 and |w| <= 1. For |y| > x it is in the lower half plane, and w(b) = 2 e^(-b^2) - w(-b) with |e^(-b^2)| = e^-q: times e^q this is a term of modulus 2 and a wave with |w(-b)| <= 1. The held exponent makes the first term smaller.
- The falling wave has its argument in the upper half plane and stays below 1.
- So every part is e^q A + B, and the part found is e^4096 A + B' with the same A and |B|, |B'| < 2. If it is above 2^1099, A has its sign, and e^q A is larger still.

For x < 0 it is the *falling* wave whose argument is in the lower half plane: there 2 e^(-b^2) has the modulus 2 e^q, the true product with e^-q has modulus 2, but with e^-4096 it becomes 2 e^(q - 4096), which exceeds e^4096 from about q = 8192 on. check/ of round 2 made this mistake for -512 < x < 0: it refused the right infinities there and accepted others. Hence the turn to -z for every x < 0 with a held exponent. Where nothing is held, both factors are the true ones, and no turn is needed for a right result.

`fresnel_check::zero` can take seconds to refuse absurd input (2.7 s at 1e308 + 1e-300 i), as its precision grows with the smaller bound up to 4000 bits.
