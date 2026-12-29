# PROVENANCE: la.eig-dense

Every source consulted, with what was taken from it. No GPL or LGPL code was read: no Octave, no R C/Fortran,
no GSL, no Eigen. Sage, PARI, Magma, FLINT and the other clean-room black boxes were not used at all.

## Papers and books

- J. G. F. Francis, "The QR transformation: a unitary analogue to the LR transformation", parts 1 and 2,
  *Computer J.* 4 (1961/62). The implicit double-shift step.
- G. H. Golub and C. F. Van Loan, *Matrix Computations*, 4th ed., Johns Hopkins 2013:
  - §7.4: Hessenberg reduction, and the real Schur form with complex Givens triangularization (`rsf2csf`);
  - §7.5: the practical QR algorithm, double shifts and deflation;
  - §7.6: eigenvectors by back substitution;
  - §7.2.2: eigenvalue condition numbers 1/|yᴴx|;
  - ch. 8: the symmetric eigenproblem, tridiagonalization and divide and conquer.
- K. Braman, R. Byers and R. Mathias:
  - "The multishift QR algorithm. Part I: Maintaining well-focused shifts and level 3 performance", SIAM J.
    Matrix Anal. Appl. 23(4) 929–947 (2002). Chains of small bulges, accumulation of the chase in a small
    orthogonal U applied by GEMM. The chain layout of the sweeps in `src/hqr.rs` (`sweep`, `apply`) and
    `src/zlaqr.rs` (`sweep`) is our own arrangement of this idea: bulges three rows apart, leading bulge
    first, one window per chunk of 3·(bulges) steps; formula fragments inside them come from dlaqr5.f
    (see the table below).
  - "The multishift QR algorithm. Part II: Aggressive early deflation", SIAM J. Matrix Anal. Appl. 23(4)
    948–973 (2002). The deflation window, the spike test and reflection back to Hessenberg form (`aed`).
- D. Kressner, *Numerical Methods for General and Structured Eigenvalue Problems*, LNCSE 46, Springer 2005,
  ch. 1. A summary of BBM I/II and of the window and shift parameters.
- M. Ahues and F. Tisseur, "A new deflation criterion for the QR algorithm", LAPACK Working Note 122 (1997).
  The deflation test in `lahqr` and the vigilant check in `sweep` (cited for credit; the code follows the
  LAPACK files named below).
- B. N. Parlett and C. Reinsch, "Balancing a matrix for calculation of eigenvalues and eigenvectors",
  *Numer. Math.* 13 (1969) 293–304. Balancing.
- Z. Bai and J. W. Demmel, "On swapping diagonal blocks in real Schur form", *Linear Algebra Appl.* 186 (1993)
  73–95. The direct swap with its Sylvester solve and stability test (`small.rs`: `sylv_small`, `swap`).
- G. Quintana-Ortí and R. van de Geijn, "Improving the performance of reduction to Hessenberg form", ACM TOMS
  32(2) 180–194 (2006). The blocked panel with Y = A V T (`hess.rs`: `panel`).
- R. Schreiber and C. Van Loan, "A storage-efficient WY representation for products of Householder
  transformations", SIAM J. Sci. Stat. Comput. 10 (1989). The compact-WY T (`larft`, `larfb_*`).
- N. J. Higham, *Accuracy and Stability of Numerical Algorithms*, 2nd ed., SIAM 2002, ch. 19 (Householder
  backward error) and ch. 28 (test matrices: Frank, Kahan, Grcar, companion, Wilkinson).
- E. Anderson et al., *LAPACK Users' Guide*, 3rd ed., SIAM 1999. The documentation of xGEEV, xGEES, xGEBAL,
  xHSEQR and xTREVC; the eigenvector normalization conventions (§2.3.4 and the routine documentation).

## LAPACK 3.12.0 (modified BSD licence: LICENSE-LAPACK.txt)

Source: https://github.com/Reference-LAPACK/lapack, tag v3.12.0, archive `lapack-3.12.0.tar.gz`, directory
`SRC/`. The licence text of that archive is in LICENSE-LAPACK.txt;
Cargo.toml says `(MIT OR Apache-2.0) AND BSD-3-Clause`.

Round 1 said that no Fortran was translated line by line. That was false: many of our functions follow a
LAPACK file's steps, some statement by statement (the reviewers named `hqr.rs::lahqr`, `small.rs::lanv2` and
`tridiag.rs::laed4_last`). Every function of `src/` is listed below, in one of three groups.

### Adapted from LAPACK (our function follows the file's steps; translated to Rust, sometimes restructured)

"Restructured" means the same steps in another arrangement (other loop order, blocking, or a helper split
off); the arithmetic of each step is LAPACK's unless a deviation is named (SPEC.md §4 lists the deviations).

Real nonsymmetric:

- `hqr.rs::lahqr` — adapted from SRC/dlahqr.f, LAPACK 3.12.0 (statement by statement: Ahues–Tisseur
  deflation, exceptional shifts DAT1 = 3/4, DAT2 = −0.4375, KEXSH = 10, the search for two small
  subdiagonals, the iteration limit 30·max(10, nh)).
- `hqr.rs::laqr0`, `hqr.rs::laqr0_impl` — adapted from SRC/dlaqr0.f, LAPACK 3.12.0 (window choice, NW growth,
  nibble test, exceptional shifts WILK1/WILK2 with KEXSH = 6, shift sorting and pair shuffling).
- `hqr.rs::shifts_for` — adapted from SRC/iparmq.f, LAPACK 3.12.0 (NMIN = 75, NIBBLE = 14, KEXNW = 5,
  shift counts by size).
- `hqr.rs::aed` — adapted from SRC/dlaqr3.f, LAPACK 3.12.0 (spike test, deflation order, sorting of the
  undeflated eigenvalues, reflection back to Hessenberg form).
- `hqr.rs::first_col` — adapted from SRC/dlaqr1.f, LAPACK 3.12.0 (round 1 wrongly said "written from the
  definition").
- `hqr.rs::sweep`, `hqr.rs::apply` — our own chain arrangement (BBM part I); the bulge (re)introduction, the
  refreshed reflector and the vigilant deflation test inside are adapted from SRC/dlaqr5.f, LAPACK 3.12.0.
- `hqr.rs::hseqr`, `hqr.rs::retry_small` — adapted from SRC/dhseqr.f, LAPACK 3.12.0 (NMIN switch; after a
  dlahqr failure, dlaqr0 on a copy padded to NL = 49).
- `small.rs::lanv2` — adapted from SRC/dlanv2.f, LAPACK 3.12.0 (statement by statement, including the
  absolute threshold z ≥ 4ε (MULTPL), kept unchanged, and the rescaling loop with 2^-485; the drivers scale
  to max|a| in [1, 2) first instead, SPEC.md §4, D6).
- `small.rs::swap` — the 1x1–1x1 branch adapted from SRC/dlaexc.f, LAPACK 3.12.0 (rotation and the stability
  test THRESH = max(10 ε ‖D‖_max, safmin/ε)); the 2x1, 1x2 and 2x2 branches are ours (one QR of [−X; sI],
  Bai and Demmel 1993).
- `small.rs::sylv_small` — adapted from SRC/dlasy2.f, LAPACK 3.12.0, restructured (the Kronecker system with
  complete pivoting, SMIN perturbation, scale ≤ 1 against overflow; round 1 did not list dlasy2).
- `small.rs::trexc` — adapted from SRC/dtrexc.f, LAPACK 3.12.0, restructured.
- `balance.rs::gebal`, `balance.rs::permute` — adapted from SRC/dgebal.f, LAPACK 3.12.0 (permutation order,
  2-norm scaling with SCLFAC = 2, FACTOR = 0.95, the sfmin/sfmax guards). `permute` keeps dgebal's order of
  interchanges but counts nonzeros instead of rescanning rows (ours; O(n²) instead of O(n³)).
- `balance.rs::gebak` — adapted from SRC/dgebak.f, LAPACK 3.12.0.
- `hess.rs::gehrd` — adapted from SRC/dgehrd.f, LAPACK 3.12.0, restructured (NB = 32, NX = 128, unblocked
  dgehd2 steps); `hess.rs::panel` — adapted from SRC/dlahr2.f, LAPACK 3.12.0, restructured;
  `hess.rs::orghr` — adapted from SRC/dorghr.f and SRC/dorgqr.f, LAPACK 3.12.0, restructured (dorgqr's
  split: the last KK = ⌈(K − NX)/NB⌉·NB columns blocked, the rest one reflector at a time);
  `hess.rs::org2r` — adapted from SRC/dorg2r.f, LAPACK 3.12.0.
- `house.rs::larfg` — adapted from SRC/dlarfg.f, LAPACK 3.12.0. `house.rs::larft` — adapted from SRC/dlarft.f,
  LAPACK 3.12.0. `house.rs::larfb_left` — adapted from SRC/dlarfb.f, LAPACK 3.12.0, restructured.
- `blas.rs::lapy2` — adapted from SRC/dlapy2.f, LAPACK 3.12.0.
- `blas.rs::nrm2`, `zutil.rs::nrm2` (after a fast path that sums the squares when they stay in range) and
  `sym.rs::znrm2` — the one-pass scale/ssq loop (Hammarling's) of BLAS/SRC/dnrm2.f and dznrm2.f, LAPACK 3.7.1.
  Written from memory of those files; compared afterwards (round 4, Dec 23) with the 3.7.1 texts from netlib: the
  same steps, except that dnrm2's branch for n = 1 is missing (it doesn't change the result) and that
  ssq·(scale/a)² is multiplied from left to right. LAPACK replaced them with Blue's algorithm in version 3.10. Round 3 listed these
  three as "derived here" and "two-pass", which was wrong. Licence: LAPACK's modified BSD licence (3.7.1 carries
  the same text with earlier copyright years; LICENSE-LAPACK.txt).
- `trevc.rs::right`, `trevc.rs::left` — adapted from SRC/dtrevc3.f, LAPACK 3.12.0, restructured (column-norm
  growth bound BIGNUM/XNORM, initial vectors of 2x2 blocks, VCRIT rescaling of left vectors; blocked
  back-transformation moved to `real.rs`).
- `trevc.rs::normalize` — adapted from SRC/dgeev.f, LAPACK 3.12.0 (unit norm; the largest component of a pair
  made real by a rotation).
- `real.rs::schur`, `real.rs::schur_core` — adapted from SRC/dgees.f, LAPACK 3.12.0 (permutation-only
  balancing, dhseqr, dgebak); the scaling to max|a| in [1, 2) (D6) and the re-standardization of 2x2 blocks
  after unscaling are ours.
- `real.rs::eig`, `real.rs::eig_full`, `real.rs::eigvals` — adapted from SRC/dgeev.f, LAPACK 3.12.0, with the
  deviations of SPEC.md §4 (balancing before scaling, D2; scaling to [1, 2), D6; power-of-2 scaling of
  vectors before the back-transformation).

Complex nonsymmetric:

- `zqr.rs::lahqr` — adapted from SRC/zlahqr.f, LAPACK 3.12.0 (deflation criterion, exceptional shifts at
  iterations 10 and 20, the start from two small subdiagonals, the iteration limit).
- `zlaqr.rs::hqr`, `zlaqr.rs::hqr_impl`, `zlaqr.rs::retry_small` — adapted from SRC/zlaqr0.f and
  SRC/zhseqr.f, LAPACK 3.12.0; `zlaqr.rs::ns_param`, `zlaqr.rs::nw_param` — adapted from SRC/iparmq.f,
  LAPACK 3.12.0.
- `zlaqr.rs::aed` — adapted from SRC/zlaqr3.f, LAPACK 3.12.0. `zlaqr.rs::trexc_up` — adapted from
  SRC/ztrexc.f, LAPACK 3.12.0. `zlaqr.rs::vigilant` — adapted from SRC/zlaqr5.f, LAPACK 3.12.0 (the
  Ahues–Tisseur test after each bulge step). `zlaqr.rs::sweep` — our own chain arrangement (BBM part I),
  with the vigilant test above.
- `zbal.rs::zgebal`, `zbal.rs::gebal_finite`, `zbal.rs::argmax_abs1` — adapted from SRC/zgebal.f, LAPACK
  3.12.0 (permutations through `balance.rs::permute`). `zbal.rs::gebak` — adapted from SRC/zgebak.f,
  LAPACK 3.12.0.
- `zhess.rs::gehrd` — adapted from SRC/zgehrd.f, LAPACK 3.12.0, restructured; `zhess.rs::hd2_step` — adapted
  from SRC/zgehd2.f, LAPACK 3.12.0; `zhess.rs::panel_step` — adapted from SRC/zlahr2.f, LAPACK 3.12.0;
  `zhess.rs::unghr` — adapted from SRC/zunghr.f and SRC/zungqr.f, LAPACK 3.12.0, restructured;
  `zhess.rs::ung2r` — adapted from SRC/zung2r.f, LAPACK 3.12.0.
- `zutil.rs::larfg` — adapted from SRC/zlarfg.f, LAPACK 3.12.0. `zutil.rs::lapy3` — adapted from SRC/dlapy3.f,
  LAPACK 3.12.0. `zutil.rs::cabs1` — LAPACK's CABS1 statement function. `zutil.rs::range_scale` — adapted from
  SRC/zgeev.f, LAPACK 3.12.0 (the range √safmin/ε .. its inverse).
- `zvec.rs::right_vectors`, `zvec.rs::left_vectors`, `zvec.rs::shifted` — adapted from SRC/ztrevc3.f, LAPACK
  3.12.0, restructured; `zvec.rs::solve_upper`, `zvec.rs::solve_upper_ct`, `zvec.rs::col_norms`,
  `zvec.rs::rescale` — adapted from SRC/zlatrs.f, LAPACK 3.12.0, restructured (the careful solve with column
  norms and growth bounds).
- `zvec.rs::normalize_columns` — adapted from SRC/zgeev.f, LAPACK 3.12.0.
- `zeig.rs::zeig`, `zeig.rs::zeigvals`, `zeig.rs::scale_into_range` — adapted from SRC/zgeev.f, LAPACK 3.12.0
  (balancing first below 2^1000: SPEC.md §4, D2). `zeig.rs::zschur` — adapted from SRC/zgees.f, LAPACK 3.12.0.

Symmetric and Hermitian:

- `tridiag.rs::sterf` — adapted from SRC/dsterf.f, LAPACK 3.12.0 (kept for tests; values now come from
  `steqr`, SPEC.md D4).
- `tridiag.rs::steqr` — adapted from SRC/dsteqr.f, LAPACK 3.12.0 (deviation D3).
- `tridiag.rs::stedc` — adapted from SRC/dstedc.f, LAPACK 3.12.0; `tridiag.rs::dc` — adapted from
  SRC/dlaed0.f, LAPACK 3.12.0, restructured (recursion instead of the level loop).
- `tridiag.rs::merge` — adapted from SRC/dlaed1.f, SRC/dlaed2.f and SRC/dlaed3.f, LAPACK 3.12.0 (deflation by
  small z and by Givens rotations, column grouping, Löwner/Gu–Eisenstat recomputation of z).
- `tridiag.rs::laed4`, `tridiag.rs::laed4_last`, `tridiag.rs::laed4_mid` — adapted from SRC/dlaed4.f, LAPACK
  3.12.0 (statement by statement, except that δ_j is recomputed from τ at every step (`set_delta`, ours,
  SPEC.md D5) and a bisection safeguard is added).
- `tridiag.rs::laed5` — adapted from SRC/dlaed5.f, LAPACK 3.12.0. `tridiag.rs::laed6` — adapted from
  SRC/dlaed6.f, LAPACK 3.12.0 (small1 = 2^-340 from there).
- `tridiag.rs::laev2` — adapted from SRC/dlaev2.f, LAPACK 3.12.0. `tridiag.rs::lanst_max` — adapted from
  SRC/dlanst.f, LAPACK 3.12.0 (norm 'M'). `tridiag.rs::lascl` — adapted from SRC/dlascl.f, LAPACK 3.12.0
  (simplified). `tridiag.rs::sort_with_vectors`, `tridiag.rs::rot_next` — adapted from SRC/dsteqr.f, LAPACK
  3.12.0 (the selection sort, the rotation sequence of dlasr). The constant ssfmax = √safmax/3 and the
  splitting tests come from dsteqr.f/dsterf.f.
- `sym.rs::hetd2` — adapted from SRC/dsytd2.f and SRC/zhetd2.f, LAPACK 3.12.0; `sym.rs::latrd` — adapted from
  SRC/dlatrd.f and SRC/zlatrd.f, LAPACK 3.12.0; `sym.rs::hetrd` — adapted from SRC/dsytrd.f and
  SRC/zhetrd.f, LAPACK 3.12.0 (NB = 32, NX = 128).
- `sym.rs::larfg` (both impls), `sym.rs::larfg_safmin` — adapted from SRC/dlarfg.f and SRC/zlarfg.f, LAPACK
  3.12.0.
- `sym.rs::apply_q` — adapted from SRC/dormtr.f and SRC/zunmtr.f (through dormql/zunmql's compact-WY
  blocks), LAPACK 3.12.0, restructured.
- `sym.rs::eigh`, `sym.rs::zeigh`, `sym.rs::scale_factor`, `sym.rs::solve` — adapted from SRC/dsyevd.f and
  SRC/zheevd.f, LAPACK 3.12.0 (scaling range, tridiagonalize, D&C or QL/QR, back-transform).

### Read, not adapted (what was taken)

- SRC/dlartg.f90, LAPACK 3.12.0 — read, not adapted: the sign convention r = sign(f)·√(f²+g²). Our
  `house.rs::lartg`, `tridiag.rs::lartg` and `zlaqr.rs::lartg` are our own power-of-2-scaled versions.
- SRC/dlaqr5.f, LAPACK 3.12.0 — read for the chain layout, which ours does not follow (LAPACK packs bulges two
  rows apart with a delayed update); the fragments named above are adapted.
- SRC/dgeev.f and SRC/zgeev.f, LAPACK 3.12.0 — their output conventions also served the front ends.

Named, not read as far as our logs show (up to round 4 this file said "read, not adapted"):

- dlaln2.f — its contract (scaled 1x1/2x2 solves, perturbation to SMIN), known from memory; `trevc.rs::solve_small` is a
  plain complex Gaussian elimination meeting it.
- dlamch.f — its constants, known from memory: ε = 2⁻⁵³ as relative machine precision and ulp = 2⁻⁵², safmin = 2⁻¹⁰²².

### Derived here (origin per entry; no file's steps followed unless named)

The C64 arithmetic: Smith's division (R. L. Smith, "Algorithm 116: Complex division", Comm. ACM 5 (1962) 435)
on operands scaled by powers of 2, and the square root by the formula √((|z| ± re)/2) with scaling, both derived
here (SPEC.md §4, "Complex arithmetic"). The power-of-2 shifts, output checks, drivers and plumbing
below are derived here; their behaviour is stated in SPEC.md §2–§4 and §6.

- `types.rs`: the C64 type and its operations (`div` by Smith's formula on power-of-2 scaled operands,
  `sqrt`, `unit`, `unscale`), `exponent`, `ldexp`, `scale_max_to_one`, `finite_out*`, `check_square`,
  `cancelled`, `never`.
- `blas.rs::gemm`, `fits`, `big` (calls into the frozen engine crate `sagebrush-nd`), `zutil.rs::zgemm`, `pack`,
  `fits`, `scal`, `max_abs`, `sign`.
- `real.rs::hessenberg` (driver), `gemm_cancel`, `condeig` (MATLAB's definition 1/|yᴴx| with unit y, x),
  `pack_complex`, `rsf2csf` (Golub and Van Loan §7.4; the balanced, scaled 2x2 eigenvector and the
  quasi-triangularity check are ours), `finite`, `scale_exponent`, `unit_exponent`, `ldexp`.
- `balance.rs::gebak_vectors`, `balance.rs::balance_matlab`, `zbal.rs::gebak_vectors`,
  `zbal.rs::zbalance_matlab` (per-column power-of-2 back-transformation; MATLAB's `[T, B]` form).
- `zeig.rs::zcondeig`, `finish`, `prepare`; `zhess.rs::zhessenberg`, `zero_below_sub`;
  `zvec.rs::back_transform`, `pow2_to_one`, `scal_real`, `max_abs1`, `bignum`; `zqr.rs::scale_row`;
  `zlaqr.rs::hqr_window`, `zrot`, `right_mul`, `left_mul_h`.
- `trevc.rs::blocks`, `block_eig`, `block_mat`, `consts`; `small.rs::std_block`, `bsize`;
  `house.rs::rot`; `hqr.rs::stat`.
- `tridiag.rs::sign`, `shift_info`, `rot_cols`, `set_delta`, `tridiag_eig`; `sym.rs` trait plumbing (`conj`,
  `re`, `from_re`, `scl`, `real_part`, `hemv`, `gemm`, `pack_split`, `view_fits`, `hemv_lower`,
  `dotc`, `symv_lower_f64`, `hemv_lower_c64`, `syr2k_lower`, `pow2`, `exponent`, `nbq`) and the `internals`
  profiling hooks (feature `prof`).
- `frontend.rs`: all (orderings of NumPy, SciPy, MATLAB and R, from their documentation; SPEC.md §3).
- `zbal.rs::nz` (nonzero test for the permutation search).

### Constants

IEEE binary64 parameters (ε, ulp, safmin), and LAPACK 3.12.0's: DAT1, DAT2, KEXSH (dlahqr.f, zlahqr.f);
WILK1, WILK2, KEXSH = 6, KEXNW (dlaqr0.f, zlaqr0.f); NMIN, NIBBLE (iparmq.f); NL = 49 (dhseqr.f, zhseqr.f);
SCLFAC, FACTOR (dgebal.f); NB = 32, NX = 128 (ilaenv defaults for dgehrd/dsytrd); SMLSIZ = 25 (ilaenv,
dstedc); MAXIT = 30 (dsteqr.f, dlaed4.f); the deflation tolerance 8ε·max(|d|, |z|) (dlaed2.f); small1 =
2^-340 (dlaed6.f); ssfmax = √safmax/3 and ssfmin (dsteqr.f, dsterf.f); 2^-485 and MULTPL = 4 (dlanv2.f);
BIGNUM = 1/smlnum (dgeev.f, dtrevc3.f, ztrevc3.f). Ours: the power-of-2 range [2^-1000, 2^1020] of
`C64::sqrt`, the prescale threshold 2^1000 of the drivers, STALL = 8 in steqr's stall guard, block sizes 64 and
128 of the cancellable products, MAX_N = 8192.

Papers on the symmetric part: J. J. M. Cuppen, "A divide and conquer method for the symmetric tridiagonal
eigenproblem", Numer. Math. 36 (1981) 177–195. M. Gu and S. C. Eisenstat, "A divide-and-conquer algorithm for
the symmetric tridiagonal eigenproblem", SIAM J. Matrix Anal. Appl. 16 (1995) 172–191, §3–4. R.-C. Li,
"Solving secular equations stably and efficiently", LAPACK Working Note 89 (1993). Golub and Van Loan
§5.1.6–5.1.7, §8.3, §8.4.4. Cited for credit; the code follows the LAPACK files above.

## Documentation of the front ends (conventions only)

- NumPy 2.5.1 documentation for `numpy.linalg.eig`, `eigvals`, `eigh`, `eigvalsh` (normalization, order, UPLO
  default 'L', LinAlgError on non-finite input for eig). Behaviour probed with the black-box NumPy 2.5.1 in
  the VM venv: NaN handling, empty input, results on small matrices (SPEC.md §4).
- SciPy documentation for `scipy.linalg.eig`, `eigh`, `schur`, `hessenberg`, `rsf2csf` (`lower=True`,
  check_finite, the real-dtype output when all eigenvalues are real).
- MATLAB documentation (mathworks.com) for `eig` ('nobalance', ascending order for Hermitian input, unit
  2-norm vectors), `schur`, `hess`, `balance` (`[T,B] = balance(A)`, powers of 2 and permutations), `condeig`,
  `rsf2csf`.
- R documentation `?eigen` (values sorted in decreasing order, by Mod for asymmetric input; unit-length
  vectors) and `?order` (ties keep their original order). R's source was not read.

## Black boxes asked

- NumPy 2.5.1 / SciPy 1.18.1 (OpenBLAS 0.3.33) on the VM: edge-case probes, timings (Haswell kernel; `bench/np_bench.py`,
  `z_bench_numpy.py`, `sym_bench_compare.sh`), comparisons of the computed values and vectors (`bench/np_compare.py`,
  `z_compare_numpy.py`) and the accuracy comparisons of `bench/families.py` and `bench/rowgraded.py` (kernels in RESULTS.md).
- mpmath 1.4.1 at 60 digits: reference eigenvalues in `check/mp_eigs.py`; at 50 digits, the numbers of `tests/fixed_data/mod.rs`
  (`check/fixed_numbers.py`).
- SciPy 1.18.1's `lapack.dgebal` and `zgebal`: the balancing answers in `tests/fixed_data/mod.rs`, confirmed there in exact arithmetic to be the
  similarity they stand for; its `schur` and `eigvals`: the order of a close real pair in `tests/fixed_numbers.rs`.

## Constants

All numeric constants are machine parameters of IEEE binary64 (ε = 2⁻⁵², safmin = 2⁻¹⁰²²) or the LAPACK tuning
parameters listed under "Constants" above, with the file they come from.

## check/, tests/, examples/ and bench/: where each loop comes from

The rule of Dec 23 asks this for every numerical loop of the pack, not only src/. check/ shares no code with
src/; some of its loops follow the same LAPACK conventions.

**How this code was written.** The first versions of src/, check/, tests/ and examples/ were written side by side on Dec 22, by
several writers; later rounds changed and extended them. Part of the functions marked "adapted from" above were written after
reading the LAPACK 3.12.0 file (for example dlahqr, dlanv2, dlaqr0, dlaqr3, dlaqr5, dgebal, dlahr2, zlahqr, dlaed0 to dlaed6,
dsteqr); others, among them `trevc.rs`, `house.rs`, the triangular solves of `zvec.rs`, and `small.rs::sylv_small` and `trexc`, were written from memory of
LAPACK. An audit later the same day compared src/ with many of the 3.12.0 files to make the list above; it did not open every
file named there. Our logs show no command that opens dgees.f, zgees.f, dlarfb.f, dorghr.f, dorgqr.f, dorg2r.f, zung2r.f,
dlanst.f, dlascl.f, dormtr.f, zunmtr.f, zheevd.f or zhseqr.f: what the list says about these rests on our memory of LAPACK (a
round-4 reviewer compared the formation of Q with dorg2r.f and dorgqr.f, and found it as stated). check/ was first written from
SPEC.md by a separate writer who did not open src/ or any LAPACK file, while part of src/ was still being written. Every entry below
marked "from memory" was written from general knowledge of the method, without opening the source it names. Which book, paper or program that
knowledge goes back to can't always be said; where a free text is named, it is the published source of the
method, and "compared" means read side by side **after** the code was written. "Not compared" means the source
is cited for credit and was not opened.

check/src/lib.rs:
- `sturm` — adapted from SRC/dstebz.f and SRC/dlaebz.f, LAPACK 3.12.0: the Sturm count by the recurrence
  q_i = d_i − x − e²_{i−1}/q_{i−1} with PIVMIN = safmin·max(1, max e²) and q replaced by −PIVMIN when it is
  that small. Written from memory of LAPACK's dstebz/dlaebz, compared afterwards with version 3.12.0: the same
  rule as dlaebz's bisection loops (IJOB = 2 and 3, which test ≤, as we do); its IJOB = 1 loop tests < instead.
  (Licence: LICENSE-LAPACK.txt.)
- `Nrm` — the scaled sum of squares (scale, ssq) update of the reference BLAS dnrm2 and LAPACK's dlassq
  before version 3.10 (Hammarling's algorithm). Written from memory of those routines, as its comment
  ("as dnrm2") says. LAPACK 3.12.0's dnrm2.f90 and dlassq.f90 use Blue's algorithm instead; compared afterwards
  (round 4, Dec 23) with BLAS/SRC/dnrm2.f of LAPACK 3.7.1 from netlib: the same steps (as the round-3 check
  reviewer also found), without the branch for n = 1, with the square multiplied from left to right, and with infinity
  for a non-finite entry. Its licence is LAPACK's (BSD-style, LICENSE-LAPACK.txt).
- `Acc`, `CAcc` — compensated sums: TwoSum and the FMA-based TwoProduct, accumulated as in Dot2 of T. Ogita,
  S. M. Rump and S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26(6) (2005) 1955–1988,
  Algorithms 3.1 (TwoSum), 3.5 (TwoProduct with FMA; round 3 wrote 3.3, which is Dekker's splitting product)
  and 5.3 (Dot2). The steps are those three algorithms' steps, with one difference: Dot2 adds the two error
  terms as s + (q + r), ours adds q and then r to the correction. `Acc::add` alone is Sum2 (Algorithm 4.4).
  There is no double-double product, quotient or square root anywhere in the pack. No double-double library's source
  (QD of Hida, Li and Bailey, or any other) was opened.
  - `Acc::add` was written anew after round 4, by a second author with the paper open: Algorithm 3.1 in the paper's order
    and letters, after which the error is added to the correction. The second author had not seen the old lines; they had been
    taken out of the working copy beforehand, and the new ones were written before any review report on this pack was opened. Why it was replaced: the
    old lines were written from memory of the paper, and a round-4 reviewer noted that a variable's name and the grouping were those
    of the QD library's two-sum, as far as the reviewer remembered that library, whose licence is not free enough for us. The six floating-point
    operations and their order are the same as before, so no result changes.
  - `Acc::add_prod` and the rest of `Acc` and `CAcc`: from memory of the paper by the first author. Compared with the paper
    afterwards by the round-3 check reviewer, who corrected the algorithm's number, and by the second author: `add_prod` takes
    the two steps of Algorithm 3.5.
- `C::div` — Smith's formula (Smith 1962, above), unscaled; from memory, not compared.
- `start_vector` — Knuth's MMIX LCG (below), from memory.
- `tridiag_herm` — Householder tridiagonalization of a Hermitian matrix, Golub and Van Loan §8.3.1 (Algorithm
  8.3.1), arranged here; norms by `Nrm`. From memory of the textbook method, not compared.
- `lu`, `solve`, `solve_h` — LU with partial pivoting and the two triangular solves, Golub and Van Loan §3.2 and
  §3.4 (Algorithm 3.4.1; `solve` works by columns, Algorithms 3.1.3 and 3.1.4, `solve_h` by rows, 3.1.1 and 3.1.2), arranged here; a zero pivot replaced by a tiny value. From memory of the
  textbook method, not compared.
- `cond_by_inverse_iteration` — inverse iteration for the right and left vectors (Golub and Van Loan §7.6.1) and
  c = ‖x‖‖y‖/|yᴴx| (§7.2.2), arranged here. From memory of the method, not compared.
- `eig_set`, the residual, orthogonality, quasi-triangularity, balance and ordering checks, `pow2_scale`,
  `exponent`, `ldexp` — derived here from the definitions in SPEC.md §5.

check/mp_eigs.py:
- `_perfect_matching` — maximum bipartite matching by augmenting paths: H. W. Kuhn, "The Hungarian method for
  the assignment problem", Naval Res. Logist. Quart. 2 (1955) 83–97 (the augmenting-path step only), arranged
  here; the bottleneck threshold search over it is derived here. From memory of the method, not compared.
  Eigenvalues and vectors by mpmath's `eig`.

check/fixed_numbers.py: derived here from the definitions in SPEC.md §1 and §3 (Householder reduction column by column with LAPACK's sign of beta, Schur
forms by Gram–Schmidt on mpmath's eigenvectors, the 2x2 standard block from trace, determinant and norm). The circulant eigenvalues in
`tests/fixed_numbers.rs` follow by putting x_j = exp(2πi j m/n) into A x = λ x.

tests/ and examples/ (generators and test matrices):
All generators below were written from memory and not compared with their papers.
- splitmix64 (`tests/common/mod.rs`, `examples/bench.rs`): G. L. Steele, D. Lea and C. H. Flood, "Fast
  splittable pseudorandom number generators", OOPSLA 2014. Its increment 0x9E3779B97F4A7C15 is also used as a
  seed, seed multiplier or seed mask in `tests/sym_tests.rs`, `tests/ztests.rs`, `examples/bench_z.rs`, `prof_z.rs` and
  `check/src/lib.rs` (the left start vector of `cond_by_inverse_iteration`).
- the Box–Muller transform: G. E. P. Box and M. E. Muller, Ann. Math. Statist. 29 (1958) 610–611.
- xorshift with shifts 13, 7, 17: G. Marsaglia, "Xorshift RNGs", J. Stat. Softw. 8(14) (2003). In
  `tests/ztests.rs`, `check/tests/checks.rs`, `examples/bench_z.rs`, `prof_z.rs` and `dump_z.rs`.
- xorshift64* (shifts 12, 25, 27 and the output multiplier 0x2545F4914F6CDD1D): S. Vigna, "An experimental
  exploration of Marsaglia's xorshift generators, scrambled", ACM TOMS 42(4) (2016). In `tests/sym_tests.rs`,
  `examples/bench_sym.rs` and the tests in `src/tridiag.rs`.
- the LCG in `examples/mp_cases.rs`, `examples/stats.rs`, `check/src/lib.rs` (`start_vector`), `tests/fixed_numbers.rs` and the tests in
  `src/hqr.rs` and `src/zqr.rs`: multiplier 6364136223846793005 and increment 1442695040888963407 of
  D. E. Knuth's MMIX generator.
- random orthogonal and unitary matrices: `tests/common/mod.rs::rand_orth`, a product of up to 8 Householder
  reflectors with normal random vectors; `check/tests/checks.rs::orthogonal` and `unitary`, a product of n reflectors with
  random vectors from its own generator; `tests/sym_tests.rs::rand_orth` and `rand_unitary`, modified
  Gram–Schmidt applied twice to a random matrix (reflectors and Gram–Schmidt: Golub and Van Loan, ch. 5). From memory of the
  textbook methods, not compared.
- Test matrices (Frank, Kahan, Grcar, companion, Jordan, Wilkinson W21+, Clement, Hilbert, DFT): their
  definitions from Higham's book, ch. 28 (above), written here.
- The balanced-coordinate conversions in `tests/round2.rs` and `examples/run_file.rs`, the measures, the
  cancel-gap timer and the family generators of `bench/families.py` and `bench/rowgraded.py`: derived here.
