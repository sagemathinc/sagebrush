# Design of mad()

Written 2026-12-24 18:33 UTC, after the two help pages and CASES.md, before any code.

## Aim
The help page defines the value: `constant * cMedian(abs(x - center))`. It uses subtraction, absolute value, order, a mean of two numbers and one product. All of these stay within the rational numbers, and every finite double is a rational number. So the whole value can be computed without error and rounded once.

## Arrangement
1. **One integer grid.** A finite double is an integer over a power of two. Let D be the largest such denominator among the values and a given centre. Every value v becomes the integer v*D. Sorting, subtracting and comparing are then integer operations and exact. This is lighter than one fraction object per value.
2. **Twice the middle instead of the middle.** For sorted values, take a "lower" and an "upper" middle element (the same element when the count is odd). Their sum is twice the median, and no halving is needed. For low and high see 8.
3. **Used twice.** With S = twice the centre (on the grid), |2v - S| is twice the distance. Twice the middle of these is four times the wanted median. So

       mad = constant * T / (4 D)

   with T an integer. With constant = p/q this is one quotient of two integers, p*T / (4*D*q), and one rounding.
4. **Infinities** stay outside the grid as +Inf or -Inf and are only ordered and added by an explicit rule. The sum of opposite infinities has no value and is marked "undefined".
5. **Undefined distances** are left out of the order. The usual median is NA if there is one; low and high part the others into halves, with an error if they are too few (observed, BASIS.md 48).
6. **Times given in parts** (round 12). A POSIXlt in UTC becomes seconds. The days since 1970-01-01 are counted with years that begin in March, so that a leap day is the last day of its year. With m = 0 for March, the months have 31, 30, 31, 30, 31 days, then the same five again, then 31 and the rest. So 153 days make five months, and floor((153 m + 2) / 5) days lie before month m: 0, 31, 61, 92, 122, 153, ... Before year y lie 365 y + floor(y/4) - floor(y/100) + floor(y/400) days (Gregorian rule). For 1970-01-01, that is y = 1969, m = 10, day 1, the sum is 718685 + 492 - 19 + 4 + 306 + 1 = 719469, which is taken off. The test compares every fifth day from year 1 to 9999 with Python's calendar.

7. **Two series** (round 13). The start of the second is a number of steps after the start of the first; if that is a whole number, both are cut to the rows they share, by row numbers and not by comparing times. A time is thus never compared for equality. How far from a whole number the count may be is in BASIS.md 96, with a gap in which mad() refuses.

8. **low and high by halves** (round 15). The page speaks of "the two middle values" of an even number and of the smaller and the larger of them. Part the sorted sample into two halves of equal size. The two middle values are the ones that meet at the cut: the smaller is the end of the lower half, the larger the beginning of the upper half. So low means "the inner end of the lower half" and high "the inner end of the upper half", and the code says just that: it cuts the list and takes an end. low and high stay names of halves and never become numbers or positions. If undefined distances are missing, the lower half can be short or the upper half empty; then its inner end isn't there. The size of a half goes by the count of x (BASIS.md 29, 48, 115).
9. **Whole numbers with a unit** (round 15). Whether a result is a whole number is one property of the distances, whatever their class; only a change of unit or an average ends it (BASIS.md 116). So integers with and without a unit go the same way through the product and its limit.

10. **Complex values** (round 16, BASIS.md 121 to 123). The parts are doubles, so their mean and their differences are exact on a grid, and so is the sum N / D^2 of the squared differences. Only the root isn't. With whole numbers: r = floor(sqrt(4^s N)) with s so large that r has 55 bits or more. If r^2 = 4^s N, the root is r / (2^s D). Else it lies strictly between r and r + 1 (over 2^s D), and no double and no point half-way between two doubles does, as these have at most 54 bits; so (2r + 1) / (2^(s+1) D) rounds to the same double as the root. The division of two integers is rounded once. Nothing can run over on the way; what is too large in the end is refused.

## Shape of the code (changed in rounds 11 to 15)
- `_read` turns every argument into one `Operand` with a kind: number, date, time, span, text, factor, frame, other. Only there are classes looked at; an unknown class is refused.
- `r_mad` reads all arguments first, then works out the distances, then judges low and high by the count of x, then comes to middle and constant. An x whose count isn't known (82, 114) ends at the distances. This order is our own choice (round 14, BASIS.md 108): reading first means that everything after it deals with one kind of object. When a call has several faults, which one is reported follows from this order and is no statement about R.
- `Messages` keeps the warnings until there is a value, then hands them on. So no part has to know whether a later one will fail, and an error never comes with a warning (105).
- `_chosen_half` turns low and high into the name of a half, or None (107, 109, 115). `_inner_end` cuts the sorted distances and takes the end. `_middle` needs no more than that.
- A name that isn't settled is carried as `UNSETTLED` and refused only where it would be put on the result (110); the same for whether an empty result counts as whole numbers (`whole` None, 112).
- `Distances` holds twice each distance on the grid, and beside it the names, class and unit it would carry. A unit of time is only a factor on the grid, so changing it costs no digit.
- `Middle` is one quotient that isn't worked out yet. `_times` multiplies each constant into it and rounds once.
- `_misfits` holds the one rule for two classes that have no difference (BASIS.md 76), so that no pair needs a branch of its own.
- `_common_times` is the one place that knows of two series; after it both are plain rows without names. `_unfit` says whether two classes have no difference. A data frame is an error before any of this.
- Complex numbers are the exception: a modulus is no rational number, so each distance is rounded once, and the grid starts at the moduli (changed in round 16, see 10).
- `_pooled` reads the columns of a data frame one after the other into one list of values; `_stripped` is for everything else (127).

## Accuracy
Everything up to the last quotient is exact. The quotient of two Python integers is rounded to the nearest double, so the result is the double nearest to the true value for the doubles given: error at most half a unit in the last place, no overflow or underflow on the way. The tests check this last claim against exact fractions. The constant is the double given (for the default, the double nearest to 1.4826).

For complex x or a complex centre there are at most four roundings: the centre, each distance, the middle as a factor of a complex constant, the product. Each gives the nearest double. The test compares centre and distance with 2300-digit decimals.

A consequence: the default centre is the exact median, not the median rounded to a double. `mad(x)` and `mad(x, center = median(x))` can therefore differ when the mean of the two middle values is not a double, which matters only if the spread is about as small as the spacing of doubles near the centre.

## Memory
**For the join: the reservation is, beside the input and without the result,**

    real numbers:                 (61 + 2B) n + 0 k + 10,000 bytes
    complex x or complex centre:  (162 + B) n + 0 k + 10,000 bytes

n: the values of x (of a data frame: of all its columns together) and of centre, counted together. k: the columns of a data frame; empty ones too cost nothing, because they are read one after the other and nothing is kept of them (BASIS.md 127). A data frame without na.rm = TRUE is an error before any column is read: 10,000 bytes. (Added in round 16. Per value of the constant the result comes on top.)

- **Real numbers:** the 43 + 2B of below, 9 for the list na.rm = TRUE leaves, 9 for its names. B = 24 + 4 (ceil((E + p + 2) / 30) + 1), rounded up to a multiple of 16; all numbers are below 2^E and multiples of 2^-p. B is at most 320.
- **Complex numbers:** B = 24 + 4 (ceil((min(E + 2, 1024) + 1 + min(p + 53, 1074)) / 30) + 1), rounded up likewise. A distance is below 2^(E + 2); if it isn't 0 it is at least 2^-(p + 1) (the centre may lie half-way), so as a double it is a multiple of 2^-(p + 53).
  - Sorting for the centre: lists of the stripped values, the points, the sorted points and the keys 9 + 8 + 8 + 8, a pair as key 80, its two numbers 64, room for merging 8: 185, no more than 153 + B as B is at least 32.
  - The distances: stripped values 9, points and centres 16, a real side made complex 32, the list of moduli 9 and the moduli 32, the result while it grows 17, one integer B: 115 + B.
  - With the names 9 more: 162 + B.
  - The large integers of a single distance exist one at a time and are part of the 10,000.

Measured with tracemalloc (test group "memory bound"), whole call, in bytes:

| Input, na.rm = TRUE | Measured | Reservation without names (9 n less) |
|---|---|---|
| 10,000 empty columns | 4,824 (round 15: 2,247,910 by the pull request) | 10,000 |
| 10,000 columns of one value, normal | 1,050,100 | 1,490,000 |
| 10,000 columns of one value, up to 1.7e308, one 5e-324 | 6,379,984 | 6,930,000 |
| 10,000 columns of one complex value | 1,533,104 | 2,020,000 |
| the same data frames without na.rm = TRUE | up to 4,704 | 10,000 |

The rest of this section is of earlier rounds and is about real numbers without names.

Round 11: the arrangement of the lists changed; the bound (43 + 2B) n below still holds, and the test checks it. While the distances are made there are the list without NA values, the grid values and the distances, the last one perhaps twice while it grows: 9 + 9 + 17 = 35 bytes and two integers. While the middle is looked for, the grid values are gone; there is one integer, and up to 9 + 9 + 8 bytes for lists and 32 for a position, which is less, as B is at least 32. Measured with the inputs of the table: 97, 93, 357, 358, 630 and 634 bytes; with na.rm = TRUE about 9 more. The table and the text below are of the earlier arrangement.

Added 2026-12-24 20:13 UTC. For n numbers, 64-bit CPython 3.14 (8-byte pointers; integers with a 24-byte header and 4 bytes per 30-bit digit; small blocks rounded up to 16 bytes). Beside the input:

**Lists: at most 43 bytes per number.** At the peak there are four lists of pointers: `known` (8n), `ordered`, `distances` and `defined` (each up to 9n, as a growing list reserves an eighth more). While `defined` grows, its old and new copy can exist together (8n + 9n). That gives 8 + 9 + 9 + 17 = 43. Sorting it later needs up to 4n more, but then there is one copy: 8 + 9 + 9 + 9 + 4 = 39. `defined` holds the same integers as `distances`.

**Two exact integers per number**, the grid value and twice the distance. Let all |values| and |centre| be below 2^E and the grid be D = 2^k.
- The grid value is below 2^(E+k), twice the distance below 2^(E+k+2).
- A product or sum can reserve one digit more than it needs, and sys.getsizeof doesn't show it. So each integer takes at most B = 24 + 4*(ceil((E+k+2)/30) + 1) bytes, rounded up to a multiple of 16.

**The bound is (43 + 2B) n**, plus a small constant. B depends on the most extreme numbers together, not on each number by itself: one tiny value makes the integers of all the others long.

**Worst case.** Every double is below 2^1024 and a multiple of 2^-1074, so E + k + 2 is at most 2100. That is 70 digits, one more reserved: 24 + 4*71 = 308 bytes, a block of 320, and 321.3 with the unused ends of the 16 KiB pools. In total 43 + 2*321.3 = **686 bytes per number** beside the input. The input itself takes 40 (pointer and float block), 726 in all.

**Measured** with tracemalloc, n = 20,000, beside the input. It counts the bytes asked for, without the rounding to blocks and without the second copy of a growing list:

| Input | Bytes per number |
|---|---|
| normal values | 113 |
| whole numbers below 10^6 | 102 |
| normal values and one 5e-324 | 380 |
| normal values, centre 5e-324 | 378 |
| values near 1e308 and one 5e-324 | 649 |
| the same, with a centre of -1.79e308 | 651 |

**The coordinator's formula**, 56 bytes and two exact integers. With integers of the size sys.getsizeof shows (304) it allows 664; the last input asks for 651, which is 0.98 of it, not 0.81. If the input is to be covered too, or the blocks and pools are counted, 664 is too low. The formula holds beside the input if the integers are counted as allocated: 56 + 2*321.3 = 699, above 686.

So an ordinary vector with one extremely small nonzero value needs about three times the usual memory, and a million numbers of extreme range up to 0.69 GB beside the input. A Python with 4-byte pointers needs less for the lists; it wasn't measured.
