# Basis of every step (written before the code of that step)
"page X" = help page X of base, version 4.6.2, read 12-25 01:24 UTC. "CASES n" = recorded case. "obs a.3" = observed: program 3 in out/obs/a.txt, answer in out/obs/a.out (same for b to f).
Neither the Handbook of Floating-Point Arithmetic nor Ogita, Rump and Oishi was opened; nothing rests on them.
Golub and Van Loan was not opened either; round 1 named it in D9 and E1, which now have other bases.
"DLMF 1.2" = dlmf.nist.gov/1.2, §1.2(v), read 12-25 05:22 UTC with the pages rep, row.names and data.frame. "obs j.1" and so on: out/obs/j.txt, k.txt, l.txt, asked in round 2.
Round 3 asked obs n to t; read or read again 12-25 06:15 UTC: pages rep, lower.tri, matrix, and dist (package stats). "obs n, p" = 83 objects, each in every function; compare/classes.py lays them beside ours.
Round 4 asked obs u to y (35 programs); no page was read again for a rule.
obs e.13 is no longer a basis of any row: it repeated two statements of the withheld program b.2 (report, finding 7).
All rows below: 12-25 01:39 UTC. Later rows carry their own time.

| No | Step | Basis |
|---|---|---|
| **A** | **Readers of arguments** | |
| A1 | An argument that must be there and isn't: error with the argument's name | CASES 35, 37, 51, 52; obs c.15, d.4 |
| A2 | Yes/no for byrow, na.rm: first value; a number is TRUE unless 0; T/TRUE/true/True and F/FALSE/false/False; a factor counts by its code, so any label is TRUE, "FALSE" too; NULL, empty, NA, NaN, other text, lists, functions, environments: error | obs a.6, d.10, f.3; j.2 (labels FALSE, TRUE, no, 0, a, NA, for matrix() and all four of rowSums() and kin), j.3; round 2, 12-25 05:22 |
| A3 | Yes/no for diag, as.factor, make.dimnames: exactly one value, same words; a factor: TRUE whatever the label, a missing one an error; NULL, empty, NA, NaN, several values, lists, functions: error; make.dimnames takes no text and no factor | CASES 43, 58, 60; obs c.6, c.13, e.10; j.1 (seven factors, each of row, col, lower.tri, upper.tri, kronecker), k.6; round 2, 12-25 05:22, replaces "a factor by its label" |
| A4 | Extents of a value: dim; a data frame has (length of row.names, number of columns) | page dim (Details: the lengths of the row.names attribute and of x); round 2, 12-25 05:22 |
| A5 | A frame whose row names are missing, or not as many as a column has rows, is refused | page row.names (as many as rows, none missing; a compact form is never seen through the attribute); page data.frame (same number of rows); round 2, 12-25 05:22, replaces lines 67, 68 of round 1 |
| A6 | Classes. A function that would call a generic (rep, as.matrix, length, as.vector) treats a class only as it was seen: rep() is Rill's own call (the page kronecker names outer(), the page outer names rep()): it keeps what the class's method keeps, and is refused for POSIXct, numeric_version, roman and person, whose class Rill's rep() would drop. For the others a table of whole class vectors, KNOWN_CLASSES, says for which R showed the default; a class vector not in it is refused there | page rep (generic, any class may have a method), page lower.tri and page matrix (as.matrix and as.vector, generic); obs n, p (each class in the table as X and as Y, in the triangles, in slice.index); round 3, 12-25 06:16 |
| A8 | The order in which arguments are evaluated: that of the formals, whatever the order of the call; as.factor before x, make.dimnames before FUN and FUN before further arguments, dims before na.rm; those of a product in the order of the call | CASES 60; observed at the join, 12-25: 30 calls whose arguments write their names; test/rill-part-matrices.test.ts has them |
| A9 | Complex numbers that are computed with (sums, means, products, kronecker()): one with NA in either part is NA as a whole. matrix() and t() keep it as it is | Rill's one missing complex value (DIFFERENCES.md); observed at the join: 76 calls print as in R |
| A7 | A factor whose codes have no label in its levels is refused where its text is needed or FUN would get it | R: an error or missing labels, by the case (obs q.6); round 3, 12-25 06:16 |
| **B** | **matrix()** | |
| B1 | Data NULL, function, environment, language: error | obs a.8 |
| B2 | A factor gives its labels as text; other atomic vectors keep type and lose attributes; lists and frames stay lists; a list with a class must be in KNOWN_CLASSES, POSIXlt refused | page matrix (data; classed objects that aren't atomic go through as.vector); obs a.8, f.3, n, p (n.20: POSIXlt gives one list per time); round 3, 12-25 06:16 |
| B3 | nrow, ncol: plain number or logical, first value, cut towards 0; text, factor, list, complex, NULL: error; NA, NaN, empty: error; below 0: error; above 2^31-1: error | CASES 77; obs a.4, a.5, e.18 |
| B4 | A missing extent is length/other, rounded up; neither: one column; other = 0 with data: error, without: 0 | page matrix (Details); CASES 71, 75; obs a.3, e.2 |
| B5 | Fill by columns, or by rows, recycling | page matrix; obs a.10 |
| B6 | No data: NA of the type, NULL for lists | page matrix (Details); obs a.9 |
| B7 | Warnings, with n > 1 values: 0 cells: one text; cells a multiple of n: silent; n and nrow no multiple of each other: rows text; else the same for ncol: columns text; else "differs" text. n = 0 or 1: silent | obs a.1, a.2, a.10, e.1 (all n to 9 and 12, extents 0 to 7), e.2 |
| B8 | dimnames: NULL, an empty list or any empty vector: none; list of 1: rows; more than 2: error; each NULL or as long as its extent, else error; an empty vector in the list counts as NULL; a vector with values, function, environment: error; a data frame is the list of its columns with its names; values as text (a factor: labels, a class like Date dropped); list names kept; an element that is a character vector stays as it is, with names, class and other attributes; any other gives plain text without names | page matrix (dimnames); obs a.7, e.18, f.3; j.4 (12 kinds of empty vector), j.5 (13 with values), j.6 (frames), j.7; round 2, 12-25 05:22; r.1 (ten vectors), r.2, s.1; replaces "names on the vectors kept"; round 3, 12-25 06:16 |
| B9 | Memory asked for first | TASK.md; obs a.10 |
| **C** | **t(), is.matrix()** | |
| C1 | Matrix: cell (i,j) goes to (j,i); dimnames and their names swap | page t; CASES 66, 74 |
| C2 | Vector or 1-d array: one row; names (or the 1-d dimnames, with list name) become column names | page t; CASES 74; obs b.1 |
| C3 | Other attributes stay (levels, class, others) | page t (Value); obs b.1 |
| C3a | A list with a class, such as a fitted model or its summary: refused | decided by the project: it prints by names that t() turns into column names; `t(lm(mpg ~ wt, mtcars))` prints `Call: NULL` and `No coefficients` in R |
| C4 | Time series: loses its times and class | obs b.1, e.12 |
| C5 | Data frame: as.matrix() first | page t; CASES 80; obs b.3 |
| C6 | More than two extents, NULL, functions, environments, language: error | obs b.1 |
| C7 | is.matrix(): a vector or list with two extents, no data frame; anything else FALSE | page matrix; obs b.4 |
| **D** | **Products** | |
| D1 | Arguments go by place, whatever their names; fewer than needed: error; more than two: a warning, the rest unused | obs b.15, e.11 |
| D2 | Logical, integer, double, complex only; factors, text, lists, frames, NULL as x and others: error; y = NULL means x | page crossprod; obs b.9, e.11 |
| D3 | Result double, or complex if one side is | page matmult (Value); obs b.10 |
| D4 | Anything without exactly two extents counts as a vector | page crossprod (Note); obs b.9, e.3 |
| D5 | x %*% y, two vectors: equal lengths: 1 by 1; x of length 1: 1 by m; else error | page matmult; CASES 64; obs b.5, b.8 |
| D6 | x %*% y, one vector: the row (left) or column (right) if it fits, else the other way if the matrix's inner extent is 1, else error | page matmult; obs b.5, b.7, b.8 |
| D7 | crossprod: like D5, D6 for t(x) and y, but a vector x has only the column reading | page crossprod; CASES 21, 22; obs b.6, b.7, b.8 |
| D8 | tcrossprod: two vectors: n by m; vector x: row if it fits, else column if ncol(y) = 1; vector y: if nrow(x) = 1 only the row, if it fits; else the column if ncol(x) = 1; else error | page crossprod; CASES 22; obs b.6, b.7, b.8, e.3, f.1, g.1 (all extents 0 to 3) |
| D9 | Entry (i,k) is the sum over j of l(i,j) r(j,k); no inner extent: 0 | DLMF 1.2.34; CASES 26, 64, 70, 76; obs b.8; round 2, 12-25 05:22 |
| D10 | Finite entries: engine; error at most n u sum abs(l) abs(r) to first order (derivation: each product and each of n-1 additions brings a factor 1+d, abs(d) <= u) | derivation; TASK.md |
| D11 | -0 comes out as 0 | obs d.14 |
| D12 | A term with a factor NA, NaN or infinite is itself never finite, and adding finite numbers to such a sum doesn't change it. So only the places j with such a factor are walked. Real numbers whose finite products may overflow: all places are walked. Complex: the same, but if the outcome is NA and in the real or the imaginary part both the positive and the negative finite terms add up to 2^1024 - 2^1000 or more (the range, less a margin for rounded additions), refused | derivation: NaN comes from finite terms only as Inf - Inf, so both signs must pass the range; one sign alone gives Inf, and NA + Inf is NA. n rounded additions grow a sum by at most the factor (1 + 2^-53)^n, below 1 + 2^-24.9 for n to 2^28. obs b.11, j.14 (real), l.2, o.1 and t.1 (complex: one sign: NA, both signs: NaN in one part and NA in the other, or NA in both, by the order; the first of these is what Rill's single missing value can't hold); replaces "complex: never needed"; round 3, 12-25 06:16; margin 06:18, obs t.1 06:32 |
| D13 | NA against NaN: in a sum the first met stays; in a product the left factor's, in crossprod the right factor's | CASES 24; obs b.11, b.12, e.4, e.5 |
| D14 | Complex finite: (P+iQ)(S+iT) as one real product [P Q] [S T; -T S] | derivation: real part PS-QT, imaginary part PT+QS |
| D15 | Complex, not finite: NA times finite is NA; NaN without Inf times finite or NaN is NaN+NaNi; first met stays; everything else refused | obs b.13, e.6; the rest has no simple rule |
| D16 | dimnames: rows from x, columns from y; both NULL: none; list names go along, "" where one side has none | page crossprod (Value); CASES 76; obs b.6, b.14 |
| D17 | Names of a plain vector are never used | page matmult (Details); obs b.5, b.6 |
| D18 | 1-d arrays with dimnames: used by %*% on either side and by crossprod for y, if as long as the outer extent; never else | obs b.9, e.3 |
| D19 | A vector with values against a matrix whose inner extent is 0 counts as 0 by 0 (not for y of tcrossprod); added 12-25 01:45, D8 corrected | obs g.1 (all extents 0 to 3) |
| D20 | Real, all factors of the cell finite, but products or partial sums pass 1.8e308: with P the sum of the positive terms and N that of the negative ones: P and N in range: the engine's value; one of them 0: Inf or -Inf; N below 2^1023 and one positive term alone above N + 2^1024: Inf in every order, the other way round -Inf; else refused | derivation (no partial sum falls below -N, so -Inf never comes up, and after that term every partial sum is above 2^1024); obs j.13, k.8: Inf where the rule says so; where it refuses R gives Inf, -Inf or NaN for the same numbers; round 2, 12-25 05:22 |
| D21 | Complex, finite factors, where that happens in a real or imaginary part: refused, in kronecker too | obs j.15: Inf~NaN, Inf~Inf, NaN~NaN for the same product in different calls; round 2, 12-25 05:22 |
| **E** | **kronecker(), %x%** | |
| E1 | Extents padded with 1; result extents multiply; cell x*dY+y in each dimension holds FUN(X[x], Y[y]); a vector has one extent, its length | page kronecker (Details, Value); obs c.1; round 2, 12-25 05:22 |
| E2 | FUN "*" (default, %x%): numbers, logical, complex only; double or complex result; NA or NaN of X first | obs c.1, c.4, c.8, e.8 |
| E3 | Other FUN: called once; X varies fastest, Y slowest; names repeated along; further arguments passed on. The operands are repeated by Rill's rep(). No class: only names stay. What R's rep() showed for the classes: kept with its own attributes (factor, ordered and AsIs factors: levels; Date, AsIs Date; POSIXct: tzone; difftime: units; numeric_version and its two kinds; roman; person) or dropped (the other entries), other attributes gone. Any other class: by rep(), not refused | page kronecker (...); page rep (Value: names, no other attributes: the default method; generic, so a class may have its own); CASES 27, 29, 30, 39; obs c.7, e.8, e.9, k.1, k.2, k.3, l.1, n, p; replaces "every other class and attribute is gone"; round 3, 12-25 06:16 |
| E4 | Its result: type and values are kept, attributes not; a wrong length or NULL: error | obs c.5 |
| E5 | FUN: a function; one text (names, class or extents on it don't matter), looked up as E11 says, where the text "*" stands for the product of E2, whatever `*` the user has defined; a symbol: always looked up, `*` too, so whole numbers stay whole and overflow as the function `*` does it. An unknown name, NULL, NA, numbers, a factor, a list, several names: error; a call: refused | page kronecker (FUN); CASES 23, 36, 38; obs c.5, l.4, u.1 ("*" against as.name("*"), quote(`*`) and the function: type, overflow, logical, double, complex), u.2, u.3 (eight kinds of text), u.4, u.6, u.10; replaces "a symbol counts as its name"; round 4, 12-25 07:01 |
| E11 | The name of a function is looked for among the functions of base R first, then among what the user made at top level, then in the attached packages; a function made inside another function or in local() isn't found, nor a value that is no function | obs w.1 (own paste, + not used), w.2 (own sd, head used), w.3, w.4 (local ones not found), w.5, w.6 (names like X, Y, FUN too), y.1 (a function of an attached package; not of one that isn't attached), y.2 (own function before the attached package's); round 4, 12-25 07:01 |
| E12 | Further arguments beside the text "*" or without FUN: error, whatever they are, NULL and named ones too | obs u.7, x.1 (eight programs); replaces the refusal; round 4, 12-25 07:01 |
| E13 | FUN gets a complex number of which one part is missing as it is; the product itself takes it for NA (D15) | page kronecker (FUN is called with the elements); definition: `Im()` of such a number is a number |
| E6 | make.dimnames: labels "x:y" in the order of E1, "" for a missing side; no dimnames on either: none; list names dropped; a vector's names are its labels | page kronecker; obs c.2, c.3, e.8, f.4 |
| E7 | X or Y NULL, function, environment, language or frame: error | CASES 40; obs c.4, f.4 |
| E10 | Names that reach FUN. An operand is whole if it has as many extents as the product, else it is padded. A vector without extents: its names if the product has one extent, else none. Whole with one extent: its dimnames. Whole with two or more: its own names, if it has some beside the extents. Padded with extents: none. Class and levels stay | page kronecker (padded with dimensions of size one); page dim (setting dim removes names and dimnames; without setting they stay); page rep (names); obs m.1, m.2 (no names of their own), v.1 to v.6, w.10 (with), w.8 (padded from 1 by 2 to three extents: none); replaces "padded or not, none"; round 4, 12-25 07:01 |
| E9 | Of an empty product FUN gets the empty operand with its padded extents and all its attributes; dimnames and names of its own only if it is whole (E10), otherwise setting the extents took them; one that had values comes without extents, by E3 and E10 | page dim (as E10); obs h.1, h.2, k.3, v.7, w.9 (nine operands); replaces "never dimnames or names"; round 4, 12-25 07:01 |
| E8 | "*" never gives -0, neither does a real or imaginary part; added 12-25 01:45 | real: observed, compare/s2 of round 1 (previous/previous/, programs 11, 74, 84). Complex: own choice, invisible in print; R sometimes has -0 there without a rule I could state (obs j.16, compare/s21 243, 288; the plain formula (ac-bd)+(ad+bc)i was tried in round 2 and agreed less); round 2, 12-25 05:48 |
| **F** | **rowSums() and kin** | |
| F1 | At least two extents, else error; frame: as.matrix() first; text, lists: error; a factor counts by its codes | page colSums; obs d.11, e.16; j.17, j.18 (labels a..c, 1..8, "10".."30", ordered; NA); round 2, 12-25 05:22 |
| F2 | dims: one number from 1 to extents-1 (checked before cutting), cut; else error; text and factors refused | page colSums; obs d.7, d.9, e.17; j.19 (all four functions, 2 and 3 extents; for text "1" some give a value and some an error); round 2, 12-25 05:22, replaces "one digit as text is taken" |
| F3 | row*: over the later extents, col*: over the first dims | page colSums; obs d.7 |
| F4 | Sum exact, rounded once; never -0 | TASK.md (exact sum rounded once, by the helper exact_sum); obs d.14 for -0 |
| F5 | Mean: sum s and rest r = sum(x)-s, both rounded once, (s+r)/n rounded once | derivation: s+r misses the sum by at most u^2 abs(sum) |
| F6 | NA, NaN, Inf: added in order, the first NA or NaN stays | page colSums (Details); obs d.5, d.6 |
| F7 | na.rm: NA and NaN go, the mean divides by what is left; none left: 0 and NaN | page colSums (Value); obs d.5, d.11 |
| F8 | Complex: with an NA the result is NA, if no other value has NaN in a part and no part holds both Inf and -Inf; else refused. Without NA real and imaginary part apart; na.rm drops a value with NaN in either part | obs d.12, e.7, o.2 (NaN in one part and NA in the other, by the order; Rill's single missing value can't hold it); replaces "any NA gives NA"; round 3, 12-25 06:16. With an NA beside plain numbers R's result has NA as real part and the imaginary parts added up (obs x.2); is.na() and print() show NA in both, Im() differs: DIFFERENCES.md; round 4, 12-25 07:01 |
| F9 | Type double or complex | page colSums (Value); obs b.10 |
| F10 | One extent left: names; more: extents and dimnames with their list names, NULLs kept | page colSums (Value); obs d.8, d.13, f.5 |
| **G** | **Triangles, row(), col(), slice.index()** | |
| G1 | lower.tri: row > column (or =, with diag); upper.tri: row < column; no dimnames | page lower.tri; CASES 41 to 58; obs c.14 |
| G2 | Without two extents: a column of length(x). A dist object: Size by Size, if its length is Size(Size-1)/2, else refused. A class not in KNOWN_CLASSES, and POSIXlt: refused | page lower.tri (as.matrix(x) first); page dist (Size; length n(n-1)/2; as.matrix gives the full matrix); CASES 49, 50; obs c.14, n (dist: 3 by 3, POSIXlt: 2 by 11), p (dist of 2 and 4); round 3, 12-25 06:16 |
| G3 | NULL, functions, environments, language: error | obs c.14 |
| G4 | row(), col(): the number of the row or column; other than two extents: error | page row; obs c.11 |
| G5 | as.factor: labels are the dimnames, for a frame its row names or names, else numbers as text; levels each once in order; NA may be a level; a frame without names is refused | page row; page row.names; CASES 43; obs c.12, e.14, j.20; round 2, 12-25 05:22; page data.frame (columns have names); round 3, 12-25 06:16 |
| G6 | as.factor without cells: error if there are two labels or more | obs c.12, e.14, f.2 |
| G7 | row(), col(): the yes/no argument is checked before x; the triangles evaluate x first (A8) | CASES 60; obs c.15; A8 |
| G8 | slice.index: 1 + sum n_k (i_k - 1), the page's formula, also for a dimension named twice; without extents: one, the length, where a class not in KNOWN_CLASSES, and POSIXlt, is refused | page slice.index; obs d.1, d.2, d.3, n (POSIXlt: the number of times), p; round 3, 12-25 06:16 |
| G9 | MARGIN: numbers from 1 to the number of extents (before cutting), cut; names of dimensions, a frame has none; else error; logical and factor refused | page slice.index; obs d.2, e.15, k.7; round 2, 12-25 05:22 |
| G10 | x that is a function: length 1, NULL: 0; environments and language refused | obs d.3 |
| G11 | Slice numbers above 2147483647: refused | obs j.10, j.11, j.12: up to 2^30 numbers, beyond a warning and missing values; round 2, 12-25 05:22 |

Arranged our own way on purpose (no row needed): the order of the checks except G7, the split into readers, plan, engine and labels; triangles by border per column; slice.index and the Kronecker places built extent by extent; terms with NA beside the engine.
Corrected after the first comparison with R: D8, D19, E8 (times in the rows).
The number of cells, the order of checks and the split into _whole, _operand_names and _attributes in round 4: arranged our own way.
