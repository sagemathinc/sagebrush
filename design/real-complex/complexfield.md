# ComplexField(p), complex numbers of any precision

How `lib/_sage_complex.py` computes, and why its results are right. "Sage" is what Sage 10.10 printed; it is never a reason. [P] = proved here, [S] = cited.

**Scope:** elements of `ComplexField(p)`: making them, common precision, printing, `+ - * /`, `~z`, powers, `abs arg norm conjugate`, `sqrt nth_root`, `exp`, the six circular and six hyperbolic functions, their inverses, and for `log(base=None)` only what belongs to the field. The complex logarithm and the kernels for log(1+S), atan, log 2, pi are log.md's (sections 1-3 and 6).

## 0. Sources
| short | work |
|---|---|
| DLMF | NIST Digital Library of Mathematical Functions, ch. 4, by equation number |
| Kahan | W. Kahan, Branch Cuts for Complex Elementary Functions, or Much Ado About Nothing's Sign Bit, 1987: Table 1, the rule "Counter-Clockwise Continuity", the programs CSQRT, CASIN, CACOS, CATANH |
| G | ISO/IEC 9899:TC3 draft N1256 (C99), Annex G, G.5.1, G.6, G.6.1-G.6.4 |
| MCA | R. Brent, P. Zimmermann, Modern Computer Arithmetic (author's version 0.5.9): 3.1.8 Ziv's algorithm, 3.1.9 rounding and Theorem 3.2, 3.2 addition, 3.4.2 division, 3.5 square root, 3.6 conversion, 4.3 argument reduction, 4.4 power series, 4.9 binary splitting |
| MPFR | the GNU MPFR manual, chapters on rounding and on exceptions (overflow, underflow) |
| HFT | T. Hull, T. Fairgrieve, P. Tang, Implementing the complex arcsine and arccosine functions using exception handling, ACM TOMS 23 (1997) 299-335. Cited from memory for the idea only; everything used is proved in 7.1 |
| LW, GS, B | theorems of Lindemann-Weierstrass, Gelfond-Schneider, Baker (A. Baker, Transcendental Number Theory, 1975, ch. 1 and 2). Cited from memory |
| Manual | Sage 10.10 reference manual, rendered pages complex_mpfr and real_mpfr |

## 1. Notation, enclosures, loop, promise
- p >= 1 precision; a finite part is a triple (s, m, e): s*m*2^e. o(t): t rounded once to p bits, to nearest, ties to even (MCA Def. 3.1, Thm 3.2), as if exponents were unbounded, then overflow to +-infinity (MPFR, exceptions). Underflow is decided from t itself, not from o(t): 4.7. Exponent range as in the Manual for real_mpfr: |e| <= 2^62 - 1 for the number in the form 0.1xxx * 2^e (decision D9).
- **Breakpoint** = p+1-bit midpoint between two neighbours. W = working precision, u = 2^-W.
- **Enclosure**: per part a midpoint and a radius (log.md section 1). The radius that is carried is the proof of a result. The counts "K u" below are proofs that the radius stays below K u; they fix only the first W and the cost.
- **Loop** (Ziv, MCA 3.1.8): W0 = p + 20 + (bits known to be lost). Accept a part when both ends round to the same number and lie on one side of 0. Otherwise repeat only that part, W <- W + max(32, bits seen lost), then W <- 2W (log.md section 6).
- **W follows the bits lost, never the size of an exponent.** Inside the loop exponents are unbounded integers. x + y with far apart exponents is not aligned: the smaller term goes into the radius when it is below 2^-(W+2) of the larger.

**The promise, part by part:**
| operation | promise | why the loop ends |
|---|---|---|
| conversion, + - * /, ~z, norm, abs, sqrt | correct rounding, guaranteed | exact decision, section 4 |
| arg, exp, 12 direct and 12 inverse functions | correct rounding, guaranteed | LW, 5.1 and 7.6 |
| log, log(z, b) for real b > 0 | correct rounding, guaranteed | log.md 3.1, 3.7 |
| z^n, n integer, when z^abs(n) is short (8.2); always for abs(n) <= 8 | correct rounding, guaranteed | exact |
| all other powers, nth_root | correct rounding whenever the loop accepts; at the cap an error <= (1/2 + 2^-32) ulp. Parts that are exactly 0 are always found | 8.4 |
"Guaranteed" is a statement about the value: the running time in the transcendental cases has no proved bound, only the expected one (a second pass has a chance of about 2^-14).

## 2. Making elements, common precision
- `C(a)`, `C(a, b)`, `C((a, b))`, `C([a, b])`: parts converted separately with o. Integers and rationals exactly, then one rounding; Python float, RDF, RealField(q), ComplexField(q), CDF: exact dyadic value, one rounding, sign of zero kept. Python complex, CDF keep both signs.
- Real algebraic numbers and symbolic constants: the nearest number. Sage is one ulp low for `CC(sqrt(2))` (section 11).
- Strings: blanks ignored; a real literal, or `a+b*I`, `a-b*I`, `b*I`, `I*b`, `I`, `-I`, imaginary unit written I, i or j (`2i`, `2j` too). Refused with ValueError: "", "1/3", "nan", "inf", "(1,2)", "0x10", "1_000". A pair of strings: each a real literal. The decimal is converted exactly, then rounded once (MCA 3.6.2).
- Sage 10.10: `CC(None)` and `CC()` are 0; `CC(oo)`, `CC(NaN)` work, unsigned infinity is refused; three entries, dict, vector are refused; a second argument with a complex value is refused.
- **Common precision**: the smaller one. Both operands are first converted to the common field, then the operation is done: Sage's output, C24(1) + C100(2^-24 + 2^-60) = 1. This is the meaning of the operation between two fields, not an inner rounding. Integers and rationals are converted to the field of the other operand; Python float and RDF count as 53 bits. A Python float or complex as the base of a power comes into ComplexField(p) (Sage 10.10: float(.3)^C100(1/3, 2/7) has 100 bits). Sage 10.10: Python complex + ComplexField gives Python complex; Sage 10.10: C100 + CDF gives CDF, C(53) + CDF gives C(53), C24 + CDF gives C24; balls and intervals are refused.
- `==` and order: common precision, order lexicographic by (re, im); NaN == NaN is True in Sage. `hash(CC(1)) == hash(1)`. `z[0]`, `z[1]`, `list(z)`; `float(z)` and `RR(z)` only for imaginary part 0; `int(z)` and `ZZ(z)` refused; `z.n(q)` with q > p refused.

## 3. Printing
1. Digits in the short print: d = max(2, floor((p-1) log10 2)); `str()` without `truncate`: d = 1 + ceil(p log10 2). Both agree with Sage at every p from 1 to 139. Meaning: d digits survive decimal -> binary -> decimal when 10^d < 2^(p-1), and the longer form returns the same binary number (free-format output, MCA 3.6.1).
2. The decimal is correctly rounded to nearest: MCA Algorithm 3.10 (PrintFixed, Thm 3.16).
3. Let E be the exponent of the rounded decimal d.ddd*10^E. Plain notation for -5 <= E <= 5, otherwise d.ddd"e"E. 999999.9999999999 prints 1.00000000000000e6. Missing digits before the point are zeros: C2(10^4) prints 8200., C(4)(99999) prints 98000.
4. Zero prints with d digits after "0." ("0.000000000000000").
5. Parts: imaginary part zero of either sign: only the real part. Real part zero: only "b*I". Otherwise "a + b*I" or "a - b*I" with |b|, the sign taken from b; -infinity gives "1.0... - +infinity*I". NaN: "NaN + NaN*I".
6. `str(base, istr, digits, no_sci, e, skip_zeroes, truncate)` apply to each part. Bases 2 to 62, others ValueError; "@" as exponent sign for bases other than 10.
Cost O(M(p) log p) or O(p^2). A huge exponent needs 10^k only to working precision; k is as long as the exponent, not as its value.

## 4. Operations decided exactly
### 4.1 Sparse sum [P]
Given at most 6 dyadic terms t_i (each an exact product of parts). Goal: the sign of T = sum t_i, or o(T).
Sort by size. Keep an exact partial sum A. Before taking the next term, let B = 6 * |largest remaining|. If A != 0 and B is less than both the last bit of A and |A| 2^-(p+3), stop: a breakpoint near A is A itself or at least one last bit (of A or of the breakpoint) away, so the rest cannot cross it; sign T = sign A, and o(T) follows from A and the sign of the rest, as with a sticky bit (MCA 3.2), or, if the rest is not known to have one sign, from the sign of the rest found in the same way. Otherwise add the term exactly.
Cost: a term is added only if A = 0 or it reaches to within 3 bits of the last bit of A or p+6 bits of its first, so no shift is longer than the lengths of the terms plus p + O(1). **Huge gaps of exponents cost nothing.** A = 0 at the end means T = 0 exactly.
### 4.2 + - and conjugate
One rounding per part. Zero sum: +0, or -0 if both terms are -0 (G.5.2, real addition). `-z` and `conjugate` change signs, also of zero.
### 4.3 z*w = (ac - bd) + (ad + bc) I
Each part is o of a sparse sum of two exact 2p-bit products. So a part that cancels is still right in all its bits. Cost 4 M(p) (or 3, MCA 1.3.2 and 3.3) + O(p). Squares: (x-y)(x+y), 2xy, also exact before one rounding.
### 4.4 z/w, w finite and not 0
re = (ac+bd)/n, im = (bc-ad)/n, n = c^2+d^2.
1. Numerators: exact sparse sums; a zero numerator gives the zero of the textbook formula.
2. Quotient enclosure at W = p + 20. Accept if the loop's test holds.
3. Otherwise the interval holds one breakpoint m. Decide the sign of (ac+bd) - m(c^2+d^2) by 4.1: +- gives the side, 0 gives the tie, to even. **One step, no loop.** ~z is the case 1/w.
### 4.5 norm = x^2 + y^2: one sparse sum, one rounding. abs:
The norm is formed as an exact sum (4.1, to 2p+2 bits), then the integer square root with its remainder as sticky bit decides: one step, a tie is possible (p = 2, abs(3+4I) = 5). No spurious overflow or underflow, since exponents are unbounded inside.
### 4.6 sqrt (Kahan CSQRT; DLMF 4.2.28 with a = 1/2)
r = |z|, U = sqrt((r + |x|)/2), V = |y|/(2U). Result U + iV for x >= 0, V + iU for x < 0; imaginary part with the sign of y, a zero y of either sign counted as +0 (decision D2: the principal value of DLMF 4.2, -pi/2 < arg sqrt <= pi/2). No subtraction, so U, V have radius <= 6u, 9u.
[P] For y != 0 neither U nor V is a breakpoint. Let M be one; its odd part is > 2^p. V = M: then U = |y|/(2M) is rational and U^2 = V^2 + |x| is dyadic, so U is dyadic and |y| = 2UM has an odd part >= that of M, but y has only p bits. U = M: the same with V. For y = 0, M^2 = |x| is impossible for the same reason.
[P] The loop ends at W = O(p): M satisfies g(M) = 4M^4 - 4M^2|x| - y^2 != 0; for exponents of x, y less than 2p+8 apart g(M) is a dyadic number of O(p) bits, which bounds |U - M| from below; for larger gaps U is sqrt(|x|)(1 + relative < 2^-(4p)) and M^2 - |x| != 0 has 2p+2 bits (for |y| much larger than |x| the same with |y|/2).
**sqrt(z) and z^(1/2) differ when Re z < 0 and Im z is -0**, because the power uses log, where -0 is the lower side of the cut (6, 8.1): for z = -4 - 0i, sqrt(z) = 2i and z^(1/2) = -2i. Sage prints the same two signs (Sage 10.10: 2.0*I and 1.22e-16 - 2.0*I).
`sqrt(all=True)`: [s, -s]; for zero one entry. Cost 2 square roots + 1 division.
### 4.7 The bottom of the range: one decision, not two [P]
m = 2^(-2^62) is the smallest number. A value v that is not 0 becomes the nearest of 0 and m: m for |v| > m/2, 0 for |v| <= m/2 (the tie goes to the even neighbour, 0). Sage 10.10 prints the same for products and quotients at p = 2, 3, 5, 24, 53, 100.
Let r be |v| rounded to p bits. m/2 is itself a p-bit number and rounding is monotone, so r > m/2 implies |v| > m/2, and r < m/2 implies |v| < m/2. **Only r = m/2 says nothing**: then v itself is asked (argument `above` of `_range`). At the top there is no such case: the bound between the largest number and infinity is a breakpoint of p+1 bits, and "round, then compare" is one decision.
How v is asked, always after the rounding, so ordinary results pay nothing:
- exact integers with a sticky bit (+ - * / ~ norm abs, short powers, conversions): were the bits cut off above r? The sticky bit is right for m/2, too, as m/2 is a one-bit number.
- `_far_ratio`: if the quotient's enclosure contains m/2, the sign of (numerator) - (m/2)(denominator) by 4.1.
- enclosures (`_accept`): the ball must lie above m/2, or not above it; otherwise the loop goes on. It ends for transcendental values.
- log, log to a base: _sage_log.py has no range. If a part comes back as m/2, it is asked for once more, rounded away from zero: another number appears just when |v| > m/2.
**Values m/2 (1 + tiny).** For some functions the loop would need as many bits as the exponent has size, about 2^62. For these an exact criterion decides as soon as the enclosure contains m/2; M = m/2, n = x^2 + y^2, x, y >= 0, every sum by 4.1:
| part | is above M just when | why |
|---|---|---|
| smaller part V of sqrt | y^2 - 4M^2 abs(x) - 4M^4 > 0 | (y/2V)^2 - V^2 = abs(x), and the left side falls with V |
| arg, x > 0 | y > M x | y > x tan M is meant; y - Mx is 0 or at least 2^-(2p) of Mx, and tan M = M(1 + O(M^2)) |
| Re arcsin | x^2 - S(n + 1) + S^2 > 0, S = sin^2 M | hyperbola x^2/S - y^2/(1-S) = 1 through w for M = the part; the polynomial is x^2 >= 0 at S = 0, -y^2 <= 0 at S = 1, one zero between |
| Re arccos | y^2 - S(n - 1) - S^2 > 0 | the same with cos and sin exchanged |
| their Im part h | y^2 - S(1 - n) - S^2 > 0, S = sinh^2 M | ellipse x^2/(1+S) + y^2/S = 1; the product of the zeros is -y^2, so one is positive |
| Re arctanh | 2x cosh m - (1 + n) sinh m > 0 | tanh(2 Re) = 2x/(1+n) |
| Im arctanh | 2y cos m - (1 - n) sin m > 0 | tan(2 Im) = 2y/(1-n) |
For 1/w the first three polynomials are multiplied by n^2, and 1 - n becomes n - 1 in the last. S, sin m, ... are replaced by their Taylor sums in m (exact fractions) with the rest bounded by twice the first omitted term; more terms are taken until the sign is clear. That ends: the left sides are not 0, as e^(im) and e^m are transcendental and the coefficients are algebraic, not all 0.
Im cos and Im sec at tiny x, y have another main term, xy: see 5.4.

## 5. The direct functions
### 5.1 Why the loop ends [P]
Let x, y be dyadic, z != 0. LW: exponentials of distinct algebraic numbers are linearly independent over the algebraic numbers.
- exp: Re = (e^(x+iy) + e^(x-iy))/2. An algebraic value A would be a relation between e^(x+iy), e^(x-iy), e^0 with y != 0: distinct exponents, contradiction. y = 0: real exp. Im the same.
- sin, cos, sinh, cosh: each part is a combination of e^(+-ix+-y), x, y != 0: four distinct exponents, all different from 0.
- tan, cot: Re tan = A means sin 2x - A(cos 2x + cosh 2y) = 0; e^(2y) has coefficient -A/2, so A = 0, but then sin 2x = 0, false. Im: sinh 2y - A(cos 2x + cosh 2y) = 0; e^(2ix) gives A = 0, then sinh 2y = 0, false.
- sec, csc: Re sec = A means cos x cosh y = A(cos 2x + cosh 2y)/2; the exponents +-2ix are not among +-ix+-y, so A = 0; false. The other parts alike.
- On an axis (x = 0 or y = 0) they are real functions of one dyadic number != 0, transcendental by LW, or exactly 0 (sign: 5.5) or 1.
So no non-zero part is ever a breakpoint or 0. Correct rounding is guaranteed.
### 5.2 Formulas without cancellation
s = sin x, c = cos x, S = sinh y, C = cosh y (all 6 with radius <= 1u from 5.3).
| f | real part | imaginary part | from | radius |
|---|---|---|---|---|
| exp | e^x cos y | e^x sin y | 4.2.24 | 3u |
| sin | s C | c S | 4.21.37 | 3u |
| cos | c C | -s S | 4.21.38 | 3u |
| tan | s c / D | S C / D, D = c^2 + S^2 | 4.21.39 with cos 2x + cosh 2y = 2c^2 + 2S^2 (4.21.28, 4.35.27) | 9u |
| cot | s c / D' | -S C / D', D' = s^2 + S^2 | 4.21.40, same step | 9u |
| sec | c C / D | s S / D | 1/cos, 4.21.42 | 9u |
| csc | s C / D' | -c S / D' | 1/sin, 4.21.41 | 9u |
Counts: square 2+1 = 3, sum of positive terms 3+1 = 4, numerator 3, quotient 3+4+1 = 8, the ninth for terms in u^2. **D is a sum of squares, so nothing is lost near the poles**; the bits lost sit in s or c alone, where 5.3 handles them.
Hyperbolic: sinh z = -i sin(iz), cosh z = cos(iz), tanh z = -i tan(iz), csch z = i csc(iz), sech z = sec(iz), coth z = i cot(iz) (4.28.8-13): the same formulas with x and y exchanged; signs in 5.5.
Tested on 865 hard points: worst radius seen 4.5u.
### 5.3 Real kernels
Pi, log 2 from log.md.
**E(x), e^x** (MCA 4.3.1, 4.4.2). |x| < 2^-(W+2): 1 with radius 2^-(W+1). Else k = round(x/log 2), r = x - k log 2, log 2 to W + bits(4N+6) + bits(k) + 4 bits, |r| <= 1/2; t = r/2^j, j about sqrt(W); N Taylor terms in fixed point with W' = W + j + bits(4N+6) + 2 bits; j squarings; times 2^k.
[P] In units 2^-W' the error of term n is e_n <= e_(n-1)/(2n) + 1/(2n) + 1 <= 2, so the sum has error <= 2N, tail <= 1 by the choice of N, relative <= 4N+4 since e^t >= 0.6. Each squaring doubles the relative error and adds one rounding: after j of them <= 2^j(4N+6)2^-W' <= u/2.
Cost O(sqrt(W)) M(W); large W: bit-burst (MCA 4.9.2).
**SC(x), sin and cos**. k = round(2x/pi), r = x - k pi/2, |r| <= pi/4 (k = 0 needs no pi). Work with v = 1 - cos r: t = r/2^j, v(t) = t^2/2 - t^4/24 + ..., then v(2t) = 2v(2 - v); cos r = 1 - v, |sin r| = sqrt(v(2 - v)); quadrant by k mod 4.
[P] v is never the difference of close numbers. Relative condition of v(2^j t) in v(t) is x cot(x/2) / (t cot(t/2)) <= 1, so the errors only add: <= (3j + 2N + 4)u'. 1 - v >= 0.70, so cos r has less than half the relative error of v. Bits lost: only in r. If |r| is about 2^-L, pi needs W + max(0, exponent of x) + L bits; L is seen after the first try.
**SH(y), sinh and cosh**. |y| >= 1: from E(|y|) and its inverse; the difference costs a factor coth 1 < 1.32. |y| < 1: w = cosh t - 1, w(2t) = 2w(2 + w), condition <= (y coth(y/2))/2 <= 1.09, sinh = sqrt(w(w+2)), cosh = 1 + w.
### 5.4 Very large and very small arguments
- Tiny x or y (2^-10^9): no reduction, the series stops at once; no cost.
- **Im cos, Im sec (cosh, sech) with x, y both below 2^-(p+4)** [P]: the main term xy has 2p bits, so it can be a breakpoint, or m/2, and the loop would follow the exponent. sin x sinh y = xy(1 + (y^2 - x^2)/6 + O(4)), and for x = y it is x^2(1 - x^4/90 + ...). The same divided by cos^2 x + sinh^2 y = 1 - x^2 + y^2 + O(4) is xy(1 + 5(x^2 - y^2)/6 + O(4)), and for x = y x^2(1 - 2x^4/3 - x^4/90 + ...). If x and y differ, abs(x^2 - y^2) >= 2^-p max(x,y)^2, and the terms O(4) are smaller. The whole deviation is below 2^-(2p+8), which reaches no other breakpoint: round "xy, a little more (or less)" from the exact product.
- |y| large in tan, cot (tanh, coth in x): if |y| > W + 4 the imaginary part is +-1 with radius 2^-(W+1): |1 - S C/D| = |c^2 - e^-|y| |S||/D <= 1/S^2. The real part s c/D comes from E with an unbounded exponent. It underflows for |y| above about 1.6 * 10^18.
- |y| >= 2^64 in sin, cos, exp...: overflow or underflow is certain unless the other factor has an exponent below -2^63; only its sign and exponent are needed. **e^y itself is not computed.**
- **Where the size of the exponent does cost**: sin, cos of x with exponent e > 0, and exp's imaginary part, need pi to W + e bits; e^x needs log 2 to W + min(e, 65) bits only, because larger x overflow. For e up to the limit L_red (decision D8: 2^24) the work is announced by tick(M(e) log e) before it starts. Above it: NotImplementedError. Sage 10.10: Sage answers for 2^(10^6).
### 5.5 Signs of zeros, finite arguments
A zero part has the product of the signs of its factors in 5.2 (sin(+-0) = +-0, sinh(+-0) = +-0, D > 0); hyperbolic functions likewise from 4.35.34-37. This is what G.6.2.4-6 and G.6.3.1 say, and agrees with Sage in all 322 finite cases tried.

## 6. arg and log
- `arg(z)` = atan2(y, x), in (-pi, pi], and -pi for y = -0, x < 0 or x = -0 (G.6 paragraph 6; Manual; Sage the same). Algorithm and proof: log.md 3.6. A real field element: 0 or pi. Result in RealField(p), so arg may be larger than the true pi.
- `log(base=None)`: value, algorithm, promise: log.md 2, 3.5-3.7. Special values: G.6.3.2.
- Bases: integer, rational, float, real or complex field element, converted to ComplexField(p) with one rounding (integers and rationals to p bits as in section 2). Sage 10.10: as a method Sage takes what converts to a real number, refuses "e", e, pi, I, 2+I, and gives an unrelated TypeError for a negative base; the function log(z, b) takes a complex b. We take all numbers in both forms (D7). Base 1: Sage prints +infinity + +infinity*I for z = 1+2I; ours: the quotient by +0 of 9.2. Base 0: 0.

## 7. The inverse functions
### 7.1 Kernel for arcsin, arccos, arccosh, arcsinh [P]
DLMF 4.23.34-38: with r = |z+1|, s = |z-1|, alpha = (r+s)/2, beta = (r-s)/2, x, y >= 0: arcsin z = arcsin beta + i log(alpha + sqrt(alpha^2-1)). These lose bits near the cuts, near +-1 and for small z. The following does not. Put
- X1 = x+1, X2 = |x-1| (one rounding each), r = sqrt(X1^2+y^2), s = sqrt(X2^2+y^2), a = y^2/(r+X1) = r - X1.
- **m = alpha - 1** = (a + y^2/(s+X2))/2 for x <= 1; = (a + (s+X2))/2 for x > 1.
- **d = alpha - x** = (a + (s+X2))/2 for x <= 1; = (a + y^2/(s+X2))/2 for x > 1.
 Proof: r + s - 2 = (r-X1) + (s-(1-x)) as X1 + (1-x) = 2; for x > 1, X1 - (x-1) = 2 gives r + s - 2 = (r-X1) + s + (x-1). And r + s - 2x = (r-X1) + s + (1-x); for x > 1, = (r-X1) + (s-(x-1)). s - X2 = y^2/(s+X2).
- h = log1p(m + sqrt(m(m+2))) = log(alpha + sqrt(alpha^2-1)); q = sqrt(d(alpha+x)) = sqrt(alpha^2-x^2).
- **|Im arcsin| = h; Re arcsin = atan2(x, q); Re arccos = atan2(q, x)** with x signed: arcsin beta = atan(beta/sqrt(1-beta^2)), beta = x/alpha (from r^2 - s^2 = 4x).
Every sum has positive terms: **no bits are lost anywhere in the plane**, near +-1, near the cuts, for tiny or huge z. y = 0, x > 1: d = 0, so the real part is exactly pi/2 or 0. y = 0, x <= 1: h = 0.
Radius: X 1, r and s 3, a and y^2/(s+X2) 6, s+X2 4, m and d 7, alpha 8, alpha+x 9, q 10; m(m+2) 16, its root 9, sum 10, log1p has condition t/((1+t)log(1+t)) <= 1: h <= 12u. Angle: ratio 11, then at most 4 in atan2 with pi/2 or pi: <= 15u. Seen: 2.7u.
Use: arccosh z = h + i sgn(y) Re arccos z (Kahan Table 1, 4.37.21); arcsinh z = i arcsin(-iz) (4.28.8).
log1p(t) = L(t) of log.md 3.2 for t <= 1/2, else log of the enclosure 1+t.
Cost: 4 square roots, 3 divisions, one log, one atan.
### 7.2 arctanh, arctan (4.37.24, 4.23.36, Kahan CATANH) [P]
x, y >= 0: Re = log1p(4x/((1-x)^2+y^2))/4; Im = atan2(2y, (1-x)(1+x) - y^2)/2; signs by oddness; arctan z = -i arctanh(iz).
Re <= 6u: only positive terms. Im: D = (1-x)(1+x) - y^2 cancels near |z| = 1, harmlessly: |error of D| <= 4u(|D| + y^2), it turns the angle by at most 2y * |error|/(4y^2+D^2), and the angle is >= 2y/sqrt(4y^2+D^2). The relative error is therefore <= 4u + 4u y^2/sqrt(4y^2+D^2) <= 4u + (16/3)u (y >= 2: |D| >= (3/4)y^2; y < 2: the quotient is <= y/2). With atan2: <= 15u.
### 7.3 arccoth (4.37.9)
From arctanh(1/z), multiplied out: Re as in 7.2, the same formula; Im = atan2(-2y, (x-1)(x+1) + y^2)/2. Same proof, D changed in sign. z = 0 needs no division: real part 0, imaginary part -+pi/2.
### 7.4 arcsech, arccsch (4.37.7-8) and arcsec, arccsc, arccot (4.23.7-9)
f(1/z) with a rounded 1/z loses bits near 1/z = +-1, and near a cut it can fall on the wrong side. Instead multiply 7.1 by n = x^2+y^2: X1 = n + |x|, X2 = |n - |x||, "x > 1" becomes n < |x|, X1 and X2 are single roundings of the sparse sums x^2 + y^2 +- |x| (4.1), and m, d, alpha+x are homogeneous of degree 1: finally m <- m/n. Radius <= 18u.
arcsec, arccsc, arccot of a ComplexField element are functions, not methods, in Sage; values pi/2 - arcsin(1/z) and so on come from the same kernel.
### 7.5 Cuts and the side
| function | cut | values from above/below |
|---|---|---|
| arcsin, arccos | (-inf,-1), (1,inf) | 4.23.20-21, 4.23.24-25 |
| arctan | i(-inf,-1), i(1,inf) | 4.23.27 |
| arcsinh | i(-inf,-1), i(1,inf) | 4.37.17-18 |
| arccosh | (-inf,1) | 4.37.22-23 |
| arctanh | (-inf,-1), (1,inf) | 4.37.25 |
| arccoth | (-1,1) | through 1/z |
| arcsech | (-inf,0), (1,inf) | through 1/z |
| arccsch | i(-1,1) | through 1/z |
**Rule in force (decision D1, confirmed): Kahan's Counter-Clockwise Continuity**, stated by him for arithmetic without signed zeros: a cut belongs to the side reached last when its finite end is circled counter-clockwise; arccoth, arcsech, arccsch are f(1/z) with 1/z on the real or imaginary axis. On a cut the zero part has no sign: CC(2).arcsin() = 1.5707... - 1.3169...*I for +0 and for -0. This is Sage's value in all 210 cases on axes and cuts (check_formulas.out, Sage's output).
**It departs from Annex G** (G.6 paragraph 3: continuous onto both sides, the sign of the zero chooses). An ordinary +0 gives another value than Annex G on these half-lines: arcsin, arccos, arctanh for x > 1; arctan iy, arcsinh iy for y < -1; arccoth for -1 < x < 0; arcsech for x < 0 and x > 1; arccsch iy for 0 < y < 1. With -0 the other halves differ, too. Price: f(conj z) = conj f(z) fails on the cuts for a zero part. Off the cuts the sign of a zero is kept as in Annex G.
The code has one function `_cut_side`; the choice is one line.
### 7.6 Why the loop ends, and the trap of tiny parts [P]
beta, alpha, the arguments of log1p and atan2 are algebraic. If w = arcsin beta were algebraic and not 0, sin w would be transcendental (LW); log of an algebraic number != 1 likewise. So parts are 0 (only on axes) or transcendental: guaranteed.
**Trap**: a part can equal "algebraic main term * (1 + tiny)", the tiny part as small as 2^(-2*10^9). If the main term were a breakpoint, W would have to follow the exponent. log.md 3.5 met this in log|1+iy|. Here it cannot happen. The main terms are, with M a breakpoint (odd part > 2^p) and p-bit x, y:
| where | main term | M impossible because |
|---|---|---|
| Im arcsin, arccos; Re arccosh (y tiny, abs(x) < 1) | y/sqrt(1-x^2) | y^2 = M^2(1-x^2): odd(M) divides odd(y) |
| Re arcsin (x tiny) | x/sqrt(1+y^2) | same |
| Im arctanh (y tiny), Re arctanh (x tiny) | y/(1-x^2), x/(1+y^2) | y = M(1-x^2) |
| the same through 1/z: Re arcsech, Im arccsch, arccoth (y tiny), Re arccsch (x tiny) | y/(x sqrt(x^2-+1)), y/(x^2-1), x/(y sqrt(y^2-1)) | as above, one more factor on the right |
| at +-1: x = 1, y tiny | sqrt(y) (1+i) | y = M^2 |
| near +-1 in general | parts of sqrt(2(z-1)) | 4.6 |
| cot, csc, coth, csch near 0; arccoth, arccsch, arctanh for huge z | x/(x^2+y^2) | x = M(x^2+y^2) |
| exp, cosh, cos, sec, sech near 0; tan, tanh far out | 1 | 1 is not a breakpoint |
| sin, sinh, tan, tanh, Im exp near 0 | x or y | p-bit numbers |
| arg, and through it Im arccosh, Im arcsech for huge or tiny z | y/x | log.md 3.6 |
In each line the distance from M is at least 2^-(cp), c a small constant, by the size of the integers in the equation; so W = O(p) settles it whatever the exponents are.

## 8. Powers and roots
### 8.1 Definition
z^w = exp(w log z), principal log (4.2.28); modulus and angle 4.2.29-30: E = c L - d T, F = c T + d L with w = c+id, L = log|z|, T = arg z. Integer n: 4.2.27. The exponent is taken exactly: an integer or rational is not rounded (D5); a float or field element is its dyadic value. Precision of the result: section 2; integers and rationals leave p. The base is converted first when the exponent has the smaller precision.
z^0 = 1 for every z, and every kind of zero exponent (D3).
### 8.2 Integer n
- z^abs(n) formed exactly as a Gaussian integer times a power of 2 when abs(n) * (length of x and y over their common unit) <= 8p + 512; then one rounding, or for n < 0 the division step 4.4. **Correct rounding guaranteed.** n = 2: the square of 4.3.
- With parts of far apart exponents the binomial terms are summed exactly (4.1) when abs(n) <= 64 and abs(n) * (bits of a mantissa) <= 8p + 512: **guaranteed** again. So every abs(n) <= 8 + 512/p with abs(n) <= 64 is guaranteed.
- Otherwise binary powering (MCA 2.6.1) for bits(n) <= 64 and exponents of the parts less than 32 apart, else 8.3. [P] Each product rounded in both parts has relative error <= u in norm; from e_2k <= 2e_k + u, e_(k+1) <= e_k + u follows <= (abs(n)-1)u(1+o(1)). Hence W = p + 20 + bits(n) + (bits by which the part is smaller than |z^n|).
Cost O(log n) M(p + log n), against log + exp + sin/cos.
### 8.3 General w [P]
H = max(1, |w| |log z|) rounded up to a power of 2, from a 32-bit estimate. With L, T of radius 5u, |error of E| and of F are <= 13 H u, so each part of e^E (cos F + i sin F) has error <= 32 H u |z^w| (seen: 1.5). W = p + 20 + 5 + log2 H + (bits by which the part is smaller). E, F are sums that may cancel: only absolute error matters, so this costs nothing. H is large only when the result over- or underflows or w is purely turning: if the enclosure of E is beyond the exponent range by more than 64 bits, only signs are computed; F mod pi/2 needs log2 H bits of pi, which D8 limits.
### 8.4 Parts that are exactly 0 [P]
c, d are rational (c may be a fraction n/m; field elements are dyadic), z != 0 has dyadic parts, T = arg z in [-pi, pi], for a root T + 2 pi k in its place. A part of z^w is 0 exactly when F = c T + d L = k pi/2 for an integer k. e^E is never 0.
**d = 0, c != 0.** Then T/pi is rational, so z/conj z = e^(2iT) is a root of unity. It lies in Q(i), whose only roots of unity are 1, -1, i, -i, so T = j pi/4: x = 0, y = 0 or |x| = |y|. F = k pi/2 then says that c*j/2 is an integer.
**d != 0.** With iT, L, i pi logarithms of the algebraic numbers z/|z|, |z|, -1, the equation is
  c (iT) + (i d) L - (k/2)(i pi) = 0,    (*)
a relation with algebraic coefficients, not all 0. By Baker the three logarithms then have a relation with rational coefficients, not all 0: a (iT) + b L + g (i pi) = 0. Its real part is b L = 0. If b != 0, L = 0.
*The case b = 0* (missing in the first version of this proof): then a T + g pi = 0 with a != 0 (a = 0 would give g pi = 0, g = 0), so iT = r (i pi) with r = -g/a rational. Put into (*): (i d) L + (c r - k/2)(i pi) = 0, a relation between the two logarithms L and i pi with algebraic coefficients, and i d != 0. By Baker (for two logarithms Gelfond-Schneider) L and i pi have a rational relation b' L + g' (i pi) = 0, not both 0. The real part is b' L = 0; b' = 0 would leave g' pi = 0, so g' = 0, excluded. Hence L = 0 here as well.
So always L = 0, |z| = 1. Dyadic x = a/2^m, y = b/2^m, m least, with a^2 + b^2 = 4^m: for m >= 1 the sum is 0 mod 4, so a and b are both even and m was not least; so m = 0 and z = 1, -1, i, -i. Then T = j pi/2 and F = c T = k pi/2 says that c*j is an integer. (d L = 0 whatever d is.)
Conversely these cases do give a 0. They are tested, with integers only, before the loop. For a root T + 2 pi k only adds 8k to j in the first case (d = 0 there).
So CC(-1)^(1/2) = I and CC(-4)^(3/2) = -8*I exactly; Sage prints a real part 6.12e-17 and -1.47e-15.
All other parts are not 0, so the loop always reaches an enclosure free of 0.
**The cap, and what is open at it.** That a part is never a breakpoint is not true in general, so there is a cap W = 8p + 512 + (bits lost), and there the rounded midpoint, ties to even: error <= (1/2 + 2^-32) ulp. Two kinds of input reach it: (1) exact ties, such as 9^(3/2) = 27 at p = 4; ties to even is then right; (2) a main term that is a breakpoint times (1 + tiny): Im (1+iy)^c = c y (1 + O(y^2)) with y tiny (about 2^-(4p) or less) and c y of just p+1 bits, for example c = 3/2, y = 4503599627370499 * 2^-1000, p = 53. There the result may be the other neighbour of the tie; the bound holds. The same holds for m/2 at the bottom of the range (4.7): at the cap a value m/2 (1 + tiny) is taken for m/2 and gives 0. That is right for an exact m/2; it is wrong by the bound above for some m/2 (1 + tiny) with a rational or half-integer exponent. Known example, p = 53: (27*2^-3000 + 2^(-2^62+997) i)^(4/3), whose imaginary part is m/2 (1 + t^2/27 + ...), t = y/x, prints 0 instead of m. **Open.** Integer exponents up to 8 are exact and not concerned.
### 8.5 nth_root(n, all=False)
z^(1/n), n >= 1, exponent exact. all=True: the n values |z|^(1/n) e^(i(T+2 pi k)/n), k = 0..n-1, in this order, each angle computed directly, not by repeated multiplication. Zero parts: with T = t pi/4, t + 8k = 2nj. Zero: one entry, 0. Cost for all: one log, one exp, n times sin/cos; tick once per root.
n <= 0 ValueError. Sage 10.10: Sage gives NaN for n = 0, OverflowError for negative n, and for 5/2 a number that is no 5/2-th root: absolute value of z^(1/2), angle of z^(2/5) (D6).
### 8.6 Zero base, overflow
0^w by cexp(w clog 0) in Annex G (footnote 327 allows it): Re w > 0: 0; Re w < 0: +infinity + NaN*I; Re w = 0, w != 0: NaN + NaN*I. Sage prints NaN + NaN*I for every exponent that is not an integer, even 0^(1/2) (D3). z^-1 is ~z also for zeros and infinities. Powers of infinity: 9.3.
Overflow: each non-zero part +-infinity with its own sign, an exact 0 stays 0.

## 9. One table for zeros, infinities, NaN
It holds for every ComplexField(p), 53 included, and for CC. In the code: one section, "special values of + - * / ~ abs norm sqrt ^n"; the functions of 9.1 beside each function. The tests compare every entry for the 49 points with parts 0, -0, 2, -2, inf, -inf, NaN (pairs of them for + - * / and z^w), 13916 in all.
Rule: Annex G where it speaks; elsewhere the function is written through one that it does treat. "Sage" is what Sage's output printed.
### 9.1 Functions
f(conj z) = conj f(z) except on the cuts (D1) and for sqrt with a zero imaginary part (D2); odd or even as noted; it is enough to give x, y >= +0. cis t = cos t + i sin t. Where G leaves a sign open we take +.
| f | z | ours (G) | Sage |
|---|---|---|---|
| exp | inf + 0i | inf + 0i | inf + NaN i |
| | inf + iy | inf cis y | same |
| | -inf + iy | 0 cis y | same |
| | x + i inf; NaN | NaN + NaN i | same |
| | -inf + i inf, -inf + i NaN | 0 + 0i | NaN + NaN i |
| | inf + i inf, inf + i NaN | inf + NaN i | NaN + NaN i |
| | NaN + 0i | NaN + 0i | NaN + NaN i |
| log | x + i inf; inf; -inf; both | inf + i(pi/2; 0; pi; pi/4, 3pi/4) | same |
| | inf + i NaN, NaN + i inf | inf + NaN i | NaN + NaN i |
| | +-0 + 0i | -inf + i(0 or pi) | same |
| sqrt | x + i inf, any x, NaN too | inf + inf i | inf + NaN i, or NaN + NaN i |
| | -inf + iy; inf + iy | 0 + inf i; inf + 0i | same |
| | -inf + i NaN; inf + i NaN | NaN + inf i; inf + NaN i | NaN + NaN i; same |
| | -0 + 0i | +0 + 0i | -0 + 0i |
| | any x, y = -0: as y = +0 (D2, not G) | sqrt(-4-0i) = 2i, sqrt(2-0i) = 1.41 + 0i, sqrt(-inf-0i) = 0 + inf i | same |
| sinh (odd) | 0 + i inf | 0 + NaN i | NaN + NaN i |
| | inf + 0i; inf + iy | inf + 0i; inf cis y | inf + NaN i; same |
| | inf + i inf, inf + i NaN | inf + NaN i | NaN + NaN i |
| cosh (even) | 0 + i inf | NaN + 0i | NaN + NaN i |
| | inf + 0i; inf + iy | inf + 0i; inf cis y | inf + NaN i; same |
| tanh (odd) | inf + iy | 1 + i 0 sin 2y | NaN + 0i |
| | inf + i inf, inf + i NaN | 1 + 0i | NaN + NaN i |
| | x + i inf | NaN + NaN i | same |
| sin, cos, tan | sin z = -i sinh(iz), cos z = cosh(iz), tan z = -i tanh(iz) (G.6 paragraph 7) | so sin(x + i inf) = inf (sin x + i cos x), tan(x + i inf) = 0 + i | tan: 0 + NaN i |
| coth, sech, csch, cot, sec, csc | infinite z: 1/f by 9.2 from the row of f | so cot(x + i inf) = 0 - i, sec(x + i inf) = 0 | NaN + NaN i |
| cot, csc, coth, csch | 0 | 1/z by 9.2: +-inf + NaN i | NaN + NaN i |
| arcsinh | inf + iy; x + i inf; both | inf + 0i; inf + i pi/2; inf + i pi/4 | ValueError |
| arccosh | x + i inf; inf; -inf; both | inf + i(pi/2; 0; pi; pi/4, 3pi/4) | ValueError |
| arccos | x + i inf; inf; -inf; both | (pi/2; 0; pi; pi/4, 3pi/4) - inf i | ValueError |
| arctanh | any infinite z without NaN | 0 + i pi/2 | ValueError |
| | 1 + 0i | inf + 0i | PariError |
| arcsin, arctan | -i arcsinh(iz), -i arctanh(iz) | arctan(+-i) = 0 +- inf i | PariError |
| arccoth, arcsech, arccsch | infinite z: f(0), 0 with the signs of 1/z | arcsech: 0 + i pi/2 | ValueError |
| arccoth | 0; 1 | 0 - i pi/2; inf + 0i | ValueError; PariError |
| arcsech, arccsch | 0 | inf - i arg z (from log(2/z), 4.37.16 and 4.37.19 for large argument); arccsch odd | ValueError |
| NaN in inverse functions | G.6.1.1, G.6.2.1-3 | mostly NaN + NaN i | ValueError |
| abs | any infinite part, the other NaN too | inf (hypot, G.6 paragraph 6) | NaN if one is NaN |
| arg | atan2, F.9.1.4 | 0, pi, pi/2, pi/4, 3pi/4 | same |
Zero parts of inverse functions keep the sign by oddness (arcsin(-0) = -0). Sage printed +0 in every case. It shows only when the whole result is 0.
### 9.2 * and /
Finite results: textbook formulas, zeros by the rules of real addition and multiplication. Sage 10.10: Sage's special values are those of the textbook formulas in all 37 cases tried where no product overflows a double.
With infinities, G.5.1 paragraph 4 and its examples: if both parts come out NaN, recover:
| | ours | Sage |
|---|---|---|
| infinity * nonzero, infinity * infinity | an infinity | the same, unless both parts are NaN |
| nonzero / 0 | (copysign(inf, re w) a, copysign(inf, re w) b); so 1/0 = inf + NaN i | NaN + NaN i |
| 0/0, 0*infinity | NaN + NaN i | same |
| infinity / finite | an infinity | textbook |
| finite / infinity | a zero | NaN + NaN i |
**Finite operands never give NaN**: with exponents unbounded inside, big*big has real part exactly 0 where Sage prints NaN.

~z has the numerator 1 without an imaginary part, so its zeros have the signs of c and -d: ~CC(2) = 0.5 - 0i, but 1/CC(2) = 0.5 + 0i. Sage does the same.
### 9.3 + -, ~z, abs, sqrt and integer powers, complete
**+ -**: each part by the rules of real addition: NaN if a term is NaN or for inf - inf; inf + finite = inf; a zero sum is +0, but -0 for (-0) + (-0). The same as Sage in all 338 cases of Sage's output.
**norm** like abs. **z^0 = 1 + 0i** for every z, NaN too; **z^1 = z**; **z^-1 = ~z**.
**z^c**, c real, not 0, 1, -1: z = 0: 0 + 0i for c > 0, inf + NaN i for c < 0. z infinite without NaN: r cis(c t), t the angle that log gives z in 9.1 (a multiple of pi/4), r = inf for c > 0, r = 0 for c < 0; a cos or sin that is exactly 0 gives a zero, but see the next paragraph. NaN beside an infinity: inf + NaN i, or 0 + 0i for c < 0. Other NaN: NaN + NaN i. This is cexp(c clog z) of Annex G with the angle taken exactly.
**One part infinite, the other finite and not 0: the limit** (D12) [P]. Let R be the size of the infinite part and R -> inf. Then arg z = t + dT with
  re = +inf: dT ~ im/R; re = -inf: dT ~ -im/R; im = +inf: dT ~ -re/R; im = -inf: dT ~ re/R,
and |z| = R (1 + O(1/R^2)). With F = c t (t + 2 pi k on another branch), d cos F = -sin F * c dT and d sin F = cos F * c dT. So a part whose cos F or sin F is 0 behaves like R^(c-1) times a constant with the sign of -sin F * dT or cos F * dT: for c > 1 an infinity with this sign, for 0 < c < 1 a zero with this sign. For c < 0 it is a zero (sign: below for integer c, otherwise +). Examples: (2 + i inf)^2 = -inf + inf i, as (2+iy)^2 = 4 - y^2 + 4iy; (inf - 2i)^2 = inf - inf i; (inf + 2i)^(1/2) = inf + 0i.
So z^2 = z*z for each such z. With a finite part 0, or both parts infinite, the angle alone decides: (inf + 0i)^2 = inf + 0i and (inf + inf i)^2 = 0 + inf i, where z*z by G.5.1 has a NaN.
**z^w**, w not real: exp(w * log z) by 9.1 and 9.2.
**Sign of a zero part of z^c for finite z**: that of the first-order term c z^(c-1) * (the zero part of z) where this is real or imaginary (c an integer, or x > 0), otherwise +. So (2 - 0i)^3 = 8 - 0i, as in Sage.
x stands for a finite number that is not 0, -x for a negative one.

| z | ~z | abs | sqrt | z^2 | z^3 | z^4 | z^-2 | z^-3 |
|---|---|---|---|---|---|---|---|---|
| 0, 0 | inf, nan | 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | inf, nan | inf, nan |
| 0, -0 | inf, nan | 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | inf, nan | inf, nan |
| 0, 2 | 0, -x | x | x, x | -x, 0 | -0, -x | x, -0 | -x, -0 | -0, x |
| 0, -2 | 0, x | x | x, -x | -x, -0 | -0, x | x, 0 | -x, 0 | -0, -x |
| 0, inf | 0, -0 | inf | inf, inf | -inf, 0 | -0, -inf | inf, -0 | -0, -0 | -0, 0 |
| 0, -inf | 0, 0 | inf | inf, -inf | -inf, -0 | -0, inf | inf, 0 | -0, 0 | -0, -0 |
| 0, nan | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| -0, 0 | -inf, nan | 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | inf, nan | inf, nan |
| -0, -0 | -inf, nan | 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | inf, nan | inf, nan |
| -0, 2 | -0, -x | x | x, x | -x, -0 | 0, -x | x, 0 | -x, 0 | 0, x |
| -0, -2 | -0, x | x | x, -x | -x, 0 | 0, x | x, -0 | -x, -0 | 0, -x |
| -0, inf | -0, -0 | inf | inf, inf | -inf, -0 | 0, -inf | inf, 0 | -0, 0 | 0, 0 |
| -0, -inf | -0, 0 | inf | inf, -inf | -inf, 0 | 0, inf | inf, -0 | -0, -0 | 0, -0 |
| -0, nan | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| 2, 0 | x, -0 | x | x, 0 | x, 0 | x, 0 | x, 0 | x, -0 | x, -0 |
| 2, -0 | x, 0 | x | x, 0 | x, -0 | x, -0 | x, -0 | x, 0 | x, 0 |
| 2, 2 | x, -x | x | x, x | 0, x | -x, x | -x, 0 | 0, -x | -x, -x |
| 2, -2 | x, x | x | x, -x | 0, -x | -x, -x | -x, 0 | 0, x | -x, x |
| 2, inf | 0, -0 | inf | inf, inf | -inf, inf | -inf, -inf | inf, -inf | -0, -0 | -0, 0 |
| 2, -inf | 0, 0 | inf | inf, -inf | -inf, -inf | -inf, inf | inf, inf | -0, 0 | -0, -0 |
| 2, nan | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| -2, 0 | -x, -0 | x | 0, x | x, -0 | -x, 0 | x, -0 | x, 0 | -x, -0 |
| -2, -0 | -x, 0 | x | 0, x | x, 0 | -x, -0 | x, 0 | x, -0 | -x, 0 |
| -2, 2 | -x, -x | x | x, x | 0, -x | x, x | -x, 0 | 0, x | x, -x |
| -2, -2 | -x, x | x | x, -x | 0, x | x, -x | -x, 0 | 0, -x | x, x |
| -2, inf | -0, -0 | inf | inf, inf | -inf, -inf | inf, -inf | inf, inf | -0, 0 | 0, 0 |
| -2, -inf | -0, 0 | inf | inf, -inf | -inf, inf | inf, inf | inf, -inf | -0, -0 | 0, -0 |
| -2, nan | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| inf, 0 | 0, -0 | inf | inf, 0 | inf, 0 | inf, 0 | inf, 0 | 0, -0 | 0, -0 |
| inf, -0 | 0, 0 | inf | inf, 0 | inf, -0 | inf, -0 | inf, -0 | 0, 0 | 0, 0 |
| inf, 2 | 0, -0 | inf | inf, 0 | inf, inf | inf, inf | inf, inf | 0, -0 | 0, -0 |
| inf, -2 | 0, 0 | inf | inf, -0 | inf, -inf | inf, -inf | inf, -inf | 0, 0 | 0, 0 |
| inf, inf | 0, -0 | inf | inf, inf | 0, inf | -inf, inf | -inf, 0 | 0, -0 | -0, -0 |
| inf, -inf | 0, 0 | inf | inf, -inf | 0, -inf | -inf, -inf | -inf, 0 | 0, 0 | -0, 0 |
| inf, nan | 0, -0 | inf | inf, nan | inf, nan | inf, nan | inf, nan | 0, 0 | 0, 0 |
| -inf, 0 | -0, -0 | inf | 0, inf | inf, -0 | -inf, 0 | inf, -0 | 0, 0 | -0, -0 |
| -inf, -0 | -0, 0 | inf | 0, inf | inf, 0 | -inf, -0 | inf, 0 | 0, -0 | -0, 0 |
| -inf, 2 | -0, -0 | inf | 0, inf | inf, -inf | -inf, inf | inf, -inf | 0, 0 | -0, -0 |
| -inf, -2 | -0, 0 | inf | 0, -inf | inf, inf | -inf, -inf | inf, inf | 0, -0 | -0, 0 |
| -inf, inf | -0, -0 | inf | inf, inf | 0, -inf | inf, inf | -inf, 0 | 0, 0 | 0, -0 |
| -inf, -inf | -0, 0 | inf | inf, -inf | 0, inf | inf, -inf | -inf, 0 | 0, -0 | 0, 0 |
| -inf, nan | -0, -0 | inf | nan, inf | inf, nan | inf, nan | inf, nan | 0, 0 | 0, 0 |
| nan, 0 | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| nan, -0 | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| nan, 2 | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| nan, -2 | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |
| nan, inf | 0, -0 | inf | inf, inf | inf, nan | inf, nan | inf, nan | 0, 0 | 0, 0 |
| nan, -inf | 0, 0 | inf | inf, -inf | inf, nan | inf, nan | inf, nan | 0, 0 | 0, 0 |
| nan, nan | nan, nan | nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan | nan, nan |

## 10. Cost, and where to ask whether to stop
| operation | cost | tick |
|---|---|---|
| + - | O(p) | none |
| * / norm abs sqrt | O(M(p)) | none: these functions take no tick |
| exp, sin ... csch | O(sqrt W) M(W); bit-burst O(M(W) log^2 W) | each pass; each 2^22 word products in series, squarings, doublings; before pi or log 2 is extended |
| inverse functions | one log + one atan (log.md) + 7 roots or divisions | each pass; inside log.md's kernels |
| powers | 8.2: O(bits n) M; 8.3: log + exp + sin/cos | each pass; each squaring above 2^16 bits |
| nth_root(all) | n sin/cos | each root |
| printing | O(M(p) log p) | once per level of the conversion |
tick(work) may raise; nothing but complete cache entries (pi, log 2) stays behind.

## 11. Sage's odd answers
Right values: mpmath, 9000 bits, own formulas. Sage's prints: Sage's output. Default p = 53.
| input | Sage prints | right |
|---|---|---|
| CC(100000,-3).arccos() | 0.000029999999990972246 + 12.206072646183845*I | 0.0000299999999925 + 12.206072645955174*I |
| CC(1e5,1).arcsin() | 1.5707863267948967 + 12.206072645162759*I | 1.5707863267948965 + 12.206072645555174*I |
| CC(1000,1/3).arcsin() | ... + 7.6009022650975826*I | ... + 7.6009022650976244*I |
| CC(1e10,1).arcsin(), CC(1e10,1/3).arccosh() | PariError: domain error in log: argument = 0 | the first: 1.5707963266948966 + 23.718998110500402*I |
| CC(1e-200,1).arctanh() | 5.4210108624275222e-20 + 0.785...*I | 5e-201 + 0.785...*I |
| CC(3/2,2^-200).arctan() | 0.98279372324732905 | the same + 1.9147739316495821e-61*I |
| CC(-3/2,-2^-200).arctan() | ... - 2.7105054312137611e-20*I | ... - 1.9147739316495821e-61*I |
| CC(0.5,1e-20).arcsin() | 0.52359877559829893 | the same + 1.1547005383792515e-20*I |
| CC(-3/2,-2^-200).arcsech() | -2.3005239830218631*I | 3.71e-61 + 2.300523983021863*I (wrong side of the cut) |
| tiny or big parts (2^(+-(2^62-10))): arcsin, arctan | PariError: overflow in expo() | finite |
| arctan(CC(0,1)), arctanh(CC(1)) | PariError: domain error in atanh | pole |
| CC(1,3.1e18).tan() | NaN*I | 1.0*I (real part underflows) |
| CC(1e19,1).tanh(), CC(1e19).tanh() | NaN | 1.0 |
| CC(1,3.1e18).sec() | NaN | 2.0661753120564729e-1346312893900080666 + 3.2178773914880041e-1346312893900080666*I |
| CC(1e19).exp(), .sinh() | +infinity + NaN*I | +infinity |
| CC(0)^(1/2), CC(0)^CC(2), 0^CC(1) | NaN + NaN*I | 0 |
| CC(-1)^(1/2) | 6.12323399573677e-17 + 1.00000000000000*I | 1.00000000000000*I |
| CC(-4)^(3/2) | -1.4695761589768234e-15 - 7.9999999999999982*I | -8*I |
| CC(-4)^CC(2) | 15.999999999999998 - 3.9188697572715295e-15*I | 16 |
| CC(1,2)^CC(2) | -3.0000000000000000 + 4.0000000000000018*I | -3 + 4*I |
| CC(1,2^-52)^(2^40) | 0.99999997019949671 + 0.00024414062257512487*I | 0.99999997019767776 + 0.0002441406225746808*I |
| CC(1,2)^(10^6) | 3.6305943738127431e349484 + 9.3713494445841975e349484*I | 3.6305943738155429e349484 + 9.3713494445902479e349484*I |
| CC(3,4)^RR(2^40) | 9.9792857009615086e768525647233 - 7.3770288517891541e768525647233*I | 9.9806722456538456e768525647233 - 7.3772834321330723e768525647233*I |
| CC(2,1)^RR(1e15) | -1.8588045332789404e349485002168009 - 1.94...*I | -1.6453237941272035e349485002168009 - 1.9163517476631165e349485002168009*I |
| CC(2)^(2^70) | NaN + NaN*I | +infinity |
| CC(27).nth_root(3, all=True)[1] | -1.4999999999999993 + 2.5980762113533160*I | -1.5 + 2.5980762113533159*I |
| CC(1).nth_root(4, all=True)[1] | 6.1232339957367660e-17 + 1.0*I | 1.0*I |
| CC(1,1).nth_root(1) | 1.0000000000000002 + 1.0*I | 1 + I |
| CC(1,1e-10).log() | 1.0000000000000000e-10*I | 5.0000000000000004e-21 + 1e-10*I |
| CC(0.6,0.8).log() | 0.92729521800161230*I | 2.2204460492503132e-17 + 0.927...*I |
| CC(1+2^-52,2^-26).log() | 2.2204460492503128e-16 + ... | 3.3306690738754688e-16 + ... |
| CC(125).log(5), CC(1000).log(10) | 3.0000000000000004, 2.9999999999999996 | 3, 3 |
| CC(1+2^-52,1)*CC(1-2^-53,1) | 2.0*I | 1.1102230246251563e-16 + 2.0*I |
| CC(1,1)/CC(1,1-2^-53) | 1.0 + 1.1102230246251565e-16*I | 1.0 + 5.5511151231257833e-17*I |
| CC(1+2^-52,1)/CC(1,1-2^-53) | 1.0000000000000002 | the same - 5.5511151231257821e-17*I |
| CC(1,2)/CC(3,4) | 0.44 + 0.079999999999999988*I | 0.44 + 0.08*I |
| big = 2^(2^62-10): CC(big,big)/CC(big,big) | 0 | 1 |
| tiny = 2^-(2^62-10): the same with tiny | +infinity + NaN*I | 1 |
| CC(big,big)*CC(big,big) | NaN + +infinity*I | +infinity*I |
| abs(CC(big,big)), abs(CC(tiny,tiny)) | +infinity, 0 | 1.6229354055411079e1388255822130839280, 1.2323349365424521e-1388255822130839280 |
| log(CC(big,big)) | +infinity + 0.785...*I | 3.1965771613006639e18 + 0.785...*I |
| CC(big,big).sqrt() | 1.17...e694127911065419640 + 4.8751757653199076e...*I | 4.8751757653199077e... : last digit only |
| 1/CC(0), CC(1,2)/CC(inf) | NaN + NaN*I | an infinity, 0 (G.5.1) |
| CC(sqrt(2)), CC(AA(2).sqrt()), CC(QuadraticField(2).gen()) | 1.4142135623730949 (short print 1.41421356237309) | 1.4142135623730951 |
| CC(-1,-0.0).sqrt() | 1.0*I, while log gives -pi*I and ^(1/2) gives -1.0*I | the three do not fit together; G: -1.0*I |
| CC.zeta(0) | UnboundLocalError | ValueError wanted |
| CC(2^(2^62), 1) | the process is aborted (integer 2^(2^62) itself) | an error |
Size of the ordinary errors: the direct functions stay within about 2 ulp (4.3 at p = 1000, sec); sqrt within 2; powers by a large n lose about log2 n bits; the inverse functions can lose everything in a small part.

## 12. Decisions
| | question | decided |
|---|---|---|
| D1 | side of the cuts of the inverse functions | **Kahan's counter-clockwise continuity**, not Annex G (7.5) |
| D2 | sqrt with imaginary part -0 | **-0 counts as +0**, principal value of DLMF 4.2, not Annex G (4.6). z^(1/2) and log keep -0 as the lower side |
| D3 | 0^w for Re w > 0; z^0 for a zero that is not an integer | 0 and 1 |
| D4 | infinities in inverse functions, poles arctan(i), arctanh(1), 1/0 | the values of 9.1, no exception |
| D5 | rational exponent: exact, or rounded to p bits first | exact: CC(27)^(1/3) = 3 |
| D6 | nth_root(n) for n not a positive integer | ValueError |
| D7 | bases for log | every number |
| D8 | limit for reducing a huge argument mod pi | exponent 2^24, then NotImplementedError; tick before the work |
| D9 | exponent range | that of Sage, 2^62 - 1 |
| D10 | RealField elements with another rounding mode in a mixed operation | result to nearest in ComplexField(p); for the caller |
| D11 | Python complex + ComplexField(p) gives Python complex | as Sage; for the caller |
| D12 | z^c for infinite z: the angle alone, or the limit | **the limit** where the other part is finite and not 0 (9.3), so z^2 = z*z there; (inf + 0i)^c by the angle alone |

### Differences from C99 Annex G, all of them
1. D1: on the cuts of the twelve inverse functions the sign of the zero part is not used.
2. D2: sqrt counts an imaginary part -0 as +0, for every real part. sqrt(-4-0i) = 2i (Annex G: -2i); sqrt(2-0i) = 1.41+0i (Annex G: -0i).
3. Where Annex G leaves a sign or a "may be NaN" open, one choice is made: + for zeros and infinities, but arccos(inf + NaN i) = NaN - inf i. No floating-point exceptions are raised.
4. cpow: Annex G allows cexp(w clog z); ours is that with exact angles for real w, and the limit where one part of z is finite and not 0 (9.3), z^0 = 1 for every z.
5. The exponent range is unbounded inside an operation, so the overflow branch of the G.5.1 example is not needed.

## 13. What was checked, and how
- **Proved here**: the exact decisions of section 4; the radii of 5.2, 5.3, 7.1-7.4, 8.2, 8.3; the ends of the loops 5.1, 7.6; the zero parts 8.4. The proofs of 5.1, 7.6 and 8.4 rest on Lindemann-Weierstrass, Gelfond-Schneider and Baker, cited from memory. In the code each number carries its error count, so the proof of a result is that count, not the table of radii.
- **Tests of the library**: exact operations against fractions; every function against mpmath at 9000 bits by other formulas; the true error of each kernel against its count; Sage's 7547 + 3116 printed parts: where Sage is nearest ours is the same bit for bit; Annex G's rows typed in from the standard; tick raising at every call; 49 planted faults.
- **tests_fix.py**: + - * / ~ norm abs, squares, cubes and roots at both ends of the range against exact fractions, p = 2, 3, 5, 24, 53, 100; all functions with the range made small (abs(e) <= 3, 5: every argument for p = 1, 2, 3; abs(e) <= 20..60: the neighbours of the arguments where a part crosses m/2, p = 5 ... 100) against their own values at 300 and 700 bits.
- **Not checked by a program**: the proofs themselves; the transcription of N1256; a Python that runs in JavaScript.
