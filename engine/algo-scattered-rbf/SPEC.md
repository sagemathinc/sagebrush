# nu.int-rbf: radial basis function interpolation and smoothing

## What exists already
Nothing in our engine. `scipy.interpolate.RBFInterpolator` is made of this crate (lib/_packs/scattered_rbf.py). The dense kernels used here (`gemm`, the Cholesky of small diagonal blocks, the condition estimator)
are those of the frozen crate `engine/nd`.

## Input
| | |
|---|---|
| d | d >= 1 |
| points | n points x_i in R^d, row by row, finite, coordinates at most 2^1000 in absolute value |
| values | n x k matrix, row by row (k >= 1: vector values), finite |
| kernel | one of the nine below |
| e | shape, finite, > 0 |
| l | smoothing: one number for all points, or n numbers; finite, >= 0 |
| m | degree of the polynomial part, >= -1; `None` means the smallest allowed one |
| q | only for the local form: number of neighbours, >= 1; q > n means q = n |

n < 2^32, the range of the points' numbers. What ends a larger problem is memory (8 n^2 bytes and more for the global form, 8 q^2 for the local one) or the cancel check.

With s = e r:

| kernel | phi(s) | smallest m | d |
|---|---|---|---|
| Linear | -s | 0 | any |
| ThinPlate | s^2 log s, 0 at s = 0 | 1 | any |
| Cubic | s^3 | 1 | any |
| Quintic | -s^5 | 2 | any |
| Multiquadric | -sqrt(1 + s^2) | 0 | any |
| InverseMultiquadric | 1/sqrt(1 + s^2) | -1 | any |
| InverseQuadratic | 1/(1 + s^2) | -1 | any |
| Gaussian | exp(-s^2) | -1 | any |
| WendlandC2 | (1 - s)^4 (4s + 1) for s < 1, else 0 | -1 | d <= 3 |

SciPy's default degree is max(smallest m, 0); ours is the smallest m. So for the last four kernels the defaults differ
(SciPy adds a constant, we don't). SciPy only warns about, or (for degree -1) accepts, an m that is too small; we refuse it.

## Output, global form
Coefficients a (n x k) and b (M x k), M = C(m + d, d) (0 for m = -1), of

    f(x) = sum_i a_i phi(e |x - x_i|) + sum_j b_j p_j(x)

with K_ij = phi(e |x_i - x_j|), P_ij = p_j(x_i), L = diag(l):

    (K + L) a + P b = y,    P^T a = 0.                                      (1)

p_j(x) = prod_t ((x_t - c_t)/h_t)^(alpha_t), |alpha| <= m, ordered by total degree, then the exponent of the first
coordinate falling, then the second, ... (for d = 2: 1, u, v, u^2, uv, v^2). c_t is the midpoint and h_t half the length
of the t-th side of the bounding box of the points (h_t = 1 if that is 0). c, h and the exponents are part of the output.

Also: values f(x) and gradients at any finite points (coordinates at most 2^1000), and a report:
- `condition`: the larger of the 1-norm condition estimates of the reduced matrix B as computed and of the triangle R of P
  (steps 1 and 3 of the method; 1 for an empty matrix). It can't see digits that were lost when B was formed: two points with a flat kernel give 1;
- `residual`: max |y - (K+L)a - Pb| / Y, Y = 2^floor(log2 max|y|), with K and P rounded to f64 (per value column, the largest);
- `bound`: an upper bound for the same with the exact K and P (derived below), at most 1e-6. For Linear, Cubic and Quintic it can come from a second
  measurement with the exact K, and then be smaller than `residual`, which contains K's rounding; `residual` can then be above 1e-6 in an accepted answer;
- `moment`: max |P^T a| / sum|a| (usually about u; more where a lies below f64's normal range, or is small beside its own rounding errors because the values are nearly a polynomial of
  degree <= m: 1.1e-13 seen for Quintic on five points in [0.5, 0.50001] with y = 1 + x); `steps`: the number of refinement steps.

`evaluate` gives the values from a, b, c and h alone, the same bit for bit, for a caller that keeps only these.

The local form gives no report, but refuses by the same rules.
`LocalRbf::neighbours` returns all its rows in one piece, 4 min(q, n) bytes for each evaluation point, and sets no limit of its own (`eval` and `gradient` work in blocks of at most
2^24 indices). If that much memory is refused, the error is `Memory`.

Gradient: grad f(x) = sum_i a_i e^2 psi(s_i) (x - x_i) + sum_j b_j grad p_j(x), psi(s) = phi'(s)/s:
-1/s; 2 log s + 1; 3s; -5s^3; -(1+s^2)^(-1/2); -(1+s^2)^(-3/2); -2(1+s^2)^(-2); -2 exp(-s^2); -20 (1-s)^3 for s < 1, else 0.
All kernels except Linear are differentiable at s = 0 with gradient 0 there. Linear is not: a gradient asked for
at a data point with a_i != 0 (or where s^2 underflows to 0) is the error `NotDifferentiable`.

## Output, local form
For every evaluation point x: the q data points nearest to x (Euclidean distance, ties by the smaller index), the
global form on these q points (their own c and h), and its value or gradient at x. f is then discontinuous in general,
and the gradient is that of the piece used at x. "Nearest" is decided on the squared distances as computed in f64, the
coordinate differences first multiplied by one power of two; so two distances that differ by less than rounding may be
taken in either order, and
those whose coordinate differences are all below about 2^-511 times the longest side of the bounding box count as (nearly) equal. The k-d tree gives exactly the choice of a full scan (proof below).

## Errors (values, never panics)
- `Dimension`, `Length`, `Shape` (e), `Degree` (m < -1), `Neighbours` (q = 0), `TooManyPoints`, `NoValues` (k = 0).
- `NonFinite`: NaN or infinity in the points, values, smoothing or evaluation points. `NegativeSmoothing`.
- `DegreeTooSmall`: m below the table. `KernelDimension`: WendlandC2 with d > 3.
- `TooFewPoints`: n (or q) < M. n = 0 is refused as well.
- `EqualPoints(i, j)`: x_i = x_j with l_i = l_j = 0. Equal points are allowed if at most one of each set of equal
  points has l = 0, because then (1) still has exactly one solution (Theorem 1). The local form refuses such a pair where both are among the neighbours of an evaluation point: elsewhere it does no harm.
- `RankDeficient`: P has not full column rank, *numerically*: in the QR with column pivoting, for some j > 1,
  |R_jj| <= max(m,1) sqrt(M) u (16 sqrt(n) + 4 w) |R_11|, u = 2^-53, w = the largest max_i|x_it| / h_t over the coordinates t that aren't constant.
  The first term is for the rounding inside, the second for that of the coordinates: rounding x_t moves the scaled coordinate by up to u max|x_t| / h_t, which is much for points
  far from the origin. For m = 1 points on a straight line whose coordinates were each rounded once are always refused so (Theorem 2). For planes, and for m = 2, that is not proved;
  `check/check.py` tests it. `rank` is the number of pivots above the tolerance. In the local form n, M, h and w are those of the neighbours.
  Points farther from a line than their rounding are answered. f then is what (1) says, and that can be huge beside the line: `condition` shows it in the global form,
  nothing in the local one.
- `IllConditioned { condition, bound }`: a Cholesky pivot is not positive, or `condition` exceeds 1e15 (then `bound` is `None`), or
  `bound` exceeds 1e-6 in some value column. The last rule is ours, not the entry's. When a is huge, the rounding of K and a alone
  changes the first equation by about u |K||a|. That happens where the kernel is flat on the data (K nearly constant, and B, far smaller than K,
  consists of K's rounding errors), and with nearly equal points and unrelated values. Neither `condition` nor `residual` shows it.
  SciPy returns such answers. The bound is for the worst case, typically 30 times the true residual, so some answers that are good to 1e-7 are refused too.
- `Range`: the numbers leave the safe range of f64: |x| > 2^1000; an entry of K or L above 2^900; for the kernels
  Linear, ThinPlate, Cubic, Quintic the largest s^2 below 2^-600 or the largest |K_ij| below 2^-900, with points that are not all equal; a coefficient that isn't
  finite in f64; a value or gradient that isn't finite, or in which some phi(s_i), or e psi(s_i) (x - x_i), or its sum with the a_i of the column scaled to max|y| in [1, 2), isn't; coefficients of the global form so small (below about 2^-1022) that rounding them to f64 takes `bound` above 1e-6;
  a gradient of Linear or Multiquadric where some s^2 overflows; an evaluation point of the local form with fewer than q points nearer than about 2^511 times the longest side of
  the bounding box.
- `NotDifferentiable`; `Memory` (an allocation was refused); `Cancelled` (the cancel check said stop).
- An error at an evaluation point (`Range`, `NotDifferentiable`) comes as `AtPoint { point, cause }`. In the local form an error of one neighbourhood does too, for the smallest evaluation point
  that has one (`Cancelled` and `Memory` come as they are). Evaluation points are checked as a whole first: `NonFinite`, and `Range` for a coordinate above 2^1000, name no point that way.

## Method
1. Find equal points by sorting. Form P, and P Pi = Q [R; 0] by Householder QR with column pivoting.
2. Form K + L, and Q^T (K + L) Q by blocks of 32 reflectors. Its trailing (n-M) x (n-M) block is B = Q2^T (K+L) Q2,
   where the columns of Q2 span the null space of P^T.
3. B = R_B^T R_B (blocked Cholesky), and the condition estimates of B and R.
4. Refinement, starting from a = b = 0, r = y: (g1, g2) = Q^T r; a += Q2 B^-1 g2 (and a := Q2 Q2^T a if that made max|a| 1024 times smaller); b += Pi R^-1 g1;
   r = y - (K+L)a - Pb, accumulated in twice the working precision from the f64 entries of K, L, P. At least two steps (the
   first b ignores (K+L)a; the second takes it into account, up to rounding: see "What is not proved" for values that are a polynomial) and at most 8; it ends when r stops halving or is below u Y. The best
   a, b of each column are kept.
5. The bound: O(n + M) per value column. If it exceeds 1e-6 and the kernel is Linear, Cubic or Quintic, the residual is measured once more with the entries of K in twice
   the working precision (O(n^2 d)), and the bound formed from that.
6. Values of f: the sum over i in twice the working precision, so at a data point the value repeats the residual.

Each value column is first scaled by a power of two to max |y| in [1, 2).

Cost, global: about n^3/3 + 6 n^2 M flops, n^2 k per refinement step; memory 8 n^2 bytes, twice that for
n <= 4096 (K is then kept for the refinement instead of being formed again), plus O(n (M + k)). A value of f costs O(n (d + k) + M (d + k)), a gradient O((n + M) d k).
Local: O(q^3) per distinct neighbourhood; building the tree O(n (d + log n) log n). The search for the neighbours of one point visits the boxes that are not farther than the q-th best
point, O(log q) for each point looked at. No bound better than a scan of all n points is claimed, and that is what happens when all distances are equal (n equal points with smoothing);
there is no cancel check inside the search for one point. One thread. Between two cancel checks of a solution lie
O(n (M + k + d + 2^15)) operations at most (a pass over all of P has no check inside; the products with K are cut into pieces of 256 rows or columns), except in the condition
estimate of R (a few triangular solves, O(M^2) in all; that of B checks after each 256 columns). There is also none inside a sort of the points, inside the evaluation at one point, or while new memory is filled with zeros (seconds for millions of points).

## What is proved
**Theorem 1.** Let m be at least the smallest degree in the table (d <= 3 for WendlandC2), P of full column rank, l >= 0, and let
at most one point of each set of equal points have l = 0. Then c^T (K+L) c > 0 for all c != 0 with P^T c = 0. Hence B is
positive definite and (1) has exactly one solution.

*Proof.* First let the points be distinct and L = 0. Put t_ij = e^2 |x_i - x_j|^2, G(w) = sum_ij c_i c_j exp(-w t_ij).
G(w) > 0 for w > 0 and c != 0: exp(-w|x|^2) = int e^(i x.z) g(z) dz with a Gaussian density g > 0, so G(w) = int |sum_i c_i e^(i x_i.z)|^2 g(z) dz, and the sum is not 0 for all z,
because exponentials with different x_i are linearly independent.
If c annihilates the polynomials of degree < k, then sum_ij c_i c_j t_ij^v = 0 for 0 <= v < k, because every term of
|x - y|^(2v) has degree <= v in x or in y. (Smallest m = k - 1.)
- InverseQuadratic, InverseMultiquadric: (1+t)^(-g) = (1/Gamma(g)) int_0^oo w^(g-1) e^(-w) e^(-wt) dw, so the form is a
  positive integral of G. Gaussian: G(1).
- Linear, Cubic, Quintic: for k-1 < g < k, (-1)^k t^g = (1/|Gamma(-g)|) int_0^oo [e^(-wt) - sum_(v<k) (-wt)^v/v!] w^(-g-1) dw.
  Taking the form, the subtracted powers vanish and it equals (1/|Gamma(-g)|) int G(w) w^(-g-1) dw > 0. With
  g = 1/2, 3/2, 5/2 and k = 1, 2, 3 this is -s, s^3, -s^5.
- Multiquadric: the same with g = 1/2, k = 1 and 1 + t for t: the form is (1/|Gamma(-1/2)|) int G(w) e^(-w) w^(-3/2) dw > 0.
- ThinPlate: s^2 log s = (1/2) t log t, and t log t = int_0^oo [e^(-wt) - 1 + wt 1_(w<1)] w^(-2) dw + (a polynomial of degree 1
  in t), since both sides have the second derivative 1/t. With k = 2 the form is (1/2) int G(w) w^(-2) dw > 0.
- WendlandC2 (the result is Wendland's, 1995): for d = 3 the Fourier transform of phi(|x|) at |z| = w is (4 pi / w) int_0^1 r phi(r) sin(wr) dr = 4 pi w^-8 N(w), with
  N(w) = 480 w^2 - 120 w^2 cos w + 1080 w sin w + 2880 cos w - 2880 = 480 sum_(k>=4) (-1)^k (k-2)(k-3) w^(2k)/(2k)!.
  N > 0 for w >= 6, as N >= 360 w^2 - 1080 w - 5760. For 0 < v = w^2 <= 36 the first four terms of the series are 480 (2 v^4/8!) (1 - v/30 + v^2/1980 - v^3/216216); the bracket falls on [0, 36]
  (its derivative -1/30 + v/990 - v^2/72072 is negative there) and is above 0.23 at 36; the later terms alternate, starting with a positive one, and shrink. So N > 0 for all w > 0. The transform
  is continuous, positive and integrable, so the form is a positive integral as for the Gaussian, in R^3 and hence for points of a line or plane in it (d = 1, 2).

Now equal points and L: adding up the c_i of equal points gives a vector c' on the distinct points with the same P-condition,
and c^T K c = c'^T K' c' >= 0. If c^T(K+L)c = 0 then c' = 0 and c_i = 0 wherever l_i > 0; so each set of equal points has at most one
nonzero c_i, and that one equals the sum c'_i = 0. A larger m only shrinks the space of the c. Uniqueness: if y = 0, then
a^T (K+L) a = -a^T P b = 0, so a = 0, P b = 0, b = 0. The system is square. QED

**Consequences used as tests.** l = 0: f(x_i) = y_i. l_i > 0: a_i = (y_i - f(x_i))/l_i (row i of (1)). If y_i = p(x_i) with
deg p <= m, then a = 0 and f = p (uniqueness). For d = 1 the kernel Cubic with m = 1, l = 0 gives the natural cubic spline:
f is C^2 and piecewise cubic, and outside the data f'' = +-6 e^3 sum a_i (x - x_i) = 0 by the two conditions on a; the
natural spline is unique. Replacing e by e' for ThinPlate with l = 0 leaves f unchanged, and a changes by (e/e')^2; for Linear, Cubic,
Quintic by (e/e')^p, p = 1, 3, 5.

**The bound in the report.** u = 2^-53. Assumed: exp and ln are within one unit in the last place (Rust doesn't promise it), and the terms in u^2 are covered by the 1 below.
The computed s^2 is a sum of d squares of e (x_t - c_t), each with relative error 5u, and d - 1 additions of nonnegative numbers: relative error (d + 4) u.
That moves phi by at most |s phi'(s)| (d + 4) u / 2; the operations of phi itself add a few u |phi|. With W the largest |K_ij| (l left out) this gives
|computed K_ij - phi(e|x_i - x_j|)| <= g u W:

| kernel | size of s phi' | own operations | g |
|---|---|---|---|
| Linear | abs(phi) | u | 0.5 d + 3 |
| ThinPlate | 2 abs(phi) + s^2 | 3u | d + 7, with W = max abs(K_ij) + max s^2 |
| Cubic | 3 abs(phi) | 2u | 1.5 d + 8 |
| Quintic | 5 abs(phi) | 3u | 2.5 d + 13 |
| Multiquadric | <= abs(phi) | 1.5u | 0.5 d + 3.5 |
| InverseMultiquadric | <= 0.385 | 2.5u | 0.2 d + 3.3 |
| InverseQuadratic | <= 0.5 | 2u | 0.25 d + 3 |
| Gaussian | <= 0.736 | 2u | 0.37 d + 3.5 |
| WendlandC2 | <= 0.692 | 9u, and 0.7u from s | 0.35 d + 11.1 |

(W = 1 for the last four, from the diagonal.) A monomial of degree <= m in the given f64 c and h has relative error (3m) u. So with Q the largest computed |P_ij|

    |y - (K+L)a - Pb| (exact K, P)  <=  the measured residual + u ((g + 1) W sum|a_j| + (3m + 4) Q sum|b_j|),

and the right side over Y is `bound`. For Linear, Cubic and Quintic the first term in the bracket can be replaced: the residual is then measured with K in twice the working precision,
which leaves (1000 + 10n) u^2 (g + 1) W sum|a_j|. If coefficients lose digits below f64's normal range, W sum|error of a_j| + max l_i |error of a_i| + Q sum|error of b_j| is added.
*What it means:* the returned a, b solve the first equation of (1) exactly for values y' with |y' - y| <= 1e-6 Y, whatever the condition is, and the second one up to `moment`.

**Theorem 2.** Let d >= 2, m = 1, let the points X_i lie on a straight line, and let x_i be given with |x_it - X_it| <= u max_i|x_it|. Then, apart from the rounding
inside the QR (for which the term 16 sqrt(n) stands), `RankDeficient` is returned.
*Proof.* Write D = u w. |R_11| = sqrt(n), from the constant monomial, as the scaled coordinates U_t = (x_t - c_t)/h_t lie in [-1, 1]. The tolerance is at least 4 sqrt(3) D |R_11|. If D >= 0.15
it exceeds |R_11|, which no pivot does. Let D < 0.15. If a coordinate is constant, its column is 0. Otherwise let V_t = (X_t - c_t)/h_t, so |U_t - V_t| <= D. No X_t is constant (or 2 h_t would be at most
2 u max|x_t|, so D >= 1). Let k be the coordinate of the second pivot (if it is above the tolerance), t another one. V_t = A + B V_k, and |B| <= (1 + D)/(1 - D), as the ranges of both lie within 2 +- 2D. So
|U_t - A - B U_k| <= D (1 + |B|) = 2D/(1 - D), and the distance of column t from the first two is at most sqrt(n) 2D/(1 - D) < 4 sqrt(3) D sqrt(n). That bounds the third pivot. QED

**The tree equals the scan.** The squared distance is the f64 sum, over t = 1..d in this order, of (w (x_t - p_t))^2, w a fixed
power of two. The bound of a box is the same sum with each difference replaced by the gap to the box in coordinate t, or 0. Rounded
subtraction, multiplication of nonnegative numbers and addition are monotone, so the computed bound never exceeds the
computed distance of any point in the box. A box is skipped only if its bound is strictly larger than the q-th best distance, so ties are never lost.

## What is not proved, or not claimed
- No bound for the error of a, b, or of f away from the data. `bound` limits the change of y that would explain the answer; what such a change does to f elsewhere depends
  on the points, and grows outside them. `check/flat.py` measures it on small sets. Between the points too it can be far above `bound`: for smooth values on 5 to 9 points
  in d = 1 with a flat kernel, errors up to 1.6e-4 max|y| were seen (condition 2.5e14, `bound` 7e-9; SciPy is off by as much there).
- Values that are a polynomial of degree <= m: the exact answer is a = 0, but with a kernel that is flat on the points (Multiquadric, InverseMultiquadric, InverseQuadratic, Gaussian) the
  computed a is not small, and f(x_i) differs from y_i by up to about 1e-6. `residual` and `bound` show it; the local form shows nothing. SciPy returns such values to about 1e-14.
- The condition estimates are lower bounds up to rounding, and can be too small; and they are those of the computed B and R. A `condition` of 1 is no sign of a good
  answer: read `bound`. With a condition near 1e15 the coefficients of an accepted answer can be far from the exact ones.
- A value f(x) carries the rounding of phi and of the monomials at x: up to about u ((g + 1) W(x) sum|a_j| + (3m + 4) sum|b_j p_j(x)| + |f(x)|). W(x) is 1 for the last four kernels, and
  the largest |phi(s_j)| for the others (ThinPlate: plus the largest s_j^2). That isn't reported. It is an absolute error: where one of the last four kernels is small, a value
  can have fewer correct digits, or none (WendlandC2 near s = 1, Gaussian for large s).
- No size is given for the error of a gradient. Far outside the data, where large terms cancel, it loses digits as f does.
- Gradients of Linear and Multiquadric, and values of the first five kernels, are refused where s^2 overflows (s >= 2^512). There InverseMultiquadric counts as 0 instead of 1/s; its gradient does from s = 2^341 on, that of InverseQuadratic from
  2^256 on (the terms lost are below e 2^-682 |a_j| and e 2^-767 |a_j|). So a result made only of such terms comes out as 0.
- `RankDeficient` and `IllConditioned` are statements about f64, not about the exact matrices.
- Nothing about approximation quality, or the choice of e or l. exp and log are the platform's: results can differ in the
  last bits between platforms.
- ThinPlate with e|x - y| far from 1 for all pairs (say by 2^60 or more) loses digits: s^2 log s then is s^2 times a large constant plus
  the part that matters, and the first cancels only on the null space of P^T. `bound` accounts for it. Choose e so that s is of size 1: f does not change (l = 0).
- The stopping rule of the refinement is a heuristic (as in LAPACK Working Note 165, with the factor 1/2).
