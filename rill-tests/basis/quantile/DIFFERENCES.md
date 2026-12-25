# Differences

Where this part answers differently from R 4.5.3 or refuses. "Point" is a point of ANSWERS.md, after round 16, "Repairs" its section "Repairs for the pull request"; these differences are wanted.

## Other results
| Call | Ours | R |
|---|---|---|
| Point 2. Strings, dates, ordered factors with another type than 1 and 3 and nothing to calculate: `quantile("ab", type = 6)` | an error | "ab" five times |
| Point 2. Complex x with NaN in probs | NaN in both parts | NaN+0i |
| Point 3. A table's result | a plain vector with names | a table |
| Point 8. `digits = 1` below 100 probabilities: 0.0951 (K02) | "10%" | "1e+01%" |
| Exact arithmetic, rounded once (DESIGN.md): often the last digit differs, `quantile(c(48.8, 4.1), 0.75)` | 37.625 | 37.624999999999993 |
| Where large numbers cancel the difference isn't only in the last digits: `quantile(c(-1e16, rep(1e16, 5)), .1)`. The double 0.1 lies a little above 1/10. The same holds for every type that interpolates | 0.5551115 | 0 |

## Refused here
- **Positions that are a whole number k but for rounding** ("Repairs", point 1, and "After round 18"; e = 2^-52). R's answers are given where they are recorded:
  - **Type 3 at an even k, from above and from below**, up to 6 e k, unless x[k] and x[k+1] are equal (rows 158, 167). No source says when R gives which of the two:
    - from below: `quantile(1:50, 0.29, type = 3)` (15 in R, x[k+1]); `quantile(1:25, 0.58, type = 3)` (15); `x <- 1:175 + 0.5^(1:175); quantile(x, 0.7, type = 3)` (123); but `quantile(1:125, 0.036, type = 3)` (4 in R, x[k]).
    - from above: `quantile(1:15, 0:10 * 0.1, type = 3)`, at 0.3 and 0.7 (as 3 * 0.1 and 7 * 0.1; 5 and 11 in R). `probs = c(0.3, 0.7)` typed as such works.
    - One such probability refuses the whole call. Of the sizes 2 to 200 with type 3: 7 with 0.01 to 0.99 typed (25, 50, 75, 110, 150, 175, 190), 10 with `0:10 * 0.1`, 19 with `0:20 * 0.05`.
  - Type 2 from below, type 3 from below at an odd k, types 4, 5, 6, 8, 9 on both sides, between 2 e k and 6 e k, if the two answers differ: `quantile(1:10, 0.5 - 2^-51, type = 2)` (5.5 in R); `quantile(1:50, 1 - 0.93, type = 3)` (4 in R).
  - If the two answers agree to 2^-40 of their size, types 4, 5, 6, 8, 9 give the exact interpolation (row 161).
  - Never for types 1 and 7, and quartiles of any type.
- Any `fuzz` but the type's own default ("Repairs", point 2): `quantile(1:1000, .5, type = 2, fuzz = .002)` is 501.5 in R, `quantile(1:100, .55, fuzz = .02)` is 56.
- Complex numbers, if an observation the answer is made of has an infinite part ("Repairs", point 4): `quantile(complex(real = c(1, Inf), imaginary = c(1, 2)), .5)` is Inf+NaNi in R.
- `IQR()` of complex and raw values, lists, data frames (point 7).
- Data frames with na.rm = TRUE that have no rows or a column that isn't a plain logical, whole or double vector (point 6).
- A POSIXlt outside UTC and GMT; with a part beyond 1,000,000; with a fraction in min, hour, mday, mon or year (row 151).
- Classes with their own arithmetic (row 147): numeric_version, octmode, hexmode, roman, integer64, yearmon, yearqtr.
- A factor, or a list with a class, as `probs` (row 47a).
- Names under options(scipen =) below 0, and above 0 if a name has an exponent (row 169): `options(scipen = -5); quantile(1:10)`. With names = FALSE the values are given.
