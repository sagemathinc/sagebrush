# Differences

## What a course or textbook uses
0. **A named vector with a 1 x 1 matrix as second operand** isn't refused any more, but **R's answer depends on how the operand is written**: `c(a = 1, b = 2) * crossprod(x)` has names, and with `v <- c(a = 1, b = 2)`, `v * crossprod(x)` has none (rows 58, 76). Rill follows this for a variable, in brackets or not, and for what is computed or written on the spot. In R the names also go in some other places where the value is held somewhere: `(+v) * m`, `l$v * m`, `{v} * m`, `(w <- v) * m`, `f(v) * m` if `f` hands its argument on, `do.call("*", list(v, m))`, `Reduce("*", list(v, m))`, `sapply(list(v), "*", m)`, and at times in a loop. Rill keeps them there. The values are the same.
1. Division and powers of complex numbers: answered by `../rounding/` since the join.
2. **Comparison with a list** (`list(1, 2) == 1`): lists are another part. With functions, calls and symbols too: they can't be told apart here (QUESTIONS 2).
3. **Factors, dates, date-times, time differences, data frames, version numbers** as operands, in `abs()`, `sign()` and as first argument of `any()`, `all()`: other parts. At the join: factors and Dates are answered by Rill's own functions as far as those go, `/ ^ %% %/%` of data frames and time differences by `../rounding/`, `abs()` of a time difference here; the rest stays refused. A factor beside a data frame is R's error, beside a time difference a refusal (R warns and mixes the attributes of both, and mostly can't print the result).
4. **Two time series** with columns (`x + y` of two `mts`), or with only one common time: R names the result after the text of the call, `x.Series 1`. `xor()` of one series and names or extents. Two plain series over different times, `x - lag(x, 1)`, and a series beside a matrix are given since round 2.

## Rare refusals
- Complex + - * where NA meets NaN (for * also an infinite part), and a complex product without any defined part though an operand is infinite. No open rule fixes the result.
- `+ - *` with an empty whole-number vector that has attributes besides names and extents, result whole: R keeps them if it is written in place and drops them if it is held in a variable (row 63).
- Two time series whose times or frequencies are nearly the same (1e-7 to 1e-5 of a step): R's bound isn't known (row 67).
- `any()`, `all()` that reach a function, call, environment or data frame; lists in them with empty elements. R stops or converts.
- Raw bytes: `RVector` has no such type.
- `xor()` of a table of two and more variables, as `>`, `&` and `!` of one are refused: R prints the names of the variables, Rill's `print()` of a matrix can't yet (row 80).

## Differences that stay visible
- **Start and end of two series over their common window**: the start is the later of the two, the end `start + (n-1)/frequency`. Their last digits are our own; R's can differ (rows 64, 67). `x <- ts(1:6, start = c(1, 9), frequency = 12); y <- lag(x, -1); cat(sprintf("%.17g", tsp(x + y)))`: R prints 1.75 and 2.0833333333333335, ours has 1.7499999999999998 and 2.083333333333333. With starts 1e-8 apart, `ts(1:4) + ts(4:1, start = 1.00000001)`, R gives 1 and ours 1.00000001. Not seen at 7 digits; `==` and `identical()` on the times see it. The values are the same. In round 3: 63 of 4,000 calls. No rule was fitted.
- **Sign of a zero from `^`**: if the base is zero or infinite, a result that is zero comes without a sign. That is our own arrangement; whether R has the same sign isn't claimed, and our comparisons with R leave the sign out. C has -0 for odd y: `(-0)^3`, `(-Inf)^-3` (rows 10, 11).
- **NA beside NaN**: the result follows R by operator, types and lengths (1,036 calls on a grid). R's page says this depends on the platform. In byte-compiled functions `NaN + NA_integer_` is NaN, at top level NA (p4); we always do the second.
- **Attribute order** if an operand carries further attributes: 16 of 8,000 random calls and 2 of 2,116 shape pairs in round 2, because R's order isn't the same for all types. The attributes are the same.
- `!x`, and `-x` of a logical x, for an array with one extent and dimnames: R also stores names, seen only in `attributes()`. 5 calls.
- **A warning before an error**: a one-extent or other array of whole numbers beside a longer vector stops in both with the same words, but if a sum passes the bound R first warns about it, ours doesn't. 2 of 8,000 random calls in round 3.
- **Words of errors and warnings**: 27 of 8,000 random calls and 144 shape pairs stop in both with other words; the warnings for `(-Inf)^y` beyond 2^64 and for series without a common time have our words.

## Cases of CASES.md
Given, on the values of the case: 1, 2, 4, 5, 6, 8, 9, 10, 11, 12, 13 (without `sum`), 14 (`1/3` and `==`), 15, 16, 24, 25, 27, 28, 29, 31 (`sign`), 32 (`abs`), 33, 34 (the comparison), 36, 37 (the error).
Not run, because they need functions of other parts and this part supplies only `==`, `>`, `&`, `all()`, `any()`, `abs()` or `isTRUE()` in them: 3, 7 (qpois, qbinom), 17 and 20 (all.equal; the `==` line of 17 is tested), 18, 19, 21, 22 (random numbers), 23 (sapply, sd), 30 (pt), 35 (scale, sqrt).
Withdrawn, not used for any step: 26, 38, 39.
No case is known to come out differently.

## At the join
Recorded cases of `rill-tests/` that this part refuses now: `arith/test_4.R` cx-mul-annexg (a complex product without a defined part though an operand is infinite, row 15), cx-na-nan-order (row 57). With words of our own, standard output unchanged: `mat/test_4.R` inf-power-warning, outer-inf-power-warning (row 60).
