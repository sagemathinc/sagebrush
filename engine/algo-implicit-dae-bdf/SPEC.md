# nu.implicit-dae-bdf: F(t, y, y') = 0 of index 0 or 1, variable-order BDF

User calls served
| Call | Here |
|---|---|
| MATLAB `ode15i(odefun, tspan, y0, yp0, options)` | `solve`. `tspan` of two elements: `Output::Steps`; more: `Output::Times`. `RelTol`, `AbsTol` (scalar or vector): `rtol`, `atol`; `Norm::Max`, with `NormControl` `Norm::Whole`; `Jacobian` `{dFdy, dFdyp}`, either empty: `Jacobian::Parts`; `Events`: `Events`; `MaxOrder`, `MaxStep`, `InitialStep`, `Refine`: `max_order`, `max_step`, `first_step`, `refine`; `Stats`: `stats`. `sol.x, sol.y`: steps; `deval`: `Dense::eval`; `te, ye, ie, xe`: `events` |
| R `deSolve::daspk(y, times, res, dy, ...)` | `solve`, `Output::Times`, `Norm::Rms`; `rtol`, `atol` scalar or vector; `jacres`: `Jacobian::Combined`; `bandup`, `banddown`: `Matrix::Banded`; `hmin`, `hmax`, `hini`, `maxord`, `maxsteps`: `min_step`, `max_step`, `first_step`, `max_order`, `max_steps_between`; `nind`: `variable_index`. `func` and `mass`: the caller forms F = M y' - f. `tcrit`: not needed, F is never evaluated after the last time, but for the caller to split at |

What the caller does: MATLAB's default `MaxStep` (a tenth of the interval), daspk's default `hmax` (the largest gap in `times`), daspk's `events` (stop,
change y, start again), `estini` and `decic`. `OutputFcn`: over the results.

## Input
F as `f(t, y, y', out)`, n >= 1, dense or banded: no size is refused whose matrix, with its fill, has an address for each number; y0, y0'; a Jacobian or none; output times, forward or
backward; options. Tolerance of component i: w_i = rtol_i |y_i| + atol_i, y at the start of the step. Error norm |e|:
`Rms`: sqrt(mean (e_i/w_i)^2); `Max`: max |e_i/w_i|; `Whole`: |(e_i / (rtol_i |y|_2 + atol_i))|_2.

**Test of the start.** ratio = max_i |F_i| / s_i, s_i = sum_j |F_y,ij| (rtol_j |y_j| + atol_j) + |F_y',ij| (rtol_j |y'_j| + atol_j). ratio > `start_limit` (10) is
refused (`Inconsistent`, with the ratio). In words: refused if no change of y0, y0' by 10 tolerances makes the linearised equation i hold. MATLAB's ode15i does
not test; `start_limit = infinity` does the same. With dense matrices the index of the linearised system is found too, and
2 or more is refused (`HigherIndex`). That refuses some problems of index 1 too: by differences 1% of circuits with 5 nodes and 8% with 40, with an exact Jacobian none and 2% (see "How often the index test errs"); `index_test = false` turns it off. Cost without a user Jacobian: 4n + 1 values of F; 2 for each small y_j (|y_j| and its tolerance below 1/2), more where "Small unknowns" follows a disagreement;
with the index test at most 4n more ("The step for y'"), 2 for each y'_j that needs a longer step, more where F is not finite there; a band: 4 (lower + upper + 1) + 1, and 2 or more for each group of
columns with a small y_j. With one: 3 values, and more only if a comparison is in doubt (below). With `Parts` that has only F_y or only F_y', the other part comes from central differences here, as without a Jacobian, and the index test uses the tolerances for differences.
The differences are central, step 2^-17 max(|y_j|, 1) and the same for y'_j; at the edge of the domain of F one-sided, then smaller. The user's Jacobian is asked with the h of the first step.

**Small unknowns.** A step of 2^-17 says nothing about an F that varies on the scale of a small y_j (y^3 = 1e-30), but a step small enough for that can drown in the rounding of F ((101325 + y) - 101325.5), and how
large that rounding is can't be seen from F_y and F. What tells the two apart: rounding makes a difference quotient grow like 1/h or be 0, a derivative makes it stay. So for every y_j with h below half the first step,
central differences are made with h = 2^-17 max(|y_j|, rtol |y_j| + atol_j) too. If a row disagrees with the first one by more than 1e-3 of it, h, 8h, 64h, ... follow, below half the first step. Where three in a row are
nonzero and agree to a tenth (a plateau) at a value more than a tenth away from the first difference, the middle one replaces it; without a plateau the first one stays. This serves only the test of
the start; the steps make their own differences.

**F_y' from `Combined`.** The test needs F_y' = B and F_y = C apart, and the user's function gives G(a) = C + a B. C = G(0). G(1) - G(0) is no good for B: it has the rounding of C, 2^-53 |C_ij|, which beside 39 pF and 1/390 S is 10^-8 of B_ij (the version before did this: index 2 passed and index 1 was refused, see RESULTS.md). At a large a, a power of 2,
G(a) is rounded by about 2^-53 (|C_ij| + a |B_ij|), so (G(a) - C)_ij / a has a relative error of about 2^-53 (1 + |C_ij| / (a |B_ij|)): the rounding of B_ij itself as soon as a |B_ij| >= |C_ij|. a = 2^300 = 2 10^90 is taken, so an entry of B can be lost only if it is below 10^-90 of C_ij, however different the entries of one matrix are.
Entries with |G(a) - C| <= 4 |C| are set to 0: there B_ij is 0, or below 4 |C_ij| / a, or the user's terms a c - a c have cancelled and taken C_ij along with them. When such a pair has cancelled, terms of C_ij added *after* it stay, and they can be above 4 |C_ij|; so G(a/2) is computed too, and an entry whose G(a) - C is not twice its G(a/2) - C, to 10^-6, is set to 0 as well: a B_ij doubles with a, what is left of C_ij doesn't. (A program that adds up the current balance of each node, resistors and capacitors in any order, leaves such terms. The version before took them for entries of F_y': of a reviewer's 4912 circuits of index 2 or more or singular 109 ended in `Reached`, some wrong by more than 10^100 tolerances.) If G(2^300) is not finite (a |B_ij| above 10^308, or a function in single precision), a = 2^66 = 7 10^19 is taken; there an entry with G(a) - C not 0 that fails one of the two tests can't be told from
rounding. Then, and if G(2^66) is not finite either, or G(1) differs from C + B by more than 10^-6 of the largest term in its row or its column (G is not linear in a, or F_y' is so much larger than F_y that G(1) has lost F_y), the start is refused with `CombinedJacobian`, whose text names `Jacobian::Parts`; with `index_test = false` or a band B is G(1) - G(0) then, since only the test of the residual and "The start" use it.
**Good problems that end in `CombinedJacobian`.** Circuits summed node by node (tests/circuits.rs), index 0 or 1 by `Parts`: 3 of 16128 in SI units; with F_y' times 2^40 3 of 2024, times 2^50 24, times 2^60 66. Where a = 2^66 has to be taken, about 2.7% of a reviewer's circuits. It is always an error, never a wrong value; `Parts` has no such limit.
So the Jacobian function is called with a = 0, 1, 2^300 and 2^299 at the start (or 2^66 and 2^65), those above 1 without a call of F; if it returns an error there, that ends the run.

## Method
Let the last points be t_n, t_(n-1), ..., order k, step to t = t_(n+1), h = t - t_n. P is the polynomial of degree k through the last k + 1 values. The corrector C has
C(t) = y and C(t - i h) = P(t - i h), i = 1..k, so C - P = (y - P(t)) prod_i (. - t + i h)/(i h) and **C'(t) = P'(t) + a (y - P(t)), a = (1 + 1/2 + ... + 1/k)/h**.
y solves F(t, y, C'(t)) = 0.

P in modified divided differences: phi_i(n) = prod_{j<i} psi_j(n) y[t_n, ..., t_(n+1-i)], psi_j(n) = t_n - t_(n-j). Then P(t) = sum_{i=1}^{k+1} beta_i phi_i,
beta_i = prod_{j<i} psi_j(n+1)/psi_j(n), and P'(t) = sum gamma_i beta_i phi_i, gamma_i = sum_{j<i} 1/psi_j(n+1) (logarithmic derivative). With e = y - P(t):
phi_(k+2)(n+1) = e, phi_(k+1)(n+1) = beta_(k+1) phi_(k+1) + e, and downwards phi_i(n+1) = beta_i phi_i + phi_(i+1)(n+1).

**Newton.** Matrix G = F_y + a F_y' with each row divided by its largest entry, LU with partial pivoting. G is kept while a stays within a factor 5/3 of the a it was made
for; the corrections are then multiplied by 2/(1 + a/a_old). At most 4 iterations; convergence rate q = (d_m/d_0)^(1/m); accepted when q/(1-q) d_m <= 0.33 (at the first
iteration with the last known q), given up if q > 0.9. If it fails with an old Jacobian, that is evaluated anew first; otherwise h/4, at most ten times in a step. After such a failure the increments of the differences are 2^10, then 2^20 times as
large (then 1 again), up to 2^-10 max(|y_j|, 1): the increment below is lost in the rounding of an F with large constants.
F_y and F_y' known apart (`Parts`): a new a needs only a new LU. By differences: forward, in y_j and a times it in y'_j at once, increment sqrt(2^-52) max(|y_j|, |h y'_j|, w_j, min(1, atol_j/rtol_j)).
An atol_j of 1e100 or more says that y_j has no tolerance, not that it is large: here, in the test of the start and in the test of the Jacobian rtol_j max(1, |y|_max) takes its place.
The last term is not in DASSL. Without it a y_j = 0 with a tiny atol gets an increment that disappears in an equation such as y1 + y2 + y3 = 1.

**The user's Jacobian** is compared with F each time it is evaluated. An accepted correction d = M^-1 F is small when F is small *or* when M is too large, so with a wrong M Newton's own test can pass far from the
solution (a matrix 10^9 times too large gave y(1) = 203460 for e^-1 in the first version), and no test that uses M alone can tell. Along one direction, d_j = + or - the difference increment with fixed pseudo-random signs, times 1 - frac(0.618.. j)/2 so that equal entries of a row can't cancel, F(y + d, y' + a d) - F(y, y') is
compared with M d. Row i agrees if the two differ by at most a_i = 0.1 |(M d)_i| + 0.01 (sum_j (M_ij d_j)^2)^(1/2) plus 64 rounding units of the terms of F_i. This costs one value of F. A row that doesn't agree is in doubt, not refuted: F can be curved there, or round more than its terms show. It is
looked at again with c d, c = 8^-8, 8^-7, ... up to where c d reaches about max(|y_j|, 1)/128 (at most 40 values of c, 2 values of F each), until three central quotients in a row are nonzero and agree to a tenth. Only such a plateau can speak against
the matrix, and only if it and both one-sided quotients at its middle differ from M d by more than a_i + 0.2 |quotient|. A row without a plateau also speaks against the matrix if F stands still in it: at each of the three largest c, F at y +- c d differs from F at y by at most 2^-30 c |M d| (c the smallest of
the three). Rounding can't explain that for a right M: if a constant in F absorbs a change of c |M d|, F moves in units at least that large, so by 0 or by more; and exact zeros need a constant of about 10^12 |M d| / |d| or more. For
variables meant to be much larger than they are now the same must hold once more where c d reaches atol_j / (128 rtol_j). **Otherwise the user's matrix is kept.** So a right matrix is dropped only where F itself looks, over a factor 64 in the step, like another function.
**Cost.** A row in doubt at every evaluation is examined at every evaluation, about 30 values of F or more each time, and that can dominate: a reviewer counted 1831 values of F against 125 without the doubt. It happens where a right
matrix belongs to an F with large constants; subtract the constants in F, or give no Jacobian.
F_y and F_y' given apart are tested apart, and so is the part that comes from differences when only one is given; if that one is refuted, combined differences are used, without a count in `jac_rejected`. If the user's matrix is refuted, it is dropped for the rest of
the run, differences are used, and `stats.jac_rejected` is 1. The result is then that without a Jacobian.
These values of F lie beside the points of the integration, also at y_j < 0 for a y_j near 0. A value that is not finite counts as no information; but an F that *returns an error* there ends the run with `User(e)`, as everywhere: return NaN instead.
*What stays undetected, and then the answer can be wrong with `Reached`:* errors that cancel along the directions tried; errors below about a tenth of (M d)_i or a hundredth of the row's terms; and wrong entries in a row that stays undecided, because F there moves by more than 2^-30 c |M d| without a
plateau (rounding of large constants, strong curvature at every scale) or is not finite at the larger c. Nothing but the comparison protects against a wrong matrix: Newton's test uses the same matrix. Small errors mostly slow Newton's method, but with entries wrong
by 5% a reviewer measured an error of 28 tolerances against 5.7 with the right matrix; where the true matrix is nearly singular, or a kept one has become old, a small error can let a wrong point pass. So no claim is made that F is small. When in doubt, compare with a run without a Jacobian.
A band declared too narrow acts like a wrong Jacobian, and differences by groups of columns are then wrong as well.

**Error test** c |e| <= 1, c = max(s, |s + A - B|), s = h/(t - t_(n-k)), A = -(1 + ... + 1/k), B = -sum_{i=1..k} h/(t - t_(n+1-i)).
**Order and step.** With sigma_1 = 1, sigma_(i+1) = i sigma_i h/(t - t_(n-i)), the errors at orders k, k-1, k-2 are estimated by sigma_(k+1) |e|, sigma_k |phi*_(k+1) + e|,
sigma_(k-1) |phi*_k + phi*_(k+1) + e|, phi*_i = beta_i phi_i, and at k+1, after k + 2 steps of the same order and of sizes equal to 1e-9 (the smallest step changes a little with t), by |e - e_old|/(k+2). Each is multiplied by its order plus one and compared; the order is changed by at most one.
At the start order and step rise together, k + 1 and 2 h, until the first failure or a lower order looks better. Then with est the estimate at the chosen order,
r = (2 est + 10^-4)^(-1/(k+1)): h doubles if r >= 2, h r with r in [1/2, 9/10] if r <= 1, else h stays. After a failed test: first 0.9 r in [1/4, 9/10], then h/4, then order 1 and h/4.
First step: a thousandth of the interval, but at most 1/(2 |y0'|), then at least max(`min_step`, 32 rounding units of t0) (times in seconds since 1970 need the latter), and at most `max_step` and the interval. **The start.** A y'_j that F doesn't contain (its column of F_y' is 0 at the start: an algebraic variable) may be given as anything, and `decic` leaves it as it was, mostly 0. But the first step predicts y_j + h y'_j. With y'_j = 0 for a true slope s the error estimate is about h |s|, first order in h, and h can't shrink below 16 rounding units of t: at t = 1.7e9 s the run ended in `StepTooSmall`
for rtol 1e-9. So when the first step fails its error test, these y'_j are replaced by the slopes that this step has found, and h by h/4; each further failure of the first step does the same. The other y'_j are left alone, and the output shows y0' as given. Every accepted step passes the same error test as before. A start that is off by several tolerances in an algebraic variable
is a jump, whose slope grows as h falls; it still ends in `StepTooSmall`. After a pass nothing is replaced.
A step that would fall below `min_step` is tried once at `min_step`; if that fails too, `StepTooSmall`.
**Held at the smallest step.** A step of the smallest size can pass the error test although the control wants a smaller one (below 0.95 of it). Each such step may use up a tolerance, with the same sign each time, and the error test, which is local, can't see the sum. So these steps are counted, ten others
take one off the count, and above 20 the run ends in `StepTooSmall`: a choice, about 20 tolerances. It holds for `min_step` as well. In the tests with orders up to 5 no run needed it;
with `max_order` = 1, y' = -y / 0.011 at t = 1.7e9 and 1e-7 it stops a run whose largest error on the way would be about 900 tolerances. The limit also stops a few runs that would have been good, all of order 1 (4 of 91 in a reviewer's grid). Order 1 with small tolerances has such errors at any t0, by the sheer number of steps.
**A solution that ends.** y y' = -1/2, y(0) = 1 has the solution sqrt(1 - t), and nothing real after t = 1. Once |y| is below its atol, the error test passes for any small step: h doubles until Newton's method fails, is
divided by 4, and doubles again, at 1e-13 to 1e-12, well above the smallest step. Neither the rule above nor the ten failures in one step sees that, and such a run went on for ever. So the accepted steps are looked at in blocks of 256. A block is stuck if (1) Newton's method failed at least once for eight steps,
(2) the rest of the interval would take more than 1024 blocks like it, and (3) some |y'_j| was on average more than 16 times its usual size: the largest of |y'_j| at the start and of the mean slopes of y_j over the earlier blocks for which (1) or (2) is false. **After 16 stuck blocks in a row, of which none got more than
twice as far as the first, the run ends in `NoConvergence`.** This is no limit on the number of steps: a run that is only slow goes on. All three are needed. By (1) alone a method that struggles would be stopped; (1) and (2) hold as well for dry friction, y' = 2 sin t - sign(y), while it sticks: there the steps
are as short as atol, for hundreds of thousands of steps, and the run arrives when the friction lets go. But there y' stays between -1 and 1, whereas y' = -1/(2y) grows without bound where a solution ends. A stiff start fails (1), and its steps grow. The numbers are chosen by experiment (`tests/ends.rs`, both sides), nothing is proved about them.
A y_j that did not move before the trouble (usual size 0) is not judged by (3); a run of that kind is not stopped.
The last steps are fitted to end at the last time exactly. `max_step` is never exceeded; to keep it, the last two steps may be shorter than `min_step`. `min_step` > `max_step` is `Input(Value)`.

**Output** at t_n: y and y' = C'(t_n) as found, the last Newton iterate. F is *not* evaluated there again; see "The user's Jacobian" and "Not claimed". Between: the polynomial through the last k + 1 values and its derivative (`Dense` too). It is continuous; y' between steps is not
continuous at the steps, and F there is as small as the interpolation error allows, not as Newton's method does.

**Events.** After a step an event function that has changed sign, or become 0, since the step's start is located on the interpolating polynomial by secant and bisection steps, to
neighbouring numbers; y and y' there are recorded, in order of time. A terminal one ends the integration there. Direction +1: from negative to positive as the integration runs, also backwards in time. A function that is 0 at the
start of a step has no event in it until it has left 0. Two sign changes inside one step are not seen (nor are they by MATLAB's or SciPy's rule); use `max_step`.
In the same way a short pulse in F between two steps (width 0.5 at t = 50 in [0, 100], y = 0 before it) can be stepped over without a trace. MATLAB's default `MaxStep`, a tenth of the interval, would not always prevent it either; `max_step` below the width does.

### Linear algebra
**LU** (own derivation): rows are stored over their band. In column k the largest entry of rows k ... k + lower is exchanged to row k, on columns k ... k + lower + upper only (a row moved up by at most `lower` places brings at most that many more
columns, so U has bandwidth lower + upper); then the multiples are subtracted and kept in place. The solution applies exchange k and column k of L in turn. Dense is the case lower = upper = n - 1.

QR with column pivoting, for the index test:
Let B be m by n. **Reflection.** For a column part x with |x| = a > 0 put b = -a if x_0 > 0, else a, so that
x_0 - b has no cancellation. v = (x - b e_0) / (x_0 - b) has v_0 = 1, and H = I - t v v^T with t = 2/(v^T v) is orthogonal.
As |x - b e_0|^2 = 2 b^2 - 2 b x_0, t = (x_0 - b)^2 / (b^2 - b x_0) = (b - x_0)/b, and H x = b e_0. Applying these to the
columns in turn, after exchanging the largest remaining column to the front, gives B P = Q R.

**Remaining norms.** The pivot choice needs, for each column j, the squared norm t_j of what remains below the rows done.
A reflection preserves it, so t_j falls by the square of the entry that moves into R. Let c_j be the value at the last full
summation. The sum, each subtraction and each reflection have errors of at most a modest multiple of m u c_j, u = 2^-53, so after k <= n
steps the error of t_j is at most about k m u c_j in the worst case: at most 1e-9 c_j for n = 2000, m = 4000, and near
sqrt(k m) u c_j in practice. (For larger matrices the worst case is no longer covered; what is met in practice stays below 1e-3 up to any n that fits into memory.) Relative to t_j itself it is that times c_j/t_j. So t_j is summed again as soon as t_j < 2^-20 c_j. Until then its
relative error is below 1e-3 in the worst case, which only affects which of nearly equal columns is taken; the rank test uses
the norm of the chosen column summed afresh. t_j can lose the factor 2^20 only so often before the column is below the rank
tolerance (at most 5 times down to 1e-15), so summations add at most a few times the cost of one step per column.

**The index test.** B = F_y', C = F_y, r = rank B. Let the columns of T (n by n - r) span ker B and those of U span {u : u^T B = 0}, orthonormal in the
scaling below. **The pencil lambda B + C is regular of index <= 1 exactly if S = U^T C T is nonsingular** (n - r by n - r; r = n is index 0).
Proof. The condition does not change when both matrices are multiplied by the same nonsingular P on the left and Q on the right (T becomes Q^-1 T, U becomes P^-T U, up to a change of
basis, and S is multiplied by nonsingular matrices). So let B = diag(I_r, 0) and C = [C11, C12; C21, C22]; then S = C22. If C22 is
nonsingular, elimination of the last block turns the pencil into diag(lambda I + C11 - C12 C22^-1 C21, C22): regular, and Kronecker's nilpotent block is 0, index <= 1. Conversely, if
the pencil is regular of index <= 1, its Kronecker form is B = diag(I_r, 0), C = diag(R, I), where S = I, so S is nonsingular in every other form too.
Multiplying a row of B and the same row of C by *different* numbers gives another pencil; the first version of this pack did that, and was wrong.

An equivalent form, used by the tests: the index is at most 1 exactly if the 2n by 2n matrix [B, 0; C, B] has rank n + r. (With B = diag(I_r, 0) the first r rows and the last r columns give 2 r, and what is left is C22, which must have rank n - r.)

**Blocks.** In exact arithmetic every scaling gives the same answer; in numbers the choice of the bases T and U matters. Join row i and column j where B_ij is not 0: B falls into blocks that share no row and no column. A row or a column of zeros is a block of its own. Then
ker B is the direct sum of the kernels of the blocks, and so is the left kernel. If the rows of one block are multiplied by a and its columns by 1/a, B stays the same but C, and with it S, does not: the scaling of B says nothing about a, which is just the unit (1/farad for capacitors, and 1 for
rows without a derivative). So the numbers a of different blocks can be 10^12 apart. A basis vector that mixes two blocks then adds terms of S of very different sizes, and the smaller ones are lost: index 1 is called `Higher`. (43e0be62af7cfcaa took T and U from a QR of all of B and called
F = b v' + 0.001 v - 0.001 with 10 pF capacitors `Higher`; the version after it scaled the rows of zeros up, which cured one unit of capacitors but not two.) Here the two QR factorisations (of B^T and B) are made for each block, and a row or column of zeros gives a unit vector. Each row and column of S then belongs to
one block, a change of a multiplies it by a number, and that is removed when S is scaled (below). The blocks are found by a search from row to column to row, O(n^2).

**Scaling.** B is scaled by rows and columns, C with the same factors, in two ways:
(1) sweeps: the largest entry of each row, then of each column, is made 1, three times;
(2) fitted: first the r_i, c_j with the least sum over the nonzero entries of (log2 |B_ij| + r_i + c_j)^2, then (1). At the minimum the derivative with respect to r_i is 0, so r_i = - mean over the nonzero entries of row i of (log2 |B_ij| + c_j), and the same for c_j by columns. These two are applied in turn; each is the exact minimum over the r (or the c) with the others
    fixed, so the sum never grows; at most 200 turns, until no r moves by 10^-3. If B is given in other units, D B W, the logarithms change by d_i + w_j, the solution by -d_i, -w_j, and the scaled matrix is the same, but for one factor a per block, since the solution is unique up to that. (With enough turns; the factors are rounded to
    powers of 2 and log2 is taken linear between powers of 2, so this is exact for units that are powers of 2 and else true to factors of about 2.) Way (1) depends on the units it starts from.
    The weak point of (2) is that an entry 10^-17 left by rounding in place of a 0 is scaled up to 1. So entries of at most 4 * 2^-52 after way (1) are set to 0 before the fit: they are no larger than the rounding of the QR.
The fitted scaling is part of the test, not a check beside it: everything below is done with both. **The answer is `Higher` if either says so**, 0 or 1 if both say so, else `NotTested`. A warning too many is better than one too few, and the two fail on different matrices.

**Ranks.** If the two ranks of a block (by rows and by columns) differ, the answer is `NotTested`. The size of the terms of S_ij is Z_ij = (|U|^T |C| |T|)_ij; an S_ij below tol Z_ij is rounding and is set to 0, S is then scaled by the row and column factors
that scale Z, and its rank is taken with the same tol: 1e-10 with user Jacobians, 1e-7 if a part came from differences. An index-1 coefficient that is small after scaling is therefore called `Higher` from about 1e-10 (user Jacobian) or 1e-7 (differences) down.

**Rounding in T and U.** The matrix that is factored differs from the exact one by an error of size eta per entry: eta = 2^-52 with a user Jacobian (`Combined` too: "F_y' from `Combined`"), 6e-11 (about
4 u / 2^-17) by differences; the QR itself adds a modest multiple of u. So B + E is factored, |E| <= c n eta |B|. If B q = 0, |q| = 1, and q = q' + p with q' in the computed kernel and p orthogonal to it, then
(B + E) p = E q, so |p| <= |E| / s, s the smallest singular value kept. s/|B| is estimated by the last pivot kept over the first, rho = |R_rr| / |R_11| (an estimate, no bound; with column
pivoting it is seldom far off). So entries of T and U of size at most 8 n eta / rho, and never above 1e-3, may be nothing but rounding and are set to 0. Without this a 2e-17 in place of 0 times an entry of C passes for a term
of S: its size enters Z_ij as well, so the comparison with Z can't see it, and small integer pencils of index 2 are called index 1. The factor 8 is a choice.
The other way round, a *real* entry below that level is lost, and that too can turn `Higher` into `One`. So with an exact Jacobian S is formed twice, with these entries and without, and the answer is `Higher` if either S is singular. By differences only the second is used: there most entries of that size are rounding, and the first vote refused more circuits of index 1.

**The step for y'.** A central difference for column j of F_y' with the step h has in row i a rounding error of about 4 u size_i / h, where size_i = |F_i| + sum_k (|F_y,ik y_k| + |F_y',ik y'_k|) stands for the terms of the equation. The first differences take h = 2^-17 max(|y'_j|, 1): 1 V/s, where the scale of a circuit in pF and
kOhm is 10^9 V/s. The capacitor's term is then below or near the rounding of the resistors' currents, F_y' is known to few digits, and so is its kernel. Relative to the entry b_ij the error is 4 u size_i / (h |b_ij|), and it is at most the assumed eta = 4 u / 2^-17 in every row where b_ij is not 0 if **h = 2^-17 p_j, p_j = max_i size_i / |b_ij|**:
p_j is the y'_j whose term would be as large as the others in the equation that needs it most. The first differences give b_ij well enough for that. So, for the index test only: where 2^-17 p_j is more than 8 times the step used, the column is made again with it; two rounds, since a term may show only at the step found from another equation.
Where F is not finite there, the step is divided by 1024, until it is no larger than 8 times the first. If a new column differs from the old one by more than 4 (n + 4) 2^-52 size_i / h_old (rounding of the old one) + 1e-6 of itself, F is curved in y' over the longer step, and the old one stays.
Cost: at most 4n more values of F where F is finite, 2 for each column in each round, and none if all first steps were large enough. F is linear in y' for circuits and mechanical systems, so there the longer step costs no accuracy. F is called at y' up to 10^9 times larger than given and more: return NaN, not an error, where it is not defined; an error ends the run.
*What stays lost.* An entry that the first difference saw as 0 in every row gives no p_j: below about 10^-11 of the other terms F_y' is still taken as 0, and then index 2 can be reported as 1 (next section).

**How often the index test errs.** It errs in both directions, more often the larger the system and much more often by differences than with a Jacobian of both parts. The index of all problems below was found in exact arithmetic (the rank criterion above, for integers or modulo a prime); F = F_y' y' + F_y y - g in decimal numbers, a consistent start with y' = 0.
An outside reviewer's random circuits: resistors 100 Ohm to 820 kOhm, capacitors in pF, nF and uF, all three units in each circuit, 1 or 2 voltage sources; 400 of each size. "Exact": with both parts of the Jacobian.

| nodes | of index 1 | refused (`Higher`): exact | by differences | `NotTested`: exact | by differences | of index 2 or more | reported as 1: exact | by differences |
|---|---|---|---|---|---|---|---|---|
| 5 | 277 | 0 | 3 (1%) | 0 | 0 | 123 | 0 | 3 |
| 10 | 336 | 1 (0.3%) | 8 (2%) | 0 | 0 | 64 | 0 | 7 |
| 20 | 367 | 5 (1.4%) | 23 (6%) | 0 | 2 | 33 | 0 | 7 |
| 40 | 371 | 7 (2%) | 28 (8%) | 0 | 5 (1.3%) | 29 | 0 | 2 |

- Circuits of about 10 nodes with inductors and sources (another reviewer's class, 2551 of index 1, 4048 of index 2 or more): exact 0 refused, 0 let through; by differences 45 refused (1.8%), 5 `NotTested`, 8 let through.
- Circuits of 3 to 8 nodes with 1 to 3 inductors, nH to H, 927 of index 1 and 273 above: exact 1 and 0 wrong, by differences 21 refused and 16 let through; with parts as on a circuit board, 958 and 242: exact 0 and 0, by differences 33 and 25.
- Masses with constraints of index 1 to 3: none wrong in 8000, exact or by differences. In another reviewer's 6600 of index 1 (masses 1e-6 to 1e4, stiffness 0.01 to 1e6, time in s to ns, constraint rows in units of 10^+-6) 162 are refused by differences (2.5%), 1 with an exact Jacobian.
- Pencils of integers (n <= 8) with a unit of its own, 2^-33 to 2^33, for every row and column: exact 20 of 2002 of index 1 refused, 11 of 3998 of index 2 or more let through; by differences a fifth of all is wrong, so the answer has no value there.
- Integer pencils whose F_y' is 10^-11 of F_y as a whole, by differences from y' = 0: most of index 2 or more are reported as 1 (275 of 321), since F_y' is lost in the first differences.
- F_y' with 2^-53, relative, in place of zeros, in units of 2^-13 to 2^13 (pencils.py, `dust13`), exact: 17 of 5106 of index 1 refused, 8 `NotTested`, and 5 or 6 of 894 of index 2 or more let through. Where such an entry decides the rank of F_y', a problem of index 2 lies within one rounding of one of index 1, and no numerical rank tells them apart.

These are counts in these sets, not bounds. No matrix need be nearly singular to be misjudged: units alone can do it. **What helps:** the exact Jacobian of both parts; one unit for quantities of a kind, best such that the entries of F_y' and F_y have similar sizes; by differences a y' of the size that the problem has, not 0.
**If a problem known to have index 0 or 1 is refused with `HigherIndex`, give the exact Jacobian of both parts, or set `index_test = false`.** The steps don't use the test: a reviewer's 900 circuits, 1 pF to 550 uF, are all integrated without it, with and without a Jacobian.
**One let through can return `Reached` with wrong values, also with the test on.** By differences, of a reviewer's 6809 circuits and systems of index 2 or more 133 did return `Reached` from a consistent start with y' = 0, 30 of them with errors above 30 tolerances and 4 above 1000 (93, 16 and 2 from a moving start); of 3454 whose start violated a hidden constraint 78 did, 75 with errors above 30 tolerances.
A singular problem has components without a unique solution, and the ones returned are arbitrary: by differences, in units of 2^-33 to 2^33, 2 of 607 singular problems returned `Reached`. With the exact Jacobian of both parts none of the 6809, of the 3454 or of 5272 singular ones passed; `Combined` gives the same index as `Parts` in all of 13200 problems, with G formed as C + a B from finished C and B (RESULTS.md).
**The exact Jacobian is no guarantee.** Of a reviewer's 1964 singular problems and problems of index 2 or more of one kind, 4 returned a wrong `Reached` with the exact Jacobian of both parts and the test on, at the tolerance 1e-3, with errors of 370, 3400, 32000 and 680000 tolerances; at 1e-6 all four ended in an error. The kind: F_y' has entries of about 2^-53 of its others where the exact matrix has zeros (left by rounding in the user's Jacobian; the sums of an ordinary circuit leave it too, where terms of a node cancel but for their last bits), and the equations and unknowns have units between 2^-13 and 2^13 (`dust13`). Such an entry can decide the rank of F_y'. Set entries that are 0 by the equations to exactly 0 in the Jacobian.
How often in circuits: of a reviewer's 38518 of index 2 or more or singular, `Parts` summed in double precision, 16 returned `Reached` (1 in 2400); nothing is claimed for their values. It depends on the circuits: where a source joins the balances of two nodes and the terms of a capacitor between them cancel (`elements` and `stamped` in tests/circuits.rs), 110 of 23958 passed the test of the start (1 in 220) and 104 of these returned `Reached`. With values of 10 bits, whose sums are exact, none of the 23958 passed.
**A Jacobian computed in single precision** has errors of 2^-24, not the 2^-52 that the test assumes of a user's Jacobian; its index can be wrong both ways, and `Combined` can then differ from `Parts`. Compute it in double precision, or give none.
**Units matter for the values too, not only for the index test.** With index 1 and units between 2^-13 and 2^13, 118 of a reviewer's 275 runs that ended in `Reached` and whose solutions don't grow were off by more than 30 tolerances of the size of the solution at 1e-3 (the largest error of y_j over the largest |y_j| of the run, at least 1); with rows and columns scaled by powers of 2 it was 1 of 287. Choose units in which the entries of F_y and F_y' have similar sizes.
What the test off risks: with it off, a problem of index 2 or a singular one may still return `Reached`. Of 218 singular ones of a reviewer 3 gave values about 10^7 times too large, without an error. That is why the refusal is an error and not a warning.
A constant A in an equation, (A + y) - (A + t) = 0, can swallow y or y' and end in `HigherIndex` too, although the index is at most 1: by differences for A = 10^11 and more (10^10 runs), and with the exact Jacobian from 10^14 on, where F stands still under every trial change and the entry is dropped ("The user's Jacobian"). Subtract the constant.

## What `check/` shows
`trajectory` takes F, the start, the end and all steps with their sizes and orders, and refuses unless: the first output is the start to the bit; times are in order and the last is the end; at each step y' is the BDF formula of the
stated order through y there and the outputs before (own interpolation in the times), which ties each output to its predecessors; F is small there; and c |y - P(t)| <= 1, recomputed. F at the start is not tested: an inconsistent start (y' = -y with y = 1, y' = 7) is accepted, `solve` itself refuses it. It does not bound the global error, nor see what lies between steps.
`ratio` looks at one point and alone shows only that y' belongs to y.

## Results and errors
`Solution`: t, y, y', events, `end` (`Reached`, `Event`), a list of steps (t, h, order), counters, the start's ratio and index, dense output on request.
`solve_to` keeps nothing: it hands each output, event and step to the caller's `Sink`, which can end the run (`End::Sink`), so a run of any length needs the memory of its matrices only. `solve` is `solve_to` with a sink that keeps all.
- `Cancelled`: `solve_to`'s `cancel` was true. It is asked at each value of F, step, column of a factorisation, vector of a kernel's basis, output row and value of an event search. `solve` asks `sagebrush_interrupt` there, and unwinds.
- `first_step_ends = false`: a terminal event in the first step is reported and the run goes on, as MATLAB's odeset page says.
- `User(e)`: the user's function returned e; handed back at once.
- `Input(Size | Length | Value | Times)` (Value also for `refine` 0); `StartNotFinite`; `Inconsistent`; `HigherIndex`.
- `CombinedJacobian`: F_y' can't be separated from F_y + a F_y' for the index test ("F_y' from `Combined`"); give `Jacobian::Parts`.
- `Error` has `Display`; for `HigherIndex` the text names the two remedies and the risk of the second.
- `Stopped(why, solution so far)`: `SingularMatrix`, `NoConvergence`, `StepTooSmall` (step below `min_step` or 16 rounding units of t, held there, or 60 failed tests; also a start that passes but is off by several tolerances in an algebraic variable, whose jump doesn't shrink with h), whose descriptions name index 2 or more as a possible cause; `NotFinite`; `MaxSteps`; `ZeroWeight`
  (some rtol_i |y_i| + atol_i = 0); `ToleranceTooSmall` (100 rounding units of y exceed the tolerance).
F, a Jacobian or an iterate that is not finite during a step counts as a Newton failure (h/4), so a trial step out of the domain of F is recovered. The output slice is NaN before each call, so an entry that is not written is caught.

## Claimed
- Coefficients a, beta, gamma, sigma, c as defined above (tested in rational arithmetic).
- For uniform index 0 or 1 and smooth F: the methods of order k = 1..5 converge with order k (observed slopes in RESULTS.md; theory: Brenan, Campbell, Petzold).
- Each accepted step passed c |e| <= 1. Same results on every machine as far as F gives them: only + - * / and sqrt are used, roots for the step sizes by Newton's method.

## Not claimed
- A bound on the global error. The estimate is local.
- An answer for every time scale at large |t|. No step is below 16 rounding units of t, 16 * 2^-52 |t| (6e-6 s at t = 1.7e9 s). The integration starts at order 1, whose step for the tolerance tol is about T sqrt(2 tol), T the time scale of the solution; if that is well
  below the smallest step the run ends in `StepTooSmall`. Then measure t from the start of the problem. The refusal doesn't mean that no program gives an answer: decay with 1 ms from day 45000 at 1e-5 is refused, and daspk and ode15i return it with an error of 17 tolerances. The rounding of t itself does no harm: the coefficients use the rounded times, whose differences are exact.
  The same can happen in the middle of a run: after three failed error tests in one step the order goes back to 1, and at 1e-8 the step that order 1 needs can be below the smallest: the pendulum of index 1 at 1e-8 ends in `StepTooSmall` at t0 + 94.7 of 1000 for t0 = 1.7e9, at t0 + 263 for 1e9, and runs to the end from 0 (with an error of 10^8 tolerances then: its constraint drifts).
  `fixed_step` takes its coefficients from h, not from the rounded times t0 + i h, so the rounding of the times enters y: over a span of 1 at t0 = 1.7e9 the error for orders 3 to 5 stops falling at 3e-8 to 1.5e-7 (from 0: 3.5e-10 to 6e-13); where t0 + i h is exact nothing is lost. (Up to version dec672256e296c6d the count of equal steps was reset at the smallest step,
  because 16 * 2^-52 |t| changes in its last bits with t: the order stayed 1, and runs with thousands of steps and errors up to 48436 tolerances ended with `Reached`; among them y' = -10 y / span from day 45000 over 1 s at 1e-8.)
- Small errors for undamped oscillations. The formulas of order 3 to 5 amplify some of them slightly, and the errors add up: tau y1' = y2, tau y2' = -y1 over 10 tau at 1e-9 has errors of 19 to 414 tolerances from t0 = 0 in 40 runs that differ in the first step only (a reviewer's 200 runs: 20 to 435); daspk 62 to 342, ode15i 29 to 183.
- Index 2 or more, and that the test at the start is right. It is made at one point with numerical ranks (1e-10, by differences 1e-7). It can refuse a good problem of index 1, not only where a matrix is nearly singular but also by the units alone, with an exact Jacobian too (see "How often the index test errs"): switch it off. It can let
  index 2 or a singular problem pass, and the run can then end in `Reached` with wrong values, with the exact Jacobian too: 4 of 1964 such problems whose F_y' had rounding errors in place of zeros did, wrong by 370 to 680000 tolerances (same section); and a problem whose index rises later is not noticed until steps fail.
  `variable_index` multiplies the errors of variables of kind 2 and 3 by h and h^2, as daspk's documentation says of `nind`; one index-2 pendulum is tested, nothing is promised.
- That a run always ends by itself where its solution does. "A solution that ends" is a rule from experiment: it can miss a kind that it was not tried on, and then only the caller stops the run. Where the last time is so near the end of the solution that a few hundred thousand of its small steps suffice, the run can also arrive, with |y| about atol.
- That F(t, y, y') is small at the outputs. It is not tested. At steps it is as small as Newton's test implies if the iteration matrix is near the true one (the 62308 steps in RESULTS.md: at most 2.6 times what an error of one tolerance in y makes); y'
  is less accurate than y, at the steps too: in a reviewer's 150 linear problems its error there, in units of rtol (1 + |y'|), had a median of 36 at 1e-3 and 3851 at 1e-9.

## Differences a user could see
- MATLAB, daspk: an inconsistent start is refused. MATLAB returns the partial solution with a warning; here it is inside the error value.
- The method is DASSL's; MATLAB's ode15i is variable-step too but its steps differ, so with `tspan` of two elements the number of rows differs.
- daspk may step over an output time and past the last one; here never past the last one.
- Steps do not depend on the output times.
- After a terminal event the list `steps` ends with the whole last step, which goes past the event; `t`, `y`, `events` and `Dense` stop at the event.
- daspk's `hmin`: here a step of size `min_step` must still pass the error test.
- MATLAB's event function returns `isterminal` and `direction` at each call; here they are fixed at the start (the front end refuses a change).

## Cost
A step: 1 to 4 values of F and solutions in O(n^2) (band: O(n (lower + upper))); an LU, O(n^3/3) (band: O(n lower (lower + upper))), when a changes much; without a Jacobian n (band: lower + upper + 1) values of F with it.

## Not done
General sparse matrices (`JPattern`), Krylov iteration, sensitivities, hidden constraints, delays (`lags`), single precision.
