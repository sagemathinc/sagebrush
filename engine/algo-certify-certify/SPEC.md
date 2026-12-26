# nu.lp-certify: exact rational certificates for linear programming answers

A float LP solver returns a claim. This pack takes the claim as untrusted data and decides it in exact
arithmetic, or computes a rigorous bound from it.

## 0. What our code already has

- `lib/_sage_milp.py` and `lib/_matlab_optim.py`: Python simplex solvers (the first over the rationals, Bland's
  rule). They solve; they don't take a basis, a dual vector, a Farkas vector or a ray and certify it, and they give
  no certificate. No Rust in `engine/` has a simplex method, an LP basis or a Farkas test (grep, Dec 24 2026).
- `engine/arith/src/zmat.rs::solve`: a dense Dixon solver over Z. This pack does not use it: it is dense, it reports
  a singular matrix without a witness, and it stops only by unwinding. It is the timing reference of the linear
  solver here (RESULTS.md).

Nothing of the entry is covered fully, so the pack is written in full.

Dependencies: the frozen crates `bigint` and `interrupt`, and `num-integer` and `num-traits` for the traits of the
integer type. The last two are not on the README's list; `bigint` depends on both itself, so they add nothing to the build.

## 1. The problem and the notation

    minimise c'x   subject to   rl <= A x <= ru,   xl <= x <= xu                                   (LP)

A is m by n, all finite data rational. A lower bound may be -infinity and an upper bound +infinity. Floats are taken
as the dyadic rationals they are (`q_from_f64`), so "0.1" given as a float is not 1/10. `r = Ax` are the row
activities; a *variable* below is a column x_j or a row r_i, with its own bounds l, u.

For any y in Q^m put z = c - A'y. For every x: c'x = y'(Ax) + z'x. (I)

For a number t and bounds l, u let phi(t; l, u) = t l if t > 0, t u if t < 0, 0 if t = 0; it is -infinity if the bound
it needs is infinite. If l <= v <= u then t v >= phi(t; l, u). (B)

D(y) = sum_i phi(y_i; rl_i, ru_i) + sum_j phi(z_j; xl_j, xu_j). In the entry's words this is
sum(y+ rl - y- ru) + sum(z+ l - z- u).

**Weak duality.** (I) and (B) give c'x >= D(y) for every feasible x and every y.

## 2. Functions

All take `&Lp` and a `&Ctl` (limits and a cancel callback) and return `Result<_, Error>`.

### (a) `check_basis(lp, basis)`
Input: a status for each column and each row: `Basic`, `AtLower`, `AtUpper`, `Zero` (nonbasic at the value 0), with
exactly m `Basic` in total. A nonbasic variable has the value its status names. Let S be the basic columns and N the
nonbasic rows; |S| = |N| = k follows from the count. The basic solution is given by the k by k *kernel* K = A[N,S]:

    K x_S = r_N - A[N, not S] x_{not S},    r = A x,    K' y_N = c_S,   y = 0 on the basic rows.

This is the system B x_B = b - N x_N, B'y = c_B of the entry after the unit columns of the basic rows are eliminated.
Verdicts:
- `Singular{null}`: a vector v != 0 on the columns, zero outside S, with (Av)_i = 0 for every i in N. It exists
  exactly when the basis matrix is singular, and it is checked by multiplication before it is returned.
- `NotPrimalFeasible{primal, dual}`: the first variable (columns, then rows) outside its bounds, the side, and the
  exact amount; `dual` also names a wrong-signed multiplier if there is one.
- `NotDualFeasible(d)`: the first variable whose multiplier has a sign that its value doesn't allow. The multiplier of
  column j is z_j, that of row i is y_i. The rule: positive needs value = l, negative needs value = u. So a fixed
  variable (l = u) allows both signs.
- `ProvedOptimal{objective, x, y}`. x and y are `Vector`s: numerators over one common denominator; `to_vec` reduces
  them (it takes no callback and can't be cancelled; `get` gives one component).

`basic_solution` returns (x, y) or the singular witness without a verdict.

### (b) `check_pair(lp, x, y)`
`ProvedOptimal{objective}`; or the first failure: `NotPrimalFeasible` (named, with amount); `InfiniteSide{var,
multiplier}` (D(y) = -infinity); `Gap{primal, dual}`, the exact c'x > D(y). In the last case x is still proved
feasible and the optimum is proved to be in [dual, primal].

*Which one is named.* `NotPrimalFeasible`, `NotDualFeasible` and `NotRecession` name the first variable in the order columns, then rows, and of a
variable with crossed bounds the lower side first. `InfiniteSide`, here and in `check_farkas` and `exact_bound`, names the first multiplier
in the order rows, then columns: the terms of D(y) are summed in that order, and the first infinite one ends the sum.

### (c) `check_farkas(lp, y)`
z = -A'y. `ProvedInfeasible{value}` if F(y) = sum phi(y_i; rl_i, ru_i) + sum phi(z_j; xl_j, xu_j) > 0; else
`InfiniteSide{..}` or `NotPositive{value}` (the value 0 is refused).

### (d) `check_ray(lp, x, d)`
`ProvedUnbounded{slope}` if x is feasible, c'd < 0, and every component of d and of Ad is >= 0 where the lower bound
is finite and <= 0 where the upper bound is finite. Else `NotPrimalFeasible`, `NotRecession{var, value}` or
`NotDescending{slope}`.

### (e) `safe_bound(lp, float_lp, y)` and `exact_bound(lp, y)`
`exact_bound` returns D(y) exactly, or names the variable that makes it -infinity. `safe_bound` takes y as floats and
returns a float `lower` with lower <= c'x for all feasible x. `FloatLp` holds float enclosures of the data and is made
once per LP. It belongs to that `Lp` and its clones: with any other `Lp`, also one with equal data made by a second
`Lp::new`, the answer is the error `Shape("float data of another LP")`. The y used is first projected: y_i is set to 0 where its sign needs an infinite bound (`projected` counts
these). This is allowed because weak duality holds for every y. Where the enclosure of z_j leaves it open
whether an infinite bound of x_j is needed, z_j is computed exactly. If it is really needed, the result is -infinity
and `missing` names the column. Nothing is guessed: no bound is invented for such a column. `lower` can also be
-infinity with `missing: None`, although D(y) is finite: when a term or the sum leaves the float range.

### (f) `repair(lp, basis, opts)`
Exact bounded primal simplex method from the given basis. The answer is `Optimal{basis, objective, x, y}`,
`Infeasible{y}`, `Unbounded{x, ray}`, `CrossedBounds{var}` or `PivotLimit{basis}`, with the number of pivots.
`Optimal` is returned only after `check_basis` proved it, `Infeasible` only after `check_farkas`, `Unbounded` only
after `check_ray`. Steps:
1. Statuses naming an infinite bound are moved to the finite one, or to `Zero` when there is none; `Zero` on a variable
   with a finite bound becomes that bound (the lower one, if both are).
2. A singular start is made regular: with r = rank K, k - r columns are made nonbasic and the k - r rows without a
   pivot are made basic.
3. If the basic solution isn't feasible, the sum of infeasibilities is minimised (phase 1); then c'x (phase 2).
4. Entering variable: the largest |multiplier|, ties by the smallest index (columns, then rows); after `bland_after` consecutive degenerate steps (default 20) the
   smallest index, until a step of positive length is made. Leaving variable: the smallest ratio, ties by the
   smallest index; a bound flip wins a tie.

### Input form
`Lp::new` takes A as (row, column, value) entries. Zero values are dropped. `q_from_f64`, `Lp::from_f64` make exact
rationals of floats. `q_to_interval` gives floats lo <= q <= hi, and (-infinity, +infinity) for a raw rational with
denominator zero.

## 3. Errors

`NotANumber` (NaN, or an infinite value where a finite one is needed, or a lower bound +infinity, or an upper bound
-infinity), `BadRational` (zero denominator), `Shape` (wrong length, or a `FloatLp` of another LP), `Index`, `Duplicate` (two entries for one
place), `BadStatus` (number of basic entries not m, or a status that names an infinite bound), `TooLarge` (a limit of
`Limits`), `Cancelled`, `Internal` (a self-check failed; no theorem is returned. By the proofs below this is a fault of the program,
not of the data. One such fault was found in review and repaired, see RESULTS.md).
Crossed bounds (l > u) are legal data of an infeasible LP: no basis or point passes, `repair` returns
`CrossedBounds`, and `safe_bound` still returns a number (any number is a lower bound over the empty set).

*Comparing two rationals.* The library compares by cross products. The `==`, `<` and hash of the type `Q` itself (`num_rational::Ratio`) recurse
once for each term that the two continued fractions have in common, so they can overflow the stack on two unequal fractions of thousands of bits that are
very close; the derived `==` of the verdict types uses them. A caller who compares such long answers should compare numerators and
denominators.

## 4. The linear solver

K is scaled to an integer matrix M by positive rational row factors and integer column divisors. M is factored modulo
a prime p < 2^62 by sparse elimination with Markowitz's choice of pivots, going over to a dense block when the rest
fills up. M w = b (and M'w = c) is solved by Dixon's p-adic lifting with a common denominator in the rational
reconstruction. Reconstruction is tried at growing precision, and a candidate is accepted only if M N = d b holds exactly.

*Bound.* With H the product of the column norms (for M' of the row norms) and |b| the 2-norm, Hadamard's inequality and
Cramer's rule give d <= H and |N_i| <= |b| H, where N/d is the solution over its least common denominator (all norms of
nonzero integer vectors are >= 1). When p^s > 2 H |b| H, with H and |b| rounded up to powers of 2, the full reconstruction at step s succeeds; this fixes the
number of steps in advance. Earlier attempts split p^s between numerator and denominator by the size of b.

*Short numerators.* To save time each attempt first looks for the numerators modulo a smaller power of p. This can be
wrong, and has no proof: a wrong candidate is refused by the test M N = d b, or makes the attempt fail. Before the last step the lifting
may then simply go on. In the last step the full reconstruction, the one of the bound above, is always made after a short
one that did not give the solution.

*Singular K.* If M has rank r < k modulo p, the r by r pivot block is regular modulo p. A dependent column is
expressed by the pivot columns on the pivot rows by an exact solve. If the resulting v satisfies Mv = 0 on all rows, K
is singular and v is the witness. If not, rank M > r, p was unlucky and the next prime is taken. An unlucky p divides
a nonzero minor of order r+1 of M, so there are finitely many.

## 5. What is proved

**Theorem 1 (a, b).** If the verdict is `ProvedOptimal`, x is an optimal solution and `objective` is the optimum.
Proof. x is feasible. In (b), c'x = D(y), and weak duality ends the proof. In (a), the sign rule says that each
nonzero multiplier t has its variable at the bound phi uses, so all terms of D(y) are finite and t v = phi(t; l, u).
Summing with (I) gives c'x = D(y).

**Theorem 2 (c).** `ProvedInfeasible` implies that (LP) has no feasible point. Proof. For feasible x,
0 = y'(Ax) - (A'y)'x >= F(y) > 0 by (B).

**Theorem 3 (d).** `ProvedUnbounded` implies that c'x has no lower bound on the feasible set. Proof. x + t d is
feasible for all t >= 0, with objective c'x + t c'd.

**Theorem 4 (e).** If the `FloatLp` was made from this LP (else there is an error and no bound), `lower` <= c'x for all feasible x. Proof. With the projected y, D(y) <= c'x. Each float operation
is IEEE double, rounded to nearest; for a lower end the result is moved one float down, for an upper end one float up,
so that each interval contains the real value (a product with 0 and a sum with 0 are exact and are not moved). phi is evaluated as the lower end of t times the bound it uses; when the
enclosure of z_j holds both signs, as the minimum over both cases.

**Theorem 5 (f).** Without a pivot limit, `repair` ends. Proof. Let w be the cost in use: c in phase 2; in phase 1
+1 on a variable above its upper bound, -1 below its lower bound, 0 else.
(i) A step of positive length lowers the function in use strictly: c'x, or the sum of infeasibilities, because no
variable passes its next breakpoint. The point is determined by basis and statuses, of which there are finitely many, so
there are finitely many steps of positive length. Phase 2 stays feasible.
(ii) So an infinite run would end in degenerate steps only, and after `bland_after` of them in Bland's rule only. In
these x doesn't change, so w, a function of x, is fixed. Some set F of variables enters and leaves infinitely often. A
member of F is never fixed (l = u), as such variables don't enter, and is never without a bound at its value, as
a variable strictly between or strictly outside its bounds allows a positive step and so never leaves in
a degenerate one. So each member of F sits at exactly one bound; measure it by s = v - l >= 0 or s = u - v >= 0. Let q be
the largest index in F. Take a basis D1 where q enters and the row of multipliers g of w there: g_q < 0 and g_j >= 0 for j in F, j != q,
nonbasic at D1 (else a smaller index had been chosen); g is 0 on basic variables. Take a basis D2 where q leaves, t
entering, and let e be the direction of that step in the coordinates s: e_t = 1, e_q < 0, w'e < 0. g - w is in the row
space of the equations, so g'e = w'e < 0, while g_q e_q > 0. So g_j e_j < 0 for some j != q. Then j is
nonbasic at D1, and e_j != 0 means that j = t or j is basic at D2; so j is in F, or its status and nonbasis never
change at the end of the run and e_j = 0. So g_j >= 0, hence g_j > 0 and e_j < 0. So j != t, and j is basic at D2, at
its bound, moving out: a candidate with ratio 0 and an index below q. Bland's rule would not have taken q.
Contradiction. (This is Bland's proof as in the notes named in PROVENANCE.md, with bounds.)

**Theorem 6 (f).** At the end of phase 1 with a positive sum of infeasibilities, the multipliers y pass
`check_farkas`. Proof. Let g be the multipliers of w, so mu = g - w is (y, -A'y) on (rows, columns) and mu'v = 0 at the
current point v. A nonbasic variable is feasible, w = 0, and g v = phi(g; l, u) by the sign rule. A basic variable has g = 0; if
feasible mu = 0; if above u, mu = -1 and phi = -u > -v; if below l, mu = 1 and phi = l > v. Summing, F(y) > mu'v = 0.

## 6. What is not claimed

- A basis that fails (a) doesn't show that the LP has no optimum, nor that its point isn't optimal: at a degenerate
  vertex the point may be optimal although this basis is not dual feasible.
- No uniqueness of x or y. No statement on the LP the user had in mind before rounding to floats.
- `safe_bound` may be far below the optimum, and is -infinity for bad y with infinite bounds. No statement on how close
  it is.
- `repair` can need exponentially many pivots, and every pivot refactors the kernel. It is made for a few pivots.
- No interval data (Jansson's uncertain LPs) and no search for a better y as in his iteration.

## 7. Cost

nnz = entries of A, k = kernel order, b = bits of the solution, W = the word products of the exact numbers in use.
- (a) one sparse LU modulo p, then O(b/62) steps of O(nnz(L+U) + nnz(K)) word operations for each of two solves; the
  reconstruction is quadratic in b for the few components that enlarge the denominator, one multiplication and
  division for the others; then O(nnz) products of b-bit numbers. A dense kernel costs O(k^3) for the LU.
- (b), (c), (d): O(nnz) products and sums of rationals. (e): O(nnz) float operations, plus exact arithmetic on the columns
  left open.
- No limit on k, on the bits or on the steps of `repair` by default. A dense kernel was run up to order 600 only.
- The lifting keeps its residual in 128-bit words while (bits of the largest entry of the scaled kernel) + 62 + (bits of the longest row's length) <= 125,
  and in big integers otherwise. Dense kernels of order 300 with longer entries were 5 to 9 times slower for that reason.

*Memory.* There is no limit by default; the wasm kernel (engine/algos-certify/src/certify.rs) sets one from the memory the call was admitted with. `Limits::max_bits` bounds each structure that is computed: the scaled kernel, the factorisation, the p-adic digits, each
vector of exact numbers, the partial sums of a long sum. It is not a bound for the process: several structures exist
at a time, the working space of one product, gcd or reconstruction comes on top, and the caller's LP and vectors (which are copied) are not counted. `check_basis`,
`check_pair`, `check_farkas`, `check_ray` and `exact_bound` hold one row activity or one column multiplier at a time, so their memory does
not grow as rows times bits of the solution. `repair` keeps all row activities as reduced fractions and answers
`TooLarge` when they are over the limit; so it can refuse an LP whose basis `check_basis` proves.
A common denominator of a vector of length n (a kernel row, a right-hand side, a solution) is refused when it has more than max_bits/(n+1) bits, before the vector is
built. This is an estimate: it counts zeros and short components like long ones, so `TooLarge` can come although the vector itself would be within the
limit (n = 300,000 columns, all but one at 0, and one with a denominator of 32,000 bits). A larger `max_bits` avoids it.

A cancel callback is asked in the loops over rows, columns, entries and components. Between two questions a loop with exact numbers does work counted by the product of
their lengths in words: about 2^14 word products and the operations on one component, row entry or term more. The reconstruction counts the assembly of a component from its
digits, and Euclid's steps, by length only. The engine's own Stop flag is honoured too; both give `Cancelled`. One lifting step, and one product, division or gcd of big integers, is not
interrupted by the callback; nor are passes over the data that only copy, count or sort. This is a description, not a bound in seconds. The time of one such operation has no bound but the
length of its numbers: reducing one fraction of 400,000 bits took about 0.6 s. The longest times without a question that were measured are in RESULTS.md. `Vector::to_vec` and `Vector::get`
take no callback.
