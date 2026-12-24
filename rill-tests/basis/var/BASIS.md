# Basis of each step
"Page cor" and "page sd" are the two help pages TASK.md names (opened 18:25 UTC). "Case n" is a number in CASES.md. "Design" is the derivation in DESIGN.md. "Task" is TASK.md. All times are UTC, 2026-12-24.

| No. | Written | Step | Basis |
|---|---|---|---|
| 1 | 18:28 | Formals: var(x, y, na.rm, use); sd(x, na.rm); cov and cor(x, y, use, method); defaults | page cor, Usage; page sd, Usage |
| 2 | 18:28 | y NULL is the same as y left out | page cor, Usage and argument y; cases 21, 54 |
| 3 | 18:28 | `use`: any non-empty beginning of one of the five strings (their first letters differ); otherwise "invalid 'use' argument" | page cor, argument use; cases 42 ("complete"), 32 ("foo") |
| 4 | 18:28 | `method`: any non-empty beginning of one of the three; left out: pearson; otherwise an error in our own words | page cor, argument method; case 47 ("k"); task, Not known 2 |
| 5 | 18:28 | var: `use` if given; else na.or.complete for na.rm TRUE, everything for FALSE; na.rm other than TRUE or FALSE is an error of our own | page cor, Details (var is just another interface); cases 14, 42; task, Not known 2 |
| 6 | 18:28 | var of a factor x: error, before y is looked at | cases 1, 2, 16, 25 |
| 7 | 18:28 | var(NULL): "'x' is NULL" | case 18 |
| 8 | 18:28 | var of a string vector x: turned into numbers, with a warning if some fail | cases 15, 23; against cov/cor: case 49 |
| 9 | 18:28 | cov, cor: x and y must be numeric or logical; factor, string, list, complex: "'x' must be numeric", "'y' must be numeric" | page cor, Details; cases 38, 40, 49, 50 (logical) |
| 10 | 18:28 | A character column in a data frame with rows is refused with that text; in one without rows it passes | case 34 (data.frame(a = c("a", NA)) against data.frame(x = character(0)), and the 0 x 1 character matrix, which is refused) |
| 11 | 18:28 | cov, cor: x a plain vector and no y: "supply both 'x' and 'y' or a matrix-like 'x'" | page cor, Details; cases 41, 54 |
| 12 | 18:28 | x and y with different numbers of rows: "incompatible dimensions" | page cor, argument y; case 39; equal rows pass: case 33 |
| 13 | 18:28 | Missing means NA or NaN, not Inf | cases 17, 34 (NaN with all.obs), 42 (cov with NaN), 46 (Inf) |
| 14 | 18:28 | everything: a cell with a missing contributing value is NA | page cor, Details; cases 17, 42 |
| 15 | 18:28 | all.obs: a missing value anywhere: "missing observations in cov/cor" | page cor, Details; cases 22, 31, 34; without missing values it passes: case 21 |
| 16 | 18:28 | complete.obs: rows with a missing value in any column of x or y are dropped; none left: "no complete element pairs" | page cor, Details; cases 21, 34, 42, 43 |
| 17 | 18:28 | na.or.complete: the same, but NA when none is left | page cor, Details; cases 36, 42 |
| 18 | 18:28 | pairwise.complete.obs: rows are dropped for each pair of columns; none left: NA | page cor, Details; cases 42, 45 |
| 19 | 18:28 | cov with kendall or spearman and pairwise: "cannot handle 'pairwise.complete.obs'"; cor allows it | page cor, Details; cases 53, 55; against them case 45 |
| 20 | 18:28 | No observations: "'x' is empty" for all.obs and pairwise; no complete rows for complete.obs; NA for the other two | page cor, Details (Note that ...); cases 20, 24, 34, 35, 36, 37, 52 |
| 21 | 18:28 | cor, kendall, pairwise, no observations, both x and y given: "both 'x' and 'y' must be non-empty" | case 44; against it cases 37 (pearson) and 45 (not empty) |
| 22 | 18:28 | x without columns: all.obs and pairwise "'x' is empty", complete.obs "no complete element pairs"; the other two refused | case 34 (2 x 0 matrix, data.frame()); pairwise from row 20; else a question |
| 23 | 18:28 | Fewer than 2 observations: NA, no warning | page cor, Details; page sd, Details; cases 17, 46 |
| 24 | 18:28 | A column as integers over a power of two | Design, Aim (a double is an integer times a power of two) |
| 25 | 18:28 | Exact covariance from three integer sums, denominator n - 1 | page cor, Details; Design, Pearson; cases 3, 33 |
| 26 | 18:28 | Spearman: observations below less observations above, over 2, in place of ranks | page cor, Details (R(u)); task, item 3 (mean rank); Design, Spearman; cases 47, 48 |
| 27 | 18:28 | Ranks are taken after rows are dropped, for each pair again when pairwise | page cor, Details |
| 28 | 18:28 | Kendall: sum of products of signs over ordered pairs | task, item 3; Design, Kendall; case 47 (12) |
| 29 | 18:28 | Kendall: counting by groups with a binary indexed tree | Design, Kendall; the tests compare it with the plain double sum |
| 30 | 18:28 | cor = C(a,b) / sqrt(C(a,a) C(b,b)) for all methods | page cor, Description (cov2cor) and Examples (stopifnot for pearson and kendall); Details (spearman is cor of ranks); cases 33, 47, 48 |
| 31 | 18:28 | One rounding: ratio, and root by integer square root | Design, The single rounding |
| 32 | 18:28 | cor never outside [-1, 1], without clipping | page cor, Value; task, item 3; Design (Cauchy-Schwarz) |
| 33 | 18:28 | sd = root of the exact variance | page sd, Details and See Also; task, item 2 |
| 34 | 18:28 | cor with C(a,a) or C(b,b) = 0 and n >= 2: NA, one warning for the call: "the standard deviation is zero" | task, item 3 ("a warning"); case 51; against it case 46 (n = 1, no warning) |
| 35 | 18:28 | Pearson with an infinite value and n >= 2: NaN; NA goes first | the mean is infinite, and infinity less infinity has no value; cases 17, 46; NA first: page cor, Details (everything) |
| 36 | 18:28 | Kendall and Spearman take infinite values in their order | page cor, Details (rank); task, item 3 (order of pairs) |
| 37 | 18:28 | Result too large for a double: Inf; too small: nearest double | task, item 4; Design, The single rounding |
| 38 | 18:28 | Matrix or data frame on either side: a matrix of columns of x by columns of y; a plain vector counts as one column | page cor, Description and arguments x, y |
| 39 | 18:28 | Column names of x and y become row and column names; y left out: names of x on both sides; no names on either side: no dimnames | task, item 3 |
| 40 | 18:28 | Two plain vectors: one number, nothing kept from x | page cor, Description; cases 14, 50 |
| 41 | 18:28 | sd: as.double of x, dims and names dropped; factor is an error of our own; NULL has no observations | page sd, argument x; task, item 2; case 17 (sd(NULL)) |
| 42 | 18:28 | sd, na.rm TRUE: missing values removed | page sd, argument na.rm; case 14 |
| 43 | 18:28 | sd of strings that aren't all numbers: refused | task, Not known 3 |
| 44 | 18:28 | Complex x in var or sd, and complex y in var: refused | task, Not known 1 |
| 45 | 18:28 | var with string y, list, or a matrix or data frame with columns that aren't numeric: refused | no source; task, Not known 3 |
| 46 | 18:28 | cor without y, everything, a column with missing (or, for pearson, infinite) values: refused | the page's sentence gives NA on the diagonal, the mathematics of a variable with itself gives 1; a question |
| 47 | 18:28 | cor of a complete constant column with a column that has missing values: NA, but refused if nothing else in the call settles whether to warn | value: page cor, Details; the warning: no source; a question |
| 48 | 18:28 | cor (pearson) of a constant column with one that has infinite values: refused | rows 34 and 35 give different answers; a question |
| 49 | 18:28 | Vectors with a class other than factor, arrays that aren't matrices, names on the dimnames: refused in var, cov, cor | no source open here; a question |

## Added after the code
These lines were missing from the table when the code was written (18:29); I found them on reading the code against it.

| No. | Written | Step | Basis |
|---|---|---|---|
| 50 | 18:31 | cov, cor: x NULL is an error of our own | page cor, Details (inputs must be numeric; x can't be left out); the text: task, Not known |
| 51 | 18:31 | A data frame without rows and with a column neither numeric nor character: refused | case 34 covers character only; a question |
| 52 | 18:31 | An argument pair without a name stands for the formal after the one before | TASK.md, "in the order of the formal names"; a question for Rill |
| 53 | 18:31 | The sign of cor is that of C(a,b), set by comparison | Design, The single rounding; the first version turned the integer into a double and failed in the random test |
| 54 | 18:31 | var, no complete rows or empty data frame: same rules as cov | page cor, Details ("var is just another interface to cov") |

## Sources not opened
Kendall 1938, Kendall 1945 and Knight 1966: the publishers' pages and JSTOR answered with a check for browsers, so none was read and no step rests on them. The coefficient with ties rests on rows 28 and 30: twice the difference of pairs (task, case 47), scaled as the help page's example demands. Cases 47 and 48, both with ties, fix the result. The counting method (row 29) is derived in DESIGN.md and is not taken from Knight. No publication on accuracy was used; the derivation is in DESIGN.md.

## Written after the reading
Written 2026-12-24, 18:39 UTC, after the second reader's report and CASES-2.md (cases 56 to 70), before the change of the code. "Alone" means: y left out. Where a row replaces an older one, the older one above stays as history and is no longer in force.

| No. | Written | Step | Basis, a case on each side |
|---|---|---|---|
| 55 | 18:39 | cor, x alone, 2 rows or more after rows are dropped: the diagonal is 1, also for a constant column, one with missing values, one with infinite values (pearson, spearman; not pairwise). Replaces row 46 and, for the diagonal, rows 14, 34, 35 | 1: cases 57, 58, 68 (constant), 56, 57, 59 (missing, down to one value left in 56 and 59), 59 (Inf, Inf, Inf). NA: row 56. For a column with some infinite values: the reason for NaN (row 35) holds for Inf, Inf, Inf as well, and the case still shows 1, so the diagonal doesn't follow it. Rows, not values present, are counted: c(1, NA) gives 1 in case 59, one row gives NA in case 60 |
| 56 | 18:39 | The same with fewer than 2 rows: NA on the diagonal | cases 60, 65 (last program), 69 (no rows), 56 and 63 (one complete row); against them case 59 (two rows) |
| 57 | 18:39 | A column with no value at all, 2 rows or more, x alone, everything: refused | open: "2 rows" and "2 rows and some value" both agree with cases 56, 59, 60 |
| 58 | 18:39 | Pairwise, x alone: the diagonal uses the column's own values: fewer than 2 NA, else 1 if they vary; constant or infinite: refused | 1 and NA: case 65; 1 by computation (row 30). Constant: open, no case: the cell can be read as two vectors (NA, case 51) or as a diagonal (1, case 68) |
| 59 | 18:39 | Kendall, x alone, diagonal of a constant column or one with missing values: refused; of a complete column that varies: 1 | 1 by computation (row 30), case 64 (to be run with Rill's data). The others: cases 56 to 59 and 68 are pearson only |
| 60 | 18:39 | Spearman follows the pearson cases 56 to 59 and 68 for diagonal and warnings | page cor, Details: spearman computes cor(R(x), R(y)), missing values kept; the ranks of a constant are constant |
| 61 | 18:39 | The diagonal never causes the warning | case 58: a constant column, no warning |
| 62 | 18:39 | x alone, a constant column and a column with missing values, everything: NA; a warning if the column with missing values comes first, none if the constant comes first. Replaces row 47 for x alone, pearson and spearman | warning: case 59, first program; none: case 58; in case 57 the warning comes from the constant with the third, complete column |
| 63 | 18:39 | x alone, missing values first and then a column of equal infinite values, pearson: NA, no warning | case 59, second program; against it its first program |
| 64 | 18:39 | Exactly one pair of columns that calls for the warning: one warning. More than one such pair: refused. Replaces "one warning for the call" in row 34 | one: cases 51, 57, 59, 68. More: no case, and one warning for the call or one for each pair is open |
| 65 | 18:39 | x and y both given, or kendall: a constant beside missing values is refused, whatever else is in the call | cases 58 and 59 show that the order matters when x is alone; nothing shows it for x with y |
| 66 | 18:39 | cor(d, d) with missing values: NA in every cell with such a column, the diagonal of the table included | page cor, Details (everything); case 42 (two vectors). Cases 56 to 59 show the page's "equivalent to y = x" doesn't hold for the diagonal, so they aren't carried over |
| 67 | 18:39 | x without columns: all.obs "'x' is empty", complete.obs "no complete element pairs", all others refused, pairwise too. Replaces row 22 | case 34 for the two texts. Case 69, last program, has a column and no rows and stays NA by row 20 |
| 68 | 18:39 | var of a data frame x: a string column is turned into numbers; if a string fails, refused | case 70 (a); a failing string has a case only for vectors (15). For cov and cor the error stays: case 34 |
| 69 | 18:39 | var of a data frame x: a factor column counts as its codes if every level used reads as the number of its code; otherwise refused | case 70 (b): factor(c(3, 1, 2)) has codes and labels 3, 1, 2, so the case can't tell which of the two is taken |
| 70 | 18:39 | A data frame with a matrix as a column: refused (F4) | no source says how its columns count; a question |
| 71 | 18:39 | The number of rows of a data frame is the length of its columns; if they differ in length, refused (F4) | rows are observations (page cor, Details: "complete observations (rows)"), columns the variables (Description), so each column has one value for each row |
| 72 | 18:39 | `use` that isn't one non-missing string: an error, with the words of case 32 (F4) | page cor, argument use: "a character string", "must be" one of five; that it is an error rests on the page, the words are borrowed |
| 73 | 18:39 | Infinite values with kendall and spearman: kept (F4), row 36 | the derivation "Infinite values and order" in DESIGN.md |
| 74 | 18:39 | Names of a matrix result, x alone: the column names on both sides, row names of x not used; none: no names | cases 56, 60 to 70 against 57 to 59; row names: cases 61, 66 (last program) |
| 75 | 18:39 | x with y, one of them a matrix: shape and names as in rows 38, 39 | still the page and the task only; no case; a question |

## Written after the second report
Written 2026-12-24, 18:45 UTC, before the change of the code. Only refusals are added.

| No. | Written | Step | Basis, a case on each side |
|---|---|---|---|
| 76 | 2026-12-24, 18:45 UTC | G1. cor, pearson, x alone, 2 rows or more: a column with infinite values has 1 on the diagonal only if all its values are infinite and equal; any other column with an infinite value is refused. Replaces that part of row 55 | 1: case 59, second program (Inf, Inf, Inf). Others: open; the case doesn't rule out that equal values are treated apart |
| 77 | 2026-12-24, 18:45 UTC | G2. var of a data frame x with rows: string and factor columns are turned into numbers only if every column is one of the two; beside a numeric or logical column they are refused. Limits rows 68, 69 | case 70 has a string and a factor column only; whether columns are converted one by one or as a whole is open |
| 78 | 2026-12-24, 18:45 UTC | G3. cor, x alone, everything, pearson and spearman: a constant column with a column with missing values before it and another after it is refused. Limits row 62 | case 59, first program, points to a warning, case 58 to none; no case has both at once |

## Written after ANSWERS.md
Written 2026-12-24, 20:13 UTC, before the change of the code. "Answer n" is a number in ANSWERS.md; its recorded results come from R 4.5.3 and count like cases.

| No. | Written | Step | Basis, a case on each side |
|---|---|---|---|
| 79 | 2026-12-24, 20:13 UTC | cor, x alone: if all pairs that call for the warning share one constant column, there is one warning. Pairs without a constant common to all of them stay refused, and so does more than one pair when x and y are both given or with pairwise. Replaces the refusal in row 64 | answer 1: two pairs with the same constant, one warning; single pairs: cases 51, 57, 59, 68. Two constant columns beside a third: open, since "one for the call" and "one for each constant column" both fit answer 1 |
| 80 | 2026-12-24, 20:13 UTC | cor, pearson, x alone, 2 rows or more, not pairwise: the diagonal of a column with any infinite values is 1. Replaces row 76 | answer 2 (some infinite); case 59 (all infinite); with missing values among them: cases 56, 59 for the missing ones. Beside such a column NaN: answer 2, case 46 |
| 81 | 2026-12-24, 20:13 UTC | A constant is a column whose exact spread is 0, however small its numbers | task, item 4; answer 3; the difference from R is deliberate (DIFFERENCES.md) |
| 82 | 2026-12-24, 20:13 UTC | sd of strings: those that aren't numbers become NA, with one warning "NAs introduced by coercion"; na.rm removes them. Replaces row 43 | answer 5 (sd(letters)); the words: case 15; na.rm: page sd, argument na.rm; without a loss no warning: page sd (as.double) |
| 83 | 2026-12-24, 20:13 UTC | var and sd of a complex vector x, no y: the real parts, with one warning that imaginary parts were discarded. Replaces row 44 for this input | answer 6: 2 and 1.414214 are the values for 0 and 2, the real parts of 1i and 2 |
| 84 | 2026-12-24, 20:13 UTC | The words "imaginary parts discarded in coercion" | answer 6 reports them in indirect speech ("were discarded"); answer 5 does the same with "NAs were introduced", which case 15 shows without "were". To be confirmed |
| 85 | 2026-12-24, 20:13 UTC | Refused: complex x of var with y or as a matrix; complex x whose imaginary parts are all 0 | answer 6 has a vector alone, with an imaginary part that isn't 0; whether the warning comes without one is open |
| 86 | 2026-12-24, 20:13 UTC | na.rm: TRUE or FALSE; one NA is an error; anything else is refused. Replaces that part of row 5 | page cor and page sd, argument na.rm ("logical"); NA: task, Not known 2; others: answer 7 |
| 87 | 2026-12-24, 20:13 UTC | `method` of several strings: refused, no longer an error. Limits row 4 | no basis for an error, the rule of answer 7; one string that isn't one of the three stays an error: task, Not known 2 |
| 88 | 2026-12-24, 20:13 UTC | Arguments are taken by the full formal name that each pair carries; a missing x is reported by Closure. Replaces row 52 | ANSWERS.md, "Rill's side" |

## Written after the fourth reading
Written 2026-12-24, 20:23 UTC, before the change of the code.

| No. | Written | Step | Basis, a case on each side |
|---|---|---|---|
| 89 | 2026-12-24, 20:23 UTC | cor, x alone, everything, pearson and spearman: a constant between two columns with missing values, with a complete column that varies beside it, no other constant: one warning. Limits the refusal in row 78 to calls without such a complete column | That there is a warning: the constant and the complete column call for it, in case 57 also beside a constant pair that calls for none (58). That there is only one: all pairs that may call for it share one constant, answer 1. Whether the pairs with missing values call for it or not no longer matters |
| 90 | 2026-12-24, 20:23 UTC | `method` that is no string (a function, a list, a number): the error of row 4, found by looking at the type first | page cor, argument method ("a character string"); task, Not known 2 (a method that isn't one of the three is an error) |
| 91 | 2026-12-24, 20:23 UTC | Addition to row 82: strings are turned into numbers first, missing values removed after, so the warning comes with na.rm = TRUE as well | case 23 shows this order for var; page sd, See Also: var is the square of sd |
| 92 | 2026-12-24, 20:23 UTC | Replaces row 84: the words "imaginary parts discarded in coercion" | the recorded warning itself, as the coordinator's message of this round gives it: "imaginary parts discarded in coercion" |
