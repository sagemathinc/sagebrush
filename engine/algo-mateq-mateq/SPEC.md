# la.mateq: matrix equations

Dense, real (`f64`) and complex (`C64`; the function's name starts with `z`), column-major. Depends by path on
`la.eig-dense` at hash 65c124bf09b33bf6 (Schur forms, `eigh`, `gebal`) and on the engine's `nd` crate (GEMM). No `unsafe`.

## What is computed

| function | equation | front ends |
|---|---|---|
| `sylvester(a, m, b, n, c)` | A X + X B = C | `solve_sylvester`, `sylvester(A,B,C)`, `lyap(A,B,-C)` |
| `stein(a, m, b, n, c)` | A X B - X + C = 0 | `dlyap(A,B,C)` |
| `lyap(a, n, q)` | A X + X A^H = Q | `solve_continuous_lyapunov`, `lyap(A,-Q)` |
| `dlyap(a, n, q)` | A X A^H - X + Q = 0 | `solve_discrete_lyapunov` (both methods), `dlyap(A,Q)` |
| `care(p)` | A^H X E + E^H X A - (E^H X B + S) R^-1 (B^H X E + S^H) + Q = 0 | `solve_continuous_are`, `icare` |
| `dare(p)` | A^H X A - E^H X E - (A^H X B + S)(R + B^H X B)^-1 (B^H X A + S^H) + Q = 0 | `solve_discrete_are`, `idare` |

CARE and DARE return the stabilizing solution: X Hermitian, with the eigenvalues of F = (A - B K) E^-1 in the open left half plane, or
in the open unit disk, where K = R^-1 (B^H X E + S^H), or (R + B^H X B)^-1 (B^H X A + S^H). It is unique (below). The result also has K and
those eigenvalues. Q and R may be indefinite. DARE accepts singular A and singular R. MATLAB's G term, its descriptor (generalized)
Lyapunov equations, and Hammarling's Cholesky factor of a Lyapunov solution are **not** provided.

X is exactly Hermitian (bit for bit) for `care` and `dare`, and for `lyap` and `dlyap` when Q is.

## Input and errors

Slices may be longer than needed. No order is refused for its size: memory and time are the caller's business (`cancel`). `TooLarge` is a matrix whose number of entries is no `usize`, or an order
that la.eig-dense refuses (its `MAX_N`, where it has one, against the 2n + m of the matrix that is balanced).
Q and R count as Hermitian if ||M - M^H||_1 <= 100 ulp(||M||_1), SciPy's test; their Hermitian parts are used, without rounding them
(as sums of two numbers: with S R^-1 S^H cancelling against Q, the rounding of (Q + Q^H)/2 could be most of the answer).

| error | when |
|---|---|
| `TooLarge`, `BadLength`, `NonFinite`, `NotHermitian(Q or R)`, `Cancelled` | as named |
| `SingularCoefficient` | R (CARE only) or E has a computed reciprocal condition number (1-norm, explicit inverse) below 2^-52 in the scaled coordinates, or E^-1 fails a check in twice the working precision; also E = 0 |
| `Singular` | a linear equation whose `rcond` is below 2^-49, or whose Schur form gives a pivot at most 2^-52 max(\|R\|, \|S\|) (Stein: 2^-52 max(\|R\| \|S\|, tau)), \|.\| the largest entry |
| `NoStabilizingSolution` | no starting approximation, or it doesn't stabilize, or R + B^H X B is singular or something overflows there. **Not a proof** that no solution exists |
| `NotCertified{kappa}` | an approximation was found but the test below fails: the closed loop is on or near the boundary, the problem is ill-conditioned, the closed loop is so far from normal that its Schur form in f64 is not good enough, or the approximation was too poor for Newton's method ("Known weaknesses"); also R + B^H X B singular to working precision |
| `Inaccurate{residual}` | the only answer found has: a linear residual above 1e-11; or a Riccati `error_bound` above 1e-3 **in the given coordinates**; or a gain K that is not determined well enough ("The gain"), also because it underflowed in the scaled coordinates; or X = 0 up to rounding errors, though Q or S is not 0 (`residual` is then infinite) |
| `Underflow` | X or K is too small for f64: scaled back, X loses digits that matter (linear: residual above 1e-11; Riccati: more than half of the 1e-3), or K loses so much that the closed loop could move |
| `Overflow`, `NoConvergence` | X, K or an intermediate matrix is not representable; the QR algorithm failed |

Empty input: 0 x n gives an empty X; m = 0 in CARE and DARE is a Lyapunov equation. (SciPy raises an exception for n = 0 in both, and for
m = 0 in CARE.)

## Linear equations

1. A and B are each balanced by powers of 2 (A' = D^-1 A D) if that makes the Frobenius norm at least 4 times smaller and no entry underflows. One
   perturbation of the balanced equation, of relative size 2^-53 and with entries of both signs, is carried through it; if it changes X by more than 1e-5 as seen in
   the given coordinates, the balanced answer is dropped. If the
   solution then has a residual above 1e-13 in the given coordinates, the unbalanced equation is solved too and the smaller residual wins;
   if the balanced equation gives no solution, the unbalanced one is solved instead.
2. Schur forms A = U R U^H, B = V S V^H (real: quasi-triangular). For `lyap` and `dlyap`, B = A^H = (U J)(J R^H J)(U J)^H with J the
   reversal, and J R^H J is upper triangular: one Schur form is enough.
3. R Y + Y S = F, or R Y S - tau Y = F (tau <= 1 a power of 2, from scaling A and B), by recursive halving down to blocks of at most 24 x 24, then back substitution with
   systems of order 1, 2 or 4 by complete pivoting. *Overflow:* when a new entry would reach 2^800 the whole right-hand side is
   scaled by a power of 2, whose exponent is kept as an integer.
4. `rcond` estimates sep / size, sep = min ||M(X)||_F / ||X||_F, size = ||A||_F + ||B||_F or ||A||_F ||B||_F + 1, by at most 3 steps of
   inverse iteration on M M*. It is an estimate from above, and describes the *balanced* equation where step 1 balanced, lowered to 2^-53 / c if the perturbation of
   step 1 changed X by c in the given coordinates.
5. If rcond < 1e-4: iterative refinement with residuals formed to about twice the working precision (at most 8 steps, each at
   least 4 times smaller than the last, otherwise not applied).

`residual` is ||residual||_F / (size ||X||_F + ||C||_F), in f64, for the X returned (formed again if X lost digits by underflow). Nothing here is proved about the error; RESULTS.md has measurements.
Near the limit of `Singular` X can be wrong in its first digit with a residual of a few units: 35% at `rcond` = 2.0e-15 (`bench/points.py singular`). `rcond` is the only warning, and a front end should show it when it is small.

**One method for both `method=` values of `solve_discrete_lyapunov`.** Both name the same equation, whose solution is unique exactly when
no product l_i conj(l_j) of eigenvalues of A is 1. SciPy's `direct` solves an n^2 x n^2 system; `bilinear` inverts A^H + I and needs a
continuous equation, a detour that fails when A has the eigenvalue -1, for which the equation itself is singular (l conj(l) = 1). The Schur
method on the Stein equation needs neither, so it answers both.

## Riccati equations

1. Scaling. States and inputs are scaled by powers of 2: X = D X' D, and Q, R, S, A, B, E accordingly. One power for all states comes from the sizes of the matrices, so
   that X' should have entries near 1; each input gets the power that brings its diagonal entry of R (if that is 0, its column of B) near 1. With `balance`, each state gets a further power,
   found by balancing SciPy's (2n+m) x (2n+m) matrix |H| + |J|; `balance: false` skips only this part. An entry that becomes subnormal is not taken as exact: its error, taken as 2^-1060
   (above the 2^-1074 that can be lost), goes into the bound of the residual, as every rounding error does.
2. Start. CARE: E and S are eliminated, the Hamiltonian's Schur form is ordered by direct swaps, X0 = U21 U11^-1. DARE: the structure-preserving doubling
   algorithm, which never inverts A, on the equation for Y = X - tau I: R' = R + tau B^H B, S' = S + tau A^H B, Q' = Q + tau (A^H A - I) (with E eliminated).
   tau = 0 first, then up to four positive values: this is how a singular R is handled.
3. Newton's method on the equation of step 1 (E not eliminated in the residual). The residual uses products to about twice
   the working precision, and K as an unevaluated sum of two numbers. X is a matrix of f64.
4. The certificate below must hold and the bounds of step 5 be good. If not, step 3 goes on with X, too, as an unevaluated sum of two numbers, and if
   that is not good either, once more so in coordinates balancing F. The best of the up to three answers counts. *Why:* X can have eigenvalues from 1 to 1e8 and far
   more for an equation that is not sensitive (A unstable, few inputs). Then rounding X to f64 is a large change in the directions where X is small, and even the exact X
   rounded can fail the certificate. The rounding of the X returned then counts in `error_bound` only.
5. X and K are taken back to the given coordinates and **judged there**: `error_bound`, and the error of K. If they are not good (above 1e-12, and 1e-6 for K), X is refined with all states
   scaled alike; if they are still above 1e-3, or no certified
   answer was found, the equation is solved again without the balancing of step 1, and then for a second guess of the size of X (X = 2A/G of the scalar equation, for an A whose instability dominates). The first
   answer whose bounds are at most 1e-3 is returned, else the equation is refused.

### Certificate

Let E = I (else use A E^-1, E^-H Q E^-1, E^-H S). X is Hermitian, W the residual at X, K the gain, F = A - B K, G = B R^^-1 B^H with R^ = R or
R + B^H X B. ||.|| is the 2-norm. L(D) = F^H D + D F, or F^H D F - D. Let F be stable, P = -L^-1(I), b = ||P||, h = ||L^-1(W)||, g = ||G||,
f^2 an upper bound of ||F||^2; b - 1 is one, since P >= I + F^H F (DARE).

**Theorem.** If k < 1, where k = 4 b g h (CARE) or k = max(12 b f^2 g h, 4 g h) (DARE), the equation has a stabilizing solution X*, it is the only one, and
||X* - X|| <= (1 + k) h.

*Proof.* -L^-1 maps positive semidefinite matrices to such (it is the integral of e^(tF^H) M e^(tF), or the sum of F^Hj M F^j). So -||M|| I <= M <= ||M|| I gives
||L^-1(M)|| <= b ||M|| for Hermitian M. Expanding, the residual at X + D is W + L(D) - N(D), with N(D) = D G D (CARE) or, when I + G D is invertible,
F^H D G D (I + G D)^-1 F (DARE; R^ + B^H D B is then invertible too). A zero is a fixed point of D -> L^-1(N(D) - W). On the ball ||D|| <= r:
- CARE: the image has norm at most h + b g r^2, which equals r for r = 2h / (1 + sqrt(1-k)) <= (1 + k) h (the left side is convex in k, equal at 0 and 1).
- DARE, r = (1 + k) h <= 2h: g r <= 1/2, so ||N(D)|| <= 2 f^2 g r^2 and the image has norm at most h + 8 b f^2 g h^2 <= h + (2/3) k h <= r.

The ball in the Hermitian matrices is mapped into itself, so Brouwer gives D, X* = X + D. *Stability.* CARE: F* = F - G D and
F*^H P + P F* = -I - (D G P + P G D) with ||D G P|| <= r g b = (1 - sqrt(1-k))/2 < 1/2: negative definite, P > 0, so F* is stable. DARE: F* = (I - M) F with
M = G D (I + G D)^-1, u = ||M|| <= g r / (1 - g r) <= min(1, 2 g r), and F*^H P F* - P <= -I + b f^2 (2u + u^2) I; since b f^2 u <= 4 b f^2 g h <= k/3 and
2 + u <= 3, the sum is at most (k - 1) I < 0. *Uniqueness.* For two stabilizing solutions with loops F1, F2, D = X1 - X2 satisfies F1^H D + D F2 = 0 or F1^H D F2 = D, so D = 0. QED

The theorem is applied up to three times, the smallest k counts: as it stands, and in the coordinates of P = L L^H (D -> L^-1 D L^-H, F -> L^H F L^-H, G -> L^H G L), where
||F|| <= 1 (F^H P F <= P) and b is no larger (P <= b I). The latter is meant for closed loops far from normal.
If neither k is below 1, the numbers are measured in the coordinates of P instead of bounded: F' = L^H F L^-H is formed, b' = ||L'^-1(I)|| from its own Schur form, and ||F'||. The theorem holds
in any coordinates with their own numbers. b' can be far smaller than b (b reaches 1e11 for random A of order 15 with one input), and with it the effect (b) below.

**What is not proved.** The numbers in the theorem are computed in floating point, and the code allows for that by *estimates*, not by
interval bounds: (a) the rounding of W: an entrywise bound carried through every product ("Rounding"), plus the whole last term |D|^T |R^^-1| |D| that
remains after K is refined, summed by rows; (b) the difference of F and its computed Schur form is measured, and with 4 units of rounding per entry of T for the triangular solves
enters as t = ||L^-1|| ||L - L'||, required to be at most 1/2, by dividing b and h by 1 - t (for b' the error of the second Schur form and of forming F' is added); (c) E^-1 is
refined to about twice the working precision, and |E^-1 - Y| <= |Y| (I - |I - E Y|)^-1 |I - E Y| bounds its error, which is carried through the products.
G, b and h themselves carry ordinary rounding errors. So `error_bound` is an estimate meant to lie above ||X - X*||_2 / ||X||_2, and `kappa` < 1 is
no proof. It is for the X returned, in the given coordinates: D (first-order step and rounding part) D, the second-order part, and what X lost by underflow and by rounding the sum of two numbers, each measured there.
`residual` is that of X rounded to f64, in the coordinates of step 1. The norm it is divided by is that of X after this loss, and the result is multiplied by 1.0001 for the rounding of these norms.
In the last stress run it was above the error in all 6,718 answers that had a reference (RESULTS.md, which also has the failures of earlier versions). No answer is returned with an `error_bound` above 1e-3.

### The gain

`gain_error` is an estimate from above of ||K - K*||_2, K* the exact gain of X*. It is absolute, since K* may be 0. With Z = X* - X, R^ and N = B^H X A + S^H (DARE) or B^H X E + S^H (CARE) at X:

    DARE: K* - R^^-1 N = R^^-1 B^H (I + Z G)^-1 Z (A - B K),  ||(I + Z G)^-1 Z|| <= 2 ||Z||;     CARE: K* - R^-1 N = R^-1 B^H Z E.

Where X was a sum of two numbers, K belongs to that sum, not to the X returned: computing it again from the X returned can give a much worse gain.
(From (R^ + B^H Z B)(K* - R^^-1 N) = B^H Z (A - B R^^-1 N); ||Z G|| <= g r <= 1/2 by the theorem.) Each entry is bounded by the norm of a row of R^^-1 B^H, the bound of Z, and the norm of a column of A - B K or E; the same in the coordinates of P;
the smaller counts. Added to it: |R^^-1| |R^ K - N| with the errors of that residual, the rounding of K, and what K loses by underflow. The computed inverse M of R^ is checked in twice the working precision: |I - M R^| v <= q v with
v = 1 or v = 1/sqrt(diag R^), and q <= 1/2 is required, else R^ counts as singular to working precision (`NotCertified`).
An answer is returned if the bound (before the loss by underflow) is at most 1e-3 ||K||_F, or at most 1e-12 (||R^^-1 B^H|| ||X|| ||A or E|| + ||R^^-1 S^H||): the second allows a K that is 0 or nearly so by cancellation, and whose relative error is then *not*
small; `gain_error` tells. A K whose entries underflow (even to 0) is returned if A - B K can't change by it: the loss, at most 2^-1074 per part of an entry, is in `gain_error`.
K can also underflow earlier, in the coordinates of step 1 (where R is near 1, but R + B^H X B can be 1e240). A few units of 2^-1074 are allowed for that in each entry there, and K is refused (`Inaccurate`)
if this makes its bound too large; a bound of at most 256 2^-1074 in the given coordinates counts as a loss by underflow as above. So some equations with data beyond about 1e130 or below 1e-130 are refused though X and K are ordinary f64 numbers.

### Rounding

An accurate product of A (m x k) and B cuts the rows of A and the columns of B, with x < 2^E in the row or column, exactly into x = q1 + q2 + r, where q1 is a multiple of
2^(E-t), q2 of 2^(E-2t), t = floor((53 - ceil(log2 k))/2). The products q1 q1', q1 q2', q2 q1' then have no rounding error (k integers of at most 2^(2t) add up to at most 2^53); the
others are rounded and collected with the exact errors of the sums. Since |q1| <= 2|x|, |q2| <= M = min(2|x|, 2^(E-t)) and |r| <= S = min(|x|, 2^(E-2t)),
the error is taken to be at most c (|A| S_B + M_A M_B + S_A |B|) + (128 + 8k) u^2 |A| |B| entrywise, c = 8 (k+4) u, u = 2^-53. This is the usual count of rounding errors, with
the constants chosen larger; they are not derived here, only tested (src/acc.rs, bench/stress.py).
Errors e of the factors add |A| e_B + e_A (|B| + e_B); a sum adds 16 u^2 (|x| + |y|) (Dekker's bound (7.7) is 8 u^2). The bound itself is evaluated in f64, without directed rounding.
For underflow 64 (k + 1) 2^-1074 is added to each entry of a product (2 (k + 1) 2^-1074 for that of |A| e_B and e_A |B|, also where A or B itself is 0 with an error); for factors above 2^960, where the slices would have too many bits, the bound is infinite (refused).

## check/

`mateq-check` shares no code with src and has no dependencies. In double-double arithmetic with plain loops: the residual of each equation, exact
Hermitian symmetry, the gain, and stability of F by repeated squaring (of its Cayley transform for CARE) until a power has norm below 1/2. Each matrix is first divided by a power of 2
near its largest entry (linear equations), or the equation is scaled by powers of 2, which every entry must survive exactly (Riccati). In the linear equations the residual is measured by || |A| |X| || + || |X| |B| || + ||C||,
or || |A| |X| |B| || + ||X|| + ||C||. What underflows after that is of the order of 2^-1074 for each operation, times the other factors; so terms whose size is not above 1e-280 (Riccati: times the square of the largest of
1, ||A||, ||B|| and ||K|| as scaled) are refused, never passed. The same holds for the gain, except where every product in B^H X A + S^H (or B^H X E + S^H) has a factor 0. The rounding errors of the closed
loop, which can exceed the loop itself when A - B K cancels, are estimated entry by entry and carried through each squaring; a loop that they could make unstable is refused.

Correct answers are refused too: when the entries of one matrix, or the terms of the equation, are too far apart in size (some 2^900); when K underflowed; when K is 0 by cancellation (A = -1, B = 1, Q = 4, R = S = -2 has X = 2, K = 0);
when the closed loop is within about 2^-60 of the unit circle; and when the estimate of the rounding errors grows past the powers of a loop far from normal while they are squared. The last is the rule, not the exception,
for a CARE of moderate order with few inputs: for A standard normal / sqrt(n), B standard normal, Q = R = I and 1 to 3 inputs check/ refuses 3% of the answers at n = 8, 26% at 12, 48% at 16, 61% at 20, 88% at 25 and all at 30 and 40; none of the DAREs of this
family (`examples/refusals.rs`; RESULTS.md, "Before the merge"). Matrices of very different sizes (each times 1e-8 to 1e8) are refused in 7% of the CAREs of order 2 and 4. Such a refusal says nothing against the answer. K is compared with the gain of the X given; where that X was rounded from a sum of two numbers, a right K can be refused. The estimates of rounding are not proved bounds, and a small residual says little about the error of an ill-conditioned problem.
check/examples/fuzz.rs tries random diagonal equations with entries of 2^-1000 to 2^1000 (RESULTS.md).

## Differences from SciPy 1.18.1 (bench/probe_scipy.py)

- Linear equations singular to working precision: we return `Singular`. SciPy's `solve_sylvester` returns numbers without a warning (for A = B = 0: 2.5e291);
  `solve_continuous_lyapunov` returns numbers with a RuntimeWarning; `solve_discrete_lyapunov` raises (`direct`) or, by `bilinear`, returns numbers with a warning or raises.
- A closed loop exactly on the boundary (A = 0, B = R = 1, Q = 0): SciPy returns X = 0, which does not stabilize; we refuse.
- We refuse some Riccati equations for which SciPy's answer is right to 6 digits or better (37 of 8,400 in the stress run). In 6,536 of the 6,718 answers with a reference
  our error was smaller than SciPy's, or SciPy gave no answer.

## Known weaknesses

- CARE: `NoStabilizingSolution` and `NotCertified` can also mean that the first approximation, from the Hamiltonian's Schur form, was too poor. With A, B, Q and R each scaled at random by 1e-8 to 1e8, 33 of 2,400
  equations were refused though SciPy's answer was right to 6 digits; X had a condition number of at least 1e6 in each of them (RESULTS.md, "Scales").
- An input that reaches no state but has a very small weight in R (1e-290 beside 1) can make `gain_error` so large that the equation is refused, though the exact gain of that input is 0.
- `NoStabilizingSolution` for DARE can mean that doubling broke down for all five values of tau, or that its result, a matrix of f64, does not stabilize, though a solution exists: this is so
  for A with several eigenvalues far outside the unit circle and few inputs, where X can have eigenvalues from 1 to 1e20 and more. With Q = R = I: 59 of 200 equations with a standard normal A of order 15 and one input
  (none up to order 12, none with two inputs up to order 20). With integers up to z in A it begins at small orders: with one input 78% at n = 4, z = 300, 25% at n = 6, z = 30, and **all** at n = 10, z = 10. In 143 such refused cases that were
  compared, SciPy raised or its X was wrong by more than 1e-6, but its gain still stabilized in 50 (RESULTS.md, "Unstable A").
- An equation with X = 0 exactly, though Q or S is not 0, is refused (`Inaccurate`, infinite), since `error_bound` is relative to ||X||: CARE A = -2, B = Q = R = S = 1 has X = 0, K = 1. This is the case Q = S R^-1 S^H
  with a stable A - B R^-1 S^H (Kalman filters in innovations form); SciPy answers these. If Q is that product *rounded* to f64, the equation has a tiny X of the size of the rounding errors, and it is answered: 400 of 400, against 0 of 400
  with an exact Q (`bench/points.py zero`).
- DARE with one state and |A| from 1e13 on is refused, also where SciPy's X is good to all digits (A = 1e13, B = 1e6, Q = 6e15, R = 5e-26: error 1e-27); up to 1e12 it is answered (`bench/points.py large`, two families).
- `balance: false` with states of very different sizes: with states scaled at random by 1e-6 to 1e6, 54 of 200 CAREs and 66 of 200 DAREs were refused; with `balance: true` none was, and SciPy agreed with these answers (`bench/points.py graded`).
- DARE with the rows of a random A scaled at random by 1e-6 to 1e6 is refused often: 28% in RESULTS.md (`scaled dare`), 39% (157 of 400) with orders 1 to 10 and 1 to 4 inputs (`bench/points.py rows`).
- The linear equations are up to 5.9 times slower than SciPy in the times measured (complex `dlyap`, n = 300); `rcond` and refinement are part of that cost (not profiled).
- Linear equations whose entries are spread over tens of binary orders: balancing changes the condition. `rcond` can be far larger than that of the equation as given (an earlier version: up to 2e44 times). The perturbation of step 1 is one sample, not
  a bound: errors up to about 1e-5 are accepted there, and a larger one is not excluded. The worst seen was 1.0e-5 (9.96e-6, a Lyapunov equation in a reviewer's run).
- `error_bound` can be far above the error when the states are scaled very differently; such answers are now refused where the bound exceeds 1e-3.
- The closed-loop eigenvalues have no error estimate, and are not as good as X and K where the loop is far from normal: off by up to 1e-6 in tests/round4.rs, and, computed from the K returned, by up to 0.03
  (in modulus) in 200 DAREs with integers up to 9 in A, orders 3 to 6, one input (`bench/points.py loop`).
- Cancelling: products are cut into groups of columns of about 2^24 multiplications of real numbers (at least 8 columns), with a poll before each.
