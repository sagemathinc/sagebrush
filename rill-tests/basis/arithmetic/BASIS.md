# Basis of each step
Times are UTC, Dec 24, 2026. "obs" = observed with rcheck; the programs and answers are in `obs/<name>.txt` (program => value @attribute ! warning), `obs/<name>.json` has them as sent.
Pages: A = Arithmetic, C = Comparison, L = Logic, Any/All, S = sign, M = MathFun, G = groupGeneric, D = double, N = NA (base help 4.6.2); RL = R Language Definition 3.3; C11 = N1570, F.10.4.4.
Both sides of an observed rule are named with "/".

Rows 1 to 56 were written before the code. Rows 57 to 61 came from the comparison, each before its code was changed. Rows changed in round 2 carry "r2" and the new time; rows 62 to 70 are new in round 2, written before their code. `obs2/<name>.txt` holds their programs and answers. H = logical, T = ts (package stats).
Rows 10, 11, 64 and 67 were reworded in round 3 (after ANSWERS.md, before the comments in the code and the tests).

| # | Step | Basis | Time |
|---|---|---|---|
| 1 | census of element types, two routes, tables, Meeting object | arranged our own way | 22:50 |
| 2 | result type of + - *: complex > double > whole; logical counts as whole | page A, Value; obs p1 `TRUE+TRUE` / `TRUE+1` | 22:50 |
| 3 | / and ^ of whole numbers give double | page A, Value; obs p1 `1L/2L` / `1L*TRUE` | 22:50 |
| 4 | whole numbers beyond 2^31-1 in size: NA, one warning per operation | page A, Value; obs p1 `2147483647L+1L`, `c(2147483647L,2147483647L)+1L` / `-(-2147483647L)`, `-2147483647L-1L` | 22:50 |
| 5 | exact sum or product of whole numbers, then the bound | derivation: Python integers have no bound, so the test is on the true value | 22:50 |
| 6 | + - * / of doubles: correctly rounded | pages A, D (IEC 60559); Python floats are the machine's operation. Division by zero: x/0 is infinite with the product of the signs, 0/0 and NaN/0 are NaN: obs p1 `1L/0L`, `0/0`; pd `1/-0`, `-1/-0` / `-Inf/0`, `NaN/0` | 22:50 |
| 7 | ^: value from the C function pow; error below one unit | page A, Details (C function pow); obs p9: 10,000 pairs equal math.pow, 8 of them not correctly rounded (compared with 60 digits) | 22:50 |
| 8 | x^2 is x*x | TASK, Accuracy; obs p9: no difference among the pairs with exponent 2 | 22:50 |
| 9 | y == 0 or x == 1 gives 1, also with NA and NaN | page A; C11; obs p1 `NA^0`, `1^NA` / `0L^NA` | 22:50 |
| 10 | x zero: the value is 0 for y > 0 and Inf for y < 0. The zero is given without a sign: arranged our own way; no claim about the sign in R, also where R shows it. C has -0 for x = -0 and odd y > 0 | the value 0: C11, F.10.4.4. The infinite results are visible values: obs p3 (table of 14 x 14 values), p1 `(-0)^-1` is Inf, where C has -Inf; pc `(-0)^5` for the value 0 only | r3 Dec 25 00:15 |
| 11 | x = Inf: from pow. x = -Inf with whole y: 0 for y < 0, given without a sign as in row 10 (our own way, no claim about R; C has -0 for odd y < 0); infinite for y > 0, negative if y is odd. NaN with other y; x < 0 with y infinite gives NaN | the value 0: C11, F.10.4.4. The others are visible values: obs p3, `(-Inf)^3` / `(-Inf)^2`, `(-Inf)^.5`, `(-1)^(Inf)` / `(1)^(Inf)` | r3 Dec 25 00:15 |
| 12 | x < 0 finite and y not whole: NaN; result too large: Inf, negative if x < 0 and y odd | C11; page A, (-8)^(1/3); obs pc `(-2)^1077` / `(-2)^1e300` | 22:50 |
| 13 | NA beside NaN: which one stays, by operator, types and shapes | page N ("either might result") leaves it to the platform; obs p2 (6 orders x 5 operators x 20 shapes), p4 first lines for operands with attributes | 22:50 |
| 14 | complex + and -, by parts | definition; obs p1, p4 | 22:50 |
| 15 | complex product (ac-bd, ad+bc); if both parts are NaN though an operand is infinite: refusal | definition; obs p4 `(1+2i)*(3+4i)`, `(1i)*Inf`; pc `complex(real=Inf,imaginary=NaN)*2` shows another rule there, which has only a program listing as source | 22:50 |
| 16 | complex / and ^: refusal | TASK, Not part of this | 22:50 |
| 17 | a complex value with NA in any part counts as NA | page N, Value of is.na; the form of RVector | 22:50 |
| 18 | n = 0 if one operand is empty, else the longer length; shorter one repeated; warning if it doesn't fit | page A; RL 3.3.1; obs p4 `1:3+1:2` / `1:6+1:4`, `structure(1:2,foo="a")+1:4` | 22:50 |
| 19 | NULL as whole numbers of length 0 in arithmetic, empty in comparison and logic | obs p1 `NULL+NULL`, `NULL+1`; p5 `NULL==1`, `NULL&TRUE`; pc `NULL/1L` | 22:50 |
| 20 | text, lists, functions and the like in arithmetic: error, also when empty, before any shape is looked at | obs p1 `"a"+1`, `character(0)+1`, `list()+1`, `sum+1`; pc `1:5+c("a","b")`; S56.2 | 22:50 |
| 21 | two arrays: same extents or error | RL 3.3.3; obs p4 `matrix(1:4,2)+matrix(1:4,1)` / `matrix(1:4,2)+matrix(1:4,2)` | 22:50 |
| 22 | one array: its extents stay if its length is n; a longer vector is an error, after the warning about lengths | page A; RL 3.3.3; obs p4 `matrix(1:4,2)+1:3` / `+1:8`, `+1:5` | 22:50 |
| 23 | array of length 1 beside a longer vector: arithmetic drops the extents with a warning, the others stop | obs p4 `matrix(1)+1:2`, `1:2+matrix(1)` / `matrix(1)==1:2`, `matrix(1)&1:2` | 22:50 |
| 24 | array beside an empty vector: extents dropped; array without elements: kept | obs p4 `matrix(1:4,2)+numeric(0)` / `matrix(numeric(0),0,2)+1:2` | 22:50 |
| 25 | dimnames of the first operand if it has some, else of the second | page A; obs p4 the three programs with dimnames | 22:50 |
| 26 | names: none if the result is an array; else of the first if as long as the result, else of the second. An array of length one beside a longer vector: row 58 | page A; RL 3.3.2; obs p4 `c(a=1)+c(x=1,y=2)` / `c(x=1,y=2)+c(1,2,3,4)` | r2 23:40 |
| 27 | empty result in arithmetic: names of an empty second operand only if the first has names too | obs p7 `{x<-1;y<-structure(numeric(0),names=character(0));x+y}` / the same with `x<-c(a=1)` | 22:50 |
| 28 | other attributes in arithmetic: from each operand as long as the result, the first wins; none if the result is empty | page A; obs p4 `structure(1,foo="a")+structure(2,foo="b",bar="c")` / `structure(1:2,foo="a")+1:4`; p7 | 22:50 |
| 29 | comparison and logic keep only names, dim, dimnames and the time axis | obs p4 `structure(1:4,bar="y",class="z")==1` / `structure(1:4,bar="y",names=letters[1:4])==1`; obs2 held_place (`==`, `&`). Page L says most attributes come from the longer operand: the observation decides against it | r2 23:40 |
| 30 | time axis (tsp) and class of the series kept; error if the result is empty or longer. Two series of class ts: rows 64 to 68; one of class ts beside a different axis without the class: refusal. Arrays: row 69 | page A; obs p4, p7, p8 `ts(1:3)+1` / `ts(1:3)+1:6` | 22:50, r2 23:41 |
| 31 | unary - and +: all attributes stay for numbers; logical becomes whole and keeps names, dim, dimnames | page A, Value; obs p1 `-structure(1,foo="a",class="k")` / `-structure(TRUE,foo="a",class="k")`; error for others p1 `-NULL`, `-"a"` | 22:50 |
| 32 | !: logical keeps all attributes, numbers only names, dim, dimnames; empty text or list gives logical(0); others are an error | page L, Value; obs p1 `!structure(TRUE,foo="a",class="k")` / `!structure(1,...)`, `!character(0)` / `!"a"`, `!NULL` | 22:50 |
| 33 | comparison: both become the higher type, text above complex above numbers; numbers as text as in as.character() | page C; obs p5 `100000L=="1e+05"` / `1e5=="1e+05"`; pa: 3,000 doubles and 1,500 complex equal their as.character() | 22:50 |
| 34 | NA or NaN on a side: NA; as text NaN is "NaN", NA is NA | page C; RL 3.3.4; obs p5 `NaN==NaN` / `NaN=="NaN"`, `NA=="NA"` | 22:50 |
| 35 | order of text by the locale | page C; helper text_key | 22:50 |
| 36 | complex values have no order: error unless the result is empty, after shape errors and warnings | obs p5 `1i<2` / `1i<numeric(0)`; pc `c(1i,1i)<1:3`, `matrix(1i,1,2)<matrix(1:2,2)` | 22:50 |
| 37 | comparison with a list, a function, a call: refusal | TASK (lists are another part); kinds of other values can't be told apart here | 22:50 |
| 38 | & and |: zero is FALSE, NaN and NA missing; NA only if the outcome is open | page L; obs p5 `NaN&FALSE` / `NaN&TRUE` | 22:50 |
| 39 | text, lists and functions in & and |: error; NULL gives logical(0) | obs p5 `"a"&TRUE`, `NULL|"a"` / `NULL&TRUE` | 22:50 |
| 40 | xor: TRUE if exactly one is; NA if one is missing; shape as & | page L; derivation: with one side open both outcomes are possible; obs p5 `xor(NA,TRUE)`, `xor(NA,FALSE)` / `xor(1,2)` | 22:50 |
| 41 | xor: the warning about lengths comes twice; once before a shape error | obs p4 `xor(1:3,c(TRUE,FALSE))`; pd below | 22:50 |
| 42 | && and \|\|: left to right, second side only when needed; numbers by zero; text, NULL, lists: error; longer: error; length 0 gives NA; `` `&&`(x) `` with one or three operands: error (observed) | page L for all but length 0; that: obs p5 `logical(0)&&TRUE` (NA) / `FALSE&&stop("x")`, `c(TRUE,TRUE)&&TRUE`; `NA&&stop("x")`, `"TRUE"&&TRUE` | r2 23:40 |
| 43 | any, all: empty arguments don't count and don't warn; a deciding value ends the search; NA if one was met; else FALSE / TRUE | page Any, All; cases 9, 10; obs p6 `any(TRUE,"a")` / `any(NA,1)` | 22:50 |
| 44 | any, all: each argument looked at that isn't logical or whole gives a warning with its type | page Any; cases 2, 6, 9; obs p6 `any(0,1)` / `any(1,2)` | 22:50 |
| 45 | text as logical: T, TRUE, true, True and F, FALSE, false, False; else NA | page H, Details, lists exactly these eight; obs p6, p8, pc `any("T")` / `any("t")` | r2 23:40 |
| 46 | lists: elements of length 1 are converted, a list of length 1 inside is NA, others an error | case 6; obs p6 `any(list(1))`, `any(list(list(TRUE)))` / `any(list(1:2))`; p8 | 22:50 |
| 47 | na.rm: off only if it is one logical value, number or text that means FALSE; atomic and longer than one: error | obs p6, p8 `na.rm=0`, `"F"` / `NA`, `"0"`, `NULL`, `list(FALSE)`; `c(TRUE,FALSE)` | 22:50 |
| 48 | functions, calls, environments in any, all: refusal | an error in R for most (obs p6 `any(sum)`), but a symbol isn't; can't be told apart here | 22:50 |
| 49 | isTRUE, isFALSE by the definition on the page; missing x is an error | page L, Details; cases 4, 5, 8, 11 | 22:50 |
| 50 | abs: whole for logical and whole numbers, all attributes stay; -0 gives 0 | page M; case 24; obs p6 `abs(TRUE)` / `abs(-1.5)`, `abs(structure(TRUE,foo="a",class="k"))` | 22:50 |
| 51 | abs of complex: length of the vector, Inf if a part is infinite | page M; C11 F.10.4.3 (hypot); obs p6 `abs(1e300+1e300i)`, `abs(complex(real=Inf,imaginary=NaN))` | 22:50 |
| 52 | sign: -1, 0, 1 as double, NA and NaN stay, sign(-0) is 0, all attributes stay | page S; cases 25, 27, 29, 31; obs p6 | 22:50 |
| 53 | abs, sign: text, NULL, lists, functions: error; sign of complex: error; one argument needed | page S; obs p6 `abs(NULL)`, `sign(1i)`, `abs(1,2)` | 22:50 |
| 54 | operators match by place, names have no effect; number of operands checked | page G; obs p5 `\`-\`(e2=1,e1=5)`, `\`+\`(1,2,3)`, `\`*\`(1)` | 22:50 |
| 55 | factors, dates, date-times, differences, data frames, version numbers: refusal | TASK, Not part of this; page G names them as classes with methods | 22:50 |
| 56 | the words of the messages | obs: plain messages that programs printed (R-RUN.md: free to use); in other places our own | 22:50 |
| 57 | complex + - * of NA and an operand with a NaN part, for * also an infinite part: refusal | R gives NaN or NA there (obs rnd1, rnd2, rnd4), NA with finite operands (obs p4 `NA*(1+2i)`); no source tells the rule | 22:54 |
| 58 | longer named vector, array of length one second, arithmetic. No names: whole vector with double; whole vector with `/ ^` and whole or logical; logical vector with whole or logical. Names: logical vector with double or complex; whole or double with complex. Refusal: double vector with logical, whole or double; whole vector with whole or logical and `+ - *`; complex vector. Array first: no names | obs2 q2 (each type pair, in place and held), held_place; reader's names1, names2. In the refused rows R prints names if the vector is written in place, `c(a=1,b=2)+matrix(2)`, and none if held, `{x<-c(a=1,b=2);x+matrix(2)}`; the function sees only values. The others are the same in both forms: `c(a=TRUE,b=FALSE)*matrix(2)` / `c(a=1L,b=2L)*matrix(2)` | r2 23:40 |
| 59 | [31] [32] for an array with one extent: only dim and dimnames | names() of such an array are its dimnames; R also stores names there (obs pe), see DIFFERENCES.md | 22:54 |
| 60 | (-Inf)^y with y > 2^64: Inf, and a warning for each such element; y < -2^64: 0, no warning | obs2 q2 `(-Inf)^(2^64)` (none) / `(-Inf)^(2^64+4096)`, the next double (one); `c(-Inf,-Inf)^2^70` (two) / `c(-Inf,1)^c(2^70,2^71)` (one) | r2 23:40 |
| 61 | xor of one series (class ts) with names or extents on either side: refusal | obs shapes: R drops the names there, but not without the class; obs2 ts2 `xor(ts(1:3),matrix(1:3))` makes dimnames from the text of the call. Two series: row 65 | r2 23:40 |
| 62 | elements have the Python type of their vector: doubles are floats before `^`; whole numbers int, not bool; whole numbers beyond 2^31-1 and numbers beyond the doubles in an operand: refusal | TASK, table of helpers (RVector) and Accuracy; derivation: 2147483647^2 = 4611686014132420609 lies between two doubles, so the product must be made of floats to be rounded; no R value holds such elements | r2 23:40 |
| 63 | empty result of whole type (+ - *) with an empty whole operand that has further attributes: refusal | obs2 q2, held_place: `structure(integer(0),foo=1)+1L` keeps foo / `{x<-structure(integer(0),foo=1);x+1L}` doesn't. Double and logical ones are the same in both forms (none) | r2 23:40 |
| 64 | two series of class ts: the common window; its start is the later of the two starts, its end start + (n-1)/frequency; frequency; class ts. The last digits of start and end are our own and can differ from R's; no rule is fitted to them | page T (arithmetic "will attempt to align time axes"); derivation: a time belongs to both series only from the later start on; obs2 ts1 `x-lag(x,1)` / `x-lag(x,-1)`, with frequency 12, 7, 4, for the window and the values. The difference: DIFFERENCES.md, from check/report-2.md | r3 Dec 25 00:15 |
| 65 | both series lose names and other attributes, also over the same times; every operator and xor | obs2 ts2 `structure(ts(1:4),foo="a",names=letters[1:4])==ts(1:4)` / the same with `*structure(4:1,foo="b")`, where they stay | r2 23:40 |
| 66 | no common time: NULL with one warning, before the types are looked at; xor: two warnings and an error | obs2 ts1, ts2 `ts(1:3)+ts(1:3,start=4)`, `ts(c('a','b'))+ts(1:3,start=9)` / `ts(1:3)+ts(1:3,start=3)` | r2 23:40 |
| 67 | frequencies that differ by 1e-4 or more, starts off the common grid by 1e-5 steps or more: error; differences up to 1e-7 steps count as none for which values meet; the start stays the later one to its last digit (row 64), so there it can differ from R's by as much; between: refusal | obs2 ts2 `frequency=1.0001`; ts3 `2e-5/f` / `1e-7/f` for six frequencies. The bound itself isn't known | r3 Dec 25 00:15 |
| 68 | two series, one with extents; one common time only: refusal | obs2 ts2, ts1, ts4: R writes names from the text of the call, `x.Series 1`, `x` (`{x<-ts(5);y<-ts(6);x*y}`, `{x<-ts(1:3);y<-ts(1:3,start=3);x+y}`) | r2 23:40 |
| 69 | a series beside an array of as many elements: extents and dimnames of the array and the time axis if the first extent is the number of times, else an error | obs2 ts1, ts2 `ts(1:3)+matrix(1:3)`, `ts(1:3)==array(1:3,c(3,1,1))` / `ts(1:3)+matrix(1:3,1)` | r2 23:40 |
| 70 | names of arguments: xor() by x and y, twice the same, an unknown one or a missing one is an error; na.rm twice is an error; abs() and sign() accept only x | obs2 q2 `xor(y=TRUE,x=FALSE)`, `xor(1:3,y=2)` / `xor(x=TRUE,x=FALSE)`, `xor(TRUE,z=FALSE)`, `xor(TRUE)`; `any(TRUE,na.rm=TRUE,na.rm=FALSE)` / `any(NA,na.rm=TRUE)`; `abs(y=1)` / `abs(x=-1)`; RL, Argument matching (cited by TASK) | r2 23:40 |

## At the join

| # | Step | Basis | Time |
|---|---|---|---|
| 71 | a complex number of which one part is missing (Rill's PartNA): `+` and `-` part by part, a real NA having the imaginary part 0, `-z` too; a part that meets NaN or an infinite number stays refused (row 57). Everything else takes such a number as missing (row 17) | definition of the sum by parts; observed: 540 programs (every operator, both orders, one missing part beside 0, 1, 2, NA, NaN, Inf and complex numbers): 509 the same, 31 refused | Dec 25 |
| 72 | one loop written out for each operator (`lib/_rill/elementwise.py`) in the place of `map()`, `repeat()` and `in`; one pair of numbers without attributes by `one_pair()`, which hands NA, -Inf and an overflow on to the rules above | arranged our own way, for the time a step takes on Rill's engine; no rule changes. `test_joined.py` compares both ways | Dec 25 |
| 73 | `abs()` of a time difference: that of its numbers, class and unit kept | row 50 (all attributes stay); recorded cases of `rill-tests/` | Dec 25 |
| 74 | `x / y`, `x ^ y` with a complex number, a data frame, a time difference or a time series: `../rounding/`. Factors and Dates: Rill's own functions for them (in the place of rows 16 and 55) | arrangement of the join | Dec 25 |
