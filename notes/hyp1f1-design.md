# Real hyp1f1 (Kummer M) and hyperu (Tricomi U)

`src/runtime/hyp1f1.ts` holds the binary64 and two-word routes,
`src/runtime/hyp1f1-big.ts` the adaptive-precision fallback. Both functions
share one native loop for scalars and arrays. It works in binary64 and
rounds once when it stores a binary32 result.

## The rule

The input doubles are exact. A route returns a value and an estimate of its
relative error for that input. The first estimate below 1e-13 is taken.
Otherwise the element goes on to two words and then to exact dyadic inputs
with adaptive precision. If the last is over its limit of work, the best
earlier value is used if its estimate is below 2e-11. Else the element goes to
the kernel behind `lib/_packs/kummer_hyp1f1.py` (`engine/algo-kummer-hyp1f1`),
which also has complex x and hyp0f1. It has no limit of work; what is beyond its
range or precision raises NotImplementedError and names the element.

The estimates:

* **Sums** carry the mass sum (j+1)|t(j)|, since an error in one factor
  stays in all later terms. Divided by the result this is the cancellation.
* **Recurrences** carry the covariance of the pair they map, by the same
  matrix, plus each step's rounding. A sum of absolute values would grow
  exponentially in the oscillating regions, where the true error does not.
  The covariance's own sums can cancel, so 2^-50 times the sizes of their
  addends is added.
* **The integral** carries the size of the exponent at each node, and the
  sum over odd against even nodes. That difference is the error of the
  doubled mesh. The error of the mesh in use is about its square.
* **Derived parameters** (b-a, a-b+1, 1-b, 2-b) are pairs of words. Next to
  a pole all the information is in the low word.
* **Adaptive precision** bounds its own rounding and tail, and compares
  that with the size of the sum. Agreement of two runs is not used: two
  infinities or two zeros agree too.

They are first-order estimates with safety factors, not interval bounds.
Over 690000 corpus elements the actual error stayed below the estimate, apart
from estimates below 1e-15. Errors of one sign in many steps (a rounded 1/x,
a dropped low word) are not random and must be avoided, not estimated.

## When a series may stop

With b < 0 the terms of M fall, then grow again near j = -b. A small term
proves nothing before that. A sum stops when b + j > 0 and all later ratios
of terms are bounded below 1. Earlier only if `hump`, a bound from
log-gammas on the terms after j = -b, is negligible.

## M

For x < 0 use exp(x) M(b-a, b, -x). The exponentials combine as exponents.

1. x > 28 and |1-a| |b-a| < 5x: DLMF 13.7.1. The recessive part is not
   computed. A bound on it enters the error.
2. a = -n, b > 0: Laguerre recurrence on values and differences.
3. Taylor series, one word and then two.
4. a < 0 or b < 0: two-word series for M and x M' at b + n, where it has
   little cancellation, then down in b. M/Gamma(b) is recessive for growing
   b, so this direction is stable. n = max(1-b, x + 1.2 sqrt(-ax) - b,
   -ax/13 - b), and once more from a higher start in two words if needed.
5. If n is above 2000: Taylor steps along x for Kummer's equation, in two
   words. For b > 0 no other solution grows faster than M.
6. Adaptive precision.

## U

c = a-b+1. Kummer's reflection x^(1-b) U(c, 2-b, x) exchanges a and c.

1. a or c a nonpositive integer: the terminating sum 2F0(a, c; ; -1/x) x^-a,
   which never divides by b+j. If it cancels, the recurrence in a from the
   exact start 1, in one word and then two, then exact inputs.
2. x > 25 and |ac| < 4x + 40: the same series, DLMF 13.7.3. For real x > 0
   the remainder is below the first omitted term once a+j, c+j > 0.
3. x <= 1, b not an integer: DLMF 13.2.42.
4. a > 0 or c > 0: the integral DLMF 13.4.4 for the positive one, with no
   recurrence. The variable is log t, the rule is trapezoidal.
5. a < 0 and c < 0: take b >= 1 by reflection, start the integral at a + n
   in (0, 1) and step down in a. If b > max(2, x), do so at a smaller b and
   then raise b.
6. DLMF 13.2.42 in adaptive precision. An integer b is replaced by
   b +- 2^-h, h >= 80. The two values must agree and their mean is used.

For a subnormal or nearly subnormal a < 0, U - 1 is taken from 2^200 a and
scaled back: it is linear in a there, and the first step of the recurrence
would multiply by a and lose its digits.

At x = 0 with a large b the quotient of two gammas is (1-b)^-a or
(-1)^n b^n with one correction (DLMF 5.11.13). The logarithms of the gammas
would cancel. An estimate that is too large refuses the element here too.
Whether a - b + 1 is an integer <= 0, so that the value is 0, is decided from
the fractions of a and b: past 2^53 such an integer need not be a double. If
it is within the third word of an integer, the value is infinite, and that
word gives the sign.

## Work

One element of adaptive precision may cost 150000 units, a unit being one
term at 64 bits, about 0.1 microseconds. The recurrences for U may take
300000 steps. The slowest elements seen take about 45 ms. The array loop polls for
an interrupt after every slow element, after 50000 steps of the long loops,
which the long routes count, and every 1024 elements.

## Conventions

M(0, b, x) = 1 for every b. M is +inf at a nonpositive integer b, unless a is
a nonpositive integer >= b. Then the sum ends first. U is NaN for x < 0.
If one argument is infinite, or x = 0 for U, the value is the limit if there
is one and NaN if not. With two infinite arguments it is NaN.

SciPy 1.18.1 differs. It gives +inf for M(-1, b, inf), b > 0, where the limit
is -inf. It does not return for M(.5, 2, inf) and 16 similar points. It has
the wrong sign for M(-.5, 2, 800) = -inf. It gives +inf for U(-3, 2, 0) = -24
and NaN for U(.5, 2, inf) = 0.

## Reproduction

After building, with CPython, SciPy, mpmath and python-flint (whose balls
serve only as a reference):

```sh
python3 notes/hyp1f1/check.py 220000   # corpus, reference, comparison
node dist/src/cli.js notes/hyp1f1/bench.py
node notes/hyp1f1/mutants.mjs
```
