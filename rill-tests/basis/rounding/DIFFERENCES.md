# Differences

## At the top: refusals of something a course or textbook uses
- An operator on a data frame whose result has another number of rows, if its row names are 1, 2, ... or it has one row: `d / table(...)` of two dimensions, `d / NULL` (M108).
- `round()` and `signif()` of a data frame with more digits than rows (R52); one digit fits a data frame without rows.
- A complex power with an exponent beyond 2^25 in size (P10): `(0.6+0.8i)^1e12`.
- `round()` of a date-time, `round(Sys.time(), "hours")` (R40): its result is a broken-down date-time, which belongs to the part on dates; dates and time differences with fewer values than digits (R53).
- Two series without a common time, one a matrix (M104); two objects with rules of different kinds, such as a factor and a Date (M106).
- Two series, one with its start typed as a rounded decimal: `ts(1:14, start = 1949.5, frequency = 12) / ts(1:15, start = 1948.9166667, frequency = 12)` (M112). Way round it: `start = c(1948, 12)`.

## Where our rule wants another value than R prints
"Withdrawn" cases are those of CASES.md that ANSWERS.md, after round 13, gives up for the rule of its points.

| What | Cases | Example: ours, R's | Size |
|---|---|---|---|
| round(): ties before the point are decided on the exact multiples (R48) | 39 and 51, last lines, withdrawn | `round(5e307, -308)`: 1e308, 0 | one unit of the place |
| round(): -308.1 digits are -308 (R50) | 50, line 5, withdrawn | `round(1e308, -308.1)`: 1e308, 0 | one unit of the place |
| round(): fractional digits have no limit from which x stays (R50) | 50, lines 1 and 2, withdrawn | `round(1500000000000000.5, 0.2)`: 1500000000000000, 1500000000000000.5 | 0.5 |
| round(): a zero keeps the sign of x below -308 digits too (R49) | 28, line 3; 42, line 6, withdrawn | `1 / round(-12345, -309)`: -Inf, Inf | sign of zero |
| signif() of very large and very small numbers, where the last figure wanted stands more than 27 places from the point (S27): the last digits | none | Met with constants of physics: `signif(6.62607015e-34, 4)`: 6.626000000000001e-34, 6.626e-34; `signif(9.1093837e-31, 3)`: 9.11e-31, 9.1099999999999986e-31; `signif(8.121e37, 4)`: 8.121e+37, 8.121000000000001e+37. Printed with 7 digits both look alike. Of 18,000 numbers without a tie 11,185 differ | some 1e-15 of the value |
| the same: a 5 behind the last figure wanted may go the other way | none | `signif(3.5e37, 1)`: 4e+37, 3e+37; `signif(-7.7755e-36, 4)`: -7.775e-36, -7.776e-36. Of 6,000 ties each: 722 with 28 to 40 places, 1,901 with 41 to 100, 2,934 beyond | one unit of the last figure wanted |
| signif(), nearer to the point: a lone tie (S27) | none | `signif(2.455e-06, 3)`: 2.45e-06, 2.46e-06; `signif(7.981088495e-06, 9)`: 7.98108849e-06, 7.9810885e-06; `signif(2113.19739955, 11)`: 2113.1973995, 2113.1973996. 3 of 26,024 ties | one unit of the last figure wanted |
| signif(), nearer to the point, 16 to 22 digits: the last digit (S30) | none | `signif(4.668043416083274, 21)`: 4.668043416083274, 4.6680434160832736; `signif(3.341785865826922e-07, 19)`; `signif(5.432823513286329e-09, 16)`. No other is known, and 24,000 calls of the second reader agree | the last digit |
| signif(): with more than 22 digits x stays (S24); R does the same up to 2147483647 digits, from 2147483648 on it takes one figure | 25, lines 3 and 7, withdrawn | `signif(2.5, 1e10)`: 2.5, 2 | up to half the first figure |
| `%/%`: the floor of the exact quotient (M98) | 154, withdrawn | `641.421 %/% 0.171`: 3750, 3751 | 1 |
| `%%`: the exact remainder (M98) | 154, withdrawn | `641.421 %% 0.171`: 0.171, 0 | up to y |
| the same | 157, withdrawn | `-853.7 %% 0.1`: 1.915135e-15, 1.887379e-15; `1e17 %% 0.7`: 0.1441316, 0.146875 | 1e-17 of x |
| the same, large quotients | 158, 171, 173, withdrawn | `1e300 %% 7`: 1, 0; `2^62 %% 0.3`: 0.0666667, 0.2; `5 %% 1e-300`: 4.8e-301, 0; `-397455.70818726206 %% -21.951800954757644`: -18.35190137491672, -18.351901374916736 | up to y |
| a tiny x of the other sign gives y | 164, withdrawn | `1e-300 %% -1`: -1, 0 | y |
| a remainder of zero is +0 | 170, withdrawn | `1 / (-0 %% 1e300)`: Inf, -Inf | sign of zero |
| complex division: exact, so no overflow on the way and no lost small part (D1) | 63, 64, 100 | `(8.98846567431158e+307+0.0018i) / complex(real = -0, imaginary = -0.0286)`: -0.06293706+Infi, NaN+Infi; `z / (1+1i)`: 8.988466e+307+0i, Inf+0i | overflow only |
| complex powers: exact, so a zero part stays zero beside an infinite one (P2) | 83, 84 | `(2+0i)^1024`: Inf+0i, Inf+NaNi | the NaN part |
| powers of an infinite base follow annex G (P21) | none | `complex(real = Inf, imaginary = 0)^2`: Inf+NaNi; not compared with R | any NaN is right (TASK) |
| complex powers with a large exponent: refusal (P10) | 108 (line 2), 109 to 112, 114 | `0.85^1e16i` | refusal |
| hexadecimal numbers: exact below the normal range too, any length (H2) | 199, 202, 240 | `0x1p-1074`: 4.940656e-324, 0; a hexadecimal text with 256 zeros behind the point: 1, 0 | below 2.3e-308; the whole value for the long texts |
| hexadecimal against decimal | 204 | `2.374371854141803e175 == 0x1.7fffffffffffep582`: FALSE, TRUE | last digit |

Signs of zero in complex results (D2: an exactly zero part is +0): `Im((-3+0i)^-3)` is 0, R's -0; `Re((0-4i) / -4)` is 0, R's -0. Seen only through `1/x`.
Two time series whose starts differ by a little more than rounding can do, up to 1e-5 of a step, or whose frequencies differ by less than 2e-5: refusal (M111, M112); R mostly gives a value: `ts(1:4, start = 2001) / ts(2:5, start = 2001.0000001)`. A start or end of the result may differ from R's from about the 13th digit on. `options(ts.eps = )` is looked at.
`signif(1.7976e308, 2)` is 1.7e308, as 1.8e308 is no double (S4, S31); R prints 1.7e308 too, with other last digits.
What is no difference, but may surprise: `signif(1.380649e-23, 3) == 1.38e-23` is FALSE, here as in R, since the last step is a division of doubles (S27). Just below a power of ten x may keep one figure less than wanted, here as in R (S29): `signif(99999.99999999994, 15)` is 1e5.
Complex `signif()` keeps a rule of its own (S25), so a complex number without an imaginary part may go the other way at a tie than the real one. With more than 22 digits the smaller part may lose its last digits, where R leaves it: `signif(10.889539209819343+3.0211703837424545e-12i, 30)`.
Names of a result without elements come from the first operand that has none (M103), also if that one has no names and the second has. A result with several operands without elements may have other names in R; no case shows it.
Warnings before an error aren't shown (M105); R prints them, for example for `head(women, 3) / ts(1:3, start = 2020)`.
Last digits of complex powers may differ, as ours are rounded once: `2^(3-1i)`.
## At the join
- **Our own words** are left where `+` has none of R's for the same event: the warning for `(-Inf)^1e20`, time differences (`x %% 2`, `2 / x`), and data frames beside a list, a data frame of another size or a column that can't be computed. Where both have an event, the words are R's (M117): `1:3 %% 1:2` warns "longer object length is not a multiple of shorter object length". Two faults in one call can be reported in another order: `matrix(1:4, 2) %% matrix(1i, 1)` names the complex operand, R the extents. R also shows a warning of the call before the error, ours doesn't (M105).
- **`x / crossprod(x)` for an x with names: R's answer depends on how the operand is written.** `x / crossprod(x)` has no names, `x[1:2] / crossprod(x)` has them (M116). Rill does the same; `../arithmetic/DIFFERENCES.md`, 0, has the places where it doesn't. `x / as.vector(crossprod(x))` and `x / sum(x^2)` keep the names always.
- The values are the same: 5,670 calls as a statistics course has them, 210 for each joined function, have no other value than those of this file.
- `/` and `^` of plain real numbers go to `../arithmetic/`.
- A complex number with one missing part: P24.
- Recorded cases of `rill-tests/` with another value: `access/test_1.R` power-complex-big-exponents; `arith/test_2.R` intdiv-extended-precision, mod-divisor-past-2-63, mod-divisor-past-2-63-dividend-larger, mod-extended-ties-to-even, mod-loss-of-accuracy; `arith/test_4.R` cx-div-inf, cx-div-overflow, cx-div-smith, cx-pow-inf, cx-pow-integer, cx-pow-precision, cx-pow-whole-from-one; `math/test_1.R` math-digits-beyond-integer-range, math-infinite-digits, math-round-large-digits, math-round-scaling-underflow. Refused: `arith/test_4.R` cx-na-div-zero, cx-na-nan-divide, cx-pow-na-general, cx-pow-one (P24). In our own words: `arith/test_5.R` complex-after-warning-mod, mat-error-complex-mod-one-recycle, mat-error-complex-mod-warn, mat-error-complex-order-first, mat-error-complex-order-warn. By the lexer's rule for hexadecimal numbers below the normal range (H2): `print/test_2.R` number-hex-fraction-large-exponent, number-hex-range.
