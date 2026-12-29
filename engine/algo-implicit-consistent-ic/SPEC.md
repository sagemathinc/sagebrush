# nu.implicit-consistent-ic: consistent initial values (y0, y0') for index-1 DAEs

User calls served
- MATLAB `[y0_new, yp0_new, resnrm] = decic(odefun, t0, y0, fixed_y0, yp0, fixed_yp0, options)`: `consistent`. An empty
  mask means that everything may change; `RelTol` and `AbsTol` (scalar or vector) are `rtol` and `atol`; `Jacobian`
  as `{dFdy, dFdyp}` with either cell empty is a function returning `Filled::Both`, `Fy` or `Fyp`; `resnrm` is `resnorm`.
- MATLAB `ode15s`/`ode23t` with a singular diagonal mass matrix, SUNDIALS-like "y_d given" starts, and R `daspk`
  with `estini = 1` when the problem has that form: `semi_explicit`. For an implicit `res`, `estini = 1` is `consistent`
  keeping the differential components, and `estini = 2` is `consistent` keeping all of y'.

## `consistent`
Input: F: R x R^n x R^n -> R^n, t0, guesses y0, y0', two masks of components to keep (at most n in all), optional
Jacobians F_y, F_y', options. Write z = (y, y'), J = dF/dz (n by 2n). n >= 1, all values finite.

Output: z = (y, y') with
1. kept components equal to the guess bit for bit;
2. |F_i(t0, z)| <= s_i for all i, where **s_i = sum_j |J_ij| (rtol |z_j| + atol_j)**, the sum over all 2n columns, kept
   ones too; atol_j belongs to y_j and to y_j'. J is taken at the returned z. A row with F_i = 0 passes always.
Also F (`residual`), s (`scale`), max |F_i|/s_i (`ratio`), |F|_2 (`resnorm`), the size of the change, counters, and:
- `rank`: numerical rank of J in the free columns at the solution. `rank < equations` is a warning (below).
- `undetermined_y`, `undetermined_yp`: free components whose column of J is zero. Their value is just the guess, bit for bit, e.g. y3'
  in Robertson's DAE.
- `index`: 0, 1, or `Higher` for the linearised system (`index_test`, on by default; time in RESULTS.md).

**Difference from the entry.** The entry has s_i = rtol S_i + atol, S_i = sum_j |J_ij||z_j|. That test depends on the
units of F: for F = 1e-10 (y' - 1), atol = 1e-6, the guess y' = 0 would pass. Here atol is an error in y, as it is in
MATLAB (where it can be a vector over the components of y), and is carried to F by |J|. The two agree in the rtol term. The
meaning, for F linear, is that of Oettli and Prager: s passes exactly if some z~ with |z~_j - z_j| <= rtol |z_j| + atol_j
satisfies F_i(z~) = 0 (for each i). Test `the_scale_does_not_depend_on_units`.

### Method
Damped Gauss-Newton on the free components. Let W = diag(max(|z_j|, size_j)), size_j = 1 by default (the entry's
weights), D the row scaling that makes the largest entry of each row of D^-1 J W equal to 1. A step d minimises
|D^-1 (J d + F)|_2 and among those |W^-1 d|_2, by QR with column pivoting of (D^-1 J W)^T, and a second QR if the rank is
below n. At full rank that is the solution of J d = -F of least weighted norm. The rank is the number of pivots above tol
times the first: tol = 32 u (n + m), u = 2^-53, with user Jacobians, 1e-8 if any column came from differences.
A step length s = 1, 1/2, 1/4, ... (40 at most) is accepted when |D^-1 F|_2 falls to at most sqrt(1 - 2e-4 s q^2) of its
value, q = |D^-1 J d| / |D^-1 F|; at full rank q = 1 and this implies the entry's factor 1 - s/10^4. A trial point at which F is not finite is
treated as no decrease.
After the test is passed, up to `polish` (3) further steps are made while some |F_i| > 1e-14 sum_j |J_ij z_j|, and the
better point is returned; a step that would lose the pass is dropped. So a guess that is consistent to rounding is returned bit for bit; one
that is consistent only to the tolerance is improved, unless `polish = 0`.
Differences: central, step 2^-17 max(|z_j|, size_j); at the edge of the domain of F one-sided, then with steps 2^-10,
2^-20, 2^-30 as large. A difference below 4 units of rounding of F counts as 0.

**Small unknowns.** A step of 2^-17 says nothing about an F that varies on the scale of a small z_j (z^3 = 1e-30), but a step small enough for that can drown in the rounding of F ((101325 + z) - 101325.5), and how
large that rounding is can't be seen from J and F. What tells the two apart: rounding makes a difference quotient grow like 1/h or be 0, a derivative makes it stay. So for every z_j without a given size and with h below half the first step,
central differences are made with h = 2^-17 max(|z_j|, rtol |z_j| + atol_j) too. If a row disagrees with the first one by more than 1e-3 of it, h, 8h, 64h, ... follow, below half the first step. Where three in a row are
nonzero and agree to a tenth (a plateau) at a value more than a tenth away from the first difference, the middle one replaces it; without a plateau the first one stays. Cost: 2 values of F for each such z_j, 2 more for each further h.

### Linear algebra (own derivation; no library or book was open)
Let B = (D^-1 J W)^T, m by n. **Reflection.** For a column part x with |x| = a > 0 put b = -a if x_0 > 0, else a, so that
x_0 - b has no cancellation. v = (x - b e_0) / (x_0 - b) has v_0 = 1, and H = I - t v v^T with t = 2/(v^T v) is orthogonal.
As |x - b e_0|^2 = 2 b^2 - 2 b x_0, t = (x_0 - b)^2 / (b^2 - b x_0) = (b - x_0)/b, and H x = b e_0. Applying these to the
columns in turn, after exchanging the largest remaining column to the front, gives B P = Q R.

**Remaining norms.** The pivot choice needs, for each column j, the squared norm t_j of what remains below the rows done.
A reflection preserves it, so t_j falls by the square of the entry that moves into R. Let c_j be the value at the last full
summation. The sum, each subtraction and each reflection have errors of at most a modest multiple of m u c_j, u = 2^-53, so after k <= n
steps the error of t_j is at most about k m u c_j in the worst case: at most 1e-9 c_j for n = 2000, m = 4000, and near
sqrt(k m) u c_j in practice. Relative to t_j itself it is that times c_j/t_j. So t_j is summed again as soon as t_j < 2^-20 c_j. Until then its
relative error is below 1e-3 in the worst case, which only affects which of nearly equal columns is taken; the rank test uses
the norm of the chosen column summed afresh. t_j can lose the factor 2^20 only so often before the column is below the rank
tolerance (at most 5 times down to 1e-15), so summations add at most a few times the cost of one step per column.

**Solution.** Write A = B^T, so A = P [L 0] Q^T with L = R^T, and b for the right-hand side, c = P^T b. Rank n: L v = c, then u = Q (v, 0); any
other solution adds a vector orthogonal to it, so u is the shortest. Rank r < n: keep the first r columns L_1 (n by r) of L. The
u of least norm among those minimising |L_1 v - c|, u = Q (v, 0), needs v by least squares: a second QR, L_1 = Q' R', without
pivoting, and R' v = (Q'^T c)_{1..r}; |A u| is the norm of that right-hand side.

### Errors
- `User(e)`: the user's function returned e; nothing else is called afterwards.
- `Cancelled`: `cancel` of `consistent_until` gave true.
- `Input`: n = 0, or 2 n^2 numbers too many for one array (2^63 bytes, 2^31 on wasm32); lengths; more than n kept (with the number); a value that is not finite, a negative tolerance, a size <= 0.
- `NonFinite`: F at the guess, and in `semi_explicit` also a differential right-hand side at the solution (the output slice is filled with NaN before each call, so an entry the function leaves out
  is caught here). `NonFiniteJacobian`: the user's Jacobian, or no difference step of the four works, or s_i overflows.
- `NotConverged(reason, best)`: `Iterations`; `Singular` (rank < n and F can't be reduced along the step); `Stagnation`.
  `best` holds the last point, with its residual, for a caller that, like `decic`, returns values and `resnrm` regardless.

## `semi_explicit`
y_i' = g_i(t, y) for the differential i, 0 = g_i(t, y) for the algebraic i. Differential y_i are kept, the algebraic
ones solve their equations by the same method and test (s_i sums over all of y), then y_i' = g_i, and y_i' = 0, marked
undetermined, for the algebraic i. `index` is `Higher` when the algebraic Jacobian is singular.
`residual`, `scale`, `rank`, `equations` refer to the algebraic equations only.

## Claimed
The two output conditions, the second with J as computed (user's, or by differences); on success always, checked on the returned values. A wrong
user Jacobian makes the test wrong. Same results on every machine as far as F gives them (IEEE + - * / sqrt only).
Cancel: polled per pivot column, per 2^20 entries of the matrix within one, per differenced column, per row where the Jacobian is gone through, per step, per vector of a kernel and per column of S. `consistent_until` takes the poll as an argument
and ends with `Cancelled`; `consistent` and `semi_explicit` poll `sagebrush_interrupt::check()`, which unwinds and so is for native callers only.

## Not claimed
- That the point is the nearest consistent one, or the one MATLAB or Octave return. When fewer than n components are
  kept there is a manifold of solutions, and each program takes its own.
- **Consistency for index 2 or more.** Only F = 0 is solved. Hidden constraints (for the pendulum with the constraint
  x^2 + y^2 = 1: x x' + y y' = 0 and the next derivative) are not looked for. Two warnings: `rank < equations`, and
  `index == Higher`. The second exists because the first misses cases: with nothing kept, the index-3 pendulum has full
  rank 5. It is decided at one point and with numerical ranks, so it is a hint, not a proof, and wrong for a few percent of larger circuits ("How often the index test errs"): a matrix that is singular to within tol after balancing counts as
  singular. `rank < equations` can also mean badly chosen units (next point), not only hidden constraints. An index-2 problem is answered, with the warning.
- **Units.** atol is an error in y and in y'. With unknowns whose sizes differ by many powers of ten one scalar can't serve them all: for x' = -x/2 + 1e20 z, 0 = 1e20 z - x, x = 1e10, the default atol = 1e-6 accepts
  z = 7.5e-11 for 1e-10, since that is an error far below 1e-6. Give `atol` as a vector, and `size_y`, `size_yp`.
- That F = 0 has a solution near a point that passes. The test is relative to |y|: (y - 1e6)^2 + 1 = 0 passes at y = 1e6 + 0.7 with rtol = 1e-3, where F = 1.49 and s = 1400.
- That failure means no solution: Gauss-Newton is local.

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

**Rounding in T and U.** The matrix that is factored differs from the exact one by an error of size eta per entry: eta = 2^-52 with a user Jacobian, 6e-11 (about
4 u / 2^-17) by differences; the QR itself adds a modest multiple of u. So B + E is factored, |E| <= c n eta |B|. If B q = 0, |q| = 1, and q = q' + p with q' in the computed kernel and p orthogonal to it, then
(B + E) p = E q, so |p| <= |E| / s, s the smallest singular value kept. s/|B| is estimated by the last pivot kept over the first, rho = |R_rr| / |R_11| (an estimate, no bound; with column
pivoting it is seldom far off). So entries of T and U of size at most 8 n eta / rho, and never above 1e-3, may be nothing but rounding and are set to 0. Without this a 2e-17 in place of 0 times an entry of C passes for a term
of S: its size enters Z_ij as well, so the comparison with Z can't see it, and small integer pencils of index 2 are called index 1. The factor 8 is a choice.
The other way round, a *real* entry below that level is lost, and that too can turn `Higher` into `One`. So with an exact Jacobian S is formed twice, with these entries and without, and the answer is `Higher` if either S is singular. By differences only the second is used: there most entries of that size are rounding, and the first vote refused more circuits of index 1.

**The step for y'.** A central difference for column j of F_y' with the step h has in row i a rounding error of about 4 u size_i / h, where size_i = |F_i| + sum_k (|F_y,ik y_k| + |F_y',ik y'_k|) stands for the terms of the equation. The first differences take h = 2^-17 max(|y'_j|, 1), or `size_yp` for 1: 1 V/s, where the scale of a circuit in pF and
kOhm is 10^9 V/s. The capacitor's term is then below or near the rounding of the resistors' currents, F_y' is known to few digits, and so is its kernel. Relative to the entry b_ij the error is 4 u size_i / (h |b_ij|), and it is at most the assumed eta = 4 u / 2^-17 in every row where b_ij is not 0 if **h = 2^-17 p_j, p_j = max_i size_i / |b_ij|**:
p_j is the y'_j whose term would be as large as the others in the equation that needs it most. The first differences give b_ij well enough for that. So, for the index test only: where 2^-17 p_j is more than 8 times the step used, the column is made again with it; two rounds, since a term may show only at the step found from another equation.
Where F is not finite there, the step is divided by 1024, until it is no larger than 8 times the first. If a new column differs from the old one by more than 4 (n + 4) 2^-52 size_i / h_old (rounding of the old one) + 1e-6 of itself, F is curved in y' over the longer step, and the old one stays.
Cost: at most 4n more values of F where F is finite, 2 for each column in each round, and none if all first steps were large enough. F is linear in y' for circuits and mechanical systems, so there the longer step costs no accuracy. F is called at y' up to 10^9 times larger than given and more: return NaN, not an error, where it is not defined; an error ends the call.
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
- F_y' with 2^-53, relative, in place of zeros, in units of 2^-13 to 2^13 (pencils.py, `dust13`), exact: 17 of 5106 of index 1 refused, 8 `NotTested`, and 5 or 6 of 894 of index 2 or more let through. Where such an entry decides the rank of F_y', a problem of index 2 lies within one rounding of one of index 1, and no numerical rank tells them apart. An integration from such a start can end with wrong values and no error: in nu.implicit-dae-bdf, which makes the same test, 4 of a reviewer's 1964 singular problems and problems of index 2 or more of this kind did, with the exact Jacobian at the tolerance 1e-3, wrong by 370 to 680000 tolerances. Such rounding also comes from ordinary sums, as when the capacitors at a node of a circuit are added up in decimal numbers. **So set entries that are 0 by the equations to exactly 0 in the Jacobian**: with exact zeros in place of the 2^-53 all 2858 problems of index 2 or more of this kind (seeds 77, 79, 80) are reported as `Higher`, and 2 of the 15142 of index 1 are refused (40 with the rounding left in).

These are counts in these sets, not bounds. No matrix need be nearly singular to be misjudged: units alone can do it. **What helps:** the exact Jacobian of both parts, with exact zeros; one unit for quantities of a kind, best such that the entries of F_y' and F_y have similar sizes; by differences a y' of the size that the problem has, not 0.
In this pack `Higher` is a warning beside a consistent point; nu.implicit-dae-bdf has the same test and refuses to integrate then ("refused" in this section). By differences `size_yp` with the typical size of y' (volts per second, not 1) removes what the first step loses: nearly all wrong answers for capacitors in one unit, but few or none in circuits of 10 to 40 nodes with pF, nF and uF mixed (the table above: 8, 23 and 28 of index 1 are called `Higher` with it and without it); there only the exact Jacobian helps. For integer pencils in units of 10^+-10 it doesn't help (RESULTS.md).
Earlier versions reported `One` for F_y' = [0, -2e-5; 0, -1e-5], F_y = [-200, 3e-5; -100, -3e-5], y = (0.005, 33333.3), y' = 0 (index 2); now it is `Higher`.

**Large constants and large values.** (A + z) - (A + 1e-6 A) = 0 from z = 0 without sizes is solved for A = 1.7e9 and ends in `Singular` for A = 1.7e12 and more (times in ms, us, ns): the step, 2^-17 of the size 1, is lost beside A. `size_y` of about the expected z, here 1e-6 A, cures it.
The other way round, the step for a large y is 2^-17 |y|, 3.6 hours for a Unix time in s, and `size_y` can't make it smaller: an F that varies faster, such as sin(2 pi (y - t0) / 3600), needs a Jacobian or a shifted origin.

## Differences a user of MATLAB could see
- When the residual stays large, `decic` returns with a large `resnrm`; here it is an error that carries the point.
- Results are usually accurate to rounding and not only to RelTol = 1e-3, because of `polish`.
- MATLAB's page does not say whether masks may hold values other than 0 and 1; here they are booleans.
- `single` input is not treated separately. Default AbsTol is 1e-6.

## Cost
One QR per step, O(n^2 (m - n/3)) operations, m <= 2n free components; O(n^2) numbers of memory. By differences 4n values of F for each
Jacobian (one per step, and one at the guess) plus 2 for each component of y and y' that gets the second look: 8n if all are 0, as is usual for a guess y' = 0 with zeros in y; 2 more for each further h under "Small unknowns", otherwise one or a few. With `index_test`, and F_y' by differences, at most 4n more at the solution, more where F is not finite there ("The step for y'").

## Not done
Sparse or banded Jacobians; bounds on components (y >= 0); the hidden constraints of higher index.
