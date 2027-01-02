# numpy for sagebrush

Status (2026-10-05): built, following the recommendation below. The core is
`src/runtime/numpy.ts`, with `numpy_random.ts`, `numpy_linalg.ts`,
`numpy_fft.ts` and `libm.ts` beside it; the Python API is `lib/numpy/`.

## How it is checked

`numpy-tests/` holds programs that print results: creation, arithmetic and
promotion, ufuncs, reductions, indexing, shapes, printing, random, linalg,
fft, polynomials, printing options and float formatting. `python3
numpy-tests/run.py` runs each one under CPython with the real NumPy (2.5.1)
and under sagebrush, and requires the output to be **byte-identical**. The reference NumPy always runs with
`NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR"` (set by `run.py`, as in CI), so its expected output
comes from its X86_V3 (AVX2) loops on every machine NumPy dispatches to X86_V3, i.e. one with every feature of NumPy's X86_V3 group (AVX2, FMA3, BMI2, MOVBE and the rest: see NumPy's CPU build options; all CI runners and spot VMs have them; a CPU lacking any falls back to X86_V2, whose float32 loops can differ in the last bit; one without X86_V2, NumPy's baseline, can't import NumPy at all): its AVX-512 loops sum in another order and drop elements in
`power`/`arctan2` reductions ([numpy/numpy#33528](https://github.com/numpy/numpy/issues/33528)). All 33
pass, and CI runs them.

- **Printing:** `repr`/`str` port NumPy's `arrayprint` rules (dragon4
  shortest digits, padding, line wrapping, summarization, `shape=`/`dtype=`
  suffixes, float32 shortest forms), so printed arrays look exactly like
  NumPy's.
  - Every option of `set_printoptions` works, as do `printoptions`,
    `array2string`, `array_repr` and `array_str` with their arguments: `sign`,
    `floatmode`, `nanstr`/`infstr`, `formatter` and `override_repr`, but not
    `legacy` (an error).
  - `format_float_positional` and `format_float_scientific` follow NumPy's
    Dragon4 (`numpy/_core/src/multiarray/dragon4.c`): its digit rules (exact
    digits rounded half to even, `min_digits`, carries) and its formatting
    (`trim`, padding), including its argument checks and its 16,384-character
    buffer: a positional result that would not fit is a RuntimeError, and a
    scientific one is cut where NumPy cuts it.
  - `numpy-tests/test_dragon4.py` compares about 1,500 random cases of each;
    `test_printoptions_limits.py` compares the limits and argument checks.
  - `nextafter` picks NumPy 2's loop with Python scalars weak, e.g. float32
    for `np.float32(1)` and `2.0`. NumPy computes bool, int8 and uint8
    inputs in float16, which Sagebrush refuses (see float16 below).
- **Arithmetic:** NumPy 2 promotion, with Python scalars "weak" (NEP 50),
  and OverflowError for out-of-range Python ints. Float sums use NumPy's
  pairwise summation (its complex one for complex arrays), in the order
  NumPy's iterator visits the array, so they agree to the last bit for a
  transposed, F-ordered, strided or reversed array too
  (`numpy-tests/test_reduce_order.py`). `mean`, `var` and `std` follow
  NumPy's formulas. On ndarray inputs, `np.copy`, `np.array`, `np.asarray`
  and `astype` keep memory order by default. Arithmetic such as `a + 1` can
  still produce a C-ordered result where NumPy keeps an F-ordered or
  transposed input's layout. A reduction of that result (a sum, mean, `var`
  or `std`) can then differ from NumPy's in the last bits. `var` and `std` of
  the input itself agree.
- **Random:** NumPy's exact streams.
  - `np.random.seed` and `RandomState`: MT19937 with NumPy's legacy seeding,
    53-bit doubles, polar-method normals, masked-rejection integers, and
    NumPy's shuffle, Poisson (PTRS) and exponential.
  - `default_rng`: PCG64 seeded through NumPy's SeedSequence hashing, Lemire
    bounded integers, Floyd's algorithm for `choice(replace=False)`, and
    NumPy's ziggurats for `normal` and `exponential`.
- **Bit-for-bit math:** NumPy's distributions and ufuncs call glibc's libm,
  and V8's `Math.log` and `Math.exp` differ from it in the last bit for 7–10%
  of inputs. So `libm.ts` ports `log` and `exp` of Arm's
  optimized-routines (MIT OR Apache-2.0 WITH LLVM-exception; the tables are
  generated from `math/log_data.c` and `math/exp_data.c`), from which glibc's
  come. The port includes the fused multiply-adds of a GCC build for FMA CPUs. It agrees with glibc on
  every one of 200,000 test inputs each, and Python's `math.log`/`math.exp`
  use it too, so they match CPython. `log1p` is Sun's fdlibm's, so its last
  bit can differ from NumPy's (about one argument in a thousand on $(-1, 0)$).
- **Not bit-for-bit, to rounding error only:**
  - `sinh`, `cosh`, `tanh`, `expm1`, `log10` and `cbrt`
    (`src/runtime/fdlibm.ts`), and `log1p`. `sin`, `cos`, `tan`, `arcsin`, `arccos`,
    `arctan`, `arctan2`, `log2`, `arcsinh`, `arccosh` and `arctanh`
    are correctly rounded (`src/runtime/crmath.ts`), so they agree with glibc
    wherever glibc is correctly rounded.
  - `hypot` of float64 (`complexLength` in `src/runtime/libm.ts`, from
    Borges's paper arXiv:1904.09481): correctly rounded in all of
    $1.3 \cdot 10^8$ random pairs compared (normal results), not always next to
    a rounding boundary or below $2^{-1022}$.
  - linalg decompositions (LAPACK's blocked algorithms order operations
    differently).
  - fft (pocketfft).
  - float32 transcendentals.
- **A float cast to an integer type** (NaN, infinity or a value out of range; `astype`, assignment, `out=`): NumPy
  leaves these to the C cast, whose x86-64 result Sagebrush gives as a fixed rule, NumPy's per-element (scalar) loop.
  int8, int16, int32, uint8 and uint16 convert through a 32-bit integer (out of its range, or NaN, gives its least
  value, whose low bits the narrow types keep: 0); uint32 converts through a 64-bit integer and keeps the low 32
  bits (NaN, infinity and $|x| \ge 2^{63}$ give 0, -3e9 gives 1294967296). NumPy warns "invalid value encountered in
  cast" when that conversion is invalid, and so does Sagebrush, once per cast. NumPy's vectorized loop gives some
  uint32 elements of a contiguous array other values (in blocks of 4: NaN gives 2147483648 there); Sagebrush gives
  every element the per-element result. A Python float (or a NumPy float scalar) assigned or listed is converted by
  `int()`, NaN, infinity and out-of-range values refused, as in NumPy. int64 converts through a 64-bit integer (out
  of range, NaN or infinity gives $-2^{63}$), and uint64 by x86-64's unsigned conversion ($2^{63}$ for NaN,
  $-\infty$ and values below $-2^{63}$; 0 for $\infty$ and values from $2^{64}$): values these stores hold exactly.
  Results past $2^{53}$ that a double can't hold are still refused. A complex value cast to a real type other than
  bool drops its imaginary part with NumPy's `ComplexWarning` (`astype`, assignment, `out=`, and `sum`, `prod`,
  `mean`, `cumsum` and `cumprod` with a real `dtype=`). The warning names the operation as NumPy's does ("in cast";
  "in add" and so on when a ufunc writes into an integer `out=`; "in reduce" for a reduction into one), and
  `np.errstate`/`np.seterr` set whether it warns, is ignored or raises `FloatingPointError`. Sagebrush gives one warning per call: NumPy casts the first
  element of `min`/`max` (and of an accumulation, "in accumulate") into `out=` on its own, so it may give a second
  warning, or say "in cast" when only that element is invalid.

- **Floating-point errors:** `np.errstate` and `np.seterr` with 'raise' or 'print' are obeyed by array operations,
  reductions, casts, matrix products and NumPy's numbers, in NumPy's words. 'call' and 'log' raise NumPy's `NameError`
  (`np.seterrcall` isn't there). By default NumPy warns; Sagebrush does so for sums, for casts to
  integers and for int64 and uint64 numbers, but `np.array([1.0]) / 0` and `np.float64(1) / 0` give `inf` in silence. An error is raised after
  `out=` is written, as in NumPy. An underflow inside a complex power, one that NumPy reports only on some processors
  (`log1p`, `tan` and their like of a subnormal number), and one in `linalg.norm` or `linspace` aren't noticed;
  `linalg.norm([1e308, 1e308])` is finite here and overflows in NumPy.

## What is there

- **The `ndarray` and dtypes:** dtypes bool, int8–64, uint8–64, float32/64,
  complex64/128. Arrays are views (`shape`, `strides`, `offset`).
- **Indexing:** basic, advanced and boolean indexing, including NumPy's rule
  for where mixed advanced indices put their axes. Assignment through all of
  them.
- **Broadcasting ufuncs** with `out`, `where`, `reduce`, `accumulate` and
  `outer`.
  - `out=` takes the loop's result only under `casting=` (default
    `same_kind`), checked before anything is computed: a float result into an
    integer `out=` is NumPy's `UFuncTypeError`, and `out` keeps its values.
    `casting='unsafe'` casts. `clip` refuses the same way (as `maximum` or
    `minimum` with one bound), and `ptp`'s `out=` is NumPy's: the maximum
    reduced into `out`, then `subtract` into it.
  - A reduction without an identity (`max`, `min`, `maximum.reduce`,
    `nanmax`, ...) into an `out=` of another dtype takes NumPy's two steps:
    each position's first element is cast into `out` ("invalid value
    encountered in cast"), then the rest are reduced from `out`'s value read
    back, and the result is cast ("... in reduce"). An accumulation into
    `out=` (`cumsum`, `add.accumulate`, ...) is computed in the dtype both
    convert to, with each result cast into `out`. NumPy's buffered iterator
    also writes `out` back every 8192 elements of some reductions; that is not
    done, so a reduction past that length into a narrower `out` can differ.
- **Reductions** with `axis` (int or tuple) and `keepdims`: `nan*`
  variants, `median`, `percentile`/`quantile` (NumPy's `_lerp`), `average`,
  `cov`, `corrcoef`.
- **Shape functions:** `concatenate`, `stack`, `split`, `tile`, `repeat`,
  `pad`, `roll`, `flip`, `rot90`, ...
- **Searching and sorting:** `sort`, `argsort`, `unique` (with indices,
  inverse and counts), `searchsorted`, `where`, `nonzero`, `histogram`,
  `bincount`, `digitize`, `interp`, `convolve`, `gradient`, `trapezoid`,
  `diff`, `cross`, `einsum` (without repeated indices), `tensordot`, `kron`.
- **`linalg`:** `solve`, `inv`, `det`, `slogdet`, `qr`, `cholesky`,
  `eigh`/`eigvalsh` (tred2/tql2), general `eig`/`eigvals` (LAPACK's `dgeev`,
  ported: the eigenvalues come in NumPy's order, see below), `svd` (Golub–Kahan–Reinsch),
  `pinv`, `lstsq`, `matrix_rank`, `norm`, `cond`, `matrix_power`, and stacked
  (batched) inputs.
  - `eig` and `eigvals` of a real matrix, and so `roots`, are a port of LAPACK's `dgeev`, which stores each
    eigenvalue where it deflates, so they come in NumPy's order. Its vector norms are rounded as NumPy's OpenBLAS rounds
    them on x86-64 (in 80-bit registers), since a last bit can decide which eigenvalue deflates first. For the same reason
    the order of a larger matrix's eigenvalues depends on the BLAS, in NumPy too: on 1,075 test matrices the order was
    NumPy's (Haswell kernels) for all up to 12×12, 93% at 40×40 and 83% at 75×75. NumPy with its Nehalem kernels agrees
    with its Haswell ones as often (93% and 83%), and with neither is the order kept from about 200×200.
  - `dgeev` scales a matrix of very large entries down and loses small ones beside them. An eigenvalue that is a diagonal
    entry (its row or column is zero beside it, or permutations make it so) is that entry in `eig` and `eigvals` here:
    `eigvals(diag([1e300, 1e-300]))` is `[1e300, 1e-300]`, where NumPy gives `[1e300, 0]`.
  - `lstsq` is a port of LAPACK's `dgelsd`. Where an exactly or nearly
    rank-deficient matrix's smallest singular value is computed as a rounding
    residue near eps·max(s), which side of the cutoff it lands on depends on
    BLAS order, in NumPy and here. Nearly: the 6×2 with equal columns moved
    one ulp apart, whose true 3.06e-16 is below the cutoff and below both
    sides' rounding (NumPy 8.7e-16, rank 1; here 2.34e-15, rank 2). Those rows
    are KNOWN rows (`numpy-tests/b112_known.json`), asserted per side. A
    residual tie-break for them was tried and dropped: a genuine small
    singular value can't be told from rounding noise by its size.
  - Differences from NumPy 2.5.1 covered by the upstream issue tests
    - `matrix_rank` compares a vector's length against explicit tolerances (#7906).
      A scalar tolerance gives an int, and an array of tolerances gives an array of its
      shape, as for the matrix of that one row. NumPy gives one int and ignores them.
      A zero vector has rank 0 for every tolerance, negative ones too, as NumPy's
      vector answer (its one-row matrix gives 1 for a negative tolerance).
      With `rtol` a nonzero finite vector has rank 1 exactly when `rtol < 1`, also where its
      length would overflow or `rtol` times it would round up; lengths are compared in float64.
    - Integer and boolean `pinv` use float64 for `rtol=None` and empty results (#30917, #18527).
    - Euclidean and Frobenius norms scale extreme inputs (#19097). Zero entries in
      negative-order vector norms give zero without a divide warning (#5422).
  - For `I + 10·N` (31×31, N the shift) at `rcond=1e-30`, NumPy's
    `dgelsd` reports a smallest singular value of 3.06e-28, about 309× the
    true 9.9e-31, and so returns rank 31. Sagebrush's value is correct to
    1e-14, and its rank is 30.
- **`fft`:** `fft`/`ifft`/`rfft`/`irfft`/`fft2`/`fftn`, ..., with norms,
  `fftfreq` and `fftshift`. Unlike NumPy 2.5.1, multidimensional
  transforms can resize several axes with `s` and write to the final
  `out` buffer without broadcasting intermediate data (#28890).
- **Polynomials:** `polyfit` (NumPy's scaled least squares, its rank cutoff,
  covariance and RankWarning), `polyval`, `roots`, `poly`, `poly1d`,
  `polyder`/`polyint`, ... (NumPy's code, complex coefficients kept), and
  `np.polynomial`: NumPy's own package (`Polynomial`, `Chebyshev`,
  `Legendre`, `Laguerre`, `Hermite`, `HermiteE` with domains and windows, and
  their modules' functions), imported when first used, as NumPy imports it.
  `roots` gives the companion matrix's eigenvalues, as NumPy does, where each of them is a root to about 1e-13; else (multiple,
  clustered or badly scaled roots), and above degree 75 (complex coefficients: 16), the roots by a kernel
  (`engine/algo-roots-poly-roots`), which NumPy doesn't have: `np.roots([1, -3, 3, -1])` is `[1., 1., 1.]`.
  Complex companion matrices take `np.linalg.eigvals`' complex path (LAPACK's
  `zlahqr` algorithm, in Python), and complex least squares an equivalent
  real problem. The eigenvalues (and roots) come in `zlahqr`'s order; near a
  tie, rounding (NumPy's BLAS) can change which eigenvalue deflates first, and
  with it the order of the rest.
  - `lstsq` with a complex `a` or `b` (a real `a` with a complex `b` too,
    as `polyfit`'s complex `y`) solves `zgelsd`'s problem as the equivalent
    real one; real inputs keep the `dgelsd` port above. KNOWN rows
    (`numpy-tests/test_b86_lstsq_complex.py`, asserted per side): an `x`
    beyond float64's range is `inf+0j` where `zgelsd`'s order of operations
    gives `inf+nanj`; at `rcond=nan` a zero singular value is kept, and `x`'s
    part along its null direction is rounding's (NumPy's and Sagebrush's
    differ, with the same residuals); and an inconsistent system whose
    residual lies at `b`'s rounding level (1e30 beside 1e31) reports a
    different residual of that size.
- **`np.testing`.**
- **Scalars:** NumPy 2's scalar types (`np.float64(1.5)`, `np.int64`,
  `np.True_`) print and promote as in NumPy.
- **`.flat`** reads and writes the array in C order, including through
  transposed and strided views. Comparisons use all current elements in
  that order without advancing the iterator, so `a.flat[a.flat != 2] = 0`
  updates the matching elements. For a non-C-contiguous array, `np.asarray`
  of the iterator makes a read-only copy and `flat.copy()` a writable one.
- `pickle`, `copy`, `np.save`, `np.load` and `np.savez` keep arrays, dtypes and
  scalars in NumPy 2.5.1's own format, the same bytes, so each reads the
  other's files, NumPy 1's names included (`numpy-tests/test_pickle.py`).
  A pickle of a kind of array that isn't here yet is refused in words.

**Not yet:**
- object and structured arrays (string arrays, dtype `<Un`, support creation,
  `astype`, indexing, comparisons, sorting, `unique`, `where`, `isin` and
  printing; other operations on them are refused);
- datetime;
- masked arrays;
- complex `linalg` (other than `eigvals` and `lstsq`);
- int64 and uint64 are exact only up to 2^53, since they are stored as
  doubles;
- float16 (half) and longdouble: using them raises NotImplementedError, as
  does a float ufunc that NumPy computes in float16 (of bool, int8 or uint8).

## Speed

Measured in Node against NumPy (C, OpenBLAS) on the same machine:

| | sagebrush | NumPy |
|---|---|---|
| `x*2+1` (10^6) | 3.2 ms | 0.5 ms |
| `sin` (10^6) | 15 ms | 10 ms |
| `sum` (10^6) | 0.9 ms | 0.2 ms |
| `randn` (10^6) | 54 ms | 20 ms |
| 300×300 matmul | 3.7 ms | 2.9 ms |
| `inv` 200×200 | 4.5 ms | 0.7 ms |
| `det` 1000×1000 | 126 ms | 7.4 ms |

Elementwise work is within a few times of NumPy. In the browser, against
NumPy compiled to WebAssembly (Pyodide), see
[bench/browser](bench/browser/README.md).

### Temporaries

In Chromium, the first write to a freshly allocated 8 MB typed array costs
about 4 ms of page faults (0.7 ms into an existing one), so allocation
dominates simple elementwise work. NumPy reuses a temporary operand's
buffer when its reference count is 1 (`a*2 + 1` computes `+ 1` in the
array from `a*2`). pyjs has no reference counts, but the compiler knows
when an operand is itself an operator expression, and then emits
`addT`/`subT`/`mulT`/`truedivT` (src/emit.ts). numpy's operator methods
record the array they return in `FRESH` (src/runtime/ops.ts), and any other
dunder returning that array clears it (a Python `__mul__` that stored it,
say). So an operand still equal to `FRESH.v` can only be on the JavaScript
stack, and the outer operation writes into it when the dtype and shape
match. `a += b` also computes in place now, unless `b` shares memory with
`a`. In Chromium, `a*2 + 1` on 10^6 values went from 9.7 to 6.0 ms; pure
Python arithmetic is unaffected.

### WebAssembly SIMD kernels

Dense linear algebra, the FFT, `exp`, `log`, `sin`, `cos`, sorting and random
number generation run in Rust
([kernels/src](kernels/src)). They are compiled for
`wasm32-unknown-unknown` with `simd128`, `no_std` and without wasm-bindgen,
to a 109 KB module:

- `dgemm`: matmul, register-blocked 4×4 with `f64x2`;
- `dgetrf`/`dgetrs`: LU with partial pivoting (`det`, `slogdet`, `solve`,
  `inv`);
- `dgeqr`: Householder QR (`qr`, and tall matrices before the SVD);
- `dsyev`: tred2 + tql2 (`eigh`, `eigvalsh`);
- `dgeev`: LAPACK's (`eig`, `eigvals`, `roots`), in `kernels/geev`, a 39 KB module of its own
  (`lib/numpy/_geev_wasm.py`), loaded at the first call for 4 rows or more;
- `dgesvd`: Golub–Kahan–Reinsch (`svd`, `pinv`, `lstsq`, `matrix_rank`,
  `polyfit`); where the smaller dimension is 50 or less, singular values that
  span 2^30 or more are found again in TypeScript by `dbdsqr`'s iteration, which
  keeps the small ones' digits;
- `fft_stockham`/`rfft_rows`: the mixed-radix Stockham FFT (radix 4, 2, 3,
  5 and generic 7–13 butterflies, one complex number per `f64x2`). This
  covers every `numpy.fft` transform, including Bluestein's inner FFTs.
  Twiddle tables come from the TypeScript (`Math.cos`/`Math.sin`) and stay
  resident in WebAssembly memory between calls of the same length;
- `vexp`/`vlog`: `libm.ts`'s `exp` and `log` over arrays, two lanes at a time
  (`np.exp`, `np.log`);
- `vsincos`: correctly rounded `sin` and `cos` over arrays, the fast path of
  `src/runtime/crmath.ts` (`np.sin`, `np.cos`);
- `sort_f64`/`argsort_f64`: a stable LSD radix sort on 64-bit keys that
  order like the numbers (as a typed array's sort: -0 before +0, NaN last;
  for `argsort` -0 equals +0). There are six 11-bit passes, each skipped
  when all keys share that digit, so small integers take one or two
  (`sort`, `argsort`, `unique`). In Node: `sort` of 10^6 doubles 121 → 29
  ms, `argsort` 422 → 37 ms, `unique` of 10^5 small ints 10.7 → 3.5 ms.
  NumPy's default `argsort` is not stable, and on x86-64 its order of equal
  elements depends on the CPU (the AVX2 and scalar builds differ), so
  sagebrush keeps the stable order.;
- `mt_fill`/`pcg_fill`: numpy.random's MT19937 (RandomState) and PCG64
  (`default_rng`, native `u128` instead of JavaScript `BigInt`) filling
  arrays with uniform doubles, normals, exponentials and bounded integers:
  the same streams bit for bit, with the generator state copied in and back
  out. In Node: `rand` 15.9 → 8.0 ms, `randn` 52.6 → 24 ms, `randint` 16.5 →
  4.5 ms per 10^6; `default_rng()` `random` 268 → 5.3 ms, `integers` 231 →
  6.3 ms, `normal` 365 → 17 ms. These are also in the relaxed-SIMD module,
  for the normals' `log`. Generator's `standard_normal`/`normal` and
  `standard_exponential`/`exponential` are NumPy's ziggurats, with its
  tables (src/runtime/ziggurat_data.ts), and `libm.ts`'s `exp` and `log1p` in
  the rare branches. `log1p` is Sun's fdlibm's: in the far tail (about one
  exponential in 2,200, one normal in 3,900) a `default_rng` value can differ
  from NumPy's in the last bit, for about one such value in 20,000.
  `standard_exponential(method="inv")` in float64 is $-\log(1 - u)$ by `log1p`
  for every value, so about one in a thousand differs in the last bit.

glibc's `exp` and `log` are compiled with fused multiply-adds on x86-64 (the
FMA build), and NumPy calls them, so matching NumPy bit for bit means
matching the fusions GCC made. They were pinned down against glibc 2.43 on
millions of inputs (0 mismatches in `exp`, `log` and `math.exp`/`math.log`):

- in `exp`, the polynomial and the final `scale + scale*tmp` are fused, but
  not in `specialcase` for results below 2^-1022;
- in `log` near 1, the polynomial, `lo += B0 rlo (rhi + r)` and
  `y = r3 P + lo` are fused; in the main path only `r = z invc - 1`.

The previous port fused only the last step of `exp`, which was wrong for
about 2 inputs in 10^5. JavaScript has no fused multiply-add, so the
TypeScript computes one exactly with Dekker's product, at about 20
operations each. WebAssembly's relaxed SIMD has `f64x2.relaxed_madd`, which
V8 compiles to the hardware FMA, but the spec allows it to round twice. So
`exp`, `log`, `sin`, `cos` and the random fills are also built as a separate 28 KB module with relaxed SIMD
([kernels/relaxed](kernels/relaxed)), which is used only where a probe at
startup shows that its multiply-add rounds once. The results are the same
bits either way. In Node, per 10^6 values: `exp` 40 ms in TypeScript, 19 ms
in WebAssembly with software FMA, 7.6 ms with relaxed SIMD (3.3 ms of it the
kernel; glibc itself takes 5 ms).

Matrices whose columns an algorithm walks are stored transposed, so those
walks are contiguous and the elementwise ones (rotations, rank-1 updates)
run two lanes at a time. Long dot products (QR) use four partial sums,
the same in the TypeScript, since one running sum is limited by the latency
of floating-point addition. Arrays are laid out a few cache lines apart
beyond their lengths: power-of-two buffers placed back to back all fall
into the same cache sets, which made the FFT slower than JavaScript.

`scripts/build-kernels.mjs` embeds the module as base64 in
`src/runtime/kernels_wasm.ts`, which is committed, so building sagebrush
does not need Rust (`kernels/geev` in `lib/numpy/_geev_wasm.py`). `src/runtime/kernels.ts` compiles it synchronously on
first use and copies operands into its linear memory. Copying is O(n²)
against O(n³) work.

Each kernel does the same floating-point operations in the same order as
the TypeScript it replaces (no fused multiply-add, no reassociation), so
results are bit-identical with or without WebAssembly.
`test/kernels.test.ts` checks this on several hundred results. `Math.hypot`
is not specified bit for bit, and engines differ, so both sides use V8's
two-argument algorithm, written out. Where WebAssembly is unavailable, or
with `SAGEBRUSH_NO_WASM=1` or `globalThis.__SAGEBRUSH_NO_WASM__ = true`, the
TypeScript runs. `SAGEBRUSH_NO_RELAXED=1` turns off the relaxed-SIMD module only.

In Node, against the TypeScript: matmul 300×300 12× faster (44 → 3.7 ms),
`det` 1000×1000 4× (494 → 126 ms), `eigh` 200×200 4× (45 → 11.5 ms), `svd`
200×200 5× (118 → 22 ms), `eig` 100×100 3× (18 → 5.6 ms), `rfft` of 10^6
points 2× (48.6 → 23.4 ms). In the browser all the dense linear algebra
except `solve` is now faster than Pyodide's LAPACK; see
[bench/browser](bench/browser/README.md).

# The investigation that led here

## write our own, or expose numpy-ts?

An investigation from 2026-10-05. numpy-ts 1.7.0 (MIT,
github.com/dupontcyborg/numpy-ts) was measured in Node 26 against plain
JavaScript and against real NumPy 2.5.1 under CPython 3.14 on the same
machine.

## numpy-ts: what was measured

**Breadth.** 421 exports, and the project claims 476 of 507 NumPy
functions. Present: linalg (inv, solve, svd, eig/eigh, qr, cholesky,
lstsq, ...), fft, random, polyfit, histogram, sorting, broadcasting and
complex numbers. `np.random.seed(0); rand(3)` gives exactly NumPy's
`0.5488135 0.71518937 0.60276338`, so it reproduces the legacy MT19937
stream.

**Speed.** One million float64 values, best of 7 runs, in ms:

| | NumPy (CPython) | numpy-ts | plain JS loop |
|---|---|---|---|
| `sin(x)` | 9.8 | 7.8 | 12.7 |
| `x.sum()` | 0.20 | 0.48 | 0.95 |
| `x*2 + 1` | 0.56 | 0.83 | 4.7 |
| 300×300 matmul | 2.8 | 4.1 | 36 (naive) |

Its Zig/WASM SIMD kernels are close to NumPy and 2–9× faster than straight
JavaScript loops; for matmul it is about 9× faster than a naive loop.

**Problems found in an hour of probing:**

1. **A correctness bug in basic slicing.**
   `np.arange(12).reshape([3, 4]).slice(":", "1:3")` returns
   `[[1, 2], [9, 10], [-inf, -inf]]` instead of `[[1, 2], [5, 6], [9, 10]]`.
   This happens in a fresh process, with a literal array too.
2. **`eig` on a general (non-symmetric) matrix.** A random 100×100 matrix
   took **16 s**, and the result is "real approximations" when the
   eigenvalues are complex, which is wrong for most such matrices.
3. **Memory is managed by hand.** Arrays live in a WASM heap and must be
   `dispose()`d; there is no FinalizationRegistry. A loop of
   `np.sin(x).add(1).multiply(x)` on 10⁶ elements exhausts the default heap
   within a few iterations. The library then falls back to slower JS arrays
   "and the heap will not recover in this process". Python has no `dispose`,
   so a pyjs program (and a notebook session) would hit this routinely.
4. **The defaults differ from NumPy.** `np.array([1, 2])` and
   `np.arange(5)` are float64, where NumPy gives int64. This is natural in
   JS, where numbers are untyped, but a Python bridge would have to pass
   dtypes everywhere.
5. **The API is shaped for TypeScript.** Shapes are arrays
   (`zeros([10])`), slices are strings (`a.slice("1:3")`), and there are no
   keyword arguments. Every function would need a Python-facing wrapper:
   `a[1:3, ::2]`, `a[mask]`, `axis=`, `dtype=`, `out=`, and operators.
6. **Size.** The full browser bundle is 2.8 MB (631 kB gzipped), about
   three times all of sagebrush's browser worker (0.97 MB). Tree-shaking
   does not help, because Python can call anything at run time.

## The two options

**Expose numpy-ts.**

- Pros: huge breadth now; fast kernels; NumPy-compatible printing and
  random streams; MIT; synchronous WASM, which suits our synchronous runtime.
- Cons:
  - Its correctness has gaps (slicing above; eig), so we would inherit
    them, and diagnosing them across a JS library boundary is slow.
  - Its memory model fights Python's: we would need FinalizationRegistry
    and to live with its allocator.
  - A wrapper is still needed for the whole Python surface (indexing,
    kwargs, dtypes, operators, repr). That is where most of the semantic
    work lies anyway.
  - It adds 2.8 MB.

**Write our own.**

- Pros:
  - Python semantics by construction: int64/float64/complex128/bool
    defaults, `a[1:3, ::-2]` views, boolean and fancy indexing,
    broadcasting through the normal dunder protocol, and `repr` as
    `array([...])`.
  - Arrays are ordinary JS objects over typed arrays, freed by the garbage
    collector.
  - It stays small and loads only on `import numpy`.
  - We can validate it continuously against **real NumPy**, which is
    installed here. The conformance harness that already compares pyjs with
    CPython can run the same programs with `import numpy` on both sides, and
    every difference is a bug with a reproducer.
- Cons:
  - NumPy is enormous, and the long tail (dtypes, ufunc machinery,
    `np.einsum`, datetime, structured arrays, masked arrays) never ends.
  - Plain JavaScript loops are 2–9× slower than SIMD kernels.
  - Serious linear algebra (general eig, svd) needs real numerics, not a
    weekend implementation.

## Recommendation: our own semantics, borrowed kernels

1. **A NumPy core of our own, in the runtime (TypeScript).** An `ndarray`
   with shape, strides, offset and dtype over a typed array, with views and
   no copying for slices. Python indexing, broadcasting, ufuncs as functions
   over strided loops, reductions with `axis`, creation functions, `repr`,
   and conversions to and from lists. On top of it, a `numpy` package in
   `lib/` for the Python-side surface. This is the part where semantics
   matter, and owning it is what makes it correct.
2. **Validation against real NumPy from day one,** extending the
   conformance harness, starting with the tutorial-level surface that
   agents and plotting use: `linspace`, `arange`, math ufuncs, `sum`/`mean`/
   `std`, `reshape`, `where`, `random`, boolean masks and `@`.
3. **Speed where it matters.** Inner loops start in JS, which is already
   fast enough for plotting-sized data. Hot kernels (elementwise math,
   reductions, matmul) can later move to WASM SIMD. We could reuse numpy-ts's
   MIT-licensed Zig kernels for that, operating on our own memory, or write
   them in Rust with the toolchain Sagebrush already uses for its WASM
   engines.
4. **Linear algebra from Rust (faer or nalgebra) compiled to WASM:**
   proven eig, svd and qr, in the same packaging as the Sagebrush engines,
   instead of hand-written decompositions.
5. **`random` reproducing NumPy's streams** (MT19937 for the legacy
   `np.random.*`, PCG64 for `default_rng`), checked against NumPy. numpy-ts
   shows it can be done.

A first slice could be the core plus the tutorial surface plus
validation. That is enough for `np.linspace`, `np.sin`, masks and
`plt.plot(x, y)` to just work, with each later step benchmarked against
NumPy itself.
