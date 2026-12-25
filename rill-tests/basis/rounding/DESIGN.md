# Design (written 2026-12-24 21:24:48 UTC, before the code; sections 2, 4 and 5 and the last one changed in round 2, section 5 again in round 3; sections 1, 2, 3, 4, 5 and the classes in round 4; section 5, the classes and complex signif in round 5; data frames in rounds 6 and 7, see CHANGES.md)

One module, `edges.py`, four independent parts over a few exact helpers. A result is defined first as an exact
rational (or a real number known to 45+ digits) and is made a double by one rounding. Fast paths exist only
where a derivation shows they give the same double.

## Helpers
* `quotient(n, d)`: whole numbers n, d > 0 -> nearest double; too large -> signed Inf; exact zero -> +0.
* `bind`: the argument pairs of a call -> a dict. `shape_*`: attributes of a result.
* Missing: None is NA, NaN is NaN. A complex value is None (NA_complex_) or a Python complex. A complex number with NA in *one* part
  has no form in the interface given; see QUESTIONS.md.

## 1. round(x, digits)
Let p = the whole number of places and q = 10^-p. For finite x >= 0 (negative: mirror image) let k = floor(x/q), L and H the doubles nearest to
kq and (k+1)q. Result: L or H, whichever multiple is nearer to x; at equal distance the one with even k.
Ties before the point are looked at on the multiples themselves, then the winner is rounded once (R47, R48). Below -308 places everything is a zero with the sign of x.
* Fast path, |p| <= 22 and y = x*10^p < 2^49: 10^|p| is a double exactly, so y has one rounding error (relative 2^-53).
  If the fraction of y is farther than y*2^-50 + 2^-50 from 1/2 the nearer multiple is known (proof: R51), and k/10^p (or k*10^-p) is one correctly
  rounded operation on exact numbers. The margin covers the error of y and that of the two candidates; what is nearer to the middle goes to the definition.
* y >= 2^56: decimals are closer than a quarter of the spacing at x, so one of them reads back as x: result x. The same for p >= 1074, as every double
  is a multiple of 2^-1074 and so has at most 1074 places.
* Everything else: the definition in whole numbers.
Time O(n); memory O(n).

## 2. signif(x, digits)
Digits go to the nearest whole, at least 1; with more than 22 a real x stays as it is (S24). Round 16: p = digits - 1 - floor(log10(|x|)) is the place of the last figure wanted. x is scaled there by one operation of doubles, rounded to the nearest whole number
(a tie to even) and scaled back by one operation (S27). The powers of ten are a table of the nearest doubles, made once. Three edges: a power beyond the doubles is worked with in whole numbers (S28), log10 beside a
power of ten is taken as it comes (S29), and a result is never infinite (S31).
Complex: a different rule. The place comes from the shortest decimal of the larger finite part, both are rounded there as in section 1 (S25); it shares nothing with the above but the count of digits.

Round 15: the definition compares its two distances as differences of doubles, which are exact by Sterbenz' lemma where the factor 2 holds (R55), and what is under a quarter of the place is a zero at once (R56).

## 3. Complex division
(a+bi)/(c+di) = (ac+bd)/(cc+dd) + i(bc-ad)/(cc+dd) in whole numbers after taking out powers of two; each part rounded once.
Proved bound: half a unit in the last place **per part**, also for subnormal results; no intermediate overflow or underflow. Whole numbers of at
most about 8,500 bits. Special values by a small table (BASIS.md); the sign of the zero in a zero divisor's imaginary part doesn't matter (D8).

## 4. Complex powers
* Whole exponent |n| <= 1024 while the numbers stay under 2^17 bits: repeated squaring **from the left**, in Gaussian whole numbers. Reason for the order: every extra
  product is by the short base, not by a long power. As nothing is rounded, the order cannot change the result. A negative exponent inverts last, exactly.
  One rounding per part (half a unit).
* Every other finite power: exp(w log z) with 45 guard digits beyond the size of the exponent, in `decimal`; bases on an axis or diagonal
  have the angle j*pi/4 kept as a fraction, so exact zeros stay exact. Near modulus 1 the logarithm comes from the exact e = x^2+y^2-1 by a series in e/(2+e):
  cutting 1+e to the working digits first would lose e. Every single term is then right to its last working digits, and a sum that cancels is done again
  with more digits. Error under 0.5 + 2^-60 units per part.
* Infinite and NaN parts: exp(w log z) with annex G's special values (P16) for every exponent but 0 and 1; the logarithm of a finite base comes from the exact squared modulus (P22).
* Largest exponent: |w| <= 2^25. Beyond, only results the angle can't influence (0; powers of +-1 and +-i with whole exponents).

## 5. %% and %/%
The quotient is the floor of the exact quotient, the remainder x - y*floor(x/y), each rounded once (M98). The remainder takes one exact fmod() and at most one addition (M99); the quotient is read off the double x/y
if that lies between two whole numbers, else it is worked out in whole numbers (M100). No limit at which the rule changes.

Classes: `_operate` asks each operand for the class with rules of its own (`_method`) and hands both to one function per kind: factor, date, difftime, time series,
data frame, plain. A list is no operand unless a data frame or a factor stands beside it (M40). Attributes of plain operands are settled in one place, `_shape` (M28); an attribute that is NULL is none (M41).
Whether two series have the same times is settled by `_steps_ahead`: the same up to rounding, clearly not the same (error), or in between (refusal) (M111 to M114).
Two time series are cut to their common times column by column and get new attributes; names made from the call come from `CALL_OPERANDS`, which Rill has to set (M42 to M45).

Data frames (round 6) go through three steps, each a function of its own. `_beside_frame` says what each column meets: a column, a list element, the one value as it is, or a stretch of a longer vector.
The pair is worked out like any two operands (`_operate`), with all attributes. `_unpacked` turns the result into columns: whole under "AsIs", without names otherwise, a matrix into one column for each of its columns.
So nothing about attributes is decided twice, and the frame around the columns is always made new, from names, row names and class (M57 to M66).
Round 7: a list has one element or one for each column (M67). `_unpacked` also names the columns if the data frame's own name is empty or NA (M68), and `_table_columns` makes the two columns of a `table()` (M72).
`_with_frame` lets the first result with suitable names decide between an error and a value (M75). Round 14: it then counts the rows of all results, takes the greatest number, repeats what may be repeated and settles the row names (M107 to M109).
An operator works on `_Held`, which keeps its warnings; they are handed on only with a value (M105).

## 6. read_number(text) (not in Rill, see BASIS.md, "At the join")
One regular expression for the grammar. Hexadecimal: whole number m times 2^e, range tested by bit length before anything large is made, then one
rounding. Decimal: Python's float(), which rounds correctly (tested against exact fractions). O(length) for hex.

## What the rest of Rill must give
The helpers of TASK.md; dispatch on classes before these functions; matching of arguments; `reserve`.
`read_number(text, warn=None)` needs a way to warn: a function of one message.
Data frames (round, signif, and the operators with one number) and round() of a Date are done here in case Rill doesn't dispatch.

`_two_operands` no longer needs simple operands: `_operations` lists every operator outside brackets with its strength, `_last_done` finds the one done last by the table of the Syntax page (M90). The operator found must be the one that was called, else the text is refused.
A dim is read through `_extents`, which refuses anything but whole numbers.

`_table_columns` makes one factor for each dimension; `_different_names` makes valid and different names in one pass, valid ones first (M94).

## At the join
- `lib/_rill/parts/rounding/joined.py` registers `round()` and `signif()`; the four operators come from `lib/_rill/operators.py`. `/` and `^` of plain real numbers are computed by `vector_ops.py`.
- One number without attributes takes the rule kept from the last call with the same digits. `signif()` has a shorter way, S27.
- `decimal` and `fractions` are imported where they are needed, since loading them takes a quarter of a second on Rill's engine.
- **Memory.** The result is reserved by `edges.py`, what stands beside it by `lib/_rill/elementwise.py` as in `../arithmetic/DESIGN.md`; for a data frame the results of all columns. `test/rill-parts/peaks.py` measures 130 calls: each stays below its reservation, and one byte less is refused before it runs.
