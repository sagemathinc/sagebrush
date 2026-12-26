# Differences from R

## Refused, though courses use it
1. **Time series, where the result stays one**: `EuStockMarkets[, "FTSE"]`, `x[, 1:2]`, `x[]`, `x[, ]`, also with `drop =`. The rule comes with the part `timeseries`. `x[1:3]`, `x[x > 2]`, `x[1:3, ]` and `x[1:3, 1]` work, their result is no series.
2. **Tables with two or more extents**: `table(a, b)[1, 2]`, `tab["yes", ]`, `tab[1:3]`. By TASK.md. The most frequent one.
3. **A matrix of places**: `m[cbind(1:2, 2:3)]`, also a one-column matrix on a one-way table. By TASK.md. 39 of 7,900 odd programs.
4. **Lists, data frames, factors, dates, date-times, time differences**: other parts of Rill.
5. Classes with a way of their own (octmode, hexmode, roman, version numbers, listof, simple.list, warnings, person, bibentry, terms, formula, acf and a few more): R's result keeps something the general rule drops, or R stops.

Since round 2 `noquote()` and `I()` values work.

6. **`t[t > 2]`**: this part reads it, but Rill refuses the comparison `t > 2` of a table before. The same for `names(t)[t == max(t)]`.
7. **Survival times and shingles** (`Surv`, package survival; `shingle`, package lattice): their part keeps the class in R, and the general rule would drop it.
8. **A part of a call by a missing subscript**: `f <- function(x, i) x[i]; f(quote(a + b))` is refused like `quote(a + b)[1]`; R gives the call.
9. **`sapply(l, "[", , 1)`**: Rill's `sapply()` and `lapply()` refuse an empty argument. `sapply(l, "[", 1, TRUE)` works.

## Refused, rare
- A program's own method for `[`, such as `"[.table" <- function(x, i) ...`: Rill doesn't call it yet. Where the part would read the value, it refuses. **For a factor, a date or a data frame, which Rill's own `[` reads, such a method is passed over without a word**, and Rill's own answer comes; it was so before this part.
- A summary's part printed when it is empty or has lost its names (`summary(x)[0]`), or with `quote = TRUE`, or with `na.print =` if a value is missing.
- `prop.table()` and `proportions()` of a part of a summary with `margin =`: an error in R.
- The head of a quoted call written with a name, `quote(f(1))[[1]]`, in `format()`, `names()`, `sprintf()` and other functions that aren't in row 60 of BASIS.md.
- An operator with too few or too many arguments for a value with a class, `"+"(as.Date(1), 1, 2)`: R stops too, or warns (`"&"(factor(1))`).
- `$<-` called by its name with something other than text, `"$<-"(d, a, 1)`: R takes the name `a` as it is written.
- A step of an assignment that reads a part of a matrix, `m[1:3][2] <- 0`, as before.
- `round(factor(1), I(2))` and `"[[<-"(1:3, 2)`: errors in R too.
- A subscript called `x` for a one-way table, `t[x = 1]`: R then handles the class differently (b71, d77, d78).
- Three or more subscripts for a time series with as many extents (made up; `ts()` doesn't make them).
- For a series, noquote and `I()`: a subscript with a name other than `x[i = 1, j = 2]`, such as `x[j = 1, 2]`: R's result depends on the name (f570, g317). Two `drop`. Two of the classes ts, table, noquote, AsIs together.
- A part of a call, a formula, an expression or raw values, `quote(f(a))[1]`: R gives a value (g1212 to g1235). Round 1 stopped with an error, which was wrong.
- `[` called without any object.

## Still printed differently
- **The head of a quoted call written with a string**, `quote("f"(1))[[1]]`, is the text `"f"`, as before this part; in R it is the name `f` (`typeof()` "symbol"), which `startsWith()`, `do.call()` and some others don't take. Formulas, `all.vars()`, `aggregate()`, dplyr's `select()` and labels read such a call as R does.
- **Three subscripts on a data frame in a function**, `f <- function(d, i, j, k) d[i, j, k]; f(mtcars, 1, 1)`: "incorrect number of dimensions", where R, and Rill before, name the missing argument `k`.
- **The header of an operator's error** when the operator is written before a bracket: `"*"(4)` is "Error in `*`(4)", R's "Error in *4".
- **`outer()` with an extra argument** says "operator needs one or two arguments" for every operator, `outer(1:2, 1:2, "==", 3)`, where R's words differ from operator to operator, as before. `$` and `$<-` called by `sapply()` or `outer()` have another text of an error than R's.
- **Too many arguments inside a target**, `names(x, 1)[1] <- "a"`: the error speaks of `names<-`, R's of `names`; `names(x, ) <- "a"` says there are too many, R that argument 2 is empty.
- **A program's own `names<-` or `dim<-`** isn't called by an assignment, as before; with a further argument, `names(x, 2) <- 9`, that is an error now, no longer a wrong value.
- **`head(n = 2)` and `tail(n = 2)`** give 2, where R says that `x` is missing. As before.
- **Classes and errors for a summary, or a part of one**, `s <- summary(x)[1:3]`. The numbers, the text and the names are right, but:
  - `diff()`, `rev()`, `sort()`, `quantile()`, `mad()` and `mean(trim = 0.5)` of an odd number of values, `toupper()`, `tolower()`, `trimws()` and `substr()` lose the class: `class(sort(s))` is "numeric", in R "table". Text then prints with quotes, `sort(summary(c(TRUE, FALSE)))` too, and a part without values as `named numeric(0)`, in R `named character(0)`.
  - `outer()`, `%o%`, `Re()` and `Im()` stop with an error of R's words, "requires numeric/complex matrix/vector arguments" or "non-numeric argument to function", where R gives the result; `outer()` and `%o%` so for a one-way table too.
  - For a whole summary, `format()`, and with a missing value `dnorm()`, `pnorm()`, `dexp()` and `pexp()`, show other digits.

  A whole summary did all this before this part. Its parts were refused before.
- **A complex constant beside a comparison, `&`, `&&`, `|`, `||`, `~`, `!` or an assignment, or before `+` or `-`**, is shown in brackets: `quote(2i == c)` is `(0+2i) == c`, in R `0+2i == c`. As before.
- **`x@"s"`** is shown with its quotes, in R as `x@s`. As before.
- **The header of a matrix without rows**, such as `m[0, ]`, has other spacing if a column label is empty. The printing did so before.
- **`x |> "["(2)`** gives a value; R refuses `[` there.
- **A long call with an assignment inside** may break its line after `<-`, where R doesn't. As before.
- **An array without rows and columns**, `array(1:8, c(2, 2, 2))[0, 0, ]`: the value is R's, but each layer prints as `<0 x 0 matrix>`, where R prints an empty line of labels. `array(integer(0), c(0, 0, 2))` printed so before.
- **A missing argument in other places than a read with `[`**: `x[[i]]` says that the argument is missing (R: "missing subscript"), and `x[i] <- v` stops with that error where R assigns to all of x. Both as before.
- A class from a package that has its own way of reading and isn't in the list of refused classes: we give the general result. 274 class names were tried in round 2 (g1261 to g1534), with R's standard packages loaded; the two found by the second reader, `Surv` and `shingle`, are refused now.
- Too many subscripts, an error in both, with another text: `x[1, , 2]` for a series with fewer extents (R: "unused argument ...", ours: "incorrect number of dimensions"), 30 of 3,900 series programs, 32 of the reader's; `t[i = 1, i = 2]` for a table (R names the argument given twice), 2 of 7,900 odd ones.

## Counts (round 3, all run with the present code)
| Programs, printed with print(), attributes(), str() and typeof() | Run | Same | Refused | Different |
|---|---|---|---|---|
| ordinary, seeds 1, 11, 14, 31, 41 | 5,900 | 5,900 | 0 | 0 |
| odd, seeds 2, 3, 12, 13, 32, 42 | 7,900 | 7,838 | 60 | 2 (text of an error) |
| series, seeds 21, 33, 43 | 3,900 | 1,932 | 1,938 | 30 (text of an error) |
| noquote and I(), seeds 22, 34, 44 | 3,200 | 3,113 | 87 | 0 |
| the second reader's programs of both rounds, usable ones | 16,516 | 13,638 | 2,846 | 32 (text of an error) |

Seeds 41 to 44 are new in this round and were run after the last change of the rules. Of the 1,938 refused series 889 ask for all times (R gives a series again, or an error such as for a column that is not there), 941 have three or more subscripts, 108 have named subscripts, two `drop` or a matrix of places. "Same" for the reader's programs includes the same text of an error; 545 more of the files hold no usable single read. Warnings and error messages are compared too.
