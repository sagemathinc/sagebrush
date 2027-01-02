# Differences

## At the top: refusals of something a course or textbook uses
- An operator on a data frame whose result has another number of rows, if its row names are 1, 2, ... or it has one row: `d / table(...)` of two dimensions, `d / NULL` (M108).
- `round()` and `signif()` of a data frame with more digits than rows (R52); one digit fits a data frame without rows.
- `round()` of a date-time, `round(Sys.time(), "hours")` (R40): its result is a broken-down date-time, which belongs to the part on dates; dates and time differences with fewer values than digits (R53).
- Two series without a common time, one a matrix (M104); two objects with rules of different kinds, such as a factor and a time difference (M106, M118); a factor beside a data frame is an error, as in R.
- Two series, one with its start typed as a rounded decimal: `ts(1:14, start = 1949.5, frequency = 12) / ts(1:15, start = 1948.9166667, frequency = 12)` (M112). Way round it: `start = c(1948, 12)`.

## Where our rule wants another value than R prints
"Withdrawn" cases are those of CASES.md that ANSWERS.md, after round 13, gives up for the rule of its points.

| What | Cases | Example: ours, R's | Size |
|---|---|---|---|
| round(): an exact tie before the point goes to the even digit (R48, R57), **also for ordinary whole numbers** with -5, -9, -11, -15, -17, -18 and -20 to -22 digits; the shares are below | 39 and 51, last lines, withdrawn | `round(250000, -5)`: 2e+05, 3e+05; `round(50000, -5)`: 0, 1e+05; `sum(round(c(850000, 1850000, 2850000), -5))`: 5400000, 5700000; `round(5e307, -308)`: 1e308, 0 | one unit of the place |
| round(): -308.1 digits are -308 (R50) | 50, line 5, withdrawn | `round(1e308, -308.1)`: 1e308, 0 | one unit of the place |
| round(): fractional digits have no limit from which x stays (R50) | 50, lines 1 and 2, withdrawn | `round(1500000000000000.5, 0.2)`: 1500000000000000, 1500000000000000.5 | 0.5 |
| round(): a zero keeps the sign of x below -308 digits too (R49) | 28, line 3; 42, line 6, withdrawn | `1 / round(-12345, -309)`: -Inf, Inf | sign of zero |
| signif(): a 5 behind the last figure wanted (S37). R's help page says that `signif(x, dig)` is `round(x, dig - ceiling(log10(abs(x))))`; R itself doesn't keep to it with these numbers, we follow the page | none | `signif(0.35, 1)`: 0.3, 0.4, where `round(0.35, 1)` is 0.3 in R too; `signif(0.545, 2)`: 0.54, 0.55 (as `round(0.545, 2)` here: 0.54 and 0.55 are held equally far from it, so the even one). `signif(2.345, 3)`, `signif(0.07755, 3)`, `signif(37.995, 4)` agree. Of the 999 ties 0.15, 0.25, ..., 99.95 (a 5 at the second decimal), each to as many figures as stand before the 5, 286 go another way than in R, with the 5 at the third decimal 188, at the fifth 248, at the ninth 159, at the first and before the point none | one unit of the last figure wanted |
| signif() of very large and very small numbers: the double nearest to the decimal (S37) | none | `signif(1.380649e-23, 3) == 1.38e-23`: TRUE, FALSE; `signif(9.1093837e-31, 3)`: 9.11e-31, 9.1099999999999986e-31. Printed with 7 digits both look alike | some 1e-15 of the value |
| signif() just below a power of ten, 14 and more digits (S37) | none | `signif(99999.99999999994, 15)`: 99999.9999999999, 1e5 | one figure |
| signif(), 16 and more digits: 17 give x, 16 the nearest decimal of 16 figures (S8, S37) | 25, lines 3 and 7, withdrawn | `signif(58.154014089152525, 22)`: 58.154014089152525, 58.154014089152533; `signif(2.5, 1e10)`: 2.5, 2 | the last digit |
| `%/%`: the floor of the exact quotient (M98) | 154, withdrawn | `641.421 %/% 0.171`: 3750, 3751 | 1 |
| `%%`: the exact remainder (M98) | 154, withdrawn | `641.421 %% 0.171`: 0.171, 0 | up to y |
| the same | 157, withdrawn | `-853.7 %% 0.1`: 1.915135e-15, 1.887379e-15; `1e17 %% 0.7`: 0.1441316, 0.146875 | 1e-17 of x |
| the same, large quotients | 158, 171, 173, withdrawn | `1e300 %% 7`: 1, 0; `2^62 %% 0.3`: 0.0666667, 0.2; `5 %% 1e-300`: 4.8e-301, 0; `-397455.70818726206 %% -21.951800954757644`: -18.35190137491672, -18.351901374916736 | up to y |
| a tiny x of the other sign gives y | 164, withdrawn | `1e-300 %% -1`: -1, 0 | y |
| a remainder of zero is +0 | 170, withdrawn | `1 / (-0 %% 1e300)`: Inf, -Inf | sign of zero |
| complex division: exact, so no overflow on the way and no lost small part (D1) | 63, 64, 100 | `(8.98846567431158e+307+0.0018i) / complex(real = -0, imaginary = -0.0286)`: -0.06293706+Infi, NaN+Infi; `z / (1+1i)`: 8.988466e+307+0i, Inf+0i | overflow only |
| complex powers: exact, so a zero part stays zero beside an infinite one (P2) | 83, 84 | `(2+0i)^1024`: Inf+0i, Inf+NaNi | the NaN part |
| powers of an infinite base to a real exponent: the infinite part has the sign of the exact direction, a part whose direction is 0 is NaN (P30); to a complex exponent annex G (P21), where the infinite part's sign says nothing | none | `complex(real = 1, imaginary = Inf)^2`: -Inf+NaNi, -Inf+Infi; `complex(real = -Inf, imaginary = 2)^3`: -Inf+NaNi, -Inf+Infi. `(-Inf+0i)^3` is -Inf+NaNi in both | a NaN part, with a complex exponent the sign of an infinite part |
| signif() of a complex number to missing digits is missing (S25) | none | `signif(1+2i, NA)`: NA, 0+0i; `signif(1+2i, NaN)`: NaN+NaNi, 0+0i | the whole value |
| complex powers with a large exponent: exact (P28) | 108 (line 2), 109 to 112, 114, withdrawn | `(0.6+0.8i)^1e12`: -0.9134326+0.4070447i, -0.9134439+0.4070192i; `0.85^1e16i`: 0.2676598-0.9635135i, -0.08584498-0.9963085i | the 7th digit from exponents of about 1e7 on, all digits from about 1e15 on |
| complex powers: exact, so a part that is 0 or tiny beside the other isn't R's | none | `(-4+0i)^0.5`: 0+2i, 1.224647e-16+2i; `(-1+0i)^0.5`: 0+1i, 6.123234e-17+1i; `1i^(1+1i)`: 0+0.2078796i, 1.272895e-17+0.2078796i; `exp(1)^(1i*pi)`: -1+2.89542e-16i, -1+1.224647e-16i | some 1e-16 of the other part |
| round(): the nearer decimal, where the result has 15 or 16 figures, those before the point counted, so from 5 digits on for billions, from 8 for millions, from 11 for thousands | none | `round(8696648.639429836, 8)`: 8696648.63942984, 8696648.6394298356; `round(465397.05284547625, 10)`: 465397.0528454762, 465397.05284547625; `round(3.236043582315, 11)`: 3.23604358231, 3.23604358232 | one unit of the last figure. Of random numbers 2,144 of 5,600 (38 %) with 16 figures, 124 of 6,300 (2 %) with 15, 5 to 7 % in the sizes concerned, none of 45,500 with fewer |
| the same: decimals that end in a 5 just behind the last figure wanted, also with fewer figures | none | `round(0.199992085, 8)`: 0.19999209, 0.19999208; `round(8.9111205, 6)`: 8.911121, 8.91112 | one unit of the last figure; 15 of 124,000 with 3 to 13 digits and up to 14 figures. Rill gave the same values before the join, or refused |
| round() to a power of ten is exact | none | `round(6078679297.83, -5)`: 6078700000, 6078699999.999999 | the last digit |
| round() of a whole number from 2^53 on, by the rule for every number | none | `round(9007199254740993, -1)`: 9007199254740990, 9007199254740992 (x stays) | one unit of the place |
| hexadecimal numbers: exact below the normal range too, any length (H2) | 199, 202, 240 | `0x1p-1074`: 4.940656e-324, 0; a hexadecimal text with 256 zeros behind the point: 1, 0 | below 2.3e-308; the whole value for the long texts |
| hexadecimal against decimal | 204 | `2.374371854141803e175 == 0x1.7fffffffffffep582`: FALSE, TRUE | last digit |

**The ties of `round()` before the point.** Of the first 1,600 numbers half way between two multiples (50000, 150000, 250000, ... for -5 digits), R 4.5.3 takes another multiple than ours:

| Digits | -1 to -4, -6 to -8, -10, -12 to -14, -16, -19 | -5 | -9 | -11 | -15 | -17 | -18 | -20 | -21 | -22 |
|---|---|---|---|---|---|---|---|---|---|---|
| R differs | none | 436 (27 %) | 126 (8 %) | 119 (7 %) | 338 (21 %) | 334 (21 %) | 270 (17 %) | 444 (28 %) | 588 (37 %) | 479 (30 %) |

From -18 digits on many of these numbers are no exact ties, as the doubles are coarser; the nearer multiple is taken. With these digits R's result often isn't the double nearest to the multiple either (`round(50000, -5)` is 99999.999999999985); that is so at -19 digits too.

Signs of zero in complex quotients (D2: an exactly zero part is +0): `Re((0-4i) / -4)` is 0, R's -0; `z / 1` for z = -4 - 0i is -4+0i, whose square root is on the other side of the cut. Whole powers keep the side (P29).
Two time series whose starts differ by a little more than rounding can do, up to 1e-5 of a step, or whose frequencies differ by less than 2e-5: refusal (M111, M112); R mostly gives a value: `ts(1:4, start = 2001) / ts(2:5, start = 2001.0000001)`. A start or end of the result may differ from R's from about the 13th digit on. `options(ts.eps = )` is looked at.
`signif(1.7976e308, 2)` is 1.7e308, as 1.8e308 is no double (S4); R prints 1.7e308 too, with other last digits.
`signif()` of a complex number rounds its parts as the real one does (S38).
`summary(x, digits = )` follows `signif()` (`../means/DIFFERENCES.md`). A tibble shows 3.215 as 3.22 as in R, while `signif(3.215, 3)` is 3.21 (R: 3.22).
Names of a result without elements come from the first operand that has none (M103), also if that one has no names and the second has. A result with several operands without elements may have other names in R; no case shows it.
Warnings before an error aren't shown (M105); R prints them, for example for `head(women, 3) / ts(1:3, start = 2020)`.
Last digits of complex powers may differ, as ours are rounded once: `2^(3-1i)`.
A time difference divided by a complex number prints as in R: `(as.Date("2024-03-01") - as.Date("2024-02-01")) / 1i` is `Time difference of 0-29i days`.
## At the join
- **`round()` and `signif()` of a data frame with a column that isn't numeric** are errors in our own words, "round() needs a data frame whose columns are all plain numbers"; R says "non-numeric-alike variable(s) in data frame: b". **`Re()` and `Im()` of a complex time difference** are an error, "non-numeric argument to function"; R gives a time difference. `sum()` and `mean()` of one lose its class, as for every time difference in Rill.
- **Dates with complex numbers**: `diff()`, `seq()` and a difference with a part that isn't finite are refused (M120); R answers them.
- **Our own words** are left where `+` has none of R's for the same event: time differences (`x %% 2`, `2 / x`), and data frames beside a list, a data frame of another size or a column that can't be computed. Where both have an event, the words are R's (M117): `1:3 %% 1:2` warns "longer object length is not a multiple of shorter object length". Two faults in one call can be reported in another order: `matrix(1:4, 2) %% matrix(1i, 1)` names the complex operand, R the extents. R also shows a warning of the call before the error, ours doesn't (M105).
- **`x / crossprod(x)` for an x with names: R's answer depends on how the operand is written.** `x / crossprod(x)` has no names, `x[1:2] / crossprod(x)` has them (M116). Rill does the same; `../arithmetic/DIFFERENCES.md`, 0, has the places where it doesn't. `x / as.vector(crossprod(x))` and `x / sum(x^2)` keep the names always.
- The values are the same: 5,670 calls as a statistics course has them, 210 for each joined function, have no other value than those of this file.
- `/` and `^` of plain real numbers go to `../arithmetic/`.
- A complex power that lies exactly in the middle of two doubles below the normal range: `(4+0i)^(-537.5)` is half the smallest double, R prints 0+0i.
- A complex number with one missing part, such as `complex(real = 1, imaginary = NA)`: P24; answered are a zero divisor and the power 1 (P31). A plain NA beside a complex number is answered: P25.
- Recorded cases of `rill-tests/` with another value: `access/test_1.R` power-complex-big-exponents; `arith/test_2.R` intdiv-extended-precision, mod-divisor-past-2-63, mod-divisor-past-2-63-dividend-larger, mod-extended-ties-to-even, mod-loss-of-accuracy; `arith/test_4.R` cx-div-inf, cx-div-overflow, cx-div-smith, cx-pow-inf, cx-pow-integer, cx-pow-precision, cx-pow-whole-from-one; `math/test_1.R` math-digits-beyond-integer-range, math-infinite-digits, math-round-large-digits, math-round-scaling-underflow. Refused: `arith/test_4.R` cx-na-nan-divide, cx-na-nan-order, cx-pow-na-general (P24). In our own words: `arith/test_5.R` complex-after-warning-mod, mat-error-complex-mod-one-recycle, mat-error-complex-mod-warn, mat-error-complex-order-first, mat-error-complex-order-warn. By the lexer's rule for hexadecimal numbers below the normal range (H2): `print/test_2.R` number-hex-fraction-large-exponent, number-hex-range.
