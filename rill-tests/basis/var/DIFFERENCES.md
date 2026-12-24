# Differences from the recorded results
70 cases in CASES.md and CASES-2.md: 65 pass, none differs as far as it can be checked here, 5 wait for data. None of these 70 is refused.

To be run with Rill's own data, not counted as passed:

| Case | Needs | Checked here |
|---|---|---|
| 9 | mtcars | nothing |
| 27 | mtcars, first line | the second line agrees |
| 64 | airquality and mtcars | nothing |
| 69 | mtcars, third program | the four other programs agree |
| 70 | mtcars, second program | the two others agree |

The test holds the columns mpg and hp of mtcars, typed from memory and marked so. They are counted apart and prove nothing about cases 9 and 27. No airquality value was typed.

What the check leaves out:
- Parts of a program that aren't var, sd, cov or cor (mean, median, toupper, tapply, tryCatch) were computed in the test or skipped.
- The heading "Error in <call> :" and the layout of matrices and warnings belong to Rill. Texts, numbers at the decimals shown, shape, names and warnings are compared.
- The help pages' examples with longley and swiss need data that isn't here; the same demands were tested on columns made up for the purpose.

# Deliberate differences from recorded results (ANSWERS.md, 3)
R printed NaN or NA here because squares or products leave the range of the doubles. We give the result of the definition, computed exactly and rounded once, as TASK.md, item 4, asks. The first three have a well-defined correlation, because neither column is constant; the same holds for the fourth.

| Program | Recorded | Here | Reason |
|---|---|---|---|
| x <- c(1e-200, 2e-200); cor(x, x) | NaN | 1 | the squares, about 1e-400, are below the smallest double |
| cor(c(1e-200, 3e-200, 2e-200), c(1e-200, -3e-200, 5e-200)) | NaN | -0.5 | the same |
| cor(cbind(c(1e200, 2e200), c(1e200, 2e200))), off the diagonal | NaN | 1 | the squares, about 1e400, are beyond the largest double |
| cor(cbind(c(1e-200, 2e-200), c(1, 3))), off the diagonal | NA, with the warning | 1, no warning | the first column isn't constant: its standard deviation is about 7e-201, not 0 |

# Recorded programs that are refused (ANSWERS.md, 7)
- var(1:10, na.rm = 1)
- sd(1:10, na.rm = 1)

The help pages call na.rm "logical" and don't say what a number means there. What R gave isn't in the files I have. So both are refused in our own words (row 86) until the recorded results are handed over.

# Known differences outside the cases
- Very large and very small numbers: the result of the definition, rounded once (task, item 4). For example, sd(c(1e300, 2e300, 3e300)) is 1e300, although the variance is beyond the doubles and var gives Inf.
- Digits beyond those recorded can differ from R's: these are the nearest doubles to the exact values.
- A column counts as constant only if all its values are equal, exactly.
- **sd() and var() treat ts, Date and difftime differently.** sd() takes what as.double can turn into numbers (page sd), so sd() of such a vector is a number, as far as Rill's as.double gives one. var(), cov() and cor() need numeric input, and no open source says whether these classes count as numeric, so they are refused there. A user can have sd(x) and be refused var(x) for the same x, until P4 and P7 are recorded.
- The refused inputs in QUESTIONS.md.
