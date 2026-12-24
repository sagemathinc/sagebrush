# Basis of each step

2026-12-24, times in UTC. "Page" is the help page quantile, "page IQR" the help page IQR, "case" a number in CASES.md. Rows are written before the code of the step.

| Nr | Time | Step | Basis |
|---|---|---|---|
| 1 | 18:28:18 | Signature quantile(x, probs, na.rm, names, type, digits, fuzz, ...) and defaults; probs 0, 1/4, 1/2, 3/4, 1 | Page, Usage. Default type 7: case 1. Third place is na.rm: case 16 (all nine lines are type 7) |
| 2 | 18:28:18 | A quantile is one or two (rank, weight) pairs, made without looking at the data | Page, Types, formula Q_i(p). Arranged our own way |
| 3 | 18:28:18 | Position t = a + (n + b) p, one pair (a, b) per type | Types 4-9: page, p_k, solved for k (DESIGN.md, Position). Types 1-3: page, m. Case 15 (all types) |
| 4 | 18:28:18 | t, weights, sum as exact fractions, rounded once | Derivation, DESIGN.md, Exactness. Arranged our own way |
| 5 | 18:28:18 | t counts as whole number k if the double nearest to t is within fuzz of k, on both sides | Page, Arguments, fuzz; reading in DESIGN.md. Open question, proposal 1; for types 1-3 limited by row 51 **Replaced or limited by rows 59, 60, 71-74** |
| 6 | 18:28:18 | fuzz: 0 for type 7, else 4 * 2^-52; a value the user gave holds for every type | Page, Usage and Details. 2^-52 is the spacing of doubles at 1 |
| 7 | 18:28:18 | Type 1: t whole gives rank t, else next rank | Page, Type 1. t not whole: case 15. t whole: case 27, first program (1:4 gives 1 and 3). (Citation corrected 18:38:24, after the reading) **Replaced or limited by rows 60, 71** |
| 8 | 18:28:18 | Type 2: t whole gives ranks t and t+1, half each, else next rank | Page, Type 2, alone for the mean at a whole t: no case shows it. Case 15 shows only t not whole. (Citation corrected 18:38:24, after the reading) **Replaced or limited by rows 60, 71** |
| 9 | 18:28:18 | Type 3: t whole gives the even one of t and t+1, else next rank | Page, Type 3: j even gives x[j], j odd gives x[j+1], and j+1 is then even. Case 15, 50%: t = 4 gives 5 **Replaced or limited by rows 60, 71** |
| 10 | 18:28:18 | Types 4-9: t whole gives rank t, else both neighbours with weights 1-g and g | Page, Continuous types. Case 15 **Replaced or limited by rows 60, 71, 72** |
| 11 | 18:28:18 | Ranks below 1 become 1, above n become n | Page, Description and Examples ("0% and 100% are equal to min(), max() for all types"); Wicklin 2017, section "Definitions". Case 15, type 4, 10% (t = 0.9 gives 2) and type 5, 90% (t = 8.6 stays inside) |
| 12 | 18:28:18 | Infinite neighbours: one or two equal infinities give it, opposite ones NaN; a whole t never touches the next observation | Limit of the formula. Case 8: NaN on one side, 1 and Inf on the other; case 21 |
| 13 | 18:28:18 | NA in probs gives NA, NaN gives NaN | Page, Details. Cases 6, 12 |
| 14 | 18:28:18 | For strings a NaN in probs gives the string "NaN" | Case 14 (NA beside it stays NA) |
| 15 | 18:28:18 | Probabilities outside [0, 1] by at most 2.2e-14 move to the end point, further out is an error | Page, Arguments, probs, says 2e-14. Case 13 accepts 2.2e-14, so the limit is taken there. Nothing recorded on the far side: proposal 2 |
| 16 | 18:28:18 | They move before the names are made | Case 13 ("0%", "100%") |
| 17 | 18:28:18 | No observations: NA for each probability, NaN for a NaN | Cases 7, 14 |
| 18 | 18:28:18 | NULL as x counts as no observations; NULL as probs as no probabilities | Cases 7, 12 |
| 19 | 18:28:18 | Missing values in x: removed with na.rm, else an error in our own words | Page, Arguments, x and na.rm. Cases 7, 14 |
| 20 | 18:28:18 | Logical x counts as 0 and 1 for types 2 and 4-9; with types 1 and 3 refused | Cases 5 and 19 show type 7 only. The other types of this row rest on the page's formula, which multiplies and adds. Whether types 1 and 3 answer TRUE or 1 isn't recorded: proposal 3. (Citation corrected 18:38:24, after the reading) |
| 21 | 18:28:18 | names, dim and dimnames of x play no part | Case 9 |
| 22 | 18:28:18 | Types 1 and 3 keep the type of x (integer stays integer), others give doubles | Page, Details: types 1 and 3 need no arithmetic, so the result is an observation. Strings: case 14. Integers: proposal 3 |
| 23 | 18:28:18 | Date and ordered factor: types 1 and 3, class and levels kept; other types an error | Page, Details |
| 24 | 18:28:18 | Strings: types 1 and 3 with the helper sort_strings; other types refused | Case 14; TASK.md, Not known 2 **Replaced or limited by row 65** |
| 25 | 18:28:18 | Complex x: ordered by real part, real and imaginary parts weighted alike; equal real parts with different imaginary parts refused, missing probs refused | Page, Details ("apart from ties") and Examples |
| 26 | 18:28:18 | Plain factors, date-times, other classes, lists refused | TASK.md, Not known 2. The page names a method for date-times but not its result: proposal 4 **Replaced or limited by row 65 for the types that calculate** |
| 27 | 18:28:18 | Names are percentages with "%"; a missing probability has the empty name | Cases 1, 6, 12 |
| 28 | 18:28:18 | No names with names = FALSE, nor for a result of length 0 | Page, Arguments, names. Cases 6, 7; case 12 prints numeric(0) without "named" |
| 29 | 18:28:18 | Each percentage has at most digits significant digits, zeros at the end dropped, each on its own | Cases 10 and 11: "1.23%" beside "50%" |
| 30 | 18:28:18 | The whole part of a percentage is never cut | Case 11: digits 1 gives "33%" and "26%", but 1.23 gives "1%" |
| 31 | 18:28:18 | Ties go to the even digit | Case 11, digits 1: 12.5 gives "12%", 99.5 gives "100%" |
| 32 | 18:28:18 | Two readings of the percentage; refused if their texts differ | Case 11 rules out the exact product (0.995 gives "100%"). DESIGN.md, Names. Arranged our own way. Proposal 5 |
| 33 | 18:28:18 | Never an exponent; names for probabilities between 0 and 1e-10 refused | Case 10: 1e-10 gives "0.00000001%". Nothing smaller recorded: proposal 6 |
| 34 | 18:28:18 | digits is looked at only when a percentage is written | Page, Arguments, digits. Case 6: digits = 0 passes with names = FALSE and with no probs |
| 35 | 18:28:18 | digits below 1 an error; above 15 refused | TASK.md, Not known 1. A double holds 15 decimal digits for certain; beyond them the two readings of row 32 part: proposal 5 **Replaced or limited by row 64** |
| 36 | 18:28:18 | digits not whole: written with the whole numbers on both sides, refused if the texts differ | Case 11: 2.5 is accepted, and "50%" fits 2 and 3. Proposal 7 |
| 37 | 18:28:18 | na.rm and names: one logical or number, not missing; a number other than 0 is true | Page, Arguments. Case 16 gives numbers 1 to 9 as na.rm |
| 38 | 18:28:18 | type must be one of the whole numbers 1 to 9 | Page, Arguments, type **Replaced or limited by row 66** |
| 39 | 18:28:18 | fuzz must be one number from 0 to below 1/2 | Page: "small non-negative number". From 1/2 on every t would count as whole **Limited by row 74** |
| 40 | 18:28:18 | Further arguments have no effect | Page, Arguments, "...": they are for other methods |
| 41 | 18:28:18 | IQR(x, na.rm, type) is the quantile at 3/4 minus the one at 1/4, exact, rounded once | Page IQR, Usage and Details. Case 19. One rounding: arranged our own way |
| 42 | 18:28:18 | IQR of a factor, ordered or not, works on its codes 1, 2, ... | Cases 17, 18, 19 (plain and ordered) |
| 43 | 18:28:18 | IQR without observations is NA | Case 19 |
| 44 | 18:28:18 | IQR of strings, complex numbers, dates, other classes, lists refused | Page IQR: "a numeric vector"; no record **Replaced or limited by row 67 for strings** |
| 45 | 18:28:18 | quantile_values(values, probs, type): the same steps 2-12 with the type's own fuzz; NaN for each if values is empty | TASK.md, What it must do 3. Cases 20-29 |

## Rows added after the code

These small steps were in the code without a row of their own. I noticed on rereading; the rule asks for the row first.

| Nr | Time | Step | Basis |
|---|---|---|---|
| 46 | 18:30:23 | No x: an error in our own words | TASK.md, Not known 1 |
| 47 | 18:30:23 | probs: strings are an error; a logical vector passes only if every entry is NA; objects with a class refused | Page, Arguments, probs ("numeric vector"); Details: NA is propagated |
| 48 | 18:30:23 | IQR: a difference beyond the largest double becomes Inf | Derivation: the nearest double of such a number is Inf by IEEE 754 rounding. Only here, since a weighted mean stays between its observations |
| 49 | 18:30:23 | IQR of NULL is NA | Page IQR: a difference of two quantiles, and case 7: these are NA |
| 50 | 18:30:23 | quantile_values with an unknown type raises RError without a call | TASK.md, Not known 1. The caller knows the call: QUESTIONS.md 2 |

## Rows added after the second reading

Written after the second reader's first report was read. Rows 51, 52 and 53 stand here before their code was changed; rows 54 to 57 describe steps the code already had.

| Nr | Time | Step | Basis |
|---|---|---|---|
| 51 | 18:38:24 | Types 1-3, r the double nearest to t, d its distance from the nearest whole number: refused if d = fuzz, or if d is above fuzz but at most 4 spacings of doubles at n p. d = 0 and d below fuzz stay as in row 5 | TASK.md, Not known 3: open until recorded (proposal 1). The 4 is derived in DESIGN.md, "Close to a jump" **Replaced or limited by rows 60, 71-74** |
| 52 | 18:38:24 | A quantile with one rank is that observation itself, so the sign of a zero stays, in quantile_values() as in quantile(). A mean of two zeros is 0 without a sign, and so is the result when both ranks fall on the same end observation (row 11) and that is -0, in both functions. (Last half sentence added 2026-12-24 18:44:52 UTC, after report-2.md) | Page, Types: with gamma 0 or 1, Q(p) is the order statistic. The sign after a mean is free; it comes from the exact sum **Replaced or limited by row 63 for -0 at the ends** |
| 53 | 18:38:24 | TRUE or FALSE as type, fuzz or digits: refused (until now an error) | The page asks for numbers and nothing shows what a logical does: proposal 10 **Replaced or limited by row 66 for type** |
| 54 | 18:38:24 | names of probs play no part: the names are the percentages, or there are none | Page, Arguments: names, and digits ("formatting the percentages"). No case has named probs: proposal 10 |
| 55 | 18:38:24 | dim of probs plays no part; a list as probs is refused | Page, Details: a vector of length length(probs); Arguments: numeric vector |
| 56 | 18:38:24 | Types 1 and 3, whole numbers in x, a NaN in probs: the result is of type double | Page, Details: NaN is propagated. Only doubles have a NaN |
| 57 | 18:38:24 | The same with an ordered factor: refused | Its codes must be whole numbers, so nothing says what NaN becomes |

## Row added for the callers

| Nr | Time | Step | Basis |
|---|---|---|---|
| 58 | 18:50:38 | quantile_type(value, call) reads and checks a type for quantile(), IQR() and summary()'s quantile.type: one rule, that of rows 38 and 53. It doesn't know the default 7; an argument left out is the caller's | Rows 38 and 53. Page IQR, Arguments, type ("see quantile"); page summary, Arguments, quantile.type ("integer code used in quantile(*, type=quantile.type)"). Written before the code |

## Rows added after ANSWERS.md

Written 2026-12-24 20:14:46, before the code. "Answer" is a point of ANSWERS.md, recorded with R 4.5.3; only 5, 7 and 8 are used. d is the distance of r (the double nearest to t) from the nearest whole number k.

| Nr | Step | Basis |
|---|---|---|
| 59 | r = k counts as whole, for every type and fuzz | Page: j is the floor of the computed np + m. DESIGN.md, "When t counts as a whole number". **How r is made: row 68** |
| 60 | r above k: fuzz has no effect. j = k and g is what is left of the exact t, so types 1-3 give x[k+1] and types 4-9 mix in x[k+1] | Page, Arguments, fuzz: it protects j <- floor(np + m), and a floor isn't harmed from above; Types: g = np + m - j, gamma = 1 unless g = 0 (types 1-3), gamma = g (types 4-9). (Basis cut down to the page 2026-12-24 21:01:40) **For types 1-3 within fuzz replaced by row 76** |
| 61, 62 | Taken out 2026-12-24 21:01:40, rows and code: no usable basis. Rows 71 to 73 stand in their place | |
| 63 | Two pairs that fall on the same end observation become one pair with weight 1 | Derivation: (1-g) x + g x = x. So -0 stays there too |
| 64 | digits above 50, Inf included, count as 50, with a warning in our own words when a percentage is written. digits from 16 to 50 are accepted; row 32 still refuses where the two readings differ | Answer 5 (Inf; "reduced to 50" names the largest value). 25%, 50%, 75% are the same in both readings |
| 65 | Factors that aren't ordered, and strings, with types 2 and 4-9: an error. Without observations refused | Answer 7 (type 7, both). The other types also multiply and add (page, Details). Without observations nothing is calculated, and no case shows it |
| 66 | TRUE or FALSE as type: an error, in IQR() and quantile_type() too | Answer 7 (TRUE). FALSE would be 0, which is no type either |
| 67 | IQR of strings: an error for every type. Without observations refused | Answer 8 (letters). Page IQR: a difference, which strings don't have |

## Rows added after the reading of rows 59 to 67

Written 2026-12-24 20:22:37, before the code.

| Nr | Step | Basis |
|---|---|---|
| 68 | Types 1-3: r is n p rounded to a double, then m added in doubles. Types 4-9: r is the double nearest to the exact t, as before | Page, Types: j = floor(np + m) with np named on its own, also under fuzz (np "a version of" n * probs). Two roundings, as DESIGN.md's table counts them. Rounding once is wrong: n = 125, p = 0.036, type 3 is 4.5 - 1/2 = 4, so x[4]. For types 4-9 the page gives the same quantile by the knots p_k, which need no separate np, and the choice shows only in the last digit or beside an infinite observation |
| 69 | Types 4-9 just below k with a fuzz above 4 eps: refused, unless the readings of row 71 give the same ranks and weights | Row 71. (Reworded 2026-12-24 21:01:40; it named row 62 before) |
| 70 | The refusal names the type, the probability and the number of observations | TASK.md: our own words. The user must see which probability to change |

## Rows in place of 61 and 62

Written 2026-12-24 21:01:40, before the code. Nothing here rests on answers 1 to 3 of ANSWERS.md.

| Nr | Step | Basis |
|---|---|---|
| 71 | r below k by d, and d at most fuzz times the larger of n and the position: refused unless three readings give the same ranks and weights: j isn't lifted (the page's formula as it stands); j is lifted to k and g counts as 0; j is lifted to k and g = np + m - k, a little below 0. Beyond that distance, and with fuzz = 0, the page's formula | TASK.md, Not known 3: open, so a refusal. The page says that fuzz protects the floor. It doesn't say whether fuzz is an absolute distance or a relative one, nor what g is after the floor was lifted. The widest scale is taken, so no reading is left out: DESIGN.md, "Just below a whole number" |
| 72 | Types 4-9 with a fuzz of at most 4 eps: not refused for ranks and weights. The page's formula on the exact t is used | Page, Types: gamma = g. The three readings differ by at most d times the gap between neighbours, which is rounding (DESIGN.md) |
| 73 | The same, but refused if one of the observations the readings use is infinite and they aren't all equal | There the readings differ between a finite value, an infinite one and NaN |
| 74 | fuzz times the larger of n and the position 1/2 or more: refused | Page: "small". A relative fuzz could then lift j past the nearest whole number, so the readings of row 71 don't cover it (note 1 of quantile-check/report-3.md) |
| 75 | The message says that the case isn't settled | TASK.md: our own words (note 4 of the same report) |

## Row after the decision on question 4

Written 2026-12-24 21:08:41, before the code.

| Nr | Step | Basis |
|---|---|---|
| 76 | Types 1-3, r above k by d, and d at most fuzz times the larger of n and the position: refused unless two readings give the same ranks: fuzz has no effect from above (x[k+1]), or the position counts as k. They agree for type 3 with k odd. Further above, and with fuzz = 0, the page's formula. r = k stays as in row 59 | TASK.md, Not known 3: open, so a refusal. The page's words on fuzz fit both readings: DESIGN.md, "Just above a whole number". Decided in ANSWERS.md, "On question 4 and row 60" |
