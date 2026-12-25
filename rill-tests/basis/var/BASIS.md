# Basis of each step
"Page cor" and "page sd" are the two help pages TASK.md names (opened 18:25 UTC). "Case n" is a number in CASES.md. "Design" is the derivation in DESIGN.md. "Task" is TASK.md. All times are UTC, 2026-12-24.

| No. | Written | Step | Basis |
|---|---|---|---|
| 1 | 18:28 | Formals: var(x, y, na.rm, use); sd(x, na.rm); cov and cor(x, y, use, method); defaults | page cor, Usage; page sd, Usage |
| 2 | 18:28 | y NULL is the same as y left out | page cor, Usage and argument y; cases 21, 54 |
| 3 | 18:28 | `use`: any non-empty beginning of one of the five strings (their first letters differ); otherwise "invalid 'use' argument" | page cor, argument use; cases 42 ("complete"), 32 ("foo") |
| 4 | 18:28 | `method`: any non-empty beginning of one of the three; left out: pearson; otherwise an error in our own words | page cor, argument method; case 47 ("k"); task, Not known 2 |
| 5 | 18:28 | var: `use` if given; else na.or.complete for na.rm TRUE, everything for FALSE; na.rm other than TRUE or FALSE is an error of our own | page cor, Details (var is just another interface); cases 14, 42; task, Not known 2 |
| 6 | 18:28 | var of a factor x: error, whatever y is | cases 1, 2, 16, 25 |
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
| 90 | 2026-12-24, 20:23 UTC | `method` that is no string (a function, a list, a number): the error of row 4 | page cor, argument method ("a character string"); task, Not known 2 (a method that isn't one of the three is an error) |
| 91 | 2026-12-24, 20:23 UTC (reworded in round 16) | Addition to row 82: the warning about lost text comes with na.rm = TRUE as well | our own arrangement, row 165: the warning says that a text could not be read, and dropping the missing value afterwards doesn't undo that |
| 92 | 2026-12-24, 20:23 UTC | Replaces row 84: the words "imaginary parts discarded in coercion" | the recorded warning itself, as the coordinator's message of this round gives it: "imaginary parts discarded in coercion" |

## Round 11: R asked
Written 2026-12-24, 22:40 UTC, before the change of the code. Rows 118 (new wording) and 119: 2026-12-25, about 00:20 UTC, after the last bulk runs; the code of row 119 was changed just before this row was written. "R's order" is no basis (ANSWERS.md, after round 15). Basis of each row: observed with rcheck, R 4.5.3; the programs are named in ASKED.md under the same row number and kept in out/asked/. "By pairs" means pairwise.complete.obs, "ranks" kendall and spearman.

| No. | Step | Replaces |
|---|---|---|
| 93 | One warning about the zero deviation for the call | 64, 79, 89 |
| 94 | OUT (now row 156), see ANSWERS.md, after round 15, point 1 | |
| 95 | Which pairs call for the warning beside missing values: x with y none; y left out: the later column is constant, or the earlier one is and the later one has no missing value | 47, 62, 65, 78 |
| 96 | Diagonal, y left out: 1 from two rows on, all methods, also without any value; by pairs like any other cell | 57, 58, 59 |
| 97 | Constant before infinite: NA with the warning | 48 |
| 98 | Class and shape: without exactly two dims a plain vector; a class other than those of row 99 doesn't matter | 49 |
| 99 | cov, cor: factor, Date, POSIXct, difftime are errors, as vectors and as columns of a frame with rows; (added in round 17) the class "POSIXct" without "POSIXt" too, where R gives a value | 49; 51 (a factor column without rows gives NA: observed, a-I3) |
| 100 | var, x and y; sd: text into numbers; a value is lost if it is there, isn't blank and doesn't read as a number, "NA" included; one warning for each argument | 8, 45, 68, 82 |
| 101 | var, x and y; sd: complex numbers, vector, matrix or frame of numbers with complex ones: real parts, one warning if an imaginary part isn't 0 | 44, 83, 85 |
| 102 | var of a frame in which a column is neither number nor logical nor complex: all columns by way of text. Numbers: OUT (now row 162), see ANSWERS.md, after round 15, point 7 | 68, 69, 77 |
| 103 | No columns: everything and na.or.complete give an empty matrix of the shape p by q; no rows: NA | 22, 67 |
| 104 | "'x' is empty" (all.obs, pairs) and "no complete element pairs" (complete.obs) if x has no row or no column; y without columns alone is no error. Ranks by pairs with y: an error if either is empty; y left out: NA if there are columns | 20, 21, 67 |
| 105 | Matrix or frame as a column of a frame: its columns one by one, named outer.inner or outer.number, a single one by the outer name; (added in round 17) a missing name becomes "NA" in outer.inner (list j, A1); in a frame without rows it stays one column. An inner frame of numbers and logical values counts as numbers, also where the outer one goes by way of text (list n) | 70 |
| 106 | Names of dimnames are dropped | 49 |
| 107 | na.rm read as one truth value; without effect if use is given (page cor, Details: na.rm determines the default for use when that is unspecified) | 5, 86 |
| 108 | method NULL or the three in order: pearson; other sets: error. use as a factor or in a list | 4, 72, 87 |
| 109 | OUT (now row 158), see ANSWERS.md, after round 15, point 3 | |
| 110 | OUT (now row 157), see ANSWERS.md, after round 15, point 2 | |
| 111 | OUT (now row 159), see ANSWERS.md, after round 15, point 4 | |
| 112 | OUT (now row 164), see ANSWERS.md, after round 15, point 9 | |
| 113 | OUT (now row 161), see ANSWERS.md, after round 15, point 6 | |
| 114 | var: a list, function or other thing as x or y is an error | 45 |
| 115 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 116 | OUT (now row 158), see ANSWERS.md, after round 15, point 3 | |
| 117 | OUT (now row 159), see ANSWERS.md, after round 15, point 4 | |
| 118 | OUT (now row 156), see ANSWERS.md, after round 15, point 1 | |
| 119 | OUT (now row 161), see ANSWERS.md, after round 15, point 6 | |

## Round 12: after the second reader's report 11
Rows 120 to 126 written 2026-12-25, 01:38 UTC, before the change of the code. Basis "observed": R 4.5.3 through rcheck, programs in out/asked/. "R's limit" for a tolerance was found by halving an interval 40 times; both sides are named.

| No. | Step | Basis | Replaces |
|---|---|---|---|
| 120 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 121 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 122 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 123 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 124 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 125 | var of a frame with a POSIXlt column: a column of text that is no number: all NA, with the warning of row 102 if a time in it isn't missing. A time is missing if its year and its seconds are. Refused: a time that is infinite, components of unequal length (no source), and a list as another column (row 161) | observed, c-E3, ra-A1, A3, A4; against: ra-A2 (all missing, no warning). Components year and sec: page DateTimeClasses, Details | the refusal |
| 126 | A data frame without names with a matrix or frame as a column: error | observed, ra-B1, B2; against: ra-B3 (no matrix) gives a value | addition to 105 |
| 127 | An argument is a factor only if it is an integer vector with that class; functions and other things without attributes are errors of our own | page factor isn't needed: TASK.md gives RVector its "levels" and "class"; the reader's finding S2 | |
| 128 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 129 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 130 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 131 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 132 | (01:55, before the code.) A data frame whose column is neither a vector nor a list (a function): refused | no source says what it gives, and data.frame() doesn't make one; TASK.md, Before you start 2; the same finding S2 | |

## Round 13: after the second reader's report 12
Rows 133 to 137 written 2026-12-25, 02:55 UTC, before the change of the code. Lists zb and zc stand in out/asked/.

| No. | Step | Basis | Replaces |
|---|---|---|---|
| 133 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 134 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 135 | A data frame without the attribute `row.names` has no rows, whatever its columns hold. Until now the columns told the number: no source, and wrong | observed, ra-C1 (dim is 0 2, var and cor NA), ra-C2 (all.obs, by pairs and complete.obs an error); against: the same columns in data.frame() | the old lines of frame_rows |
| 136 | A factor as a column: a code from 1 to the number of levels gives that level, a higher one a missing text without a warning. A factor without levels: error. Refused: codes that aren't integers, below 1, and levels that aren't text | observed, ra-D1, D2 (higher codes), ra-D4 (no levels); against: ra-D3 (codes that fit); page factor, Value: integer codes and levels of mode character. The refused ones: no source says what they give | addition to 102, 127; before, a Python exception |
| 137 | OUT (now row 160), see ANSWERS.md, after round 15, point 5 | |
| 138 | (02:55, before the code) A matrix or frame inside a frame whose number of rows isn't that of the outer one: refused, as columns of unequal length are. Until now a matrix was cut into wrong columns without a word | data.frame() makes no such object and no source says what it gives; TASK.md, Before you start 2 | addition to 105 |

Notes of round 13:
- Row 127 says "integer vector"; the code asks only for a vector with class "factor" (its type is looked at first), and row 136 looks at the codes where they are used.
- Row 136 also holds for a factor given as `use`, which goes through the same reader (`labels_of`); a code beyond the levels, or a missing one, is then no known `use`: error.
- Row 135, wording put right in round 14 (S1 of report 13): by pairs is an error with pearson; with kendall and spearman the result is NA (observed, zf-A1).
- Row 135 rests on R's `dim`; Rill has to set `row.names` on every data frame, as TASK.md says it does.

## Round 14: after the second reader's report 13
Rows 139 to 142 written 2026-12-25, 03:23 UTC, before the change of the code. Lists zd and ze stand in out/asked/.

| No. | Step | Basis | Replaces |
|---|---|---|---|
| 139 | Row names of two numbers of which the first is missing are the short form: the second is the number of rows, with either sign, a fraction cut off | page row.names, Examples: c(NA, 4L) and c(NA, -4L) as compact storage of four rows; observed, zd-A9 to A14, A18 (0 rows), zd-C1, ze-A7, A8. Against: zd-A2, A30 (the second one missing) and zd-C4 (three numbers, the first missing), where the names are counted | the lines of frame_rows without a row (H2) |
| 140 | Short form whose second number is missing, infinite or beyond the integers (2^31 - 1): error | observed, zd-A3, A5, A6 (missing), A15 to A17 (infinite, 1e10); against: zd-A10 | a Python exception (H1) |
| 141 | Row names that are text or whole numbers, other than the short form: their number is the number of rows, also where some are missing. Row names of another type (double other than the short form, logical, complex, factor, list, function): refused | text and integers: page row.names, Details ("allowed to be integer or character") and Description (length the number of rows); observed, zd-A0, A1, A2, B0, C0, C2, C3 (text, some missing), A30, C4 (integers). Other types: zd-A4, A20 to A28, A31, A32, A38 to A41, ze-A1 to A6, A9: R doesn't let them be set | the same lines (H1) |
| 142 | A vector or matrix, no list, whose class is "data.frame": refused in var, cov and cor, as x, as y and as a column of a frame. Until now it counted as a plain vector or matrix. sd stays as it is | observed, zd-D00 to D32: without row names all NA with a row and column for every element, with other row names an error, with fitting ones the plain result; no page says it. sd gives the plain result in all twelve | a silently wrong value (the same elsewhere: an attribute taken on trust) |

## Round 15: after the second reader's report 14
Rows 143 to 149 written 2026-12-25, 04:19 UTC, before the change of the code. Lists zg and zh stand in out/asked/.

| No. | Step | Basis | Replaces |
|---|---|---|---|
| 143 | The class Date, POSIXct or difftime makes a time only of integers and doubles. Text with such a class is text: row 100 for a vector or matrix, row 102 as a column of a frame, an error in cov and cor | page sd (Arguments: what as.double can turn into numbers, but no factor); observed, zg, data txt, day, tna, tbad: vectors (V), frames (F), matrices (M), the same for all three classes; zh-X, zh-A, zh-Ms. Against: zg, data int (a time: rows 99, 102) | the lines of kind_of and vector_kind that believed the class (H1); a Python exception, and in frames a wrong value |
| 144 | Complex or logical data with such a class, as a vector or matrix or as an element of a list: like the same data without it, also in cov and cor | observed, zg-V and M0 to M2, data cpl, cpi, lgl, lna; zg-Fk; against: data int, an error in cov and cor | the same lines |
| 145 | The same data as a column of a frame: difftime, like the data without the class; Date and POSIXct, refused | difftime: observed, zg-F, Ft, Fl, Fc, Fi, Fn, M3 with T. Date and POSIXct: R's answer changes with the other columns (zg-F0 NA, zg-Fo a value; zh-AL1 an error, zh-AL4 the value 1), no page says how, so TASK.md, Before you start 2 | the same lines |
| 146 | OUT (now row 163), see ANSWERS.md, after round 15, point 8 | |
| 147 | A vector that isn't a list but has the class POSIXlt: sd() and a frame with such a column are refused; var, cov and cor as without the class | observed, zh-Q (sd and the frame: an error; var and cor: the plain result) | in sd a value where R has an error (the same elsewhere) |
| 148 | OUT (now row 159), see ANSWERS.md, after round 15, point 4 | |
| 149 | A result for which the bound of DESIGN.md (1350 bytes a column, 80 a cell) passes 10^10 bytes is refused before it is begun | derivation in DESIGN.md, Memory; the number is our own choice (about 11,000 columns with y left out). R stops too, sooner or later: observed, zh-H (40,000 and 2^31 - 1 columns without a row) | nothing; the same elsewhere: a matrix with 0 rows may claim 2^31 - 1 columns |
| 150 | OUT (now row 163), see ANSWERS.md, after round 15, point 8 | |
| 151 | OUT (now row 161), see ANSWERS.md, after round 15, point 6 | |
| 152 | (04:24, basis put anew in round 16) var of a frame by way of text with a column of class roman, hexmode, octmode or object_size: refused | page matrix, Details: such a frame becomes text through format; none of the opened pages says what numbers come back from the text of these classes, so TASK.md, Before you start 2. Without text beside them they are plain numbers: observed, b-D2, e-D1 (first), bulk-classes | a silently wrong value, for hexmode |
| 153 | OUT (now row 163), see ANSWERS.md, after round 15, point 8 | |
| 154 | (04:54) cov and cor with ranks (spearman, kendall) of an object, not a frame, whose class has its own way of taking elements: refused for a matrix of class roman, hexmode, octmode or numeric_version if use drops rows or pairs; for a plain vector of class numeric_version always; for logical data of class difftime without units always | observed, bulk-classes (6,171 programs): R stops with an error in these, 352 programs, as soon as a value is missing. Against, all values in R and agreeing here: the same objects with pearson; the matrices with use = "everything"; vectors of class roman, hexmode, octmode; the same objects as columns of a frame; the classes object_size, noquote, AsIs, table and unknown ones; difftime with units. No page says when R stops, so a refusal (TASK.md, Before you start 2), also where nothing is missing | a value where R has an error (H1, the same elsewhere) |
| 155 | (04:55) A column of a frame with class difftime but without units, unless its data are text: refused | observed, bulk-classes: in var of such a frame R takes integers and doubles as plain numbers, 12 programs, where the same column with units gives NA and a warning (row 102). What R does beside text or in inner frames wasn't asked, no page says it (TASK.md, Before you start 2). Text without units is text (row 143): observed, asked/zk.out, 7 programs. The page difftime says its objects carry an attribute for the units, and that units must be given with numbers, so by the page's ways such a column isn't made | in var NA and a warning where R has numbers (H1, the same elsewhere) |

Notes of round 15:
- Row 99 speaks of times; since row 143 that means integers and doubles only.
- Row 140, S2 of report 14: setting row names whose count is beyond the integers gives a warning in R ("NAs introduced by coercion to integer range") while the frame is made, before the call of ours begins. It isn't var's or cor's own, so the code doesn't give it.

## Round 16: after ANSWERS.md, "After round 15"
Rows 156 to 165 written 2026-12-25, 05:45 UTC, before the change of the code. There was no report of a second reader in check/ this time; the findings are the nine points of that text ("point n"). A point is a decision of the coordinator and a full basis; the page, case or list behind it stands beside it. Where the result isn't R's, DIFFERENCES.md says so. Lists that rows 125, 126, 135, 136 and 152 named but that are no longer in asked/ were asked again as list ra (or the row rests on a page now).

| No. | Step | Basis, a case on each side | Replaces |
|---|---|---|---|
| 156 | cor: at most one warning about the zero deviation for the whole call, with every method and `use`, and only by the rule of row 95: a column that is constant in the rows used calls for it if the other column has no missing value, or if y is left out and the constant is the later of the two | point 1; warning: cases 57, 59 (first), 68; none: cases 58, 59 (second), 56 (no constant column) | 94, 118 |
| 157 | Ranks by pairs, y left out: a column with itself is a cell like any other: 1 if it varies, NA if it is constant, with the warning of row 156; no error for a single column | point 2; cases 64, 65 (NA for one observation, 1 for a column that varies) | 110 |
| 158 | One row: NA, shape and names as for any number of rows; a missing value with all.obs is an error | point 3; page cor, Details (all.obs; NA for one observation); case 60 | 109, 116 |
| 159 | Different numbers of rows in x and y: "incompatible dimensions" with every method and `use`, and nothing before it: no warning about text or imaginary parts, no other error about the numbers of rows, none about the choice of method and `use`, no refusal for times. Nothing is repeated | point 4; case 39; against: case 33. Errors about an unsuitable x or y themselves may be named instead | 111, 117, 148; in row 21 "no observations" now needs equal numbers of rows |
| 160 | Ranks with complete.obs or na.or.complete, time series: x alone, or beside data that is no series: rows with a missing value are dropped wherever they stand. Two series with the same three numbers in `tsp`: the same rule. Otherwise refused, with the advice to use ts.intersect() or plain vectors. A `tsp` is usable if it is three finite numbers with a frequency above 0; without tolerance, without counting steps. Pearson and other `use` don't look at it. A data frame is no series, whatever its columns are | point 5; page cor, Details (complete observations (rows)); page tsp, Details (start, end, frequency) and argument value (numeric, length 3); page ts.union, Description (ts.intersect restricts to the time covered by all) | 115, 120 to 124, 128 to 131, 133, 134, 137 |
| 161 | var of a data frame with a list as a column, also in an inner frame and also without rows: refused. A POSIXlt column is a time (row 125), an inner frame is a frame | point 6 | 113, 119, 151 |
| 162 | var of a frame by way of text: integers and doubles are used as they are, exactly; text and factors as in rows 100 and 136; logical values, dates and complex numbers NA with the warning | point 7; case 70 (text and factor); row 102 | the part of 102 that was out, 77 |
| 163 | Refused: beside text, several columns in one that are all logical (matrix or inner frame) or a complex matrix of class difftime; and a matrix of times with several columns as a column of a frame | point 8 | 146, 150, 153 |
| 164 | sd of a list, a data frame included: refused; NULL has no observations: NA; other things that are no vector: an error of our own | point 9; case 17 (NULL); page sd, argument x | 112 |
| 165 | One warning about lost text for each of x and y and one about imaginary parts for each; they are given when both arguments are read and their numbers of rows agree | our own arrangement (ANSWERS.md, after round 15, "Also"); in accord with ra-E1, a-N2 and cases 15, 23 | the reasons given in 84, 91, 100, 101 |

Which one of several faults in a call is named first is our own arrangement everywhere; no row rests on an order in R.

## Round 17: "Repairs for the pull request" in ANSWERS.md
Rows 166 to 169 written 2026-12-25, 08:33 UTC, before the change of the code. "Repair n" is a point under that heading; it is a full basis.

| No. | Step | Basis | Replaces |
|---|---|---|---|
| 166 | A complex number of which either part is NA or NaN is a missing element, however it arrives (None, or nan in one part or both). In var (x and y; vector, matrix, column of a frame, inner frame) and sd it then follows the rules for any missing value, with every `use` and na.rm. An infinite part without a nan is not missing | repair 1; page NA, Value ("either its real or imaginary part is NA or NaN"); rows 13 to 18 for what follows; against: rows 83, 101 (both parts there: the real part) | in 101, the real part of an element whose imaginary part is missing: a silently wrong value |
| 167 | The warning about imaginary parts looks at the elements that aren't missing. If only missing ones could call for it, none is given | repair 1 leaves this to us: a missing element has no value, so nothing is lost | in 101, a warning for an imaginary part that is nan |
| 168 | cov and cor: complex data stay an error ("must be numeric"), with a missing part or without, with every `use` | rows 9, 101; page cor, Details (inputs must be numeric); observed, a-N1, b-E1. Repair 1 names cov and cor as well; read as: no value may come out of such an element there either (QUESTIONS.md, 1) | nothing |
| 169 | The label of a code is read from the levels by its place; nothing is built in the number of levels. A code beyond the last level is a missing text as in row 136 | repair 2; page factor, Value (integer codes into the levels); derivation in DESIGN.md, Round 17 | the table of all levels in `labels_of` |

## Round 18: "After round 17" in ANSWERS.md
Row 170 written 2026-12-25, 08:57 UTC, before the change of the code.

| No. | Step | Basis | Replaces |
|---|---|---|---|
| 170 | A factor, as a column or as `use`: first the levels are looked for (none: error), then the type of the codes and of the levels is tested and anything but integer codes and text levels is refused; only then are the codes compared with 1, and one below it is refused. So nothing is compared that has no order, complex codes above all | ANSWERS.md, "After round 17"; check/report-17.md, finding 1; page factor, Value (integer codes, levels of mode character); row 136, whose promise this keeps | the order of the tests in `labels_of` since round 17, which ended in a Python exception for complex codes |
