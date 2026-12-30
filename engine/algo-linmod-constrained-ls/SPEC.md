# sm.constrained-ls: least squares with equality, inequality and bound constraints

## What exists already
`lsqnonneg` in `lib/_matlab_funfun.py`: bounds x >= 0, no other constraints, no certificate; it now asks this pack for all but small problems.
`engine/nd` has matrix products, LU and Cholesky but no QR: this pack brings its own QR and uses `engine/nd` for products. The upper tail of
the F distribution is `f_sf` of `engine/algo-special-tails`.

## Problem
Given A (n x p, n >= 0, of any rank; but see "Rank by rounding" below), b, weights w > 0 (default 1), minimise

    (1/2) sum_i w_i (A x - b)_i^2   subject to   E x = f,  G x >= h,  l <= x <= u.

Every block but p may be absent. An entry of h or l may be -infinity and of u +infinity: no constraint. The entries of a row of G
with h = -infinity are then not used for anything (they must be finite). A'A is never
formed. Write W = diag(w), |.| for the 2-norm.

### Input that is refused (values of `Error`)
| Error | when |
|---|---|
| `Shape` | p = 0, or the length of a block doesn't fit |
| `TooLarge` | a p x p matrix would not fit the address space. There is no other limit on size |
| `NotFinite` | a NaN; an infinity other than those named above |
| `Weight` | a weight <= 0 (-infinity is `NotFinite`, which is looked for first) |
| `Range` | the scaled problem, the answer or a number of the statistics leaves the range of doubles, or a number of the statistics would lose digits by underflow, or a multiplier or an x_j would lose some that matter (next paragraph), or scaling would round a number among the subnormal ones or make it 0: a side (f, h, l, u) divided by |W^(1/2) b| and its unit, or an entry of A, E, G divided by the size of its column of W^(1/2) A or its row, that falls below 2.2e-308 and loses digits there; or x is so small beside b that its products with the data underflow. (The objective alone may read 0 or infinite) |
| `Cancelled` | the caller's cancel function said so |
| `Internal` | an internal invariant is broken: a bug of this pack |

All sizes are checked before anything of that size is allocated.

*Underflow in the answer.* An x_j below about 2e-308 beside entries of ordinary size has lost digits. That is `Range` where the loss is above 1e-13 of
|y| (or of |W^(1/2) b|, if that is smaller and not 0; the units are those of the next section), or where a ratio of the point returned is above 1e-10 by it. Example: A = (0 1), b = 1, E = (1.7e308 0), f = 1e-14: x_1 = 5.88e-323
has one digit, and the row is missed by 0.8 % of its side. Otherwise the answer is given, the ratios stated are those of the x returned, and x_j has the digits a subnormal number has: with
1e300 and 1e-20 in the example, x_1 = 1e-320, right to 1.1e-5 of itself.

## Output
- `status`: `Optimal`, `Infeasible`, `NotConverged(Cap)` or `NotConverged(Tolerance)`.
- `x`; `multipliers` m (of E, free sign), v (of G), lower, upper (all three >= 0) with
  **A'W(Ax - b) = E'm + G'v + lower - upper**. Multipliers of absent constraints are 0.
- `active`: rows of G and bounds that hold with equality: |slack| at most 1e-10 (|h| + own), the size a violation
  is measured by below; a bound is a row like any other. x itself keeps every bound: l_j <= x_j <= u_j holds for the doubles returned, without any tolerance.
- `objective`, at the x returned and from the data as given (0 or infinite if out of range); `residuals` b - Ax, `iterations` (changes of the active set in all
  phases).
- `ratios`: the four numbers below. `unique`. `dependent_equalities`. `certificate` when infeasible. `stats` when asked.

### Units
c_j is the norm of column j of W^(1/2) A. If that column is zero, c_j is the largest over the rows of E and G (those with h = -infinity left out) of
|entry j| / (norm of the row's entries in nonzero columns k, each over c_k); if no such row has other entries, the
largest |entry j|; if there is none, 1. Put y_j = c_j x_j. A constraint row g'x >= h is measured as a row in y scaled to
unit norm: rho = |(g_j / c_j)_j|, side h / rho, multiplier v rho. A bound is a row like any other.

### The four ratios
Let beta = max(|W^(1/2) b|, |W^(1/2)(Ax - b)|, 1e-4 |y|). For a row g'x >= h (or = f; a bound is the row with one entry)
let own = 1e-4 sum_j |g_j x_j| + min(1e-8 rho |y|, 100 (|h| + sum_j |g_j x_j| + |g| |x|)): the size of the row's own terms, plus a
trace of the whole solution. |g| and |x| are plain norms, in the caller's units.

1. stationarity: max_j |A'W(Ax-b) - E'm - G'v - lower + upper|_j / (c_j beta + 1e-5 t_j), t_j the sum of the sizes of
   the multipliers' terms in component j: sum |m_i E_ij| + sum v_i |G_ij| + lower_j + upper_j;
2. violation: max over the rows of violation / (|h| + own);
3. negativity: max of -v rho / beta (always 0 here: negative rounding is cut to 0 before the ratios are taken);
4. complementarity: max of |v slack| / (beta (|y| + |h| / rho) + |v| own).

0/0 counts as 0. **`Optimal` is returned only if all four are at most 1e-10 and the excess (next section) is small**. The
ratios are computed from the data and from x and the multipliers as they are returned, with every sum in doubled precision; the weights enter exactly, their
rounded square roots only in lengths. So a row may be broken by 1e-10 of its side, plus 1e-14 of its own terms
(about 45 rounding units), plus the smaller of 1e-18 rho |y| and 1e-8 (|h| + its terms + |g| |x|). This last part matters where |y| is
enormous beside the row's terms: with columns of A that differ in size by 1e12 a reviewer saw a row broken by 8e-8 of max(1, its terms). Its
second half is there because the first alone would let x1 = 1 pass for x1 = -1 beside a column of A of size 1e20. It is
the one part of the ratios that depends on the units of the variables, and it can only make them larger. The size of *other* coefficients counts only in that trace: with a
level of 1e9 in b and a slope of size 1e-3, a sign condition on the slope holds.

*Differences from the entry.* The entry has beta = |W^(1/2) b| and no other terms.
- Violation is stricter here than in the entry, as |h| + own <= rho (|x| + |h| / rho) in unit rows.
- Beta: the two agree whenever |W^(1/2)(Ax-b)| <= |W^(1/2) b| and |y| <= 1e4 |W^(1/2) b|. Otherwise the entry's rule can
  ask for less than the rounding of A x itself: for b = 0 it asks for a stationarity residual of exactly 0.
- The terms 1e-5 t_j and |v| own allow no more than the rounding of the answer to doubles may need. Rounding the
  multipliers changes component j by up to 2^-53 t_j = 1.1e-16 t_j; we allow 1e-15 t_j. Rounding x changes a slack by
  up to 2^-53 sum |g_j x_j|, so a product |v slack| by |v| times that; we allow 1e-14. Example: A = (0.0003 3000), b =
  0, -x1 + x2 = 4, x >= 0. The multipliers are 3.6e7 where beta c_1 is 3.6.

### The excess: what the ratios don't say
When A is badly conditioned |y| can be 1e10 times |b|, and then four ratios below 1e-10 bound neither x nor the objective
usefully: a bound can be held although its multiplier is negative, by an amount far below every tolerance, and the
objective be a thousand times the minimum. So `Optimal` asks for one thing more. With r = W^(1/2)(Ax - b), let e be the
bound below of (2 (objective(x) - minimum))^(1/2). It must satisfy

    e <= 1e-3 |r| + min(R, 1e-5 (|W^(1/2) b| + H)),
    R  = 8 u |W^(1/2) (|A| |x| + |b|)| + (16 u sum |multiplier| (sum |g_j x_j| + |h|))^(1/2),   u = 2^-52,

the last sum over the rows of E and G, H the largest |h| / rho of the equalities and of the inequalities and bounds met with
equality. R is what rounding x to doubles can cost. So for sides 0 (H = 0), whatever the condition or rank of A, up to the rounding errors named below,

    objective(x) - minimum <= about 2e-6 objective(x) + 1e-10 sum w_i b_i^2,

and the fitted values are within e of the best ones. A fit much closer than 1e-5 |W^(1/2) b| can so have an objective many
times the minimum, both tiny beside b: a fit that is exact in theory leaves a residual of the size R. With weights, "tiny beside b" is
meant with the weights: beside a row of weight 1e300 a row of weight 1 can be missed by any amount.

*The bound.* Take any vector t and multipliers m, v, lower, upper (the last three >= 0) with

    A'W(Ax - b) = A'W^(1/2) t + E'm + G'v + lower - upper      exactly.                                     (*)

Then objective(x) - minimum <= e^2 / 2 with e = (|t|^2 + 2 sum |multiplier x slack at x|)^(1/2).

(Proof: let z be feasible, d = z - x. Then objective(z) - objective(x) = (A'W(Ax - b))'d + |W^(1/2) A d|^2 / 2. By (*) the first
term is t'W^(1/2) A d + m'E d + v'G d + ..., and t'W^(1/2) A d + |W^(1/2) A d|^2 / 2 >= -|t|^2 / 2. For an equality E_i d = f_i -
E_i x; for an inequality G_i d >= h_i - G_i x, and v_i >= 0. So the rest is at least -sum |multiplier x slack|.)

The multipliers are nonzero only on the equalities and on a working set S of the inequalities and bounds. t is the shortest
vector for S: with N the rows of S and E, |t| is the largest (A'W(Ax - b))'d / |W^(1/2) A d| over the d with N d = 0. S starts as the
working set of the method; a constraint whose multiplier comes out <= 0 (or not clearly above its rounding) leaves S, and t is
computed again. The multipliers so found are returned.

*Why (*) can be exact although t and the multipliers are rounded.* What is left of (*) is itself a combination of the rows of A and N,
as every term in it is one. If the rank of these rows, in exact arithmetic, is the one the factors work with, small changes of t and
the multipliers make it 0. So the danger is a direction d with N d = 0 that A shortens to almost nothing but not to 0: then a tiny
slope along d, over an enormous distance, can be worth the whole objective. Such directions are looked for as follows. Pivots of
A on {N d = 0} above 1e-12 of its size are trusted. If they are fewer than the dimensions allow, the rank of A and N together is
computed without rounding, modulo the prime 2^61 - 1. If it is the number of trusted pivots, there are no hidden directions. Else they
are computed from A in doubled precision and enter t. If even those (|A d| >= 1e-24 |d|, images independent to 1e-10) are too few
for the exact rank, the answer is not `Optimal`.

What isn't proved: |t| and the multipliers carry relative rounding errors (the pivots trusted allow a loss of up to 12 digits in
the direction where it is worst); and the rank modulo a prime is at most the true one, smaller only if the prime divides all
minors of that size: with data made for it, or by an accident of probability about 1e-18. In one problem with entries from 1e-150 to 1.7e308 and an objective of 7.5e-32 a reviewer
found an excess of 1.19 times the bound: at the size of the rounding itself the bound is no guarantee.

The bound uses only the constraints in S, so it can be too large; then a right point is returned as `NotConverged(Tolerance)`.

### Rank by rounding
A matrix that is rank deficient on paper is usually of full rank as doubles, when its entries are decimals. Then the minimum for
the doubles lies at |x| of 1e15 or more, and may be lower than the one for the numbers that were meant. This pack solves for the
doubles, and it doesn't return an answer it can't stand behind, so:
- **A regression with collinear decimal columns usually gets no answer** (percentages that add to 100, a column that is the sum or mean
  of others, one quantity in two units): `NotConverged(Tolerance)`, though the point returned with it is usually the minimum on paper. Leave
  one column out. Integer columns, such as all dummies with a constant, are
  exactly dependent, and that is seen: where pivots of the factor of A lie between 1e-15 and 1e-12 of its size, the rank is computed without
  rounding (as in "The excess"). x is then one of many minimisers.
- The same holds for rows of A that are combinations of the constraints met with equality, but for the rounding of their
  decimals. E and G are treated alike in this.

For raw polynomials of degree 5 and more in the calendar year (condition from about 1e14) the answer is often not
confirmed. From degree 6 on the constraints also hold only to 1e-14 of terms of size 1e12: fitted values can be negative by
some 1e-3. Centre such columns first.

### Infeasible, and what the certificate proves
The certificate is (m, v, lower, upper), the last three >= 0. Let r = E'm + G'v + lower - upper, and gap = f'm + h'v +
l'lower - u'upper > 0. If r = 0 there is no feasible point: multiply the constraints by the multipliers and add. In
doubles r is hardly ever exactly 0. Let t_j be the sum of the sizes of the terms that make up r_j, and S the sum of
|multiplier x side|. Let x^ be the point where the method
found no way on (it isn't returned), and T(x) = sum t_j |x_j|: the terms of the rows used, weighted by the multipliers.

l_j > u_j, a row of zeros in G with h > 0 and one in E with f != 0 are always called infeasible, with r = 0, whatever the size of the
gap (unless the input is refused with `Range`; no such contradiction is lost by scaling). For any other contradiction `Infeasible` is
returned only if
- **|r_j| <= 1e-13 t_j for every j**: in each single variable the combination cancels to rounding;
- gap > 1e-9 S + 1e-13 T(x^);
- gap >= 1e6 max_j(|r_j| / t_j) (S + T(x^));
- and one of these holds:
  - *exact*: the rank of the rows used, computed without rounding (modulo 2^61 - 1), is the number of pivots above 1e-13 of the largest column in a pivoted QR
    of them (each variable measured by its t_j, each row times its multiplier), and changing each multiplier by at most gap / (2 S) of
    itself makes r vanish;
  - *far*: gap >= 1e7 max_j(|r_j| / t_j) (S + T(x^) + (|W^(1/2) b| + H) |(t_j / c_j)| + sum t_j), H the size that the sides alone ask of |y|: the
    largest |f_i| / rho, h_i / rho, l_j c_j and -u_j c_j.

**What the exact case proves**: the rows that are left over in r are combinations of the rows used, so with the rank right the changed multipliers
make r exactly 0, they have the right signs, and the gap stays positive: there is no feasible point at all. (Up to the rounding in the
computed changes, and an accident with the prime as named under "The excess".)

**What the far case proves**: every feasible x has T(x) >= gap / max(|r_j| / t_j), so |y| >= 1e7 (|W^(1/2) b| + H), and some
|x_j| >= 1e7. It is meant for contradictions in decimals, (0.1, 0.2, 0.3) x = 1 and (1, 2, 3) x = 20: for the doubles
the two rows are independent, and a feasible point exists at a size of 1e15 or so. If the size of x is far above everything in the data and 1, this case can
call a feasible problem infeasible. The sum of the t_j stands for |x_j| = 1 in the caller's units: when b = 0 and all sides are 0 but for rounding, nothing else tells what size
x should have. Such a problem gets `NotConverged(Tolerance)`, unless the contradiction is exact and seen to be: with small integers and all sides times 2^-20 it was always seen,
with sides times 2^-30 it was missed in 157 of 4540 random cases (4 variables, 2 rows of E, bounds, no A). The likely cause: multipliers of 1e-16 left by rounding on other bounds count as rows used, so the
rank is not the one the exact case asks for.

The first three tests don't change, for a given x^, when a variable or a row is multiplied by a constant. In both cases they prove:
- Every feasible x has T(x) >= 1e6 (S + T(x^)), because gap <= r'x <= max(|r_j| / t_j) T(x). In words: in
  the rows used, the terms E_ij x_j and G_ij x_j are, weighted by the multipliers, at least a million times larger
  than the sides, and than the same terms at x^.
- x^ misses at least one of the rows used by more than 0.99 (1e-9 |side| + 1e-13 (sum of the sizes of its terms)), ten times
  what an `Optimal` point may be off by (but for the trace of |y|). (gap - r'x^ is at most the sum of |multiplier| x (what the row is
  missed by), and r'x^ <= 1e-6 gap.)
- Changing each coefficient used by at most 1e-13 of itself gives a problem with r = 0, so with no feasible point at
  all. (Multiply the positive terms of r_j by 1 - e and the negative ones by 1 + e, e = r_j / t_j.) For a bound, the
  coefficient is its 1.

The last alone would say little: where a bound holds with equality at the only feasible point, a change of 1e-13 can take that point
away. The terms at x^ are there for this case: S can consist of a multiplier that is nothing but rounding.
Sides that contradict each other by no more than 1e-9 S are not called infeasible, though for the doubles they may be. And if the gap is at most
1e-13 |(t_j / c_j)| |W^(1/2) b|, as when all sides are 0 but for rounding, a point that passes as `Optimal` is looked for
first, and `Infeasible` returned only if there is none: such a contradiction is within what an `Optimal` point may be off by.

`radius` states another consequence: **every feasible x has |y| >= gap / |(r_j / c_j)|**, from
gap <= sum (r_j / c_j) y_j; rounded down, infinite only if r = 0 (at most 1.8e308 else). It is in the units c_j, not in those of x.

E = (100000 99999; 100001 100000), f = (1, 0) is regular (determinant 1) with the solution (100000, -100001). Its rows
are parallel to 5e-11, so they count as dependent, but the combination misses the test: the answer is
`NotConverged(Tolerance)`, not `Infeasible`.

### NotConverged
`Cap`: the caller's own limit on changes, `Options::max_changes`, was reached. Without one there is no limit.
`Tolerance`: neither test above is met by the best point found. Then x is that point, with its ratios, which may all be
small when it is the excess that is too large; or x is empty and the ratios infinite if there is none. Causes seen:
- columns or rows that are dependent but for the rounding of their decimals ("Rank by rounding" above);
- a badly conditioned A (unit columns): from about 1e12 on now and then, from 1e15 on mostly, the excess can't be shown to
  be small, or rounding x alone costs more than is allowed;
- a contradiction in decimals whose gap is below about 1e-7 of the data (or of 1), so that neither case of the test of a certificate holds;
- now and then a contradiction in integers whose sides are below about 1e-9, or whose columns differ in size by many powers of ten, also where constraints and bounds are
  scaled with A: with the columns of A, E and G times powers of two between 2^-40 and 2^40 and the bounds to match, 119 of 14 742 infeasible problems lost their answer,
  and no other status changed;
- a contradiction or a violation between the two tests (relative size about 1e-10 to 1e-9 of the sides, 1e-14 to 1e-13 of the terms);
- a row of G whose terms are all 0 at the solution but for the rounding of other rows: x_j >= 0 written as a row, where E makes x_j 0
  up to 1e-17 of the other entries. As a bound it holds without tolerance and has no such trouble;
- feasible points only at an enormous size, or rows of E parallel to 10 digits;
- columns of A of very different sizes while the constraints are not scaled with them. The point is then usually
  right, but the multipliers of size 1e7 beta and more amplify the rounding of x.

### Uniqueness
`Unique` when A has full column rank on the null space of E: every pivot of a QR with column pivoting of the scaled A
times an orthonormal basis of that null space exceeds 1e-10 of the largest column norm of the scaled A. Else
`PossiblyNotUnique`: other optimal points may exist, and A x is the same for all of them. (Proof: for two optimal points
the objective is strictly convex along A x; on their segment it would fall below the minimum if A x differed. With full
rank, equal A x and E x give equal x.) `PossiblyNotUnique` doesn't say that a second solution exists. And `Unique` is meant at the tolerance 1e-10: rows of E that are parallel but for the rounding of their decimals, (7.1, 6.1) x = 0 and
(63.9, 54.9) x = 0, count as one row, though as doubles they cross in one point. The x returned meets both to rounding and is the minimum on paper; it can be several units away from
that crossing point (here (-1.13, 1.32) for b = (-5, -2) and A = I, not (0, 0)). The flag is also
set when the problem is infeasible; for l > u and the rows of zeros named above it isn't computed and reads
`PossiblyNotUnique`.

### Dependent equalities
Variables with l_j = u_j are treated as constants. The rows of E on the other variables go through a QR with column
pivoting (1e-10); rows beyond the rank are listed in `dependent_equalities` and get m = 0 in an `Optimal` answer. A
row can be listed because it follows from other rows *and fixed variables*. Of equivalent rows the one listed is
decided by the pivoting, not by position.

### Statistics (`Options::stats`)
Only if no row of G has a finite side and no bound is finite; else `NoStats::Inequalities`, whose text says that the usual standard errors
aren't valid at a boundary. With T a basis of the null space of E:
- A coefficient that E alone determines has standard error 0 up to rounding (up to about 1e-10 of the largest, in unit columns).
- s^2 = SSR / (n - p + rank E), SSR = sum w_i (Ax - b)_i^2; covariance s^2 T (T'A'WAT)^-1 T'; standard errors.
- F = ((SSR - SSR_free) / d1) / (SSR_free / d2), d2 = n - rank A, d1 = rank A - (p - rank E); d1 = rank E when A has
  full column rank. P(F' > F) by the incomplete beta function; its relative error grows with d2. No test when d1 = 0, d2 = 0, or the free fit is exact up to rounding, that is its residual is at most
  1e-13 of max(|W^(1/2) b|, the norm of the sums of |terms| of A x): F would be a quotient of rounding errors. The
  difference SSR - SSR_free is computed as the squared length of the residual's projection on the column space of A.
- Weights are used as given, not normalised to sum n as Stata does with aweights: with aweights Stata's s^2 is ours
  times n / sum w; coefficients, covariance and F are the same.
- SSR and s^2 are taken at the x returned, from the data as given. Where the residual is small beside the terms of A x, the rounding of x shows in them: a reviewer
  saw SSR off by 1e-8 of itself with columns of size 1e5.
- Refusals: `NotSolved`, `NotIdentified` (A not of full rank on the null space of E), `NoDegreesOfFreedom`.

## Method
1. Scaling by powers of two only (columns of W^(1/2) A and rows of E, G to norms between 1/2 and 2), so scaling itself
   rounds nothing; where a number of A, E, G, f, h, l, u would become subnormal and lose digits, the problem is refused (in b it may: beside |b| it is nothing). The square roots of the weights do round: they go into the
   triangular factor only, and residuals and gradients are taken from the data and the weights themselves. A finite l, u or h that overflows in the scaled problem on its
   harmless side is treated as absent.
2. n > p: Householder QR of A; the triangular factor replaces A until the final test, which uses A.
3. E x = f by a pivoted QR of E': x = x0 + T y.
4. Dual active-set method of Goldfarb and Idnani in the variables w = R y - c, R the triangular factor of A T: project 0
   on {C w >= d}. If A T is rank deficient or too ill-conditioned (|R^-1|_F > 1e7 in scaled units), a ridge of 1e-6 is
   added for this step only.
5. Primal active-set method from that point and working set on the problem as given, without the ridge: each step goes
   to the minimiser on the working set (null-space method, pivoted QR, the shortest such step if there are many) or to
   the first blocking constraint (small pivots of the factor count as rank only if the exact rank says so); then the most negative multiplier leaves, after a degenerate step the first one.
6. Steps 4 and 5 allow each row an error of 2e-15 of its own terms and side. If that ends without an answer, again
   with 1e-12 of the whole solution. If that fails its tests too: phase one (project x0 on the feasible set, with T
   instead of A T), in the same two ways, giving a certificate or a start for step 5.
7. A certificate is mended before it is judged: relative changes of the multipliers, by a pivoted QR in which each
   variable is measured by its t_j. A multiplier that is alone in a variable is set to 0.
8. A point that misses a ratio or has too large an excess is corrected: the same problem in the variables z - (that point), its sides computed in
   doubled precision, at most six times (iterative refinement). There the size of a multiplier that counts as negative is
   measured by the residual, no longer by b or x: this is what lets go of a bound held wrongly.

## Cost
With q = p - rank E: QR O(n p^2); transformed constraints O(m_G p q); each change in step 4 O(p q) plus the pass over
the constraints, of which most passes see only a tenth; each step of 5 O(p^3). Usually step 5 needs two passes with
one factorisation. Steps 6 and 8 repeat the work where they are needed; a correction for n > p factors A once more, and so does the excess
where hidden directions are found. The exact rank costs O(n p + p^3) and is asked for only where trusted pivots are missing, in step 5 at each change then.
Badly conditioned problems with many bounds can need tens of changes per variable. The cancel function is asked
between blocks of work, also within the products and factorisations of long matrices: the longest gap measured was 0.17 s (3 000 000 x 4).

## What is proved
- The four conditions held exactly are sufficient for a minimum (convexity): for feasible z, the objective at z minus
  that at x is at least (A'W(Ax-b))'(z - x) = v'(Gz - h) + lower'(z - l) + upper'(u - z) >= 0.
- The statements on certificates and uniqueness; and that the excess is at most e^2 / 2 for t and multipliers that meet (*)
  exactly (above).
- In exact arithmetic step 5 has no unbounded step, as a least squares minimum always exists; and dropping a constraint
  with a negative multiplier from an independent working set gives a strict descent direction d that is feasible for it.
  (The new step minimises on a larger space, so g'd = -|Ad|^2 <= 0; g'd = v_k g_k'd with v_k < 0, so g_k'd >= 0. If Ad
  were 0, g would lie in the span of the remaining rows, against independence and v_k != 0.)
- Step 4 terminates in exact arithmetic (Goldfarb and Idnani: the distance |w| grows strictly with each added
  constraint).

## What is not proved
- No bound on the error of x is given. That of the objective holds up to the rounding errors named under "The excess".
- Termination in floating point rests on guards in steps 4 and 5: when the distance (4) or the objective (5) has stopped improving for more than
  50 or 100 + p changes, the step ends with the point it has, which is then judged like any other.
- That the corrections of step 8 converge. The answer is judged by its ratios and its excess, however it was found.
- That the anti-cycling rule of step 5 suffices in degenerate cases.
- The allowances for rounding inside `radius` are the usual a priori bounds; they were tested against 50 digits.
- Rank decisions are decisions at a tolerance, not proofs.
