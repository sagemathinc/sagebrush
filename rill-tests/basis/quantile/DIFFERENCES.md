# Most important: types 1 to 3 beside a jump are refused

`quantile(1:10, (0:10) * 0.1, type = 1)` is refused, an ordinary program for which R gives values. 3 * 0.1, 6 * 0.1 and 7 * 0.1 lie a rounding error above 0.3, 0.6 and 0.7, and one refused probability refuses the whole call. Written as `(0:10) / 10` it is answered.

The rule (rows 71 and 76): with types 1 to 3, a position n p + m that isn't whole but lies within fuzz times n of a whole number is refused, on both sides, unless the readings of the page give the same observation. The page doesn't settle how fuzz is scaled, whether it acts from above, nor what g is after j was lifted. **Proposal 1, the first for the recorder, settles it; then the refusal goes away.** The message names the type and the probability.

Quartiles, IQR() and the default type 7 never meet it. By single pairs, of 20200 with c/100 and n up to 200, 39 are refused for type 1, 39 for type 2 and 18 for type 3. By calls, the sizes n = 1 to 200 that are refused:

| probs | Types 1 and 2 | First | Type 3 | First |
|---|---|---|---|---|
| (0:10) * 0.1 | 40, every multiple of 5 | 5, 10, 15 | 10 | 15, 35, 55 |
| (1:n)/n | 134 | 22, 23, 25 | none | |
| 1 - (1:9)/10 | 40, every multiple of 5 | 5, 10, 15 | 19 | 15, 25, 35 |
| 1 - c(0.9, 0.95, 0.99) | 20, every multiple of 10 | 10, 20, 30 | 23 | 15, 25, 35 |
| (1:99) * 0.01 | 22, among them 100 | 10, 20, 25 | 16 | 15, 25, 30 |
| (1:99)/100 | 10, among them 50 and 100 | 25, 50, 75 | 12 | 25, 45, 50 |
| (1:9)/10 | 3 | 90, 170, 180 | 4 | 45, 85, 165 |

# Cases of CASES.md this version doesn't give, or that weren't checked

No case that could be checked differs. 28 of 30 were checked, all 28 agree.

| Case | State | Reason |
|---|---|---|
| 22 | not checked | A summary of logical values has no quartiles; nothing in it comes from here |
| 30 | not checked | The residual quartiles need the data mtcars, which I wasn't given. It calls quantile_values with 32 residuals and type 7 |
| 20, 21, 23-29 | quartiles only | The other numbers and the layout belong to summary(). Compared with the digits printed |
| 24, third program | caller's part | quantile_values gives NaN for no values, as TASK.md asks; summary() must show NA |

The strings of case 14 were sorted by code point in the stand-in. Rill's own sorting has to take that place.

## Known deviations that no case shows

- The page accepts probabilities up to 2e-14 outside [0, 1], case 13 accepts 2.2e-14. This version accepts up to 2.2e-14.
- IQR rounds once, so its last digit can differ from the difference of the two printed quartiles.
- Types 1 to 3 beside a jump: refused, see the top of this file.
- Types 4 to 9 just below an observation: with the default fuzz the page's formula on the exact position, which can differ from R in the last digits. With a larger fuzz given by the user refused, for example `quantile(1:5, 0.399, type = 4, fuzz = 0.01)`. Types 4, 5, 6, 8 and 9 are also refused there beside an infinite observation (row 73).
- Types 4 to 9 just above an observation aren't refused, as decided: they follow the page's formula, as if fuzz had no effect there. With the default fuzz the other reading differs in the last digits only. With a large fuzz given by the user it can be seen: `quantile(1:5, 0.401, type = 4, fuzz = 0.01)` gives 2.005 here, and would be 2 if the position counted as whole.
- A fuzz with fuzz * n of 1/2 or more is refused for every probability (row 74).
- Type 7 beside an infinite observation isn't refused: its fuzz is 0, so the page has one reading. One spacing then decides between a finite value and an infinite one. Logs of counts with many zeros can meet it: `quantile(log(c(rep(0, 29), 1:72)), 0.29)` has 29 values -Inf and gives -Inf here, while the page's formula at 29/100 gives rank 30, which is 0. Just above a whole position the same holds for types 4 to 9. Quartiles don't meet it.
- A probability made by subtraction is taken as the double it is. 1 - 0.95 is 0.050000000000000044, so `quantile(1:60, 1 - 0.95, type = 1)` gives 4 here, while the page's formula at 5/100 gives 3.
- Last digits can differ from R's, since the exact value is rounded once.
- The sign of a zero: an observation that is -0 stays -0 in both functions. A mean of two different observations that are both zero is 0 without a sign.

## Inputs refused (NotSupported) for want of a basis

- Types 1 to 3 beside a jump; types 4 to 9 just below an observation with a large fuzz of the user, or beside an infinite observation; a fuzz with fuzz * n of 1/2 or more (all above)
- Logical values with types 1 and 3; plain factors with types 1 and 3
- Strings and plain factors without observations, with the other types; IQR of no strings
- Date-times, other classes, lists; NaN as a probability for an ordered factor
- Complex numbers with equal real parts, with missing probabilities, or none at all
- TRUE or FALSE as `fuzz` or `digits`; a list as `probs`
- Names for probabilities between 0 and 1e-10, for `digits` that isn't whole where it matters, and where the two readings of the percentage differ
- IQR of tables, complex numbers, dates and other classes
