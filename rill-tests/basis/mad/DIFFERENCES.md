# Where mad() here differs from R

Written anew 2026-12-24 (round 11), changed in rounds 12 to 16. Of CASES.md only the fourth result of block 3, `median(c(NaN, 1))`, isn't given: it is a call of median(). It serves as a basis (rows 7, 20).

## Values: ours is the exact one
The value is computed exactly from the doubles given and rounded once (DESIGN.md). R rounds on the way. This shows in three ways:
- **Last digits.** The seventh digit can differ when the values are many times larger than the spread. `mad(c(100000000.81474401, 100000000.3668774, 100000000.23473506, 100000000.30513395))` is 0.09795712 here, the exact value, and 0.09795714 in R: the values are about a thousand million times as large as the spread, and the spacing of doubles there is 1.5e-8. When the spread itself is about as small as that spacing, more digits differ: `x <- 1 + c(-5, 0, 1, 5) * 2^-52; mad(x, constant = 1)`: ours 2.5 units of 2^-52, R 3 (a3.13), because R rounds the centre. `mad(x)` and `mad(x, center = median(x))` can differ here for the same reason.
- **Beyond the largest double.** `mad(c(-1.7e308, -1.6e308, -1.5e308), center = 1.7e308, constant = 0.1)`: ours 3.3e+307, R Inf (a3.12), because R's differences overflow.
- **Complex numbers** (round 16). The centre and each distance are exact and rounded once, so the last digit can differ from R's.
- **The name of an element.** With low or high, dates, time differences, tables and a few others keep the name of the element taken. Of elements equally far from the centre ours takes them in the order of x; R's rounding can part them. `mad(structure(c(a = 4.6, b = 3.1), class = "Date"), low = TRUE)`: the same value, named a here and b in R. The other way round, elements that tie only after rounding are kept apart here.

## Refused, where R gives a result
Most are rare:
- `low` or `high` that isn't one TRUE or FALSE: NA, a number such as 1, text, nothing, several values, also where the count is odd and it would make no difference (BASIS.md 107);
- `low = TRUE` or `high = TRUE` and no value in x, or none left after na.rm = TRUE. R ends in an error for plain numbers (SETTLE-ANSWERS.md, S21.3) (109);
- `low` or `high`, an even count, x with names and a class such as AsIs or difftime, and a centre that is an array of one value, if the result would carry a name (110);
- two series without a common time where one is a matrix: if one isn't made of numbers, or if one is of whole numbers, the other not, and the constant is whole too (112);
- a list with an element NA, na.rm = TRUE and a factor as centre (114);
- a class that BASIS.md rows 53 to 59 and 73 don't name: methods for it may exist that mad() can't see;
- a POSIXlt in a time zone other than UTC or GMT, or with parts of different lengths or outside their range. `as.POSIXct()` helps;
- complex x or a complex centre, if a distance, or a product with a finite constant, is beyond the largest double: `mad(c(1e308, 1.79e308), center = 1+2i)` is Inf in R (BASIS.md 123);
- real x and a complex constant, if the median distance is beyond the largest double although x and centre are finite (126);
- a complex constant or a complex centre with NaN in one part: in Rill it may be NA or NaN. For the constant R gives NA for the one and NaN+NaNi for the other (124, 125);
- complex numbers with a class, but for series and AsIs;
- complex series beside a date, a date-time, a difftime or a factor;
- two series whose times are nearly but not quite the same (between 1e-7 and 1e-2 of a step, or frequencies between 1e-12 and 1e-3 of their size apart, or with different times and a frequency below 0.01), or of a frequency above 50000 with any times. These limits are our own, not R's (BASIS.md 96, 119, 120). R does give a value for some of these: `f <- 1e5; mad(ts(c(1,5,2,9,4,7), frequency = f), center = ts(c(1,5,2,9,4,7), start = 1 + 1/f, frequency = f))` is 5.9304 there, but the same with start 2020 is an error (a36.1). Below 50000 it happens too if the start is very large: with start 1e5 and frequency 25000 or 50000 the number of steps isn't exact enough any more, and shifted series are refused as nearly the same, `mad(ts(c(14,1,9,8,20,7), start = 1e5, frequency = 50000), center = ts(c(15,14), start = 1e5 - 1/50000, frequency = 50000))`; R gives a value for some of these and an error for others;
- a series whose times don't fit its values, beside another series (85);
- a series beside an empty array of the same first extent; a difftime beside complex numbers; dates that are arrays; a series that isn't of real numbers beside a factor, a date or a difftime;
- something that is no vector (a function, a call, an environment) with a factor as centre: R's NA or error depends on how many parts it has;
- as constant: a data frame; a factor, a date or a series if the distances are a difftime; a complex difftime; a complex number whose product has no defined part;
- a series without the attribute `tsp`, a difftime without `units` (R itself makes neither);
- na.rm = TRUE for a data frame with columns of classes such as table;
- arguments that weren't matched (QUESTIONS.md 1).

## A data frame without rows and na.rm = TRUE
R counts it as no values, whatever its columns are; ours goes by the columns. `mad(iris[0, ], na.rm = TRUE)` is an error here and NA in R. `mad(mtcars[0, ], na.rm = TRUE, constant = 1L)` is a missing double here, a missing integer in R.

## The count for low and high with two series
Two series are compared at their common times, but whether the count is even, and which rank low and high take, goes by the whole x (BASIS.md 94, 113). R does the same, but it surprises: `mad(ts(c(1,2,4,8,16)), center = lag(ts(c(1,2,4,8,16)), -1), low = TRUE)` is 4.4478, the usual median of the four distances, because x has five values.

## A name R gives and ours doesn't
Two series with exactly one common time: R names the single result x (or NA, where low or high asks for a distance beyond the one there is and the result is NA). Ours gives the same value without that name (BASIS.md 111). So if the constant is a time difference with a name, ours shows the name of the constant, R the x or NA.

## Errors and warnings
The texts are ours, except the one of case 2. A call that ends in an error here gives only the error; R gives warnings before some of them (BASIS.md 105). In which order the arguments are looked at is ours too, so for a call with several faults another one may be reported, or a refusal in place of an error. The number of warnings beside a value is R's in all comparisons.

## How the bulk comparison names these
out/compare.py checks each difference before it calls it explained: "last digits" (our unrounded value lies between the two printed numbers, or within the rounding of the input), "beyond the largest double on the way", "name of an element that ties but for rounding" (the two elements' exact distances are compared), "no name for one common time", and refusals. Warnings are counted only where a call gives a value. Anything else is printed as UNEXPLAINED.
