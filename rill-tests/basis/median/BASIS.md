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

## Round 11: settled against R 4.5.3 (2026-12-24 22:38:03 UTC, written before the code was changed)

A fresh author; answer "details" (START-11.md). "Observed, a1" means the program with that id in out/asked/ (a1.json, b.json, c.json, e.json, f.json; answers in the .ans.json beside it). ASKED.md gives each rule with its programs. Rows here replace the earlier ones they name.

| Step | What | Basis |
|---|---|---|
| 1, 2, 3 | unchanged; an unused argument in ... has no effect; no x is an error | Observed, b20, a23 |
| 4 changed | na.rm: one value that reads as true or false. Logical; numbers and complex: not zero; raw; strings T, TRUE, true, True and F, FALSE, false, False; a factor by its code. NA, NaN, other strings, no value, several values, lists, functions: error | Observed, a20, a21, a22, b18, c11 |
| 4a | A factor or data frame is an error, and so is a bad na.rm, for NULL too. Which of two faults is named first is our own arrangement | Steps 4 and 6 |
| 5 | NULL gives NULL | Case 3; observed, c11 |
| 6 changed | Factor (ordered too), data frame, any class vector holding "factor" or "data.frame": error | Observed, a12, a13, a15, b9, b24. Other side: class "ordered" alone gives a number, a26 |
| 6a | List: no element, or a missing element and na.rm false, or all missing and na.rm true: a list holding NULL. Otherwise an error. A missing element is a vector of length one that is NA or NaN | Observed, a14, b16, c9, c10 |
| 6b | Raw: empty gives raw 00, otherwise an error. A function, name, call, environment or non-empty expression: error with one warning, a formula too (our own choice, DIFFERENCES.md) | Observed, a16, b17, a23, b19 |
| 7, 8, 13a changed | Names, extents and every attribute not named in step 9 are dropped, for one value too | Observed, a1, a2, a3, a8, a9, a27, b4, b21, c6, c7 |
| 7a | Other side of 7: an x of no elements that has names gives a result with the one name NA, whatever na.rm. Extents without names don't | Observed, a9, b1, c1, c9; without: b2, b3 |
| 9 changed | Date keeps class; difftime class and units; POSIXct class and tzone, as far as x has them. Names, extents and other attributes don't matter | Observed, a4, a10, a18, a19, b11 to b15, c3 |
| 9a | AsIs, octmode, hexmode, roman, and table without extents: the class stays for an odd count and for a missing result, and is lost for an even count | Observed, a17, b5, b8, b10, b23, c4, c5, c8. Table with extents: lost always, a2, b4, c4 |
| 9b | AsIs before Date, difftime, POSIXct or ts: odd or missing keeps what the inner class keeps, and AsIs; even gives the result of the inner class | Observed, b9, c2 |
| 9c | ts, mts, dist, xtabs with extents, numeric, integer, ordered: nothing kept | Observed, a3, a26, b6, b7, b23, b27, c1, c6, c7 |
| 11, 12, 13 changed | Missing result: NA of the type of x with the attributes of 7a and 9; element() isn't needed any more | Observed, a8, a9, a18, a19, b1 to b5, b8 |
| 16, 17 changed | Complex: ordered by real part, then imaginary part | Help page sort (base): 'sorted first by the real part, then the imaginary part'; page median, Details, names sort. Case 15. Not tried against R: program a24 was withheld and isn't asked again |
| 19 changed | Complex: zeros in the result have no minus sign | Own choice, ANSWERS.md second round 3. The same for doubles, odd count (row 19): program a7 was withheld |
| 25 changed | Infinite parts: the mean of each part, as step 23 | Observed, a25 |
| 26, 27 changed | Even count of strings: the NA is a double without attributes, also for two equal strings and for names | Observed, a5, a17, b7, b8, b22 |
| 29 confirmed | The length that counts is that after na.rm = TRUE | Observed, a6 |
| 31 changed | A time difference without units is computed | Observed, b13 |
| 9d | noquote, alone or after AsIs: odd count and missing result keep every attribute but names and extents; even count none. With the attribute tsp: refused | Observed, b10, c2, c8, e2, e3; found by compare.py, so written after the first version of the code of this round. tsp: R stops there with an error (e2, last call); not looked into |
| 9e | AsIs before table: odd or missing keeps the class, both names without extents, AsIs alone with them; even count: nothing | Observed, c2, f1, f2; refused until compare.py showed 106 such calls, so written after the first version of the code of this round |

## Round 12: after report-11.md (2026-12-24 23:14:10 UTC, written before the code was changed)

A fresh author; answer "details" (START-12.md). New programs: g, h and i in out/asked/. "Report" is check/report-11.md. Rows here replace the earlier ones they name.

| Step | What | Basis |
|---|---|---|
| 6c new row | A list with a class other than those of steps 33 and 34: refused, also when a class name is missing | Report, findings 1 and 4. No rule: g1 (list(1) with class NA) and g7 (I() of a list of one) give the list back, a14 (no class) and g7 (I() of two) are errors |
| 6d new row | Raw values with a class: refused | Report, finding 4; not asked, not ordinary |
| 9f new row | Strings with a class of times (Date, difftime, POSIXct): refused | Report, finding 4; not asked, not ordinary |
| 9g new row | Any other class vector: refused; a missing name in it is shown as NA in the text of the refusal | TASK.md, What it must do 4. R's 2 for class c("a", NA) (g1) is what it gives for every class without methods (a26, b25); median() can't see whether there are methods |
| 16 basis added | Complex values with equal real parts, odd count: by imaginary part | SETTLE-ANSWERS.md S25.2 and S25.3: 1+1i for both orders of 1+1i, 1-1i, 4+0i, so neither the first nor the last of the tie but the greater one at the middle rank. "Not tried against R" in the row of round 11 is withdrawn |
| 33 | POSIXlt, alone or after AsIs: the count, the missing values and the order are those of as.POSIXct(x), Rill's own function | Observed, i1: 1,600 random vectors in four settings of the time zone, all as steps 33a to 33d say. The class is a list of parts: page DateTimeClasses |
| 33a | Even count: as.POSIXlt() of the median of as.POSIXct(x), without AsIs | Observed, h1 (577 of 577), i1 (516 of 516), g4 |
| 33b | Odd count: the element of x itself, all its parts unchanged. Not the way of 33a: as.POSIXlt() would put a number where strptime() leaves gmtoff NA | Observed, h1 (156 results that differ from the way of 33a, all equal to the element), h2, i1 (704 of 704) |
| 33c | Missing result: every part NA | Observed, h1 (219 of 219), i1 (380 of 380), g2 |
| 33d | 33b and 33c keep the class (with AsIs) and tzone; balanced is TRUE only if it is TRUE on x and the result isn't missing, otherwise NA. Names and other attributes are dropped; an x of no elements with names: step 7a | Observed, i1, i2, g3 |
| 33e | Refused: parts of unequal length or not the eleven of the page, balanced FALSE, equal instants with different parts in the middle, as.POSIXct or as.POSIXlt not registered | Not asked, or not fixed by a source: the same thought as step 17. i2 shows one ragged object, no rule |
| 34 | numeric_version, package_version, R_system_version, alone or after AsIs. Each element is a vector of whole numbers, one of length 0 is missing | Class names: page numeric_version. Missing: observed, g6 (the parts of c("1.2", NA)) |
| 34a | Order: number by number from the left; where one is the beginning of the other, the shorter first | Observed, a29 (1.2, 1.3, 1.10: middle 1.3), g5 (1.1, 1.2, 1.2.0: middle 1.2) |
| 34b | Odd count: the element, with the class. Missing: an element of length 0, with the class. Even count: steps 26 and 27, a double NA and the warning. Names are dropped, but step 7a holds | Observed, a29, g5, g6, i3 |
| 4a holds | A bad na.rm is an error here too | Step 4 |
| 7a, 33d, note | Where the names of a POSIXlt stand: on the part year | Observed, j1; asked after the first version of the code of this round, which had assumed it. j2 shows the names of versions, as step 7a says |

## Round 13: after report-12.md (2026-12-24 23:36:23 UTC, written before the code was changed)

A fresh author; answer "details" (START-13.md). New programs: k and l in out/asked/. "Report" is check/report-12.md. Rows here replace the earlier ones they name.

| Step | What | Basis |
|---|---|---|
| 34a withdrawn | "Where one is the beginning of the other, the shorter first" is wrong where only zeros follow | Report, finding 1. g5 had tried one order of x only |
| 34a new | Order of versions: number by number from the left, zeros at the end not counted; a version that goes on with something else than zeros comes after its beginning | Numbers: a29. Zeros: observed, k1: for 1 and 1.0, 1.2 and 1.2.0.0, 0 and 0.0, in both orders, R says "equal" and not "lower". Other side, k1: 1.2 and 1.2.0.1 aren't equal, 1.2 is the lower one in both orders. Also the reader's 208 triples and 900 vectors |
| 34d new | Equal versions stand in the order they have in x, and the middle rank is counted through them. So the answer is the one at the middle rank, not always the first of the equals | Observed, both orders: k1. Three to five equal ones, alone and with others on each side: k2 (1.0, 1.0.0.0, 1.0.0 gives 1.0.0.0, the second). Up to 1001 versions: k3 (36 of 36). With missing ones stripped: k4. The two relatives of the class and AsIs: k5. Two equal ones, even count, are still NA with the warning: k6 |
| 34c new | Refused: a version whose element isn't a vector of whole numbers, or holds a missing number | Report, finding 3. Step 34 says what the elements are; the page numeric_version says 'sequences of one or more non-negative integers'; no source for others |
| 33f new | POSIXlt: equal instants stand in the order they have in x, as in 34d; the element at the middle rank is given, however it is written. The refusal for one instant in two forms (33e) is withdrawn | Observed, k7: 1:00 and 0:60 on one day, equal by as.POSIXct(), nine orders, with and without a third value on either side |
| 33e holds otherwise | Parts of unequal length stay refused | Asked now, l1 to l3: after p$min <- 0L the result has all its parts; after p$sec <- 0 too, seconds and minutes come back missing though x has them. No source explains that, so no rule is taken |
| 17 holds | Different strings with one collation key: refused | Looked at again because of finding 1. The order between them isn't fixed by a source; compare.py's strings all have different keys |
| 16, 18, 19 hold | Complex: the key is the whole value, so equal ones differ at most in the sign of a zero. Numbers, dates: equal values are the same but for that sign | Derivation; looked at again because of finding 1 |

Note after the code: the quotation in 34c was added when the page was opened, after the code. The page says nothing about zeros at the end.

## Round 14: after report-13.md (2026-12-25 00:01:03 UTC, written before the code was changed)

A fresh author; answer "details" (START-14.md). New programs: m to t and ragged in out/asked/ (ragged.json: 1,200 random calls with parts written anew). "Report" is check/report-13.md. Rows here replace the earlier ones they name.

The rule the report proposes in finding 1, repair (b), counts the unusual parts. It isn't taken: one unusual part and two assignments are enough (n1, n2: hour decimal, min assigned unchanged, result whole), and two unusual parts in one assignment through unclass() stay (q, "unclass2"). What decides is whether x still has the attribute "balanced": as.POSIXlt() gives TRUE, one `$<-` makes it NA, a second one drops it (m, n).

| Step | What | Basis |
|---|---|---|
| 33b, 33c narrowed | "All parts unchanged" holds where every part has its usual type: decimal for sec, text for zone, whole for the other nine | Report, finding 1. Usual types: page DateTimeClasses, and o1 |
| 33g new | x without "balanced": every part gets its usual type; decimals are cut off toward 0, NaN becomes NA, whole seconds become decimal, a logical gmtoff becomes a number. Missing results too | Observed: m24, m32, m35, m39 to m43, m47 to m55, m65 to m70, n1 to n4, n20 to n25, s15. Other side: o2, m9, m12 (with "balanced" as one assignment leaves it, the type stays) |
| 33h new | x without "balanced", parts of unequal length, and some part shorter than an earlier one: all parts are repeated up to the longest | Observed: ragged.json, 792 of 792; t10 to t24. Other side: next row |
| 33i new | Unequal lengths otherwise: refused. That is (1) no part shorter than an earlier one, as after p$sec <- 0: R leaves parts of the result missing though x has them; (2) none of the first six parts is as long as the longest: R answers without a pattern; (3) "balanced" is there | (1) t1 to t9, t26 to t28, s8, s35 to s39, l1; ragged.json, 26 calls. (2) ragged.json, 34 calls. (3) not asked, no assignment gives it |
| 33j new | x with "balanced" and a part of an unusual type: odd count and missing result refused; the even count (33a) is given, but not with an unusual zone | R gives two different answers for x that are the same by identical(): q, "identical?", o6 against o17. One comes straight from p$hour <- p$hour + 0.5, the other after readRDS() or p[2] <- value (q). median() can't tell them apart. Even: m9, m12, m17, m19 and compare_lt.py |
| 33k new | One of the first nine parts isn't a number (logical, text, a list): an error, whatever the count. Also an empty part among others that aren't, and an unusual zone, both without "balanced" | Observed: m2 to m4, m10, m11, m13 to m15, m21 to m23, m25 to m27, s6, s11, s34; s21 to s24; m28 to m31, n23, s1, s2, s12 |
| 33l new | Refused: a decimal beyond the whole numbers (33g), a gmtoff of text | Observed: R warns there (m56 to m64, m71 to m73, m77 to m79, s3 to s5, s16 to s20), once or more; not ordinary |
| 33m new | Refused: a part with attributes of its own, other than the names on year | s25, s27, s29, s30, s44, s45: R keeps names, levels and class of such a part; s26, s46 to s49: others are dropped. We dropped all silently |
| 33e changed | Still refused: not the eleven parts of the page, "balanced" FALSE, as.POSIXct or as.POSIXlt not registered | As before. Unequal lengths: 33h, 33i |
| 33d holds | "balanced" of the result is NA for an x without it | n20 to n25, ragged.json |

Two corrections found by compare_lt.py (2026-12-25 00:04:42 UTC, after the first version of the code of this round, before the second):

| Step | What | Basis |
|---|---|---|
| 33k narrowed | Empty parts beside others that aren't: if only gmtoff isn't empty, refused, not an error | Observed: compared/lt141 to lt144, 19 calls: R gives a missing time there. Other side: s21 to s24, errors. Refused because no source says why gmtoff is different |
| 33l, 33j widened | The two refusals of 33l also hold for an even count of an x with "balanced" | Observed: compared/lt141 to lt144, 5 calls with 3e9 in isdst or wday: R warns |
| 33k narrowed again (2026-12-25 00:08:34, before the change) | Refused, not an error, whenever the first nine parts are all empty and zone or gmtoff isn't | Observed: compared/lt162, 1 call with both; the 19 calls above |
| 33e note | An attribute "balanced" that is no vector: refused | No source; the reader's fuzz12.py ended in a Python exception there in the first version of this round |

Pages opened after the code (2026-12-25 00:09:52 UTC); they carry these rows further:

- 33b, 33g: page DateTimeClasses: "The components of "POSIXlt" are integer vectors, except sec (double) and zone (character)".
- 33h, 33i: page balancePOSIXlt: objects "may have their (9 to 11) list components of different lengths, by simply recycling them to full length". 33i (1) is where R's result isn't that: page and result disagree, so it is refused (TASK.md).
- "balanced": the same page: NA means "filled-in", i.e. not ragged, TRUE means fully balanced. So an x with it and unequal lengths contradicts itself (33i, 3).

## Round 15: repairs for the pull request (2026-12-25 08:33:50 UTC, written before the code was changed)

A fresh author; answer "details" (START-15.md). Source: ANSWERS.md, "Repairs for the pull request", "Strings with equal keys". R was not asked about this. Rows here replace the earlier ones they name.

| Step | What | Basis |
|---|---|---|
| 17 replaced, for strings | Different strings with one collation key aren't refused any more: they stand in the order they have in x. The strings left after na.rm (step 29) are all sorted by collate.key with a stable sort, and an odd count takes the one at rank n//2 (steps 14 and 18). No set, and no narrowing (step 15), for strings | ANSWERS.md, this heading: 'a stable sort of the whole input by the shared key, no set in between'. One side: c("a", "a\001", "a") gives the second, of 2 characters. Other side: strings with different keys, case 4 |
| 26, 27 hold | Even count of strings: NA (a double) with the warning, whether the two middle strings are the same, have one key, or differ. They aren't looked for | Case 5; observed, a5 (c("a", "a") gives NA with the warning), b22. The heading says of two equal ones 'that one, as now'; now it is NA and R printed NA, so the recorded result wins: QUESTIONS.md 10 |
| 17 elsewhere | Nothing else falls under it: complex values, numbers, dates (row "16, 18, 19 hold"), versions (34d) and POSIXlt (33f) have their order of equals already | Looked at again |
