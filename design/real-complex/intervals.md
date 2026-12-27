# Real intervals: construction, diameters, membership, `!=`, bool

How `lib/_sage_interval.py` computes, and why its results are right. `lib/_sage_real.py` converts to and from its numbers. The answers
that differ from Sage are in `design/sage-deviations.md`, "Real intervals".

## 0. Sources and how they are cited

- **[RIF]** Sage's manual, "Arbitrary precision real intervals using MPFI",
  https://doc.sagemath.org/html/en/reference/rings_numerical/sage/rings/real_mpfi.html (prose and examples only).
- **[MPFI]** Manual of MPFI 1.5.4 (`mpfi.info`), taken alone out of the release archive; section numbers as there.
- **[MPFR]** Manual of MPFR, https://www.mpfr.org/mpfr-current/mpfr.html; section numbers as there.
- **[RR05]** Revol, Rouillier, "Motivations for an arbitrary precision interval arithmetic and the MPFI library",
  preprint of 2005, section 3 (p. 5-6): specification of the arithmetic, outward rounding.
- **[P1788]** Draft 04.1 of IEEE P1788 (Dec 5, 2011), 5.6.4 (Table 4) and 5.6.5. ONLY this public draft was read, not the
  standard IEEE 1788-2015: no clause of the final text is claimed.
- **[obs/N]** printed answers of Sage 10.10: program `test/real-intervals/N.sage`, output `N.out` there.
- **[proof]** a proof given here. Lemmas A and R are also checked with exact fractions: `test/real-intervals/lemmas.py`
  (81920 and 61440 cases).

Moore's "Interval Analysis" was not read and nothing rests on it. IEEE 754 is cited only through MPFR's manual.

## 1. Numbers, ends, intervals

- A finite end is `(m, e)`, integers, value m*2^e; m = 0 is zero. Results are normalised: m odd, or `(0, 0)`.
  Special ends: `"+inf"`, `"-inf"`, `"nan"`, and `"-0"`, a zero with a minus sign.
- An interval `(lo, hi)` is the set {x : lo <= x <= hi} and may have infinite ends; a NaN interval has a NaN end.
  [RIF, introduction]; [MPFI 4.1].
- `(m, e)` has integer components, an interval never has: the two kinds of pairs cannot be confused.
- **Signed zeros.** `(0, 0)` is +0, `"-0"` is -0; both have the value 0. The sign matters for one thing only, the sign of a
  zero diameter (section 4). MPFI writes the zero point as [+0, -0], and the right end of a valid interval "cannot be +0"
  [MPFI 4.1]. Every function takes `"-0"` as an end.
- **Precision** p >= 1; p < 1 gives ValueError. [obs/more: `RealIntervalField(0)`, `(-1)`]; [MPFR 4.2, MPFR_PREC_MIN = 1].
- **Reversed ends** (lo > hi): MPFI calls this an "empty interval" and leaves its functions undefined there [MPFI 4.1, 5.11].
  `RIF(a, b)` never makes one from two numbers, but `RIF('[2 .. 1]')` does [obs/basic]. Sage then prints a diameter of -1,
  `rev in a` True, `rev != rev` True [obs/diam, member, differ]. We refuse with ValueError. (Choice 5)

## 2. Exact comparison and rounding

**cmp(x, y)** for finite dyadics and Fractions, exact and without huge shifts [proof]:
1. Different signs, or a zero: decided by the signs.
2. Otherwise compare T(|x|) and T(|y|), T(t) = floor(log2 t). For m*2^e, T = bitlength(m) - 1 + e. For n/d,
   T = bitlength(n) - bitlength(d), or one less; one comparison of shifted integers says which. Different T decides.
3. Equal T: cross-multiply and shift. The shift is at most the difference of the operands' bit lengths plus 1.
`-inf` < every finite number < `+inf`; equal infinities are equal; NaN is unordered (every relation false) [MPFR 5.6].

**RD_p(q), RU_p(q)**: the largest p-bit number <= q, the smallest p-bit number >= q: definitions of RNDD and RNDU, and
"as if it computed the result with an infinite precision, then rounded it" [MPFR 4.4]. For q = n/d > 0:
let E = T(q) - p + 1, so 2^(p-1) <= q/2^E < 2^p. Then RD = floor(q/2^E)*2^E and RU = ceil(q/2^E)*2^E. The code divides once with
p or p+1 bits and then drops at most one more bit; this is still ONE rounding, because ceil(ceil(x)/2) = ceil(x/2), and the
same for floor. *Proof:* the p-bit numbers in [2^T, 2^(T+1)] are exactly the multiples of 2^E there, both limits included.
For q < 0: RD(q) = -RU(-q), RU(q) = -RD(-q). RD(0) = RU(0) = 0.

**Lemma A (sum with a wide exponent gap).** Let B > 0 be a multiple of 2^c, c <= T(B) - p - 2, and 0 < |s| < 2^c.
Then RU_p(B + s) = RU_p(B + sign(s)*2^(c-1)).
*Proof:* both sums lie in the same open interval between neighbouring multiples of 2^c, and both exceed
2^T(B) - 2^c > 2^(T(B)-1). From there on every p-bit number is a multiple of 2^(T(B)-p), hence of 2^c. So no p-bit number lies
inside that open interval, and RU_p is constant on it. QED. Use: [1, 2^(2^62)] needs no shift by 2^62 places.

**Exponent range.** Python integers have no overflow; Sage has one. Nonzero |x| satisfies 2^(-2^62) <= |x| < 2^(2^62 - 1):
[obs/limits] `top`, `s/4`, `s/8`. Rounding up beyond the top gives `+inf` (`[-top, top]` has diameter +infinity
[obs/limits]); rounding up a positive number below the bottom gives the smallest positive number [obs/rounding53, last line].
Over- and underflow are judged after rounding with unbounded exponent [MPFR 4.6]. The caller passes the limits (choice 6).

## 3. `interval(a, b, p)`, `interval(a, p)`

**Value.** (RD_p(min), RU_p(max)) of the exact inputs.
- Either order: "the values of OP1 and OP2 are given in any order" [MPFI 5.10, mpfi_interv_*];
  `RIF(2,1)`, `RIF((2,1))`, `RIF(2/3,1/3)` [obs/basic].
- Outward rounding: [RR05, section 3]; [MPFI 5.2]; `RIF(1/3)`, `RIF(2^100+1)` [obs/basic]. It is the smallest p-bit interval
  that contains both numbers: by the definitions of RD and RU [proof].
- One number: `interval(a, a, p)`. An exact p-bit number gives a point [obs/basic].

| input | result | source |
|---|---|---|
| +-0.0 in any order, a single 0 | [(0, 0), "-0"] | obs/basic, obs/zeros; MPFI 4.1 |
| upper end 0, both arguments int or both Fraction | upper end (0, 0): `RIF(0,0)`, `RIF(-1,0)` | obs/zeros; case list |
| upper end 0 otherwise (`RIF(-1/2,0)`, `RIF(-1,0.0)`) | upper end "-0" | obs/zeros |
| lower end 0 | (0, 0), also from -0.0 | obs/zeros; MPFI 4.1 |
| (inf, -inf), (5, -inf), (inf, 3) | [-inf, inf], [-inf, 5], [3, inf] | obs/basic |
| inf alone | [inf, inf] (no valid interval for MPFI, but Sage makes it) | obs/basic; MPFI 4.1 |
| NaN, alone or with a number | ("nan", "nan") | obs/basic; obs/more, both `endpoints()` are NaN |
| an interval as an argument | convex hull of all that is given, rounded outward | obs/nested, obs/more |
| p < 1 | ValueError | obs/more |
| tuple or list not of length 2 | TypeError | obs/basic |
| not a number | TypeError | obs/more |

**For the caller, not the module:** `RIF((a, b))` = `RIF(a, b)`; `RIF()` and `RIF(None)` are 0, `RIF(a, None)` = `RIF(a)`;
strings; symbolic numbers. A float is taken with its exact binary value: `RIF(0.1)` is a point, `RIF('0.1')` is not [obs/more].

## 4. `absolute_diameter(lo, hi, p)`

**Value.** RU_p(hi - lo): "this is b-a, rounded upward" [RIF]; [MPFI 5.4, mpfi_diam_abs]; [P1788, Table 4, diam].
**How.** lo = hi gives 0. Otherwise hi - lo > 0 is B + s, B the operand larger in absolute value. If its exponent and
T(s) are far apart, Lemma A; otherwise the exact integer difference. Then RU once: correctly rounded [proof].
Sage agrees in all 69135 pairs with p = 2..6 [obs/sweep].

| case | value | source |
|---|---|---|
| finite point | 0 | obs/diam |
| point 0 with the ends (0, 0), "-0" | "-0" | see below; obs/zeros |
| point 0 with other signs, e.g. `RIF(0,0)` | 0 | obs/zeros |
| exactly one infinite end, or [-inf, inf] | "+inf" | obs/diam |
| [inf, inf], [-inf, -inf] | "nan" (Inf minus Inf, MPFR section 4.2) | obs/diam |
| NaN interval | "nan" | obs/diam |

**Sign of a zero diameter.** For a result 0, MPFR takes the limit: the argument +0 is approached from above, -0 from below, and
a result approached from below is -0 [MPFR 4.5]. For lo = +0, hi = -0: hi - lo tends to 0 from below, so the result is -0. For two
zeros of equal sign that limit has no definite sign; +0 there is Sage's printed answer [obs/zeros].

## 5. `relative_diameter(lo, hi, p)`

**Value.** RU_p( 2(hi - lo) / |lo + hi| ), rounded once.
- **The two manuals differ.** [RIF] gives (b-a)/((a+b)/2) without an absolute value, which is negative for [-2, -1].
  [MPFI 5.4, mpfi_diam_rel] divides by "the absolute value of the center". Sage prints +0.666666666666667 for `RIF(-2,-1)`
  [obs/diam]. We take the absolute value.
- **Rounding.** [RIF] says "rounded upward". [MPFI 5.4] promises only an overestimate that "may not be the correct rounding".
  Sage's value is never below the exact one in our runs, but often above RU: 5732 of 13041 values at p = 5 [obs/sweep, which
  leaves out the pairs with center 0]; at p = 53, 276 of 600, by at most 3 ulps, 11 of 600 visible in the printed text
  [obs/rounding53]. We round once, so our value is <= Sage's: a line in the list of differences.
  Of the manual's four numeric examples three agree exactly; `RIF(1,pi)` differs in the last bits, and all four print alike. Outside the manual the printed text can differ, even for
  `RIF(1/3)`: see DIFFERENCES.md.

**How.** Let M, N be the larger and smaller of |lo|, |hi|, both nonzero, lo + hi != 0.
- *Same sign:* q = 2(M-N)/(M+N). *Opposite signs:* q = 2(M+N)/(M-N).
- **Lemma R.** If T(M) - T(N) >= p + 2, then RU_p(q) is 2 for the same sign, and 2 + 2^(2-p) for opposite signs.
  *Proof:* r = N/M < 2^(-p-1). Same sign: 2 - q = 4r/(1+r) lies strictly between 0 and 2^(1-p), and 2 - 2^(1-p) is the p-bit
  number before 2. Opposite: q - 2 = 4r/(1-r), and r < 1/4 gives 0 < q - 2 < (4/3)*2^(1-p) < 2^(2-p); and 2 + 2^(2-p) is the
  p-bit number after 2 (for p = 1 it is 4). QED.
- Otherwise the exponents are close: bring both ends to one exponent k; 2^k cancels, q is a quotient of two integers, RU once.
- One end 0, the other not: q = 2 exactly.

| case | value | source |
|---|---|---|
| finite nonzero point | 0 | obs/diam |
| point 0 | "nan" (0/0, MPFR 4.2) | obs/diam |
| [-c, c], c > 0 | "+inf" (nonzero/0, MPFR 5.5, mpfr_div) | obs/diam. MPFI 5.4 excludes a zero center |
| any infinite end | "nan" | obs/diam only. The limit for [a, inf], a > 0, would be 2; Sage prints NaN |
| NaN interval | "nan" | obs/diam |

## 6. `diameter(lo, hi, p)`

"If 0 is in self, then absolute_diameter(), otherwise relative_diameter()" [RIF]; [MPFI 5.4, mpfi_diam].
0 is in self iff lo <= 0 <= hi, so an end 0 counts: [0, 1] gives 1, not 2 [obs/diam]; `RIF(-1,0).contains_zero()` [RIF].
Consequences, all in obs/diam: point 0 gives 0; [-1, inf], [0, inf], [-inf, inf] give "+inf"; [1, inf], [-inf, -1],
[inf, inf] and NaN give "nan". In obs/sweep Sage follows the rule in every pair.

## 7. `contains(lo, hi, y)`

**Value.** Number y: lo <= y <= hi. Interval y = (c, d): lo <= c and d <= hi. By `cmp`, without rounding.
Sources: the set in [RIF, introduction]; [MPFI 5.11, mpfi_is_inside and _z, _q, _fr], "0 if at least one argument is NaN".

| case | answer | source (obs/member) |
|---|---|---|
| ends of the interval | True | `1 in a`, `2 in a` |
| 2 + 2^-90 in [1, 2], as Fraction or 100-bit number | False | exact, not rounded to p first |
| 2^70 + 1 in the point 2^70 | False | exact |
| +inf in [1, inf]; -inf in it | True; False | infinite ends belong to the interval |
| NaN on either side, also NaN in NaN | False | also MPFI 5.11 |
| interval of another precision | by its exact ends | `RealIntervalField(100)(1/3) in t` True, the reverse False |
| +-0 in the point 0 | True | |

P1788's intervals are sets of real numbers only, so inf is never a member there [P1788 5.6.5]; Sage differs, we follow Sage.
**For the caller:** what has no conversion gives False, not an error (`None`, `'abc'`, `I`). Sage converts others first: `'1.5'`,
`CC(1.5)`, and `(1,2) in RIF(1,2)` is True. A symbolic or algebraic number becomes an interval first, so True then means "its
enclosure lies inside", and False does not prove that the number is outside.

## 8. `differ(x, y)` and `truth(x)`

**Intervals.** True iff hi_x < lo_y or hi_y < lo_x. "Return True if every value in the first interval has the given relation to
every value in the second"; "a and b overlap iff not(a != b)" [RIF, COMPARISONS]. For closed intervals this is the same as
"no common value" [proof: if neither holds, max(lo_x, lo_y) lies in both].
[1,2] and [2,3]: False; [1,2] and [3,4]: True; [1,inf] and [inf,inf]: False [obs/differ].
So `x != y` False does not mean `x == y` True: for [1,2] both are False [RIF, "The bad"; obs/differ].

**NaN interval on either side:** False [obs/differ: `N != N`, `N != a`, `a != N`, `N != 1`].
Sage's `N.overlaps(a)` is False too [obs/more], so the manual's "iff" does not hold for NaN.

**Integers and Fractions.** Sage rounds y to an interval of the field first: `RIF(1,2) != 2+1/2^90` and `RIF(2^70) != 2^70+1` are
False [obs/differ], though there is no common value. The module decides exactly on what it is given; a caller who wants
Sage's answer passes `interval(y, p)`. Two precisions: Sage goes to the lower one
[obs/differ, obs/more], so the caller rounds both intervals outward to the lower precision first. (Choice 2)

**Floats: Sage contradicts the rule.** `RIF(1,2) != 1.5`, `RIF(1) != 1.0`, `RIF(0) != 0.0` are all True, for RR of any precision,
float and RDF [obs/more, obs/differ]. There is no coercion between RIF and RR [obs/more]; that this is the cause is my reading,
no source says so. Decision: follow Sage. `differ(x, y, is_float=True)` is always True; the source is
the printed answer, the reason that there is no common parent. (Choice 1)

**Infinity.** `x != oo` goes through the infinity ring: an interval with upper end +inf goes to +oo, one with only the lower
end infinite to -oo, [-inf, inf] to +oo [RIF, COMPARISONS]. So `RIF(1,oo) != oo` is False, `RIF(-oo,oo) != -oo` True, a finite
interval differs from both [obs/differ]; the points inf and -inf go to their own sign; a NaN interval differs from both [obs/nested].
The floating-point infinity behaves as a float: `RIF(1,oo) != RR(infinity)` True. (Choice 3)

**truth(x).** False iff lo = hi = 0. True for [-1, 1], [0, 1], NaN and infinite ends [obs/differ]. The manual has no sentence on
bool: the source is the printed answer. Note `bool(RIF(0,1))` is True while `RIF(0,1) != 0` is False.

## 9. OPEN

1. **IEEE 1788-2015 and Moore:** not read. Only the public draft 04.1 is cited, in support; no rule rests on it alone.
2. **relative_diameter with an infinite end:** NaN rests on printed answers alone.
3. **NaN and floats in `!=`, bool of NaN, sign of an upper zero of [-1, 0] and [0, 0]:** printed answers alone.
4. **Hull of two intervals with upper ends 0 of different sign:** the first argument's sign is kept. Observed only for
   `RIF(RIF(0,0),0)` and `RIF(RIF(0),0)`; the other order was not observed.

## 10. Choices

1. `x != float`: Sage's answer, always True; `is_float=True`.
2. The module is exact; the caller passes `interval(q, p=p)`.
3. The scalars "+inf", "-inf" follow the infinity ring's rule; a floating-point infinity falls under 1.
4. The point 0 gives "-0" if there is a public source: there is one (section 4). For `RIF(0,0)` Sage prints 0, so do we.
5. Reversed ends: ValueError.
6. Optional `emin`, `emax`, with the meaning of MPFR's manual: a nonzero number is f*2^E, 1/2 <= |f| < 1, emin <= E <= emax.
   Sage's limits are emin = 1 - 2^62, emax = 2^62 - 1 [obs/limits, obs/rounding53].

## 11. Interface

    interval(a, b=None, p=53, *, emin=None, emax=None) -> (lo, hi)
    absolute_diameter(lo, hi, p, *, emin=None, emax=None) -> end        # also relative_diameter, diameter
    contains(lo, hi, y) -> bool ; differ(x, y, *, is_float=False) -> bool ; truth(x) -> bool

Errors: ValueError for p < 1 and reversed ends; TypeError for what is no number. Python floats are refused: the caller gives the
exact (m, e). The case (int, int) for an upper zero means Sage's Integer; for `RIF(int(0), int(0))` Sage prints -0, so a caller with
Python ints passes (0, 0) as the number instead of 0.

## 12. Signs of zero ends in arithmetic

lib/_sage_real.py keeps the signs of both zero ends of an interval, from printed answers of Sage 10.10 alone
(sage-tests/test_interval_ends, 240 sums, differences, products and powers; every one agrees):

- **Sum.** Beside the point 0 the other interval stays as it is, signs of its zeros too; of two points 0 the first stays.
  Any other sum has the lower zero +0 and the upper zero -0. A difference is the sum with the opposite.
- **Opposite.** The ends change places, and each zero its sign: `-RIF(0,0)` is [-0, -0].
- **Product.** A factor that is the point 0 is the product (the first of two). Otherwise a zero end is the product of the
  two factors' ends next to 0, with the sign rule for products.
- **Odd power.** The signs stay. An even power, a quotient: +0 below, -0 above.
- **Text.** Each end keeps the sign it is written with, and `'[1,NaN]'` keeps its end 1.
