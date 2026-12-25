# BASIS
Rows written 2026-12-24 21:00 UTC, before any code; rows with a later time in round 2 or 3, before that round's code. Page = help page on stat.ethz.ch, version 4.6.2. Case numbers from CASES.md; "observed a:s1" is program s1 of asked/a.R, answer in asked/a.txt (R 4.5.3 through rcheck). "Derivation" = DESIGN.md.

| # | Step | Basis | Time |
|---|---|---|---|
| 1 | Doubles as whole numbers over one unit; exact sum | Derivation (DESIGN 1); 53-bit doubles and exact results when they fit: Shewchuk 1997, section 2.1/2.2; arranged our own way | 2026-12-24 21:00 UTC |
| 2 | One rounding, to nearest, ties to even; overflow infinite | IEEE 754 as in Shewchuk 1997 section 2.1 (round-to-even); derivation (DESIGN 2); TASK "Accuracy" | 2026-12-24 21:00 UTC |
| 3 | mean = exact sum / n, rounded once, type double; logical as 0/1. The exact value stays where R's last digits are others, also for data that cancel | TASK.md, "What it must do" 1 and "Accuracy and size"; ANSWERS.md, answer 1, and coordinator, round 14, 9; page mean, Value; page logical, Details; cases 44, 57 | 2026-12-25 01:43 UTC |
| 4 | mean of no values is NaN | case 45 (numeric(0)); 0/0 | 2026-12-24 21:00 UTC |
| 5 | x not a number, logical or complex: NA with a warning (text ours); factor, list, data frame, NULL, function too. What is left of a quotient of two factors holds doubles and counts as numbers | page mean, Value; factors are not numeric: page numeric; the quotient: recorded case mean-malformed-factor of rill-tests/vec/test_7.R | 2026-12-24 21:00 UTC |
| 6 | mean of complex values, dates, time differences: refused | TASK "Not known" 2 | 2026-12-24 21:00 UTC |
| 7 | mean: na.rm counts only if a logical of length one that is TRUE, whatever its attributes; else as FALSE | case 53; observed a:m6, b:w2 (classed TRUE strips; factor(TRUE), 1, "TRUE" don't) | 2026-12-24 23:04 UTC |
| 8 | mean: any NA gives NA, else any NaN gives NaN | cases 45, 46 (Inf, -Inf, NA), 58 | 2026-12-24 21:00 UTC |
| 9 | Infinite values in a mean: both signs NaN, else that infinity | cases 46, 50 | 2026-12-24 21:00 UTC |
| 10 | trim outside 0..0.5 to the nearest endpoint | page mean, trim; cases 54, 47 | 2026-12-24 21:00 UTC |
| 11 | trim not zero and a missing value (after na.rm): NA, also for NaN | case 50; on the other side case 45 (NaN, trim 0) | 2026-12-24 21:00 UTC |
| 12 | Delete the same count from each end: the whole part of n*trim, the product taken in doubles | page mean, trim; cases 48, 51, 47; observed b:t1 to t5: 11,611 pairs, among them 859 where the decimal as written gives another count | 2026-12-24 23:04 UTC |
| 13 | trim 0.5: middle value with its own type for odd n, keeping the classes AsIs and noquote, and table if x has no extents; double halfway point for even n | case 49, both sides; 47, 50; observed b:t7, c:a6, c:c1, e:m1 | 2026-12-24 23:04 UTC |
| 14 | trim > 0 and no values: NaN, also at 0.5 | case 50 (0.1); observed a:m1, a:m4 | 2026-12-24 23:04 UTC |
| 15 | trim must be one double or whole number, not a factor, date or time difference; TRUE isn't one; else error, our words. A missing trim: error if a value is left, else NaN. The order in which x and trim are looked at is arranged our own way | observed a:m4, b:t6, c:c2; order: no claim (coordinator, round 14, 7) | 2026-12-25 01:43 UTC |
| 16 | Further arguments of mean are ignored | page mean "..."; by the same words case 33 | 2026-12-24 21:00 UTC |
| 17 | weighted.mean without w: plain mean, but first missing event by position decides (NA, NaN, or the second sign of infinity) | page weighted.mean, Details; cases 3, 11 | 2026-12-24 21:00 UTC |
| 18 | weighted.mean with w, zero weights left out: NA if an NA takes part, else NaN if a NaN does; the same rule for values and weights (row 20) | cases 10, 6 | 2026-12-25 01:43 UTC |
| 19 | Zero weights: the pair is left out, also with missing or infinite x | page weighted.mean, Details; case 13 | 2026-12-24 21:00 UTC |
| 20 | A missing weight: as row 18. NA if an NA takes part, among the values or the weights, else NaN. Which came first doesn't matter. Cases 10 and 18 have three results that differ; they stand in DIFFERENCES.md | our own rule, coordinator, round 14, 2; page weighted.mean, Details: missing weights are not handled specially and give a missing value | 2026-12-25 01:43 UTC |
| 21 | na.rm = TRUE drops pairs with missing x only | page, na.rm; case 10 (c(1,2,3) with NA weight against c(1,NA,3)) | 2026-12-24 21:00 UTC |
| 22 | Exact quotient, one rounding | page formula; DESIGN; TASK | 2026-12-24 21:00 UTC |
| 23 | Infinite weights NaN; infinite x; sum zero; sign of zero | derivation (DESIGN, Infinite values); cases 6, 9, 13, 24 | 2026-12-24 21:00 UTC |
| 24 | No pairs: NaN | cases 10 (all NA), 25 | 2026-12-24 21:00 UTC |
| 25 | Whole x with whole w and a product beyond 2^31-1: NA with the recorded warning | page Arithmetic (integer overflow); case 7: 46341^2 against 46340^2; double weights don't: case 7 | 2026-12-24 21:00 UTC |
| 26 | Lengths differ: recorded text; NULL has length 0. Its place among the checks is arranged our own way | cases 4, 26, 15; order: no claim (coordinator, round 14, 7) | 2026-12-25 01:43 UTC |
| 27 | Text in x or w: recorded text; without w the other recorded text | case 4 | 2026-12-24 21:00 UTC |
| 28 | Both with dim and dims differ: recorded text, after 26 and 27; not when na.rm = TRUE | cases 25, 26 | 2026-12-24 21:00 UTC |
| 29 | weighted.mean: na.rm is read as a condition, always, after the lengths: a number not 0, or the words TRUE, true, True, T: yes; 0, FALSE, false, False, F: no; anything else: error | cases 19, 4; observed a:w1, b:w2, b:w3 | 2026-12-24 23:04 UTC |
| 30 | x missing: recorded text | case 4 | 2026-12-24 21:00 UTC |
| 31 | NULL without w: NaN | case 3 | 2026-12-24 21:00 UTC |
| 32 | Further arguments of weighted.mean are ignored | cases 23, 33 | 2026-12-24 21:00 UTC |
| 33 | Hinges are medians of the two halves of the sorted values, the middle value belonging to both halves when n is odd; median by its usual definition; minimum and maximum are the ends. Written anew in round 2, arranged our own way | Langford 2006 (JSE 14(3)): Method 1 (halves), said there to equal Method 3 (Tukey's hinges); page boxplot.stats, Details (which n give an observation, which the middle of two); DESIGN, Hinges; cases 34, 35, 36: n = 3, 4, 5, 6 | 2026-12-24 21:27 UTC |
| 34 | fivenum drops NA and NaN unless na.rm is no; then five logical NA if one is there; no values, NULL: the same. na.rm is read as in row 29, always: one that can't be read is an error, also if nothing is missing | page fivenum; cases 36, 37, 38; observed a:w1, b:w2 (which values are yes and no); always: coordinator, round 14, 7 | 2026-12-25 01:43 UTC |
| 35 | fivenum names: of the value itself, or of the lower of the two neighbours; ties keep their order | case 37 (median of a, b is a; hinges a and b); ties: page sort, "the order of ties is preserved" for the method it uses on numbers; proposal 9 | 2026-12-24 21:27 UTC |
| 36 | fivenum of infinite values: between two equal ones the same, between opposite ones NaN | case 37 | 2026-12-24 21:00 UTC |
| 37 | summary: six names, quantiles of type 7, exact mean, number of NA and NaN | pages summary, quantile; cases 62, 63, 66, 67, 70 | 2026-12-24 21:00 UTC |
| 38 | summary of nothing left: NA four quantiles and median, mean NaN | case 70; for numeric(0): dropping leaves the same empty set | 2026-12-24 21:00 UTC |
| 39 | quantile.type 1 to 9: one whole number without extents, not a factor, date or time; else error. A logical vector never reads it | page quantile, Types; case 73; observed a:s7, a:s8, a:s9, b:s2, d:d2; ranks held in 1..n: DESIGN | 2026-12-24 23:04 UTC |
| 40 | digits: Rill's signif() of the double nearest to the exact quantile or mean (rows 3, 53), so that `summary(x, digits = 4)` is always signif() of what quantile() and mean() give. Not given: one rounding to a double, none to digits | page summary, digits: names signif(); coordinator, after round 14, 1; reading of digits: observed a:s4; cases 67, 68, 69 | 2026-12-25, at the join |
| 41 | digits: counts are never rounded, a logical vector doesn't read it; NA gives NA, NaN gives NaN (an NA stays); several are used in turn; more than six refused; NULL, none, no number: error | observed a:s3, a:s4, a:s5, b:s1, d:d1 | 2026-12-24 23:04 UTC |
| 42 | summary of logical values: counts of FALSE, TRUE, NA, each only if not zero | cases 64, 65, 72 | 2026-12-24 21:00 UTC |
| 43 | summary: further arguments change nothing; character.method and polar left out | observed a:s1, a:s2 (also by place, and not read); new since 4.6.0 | 2026-12-24 23:04 UTC |
| 44 | Classes count as their numbers. Refused: dates and times; octmode, hexmode, roman, simple.list, numeric_version, integer64, which have rules of their own; summary() of a table (another method) | page UseMethod; observed a:s10, a:m7, a:w6, b:t8 | 2026-12-24 23:04 UTC |
| 45 | Everything else: refusal or error in our words | TASK "Not known" 3 | 2026-12-24 21:00 UTC |
| 46 | fivenum of a one-dimensional array: always again one, with names in dimnames and the dimension's name, also of whole numbers in order and of one value | one rule for all, coordinator, round 14, 4; observed c:a1, d:d4 (arrays of doubles, whole numbers not in order) | 2026-12-25 01:43 UTC |
| 47 | summary(x, na.rm = ...): as without it, missing values are left out and counted | observed a:s1, d:d8 | 2026-12-24 23:04 UTC |
| 48 | fivenum: classes AsIs and noquote stay; table stays but for an x with more than one extent, whose extents are lost; others go | observed b:t8, b:t9, c:a1, c:a6, d:d4; with row 46 a one-dimensional table never loses its extent | 2026-12-25 01:43 UTC |
| 49 | Factors: weighted.mean of a factor with w: a warning, then NA, or NaN if only weights of 0 are left; a factor beside a series (class ts with its times), either way round: refused; without w, or a factor as w: error, without a warning before it; fivenum of a factor: a warning and five double NA. Texts ours | observed a:w5, b:w1, b:f1, b:f2, d:d6; series: coordinator, round 14, 5; no warning before an error: coordinator, round 14, 6 | 2026-12-25 01:43 UTC |
| 50 | weighted.mean with w, without na.rm. A tsp without the class ts: refused. A class ts without a tsp counts as its numbers (row 44). Two series: over other times refused; over the same times numbers if each has one column, or both are matrices of the same extents; else refused. A series beside something else: numbers if that has no extents, or the same extents; else refused. No series: row 28. With na.rm = TRUE the values count, without times or extents, as in row 28 | what is refused: coordinator, round 14, 5; what is a number: observed g:w1, g:w2, h:s1, l:same, l:mts; na.rm: case 25 | 2026-12-25 01:43 UTC |
| 51 | fivenum of text, a list, a function, name or environment: error; weighted.mean the same. A call that ends in an error gives no warning first; so also quantile.type | observed a:f1, b:f1, d:d3, e:w1, e:w2 (that it is an error); no warning: coordinator, round 14, 6 | 2026-12-25 01:43 UTC |
| 52 | taken out in round 14: fivenum of whole numbers gives the exact value (rows 33, 36); no number is lost | coordinator, round 14, 3 | 2026-12-25 01:43 UTC |
| 53 | summary: each number is the exact value, rounded once to a double: the quantile by the page's formula (1 - g)x_j + g x_(j+1) with the exact share g, for all nine types, and the exact mean. Two equal neighbours give the value itself, an infinite one as row 36 | page quantile, Types, and page summary, digits; mean: TASK.md, "Accuracy and size"; exact: coordinator, round 14, 9, and after round 14, 1; infinite: case 37 | 2026-12-25 01:43 UTC |
| 54 | taken out in round 14: type 8 is treated as the others (row 53) | coordinator, round 14, 1 | 2026-12-25 01:43 UTC |

**Order in round 11:** the programs were asked and answered first (asked/a to f), then the code was changed, and the rows of 23:04 were written after the code, not before it as TASK.md wants.

Round 13: row 50 was written three times: 00:31, after j and k were answered (00:41), and with the same-times rule now in it (01:04); each time before the code for it. Rows 40, 50 and 54 were written anew at 2026-12-25 00:31 UTC, before the code; the old ones are in previous-round12/BASIS.md.

Round 12: rows 49, 50, 53 and 54 were written at 2026-12-24 23:55 UTC, before the code; the programs asked/g to i were asked before them. 

Round 11 changed rows 7, 12 to 15, 20, 29, 34, 39 to 41, 43, 44, 46, 47 and added 48 to 52, all from observation; the old rows are in previous-round3/BASIS.md.
Also confirmed by observation: 5 (a:m3), 8, 9, 17, 19, 21, 23 (b:g0 to g7, b:h1 to h7), 16 (a:m5), 25 (b:w4), 28 (b:w5), 35 (c:a4), 36 to 38 (b:g0, a:s6).

Round 14: rows 3, 15, 18, 20, 26, 34, 40, 46, 48 to 51 and 53 were written anew at 2026-12-25 01:43 UTC, before the code; 52 and 54 are out. Row 25 stands as it was; the reason for each is the coordinator's note in ANSWERS.md. The old rows are in previous/BASIS.md; what was observed only for them is cited for nothing here.
