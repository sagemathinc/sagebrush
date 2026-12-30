# nu.app-remez: best uniform approximation by polynomials and rationals, with a certificate

## Problem
Input: a real function f on [a,b] (callback returning a double-double; `Dd::from` wraps a
double), an optional weight w > 0, a type (m,k), optional break points where f or w is not
smooth. For r = p/q with deg p <= m, deg q <= k and q without zero in [a,b], let
E(r) = max over [a,b] of |w(f-r)|, and E* = inf E(r). The program looks for r with E(r) close
to E* and returns bounds L and U.

Limits: those of the arithmetic only. |a|, |b| <= 2^1000, b-a >= 2^-900; m, k < 2^29 (indices up to 4(m+1) fit in 32 bits); tolerance t in
[1e-14, 0.5], default 1e-10; `max_iter` is at least 1. Time and memory grow with the degrees and the break points as said under Method.

`f_rel_err` (eta, default 2^-52): the caller's statement that the value v returned by the callback
and the true f(x) satisfy |v - f(x)| <= eta |v|. With eta = 0, f *is* the callback. The weight
is always taken to be exactly what its callback returns. Callbacks should be deterministic. They
are called very close to a, b and the break points (down to neighbouring doubles, near 0 down to 1e-323)
and must be finite there.

## Output (`Best`)
- `r` (`Approx`), exactly of type (m-d, k-d), d = `defect`, whatever its coefficients are; if `status` is
  `Failed`, of the lower type stated in `r.m`, `r.k` instead, and d = 0. `eval` is meant for x in [a,b]; far
  outside, intermediate results can overflow and give NaN. If f comes close to the largest double, r itself can
  exceed it at points inside [a,b]; `eval` is infinite there (1.7e308 cos 3x with weight 1e-300 (2+x), type (3,2)).
  With H = 2^`scale_exp`, numerator support s_0..s_m and denominator support t_0..t_k (m, k here
  those of r):
  p(x) = prod (x-s_i)/H * sum alpha_i H/(x-s_i),  q(x) = prod (x-t_j)/H * sum beta_j H/(x-t_j).
  For m = k the supports coincide and r is the usual barycentric quotient. For k = 0, r is
  *defined* by its Chebyshev coefficients `cheb` (double-doubles) in y = (2x-a-b)/(b-a); the
  barycentric data are computed from them, with m+1 Chebyshev points as support (reference points if [a,b] holds too few doubles for that), and agree with them up to the rounding of
  double-double arithmetic (and of subnormal numbers, where the coefficients are that small). The other published way to force a
  type m != k restricts the coefficients to a null space, which rounding leaves; here
  the type is exact, and the lower bound needs that.
- `reference`: x_0 < ... < x_{m+k+1-d}; `errors`: w(f-r) there, computed from the exact values of p and q and
  rounded (correct to a few units in the last place); `f_values`, `w_values`. The errors alternate in sign whenever L > 0. If `status` is `Failed` the
  reference is that of the lower type and shorter.
- `lower` = L, `error` = largest |w(f-r)| found (the search is described under Method), `upper` = U = error (1 + min(2^-40, t/4)) + eta max|w f| (over the points
  seen); if U is below the normal doubles it is rounded up and one unit is added. All these numbers are those of
  the r returned: where its coefficients are subnormal, and so rounded, the errors are searched again.
- `pole_free`: Some(true) if q is proved to have no zero in [a,b]; None if undecided.
- `status`: `Converged`: U-L <= t U (so also L = U = 0). `NoiseLimit`: not that, but
  U-L <= 40 max(eta, 1e-31) max|w f| (over the points seen). With the default options this is the usual end once E is below
  about 5e-6 max|w f|, because 2 eta max|w f| is then more than t U: for exp on [-1,1] from degree 6 on. It includes f of the type itself up to rounding, with
  L = 0. `NotConverged`: neither, or r cannot be evaluated reliably in double-double arithmetic: at a
  point of the reference the computed weighted error differs from the exact one by more than the larger of
  max(eta, 1e-31) max|w f| and t `error`/10. For a rational r the cause can be a pole and a zero almost together near [a,b].
  With eta near 1e-31 the ordinary rounding is enough, for polynomials too (x^(m+1), m = 77); r is the iterate with the smallest error found.
  `Failed` (k > 0): r is of a lower type, the best one met; L = 0. An iterate whose lower bound is within
  about 0.1% of its error is returned in preference to one without such a bound, unless that one's error
  is smaller by more than 0.1%.

Errors: `Interval`, `TooNarrow` (too few doubles in [a,b] for the points), `Degree`,
`Tolerance`, `Breakpoint`, `FunctionNotFinite(x)`, `WeightNotPositive(x)` (NaN, infinite or <= 0),
`Range` (numbers left the range of doubles), `Cancelled`.

## Method
Trial step on N = m+k+2 points: r with w(f-r)(x_i) = (-1)^i h. With u_i = 1/prod_{j != i}(x_i-x_j),
sum u_i P(x_i) = 0 for deg P <= m+k, and the u_i alternate in sign. Taking P = g p,
p(x_i) = q(x_i)(f_i - (-1)^i h/w_i), for all g of degree <= k:

    sum |u_i| (-1)^i f_i g(x_i) q(x_i) = h sum (|u_i|/w_i) g(x_i) q(x_i).

In a basis of the polynomials of degree <= k that is orthonormal for the weights |u_i|/w_i this is
an ordinary symmetric eigenproblem of size k+1, for every type and every weight (Filip et al.,
Section 4, leave the weighted case as a pencil with two matrices). Two eigenvectors
satisfy sum (|u_i|/w_i) q q~ = 0, so at most one has a q of one sign on the reference; it is
taken. (If f is 0 on the whole reference, r = 0 is taken.) For k = 0 it is h = sum |u_i|(-1)^i f_i / sum |u_i|/w_i. All this is done in
double-double arithmetic: eigenvectors by Jacobi rotations in doubles, repeated in double-double.
For m = k the support is every second reference point; for m != k the supports of p and q are
chosen among the reference points by pivoted Gram-Schmidt on the weighted basis.

Exchange: between neighbouring reference and break points the error is sampled at 7 Chebyshev
points; next to a, b and break points also at distances shrinking by 8 down to neighbouring
doubles. Local extrema are refined by parabolas and golden section. The new reference has one
point per sign run, contains the largest error found, and has no error below |h|. Before the exchange
stops because it is level or makes no progress, the search is repeated with every gap cut in four. Before a level
iterate is accepted, it is repeated once more with [a,b] also cut into 256 equal parts, and the error is
computed at the points where f was called before, from the first call on (at least those of the first 8000 calls). If any of this finds
a larger error, the exchange goes on from there. An iterate returned without having been accepted, or after further exchange
steps (for other types or starts, which call f at new points), is searched in the same way before U is computed. So in every result:
- neighbouring samples of the last search are less than (b-a)/1100 apart (0.217 (b-a)/256), up to the rounding of their
  places to doubles: if [a,b] holds only a few thousand doubles, the distance can be one double more;
- `error` is not below |w(f-r)|, as computed in double-double arithmetic, at any of the first 8000 points where f was called.

Of iterates with equal largest error (to 1e-12) the one with the larger
|h| is kept.

Start: Chebyshev points. If that fails for k > 0, the type is raised step by step along a
diagonal, each reference spread like the last one; then two (or one) more points are tried in each
gap, also by way of types (m,k-1) and (m-1,k). If the type still fails, types (m-d,k-d) are
tried and accepted with defect d if the error has m+k+2-d alternations that are level to the tolerance or
the noise, or if the error is itself at the noise level (then the reference is a set of Chebyshev points, and L = 0).

Cost, with c break points: per step O((m+k)^2) operations for the weights, O(k^3 + (m+k)k^2) for the eigenproblem
(O((m+k)m^2) more to choose supports if m != k), O(m^2) for the Chebyshev coefficients and O(S (m+k))
for S error samples. S is about 10 (m+k+c) plus up to 700 near each end and break point (samples down to the
neighbouring doubles), four times the first part in the finer search, and about 2100 (sample points) plus up to 8000 (earlier points) more
in the last one. To this comes the refinement of the local extrema found among the samples: some 25 values of f and r for each
on a smooth error, at most 200 (at most 400 in the last search). Where the error is rounding noise a large part of the samples are extrema,
and the refinement is most of the work: exp on [-1,1], default options, takes one step and 118002 values of f for m = 20, 309438 for m = 100,
1240317 for m = 500, against 10722 values in 6 steps for |x|, m = 20. Choosing the new reference among e extrema takes up to O(e^2). At most 20 max_iter steps in all. `cancel` is asked in all these loops,
also inside the exact arithmetic: at most 5 ms apart in the runs measured (types (1500,0), (2000,0), (150,150), (300,100), and (500,0) on [-5e-324, 2^1000]),
beside the time of a call of f. Of the exact values of p and q at the reference about 8 MB are kept, the others are computed twice.

## What is proved
1. **L <= E***, if eta is right. Checked in integer arithmetic on the returned doubles: the
   reference increases, q has one sign on it, f-r alternates in sign, and
   w_i(|f_i - r(x_i)| - eta|f_i|) >= L at each point. *Proof.* Let F be the true function. By the margin
   F-r has the same signs, and w|F-r| >= L. Suppose r~ = P/Q of type (m,k), Q without zero in
   [a,b], had w|F-r~| < L at all x_i. Then r~-r has the sign of F-r at each x_i, so with q and Q
   of one sign, Pq-pQ alternates in strict sign on N = m+k+2-d points and has N-1 = m+k+1-d
   zeros. Its degree is at most m+k-d, as r is of type (m-d,k-d); so it is 0, a
   contradiction to the strict signs. (de la Vallee Poussin; Pachon and Trefethen, Theorem 2.2,
   for polynomials.) This holds for every status with L > 0. If the check fails, L = 0.
2. **`pole_free = Some(true)`**: q has no zero in [a,b]: in integer arithmetic. The
   interval is cut in halves until for each part, moved to [0,1] as P of degree n, the coefficients
   of (1+u)^n P(1/(1+u)) have no two opposite signs. Then this polynomial is not 0 for any u > 0, so P has no zero in
   (0,1); the ends of all parts are checked by their signs. A double zero is
   never decided so: after max(3000, 75 k) parts, or when the undecided parts hold more digits than 16 of them halved 600 times, the answer is None, undecided.
3. **The type of r** is exact (multiply out the formulas above).
4. **`prove_upper`** returns a proved upper bound for E(r) if the caller's `slope(l,r)` bounds
   |(w(F-r))'| on [l,r]: on a cell |e| <= (|e(l)|+|e(r)|)/2 + slope (r-l)/2, with the end values bounded
   in integer arithmetic. It halves the worst cell until the bound is at most `target`, or `cells` cells exist, or
   the worst cell is one that cannot be halved. The number of cells grows like
   slope/(target - E) near the extrema, so it is for modest accuracy.

## What is not proved
- U is numerical: the largest value found, padded. The samples are up to (b-a)/1100 apart, so an error peak narrower
  than about (b-a)/500 can be missed: a spike, a fast oscillation (hundreds of periods on [a,b]), the
  neighbourhood of a singularity that is not declared as a break point. `Converged` and `NoiseLimit` therefore mean what
  they say *if* U is right.
- With eta = 0 the rounding noise of a callback that computes in doubles is part of f, and the search does not find its
  largest value: U can be too small by about the noise. This is more than t U as soon as the noise is above t U, also when
  the error is far above the noise, and the status is `Converged` all the same: exp on [0,3], degree 10, has
  U = 9.976933502e-9 and an error of 9.976933607e-9 at x = 2.94063. With eta at the true noise (the default for a
  function correct to an ulp or so) U contains it.
- No convergence claim, for polynomials or rational types. Polynomials of degree 40 and more for an oscillation that they
  cannot resolve often end as `NotConverged`, some with an r worse than r = 0: sin(200x+0.3) on [-1,1], degree 100, stops
  after 9 steps with L = 0.0902, U = 2.2645, while E* <= 1. L and U are right for the r returned.
  For rational types failures are not rare (in 2500 random problems with common functions about 10 %, mostly with eta = 0). `Failed` and
  `NotConverged` say nothing about the existence of a non-degenerate best approximation.
- With `defect` d > 0, L and U refer to E* of the type asked for, (m,k). At the noise level the
  defect is only the type of r, not a statement about f.
- The double-double arithmetic has no proved error bound; nothing above relies on one.
- Complex approximation and approximation on several intervals are not offered.

## What existed before
In Sagebrush only `lib/scipy/signal/_design.py`, `remez`: FIR filter design in Python
(piecewise desired response on a fixed grid, weighted cosine sums). Nothing for a general f,
no rational case, no certificate, nothing in Rust.
