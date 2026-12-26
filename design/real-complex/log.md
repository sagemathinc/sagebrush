# log and log_gamma, real and complex, every precision

How `lib/_sage_log.py` computes, and why its results are right. "Sage" is what Sage 10.10 printed; it is never a reason. [P] = proved here, [S] = cited.

Rewritten from public sources: the list in section 0.

**Scope:** `log(base=None)` and `log_gamma()` of `RR(...)` and `RealField(p)(...)`; `log(base=None)` of `CC(...)`. Correctly rounded values; `log(x, b)` with one rounding at the end; Sage's order of internal roundings is not imitated.
Outside the scope, kept but not to be extended: complex log_gamma (Appendix A), and the observations on RDF, CDF and ComplexField(p). The log of ComplexField(p) belongs to complexfield.md; sections 3.5-3.7 hold for every p and can be used there.

## 0. Sources
- DLMF (dlmf.nist.gov), version 1.2.9: 4.2.1-4.2.10, 4.6.1, 4.6.4, 4.19.1, 4.24.3, 5.4, 5.5.1, 5.5.3, 5.7.3, 5.9.10, 5.11.1, 5.11(ii), 19.8.5, 19.12.1, 24.9.8.
- [J] F. Johansson, "Arbitrary-precision computation of the gamma function", arXiv:2109.08392 (2021): section 1 (principal branch), 2.4.3 (logarithmic rising factorial), 2.5 (reflection), 2.6, 3 (Stirling), Theorems 3.1-3.4, Algorithm 4.
- [H] D. E. G. Hare, "Computing the Principal Branch of log-Gamma", J. Algorithms 25 (1997). NOT READ (no free copy reached); used only as quoted in [J].
- [B] R. P. Brent, "On the accuracy of asymptotic approximations to the log-Gamma and Riemann-Siegel theta functions" (2018), Theorem 1 and Corollary 1, as quoted in [J] Theorem 3.3. Not read directly.
- [MCA] Brent, Zimmermann, "Modern Computer Arithmetic", version 0.5.9: 4.3 (argument reduction), 4.4 (power series), 4.7.2 (Bernoulli and tangent numbers), 4.8.2 (AGM logarithm), 4.9.2 (bit-burst). Section numbers from the table of contents; the bounds used here are proved here.
- Kahan, "Branch Cuts for Complex Elementary Functions" (1987): signed zero convention. Not opened; the values on the two sides of the cut rest on DLMF 4.2.7, the use of -0 for the lower side on the observations.
- Hermite-Lindemann theorem (e^a transcendental for algebraic a != 0); Gelfond-Schneider theorem.
- Sage reference manual 10.10, rendered pages: real_mpfr, complex_mpfr, real_double, complex_double, functions/log. There is no rendered page for functions/gamma (404), so the function log_gamma is documented only by the method RealNumber.log_gamma.

## 1. Notation
p = precision of the field (p >= 1). A finite field number is an exact dyadic number. o(t) = t rounded once to the field, to nearest-even unless the real field has another mode, including the field's own overflow and underflow (for RDF/CDF: one rounding, also into subnormals). Breakpoint = a value where o jumps (p+1-bit midpoints; for directed modes the p-bit numbers). W = working precision, u = 2^-W.

**Enclosures.** Every kernel returns, for each real component separately, a midpoint and a radius; the radius rules (sum, product, quotient, square root, plus the truncation bounds below) are the proof of the result. A component is accepted when both ends of its interval round to the same field number and the interval lies on one side of 0. Otherwise W grows (section 6). The a priori estimates below fix only the first W and the cost, never the correctness.

## 2. log: definition and conventions
- Definition: log z = log|z| + i arg z with -pi < arg z <= pi (DLMF 4.2.5; Sage's page for ComplexNumber.log gives the same). The cut is (-inf, 0).
- Side of the cut: imaginary part +0 is the upper side, -0 the lower side (4.2.7, Kahan). Sage 10.10: Sage does this in CC, ComplexField(p) and CDF: log(-CC(2)) = 0.693... - 3.14159...*I, as negation makes the imaginary part -0.
- conj(log z) = log(conj z) everywhere, the cut included, because of the signed zero.

### 2.1 Types and special values
| input | result |
|---|---|
| real x > 0 | real field, same precision |
| real x < 0 | ComplexField(p) (CDF for RDF): log|x| + i pi. A real number has no lower side |
| real +0, -0 | -infinity, real field |
| real +inf | +infinity, real |
| real -inf | +infinity + i pi, complex |
| real NaN | NaN, real |
| complex z = 1 | 0, imaginary part keeps its signed zero |
| ComplexField: (+0, +-0) | -infinity, imaginary part +-0 |
| ComplexField: (-0, +-0) | -infinity +- i pi |
| CDF zero, any signs | -infinity, and the parent is RDF, not CDF |
| (+-inf, y), (x, +-inf), (+-inf, +-inf), no NaN | real part +infinity; imaginary part the limit of atan2: 0, pi, pi/2, pi/4, 3pi/4 with the sign of y |
| any NaN component | NaN + NaN*I |
CDF deviates from the last two rows: see D5, D6 in section 8; CDF is outside the scope.

### 2.2 log to a base
The function log(z, b) with b an element of another field is the logarithm of the two values themselves, rounded once to the coarser field: a number near 1 rounded into it first would lose its logarithm (z = 1 + 2^-60 against a base of 24 bits), or make the quotient infinite. The rest of this section is the method z.log(b), as in Sage.

log(z, b) = log z / log b (4.2.8). b is first converted to z's field, but for a double (RDF, CDF, Python's numbers) beside a field of less than 53 bits, which is taken as it is, and for the base 10 of a real z >= 0, which is taken exactly (it matters in fields of 1 and 2 bits; Sage 10.10: RealField(2)(1/2).log10() is -0.25) (Sage 10.10: R100(3).log(RR(2)) is right to 100 bits; RR(3).log(pi) uses pi rounded). No base, "e", or the constant e: natural logarithm. Special quotients seen in RR: b = 1 gives +infinity for x > 1 and NaN for x = 1; b = 0 gives -0; x = 0 gives -infinity for b > 1 and +infinity for 0 < b < 1; b = +infinity gives +0. A negative x or b gives the complex quotient. Which base types are refused: section 7, decision 4.

## 3. log: algorithm
### 3.1 Exact cases and termination [P]
1. Real: for dyadic x > 0, x != 1, log x is transcendental (Lindemann), so it is never a breakpoint; log 1 = +0.
2. Complex, real part: N = x^2 + y^2 is dyadic. If N != 1, log(N)/2 is transcendental. N = 1 with dyadic x, y holds only for (+-1, 0), (0, +-1): write x = a/2^k, y = b/2^k, a^2 + b^2 = 4^k; for k >= 1 both a, b are even (squares are 0 or 1 mod 4), so k can be lowered to 0. The real part is then +0.
3. Imaginary part: y = 0 or x = 0 gives 0, +-pi, +-pi/2. Otherwise tan(theta) is algebraic and non-zero, so theta is transcendental (Lindemann applied to 2 i theta).
Hence the loop of section 6 ends for every finite input: **correct rounding is guaranteed for log z in each component**.

### 3.2 Kernel L(S): log(1+S) for -1/2 <= S <= 1/2, S known with relative error d0
1. Halve k times: S <- S/(1 + sqrt(1+S)). This is sqrt(1+S) - 1 without cancellation, so log(1+S) = 2^k log(1+S_k) (directly).
2. t = S_k/(2+S_k); log(1+S_k) = 2(t + t^3/3 + t^5/5 + ...) (4.6.4). Tail after t^(2n-1)/(2n-1): at most |t|^(2n+1)/((2n+1)(1-t^2)).
3. Error [P]: G(S) = (1+S)^a - 1 with a = 2^-k is concave, G(0) = 0. The factor by which a relative error of S grows is Q = S G'(S)/G(S) > 0.
   For S > 0 concavity gives S G' <= G, so Q <= 1. For S < 0 put c = -log(1+S) > 0; then Q = (e^c - 1) a/(e^(ac) - 1), and a/(e^(ac) - 1) decreases in a with limit 1/c for a -> 0, so Q <= (e^c - 1)/c, which increases in c: on [-1/2, 0) Q <= 1/log 2 = 1.4427.
   Together Q <= 1.4427 on [-1/2, 1/2]. No precision is lost for small S. The code does not use this estimate but a radius in absolute units, 12k + 17 of them, derived in the comment of log1p_ball.
4. k = max(0, (3/8) sqrt(W) - m) for |S| about 2^-m (measured).
Large W (not in the code; tuning point above about 10^5 bits): bit-burst with binary splitting (MCA 4.9.2), or the AGM: with s > 16 and k' = 4/s, 19.8.5 and 19.12.1 give
  0 < pi/(2 M(1, 4/s)) - log s <= log s * (4/s^2)/(1 - 16/s^2).
  [P]: K = sum_m ((1/2)_m/m!)^2 k'^(2m) (ln(1/k') + d(m)), d decreasing from d(0) = 2 ln 2; the m = 0 term is ln(4/k') = log s, and for m >= 1 the square is <= 1/4 and the bracket is positive and <= log s; sum the geometric series.
  Scale x to s = x 2^m >= 2^(W/2+2), subtract m log 2; carry -log2|log x| + log2 m more bits.

### 3.3 Kernel A(t): atan t for 0 < t <= 1
Halve: t <- t/(1 + sqrt(1+t^2)) (half-angle formula, no cancellation, factor of relative error <= 1), then 4.24.3; alternating series, tail at most the first omitted term. Relative error at most (6k+16)u by the same count.

### 3.4 Real log x, x > 0
If 1/2 <= x <= 3/2: S = x-1 exactly (at most p bits), use L. Otherwise x = m 2^e, 3/4 <= m < 3/2, log x = e log 2 + L(m-1): here |L| <= 0.41. The code uses the direct route exactly for e = 0, i.e. 3/4 <= x < 3/2; then for e != 0 |log x| >= log(4/3) = 0.287, so at most 2 bits cancel. A large e costs nothing: the value grows with it. Negative x: log|x| and o(pi).

### 3.5 Complex log, real part
Let |x| >= |y| (swap), scale by a power of two.
- **Near |z| = 1** (1/2 <= x^2+y^2 <= 3/2): S = x^2+y^2-1 = A + y^2 with A = (|x|-1)(|x|+1) formed exactly.
  If A != 0 then |A| >= 1.5 * 2^-p, as |x| >= 1/2 is a multiple of 2^-p. When y^2 < |A| 2^-(W+2), y^2 goes into the radius; otherwise S has at most about 3p + W + O(1) bits, is formed exactly, and is non-zero by 3.1. So **there is no loss at all**: S is exact, then real part = L(S)/2. (Code: log_ball applied to the exact N, which takes N-1 exactly for 3/4 <= N < 3/2.) For A != 0 with y^2 of the size of A, S is a multiple of 2^-(3p+O(1)) and can be that small, which costs bits only in forming S.
  If A = 0 (|x| = 1): S = y^2, log(1+y^2)/2. If y^2 < 2^-(2p+8) the value is y^2/2 minus something positive and relatively smaller than 2^-(2p+8); y^2/2 has at most 2p bits, so it is either a breakpoint or at least 2^-(2p+4) (relative) away from one (margin for p = 1, 2 and for the finer spacing below a power of two). Hence round "y^2/2, just below" directly from the exact square. This avoids W of the size of the exponent (y = 2^-10^9 would ask for 2 10^9 bits).
- **Else** log N/2, N = x^2+y^2 scaled so that the larger component is in [1/2,1): |log N| >= 0.405, 2e log 2 + log N' loses at most 3 bits. A component smaller than 2^-(W/2+2) times the other goes into the radius.
### 3.6 Imaginary part
theta = A(|y|/|x|), or pi/2 - A(|x|/|y|), and pi - theta for x < 0; sign of y. The subtractions have results >= pi/4, so at most 1 bit is lost. For |y/x| = t tiny and x > 0, theta = t - (a relative t^2/3): [P] t = Y/X with p-bit Y, X differs from any (p+1)-bit M by nothing or relatively by >= 2^-(2p+1), so for t^2 < 2^-(2p+8) round "t, just towards 0" from the quotient and its remainder. (To nearest, t is never a midpoint: M odd with p+1 bits cannot divide a p-bit Y.)
### 3.7 log(z, b), one rounding at the end
Enclosures of log z and log b, the quotient (4.2.8) as an enclosure, then o once per component. b counts as the exact field number it was converted to.
**Real b > 0, b != 1** (z real or complex, z != 0). [P] that the loop ends:
- Real part c = log(N)/(2 log b), N = |z|^2 (for real x: c = log|x|/log b). If c is rational, c = n/m, then N^m = b^(2n); if c is algebraic and irrational, b^(2c) = N contradicts Gelfond-Schneider. So c is rational or transcendental.
- Breakpoints are dyadic, so only c = n/2^j matters. Test N^(2^j) = b^(2n) exactly for the one candidate that lies in the enclosure. If the odd parts of N and b are both 1, c is a ratio of exponents. If exactly one is 1, there is no equality. If neither is 1, both odd parts are powers of a common g >= 3; take j square roots of the odd part of b (coprime exponents), compare lengths, then the power. If the exponents of x and y are so far apart that N has more than about 40000 + 128p bits, N is not formed; the answer is then 'unknown' and the cap of section 6 applies. For real x, 2^j < p and the test handles at most about p^2 bits.
- Imaginary part theta/log b: theta = 0 gives 0. Otherwise it is transcendental: if c = theta/log b were algebraic, then b^(2ic) = e^(2 i theta) is algebraic with 2ic algebraic and not real, against Gelfond-Schneider.
So correct rounding is guaranteed (but for the case 'unknown' just named), and exact powers come out exact: log(RR(243), 3) = 5.
**Negative or complex b**: the complex quotient; correct rounding whenever the loop accepts, cap as in section 6, zeros as in 6.1. Components that are 0 because log|z|, arg z, log|b| or arg b is 0 are exact. If the enclosure of the imaginary part contains 0, the simplest fraction n/m in the enclosure of the real part is tried: z^m = b^n in Q(i) makes m log z - n log b a multiple of 2 pi i, and the enclosures show that it is smaller than 1; then the quotient is exactly n/m. [P]
**z = 0 or infinite, b negative or complex and finite**: only the infinite part of log z counts: (s inf) * conj(log b), a product 0 * inf being NaN. This is what Sage prints.
**b = 1, 0, infinity, NaN**: componentwise division of the two logs by the rules of IEEE 754; this reproduces every line of o18 where Sage gives an answer, apart from log(3/5 - 4/5 I), whose real part is 0 in Sage. b = -infinity: NaN + NaN*I.

### 3.8 Special fact used by complexfield.md
Everything in 3.5-3.7 holds for every p; CC is p = 53 with Sage's wide exponent range (Sage 10.10: 2^-10^9 is a number of CC).

## 4. log_gamma: definition and conventions
- Definition: the function analytic on C \ (-inf, 0], real for z > 0, with exp(log_gamma z) = Gamma(z) ([J] section 1; the Ln Gamma of 5.9.10, 5.11.1). Sage's manual: "principal branch of the log gamma", "not in general equal to log(gamma(self)) for negative input".
- Recurrence: log_gamma(z) = log_gamma(z+n) - sum_{k<n} log(z+k), principal logs, all z off the cut [P: 5.5.1, both sides analytic there, equal for z > 0].
- **The cut belongs to the upper side**: the value at x < 0 is the limit from Im z > 0. With n = -floor(x) shifts, each negative x+k contributes log|x+k| + i pi, so
    log_gamma(x) = log|Gamma(x)| + i pi floor(x), x < 0 not an integer. [P]
  Sage 10.10: Sage agrees (log_gamma(-2.1) has imaginary part -9.42477796076938 = -3 pi).
- Conjugate symmetry: log_gamma(conj z) = conj(log_gamma z) off the cut. It fails on the cut, as both sides return the upper value. Sage 10.10: Sage **ignores a negative zero here**: log_gamma(conjugate(CC(-2.5))) = -0.0562... - 9.42...*I, the same as without conjugate, unlike log. Below the axis (any y < 0) the sign is +.
- Difference to log(gamma(z)): log_gamma(z) = log(Gamma(z)) + 2 pi i k, k = ceil(Im log_gamma(z)/(2 pi) - 1/2) ([J] (18)). On the cut: k = floor(x)/2 for even floor(x), (floor(x)-1)/2 for odd floor(x) (then Gamma(x) < 0 and arg = pi). So log_gamma(x) = log(Gamma(x)) never holds for x < 0.
- Poles: 0, -1, -2, ... The real part tends to +infinity; the imaginary part has no limit.

### 4.1 Special values
| input | Sage prints | here |
|---|---|---|
| real x > 0 | real field | same |
| real x < 0, not integer | ComplexField(p) or CDF | same |
| real +0, -0 (RealField) | +infinity, real | same |
| RDF 0 | NaN + NaN*I in CDF | outside the scope |
| negative integer | NaN + NaN*I, complex field | same (section 7, decision 2) |
| complex 0 or negative integer | NaN + NaN*I | same (section 7, decision 2) |
| 1, 2 | 0 | exact 0 |
| RealField +inf | +infinity | same |
| RDF +inf | NaN | +infinity |
| -inf | NaN + NaN*I, complex | same |
| NaN | NaN; for RDF NaN + NaN*I in CDF | NaN, real field |
| complex, an infinite component | NaN + NaN*I (NaN + 0*I for (+inf, 0)) | same, except (+inf, +-0): +infinity |
| complex, a NaN component | mostly NaN + NaN*I; exceptions D8 | NaN + NaN*I |
Imaginary part 0 with x > 0 gives +0, also for -0.
Interface notes, only observed: RDF, CC and CDF elements have no method log_gamma; the function log_gamma works. RR(x).log_gamma() for x < 0 raises a TypeError in this Sage, the function works.

## 5. Real log_gamma: algorithm
x finite, not a pole, not 1 or 2.

### 5.1 x < 0, not an integer
f = x - round(x), exact and non-zero, |f| <= 1/2. By 5.5.3 with |sin(pi x)| = |sin(pi f)|:
    real part = log|Gamma(x)| = log(pi) - log|sin(pi f)| - log_gamma(1-x);  imaginary part = pi floor(x) (section 4).
sin(pi f) is relatively accurate near a pole because f is exact (sine by its power series, 4.19.1, after reduction). 1-x is formed exactly or with a radius. For |x| >= 2^p every field number is an integer, so a pole.

### 5.2 x > 0: shift (5.5.1)
F = the number of bits wanted after the point (5.4). beta: 0.375 for F < 200, 0.25 up to 4000, 0.4 above (measured; [J] 3.3 shows that beta > log(2)/(2 pi) = 0.1104 is needed). r = max(0, beta F + 1 - floor(x)), X = x + r >= beta F.
    log_gamma(x) = log_gamma(X) - log P,  P = x (x+1) ... (x+r-1) > 0.
All factors are positive: no branch question. Relative error of P at most 2r u to first order (one rounding for each sum and each product).

### 5.3 Stirling's series (5.11.1)
    log_gamma(X) = (X - 1/2) log X - X + log(2 pi)/2 + sum_{n=1}^{N-1} T_n + R_N,  T_n = B_{2n}/(2n(2n-1) X^(2n-1)),
    R_N has the sign of T_N and |R_N| <= |T_N| (DLMF 5.11(ii), real z > 0; [J] Theorem 3.1).
N = the first N with |T_N| <= 2^-F, F as in 5.4 (no terms at all for F <= 0). **It exists and is at most pi X** [P]: 24.9.8 gives |B_{2N}| <= 3.3 (2N)!/(2 pi)^(2N). Put rho = 2 pi X, N = floor(pi X), n = 2N-1, so rho-3 < n <= rho. With (n-1)! <= e n^(n-1/2) e^(-n):
    |T_N| <= 0.53 (n-1)!/rho^n <= 0.53 e^(1-n)/sqrt(n) <= 0.53 e^(4-rho)/sqrt(n) <= 29 e^(-rho).
For X >= 0.25 F, e^(-rho) <= 2^(-2.26 F), and 29 * 2^(-2.26 F) <= 2^-F for F >= 4. (The code bounds |T_N| through bit lengths, which may lose a bit or two; if it finds no N up to pi X + 1 it doubles beta.)
Bernoulli numbers: exact rationals or W-bit values with radius, cached (MCA 4.7.2). Horner in 1/X^2.

### 5.4 Precision needed
What counts is the loss, not the size of the terms. Let v be the real part (for x < 0 too), and choose sigma near log2|v|. The computation is done in units 2^-F with **F = w - sigma**, where w starts at p + 14; F may be negative. An error of a few units is then a relative error of about 2^-w times 2^(sigma - log2|v|).
- Main part: X(log X - 1) - log(X)/2 + log(2 pi)/2. log X is needed with absolute error 2^-F/X, i.e. with about F + log2 X bits after the point, which is w - sigma + log2 X = about w - log2 log X relative bits: independent of the size of X. X(log X - 1) loses nothing.
- **Huge x** (no shift): sigma = log2(x log x), F is very negative, the terms log(X)/2 and log(2 pi)/2 are below one unit or cost nothing, there is no Stirling sum. x = 2^(10^9) needs w = p + 14 bits like any other x.
- **Shifted x**: X <= beta F + 1 or so, terms are at most X log X and |log P|, so the loss is at most about log2(F log F) bits; it is met by working with that many bits more in log X and log P (they are asked for with absolute error below one unit), not by a larger w.
- **Tiny x** of either sign: v = -log|x| - gamma x + ...; sigma = log2|log|x||; x (or f = x) enters the logarithm as a factor, so its exponent costs nothing.
- **x < 0**: the same with 1 - x in place of x; |x| < 2^p, else x is a pole.
- **Near 1 and 2**: x = 1+t or 2+t, |t| = 2^-m >= 2^-p for a p-bit x, |v| about 2^-m: sigma = -m, so F = w + m.
- **Negative zeros of the real part** (|Gamma(x)| = 1; near -2.457024738, -3.143580888, ...): sigma = 0 although |v| is small; the loop sees the loss and adds it.
The Taylor series of A.5 near 1 and 2 is not in the code: m <= p, so the general route costs at most twice the bits.

## 6. Precision loop and promise
w starts at p + 18 (log), p + 24 (complex base), p + 14 (log_gamma), all relative to the size of the value (5.4), and an enclosure is made with a radius of a few units 2^(size - w). If a component is not accepted: w <- w + max(32, bits seen lost); after that w <- 2w. Only that component is repeated.
**Correct rounding guaranteed, no cap needed** (the loop provably ends):
- log x, x real; both components of log z for complex z, any p (3.1);
- log(z, b) for a real base b > 0, b != 1, both components (3.7, but for its case 'unknown');
- log_gamma at 1 and 2 (exact 0), the imaginary part pi floor(x) for x < 0, and at integers n >= 3 (log((n-1)!) is transcendental by Lindemann).
**Correct rounding whenever the loop accepts, otherwise a bound or a refusal:** log_gamma at all other x (no publication known to me excludes that log_gamma(x) is a breakpoint or 0 at some other dyadic x), log to a negative or complex base, and 'unknown' of 3.7.
Cap: w_max = w_start + 8p + 512 + min(D, 2^17), D from 6.1; D is computed only when the first three terms are used up. At the cap:
- if the radius R of the last enclosure is above 2^-(p+8) of its midpoint (in particular if it contains 0): **NotImplementedError**. A part is never taken for 0 because its enclosure contains 0.
- otherwise the rounded midpoint. **Promise: |result - value| <= (1/2 ulp of the result, 1 ulp in a directed mode) + R** [P: the midpoint is rounded once, and the value is within R of the midpoint], and R is below 2^-7 ulp.

### 6.1 Bits that cancel, and what is proved about 0
**When a part is returned as 0** (base negative or complex), it is proved: (a) every product in it has a factor that is exactly 0 (3.7); (b) z = b part by part, signs of zeros included: the quotient is 1, for exponents of any size; (c) z^m = b^n exactly and |m log z - n log b| < 1: the quotient is n/m (3.7). If log z/log b = n/m in lowest terms, then z^m = b^n, so (c) finds every rational quotient whose powers have at most 2^23 bits and whose parts are at most 2^17 bits apart; beyond that a real quotient ends in the refusal.
**What is not proved**: that the quotient is never real and irrational. log z log(conj b) = log(conj z) log b with dyadic z, b is a question of the kind of the four exponentials conjecture (cited from memory; nothing here rests on it). So a loop without a cap could not be shown to end, and at the cap an enclosure around 0 stays undecided.
**D** = 4g + 8 max(0, l - p); g = the largest distance of the exponents of re and im in z and in b (0 if it is above 2^17), l = the greatest length of a mantissa. Reason (an estimate; the enclosures decide): with t = 2^-g the quotient is a power series in t. When its real main part cancels in the imaginary part, the first terms can cancel, too: z = 4 + 4ti, b = 2 + ti differ from z = b^2 by t^2, and the imaginary part is about t^3. Terms up to t^4 are covered, and more if p is large enough to write z = b^k more exactly. For log_gamma g = 0: near a simple zero an argument of l bits comes about 2^-l near, so about l bits cancel.
**Work**: at most w_max bits, i.e. at most 2^17 more than without D. Example z = 2 + ti, b = 4 + 4ti, p = 53 (Sage at 2048 bits: 2.17235560798582e-543 for t = 2^-600): right for t = 2^-600, 2^-30000 and 2^-43000 (0.3 to 0.9 s); above g = 2^17 the loop does not try, and the refusal comes at once; between about 2^17/3 and 2^17 the answer depends on whether the cancelled part is of order t, t^2 or t^3.
**log_gamma had the same fault**: x < 0 with a mantissa much longer than p, next to a zero of log|Gamma(x)|, cancels more than 8p + 500 bits. x = -2.457... with 3000 bits, p = 53, gave a number without a right digit. With D it is right. For p-bit arguments nothing changes.
In real logs to a real base nothing changes: 3.7 decides them.

Rounding modes: a real result is rounded in the mode of its field; a complex result has both components rounded to nearest. Sage 10.10: so does Sage (500 random x for each of the four modes: log and log_gamma right in the mode, log(-x) to nearest in both components).

Cost (M(W) = one multiplication): log: O(sqrt(W)) M(W) with 3.2, O(log W) M(W) with the AGM. log_gamma: about beta W factors and at most about 0.14 W terms, O(W) M(W), or O(sqrt(W)) full and O(W) short products with rectangular splitting; the Bernoulli numbers about W^2 log W bit operations the first time and O(W^2) bits of cache. Sage's output, Sage, one run each: log 0.034 s at 100000 bits; real log_gamma 0.59 s at 10000 bits (first call). Our times: STATE.md.
Asking whether to stop: once per pass of the loop, and inside a pass after a fixed amount of work (say 2^22 word products) in: halvings and series terms, AGM steps, the product P, Bernoulli numbers, Horner. A stop leaves only complete cache entries.

## 7. Decisions
Values are correctly rounded and log(x,b) is rounded once, so Sage's last digits differ at times. How often the prints differ on random input: CC log(z) 4.3 percent, RR log(x,y) 2.1 percent (RealField(24) 1.1, RealField(100) 1.6).
Settled:
1. x.log_gamma() for x < 0 returns the manual's value, in ComplexField(p). (Sage 10.10's method raises a TypeError, D11.)
2. Poles as printed: +infinity (real) at +-0; NaN + NaN*I at -1, -2, ...
3. log_gamma(-infinity) as printed: NaN + NaN*I.
4. Bases: real b of either sign and every numerical complex b are accepted, giving the quotient 4.2.8.
5. b = 0, 1, infinity as printed.
6. The cap of section 6 with its bound; an enclosure that is still wide there, or contains 0, is refused with NotImplementedError.

## 8. Sage's odd answers
In scope: D1 (its CC lines), D3 (RR, RealField, CC), D7 (last line), D11. The others are outside the scope.
(Right values: mpmath at 4500 to 9000 bits.)
D1. Re log z near |z| = 1, all ComplexField precisions: absolute, not relative accuracy.
  - log(CC(3/5,4/5)): 0.927295218001612*I; right real part 2.22044604925031e-17.
  - log(CC(1, 2^-27)): 7.45...e-9*I; right real part 2.77555756156289e-17.
  - log(ComplexField(100)(3/5,4/5)): real part 0, right 3.15544362088405e-31.
  - log(ComplexField(1000)(1, 2^-999)): real part 0, right 1.74196196324344e-602.
  - log(ComplexField(2)(1, 1/2)) = 0.50*I; right 0.112 + 0.464*I, which rounds to 0.125 + 0.50*I.
D2. CDF: log(0.6+0.8*I) = 0.9272952180016123*I, right real part 2.22044604925031e-17; log(CDF(5/13,12/13)): 6.938893903907228e-17, right 5.55111512312578e-17.
D3. log(x,b) of exact powers: != k for RR(243).log(3), RR(125).log(5), RR(7^5).log(7), CC(1000).log(10); prints RDF(1000).log(10) = 2.9999999999999996, RDF(243).log(3) = 4.999999999999999, RDF(125).log(5) = 3.0000000000000004, CDF(8).log(2) = 2.9999999999999996. Right: the integers.
D4. RDF(8).log(-2) = NaN, while RR gives 0.139260970636224 - 0.631180872623791*I (right). CDF(0).log(1/2) = -infinity, while RR and CC give +infinity (right).
D5. log(CDF(NaN,0)), log(CDF(0,NaN)), log(CDF(NaN,NaN)) = -infinity; should be NaN + NaN*I.
D6. log(CDF(+-inf,+-inf)): real part NaN; should be +infinity.
D7. log_gamma of complex z near 1 and 2, all precisions:
  - log_gamma(CC(1,2^-26)): real part -1.82618860786351e-16, right -1.82624367500520e-16.
  - log_gamma(CC(1,2^-52)): real part -8.21346995545669e-33, right -4.05507553313366e-32.
  - log_gamma(CC(2,2^-300)): real part +8.03493883952464e-182, right -7.77119709689566e-182 (wrong sign).
  - ComplexField(100)(1,2^-99): real part -4.1467e-61, right -2.0473e-60. ComplexField(1000)(1,2^-999): -5.8038e-602, right -2.8654e-602.
  - RDF near 1 and 2: log_gamma(RDF(1+2^-52)) = -1.281696374467317e-16, right -1.28167624269600e-16; log_gamma(RDF(2+2^-51)) prints 1.8774993495659917e-16, right 1.87753961310862e-16. RealField(p) is right there.
  Near the negative zeros of the real part (5.4), also RR: log_gamma(RR(-2.4570247382208)): 7.29261486268062e-16, right 7.29255061267470e-16.
D8. log_gamma ignores a NaN imaginary part in CC: log_gamma(CC(1,NaN)) = 0, log_gamma(CC(-5/2,NaN)) = -0.0562... - 9.42...*I, log_gamma(CC(+inf,NaN)) = NaN + 0*I.
D9. **log_gamma very near a pole at high precision**: z = -3 +- 2^-(p-1)*I for p = 700, 1000, 1500 (p = 100, 200, 400 are right). p = 1000: 690.66227390969164781978073542 -+ 10.995543769985923960943808609*I; right 690.66227391015730910700241198 -+ 10.995574287564276334619251841*I (3.5 pi). Wrong from the 6th digit, although 1000 bits are printed. Confirmed by Sage itself at 4000 bits and by mpmath at two precisions.
D10. log_gamma(RDF(infinity)) = NaN and log_gamma(CC(infinity)) = NaN; RealField gives +infinity (right).
D11. RR(-2.5).log_gamma() raises TypeError "cannot create mpf from ..."; log_gamma(RR(-2.5)) works.
D12. log_gamma(RBF(-2.5)) = nan, while RIF and CBF give the value.

Where no fault was found: real log in every RealField tested and RDF; the imaginary part of log everywhere; log_gamma at 2000 random points (p = 24, 53, 100, RDF/CDF) is correctly rounded in both components.

## Appendix A. Complex log_gamma (outside the scope, kept as it was)
z = x + iy, finite, not a pole, and not 1 or 2. For y < 0 compute conj(z) and conjugate. y = 0 with x < 0 counts as the upper side. So y >= 0.

### A.1 x < 0: reflection with the right multiple of 2 pi i
    log_gamma(z) = log(2 pi) + i pi (z - 1/2) - log(1 - e^(2 pi i z)) - log_gamma(1 - z),   Im z > 0 or the upper side,
principal log on the right. [P]: sin(pi z) = (i/2) e^(-i pi z) (1 - e^(2 pi i z)). With 5.5.3 the exponentials of both sides agree. For Im z > 0, |e^(2 pi i z)| < 1, so 1 - e^(...) has positive real part and its principal log is analytic; 1 - z is off the cut. So the sides differ by a constant in 2 pi i Z on the upper half plane. At z -> 1/2 both are log(pi)/2: the right side is log(2 pi) - log 2 - log(pi)/2. The upper limit y -> 0+ gives the value on the cut. No floor and no counting is needed.
(Equivalent to [J] (11)-(13), whose sign cases it replaces.)
Evaluation without cancellation: f = x - round(x), exact, |f| <= 1/2; a = -2 pi y, E = expm1(a) in (-1, 0]:
    1 - e^(2 pi i z) = [ -E cos(2 pi f) + 2 sin^2(pi f) ] - i (E+1) sin(2 pi f).
If |f| <= 1/4 both terms of the real part are >= 0; if |f| > 1/4 the real part is >= 1 (cos(2 pi f) <= 0 and 0 <= -E < 1 give at least cos(2 pi f) + 2 sin^2(pi f) = 1). So it is relatively accurate arbitrarily near a pole. 1 - z is exact in x and y as real numbers; round 1-x to W bits plus the radius, or keep it exact.
Real x < 0: real part log(pi) - log|sin(pi f)| - log_gamma(1-x), imaginary part pi floor(x).

### A.2 x >= 0: shift
beta = 0.2 (tuning; any beta > log(2)/(2 pi) = 0.1104 works, [J] 3.3). If |z| >= beta W: r = 0. Else r = ceil(beta W - x). z' = z + r = X + iy, so |z'| >= beta W and Re z' >= 0.
    log_gamma(z) = log_gamma(z') - log z - [ log P + 2 pi i m ],  P = prod_{k=1}^{r-1} (z+k).
z is kept apart so that tiny z needs nothing special: log z is accurate per component by section 3.
The integer m: every arg(z+k) is in [0, pi/2]; let T = sum_{k=1}^{r-1} arg(z+k). Then m = (T - arg P)/(2 pi). Compute T in doubles: with r <= 2^20 its error is below r^2 2^-52 + r 2^-50 < 2^-11, so m = round(...) is certain. For larger r use more bits for T. (Hare's sign count, [J] Algorithm 3, is the alternative.)

### A.3 Stirling's series with remainder
    log_gamma(z') = (z' - 1/2) log z' - z' + log(2 pi)/2 + sum_{n=1}^{N-1} T_n(z') + R_N(z'),  T_n(w) = B_{2n} / (2n(2n-1) w^(2n-1))   (5.11.1).
Remainder, in the sector |arg z'| <= pi/2 where it is used:
- real z' > 0: |R_N| <= |T_N|, same sign (DLMF 5.11(ii); [J] Thm 3.1);
- complex: |R_N| <= |T_N(|z'|)| * min( sec^(2N)(arg(z')/2), 1 + sqrt(pi N) )  (first: DLMF 5.11(ii), [J] Thm 3.2; second: [B], [J] Thm 3.3, Re z' >= 0). sec^2(arg/2) = 2|z'|/(|z'|+X), no trigonometry.
- imaginary part for small y [P]: R_N is analytic and real on the axis, so |Im R_N(X+iy)| <= y max|R_N'| <= y (1 + sqrt(pi(N+1/2))) |B_{2N}|/(2N X^(2N)) (Thm 3.3 with m = 1). Use the smaller of the two bounds.
Choice of N: the first N whose bound is below 2^-W. **It exists and is <= pi|z'|** [P]: by 24.9.8, |B_{2N}| <= 3.3 (2N)!/(2 pi)^(2N). Put rho = 2 pi|z'|, n = 2N-1, N = floor(pi|z'|), so rho-3 < n <= rho. With (n-1)! <= e n^(n-1/2) e^(-n), |T_N| <= 0.53 e^(1-n)/sqrt(n) and the bound is at most C e^(-rho) with C < 60; for |z'| >= 0.2 W, e^(-rho) <= 2^(-1.81 W), below 2^-W as soon as W >= 8. (Numerically C < 22: tools/kernels.py, 0 violations for |z'| up to 133.)
Sum by Horner in 1/z'^2 (rectangular splitting for large W).

### A.4 Relative accuracy of each component
With one radius per component all steps keep the imaginary error proportional to y when y is tiny: in (a+ib)(c+id) the imaginary part ad+bc has only terms with a factor b or d, and log, 1/z, sums and the remainder (A.3) do the same. Formally, the norm |a| + |b|/tau with tau = min(1,y) is submultiplicative as tau <= 1 [P: |bd| <= |bd|/tau^2]. So log_gamma(5/2 + 2^-3000 i) needs no 3000 extra bits. Tested: tools/proto.py, 425 points (without the Taylor route of A.5), both components relatively accurate to 2^-102 for p = 53 and 2^-347 for p = 300.
Loss that remains, in bits: log2 of M = |z'|(1+log|z'|) + sum|log(z+k)| for the leading terms, at most 3 log2 r for the product, and the true cancellation of the result (A.5, A.6).
First W = p + ceil(log2 M) + 3 ceil(log2(r+2)) + 20.

### A.5 Near 1 and 2 (simple zeros)
u = z-1 or z-2, |u| = 2^-m. A component is about 2^-m, and the real part about 2^-2m when Re u = 0.
- If m < max(8, W/64): A.2-A.3 with W raised by 2m.
- Else Taylor (from 5.7.3, and 4.6.1 for the first line):
    log_gamma(1+u) = -gamma u + sum_{k>=2} (-1)^k zeta(k) u^k/k, |u| < 1;
    log_gamma(2+u) = (1-gamma) u + sum_{k>=2} (-1)^k (zeta(k)-1) u^k/k, |u| < 2.
  Tails after k = K: with 0 < zeta(k)-1 <= 3 2^-k (k >= 2; first term plus integral), at most 3|u/2|^(K+1)/((K+1)(1-|u|/2)) for the second; at most 2|u|^(K+1)/((K+1)(1-|u|)) for the first. For relative accuracy per component take out the factor Im u: |Im u^k| <= k |u|^(k-1)|Im u|.
  At most about 64+2 terms, so few zeta values; gamma and zeta(k) are cached constants with radii.
  The real part -gamma a + zeta(2)(a^2-b^2)/2 + ... (u = a+ib) can cancel further when a is near zeta(2) b^2/(-2 gamma): left to the loop.

### A.6 Other zeros
Re log_gamma vanishes on |Gamma(z)| = 1, for example near x = -2.457024738, -3.143580888. Im vanishes on curves too. The loop meets these with W + (lost bits), typically at most about p more.

### A.7 Large and small
- |z| >= beta W: no shift, N small (N = 1 once |z| > 2^W). z(log z - 1) has no cancellation for real z.
- Large |x|, x < 0: f = x - round(x) must be taken from the exact x. For |x| >= 2^p, x is an integer: a pole if y = 0.
- Large y, x < 0: e^(2 pi i z) is below 2^-W once y > W log(2)/(2 pi); put it into the radius.
- Overflow of the field: the rounding o decides (RDF: log_gamma(1e306) = +infinity; the same in Sage).
- Tiny z: A.2, value about -log z - gamma z.

