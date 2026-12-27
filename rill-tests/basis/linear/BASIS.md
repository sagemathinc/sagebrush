# Basis (each group written before its code)

The rows about the symmetric or Hermitian test (Z2a to Z2k) are carried out in `symmetric.py`, which the part `decomp` uses too.

LAPACK files are those of github.com/Reference-LAPACK/lapack, master, SRC, opened 2026-12-24. "Page" = help page in base.

| # | Step | Basis | Time (UTC) |
|---|---|---|---|
| S1 | PA=LU, largest element of the column as pivot, the first one of a tie | Definition; dgetrf2.f 186-214 (IDAMAX: first largest); page det "uses an LU decomposition" | 21:05 |
| S2 | element as one sum, rounded once | Derivation in DESIGN; case 67 (det 1) needs the products added together before a_33, case 62/64 (det 0) on the other side | 21:05 |
| S3 | multiplier by reciprocal, by division below the smallest normal number | dgetrf2.f 204-210; case 61 | 21:05 |
| S4 | forward and back substitution, dividing by the pivot, one sum per element; plain running sum if the sum leaves the range | definition of LUx=Pb; case 22 (NaN, -Inf, Inf), case 28 (1e-309), 20, 24 | 21:05 |
| S5 | halves with matmul above order 128, inverted blocks of 32 | derivation: [L11 0; L21 L22] | 21:05 |
| S6 | zero pivot: error | TASK 1; LAPACK dgesv INFO>0; text ours | 21:05 |
| S7 | rcond(1-norm) < tol: error, strictly; no check for tol <= 0; default 2^-52 | page solve, tol; case 4 (2^-52 solved, just below: error); 25, 28 | 21:05 |
| S8 | text of that error | cases 4, 7, 8, 9 | 21:05 |
| S9 | the estimate | dlacn2.f 174-303 and dgecon.f 269-275; case 6 (tol 0.45 between the true 0.4 and the estimate: solved) against case 7 | 21:05 |
| S10 | interval, strip, refusal inside | derivation in DESIGN (replaced by S10c) | 21:05 |
| S11 | exact decision for one nonzero per row and column | derivation: W is the reciprocal, est = max; cases 4, 5, 8 | 21:05 |
| S12 | b missing: identity; vector gives vector, matrix gives matrix | page; cases 2, 11 | 21:05 |
| S13 | names: rows from colnames(a), columns from colnames(b), or rownames(a) for the inverse | page, Details; cases 25, 27 | 21:05 |
| S14 | vector b and a with column names | NO BASIS (page speaks of rows and columns only): refused | 21:05 |
| S15 | names of a vector b dropped | case 27 | 21:05 |
| S16 | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S17 | LINPACK=TRUE an error; further arguments ignored | page; case 16 | 21:05 |
| S18 | complex, qr | TASK "Not known" 3: refused | 21:05 |
| C1 | size checks in the order positive, ncol, nrow; texts | cases 32, 35, 36, 37, 48, 49, 56 | 21:05 |
| C2 | size read from text and complex | case 41, 48; other forms refused | 21:05 |
| C3 | first zero on the diagonal: error text | cases 34, 58; dtrtri.f 170-175 | 21:05 |
| C4 | W U = I by columns, X = W W' | derivation; page (inverse of X'X); cases 31, 33, 44 (n=3), 54 | 21:05 |
| C5 | lower triangle not read | page ("upper triangle"); cases 45, 46 | 21:05 |
| C6 | a vector is one column | page: size = NCOL(x); case 33 | 21:05 |
| C7 | result without dimnames | page Value names none; asked in QUESTIONS | 21:05 |
| D1 | product of pivots, sign of the permutation, mantissa and exponent apart | derivation; cases 38, 61, 63 | 21:05 |
| D2 | size 0: 1 | case 69; empty product | 21:05 |
| D3 | list of modulus and sign | page det, Value | 21:05 |
| D4 | sign for determinant 0 | NO BASIS: determinant() refused, det() is 0 (cases 66, 70) | 21:05 |
| D5 | det ignores further arguments | cases 39, 65; page "currently unused" | 21:05 |
| G1 | matrix: diagonal; nrow/ncol an error | page; cases 73, 79, 81 | 21:05 |
| G2 | names if row and column names agree on the diagonal and names is true | page Value; cases 82, 84 | 21:05 |
| G3 | scalar alone: identity of size as.integer(x) | page; cases 74, 78; errors 75, 76, 77 | 21:05 |
| G4 | vector: diagonal, type kept, recycled, warning when not even | page, Value; cases 72, 78; text ours | 21:05 |
| G5 | length 0 | cases 82, 83 | 21:05 |
| G6 | x missing | page; case 80 | 21:05 |
| G7 | one number with only ncol, or with names | page unclear: refused | 21:05 |
| G8 | diag<-: length 1 or that of the diagonal; higher of the two types; attributes kept | page diag; page Extract (types) | 21:05 |
| E1 | checks: square, finite, only.values, symmetric, in this order | cases 97, 100, 110, 117; 95; texts 94-97, 106, 107, 111, 112, 118 | 21:05 |
| E2 | text, factor count as not finite | cases 94, 96 | 21:05 |
| E3 | flags read from numbers, text, complex | cases 91, 104, 111; page logical | 21:05 |
| E4 | symmetric missing: isSymmetric, tolerance 100 eps, mean relative difference of differing elements, absolute if the mean is <= tolerance | pages eigen, isSymmetric, all.equal | 21:05 |
| E5 | dimnames differ: page isSymmetric says not symmetric, unclear for eigen; both ways computed, given if they agree, else refused | case 101 (agree) | 21:05 |
| E6 | values by exact fractions, decreasing; by modulus if not symmetric | derivation; page eigen | 21:05 |
| E7 | symmetric: lower triangle only | page; case 101 | 21:05 |
| E8 | symmetric vectors: sign and order | dsytd2.f 276-315 with dlarfg.f 141-144 (no reflection at n=2), dstemr.f 503-575, dlaev2.f 152-235; rule derived in the code's comment; cases 86, 90, 101, 113, 114, 115 | 21:05 |
| E9 | unsymmetric, a zero off the diagonal | dgebal.f 249-312, dtrevc3.f 455-515, dlaln2.f 278-319, dgebak.f 232-243, dgeev.f 506-509 | 21:05 |
| E10 | balancing by powers of two | dgebal.f 334-408 | 21:05 |
| E11 | negligible element below the diagonal | dlahqr.f 319-351 | 21:05 |
| E12 | real pair: order and signs | dlanv2.f 187-292, dtrevc3.f 457-515; case 108 | 21:05 |
| E13 | complex pair: positive imaginary part first, larger element real, its sign | dgeev.f 97-98 and 506-523, dtrevc3.f 601-609, dlartg.f90, dlanv2.f 218-292 | 21:05 |
| E14 | ties of modulus keep LAPACK's order | page gives the order by Mod only; dgeev.f; not fixed by a case (QUESTIONS) | 21:05 |
| E15 | a double value, or an order or sign that hangs on rounding | page: "may be ... complex conjugate pairs": refused | 21:05 |
| E16 | list of values and vectors, class eigen; no class and NULL vectors for only.values | page; cases 89, 91, 105 | 21:05 |

Changed after the first run of the cases, written before the changed code:

| # | Step | Basis | Time (UTC) |
|---|---|---|---|
| S2a | OUT, see ANSWERS.md, after round 15, point 1 | | |
| S10a | an element that is zero but for rounding may have either sign in the estimate: both are followed (at most 4 such) | derivation: DLACN2 uses only the sign; case 6 | 2026-12-24 21:14 |
| S10b | if the elimination leaves the range, the strip is 2^-53 | same practical assumption as S10; case 23 (rcond 8e-311 against 2^-52: error) | 2026-12-24 21:14 |
| S9a | elements equal to the last bit count as a true tie: the first is taken; elements only nearly equal are followed both ways | dlacn2.f 213, 268 (IDAMAX: the first); case 6 (solved only by the first) | 2026-12-24 21:15 |
| S10c | strip from first-order sensitivity in place of 2 eta (replaces S10b too) | derivation in DESIGN, "Strip"; case 23 against cases 4 and 7 | 2026-12-24 21:15 |
| D1a | if the elimination overflows: decimals of 60 digits up to order 128, above that a power of two | TASK 3 ("without overflow on the way"); derivation: the same elimination with a wider exponent | 2026-12-24 21:16 |

Correction, 2026-12-24 21:24 UTC, after the code: rows S5, S9, S10 and C4 also named Higham's book. It wasn't opened, so it is no basis; the rows stand on the derivations, LAPACK files and cases they name. DESIGN.md mentions the book for orientation only.

# Round 2 (after check/report.md)

Rows written 2026-12-24 21:53 UTC, before the code. They replace the rows named in the second column. "HM" = N. J. Higham, T. Mary, "A new approach to probabilistic rounding error analysis", University of Manchester MIMS preprint, opened today at eprints.maths.manchester.ac.uk/2673/1/paper.pdf.

| # | Replaces | Step | Basis |
|---|---|---|---|
| S10d | S10, S10b, S10c | Noise of the reciprocal condition number: b = min(b1, b2). b1 = 5u sqrt(sum of c(k)^2), c(k) the largest effect of rounding number k; b2 = u times the sum of the c(k) | b2: proved, every rounding at its worst (HM (1.2) and Lemma 2.2, first order). b1: HM Lemma 2.3 (Hoeffding) under HM Model 2.1 (roundings independent, mean 0); it fails with probability at most 2 exp(-25/2) = 7.5e-6 (HM Table 2.1, lambda = 5). Effects c(k): derivation in DESIGN, "Noise" |
| S10e | S10c, "strip 0 if our factors are exact" | taken out. An element counts as free of rounding only if every order of evaluation is exact: all operands free of rounding, all products exact, and all terms multiples of one power of two g with sum of moduli <= 2^53 g | derivation: every partial sum is then a multiple of g below 2^53 g, so it is a double; HM after Model 2.1 names such operations; case 13 (rcond 2.8e-16 solved: noise must be below 0.6e-16), report finding 4 on the other side |
| S10f | - | our own factorization errors taken out: 1/abs(W) corrected by y'(PA - LU)x in 60 digits, up to order 128; above that counted as a second noise | derivation in DESIGN, "Noise" |
| S10g | S9a and S10a, the thresholds 1e-10 | theta, a bound for the change of the inverse up to a factor; an element of W v within theta abs(W) abs(v) of 0 has an open sign, elements within that of the largest may be the largest, estimates within that are taken as either | derivation in DESIGN, "Direction". Exactly equal elements: still S9a (case 6) |
| S10h | - | zeros forced by the pattern of A have no open sign | derivation: the inverse of PA has nonzeros only inside the transitive closure of its pattern (Cayley-Hamilton: it is a polynomial in PA) |
| S10i | S10a "at most 4", S9 "400 steps" | limits of work: more open signs or more steps than that is a refusal, never an answer | TASK 1 |
| S10j | S10b | factors that leave the range: error if rcond of the exact inverse + noise of the factorization scaled by a power of two is below tol, else refused, never solved | scaling by 2^k changes no rounding while nothing leaves the range; case 23 |
| S10k | - | theta >= 1/8 and the bounds still open: refused | the first-order derivation needs theta small |
| S14a | S14 | stays refused. Page solve: names "of the result are taken from the column names of a and of b": row and column names only; cases 25, 27, 11 have no names in a | NO BASIS |
| S14b | - | text for a wrong number of rows of b newly written | our own words |
| C4a | C4 | above order 128 the triangle is inverted by halves with matmul | derivation: [A B; 0 D]^-1 = [A^-1, -A^-1 B D^-1; 0, D^-1] |
| E5a | E5 | symmetric missing: row and column names not identical means not symmetric, so the general way | page eigen, "symmetric": isSymmetric(x) is used; page isSymmetric, Details: "only symmetric if its rownames and colnames are identical", "used inside eigen by default"; case 101 fits |
| E14a | E14 | values r and -r (trace exactly 0): the numbers of dlanv2 are formed in doubles, on the scaled and balanced matrix, with each product-and-sum both rounded twice and fused; if all agree on which is larger in modulus or on a tie, that order is given, else refused | page eigen (order by Mod); dlanv2.f 187-203 (first branch), 213-276 (second), dlapy2.f 105-110, dgeev.f 341-364 with dlascl.f 248-273 (one factor); TASK "Not known" 1: give what the opened routine gives and say so |
| E12a | E12, E8 | the sign of p = (a - d)/2 is that of the double a - d on the scaled matrix, so -0 counts as minus | dlanv2.f 201 (SIGN(.., P)); the other sign tests (dlaev2.f, dlacn2.f 198, 235, 252) are comparisons, where -0 is 0 |
| E17 | - | rescaling: dgeev when the largest element is outside [2^-459, 2^459], dsyevr outside its RMIN and RMAX; values scaled back, vectors as they are | dgeev.f 338-366, 529 on; dsyevr.f 492-536 |
| E18 | - | reduction to Hessenberg form does nothing at size 2 | dgehd2.f 190-195 calls dlarfg with N = IHI - I <= 1, where dlarfg.f 141-144 returns TAU = 0, so H = I |
| E19 | E8, E13 | only.values = TRUE: what is open only in the vectors is not asked | page: vectors NULL; the values are fixed by the matrix |
| E20 | E10 | the powers of balancing are found from the exponents, not step by step | derivation: the step loops only compare numbers times powers of 4 |

Still refused from the reader's list, looked up again today: determinant() of a singular matrix (page det: sign "+1 or -1 according to whether the determinant is positive or negative", 0 is neither); a double value off a triangle (page eigen: "may be ... complex conjugate pairs"); vectors of a spiral with unequal diagonal; NA in solve() and det() (page solve: "platform-dependent"); diag(n, ncol=) (page diag: nrow = as.integer(x) only if "neither nrow nor ncol is specified", nothing said otherwise); diag(n, names=) (page diag contradicts itself: "the only argument" against "neither nrow nor ncol"); complex matrices, qr (TASK "Not known" 3).

Written 21:59 UTC, after the first run of the cases (7, 9, 13 and 23 were still refused) and before the changed code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S10m | S10e "sum of moduli" | the sum of the positive terms and that of the negative ones are each <= 2^53 g | derivation: every partial sum lies between the two; case 13 |
| S10n | S10g, form of theta | R dA is bounded element by element, not by the product of the norms; valid only if its norm is <= 1/2, else the interval is open | derivation in DESIGN, "Direction"; case 23 (one column 1e307 times the others: error) |
| S10o | S10a, the runs for open signs | open signs aren't followed one by one: they widen each element of W'signs by twice their share, and every element that may then be the largest is followed | derivation: a change of sign i changes element j by 2 abs(w_ij); case 7 |
| S10p | S10k in part | a second upper bound: for the start vectors v of the method and any row vector y, est >= abs(y'v) / max abs(y'B), so rcond <= max abs(y'B) / (abs(A) abs(y'v)) | derivation: y'v = (y'B)(B^-1 v), Hoelder; dlacn2.f 178-196 (first vector), 276-296 (last); case 9 (80 rows, many small singular values: error) |

Written 21:59 UTC, before the changed code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S10q | S10p, choice of y | y' = (signs of W v)' W / abs(W) for each of the two start vectors v, so that y'v = abs(W v) / abs(W) is as large as possible | same derivation; case 9 (80 rows) |
| S10r | S10j | factors that leave the range: rcond of the exact inverse decides, for the error only; if it isn't clearly below tol: refused | page solve ("tol is a tolerance for the ... reciprocal condition number"); case 23. The noise model has no meaning there |
| S10s (22:00) | S10p | a third upper bound, for columns of very different size: with s = Wv and c = max of (abs(W) E abs(s))_i / abs(s_i) <= 1/4, est >= abs(s) (1 - 2c) factor | derivation: B^-1 v = (I + W dA)^-1 s, and the series is bounded element by element by abs(s) (c + c^2 + ...); case 23 |

Written 22:04 UTC, before the changed code (found by test_condition.py, not in the report):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S9b | S9 | the estimate runs on U^-1 L^-1, that is on A^-1 with its columns in the order of the pivots: same norm, other places for the alternating vector and for the first of equal elements | dgecon.f 214-250: only inv(L) and inv(U) are applied, IPIV isn't an argument (128) |
| S6a | S6 | a computed pivot of 0: an error if A is exactly singular (determinant 0 modulo the primes 2^61 - 1 and 2^89 - 1, up to order 128) | TASK 1, "an exactly singular matrix is an error"; modular test: derivation, determinant of the matrix scaled to whole numbers |
| S6b | S6 | a computed pivot of 0 in a matrix that isn't exactly singular (or above order 128): the pivot is replaced by 2^-70 abs(A), the difference goes into S10f; the error if the bound is below tol, else refused, also for tol <= 0 | rounding made the zero, so another order may not find it (S10d); derivation as S10f |

Written 22:06 UTC, before the changed code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S10t | S10g, S10n (one theta) | the same first-order terms kept apart for each element: for W v an error of 2(dx_i abs(y'v) + (abs(x_i) + dx_i) dy'abs(v)) + q (abs(rest) abs(v))_i, for (signs)'W the mirror image, dx = abs(rest) abs(dA x) / r, dy' = abs(y'dA) abs(rest) / r, q = change of 1/abs(W) over r | derivation in DESIGN, "Direction"; case 9 (12 rows: error) |
| S6c | S6b | the whole decision of S10 is used for the replaced pivot, not only its upper bounds | as S6b |

Written 22:09 UTC, before the changed code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S10u | S10k | if the runs of the estimate can't be told apart: an upper bound t for the reciprocal of abs(A) times the true norm, t = min(high, abs((A + dA) x) / abs(A)); the error if 3t < tol, else refused | N. J. Higham, F. Tisseur, "A block algorithm for matrix 1-norm estimation, with an application to 1-norm pseudospectra" (MIMS EPrint 2006.145, eprints.maths.manchester.ac.uk/321), introduction: LAPACK's estimates "in practice are almost always within a factor ... 3"; 1/abs(B^-1) = min abs(Bv)/abs(v) (definition of the norm); case 9 (12 and 80 rows: error). Published experience, not a proof: said in QUESTIONS |
| E17a (22:15) | E17 | in E14a the two values are compared after dgeev has scaled them back, since a last digit can vanish there | dgeev.f 529-545 with dlascl.f 273; page eigen: sorted by Mod of the values |

Written 22:24 UTC, AFTER the code it describes (noticed while writing DESIGN; the other rows of this round were written before):

| # | Step | Basis |
|---|---|---|
| S10v | shortcut: if r - 8(n + 2)u abs(L) abs(U) / abs(A) >= tol the matrix is solved without the closer look; not if the computed inverse has a number that isn't finite, which tells nothing about r | derivation in DESIGN, "Noise", last paragraph; the exception, added at the join: recorded case solve-overflowing-inverse-default-tol of rill-tests/mat/test_6.R |

# Round 3 (after check/report-2.md)

R can now be asked as a black box (R-RUN.md). "Observed, X" means the program with id X in `rcheck/*.json` and its answer in `rcheck/*.ans.json`. That R 4.5.3 uses OpenBLAS 0.3.34 with LAPACK 3.12.0 (observed, misc.1); the recorded cases came from another library: cases 9, 29 and 62 print other numbers there. So what hangs on rounding inside BLAS isn't taken from an observation alone.

Rows written 22:52 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| E5b | E5, E5a | names have no part in the choice between the two ways | observed eg.1, eg.2: columns named only, yet the decreasing order and the signs of the symmetric way. R's print decides over the page |
| E21 | E9 to E15, E17a, the unsymmetric part of E6 | a matrix not taken as symmetric: the opened routines are followed in doubles, each product and sum rounded once, as the text is written. All the rules of exact numbers and the runs for fused products are taken out | TASK "Not known" 1 ("give what the opened LAPACK routine gives and say so"); observed eig1: 4,375 matrices (whole, decimal, double values, r and -r, spirals): real or complex, order and every bit of the values the same |
| E21a | E10, E20 | balancing | dgebal.f 249-312 (exchange), 334-408 (powers of two) |
| E21b | E11 | negligible element | dlahqr.f 319-351 |
| E21c | E12 | standard form | dlanv2.f 176-298 |
| E21d | E9, E13 | vectors of the triangle or of the pair, turned back, then scaled to length 1 | dtrevc3.f 449-515 and 588-611; dlaln2.f 278-319; dgebak.f; dgeev.f 497-520; dlartg.f90 |
| E21e | E13 | complex pair: the element of larger modulus is made real. The length is the only number that comes from BLAS (dnrm2); it is moved by up to 3 last digits, and if the choice then changes: refused | dgeev.f 506-519; observed eig1: with b = -c, a != d, 424 decided, all the same, 200 open |
| E21f | E10 | a comparison of norms in the balancing that is equal but for rounding: refused, unless each norm has one element | same reason: dnrm2 |
| E21g | E17 | rescaling by one factor, taken back on the values | dgeev.f 341-366, 525-545; dlascl.f |
| E21h | E21f in part | a comparison that is equal but for rounding at the first step counts as "no step" | derivation: at col = row/2 a step turns (col, 2 col) into (2 col, col), the sum stays, and dgebal.f 382 (0.95) then moves nothing; the same for col/2 = row |

Rows written 22:55 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S9c | S9a | equal elements of z: the later one is dropped only if LAPACK surely stores the same double for both. Then (a) all signs are decided, (b) each comes from the substitutions with U' and L' by steps that every order rounds the same way: products exact, and either every partial sum exact or only one sum of two terms, then one division, always of known doubles. Otherwise both are followed | derivation: IEEE operations are functions of their operands; dgecon.f 214-250 and dtrsv divide by the pivot; dlacn2.f 213, 268 take the first of truly equal ones; case 6 (the equal thirds: solved) on one side, observed sing.11 (the reader's example: the error) on the other |
| S9d | S9a at the stop | the method stops at the element taken last only for the run in which that element is the largest; every other element that may be larger is followed as well | dlacn2.f 266-271 (stop only if x(jlast) equals the largest); derivation |
| S6d | S6, S6a | whether A is exactly singular is asked first, at every tol and every order, unless S10v already shows that it isn't: determinant 0 modulo 5 primes below 2^24 (3 above order 128), by blocks of 32 with matmul | TASK 1; derivation: a sum of 32 products below 2^48 is exact in doubles; observed sing.12, sing.9, sing.10 (tol = 0: the error), sing.5, sing.6 (order 200) |
| S6e | text of S6 | "Lapack routine dgesv: system is exactly singular: U[k,k] = 0", if our elimination finds the zero pivot k; own words if A is exactly singular but our pivots aren't 0 and tol <= 0; else the text of S8 | observed sing.1, 4 to 10, 12 to 14 |
| S14c | S14 | a vector b: the result is named by the column names of a | observed names.1, 2, 6, 7, 10; without column names no names: names.8, 9 |
| S14d | S14b, text for a that isn't square | texts "'a' (n x m) must be square", "'b' (n x m) must be compatible with 'a' (n x n)", "'a' is 0-diml", "no right-hand side in 'b'", "'a' must be a numeric matrix" | observed sing.2, 3, 16, 17, 21, 22, 18, 20, 31, 35 |
| S7a | - | tol: the first value counts; NA, NaN or no value: no check; TRUE is 1 | observed tol.2 to 12 |
| S16a | S16 | a finite and regular, b with NA: every column of b that has NA becomes all NA; the same with NaN; NA and NaN together in one column, and Inf, stay refused | observed bna0 to 14: 702 of 702 columns; derivation: each element of A^-1 b contains NA times something |
| S16b | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S20 | - | a data frame of numbers or logical values as a: column names from its names, row names if they aren't 1 to n; a table as a: like its matrix | observed sing.32, 33, df.1 to 5, 9, 10 |
| C2a | C2 | size is cut to a whole number; text is read as a number | observed c2.1 (2.9, "1.9", "0x1", " 1 ", 0.9, -0.5, "1e-1"), c2.2 |
| C6a | C6 | a vector of more or less than one value: the error | observed c2.3 |
| C7a | C7 | no dimnames | observed c2inames.1 |
| D3a | D3 | class "det", attribute logarithm on the modulus | observed dt.1, dt.3 |
| D4a | D4 | determinant 0: modulus -Inf (or 0), sign 1, if the zero pivot is free of rounding in every order (S10e); else determinant() refuses, since LAPACK may find a tiny pivot; det() gives 0 as before | observed dt.2, dt.3 on one side; case 62 (0) against R now (Inf) on the other |
| D6 | OUT, see ANSWERS.md, after round 15, point 2 | | |
| D7 | text | "'x' must be a square matrix", "argument 'logarithm' must be logical" | observed dt.5, dt.6 |
| G3a | G3, G7 | one number with ncol or names, without nrow: nrow is 1 and the number stands on the diagonal | observed dg.1 to 6, dg2.2 to 4 |
| G4a | G4 | no warning when the values don't fill the diagonal evenly or are too many | observed dg.10, dg2.1 (warnings would be shown) |
| G5a | G5 | nrow or ncol of 0: a matrix without elements | observed dg.16, dg2.2, dg2.3 |
| G9 | - | a vector or matrix with a class: the class is dropped (factor: the codes) | observed dg.22, dg.23, dg2.6 (factor, Date, POSIXct, table, unknown class) |
| G10 | G6 | x and nrow missing: the error, also with ncol alone; nrow, ncol: the first value counts, NULL is an error | observed dg.16, dg2.2 |
| G8a | G8 | texts "replacement diagonal has wrong length", "only matrix diagonals can be replaced"; a class of the value is dropped | observed dg.10, dg.23, dg2.7 |
| E22 | - | data frames of numbers, and tables, like their matrix; a text column: the error for values that aren't finite | observed eg.7, eg.8, df.7, df.8 |

Rows written 22:59 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| E12b | E12a | a zero with a minus sign is taken as 0 | observed rcheck/zero_sign.R: c(-0,4,1,0) gives 2 -2, although dlanv2.f 201 alone would give -2 2; c(-1e-300,4,1,0) gives -2 2 |
| E23 | bound of E6 for unsymmetric matrices | (value, vector) is exact for a matrix within 16 units of 2^-53 of the balanced one, measured by its norm | derivation in DESIGN, "eigen"; tested with exact fractions |
| E12c | E12b (withdrawn 23:01, together with its code) | a zero with a minus sign on the diagonal counts as minus, as E12a said | dlanv2.f 201; observed rcheck/zero_sign3.R and zero_sign4.json a, b, d to l: -2 2. Only where c(-0, ...) stands inside the head of a for loop at top level (zero_sign.R, zero_sign2.R, zero_sign4 c, e) R printed 2 -2; that is a matter of how the loop makes its numbers, not of eigen() |

Rows written 23:05 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S16c | OUT, see ANSWERS.md, after round 15, point 2 | | |
| D4b | OUT, see ANSWERS.md, after round 15, point 1 | | |

Rows written 23:21 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| D6a | OUT, see ANSWERS.md, after round 15, point 2 | | |
| D4c | OUT, see ANSWERS.md, after round 15, point 2 | | |

Row written 23:23 UTC, before the changed code (D6a gave NA for `matrix(c(NA,1,5,5),2)`, where R prints 0):

| # | Replaces | Step | Basis |
|---|---|---|---|
| D6b | OUT, see ANSWERS.md, after round 15, point 2 | | |

# Round 4 (after check/report-3.md)

"r4a X" = program X of `rcheck/r4a.json` (made by ask4.py; all shown in `rcheck/r4a.txt`), "r4b X" likewise (ask5.py), "args" = `rcheck/args.json` (compare_args.py), "missing" = `rcheck/missing-*.json` (compare_missing.py). All observed in R 4.5.3.

Rows written 2026-12-25 00:08 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| C6b | C6a | chol2inv(x), x without two extents: doubles (also with one extent, names or a class) give the inverse square of the first value, whatever the length; none gives Inf; size may be 1 only, more is the error; whole numbers, logical values, text, lists, factors: the error | observed r4a c2v.0 to 11, 15 to 24, 32, 39 to 44 (both sides: 5 and 5L, c(2,3) and 2:3) |
| C6c | C6 | a matrix of whole numbers, logical values or text is read as numbers; a class is dropped; data frames and lists: the error | observed c2v.28 to 38, 42 |
| C8 | S18 in part | one value NA, NaN or Inf in a vector: NA, NaN, 0 | observed c2v.11 to 13, 24; derivation: 1/x^2. In a matrix still refused |
| C2b | C1, C2a | size: the first value counts, whatever its kind (factor: its code); none, NULL, a list, a function: the error. The imaginary part is dropped with a warning; text that is no number, and a number beyond the whole ones, warn before the error | observed c2s.0 to 41 |
| D7a | D7 | logarithm: the first value counts; NA, none, a list, a function: the error; a factor counts as true | observed dlog.0 to 25 |
| D9 | D7 | det(), determinant() of a matrix of text or a list: read as numbers; an element that isn't one value: the error; anything with a class, or without two extents: the error with R's text | observed det.0 to 25, dtm.0 to 25 |
| E3a | E3 | symmetric, and names in diag(): more than one value, none, NA, and what is no truth value have a text each; a factor counts as true | observed esym.0 to 21, dgnam.0 to 17 |
| E3b | E3 | only.values: if the first value is NA, or there is none, or it's a list: "invalid 'only.values' argument"; else more than one value: the text of E3a | observed eonly.0 to 21; cases 110 to 112 |
| E24 | E22 | a class is dropped; one number counts as 1 x 1, also with one or three extents | observed eig.12 to 25 |
| S17a | S17, C (LINPACK) | the argument LINPACK given with any value is an error, with R's text | pages solve and chol2inv ("defunct and an error"); observed lins.0 to 7, linc.0 to 7 |
| S21 | - | b as a factor (codes), text, a list of single values, logical values, or with a class: read as numbers; text that is no number: NA and a warning; a list element of another length: the error; a table with two extents keeps its column names | observed b.0 to 45 |
| S21a | - | a data frame as b: for a program with one column the error on extents with (1 x 1), with as many columns as a has rows the error of the list | observed b.27 to 31 |
| S20a | S20 | a with any class, or one number with one or three extents, is taken by its numbers | observed a.0 to 18 |
| G11 | G9, "diag of a list or text" | diag(x): a list or data frame counts as the vector of its elements, text is read as numbers (NA and a warning if it is none), a complex number loses its imaginary part with a warning where it is taken as a size; a matrix of text or a list gives its diagonal unchanged | observed dg.0 to 50 |

Rows written 2026-12-25 00:09 UTC, before the code (to be tried against "missing" before they are kept):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S16d | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S16e | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S16f | OUT, see ANSWERS.md, after round 15, point 2 | | |

Rows written 2026-12-25 00:10 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| G8b | G8, G8a for data frames | diag(x) <- value, x a data frame with r rows and k columns: element i of column i, i <= min(r, k), is replaced; the column takes the higher of its type and the type of value (logical, whole, double, complex, text); other columns, names and row names stay. Length of value 1 or min(r, k), else the error. Refused: a column on the diagonal that has a class, a list as value | observed args, diag<- on 17 data frames with 90 values and 10 values on each |
| G8c | G8 | a diagonal without elements: x stays as it is, also its type, and value may be NULL | observed args, x = matrix(0, 0, 0) |
| G8d | refusal of text and lists in diag<- | a matrix or value of text: the other side becomes text; a matrix that is a list, or a list as value: the result is a list | observed args; as.character() is Rill's helper to_strings |
| C6d | C6b, C6c in part | a matrix of a list of single values is read as numbers; one double with three extents counts as a vector | observed args |
| S21b | S21a | a data frame as b counts as the list of its columns, so one with n columns of one row works | observed args: b = data.frame(a = 3) for a 1 x 1 matrix; b.27 to 31 |
| G8e (00:11) | G8d for lists | a list put on the diagonal of a matrix that isn't a list: the result is a plain list, extents and names are lost; a matrix that is a list keeps them | observed args, 5 matrices with 14 lists |
| G8f (00:11) | G8b, G8d in part | a value with a class (factor, date) counts by its data, a data frame as value as the list of its columns; a list as value turns the touched columns of a data frame into lists | observed args: diag<- on two data frames with 90 values |
| S14e (00:11) | S14d | a without rows: "'a' is 0-diml", asked before the square; b without columns: "no right-hand side in 'b'", asked before the rows; a with three extents counts as one column | observed args; reader's remark 5 |
| G10a | G10 | an infinite nrow or ncol, also below zero: the text for "too large or NA" | observed args |

Rows written 2026-12-25 00:12 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| T1 | C2, C2a | text as a number, white space around it left out: a decimal number with or without exponent, a hexadecimal one (also with point and p), "nan", "inf", "infinity" in any case, with sign; empty text and a missing one are NA. All else, "NA" too, is NA with a warning. Refused: an exponent sign without digits | observed r4b t.0 to 64, z.0 to 64. The last digit of a number of more than 15 digits may differ from R's |
| T2 | - | an element of a list: a factor its code, a class dropped, a complex number its real part with a warning, a list of one value or an empty vector NA; NULL, several values, a function: the error | observed r4b lb.0 to 22, ld.0 to 22, ln.0 to 22, lt.0 to 22 |
| G10b | G10a | a size beyond the whole numbers gives the text for "too large or NA" and a warning, below zero too | observed r4b s.11, ln.22; derivation: -1e10 is as far out of the range as 1e10 |
| G8g | refusal in G8d | diag<- on a matrix with a class: the class stays | observed r4b s.40 to 42 |

Rows written 2026-12-25 00:13 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S16g | S16e, the limit 1e-10 | each element of the elimination has a bound for its error: 8 units of 2^-53 per term of its sum, on the sum of the moduli, and the bounds of the factors it uses, first order with products of bounds; 0 if every order stores the same double (S9c). A choice counts only if it holds for all numbers within the bounds: the largest candidate, a pivot 0 or not, the sign of a factor that meets Inf. Else refused | derivation: running error analysis of the sums S1 to S4 |
| D4d | OUT, see ANSWERS.md, after round 15, point 2 | | |

Row written 2026-12-25 00:14 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S16h | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S16i | OUT, see ANSWERS.md, after round 15, point 2 | | |

Row written 2026-12-25 00:22 UTC, AFTER the code it describes (left out without a row in round 3, found by the reader):

| # | Step | Basis |
|---|---|---|
| E21i | the guards of dgebal.f and dlaln2.f against numbers near the ends of the range (SFMIN2, SFMAX2, BIGNUM) are left out | derivation: after E21g the largest element lies within [2^-459, 2^459], so sums, products of two and the lengths of the balancing stay in the range; a power of balancing beyond 2^900, a vector without finite size, and any result that isn't finite are refused in the code. The reader's 12,000 matrices at extreme scales: no difference |

| # | Replaces | Step (00:22 UTC, before the code) | Basis |
|---|---|---|---|
| G10c | OUT, see ANSWERS.md, after round 15, point 3 | | |

| # | Replaces | Step (00:25 UTC, before the code) | Basis |
|---|---|---|---|
| D4e | OUT, see ANSWERS.md, after round 15, point 2 | | |

# Round 5 (after check/report-4.md)

"r5a X", "r5b X", "r5c X" = program X of `rcheck/r5a.json`, `r5b.json` (ask8.py), `r5c.json` (ask9.py); all shown with R's answers in the .txt beside them. Observed in R 4.5.3.

Rows written 2026-12-25 01:11 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| C8a | C8, and the limit 1e-150, which had no row | size 1: 1/x, then its square; Inf only where the square leaves the range | derivation: 1/x^2; observed r5a cs.0 to 56: 7.4583407312002080e-155 gives 1.797e308, 7.4583407312002070e-155 gives Inf |
| S20b | S20a in part | one number as a, without b: its name, or the name of its one extent, becomes the column name of the inverse; the row has none; "" and a missing name stay. With b there are no names from it; an array with three extents gives none | observed r5a s.0 to 28, sv, svn; r5b bn, bn1; other side: a 1 x 1 matrix follows S13 (r5b s, sv, sm) |
| C2c | OUT, see ANSWERS.md, after round 15, point 3 | | |
| S14f | S14e in part | solve(NULL): R's text | observed r5a xs.0 to 4 |
| G11a | OUT, see ANSWERS.md, after round 15, point 3 | | |
| D4f | D4a, D4b in part | determinant() of a matrix with a row or column of zeros: modulus -Inf (or 0), sign 1. Not where an element (not 0) is below the smallest normal number, or where the largest times 2^(n-1) leaves the range: there as before | derivation: from a zero column only l * 0 is taken away, and the multipliers are at most 1; a zero row has multipliers 0/pivot = 0 and takes away 0 * u; u grows at most by 2 per step, so nothing leaves the range; every order of the sums gives 0, and a zero row or column leaves a zero pivot in any case. LAPACK reports a zero pivot whatever comes after it. Observed r5b z.col, z.row, z.both (900 of 900); other side: z.tiny (5 of 300 with sign -1, all with numbers below 2^-1022), z.huge (NaN where the elimination overflows) |
| G8h | refusal in G8b | diag<- on a data frame, a factor on the diagonal: the text of the new value is looked up in the levels; a missing value or NaN gives NA; any other gives NA and a warning, one per column; a factor as value counts by its labels. Refused: a list or a value with another class; a missing value where a level is missing or "NA" (the printed form can't tell them apart) | observed r5b frf, fro; r5c L0 to L7, two |
| G8i | refusal in G8b | the same for columns of class Date and POSIXct: whole numbers and doubles are stored as they are, a logical NA counts as a double, TRUE and FALSE are R's error; the class and other attributes stay; a value of the same class works. Refused: text, other classes, lists | observed r5b frD, frp; r5c dat.0 to 63 |
| G8j | refusal in G8b | the same for columns of class difftime and AsIs: as columns without a class, the class stays; a list as value turns them into plain lists. A difftime as value for a difftime column is refused (units). Any other class is refused, since a program may have its own method for it | observed r5b frt, frI |

Row written 2026-12-25 01:17 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| D4g | D4a in part | determinant() with a zero pivot refuses if an element that isn't 0 is below the smallest normal number | observed r5b z.tiny: for `matrix` programs with 1e-310 and 5e-324 the sign is 1 or -1, and differs between the two values of logarithm; ours gave 1 in one of them |

Rows written 2026-12-25 01:18 UTC, before the code ("r5d X" = program df.X of `rcheck/r5d.json`):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S20c | S20 in part | a data frame without columns is a matrix with as many rows as it has row names and no column, in solve() and eigen() | observed r5d 0 to 6, 10, 11 |
| E25 | - | eigen(NULL): R's text, as for solve() (S14f) | observed r5d 7 to 9 |

Rows written 2026-12-25 01:25 UTC, before the code ("r5e", "r5f" = `rcheck/r5e.json` (ask10.py, 504 programs), `rcheck/r5f.json` (ask11.py, 3,000 matrices for solve(), 1,000 of them for determinant() and det()); W the inverse):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S7b | S7, S11 near the lower end of the range, which gave a value | tol > 0: if an element of W is above 2^1022, the error with the number 0; if twice the larger of the 1-norm and the infinity-norm of W is at most 2^1022 and no pivot is below 2^-1022, the check S7 to S11 as before; between them a refusal. For order 1 the limit is 2^1022 itself. A margin of 1/1000 on both sides counts as between (not for order 1) | dgecon.f 212 and 256-262 (the estimate is given up, with RCOND = 0, where an element of the vector is above 1/SMLNUM = 2^1022); derivation: the vectors of dlacn2 have elements of at most 2, so what they become is at most 2 max(\|W\|_1, \|W\|_inf); observed r5f: 1,572 of 1,572 values within, 295 of 295 errors with an element above, 220 errors and 182 values between; order 1: r5e one, minus |
| S7c | S4, S6 near the lower end | tol <= 0, order 2 and more: refused if a pivot that isn't 0 is below 2^-1022 | observed r5e, r5f: R's numbers differ from ours there in 35 programs (its reciprocal of such a pivot isn't exact or is Inf); order 1 the same (case 28) |
| D4h | D4g | determinant(), order 2 and more: refused if a pivot that isn't 0 is below 2^-1022; det() too, unless the result is 0 | observed r5f: 18 of 1,000 logarithms differ, all in such matrices; det() 0 in all |
| D4i | OUT, see ANSWERS.md, after round 15, point 2 | | |

Rows written 2026-12-25 01:31 UTC, in the same step as the changed code (recorded cases 20 and 28 were refused by the rows above; the tests showed it):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S7d | S7b, the limit for "as before" | the bound is taken row by row: the largest of sum_j abs(w_ij) v_j with v the alternating vector (1 to 2, in the order of the pivots) and of the column sums of abs(W); at most 2^1022 without a margin | dlacn2.f 174-303 (its vectors: 1/n, signs, one column, the alternating one); case 20 (diag(c(3e-308, 7e-308)) is solved) against r5e "diag" (4e-308: the error); S9b for the order |
| S7e | S7c, D4h | only a small pivot before the last one counts, since the last one has no multipliers; with a small last pivot a result that isn't finite is refused (order 2 and more) | case 28; observed r5f at tol = 0: 18 of 18 with only the last pivot small the same, 13 of 37 with an earlier one different |

Row written 2026-12-25 01:33 UTC, before the code ("r5g" = `rcheck/r5g.json`, ask12.py, 1,500 programs at extreme scales):

| # | Replaces | Step | Basis |
|---|---|---|---|
| C9 | C4 where the result leaves the range | chol2inv() of size 2 and more: refused if an element of the result isn't finite (size 1: C8a) | observed r5g: 670 of 670 finite results the same; of 555 others 3 have NaN, 0 or Inf in other places, by the order of the sums |

Row written 2026-12-25 01:33 UTC, before the code (C9 refused the recorded cases 44, 53 and 55; it was taken out again):

| # | Replaces | Step | Basis |
|---|---|---|---|
| C9a | C9 | chol2inv() of size 2 and more, up to order 128: an element of X = W W' is the sum of its terms; Inf if they overflow and all have the same sign (every order gives that); refused if the positive or the negative terms alone overflow and there are terms of the other sign, or if W itself isn't finite. Above order 128 any result that isn't finite is refused | derivation: sums of numbers of one sign grow only; cases 44, 53, 55 (Inf) on one side, the 3 programs of r5g on the other |

Row written 2026-12-25 01:34 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| C9b | C9a | chol2inv() of size 2 to 128 where a number may leave the range. An element of W whose sum has two or more terms that aren't 0 and whose moduli overflow: refused, unless a term is NaN (then NaN in every order). An element of X: finite if the moduli of its terms, with the rounding noise of W, stay in the range; NaN if a term is NaN, or Inf stands beside -Inf (only where an element of W is infinite: a product of finite numbers that overflows needn't when it is fused with the sum; added at 01:35 after r5g showed it); Inf if all terms have one sign, without noise that could turn it; else refused. Above order 128 any result that isn't finite is refused | derivation: the result is then the same in every order of the sums; cases 44 (Inf and NaN from one infinite element) and 55 on one side, the 3 programs of r5g on the other. Case 53 is refused at the scale 1e-300, where R prints NaN |

Correction, 2026-12-25 01:40 UTC: row S7b was first written with other line numbers of dgecon.f, from memory, without the file open. The file was opened afterwards (with dlacn2.f, dlatrs.f and drscl.f, same address as above): the step stands there as described, the numbers are now those of the file. dlacn2.f 174-181, 197-222 and 278-284 give the vectors named in S7b and S7d (elements up to 2); for order 1 it stops after the first (189-194).

## Round 6

Row written 2026-12-25 02:19 UTC, before the code. dgecon.f and dlacn2.f were open (raw.githubusercontent.com/Reference-LAPACK/lapack, SRC). S7b's "if an element of W is above 2^1022, the error" and S7d's "without a margin" are taken out: the reader's programs refute both.

| # | Replaces | Step | Basis |
|---|---|---|---|
| S7f | S7b (order 2 and more), S7d | L = 2^1022, W the inverse with its columns in the order of the pivots, tol > 0. **Error with the number 0**: only if W u or W a has an element above L, where u = (1/n, ..., 1/n) and a = (1, -(1 + 1/(n-1)), ..., +-2); both are always formed. **Goes on**: only if every element of abs(W) abs(a) and every column sum of abs(W) is below L and no pivot is below 2^-1022. Both with a distance of L/1000 and of twice the noise (S7g) from L. Else refused. Order 1 as in S7b | dlacn2.f 174-181 (u), 278-284 (a, reached on every way through the routine for n > 1, from 224-226, 238-251 and 271-276), 183-222 and 262-268 (the other vectors: signs, one column); dgecon.f 212, 256-262 (gives up where an element is above 1/SMLNUM); derivation: abs(W x) <= abs(W) abs(a) for u and for a column, since the elements of abs(a) are at least 1; case 20 solved: 3.33e307 < 4.49e307 (the factor 2 falls on the smaller element) |
| S7g | - | the noise: W changes by W dA W in the first order, abs(dA) <= 4(n+2) 2^-53 abs(L) abs(U), and n 2^-1074 more where a product of the elimination may fall below the normal numbers. So abs(W) abs(dA) abs(W) abs(a), and the same by columns. With an ill-conditioned matrix it is larger than L/1000 | derivation as in S10g and S10t; IEEE: a product below 2^-1022 has an absolute error of at most 2^-1075 |

Row written 2026-12-25 02:21 UTC, before the code (test_lower_end.py, against LAPACK, showed that S7f alone isn't enough: 21 matrices of order 6 and 9 went on here and had the number 0 there):

| # | Adds to | Step | Basis |
|---|---|---|---|
| S7h | S7f | the estimate is a sum of moduli, and it is Inf, its number 0, where the sum passes 2^1024 = 4 L, though each element is below L (order 5 and more). So the error is certain too if the moduli of W u or of W a add up to more than 4 L; it goes on only if the elements of abs(W) abs(a) add up to less than 4 L; the same distances, the noise taken n times. The columns of W need nothing: their sums are below L by S7f | dlacn2.f 195, 233, 291 (sums of moduli); dgecon.f 270 (1 / estimate / norm); derivation: a running sum of numbers >= 0 only grows, so every order overflows, but for rounding |

Rows written 2026-12-25 02:24 UTC, before the code (test_lower_end.py: 4 of 81,861 matrices of order 9 with elements 0, 1, -1 were still opposite. LAPACK had taken two rows in the other order, since rounding decided between two candidates for the pivot):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S9e | S9b, S7f, S7h where they use the alternating vector | that vector stands in the order of the pivots, so it may be used only where the order is certain. First the question is decided without it: its elements are taken as anything from -2 to 2 (S7f, S7h: weights 2, only u for the certain error; S10: the last term of the estimate lies between 0 and 2/(3n) times twice the sum of all moduli, and S10p, S10q use u alone). If the full rule says something this one leaves open, it counts only if S9f shows the order; else refused | derivation; dlacn2.f 278-284 (elements 1 to 2 in modulus), dgecon.f 214-250 (IPIV isn't used) |
| S9f | - | the order is certain if at each column but the last one the bounds of S16g separate the largest candidate from the others, or all are stored exactly (then the first of equal ones). An absolute error of 2^-1074 per operation is added. Above order 128 it is never taken as certain | S16g; S1; IEEE |
| D4k | OUT, see ANSWERS.md, after round 15, point 2 | | |

Row written 2026-12-25 02:32 UTC, before the code ("r6a t" = rcheck/r6a.json, ids t0 to t325, ask13.py):

| # | Replaces | Step | Basis |
|---|---|---|---|
| G8k | G8i, "Refused: text" | text put on a Date column, or on a POSIXct column whose time zone is "UTC" or "GMT": a date in four digits for the year and one or two for month and day, with "-" or "/" twice, is that day (at 0 o'clock); NA is NA; a month or a day the calendar doesn't have, and text without any digit (not empty) are R's error. All other text (times, years of other length, spaces, more behind the date) and other time zones are refused | page as.Date, Usage (tryFormats) and Arguments ("on the first non-NA element, and give an error if none works"); page as.POSIXlt, Usage; observed r6a t: 2024-01-05, 2024/1/5, 2024-1-5, 1900-03-01 on one side, 2023-02-29, 2024-02-30, 2024-13-01, 2024-00-10, 2024-01-00, 2024-01-32, abc on the other (the rule for days and months widened at 02:35, after these answers and before the code) |

Row written 2026-12-25 02:35 UTC, before the code ("r6a p" = rcheck/r6a.json, ids p2500 on; the first 383 answers):

| # | Replaces | Step | Basis |
|---|---|---|---|
| D4j | D4h in part | determinant() and det() with a pivot below 2^-1022 before the last one: answered if each such pivot has only zeros below it and no rows were exchanged up to and at its column (diagonal and upper triangular matrices). Else refused as before | derivation: nothing is divided, so U is A there; observed r6a p: 151 of 151 the same without an exchange; on the other side 33 of 40 with an exchange at that column differ (R: -Inf), and 8 of 13 with something below it. All 1,163 answers later: 437 of 437 the same |

Row written 2026-12-25 02:36 UTC, before the code:

| # | Replaces | Step | Basis |
|---|---|---|---|
| S7i | S7e, "with a small last pivot" | order 2 and more, all numbers of 'a' and 'b' finite: a result that isn't finite is refused, whatever the pivots are | observed r6a p at tol = 0: 2 programs without a small pivot where ours had Inf and 0 and R NaN and numbers near 1e290: once a number overflows, the order of the sums decides |

Rows written 2026-12-25 02:38 UTC, before the code (the recorded cases 20 and 22 were refused by S7f and S7i):

| # | Replaces | Step | Basis |
|---|---|---|---|
| S7j | S7f, the distance L/1000, for one kind of matrix | order 2, one nonzero element per row and column, both powers of two: the elements of abs(W) abs(a) are compared with L itself; at most L goes on, above L is the error | dlacn2.f with n = 2: the vectors hold 1/2, 1, -1, 2 and 0 only, so every quotient and every scaling is by a power of two and exact; dgecon.f 256-262 gives up only above the limit; case 20 (diag(2^-1021, 2), exactly on L: solved) against r5e "diag" and r6a z7 (above: the error); afterwards observed on both sides in rcheck/limit.R, 9 of 9 the same |
| S7k | S7i | order 2 and more, up to 128: a result with Inf or NaN is given if every order of evaluation gives it. In the back substitution x_i = (y_i - sum u_ij x_j) / u_ii: y finite; no infinite x_j meets a u_ij that is 0; the finite terms of the sum can't overflow together, unless all have one sign and no infinite term stands beside them; a quotient that overflows does so by a factor of 1.000001. Else refused; also with a pivot below 2^-1022 (S7e) and above order 128 | derivation: IEEE rules for Inf and NaN don't hang on the order as long as no finite partial sum overflows; case 22 (NaN -Inf Inf) on one side, the 2 programs of S7i on the other |

Row written 2026-12-25 02:39 UTC, before the code (case 22 was still refused by S7k):

| # | Adds to | Step | Basis |
|---|---|---|---|
| S7l | S7k | a product of finite numbers that overflows may stand beside an infinite x_k if it belongs to a later column than every infinite one and all such products have one sign: it is subtracted first, gives Inf, and Inf - Inf is NaN after it, fused or not | BLAS dtrsm.f, "Left, Upper, No transpose" (the columns from the last to the first; github.com/Reference-LAPACK/lapack, BLAS/SRC); case 22, third column of the inverse (NaN), printed the same by the machine behind rcheck, which has another library |

# Round 11 (R asked as a black box; programs and answers in `asked/`)

"q1.nan" = program q1.nan in `asked/q1.json`, its answer in `asked/q1.ans.json`, both to read in `asked/q1.txt`. "detnoise", "rcond" = `asked/detnoise.json` and so on (many matrices, 17 digits). `asked/bulk-SEED.ans.json` holds R's answers to compare.py. All rows: observed in R 4.5.3, 2026-12-25. Most rows were found by asking first and coding after; X4 (order 2), S16l, Z3 (the rounded diagonal), D7b and X6 were corrected after a first try had differed, as the programs named there show.

| # | Replaces | Step | Basis |
|---|---|---|---|
| S2b | OUT, see ANSWERS.md, after round 15, point 1 | | |
| S7m | S7a, the refusal of other kinds | tol: the first value as a number; text is read, NA and a warning if it is none; a complex number loses its imaginary part with a warning; a factor counts by its code; lists, functions, environments, NULL, nothing: no check | q1.tol ("0.9" and factor(1): error; list(.9), sum, "a": solved), q8.c2icplx (warnings) |
| S16j | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S16k | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S16l | OUT, see ANSWERS.md, after round 15, point 2 | | |
| S16m | OUT, see ANSWERS.md, after round 15, point 1 | | |
| S20d | S20 | a data frame as 'a' may have complex columns and columns of class AsIs; every other class: the error | q3.dfeig |
| S22 | the refusal in S10, S10r | where the bound leaves the decision open, our own estimate decides | default tol, 400 matrices of each of 15 kinds (rcheck/tol-*.json) all the same; q1.mark, q7.mark2; on the other side "near" (22 solved) and rcond |
| S22a | OUT, see ANSWERS.md, after round 15, point 1 | | |
| S23 | OUT, see ANSWERS.md, after round 15, point 1 | | |
| C10 | S18 for chol2inv() | complex numbers lose the imaginary part, one warning | q8.c2icplx, q1.cplx |
| C11 | OUT, see ANSWERS.md, after round 15, point 2 | | |
| C12 | OUT, see ANSWERS.md, after round 15, point 2 | | |
| D4l | OUT, see ANSWERS.md, after round 15, point 1 | | |
| D7b | OUT, see ANSWERS.md, after round 15, point 3 | | |
| D8 | OUT, see ANSWERS.md, after round 15, point 2 | | |
| E4a | the refusal near the tolerance | the comparison is made as it is | q9.nearsym (100 units: symmetric, 101: not) |
| E21j | E21e, E21f | the lengths are rounded once; the vector is scaled to length 1 and then the plain sums of two squares are compared; norms that are equal but for rounding are compared as they are | rcheck/eig1 to eig3: 1,169 of 1,169 ties the same, 12,374 of 12,375 matrices to every bit of the values; q9.spiral |
| E22a | the refusal of other columns | a data frame with text, factors or classes: the error for values that aren't finite; first the extents | q3.dfeig |
| X1 | S18 | solve() with a complex 'a' or 'b': a complex result | q1.cplx, q2.rcomplex |
| X2 | - | LU with the largest abs(Re) + abs(Im) of the column as pivot | zgetrf2.f 185-225 (the first element that IZAMAX finds); q1.cplx (U[2,2] = 0), q2.rcomplex |
| X3 | - | the estimate with e / abs(e) in place of signs, moduli as sizes; our own number decides | zlacn2.f, zgecon.f; q1.cplx (7.07107e-19), q2.rcomplex (0.047619) |
| X4 | OUT, see ANSWERS.md, after round 15, point 2 | | |
| X5 | - | above order 128 the real matrix [Re, -Im; Im, Re] | derivation: it does to (Re x, Im x) what a does to x; q9.bigcomplex (10 digits) |
| X6 | S13 for complex results | a matrix has names only if both column names of 'a' and names for the columns are there, a vector as in S14c; one number has none | q6.cnames, q7.cbreal |
| X7 | - | the parts of a complex 'a' or 'b' near the end of the range: a quotient can pass it on the way though the solution doesn't. If a solution has a number that isn't finite and 'b' has none, 2^-100 b is solved for, and what is finite then, times 2^100, takes its place; an 'a' beyond 2^1000 is scaled by 2^-100 with 'b', if that loses no bit; the parts of 'b' that would lose some are solved for unscaled, and that solution, 2^100 times too large, is scaled down and added; if 'a' loses some: refused | derivation: A x = b is linear in b. `solve(matrix(1+1i), 1e308+1e308i)` is 1e308. Parts of 'b' that 2^-100 would round away are solved for unscaled and added: `solve(diag(c(1+0i, 1+1i)), c(1e-300, 1e308+1e308i))` begins with 1e-300 |
| Q1 | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - |
| Q2 | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - |
| Q3 | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - |
| Q4 | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - |
| Z1 | S18 for eigen() | complex 1 x 1 and 2 x 2; the values are doubles if the matrix counts as Hermitian | q1.ceig |
| Z2 | - | Hermitian: mean relative difference to the conjugate transpose below 100 eps | page isSymmetric; q2.csym (1e-14 yes, 1e-12 no) |
| Z3 | - | Hermitian vectors: the element below the diagonal is made real, then the rotation of dlaev2; the second diagonal element keeps the rounding of that step, which decides the sign at trace 0 | zheev.f, zhetd2.f 283-330, zlarfg.f 150-205, zungtr.f, zung2r.f, zsteqr.f 328-332, dlaev2.f 152-235; q2.herm (18), q4.herm0 (36) |
| Z3a | Z3 | the length of the complex element is w sqrt((x/w)^2 + (y/w)^2), w the larger part: its last bit decides the signs at trace 0 | dlapy3.f 95-113; herm0 (396 matrices, all the same: try_herm0.py); found by compare.py, c6.386 |
| Z4 | - | else: values from exact fractions, larger modulus first; each vector of length 1 with its larger element real and positive; a triangle keeps LAPACK's order, equal values are parted by eps | page eigen; zgeev.f 490-508, zgebal.f, ztrevc3.f 410-429; q2.cgen |
| Z5 | - | two different values of equal modulus, or a double value, off a triangle: refused | q4.modtie: the order hangs on the last digit |

# Round 12 (2026-12-25; rows written before the code, the hour is UTC)

Observed in R 4.5.3 through `rcheck`; programs and answers in `asked/`. "top12-1" = `asked/top12-1.json`, made and judged by `try_top.py`; "ctie", "tri" = `asked/ctie12.*`, `asked/tri12.*` by `try_complex.py`. "check/..." are the second reader's kept answers of R.

| # | Replaces | Step | Basis | Time |
|---|---|---|---|---|
| S16n | OUT, see ANSWERS.md, after round 15, point 2 | | |
| D4m | OUT, see ANSWERS.md, after round 15, point 2 | | |
| X4a | OUT, see ANSWERS.md, after round 15, point 2 | | |
| X4b | OUT, see ANSWERS.md, after round 15, point 2 | | |
| X4c | OUT, see ANSWERS.md, after round 15, point 2 | | |
| Q3a | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - | - |
| Q5 | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - | - |
| S6f | S6d | exactly singular: the message with the number is used only if our number is below 'tol'; else our own words | TASK 1 (the error); a text that says "a number below tol" must be true | 04:51 |
| Z4a | Z4 (length) | the matrix is scaled by a power of two so that no square overflows; a triangle's second vector is taken as (-b, g) instead of (-b/g, 1), g = the difference of the values or the least number of LAPACK, and brought to length 1 | derivation: the same direction, and the factor is taken out by the turn anyway; ztrevc3.f 377-378, 410-429 (least number: max(eps cabs1(t_kk), safe minimum * n / eps)); zgeev.f 325-350 (that number holds after its scaling of the matrix to sqrt(safe minimum)/eps or its inverse). R: check/tri11, `matrix(c(0i,1,0,0),2)`: (-2.004168e-292, 1) | 04:51 |
| Z4b | Z4 where both elements are equally long | the vectors are refused; the values are given with only.values = TRUE. Equally long: the two lengths differ by no more than 2 k e / g + 8 eps | zgeev.f 490-508 takes the largest of the rounded squares, so the last digit decides; check/ctie11: 434 of 1,500 matrices the other choice. TASK "Not known" 1 | 04:51 |
| Z4c | OUT, see ANSWERS.md, after round 15, point 4 | | |
| Z5a | Z5, the limit 1e-14 | equal modulus: the two moduli differ by no more than 2 k e | derivation: e = 16 eps F, F the Frobenius norm: the size of the backward error (LAPACK Users' Guide, "Error Bounds for the Nonsymmetric Eigenproblem": p(n) eps |A|, p a modest number; 16 is our choice). In the Schur form [l1, s; 0, l2] the condition of both values is k = sqrt(1 + (s/g)^2), g = |l1 - l2|, s^2 = F^2 - |l1|^2 - |l2|^2, and a vector turns by at most k e / g (first order) | 04:51 |
| Z3b | Z3 for very large and very small numbers | the matrix is multiplied by a power of two before and the values divided by it after; refused if then the sum or the difference of the diagonal is below 16 eps of the size, and if the length of an element is beyond the largest number | derivation: vectors don't change with a factor; q12.extreme (1e200 and 1e308 have the same vectors). zhetd2's rounding of both decides the signs (Z3, Z3c; herm12 and ends12: one each at 1e-130 and 1e307), and LAPACK's factor there isn't a power of two; zgeev.f 334-340: an element whose length overflows isn't computed | 04:54 |
| Z3c | Z3 (which used the rounding only for the sum) | the rotation takes the rounded second diagonal element for the difference as well as for the sum; the values stay the exact ones, rounded once | zhetd2.f 283-330 stores that element before zsteqr reads it; dlaev2.f 152-235 forms both from it. Before: herm12, 125 of 1,500 with the other sign, all with equal or nearly equal diagonal; other side: 218 of 218 with any diagonal the same | 04:55 |
| S16o | OUT, see ANSWERS.md, after round 15, point 2 | | |
| X4d | OUT, see ANSWERS.md, after round 15, point 2 | | |

# Round 13 (2026-12-25; rows written before the code, the hour is UTC)

"sym13", "symreal13", "half13", "halfb13" = `asked/NAME.json` and `.ans.json`, made and judged by `try_round13.py`.

| # | Replaces | Step | Basis | Time |
|---|---|---|---|---|
| Z2a | Z2; the factor 2^-600 before it, which had no basis | the test for a Hermitian matrix is made on the scale of the matrix itself: d = mean modulus of the differences, m = mean modulus of the elements, both over the elements that differ from the conjugate transpose; Hermitian if d / m < 100 eps where m > 100 eps, else if d < 100 eps. To keep sums in range all moduli are multiplied by one power of two, 2^-k, that brings the largest differing element near 1, and the number m and d are compared with is multiplied by the same 2^-k | page all.equal, Details: "the scale is computed as the mean absolute value of target. If this scale is finite and exceeds tolerance, differences are expressed relative to it", otherwise absolute, only for elements that differ; Mod for complex numbers. Derivation: m > t is the same as 2^-k m > 2^-k t, and d / m doesn't change; so the factor changes no answer. Both sides: sym13 (2,400 matrices, 1e-300 to 1e308; at 1e121 to 1e167 the old factor called 85 of 96 unsymmetric ones Hermitian, check/band12) | 05:45 |
| X4e | OUT, see ANSWERS.md, after round 15, point 2 | | |
| Z5b | the page named in Z5a | the bound "norm of E at most p(n) eps norm of A" stands on node93 ("Further Details: Error Bounds for the Nonsymmetric Eigenproblem", Overview), not on node91 | LAPACK Users' Guide node93, opened in this round | 05:45 |
| Z2b | OUT, see ANSWERS.md, after round 17, point 1 | | |
| Z3d | Z3b, the phase | the phase of the element below the diagonal is formed from the element before the scaling, brought near 1 by its own power of two; only its length is taken into the units of the matrix | derivation: the phase doesn't depend on a factor, but after the common scaling an element 1e-308 times the largest one has few digits or none left. sym13: 35 matrices with a diagonal of 1e300 and more and 1e-12 to 1e-16 beside it had a wrong phase, also in the version of round 12 | 05:46 |
| C1a | OUT, see ANSWERS.md, after round 15, point 3 | | |
| G10d | OUT, see ANSWERS.md, after round 15, point 3 | | |
| G10e | OUT, see ANSWERS.md, after round 15, point 3 | | |

## Round 14 (2026-12-25), written before the code
Opened: help pages isSymmetric and all.equal; LAPACK SRC/zsteqr.f 225-420, ztrevc3.f 365-480, zlatrs.f 560-690, dladiv.f 90-260, zgeev.f 325-350.

| # | Replaces | Step | Basis | Time (UTC) |
|---|---|---|---|---|
| Z2c | Z2a, which left the second test out | besides the whole matrix, each of its rows (size 1 and 2: every row is among "the first and last few") is compared with the same row of the conjugate transpose, in the same way as Z2a but with 800 eps in place of 100; one row further off and the matrix isn't Hermitian | page isSymmetric, argument tol1 = 8 * tol: "'pre-tests' the first and last few rows for fast detection of 'obviously' asymmetric cases with this tolerance". Observed: check/row13 (1,500), edge13 (800 eps still Hermitian, 800.5 not). To be tried: rows14, rowside14 (which of the two elements gives the scale; tiny rows) | 06:34 |
| Z2d | Z2a, "< 100 eps" | a difference of exactly the tolerance still counts as equal: Hermitian if d / m <= t where m > t, else if d <= t; t = 100 eps for the matrix, 800 eps for a row | page all.equal, tolerance: "differences smaller than tolerance are not reported" leaves the edge open; observed tie13: at 100 eps Hermitian (36 of 36), 2^-40 above not. To be tried: edge14, also absolute | 06:34 |
| Z4d | OUT, see ANSWERS.md, after round 15, point 4 | | |
| Z3e | Z3, which left out a step of zsteqr.f | the element e off the diagonal also counts as 0 if e^2 <= eps^2 |a| |d| + 2^-1022 (eps = 2^-53) on the scale LAPACK works on: with top the largest modulus and s the larger row sum, the matrix is first brought to top = 2^-485 or 2^485 if it is outside, then to s = 2^-405 if s is below. Then the vectors aren't turned | zsteqr.f 300-420, the two tests of TST = ABS(E)**2; 211-222 (SSFMIN); 260-285 (scaling); zheev.f 234-258 (RMIN, RMAX), this file opened a minute after the row. Observed: check/zero13: up to 1.4e-154 = 2^-511 other signs, from 1.5e-154 on ours. To be tried: drop14 | 06:34 |
| Z3f | Z3 where e counts as 0 | the order of the two vectors goes by the first diagonal element and the second one as it stands after the turn (with its rounding), not by the elements given | zhetd2.f 283-330 stores the turned element, zsteqr.f sorts what is stored. Observed equal14: before, 122 of 1,500 matrices with nearly equal diagonal in the other order; other side: 1,378 the same | 06:36 |
| Z3g | Z3 for a real part of -0 | if the largest modulus is outside 2^-485 to 2^485, the element below the diagonal is multiplied by a real factor as a complex one: the real part becomes x f - y 0. So -0 becomes +0 if the imaginary part is negative, and the sign of e with it | zheev.f 238-250, zlascl.f (A(I,J)*MUL); derivation: -0 - (-0) = +0, -0 - (+0) = -0. Observed negzero14: 45 of 45 beyond the range with -0 and a negative imaginary part the other sign; other side: positive imaginary part, +0, or inside the range: 335 the same | 06:36 |
| Z2e | OUT, see ANSWERS.md, after round 17, point 2 | | |

Results of the sets named above (`try_round14.py`): rows14 3,000, rowside14 320, edge14 166, equal14 1,500 and negzero14 380: all the same. names14 (row and column names): 293 the same, 7 refused. The open question of Z2c, which element of a pair gives the scale, doesn't matter for size 2: each pair stands in both rows, once in each order.

# Round 15 (2026-12-25, after check/report-14.md; rows written before the code, the hour is UTC)
Opened: LAPACK SRC/dlaev2.f 120-235, zsteqr.f 205-300 and 425-560, zheev.f 225-260, zlatrs.f and BLAS/SRC/ztrsv.f (searched for the lines on ZTRSV, GROW and the division). Downloaded, not read: zhetd2.f, dladiv.f, ztrevc3.f.

| # | Replaces | Step | Basis | Time (UTC) |
|---|---|---|---|---|
| Z3h | Z3, Z3c, which didn't say how values and vectors are matched | the first vector of the rotation belongs to the larger value if the rounded trace (the first diagonal element plus the second one as it stands after the turn) is 0 or more, else to the smaller value. The exact values only supply the numbers; they no longer choose the order | dlaev2.f 152-205: SM = A + C; for SM < 0 RT1 = (SM - RT) / 2, the smaller value, else (SM + RT) / 2 or RT / 2, the larger; the vector is that of RT1, and its sign rule reads the same SM. Observed: check/trace14, trace14b (101 of 2,500 wrong before; R's vectors fit its values in all), other side: 2,399 the same. To be tried: trace15 | 07:12 |
| Z3i | Z3b, the refusal at sizes where LAPACK doesn't change the scale | a Hermitian matrix with a sum or difference near 0 on the diagonal is refused only where LAPACK multiplies by a factor that is no power of two: largest modulus outside 2^-485 to 2^485, or larger row sum below 2^-405 | zheev.f 234-250 (RMIN = 2^-485, RMAX = 2^485), zsteqr.f 215-218, 260-285 (SSFMIN = 2^-405; SSFMAX, about 2^510, is never reached after zheev). Derivation: between these limits nothing is multiplied, and our power of two changes no rounding. To be tried: ends15, on both sides of each limit | 07:12 |
| Z4d | OUT, see ANSWERS.md, after round 15, point 4 | | |

Results of round 15 (`try_round15.py`). Z3h: trace15 3,991 of 3,991, mean15 3,996 of 3,996, close15 3,999 of 4,000 the same; the one other is an angle that the last digit decides (DIFFERENCES.md). check/trace14 and trace14b: all the same now. Z3i: ends15 4,000: the 2,194 inside the limits have an answer, all the same; the 1,806 outside are refused. The code takes 2^-404 for 2^-405, on the refusing side, so that the rounding of the sum doesn't matter.
The same question elsewhere: for a real symmetric matrix one exact trace gives the order of the values and of the vectors, and the values and vectors of unsymmetric and complex matrices are exchanged together. real15 (4,000): all the same; nothing changed there.
Results of round 14 that its list left out: axis14 3,000 calls, then 633 refused, now 630; drop14 2,837 calls (not 3,000), then 526 refused, now 419. The difference is Z3i. No wrong value then or now.

# Round 16 (2026-12-25, from ANSWERS.md "after round 15"; rows written 08:10 UTC, before the code)
Opened: the help pages solve, chol2inv, det, diag, eigen (base). No LAPACK file was opened anew and R wasn't asked about any of these places. "Brief N" = point N of that text. The rows marked OUT above are replaced by these.

| # | Replaces | Step | Basis |
|---|---|---|---|
| S2c | S2a, S2b, S16m | every element of L and U is one sum rounded once, with no exception for small orders; above order 128 the engine's factor_lu makes the factors | S2, derivation in DESIGN; decided by the project: one rounding at every order; TASK "Accuracy and size" (a large solve doesn't run element by element) |
| S9g | S9c to S9f, S10 to S10u, S16g, S22 in part | one number decides: our estimate r of S9, S9a, S9b, formed in doubles, or in decimals of 60 digits (up to order 128) where a double would leave the range; the error if r < tol, else the result. The bounds for LAPACK's rounding, the followed runs and the class for running errors are taken out. The shortcut S10v stays | brief, answer to question 4; page solve: tol is a tolerance for "the (estimated 1-norm) reciprocal condition number"; dlacn2.f as in S9 |
| S7n | S9e, S9f in S7f, S7h | near 2^1022 the alternating vector is applied in the order of our own pivots; nothing is asked about another order | S9b, S7f, S7h; brief, question 4 |
| S22b | S22a, S23 | the number in the text of the error is r; its digits may differ from R's | decided by the project: the digits are our own estimate: case 9 has 2.51268e-17, R prints 2.34967e-17 |
| S6g | S6b, S6c | our elimination finds a pivot 0. A exactly singular (S6d): the text with U[k,k], k the first such pivot, at every tol. A regular: every zero pivot is replaced by 2^-70 abs(A), r is formed from these factors; r < tol is the error on the condition number; else, and at tol <= 0, a refusal | decided by the project: the text with U[k,k] belongs to an exactly singular matrix, `solve(matrix(c(1, 2, 2, 4), 2))`; `solve(matrix(c(5, 3, 1, 0.6000000000000001), 2))` gives the condition number, where R may name U[2,2]; S6b, S6c, S6d, S6e. Derivation: rounding made the zero, so the true pivot is of the size of the rounding, and 2^-70 abs(A) is below that |
| S6h | X2, X5, the zero pivot; no test for singular complex matrices | complex 'a': S6d is asked of the real matrix [Re, -Im; Im, Re]; then S6g, S6e and S6f hold as for real numbers, with ZGESV in the text. Above order 128, where the factors are those of the real matrix, there is no k to name: our own words | the same cause elsewhere (TASK 1; decided by the project as in S6g, `solve(matrix(c(1i, 2, 2, -4i), 2))`). Derivation: with J = [I, iI; 0, I], J [B, -C; C, B] J^-1 = [B + iC, 0; C, B - iC], so its determinant is abs(det(B + iC))^2, 0 exactly if A is singular |
| S6i | S6d, 'All 0 counts as singular' and the primes next to 2^24 | 0 modulo all five primes is settled by the elimination in whole numbers (Bareiss) up to order 128 while order^4 times the bits of the entries, scaled to whole numbers, is at most 2 10^8 (order 40 with 53 bits), so the answer is exact there; else by ten more primes, made in the same way from sqrt(13) to sqrt(47), since that elimination takes minutes for a singular matrix of order 100 whose entries spread over many powers of two. **Proven**: a remainder for any prime shows that the determinant isn't 0; the elimination in whole numbers shows that it is 0. **Only overwhelmingly likely, not proven**: 0 after fifteen primes; a determinant that isn't 0 would have to be divisible by all fifteen, a number of about 350 bits. The primes are the first from 2^23 (1 + the fraction of sqrt(2), sqrt(3), sqrt(5), sqrt(7), sqrt(11)) on, so that numbers like 1 - k/2^24 don't meet them; five at every order. The complex matrix `diag(d) + 0i` of order 65 for d of `c(c(11863289,14529499,10368899,13805593,11044661)/2^24, rep(1,60))`, a real one of order 130, was called singular after five primes | derivation: definition of the determinant. `det(diag(1 - (1:100)/2^24))` was 0: 2^24 - k is each of the former primes for one k |
| D4n | D4, D4a, D4b, D4f, D4l; D4g for singular matrices | determinant exactly 0 (S6d): det() 0; determinant() modulus -Inf (0 without logarithm), sign 1; whatever our pivots are and however small the elements | decided by the project: the determinant of an exactly singular matrix is 0: `determinant(matrix(1:16, 4))` has modulus -Inf and sign 1, R may show what rounding left; TASK 3; cases 63, 64, 66, 70. Above order 128 the shortcut S10v, with tol 0, may show first that A is regular |
| D4o | D4b, D4l | not exactly 0: the product of our pivots, and the sum of their logarithms; a pivot that is 0 by rounding gives 0, -Inf and the sign 1 | decided by the project: what our pivots give, also where rounding makes the determinant small; D1; case 62. D4g, D4h, D4j stay for regular matrices |
| D4p | D4m | logarithm = FALSE and the product too small for a double: modulus 0 and the true sign, as with logarithm = TRUE | decided by the project: `determinant(diag(c(-1e-200, 1e-200)), FALSE)` has modulus 0 and sign -1; page det: sign is that of the determinant |
| S16p | S16, S16b to S16f, S16h to S16l, S16n, S16o, X4 to X4e | after all checks of the arguments, before any elimination, at every order from 1 on, real and complex alike. 'a' holds NA: every element of the solution is NA. No NA but NaN: every element is NaN. Neither, but Inf: refused | decided by the project: an unknown number in 'a' makes the whole solution unknown: `solve(matrix(c(NA, 1, 2, 3), 2))` is NA in all four places, R prints -1 and 1 in the second row; page solve, Details ("platform-dependent"); derivation: each element of A^-1 depends on every element of A, so with one of them unknown none is known |
| S16q | S16a at its edges | a column of 'b' with NA is NA throughout, else with NaN NaN throughout, else with Inf refused; the other columns are solved as usual, so a singular 'a' stays the error. What 'a' says comes first (S16p) | decided by the project: a column of 'b' with NA is NA throughout, `solve(diag(2), c(NA, 1))` is NA NA; R's second number wasn't compared; S16a |
| S16r | X4 | a complex number with NA in one part is NA; with NaN in one part it is NaN, also beside Inf in the other | decided by the project: `solve(diag(2) + 0i, c(complex(real = NA, imaginary = 1), 1))` counts as a 'b' with NA |
| D6c | D4c to D4e, D4i, D4k, D6 to D6b, D8 | det(), determinant(): NA if x holds one, else NaN if it holds one, sign 1; else Inf: refused. No size is excepted | decided by the project: `det(matrix(c(NA, 1, 2, 3), 2))` is NA, with NaN in its place NaN, and with Inf refused |
| C11a | C11, C12 | chol2inv(), size 2 and more: among the elements that are read (row <= column <= size) NA gives NA throughout, else NaN gives NaN throughout, else Inf is refused. A zero on the diagonal is looked for first (C3). Size 1 stays with C8 | decided by the project: `chol2inv(matrix(c(1, 0, 0, NA), 2))` is NA in all four places; cases 45, 46 (below the diagonal nothing counts); derivation for the zero: no value of the unknown element gives an inverse then |
| O1 | C2c, G11a, D7b, C1a, G10c, G10d, G10e, the halves on order in S14e, S14f and S21a | the arguments in the order in which the page lists them; each evaluated once and turned into its number once; all checks of one argument together, then those that need two. The orders that cases print stay: C1 (32, 35, 36, 37, 48, 49, 56); 65, 104, 110, 117; 100 | decided by the project: the order of the page where R's isn't known; usage lines of the five pages; for the evaluation itself O3 |
| O2 | G10b, G10e | a size (size, nrow, ncol, diag(n)): the first value cut to a whole number; no number, NA, NaN, or outside the whole numbers: the error. At most one warning: "NAs introduced by coercion" for text that is no number, the one on the imaginary part for a complex number; none for a number that is only too large | decided by the project: a size is one whole number and warns once: `diag(nrow = 2+1i)` gives one warning; R's number wasn't compared |
| O3 | O1, evaluation | diag() evaluates x, then nrow, then ncol, whatever the order of the call; names only for a matrix. `diag<-`(): x, and value only if x is a matrix. solve(): a, b, tol; chol2inv(): x, size; determinant(): x, logarithm; eigen(): x, symmetric, only.values. test/rill-part-linear.test.ts has them, and two random arguments after set.seed(1) | observed at the join, 2026-12-25: 13 calls whose arguments write their names, 183 of diag() and 50 of the replacement with every kind of x. Row written 23:21 UTC, after the code |
| O4 | O1, arguments the caller left out | `solve(a, b)`, `eigen(x, symmetric)`, `diag(x, nrow, ncol)` in a function whose own argument was left out and has no default, or one that is itself such an argument (`function(b = z, z)`, `function(b = b)`): as if it weren't given; also through several functions and `...`, and `..2` where `...` holds one. `..1` in a function without `...` stops. For `diag()` it still counts as written: with a matrix the error, and `diag(4, nrow)` is the 1 x 1 matrix of 4. `tol`, `size`, `logarithm`, `only.values`, `names` aren't excused: the error about the missing argument. LINPACK stops solve() and chol2inv() before b and size are read, unless it was left out | observed, R 4.5.3, 12-26: 316 calls with one argument left out, 256 with defaults, `...`, assignments and inner functions between; 560 with defaults that are arguments left out and places beyond `...`; test/rill-part-arguments.test.ts |
| T2a | T2, T1 in the number of warnings | text and complex numbers in one argument give each warning once, also in a list | O1: turned into its number once |
| S14g | S14e, S14f, S21a in the order | solve(): 'a' (kind; square; not empty), LINPACK (O4), 'b' (kind, columns, its numbers), tol; then the rows of 'b' against 'a'. A 0 x 2 matrix is "must be square" | O1; page solve, usage |
| C1b | C2c, C1a | chol2inv(): x (kind, its numbers), LINPACK (O4), size; then size against x, first the columns, then the rows | O1; page chol2inv, usage; C1 with cases 35, 36, 56 |
| D7c | D7b | determinant(): x (class, extents, kind, square, its numbers), then logarithm | O1; page det, usage; case 65 |
| G12 | G11a, G10c, G10d | diag(): x with its numbers, nrow, ncol; then whether x has a value to put. Without ncol it is nrow, which isn't read again: one warning | O1; page diag, usage and Value ("if ncol is not given the matrix is square") |
| G8l | G8, order | diag<-: x (two extents, kind), value (kind), then the length of value against x | O1; page diag, usage |
| E1a | E1, the last two | eigen(): x with all its checks, then symmetric, then only.values | O1; page eigen, usage; cases 100, 110, 117 for x first; no case prints an order of the other two |
| Z4e | Z4c, Z4d | two elements of the same length within the bound of Z4b in a vector of a complex matrix: refused, in a triangle too | decided by the project: refused, `eigen(matrix(c(1+1i, 2, 2, 1+1i), 2))`; Z4b |
| D7d | D7a at size 0 | determinant() of a 0 x 0 matrix: logarithm has to be one value that is a truth, with the texts of E3a, else the error; the attribute "logarithm" is the value as it was given ("F", 0, 2.5, a factor). Written 08:18, before its code | observed asked/size0r16 (18 values); found by compare_new.py 17 and 19 (c(FALSE, TRUE): the error). Other side: D7a for larger sizes, where the first value counts |

## Round 17 (rows written 08:41 UTC, before their code)
Opened: help pages isSymmetric, all.equal, eigen, diag (stat.ethz.ch, base).

| # | In place of | Step | Basis |
|---|---|---|---|
| E4b | OUT, see ANSWERS.md, after round 17, point 2 | | |
| Z2f | OUT, see ANSWERS.md, after round 17, point 1 | | |
| Z2g | OUT, see ANSWERS.md, after round 17, point 1 | | |
| Q6 | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - |
| G13 | - (written later than its code, finding 3) | diag(): 'x' with three or more extents is an error | page diag, Arguments: "a matrix, vector or 1D array, or missing"; observed `diag(array(1:8, c(2, 2, 2)))` in rcheck/args, b1, r5a. Other side: one extent is taken (page, Value) |
| E22b | - (written later than its code, finding 3) | eigen() of a list that isn't a data frame: "non-square matrix" unless it has one element, or two equal extents; then the error for a kind that has no method | observed `eigen(list(1))` and others in rcheck/args and r4a, texts from there; page eigen: 'x' is numeric, complex or logical. Other side: E22, E22a for data frames |
| S9h | OUT, see S9h2 (round 18) | | |
| C9c | - (finding 3) | the limit 1e150 between the plain sums and the careful ones (C9b) in chol2inv() | derivation: if n max abs(W) < 1e150, the sum of the moduli of n products is below n (1e150 / n)^2 <= 1e300: nothing overflows, in no order. An intermediate sum of W that passed the range would leave an element that isn't finite, which takes the careful way; there and there alone the order can matter. Ours |
| Z4f | Z4a, the numbers (finding 3) | the limits 2^-400 and 2^400: a complex matrix outside is first brought near 1 by a power of two, inside it isn't | derivation: inside, the largest square and the sum of four of them stay below 2^804, and what underflows, below 2^-1022, is less than 2^-222 of the largest square (2^-800 or more). A power of two changes no digit, so the place of the limit changes no result; where LAPACK's own factor could change a sign, Z3i asks LAPACK's limits. Z3i's sum is compared with 2^-404, twice its limit, so that the last digit of our sum doesn't count. Ours |
| S7g2 | S7g, its derivation (S10g and S10t are out) | the noise near the lower end | derivation, complete: the computed inverse is that of A + dA. (A + dA)^-1 - A^-1 = -A^-1 dA (A + dA)^-1, to the first order -W dA W. Its product with a vector v is, element by element, at most abs(W) abs(dA) abs(W) abs(v), and with signs from the left at most the sums of the columns of abs(W) abs(dA) abs(W). abs(dA) as in S7g: each of factorization and substitutions, LAPACK's and ours, is within n u abs(L) abs(U) or a few u more |
| S10v2 | S10v, its reference | the shortcut's derivation stands in DESIGN, "Condition check", "Shortcut" | derivation there |
| G8m | G8b, a data frame whose columns don't fit its rows | a data frame on whose diagonal a column has fewer or more elements than there are rows, or isn't a vector: refused. (Row written 08:44, before its code) | TASK, "Accuracy and size" (no Python exception); no source says what such a frame means. Found by fuzz_parts.py: a column of length 0 beside row names 1 and 2 |
| G8n | G8b for a factor with two extents | diag<- on a factor that is a matrix, as t() of a factor is one, takes the labels as G8h does for a column | page Extract.factor; definition. `m <- t(factor(c("a", "b"))); diag(m) <- "b"` gave codes that fit no level |

Rows G13, E22b, S9h, C9c, Z4f, S7g2 and S10v2 were written for code that stood already; the others before theirs.

# Round 18 (2026-12-25, from ANSWERS.md "after round 17"; rows written 09:07 UTC, before their code)
Opened: help pages isSymmetric, all.equal, eigen, qr (stat.ethz.ch, base). No LAPACK file was opened anew. "Brief N" = point N of that text. R wasn't asked about the places of points 1 and 2. The rows marked OUT above are replaced by these.

Signs: over the pairs (an element, the conjugate of its mirror image) that differ, n is their number, D the sum of the lengths of the differences, S the sum of the lengths of the elements, t the tolerance.

| # | Replaces | Step | Basis |
|---|---|---|---|
| Z2h | Z2b, Z2f, Z2g | eigen() without 'symmetric': S over the whole matrix beyond the largest double: refused, whatever the difference; the text names symmetric = TRUE and FALSE, for a complex matrix neither, since `symmetric = TRUE` can be refused as well. S is compared exactly, as in Z2i. No pair differs: symmetric, at every size. With 'symmetric' given nothing is asked. The rows need no question of their own, their sums are parts of S | decided by the project: refused, `eigen(matrix(c(1, 1.7e308, 1.6e308, 2), 2))`; page all.equal, Details ("if this scale is finite"), against the result: TASK, last sentence of "Sources" |
| Z2i | Z2e; Z2a in its arithmetic (the factor 2^-k goes) | the two questions of Z2a and Z2d without a quotient: is S > n t; if so, alike means D <= t S, else D <= n t. Real elements have fractions for lengths, and only one pair and its mirror image can differ, so this is exact too (by the squares of Z2j) | decided by the project: exact numbers decide, exactly the tolerance still counts as equal; R rounds on the way and may decide otherwise beside the edge: `eigen(matrix(c(5, 1, 1 + d, 3), 2))`, d next to 100 * 2^-52; Z2a, Z2d. Derivation: the mean size is S / n, so mean size > t is S > n t; mean difference / mean size <= t is D <= t S; mean difference <= t is D <= n t. t = 100 * 2^-52 and 800 * 2^-52 are doubles without rounding |
| Z2j | - | complex elements, one pair, or a pair and its mirror image (off the diagonal, the diagonal real): decided exactly. One pair: x^2 against y^2. Mirror images: both differences have the same length d, the elements lengths p and q, and p + q is compared with a number z >= 0 (2 t; 2 d / t) through the squares P, Q, Z: with h = Z - P - Q, p + q > z if h < 0, else the sign of 4 P Q - h^2 | decided by the project: exact numbers decide, as in Z2i. Derivation: (p + q)^2 - z^2 = 2 p q - h; if h < 0 it is positive; else 2 p q and h are both >= 0 and compare as their squares. Z = 4 d^2 / t^2 is a fraction. conj(b) - c and conj(c) - b are conjugates up to the sign, so equally long |
| Z2k | - | complex elements, more pairs (a diagonal that isn't real): each length is enclosed between two fractions, the root cut off after at least 240 bits and one unit more; the sums are compared by their ends; if the ends overlap, the two sides are equal: not S > n t, and alike | decided by the project: 200 bits or more, and equal where they can't be told apart; the example is Z2i's. Derivation: all terms are >= 0, so the sums keep the relative width of 2^-240 |
| E4b | E4b (round 17) | a real matrix that passes the test as a whole passes its rows too, so for real numbers the rows change nothing; one piece of code asks them all the same | derivation, for exact numbers. One pair b, c differs; e = abs(b - c), m = (abs(b) + abs(c)) / 2. The whole: D = 2 e, S = 2 m, n = 2, tolerance t. A row: D = e, S = abs(b) or abs(c), n = 1, tolerance 8 t; call its size s. As abs(b) and abs(c) are no more than e apart, m - e/2 <= s <= m + e/2. (1) m > t: e <= t m, so s >= m (1 - t/2). If s > 8 t: 8 t s >= 8 t m (1 - t/2) >= t m >= e, passed. If s <= 8 t: m <= 8 t / (1 - t/2), so e <= 8 t^2 / (1 - t/2) <= 8 t, passed. (2) m <= t: e <= t, so s <= 1.5 t < 8 t, and e <= 8 t: passed |
| Q1a | (withdrawn at the join: `solve()` of a qr object is `solve.qr()`, rows 13, 14, 137 to 139 and 144 of the part `decomp`) | - | - | - |
| S9h2 | S9h | the limits 1e-290 and 1e300 between doubles and 60-digit decimals in the condition number, and for the shortcut S10v. Shown: with 1e-290 < abs(A) < 1e300, 1e-290 < est < 1e290 and 1/est/abs(A) > 1e-290 both quotients 1/est and 1/est/abs(A) are normal numbers, so each is rounded once and loses no digits; abs(A) and est are finite. Not shown: that both ways give the same last digits. The decimals round later, so a number within rounding of 'tol' may be decided the other way across a limit | derivation: 1e-290 < 1/est < 1e290 from the limits of est; the second quotient is above 1e-290 by its own test. That it can't overflow isn't shown: an infinite one would be above every finite 'tol', the answer for a well-conditioned matrix. The limits are ours |
| D4q | D4g, D4h for det() | the matrix isn't exactly singular, and rounding or the lower end of the range decides: a pivot 0 beside elements below 2^-1022, a pivot below 2^-1022 that something is divided by, or a pivot 0 in the 60-digit decimals. determinant() refuses, as before. det() gives 0 only if the exact determinant is at most 2^-1075 in modulus, which rounds to 0; else it refuses. Shown by the bound: the product of the column sums; if that is too large, up to order 16, by the exact determinant in whole numbers; above that order a refusal | answer to question 4. Derivation: abs(det A) <= the product of the 1-norms of the columns (each term of the expansion is one term of that product). Half to even: 2^-1075 itself rounds to 0. Elimination in whole numbers: each step divides by the pivot before (Sylvester's identity: the numbers are minors of A), so nothing is rounded. D4o stays elsewhere: cases 62 and 66 print 0 for regular matrices |

Results of round 18 (09:26 UTC). Z2h to Z2k: test_round18.py, 6,000 matrices of its own against decimals of 400 digits and more, none decided the other way; both sides of the tolerance and of the largest double by hand. Q1a: asked/qrwide18, 600 objects as qr() makes them, 104 of them with columns moved: all as in R. The question comes after the rank (error, Q3), so a dependent column moved in a matrix with p <= n is the error and not a refusal. D4q: 3,000 matrices of size 2 and 3 near the lower end: no 0 for a determinant that doesn't round to 0.

S11 again (09:37 UTC, no change of code): for size 1 the reciprocal condition number is exactly 1, so `tol = 1` isn't above it. Observed asked/one18: R gives the error for 9 of the 200 matrices i/7 at `tol = 1` and for none at `1 - 1e-15`, so its number is rounded. Our side stays exact; DIFFERENCES.md names it.
