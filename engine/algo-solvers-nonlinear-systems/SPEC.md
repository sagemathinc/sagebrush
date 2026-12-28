# nu.opt-nonlinear-systems: systems of nonlinear equations and fixed points

Rust, std only. Crate `nu_opt_nonlinear_systems`.

## What exists already in our code
`lib/scipy/_minpack.py` (Python): MINPACK's hybrid method and Levenberg-Marquardt for
`scipy.optimize.root(method='hybr'|'lm')`; the option `band` saves evaluations for the differences, the factorisation is dense. `lib/_matlab_optim.py`: `fsolve`.
There is no Rust version, and nothing there for line-search Newton, coloured differences, banded Jacobians,
restarted or limited-memory Broyden, Newton-Krylov, Anderson, Steffensen, Wegstein, bounds with a
projected Newton step, or deflation. This pack does not reproduce MINPACK's iterates.

## The problem
`solve`: given F: R^n -> R^n by callback and a start x0, look for x with F(x) = 0, optionally with l <= x <= u.
`fixed_point`, `steffensen`, `wegstein`: look for x = G(x).
Scales: typx_i > 0 and typf_i > 0 (default 1). Write Fs = F/typf, Js = diag(1/typf) J diag(typx), and a step
s = typx * ss. |.| is the 2-norm unless said otherwise.

### Callbacks (trait `Problem`; `from_fn` wraps a closure)
| method | meaning | needed for |
|---|---|---|
| `f(x, out)` | F(x), or G(x) for the fixed-point functions | always |
| `f_columns(xs, k, out)` | F at k points stored one after the other; default: a loop over `f` | differences |
| `f_complex(re, im, ore, oim)` | the analytic continuation of F | `Derivative::Complex` |
| `jacobian(x, out)` | J by columns, or its nonzeros in the pattern's order | `Derivative::User` |
| `jv(x, v, out)` | J(x) v | `user_jv` |
| `precondition(x, v, out)` | an approximation of J(x)^-1 v | `use_preconditioner` |
| `accepted(x, f, control)` | told of every step taken: the point, F there, the step's factor or radius; an error ends the run with `Aborted`, and F is not called again. Default: nothing | never |

A callback returns `Err(NotFinite)` for "outside the domain", `Err(Abort)` to stop everything, `Err(Unsupported)` if it
is not there. A value that is NaN or infinite counts as `NotFinite`.

## Output (`Solution`)
- `x`, `f` (= F(x), unscaled; for fixed points G(x) - x), `residual` = max_i |F_i| / typf_i, recomputable from `f`.
- `status`:
  - `Converged`: `residual <= tol_f`. **Nothing else gives this status**; a small step never does. With deflation one more
    condition must hold (method 7).
  - `StepTooSmall`: an accepted step got below `tol_x` (max_i |s_i| / max(|x_i|, typx_i) <= tol_x) or no acceptable step
    was found, and the test for `Converged` fails (so `residual > tol_f`, except with deflation).
  - `LocalMinimum`: a first-order test and a look at |F| nearby, see below. Beside a zero of F with a singular J, where `tol_f` cannot be reached, three rules mostly turn it into `StepTooSmall`, but not
    always: beside such a zero, or exactly at it, the status can be `LocalMinimum` where constants cancel inside F, where F has a second zero near 0 or near 2x, or where the zero lies at a bound. The residual tells: compare
    it with the rounding of F's own terms. Examples in "Beside a zero with a singular J".
  - `IterationLimit`, `EvaluationLimit`. A trial step can lead to an x that is not finite (overflow). F is not called there: it is treated like a
    non-finite F, `cancel` is asked, and it counts for `max_evals` but not in `counts`. So `EvaluationLimit` can come with `counts.f` below `max_evals`.
  - `NonFinite`: F is not finite at the start (then `f` and `residual` are NaN), or in every trial step of an iteration, or its
    derivatives cannot be formed; trial steps are shortened to about 2^-60 of the first one at least (2^-40 in
    Newton-Krylov, 1e-12 for fixed points; the dogleg goes on until its model shows no reduction, then the status is not this one), so a first step that is
    too long by more than this factor also ends here; in Newton-Krylov also when the preconditioner gives no finite result.
    A finite F whose scaled 2-norm overflows counts as not finite.
  - `LinearSolveFailed`: GMRES did not reduce the linear residual (Newton-Krylov), or the preconditioner gave no
    finite result (limited-memory Broyden).
- `at_bound`: some x_i equals a finite bound. It does not say that the bound is active.
- `error_estimate`: max_i |(J^-1 F)_i| in the units of x. J is evaluated at the returned x when `final_jacobian` is set
  (the default) and the run did not stop at `max_evals`; otherwise it is that of the last Jacobian formed, at the point where it was formed. Newton-Krylov solves one more linear
  system for it, at a converged x only: GMRES aims at a relative residual of 1e-3, and the estimate is given when it reaches 1e-2. The relative error of the estimate can be about this residual times the
  condition number of J: for Watson's function with n = 6 (1.7e5) a review saw an estimate too small by the factor 4.1. Limited-memory Broyden gives none. `fixed_point`: the size of the next accelerated
  step. Scalars: |f / slope| with the last secant slope. `None` when J is singular to working precision or nothing is available.
  With l_i = u_i for some i and difference derivatives column i of J is unknown: then neither this nor `condition` is given.
  It is a first-order estimate, not a bound; at a multiple zero it is too small (half the error at a double zero).
- `condition`: an estimate of the 1-norm condition number of Js as it was formed, up to rounding never above the true one: for random matrices (n = 2 to 30, entries in [-1, 1]) it was exact in 84 to 90 % of the cases and at least half the true number in
  99 %, but down to 0.15 of it in the others (RESULTS.md); with a difference J near a singular point the matrix that was formed, and so this number, can be far
  from that of the exact J. In Newton-Krylov: the 2-norm condition number of
  the triangular factor of the last GMRES cycle. In `fixed_point`: that of the least-squares matrix.
- `iterations`, `counts` (F evaluations, those spent on Jacobians, Jacobians, J v products, colours, restarts),
  `trace` (up to `trace_max` rows: iteration, what made the step, residual, relative step, control, evaluations so far).

### The local-minimum test
g = Js^T Fs is the gradient of |Fs|^2 / 2. A variable at a bound is held when g_j pushes it outwards and
|g_j| max(|x_j|/typx_j, 1) / |Fs|^2 > tol_g; a smaller g_j can have the wrong sign from the differences. Over the variables that are not held let

    a = max_j |g_j| max(|x_j|/typx_j, 1) / |Fs|^2,   b = max_j |g_j| / (|column j of Js| |Fs|)   (the cosine),   t = min(a, b).

First |F| must be more than rounding, and x must not be on its way to a zero nearer than the moves below. The status is refused when
- the residual is at most 10 eps max_i sum_j |Js_ij| |x_j|/typx_j;
- it is at most 10 eps times the size (largest |Fs_i|) of F at x + v and at x - v, the smaller one, with v_j = max(|x_j|, typx_j), cut off at the bounds; a side where F is not finite is left out. J does not show
  the terms of F where it is nearly 0 itself, as for (x - 1)^4 written out. This is asked last, when all else speaks for a minimum;
- Newton's step or the Levenberg step of 2 below changes no variable by 1e-4 max(|x_j|, typx_j) or more, and the linear model reduces |Fs|^2 by a part above 0.1 along it.

These three are made for zeros of F with a singular J (they do not cover all of them, next section): Newton's method stops there at a distance of about sqrt(eps) or more, with an |F| that is only rounding but can be above tol_f, and
every move of the list below is already past the zero. The price: a true minimum with |F| as small as this is not named either.

The test is made when t = 0, or when t <= tol_g and either the last step left |Fs| above 0.999 of its old value or no
acceptable step was found. The extra condition is there because a is also small at x = 1 for F = x - 1e8.

A small a or b alone can also mean that F is flat: for F = exp(x)/c - 1 with a large c, a is about exp(x)/c although b = 1 and F' > 0 everywhere. With a
second equation y - 5x, b is small as well, and |Fs| still falls along (1, 5). And where g = 0, J alone does not tell a minimum from a saddle (second-order part, below).
So F is evaluated on short moves from x. "Along d" means: x moves by t d, where d is scaled such that the variable that moves most moves by t max(|x_j|, typx_j), cut off at the bounds. The number
looked at is p(t) = Fs(x).Fs(x + t d)/|Fs(x)|^2. The first t with |p - 1| > 1e-14 decides: a rise when p > 1, a fall when p < 1. (|Fs+|^2/|Fs|^2 = 1 + 2 (p - 1) + |Fs+ - Fs|^2/|Fs|^2.
The last term is of second order in the change of F and is left out, because an error in d, as from a difference J, makes it positive.) Variables held
at a bound or with l_j = u_j do not move. The directions:
1. x_j alone, when b_j^2 > tol_g (the linear model reduces |Fs|^2 by the part b_j^2 along x_j alone), to the side to which |Fs| falls by J; when column j is zero, or x_j is at a bound and g_j points
   outwards, both sides. t = 1e-3, 1e-2, 0.1, 1.
2. Newton's step (without fixed or held variables, and when J has no zero pivot) and the Levenberg step with mu = sqrt(n eps), when the linear model reduces |Fs|^2 by a part above tol_g along it.
   Components that point out of a bound at which x_j is are put to 0.
   t = 1e-4, 1e-2, 0.1, 0.25, 0.5, 0.75, 1, also in 3.
3. Both sides of a direction d that J maps to nearly 0: three times d <- d - (J^T J + mu D^2)^-1 J^T J d, from d_j = (0.5 + frac(0.618... j)) / D_j, j = 0, 1, ...; only when
   |Js d|^2 <= max(tol_g, mu) |D d|^2.

These moves are not enough. Where J^T F = 0, |Fs(x + t d)|^2 = |Fs|^2 + t^2 (|J d|^2 + Fs.Fs''(d, d)) + ..., and the second term can be negative and the larger
one also when J d is not small: F = (3 + x^2 - 3y^2, 3y + x^2 - 2xy + 3y^2) has J^T F = 0 at 0 and |F|^2 = 9 - 9y^2 + ... on the y axis. So, last, comes

4. the second-order part e(d) of |Fs|^2/|Fs(x)|^2 - 1: the mean of the changes at x + t d and x - t d. If a bound or a value that is not finite leaves one side only, e(d) is
   the change there minus its linear part 2 t g.d / |Fs|^2. A fall is e(d) < -1e-14 together with a point at which |Fs|^2 itself is lower by the part 1e-14.
   First every single variable, with t = 1e-3 sqrt(min(1, |Fs|)), 1e-2, 0.1, 1 up to the first with |e| > 1e-14. (F'' matters for moves of the size sqrt(|Fs|).) With a pattern the
   variables of one colour are moved together, and each gets the change of the rows of its column.
   Then, if at most 20 variables can move: from e(d_j) and e(d_j + d_k) at the first t the matrix H with e(d) = d^T H d to second order, scaled to the diagonal 1; its
   eigenvectors with an eigenvalue up to 1e-6 times the largest are tried like the single variables.

The status is given only if none of the three rules above refuses it, every move of 1 to 3 shows a rise and 4 shows no fall. For two-sided moves one side may be impossible (bounds, or F not finite). If |F| never changes along one of the moves 1 to 3, the status
is not given. So a constant F, a variable that does not occur in F, and an inconsistent linear system such as (x + y - 1, x + y + 1), whose least |F| is taken on a
whole line, give `StepTooSmall` (Newton-Krylov: `LinearSolveFailed`). When the status is refused, the solver goes on, or ends with `StepTooSmall` or a limit.
These moves cost at most 4 evaluations for a side in 1 and 7 in 2 and 3, and two factorisations; those of 4 cost 2 evaluations for
each variable (with a pattern: for each colour, which may have to be found first) and, for m <= 20 variables, m (m - 1) more for the pairs, plus up to 8 for a variable or an eigenvector that is looked at further, and 2 for the size of F one length away. All
this at most once per iteration and only when t passes; the evaluations are in `counts.f`.

It remains a test, not a proof, and the status can be wrong:
- With more than 20 variables that can move, only the single variables, the steps of 2 and one direction with J d nearly 0 are looked at, and |F| can fall along another direction.
  Example: F0 = 1 + x^2 + y^2 + 3xy, F1 = (x + y)^3 and Fi = xi for i = 2, ..., n - 1 at 0 with the exact J: |F| falls along (1, -1, 0, ...). This is seen for n <= 20 and not for n = 21.
- Several variables at bounds with g_j = 0 can need a combination of moves that no single variable and no eigenvector of H gives.
- |F| can fall only along a curve: F = (x (2 - x)/2, 1 + y^2 - x^2) at (1, 0), where |F|^2 = 1/4 - y^4/8 + ... at (1 + y^2/2, y). The dogleg with differences ends there from (0, 1).
- A fall that is too small or too far away to be seen can be hidden by a rise in the same move.
- F can be so curved that the first move is already past the fall: beside zeros of F with a singular J, when the three rules above do not refuse the status (next section).
- A minimum is one of the near surroundings only: |F| can rise first and be lower again at a distance of 1e-2 (in a box; RESULTS.md, round 5). And x is as near to the minimum as the last step brought it: a point beside it can have
  an |F|^2 that is lower by a part of about 1e-8.

How often it is wrong on random systems is counted in RESULTS.md (`examples/minima.rs`). Example of a maximum that is refused: x^2 - 4 from x0 = 0, the maximum of |F| between the
zeros -2 and 2, has J = 0 and gives `StepTooSmall` (Newton-Krylov: `LinearSolveFailed`); another start is needed. With difference derivatives t carries their error: when
the sizes of the variables or equations spread over many powers of ten and typx, typf are not given, or |F| is small at the minimum, the exact t can be well above
tol_g (a review saw up to 7e-4), or the t of the difference J above tol_g at a true minimum, which then ends with `StepTooSmall`.
With deflation the status is never given. Newton-Krylov and limited-memory Broyden have no J^T; there, when a step fails and
n <= `diagnose_max_n`, one Jacobian is formed and factorised for this test. They can stop with `StepTooSmall` beside a minimum.

### Beside a zero with a singular J
The three rules measure the terms of F by J and by F one length away. Where neither shows them, `LocalMinimum` is given beside, or at, a zero. One variable, default options, line search:

| F, as computed | start | x returned | residual |
|---|---|---|---|
| x^3 - 200x^2 + 10000x = x (x - 100)^2 | 52.375 | 99.99999914208676 | 1.16e-10 |
| x^3 - 2000x^2 + 1e6 x = x (x - 1000)^2 | 501.25 | 999.9999925411873 | 1.19e-7 |
| x^4 - 600x^3 + 130000x^2 - 1.2e7 x + 4e8 = (x - 100)^2 (x - 200)^2 | 0.45 | 100.00000135535086 | 1.19e-7 |
| 1e6 (x^4 - 6x^3 + 13x^2 - 12x + 4) = 1e6 (x - 1)^2 (x - 2)^2 | -2.9865 | 1.0000000241348554 | 1.78e-9 |
| 1e6 (1 - cos x) | 4.29736468578683 | 6.283185260748836 | 1.11e-9 |
| 1e4 + (x - 1)^2 - 1e4 | 0.5 | 0.999969482421875 | 9.31e-10 |
| 1e6 + 1e3 (x - 1)^2 - 1e6 | 0.5 | 0.9999985344587795 | 2.10e-9 |

- The first five have a second zero near 0 or 2x: the smaller size of F at x + v and x - v is then nearly 0, and the second rule compares with nothing.
- In the last two a constant cancels inside F. Neither J nor F one length away contains it. The difference quotient of F, rounded to e, is wrong by about e/h, so beside a zero b (x - 1)^2 the difference J means nothing where
  |F| < (e/h)^2 / (4b): the residual can be some hundred times e. With the exact J none of the runs of this kind (F = a + b (x - 1)^2 - a, RESULTS.md) gave the status.
- At a bound the second rule cuts x + v or x - v off to x itself and compares |F| with itself. F = 1e5 (x^3 - 3zx^2 + 3z^2 x - z^3), z = 2.3, with the exact J on [0, 2.3] from 0.1035 gives `LocalMinimum` at x = 2.3, the zero
  itself, with F = -1.8e-10 and `at_bound`.

How often: RESULTS.md. In all these runs the residual was below 3e-13 times the largest term of F. So a `LocalMinimum` whose residual is that small says nothing against a zero; give J, `typf`, or a `tol_f` that F can reach.

## Methods
1. `NewtonLineSearch`. J s = -F by QR (Householder; Givens for a band). Backtracking on |Fs|^2/2 (next section):
   accept when |Fs+| < |Fs| and |Fs+|^2 <= |Fs|^2 + 2e-4 lambda g.s. A trial with a non-finite F
   halves lambda. Newton's direction is given up when lambda < 1e-3, when Js is singular to working precision
   (condition estimate > 0.1/(min(n, 100) eps), that is 4.5e12 from n = 100 on), or when the last step was poor (|Fs| above 0.999 of its old value). Then the Levenberg steps
   min |Js s + Fs|^2 + mu |D s|^2, D = the column norms of Js, by QR of the stacked matrix (J^T J is never formed), are tried at full length
   for mu = sqrt(n eps), 1e-6, 1e-4, 1e-2, 1, 100. The first with |Fs|^2 - |Fs+|^2 >= 0.1 (|Fs|^2 - |Fs + Js s|^2) is taken;
   if there is none, they are backtracked in the reverse order, mu = 100 first, and only when this fails is there no acceptable step. This fallback and its constants are our choice, found by experiment.
2. `NewtonDogleg`. Powell's dogleg in the norm |D s|, D = the largest column norms so far or D = 1 (`auto_scale = false`).
   First radius `trust_factor` |D x0|. No radius is above the largest double; where |Ds| itself overflows the radius stands in for it below. rho = actual / predicted reduction of |Fs|^2. Accept when rho >= 1e-4; radius max(old, 2|Ds|) when
   rho > 0.75, 0.5 |Ds| when rho < 0.25, 0.1 |Ds| when rho <= -10 or F is not finite. When J is singular the first
   Levenberg step stands in for Newton's. The best point on the gradient ray replaces the step when its model value is lower.
3. `Broyden`. The good update B+ = B + (y - B s) s^T / s^T s in QR form, by Givens rotations. The factors 1, 0.5, 0.1 are
   tried; accept when |Fs+|^2 <= (1 - 2e-4 lambda)|Fs|^2. If none is accepted, after a poor step, after a step below tol_x, or after
   `broyden_restart` steps (0: 2n), a new Jacobian and one step of method 1. A pattern only makes the
   differences cheaper; the factors are dense, because the update fills the band.
4. `BroydenLimited`. H+ = H + (s - H y) s^T H / (s^T H y) kept as at most `memory` pairs over H0 = a P. P is the user's
   preconditioner or the identity; a minimises |F - a J P F| (one J v). The history is dropped when it is full, when no factor is accepted, or
   when |s^T H y| <= 1e-8 |s| |H y|. Then a line search along -a P F. Without a preconditioner this is weak on
   badly scaled or indefinite J, and at a zero with a singular J it can stop far away: `StepTooSmall` with residuals of 5e-3 to 0.11 for ((x - y)^2, x + y - 2) (RESULTS.md).
5. `NewtonKrylov`. Right-preconditioned GMRES(m), m <= 200, at most `gmres_cycles` cycles, with one more J v per cycle for the true residual. Forcing
   terms eta_k = gamma (|F_k|/|F_k-1|)^alpha, raised to gamma eta_k-1^alpha when that is above 0.1, raised to 0.5 tol_f/|F_k|, at most
   eta_max. Backtracking of Algorithm INB: |F(x + t s)| <= (1 - 1e-4 t (1 - eta))|F|, eta the linear residual reached.
   J v by forward differences or by `jv`.
6. Bounds (`lower`, `upper`; only with `NewtonLineSearch`; the start is moved into the box). First the projected Newton step P(x + s) - x
   when it reduces |Fs| to at most 0.9 of its value; then a least-squares step in the variables not held at a bound; then the projected
   gradient; the last two with an Armijo test on the projected path. All iterates, and all points used for
   differences, satisfy the bounds.
7. Deflation (`deflate`, `NewtonLineSearch` without bounds): Newton for M(x) F(x), M = prod (1/|x - r|^p + sigma) with the norm of the
   scaled variables. `Converged` needs also residual * max(1, min(M, 1000)) <= tol_f, and the full M within 1e-5 of a known r. This does not keep `solve` away from a multiple zero: it is
   known only roughly (to about tol_f^(1/k) for multiplicity k), M F still has it, and the search can end there again, `Converged`. Compare the result with the known ones, as `find_solutions` does.
   `find_solutions` repeats this from the same start; for more than one solution bounds and other methods are refused before the first search. It ends at the first run that does not converge, at a zero equal to x0, at a
   zero nearer to an earlier one, or to one given in `deflate`, than 10 times the sum of their error estimates or 1e-5 (relative), or at the wanted number. Such a repeated zero is not
   returned, so the list can be empty. For the zeros given in `deflate` the error estimates are computed at the given points (F and one Jacobian each, once, at the first run that converges; not in any
   `counts`) and used only up to 1e-3 max_i max(|x_i|, typx_i): a point with a larger one is no zero. A zero given with a larger error than this is not recognised.
8. `fixed_point`: Anderson acceleration, memory m, never more than n (m = 0: plain iteration). Least squares by an updated QR; the oldest column is dropped
   while the 2-norm condition number of R is above `max_condition`. Mixing `beta`, `delay` = d: the history starts after d plain steps, so the first d + 1 steps are plain; periodic `restart`.
   A new point whose residual is above `growth` times the last one is refused, the history is dropped and the
   plain mixed step is taken from the last accepted point; that one is halved while G is not finite (down to 1e-12 of it), but its residual may grow.
9. `steffensen`: x+ = x - f^2/(f(x + f) - f), f = g(x) - x. `wegstein`: x+ = q x + (1 - q) g(x), q = s/(s - 1), s the secant slope of g,
   q moved into [q_min, q_max]. An accelerated step that raises |f| is replaced by x+ = g(x), and where
   g is not finite there by x+ = x + 2^-k f with the first k <= 39 where it is. `control` in the trace is the q of the step (0 for x+ = g(x), 1 - 2^-k for the
   shorter ones). Status rules as above. The accelerated step is formed as (1 - q) f from the rounded q = 1 + 1/d, d the slope of f. For a large |d| this
   has a relative error of up to about eps |d|, and from about |d| = 1e16 on the step is 0 and plain steps are all that is left: g(x) = x + 1e17 (x - 3) from 2.5 ends as
   `NonFinite`, though the formula in exact arithmetic gives 3 in one step.
10. `color_columns`, `jacobian`: the greedy colouring and the difference Jacobian by themselves.

The iterates are not those of MINPACK or SciPy: other radius rules, other fallbacks, other stopping tests.

### The step of the backtracking
Let phi(l) = |Fs(x + l s)|^2 / (2 |Fs(x)|^2), so phi(0) = 1/2, and phi'(0) = -f with f > 0 known. A trial l gives the curvature quotient
k(l) = (phi(l) - 1/2 + f l) / l^2. For the cubic model 1/2 - f l + c l^2 + e l^3 it is the line c + e l. So the last two finite trials
l, l' give e = (k(l) - k(l')) / (l - l'), c = k(l) - e l; after one trial e = 0 (a parabola). The model is stationary where
-f + 2 c l + 3 e l^2 = 0, that is, with w = 1/l, where f w^2 - 2 c w - 3 e = 0; w = (c +- sqrt(c^2 + 3 e f)) / f.
In terms of w the derivative of the model is -(f w^2 - 2 c w - 3 e)/w^2: it is negative above the larger root (small l) and turns positive below it. So the
larger root, when it is real and positive, is the first minimum at l > 0 (a point of inflection when both roots are the same); otherwise the model falls for all l > 0 and l is infinite. The next factor is this l
held in [0.1, 0.5] times the last one, and half the last one after a trial with a non-finite F, which is then forgotten.

### The second leg of the dogleg
In the variables D s, with H = (J D^-1)^T J D^-1 and gradient g, the first leg ends at c = -a g, a = g.g / g.Hg, and the second one at q = -H^-1 g.
c.(q - c) = a (g.H^-1 g - a g.g) >= 0, because (g.g)^2 <= (g.Hg)(g.H^-1 g). So |c + b (q - c)| grows with b, and the b that gives the length Delta is the positive root
b = (Delta^2 - c.c) / (c.v + sqrt((c.v)^2 + v.v (Delta^2 - c.c))), v = q - c, without cancellation.

### Cost
| | per iteration | memory |
|---|---|---|
| dense Newton, dogleg | n + 1 or more F, 4/3 n^3 + O(n^2) flops | O(n^2) |
| band kl, ku (chosen when (kl+1)(kl+ku+1) <= n^2/16, after a reverse Cuthill-McKee order) | colours + 1 or more F, O(n kl (kl+ku)) | O(n (kl+ku)) |
| Broyden, with or without a pattern | 1 or more F, O(n^2); at a new Jacobian 4/3 n^3 flops, 2 n^3 for Q, n (with a pattern: colours) F | O(n^2) |
| limited Broyden | 1 or more F, O(n memory) | O(n memory) |
| Newton-Krylov | (k + 1 per cycle) J v and 1 or more F, O(n k^2) for k <= m | O(n m) |
| Anderson | 1 or more F, O(n m) + O(m^3) per condition number | O(n m) |

Colouring costs the sum of the squares of the row lengths, so n^2 for one full row; it is done only when differences are formed with a pattern:
with `Derivative::User` only if the local-minimum test gets to its second-order part, and in the matrix-free methods only if that test needs a Jacobian. The cost of this test is given
in its section.

### Memory
`max_memory` is compared with this number of bytes (nnz: entries of the pattern):

| part | bytes |
|---|---|
| vectors | dense methods: 320 n. Limited Broyden, and `fixed_point` with max(memory, 1): 8 n (2 memory + 20) and not 320 n. Newton-Krylov, m = min(`gmres_m`, n): 8 n (m + 23) + 16 m^2 and not 320 n. `memory` counts as at most n in `fixed_point` |
| pattern | 32 nnz + 120 n |
| dense factors | 80 n^2 |
| band factors | n (96 (kl + ku + 1) + 128) |
| differences | 16 n min(batch, colours or n); 0 with `Derivative::User` |

The matrix-free methods count only their vectors; when they form J for the local-minimum test, the pattern, the factors (dense or band) and the differences are added, and the test is
left out when that is too much. `jacobian` is accepted when the table's sum fits and also the vectors, 24 n^2 and 16 n min(batch, n) together (it factorises nothing). Not counted: the trace, what the caller holds, and some kilobytes of fixed size. The runs in RESULTS.md stayed below this number.

### Formulas of the linear algebra
- Blocked Householder QR. With H_i = I - tau_i v_i v_i^T and H_1 ... H_(j-1) = I - V T V^T, multiplying out gives
  (I - V T V^T)(I - tau v v^T) = I - [V v] [T, -tau T V^T v; 0, tau] [V v]^T. So T grows by one column per reflector, and a block is applied by two products.
- Broyden's update of B = Q R. With v = s/|s| and w = Q^T (y - B s)/|s|, B+ = Q (R + w v^T). Rotations of the rows n-1, n; ...; 1, 2 turn w into
  (|w|, 0, ..., 0) (up to its sign) and R into an upper Hessenberg matrix; w v^T then changes only the first row; rotations from the top make the matrix triangular again.
  The transposed rotations go into Q.
- Eigenvectors of a symmetric A by one-sided rotations: with c = 2 |A|_1 the matrix A + c I is positive definite, and rotations V that make the columns of (A + c I) V orthogonal give
  (A + c I) V = V diag(l + c). So the columns, divided by their lengths l + c, are the eigenvectors.
- The Levenberg step solves the least-squares problem of J stacked on sqrt(mu) D with the right side (-F, 0), whose normal equations are
  (J^T J + mu D^2) s = -J^T F.

## Derivatives
Forward differences with h_j = sqrt(eps) max(|x_j|, typx_j) sign(x_j), replaced by the h that x_j + h - x_j gives; the other side is used when
F is not finite there or the point leaves the bounds. If both sides leave a narrow box, the farther bound is used (the largest double where there is no bound). F is never called at an x that is not finite. Complex step Im F(x + i h e_j)/h with h = 2^-66 max(|x_j|, typx_j).
With a sparsity pattern, columns that share no row are differenced together. If F is not finite there, the variables with a non-finite row go to
the other side and the group is evaluated again; if that does not help, its columns are formed one at a time, as without a pattern. The greedy colouring in the natural order is used when its
number of colours is the length of the longest row (nothing can be smaller); otherwise the longest-first order is tried too and the better one
used. The pattern must contain every nonzero: this is not checked, and a wrong one gives a wrong J.
Matrix-free methods use the pattern only for the local-minimum test, and `jacobian` with any method.
With l_j = u_j a difference in x_j is impossible: `solve` puts the column to 0; `jacobian` refuses. x_j does not move in either case, and `Converged` means the same, but the path is not that of the exact J:
J with a zero column is singular, so the steps are `Reduced` ones and not `Projected` ones. F = (x + 2y - 3, x^2 + y - 2), y fixed at 1, from x = 4: residuals 15, 3.442, 0.627, ... with differences and
15, 3.840, 0.875, ... with the exact J; both reach x = 1 in 6 iterations. Where there are several zeros the two can end at different ones.

## Default options
`tol_f` 1e-10, `tol_x` 1e-14, `tol_g` 1e-6, `max_iter` 400, `max_evals` 1 000 000, `batch` 1, `trust_factor` 100, `auto_scale` on, `broyden_restart` 0, `memory` 20, `gmres_m` 30, `gmres_cycles` 20,
`eta0` 0.5, `eta_max` 0.9, `ew_gamma` 0.9, `ew_alpha` 2, `diagnose_max_n` 200, `final_jacobian` on, `deflation_power` 2, `deflation_shift` 1, `trace_max` 1000, `max_memory` the largest `usize` (no limit of its own); method `NewtonLineSearch`, forward differences.
`FixedPointOptions`: `memory` 5, `beta` 1, `restart` 0 (never), `max_condition` 1e10, `growth` 10, `delay` 0, `tol_f` 1e-10, `tol_x` 1e-16, `max_iter` 1000, `max_evals` 1 000 000, `trace_max` 1000, `max_memory` the largest `usize` (no limit of its own).
`ScalarOptions`: `tol_f` 1e-12, `tol_x` 1e-16, `max_iter` 200, `typx` 1, `q_min` and `q_max` infinite, `trace_max` 1000.

## Errors (values, never panics)
`InvalidInput(text)`: n = 0, wrong lengths, NaN, non-positive scales, l > u, options out of range, a start equal to a deflated root; for `jacobian` also
x outside the bounds, and, with difference derivatives, l_j = u_j (also l_j = the largest double without an upper bound, and the mirror image of this).
`TooLarge`: the workspace would exceed `max_memory` bytes by the estimate in "Memory" (by default only when that number does not fit a `usize`). Each part is checked before it is allocated, and all but the differences before
the colouring. `Pattern::banded` and `color_columns` have no such option; the first refuses a pattern whose
nonzeros or n + 1 column starts are more than can be addressed, and one for which there is no memory. `Unsupported(text)`: a missing callback or a combination
that is not offered. `Cancelled`: the cancel function said so. `Aborted`: the callback said so.
Reaching `max_evals` inside `jacobian` is `InvalidInput`. `cancel` is asked before every call of `f`, `f_columns` (once for its up to `batch` points, which the default `f_columns` evaluates one after the other) and `f_complex`, at every trial point that is not finite, for every 32 columns of a dense factorisation and at most 256 columns changed by them, for every 8 columns of Q
(Broyden), for every 16 columns of a band, for every GMRES vector, after every 2^22 operations in the loops over the kept vectors (GMRES, limited Broyden, Anderson) and in the Jacobi rotations, and for every 2^20 entries looked at in the colouring and the ordering. The longest stretches
measured are in RESULTS.md. The callbacks themselves are not interrupted.

## What is proved and what is not
Follows from the code or from a cited theorem (names: PROVENANCE.md):
- `Converged` implies residual <= tol_f for the values F returned, whatever the callback does.
- No accepted step of methods 1-6 raises |Fs|: the acceptance tests ask for |Fs+| < |Fs|. In method 7 the same holds for |M Fs|.
- In exact arithmetic with the true J, Newton's and the Levenberg direction are descent directions of |Fs|^2 when g is not 0.
- Two columns of one colour share no row of the pattern. So with a right pattern each coloured difference changes one variable of each F_i, and
  gives the numbers of the dense difference if F_i is computed from its own variables only and a value that does not exist is reported as NaN or infinity in the
  components concerned: the rows of a column then tell whether that variable needs the other side. If the callback refuses the whole point
  (`NotFinite`), all variables of the group are turned together, and some differences can be backward where the dense ones are forward.
- For G(x) = A x + b with I - A regular, beta = 1, delay = 0, memory >= k, without restarts, drops or refusals and in exact arithmetic:
  x_(k+1) = G(x_k^GMRES), x_k^GMRES the k-th iterate of GMRES for (I - A) x = b from the same start, as long as its residual is not 0 before step k and
  falls strictly in the steps before k (Walker and Ni, Theorem 2.2). The iterates are not those of GMRES: G is applied once more, hence n + 1 steps.
- The estimate of |J^-1|_1 is a lower bound up to rounding, so `condition` can be too small.

Not proved:
- Convergence from an arbitrary start. The theorems of Eisenstat and Walker on inexact Newton methods with backtracking are for their
  algorithm and assume F' continuous; our fallbacks, limits and difference Jacobians are not covered.
- That `LocalMinimum` is a minimum and not a saddle (it can be one of the kinds listed above) or a flat place, or a point beside a zero or the zero itself, or that a minimum is always recognised; that no zero exists when none is found; that `find_solutions` finds all,
  or that its results are different zeros when a multiple zero is known worse than its error estimates say.
- That the error estimate bounds the error.
