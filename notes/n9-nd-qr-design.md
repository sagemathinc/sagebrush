# A blocked QR factorization in engine/nd

*December 22, 2026. As built.*

`numpy.linalg.qr` was an unblocked Householder QR in WebAssembly, and its modes `"r"` and `"raw"` an unblocked loop in
TypeScript. This note describes the blocked one in `engine/nd` that replaces them for large float64 matrices. It is
the first of three steps (QR, then the symmetric eigenproblem, then the SVD), so the reflector code is separate.

## The pieces

**`engine/nd/src/reflect.rs`**, shared by whatever reduces a matrix by reflectors:

- `larfg` makes one reflector (LAPACK's dlarfg: `beta = -sign(alpha) * norm`, `tau = (beta - alpha) / beta`; a vector
  already zero below its first element gives `tau = 0`). The squares are summed as they are if the sum lies in
  [2^-900, 2^1000]; otherwise the vector is first scaled by a power of two.
- `larf` applies one reflector to columns.
- `Block::new` builds the compact WY form I - V T V' (Schreiber and Van Loan 1989) of up to 32 reflectors. V'V is one
  GEMM; T follows column by column (dlarft).
- `Block::apply` is dlarfb from the left: W = V'C, W := op(T) W, C := C - V W, 96 columns of C at a time. The three
  products run on the existing GEMM layer, which isn't changed.
- `Block::first_columns` writes the block's own columns of Q directly.

**`engine/nd/src/qr.rs`**:

- `geqrf` factors 32 columns at a time. Each panel is split again into 8-column pieces (one level of the splitting in
  Elmroth and Gustavson 2000), and only those are unblocked.
- `orgqr` forms Q's first columns, `ormqr` applies Q or Q'.
- `run` is the entry point's four jobs: factor; factor and form Q; factor and apply Q'; apply Q.

**Provenance.** The code was written from the published algorithms named here and LAPACK's documented storage and sign
conventions. The unblocked code's order of operations is LAPACK 3.12.1's (modified BSD license): dlarfg with dlapy2, and
dlarf1f's product, v's leading 1 last. The signs, tau and storage were then checked against LAPACK's results through
NumPy and SciPy. The older TypeScript loops for modes `"r"` and `"raw"`, which follow dgeqr2 and dlarfg, were in
the repository already and were read.

**The boundary**: one new export, `nd_qr`, with the descriptor checks of `nd_solve` and `nd_potrf`
(`check_qr` in `boundary.rs`). `src/runtime/nd.ts` lays out the operands (`ndQr`), and `src/runtime/numpy_linalg.ts`
admits the memory first, as for the LU.

## Who uses it

| caller | from | otherwise |
|---|---|---|
| `numpy.linalg.qr`, reduced and complete; MATLAB's `[C, R] = qr(S, B)` | m n min(m, n) >= 160^3 | the unblocked WebAssembly kernel |
| `numpy.linalg.qr`, `"r"`, `"raw"`, `"economic"` | 96^3 | the unblocked WebAssembly kernel |
| `numpy.linalg.lstsq`'s first QR (one side at least 1.6 times the other) | 96^3 | the unblocked WebAssembly kernel |

`scipy.linalg.qr`, MATLAB's `qr` and the Sage RDF decomposition call `numpy.linalg.qr`. Warm, the new code
overtakes the old kernel near 96 x 96. The module takes about 2 ms to load, so a session's first call breaks even near
150 x 150, and the crossover sits past that, by the rule the LU already follows.

An Inf or NaN isn't computed by the module (as for the LU). The unblocked loops run instead, so the non-finite values
spread as in LAPACK's unblocked code (NumPy's is blocked for large matrices, where other entries become NaN). The module
looks for them before it writes anything, and each call's admission covers its memory. An Inf or NaN in a right-hand side
stays in its column: R and the other columns are the bits they are without it. A session whose module predates `nd_qr`
runs the unblocked code.

The module's call can't be interrupted, so the caller polls just before and just after it: 5.0 s for `qr` of 2500 x 2500,
3.4 s for the first step of `lstsq` on 6000 x 1500.

## Signs

The old kernel always reflected, even when a column was already zero below the diagonal: `qr(np.eye(3))` gave -I, and
the last row of R had the wrong sign for every square or wide matrix. It also chose the other sign for a zero pivot.
Both now follow dlarfg, in the kernel and its TypeScript twin too, so the sign doesn't depend on the size.

A column that depends on earlier ones leaves a pivot that is only rounding error, and its sign follows the order of the
operations. All paths use the reference order, so `A = eye(n)` with 2 and 3 in rows 0 and 2 of its first two columns has
R[1, 1] = -1 at every size, as in NumPy. NumPy's own builds don't always agree with each other here: its AVX-512 kernels
round differently from its AVX2 ones.

## Range

Each column has its own scale, a power of two: one whose largest entry is past 2^1000 is scaled back to 2^1000, one below
2^-400 to 1, and R's column is scaled back at the end. A reflector doesn't change with its column's scale, so V, tau, Q
and the other columns don't either, and 1e-318 beside 1e308 keeps its digits. The columns that Q or Q' multiplies have
their own scales too. Scaling down can lose digits only in a column that also has entries near the bottom of the range.
Such a matrix isn't computed by the module: the unblocked code runs it unscaled first, and scaled if that overflows.

## Determinism

- Each element of a product is the GEMM layer's ordered sum, so a column of C gets the same bits whichever columns are
  updated with it. A test applies a block reflector with 1, 2, 4 and one-per-column threads.
- Reductions along a vector use the eight partial sums of `design/numeric-track.md`, section 2, and never fuse.
- The WebAssembly module's bits are the native scalar kernel's. AVX2 with FMA is the other family, as for LU.

QR itself runs on one thread, like LU and Cholesky.

## Checks

- **Exact:** `engine/nd/check` multiplies the stored reflectors out in rational arithmetic and bounds A - QR, Q'Q - I,
  the formed Q and Q'B, each column relative to its own norm.
- **Floating point:** thirteen kinds of matrix (random, graded, rank-deficient, Hilbert, Vandermonde, badly scaled by
  rows and by columns, near both ends of the range, zero columns) for n = 1 to 70, and at every block boundary tall,
  wide and complete; four kinds up to 1024 x 1024 and 4096 x 32. The bound is 4 max(m, n) eps.
- **Against NumPy 2.5.1:** `numpy-tests/test_linalg_qr.py`, every mode on both sides of the crossovers.
- **Mutants:** seven in the exact checker, all rejected.

## Speed

Milliseconds, the best of at least 5, on a quiet n2-standard-16 (Xeon at 2.8 GHz), one thread, float64 standard normal
matrices. "LAPACK" is `dgeqrf` (and `dorgqr`) through SciPy 1.18.1 with `OPENBLAS_NUM_THREADS=1` and
`OPENBLAS_CORETYPE=Haswell`. "Module" is the `nd_qr` call alone; the native engine is `examples/qr_bench.rs`.

Q and R (`mode="reduced"`; `dgeqrf` + `dorgqr`):

| size | qr before | qr after | NumPy 2.5.1 | module | native | LAPACK | module / LAPACK | native / LAPACK |
|---|---|---|---|---|---|---|---|---|
| 32 x 32 | 0.228 | 0.090 | 0.040 | 0.141 | 0.030 | 0.022 | 6.4 | 1.4 |
| 64 x 64 | 0.476 | 0.282 | 0.116 | 0.515 | 0.124 | 0.082 | 6.3 | 1.5 |
| 128 x 128 | 1.84 | 1.33 | 0.88 | 1.12 | 0.53 | 0.52 | 2.1 | 1.0 |
| 256 x 256 | 11.0 | 7.2 | 3.4 | 6.4 | 2.8 | 2.4 | 2.7 | 1.2 |
| 512 x 512 | 83.6 | 48.1 | 24.2 | 43.7 | 18.2 | 14.7 | 3.0 | 1.2 |
| 1024 x 1024 | 641 | 340 | 142 | 329 | 135 | 98.3 | 3.3 | 1.4 |
| 4096 x 32 | 7.2 | 5.3 | 2.9 | 4.2 | 2.4 | 1.6 | 2.6 | 1.5 |

R alone (`mode="r"`; `dgeqrf`):

| size | qr before | qr after | NumPy 2.5.1 | module | native | LAPACK | module / LAPACK | native / LAPACK |
|---|---|---|---|---|---|---|---|---|
| 32 x 32 | 0.431 | 0.223 | 0.025 | 0.062 | 0.014 | 0.012 | 5.3 | 1.2 |
| 64 x 64 | 0.826 | 0.574 | 0.064 | 0.301 | 0.068 | 0.043 | 7.0 | 1.6 |
| 128 x 128 | 3.51 | 1.13 | 0.39 | 0.59 | 0.30 | 0.27 | 2.2 | 1.1 |
| 256 x 256 | 19.3 | 5.0 | 1.7 | 3.3 | 1.5 | 1.2 | 2.8 | 1.2 |
| 512 x 512 | 136 | 29.7 | 10.2 | 22.2 | 9.4 | 7.4 | 3.0 | 1.3 |
| 1024 x 1024 | 1028 | 191 | 62.1 | 167 | 68.7 | 49.0 | 3.4 | 1.4 |
| 4096 x 32 | 8.5 | 3.0 | 1.4 | 2.0 | 1.2 | 0.84 | 2.3 | 1.4 |

The module's times at 32 and 64 are noisy (few calls, still being compiled); the public calls don't use it there. Their gain at
those sizes comes from dropping a scaling pass in Python and, for `"r"`, a copy of the factors.

`lstsq`, one right-hand side: 2000 x 200, 196 before, 94 after, NumPy 16; 200 x 2000, 180, 82 and 21.

**What bounds it.** The module multiplies at 9.8 to 12.4 GF/s (WebAssembly SIMD: two lanes, no fused multiply-add),
OpenBLAS at 45. The QR at 512 x 512 runs at 8.2 GF/s. At the GEMM layer's own rate for these shapes it would take about
34 ms instead of 44, so the products' rate sets the time, and a faster panel would gain little. Panels of 24 to 64
columns, unblocked pieces of 4 to 16, 48 to 192 columns of C at a time and a fully recursive panel all came within
about 5% at 512.

## Size

`sagebrush-nd.wasm` grows from 90,288 to 107,404 bytes (+17,116). The older kernels module, embedded in the bundle,
grows from 120,359 to 120,425 (+66) for the signs.

## An Inf or NaN

The loops update four columns at a time and stop computing where tau is NaN, since every entry they update is then NaN.

| qr of an n x n matrix, ms | n = 100 | 300 | 700 |
|---|---|---|---|
| NaN at (1, 1): before / after | 1.57 / 1.10 | 18.2 / 8.4 | 207 / 82 |
| NaN in the middle | 1.30 / 1.70 | 17.1 / 33.0 | 200 / 403 |
| NaN in the last place | 1.33 / 1.92 | 17.4 / 37.8 | 202 / 451 |
| Inf at (0, 0) | 0.91 / 2.78 | 4.4 / 36.2 | 17.7 / 450 |

The old kernel stopped early for the Inf at (0, 0), with NaNs in other places than LAPACK's.

## Limits

- With entries near 1e308 beside a column near 1e-305, that column's relative residual is 1.8e-12 (NumPy's is 9e-16). At
  1e-300 both are at rounding level.
- float32 is computed in float64 and rounded, as before; a complex matrix is still refused.
- Column pivoting isn't supported, as before.
- Below 96 x 96, mode `"r"` is still the slow loop.
- `lstsq` gains only for tall and wide systems: the bidiagonalization after the QR is still unblocked.
