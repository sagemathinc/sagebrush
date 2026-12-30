# al.c-predicates: exact signs of orient2d, orient3d, incircle, insphere

## 1. What is computed
Input: points with finite `f64` coordinates, or with `i64` coordinates. Every coordinate stands for exactly the real
number it holds. Output: the sign, an `i8` -1, 0 or 1, of a determinant of real numbers, never a rounded value of it.

| function | determinant | meaning of 1 |
|---|---|---|
| `orient2d(a,b,c)` | rows `a-c`, `b-c` | `a,b,c` turn counterclockwise |
| `orient3d(a,b,c,d)` | rows `a-d`, `b-d`, `c-d` | `a,b,c` appear clockwise seen from `d`; `(0,0,0),(1,0,0),(0,1,0),(0,0,-1)` gives 1 |
| `incircle(a,b,c,d)` | rows `(p-d, \|p-d\|^2)`, `p=a,b,c` | if `orient2d(a,b,c)=1`: `d` strictly inside the circle |
| `insphere(a,b,c,d,e)` | rows `(p-e, \|p-e\|^2)`, `p=a,b,c,d` | if `orient3d(a,b,c,d)=1`: `e` strictly inside the sphere |

0 means collinear, coplanar, cocircular, cospherical. If the first points have orientation -1 the last two signs are
reversed. If they have orientation 0 the sign of the determinant is still returned, but it says nothing about inside or
outside. Exchanging two points flips the sign (Shewchuk, section 4.2).

Also:
- `*_staged`: the sign and the stage that decided; `stages::*`: each stage alone.
- `*_i64`: the same signs for `i64` coordinates, in integers throughout; nothing is converted to `f64`.
- `*_batch`, `*_i64_batch`: one sign for each row of equally long point arrays.
- `Expansion`: exact sum, difference, product and sign of expansions (section 7).

Already in our engine: nothing of this. `engine/poly/src/l2.rs`, `engine/poly/src/l2_verify.rs` and
`engine/lfun/src/complex.rs` have a private `two_sum`, `engine/nd/src/gemm.rs` a private exact accumulator. No predicate and no public expansion arithmetic.

## 2. Errors
- NaN or infinity in any coordinate: `Err(NonFinite)`. All finite inputs give a sign.
- Batch: `LengthMismatch`; `NonFinite{row}` for the first such row; `Cancelled`; `OutOfMemory`. The callback is asked
  before the first row and then every 1024 rows. The `i64` predicates have no error.
- Expansions: `NonFinite`, `OutsideWindow`, `TooLong` (more than 2^30 components given).

## 3. Stages for `f64`
Notation: eps = 2^-53.
- **A `Filter`**: the determinant in `f64` and an error bound (section 4).
- Otherwise coordinates are tested for NaN and infinity, then against the exponent window (section 5).
- **D `Integer`**: exact integers (section 6), if some coordinate is outside the window; and also inside it when the
  integers are short, because they are then faster than expansions. With `w` the number of bit positions from the
  lowest to the highest set bit of all coordinates and `bits = deg (w+1) + 7` (deg = 2, 3, 4, 5), this is
  `bits <=` (first number when all coordinate differences to the last point are exact doubles, second when not):
  orient2d never / 127, orient3d 127 / 512, incircle 512 / 512, insphere 512 / 1536. These limits affect speed only.
- **B `Translated`**: all differences to the last point are exact doubles: expansions of the determinant of section 1.
  For orient2d two products with their error terms are compared instead.
- **C `Expansion`**: expansions of the determinants with a column of ones in the original coordinates (Shewchuk's
  expressions 6 and 8), which are equal to those of section 1.

Different from Shewchuk's program: his intermediate estimates (his B' and C) are not used, and his window is not the
limit of the input: outside it his program can return a wrong sign without notice (RESULTS.md), this one cannot.

## 4. The filter is right for every bit pattern
**Lemma F.** For each subexpression let `v` be the exact value for the given coordinates, `v~` the computed value and
`m` the computed magnitude (the same expression with absolute values and + for -, plus `G = 2^-900` wherever products
are summed). If `m` is finite, then `|v~| <= m` and `|v~ - v| <= f m`, with `f` from these rules:
- coordinate difference: `m = |v~|`, `f = eps` (a sum of doubles has no underflow error);
- product: `f = (1+eps)(f1 + f2 + f1 f2) + eps`, up to an absolute error from underflow, below;
- sum: `f = (1+eps) max(f1, f2) + eps`;
- adding `G` to `m` only: `f` times `(1+eps)`.

*Proof.* Rounding is monotone, so `|v~| <= m` passes through sums and products, and a finite `m` means that no
operation overflowed. Product: `|v1 v2 - v1~ v2~| <= (f1+f2+f1 f2) m1 m2`, `m1 m2 <= (1+eps) m`, and rounding
`v1~ v2~` adds at most `eps |v~|`; underflow adds at most `u = 2^-1075` in each of the two estimates. Sum:
`m1 + m2 <= (1+eps) m`, and rounding adds at most `eps |v~|`. Adding `G`: `m + G <= (1+eps) fl(m + G)`, so the bound
gains the reserve `f G >= 3 eps G`, about `2^-951`, while the at most four products of one sum have lost less than
`12 u < 2^-1071`. So the bound is true again after `G` is added, and no product enters a later operation before
that. QED

For the last addition `det = p + q` this gives `(1-eps)|det| > f (1+eps)^2 m` as a sufficient condition for the sign.
The code tests `|det| > K * m` in `f64`, with `K = (3+16 eps) eps`, `(7+64 eps) eps`, `(10+128 eps) eps`,
`(15+256 eps) eps`; `K * m >= 2^-952` does not underflow. `check/constants.py` evaluates the rules in rational
arithmetic and confirms that each `K` is an exact double and large enough. (Shewchuk's insphere constant is
`(16+224 eps) eps`; four terms added in pairs need one eps less.)

NaN, infinity and overflow: every coordinate difference occurs in `m` as a factor beside a nonnegative factor. An
infinite or NaN one makes that product infinite or NaN (infinity times 0 is NaN), and sums of nonnegative numbers keep
that. Then `K * m` is infinite or NaN, the comparison is false, and the filter does not decide.

The method is that of Shewchuk section 4.3 and of Bartels, Fisikopoulos and Weiser, section 3 (their underflow
protection adds `2^-1022` to each product; here one `G` per sum of products).

## 5. The exponent window of the predicates
Every coordinate is 0 or has `lo <= |v| < hi`:

| | orient2d | orient3d | incircle | insphere |
|---|---|---|---|---|
| lo | 2^-485 | 2^-306 | 2^-216 | 2^-162 |
| hi | 2^508 | 2^338 | 2^253 | 2^201 |

**Lemma W.** If all exact results of a sequence of additions, subtractions and multiplications of doubles are multiples
of 2^-1074 and all rounded results are below 2^1023 in absolute value, `f64` arithmetic gives the same results as
arithmetic with 53 bits and unbounded exponents. *Proof.* A 53-bit number that is a multiple of 2^-1074 and is not too
large is a double, so rounding chooses from the same neighbours. QED

*No underflow.* With `lo = 2^-L`, coordinates and their differences are multiples of `2^(-L-52)`, so products of up to
`deg` of them are multiples of `2^(-deg (L+52))`, and `deg (L+52) <= 1074` in each column. The halves in
TWO-PRODUCT are multiples of the lowest bit of their number, so the partial products are covered as well.
*No overflow.* TWO-SUM and TWO-PRODUCT turn `a, b` into `x, y` with `|x| + |y| <= (1+2 eps)(|a|+|b|)`, or
`(1+2 eps)|a b|`. So the absolute sum of all components never exceeds 1.01 times that of all terms of the expanded
determinant: `2, 6, 12, 72` terms of size `(2 hi)^deg`, or `6, 24, 48, 360` terms of size `hi^deg`. Inner steps of
TWO-SUM stay below 4 times that. All are below 2^1023, and so is 2^28 times any factor of a product (SPLIT).
`check/constants.py` checks both inequalities in rational arithmetic, and that `lo` cannot be halved in this argument.

*Sign.* By Lemma W, TWO-SUM (Shewchuk, Theorem 7) and TWO-PRODUCT (17, 18) are exact here. The expansion algorithms
consist of these two operations only (TWO-SUM where the paper has FAST-TWO-SUM, which gives the same numbers), so the
components of the result add up to the determinant exactly. The sign of the last component is returned only if
`|last| > (1 + 1e-10) * s`, where `s` is the rounded sum of the absolute values of the at most 5759 others. The
relative error of `s` is below 1e-12, so this proves the sign. Otherwise the call goes to stage D. That has not
happened in any case of `check/check.py`, which would report it. So the signs do not depend on any theorem about overlapping.

*Why this care.* Shewchuk's FAST-EXPANSION-SUM is not used. His Theorem 13 says that it keeps expansions strongly
nonoverlapping. For the strongly nonoverlapping inputs `2^-14 + 2^40 + 2^42` and `0x1.60a78p-12 - 0x1.f9cab2f242787p42`
it gives the adjacent components `2^-11` and `-0x1.739565e484f0ep41`, the second not a power of two, against his
definition. `check/theorem13.py` confirms this in exact arithmetic. The sum is still exact and nonoverlapping, and we
do not claim that his predicates are ever wrong because of it. We use LINEAR-EXPANSION-SUM (Appendix A, Theorem 24)
and SCALE-EXPANSION (Theorem 19), which need and give only nonoverlapping expansions.

Array lengths are checked at compile time against `m+n` and `2m`; the longest result has at most 1152 (B) and 5760 (C)
components.

orient2d, stage B: for exact products `P`, `Q` with rounded values `p`, `q` and errors `P-p`, `Q-q`: rounding is
monotone, so `p > q` implies `P > Q`; if `p = q` the sign of `P-Q` is that of `(P-p) - (Q-q)`, a difference of two
doubles, whose computed sign is right.

## 6. Integers
All coordinates are divided by the power of two of their lowest set bit, giving integers below `2^w`, `w <= 2098`.
Differences are below `2^(w+1)`, and every partial sum of the determinant below `72 * 2^(deg (w+1)) < 2^bits`, at most
2^10502. They are computed in `i128` if `bits <= 127`, else in sign-magnitude integers of 4, 8, 24, 66 or 165 64-bit
limbs on the stack, the first size that holds `bits`. No allocation.

`i64` input: differences are below 2^64, partial sums below 2^327; `i128` if all differences are below 2^63, 2^41,
2^30, 2^24 (`2 x^2`, `6 x^3`, `12 x^4`, `72 x^5` are then below 2^127), else 6 limbs.

## 7. Expansions
`Expansion` holds nonzero doubles, increasing in absolute value, nonoverlapping (Shewchuk, section 2.1: the lowest set
bit of each is above the highest set bit of the one before), each below 2^990. Zero has none. The representation is not
unique.
- `from_components(list)`: the exact sum of up to 2^30 finite doubles below 2^990, in any order, overlapping or not.
- `add`, `sub`: exact. Sums never underflow, so there is no lower limit.
- `mul`: exact. `OutsideWindow` if the largest components multiply to 2^990 or more (rounded), or if the product has a
  bit below 2^-1074. The lower limit is sharp: such a product is no sum of doubles at all.
- Any result with a component of 2^990 or more is `OutsideWindow`. The rule looks at the components, not at the sum: a sum
  just below 2^990 whose last component rounds up to 2^990 is refused too, for example `2^989 + 2^989 - 1`, although
  another expansion of it would fit.
- `sign`: that of the last component, which is larger than the sum of the others because they do not overlap.

Proof: values are exact by Lemma W and Theorems 7, 17 and 18. That results are nonoverlapping is Theorems
19 and 24. The lowest set bit of an expansion is that of its first component, and the lowest set bit of a product is the product of the lowest set bits. The absolute sums stay below 2^1021,
and 4 times that inside TWO-SUM below 2^1023: this is where the 2^30 numbers of `from_components` come from.
Length: components occupy different bit positions, so factors with `m` and `n` components and a product inside the
window have `m + n <= 2067`. `mul` takes O(min(m,n)(m+n)) operations, a few million at most, so it has no cancel check.

## 8. Cost
A: 10, 36, 45 and 126 additions, subtractions and multiplications. The other stages take constant time, except that D grows
with the square of the exponent range, at most 165 limbs. Batch: linear, `n` bytes for the result.

Stack: everything but `Expansion` works on the stack. Measured on x86-64, for a whole thread: insphere stage C runs in
224 KiB in an optimised build and in 320 KiB in a debug build (not in 192 and 256); insphere on the longest integers in 64 and
128 KiB. Rust's default of 2 MiB for a new thread is ample; give a thread with a smaller stack at least 512 KiB, because a
stack overflow ends the program and can't be caught. `tests/fixed.rs` runs both in a thread of 1 MiB.

## 9. Assumptions, and what is not proved
- IEEE 754 binary64, rounding to nearest even, subnormals not flushed. Rust promises this on its usual targets and
  never contracts `a*b+c` into a fused operation, and the code calls no fused operation. 32-bit x86 without SSE2 (x87)
  is not supported. A program that changes the rounding mode or sets flush-to-zero breaks the assumption.
- Shewchuk's theorems are cited, not proved again. The predicates need 7, 17 and 18; `Expansion` also 19 and 24. As one
  theorem of the paper has a counterexample, `check/check.py` tests every expansion for overlaps. The code has no machine-checked proof; it was tested against
  independent integers (RESULTS.md).
- The filter constants are sufficient, not claimed smallest.
