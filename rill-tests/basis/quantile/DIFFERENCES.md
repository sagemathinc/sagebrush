# Differences

Where this part answers differently from R 4.5.3 or refuses. "Point" is a point of ANSWERS.md, after round 16; these differences are wanted.

## Other results
| Call | Ours | R |
|---|---|---|
| Point 1. Type 8 beside an infinite value: `quantile(c(1:7, Inf), 0.8, type = 8)`, the position is 7 but for rounding | 7, the exact one | not asked; it can be Inf |
| Point 2. Strings, dates, ordered factors with another type than 1 and 3 and nothing to calculate: `quantile("ab", type = 6)` | an error | "ab" five times |
| Point 2. Complex x with NaN in probs | NaN in both parts | NaN+0i |
| Point 3. A table's result | a plain vector with names | a table |
| Point 8. `digits = 1` below 100 probabilities: 0.0951 (K02) | "10%" | "1e+01%" |
| Last digits: `quantile(c(48.8, 4.1), 0.75)`; ours is the exact value, rounded once (DESIGN.md) | 37.625 | 37.624999999999993 |

## Refused here
- A `fuzz` of 1/2 or more; a user's own `fuzz` in the places of rows 140 and 141. With the default fuzz only the next place.
- Type 3 just below an even rank (row 158): 50 values, `probs = 0.29`, `type = 3`; 50 * 0.29 - 1/2 is 13.999999999999998. The exact result is the 14th value, R gives the 15th.
- `IQR()` of complex and raw values, lists, data frames (point 7).
- Data frames with na.rm = TRUE that have no rows or a column that isn't a plain logical, whole or double vector (point 6).
- A POSIXlt outside UTC and GMT; with a part beyond 1,000,000; with a fraction in min, hour, mday, mon or year (row 151).
- Classes with their own arithmetic (row 147): numeric_version, octmode, hexmode, roman, integer64, yearmon, yearqtr.
- A factor, or a list with a class, as `probs` (row 47a).
- Names under options(scipen =) below 0, and above 0 if a name has an exponent (row 157): `options(scipen = -5); quantile(1:10)`. With names = FALSE the values are given.
