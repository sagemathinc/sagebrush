# Basis of each step

2026-12-24, times in UTC. "Page" is the help page quantile, "page IQR" the help page IQR, "case" a number in CASES.md. Rows are written before the code of the step.

| Nr | Time | Step | Basis |
|---|---|---|---|
| 1 | 18:28:18 | Signature quantile(x, probs, na.rm, names, type, digits, fuzz, ...) and defaults; probs 0, 1/4, 1/2, 3/4, 1 | Page, Usage. Default type 7: case 1. Third place is na.rm: case 16 (all nine lines are type 7) |
| 2 | 18:28:18 | A quantile is one or two (rank, weight) pairs, made without looking at the data | Page, Types, formula Q_i(p). Arranged our own way |
| 3 | 18:28:18 | Position t = a + (n + b) p, one pair (a, b) per type | Types 4-9: page, p_k, solved for k (DESIGN.md, Position). Types 1-3: page, m. Case 15 (all types) |
| 4 | 18:28:18 | t, weights, sum as exact fractions, rounded once | Derivation, DESIGN.md, Exactness. Arranged our own way |
| 5 | | OUT, see ANSWERS.md, after round 16, point 1 | |
| 6 | 18:28:18 | fuzz: 0 for type 7, else 4 * 2^-52; a value the user gave holds for every type | Page, Usage and Details. 2^-52 is the spacing of doubles at 1 **Round 18: the default values stand; any other fuzz: row 163** |
| 7 | | OUT, see ANSWERS.md, after round 16, point 1 | |
| 8 | | OUT, see ANSWERS.md, after round 16, point 1 | |
| 9 | | OUT, see ANSWERS.md, after round 16, point 1 | |
| 10 | | OUT, see ANSWERS.md, after round 16, point 1 | |
| 11 | 18:28:18 | Ranks below 1 become 1, above n become n | Page, Description and Examples ("0% and 100% are equal to min(), max() for all types"); Wicklin 2017, section "Definitions". Case 15, type 4, 10% (t = 0.9 gives 2) and type 5, 90% (t = 8.6 stays inside) |
| 12 | 18:28:18 | Infinite neighbours: one or two equal infinities give it, opposite ones NaN; a whole t never touches the next observation | Limit of the formula. Case 8: NaN on one side, 1 and Inf on the other; case 21 |
| 13 | 18:28:18 | NA in probs gives NA, NaN gives NaN | Page, Details. Cases 6, 12 |
| 14 | 18:28:18 | For strings a NaN in probs gives the string "NaN" | Case 14 (NA beside it stays NA) |
| 15 | 18:28:18 | Probabilities outside [0, 1] by at most 2.2e-14 move to the end point, further out is an error | Page, Arguments, probs, says 2e-14. Case 13 accepts 2.2e-14, so the limit is taken there. Nothing recorded on the far side: proposal 2 **Round 11: replaced or limited by row(s) 81** |
| 16 | 18:28:18 | They move before the names are made | Case 13 ("0%", "100%") |
| 17 | 18:28:18 | No observations: NA for each probability, NaN for a NaN | Cases 7, 14 **Round 11: replaced or limited by row(s) 89** |
| 18 | 18:28:18 | NULL as x counts as no observations; NULL as probs as no probabilities | Cases 7, 12 |
| 19 | 18:28:18 | Missing values in x: removed with na.rm, else an error in our own words | Page, Arguments, x and na.rm. Cases 7, 14 |
| 20 | 18:28:18 | Logical x counts as 0 and 1 for types 2 and 4-9; with types 1 and 3 refused | Cases 5 and 19 show type 7 only. The other types of this row rest on the page's formula, which multiplies and adds. Whether types 1 and 3 answer TRUE or 1 isn't recorded: proposal 3. (Citation corrected 18:38:24, after the reading) **Round 11: replaced or limited by row(s) 77 and 87 (types 1 and 3 give 0 and 1)** |
| 21 | 18:28:18 | names, dim and dimnames of x play no part | Case 9 |
| 22 | 18:28:18 | Types 1 and 3 keep the type of x (integer stays integer), others give doubles | Page, Details: types 1 and 3 need no arithmetic, so the result is an observation. Strings: case 14. Integers: proposal 3 **Round 11: replaced or limited by row(s) 87** |
| 23 | 18:28:18 | Date and ordered factor: types 1 and 3, class and levels kept; other types an error | Page, Details |
| 24 | 18:28:18 | Strings: types 1 and 3 with the helper sort_strings; other types refused | Case 14; TASK.md, Not known 2 **Replaced or limited by row 65** **Round 11: replaced or limited by row(s) 89** **Round 18: the order of strings: row 165** |
| 25 | 18:28:18 | Complex x: ordered by real part, real and imaginary parts weighted alike; equal real parts with different imaginary parts refused, missing probs refused | Page, Details ("apart from ties") and Examples **Round 11: replaced or limited by row(s) 86, 90 (ties and missing probabilities)** |
| 26 | 18:28:18 | Plain factors, date-times, other classes, lists refused | TASK.md, Not known 2. The page names a method for date-times but not its result: proposal 4 **Replaced or limited by row 65 for the types that calculate** **Round 11: replaced or limited by row(s) 86 to 94** |
| 27 | 18:28:18 | Names are percentages with "%"; a missing probability has the empty name | Cases 1, 6, 12 |
| 28 | 18:28:18 | No names with names = FALSE, nor for a result of length 0 | Page, Arguments, names. Cases 6, 7; case 12 prints numeric(0) without "named" |
| 29 | 18:28:18 | Each percentage has at most digits significant digits, zeros at the end dropped, each on its own | Cases 10 and 11: "1.23%" beside "50%" |
| 30 | 18:28:18 | The whole part of a percentage is never cut | Case 11: digits 1 gives "33%" and "26%", but 1.23 gives "1%" |
| 31 | 18:28:18 | Ties go to the even digit | Case 11, digits 1: 12.5 gives "12%", 99.5 gives "100%" |
| 32 | 18:28:18 | Two readings of the percentage; refused if their texts differ | Case 11 rules out the exact product (0.995 gives "100%"). DESIGN.md, Names. Arranged our own way. Proposal 5 **Round 11: replaced or limited by row(s) 82** |
| 33 | 18:28:18 | Never an exponent; names for probabilities between 0 and 1e-10 refused | Case 10: 1e-10 gives "0.00000001%". Nothing smaller recorded: proposal 6 **Round 11: replaced or limited by row(s) 82** |
| 34 | 18:28:18 | digits is looked at only when a percentage is written | Page, Arguments, digits. Case 6: digits = 0 passes with names = FALSE and with no probs |
| 35 | 18:28:18 | digits below 1 an error; above 15 refused | TASK.md, Not known 1. A double holds 15 decimal digits for certain; beyond them the two readings of row 32 part: proposal 5 **Replaced or limited by row 64** **Round 11: replaced or limited by row(s) 83, 97** |
| 36 | 18:28:18 | digits not whole: written with the whole numbers on both sides, refused if the texts differ | Case 11: 2.5 is accepted, and "50%" fits 2 and 3. Proposal 7 **Round 11: replaced or limited by row(s) 83** |
| 37 | 18:28:18 | na.rm and names: one logical or number, not missing; a number other than 0 is true | Page, Arguments. Case 16 gives numbers 1 to 9 as na.rm **Round 11: replaced or limited by row(s) 84, 85** |
| 38 | 18:28:18 | type must be one of the whole numbers 1 to 9 | Page, Arguments, type **Replaced or limited by row 66** |
| 39 | 18:28:18 | fuzz must be one number from 0 to below 1/2 | Page: "small non-negative number". From 1/2 on every t would count as whole **Limited by row 74** **Round 11: replaced or limited by row(s) 78a, 79** |
| 40 | 18:28:18 | Further arguments have no effect | Page, Arguments, "...": they are for other methods |
| 41 | 18:28:18 | IQR(x, na.rm, type) is the quantile at 3/4 minus the one at 1/4, exact, rounded once | Page IQR, Usage and Details. Case 19. One rounding: arranged our own way |
| 42 | 18:28:18 | IQR of a factor, ordered or not, works on its codes 1, 2, ... | Cases 17, 18, 19 (plain and ordered) |
| 43 | 18:28:18 | IQR without observations is NA | Case 19 |
| 44 | 18:28:18 | IQR of strings, complex numbers, dates, other classes, lists refused | Page IQR: "a numeric vector"; no record **Replaced or limited by row 67 for strings** **Round 11: replaced or limited by row(s) 93** |
| 45 | 18:28:18 | quantile_values(values, probs, type): the same steps 2-12 with the type's own fuzz; NaN for each if values is empty | TASK.md, What it must do 3. Cases 20-29 |

## Rows added after the code

These small steps were in the code without a row of their own. I noticed on rereading; the rule asks for the row first.

| Nr | Time | Step | Basis |
|---|---|---|---|
| 46 | 18:30:23 | No x: an error in our own words | TASK.md, Not known 1 |
| 47 | 18:30:23 | probs: strings are an error; a logical vector passes only if every entry is NA; objects with a class refused | Page, Arguments, probs ("numeric vector"); Details: NA is propagated **Round 11: replaced or limited by row(s) 47a** |
| 48 | 18:30:23 | IQR: a difference beyond the largest double becomes Inf | Derivation: the nearest double of such a number is Inf by IEEE 754 rounding. Only here, since a weighted mean stays between its observations |
| 49 | 18:30:23 | IQR of NULL is NA | Page IQR: a difference of two quantiles, and case 7: these are NA |
| 50 | 18:30:23 | quantile_values with an unknown type raises RError without a call | TASK.md, Not known 1. The caller knows the call: QUESTIONS.md 2 |

## Rows added after the second reading

Written after the second reader's report was read. Rows 51, 52 and 53 stand here before their code was changed; rows 54 to 57 describe steps the code already had.

| Nr | Time | Step | Basis |
|---|---|---|---|
| 51 | 18:38:24 | Types 1-3, r the double nearest to t, d its distance from the nearest whole number: refused if d = fuzz, or if d is above fuzz but at most 4 spacings of doubles at n p. d = 0 and d below fuzz stay as in row 5 | TASK.md, Not known 3: open until recorded (proposal 1). The 4 is derived in DESIGN.md, "Close to a jump" **Replaced or limited by rows 60, 71-74** |
| 52 | 18:38:24 | A quantile with one rank is that observation itself, so the sign of a zero stays, in quantile_values() as in quantile(). A mean of two zeros is 0 without a sign, and so is the result when both ranks fall on the same end observation (row 11) and that is -0, in both functions. (Last half sentence added 2026-12-24 18:44:52 UTC, after report-2.md) | Page, Types: with gamma 0 or 1, Q(p) is the order statistic. The sign after a mean is free; it comes from the exact sum **Replaced or limited by row 63 for -0 at the ends** |
| 53 | 18:38:24 | TRUE or FALSE as type, fuzz or digits: refused (until now an error) | The page asks for numbers and nothing shows what a logical does: proposal 10 **Replaced or limited by row 66 for type** **Round 11: replaced or limited by row(s) 66, 78a, 83** |
| 54 | 18:38:24 | names of probs play no part: the names are the percentages, or there are none | Page, Arguments: names, and digits ("formatting the percentages"). No case has named probs: proposal 10 |
| 55 | 18:38:24 | dim of probs plays no part; a list as probs is refused | Page, Details: a vector of length length(probs); Arguments: numeric vector **Round 11: replaced or limited by row(s) 47a** |
| 56 | | OUT, see ANSWERS.md, after round 16, point 2 | |
| 57 | | OUT, see ANSWERS.md, after round 16, point 2 | |

## Row added for the callers

| Nr | Time | Step | Basis |
|---|---|---|---|
| 58 | 18:50:38 | quantile_type(value, call) reads and checks a type for quantile(), IQR() and summary()'s quantile.type: one rule, that of rows 38 and 53. It doesn't know the default 7; an argument left out is the caller's | Rows 38 and 53. Page IQR, Arguments, type ("see quantile"); page summary, Arguments, quantile.type ("integer code used in quantile(*, type=quantile.type)"). Written before the code |

## Rows added after ANSWERS.md

Written 2026-12-24 20:14:46, before the code. "Answer" is a point of ANSWERS.md, recorded with R 4.5.3; only 5, 7 and 8 are used. d is the distance of r (the double nearest to t) from the nearest whole number k.

| Nr | Step | Basis |
|---|---|---|
| 59 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 60 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 61, 62 | Taken out 2026-12-24 21:01:40, rows and code: no usable basis. Rows 71 to 73 stand in their place | |
| 63 | Two pairs that fall on the same end observation become one pair with weight 1 | Derivation: (1-g) x + g x = x. So -0 stays there too |
| 64 | digits above 50, Inf included, count as 50, with a warning in our own words when a percentage is written. digits from 16 to 50 are accepted; row 32 still refuses where the two readings differ | Answer 5 (Inf; "reduced to 50" names the largest value). 25%, 50%, 75% are the same in both readings **Round 11: replaced or limited by row(s) 97 for 100 probabilities or more** |
| 65 | OUT, see ANSWERS.md, after round 16, point 2 | |
| 66 | TRUE or FALSE as type: an error, in IQR() and quantile_type() too | Answer 7 (TRUE). FALSE would be 0, which is no type either |
| 67 | IQR of strings: an error for every type. Without observations refused | Answer 8 (letters). Page IQR: a difference, which strings don't have **Round 11: replaced or limited by row(s) 93** |

## Rows added after the reading of rows 59 to 67

Written 2026-12-24 20:22:37, before the code.

| Nr | Step | Basis |
|---|---|---|
| 68 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 69 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 70 | The refusal names the type, the probability and the number of observations | TASK.md: our own words. The user must see which probability to change **Round 11: replaced or limited by row(s) 79** |

## Rows in place of 61 and 62

Written 2026-12-24 21:01:40, before the code. Nothing here rests on answers 1 to 3 of ANSWERS.md.

| Nr | Step | Basis |
|---|---|---|
| 71 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 72 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 73 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 74 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 75 | The message says that the case isn't settled | TASK.md: our own words (note 4 of the same report) **Round 11: replaced or limited by row(s) 79** |

## Row after the decision on question 4

Written 2026-12-24 21:08:41, before the code.

| Nr | Step | Basis |
|---|---|---|
| 76 | OUT, see ANSWERS.md, after round 16, point 1 | |

## Round 11: rows observed with R

Written 2026-12-24 23:36 UTC, by a fresh author who took over from a session that was stopped. **Rows 77 to 94 and 47a, 78a were in the code before they were written here**; the stopped session had asked R first (asked/A01 to G01) but left no rows. Rows 95 to 99 were asked, then coded, then written. "Observed" means: R 4.5.3 through rcheck; an id is a program in asked/ (`.R`) with its answer (`.out`). ASKED.md has the questions in words. Where an older row says "Round 11: replaced", the row named there holds.

| Nr | Step | Basis |
|---|---|---|
| 77 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 78 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 76a | OUT, see ANSWERS.md, after round 16, point 1 | |
| 78a | fuzz is one finite number, 0 or above; TRUE counts as 1, FALSE as 0; anything else is an error | Observed A16, B02, C14 **Round 18: TRUE and FALSE count as numbers still; what is done with a valid number: row 163** |
| 79 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 80 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 81 | Probabilities may lie 100 * 2^-52 outside [0, 1] | Observed A06: 100 accepted, 101 an error, on both sides. A05 |
| 82 | A percentage is the double 100 * p, written from its exact value | Observed A10 (0.575 gives 57%, 0.07 with 17 digits 7.0000000000000009%), A11, B12; case 11. compare_more.py names |
| 83 | digits is cut to a whole number; below 1, missing, not a number: an error | Observed A12, B03, C14 (2.9 gives 33%, 0.99 an error) |
| 84 | OUT, see ANSWERS.md, after round 16, point 4 | |
| 85 | OUT, see ANSWERS.md, after round 16, point 4 | |
| 47a | probs: logical values are 0 and 1; classes and extents play no part; an empty list is no probability; strings, complex numbers, a list with something an error; a factor or a list with a class refused | Observed A19, D04, D05. The two refusals: R warns and then fails or not by the length **Round 18: classes of probs (a date, a time difference) also observed by the second reader: `quantile(c(1, 5, 2, 9, 4), as.Date(0.5))` and the same with `as.difftime(0.5, units = "mins")`; kept as J01** |
| 86 | Lists, functions, raw values, data frames without na.rm = TRUE: an error. Complex values are ordered by the real, then the imaginary part | Observed A20, C15, G01; B04 |
| 87 | OUT, see ANSWERS.md, after round 16, point 2 | |
| 88 | OUT, see ANSWERS.md, after round 16, point 3 | |
| 89 | OUT, see ANSWERS.md, after round 16, point 2 | |
| 90 | OUT, see ANSWERS.md, after round 16, point 2 | |
| 91 | OUT, see ANSWERS.md, after round 16, point 3 | |
| 92 | OUT, see ANSWERS.md, after round 16, point 3 | |
| 93 | OUT, see ANSWERS.md, after round 16, point 7 | |
| 94 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 95 | OUT, see ANSWERS.md, after round 16, point 8 | |
| 96 | From 100 probabilities on, missing ones counted, all names have the same number of decimals, as many as the longest needs; all have an exponent if that is narrower **Round 14: with one digit see row 121** | Observed K01 (99 and 100), K02, L01, L02. The help pages format ("enough decimal places ... so that the smallest (in magnitude) number has this many significant digits") and options, scipen ("fixed notation will be preferred unless it is more than scipen digits wider") say the same of numbers formatted together |
| 97 | There digits of 23 or more is an error, without a warning, also if all probabilities are missing | Observed L01, L03 (22.99 works) |
| 98 | OUT, see ANSWERS.md, after round 16, point 3 | |
| 99 | OUT, see ANSWERS.md, after round 16, point 3 | |

## Round 12

Written 2026-12-25 01:00:23 UTC, before the code. "Observed" as in round 11.

| Nr | Step | Basis |
|---|---|---|
| 100 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 101 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 102 | OUT, see ANSWERS.md, after round 16, point 1 | |
| 103 | The weight of the upper observation is kept within 0 to 1, and an observation with weight 0 is left out | Derivation: the computed position and the exact one can lie on different sides of a whole number by a rounding error (type 8). Then the exact weight is a hair outside 0 to 1. Page: 0 <= g < 1. An observation with weight 0 has no part in the mean, also if it is infinite (DESIGN.md, "Infinite observations") |
| 104 | OUT, see ANSWERS.md, after round 16, point 1 | |

Written 2026-12-25 01:03:24 UTC, before the code. "Page DateTimeClasses" and "page as.POSIXlt" are help pages of base.

| Nr | Step | Basis |
|---|---|---|
| 105 | x of class POSIXlt whose first "tzone" is UTC or GMT is turned into seconds since 1970 and then treated as a POSIXct with the same "tzone"; in IQR() as those seconds | Page DateTimeClasses, Details on POSIXlt (what each component means), and Details (POSIXct is the number of seconds since the beginning of 1970, UTC, without leap seconds); page as.POSIXlt, tz ("GMT" is UTC). Observed Q07, Q08, R05 |
| 106 | The days since 1970 are counted in the Gregorian calendar with leap years every 4, not every 100, but every 400 years; months outside 0 to 11 move the year, all other components are added as they are | Page as.POSIXlt, Note (Gregorian calendar also before 1582, a year zero). Out of range: observed Q09, R05, R06 (mday 0 and -7, mon -7 and 100, hour 5000, sec 61.5 and -3.25) |
| 107 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 108 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 109 | An error if sec, min, hour, mday, mon, year, wday, yday, isdst aren't there in this order | Page DateTimeClasses ("must be in this order"). Observed R03 (without year, without isdst, reversed). Without zone and gmtoff it works: R03 |
| 110 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 111 | The heading of a table: see row 91. The options scipen and OutDec: nothing done, DIFFERENCES.md | The reader's opts11.R; no helper for options in TASK.md |

Written 2026-12-25 01:04:06 UTC, before the code.

| Nr | Step | Basis |
|---|---|---|
| 112 | OUT, see ANSWERS.md, after round 16, point 1 | |

## Round 13

Written 2026-12-25 01:37:46 UTC, before the code. "Observed" as in round 11.

| Nr | Step | Basis |
|---|---|---|
| 113 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 114 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 115 | OUT, see ANSWERS.md, after round 16, point 5 | |

# Round 14

2026-12-25, written 02:18:49 UTC, before the code of these rows. V01 to V07 are programs in asked/; inf13.R is the second reader's.

| Nr | Step | Basis |
|---|---|---|
| 116 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 117 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 118 | OUT, see ANSWERS.md, after round 16, point 5 | |
| 119 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 120 | OUT, see ANSWERS.md, after round 16, point 7 | |
| 121 | OUT, see ANSWERS.md, after round 16, point 8 | |

# Round 15

2026-12-25, written 2026-12-25 03:07:20 UTC, before the code of these rows. X01 to X11 are programs in asked/; empty14.py and edge14.py are the second reader's.

| Nr | Step | Basis |
|---|---|---|
| 122 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 123 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 124 | An ordered factor as x itself with a level NA: nothing to do. Its codes are sorted, and an entry with the level NA isn't missing. IQR() of a factor: likewise by the codes | Observed X03 ("itself", "IQR"): with and without na.rm the code comes out; the code agreed already |
| 125 | OUT, see ANSWERS.md, after round 16, point 7 | |
| 126 | OUT, see ANSWERS.md, after round 16, point 7 | |
| 127 | OUT, see ANSWERS.md, after round 16, point 7 | |
| 128 | OUT, see ANSWERS.md, after round 16, point 7 | |
| 129 | OUT, see ANSWERS.md, after round 16, point 2 | |
| 130 | OUT, see ANSWERS.md, after round 16, point 6 | |

# Round 16

2026-12-25, written 2026-12-25 03:44:59 UTC, before the code of these rows. Y01 to Y04 are programs in asked/; raw15.R and raw15b.R are the second reader's.

| Nr | Step | Basis |
|---|---|---|
| 131 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 132 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 133 | OUT, see ANSWERS.md, after round 16, point 6 | |
| 134 | OUT, see ANSWERS.md, after round 16, point 4 | |
| 135 | OUT, see ANSWERS.md, after round 16, point 6 | |

# Round 17

Written 2026-12-25 04:28:56 UTC, before the code of these rows. "Point" is a point of ANSWERS.md, after round 16. Sources are that text and the help pages, opened again today; R was not asked about these rows and nothing in asked/ is their basis. They stand in place of the rows marked OUT.

| Nr | Step | Basis |
|---|---|---|
| 136 | One rule for quantile(), quantile_values() and IQR(): t exact (row 3), r the double nearest to t, k the whole number nearest to r. r is whole, k, if r = k, or if r is below k and r (1 + fuzz) >= k, worked out in fractions. Above k fuzz does nothing | Point 1. Page, Arguments, fuzz ("small non-negative number to protect against rounding errors") **Round 18: replaced by rows 157 to 162, for type 7 by row 157** |
| 137 | Whole: type 1 x[k]; type 2 the mean of x[k] and x[k+1]; type 3 the even one of k and k+1; types 4 to 9 x[k]; the same when fuzz made it whole | Point 1. Page, Types: gamma for g = 0 **Round 18: holds where rows 157 to 162 say "as if whole"** |
| 138 | Not whole, j = floor(r): types 1 to 3 x[j+1]; types 4 to 9 x[j] and x[j+1] with weight t - j for the upper one, kept within 0 to 1; an observation of weight 0 is left out | Point 1; row 103. Page, Types: gamma for g > 0 **Round 18: holds where rows 157 to 162 say "as if not"** |
| 139 | A fuzz the user gives of 1/2 or more is refused, so TRUE is, too. Below 0, missing, infinite, not one number: an error (row 78a) | Point 1 **Round 18: replaced by row 163** |
| 140 | With a fuzz the user gave, refused: a position that fuzz makes whole beyond the last observation (k > n); types 4, 5, 6, 8, 9 with r above a whole number by less than fuzz. Never with the default fuzz | Point 1. "Lifts" is read as: r isn't whole itself, fuzz makes it k, and k > n **Round 18: replaced by row 163** |
| 141 | r exactly between two whole numbers, and the user's fuzz reaches the upper one: refused | Point 1 says "nearest", and here there are two. Needs a fuzz of 1/(2j + 1) or more, j the lower one **Round 18: replaced by row 163** |
| 142 | Numbers and logical values, tables, date-times and time differences by their numbers: the result is double for every type; NA in probs gives NA, NaN gives NaN | Point 2. Page, Details (propagated) |
| 143 | Strings, dates, ordered factors: types 1 and 3; every other type is an error, before the data are looked at. The result has the type of the data; a missing probability gives NA, for strings NaN gives "NaN". An unordered factor is an error for every type | Point 2. Page, Details. Case 14 |
| 144 | No observations: NA for each probability; NaN stays NaN for numbers, "NaN" for strings | Point 2. Cases 7 and 14. NaN for numbers: page, Details (propagated), as in case 14 |
| 145 | Complex: sorted by real, then imaginary part; one list of ranks and weights for both parts, each part by itself with the rule for numbers. NaN in probs gives NaN in both parts | Point 2. Page, Details. NaN: the weight is NaN and multiplies both parts **Round 18: with an infinite part: row 164** |
| 146 | The result keeps: date-times class and tzone; time differences class and units; noquote its class; dates their class; ordered factors levels and class. Everything else nothing. Names are the percentages or none, never names of x | Point 3. Page, Details and Arguments, names |
| 147 | Classes with their own order or arithmetic that this file doesn't know (UNKNOWN_CLASSES) stay refused, in IQR() too | Page, Details: the method needs that sort, addition and multiplication "work correctly"; for these the bare numbers may be something else (integer64) |
| 148 | na.rm and names: one logical, whole or double value, not missing, not a factor or date; other than 0 is true. Anything else is an error. Both are always checked | Point 4 |
| 149 | A POSIXlt: sec, min, hour, mday, mon, year must be whole or double vectors, else an error. Shorter ones are repeated to the longest; an empty one beside others that aren't is an error. Of the others only the names are looked at (row 109) | Point 5 |
| 150 | A time is missing if one of its six parts is; else a part beyond 1,000,000 in size is refused, except an infinite sec, which gives that infinity. No warnings | Point 5 |
| 151 | A min, hour, mday, mon or year that isn't a whole number: refused | Row 106 adds them as they are; page DateTimeClasses, Details on POSIXlt, says these components are integer vectors and that users coerce them to integer. The two readings differ. QUESTIONS.md 5 |
| 152 | A data frame with na.rm = TRUE: all values of all columns together, if there is a row and each column is a logical, whole or double vector without class or extents; else refused, one text. Without any column: refused | Point 6. No column: there is no kind of value to answer with |
| 153 | IQR(): numbers, logical values, factors by codes, dates, date-times, time differences and tables by their numbers. Strings are read as numbers, unreadable ones are missing, with one warning, given only when a value comes out (NA is one). Complex, raw, lists, data frames: refused | Point 7 |
| 154 | Names below 100 probabilities: rounded with one digit as with any other, 95 is "100%", 9.5 "10%", no exponent | Point 8. Rows 29 to 31 |
| 155 | From 100 on row 96 for one digit too: decimals and widths are counted on the rounded percentages; the text is the percentage itself with those decimals, so 33 stays "33%" and 95 "95%" | Point 8; rows 30 and 96 (K02, its lines with 1) |

## Round 17, second session

Written 2026-12-25 04:34:02 UTC, before the programs H01 to H03 were asked and before any change to the code. Correction to the paragraph above: row 155 takes its counting from row 96, which stands and rests on K01 and K02; so for that row two programs in asked/ are a basis, through row 96.

| Nr | Step | Basis |
|---|---|---|
| 156 | No change of the code. Rows 47a, 86 and 106 stand, but the programs they name are no longer in asked/. They are asked anew, without the eight points: H01 (kinds of probs), H02 (a list, a function, raw values as x), H03 (the seconds of a UTC POSIXlt with parts out of range, by as.POSIXct) | R-RUN.md: "observed, program N", with its file kept |

# Round 18: repairs for the pull request

Written 2026-12-25 08:59:01 UTC, before the code of these rows. The source of rows 157 to 166 is ANSWERS.md, "Repairs for the pull request", with its point; R was not asked. Row 158 has the number the pull request gives it. t is the exact position (row 3), r the double nearest to t, k the whole number nearest to r, d = |t - k|, e = 2^-52.

| Nr | Step | Basis |
|---|---|---|
| 157 | r = k: whole, for every type. Type 7 otherwise: not whole | Point 1 ("as now"; "Type 7 stays as it is"). Page, Usage: fuzz 0 for type 7 **Round 20: for type 7 with d up to 2 e k replaced by row 169** |
| 158 | Type 3, r just above an even k, d up to 6 e k: refused, unless x[k] and x[k+1] are equal | Point 1 and "Decision at the exchange": no source for either answer |
| 159 | r below k, types other than 7: d up to 2 e k whole; d above 6 e k not whole; between them open (row 161). For k = 0 there is no zone: the limits are 0, and all ranks are the first observation anyway | Point 1. Derivation there: three roundings and a comparison, each at most e/2 of the size, give 2 e k; the page's fuzz of 4 e on top gives 6 e k. Page, Arguments, fuzz **Round 19: replaced by row 167** |
| 160 | r above k: types 1 and 2 not whole, x[k+1]; type 3 likewise, but see row 158 (at an odd k both answers are x[k+1]). Types 4, 5, 6, 8, 9: d up to 2 e k whole; above 6 e k not whole; between them open | Point 1. Page: floor(np + m) is protected, and g = 0 is asked for exactly **Round 22: the sentence on types 4, 5, 6, 8, 9 is replaced by row 173** |
| 161 | Open: the answers as if whole and as if not are both worked out. Given if both fall on the same observation or come out as the same double; for types 4, 5, 6, 8, 9 also if both are finite and differ by at most 2^-40 of the smaller of their sizes. What is given is the answer as if not whole, the exact interpolation. Else refused | Point 1. "The same value" is read as the same double, since that is what the caller gets: then both readings give this very result **Round 21: an answer of exactly 0: row 172** |
| 162 | Quartiles are never open: with p = 1/4, 1/2 or 3/4, t is a whole number or at least 1/16 away from one. So IQR() and summary() meet no refusal here | Derivation from row 3: a and b are multiples of 1/8 and 1/4 for types 1 to 7 and 9, so t is a multiple of 1/16; for type 8 t = n/4 + 5/12, n/2 + 1/2 or 3 n/4 + 7/12, whole or at least 1/12 away **Round 20: written out type by type in row 171** |
| 163 | A fuzz from the caller: not one number, missing, infinite, below 0: an error. Equal to the type's own default (0 for type 7, else 4 e): as if not given. Any other: refused | Point 2; row 78a |
| 164 | Complex x: refused if an observation the answer is made of has an infinite part, picked alone or as one of two, in either answer of row 161. In row 161 each part is compared by itself | Point 4. Point 2 of "After round 16": both parts by themselves |
| 165 | Strings: the whole input is sorted stably by the shared key, so strings with equal keys keep the order of the input | Point 5 |
| 166 | Taken out, without effect on any result: KNOWN_KINDS, READABLE, TRUE_WORDS, FALSE_WORDS, the import int_ | "After round 17"; the second reader's finding 1 |

# Round 19: type 3 below an even k

Written 2026-12-25 09:16:54 UTC, before the code of these rows. The source is ANSWERS.md, "After round 18"; R was not asked. t, r, k, d, e as in round 18.

| Nr | Step | Basis |
|---|---|---|
| 167 | In place of row 159. r below k, types other than 7: d above 6 e k not whole. Up to that: **type 3 at an even k refused, unless x[k] and x[k+1] are equal**, the same as row 158 has it above k; everything else (types 1, 2, 4, 5, 6, 8, 9, and type 3 at an odd k) as before: d up to 2 e k whole, between 2 e k and 6 e k open (row 161). For k = 0 there is no zone | "After round 18": the sentence "Type 3 at an even k from below needs no refusal" is withdrawn, and the decision at the exchange holds on both sides. The limits 2 e k and 6 e k: "Repairs", point 1, with the derivation there; page, Arguments, fuzz |
| 168 | "Equal" is read as in row 161: the same observation (k = n, where rank k+1 is limited to n) or the same value; complex numbers part by part. The second answer that is compared with x[k] is x[k+1] on both sides | "After round 18" ("unless x[k] and x[k+1] are equal"); rows 11, 161, 164 |

# Round 20: type 7 near a whole number

Written 2026-12-25 11:13:50 UTC, before the code of these rows. The source is ANSWERS.md, "After round 19, second repair for the pull request"; R was not asked. t, r, k, d, e as in round 18.

| Nr | Step | Basis |
|---|---|---|
| 169 | In place of the second half of row 157. Type 7, r isn't k: d above 2 e k not whole, the exact interpolation. d up to 2 e k open, from above and from below: both answers are worked out, x[k] and the exact interpolation; if they agree as row 161 says for types 4, 5, 6, 8, 9 (the same double, or both finite and within 2^-40 of the smaller size), the exact interpolation is given, else refused | Point 1. Derivation in "Repairs", point 1: a distance up to 2 e k can't be told from the rounding of a position worked out in doubles. Page, Usage and Arguments: fuzz 0 for type 7, so no zone beyond that |
| 170 | The smaller size is 0 if x[k] is 0: then only the same double agrees. So type 7 is refused there, too, if a neighbour with weight isn't 0 | Point 1, taken by its words ("the 2^-40 of _agree"); for types 4, 5, 6, 8, 9 row 161 already works so. QUESTIONS.md 9 **Round 21: replaced by row 172** |
| 171 | Row 162 written out, and valid for type 7 under row 169. 1/4, 1/2 and 3/4 are exact doubles, so t is exact. Distance of t from the nearest whole number, if it isn't whole: types 1, 2, 4 (n p), 3 (n p - 1/2), 5 (n p + 1/2), 6 ((n + 1) p), 7 (1 + (n - 1) p): multiples of 1/4, so at least 1/4. Type 8: n/4 + 5/12, n/2 + 1/2, 3n/4 + 7/12: at least 1/12. Type 9: n/4 + 7/16, n/2 + 1/2, 3n/4 + 9/16: at least 1/16. A zone reaches at most 6 e k from k, below 1/16 for every k below 2^45. So a quartile is whole with r = k, or not whole and outside every zone: never open, never refused. IQR() uses 1/4 and 3/4 only; quantile_type() hands on the type and no position; summary() asks quantile_values() for 1/4, 1/2 and 3/4 | Derivation from rows 3, 157, 167, 169; TASK.md, "What it must do", 3 |

# Round 21: an answer of exactly 0

Written 2026-12-25 11:30:29 UTC, before the code of this row. The source is ANSWERS.md, "After round 20"; R was not asked. x[k], d, e, k as in round 18.

| Nr | Step | Basis |
|---|---|---|
| 172 | In place of row 170, and added to row 161, types 4 to 9: if one of the two answers is exactly 0 and both are finite, they count as agreeing, so the exact interpolation is given. "Exactly 0" is asked of the exact answer, before it is rounded. Complex numbers part by part, as in row 164. With one answer 0 and the other infinite: refused, as before. Type 2 isn't among these types: refused, as before | "After round 20". Derivation: with x[k] = 0 the interpolation is d x[k+1] above k and d x[k-1] below it, and it is open only for d up to 6 e k (2 e k for type 7). So it is at most 6 e k of the neighbour: rounding on the data's own scale, for every scale alike. It is the page's definition for the probability as stored |

# Round 22: just above a whole number, types 4, 5, 6, 8, 9

Written 2026-12-25 13:01:00 UTC, before the code of these rows. The source is ANSWERS.md, "After round 21, third repair for the pull request"; R was not asked. t, r, k, d, e as in round 18.

| Nr | Step | Basis |
|---|---|---|
| 173 | In place of the last sentence of row 160. Types 4, 5, 6, 8, 9, r above k: d up to 6 e k open, beyond that not whole. Open means as in rows 161 and 172: x[k] and the exact interpolation are both worked out; the interpolation is given if they agree, else refused. r below k stays (row 167): whole up to 2 e k, open up to 6 e k. Types 1, 2, 3 and 7 and r = k stay | Point 1. Page, Arguments, fuzz, and Types: floor(np + m) is protected, which does nothing above k, and gamma = 0 is asked of the rest exactly. That the rest is only rounding can't be told from the number. The recorded answers go both ways: 3 for `quantile(c(1, 2, 3, Inf), 0.75 + 2^-53, type = 4)`, Inf at 70% for `quantile(c(1:7, Inf, Inf, Inf), seq(0, 1, 0.1), type = 4)` |
| 174 | Row 171 holds under row 173: the limit above k is still 6 e k, and a quartile is whole with r = k or at least 1/16 away. So no quartile is refused | Derivation in row 171 |

Added 2026-12-25 13:06:19 UTC, after the code and its first test run; no change of the code. The help page quantile was opened again then: its text on fuzz is as row 173 has it.

| Nr | Step | Basis |
|---|---|---|
| 175 | `quantile(c(1:7, rep(Inf, 76)), 0.08, type = 8)` is on the text's list of refusals, but by the text's own rule it is 7: t = 7 + 0.625 * 2^-52, the doubles above 7 are 4 * 2^-52 apart, so r = 7 = k, whole by row 157. The rule is followed, not the example | Point 1: "r above k" and "r = k is whole"; derivation on the left. QUESTIONS.md 11 |

## Row added when quantile() joined Rill

Written 2026-12-25 06:42 UTC, together with the code; it was row 157 until round 18 took that number, row 169 until round 20 did, and row 173 until round 22 did. It only refuses, and gives no result of its own.

| Nr | Step | Basis |
|---|---|---|
| 176 | options(scipen =) and the names. scipen of 0: nothing changes. Above 0: the names stand if none of them has an exponent, else they are refused. Below 0: refused. Without names (names = FALSE, or only missing probabilities) scipen plays no part. OutDec needs no step: Rill's options() refuses any other mark than "." | Page options, scipen: "Positive values bias towards fixed and negative towards scientific notation". So a name without an exponent stays the same above 0, whether the names follow the option or not. Neither that page nor the page quantile says whether they follow it, so the other cases are refused |
