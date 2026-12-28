# Differences

## Refused, though a course or textbook may use it
- Times of day and time zones: as.Date(), difftime() and the like of POSIXct or POSIXlt values.
- summary() of a matrix of dates. (Not tried: summary() of a data frame, which isn't ours.)
- cut(d, n) when two intervals would begin on the same day, for example `cut(as.Date("2024-01-01") + 0:1, 5)`. With `labels =` it works.
- as.character(d, "%d.%m.%Y") with the format by place; format() does it.
- Reading a week without a year ("%U %u").
- seq(d, by = "month", length.out = 0).
- `round(d, units = "month")` and `signif(d, units = ...)`, also for differences: dates are rounded to days only. For the start of a month use trunc(); for a difference change the units first.
- `&` and `|` between a date or a difference and another classed value, for example `as.Date("2024-01-01") & as.difftime(1, units = "days")`; R gives values with a warning.

## Cases of CASES.md that come out differently
- 226: the text of the error for `units = "foo"` is in our own words.
- 230: the warning has no `In f(...)` before it.
- 120: a date plus a complex number is refused.

## Wanted differences
The numbers are the points P16.1 to P16.8 of BASIS.md, "Decided by the project", which has what R prints for an example of each.
- 1: a week beside a full date has no effect; two weeks that disagree give NA; day 366 of a common year gives NA with one warning a call, in R one for each.
- 2: `format(d, "%OS7")`, and two digits after %OS, are refused.
- 3: units, equal division, quartiles and means are the exact value rounded once; the last digit can differ from R's.
- 4: digits outside 1 to 22 or with a fraction are an error everywhere, also for signif(), and also when there is nothing to print.
- 5: no empty sets of names.
- 6: `lag` and `differences` with a fraction, as text or as TRUE are errors.
- 7: every wrong end is an error, also beside `length.out = 0`.
- 7: an end a tiny fraction beside a whole step (P17.2): the page's margin of 1e-10 times abs(from - to) counts for every step. R does otherwise for a few such ends:
  `length(seq(as.Date(0), as.Date(10 - 2e-9), by = 1))` is 10, in R 11; `length(seq(as.Date(0), as.Date(10 - 5e-10), by = 2))` is 6, in R 5.
- P18.2: `range(as.difftime(c(3, 1), units = "days"), use.names = as.difftime(9, units = "days"))` is an error; R passes over the 9 and gives 1 3. For dates such a value counts, as in R.
- `range(use.names = FALSE, s, d)` of a time difference and a date, after a plain value, is refused; R gives the range of the numbers.
- Names of c(): a value without a name beside named ones, joined under `use.names`: with `x <- as.Date(c("2024-01-01", b = "2024-01-02"))` the third name of `c(x, use.names = x)` is `use.names.`, in R `use.names1`. The same for differences.
- 8: labels = TRUE, and flags given as numbers, are errors.

## Seen in the author's last comparison (900 programs, 898 the same)
- `months(d, list(1))`, twice: we give an error, R takes the list as TRUE.

## Other differences
- The texts of errors are Rill's own words in many places, and a program can print them: `tryCatch(as.Date("foo"), error = function(e) cat(conditionMessage(e)))` shows another sentence than R. KNOWN.json marks the recorded cases.
- `as.difftime(c(36, 60), units = "hours") + factor(c("a", "b"))`, and the like with other operators: same numbers and warning, but R also prints the attribute `levels` left over; ours doesn't keep it.
- `cut(d, "-1 month")`: an error; R gives a factor of missing values.

## For the documentation
- A text without a part of the date, such as `as.Date("2024 12", "%Y %U")` or `as.Date("15", "%d")`, needs today's date, as ?as.Date says, and Rill refuses that.
- `round(d, foo = 2)` rounds to the day: names that round() doesn't know have no effect, except `units`, which is refused.

## At the join (Dec 26, 2026)
About 9,900 ordinary programs were run in Rill and in R 4.5.3. Beside the wanted differences above, these remain:
- `quarters()` of a missing date is NA, in R "QNA"; of no dates character(0), in R "Q".
- `cut(d, n)` without `labels =` is refused where R and its help page name the intervals differently (BASIS.md, J4), as in `cut(as.Date("2024-01-01") + 0:9, 4)`.
- What needs today's date is refused: `Sys.Date()`, `as.Date("15", "%d")`, `as.Date("2024", "%Y")`.
- `seq()` with a date or a time difference that doesn't reach its method: with a step, `seq("week", from = d, to = d + 9)` or `seq(0, 9, by = as.difftime(1, units = "days"))`, between differences of two units, and from a number to a date with three values or more, it is refused. R gives an error, bare numbers or a time difference. Without a step it is answered (BASIS.md, J12).
- `as.Date("2024 11 Sun", "%Y %W %a")` is "2024-03-17", in R "2024-03-10". The weeks of `%W` begin on Monday (?strptime), so the Sunday of week 11 is the 17th; both programs also write 2024-03-17 as "2024 11 Sun".
- `mean(as.difftime(NaN, units = "days"), trim = 0.1)` is NaN, in R NA; the same for any difference with a NaN and a `trim` above 0. Without `trim` both give NaN.
- `summary(d, NULL)` and `summary(s, NULL)` give the summary; in R they are errors ("invalid second argument of length 0").
- `round.Date(d)` called by its full name gives the rounded dates; R stops with "generic function not specified". `round(d)` is the same in both.
- `diff(d, na.rm = stop("x"))` is an error; R never evaluates an argument that diff() passes over.
- `diff(d, units = NULL)` is `diff(d)`, in days; in R it is an error ("missing value where TRUE/FALSE needed").
- formatC() of a time difference gives R's text without the attribute `units` that R prints under it.
- all.equal() of a date or a time difference with a text, a factor, a matrix or NULL is refused; R lists what differs. So is one without values whose names are still there beside one of its class without names.
- A tibble with a column of time differences isn't printed (R heads it `<drtn>`), and `factor(as.Date(Inf))` is refused.
- `print(d, na.print = )` and `print(d, print.gap = )` are refused, as for every vector in Rill.
- Order of evaluation. seq(), cut(), diff(), sort(), format(), mean(), trunc() and summary() evaluate their arguments as they are written; R looks at the date first and then at the others in the order of BASIS.md, J2. It shows only where arguments have effects on each other: after `set.seed(1)`, `seq(as.Date(sample(20000, 1)), by = sample(c("day", "week", "month"), 1), length.out = sample(5, 1))` gives four dates in R, here one. Called as `seq.Date()`, `cut.Date()` and `format.Date()` they follow R.
- `diff(s, units = "hours")` of a time difference `s`, and the shortened `diff(s, unit = "hours")`, are refused; R passes over both. For dates `units` counts and `unit` is passed over, as in R.
- `diff(d, 1, 1, "weeks")`, a fourth value without a name, is refused; R passes over it (BASIS.md, M9).
- `data.frame(k = 1:2, v = x)`, where a name of the dates `x` is missing, gives the data frame; R stops with "row names contain missing values". The same for numbers with such names.
- glimpse(): a missing date after a NaN one is `NA`, in R `NaN`. A column of dates that is cut at the end of the line can be cut one character earlier than in R, where a column of a shorter type stands beside it.
- A factor of exactly six levels too long for R's line, such as `cut(d, "month")` over six months, prints all its levels; R prints `6 Levels: 2024-01-01 2024-02-01 2024-03-01 2024-04-01 ... 2024-06-01`. The same for a factor of texts. With more levels than fit on a line it is refused.
- Rill's own gaps that show with dates, outside this part: head() and tail(), str(), pretty(), plot() of dates; summary(), merge() and rbind() of a data frame that has a column of them; printing a list that holds them; levels of a factor that don't fit on one line; `format(NA_real_, nsmall = 2)`, which has a blank too many, so also `format(as.difftime(NA_real_, units = "days"), nsmall = 2)`.
