# Basis table

The author's answer to "Before you start" is "details" (START.md); written under William Stein's decision of December 23, 2026, as TASK.md quotes it.
"Page" is the help page median (https://stat.ethz.ch/R-manual/R-patched/library/stats/html/median.html, version 4.6.2). "Case n" is the number in CASES.md. Times are UTC, on 2026-12-24, taken before the code of the step was written.

| Step | Time | What | Basis |
|---|---|---|---|
| 1 | 20:12:48 | Signature x, na.rm = FALSE, ...; `median` and `median.default` are the same function | Page, Usage |
| 2 | 20:12:48 | Arguments in ... are ignored | Page, Arguments, '...' |
| 3 | 20:12:48 | No x: an error, own words | Page, Usage: x has no default. Text: TASK.md, Not known 1 |
| 4 | 20:12:48 | na.rm is one TRUE or FALSE; anything else is refused | Page, Arguments: 'a logical value'. The rest: TASK.md, Not known 1 |
| 5 | 20:12:48 | NULL gives NULL | Case 3, last value; other side: integer(0) in the same case gives NA |
| 6 | 20:12:48 | Factor: error, own words. Ordered factor, list, data frame, raw, any class or attribute not in the table: refused | TASK.md, Not known 1 and 2, What it must do 4 |
| 7 | 20:12:48 | Without class: names and extents are dropped | Names: case 1, last value (odd); for even n the mean is neither element, so it has no name of its own. Extents: case 21 and case 20; derivation: a length-one result (Page, Value) can't have the extents of a longer x |
| 8 | 20:12:48 | Class table: result is the plain number | Case 21 (odd) prints a bare number; even: the two middle values are then bare, so is their mean. Other side: case 17, where a class is kept |
| 9 | 20:12:48 | Date keeps its class, difftime its class and units | Case 17; Page, Details names Date; Page, Value: 'object of the same type'. Other side: case 21, class not kept. Date or difftime with names or extents: no basis, refused |
| 10 | 20:13:05 | Missing: NA; NaN in a double; a complex value whose real part is NaN | Page, Value and Details (is.na). NaN in a double gives NA, not NaN: cases 3 and 19; other side: case 14, where a NaN that arises from the mean stays NaN. That na.rm also strips a double NaN: derivation, the page has one notion of missing for both uses, and cases 3 and 19 put NaN in it. Complex: case 18, kept and stripped |
| 11 | 20:13:05 | Complex value with NaN only in the imaginary part: refused | No case; case 18 has only NaN real parts |
| 12 | 20:13:05 | No values left, or a missing one and na.rm = FALSE: NA of the type of x, with the kept attributes | Page, Value; cases 2 and 3 (integer(0), NA), 4 (strings), 17 (difftime keeps class and units), 18 (complex). Other side: case 3, na.rm = TRUE gives 1 |
| 13 | 20:13:05 | The same with names, dimnames or class table on x: refused until Rill's own indexing can be called | Page, Value says x[NA_integer_]; what that gives for such an x isn't on the page nor in a case |
| 14 | 20:13:30 | Middle ranks lo = (n-1)//2 and hi = n//2, from 0 | TASK.md, What it must do (the middle value, or the two middle ones); page, Examples: 1:4 gives 2.5, c(1:3, 100, 1000) gives 3. Derivation: n = 2k+1 gives lo = hi = k, with k values on each side; n = 2k gives k-1 and k, with k-1 on each side of the pair |
| 15 | 20:13:30 | Selection by narrowing, sorting as fallback; arranged our own way | Derivation: let B values be < a and let K be those in [a, b]. In sorted order the ranks B .. B+|K|-1 are exactly sorted(K). So if B <= lo and hi < B+|K|, the values at ranks lo and hi are sorted(K)[lo-B] and sorted(K)[hi-B], whatever a and b are; otherwise sort everything |
| 16 | 20:13:30 | Numbers are ordered by value, strings by collate.key, complex values by real part | Numbers: definition. Strings: case 4 and TASK.md's helper. Complex: case 15, second line: by real part the middle two are 1+1i and 1-1i, mean 1+0i as recorded; by imaginary part they'd be 4+0i and 1+1i (2.5+0.5i), by modulus 1+1i or 1-1i with 4+0i (2.5+0.5i or 2.5-0.5i) |
| 17 | 20:13:30 | Values equal in the order but different, where the answer depends on which is taken: refused | Derivation: rank fixes the key only. If the group of equals is uniform, or both middle ranks take the whole group of two (case 15, second line), the answer is fixed; otherwise no source fixes it |
| 18 | 20:13:30 | Odd n: the middle value itself, type unchanged | Page, Value; cases 1, 2, 4 |
| 19 | 20:13:30 | Odd n, middle value zero (or a complex middle value with a zero part), a minus sign on it or on an equal: refused | TASK.md, Not known 3; cases 7 and 8 are all for even n |
| 20 | 20:13:30 | Even n, logical or integer: double (a+b)/2 | Page, Value; cases 1, 2, 10, 11, 14. Exact: \|a+b\| < 2^32. Other side (odd): integer and logical stay, case 2 |
| 21 | 20:13:30 | Even n, two finite doubles: the exact mean, rounded once; arranged our own way | Definition of the mean. Derivation of no overflow: \|(a+b)/2\| <= max; cases 14 and 16. Case 6 must hold: without overflow and above the subnormals, halving is exact, so rounding (a+b)/2 equals half of the rounded a+b |
| 22 | 20:13:30 | Sign of a zero mean: exact non-zero keeps its sign, exact zero has none | First: case 6, last value (0 and -5e-324 give -Inf from 1/median). Second: cases 7 and 15 (-0 with -0, and 0 with -0, give Inf). For b = -a the exact mean is the same number 0, so the same zero |
| 23 | 20:13:30 | Even n, an infinite middle value: a+b | Case 14: -Inf and Inf give NaN. Derivation for the others: the mean of Inf with a finite number or with Inf is Inf in the extended real numbers, likewise -Inf |
| 24 | 20:13:30 | Even n, complex: the mean of each part, by 21 and 22 | Derivation: (z+w)/2 by parts; cases 4, 8, 15, 18 |
| 25 | 20:13:30 | Complex: any infinite part, or -0 in the same part of both middle values: refused | Case 8 has only 0 with -0; no case has -0 twice or an infinite part |
| 26 | 20:13:30 | Even n, strings: NA with the warning of case 5 | Case 5; other side: case 4, odd. The two middle strings have no mean, equal or not, so they aren't looked for |
| 27 | 20:13:30 | The type of that NA: character | Page, Value: 'same type as x except when x is logical or integer'. The print in case 5 doesn't show the type: QUESTIONS.md 2 |
| 28 | 20:13:30 | Even n, Date and difftime: the mean of the numbers, attributes from step 9 | Case 17 |
| 10, 11 corrected | 20:14:19 | A complex value is missing when either part is NaN; the refusal of step 11 is withdrawn | I had misread case 18. Its first two lines have NaN in the imaginary part only (NA, and stripped with na.rm = TRUE), its third has it in the real part (NA). That the third kind is also stripped: derivation as for doubles in step 10. Other side: the values with two ordinary parts in the same case are used |

## Notes added after the code (20:14:45)

- Step 21 relies on Python dividing two integers with one correct rounding. test_median.py checks that on 3000 random pairs, subnormal and near-overflow ones included, against the neighbouring doubles in exact arithmetic.
- Arranged our own way on purpose: the table of classes read first (6-9), the pair of ranks (14), selection by narrowing (15), the refusal when equals differ (17), the mean as an exact ratio (21).
- Cost, one run on the shared machine, Python 3.14.10 (timing.py): a million random doubles 0.089 s (a full sort alone 0.296 s); a million sorted doubles 0.082 s (a full sort alone 0.009 s); a group of 10 values 3.8 microseconds. Strings and complex values cost more, as each needs a key; not measured.

## Second version, after the second reading (2026-12-24 20:20:30 UTC, saved before the code was changed)

The author's answer is still "details"; same decision, same conditions. Read for this: ANSWERS.md and median-check/report.md; neither shows R's code. Rows here replace the earlier ones they name.

| Step | Time | What | Basis |
|---|---|---|---|
| 1 changed | 20:20:30 | `median.default` is no longer registered | ANSWERS.md 4: no recorded case calls it by that name |
| 7, 8 narrowed | 20:20:30 | x of length one with extents, nothing missing: refused | Row 7's derivation needs an x longer than the result; cases 20 and 21 have two and three cells. If na.rm = TRUE leaves one value of a longer x, the derivation still holds: one value can't fill the extents |
| 9 note | 20:20:30 | Odd number of time differences: class and units kept | An inference: page, Value ('object of the same type'), and case 17 for even n and for a missing result. No case has odd n; proposed for the recorder |
| 10 wording | 20:20:30 | Complex: missing when either part is NaN | As in the row '10, 11 corrected' |
| 12, 13 changed | 20:20:30 | Missing result for an x with names or extents (any class in the table of step 6): element(x, NA), Rill's own x[i] | Page, Value: 'the result of x[NA_integer_]'; ANSWERS.md 1. Without names and extents row 12 stands |
| 13a | 20:20:30 | na.rm = TRUE strips everything, and x has names, dimnames, class table, or extents with length one: refused. Otherwise bare NA as in row 12 | The page can be read as x[NA_integer_] of x as given or of x after stripping; no case shows whether that differs. A longer x with extents only: a length-one result can't have them (row 7) |
| 19 changed | 20:20:30 | Odd n, doubles: a middle value equal to zero is given as 0 without a minus sign. Complex values: still refused | 0 and -0 are equal, so either is the middle value by definition; the sign is our own choice (coordinator's decision; DIFFERENCES.md). Complex: TASK.md, What it must do 1, only what the cases fix |
| 29 | 20:20:30 | The length that counts is that of the values left after na.rm = TRUE | Page, Arguments, na.rm: 'stripped before the computation proceeds'. So c(NA, 5L, 3L, 4L) has odd length 3 and gives an integer; no case shows it, proposed for the recorder |
| 30 | 20:20:30 | The warning of step 26 has no call; the space at the end of its printed line isn't part of the text | Case 5 prints no call; ANSWERS.md 3 |
| 31 | 20:20:30 | A time difference without units: refused | Case 17 has units; no source says what a result without them is |
| 32 | 20:20:30 | Dates and time differences stored as whole numbers: odd n stays integer, even n gives double | Page, Value: same type as x, except double for integer of even length |

## Row added when median() joined Rill

| Step | Time | What | Basis |
|---|---|---|---|
| 33 | 2026-12-24 21:15 UTC | x of class table that also has names: refused | A refusal, no result. No case shows it; found by the second reader |
