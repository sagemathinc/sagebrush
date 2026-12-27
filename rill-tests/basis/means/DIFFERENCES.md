# DIFFERENCES

## What a course may see: other results on purpose (round 14)
By TASK.md and the coordinator's note (ANSWERS.md, "For the round with R"). Counts are from stored answers of R.
| What | Example | R | Ours | How often |
|---|---|---|---|---|
| **Mean of data that cancel** (centred values, residuals, z-scores): both numbers are rounding rubbish around zero, ours is the exact mean (row 3) | `x <- c(1.5, 2.5, 4.5); mean(x - mean(x))` | -1.480659e-16 | -1.480297e-16 | 2,148 of 3,000 means of centred data differ within the 7 digits printed, 88 within the first 3 (reader, round 13); no other sign, at most 5e-20 of the largest value |
| **The same for complex numbers**: the exact mean of each part (row 56) | `x <- complex(real = c(1.5, 2.5, 4.5), imaginary = c(2, 0.1, 9)); mean(x - mean(x))` | -1.480659e-16-1.480297e-16i | -1.480297e-16-1.480297e-16i | 337 of 500 means of centred data differ within the 7 digits printed; none of 2,700 means of data that don't cancel, 1,700 of them printed with 17 digits. One recorded result: `print(mean(complex(real = 0, imaginary = c(1e16, 1, -1e16))), digits = 17)` is 0+0.33365885416666669i in R, 0+0.33333333333333331i with us |
| **NaN before NA in the same part of complex numbers** (row 57): NaN | `mean(c(NaN, NA_real_) + 1i)` | NA | NaN+1i | R's own answer depends on how the numbers were made: `mean(complex(real = c(NaN, NA), imaginary = 1))` is NaN+1i, as recorded, and the same numbers after an addition or a product give NA. They print alike, so we can't tell them apart. 9 of 28 ways to make them; none where NA comes first |
| **`summary(x, digits = )` where a number lies at a half in decimals**: signif() goes by the number as it is held, as its help page says (S37 of `../rounding/BASIS.md`); R's way at a half is another one. Also, R's quartile can be the double beside the exact one (rows 40, 53) | `summary(ToothGrowth$len, digits = 4)` | 1st Qu. 13.08, 3rd Qu. 25.28 | 13.07, 25.27 | 5 of 116 calls, 2 to 5 digits for each of 29 numeric columns of R's own data sets: `mtcars$mpg` with 4 digits, `mtcars$disp` 5, `mtcars$wt` 3, `iris$Petal.Length` 2, `ToothGrowth$len` 4. Always the neighbouring digit, and never away from a half, but for a median of exactly 0 with type 8, where R's value can be a rounding rest: `summary(c(3, 2, -4, 4, -3, -4, 2, 5, -5, -2), digits = 4, quantile.type = 8)` had -3.553e-15 there, and prints alike. `summary(x)` without `digits` isn't concerned |
| **NA or NaN from weighted.mean() with a missing weight**: NA if an NA takes part, else NaN (rows 18, 20) | `weighted.mean(c(1, 2, 3), c(1, NaN, 1))`; `weighted.mean(c(NaN, 1), c(1, NA))` | NA; NaN | NaN; NA | 23,629 of the 163,268 values of the grids (asked/grids.py), which are made of missing and infinite values; cases 10 and 18 |
| **fivenum() of whole numbers above 1073741823**: the exact value, no number is lost (row 33) | `fivenum(c(1L, 1500000000L))` | upper values NA, a warning | 1, 1, 750000000.5, 1500000000, 1500000000 | wherever two middle values add up to more than 2147483647 |
| **fivenum() of a one-dimensional array**: always one again (row 46) | `fivenum(table(5))` (b:t10) | a plain vector with names | an array of 5 with the same names in its dimnames | only for whole numbers in order already, or if one value is left; else R gives an array too |
| **Warnings before an error**: we give the error alone (rows 49, 51) | `fivenum(sum)` | a warning and an error | the error | functions, names, environments; a factor as w; quantile.type a function |

**`mean()` of a time difference** is the number alone (row 61): `mean(diff(as.Date(c("2024-01-05", "2024-01-09", "2024-01-10"))))` prints 2.5, and `Time difference of 2.5 days` in R. `as.numeric()`, `paste()`, `sprintf()`, `cat()` and comparisons give R's text. `class()` is "numeric" and `format()` writes no unit.

**`mean()` of dates** is a date (row 62). What Rill's other functions make of it, `d <- as.Date(c("2024-01-05", "2024-01-09"))`:
- As in R: `as.vector()`, `cbind()`, `rbind()`, `do.call(rbind, ...)`, `array()`, `matrix()`, `unlist()`, `rank()`, `outer()`, `all.equal()` of two dates, `sapply()`, `vapply()`, `mapply()` and `apply()` with a result that holds it, also with names; `[[`, `head()`, `tail()`, `table()`, `factor()`, `as.list()`, `lapply()`, and printing it inside a list.
- Refused, where the mean was a number before it was a date, and complete for the functions called with it alone: `round()`, `trunc()`, `signif()`, `floor()`, `ceiling()`, `sqrt()`, `exp()`, `expm1()`, `log()`, `log2()`, `log10()`, `log1p()`, `!` (R has an error for all of these but `round()` and `trunc()`), `summary()`, `str()`, `data.frame()`, `pretty()`, `prettyNum()`, `plot()`, `cut()`, `sample.int()`, `fivenum()`, `weighted.mean()`, `prop.table()`, `proportions()`, `aggregate()`, `` `[<-`() `` called by name without a value. With further arguments: `format()` with `nsmall`, `digits`, `width` or `big.mark`; `df$m <- mean(d)`; `all.equal(mean(d), 19729)`; `Reduce()` and `Filter()` over it; `format.pval()` if the mean isn't a whole day. `as.numeric(mean(d))` works in all of them.
- An answer here, an error in R: `abs(mean(d))` prints a date; `sum()`, `cumsum()`, `cumprod()`, `cummax()`, `cummin()`, `prod()`, `any()`, `all()` and `La.svd()` take its number. The other way round, `Re()` and `Im()` give a date in R and an error here. They are Rill's functions, and any other date does the same.
- `mean(d) - d[1]` is a time difference, as in R; it was an error while the mean was a number. Rill's functions treat it as any other time difference. An answer here, an error in R: `c(mean(d) - d[1], d)` and `min(mean(d) - d[1], d)` give numbers, and so do `cumsum()`, `cumprod()`, `cummax()`, `cummin()`, `prod()`, `all()` and `any()` of it. Refused here, an error in R: `sqrt()`, `exp()`, `log()` and their kin, `^`, `%%` and `%/%`, so also `sum((d - mean(d))^2)`. Refused here, a value in R: `c()` of it without a date, so also `sapply(s, function(x) c(gap = x[2] - x[1]))`, `round()`, `format()`, `*`, `/`, `summary()`, `str()`. `as.numeric(d - mean(d))` works in all of them. A comparison, `&`, `|`, `%in%`, `` `names<-`() ``, `` `dim<-`() `` or `` `$<-`() `` called by name with this one argument, `` `<`(mean(d) - d[1]) ``, is an error in R and ends in a Python exception here, as for any other value: `` `<`(1) ``.
- **`d - mean(d)`** is a time difference now. Comparing it, and adding or subtracting, take another time difference in the same units or a number, which counts in those units (help page `?difftime`, "Limited arithmetic is available"; by arithmetic on the days for the values): `d[d - mean(d) > 0]`, `abs(d - mean(d)) < 3`, and with `x <- d - mean(d)` also `x == max(x)`, `ifelse(x > 0, ...)`, `x - x[1]`, `range(x)` and `diff(range(x))`. Whole days are added to a date or taken from it: `mean(d) + x`. Refused in words: parts of days and other units beside a date, time differences in two different units, `*` and `/`, and text beside one.
- `max()`, `min()` and `sum()` of a time difference give the bare number, where R keeps the unit: `max(x) - min(x)` is 9 here and `Time difference of 9 days` in R for `d <- as.Date(c("2024-01-05", "2024-01-09", "2024-01-14"))`. The number is right.

## Refusals of things a course may use (round 11)
The ordinary refusals are gone: `summary(x, na.rm = TRUE)`, `trim = 1/3`, na.rm as a number or text, `digits` beside many missing values, `I(x)`, `fivenum(table(x))`.
Still refused (round 14; the reader's list of common refused inputs is looked through below):
1. `summary()` of text, factors, data frames, matrices, tables, complex values and NULL: not this part. If the rest of Rill has them, it must send only plain vectors here. Case 72 has three of them.
2. `weighted.mean()`, `fivenum()` and `summary()` of dates and time differences, `mean()` of dates with a time of day; `weighted.mean()`, `fivenum()` and `summary()` of complex values: other jobs.
3. `weighted.mean()` and `fivenum()` of a data frame: R counts column by column, or stops. Mostly a mistake for one column.
4. `weighted.mean()` with time series, without `na.rm = TRUE` (row 50): two series over different times (R cuts them to the common time, or stops); two over the same times with several columns, unless both are matrices of the same extents; a series beside something with other extents, also a series without extents beside an n by 1 matrix (R often takes the numbers); numbers with a tsp but not of class ts. Two series over the same times, and a series beside a plain vector, work.
   A factor beside a series is refused with any na.rm (row 49; R weights the codes, or gives NA).
5. `summary(x, digits = )` with more than six digits: R adds numbers without a name.
6. Objects of class roman, octmode, hexmode, simple.list, numeric_version, integer64: they have rules of their own.

The reader's list of refused common inputs, and why nothing else was added in rounds 12 to 14: summary() of data frames, factors, text, matrices and tables belongs to other parts (ANSWERS.md, 6); dates, time differences and complex values are to be refused, but for `mean()` (TASK.md, "Not known" 2); data frames in weighted.mean() and fivenum(), two series over different times, more than six digits and the six classes are in no case and in no example of our pages.

## Known differences
- **User's own methods**: a class of the user with methods for `[`, `*`, `+` or sum() would be asked by R inside mean(), weighted.mean() or fivenum(); ours takes the numbers.
- **digits with very large or small values**: also away from a half R's rounded value can miss the decimal in the 16th digit (4.047480719164014e+272 to 3 digits: 4.050000000000002e+272); ours is the nearest double.
- **Quartiles without `digits`**: ours are the exact values rounded once, R's may be another double in the last bit (452 of 6,000 with one decimal). R's own print of both is the same (reader: 10,000 vectors; again 2,000).
- **Last digits**: for data that don't cancel the 15th digit now and then; for data that cancel any digit, in most calls (see the top). Ours is the correctly rounded exact value.
- **`weighted.mean()` of a call or an environment with a w of another length**: both stop, but R by the lengths, without the warning that ours may give: such a value counts as one here.
- **Products below the smallest double**: `weighted.mean(5e-324, 0.1)` is 0 in R, 5e-324 with us: the exact quotient, as TASK.md wants (found by compare.py, round 13).
- **Sign of a mean of zeros**: `mean(c(-0, 0))` and the like are +0 with us; not known for R (the program was withheld and isn't asked again).
- **Order of attributes** of a fivenum() of a table: dim, class, dimnames with us; R's order varies.
- **Texts** of errors and warnings, but for the recorded ones, are ours. Kind and number agree.

## Recorded results we don't give: the exact value is kept (31 results)
R's sum or product leaves the range of doubles though the result is in range (TASK: an intermediate sum never overflows):

| Case | Program | R | Ours |
|---|---|---|---|
| 6 | `weighted.mean(c(1, Inf), c(1.7e308, 1.7e308))` | NaN | Inf |
| 8 | `c(M, 2^960), c(1, 1)` | Inf | 8.988466e+307 |
| 8 | `c(.5, .5), c(M, 2^960)` | 0 | 0.5 |
| 9 | `c(1, 2), c(1e308, 1e308)` | NaN | 1.5 |
| 9 | `c(1.7e308, 1.7e308), c(1, 1)` | Inf | 1.7e308 |
| 9 | `c(1e200, 1), c(1e200, 1)` | Inf | 1e200 |
| 9 | `c(1e200, -1e200), c(1e200, 1e200)` | NaN | 0 |
| 9 | `c(2, 2), c(M, M)` | NaN | 2 |
| 9 | 1 / mean of `c(.25, .25)` and `c(-.25, -.25)` with `c(M, M)` | Inf, -Inf | 4, -4 |
| 28 | `c(M, 2^960)`; `c(M, M)`; `c(-M, -M)` without w | Inf, Inf, -Inf | 8.988466e+307, M, -M |
| 29 | `M/3, 3`; `M/7, 7`; `c(M/5, 2^960), c(5, 1)`; `c(M/5, M/5), c(5, 5)` | Inf | M/3, M/7, 2.996155e+307, M/5 |
| 30 | `c(.5, .5, .5), c(2^959, 2^950, M)`; `c(.5, .5), c(M, 2^960)` | 0 | 0.5 |
| 37 | `fivenum(c(1e308, 1.5e308, 1.7e308, 1.79e308))` | five Inf | 1e308, 1.25e308, 1.6e308, 1.745e308, 1.79e308 |
| 55 | mean of 3, 6 and 7 times the largest double | Inf | the largest double |

NA or NaN: our own rule (row 20; ANSWERS.md, round 14, 2; confirmed after round 14, 2):

| Case | Program | R | Ours |
|---|---|---|---|
| 10 | `c(1, 2, 3), c(1, NaN, 1)`; `c(1, 2, 3), c(1, -1, NaN)` | NA; NA | NaN; NaN |
| 18 | `c(NaN, 1), c(1, NA)` | NaN | NA |

Large values cancel and R's sum has lost the small ones:

| Case | Program | R | Ours |
|---|---|---|---|
| 16 | `weighted.mean(c(1e20, 1, -1e20))`, also with weights 1 | 0 | 1/3 |
| 56 | `mean(c(b, b, -b, -b, 3))`; `mean(c(1e300, 1, 1e-300, -1e300))` | 1.08; 0 | 0.6; 0.25 |
| 59 | `mean(c(b, b, 1, -b, -b))` | 0 | 0.2 |

These differences are more than last digits. TASK.md asks for the exact value in the first and the last group, and the coordinator confirmed it for all of them (ANSWERS.md, answer 1).

## Recorded results not run here
- 12, 20, 27 (first line), 21 and 22 (own methods): method choice is Rill's.
- 14, 15, 31, 32, 33 in part, 40: when an argument is evaluated, or missing in the caller. test/rill-part-means.test.ts and test/rill-part-arguments.test.ts run them on Rill.
- 5 in part: with R's datasets; sapply and split are Rill's.
- 43, 44, 60 (complex means): test/rill-part-means.test.ts and rill-tests/ run them. 72 (text, complex, NULL): refused, see above. 42, 52, 60: median, var, sd, cumsum, order and so on aren't ours.
- 68 to 76: the values are checked against each printed number; layout, format(), rev() and assignment are Rill's. In case 74 R prints 1.0e-08 for the value
  1.5e-08; that rounding belongs to print(), the value we hand over is 1.5e-08.
- 39: the warning comes from as.integer(); our part gives the NA.
- 7: the text of the warning is as recorded; which call R names with it isn't recorded, we hand over the user's call.
