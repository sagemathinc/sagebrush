# nu.ode-bvp-collocation: boundary-value problems by three-stage Lobatto IIIA collocation

## User calls
- MATLAB `bvp4c`, with `bvpinit`, `bvpxtend`, `bvpset`, `deval`: unknown parameters, `SingularTerm`, multipoint problems, analytical Jacobians, decreasing meshes.
- SciPy `scipy.integrate.solve_bvp`: `p`, `S`, `fun_jac`, `bc_jac`, `tol`, `bc_tol`, `max_nodes`, the `sol` piecewise polynomial, `rms_residuals`, complex problems (through pairs, below).
- R `bvpSolve` users: the same problems with `yini`/`yend` containing NA (`fixed_ends`, which refuses a wrong number of fixed values), `xguess`/`yguess` (`Guess::resample`), output at given `x` (`eval`). The *method* and the tolerance meaning of `bvptwp`, `bvpcol` and `bvpshoot` are not reproduced.

## Problem
n equations, k unknown parameters p, K regions (K = 1 unless the mesh repeats an interior point):

    y'(x) = f(x, y, p) + S y / (x - a),      g(y at the region ends, p) = 0  (nK + k conditions)

S = 0 by default; a is the first mesh point. With S the solution must satisfy S y(a) = 0, and y'(a) = (I - S)^+ f(a, y(a), p).
S with an eigenvalue of positive real part is outside the theory behind this treatment. That is NOT checked.
The mesh is strictly increasing or strictly decreasing, apart from the repeated interface points. An interface point appears exactly twice.

## Method
On [x_i, x_i + h] (h < 0 for a decreasing mesh) with f_i = f(x_i, y_i, p):

    ym = (y_i + y_{i+1})/2 - h (f_{i+1} - f_i)/8
    0  = y_{i+1} - y_i - h (f_i + 4 f(x_i + h/2, ym, p) + f_{i+1})/6

The solution s is the piecewise cubic Hermite interpolant of (y_i, f_i); it is C1 inside a region, and s(x_i + h/2) = ym.
The nonlinear equations F = 0 are solved by a damped Newton method, adapted from SciPy's `solve_newton`, with the affine-invariant test ||J^-1 F(new)|| < (1 - 0.4 lambda)^(1/2) ||J^-1 F(old)||. The norm is Euclidean, every component divided by max(largest |y_j| over the nodes, typical y_j), and likewise for p. Step lengths 1, 1/2, ..., 1/16 (the last one is taken even if it fails the test), at most 4 Jacobians, J kept after a full step that halves the norm. If that ends without a solution, a second try starts from the same values with step lengths down to 1/64, at most 12 Jacobians, and no step that fails the test; its result is used only if it is a solution.

### Newton's stopping test
Newton stops with a solution when all three hold, d_i being the root of the weighted mean square of the midpoint residual r(m) = 3 F_i/(2h), with the weights below and the Lobatto factor 16/45:
1. d_i <= rtol/20 on every interval, whichever interval norm is chosen;
2. every |g_j| <= bc_tol;
3. the next step J^-1 F is at most rtol/20 times max |y_j| in every component j (and |p_j|), or at most 1000 eps times the largest |y|, |p| and typical size.

Why no factor sqrt(h) in 1: r/f does not change when the unit of x changes, but sqrt(h) r/f does. With that factor every F passes on short enough intervals, although F is then not small compared with h f, the change of y over the interval.
Why 3: the lower limits of the weights, 1 and atol/rtol, are absolute numbers, so where |f| is below them r says little about y. The step is an estimate of the distance to the discrete solution in units of y.
If the step reaches 4 eps max(|y_j|, typical y_j) in every component before that, or 1000 eps without any further decrease, rounding prevents progress. This is accepted only if d_i <= rtol and |g_j| <= bc_tol: a small step proves nothing when the user's Jacobian is wrong.
Known limit of 3: 1000 eps times the largest size is about 2 beside a component of size 1e13, so part 3 then no longer tests a component of size 1, and only parts 1 and 2 protect it. For example, a pendulum on [0, 1e6] beside such a component, is `Converged` with a wrong start value. Scale the components if their sizes differ by more than about 1e10.
The linear systems are solved by orthogonal elimination of the interior nodes, one after the other, and a dense column-pivoted QR of the remaining (2nK + k) system: O(N n^2 (n + k) + (nK + k)^3) time for N nodes, O(N n (n + k)) memory.

## The scaled residual: two definitions
r(x) = s'(x) - (f(x, s, p) + S s/(x - a)). For each interval, with Euclidean sum over components and w_j(x) the weight:

    I = 5-point Lobatto approximation of the integral of sum_j (r_j(x)/w_j(x))^2 over the interval

It uses the midpoint and m +- (h/2) sqrt(3/7); r vanishes at the ends. The midpoint term is kept, so an inexact Newton solution counts against the residual.

**Rounded points.** The two outer samples are taken at the floating-point number x = fl(x_i + t h): f, s and s' are all evaluated there, that is, s and s' at t' = (x - x_i)/h, as SciPy does. Evaluating s at t and f at x would add f' times the rounding error of x to r (up to 1.2e-7 f' for x near 1.7e9, seconds since 1970), which no refinement reduces.
The midpoint term is by definition the collocation defect, r(m) = 3 F_i/(2h), with ym from the exact middle and f evaluated at fl(x_i + h/2), also as in SciPy. It is small when Newton's method has converged, and does not contain the difference between s' at the middle and at the rounded middle. Far from 0, with a tolerance near the spacing of the floating-point numbers, the residual measured at rounded points can therefore exceed R: check/ found up to 2.04 tol for `Converged` results of `solve_bvp()` with x near 1.7e9 (intervals of length 0.1 to 10, tol 1e-5 to 1e-7), and up to 1.20 tol for the same family at x near 0. Much larger values also occur, but not because of the rounding: they come from dips of the weight, at any a ("What R controls, and what it misses"). Leaving out the components that pass near zero inside the interval, 300 linear problems per row on ranges of length 1e-4 to 1 gave at most 2.04 tol near 1.7e9 and 1.00 tol near 0 (examples/short_ranges.rs, table in RESULTS.md).
An interval of a few rounding units has only its ends as sample points, where r = 0. A jump of f inside the interval is thus accepted once it is enclosed that tightly (y' = 0, then 1, near x = 1.7e9: `Converged` on 29 nodes; SciPy gives status 0 as well).

| | weight w_j | interval norm R | from |
|---|---|---|---|
| `Options::bvp4c(n)` | max(abs f_j, atol_j/rtol) | sqrt(I) | weight: the public help page `bvpset` (RelTol, AbsTol), which leaves the norm unnamed. Norm: Hale and Moore, Oxford report NA-08/04, eq. (3.11) and section 4.2, who take over bvp4c's residual framework; the notes of SciPy's `solve_bvp` page say that Kierzenka and Shampine's definition is not divided by the interval length |
| `Options::solve_bvp()` | 1 + abs f_j | sqrt(I/abs h) | the public help page of `scipy.integrate.solve_bvp`: parameter `tol`, notes, and `rms_residuals` |

f_j in the weight includes the singular term. The two choices are separate options (`Weight`, `IntervalNorm`) and can be mixed.
One published number can be compared: the second example on MATLAB's `bvp4c` page (sin(1/x), RelTol = AbsTol = 0.1, 10 points, guess [1; 1]) reports a largest residual of 9.794e-02. `Options::bvp4c` gives 9.7941e-2 (tests/worked.rs), and no other combination of the two choices gives those digits. It is one example, on 9 nodes there and 10 here, not a proof.
Kierzenka and Shampine (2008) describe bvp4c's aim with a maximum over the interval instead. So the public documents do not agree on the norm, and we do not claim MATLAB's exact numbers. For the leading term of the residual, proportional to t(1 - t^2) on [-1, 1], maximum/RMS = (2/(3 sqrt 3))/sqrt(8/105) = 1.394.
The catalogue entry gives one formula for both: the mean (divided by h), with the weight of `bvpset`. That mixture is `Weight::Max` with `IntervalNorm::Rms`. Neither public definition is that mixture, hence the table.
sqrt(I) is weaker than sqrt(I/h) when h < 1: on short intervals the bvp4c setting accepts a larger pointwise residual. Choose `Rms` if that matters.

### What R controls, and what it misses
R is computed from three samples per interval. It is not a bound on the integral it approximates. With `Weight::Max` and atol/rtol much smaller than the usual size of f, the weight max(|f_j|, atol_j/rtol) has a narrow dip where f_j changes sign, and the samples can step over it. That is the case for the documented defaults (rtol 1e-3, atol 1e-6). On 3000 random problems we recomputed the integral with the midpoint rule on 2000 points per interval (examples/residual_check.rs, tables in RESULTS.md). Of 2936 results `Converged` with these defaults 2492 have an interval over rtol and 2301 one over 1.5 rtol; the largest interval of a result has median 4.7 rtol, 95 % quantile 22 rtol, and is 153 rtol at worst. (20000 points on the first 200 problems change the median from 4.3 to 4.6 and the count over 1.5 rtol from 155 to 156, so these are still slightly low.) With atol = rtol = 1e-3, 29 of 2934 exceed 1.5 rtol; with atol = rtol = 1e-6 none of 2960; with `solve_bvp()` 4 of 2934.
`Weight::OnePlus` has the same dips where |f| is much larger than 1, as it is on a short range (f about 1/length): 1 + |f_j| falls to 1 where f_j changes sign. With `solve_bvp()` and tol 1e-3, check/ found up to 647 tol on a range of length 1e-4 at a = 0, 162 tol on 1e-3, 31 tol on 1e-2 and 1.7 tol on 1; near 1.7e9 the numbers are of the same kind (167, 25, 57 and 1.7 tol). Scale x so that f is about 1.
So with the bvp4c defaults `Converged` means "the three-sample rule is within rtol", not "the residual is". The solutions were not bad: the estimated relative error of the same runs has median 0.16 rtol and maximum about 2 rtol.
We keep the rule: the 5-point formula is SciPy's (the `bvpset` page names none), and with it the number on MATLAB's page is reproduced. If the residual itself matters, lower RelTol towards AbsTol, or use `solve_bvp()`. Raising AbsTol to RelTol closes the gap too, but gives up accuracy in small components.
check/ integrates with 20 points and can miss the same dips: with small atol/rtol its value is a lower estimate. It takes g from its caller, who must compute it from the returned y and p.
check/ also evaluates the residual at the middle of each interval, with s' at the exact middle, s'(x_i + h/2) = 3 (y_{i+1} - y_i)/(2h) - (y'_i + y'_{i+1})/4, and f at fl(x_i + h/2). It uses the larger of the 20-point sum and 16/45 times the square of this value. Without it, a false step in y on an interval of one rounding unit is not seen, because all 20 points fall on the ends. On such an interval check/ therefore asks for the collocation equation, not only for right values at the nodes: if f jumps at one of the two nodes, the exact solution's values there are refused (tests/certificate.rs). The solver's own answers satisfy the equation and are not affected.

## Inputs
- `Bvp` trait: `rhs` and `bc` are required; `rhs_jac`, `bc_jac` optional (they return `Ok(true)` when they filled the arrays). `rhs` gets a batch of points of one region, as SciPy's `fun` and MATLAB's `Vectorized` need. `FnProblem` wraps pointwise closures.
  Layouts: y is point after point, n values each; `dfdy[q n n + i + n j]` = df_i/dy_j at point q; `dfdp[q n k + i + n j]`; the boundary derivatives have nK + k rows, stored by columns; ya and yb hold n values per region.
- `Guess`: `new` (values), `constant`, `from_fn` (called with the region number, from 0), `resample` (linear interpolation), `extend` (bvpinit(sol,[a b]), bvpxtend).
- `Options`: `rtol` (default 1e-3; raised to 100 eps if smaller, reported in `rtol_used`), `atol` (1 or n values, all > 0, default 1e-6), `bc_tol` (default rtol), `max_nodes` (bvp4c floor(1000/n), solve_bvp 1000), `max_meshes` (100), `singular_term`, `remove_nodes`, `typical_y`, `typical_p`, `complex_pairs`.
- Missing Jacobians: forward differences with step sqrt(eps) max(|v|, typical v), backward if the forward point gives a non-finite value. Typical values default to 1.
- `complex_pairs`: components 2j, 2j+1 are the real and imaginary part of one complex component; weights use its modulus, as SciPy does, and so does the test of the boundary residuals 2j, 2j+1 against `bc_tol` (`max_bc`).

## Mesh
Intervals with R > rtol get 1 new node, with R >= 100 rtol 2 (as SciPy documents it for `solve_bvp`).

Removing nodes (`remove_nodes`), own derivation from the error model. For small h the residual of an interval is R = C h^q, with C constant over neighbouring intervals, q = 3 for `Rms` and 7/2 for `L2` (tests/worked.rs measures both). The largest admissible length there is h (rtol/R)^(1/q). We aim at half of that, so that C h^q may be wrong by a factor 2^q before a new interval fails. In units of this length an interval has the load

    w = 2 (R/rtol)^(1/q).

An interval just made by halving one with R slightly over rtol has w = 1 if the model holds. A maximal run of intervals with R <= rtol, m of them with loads w_1, ..., w_m limited to [1/2, 1], needs N = ceil(sum w) intervals; if N < m the run is divided anew into N intervals of equal load. The lower limit 1/2 means that no new interval is longer than two old ones, which is as far as the model is trusted.
Where R = C h^q fails (a narrow spike met by one sample only) the loads alone would let nodes be added and removed in turn. Therefore the parts of an interval divided after a converged Newton iteration are marked for the rest of the run, and marked intervals never take part in a removal: such nodes stay. What can be removed are nodes of the guess, nodes placed by an earlier removal, and nodes added while Newton had not converged, whose residuals described no solution of the discrete equations.
Nodes are removed only after a converged Newton iteration, while other intervals fail, and in the first 10 meshes.
If no interval fails but Newton did not converge, all intervals are halved. When this happens on a third mesh with a boundary residual above bc_tol, or once with a Newton step at rounding level, the result is `BoundaryTolerance`.

## Output
`Solution`: mesh, y, y' (= f, singular term included), p, R per interval, largest |g|, `Status`, counters (meshes, rhs calls and points, bc calls, Jacobian calls, factorizations, solves), `eval` (value and slope of s), `piecewise_cubic` (the coefficients in the order of SciPy's `PPoly.c`).
- `Converged` means exactly: every R <= rtol_used, every |g_j| <= bc_tol, computed from the returned values, and `newton_converged`. It is a statement about these three-sample residuals, not about the error, and not about the existence of a solution.
  **`Converged` does not prove that the problem has a solution.** y' = 1/(x - 0.3)^2 on [0, 1], y(0) = 0, has none, and with the defaults of `Options::bvp4c` it is `Converged` all the same, with a y(1) that depends only on the mesh ("Not claimed", below). If y is very large, or changes much at a smaller rtol, distrust it.
- `newton_converged`: the returned values passed Newton's stopping test, or its rounding case. False can also mean that rounding errors keep d_i above rtol, which happens for rtol near 1e-13.
- `MeshLimit` is also returned when an interval is too short to be divided.
- `MeshLimit`, `IterationLimit`, `SingularJacobian`, `BoundaryTolerance`, `NonFinite`: the last finite iterate is returned with its measured R.
- `eval` outside [a, b]: `Outside::Refuse` gives None (MATLAB requires points inside), `Outside::Extrapolate` continues the end cubic (SciPy). At an interface `eval` gives the mean of the two limits, as `deval` documents; `eval_region` gives one side.
- `estimate_error` solves again on the halved mesh and returns (16/15)(y_h - y_{h/2}) at the nodes and for p. It is an asymptotic estimate, not a bound.

## Errors
`Invalid` (shape, mesh, tolerance, option), `TooLarge` (the bytes of the N n (8n + 4k) + 3 (2nK + k)^2 stored numbers can't be counted in an `isize`, 2^31 - 1 in wasm32; the guess constructors refuse more values than one array can have; there is no other limit: whether there is memory is the caller's question, and time is that of `stop`), `NonFinite` (f, g or the discrete equations not finite at the initial guess), `User(e)` (the user's own error, unchanged), `Stopped` (the caller's `stop` said so).
A non-finite f at a Newton trial point shortens the step. At a residual sample it makes R infinite, so that interval is refined and never accepted.
Mesh by mesh: `advance` is one mesh of `solve` (which is a loop over it) and gives the next one as a `Stage`, so that a caller can ask for the memory of each mesh, report on it, or keep it. If the call on the next mesh returns `NonFinite`, the solution before it stands, with the status `NonFinite`.
Stopping: `advance` asks the caller's `stop` in every Newton step, every 32 intervals of the elimination (each one from 32 parameters on), every 1024 intervals of the solution passes (each one from n + k = 32 on) and of the residual, every 1024 points of the singular term (each one from n = 32 on), once per component in the differences, and once per column in every dense product, QR factorization and pseudoinverse of order 32 or more. `true` ends the call with `Error::Stopped`; nothing unwinds, so it works in WebAssembly. `solve` and `estimate_error` ask `sagebrush_interrupt::check()` at the same places, which unwinds with that crate's payload. `FnProblem` also calls that check every 1024 points in `rhs`, not in `rhs_jac`; an own `Bvp` has to look by itself.

## Derivations used by the code
- Midpoint residual: s'(x_i + h/2) = 3 (y_{i+1} - y_i)/(2h) - (f_i + f_{i+1})/4, so r(m) = 3 F_i/(2h) with F_i the collocation defect.
- Jacobian blocks, with J_i, K_i = df/dy, df/dp at x_i and J_m, K_m at the midpoint, from dym/dy_i = I/2 + h J_i/8 and dym/dy_{i+1} = I/2 - h J_{i+1}/8: A = -I - (h/6)(J_i + 2 J_m + (h/2) J_m J_i), B = I - (h/6)(J_{i+1} + 2 J_m - (h/2) J_m J_{i+1}), E = -(h/6)(K_i + K_{i+1} + 4 K_m + (h/2) J_m (K_i - K_{i+1})).
- Elimination: rows (A, B, E) of the first interval and (A', B', E') of the second share y_1. The QR factorization of the 2n x n block [B; A'] gives n rows R y_1 + U y_0 + V y_2 + W p and n rows that link y_0, y_2 and p only. Repeating this leaves one n-row equation between the ends of a region. Only orthogonal transformations are used.
- Householder: H = I - t w w^T with w = (1, v_2/(v_1 - b), ...), b = -sign(v_1) |v|, maps v to b e_1 exactly when t = (b - v_1)/b, from t = 2/(w^T w).
- Pseudoinverse: a rotation of two columns u, v with tangent t makes them orthogonal when t^2 + 2 z t - 1 = 0, z = (v.v - u.u)/(2 u.v); the root of smaller size is taken. Repeated over all pairs this gives A Q = U with orthogonal columns, so A^+ = Q diag(1/|u_j|^2) U^T over the non-zero columns.
- Error estimate: y_h = y + c h^4 + ..., so y_h - y = (16/15)(y_h - y_{h/2}) + higher terms.

## Not claimed
- The error of s is NOT bounded by rtol. A small residual means s solves a nearby problem.
- Neither existence nor uniqueness. Different guesses may give different solutions.
- A problem without a solution is not always recognised. Many end in `MeshLimit` or `SingularJacobian`: Bratu's y'' = -3.52 exp(y) and -3.6 exp(y) with y(0) = y(1) = 0, solvable only up to 3.5138, do (tests/review1.rs). But the discrete equations can have a solution where the problem has none: y'' = -pi^2 y, y(0) = 0, y(1) = 1 gives `Converged`, in SciPy too, with a max |y| that only reflects the mesh: 4.9e4, 9.6e5 and 1.9e11 from 10, 20 and 400 start nodes (`Options::bvp4c`, rtol 1e-3), without an upper limit. A solution that is very large, or that changes much when rtol is reduced, is a warning. At rtol 0.1 a nearby solvable problem may be accepted.
- MATLAB's or SciPy's meshes, counts or last digits.
- With `Options::bvp4c` even a non-integrable f can be accepted, because sqrt(I) contains the interval length: y' = 1/(x - 0.3)^2 on [0, 1], y(0) = 0, has no solution, but with the defaults it is `Converged` with y(1) = 8e6 from a start mesh of 8 points, 9.2e6 from 5, 2.1e7 from 10 and 2.5e7 from 12 (from 6 points `MeshLimit`). y' = 1/(x - 0.3) has none either, and ends in a harmless-looking y(1) = 0.77 (10 points) or 0.92 (8), but in 4.8e3 from 6 points: again the value depends on the mesh only. check/ measures the same integral and certifies such results too. `solve_bvp()` refuses both (`MeshLimit` or `NonFinite`).
- `SingularJacobian` can also be returned for a solvable problem, for two reasons. The linearization at the guess may be singular: another guess helps. Or the difference step was lost in rounding: from a zero guess with typical_y = 1 it is 1.5e-8, and disappears in g = y(1) - 1e10. Then set `typical_y` to the size of y, or start from a guess of that size; both work (tests/review3.rs), as does an analytical Jacobian. SciPy returns status 2 there.
- Long units of x. With `solve_bvp()` the weight is 1 + |f|, so where |f| is far below 1 the residual test is almost empty. y'' = -(50/L)^2 y, y(0) = 0, L y'(0) = 50 with L = 86400 (a day in seconds), tol 1e-3 and 10 nodes is `Converged` with an error of twice max |y|. SciPy has the same definition and the same weakness. Scale x so that f is about 1, or use `Options::bvp4c` (error 4e-4 with its defaults), or a much smaller rtol (error 6e-5 at 1e-8).

## Differences a user could see
1. The mesh, and hence digits below the tolerance: the removal rule is ours (above), and so are the stopping rules where they differ from SciPy's. MATLAB's source was not read; the 2001 paper could not be obtained.
2. SciPy never removes nodes; `remove_nodes` is off in `solve_bvp()`.
3. The second Newton try (above) is not in SciPy. SciPy also returns after the 4th Jacobian without a convergence test; here `Converged` needs one. SciPy's test has no part 3, its step norm no component sizes.
4. A NaN in a residual sample: SciPy's test `rms > tol` is false for NaN, so it can report success with NaN residuals (seen with SciPy 1.18.1 on y' = 1 with a NaN at the sample 1/2 + sqrt(3/7)/2: status 0, success True, rms_residuals [nan]). Here R is infinite and the interval fails.
5. SciPy returns status 1 at the node limit. Here `MeshLimit`; `newton_converged` says whether the values solve the discrete equations.
6. Meshes may decrease and may have regions (MATLAB allows both, SciPy neither).

## Not done
Error control of `bvp5c`; R's `order` option for higher-order equations, `islin`, and continuation in `eps`; a rule that checks the eigenvalues of S; complex arithmetic inside the solver.
