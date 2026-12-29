# la.subspace: angles between subspaces, and the polar decomposition

Dense matrices of doubles, real or complex, any shape, 0 rows or columns included. Rust, no unsafe, no threads; std and `engine/nd`'s matrix product
only. eps = 2^-52, u = 2^-53, |.| the 2-norm, |.|_F the Frobenius norm, s_1 >= s_2 >= ... the singular values.

**Not here** (rounds 1 and 2 had them): null spaces, `orth`, ranks, pseudoinverses, and ranks for least squares. They are answers about a rank, and singular values near a tolerance don't settle one.
The angles need *some* dimension for each matrix all the same. It is counted by SciPy's rule, stated as a convention, and each answer says how near the count was to another one ("Dependent columns", below). The polar decomposition decides nothing about a rank.

## What is new here, and what is la.svd-dense's
| part | from |
|---|---|
| `principal_angles`, `Angles` (distances), `polar`, `more::*`: `src/angles.rs`, `polar.rs`, `inverse.rs`, `more.rs` | this pack |
| the SVD, the QR factorization, sums and products | the pack **linear-svd-dense** (la.svd-dense), through its hidden module `parts`; its SPEC.md is the authority |

`lib.rs` exports its `svd`, `singular_values`, `bidiagonal_svd` and `conj_transpose` too.

## Interface
| function | result |
|---|---|
| `principal_angles(a, b, span, cancel)` | `Angles { theta, dim_a, dim_b, margin }`: min(dim_a, dim_b) angles in [0, pi/2], descending |
| `Angles::largest, gap, chordal, geodesic` | see Distances |
| `polar(a, side, how, cancel)` | `Polar { u, p, rcond, fallback, steps }` |
| `more::scipy_subspace_angles, matlab_subspace, scipy_polar` | the front ends' conventions, below |

**Errors are values** (`SvdError`): `NotFinite` (a NaN or an infinity in the data), `Shape` (different numbers of rows), `TooLarge` (an array refused by the allocator, or one of more bytes than an array can have; there is no other limit), `Cancelled`, `NoConvergence` (a factor of the SVD that isn't finite, or QR iteration at its limit; not seen).
`Empty` and `Range` are other functions' of la.svd-dense.

**Cancelling.** `cancel` is called as in la.svd-dense, and in Newton's iteration for each block of 48 columns of the three stages of an inverse and of Cholesky's factorization; once per 16 columns when P is made Hermitian. Not asked inside simple passes over a
matrix (scaling, transposing, norms): for a P of 1 GiB a review saw 1.3 s of silence.

## Principal angles
For subspaces X, Y of dimensions p, q: theta_k, k = 1..min(p, q), with cos theta_k the singular values of Q^H W for orthonormal bases Q, W.
At least max(0, p + q - m) of them are 0. The order is SciPy's, **descending**.

**Which subspace a matrix stands for** (`Span`): that of the directions that count,
| | what counts |
|---|---|
| `Scipy` | singular values over max(m, n) eps s_1, the rule of `scipy.linalg.subspace_angles` (through its `orth`) |
| `Columns` | the same rule after each column was multiplied by a power of two that brings its largest part to [1, 2) |

If all n columns count it is their span; if r < n do, the span of the first r left singular vectors.

**Dependent columns: what is promised, and what isn't.** The columns need not be orthonormal, nor independent, nor of like length. But:
- *The rule is applied to computed singular values. It is a convention, not a proof of a rank.* For columns that are exactly dependent, the values that should be 0 come out as rounding errors, usually well under the tolerance, but nothing proves that they do: among 4 million complex 2 x 2 matrices of rank 1 with integer factors
  three were counted as rank 2 (the same rule on NumPy's singular values: 13), for example [[7+9i, -9+5i], [-98+4i, 10-88i]] (RESULTS.md).
- *A true small value near the tolerance can be counted either way*, here and in SciPy, and then every angle changes: the columns of [[c, c], [c, c + 6]], c = 2.8e15, are independent, with s_2 at 1.2 times the tolerance. If s_2 counts, the angle to (1, -1) is 0, if not, pi/2.
- **`margin` says so.** It is the least factor, over or under, between a computed singular value and its matrix's tolerance, over both matrices; infinite if there is no singular value but 0. For a value far under the tolerance it is only the size of rounding noise (2.2e15 where the exact factor is 22). Every wrong count seen had a margin under 1.4: those three, and 205 of 15000 matrices built to lie near the tolerance. Take anything under about 4 as "the dimension may be a matter of rounding".
  `scipy_subspace_angles` and `matlab_subspace` return only what their models do, so use `principal_angles` where it matters.
- *Short columns.* By `Scipy`'s rule a column that is tiny beside another one may count as nothing, and the margin doesn't warn, for it is far under: [1 0; 0 1e-20; 0 0] is a line. `Columns` calls it a plane; it is for bases whose columns' lengths mean nothing. (No front end does that.)

**Method.** (1) Bases. If n <= m and all n singular values of R in A = Q R are over 4 m eps s_1, the basis is Householder's Q. Otherwise A's own singular values are counted; if fewer than n count, the basis is their left singular vectors, and if all n do, Q after all.
(For n > m it is always the singular vectors.) (2) With p >= q: C = Q^H W and S = W - Q C; the singular values of C are the cosines and those of S the sines (Bjorck and Golub 1973, theorem 1 and equation 13).
(3) theta = atan2(sine, cosine), the largest sine with the least cosine.

**Accuracy, given the bases: proved but for the constant.** Let the computed cosines and sines, in order, be within delta < 1/2 of the exact ones for some orthonormal bases near the computed Q and W. By Weyl's inequality that holds with
delta = c u, c a modest polynomial in m, p and q from the rounding of two products and two SVDs; it is not computed here. Then each angle is wrong by at most **arcsin(sqrt 2 delta)**, and the rounding of atan2, *at every angle*, small, large or
between. Proof: (cos theta, sin theta) is a unit vector; the computed pair is within sqrt 2 delta of it; a vector within d < 1 of a unit vector makes an angle of at most arcsin d with it. (The last sort cannot increase the largest error.) []

**Accuracy, given the matrices.** If X' is another subspace of X's dimension, at the largest angle t < pi/2 to X, then **|theta_k(X', Y) - theta_k(X, Y)| <= t for every k**, for any dimension of Y. Proof: let p <= q. The
squared sines are the eigenvalues of the form x^H (I - P_Y) x on X, so by Courant and Fischer theta_k (ascending) is the least, over k-dimensional subspaces Z of X, of the largest angle between an x in Z and Y. The projection onto X' is injective on X (t < pi/2),
so it maps Z to a k-dimensional subspace, and turns each x by at most t; angles between lines satisfy the triangle inequality. Hence theta_k(X') <= theta_k(X) + t, and the reverse by symmetry. If p > q take
subspaces of Y: the angle between y and X' is at most the one between y and X plus t. []
- *By QR* (n <= m and every column counts): Q spans the columns of A + E with |e_j| <= c u |a_j| (Householder's QR factorization is backward stable by columns: Higham 2002, theorem 19.4). So for every positive diagonal D
  sin t <= |E D| / (s_min(A D) - |E D|): the error is about **c u kappa'(A)**, kappa'(A) = min over D of kappa(A D), Bjorck and Golub's remark (section 4). *Columns' lengths don't matter*, once all are counted.
- *By singular vectors* (some direction was dropped, or n > m): about c u s_1 / (s_r - s_{r+1}), by Wedin's theorem, which is quoted and not proved here.

The angles' own condition is of this size (Bjorck and Golub, equation 22), so for ill-conditioned columns more isn't possible from the doubles given. **Not promised:** relative accuracy of tiny angles, or of the distance to pi/2. The error is absolute: what is under about
u (kappa'(A) + kappa'(B)) is noise, and equal subspaces given by other columns have angles near 1e-16 and not 0.

**Edges.** A zero matrix or one without columns stands for {0}: no angles. No rows: no angles. A vector is a matrix with one column. Any scale, also norms over the largest double and subnormal entries: multiplying A or B by a power of two that keeps every entry normal
changes no bit of the angles.

**Distances.** `gap` = |P_X - P_Y|, the orthogonal projectors' distance: sin theta_1 for equal dimensions, 1 for different ones (Golub and Van Loan). `chordal` = (sum sin^2 theta)^(1/2), for equal dimensions |P_X - P_Y|_F / sqrt 2.
`geodesic` = (sum theta^2)^(1/2). For different dimensions the last two aren't metrics: they are 0 if one space contains the other. `largest` is 0 without angles.

## The polar decomposition
`Right`: A = U P, P = (A^H A)^(1/2), n x n. `Left`: A = P U, P = (A A^H)^(1/2), m x m. U is m x n, **the same for both sides**, with orthonormal columns for m >= n and orthonormal rows for m <= n. With A = W S V^H (thin): U = W V^H,
P = V S V^H or W S W^H. These are SciPy's conventions. P is always unique, and well determined: |P(A + E) - P(A)|_F <= sqrt 2 |E|_F (known; quoted, not proved here). **U is unique exactly if A has rank min(m, n)**.

**`rcond`** is s_min / s_1 as computed, s_min the least of the min(m, n) singular values: 0 for A = 0, 1 for an empty A. When Newton's iteration answered it is a lower bound of that, 1 / (its bound of the condition number), too low by at most a factor 2 min(m, n), and rounding.
(|X|_1 and |X|_inf are at most sqrt k |X| for k columns, and |re| + |im| at most sqrt 2 the modulus.) The error of U grows like max(m, n) eps / rcond. **It is a number and not a decision:** whether A "has" full rank is the caller's question.

**If A is rank deficient**, exactly or nearly, U = W V^H with whatever vectors the SVD gave for the small values: still orthonormal columns or rows and A = U P, but U on the null space of P is arbitrary: **it does not agree with SciPy's in general** (RESULTS.md). On the range of P it is right: U P = A.
For A = 0: P = 0 and U = the identity's first columns or rows, as SciPy's.

**P** is exactly Hermitian, with a real diagonal: (P + P^H) / 2 is formed last. An eigenvalue that should be 0 can come out negative by rounding; `check/` proves for the answers it is given that none is under -20 (max(m, n) + 4) eps |A|_F; that
is tested, not promised.

**`How::Svd`** (what `scipy_polar` uses): any matrix. **`How::Newton`**: X := (g X + X^-H / g) / 2 on A, or on R of A = Q R (A^H if m < n), with Higham's scaling
g = (|X^-1|_1 |X^-1|_inf / (|X|_1 |X|_inf))^(1/4), and g = 1 once a step was shorter than 0.01 (Higham 1986, algorithm Polar; complex moduli are replaced by |re| + |im|). It stops after an unscaled step of length d <= 1e-8 in |.|_F: the error is then under about
d^2 / 2 and rounding (his equation 3.8). At most 30 steps; at most 10 were seen.
- **The SVD answers instead, and `fallback` is set,** if A is nearly singular: the bound (|A|_1 |A|_inf |A^-1|_1 |A^-1|_inf)^(1/2) >= kappa(A) (of R for m != n) is over min(1e12, 1 / (2 max(m, n) eps)), the second being less from 2252 rows or columns on; or a pivot is 0, or something isn't finite, or the 30 steps are over; or if the answer fails the test below. A = 0 goes to the SVD without the flag.
- **An answer of Newton's own has passed a test** (his section 4, conditions 4.1), in ordinary double arithmetic, with t = 20 (max(m, n) + 4) eps: |X^H X - I|_F <= t; the skew part of X^H B at most t |B|_F, for B = A or A^H, the one with rows >= columns; Cholesky's factorization
  of the Hermitian part H exists; for m != n also |B - X H|_F <= t |B|_F.
- It is stable in theory if the inverses are (Nakatsukasa and Higham 2012, section 6.1). Its residuals are often smaller than the SVD's. **It is slower** (RESULTS.md).

**Certificate** (`check/`). For m x n A, U and P (right side; the left one is A^H = U^H P) let, relative to |A|_F, rho = |A - U P|_F and beta = |P - U^H A|_F; omega = |U^H U - I|_F (U U^H for m < n), under 1; and let P be Hermitian with no eigenvalue under -tau |A|_F.
Then (U, P) is near an **exact polar decomposition of a matrix B near A**: B = Q P0 with |A - B|_F <= [rho + omega (1 + omega + beta) + 2 (beta + omega) + sqrt(n) tau] |A|_F, |U - Q| <= omega and |P - P0|_F <= [2 (beta + omega) + sqrt(n) tau] |A|_F.
*Proof.* Let U = Q K (K Q for m < n) be U's own polar decomposition, |K - I| <= |K^2 - I| <= omega. Let P+ be P without its negative eigenvalues, |P - P+|_F <= sqrt(n) tau |A|_F; E = Q^H Q (the identity for m >= n) and P0 = E P+ E. P0 is semidefinite, and
(Q P0)^H Q P0 = P0 E P0 = P0^2, so Q P0 is B's polar decomposition. (I - E) P = (I - E)(P - Q^H A) is at most (beta + omega) |A|_F, so |P - E P E|_F is at most twice that. Last, A - Q P0 = (A - U P) + (U - Q) P + Q (P - P0), and |P|_F <= (1 + omega + beta) |A|_F. []

**Scale.** A is scaled by a power of two first, so U doesn't depend on A's size (bit for bit, for powers of two that keep the entries normal). An entry of P over the largest double is infinite, a subnormal one is rounded. Zero, empty: SciPy's shapes; P is 0.

## Front ends
| | SciPy 1.18.1 | MATLAB (documentation) | NumPy, R |
|---|---|---|---|
| angles | `scipy_subspace_angles`: all, descending; dimensions by max(m, n) eps s_1 | `matlab_subspace`: one number, the largest angle; dimensions counted by SciPy's tolerance | none (R's `cancor` gives cosines of centred data) |
| ... spaces of different dimension | min(p, q) angles | allowed; one angle | |
| ... a zero matrix | no angles | 0 (inferred) | |
| ... other numbers of rows; NaN, inf | ValueError: `Shape`, `NotFinite` | an error (inferred) | |
| polar | `scipy_polar(a, side)` | none built in | none |

SciPy refuses arrays of one dimension in both functions; here a vector is a matrix with one column, and refusing is the front end's business.

*MATLAB: stated on its page* that `subspace` gives the angle between the spaces of the columns, that their sizes can differ, that for unit vectors it is acos(abs(A'*B)), and the example hadamard(8), columns 2:4 and 5:8: pi/2.
*Inferred:* that for more dimensions the angle is the largest principal one (SciPy's documentation says "for equivalence with MATLAB and Octave behavior, use angles[0]"), and 0 for a zero matrix. The page states no tolerance for dependent columns, so ours may count another dimension than MATLAB. MATLAB was not run.

## Deviations from the references
1. **Mixed angles.** If the angles lie on both sides of pi/4, `scipy.linalg.subspace_angles` 1.18.1 takes arcsin or arccos for the wrong ones: its choice is made by the cosines in descending order, the angles are in the other order. So a small angle beside a large one loses up to half its digits:
   span(e1, e2) against span(cos a e1 + sin a e3, cos b e2 + sin b e4), a = 1e-10, b = 1.2, gives [1.2, **0**]; here [1.2, 1.000000e-10]. a = 1e-10, b = 0.7 is right in both. Ours has no such choice; the proof is above.
2. **Columns of different lengths**, all of them counted: our error goes with kappa'(A), if there are at least as many rows as columns. SciPy's does too for m >= 11 n / 6 or so, where its SVD starts with a QR factorization, but not below: with one or two columns fewer than rows, of lengths over nine
   decades, against a line, it was off by up to 6.6e-8, ours by 2.3e-15 (`tools/stretched.py`).
3. **Norms over the largest double.** For [[1.5e308, 1.5e308], [1.5e308, -1.5e308], [0, 0]] SciPy finds no space, hence no angles; here a plane. `polar` of the square part: SciPy's P is NaN, ours infinite on the diagonal; U is right in both.
4. **P is exactly Hermitian**; SciPy's is so up to rounding.
5. **Counts near the tolerance** can differ from SciPy's: both round there ("Dependent columns", above).

## Cost
Real, m >= n: angles about 4 m n^2 for each basis, 4 m p q for C and S and their singular values. Polar: an SVD and two products; Newton: about 7 n^3 / 3 operations a step (LU, two triangular stages) and three products or so. Complex: four times that. Memory: a few arrays of A's and P's size.

## Open
Ranks, pseudoinverses, `orth` and null spaces (above); a caller's own dimension or tolerance for the angles. QDWH, the inverse-free iteration of the handed-over specification (nu.la-polar), is not here: Newton and the SVD are. Principal vectors; angles in another scalar product (Knyazev and Argentati's subject); a partial isometry as U for singular A; relative accuracy for tiny angles;
single precision; speed (RESULTS.md). Everything open in la.svd-dense.
