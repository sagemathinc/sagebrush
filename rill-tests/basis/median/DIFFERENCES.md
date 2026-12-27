# Differences from CASES.md and from R 4.5.3

**CASES.md:** none in 54 checked values from 19 of the 21 blocks. Case 9 isn't run as recorded (the mtcars data aren't in the folder). Case 20 is modelled. Of 10 to 12 only the medians are checked.

**R, by compare_lt.py (POSIXlt with rewritten parts):** none in 22,500 calls of round 14 (seeds 141 to 144, 151, 152, 161, 162, 171), 3,847 of them refused, and none in 5,000 of round 15 (seeds 181, 182), 833 refused.

**R, by compare.py:** no different result in 5,000 calls of round 15 (seeds 51, 52), 10,000 calls of round 14 (seeds 41 to 44), 10,000 of round 13 (seeds 31 to 34), 10,000 of round 12 and 15,000 of round 11. Values were compared to 17 digits, not only to the printed 7.

## Still refused, where R gives an answer
| Input | What R does | Why refused |
|---|---|---|
| A class not in the table of BASIS.md 9 to 9e, e.g. "foo", also c("foo", "Date") | A bare number for a class without methods (a26, b25) | A class may have methods of its own that change the result; median() can't see them. QUESTIONS.md 2 |
| POSIXlt with "balanced" and a part of an unusual type, e.g. after one p$mon <- p$mon + 1; odd count or missing result | The type stays, or becomes whole after readRDS() or p[2] <- value | R's answer isn't settled by x; step 33j. median(as.POSIXct(p)) works |
| POSIXlt after p$sec <- 0 (no part shorter than an earlier one) | A result with missing seconds, or all missing | The page says the parts are filled up, R's result isn't that; step 33i |
| POSIXlt with a part that has names or a class; a decimal beyond the whole numbers; text in gmtoff; balanced FALSE; not the eleven parts | A value, sometimes with a warning | Not ordinary; steps 33e, 33l, 33m |
| Any POSIXlt, if Rill has no as.POSIXct() or as.POSIXlt() | A POSIXlt value | Step 33 needs them |
| Other lists with a class, e.g. I(list(1)) | The list, an error, or a list holding NULL (g1, g7) | No rule; step 6c |
| Class vectors with a missing name, e.g. c("a", NA) | As for a class without methods: 2 for 1:3 (g1) | The same as for "foo"; step 9g |
| Class noquote with the attribute tsp | An error in the one program asked (e2) | Not looked into |
| Raw values with a class; strings with a class of times | Not asked | Not ordinary |

## Own choices that R may not share
- **Sign of a zero result**: odd count, and complex values. We give 0 without a minus sign; visible only through something like 1/median(x). This is a decision for doubles as for complex values. What R does isn't known: a7 and a24 were withheld.
- **Different strings with one collation key**, odd count: they keep the order they have in x, so c("a", "a\001", "a") gives the second (round 15, by ANSWERS.md; R was not asked by us). Up to round 14 they were refused.
- The mixed spellings of a version (1.2 and 1.2.0) were a silent difference up to round 12; repaired in round 13, steps 34a and 34d.
- Up to round 13 two things were silently different: decimal parts of a POSIXlt without "balanced", and names or a class on a part. Repaired in round 14.
- compare.py hides the sign of zeros and leaves out complex ties with an odd count. The order of those ties is no own choice any more: SETTLE-ANSWERS.md S25.2 and S25.3 show it.

## Small ones
- `median(expression())` gives expression(NULL) with a warning in R (b19); ours is an error.
- For things that are no vector, we give one warning, then the error, and the texts are ours. For a formula, `median(y ~ x)`, R gives two warnings before the error.
- The mean of two doubles is rounded once from the exact value. No case was found where R's 17 digits differ.
