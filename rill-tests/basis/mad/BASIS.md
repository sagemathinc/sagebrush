# Basis of each step

"mad page" and "median page" are the two help pages named in TASK.md (version 4.6.2, fetched 2026-12-24). "Case n.k" is block n, k-th result in CASES.md.

| # | Time (UTC) | Step | Basis |
|---|---|---|---|
| 1 | 2026-12-24 18:33 UTC | Formals x, center, constant, na.rm, low, high; defaults median(x), 1.4826, FALSE, FALSE, FALSE | mad page, Usage |
| 2 | 2026-12-24 18:33 UTC | x is an integer or double vector; strings, factors and no x are errors in our own words | mad page, Arguments (x: "a numeric vector"); TASK.md, Not known 2 |
| 3 | 2026-12-24 18:33 UTC | Logical, complex, list, NULL x, other classes, and x with names, dim or other attributes: refused | no basis for the result (or for the names it would carry), so not written |
| 4 | 2026-12-24 18:33 UTC | center and constant: one integer or double without attributes; else refused (strings: an error) | mad page, Arguments ("a number", "scale factor") |
| 5 | 2026-12-24 18:33 UTC | A missing constant (NA, NaN) is refused | no basis |
| 6 | 2026-12-24 18:33 UTC | na.rm, low, high: only TRUE or FALSE; else refused | mad page, Arguments; TASK.md, Not known 1 |
| 7 | 2026-12-24 18:33 UTC | NaN counts as an NA value of x | derivation: the median page gives NA only for no values or NA values; case 3.4 has the value 1 and gives NA, so NaN is among "NA values". Case 3.3 agrees |
| 8 | 2026-12-24 18:33 UTC | na.rm = TRUE: NA values leave x first; centre, count and distances use what is left | mad page, Details ("stripped from x before computation takes place"); case 1.6 |
| 9 | 2026-12-24 18:33 UTC | low or high TRUE with no value or one value: refused | TASK.md, Not known 1 |
| 10 | 2026-12-24 18:33 UTC | Both TRUE, even count: error with the recorded text | case 2; other side case 4 (odd counts, no error) |
| 11 | 2026-12-24 18:33 UTC | Both TRUE, even count and an NA value in x without na.rm: refused | page says NA, case 2 says error; nothing decides |
| 12 | 2026-12-24 18:37 UTC (changed) | An NA value in x without na.rm, low and high FALSE: NA | mad page, Details; cases 1.5, 3.3; other side case 1.6 |
| 12a | 2026-12-24 18:37 UTC (new) | The same with low or high TRUE and the default centre: NA | mad page, Details (an NA value in x "will cause mad to return NA"). Derivation that cases 5.1 and 5.2 don't speak against it: the default centre is median(x), which is NA (median page, Value), so no distance is known and there is no number to choose; in 5.1 and 5.2 there is one |
| 12b | 2026-12-24 18:37 UTC (new) | The same with low or high TRUE and a given centre: refused | the page says NA, but cases 5.1 and 5.2 show that with low or high an undefined distance need not lead to NA; nothing decides until proposal 3 is recorded |
| 13 | 2026-12-24 18:33 UTC | No values, low and high FALSE: NA | case 1.7; median page, Value ("If there are no values"); other side case 1.8 |
| 14 | 2026-12-24 18:33 UTC | Integer grid of finite values | derivation: DESIGN.md, 1. Arranged our own way |
| 15 | 2026-12-24 18:33 UTC | Lower and upper middle: 0-based ranks (n-1)//2 and n//2 of the sorted values | derivation: n = 2k gives k-1 and k, "the two middle values" (mad page, low and high); n = 2k+1 gives k twice, the middle one. Cases 1.1, 1.2 |
| 16 | 2026-12-24 18:33 UTC | Twice the median = lower + upper; default centre from it | mad page, Usage; median page, Examples (1:4 gives 2.5); derivation DESIGN.md, 2. Arranged our own way |
| 17 | 2026-12-24 18:33 UTC | low: lower twice; high: upper twice; odd count: no effect | mad page, Arguments; cases 1.3 and 1.4; odd: case 4 |
| 18 | 2026-12-24 18:33 UTC | Twice the distance = abs(2v - S) | mad page, Details (abs(x - center)); derivation DESIGN.md, 3 |
| 19 | 2026-12-24 18:33 UTC | Sums with infinities: a finite number and Inf give that Inf, equal ones give the same, opposite ones are undefined | derivation: limits of a + b as the terms grow; opposite ones have no limit. Case 3.1 (undefined), case 5.1 (Inf) |
| 20 | 2026-12-24 18:33 UTC | Undefined distances, low and high FALSE: NA, not NaN | cases 3.1, 3.2; case 3.4 (median with NaN is NA) |
| 21 | 2026-12-24 18:33 UTC | The same with na.rm = TRUE | mad page, Details: only x is stripped, so the result is that of the stripped x, and step 20 applies |
| 22 | 2026-12-24 18:33 UTC | Undefined distances, one of low and high TRUE, even count: Inf if the chosen rank is below the number of defined distances; else refused | cases 5.1, 5.2 rule out "always NA" and "undefined first". Two readings are left (dropped, or last). A distance is undefined only if the centre is infinite or missing, so the defined ones are all Inf; at such a rank both readings give Inf |
| 23 | 2026-12-24 18:33 UTC | The same, odd count: refused | the page gives odd counts the plain median (step 20: NA), cases 5.1 and 5.2 suggest Inf; nothing decides |
| 24 | 2026-12-24 18:33 UTC | A missing centre makes every distance undefined; then steps 20 to 23 | derivation: no distance from an unknown point is known; case 1.5 (default centre NA by the median page) gives NA |
| 25 | 2026-12-24 18:33 UTC | Finite result: the quotient p*T / (4*D*q), rounded once | mad page, Details; derivation DESIGN.md, 3 |
| 26 | 2026-12-24 18:33 UTC | A true value beyond the largest double becomes Inf with its sign | derivation: rounding to the nearest where no double is near; the value is larger than all doubles |
| 27 | 2026-12-24 18:33 UTC | Infinite median or constant: Inf with the sign of the constant; 0 times Inf is NaN | case 5.3 (NaN); 5.1 (Inf); derivation by limits for the rest (the product doesn't depend on the order of its factors) |
| 28 | 2026-12-24 18:33 UTC | The result is one double without attributes | median page, Value ("length-one object"); constant is a double; cases 1.x |
| 29 | 2026-12-24 18:41 UTC (written after the code and the second reading) | With na.rm = FALSE the count of values includes the NA values. It decides between even and odd in rows 9 to 11 | mad page, Details: NA values leave x only if na.rm is TRUE, so otherwise they belong to the sample. Example: `mad(c(1, NA, 3), low = TRUE, high = TRUE)` has 3 values, odd, and gives NA by row 12a |
| 30 | 2026-12-24 18:41 UTC (written after the code and the second reading) | Arguments whose names aren't formal names of mad (also None): refused | a refusal, no result; QUESTIONS.md, 1. Arranged our own way |
| 31 | 2026-12-24 20:13 UTC | x with names: stays refused (row 3) | mad page: x is "a numeric vector", the value is "constant * cMedian(abs(x - center))". This fixes the number, since the definition uses only the values. Neither page has a word on names of the result; "length-one object of the same type as x" (median page) speaks of length and type. So the name isn't fixed |
| 32 | 2026-12-24 20:13 UTC | Logical x: stays refused (row 3) | mad page: x is "a numeric vector"; logical isn't mentioned. The median page gives a median for logical x, but neither page says what x - center is for logical values |
| 33 | 2026-12-24 20:13 UTC | x = NULL: stays refused (row 3) | neither page mentions NULL; "If there are no values" (median page) speaks of a result "of the same type as x", which NULL doesn't settle |
| 34 | 2026-12-24 20:13 UTC | Memory: at most 43 bytes and two exact integers per number beside the input; at most 686 bytes per number | derivation: DESIGN.md, Memory. Measured on small inputs; no change to the computation |
