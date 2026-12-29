# nu.la-strong-rrqr-id: strong rank-revealing QR, interpolative and CUR decompositions

A is a dense m x n matrix of doubles, real or complex, any shape. Rust, no unsafe, no threads; std and `engine/nd`'s matrix product only. u = 2^-53; F is the Frobenius norm;
sigma_1 >= sigma_2 >= ... are singular values. J is a list of k columns, I one of k rows.

## What is computed
| function | result |
|---|---|
| `strong_rrqr(a, pick, options, cancel)` | A P = Q [[R11, R12], [0, R22]]: P a permutation, Q unitary (m x m, `q`, `apply_q`), R11 k x k upper triangular, R22 a full (m - k) x (n - k) matrix; and T = R11^-1 R12 |
| `interp` | the interpolative decomposition (ID): `idx`, a permutation whose first k entries are J, and T (k x (n - k)) with A[:, idx[k..]] ~ A[:, J] T |
| `interp_rows` | the same by rows, through A^H: A[idx[k..], :] ~ S A[I, :] |
| `skeleton` | two-sided: A[rows, :][:, cols] ~ [I; S] A[I, J] [I, T], columns first, then rows from the chosen columns |
| `cur` | A ~ C U R, C = A[:, J], R = A[I, :], U = C^+ A R^+ |
| `interp_random` | the ID from a random sketch, with a seed |
| `front::scipy_*` | below |

**k** is asked for in one of three ways (`Pick`):

| | k | 0 | infinity | negative, NaN |
|---|---|---|---|---|
| `Rank(k)` | k, 0 <= k <= min(m, n); over that: error `Rank` | no column | - | - |
| `Tol(eps)` | the first k at which QR with column pivoting has \|\|R22\|\|_F <= eps \|\|A\|\|_F; then "Tolerance", below | until nothing at all is left: usually min(m, n), since rounding errors count | like every eps >= 1: k = 0 | error `Tolerance` |
| `Diagonal(eps)` | SciPy's rule: the leading k with \|R_kk\| > eps \|R_11\| in QR with column pivoting | the same | the same | error `Tolerance` |

The tolerances are relative to A: `Tol` to its Frobenius norm, `Diagonal` to its longest column. **`Diagonal` is not a bound on the error**: diag(1, 0.04 eight times) at 0.05 has k = 1 and an error of 0.112 ||A||_F.

**Which tolerance.** eps has no default. For the rank of a matrix that is exact but for rounding, eps = max(m, n) 2^-52 did well: 198,826 random integer matrices from 2 x 2 to 5 x 5 and tall ones up to 405 x 5, compared with exact ranks, gave the right k each time, with `Tol` and with `Diagonal`. At 2^-52
itself k was too large for 3 to 4 percent of the tall ones with `Tol` and 8 percent with `Diagonal`; at 2^-50 still for up to 0.13 percent. (NumPy's `matrix_rank` has the same factor, but times the largest singular value.) **Columns of very different size:** a column under eps ||A||_F counts as nothing. With the same matrices' columns times random
powers of two from 2^-40 to 2^40, k was under the exact rank for 15 percent of the small and 27 percent of the tall ones, about as often as NumPy's, and never over it. If a small column means as much as a large one, bring the columns to one length first. `Rank(k)` with k the exact rank gave k columns each time.

**f** (`Options::f`, default 2) is at least 1, or it is the error `Factor`. Infinity means QR with column pivoting and no interchange.

**The method** (Gu and Eisenstat 1996, algorithm 4). QR with column pivoting gives k and a start. With W = R11^-1 R12, r_i the 2-norm of row i of R11^-1 and c_j that of column j of R22, let
rho_ij = (|W_ij|^2 + r_i^2 c_j^2)^(1/2). While the largest rho_ij is over f (1 + 2^-34), columns i and k + j are interchanged; of equal values the smallest i, then j is taken. The column that comes in becomes the last of R11, those after i move up by one. So J is in
pivot order, with later arrivals at the end.

**Tolerance.** An interchange can make ||R22||_F larger. If it is then over eps ||A||_F, R22's longest column is taken too (k + 1), and the interchanges go on. The k returned meets the tolerance by the computed ||R22||_F. `Quality::k_pivoted` is the k before that. It is the least k along
the path that the pivoting took, not the least k for which some choice of columns would do.

**Fewer columns than asked.** `Rank(k)` returns fewer if nothing is left after fewer: the rest was computed as 0, or no column of it is over 2^-900 when A's largest entry is scaled to 2^900. That A has a smaller rank is *not* proved by it: A is then within rounding (c u ||A||) of a matrix of that rank.
Rows of very different size do it: with the 8 rows of a random matrix times 2^-379, ..., 2^221, 2^320, smallest first, k was 4 to 6; with the largest first it was 8. In the other direction, a matrix of rank r with rounding errors in it does **not** stop at r: the columns past r are chosen by rounding errors, T is still bounded by f, and
`Quality::sigma_low` is then near u ||A||. `skeleton` goes down to the number of rows found if that is smaller, and does the columns again; `cur` returns a U that isn't square.

**What comes with a result** (`Quality`, of the factorization that chose the columns; `Error`, of the decomposition):
- `strong`, `rho` (the largest rho_ij), `swaps` (the interchanges made, also those taken back, 4 below); `g` = (1 + f^2 k (n - k))^(1/2), with rho for f if not `strong`; `g_measured`, the same with sum rho_ij^2 for f^2 k (n - k).
- `rest_fro`, `rest_rel`: ||R22||_F and that over ||A||_F. `sigma_low` = 1 / ||R11^-1||_F <= sigma_k(R11) <= sigma_k(A); infinite for k = 0.
- `Error::fro`, `rel`: the norm of A minus what the returned factors give, computed from A and those factors, never from R22. **For `Cur::error` it is not under the true norm**, whatever U is, but for one or two last roundings (relative 1e-14; `fro` under 2^-1022 is rounded to a multiple of 2^-1074, `rel` is not affected); `Cur::projection_error` is formed in plain doubles and can be off by a few u ||A||_F; for the others it can be under it by 2^-24 ||A||_F at most, and is far closer as a rule ("The error's own rounding"). `fro` (and `rest_fro`) is infinite where it is over the largest double; `rel` is right then too.
- `rest_norm_estimate`, `norm_estimate`: **estimates** of a 2-norm by 6 steps of the power method (start: fixed seed). At most the 2-norm but for rounding, at least the longest column. Not bounds; the Frobenius norm beside them is an upper bound but for its rounding.

**Errors are values** (`RqError`): `Shape`, `NotFinite` (a NaN or an infinity in A), `Tolerance`, `Rank`, `Factor`, `Index`, `TooLarge` (an array over 2^31 - 2 elements, what 32-bit indices can name and up to where the bound on a norm's rounding is counted, refused before it is allocated, or the allocator's refusal; m + n over 2^31 - 50 is refused at once), `Cancelled`, `Overflow` (an entry of R, U or `apply_q`'s
answer is over the largest double; or T is, which needs f = infinity, or an interchange that didn't help, 4 below; or the difference between A and the product of the factors is over about 2^700 ||A||), `Range` (below). The arguments f, k and eps are looked at before the matrix, also for an empty or zero one. A = 0: k = 0, whatever was asked in range. m = 0 or n = 0: k = 0 (but `TooLarge` if n is over 2^31 - 2 and the result has a list of all columns, or m is and it has one of all rows; `cur` counts as having both. The limit on m + n above is for matrices with entries).

**Cancelling.** `cancel` is asked at each column of the pivoting, at least once for each interchange, and inside passes over a matrix and matrix products (about every 2^22 entries, or 2^26 operations or 24 columns of a product). It is also asked about every 2^22 elements while a long array is zeroed. Not asked: in the last look
at T and U for numbers that aren't finite, in passes over vectors of length m or n, in the norms of R11^-1's rows, and in the functions that only copy (`r11`, `r12`, `r22`, `scipy_reconstruct_interp_matrix`, `scipy_reconstruct_skel_matrix`, `Mat::from_row_major`). The longest time between two questions that was measured is 4.1 s (`interp`, one row of nearly 2^27 entries, load 20 on 16 cores); at 11585 x 11585 it was 0.5 s.

**Range.** A is scaled by one power of two, its largest part to [2^900, 2^901). So multiplying A by a power of two changes neither the columns nor T, bit for bit, while entries stay normal. Columns of very different size count at their own size: diag(1, 1e200, 1e-200) has k = 3 for `Tol(0)`.
What is under 2^-1922 of the largest entry loses digits or is lost. If the factorization ends early (above), A has a part that isn't 0 and is under 2^-1800 of the largest, and the question depended on it (`Rank(k)` not reached, or a tolerance of 0), the answer is `Err(Range)` and not a rank:
diag(1e300, 1, 1e-300) with `Rank(3)`. `Rank(2)` is answered there, with R22 = 0 in place of 1e-300. The test looks at A's entries: a remainder that is so small only as a product counts as 0. (It can be an error without need, when the small part is in a column already chosen.) An entry of T under 2^-1074 becomes 0, also for the entries above it that are computed from it: `strong` and rho are about the T returned, with those zeros. The error of `cur`, and that of the others where it is formed a second time, is formed 2^600 lower: entries of A under 2^-1374 of the largest count as 0 in that one number.

**Cost** (real; complex about 4 times). Pivoted QR: 4 m n k - 2 k^2 (m + n) + 4 k^3 / 3 operations. W and R11^-1: k^2 (n - k) + k^3 / 3. An interchange: at most about 6 (m - k)(n - k) + 16 k (n - k) + 14 k^2, the search included. **This is O(m n), not the O((m + n) k) of the entry's text**: R22 is a full matrix that a reflector
changes; Gu and Eisenstat count 3 k (2n - k) + 4 m (n - k) + k^2 + 2 k (n - k) (their 4.4). Every 32 interchanges W and R11^-1 are computed anew. The error of an ID: 2 m k (n - k) more. **The error of `cur` can cost more than all the rest**: where 2^10 times the bound on rounding is over the error (exact low rank, k past the gap, but also a matrix with noise of 1e-8 at k = 100) both products are formed again in pairs of doubles, about 25 operations for each multiplication and addition: there `cur` took 2 to 2.4 times as long as with the matrix product alone (RESULTS.md, "Round 3"), and 3000 x 3000 with k = 2999 more than 4 times as long. Memory: `strong_rrqr` a copy of A, W, k^2 twice, 2 n x 48 at most and m + k for each interchange (kept for Q); `interp` two or three copies of A at a time, `cur` four or so, and `cur` and `skeleton` up to seven arrays of m x k doubles (twice that if complex) while the error is formed. With k near n `cur` takes about 20 times A. Vectors of length m or n come on top, about 10 at most: for a single row or column `interp` took 12 times A, `skeleton` up to 13 and `cur` up to 14 times. Before an interchange whose pivot will be at most 2^-40 of A's largest entry, R11, R12 and R22 are copied.

## What is proved, in exact arithmetic
Let rho_ij <= f for all i, j (that is what `strong` says, with f (1 + 2^-34) for f and in rounded arithmetic).

1. **An interchange multiplies |det R11| by rho_ij** (Gu and Eisenstat, lemma 3.1). *Proof.* |det R11| is the volume of the chosen columns, and an interchange changes the distance of one of them to the span S of the others: from 1 / r_i, for a_i, to that of a_{k+j}. The latter's part outside
   the span of all chosen columns has the length c_j; its part along the direction of a_i orthogonal to S has the length |W_ij| / r_i. So the ratio is (|W_ij|^2 / r_i^2 + c_j^2)^(1/2) r_i. []
2. **|T_ij| <= f**, since |T_ij| = |W_ij| <= rho_ij.
3. **sigma_i(A) / g <= sigma_i(R11) <= sigma_i(A) for i <= k, and sigma_{k+j}(A) <= sigma_j(R22) <= g sigma_{k+j}(A)**, g = (1 + f^2 k (n - k))^(1/2) (their theorem 3.2). *Proof.* The outer two are interlacing. Let R22 not be 0 and a = ||R22||_2 / sigma_k(R11). R = diag(R11, R22 / a) [[I, W], [0, a I]], and the k largest
   singular values of the first factor are R11's, since ||R22 / a||_2 = sigma_k(R11). The second factor's norm squared is at most 1 + ||W||_2^2 + a^2 <= 1 + ||W||_F^2 + ||R11^-1||_F^2 ||R22||_F^2 = 1 + sum rho_ij^2 <= g^2. That gives the bound for R11. diag(a R11, R22) = R [[a I, -W], [0, I]] gives the one for R22 in the same way: its
   k largest are a R11's. If R22 = 0 the first is the same with a = 0, and the second is empty. [] The proof uses only sum rho_ij^2, so `g_measured` is as good as g. **For f = infinity g is infinite: column pivoting alone has no such bound** (it has one that grows like 2^k).
4. **The interchanges end.** Each multiplies |det R11| by more than f (1 + 2^-34) > 1, and there are finitely many choices. **With f > 1 there are at most log_f(k!) <= k log_f k of them**, whatever n is; for `Tol`, k is the last one, and all interchanges count. First `Rank(k)` and `Diagonal`. *Proof.* Let d_1, ..., d_k be the pivots' lengths |R_ii| of the pivoted QR, U_i the span of its first i pivot columns. Every column
   x of A has dist(x, U_i) <= d_{i+1} for i < k. Claim: any k vectors with this property have a volume of at most k! d_1 ... d_k. By induction. Write x_l = p_l + q_l with p_l in U_{k-1}, q_l orthogonal to it, so |q_l| <= d_k. The k vectors p_l lie in a space of dimension k - 1, so their wedge product is 0, and x_1 ^ ... ^ x_k =
   sum over l of p_1 ^ ... ^ p_{l-1} ^ q_l ^ x_{l+1} ^ ... ^ x_k. Each term's norm is at most d_k times the volume of k - 1 vectors among p's and x's; these have the property for k - 1, as dist(p_l, U_i) <= dist(x_l, U_i) for U_i within U_{k-1}. So it is at most d_k (k - 1)! d_1 ... d_{k-1}, and there are k terms. [] The start has the
   volume d_1 ... d_k, so no choice of k columns has more than k! times that. (Gu and Eisenstat have k log_f n^(1/2) for their algorithm 5, which interchanges at every k.) For f = 1 the same proof leaves only the 2^-34: about 2^34 ln k!, no useful number.
   `Tol` (this proof is the check reviewer's): let M_k be the largest volume of k columns, J the k chosen ones, c the longest distance of a column to their span, reached by the one that is added. Take any k + 1 columns x_l, with projections p_l on that span. The p_l are dependent, sum a_l p_l = 0, so |sum a_l x_l| <= c sum |a_l|, and the x_l
   with the largest |a_l| is at most (k + 1) c from the span of the others. So M_{k+1} <= (k + 1) c M_k, while the volume of J is multiplied by c: M / vol(J) grows by a factor of at most k + 1. It starts at k! at most, each interchange divides it by more than f, and it is never under 1. []
   **In doubles** an interchange can fail: where R11 is singular but for rounding errors, the pivot that comes in is a rounding error too, and need not have the size rho_ij / r_i. So the loop has a rule of its own. The computed |det R11| (the product of the |R_ii|) must grow by f^(1/2) at least, for f = 1 it must grow; otherwise the interchange has
   failed. After 10 failures (for each k) it stops, and `strong` is false unless rho is within the limit then. If it stops, for this reason or at `max_swaps`, and one has failed, the factorization is put back to what it was before the first failure, provided that the pivot expected there was at most 2^-40 of A's largest entry; only then was a copy made.
   *This ends, whatever the rounding errors:* between two failures the computed |det R11| only grows, and there are finitely many doubles; R11 can't come back to an earlier value without a failure. Without this, two columns
   were exchanged for each other until `max_swaps` (Kahan-like, 1400 x 1401, f = 2). Also, a pair found in the updated W is interchanged only if rho_ij, computed for it from R, is over the limit.
   How often `strong` was false: 6 of 2,000,000 small integer matrices of low rank with k = min(m, n), all 6 at f = 1 or 1.01 (in a reviewer's program one was at 1.1); 800,000 of them were at f = 1.5 and 2. And in Kahan-like matrices with k over 1000, where R11 has a pivot that is too small for a double beside the others: T is right there and over f.
   **The limit.** `max_swaps`, by default none: the interchanges end by themselves (above). If one is given and reached, `strong` is false, the factorization and T are right all the same, but T can be over f, and g is
   given with the rho there is. (`Overflow` instead, if T was over the largest double from the start and no interchange cured it.)
5. **The ID's error is that of R22**: A P - A[:, J] [I, T] = Q [[0, 0], [0, R22]]. So ||A - ID||_2 <= g sigma_{k+1}(A), and in the Frobenius norm g times the least possible for rank k. In the skeleton the rows add nothing: A[:, J] has rank k, so [I; S] A[I, J] is A[:, J] exactly.
6. **CUR.** U = C^+ A R^+ minimizes ||A - C U R||_F for these C, R. A - C U R = (I - C C^+) A + C C^+ A (I - R^+ R), two orthogonal parts, so ||A - C U R||_F^2 <= ||A - C C^+ A||_F^2 + ||A - A R^+ R||_F^2 <= (g_C^2 + g_R^2) sum_{i > k} sigma_i(A)^2, with the g of the two factorizations (3 and 5), if both have k columns.
   The rows are chosen by a strong RRQR factorization of A^H of their own, not of C^H: that is what makes g_R a bound here.

**Not claimed:** that J is the best choice of columns, or T the smallest possible; that `Tol`'s k is the least possible.

## What holds in doubles, and what is only measured
- **Checked on the numbers returned:** if `strong` is true, every rho_ij *as computed* from the R returned (not from the updated numbers of the loop) is at most f (1 + 2^-34), and T is that very W. So every |T_ij| returned is at most f (1 + 2^-34), but for the rounding of the modulus: a fact, not an estimate. The same for S.
- **Expected by the usual analysis, constants not computed:** A P + E = Q R with ||E column|| <= c u ||column||, c a modest polynomial in m and n plus the number of interchanges (R is changed only by reflectors and rotations; Higham, chapter 19). Tests hold each column to 8 (max(m, n) + 4) 2^-52. (That is a loose bound for tall A. Sums along a column are pairwise sums of blocks, with an error of (68 + log2(m / 256)) u or so times |a|^T |v|, so nothing drifts with the rows: for 100,000 rows in groups of equal ones a test holds the columns and Q's orthogonality to 60 u (20,000 rows in a plain `cargo test`), and they were at 26 u or less. Not covered: a matrix product of at most 2000 multiplications adds its terms one after the other, so an entry can be off by up to about 2000 u; CUR of 3 x 1500 equal numbers has an error of 247 u, of 3 x 1,000,000 one of 18 u. The error said is right in both.) T solves R11 T = R12 with a residual of c u |R11| |T| (Higham, theorem 8.5), so
  the ID's error differs from ||R22|| by c u k f ||A||, however ill conditioned R11 is.
- **Measured only:** the inequalities of 3 for the R returned. They were tested against singular values computed by `check/`, with an allowance of 8 (max(m, n) + 4) 2^-52 g ||A||. **Under about u g ||A|| they say nothing about A**: a singular value there is rounding error. That the rho_ij computed are near those of **the R returned**, in exact arithmetic: their relative error grows with the condition
  number of R11 after its rows are scaled to unit diagonal. This is not about A: a pivot under u times the norm of its own column is a rounding error, and neither rho nor `strong` then says anything about A. (A reviewer's 6 x 10 matrix, rows and columns times 2^-60 to 2^60, k = 5: `strong`, rho 0.70, that condition number 6.2; but for A in exact arithmetic and the same columns T has an entry of 16.0 and rho is 18.2. The error of the ID was 2.5e-39 ||A||_F.) That the number of interchanges stays under log_f(k!): tested on matrices that are not all but singular; where interchanges fail (4) it can be passed, by a small k and f near 1.
- **CUR is worse than the ID when k goes past what the gap allows.** U is of the size 1 / sigma_k, and C U R is computed with an error of up to about u ||C|| ||U|| ||R||, near u ||A|| (sigma_1 / sigma_k); the ID's rounding error is near u k f ||A||. On Hilbert's matrix (40 x 40): k = 10: ID 2.8e-9, CUR 3.8e-9 (relative to ||A||_F); k = 12: 2.0e-11 and 1.2e-7; k = 14: 4.4e-14 and 2.0e-5.
  `Cur::error` is that of the U returned, in whose sums rounding can't hide anything (next section); `projection_error`, computed without U, is what the columns and rows are worth (5.6e-14 for k = 14); `cond_c` and `cond_r` are ||R11||_F ||R11^-1||_F, at least the condition number and at most k times that, but for rounding. While u cond_c and u cond_r are well under the error you want, CUR is about as good as its projections; beyond, use the ID. With k past the rank U is made of rounding errors and C U R can be many times A: for a 5 x 5 integer matrix of rank 1, k = 5, the relative error is 7e44; for [[1, 3], [1, 3]], k = 2, it is 0.125, though C U R evaluated in doubles is A. `Cur::error` says so; `Tol(1e-12)` or so avoids it.
- **CUR can be no better than 0 where the chosen rows and columns meet badly:** [[0, 1], [1, 0]] with k = 1 gives column 0, row 0 and U = 0. That is within the bound of 6.
- **How U is computed:** C = Q_C R11 and R^H = Q_R R11' from the two factorizations; U = R11^-1 (Q_C^H A Q_R) R11'^-H by two triangular solves, no inverse and no normal equations. U's entries are about 1 / A's: for tiny A they can be over the range (`Overflow`), for A near 1e308 they lose digits (the error says so).

## The error's own rounding
E = A - X Y Z for the numbers returned: X = C, Y = U, Z = R for `cur`; [I; S], A[I, J], [I, T] for `skeleton`; for an ID two factors, A[:, J] and T. X is m x k, Y k x l, Z l x n (two factors: l = k). With |z| for |re z| + |im z|, entry by entry,

S = 2^(1/2) ||A||_F + sum over p of ||column p of |X| |Y| ||_2 ||row p of |Z| ||_2. So || |A| + |X| |Y| |Z| ||_F <= S.

**By the matrix product** (X Y, then A - (X Y) Z). Every term goes through at most k roundings in the first product and l + 1 in the second and the subtraction, in whatever order the sums are formed (complex: a real product with 2k and 2l). So each real part is off by at most (2k + 2l + 1) u times the same entry of |A| + |X| |Y| |Z|, to first order, and the norm of E
by at most 2^(1/2) times that: under **first = 4 (k + l + 4) u S**. What is left over, more than a quarter of it, covers the second order (k + l < 2^28) and the rounding of S.

**In pairs of doubles.** Each sum is kept as p + s: p by TwoSum and TwoProduct, whose errors q, r are exact and go into s (Ogita, Rump and Oishi's Dot2; the first two bounds are their (5.2) and proposition 5.5, with N for n and one more rounding for s' z), and the s of X Y is taken into the second product: s := s + ((q + r) + s' z). Let N = 2 max(k, l) + 2, at least 2 more than the number of terms. *First product.* sum (|q| + |r|) <= N u G for G the entry of |X| |Y|, each of these goes through at most N
roundings in s, so p + s is off by at most N^2 u^2 G (1.01 for the higher orders, here and below), and |s| <= 1.01 N u G. *Second product*, with H the entry of |A| + |X| |Y| |Z|: the numbers that go into s add up to at most 2.02 N u H and go through at most N + 1 roundings: under 2.6 N^2 u^2 H, as N >= 4; the error of the first product times z: 1.01 N^2 u^2 H. Together under 4 N^2 u^2 H for each real part, 2^(1/2) times that for the norm:
under **second = 8 N^2 u^2 S**. The rest covers the rounding of S and underflow: everything is held 2^600 lower than A, so that ||A|| is 2^300 or more, and what is lost under 2^-1074 stays, after the products with numbers up to 2^901, under 2^150 or so, against 2^197 at least for `second`. The splitting of TwoProduct needs numbers under 2^996; if one is larger the sum is a NaN and the answer `Overflow`.

**What is said.** The norm n computed from E's entries, divided by ||A||_F, is off by a factor of at most 1 + w, w = 160 u = 1.8e-14. For a square in a norm (`nrm2`) goes through at most 2 roundings, then 8 in its lane, 3 where the lanes are joined, 64 for the blocks of 64 terms and 19 for the halves (2^31 terms), 96 in all; the root halves that: 49 with its own. This happens twice for E, by columns and then over the columns,
and once for A; with the last rounding of E's entries, the division and the steps below that is under 156.
- `cur`: if first <= n / 1024, `fro` = n (1 + w) + first. Otherwise E is formed in pairs, and `fro` = n (1 + w) + second. So it is not under the true norm, and it is over it by about 2^-9 of it at most in the first case, by 2 w n + 2 second in the other. With both condition numbers so large that their product is over 1e30 or so, `second` can be thousands of times the true error; both then say that U is useless. If `fro` is, say, 1e-20 ||A||, that may be all `second`.
- `interp`, `interp_rows`, `interp_random`, `skeleton`: if first <= 2^-24 ||A||_F, `fro` = n, and nothing is added: it is off by at most first + w n, either way. For an ID, S <= (2^(1/2) + 2 f (k (n - k))^(1/2)) ||A||_F, so with f = 2 this is so whenever k (k (n - k))^(1/2) is under 1.5e7, and mostly far beyond. Otherwise, as with f = infinity and T over 1e6 or so, E is formed in pairs, and second is added as above.
- `norm_estimate` is computed from the same E, without the additions, so it can be over the 2-norm of the true E by `first` or `second`.
- For k = 0, E is A, and `fro` its computed norm, which can be under the true one by relative 1e-14.

That CUR's `error` isn't under the true one is tested against integers (`check/`'s `exact_difference`, no rounding): every 2 x 2 matrix of rank 1 with entries -5 to 5, and 29,000 others (with RRQR_FULL=1; about 2,800 of the others in a plain `cargo test`).

## The random version
`interp_random(a, pick, seed, ...)`: B = G A, G with l = k + 10 rows, entries uniform in [-1, 1) (complex: in the square) from splitmix64 started at `seed`. The strong RRQR of B gives J and T. T is bounded by f as above. **Everything in `quality` is about B, not A**; the bounds of 3 don't carry over to A, and no probability is claimed. `error` is recomputed with A. For `Rank(k)` nothing is tried again: where A has no low rank the error can be over ||A||_F (1.4 times it for 6000 x 6000 noise, k = 40), so look at it.
- `Tol(eps)`: l = 32, doubled until B's own rule is met with k + 10 <= l. Then `error.rel <= eps` is checked **with A**. If it fails, a smaller tolerance is used on B, up to 6 times; then A is factored. So a result from a sketch meets eps by the computed error, one from A by the computed ||R22||_F, as `interp`'s. k can be larger than `interp`'s.
- If l would be min(m, n) or more, and for `Diagonal`, A itself is factored: `sketch` is None and the result is `interp`'s.
- Same seed, same bits, on one machine (the matrix product's rounding depends on the processor's instructions, so another machine can differ in the last digits, and where columns tie, in J).

## scipy.linalg.interpolative (SciPy 1.18.1)
| call | function |
|---|---|
| `interp_decomp(A, eps_or_k, rand)` | `scipy_interp_decomp`; `k`, `idx`, `t` (= `proj`) |
| the same with `rand=False`, `idx` and `t` alone | `scipy_idx_proj`: the same bits, without forming the error, and without keeping the interchanges, which only Q needs |
| `reconstruct_interp_matrix(idx, proj)` | `scipy_reconstruct_interp_matrix` |
| `reconstruct_skel_matrix(A, k, idx)` | `scipy_reconstruct_skel_matrix` |
| `reconstruct_matrix_from_id(B, idx, proj)` | `scipy_reconstruct_matrix_from_id` |
| `estimate_rank(A, eps)` | `scipy_estimate_rank` |
| `estimate_spectral_norm(A, its)` | `scipy_estimate_spectral_norm`, for a matrix |
| `svd`, `id_to_svd` | not here: they need an SVD (la.svd-dense) |
| `estimate_spectral_norm_diff`, a `LinearOperator` as A | not here |

**The same:** indices from 0; `idx` has all n columns, chosen ones first; `proj` is k x (n - k), and column j of it belongs to column idx[k + j]; A[:, idx[:k]] @ proj ~ A[:, idx[k:]]. SciPy returns `idx, proj` for a rank and `k, idx, proj` for a tolerance. eps_or_k < 1 is a tolerance, from 1 on a rank with its fraction dropped (1.5 is 1).
**SciPy's tolerance** is documented as "relative error". Observed (`tools/probe_rule.py`, 400 of 400 matrices; `tools/compare.py`): k is the number of leading |R_kk| > eps |R_11| of QR with column pivoting, relative to the *longest column*, and equality doesn't count. So the front end uses `Diagonal`. It gave SciPy's k for 7989 of 8000 matrices; the other 11 are of Kahan's type (a reviewer found one with graded rows), where SciPy's |R_kk| have lost accuracy (RESULTS.md). A user who wants an error under eps ||A||_F should call `interp` with `Tol(eps)`.

| | SciPy | here | why |
|---|---|---|---|
| \|proj\| | not bounded (1.4e7 seen; Kahan's matrix) | at most 2 (1 + 2^-34) | the point of the strong factorization. Where column pivoting is good enough the columns are SciPy's, but for ties; where it isn't, others are chosen |
| k over min(m, n) | not checked: the answer for min(m, n), a line from DTRSM, or a crash (3 x 3: from k = 5 on) | error `Rank` | |
| eps < 0 | its absolute value is used (-1: k = 1, -0.5 as 0.5) | error `Tolerance` | |
| eps a NaN, infinite | ValueError, OverflowError | `Tolerance`, `Rank` | the same but for the text |
| A = 0 | k = 1, `proj` full of NaN | k = 0, `proj` 0 x n | no column is needed |
| Entries near 1e300 or 1e-300 | squares overflow or underflow, and the first column is taken though it isn't the longest: [[1,2,3],[3,4,9]] 1e-300, k = 1, gives proj (1.4, 3) | as at size 1: (0.33.., 0.47..) | |
| NaN or infinity in A | NaN in `proj`, 0, or IndexError | error `NotFinite` | |
| n = 0; integer A | ValueError | k = 0; integers are for the caller to convert | |
| m = 0, k = 1 | an empty `proj` | error `Rank` | there are no k independent columns |
| rand = True with eps | IndexError or ValueError for some matrices, diag(1, 0.05) at 0.05 among them; else k was from 4 under to 1 over the count, for 400 matrices (`tools/probe_rule.py`) | the deterministic answer | the rule needs R's diagonal, not the sketch's |
| `rng` | a Generator | `seed`, a number; other random numbers than SciPy's | |
| `estimate_rank` | from a sketch, "typically about 8 higher" (0 to 24 higher seen) | the exact count by the same rule | slower for a small rank |

`scipy.linalg.interpolative` in Sagebrush (`lib/_packs/leastsq_strong_rrqr_id.py`) calls these and adds: for a rank over A's own, `idx` and `proj` of the size asked for, the further columns with coefficients 0; a `LinearOperator`, whose matrix is formed
first (in `estimate_spectral_norm` its own products are used); NaN for the norm of a matrix with a NaN or an infinity, as SciPy; `rand` and `rng` are checked and not used, but for the start of `estimate_spectral_norm`: on 36 random matrices of six shapes, 200 x 200 to 1500 x 1000, SciPy's results with a rank were the same with `rand=True` as without it, and the sketch's
error was up to 3 times as large, for half the time.

MATLAB and R: this pack has no front end for them, and which of their functions could use it wasn't looked into. The indices are from 0.

## Small loops derived here
- **`rotation`.** Wanted: c >= 0 real and s with -conj(s) a + c b = 0, c^2 + |s|^2 = 1. With h = (|a|^2 + |b|^2)^(1/2) and w = a / |a|: c = |a| / h, s = w conj(b) / h, since -conj(w) b a / h + |a| b / h = 0; and c a + s b = w h. `turn` and `turn_back` are the products with this matrix and its adjoint, on neighbouring rows.
- **`solve_upper`, `inverse`.** R = [R1 B; 0 R2]: x2 = R2^-1 b2, then R1 x1 = b1 - B x2; the same within a block, column by column. The inverse solves for the columns of a diagonal matrix, and leaves out the rows under each block of columns, which are 0. (check/'s `substitute` is the first of these without blocks, x_i = (b_i - sum over l > i of r_il x_l) / r_ii.)
- **`fresh`.** R11 and R12 are first multiplied from the left by a diagonal matrix of powers of two that brings R11's diagonal to about 1. This changes neither W nor its rounding errors, but products with entries near 2^900 would overflow long before W does.
- **`stale`.** Row i of R11^-1 is y^H with R11^H y = e_i, a triangular system from the top down; W_ij = y^H R12 e_j.
- **`norm_estimate`.** For |x| = 1, |a x| <= ||a||_2; x := a^H a x / |a^H a x| makes |a x| no smaller. Hence a lower estimate.
- **`swap`'s updates** are derived in its comment.
- **`check/`'s `basis`.** v := v - Q (Q^H v), three times: each pass leaves of the part along Q only the rounding errors of the pass before.

- **`reach`, `row_norms` (`src/residual.rs`)**: S above, by its definition.
- **`exact_difference` (check/)**: numbers are integers times powers of two, so sums of products are whole multiples of one power of two; they are added as long integers in two's complement, schoolbook.

## Open
- The engine's module (wasm32) uses `engine/nd` without its AVX2 and without WebAssembly's SIMD: the largest part of the time of a large matrix is that product.
- CUR's error in pairs of doubles is formed column by column; blocks would make it faster.
- R22 is kept as a full matrix. An interchange in O((m + n) k) would need one that is not.
- Sorting the rows by size, for matrices whose rows are far apart (see "Fewer columns than asked").
- Sketches faster than G A; single precision; a sparse A or an operator.
