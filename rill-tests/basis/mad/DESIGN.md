# Design of mad()

Written 2026-12-24 18:33 UTC, after the two help pages and CASES.md, before any code.

## Aim
The help page defines the value: `constant * cMedian(abs(x - center))`. It uses subtraction, absolute value, order, a mean of two numbers and one product. All of these stay within the rational numbers, and every finite double is a rational number. So the whole value can be computed without error and rounded once.

## Arrangement
1. **One integer grid.** A finite double is an integer over a power of two. Let D be the largest such denominator among the values and a given centre. Every value v becomes the integer v*D. Sorting, subtracting and comparing are then integer operations and exact. This is lighter than one fraction object per value.
2. **Twice the middle instead of the middle.** For sorted values, take a "lower" and an "upper" middle element (the same element when the count is odd). Their sum is twice the median, and no halving is needed. The lo-median is lower + lower, the hi-median upper + upper, so one routine serves all.
3. **Used twice.** With S = twice the centre (on the grid), |2v - S| is twice the distance. Twice the middle of these is four times the wanted median. So

       mad = constant * T / (4 D)

   with T an integer. With constant = p/q this is one quotient of two integers, p*T / (4*D*q), and one rounding.
4. **Infinities** stay outside the grid as +Inf or -Inf and are only ordered and added by an explicit rule. The sum of opposite infinities has no value and is marked "undefined".
5. **Undefined distances** are counted. With the plain median they make the result NA. With low or high the recorded results leave two readings open: the undefined ones are dropped, or they stand after all others. The function answers only where both readings give the same, and refuses elsewhere.
6. **Anything without a basis** is refused first, before computing.

## Accuracy
Everything up to the last quotient is exact. The quotient of two Python integers is rounded to the nearest double, so the result is the double nearest to the true value for the doubles given: error at most half a unit in the last place, no overflow or underflow on the way. The tests check this last claim against exact fractions. The constant is the double given (for the default, the double nearest to 1.4826).

A consequence: the default centre is the exact median, not the median rounded to a double. `mad(x)` and `mad(x, center = median(x))` can therefore differ when the mean of the two middle values is not a double, which matters only if the spread is about as small as the spacing of doubles near the centre.

## Memory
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
