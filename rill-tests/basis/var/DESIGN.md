# Design
Written 2026-12-24 18:28 UTC, before any code.

## Aim
Every finite double is an integer times a power of two, so sums, products and comparisons of the given numbers can be done without error in integers. The program does that and rounds once, at the very end. The result is then the double nearest to what the definition says. There is no order of operations to argue about, no intermediate overflow or underflow, and no cancellation.

Why integers and not `fractions.Fraction`: a Fraction reduces by a greatest common divisor at every step. Bringing a column once to a common power-of-two denominator and then using plain integers gives the same exact result far more cheaply.

## One quantity for all three methods
For columns a, b of n observations let C(a, b) be the exact covariance. Then
- cov = C(a, b), var = C(a, a), sd = sqrt(C(a, a));
- cor = C(a, b) / sqrt(C(a, a) C(b, b)) for each method. The help page says so itself: its example demands that scaling cov(., method = "kendall") gives cor(., method = "kendall").

So a method is only a way to get C as a ratio of integers.

**Pearson.** Bring a to integers A_i = a_i D_a (D_a the largest denominator, a power of two), b likewise. From the definition, sum (a_i - mean a)(b_i - mean b) = sum a_i b_i - (sum a_i)(sum b_i)/n. (Expand the product: the two mixed terms are each -(sum a)(sum b)/n, the constant one is +(sum a)(sum b)/n.) Hence
C = (n sum A_i B_i - sum A_i sum B_i) / (n (n-1) D_a D_b).
In floating point this form cancels badly. In integers it is exact, and needs only three sums.

**Spearman.** With L_i observations below and G_i above a_i, the ties of a_i occupy the ranks L_i + 1 ... n - G_i, with mean (L_i + 1 + n - G_i)/2. So 2 rank_i - (n + 1) = L_i - G_i. Covariance doesn't change when a constant is added, so the integers L_i - G_i with denominator 2 replace the ranks and the Pearson formula does the rest. L_i and G_i are found by bisection in the sorted column.

**Kendall.** C(a, b) = sum over ordered pairs (i, j) of sign(a_i - a_j) sign(b_i - b_j): twice (pairs in the same order less pairs in opposite order), denominator 1.
- C(a, a) counts the ordered pairs that differ: n^2 - sum t^2 over groups of t equal values.
- C(a, b): visit the groups of equal a in rising order. For each member count, among the members of earlier groups, those with smaller b less those with larger b. Only after the whole group is counted are its members entered. Pairs tied in a are never counted, pairs tied in b add 0. The counts are kept in a binary indexed tree over the distinct b, so the cost is n log n.
Signs are decided by comparison, not by subtraction, so infinities have an order like other numbers.

## The single rounding
- A ratio of integers: Python's `int / int`. The tests check on random ratios, against exact neighbours, that it returns the nearest double. When it reports overflow, the nearest value by the usual rounding is Inf with the sign of the numerator.
- A square root of N/D: scale by 4^k so that s = floor(sqrt(4^k N / D)) has at least 65 bits. If the root is not exactly s, take s + 1/2 in its place. Doubles, and midpoints between doubles, have at most 54 significant bits, so at this size they are even integers and none lies strictly between s and s + 1. So s + 1/2 rounds as the true root does. Underflow only makes the rounding grid coarser, so the argument still holds.
- cor is the root of C(a,b)^2 / (C(a,a) C(b,b)), with the sign of C(a,b). By Cauchy-Schwarz the exact ratio is at most 1, and rounding is monotone, so |cor| <= 1 without any clipping. (For Kendall: C is an inner product of sign vectors over the ordered pairs, so the inequality holds too.)
- sd is the root of the exact variance, not of the rounded one, so it is right even where the variance leaves the range of doubles.
- "Standard deviation 0" is the exact test C(a, a) = 0. Rounded sums can miss it for a constant such as 0.1; integers can't.

## Cost
Pearson and Spearman: a few integer operations per observation and pair of columns. Usual data give integers of 50 to 110 bits. The worst mix (1e308 with 5e-324) gives about 2100 bits, still a fixed cost per observation. Times are measured by the test program. For very long vectors this is slower than floating point, a price paid for one-rounding results. If that matters, a floating-point way with a proven error bound can be put in front later.

## Arrangement of the program
1. Read each argument into a Table: its columns, their names, and whether it was a plain vector. One reader for all functions, with the differences between var and cov/cor given as a policy.
2. A `use` is described by three independent facts, not by a chain of cases: what a missing value does (keep, error, drop row, drop pair), whether no complete row is an error, and whether empty input is an error.
3. Row selection yields new columns. The arithmetic never sees `use`.
4. Each selected column becomes a Column object that computes its integer forms and its C(a, a) once, on demand.
5. A cell is an exact ratio or one of the marks NA and NaN. Only the last step makes doubles and attributes.
sd doesn't go through var: it takes one column and asks for the root of C(a, a).

## Where the sources are silent
The input is refused (NotSupported) and listed in QUESTIONS.md with a program in PROPOSALS.md.

# Additions after the reading
Written 2026-12-24, 18:39 UTC, before the change of the code.

## Infinite values and order (F4)
The numbers with -Inf and Inf added are totally ordered: of two values one is smaller or they are equal, and Inf equals Inf. Take a strictly increasing map f from this set to finite numbers, such as the arc tangent with -Inf and Inf sent to -pi/2 and pi/2. For any two values, a < b exactly if f(a) < f(b), and a = b exactly if f(a) = f(b).
- Kendall counts pairs in the same order less pairs in opposite order, and tied pairs. Each is a statement about < and = only, so data and f(data) have the same count.
- The mean rank of a value depends only on how many values are below it and how many equal it. So data and f(data) have the same ranks.
f(data) is finite, and for finite data both coefficients have their basis (rows 26, 28). Hence the values for data with infinities are theirs. No difference Inf - Inf is formed. Pearson has no such invariance, so there an infinite value remains NaN.

## The diagonal and the warning
The cases show that with y left out the diagonal is no computed correlation: it is 1 as soon as there are two rows, whatever stands in them. So it becomes a question of its own (`itself`), apart from the cell of two different columns. The warning belongs to pairs of different columns. Such pairs are counted; one is a warning, and more than one is refused until a case shows how many warnings there are.

Added 2026-12-24, 18:45 UTC, after the second report: "whatever stands in them" above goes further than the cases. Columns with no value at all, and columns with infinite values that aren't all infinite and equal, are refused on the diagonal (rows 57 and 76).

# Memory (after ANSWERS.md, 9)
Written 2026-12-24, 20:14 UTC. ANSWERS.md mentions a bound derived from this design, with a highest measured use of 0.68 of it, but doesn't give its formula. The bound here is my own derivation, with my own measurements. If Rill refuses by another formula, that one is to be compared with this.

Counted: what the functions allocate, without the data handed in. Sizes are those of 64-bit CPython, rounded up: a list entry 8 bytes, 9 with the reserve of a growing list; a float 24; a tuple of two 64; an integer of b bits 24 + 4 ceil(b/30), rounded up to 16, so at most 43 + 4b/30.

Let N be the number of values in x and y together, n the rows, p and q the columns of x and y (q = p when y is left out), and B the bits of the longest integer in a scaled column. For finite doubles B is at most 1024 + 1074 = 2098, reached by 1e308 beside 5e-324. Typical data have 50 to 110. For spearman and kendall the integers are counts, so B is below 64. Let s = 43 + 4B/30.

- Kept for every value: the list without missing values, its cut into columns, the selection of complete rows, the list of integers, 9 each, and the integer itself: at most N (36 + s).
- Needed for one column or pair at a time, then freed. For each row:
  - pearson: the ratio as a tuple with its two integers (9 + 64 + 176 + 32) and the row numbers kept (41), at most 330;
  - spearman: a sorted copy and the row numbers, less than that;
  - kendall: sorted copies (18), pairs (73), set and dictionary of distinct values (280), the tree (41), and places (32), at most 450.
  With pairwise the integers of two columns are also built anew. Two columns together: at most 2 n (t + s), with t = 330 or 450.
- The result, for each of p q cells: up to four list entries (36), one of them with the reserve of the copy, and a float (24), at most 80 with rounding.

**Corrected 2026-12-24, 20:25 UTC.** The first version of the bound had no term for a column as such. The second reader measured up to 2.99 times that bound for many columns beside one column of y and few rows. The term is counted out here, for each of the C columns of x and y together (C = p if y is left out):

| What | Bytes |
|---|---|
| Three kept lists (without missing values, complete rows, integers): header 56, reserve of a short list beyond the 9 for each entry at most 47, rounding 15: 118, taken as 120 | 360 |
| The column object with eight attributes: 146 measured on 1000 of them, taken as 160 | 160 |
| Its entries in the lists of columns (9 + 8 + 9) and of column objects (9) | 35 |
| Its name on the result, at most twice | 16 |
| The lists that hold its cells, at most two | 240 |
| Its place in the three sets of constants: a set may have 8 places for an entry when it grows, 16 bytes each, beside the old table (27): 155 each | 465 |
| Reading the rows of all columns side by side: an iterator (48), entries in three tuples (24) | 72 |
| Sum 1348, taken as | 1350 |
| The long integers: common denominator (s), sum (s + 4), C(a, a) of 2 B bits and the logarithm of n twice (2 s + 8) | 4 s, the 12 are in the rounding |

Two cases make numbers from the input first: strings, factors and complex numbers, and everything given to sd. That adds two lists (17), a float (24) and rounding for each value, 45, and for each column two lists, a vector object and entries, 430. What Rill's own as_double needs inside isn't counted.

Bound: **M = N (36 + s) + 2 n (t + s) + C (1350 + 4 s) + 80 p q + 20,000 bytes**, and for converted input N_x 45 + 430 p more, N_x the values of x.

Measured with tracemalloc (`test_variance.py --memory`), CPython 3.14.10, all methods, three forms of `use`, cov and cor:

| Shape | Highest share of the bound |
|---|---|
| x 1 x 20,000, y 1 x 1 | 0.30 |
| x 2 x 2,000, y 2 x 1 | 0.34; with the widest numbers 0.34 |
| x 1 x 1, y 1 x 20,000 | 0.35 |
| x 2 x 1, y 2 x 2,000 | 0.39 |
| x 100 x 2,000, y 100 x 1 | 0.61 |
| y left out: 10,000 x 2, 500 x 40, 5 x 300; widest numbers 3,000 x 2, 200 x 30 | 0.53 |
| with missing values and constants, 3 x 200, and 3 x 2,000 with y | 0.31 |
| var of a data frame of strings, 1,000 x 2 and 2 x 2,000; sd of 10,000 | 0.45 |

The bound is loose where the terms don't all exist at the same time.

What it means: the term in p q grows with the square of the columns. 20,000 columns need up to 32 GB for the result alone, whatever the number of rows, and the result has to be whole. So a refusal for memory there comes from the size of the answer, not from exact arithmetic.

## The warning and the diagonal, after the answers
The statement "whatever stands in them" holds again for columns with infinite values (answer 2). It stays open only for a column without any value. Pairs that call for the warning are no longer just counted: the columns that are constant in all of them are kept. If one is left, answer 1 applies: one warning.

# Round 11: after asking R
Written 2026-12-24, with the rules of BASIS.md, rows 93 to 119.
- **Unchanged:** the arithmetic (integers, one rounding, ranks, pairs). Nothing in it was changed to come nearer to R's digits.
- **Reading.** A frame is taken apart into Parts (name, kind, data), with the columns of matrices and inner frames one by one. A caller hands `as_table` a `convert` that makes numbers of the Parts: cov and cor accept numbers only, var converts through `Losses`, which collects what is lost and warns once for each argument.
- **Constants and warnings.** `Correlating` gives one warning for the call.
- **Memory.** The bound above still holds; measured: a frame by way of text at most 0.46 of it, unequal lengths and time series 0.12, all shapes of the table above as before (at most 0.61).

# Round 14
Written 2026-12-25 with rows 139 to 142.
- `frame_rows` first reads the type of the row names, then their number. Only two numbers with a missing first one are the short form; everything else is counted.
- `is_frame` is the one place that decides what a data frame is. An object that has the class but is no list is refused there, so var, cov, cor and columns inside a frame all refuse it.
- Memory: nothing new is kept. All shapes were measured again; the highest is as before 0.77.

# Round 15
Written 2026-12-25 with rows 143 to 155.
- `kind_of` is the one place that says what a time is: the class and data that are integers or doubles. Everything after it (alone, in a frame, in a list) then follows the type of the data.
- `parts_of` keeps the columns that come from one column of the frame together as a group until `fit_together` has seen them.
- Refusals for classes with ways of their own stand apart: `refuse_odd_times` (columns), `refuse_own_elements` (ranks), OWN_FORM (text).
- `affordable` works out the terms C (1350) and 80 p q of the bound before anything is built, and refuses above MOST_BYTES = 10^10. That number is our own choice and may be changed.
- Memory: nothing new is kept for a column but its class. All shapes were measured again; the highest is as before 0.77.

# Round 16
Written 2026-12-25 with rows 156 to 165.
- **Order of our own.** Both arguments are read into Tables; then their numbers of rows are compared (`refuse_unequal`); then the warnings about lost values are given; then come the choice of method and `use`, the refusals for classes and times, and the arithmetic. So nothing comes before "incompatible dimensions" but a fault of x or y itself.
- **Times.** A Table keeps the three numbers of `tsp`, () if they can't be used, None if the value is no series. Only ranks of complete rows look at them, and only if both arguments are series.
- **Numbers beside text** go into the arithmetic unchanged, so the result is the double nearest to the exact one there too.
- **Memory.** The bound is the one derived above (with the correction): M = N (36 + s) + 2 n (t + s) + C (1350 + 4 s) + 80 p q + 20,000 bytes, and 45 N_x + 430 p more for converted input. The code refuses when 1350 C + 80 p q alone pass 10^10. Nothing new is kept but the three numbers of `tsp`. Measured once more, all shapes, CPython 3.14.10, tracemalloc:

| Shape | Highest share of the bound |
|---|---|
| normal, x 10000 x 2, y left out | 0.28 |
| normal, x 5 x 300, y left out | 0.43 |
| widest, x 200 x 30, y left out | 0.45 |
| normal, x 1 x 20000, y 1 x 1 | 0.30 |
| normal, x 1 x 1, y 1 x 20000 | 0.35 |
| normal, x 100 x 2000, y 100 x 1 | 0.61 |
| missing and constant, x 3 x 2000, y 3 x 1 | 0.15 |
| var of strings, 2 x 2000 | 0.45 |
| normal, x 500 x 40, y left out | 0.53 |
| widest, x 3000 x 2, y left out | 0.28 |
| missing and constant, x 3 x 200, y left out | 0.31 |
| normal, x 2 x 2000, y 2 x 1 | 0.34 |
| normal, x 2 x 1, y 2 x 2000 | 0.39 |
| widest, x 2 x 2000, y 2 x 1 | 0.34 |
| var of strings, 1000 x 2 | 0.28 |
| var of numbers beside strings, 500 x 20 | 0.38 |
| two series, complete rows, 5000 | 0.23 |
| sd, 10000 | 0.21 |

The highest is 0.61. Rounds 14 and 15 speak of 0.77; none of the shapes of the test program gives that now, and which one gave it isn't written down.

# Round 17
Written 2026-12-25 with rows 166 to 169.
- **Missing complex numbers.** `Losses.plainly` puts complex data through `tidy` first. A complex number with nan in either part is unequal to itself, so the test that finds NaN among doubles finds these too. After that a missing element is None everywhere, as before. The way by text (`by_way_of_text`) already tested this and stays.
- **Levels.** A code k stands for the level at place k (page factor, Value). `labels_of` takes that one entry for each value and makes one list of n references, 9 bytes each, which the term for converted input (45 a value) contains. The set of codes is gone as well.
- **for the join: a factor needs 0 bytes per level beyond the data handed in.** The bound stays as it is, with no term for levels.
- Looked for the same elsewhere: row names are counted, not copied (only the short form of two numbers is read); names of columns are part of the 1350 bytes a column; a factor as x or y itself, in sd, cov or cor, ends in an error before its levels are read. Nothing else grows with a length that isn't n, p or q.
- Memory measured once more, all shapes of the table of round 16: the same shares, the highest 0.61.

Measured with 30,000 levels (every run of test_variance.py checks it):

| Shape | Share of the bound |
|---|---|
| var, frame with a factor of 2 values | 0.11 |
| the same with such a frame as y | 0.11 |
| factor as x; as y; in sd; in cov | 0.07; 0.07; 0.06; 0.12 |
| cor, frame with a factor | 0.13 |
| var, frame of 300 factor columns, 3 rows | 0.43 |

# Round 18
Written 2026-12-25 with row 170.
- **Order in `labels_of`.** Levels there, then types, then the smallest value of a code. Only integers reach the comparison. It stops at the first code that is too low and stores nothing, so the memory table stays as it is (measured again: the same shares, the highest 0.61; the levels as in round 17).
- Looked for the same elsewhere, every `<`, `min`, `max` and `sorted` that meets data from outside: `frame_rows` and `times_of` test the type before they compare; the columns that are sorted for ranks hold only logical, integer or double data, as `two_way` ends in an error for all others. No other place needed a change.
