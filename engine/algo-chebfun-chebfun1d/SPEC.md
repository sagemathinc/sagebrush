# nu.app-chebfun1d: adaptive Chebyshev approximation on an interval, with calculus

## 0. What already exists
Nothing in `engine/` or `lib/` does this. Searches for colleague, chebfun, Clenshaw, DCT, FFT and Hessenberg QR
over f64 found only one fixed Chebyshev table (`engine/primes/src/li_cheb.rs`) and Python layers
(`lib/numpy/polynomial/chebyshev.py`, fixed degree, no adaptivity). The pack uses std only.

## 1. Objects
A `Cheb<S>` (S = `f64` or `C64`) is a list of adjacent pieces. A piece is an interval [a,b] and coefficients
c_0..c_n, meaning p(x) = sum_{k=0}^n c_k T_k(t), t = (2x-a-b)/(b-a). **c_0 is not halved.**
Notation: u = 2^-53; S(c) = sum |c_k|; hs = max(|a|,|b|) of the piece in question.
At an interior breakpoint the value is that of the piece on the right.

## 2. Construction, `build`
Input: a callback `f(&[f64], &mut [S])`, a < b finite, `Options`:

| option | default | allowed |
|---|---|---|
| `eps` | 2^-52 | [2^-52, 1) |
| `max_len` (coefficients per piece) | 65537 | 17 .. 2^30+1 |
| `breakpoints` | none | increasing, strictly inside; neighbours x < y (ends included) at least 2^-40 max(abs x, abs y) apart, and 2^-299 of the size of the domain |
| `split` | off | on, off |
| `max_pieces` | 1000 | more than there are breakpoints |

For N = 16, 32, 64, ... with N+1 <= `max_len`:
1. sample at x(cos(pi j/N)); old samples are reused, also those of step 5; x(t) = a(1-t)/2 + b(1+t)/2, clamped to [a,b];
2. c_k = (2/N) sum'' f_j cos(pi j k/N), first and last term halved, and c_0, c_N halved again (a DCT-I by FFT);
3. chopping rule of Aurentz and Trefethen, Section 4 (`standard_chop`): envelope; plateau with their two constants (length 1.25j+5, height
   3(1-log e/log tol)); chop just before the lowest point under a line that falls by tol^(1/3). The text leaves two things open. Here the line runs
   from the first coefficient to the end of the plateau, and envelope values below tol/100 count as tol/100, so at most about two digits past the
   tolerance are kept. `standard_chop` cuts nothing from fewer than 17 coefficients (`build` never has fewer). The tolerance is tol = eps * vglobal/vlocal (their Section 8.1), where v is the largest |f| sampled;
4. if a plateau was found, the chopped p must fit f at **all N+1 samples** and at the two fixed points t = 2 {k (sqrt 5 - 1)/2} - 1, k = 1, 2 ({} is the
   fractional part): |p-f| <= (64 + g) eps vglobal + 8u h |p'(x)| + min(20 m, 1024 * 2^-52 vglobal + 8u h max|p'|), with h = hs of the piece, m the median over
   the samples of the size of the dropped part, the maximum over the samples, and g = 0.02 n/ln(100/eps) for n coefficients kept (about twice what a geometrically
   decaying series leaves). At the samples, |p-f| is computed as the size of the dropped part. The second term is the effect of rounding x. The third lets
   noise of the callback pass, up to about 2.3e-13 of the largest |f|, and noise from the rounding of x; a function with more noise needs a larger `eps`.
   Interior breakpoints are only known up to rounding, so at points within 64 * 2^-52 max(|e|,b-a) of an interior breakpoint e the error may also be larger by
   twice that distance times the steeper slope of f beside e;
5. if N < 256, p must fit f in the same sense at all points of the grid N = 256 (also when `max_len` is smaller). A kink or a pair of kinks between the
   samples of a coarse grid is seen here, unless it falls between those points too (5).

If the chopped p of step 3 fails step 4 or 5, one longer cut is tried on the same grid: the smallest number of coefficients, at most (N+1)/2, such that the
absolute sum of the others is <= 32 eps vglobal. It must pass steps 4 and 5 too. Without it, a constant with a small smooth tail, such as tanh(11x) on [1.3,7.5],
was never resolved: the plateau rule keeps one coefficient on every grid.

The plateau rule alone isn't enough: it accepts a flat stretch as high as tol^(2/3), about 4e-11, which a weak kink reaches early.

If no N is accepted and hs > b-a on this piece, the stored coefficients are tried once more with a looser tolerance, because rounding x alone perturbs f.
This is skipped for eps >= 2^-26. With w = the largest |f - f(b)| sampled on the piece and d = min(eps hs/(b-a), 2^-26) w, the tolerance is max(eps vglobal, d)/vlocal, and the last two
terms of step 4 together may be at most 256 d. The tolerance used is stored in the piece (`tol`). So the error at the samples of an accepted piece
is known to be small in this sense; between them it isn't (5). A weak kink or jump whose effect at the samples is below these limits is accepted without a breakpoint.

The result is `Outcome::Resolved(p)` or `Outcome::Unresolved(p)`; the second carries the best attempt, and the caller must
name the case to get at it, so an unresolved result is never silent.

**Interior breakpoints.** Endpoint samples at an interior breakpoint e are taken at e -+ 2^-51 hs (hs of that piece), inside the piece, so that a jump
at e doesn't put the wrong one-sided value into the data.

**Splitting** (Pachon, Platte, Trefethen, Section 2). A piece that isn't resolved with 129 samples is split at an edge found by
finite differences of orders 1 to 4 on shrinking grids; a jump is located by bisection, also if f takes a value between the one-sided ones at the jump itself. An edge near an end of the piece looks like one of lower
order on a coarse grid (a kink like a jump); if the difference shrinks during the bisection, or the estimates stop growing, the search starts again on
the interval reached, at most 4 times. Without an edge the piece is halved; an edge
within max(1e-14 (b-a), 2^-39 hs) of an end is replaced by the point at 1 % of the width. After three cuts in a row that each took less than
2 % off, the piece is halved, so the splitting makes progress whatever the edge finder says. Afterwards every automatic breakpoint is removed again if
one piece with 129 samples resolves both sides. A piece narrower than 2^-38 hs, or than about
2^-292 of the size of the domain, isn't split any more, and neither is any piece once `max_pieces` is reached: result `Unresolved`. Next to 0 pieces can be very short, which is how sqrt(x)
on [0,1] is resolved (shortest piece about 7e-24). x^0.1 on [0,1] isn't: it would need pieces near 1e-160.
An edge that isn't a number with few bits is located only up to rounding: all kinks of max(sin(wx),0.3) on [0,1], w = 1..200, were found within
100 units of 2^-52 x (tested in `round2`). A weak kink is located less well: for sin(x) + 1e-7 abs(x-0.3) the breakpoint was 3.5e-8 off. |x-e|^(1/2) with e != 0 isn't resolved, since the pieces beside e can't get short enough.

## 3. Operations
| name | meaning |
|---|---|
| `eval`, `eval_many` | Clenshaw's recurrence. Outside [a,b]: error. `Overflow` if a partial sum overflows, also when the exact value is in range |
| `eval_bound` (real) | value and a proved bound for its rounding error as a function of the rounded t (4.1); `Overflow` if one of them isn't finite |
| `add`, `sub`, `mul`, `scale` | on the union of the breakpoints. Of breakpoints closer than 2^-40 max(abs x, abs y) (or than 2^-299 of the size of the domain) only the leftmost stays, and none that close to the right end; the operand that loses its breakpoint is moved by up to that distance (sin with a breakpoint at 0.85 plus cos with one 5e-13 beside it: error 4e-13). Trailing coefficients whose absolute sum is <= 2^-52 times the scale of the operation are dropped. Scale: S(p)+S(q) for sums, S(p)S(q) for products |
| `compose(h)` | `build` of h(p(x)) with the breakpoints of p; those in the options may be unsorted here and are merged with them; one that is too close to a breakpoint of p, or to a smaller one in the options, is left out; `max_pieces` is raised to their number if it is smaller |
| `integral` | sum over pieces of (b-a)/2 * 2 * sum_{k even} c_k/(1-k^2), with the k = 0 term 2c_0 |
| `antiderivative` | continuous, 0 at a |
| `derivative` | piece by piece; jumps between pieces give no delta |
| `roots` (real, complex) | 3.1 |
| `max`, `min` (real) | (x, value) |
| `norm1`, `norm2`, `norm_inf` | of the piecewise polynomial. Complex `norm1` integrates an adaptive approximation of abs(p) |
| `cheb_to_monomial`, `monomial_to_cheb` | in the variable t of [-1,1], with an error bound (4.4) |
| `cheb_to_legendre`, `legendre_to_cheb` | O(n^2), closed connection coefficients |

### 3.1 Roots
The roots are those of the piecewise polynomial p, not of f, except that at breakpoints the errors of p are taken into account (below). Work is per piece in t:
- subdivide until the degree is <= 50. Restriction is by resampling; trailing coefficients are dropped up to the larger of 4u S(p) and
  (2/N) sqrt(sum B_j^2), B_j the bound 4.1 at the N+1 samples. The second is the size of the noise if the errors are independent; without it noise is kept as degree
  near +-1, where for T_n the bound B is about n times larger than in the middle. This only affects where roots are looked for: they are polished and tested on the full p. Then take the eigenvalues of the colleague matrix (Hessenberg QR
  after balancing) with real part in [-1.01,1.01] and imaginary part at most 0.01 in the leaf's variable; polish each by at most 4 Newton steps on the full p; a step that doesn't reduce |p| is refused.
  A zero just outside the piece, by no more than the rounding of x (4 units of 2^-52 hs), is reported at the end;
- roots of even order: there Newton's method for p can stop while |p| is still above its rounding noise, because the eigenvalues of a double root are off by about the square root of
  their backward error. So from every eigenvalue that the last step refused, and from every sample where |p| is less than at both neighbours of the same sign, the nearest point with
  least |p| between the neighbouring samples is computed (Newton for p', with bisection). If p is numerically zero there (next item), it is a root; if p has the other sign there, the two roots beside it
  are found by the sign changes; otherwise p has no root there;
- define delta(t) = 4B(t) + 2 tol V, with B the bound of 4.1, V = max |c_k| and tol that of the piece. Where |p| <= delta, p is "numerically zero";
- successive computed roots between which p stays numerically zero (three points tested per gap) form one `RootCluster`
  {x, lo, hi, count, certified, flat}. If one leaf saw several members, x is the mean of its eigenvalues before polishing. `count` is the
  largest number of members seen by one leaf, plus 1 if its parity disagrees with the signs of p on both sides. It estimates the
  multiplicity and isn't proved. Only a certified [lo,hi] encloses a root; otherwise it is the extent of the computed values, and a root of p can lie outside. Stretches where p is numerically zero
  at three or more successive sample points are clusters too, with a wide [lo,hi] and `flat` set, count 0. A certified cluster can have an even count: its
  bracket holds a sign change, so an odd number of roots, and the count was raised because of the signs further out. lo <= x <= hi always. Neighbouring roots that differ in t can have the same x
  (3 pairs of the 400 roots of T_400 on [1, 1+2e-12]);
- each leaf is also sampled at Chebyshev points (at least 2 deg+1). A sign change between samples with no cluster in between is resolved by bisection.

**Breakpoints.** Each piece has its own error, so a simple zero of a smooth f at a breakpoint e can be a root of both neighbours or of neither. Every piece
carries an estimate `err` of its error (from `build`: what step 4 allows without the rounding of x; carried through the operations, for the derivative with
Markov's factor n^2). It is not a bound. Let J be the sum over both sides of err + 32u hs |p'(e)|. If both one-sided values at e are at most J:
- if they have opposite signs and neither piece has a root next to e, e is reported with count 1, not certified. The same if both values
  are zero up to the rounding of x and of e;
- roots of both pieces next to e, with |p| <= J in between, become one cluster if the signs at e are opposite, or if one of them is an uncertified one that reaches e.
  Otherwise they are joined only if both are within 16 * 2^-52 hs of e (hs of their own piece) and p is numerically zero in between. `count` is the larger one,
  plus 1 if its parity disagrees with the signs on both sides and e isn't a kink. The joined cluster is certified only if one of the two was and the signs at the new lo and hi are proved opposite.

If a one-sided value is larger than J, a sign change at e is a jump and not a root. If it is the right one, which is p(e), a zero of the left piece at e is no root either: it is left out if it
isn't certified and is less than 2^-40 hs before e, taken for a cluster as the mean of its eigenvalues before polishing. So a true jump smaller than J (for `build` about 3e-14 of the largest |f|, up to 5e-13 if f is noisy, plus the slope term) is
reported as a root. After a derivative J is far larger, most of all on short pieces: the derivative of sqrt(abs(x)), split at 0, jumps there from about -5e9 to 5e9, and 0 is reported with count 1, not certified. After `compose`, J doesn't know the error of the inner p beyond the rounding of x, so a zero at a breakpoint can still be lost there if h cancels a large part of p.

**A double zero of f needn't be a root of p.** p differs from f by its approximation error, so near a double zero of f it can have two simple roots, one cluster with count 2, or none, and then
`roots` reports none; `min` or `max` shows the small value there. This is rare on intervals near 0 (1 of 7500 functions on [-1,1], [0,1] and [2,5]) but common far from 0, where the rounding of x alone moves f:
on [100,101], 941 of 2500. The same holds for zeros of higher even order, and for a zero of f at an end of the domain (sqrt(x) at 0 is an example).
Zeros of high order can also fall apart into several clusters.
The reverse happens too: where p has a tiny minimum and no real root, but |p| <= delta there, one cluster with an even count is reported, never certified. For p = t^2 + h that is so at h = 2^-52 and
no longer at h = 2^-47 (`limits`). In a test by exact Sturm counts, 95 of 400 functions had such a cluster.
p = 0 on the whole domain gives one flat cluster.
Complex p: a point is reported if it is a root of one part and both parts are at most delta + 8u hs |p'| + 2E there, with E the piece's `err`, but at most 2^-36 V hs/(half the width of the
piece), since `err` is far too large after several derivatives. E is needed because the error of the approximation moves the zeros of the two parts apart. Roots of different parts between which both parts stay that small are one zero, with the x of
the part that is steeper; roots of the same part are joined only if both parts are numerically zero in between. `count` is the smaller of the numbers of the two parts; `certified` is always false. The rule for
breakpoints is applied to both parts together. So a point where |p| is that small but not 0 is reported as a zero (seen for a least |p| up to about 1e-14 of the largest on [-1,1], 1e-13 on [10,11], 1e-12 on [100,101], 1e-9 on [1e5,1e5+1], all straight from `build`; E is larger after operations, most of all
after a derivative: 6e-8 was seen on [-10000,-9997] after `antiderivative` and `derivative`, where a zero of one part 1e-9 to 1e-5 beside a common zero was reported as another zero of the function), and
one zero at a breakpoint can be listed twice if f is ill conditioned and far from 0: once by each of the two pieces, both with count 1, neither certified. An example is (x-1001)(x-1002)...(x-1007) exp(ik(x-1000)) on
[1000.25,1007.75] with k = 11.716913014016058 and the breakpoint 1003: 1002.9999999999992 and 1003.0000000000003 (`limits`). Of 6000 such functions with random k and a breakpoint on a zero, 152 had it, up to 7e-11 apart (2.2e-10 is the most seen), and none lost a zero. And
a common zero can still be lost if the error is larger than E, or if it is of even order as above. Numbers are in RESULTS.md; they are measured, not proved.

## 4. What is proved
**4.1 Value bound.** Let b_k be the computed Clenshaw numbers, b_k = c_k - b_{k+2} + 2t b_{k+1} + r_k with r_k the local rounding
error. Then the b_k are the exact Clenshaw numbers of the coefficients c_k + r_k, so the computed value is exactly
sum (c_k+r_k) T_k(t), and for |t| <= 1 the error is at most sum |r_k|. In each step there is one product and two sums, and
|fl(z)-z| <= u|fl(z)| (plus 2^-1075 for an underflowing product), so sum |r_k| is bounded by quantities the program has. B(t) is that sum,
inflated by 2^-20 relative for its own rounding (enough for the sizes allowed). If the numbers overflow, the bound isn't finite and says nothing.

**4.2 Colleague matrix.** For x_k = T_k(t), k < n: t x_0 = x_1, t x_k = (x_{k-1}+x_{k+1})/2, and p(t) = 0 lets one replace x_n by
-(1/c_n) sum_{k<n} c_k x_k. So every root t of p is an eigenvalue of this n by n matrix. The eigenvector isn't 0 because
x_0 = 1. If p has n distinct roots, these are all the eigenvalues, so p/(leading coefficient) is the characteristic polynomial. Both sides
are continuous in c_0..c_{n-1}, so this holds for every p with c_n != 0, with multiplicities. A diagonal
similarity (x_0 scaled by 1/sqrt 2) and the transpose don't change that.

**4.3 Certified roots.** `certified` is set only if two points lo < hi were found with |p̂| > B at both and opposite signs. By 4.1 the
polynomial with the stored coefficients changes sign, so it has a root with t between them. [lo,hi] is then that bracket mapped to x and widened by
4 ulp of max(|a|,|b|) for the map. A cluster joined at a breakpoint contains such a bracket of one piece.

**4.4 Monomial form.** The recurrence is run a second time with absolute values and plus signs, giving M_j. Each contribution to a_j passes
through at most 2(n+1) additions, and doublings are exact, so the error of a_j is at most g M_j, g = 2(n+1)u/(1-2(n+1)u).
The other direction (Horner, t T_j = (T_{j-1}+T_{j+1})/2)
has at most 2 additions per step too and gets the same bound with |a_k|; a term 4 n^2 2^-1074 covers underflow in the halvings.

**4.5 Product.** The product of degrees n and m is sampled on N >= n+m, so without rounding it is exact: T_j with j <= N aren't aliased.

**4.6 No panics by design**: checked sizes, slices indexed by loop bounds, errors as values; this is tested, not proved.

## 5. What is not claimed
- That f is resolved between the samples. What happens between neighbouring points of the grid N = 256 (or the final grid, if finer) can be missed: a spike, or a
  pair of kinks up to about 0.6 % of the length of the piece apart. For ordinary functions with random pairs of kinks 0.5 to 2 % of the results were wrong by more
  than 1e-10 (relative). The worst seen were 2.4e-4 (RESULTS.md) and 5.0e-4 (a reviewer's 1500 functions); there is no bound.
- That every smooth f is resolved. If the callback's own noise is concentrated in a few places, such as (1-cos x)/x^2 near 0, or if x is so coarse that
  rounding it moves f by far more than the tolerance (some T_n with n up to 300 on intervals far from 0, RESULTS.md), the result can be `Unresolved`. So is a callback with noise much above 2e-13 of the largest |f|, unless `eps` is raised.
  Rounding x moves T_n by up to about n^2 u near +-1, so this also happens on [-1,1] for large n: with values from double-double arithmetic T_910 is `Unresolved`, and T_909 and T_911 need 32773 and 65541 samples.
- That every f with kinks is resolved with splitting. If a kink is located badly, a piece can become too narrow to be split again while it still has the kink inside: max(sin(wx+c), cos(0.63wx)) on [-1,1] with
  w = 34.516117667447496, c = 5.300331041234578 is `Unresolved`, with one piece 2.2e-12 wide. A reviewer saw this for 19 of 4000 random (w, c).
  Far from 0 it is more frequent: max(sin(qt+s), 0.2) with t from 0 to 2 across an interval 0.3 to 10 wide, q = 1..30, was `Unresolved` for 43 of 1000 random cases up to 1000 from 0, and for 0 of 1000 each up to 1, 10 and 100 from 0 (another sample: 73 of 2000 up to 1000 from 0).
- That splitting resolves a jump exactly at an end of the domain (3x - floor(3x) on [0,1] stays `Unresolved`).
- That a loose tolerance is safe: with a large `eps` the chopping rule accepts slowly decaying series, e.g. of a jump function.
- That all roots are found, nor that `count` is the multiplicity (it is often wrong from order 5 on). Two roots between neighbouring samples would be lost if no eigenvalue is near them.
  None was lost in 1850 polynomials whose real roots were isolated in exact arithmetic (RESULTS.md); that is a measurement, not a proof. Double zeros of f: see 3.1.
- Accuracy of high derivatives: each one loses about 2 log10(n) digits.
- That max/min is the global one. The candidates are the ends, the critical points found, and the best Chebyshev point of each piece. At a jump
  the value may belong to the piece on the left, so `eval` there can differ.
- Bounds for coefficients, integrals or norms.

## 6. Errors
`BadInterval` (a >= b, not finite, b-a < 2^-40 max(abs a, abs b) or < 2^-960), `BadOption` (also `max_pieces` when the breakpoints alone need more pieces), `BadBreakpoints`, `NonFinite{x}` (f gave NaN or infinity), `OutsideDomain`,
`DomainMismatch`, `TooLarge`, `Overflow` (a result, a coefficient or a partial sum isn't finite; so also possible for finite f near 1.7e308, whose coefficients can be 4/pi times larger; such f can also be `Unresolved`, because the test in `build` overflows; so can f with values near the smallest doubles, such as 1e-315 sin(3x), because it underflows), `NoConvergence`, `Unresolved` (from complex `norm1` only), `Empty`, `Cancelled`.

## 7. Cost
n = number of coefficients. Construction O(N log N). Samples per piece without splitting: at most N+1 + 240 for the check grid + 4 per tested N, plus 17 per piece if
there are breakpoints, and up to 12 more per tested N for slopes beside breakpoints; the tests count twice if the looser tolerance is tried. f(x) = x takes 259.
Value O(n). Sum O(n) and product O(N log N) if both operands have the same breakpoints; otherwise each piece that is cut is resampled by Clenshaw's recurrence, O(n^2) per cut.
Memory: without splitting up to `max_len` coefficients for each piece between the breakpoints, with it up to 129 for each of `max_pieces`, and at most about 120 bytes a point (real) or 190 (complex) of the largest grid while it is sampled.
Lengths: `max_len`, `from_coeffs` and products go up to 2^30+1 coefficients (`MAX_COEFFS`), above that `TooLarge`: the indices of a transform (up to 2n) then still fit 32 bits, and the bound of 4.1 holds up to 2^31. The basis conversions have no limit of their own, only time.
Each `antiderivative` adds one coefficient, so its result can have more than `MAX_COEFFS`; it can be evaluated and added, but `mul` and `from_coeffs` refuse it.
Integral, antiderivative, derivative O(n). Legendre and monomial O(n^2). Roots: eigenvalues O(50^3) per leaf, sampling O(n) per sample point, the search for least |p| at most 60 steps of O(n) per starting point, together about O(n^2) where
subdivision halves the degree (T_n: measured in RESULTS.md; not proved). An unresolved result with 65537 coefficients wasn't run; its time isn't known.
Complex `norm1` approximates abs(p) with splitting and up to 10000 pieces, beyond those between the roots, per piece of p. For 1025 random coefficients it took 1.6 s in one case and 12 s in another, which ended in `Unresolved`; `cancel` is asked throughout.
Every operation that takes a cancel callback asks it at least once per piece (`eval_many` only for pieces that have points). A step is one coefficient in one evaluation of p, p' or p''. Between two questions
there are, for a longest piece of n coefficients:
- `eval_many`: at most 2^16 + 8n steps; the four basis conversions: one row;
- `roots`, `max`, `min`, `norm1`, `norm_inf`: at most 2^16 + 130n steps (complex `norm_inf` works on abs(p)^2, so 2n instead of n there), or the eigenvalues of one matrix of order at most 50, or a few transforms.
  The 130n are the search for least |p| (60 steps of 2n and a test at the end), the shortening of one bracket, or the test of one breakpoint;
- a transform: 2^19 steps, or one pass over its points;
- `mul` and `norm2`: the same (or up to 16n multiplications if one factor is short); `add` and `sub`: 2^16 + 8n steps;
- `build`, `compose`: one call of f, or a few passes over the points of the last grid.

This follows from the limits of the loops; the unit test `cancel_is_asked_often_enough` measures the steps for `roots`, `max`, `norm1`, `norm_inf`, `eval_many` and the conversions.
