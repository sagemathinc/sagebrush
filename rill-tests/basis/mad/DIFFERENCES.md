# Cases of CASES.md this version doesn't give

Written 2026-12-24 18:34 UTC, after the tests; changed 2026-12-24 18:37 UTC.

- **Block 3, fourth result, `median(c(NaN, 1))`**: a call of median(), not mad(). median() isn't part of this hand-in. The result is used as a basis (rows 7 and 20).

All 19 other results are given. For block 2 the test checks the message; the line "Error in mad(...)" comes from the call passed on to RError and can only be checked in Rill.

## Where R may give something else, outside CASES.md
- **Last digits.** The centre isn't rounded, and there is one rounding in all. R's digits beyond the seventh may differ.
- **`mad(x)` and `mad(x, center = median(x))` can differ** when the spread is about as small as the spacing of doubles. The default centre here is the exact median; `median(x)` handed over as a value is rounded to a double. Example: `x <- 1 + c(-5, 0, 1, 5) * 2^-52`, with u = 2^-52. The exact median is 1 + u/2, the distances are 5.5u, 0.5u, 0.5u, 4.5u, and `mad(x, constant = 1)` is 2.5u. As a double the median is 1, the distances are 5u, 0, u, 5u, and `mad(x, center = 1, constant = 1)` is 3u. R may differ from this version in the same way.
- **Differences beyond the largest double.** The distances are exact, so they can't overflow. Example: `mad(c(-1.7e308, -1.6e308, -1.5e308), center = 1.7e308, constant = 0.1)` gives 3.3e+307. In double arithmetic `abs(x - center)` is already Inf there, and so would be the result.
- **An NA in x without na.rm, with a given centre and low or high**: refused (row 12b). The help page says NA, but cases 5.1 and 5.2 show that an undefined distance doesn't always lead to NA there. See PROPOSALS.md, 3.
- **Refusals**: rows 3, 4, 5, 6, 9, 11, 12b, 22 and 23 of BASIS.md. R probably gives a result for some of these.
