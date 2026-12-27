# Mpc, complex numbers of p bits in Rust

How `engine/sym/src/mpc.rs` computes, and why its results are right. "Sage" is what Sage 10.10 printed; it is never a reason. [P] = proved here, [S] = cited.
Rewritten from public sources: those of complexfield.md section 0 (MCA, DLMF 4.2, C99 Annex G) and the GNU MPFR manual (mpfr_pow_z, "Special values"). Only what complexfield.md doesn't say, or what is done better, is here. [P] = proved here.

## 1. Rounding and range
Every part is the exact value rounded once to p bits, to nearest, ties to even (MCA Def. 3.1), then checked against 2^-(MAX_EXP+1) <= |x| < 2^MAX_EXP; outside: `refuse_range()`. A part that is exactly 0 is a zero, never a refusal. Inside, exponents reach at most about 4 (MAX_EXP + p), so sums are formed exactly without complexfield.md 4.1's sparse sums.
- `mul`: ac - bd and ad + bc as exact integers, one rounding each. `div`: (ac + bd)/n, (bc - ad)/n, n = c^2 + d^2, exact integers, one rounded quotient. `inv`: c/n, -d/n. Zeros, infinities, NaN: complexfield.md 4.2-4.4, 9.2, 9.3.
- Special values depend only on the kinds and signs of the parts, and on which of two finite parts is larger: the formulas of complexfield.md 9.2 are evaluated on small stand-ins (0, 1, 2, infinity, NaN with signs).

## 2. z^n for finite z != 0, N = |n| >= 1 [P]
z = 2^e w, w = a + bi, a, b integers not both even. If a and b are both odd, t = 1 and w = (1+i) g; otherwise t = 0, g = w. The norm of g is odd, so g has one odd part c and one even part d. Since (1+i)^2 = 2i, w^N = 2^floor(tN/2) * (a unit) * (1+i)^(tN mod 2) * g^N.

**2.1 Size of the twos.** Up to a unit g = c + di. The odd part of g^N is odd. The other one is the sum over odd k of +-C(N,k) c^(N-k) d^k, and C(N,k) = (N/k) C(N-1,k-1) with k odd, so the term k has at least v2(N) + k v2(d) twos and the term k = 1 exactly v2(N) + v2(d). As v2(d) >= 1, the sum has exactly v2(N) + v2(d) twos if d != 0. If tN is odd, both parts of (1+i) g^N are odd + even = odd.
So **each part of z^N is 0 or an odd integer times 2^V with V known beforehand**: V = N e + floor(tN/2), and v2(N) + v2(d) more for the one part named above.
**2.2 Zero parts.** By 2.1 a part of z^N is 0 only if d = 0: z on an axis or a diagonal. The same for z^-N = conj(z^N)/|z|^(2N). The unit then says which part, from j N mod 8 with arg z = j pi/4. (This replaces complexfield.md 8.4 for integer n.)
**2.3 Breakpoints, n > 0.** A part is a midpoint of two p-bit numbers only if its odd factor has exactly p+1 bits.
**2.4 Breakpoints, n < 0.** Re z^-N = 2^(..) P/G, P the odd-or-even integer part of (1+i)^(tN mod 2) g^N, G = norm(g)^N, odd. Let g = k g', k > 0 the gcd of its parts. If P/G != 0 is dyadic, then G divides P, so k^N norm(g')^N divides P' = P/k^N, and |P'| <= sqrt(2) norm(g')^(N/2). An odd norm(g') > 1 is >= 5: impossible; so norm(g') = 1, then k = 1. **Dyadic parts exist only for g = a unit**, z = 2^e (1+i)^t i^j.
**2.5 Units.** For g a unit every power is 2^floor(..) times 0, 1, -1: written down directly, for all n.

**2.6 Range first.** L = log2 |z| (section 3). If |n L| > 4100 the larger part (>= |z|^n / sqrt 2) is too large, or every non-zero part is too small: refused before any power is formed. Otherwise |n L| <= 4100 and all |z|^k, k <= N, lie in that range. If |z| != 1 then | |z|^2 - 1 | >= 2^-(2 MAX_EXP + 2p + 2), so N < 2^(2 MAX_EXP + 2p + 16) here: the number of squarings is bounded. |z| = 1 only for units (complexfield.md 8.4).
**2.7 Enclosure.** Left-to-right binary powering (MCA 2.6.1) on u + iv times 2^f; after each step both parts are cut to M = W + bits(N) bits. A cut has a relative error < delta = 2^(3/2 - M) in norm. z itself is cut once, too. The value for the exponent k contains at most k - 1 cuts after steps (T(1) = 0, T(2k), T(2k+1) <= 2 T(k) + 1) and k cuts of z, so in all < 2N factors 1 + delta_i: relative error theta <= 1.01 * 2N delta <= 5.72 * 2^-W for W >= 16. Hence |z^N - (u+iv) 2^f| < 5.73 * 2^-W * sqrt 2 * 2^M 2^f < 16 * 2^bits(N) 2^f.
For n < 0: 1/z^N = (1 + theta')/(u+iv), and conj(u+iv)/(u^2+v^2) is formed to M bits: with D = u^2 + v^2, m = bits of the larger part, the quotient is scaled by 2^s, s = M + bits(D) - m, and 2^s/sqrt D <= 2^(M+1). Error <= 5.73 * 2^(M+1-W) + 1 < 16 * 2^bits(N).
If nothing was cut the value is exact and is rounded directly. The first pass cuts nothing if N * bits(w) <= 8p + 512.
**2.8 Loop** (Ziv, MCA 3.1.8). A part is accepted when both ends of its enclosure round to the same number (rounding is monotonic). It is refused when the whole enclosure is below 2^-(MAX_EXP+2), it being not 0. For n > 0, when the ends differ and the enclosure is shorter than 2^V, it holds one multiple of 2^V: that is the exact value, and it is rounded. Otherwise W grows by at least half.
**It always ends, always with the correct rounding, for every n**: if the value isn't a breakpoint the enclosure shrinks to it and the ends agree; if it is one, n > 0 and the case "shorter than 2^V" arrives. No cap is needed (complexfield.md 8.2 has one).
How far W must go has no useful proved bound in general; expected p + 20 + the bits by which a part is smaller than |z^n|. Known long cases: parts far apart in size, up to about 2 * 2 MAX_EXP + 2p bits.

**Real powers** are the case b = 0; there a^N is the only part, a breakpoint only if a^N < 2^(p+1), and for n < 0 only if |a| = 1.
Special values, real: mpfr_pow_z: x^0 = 1 (also NaN); (+-0)^n = +-0 or +-infinity for odd n > 0, n < 0; +0, +infinity for even n; likewise for infinities. No refusal: these are exact.
Special values and signs of zero parts, complex: complexfield.md 9.3. n = 1 gives z, n = -1 gives inv.

## 3. log2_abs [P]
One part 0: `Mp::log2_abs`. Else S = x^2 + y^2 exactly, L = log2(S)/2; for 1/2 <= S < 2 from S - 1, exact: L = log1p(S-1)/(2 ln 2), and below 2^-46 L = (S-1)/(2 ln 2) with relative error < 2^-46. S = 1 is impossible here (complexfield.md 8.4). log2 |L| is an integer plus a fraction and is rounded once at the end; a double below 2^14 in size has half an ulp of at most 2^-40, which is 0.70 * 2^-40 relative in L. So the bound 2^-40 holds for |log2 |L|| < 2^14, which is always so for p <= 4000; above that no double can hold it (2^-39 there).

## 4. Text
From Sage 10.10's output ( p = 2, 24, 100, 81 pairs each): imaginary part a zero of either sign: the real part alone (with its sign, "-0.000"); real part a zero: "b*I"; else "a + b*I", or "a - B*I" with B = -b printed, for b < 0 and -infinity ("- +infinity*I"). latex: the same with "bi" and "+\infty"; `Mp::latex` writes "+infinity", so the word is replaced here.
wire: only what `wire()` itself writes is read back; other spellings, numbers outside the range and unequal precisions give None. p = 53 is None because `Mp::from_wire` refuses it.
