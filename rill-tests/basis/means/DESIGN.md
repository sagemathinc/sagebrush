# DESIGN (written 2026-12-24 21:00 UTC, before the code)

## One idea carries everything: whole numbers
Every finite double is a whole number times a power of two. So a list of doubles can be written, without any
rounding, as whole numbers over one common unit 2^-s. Python adds and multiplies whole numbers exactly; no sum can
overflow or lose a digit. The only rounding is the last step.

1. `whole_multiples(values)` -> (stream of whole numbers, s) with value = whole * 2^-s.
   - Whole numbers and logical values: s = 0.
   - Doubles: let the smallest nonzero |v| lie in [2^(e-1), 2^e). A double has 53 bits, so its last bit is worth at least
     2^(e-53); a larger |v| has a last bit worth no less. With s = 53 - e every v*2^s is whole. Multiplying a double by
     a power of two is exact as long as nothing leaves the range, so `int(v * 2.0**s)` is exact. This is the quick way.
   - If 2^s or the largest product would leave the range: unit 2^-1074, the smallest double; each
     value goes through its exact fraction. Slower by a constant factor, still one pass.
2. `nearest_double(p, q, s)`: p/q * 2^-s rounded once, to nearest, ties to even, subnormals and overflow included.
   With E the exponent for which 2^E <= |v| < 2^(E+1), the unit of the result is 2^u, u = max(E-52, -1074). Divide
   with remainder in units of 2^u, compare twice the remainder with the divisor. 2^1024 or more is infinite.

Everything else is choosing which values go in:
- mean = nearest_double(sum, n, s). weighted mean: with x = X*2^-s, w = W*2^-t:
  sum(xw)/sum(w) = sum(XW)/sum(W) * 2^-s; the unit of the weights cancels.
- points between two order statistics (median, hinges, quantiles): ((d-c)a + c b)/d with whole c, d: the same function.

## Parts
survey of a vector (missing? infinite?) -> choice of the values -> exact core -> one rounding -> one R value.
The core hands over an exact value (a Fraction); `in_doubles()` rounds it to a double. The digits summary() was asked for are signif()'s, of that double.
`mean`, `weighted.mean`, `fivenum`, `summary` only choose; none of them computes with doubles.

## Hinges (designed anew in round 2, 2026-12-24 21:27 UTC, before the code)
Source: Langford 2006. Method 1: split the ordered data into a bottom and a top half; if n is odd the median value belongs to both;
the quartiles are the medians of the halves. The paper states that Method 1 is equivalent to Method 3, Tukey's hinges.
Checked here against Tukey's depths, M = (n+1)/2 and H = (floor(M)+1)/2: a half with the median in it holds h = floor((n+1)/2) = floor(M)
values, and the median of h values has depth (h+1)/2 = H. The top half is the same counted from above. So both definitions agree for all n.

So one idea is enough: each of the five numbers is the median of a run of the ordered values.

| Number | Run |
|---|---|
| minimum | the first value alone |
| lower hinge | the first h values |
| median | all values |
| upper hinge | the last h values |
| maximum | the last value alone |

`middle_pair(run)` gives the one or two values in the middle of a run (the same one twice if the length is odd); the number is the
point halfway, exact and rounded once; its name is that of the lower one (case 37). No position in the whole list is worked out.

| n | h | hinge | case |
|---|---|---|---|
| 4k | 2k | middle of two | 34 n=4: 1.5, 3.5 |
| 4k+1 | 2k+1 | a value | 34 n=5: 2, 4 |
| 4k+2 | 2k+1 | a value | 34 n=6: 2, 5 |
| 4k+3 | 2k+2 | middle of two | 34 n=3: 1.5, 2.5 |

The page boxplot.stats says the same: the hinges are observations for n = 1 and 2 (mod 4), otherwise in the middle of two.

## Settled against R (round 11, 2026-12-24)
What the pages left open is now taken from observation; ASKED.md has the programs. What it means for the arrangement:
- **Trimming.** One reading is left: floor(n * trim) in doubles. trim < 0.5 is at most 0.5 - 2^-54, and n * trim, rounded, may reach n/2 for even n; so floor could be
  n/2 and nothing would stay. For n a power of two the product is exact and below n/2. For other n: n/2 - n*2^-54 with n/2 in [2^e, 2^(e+1)); the doubles below n/2 are
  2^(e-52) apart (or half that at the power itself), and n*2^-54 = (n/2)*2^-53 is more than half of a step 2^(e-52) unless n/2 = 2^e. So it rounds down, the floor is below n/2,
  and at least one value (two for even n) stays. b:t5 has n = 2, 4, 6, 8, 100, 1000.
- **Series (rounds 13, 14).** `_check_times_and_extents()`: a tsp without the class is refused; two series need the same times and either one column each or the same two extents; one series wants the other side without extents or with its own. Only without any series are extents an error.
- **Missing weights (round 14).** Pairs of weight 0 go first; then an NA on either side gives NA, else a NaN on either side NaN. No order is looked at.
- **Whole numbers in fivenum().** They go through the same exact halfway point as doubles; nothing can overflow (round 14).
- **Attributes of fivenum().** `_labels()` finds the names, `_five_attributes()` decides on extents and classes.
- **User's own methods.** A class of the user may have methods for `[`, `*`, `+` or sum(); R would use them inside these functions, ours takes the numbers.

## Quantiles of summary()
p = 0, 1/4, 1/2, 3/4, 1 and all m of the page are fractions with denominator dividing 48, so np+m is computed exactly as a
fraction; it is whole or at least 1/48 away from whole, so the page's fuzz (4 eps) can never matter here.
Ranks below 1 or above n: the quantile does not fall in p, and equals min at 0 and max at 1 (page); below the first point
it lies between min and x(1), which are equal. So the rank is held within 1..n.

## Infinite values (derivation from sum(xw)/sum(w), zero weights left out)
- Infinite weight: sum(w) is infinite or undefined. The term x*w is infinite, or undefined for x = 0. Infinite over infinite
  and anything undefined is NaN. So always NaN.
- Infinite x, finite weights: terms of both signs give NaN; of one sign give that infinity; divided by sum(w) the sign of the sum
  counts. A sum of exactly zero is +0 (IEEE 754, rounding to nearest), so the sign stays.
- Finite, sum(w) = 0: 0/0 is NaN, else infinite with the sign of the numerator.
- Zero over a nonzero sum: zero with the sign of the sum of weights (numerator counts as +0).

## NA beside NaN
The page NA says either may result. mean() and weighted.mean() without w follow the cases (BASIS 8, 17); with w it is our own rule, NA before NaN (18, 20).

## Bounds (n values)
| Function | Time | Extra memory |
|---|---|---|
| mean, weighted.mean | O(n): fixed number of passes; whole numbers of at most about 2100 bits (products 4200), usual data 60 to 120 bits | O(1) for the sum (streams); O(n) if missing values are dropped |
| mean of complex numbers | as two means | the real or the imaginary parts, one list at a time, asked for with reserve() |
| mean with trim, fivenum, summary of numbers | O(n log n), the sort; the sum stays O(n) | one copy, O(n), asked for with reserve(); a logical vector's by the size of integers, since the sort takes a list of its own. The peak measured by test/rill-part-means.test.ts stays below it |
| summary of logical values | O(n) | O(1) |

## What the rest of Rill must give
- RVector, RList, NULL, dbl, has_class, is_factor, is_df, RError, NotSupported, Closure, BUILTINS, FORMALS, reserve, sess.warn, summary_value, summary_counts as TASK.md describes.
- S3 dispatch before our functions (cases 12, 20-22, 27); we are the default methods.
- Evaluation (row 55): x is evaluated first; then na.rm and trim in mean(); w, and na.rm when the lengths agree, in weighted.mean(); na.rm of fivenum() only if a value is missing; `...` never (cases 14, 15, 33). `_Given` is the table of arguments that does it.
- A w that is the caller's own missing argument arrives as "not there" (cases 31, 32; `_weighted_mean` in joined.py).
- The other summary methods (factor, data frame, matrix, text, complex, NULL) stay with whoever owns them.
- quantile_value is not used: summary needs nine types and infinite values, one function serves all.
