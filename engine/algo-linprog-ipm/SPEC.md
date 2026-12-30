# nu.lp-ipm: primal-dual interior point method for sparse linear programs (Mehrotra)

## The problem

    minimise c'x   subject to   rl <= A x <= ru,   l <= x <= u

A is m x n and sparse. `Lp` holds it by columns: column j has the entries `val[t]` in the rows `row[t]`,
`ptr[j] <= t < ptr[j+1]`, in any order, each row at most once. Any bound may be infinite; `rl = ru` is an equation;
`l = u` fixes a variable. m = 0 and n = 0 are allowed. Only the IEEE infinities mean "no bound" (1e20 is a number).

`solve(lp, options, cancel)` returns a `Solution` or an `Error`.

| option | meaning | default | range |
|---|---|---|---|
| `eps` | tolerance of the three tests below | 1e-8 | 1e-12 to 1e-2 |
| `max_iter` | iterations of one run | 200 | any |
| `memory` | bytes for one Cholesky factor with its work space and the dense columns' part | 2^31 | any |

## What is returned

**Signs.** z = c - A'y. y_i > 0 presses on rl_i and y_i < 0 on ru_i; z_j > 0 presses on l_j and z_j < 0 on u_j. The dual
objective is

    dobj = sum(y+ rl - y- ru) + sum(z+ l - z- u)      (v+ = max(v,0), v- = max(-v,0))

over the finite bounds. A part of y or z that presses on an infinite bound isn't in dobj; it is the dual residual.

**Measures**, always computed from the caller's unscaled data and the returned x, y:
- `primal_residual`: 2-norm of the violations of rl <= Ax <= ru and l <= x <= u. (x is moved into [l, u], so only rows count.)
- `dual_residual`: 2-norm of the parts of y and z on infinite bounds. (y is cleaned of them, so only z counts.) Infinite if an entry of z isn't finite.
- `gap`: |pobj - dobj| and the error bounds of both.
- `norm_b`: 2-norm over the rows of the finite bound of smaller size, 0 for a free row. `norm_c`: 2-norm of c.
- `worst()`: the largest of the three quotients primal_residual / (1 + norm_b), dual_residual / (1 + norm_c), gap / (1 + |pobj|); infinite if a number isn't finite.

Ax, c - A'y and both objectives are summed with Neumaier's correction and exact products, and each sum has a proved bound for its error (below).
That bound is added to every violation, to every part on an infinite bound that rounding could hide, and to the gap. So the gap is an
upper bound for the exact one (or it is infinite or NaN after an overflow, and `worst()` is infinite then), and the two residuals are too, up to the plain rounding of the two norms (a relative error of about (m + n) 1e-16, and
an absolute one of up to 5e-324 at the lower end of the range).

**Status**
- `Optimal`: primal_residual <= eps (1 + norm_b), dual_residual <= eps (1 + norm_c), gap <= eps (1 + |pobj|). They hold for the exact numbers
  too, up to relative errors of about (m + n) 1e-16. The first test is relative to the largest right-hand sides, also those of rows that have nothing to do with
  the violated one: min x1 + x2 + x3 with x1 = 1e9, x2 + x3 >= 5, x2 + x3 <= 1, x >= 0 is infeasible by 4, and `Optimal`.
- `PrimalInfeasible`: `certificate` is a vector y of length m that passes the Farkas test (`farkas`).
- `DualInfeasible`: `certificate` is a direction d of length n that passes the ray test (`ray`). What that proves is below. If the
  `residual` that `ray` gives for it is 0, the program is unbounded or infeasible (which of them isn't decided). If it isn't 0, the program may
  also have an optimum, with multipliers of size 1e8 or more. If a program is both primal and dual infeasible, either status may come back.
- `Numerical`: none of these. x and y are the best iterate found, with its measures.

With a certificate, x and y are the best iterate too, and nothing is claimed about them beyond their measures. With numbers near the ends of
the double range, x, y and z may then (and with `Numerical`) hold infinite entries, and z also NaN; with `Optimal` they don't, since each makes a residual infinite.
`iterations` and `factorisations` count all runs, the auxiliary ones included. No basis is returned; `algo-linprog-crossover` goes on to one.

**The certificate tests.** `farkas` and `ray` first multiply the vector by a power of two that brings its largest entry into [1, 2).
(Entries below 2^-1022 of the largest are rounded by that; the tests are about the scaled vector.) `certificate` is already scaled.
- Farkas vector y: z = -A'y. Every y_i presses on a finite bound. value = the sum for dobj with this z, w_j = the part of z_j on
  an infinite bound.
- Ray d: d_j >= 0 where l_j is finite, d_j <= 0 where u_j is finite. value = -c'd, w_i = the amount by which (Ad)_i has the
  wrong sign (< 0 with rl_i finite, > 0 with ru_i finite).

The test passes if all of these hold, S being the sum of the sizes of the terms of value:
1. each w_k <= 1e-8 * (sum of the sizes of the terms of that entry of A'y or Ad),
2. value > 1e-8 S and value > 1e-290,
3. sum w_k <= 1e-8 value.

Rounding only makes the tests stricter: the `value` reported and tested is a lower bound for the exact one up to its own last rounding (it is above it by at most a
relative 1.2e-16, see "The rounding errors"), `residual` an upper bound for the
exact sum w_k, and in test 1 each w_k has its error bound added.

**Errors**: `Shape` (array lengths, `ptr`, a row index, a row repeated in a column), `NotFinite` (a NaN anywhere, an infinity in A
or c), `Bounds(kind, index)` (lower > upper, lower = +inf, upper = -inf), `Option`, `TooLarge` (the memory cap), `Cancelled`.

## Method

1. Programs settled by one row or one empty column are answered first, with a certificate that passes the tests: a fixed number of passes over A tests
   all rows, and the empty column with the largest cost (the others can't pass if it doesn't).
2. Fixed columns, free rows and empty rows are left out. Every other row that isn't an equation gets a slack column. Rows and
   columns are scaled (five passes over rows and columns by 1 / sqrt(smallest * largest entry), left out if all entries are between 1/16 and 16 and within
   a factor of 16 of each other; then column maxima 1), then b with the bounds, and c, by their largest entries. All factors are rounded to powers of two,
   and each is kept in 2^-300 to 2^300 (about 1e-90 to 1e90). Data outside that range isn't brought to size 1, and such a program
   may end as `Numerical` though it is easy: min x + y, x + 2y >= 1e120, x, y >= 0 does.
3. Every finite bound gets its own positive distance (w = x - l, v = u - x) and multiplier. Free variables stay free, with 1e-8 on
   the diagonal in place of their missing barrier term.
4. Starting point: the x nearest to the point of the box nearest to 0 with A x = b, and the least-squares y; w, v and the multipliers are moved inside
   by Mehrotra's shifts, one for all of w and v and one for all multipliers. (With two bounds z's positive part goes to l, its negative part to u.)
5. Each iteration: one factorisation, a predictor step, sigma = (mu_aff/mu)^3, a corrector step, and separate primal and dual step
   lengths, 0.995 of the way to the boundary and at most 1. The target sigma mu has a floor of 1e-3 of what the gap test needs.
6. Linear algebra: the normal equations M dy = r, M = A D A'. The sparse Cholesky factor is that of M + 1e-10 I after an approximate
   minimum degree ordering. A row whose list of columns has been read too often there (more than 1e7 entries in all, and twice nnz + m) is put
   last. Conjugate gradients on M with this factor as preconditioner (at most 40 steps for one system) take
   the place of plain iterative refinement, so the regularisation doesn't bias the solution.
   Pivots below 1e-13 of their diagonal entry are replaced. If a step leaves too much of the equations, up to three other ways to
   factor are tried (another pivot rule; the diagonal times 1 + 1e-12; more regularisation) and the best step is taken.
7. Columns with more than 10 sqrt(m) entries, or more than m/2 if that is less, are kept out of the factor and put back by a Schur
   complement, if there are at most 200 of them and at most m/2. With more, all columns go into the factor. (m: the rows left by item 2.) The
   Schur complement's solution is these columns' part of dx itself. The formula dx = D (A'dy - r) is used for the other columns only: a
   variable far from its bounds has a huge D, which would multiply the rounding errors of dy.
8. The iteration stops when the three tests hold *and* the scaled residuals and gap are also <= eps. If those stop improving
   for more than 5 iterations while the three tests hold, the answer is `Optimal` all the same.
9. If the run ends without an answer, and not at `max_iter`, the program is scaled again with an entry below 2^-6 times the largest one of its row or column
   counted as that much in 1 / sqrt(smallest * largest). If this changes a factor, there is a second run, and the better answer of the two is kept.
   Without this limit one entry of 1e-17 in place of 0 can spoil the scaling; with it other programs fail (RESULTS.md).
10. If there is still no answer, two auxiliary programs look for a certificate:
   - min sum(s + t), rl <= Ax + R(s - t) <= ru, l <= x <= u, s, t >= 0, with R the rows' largest entries. Its multipliers are a Farkas vector
     when the optimum is positive.
   - min c'd over the recession cone cut to a box. Its solution is a ray when the optimum is negative.

   Both are feasible, and both are bounded. If one would pass the memory cap it is skipped.

## What is proved

**The factor's structure.** Let f(k) be the row of column k that is eliminated first. The graph with the edges (f(k), i), i in column
k, has the same filled graph as A D A'. Its edges are edges of A D A'; and eliminating f(k) joins all its later neighbours, so every pair
in column k is joined. Hence the structure of L is found in space O(nnz(A)) beside L's own, without forming A D A'.

**Optimal, as a bound.** For any x, y and z = c - A'y: c'x = y'(Ax) + z'x. If x is in [l, u], the terms of c'x - dobj are
nonnegative apart from two kinds: a violated row contributes at least -|y_i| viol_i, and a z_j on an infinite bound at least -|z_j| |x_j|. So
pobj - dobj >= -(sum |y_i| viol_i + sum over wrong z_j of |z_j| |x_j|). With both residuals 0 the optimum lies in [dobj, pobj], up to the error bounds of the two, which `gap` contains. With small ones it need
not: a tiny violation times a huge multiplier can matter. `Optimal` states the three inequalities and nothing more.

**Farkas test.** If y passes, every feasible x has an entry of size at least 1e8. Proof: for a feasible x,
0 = y'(Ax) + (-A'y)'x >= value - sum w_j |x_j|, so value <= max|x_j| sum w_j <= max|x_j| 1e-8 value. If all w_j = 0, there is no feasible x.

**Ray test.** If d passes, every dual feasible y has an entry of size at least 1e8. Proof: with z = c - A'y of the right signs,
z'd >= 0 (each term, by the signs of d), so value = -c'd = -y'(Ad) - z'd <= sum w_i |y_i|, since the terms of -y'(Ad) with the right sign of (Ad)_i
are <= 0. If all w_i = 0, there is no dual feasible y.

**The rounding errors.** All proofs here are about exact numbers. They hold for the computed ones, because `value` is a lower bound up to one rounding and `residual`, the
two residuals and the gap are upper bounds (`measure.rs`: `Entry`, `lost`, `wrong_part`, `verdict`, `measure_checked`). u = 2^-53.
- *A compensated sum of k products* is off by at most 4 k u C before its last addition, C the computed sum of the sizes of its corrections, and that addition by a
  relative u (2 u is used; nothing if the corrections sum to 0). The gap's own additions are covered by a factor 1 + 16 * 2^-52.
  Proof: a product is its rounded value plus a remainder, found exactly by a fused operation; each addition to the running sum leaves an error, found exactly by
  Neumaier's branch. So the exact sum is the running sum plus these 2k corrections. They are added plainly, which costs at most (2k - 1) u times the sum of their
  sizes, to first order. The factor 2 left over covers the higher orders and the rounding of C, for k u far below 1. If C = 0 the sum is exact.
- *Underflow*: the remainder of a product below 1e-280 may be lost in part, by at most 2^-1075. 2^-1074 is added for each, except where one factor is a power of
  two and a division shows the product to be exact.
- *The last subtraction*: `value` is v - D in double precision, v the compensated sum and D >= 0 at least its error. v - D is a lower bound, but the subtraction is rounded, so
  `value` may be above the exact number by at most u |value|. That happens when D is below half a unit of v: one row 1e-200 x >= 1 with 0 <= x <= 1e-200 and y = 1
  has the exact value 1 - 1e-400, and `value` is 1. The conclusions stay: `value` > 0 still implies an exact value > 0, and the 1e8 of the two proofs changes by a relative 1.2e-16.
- *Overflow*: if a sum isn't finite, its error bound is infinite, and no test passes that needs it.
- *z_j on a finite bound*: if z_j is known up to e, z -> (its part of value) has slopes among the finite bounds that z_j can press on, so
  the part is off by at most e times the larger of their sizes. This is taken off value, and added to the gap. It matters when A'y cancels or a bound is huge.
- The sums of the error bounds and of the w_k have nonnegative terms, and are multiplied by 1 + (n + 16) 2^-52.

So a program that is infeasible by a relative 1e-8 or less may be called `Optimal`; one whose only solutions are larger than 1e8
may be called `PrimalInfeasible`; and one with an optimum whose multipliers are all larger than 1e8 may be called `DualInfeasible`.
Shown in `check/hostile_lps.py` and `tests/`: min x + y, x + y >= 1, x + y <= 1 - 1e-8, x, y >= 0 is `Optimal`
(with other costs `Numerical`, for example with 0), with 1 - 1e-4 it is `PrimalInfeasible`; min -x, x - (1 - 1e-9) y <= 1, -x + y <= 0,
x, y >= 0 has the optimum -1e9 and is `DualInfeasible`.

## What isn't proved

- Convergence. Mehrotra's rules carry no polynomial bound here or, as far as our sources say, elsewhere. With no strictly feasible point, or with
  data of very different sizes, the status may be `Numerical`. It may be so for ordinary programs too, with a strictly feasible point and data of
  size 1: we know no class of programs that is always solved. Of 642 programs with many rows over a few dense columns (minimax fits and
  random ones, `check/fits.py`) 6 end so, all fits by polynomials of degree 9 or 11.
- That x is in the interior of the optimal face. That is where the central path leads, and the tests see it on
  small programs (min x1 + x2, x1 + x2 = 1 gives (1/2, 1/2)), but the returned x is only near the face, as the tolerances say. An entry whose
  limit is on a bound may be returned exactly on it.
- That the minimum degree ordering gives little fill, or that putting a long row last costs none.
- That a large program is solved whenever memory allows: one of three bands and staircases with about a million entries ended as `Numerical` (RESULTS.md).
- That the optimum is right to 1e-8 relative when it is small: the gap test is absolute below 1. With costs of about 1e-9, an `Optimal` objective
  can have few right digits; scale the costs then.
- That a smaller `eps` can be met. Of 92 Netlib programs (all but dfl001) 90 were `Optimal` with eps = 1e-9, 90 with 1e-10 and 85 with 1e-12.

## Cost and limits

- In one run: one factorisation per iteration as a rule, at most 4; one for the starting point; at most 10 for final corrections of the primal
  residual. On the Netlib set: median 20 in all, most 74. The second scaling and the auxiliary programs cost runs of their own, so a `Numerical` answer costs up to four.
- The work space alone needs about 1.2 MB, so a smaller `memory` refuses every program that has rows after item 2 of the method. With a 32-bit `usize`, `memory` above 2^31 - 1
  counts as that.
- `memory` is checked after the symbolic analysis, before the factor is allocated. Ordering and counting come first, so
  a refusal takes time too (RESULTS.md). Not counted in `memory`: copies of the program and vectors, a fixed number of arrays of size nnz + m + n.
- The ordering reads the columns of a row once for each pivot next to it. Such a list never grows. A row is put last when more than
  max(1e7, 2 (nnz + m)) entries of its list were read, so no single row costs much more than that. The sum over the rows has no near-linear bound.
- `cancel` is asked before each of the passes of item 1, before every supernode, dense column, linear system and conjugate gradient step, after about 4 million multiplications of updates,
  and in the analysis at least after about a million entries read, beside those for one pivot, row or supernode and the linear passes that build the lists. Between two questions lies at most one of:
  a fixed number of passes over A (at most about thirty: scaling, measuring an iterate, testing it as a certificate); two solves with the whole factor L and the dense columns; one supernode of at
  most 192 columns, or the update one such supernode sends to another.
- Single thread. The same input gives the same bits on the same machine.

## Differences from the entry

- More than 200 heavy columns aren't handled apart (then the Schur complement would itself be big), nor more than m/2. They all go into the factor then, and the time jumps (RESULTS.md: from 2 s to 58 s). For m < 400 the limit is m/2 entries, not 10 sqrt(m).
- Conjugate gradients instead of plain iterative refinement, and the extra stopping test on the scaled program (item 8).
- The entry takes the signs of y and z from nu.lp-dual-simplex. That pack isn't here; the signs above are those of the dual objective in the entry.

## The cost before the start

`cost(lp, cancel)` finds, by the ordering and the counts alone, in memory linear in the program's size:
- an `Options::memory` with which no run of `solve` is refused: per supernode its rows times its columns, and for its largest update its rows below times at most 192 columns. `full_memory(m)` is at least that for every program with m rows;
- the multiplications of one factorisation, half the sum of the squares of the columns' counts, and for d columns kept apart 2 d passes over the factor and d^2 m / 2 more. An iteration takes one factorisation, now and then two.

## In WebAssembly

With the feature `library` of `sagebrush-nd` (no panic handler) the crate builds for `wasm32-unknown-unknown`; `engine/algos-linprog/src/ipm.rs` is its kernel there.

## What existed before

No interior point method and no sparse Cholesky in `engine/` or `lib/`, and no `scipy.optimize.linprog`. There are `lib/_sage_milp.py` (exact rational simplex) and `linprog_` in
`lib/_matlab_optim.py` (two-phase simplex with Bland's rule), both dense textbook methods in Python; `engine/nd/src/chol.rs` is dense.
