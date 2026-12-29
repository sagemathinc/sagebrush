# la.eig-dense: dense eigenproblems in Rust

A standalone crate (`eig-dense`). It depends on std and, by path, on the frozen
`sagebrush-nd` (engine/nd), whose GEMM is used for the blocked updates. There is no `unsafe` in this pack;
engine/nd's own microkernels are its trusted boundary. The check crate `check/` (`eig-check`) shares
no code with `src/`.

## 1. What is computed

All matrices are **column-major** and n x n, with leading dimension n: element (i, j) is at `a[i + j*n]`.
The real routines take `&[f64]`. The complex routines take `&[C64]` (`C64 { re, im }`, `src/types.rs`).
A buffer may be longer than n*n; only the first n*n entries are read.

| routine | definition | LAPACK analogue |
|---|---|---|
| `gebal(a, n, job, cancel)` | permutes and/or scales in place, giving B = D⁻¹ Pᵀ A P D. B is upper triangular outside the active block, rows/cols `ilo..ihi` (0-based, **half-open**: a full block of order 6 gives ilo = 0, ihi = 6). D = diag of powers of 2. | dgebal |
| `balance_matlab(a, n, cancel)` | `(T, B)` with B = T⁻¹ A T and T = P D (MATLAB `[T,B] = balance(A)`) | dgebal + dgebak |
| `hessenberg(a, n, want_q, cancel)` | H upper Hessenberg and Q orthogonal with A = Q H Qᵀ. Entries below the subdiagonal are exactly 0. No balancing. | dgehrd + dorghr |
| `schur(a, n, want_z, cancel)` | real Schur form A = Z T Zᵀ. T is quasi-upper-triangular with standardized 2x2 blocks (§3). Also returns (wr, wi) in diagonal order. Permutation-only balancing (rows and columns that isolate an eigenvalue are moved; nothing is scaled), as dgees does. | dgees (no sort) |
| `rsf2csf(t, z, n)` (no cancel argument: O(n²) work) | the complex Schur form (Tc, Zc) from a real one, with A = Zc Tc Zcᴴ and Tc upper triangular | scipy rsf2csf, MATLAB rsf2csf |
| `eig(a, n, opts)` | eigenvalues (wr, wi), right and/or left eigenvectors in LAPACK's packed real layout (§3). Balancing on by default. | dgeev |
| `eigvals(a, n)` | eig without vectors | dgeev JOBVL=JOBVR=N |
| `condeig(a, n)` | eig plus c_i = 1/\|y_iᴴ x_i\|, with x_i and y_i the unit right and left eigenvectors **of A** (not of the balanced matrix) | MATLAB condeig, 1/dtrsna's S |
| `zgebal, zbalance_matlab, zhessenberg, zschur, zeig, zeigvals, zcondeig` | the same for complex A; the complex Schur form T is upper triangular; zschur balances by permutation only, as zgees | zgebal, zgehrd, zgees, zgeev |
| `eigh(a, n, uplo, want_v)` | A = V diag(w) Vᵀ, with only the `uplo` triangle read. w is ascending, V is orthogonal. | dsyevd |
| `zeigh(a, n, uplo, want_v)` | the Hermitian case: w is real and ascending, V is unitary. The diagonal's imaginary parts are not read at all (treated as 0, as zheevd and NumPy do; SciPy does so only with check_finite=False and otherwise raises ValueError): a NaN or Inf there is ignored, while one in the diagonal's real part gives `Err(NonFinite)`. | zheevd |
| `tridiag_eig(d, e, want_z)` | the symmetric tridiagonal T = tridiag(e, d, e): w ascending, Z orthogonal | dstedc (COMPZ=I) |

Each routine except `rsf2csf` takes a trailing `cancel: Cancel` (`&dyn Fn() -> bool`; `&never` means no
cancellation). It is polled in the loops whose work can exceed O(n²), including balancing and the final
eigenvector products (§6 lists them and the measured gaps). The front-end helpers `frontend::{order_decreasing_modulus, permute_columns,
descending}` and `pack_complex` give the orderings and layouts of §3.

## 2. Algorithms

- **Balancing** follows Parlett and Reinsch (1969) as LAPACK 3.12 dgebal does. Rows and columns that isolate
  eigenvalues are permuted to the bottom and top. Then rows and columns are scaled by powers of 2 until their
  2-norms are balanced within a factor 0.95; a scaling is skipped where it would push entries toward under- or
  overflow.
- **Hessenberg** reduction is blocked with Householder reflectors: panels of nb = 32 as in dlahr2
  (Quintana-Ortí and van de Geijn), and the trailing update uses the engine/nd GEMM. n < 128 runs unblocked.
  Q is formed from the reflectors backward as dorgqr does: one reflector at a time (dorg2r) for the last
  reflectors and whenever fewer than 128 remain, and blocked with compact WY only for the columns that later
  reflectors touch. (Round 1 formed every block by WY, I − V T Vᵀ, which computes Q's tiny entries as
  differences of O(1) terms and cost accuracy on row-graded matrices; RESULTS.md.)
- **Real Schur** uses the small-bulge multishift QR with aggressive early deflation (Braman, Byers and
  Mathias 2002, parts I and II; Kressner 2005; LAPACK's dlaqr0/2/3/4/5). Windows of size ≤ 75 (and every
  deflation window) use the double-shift Francis QR of dlahqr (Francis 1961/62; Golub and Van Loan §7.5),
  with the Ahues–Tisseur deflation criterion and exceptional shifts. 2x2 blocks are standardized as in
  dlanv2, whose test z ≥ 4ε for splitting a block with real eigenvalues is absolute, as in LAPACK; the real
  drivers therefore first bring max|a| into [1, 2) (deviation D6). Iteration limit: 30·max(10, n_active)
  sweeps for each active block, as LAPACK sets it. When the multishift QR fails on a block, the unconverged
  part is retried with the double-shift QR (dhseqr's retry).
- **Eigenvectors** are computed by back substitution on T (dtrevc3, not blocked). Each 1x1 or 2x2 solve is
  scaled against overflow (dlaln2). They are back-transformed by Z (GEMM) and normalized (§3).
- **Complex case**: zgebal; Householder Hessenberg reduction, blocked with GEMM above n = 160. For active
  blocks of size ≥ 75, the zlaqr0 driver logic with aggressive early deflation (zlaqr3's algorithm). Its sweep is
  our own variant of BBM part I: a train of single-shift 2x2 bulges, three rows apart, chased through windows,
  with the off-window updates done by GEMM (complex GEMM as four real products), and the Ahues–Tisseur
  ("vigilant") test on each subdiagonal entry a bulge has just passed, as zlaqr5 does. Smaller blocks and every
  deflation window use single-shift QR (zlahqr: Wilkinson shift, Ahues–Tisseur deflation, exceptional shifts at
  iterations 10 and 20). Eigenvectors use ztrevc3-style back substitution, with diagonal perturbation and
  overflow scaling (zlatrs' careful-path idea), then normalization.
- **Symmetric/Hermitian**: Householder tridiagonalization (dsytrd; blocked with dlatrd-style panels and a GEMM
  rank-2k update for n ≥ 128). The tridiagonal eigensolver is divide and conquer (Cuppen 1981; Gu and
  Eisenstat 1995; dstedc/dlaed0–dlaed9). It uses deflation of small z-components and of close eigenvalues by
  Givens rotations. The secular equation is solved as dlaed4 does (Li 1993; middle-way method), and the
  z-vector is recomputed by Löwner's formula (Gu–Eisenstat) so that the eigenvectors are orthogonal to working
  accuracy. The secular deltas are recomputed from the poles at every step (deviation D5). Subproblems below
  size 25 use implicit QL/QR (dsteqr). Eigenvalues alone use dsteqr's QL/QR without vectors, not dsyevd's
  root-free dsterf (deviation D4). In the Hermitian case the tridiagonal matrix is made real by a
  diagonal unitary scaling before the real D&C; V = Q · diag(phase) · Z.
- **Condition numbers**: left eigenvectors come from the same Schur form (dtrevc3 left). Then
  c_i = ‖x_i‖ ‖y_i‖ / |y_iᴴ x_i|, computed on the back-transformed (unbalanced) vectors.
- **Scaling** (all by exact powers of 2; the eigenvalues are scaled back at the end):
  - real `schur`, `eig`, `eigvals`, `condeig`: max|a_ij| is always brought into [1, 2) before the QR
    (deviation D6). `eig` balances first and then scales the balanced matrix (deviation D2); it scales first
    only when max|a_ij| > 2¹⁰⁰⁰, and when max|a_ij| < 1 it first scales A up to [1, 2), because dgebal's guards
    are absolute (§4).
  - complex `zschur`, `zeig`, `zeigvals`, `zcondeig`, `hessenberg`, `zhessenberg`, `eigh`, `zeigh`: as dgeev
    and dsyevd do, if max|a_ij| lies outside [√safmin/ε, ε/√safmin] (about [2⁻⁴⁵⁹, 2⁴⁵⁹]), the matrix is
    scaled into that range. `zeig` balances first, as `eig` does (D2), with the same prescaling above 2¹⁰⁰⁰
    and below 1. eigh/zeigh's range is slightly narrower than dsyevd's [2⁻⁴⁸⁵, 2⁴⁸⁵]; the difference is
    harmless because the scaling is exact.
  - tridiag_eig scales each unreduced block by its own norm, as dstedc and dsteqr do.

## 3. Output conventions (pinned)

**Real eigenvalues and pairs.** `wr[j], wi[j]`, the j-th eigenvalue, in the order in which they appear on the
diagonal of the (balanced) Schur form. A complex-conjugate pair occupies consecutive positions j, j+1 with
`wi[j] > 0`, `wi[j+1] = -wi[j]`, `wr[j+1] = wr[j]`. If the pair's imaginary part underflows when the
eigenvalues are scaled back (a pair of subnormal size), eig returns `wi[j] = 2⁻¹⁰⁷⁴ = −wi[j+1]`, so that
wi ≠ 0 still marks the two vector columns as one complex vector. The corresponding 2x2 block of T is standardized
(dlanv2): `T[j,j] = T[j+1,j+1]` and `T[j+1,j]·T[j,j+1] < 0`. dlanv2 splits a block whose computed eigenvalues
are real into two 1x1 blocks, so every 2x2 block left in T has complex computed eigenvalues.

**Real eigenvector layout** (dgeev's): if `wi[j] = 0`, column j of VR is the eigenvector. For a pair
(j, j+1), `v_j = VR[:,j] + i VR[:,j+1]` and `v_{j+1} = conj(v_j)`. `pack_complex` turns this into complex
columns (what NumPy and SciPy return; SciPy keeps a real dtype when all wi = 0, which is the front end's job).

**Normalization (right and left).** Every eigenvector has unit 2-norm. Before the product with Z, each
vector of T is scaled to max entry in [1, 2); the balancing is then undone with one power of 2 per vector
(so that a vector whose entries span more than the f64 range in A's coordinates is not turned into a false
`Overflow`), and the vector is normalized last. For a complex pair, the component k of
largest |v_k|² is made real by a plane rotation (dlartg, LAPACK ≥ 3.10). The resulting real part has the sign of
the real part of that component before the rotation. For a real eigenvector, the sign is the one back
substitution gives: the vector of T has +1 in position j, and is then multiplied by Z and divided by its norm. No
further sign rule is promised; LAPACK promises none either. Measured against NumPy 2.5.1 on random matrices
(`bench/np_compare.py`): the eigenvalues agree to 1e-15·‖A‖_F. The vectors are identical, sign and phase
included, for about half of the eigenvalues at n ≥ 100 (we measured 55%, a reviewer 46% at n = 100 and 50% at
n = 200), and otherwise differ by a sign or a phase of −1: a coin flip on both sides. **Complex A** (zgeev): each vector has unit 2-norm and
its component of largest re²+im² is made real and **positive**. Ties go to the first index, in both cases.

**Symmetric/Hermitian.** w ascending (NumPy eigh/eigvalsh, SciPy eigh, MATLAB eig on symmetric input). The
columns of V are orthonormal, and their signs (phases, for Hermitian) are whatever the algorithm produces: no
rule, as in LAPACK. Only the `uplo` triangle is read. NumPy's default is `UPLO='L'` and SciPy's is
`lower=True`; the other triangle may hold anything, including NaN, and is ignored, as by NumPy (SciPy raises
ValueError on a NaN anywhere unless check_finite=False).

**Order per front end** (the core returns Schur order for nonsymmetric and ascending for symmetric; the
front-end helpers in `frontend.rs` reorder):
- numpy.linalg.eig/eigvals, scipy.linalg.eig, MATLAB eig (nonsymmetric): Schur order, as above. NumPy and
  MATLAB document no order. Ours may differ from OpenBLAS's because deflation happens in a different sequence;
  this is not a defect.
- numpy eigh/eigvalsh, scipy eigh, MATLAB eig(symmetric): ascending.
- R `eigen()`: symmetric input gives **descending** values, with vectors reordered alike
  (`frontend::descending`). Nonsymmetric input gives values sorted by **decreasing modulus**, as R's
  documentation states (`frontend::order_decreasing_modulus`). The modulus is compared as an exact
  (exponent, mantissa) key, so moduli above f64::MAX or below the subnormal range are still ordered correctly;
  infinite values come first and NaN last. The sort is stable, so ties keep Schur order and a conjugate pair
  stays (+im, −im). R documents no tie rule, so a front end that must match R bit for
  bit on ties needs its own probe.
- MATLAB condeig: c in eig's order.

**Hessenberg / Schur outputs.** scipy.linalg.hessenberg(calc_q=True) and MATLAB `[P,H] = hess(A)` give
(H, Q) with A = Q H Qᵀ. scipy.linalg.schur(output='real'|'complex') and MATLAB schur(A,'real'|'complex') give
(T, Z), with permutation-only balancing as dgees/zgees do (no scaling of rows and columns) and no sorting
(SciPy's `sort=` is not provided: see RESULTS.md, open items).
`rsf2csf` serves scipy.linalg.rsf2csf and MATLAB rsf2csf. Every 2x2 block of T is reduced by one complex Givens
rotation as in Golub and Van Loan §7.4. The rotation is computed from an eigenvector of the block: for a complex
pair the one of the eigenvalue with positive imaginary part, for real eigenvalues (an unstandardized block) the
one of the eigenvalue farther from the second diagonal entry, so that λ − d = h ± disc does not cancel; with only the block's off-diagonals and half-difference of the diagonal scaled by one power of 2, so
that no product over- or underflows; Tc is exactly upper triangular in every `Ok` (the subdiagonal entry is
set to 0 after the rotation). T must be quasi-upper-triangular; its 2x2 blocks need not be standardized. A T
with a nonzero entry below the first subdiagonal, or with two consecutive nonzero subdiagonal entries, gives
`Err(BadArgument)`: one rotation per block cannot make such a T triangular by a similarity (SciPy's rsf2csf
does not check, and returns a Tc that is not similar to T).

**Balance.** `balance_matlab` returns T = P·D and B = T⁻¹ A T with D a power-of-2 diagonal, as MATLAB's
documentation states. MATLAB's own balancing variant is not documented, so its T may differ from ours. Our T is
dgebal's, LAPACK 3.12.

## 4. Errors and edge cases (errors are values; no panics)

| input | result | NumPy / SciPy / MATLAB |
|---|---|---|
| n = 0 | `Ok`, with empty vectors and matrices | NumPy and SciPy return empty arrays |
| n > MAX_N: an n x n array of C64 would have more bytes than an address counts (n > 11585 with 32-bit addresses, > 759250124 with 64-bit ones) | `Err(TooLarge)` before any allocation; `tridiag_eig` without vectors has no matrix and no such bound | – |
| buffer shorter than n² | `Err(BadLength)` | NumPy: "Last 2 dimensions must be square" (front end) |
| NaN or ±Inf in the read part (nonsymmetric: all of A; eigh: the `uplo` triangle; zeigh: the `uplo` triangle without the diagonal's imaginary parts) | `Err(NonFinite)` | NumPy eig: LinAlgError "Array must not contain infs or NaNs"; SciPy (check_finite): ValueError; NumPy **eigh** does not raise and returns NaN eigenvalues (see deviation D1) |
| no convergence | `Err(NoConvergence{index})` | LinAlgError "Eigenvalues did not converge" |
| cancel check true | `Err(Cancelled)` | – |
| finite input, but a result not representable (e.g. an eigenvalue above f64::MAX, from entries near MAX) | `Err(Overflow)`; the front ends that return computed values check them last, and no `Ok` holds a NaN or an Inf, with one exception: condeig/zcondeig's c_i is +Inf when the *computed* yᵢᴴxᵢ is exactly 0 or the quotient exceeds f64::MAX. That happens for a nilpotent Jordan block of order 3 or more (order 2, [[0, 1], [0, 0]], gives 4.99e291, a huge number in place of the true infinity, as SciPy's vectors do), and also for numerically defective eigenvalues whose true c is finite (a reviewer found [[−12,8,−4],[−12,−24,12],[12.00000000000001,0,−36]], true c = 7.7e9 for all three, returned as (Inf, 1.8e16, 1.8e16); SciPy's vectors give Inf there too) | NumPy/LAPACK return Inf or NaN entries; MATLAB condeig gives Inf or a huge value |
| rsf2csf on a T that is not quasi-triangular | `Err(BadArgument)` | SciPy returns a wrong Tc |

**Extreme magnitudes.** LAPACK's kernels contain absolute thresholds; the pack takes them over unchanged and
makes them harmless by scaling first:
- Every iterating front end first scales A by an exact power of 2 (§2): the real Schur paths into
  [1, 2) always, the others into [√safmin/ulp, ulp/√safmin] (about 2^±459) when max|a| is outside it, as
  dgeev, dgees and dsyevd do. tridiag_eig scales each unreduced block by its own norm.
- dlanv2's test z ≥ 4ε (a 2x2 block with real eigenvalues is split only if z, which has the units of A,
  reaches 4ε) is absolute. After the scaling to [1, 2) it acts at the same relative level for A and for 2^k A,
  so for schur the order of the eigenvalues and the signs of the vectors do not change with a power-of-2
  scaling; for eig, eigvals and condeig with balancing only while max|A| and max|2^k A| stay below about 2^960
  (deviation D6). The complex path has no such test.
- The deflation tests in the QR iterations are LAPACK's: |h_{k,k-1}| ≤ max(smlnum, ulp·(|h_{k-1,k-1}| + |h_{k,k}|))
  together with the Ahues–Tisseur test. Here smlnum = safmin·n/ulp ≈ n·2⁻⁹⁷⁰. After the scaling, the
  absolute floor smlnum is below ulp·max|a|·2⁻⁴⁰⁰. So when the floor fires, it changes A by less than its
  normwise backward error.
- Balancing's limits (dgebal's sfmin1 = safmin/ulp and sfmax1 = 1/sfmin1) are absolute: they stop a scaling
  step that would push the row or column norm out of [sfmin1, sfmax1]. eig and zeig therefore scale A up to
  max|a| in [1, 2) before balancing when max|a| < 1, so that 2^-k A (k > 0) is balanced as A is.
- The Householder generators rescale as dlarfg does.

**NaN inside the iteration.** Every deflation and negligibility test is written as `x <= threshold`. This
covers the subdiagonal tests, the AED spike tests, the bulge-fill test, and the D&C deflation tests. Such a
test is false for a NaN, so a NaN is never taken for zero or for convergence. It stays in H and T until the
iteration limit (`NoConvergence`) or the output check (`Overflow`) turns it into an error. The safeguards in
the secular-equation solver are written as `!(lb <= x && x <= ub)`, so a NaN falls back to bisection.

We know of no way for a NaN to arise in the first place. After the scaling above, every entry of the working matrix is
bounded by ‖A‖_F ≤ n·2⁴⁵⁹, because the transformations are orthogonal. hessenberg and zhessenberg scale too.
The Householder and Givens generators (dlarfg, dlartg) rescale internally. Scaling by a
possibly subnormal s is done by division (x/s), never as x·(1/s), whose reciprocal overflows (zlahqr's
Wilkinson shift); the complex rotation generator of the multishift sweep scales f and g by a common power of
2 before any modulus or reciprocal. A subnormal argument there made 1/|f| infinite and the rotation NaN, the
cause of the round-1 NoConvergence on a low-rank complex matrix at n = 84.

**Complex arithmetic.** `C64::div` scales both operands by powers of 2 before Smith's formula. A quotient
whose modulus lies in the normal range is therefore returned finite and nonzero, for components anywhere
from subnormal to f64::MAX; plain Smith division gives 0 for 1.2e308(1+i)/1.2e308(1+i). `C64::sqrt` scales
by an even power of 2 when a component is near MAX or below 2⁻¹⁰⁰⁰. `abs` is `hypot`. The internal
max-norm used for scaling is max(|re|, |im|), which is finite for every finite matrix.
`tests/extreme.rs` (`complex_division_and_sqrt_over_the_range`) checks |q| and arg q on all pairs of complex numbers whose
components are drawn from 29 signed values from 4.9e-324 to f64::MAX, more than 10,000 quotients, and the square roots of the same values.

`tests/extreme.rs` runs every front end on A scaled by 1e-300, 1e-160, 1e160 and 1e300 at n = 8, 40 and 150.
That covers lahqr, the multishift QR with AED, and divide and conquer. Each case must:
- pass the independent checker;
- give eigenvalues equal to s·λ(A) within 50·n·ε·‖sA‖_F·c_i.

The same file also tests:
- matrices whose entries span 1e-300..1e300, both graded (D A D⁻¹) and random;
- graded matrices scaled to either end of the range, where the balancing must still undo the grading;
- entries near f64::MAX, which must return `Ok` (and then pass the checker) or `Err(Overflow)`;
- that the checker refuses a 1e-8 relative perturbation at every scale.

**Deviation D1 (eigh with NaN or Inf).** NumPy eigh/eigvalsh return NaN eigenvalues; probed with NumPy 2.5.1:
`eigh([[nan]])` gives w = [nan] and V = [[1.]], an "eigenvector" that is not one. We return `NonFinite`. A front
end that must mirror NumPy fills NaN. The justification: with any non-finite entry, no finite
(w, V) satisfies A V = V diag(w), so every finite-looking output is wrong. An error refuses the wrong output
instead of returning it.

**Deviation D2 (the order of balancing and scaling in eig/zeig).** dgeev and zgeev scale A into range before
balancing. On a widely graded matrix, entries from 2⁻⁷⁶⁰ to 2⁷⁶⁰ with max|a| above the range, this flushes the
small entries to zero (or to subnormals) before balancing could have brought them back. We balance first, then
scale the balanced matrix. Only when max|a| > 2¹⁰⁰⁰, where the balancing 2-norms could overflow, do we scale
first, exactly as LAPACK does. This is a measured improvement, **not a proof** that our order is never worse:
dgebal's absolute guards make its decisions depend on the scale and not only on ratios of norms (round 1 claimed
otherwise; that claim was false). Measured: on a matrix graded 2^±768 with n = 25, our code run in the
scale-first order gave an eigenvalue error of 0.44, and 6.5e-14 in our order (`tests/structured.rs`,
`graded_and_scaled`); a reviewer measured 3.8e-14 for us and 1.9 for NumPy at grading 2^±500. On 6,667
small real matrices with entries ±10^U(−300,300) (`tests/round2.rs`, `mixed_scale_tiny_matrices_converge`) every
call of schur, eigvals and eig converges. The complex QR still returns `NoConvergence` on a few tenths of a
percent of complex matrices of this kind, as LAPACK's does on a similar number (RESULTS.md, open item 1).

**Deviation D3 (a normwise deflation fallback in the tridiagonal QL/QR).** dsteqr's deflation test is purely
relative, |e_m| ≤ ε·√|d_m d_{m+1}|. It cannot fire when a zero diagonal sits next to a large off-diagonal,
and the sweep can then underflow to the identity. After 8 sweeps of a block without a deflation, we also
accept |e_m| ≤ ε·‖T_block‖. That perturbs T by at most ε‖T‖, within the normwise backward error that the rest
of the solver has anyway. The extra test is reached only after 8 sweeps of one block without a deflation; we
have not seen that on ordinary matrices (1–3 sweeps per eigenvalue is typical), while the extreme tridiagonals
named below reach it (without it they fail). Round 1 quoted eigenvalues of SciPy's
stev/stevd on a "probe matrix" without naming it; we could not reconstruct that matrix, so the claim is
withdrawn. What is shown instead: the tridiagonals of `tests/round2.rs` (`sym_values_only_wide_couplings`,
`sym_vectors_subnormal_rotations`: zero diagonals, couplings 10^U(−300,300)) and of `tests/sym_tests.rs` pass
the checker; RESULTS.md records whether they fail with the fallback switched off.

**Deviation D4 (eigenvalues alone by QL/QR, not by dsterf).** dsyevd, dstedc and dstev compute eigenvalues
alone with dsterf, which works with the squares e_i². Those underflow for |e_i| below about 1e-154, and next to
zero diagonals the lost square is not small relative to anything: on [[0,1e-161,0],[1e-161,0,3],[0,3,0]] the
round-1 code (dsterf, as LAPACK) returned 3.1623 for the eigenvalue 3, and on a zero diagonal with
e = (1e96, 1e258, 1e213) a wrong spectrum, both as `Ok`. eigh, zeigh and tridiag_eig without vectors now use
dsteqr's implicit QL/QR with rotations (no squares) and no vector accumulation. That is slower than dsterf's
root-free iteration, but both are O(n²) against the O(n³) reduction (`tests/round2.rs`,
`sym_values_only_wide_couplings`: 3,000 such tridiagonals, every routine, through the checker's Sturm counts).

**Deviation D5 (secular-equation deltas recomputed).** dlaed4 updates δ_j = d_j − λ by δ_j := δ_j − η at each
step. From a far first guess this leaves an absolute error of the size of the first step, and the Löwner
z-vector, computed from the δ_j, then no longer gives orthogonal eigenvectors. On the reviewers' n = 26
tridiagonal (d = (0×12, −1, −1, 1, 1, 0×10), e = (1×8, 1e-13, 1, 1, 1e-8, 1, 1e-8, 1×11)) round 1 had
‖ZᵀZ − I‖ = 1.1e-9, and SciPy's stevd (LAPACK's dstedc) gives 1.9e5·nε. We recompute δ_j = (d_j − d_k) − τ
from the origin pole d_k and the accumulated correction τ at every step, so each δ_j is accurate to the
rounding of τ (`tests/round2.rs`, `dc_orthogonality_near_equal_poles`: 600 tridiagonals with runs of equal
poles and tiny couplings; worst ‖ZᵀZ − I‖ below 1·nε).

**Deviation D6 (the real Schur paths work at max|a| in [1, 2)).** dlanv2's split test z ≥ 4ε is absolute (see
above), so in LAPACK the order of the eigenvalues of A and of 2^k A, and the signs of the vectors, can differ:
[[−1, 1], [2, 1]] gives (−1.73, 1.73) and 2^-60 times it the swapped order. schur, eig, eigvals and condeig scale
A (for eig: the balanced matrix) by a power of 2 to max|a| in [1, 2) before the QR, whatever its magnitude. For
schur, the results for A and 2^k A then agree to rounding, in the same order and with the same signs, but not
bit for bit. For eig, eigvals and condeig with balancing this holds only while max|A| and max|2^k A| stay below
about 2^960 and no entry of 2^k A is rounded: the balancing runs before the scaling (D2), and dgebal's absolute
guard sfmax1 = 2^970 stops steps near the top of the range that it takes for A, which changes the balanced
matrix and so the order and the signs. Reviewers found A = [[0,−7],[2,−6]] (vector signs differ for k = 968 to 997 and agree again from 998)
and A = [[3,−5,0],[5,6,−70],[−1,1,−5]] (order differs at k = 985). From k = 975 on, as long as max|2^k A| ≤ 2^1000, the order changed for a
share of the small integer matrices that depends on the family and on n, and hardly on k (in our last run each family had the same share at k = 975, 980, 985 and 990 up to that limit, and 0 at k = 993, where every matrix is above it). Measured by reviewers, entries from −9 to 9 unless
stated (in the last two families matrices with nearly equal eigenvalues are left out):
- dense, n = 2 to 12, entries below 10 or below 100: 0 to 1.6%;
- each entry times 1, 10 or 100: 6.6 to 19.3% for n = 3, 4, 6 and 8, k = 975 and 985 (1,500 matrices per n);
- each entry times one of 1, 10, ..., 10^5, n = 8: 28.5% at k = 975, and 0 at k = 985, where max|2^k A| of nearly every such matrix is over 2^1000 (1,500 matrices);
- each entry 0 with probability 1/2, the others times 1, 10 or 100, k = 975 to 985: 24.0% at n = 8 (3,894 of 16,196), 43.1% at n = 24 (1,085 of 2,515);
- each entry 0 with probability 0.7, the others times 1, 10 or 100, k = 975 to 985: 46.0% at n = 24 (1,161 of 2,526), the largest share seen.

Our own run after round 4, with another seed, gave 25.2% and 0 for the third family, 24.4% and 41.1% for the fourth and 44.1% for
the fifth. Above 2^1000 eig scales first, as LAPACK does (D2), and the eigenvalues
themselves can differ more than by rounding on graded matrices. The values stay accurate in the sense of §5.
Not bit for bit:
the square root in dlanv2 of 2^odd·x is not 2^(odd/2)·√x exactly (`tests/round2.rs`,
`power_of_two_scaling_gives_identical_results`: 1,501 small integer matrices, n = 2..5, k from −1000 to
1000, entries below 10, so max|2^k A| < 2^1004 and the test does not reach the cases above; values to 1e-12 relative, vectors to 1e-10, except for defective or repeated eigenvalues, whose
vectors are not determined). The complex paths have no absolute split test and are scaled only into the
range of §2.

**Balancing convention.** The active block is the half-open `ilo..ihi`. When the row search isolates every
eigenvalue (dgebal's early return with ILO = IHI = 1), `Balanced` has `ilo == ihi == 0`, an empty active
block, and `scale[0] = 0` is the trivial interchange of row 0 with itself. This holds for both gebal and
zgebal. The permutation search counts the nonzeros of each row and column once and updates the counts after
each interchange, O(n²) in all, in dgebal 3.12's order of interchanges; round 1 rescanned the whole matrix
after each interchange (O(n³), 63 s at n = 4096 without a cancel check). The scaling loop stops at dgebal's
fixed point with its factor 0.95 (`tests/round2.rs`, `balancing_stops_at_dgebal_fixed_point`).

**Balanced graded matrices.** With balancing on, the eigenpair residual bound of §5 is meant for the balanced
matrix B = D⁻¹AD and its vectors D⁻¹x, and the tests check it there. It fails on some matrices whose entries span
about 10^±300 (55 of 4,000 in RESULTS.md, open item 2; LAPACK's vectors fail on 196 of them); our guess, not
verified, is that the unit vectors of A lose to the f64 range the components the balanced residual needs. For A itself, the residual of x = D·x_B can exceed it by up to
‖D‖‖D⁻¹‖. dgeev and zgeev behave the same: on a 3x3 complex matrix graded around 2^±300, NumPy, SciPy and we all
give the same relative residual, 1.19e7. eig(…, balance: false), MATLAB's 'nobalance', met the bound for A in
every test and family we ran, but a reviewer found 2 complex mixed-scale matrices above it, so it is a record, not a rule. On one
of them the right residual is 14.6 for the worse single vector, against 3.3 for SciPy, and 10.3 for the whole matrix V, the
checker's measure, against 2.3 for SciPy. The tests check graded
matrices both ways.

## 5. Accuracy (what is checked and what is proved)

Proved in the literature, not by us: the Householder and Givens reductions and the QR iteration are normwise
backward stable (Golub and Van Loan §7.5.6; Higham, *Accuracy and Stability*, ch. 19). The computed (T, Z)
satisfy ‖Zᵀ A Z − T‖_F ≤ p(n) ε ‖A‖_F and ‖ZᵀZ − I‖_F ≤ p(n) ε. The D&C eigenvectors are orthogonal to O(nε)
(Gu–Eisenstat 1995, Theorem 3.1 and §4), provided that the secular equation's δ_j are computed to relative
accuracy; LAPACK's incremental update does not ensure that, and D5 is how we do.

**What p(n) is, and what we claim.** The sources give p(n) only as a modest polynomial; Golub and Van Loan
write ‖E‖ ≈ u‖A‖ with no explicit constant. Worst-case analyses of a sequence of k Householder reflectors grow
like k·n·ε per application (Higham ch. 19). The reduction applies n − 2 reflectors from each side. The QR
iteration applies O(n) further sweeps of 3×3 reflectors in total; that count is a heuristic, not a bound, and
the iteration limit is 30 sweeps per eigenvalue as in LAPACK. So the worst-case proved factor is of order
n²·ε (the constant is not given in the sources).

We prove no constant ourselves. The thresholds below (10·n·ε, linear in n) are acceptance tests that the
checker applies to the outputs the tests give it. They are not a theorem and not a guarantee, and the front ends
do not apply them at run time. Round 1 stated worst observed values of 1.5·n·ε (residual) and 2.8·n·ε (orthogonality);
a reviewer measured 1.71 and 3.89 on matrices of his own, so those figures covered our tests only and are
withdrawn. 10 is the threshold the tests met, not a bound on every input: on extreme mixed-scale matrices
(entries over about 10^±300) zschur exceeds it on up to about 5 in 10,000 complex matrices (0.65 to 5 in the reviewers' counts, by generator; a reviewer saw
orthogonality 601 and residual 423). SciPy's schur can be far worse on such matrices: a reviewer found it over 10 or
failing on 124, 82 and 148 of 40,000 (three seeds), with orthogonality up to 1.1e15; ours was over 10 on about 20 for the first seed.
Real schur exceeded it on 8 of 24.7 million real matrices of order up to 6 with entries 0 or ±10^k, |k| ≤ 20 (runs of three reviewers,
orthogonality up to 20.3), and on none of 27.2 million with |k| ≤ 100 in the same reviewers' runs, though an earlier run had found one. An
example with orthogonality 10.4 is [[−1e11,0,0,1],[1e−13,0,−0.1,−1e20],[1e−13,0,0,1e5],[0,1e14,0,0]]. On constant matrices the
orthogonality grows faster than n·ε (reviewers: all ones 4.06 at n = 1000, 7.74 at n = 4000; two constant blocks 7.40 at n = 2000; the cause and more figures: RESULTS.md, open item 9). The tests check the threshold for each option separately:
- balance on and off, but see "Balanced graded matrices" in §4 for the residual measured against A;
- right and left vectors;
- `schur` with and without Z;
- `eigh` with vectors (D&C) and without (QL/QR without vectors, D4);
- the Hermitian path.

The tests run each of these through the checker.

**Checked** by `check/` (independent code) and the tests, with these thresholds (ε = 2⁻⁵²):
- the Schur residual ‖A Z − Z T‖_F / (‖A‖_F · n · ε) ≤ 10, orthogonality ‖ZᵀZ − I‖_F/(n ε) ≤ 10, T
  quasi-triangular, and every 2x2 block standardized;
- the eigenpair residual ‖A V − V Λ‖_F / (‖A‖_F ‖V‖_F · n · ε) ≤ 10, and each column of unit norm to 10·n·ε;
- the left residual ‖Vₗᴴ A − Λ Vₗᴴ‖ the same way;
- symmetric: ‖A V − V diag(w)‖_F/(‖A‖_F n ε) ≤ 10, ‖VᵀV − I‖_F/(n ε) ≤ 10, w ascending;
- eigenvalues against mpmath at 60 digits for n ≤ 12 (`check/mp_eigs.py`), within
  20·n·ε·‖A‖_F·c_i, where c_i is the eigenvalue's condition number (first-order perturbation theory). Defective
  eigenvalues are compared within 10·‖A‖_F·(n ε)^{1/k}, with k the Jordan block size: a backward error of norm
  nε‖A‖_F moves an eigenvalue of a size-k block by about (‖N‖^{k−1}·nε‖A‖_F)^{1/k} ≤ ‖A‖_F (nε)^{1/k},
  N the nilpotent part, which is first order only (a block hidden by an ill-conditioned similarity can move
  further); the computed and the mpmath eigenvalues are matched by a bijection, so one computed value cannot
  account for two.

A broken output (a perturbed vector, a non-orthogonal Z, a wrong eigenvalue, a non-standard 2x2 block,
unsorted w) is refused by check/; those cases are in check/'s own tests.

Details of the checks (`check/`):
- Residuals are summed with compensated sums, so the measure is the outputs' residual and not the checker's
  rounding. Inputs are scaled by a power of 2 first.
- The checker computes every norm itself from A and the returned outputs and never takes one from the pack.
  After the power-of-2 scaling, max|a| lies in [1, 2), so every denominator is at least n·ε and the
  tolerance is finite at every scale.
- A NaN or an infinity in any output, or a NaN measure, is a refusal.
- `tests/extreme.rs` (`checker_tolerance_is_finite_at_every_scale`) confirms that a relative 1e-8 change to
  an eigenvalue, a vector, T or Z is refused at scales 1e-300 to 1e300.
- The "largest component is real" rule accepts any component within a 10·n·ε tie margin of the largest
  modulus.
- The eigenvalues together must match tr A and tr A² (to a backward-error tolerance). This is necessary, not
  sufficient: the pairs are not matched one to one, and a set with a value returned twice can pass (a reviewer's
  example: diag(1,2,3,5,6,7) with values 1,1,5,5,6,6 has the same two sums; the nonsymmetric checks
  (real_eig_*, complex_eig_*, *_eigvals, *condeig) accept it, while sym_eig and herm_eig (each with or without
  vectors) and real_schur_eigs refuse it). The vectors are checked one by one by their residuals only.
- `condeig` and `zcondeig` are checked against inverse iteration (a second method), with the conjugate
  eigenvalues of a real matrix computed independently. The tolerance is relative, 1e-6 plus the first-order
  sensitivity 40·n·ε·c_i·‖A‖_F·Σ_j c_j/|λ_i − λ_j|, in either direction. A c = 1 returned for a true 10,000
  is refused only where that tolerance stays well below 1, that is when the gaps are not small: for
  A = [[1, 1e-2], [0, 1 + 1e-6]] (c = 10,000 for both eigenvalues) c = (1, 1) is accepted. Eigenvalues within 1e-8·‖A‖_F of another are skipped; only there is c = +Inf accepted (a
  well-separated eigenvalue with c = +Inf is refused), and every c must be ≥ 1 − 10nε.
- `sym_eig`/`herm_eig` without vectors also check every eigenvalue against Sturm counts of the checker's own
  tridiagonalization.
- mpmath: an eigenvalue with 20·n·ε·c ≥ 1 is numerically defective, and the first-order bound says nothing
  about it. Such a case must name its Jordan block size k (`defective_k`), and those eigenvalues are accepted
  only by the 10·‖A‖_F·(nε)^{1/k} rule.

**Subnormal input.** If the entries (and so the eigenvalues) are subnormal, the eigenvalues can be represented
only to an absolute 2⁻¹⁰⁷⁴. That exceeds ‖A‖ε, so no f64 output can meet a purely relative residual bound.
What we test instead (`tests/structured.rs`, `subnormal_input`): the eigenvalues of A equal those of 2^k A
(k chosen so that 2^k A is normal) scaled back, to within the final rounding to the subnormal grid. The test calls eig. This does not
hold for schur, which standardizes the 2x2 blocks of T again after scaling back and reads (wr, wi) off that T: for
2^-1074·[[95,−76],[98,−77]] eig and eigvals give 9 ± 7i (in units of 2^-1074), schur 9 and 9 (found by a reviewer). Round 1
claimed that power-of-2 scaling "commutes with the whole algorithm, with identical eigenvectors"; that was
false (the absolute test in dlanv2 can reorder the eigenvalues) and is replaced by D6, which states what does
hold for normal-range scalings.

Not proved: the eigenvalues' **forward** accuracy beyond first-order perturbation theory. No eigenvector
accuracy is claimed for ill-conditioned or defective eigenvalues: only the residual is, and that is all LAPACK
offers too.

## 6. Cost

Real nonsymmetric with vectors costs about 25 n³ flops (Hessenberg 10/3 n³, Q 4/3 n³, QR ~10 n³ with Z,
back substitution 2/3 n³ plus a GEMM 2 n³). Without vectors it costs about 10 n³. Symmetric costs 4/3 n³ for
the tridiagonalization, D&C from O(n²) to ~4/3 n³ depending on deflation, and 2 n³ for applying Q.

Memory: reviewers measured peaks of 7.0 n² f64 (`eig` with both vector sides, n = 400, outputs included) and
6.8 n² C64 (`zeig`); we state about 7 n² words, not more precisely.

**Cancellation.** The cancel check is polled at least once per QR sweep (every 8 iterations in the small QR),
per column of a Householder panel of the Hessenberg reduction, per panel of the tridiagonalization, and per GEMM block of 64 or 128 columns, per balancing pass, per D&C merge and per
eigenvector block. `tests/round2.rs` (`cancel_is_polled_through_every_long_stretch`) times the gaps between
polls for each front end on matrices that stress its own stretch (including a lower bidiagonal matrix that
dgebal isolates one eigenvalue per pass; n = 400, and n = 1500 in the ignored long version) and requires every gap to be under a quarter of the call
(or 50 ms), and a cancel at any poll to give `Err(Cancelled)`. rsf2csf (O(n²)) and the O(n²) input checks
are not polled.

## 7. Dependencies

- `sagebrush-nd` (engine/nd): `gemm::Mat`, `gemm::Kernel::selected().gemm_update` (C := C − A B). This is the
  only base crate used, and only for GEMM.
- No threads, no clocks, no I/O in src/.
