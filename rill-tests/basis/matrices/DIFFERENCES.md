# Differences
## Refusals of things a course or textbook uses
None is known among the ordinary calls: matrix(), t(), products, sums and means, triangles, row(), col().
`t()`, `rowSums()`, `colSums()`, `rowMeans()` and `colMeans()` of a **data frame** are refused until Rill has as.matrix(): `colMeans(iris[, 1:4])`.
Nearest to it otherwise: `lower.tri()` and `slice.index()` of an object with a class of the user's own, and `slice.index(x, TRUE)`.
`t()` of a list with a class is refused: `t(lm(mpg ~ wt, mtcars))`, which R prints without its numbers; `t(eigen(diag(2)))`.
`t()` takes dates and time differences. `sum()` of the result is Rill's own: `sum(t(as.Date("2024-01-05")))` is 19727, an error in R, and `sum()` of a turned time difference of 4 days is 4, without R's "Time difference of 4 days". Without `t()` it is the same.
What goes with these functions and isn't theirs is refused elsewhere: `m[lower.tri(m)]` (a matrix as the subscript of a matrix), `m[1, ]`, printing a matrix that is a list.

## Other refusals (NotSupported)
| What | Why |
|---|---|
| Complex products with an infinite factor, or with NA against NaN in one term | no rule found (obs e.6) |
| MARGIN as logical values or a factor | R's answer depends on the extents (obs d.2, e.15) |
| dims as text or a factor | R gives a value for rowSums() and an error for colSums() (obs d.9, e.17, j.19) |
| Real products whose terms pass 1.8e308 with both signs, so that the sum depends on its order: `c(1.7e308, 1.7e308, -1.7e308) %*% c(1, 1, 1)` | R itself gives Inf, -Inf or NaN for the same numbers, by the function called (obs j.13). One sign only, or one term above all others, gives Inf or -Inf as in R |
| Complex products and Kronecker products that pass 1.8e308 | R: `Inf+NaNi`, `Inf+Infi` or `NaN+NaNi` for the same product (obs j.15) |
| slice.index() with numbers above 2147483647 | R warns and gives missing values (obs j.12) |
| A frame whose row names are missing or don't fit its columns | page row.names: there is no such frame |
| A class vector that isn't in KNOWN_CLASSES (`"zz"`, `c("mine", "roman")`), in three places: in lower.tri() and upper.tri() without two extents; in slice.index() without extents; a list with such a class as data of matrix() | as.matrix(), length() and as.vector() are generic, so any class may behave in its own way (page matrix, page lower.tri). Without a method R treats `"zz"` like a plain vector (obs n.29) |
| An operand of kronecker() with a FUN that Rill's rep() refuses (a table, a list) or whose class it would drop (POSIXct, numeric_version, roman, person) | what FUN gets is rep()'s value |
| A name as FUN that both R and the program have (`sd <- function(x, y) ...; kronecker(a, b, "sd")`) | R looks through base, then the program, then the other packages, and Rill doesn't know which of them has the function |
| POSIXlt in the same three places | R stops with an error in kronecker() (obs l.1); in the others it counts times, not the 11 parts (obs n.20) |
| Complex sums and means with NA beside NaN, or beside infinities of both signs | R: NA in one part and NaN in the other, by the order (obs o.2); Rill has one missing complex value |
| Complex products with NA where finite terms of both signs pass 1.8e308: `c(1e200+0i, -1e200+0i, NA) %*% c(1e200, 1e200, 1)` | R: NaN in one part and NA in the other, or NA in both, by the order (obs o.1, t.1) |
| A factor with codes that have no label; a dist object whose length doesn't fit its Size; a frame without names | there is no such object by the pages |
| t() of a time series with a further class; lists of longer vectors as dimnames | not observed |
| slice.index() of an environment or an expression | its length isn't known here |

## Results that differ from R's on purpose
- Sums and means are the exact sum rounded once (TASK.md). R adds with a wider accumulator (page options, "matprod"), so `rowSums(matrix(c(1, 1e100, 1, -1e100), 1))` is 2 here and 0 in R (obs d.14).
- Products come from the engine, not rounded once; the error is at most n u sum|a||b|. The last digit can differ from R's.
- Complex products and Kronecker products never have -0 as a part; R sometimes has (obs j.16, k.4). Only 1/Re(z) shows it.
- A program that defines its own method of as.matrix(), length() or dim() for one of the classes in KNOWN_CLASSES (or of dim() for any class) gets the standard behaviour here.
- Complex sums and means with NA beside plain numbers: ours is Rill's one missing complex value. R keeps the sum of the other imaginary parts, so `Im(rowSums(matrix(c(1+2i, NA), 1)))` is 2 there and NA here (obs x.2). is.na(), is.nan(), Re() and print() agree. Products have NA in both parts in R too.
- The warning for a third argument of a product is in our own words.
- `kronecker(1:2, 1:2, "*", FALSE, {cat("extra "); 1})`: the same error on both sides; ours reads the further argument first, R doesn't.
- Texts of some errors for wrong types are our own.

## Cases of CASES.md not given
| Cases | Reason |
|---|---|
| 2, 12, 16, 25, 31, 32, 34 | they are about evaluating arguments (stop, break, return, warning inside an argument): not in test_matrices.py, but run with rill-tests/ |
| 4, 7 | need the data set iris; 7 also write.csv() |
| 5, 6, 19 | show write.table(), assignment into a frame, row names of a frame |
| 8, 9, 14, 17, 18, 20, 68, 80 | only the part that calls these functions is run; order(), scale(), apply(), printing of a frame and the like belong to others |
| 61, 63, 67, 69, 73, 78 | show indexing, %% and comparison of a matrix |

## Comparison with R, round 4 (compare/gen.py; `sh compare/all.sh 0`, `1`, `2`; read again without asking: `python3 compare/summary.py`)
18,000 random programs, all asked with the code of that day, before rep() was Rill's own: 7,000 of the general kind (seeds 21 to 27), 2,000 about the findings of round 1 (41, 42), 1,000 products near and beyond the range of doubles (51), 4,000 about the findings of round 2 (61 to 64), 4,000 about those of round 3: arrays with names of their own in all functions, FUN as text, symbol and function, empty operands (71 to 74). Compared: type, extents, dimnames, names, levels, values, warnings, errors; in 71 to 74 also every attribute FUN gets.
| Result | General | Findings 1 | Range | Findings 2 | Findings 3 | Explanation |
|---|---|---|---|---|---|---|
| Same, to the last digit | 5,829 | 1,816 | 762 | 2,994 | 3,612 | |
| Same to 7 digits, last digits differ | 59 | 0 | 0 | 0 | 3 | products and complex sums; the stand-in engine adds plainly |
| Both an error, same text | 1,027 | 111 | 0 | 9 | 248 | |
| Both an error, other words | 37 | 0 | 0 | 0 | 124 | our own words |
| Refused here, error in R | 24 | 0 | 0 | 0 | 0 | |
| Refused here, a value in R | 16 | 73 | 217 | 958 | 8 | classes outside KNOWN_CLASSES, on purpose made often here; complex values with NA, NaN, Inf; the sum depends on its order; slice numbers beyond 2147483647. Findings 3: complex values with NaN, some of them refused by the harness's own `*` |
| Only the sign of a complex zero | 7 | 0 | 4 | 1 | 4 | not visible in print() |
| Different | 1 | 0 | 17 | 38 | 1 | general and findings 3: the harness's own `-` gives no overflow warning. The others: rounding where huge terms cancel. Every differing product lies within twice the bound of BASIS D10, once for each side; every differing sum within 1e-15 of its largest value, ours being the exact sum rounded once |
Classes: 83 objects in 16 calls each (compare/classes.py), 1,344 calls: 938 the same, 336 an error in both, 64 refused (6 of them an error in R), 5 differ only because the test leaves out the attribute "call" of dist and xtabs, 1 (class `c("Date", "factor")`, no real object) is an error here and a value in R.
print(): 1,200 ordinary results (seeds 31, 32): 1,193 the same; the other 7 are wide or have nine rows and more, which the small test printer lays out differently.
The reader's programs with R's stored answers and today's code (run in a copy of check/, where the harness got a function `*`):
| Programs | Calls | Result |
|---|---|---|
| gen3.py, classes and symbols | 6,000 | 6,000 the same (round 3: 13 different, finding 1) |
| csum.py | 856 | 770 the same, 1 last digits, 76 refused, 4 rounding where terms of 1e200 cancel, 5 exceptions in the harness's own `+` and `*` for text (R: an error) |
| real_na31.py, huge terms | 448 | 326 the same, 122 refused |
| replay.py, rounds 1 and 2 | 13,300 | 12,560 the same, 183 last digits, 165 other words, 390 refused (45 an error in R), 2 the harness's own `+` and `sum` |

Round 3 (14,000 programs): out/previous/DIFFERENCES.md; earlier rounds: inside out/previous/.
