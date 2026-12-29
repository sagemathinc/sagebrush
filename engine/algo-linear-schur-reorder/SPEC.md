# la.schur-reorder: reordering Schur forms, eigenvalue clusters, invariant subspaces

## What is computed
Given A = Q T Q^H with Q unitary and T a Schur form, a unitary W and the Schur form T' = W^H T W in which chosen eigenvalues stand first, or clusters stand in descending order; Q' = Q W.
The first m columns of Q' are then an orthonormal basis of the invariant subspace of the first cluster.
A **Schur form** is, for complex numbers, upper triangular. For real numbers it is quasi-triangular: zero below the first subdiagonal, no two consecutive subdiagonal entries nonzero, so the diagonal consists of blocks of order 1 and 2.
A block [a b; c d] of order 2 has the **standard form** if a = d and b c < 0; its eigenvalues are then a +- i sqrt(-b c).

Matrices are stored by columns. u = 2^-53. n has no limit but that n^2 numbers can be indexed (`TooLarge`); `schur_sorted` and `rsf2csf` have la.eig-dense's.

| function | what it does | serves |
|---|---|---|
| `ordeig(t, n)` | eigenvalues in the order of the diagonal | MATLAB `ordeig(T)` |
| `ordschur(t, q, n, select)` | the selected ones first | MATLAB `ordschur(U, T, select)` and, with `Region`, `ordschur(U, T, keyword)`; LAPACK's xTRSEN |
| `ordschur_clusters(t, q, n, cluster)` | clusters in descending order of their numbers | MATLAB `ordschur(U, T, clusters)` |
| `schur_sorted(a, n, condition)` | decomposition of a full matrix (by la.eig-dense) and reordering | SciPy `schur(a, sort=...)`, the result with `sdim` = `m` |
| `cluster_condition(t, n, m)` | s, an estimate of sep, and the mean of the first m eigenvalues | xTRSEN's S and SEP, dgeesx |
| `rsf2csf` | real to complex Schur form; la.eig-dense's function, handed on | SciPy and MATLAB `rsf2csf` |

**Crates it needs.** One pack that must stand beside this one: **la.eig-dense** (crate `eig-dense`: the number type `C64`, the Schur decomposition in `schur_sorted`, `rsf2csf`). Also the engine's crate `sagebrush-nd` for the matrix product. check/ needs none of them. The traits `Num`, `Scalar` and `Field` are the pack's own.

Left out: generalized forms (`ordqz`, `ordeig(A, B)`: la.qz), rectangular Q, single precision (a Q in single precision is not orthogonal enough, see below).

## Conventions
1. **Order inside a cluster stays.** This holds for the selected eigenvalues, for the others, and for every cluster. `from[i]` is the old position of the eigenvalue now at i.
2. **Pairs of a real form stay together.** With `ordschur` and `schur_sorted` the pair is chosen if one of the two is (LAPACK, SciPy, MATLAB); in `ordschur_clusters` it belongs to the larger one of its two numbers (MATLAB).
3. **Standard form.** Every block of order 2 in the result has it. A block of the input that has it and takes part in no exchange keeps its four entries bit for bit. Other blocks are brought to it first. If the eigenvalues are real, the block becomes two of order 1.
   `ordeig` gives the eigenvalues of such a block in the order they get there, so `select` and `cluster` always mean the order of `ordeig`. Of a pair, the eigenvalue with positive imaginary part comes first.
4. **Signs.** For blocks of order 1 the rotation is LAPACK's: with t12 and d = t22 - t11 the first new vector is (|t12|, d conj(t12) / |t12|) / r, the entry t12 stays. For t12 = 0 the new vectors are (0, s) and (-s, 0) with the sign s of Re d, and nothing is rounded (ztrexc has s = d / |d|). If t12 and d are both 0, the vectors are the unit vectors: Q and T stay, only `from` says that the two were exchanged (as in LAPACK). For blocks of order 2 the reflections are those of dlaexc.
   So up to the size of one window (n <= 64) the exchanges are those of xTRSEN up to rounding and that phase; no promise is made on signs. RESULTS.md has a comparison of |T|.
   The scaling inside a standard block (the ratio b / c) is what the computation gives; it is not normalized.
5. **m** is the number of eigenvalues in the first cluster. In `ordschur` it is the number selected, 0 if there are none. SciPy's `sdim` is m.
6. **Regions.** SciPy: 'lhp' Re < 0, 'rhp' Re >= 0, 'iuc' |z| <= 1, 'ouc' |z| > 1. MATLAB: 'lhp' Re < 0, 'rhp' Re >= 0, 'udi' |z| < 1, 'udo' |z| >= 1. The disks differ in their border. |z| is rounded to a double before it is compared.
7. **Clusters** are any doubles but NaN (MATLAB wants positive integers; that is for the front end to check). -0 and 0 are the same number.
8. n = 0 and n = 1 work. With keys numbering the clusters, 0 for the one that is to stand first: if all blocks are in standard form and the keys don't decrease, T and Q come back bit for bit.
9. An eigenvalue takes part in no exchange if no key before it is larger and none after it smaller. The entries of T in the row of one such block and the column of another, both in standard form in the input, come back bit for bit.

## What is returned beside T' and Q', and when there is no result
- `backward_error` = ||T W - W T'||_F / ||T||_F, computed in doubles from the T given and the T' returned. `schur_sorted` has the matrix and gives ||A Q' - Q' T'||_F / ||A||_F instead.
- `orthogonality` = ||Q'^H Q' - I||_F.
- `moved`: the largest distance between an eigenvalue and the one it came from, divided by ||T||_F.

Both of the first two must be at most 100 n u, else the call is an error (`Inaccurate`). They are doubles with rounding errors of their own, of about n u at most. With E = T W - W T' and D = I - W W^H: T - W T' W^H = E W^H + T D, so the distance ||T - W T' W^H||_F is at most (`backward_error` ||W||_2 + ||D||_2) ||T||_F.

**Errors**: `TooLarge`, `BadLength`, `NonFinite`, `NotSchur` (with the place of the entry; zeros must be exact zeros), `NotUnitary` (||Q^H Q - I||_F above 100 n u, the limit for the result too, for the Q given or, in `schur_sorted`, for the Q that la.eig-dense returned: this was seen for a few complex matrices whose entries differ by hundreds of orders of magnitude; a Q just below the limit can therefore pass here and end as `Inaccurate`, as its own departure and that of the exchanges add up), `CutsBlock`, `Refused` (below), `Inaccurate`, `ConditionLost`, `Overflow` (a number of the result is beyond the range: an entry of T, an eigenvalue, sep, ||T||_1, or a number that `ordeig` returns), `Schur` (the decomposition failed), `Cancelled`.
MATLAB's documentation says that `ordschur` returns incorrect results without an error if U and T are no Schur decomposition. Here an input that isn't a Schur form, or a Q that isn't unitary, is an error. That A = Q T Q^H for the caller's A can't be checked without A.

`ConditionLost`: after the reordering the condition is tested again on the eigenvalues of T'. If the first m don't fulfil it, or another does, rounding has moved an eigenvalue across the border, and `schur_sorted` says where. SciPy raises LinAlgError for this too.
`ordschur` can't do this test, as it only knows positions: with ill-conditioned eigenvalues look at `moved` and at the new `w`.

**Eigenvalues that change.** An eigenvalue of a block of order 1, in a real or a complex form, is carried along bit for bit. A complex pair is recomputed with each exchange that has a block of order 2; its change is that of a backward error of some u, so an ill-conditioned pair can change visibly, or become two real eigenvalues, which then keep the pair's place. `moved` shows it.
For complex forms `moved` is therefore 0, although the subspaces are only as good as `sep` allows.

## The swap
Two neighbours [T11 T12; 0 T22] of orders p and q. Let X solve T11 X - X T22 = T12. Then the columns of (-X; I) span the invariant subspace of T22, since T (-X; I) = (-T11 X + T12; T22) = (-X; I) T22. With an orthogonal G whose first q columns span it, G^T T G has zero below its first block (Bai and Demmel).
- p = q = 1: (t12, t22 - t11) is an eigenvector. The rotation is computed to a few u, then improved as below, so the entry set to zero was at most some u times the block. The diagonal entries are exchanged. This can't fail.
- otherwise: X by elimination with complete pivoting on a copy scaled to a largest entry in [1, 2), a pivot below 2 u times that replaced by it, G by reflections, then G^T T G on the copy. If an entry that should be zero, or the change of an eigenvalue of a block of order 1, is above 20 u times the largest entry (LAPACK's limit), the attempt fails.
- **Lengths.** The same exchange can come up to n^2 / 4 times in one form (groups of equal eigenvalues, equal couplings), and a departure of G from an orthogonal matrix then adds up with one sign. So every G is replaced by G + G D / 2 with D = I - G^T G, computed with products of twice the precision: since (I + D/2)(I - D)(I + D/2) = I - (3/4) D^2 - D^3 / 4, the new departure is of size ||D||^2, some u^2, before G is rounded to doubles. The rotations of blocks of order 1 and of the standard form get the same step for their length. What is left is the rounding of the entries.
- **Second attempt.** Let Y = T12 - T11 X + X T22 be the residual of the computed X, and E21 the entries that should vanish. With I + X^T X = R^T R and I + X X^T = L L^T the columns of (-X; I) R^-1 and those of (I; X^T) L^-T are orthonormal and orthogonal to each other, and G consists of them (up to rotations within each group), so ||E21|| = ||L^-1 (I X) T (-X; I) R^-1|| = ||L^-1 Y R^-1||.
  For p = q = 2 this gives ||E21|| <= ||Y|| / (1 + s2^2) with the smaller singular value s2 of X, which is Bai and Demmel's Theorem. If only one of the orders is 2, X has a single singular value s, one of the two factors has the smallest singular value 1, and only ||E21|| <= ||Y|| / sqrt(1 + s^2) holds. ||Y|| is some u times ||X||, from rounding and from the pivot that was replaced. So the swap can fail in doubles when p = q = 2 and X has one very large and one moderate singular value. LAPACK stops there.
  Here X and G are computed again with numbers of twice the precision and pivots replaced only below 4 u^2, and only G is rounded.
  That alone isn't enough for blocks [a b; c a] out of balance, |b / c| far from 1, even if the eigenvalues are far apart. Then K has entries of the size of the larger of |b| and |c|, and pivots smaller by a large factor. For example, let the balanced blocks have entries of size 1 and scale one of them to b = 10^12, c = -10^-12: relative to the largest entry of K, pivots are of size 10^-24, and an error of u^2, about 10^-32, spoils them in the eighth digit; with T12 of size 1 X has entries of size 10^12, and their error is then far above a moderate smaller singular value.
  So the equation is solved for S1^-1 T11 S1 and S2^-1 T22 S2 with S = diag(1, 2^k), which makes |b| and |c| equal up to a factor of 4: S1^-1 T11 S1 Y - Y S2^-1 T22 S2 = S1^-1 T12 S2, X = S1 Y S2^-1. This is exact, as only powers of two occur, and the pivots are now as small as the distance of the eigenvalues makes them, not the balance. The limit 4 u^2 is relative to the balanced blocks. The columns of (-X; I) are scaled by powers of two, so that X can't leave the range.
- **Third attempt.** If the balanced equation doesn't lead to a G that passes the test, the same is tried without the balance. (The balance makes some entries of T12 larger, and with T12 as wild as the blocks this can be worse.)
- The test is the same for all three attempts: nothing is accepted that fails the limit of 20 u.
- If all fail, the error is `Refused`, with the place and the size of what the last one left. Nothing is returned, since T would be in no order. No simple condition for it is known, and that none of the attempts passes doesn't prove that no good swap exists. In the tests of RESULTS.md no swap was refused with blocks and coupling out of balance by up to 10^30 (b / c up to 10^60), nor with coupling of moderate size and blocks out of balance by up to 10^150; with both by up to 10^60 and more a few in 100 were, a part of them with eigenvalues of size 1 that are far apart (RESULTS.md).

## Sorting in windows
Each row has a key (0 for the first cluster); both rows of a pair have the same key. Exchanging neighbours whose keys are in the wrong order, and only those, sorts the blocks and keeps the order of equal keys.
For n <= 64 this is insertion sort on the whole matrix. Otherwise it is done in windows on the diagonal (Kressner's idea; the plan below is ours): the window's part of T is sorted alone, the product U of its exchanges is kept, and the rest of T and W are multiplied by U.
- Rows 0..s are sorted. Take the next chunk s..s' of 32 rows (33 if a pair would be cut) and sort it alone.
- Merge: let lo..hi be the chunk. Rows of it whose keys are below the key of row lo - 1 must go further up; since the chunk is sorted they are a prefix lo..h of it. If there are none, all is sorted. Otherwise sort the window lo - 32..h (one row more if a pair would be cut), and go on with it as the chunk.
- Why this is right: before each merge step, rows 0..lo are sorted and rows lo..hi are sorted, and the rows from hi on are at their places with keys not below those before them. The rows h..hi have keys not below that of row lo - 1, the largest in 0..lo, and not below those in lo..h, so they are at their places. The window's rows sorted, the statement holds with the new lo. The rows of the prefix all come from the chunk, never from the sorted part, so a window has at most 67 rows. A pair is never cut, because its two rows have the same key.

If a pair becomes two real eigenvalues on the way, these are two blocks with equal keys, and the sort goes on with the second one after the first.

## Condition numbers
T = [T11 T12; 0 T22] with T11 of order m; T11 X - X T22 = T12.
- **s** = 1 / sqrt(1 + ||X||_F^2). The spectral projector of the cluster is P = [I X; 0 0] (up to the sign of X), so ||P||_2 = sqrt(1 + ||X||_2^2) and 1 / ||P||_2 >= s >= 1 / (||P||_2 sqrt(min(m, n - m))). This is not an estimate: X is solved for, with the relative error of such a solve, about u ||T|| / sep. **Exception:** if a pivot is replaced (below), X solves another equation, and s can be far larger than 1 / ||P||_2, even near 1: diag(1, 1e-20, 2e-20) with t23 = 5e-20 and m = 2 gives s = 0.99999997, and the true value is 0.196. sep shows it: it is at most 2 u max |t_ij| then (next point; 2^-1074 if T = 0). s says nothing for such a sep.
  A change of T by a small dT moves the mean of the cluster by at most ||dT||_2 / s, to first order.
- **sep** estimates sep_1 = 1 / ||K^-1||_1 for K X = T11 X - X T22. ||K^-1||_1 is estimated by Hager and Higham's method (`one_norm` in src/condition.rs), which gives lower bounds; so sep >= sep_1 up to rounding, and it can be **too large**. (Rounding: a relative error of about u ||T|| / sep_1, as in every solve; for sep_1 near u ||T|| only the size is right.) The separation proper, the smallest singular value of K, is within a factor sqrt(m (n - m)) of sep_1.
  A change of T by dT turns the subspace by an angle of about ||dT|| / sep, to first order.
  **Its upper limit.** The estimate can miss a huge entry of K^-1, as LAPACK's does: for T with the rows [1 1 1 0 0 0; 0 0 -1 0 -1 -1; 0 0 1 -1 0 0; 0 0 0 -1 0 -1; 0 0 0 0 -1 0; 0 0 0 0 0 0] and m = 5 it gives 0.577, but both parts have the eigenvalue 0 and sep_1 = 0. So sep is the smaller one of the estimate and a number from the pivots.
  In an order that respects the triangular forms K is block triangular, with the matrices K_ij of the small equations (order 1, 2 or 4) on its diagonal. The inverse of K_ij is then a block of K^-1, so sep_1 <= 1 / ||K_ij^-1||_1 for all i, j. After elimination with complete pivoting the reciprocal of the last pivot is an entry of K_ij^-1, so sep_1 is at most the last pivot. If a pivot is below 2 u max |t_ij| and is replaced, all that is left of K_ij is as small (at most 4 rows), so sep_1 is at most 4 times that number; the number itself is taken. Both hold up to the rounding of the elimination, some u max |t_ij|, and for blocks of order 1 up to the rounding of one difference.
  So sep is at most 2 u max |t_ij| if a pivot was replaced, and never above the larger one of this number and |t_ii - t_jj| for blocks of order 1, one in each part. Between sep_1 and these limits it remains an estimate.
- `norm` = ||T||_1. With d = u ||T|| (or `backward_error` ||T||), d / s and d / sep are the usual error estimates of xTRSEN's documentation.
- m = 0 or m = n: s = 1 and sep = ||T||_1, as in LAPACK.
- Pivots below 2 u max |t_ij| are replaced by that number, as in dtrsyl. So a sep of about u ||T|| or less means: not distinguishable from a common eigenvalue. s or sep is 0 if the solution of the equation can't be represented even after scaling by 2^-400.
- The equation is solved by halving the larger of T11 and T22 until both are single blocks: with T11 = [A E; 0 D] first the rows of D, then C := C - E X, then those of A; alike for columns, and in the opposite order for the adjoint equation.

## Range
T is multiplied by a power of two if its largest entry is above 2^990 or below 2^-900, and back at the end. Going down (by 2^-30) entries below 2^-992 lose bits, and those below 2^-1045 vanish: an error of at most 2^-1045 for an entry, below 2^-2030 ||T||. What no exchange concerns (Conventions 8 and 9) and the eigenvalues of blocks of order 1 are put back as they were given. A pair that is exchanged and has such an entry can become two real eigenvalues.
The imaginary part of a pair of subnormal numbers can itself underflow: [-5e-324 5e-324; -5e-324 5e-324] is a block of order 2 for which `ordeig` returns 0 and 0. It is still a pair, so selecting one of the two moves both, and m = 2. Which blocks are pairs is decided before the scaling, as `ordeig` does it, so the two stay together.
A block of order 2 that isn't in standard form is worked on after scaling its largest entry to [1, 2); an entry that is then below 2^-1075 counts as 0. So a pair can be given as two real eigenvalues, by `ordeig` too: the block [0 1e-200; -1e200 1] has the eigenvalues 0.5 +- 0.866 i, and `ordeig` returns 1 and 0. This is backward stable; `moved` starts from the numbers of `ordeig`, so it is 0 and doesn't show it. The difference of its diagonal entries is used as it is, never its half alone, which is 0 for the smallest subnormal number.
If the largest entry of T is near or below 2^-1022, the result can't be represented with a relative error of u; the backward error is computed after rounding, and is an `Inaccurate` error if it is above the limit.
Eigenvalues of a block of order 2: sqrt(|b| |c|) is formed from scaled numbers, without overflow or underflow in between.

## Cost
An exchange removes one pair of blocks in the wrong order and makes no new one, so their number is that of such pairs: for `ordschur` and `schur_sorted` at most k (n - k) <= n^2 / 4 with k selected eigenvalues, for `ordschur_clusters` at most n (n - 1) / 2 (n eigenvalues to be reversed). Each has O(n) work, O(n^3) together, nearly all of it in matrix products for n above 64; then products for the backward error, the check of Q and Q W.
Memory beside the input, as counted (RESULTS.md), in units of n^2 numbers of the type of T: `ordschur` and `ordschur_clusters` at most 11.8 for n up to 299 (reached at n = 66) and 8.4 for n from 300 to 700, 5.9 for n = 1000 and 5.4 for n = 2000; `schur_sorted` at most 14 for n up to 299 (13.77 at n = 66), 10.4 for n up to 700 and 7.9 for n = 1000. These are the largest values counted, not proved limits; other forms may need slightly more. On top of this comes the work space of the matrix product, 1,245,184 bytes, which each thread allocates at its first product of some size and keeps; `schur_sorted` can do so twice, since la.eig-dense has its own. For small n this is most of the memory: the first `ordschur` of a thread takes 47.2 n^2 numbers together for n = 64 and 13.5 n^2 for n = 200 (real).
The condition numbers cost one solve for s and at most 10 for sep, each O(m (n - m) n), and a copy of T and vectors of m (n - m) numbers: at most 4.0 n^2 together in what was counted, and the same work space.
The cancel check is called between windows, inside every large product before each block of 256 columns of either factor, and in the solves.

## Differences from LAPACK, SciPy, MATLAB
1. Two more attempts with twice the precision, the first one with balanced blocks, where dlaexc refuses (above). The accepted result fulfils the same test.
2. A refusal is an error without a result. dtrsen returns a partly reordered T with INFO = 1.
3. The input is checked, and the backward error is computed from the result and limited.
4. Blocks that aren't in standard form are accepted (LAPACK assumes the standard form).
5. The test in `standard` for real eigenvalues, z >= 8 u, is applied to a block scaled to entries below 2, so the result doesn't depend on the scale of T; dlanv2 uses it unscaled.
6. The eigenvalues' imaginary parts are sqrt(|b| |c|) with one rounding of the product and one of the root; LAPACK multiplies two roots. They may differ in the last bits.
7. sep has an upper limit from the pivots (above); xTRSEN has only the estimate.

## The checker
check/ judges a result with its own arithmetic (pairs of doubles). Beside products by the definition it uses four things that need a reason.

**How far an eigenvalue can move.** Let z be an eigenvalue of T + E, where ||E||_2 <= eps ||T||, and d its distance from the nearest eigenvalue of T.
There is a vector x of length 1 with (T + E - z) x = 0, so ||(T - z) x|| = ||E x||, and the smallest singular value of T - z is at most eps ||T||. The other n - 1 are at most ||T|| + |z| <= (2 + eps) ||T||.
The product of all singular values is |det(T - z)|, the product of the distances of z from the n eigenvalues of T, hence at least d^n. So d^n <= eps (2 + eps)^(n-1) ||T||^n, that is
d <= (2 + eps)^(1 - 1/n) eps^(1/n) ||T||. (The norm may be the Frobenius norm, which is not smaller.) This holds without any condition.

**To first order.** Let l be a simple eigenvalue of T with T x = l x and y^H T = l y^H. Differentiating (T + s E) x(s) = l(s) x(s) at s = 0 and multiplying by y^H gives y^H E x = l'(0) y^H x, so |l'(0)| <= ||E|| kappa with kappa = ||x|| ||y|| / |y^H x|.
The checker's radius for an eigenvalue is eps ||T|| kappa or the bound above, whichever is less.

**Groups.** The eigenvalues of T + s E, 0 <= s <= 1, are continuous functions of s. If each stays in the union of the disks for every s, none can pass from one group of touching disks to another, as groups have a positive distance. With the radius from the first paragraph this is a proof; with eps ||T|| kappa it is one to first order only. Therefore eps is 10 times the errors found plus 10 n u.
Where disks are large and touch, which happens with a large coupling, the checker can't say in which order pairs stand, and accepts any.

**What it refuses though it may be right.** A block of order 2 in the form given must be a pair for the checker. If its eigenvalues are real, as for [1 -1; 1 -1] with the double eigenvalue 0, `reordered` answers "the block at 0 has real eigenvalues", whatever the result is; the pack accepts such blocks (Conventions 3).

**The exact condition numbers** (`exact`, for m (n - m) <= 100). Exchanging rows of (K | I | vec T12), dividing a row by a number other than 0 and subtracting a multiple of one row from another multiply the whole matrix from the left by an invertible matrix M. When K has become I, M = K^-1, so the other columns are K^-1 and K^-1 vec T12. This is elimination by Gauss and Jordan; the pivot is the largest entry of its column.
For ||X||_2 it takes the largest quotient ||X v|| / ||v|| met in 200 steps v := X^H X v from each unit vector. No quotient is above ||X||_2. For a lower bound let B = X^H X, of order k <= 100, with the largest eigenvalue l = ||X||_2^2, and m_i = e^H B^i e for the unit vector e that has the largest component along an eigenvector of l; so m_0 = 1 and m_i >= l^i / k.
The squared quotient after i steps is m_(2i+1) / m_(2i). By the inequality of Cauchy and Schwarz m_i^2 <= m_(i-1) m_(i+1), so the ratios m_(i+1) / m_i don't decrease; the last one, m_399 / m_398, is at least the geometric mean of all 399, which is m_399^(1/399) >= l k^(-1/399) >= 0.988 l. So ||X||_2 is found up to 0.6 percent, too small if at all.
If the two parts have a common eigenvalue, as always for T = 0, the answer is an error. If sep_1 is within rounding of the largest double, `exact` can return infinity for it.

**Random numbers of the tests.** x := a x + c mod 2^64 with a = 6364136223846793005 and c = 1442695040888963407. The period is 2^64, as for every odd c, because a - 1 is divisible by 4; so c is just a choice. (Proof by halving: modulo 2^(j+1) the x after 2^j steps is x + c (1 + a + ... + a^(2^j - 1)) + (a^(2^j) - 1) x; a^(2^j) - 1 is divisible by 2^(j+2), and the sum is a product of the factors 1 + a^(2^i), i < j, each 2 mod 4, so it is 2^j times an odd number. So 2^j steps don't return to x modulo 2^(j+1), but 2^(j+1) steps do.) Nothing else is asked of them.

## Not proved
That the swap is accepted for every pair of blocks (it isn't), a bound for the accumulated errors that keeps every call below the limits of `Inaccurate` (they are checked instead), and that `sep` is within any factor of sep_1.
