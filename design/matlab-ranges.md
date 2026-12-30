# Ranges a:d:b in the MATLAB layer

How lib/_matlab_colon.py counts and computes the elements of a range whose start or step isn't whole, and why.

## 1. Pages and papers

- MathWorks, `colon`: https://www.mathworks.com/help/matlab/ref/double.colon.html.
  Read in short quotations, not the whole page. It settles:
  - the elements are "roughly equal to [j,j+i,j+2*i,...,j+m*i] where m = fix((k-j)/i)";
  - empty when i == 0, when i > 0 and j > k, when i < 0 and j < k;
  - "k is the last value in the vector only when the increment lines up to exactly
    land on k"; `0:0.3:1` does not include 1;
  - for an i that is not whole, "floating point arithmetic plays a role in
    determining whether colon includes the endpoint k". No rule is given.
- MathWorks, Creating and concatenating matrices:
  https://www.mathworks.com/help/matlab/math/creating-and-concatenating-matrices.html :
  the sequence ends "at the last value it can reach before exceeding the range";
  `1:0.2:2.1` ends at 2.0.
- MathWorks, Floating-point numbers:
  https://www.mathworks.com/help/matlab/matlab_prog/floating-point-numbers.html :
  spacing eps(x), the ranges of double and single; most decimals can't be stored.
- MathWorks, `linspace`: https://www.mathworks.com/help/matlab/ref/double.linspace.html :
  the spacing of n points is (x2-x1)/(n-1), the usual way to compute a step.

Printed results that show, or could show, the last digits of a range. Read in
excerpts; `test/matlab_colon_cases.py` (`pages`) runs those marked *.

| page (https://www.mathworks.com/help/...) | printed | what it settles |
|---|---|---|
| matlab/ref/find.html * | y = 0:0.1:1; find(y==0.3) is "1x0 empty double row vector"; find(abs(y-0.3)<0.001) is 4 | element 4 is not the double 0.3. **The reason for the choice in 2.4** |
| matlab/ref/double.colon.html * | 0:0.1:1 to 4 decimals, 11 elements; 10:-2:0; 0:0.3:1 without 1 | form j+m*i, counts |
| matlab/ref/for.html * | for v = 1.0:-0.2:0.0, disp(v): 1, 0.8000, ..., 0.2000, 0 | the last value is shown as 0. As stored, 1-5*0.2 is -5.6e-17 exactly (0 if the product is rounded first) |
| matlab/ref/isuniform.html * | isuniform([0:1/3:1]) is 1, tolerance 4*eps(max(abs(v))) | spacing within 4 eps; 4 elements |
| matlab/math/creating-and-concatenating-matrices.html * | 1:0.2:2.1 ends at 2.0; -2.5:2.5 | counts |
| symbolic/sym.colon.html * | 1/2:7/2 is 0.5 1.5 2.5 3.5 | nothing on last digits |
| matlab/ref/ismembertol.html | uses 0:.2:1, prints only that all 6 rows match within 0.1 | nothing on last digits |
| matlab/ref/double.diff.html, double.sin.html | ranges with steps 0.001 and 0.01, only plotted | nothing |
| matlab/ref/single.html | single(1):single(9):flintmax('single')+2 may differ in generated code; no values | nothing |
| simulink/ug/expected-differences-in-behavior-after-compiling-your-matlab-code.html | generated code counts iterations by "a different algorithm" | nothing on the rule |
| fixedpoint/ref/embedded.fi.colon.html | whole steps only; m = fix((k-j)/i) again | nothing on last digits |
| matlab/ref/double.eq.html, double.ismember.html, double.unique.html, uniquetol.html, double.linspace.html, double.mod.html, matlab/matlab_prog/floating-point-numbers.html | no range with a decimal step | nothing |

double.gradient.html answers 404. No page with `format long` output of a decimal range was
found. The search isn't a complete reading of the documentation.

## 2. Sagebrush's own rule

Neither the tolerance nor the way an element is computed is on a page. Both are ours.

Notation: a, d, b are the floating-point numbers; A, D, B the numbers meant;
u = 2^-53 (single 2^-24); h(v) = half the spacing of floating-point numbers at v.

Sections 2.1 to 2.3 are for whole numbers and decimals of at most 15 digits (6 in single),
called short below, and for whole steps. Section 2.7 has the numbers that were computed.

### 2.1 The errors

Rounding to nearest gives |a-A| <= h(a), |d-D| <= h(d), |b-B| <= h(b), and h(v) <= u|v|
for normal v. For a decimal of at most 15 (6) digits that is stored exactly (0.5, 1.5, 0.375),
h(v) = 0: it is the number written. For a whole v with |v| <= 2^53 (single 2^24) we take h(v) = 0: a person who
wrote 3 meant 3. (Only a decimal of 16 digits or more, 2.99999999999999999, rounds to a
whole number it isn't.)

Element N is a + N d. It inherits the error of a once and that of d N times, always the
same one, so the errors add up linearly and don't average out. How far it lies past b,
compared with the truth:

    x(N) = (a + N d) - b          X(N) = (A + N D) - B          (signs turned if d < 0)
    |x(N) - X(N)| <= h(a) + h(b) + N h(d) =: T1(N)

The module computes x(N) in whole multiples of 2^-1075, without rounding, so nothing
else enters.

Steps are often computed, d = (b-a)/n. Then a and b stand for themselves, b-a is rounded
with error s, the quotient with at most h(d), and so |x(n)| <= s + n h(d) =: T2(n).
s is computed exactly. With d whole, T2 is not used.

The two are alternatives, so the tolerance is the larger, not the sum:

    T(N) = max(h(a) + h(b), s) + N h(d)

(One exception: in single, s supposes that b-a was computed in single.)

### 2.2 The count

N0 = floor((b-a)/d), exact. Element N0+1 is the first past b. It counts as b itself if

    x(N0+1) <= T(N0+1)   and   x(N0+1) < |d|/2.

**No expected element is dropped.** If N is expected, X(N) <= 0, then x(N) <= T(N). As
long as T(N) < |d|/2, this gives N <= N0+1 and, if N = N0+1, both conditions. The same
holds for the step computed as (b-a)/n, with X(n) = 0.

**No element is added.** Let A, D, B be whole multiples of g = 10^-p. If N is not
expected, X(N) > 0, so X(N) >= g and x(N) >= g - T1(N) >= g - T(N). This is more than T(N),
and N is refused, as soon as

    2 T(N) < g.                                                           (*)

This also gives T(N) < g/2 <= |d|/2, the condition above. Under (*) the count is exact.

**When (*) holds.** Let M be the largest of |A|, |B| and |A + N D|, N the first element
past the end. Then h(a) + h(b) <= 2uM, s <= u|b-a| <= 2uM, N h(d) <= u N|d| <= 2uM (up to
factors 1 + O(u)), so 2T <= 8uM(1 + O(u)) = 8.9e-16 M, in single 4.8e-7 M. So:

> If all numbers of the range, and the next one, have at most 15 digits (in single 6),
> counted on the grid of the last decimal in use, the count is that of the decimals.

15 and 6 are just the digits a double and a single hold in any case. This is the
statement for the documentation; `test/matlab_colon_cases.py count` and `test/matlab_colon_cases.py single` test it.
It supposes normal numbers, not subnormal ones.

### 2.3 Where it can't tell

- **Beyond 15 (6) digits.** An end short of an element by less than 2T can't be told from
  the element: it may be taken for it, or not.
- **T >= |d|/2**: so many steps, or steps so small beside a and b, that the error of the
  position is as large as a step. The limit |d|/2 then decides: b belongs to the nearest
  element, and at most one is added. An expected element may be missing: in single,
  `0:0.1:1e7` (d is off by 1.5e-9, times 1e8 steps is more than a step) has
  100000000 elements, not 100000001.
- **Subnormal numbers** have few digits; the same limit |d|/2 decides.
- **Whole numbers above 2^53 (2^24)** may be rounded or not. If a, d and b are all whole and
  d is known exactly (up to 2^53 (2^24), or a short decimal stored exactly, like 1e20),
  the ends are taken as exact, so the count is floor((b-a)/d) + 1 of the numbers as stored,
  and the last element is not moved to b. This is our choice, following fix((k-j)/i).
  Exceptions: an end that is a short decimal not stored exactly (1e23) keeps its h, for the
  15-digit promise. A larger step that isn't known exactly keeps h too: 0:1e20/3:1e20 is
  a computed step and has 4 elements, the last one b.
- **Numbers that were computed**: section 2.7. `0:0.1:1-eps` is the case to know.

### 2.4 The value of element k

**Element k is fl(a + fl(k d))**: the product rounded, then the sum, in double. Element 0 is
a. If the last element lands on b by the count's rule, it is b.

The doubles nearest the decimals a + k d would give element 4 of 0:0.1:1 as the double 0.3. **MathWorks'
page of `find` contradicts that**: find(y==0.3) is empty there. 3*0.1 is 0.30000000000000004.

What the pages settle: the `colon` page gives the elements as j+m*i, "roughly"; `find`
excludes the nearest double to the decimal at one place. What they don't settle: which
of the ways that agree with both is meant. The choice among them is **Sagebrush's own**:

| way | find page | for 0:0.1:0.3 etc. |
|---|---|---|
| the decimals A + k D | contradicts | |
| adding d again and again | agrees (0.30000000000000004) | the errors of all additions add up |
| a + (k (b-a))/N, the quotient taken last | contradicts: 3*(1-0)/10 is 0.3 | not the form j+m*i |
| a + k ((b-a)/N), the quotient rounded first | agrees: 3*(1/10) is 0.30000000000000004 | not the form j+m*i |
| a + k d exactly, rounded once | agrees (a tie, to even) | -1:0.1:1 has 5.6e-17 instead of 0 |
| fl(a + fl(k d)) | agrees | -1:0.1:1 has 0; it is what typing a+k*d gives |

The last is the page's formula as anyone can type it, so y(k+1) == a+k*d holds, apart
from the last element. Its error against A + k D is at most h(a) + k h(d) + h(kd) + h(x): about k h(d)
for long ranges. That is the price of agreeing with the page.

The end element: the pages say k is the last value when the increment "lines up to exactly
land on k", and `for` shows 0 at the end of 1.0:-0.2:0.0. So where the count says that the last
element is b, it is b itself, bit for bit. If it doesn't land on b, it is fl(a + fl(N d)).

**Whole a and d: the exact value of a + k d, rounded once**, whatever the size of k d. k d can
need more than 53 bits though a + k d doesn't (a and b of opposite signs). Whether that can
happen is decided in whole numbers: with d = d' 2^t, d' odd, all k d are doubles if N |d'| <= 2^53.
The rounded product N*|d| would not do: it misses N |d| = 2^53 + 1, and
-9007199254740991:3002399751580331:3 would end at 1, not 2.

In single, whole values above 2^53 would be rounded twice, to double here and to single by
the caller, which can differ from rounding once. If such a sum may not be a double, `element`
and `array` return the value already rounded to single, once; the caller's rounding leaves
it alone. Values up to 2^53 are doubles, so the single limit 2^24 needs nothing more here.

If k d overflows for other a and d, both terms are halved and the sum doubled.

In single the caller rounds these doubles to single.

### 2.5 Monotonic, never past b

Rounding keeps order, so fl(k d) and fl(a + fl(k d)) don't decrease (d > 0). An element before the
last lies more than |d|/2 before b, but when d is smaller than the spacing at a its rounding
could pass b; every element is therefore limited to b, which keeps the order. The last element
within T is replaced by b. Ordered means "not decreasing": steps smaller than the spacing
at a give equal neighbours. All this survives the caller's rounding to single.

### 2.6 `array` equals `element`

The same operations in the same order, in blocks of 32768 in the result itself. Whole ranges
that need it are computed after dividing a and d by their common power of 2, each block from
its own first element A, a whole number: A + k d in doubles, where A and all k d are doubles, so
that the sum is the one rounding (in single, where the sums are doubles too); else one by one.

### 2.7 Numbers that were computed

A number v that is neither whole nor short was evidently not typed as a short decimal: it is
the result of a computation (0.7-0.4, 1-0.9, 3*0.1, (b-a)/n), or a number with more digits.
Its error can be more than h(v).

**A chain of k operations.** Let v come from k operations + - * /, so from at most k+1
numbers, each of them rounded once. Let every quantity that is added or subtracted, and
every result on the way, have at most the size S; inside a product or quotient sizes are
measured relative to v. A sum or difference passes on the errors of its operands
unchanged, a product or quotient adds the relative errors, and every operation adds one
rounding. So, to first order, there are k+1 errors from the numbers and k from the
operations, each at most uS:

    |v - V| <= (2k+1) u S.

S isn't known afterwards; only |v| is. We allow for **k = 3 operations on sizes up to
S = 2|v|**: 7 * 2 = 14, rounded up to 16 for the terms of higher order:

    E(v) = 16 u |v|        (relative 1.8e-15; in single 9.5e-7)

The same E covers one subtraction of two rounded numbers up to about 8 times the result,
or 16 times if one of them is exact (1.1-1, 1-0.9).

**The rule.** If d is not whole, and a, d or b is neither whole nor short, element N0+1
counts as b also if

    x <= max(E'(a) + E'(b), s) + (N0+1) E'(d)   and   x <= |d|/10^4,

E'(v) = E(v) for the computed ones, h(v) for the others. For a whole step the strict rule
stays: the page lets floating point decide only for steps that are not whole, and gives
m = fix((b-a)/d). So `0:1:4.35*100`, with b = 434.99999999999994, ends at 434.

- An expected element isn't dropped, by the argument of 2.2 with E' for h, as long as its
  gap to b is at most |d|/10^4 (section 2.8).
- If all three are short, nothing changes: the 15 (6) digits of 2.2 hold as before.
- An element is added only if b lies within 16u(|a| + |b| + (N0+1)|d|) <= 64uM = 7.1e-15 M
  (single 3.8e-6 M) of it, and within |d|/10^4. With only b computed it is
  16u|b| = 1.8e-15 |b|. If b is further off, the exact count of the doubles stands.
- b is still never passed: the added element is b itself. `0:0.1:0.7-0.4` is
  0, 0.1, 0.2, 0.29999999999999993 (the third 2*0.1).
- Only the test for adding is wider. An element just before b stays what it is, unless b
  is within the narrow T of it.

**What it can't tell.**
- **An end made smaller on purpose looks the same as a computed one.** `0:0.1:1-eps` has 11
  elements, the last one 1-eps; so has every b down to 1-8*eps. 0.7-0.4 lies relatively
  as far below 0.3 as 1-eps below 1 (2.2e-16 both), so no tolerance separates
  the two. To leave out the end, use a visible margin: `0:0.1:0.95`.
- **Cancellation hides larger errors.** If S is much larger than |v|, the error is up to
  (2k+1)uS, however small v is: 100.1-100 is off by 5.7e-15, relatively 512u. Nothing in v
  shows that. `0:0.1:100.1-100` lacks its last element.
- **Long chains**, such as adding 0.1 a thousand times, also exceed E.
- **A computed number can look short**: near 0.9 the decimals of 15 digits are 9 doubles
  apart. An error that ends on another short decimal is taken for what was typed.
  In test/matlab_colon_cases.py this is about 1 chain in 10000 (single 1 in 1000).
- **Typed numbers with 16 or 17 digits (in single 7 to 9)** count as computed.

### 2.8 An end plainly before the next element

The tolerance E alone was wrong where numbers are large beside the step.
single(1000000):single(1.5):single(1000001.375) got a second element: 1000001.375 has more
than 6 digits, so it counted as computed, with E = 0.95, and the gap to 1000001.5 is
0.125. All three are exact in single, and fix((k-j)/i) = 0: one element. In double,
1e15:1.5:1e15+1.375 did the same.

Two conditions repair it:

1. The tolerance for computed numbers holds only if x <= |d|/10^4.
2. If d is stored exactly (whole, or a short decimal like 1.5) and a or b is not short, the
   rounding tolerance of 2.1 too holds only if x <= |d|/10^4. The step then adds no
   error, so the page's formula is off only by the errors of a and b.

If d is not exact (0.1), x may be anything up to T and |d|/2, as before: N h(d) can really be that much.

**Proved** (for normal numbers):
- all numbers short, up to 15 (6) digits on the grid: the count is that of the decimals
  (2.2). Neither condition touches this case. single(0):single(0.1):single(1) has 11;
- if a and d are stored exactly and the count adds an element at b, then b is the nearest
  float to that element, or lies within |d|/10^4 of it. For x > |d|/10^4 only 2.1 with all short
  is left, where T = h(b): b is within half a unit of the element;
- b is never passed.

**Choice**: the number 10^4. An end that stops short on purpose is written like 0.99 or
0.999 of a step; computed ends miss by some u*|b|/|d| of a step. No page gives a number.
Consequences:
- 0:0.1:1-eps still has 11 elements: its gap is 2e-15 of a step;
- a computed end whose error exceeds |d|/10^4 is taken at its word, and the element is
  missing. That needs |b|/|d| above about 10^11 in double, but only about 10^2 to 10^3 in
  single. In test/matlab_colon_cases.py, `chains1` skips these cases, about a quarter of all it makes.

## 3. What the pages leave open, and what the code does

- Whether b is included for steps that aren't whole, and the last digits: section 2.
- An end 1-eps, made smaller on purpose: included as the last element, section 2.7.
- NaN: not mentioned. An error, except with d = 0, which the page calls empty.
- Infinite: not mentioned. The conditions for empty ranges are applied first
  (`5:1:-Inf`, `Inf:5` are empty). An infinite d between finite ends gives a alone, since
  m = fix((b-a)/d) = 0. An infinite start or end otherwise: "Maximum variable size allowed
  by the program is exceeded." Inf-Inf and Inf/Inf: an error that the number of elements
  is undefined. Those are our readings.
- An a past b by one rounding is empty, as the page says; no tolerance there.
- The page says 0:0.3:1 leaves out 1, and so it does.
- `array` gives the message on the variable size if numpy can't get the memory. The
  caller should compare `plan(...).n` with its own limit first.
