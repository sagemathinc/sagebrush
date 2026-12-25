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
| The same in `IQR()`, in the seventh digit: `IQR(c(100000000.52010915, 100000000.468034, 100000000.52734509), type = 5)` | 0.04448332 | 0.04448333 |
| The sign of a zero: `1/quantile(c(-0, -0), .5, names = FALSE)` | Inf | -Inf |

`IQR(x)` can also differ from the difference of the two quartiles that `quantile(x)` gives: it is the exact difference, rounded once. `IQR(1e10 + c(0.1, 0.25, 0.7, 0.9, 1.3, 1.77))` is 0.8374991; the two rounded quartiles differ by 0.8374996.

### 0 and about 1e-15
Where the observation at a rank is exactly 0 and a probability meets that rank but for rounding, R and ours can change places: one gives 0, the other about 1e-15, and then the whole vector prints with exponents on one side only. The default type gives the exact interpolation for the probability as it is stored (row 172); types 4, 5, 6, 8 and 9 give 0 up to 2 e k and the exact interpolation beyond that (rows 160, 167, 172).

| Call | Ours | R |
|---|---|---|
| `x <- rep(c(0, 1, 2), c(16, 20, 15)); quantile(x, seq(0, 1, 0.1))`, at 30% | 2.220446e-15, the vector with exponents | 0, the vector as `0 0 0 0 1 1 1 1 2 2 2` |
| `quantile(-15:10, seq(0, 1, 0.1))`, at 60% | 2.220446e-15 | 0 |
| `x <- rep(c(0, 1), c(11, 10)); quantile(x, 0.5, type = 8)` | 0 | 1.776357e-15 |

The difference is small on the data's own scale, not always as a number: `quantile(c(rep(0, 7), rep(1e18, 4)), seq(0, 1, 0.1))` gives 888.1784 at 60%, beside observations of 1e18. An ordinary example is `quantile(-6:4, seq(0, 1, 0.1))`: 8.881784e-16 at 60%, not 0.

## Refused here
- **Positions that are a whole number k but for rounding** ("Repairs", point 1, and "After round 18"; e = 2^-52). R's answers are given where they are recorded:
  - **Type 3 at an even k, from above and from below**, up to 6 e k, unless x[k] and x[k+1] are equal (rows 158, 167). No source says when R gives which of the two:
    - from below: `quantile(1:50, 0.29, type = 3)` (15 in R, x[k+1]); `quantile(1:25, 0.58, type = 3)` (15); `x <- 1:175 + 0.5^(1:175); quantile(x, 0.7, type = 3)` (123); but `quantile(1:125, 0.036, type = 3)` (4 in R, x[k]).
    - from above: `quantile(1:15, 0:10 * 0.1, type = 3)`, at 0.3 and 0.7 (as 3 * 0.1 and 7 * 0.1; 5 and 11 in R). `probs = c(0.3, 0.7)` typed as such works.
    - One such probability refuses the whole call. Of the sizes 2 to 200 with type 3: 7 with 0.01 to 0.99 typed (25, 50, 75, 110, 150, 175, 190), 10 with `0:10 * 0.1`, 19 with `0:20 * 0.05`.
  - **Type 7, the default, from both sides, up to 2 e k** ("After round 19", point 1; row 169), if x[k] and the exact interpolation differ:
    - beside an infinite or a huge value: `x <- c(1:16, rep(Inf, 10)); quantile(x, seq(0, 1, 0.1))` (R prints 16 at 60%), the same with 1e18 in place of Inf; `x <- log(c(rep(0, 16), 1:35)); quantile(x, 1 - 0.68)`. `quantile(x, 0.6)` typed as such is 16 in the first.
    - beside a jump that is large against x[k], in finite data too: where x[k] itself is very near 0, `quantile(c(-2, -1, -0.5, -0.4, -0.3, -0.2, 1e-4, 1, 2, 3, 4), seq(0, 1, 0.1))`, at 60%; and in more than about 10,000 observations, `quantile(rep(1:2, c(6601, 4400)), seq(0, 1, 0.1))`, at 60% (QUESTIONS.md 10).
    - Not where x[k] is exactly 0 ("After round 20"; row 172): `quantile(-6:4, seq(0, 1, 0.1))` gives 8.881784e-16 at 60%. Only 0 beside an infinite value is refused: `quantile(c(rep(0, 7), rep(Inf, 4)), seq(0, 1, 0.1))`.
    - Of the sizes 2 to 200 such a position occurs in 9 with 0.01 to 0.99 typed (26, 51, 76, 91, 101, 151, 171, 176, 181), and with `0:10 * 0.1` or `0:20 * 0.05` in 38 (11, 16, 21, ... 196). All other data have a value there, the same as in round 19: 0 of 690,716 values changed, 44 refused, 43 of them with Inf in the data and one beside a value of 6e-5 (against_previous.py).
  - Type 2 from below, type 3 from below at an odd k, types 4, 5, 6, 8, 9 on both sides, between 2 e k and 6 e k, if the two answers differ: `quantile(1:10, 0.5 - 2^-51, type = 2)` (5.5 in R); `quantile(1:50, 1 - 0.93, type = 3)` (4 in R).
  - If the two answers agree to 2^-40 of their size, or if one of them is exactly 0 and both are finite, types 4 to 9 give the exact interpolation (rows 161, 169, 172).
  - Never for type 1, and never for the quartiles and the median of any type, so never in `IQR()` and `summary()` (row 171).
- Any `fuzz` but the type's own default ("Repairs", point 2): `quantile(1:1000, .5, type = 2, fuzz = .002)` is 501.5 in R, `quantile(1:100, .55, fuzz = .02)` is 56.
- Complex numbers, if an observation the answer is made of has an infinite part ("Repairs", point 4): `quantile(complex(real = c(1, Inf), imaginary = c(1, 2)), .5)` is Inf+NaNi in R.
- `IQR()` of complex and raw values, lists, data frames (point 7).
- Data frames with na.rm = TRUE that have no rows or a column that isn't a plain logical, whole or double vector (point 6).
- A POSIXlt outside UTC and GMT; with a part beyond 1,000,000; with a fraction in min, hour, mday, mon or year (row 151).
- Classes with their own arithmetic (row 147): numeric_version, octmode, hexmode, roman, integer64, yearmon, yearqtr.
- A factor, or a list with a class, as `probs` (row 47a).
- Names under options(scipen =) below 0, and above 0 if a name has an exponent (row 173): `options(scipen = -5); quantile(1:10)`. With names = FALSE the values are given.
