# CC and RR past the range of doubles, and powers in CDF

How `lib/_sage_cc53.py` computes, and why its results are right. "Sage" is what Sage 10.10 printed; it is never a reason. [P] = proved here, [S] = cited.

## 1. Numbers and notation
- **W** (wide): 53-bit significand, round to nearest with ties to even, exponents as Sage prints them (section 7), no subnormals, signed zeros, +-inf, NaN. An element of RR is one W, of CC two.
- **D** (double): IEEE 754 binary64. u = 2^-53, uu = u^2 = 2^-106. MAX = 2^1024 - 2^971. Below 2^-1022 it has fewer bits.
- RN(v): v rounded to W. "Part": the real or imaginary part of a result.
- **Promise for every operation here: each part is RN(exact part)**: one rounding, no overflow or underflow in between, small parts as accurate as large ones. Exceptions: the ends of W (section 7) and refused inputs (section 6).
- The fast way computes in D and returns only if a test proves D's answer equals RN(exact part). Otherwise the wide way (section 5) is used. A test may fail without need; it may never pass wrongly.

## 2. Single operations: x+y, x-y, x*y, x/y, sqrt(x) in RR; the parts of z+w, z-w; z*r with r real; z/r with r real
**Lemma 1.** x, y doubles, r = D(x op y).
 (a) + and -: if r is finite, r = RN(x op y).
 (b) * and /: if 2^-1022 < |r| <= MAX, r = RN(x op y). If a factor (or the numerator, divisor nonzero) is zero, r is the exact signed zero.
 (c) sqrt of a finite x >= 0: always r = RN(sqrt x).
Proof. In D and in W the numbers with 2^-1022 <= |v| <= MAX are the same, and both round to the nearest with the same tie rule (IEEE 754-2019, 4.3.1). D overflows exactly from 2^1024 - 2^970 on (4.3.1), so a finite r was not cut off. (a) If |x op y| < 2^-1022 the sum is a multiple of 2^-1074 below 2^53 units, so it is a double and exact (Hauser, "Handling floating-point exceptions in numeric programs", ACM TOPLAS 18, 1996; the one-line proof is given here). (b) If the exact value v is below 2^-1022, D rounds it to at most 2^-1022, so |r| > 2^-1022 excludes that case. (c) sqrt maps [2^-1074, MAX] into [2^-537, 2^512].
**The sign `<` is needed.** 2^-1022 * (1 - 2^-53): D gives 2^-1022, W gives 2^-1022 - 2^-1075.
Tests: `(r-r)+(i-i)==0` for z+-w (3 additions, 1 comparison for both parts); `2^-1022 < |r| && |r| <= MAX` for * and / (1 abs, 2 comparisons); none for sqrt. After a failed test look for a zero factor.
Double rounding: D from W is a second rounding only when the result is subnormal in D; (b) excludes it here, section 8 treats it for CDF.

## 3. Tools for two and more roundings
Double words (h,l) with h = RN(h+l). 2Sum (6 operations), Fast2Sum (3), and the product with its exact error: p = a*b, e = fma(a,b,-p); without an fma Dekker's and Veltkamp's splitting, 17 operations in place of 2. Source: Muller et al., "Handbook of Floating-Point Arithmetic", 2nd ed. 2018, chapter 4 (error-free transforms) and the double-word chapter; published bounds for the same building blocks: Joldes, Muller, Popescu, ACM TOMS 44(2), 2017, with corrections by Muller and Rideau, ACM TOMS 48(1), 2022. The constants below are proved here, coarser than theirs.

**Range test R(h):** 2^-900 <= |h| <= 2^1000 (1 abs, 2 comparisons).
**Rounding test T(h,l,E):** `h+(l+E)==h && h+(l-E)==h` (4 additions, 2 comparisons; E costs a multiplication).
**Lemma 2.** If |v-(h+l)| <= E' and E >= E'(1+2u) + 2uu|h|, and T(h,l,E) holds, then h = RN(v).
Proof. |l| <= u|h|, so the computed l+E is at least l+E-u(u|h|+E) >= l+E'. Hence v <= h + D(l+E), and rounding is monotone: RN(v) <= RN(h+D(l+E)) = h. Below likewise. Rounding to a power of two, where the lower gap is half as wide, needs no extra care because the machine's own addition decides. This is Ziv's test: Ziv, "Fast evaluation of elementary mathematical functions with correctly rounded last bit", ACM TOMS 17, 1991; Handbook, chapter on elementary functions.
**Lemma 3 (lost low parts).** A product error computed by fma, or the partial products of the splitting, are wrong by at most 2^-1070 altogether when underflow occurs. Where R holds for the quantity that the error is measured against, uu times it is at least 2^-1007; the slack in the constants E below (at least a factor 1.2) covers it. An overflow anywhere gives inf or NaN, and then every comparison with it fails.

Error bounds (first order in u; the slack covers the rest):
| step | bound | why |
|---|---|---|
| ac +- bd as a double word | 3 uu P, P = |ac|+|bd| | RN(e+f): uuP; t+g with |t|,|g| <= uP: 2uuP. The final Fast2Sum is exact also after cancellation: then t = 0, and s is a multiple of the unit of the smaller product |
| c^2+d^2 | 3 uu | same, no cancellation |
| dw * dw | 7 uu | dropped l*l': 1; h*l': 1; fma: 2; sum: 3 |
| dw + dw (accurate) | 4 uu (|x|+|y|) | two roundings of terms of size u |
| dw / dw | 13 uu | remainder x-q*y exact in the high part, its low part 6; division 3; y for y+y' in the correction 3; 1 spare |
| sqrt(dw) | 4.3 uu | remainder 1.5; division 1.5; Taylor's next term 1.13 |

## 4. Each operation in CC
z = a+bi, w = c+di. "Ordinary cost" counts all operations of the fast way with an fma; the naive formula's count is in brackets. The *test* alone is 10 operations a part: R 3, T with its bound 7.

| operation | exact part, source | computed as | R on | E in T | cost |
|---|---|---|---|---|---|
| z*w | ac-bd, ad+bc, DLMF 1.9.15 | double word | each part | 8uu(|ac|+|bd|) | 60 (6) |
| norm z | a^2+b^2 | double word | result | 8uu h | 24 (3) |
| abs z | sqrt(a^2+b^2), DLMF 1.9.7 | sqrt(dw) | a^2+b^2 | 10uu h | 33 (4) |
| ~z | a/n, -b/n; n = a^2+b^2 | dw/dw | n, a, b, each part | 32uu h | 72 (6) |
| z/w | (ac+bd)/n, (bc-ad)/n; n = c^2+d^2, DLMF 1.9.16 | dw/dw | n, numerators, parts | 32uu P/n | 110 (11) |
| z^2 | (a-b)(a+b), 2ab | product of two exact 2Sums; 2ab is Lemma 1(b), then doubled | first part | 12uu h | 46 |
| sqrt z | t = sqrt((|z|+|a|)/2), o = |b|/(2t); (t,+-o) for a >= 0, (o,+-t) for a < 0 | double words | n, b, o | 16uu t, 40uu o | 84 |
| z^n, n > 0 | binary powering | double words | |a|+|b|, |re|+|im|, parts | 16 n uu (|re|+|im|) | n=3: 176, n=7: 320 |
| z^-n | conj(p)/|p|^2, p = z^n | double words | also |p|^2 | (48n+64) uu (|re|+|im|) | n=1: use ~z |
| exp z | e^a cos b, e^a sin b (e^(a+ib) = e^a e^(ib), DLMF 1.9.10) | product of real kernels | |a| <= 620, parts | 2^-66 h | 44 + 3 kernels |
| sin, cos | DLMF 4.21.37, 4.21.38 | same | |b| <= 620, parts | 2^-66 h | 44 + 4 kernels |
| sinh, cosh | DLMF 4.35.34, 4.35.35 | same | |a| <= 620, parts | 2^-66 h | 44 + 4 kernels |
| tan | (sin a cos a + i sinh b cosh b)/(cos^2 a + sinh^2 b): 4.21.39 with 4.21.42 | quotient | |b| <= 300, all three, parts | 2^-65 h | 106 + 4 kernels |
| cot | (sin a cos a - i sinh b cosh b)/(sin^2 a + sinh^2 b): 4.21.40 with 4.21.41 | quotient | same | 2^-65 h | same |
| sec, csc | conj(cos z)/|cos z|^2, conj(sin z)/|sin z|^2: 4.21.42, 4.21.41 | quotient | same | 2^-65 h | same |
| tanh, coth, sech, csch | from tan, cot, sec, csc at iz (DLMF 4.28.10 to 4.28.13) | same | |a| <= 300 | 2^-65 h | same |
| arg z | atan2(b,a) | real kernel | result | 2^-67 h | T + 1 kernel |

Proof notes.
- **Zero parts.** h = 0 is accepted only if each product has a zero factor, or if both products and both errors are equal and P >= 2^-900 (then the exact value is 0). Otherwise a zero may be an underflow: go wide. Without this rule cos(1e-205 + 1e-185 i) lost its imaginary part (found by the test).
- **z/w, ~z:** numerators are range-tested too: with b = 5e-322 the remainder in the division is lost although n and the quotient are in range (found by the test). Numerator error 3uuP/n, quotient (13+3)uu, Lemma 2 needs 1 more: 20 <= 32.
- **sqrt z:** |z| 5.7uu, plus |a|: 7.7uu, half of it 3.9, own error 4.3: 8.2 <= 16; o: 8.2+13 <= 40. There is no cancellation, as only |a| is added. n in range means that an underflowing square is below 2^-122 of n.
- **z^n:** one complex product has normwise error 15.6uu |z||w| (7+4 for each part, times sqrt 2). Relative errors add up: z^n has at most 15.6(n-1)uu, z^-n three times that plus 23. |n| <= 2^20 keeps second order terms negligible. |z^k| lies between |z| and |z|^n, so testing the two ends covers the steps.
- **z^2:** both 2Sums are exact, so the real part has no cancellation: error 7uu.
- **z^n, exact cases:** a, b integers and (|a|+|b|)^n <= 2^53: every step is an exact integer in D. b = 0 or a = 0: the power of one real number. |a| = |b|: (1+-i)^n a^n, and (1+i)^n is a power of 2 times 1, 1+i, i or so on; otherwise a zero part always goes wide.
- **Real kernels** exp, sin, cos, sinh, cosh, atan2 give a double word with relative error <= 2^-68, for sinh and sin also near 0 and sin, cos also near their zeros. The nearest double to a multiple of pi/2 fixes the working precision of the reduction (Payne and Hanek 1983; Muller, "Elementary Functions", 3rd ed. 2016, chapter on range reduction). **OPEN:** who writes them; none was tested, the tests put a deliberate error of 2^-68 on exact values.
- **RR's own functions** use the same kernel with T(h,l,2^-67 h) and R.
- Overflow and underflow of a denominator are avoided in another way by Smith, "Algorithm 116: Complex division", CACM 5, 1962, and Baudin and Smith, "A robust complex division in Scilab", arXiv 1210.4539, 2012. They return a result with an error bound, not the rounded value, so they are not used; the same holds for Hull, Fairgrieve and Tang, "Implementing complex elementary functions using exception handling", ACM TOMS 20, 1994 (abstract only seen). Brent, Percival and Zimmermann, Math. Comp. 76, 2007: normwise sqrt(5) u for the plain product, which allows a wrong small part; hence the double words here.

## 5. The wide way, and what it needs from complexfield.md (p = 53)
1. + - * / sqrt, fma-free, on numbers of any precision with exponents of at least 64 bits, correctly rounded; exact products and sums; the ternary answer "rounded up, down, exact".
2. RN of an *exact* value once, at p = 53 and at any smaller p (section 8).
3. The table of section 4 with rising precision until T holds (Ziv). It ends:
   - + - * norm z^n: exact integers times 2^k. Quotients: exact rational, compare the remainder. abs and sqrt: a tie or an exact root is found by squaring.
   - exp, sin, cos, sinh, cosh, tan, cot, sec, csc and the hyperbolic ones, with z not zero and binary rational: by Lindemann and Weierstrass (exponentials of different algebraic numbers are linearly independent over the algebraic numbers) a part is transcendental unless it is trivially exact: a = 0 or b = 0 makes one part zero, z = 0 all. So no tie can occur.
4. Shortcuts where rising precision would need as many bits as the exponent is large: e^x and cos x next to 1, sin x, tan x, sinh x next to x, and 1 + tiny in tan for large |b|. Rule: value = v(1+d) with 0 < |d| < 2^-60 and known sign, and v in W: the result is v. If v is an exact number not in W, T with E = 2^-60|v| decides; only when v is itself a tie does the sign of d decide; else more digits of d are needed.
5. Real kernels exp, sin, cos, sinh, cosh, atan2 with a relative error bound at any precision, also for huge and tiny arguments.
6. An error or a refusal for an argument whose reduction needs more bits than a set limit (section 6).
7. Conversions to and from D, float, integer, rational, decimal text (section 8).

## 6. Domain, special values
**CC and ComplexField(53) give the same values. The one table is section 9 of complexfield.md (C99 Annex G where it speaks), with its section 8.6 for a zero base. Where a line below says otherwise, that table counts, and the line only records what Sage prints.** So for infinities, zeros and NaN:
- nonzero/0 is an infinity, 1/0 = ~0 = inf + NaN*I (Sage: NaN + NaN*I); finite/infinity is a zero, (1+i)/(inf+0i) = 0 (Sage: NaN + NaN*I); 0/0 and 0*infinity stay NaN + NaN*I; infinity*nonzero and infinity/finite are infinities also where both textbook parts are NaN.
- abs of a number with an infinite part is inf, the other part NaN too (Sage: NaN).
- exp(inf+0i) = inf + 0i (Sage: inf + NaN*I); the other functions by the rows of 9.1.
- 0^w for w not an integer: Re w > 0: 0; Re w < 0: inf + NaN*I; Re w = 0: NaN + NaN*I. z^0 = 1 for every z when the exponent is exactly 0 (of any type).
- sqrt(-4-0i) = +2i, -0 taken as 0 (DLMF 4.2); (-4-0i)^(1/2) = -2i, through log with Kahan's rule. Both are intended, and listed as differences from each other in the documentation.
- Finite operands never give NaN.
- Limit for huge arguments of exp, sin, cos: complexfield.md's (exponent above 2^24 refused), with the same error; ticks below it.
- `==`, order, hash, printing and strings are not part of this package.

- **Zeros, infinities, NaN in + - * / ~ norm z^2 (what Sage prints; for ours see above):** the textbook way is to evaluate the formula of section 4 with the rules of IEEE 754-2019, 6.1 to 6.3 and 7.2, 7.3, a quotient as (ac+bd)/n. Checked against Sage's printed answers for 0, -0, 1, -2, 1e400, -1e-400, +-inf, NaN: 6804 of 6804 agree in class and sign, with z*r and z/r taking r as r+0i. So 1/0, z/0, ~0 and 0^-1 give NaN + NaN*I, and (1+i)/(inf+0i) is NaN + NaN*I.
- z*r is therefore not the product part by part when signs of zeros, inf or NaN matter: 154 of 324 special cases differ.
- z^0 = 1 for every z, NaN and inf included. 0^n = 0 for n > 0.
- Sign of a zero part of z^n on an axis: the sign of the first term n z0^(n-1) (z - z0) (64 of 64 agree). A zero from cancellation is +0.
- exp, sin, cos, sinh, cosh with inf: the products of section 4 under the same rules, e.g. exp(-inf+i) = 0, exp(inf+0i) = inf + NaN*I, exp(x+i inf) = NaN + NaN*I.
- **sqrt**: cut (-inf,0), values on the cut are those from above, Im = +sqrt|a|, *also for b = -0*. Sage prints that; Kahan 1987 and C99 Annex G take -0 as the lower side. `all=True` gives [r,-r], and [0] for 0.
- **arg**: atan2; here Sage does tell -0 from 0: arg(-2-0i) = -pi.
- abs(inf + NaN i): Sage prints NaN, IEEE 754 hypot gives inf.
- **Refusal (decided above):** sin, cos, exp of an imaginary part x with exponent above a limit; the reduction needs about that many bits of pi. Sage answers at 1e400; larger ones were not tried.

## 7. Where Sage's range ends (`01range`, `09misc`)
- Largest number: (2^53-1) 2^4611686018427387850 = (1-2^-53) 2^(2^62-1), printed 5.87565378911159e1388255822130839282. RR(2)^(2^62-1) prints +infinity.
- Smallest: m = 2^(-2^62), printed 8.50969131174084e-1388255822130839284. No subnormals: ulp of 0 is m.
- Below m: 3m/4 and 0.5000001 m give m, m/2 gives 0 with the sign of the value. So: round to {0, m} by nearest, the tie to 0.
- The manual gives exponents -2^62+1 to 2^62-1 for the form s m 2^(e-p) on 64-bit systems (RealField page); it agrees with the prints.
- exp(1e18) and exp(3e18) are finite, exp(4e18) = +infinity, exp(-4e18) = 0.
- Ours: the same ends, but only for the *result*. Sage's own CC loses the range from about its square root on (section 9).

## 8. Conversion, comparison, printing, CDF
- **W to float, RDF, CDF parts:** one rounding to D, ties to even, down into the subnormals; 1e400 -> inf, -1e-400 -> -0.0; from 2^1024 - 2^970 on inf. All as Sage prints. D to W is exact, 5e-324 included.
- **Mixed types:** the left operand decides between RDF and RR: `RR+RDF` is RR, `RDF(1)+RR(1e400)` is RDF +infinity; `CC*CDF` is CC, `CDF*CC` is CDF, `CC*RDF` and `RDF*CC` are CC. With float and complex the result is RR or CC on both sides. RR with CDF is CDF.
- **Comparison** follows the same rule: `RDF(inf)==RR(1e400)` is True, `RR(1e400)==RDF(inf)` is False. In RR: exact comparison, 0 == -0, NaN unequal to everything. In CC `<` orders by real, then imaginary part. CC(NaN,1)==CC(NaN,1) is True in Sage, RR(NaN)==RR(NaN) False.
- **Printing RR:** the exact value rounded to 15 significant decimal digits, ties to even; fixed point if the decimal exponent is -5..5, else d.dd...e[-]k without a plus sign and without leading zeros. 414 of 414 prints follow, 63 exact decimal ties among them. Zero 0.000000000000000 with its sign; +infinity, -infinity, NaN. `.str()` prints 17 digits: 9.9999999999999997e399.
- **Printing CC:** the real part is left out when it is zero, the imaginary part when it is zero, both signs of zero alike: CC(-0,1) prints 1.00000000000000*I. If the imaginary part is negative " - " and its absolute value. Infinities: `1.00000000000000 + +infinity*I`, `1.00000000000000 - +infinity*I`. CC(-0,-0) prints -0.000000000000000.
- **Powers in CDF:** the value of section 4, rounded once to D; above the range inf, below it a subnormal or zero. Fast way unchanged (its R excludes subnormals). Wide way: **do not round to 53 bits first.** For |v| < 2^-1022 round to the bits that D has there (p = 1074 + floor(log2|v|) + 1; p <= 0: compare with 2^-1075), or keep a round-to-odd value with 55 bits or more (Boldo and Melquiond, "Emulation of FMA and correctly rounded sums: proved algorithms using rounding to odd", IEEE Trans. Computers 57, 2008). Example: z = 0x1.15f6b8ef92d28p-539 + 0x1.d78b21e0b92e1p-538 i: Im z^2 is 5e-324; by way of 53 bits 0. (Random inputs show this in 0 of 200000 parts; only a made case does.)
- Powers with an exponent that is not an integer, z^w = exp(w log z): computed by `_sage_complex.py` (complexfield.md 8). Branch: principal log.

## 9. Sage's odd answers (input; Sage; right value)
Counted in parts, worst case as measured; arithmetic checked in exact fractions, functions with mpmath at two agreeing precisions.
Correct in all cases tried: CC + - , z*r (r real), arg; RR exp sin cos tan sinh cosh tanh coth sech csch arctan arcsinh exp2 exp10 expm1 (109 each).

| operation | parts that differ | worst |
|---|---|---|
| z*w | 154 of 520 (120 of the 260 pairs were made to cancel or be short) | 1.4e17 units in the last place, with cancellation |
| z/w | 226 of 520 | 19 |
| z/r | 188 of 520 | 1 |
| r/w | 218 of 520 | 2 |
| abs, norm | 21, 26 of 150 | 1 |
| ~z | 78 of 300 | 2 |
| sqrt | 75 of 300 | 2 |
| z^2, z^4, z^20 | 64, 175, 275 of 300 | 5e13, 7e13, 6e13 (near the diagonal) |
| z^3, z^5, z^7 | 116, 176, 205 of 300 | 18, 64, 23 |
| z^1000, z^-1000 | 240 of 240 each | 4400, 8800 |
| exp, sin, cos, sinh, cosh | 71 to 84 of 260 | 2 |
| tan, cot, sec, csc, tanh, coth, sech, csch | 126 to 151 of 260 | 5 |
| arcsin, arccos, arccosh | 31, 27, 27 of 260 | 6e10, small part only |
| arctan, arcsinh, arctanh | 10, 22, 4 of 260 | 3e11, 2e4, 3e3 |
| CDF z^2 | 217 of 300 | whole part wrong (0 expected) |

Single cases:
| input | Sage | right |
|---|---|---|
| CC(-1,0)^(1/2) | 6.12323399573677e-17 + 1.00000000000000*I | I (as sqrt gives) |
| CC(0,0)^RR(2), CC(0,0)^(1/2), CC(0,0)^CC(0,0) | NaN + NaN*I | 0; 0; by convention 1 as CC(0,0)^0 |
| CC(1,1)^(10^19) | +infinity + NaN*I | overflow in one part, the other exactly 0 (10^19 is a multiple of 8) |
| (3+4i)^(10^30), (3+4i)^(2^70+1) | NaN + NaN*I | infinities |
| tan(CC(1,1.7e18)) | NaN*I | about 0 + 1*I |
| tanh(CC(1.7e18,1)) | NaN | about 1 |
| sin(CC(1,1.7e18)) | +infinity + 2.74...e738300619235528106*I | both parts finite |
| sin(CC(0,3e18)) | NaN + 4.49...e1302883445709755482*I | real part 0 |
| abs(CC(M,0)), M the largest number; also M = 2^(2^61) | +infinity | M |
| abs(CC(m,0)), m the smallest; also 2^(-2^61-1) | 0 | m |
| CC(M,0)/CC(M,0) | 0 | 1 |
| CC(m,0)/CC(m,0) | NaN + NaN*I | 1 |
| ~CC(m,0) | +infinity + NaN*I | +infinity, imaginary part zero |
| ~CC(2^(2^61),0) | 0 | 2^(-2^61) |
| sqrt(CC(M,M)) | +infinity | finite |
| arcsech of 6 inputs near 0 in `04func` (e.g. number 88) | PariError | finite |
| arctan(2 + 1e-20 i) | imaginary part 0 | 2e-21 |
| arcsin(2+0i) = 1.57 - 1.31 i, arcsin(-2+0i) = -1.57 + 1.31 i | sign of a zero imaginary part ignored | a choice of side, not an error |
| CDF(3,4)^2 | -6.999999999999997 + 24.0*I | -7 + 24 i |
| CDF(1,2)^2.0 | -2.9999999999999987 + 4.0*I | -3 + 4 i |
| CDF(1e-200,1)^2 | -1.0 + 1.22e-16*I | -1 + 2e-200 i |
| CDF(1e200,1)^2 | +infinity + +infinity*I | inf + 2e200 i |
| CDF(1e200,1e-200)^2 | +infinity + NaN*I | inf + 2 i |
| CDF(1,1)^2000 | 1.0715086071861939e+301 - 1.7e288*I | 2^1000 = 1.0715086071862673e+301 |
| CDF(1,1)^2047 | 8.988465674310306e+307 - ... | 2^1023 = 8.98846567431158e+307 |
| CDF(1,1)^2048 | 1.7976931348622732e+308 - ... | 2^1024: overflow |

The inverse functions are computed by `_sage_complex.py` (complexfield.md 7).

## 10. What was tested
A Python model of sections 2 to 4 was compared with exact fractions (arithmetic, abs, powers) and with correctly rounded values from gmpy2 as a black box (sqrt and elementary functions).
- 450000 mixed and hard cases (3 seeds; subnormals, both ends of the range, cancellation, values 2^-60 from a tie, near multiples of pi/2, zeros): the tests let 343407 pass, **0 wrong**.
- Ordinary random 53-bit inputs, 4000 for each of 30 operations: arithmetic, sqrt and powers all pass, elementary functions 3995 to 4000 of 4000; 0 wrong.
- Not random: short inputs give real ties (27-bit times 27-bit), which always go wide; so do z^n with an exactly zero part.
- Planted faults (a quarter as many cases, wrong answers over the 3 seeds). Range tests left out: wrong answers in 28 of the 30 operations (e.g. z*w 439, z/w 227, sqrt 24, abs 3); none for z+w and z^-2, for which no case came up (one by hand: 1.7e308+1.7e308 gives inf without the test, and is refused with it). Rounding tests left out: z*w 123, norm 103, z^53 11, z^-2 15, z/w 1, few or none elsewhere. **So for ~z, abs, sqrt and most functions these runs do not show that the rounding test is needed**; there it rests on the proof, and near ties must be constructed before the code's tests are written.
- The model has no kernels of its own, no arg, no rule for |a| = |b| in z^n (it goes wide), and was run with an fma only.
