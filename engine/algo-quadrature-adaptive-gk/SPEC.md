# quad.adaptive-gk: adaptive Gauss-Kronrod quadrature (QUADPACK's QAGS, QAGI, QAGP)

## What our code already has
Partly there. `lib/scipy/integrate.py` (`_qk21`, `_qk15i`, `_qpsrt`, `_qelg`, `_qags`, `quad`) holds the three routines in Python, `lib/scipy/_quadpack.py` the weighted ones (QAWO, QAWF, QAWS, QAWC). `engine/sym/src/definite.rs` has a private 15-point bisection without extrapolation, for checking antiderivatives. This pack is the kernel that `quad` without a weight goes to where the sums lost their digits (difference 1) and for long runs. The weighted routines are not in it.

## Functions
f takes a double and returns `Result<f64, E>`; an `Err(e)` stops the run and comes back as `Error::Integrand(e)`. `cancel` is asked before every application of a rule, and in `qagp` (number of first pieces - 1) times more while they are put in order; `true` gives `Error::Cancelled`.

| function | integral |
|---|---|
| `qags(f, a, b, &Options, cancel)` | over [a, b], both finite; a > b is allowed (the integral changes its sign) |
| `qagi(f, Range, &Options, cancel)` | `Above(c)` = (c, inf), `Below(c)` = (-inf, c), `Line` = (-inf, inf) |
| `qagp(f, a, b, points, &Options, cancel)` | over [a, b] cut first at the points, in any order, all in the closed interval; repeated points and points at the ends are dropped (difference 9) |
| `quad(f, a, b, points, &Options, cancel)` | what `scipy.integrate.quad` does without a weight: it picks one of the three. `points` is an `Option`: `None` runs QAGS (or QAGI), `Some(list)` runs QAGP, also for the empty list, and is an error on an infinite range; a > b is integrated from b to a and only `value` changes its sign; points outside [a, b] are dropped as well |
| `quad_rows(f, a, b, points, &Options, cancel)` | `quad` for an f that takes all nodes of a rule at once, `f(nodes, values)`: 21, 15, or 30 for `Line`, in the order in which `quad` calls its f; the results are the same |
| `gk21(f, a, b)` | one 21-point rule on a finite interval |
| `gk15_infinite(f, Range, s, t)` | one 15-point rule for the part 0 <= s < t <= 1 of the mapped range |
| `Epsilon::new()`, `push(s)` | QUADPACK's epsilon table for any sequence: the estimate of the limit and of its error after each term. Stop when the error is small: see Method |

`Options { epsabs, epsrel, limit }`, default 1.49e-8, 1.49e-8, 50 (SciPy's). The aim is |value - integral| <= max(epsabs, epsrel |integral|). An infinite epsrel is accepted; where the value is 0, inf * 0 is no number and epsabs alone is the tolerance. So f = 0 with epsabs = -1 and epsrel = inf gives 0 with the error 0 and the status `Roundoff` (SciPy warns too); with epsabs >= 0 it is `Converged`.

### `Integral`
| field | meaning |
|---|---|
| `value`, `abserr` | the result and the estimate of its absolute error. A sum is NaN or infinite if an entry of its list is, or if it overflows |
| `neval` | number of points at which the rules were applied (for `Line` f is called at x and -x, both count) |
| `status` | below; `status.code()` is QUADPACK's `ier` |
| `extrapolated` | `value` is from the epsilon table; otherwise it is the sum of `rlist` (in this order, in doubles; for a > b in `qagp` and `quad` with the sign changed) |
| `nonfinite` | how many values of f were infinite or NaN |
| `alist`, `blist`, `rlist`, `elist` | ends, integral and error of each subinterval, in QUADPACK's order; for `qagi` in the variable t. `last()` is their number |
| `iord`, `ordered` | indices from 0; the first `ordered` ones give errors in descending order (not always if a rule met a NaN, also when it was taken back: a NaN has no place in the order). The others are valid indices without meaning |
| `level`, `pts`, `ndin` | `qagp` only, else empty: how often each subinterval was halved; the sorted ends and points; for each first piece, whether its error was replaced by the sum of all (see Method) |

| `Status` | code | meaning |
|---|---|---|
| `Converged` | 0 | the estimated error is within the tolerance |
| `Limit` | 1 | the last subinterval that `limit` allows was made, also if the estimate is then small enough (one exception: `qagp` with limit = 1 and no points inside gives `Converged` if it is) |
| `Roundoff` | 2 | rounding errors prevent the tolerance |
| `BadIntegrand` | 3 | an interval became too short to be cut |
| `NoConvergence` | 4 | the epsilon table doesn't converge |
| `Divergent` | 5 | probably divergent, or converging slowly |

`Limit`, `Roundoff` and `BadIntegrand` don't say that the tolerance is missed: the halving that causes them can also meet it. `abserr` tells.

### Errors
QUADPACK's ier = 6 and bad data are `Error` values; f isn't called then.

| `Error` | when |
|---|---|
| `Tolerance` | epsabs <= 0 and epsrel < 50 * 2^-52; or one of them NaN |
| `BadLimit` | limit = 0 or above 2^31 - 1 (`LIMIT_MAX`; SciPy's `limit` is a C int) |
| `Bound` | an end is NaN, or infinite in `qags`, `qagp`, `Above`, `Below`; for `gk15_infinite` also s, t outside the range above |
| `Point` | a point is NaN, or outside [a, b] in `qagp` |
| `PointsWithInfinity` | `quad` with points on an infinite range |
| `TooManyPoints` | number of different points strictly inside >= limit |
| `Memory` | an allocation was refused |
| `Integrand(e)`, `Cancelled` | above |

a = b in `qags`, `qagp` and `quad` (there also both infinite of the same sign): value 0, no subintervals, f not called. The options are checked before; the points by `qagp`, but not by `quad`.

## Method
**Rules.** `gk21`: K = sum w_i f(c + h x_i) with Kronrod's extension of the 10-point Gauss rule G. For infinite ranges x = c + (1 - t)/t (or c - (1 - t)/t; for `Line` f(x) + f(-x) with c = 0), dx = dt/t^2, and the 15-point rule in t. With `resabs` = K applied to |f| and `resasc` = K applied to |f - K/(b - a)|, the error is
e = resasc min(1, (200 |K - G| / resasc)^(3/2)), and at least 50 * 2^-52 resabs (unless resabs is below 2^-1022/(50 * 2^-52)).

**Bisection.** The subinterval with the largest error is halved, until the sum of the errors is within the tolerance or a status other than 0 is reached.

**Extrapolation.** Near a singularity the halving goes on at one place. Whenever the interval to be halved next would be one of the smallest size, the larger ones are first halved, the one with the largest error first, until their errors add up to at most the tolerance as it was at the last accepted estimate, or before the first one at the start (`qagp`) or after the first halving (once last > limit/2 + 2, only the first limit + 3 - last in the order of the errors are looked at); the sum over all intervals is then the next term for Wynn's epsilon algorithm: eps(m+1, n) = eps(m-1, n+1) + 1/(eps(m, n+1) - eps(m, n)). Only the last two diagonals are kept, at most 50 terms. Of the elements of even order on the new diagonal the one with the least |e1 - e0| + |e2 - e1| + |new - e2| is the estimate; its error is the sum of its distances from the three estimates before it, at least 5 * 2^-52 of its size. As long as there aren't three estimates before it, the error is f64::MAX: at terms 3 to 5 of a sequence, unless neighbours agree (next sentence). If three neighbours in the table agree to the last places, the step ends there, as in `dqelg`: the last of them is the estimate, its error is the sum of their two distances, it doesn't count as one of the "three estimates before" later, and the table stays unshifted. A term that leaves fewer than three terms in the table (after a shortening) makes no estimate: `push` returns the term itself with the error f64::MAX, and it isn't counted as an estimate either. After convergence the next estimate can be worse, with an error that says so: -1.5 + 2 * 0.5^n gives -1.5 with the error 2e-15 at the 5th term and -1.45 with 1.55 at the 6th. The run ends with the estimate if its error is within the tolerance; if the run ends otherwise, the better of estimate and sum, by their relative errors, is returned.

**`qagp`** differs from `qags`: it starts with the pieces between the points; a first piece whose error is saturated (e = resasc) gets the sum of all first errors, so that it is cut early (`ndin`); sizes are counted in halvings (`level`).

**Sums.** As in QUADPACK the sum of the values, that of the errors and that of the errors of the larger subintervals are updated by differences: the two new entries are added, the old one is subtracted. The first is made again from the list where it can have lost its digits, and the second is compared with the true sum before a run stops because of it (difference 1).

**Status.** `Roundoff`: the error of the first rule (`qagp`: the sum for the first pieces) is above the tolerance but at most 100 * 2^-52 times the integral of |f|; or 10 times a halving left value (to 1e-5) and error (to 1%) as they were, or 20 times after the tenth interval it made the error larger, or 5 of the first kind while extrapolating. `BadIntegrand`: max(|a|, |b|) <= (1 + 100 * 2^-52)(|middle| + 1000 * 2^-1022) for the interval being halved. `NoConvergence`: more than 5 estimates in a row without improvement, with an error below 1/1000 of the sum's. `Divergent`: estimate and sum differ by more than a factor 100 or in sign, or the error of the sum is above the sum, unless f changes its sign and both are below 1/100 of the integral of |f|.

`ndin`, `level`, the order of the intervals and all constants are QUADPACK's.

## Cost
Each rule costs 21, 15 or 30 (`Line`) evaluations; neval = (cost of a rule) * (2 last - first), first = the number of first pieces (1 without points). So at most (2 limit - 1) rules without points. Memory: the entries take 44 bytes for each subinterval (48 with levels), and 8 more for the output's `iord`; the vectors double when they are full, so up to about twice that is allocated. It grows as subintervals are made, `limit` itself allocates nothing. Bookkeeping: each halving moves entries of `iord`, up to `last` of them, so O(limit^2) moves in the worst case; that shows from about 10^4 intervals on (RESULTS.md). Making a sum again costs O(last) additions, in the worst case after each halving. n points: O(n^2) comparisons to order the first pieces as QUADPACK does. `cancel` isn't asked inside one such ordering pass, one shift or one sum.

## What is proved
1. The subintervals cover the range exactly, in doubles, without overlap: each step replaces [l, r] by [l, m] and [m, r]. (Between neighbouring doubles m is an end, and one of the two is empty: `qags` on [0, 5e-324].) (For the nodes see "Nodes at the ends" below.)
2. Every run ends: each step adds a subinterval, and at `limit` the status is not 0 or the tolerance is met. The formula for neval.
3. `Converged` implies abserr <= (1 + 1e-9) max(epsabs, epsrel |value|). (An estimate is taken only under this condition; for a sum see difference 1. For infinite values the inequality is inf <= inf.)
4. abserr is never negative.
5. If `extrapolated` is false and the sum of `elist` isn't NaN, abserr is at least half of this sum (in `qagp` without any halving, of the first errors before `ndin` replaced some): at the end the sum is made again and compared. If it is NaN, abserr is NaN.
6. The rules in exact arithmetic are exact for polynomials up to degree 31 (`gk21`) and, in t, 23. (Kronrod: 3n + 1 = 31 and 22, and 23 by symmetry. check/certificate.py verifies it in 40 digits, and that degrees 32 and 24 fail.)
7. No panic by index: `iord` holds indices below `last` only, the table has 52 places and at most 50 terms.

## What is not proved
**That |value - integral| <= abserr.** It can't be, for any method that only sees values: 1 on |x - 0.3| < 0.001 and 0 elsewhere on [0, 1] gives 0 with the error 0 after 21 evaluations (a test shows it). Put such places into `points`, or split the range. RESULTS.md counts how often the estimate failed on families with known integrals; functions with jumps at unknown places are a bad case: the extrapolated value can be wrong with status 0. So are narrow peaks, with or without tails: also where a node of an early rule meets one, the halving can lose it again, and the background alone comes back with status 0 (1 + w/(w^2 + (x - 0.25)^2), w = 8e-7, on [0, 1] with the default tolerances and limit 100: 0.999996 instead of 4.1416, as SciPy).
- f is taken as smooth between the nodes, up to a few singularities. `Converged` with `nonfinite` > 0 can be an infinite value with an infinite error: 1/sqrt|x| on [-1, 1] has a node at 0, and as SciPy we return inf, inf, status 0. Callers should check that the value is finite; `nonfinite` alone doesn't show it, since the sum of a rule can also overflow with finite values of f. With 0 among `points` f isn't called at 0.
- **Nodes at the ends.** The rules have no node at the ends of an interval, but nodes are rounded. In an interval of less than some hundred units of the last place f can be called at an end, and in one of a few units also just outside: `qags` on [1, 1 + 5 * 2^-52] calls f at 1 - 2^-53, as QUADPACK's formula does. So with a point other than 0, f can be called at the point when the halving goes that far.
- **NaN and infinite values.** One that an early rule meets and the later ones don't is taken back: the sums are made again and the extrapolation starts anew. If its subinterval isn't halved again, as can happen because a NaN has no place in the order of the errors, the result is NaN. In `qagp` it can also be NaN though every entry of `rlist` is finite: a first piece with a saturated error gets the sum of all first errors (`ndin`), and that sum can be NaN or infinite because of another piece.
- **Overflow.** The weighted sum of a rule is made before it is multiplied by half the length: f = 1e308 on [0, 0.1] gives NaN with `nonfinite` = 0.
- The statuses are heuristics of QUADPACK.
- That results equal QUADPACK's is measured (RESULTS.md), not proved.

## Differences from QUADPACK and SciPy 1.18.1
Apart from these, all calls compared gave the same bits in every field.
1. **Running sums.** QUADPACK updates three sums by differences: of the values, of the errors, and of the errors of the larger subintervals. If the first rules meet a huge value that the later ones don't meet, the difference takes it back, but rounding errors of its size stay. SciPy then stops too early or, worse, puts sums with a constant offset into the epsilon table, which converges to integral + offset with a tiny error estimate and no warning. With the default options:

   | integrand | integral | SciPy 1.18.1 | its abserr |
   |---|---|---|---|
   | abs(x - 1e-20)^-0.8 on [-1, 1] | 10 | 10.06834 | 3.2e-13 |
   | abs(x - 0.5 + 2^-54)^-0.75 on [0, 1] | 6.727171322 | 6.727167887 | 1.5e-11 |
   | 1/sqrt(x), but 1e15 at 0.5, on [0, 1] | 2 | 2.00734 | 6.7e-15 |
   | 1/sqrt(x), but 1e30 at 0.5, on [0, 1] | 2 | 1.97704 | 0 |

   Here all four are right within abserr. The sums are made again from the lists as follows:
   - the sum of the values, when the sum of the rules' integrals of |f| has fallen below 1/4 of its largest value since the sum was made: its rounding errors would then be large against those of the rules themselves;
   - each of the three sums, if it isn't finite though all entries of the lists are (a NaN or an infinity was taken back);
   - before a run stops because its sum of errors is within the tolerance: it goes on, with the true sum of the errors, if that or the updated one is above the tolerance that belongs to the true sum of the values;
   - at the end of a run, the sum of the errors, if the updated one is below half of the true one.

   Otherwise both sums of errors, of all and of the larger subintervals, and the tolerance that the latter is compared with, stay as in QUADPACK, with the rounding errors and the tolerance that a huge value leaves behind. They decide which subinterval is cut next and whether the run goes on. Whether a huge value is an accident or the top of a narrow peak can't be known, and it is these rounding errors that keep the run going until the halving meets the peak again. The versions of rounds 2 and 3 made some of these sums again during the run, and lost peaks that QUADPACK finds, with status 0: round 3's gave 0.99995 for 1e9 e^(-((x - 0.35)/0.005)^2) + e^-x on [0, 10], where the integral is 8862270.25. The price: after a huge value the run can be longer, abserr larger and the status `Roundoff`, as SciPy's are, though the value is right.

   The factors 1/4 and 1/2 are our choice. That they are always enough isn't proved, nor that a result is never worse than SciPy's: with the values made again the epsilon table can converge to the background of a lost peak where SciPy's table, disturbed by rounding errors, gives a warning. 0.10034978656412231 w/(w^2 + (x - 3)^2) + 1/(1 + x^2), w = 2.7056883578048405e-8, on (0, inf), epsabs 0, epsrel 1e-6, limit 200, has the integral 1.88605; both programs return 1.5708, we with status 0, SciPy with the code 4. RESULTS.md counts such calls; for a peak of this kind at 3 they are about 2 in 100. Proved are 3 and 5 above, which don't hold for QUADPACK. Where a sum was made again the last digits can differ from SciPy's, and so can the course, the value and the status.
2. **Negative errors.** For the same reason `correc`, a sum of errors that QUADPACK adds to the estimate's error, can be negative: SciPy returns the error -4.8e-9 for max(0, x + 0.5) on (0.5, inf), epsabs 1.9e-11, epsrel 1e-10, limit 100. Here max(correc, 0) is added.
3. **A write beyond the epsilon table.** NaN among the sums makes each step of `dqelg` end early without dropping a term, and after 50 terms it writes beyond its array of 52. SciPy 1.18.1 crashed (segmentation fault) for 1/sqrt(x) with NaN for x < 0 on [-0.5, 0.5], epsrel 1e-10, limit 200. Here the oldest term is dropped.
4. **limit = 1 without interior points in QAGP.** `dqagpe` then adds up a second subinterval that was never made (beyond the array) and leaves ier = 0. SciPy returns 1.96753 with the error 0.95 for 1/sqrt(x) on [0, 1], points=[], and no message. Here: `Limit`, unless the tolerance is met.
5. **Overflow of a + b or b - a**: 1e-308 on [-1.7e308, 1.7e308] gives 3.4 here, SciPy returns inf, inf. The halves are added then.
6. `iord` beyond `ordered`: SciPy has leftovers of memory there, we have valid indices.
7. Bad input is an `Error`. NaN as an end, a tolerance or a point is one too; SciPy computes on.
8. `dqagie` tests dres >= (1 - 50 eps) defabs, SciPy's C version has > there; we follow QUADPACK. No call where it matters was found.
9. **Empty pieces.** QUADPACK's QAGP makes an empty piece of a point that is given twice or is an end, and calls f 21 times at the point itself, where it is likely to be singular. `qagp` drops such points, as SciPy's `quad` does before it calls QAGP.
10. **NaN in the epsilon table.** Where the distances from earlier estimates are NaN and the estimate is finite, `Epsilon` gives the error f64::MAX; the maximum of NaN and 5 * 2^-52 |estimate| would be a very small error.

## Where it goes
A crate of its own, or a module of the engine that has the rules of spf.gauss-rules; it depends on `sagebrush-glibm` (pow as in glibc, for the power 3/2: SciPy's bits on every platform). `lib/scipy/integrate.py`: `quad` without a weight runs `_qags` with `_qk21` or `_qk15i`, and calls the kernel, with the values of f so far, where the sums lost their digits and in long runs; without the kernel's file `_qags` goes on. The texts of the messages, `complex_func`, `nquad` and the arrays of length `limit` stay in Python; `_quadpack.py` still needs `_qags` with `omega` and `_qk15i`. Alone the Python port behaves like SciPy in 1 and 2, and raises IndexError in case 3. R's `integrate` and MATLAB's `integral` are not made here, and nothing was compared with them. The rules' constants are a table (src/table.rs), not a call to spf.gauss-rules, so that the kernel has no such dependency; they are the same doubles (check/gauss_rules.py).
