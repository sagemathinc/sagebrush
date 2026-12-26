# quad.oscillatory-weighted: integrals with a weight (QUADPACK's QAWO, QAWF, QAWC, QAWS)

What `scipy.integrate.quad` computes with `weight=`, as a Rust kernel.

## What our code already has
Not in Rust. In Python: `lib/scipy/_quadpack.py` (`_qc25c`, `_qmomo`, `_algebraic`, `_qaw`, `_moments`, `_oscillatory`, `_qawfe`, `weighted`) and `lib/scipy/integrate.py` (`_qags` with `omega`). The pack quad.adaptive-gk has the integrals without a weight, on which this one builds (`Epsilon`, `qagi`, `Options`).

## Functions
f is a closure `FnMut(f64) -> Result<f64, E>`; `cancel: &dyn Fn() -> bool` is asked before every rule. a and b are finite unless said otherwise; a > b changes the sign; a = b gives 0 without a call of f.

| function | integral |
|---|---|
| `qawo(f, a, b, omega, trig, options, cancel)` | f(x) cos(omega x) or f(x) sin(omega x) from a to b |
| `qawf(f, ray, omega, trig, options, cancel)` | the same over [a, inf) (`Ray::Above(a)`) or (-inf, b] (`Ray::Below(b)`) |
| `qawc(f, a, b, c, options, cancel)` | the principal value of f(x)/(x - c) from a to b; for c outside, the plain integral |
| `qaws(f, a, b, alpha, beta, log, options, cancel)` | f(x) (x - l)^alpha (u - x)^beta, times log(x - l) (`Log::Lower`), log(u - x) (`Upper`), both (`Both`) or neither (`None`); l and u are the smaller and the larger end |
| `trig_moments(p)` | the 25 integrals over [-1, 1] of T_k(x) cos(px), k even, and T_k(x) sin(px), k odd. None unless 2 < abs(p) <= 2^60 |
| `algebraic_moments(alpha)` | the 25 integrals over [-1, 1] of T_k(x) ((1+x)/2)^alpha, and the same times log((1+x)/2). None unless alpha > -1 is finite; also None above about 7.49e306, where 24 alpha overflows. (From about 1e154 on the integrals with the logarithm, near -2/alpha^2, underflow to subnormal numbers or 0) |

`qawo`, `qawc` and `qaws` can call f at the ends a and b themselves (so do QUADPACK's), and `qawf` at a: f must have a value there.

`Options` {epsabs, epsrel, limit}: 1.49e-8, 1.49e-8, 50 by default. `FourierOptions` {epsabs, limit, limlst}: 1.49e-8, 50, 50; `limit` holds for each cycle, below omega = 1 for each piece of the first one ("Method"), `limlst` is the largest number of cycles. There is no maxp1: every level of moments is kept.

`Integral`: `value`; `abserr`, an estimate of the error; `neval`, calls of f; `status`; `extrapolated` (the value is from the epsilon table; `qawo` only); `nonfinite`, how many values of f were infinite or NaN; for each subinterval `alist`, `blist` (ends), `rlist` (integral), `elist` (error); `iord`, indices from 0, of which the first `ordered` have descending errors (unless a rule met a NaN); the entries after them mean nothing and can repeat an index; `level`, how often a subinterval was halved, and `moments`, those of each level that needed them (both `qawo` only); `last()`, the number of subintervals. For a > b the lists are those from l to u: only `value` changes its sign. The same holds for sin with omega < 0.

`Fourier`: `value`, `abserr`, `neval`, `status`, `extrapolated`, `nonfinite`; `cycle`, the length of a cycle, (2 floor(abs(omega)) + 1) pi/abs(omega), 0 for omega = 0; `rslst`, `erlst`, `ierlst`: integral (with its sign), error and status of each cycle; for a first cycle in pieces the sums, and the first status that isn't `Converged`. For omega = 0 they have one entry, the whole integral.

| status | code | meaning |
|---|---|---|
| `Converged` | 0 | the estimate is within the tolerance |
| `Limit` | 1 | `limit` subintervals, or `limlst` cycles; `qaws`: also if they don't suffice to reach the weight's peak (`abserr` can then be far too small) |
| `Roundoff` | 2 | rounding errors, also those in the epsilon table, keep the estimate above the tolerance |
| `BadIntegrand` | 3 | a subinterval can't be cut any more; `qaws`: also at the weight's peak, as for `Limit` |
| `NoConvergence` | 4 | the epsilon table doesn't converge |
| `Divergent` | 5 | probably divergent, or slowly convergent; or the value or the estimate isn't finite |
| `BadCycle` | 7 | `qawf`: a cycle had another status than `Converged` |

| error | when |
|---|---|
| `Tolerance` | epsabs <= 0 and epsrel < 50 * 2^-52; NaN; `qawf`: epsabs <= 0 |
| `BadLimit` | limit 0 or above 2^31 - 1; `qaws`: limit 1; limlst below 3 or above 2^31 - 1 |
| `Bound` | an end is infinite or NaN |
| `Omega` | omega infinite or NaN; abs(omega) max(abs(a), abs(b)) above 2^60; `qawf`: abs(omega) times an end of the first cycle above 2^50 (so every abs(omega) above about 1.8e14, also from a = 0: a cycle is about 2 pi long), or of a later one above 2^60, or a cycle whose end isn't finite or that has no length. The cycles before are lost then |
| `Pole` | c is a, b, infinite or NaN |
| `Exponent` | alpha or beta <= -1, infinite or NaN |
| `Memory`, `Cancelled`, `Integrand(e)` | a list can't grow; `cancel` said true; f returned the error e |

## Method
Chebyshev series: f (or f times the harmless part of the weight) is interpolated at the 25 and at 13 of the 25 points centre + half cos(k pi/24); the integrals of the two sums need the moments of the weight; the error is the difference of the two results.
- **cos, sin** (`dqc25f`), p = abs(omega) (b - a)/2. For p <= 2: 15 Kronrod points for f times the weight. Else the Chebyshev rule. The moments m_k satisfy a three-term recurrence in k (separately for even and odd k). Here it runs forwards while the degree is below p + 1, and from there on as a tridiagonal system of 25 equations whose value beyond the end is taken as 0. The largest estimate is halved; when the subintervals are short enough for p <= 2, Wynn's epsilon algorithm is applied as in QAGS (quad.adaptive-gk, SPEC.md).
- **Fourier**: `qawo` for one cycle after another, with the tolerance epsabs 0.1 0.9^k for the cycle k; the epsilon algorithm on the partial sums. For abs(omega) < 1 the first cycle, pi/abs(omega) long, is the sum of `qawo` over pieces of the lengths 1, 1, 2, 4, ... from the finite end on (the last one ends with the cycle), each with an equal share of the tolerance. omega = 0: `qagi`, or 0 for sin.
- **1/(x - c)** (`dqc25c`): cc = the place of c when [a, b] is mapped to [-1, 1]. For abs(cc) >= 1.1 15 Kronrod points, else the Chebyshev rule, moments by the forward recurrence from log((b-c)/(c-a)). A subinterval with c in it is cut halfway between c and its farther end.
- **algebraic ends** (`dqc25s`, `dqmomo`): Chebyshev rule on subintervals that touch an end with an exponent other than 0, but not above 100, or with a logarithm; 15 Kronrod points elsewhere; starts with two halves. (Above 100 the power is smooth enough for the Kronrod points.)
- **The peak of (x - l)^alpha (u - x)^beta.** With p = max(alpha, 0), q = max(beta, 0) it is at the part p/(p + q) of the way from l to u. Its width s is taken as the standard deviation of the beta distribution, (u - l) sqrt((p+1)(q+1)/(N^2 (N+1))), N = p + q + 2. Before any estimate is believed, every subinterval that is longer than 32 s and meets the peak, 8 s to both sides, is halved.

## Cost
Each rule calls f 15 or 25 times. With n = `last()`: 2n - 1 rules in `qawo` and `qawc`, 2n - 2 in `qaws`, where a peak of relative width s takes about log2(1/s) of the subintervals. `qawf` with abs(omega) < 1 has about log2(pi/abs(omega)) + 1 pieces in its first cycle, at most about 1,030. Memory is O(n); in `qawo` also 200 bytes for each level that needs moments. Keeping the list in order costs up to O(limit) a step. Nothing is allocated for `limit` in advance.

## What is proved
1. **No division by 0 in the moments.** The equation of degree n is (n+1)(n+2)p^2 m(n-2) - 2(n^2-4)(p^2+2-2n^2) m(n) + (n-1)(n-2)p^2 m(n+2) = right side. It is used for n >= 5 with p <= n - 1. The middle coefficient 2(n^2-4)(2n^2-2-p^2) falls with p, the sum p^2(2n^2+4) of the outer ones grows; at p = n - 1 they are 2(n^2-4)(n-1)(n+3) and (n-1)^2(2n^2+4), and 2(n^2-4)(n+3) - (n-1)(2n^2+4) = 8n^2 - 12n - 20 > 0 for n >= 3. So every row is diagonally dominant and elimination without pivoting has no pivot 0. QUADPACK's system starts at degree 5 or 6 for every p <= 24 and can be singular (difference 14).
2. **The pieces cover the range.** Every cut replaces [s, t] by [s, m] and [m, t] with the same double m; so the subintervals always tile [l, u].
3. **Every run ends**: each step adds a subinterval or a cycle, and both are limited.
4. **Converged keeps its promise about the estimate**: with status `Converged`, `abserr` <= (1 + 1e-9) max(epsabs, epsrel abs(value)) in `qawo`, `qawc`, `qaws` (each exit with this status compares with it). In `qawf` `abserr` <= (2 + 1e-8) epsabs if epsabs > 2.3e-307: the sum of cycles is taken when its estimate is <= epsabs; the extrapolated value when its estimate is, and ten times the largest cycle error, itself at most (1 + 1e-9) epsabs, is added. An estimate above epsabs was not seen (check/claims.py), but isn't excluded by the code.
5. The counts of rules under Cost.

With exact moments the 25-point rule is exact for f of degree 24 (interpolation), without rounding.

## What is not proved
- **`abserr` isn't a bound of the error, and `Converged` doesn't mean that the value is right.** f is only seen at the points; a spike or jump between them is lost (tests/behaviour.rs, `a_spike_is_missed`).
- **An f that lives on a small part of a long range.** All nodes of the first rules can lie where f is nearly 0; then the result is about 0 with `Converged`, also for a smooth and monotonous f. `qawo` of e^-x cos(1e-4 x) on [0, 1e5] gives 1.2e-44 for 1, as in SciPy: split the range. In `qawf` (difference 18) the pieces assume that f lives within a length of about 1 from the finite end, or on a wide range. For e^(-px) cos(omega x) on [0, inf) with the default options silent errors begin near p = 4,200 for omega = 0.5 and near p = 1,730 for omega = 1; with sin(omega x) earlier, near p = 2,760 and p = 1,280 (check/steep.py); for larger p put x = y/p. A bump away from the finite end is missed like any spike, and it needn't be far out: e^(-(x-31)^2) cos(x/2) on [0, inf) gives 0 for -1.63, `abserr` 1e-9; e^(-(x-500)^2) cos(1e-3 x) gives 8e-12 for an integral of size 1.6. Split the range near a known bump, with `qawo` for the finite part.
- **A divergent integral can be `Converged` in `qawf`.** The epsilon algorithm finds a limit for cycles that grow and alternate: x^2 sin x on [0, inf) gives -2, and e^(x/10) cos x gives -0.0990099 = p/(p^2 + 1) at p = -0.1, with `abserr` 3e-11 and 2e-12. `qawf` doesn't test that f falls to 0.
- **`qawf` with an f that oscillates itself**, also when f is smooth. The epsilon algorithm is meant for cycles that alternate, as those of a monotonous f do; otherwise it can show a small estimate at a wrong value. f = cos(px)/(1+x) on [0, inf), p and omega multiples of 1/2 up to 10, default options: 64 of 760 calls are wrong with `Converged`, in SciPy 63 (check/oscillating.py). For instance p = 6.5, sin(x/2): error 8.3e-6, `abserr` 1.3e-8. Put a known factor into the weight, 2 cos(px) cos(omega x) = cos((omega+p)x) + cos((omega-p)x) and 2 cos(px) sin(omega x) = sin((omega+p)x) + sin((omega-p)x): with two such calls all 760 are right.
- **Large omega with a jump, or with a singular end and an absolute tolerance from 1e-8 on, the default included.** check/hard.py finds silent errors in about one of twelve calls for its jump ("jump"), and in about one of sixteen for x^-0.5, x^-0.3 and x^0.5 at 0 with epsabs from 1e-8 to 1e-3 ("loose"): x^-0.5 sin(6234.770824808744 x) on [0, 1], epsabs 1e-3, epsrel 0, gives 2.6e-4 for 0.0159, `abserr` 7e-4. A relative tolerance does the same when it comes to such a size: x^0.5 sin(83299.36954614599 x) on [0, 1], epsabs 0, epsrel 1e-3, limit 200, has the error 2.3e-8 where 1.2e-8 is allowed. The rates belong to these mixes of calls. A tighter tolerance helps: 1e-8 gives the right value there.
- **Kinks can do it too, in all four routines**, with an `abserr` many orders of magnitude too small. For abs(x - q), epsabs 1e-10, epsrel 0, limit 200: `qawc` with q = 1.3639235446344053 on [-1.1109739239340355, 1.9244964124597248], c = 0.7991323058583202, has the error 7.9e-6, `abserr` 8e-13; `qaws` with q = 0.4995579881966261 on [0, 1], alpha 0.5, beta -0.0921104029682861, has the error 1.5e-7, `abserr` 4e-16. `qawo` with the default options, q = 0.37108361241525306, sin(1610.3933655999645 x) on [0, 1.8065392092778607]: error 4.8e-7, `abserr` 2e-9. In `qawf` 1/(1+abs(x)) cos(6.11179945039147 x) on [-1.251349971328458, inf), epsabs 3.19174055873542e-10, gives an error of 2.5e-6 with the estimate 2.1e-10, in SciPy the same bits (check/certificate.py must refuse it). Split the range at a known jump or kink.
- `abserr` of the Chebyshev rules doesn't contain rounding errors, except in 7 below. When it is of the size of the rounding errors, the true error can be larger, also when `abserr` is 0. So a tolerance below the rounding errors can be reported as met: x^8/(x - 6.782883839118526) on [4.590375086966668, 7.4688323737158795], epsabs 1e-10, epsrel 0, has the error 3e-9 (relative 4e-16) with `abserr` 0.
- The nodes are rounded. If f or the other factor of the weight changes much within one unit in the last place of x, the value can be no better: narrow ranges far from 0, `qawf` far out, an exponent very near -1 at an end that isn't 0. For exponents above 100 an estimate of this error is part of `abserr`: relative 2^-52 times the exponent, times abs(x)/distance from the end if that is above 1. check/known.py has such misses (RESULTS.md).
- `trig_moments` and `algebraic_moments` have measured errors only (check/moments.py), no proved bound.
- That the search for the weight's peak suffices in `qaws` (check/weights.py: RESULTS.md). It uses the weight only: a peak of f times the weight elsewhere is f's.
- An intermediate number can overflow where the integral doesn't, for instance f = 1e307, cos x on [0, 100]. Then the value is infinite or NaN. **Whenever the value isn't finite, `abserr` is infinite and the status isn't `Converged`.** NaN and infinite values of f are counted in `nonfinite`.
- cos and sin are those of the platform, so the last digits of `qawo` and `qawf` can depend on it. log and pow are `sagebrush-glibm`'s.

## Differences from QUADPACK and SciPy 1.18.1
Everything else is meant to have SciPy's bits; check/undone.py takes the repairs back in a copy and then finds SciPy's bits. check/differences.py shows 1 to 9, 11 and 14 to 18 with the true values.
1. **omega = 0 with cos on [a, inf)**: QUADPACK integrates from 0 instead of a. e^-x from 1: 1.0 there, 0.3678794 here and in truth.
2. **Sums of cycles near 0.** The epsilon algorithm's test for irregular behaviour divides by the term. If the partial sums go 2v, 0, 2v, 0 (a slowly falling f far from 0) terms are dropped, and the value is wrong, often by a factor of 2 and without a warning. Here the first sum below 2^-10 of its last cycle starts a new table for the sums plus a constant, which is subtracted afterwards. The algorithm without rounding gives the shifted limit for shifted terms.
3. **The sum of the cycles is kept.** QUADPACK takes it from the table's last entry, which can be the largest double: SciPy returns 1.8e308. And its table doesn't count the calls with fewer than three terms, so SciPy sometimes needs one or two cycles more.
4. **A pole near an end.** 1 - abs(cc) loses its digits (or is 0). For abs(cc) > 0.875 log((b-c)/(c-a)) is made from the ends. c itself is never taken as a cut (an end at the pole would have an infinite value); if no cut is left the status is `BadIntegrand`.
5. **Large omega x.** The angles omega centre and omega half are made as sums of two doubles above 1024. SciPy's have rounding errors of the size of a unit in the last place of omega x, so at 1e12 the value has 4 right digits and the estimate 0. Phases above the limits are an error.
6. **f not resolved at large p.** For p > 1024 all even moments are nearly equal, so the 13- and the 25-point sum agree though neither fits f. There `abserr` is at least (b - a) times the sum of the coefficients from the 13th on, unless that is below 2^-44 of all. SciPy returns wrong values after 25 points for x^-0.5 cos(1e6 x). It costs evaluations where f has noise or kinks.
7. **Exponents near -1.** The moments are as large as 1/(1+alpha)^2 and cancel. If their rounding errors (4 * 2^-52 times the largest moment times the sum of the coefficients) are above 2^-40 of the value they go into `abserr`, and the run ends with `Roundoff` when nothing else is left to improve.
8. **Large exponents**: SciPy's 2^(alpha+1) can overflow and gives NaN, for instance for x^2000. Here an exponent above 100 needs no moments.
9. **Short intervals near 0**: SciPy's C code has 1000 * 2^-52 in the test "can't be cut" of QAWO, where the Fortran file has 1000 times the smallest normal number. We follow the Fortran. x^-0.5 on [0, 1e-14]: SciPy stops with status 3, the error 3.2e-9 of 2e-7.
10. **Sums that lost a huge or a NaN value** are made again (quad.adaptive-gk, difference 1). The part `correc` of the error is never negative.
11. **maxp1.** If more levels are needed than it allows, SciPy's code uses a wrong column of moments: with maxp1 = 2 or 3 it gives -0.0055 and -0.0060 for -0.00014, estimate 1e-11. There is no maxp1 here.
12. SciPy's C code leaves out the last elimination step of the system for the moments; no visible effect, and gone with 14.
13. **Input**: b - a and a + b may overflow. NaN, infinite ends and omegas are errors. After a first rule that is good enough the number of subintervals is 1, not 0.
14. **Singular systems for the moments.** For p <= 24 QUADPACK's tridiagonal system has the last known moment as its left end. For some p the falling solution of the recurrence is 0 there and the matrix is singular; near p = 13.0152007, 17.6159660, 20.8269330 and 22.5827296 the high moments are wrong by up to order 1. SciPy: e^x cos(20.826932956962388 x) on [-1, 1] has the error 6.6e-6, the estimate 8.6e-16. Here the system starts beyond p (proof 1). So in general the last digits of the moments differ from SciPy's.
15. **The peak of a weight with a large exponent** ("Method"). Without the halvings x^7000 on [0, 1] gives 1.8e-9 for 1.4e-4 with status 0: the points of the first two halves don't meet the peak. They start at an exponent of about 60 if the other one is small, and cost evaluations where two halves would have been enough.
16. **Powers that under- or overflow while the integral doesn't**: x (L - x)^-0.9 on [0, L] with L = 1e-180 (SciPy: 2% wrong, estimate 0), x^0.5 (L - x)^-0.5 with L = 1e210 (infinite), or (x (2 - x))^5000 on [0, 2]. If one of the powers in a rule isn't a normal double the weight is taken relative to its largest value, and the factor exp(sum of exponent times logarithm) is multiplied in last. The same where a power is a normal double but its product with the moments isn't: (1+x)^1011 (1-x)^77 on [-1, 1], NaN in SciPy. An f other than 1 can still overflow the product.
17. **Values that aren't finite**: status `Converged` with `abserr` 0 is possible in QUADPACK, for f = 1e300 on [0, 1e10]. Here see "What is not proved".
18. **Small omega in `qawf`**: the first cycle in pieces ("Method"). QUADPACK's rule on the whole cycle doesn't see an f that lives near the finite end: e^-x cos(1e-4 x) on [0, inf) gives 1.8e-56 for 0.99999999 there, with status 0 after 45 values. It costs 15 or 25 more evaluations for most pieces, also where f falls slowly, and the outputs for abs(omega) < 1 aren't SciPy's bits.

## Where it goes
A crate or a module beside quad.adaptive-gk's; it needs `sagebrush-glibm`. In `lib/scipy/integrate.py`, `quad(weight=...)`:
- 'cos', 'sin' with finite ends: `qawo`; with one infinite end: `qawf` (epsrel isn't used there); two infinite ends are a ValueError in SciPy and stay one in Python.
- 'alg', 'alg-loga', 'alg-logb', 'alg-log': `qaws` with `None`, `Lower`, `Upper`, `Both` and wvar = (alpha, beta). 'cauchy': `qawc`.
- `maxp1` and `wopts` can be accepted and ignored; `momcom` and `chebmo` in the full output are made from `moments` (the columns are the levels). `nnlog` is `level`, `iord` + 1 is SciPy's (0 for a single subinterval).
- messages, padding of the lists to `limit`, `complex_func` and the choice above stay in Python.

Nothing was compared with MATLAB's functions.
