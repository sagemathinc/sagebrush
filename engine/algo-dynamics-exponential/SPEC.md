# nu.ode-exponential: exponential integrators for stiff semilinear systems

Rust crate `nu-ode-exponential` (f64; std and `sagebrush-nd` only; no `unsafe`).

**What our own code has already.** `~/sagebrush-src`: no phi functions, no exponential integrator, no implicit-explicit
method in engine/ or lib/. lib/ has Python versions of the matrix exponential (`scipy.linalg.expm`), of FFTs
(`numpy.fft`) and of MATLAB's ODE solvers (`_matlab_ode.py`, `_matlab_ode_stiff.py`); none is callable from Rust.
The crate uses `sagebrush_nd` for large matrix products and LU, and carries its own small FFT.

## 1. Problem and definitions

u' = L u + N(t, u) with fixed steps (section 3), or u' = f(t, u) with a Jacobian and adaptive steps (section 4).

phi_0(z) = e^z, phi_k(z) = integral_0^1 e^{(1-s) z} s^{k-1}/(k-1)! ds, so phi_k(0) = 1/k! and
phi_{k+1}(z) = (phi_k(z) - 1/k!)/z.

## 2. phi functions

**`phi(z)`**, complex z, gives phi_0..phi_4.
- phi_1 = (expm1(x) - 2 e^x sin^2(y/2) + i e^x sin y)/z, z = x + iy. For x <= 0 both real terms are <= 0: no
  cancellation, also beside the zeros 2 pi i n of phi_1.
- |z| <= 2.5: 27 terms of the series of phi_4, then phi_k = z phi_{k+1} + 1/k! for k = 3, 2.
  |z| > 2.5: phi_{k+1} = (phi_k - 1/k!)/z for k = 1, 2, 3.
- Accuracy is measured, not proved: check/phi.py finds a relative error below 1e-15 on Re z <= 0 wherever |phi_k| > 1e-307, a few units of the last place for subnormal values (RESULTS.md); the goal of
  the entry is 1e-14. For Re z > 0 the same formulas are used; near zeros of phi_2, phi_3, phi_4 there the *relative*
  error can be large.
- Errors: `BadInput` (z not finite), `Overflow` (e^z isn't finite: Re z > 709.78).

**`phi_matrices(A, p)`**, dense real A, p <= 4, gives phi_0(A)..phi_p(A).
- s >= 1 is the smallest integer with min(|A|_1, |A|_inf)/2^s <= 1. At X = A/2^s: the Taylor polynomial of degree 15 of
  phi_q, q = max(p, 3), in 6 products; phi_j = X phi_{j+1} + I/j!; then s times the double-argument formula
  phi_j(2X) = 2^-j (phi_0(X) phi_j(X) + sum_{k=1}^j phi_k(X)/(j-k)!).
- Truncation: the omitted terms of phi_q(X) sum to at most sum_{k>=16} 1/(k+q)! < 1.1/19! < 1e-17 in norm (proved,
  since |X| <= 1). Rounding is not bounded here: as with every scaling and squaring method, the error can grow like
  eps |A|; e^A alone can lose all relative accuracy where it is tiny. check/dense.py measures it.
- Cost: 6 + q + s (p + 1) products of n x n matrices, at most 2 q + 8 matrices of storage.
- Errors: `BadInput` (p > 4), `Overflow`, `Cancelled`, `TooLarge`.

**`phi_action(mv, n, tau, [b_0..b_p], tol, options)`** = sum_k phi_k(tau A) b_k, p <= 4, A given by products.
- It is w(1) for w' = tau A w + sum_{j>=1} b_j t^{j-1}/(j-1)!, w(0) = b_0. The polynomial is carried by p more
  unknowns, so each substep is one exponential action of a matrix of order n + p. Arnoldi's method (Gram-Schmidt
  twice), dimension at most `max_dim`; the substep is shortened until its estimate is at most tol times its length.
  The estimate is taken at every 8th dimension and at `max_dim`; if it is too large at `max_dim`, m = `max_dim`, the length is multiplied by (0.8 goal/estimate)^(1/m),
  at least 0.1 and at most 0.9. The next substep is tried with twice the length of the last one.
- The estimate: y_m(s) = beta V exp(s H) e_1 has the residual of norm beta h_{m+1,m} |[exp(s H)]_{m,1}|. For a substep of length d let
  E(x) = exp(x d H), G(x) = max(1, |E(x)|_2) and S(x) = max(1, |E(x) e_1|), taken at x = 1, 1/2, 1/4, ... (the matrices that the squarings pass; the
  2-norm by 8 steps of the power iteration, so a little low). The estimate is the larger of beta h_{m+1,m} d |[phi_1(d H)]_{m,1}| and Simpson's rule for the
  integral of the residual's norm, times max G(x), plus the rounding allowance
  4 eps beta (1 + d max|A v|) max(G(1), max_{x <= 1/2} G(x) S(x)) (1 + max G(x)/64).
  Reason: an error made at time x is carried on by the exponential of the rest. The last factor, for the rounding of the squarings, and its constant are fitted to
  measurements (RESULTS.md), not proved. The returned value contains the first correction term, so it is usually much better than the estimate.
- **Not a bound**: growth is seen only in the Krylov space, only within one substep and only at the times above; Simpson's rule samples the residual at three points.
  Growth from one substep to the next is not in the estimate: with eigenvalues of positive real part, or a strongly non-normal A and
  several substeps, the error can exceed it without limit. For the shift matrix of order 12 with entries 30 below the diagonal, b = e_1, tau = 1,
  `max_dim` 5, `tol` 1e-4, the estimate is 9.4e-5 and the error 3.2 (the largest entry of the answer is 4e8). There is no largest factor:
  RESULTS.md has one of 2e6 on such matrices and one of 6e7 on a 3 x 3 matrix with the eigenvalues 21.9, 11 and -4.5.
  An entry of A so small beside the others that it counts as rounding (below 4 eps max|A v|) can hide growth altogether: x' = -x, y' = 4e-16 x - y,
  z' = 1e12 y - z from (1, 0, 0) has z(1) = 7.4e-5, and `Sparse` with h = 1 answers z = 0 without an error (`Matrix`: 7.4e-5).
- `error_estimate` is at most `tol`, except where the rounding allowances alone exceed half of it; the caller of `phi_action` has to look. It can
  be infinite beside a finite value (A = (200), b = 1e200). The
  allowance is usually pessimistic, for a non-normal A by several powers of ten. The number of products grows with |tau A| (measured, RESULTS.md): not a method for
  extremely stiff L.
- Vectors b_k of any size are allowed, subnormal ones too: they are scaled by a power of two where their largest norm is outside [1e-150, 1e150].
- Errors: `Krylov` (more than `max_products`, which has no bound by default, or substeps below 1e-12 of the interval), `NonFinite { t }` (a product isn't finite; t is the part of the interval
  [0, 1] that was done), `Overflow`, `BadInput`, `TooLarge`, `Cancelled`.

## 3. Fixed steps: `integrate(method, L, N, t0, u0, outs, h, options)`

L is one of `Diagonal<f64>`, `Diagonal<C64>`, `Matrix` (dense real), `Sparse` (rows, phi by Krylov spaces), or `WithSolver { linear, solver }` with the
caller's solve of (I - g L) x = b. `Sparse` alone has no solver: implicit-explicit methods answer `NeedSolver`.

**What `Sparse::rel_tol` controls**: the estimate of section 2 for each single action, relative to |u| + h max |N_j| in the 2-norm. The answer is `Krylov` if an
estimate exceeds it. That happens where rounding may spoil the action: once about 1e-15 |h L| exceeds `rel_tol`, and for a non-normal L much earlier, since the
allowance grows with the square of |e^{shL}| and more; so results that would have been good are refused too (shorten h, or use `Matrix`). `rel_tol` is **neither a bound nor a tolerance for the solution**: the errors of all
actions add up, and later steps can amplify them. Where L couples unknowns of very different sizes, an error that is small beside |u| can be large beside the small
unknown and return through the coupling; such unknowns have to be scaled by the caller. RESULTS.md has a table for x' = -x + a y, y' = -2 y.

| method | stages | classical order | on stiff problems |
|---|---|---|---|
| `Etd1` | 1 | 1 | 1 |
| `EtdRk2` | 2 | 2 | 1.9 observed on (6.2), 1 on Prothero-Robinson |
| `CoxMatthews4` | 4 | 4 | 2 in the worst case (parabolic problems) |
| `Krogstad4` | 4 | 4 | 3 in the worst case (parabolic problems) |
| `HochbruckOstermann5` | 5 | 4 | 4 (parabolic problems) |
| `Lawson4` | 4 | 4 | 1: see the defect below |
| `Sbdf2`, `Sbdf3`, `Sbdf4` | 1 + solve | 2, 3, 4 | close to the full order observed on both |
| `Ars443` | 5, 4 solves | 3 | 2 observed on (6.2), **1** on Prothero-Robinson |
| `Ark436` | 6, 5 solves | 4 (embedded 3) | 2 observed on (6.2), **1** on Prothero-Robinson |

The stiff orders of `CoxMatthews4`, `Krogstad4` and `HochbruckOstermann5` are results of Hochbruck and Ostermann (2005) for parabolic problems with an N
that is Lipschitz independently of the stiffness. "(6.2)" is their example. "Prothero-Robinson" is u' = l u + cos(t+1) - l sin(t+1) + u^2 - sin^2(t+1),
l = -1e4, u = sin(t+1), where N contains the stiff forcing and that theory doesn't apply: all three show order 2 there. RESULTS.md has the tables. The
order conditions are checked here at z = 0 (exponential) and in fractions (implicit-explicit), the stiff orders are observed.

- An exponential step is U_i = phi_0(c_i h L) u + h sum_j a_ij(h L) N_j; the a_ij are combinations of
  phi_k(h L/2), phi_k(h L), phi_k(0). For ETDRK4 the coefficient (1/2) phi_1(z/2)(phi_0(z/2) - 1) is evaluated as the equal
  phi_1(z) - phi_1(z/2) (from 2 phi_1(2x) = phi_1(x)(phi_0(x) + 1)).
- **Constant N is integrated exactly** for every h, up to rounding (for `Sparse` up to the tolerance of its actions), by all exponential methods except Lawson's: in each
  row the coefficients sum to c_i phi_1(c_i z), which is the exact solution's coefficient. For a dense L the rounding is that of section 2, of
  the order eps |h L|: with an eigenvalue 0 beside |L| = 1e10 errors of 1e-5 were seen, and nothing in the result warns of them.
- **Lawson's defect**: constants aren't integrated exactly, the error grows with |hL|, and the order falls to 1 when N
  doesn't satisfy the homogeneous boundary conditions of L.
- **Order reduction for non-periodic boundary data**: for the example (6.2) of Hochbruck and Ostermann (Dirichlet conditions,
  N not 0 at the ends) RESULTS.md has the table; tests/behaviour.rs keeps the ranges.
- Implicit-explicit stages solve (I - h gamma L) U = r and take L U = (U - r)/(h gamma) from the equation. SBDF takes its starting
  values from ARK4(3). SBDF3 and SBDF4 aren't A-stable: with imaginary eigenvalues of L (Korteweg-de Vries) SBDF4 blows
  up, as RESULTS.md shows.
- **Poles**: a fixed step can jump over a pole of the solution and go on with finite numbers, without a warning. u' = -u + u^2 + u^3, u(0) = 3, has its pole at t = 0.0477;
  `Ars443` with h = 0.1 answers u(0.1) = -0.62, and with h = 0.05 -9.5e6. With h = 0.01 the answer is `NonFinite`. Compare two step sizes where a blow-up is possible.
- **Time grid**: steps lie at t0 + k h. An output between two grid points is one shorter extra step from the grid point before it
  (for SBDF one of ARK4(3)), and isn't used further, so the solution doesn't depend on which outputs are
  asked. An output within 4 eps max(|t0|, |t|) of a grid point counts as that point.
- Coefficients are computed once for h and once per different length of a cut step in a row (`coefficient_builds`).
- **`step_limit`** is a heuristic: `real_limit` (the real stability interval of the method's explicit part at L = 0,
  check/limits.py) over the largest |N(U_i) - N(U_j)|/|U_i - U_j| between consecutive stages (steps for SBDF). It ignores L, imaginary eigenvalues
  and changes of N with t, and is no guarantee either way. `Etd1` has no second stage: infinite.
- `embedded_error` (ARK4(3) only): the largest 2-norm of h sum (b_i - bhat_i)(N_i + L U_i) over grid steps.
- Cost per step: diagonal O(n) per coefficient; dense n^2 per coefficient, once the phi matrices are there.
- Errors: `BadInput`; `TooManySteps` (more than `max_steps` grid steps, before any work; there is no bound by default, but the number of the grid's steps has to be below 2^53, where t = t0 + k h still tells them apart; the shorter steps to outputs between grid points don't count); `Overflow` (e^{hL} overflows: large
  positive real parts); `Singular` (1 - h gamma lambda = 0 exactly; a value
  that is only nearly 0 gives a huge, useless result, which for `Ark436` shows in `embedded_error`); `Krylov`; `NonFinite { t }` (blow-up or instability in the step
  from t, or a product with L that isn't finite there); `Cancelled`; `TooLarge` (section 6).

**The trait `LinearPart`** is public, and so are the tables: `weights`, `combine` and `solve` answer `BadInput` to phi_k with k > 4, a row or stage that
isn't there, vectors of another length, weights of another table or another order; `apply` and `Csr::mul` have no error value and write NaN if a length is wrong. (Weights
of another L of the same order, or of another h, can't be told apart.)

## 4. Adaptive steps: `integrate_rosenbrock(method, f, jacobian, ft, t0, u0, outs, options)`

With J = f_u(t, u), v = f_t(t, u), F = f(t, u), D(c, U) = f(t + c h, U) - F - J (U - u) - c h v, all phi at hJ unless written:
- `Exprb32`: U = u + h phi_1 F + h^2 phi_2 v; new value U + 2 h phi_3 D(1, U); estimate 2 h phi_3 D(1, U).
- `Euler23`: the same, but continues with U (order 2, estimated by the order 3 method). The entry's "2(1)" pair isn't provided: no
  source for its order-1 companion was at hand.
- `Exprb43`: U_2 = u + (h/2) phi_1(hJ/2) F + (h^2/4) phi_2(hJ/2) v, D_2 = D(1/2, U_2);
  U_3 = u + h phi_1 (F + D_2) + h^2 phi_2 v, D_3 = D(1, U_3); new value
  u + h phi_1 F + h^2 phi_2 v + h phi_3 (16 D_2 - 2 D_3) + e, e = h phi_4 (-48 D_2 + 12 D_3), which is also the estimate.

`ft` absent: v is the derivative at t of the parabola through f(t, u), f(t + d, u), f(t + 2d, u), two evaluations per trial step, d = h/1024 (larger, up
to h/2, where eps |t| > 1e-9 h). So f is called at times in [t0, last output] only (up to rounding of t + h). The error of v (computed minus exact) is e = -d^2/3 f_ttt + O(d^3) plus rounding. It
changes one step by h^2 (phi_2(0) - sum_i b_i(0) c_i) e + O(h^3 |J| e): h^2 e/2 for `Euler23`, h^2 e/6 for `Exprb32`, and no h^2 term for `Exprb43`. With d
proportional to h that is O(h^4), or O(h^5) for `Exprb43`, so the orders 2, 3, 4 stay; tests/repairs.rs observes them at t0 = 1e5.

**Step control.** 0 <= rtol < 1; atol is one positive number or one per component. err = root mean square of e_i/(atol_i + rtol max(|u_i|, |new_i|)); accepted if err <= 1 and the new
f is finite. k = 3 (Euler23, Exprb32) or 4. After acceptance h is multiplied by 0.9 err^{-0.7/k} err_old^{0.4/k} (controller PI34; the
first step has no second factor; err >= 1e-10 and err_old >= 1e-4 are enforced), limited to [1/5, 5], to at most 1 after a
rejection; factors in [1, 1.2) count as 1. After a rejection: 0.9 err^{-1/k}, at least 1/5; 1/5 if something wasn't finite. The
first step is 0.01 max(1, |u|)/|F| in the weighted norm, or a thousandth of the whole interval where that isn't a positive finite number (F = 0); this one or a given one is raised to 64 eps |t0| where it is shorter (but not above `max_step`). A step is cut to hit an output time exactly (stretched by up to 1e-4); the
next step is the cut length times its factor if that factor is below 1, otherwise the larger of the uncut length and the cut length times its factor. Dense phi matrices are reused when h and J both repeat to the bit.

**Jacobian.** `Dense`: column-major matrix, phi matrices by section 2, cost per new (h, J): 10 + 5 s products of matrices.
`Action`: products J v, phi by `phi_action`, absolute 2-norm tolerance 0.02 sqrt(n) min_i(atol_i + rtol |u_i|) for the estimate of each action. A trial step in
which an estimate exceeds it is rejected, so rounding limits h |J| (the allowance of section 2 stays below the tolerance). For extremely stiff J
that costs many steps (RESULTS.md), and `Dense` needs far fewer. But `Dense` has no such control: its rounding is that of section 2, of the order eps h |J|
relative to the vectors, and nothing in the result warns of it. On a conservative system with an exchange at rate 1e13 beside rate 1 it is
off by 3e-8 at tolerance 1e-8; 3e-6 was measured at 1e14. A product J v that isn't finite rejects the step, so it ends as `StepTooSmall`; a dense J that isn't
finite is `NonFinite`.

The error estimate controls local errors; nothing is claimed about the global error. It sees f only at the stages: a short pulse after a rest can fall between them.
For u' = -u + exp(-((t - 5)/0.1)^2), u(0) = 0, tolerance 1e-8, output at 6, all three methods took 7 steps and missed the pulse (error 6.5e-2); `max_step` = 0.1 prevents it.
Errors: as above, and `StepTooSmall { t }` (step at rounding level, e.g. at a blow-up), `TooManySteps { t }`.

## 5. Periodic problems: `Spectral`

u_t = L u + G N(t, u) on a grid of nx (x ny) points; L and G are Fourier multipliers given as functions of the
wave numbers; N is evaluated at the points; real fields use real transforms (nx even), complex fields full ones. Sizes: any; a prime
factor p of the size costs p operations a point. Coefficients are normalised so that coefficient 0 is the mean. At the unpaired mode n/2 a multiplier is
averaged over both signs, so odd derivatives vanish there. For a real field f(-k) = conj f(k) is checked.
- **Real fields in 2 dimensions** store both c(k) and c(-k) for kx = 0 and kx = pi nx/lx. The inverse transform ignores what violates
  c(-k) = conj c(k), so N can't see or damp it, and a growing mode of L would amplify it from rounding level without limit. It is removed from the
  state after every step; `run.states` have the symmetry to the bit.
- `Dealias::TwoThirds` keeps |m| <= K with 3 K < n in each direction, `Full` (d + 1) K < n for N of degree d. **Exactness**: a product of
  degree d of kept modes has |m| <= d K; an alias of m on n points is m + j n, |m + j n| >= n - d K > K, so nothing
  aliased falls on a kept mode. The removed modes of u0 are set to 0 first.
- Notes in the result: `Aliasing` whenever products are aliased (rule `Off`; `TwoThirds` with degree > 2; N not a polynomial),
  `InitialModesRemoved` if more than 1e-12 of the initial norm was removed.
- `values`, `coefficients` and the results of `solve` are checked: `Overflow` if a transform of finite numbers isn't finite, `BadInput` for input that isn't finite.
- Ready: `kdv` u_t = -u u_x - u_xxx; `kuramoto_sivashinsky` u_t = -u u_x - u_xx - u_xxxx; `burgers`; `allen_cahn` u_t = eps Lap u + u - u^3;
  `schroedinger` i u_t + Lap u + gamma |u|^2 u = 0; `gray_scott`.
- **Mean conservation** (KdV, KS, Burgers) with an exponential method is exact to the bit in coefficient 0: L and G are 0 there, so it is
  multiplied by phi_0(0) = 1 and h * 0 is added. The second moment of KdV is conserved only to the accuracy of the
  method: the entry's "momentum conserved to rounding" doesn't hold for these methods.

## 6. Limits
Finite u0, h > 0, increasing outputs (no backward integration: replace t by -t). phi_k up to k = 4. No rational Krylov spaces, no
event location, no dense output.
**Memory and time.** The package sets no limit of its own on either. `TooLarge` is answered before allocation where one array would have more than `MAX_ELEMENTS` =
isize::MAX / 8 numbers, the most that one allocation can hold. Whether there is that much memory is for the caller to find out first: for a dense L of order n the coefficients take
n^2 (16 + k) numbers for each step size, one for h and one more if an output needs a cut step (k = 18 for `HochbruckOstermann5`); implicit-explicit methods n^2 (1 + the number of
factorizations), SBDF having one more for its starting values; the Rosenbrock methods 24 n^2. The basis of a Krylov space takes `max_dim` + 1 vectors. The outputs, the caller's L
and some tens of vectors as long as the solution come on top.
`cancel` is asked per step, stage and Krylov vector, and inside matrix products, LU factorizations (every 64 columns) and long transforms.
