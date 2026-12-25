# Design

Written 2026-12-24 18:28:18 UTC, before any code. The sections on whole positions, names and refusals were rewritten in round 11.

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

ANSWERS.md, after round 16, point 1; rows 136 to 141. The position is rounded once to a double, r. It counts as the whole number k nearest to it if r = k, or if r is below k and r (1 + fuzz) reaches k. Everything after r is worked out in fractions.

## Ends

Ranks below 1 mean the smallest observation, ranks above n the largest. The rank is limited, not t: with type 2 and t = 1/2 the answer is x[1], while t moved to 1 would give the mean of x[1] and x[2]. If both ranks fall on the same observation, they become one pair.

## Infinite observations

A pair with weight 0 is left out (row 103), so 0 times infinity doesn't arise. With two pairs: equal infinities or one infinity give that infinity, opposite ones NaN.

## Date-times kept as a list

ANSWERS.md, after round 16, point 5; rows 105, 106, 109, 149 to 151. The six parts from sec to year become seconds since 1970 by a count of days in the Gregorian calendar; from there on it is a POSIXct.

## Names

Rewritten in round 11; rows 82, 83, 95 to 97. The percentage is the double 100 p, taken at its exact value as a decimal number.

- **Up to 99 probabilities** each text is made on its own: at most `digits` significant digits, but the part before the point is never cut, no exponent, no zeros at the end. Ties go to the even digit. If the rounding reaches the next power of ten, that power is written (95 with one digit is 100%).
- **From 100 on** the texts are made together: each percentage is rounded to `digits` significant digits, and the one that needs the most decimals sets the number for all. The same is worked out for the form with an exponent, and the narrower one is taken, without an exponent if they are equally wide.

## Refusals

What neither page, cases nor R's answers settle raises NotSupported (list in DIFFERENCES.md). What R answers with an error raises RError. All texts are our own.

## For the callers

- **Sorting:** quantile_values() sorts for itself; the order of the input doesn't matter.
- **What the input may hold:** infinities, yes. NA (None) and NaN, no: the caller takes them out first. This isn't checked. None ends in a Python TypeError, and a NaN would silently spoil the order and so the result. An empty list gives NaN for each probability.
- **The input list** isn't changed; the function sorts a copy.
- **Memory beside the input:** at most 12 bytes for each value (8 for the sorted copy, which shares the floats, and up to 4 while sorting), 32 bytes for each probability for the result, and a few kilobytes. Measured with CPython: 12.0 bytes per value for random order, 8.0 for sorted input. If the values are first converted to a new list of floats, that list is the caller's and comes on top.
- **The type:** quantile_type(value, call) turns the R value a user gave into the int that quantile_values() wants, with the errors and refusals of quantile(). If the user gave none, the caller passes 7.
- **Refusals:** quantile_values() has one, type 3 just below an even rank (row 158); it raises RError for a type that isn't 1 to 9.
