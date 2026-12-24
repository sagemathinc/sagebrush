# Design

Written 2026-12-24 18:28:18 UTC, before any code.

Sources read: the help pages quantile, IQR and summary (version 4.6.2), Wicklin's blog article (2017), CASES.md.
Not read: Hyndman and Fan (1996). The publisher answers 403, and the author's own copy came back empty (status 304) both times I tried. Makkonen and Pajari (2014) answered 403 too. Langford (2006) wasn't tried. The page quantile gives every formula needed, so nothing is attributed to the paper.

## The idea: a quantile is a short list of ranks with weights

By the page, Q(p) = (1 - gamma) x[j] + gamma x[j+1]. So the work splits into two parts that know nothing of each other:

1. From the number of observations n, the probability p, the type and fuzz: a list of one or two pairs (rank, weight), weights exact and summing to 1. No data are needed.
2. From the sorted observations and that list: the weighted mean.

Part 1 serves numbers, complex numbers, dates, ordered factors and strings alike. Types 1 and 3 always give one pair with weight 1, so an observation is picked and no arithmetic is done on it. That is the page's remark that types 1 and 3 need no addition or multiplication.

## Position

For types 4 to 9 the page gives the knots p_k = (k - a) / (n + b). Solving p_k = p for k gives the position

    t = a + (n + b) p

which is the page's np + m with m = a + b p. One pair (a, b) per type is the whole table. Types 1 and 2 have (0, 0), type 3 has (-1/2, 0), from the page's m.

## Exactness

Every double is a fraction with a power of 2 below. n, a, b are rational. So t, the weights and the weighted mean are computed with Python's fractions without any error, and the result is rounded once, to the nearest double (Python divides two integers with correct rounding). The error of a finite result is therefore at most half a unit in the last place, for the doubles as given. A weighted mean lies between its two observations, so it can't overflow.

IQR takes the difference of the two exact quartiles and rounds once, at the end. It can differ in the last digit from the difference of two rounded quartiles.

## When t counts as a whole number

Rewritten 2026-12-24 21:01:40. Nothing in this section rests on answers 1 to 3 of ANSWERS.md.

p = 0.1 as a double isn't 1/10, so with exact arithmetic 10 p isn't 1. The page speaks of rounding errors when np + m is computed. Let r be the computed np + m, a double. If r is a whole number k, t counts as k.

- Types 1 to 3: np is rounded to the nearest double, then m is added. The page names np on its own. Rounding the exact t only once isn't the same for type 3 just below 2, 4, 8, ..., where doubles lie twice as close: 125 * 0.036 is 4.5 in doubles, so r = 4, but the exact t rounded once is 3.9999999999999996. (My version before had this error.)
- Types 4 to 9: r is the double nearest to the exact t. These types don't jump, so an extra rounding would only add error.

The ranks and weights still come from the exact t.

### Just above a whole number

Changed 2026-12-24 21:08:41. The page's words fit two readings:

- fuzz protects the floor, and an error upwards leaves the floor where it is. So fuzz has no effect: j = k, g is a little above 0, and types 1 to 3 have gamma = 1.
- fuzz protects against rounding errors, and one upwards spoils g = 0. So the position counts as k.

| Type | No effect | Counts as k |
|---|---|---|
| 1 | x[k+1] | x[k] |
| 2 | x[k+1] | mean of x[k] and x[k+1] |
| 3, k even | x[k+1] | x[k] |
| 3, k odd | x[k+1] | x[k+1] |

Types 1 to 3 are refused within the same distance as below, unless both readings agree. Types 4 to 9 follow the page's formula there, as decided: their two readings differ by at most d times the gap between neighbours.

### Just below a whole number

Here an error does harm: the floor falls to k - 1. The page leaves two things open.

- **How near is near?** "Small number" can be an absolute distance, or one relative to the position, or to n. The code takes the widest, fuzz times the larger of n and the position, and refuses within it, so none of these is preferred.
- **What is g once j has been lifted to k?** Either 0, since the position counts as whole, or np + m - k, a little below 0. For types 1 to 3 the second is "otherwise" and gives gamma = 1.

With "j isn't lifted" that makes three readings:

| Type | j not lifted | lifted, g = 0 | lifted, g below 0 |
|---|---|---|---|
| 1 | x[k] | x[k] | x[k+1] |
| 2 | x[k] | mean of x[k] and x[k+1] | x[k+1] |
| 3, k even | x[k] | x[k] | x[k+1] |
| 3, k odd | x[k] | x[k+1] | x[k+1] |
| 4 to 9 | a little below x[k] | x[k] | a little below x[k] |

Types 1 to 3 are refused, except at the last observation, where all three agree. Types 4 to 9 differ by at most d times the gap to a neighbour. With the default fuzz d is at most 4 eps n, the size of the rounding of np itself, so the page's formula on the exact t is as good an answer as any. With a larger fuzz the difference can be seen, and beside an infinite observation it always can; both are refused.

### Is the zone wide enough?

How far can rounding move a t that was meant to be k? Let u = 2^-53 and s the spacing of doubles at n p.

| Source | At most |
|---|---|
| p is the double nearest to the fraction meant | 1 s |
| p was itself made by one product or quotient, such as 7 * 0.01 | 1 s |
| n p rounded | s/2 |
| m added and rounded | s/2 |
| fuzz added, rounded | s/2 |

Together 3.5 s. A spacing s is at most eps times n p, so the error is below 4 eps n p, and the zone of 4 eps n covers it.

If fuzz times n reaches 1/2, the zone covers every position, and a relative fuzz could lift j past the nearest whole number. Such a fuzz isn't small, and it is refused for every probability.

## Ends

Ranks below 1 mean the smallest observation, ranks above n the largest. The rank is limited, not t: with type 2 and t = 1/2 the answer is x[1], while t moved to 1 would give the mean of x[1] and x[2]. If both ranks fall on the same observation, they become one pair.

## Infinite observations

A pair with weight 0 is never made, so 0 times infinity doesn't arise. With two pairs: equal infinities or one infinity give that infinity, opposite ones NaN.

## Names

The name is the percentage as decimal text: at most `digits` significant digits, but the part before the decimal point is never cut, no exponent, no zeros at the end. Ties go to the even digit.

What is "the percentage"? The exact product 100 p is ruled out by case 11 (0.995 as a double is below 0.995, yet "100%" is printed). Two readings remain: the double nearest to 100 p, or the shortest decimal number that stands for p, moved by two places. The cases don't separate them. Up to 15 digits they differ only next to a tie. From 16 digits on they differ more often. The text is made by both readings; if they differ, the input is refused until the recorder has answered.

## Refusals

What neither page nor cases settle raises NotSupported. What the page excludes raises RError. All texts are our own.

## For the callers

- **Sorting:** quantile_values() sorts for itself; the order of the input doesn't matter.
- **What the input may hold:** infinities, yes. NA (None) and NaN, no: the caller takes them out first. This isn't checked. None ends in a Python TypeError, and a NaN would silently spoil the order and so the result. An empty list gives NaN for each probability.
- **The input list** isn't changed; the function sorts a copy.
- **Memory beside the input:** at most 12 bytes for each value (8 for the sorted copy, which shares the floats, and up to 4 while sorting), 32 bytes for each probability for the result, and a few kilobytes. Measured with CPython: 12.0 bytes per value for random order, 8.0 for sorted input. If the values are first converted to a new list of floats, that list is the caller's and comes on top.
- **The type:** quantile_type(value, call) turns the R value a user gave into the int that quantile_values() wants, with the errors and refusals of quantile(). If the user gave none, the caller passes 7.
- **Refusals:** types 1 to 3 can raise NotSupported just beside a jump, and types 4 to 6, 8 and 9 just below a whole position beside an infinite observation. The probabilities 1/4, 1/2 and 3/4 never do.
