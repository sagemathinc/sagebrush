# Basis of each step

Every row was written before the code of its step; "time" is when. Later rows, if any, stand below with their own time.
Everything not named here (order, structure, names, texts of messages) is arranged our own way.

| Step | What | Basis | Time |
|---|---|---|---|
| R1 | round: candidates L, H are the doubles nearest to the two decimals around x | Round page, Details (rounding applies to the represented number; "measure and round to nearest even"); cases 47, 49 | 2026-12-24 21:24:48 UTC |
| R2 | round: exact distance decides, equal distance goes to the even digit | Round page ("go to the even digit"); case 52 (1.05 -> 1, a tie of distances though x > 1.05) and 53 (6.55 -> 6.6) on one side, 54, 55 on the other | 2026-12-24 21:24:48 UTC |
| R3 | round: fast path by one multiplication or division by an exact power of ten | Derivation in DESIGN 1 (IEEE 754: one correctly rounded operation; Sterbenz' lemma, proof written there) | 2026-12-24 21:24:48 UTC |
| R4 | round: places so many that the decimals are finer than the doubles give x | Derivation in DESIGN 1; cases 39 (400 places), 56, 25 | 2026-12-24 21:24:48 UTC |
| R5 | round: negative digits, multiples of 10^d, ties to even | Round page ("rounding to a power of ten"); cases 34, 38, 57 | 2026-12-24 21:24:48 UTC |
| R6 | round: a candidate beyond the largest double loses | Definition: distance to Inf is infinite; case 51 on both sides (1.5e308 and 1.79e308 -> 1e308; 7.5e307 -> 1e308) | 2026-12-24 21:24:48 UTC |
| R7 | OUT, see ANSWERS.md, after round 13, point 1 | | |
| R8 | round: result zero keeps the sign of x | Cases 42, 43 | 2026-12-24 21:24:48 UTC |
| R9 | round: fractional digits to nearest whole, half upwards | Case 35 (0.7, 1.9, 2.5, -0.5, -0.4), 50 (0.49 -> 0, 0.5 -> 1) | 2026-12-24 21:24:48 UTC |
| R10 | round: fractional digits that come to 0 places, abs(x) >= 1.5e15: x itself; 1e14 up to there, and fewer places from 1e14 on: refusal [no longer so: replaced by R50, no refusal and no limit; note of round 15] | Case 50 (1.5e15 + 0.5 kept with 0.2 and -0.5; 2.5 -> 2 with 0.2); nothing fixes the values between | 2026-12-24 21:24:48 UTC |
| R11 | round: digits Inf gives x, -Inf gives 0; Inf, NaN, NA in x stay | Cases 25, 28, 36, 39 | 2026-12-24 21:24:48 UTC |
| R12 | round, signif: digits NA gives NA, NaN gives NaN for finite x; mixed missing or infinite x: refusal [the refusal for mixed ones is replaced by R23; note of round 15] | Cases 36, 45; nothing for the mixed ones | 2026-12-24 21:24:48 UTC |
| R13 | round, signif: whole numbers and logical values give doubles | Cases 38, 46; Arithmetic page (FALSE is 0, TRUE is 1) | 2026-12-24 21:24:48 UTC |
| R14 | round, signif: digits of length 0 is an error, before the type of x is looked at | Cases 3, 4, 8-18, 26 | 2026-12-24 21:24:48 UTC |
| R15 | round, signif: not a number (text, list, NULL, function, environment) is an error | Cases 30-33; Round page, Arguments (numeric or complex vector); factor: factor page (the Math group is an error) | 2026-12-24 21:24:48 UTC |
| R16 | round, signif: recycling to the longer length; no elements in x give no elements | Cases 22, 41, 28 (numeric(0) with Inf) | 2026-12-24 21:24:48 UTC |
| R17 | round, signif: attributes from x, from digits only if digits is longer | Cases 22, 41 (digits longer), 23 (equal or shorter); 27 (dim of an empty matrix), 7 (class) | 2026-12-24 21:24:48 UTC |
| R18 | round, signif of a data frame: each column | groupGeneric page (data.frame method of Math, columns must be numeric-alike) | 2026-12-24 21:24:48 UTC |
| R19 (round 1; now R21) | round, signif of dates: refusal; difftime keeps its attributes | difftime page (Math method gives round and signif); nothing opened says what dates give | 2026-12-24 21:24:48 UTC |
| R20 | round of a complex number: each part | Round page (x may be complex; "rounds the values to the number of decimal places"): a place is the same for both parts | 2026-12-24 21:24:48 UTC |
| S1 (round 1; now S6, S23) | signif: shortest decimal, ties to even | Cases 59 (0.45, 6.65, 8.685, 905.45) and 60 (0.35, 6.35, 1.575, 672.55) from both sides of the digit, 61 off the tie; the page's identity with round fails on 0.35 (55 against 60): the case decides | 2026-12-24 21:24:48 UTC |
| S2 | signif: digits to the nearest whole in 1..22, half upwards | Round page; case 45 (0, -1, 30, 1.9, 2.5), 28 | 2026-12-24 21:24:48 UTC |
| S3 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| S4 | signif: a result beyond the largest double goes to the decimal below [it stands beside S23, as ANSWERS.md, after round 13, lets every row that keeps its text stand. The case is about round(); that it holds for signif() too rests on the definition in R6: the rounded number is the nearest of the numbers that can be given, and the distance to Inf is infinite; note of round 15] [stands beside S27 now, which has replaced S23: if the last product of S27 is no double any more, k - 1 stands in place of k; note of round 16] | Round page (signif is a round); case 51 | 2026-12-24 21:24:48 UTC |
| S5 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| D1 | division, finite numbers: exact formula, one rounding | Baudin and Smith, equation (1); derivation in DESIGN 3; cases 65, 66, 98, 100, 107 | 2026-12-24 21:24:48 UTC |
| D2 | exactly zero part of a quotient is +0, an underflowing one keeps its sign | IEEE 754 (x - x = +0 to nearest); cases 98, 101 | 2026-12-24 21:24:48 UTC |
| D3 | zero divisor with +0 imaginary part: both parts divided by the real zero | N1570 G.5.1 par. 3 table; cases 67, 75; imaginary part -0: refusal, no basis | 2026-12-24 21:24:48 UTC |
| D4 | (agrees with the second branch of `_Cdivd`, example 2 of N1570 G.5.1: `isinf(a) or isinf(b)`, w finite, except that two infinite products of unlike sign give NaN here, as case 209 has it, where the example lets the finite sizes decide) infinite numerator, finite divisor: the formula with infinite products only, finite parts dropped | N1570 G.5.1 par. 4; case 209 rows (2,Inf), (NaN,Inf), (Inf,2), (Inf,NaN), (Inf,Inf); 63, 100 | 2026-12-24 21:24:48 UTC |
| D5 | infinite numerator, divisor with one zero part: refusal | G.5.1 table and the pattern of cases 79, 209 lead to different other parts | 2026-12-24 21:24:48 UTC |
| D6 | (agrees with the third branch of `_Cdivd`, N1570 G.5.1: w infinite, z finite, zeros with the sign of the formula; a sum of exactly 0 is +0) finite over infinite: zeros with the signs of the formula, infinite parts as +-1, finite ones as 0 | N1570 G.5.1 par. 4; case 99 (seven signs); 63 | 2026-12-24 21:24:48 UTC |
| D7 | other NaN or Inf/Inf: NaN+NaNi; NA_complex_ anywhere: NA | complex page, Note; case 209 rows (2,NaN), (NaN,NaN); TASK "any NaN is right" | 2026-12-24 21:24:48 UTC |
| P1 | power 0 of anything is 1 | Arithmetic page; cases 86, 88 | 2026-12-24 21:24:48 UTC |
| P2 | whole exponents: left-to-right squaring in exact whole numbers | HAC 14.79 with note 14.81 (products by the base), 14.76 compared; derivation DESIGN 4; case 84 | 2026-12-24 21:24:48 UTC |
| P3 (worked out by P27) | other finite powers: exp(w log z), cut along the negative axis, side by the sign of zero | N1570 7.3.8.2 (branch cut); complex page (polar form); derivation DESIGN 4; cases 82, 85, 115, 210 | 2026-12-24 21:24:48 UTC |
| P4 | angles j*pi/4 kept as fractions | Derivation: 1i, -1, 1+1i have these arguments; sine and cosine are 0 or +-1 at multiples of pi/2 | 2026-12-24 21:24:48 UTC |
| P5 (arc tangent: P27) | pi by Machin's formula, arc tangent by halving and series | Derivation: (5+i)^4 = 476+480i = 2(1+i)(239+i), so pi/4 = 4 atan(1/5) - atan(1/239) (known as Machin's formula); atan t = 2 atan(t/(1+sqrt(1+t^2))) from the half-angle formula | 2026-12-24 21:24:48 UTC |
| P6 | zero base: real exponent > 0 gives 0, < 0 gives Inf+0i, not real NaN+NaNi; NaN gives NaN+0i, NA gives NA | Cases 88, 89 | 2026-12-24 21:24:48 UTC |
| P7 | infinite real exponent: by the modulus against 1, compared exactly | N1570 F.10.4.4 (limits); case 83 (1i, 1+1i, 2) | 2026-12-24 21:24:48 UTC |
| P8 | infinite base: imaginary exponent NaN+NaNi, negative real exponent 0; rest refused | Case 83; limit of the modulus | 2026-12-24 21:24:48 UTC |
| P9 | NA_complex_ to a nonzero finite power is NA; nonzero finite base to NA_complex_ is NaN+NaNi | complex page (Note), case 86; cases 86, 87 decide over the page | 2026-12-24 21:24:48 UTC |
| P10 [OUT, see P28] | largest exponent 2^25 in modulus; beyond it only results free of the angle | Cases 108 (1e7i, 3e7 agree with the true value) and 109-112, 114 (from 5.8e10 they leave it); 113, 116 for the zeros | 2026-12-24 21:24:48 UTC |
| M1 | %/% is the floor of the exact quotient, %% the exact remainder, one rounding each | Arithmetic page (floor(x/y), identity); cases 153, 155, 160, 164, 168, 176 | 2026-12-24 21:24:48 UTC |
| M2 (round 1; now M15) | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M3 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M4 | warning when abs(x/y) > 2^63, one per element, %% only | Arithmetic page; cases 158, 159, 173, 174, 196 | 2026-12-24 21:24:48 UTC |
| M5 | x/y overflows: %/% signed Inf, %% NaN | Cases 161, 162, 167, 175 | 2026-12-24 21:24:48 UTC |
| M6 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M7 | infinite y: x and 0, or y and -1 when the signs differ; infinite x: NaN and x/y | Cases 165, 167, 172, 175; Arithmetic page (sign of r) | 2026-12-24 21:24:48 UTC |
| M8 | y = 0: %% NaN, also for NA; %/% is x/y | Arithmetic page; cases 169, 175, 179, 189, 191 | 2026-12-24 21:24:48 UTC |
| M9 | NA and NaN: %/% takes the first operand's, %% takes NA before NaN | Cases 178-181 | 2026-12-24 21:24:48 UTC |
| M10 | whole numbers: floor, NA for y = 0; mixed types double | Arithmetic page; case 156, 187-192 | 2026-12-24 21:24:48 UTC |
| M11 (round 1; now M16) | complex operand: error; with no elements complex(0) | Cases 69, 70, 96 | 2026-12-24 21:24:48 UTC |
| M12 | attributes, recycling, length zero | Arithmetic page, Value; cases 182-184; longer vector with an array, NULL: refusal, nothing fixes them | 2026-12-24 21:24:48 UTC |
| H1 | grammar of a number | NumericConstants page; cases 220, 221, 231 (what isn't one) | 2026-12-24 21:24:48 UTC |
| H2 | hexadecimal: exact value, one rounding, ties to even, also below the normal range | NumericConstants page; TASK item 8; cases 198, 201, 216, 218 | 2026-12-24 21:24:48 UTC |
| H3 | decimal: exact value, one rounding | NumericConstants page ("one of the nearest"), TASK item 8; cases 217, 237 | 2026-12-24 21:24:48 UTC |
| H4 | suffix L: whole number if the value is one, else a double with a warning | NumericConstants page; cases 219, 224, 226, 228 | 2026-12-24 21:24:48 UTC |
| H5 | suffix L with a period: warning for decimal constants only | NumericConstants page; case 219 (0x1.8p2L gives none) | 2026-12-24 21:24:48 UTC |
| H6 | suffix i: imaginary number | NumericConstants page; cases 217, 219 | 2026-12-24 21:24:48 UTC |

Refined while coding, so these rows were written **after** the first code of their step:

| Step | What | Basis | Time |
|---|---|---|---|
| P11 | bases +-1 and +-i with a whole exponent have no upper limit | Derivation: modulus 1 and angle a multiple of pi/2, kept as a fraction, so nothing is rounded; case 84 (1i^65536) | 2026-12-24 21:30:58 UTC |
| P12 | underflow to 0 when the logarithm of the modulus is below -800 | Derivation: e^-800 is below half the smallest double (e^-745.2); cases 113, 116 | 2026-12-24 21:30:58 UTC |
| M13 (round 1; now M98) | above 2^63 the remainder is still the exact one, with the warning | Arithmetic page: accuracy is lost there and a warning is given; the exact value satisfies the identity. Recorded values differ (DIFFERENCES.md) | 2026-12-24 21:30:58 UTC |
| M14 (round 1; now M15) | OUT, see ANSWERS.md, after round 13, point 6 | | |

## Round 2

Written before the code of round 2 was begun.

| Step | What | Basis | Time |
|---|---|---|---|
| S6 | signif: a value is given only where two readings agree: the shortest decimal rounded half to even, and the double nearest to x*10^places rounded half to even; elsewhere refusal [no longer so: replaced by S23, no refusal; note of round 15] [S23 is replaced in its turn: S27 is the second of the two readings; note of round 16] | Cases 44-46, 58-61 are given by both and nothing recorded tells them apart (reader, finding 1). Case 60 excludes the exact value of x and round() at the same place; 0.35, 6.35, 672.55 of case 60 exclude division by the double 10^-places | 2026-12-24 22:01:07 UTC |
| S7 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| S8 | IN again (round 17); stands under S37 too, by the derivation given there. signif: 17 or more digits give x [OUT: rested on the shortest decimal of S23. 17 to 22 digits follow S27, see S30; note of round 16] | Derivation: 17 significant digits always tell two doubles apart, so the shortest decimal never has more; it is then kept whole. Case 45 (30 digits) | 2026-12-24 22:01:07 UTC |
| M15 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M16 | error for a complex operand and the warning of %% carry no call | Cases 70, 96 ("Error: ...") and 158, 159, 171, 173, 174, 196 ("Warning message:" and the text, no "In ..."), against cases 26, 30-33, 122, where a call is shown | 2026-12-24 22:01:07 UTC |
| M17 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M18 | %%, %/%, /, ^ of a data frame and one number (either order): column by column, attributes of the data frame | groupGeneric page: the Ops group has a data.frame method, example class(1 + d.fr) is "data.frame"; Arithmetic page (element by element, attributes of the longer). Everything else with a data frame, and columns with a class or without numbers: refusal | 2026-12-24 22:01:07 UTC |
| R21 | round of a Date: the number of days is rounded, attributes stay; signif of dates and all of date-times: refusal | round.POSIXt page: usage round(x, ...) for class Date, "digits for round" is passed on, value "an object of class Date", use: "to remove fractional days" | 2026-12-24 22:01:07 UTC |
| P13 | 1+0i to any finite power is 1 | Arithmetic page ("1 ^ y and y ^ 0 are 1, always"); 1 to a missing power stays with P9 (case 86) | 2026-12-24 22:01:07 UTC |
| P14 | NaN in one part of a base or of an exponent gives NaN+NaNi | complex page, Note ("typically returns complex(re=NaN, im=NaN)"); case 89 (0i to 1+NaNi); TASK, Not known 1. With an infinite part as well: refusal (case 87 gives another pattern) | 2026-12-24 22:01:07 UTC |
| P15 [OUT, see P27] | logarithm of the modulus near 1: from the exact e = x^2+y^2-1 by ln(1+e) = 2(t + t^3/3 + ...), t = e/(2+e) | DLMF 4.6.4, with z = 1+e; e is an exact fraction, so no digit is lost | 2026-12-24 22:01:07 UTC |

## Round 3

Written before the code of round 3 was begun.

| Step | What | Basis | Time |
|---|---|---|---|
| M19 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M20 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M21 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M22 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M23 | `%%`, `%/%`, `/`, `^` with a Date or a date-time: refusal | Ops.Date page: only +, - and the comparisons; nothing opened gives these four for date-times | 2026-12-24 22:26:12 UTC |
| M24 | difftime: `/` by plain numbers goes on to arith; every other use of the four operators is refused | difftime page: "added or subtracted, and multiplied or divided by a numeric vector"; %%, %/%, ^ and a difftime as divisor aren't named | 2026-12-24 22:26:12 UTC |
| M25 | Time series: two with different tsp, or one shorter than the other operand: refusal | Arithmetic page, Value: allowed "only if the series are compatible", class and tsp of the series are used; it doesn't say what compatible means nor what a longer operand gives | 2026-12-24 22:26:12 UTC |

Corrected after the code (2026-12-24 22:29:56 UTC): in M21 the distance of case 176 (7 by 0.7) is 731 units, not 639, as computed by the code; the step is unchanged.
M19 to M21 narrow M15, M22 replaces M13 and the last sentence of M17; the older rows are left as they were written.

## Round 4

Written before the code of round 4 was begun. "Observed" is R 4.5.3 through `rcheck`; the programs are made by the named script in `rc/` (a sample of the answers is `observed.json`, run by test_observed.py).

| Step | What | Basis | Time |
|---|---|---|---|
| M26 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M27 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| M28 | attributes of `%%`, `%/%`, `/`, `^` for plain operands: from an operand as long as the result, the first having the last word; dim and dimnames replace names; a result of length 0 keeps only dim and dimnames of an operand of length 0; an array of length 1 beside something longer loses its dim, with a warning; a longer vector with any other array is an error | Observed, rc/d1.py, rc/e1.py. Arithmetic page, Value, for the first part | 2026-12-24 22:49:58 UTC |
| M29 | NULL is a vector of length 0 that takes the other's type | Observed, rc/e1.py | 2026-12-24 22:49:58 UTC |
| M30 | factor with one of the four: logical NA, as many as the longer operand has, with a warning | Observed, rc/e1.py, rc/d3.py; factor page (only == and !=) | 2026-12-24 22:49:58 UTC |
| M31 | Date and date-time beside anything without a method of its own: error. Replaces M23 | Observed, rc/d3.py, rc/e1.py; Ops.Date page | 2026-12-24 22:49:58 UTC |
| M32 | difftime: only `/` with a difftime on the left and numbers on the right; the class and the units of the left operand always stay, other attributes by M28; difftime / difftime and the rest are errors. Replaces M24 | Observed, rc/d3.py, rc/e1.py; difftime page. Reader, round 3, finding 1 | 2026-12-24 22:49:58 UTC |
| M33 | time series and a plain operand: error if the other is longer or the result has no elements; class and tsp of the series stay | Observed, rc/d1.py, rc/e1.py; ts page (at least one observation). Reader, round 3, finding 2 | 2026-12-24 22:49:58 UTC |
| M34 | two time series: common times only; different frequencies or phases: error; no common time: NULL with a warning. One common observation, or a matrix of series with other times: refusal (R puts a text of the call into the names). Replaces M25 [how near the times have to be: M111 to M113; note of round 15] | Observed, rc/e1.py, rc/d3.py; ts page ("align time axes") | 2026-12-24 22:49:58 UTC |
| M35 | data frame with a vector: the vector runs down the columns, recycled without a warning; with a list: one element per column; with a data frame of the same size: column by column; other size: error. Names and row names of the (first) data frame. Replaces the refusals of M18 | Observed, rc/e1.py, rc/d3.py | 2026-12-24 22:49:58 UTC |
| M36 | two operands with methods of different kinds: error beside a data frame, else refusal | Observed, rc/d3.py (R warns and mixes the attributes; which class wins differs from case to case, so we refuse) | 2026-12-24 22:49:58 UTC |
| S9 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| S10 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| S11 | signif, complex: both parts at the place that the larger part gives. Completed by S25 [citation put right 2026-12-25, round 14] | Observed, rc/e2.py (1.234+567.8i to 2 digits: 0+570i; -1+1.2e-16i: -1+0i) | 2026-12-24 22:49:58 UTC |
| S12 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| S13 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| R22 | OUT, see ANSWERS.md, after round 13, point 1 | | |
| R23 | round: a zero stays with its sign for every digits; NA in x or digits gives NA, else NaN in either gives NaN. For signif too; see R47, S25 [citation put right 2026-12-25, round 14] | Observed, rc/b2.py | 2026-12-24 22:49:58 UTC |
| R24 | round, signif of a data frame: digits run along the columns (misread, corrected by R26); a factor, text, Date or difftime column is an error; digits that don't fit the number of columns: refusal | Observed, rc/e2.py | 2026-12-24 22:49:58 UTC |
| R25 | round of a Date with several digits keeps the class; signif of a Date or a date-time: error; round of a date-time: refusal, it belongs to the part on dates. Replaces R21 in part | Observed, rc/e2.py; round.POSIXt page | 2026-12-24 22:49:58 UTC |
| D8 | (agrees with the first branch of `_Cdivd`, N1570 G.5.1: `denom == 0`, the sign of the real part c alone) zero divisor: the sign of its imaginary part doesn't matter. Replaces the refusal in D3 | Observed, rc/c1.py (all 2,401 pairs of 0, -0, 1, -2, Inf, -Inf, NaN parts) | 2026-12-24 22:49:58 UTC |
| D9 | (agrees with the second branch of `_Cdivd`, N1570 G.5.1, where a zero part of w adds a zero to the sum) infinite numerator, divisor with a zero part: as D4, a product with a zero part counts for nothing. Replaces D5 | Observed, rc/c1.py, same pairs | 2026-12-24 22:49:58 UTC |
| P16 | powers with an infinite or NaN part (base not 0): exp(w log z) with the product, the logarithm and the exponential of annex G. Replaces P7, P8, P14 | N1570 G.5.1 (product), G.6.3.1 (cexp), G.6.3.2 (clog), 7.3.8.2; observed, rc/c2.py: all 1,845 pairs, without annex G's recovery of infinities 220 fail | 2026-12-24 22:49:58 UTC |
| P17 | OUT, see ANSWERS.md, after round 13, point 5 | | |
| P18 | zero base: Inf and -Inf count as exponents above and below 0 | Observed, rc/c2.py | 2026-12-24 22:49:58 UTC |
| P19 | OUT, see ANSWERS.md, after round 13, point 5 | | |
| H7 | suffix L: a period is worth a warning if the number has no exponent, decimal or hexadecimal. Replaces H5 | Observed, rc/f1.py (1.0L, 0x1.0L warn; 1.0e2L, 1.5e1L, 0x1.0p0L, 0x1.8p2L don't) | 2026-12-24 22:49:58 UTC |

Refined after a first comparison, written after the first code of the step:

| Step | What | Basis | Time |
|---|---|---|---|
| M37 | OUT, see ANSWERS.md, after round 13, point 6 | | |
| P20 | exponent 1: the base itself, also with an infinite or NaN part | Observed, rc/c1.py, 48 pairs | 2026-12-24 22:53 UTC |
| M38 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M39 (withdrawn before hand-in) | with no elements, empty names stay: a second run showed that R drops them as often; M28 stands, the rest is in DIFFERENCES.md | Observed, rc/d1.py | 2026-12-24 22:57 UTC |
| S14 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| R26 (corrected 23:11 UTC, after the code) | round and signif of a data frame with several digits: they run down each column, not along the columns; more digits than rows: refusal | Observed, rc/h.R, rc/e2.py, rc/h2.py | 2026-12-24 23:04:41 UTC |
| R27 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| M40 | a list, whatever its class (difftime, ts, Date, POSIXct or another): no operand of the four operators: error. Closes a Python exception that the reader's round3.py showed for a list of class difftime | Observed, rc/i1.R | 2026-12-24 23:23:32 UTC |
| M41 | an attribute whose value is NULL counts as absent, in all functions here (an R value never has one; a value handed over by the program could) | Observed, rc/i2.R; found by test_odd_objects with other seeds | 2026-12-24 23:28:30 UTC |
| R28 | OUT, see ANSWERS.md, after round 13, point 1 | | |
| R29 | OUT, see ANSWERS.md, after round 13, point 1 | | |
| S15 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| R30 | OUT, see ANSWERS.md, after round 13, point 1 | | |
| S16 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| R28, note | OUT, see ANSWERS.md, after round 13, point 1 | | |

## Round 5

Written before the code of round 5 was begun. "Observed" as in round 4; the programs are made by rc/k1.py to rc/k7.py and rc/k9.py to rc/k11.py, the comparison after the code by rc/k8.py and rc/k12.py.

| Step | What | Basis | Time |
|---|---|---|---|
| S17 | OUT, see ANSWERS.md, after round 13, point 2 | | |
| S18 | OUT, see ANSWERS.md, after round 13, point 3 | | |
| M42 | two time series, a matrix among them: common times as in M34, the vector runs down every column. The result has class "ts", for a first operand with several columns c("mts", "ts", "matrix", "array"), its times, dim and column names, no other attribute. Two matrices of unlike column number: error | Observed, rc/k1.py, k6.py, k7.py (one column and several, equal and other times). Reader, round 4, finding 1. Replaces the refusal of M34 | 2026-12-25 00:11:06 UTC |
| M43 | its column names: text of the operand (the first, if it is a matrix, else the second), a period, and that operand's column name (its number where it has no column names; NA as "NA"); for one column the text alone. Two single series with one common time: the text of the first as name of the value. The text needs the operands of the call: from a helper not in TASK (`CALL_OPERANDS`); without it, or if the text is longer than 60 characters, has several lines or a brace: refusal | Observed, same programs. R divides texts longer than 60 characters, and blocks, into lines and repeats the lines in the names. The helper: TASK, "name what it should do" | 2026-12-25 00:11:06 UTC |
| M44 | two single series: the result has only class "ts" and its times; other classes and attributes of the operands go, also with equal times. Corrects M34, where they stayed silently | Observed, rc/k6.py (s4/s, s5/s, s4/s2) | 2026-12-25 00:11:06 UTC |
| M45 | a matrix of series and a series without a common time: refusal (R gives a matrix without rows); times without the class "ts" beside a series: refusal | Observed, rc/k6.py, k7.py (z/unclass(w) has other names than z/w) | 2026-12-25 00:11:06 UTC |
| M46 | a series beside a plain matrix without a row for each time: error (the step stood in the code without a row) | Observed, check/r4/tsmat.py (144 calls) and rc/d1.py; reader, round 4, finding 3 | 2026-12-25 00:11:06 UTC |
| M47 | OUT, see ANSWERS.md, after round 13, point 8 | | |
| M48 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M49 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M50 | data frame with an object of class "AsIs" (`I(x)`): as with the plain vector | Observed, rc/k3.py, k6.py | 2026-12-25 00:11:06 UTC |
| R31 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| R32 | columns of class "AsIs" and "ts" are rounded and keep their attributes; names inside a column go. Other classes stay refused: they may have a method we don't know of | Observed, rc/k3.py, k6.py | 2026-12-25 00:11:06 UTC |
| M51 | OUT, see ANSWERS.md, after round 13, point 6 | | |

Corrected after a first comparison (rc/k8.py), before the code was changed:

| Step | What | Basis | Time |
|---|---|---|---|
| M52 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M53 | OUT, see ANSWERS.md, after round 13, point 8 | | |
| M42, order | whether there is a common time is looked at before the number of columns | Observed, rc/k8.py series | 2026-12-25 00:16:41 UTC |
| M54 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M55 | completes M50: a data frame of one row beside one value of class "AsIs": every column gets that class | Observed, rc/k8.py frame (6 calls) against rc/k3.py (two rows: no class) | 2026-12-25 00:19:29 UTC |
| R33 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| M56 | narrows M42: the only common time of two series, if the later start lies after the earlier end in the last digits: refusal | Observed, rc/k8.py series seed 2: R finds no common time there | 2026-12-25 00:19:29 UTC |

## Round 6

Written before the code of round 6 was begun. "Observed" as before; the programs are made by rc/l1.py to rc/l4.py, the comparison after the code by rc/l5.py.

| Step | What | Basis | Time |
|---|---|---|---|
| M57 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M58 | a data frame without rows beside an empty vector or NULL: each column by the rules of its own, no rows. Factor: M83; no columns: M108 [citation put right 2026-12-25, round 14] | Observed, rc/l1.py ("zero", "zero2", "zero fresh"), rc/l4.py | 2026-12-25 01:16:45 UTC |
| M59 | operators on a data frame: every column meets its partner with all its attributes, by the rules for that pair. The result of the pair then becomes a column: with class "AsIs" (alone or among others) it stays whole; else names inside it go. Replaces the taking off of names before the pair, which had no row | Observed, rc/l2.py: 9 kinds of column against each other and against 20 other operands, 1 to 3 rows; rc/l3.py. Reader, round 5, finding 2 | 2026-12-25 01:16:45 UTC |
| M60 | the same, a result with dim and without class "AsIs": one dimension: a plain vector; two: one column for each column of the matrix, all other attributes go. Their names: the name of the data frame's column, a period and the matrix column's name, its number if the matrix has no column names, "V" and the number for an empty one, NA as "NA". A matrix of one column: its column name alone ("V1" if empty), without one the data frame's. More dimensions, or a class "table": refusal. Replaces the refusal "with a matrix in it" | Observed, rc/l3.py, rc/l4.py (matrices of 1 and 2 columns, with and without names, `tapply()`, `scale()`, `aggregate()`, a matrix of series) | 2026-12-25 01:16:45 UTC |
| M61 | the result of an operator on a data frame has names, row names and class "data.frame" and no other attribute (`na.omit(d) / 2` has no "na.action", a further class goes). round() and signif() keep all | Observed, rc/l4.py; found while looking for the cause of finding 1 elsewhere | 2026-12-25 01:16:45 UTC |
| M62 | the operand beside a data frame, for M35, M50, M55: one value meets every column as it is, with its attributes, an array of one element too (its warnings and errors come from M28, M102) [citation put right 2026-12-25, round 14]; several values are cut to the rows and lose all attributes. In a list the elements meet the columns as they are | Observed, rc/l2.py, rc/l3.py, rc/l4.py. Replaces the refusals for a 1x1 matrix and for list elements with attributes | 2026-12-25 01:16:45 UTC |
| M63 | two series in one row of two data frames: M43 without the name (M59 would take it off), so no text of the call is needed; a matrix of series among them: refusal | Observed, rc/l4.py; reader, round 5, remark 1 | 2026-12-25 01:16:45 UTC |
| R34 | round, signif of a data frame: a column that is a one-dimensional array loses its dimnames and keeps dim; a column of class "table" is rounded like one without class. With more digits than a column has values, a column keeps only its first values, as many as there are rows, and no attribute. Completes R32; more digits than values: now refused, R52 [citation put right 2026-12-25, round 14] | Observed, rc/l3.py, rc/l4.py; reader, round 5, remark 2 | 2026-12-25 01:16:45 UTC |

Corrected after a first comparison (rc/l5.py, 1,500 calls), before the code was changed:

| Step | What | Basis | Time |
|---|---|---|---|
| M64 | narrows M60: a result with dim and a class other than "AsIs": a matrix of series is divided as M60 says; everything else is refused (R leaves some whole and divides others) | Observed, rc/l5.py f6 seed 1: a one-dimensional "ts" or "mine" stays whole, a 1x1 "ts" is divided, a 1x1 "mine" stays whole; rc/l4.py for the matrix of series | 2026-12-25 01:18:40 UTC |
| M65 | narrows M59, M60: if the result for a column hasn't one value (or one row of a matrix) for each row of the data frame, refusal (R: error, or a data frame with more rows) | Observed, rc/l5.py f6 seed 1 (a factor or a difftime beside a matrix); rc/l4.py (an array of three dimensions under `I()`) | 2026-12-25 01:18:40 UTC |
| M66 | names inside a column go before the pair if neither it nor its partner has class "AsIs", so that M102 refuses less. Not needed since M102 leaves columns alone; taken out of the code, no result changes [citation put right 2026-12-25, round 14] | Derivation: M59 takes them off afterwards in any case, and no value depends on names | 2026-12-25 01:18:40 UTC |

## Round 7

Written before the code of round 7 was begun. "Observed" as before; the programs are made by rc/m1.py to rc/m3.py, the comparison after the code by rc/m4.py.

| Step | What | Basis | Time |
|---|---|---|---|
| M67 | completes M35, M62: a list beside a data frame has one element, which meets every column, or as many as there are columns; any other length is an error, 0 too, also for a data frame without rows. The going round of a shorter list, which had no row, is taken out. (A shorter **vector** does go round, without a warning: M35) | Observed, rc/m1.py: 1 to 4 columns by 0, 1, 2, 3, 4, 8 elements, both orders; vectors of 2 to 6 times the number of values beside them; reader, round 6, finding 1 (36 pairs) | 2026-12-25 02:32:33 UTC |
| M68 | the name of a result's column, completes M60: a data frame's column with an empty name gives a matrix's columns their own names or numbers without prefix ("k", "1"), one with the name NA the prefix "NA."; where only the empty name is left, refusal (R makes a name of the text of the values, `c(1.5, 2)`) | Observed, rc/m1.py, m2.py; reader, round 6, finding 2 | 2026-12-25 02:32:33 UTC |
| M69 | the same, if the data frame the names come from has no names at all (`unname(d)`): refusal. R gives a data frame without columns; before, ours gave columns with the name NA, without a row | Observed, rc/m1.py, m2.py; found while looking for finding 2 elsewhere | 2026-12-25 02:32:33 UTC |
| M70 | operators on a data frame without rows: the row names of the result are whole numbers (none of them), whatever kind they had; round() and signif() keep the kind | Observed, rc/m1.py; reader, round 6, remark 1 | 2026-12-25 02:32:33 UTC |
| M71 | a data frame without rows beside a matrix without rows and with at least one column: every column meets the whole matrix (then M60). A matrix with rows or without columns, arrays of other dimensions: refusal as before | Observed, rc/m1.py, m2.py. From the reader's list of refused inputs, 7 | 2026-12-25 02:32:33 UTC |
| M72 | replaces the refusal of M64 for a one-dimensional result of class "table" and no other: two columns, a factor of the labels and the values without attributes. Factor: levels are the different labels in the order they stand in, NA is no level; without labels A to Z, then A1 to Z1, A2 and so on. Their names: M68's prefix and the name of the dimension ("Var1" without one or if empty), and "Freq". A dimension's name that isn't a plain name of letters, digits, point and underscore, or is "Freq" or a reserved word: refusal (R changes some of them). Two dimensions or further classes: refusal | Observed, rc/m1.py, m2.py, m3.py (up to 60 values). From the reader's list, 5 | 2026-12-25 02:32:33 UTC |
| M73 | narrows M59: a result with a dim whose classes have "table" before "AsIs": refusal | Observed, rc/m2.py: R divides it if "table" stands first, keeps it whole if "AsIs" does | 2026-12-25 02:32:33 UTC |

Added after a first comparison (rc/m4.py, 3,000 calls), before the code was changed:

| Step | What | Basis | Time |
|---|---|---|---|
| M74 | operators on a data frame: if the result for a column is a vector with names, or an array of one dimension with labels, and one of them is NA: error, whatever its class, but not for a table that M72 divides, nor for a matrix. Narrows M66: names with an NA stay on until this is looked at. round() and signif() give a value | Observed, rc/m4.py l7 seed 1 (3 calls), rc/m5.py: 14 kinds of column in 6 calls each. Before, a plain or `tapply()` column with such a name gave a silent value | 2026-12-25 02:35:07 UTC |
| M75 | replaces M74: of the results for the columns, in order, the first that offers names without a repeated one decides; if one of these is NA and the result is no matrix: error. The others' names don't matter. Names are offered by a vector, by the labels of an array of one dimension that isn't a table to be divided (M72), and by the row names of a matrix, under `I()` too. As long as no name is NA, M66 holds unchanged; if one is, the names stay on in every column until this is decided | data.frame page, Details ("the row names are taken from the first component that has suitable names, for example a named vector or a matrix with rownames"); what is suitable: observed, rc/m6.py, 26 kinds of column before, after, alone, as partner; rc/m4.py l7 seed 5, f7 seeds 6 and 12 (M74 gave 23 wrong errors) | 2026-12-25 02:37:19 UTC |
| M75, matrices | the row names of a matrix decide even if one is repeated | Observed, rc/m6.py ("matrix twice", "I matrix twice") | 2026-12-25 02:37:33 UTC |
| R35 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| M75, empty names | a single empty name is not suitable either (a data frame of one row); of a vector's names some may be empty | Observed, rc/m7.py, first 7 calls; rc/m4.py l7 seed 17, f7 seed 7 | 2026-12-25 02:41:11 UTC |
| R36, M76 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| R37 | round, signif of a data frame with a difftime or date column whose values are logical or complex: refusal. With numbers it is the error of R18 | Observed, rc/m7.py: a value there (difftime), an error with numbers; rc/m4.py r7 seed 5 | 2026-12-25 02:41:11 UTC |

## Round 11

These rows were written after R had been asked and after the first code of their steps (2026-12-25 03:40 UTC), before the last comparison. "Observed" names programs whose text and answer are files in `asked/` (`A9` is asked/A9.R and asked/A9.out). The older rows that rest on R's answers have small programs there too: `asked/<row>-<n>.R`, listed in asked/rules.py and run against ours by test_asked.py.

| Step | What | Basis | Time |
|---|---|---|---|
| M77 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M43, texts | the operands' texts are taken from `deparse(call)` (a helper of TASK), if the call is one operation on two simple operands; else as before | Our own way; what R prints: B15, D2, M43-1 to -4 | 2026-12-25 03:40 UTC |
| M78 | OUT, see ANSWERS.md, after round 13, point 9 | | |
| M79 | replaces the refusal in M30: a factor without elements: as many NA as the longer operand has, none if both have none. Ordered factors: the same rule; an ordered factor beside a plain one are two kinds (M106) [citation put right 2026-12-25, round 14] | Observed, B9, B10, C3, M79-1 to -6 | 2026-12-25 03:40 UTC |
| M80 | OUT, see ANSWERS.md, after round 13, point 9 | | |
| M81 | OUT, see ANSWERS.md, after round 13, point 8 | | |
| M82 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M57, told | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M83 | replaces the refusal of M58: a factor among the columns of a data frame without rows: its result may have one element; if all columns then have the same number of elements that is the number of rows, numbered from 1, else error | Observed, A16, C7, F3, M83-1 to -3 | 2026-12-25 03:40 UTC |
| M84 | completes M50: an operand with any class without rules of its own, beside a data frame: several values lose the class, one value keeps it | Observed, A18, B11, M84-1 to -5 | 2026-12-25 03:40 UTC |
| M85 | completes M71: an empty array that isn't a matrix counts as an empty vector beside a data frame | Observed, H1x, M85-1 to -3 | 2026-12-25 03:40 UTC |
| S20 | OUT, see ANSWERS.md, after round 13, point 3 | | |
| R38 | completes R32: a column of class "noquote" is rounded and keeps its class | Observed, E4, F7, R38-1 | 2026-12-25 03:40 UTC |
| R39 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| R40 | narrows R25: round() of a date-time with a number other than 0, or not one value, as digits: error. Otherwise the refusal stays (names of units belong to the part on dates) | Observed, H2x, R40-1 to -3 | 2026-12-25 03:40 UTC |
| R41 | OUT, see ANSWERS.md, after round 13, point 4 | | |

## Round 12

Written after R was asked (asked/J1 to J8, K1 to K8, L1 to L3) and before the code of their steps. Older rows that these replace or narrow stand above unchanged.

| Step | What | Basis | Time |
|---|---|---|---|
| R42 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| S21 | OUT, see ANSWERS.md, after round 13, point 3 | | |
| S22 | OUT, see ANSWERS.md, after round 13, point 3 | | |
| M86 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M87 | columns made of an array of three dimensions or more: one for each place in the dimensions behind the first, the earlier ones running fastest. Without dimnames numbered through, as in M60. With dimnames: the labels of the place joined by points, a dimension without labels counts 1, 2, ...; a missing label makes the whole text "NA". With one such column its text alone is the name, as in M60 | Observed: J3, J4, K4 (empty), K8 (with rows) | 2026-12-25 04:29:53 UTC |
| M88 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M89 | the type of an operand beside a data frame is looked at by each column: a data frame of factors only takes text as well; a column of numbers makes the error, after the warnings of the factors before it. A list's elements may be empty or NULL | Observed: K2 (8 frames, 22 operands), L1 | 2026-12-25 04:29:53 UTC |
| M90 | replaces "simple operands" in "M43, texts": [citation put right 2026-12-25, round 14] the text of a call is split by precedence: ^ (from right to left), sign, sequence, %any%, * and /, + and - (from left to right). The operator split at must be the one called | Syntax page, Details; K7 (28 calls of two series) | 2026-12-25 04:29:53 UTC |
| M91 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M88, corrected | OUT, see ANSWERS.md, after round 13, point 10 | | |
| R43 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| R44 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| M86, one dimension | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M86, unequal numbers | OUT, see ANSWERS.md, after round 13, point 10 | | |
| R44, corrected | OUT, see ANSWERS.md, after round 13, point 4 | | |

## Round 13

Written after R was asked (asked/T1 to X4, asked/places.py) and before the code of their steps. Older rows that these replace or narrow stand above unchanged.

| Step | What | Basis | Time |
|---|---|---|---|
| M92 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M93 | OUT, see ANSWERS.md, after round 13, point 7 | | |
| M94 | replaces the refusal of M72 for unusual names of a table's dimension: a missing or empty name is "Var" and the number of the dimension, NA is "NA."; the names are made valid (X in front unless it starts with a letter or with a point that no digit follows; anything but letters, digits, point and underscore becomes a point; a point behind a reserved word), then "Freq" is added and equal ones get ".1", ".2", ..., the first number that gives a new name; names that were valid already are served first. Letters and digits beyond ASCII stay; combining marks and unassigned characters: refusal | make.names page, Details and the example c("", "X"); make.unique page, Details and example; observed: U6, V1, W2, X1 (42 characters, two places), X2 (20 triples; which dimension names meet these rules) | 2026-12-25 05:31:40 UTC |
| M95 | replaces the refusal of M72 for tables of two and more dimensions with class "table" only: a factor for each dimension, the first running fastest, then "Freq"; levels as in M72; one row for each cell. A table without cells is a matrix or array without its class (M60, M87). Further classes: refusal | Observed: U5, W2, W3, W4 | 2026-12-25 05:31:40 UTC |
| M96 | OUT, see ANSWERS.md, after round 13, point 10 | | |
| R45 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| R46 | OUT, see ANSWERS.md, after round 13, point 4 | | |
| M97 | OUT, see ANSWERS.md, after round 13, point 9 | | |
| M96, one row | OUT, see ANSWERS.md, after round 13, point 10 | | |
| M92, note | OUT, see ANSWERS.md, after round 13, point 7 | | |

## Round 14

Written before the code of round 14, from ANSWERS.md ("After round 13", points 1 to 10), CASES.md, the pages in check/pages and derivations. R was not asked about any of them. "Point k" is that text.

| Step | What | Basis | Time |
|---|---|---|---|
| R47 | round, whole places p > 0, any number of them: k = floor(x 10^p) in whole numbers, L and H the doubles nearest to k/10^p and (k+1)/10^p; the one with the smaller exact distance to x, at equal distance the one of the even k. No limit at 308 | Point 1; R1, R2; Round page, Details; cases 47 to 49, 52 to 56. Beyond 1074 places x itself (R4) | 2026-12-25 06:42:49 UTC |
| R48 | round, p < 0: k = floor(x / 10^-p); the multiples k and k+1 of 10^-p themselves are compared with x, a tie to the even one, and the winner is rounded once. A winner beyond the largest double gives way to k (R6). Below -308 places this gives 0, as 10^309 / 2 is more than any double | Point 1; Round page ("rounding to a power of ten"); cases 34, 38, 39, 57; derivation: max < 1.8e308 < 5e308 | 2026-12-25 06:42:49 UTC |
| R49 | a result zero has the sign of x at every number of places | Point 1; R8; cases 42, 43 (the last lines of 42 and 28 have it otherwise and are withdrawn) | 2026-12-25 06:42:49 UTC |
| R50 | digits: floor(d + 1/2) in whole numbers | Point 1 ("a half upwards, decided exactly; no other limit"); cases 35, 50 | 2026-12-25 06:42:49 UTC |
| R51 | margin of the fast path, p between -22 and 22, y = the double x 10^p < 2^49. With u = 2^-53: the true t = x 10^p is within u y of y. For p > 0 the scaled candidates L 10^p and H 10^p are within u(k+1) of k and k+1, so their middle is within u(y+1) of k + 1/2. If y is more than u(2y+1) from k + 1/2 the nearer one is known; asked for is 2^-50 (y+1), four times as much, which also covers the rounding of the margin itself. Then k/10^p (k 10^-p) is one operation on exact numbers and so the wanted double. Products below the normal range err by at most 2^-1075, far inside. If t < k = y, the winner k is the upper candidate and the same. Nearer to the middle: R47, R48 | Derivation; IEEE 754 | 2026-12-25 06:42:49 UTC |
| S23 | OUT for good (round 18; it was IN again as S33 in round 17). signif, real numbers: the shortest decimal that reads back as x, to the wanted figures, a tie to the even figure, then rounded once; for every size [OUT: replaced by S27 to S30; note of round 16] | Point 2; S1, S6; cases 44 to 46, 58 to 61 | 2026-12-25 06:42:49 UTC |
| S24 | (what is said of more than 22 digits isn't needed since round 17: x stays from 17 on, S8) digits of signif: R50, then brought into 1 to 22, -Inf as 1. More than 22, however large, Inf too: a real x stays as it is; for a complex x they are 22 [until the join of round 16 they were 22 for a real x too] | Round page ("recognized values of digits are 1...22"); cases 28, 45. Decided by the project: with more than 22 digits x stays, `signif(58.154014089152525, 30)` is x, as in R. Observed: 1,600 calls of the second reader with 23 to 100 digits and 100 others with 23 to 100, all x; from both sides, 60 numbers with 22, 22.4, 22.49, 22.5, 22.6 and 23 digits: S27 up to 22.49, x from 22.5 on. R gives x up to 2147483647 digits and for Inf, but from 2147483648 on one figure: `signif(2.5, 1e10)` is 2 there, 2.5 here. Withdrawn: the lines of case 25 with 2147483648 and 1e10 | 2026-12-25 |
| S25 | OUT, replaced by S34 (round 17), which S38 replaces in round 18. signif, complex: the place of the wanted last figure in the shortest decimal of the larger finite part; both finite parts are rounded there by R47, R48; a part that isn't finite stays. Missing digits first: NA gives NA, NaN gives NaN in both parts [stands. It is not the rule of S27: decided by the project: complex numbers keep their rule, `signif(2.345+0i, 3)` is 2.35+0i, as in R; so the place still comes from the shortest decimal and the parts follow round(); note of round 16] | Point 2; S11, R23 | 2026-12-25 06:42:49 UTC |
| S26 | digits beside a complex x: a vector of plain numbers without a class; anything else (text, factor, list, complex, dates, functions): refusal | Point 3; TASK, Not known 4 | 2026-12-25 06:42:49 UTC |
| R52 | round, signif of a data frame: digits run down each column; more digits than rows, or a column with fewer values than digits: refusal; one digit fits a data frame without rows, as nothing is rounded. A column with one dimension loses its dimnames | Point 4; R26 | 2026-12-25 06:42:49 UTC |
| R53 | a Date or time difference with fewer values than digits; a time difference with a further class, in the four operators too: refusal | Point 4 | 2026-12-25 06:42:49 UTC |
| R54 | a complex vector without elements keeps its attributes | Point 4; R16; case 27 | 2026-12-25 06:42:49 UTC |
| P21 | powers with a part that isn't finite: P16 for every exponent but 0 (P1) and 1 (P20), whole ones too | Point 5; N1570 G.5.1, G.6.3.1, G.6.3.2 | 2026-12-25 06:42:49 UTC |
| P22 (only the sign of the logarithm is needed: beside an exponent with an infinite or NaN part its size changes nothing) | the logarithm in P21, for a finite base: from the exact x^2+y^2 (P15), so that a base near modulus 1 or near the largest double has the right sign and a finite value | Derivation: the double hypot is 1 for 1+1e-9i and Inf for 1.7e308 (1+i), where log of the modulus is above 0 and finite. (Added after a test, 2026-12-25: a logarithm too small for a double counts as the smallest one of its sign) | 2026-12-25 06:42:49 UTC |
| P23 | NA to a whole power from -65536 to 65536 other than 0 is NA; to a larger whole power, of either sign, and to one that isn't whole NaN+NaNi [the bound observed 2026-12-26: 65535, 65536, 65537, 70000, 1e5, 100001, 2147483647, 1e10, 2^53 and 1e300, both signs, for `NA_complex_`, `c(1i, NA)`, `NA+0i`, a real NA with a complex exponent, and numbers with one missing part]; a number to a missing power: case 89 for the base 0, else NaN+NaNi | Point 5; cases 86, 87, 89 | 2026-12-25 06:42:49 UTC |
| M98 | %/% is the floor of the exact quotient, %% is x - y floor(x/y); each rounded once at the end, at any size. A zero remainder is +0 | Point 6; Arithmetic page, Value; cases 153, 155, 163, 168, 176, 177 | 2026-12-25 06:42:49 UTC |
| M99 | %% computed as r = fmod(x, y), then r + y if r and y have unlike signs. Proof: x = n y + r with n the quotient cut towards 0 and r exact (N1570 F.10.7.1). If r is 0 the quotient is whole. If r and y have the same sign the quotient is positive or whole and n is its floor. Else it is negative and not whole, the floor is n - 1 and the remainder r + y, which IEEE addition rounds once. So a tiny x of the other sign gives y | Derivation; N1570 F.10.7.1 | 2026-12-25 06:42:49 UTC |
| M100 | %/% computed from q, the double nearest to x/y: if abs(q) < 2^52 and q is not whole, floor(q). Proof: with k < q < k+1 and k, k+1 doubles, a true quotient <= k would round to at most k, one >= k+1 to at least k+1; so its floor is k. In all other cases whole numbers: with x = a/b, y = c/d the floor of ad / bc | Derivation; rounding keeps order (IEEE 754) | 2026-12-25 06:42:49 UTC |
| M101 | overflow: if the double x/y is infinite %/% gives it and %% NaN; the warning of M4 as before | Point 6; M4, M5; cases 161, 162, 175 | 2026-12-25 06:42:49 UTC |
| M102 (now M116) | a longer operand with names beside an array of one element: refusal, all four operators, both orders, for factors too; without names, and inside a data frame, the value with the warning of M28 | Point 7 | 2026-12-25 06:42:49 UTC |
| M103 | a result without elements: names from the first operand if it has no elements (none if it has no names), else from the second if that has none; dim and dimnames as in M28 and then no names; no other attribute | Point 8; Arithmetic page, Value ("Names will be copied from the first if it is the same length as the answer, otherwise from the second if that is") | 2026-12-25 06:42:49 UTC |
| M104 | two series without a common time, one a matrix: refusal | Point 8; M45 | 2026-12-25 06:42:49 UTC |
| M105 | the warnings of a call are held back until its value is there; if it ends in an error or a refusal they are dropped. Replaces the order named in M89 | Point 9 | 2026-12-25 06:42:49 UTC |
| M106 | two operands with rules of different kinds: error if one is a data frame or a list, else refusal | Point 9 | 2026-12-25 06:42:49 UTC |
| M107 | operators on a data frame: rows of a result = its first extent, a table of cells one for each cell. The greatest number counts; a smaller one that divides it is repeated if the column is plain or of a table, else error; 0 divides nothing. Replaces M65 | Point 10; data.frame page ("recycled a whole number of times") | 2026-12-25 06:42:49 UTC |
| M108 | the same number of rows as before: the row names stay (M70 for none). Another number: 1, 2, ... if there were no rows; refusal if the row names were 1, 2, ... or there was one row; else error. Without columns or names: 1, 2, ... or none: refusal if there are rows, else they stay | Point 10; M69, M70 | 2026-12-25 06:42:49 UTC |
| M109 | the first names on offer (M75) belong to a column that is repeated: they are dropped with a warning | Point 10; data.frame page, on row.names | 2026-12-25 06:42:49 UTC |
| M110 | clears up M71 and M85 beside M87 (the code is older than this row): an array without elements beside a data frame keeps its dim and dimnames: with one dimension it works like an empty vector (M85), with more it gives one column for each place behind the first dimension (M60, M87), and its first extent is the number of rows (M107), also if it has rows but no columns | Point 10 ("the first extent of each result"); M85-1 to -3, M87-1 to -5 in asked/ | 2026-12-25 06:51:35 UTC |

## Round 15

Written before the code of round 15. Finding numbers are those of check/report-14.md.

| Step | What | Basis | Time |
|---|---|---|---|
| R55 | round, R47 worked out faster (finding 3): the distances x - L and H - x are taken as differences of doubles where x <= 2 L and H <= 2 x, else in fractions as before. Proof: x is a double and lies between k/10^p and (k+1)/10^p, and rounding keeps order, so L <= x <= H; by Sterbenz' lemma the difference of two doubles that are at most a factor 2 apart is exact; so the two differences are the distances themselves and their comparison is exact. k comes from whole numbers as in R47. If k < 2^53 and p <= 22, k/10^p is one division of two exact doubles, else the rounded quotient of whole numbers. No value changes | Derivation; IEEE 754; Sterbenz' lemma as in DESIGN 1 | 2026-12-25 07:18:34 UTC |
| R56 | round, 1 to 308 places: if the double x 10^p is below 1/4 the result is a zero with the sign of x. Proof: 10^p and the product are each wrong by less than 2^-50 of themselves (or the product by 2^-1074 at most), so x < 0.26 x 10^-p; the candidates are 0 and the double nearest to 10^-p, which is more than 0.99 x 10^-p; 0 is nearer | Derivation; R47, R49 | 2026-12-25 07:19:30 UTC |
| M111 | two time series (finding 2), frequencies: equal ones go on. They differ by 2e-5 or more: error. Less, but not equal: refusal. Replaces the limit 1e-3 that had no row | Observed: asked15/s1, s4 (frequencies 1, 4, 12, 0.2 and others; error from 2e-5 on, both signs); ts page, ts.eps, and options page (default 1e-05): frequencies nearer than that count as equal, but the page doesn't say which one the result has | 2026-12-25 07:18:34 UTC |
| M112 | their times: let off be the distance of (start b - start a) x frequency from the nearest whole number. off no more than 2^-44 x the largest time x frequency, and no more than 1e-6: the same times. off more than 1e-5 (or than the first limit, if that is larger): error. Between: refusal. The result has the later start and the earlier end. Reasons: a time is worked out by rounded operations, each wrong by at most 2^-53 of it; 2^-44 leaves room for 512 of them, so a series by month or hour whose times were added up still counts; and the two starts then differ from the 13th digit on only, so it hardly matters which is taken. Beyond that the start would be visible, and which one R takes follows no rule I can name (2001 beside 2001.0000001: 2001 with frequency 1, 2001.0000001 with 0.2). Replaces the limits 1e-6 and 1e-3 that had no row | Derivation (first limit); observed: asked15/s1, s2, s4 (the same times up to 1e-6 of a step, error from 1e-5 on, frequencies 0.2 to 365.25) | 2026-12-25 07:18:34 UTC |
| M113 | a series whose (end - start) x frequency is farther than 1e-5 from a whole number, or not finite: refusal | ts page: ts.eps "is also used to check consistency of end - start, frequency, and the length"; options page: 1e-05 | 2026-12-25 07:18:34 UTC |
| M114 | narrows M111: frequencies that differ by no more than 2^-44 of themselves count as equal, and the result has the first operand's. Reason as in M112: a frequency worked out from deltat = 1/52 is off in the last digit | ts page (frequencies nearer than ts.eps are considered equal); derivation as in M112; observed: asked15/s4, kind deltat, seeds 1 to 3 | 2026-12-25 07:23:26 UTC |

M111 to M113 were written after asked15/s1 and s2 and before their code; s4 was named in them and in M114 as the check to come, and was run after the code (seeds 1 to 3, 600 pairs each: no other value). The code of R55 was timed before and after.

## Round 16

The rule of `signif()` for real numbers. Decided by the project: it follows S27, as that is what R prints for ordinary numbers (`signif(2.345, 3)` is 2.35, where S23 had 2.34). Written after the programs asked16/s1 to s3 were run on a trial of the rule outside edges.py, and before the code of edges.py was changed.

| Step | What | Basis | Time |
|---|---|---|---|
| S27 | OUT, replaced by S33 (round 17). signif, real numbers, in place of S23. With p = digits - 1 - floor(log10(abs(x))): for p >= 0 the double abs(x) * 10^p, for p < 0 the double abs(x) / 10^-p; k = the whole number nearest to it, a tie to the even one; result k / 10^p, or k * 10^-p, with the sign of x. 10^|p| is the double nearest to that power, and each of the operations is one of IEEE 754 doubles | Decided by the project, see above. Observed: check/work/ties.cases.json, 4,500 calls, all agree (S23 failed in 13); asked16/s1 to s4: with p from -27 to 27 every call agrees but 3 ties of 26,024 and a few last digits at 16 and more digits, 1 in these calls and 2 more that the second reader found (DIFFERENCES.md names all six) [wording put right at the join]. From both sides: 2.345 to 3 digits is 2.35 and 0.07755 to 3 is 0.0775, where S23 had 2.34 and 0.0776. That the last step is a division of doubles, not the decimal k/10^p rounded once, is fixed by asked16/s2, p 23 to 27 and -23 to -27: 1,000 calls agree, the other reading fails in 312. Cases 44 to 46, 58 to 61 | 2026-12-25 21:36:07 UTC |
| S28 | OUT, replaced by S33 (round 17). signif, p of 309 and more: 10^p is beyond the doubles, so the rule can't be followed as it is written. abs(x) * 10^p is then worked out in whole numbers and rounded to a double once, and k / 10^p likewise; k as in S27. This concerns abs(x) below 10^(digits - 309) only. p < -308 doesn't occur, as floor(log10(abs(x))) is 308 at most | Derivation: a product or quotient of IEEE 754 is the exact one rounded once; the same is asked for here with the exact 10^p in place of a double that doesn't exist. Not taken from R, whose values differ in the last digits (asked16/s1; DIFFERENCES.md) | 2026-12-25 21:36:07 UTC |
| S29 | OUT, replaced by S33 and S35 (round 17). signif beside a power of ten: log10 is taken as the double the function gives, not put right. Just below 10^e it may be e itself; x then keeps one figure less than wanted. This happens only where x is nearer to 10^e than log10 can tell, some 1e-15 of x for everyday sizes and 1e-13 near 1e300, so it shows with 14 and more digits only | Observed from both sides, asked16/s2, seed 1611, the two kinds below a power of ten: 1,500 calls all agree so, 126 don't if the place is put right. 99999.99999999994 to 15 digits is 1e5 (log10 gives 5), 99999.9999999999 to 15 stays (log10 gives 4.999...) | 2026-12-25 21:36:07 UTC |
| S30 | OUT, replaced by S8, which is right again with S33 (round 17). signif, 16 to 22 digits: S27 like any other number of digits, in place of S8. x may change in its last digit where S27 rounds twice | Observed: asked16/s1, kinds 16 digits and 17 to 22 digits (500 each) and asked16/s2, seed 1611, just below a power of ten, 17 to 22 digits (750): all agree; in 87 of the 750 R doesn't give x, as S8 would. Of all calls with 16 to 22 digits and up to 27 places 3 are known that differ, each in the last digit: `signif(4.668043416083274, 21)` is x here, 4.6680434160832736 in R; 24,000 of the second reader agree. More than 22 digits: S24 [wording put right at the join] | 2026-12-25 21:36:07 UTC |
| S31 | OUT, replaced by S4, which says the same without it (round 17). signif, completes S4 under S27: if k * 10^-p is no double, (k - 1) * 10^-p; if that is none either (16 digits and more, where the steps are finer than the doubles), the largest double | S4's definition: the nearest of the numbers that can be given. Observed beside it: asked16/top, `signif(1.7976e308, 1:17)` and the largest double with 1:22 digits: R's values are finite everywhere, 17, 179, ... times a power of ten and the largest double itself for 22 digits | 2026-12-25 21:36:45 UTC |

asked16/s4 (the finished edges.py against R, seeds 1631 and 1632) was run after the code, as a check.

## At the join

| Step | What | Basis | Time |
|---|---|---|---|
| P24 | `/` and `^` where a complex operand has one missing part: refusal where R shows that the other part of the result is defined, or NaN (`_shows_parts`: a part that is NaN or infinite beside it, a zero divisor, an exponent 1, a base 0 or infinite); else the result is missing. `round()` and `signif()` of such a number: refusal | observed: the 540 programs of `../arithmetic/BASIS.md`, row 71: no other value | 2026-12-25 |
| P23, completed | `0i ^ NA`: the real part is missing, the imaginary part 0 | observed, same programs | 2026-12-25 |
| S32 (S27 at the join, until round 16) | OUT: a shorter way to S23, which is OUT itself | | |
| M115 | whole numbers `%%` and `%/%` by one whole number other than 0: M10 in one loop | arranged our own way, for the time | 2026-12-25 |
| M111, M112, M113 | the limit of `ts.eps` is taken from `options(ts.eps = )` | decision on question 24; options page | 2026-12-25 |
| H1 to H7 | `read_number()` isn't in Rill: a program's numbers are read by `lex.py` and `as.numeric()`'s by `access.py`, by the same rule (the nearest double, rounded once, below the normal range too) | IEEE 754-2019, 5.12.2 and 5.12.3; the tests of H1 to H7 run on `lex.py` | 2026-12-25 |
| M116 | replaces the refusal of M102, for `/`, `^`, `%%`, `%/%`: names of a longer vector beside an array of one element by the rule of `../arithmetic/` (its rows 58 and 76, `names_stay()`); a factor's result has none; a time difference and a time series keep them beside a complex array only. Inside a data frame as before | decision after the join; observed: factors 4 programs, time differences and series 360 | 2026-12-25 |
| M117 | one sentence for an event that every operator has, the one that R prints for `+`: lengths that don't fit, an operand that is no number, arrays with other extents, a vector longer than the array, an array of one element, a series shorter than the vector. They stand in `lib/_rill/elementwise.py` | decision after the join; observed: 490 programs, each operator with the same 70 pairs of operands | 2026-12-25 |
| R57 | the size of R48 against R: exact ties at -5, -9, -11, -15, -17 and -18 digits, and numbers written as ties at -20 to -22, go another way in R for part of the values; at -1 to -4, -6 to -8, -10, -12 to -14 and -16 all agree. The rule stays: an exact tie goes to the even digit | decided by the project: the help page's "round to even when rounding off a 5" holds for ties that are exact, as whole numbers are: `round(250000, -5)` is 2e+05, R 4.5.3 prints 3e+05. Observed: 35,200 values, the first 1,600 ties for each of -1 to -22 digits; `test_joined.py` holds R's side and ours, DIFFERENCES.md the shares | 2026-12-26 |
| P25 | a plain NA (real, or complex with the imaginary part 0) beside a complex number. `NA / y`: the real part is missing and the imaginary part NaN for y = 0; NaN and missing if y has a NaN or two infinite parts; else missing. `x / NA`: NaN+NaNi if the imaginary part of x is NaN; missing and NaN if the real part is; else missing. `NA^1` and `0^NA`: the real part is missing, the imaginary part 0; other powers by P23. `round()` and `signif()` leave a plain NA as it is, `round(NA, NA)` is missing altogether. Replaces the refusal of P24 for these; another number with one missing part stays refused | observed: 2,138 programs (`NA`, `NA_integer_`, `NA_real_`, `as.complex(NA)`, `c(1i, NA)[2]`, `NA_complex_` beside 0, 1, whole, infinite and NaN numbers and numbers with one missing part, both orders, each part printed): no other value than R's; refused are other numbers with one missing part, and `+ - *` where NA meets NaN | 2026-12-26 |
| P26 | z / w and z^2 by pairs of doubles: products split by Dekker's method, sums by Knuth's two-sum; the result only if both ends of the bound for the error round to the same double, else D1 and P2. w with one part 0: one division for each part | Dekker, "A floating-point technique for extending the available precision", 1971; Knuth, TAOCP 2, 4.2.2; bound: DESIGN 3. No value changes: `test_joined.py` compares it with D1 and P2 | 2026-12-26 |
| P27 | exp(w log z) in whole numbers, units of 2^-160: log z from the doubles of `math.log` and `math.atan2`, made exact by one or more steps log z = l + log(z / exp(l)); exp by halving 7 times, the series, and squaring; pi and log 2 by the series of atan and artanh (P5; log 2 = 2 artanh(1/3)). Result as in P26, else again with twice the places | Derivation and bound: DESIGN 4; DLMF 4.2.19 (exp), 4.6.1 (log(1+z)), 4.24.3, 4.38.5 (atan, artanh). No value changes: `test_joined.py` compares it with the author's way by decimals (`by_decimals.py`) | 2026-12-26 |
| P28 | in place of P10: an exponent of any size is answered, with as many more places as its size takes | decided by the project: the big exponents are answered if the exact value is in reach in little code. `(0.6+0.8i)^1e8` is 0.09437934-0.9955363i, as in R 4.5.3. From about 1e7 on R's last printed digit can differ, from about 1e15 on all digits: `0.85^1e16i` is 0.2676598-0.9635135i, R prints -0.08584498-0.9963085i. Observed: 600 powers with exponents from 1e7 to 1e17 | 2026-12-26 |
| M118 | a factor beside a data frame: "non-numeric argument to binary operator"; beside a time difference or a time series: refusal; beside NULL: M79. The same for ordered factors, for all seven operators, `+ - *` included | M36, M106; the message observed: 1,177 programs with a factor on one side. Beside a time difference R warns, does the arithmetic on the codes and mixes the attributes | 2026-12-26 |
| M120 | a difference of Dates that hold complex numbers, by `-` and `difftime()`: both parts in seconds, then in the unit, for `units = "auto"` chosen by the modulus. A number whose part is infinite or NaN: refusal, R's result has a NaN part. `diff()` and `seq()` of such Dates: refusal | observed: 1,255 programs with eleven kinds of complex Dates on both sides, all units; `as.Date("2024-03-01") + 1i - as.Date("2024-02-01")` prints `Time difference of 29+1i days` | 2026-12-26 |
| M119 | the order in which `round()` and `signif()` evaluate their arguments: as written (`round(digits = b(), x = a())` runs b first) | observed as in row 78 of `../arithmetic/BASIS.md` | 2026-12-26 |

## Round 17

The rule of `signif()` once more. Decided by the project: an order of rounding steps whose only reason is that R's digits come out so doesn't stay. S27, S29 and S30 were of that kind, S28 and S31 only served them. The rule now has a reason of its own and is the same for every size, for real numbers and for the parts of complex ones. The rows were written after the first code of their steps, R wasn't asked, and what R gives in DIFFERENCES.md is from the earlier rounds.

| Step | What | Basis | Time |
|---|---|---|---|
| S33 | OUT, replaced by S37 (round 18). signif, real numbers: the shortest decimal that reads back as x (of several the nearest to x), to the wanted number of figures, a tie to the even figure; the result is the double nearest to that decimal, rounded once. No result is infinite: S4 | Our own choice. What a person sees of a number, and mostly what was typed, is its shortest decimal, so the figures that are counted and the tie are those of the number as it is read; the help page asks for "the specified number of significant digits" and for a 5 to go to the even digit. It follows that `signif(x, n)` is x wherever x is written with n figures or fewer, at any size (`signif(1.380649e-23, 3) == 1.38e-23` is TRUE), and that 17 or more digits give x (S8) | 2026-12-27 20:22 UTC |
| S34 | OUT, replaced by S38 (round 18). signif, complex: the place of the last figure wanted is that of the larger of the two finite parts, counted in its shortest decimal; both finite parts are rounded to that place as in S33, so a complex number with one part 0 goes as the real number does. A part that isn't finite stays; missing digits as in S25 | Round page, Details: complex numbers are rounded to the number of digits "in the larger of the components"; S33 for the rounding | 2026-12-27 20:22 UTC |
| S35 | OUT, replaced by S39 (round 18). S33 worked out by one multiplication or division, for x from 1e-22 to below 1e22 and a place p between -22 and 22. The power of ten 10^e at or below x: from floor(log10(x)), put right by comparing x with the doubles nearest to 10^e and 10^(e+1); as rounding keeps order, and the shortest decimal of the double nearest to 10^e is 10^e, x is at or above that double exactly if its shortest decimal is at or above 10^e. Then y = the double x 10^p as in R51. The shortest decimal differs from x by at most half a unit in the last place, which is no more than 2^-53 of x, so the exact shortest decimal times 10^p is within 2^-52 y (1 + 2^-53) of y; the margin asked for, 2^-50 (y + 1), is four times as much. Beyond it k is known, and k / 10^p or k 10^-p is one operation on exact numbers. Else the digits themselves | Derivation; IEEE 754. `test_own.py` compares it with S33 worked out in fractions, beside every power of ten and beside the middle | 2026-12-27 20:22 UTC |
| P29 | z^k for a whole k and a z of which one part is a zero: a part of the result that is exactly 0 has the sign that it has beside z on the side which z's zero tells: the sign of the derivative k z^(k-1) times that small step. z^1 is z itself, whatever z is. Completes D2, by which every exact zero was +0: `(z^1)^0.5` for z = -4 - 0i was 2i and is -2i | N1570 7.3.3: the sign of a zero tells the two sides of a branch cut from each other; and conj(z)^k = conj(z^k). Derivation: the first-order term of (z + h)^k. 1+0i stays 1+0i (P13) | 2026-12-27 20:22 UTC |
| P30 | an infinite base without a NaN part to a finite real power w > 0: the direction of the exact power, w times the direction of the base (the eighth turns that annex G's atan2 has for infinite parts); a part that this direction leaves on an axis is NaN, the other parts are infinite with their sign. w < 0: 0. In place of P21 for these, which gave Inf+NaNi for every one, a wrong sign for `(-Inf+0i)^3` | Derivation: arg(z^w) = w arg(z), worked out in whole numbers. N1570 G.6.3.2 for the directions; an infinite sign that isn't known would not have to be this one | 2026-12-27 20:25 UTC |
| M121 | a method that the program itself defines for the class of an operand, `Ops.AsIs` or `+.AsIs` (`Summary.`, `Math.`), isn't called by the functions of `../arithmetic/` and of this part yet: refused in words, for every class, Dates, factors and tables included | groupGeneric page: such a method comes first; Rill has no S3 methods of a program's own yet | 2026-12-27 20:22 UTC |
| M122 | a result with a matrix as one column of a data frame (M60 under `I()`): refused by `joined.py`, as `print()` and Rill's other functions on data frames read such a column as a vector | arrangement of the join | 2026-12-27 20:22 UTC |
| P31 | a complex number with one missing part, divided by zero: part by part, as D8 divides; to the power 1: the number itself (P29). Both were refused by P24, which stays for the others | D8 and P29: neither step mixes the two parts, so the part that isn't missing is defined. `complex(real = NA, imaginary = 1) / 0` has the imaginary part Inf | 2026-12-27 20:55 UTC |
| S36 | `round()` and `signif()` with several digits: one rule is made for each number of figures, not for each value of `digits`; there are at most 1,501 for `round()` and 22 for `signif()` | R50, S2: what the whole number nearest to `digits` says is the rule. Arrangement, for the memory; no value changes | 2026-12-27 20:55 UTC |

**Looked through for the same kind** (a step, an order or a last digit that stands only because R's numbers come out so), all rows of this file and of `../arithmetic/`:
- Taken out: S27 to S31, S25, and `../arithmetic/` 60; in round 18 also S33 to S35.
- Division, powers, `%%`, `%/%`: exact formulas, rounded once (D1, P2, P3, M98 to M100); none rests on R's digits, and where R's differ DIFFERENCES.md says so.
- `round()`, R47: the nearer of the two doubles that can be given, a tie to the even figure: stays, a rule with a reason.
- A number that isn't whole as `digits` (R50, S2) goes to the nearest whole, a half upwards: the page doesn't say it, the cases show it, and it is how a half is mostly rounded.
- Observed only, and no digit of a result: which of NA and NaN comes out (M9, P9, P23 with its bound 65536, P25), when `%%` warns (M4, 2^63), from which difference on two series are an error rather than a refusal (M111, M112), the order of errors and warnings, names and other attributes.

## Round 18

The rule of `signif()` as R's public help page states it. S33 counted the figures of the printed decimal and took a 5 written at its end for a tie. The page says otherwise in two places, so S33 to S35 are OUT. S27 doesn't come back, though it is nearer to what R prints: its only reason was that. R wasn't asked for this round; what R gives in DIFFERENCES.md is from the earlier rounds.

| Step | What | Basis | Time |
|---|---|---|---|
| S37 | signif, real numbers: round() of x to n - ceiling(log10(abs(x))) places, by R47 and R48 as they are, with no rule of its own. The logarithm is that of the number as it is held, taken exactly: with 10^k <= abs(x) < 10^(k+1) the place is n - 1 - k. At an exact power of ten the page's count gives one place more; both give x, as x is a multiple of either place. No result is infinite: R6 | Round page, Details: "for numeric x, signif(x, dig) is the same as round(x, dig - ceiling(log10(abs(x))))", and the rule for a 5 applies to the represented number and not to the printed one. `signif(2.345, 3)` is `round(2.345, 2)`, 2.35. S8 follows: of 17 figures the decimal nearest to x reads back as x, so one of the two numbers of R47, or the winner of R48, is x itself | 2026-12-27 21:43 UTC |
| S38 | signif, complex: both finite parts by round() to the place where the larger one has its n-th figure, n - 1 - k with k as in S37; a part that isn't finite stays. n is 1 to 22 (S24); missing digits first: NA gives NA, NaN gives NaN in both parts. So a complex number with one part 0 goes as the real number does. At an exact power of ten the figures are counted, `signif(1000+6i, 3)` is 1000+10i: here the two counts of S37 would differ in the smaller part | Round page, Details: complex numbers are rounded to the number of digits "in the larger of the components"; S37 for the rounding; R23 for missing digits | 2026-12-27 21:43 UTC |
| S39 | S37 worked out by one multiplication or division, for x from 1e-22 to below 1e22 and a place p between -22 and 22: k from floor(log10(x)), put right by comparing x with the doubles nearest to 10^k and 10^(k+1). That is exact but for x = the double nearest to 10^k where it lies below 10^k: there k is one too large. The result is x with either place: 10^k is a multiple of both, its nearest double is x, at distance 0. Then the fast path of `round()` with its margin (R51), whose proof is for the same two candidates. Else k is found in whole numbers and `round()`'s own function is called | Derivation; R51; IEEE 754. `test_own.py` compares it with the page's formula worked out in fractions, beside every power of ten and beside the middle | 2026-12-27 21:43 UTC |

A tibble's numbers are shown as before, by `_signif()` of `lib/_rill/tibble.py`: the figures of the shortest decimal, a 5 to the even one. That is a rule for showing a number as one reads it, not `signif()`; so `as_tibble(mtcars)` shows 3.215 as 3.22, as R does. 200,000 numbers gave the same figures as with the former code.
