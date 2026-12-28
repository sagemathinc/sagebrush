# Design (written 2026-12-24T21:01:43+00:00, before any code)

## Files
- `daycount.py`: whole-number calendar, no knowledge of Rill.
- `dateletters.py`: the format letters, one reader (text to day) and one writer (day to text).
- `rdates.py`: the functions Rill calls, and their registration.
- `joined.py`: the signatures, and the order in which arguments are evaluated (written at the join).
- Outside: `lib/_rill/dates.py` is what Rill's own modules ask of dates (operators from the evaluator, c(), print()). Tests: `test/rill-parts/dates/`; the author wrote them with a stand-in for Rill (`rill_stub.py`, `mini_r.py`), now they run on Rill (`tools.py`).

## Calendar
From the definition of leap years: the number of leap years in [0, y) is ceil(y/4) - ceil(y/100) + ceil(y/400).
So 1 January of year y is day 365y + that count, counted from 0000-01-01; subtracting the value for 1970 gives our count.
The inverse guesses the year from the mean length 146097/400 and moves by whole years until the day lies inside.
The guess is off by at most one year, so this is constant time. Month from a table of 13 running totals by bisection.
Python integers are unbounded, so no year overflows; the limits Rill shows (32-bit years since 1900) are a separate test at the edge.

## Writer
A format is compiled once into a list of pieces (literal text, or letter with flag and width). Each piece is a small
function of a day record (day, year, month, day of month). Compiled formats are kept per call.
Text for n dates: O(n * pieces).

## Reader
A format is compiled into steps; a step takes (text, position, found) and gives the new position or "no match".
The found parts are a dict; a second function turns the parts into a day. Three outcomes, kept apart:
a day, a missing value (the text doesn't fit or the day doesn't exist), a refusal (the sources don't say).

## Functions
- Every function takes its arguments through one matcher (`fit`: exact, partial, then by place).
- A date operand is taken apart into plain numbers plus names/dims; plain work goes to Rill's own plain
  functions (`arith`, `compare`, `[`, `[<-`, `c`, `round`); then the class is put back.
- One table of units in seconds. A change of units multiplies by the quotient of two sizes (round 13, row D1).
- `diff()` of dates (round 14, row M9): all rounds in days, the unit is read by a function of its own and applied once at the end. `difftime()` and `-` choose a unit, `diff()` never does.
- Date minus date: both go to seconds, where clock times are whole numbers (round 13: also whole days, row O3).
- One function per operator for all pairs of kinds (date, span, plain, text): a table from (operator, kinds) to action.
- `seq`: three generators (arithmetic by days; equal division; calendar months/years), chosen after all
  arguments have been checked. Calendar steps count months from the start each time, never from the previous element.
- `cut`: breaks first (own list of days), then bisection for each value.

## Bounds
n dates: time O(n), memory O(n), except sort O(n log n) and cut O(n log k) with k breaks.
seq: O(length), with `reserve` before the list is made. cut by unit: O(n log k + k), `reserve` before k breaks.
Measured at the join (BASIS.md, J5): at most 66 bytes for each value of the arguments, 306 for a text, 313 for as.list(); 80, 328 and 400 are reserved before a function begins.

## What the rest of Rill must give
1. Dispatch: `BUILTINS["<generic>.<class>"]` is called when the first argument has the class (operators: when either has it).
   For `range`, `max`, `min`, `sum` the first argument that isn't na.rm= or finite= decides (cases 166, 132).
2. Plain functions under their names in BUILTINS: `print.default`, `cat`, `getOption`, `[`, `[[`, `[<-`, `[[<-`, `c`,
   `format.default`, and round, signif, floor, ceiling, trunc, abs, sign. Called with plain vectors.
3. `match`, `%in%`, `duplicated`, `unique`, `paste`, `toupper`, `substr`, `sprintf`: turn a date to text with `as.character`.
4. `data.frame`, its printing and its `[`: use `format`, `[`, `[<-` of the column's class.
5. `pretty`, `plot`, `table`, `outer`, `sapply`: not here.

## Round 2 (2026-12-24)
- Arguments no source explains go through one gate, `no_more`; methods called for another class through `need_class`.
- The writer lists the flag and width combinations that a source shows; anything else is refused, not guessed.
- The reader reports a remark (day 366 of a common year) in a set; `as_date` turns it into one warning.
- A week and weekday are read by counting from day 1 of week 1, the inverse of the writer.
- `cut` into n intervals compares (v - least) * n with multiples of the range: whole numbers, or fractions when a date has one.

## Round 3 (2026-12-24)
- What only a later version is known to do is refused where the day is put together (`find_day`, `_day_in_week`), not where digits are read,
  so a text that doesn't fit the format stays missing.
- `range()` of nothing is one function for dates and differences, with its own warning.

## Means
**Means.** The mean of doubles is a fraction: sum(x) / n. `math.fsum` gives the sum rounded to a double, p1. The same call on x and -p1 gives what is left,
rounded, p2; and so on until nothing is left. Then sum(x) = p1 + p2 + ... exactly, usually after two or three passes, each linear in n. The division by n is
done in fractions, so the result is rounded once. When a sum goes beyond the doubles on the way, all values are added as fractions.

## Round 17 (2026-12-25): the eight points of BASIS.md, "Decided by the project", P16
- Reader: a step only notes parts. The two weeks (%U, %W), the century and the two-digit year are notes of their own; `_calendar_day` puts the day together
  by one list of rules, first match wins: year-month-day, day of the year, week with weekday, missing parts. A week is solved from the writer's formula.
- `%OS` is read as an exact fraction. `%OSn` is written as fixed text: a date is midnight.
- Units: the larger unit is a whole multiple of the smaller, so a change is one product or one quotient. Equal division and quartiles are one fraction each.
- Further arguments: two tables (`PRINT_TABLE`, `FORMAT_TABLE`) from argument name to check; `further` matches, checks and cleans before anything is printed.
- `seq()`: count of the arguments, step, ends, length, then the rules about steps. Names are put on at one place.
- `cut()`: labels come from `label_texts` (given) or `left_ends` (default). The left ends of n intervals are made only when labels are needed.

## Round 18 (2026-12-25T11:10Z, before the code): the reader's findings
- `seq()` between two ends: two whole numbers are worked out in fractions first: how many steps stay within the distance, and how many the page's margin adds.
  The first kind are ordinary values, the second kind are the end itself. No count is ever a double.
- Values of a sequence by days: whole numbers as long as both the anchor and the step are whole; otherwise the step becomes a double first, so that a value beyond the doubles is infinite.
- `c()`: `recursive` is taken out at one place for dates and differences (`values_only`); each method then says what nothing means.
- `round()` and `signif()`: one function (`digits_only`) reads the arguments, for dates and differences.
