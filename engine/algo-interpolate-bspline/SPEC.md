# sp.bspline: B-spline basis kernel

A Rust crate (`src/lib.rs`, std only, no `unsafe`). `RESULTS.md`, `tools/` and a pure-Python twin named below belong to the pack as it was developed and are not in this folder.

## Definitions
Degree k (order k+1), knots t_0 <= ... <= t_{N-1}, n = N-k-1 basis functions. With 0/0 read as 0,

    B_{i,0}(x) = 1 on [t_i, t_{i+1}), else 0
    B_{i,k}(x) = (x-t_i)/(t_{i+k}-t_i) B_{i,k-1}(x) + (t_{i+k+1}-x)/(t_{i+k+1}-t_{i+1}) B_{i+1,k-1}(x)

(de Boor, "B(asic)-Spline Basics", (2.1), (2.4), with his order written as degree+1). The base interval is [t_k, t_n].

**Interval of x.** The non-degenerate interval ell, k <= ell < n, t_ell < t_{ell+1}, with t_ell <= x < t_{ell+1}. At x = t_n it is the
last ell with t_ell < t_n: the limit from the left, de Boor's (6.3). To extrapolate, the polynomial pieces of the first and the last
non-degenerate interval are continued. The functions that can be non-zero at x are ell-k, ..., ell; their first index ell-k is the `offset`.
Values and derivatives at an interior knot are limits from the right.

## Interface
- `Knots::new(t, k)` validates. `find(x, extrapolate)` gives ell.
- `basis(x, m, extrapolate)`: offset and the k+1 values of D^m B. `basis_all(x, m, extrapolate)`: all orders 0..=m.
- `design(xs, m, outside, cancel)`: offsets and an (npoints, k+1) row-major array. `outside` is `Error`, `Extrapolate`, `Nan` (a row of NaN)
  or `Zero` (a row of zeros).
- `collocation(xs, left, right, cancel)`: the n by n matrix with rows D^{left[r]} B(xs[0]), then B(xs[i]), then D^{right[r]} B(xs[last]),
  in LAPACK general band storage with kl = ku = k and kl extra rows for the fill: A(i,j) is `ab[(kl+ku+i-j) + j*(2kl+ku+1)]`.
- `Design::normal(w, cancel)`: the matrix sum_i w_i^2 D^mB_r(x_i) D^mB_s(x_i), and `gram(m, cancel)`: the integral over [t_k, t_n] of
  D^m B_i D^m B_j. Both in LAPACK symmetric band storage, lower: A(i,j), i >= j, is `ab[(i-j) + j*(k+1)]`.
- `Band::new`, `Band::factor`, `BandLu::solve`: LU with scaled rows (below) and partial pivoting (first largest entry of the column), and solve, r right-hand sides,
  column-major. `SymBand::new`, `SymBand::cholesky`, `BandChol::solve`: A = L L^T and solve.

## Method
- Values and derivatives: k-m steps of the recurrence on the k+1 functions of one interval, then m difference steps (derivative of a spline:
  "B(asic)-Spline Basics", section 10), in the operation order of SciPy's `_deBoor_D`, from which `fill` is adapted.
- When a knot difference d used by a value step is not in [2^-900, 2^900], or hh/d is not finite, the step computes hh*((t_b-x)/d) instead of (hh/d)*(t_b-x), with all
  three numbers halved if d > 2^900. A derivative step halves the two knots if their difference is infinite.
- Gram matrix: Gauss-Legendre with k-m+1 points on each non-degenerate interval. That rule is exact for degree 2(k-m)+1 and the integrand
  has degree 2(k-m), so the only errors are rounding errors. The points never appear as x: x-t_a is formed as (t_ell-t_a) + h*s and t_b-x as
  (t_b-t_{ell+1}) + h*(1-s), with s and 1-s both from the table, so nothing cancels when h is small beside the knots.
- Scaled rows: before the elimination `factor` multiplies each row by the power of 2 that brings its largest entry into [1, 2), and `solve` multiplies the right-hand side by the same powers.
  The power is kept in 2^-1022..2^1023, so a largest entry of 2^1023 or more goes to [2, 4) and a subnormal one stays below 2. Why: a row of m-th derivatives has entries of size h^-m for knots a distance h
  apart, next to rows of size 1. For days in milliseconds, m = 4, that is 1e-32. Partial pivoting on the unscaled matrix takes such a row last and lets the errors of the others grow in it, although the problem is well conditioned.
- The table (1 to 21 points) is `src/gauss_table.rs`, written by `tools/make_gauss.py` at 60 digits from the eigenvalues
  and eigenvectors of the Jacobi matrix of the Legendre polynomials (DLMF 3.5(vi)).

## Errors (values, never panics), tested in this order
`Knots::new`: `KnotCount` (fewer than 2k+2), then for the first bad index
`KnotNotFinite(i)` or `KnotDecreasing(i)` (t_i < t_{i-1}), `KnotSpan` (t_k = t_n).

Points: `PointNaN(i)`, `PointOutside(i)`. In `design` with a policy other than `Error`, a NaN point gives a row of NaN and offset 0, and under
`Nan` and `Zero` so does an outside point (with zeros for `Zero`). An infinite point is outside; when extrapolated it gives
the constant D^k for m = k (1 if k = 0) and `Overflow(i)` for m < k. `Overflow(i)`: the row, or a number on the way to it, is not a finite double. m > k gives zeros.

`collocation`: `TooLarge` (below) comes first here, then `Length` unless len(xs) + len(left) + len(right) = n and xs is not empty, `Order(i)` for an order above k or repeated in its list (i counts through
left, then right), then point by point `PointNaN(i)`, `PointOutside(i)`, `Unsorted(i)` (xs must increase strictly), then row by row `Overflow(i)`, i the index of the row's site (0 for `left`, len(xs)-1 for `right`), and `SchoenbergWhitney(row)`, row the index in the matrix, when the matrix is singular by
its zero pattern (below).

`gram`: `Degree` if k-m > 20, `Overflow(0)` if t_{N-1}-t_0 is not a finite double. `normal`, solvers: `Length`, `NotFinite(i)` for a weight, matrix or right-hand side entry, `Overflow(i)` (also when the rows given to `normal` hold NaN; a weight below about 1e-162 has the square 0 and its point then counts for nothing, without an error), `Singular(column)` for a zero pivot,
`NotPositiveDefinite(column)`. A solve is `Overflow` when its result, or a number on the way to it, is not finite. The first such number is the scaled right-hand side, so a finite result close to the largest double can be refused: 1.9 * 2^-1000 x = 1.88 * 1.9 * 2^23, x = 1.69e308. All: `TooLarge` when an array would be larger than an address space holds (2^63 bytes, 2^31 on wasm32) or its allocation fails, and
`Cancelled` when the callback returns true.

**Cancelling.** Every routine with a `cancel` argument asks the callback at entry, after its arguments' lengths are checked, and then at least once in 2^17 units of work. Units: `design` 1 and `normal` nothing per point, and both (k+1)^2 per row, counted within the row; `collocation` 1 per site while the intervals are found, then (k+1)^2 per row; `gram` 2(k+1)^2 per quadrature node and 1 per empty interval; the
solvers 1 per matrix entry read or changed, and 1 per column. Not counted, so without a question, are plain passes over a whole array: allocating, copying, clearing,
testing that entries are finite (a question every 2^22 of them, in results and right-hand sides), turning the row maxima into powers of 2 (`factor`), and multiplying the right-hand sides by them (`solve`). For arrays of 2^26 entries the longest time between two questions was 0.33 s. `Knots::new`, `find`, `basis`, `basis_all`, `Band::new` and `SymBand::new` take no callback.

## What is proved
1. *Interval.* With lo = last index with t = t_k and hi = last index with t < t_n, ell = clamp(#{t_j <= x}-1, lo, hi). As t_k < t_n, k <= lo <= hi < n and both intervals
   are non-degenerate; for t_k <= x < t_n the clamp does nothing. (For many points the Rust code tries the last interval and its successor first: an interval with
   t_ell <= x < t_{ell+1} is unique, so the answer is the same.)
2. *No division by zero.* Every difference is t_b - t_a with a <= ell < ell+1 <= b, so it is at least t_{ell+1}-t_ell > 0 (and gradual
   underflow makes the rounded difference non-zero).
3. *Accuracy of values.* For x in [t_k, t_n] no subtraction of rounded numbers occurs: each step multiplies the relative error by at most five
   factors (1+e), |e| <= u = 2^-53 (the difference, the quotient, the other difference, the product, the sum), in both forms of the step. Underflow: a
   quotient hh/d that is subnormal has an absolute error of 2^-1075, which is multiplied by at most d <= 2^900; later steps only
   form convex combinations, and there are at most 2k such terms per number. So with g(j) = ju/(1-ju), |computed - B| <= g(5k) B + 2^-160 for all knots,
   the values are >= 0 (a zero can be -0), and their exact sum is within g(5k) + (k+1) 2^-160 of 1.
4. *Accuracy of the Gram matrix, m = 0.* All terms are >= 0. Per step: at most 4 factors for a distance, 1 for d, 1 for the quotient, 1 for the product and 1 for the sum, so 8; the
   entry adds the weight, h, 3 products and one sum per node and interval. Relative error at most g(16k + 6 + (k+1)^2), without underflow. For m > 0 there are
   differences and no relative bound is claimed.
5. *Zero pattern.* The sites increase, so the intervals of the rows do not decrease. If row r has ell > r+k, rows r, r+1, ... are zero in
   columns 0..r, so these r+1 columns live in r rows; if ell < r, rows 0..r live in r columns. Either way the matrix is singular. Without derivative rows,
   the matrix is non-singular exactly when every diagonal entry B_i(x_i) is non-zero (Schoenberg-Whitney; quoted, not proved here), and that is
   decided from comparisons of knots alone. With derivative rows, a matrix that passes can still be singular: then `Singular`, or, since the pivots are rounded, an answer with a large
   condition number. The same holds for any matrix given to `Band::factor`: `Singular` means a computed pivot was exactly 0. And for `SymBand::cholesky`:
   `NotPositiveDefinite` means a computed pivot was <= 0, and a singular matrix often passes, because rounding leaves a small positive pivot. Example: the normal matrix of 8 random points for
   9 cubic functions, of rank at most 8, was factored without an error in 48 of 200 trials; the solution then means nothing. The caller must know the rank, for instance from the Schoenberg-Whitney
   condition on a subset of the points.
6. *Scaled rows.* Let B = DA be the scaled matrix. Its entries are exact, except that an entry can lose bits by becoming subnormal, by at most 2^-1075, and only in a row whose largest entry is then at least 1.
   The usual bound for elimination and the two triangular solves (quoted, not proved here; source in PROVENANCE.md) is (B + dB) x = Db with |dB| <= g(3n) |L| |U|. Here |L| <= 1, and a column of U has at most kl+ku+1 non-zero entries, all
   at most G, the largest number met in the elimination; so |dB| <= g(3n) (kl+ku+1) G. Dividing row i by D_i, where 1/D_i <= max_j |A_ij| (rows whose largest entry is not subnormal):
   |dA_ij| <= g(3n) (kl+ku+1) G max_j |A_ij|. **Every row is solved to its own size.** Without scaling the last factor would be the largest entry of the whole matrix, which says nothing about a row of size 1e-32.
   G can grow like 2^(kl) and more in contrived matrices; in every run it was small (RESULTS.md: residuals of a row below 4 u). It also follows that multiplying rows of A and of the right-hand side by powers of 2 changes no bit of x, as long as nothing overflows or is subnormal and no entry reaches 2^1023: a row with such an entry goes to [2, 4) instead of [1, 2), and another pivot can be chosen (the answer is then as good, with other last bits).

Not proved: bounds for derivatives (differences cancel), for extrapolation, for the growth G of the solvers, and for `normal`, whose rounding errors add up over the points (measured: relative error 2.5e-11 for 10^6 points at the same x). Cholesky needs no scaling: multiplying a row, the same column and that entry of the right-hand side by a power of 2 divides that entry of the solution by it and changes no other bit (no overflow or underflow).

**What a small residual does not promise.** Point 6 bounds the change of the matrix, not the error of the curve: that is up to the condition number of the scaled matrix times as large, and no routine here computes it or warns. Two cases:
- *All end conditions at one end* (`left = [1, ..., k-1]`, `right = []`) are accepted, but the spline itself then grows exponentially along the sites, about 3.7 times per site for a cubic at equally spaced ones, and from degree 4 on
  digits are lost too. For y = sin(i) at 0, 1, 2, ... the error of the curve, relative to its maximum, was 1.7e-4 at 15 sites for degree 4, and at 20 sites the regular matrix is refused as `Singular`; for degree 5 it was 3.2e-4 at 16 sites
  and 0.98 at 20, without an error. SciPy loses digits too, fewer for the even degrees tried, 4 (1.8e-8 and 1.5e-3), 6 and 8. Share the conditions between the two ends. With all of them at the last site (`right`) no digits were lost in the cases tried (degrees 3 to 8, error at most 2.8e-14), so
  reversing x is a remedy too.
- *Quintic splines through sites with very unequal gaps*, x in Unix seconds: with gaps from 1 ms to 10 days errors far larger than the curve itself occur, without an error (8.9 times its maximum with the two gaps in turn, 8 sites). SciPy is no better or worse there: in 500 random cases
  its error was the larger one in 237. With gaps from 1 hour to 1 week the errors seen were small, the largest 8.8e-11, which is not a bound (SciPy, in seconds: up to 0.1; larger than here in 492 of 500 random cases). The comparison with SciPy depends on the unit of x:
  for x in days the two are about equal on the second kind of gaps, for x in milliseconds or nanoseconds SciPy is clearly worse on both. Measured by `tools/end_conditions.py`, RESULTS.md.

## Differences from SciPy 1.18.0 and 1.18.1
On points where the knots have all differences in [2^-900, 2^900], values and derivatives have SciPy's bits (measured, RESULTS.md) except:
1. *Empty end interval.* If t_{n-1} = t_n and x = t_n, or x > t_n when extrapolating, SciPy stops in the empty interval n-1; if t_k = t_{k+1} and x < t_k when extrapolating, in the empty interval k.
   Here: the last (first) interval that is not empty, that is the limit from the left at t_n, or the continued last (first) piece.
   For k >= 1 and m = 0 SciPy's row is zero, but the row must sum to 1 (partition of unity, "Basics" (4.6)); zeros do not.
   For k = 0 SciPy's row is a 1 for the function B_{n-1,0} (or B_{0,0}) of the empty interval, which by the definition is 0 everywhere; here the 1 belongs to the function that is 1 on the
   last (first) non-empty interval. Example: k = 0, t = (0, 1, 1), x = 1: SciPy (0, 1), here (1, 0).
2. *Knot differences above 2^900 or below 2^-900.* SciPy forms hh/d, which overflows for a tiny d, is subnormal or zero for a huge d, and d itself can be infinite. Example: k = 1,
   t = (-1.5e308, -1.5e308, 1.5e308, 1.5e308), x = 0: SciPy gives (0, 0), the values are (1/2, 1/2).
3. *Results that are not finite* are errors here, inf or NaN there.
4. *Finite results where SciPy overflows*, also with all knot differences in [2^-900, 2^900], when x is extrapolated: hh/d can overflow although the value does not, and then the step
   divides last. Example: k = 2, t = (0, 0, 0, d, d, d) with d = 2^-800, x = 2^-500: the values are (1-u)^2, 2u(1-u), u^2 with u = 2^300, about 2^600, -2^601, 2^600.
5. *Interpolation with derivative end conditions* when the knots are far from spacing 1. SciPy's `make_interp_spline` solves the unscaled matrix. Example: natural quintic spline (`bc_type` with third and fourth derivatives 0)
   through sin(0), ..., sin(59) at 60 days, value halfway between the first two; exact 0.5048 in every unit of x: SciPy gives 0.5048 in days, -34.9 in seconds, 83172 in milliseconds. Here 0.5048 in all, nanoseconds too.
   The curve goes through the points in every case, so the residuals show nothing. Proof: point 6 above; measured in RESULTS.md.
6. *Singular collocation matrices* that point 5 of "What is proved" recognizes are refused before any factorization.

The LU and Cholesky solvers are plain loops in the order of LAPACK's unblocked routines, but divide by the pivot instead of multiplying by its reciprocal; no bit identity with LAPACK is claimed (its bits depend on the BLAS kernel).

## Cost
interval O(log N); one row O(k^2); design O(m (k^2 + log N)); Gram O(N k^3); LU O(n k^2), of which the scaling is O(n k); Cholesky O(n k^2); solve O(n k) per right-hand side.
