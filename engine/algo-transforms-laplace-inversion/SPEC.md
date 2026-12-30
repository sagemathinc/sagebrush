# quad.laplace-inversion: numerical inverse Laplace transform, and transforms of given functions

F(s) = int_0^inf e^(-s t) f(t) dt for Re s > s0. Given F, compute f(t) for t > 0; given f, compute F(s).
Everything is in double precision unless "dd" (pairs of doubles, about 31 digits) is said. [Keys] are listed in PROVENANCE.md.

## What our code already has
`lib/_sage_expr.py` (`laplace`, `inverse_laplace`) has a symbolic table for elementary functions and rational F.
Nothing numerical was found in engine/ or lib/. This pack is new code, calls none of ours and uses std only.

## Common input (`Options`)
- F: a callback C64 -> C64 (`f64 -> f64` or `Dd -> Dd` for the methods with real s). Times: 1e-290 to 1e290, as many as memory holds.
  Contours (`talbot`, `talbot_interval`, and so `invert`) go left of the abscissa: there the callback must be the analytic continuation of F, with its
  **branch cuts inside the contour**, for instance from each branch point straight to the left. The library cannot see a cut that crosses the contour. J0: write
  1/(sqrt(s-i) sqrt(s+i)). 1/sqrt(s^2+1) with the principal root has cuts up and down from +-i, and with +-i listed `talbot` then gives
  wrong values, usually with `ToleranceNotMet` (tolerance 1e-3, cotangent, t = 5.43: -0.037 with estimate 0.032 for -0.0309). No `Converged` value off by more than 3 targets was
  found (RESULTS.md), but nothing rules one out. `euler`, `dehoog`, Weeks, the real-axis methods and the limits only use
  Re s > s0, so there any correct form of F will do.
- `abscissa` s0: no singularity of F has real part > s0. Default: the largest real part in `singularities`,
  or 0 when that list is empty. A listed singularity to the right of a given `abscissa` is an error.
- `singularities`: the known singular points. The library trusts the list: it cannot see what is missing in it.
  **With an empty list no inversion method answers `Converged`** (except for 0 < t < `delay`, where the value
  is 0 by definition, and for `Rational`, which knows its poles). An unlisted singularity right of the abscissa used breaks the
  assumptions: 1/(s-2) with nothing listed and the default abscissa 0 can give wrong values with `Unverified` or `SingleMethod`.
  **A complete list is not enough for `euler`, `dehoog`, Weeks and the real-axis methods**: f can oscillate without a singularity off the
  real axis, and any other part of f hides that. F = (1 + e^(-c/s))/s has the only singularity 0, f = 1 + J0(2 sqrt(ct)). For large c t these
  methods give 1 with a tiny estimate: the real-axis methods from c t of about 30 on (Stehfest, c = 24, t = 7: 1.00001 for 1.157), `dehoog` from about 100
  with several times in a window and from 2500 with one, Weeks from c t_max of about 500 on (t_max of `weeks_search`; then at early t too), `euler` from about 5000. So they never answer `Converged`, only `Unverified`.
  A list that leaves out some of the poles is as bad: floor(t) with only 0 listed gives t - 1/2, often with `Converged`.
  **Periodic f with jumps or corners** (square wave, staircase, sawtooth, triangle) has infinitely many poles. With nothing listed `talbot`,
  `talbot_interval`, `euler` and `dehoog` alone are wrong there in most of their `Unverified` values, also far from the jumps, with estimates
  near 1e-9 (counts in RESULTS.md). Use `invert`, which claims few values of them once t is past the first jump or corner, and nearly all of those are right.
- `delay` c >= 0: the callback is G and the transform is e^(-c s) G(s). Then f(t) = g(t - c) for t > c, 0 for t < c;
  at t = c the value is NaN with status `AtJump`.
- `real`: f is real, F(conj s) = conj F(s); only nodes with Im s >= 0 are used. With `real = false` both halves are.
- `abs_tol`, `rel_tol` (1e-8): the target is max(abs_tol, rel_tol |f|). `n`: fixes the number of nodes or the order.
- `cancel`: polled between groups of evaluations; gives `Error::Cancelled`. `forward` can make about 1700 calls of f between two polls (13333 with `n` = 12). `Rational::from_coefficients_until` and `from_poles_until` poll about every 10 ms.

## Output (`Inversion`)
`values`, `errors` (estimates, **not bounds**), `status` per time, `evaluations` (calls of F; 0 from `Weeks::inversion`, whose
calls are in `Weeks::evaluations`).
- `Converged`: the (finite) estimate is within the target and the contours used enclose every listed singularity (`talbot_interval`: with enough nodes, and at coarse tolerances
  with room to spare, section 1). Only the
  methods with a contour around the singularities have it: `talbot`, `talbot_interval`, and `invert` where Talbot's value and another one agree;
  also `Rational`, `forward_samples`, and the value 0 before a delay. It is not a proof.
- `Unverified`: the estimate is within the target, but nothing confirms that the nodes see all of f: nothing was listed, a listed
  singularity was ignored by the next rule, `talbot_interval` had too few nodes to tell, or it is the best
  that the method can say (`euler`, `dehoog`, Weeks, `stehfest`, `stehfest_dd`, `invert_real_axis`, `forward`, `final_value`, `initial_value`).
- A listed p with (Re p - s0) t < -37 *can be ignored*: e^(pt) is below e^-37 e^(s0 t). **That is no bound for its part of f**: the part has
  the residue and, for an m-fold pole, t^(m-1) as factors, which the library does not know, and with an abscissa given too large e^(s0 t) is no measure of f. So a value for
  which such a p was ignored is never `Converged`, but it can be `Unverified` or `SingleMethod`, and **entirely wrong with a small estimate, although the list is complete**:
  with 6.75 (s-p)^-7, p = -0.033 + 7.7i and its conjugate, `abscissa` = 0, tolerance 1e-6, t = 1365, `talbot` and `dehoog` give 0 for 0.000986, `Unverified`; for cos(1000 t) with
  `abscissa` = 1, tolerance 1e-2, t = 37.2, `talbot` gives -0.0027 for -0.92 if F is written as the sum of its two poles, and -3.7e-7 if it is s/(s^2 + 10^6), both `Unverified`. Do not give an abscissa larger than needed.
  A listed p is ignored for no other reason. `talbot` first looks for an N that encloses all listed p, and ignores such a p only if there is none; `invert` then
  treats the list as not complete (section 8). `talbot_interval` ignores no p. With the parabola and the hyperbola, in both functions, p moves the contour to the right, ignored or not (below). If that makes the terms overflow the status is `OutOfRange`:
  1/s + 1/(s-p) + 1/(s-conj p), p = -1 + 1000i, at t = 50. Leave such p out of the list there, or use the cotangent contour.
- `ToleranceNotMet`; `OutOfRange`: overflow of the value, e.g. of e^(s0 t), or of a number on the way to it (Weeks for e^(-t) at t = 1e120); `AtJump`.
- `SingularityOutside {index}`: that singularity is on the wrong side of the contour for every allowed N (with `n` given and for `talbot_interval`: of
  one of the three contours used), or the method does not resolve it (rules below).
- `SingleMethod`, `MethodsDisagree`: only `invert`, `invert_real_axis`.

- At very late times a shift by a multiple of 1/t can be lost in s0: 1/(s+1) with -1 listed at t = 1e100 can then be evaluated at the pole itself,
  and the answer is `NonFiniteTransform` with the node -1. The default contour has no node on the real axis: `talbot` gives 0, `Converged`, there, and `invert` 0, `SingleMethod`.

Errors: `TimeZero` (its text names the initial value theorem), `BadTime`, `BadParameter`, `TooLarge`,
`NonFiniteTransform {node, time_index}`, `NonFiniteFunction {t}`, `RootsNotConverged`, `Cancelled`. An error ends the whole call: one time at which F overflows loses the values at all other times too.

## Methods
**1. Contours** (`Contour`, `talbot`, `talbot_interval`). f(t) = sum_k w_k e^(z_k t) F(z_k), with z shifted by s0. `Contour::nodes` and
`weights` hold the nodes with Im z >= 0; the terms of the conjugates of those off the real axis must be added.
- `Cotangent`, N even, 4..128 (automatic: 12..64): z = (N/t)(0.5017 q cot(0.6407 q) - 0.6122 + 0.2645 i q), midpoints of
  (-pi, pi) [DW (15)]. Published rate 3.89^-N for singularities on (-inf, s0].
- `FixedTalbot`, M nodes, 4..128: [AW (42)-(43)]. Published: about 0.6 M digits.
- `Parabola` z = mu (1 + iu)^2 and `Hyperbola` z = mu (1 + sin(iu - a)), nodes u = kh, |k| <= n, n in 4..200: one node set for
  t in [t0, L t0]. The parameters are those of [WT] (3.12), (4.11)-(4.12). In short: with d = half
  angle of the sector that holds the singularities and t1 = L t0, three error terms are made equal.
  Parabola: exp(-2 pi/h) (shift of u up to the axis), exp(2 pi/h - pi^2/(h^2 mu t1)) (best shift down),
  exp(mu t0 (1 - (hn)^2)) (truncation). Hence mu t1 = pi/(4h), hn = sqrt(8L+1), rate exp(-2 pi n/sqrt(8L+1)).
  Hyperbola: exp(-(pi^2 - 2 pi a - 2 pi d)/h), exp(mu t1 - 2 pi a/h), exp(mu t0 (1 - sin a cosh(hn))). With A = hn:
  mu t1 = (4 pi a - pi^2 + 2 pi d)/h, cosh A = ((pi - 2a - 2d)L + 4a - pi + 2d)/((4a - pi + 2d) sin a), rate exp(-B n),
  B = (pi^2 - 2 pi a - 2 pi d)/A; a maximises B (golden section). B = 2.3157 for L = 1, 0.7152 for L = 50 (d = 0).
  These are exponents, not bounds.

  `talbot` uses the interval kinds with L = 1. `talbot_interval` splits the times into windows of ratio <= `window`
  (default 50). When listed singularities p are off the real axis, s0 is moved right to max(Re p + |Im p|), so that all lie in
  a sector of half angle <= pi/4.
- Side test (`Contour::encloses`). Im z increases along the upper half of each contour, so p is left of it iff
  Re p < Re z(q) at the q with Im z(q) = |Im p|. The two Talbot contours end, so also |Im p| < Im z(pi). *Necessary* for
  p to be enclosed (`Contour::min_nodes`): N > |Im p| t/(0.2645 pi) = 1.2034 |Im p| t (cotangent), M > |Im p| t/(0.4 pi) (fixed).
  For Re p = s0 the cotangent contour needs N > 3.06 |Im p| t. So sin t is out of reach with N <= 64 for t above about 21.
  With `n` given, and for `talbot_interval`, all three contours that are compared must enclose p: two that leave it outside agree on
  the value without its part (-0.07 +- 12.45i at t = 1.695, parabola, tolerance 0.01: 0.19 with estimate 0.009 for -0.48).
  A singularity left of the end of a Talbot contour and above it counts as outside too. `talbot` answers `SingularityOutside` for a p that is outside, unless the rule above lets it ignore p.
- Error estimate of `talbot`: max(|f_N - f_N'|, w |f_N - f_N''|) for the last three N (steps of 4; 3 for the automatic interval kinds; with `n`
  given n-4, n-8, or n+4, n+8 for small n), w = target/(1e-4 |f_N|), but at least 1/100 and at most 1. So where the target is 1e-4 of the value or more, **three rules must
  agree within it**; for finer targets two must, and the third within about 1e-4 |f_N| (for targets below 1e-6 |f_N|: within 100 targets). At the published rate the older difference is
  far below the first one, but a listed pole of any order, 1 included, that lies near a contour spoils the rate, and then two rules, or all three, can agree by accident.
- `talbot_interval`: the larger of the differences to the rules with 3n/4 and 7n/8
  nodes (n+1 and n+2 for n < 8). Without `n` its n is 1.4 (ln(1/tolerance) + (shift - s0) t1)/rate + 4, 8 to 200, the tolerance taken as 1e-6 where it is coarser. `Converged` also
  needs that n is not below this number for 1e-6 (where `n` is given), and that the estimate is within p times the target, p = 1e-6/tolerance, but at least 1/100 and at most 1; otherwise the answer is `Unverified`, also
  for many right values. A contour that was
  moved right of s0 has terms e^((shift - s0) t) times larger, which must cancel. If 200 is not enough the status is
  `ToleranceNotMet`; shorter windows help. These rules are heuristics: neither function measures how far a listed pole is from the contour, nor knows its order, so
  `Converged` can still be wrong. **`talbot`, also with all poles listed and of order 1 and 2: a few in a million `Converged` values are off by more than 3 targets, the worst seen by 112.**
  That one: f = 2 Re[(-0.1222 + 0.0539i) e^(1.4631i t) + (0.0181 - 0.0252i) t e^((-0.007 + 1.2673i) t) + (-0.0814 + 0.4856i) t e^(0.0548i t)], the 6 poles listed, both tolerances 1e-6, t = 8.0054:
  -5.0198327 with estimate 3.5e-6 for -5.0192712. It was seen for the cotangent contour and the parabola, at low and high orders, also with one pair of simple poles (10 targets). The check is a second
  method or a second contour: `invert`, and `talbot` with the fixed contour, are right in both cases (RESULTS.md, "What is left").
  `talbot_interval` with a small `n` given can be `Unverified` beside a value several targets off (16 in examples/left.rs). Added in both: the size of
  the outermost terms, rounding 4 eps sum |w_k e^(z_k t) F(z_k)|, and an underflow term.
- A factor e^(-cs) in F grows along the contour when t < c, and the sum is then useless: that is what the outermost terms show. Use `delay`.

**2. Euler** (`euler`): [AW (36)-(38)], M in 2..30 (automatic: 13..19); nodes on one vertical line right of s0, so any
singularities left of s0 are allowed. *Proved*: if |g| <= C for g(t) = e^(-s0 t) f(t), and the Fourier series is summed exactly,
the error is at most C e^(s0 t)/(10^(2M/3) - 1). (Poisson summation gives g(t) + sum_{j>=1} 10^(-2Mj/3) g((2j+1)t).) The error
of Euler summation itself is estimated, not bounded: max(|f_M - f_(M-2)|, |f_M - f_(M-4)|/10) (M+2, M+4 for small M).
Rounding grows like 10^(M/3) eps. f must be smooth near t.
*Terms that rise*: if |F| is larger on the upper half of the nodes than on the lower one, M times the largest term times the same
ratio is added to the estimate; if the ratio is above 100, or F is 0 at all nodes (underflow?), the estimate is infinite. This is a
heuristic for what a list cannot tell: e^(-c/s)/s, f = J0(2 sqrt(ct)), oscillates though its only singularity is 0. It works for this F alone, not
beside another part of f (see `singularities` above). At best `Unverified`.
Rule for listed p: |Im p| t <= 2.5 M, otherwise `SingularityOutside`.

**3. de Hoog, Knight, Stokes** (`dehoog`): f(t) ~ (e^(g t)/T) Re[F(g)/2 + sum_{k=1}^{2M} F(g + i k pi/T) z^k],
z = e^(i pi t/T), T = 2 t_max of a window (ratio <= `window`, default 10), g = s0 - ln(disc)/(2T), disc = a tenth of the larger
tolerance within [1e-12, 1e-4], as a continued fraction by the quotient-difference scheme [DLMF 3.10(ii)] with an estimated tail.
*Estimate*: the largest of the differences to two shorter fractions, plus disc times the size of f, plus rounding of the terms, plus
rising terms as for Euler (here already from half the largest lower term); and the difference to a second, independent set of nodes,
T = 1.6 t_max and disc/100. That difference shows two things nothing else shows: rounding noise in the scheme, and the aliases
disc^j e^(-2Tj s0) f(t + 2Tj), j >= 1, which are small only if e^(-s0 t) f(t) does not grow. For f = I0(2 sqrt t) at t = 100 they are
larger than f, and the status is `ToleranceNotMet`.
*Tail, derived here*: if the last two coefficients a = d_{2M-1}, b = d_{2M} repeat, the tail R satisfies R = bz/(1 + az/(1+R)),
so R = -h + sqrt(h^2 + bz), h = (1 + (a-b)z)/2. The original paper was not available to us.
M in 2..60, default 20, or 28 when a listed singularity needs it. Rule for listed p: |Im p| t_max <= min(M, 28).
A larger M does not reach further in doubles (examples/reach.rs). At best `Unverified`.
The rule for p was measured for orders 1 and 2 only. With a listed pole of higher order within it (seen from order 6 on) an `Unverified` value can be many targets off:
t^5 cos t at t = 1.57, tolerance 1e-3, gives 0.0195 with estimate 5.1e-4 for 0.0076; one case with poles of order 2 and 11 is 21 targets off with an estimate of 0.3 targets (examples/left.rs).

**4. Gaver** (`stehfest`, `stehfest_dd`): s = s0 + k ln2/t, k = 1..N, N even, 4..30 (`stehfest_coefficients`: exact fractions, also for N = 2).
`Salzer` = Stehfest [AW (31)-(32)]; `WynnRho` = rho algorithm on the Gaver functionals [BL A.3, AW (28)], even columns only.
`wynn_rho` itself takes any number of terms (quadratic time, no cancel check: 0.07 s for 1000).
Estimate: max(d1, d2/2, d3/4, d4/8, d5/16, 10^(-0.45 N) |f|), d_j the difference to the value for N - 2j, plus rounding; without `n` the N >= 10
with the smallest estimate. Neighbouring values agree by accident also for smooth f, for instance for 1/(s (s+1)^8) near t = 13; with three differences only, and N
from 4 on, that gave wrong values with small estimates. With five none was found for this kind of f (RESULTS.md); that is no proof. It is infinite if the largest |k F(s0 + k a)|, a = ln2/t, over k > N/2 is at least twice that over k <= N/2.
*For f >= 0 it is never more than twice*: then F falls, so 2k F(s0 + 2ka) <= 2 (k F(s0 + ka)), and for odd k = 2j+1 > N/2,
j + 1 <= N/2 and k F(s0 + ka) <= 2 (j+1) F(s0 + (j+1)a). (F = 0 at all nodes counts as underflow.)
Sums in dd. In `stehfest` ln2/t is rounded to 46 bits first, so for s0 = 0 every node k*(ln2/t) is an exact double; this moves
t by at most 2^-46 relatively. F itself is only known to 1e-16, which the coefficients amplify: 5 to 7 digits is what a double
callback gives; `stehfest_dd` takes a dd callback. At best `Unverified`. `digits`, which
is an estimate like the one it comes from: min(-log10(estimate/|f|), 0.45 N), rounded down, never negative.
Rule for listed p: |Im p| t <= 0.15 N. Near a jump or a corner of f the sums are a smoothed one and can be wrong with a small estimate; so can those of `euler`.

**The three rules 2.5 M, min(M, 28), 0.15 N are measured** (examples/reach.rs: F = 1/(s-iy) and 1/(s-iy)^2), not proved.

**5. Weeks** (`weeks_expand`, `weeks_search`): f(t) = e^(sigma t) sum a_n e^(-bt) L_n(2bt) [WF (3)-(5)], 2N midpoints on the circle,
FFT; N a power of two, 4..2^26 (its 2N complex numbers then take 2^31 bytes), default 32. *Proved* (exact arithmetic, a_n the exact coefficients, sigma > s0, the series absolutely
convergent): the error is at most e^(sigma t) (2 sum_{n>=N} |a_n|), by |e^(-x/2) L_n(x)| <= 1 [DLMF 18.14.8] and aliasing.
The estimate uses S = the sum of the computed |a_N|..|a_{2N-1}|. *Listed p*: the generating function sum a_n w^n is singular at
w = (p - sigma - b)/(p - sigma + b), so p adds a part to a_n that falls like r^n, r = 1/|w|, |w|^2 = 1 + 4b(sigma - Re p)/|p - sigma + b|^2.
S is multiplied by 1/(1 - r^N), the ratio of the whole tail to the computed part for a simple pole with the largest r.
*Slow tails*: if F has a branch point at infinity, a_n falls only like a power of n. The sums over N/2..N, N..2N, 2N..4N then fall by one
ratio q, so S is multiplied by at least 1/(1 - q), q = S/sum_{N/2<=n<N}|a_n| (infinite for q >= 1; not if S is below 4 N eps sum|a_n|). For a_n that
fall like 1/(n ln^2 n) this is still about half of the tail. An expansion made for t near 1 and used at very early times can be wrong by a few times the
estimate: F = 1/(s (1 + ln(1+s))^2), sigma, b from a search for t = 1, tolerance 1e-2: 0.0255 with estimate 0.0067 for 0.0018 at t = 1e-10. At best `Unverified`. Rule:
N ln|w| >= 2, otherwise `SingularityOutside`. Singularities given to `inversion` count like those given for the expansion.
If |F| is not smaller at the outermost node than at all others the estimate is infinite: what makes f oscillate may lie beyond. Another part of f
hides this too.
Search: minimise e^(sigma t_max)(sum_{n>=N}|a_n| + eps sum_{n<N}|a_n|), with the first sum estimated as S/(1 - r^N),
the total error idea that [Kano] describes; grid, then golden sections. A local search: no optimality claim.

**6. Forward** (`forward`, `forward_samples`). Callback: t = c exp(x - e^(-x)), c = 1/(Re s - s0), trapezoidal rule, step halved
from 1 down to 2^-4 at least, until max(|T_h - T_2h|, |T_h - T_4h|/10) + rounding + cut end is within the target; t from
max(e^(-633) c, 2.2e-308) to about 100 c. *Cut end*: with a the smallest node and |t f(t)| ~ t^q there (q from the two smallest nodes, limited to
[1e-18, 1]) the part of |f| below a has the integral |a f(a)|/q. Needs Re s > s0. Allows integrable powers at t = 0, but t^(q-1) loses the part
e^(-633 q)/Gamma(q+1) of its value: 1e-14 at q = 0.05, 3e-6 at 0.02, half at 0.001; then the estimate shows it. 1/t, which has no
transform, gives `ToleranceNotMet` with a huge estimate. **A callback is known at the nodes only, so the status is at best `Unverified`**: a pulse
that falls between all nodes gives 0 with estimate 0, and at tolerances above 3e-2 a fast oscillation can be missed too (sin(527.8525 t), s = 1.2937375, both tolerances 0.049: 0.0548 with estimate 0.0013 for 0.0019). Split the integral at jumps and pulses, or use samples. Jumps that are seen,
and |Im s| >> Re s - s0, converge slowly and usually end as `ToleranceNotMet`. A non-finite f(t) is an error up to t = 40 c and left out after that (e^(-s0 t) f is assumed bounded).
Samples: exact integral of the piecewise linear function from the first to the last sample (equal times = a jump), plus a
tail: none, constant, or exponential. The error there is rounding only, underflow included, and so is what cancels near a zero of the transform of a segment (e^w = 1 + w, w = s times its length). Its estimate has the factor |s| times the end of the segment, so where that is large
(above about 1e7 for a relative tolerance of 1e-8) a right value can be `ToleranceNotMet`; so can one whose terms are below about 1e-300, or lost to underflow, if `abs_tol` is 0.

**7. Rational F** (`Rational`): f(t) = sum_i sum_j A_ij t^(j-1)/(j-1)! e^(p_i t), A_ij from truncated Taylor series, in dd.
`from_poles`: poles and multiplicities are taken as exact, at most 960 with multiplicity: a product of that many differences of poles, scaled to |p| <= 1, still
has all its digits in dd. `from_coefficients` (degree <= 960, but a denominator whose scaled coefficients fall below 1e-250 is refused): Aberth
iteration in dd; a group of m computed roots becomes one m-fold pole if the first m Taylor coefficients of the denominator there
vanish to dd rounding. So (s+1)^3 gives a triple pole, but (s+0.1)^3 with coefficients rounded to doubles gives three close
poles, which is what those coefficients mean. `from_coefficients_near` starts the iteration from rough roots that the caller has; the rest is the same.
The numerator can have any degree. A polynomial part gives deltas at 0:
`impulses` (coefficient k belongs to the k-th derivative of delta), not part of f(t) for t > 0.
`clustered` = two distinct poles closer than 1e-3 of the largest modulus.
Error estimate: first order rounding bounds of the coefficients and terms, plus the size of the first order change of f that makes
up for denominator minus prod (s-p)^m (computed as the inverse transform of N R/D^2). It does not contain the rounding of
the input. Digits lost to underflow are in the estimate of f. `impulses` and `Pole::coefficients` have no estimate: all coefficients of the numerator are
scaled by one power of 2, so one that is about 1e-308 times the largest or less can become 0 ((1e300 + 1e-300 s)/(s+1) gives the impulse 0). Poles or denominators that cannot be scaled to 2^e x without underflow are
refused. `transform` has no estimate: its error is about eps times the size of the largest partial fraction, much more than eps |F| where
they cancel. Several groups of nearly equal multiple poles can cancel more than the 31 digits of dd: then the
estimate is large, up to more than |f| itself. The estimate has no margin (on 1500 ill-conditioned denominators the true error came up to 0.88 of it).
`from_coefficients` refuses a denominator whose computed roots do not give it back, with `RootsNotConverged` (1 of 1224 ill-conditioned ones of degree 10 to 60).

**8. `invert`**: Talbot and Euler; if they do not agree, if nothing is listed, or if no contour of `talbot` encloses all that is listed, also a Fourier series with 256 terms before Euler summation
(a = 11.5; compared with 192, 209, 223 and 240 terms), which sees singularities up to |Im p| t = 600 (with listed p beyond that it is not used). `Converged`: two of them
agree within twice the target, the better estimate reaches it, Talbot's value is one of those that agree, and its contours enclose all listed singularities
(else `Unverified`). `SingleMethod`: only one reaches the target, or
only the two Fourier sums agree, whose nodes lie on one side of the singularities and miss the same things. Nothing confirms such a value: it can be wrong where f oscillates fast; if that is the long series, a second one with a = 14 has confirmed that aliases f(3t), ... do not matter.
`MethodsDisagree`: the difference is more than ten times both estimates plus twice the target; then the error is the difference.
If the long series is used and still moves by more than the target and 1e-6 of the usual size of f, the answer is `ToleranceNotMet`, also if
Talbot's own estimate is small: its nodes hardly feel poles outside the contour. This refuses many right values of an f with a jump whose `delay` is
not given. If |F| still rises at the end of the long series, the answer is `ToleranceNotMet` with an infinite estimate.
*Above the nodes*: with nothing listed, with a listed p outside Talbot's contours, or without Talbot's agreement, a success also needs that |F| does not rise at 40 heights from 268 pi/t to 1200 times that. For smooth f, and for
finitely many oscillations that lie below, F falls there; for a periodic f with jumps or corners |F| goes up and down for ever. This
is a heuristic. An F that is not finite there ends the test without an error.
**Limits**: a listed p that is ignored, with |Im p| t above 600, can still be missing in a value that is `Unverified` or `SingleMethod` (RESULTS.md). (1 + w e^(-c/s))/s with 0 listed and c t above 1e5, where Talbot's terms overflow: `SingleMethod` with the value 1 for w = 0.01
and 0.0001 (for w = 1 and 0.3 the heights above the nodes show it). Unlisted singularities at |Im p| t > 800 can still give a wrong value with `Unverified` or `SingleMethod` if their
part of F is small beside the rest (e^-t + sin(t)/1000 at t = 850), or if F cannot be computed above the nodes. For periodic f a few wrong claims are
left at mild tolerances (floor(t) at t = 1.334, tolerance 1e-2: 0.828 with estimate 0.0065). An F that overflows left of its singularities (e^(-c/s) for
large c t) can end as `NonFiniteTransform` if Euler gives nothing either. Just beside an unlisted jump of f (examples in
RESULTS.md) `euler` and the real-axis methods can give a wrong value with a small estimate; for `invert` none was seen there on a single step, which is no proof.
**`invert_real_axis`**: Salzer and Wynn rho, compared in the same way, but at best `Unverified`: both use the same nodes and miss fast
oscillation in the same way, whatever is listed (above: 1 + J0(2 sqrt(ct))). For 1/(s^2+1) with
nothing listed, t = 77.3, tolerance 1e-6, the answer is -9e-8 with `SingleMethod`; sin t is 0.946.

**9. `final_value`, `initial_value`**: Richardson extrapolation of s F(s) for s -> 0+ or inf, along a * 2^(-k) or a * 2^k, k < 40.
a = `start`, or half the smallest listed |p| > 0 (for `initial_value` twice the largest) where that is farther along: before s has
passed all time constants, s F(s) can look constant at a wrong value. **A list does not cure this**: a branch point at 0 has no |p| that tells its time constant.
(1 + e^(-100 sqrt s))/s, f = 1 + erfc(50/sqrt t), has the limit 2; from `start` = 1 the answer is 1 after three calls, estimate 8e-15. So the status is
at best `Unverified`; choose `start` beyond the slowest time constant. Only `initial_value` with a `delay` answers 0 and `Converged` at once, because f = 0 before the delay.
*Estimate*: with v_k the extrapolated values, d_k = |v_k - v_(k-1)|, and q the largest of the last two ratios d_k/d_(k-1) and of the same two
ratios for s F(s) itself: max(d_k, |v_k - v_(k-2)|) + d_k q/(1 - q) + rounding, and infinite if q > 0.75. (Changes that go on to fall by q add up to
d_k q/(1 - q).) A success needs an estimate within the target and either two d_k in a row below 1/1000 of the target (or rounding), or k = 39 and
ratios that agree within a tenth.
*Slow limits*: one that is reached like s^p converges only by the factor 2^-p per step. p = 1/2 usually meets a tolerance of 1e-4 (after up to 40 steps), not 1e-8.
For p below about 0.42, and for limits that are reached like 1/ln s (flow to a well, or heat flow from a cylinder, held at a constant value:
F = K1(sqrt s)/(sqrt s K0(sqrt s)), f ~ 2/ln t), the answer is `ToleranceNotMet` unless `start` lies so far along that s F(s) hardly changes.
This is a heuristic. An F near the largest double can give the estimate NaN, with `ToleranceNotMet`. A slow part that is small beside a power of s can hide below it until the last s: RESULTS.md counts such claims.
If f has a limit the theorem says it is this number; a finite result does **not** prove that f has a limit (sin t gives 0).
With `singularities` given, `final_value` answers `SingularityOutside` for one with Re >= 0 other than 0.

## Cost
Calls of F per time (real f): cotangent N/2, fixed M, interval kinds n+1, Euler 2M+1, each summed over the N tried (at least three);
the long series 269, or 538 if it is preferred to the short sums, and up to 40 above it, also with a list if Talbot's value is not confirmed or a listed p is outside its contours (twice all this for complex f); de Hoog 2(2M+1) and `talbot_interval` about 21n/8 per window; Gaver N;
Weeks N per expansion, about 111 N for a search. Weeks FFT O(N log N); Rational O(d^2) per pole, plus Aberth O(d^2) per step and
root, at most 600 steps. `final_value` and `initial_value`: at most 40.

## What is not proved
All error estimates, and so every status; the convergence rates (published, and measured in RESULTS.md); the reach rules; correctness for an F that
breaks the assumptions above. There is no MATLAB here: no comparison with `ilaplace`.
