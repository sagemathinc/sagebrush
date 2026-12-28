# nu.lsq-nnls-bvls: nonnegative and bounded linear least squares

## Problem
Given A (m x n, dense column-major or sparse CSC, any m and n including 0, any rank), b in R^m and bounds l <= u in R^n (l may be -inf, u may be +inf):

    minimise norm(A x - b)_2 over l <= x <= u.

`nnls` is l = 0, u = +inf. Fitted values A x are unique; x need not be.

## Output (`Solution`)
| field | meaning |
|---|---|
| `x` | feasible point: l_j <= x_j <= u_j holds exactly, in floating point |
| `residual`, `residual_norm` | r = b - A x, evaluated in double-double and rounded; norm(r), as `scipy.optimize.nnls` returns it. The squares can't under- or overflow |
| `gradient` | g = -A'r, the gradient of (1/2) norm(Ax-b)^2, from r before it is rounded to doubles |
| `dual`, `dual_low` | the vector w = dual + dual_low of the certificate, see below |
| `state` | per variable: `Free` (strictly inside the box), `AtLower`, `AtUpper`, `Fixed` (l_j = u_j) |
| `status` | see below. It speaks of the KKT conditions and of the value. **Whether x itself is close to the minimiser is what `unique_shown` and `uncertainty` say** |
| `kkt_ratio`, `kkt_ratio_backward` | largest KKT violation at x divided by tol_j, for the two tolerances below. The violation includes a bound of its own rounding error |
| `dual_ratio` | <= 1: the certificate (x, w) passes, see below |
| `change` | the largest wrong sign of A'w, relative to the terms of its own column, see below |
| `lower_bound`, `bound_scope`, `gap` | duality bound on the optimal value of (1/2) norm(Ax-b)^2 |
| `unique_shown` | true: `status` is `Optimal` or `OptimalBackward`, `change` <= 2^-80, and the columns that are free or have no clear gradient are independent by a margin (each has a part orthogonal to the others above 64 eps sqrt(k) norm(a_j), or 0.01 norm(a_j) with the normal equations, x is determined to 1e-3 of what the rows of its column ask for, and the gradients that hold the other variables at their bounds stay clear of 0 within `uncertainty`). The problem then has one minimiser x*. false: not shown (x may still be unique). A numerical statement, not a proof |
| `uncertainty` | if `unique_shown`: abs(x_j - x*_j) is at most about this. It is 64 times the most that a change of each row by what the certificate allows there (4 eps (abs(b_i) + sum_j abs(a_ij x_j)), see below), or of each gradient by 2^-80 of its terms, does to x_j, in six patterns of signs that look random, and of the rounding of this computation itself, which counts where heavy rows hide light ones, plus 16 times the step that the remaining gradient asks for (of all variables together, or of x_j alone if that is more), plus eps abs(x_j) + 5e-324; 0 (but for eps abs(x_j)) for a variable held at its bound by a clear gradient. An estimate, not a bound; no exact optimum was farther away in the tests (RESULTS.md). **Look at it when rows are heavy**: with time stamps of 1.7e12 + i in m rows (milliseconds) and an offset x_2 = 0.001 in every second row, `uncertainty` of x_2 is 0.4 for m = 4, 0.008 for m = 100 to 1000 and 0.0001 for m = 100000; with 1.7e15 (microseconds) it is about a thousand times that, 8 to 16 for m = 100 to 1000, and an offset of 0.5, less than the rounding of a stamp allows for, comes back as 0 there. Always finite if `unique_shown` is true, infinite if false |
| `iterations`, `dropped` | variables freed (accepted), and free variables put back on a bound |
| `diagonal_ratio`, `normal_equations` | max/min abs diagonal of R for the free columns, each scaled by a power of 2 (a lower estimate of their condition number k); whether the normal equations were used. With them the free solution loses about k^2 eps instead of k eps before refinement |

### Status
KKT violation of j: abs(g_j) if Free; max(0, -g_j) at a lower bound; max(0, g_j) at an upper bound; 0 if Fixed.
- `Optimal`: every violation <= tol_j = 10 max(m,n) eps norm(a_j) norm(b), eps = 2^-52, **the certificate passes, and `change` <= 2^-80**: no sign is wrong beyond the rounding of w.
- `OptimalBackward`: the same with norm(b) replaced by S = norm(b) + sum_k norm(a_k) abs(x_k), and the certificate passes, with `change` up to 2^-48: x is the exact minimiser for data that differ in their last digits (below). When norm(b) is much smaller than the terms of Ax
  (b = 0 with nonzero bounds; ill-conditioned free columns), rounding x itself to doubles moves g_j by eps norm(a_j) sum_k norm(a_k) abs(x_k), so the first test can't be met by any
  method that returns doubles. It is never reported as `Optimal`. For b = 0 the first tolerance is 0: `Optimal` is given only if the violations are proved to be 0, so a violation that is
  exactly 0 but was computed with inexact terms is reported as `OptimalBackward` too.
- `Stalled`: no change that can be computed improves the objective, but one of the tests fails. x is feasible; it may be right, but that is not shown. See "Limits" below, `kkt_ratio_backward`, `dual_ratio` and `gap`.
- `Limit`: `max_changes` variables were freed; without that option, 10 n variables were freed one after the other while the objective fell by less than 2^-40 of itself altogether. x is feasible.
- `Storage`: the orthogonal factor would exceed `max_storage` numbers, m times the number of free variables (no limit without that option). x is feasible.
All five carry the full certificate, computed the same way.

### The certificate
A tolerance relative to norm(b) says little when some rows are heavy or when there are many rows. A = [[1e8, 1e8], [0, 1]] (rows), b = (1e8, 1), x >= 0: x = (1, 0) meets it, with residual 1, but the only
minimiser is (0, 1), with residual 0. A million time stamps t = 1.7e9 + i with b = t + 0.5 d, d = 0, 1, 0, 1, ...: x = (1, 0) meets it, but (1, 0.5) is right. So the solver also returns w, the residual before x was
rounded to doubles (or 0, if the residual is only rounding in every row), and `dual_ratio` <= 1 means two things, with constants that depend neither on m nor on n:
1. abs(r_i - w_i) <= 4 eps t_i in **every row** i, with t_i = abs(b_i) + sum_j abs(a_ij x_j). Rounding x to doubles alone moves r_i by up to eps/2 sum_j abs(a_ij x_j), an eighth of this.
   There is no floor: a row whose terms are all 0 must have w_i = 0, and underflow counts against the answer. (Up to round 4 rows with b_i = 0 were allowed 2^-90 of the size of the whole problem more. Beside rows 10^27 times heavier that let a wrong point pass: (W, 0), (W/3, 0), (1, -1), b = (0.7 W, 0.7 W/3, 0) with x = (0.7, 0).)
2. v_j <= 2^-48 sum_i abs(a_ij w_i) for **every column** j, where v_j is the KKT violation of -A'w at x_j. `change` is the largest v_j / sum_i abs(a_ij w_i). With w = 0 nothing is asked here, and 1 says that every row is met to rounding.

Both are relative to the terms of their own row and column. Multiplying a row by a weight, w_i divided by it, or a column by a unit changes neither, and norm(b) isn't in them: up to round 3 it was, and an equation x_1 + x_2 = x_3 with weight 1e13 and right side 0 let a wrong point pass.

What follows from them:
- **The value.** For ANY feasible z, however far away: (1/2) norm(Ax-b)^2 - (1/2) norm(Az-b)^2 <= (1/2) norm(r-w)^2 + sum_j v_j abs(z_j - x_j).
  Proof: (1/2) norm(Az-b)^2 >= w'(b-Az) - (1/2) norm(w)^2, so the left side is at most (1/2) norm(r)^2 - w'(b-Az) + (1/2) norm(w)^2 = (1/2) norm(r-w)^2 + w'A(z-x), using b = r + Ax; and
  (A'w)_j (z_j - x_j) <= v_j abs(z_j - x_j) because z_j can only leave x_j in the directions the bounds allow.
  For `Optimal`, v_j <= 2^-80 norm(a_j) norm(w), so the part of the second sum in the value (1/2) norm(w)^2 is at most 2^-79 sum_j norm(a_j) abs(z_j - x_j) / norm(w).
- **The data.** x is the exact minimiser for some data A~, b~ with abs(A~ - A) <= `change` abs(A) in every entry and abs(b~_i - b_i) <= (`change` + 4 eps) t_i in every row.
  Proof: let d_j = (A'w)_j / sum_i abs(a_ij w_i) where that sign is wrong, else 0, and a~_ij = a_ij - d_j abs(a_ij) sign(w_i). Then (A~'w)_j = 0 there and is unchanged elsewhere. With b~ = A~x + w the residual of x is w, so the KKT conditions hold exactly;
  and b~ - b = (A~ - A) x + (w - r). (The problem is convex: they are sufficient.)

**What rounding x costs.** x is returned in doubles, and term (1/2) norm(r-w)^2 allows for that, so also an `Optimal` value may be far above an optimum that is much smaller than the terms of Ax: A = (3), b = 1e17 gives the double nearest b/3, residual 4 and value 8, where the exact optimum is 0. This term is at most (1/2) sum_i (4 eps t_i)^2.

**What doesn't follow.** The minimiser for the data as given may be far from x, **with either status**, and for `OptimalBackward` its value may be lower by more than the last digits of the value. This happens when changes of the data in the 15th digit move the minimiser far:
- *Columns that are dependent up to rounding.* A variable whose gradient is between 2^-80 and 2^-48 of its terms is freed only if its column has a part above 2^-20 norm(a_j) independent of the free ones; otherwise low-rank data would send x to 1e10 and beyond for the sake of rounding. The exact minimiser for the data as given may be at 1e14 with a visibly lower value.
- *Heavy rows that disagree with each other.* Rows (W, W), (W, W), (1, 0), (0, 1) with b = (W, 2W, 1, 0.5): the light rows decide, x = (1, 0.5), and that is returned for W = 2e7 (normal equations: 1.5e7). From about 3e7 on their part of the gradient is below 2^-48 of that of the heavy rows; the pack then returns (1.5, 0): as `OptimalBackward` up to about 1.1e12, **as `Optimal` beyond**, by both methods, because the wrong sign, which falls like 1/W^2 relative to the terms of its column, is then below 2^-80. Among random problems of this kind the point called `Optimal` was far from the minimiser in 12 of 60 at W = 1e13 and in 47 of 60 at 1e15 (review of round 4). (A large value that no column explains, in a row of zeros, does no such harm: among 7470 random problems with b_1 = 1e15 to 1e60 there every x was right, and one answer was `Stalled`.) The value is right to 1e-15 of itself.
`unique_shown` was false in all these cases. The reasons: up to 1.1e12 `change` is above 2^-80; then the gradient that is left, in light rows, would still move x by far more than 1e-3; from about 1e14 on the columns differ by less than the rounding of the heavy rows. **So a program that needs x, not only the fit, must test `unique_shown`, not the status.**

**What to expect.** Data of full rank with rows of similar size: `Optimal`. Data of low rank that were rounded to doubles: usually `OptimalBackward`, with the same value as before: some signs are wrong by the last digit, because the dependence of the columns holds only up to rounding. In the review of round 4 that was so for 99% of the problems of rank 3, 47% of small ones of rank 2, 40% where one column is the sum of two others. A program should accept both.

check/ tests both conditions with sums that aren't rounded at all, for all data accepted here; it refuses NaN and infinity in A, b, x and w. Sums over rows in its tolerances are exact too; S is a sum of n terms in doubles, a relative error of about n 2^-52, and the comparison allows 2^-40.
For n <= 8 check/ also finds the exact minimiser of any data in whole numbers (`accept_unique`) and tests `unique_shown` and `uncertainty` against it.

**Limits.** Heavy rows (equations with a weight) that can be met together, with any right side: right and `Optimal` or `OptimalBackward` up to a weight of 1e14 in the tests (RESULTS.md); from about 1e16 on the light rows are below eps times the heavy ones *within the columns*, the columns look dependent, and most such problems end as `Stalled` (in a range between, either). The example at the start of this section is right up to 5e15 and `Stalled` at (1, 0) from 1e16 on. `unique_shown` ends at about 1e13.
In general `Stalled` is to be expected
- when the columns are independent only through entries below about 1e-15 of their norms, and those entries matter: 112 of 750 random problems with rows scaled by 10^U(-10,10) to 30 x 30, nearly all with an exact optimum of 0; none of 750 with 10^U(-6,6);
- when the gain that is left is real but below 2^-104 of the objective, so that double-double can't show it (x is then right but for tiny entries, or wrong only where light rows decide: with rows more than 1e20 times heavier than others up to 13% of the random problems ended so, RESULTS.md);
- with subnormal data, see "Errors".

`Limit` without `max_changes` means the same, beside very heavy rows: changes that gain almost nothing follow each other. It is rare on the problems of RESULTS.md with such rows (none in 30000, by QR; 4 in 56000 of the last review), but not where the sizes of the rows are spread evenly over many powers of ten: 139 of 240000 problems with 3 to 7 variables and rows scaled by 10^U(-s,s), s = 8 to 40.

The normal equations lose light rows much earlier. Expect `Stalled` from a weight of 1e7 on: mixtures with one row "sum of x = 1" (200 per weight, review of round 4) had none up to 1e6, 17 at 1e7 and 200 from 1e8 on; of the problems of RESULTS.md with weights of 1e8 and more a fifth to three quarters, and nearly dependent columns do so too. What they do call optimal passes the same certificate.

### Lower bound
For ANY vector w and any feasible x*: (1/2) norm(Ax*-b)^2 >= w'b - (1/2) norm(w)^2 - sum_j max{ (A'w)_j t : l_j <= t <= u_j }.
Proof: (1/2) norm(y)^2 >= -w'y - (1/2) norm(w)^2 with y = Ax*-b. We use the w of the certificate, double-double sums and a proved allowance for their rounding error; a result in the subnormal range is rounded down.
If a bound is infinite on the side where (A'w)_j is nonzero, the maximum is infinite; at a computed solution this happens for rounding reasons alone at nearly every free variable of NNLS.
Then that term is taken over abs(t) <= R_j = 8 max(abs(x_j), max_i t_i / max(abs(a_ij), 2^-40 norm(a_j))), i over the rows with abs(a_ij) >= 2^-900 norm(a_j), and (j, R_j) is listed in `bound_scope = Within(..)`: **the bound then holds for the feasible points
with abs(x_j) <= R_j for the listed j**, not for all. (R_j is cut at the largest double.) `bound_scope = Global` means no such restriction. The trivial bound 0 (always global) is returned when it is better.

## Errors (values, never panics)
`Dimension`, `NotFinite` (NaN or infinity in A or b, NaN bound), `Bounds(j)` (l_j > u_j, l_j = +inf or u_j = -inf), `Sparse` (column pointers, row index out of range, duplicate entry),
`TooLarge` (m n, or n^2 for the normal equations, is more than a `usize` counts; there is no other limit of size), `Range` (abs(a_ij) or abs(b_i) > 1e140, a forced start value
with abs(x_j) norm(a_j) above about 1e150, or a solution, gradient or value that overflows; the path decides here: a free
subnormal column may overflow although another minimiser is representable, as in A = [3.5e-323, 0, -3], b = 2, no bounds), `Cancelled`. n = 0 gives r = b; m = 0 gives the start point.

Below the normal range: with data or solutions in the subnormal range x and w can't be represented to full relative precision, and the status is then often `Stalled` (43% of 40000 problems made of integers times 5e-324 to 1e-300), also where x is right. The status is
judged by the x, `dual` and `dual_low` that are returned, after they were rounded to the caller's units. A term a_ij x_j or b_i that is below 2^-1000 of the largest one may be missing from `residual`, or be replaced there by a tiny number: A = I, b = (1e100, 1e-290), x >= 0 gives x = (1e100, 0) and residual (0, 4.3e-224), as `Stalled`.

## Cancel
The callback is asked before each freed variable, each inner step, **each removal of a variable** (many can meet a bound in one step), each column of a refactorisation, of a residual, of the certificate and of the uniqueness test.
Between two calls the work is at most O(m k) for k free columns plus a few products with A. (Longest pause for n = 2000 dense, eight inputs chosen to be bad: 0.09 s; for 10^6 x 5: 0.15 s; 10^7 x 5: 1.5 s.)

`Prepared::new` takes no callback: it checks and scales the data, 1.35 s for 10^8 entries. `Prepared::with` is the same with one, asked about every 10^6 entries; `nnls` and `bvls` use it.

## Memory
A copy of A (8 bytes per entry; sparse 16 and 8 per column), the orthogonal factor of m times k numbers for k free columns (m rows also for sparse A; `max_storage` limits it; reserved at once for as many columns as can be free) and up to a second copy of it (at most 10^8 bytes) to undo a change, R with k^2/2 numbers, about twenty vectors of length m; the normal equations n^2 numbers in place of the orthogonal factor.
Sparse 10^7 x 30 with one full column: 2.4 GB at the peak, input included.

## Method
Active set of Lawson-Hanson (Chapter 23, NNLS) in the two-sided form of Stark-Parker section 2:
free the variable with the best gradient, solve the least squares problem on the free columns, go to the first bound met, drop what sits on it, repeat.
- Free columns: thin QR, columns appended by Gram-Schmidt with reorthogonalisation and deleted with Givens rotations (Daniel, Gragg, Kaufman, Stewart 1976). Cost of one change: O(m k) + one product A'r;
  a change that is undone with variables dropped on the way restores a copy of the factor (or factors the k columns again, O(m k^2), if it has more than 1.25 10^7 numbers), and at most once when nothing is left to free but the certificate fails, the k columns are
  factored again too. The uniqueness test at the end adds each column without a clear gradient to the factor: O(m q^2) for q of them, up to O(m n^2) (b = 0, n = 4000: one to two minutes; cancel works there, longest pause 0.5 s).
  The step is computed from the current residual, p = R^-1 Q1' r, so every step also refines the free variables.
- A column whose part orthogonal to the free columns is <= (1/2) sqrt(k+1) eps norm(a_j), k free columns, is dependent and rejected for the pass; so is a change whose
  computed change of the objective, -(1/2)(A d)'(r_old + r_new), isn't negative (then the previous state is restored). This also covers Stark-Parker's test for a first step of the wrong sign, which the code therefore doesn't have.
- This first part works in doubles. Its gradients come from r = b - A x until their rounding, eps norm(a_j) S, hides them; then from w = (I - Q1 Q1')^2 r, the part of r that the free columns can't reach. In exact arithmetic w = r at the minimiser over the free columns,
  but the rounding of a heavy row is mostly in the span of the free columns and disappears. This part ends at gradients of the size of its own rounding (that of w, and of a sample of the rounding of r sent through the same projection), or after two thirds of `max_changes` (of 10 n without that option).
- The second part goes on from there with x in double-double (x + low) and residuals in double-double. It frees variables as before (after at most 3 steps of the free variables alone, if their gradients are not small beside the one that is to be used), first those with gradients above 2^-44 of
  their terms. A change stays only if it lowers the objective, the difference being evaluated in double-double, or if x_j crosses its whole box and that is below the rounding of the objective. If it doesn't, up to 3 corrections with gradients in double-double are tried first, as Q1'r has the
  rounding of Q1.
- When nothing is left, the pair (x + low, w) is refined: w + A x = b, A_F'w = 0 (Demmel, Hida, Li, Riedy, Algorithm 1 and eq. (8), after Bjoerck), both residuals in double-double, corrections from the QR factors, at most 20 steps, until A_F'w is below 2^-90 of its terms. Here w is a
  double-double vector of its own, so A_F'w becomes small relative to w itself, however small w is beside b. After the third step in which x and w agree in every row, only w is corrected: the rounding of r would come back in its small entries. Entries of w below 2^-95 of the largest are set to 0
  if they are below eps t_i, and only if that makes the largest wrong sign smaller. If w passes both tests with a margin of 2 (test 2 at 2^-80), it is returned. Else every variable with a gradient above 2^-81 of its terms is tried, those below 2^-49 only if the last diagonal entry of R shows more than 2^-20 norm(a_j) of the column to be new.
  If nothing improves any more, the pair as it is meets the certificate or not.
  An x_j that is 0 in exact arithmetic comes out as rounding, about 2^-106 of the size of the problem, and a row with b_i = 0 that has only such terms can't be met to 4 eps of them. If such a row still fails after this refinement (terms below 2^-90 S sum_j abs(a_ij)/norm(a_j)), its free x_j are set to 0, and w_i too if nothing is left in the row; this is kept only if
  fewer rows fail afterwards; the objective isn't asked here. This 2^-90 decides what is tried, not what is accepted: the tests of the certificate follow, without it.
  When every abs(r_i) is within eps/2 of the terms of its row, nothing is freed any more and w = 0 is returned if no better w passes. The last x + low is rounded to x.
- Normal-equations option (Bro-de Jong): `Prepared::gram()` forms A'A once; `Gram::solve` then costs O(n k + k^2) per change plus two products with A per right-hand side. The final gradient, status and
  certificate still come from A itself. Dependence is detected only down to about sqrt(10 n eps).
  It never says `Optimal` for a point that fails the certificate, but it can't repair one: solve with `Prepared::solve` then.

### Differences from the papers, none of which affects what is an optimum
1. Start: the point of the box nearest 0 (Stark-Parker: the lower bounds). For NNLS it is the same point. A variable whose box has 0 inside starts there, non-free, and may be freed in either direction. This avoids
   starting at bounds such as -1e20, which would swamp b.
2. The best gradient is the largest abs(g_j) in the caller's units, smallest index on ties, as in the entry and the papers. (Until 2026-12-27 it was the largest abs(g_j)/norm(a_j). Where there are several minimisers that found another one than Lawson and Hanson's rule: for A = (1 2 3), b = 4 it was (4, 0, 0), not (0, 0, 4/3).)
3. Columns and b are scaled by powers of 2 internally (exact but for underflow).
4. Without `max_changes` there is no limit on freed variables while the objective falls (the entry: 3 n); the first part, in working precision, hands over to the second after 2/3 of 10 n. Consistent problems with rows of very different size need more than 3 n: 1540 for n = 500 in one case. With `max_changes: Some(3 * n)` the entry's limit applies.

## Termination
Exact arithmetic: after each outer step x minimises over {x_j fixed at its present bound or start value for j not free}, the objective has strictly decreased, a start value that is left never returns, and there are at most 4^n such
sets: finite. (Lawson-Hanson's proof with one more state per variable.) Floating point: the inner loop removes at least one free variable per turn; accepted outer steps are capped by `max_changes`, or else by 10 n since the objective last fell by 2^-40 of itself, and in the second part each lowers the true objective (up to double-double rounding; only setting x_j to 0 in rows that may be empty, see Method, isn't tested so, and the same cap bounds what follows from it); rejected ones are at most n in a row in each part; refinement is capped. So it always ends.
No polynomial bound is claimed.

## Not claimed
That x is close to a minimiser, or its value close to the optimum, when columns are dependent up to rounding or heavy rows disagree: see "What doesn't follow". `unique_shown` with `uncertainty` says when x is close (a numerical statement, not a proof).
Which minimiser is returned when several exist (in particular not the one of least norm); that `Free` variables are the same as another program's; identical iteration counts; correct rounding.
